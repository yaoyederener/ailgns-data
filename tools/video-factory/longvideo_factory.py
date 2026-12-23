#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎬 AiLGNS 广播级 1–2 小时四语长视频全自动生产工厂（中 / 英 / 韩 / 印同步产出 + YouTube 大号发布）

完整流水线（全断点缓存，任意阶段中断均可秒级续跑，绝不重复扣费）：
  1. 拉取 https://ailgns.dev/api/meetings 每日 1–2 小时社区会议 MP3（自动 URL 去重 + 优先级精选）
  2. 音频母带精修（降噪 + 高低切 + 动态压缩 + -14 LUFS 播客响度标准，中文直接保留真人原声）
  3. Groq Whisper large-v3-turbo 并发分片精准转录（1.5 小时约 20 秒出稿）
  4. 旗舰 LLM 总编导（提炼 8–12 个深度章节 + 45–75 张动态洞察/数据黑板 + 四语术语校准翻译 + 封面与 SEO 文案）
  5. Google Gemini 3.8 Flash TTS 并发生成英/韩/印旗舰播客级真人感配音 + 动态时间轴无损重映射 + 6% 现场氛围混音
  6. Chromium Retina 黑板渲染 + 44 柱真实 FFT 发光声波 + libass 影院字幕 + 1080p24 单遍流式硬编合成
  7. 自动质量核验 + 16MB 流式分片上传 YouTube 大号（中文推订阅，英/韩/印不打扰老粉并自动归入语种播放列表）

用法示例：
  # 列出最新可制作的 1–2 小时重磅会议
  python3 longvideo_factory.py --list

  # 快速 2 分钟四语端到端冒烟验证（仅渲染前 120 秒检验音画/字幕/声波/封面全链路）
  python3 longvideo_factory.py --meeting a-648 --langs zh,en,ko,hi --sample-sec 120

  # 完整制作 1 场 1–2 小时四语长视频（默认先不上传，或加 --upload --privacy unlisted 发不公开预览）
  python3 longvideo_factory.py --meeting a-648 --langs zh,en,ko,hi --upload --privacy unlisted

  # 日更模式：自动挑选最新 1 场未做过的 1–2 小时重磅会议并四语同步发布
  python3 longvideo_factory.py --daily --upload --privacy public
"""
import argparse
import base64
import concurrent.futures
import datetime
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import wave
from pathlib import Path

import requests

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
from longvideo_renderer import (  # noqa: E402
    compose_long_video,
    fmt_hms,
    fmt_hms_full,
    get_ffmpeg,
    render_chromium_sub_track,
    render_plates_and_thumb,
    write_subtitles,
)
from longvideo_yt import upload_long_video  # noqa: E402
from longvideo_social import (  # noqa: E402
    cleanup_expired_r2_clips,
    format_social_report_lines,
    sync_episode_social,
)

MEETINGS_API = os.environ.get("AILGNS_MEETINGS_API", "https://ailgns.dev/api/meetings")
WORK_ROOT = Path(os.environ.get("LV_WORK_DIR", os.path.expanduser("~/.ailgns-video-factory/longvideo")))
STATE_FILE = WORK_ROOT / "processed_longvideos.json"
PLAYLIST_CACHE = WORK_ROOT / "yt_playlists.json"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"

ALL_LANGS = ("zh", "en", "ko", "hi")

# Gemini 3.8 Flash TTS 顶级财经播客声线配置
TTS_VOICE_CFG = {
    "en": {
        "voice": "Charon",
        "style": "Warm, authoritative Wall Street financial podcast host, calm and measured pacing, crisp broadcast articulation",
    },
    "ko": {
        "voice": "ko-kr-advisor-1",
        "style": "Professional Seoul financial broadcast anchor, warm, confident and crystal clear Korean diction, natural podcast pacing",
    },
    "hi": {
        "voice": "Sadaltager",
        "style": "Standard Delhi Hindi business podcast host, clear, warm, authoritative financial commentary, crisp pronunciation",
    },
}

GLOSSARY_TEXT = (
    "Strict Web3 / AiLGNS glossary (NEVER distort or mistranslate brand names):\n"
    "- AiLGNS -> AiLGNS (keep exact spelling)\n"
    "- LGNS -> LGNS (keep exact spelling)\n"
    "- gLGNS -> gLGNS (keep exact spelling)\n"
    "- Anubis / 阿努比斯 -> Anubis Chain / Anubis\n"
    "- Helix / 螺旋 -> Helix Protocol / Helix\n"
    "- Awake -> Awake\n"
    "- ailgns.dev -> ailgns.dev (keep exact URL)\n"
    "- 局长 OTC -> Captain OTC (en) / 국장 OTC (ko) / Captain OTC (hi)\n"
    "- LP 拼车 / 541 -> LP Pool Match / 50-40-10 split (en) / LP 풀 매칭 / 541 분배 (ko) / LP पूल मैच / 50-40-10 मॉडल (hi)\n"
    "- 涡轮 -> Turbine (en) / 터빈 (ko) / टर्बाइन (hi)\n"
    "- 算力 -> Hashrate / Computing Power (en) / 해시레이트 (ko) / हैशरेट (hi)\n"
    "- 质押 -> Staking (en) / 스테이킹 (ko) / स्टेकिंग (hi)\n"
    "- 通缩 -> Deflationary mechanism (en) / 디플레이션 구조 (ko) / डिफ्लेशनरी मॉडल (hi)\n"
)


def log(msg: str) -> None:
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def load_env_keys() -> dict:
    """从环境变量或本地/云端 .env 文件按需加载密钥（绝不打印任何密钥值）"""
    keys = {}
    want = ("GROQ_API_KEY", "DEEPSEEK_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "TG_BOT_TOKEN", "TG_OPS_CHAT_ID", "TG_REPORT_CHAT_ID")
    for k in want:
        if os.environ.get(k):
            keys[k] = os.environ[k].strip()
    env_candidates = [
        Path("/opt/ailgns-video-factory/.env"),
        Path("/opt/ailgns-growth-os/.env"),
        Path(os.path.expanduser("~/.ailgns-video-factory/.env")),
        Path(os.path.expanduser("~/.ailgns-longvideo.env")),
    ]
    for p in env_candidates:
        if not p.exists():
            continue
        for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
            s = line.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            k, v = s.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k in want and v and not keys.get(k):
                keys[k] = v
    # 自动兜底读取 telegram_channel.json 的站长私聊 report_chat_id 与 bot_token
    tg_json = Path(os.path.expanduser("~/.ailgns-growth-studio/credentials/telegram_channel.json"))
    if tg_json.exists():
        try:
            td = json.loads(tg_json.read_text(encoding="utf-8"))
            if td.get("report_chat_id") and not keys.get("TG_REPORT_CHAT_ID"):
                keys["TG_REPORT_CHAT_ID"] = str(td["report_chat_id"]).strip()
            if td.get("bot_token") and not keys.get("TG_BOT_TOKEN"):
                keys["TG_BOT_TOKEN"] = str(td["bot_token"]).strip()
        except Exception:
            pass
    return keys


def probe_duration(path_or_url: str) -> float:
    ff = get_ffmpeg()
    p = subprocess.run([ff, "-hide_banner", "-i", str(path_or_url)], capture_output=True, text=True, timeout=25)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", p.stderr or "")
    if not m:
        return 0.0
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))


def fetch_audio_meetings() -> list:
    r = requests.get(MEETINGS_API, headers={"User-Agent": UA}, timeout=25)
    r.raise_for_status()
    items = [x for x in (r.json().get("items") or []) if x.get("kind") == "audio" and x.get("audio")]
    # 按 URL 去重（防止上游填重同一音频链接）
    seen_urls = set()
    uniq = []
    for it in items:
        u = str(it.get("audio") or "").strip()
        if u in seen_urls:
            continue
        seen_urls.add(u)
        uniq.append(it)
    return uniq


def parse_meeting_speaker(title: str) -> tuple:
    """从类似 '12月19日高能早会 谭总 星星' 提取 (会议简称, 主讲人, 头像首字)"""
    t = str(title or "").strip()
    parts = [p for p in re.split(r"\s+", t) if p]
    if len(parts) >= 2:
        session = parts[0]
        speaker = " · ".join(parts[1:])
    else:
        session = t or "社区深度会议"
        speaker = "社区主讲嘉宾"
    init = speaker[0] if speaker else "A"
    return session, speaker, init


def select_daily_meeting(meetings: list, min_sec: int = 2700) -> dict:
    done_ids = set()
    if STATE_FILE.exists():
        try:
            st = json.loads(STATE_FILE.read_text(encoding="utf-8"))
            done_ids = set(st.get("done_ids") or [])
        except Exception:
            pass

    def prio(it):
        t = str(it.get("title") or "")
        date = str(it.get("date") or "")
        score = 3 if "晚会" in t else (2 if "高能早会" in t else (1 if "共识早会" in t else 0))
        return (date, score, it.get("id", ""))

    cands = [x for x in meetings if x.get("id") not in done_ids]
    cands.sort(key=prio, reverse=True)
    for it in cands[:12]:
        dur = probe_duration(it["audio"])
        if dur >= min_sec:
            it["_dur"] = dur
            return it
    raise RuntimeError(f"未找到未制作且时长 >= {min_sec}s 的社区会议音频")


def download_and_master_zh_audio(audio_url: str, work_dir: Path, sample_sec: int = 0) -> tuple:
    """下载原始会议 MP3 并执行广播级母带精修（降噪/滤波/压缩/-14 LUFS），返回 (master_wav, duration_sec)"""
    raw_mp3 = work_dir / "source_raw.mp3"
    master_wav = work_dir / (f"master_zh_{sample_sec}s.wav" if sample_sec > 0 else "master_zh.wav")
    if master_wav.exists() and master_wav.stat().st_size > 100000:
        dur = probe_duration(master_wav)
        if dur > 10:
            log(f"  ♻️ 复用已精修中文母带: {master_wav.name} ({fmt_hms_full(dur)})")
            return master_wav, dur

    if not raw_mp3.exists() or raw_mp3.stat().st_size < 100000:
        log(f"  ⬇️ 下载原会议长音频...")
        with requests.get(audio_url, headers={"User-Agent": UA}, stream=True, timeout=180) as r:
            r.raise_for_status()
            tmp = work_dir / "source_raw.mp3.tmp"
            with open(tmp, "wb") as f:
                for chunk in r.iter_content(chunk_size=1024 * 256):
                    if chunk:
                        f.write(chunk)
            tmp.replace(raw_mp3)

    ff = get_ffmpeg()
    log("  🎚️ 执行中文原声广播级母带精修（降噪 + 压缩 + -14 LUFS 响度标准）...")
    cmd = [ff, "-y", "-hide_banner", "-loglevel", "error"]
    if sample_sec > 0:
        # 冒烟样片默认从第 4 分钟开讲处截取，避开暖场空白
        total_raw = probe_duration(raw_mp3)
        ss = 240 if total_raw > sample_sec + 300 else 0
        cmd += ["-ss", str(ss), "-t", str(sample_sec)]
    cmd += [
        "-i", str(raw_mp3),
        "-af", "highpass=f=75,lowpass=f=13500,afftdn=nf=-24,acompressor=threshold=-20dB:ratio=3:attack=15:release=150,loudnorm=I=-14:TP=-1.5:LRA=9",
        "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le",
        str(master_wav),
    ]
    subprocess.run(cmd, check=True)
    dur = probe_duration(master_wav)
    log(f"  ✅ 中文母带精修完成: {fmt_hms_full(dur)} ({master_wav.stat().st_size / (1024*1024):.1f} MB)")
    return master_wav, dur


def transcribe_zh_groq(master_wav: Path, total_sec: float, keys: dict, work_dir: Path) -> list:
    """将 1–2 小时母带按 10 分钟切片并发调用 Groq Whisper large-v3-turbo 精准转写，带完整磁盘缓存"""
    cache_p = work_dir / f"transcript_zh_{int(round(total_sec))}s.json"
    if cache_p.exists():
        segs = json.loads(cache_p.read_text(encoding="utf-8"))
        if segs:
            log(f"  ♻️ 复用已转录中文逐字稿: {len(segs)} 条时间轴字幕")
            return segs

    groq_key = keys.get("GROQ_API_KEY")
    if not groq_key:
        raise RuntimeError("缺少 GROQ_API_KEY，无法转录 1–2 小时音频")

    ff = get_ffmpeg()
    chunk_dir = work_dir / "asr_chunks"
    chunk_dir.mkdir(parents=True, exist_ok=True)
    chunk_sec = 600  # 10 min per chunk (~4.5MB at 64kbps mono)
    n_chunks = max(1, int(math.ceil(total_sec / chunk_sec)))
    chunks = []
    for ci in range(n_chunks):
        st = ci * chunk_sec
        dur = min(chunk_sec, total_sec - st)
        if dur < 1.0:
            continue
        mp3_p = chunk_dir / f"c_{ci:03d}.mp3"
        if not mp3_p.exists():
            subprocess.run([
                ff, "-y", "-hide_banner", "-loglevel", "error",
                "-ss", f"{st:.2f}", "-t", f"{dur:.2f}", "-i", str(master_wav),
                "-ar", "16000", "-ac", "1", "-b:a", "64k", str(mp3_p)
            ], check=True)
        chunks.append((ci, st, mp3_p))

    log(f"  🎙️ Groq Whisper 并发转录 {len(chunks)} 片（总长 {fmt_hms_full(total_sec)}）...")

    def _one(args):
        ci, offset, mp3_p = args
        for attempt in range(1, 5):
            try:
                with open(mp3_p, "rb") as f:
                    resp = requests.post(
                        "https://api.groq.com/openai/v1/audio/transcriptions",
                        headers={"Authorization": f"Bearer {groq_key}"},
                        files={"file": (mp3_p.name, f, "audio/mpeg")},
                        data={
                            "model": "whisper-large-v3-turbo",
                            "language": "zh",
                            "response_format": "verbose_json",
                            "temperature": "0",
                            "prompt": "AiLGNS, LGNS, gLGNS, Anubis, Helix, Awake, ailgns.dev, LP 拼车, 541 分账, 涡轮, 算力, 质押, 债券, 局长 OTC",
                        },
                        timeout=120,
                    )
                if resp.status_code == 429:
                    time.sleep(attempt * 5)
                    continue
                resp.raise_for_status()
                d = resp.json()
                out = []
                for s in d.get("segments") or []:
                    txt = str(s.get("text") or "").strip()
                    if not txt:
                        continue
                    out.append({
                        "start": round(float(s["start"]) + offset, 2),
                        "end": round(float(s["end"]) + offset, 2),
                        "text": txt,
                    })
                return ci, out
            except Exception as e:
                if attempt == 4:
                    raise RuntimeError(f"Groq Whisper 分片 {ci} 失败: {e}") from e
                time.sleep(attempt * 3)
        return ci, []

    all_res = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        for ci, segs in sorted(ex.map(_one, chunks), key=lambda x: x[0]):
            all_res.extend(segs)

    # 清洗重复幻觉句与超短噪声
    cleaned = []
    for s in all_res:
        txt = re.sub(r"\s+", " ", s["text"]).strip()
        if not txt or len(txt) < 2:
            continue
        if cleaned and cleaned[-1]["text"] == txt and (s["start"] - cleaned[-1]["end"]) < 2.0:
            continue
        cleaned.append(s)

    cache_p.write_text(json.dumps(cleaned, ensure_ascii=False, indent=2), encoding="utf-8")
    log(f"  ✅ 中文逐字稿完成: {len(cleaned)} 条分段")
    return cleaned


def _extract_json(text: str) -> dict:
    s = str(text or "").strip()
    m = re.search(r"```(?:json)?\s*(\{[\s\S]*\}|\[[\s\S]*\])\s*```", s)
    if m:
        s = m.group(1)
    else:
        i1 = s.find("{")
        i2 = s.rfind("}")
        if i1 >= 0 and i2 > i1:
            s = s[i1:i2 + 1]
    return json.loads(s)


def call_llm_json(system_prompt: str, user_prompt: str, keys: dict, max_tokens: int = 8192) -> dict:
    """优先调用 DeepSeek V4 / Chat（稳、快、便宜、中文金融理解极强），失败自动回落 Gemini 3.8/4"""
    ds_key = keys.get("DEEPSEEK_API_KEY")
    gem_key = keys.get("GEMINI_API_KEY")
    last_err = None

    if ds_key:
        for model in ("deepseek-chat",):
            for attempt in range(1, 4):
                try:
                    resp = requests.post(
                        "https://api.deepseek.com/chat/completions",
                        headers={"Authorization": f"Bearer {ds_key}", "Content-Type": "application/json"},
                        json={
                            "model": model,
                            "messages": [
                                {"role": "system", "content": system_prompt},
                                {"role": "user", "content": user_prompt},
                            ],
                            "response_format": {"type": "json_object"},
                            "temperature": 0.25,
                            "max_tokens": max_tokens,
                        },
                        timeout=180,
                    )
                    if resp.status_code == 429:
                        time.sleep(attempt * 5)
                        continue
                    resp.raise_for_status()
                    txt = resp.json()["choices"][0]["message"]["content"]
                    return _extract_json(txt)
                except Exception as e:
                    last_err = e
                    time.sleep(attempt * 2)

    if gem_key:
        for attempt in range(1, 4):
            try:
                resp = requests.post(
                    "https://generativelanguage.googleapis.com/v1beta/interactions",
                    headers={"x-goog-api-key": gem_key, "Content-Type": "application/json"},
                    json={
                        "model": "gemini-4-hydrogen",
                        "system_instruction": system_prompt,
                        "input": user_prompt,
                        "response_format": {"type": "text", "mime_type": "application/json"},
                        "store": False,
                    },
                    timeout=180,
                )
                resp.raise_for_status()
                d = resp.json()
                txt = ""
                for st in d.get("steps") or d.get("outputs") or []:
                    if isinstance(st, dict):
                        if st.get("type") == "text" and st.get("text"):
                            txt += st["text"]
                        for c in st.get("content") or []:
                            if isinstance(c, dict) and c.get("type") == "text":
                                txt += c.get("text", "")
                return _extract_json(txt)
            except Exception as e:
                last_err = e
                time.sleep(attempt * 3)

    raise RuntimeError(f"LLM JSON 调用失败: {last_err}")


def group_segments_into_blocks(segments: list, target_sec: float = 55.0) -> list:
    """将零散 Whisper 短句合并为自然语义播音段落（每段 45–65 秒，便于高质量翻译与流式播客 TTS 配音）"""
    blocks = []
    cur_segs = []
    for s in segments:
        if not cur_segs:
            cur_segs.append(s)
            continue
        span = s["end"] - cur_segs[0]["start"]
        cur_chars = sum(len(x["text"]) for x in cur_segs)
        ends_sent = bool(re.search(r"[。！？!?\.]$", cur_segs[-1]["text"]))
        if (span >= target_sec and ends_sent) or span >= target_sec + 18 or cur_chars >= 260:
            blocks.append({
                "idx": len(blocks),
                "start": cur_segs[0]["start"],
                "end": cur_segs[-1]["end"],
                "text_zh": "".join(x["text"] + ("，" if not re.search(r"[，。！？、；：,\.!?]$", x["text"]) else "") for x in cur_segs).rstrip("，"),
                "segs": cur_segs,
            })
            cur_segs = [s]
        else:
            cur_segs.append(s)
    if cur_segs:
        blocks.append({
            "idx": len(blocks),
            "start": cur_segs[0]["start"],
            "end": cur_segs[-1]["end"],
            "text_zh": "".join(x["text"] + ("，" if not re.search(r"[，。！？、；：,\.!?]$", x["text"]) else "") for x in cur_segs).rstrip("，"),
            "segs": cur_segs,
        })
    return blocks


def plan_zh_editorial(meeting: dict, blocks: list, total_sec: float, keys: dict, work_dir: Path) -> dict:
    """旗舰编导：为整场 1–2 小时会议生成章节结构、YouTube SEO 标题简介、16:9 封面文案与每张动态黑板"""
    cache_p = work_dir / f"editorial_zh_{int(round(total_sec))}s.json"
    if cache_p.exists():
        log("  ♻️ 复用已策划的中文总编导方案")
        return json.loads(cache_p.read_text(encoding="utf-8"))

    # 构造压缩版全片时间轴摘要喂给总编导
    outline_lines = []
    for b in blocks:
        snippet = b["text_zh"][:160]
        outline_lines.append(f"[{b['idx']:02d} | {fmt_hms(b['start'])}-{fmt_hms(b['end'])}] {snippet}")
    outline_text = "\n".join(outline_lines)

    target_chaps = max(2, min(10, int(round(total_sec / 480.0)))) if total_sec >= 900 else max(2, min(4, len(blocks)))
    sys_p = (
        "你是拥有百万粉丝的顶级 Web3 / 加密财经 YouTube 爆款频道主编，极度精通高点击率（CTR）爆款标题党写作与长青流量运营。"
        "你必须基于真实演讲议题放大情绪张力、悬念感、认知反差与紧迫感，严禁在标题或封面中出现任何日期（如几月几号、年份）或“早会/午会/晚会/会议记录”等流水账词汇；"
        "严禁虚构不存在的保本承诺。输出严格 JSON。"
    )
    user_p = f"""会议原信息（仅供参考讲师与内容，严禁把日期写进标题！）：{meeting['title']}
总时长：{fmt_hms_full(total_sec)}（共 {len(blocks)} 个语义段）

{GLOSSARY_TEXT}

全片时间轴摘要：
{outline_text[:28000]}

请输出严格 JSON，字段如下：
{{
  "yt_title": "极具激情与点击欲的 YouTube 爆款中文标题党（45-70字，零日期！严禁出现几月几号/早会/午会/晚会！用强情绪钩子如：99%的人还没看懂！/ 彻底讲透！/ 惊人底层逻辑！/ 财富周期重构！自然融入 AiLGNS、Anubis公链、LGNS 霸屏词）",
  "yt_summary": "2-3 段有感染力的中文视频简介，点出核心震撼看点与适合人群（不写过期日期）",
  "tags": ["AiLGNS", "Anubis公链", "LGNS", "Helix", ... 共12-16个高质量中文与Web3搜索标签],
  "thumb": {{
    "badge": "顶部常青激情徽章（严禁写日期！如：AiLGNS 核心深度解密 · 完整精修）",
    "line1": "超大封面第一行冲击钩子（4-8字，如：99%的人没看懂）",
    "line2": "超大封面第二行金字爆点（6-9字，如：双通缩＋LP翻身密码）",
    "sub": "底部副标题（无日期！如：核心导师深度拆解 · 完整章节精修 · ailgns.dev）"
  }},
  "chapters": [
    {{
      "start_block": 0,
      "title": "简洁有力的章节名（8-16字）",
      "highlight": "标题中最想用紫金高亮的2-5个核心词（必须是title子串）",
      "bullets": ["本章看点1（10-16字）", "本章看点2", "本章看点3"]
    }}
  ]
}}
要求：
1. chapters 共 {target_chaps} 个，第 1 个 start_block 必须为 0，后续 start_block 严格递增且均匀覆盖全部 {len(blocks)} 个段落。
2. 标题与封面严禁出现任何日期数字（如 12.19、12月19日、2026）和“早会/午会/晚会”等字眼，做成常青爆款！
3. 所有文字严格简体中文（品牌词保留英文如 AiLGNS / LGNS / Anubis / Helix / LP）。
"""
    log(f"  🧠 旗舰编导正在策划 {target_chaps} 个深度章节、SEO 标题与封面...")
    plan = call_llm_json(sys_p, user_p, keys, max_tokens=4096)

    # 为每 ~1–2 个 blocks（每 70–110 秒）并行生成高密度动态视觉黑板（彻底杜绝静态死图！）
    # 把 blocks 按 2 个一组打包生成 1 张动态黑板（1.2 小时约 40 张精雕黑板，每张停留 ~90 秒，绝不卡死）
    group_size = 2 if len(blocks) >= 8 else 1
    slide_groups = []
    for i in range(0, len(blocks), group_size):
        grp = blocks[i:i + group_size]
        slide_groups.append((len(slide_groups), grp))

    log(f"  🎨 并发提炼 {len(slide_groups)} 张动态演播室认知/数据黑板...")

    def _gen_slide_batch(batch_items):
        batch_desc = []
        for s_idx, grp in batch_items:
            kind = "data" if (s_idx % 3 == 2) else "insight"
            txt = " ".join(b["text_zh"] for b in grp)[:900]
            batch_desc.append(f"--- SLIDE {s_idx} (kind={kind}, blocks={grp[0]['idx']}..{grp[-1]['idx']}) ---\n{txt}")
        sp = (
            "你是 Bloomberg Crypto 演播室高级视觉编辑，负责把演讲原话提炼成高密度、极易扫读的 16:9 黑板卡片。"
            "严格基于给定演讲内容提炼，绝不虚构具体收益率或未提及数字！输出严格 JSON。"
        )
        up = f"""请为下面 {len(batch_items)} 个片段各生成 1 张演播室黑板卡片 JSON：
{chr(10).join(batch_desc)}

返回严格 JSON：{{"slides": [ ... ]}}，每项必须包含：
- "slide_idx": 整数（与 SLIDE 编号完全一致）
- "kind": "insight" 或 "data"（严格遵照上面每个 SLIDE 括号里指定的 kind！）
- "headline": 主标题（12-22字，精炼有力）
- "highlight": headline 中 2-5 个高光核心词（必须是 headline 子串）
- "sublead": 一行导语（18-32字）
- "takeaway": 底部一句话核心结论（16-28字，不要带前缀）
- 当 kind=="insight" 时提供 "active_point": 0或1或2, "points": 严格3条 [{{"title":"10-18字","desc":"18-36字"}}]
- 当 kind=="data" 时提供 "kpis": 严格3条 [{{"label":"6-12字","value":"2-8字精炼关键词或演讲提及数字","sub":"8-16字"}}], "flow": 严格3步 [{{"title":"6-12字","desc":"14-26字"}}]
"""
        res = call_llm_json(sp, up, keys, max_tokens=6000)
        return res.get("slides") or []

    # 每次 6 张打包并发提炼
    slide_batches = [slide_groups[i:i + 6] for i in range(0, len(slide_groups), 6)]
    slides_by_idx = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        for res_list in ex.map(_gen_slide_batch, slide_batches):
            for s in res_list:
                if isinstance(s, dict) and "slide_idx" in s:
                    slides_by_idx[int(s["slide_idx"])] = s

    slides_out = []
    for s_idx, grp in slide_groups:
        sl = slides_by_idx.get(s_idx) or {
            "kind": "insight",
            "headline": grp[0]["text_zh"][:20],
            "highlight": "",
            "sublead": "社区深度会议核心观点同步提炼",
            "active_point": 0,
            "points": [
                {"title": "本节核心论点", "desc": grp[0]["text_zh"][:45]},
                {"title": "生态协同视角", "desc": grp[-1]["text_zh"][:45]},
                {"title": "链上透明核验", "desc": "所有机制与数据均可在 Anubis 链上实时查阅。"},
            ],
            "takeaway": "理性理解底层机制，用长期视角把握生态复利",
        }
        sl["start_block"] = grp[0]["idx"]
        sl["end_block"] = grp[-1]["idx"]
        slides_out.append(sl)

    plan["slides"] = slides_out
    cache_p.write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
    log(f"  ✅ 中文总编导方案就绪: {len(plan.get('chapters') or [])} 章节 / {len(slides_out)} 张动态黑板")
    return plan


def translate_language_pack(lang: str, blocks: list, zh_plan: dict, speaker_zh: str, keys: dict, work_dir: Path) -> dict:
    """将全片逐字稿语义块 + 章节 + 动态黑板 + 封面 + SEO 文案 100% 本地化为目标母语（en/ko/hi），零中文残留"""
    cache_p = work_dir / f"pack_{lang}_{len(blocks)}b.json"
    if cache_p.exists():
        cached = json.loads(cache_p.read_text(encoding="utf-8"))
        if cached.get("speaker_name") and not re.search(r"[\u4e00-\u9fff]", str(cached.get("speaker_name"))):
            log(f"  ♻️ [{lang}] 复用已翻译完整母语脚本与黑板包")
            return cached

    lang_name = {"en": "idiomatic financial podcast English", "ko": "natural Seoul financial broadcast Korean (한국어)", "hi": "clear, natural Standard Delhi business podcast Hindi (हिन्दी in Devanagari script)"}[lang]

    # 1) 并发翻译全片播音逐字稿（每 6 个 blocks 打包一次，保持上下文连贯）
    log(f"  🌐 [{lang}] 并发翻译 {len(blocks)} 个播音语义段 + {len(zh_plan['slides'])} 张黑板...")
    block_batches = [blocks[i:i + 6] for i in range(0, len(blocks), 6)]

    def _tr_blocks(grp):
        payload = [{"idx": b["idx"], "zh": b["text_zh"]} for b in grp]
        sp = (
            f"You are a senior crypto & macro finance broadcast translator adapting a Chinese conference talk into {lang_name}. "
            "Translate faithfully into smooth, spoken podcast sentences (no robotic word-for-word translation, no Chinese characters left behind, no meta commentary). "
            "Keep length concise enough for natural speaking pace. Output strict JSON."
        )
        up = f"""{GLOSSARY_TEXT}

Translate each item's "zh" text into {lang_name}. Keep exact "idx".
Return JSON: {{"items": [{{"idx": 0, "text": "..."}}]}}

Input:
{json.dumps(payload, ensure_ascii=False)}"""
        res = call_llm_json(sp, up, keys, max_tokens=6000)
        return res.get("items") or []

    tr_blocks_map = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        for res_list in ex.map(_tr_blocks, block_batches):
            for it in res_list:
                if isinstance(it, dict) and "idx" in it:
                    tr_blocks_map[int(it["idx"])] = str(it.get("text") or "").strip()

    # 2) 翻译顶层元数据 + 讲师名 + 章节 + 封面
    top_src = {
        "speaker_name": speaker_zh,
        "yt_title": zh_plan["yt_title"],
        "yt_summary": zh_plan["yt_summary"],
        "tags": zh_plan["tags"],
        "thumb": zh_plan["thumb"],
        "chapters": zh_plan["chapters"],
    }
    sp_top = (
        f"Adapt and localize this YouTube viral crypto video metadata, speaker_name (romanize/localize cleanly with ZERO Chinese characters), thumbnail copy, and chapter list into {lang_name}. "
        "Make yt_title a high-CTR, exciting, passion-driven viral YouTube headline (curiosity, urgency, big reveal — NEVER include dates like Dec 19 / 12.19 / 2026 or boring words like 'Morning Meeting'!). "
        "Keep yt_title concise (45-62 chars body so with 'AiLGNS · Anubis Chain · LGNS | ' prefix it stays <=100 chars without truncation!). "
        "ZERO Chinese characters allowed anywhere in output! Keep thumbnail line1 & line2 ultra punchy and short (2-5 words each, zero dates). "
        "Keep 'highlight' as an exact substring of the translated 'title'. Keep 'start_block' integers unchanged. Return strict JSON with identical keys."
    )
    top_tr = call_llm_json(sp_top, f"{GLOSSARY_TEXT}\n\nSource JSON:\n{json.dumps(top_src, ensure_ascii=False)}", keys, max_tokens=4096)

    # 3) 并发翻译所有动态视觉黑板（每 6 张一组）
    slides_src = zh_plan["slides"]
    sl_batches = [slides_src[i:i + 6] for i in range(0, len(slides_src), 6)]

    def _tr_slides(grp):
        sp_s = (
            f"Localize these 16:9 broadcast slide decks into {lang_name}. "
            "ZERO Chinese characters allowed! Keep copy punchy, concise, broadcast-grade. "
            "Keep 'kind', 'start_block', 'end_block', 'active_point' unchanged, and ensure 'highlight' is an exact substring of the translated 'headline'. "
            "Return strict JSON: {\"slides\": [...]}"
        )
        res = call_llm_json(sp_s, f"{GLOSSARY_TEXT}\n\nSlides JSON:\n{json.dumps(grp, ensure_ascii=False)}", keys, max_tokens=6000)
        return res.get("slides") or grp

    tr_slides = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        for batch_out in ex.map(_tr_slides, sl_batches):
            tr_slides.extend(batch_out)

    # 兜底对齐数量
    while len(tr_slides) < len(slides_src):
        tr_slides.append(tr_slides[-1] if tr_slides else slides_src[0])

    fallback_spk = {"en": "Community Keynote (EN Dub)", "ko": "커뮤니티 핵심 세션 (한국어)", "hi": "कम्युनिटी कीनोट (हिन्दी डब)"}[lang]
    spk_clean = str(top_tr.get("speaker_name") or "").strip()
    if not spk_clean or re.search(r"[\u4e00-\u9fff]", spk_clean):
        spk_clean = fallback_spk

    pack = {
        "lang": lang,
        "speaker_name": spk_clean,
        "yt_title": top_tr.get("yt_title") or zh_plan["yt_title"],
        "yt_summary": top_tr.get("yt_summary") or zh_plan["yt_summary"],
        "tags": top_tr.get("tags") or zh_plan["tags"],
        "thumb": top_tr.get("thumb") or zh_plan["thumb"],
        "chapters": top_tr.get("chapters") or zh_plan["chapters"],
        "slides": tr_slides[:len(slides_src)],
        "block_texts": [tr_blocks_map.get(b["idx"], b["text_zh"]) for b in blocks],
    }
    cache_p.write_text(json.dumps(pack, ensure_ascii=False, indent=2), encoding="utf-8")
    log(f"  ✅ [{lang}] 母语脚本与 {len(pack['slides'])} 张黑板翻译完成")
    return pack


def refine_zh_subtitle_cues(zh_segs: list) -> list:
    """将 Whisper 超过 34 字的中文长句按逗号/顿号按字数比例自然切分为 16-30 字的舒适字幕条，杜绝截断省略号"""
    out = []
    for seg in zh_segs:
        st, ed = float(seg["start"]), float(seg["end"])
        txt = re.sub(r"\s+", " ", str(seg.get("text") or "")).strip()
        if not txt or ed <= st + 0.1:
            continue
        if len(txt) <= 36:
            out.append({"start": st, "end": ed, "text": txt})
            continue
        parts = [p.strip() for p in re.split(r"(?<=[，。！？、；：,\.!?])", txt) if p.strip()]
        chunks = []
        buf = ""
        for p in parts:
            if buf and len(buf) + len(p) > 32:
                chunks.append(buf)
                buf = p
            else:
                buf += p
        if buf:
            chunks.append(buf)
        tot = sum(max(2, len(c)) for c in chunks)
        cur = st
        for i, c in enumerate(chunks):
            d = (ed - st) * (max(2, len(c)) / tot) if i < len(chunks) - 1 else max(0.25, ed - cur)
            out.append({"start": round(cur, 2), "end": round(min(ed, cur + d), 2), "text": c.strip("，,")})
            cur += d
    return out


def normalize_for_tts(text: str, lang: str) -> str:
    """仅用于外语 TTS 朗读规范化，防止 AiLGNS 被误读为 'aliens'"""
    s = str(text or "").strip()
    if lang == "en":
        s = re.sub(r"ailgns\.dev", "A-I-L-G-N-S dot dev", s, flags=re.IGNORECASE)
        s = re.sub(r"\bAiLGNS\b", "A-I-L-G-N-S", s)
        s = re.sub(r"\bLGNS\b", "L-G-N-S", s)
    elif lang == "ko":
        s = re.sub(r"ailgns\.dev", "에이아이 엘지엔에스 닷 데브", s, flags=re.IGNORECASE)
        s = re.sub(r"\bAiLGNS\b", "에이아이 엘지엔에스", s)
        s = re.sub(r"\bLGNS\b", "엘지엔에스", s)
    elif lang == "hi":
        s = re.sub(r"ailgns\.dev", "ए-आई-एल-जी-एन-एस डॉट डेव", s, flags=re.IGNORECASE)
        s = re.sub(r"\bAiLGNS\b", "ए-आई-एल-जी-एन-एस", s)
        s = re.sub(r"\bLGNS\b", "एल-जी-एन-एस", s)
    return s


def _pcm16_to_wav(pcm_bytes: bytes, sample_rate: int = 24000, channels: int = 1) -> bytes:
    """将 headerless 16-bit PCM (audio/l16) 封装为标准 RIFF WAV 字节"""
    import io
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)
    return buf.getvalue()


def synthesize_gemini_tts_block(text: str, lang: str, out_wav: Path, gem_key: str) -> float:
    """调用 Google Gemini 旗舰播客 TTS（4 级同声线自动容灾：3.8-flash -> 3.8-lite -> 3.1-flash -> 2.5-flash，彻底防 Tier1 100 RPD 中断）"""
    if out_wav.exists() and out_wav.stat().st_size > 4000:
        d = probe_duration(out_wav)
        if d > 0.5:
            return d

    cfg = TTS_VOICE_CFG[lang]
    spoken = normalize_for_tts(text, lang)
    # 30 核心播音室音色在 3.8 / 3.1 / 2.5 间声线一致；扩展音色如 ko-kr-advisor-1 降级到同款沉稳男声 Orus
    prebuilt_fallback = cfg["voice"] if "-" not in cfg["voice"] else "Orus"

    attempts = [
        ("interactions", "gemini-3.8-flash-tts", cfg["voice"]),
        ("interactions", "gemini-3.8-flash-lite-tts", cfg["voice"]),
        ("gen", "gemini-3.1-flash-tts-preview", prebuilt_fallback),
        ("gen", "gemini-2.5-flash-preview-tts", prebuilt_fallback),
    ]
    last_err = None
    for idx_a, (mode, model, voice_name) in enumerate(attempts, 1):
        for retry in range(2):
            try:
                if mode == "interactions":
                    payload = {
                        "model": model,
                        "input": [{
                            "type": "user_input",
                            "content": [{
                                "type": "text",
                                "text": spoken,
                                "annotations": [{"type": "speech_metadata", "style": cfg["style"]}],
                            }],
                        }],
                        "response_format": {"type": "audio"},
                        "generation_config": {"speech_config": [{"voice": voice_name}]},
                    }
                    resp = requests.post(
                        "https://generativelanguage.googleapis.com/v1beta/interactions",
                        headers={"x-goog-api-key": gem_key, "Content-Type": "application/json"},
                        json=payload,
                        timeout=120,
                    )
                else:
                    payload = {
                        "contents": [{"parts": [{"text": f"Speak in a calm, authoritative broadcast podcast tone:\n{spoken}"}]}],
                        "generationConfig": {
                            "responseModalities": ["AUDIO"],
                            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice_name}}},
                        },
                    }
                    resp = requests.post(
                        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                        headers={"x-goog-api-key": gem_key, "Content-Type": "application/json"},
                        json=payload,
                        timeout=120,
                    )

                if resp.status_code == 429:
                    last_err = f"HTTP 429 ({model}): {resp.text[:160]}"
                    # 日配额耗尽立即切下一个同声线备用模型，不白等！
                    if "per day" in resp.text.lower() or "rpd" in resp.text.lower():
                        break
                    time.sleep((retry + 1) * 4)
                    continue
                if resp.status_code in (500, 502, 503, 504):
                    last_err = f"HTTP {resp.status_code} ({model}): {resp.text[:160]}"
                    time.sleep((retry + 1) * 3)
                    continue
                resp.raise_for_status()
                d = resp.json()

                raw = b""
                if mode == "interactions":
                    aud_b64 = ""
                    mime = ""
                    for step in d.get("steps") or d.get("outputs") or []:
                        if isinstance(step, dict):
                            if step.get("type") == "audio" and step.get("data"):
                                aud_b64 = step["data"]; mime = step.get("mime_type", "")
                            for c in step.get("content") or []:
                                if isinstance(c, dict) and c.get("type") == "audio" and c.get("data"):
                                    aud_b64 = c["data"]; mime = c.get("mime_type", "")
                    if aud_b64:
                        raw = base64.b64decode(aud_b64)
                        if "l16" in mime.lower() or not raw.startswith(b"RIFF"):
                            raw = _pcm16_to_wav(raw, 24000, 1)
                else:
                    cands = d.get("candidates") or []
                    parts = ((cands[0].get("content") or {}).get("parts") or []) if cands else []
                    for pt in parts:
                        inl = pt.get("inlineData") or pt.get("inline_data") or {}
                        if inl.get("data"):
                            pcm = base64.b64decode(inl["data"])
                            raw = pcm if pcm.startswith(b"RIFF") else _pcm16_to_wav(pcm, 24000, 1)
                            break

                if len(raw) < 4000:
                    last_err = f"empty/short audio ({model})"
                    time.sleep(2)
                    continue
                tmp = out_wav.with_suffix(".tmp.wav")
                tmp.write_bytes(raw)
                dur = probe_duration(tmp)
                if dur < 0.4:
                    last_err = f"too short wav ({dur}s, {model})"
                    time.sleep(2)
                    continue
                tmp.replace(out_wav)
                return dur
            except Exception as e:
                last_err = f"{model}: {e}"
                time.sleep(2)

    raise RuntimeError(f"Gemini TTS [{lang}] 失败 ({out_wav.name}): {last_err}")


def split_block_into_subtitle_cues(text: str, start_sec: float, end_sec: float, lang: str) -> list:
    """将 45–65 秒的翻译播音段按自然句读比例拆为 4–7 秒/条的影院级精准字幕"""
    s = " ".join(str(text or "").strip().split())
    if not s or end_sec <= start_sec + 0.2:
        return []
    # Split on sentence punctuation
    if lang == "hi":
        parts = [p.strip() for p in re.split(r"(?<=[।?!\.])\s+", s) if p.strip()]
    else:
        parts = [p.strip() for p in re.split(r"(?<=[。！？\.?!])\s+", s) if p.strip()]
    if not parts:
        parts = [s]

    # Re-chunk overly short/long pieces into comfortable reading beats
    max_len = 56 if lang == "ko" else 92
    beats = []
    buf = ""
    for p in parts:
        if len(p) > max_len * 1.4:
            # Break long sentence on commas
            sub = [x.strip() for x in re.split(r"(?<=[,，;；])\s*", p) if x.strip()]
            for sp in sub:
                if buf and len(buf) + len(sp) + 1 > max_len:
                    beats.append(buf)
                    buf = sp
                else:
                    buf = (buf + " " + sp).strip() if buf else sp
        else:
            if buf and len(buf) + len(p) + 1 > max_len:
                beats.append(buf)
                buf = p
            else:
                buf = (buf + " " + p).strip() if buf else p
    if buf:
        beats.append(buf)

    total_chars = sum(max(4, len(b)) for b in beats)
    span = end_sec - start_sec
    cur = start_sec
    cues = []
    for i, b in enumerate(beats):
        w = max(4, len(b)) / total_chars
        dur = span * w if i < len(beats) - 1 else max(0.3, end_sec - cur)
        cues.append({"start": round(cur, 2), "end": round(min(end_sec, cur + dur), 2), "text": b})
        cur += dur
    return cues


def build_dubbed_master_audio(lang: str, block_texts: list, zh_master_wav: Path, keys: dict, work_dir: Path) -> tuple:
    """并发生成整场外语播客配音并无损拼接 + 6% 现场原声氛围混音 + -14 LUFS 精修，返回 (master_wav, block_timings, total_sec)"""
    gem_key = keys.get("GEMINI_API_KEY")
    if not gem_key:
        raise RuntimeError("缺少 GEMINI_API_KEY，无法调用 Gemini 3.8 Flash TTS")

    tts_dir = work_dir / f"tts_{lang}"
    tts_dir.mkdir(parents=True, exist_ok=True)
    master_wav = work_dir / f"master_{lang}_{len(block_texts)}b.wav"
    timing_p = work_dir / f"timings_{lang}_{len(block_texts)}b.json"

    if master_wav.exists() and timing_p.exists() and master_wav.stat().st_size > 100000:
        timings = json.loads(timing_p.read_text(encoding="utf-8"))
        dur = probe_duration(master_wav)
        if dur > 10 and len(timings) == len(block_texts):
            log(f"  ♻️ [{lang}] 复用已合成外语母带: {fmt_hms_full(dur)}")
            return master_wav, timings, dur

    log(f"  🗣️ [{lang}] Gemini 3.8 Flash TTS 并发合成 {len(block_texts)} 段旗舰播客配音...")
    tasks = [(i, txt, tts_dir / f"seg_{i:04d}.wav") for i, txt in enumerate(block_texts)]
    durs = {}

    def _run(args):
        i, txt, wp = args
        d = synthesize_gemini_tts_block(txt, lang, wp, gem_key)
        if (i + 1) % 10 == 0 or (i + 1) == len(block_texts):
            log(f"  [{lang}] TTS 进度: {i + 1}/{len(block_texts)}")
        return i, d

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        for i, d in ex.map(_run, tasks):
            durs[i] = d

    # 生成 0.30s 自然播音呼吸停顿静音片，与全部段统一转 48kHz 立体声拼接
    ff = get_ffmpeg()
    pause_sec = 0.30
    pause_wav = tts_dir / "_pause.wav"
    if not pause_wav.exists():
        subprocess.run([
            ff, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", f"anullsrc=r=48000:cl=stereo:d={pause_sec}",
            "-c:a", "pcm_s16le", str(pause_wav)
        ], check=True)

    concat_list = tts_dir / "concat.txt"
    c_lines = []
    timings = []
    cursor = 0.0
    for i in range(len(block_texts)):
        seg_raw = tts_dir / f"seg_{i:04d}.wav"
        seg_48k = tts_dir / f"seg_{i:04d}_48k.wav"
        if not seg_48k.exists():
            subprocess.run([
                ff, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(seg_raw), "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(seg_48k)
            ], check=True)
        d = durs[i]
        timings.append({"idx": i, "start": round(cursor, 3), "end": round(cursor + d, 3)})
        p_esc = str(seg_48k).replace("'", "'\\''")
        c_lines.append(f"file '{p_esc}'\n")
        cursor += d
        if i < len(block_texts) - 1:
            pp_esc = str(pause_wav).replace("'", "'\\''")
            c_lines.append(f"file '{pp_esc}'\n")
            cursor += pause_sec
    concat_list.write_text("".join(c_lines), encoding="utf-8")

    raw_voice_wav = tts_dir / "voice_joined.wav"
    subprocess.run([
        ff, "-y", "-hide_banner", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(concat_list),
        "-c:a", "pcm_s16le", str(raw_voice_wav)
    ], check=True)

    # 纯净外语播客母带精修（完全静音中文原声，零人声串扰，统一 -14 LUFS 广播响度标准）
    log(f"  🎚️ [{lang}] 执行纯净外语播客母带精修（原声已完全消音 · -14 LUFS）...")
    subprocess.run([
        ff, "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(raw_voice_wav),
        "-af", "highpass=f=65,acompressor=threshold=-18dB:ratio=2.5:attack=12:release=140,loudnorm=I=-14:TP=-1.5:LRA=9",
        "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le",
        str(master_wav),
    ], check=True)

    total_sec = probe_duration(master_wav)
    timing_p.write_text(json.dumps(timings, ensure_ascii=False, indent=2), encoding="utf-8")
    log(f"  ✅ [{lang}] 外语母带就绪: {fmt_hms_full(total_sec)}")
    return master_wav, timings, total_sec


def build_language_timeline(lang: str, pack: dict, block_timings: list, total_sec: float) -> tuple:
    """将章节与动态黑板按该语种真实音轨时间轴严格对齐，输出 (chapters_timed, visual_timeline, bumper_windows)"""
    n_b = len(block_timings)

    def blk_start(bi: int) -> float:
        bi = max(0, min(n_b - 1, int(bi)))
        return float(block_timings[bi]["start"])

    def blk_end(bi: int) -> float:
        bi = max(0, min(n_b - 1, int(bi)))
        return float(block_timings[bi]["end"])

    raw_chaps = pack.get("chapters") or [{"start_block": 0, "title": "Full Session", "bullets": []}]
    chapters = []
    for idx, ch in enumerate(raw_chaps):
        sb = int(ch.get("start_block", 0)) if idx > 0 else 0
        st = 0.0 if idx == 0 else blk_start(sb)
        chapters.append({
            "idx": idx,
            "start_block": sb,
            "start": round(st, 2),
            "end": round(total_sec, 2),
            "title": ch.get("title", f"Chapter {idx + 1}"),
            "highlight": ch.get("highlight", ""),
            "bullets": ch.get("bullets") or [],
        })
    for idx in range(len(chapters) - 1):
        chapters[idx]["end"] = max(chapters[idx]["start"] + 5.0, chapters[idx + 1]["start"])

    def chap_for_time(t: float) -> int:
        res = 0
        for idx, ch in enumerate(chapters):
            if t >= ch["start"] - 0.1:
                res = idx
        return res

    # 构建时间轴：每章开头插 3.0s 电影级章节全屏过场卡，其余无缝衔接每张动态视觉黑板
    slides = pack.get("slides") or []
    bumper_sec = 3.0
    events = []
    for sl in slides:
        s_t = blk_start(sl.get("start_block", 0))
        e_t = blk_end(sl.get("end_block", n_b - 1))
        events.append({"start": s_t, "end": e_t, "slide": sl})
    if events:
        events[0]["start"] = 0.0
        events[-1]["end"] = total_sec
        for i in range(len(events) - 1):
            events[i]["end"] = events[i + 1]["start"]

    # Insert chapter bumper slices cleanly
    timeline = []
    bumper_windows = []
    chap_inserted = set()
    for ev in events:
        st, ed, sl = ev["start"], ev["end"], ev["slide"]
        if ed <= st + 0.2:
            continue
        ci = chap_for_time(st + 0.2)
        if ci not in chap_inserted and (ed - st) > bumper_sec + 2.0:
            chap_inserted.add(ci)
            b_end = st + bumper_sec
            timeline.append({"type": "bumper", "start": st, "end": b_end, "chap_idx": ci, "slide": sl})
            bumper_windows.append((st, b_end))
            timeline.append({"type": "deck", "start": b_end, "end": ed, "chap_idx": ci, "slide": sl})
        else:
            timeline.append({"type": "deck", "start": st, "end": ed, "chap_idx": ci, "slide": sl})

    return chapters, timeline, bumper_windows


def ensure_seo_title(raw_title: str, lang: str) -> str:
    """强制保证每条四语视频标题：1) 零日期（自动剥离几月几号/Dec 19等）；2) 必带 AiLGNS + Anubis 公链/Chain + LGNS 霸屏词；3) <=100字不砍词"""
    t = " ".join(str(raw_title or "").strip().split())
    # 自动剥离任何残留日期与“早会/午会/晚会”流水账词，保持常青高点击标题党
    t = re.sub(r"\b20\d{2}[.\-/年]\d{1,2}[.\-/月]\d{1,2}日?\b", "", t)
    t = re.sub(r"\b\d{1,2}月\d{1,2}日?\s*(?:高能|共识)?(?:早会|午会|晚会)?", "", t)
    t = re.sub(r"\b\d{1,2}\.\d{1,2}\s*(?:高能|共识)?(?:早会|午会|晚会)?", "", t)
    t = re.sub(r"\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?:,?\s*20\d{2})?\b", "", t, flags=re.IGNORECASE)
    t = re.sub(r"\b\d{1,2}월\s*\d{1,2}일\b", "", t)
    t = re.sub(r"\s{2,}", " ", t).strip("｜|·-—:： ")

    prefixes = {
        "zh": "AiLGNS · Anubis公链 · LGNS｜",
        "en": "AiLGNS · Anubis Chain · LGNS | ",
        "ko": "AiLGNS · Anubis 체인 · LGNS | ",
        "hi": "AiLGNS · Anubis चेन · LGNS | ",
    }
    low = t.lower()
    has_all = ("ailgns" in low) and ("anubis" in low) and bool(re.search(r"(?<![a-z])lgns(?![a-z])", low))
    if has_all and (lang != "zh" or "公链" in t) and len(t) <= 100:
        return t
    pref = prefixes.get(lang, prefixes["en"])
    cleaned = re.sub(r"^(?:AiLGNS|Anubis|LGNS)[\s·\|\-｜/]*", "", t, flags=re.IGNORECASE).strip("｜|·- ")
    if lang != "zh":
        cleaned = cleaned.replace("【", "[").replace("】", "]").replace("：", ": ")
    if lang == "en":
        cleaned = re.sub(r"^Full\s+(?:Refined|Mastered|Studio)\s+Edition[:\s\-—]+", "", cleaned, flags=re.IGNORECASE)
    max_body = 100 - len(pref)
    if len(cleaned) <= max_body:
        body = cleaned
    elif lang == "zh":
        body = cleaned[:max_body].rstrip(" ,，、:-—|｜")
    else:
        cut = cleaned[:max_body]
        if " " in cut:
            cut = cut.rsplit(" ", 1)[0]
        body = cut.rstrip(" ,，、:-—|｜")
    return (pref + body)[:100]


def build_youtube_description(lang: str, pack: dict, chapters: list, total_sec: float) -> str:
    """组装包含顶部前 3 行黄金外露（官网 + 邀请链接）+ 标准 YouTube Chapters（00:00 开头）的高转化简介"""
    ch_lines = []
    for i, ch in enumerate(chapters):
        ts = "00:00" if i == 0 else fmt_hms(ch["start"])
        ch_lines.append(f"{ts} {ch['title']}")
    chapters_block = "\n".join(ch_lines)
    invite = "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322"

    tpl = {
        "zh": (
            f"🌐 AiLGNS 官网（0 费 OTC · LP 拼车 · 一键涡轮 · Anubis 公链中文账本）：https://ailgns.dev/?from=yt_long_zh\n"
            f"🔗 官方社区邀请链接：{invite}\n"
            f"📌 关键词：AiLGNS｜Anubis 公链｜LGNS｜Helix 生态｜深度会议完整精修版",
            "📌 章节导航（点击时间戳直接跳转）：",
            f"🌐 官方主站：https://ailgns.dev/\n🔗 社区注册邀请：{invite}\n\n#AiLGNS #Anubis公链 #LGNS #Helix #Web3 #DeFi\n⚠️ 风险提示：本视频为社区深度分享完整精修记录，仅供研究交流，不构成任何投资建议。",
        ),
        "en": (
            f"🚀 Official Website (0-Fee OTC · LP Pool Match · Anubis Chain Hub): https://ailgns.dev/?from=yt_long_en\n"
            f"🌐 Official Community Invite: {invite}\n"
            f"📌 AiLGNS | Anubis Chain | LGNS | Helix Ecosystem Full Studio Briefing",
            "📌 Chapters (Click timestamp to jump):",
            f"🚀 Official Hub: https://ailgns.dev/\n🌐 Community Invite: {invite}\n✈️ Telegram Global: https://t.me/AiLGNSGlobal\n\n#AiLGNS #AnubisChain #LGNS #Helix #Web3 #DeFi #Crypto\n⚠️ Disclaimer: Community research & educational briefing only. Not financial advice.",
        ),
        "ko": (
            f"🚀 AiLGNS 공식 웹사이트 (수수료 0% OTC · LP 풀 매칭 · Anubis 체인 허브): https://ailgns.dev/?from=yt_long_ko\n"
            f"🌐 공식 커뮤니티 초대 링크: {invite}\n"
            f"📌 AiLGNS | Anubis 체인 | LGNS | Helix 생태계 풀버전 브리핑",
            "📌 챕터 타임라인:",
            f"🚀 공식 사이트: https://ailgns.dev/\n🌐 커뮤니티 초대 가입: {invite}\n✈️ 한국어 공식 텔레그램: https://t.me/AiLGNSKorea\n\n#AiLGNS #Anubis체인 #LGNS #Helix #웹3 #디파이\n⚠️ 면책 안내: 본 영상은 커뮤니티 브리핑 기록이며 투자 조언이 아닙니다.",
        ),
        "hi": (
            f"🚀 आधिकारिक वेबसाइट (0% फीस OTC · LP पूल मैचिंग · Anubis चेन हब): https://ailgns.dev/?from=yt_long_hi\n"
            f"🌐 आधिकारिक कम्युनिटी आमंत्रण लिंक: {invite}\n"
            f"📌 AiLGNS | Anubis चेन | LGNS | Helix इकोसिस्टम पूर्ण स्टूडियो ब्रीफिंग",
            "📌 चैप्टर्स (टाइमस्टैम्प पर क्लिक करें):",
            f"🚀 आधिकारिक हब: https://ailgns.dev/\n🌐 कम्युनिटी आमंत्रण: {invite}\n✈️ Telegram India: https://t.me/AiLGNS_India\n\n#AiLGNS #AnubisChain #LGNS #Helix #Web3India #CryptoHindi\n⚠️ अस्वीकरण: यह केवल कम्युनिटी ब्रीफिंग और शैक्षणिक उद्देश्य के लिए है, वित्तीय सलाह नहीं है।",
        ),
    }[lang]

    return f"{tpl[0]}\n\n{pack['yt_summary']}\n\n{tpl[1]}\n{chapters_block}\n\n{tpl[2]}"


def produce_meeting(meeting: dict, langs: list, keys: dict, sample_sec: int = 0,
                    do_upload: bool = False, privacy: str = "unlisted",
                    token_file: str = None, secret_file: str = None) -> dict:
    mid = meeting["id"]
    tag = f"{mid}_{sample_sec}s" if sample_sec > 0 else mid
    work_dir = WORK_ROOT / tag
    out_dir = work_dir / "output"
    work_dir.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)

    session_lbl, speaker, spk_init = parse_meeting_speaker(meeting["title"])
    ep_num = re.sub(r"[^0-9]", "", mid) or mid
    ep_meta = f"{meeting.get('date', '').replace('-', '.')} · EP.{ep_num}"

    log(f"🚀 开始生产长视频任务: {mid} | {meeting['title']} | 语种={','.join(langs)}" + (f" (样片模式 {sample_sec}s)" if sample_sec else ""))

    # 1) 中文广播母带精修
    zh_wav, zh_dur = download_and_master_zh_audio(meeting["audio"], work_dir, sample_sec=sample_sec)

    # 2) Groq Whisper 并发精准转录
    zh_segs = transcribe_zh_groq(zh_wav, zh_dur, keys, work_dir)
    # 完整长片每段 ~130s（约 30 段/语，三语合计 <90 次/天，稳吃 Gemini 3.8 Flash TTS 主力日配额）；短样片仍按 28s 切分
    blocks = group_segments_into_blocks(zh_segs, target_sec=130.0 if zh_dur > 900 else 28.0)
    log(f"  📐 语义合并为 {len(blocks)} 个自然播音段落")

    # 3) 中文旗舰总编导（章节 + 动态黑板 + 封面 + SEO）
    zh_plan = plan_zh_editorial(meeting, blocks, zh_dur, keys, work_dir)

    results = {}
    for lang in langs:
        log(f"\n================ [{lang.upper()}] 开始制作广播级长视频 ================")
        if lang == "zh":
            pack = zh_plan
            audio_wav = zh_wav
            total_sec = zh_dur
            block_timings = [{"idx": b["idx"], "start": b["start"], "end": b["end"]} for b in blocks]
            cues = refine_zh_subtitle_cues(zh_segs)
            spk_display = speaker
            sess_display = f"{session_lbl}（原声精修完整版）"
            init_display = spk_init
        else:
            pack = translate_language_pack(lang, blocks, zh_plan, speaker, keys, work_dir)
            audio_wav, block_timings, total_sec = build_dubbed_master_audio(lang, pack["block_texts"], zh_wav, keys, work_dir)
            cues = []
            for bi, bt in enumerate(block_timings):
                cues.extend(split_block_into_subtitle_cues(pack["block_texts"][bi], bt["start"], bt["end"], lang))
            spk_display = pack.get("speaker_name") or {"en": "Community Keynote (EN Dub)", "ko": "커뮤니티 핵심 세션 (한국어)", "hi": "कम्युनिटी कीनोट (हिन्दी डब)"}[lang]
            sess_display = {"en": "AiLGNS Global Studio Briefing", "ko": "AiLGNS 글로벌 심층 브리핑", "hi": "AiLGNS ग्लोबल डीप ब्रीफिंग"}[lang]
            init_display = {"en": "EN", "ko": "한", "hi": "हिं"}[lang]

        chapters, timeline, bumper_windows = build_language_timeline(lang, pack, block_timings, total_sec)
        ass_path = out_dir / f"subs_{lang}.ass"
        srt_path = out_dir / f"subs_{lang}.srt"
        thumb_path = out_dir / f"thumb_{lang}.png"
        mp4_path = out_dir / f"ailgns_{tag}_{lang}_1080p.mp4"

        write_subtitles(cues, lang, ass_path, srt_path, bumper_windows=bumper_windows)
        # 印地语全平台统一走 Chromium HarfBuzz 透明字幕轨，彻底杜绝任何平台 libass 天城文虚线圈乱码
        sub_concat = None
        if lang == "hi":
            sub_concat = render_chromium_sub_track(cues, lang, total_sec, work_dir, bumper_windows=bumper_windows, log_fn=log)

        meta_ui = {
            "ep_meta": ep_meta,
            "speaker": spk_display,
            "spk_init": init_display,
            "session_label": sess_display,
        }
        log(f"  🖼️ [{lang}] Chromium Retina 渲染 {len(timeline)} 张视觉底板 + 1280×720 封面...")
        rendered_tl = render_plates_and_thumb(lang, meta_ui, timeline, chapters, pack["thumb"], total_sec, work_dir, thumb_path)

        if mp4_path.exists() and mp4_path.stat().st_size > 1024 * 1024 and abs(probe_duration(mp4_path) - total_sec) < 5.0:
            log(f"  ♻️ [{lang}] 复用已完成成片: {mp4_path.name}")
            comp = {"path": str(mp4_path), "size_mb": round(mp4_path.stat().st_size / (1024 * 1024), 2), "render_sec": 0.0}
        else:
            log(f"  🎬 [{lang}] 单遍流式 1080p24 合成（44柱真FFT频谱 + 影院字幕 + 章节过场）...")
            comp = compose_long_video(audio_wav, rendered_tl, ass_path, mp4_path, total_sec, sub_concat=sub_concat, log_fn=log)

        # 成片防坏片质检
        real_dur = probe_duration(mp4_path)
        if real_dur < max(10.0, total_sec * 0.92):
            raise RuntimeError(f"[{lang}] 成片时长质检不通过: 实测 {real_dur:.1f}s < 预期 {total_sec:.1f}s")

        seo_title = ensure_seo_title(pack["yt_title"], lang)
        yt_desc = build_youtube_description(lang, pack, chapters, real_dur)
        base_tags = list(pack.get("tags") or [])
        for must_tag in ("AiLGNS", "Anubis", "Anubis公链" if lang == "zh" else "Anubis Chain", "LGNS", "Helix", "ailgns.dev"):
            if must_tag not in base_tags:
                base_tags.insert(0, must_tag)
        lang_res = {
            "lang": lang,
            "mp4": str(mp4_path),
            "thumb": str(thumb_path),
            "srt": str(srt_path),
            "duration_sec": round(real_dur, 1),
            "size_mb": comp["size_mb"],
            "render_sec": comp["render_sec"],
            "yt_title": seo_title,
            "yt_desc": yt_desc,
            "tags": base_tags[:25],
            "chapters": [{"start": fmt_hms(c["start"]), "title": c["title"]} for c in chapters],
        }

        if do_upload:
            up_cache = out_dir / f"yt_upload_{lang}.json"
            if up_cache.exists():
                try:
                    cached_yt = json.loads(up_cache.read_text(encoding="utf-8"))
                    if cached_yt.get("video_id"):
                        log(f"  ♻️ [YT:{lang}] 幂等跳过已上传视频: {cached_yt.get('url')}")
                        lang_res["youtube"] = cached_yt
                except Exception:
                    pass
            if "youtube" not in lang_res:
                yt_out = upload_long_video(
                    video_path=str(mp4_path),
                    lang=lang,
                    title=seo_title,
                    description=yt_desc,
                    tags=base_tags[:25],
                    thumb_path=str(thumb_path),
                    srt_path=str(srt_path),
                    privacy=privacy,
                    notify_subscribers=(lang == "zh" and privacy == "public"),
                    post_comment=True,
                    playlist_cache=PLAYLIST_CACHE,
                    token_path=token_file,
                    secret_path=secret_file,
                    log_fn=log,
                )
                up_cache.write_text(json.dumps(yt_out, ensure_ascii=False, indent=2), encoding="utf-8")
                lang_res["youtube"] = yt_out

        results[lang] = lang_res

    manifest = {
        "meeting_id": mid,
        "meeting_title": meeting["title"],
        "date": meeting.get("date", ""),
        "sample_sec": sample_sec,
        "produced_at": datetime.datetime.now().astimezone().isoformat(),
        "outputs": results,
    }
    manifest_p = out_dir / "manifest.json"
    manifest_p.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    log(f"\n🎉 全部 {len(langs)} 语长视频生产完成！清单: {manifest_p}")

    # 记录已完成（仅完整版且所有语种上传成功后标记，避免未传完误标）
    all_uploaded = do_upload and all(bool((results.get(lg) or {}).get("youtube", {}).get("video_id")) for lg in langs)
    if sample_sec == 0 and all_uploaded:
        st = load_state()
        if mid not in st["done_ids"]:
            st["done_ids"].append(mid)
        st.setdefault("history", {})[mid] = {
            "title": meeting["title"],
            "date": meeting.get("date", ""),
            "done_at": datetime.datetime.now().astimezone().isoformat(),
            "videos": {lg: results[lg]["youtube"]["url"] for lg in langs},
        }
        if st.get("in_progress_id") == mid:
            st["in_progress_id"] = ""
        save_state(st)

    return manifest


def load_state() -> dict:
    if STATE_FILE.exists():
        try:
            d = json.loads(STATE_FILE.read_text(encoding="utf-8"))
            d.setdefault("done_ids", [])
            d.setdefault("skip_ids", [])
            d.setdefault("history", {})
            return d
        except Exception:
            pass
    return {"done_ids": [], "skip_ids": [], "history": {}, "in_progress_id": ""}


def save_state(st: dict) -> None:
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(st, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(STATE_FILE)


def cleanup_intermediate_now(mid: str) -> None:
    """四语上传成功后立即清理超大临时中间文件（WAV/切片/底板PNG），仅保留成品MP4+封面+字幕满3天后由定期任务自动清除"""
    import shutil
    work_dir = WORK_ROOT / mid
    if not work_dir.exists():
        return
    for name in ("source_raw.mp3", "master_zh.wav", "asr_chunks"):
        p = work_dir / name
        if p.is_dir():
            shutil.rmtree(p, ignore_errors=True)
        elif p.exists():
            p.unlink(missing_ok=True)
    for pat in ("master_*.wav", "tts_*", "plates_*", "subpng_*", "subtrack_*.ffconcat"):
        for p in work_dir.glob(pat):
            if p.is_dir():
                shutil.rmtree(p, ignore_errors=True)
            elif p.exists():
                p.unlink(missing_ok=True)
    out_dir = work_dir / "output"
    if out_dir.exists():
        for p in out_dir.glob("*.ffconcat"):
            p.unlink(missing_ok=True)
    log(f"  🧹 已清理 {mid} 临时中间缓存（4 条成品 MP4 保留 3 天供复查，到期自动删除）")


def cleanup_expired_videos(retain_days: float = 3.0) -> int:
    """三天一删：定期扫描全部已完成目录与测试样片目录，自动删除超过 retain_days 天（默认72小时）的视频与临时文件防占硬盘"""
    import shutil
    if not WORK_ROOT.exists():
        return 0
    now_ts = time.time()
    cutoff = now_ts - float(retain_days) * 86400.0
    st = load_state()
    done_set = set(st.get("done_ids") or [])
    in_prog = st.get("in_progress_id") or ""
    freed_bytes = 0
    deleted_cnt = 0

    for sub in WORK_ROOT.iterdir():
        if not sub.is_dir():
            continue
        name = sub.name
        if name == in_prog:
            continue
        # 1) 超过 3 天的冒烟样片目录（如 a-648_65s）整目录清理
        if re.search(r"_\d+s$", name):
            if sub.stat().st_mtime < cutoff:
                for f in sub.rglob("*"):
                    if f.is_file():
                        freed_bytes += f.stat().st_size
                shutil.rmtree(sub, ignore_errors=True)
                deleted_cnt += 1
            continue
        # 2) 已上传完成的正式期次：满 3 天自动删除全部 .mp4 / .wav / .mp3（保留 manifest.json、封面与字幕归档 <3MB）
        if name in done_set:
            done_info = (st.get("history") or {}).get(name) or {}
            done_ts = sub.stat().st_mtime
            if done_info.get("done_at"):
                try:
                    done_ts = datetime.datetime.fromisoformat(done_info["done_at"]).timestamp()
                except Exception:
                    pass
            if done_ts < cutoff:
                for p in list(sub.rglob("*.mp4")) + list(sub.rglob("*.wav")) + list(sub.rglob("*.mp3")):
                    if p.is_file():
                        freed_bytes += p.stat().st_size
                        p.unlink(missing_ok=True)
                        deleted_cnt += 1
                for dpat in ("tts_*", "plates_*", "subpng_*", "asr_chunks", "social_clips"):
                    for dp in sub.glob(dpat):
                        if dp.is_dir():
                            shutil.rmtree(dp, ignore_errors=True)

    # 同步执行 Cloudflare R2 上超过 retain_days 天的临时短视频对象清理
    try:
        cleanup_expired_r2_clips(retain_days=retain_days, log_fn=log)
    except Exception as e:
        log(f"  ⚠️ R2 三天清理跳过: {e}")

    if deleted_cnt > 0:
        log(f"  🗑️ [三天定期清理] 已自动清除 {deleted_cnt} 项超 {retain_days:g} 天旧视频/缓存，释放 {freed_bytes / (1024 * 1024):.1f} MB 硬盘空间")
    return deleted_cnt


def send_tg_report(keys: dict, manifest: dict, total_pool: int, done_count: int, social_res: dict | None = None) -> None:
    bot = keys.get("TG_BOT_TOKEN")
    targets = []
    for k in ("TG_REPORT_CHAT_ID", "TG_OPS_CHAT_ID"):
        cid = str(keys.get(k) or "").strip()
        if cid and cid not in targets:
            targets.append(cid)
    if not bot or not targets:
        return
    lines = [
        f"🎬 AiLGNS 四语高质量长视频已自动发布（总进度 {done_count}/{total_pool}）",
        f"📺 频道：AiLGNS 官方中文 · 局长 (@juzhang666)",
        f"📌 源音频：{manifest['meeting_id']} · {manifest['meeting_title']}",
        "",
    ]
    labels = {"zh": "🇨🇳 中文原声", "en": "🇺🇸 English", "ko": "🇰🇷 한국어", "hi": "🇮🇳 हिन्दी"}
    for lg in ("zh", "en", "ko", "hi"):
        info = (manifest.get("outputs") or {}).get(lg)
        if not info:
            continue
        url = (info.get("youtube") or {}).get("url", "")
        dur = fmt_hms_full(info.get("duration_sec", 0))
        tit = str(info.get("yt_title") or "")[:65]
        lines.append(f"• {labels[lg]}（{dur}）：{url}\n  {tit}")
    if social_res:
        lines.extend(format_social_report_lines(social_res))
    lines.append("\n🧹 临时中间缓存已清理，成品 MP4 与云端切片均保留 3 天后自动释放。")
    text = "\n".join(lines)
    for cid in targets:
        try:
            requests.post(
                f"https://api.telegram.org/bot{bot}/sendMessage",
                json={"chat_id": cid, "text": text, "disable_web_page_preview": True},
                timeout=15,
            )
        except Exception as e:
            log(f"  ⚠️ TG 战报发送跳过 ({cid}): {e}")


BJ_TZ = datetime.timezone(datetime.timedelta(hours=8))


def bj_today_str(now_utc: datetime.datetime | None = None) -> str:
    dt = now_utc or datetime.datetime.now(datetime.timezone.utc)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=datetime.timezone.utc)
    return dt.astimezone(BJ_TZ).strftime("%Y-%m-%d")


def iso_to_bj_day(iso_str: str) -> str:
    s = str(iso_str or "").strip()
    if not s:
        return ""
    try:
        dt = datetime.datetime.fromisoformat(s)
        if dt.tzinfo is None:
            local_tz = datetime.datetime.now().astimezone().tzinfo
            dt = dt.replace(tzinfo=local_tz)
        return dt.astimezone(BJ_TZ).strftime("%Y-%m-%d")
    except Exception:
        m = re.match(r"^(\d{4}-\d{2}-\d{2})", s)
        return m.group(1) if m else ""


def count_done_on_bj_day(st: dict, bj_day: str) -> int:
    """统计指定北京时间自然日已完成的独立场次数（按 history.done_at 折算为 UTC+8 日期）"""
    if not bj_day:
        return 0
    hist = st.get("history") or {}
    seen = set()
    for mid, info in hist.items():
        if not isinstance(info, dict):
            continue
        if iso_to_bj_day(info.get("done_at", "")) == bj_day:
            seen.add(str(mid))
    return len(seen)


def is_meeting_date_allowed(
    meeting_date: str,
    only_since: str = "",
    max_age_days: int = 0,
    today_bj: str = "",
) -> bool:
    """判断会议日期是否落在允许的新会议窗口内（防止补跑历史老会议消耗 API 费用）"""
    since_clean = str(only_since or "").strip()
    max_age = int(max_age_days or 0)
    if not since_clean and max_age <= 0:
        return True
    d_str = str(meeting_date or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", d_str):
        return False
    try:
        d_obj = datetime.date.fromisoformat(d_str)
    except ValueError:
        return False
    if since_clean:
        try:
            since_obj = datetime.date.fromisoformat(since_clean)
        except ValueError:
            raise ValueError(f"--only-since 日期格式无效（应为 YYYY-MM-DD）: {since_clean}")
        if d_obj < since_obj:
            return False
    if max_age > 0:
        ref_day = datetime.date.fromisoformat(today_bj or bj_today_str())
        cutoff = ref_day - datetime.timedelta(days=max_age)
        if d_obj < cutoff:
            return False
    return True


def pick_next_meeting_for_daemon(
    meetings: list,
    st: dict,
    min_sec: int = 1800,
    only_since: str = "",
    max_age_days: int = 0,
    max_per_day: int = 0,
    today_bj: str = "",
) -> dict | None:
    """智能控速选片：
    1) 若开启每日限额（max_per_day > 0）且今日北京时间已达上限，直接返回 None 休眠控费；
    2) 优先续跑仍在允许日期窗口内的未传完断点任务（超窗旧断点自动清理）；
    3) 仅在允许日期窗口（only_since / max_age_days）内按最新日期 + 重磅场次优先选片，绝不无休补跑历史存货。
    """
    day_bj = today_bj or bj_today_str()
    if max_per_day and int(max_per_day) > 0:
        done_today = count_done_on_bj_day(st, day_bj)
        if done_today >= int(max_per_day):
            return None

    done_set = set(st.get("done_ids") or [])
    skip_set = set(st.get("skip_ids") or [])
    by_id = {m.get("id"): m for m in meetings}

    in_prog = st.get("in_progress_id") or ""
    if in_prog and in_prog not in done_set and in_prog in by_id:
        m_prog = by_id[in_prog]
        if is_meeting_date_allowed(m_prog.get("date", ""), only_since=only_since, max_age_days=max_age_days, today_bj=day_bj):
            log(f"  ♻️ 检测到未传完断点任务，优先续跑: {in_prog}")
            return m_prog
        log(f"  🧹 断点任务 {in_prog}（{m_prog.get('date','')}）超出新会议控速窗口，已清除断点不再补跑")
        st["in_progress_id"] = ""
        save_state(st)

    # 按日期降序 + 场次权重降序（高能晚会 > 高能午/早会 > 共识早会）+ ID 降序排列
    def sort_key(m):
        mid = str(m.get("id") or "")
        num = int(re.sub(r"[^0-9]", "", mid) or "0")
        title = str(m.get("title") or "")
        prio = 3 if "晚会" in title else (2 if ("高能午会" in title or "高能早会" in title) else (1 if "共识早会" in title else 0))
        return (str(m.get("date") or ""), prio, num)

    cands = [
        m for m in meetings
        if m.get("id") not in done_set
        and m.get("id") not in skip_set
        and is_meeting_date_allowed(m.get("date", ""), only_since=only_since, max_age_days=max_age_days, today_bj=day_bj)
    ]
    cands.sort(key=sort_key, reverse=True)
    for m in cands[:20]:
        try:
            dur = probe_duration(m["audio"])
        except Exception:
            dur = 0.0
        if dur >= min_sec:
            m["_dur"] = dur
            return m
        elif dur > 0:
            log(f"  ⏭️ 跳过短音频 {m['id']} ({fmt_hms_full(dur)} < {min_sec}s)")
            st.setdefault("skip_ids", []).append(m["id"])
            save_state(st)
    return None


def run_daemon(langs: list, keys: dict, min_sec: int, privacy: str,
               token_file: str = None, secret_file: str = None,
               retain_days: float = 3.0, poll_sec: int = 1800,
               only_since: str = "", max_age_days: int = 0, max_per_day: int = 0) -> None:
    """24×7 无人值守守护模式：支持仅跟进每日新会议 + 每日场次上限控费 + 三天自动定期清理旧视频防占盘"""
    if only_since:
        datetime.date.fromisoformat(only_since)
    mode_parts = []
    if only_since:
        mode_parts.append(f"仅新会议>={only_since}")
    if max_age_days > 0:
        mode_parts.append(f"滚动窗口{max_age_days}天")
    if max_per_day > 0:
        mode_parts.append(f"每日上限{max_per_day}场(北京时间)")
    mode_desc = " · ".join(mode_parts) if mode_parts else "新更优先 + 历史存货自动追更"
    log(f"🛡️ 启动 24×7 四语高质量长视频自动工厂（{mode_desc} | 语种={','.join(langs)} | 可见性={privacy} | 成品保留={retain_days:g}天自动清理）")
    while True:
        try:
            # 每轮先执行三天一删定期磁盘清理
            cleanup_expired_videos(retain_days=retain_days)
            meetings = fetch_audio_meetings()
            st = load_state()
            day_bj = bj_today_str()
            if max_per_day > 0:
                done_today = count_done_on_bj_day(st, day_bj)
                if done_today >= max_per_day:
                    log(f"😴 今日（北京时间 {day_bj}）已完成 {done_today}/{max_per_day} 场新会议，已达每日控费上限，休眠 {poll_sec}s 等待明日新会议...")
                    time.sleep(poll_sec)
                    continue

            target = pick_next_meeting_for_daemon(
                meetings,
                st,
                min_sec=min_sec,
                only_since=only_since,
                max_age_days=max_age_days,
                max_per_day=max_per_day,
                today_bj=day_bj,
            )
            if not target:
                if only_since or max_age_days > 0:
                    log(f"😴 当前新会议窗口内暂无待制作音频（已忽略历史旧存货），休眠 {poll_sec}s 等待网站更新新会议...")
                else:
                    log(f"😴 全部 {len(meetings)} 条长音频存货已同步追平！休眠 {poll_sec}s 等待网站新更...")
                time.sleep(poll_sec)
                continue

            mid = target["id"]
            st["in_progress_id"] = mid
            save_state(st)
            log(f"🎯 选中任务: {mid} | {target.get('date','')} | {target['title']} | 已完成 {len(st['done_ids'])}/{len(meetings)}")

            manifest = produce_meeting(
                meeting=target,
                langs=langs,
                keys=keys,
                sample_sec=0,
                do_upload=True,
                privacy=privacy,
                token_file=token_file,
                secret_file=secret_file,
            )
            social_res = None
            if privacy == "public":
                try:
                    social_res = sync_episode_social(mid, log_fn=log)
                except Exception as se:
                    log(f"  ⚠️ 多平台同步异常（不影响 YouTube 成品与后续排程）: {se}")
            st2 = load_state()
            send_tg_report(keys, manifest, len(meetings), len(st2.get("done_ids") or []), social_res=social_res)
            cleanup_intermediate_now(mid)
            cleanup_expired_videos(retain_days=retain_days)
            if max_per_day > 0 and count_done_on_bj_day(st2, bj_today_str()) >= max_per_day:
                log(f"✅ 本场四语全部发布完成（已达今日 {max_per_day} 场控费上限），休眠 {poll_sec}s 等待明日新会议...")
                time.sleep(poll_sec)
            else:
                log("⏸️ 本场四语全部发布完成，休息 120 秒后检查下一场任务...")
                time.sleep(120)
        except Exception as e:
            err_s = str(e)
            if "quotaExceeded" in err_s or "uploadLimitExceeded" in err_s:
                log("⏳ YouTube 今日官方 API 上传配额已用满（已安全保留当前成品与进度，绝不重做），休眠 30 分钟等待配额重置后秒续上传...")
                time.sleep(1800)
            elif "429" in err_s or "RESOURCE_EXHAUSTED" in err_s or "exceeded your current quota" in err_s.lower():
                log("⏳ Gemini API 触发 429 配额限流（已安全缓存已完成音频段，绝不重做），退避休眠 60 分钟后再续跑...")
                time.sleep(3600)
            elif "invalid_grant" in err_s or "401" in err_s:
                log(f"🚨 YouTube OAuth 认证异常，休眠 1 小时等待恢复: {err_s[:260]}")
                time.sleep(3600)
            else:
                log(f"⚠️ 本轮任务异常（将在 10 分钟后断点续跑）: {err_s[:360]}")
                time.sleep(600)


def main():
    ap = argparse.ArgumentParser(description="AiLGNS 1–2 小时广播级四语长视频工厂")
    ap.add_argument("--list", action="store_true", help="列出最新可制作的 1–2 小时社区会议音频")
    ap.add_argument("--meeting", default="", help="指定会议 ID（如 a-648）")
    ap.add_argument("--daily", action="store_true", help="单次模式：自动挑选最新 1 场未做的 1–2 小时重磅会议")
    ap.add_argument("--daemon", action="store_true", help="24×7 守护模式：支持新会议控速限额 + 三天定期自动清理")
    ap.add_argument("--only-since", default="", help="仅制作指定日期（YYYY-MM-DD）及之后的新会议，不再补跑历史老存货")
    ap.add_argument("--max-age-days", type=int, default=0, help="滚动窗口天数（如 2 表示仅处理最近 2 天内的新会议，0=不限）")
    ap.add_argument("--max-per-day", type=int, default=0, help="按北京时间每日最多完成的场次数（如 1 表示每天限做 1 场控费，0=不限）")
    ap.add_argument("--cleanup-now", action="store_true", help="立即执行一次超期视频磁盘清理并退出")
    ap.add_argument("--retain-days", type=float, default=3.0, help="已发布成品视频保留天数，超期自动删除（默认 3 天）")
    ap.add_argument("--langs", default="zh,en,ko,hi", help="输出语种（默认 zh,en,ko,hi）")
    ap.add_argument("--sample-sec", type=int, default=0, help="仅渲染前 N 秒做快速端到端验证（0=完整1-2小时）")
    ap.add_argument("--min-sec", type=int, default=1800, help="选片最小时长（默认 1800s = 30分钟）")
    ap.add_argument("--upload", action="store_true", help="完成后同步上传到 YouTube 大号")
    ap.add_argument("--cleanup", action="store_true", help="四语上传成功后自动清理大体积中间文件")
    ap.add_argument("--privacy", default="public", choices=["unlisted", "public", "private"], help="YouTube 可见性")
    ap.add_argument("--token-file", default="")
    ap.add_argument("--secret-file", default="")
    args = ap.parse_args()

    if args.cleanup_now:
        cleanup_expired_videos(retain_days=args.retain_days)
        return

    keys = load_env_keys()
    langs = [x.strip() for x in args.langs.split(",") if x.strip() in ALL_LANGS]
    if not langs:
        raise SystemExit("请至少指定一个有效语种: zh,en,ko,hi")

    if args.daemon:
        run_daemon(
            langs=langs,
            keys=keys,
            min_sec=args.min_sec,
            privacy=args.privacy,
            token_file=args.token_file or None,
            secret_file=args.secret_file or None,
            retain_days=args.retain_days,
            only_since=args.only_since,
            max_age_days=args.max_age_days,
            max_per_day=args.max_per_day,
        )
        return

    meetings = fetch_audio_meetings()
    if args.list:
        print(f"共找到 {len(meetings)} 条去重后的社区会议音频（显示最新 10 条）：")
        for m in meetings[:10]:
            dur = probe_duration(m["audio"])
            print(f"  {m['id']:6s} | {m.get('date','')} | {fmt_hms_full(dur)} | {m['title']}")
        return

    if args.daily:
        target = select_daily_meeting(meetings, min_sec=args.min_sec)
    elif args.meeting:
        target = next((m for m in meetings if m.get("id") == args.meeting), None)
        if not target:
            raise SystemExit(f"未在 /api/meetings 找到音频会议 ID: {args.meeting}")
    else:
        target = select_daily_meeting(meetings, min_sec=args.min_sec)

    manifest = produce_meeting(
        meeting=target,
        langs=langs,
        keys=keys,
        sample_sec=args.sample_sec,
        do_upload=args.upload,
        privacy=args.privacy,
        token_file=args.token_file or None,
        secret_file=args.secret_file or None,
    )
    if args.cleanup and args.upload and args.sample_sec == 0:
        cleanup_intermediate_now(target["id"])
        cleanup_expired_videos(retain_days=args.retain_days)


if __name__ == "__main__":
    main()
