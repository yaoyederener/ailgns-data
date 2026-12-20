#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎬 AiLGNS 广播级 16:9 高质量长视频渲染内核（1080p24 · 四语零乱码 · 单遍流式零爆盘）

核心架构（专治 1–2 小时超长音频视频低质与慢渲染痛点）：
  1. 视觉底板层：Playwright + Chromium 渲染 1920×1080 暗夜黑曜石演播室 PNG（每 60–90 秒自动切换动态洞察板/数据拆解板 + 章节全屏过场卡，单场 ~65 张仅耗 ~12 秒）。
  2. 动态声波层：NumPy 从精修母带 WAV 实时计算 44 柱人声对数频段 FFT，生成 486×58 RGBA 发光香槟金→柔紫频谱条，通过 stdin 管道直喂 FFmpeg（零磁盘中间文件，内存恒定 <150MB）。
  3. 影院字幕层：libass + HarfBuzz 原生渲染中/英/韩/印逐句精准时间戳字幕至底部独立安全区（永不遮挡主黑板与进度条，零豆腐块乱码）。
  4. 高点击封面：同步生成 1280×720 四语 YouTube 专属封面（纯黑圆底荧光绿 Anubis 官方链标 + 烫金大字）。
"""
import base64
import html
import math
import os
import platform
import shutil
import subprocess
import time
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

SCRIPT_DIR = Path(__file__).resolve().parent
ASSETS_VF = SCRIPT_DIR / "assets"
# 兼容本地仓库与云端 Docker 容器路径
ANUBIS_ICON_CANDIDATES = [
    SCRIPT_DIR.parent.parent / "icons/tokens/chain-anubis.png",
    ASSETS_VF / "chain-anubis.png",
    ASSETS_VF / "token_anubis.png",
]

W, H, FPS = 1920, 1080, 24
WAVE_X, WAVE_Y, WAVE_W, WAVE_H = 1326, 270, 486, 58

HTML_FONT_STACKS = {
    "zh": "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans CJK SC', 'Microsoft YaHei', sans-serif",
    "en": "'SF Pro Display', 'Helvetica Neue', 'Noto Sans', Inter, Arial, sans-serif",
    "ko": "'Apple SD Gothic Neo', 'Noto Sans CJK KR', 'Malgun Gothic', sans-serif",
    "hi": "'Kohinoor Devanagari', 'Devanagari Sangam MN', 'Noto Sans Devanagari', sans-serif",
}

ASS_FONT_MAP = {
    "darwin": {
        "zh": "PingFang SC",
        "en": "Helvetica Neue",
        "ko": "Apple SD Gothic Neo",
        "hi": "Kohinoor Devanagari",
    },
    "linux": {
        "zh": "Noto Sans CJK SC",
        "en": "Noto Sans",
        "ko": "Noto Sans CJK KR",
        "hi": "Noto Sans Devanagari",
    },
}

LANG_UI = {
    "zh": {
        "brief_pill": "社区深度会议精修",
        "lang_badge": "中文原声 · 广播精修",
        "deck_insight": "LIVE INTELLIGENCE DECK",
        "deck_data": "DATA & MECHANISM VIEW",
        "spk_role": "KEYNOTE SPEAKER · 主讲嘉宾",
        "audio_lbl": "BROADCAST AUDIO · -14 LUFS",
        "rail_title": "全片章节导航",
        "rail_foot": "四语同步精修 · 全链中文账本",
        "takeaway_prefix": "本节核心结论：",
        "thumb_kicker": "AiLGNS 深度财经播客 · 中文原声",
        "thumb_full": "完整版",
        "sub_footer": "完整工具 · 中文账本 · 0 费 OTC → ailgns.dev",
    },
    "en": {
        "brief_pill": "EXECUTIVE BRIEFING",
        "lang_badge": "ENGLISH DUB · STUDIO HD",
        "deck_insight": "LIVE INTELLIGENCE DECK",
        "deck_data": "DATA & MECHANISM VIEW",
        "spk_role": "STUDIO ENGLISH EDITION",
        "audio_lbl": "NEURAL STUDIO DUB · -14 LUFS",
        "rail_title": "EPISODE CHAPTERS",
        "rail_foot": "4-Language Sync · 0-Fee Web3 Hub",
        "takeaway_prefix": "Key Takeaway: ",
        "thumb_kicker": "AiLGNS GLOBAL PODCAST · ENGLISH EDITION",
        "thumb_full": "FULL",
        "sub_footer": "0-Fee OTC · Anubis Explorer · Full Hub → ailgns.dev",
    },
    "ko": {
        "brief_pill": "글로벌 심층 브리핑",
        "lang_badge": "한국어 더빙 · 스튜디오 HD",
        "deck_insight": "LIVE INTELLIGENCE DECK",
        "deck_data": "DATA & MECHANISM VIEW",
        "spk_role": "KOREAN STUDIO EDITION",
        "audio_lbl": "KOREAN STUDIO DUB · -14 LUFS",
        "rail_title": "전체 챕터 목차",
        "rail_foot": "4개 국어 동시 배포 · 수수료 0% 허브",
        "takeaway_prefix": "핵심 결론: ",
        "thumb_kicker": "AiLGNS 글로벌 팟캐스트 · 한국어 풀버전",
        "thumb_full": "풀버전",
        "sub_footer": "수수료 0% OTC · 공식 웹3 허브 → ailgns.dev",
    },
    "hi": {
        "brief_pill": "ग्लोबल डीप ब्रीफिंग",
        "lang_badge": "हिन्दी डब · स्टूडियो HD",
        "deck_insight": "LIVE INTELLIGENCE DECK",
        "deck_data": "DATA & MECHANISM VIEW",
        "spk_role": "HINDI STUDIO EDITION",
        "audio_lbl": "HINDI STUDIO DUB · -14 LUFS",
        "rail_title": "एपिसोड चैप्टर्स",
        "rail_foot": "4 भाषाओं में सिंक · 0% फीस हब",
        "takeaway_prefix": "मुख्य निष्कर्ष: ",
        "thumb_kicker": "AiLGNS ग्लोबल पॉडकास्ट · हिन्दी संस्करण",
        "thumb_full": "पूर्ण",
        "sub_footer": "0% फीस OTC · आधिकारिक Web3 हब → ailgns.dev",
    },
}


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
    except Exception as e:
        raise RuntimeError("未找到可用的 ffmpeg 二进制") from e


def fmt_hms(sec: float) -> str:
    s = max(0, int(round(sec)))
    h, rem = divmod(s, 3600)
    m, ss = divmod(rem, 60)
    return f"{h:02d}:{m:02d}:{ss:02d}" if h > 0 else f"{m:02d}:{ss:02d}"


def fmt_hms_full(sec: float) -> str:
    s = max(0, int(round(sec)))
    h, rem = divmod(s, 3600)
    m, ss = divmod(rem, 60)
    return f"{h:02d}:{m:02d}:{ss:02d}"


def _b64_img(path: Path) -> str:
    if not path or not path.exists():
        return ""
    ext = path.suffix.lower().lstrip(".")
    mime = "image/png" if ext == "png" else ("image/svg+xml" if ext == "svg" else "image/jpeg")
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def _load_asset_uris() -> dict:
    anubis_path = next((p for p in ANUBIS_ICON_CANDIDATES if p.exists()), None)
    return {
        "ailgns_mark": _b64_img(ASSETS_VF / "ailgns_mark.png"),
        "anubis_eye": _b64_img(anubis_path) if anubis_path else "",
        "token_ailgns": _b64_img(ASSETS_VF / "token_ailgns.png"),
        "token_lgns": _b64_img(ASSETS_VF / "token_lgns.png"),
    }


def _esc(s: str) -> str:
    return html.escape(str(s or ""), quote=True)


def _highlight_headline(text: str, highlight=None) -> str:
    safe = _esc(text)
    if not highlight:
        return safe
    terms = highlight if isinstance(highlight, list) else [highlight]
    for raw_h in terms:
        hs = _esc(str(raw_h or "").strip())
        if hs and hs in safe:
            return safe.replace(hs, f"<em>{hs}</em>", 1)
    return safe


COMMON_CSS = """
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: 1920px; height: 1080px; overflow: hidden;
  background: #06080f; color: #f4f6fb;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
.stage {
  position: relative; width: 1920px; height: 1080px;
  background:
    radial-gradient(960px 620px at 16% 18%, rgba(139, 92, 246, 0.16), transparent 62%),
    radial-gradient(840px 580px at 86% 24%, rgba(232, 197, 116, 0.12), transparent 60%),
    radial-gradient(900px 520px at 52% 96%, rgba(99, 102, 241, 0.11), transparent 65%),
    linear-gradient(155deg, #06080f 0%, #0a0e1b 52%, #070912 100%);
  overflow: hidden;
}
.grid-bg {
  position: absolute; inset: 0; pointer-events: none;
  background-image:
    linear-gradient(to right, rgba(255,255,255,0.026) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255,255,255,0.026) 1px, transparent 1px);
  background-size: 96px 96px;
  mask-image: radial-gradient(ellipse 85% 80% at 50% 45%, black 35%, transparent 100%);
}
.topbar {
  position: absolute; top: 0; left: 0; right: 0; height: 84px; padding: 0 56px;
  display: flex; align-items: center; justify-content: space-between;
  border-bottom: 1px solid rgba(255,255,255,0.07);
  background: linear-gradient(180deg, rgba(6,8,15,0.88) 0%, rgba(6,8,15,0.35) 100%);
}
.brand { display: flex; align-items: center; gap: 16px; }
.brand-logo {
  width: 40px; height: 40px; border-radius: 12px;
  background: rgba(139,92,246,0.16); border: 1px solid rgba(232,197,116,0.32);
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 0 22px rgba(139,92,246,0.28);
}
.brand-logo img { width: 28px; height: 28px; object-fit: contain; }
.brand-name { font-size: 23px; font-weight: 800; letter-spacing: 0.04em; color: #ffffff; }
.brand-name span { color: #e8c574; }
.v-sep { width: 1px; height: 22px; background: rgba(255,255,255,0.14); margin: 0 6px; }
.brief-pill {
  display: inline-flex; align-items: center; gap: 9px;
  padding: 6px 14px; border-radius: 999px;
  background: rgba(232,197,116,0.10); border: 1px solid rgba(232,197,116,0.28);
  color: #f3d896; font-size: 15px; font-weight: 700; letter-spacing: 0.05em;
}
.live-dot { width: 8px; height: 8px; border-radius: 50%; background: #86db02; box-shadow: 0 0 10px #86db02; }
.ep-meta { font-size: 16px; color: rgba(226,232,240,0.68); font-weight: 600; font-variant-numeric: tabular-nums; }
.top-right { display: flex; align-items: center; gap: 14px; }
.lang-badge {
  padding: 7px 16px; border-radius: 999px;
  background: linear-gradient(135deg, rgba(139,92,246,0.26), rgba(232,197,116,0.18));
  border: 1px solid rgba(167,139,250,0.42);
  color: #f5f3ff; font-size: 15px; font-weight: 700;
}
.dur-badge {
  padding: 7px 14px; border-radius: 999px;
  background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.11);
  color: #cbd5e1; font-size: 15px; font-weight: 700; font-family: 'SF Mono', 'Menlo', monospace;
}
.domain-chip {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 7px 16px; border-radius: 999px;
  background: rgba(6,8,5,0.92); border: 1px solid rgba(134,219,2,0.44);
  color: #e2f9be; font-size: 15px; font-weight: 700;
}
.domain-chip img { width: 20px; height: 20px; border-radius: 50%; }

.main-grid {
  position: absolute; top: 108px; left: 56px; right: 56px; bottom: 214px;
  display: grid; grid-template-columns: 1188px 584px; gap: 36px;
}
.glass-panel {
  position: relative; border-radius: 28px;
  background: linear-gradient(160deg, rgba(255,255,255,0.048) 0%, rgba(255,255,255,0.018) 100%);
  border: 1px solid rgba(255,255,255,0.095);
  box-shadow: 0 28px 80px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.09);
  overflow: hidden;
}
.deck { padding: 42px 50px 36px; display: flex; flex-direction: column; justify-content: space-between; }
.deck-eyebrow { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18px; }
.chap-tag {
  display: inline-flex; align-items: center; gap: 12px;
  font-size: 17px; font-weight: 700; letter-spacing: 0.08em; color: #e8c574;
}
.chap-num {
  padding: 4px 12px; border-radius: 8px;
  background: rgba(232,197,116,0.14); border: 1px solid rgba(232,197,116,0.34);
  font-family: 'SF Mono', 'Menlo', monospace; color: #f6dc9c;
}
.deck-kind { font-size: 14px; font-weight: 700; color: rgba(203,213,225,0.52); letter-spacing: 0.08em; }
.headline-wrap { position: relative; padding-left: 26px; margin-bottom: 28px; }
.headline-wrap::before {
  content: ""; position: absolute; left: 0; top: 6px; bottom: 6px; width: 5px; border-radius: 4px;
  background: linear-gradient(180deg, #e8c574 0%, #8b5cf6 100%);
  box-shadow: 0 0 18px rgba(232,197,116,0.35);
}
.headline {
  font-size: 40px; font-weight: 800; line-height: 1.24; color: #ffffff;
  letter-spacing: -0.01em; text-wrap: balance;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.headline em {
  font-style: normal;
  background: linear-gradient(92deg, #f8e3ab 0%, #e8c574 45%, #c4b5fd 100%);
  -webkit-background-clip: text; -webkit-text-fill-color: transparent;
}
.sublead {
  margin-top: 10px; font-size: 20px; line-height: 1.45; color: rgba(226,232,240,0.74); font-weight: 500;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.points { display: flex; flex-direction: column; gap: 16px; }
.pt {
  display: flex; align-items: flex-start; gap: 18px;
  padding: 18px 22px; border-radius: 18px;
  background: rgba(11, 15, 29, 0.62); border: 1px solid rgba(255,255,255,0.075);
}
.pt.active {
  background: linear-gradient(90deg, rgba(139,92,246,0.16) 0%, rgba(232,197,116,0.08) 100%);
  border-color: rgba(232,197,116,0.38);
}
.pt-idx {
  flex-shrink: 0; width: 40px; height: 40px; border-radius: 11px;
  background: rgba(232,197,116,0.12); border: 1px solid rgba(232,197,116,0.32);
  display: flex; align-items: center; justify-content: center;
  font-family: 'SF Mono', 'Menlo', monospace; font-size: 16px; font-weight: 800; color: #f3d896;
}
.pt.active .pt-idx { background: linear-gradient(135deg, #e8c574, #c99d43); color: #090b12; border-color: transparent; }
.pt-title { font-size: 23px; font-weight: 700; color: #f8fafc; margin-bottom: 4px; }
.pt-desc {
  font-size: 17px; line-height: 1.46; color: rgba(203,213,225,0.8);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.deck-foot {
  margin-top: 18px; padding-top: 16px; border-top: 1px solid rgba(255,255,255,0.07);
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
}
.takeaway-pill {
  font-size: 17px; font-weight: 600; color: #f3d896;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.tok-row { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.tok-row img { width: 28px; height: 28px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.18); }

.kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-bottom: 22px; }
.kpi-card {
  padding: 22px; border-radius: 20px;
  background: rgba(10, 14, 27, 0.74); border: 1px solid rgba(255,255,255,0.085);
}
.kpi-card.gold {
  border-color: rgba(232,197,116,0.40);
  background: linear-gradient(160deg, rgba(232,197,116,0.12), rgba(10,14,27,0.78));
}
.kpi-lbl { font-size: 15px; color: rgba(203,213,225,0.70); font-weight: 600; margin-bottom: 8px; }
.kpi-val {
  font-size: 38px; font-weight: 800; color: #ffffff;
  font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.kpi-card.gold .kpi-val { color: #f5d994; }
.kpi-sub { margin-top: 6px; font-size: 14px; color: rgba(148,163,184,0.88); }

.flow-box {
  display: grid; grid-template-columns: 1fr 38px 1fr 38px 1fr; align-items: stretch;
  padding: 22px; border-radius: 20px;
  background: rgba(11,15,29,0.58); border: 1px solid rgba(255,255,255,0.08);
}
.flow-step { padding: 16px; border-radius: 14px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); }
.flow-step.hi { border-color: rgba(139,92,246,0.48); background: rgba(139,92,246,0.12); }
.flow-n { font-size: 13px; font-weight: 800; color: #e8c574; letter-spacing: 0.1em; margin-bottom: 6px; font-family: monospace; }
.flow-t { font-size: 20px; font-weight: 700; color: #ffffff; margin-bottom: 6px; }
.flow-d { font-size: 15px; line-height: 1.44; color: rgba(203,213,225,0.78); }
.flow-arr { display: flex; align-items: center; justify-content: center; font-size: 24px; color: #e8c574; font-weight: 700; }

.side-col { display: flex; flex-direction: column; gap: 24px; }
.speaker-box { padding: 26px 30px 24px; }
.spk-head { display: flex; align-items: center; gap: 18px; margin-bottom: 18px; }
.spk-orb {
  width: 66px; height: 66px; border-radius: 20px; flex-shrink: 0;
  background: linear-gradient(135deg, rgba(139,92,246,0.34), rgba(232,197,116,0.28));
  border: 1.5px solid rgba(232,197,116,0.52);
  display: flex; align-items: center; justify-content: center;
  font-size: 26px; font-weight: 800; color: #fff6dd;
  box-shadow: 0 0 26px rgba(139,92,246,0.34);
}
.spk-role { font-size: 13px; font-weight: 700; letter-spacing: 0.1em; color: #e8c574; text-transform: uppercase; margin-bottom: 3px; }
.spk-name { font-size: 24px; font-weight: 800; color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 430px; }
.spk-session { font-size: 15px; color: rgba(203,213,225,0.7); margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 430px; }
.wave-well {
  height: 108px; border-radius: 18px;
  background: rgba(5, 7, 14, 0.80); border: 1px solid rgba(255,255,255,0.08);
  padding: 14px 18px; display: flex; flex-direction: column; justify-content: space-between;
}
.wave-meta {
  display: flex; justify-content: space-between; align-items: center;
  font-size: 13px; color: rgba(148,163,184,0.82); font-family: 'SF Mono', 'Menlo', monospace;
}
.wave-slot { height: 58px; }

.chapters-box {
  flex: 1; padding: 24px 28px 20px; display: flex; flex-direction: column; justify-content: space-between;
}
.rail-title {
  display: flex; justify-content: space-between; align-items: center;
  font-size: 14px; font-weight: 700; letter-spacing: 0.08em; color: rgba(203,213,225,0.68);
  text-transform: uppercase; margin-bottom: 14px;
}
.rail-list { display: flex; flex-direction: column; gap: 9px; }
.rail-item {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 11px 15px; border-radius: 14px;
  background: rgba(255,255,255,0.02); border: 1px solid transparent;
}
.rail-item.done { opacity: 0.45; }
.rail-item.now {
  background: linear-gradient(90deg, rgba(232,197,116,0.15), rgba(139,92,246,0.12));
  border-color: rgba(232,197,116,0.44);
}
.rail-left { display: flex; align-items: center; gap: 11px; min-width: 0; }
.rail-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; background: rgba(148,163,184,0.4); }
.rail-item.done .rail-dot { background: #86db02; }
.rail-item.now .rail-dot { background: #e8c574; box-shadow: 0 0 12px #e8c574; }
.rail-txt { font-size: 17px; font-weight: 600; color: #e2e8f0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rail-item.now .rail-txt { color: #ffffff; font-weight: 800; }
.rail-ts { font-size: 14px; font-family: 'SF Mono', 'Menlo', monospace; color: rgba(148,163,184,0.78); flex-shrink: 0; }
.rail-item.now .rail-ts { color: #f3d896; font-weight: 700; }
.rail-foot {
  margin-top: 10px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,0.07);
  display: flex; align-items: center; justify-content: space-between;
  font-size: 14px; color: rgba(203,213,225,0.62); font-weight: 600;
}
.rail-foot strong { color: #f3d896; font-weight: 700; }

/* 底部独立字幕安全底槽（libass 精准渲染字幕到此框内，绝不挡正文与进度条） */
.sub-zone {
  position: absolute; left: 56px; right: 56px; bottom: 22px; height: 170px;
  display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 14px;
}
.sub-card-slot {
  width: 100%; max-width: 1640px; height: 142px;
  border-radius: 20px;
  background: linear-gradient(180deg, rgba(6,8,16,0.88) 0%, rgba(10,13,26,0.95) 100%);
  border: 1px solid rgba(255,255,255,0.11);
  box-shadow: 0 16px 46px rgba(0,0,0,0.65);
  display: flex; flex-direction: column; justify-content: flex-end; align-items: center;
  padding-bottom: 12px;
}
.sub-foot-hint {
  font-size: 15px; font-weight: 600; color: rgba(203,213,225,0.48); letter-spacing: 0.03em;
}
.prog-wrap {
  width: 100%; height: 6px; border-radius: 99px;
  background: rgba(255,255,255,0.10); position: relative;
}
.prog-fill {
  height: 100%; border-radius: 99px;
  background: linear-gradient(90deg, #8b5cf6 0%, #e8c574 100%);
  box-shadow: 0 0 14px rgba(232,197,116,0.55);
}
.prog-tick { position: absolute; top: -2px; width: 2px; height: 10px; background: rgba(6,8,15,0.95); }
"""


def build_deck_html(lang: str, meta: dict, slide: dict, chapters: list, cur_chap_idx: int,
                    cur_sec: float, total_sec: float, uris: dict) -> str:
    ui = LANG_UI[lang]
    font = HTML_FONT_STACKS[lang]
    # Select sliding window of 6 chapters centered around cur_chap_idx
    n_ch = len(chapters)
    if n_ch <= 6:
        vis = list(enumerate(chapters))
    else:
        start_i = max(0, min(n_ch - 6, cur_chap_idx - 2))
        vis = list(enumerate(chapters[start_i:start_i + 6], start=start_i))

    rail_html = []
    for idx, ch in vis:
        st = "done" if idx < cur_chap_idx else ("now" if idx == cur_chap_idx else "todo")
        title_txt = f"{idx + 1:02d} {ch.get('title', '')}"
        rail_html.append(
            f'<div class="rail-item {st}">'
            f'<div class="rail-left"><div class="rail-dot"></div><div class="rail-txt">{_esc(title_txt)}</div></div>'
            f'<div class="rail-ts">{fmt_hms(ch.get("start", 0))}</div></div>'
        )

    ticks = []
    if total_sec > 0:
        for ch in chapters[1:]:
            pct = max(2.0, min(98.0, (float(ch.get("start", 0)) / total_sec) * 100.0))
            ticks.append(f'<div class="prog-tick" style="left:{pct:.1f}%"></div>')
    prog_pct = max(1.0, min(100.0, (cur_sec / max(1.0, total_sec)) * 100.0))

    kind = slide.get("kind", "insight")
    if kind == "data" and slide.get("kpis") and slide.get("flow"):
        kpis = "".join(
            f'<div class="kpi-card {"gold" if i == 0 else ""}">'
            f'<div class="kpi-lbl">{_esc(k.get("label", ""))}</div>'
            f'<div class="kpi-val">{_esc(k.get("value", ""))}</div>'
            f'<div class="kpi-sub">{_esc(k.get("sub", ""))}</div></div>'
            for i, k in enumerate(slide["kpis"][:3])
        )
        steps_html = []
        for idx, st in enumerate(slide["flow"][:3]):
            if idx > 0:
                steps_html.append('<div class="flow-arr">→</div>')
            steps_html.append(
                f'<div class="flow-step {"hi" if idx == 1 else ""}">'
                f'<div class="flow-n">STEP {idx + 1:02d}</div>'
                f'<div class="flow-t">{_esc(st.get("title", ""))}</div>'
                f'<div class="flow-d">{_esc(st.get("desc", ""))}</div></div>'
            )
        deck_body = f'<div class="kpi-grid">{kpis}</div><div class="flow-box">{"".join(steps_html)}</div>'
        deck_kind_lbl = ui["deck_data"]
    else:
        pts_in = slide.get("points") or []
        hi_idx = int(slide.get("active_point", 1))
        pts = "".join(
            f'<div class="pt {"active" if i == hi_idx else ""}">'
            f'<div class="pt-idx">{i + 1:02d}</div>'
            f'<div><div class="pt-title">{_esc(p.get("title", ""))}</div>'
            f'<div class="pt-desc">{_esc(p.get("desc", ""))}</div></div></div>'
            for i, p in enumerate(pts_in[:3])
        )
        deck_body = f'<div class="points">{pts}</div>'
        deck_kind_lbl = ui["deck_insight"]

    chap = chapters[cur_chap_idx] if 0 <= cur_chap_idx < n_ch else {"title": ""}
    takeaway = slide.get("takeaway") or ""
    if takeaway and not takeaway.startswith(ui["takeaway_prefix"].strip()):
        takeaway = ui["takeaway_prefix"] + takeaway

    return f"""<!doctype html><html><head><meta charset="utf-8"><style>{COMMON_CSS}
body {{ font-family: {font}; }}
</style></head><body>
<div class="stage">
  <div class="grid-bg"></div>
  <header class="topbar">
    <div class="brand">
      <div class="brand-logo"><img src="{uris['ailgns_mark']}" alt=""></div>
      <div class="brand-name">Ai<span>LGNS</span></div>
      <div class="v-sep"></div>
      <div class="brief-pill"><span class="live-dot"></span>{_esc(ui['brief_pill'])}</div>
      <div class="ep-meta">{_esc(meta['ep_meta'])}</div>
    </div>
    <div class="top-right">
      <div class="lang-badge">{_esc(ui['lang_badge'])}</div>
      <div class="dur-badge">{fmt_hms_full(total_sec)}</div>
      <div class="domain-chip"><img src="{uris['anubis_eye']}" alt="">ailgns.dev</div>
    </div>
  </header>

  <main class="main-grid">
    <section class="glass-panel deck">
      <div>
        <div class="deck-eyebrow">
          <div class="chap-tag"><span class="chap-num">CH {cur_chap_idx + 1:02d} / {max(1, n_ch):02d}</span>{_esc(chap.get('title', ''))}</div>
          <div class="deck-kind">{deck_kind_lbl}</div>
        </div>
        <div class="headline-wrap">
          <h1 class="headline">{_highlight_headline(slide.get('headline', ''), slide.get('highlight', ''))}</h1>
          <p class="sublead">{_esc(slide.get('sublead', ''))}</p>
        </div>
        {deck_body}
      </div>
      <div class="deck-foot">
        <div class="takeaway-pill">✦ {_esc(takeaway)}</div>
        <div class="tok-row">
          <img src="{uris['anubis_eye']}" alt="">
          <img src="{uris['token_ailgns']}" alt="">
          <img src="{uris['token_lgns']}" alt="">
        </div>
      </div>
    </section>

    <aside class="side-col">
      <div class="glass-panel speaker-box">
        <div class="spk-head">
          <div class="spk-orb">{_esc(meta['spk_init'])}</div>
          <div>
            <div class="spk-role">{_esc(ui['spk_role'])}</div>
            <div class="spk-name">{_esc(meta['speaker'])}</div>
            <div class="spk-session">{_esc(meta['session_label'])}</div>
          </div>
        </div>
        <div class="wave-well">
          <div class="wave-meta">
            <span>{_esc(ui['audio_lbl'])}</span>
            <span>{fmt_hms(cur_sec)} / {fmt_hms_full(total_sec)}</span>
          </div>
          <div class="wave-slot"></div>
        </div>
      </div>

      <div class="glass-panel chapters-box">
        <div>
          <div class="rail-title">
            <span>{_esc(ui['rail_title'])}</span>
            <span>{n_ch} CHAPTERS</span>
          </div>
          <div class="rail-list">{''.join(rail_html)}</div>
        </div>
        <div class="rail-foot">
          <span>{_esc(ui['rail_foot'])}</span>
          <strong>ailgns.dev</strong>
        </div>
      </div>
    </aside>
  </main>

  <footer class="sub-zone">
    <div class="sub-card-slot">
      <div class="sub-foot-hint">{_esc(ui['sub_footer'])}</div>
    </div>
    <div class="prog-wrap">
      <div class="prog-fill" style="width:{prog_pct:.2f}%"></div>
      {''.join(ticks)}
    </div>
  </footer>
</div>
</body></html>"""


def build_bumper_html(lang: str, meta: dict, chap_idx: int, total_chaps: int, chap: dict,
                      total_sec: float, uris: dict) -> str:
    font = HTML_FONT_STACKS[lang]
    bullets = chap.get("bullets") or []
    chips = "".join(
        f'<div class="b-chip">{i + 1:02d} · {_esc(b)}</div>'
        for i, b in enumerate(bullets[:3])
    )
    time_span = f"{fmt_hms(chap.get('start', 0))} — {fmt_hms(chap.get('end', total_sec))}"
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>{COMMON_CSS}
body {{ font-family: {font}; }}
.bumper-wrap {{
  position: absolute; inset: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: center; padding: 90px 140px; text-align: center;
}}
.big-ghost {{
  position: absolute; font-size: 460px; font-weight: 900; line-height: 1;
  color: rgba(232,197,116,0.055); letter-spacing: -0.05em; user-select: none;
}}
.b-kicker {{
  display: inline-flex; align-items: center; gap: 12px;
  padding: 10px 26px; border-radius: 999px;
  background: rgba(232,197,116,0.12); border: 1px solid rgba(232,197,116,0.40);
  color: #f3d896; font-size: 20px; font-weight: 800; letter-spacing: 0.14em;
  margin-bottom: 34px; position: relative; z-index: 2;
}}
.b-title {{
  font-size: 68px; font-weight: 900; line-height: 1.2; color: #ffffff;
  max-width: 1460px; position: relative; z-index: 2; text-wrap: balance;
}}
.b-title em {{
  font-style: normal;
  background: linear-gradient(92deg, #f8e3ab 0%, #e8c574 50%, #c4b5fd 100%);
  -webkit-background-clip: text; -webkit-text-fill-color: transparent;
}}
.b-line {{
  width: 200px; height: 4px; border-radius: 4px; margin: 38px auto;
  background: linear-gradient(90deg, transparent, #e8c574, #8b5cf6, transparent);
  position: relative; z-index: 2;
}}
.b-bullets {{ display: flex; flex-wrap: wrap; justify-content: center; gap: 20px; position: relative; z-index: 2; }}
.b-chip {{
  padding: 14px 26px; border-radius: 16px;
  background: rgba(255,255,255,0.045); border: 1px solid rgba(255,255,255,0.12);
  font-size: 21px; font-weight: 600; color: rgba(241,245,249,0.90);
}}
.b-foot {{
  position: absolute; bottom: 56px; left: 72px; right: 72px;
  display: flex; justify-content: space-between; align-items: center;
  font-size: 18px; color: rgba(203,213,225,0.65); font-family: 'SF Mono', 'Menlo', monospace;
}}
</style></head><body>
<div class="stage">
  <div class="grid-bg"></div>
  <div class="bumper-wrap">
    <div class="big-ghost">{chap_idx + 1:02d}</div>
    <div class="b-kicker">CHAPTER {chap_idx + 1:02d} / {max(1, total_chaps):02d} · {time_span}</div>
    <h1 class="b-title">{_highlight_headline(chap.get('title', ''), chap.get('highlight', ''))}</h1>
    <div class="b-line"></div>
    <div class="b-bullets">{chips}</div>
  </div>
  <div class="b-foot">
    <span>AiLGNS EXECUTIVE BRIEFING · {_esc(meta['ep_meta'])}</span>
    <span>ailgns.dev · FULL {fmt_hms_full(total_sec)}</span>
  </div>
</div>
</body></html>"""


def build_thumb_html(lang: str, thumb_spec: dict, total_sec: float, uris: dict) -> str:
    ui = LANG_UI[lang]
    font = HTML_FONT_STACKS[lang]
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{ width: 1280px; height: 720px; overflow: hidden; background: #05070e; font-family: {font}; }}
.th {{
  position: relative; width: 1280px; height: 720px; padding: 52px 64px;
  display: flex; flex-direction: column; justify-content: space-between;
  background:
    radial-gradient(760px 560px at 85% 42%, rgba(232,197,116,0.28), transparent 62%),
    radial-gradient(640px 520px at 14% 18%, rgba(139,92,246,0.34), transparent 60%),
    linear-gradient(135deg, #060812 0%, #0d1226 55%, #070912 100%);
  overflow: hidden;
}}
.grid {{
  position: absolute; inset: 0;
  background-image:
    linear-gradient(to right, rgba(255,255,255,0.035) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255,255,255,0.035) 1px, transparent 1px);
  background-size: 64px 64px;
}}
.orb-ring {{
  position: absolute; right: -80px; top: 50%; transform: translateY(-50%);
  width: 540px; height: 540px; border-radius: 50%;
  border: 2px solid rgba(232,197,116,0.30);
  background: radial-gradient(circle, rgba(139,92,246,0.22) 0%, rgba(6,8,15,0.10) 66%, transparent 72%);
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 0 110px rgba(139,92,246,0.28);
}}
.orb-inner {{
  width: 330px; height: 330px; border-radius: 50%;
  border: 2px solid rgba(134,219,2,0.48); background: rgba(6,8,5,0.92);
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 0 70px rgba(134,219,2,0.22);
}}
.orb-inner img {{ width: 205px; height: 205px; border-radius: 50%; }}
.top-r {{ position: relative; z-index: 2; display: flex; justify-content: space-between; align-items: center; }}
.b-top {{
  display: inline-flex; align-items: center; gap: 12px;
  padding: 10px 22px; border-radius: 999px;
  background: rgba(232,197,116,0.16); border: 1.5px solid rgba(232,197,116,0.52);
  color: #fae3a8; font-size: 21px; font-weight: 800;
}}
.b-dur {{
  padding: 10px 22px; border-radius: 12px;
  background: rgba(6,8,15,0.88); border: 1.5px solid rgba(255,255,255,0.24);
  color: #ffffff; font-size: 22px; font-weight: 800; font-family: 'SF Mono', 'Menlo', monospace;
}}
.mid {{ position: relative; z-index: 2; max-width: 810px; }}
.kick {{ font-size: 21px; font-weight: 800; color: #c4b5fd; letter-spacing: 0.08em; margin-bottom: 18px; }}
.h1 {{
  font-size: 82px; font-weight: 900; line-height: 1.08; color: #ffffff;
  text-shadow: 0 8px 34px rgba(0,0,0,0.65);
}}
.h2 {{
  font-size: 76px; font-weight: 900; line-height: 1.12; margin-top: 10px;
  background: linear-gradient(92deg, #fff1c2 0%, #e8c574 55%, #f59e0b 100%);
  -webkit-background-clip: text; -webkit-text-fill-color: transparent;
}}
.bot {{
  position: relative; z-index: 2; display: flex; align-items: center; justify-content: space-between;
  padding-top: 22px; border-top: 1px solid rgba(255,255,255,0.14);
}}
.bot-txt {{ font-size: 21px; font-weight: 700; color: rgba(241,245,249,0.88); max-width: 920px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}
.brand-f {{
  display: inline-flex; align-items: center; gap: 10px;
  padding: 10px 20px; border-radius: 999px;
  background: rgba(139,92,246,0.28); border: 1.5px solid rgba(196,181,253,0.48);
  color: #ffffff; font-size: 21px; font-weight: 800;
}}
.brand-f img {{ width: 26px; height: 26px; }}
</style></head><body>
<div class="th">
  <div class="grid"></div>
  <div class="orb-ring"><div class="orb-inner"><img src="{uris['anubis_eye']}" alt=""></div></div>
  <div class="top-r">
    <div class="b-top">{_esc(thumb_spec['badge'])}</div>
    <div class="b-dur">{_esc(ui['thumb_full'])} {fmt_hms_full(total_sec)}</div>
  </div>
  <div class="mid">
    <div class="kick">{_esc(ui['thumb_kicker'])}</div>
    <div class="h1">{_esc(thumb_spec['line1'])}</div>
    <div class="h2">{_esc(thumb_spec['line2'])}</div>
  </div>
  <div class="bot">
    <div class="bot-txt">{_esc(thumb_spec['sub'])}</div>
    <div class="brand-f"><img src="{uris['ailgns_mark']}" alt="">ailgns.dev</div>
  </div>
</div>
</body></html>"""


def _ass_time(sec: float) -> str:
    sec = max(0.0, float(sec))
    cs = int(round(sec * 100))
    h, rem = divmod(cs, 360000)
    m, rem = divmod(rem, 6000)
    s, c = divmod(rem, 100)
    return f"{h}:{m:02d}:{s:02d}.{c:02d}"


def _srt_time(sec: float) -> str:
    sec = max(0.0, float(sec))
    ms = int(round(sec * 1000))
    h, rem = divmod(ms, 3600000)
    m, rem = divmod(rem, 60000)
    s, mm = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{mm:03d}"


def _wrap_sub_text(text: str, lang: str) -> str:
    s = " ".join(str(text or "").strip().split())
    if not s:
        return ""
    limit = 34 if lang == "zh" else (42 if lang == "ko" else 68)
    if len(s) <= limit:
        return s
    # Split cleanly into max 2 balanced lines
    mid = len(s) // 2
    if lang == "zh":
        # Prefer punctuation near midpoint
        best = mid
        for off in range(0, 10):
            for idx in (mid - off, mid + off):
                if 8 < idx < len(s) - 6 and s[idx] in "，。、；：！？ ":
                    best = idx + 1
                    break
            else:
                continue
            break
        l1, l2 = s[:best].strip(), s[best:].strip()
        if len(l2) > limit + 4:
            l2 = l2[:limit + 2] + "…"
        return l1 + "\\N" + l2
    else:
        # Word-boundary wrap
        words = s.split(" ")
        l1, l2 = [], []
        cur = 0
        for w in words:
            if cur + len(w) <= max(limit, mid + 6) and not l2:
                l1.append(w)
                cur += len(w) + 1
            else:
                l2.append(w)
        s1, s2 = " ".join(l1), " ".join(l2)
        if len(s2) > limit + 12:
            s2 = s2[:limit + 10].rsplit(" ", 1)[0] + "…"
        return (s1 + "\\N" + s2) if s2 else s1


def write_subtitles(cues: list, lang: str, ass_path: Path, srt_path: Path, bumper_windows: list = None) -> None:
    """输出影院级 ASS（精准落位底部安全槽，自动避让章节全屏过场卡）+ 标准 SRT（上传 YouTube CC 字幕轨）"""
    sys_key = "darwin" if platform.system().lower() == "darwin" else "linux"
    font_name = ASS_FONT_MAP.get(sys_key, ASS_FONT_MAP["linux"]).get(lang, "Noto Sans")
    font_size = 38 if lang == "zh" else (34 if lang in ("ko", "hi") else 34)
    bumper_windows = bumper_windows or []

    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cinema,{font_name},{font_size},&H00FFFFFF,&H0096D8F3,&H00120B08,&H80000000,-1,0,0,0,100,100,0.4,0,1,2.2,1.2,2,180,180,82,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ass_lines = [header]
    srt_lines = []
    srt_idx = 1

    # Brand keywords to highlight in champagne gold (&H0096D8F3& in BGR)
    hl_terms = ["AiLGNS", "LGNS", "Anubis", "Helix", "ailgns.dev", "541", "LP"]

    for cue in cues:
        st = float(cue["start"])
        ed = float(cue["end"])
        txt = str(cue.get("text", "")).strip()
        if not txt or ed <= st + 0.15:
            continue
        # SRT always gets full verbatim cue
        srt_lines.append(f"{srt_idx}\n{_srt_time(st)} --> {_srt_time(ed)}\n{txt}\n")
        srt_idx += 1

        # Hide ASS subtitle right over full-screen chapter bumper cards (keep clean cinematic transition)
        mid_t = (st + ed) * 0.5
        if any(bs <= mid_t <= be for (bs, be) in bumper_windows):
            continue

        wrapped = _wrap_sub_text(txt, lang)
        # Escape ASS braces
        wrapped = wrapped.replace("{", "(").replace("}", ")")
        for kw in hl_terms:
            if kw in wrapped:
                wrapped = wrapped.replace(kw, f"{{\\c&H0096D8F3&}}{kw}{{\\c&H00FFFFFF&}}", 1)
                break
        ass_lines.append(f"Dialogue: 0,{_ass_time(st)},{_ass_time(ed)},Cinema,,0,0,0,,{{\\fad(90,90)}}{wrapped}\n")

    ass_path.write_text("".join(ass_lines), encoding="utf-8")
    srt_path.write_text("\n".join(srt_lines), encoding="utf-8")


def render_plates_and_thumb(lang: str, meta: dict, timeline: list, chapters: list,
                            thumb_spec: dict, total_sec: float, work_dir: Path, thumb_out: Path) -> list:
    """
    批量用 Playwright 渲染全片所有 1920×1080 视觉底板 + 1280×720 封面图。
    timeline 每项: {"type": "bumper"|"deck", "start": float, "end": float, "chap_idx": int, "slide": dict}
    返回每项补充了 "png" 路径的列表。
    """
    uris = _load_asset_uris()
    plates_dir = work_dir / f"plates_{lang}"
    plates_dir.mkdir(parents=True, exist_ok=True)
    rendered = []

    with sync_playwright() as p:
        launch_kw = {"headless": True}
        if platform.system().lower() == "darwin":
            launch_kw["channel"] = "chrome"
        else:
            launch_kw["args"] = ["--no-sandbox", "--disable-dev-shm-usage"]
        browser = p.chromium.launch(**launch_kw)
        try:
            ctx = browser.new_context(viewport={"width": W, "height": H}, device_scale_factor=1)
            page = ctx.new_page()
            for idx, item in enumerate(timeline):
                out_png = plates_dir / f"seg_{idx:04d}.png"
                if item["type"] == "bumper":
                    ch_i = int(item["chap_idx"])
                    ch = chapters[ch_i] if 0 <= ch_i < len(chapters) else {"title": ""}
                    doc = build_bumper_html(lang, meta, ch_i, len(chapters), ch, total_sec, uris)
                else:
                    ch_i = int(item["chap_idx"])
                    mid_t = (float(item["start"]) + float(item["end"])) * 0.5
                    doc = build_deck_html(lang, meta, item["slide"], chapters, ch_i, mid_t, total_sec, uris)
                page.set_content(doc, wait_until="load")
                page.screenshot(path=str(out_png))
                rendered.append({**item, "png": str(out_png)})
            ctx.close()

            # 1280x720 Thumbnail
            tctx = browser.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
            tpage = tctx.new_page()
            tpage.set_content(build_thumb_html(lang, thumb_spec, total_sec, uris), wait_until="load")
            tpage.screenshot(path=str(thumb_out))
            tctx.close()
        finally:
            browser.close()

    return rendered


def render_chromium_sub_track(cues: list, lang: str, total_sec: float, work_dir: Path,
                              bumper_windows: list = None, log_fn=print) -> Path:
    """用 Chromium HarfBuzz 渲染全透明高精度字幕 PNG 序列 + ffconcat（彻底根治 macOS libass 印地语天城文虚线圈乱码！）"""
    sub_dir = work_dir / f"subpng_{lang}"
    sub_dir.mkdir(parents=True, exist_ok=True)
    blank_png = sub_dir / "blank.png"
    font = HTML_FONT_STACKS[lang]
    bumper_windows = bumper_windows or []
    hl_terms = ["AiLGNS", "LGNS", "Anubis", "Helix", "ailgns.dev", "541", "LP"]

    sub_w, sub_h = 1600, 108
    # Build clean non-overlapping timeline of (start, end, text_or_None)
    filtered = []
    for c in cues:
        st, ed = max(0.0, float(c["start"])), min(total_sec, float(c["end"]))
        txt = str(c.get("text") or "").strip()
        if not txt or ed <= st + 0.15:
            continue
        mid_t = (st + ed) * 0.5
        if any(bs <= mid_t <= be for (bs, be) in bumper_windows):
            continue
        if filtered and st < filtered[-1]["end"]:
            st = filtered[-1]["end"]
        if ed <= st + 0.12:
            continue
        filtered.append({"start": st, "end": ed, "text": txt})

    base_html = f"""<!doctype html><html><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{
  width: {sub_w}px; height: {sub_h}px; overflow: hidden;
  background: transparent; font-family: {font};
  -webkit-font-smoothing: antialiased;
}}
#box {{
  width: {sub_w}px; height: {sub_h}px; padding: 4px 28px;
  display: flex; align-items: center; justify-content: center; text-align: center;
  font-size: 32px; font-weight: 700; line-height: 1.38; color: #ffffff;
  text-shadow: 0 2px 10px rgba(0,0,0,0.88);
}}
#box .hl {{ color: #f3d896; }}
</style></head><body><div id="box"></div></body></html>"""

    # Create transparent blank png
    if not blank_png.exists():
        Image.new("RGBA", (sub_w, sub_h), (0, 0, 0, 0)).save(blank_png)

    with sync_playwright() as p:
        launch_kw = {"headless": True}
        if platform.system().lower() == "darwin":
            launch_kw["channel"] = "chrome"
        else:
            launch_kw["args"] = ["--no-sandbox", "--disable-dev-shm-usage"]
        browser = p.chromium.launch(**launch_kw)
        try:
            ctx = browser.new_context(viewport={"width": sub_w, "height": sub_h}, device_scale_factor=1)
            page = ctx.new_page()
            page.set_content(base_html, wait_until="load")
            for idx, item in enumerate(filtered):
                png_p = sub_dir / f"c_{idx:05d}.png"
                safe = _esc(item["text"])
                for kw in hl_terms:
                    if kw in safe:
                        safe = safe.replace(kw, f'<span class="hl">{kw}</span>', 1)
                        break
                page.evaluate("h => { document.getElementById('box').innerHTML = h; }", safe)
                page.screenshot(path=str(png_p), omit_background=True)
                item["png"] = str(png_p)
            ctx.close()
        finally:
            browser.close()

    # Assemble exact ffconcat from 0 to total_sec
    concat_p = work_dir / f"subtrack_{lang}.ffconcat"
    lines = ["ffconcat version 1.0\n"]
    cur = 0.0
    blank_esc = str(blank_png).replace("'", "'\\''")
    for item in filtered:
        if item["start"] > cur + 0.03:
            lines.append(f"file '{blank_esc}'\nduration {item['start'] - cur:.3f}\n")
        dur = max(0.12, item["end"] - item["start"])
        p_esc = str(item["png"]).replace("'", "'\\''")
        lines.append(f"file '{p_esc}'\nduration {dur:.3f}\n")
        cur = item["end"]
    if total_sec > cur + 0.03:
        lines.append(f"file '{blank_esc}'\nduration {total_sec - cur:.3f}\n")
    lines.append(f"file '{blank_esc}'\n")
    concat_p.write_text("".join(lines), encoding="utf-8")
    log_fn(f"  ✅ [{lang}] Chromium HarfBuzz 透明字幕轨就绪: {len(filtered)} 条零乱码字幕")
    return concat_p


def compose_long_video(audio_wav: Path, rendered_timeline: list, ass_path: Path,
                       out_mp4: Path, total_sec: float, sub_concat: Path = None, log_fn=print) -> dict:
    """
    单遍工业级流式合成 1080p24 高清长视频：
      - 输入 0: slides.ffconcat（全片 PNG 视觉黑板 + 章节过场卡）
      - 输入 1: pipe:0 实时流式 44 柱香槟金→柔紫真实 FFT 音频频谱（486x58 RGBA @ 24fps，零临时大文件）
      - 输入 2: 广播级母带音频 WAV（编码为 AAC 192k 48kHz 立体声）
      - 叠加 libass 影院字幕 + 章节过场自动隐藏频谱条
    """
    ff = get_ffmpeg()
    work_dir = out_mp4.parent
    concat_file = work_dir / f"{out_mp4.stem}_slides.ffconcat"
    lines = ["ffconcat version 1.0\n"]
    bumper_windows = []
    for item in rendered_timeline:
        dur = max(0.2, float(item["end"]) - float(item["start"]))
        p_escaped = str(item["png"]).replace("'", "'\\''")
        lines.append(f"file '{p_escaped}'\n")
        lines.append(f"duration {dur:.3f}\n")
        if item["type"] == "bumper":
            bumper_windows.append((float(item["start"]), float(item["end"])))
    # FFmpeg concat demuxer quirk: repeat last file at end
    if rendered_timeline:
        last_p = str(rendered_timeline[-1]["png"]).replace("'", "'\\''")
        lines.append(f"file '{last_p}'\n")
    concat_file.write_text("".join(lines), encoding="utf-8")

    # Build enable expression so wave spectrum is hidden during full-screen chapter bumper cards
    if bumper_windows:
        hide_terms = [f"between(t,{s:.2f},{e:.2f})" for (s, e) in bumper_windows]
        wave_enable = f"not({'+'.join(hide_terms)})"
    else:
        wave_enable = "1"

    # Escape ASS path for ffmpeg filtergraph (or overlay Chromium PNG subtitle track when sub_concat is provided)
    if sub_concat and sub_concat.exists():
        filter_complex = (
            f"[0:v]fps={FPS},scale={W}:{H},format=yuv420p[base];"
            f"[base][1:v]overlay=x={WAVE_X}:y={WAVE_Y}:enable='{wave_enable}':shortest=1[wv];"
            f"[2:v]fps={FPS},format=rgba[subv];"
            f"[wv][subv]overlay=x=160:y=892:shortest=1[outv]"
        )
        sub_inputs = ["-f", "concat", "-safe", "0", "-i", str(sub_concat)]
        audio_map = "3:a"
    else:
        ass_esc = str(ass_path).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
        filter_complex = (
            f"[0:v]fps={FPS},scale={W}:{H},format=yuv420p[base];"
            f"[base][1:v]overlay=x={WAVE_X}:y={WAVE_Y}:enable='{wave_enable}':shortest=1[wv];"
            f"[wv]ass='{ass_esc}'[outv]"
        )
        sub_inputs = []
        audio_map = "2:a"

    is_mac = platform.system().lower() == "darwin"
    if is_mac:
        v_codec = ["-c:v", "h264_videotoolbox", "-b:v", "2600k", "-maxrate", "4200k", "-bufsize", "6000k", "-g", str(FPS * 4)]
    else:
        v_codec = ["-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-crf", "22", "-maxrate", "4000k", "-bufsize", "6000k", "-g", str(FPS * 4)]

    cmd = [
        ff, "-y", "-hide_banner", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(concat_file),
        "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{WAVE_W}x{WAVE_H}", "-r", str(FPS), "-i", "pipe:0",
        *sub_inputs,
        "-i", str(audio_wav),
        "-filter_complex", filter_complex,
        "-map", "[outv]", "-map", audio_map,
        *v_codec,
        "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
        "-movflags", "+faststart",
        "-t", f"{total_sec:.3f}",
        str(out_mp4),
    ]

    # Open WAV for low-memory streaming FFT calculation
    t0 = time.time()
    wf = wave.open(str(audio_wav), "rb")
    sr = wf.getframerate()
    nch = wf.getnchannels()
    total_audio_frames = wf.getnframes()

    total_vframes = int(math.ceil(total_sec * FPS)) + 2
    nbars = 44
    bar_w = 6
    gap = (WAVE_W - nbars * bar_w) / (nbars - 1)
    fft_n = 1024
    win = np.hanning(fft_n).astype(np.float32)
    freqs = np.fft.rfftfreq(fft_n, 1.0 / sr)
    edges = np.geomspace(90, 5200, nbars + 1)
    band_idx = [np.where((freqs >= edges[i]) & (freqs < edges[i + 1]))[0] for i in range(nbars)]
    arch_env = np.array([0.45 + 0.55 * (math.sin((i / (nbars - 1)) * math.pi) ** 0.45) for i in range(nbars)], dtype=np.float32)
    bar_colors = []
    bar_x0 = []
    for bi in range(nbars):
        tc = bi / (nbars - 1)
        bar_colors.append((
            int(232 * (1 - 0.35 * tc) + 167 * (0.35 * tc)),
            int(197 * (1 - 0.45 * tc) + 139 * (0.45 * tc)),
            int(116 * (1 - 0.85 * tc) + 250 * (0.85 * tc)),
            238,
        ))
        bar_x0.append(int(round(bi * (bar_w + gap))))

    # Read audio in 30-second rolling chunks so RAM stays tiny even for 2-hour 48kHz stereo WAV
    chunk_sec = 30
    chunk_samples = sr * chunk_sec
    pcm_cache_start = -1
    pcm_cache = np.zeros(0, dtype=np.float32)

    def get_pcm_window(center_sample: int) -> np.ndarray:
        nonlocal pcm_cache_start, pcm_cache
        start_s = max(0, center_sample - fft_n // 2)
        end_s = start_s + fft_n
        if pcm_cache_start < 0 or start_s < pcm_cache_start or end_s > pcm_cache_start + len(pcm_cache):
            read_from = max(0, start_s - sr)
            wf.setpos(min(total_audio_frames, read_from))
            raw = wf.readframes(chunk_samples + sr * 2)
            arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
            if nch > 1 and len(arr) >= nch:
                arr = arr[: (len(arr) // nch) * nch].reshape(-1, nch).mean(axis=1)
            pcm_cache_start = read_from
            pcm_cache = arr
        off = start_s - pcm_cache_start
        seg = pcm_cache[off: off + fft_n]
        if len(seg) < fft_n:
            seg = np.pad(seg, (0, fft_n - len(seg)))
        return seg

    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    smooth = np.zeros(nbars, dtype=np.float32)
    blank_frame = bytes(WAVE_W * WAVE_H * 4)
    # Pre-mark bumper frame intervals to skip drawing completely
    bumper_f = [(int(s * FPS), int(e * FPS)) for (s, e) in bumper_windows]

    try:
        for fi in range(total_vframes):
            if any(bs <= fi <= be for (bs, be) in bumper_f):
                proc.stdin.write(blank_frame)
            else:
                center = int((fi / FPS) * sr)
                seg = get_pcm_window(center)
                mag = np.abs(np.fft.rfft(seg * win))
                vals = np.zeros(nbars, dtype=np.float32)
                for bi, idx in enumerate(band_idx):
                    v = float(np.mean(mag[idx])) if len(idx) else 0.0
                    vals[bi] = min(1.0, (v * 0.14) ** 0.62 * arch_env[bi])
                smooth = smooth * 0.60 + vals * 0.40
                im = Image.new("RGBA", (WAVE_W, WAVE_H), (0, 0, 0, 0))
                dr = ImageDraw.Draw(im)
                for bi in range(nbars):
                    bh = max(6, int(6 + smooth[bi] * (WAVE_H - 10)))
                    y0 = (WAVE_H - bh) // 2
                    dr.rounded_rectangle((bar_x0[bi], y0, bar_x0[bi] + bar_w, y0 + bh), radius=3, fill=bar_colors[bi])
                proc.stdin.write(im.tobytes())
            if fi > 0 and fi % (FPS * 300) == 0:
                log_fn(f"  [render] {out_mp4.name}: {fi / total_vframes * 100:.1f}% ({time.time() - t0:.0f}s)")
    except BrokenPipeError:
        pass
    finally:
        wf.close()
        try:
            proc.stdin.close()
        except Exception:
            pass

    stderr_txt = proc.stderr.read().decode("utf-8", errors="replace") if proc.stderr else ""
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"FFmpeg 合成失败 (rc={rc}): {stderr_txt[-1000:]}")
    dt = time.time() - t0
    sz_mb = out_mp4.stat().st_size / (1024 * 1024)
    log_fn(f"  ✅ 合成完成: {out_mp4.name} | {sz_mb:.1f} MB | 耗时 {dt:.1f}s")
    return {"path": str(out_mp4), "size_mb": round(sz_mb, 2), "render_sec": round(dt, 1)}
