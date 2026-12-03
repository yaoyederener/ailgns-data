#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎬 AiLGNS 全自动多语种会议视频工厂（方案 A：完整版 + 10 条精华短片 × 英/韩/印度语）

可在独立 8C16G Ubuntu 24.04 云服务器（Docker）上 24/7 无人值守运行，也可本地抽样试跑：
  1. 定时拉取 https://ailgns.dev/api/meetings 最新会议视频（Cloudflare Stream HLS）
  2. 语音转文字：优先 Groq Whisper large-v3-turbo API（$0.04/小时，15秒出稿），无 Key 自动降级本地 faster-whisper
  3. AI 选高能片段 + 术语校准翻译（EN 英文 / KO 韩文 / HI 印度语）
  4. 多音色神经语音配音（edge-tts 免费，支持扩展 Fish Audio）+ 12% 原声底音保留
  5. libass + HarfBuzz 烧录高清不乱码字幕（原生完美支持英文/韩文/印地语天城文）+ 5 套防重皮肤
  6. 方案 A 输出：1 条 16:9 完整外语版（YouTube 长视频 & 站内）+ N 条 9:16 竖屏高能短片（TikTok / Shorts / Reels / X）
  7. 可选上传 Cloudflare R2（0 流量费）+ 写入 dispatcher.py 多账号错峰分发队列 + 清理本机临时文件

用法示例：
  python3 meeting_factory.py --list
  python3 meeting_factory.py --meeting 116 --langs en,ko,hi --mode clips --clips 1 --start-sec 600 --duration-sec 45
  python3 meeting_factory.py --meeting 116 --langs en,ko,hi --mode both --clips 10
  python3 meeting_factory.py --daemon
"""
import argparse
import asyncio
import datetime
import hashlib
import json
import math
import os
import platform
import random
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import time
import urllib.request
import wave

import edge_tts
import requests

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)
from config import ANCHOR_VOICE_POOLS, DEFAULT_LANGS, FONT_MAP, GLOSSARY, LANG_META, MEETINGS_API, SITE_SHORT_URL, SKINS, VOICE_POOLS  # noqa: E402
from digital_anchor import generate_talking_anchor  # noqa: E402
from motion_renderer import render_anchor_split_video, render_branded_native_video  # noqa: E402

WORK_DIR = os.environ.get("VF_WORK_DIR", os.path.expanduser("~/.ailgns-video-factory/work"))
OUT_DIR = os.environ.get("VF_OUT_DIR", os.path.expanduser("~/.ailgns-video-factory/out"))
STATE_DIR = os.environ.get("VF_STATE_DIR", os.path.expanduser("~/.ailgns-video-factory/state"))
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"


def log(msg: str) -> None:
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def get_ffmpeg() -> str:
    env_ff = os.environ.get("FFMPEG_BIN")
    if env_ff and os.path.exists(env_ff):
        return env_ff
    sys_ff = shutil.which("ffmpeg")
    if sys_ff:
        return sys_ff
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        raise RuntimeError("未找到 ffmpeg，请安装系统 ffmpeg 或 imageio-ffmpeg")


def get_font_name(lang: str) -> str:
    sys_key = "darwin" if platform.system().lower() == "darwin" else "linux"
    return FONT_MAP.get(sys_key, FONT_MAP["linux"]).get(lang, "Noto Sans")


def fetch_json(url: str, timeout: int = 20) -> dict:
    r = requests.get(url, headers={"User-Agent": UA}, timeout=timeout)
    r.raise_for_status()
    return r.json()


def list_meetings() -> list:
    data = fetch_json(MEETINGS_API)
    return data.get("items", [])


def get_meeting_detail(mid: str) -> dict:
    return fetch_json(f"{MEETINGS_API}?id={mid}")


def probe_duration(path: str) -> float:
    ff = get_ffmpeg()
    p = subprocess.run([ff, "-i", path], capture_output=True, text=True)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", p.stderr or "")
    if not m:
        return 0.0
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))


def _resolve_hls_streams(master_url: str, max_height: int = 1080) -> tuple:
    """解析 Cloudflare Stream master.m3u8，只选单路清晰度视频 + 单路音频（避免 ffmpeg 同时拉 5 路分辨率卡死）"""
    if ".m3u8" not in master_url:
        return (master_url, None)
    r = requests.get(master_url, headers={"User-Agent": UA}, timeout=20)
    r.raise_for_status()
    txt = r.text
    if "#EXT-X-STREAM-INF" not in txt:
        return (master_url, None)
    base = master_url.rsplit("/", 1)[0] + "/"
    audio_url = None
    for line in txt.splitlines():
        if line.startswith("#EXT-X-MEDIA:") and "TYPE=AUDIO" in line:
            m = re.search(r'URI="([^"]+)"', line)
            if m:
                u = m.group(1)
                audio_url = u if u.startswith("http") else base + u
                break
    best_v, best_h = None, -1
    lines = [l.strip() for l in txt.splitlines() if l.strip()]
    for i, line in enumerate(lines):
        if line.startswith("#EXT-X-STREAM-INF:") and i + 1 < len(lines) and not lines[i + 1].startswith("#"):
            m = re.search(r"RESOLUTION=\d+x(\d+)", line)
            h = int(m.group(1)) if m else 720
            u = lines[i + 1]
            vurl = u if u.startswith("http") else base + u
            if h <= max_height and h > best_h:
                best_h, best_v = h, vurl
            elif best_v is None:
                best_h, best_v = h, vurl
    return (best_v or master_url, audio_url)


def _slice_media_m3u8(media_url: str, out_m3u8: str, start_sec: float, duration_sec: float) -> str:
    """只把目标时间区间 [start_sec, start_sec+duration_sec] 的分片写成精简本地 m3u8，实现秒级精准拉取"""
    r = requests.get(media_url, headers={"User-Agent": UA}, timeout=20)
    r.raise_for_status()
    base = media_url.rsplit("/", 1)[0] + "/"
    lines = r.text.splitlines()
    headers, segs = [], []
    cur_dur = 0.0
    in_body = False
    for line in lines:
        s = line.strip()
        if not s:
            continue
        if s.startswith("#EXT-X-MAP:"):
            m = re.search(r'URI="([^"]+)"', s)
            if m and not m.group(1).startswith("http"):
                s = s.replace(f'URI="{m.group(1)}"', f'URI="{base}{m.group(1)}"')
            headers.append(s)
        elif s.startswith("#EXTINF:"):
            in_body = True
            cur_dur = float(s.split(":")[1].split(",")[0])
        elif s.startswith("#EXT-X-ENDLIST"):
            continue
        elif s.startswith("#") and not in_body:
            headers.append(s)
        elif not s.startswith("#"):
            u = s if s.startswith("http") else base + s
            segs.append((cur_dur, u))

    # 选出覆盖 [start_sec, start_sec + duration_sec] 的分片（前后各多留 1 片保关键帧）
    t = 0.0
    end_t = start_sec + duration_sec if duration_sec > 0 else 1e12
    chosen = []
    for d, u in segs:
        if t + d >= max(0.0, start_sec - 4.0) and t <= end_t + 4.0:
            chosen.append((d, u))
        t += d
    if not chosen:
        chosen = segs[:10]
    with open(out_m3u8, "w", encoding="utf-8") as f:
        for h in headers:
            f.write(h + "\n")
        for d, u in chosen:
            f.write(f"#EXTINF:{d:.6f},\n{u}\n")
        f.write("#EXT-X-ENDLIST\n")
    return out_m3u8


def download_source(m3u8_or_url: str, out_mp4: str, start_sec: float = 0.0, duration_sec: float = 0.0) -> str:
    """从 Cloudflare Stream HLS 或直链 MP4 极速拉取源视频（自动锁定单路清晰度 + 区间分片直拉，杜绝多路卡顿）"""
    ff = get_ffmpeg()
    os.makedirs(os.path.dirname(out_mp4), exist_ok=True)
    v_url, a_url = _resolve_hls_streams(m3u8_or_url, max_height=1080)
    with tempfile.TemporaryDirectory() as td:
        if ".m3u8" in v_url and duration_sec > 0:
            v_in = _slice_media_m3u8(v_url, os.path.join(td, "v.m3u8"), start_sec, duration_sec)
            a_in = _slice_media_m3u8(a_url, os.path.join(td, "a.m3u8"), start_sec, duration_sec) if a_url else None
            # 精简分片已对齐到 start_sec 附近，只需从 0 截 duration_sec 即可
            cmd = [ff, "-y", "-hide_banner", "-loglevel", "warning",
                   "-protocol_whitelist", "file,http,https,tcp,tls,crypto", "-i", v_in]
            if a_in:
                cmd += ["-protocol_whitelist", "file,http,https,tcp,tls,crypto", "-i", a_in, "-map", "0:v:0", "-map", "1:a:0"]
            vcodec = "h264_videotoolbox" if platform.system().lower() == "darwin" else "libx264"
            v_opts = ["-c:v", vcodec, "-b:v", "2800k"] if vcodec == "h264_videotoolbox" else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21"]
            cmd += ["-t", f"{duration_sec:.2f}", *v_opts, "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out_mp4]
        else:
            cmd = [ff, "-y", "-hide_banner", "-loglevel", "warning", "-user_agent", UA, "-i", v_url]
            if a_url:
                cmd += ["-user_agent", UA, "-i", a_url, "-map", "0:v:0", "-map", "1:a:0"]
            cmd += ["-c", "copy", "-movflags", "+faststart", out_mp4]
        log(f"⬇️ 拉取源视频 -> {os.path.basename(out_mp4)} (start={start_sec}s, dur={duration_sec or 'FULL'})")
        subprocess.run(cmd, check=True)
    return out_mp4


def extract_audio_16k(video_path: str, out_mp3: str) -> str:
    ff = get_ffmpeg()
    cmd = [
        ff, "-y", "-hide_banner", "-loglevel", "warning",
        "-i", video_path, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", out_mp3
    ]
    subprocess.run(cmd, check=True)
    return out_mp3


def transcribe_groq(audio_mp3: str, api_key: str) -> list:
    """Groq Whisper large-v3-turbo 云端极速转写（$0.04/小时，15 秒出 80 分钟时间轴；>20MB 自动分片）"""
    ff = get_ffmpeg()
    dur = probe_duration(audio_mp3)
    chunk_sec = 1800  # 30 min @ 48kbps ≈ 10.8 MB（远低于 Groq 25MB 单次上限）
    segments = []
    n_chunks = max(1, math.ceil(dur / chunk_sec)) if dur > 0 else 1
    with tempfile.TemporaryDirectory() as td:
        for i in range(n_chunks):
            off = i * chunk_sec
            part = audio_mp3 if n_chunks == 1 else os.path.join(td, f"p{i}.mp3")
            if n_chunks > 1:
                subprocess.run([
                    ff, "-y", "-hide_banner", "-loglevel", "error",
                    "-ss", str(off), "-t", str(chunk_sec), "-i", audio_mp3, "-c", "copy", part
                ], check=True)
            with open(part, "rb") as f:
                resp = requests.post(
                    "https://api.groq.com/openai/v1/audio/transcriptions",
                    headers={"Authorization": f"Bearer {api_key}"},
                    files={"file": (os.path.basename(part), f, "audio/mpeg")},
                    data={
                        "model": os.environ.get("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo"),
                        "language": "zh",
                        "response_format": "verbose_json",
                        "temperature": "0",
                    },
                    timeout=180,
                )
            resp.raise_for_status()
            js = resp.json()
            for s in js.get("segments", []):
                txt = (s.get("text") or "").strip()
                if not txt:
                    continue
                segments.append({
                    "start": round(float(s["start"]) + off, 2),
                    "end": round(float(s["end"]) + off, 2),
                    "zh": txt,
                })
    return segments


def transcribe_local(audio_mp3: str) -> list:
    """本地/CPU 服务器兜底：faster-whisper（int8 量化，ffmpeg 直接解码 16k float32 PCM 避免 PyAV 版本差异）"""
    import numpy as np
    from faster_whisper import WhisperModel
    ff = get_ffmpeg()
    model_name = os.environ.get("VF_WHISPER_MODEL", "small")
    log(f"🎙️ 本地 faster-whisper 转写中（模型={model_name}）…")
    p = subprocess.run([
        ff, "-hide_banner", "-loglevel", "error",
        "-i", audio_mp3, "-f", "f32le", "-ac", "1", "-ar", "16000", "pipe:1"
    ], capture_output=True, check=True)
    pcm = np.frombuffer(p.stdout, dtype=np.float32)
    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    raw_segs, _ = model.transcribe(pcm, language="zh", vad_filter=True, beam_size=3)
    out = []
    for s in raw_segs:
        txt = (s.text or "").strip()
        if txt:
            out.append({"start": round(float(s.start), 2), "end": round(float(s.end), 2), "zh": txt})
    return out


def transcribe(video_path: str, work_sub: str) -> list:
    cache_path = os.path.join(work_sub, "transcript_zh.json")
    if os.path.exists(cache_path):
        return json.load(open(cache_path, "r", encoding="utf-8"))
    audio_mp3 = os.path.join(work_sub, "audio_16k.mp3")
    extract_audio_16k(video_path, audio_mp3)
    groq_key = os.environ.get("GROQ_API_KEY", "").strip()
    if groq_key:
        log("⚡ 使用 Groq Whisper large-v3-turbo 云端转写…")
        segs = transcribe_groq(audio_mp3, groq_key)
    else:
        segs = transcribe_local(audio_mp3)
    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(segs, f, ensure_ascii=False, indent=2)
    log(f"✅ 转写完成：{len(segs)} 条中文字幕段")
    return segs


def call_llm_json(system_prompt: str, user_prompt: str) -> dict:
    """通用 OpenAI 兼容翻译/选段接口（支持 DeepSeek / OpenAI / Groq / OpenRouter）"""
    api_key = (
        os.environ.get("LLM_API_KEY")
        or os.environ.get("DEEPSEEK_API_KEY")
        or os.environ.get("OPENAI_API_KEY")
        or os.environ.get("GROQ_API_KEY")
        or ""
    ).strip()
    if not api_key:
        raise RuntimeError("未配置翻译 API Key（请设置 DEEPSEEK_API_KEY / LLM_API_KEY / OPENAI_API_KEY）")

    if os.environ.get("LLM_BASE_URL"):
        base_url = os.environ["LLM_BASE_URL"].rstrip("/")
        model = os.environ.get("LLM_MODEL", "deepseek-chat")
    elif os.environ.get("DEEPSEEK_API_KEY"):
        base_url = "https://api.deepseek.com/v1"
        model = os.environ.get("LLM_MODEL", "deepseek-chat")
    elif os.environ.get("OPENAI_API_KEY"):
        base_url = "https://api.openai.com/v1"
        model = os.environ.get("LLM_MODEL", "gpt-4o-mini")
    else:
        base_url = "https://api.groq.com/openai/v1"
        model = os.environ.get("LLM_MODEL", "llama-3.3-70b-versatile")

    last_err = None
    for attempt in range(4):
        try:
            resp = requests.post(
                f"{base_url}/chat/completions",
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json={
                    "model": model,
                    "temperature": 0.2,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
                timeout=120,
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            m = re.search(r"\{[\s\S]*\}", content)
            return json.loads(m.group(0) if m else content)
        except Exception as e:
            last_err = e
            if attempt < 3:
                wait_s = 2.0 * (attempt + 1)
                log(f"⚠️ LLM 调用第 {attempt + 1} 次异常，{wait_s:.0f}s 后重试：{e}")
                time.sleep(wait_s)
    raise last_err


def select_highlight_windows(segs: list, total_dur: float, n_clips: int) -> list:
    """选出 N 个 45~60 秒不重叠高能片段（有 LLM Key 时由 AI 语义精挑，否则按语速密度均匀取段）"""
    if total_dur <= 68:
        return [{"idx": 1, "start": 0.0, "end": round(total_dur, 2), "topic": "核心精华片段"}]

    has_llm = any(os.environ.get(k) for k in ("LLM_API_KEY", "DEEPSEEK_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY"))
    if has_llm and len(segs) >= 15:
        try:
            # 抽样拼接带时间戳摘要喂给 LLM 挑出最具传播力的高能 45~60 秒段落
            lines = [f"[{s['start']:.0f}s-{s['end']:.0f}s] {s['zh']}" for s in segs[::max(1, len(segs) // 220)]]
            sys_p = "你是顶级 Web3 短视频编导。从会议逐字稿中挑出最抓人眼球、逻辑完整、适合做 45~60 秒海外短视频的片段。"
            usr_p = (
                f"视频总长 {total_dur:.0f} 秒。请选出 {n_clips} 个互不重叠的高能区间，每个长度 45~60 秒。\n"
                f"只返回 JSON：{{\"clips\": [{{\"start\": 120, \"end\": 175, \"topic\": \"一句中文卖点\"}}]}}\n\n"
                + "\n".join(lines)[:18000]
            )
            res = call_llm_json(sys_p, usr_p)
            clips = []
            for idx, c in enumerate(res.get("clips", [])[:n_clips], 1):
                st = max(0.0, float(c.get("start", 0)))
                ed = min(total_dur, float(c.get("end", st + 50)))
                if ed - st < 25:
                    ed = min(total_dur, st + 50)
                if ed - st > 65:
                    ed = st + 58
                clips.append({"idx": idx, "start": round(st, 2), "end": round(ed, 2), "topic": str(c.get("topic", ""))[:40]})
            if clips:
                return clips
        except Exception as e:
            log(f"⚠️ AI 选段失败，自动回退按语速密度均匀切段：{e}")

    # 兜底策略：避开前 3 分钟暖场和最后 2 分钟散场，均匀选取说话密度最高的 50 秒窗口
    usable_start = min(180.0, total_dur * 0.1)
    usable_end = max(usable_start + 50.0, total_dur - min(120.0, total_dur * 0.08))
    step = max(55.0, (usable_end - usable_start) / max(1, n_clips))
    clips = []
    for i in range(n_clips):
        st = usable_start + i * step
        if st + 30 > total_dur:
            break
        ed = min(total_dur, st + 52.0)
        clips.append({"idx": i + 1, "start": round(st, 2), "end": round(ed, 2), "topic": f"会议精华 #{i + 1}"})
    return clips


def translate_segments(segs: list, langs: tuple, title_zh: str) -> dict:
    """分批调用 LLM 按术语表将中文字幕精准翻译成 EN / KO / HI + 标题、Hook 与 B1 品牌动态数据卡片"""
    glossary_str = "\n".join(f"- {k} => {v}" for k, v in GLOSSARY.items())
    out = {lg: {"title": "", "hook": "", "cards": [], "segments": []} for lg in langs}

    lang_desc = {
        "en": "Natural, punchy American English for Web3/DeFi YouTube Shorts & TikTok.",
        "ko": "자연스럽고 임팩트 있는 한국어 구어체(크립토/웹3 커뮤니티 톤).",
        "hi": "Natural conversational Hindi in Devanagari script (हिन्दी) with standard Web3 English terms like LGNS, AiLGNS, DeFi, OTC, Web3 kept naturally (Indian crypto Hinglish-Devanagari style).",
    }

    batch_size = 30
    clip_sample = " ".join(s["zh"] for s in segs[:32])[:1400]
    for lg in langs:
        sys_p = (
            f"You are an expert Web3 conference translator & viral shorts copywriter.\n"
            f"Target language ({lg}): {lang_desc[lg]}\n"
            f"Strict Glossary (MUST obey):\n{glossary_str}\n"
            f"Note: The Chinese transcript is from speech-to-text and may contain phonetic typos on crypto terms "
            f"(e.g. 雷尔豆=LayerZero, 阿鲁比/阿努比/阿鲁比基金会=Anubis Foundation, 全联=全链/omnichain, 跨年=跨链/cross-chain, 公诺=高速公路). Always infer and translate the accurate Web3 meaning.\n"
            f"Keep each translated line concise so spoken dubbing matches the original timing cleanly. NEVER leave any Chinese characters in the output."
        )
        # 1. 翻译标题、Hook 与 3 张 B1 官号级视觉数据卡片（零额外接口调用）
        meta_j = call_llm_json(
            sys_p,
            f"Chinese topic: {title_zh}\n"
            f"Transcript excerpt: {clip_sample}\n"
            f"Return JSON only with keys:\n"
            f"- title: viral title in target language (max 68 chars)\n"
            f"- hook: punchy 2-line hook in target language (max 48 chars)\n"
            f"- cards: array of exactly 3 visual stat cards for a sleek Binance/Solana-style vertical video:\n"
            f"  Card 1 & 2 highlight the top concrete numbers/concepts from the transcript; Card 3 ties to AiLGNS 0% fee hub (ailgns.dev).\n"
            f"  Each card: {{\"eyebrow\": \"01 / SHORT TAG (max 24 chars)\", \"stat\": \"BOLD SHORT METRIC OR 2-3 WORD HEADLINE (max 12 chars, e.g. $50M+, 170+ CHAINS, 0% FEE)\", \"sub\": \"concise 1-line insight (max 42 chars)\", \"pills\": [\"TAG 1 (max 16 chars)\", \"TAG 2 (max 16 chars)\"], \"token\": \"one of lgns|ailgns|anubis|glgns|flgns\"}}"
        )
        out[lg]["title"] = str(meta_j.get("title", title_zh)).strip()
        out[lg]["hook"] = str(meta_j.get("hook", out[lg]["title"])).strip()
        out[lg]["cards"] = meta_j.get("cards") if isinstance(meta_j.get("cards"), list) else []

        # 2. 分批翻译全部字幕段
        translated = []
        for i in range(0, len(segs), batch_size):
            batch = segs[i:i + batch_size]
            payload = [{"i": j, "zh": s["zh"]} for j, s in enumerate(batch)]
            res = call_llm_json(
                sys_p,
                "Translate each item's 'zh' field into the target language. Keep array length and indices exact.\n"
                "Return JSON: {\"items\": [{\"i\": 0, \"text\": \"...\"}]}\n"
                + json.dumps(payload, ensure_ascii=False)
            )
            by_i = {int(x["i"]): str(x.get("text", "")).strip() for x in res.get("items", []) if "i" in x}
            for j, s in enumerate(batch):
                translated.append({
                    "start": s["start"],
                    "end": s["end"],
                    "zh": s["zh"],
                    "text": by_i.get(j, s["zh"]),
                })
        out[lg]["segments"] = translated
    return out


async def _tts_one(text: str, voice: str, out_mp3: str, fallback_voice: str = "") -> None:
    clean = re.sub(r"[\s\.,;:!?。，；：！？\-—~…\"'()\[\]{}]+", "", text)
    if not clean:
        return
    voices_to_try = [voice, voice]
    if fallback_voice and fallback_voice != voice:
        voices_to_try += [fallback_voice, fallback_voice]
    else:
        voices_to_try += [voice, voice]
    last_err = None
    for attempt, v in enumerate(voices_to_try):
        try:
            comm = edge_tts.Communicate(text=text, voice=v, rate="+6%")
            await comm.save(out_mp3)
            if os.path.exists(out_mp3) and os.path.getsize(out_mp3) >= 200:
                return
        except Exception as e:
            last_err = e
            if attempt < len(voices_to_try) - 1:
                await asyncio.sleep(1.0 * (attempt + 1))
    log(f"⚠️ 单句 TTS 跳过（重试仍失败）：{text[:30]} | {last_err}")


def synthesize_dub_track(segments: list, lang: str, voice: str, total_dur: float, work_sub: str, tag: str) -> tuple:
    """逐句合成神经语音，温和变速对齐原时间轴，并拼成与视频等长的单一配音音轨，返回 (dub_wav, aligned_segments)"""
    ff = get_ffmpeg()
    seg_dir = os.path.join(work_sub, f"tts_{tag}_{lang}")
    os.makedirs(seg_dir, exist_ok=True)

    async def run_all():
        tasks = []
        paths = []
        for idx, s in enumerate(segments):
            txt = (s.get("text") or "").strip()
            if not txt:
                paths.append(None)
                continue
            p = os.path.join(seg_dir, f"s{idx:04d}.mp3")
            paths.append(p)
            if not os.path.exists(p) or os.path.getsize(p) < 500:
                fb = VOICE_POOLS[lang][0] if VOICE_POOLS.get(lang) else voice
                tasks.append(_tts_one(txt, voice, p, fallback_voice=fb))
        # 限制并发 4 路避免触发微软限流
        sem = asyncio.Semaphore(4)
        async def guarded(coro):
            async with sem:
                await coro
        if tasks:
            await asyncio.gather(*(guarded(t) for t in tasks))
        return paths

    mp3_paths = asyncio.run(run_all())

    # 对齐时间轴并做柔和 atempo 调速（0.94 ~ 1.30），保证不重叠、不拖拍、不发尖
    sr = 24000
    nch = 2
    sampwidth = 2
    frame_bytes = nch * sampwidth
    aligned = []
    placed_wavs = []
    cursor = 0.0
    for idx, (s, mp3) in enumerate(zip(segments, mp3_paths)):
        if not mp3 or not os.path.exists(mp3) or os.path.getsize(mp3) < 200:
            continue
        raw_dur = probe_duration(mp3)
        if raw_dur <= 0.05:
            continue
        st = max(float(s["start"]), cursor + 0.04)
        next_st = float(segments[idx + 1]["start"]) if idx + 1 < len(segments) else total_dur
        slot = max(1.0, min(total_dur - st, max(float(s["end"]) - st, next_st - st - 0.05)))
        tempo = 1.0
        if raw_dur > slot and slot > 0.4:
            tempo = min(1.30, max(1.0, raw_dur / slot))
        eff_dur = raw_dur / tempo
        if st + 0.3 >= total_dur:
            break
        wav_i = os.path.join(seg_dir, f"a{idx:04d}.wav")
        af = f"atempo={tempo:.3f},aresample={sr}" if tempo > 1.02 else f"aresample={sr}"
        subprocess.run([
            ff, "-y", "-hide_banner", "-loglevel", "error",
            "-i", mp3, "-af", af, "-ac", str(nch), "-ar", str(sr), "-c:a", "pcm_s16le", wav_i
        ], check=True)
        end_t = min(total_dur, st + eff_dur)
        aligned.append({"start": round(st, 2), "end": round(end_t, 2), "text": s["text"]})
        placed_wavs.append((st, wav_i))
        cursor = end_t

    # 顺序流式拼接单一 24kHz 立体声 WAV（各句严格非重叠，80 分钟长片仅耗时 <1 秒、零 16GB 中间文件膨胀）
    dub_wav = os.path.join(work_sub, f"dub_{tag}_{lang}.wav")
    total_frames = max(1, int(round(total_dur * sr)))
    zero_chunk = b"\x00" * (sr * frame_bytes)  # 1s 静音块

    def _write_silence(wf_out, frames: int) -> None:
        while frames > 0:
            n = min(frames, sr)
            wf_out.writeframesraw(zero_chunk[:n * frame_bytes])
            frames -= n

    written_frames = 0
    with wave.open(dub_wav, "wb") as wf_out:
        wf_out.setnchannels(nch)
        wf_out.setsampwidth(sampwidth)
        wf_out.setframerate(sr)
        for st, wf_path in placed_wavs:
            target_frame = min(total_frames, max(written_frames, int(round(st * sr))))
            if target_frame > written_frames:
                _write_silence(wf_out, target_frame - written_frames)
                written_frames = target_frame
            if written_frames >= total_frames:
                break
            with wave.open(wf_path, "rb") as wf_in:
                rem = total_frames - written_frames
                data = wf_in.readframes(rem)
                wf_out.writeframesraw(data)
                written_frames += len(data) // frame_bytes
        if written_frames < total_frames:
            _write_silence(wf_out, total_frames - written_frames)
    return dub_wav, aligned


def ass_time(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    cs = int(round((sec - math.floor(sec)) * 100))
    if cs >= 100:
        cs = 99
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def esc_ass(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\n", "\\N")


def wrap_sub(text: str, lang: str, vertical: bool) -> str:
    t = re.sub(r"\s+", " ", text).strip()
    if lang == "ko":
        limit = 20 if vertical else 34
    elif lang == "hi":
        limit = 30 if vertical else 52
    else:
        limit = 28 if vertical else 52
    lines = textwrap.wrap(t, width=limit, break_long_words=False, break_on_hyphens=False)
    if len(lines) > 3:
        lines = lines[:2] + [" ".join(lines[2:])]
    return "\\N".join(lines)


def write_ass_file(
    ass_path: str,
    aligned: list,
    lang: str,
    skin: dict,
    vertical: bool,
    total_dur: float,
    hook_text: str,
    cta_text: str,
) -> str:
    font = get_font_name(lang)
    res_x, res_y = (1080, 1920) if vertical else (1920, 1080)
    sub_size = 56 if (vertical and lang == "en") else (52 if vertical else 48)
    hook_size = 64 if lang == "en" else 58
    badge_size = 34
    cta_size = 38 if vertical else 28
    cta_align = 2 if vertical else 9
    cta_margin_v = 140 if vertical else 26
    cta_margin_r = 48 if vertical else 36
    margin_v = 340 if vertical else 58

    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {res_x}
PlayResY: {res_y}
ScaledBorderAndShadow: yes
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,{font},{sub_size},&H00FFFFFF,&H0000FFFF,&H00120B24,&H96000000,-1,0,0,0,100,100,0,0,1,4.5,2,2,64,64,{margin_v},1
Style: Badge,{font},{badge_size},{skin['gold_ass']},&H00FFFFFF,&H00120B24,&HB0120B24,-1,0,0,0,100,100,0,0,3,10,0,8,50,50,155,1
Style: Hook,{font},{hook_size},&H00FFFFFF,&H00FFFFFF,&H00120B24,&H80000000,-1,0,0,0,100,100,0,0,1,5,3,8,56,56,245,1
Style: CTA,{font},{cta_size},{skin['gold_ass']},&H00FFFFFF,&H00120B24,&HC0120B24,-1,0,0,0,100,100,0,0,3,10,0,{cta_align},48,{cta_margin_r},{cta_margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev = []
    t_end = ass_time(total_dur)
    if vertical:
        badge = LANG_META[lang]["badge"]
        ev.append(f"Dialogue: 2,0:00:00.00,{t_end},Badge,,0,0,0,,{esc_ass(badge)}")
        wrapped_hook = wrap_sub(hook_text, lang, True)
        ev.append(f"Dialogue: 2,0:00:00.00,{t_end},Hook,,0,0,0,,{wrapped_hook}")
        ev.append(f"Dialogue: 2,0:00:00.00,{t_end},CTA,,0,0,0,,{esc_ass(cta_text)}")
    else:
        ev.append(f"Dialogue: 2,0:00:00.00,{t_end},CTA,,0,0,0,,{esc_ass(cta_text)}")

    for s in aligned:
        txt = wrap_sub(s["text"], lang, vertical)
        ev.append(f"Dialogue: 1,{ass_time(s['start'])},{ass_time(s['end'])},Sub,,0,0,0,,{txt}")

    with open(ass_path, "w", encoding="utf-8") as f:
        f.write(header + "\n".join(ev) + "\n")
    return ass_path


def render_video(
    src_mp4: str,
    dub_wav: str,
    ass_path: str,
    out_mp4: str,
    skin: dict,
    vertical: bool,
    total_dur: float,
    orig_vol: float = 0.0,
) -> str:
    """渲染高清成片（支持竖屏 1080x1920 防重皮肤包装 + 横屏 1920x1080 完整版；默认 orig_vol=0 完全去除中文原声，只保留纯净外语配音）"""
    ff = get_ffmpeg()
    os.makedirs(os.path.dirname(out_mp4), exist_ok=True)
    # 转义 ASS 路径中特殊字符给 ffmpeg filtergraph
    ass_esc = ass_path.replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
    vcodec = "h264_videotoolbox" if platform.system().lower() == "darwin" else "libx264"
    v_opts = ["-c:v", "h264_videotoolbox", "-b:v", "4200k"] if vcodec == "h264_videotoolbox" else [
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "22"
    ]

    if orig_vol > 0.001:
        audio_fc = (
            f"[0:a]volume={orig_vol:.2f}[origa];"
            f"[1:a]volume=1.08[duba];"
            f"[origa][duba]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]"
        )
    else:
        # 100% 纯净外语配音，彻底静音原视频中文音轨，无双语串音干扰
        audio_fc = "[1:a]volume=1.10,alimiter=limit=0.95[aout]"

    if vertical:
        # 9:16 竖屏：柔和暗色虚化背景 + 中央清晰会议主画面（16:9 完整无裁切）+ 品牌高亮边框 + 底部实时进度条 + ASS 标题/字幕/CTA
        sat = skin["eq_sat"]
        bri = skin["eq_bright"]
        bar_col = skin["bar_hex"]
        acc_col = skin["accent_hex"]
        fc = (
            f"[0:v]scale=135:240:force_original_aspect_ratio=increase,crop=135:240,"
            f"gblur=sigma=4,scale=1080:1920:flags=bilinear,eq=brightness=-0.28:saturation=0.75[bg];"
            f"[0:v]scale=1036:-2:force_original_aspect_ratio=decrease,eq=saturation={sat}:brightness={bri},"
            f"pad=1044:ih+8:4:4:{acc_col}[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2-90[comp];"
            f"[comp]drawbox=x=0:y=1906:w='iw*min(1,t/{max(1.0, total_dur):.2f})':h=14:color={bar_col}@0.95:t=fill,"
            f"ass='{ass_esc}'[vout];"
            f"{audio_fc}"
        )
    else:
        # 16:9 完整横屏长视频（YouTube 主频道 + 站内国际会议厅）+ 左上角官方 AiLGNS Logo 水印
        logo_p = os.path.join(SCRIPT_DIR, "assets", "ailgns_mark.png")
        if os.path.exists(logo_p):
            fc = (
                f"[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,"
                f"pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color={skin['bg_hex']}[base];"
                f"[2:v]scale=54:54[lgm];"
                f"[base][lgm]overlay=34:24,ass='{ass_esc}'[vout];"
                f"{audio_fc}"
            )
            extra_inputs = ["-i", logo_p]
        else:
            fc = (
                f"[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,"
                f"pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color={skin['bg_hex']},"
                f"ass='{ass_esc}'[vout];"
                f"{audio_fc}"
            )
            extra_inputs = []

    if vertical:
        extra_inputs = []

    cmd = [
        ff, "-y", "-hide_banner", "-loglevel", "warning",
        "-i", src_mp4, "-i", dub_wav, *extra_inputs,
        "-filter_complex", fc,
        "-map", "[vout]", "-map", "[aout]",
        *v_opts,
        "-pix_fmt", "yuv420p", "-r", "30",
        "-c:a", "aac", "-b:a", "128k",
        "-map_metadata", "-1",
        "-metadata", f"comment=ailgns-{skin['id']}-{random.randint(100000,999999)}",
        "-movflags", "+faststart",
        "-t", f"{total_dur:.2f}",
        out_mp4,
    ]
    subprocess.run(cmd, check=True)
    return out_mp4


def upload_r2_if_configured(local_path: str, key: str) -> str:
    bucket = os.environ.get("R2_BUCKET", "").strip()
    endpoint = os.environ.get("R2_ENDPOINT", "").strip()
    ak = os.environ.get("R2_ACCESS_KEY_ID", "").strip()
    sk = os.environ.get("R2_SECRET_ACCESS_KEY", "").strip()
    pub_base = os.environ.get("R2_PUBLIC_BASE", "").strip().rstrip("/")
    if not (bucket and endpoint and ak and sk):
        return ""
    import boto3
    s3 = boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=ak,
        aws_secret_access_key=sk,
        region_name="auto",
    )
    s3.upload_file(local_path, bucket, key, ExtraArgs={"ContentType": "video/mp4"})
    url = f"{pub_base}/{key}" if pub_base else f"r2://{bucket}/{key}"
    # 上传 R2 成功后按开关自动清理本地大文件，彻底杜绝 160G 硬盘爆盘
    if os.environ.get("VF_DELETE_LOCAL_AFTER_R2", "1").strip() == "1" and url.startswith("https://"):
        try:
            os.remove(local_path)
        except OSError:
            pass
    return url


def append_queue(item: dict) -> None:
    os.makedirs(STATE_DIR, exist_ok=True)
    qpath = os.path.join(STATE_DIR, "queue.jsonl")
    with open(qpath, "a", encoding="utf-8") as f:
        f.write(json.dumps(item, ensure_ascii=False) + "\n")


def process_meeting(
    mid: str,
    langs: tuple,
    mode: str,
    n_clips: int,
    start_sec: float = 0.0,
    duration_sec: float = 0.0,
    translation_json: str = "",
    cleanup_work: bool = False,
    clip_style_override: str = "",
    avatar_engine_override: str = "",
) -> list:
    detail = get_meeting_detail(mid)
    if not detail.get("ok"):
        raise RuntimeError(f"无法解析会议 {mid}: {detail}")
    src_url = detail.get("m3u8") or detail.get("video")
    if not src_url:
        raise RuntimeError(f"会议 {mid} 不是 Cloudflare Stream/MP4（kind={detail.get('kind')}），跳过")

    # 查会议标题
    title_zh = f"AiLGNS 社区会议 #{mid}"
    for it in list_meetings():
        if str(it.get("id")) == str(mid):
            title_zh = it.get("title") or title_zh
            break

    work_sub = os.path.join(WORK_DIR, f"m{mid}_{int(start_sec)}_{int(duration_sec)}")
    out_sub = os.path.join(OUT_DIR, f"m{mid}")
    os.makedirs(work_sub, exist_ok=True)
    os.makedirs(out_sub, exist_ok=True)

    src_mp4 = os.path.join(work_sub, "source.mp4")
    if not os.path.exists(src_mp4) or os.path.getsize(src_mp4) < 50_000:
        download_source(src_url, src_mp4, start_sec=start_sec, duration_sec=duration_sec)
    total_dur = probe_duration(src_mp4)
    log(f"📼 会议 #{mid}「{title_zh}」源片就绪：{total_dur:.1f}s")

    # 1. 转录或载入外部翻译稿（离线样片/单元测试模式支持 --translation-json）
    if translation_json and os.path.exists(translation_json):
        trans_pack = json.load(open(translation_json, "r", encoding="utf-8"))
        segs_zh = trans_pack.get("zh_segments", [])
        windows = trans_pack.get("clips") or [{"idx": 1, "start": 0.0, "end": total_dur, "topic": title_zh}]
    else:
        segs_zh = transcribe(src_mp4, work_sub)
        windows = select_highlight_windows(segs_zh, total_dur, n_clips) if mode in ("clips", "both") else []
        trans_pack = {"full": {}, "clip_trans": {}}

    outputs = []
    ff = get_ffmpeg()

    # 2. 方案 A 轨道 1：整场完整版（16:9 横屏，给 YouTube 长视频 + 站内国际会议厅）
    if mode in ("full", "both"):
        full_trans = trans_pack.get("full") or translate_segments(segs_zh, langs, title_zh)
        for li, lg in enumerate(langs):
            t_info = full_trans[lg]
            voice = VOICE_POOLS[lg][int(mid) % len(VOICE_POOLS[lg])]
            skin = SKINS[(int(mid) + li) % len(SKINS)]
            dub_wav, aligned = synthesize_dub_track(t_info["segments"], lg, voice, total_dur, work_sub, "full")
            ass_path = os.path.join(work_sub, f"full_{lg}.ass")
            write_ass_file(ass_path, aligned, lg, skin, False, total_dur, t_info["hook"], LANG_META[lg]["cta"])
            out_mp4 = os.path.join(out_sub, f"m{mid}_full_{lg}.mp4")
            render_video(src_mp4, dub_wav, ass_path, out_mp4, skin, False, total_dur)
            sz_mb = os.path.getsize(out_mp4) / 1024 / 1024
            r2_url = upload_r2_if_configured(out_mp4, f"meetings/m{mid}/full_{lg}.mp4")
            rec = {
                "id": f"m{mid}_full_{lg}",
                "meeting_id": str(mid),
                "kind": "full",
                "lang": lg,
                "title": t_info["title"],
                "description": f"{t_info['title']}\n\n{LANG_META[lg]['full_cta']}\n{LANG_META[lg]['hashtags']}",
                "local_path": out_mp4,
                "r2_url": r2_url,
                "duration_sec": round(total_dur, 1),
                "skin": skin["id"],
                "voice": voice,
                "created_at": int(time.time()),
            }
            append_queue(rec)
            outputs.append(rec)
            log(f"✅ 完整版完成：{r2_url or out_mp4} ({sz_mb:.1f} MB)")

    # 3. 方案 A 轨道 2：自动精华短片（9:16 竖屏，支持 anchor=数字人分屏播报 / native=B1 品牌动效大片 / screen=原录屏）
    clip_style = (clip_style_override or os.environ.get("VF_CLIP_STYLE", "native")).strip().lower()
    avatar_engine = (avatar_engine_override or os.environ.get("VF_AVATAR_ENGINE", "latentsync")).strip().lower()
    if mode in ("clips", "both"):
        for w in windows:
            cidx = w["idx"]
            cst, ced = float(w["start"]), float(w["end"])
            cdur = max(10.0, ced - cst)
            clip_src = ""
            if clip_style in ("native", "anchor"):
                clip_dur = cdur
            else:
                clip_src = os.path.join(work_sub, f"clip_{cidx:02d}_src.mp4")
                if cst == 0.0 and abs(cdur - total_dur) < 1.0:
                    clip_src = src_mp4
                else:
                    subprocess.run([
                        ff, "-y", "-hide_banner", "-loglevel", "error",
                        "-ss", f"{cst:.2f}", "-t", f"{cdur:.2f}", "-i", src_mp4,
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", clip_src
                    ], check=True)
                clip_dur = probe_duration(clip_src)

            # 截取落在当前窗口内的字幕段并将时间归零
            if translation_json and str(cidx) in (trans_pack.get("clip_trans") or {}):
                ctrans = trans_pack["clip_trans"][str(cidx)]
            else:
                c_segs = []
                for s in segs_zh:
                    if s["end"] <= cst + 0.1 or s["start"] >= ced - 0.1:
                        continue
                    c_segs.append({
                        "start": round(max(0.0, s["start"] - cst), 2),
                        "end": round(min(clip_dur, s["end"] - cst), 2),
                        "zh": s["zh"],
                    })
                ctrans = translate_segments(c_segs, langs, w.get("topic") or title_zh)

            for li, lg in enumerate(langs):
                t_info = ctrans[lg]
                # 数字人模式严格匹配主播性别音色；纯动效模式轮换全池音色
                vpool = ANCHOR_VOICE_POOLS.get(lg, VOICE_POOLS[lg]) if clip_style == "anchor" else VOICE_POOLS[lg]
                voice = vpool[(int(mid) + cidx + li) % len(vpool)]
                skin_idx = (int(mid) + cidx + li) % len(SKINS)
                skin = SKINS[skin_idx]
                dub_wav, aligned = synthesize_dub_track(t_info["segments"], lg, voice, clip_dur, work_sub, f"c{cidx:02d}")
                used_style = clip_style
                out_mp4 = os.path.join(out_sub, f"m{mid}_clip{cidx:02d}_{lg}_{used_style}_{skin['id']}.mp4")
                if clip_style == "anchor":
                    try:
                        anchor_mp4 = generate_talking_anchor(
                            ff=ff,
                            lang=lg,
                            dub_wav=dub_wav,
                            total_dur=clip_dur,
                            work_sub=work_sub,
                            state_dir=STATE_DIR,
                            tag=f"c{cidx:02d}",
                            engine=avatar_engine,
                            log_fn=log,
                        )
                        render_anchor_split_video(
                            ff=ff,
                            anchor_mp4=anchor_mp4,
                            dub_wav=dub_wav,
                            aligned_subs=aligned,
                            lang=lg,
                            font_name=get_font_name(lg),
                            lang_meta=LANG_META[lg],
                            skin=skin,
                            skin_offset=skin_idx,
                            total_dur=clip_dur,
                            title=t_info["title"],
                            hook=t_info["hook"],
                            cards_raw=t_info.get("cards", []),
                            out_mp4=out_mp4,
                        )
                    except Exception as e:
                        log(f"⚠️ 数字人对口型失败，自动降级为 B1 品牌动效成片：{e}")
                        used_style = "native"
                        out_mp4 = os.path.join(out_sub, f"m{mid}_clip{cidx:02d}_{lg}_{skin['id']}.mp4")
                        render_branded_native_video(
                            ff=ff,
                            dub_wav=dub_wav,
                            aligned_subs=aligned,
                            lang=lg,
                            font_name=get_font_name(lg),
                            lang_meta=LANG_META[lg],
                            skin=skin,
                            skin_offset=skin_idx,
                            total_dur=clip_dur,
                            title=t_info["title"],
                            hook=t_info["hook"],
                            cards_raw=t_info.get("cards", []),
                            out_mp4=out_mp4,
                        )
                elif clip_style == "native":
                    out_mp4 = os.path.join(out_sub, f"m{mid}_clip{cidx:02d}_{lg}_{skin['id']}.mp4")
                    render_branded_native_video(
                        ff=ff,
                        dub_wav=dub_wav,
                        aligned_subs=aligned,
                        lang=lg,
                        font_name=get_font_name(lg),
                        lang_meta=LANG_META[lg],
                        skin=skin,
                        skin_offset=skin_idx,
                        total_dur=clip_dur,
                        title=t_info["title"],
                        hook=t_info["hook"],
                        cards_raw=t_info.get("cards", []),
                        out_mp4=out_mp4,
                    )
                else:
                    out_mp4 = os.path.join(out_sub, f"m{mid}_clip{cidx:02d}_{lg}_{skin['id']}.mp4")
                    ass_path = os.path.join(work_sub, f"c{cidx:02d}_{lg}.ass")
                    write_ass_file(ass_path, aligned, lg, skin, True, clip_dur, t_info["hook"], LANG_META[lg]["cta"])
                    render_video(clip_src, dub_wav, ass_path, out_mp4, skin, True, clip_dur)
                sz_mb = os.path.getsize(out_mp4) / 1024 / 1024
                r2_url = upload_r2_if_configured(out_mp4, f"meetings/m{mid}/clip{cidx:02d}_{lg}.mp4")
                rec = {
                    "id": f"m{mid}_clip{cidx:02d}_{lg}",
                    "meeting_id": str(mid),
                    "kind": "clip",
                    "style": used_style,
                    "lang": lg,
                    "title": t_info["title"],
                    "hook": t_info["hook"],
                    "description": f"{t_info['title']}\n\n{LANG_META[lg]['full_cta']}\n{LANG_META[lg]['hashtags']}",
                    "local_path": out_mp4,
                    "r2_url": r2_url,
                    "duration_sec": round(clip_dur, 1),
                    "skin": skin["id"],
                    "voice": voice,
                    "created_at": int(time.time()),
                }
                append_queue(rec)
                outputs.append(rec)
                log(f"✅ 短片完成({used_style})：{r2_url or out_mp4} ({sz_mb:.2f} MB | skin={skin['id']} | voice={voice})")

    if cleanup_work and os.path.exists(work_sub):
        shutil.rmtree(work_sub, ignore_errors=True)
    return outputs


def run_daemon(langs: tuple, mode: str, n_clips: int, poll_sec: int) -> None:
    os.makedirs(STATE_DIR, exist_ok=True)
    done_file = os.path.join(STATE_DIR, "processed_meetings.json")
    daily_file = os.path.join(STATE_DIR, "daily_meetings.json")
    max_per_day = max(1, int(os.environ.get("VF_MAX_MEETINGS_PER_DAY", "3")))
    log(
        f"🚀 AiLGNS 云端会议视频工厂守护进程启动 | mode={mode} | style={os.environ.get('VF_CLIP_STYLE', 'native')} "
        f"| langs={','.join(langs)} | clips={n_clips} | max_per_day={max_per_day}"
    )
    while True:
        try:
            has_llm = any(os.environ.get(k, "").strip() for k in ("LLM_API_KEY", "DEEPSEEK_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY"))
            if not has_llm:
                log("⏸ 云端工厂已就绪待命：等待在 .env 中填入 DEEPSEEK_API_KEY / GROQ_API_KEY 后重启即可自动开跑（不浪费流量与算力）")
                time.sleep(min(poll_sec, 600))
                continue
            free_gb = shutil.disk_usage(OUT_DIR if os.path.exists(OUT_DIR) else "/").free / (1024 ** 3)
            if free_gb < 20.0:
                log(f"⚠️ 磁盘剩余仅 {free_gb:.1f} GB（安全阈值 20 GB），暂停新生产，请配置 R2 或清理旧成片")
                time.sleep(min(poll_sec, 600))
                continue
            today_key = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
            daily_cnt = json.load(open(daily_file, "r", encoding="utf-8")) if os.path.exists(daily_file) else {}
            used_today = int(daily_cnt.get(today_key, 0))
            if used_today >= max_per_day:
                log(f"🛡️ 今日已达上限（{used_today}/{max_per_day} 场，锁死日预算不超支），等待明日自动继续…")
                time.sleep(min(poll_sec, 1800))
                continue
            done = set(json.load(open(done_file, "r", encoding="utf-8"))) if os.path.exists(done_file) else set()
            items = list_meetings()
            # 每次巡检最多连续处理 1 场最新未处理会议，平稳控流不爆盘
            todo = [it for it in items if str(it.get("id")) not in done and it.get("kind") in ("stream", "mp4")]
            if todo:
                target = todo[0]
                mid = str(target["id"])
                log(f"🆕 发现待加工会议 #{mid}（今日第 {used_today + 1}/{max_per_day} 场）：{target.get('title')}")
                process_meeting(mid, langs, mode, n_clips, cleanup_work=True)
                done.add(mid)
                with open(done_file, "w", encoding="utf-8") as f:
                    json.dump(sorted(done), f, indent=2)
                daily_cnt[today_key] = used_today + 1
                with open(daily_file, "w", encoding="utf-8") as f:
                    json.dump(daily_cnt, f, indent=2)
            else:
                log("💤 暂无新会议视频，休眠等待下一轮巡检…")
        except Exception as e:
            log(f"⚠️ 守护巡检异常：{e}")
        time.sleep(poll_sec)


def main():
    ap = argparse.ArgumentParser(description="AiLGNS 多语种会议视频工厂（方案 A）")
    ap.add_argument("--list", action="store_true", help="列出线上最新会议视频")
    ap.add_argument("--meeting", type=str, default="", help="指定会议编号（如 116）")
    ap.add_argument("--langs", type=str, default="en,ko,hi", help="目标语种，逗号分隔（en,ko,hi）")
    ap.add_argument("--mode", choices=["both", "full", "clips"], default="both", help="both=方案A完整+短片")
    ap.add_argument("--clips", type=int, default=10, help="每场提取精华短片条数（默认 10）")
    ap.add_argument("--start-sec", type=float, default=0.0, help="仅拉取起始秒数（试跑样片用）")
    ap.add_argument("--duration-sec", type=float, default=0.0, help="仅拉取时长秒数（试跑样片用，0=整场）")
    ap.add_argument("--translation-json", type=str, default="", help="离线/预审翻译稿 JSON 路径")
    ap.add_argument("--style", choices=["", "native", "anchor", "screen"], default="", help="竖屏风格：anchor=数字人分屏 / native=B1品牌动效 / screen=原录屏")
    ap.add_argument("--avatar-engine", choices=["", "latentsync", "kling_avatar"], default="", help="数字人引擎：latentsync(省钱日更) / kling_avatar(旗舰电影级)")
    ap.add_argument("--cleanup", action="store_true", help="完成后自动删除临时缓存文件")
    ap.add_argument("--daemon", action="store_true", help="启动 24/7 云端守护模式")
    ap.add_argument("--poll-sec", type=int, default=1800, help="守护模式巡检间隔秒数（默认 1800）")
    args = ap.parse_args()

    if args.list:
        for it in list_meetings()[:15]:
            print(f"  #{it['id']} [{it.get('kind')}] views={it.get('views',0)} | {it.get('title')}")
        return

    langs = tuple(x.strip().lower() for x in args.langs.split(",") if x.strip() in LANG_META) or DEFAULT_LANGS
    if args.daemon:
        run_daemon(langs, args.mode, args.clips, args.poll_sec)
        return

    if not args.meeting:
        ap.error("请指定 --meeting <id> 或 --list 或 --daemon")

    res = process_meeting(
        args.meeting,
        langs,
        args.mode,
        args.clips,
        start_sec=args.start_sec,
        duration_sec=args.duration_sec,
        translation_json=args.translation_json,
        cleanup_work=args.cleanup,
        clip_style_override=args.style,
        avatar_engine_override=args.avatar_engine,
    )
    print(json.dumps({"ok": True, "count": len(res), "outputs": res}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
