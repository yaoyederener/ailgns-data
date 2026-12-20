#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🌐 AiLGNS 长视频多平台高光切片 & 全自动分发引擎
（YouTube 1–2h 完整版 -> 零额外 TTS 成本提取 65–78s 广播级 9:16 竖屏高光切片 -> 同步分发至 Telegram 四语频道 / TikTok / Instagram Reels / X）

核心特性：
  1. 零额外配音成本：直接从已精修渲染的四语 1080p 成片精准裁取最高能 65–78s 黄金区间（非中文已 100% 消掉中文原声）。
  2. 广播级 9:16 竖屏视觉包装：暗夜黑曜石紫金渐变 + 纯黑圆底荧光绿 Anubis 官方链标 + 16:9 演播室实况声波视窗 + Chromium HarfBuzz 超大无乱码四语字幕 + 底部平台安全区。
  3. 严格满足全平台硬限制：
     - Instagram Reels <= 90s（本模块严格控制在 62–78s）
     - X (Twitter) 免费版 <= 140s & 推文 <= 280 字符（按 t.co 23 字符精准计量）
     - Telegram Bot API sendVideo <= 50MB（自动控码率 <= 44MB，直传原生视频 + 行内按钮）
     - TikTok 9:16 竖屏 1080×1920 高完播黄金时长（经 R2 直链 + Zernio 官方 OAuth 发布）
  4. 幂等账本防重（social_ledger.json）+ R2 临时短视频 3 天自动清理（与本地三天一删联动）。
"""
import argparse
import base64
import datetime
import hashlib
import hmac
import html
import json
import os
import platform
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import requests
from playwright.sync_api import sync_playwright

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))

from longvideo_renderer import (  # noqa: E402
    HTML_FONT_STACKS,
    _esc,
    _highlight_headline,
    _load_asset_uris,
    fmt_hms,
    get_ffmpeg,
)

WORK_ROOT = Path(os.environ.get("LV_WORK_DIR", os.path.expanduser("~/.ailgns-video-factory/longvideo")))
STATE_FILE = WORK_ROOT / "processed_longvideos.json"
LEDGER_FILE = WORK_ROOT / "social_ledger.json"
INVITE_URL = "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322"
SITE_URL = "https://ailgns.dev"
ALL_LANGS = ("zh", "en", "ko", "hi")
TG_MAX_BYTES = 45 * 1024 * 1024  # 保守 45MB，稳妥低于 Telegram Bot API 50MB 限制

CLIP_W, CLIP_H, CLIP_FPS = 1080, 1920, 24
# 从 1920×1080 原成片顶部裁取 y=0..866（完整包含顶栏+动态黑板+右侧主讲人&44柱真实FFT声波，干净裁去底部横屏小字幕）
SRC_CROP_W, SRC_CROP_H = 1920, 866
WIN_X, WIN_Y, WIN_W, WIN_H = 30, 488, 1020, 460  # 1020/460 == 1920/866 零拉伸完美等比

SOCIAL_UI = {
    "zh": {
        "top_tag": "AiLGNS · Anubis公链 · LGNS",
        "clip_badge": "高光精华",
        "kicker": "核心深度拆解 · 广播级精修原声",
        "deck_label": "LIVE STUDIO DECK · 44 柱真实声波",
        "takeaway_lbl": "本段核心爆点",
        "cta_sub": "完整 1 小时精修版见 YouTube 频道",
        "yt_btn": "▶️ 观看 YouTube 完整版",
        "site_btn": "🚀 打开 ailgns.dev",
        "inv_btn": "🎁 社区邀请加入",
        "tg_header": "🔥 【高光精华】",
        "tg_watch": "▶️ 观看 1 小时完整精修版：",
        "tg_site": "🌐 官网（0 费 OTC · LP 拼车 · Anubis 账本）：",
        "tg_inv": "🔗 官方社区邀请链接：",
        "tg_tags": "#AiLGNS #Anubis公链 #LGNS #Helix #Web3",
    },
    "en": {
        "top_tag": "AiLGNS · Anubis Chain · LGNS",
        "clip_badge": "HIGHLIGHT",
        "kicker": "STUDIO DEEP DIVE · ENGLISH DUB",
        "deck_label": "LIVE STUDIO DECK · 44-BAND FFT AUDIO",
        "takeaway_lbl": "KEY TAKEAWAY",
        "cta_sub": "Full 1-Hour Studio Edition on YouTube",
        "yt_btn": "▶️ Watch Full YouTube Edition",
        "site_btn": "🚀 Open ailgns.dev",
        "inv_btn": "🎁 Community Invite",
        "tg_header": "🔥 [HIGHLIGHT] ",
        "tg_watch": "▶️ Full 1-Hour Studio Briefing: ",
        "tg_site": "🚀 Official Hub (0-Fee OTC · LP Pool · Anubis Chain): ",
        "tg_inv": "🌐 Official Community Invite: ",
        "tg_tags": "#AiLGNS #AnubisChain #LGNS #Helix #Web3 #DeFi #Crypto",
    },
    "ko": {
        "top_tag": "AiLGNS · Anubis 체인 · LGNS",
        "clip_badge": "하이라이트",
        "kicker": "스튜디오 심층 브리핑 · 한국어 더빙",
        "deck_label": "LIVE STUDIO DECK · 44-BAND FFT AUDIO",
        "takeaway_lbl": "핵심 포인트",
        "cta_sub": "1시간 풀버전 영상은 YouTube에서 확인",
        "yt_btn": "▶️ YouTube 풀버전 보기",
        "site_btn": "🚀 ailgns.dev 열기",
        "inv_btn": "🎁 공식 초대 가입",
        "tg_header": "🔥 [핵심 하이라이트] ",
        "tg_watch": "▶️ 1시간 풀버전 브리핑 보기: ",
        "tg_site": "🚀 공식 허브 (0% 수수료 OTC · LP 풀 · Anubis 체인): ",
        "tg_inv": "🌐 공식 커뮤니티 초대 링크: ",
        "tg_tags": "#AiLGNS #Anubis체인 #LGNS #Helix #웹3 #디파이",
    },
    "hi": {
        "top_tag": "AiLGNS · Anubis चेन · LGNS",
        "clip_badge": "हाइलाइट",
        "kicker": "स्टूडियो डीप ब्रीफिंग · हिन्दी डब",
        "deck_label": "LIVE STUDIO DECK · 44-BAND FFT AUDIO",
        "takeaway_lbl": "मुख्य निष्कर्ष",
        "cta_sub": "पूरा 1 घंटे का संस्करण YouTube पर देखें",
        "yt_btn": "▶️ YouTube पर पूरा वीडियो देखें",
        "site_btn": "🚀 ailgns.dev खोलें",
        "inv_btn": "🎁 कम्युनिटी आमंत्रण",
        "tg_header": "🔥 [मुख्य हाइलाइट] ",
        "tg_watch": "▶️ पूरा 1 घंटे का वीडियो देखें: ",
        "tg_site": "🚀 आधिकारिक हब (0% फीस OTC · LP पूल · Anubis चेन): ",
        "tg_inv": "🌐 आधिकारिक कम्युनिटी आमंत्रण लिंक: ",
        "tg_tags": "#AiLGNS #AnubisChain #LGNS #Helix #Web3India #CryptoHindi",
    },
}


def default_log(msg: str) -> None:
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def strip_dates_from_title(raw: str) -> str:
    """剥离任何残留日期与流水账词汇，保证常青爆款标题"""
    t = " ".join(str(raw or "").strip().split())
    t = re.sub(r"\b20\d{2}[.\-/年]\d{1,2}[.\-/月]\d{1,2}日?\b", "", t)
    t = re.sub(r"\b\d{1,2}月\d{1,2}日?\s*(?:高能|共识)?(?:早会|午会|晚会)?", "", t)
    t = re.sub(r"\b\d{1,2}\.\d{1,2}\s*(?:高能|共识)?(?:早会|午会|晚会)?", "", t)
    t = re.sub(r"\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?:,?\s*20\d{2})?\b", "", t, flags=re.IGNORECASE)
    t = re.sub(r"\b\d{1,2}월\s*\d{1,2}일\b", "", t)
    t = re.sub(r"\b\d{1,2}\s+(?:दिसंबर|जनवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर)\b", "", t)
    t = re.sub(r"\s{2,}", " ", t).strip("｜|·-—:： ")
    return t


def ensure_social_seo_title(raw_title: str, lang: str) -> str:
    t = strip_dates_from_title(raw_title)
    low = t.lower()
    has_all = ("ailgns" in low) and ("anubis" in low) and bool(re.search(r"(?<![a-z])lgns(?![a-z])", low))
    if has_all and (lang != "zh" or "公链" in t):
        return t
    pref = {
        "zh": "AiLGNS · Anubis公链 · LGNS｜",
        "en": "AiLGNS · Anubis Chain · LGNS | ",
        "ko": "AiLGNS · Anubis 체인 · LGNS | ",
        "hi": "AiLGNS · Anubis चेन · LGNS | ",
    }.get(lang, "AiLGNS · Anubis Chain · LGNS | ")
    cleaned = re.sub(r"^(?:AiLGNS|Anubis|LGNS)[\s·\|\-｜/]*", "", t, flags=re.IGNORECASE).strip("｜|·- ")
    return pref + cleaned


def load_social_config() -> dict:
    """加载多平台密钥配置（仅从本机受保护文件与环境变量读取，绝不打印明文）"""
    cfg = {}
    want = (
        "ZERNIO_API_KEY",
        "ZERNIO_API_BASE",
        "R2_BUCKET",
        "R2_ENDPOINT",
        "R2_ACCESS_KEY_ID",
        "R2_SECRET_ACCESS_KEY",
        "R2_PUBLIC_BASE",
        "TG_BOT_TOKEN",
        "TG_REPORT_CHAT_ID",
        "TG_OPS_CHAT_ID",
    )
    for k in want:
        if os.environ.get(k):
            cfg[k] = os.environ[k].strip()

    env_files = [
        Path(os.path.expanduser("~/.ailgns-video-factory/social.env")),
        Path(os.path.expanduser("~/.ailgns-video-factory/.env")),
        Path(os.path.expanduser("~/.ailgns-longvideo.env")),
        Path("/opt/ailgns-video-factory/.env"),
    ]
    for p in env_files:
        if not p.exists():
            continue
        for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
            s = line.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            k, v = s.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k in want and v and not cfg.get(k):
                cfg[k] = v

    # 读取 telegram_channel.json（4 个官方语种频道 + 发布 bot_token）
    tg_candidates = [
        Path(os.path.expanduser("~/.ailgns-video-factory/credentials/telegram_channel.json")),
        Path(os.path.expanduser("~/.ailgns-growth-studio/credentials/telegram_channel.json")),
        Path("/opt/ailgns-video-factory/credentials/telegram_channel.json"),
    ]
    for tp in tg_candidates:
        if tp.exists():
            try:
                td = json.loads(tp.read_text(encoding="utf-8"))
                cfg["tg_channels"] = td.get("channels") or {}
                cfg["tg_extra_groups"] = td.get("extra_groups") or {}
                if td.get("bot_token"):
                    cfg["TG_PUB_BOT_TOKEN"] = str(td["bot_token"]).strip()
                    if not cfg.get("TG_BOT_TOKEN"):
                        cfg["TG_BOT_TOKEN"] = cfg["TG_PUB_BOT_TOKEN"]
                if td.get("report_chat_id") and not cfg.get("TG_REPORT_CHAT_ID"):
                    cfg["TG_REPORT_CHAT_ID"] = str(td["report_chat_id"]).strip()
                break
            except Exception:
                pass

    # 查找 X 凭据文件路径（支持两处位置，刷新时同步回写）
    x_candidates = [
        Path(os.path.expanduser("~/.ailgns-video-factory/credentials/x_credentials.json")),
        Path(os.path.expanduser("~/.ailgns-growth-studio/credentials/x_credentials.json")),
        Path("/opt/ailgns-video-factory/credentials/x_credentials.json"),
    ]
    cfg["x_cred_paths"] = [p for p in x_candidates if p.exists()]
    return cfg


def load_ledger() -> dict:
    if LEDGER_FILE.exists():
        try:
            d = json.loads(LEDGER_FILE.read_text(encoding="utf-8"))
            d.setdefault("sent", {})
            d.setdefault("r2_objects", {})
            return d
        except Exception:
            pass
    return {"sent": {}, "r2_objects": {}}


def save_ledger(ledger: dict) -> None:
    LEDGER_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = LEDGER_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(ledger, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(LEDGER_FILE)


def probe_duration(path: Path) -> float:
    ff = get_ffmpeg()
    p = subprocess.run([ff, "-hide_banner", "-i", str(path)], capture_output=True, text=True, timeout=25)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", p.stderr or "")
    if not m:
        return 0.0
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))


def parse_srt(srt_path: Path) -> list:
    if not srt_path.exists():
        return []
    raw = srt_path.read_text(encoding="utf-8", errors="ignore").replace("\r\n", "\n")
    cues = []
    for blk in re.split(r"\n\s*\n", raw.strip()):
        lines = [ln.strip() for ln in blk.split("\n") if ln.strip()]
        if len(lines) < 2:
            continue
        ts_idx = 1 if "-->" in lines[1] else (0 if "-->" in lines[0] else -1)
        if ts_idx < 0:
            continue
        m = re.match(
            r"(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)",
            lines[ts_idx],
        )
        if not m:
            continue
        g = [int(x) for x in m.groups()]
        st = g[0] * 3600 + g[1] * 60 + g[2] + g[3] / 1000.0
        ed = g[4] * 3600 + g[5] * 60 + g[6] + g[7] / 1000.0
        txt = " ".join(lines[ts_idx + 1 :]).strip()
        if txt and ed > st + 0.05:
            cues.append({"start": st, "end": ed, "text": txt})
    return cues


def load_episode_bundle(mid: str) -> dict:
    """从磁盘完整聚合某期四语长视频的 MP4、字幕、编导黑板与 YouTube 链接"""
    ep_dir = WORK_ROOT / mid
    out_dir = ep_dir / "output"
    if not ep_dir.exists() or not out_dir.exists():
        raise FileNotFoundError(f"未找到剧集目录或输出目录: {ep_dir}")

    manifest = {}
    mp = out_dir / "manifest.json"
    if mp.exists():
        try:
            manifest = json.loads(mp.read_text(encoding="utf-8"))
        except Exception:
            pass

    state_hist = {}
    if STATE_FILE.exists():
        try:
            st = json.loads(STATE_FILE.read_text(encoding="utf-8"))
            state_hist = (st.get("history") or {}).get(mid) or {}
        except Exception:
            pass

    # 加载中文编导与外语 pack / timings
    ed_files = sorted(ep_dir.glob("editorial_zh_*.json"))
    zh_plan = json.loads(ed_files[-1].read_text(encoding="utf-8")) if ed_files else {}

    langs_data = {}
    for lg in ALL_LANGS:
        mp4 = out_dir / f"ailgns_{mid}_{lg}_1080p.mp4"
        srt = out_dir / f"subs_{lg}.srt"
        if not mp4.exists() or mp4.stat().st_size < 1024 * 1024:
            continue

        # 读取 YouTube 上传记录
        yt_info = {}
        yt_cache = out_dir / f"yt_upload_{lg}.json"
        if yt_cache.exists():
            try:
                yt_info = json.loads(yt_cache.read_text(encoding="utf-8"))
            except Exception:
                pass
        if not yt_info.get("url"):
            m_out = (manifest.get("outputs") or {}).get(lg) or {}
            if (m_out.get("youtube") or {}).get("url"):
                yt_info = m_out["youtube"]
        if not yt_info.get("url"):
            hist_url = (state_hist.get("videos") or {}).get(lg)
            if hist_url:
                vid = hist_url.split("v=")[-1].split("&")[0] if "v=" in hist_url else ""
                yt_info = {"url": hist_url, "video_id": vid}

        if lg == "zh":
            pack = zh_plan
            timings = []
            # 从 transcript_zh_*.json 粗估 block_timings，若无则直接按总时长均匀估算
            tr_files = sorted(ep_dir.glob("transcript_zh_*.json"))
            if tr_files:
                segs = json.loads(tr_files[-1].read_text(encoding="utf-8"))
                # 兼容不同块数：用 slides 的 end_block 上限映射
                slides = zh_plan.get("slides") or []
                max_blk = max((int(s.get("end_block", 0)) for s in slides), default=0)
                total_d = segs[-1]["end"] if segs else probe_duration(mp4)
                if max_blk > 0:
                    step = total_d / (max_blk + 1)
                    timings = [{"idx": i, "start": i * step, "end": (i + 1) * step} for i in range(max_blk + 1)]
        else:
            pack_files = sorted(ep_dir.glob(f"pack_{lg}_*.json"))
            time_files = sorted(ep_dir.glob(f"timings_{lg}_*.json"))
            pack = json.loads(pack_files[-1].read_text(encoding="utf-8")) if pack_files else zh_plan
            timings = json.loads(time_files[-1].read_text(encoding="utf-8")) if time_files else []

        m_out = (manifest.get("outputs") or {}).get(lg) or {}
        raw_title = yt_info.get("title") or m_out.get("yt_title") or pack.get("yt_title") or manifest.get("meeting_title") or mid
        seo_title = ensure_social_seo_title(raw_title, lg)

        langs_data[lg] = {
            "lang": lg,
            "mp4": mp4,
            "srt": srt,
            "thumb_png": out_dir / f"thumb_{lg}.png",
            "pack": pack,
            "timings": timings,
            "youtube": yt_info,
            "seo_title": seo_title,
            "duration_sec": float(m_out.get("duration_sec") or probe_duration(mp4)),
        }

    return {
        "meeting_id": mid,
        "meeting_title": manifest.get("meeting_title") or state_hist.get("title") or mid,
        "ep_dir": ep_dir,
        "out_dir": out_dir,
        "langs": langs_data,
    }


def choose_best_slide_idx(bundle: dict) -> int:
    """
    基于中文总编导黑板统一选出全期最硬核、画面最饱满的黄金 slide_idx，
    确保中/英/韩/印四语同步截取同一段高价值干货（避开暖场、交麦、空白卡片）。
    """
    zh_info = bundle["langs"].get("zh") or next(iter(bundle["langs"].values()))
    slides = (zh_info.get("pack") or {}).get("slides") or []
    if not slides:
        return 0

    hot_kw = (
        "anubis", "ailgns", "lgns", "2亿", "3亿", "两亿", "三亿", "$200m", "$300m",
        "双螺旋", "通缩", "销毁", "底池", "lp", "helix", "现金流", "复利", "质押", "隐私", "抗量子",
    )
    bad_kw = ("麦克风", "麦", "声音", "交麦", "介绍", "出身", "大学", "专业", "第一棒", "掌声", "欢迎", "早上好", "晚上好")

    best_idx = 0
    best_score = -999
    # 扫描第 1..14 张黑板（避开第 0 张纯暖场）
    lo = 1 if len(slides) > 2 else 0
    hi = min(len(slides), 15)
    for i in range(lo, hi):
        sl = slides[i]
        kind = sl.get("kind", "insight")
        pts = sl.get("points") or []
        kpis = sl.get("kpis") or []
        filled = (len(pts) >= 2) if kind == "insight" else (len(kpis) >= 2)
        blob = " ".join([
            str(sl.get("headline") or ""),
            str(sl.get("sublead") or ""),
            str(sl.get("takeaway") or ""),
            " ".join(str(p.get("title") or "") for p in pts if isinstance(p, dict)),
        ]).lower()
        sc = 0
        if not filled:
            sc -= 100
        sc += sum(3 for kw in hot_kw if kw in blob)
        sc -= sum(12 for kw in bad_kw if kw in blob)
        if 1 <= i <= 5:
            sc += 4  # 靠前核心主论点段音画最稳且钩子最强
        if sc > best_score:
            best_score = sc
            best_idx = i
    return best_idx


def _clean_foreign_cjk(text: str, lang: str, fallback: str = "") -> str:
    s = str(text or "").strip()
    if lang == "zh" or not s:
        return s
    if re.search(r"[\u4e00-\u9fff]", s):
        fb = str(fallback or "").strip()
        if fb and not re.search(r"[\u4e00-\u9fff]", fb):
            return fb
        return re.sub(r"[\u4e00-\u9fff]+", "", s).strip()
    return s


def pick_highlight_window(lang_info: dict, target_sec: float = 70.0, max_sec: float = 78.0, preferred_slide_idx: int | None = None) -> dict:
    """
    智能挑选最高能的 62–78s 连续高光片段：
    - 四语对齐同一黄金高能黑板（避开暖场、主持人交麦与 3 秒章节过场）
    - 严格按真实 SRT 完整句读起止，不截断半句话
    """
    total_dur = max(30.0, float(lang_info.get("duration_sec") or 0.0))
    cues = parse_srt(lang_info["srt"])
    pack = lang_info.get("pack") or {}
    slides = pack.get("slides") or []
    timings = lang_info.get("timings") or []
    thumb = pack.get("thumb") or {}
    lang = lang_info["lang"]

    chosen_slide = None
    if slides and preferred_slide_idx is not None and 0 <= preferred_slide_idx < len(slides):
        chosen_slide = slides[preferred_slide_idx]
    elif slides:
        chosen_slide = slides[min(1, len(slides) - 1)]

    # 估算起始时间（跳过 5 秒避开章节过场卡，保证中窗全程展示动态黑板 + 44 柱实时跳动声波）
    anchor_t = 45.0
    if chosen_slide and timings:
        sb = int(chosen_slide.get("start_block", 1))
        sb = max(0, min(len(timings) - 1, sb))
        anchor_t = max(25.0, float(timings[sb].get("start", 45.0)) + 5.0)
    elif total_dur > 180:
        anchor_t = 60.0
    else:
        anchor_t = max(5.0, total_dur * 0.15)

    anchor_t = min(anchor_t, max(5.0, total_dur - max_sec - 5.0))

    # 在 SRT 中对齐到完整句子起点与终点
    clip_cues = []
    if cues:
        start_idx = 0
        for i, c in enumerate(cues):
            if c["start"] >= anchor_t:
                start_idx = i
                break
        clip_start = max(0.0, cues[start_idx]["start"] - 0.15)
        clip_end = min(total_dur - 0.5, clip_start + target_sec)
        for j in range(start_idx, len(cues)):
            c = cues[j]
            span = c["end"] - clip_start
            if span > max_sec:
                if clip_cues:
                    break
                clip_cues.append({"start": 0.0, "end": max_sec - 0.3, "text": c["text"]})
                clip_end = min(total_dur - 0.5, clip_start + max_sec)
                break
            clip_cues.append({
                "start": max(0.0, round(c["start"] - clip_start, 3)),
                "end": max(0.2, round(c["end"] - clip_start, 3)),
                "text": c["text"],
            })
            clip_end = min(total_dur - 0.5, c["end"] + 0.35)
            if span >= target_sec - 4.0:
                break
        dur = max(20.0, min(max_sec, clip_end - clip_start))
    else:
        clip_start = anchor_t
        dur = min(target_sec, max(20.0, total_dur - clip_start - 1.0))

    # 提炼顶部双行爆款大字与核心结论（强制无日期 + 外语零残留汉字）
    sl_head = _clean_foreign_cjk(strip_dates_from_title((chosen_slide or {}).get("headline") or ""), lang)
    sl_sub = _clean_foreign_cjk(strip_dates_from_title((chosen_slide or {}).get("sublead") or ""), lang, fallback=sl_head)
    sl_take = _clean_foreign_cjk(strip_dates_from_title((chosen_slide or {}).get("takeaway") or ""), lang, fallback=sl_sub)
    line1 = _clean_foreign_cjk(strip_dates_from_title(thumb.get("line1") or ""), lang)
    line2 = _clean_foreign_cjk(strip_dates_from_title(thumb.get("line2") or ""), lang)
    if not line1:
        line1 = sl_head[:18] if lang == "zh" else sl_head[:34]
    if not line2:
        line2 = sl_take[:20] if lang == "zh" else sl_take[:38]
    if not sl_take:
        sl_take = sl_sub or lang_info["seo_title"]

    return {
        "start_sec": round(clip_start, 3),
        "duration_sec": round(dur, 3),
        "cues": clip_cues,
        "line1": line1,
        "line2": line2,
        "sublead": sl_sub or sl_head,
        "takeaway": sl_take,
        "highlight": (chosen_slide or {}).get("highlight") or "",
    }


def _build_vertical_shell_html(lang: str, clip_plan: dict, dur_sec: float, assets: dict) -> str:
    """渲染 1080×1920 暗夜黑曜石紫金广播级竖屏底板（中窗留出 1020×460 给 16:9 演播室实况成片）"""
    ui = SOCIAL_UI[lang]
    font_stack = HTML_FONT_STACKS[lang]
    l1 = _esc(clip_plan["line1"])
    l2 = _esc(clip_plan["line2"])
    sub = _esc(clip_plan["sublead"])
    take = _esc(clip_plan["takeaway"])
    dur_lbl = fmt_hms(dur_sec)

    # 动态调字号避免 4 种文字换行挤出顶部区
    def _sz(txt: str, base_zh: int, base_lat: int) -> int:
        n = len(txt)
        if lang == "zh":
            return base_zh if n <= 10 else (base_zh - 8 if n <= 14 else base_zh - 14)
        if lang == "ko":
            return base_zh - 4 if n <= 14 else (base_zh - 12 if n <= 22 else base_zh - 18)
        if lang == "hi":
            return base_lat - 4 if n <= 24 else (base_lat - 10 if n <= 36 else base_lat - 15)
        return base_lat if n <= 20 else (base_lat - 8 if n <= 30 else base_lat - 14)

    sz1 = _sz(clip_plan["line1"], 68, 56)
    sz2 = _sz(clip_plan["line2"], 66, 54)
    logo_html = f'<img src="{assets["ailgns_mark"]}" />' if assets.get("ailgns_mark") else ""
    anubis_html = f'<img src="{assets["anubis_eye"]}" />' if assets.get("anubis_eye") else ""

    return f"""<!DOCTYPE html>
<html lang="{lang}"><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{
  width: 1080px; height: 1920px; overflow: hidden;
  background: #06080f; color: #f8fafc;
  font-family: {font_stack};
  -webkit-font-smoothing: antialiased;
}}
.stage {{
  position: relative; width: 1080px; height: 1920px;
  background:
    radial-gradient(760px 560px at 18% 12%, rgba(139, 92, 246, 0.24), transparent 62%),
    radial-gradient(680px 500px at 86% 20%, rgba(232, 197, 116, 0.16), transparent 60%),
    radial-gradient(760px 620px at 50% 82%, rgba(99, 102, 241, 0.16), transparent 66%),
    linear-gradient(168deg, #06080f 0%, #0b0f1f 48%, #070914 100%);
}}
.grid-bg {{
  position: absolute; inset: 0;
  background-image:
    linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px);
  background-size: 64px 64px;
  mask-image: radial-gradient(ellipse 90% 82% at 50% 42%, black 35%, transparent 100%);
}}
.topbar {{
  position: absolute; top: 56px; left: 42px; right: 42px; height: 64px;
  display: flex; align-items: center; justify-content: space-between;
}}
.brand-chip {{
  display: inline-flex; align-items: center; gap: 12px;
  padding: 10px 20px; border-radius: 999px;
  background: rgba(15, 20, 38, 0.85);
  border: 1px solid rgba(232, 197, 116, 0.34);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.35);
}}
.brand-chip img {{ width: 28px; height: 28px; border-radius: 50%; object-fit: contain; }}
.brand-chip .btxt {{ font-size: 21px; font-weight: 800; color: #f8fafc; letter-spacing: 0.02em; }}
.clip-pill {{
  display: inline-flex; align-items: center; gap: 10px;
  padding: 10px 20px; border-radius: 999px;
  background: linear-gradient(135deg, rgba(139,92,246,0.34), rgba(232,197,116,0.22));
  border: 1px solid rgba(196, 181, 253, 0.45);
  font-size: 20px; font-weight: 800; color: #fef3c7;
}}
.dot {{ width: 10px; height: 10px; border-radius: 50%; background: #86db02; box-shadow: 0 0 12px #86db02; }}
.hero {{
  position: absolute; top: 146px; left: 44px; right: 44px; height: 312px;
  display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center;
  gap: 14px;
}}
.kicker {{
  display: inline-flex; align-items: center; gap: 8px;
  padding: 6px 18px; border-radius: 999px;
  background: rgba(232, 197, 116, 0.12); border: 1px solid rgba(232, 197, 116, 0.30);
  color: #f3d896; font-size: 20px; font-weight: 700; letter-spacing: 0.06em;
}}
.h-line1 {{
  font-size: {sz1}px; font-weight: 900; line-height: 1.15; color: #ffffff;
  text-shadow: 0 6px 26px rgba(0, 0, 0, 0.55);
  max-width: 980px;
}}
.h-line2 {{
  font-size: {sz2}px; font-weight: 900; line-height: 1.16;
  background: linear-gradient(92deg, #fef08a 0%, #e8c574 48%, #c4b5fd 100%);
  -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  filter: drop-shadow(0 6px 22px rgba(232, 197, 116, 0.25));
  max-width: 980px;
}}
.sublead {{
  font-size: 24px; font-weight: 600; line-height: 1.38; color: rgba(226, 232, 240, 0.80);
  max-width: 940px;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}}
.win-shell {{
  position: absolute; left: {WIN_X - 6}px; top: {WIN_Y - 6}px;
  width: {WIN_W + 12}px; height: {WIN_H + 12}px;
  border-radius: 26px;
  background: linear-gradient(135deg, rgba(167,139,250,0.58), rgba(232,197,116,0.48), rgba(134,219,2,0.34));
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65), 0 0 42px rgba(139, 92, 246, 0.24);
}}
.win-inner {{
  position: absolute; inset: 4px; border-radius: 22px; background: #05070e;
}}
.deck-cap {{
  position: absolute; left: 46px; top: 966px; right: 46px;
  display: flex; align-items: center; justify-content: space-between;
  font-size: 18px; font-weight: 700; color: rgba(203, 213, 225, 0.72); letter-spacing: 0.06em;
}}
.deck-cap .l {{ display: inline-flex; align-items: center; gap: 9px; }}
.sub-stage {{
  position: absolute; left: 42px; top: 1006px; width: 996px; height: 310px;
  border-radius: 28px;
  background: linear-gradient(180deg, rgba(15, 23, 42, 0.72) 0%, rgba(9, 13, 26, 0.84) 100%);
  border: 1px solid rgba(167, 139, 250, 0.26);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 18px 40px rgba(0,0,0,0.42);
}}
.takeaway-card {{
  position: absolute; left: 42px; top: 1344px; width: 996px; height: 162px;
  border-radius: 24px; padding: 22px 62px 22px 34px;
  background: linear-gradient(135deg, rgba(139,92,246,0.15) 0%, rgba(232,197,116,0.10) 100%);
  border: 1px solid rgba(232, 197, 116, 0.28);
  display: flex; flex-direction: column; justify-content: center; gap: 10px;
  overflow: hidden;
}}
.takeaway-card::before {{
  content: ""; position: absolute; left: 0; top: 20px; bottom: 20px; width: 6px;
  border-radius: 0 6px 6px 0;
  background: linear-gradient(180deg, #e8c574, #8b5cf6);
}}
.tk-lbl {{
  font-size: 20px; font-weight: 800; color: #f3d896; letter-spacing: 0.06em; text-transform: uppercase;
}}
.tk-body {{
  font-size: 29px; font-weight: 800; line-height: 1.32; color: #ffffff;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}}
.cta-bar {{
  position: absolute; left: 42px; top: 1532px; width: 996px; height: 118px;
  border-radius: 24px; padding: 0 28px;
  background: linear-gradient(135deg, rgba(6,8,5,0.92) 0%, rgba(17,22,40,0.94) 100%);
  border: 1px solid rgba(134, 219, 2, 0.44);
  display: flex; align-items: center; justify-content: space-between;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.5);
}}
.cta-left {{ display: flex; align-items: center; gap: 16px; }}
.anubis-ring {{
  width: 56px; height: 56px; border-radius: 50%;
  background: #060805; border: 2px solid #86db02;
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 0 20px rgba(134, 219, 2, 0.35);
}}
.anubis-ring img {{ width: 44px; height: 44px; border-radius: 50%; }}
.cta-domain {{ font-size: 34px; font-weight: 900; color: #e2f9be; letter-spacing: 0.02em; }}
.cta-sub {{ font-size: 20px; font-weight: 700; color: rgba(226, 232, 240, 0.80); margin-top: 2px; }}
.cta-pill {{
  padding: 14px 24px; border-radius: 999px;
  background: linear-gradient(135deg, #7c3aed 0%, #d97706 100%);
  color: #ffffff; font-size: 22px; font-weight: 900; letter-spacing: 0.03em;
  box-shadow: 0 8px 24px rgba(124, 58, 237, 0.45);
}}
</style></head>
<body>
<div class="stage">
  <div class="grid-bg"></div>
  <div class="topbar">
    <div class="brand-chip">{logo_html}<span class="btxt">{_esc(ui["top_tag"])}</span></div>
    <div class="clip-pill"><span class="dot"></span><span>{_esc(ui["clip_badge"])} · {dur_lbl}</span></div>
  </div>
  <div class="hero">
    <div class="kicker">⚡ {_esc(ui["kicker"])}</div>
    <div class="h-line1">{l1}</div>
    <div class="h-line2">{l2}</div>
    <div class="sublead">{sub}</div>
  </div>
  <div class="win-shell"><div class="win-inner"></div></div>
  <div class="deck-cap">
    <div class="l"><span class="dot"></span><span>{_esc(ui["deck_label"])}</span></div>
    <div>ailgns.dev</div>
  </div>
  <div class="sub-stage"></div>
  <div class="takeaway-card">
    <div class="tk-lbl">💎 {_esc(ui["takeaway_lbl"])}</div>
    <div class="tk-body">{take}</div>
  </div>
  <div class="cta-bar">
    <div class="cta-left">
      <div class="anubis-ring">{anubis_html}</div>
      <div>
        <div class="cta-domain">ailgns.dev</div>
        <div class="cta-sub">{_esc(ui["cta_sub"])}</div>
      </div>
    </div>
    <div class="cta-pill">Anubis · LGNS</div>
  </div>
</div>
</body></html>"""


def _chromium_launch_kw() -> dict:
    kw = {"headless": True}
    if platform.system().lower() == "darwin":
        kw["channel"] = "chrome"
    else:
        kw["args"] = ["--no-sandbox", "--disable-dev-shm-usage"]
    return kw


def _render_vertical_sub_track(cues: list, lang: str, dur_sec: float, sub_dir: Path, browser=None) -> Path:
    """用 Chromium HarfBuzz 将 65–78s 短片字幕渲染为超大清晰透明 PNG（中/英/韩/印 100% 零乱码、零截断）"""
    sub_dir.mkdir(parents=True, exist_ok=True)
    font_stack = HTML_FONT_STACKS[lang]
    font_sz = {"zh": 46, "en": 40, "ko": 42, "hi": 40}.get(lang, 42)
    box_w, box_h = 996, 310

    blank_png = sub_dir / "blank.png"
    tpl_html = f"""<!DOCTYPE html><html lang="{lang}"><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{
  width: {box_w}px; height: {box_h}px; background: transparent; overflow: hidden;
  font-family: {font_stack}; -webkit-font-smoothing: antialiased;
}}
.wrap {{
  width: {box_w}px; height: {box_h}px; padding: 26px 68px;
  display: flex; align-items: center; justify-content: center; text-align: center;
}}
.txt {{
  font-size: {font_sz}px; font-weight: 800; line-height: 1.38; color: #ffffff;
  text-shadow: 0 3px 16px rgba(0, 0, 0, 0.85), 0 0 2px rgba(0, 0, 0, 0.95);
  word-break: break-word; overflow-wrap: anywhere;
}}
.txt .hl {{ color: #f3d896; }}
</style></head><body><div class="wrap"><div class="txt" id="t"></div></div></body></html>"""

    hl_terms = ("AiLGNS", "Anubis", "LGNS", "gLGNS", "Helix", "ailgns.dev", "2亿", "3亿", "$200M", "$300M")
    entries = []

    def _run_with(br):
        page = br.new_page(viewport={"width": box_w, "height": box_h}, device_scale_factor=1)
        try:
            page.set_content(tpl_html, wait_until="load")
            page.screenshot(path=str(blank_png), omit_background=True)

            clean_cues = []
            for c in cues:
                st = max(0.0, float(c["start"]))
                ed = min(dur_sec, float(c["end"]))
                txt = " ".join(str(c.get("text") or "").split())
                if txt and ed > st + 0.12:
                    clean_cues.append((st, ed, txt))

            cursor = 0.0
            for idx, (st, ed, txt) in enumerate(clean_cues):
                if st > cursor + 0.03:
                    entries.append((blank_png, st - cursor))
                    cursor = st
                st_eff = max(st, cursor)
                if ed <= st_eff + 0.05:
                    continue
                png_p = sub_dir / f"s_{idx:03d}.png"
                sz_now = font_sz
                if lang == "zh" and len(txt) > 34:
                    sz_now = 40
                elif lang != "zh" and len(txt) > 85:
                    sz_now = 34
                elif lang != "zh" and len(txt) > 62:
                    sz_now = 37
                safe_html = _esc(txt)
                for kw in hl_terms:
                    if kw in safe_html:
                        safe_html = safe_html.replace(kw, f'<span class="hl">{kw}</span>', 1)
                        break
                page.evaluate(
                    "([h, px]) => { const el = document.getElementById('t'); el.style.fontSize = px + 'px'; el.innerHTML = h; }",
                    [safe_html, sz_now],
                )
                page.screenshot(path=str(png_p), omit_background=True)
                entries.append((png_p, ed - st_eff))
                cursor = ed

            if cursor < dur_sec:
                entries.append((blank_png, max(0.05, dur_sec - cursor)))
        finally:
            page.close()

    if browser is not None:
        _run_with(browser)
    else:
        with sync_playwright() as pw:
            br = pw.chromium.launch(**_chromium_launch_kw())
            try:
                _run_with(br)
            finally:
                br.close()

    if not entries:
        entries.append((blank_png, dur_sec))

    ffconcat = sub_dir / "subs.ffconcat"
    lines = ["ffconcat version 1.0\n"]
    for p, d in entries:
        esc = str(p.resolve()).replace("'", "'\\''")
        lines.append(f"file '{esc}'\n")
        lines.append(f"duration {max(0.04, d):.3f}\n")
    last_esc = str(entries[-1][0].resolve()).replace("'", "'\\''")
    lines.append(f"file '{last_esc}'\n")
    ffconcat.write_text("".join(lines), encoding="utf-8")
    return ffconcat


def render_vertical_highlight_clip(
    bundle: dict,
    lang: str,
    force: bool = False,
    preferred_slide_idx: int | None = None,
    log_fn=default_log,
) -> dict:
    """渲染 1080×1920（9:16）广播级高光短视频（零额外 TTS 成本，~12s 出片）"""
    if lang not in bundle["langs"]:
        raise RuntimeError(f"剧集 {bundle['meeting_id']} 缺少 {lang} 成片")
    lang_info = bundle["langs"][lang]
    mid = bundle["meeting_id"]
    clip_dir = bundle["ep_dir"] / "social_clips"
    clip_dir.mkdir(parents=True, exist_ok=True)
    out_mp4 = clip_dir / f"ailgns_{mid}_{lang}_9x16.mp4"
    meta_json = clip_dir / f"ailgns_{mid}_{lang}_9x16.json"

    if not force and out_mp4.exists() and meta_json.exists() and out_mp4.stat().st_size > 300_000:
        d = probe_duration(out_mp4)
        if 20.0 <= d <= 88.0:
            meta = json.loads(meta_json.read_text(encoding="utf-8"))
            log_fn(f"  ♻️ [{mid}:{lang}] 复用已渲染 9:16 高光竖屏切片: {out_mp4.name} ({d:.1f}s / {out_mp4.stat().st_size / 1048576:.1f} MB)")
            return meta

    t0 = time.time()
    clip_plan = pick_highlight_window(lang_info, preferred_slide_idx=preferred_slide_idx)
    start_sec = clip_plan["start_sec"]
    dur_sec = clip_plan["duration_sec"]
    log_fn(f"  ✂️ [{mid}:{lang}] 剪辑 9:16 高光竖屏切片（起始 {fmt_hms(start_sec)} · 时长 {dur_sec:.1f}s · 字幕 {len(clip_plan['cues'])} 条）...")

    assets = _load_asset_uris()
    shell_png = clip_dir / f"shell_{lang}.png"
    shell_html = _build_vertical_shell_html(lang, clip_plan, dur_sec, assets)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(**_chromium_launch_kw())
        try:
            page = browser.new_page(viewport={"width": CLIP_W, "height": CLIP_H}, device_scale_factor=1)
            page.set_content(shell_html, wait_until="load")
            page.screenshot(path=str(shell_png))
            page.close()
            sub_concat = _render_vertical_sub_track(clip_plan["cues"], lang, dur_sec, clip_dir / f"subs_{lang}", browser=browser)
        finally:
            browser.close()

    ff = get_ffmpeg()
    fade_out_st = max(1.0, dur_sec - 0.65)
    filter_complex = (
        f"[1:v]crop={SRC_CROP_W}:{SRC_CROP_H}:0:0,scale={WIN_W}:{WIN_H}:flags=lanczos,fps={CLIP_FPS},format=rgba[win];"
        f"[0:v][win]overlay=x={WIN_X}:y={WIN_Y}:shortest=1[v1];"
        f"[2:v]fps={CLIP_FPS},format=rgba[subv];"
        f"[v1][subv]overlay=x=42:y=1006:shortest=1,format=yuv420p[vout];"
        f"[1:a]afade=t=in:st=0:d=0.25,afade=t=out:st={fade_out_st:.2f}:d=0.60[aout]"
    )

    tmp_mp4 = out_mp4.with_suffix(".tmp.mp4")
    for crf in (22, 26):
        cmd = [
            ff, "-y", "-hide_banner", "-loglevel", "error",
            "-loop", "1", "-framerate", str(CLIP_FPS), "-t", f"{dur_sec:.3f}", "-i", str(shell_png),
            "-ss", f"{start_sec:.3f}", "-t", f"{dur_sec:.3f}", "-i", str(lang_info["mp4"]),
            "-f", "concat", "-safe", "0", "-i", str(sub_concat),
            "-filter_complex", filter_complex,
            "-map", "[vout]", "-map", "[aout]",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf),
            "-profile:v", "high", "-level", "4.1", "-pix_fmt", "yuv420p",
            "-r", str(CLIP_FPS), "-g", str(CLIP_FPS * 2),
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
            "-movflags", "+faststart", "-shortest",
            str(tmp_mp4),
        ]
        subprocess.run(cmd, check=True)
        if tmp_mp4.stat().st_size <= TG_MAX_BYTES:
            break
        log_fn(f"  ⚠️ [{mid}:{lang}] 体积 {tmp_mp4.stat().st_size / 1048576:.1f} MB > 45MB，自动二压 CRF {crf + 4}...")

    tmp_mp4.replace(out_mp4)
    real_dur = probe_duration(out_mp4)
    sz_mb = round(out_mp4.stat().st_size / 1048576.0, 2)
    meta = {
        "meeting_id": mid,
        "lang": lang,
        "mp4": str(out_mp4),
        "duration_sec": round(real_dur, 2),
        "size_mb": sz_mb,
        "start_sec": start_sec,
        "line1": clip_plan["line1"],
        "line2": clip_plan["line2"],
        "takeaway": clip_plan["takeaway"],
        "rendered_at": datetime.datetime.now().isoformat(),
    }
    meta_json.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    log_fn(f"  ✅ [{mid}:{lang}] 9:16 竖屏高光切片就绪: {out_mp4.name} ({real_dur:.1f}s · {sz_mb:.2f} MB · 耗时 {time.time() - t0:.1f}s)")
    return meta


# =============================================================================
# Cloudflare R2（纯标准库 AWS SigV4 上传 & 删除，零 boto3 依赖）
# =============================================================================
def _sigv4_headers(method: str, endpoint: str, bucket: str, key: str, ak: str, sk: str, payload_hash: str, content_type: str = "") -> tuple:
    parsed = urllib.parse.urlsplit(endpoint.rstrip("/"))
    host = parsed.netloc
    canonical_uri = f"/{bucket}/{urllib.parse.quote(key.lstrip('/'), safe='/')}"
    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    region = "auto"
    service = "s3"

    hdrs = {
        "host": host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    if content_type:
        hdrs["content-type"] = content_type
    sorted_k = sorted(hdrs.keys())
    canonical_headers = "".join(f"{k}:{hdrs[k]}\n" for k in sorted_k)
    signed_headers = ";".join(sorted_k)
    canonical_request = f"{method}\n{canonical_uri}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}"
    cred_scope = f"{date_stamp}/{region}/{service}/aws4_request"
    string_to_sign = f"AWS4-HMAC-SHA256\n{amz_date}\n{cred_scope}\n{hashlib.sha256(canonical_request.encode('utf-8')).hexdigest()}"

    def _sign(k_bytes: bytes, msg: str) -> bytes:
        return hmac.new(k_bytes, msg.encode("utf-8"), hashlib.sha256).digest()

    k_date = _sign(("AWS4" + sk).encode("utf-8"), date_stamp)
    k_region = _sign(k_date, region)
    k_service = _sign(k_region, service)
    k_signing = _sign(k_service, "aws4_request")
    sig = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    out_headers = {
        "x-amz-date": amz_date,
        "x-amz-content-sha256": payload_hash,
        "Authorization": f"AWS4-HMAC-SHA256 Credential={ak}/{cred_scope}, SignedHeaders={signed_headers}, Signature={sig}",
    }
    if content_type:
        out_headers["Content-Type"] = content_type
    return f"{parsed.scheme}://{host}{canonical_uri}", out_headers


def upload_clip_to_r2(local_path: Path, object_key: str, cfg: dict, log_fn=default_log) -> str:
    bucket = cfg.get("R2_BUCKET", "")
    endpoint = cfg.get("R2_ENDPOINT", "")
    ak = cfg.get("R2_ACCESS_KEY_ID", "")
    sk = cfg.get("R2_SECRET_ACCESS_KEY", "")
    pub_base = cfg.get("R2_PUBLIC_BASE", "").rstrip("/")
    if not all((bucket, endpoint, ak, sk, pub_base)):
        raise RuntimeError("缺少 R2 配置（R2_BUCKET/R2_ENDPOINT/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY/R2_PUBLIC_BASE）")

    raw = local_path.read_bytes()
    payload_hash = hashlib.sha256(raw).hexdigest()
    url, headers = _sigv4_headers("PUT", endpoint, bucket, object_key, ak, sk, payload_hash, content_type="video/mp4")
    r = requests.put(url, data=raw, headers=headers, timeout=180)
    if r.status_code not in (200, 201):
        raise RuntimeError(f"R2 上传失败 HTTP {r.status_code}: {r.text[:260]}")
    pub_url = f"{pub_base}/{object_key.lstrip('/')}"
    # 校验公共链接可读（供 Zernio 拉取）
    hr = requests.head(pub_url, timeout=20, allow_redirects=True)
    if hr.status_code != 200:
        raise RuntimeError(f"R2 公共直链核验异常 HTTP {hr.status_code}: {pub_url}")
    log_fn(f"  ☁️ 已上传 R2 公共直链: {pub_url} ({len(raw) / 1048576:.2f} MB)")
    return pub_url


def delete_r2_object(object_key: str, cfg: dict) -> bool:
    bucket = cfg.get("R2_BUCKET", "")
    endpoint = cfg.get("R2_ENDPOINT", "")
    ak = cfg.get("R2_ACCESS_KEY_ID", "")
    sk = cfg.get("R2_SECRET_ACCESS_KEY", "")
    if not all((bucket, endpoint, ak, sk)):
        return False
    empty_hash = hashlib.sha256(b"").hexdigest()
    url, headers = _sigv4_headers("DELETE", endpoint, bucket, object_key, ak, sk, empty_hash)
    r = requests.delete(url, headers=headers, timeout=30)
    return r.status_code in (200, 204, 404)


def cleanup_expired_r2_clips(retain_days: float = 3.0, log_fn=default_log) -> int:
    """三天一删：自动清理 R2 上超过 retain_days 天的临时竖屏切片，防止 R2 堆积"""
    cfg = load_social_config()
    ledger = load_ledger()
    objs = ledger.get("r2_objects") or {}
    if not objs:
        return 0
    cutoff = time.time() - float(retain_days) * 86400.0
    removed = 0
    for key in list(objs.keys()):
        ts = float((objs.get(key) or {}).get("uploaded_ts") or 0)
        if ts > 0 and ts < cutoff:
            try:
                if delete_r2_object(key, cfg):
                    objs.pop(key, None)
                    removed += 1
            except Exception as e:
                log_fn(f"  ⚠️ R2 清理跳过 {key}: {e}")
    if removed:
        ledger["r2_objects"] = objs
        save_ledger(ledger)
        log_fn(f"  🧹 [R2 三天清理] 已清除 {removed} 个超 {retain_days:g} 天云端短视频临时对象")
    return removed


# =============================================================================
# 多平台文案构建（严格遵循：零日期、高点击、AiLGNS + Anubis + LGNS、ailgns.dev + 邀请链接）
# =============================================================================
def build_telegram_caption(lang: str, lang_info: dict, clip_meta: dict) -> str:
    ui = SOCIAL_UI[lang]
    yt_url = (lang_info.get("youtube") or {}).get("url") or ""
    title = lang_info["seo_title"]
    take = clip_meta.get("takeaway") or ""
    site = f"{SITE_URL}/?from=tg_ch_{lang}"
    lines = [
        f"{ui['tg_header']}{title}",
        "",
        f"💎 {take}" if take else "",
        "",
        f"{ui['tg_watch']}{yt_url}" if yt_url else "",
        f"{ui['tg_site']}{site}",
        f"{ui['tg_inv']}{INVITE_URL}",
        "",
        ui["tg_tags"],
    ]
    text = "\n".join(x for x in lines if x is not None)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text[:1000]


def build_short_platform_caption(platform: str, lang_info: dict, clip_meta: dict) -> str:
    """TikTok / Instagram Reels 高转化英文文案（<=2100 字符，带完整关键词 + 官网 + 邀请链接 + YouTube 完整版）"""
    yt_url = (lang_info.get("youtube") or {}).get("url") or ""
    title = lang_info["seo_title"]
    take = clip_meta.get("takeaway") or ""
    tag_src = "tiktok_lv" if platform == "tiktok" else "ig_lv"
    lines = [
        f"🔥 {title}",
        "",
        f"💡 {take}" if take else "",
        "",
        f"▶️ Full 1-Hour Studio Briefing on YouTube: {yt_url}" if yt_url else "",
        f"🚀 Official Hub (0-Fee OTC · LP Pool · Anubis Chain): {SITE_URL}/?from={tag_src}",
        f"🌐 Official Community Invite: {INVITE_URL}",
        "✈️ Telegram Global: https://t.me/AiLGNSGlobal",
        "",
        "#AiLGNS #AnubisChain #LGNS #Helix #Web3 #DeFi #Crypto #CryptoNews",
    ]
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(x for x in lines if x is not None)).strip()
    return text[:2050]


def _x_weighted_len(text: str) -> int:
    """按 X 官方 t.co 规则计算推文权重长度（每条 URL 统一按 23 字符计，CJK 按 2 计）"""
    s = re.sub(r"https?://\S+", "X" * 23, text)
    total = 0
    for ch in s:
        total += 2 if ord(ch) > 0x1100 else 1
    return total


def build_x_tweet_text(lang_info: dict, clip_meta: dict) -> str:
    """构建严格 <= 275 权重的 X 原生视频推文（中文受众默认输出中文爆款文案 + 中文原声高光片；按 t.co 23 字符精准计量）"""
    lang = lang_info.get("lang") or "zh"
    yt_info = lang_info.get("youtube") or {}
    vid = yt_info.get("video_id") or ""
    yt_short = f"https://youtu.be/{vid}" if vid else (yt_info.get("url") or "")
    tail_parts = []
    if lang == "zh":
        if yt_short:
            tail_parts.append(f"▶️ 完整版：{yt_short}")
        tail_parts.append(f"🌐 官网：{SITE_URL}/?from=x_lv")
        tail_parts.append(f"🔗 邀请：{INVITE_URL}")
        tail_parts.append("#AiLGNS #Anubis公链 #LGNS")
    else:
        if yt_short:
            tail_parts.append(f"▶️ Full: {yt_short}")
        tail_parts.append(f"🚀 {SITE_URL}/?from=x_lv")
        tail_parts.append(f"🌐 Invite: {INVITE_URL}")
        tail_parts.append("#AiLGNS #Anubis #LGNS")
    tail = "\n".join(tail_parts)

    raw_hook = lang_info["seo_title"]
    take = str(clip_meta.get("takeaway") or "").strip()
    max_head = max(40, 272 - _x_weighted_len("\n\n" + tail))

    hook = f"🔥 {raw_hook}"
    # 若余量充足，附带一句核心爆点提升中文点击率
    if take and take not in hook:
        cand = f"{hook}\n💎 {take}"
        if _x_weighted_len(cand) <= max_head:
            hook = cand
    while _x_weighted_len(hook) > max_head and len(hook) > 20:
        hook = hook[:-2].rstrip(" ,.;:-|，。；：") + "…"
    return f"{hook}\n\n{tail}"


# =============================================================================
# 4 大平台发布实现
# =============================================================================
def publish_telegram_channel(lang: str, lang_info: dict, clip_meta: dict, cfg: dict) -> dict:
    token = cfg.get("TG_PUB_BOT_TOKEN") or cfg.get("TG_BOT_TOKEN") or ""
    ch = (cfg.get("tg_channels") or {}).get(lang) or {}
    chat_id = ch.get("id") or ch.get("handle")
    if not token or not chat_id:
        raise RuntimeError(f"缺少 Telegram {lang} 官方频道配置或 Bot Token")

    ui = SOCIAL_UI[lang]
    yt_url = (lang_info.get("youtube") or {}).get("url") or ""
    site = f"{SITE_URL}/?from=tg_ch_{lang}"
    kb = []
    if yt_url:
        kb.append([{"text": ui["yt_btn"], "url": yt_url}])
    kb.append([
        {"text": ui["site_btn"], "url": site},
        {"text": ui["inv_btn"], "url": INVITE_URL},
    ])

    caption = build_telegram_caption(lang, lang_info, clip_meta)
    mp4_path = Path(clip_meta["mp4"])
    if mp4_path.stat().st_size > 49 * 1024 * 1024:
        raise RuntimeError(f"Telegram 切片体积超限: {mp4_path.stat().st_size / 1048576:.1f} MB")

    data = {
        "chat_id": str(chat_id),
        "caption": caption,
        "supports_streaming": "true",
        "width": str(CLIP_W),
        "height": str(CLIP_H),
        "duration": str(int(round(clip_meta["duration_sec"]))),
        "reply_markup": json.dumps({"inline_keyboard": kb}, ensure_ascii=False),
    }
    with open(mp4_path, "rb") as vf:
        r = requests.post(
            f"https://api.telegram.org/bot{token}/sendVideo",
            data=data,
            files={"video": (mp4_path.name, vf, "video/mp4")},
            timeout=180,
        )
    r.raise_for_status()
    js = r.json()
    if not js.get("ok"):
        raise RuntimeError(f"Telegram API 错误: {js}")
    msg_id = js["result"]["message_id"]
    handle = str(ch.get("handle") or "").lstrip("@")
    post_url = f"https://t.me/{handle}/{msg_id}" if handle else f"tg://{chat_id}/{msg_id}"
    return {"url": post_url, "message_id": msg_id, "channel": ch.get("handle") or str(chat_id)}


def build_tg_group_x_caption(lang_info: dict, clip_meta: dict, from_tag: str = "tg_zh_grp1") -> str:
    """按 X 中文爆款推文格式构建主电报中文大群文案（仅发中文高光片 + YouTube 完整版链接 + 官网 + 邀请链接）"""
    yt_info = lang_info.get("youtube") or {}
    vid = yt_info.get("video_id") or ""
    yt_short = f"https://youtu.be/{vid}" if vid else (yt_info.get("url") or "")
    raw_hook = str(lang_info.get("seo_title") or "").strip()
    take = str(clip_meta.get("takeaway") or "").strip()

    head_lines = [f"🔥 {raw_hook}"] if raw_hook else []
    if take and take not in raw_hook:
        head_lines.append(f"💎 {take}")

    tail_lines = []
    if yt_short:
        tail_lines.append(f"▶️ 完整版：{yt_short}")
    tail_lines.append(f"🌐 官网：{SITE_URL}/?from={from_tag}")
    tail_lines.append(f"🔗 邀请：{INVITE_URL}")
    tail_lines.append("#AiLGNS #Anubis公链 #LGNS")

    tail = "\n".join(tail_lines)
    head = "\n".join(head_lines).strip()
    max_head = max(40, 1000 - len("\n\n" + tail))
    if len(head) > max_head:
        head = head[: max_head - 1].rstrip(" ,.;:-|，。；：") + "…"
    text = f"{head}\n\n{tail}" if head else tail
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text[:1000]


def publish_telegram_group(grp: dict, lang_info: dict, clip_meta: dict, cfg: dict) -> dict:
    """向主电报中文大群发送中文原声高光视频（文案完全按 X 格式 + 带完整版链接与快捷按钮）"""
    token = cfg.get("TG_PUB_BOT_TOKEN") or cfg.get("TG_BOT_TOKEN") or ""
    chat_id = grp.get("id") or grp.get("handle")
    if not token or not chat_id:
        raise RuntimeError(f"缺少 Telegram 中文大群配置或 Bot Token: {grp}")

    from_tag = str(grp.get("from_tag") or grp.get("key") or "tg_zh_grp").strip()
    ui = SOCIAL_UI["zh"]
    yt_info = lang_info.get("youtube") or {}
    yt_url = yt_info.get("url") or (f"https://youtu.be/{yt_info['video_id']}" if yt_info.get("video_id") else "")
    site = f"{SITE_URL}/?from={from_tag}"
    kb = []
    if yt_url:
        kb.append([{"text": ui["yt_btn"], "url": yt_url}])
    kb.append([
        {"text": ui["site_btn"], "url": site},
        {"text": ui["inv_btn"], "url": INVITE_URL},
    ])

    caption = build_tg_group_x_caption(lang_info, clip_meta, from_tag=from_tag)
    mp4_path = Path(clip_meta["mp4"])
    if mp4_path.stat().st_size > 49 * 1024 * 1024:
        raise RuntimeError(f"Telegram 切片体积超限: {mp4_path.stat().st_size / 1048576:.1f} MB")

    data = {
        "chat_id": str(chat_id),
        "caption": caption,
        "supports_streaming": "true",
        "width": str(CLIP_W),
        "height": str(CLIP_H),
        "duration": str(int(round(clip_meta["duration_sec"]))),
        "reply_markup": json.dumps({"inline_keyboard": kb}, ensure_ascii=False),
    }
    with open(mp4_path, "rb") as vf:
        r = requests.post(
            f"https://api.telegram.org/bot{token}/sendVideo",
            data=data,
            files={"video": (mp4_path.name, vf, "video/mp4")},
            timeout=180,
        )
    r.raise_for_status()
    js = r.json()
    if not js.get("ok"):
        raise RuntimeError(f"Telegram 大群 API 错误: {js}")
    msg_id = js["result"]["message_id"]
    handle = str(grp.get("handle") or "").lstrip("@")
    post_url = f"https://t.me/{handle}/{msg_id}" if handle else f"tg://{chat_id}/{msg_id}"
    return {
        "url": post_url,
        "message_id": msg_id,
        "channel": grp.get("handle") or grp.get("title") or str(chat_id),
        "title": grp.get("title") or "",
        "chat_id": str(chat_id),
    }


def fetch_zernio_accounts(cfg: dict) -> dict:
    """动态查询 Zernio 已连接并激活的官方社媒账号（TikTok / Instagram / 以及未来可能绑定的 X）"""
    api_key = cfg.get("ZERNIO_API_KEY", "")
    if not api_key:
        return {}
    base = cfg.get("ZERNIO_API_BASE", "https://zernio.com/api/v1").rstrip("/")
    r = requests.get(
        f"{base}/accounts",
        headers={"Authorization": f"Bearer {api_key}", "User-Agent": "AiLGNS-LongVideo/2.0"},
        timeout=25,
    )
    r.raise_for_status()
    out = {}
    for a in (r.json().get("accounts") or []):
        if not a.get("isActive"):
            continue
        plat = str(a.get("platform") or "").lower()
        if plat in ("x", "twitter"):
            plat = "twitter"
        if plat and plat not in out:
            out[plat] = {
                "id": str(a.get("_id") or a.get("id") or ""),
                "username": str(a.get("username") or "").lstrip("@"),
                "displayName": str(a.get("displayName") or ""),
            }
    return out


def publish_zernio_video(platform: str, acct: dict, r2_url: str, caption: str, cfg: dict) -> dict:
    api_key = cfg.get("ZERNIO_API_KEY", "")
    if not api_key:
        raise RuntimeError("缺少 ZERNIO_API_KEY")
    base = cfg.get("ZERNIO_API_BASE", "https://zernio.com/api/v1").rstrip("/")
    posts_url = base if base.endswith("/posts") else f"{base}/posts"
    z_plat = "instagram" if platform in ("ig", "instagram") else ("twitter" if platform in ("x", "twitter") else platform)

    plat_entry = {"platform": z_plat, "accountId": acct["id"]}
    payload = {
        "content": caption[:2100],
        "mediaItems": [{"type": "video", "url": r2_url}],
        "platforms": [plat_entry],
        "publishNow": True,
    }
    if z_plat == "tiktok":
        payload["tiktokSettings"] = {
            "privacy_level": "PUBLIC_TO_EVERYONE",
            "allow_comment": True,
            "allow_duet": True,
            "allow_stitch": True,
            "content_preview_confirmed": True,
            "express_consent_given": True,
        }
    elif z_plat == "instagram":
        plat_entry["platformSpecificData"] = {
            "shareToFeed": True,
            "thumbOffset": 1500,
        }

    r = requests.post(
        posts_url,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "AiLGNS-LongVideo/2.0",
        },
        json=payload,
        timeout=120,
    )
    if r.status_code >= 400:
        raise RuntimeError(f"Zernio {z_plat} HTTP {r.status_code}: {r.text[:400]}")
    js = r.json()
    post_obj = js.get("post") or js.get("data") or js
    pid = str(post_obj.get("_id") or post_obj.get("id") or "")
    plat_url = ""
    for p in post_obj.get("platforms") or []:
        if str(p.get("platform") or "").lower() == z_plat:
            plat_url = p.get("platformPostUrl") or p.get("postUrl") or p.get("url") or ""
            break
    uname = acct.get("username", "")
    if not plat_url:
        if z_plat == "instagram" and uname:
            plat_url = f"https://www.instagram.com/{uname}/reels/"
        elif z_plat == "tiktok" and uname:
            plat_url = f"https://www.tiktok.com/@{uname}"
        else:
            plat_url = f"zernio://{z_plat}/{pid}"
    return {"url": plat_url, "post_id": pid, "status": post_obj.get("status") or "submitted", "account": f"@{uname}" if uname else acct["id"]}


# =============================================================================
# X (Twitter) API v2 原生分片视频推文（含令牌自动轮换同步保存 + 优雅过期提示）
# =============================================================================
def _save_x_creds(paths: list, creds: dict) -> None:
    for p in paths:
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(creds, indent=2, ensure_ascii=False), encoding="utf-8")
        os.chmod(tmp, 0o600)
        tmp.replace(p)


def _refresh_x_oauth2(creds: dict, save_paths: list) -> str:
    cid, csec, rt = creds.get("client_id", ""), creds.get("client_secret", ""), creds.get("refresh_token", "")
    if not (cid and csec and rt):
        raise RuntimeError("X_NEEDS_REAUTH: x_credentials.json 缺少 OAuth2 刷新凭据")
    basic = base64.b64encode(f"{cid}:{csec}".encode("utf-8")).decode("ascii")
    r = requests.post(
        "https://api.x.com/2/oauth2/token",
        headers={"Authorization": f"Basic {basic}", "Content-Type": "application/x-www-form-urlencoded"},
        data={"grant_type": "refresh_token", "refresh_token": rt},
        timeout=30,
    )
    if r.status_code in (400, 401):
        raise RuntimeError(f"X_NEEDS_REAUTH: X OAuth2 令牌已过期需重新授权 (HTTP {r.status_code})")
    r.raise_for_status()
    tok = r.json()
    creds["access_token"] = tok["access_token"]
    if tok.get("refresh_token"):
        creds["refresh_token"] = tok["refresh_token"]
    if tok.get("scope"):
        creds["oauth2_scopes"] = tok["scope"].split()
    creds["expires_at"] = int(time.time()) + int(tok.get("expires_in", 7200)) - 120
    _save_x_creds(save_paths, creds)
    return creds["access_token"]


def publish_x_native_video(video_path: Path, tweet_text: str, cfg: dict) -> dict:
    paths = cfg.get("x_cred_paths") or []
    if not paths:
        raise RuntimeError("X_NEEDS_REAUTH: 未找到 x_credentials.json")
    creds = json.loads(paths[0].read_text(encoding="utf-8"))
    token = creds.get("access_token") if (creds.get("access_token") and time.time() < float(creds.get("expires_at") or 0)) else _refresh_x_oauth2(creds, paths)

    def _x_req(method: str, url: str, json_body=None, files=None, data=None, timeout=180):
        nonlocal token
        for attempt in range(2):
            hdr = {"Authorization": f"Bearer {token}", "User-Agent": "AiLGNS-LongVideo/2.0"}
            r = requests.request(method, url, headers=hdr, json=json_body, files=files, data=data, timeout=timeout)
            if r.status_code == 401 and attempt == 0:
                token = _refresh_x_oauth2(creds, paths)
                continue
            if r.status_code >= 400:
                raise RuntimeError(f"X API HTTP {r.status_code}: {r.text[:400]}")
            return r.json() if r.text.strip() else {}
        raise RuntimeError("X API 重试失败")

    total_bytes = video_path.stat().st_size
    init_res = _x_req("POST", "https://api.x.com/2/media/upload/initialize", json_body={
        "media_type": "video/mp4",
        "total_bytes": total_bytes,
        "media_category": "tweet_video",
    })
    media_id = str((init_res.get("data") or init_res).get("id") or "")
    if not media_id:
        raise RuntimeError(f"X media initialize 异常: {init_res}")

    chunk_size = 4 * 1024 * 1024
    with open(video_path, "rb") as f:
        seg = 0
        while True:
            chunk = f.read(chunk_size)
            if not chunk:
                break
            _x_req(
                "POST",
                f"https://api.x.com/2/media/upload/{media_id}/append",
                data={"segment_index": str(seg)},
                files={"media": (video_path.name, chunk, "application/octet-stream")},
            )
            seg += 1

    fin_res = _x_req("POST", f"https://api.x.com/2/media/upload/{media_id}/finalize")
    proc = (fin_res.get("data") or fin_res).get("processing_info")
    deadline = time.time() + 180
    while proc and proc.get("state") in ("pending", "in_progress"):
        if time.time() > deadline:
            raise RuntimeError("X 视频后台转码超时")
        time.sleep(max(2, min(12, int(proc.get("check_after_secs", 4)))))
        st_res = _x_req("GET", f"https://api.x.com/2/media/upload?command=STATUS&media_id={media_id}")
        proc = (st_res.get("data") or st_res).get("processing_info")
    if proc and proc.get("state") == "failed":
        raise RuntimeError(f"X 视频转码失败: {proc.get('error')}")

    tw_res = _x_req("POST", "https://api.x.com/2/tweets", json_body={
        "text": tweet_text,
        "media": {"media_ids": [media_id]},
    })
    tid = str((tw_res.get("data") or {}).get("id") or "")
    if not tid:
        raise RuntimeError(f"X 发推响应异常: {tw_res}")
    return {"url": f"https://x.com/i/web/status/{tid}", "tweet_id": tid, "media_id": media_id}


def delete_x_tweet(tweet_id: str, cfg: dict) -> bool:
    paths = cfg.get("x_cred_paths") or []
    if not paths:
        raise RuntimeError("X_NEEDS_REAUTH: 未找到 x_credentials.json")
    creds = json.loads(paths[0].read_text(encoding="utf-8"))
    token = creds.get("access_token") if (creds.get("access_token") and time.time() < float(creds.get("expires_at") or 0)) else _refresh_x_oauth2(creds, paths)
    for attempt in range(2):
        r = requests.delete(
            f"https://api.x.com/2/tweets/{tweet_id}",
            headers={"Authorization": f"Bearer {token}", "User-Agent": "AiLGNS-LongVideo/2.0"},
            timeout=30,
        )
        if r.status_code == 401 and attempt == 0:
            token = _refresh_x_oauth2(creds, paths)
            continue
        if r.status_code in (200, 204):
            return True
        raise RuntimeError(f"X 删除推文失败 HTTP {r.status_code}: {r.text[:300]}")
    return False


# =============================================================================
# 统一调度入口：一期四语长视频 -> 全平台同步分发（幂等、报错隔离、自动汇总战报）
# =============================================================================
def sync_episode_social(
    mid: str,
    platforms: list | None = None,
    tg_langs: list | None = None,
    x_lang: str = "zh",
    render_only: bool = False,
    force_render: bool = False,
    log_fn=default_log,
) -> dict:
    """
    为指定已完成期次生成 9:16 广播级高光竖屏切片并同步分发：
      - tg:     Telegram 四语官方频道（zh=@AiLGNS_CN, en=@AiLGNSGlobal, ko=@AiLGNSKorea, hi=@AiLGNS_India）
      - tiktok: TikTok @ailgns.dev（EN 竖屏高光片）
      - ig:     Instagram Reels @ailgns.dev（EN 竖屏高光片，<=78s 稳过 90s 硬限制）
      - x:      X (Twitter) @AiLGNSOfficial 原生视频推文（默认 zh 中文原声高光片 + 中文爆款文案 + YouTube 中文完整版链接）
    """
    want_plats = [p.strip().lower() for p in (platforms or ["tg", "tiktok", "ig", "x"]) if p.strip()]
    want_tg_langs = [l.strip().lower() for l in (tg_langs or list(ALL_LANGS)) if l.strip() in ALL_LANGS]
    cfg = load_social_config()
    bundle = load_episode_bundle(mid)
    ledger = load_ledger()
    sent = ledger.setdefault("sent", {})

    summary = {
        "meeting_id": mid,
        "meeting_title": bundle["meeting_title"],
        "clips": {},
        "published": {},
        "skipped": {},
        "errors": {},
    }

    # 计算本次需要渲染哪些语种的 9:16 切片（零浪费，需要才渲染）
    need_langs = []
    if "tg" in want_plats:
        for lg in want_tg_langs:
            if lg in bundle["langs"] and lg not in need_langs:
                need_langs.append(lg)
    if "tg_grp" in want_plats:
        if "zh" in bundle["langs"] and "zh" not in need_langs:
            need_langs.append("zh")
    if any(p in want_plats for p in ("tiktok", "ig")):
        en_or_first = "en" if "en" in bundle["langs"] else (next(iter(bundle["langs"].keys()), ""))
        if en_or_first and en_or_first not in need_langs:
            need_langs.append(en_or_first)
    if "x" in want_plats:
        x_pref = x_lang if x_lang in bundle["langs"] else (next(iter(bundle["langs"].keys()), ""))
        if x_pref and x_pref not in need_langs:
            need_langs.append(x_pref)

    best_sl_idx = choose_best_slide_idx(bundle)
    log_fn(f"🌐 开始多平台同步任务: {mid} ({bundle['meeting_title']}) | 平台={','.join(want_plats)} | 切片语种={','.join(need_langs)} | 锁定黄金黑板=#{best_sl_idx}")
    for lg in need_langs:
        summary["clips"][lg] = render_vertical_highlight_clip(bundle, lg, force=force_render, preferred_slide_idx=best_sl_idx, log_fn=log_fn)

    if render_only:
        log_fn(f"🎨 [仅渲染模式] 已完成 {len(summary['clips'])} 条 9:16 高光切片渲染，未执行外发。")
        return summary

    # 1) Telegram 四语官方频道同步发布
    if "tg" in want_plats:
        for lg in want_tg_langs:
            if lg not in bundle["langs"] or lg not in summary["clips"]:
                continue
            lk = f"{mid}::tg::{lg}"
            if lk in sent and sent[lk].get("url"):
                log_fn(f"  ♻️ [TG:{lg}] 幂等跳过已发送: {sent[lk]['url']}")
                summary["skipped"][f"tg_{lg}"] = sent[lk]["url"]
                continue
            try:
                res = publish_telegram_channel(lg, bundle["langs"][lg], summary["clips"][lg], cfg)
                sent[lk] = {**res, "sent_at": datetime.datetime.now().isoformat()}
                save_ledger(ledger)
                summary["published"][f"tg_{lg}"] = res
                log_fn(f"  ✅ [TG:{lg}] 已同步至 {res['channel']}: {res['url']}")
                time.sleep(1.5)
            except Exception as e:
                summary["errors"][f"tg_{lg}"] = str(e)
                log_fn(f"  ❌ [TG:{lg}] 发布失败: {e}")

    # 1b) 主电报中文大群同步发布（仅发中文原声高光片 + X 爆款格式 + YouTube 完整版链接）
    if ("tg" in want_plats and "zh" in want_tg_langs) or ("tg_grp" in want_plats):
        extra_map = cfg.get("tg_extra_groups")
        zh_groups = extra_map.get("zh") if isinstance(extra_map, dict) else []
        if not isinstance(zh_groups, list):
            zh_groups = []
        if "zh" in bundle["langs"] and "zh" in summary["clips"]:
            for grp in zh_groups:
                if not isinstance(grp, dict) or grp.get("enabled") is False:
                    continue
                gkey = str(grp.get("key") or grp.get("id") or grp.get("handle") or grp.get("from_tag") or "").strip()
                if not gkey:
                    continue
                lk = f"{mid}::tg_grp::{gkey}"
                label = grp.get("handle") or grp.get("title") or gkey
                if lk in sent and sent[lk].get("url"):
                    log_fn(f"  ♻️ [TG主群:{label}] 幂等跳过已发送: {sent[lk]['url']}")
                    summary["skipped"][f"tg_grp_{gkey}"] = sent[lk]["url"]
                    continue
                try:
                    res = publish_telegram_group(grp, bundle["langs"]["zh"], summary["clips"]["zh"], cfg)
                    sent[lk] = {**res, "sent_at": datetime.datetime.now().isoformat()}
                    save_ledger(ledger)
                    summary["published"][f"tg_grp_{gkey}"] = res
                    log_fn(f"  ✅ [TG主群:{label}] 已同步中文视频(X格式): {res['url']}")
                    time.sleep(2.0)
                except Exception as e:
                    summary["errors"][f"tg_grp_{gkey}"] = str(e)
                    log_fn(f"  ❌ [TG主群:{label}] 发布失败: {e}")

    # 2) TikTok / Instagram Reels / X（使用英文高光片为主，若缺 en 则回落已有首语）
    global_lang = "en" if "en" in summary["clips"] else (next(iter(summary["clips"].keys()), ""))
    if global_lang and any(p in want_plats for p in ("tiktok", "ig", "x")):
        clip_meta = summary["clips"][global_lang]
        lang_info = bundle["langs"][global_lang]

        # 查询 Zernio 活跃账号
        zernio_accts = {}
        if cfg.get("ZERNIO_API_KEY"):
            try:
                zernio_accts = fetch_zernio_accounts(cfg)
            except Exception as e:
                log_fn(f"  ⚠️ 查询 Zernio 账号失败: {e}")

        # 只有确实有未发的 Zernio 平台（TikTok / IG / 或 Zernio 上的 X）才上传 R2，避免多余流量
        need_r2 = False
        for p_code, z_key in (("tiktok", "tiktok"), ("ig", "instagram")):
            if p_code in want_plats and z_key in zernio_accts and f"{mid}::{p_code}::{global_lang}" not in sent:
                need_r2 = True
        if "x" in want_plats and "twitter" in zernio_accts and f"{mid}::x::{global_lang}" not in sent:
            need_r2 = True

        r2_url = ""
        r2_key = f"longvideo-clips/{mid}/ailgns_{mid}_{global_lang}_9x16.mp4"
        if need_r2:
            try:
                r2_url = upload_clip_to_r2(Path(clip_meta["mp4"]), r2_key, cfg, log_fn=log_fn)
                ledger.setdefault("r2_objects", {})[r2_key] = {
                    "url": r2_url,
                    "meeting_id": mid,
                    "uploaded_ts": time.time(),
                    "uploaded_at": datetime.datetime.now().isoformat(),
                }
                save_ledger(ledger)
            except Exception as e:
                log_fn(f"  ❌ R2 上传失败（TikTok/IG 需要 HTTPS 直链）: {e}")
                summary["errors"]["r2"] = str(e)

        # 2a) TikTok
        if "tiktok" in want_plats:
            lk = f"{mid}::tiktok::{global_lang}"
            if lk in sent and sent[lk].get("url"):
                log_fn(f"  ♻️ [TikTok] 幂等跳过已发送: {sent[lk]['url']}")
                summary["skipped"]["tiktok"] = sent[lk]["url"]
            elif "tiktok" not in zernio_accts:
                summary["errors"]["tiktok"] = "Zernio 未找到活跃 TikTok 账号"
            elif not r2_url:
                summary["errors"]["tiktok"] = "缺少 R2 公共 HTTPS 视频直链"
            else:
                try:
                    cap = build_short_platform_caption("tiktok", lang_info, clip_meta)
                    res = publish_zernio_video("tiktok", zernio_accts["tiktok"], r2_url, cap, cfg)
                    sent[lk] = {**res, "sent_at": datetime.datetime.now().isoformat()}
                    save_ledger(ledger)
                    summary["published"]["tiktok"] = res
                    log_fn(f"  ✅ [TikTok] 已同步发布 ({res.get('account')}): {res['url']} (status={res.get('status')})")
                except Exception as e:
                    summary["errors"]["tiktok"] = str(e)
                    log_fn(f"  ❌ [TikTok] 发布失败: {e}")

        # 2b) Instagram Reels
        if "ig" in want_plats:
            lk = f"{mid}::ig::{global_lang}"
            if lk in sent and sent[lk].get("url"):
                log_fn(f"  ♻️ [Instagram] 幂等跳过已发送: {sent[lk]['url']}")
                summary["skipped"]["ig"] = sent[lk]["url"]
            elif "instagram" not in zernio_accts:
                summary["errors"]["ig"] = "Zernio 未找到活跃 Instagram 账号"
            elif not r2_url:
                summary["errors"]["ig"] = "缺少 R2 公共 HTTPS 视频直链"
            else:
                try:
                    cap = build_short_platform_caption("ig", lang_info, clip_meta)
                    res = publish_zernio_video("instagram", zernio_accts["instagram"], r2_url, cap, cfg)
                    sent[lk] = {**res, "sent_at": datetime.datetime.now().isoformat()}
                    save_ledger(ledger)
                    summary["published"]["ig"] = res
                    log_fn(f"  ✅ [Instagram Reels] 已同步发布 ({res.get('account')}): {res['url']} (status={res.get('status')})")
                except Exception as e:
                    summary["errors"]["ig"] = str(e)
                    log_fn(f"  ❌ [Instagram Reels] 发布失败: {e}")

        # 2c) X (Twitter)：默认使用中文原声高光片 + 中文爆款推文（匹配 @AiLGNSOfficial 中文受众）
        if "x" in want_plats:
            x_lg = x_lang if x_lang in summary["clips"] else global_lang
            x_clip = summary["clips"][x_lg]
            x_info = bundle["langs"][x_lg]
            lk = f"{mid}::x::{x_lg}"
            if lk in sent and sent[lk].get("url"):
                log_fn(f"  ♻️ [X:{x_lg}] 幂等跳过已发送: {sent[lk]['url']}")
                summary["skipped"]["x"] = sent[lk]["url"]
            else:
                try:
                    tw_text = build_x_tweet_text(x_info, x_clip)
                    if "twitter" in zernio_accts and x_lg == global_lang and r2_url:
                        res = publish_zernio_video("twitter", zernio_accts["twitter"], r2_url, tw_text, cfg)
                    else:
                        res = publish_x_native_video(Path(x_clip["mp4"]), tw_text, cfg)
                    sent[lk] = {**res, "lang": x_lg, "sent_at": datetime.datetime.now().isoformat()}
                    save_ledger(ledger)
                    summary["published"]["x"] = res
                    log_fn(f"  ✅ [X:{x_lg}] 已同步发布原生视频推文: {res['url']}")
                except Exception as e:
                    summary["errors"]["x"] = str(e)
                    if "X_NEEDS_REAUTH" in str(e):
                        log_fn(f"  ⚠️ [X] {e}（不影响 TG / TikTok / Instagram 正常发布）")
                    else:
                        log_fn(f"  ❌ [X] 发布失败: {e}")

    return summary


def format_social_report_lines(social_res: dict) -> list:
    """格式化多平台分发摘要，直接嵌入站长 Telegram 战报"""
    if not social_res:
        return []
    lines = ["", "🌍 全平台高光竖屏同步结果："]
    pub = social_res.get("published") or {}
    skp = social_res.get("skipped") or {}
    err = social_res.get("errors") or {}
    labels = {
        "tg_zh": "✈️ 电报中文 (@AiLGNS_CN)",
        "tg_en": "✈️ 电报英文 (@AiLGNSGlobal)",
        "tg_ko": "✈️ 电报韩文 (@AiLGNSKorea)",
        "tg_hi": "✈️ 电报印地 (@AiLGNS_India)",
        "tiktok": "🎵 TikTok (@ailgns.dev)",
        "ig": "📸 Instagram Reels (@ailgns.dev)",
        "x": "𝕏 X (Twitter)",
    }
    for k, lbl in labels.items():
        if k in pub:
            lines.append(f"• {lbl}：{pub[k].get('url')}")
        elif k in skp:
            lines.append(f"• {lbl}（已发）：{skp[k]}")
        elif k in err:
            reason = "待重新一键授权 OAuth2" if "X_NEEDS_REAUTH" in err[k] else err[k][:80]
            lines.append(f"• {lbl}：⚠️ {reason}")
    grp_keys = sorted(set([k for k in list(pub) + list(skp) + list(err) if k.startswith("tg_grp_")]))
    for gk in grp_keys:
        if gk in pub:
            ch_lbl = pub[gk].get("channel") or gk.replace("tg_grp_", "")
            lines.append(f"• 💬 主电报群 ({ch_lbl})：{pub[gk].get('url')}")
        elif gk in skp:
            lines.append(f"• 💬 主电报群 ({gk.replace('tg_grp_', '')})（已发）：{skp[gk]}")
        elif gk in err:
            lines.append(f"• 💬 主电报群 ({gk.replace('tg_grp_', '')})：⚠️ {err[gk][:80]}")
    return lines


def main():
    ap = argparse.ArgumentParser(description="AiLGNS 长视频多平台高光切片 & 全自动分发器")
    ap.add_argument("--episode", default="", help="指定已完成剧集 ID（如 a-652）")
    ap.add_argument("--platforms", default="tg,tiktok,ig,x", help="分发平台列表，逗号分隔（tg,tiktok,ig,x）")
    ap.add_argument("--tg-langs", default="zh,en,ko,hi", help="Telegram 官方频道语种列表")
    ap.add_argument("--x-lang", default="zh", choices=["zh", "en", "ko", "hi"], help="X (Twitter) 发布语种（默认 zh 中文）")
    ap.add_argument("--delete-x", default="", help="删除指定 tweet_id 的推文")
    ap.add_argument("--render-only", action="store_true", help="仅剪辑渲染 9:16 竖屏高光片，不外发")
    ap.add_argument("--force-render", action="store_true", help="强制重新渲染 9:16 高光片")
    ap.add_argument("--cleanup-r2", action="store_true", help="立即清理超过 3 天的 R2 临时短视频对象")
    ap.add_argument("--retain-days", type=float, default=3.0, help="R2 临时短视频保留天数（默认 3 天）")
    ap.add_argument("--status", action="store_true", help="查看多平台凭据与账本状态")
    args = ap.parse_args()

    if args.cleanup_r2:
        cleanup_expired_r2_clips(retain_days=args.retain_days)
        return

    if args.delete_x:
        cfg = load_social_config()
        delete_x_tweet(args.delete_x.strip(), cfg)
        print(f"✅ 已删除 X 推文: {args.delete_x.strip()}")
        return

    if args.status:
        cfg = load_social_config()
        ledger = load_ledger()
        print("TG 频道:", {k: v.get("handle") for k, v in (cfg.get("tg_channels") or {}).items()})
        print("TG 主群(zh):", [g.get("handle") or g.get("title") or g.get("id") for g in ((cfg.get("tg_extra_groups") or {}).get("zh") or []) if g.get("enabled") is not False])
        print("R2 就绪:", all(cfg.get(k) for k in ("R2_BUCKET", "R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_PUBLIC_BASE")))
        print("Zernio 活跃账号:", fetch_zernio_accounts(cfg) if cfg.get("ZERNIO_API_KEY") else {})
        print("已同步记录数:", len(ledger.get("sent") or {}), "R2 追踪对象数:", len(ledger.get("r2_objects") or {}))
        return

    if not args.episode:
        raise SystemExit("请通过 --episode 指定剧集 ID（如 --episode a-652）")

    res = sync_episode_social(
        mid=args.episode,
        platforms=[p.strip() for p in args.platforms.split(",") if p.strip()],
        tg_langs=[l.strip() for l in args.tg_langs.split(",") if l.strip()],
        x_lang=args.x_lang,
        render_only=args.render_only,
        force_render=args.force_render,
    )
    print("\n".join(format_social_report_lines(res)))


if __name__ == "__main__":
    main()
