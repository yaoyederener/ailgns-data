#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎬 AiLGNS Modular Cinema Block Engine v3 (¥0.15–¥1.5 / 1080p Flagship Commercial Factory)

Architecture (1080x1920 @ 24fps, yuv420p, bt709, -14 LUFS):
  - Act 1 (4.90s): Rotating Hailuo 2.3 Fast heroine dusk-penthouse opener from assets/vault/intro_*.mp4 (¥0 reuse)
  - Act 2 (dynamic): ¥0 Apple-Keynote 3D Silver-Titanium iPhone 16 Pro rendering localized 2x Retina live UI
                     from assets/ui_cache/<topic>/<lang>_full.png, matching penthouse bokeh, glass specular sweep,
                     smooth scroll, and glowing violet-gold tap ripple on real CTA button synced to crystal chime
  - Act 3+4 (10.3s+): ¥0 Reused Seedance 2.5 1080p continuous 3D violet+gold crystal helix -> Apple white gallery
                      end-card, dynamically aligned so Apple gallery arrives on the exact beat of "ailgns.dev"
  - Audio: MiniMax Speech 2.8 HD (zh, + verified studio URL outro splice) or ElevenLabs v3 (en/ko/hi)
           + Groq Whisper word-level timing & URL pronunciation gate + reused ElevenLabs score + crystal tap chime
  - Cover: ¥0 Editorial 1080x1920 vertical poster with localized typography + tilted 3D Titanium iPhone live UI

Usage:
  python3 modular_engine.py --topic perp_anubis --lang en --out /data/flagship/perp_en
  python3 modular_engine.py --topic lp_carpool --lang ko --vo-mp3 vo.mp3 --whisper-json vo_w.json --out /tmp/out
"""
import argparse
import hashlib
import json
import math
import os
import platform
import re
import subprocess
import sys
import time
import urllib.request
import wave

import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont

STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))
if STUDIO_DIR not in sys.path:
    sys.path.insert(0, STUDIO_DIR)

from catalog import BANNED_HYPE, SITE_URL, TOPICS, get_topic

ASSETS_DIR = os.path.join(STUDIO_DIR, "assets")
VAULT_DIR = os.path.join(ASSETS_DIR, "vault")
UI_CACHE_DIR = os.path.join(ASSETS_DIR, "ui_cache")
HERO_JPG = os.path.join(ASSETS_DIR, "heroine_master.jpg")

W, H = 1080, 1920
FPS = 24

# Localized cover poster copy for all 8 topics x 4 languages
COVER_COPY = {
    "lp_carpool": {
        "zh": ("AiLGNS · 单币自动配池", "单币 LP 拼车", "3 天一期 · 零税加池", ["系统自动配对 · 每 3 天免 Gas 分红", "发车前随时可退 · 透明链上可查"]),
        "en": ("AiLGNS · Official Liquidity", "Single-Token LP", "3-Day Rounds · 0% Tax", ["Auto-Matched Into Official Pools", "Gas-Free Dividends · Refundable"]),
        "ko": ("AiLGNS · 공식 풀 자동 매칭", "단일 코인 LP 카풀", "3일 1회차 · 무세금", ["3일마다 가스비 0 배당 수령", "출발 전 언제든 셀프 환불"]),
        "hi": ("AiLGNS · ऑफिशियल पूल", "सिंगल-टोकन LP", "3-दिन राउंड · 0% टैक्स", ["ऑटो मैचिंग · गैस-फ्री डिविडेंड", "लॉन्च से पहले कभी भी रिफंड"]),
    },
    "perp_anubis": {
        "zh": ("AiLGNS · 非托管链上永续合约", "0 Gas 永续合约", "免 KYC · 秒成交", ["直连头部链上深度 · 最高 40x", "Anubis 链直充 · 230+ 主流币"]),
        "en": ("AiLGNS · Non-Custodial Perps", "0-Gas Perp DEX", "0 KYC · Sub-Second", ["230+ Markets · Hyperliquid Depth", "Direct Deposit From Anubis Chain"]),
        "ko": ("AiLGNS · 비수탁 무기한 선물", "0 Gas 무기한 선물", "KYC 없음 · 즉시 체결", ["230+ 종목 · 최상위 온체인 유동성", "Anubis 체인 바로 입금 · 최대 40x"]),
        "hi": ("AiLGNS · नॉन-कस्टोडियल पर्प्स", "0-गैस पर्प ट्रेडिंग", "0 KYC · तुरंत ट्रेड", ["230+ मार्केट्स · टॉप लिक्विडिटी", "Anubis चेन से डायरेक्ट डिपॉजिट"]),
    },
    "otc_escrow": {
        "zh": ("AiLGNS · 无管理员开源担保", "挂单 0 费 OTC", "吃单 1% · 秒到账", ["避开外部 DEX 卖税与滑点", "资产全程链上合约 · 随时可撤"]),
        "en": ("AiLGNS · Open-Source Escrow", "0% Maker OTC", "1% Taker · On-Chain", ["Skip External DEX Tax & Slippage", "Non-Custodial Instant Settlement"]),
        "ko": ("AiLGNS · 비수탁 OTC 에스크로", "메이커 0% OTC", "테이커 1% · 즉시 정산", ["외부 DEX 매도세 · 슬리피지 절감", "오픈소스 컨트랙트 · 언제든 취소"]),
        "hi": ("AiLGNS · ओपन-सोर्स एस्क्रो", "0% मेकर OTC", "1% टेकर · तुरंत सेटल", ["बाहरी DEX टैक्स और स्लिपेज बचाएं", "नॉन-कस्टोडियल ऑन-चेन कॉन्ट्रैक्ट"]),
    },
    "agg_swap": {
        "zh": ("AiLGNS · 6 链 400+ DEX 比价", "六链聚合闪兑", "最优价 · 0.3% 透明费", ["5 路聚合自动防夹防滑点", "Anubis / Base / BSC / ETH 一键换"]),
        "en": ("AiLGNS · 6-Chain Aggregator", "6-Chain Best Swap", "400+ DEXs · 0.3% Fee", ["5-Route Smart Price Discovery", "Non-Custodial Direct to Wallet"]),
        "ko": ("AiLGNS · 6체인 400+ DEX 비교", "6체인 최적 스왑", "실시간 최저가 · 0.3%", ["5중 라우팅 자동 슬리피지 최적화", "지갑 직결 비수탁 원클릭 스왑"]),
        "hi": ("AiLGNS · 6-चेन एग्रीगेटर", "6-चेन स्मार्ट स्वैप", "400+ DEX · 0.3% फीस", ["5-रूट ऑटो बेस्ट प्राइस तुलना", "सीधे वॉलेट में सुरक्षित सेटलमेंट"]),
    },
    "turbine_power": {
        "zh": ("AiLGNS · 全自动涡轮与抢算力", "涡轮助手 · 抢算力", "一键托管 · 省心高效", ["自动轮询静音池与涡轮释放", "实时链上账本可查 · 安全透明"]),
        "en": ("AiLGNS · Smart Chain Automation", "Turbine & Power", "One-Tap · Transparent", ["Automated Silence Pool & Release", "Real-Time On-Chain Verification"]),
        "ko": ("AiLGNS · 스마트 체인 자동화", "터빈 & 해시 가속", "원클릭 · 투명 검증", ["자동 릴리즈 & 사일런스 풀 지원", "실시간 온체인 장부 투명 확인"]),
        "hi": ("AiLGNS · स्मार्ट ऑटोमेशन", "टर्बाइन और पावर", "वन-टैप · ऑन-चेन", ["ऑटोमैटिक रिलीज और पूल ट्रैकिंग", "रियल-टाइम ऑन-चेन वेरिफिकेशन"]),
    },
    "ailgns_names": {
        "zh": ("AiLGNS · Anubis 链身份域名", ".ailgns 链上域名", "一次注册 · 专属靓号", ["转账直接填域名 · 告别复制长地址", "支持二级市场交易与续费管理"]),
        "en": ("AiLGNS · Anubis Chain Identity", ".ailgns Web3 Names", "Human-Readable ID", ["Send Tokens to Simple .ailgns Names", "On-Chain Ownership & Marketplace"]),
        "ko": ("AiLGNS · Anubis 체인 아이덴티티", ".ailgns 웹3 도메인", "간편 송금 · 온체인 소유", ["복잡한 지갑 주소 대신 도메인 송금", "온체인 마켓플레이스 자유 거래"]),
        "hi": ("AiLGNS · Anubis वेब3 पहचान", ".ailgns वेब3 डोमेन", "आसान नाम · ऑन-चेन", ["लंबे वॉलेट पते की जगह आसान नाम", "ऑन-चेन स्वामित्व और मार्केटप्लेस"]),
    },
    "liquidity_helper": {
        "zh": ("AiLGNS · 链上 LP 收益与工具", "流动性助手", "数据清晰 · 操作省心", ["一键查看 LP 仓位与复利收益", "多池数据实时同步 · 零托管风险"]),
        "en": ("AiLGNS · On-Chain LP Suite", "Liquidity Helper", "Live APR · Non-Custodial", ["Track Positions & Yields in One View", "Direct On-Chain Smart Contracts"]),
        "ko": ("AiLGNS · 온체인 LP 관리", "유동성 도우미", "실시간 수익 · 비수탁", ["LP 포지션과 배당 내역 한눈에 확인", "안전한 비수탁 스마트컨트랙트"]),
        "hi": ("AiLGNS · ऑन-चेन LP टूल्स", "लिक्विडिटी हेल्पर", "लाइव डेटा · सुरक्षित", ["LP पोजीशन और रिवॉर्ड एक जगह देखें", "नॉन-कस्टोडियल स्मार्ट कॉन्ट्रैक्ट"]),
    },
    "bridge_ledger": {
        "zh": ("AiLGNS · 0 费跨链桥与中文账本", "0 费跨链 · 防骗账本", "秒级到账 · 链上核验", ["多链 USDT/DAI 无缝跨入 Anubis", "自带防骗体检与透明中文区块账本"]),
        "en": ("AiLGNS · Zero-Fee Bridge & Scan", "0-Fee Chain Bridge", "Fast · Built-In Explorer", ["Seamless Multi-Chain to Anubis", "Transparent On-Chain Anti-Scam Scan"]),
        "ko": ("AiLGNS · 0수수료 브릿지 & 장부", "0수수료 크로스체인", "빠른 입금 · 스캠 검증", ["멀티체인 Anubis 간편 브릿지", "투명한 자체 온체인 블록 탐색기"]),
        "hi": ("AiLGNS · 0-फीस ब्रिज और स्कैन", "0-फीस क्रॉस-चेन", "तेज · ऑन-चेन लेजर", ["मल्टी-चेन से Anubis पर आसान ट्रांसफर", "पारदर्शी ऑन-चेन एंटी-स्कैम स्कैनर"]),
    },
}


def log(msg: str) -> None:
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] [modular-engine] {msg}", flush=True)


def get_ffmpeg() -> str:
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


def load_font_pair(lang: str, size: int, bold: bool = True):
    """Returns (primary_font, latin_font) with true Bold weights & HarfBuzz-safe Devanagari handling."""
    is_mac = platform.system().lower() == "darwin"

    def _try(cands):
        for p, idx in cands:
            if os.path.exists(p):
                try:
                    return ImageFont.truetype(p, size, index=idx)
                except Exception:
                    try:
                        return ImageFont.truetype(p, size)
                    except Exception:
                        pass
        return ImageFont.load_default()

    if is_mac:
        lat = _try([("/System/Library/Fonts/HelveticaNeue.ttc", 1 if bold else 0), ("/System/Library/Fonts/SFNS.ttf", 0)])
        if lang == "zh":
            pri = _try([("/System/Library/Fonts/Hiragino Sans GB.ttc", 2 if bold else 0)])
        elif lang == "ko":
            pri = _try([("/System/Library/Fonts/AppleSDGothicNeo.ttc", 6 if bold else 0), ("/System/Library/Fonts/Hiragino Sans GB.ttc", 2 if bold else 0)])
        elif lang == "hi":
            pri = _try([("/System/Library/Fonts/Kohinoor.ttc", 3 if bold else 0)])
        else:
            pri = lat
    else:
        lat = _try([("/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", 0)])
        if lang == "zh":
            pri = _try([("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc" if bold else "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 2)])
        elif lang == "ko":
            pri = _try([("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc" if bold else "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 1)])
        elif lang == "hi":
            pri = _try([("/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf" if bold else "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf", 0)])
        else:
            pri = lat
    return pri, lat


_DEVANAGARI_RE = re.compile(r"([\u0900-\u097f\u200c\u200d]+)")


def split_script_runs(text: str, lang: str, pri_font, lat_font):
    """Split text into font runs so Hindi Devanagari uses NotoSansDevanagari while Latin/digits/· use NotoSans (zero tofu!)."""
    if lang != "hi":
        return [(text, pri_font)]
    parts = _DEVANAGARI_RE.split(text)
    runs = []
    for p in parts:
        if not p:
            continue
        is_dev = bool(_DEVANAGARI_RE.fullmatch(p))
        runs.append((p, pri_font if is_dev else lat_font))
    return runs


def measure_mixed(draw: ImageDraw.ImageDraw, text: str, lang: str, pri_font, lat_font):
    runs = split_script_runs(text, lang, pri_font, lat_font)
    total_w = 0.0
    max_h = 0
    for seg, fnt in runs:
        total_w += draw.textlength(seg, font=fnt)
        bb = draw.textbbox((0, 0), seg, font=fnt)
        max_h = max(max_h, bb[3] - bb[1])
    return int(math.ceil(total_w)), max_h


def draw_mixed(draw: ImageDraw.ImageDraw, x: int, y_baseline: int, text: str, lang: str, pri_font, lat_font, fill, stroke_width: int = 0, stroke_fill=None):
    cx = float(x)
    for seg, fnt in split_script_runs(text, lang, pri_font, lat_font):
        kw = {"font": fnt, "fill": fill, "anchor": "ls"}
        if stroke_width > 0 and stroke_fill is not None:
            kw["stroke_width"] = stroke_width
            kw["stroke_fill"] = stroke_fill
        draw.text((cx, y_baseline), seg, **kw)
        cx += draw.textlength(seg, font=fnt)
    return cx


def ease_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) ** 3


def ease_in_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 4 * t * t * t if t < 0.5 else 1 - ((-2 * t + 2) ** 3) / 2


def ease_out_quart(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) ** 4


def download_file(url: str, dst: str) -> str:
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=240) as r, open(dst, "wb") as f:
        while True:
            c = r.read(262144)
            if not c:
                break
            f.write(c)
    return dst


def probe_duration(path: str) -> float:
    ff = get_ffmpeg()
    r = subprocess.run([ff, "-i", path], capture_output=True, text=True)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", r.stderr)
    if not m:
        return 0.0
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))


def synth_crystal_chime(dst_wav: str, sr: int = 48000):
    dur = 0.90
    t = np.linspace(0, dur, int(sr * dur), endpoint=False)
    env1 = np.exp(-t * 9.5) * np.minimum(1.0, t / 0.006)
    s1 = (0.65 * np.sin(2 * math.pi * 1174.66 * t) + 0.25 * np.sin(2 * math.pi * 2349.32 * t)) * env1
    t2 = np.maximum(0.0, t - 0.10)
    env2 = np.where(t >= 0.10, np.exp(-t2 * 6.8) * np.minimum(1.0, t2 / 0.006), 0.0)
    s2 = (0.72 * np.sin(2 * math.pi * 1567.98 * t2) + 0.22 * np.sin(2 * math.pi * 3135.96 * t2)) * env2
    sig = 0.26 * (s1 + s2)
    pcm = np.clip(sig * 32767.0, -32767, 32767).astype(np.int16)
    stereo = np.column_stack([pcm, pcm]).ravel()
    with wave.open(dst_wav, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(stereo.tobytes())


def whisper_audit(mp3_path: str, lang: str) -> dict:
    gk = os.environ.get("GROQ_API_KEY", "").strip()
    if not gk:
        raise RuntimeError("Missing GROQ_API_KEY")
    with open(mp3_path, "rb") as f:
        r = requests.post(
            "https://api.groq.com/openai/v1/audio/transcriptions",
            headers={"Authorization": f"Bearer {gk}"},
            files={"file": (os.path.basename(mp3_path), f, "audio/mpeg")},
            data=[
                ("model", "whisper-large-v3-turbo"),
                ("response_format", "verbose_json"),
                ("timestamp_granularities[]", "segment"),
                ("timestamp_granularities[]", "word"),
                ("language", lang),
            ],
            timeout=60,
        )
    r.raise_for_status()
    return r.json()


def verify_url_audio(wd: dict) -> bool:
    txt = re.sub(r"[\s\-_，。、,\.]+", "", (wd.get("text") or "").lower())
    tail = txt[-28:]
    return ("dev" in tail) and ("dep" not in tail) and ("dent" not in tail)


def normalize_tts_brand_spelling(prompt: str, lang: str) -> str:
    """Ensure English/Korean/Hindi ElevenLabs clearly spells out A-I-L-G-N-S dot dev (never 'aliens')."""
    if lang == "zh":
        return prompt
    s = prompt
    s = re.sub(r"\bAiLGNS\b", "A-I-L-G-N-S", s)
    s = re.sub(r"\bKYC\b", "K-Y-C", s)
    if lang == "en":
        s = re.sub(r"ailgns\s+dot\s+dev", "A-I-L-G-N-S dot dev", s, flags=re.IGNORECASE)
    elif lang == "ko":
        s = re.sub(r"ailgns\s+dot\s+dev", "A-I-L-G-N-S 점 D-E-V", s, flags=re.IGNORECASE)
    elif lang == "hi":
        s = re.sub(r"ailgns\s+dot\s+dev", "A-I-L-G-N-S डॉट D-E-V", s, flags=re.IGNORECASE)
    return s


def splice_zh_studio_outro(vo_raw: str, wd: dict, dst_mp3: str) -> tuple:
    """For zh, automatically splice our broadcast-verified studio outro ('认准官方网址，A I L G N S 点 D E V') so 点 NEVER slurs!"""
    sig_outro = os.path.join(VAULT_DIR, "sig_outro_zh_calm_woman.mp3")
    if not os.path.exists(sig_outro):
        return vo_raw, wd
    # Find start of "认准官方网址"
    cut_t = None
    words = wd.get("words") or []
    for i, w in enumerate(words):
        if "认" in w.get("word", "") and i >= len(words) - 20:
            prev_end = words[i - 1]["end"] if i > 0 else max(0.0, w["start"] - 0.3)
            cut_t = min(w["start"] - 0.08, prev_end + 0.22)
            break
    if not cut_t or cut_t < 8.0:
        return vo_raw, wd

    ff = get_ffmpeg()
    cmd = [
        ff, "-y", "-i", vo_raw, "-i", sig_outro,
        "-filter_complex",
        f"[0:a]atrim=start=0:end={cut_t:.3f},asetpts=PTS-STARTPTS,afade=t=out:st={max(0, cut_t-0.04):.3f}:d=0.04[a0];"
        f"[1:a]asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.04[a1];"
        f"[a0][a1]concat=n=2:v=0:a=1[vo]",
        "-map", "[vo]", "-ar", "44100", "-ac", "1", "-b:a", "256k", dst_mp3,
    ]
    subprocess.run(cmd, check=True, capture_output=True)
    new_wd = whisper_audit(dst_mp3, "zh")
    return dst_mp3, new_wd


def generate_voiceover(topic: dict, lang: str, out_dir: str) -> tuple:
    import fal_client

    sc = topic["scripts"][lang]
    # Compliance check against banned hype words
    low = (sc["vo_prompt"] + " " + " ".join(c[0] for c in sc["cues"])).lower()
    for bad in BANNED_HYPE:
        if bad.lower() in low:
            raise ValueError(f"Compliance block: banned phrase '{bad}' in {topic['id']}/{lang}")

    vo_raw = os.path.join(out_dir, f"vo_{lang}_raw.mp3")
    vo_final = os.path.join(out_dir, f"vo_{lang}.mp3")
    wh_path = os.path.join(out_dir, f"vo_{lang}_whisper.json")

    for attempt in range(1, 3):
        log(f"[Voice] {topic['id']}/{lang} take {attempt}...")
        if lang == "zh":
            res = fal_client.subscribe(
                "fal-ai/minimax/speech-2.8-hd",
                arguments={
                    "prompt": sc["vo_prompt"],
                    "output_format": "url",
                    "language_boost": "Chinese",
                    "pronunciation_dict": {"tone_list": ["点/(dian3)"]},
                    "voice_setting": {"voice_id": "Calm_Woman", "speed": 1.20, "vol": 1.0, "pitch": 0},
                    "audio_setting": {"sample_rate": 44100, "bitrate": 256000, "format": "mp3", "channel": 1},
                },
            )
            download_file(res["audio"]["url"], vo_raw)
            wd0 = whisper_audit(vo_raw, "zh")
            vo_final, wd = splice_zh_studio_outro(vo_raw, wd0, vo_final)
        else:
            txt = normalize_tts_brand_spelling(sc["vo_prompt"], lang)
            res = None
            for ep, args in [
                ("fal-ai/elevenlabs/tts/eleven-v3", {"text": txt, "voice": "Rachel", "stability": 0.5, "speed": 1.06}),
                ("fal-ai/elevenlabs/tts/multilingual-v2", {"text": txt, "voice": "Rachel", "stability": 0.5, "similarity_boost": 0.78}),
            ]:
                try:
                    res = fal_client.subscribe(ep, arguments=args)
                    break
                except Exception as e:
                    log(f"  fallback from {ep}: {e}")
            if not res:
                raise RuntimeError(f"TTS failed for {topic['id']}/{lang}")
            download_file(res["audio"]["url"], vo_final)
            wd = whisper_audit(vo_final, lang)

        with open(wh_path, "w", encoding="utf-8") as wf:
            json.dump(wd, wf, ensure_ascii=False, indent=2)
        ok = verify_url_audio(wd)
        log(f"  Whisper ok={ok} dur={wd.get('duration', 0):.2f}s text={wd.get('text', '')}")
        if ok:
            return vo_final, wd
    raise RuntimeError(f"VO Whisper URL gate failed after 2 attempts for {topic['id']}/{lang}")


def find_url_start_time(wd: dict, lang: str) -> float:
    """Locate the exact timestamp where the final URL callout begins (for frame-accurate Apple end-card reveal)."""
    dur = float(wd.get("duration") or 20.0)
    words = wd.get("words") or []
    segs = wd.get("segments") or []

    # First search near the last 5.5s for "visit" / "ailgns" / "공식" / "आधिकारिक" / "认准"
    markers = {
        "zh": ("认", "官", "ail", "a"),
        "en": ("visit", "ailgns", "a"),
        "ko": ("공식", "ailgns", "a"),
        "hi": ("आधिकारिक", "site", "ailgns", "a"),
    }.get(lang, ("ailgns",))

    # Prefer the exact start of the final URL sentence (last 5.5s)
    tail_cut = max(8.0, dur - 5.5)
    for w in words:
        st = float(w.get("start", 0))
        wt = (w.get("word") or "").strip().lower()
        if st >= tail_cut and any(m in wt for m in markers[:2]):
            return st
    # Fallback: find last occurrence of "ail" or "dev" - 1.5s
    for w in reversed(words):
        wt = (w.get("word") or "").strip().lower()
        if "ail" in wt or "dev" in wt:
            return max(tail_cut, float(w.get("start", dur - 2.8)) - 0.6)
    if segs:
        return float(segs[-1].get("start", dur - 3.0))
    return max(12.0, dur - 3.2)


def find_domain_word_time(wd: dict, url_sentence_start: float) -> float:
    """Locate exact start of 'ailgns.dev' itself (after '认准官方网址' / 'Visit' / '공식 사이트' / 'आधिकारिक साइट')."""
    dur = float(wd.get("duration") or 20.0)
    words = wd.get("words") or []
    for w in words:
        st = float(w.get("start", 0))
        wt = re.sub(r"[^a-z]", "", (w.get("word") or "").lower())
        if st >= url_sentence_start - 0.1 and (wt.startswith("ail") or wt == "a"):
            return st
    return min(dur - 1.5, url_sentence_start + 0.95)


def align_cues_to_whisper(cues: list, wd: dict, off: float, lang: str, url_sentence_start: float, domain_start: float):
    """
    Map catalog.py's proofread clean cues cleanly onto real Whisper speech span [speech_start, domain_start],
    NEVER overlapping, NEVER lingering past end-card reveal, zero punctuation clutter!
    """
    words = wd.get("words") or []
    speech_start = float(words[0]["start"]) if words else 0.05

    # Drop the final "Visit ailgns.dev" cue from bottom captions (because our giant Apple end-card displays https://ailgns.dev!)
    body_cues = []
    outro_lead_cue = None
    for txt, hl in cues:
        low = txt.lower()
        if "ailgns.dev" in low:
            # Keep prefix like "认准官方网址" / "공식 사이트" / "आधिकारिक साइट" only if clearly separate before domain
            continue
        if txt in ("认准官方网址",):
            outro_lead_cue = (txt, hl)
            continue
        body_cues.append((txt, hl))

    # Measure speech time window before url_sentence_start
    body_end = max(speech_start + 4.0, url_sentence_start - 0.25)
    # Use actual Whisper silence gaps > 0.24s inside [speech_start, body_end] to snap cue boundaries naturally!
    gaps = []
    for i in range(len(words) - 1):
        e0 = float(words[i]["end"])
        s1 = float(words[i + 1]["start"])
        if speech_start + 0.4 < e0 < body_end - 0.4 and (s1 - e0) >= 0.20:
            gaps.append((e0, s1, (e0 + s1) / 2.0))

    # Proportional target boundaries by cue visual/spoken character weight
    weights = [max(4, len(re.sub(r"[\s·]+", "", c[0]))) for c in body_cues]
    total_w = float(sum(weights) or 1)
    span = body_end - speech_start

    bounds = [speech_start]
    acc = 0.0
    for w_val in weights[:-1]:
        acc += w_val
        target = speech_start + span * (acc / total_w)
        # Snap to nearest real Whisper pause within +/- 1.1s if available
        best_g = None
        best_d = 1.10
        for g in gaps:
            d = abs(g[2] - target)
            if d < best_d and g[2] > bounds[-1] + 0.75:
                best_d = d
                best_g = g
        bounds.append(best_g[2] if best_g else target)
    bounds.append(body_end)

    timed = []
    for idx, (txt, hl) in enumerate(body_cues):
        st = bounds[idx] + off
        en = bounds[idx + 1] + off - 0.06
        if en <= st + 0.4:
            en = st + 0.5
        timed.append((f"c{idx+1}", txt, hl, st, en, False))

    if outro_lead_cue:
        st_l = url_sentence_start + off
        en_l = max(st_l + 0.85, domain_start + off - 0.15)
        timed.append(("c_lead", outro_lead_cue[0], outro_lead_cue[1], st_l, en_l, True))

    return timed


def make_caption_png(path: str, text: str, lang: str, highlight: str = "", light_bg: bool = False):
    """Minimalist Apple cinema subtitle in social safe zone (y=1474, auto-scales & supports mixed Hindi+Latin)."""
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    tmp = ImageDraw.Draw(canvas)

    size = 46 if lang == "zh" else (42 if lang == "ko" else 40)
    pri_f, lat_f = load_font_pair(lang, size, bold=True)
    tw, th = measure_mixed(tmp, text, lang, pri_f, lat_f)
    while tw > 920 and size > 28:
        size -= 2
        pri_f, lat_f = load_font_pair(lang, size, bold=True)
        tw, th = measure_mixed(tmp, text, lang, pri_f, lat_f)

    x1 = (W - tw) // 2
    y_top = 1474
    y_base = y_top + int(size * 0.92)

    pad_x, pad_y = 36, 20
    scrim = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(scrim)
    fill_scrim = (30, 17, 72, 188) if light_bg else (10, 6, 26, 160)
    sd.rounded_rectangle((x1 - pad_x, y_top - pad_y, x1 + tw + pad_x, y_top + max(th, size) + pad_y + 6), radius=34, fill=fill_scrim)
    scrim = scrim.filter(ImageFilter.GaussianBlur(radius=6))
    canvas.alpha_composite(scrim)

    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_mixed(ImageDraw.Draw(shadow), x1, y_base + 3, text, lang, pri_f, lat_f, (6, 3, 18, 220))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=5))
    canvas.alpha_composite(shadow)

    td = ImageDraw.Draw(canvas)
    if highlight and highlight in text:
        pre, mid, post = text.partition(highlight)
        cx = x1
        for seg, col in ((pre, (255, 255, 255, 255)), (mid, (253, 224, 71, 255)), (post, (255, 255, 255, 255))):
            if not seg:
                continue
            cx = draw_mixed(td, int(round(cx)), y_base, seg, lang, pri_f, lat_f, col, stroke_width=1, stroke_fill=(10, 6, 24, 145))
    else:
        draw_mixed(td, x1, y_base, text, lang, pri_f, lat_f, (255, 255, 255, 255), stroke_width=1, stroke_fill=(10, 6, 24, 145))

    canvas.save(path)


def make_endcard_png(path: str, topic: dict, lang: str):
    """Architectural Apple gallery brand lockup localized for zh/en/ko/hi."""
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)

    brand_txt = topic["end_brand"].get(lang) or topic["end_brand"]["en"]
    sub_txt = topic["end_sub"].get(lang) or topic["end_sub"]["en"]

    b_sz = 62 if lang == "zh" else 52
    bp, bl = load_font_pair(lang, b_sz, bold=True)
    bw, _ = measure_mixed(d, brand_txt, lang, bp, bl)
    while bw > 920 and b_sz > 36:
        b_sz -= 2
        bp, bl = load_font_pair(lang, b_sz, bold=True)
        bw, _ = measure_mixed(d, brand_txt, lang, bp, bl)
    draw_mixed(d, (W - bw) // 2, 1206, brand_txt, lang, bp, bl, (30, 17, 72, 255))

    pill_w, pill_h = 540, 86
    px0 = (W - pill_w) // 2
    py0 = 1254

    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((px0, py0 + 10, px0 + pill_w, py0 + pill_h + 10), radius=43, fill=(91, 33, 182, 82))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=16))
    canvas.alpha_composite(sh)

    grad = Image.new("RGBA", (pill_w, pill_h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for x in range(pill_w):
        t = x / max(1, pill_w - 1)
        gd.line([(x, 0), (x, pill_h)], fill=(int(59 + 80 * t), int(72 - 27 * t), int(238 - 6 * t), 255))
    mask = Image.new("L", (pill_w, pill_h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, pill_w - 1, pill_h - 1), radius=43, fill=255)
    canvas.paste(grad, (px0, py0), mask)

    rim = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(rim).rounded_rectangle((px0 + 1, py0 + 1, px0 + pill_w - 1, py0 + pill_h - 1), radius=42, outline=(255, 255, 255, 115), width=2)
    canvas.alpha_composite(rim)

    d2 = ImageDraw.Draw(canvas)
    _, f_url = load_font_pair("en", 42, bold=True)
    url_txt = "https://ailgns.dev"
    ub = d2.textbbox((0, 0), url_txt, font=f_url)
    uw, uh = ub[2] - ub[0], ub[3] - ub[1]
    d2.text(((W - uw) // 2, py0 + (pill_h - uh) // 2 - ub[1] - 1), url_txt, font=f_url, fill=(255, 255, 255, 255))

    s_sz = 30 if lang == "zh" else 27
    sp, sl = load_font_pair(lang, s_sz, bold=False)
    sw, _ = measure_mixed(d2, sub_txt, lang, sp, sl)
    while sw > 940 and s_sz > 20:
        s_sz -= 1
        sp, sl = load_font_pair(lang, s_sz, bold=False)
        sw, _ = measure_mixed(d2, sub_txt, lang, sp, sl)
    draw_mixed(d2, (W - sw) // 2, 1412, sub_txt, lang, sp, sl, (74, 58, 122, 245))

    canvas.save(path)


def build_titanium_iphone_template(body_w=628, body_h=1292, bezel=16):
    pad = 80
    cw, ch = body_w + pad * 2, body_h + pad * 2
    ox, oy = pad, pad
    scr_w, scr_h = body_w - bezel * 2, body_h - bezel * 2
    sx, sy = ox + bezel, oy + bezel
    r_outer, r_inner = 90, 74

    shadow = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle((ox + 10, oy + 28, ox + body_w + 10, oy + body_h + 28), radius=r_outer, fill=(8, 4, 24, 155))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=34))
    ImageDraw.Draw(shadow).rounded_rectangle((ox + 2, oy + 10, ox + body_w + 2, oy + body_h + 10), radius=r_outer, fill=(10, 5, 28, 95))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=12))

    chassis = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    cd = ImageDraw.Draw(chassis)
    for by0, bh in [(oy + 215, 50), (oy + 305, 96), (oy + 425, 96)]:
        cd.rounded_rectangle((ox - 5, by0, ox + 4, by0 + bh), radius=3, fill=(208, 202, 194, 255))
    cd.rounded_rectangle((ox + body_w - 4, oy + 345, ox + body_w + 5, oy + 495), radius=3, fill=(182, 176, 168, 255))

    yy, xx = np.mgrid[0:body_h, 0:body_w]
    u = xx / float(body_w)
    v = yy / float(body_h)
    lum = np.clip(0.72 + 0.24 * np.cos((u * 1.4 + v * 0.45 - 0.25) * math.pi) + 0.08 * np.sin((u * 5.0) * math.pi), 0.35, 1.0)
    metal = Image.fromarray(np.dstack([
        np.clip(lum * 238, 0, 255).astype(np.uint8),
        np.clip(lum * 232, 0, 255).astype(np.uint8),
        np.clip(lum * 224, 0, 255).astype(np.uint8),
        np.full((body_h, body_w), 255, dtype=np.uint8),
    ]), "RGBA")

    outer_mask = Image.new("L", (body_w, body_h), 0)
    ImageDraw.Draw(outer_mask).rounded_rectangle((0, 0, body_w - 1, body_h - 1), radius=r_outer, fill=255)
    chassis.paste(metal, (ox, oy), outer_mask)

    rim = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    rd = ImageDraw.Draw(rim)
    rd.rounded_rectangle((ox + 1, oy + 1, ox + body_w - 2, oy + body_h - 2), radius=r_outer - 1, outline=(255, 252, 246, 195), width=2)
    rd.rounded_rectangle((ox + 6, oy + 6, ox + body_w - 7, oy + body_h - 7), radius=r_outer - 6, fill=(10, 10, 14, 255))
    rd.rounded_rectangle((ox + 7, oy + 7, ox + body_w - 8, oy + body_h - 8), radius=r_outer - 7, outline=(255, 255, 255, 42), width=1)
    chassis.alpha_composite(rim)
    base_phone = Image.alpha_composite(shadow, chassis)

    scr_mask = Image.new("L", (scr_w, scr_h), 0)
    ImageDraw.Draw(scr_mask).rounded_rectangle((0, 0, scr_w - 1, scr_h - 1), radius=r_inner, fill=255)

    ios_ov = Image.new("RGBA", (scr_w, scr_h), (0, 0, 0, 0))
    idraw = ImageDraw.Draw(ios_ov)
    idraw.rectangle((0, 0, scr_w, 86), fill=(247, 245, 254, 248))
    idraw.line([(0, 86), (scr_w, 86)], fill=(228, 223, 245, 180), width=1)

    di_w, di_h = 172, 46
    di_x, di_y = (scr_w - di_w) // 2, 20
    idraw.rounded_rectangle((di_x, di_y, di_x + di_w, di_y + di_h), radius=23, fill=(8, 8, 12, 255))
    idraw.ellipse((di_x + di_w - 34, di_y + 13, di_x + di_w - 14, di_y + 33), fill=(22, 26, 48, 255))
    idraw.ellipse((di_x + di_w - 28, di_y + 18, di_x + di_w - 20, di_y + 26), fill=(68, 84, 150, 220))

    _, f_time = load_font_pair("en", 25, bold=True)
    idraw.text((46, 30), "9:41", font=f_time, fill=(24, 18, 48, 255))
    rx = scr_w - 152
    for i, bh in enumerate([8, 12, 16, 20]):
        bx = rx + i * 7
        idraw.rounded_rectangle((bx, 50 - bh, bx + 4, 50), radius=1, fill=(24, 18, 48, 255))
    _, f_5g = load_font_pair("en", 18, bold=True)
    idraw.text((rx + 36, 33), "5G", font=f_5g, fill=(24, 18, 48, 255))
    bat_x, bat_y = rx + 72, 33
    idraw.rounded_rectangle((bat_x, bat_y, bat_x + 38, bat_y + 18), radius=5, outline=(24, 18, 48, 220), width=2)
    idraw.rounded_rectangle((bat_x + 3, bat_y + 3, bat_x + 33, bat_y + 15), radius=3, fill=(24, 18, 48, 255))
    idraw.rounded_rectangle((bat_x + 40, bat_y + 5, bat_x + 43, bat_y + 13), radius=1, fill=(24, 18, 48, 200))

    hw, hh = 204, 8
    idraw.rounded_rectangle(((scr_w - hw) // 2, scr_h - 22, (scr_w + hw) // 2, scr_h - 22 + hh), radius=4, fill=(32, 24, 62, 160))
    edge_ov = Image.new("RGBA", (scr_w, scr_h), (0, 0, 0, 0))
    ImageDraw.Draw(edge_ov).rounded_rectangle((0, 0, scr_w - 1, scr_h - 1), radius=r_inner, outline=(0, 0, 0, 60), width=3)
    ios_ov.alpha_composite(edge_ov)

    return {"base": base_phone, "cw": cw, "ch": ch, "sx": sx, "sy": sy, "scr_w": scr_w, "scr_h": scr_h, "scr_mask": scr_mask, "ios_ov": ios_ov}


def resolve_ui_asset(topic_id: str, lang: str) -> tuple:
    """Return (ui_png_path, cta_xy) using native lang UI (hi cleanly uses en global UI)."""
    ui_lang = lang if lang in ("zh", "en", "ko") else "en"
    meta_path = os.path.join(UI_CACHE_DIR, "ui_meta.json")
    meta = json.load(open(meta_path, "r", encoding="utf-8")) if os.path.exists(meta_path) else {}
    info = (meta.get(topic_id) or {}).get(ui_lang) or (meta.get(topic_id) or {}).get("zh") or {}
    png_path = os.path.join(UI_CACHE_DIR, info.get("file", f"{topic_id}/{ui_lang}_full.png"))
    if not os.path.exists(png_path):
        png_path = os.path.join(UI_CACHE_DIR, f"{topic_id}/zh_full.png")
    cta_xy = info.get("cta_xy") or [390, 1120]
    return png_path, cta_xy


def render_act2_iphone(dst_mp4: str, ui_png: str, cta_xy: list, dur: float, tpl: dict, hero_jpg: str = "") -> float:
    """Render Act 2 Apple-Keynote 3D Titanium iPhone showcase; returns exact local tap_time."""
    t0 = time.time()
    ff = get_ffmpeg()
    n_frames = int(round(dur * FPS))

    hero_src = hero_jpg if (hero_jpg and os.path.exists(hero_jpg)) else HERO_JPG
    hero = Image.open(hero_src).convert("RGB")
    bg_hi = hero.resize((1240, 2204), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(radius=42))
    bg_arr = np.asarray(bg_hi, dtype=np.float32)
    yy, xx = np.mgrid[0:bg_hi.height, 0:bg_hi.width]
    nx = (xx - bg_hi.width * 0.5) / (bg_hi.width * 0.5)
    ny = (yy - bg_hi.height * 0.45) / (bg_hi.height * 0.55)
    vig = np.clip(1.0 - 0.48 * (nx * nx + ny * ny), 0.32, 1.0)[..., None]
    bg_hi = Image.fromarray(np.clip(bg_arr * np.array([0.52, 0.48, 0.62], dtype=np.float32) * vig, 0, 255).astype(np.uint8), "RGB")

    rng = np.random.default_rng(42)
    orbs = [
        (rng.uniform(60, W - 60), rng.uniform(100, H - 100), rng.uniform(28, 95),
         rng.uniform(-6, 6), rng.uniform(-18, -6),
         (255, 214, 150) if rng.random() < 0.55 else (168, 130, 255), rng.uniform(18, 42))
        for _ in range(14)
    ]

    scr_w, scr_h = tpl["scr_w"], tpl["scr_h"]
    status_h = 86
    view_h = scr_h - status_h

    ui_raw = Image.open(ui_png).convert("RGB")
    scale_ui = scr_w / float(ui_raw.width)
    ui_h_scaled = int(round(ui_raw.height * scale_ui))
    ui_scaled = ui_raw.resize((scr_w, ui_h_scaled), Image.Resampling.LANCZOS)
    max_y_orig = max(0.0, (ui_h_scaled - view_h) / scale_ui)

    # Smart scroll choreography centered around this topic's real CTA button!
    btn_x_orig, btn_y_orig = float(cta_xy[0]), float(cta_xy[1])
    target_tap_scroll = max(0.0, min(max_y_orig, btn_y_orig - 440.0))
    mid_scroll = min(max_y_orig, max(target_tap_scroll, 760.0))
    deep_scroll = min(max_y_orig, mid_scroll + 520.0)
    tap_local_t = max(2.5, dur - 1.45)

    glare_w = scr_w + scr_h
    glare_strip = Image.new("RGBA", (glare_w, scr_h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glare_strip)
    gd.polygon([(320, 0), (490, 0), (190, scr_h), (20, scr_h)], fill=(255, 255, 255, 42))
    gd.polygon([(520, 0), (575, 0), (275, scr_h), (220, scr_h)], fill=(255, 255, 255, 22))
    glare_strip = glare_strip.filter(ImageFilter.GaussianBlur(radius=24))

    cmd = [
        ff, "-y", "-f", "rawvideo", "-vcodec", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
        "-crf", "14", "-preset", "fast", dst_mp4,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)

    p1 = dur * 0.24
    p2 = dur * 0.50
    p3 = dur * 0.72
    p4 = tap_local_t - 0.10

    for f in range(n_frames):
        t = f / float(FPS)
        prog = t / max(0.01, dur)

        zoom_bg = 1.0 + 0.065 * prog
        crop_w, crop_h = int(W / zoom_bg), int(H / zoom_bg)
        cx_bg = int(bg_hi.width * 0.5 + math.sin(prog * math.pi) * 24)
        cy_bg = int(bg_hi.height * 0.5 - prog * 28)
        x0 = max(0, min(bg_hi.width - crop_w, cx_bg - crop_w // 2))
        y0 = max(0, min(bg_hi.height - crop_h, cy_bg - crop_h // 2))
        frame = bg_hi.crop((x0, y0, x0 + crop_w, y0 + crop_h)).resize((W, H), Image.Resampling.BILINEAR).convert("RGBA")

        bokeh_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        bd = ImageDraw.Draw(bokeh_layer)
        for ox, oy, rad, vx, vy, col, al in orbs:
            px = (ox + vx * t) % (W + 120) - 60
            py = (oy + vy * t) % (H + 120) - 60
            a_int = int(al * (0.8 + 0.2 * math.sin(t * 1.8 + ox)))
            bd.ellipse((px - rad, py - rad, px + rad, py + rad), fill=(col[0], col[1], col[2], a_int))
        frame.alpha_composite(bokeh_layer.filter(ImageFilter.GaussianBlur(radius=18)))

        if t < p1:
            y_orig = 36.0 * ease_in_out_cubic(t / max(0.01, p1))
        elif t < p2:
            y_orig = 36.0 + (mid_scroll - 36.0) * ease_in_out_cubic((t - p1) / max(0.01, p2 - p1))
        elif t < p3:
            y_orig = mid_scroll + (deep_scroll - mid_scroll) * ease_in_out_cubic((t - p2) / max(0.01, p3 - p2))
        elif t < p4:
            y_orig = deep_scroll + (target_tap_scroll - deep_scroll) * ease_in_out_cubic((t - p3) / max(0.01, p4 - p3))
        else:
            y_orig = target_tap_scroll

        sy_px = max(0, min(max(0, ui_h_scaled - view_h), int(round(y_orig * scale_ui))))
        scr = Image.new("RGBA", (scr_w, scr_h), (247, 245, 254, 255))
        scr.paste(ui_scaled.crop((0, sy_px, scr_w, min(ui_h_scaled, sy_px + view_h))), (0, status_h))

        if t >= tap_local_t:
            dt = t - tap_local_t
            bx = int(round(btn_x_orig * scale_ui))
            by = int(round(status_h + (btn_y_orig - y_orig) * scale_ui))
            bx = max(80, min(scr_w - 80, bx))
            by = max(180, min(scr_h - 140, by))
            rip = Image.new("RGBA", (scr_w, scr_h), (0, 0, 0, 0))
            rd = ImageDraw.Draw(rip)
            glow_a = int(200 * math.exp(-dt * 2.8))
            if glow_a > 4:
                gr = int(45 + 140 * ease_out_cubic(min(1.0, dt / 0.55)))
                rd.ellipse((bx - gr, by - gr, bx + gr, by + gr), fill=(253, 224, 120, glow_a // 2))
                gr2 = int(22 + 95 * ease_out_cubic(min(1.0, dt / 0.45)))
                rd.ellipse((bx - gr2, by - gr2, bx + gr2, by + gr2), fill=(167, 139, 250, glow_a))
            for delay, max_r, col in [(0.0, 175, (253, 224, 71)), (0.09, 235, (139, 92, 246)), (0.18, 300, (255, 255, 255))]:
                if dt >= delay:
                    ru = min(1.0, (dt - delay) / 0.65)
                    rr = int(16 + max_r * ease_out_cubic(ru))
                    ra = int(245 * (1.0 - ru) ** 1.4)
                    if ra > 4:
                        rd.ellipse((bx - rr, by - rr, bx + rr, by + rr), outline=(col[0], col[1], col[2], ra), width=max(2, int(6 * (1 - ru * 0.6))))
            if dt < 0.25:
                rd.ellipse((bx - 16, by - 16, bx + 16, by + 16), fill=(255, 255, 255, int(230 * (1.0 - dt / 0.25))))
            scr.alpha_composite(rip.filter(ImageFilter.GaussianBlur(radius=2)))

        scr.alpha_composite(tpl["ios_ov"])

        for sw_st, sw_dur in [(dur * 0.12, 1.8), (dur * 0.56, 1.8)]:
            if sw_st <= t <= sw_st + sw_dur:
                su = (t - sw_st) / sw_dur
                shift = int((1.0 - su) * (glare_w - scr_w))
                scr.alpha_composite(glare_strip.crop((shift, 0, shift + scr_w, scr_h)))

        phone = tpl["base"].copy()
        phone.paste(scr, (tpl["sx"], tpl["sy"]), tpl["scr_mask"])

        if t < 0.85:
            eu = ease_out_quart(t / 0.85)
            p_scale = 0.90 + 0.06 * eu
            y_slide = (1.0 - eu) * 85.0
            p_alpha = min(1.0, t / 0.35)
        else:
            p_scale = 0.96 + 0.085 * ((t - 0.85) / max(0.1, dur - 0.85))
            y_slide = math.sin((t - 0.85) * 1.45) * 5.0
            p_alpha = 1.0

        nw, nh = int(round(tpl["cw"] * p_scale)), int(round(tpl["ch"] * p_scale))
        phone_s = phone.resize((nw, nh), Image.Resampling.BILINEAR)
        if p_alpha < 0.999:
            phone_s.putalpha(phone_s.getchannel("A").point(lambda p: int(p * p_alpha)))
        frame.alpha_composite(phone_s, ((W - nw) // 2, int(round(765 - nh / 2 + y_slide))))

        if t >= dur - 0.95:
            fu = ease_in_out_cubic((t - (dur - 0.95)) / 0.95)
            flare = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            fd = ImageDraw.Draw(flare)
            fx = int(W * 0.44 + (W * 0.50 - W * 0.44) * fu)
            fy = int(680 + (960 - 680) * fu)
            fa = int(170 * fu * (1.0 - 0.25 * fu))
            fr = int(120 + 820 * fu)
            fd.ellipse((fx - fr, fy - fr, fx + fr, fy + fr), fill=(148, 108, 246, fa))
            fr2 = int(60 + 480 * fu)
            fd.ellipse((fx - fr2, fy - fr2, fx + fr2, fy + fr2), fill=(253, 224, 145, int(fa * 0.85)))
            frame.alpha_composite(flare.filter(ImageFilter.GaussianBlur(radius=65)))

        proc.stdin.write(frame.convert("RGB").tobytes())

    proc.stdin.close()
    err = proc.stderr.read().decode("utf-8", errors="ignore")
    if proc.wait() != 0:
        raise RuntimeError(f"Act 2 FFmpeg error:\n{err[-2000:]}")
    log(f"Rendered Act 2 ({n_frames}f, {dur:.2f}s) in {time.time()-t0:.1f}s")
    return tap_local_t


def make_localized_cover(dst_jpg: str, topic_id: str, lang: str, ui_png: str, cta_xy: list, tpl: dict, hero_jpg: str = ""):
    """Render ¥0 magazine-grade 1080x1920 localized vertical cover poster."""
    hero_src = hero_jpg if (hero_jpg and os.path.exists(hero_jpg)) else HERO_JPG
    hero = Image.open(hero_src).convert("RGB").resize((W, H), Image.Resampling.LANCZOS)
    canvas = hero.convert("RGBA")

    arr = np.zeros((H, W, 4), dtype=np.uint8)
    for y in range(0, 560):
        arr[y, :, :] = [14, 9, 34, int(170 * ((1.0 - y / 560.0) ** 1.45))]
    for y in range(1220, H):
        u = (y - 1220) / float(H - 1220)
        arr[y, :, :] = [12, 8, 30, int(222 * (u ** 1.3))]
    canvas.alpha_composite(Image.fromarray(arr, "RGBA"))

    # Tilted 3D Titanium mini iPhone peeking cleanly lower-right
    scr_w, scr_h = tpl["scr_w"], tpl["scr_h"]
    status_h = 86
    ui_raw = Image.open(ui_png).convert("RGB")
    sc = scr_w / float(ui_raw.width)
    ui_s = ui_raw.resize((scr_w, int(round(ui_raw.height * sc))), Image.Resampling.LANCZOS)
    max_sy = max(0, ui_s.height - (scr_h - status_h))
    sy_crop = max(0, min(max_sy, int(round(max(0, cta_xy[1] - 460) * sc))))
    scr = Image.new("RGBA", (scr_w, scr_h), (247, 245, 254, 255))
    scr.paste(ui_s.crop((0, sy_crop, scr_w, min(ui_s.height, sy_crop + (scr_h - status_h)))), (0, status_h))
    scr.alpha_composite(tpl["ios_ov"])
    phone = tpl["base"].copy()
    phone.paste(scr, (tpl["sx"], tpl["sy"]), tpl["scr_mask"])
    phone_rot = phone.resize((int(tpl["cw"] * 0.50), int(tpl["ch"] * 0.50)), Image.Resampling.LANCZOS).rotate(9, resample=Image.Resampling.BICUBIC, expand=True)
    canvas.alpha_composite(phone_rot, (W - phone_rot.width + 42, H - phone_rot.height + 70))

    tag_txt, h1_txt, h2_txt, bullets = (COVER_COPY.get(topic_id) or COVER_COPY["perp_anubis"]).get(lang) or COVER_COPY["perp_anubis"]["en"]

    # Top frosted glass badge (composited properly on RGBA layer)
    tp, tl = load_font_pair(lang, 28, bold=True)
    tmp_d = ImageDraw.Draw(canvas)
    tw, th = measure_mixed(tmp_d, tag_txt, lang, tp, tl)
    bx0, by0 = 64, 92
    badge_ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    bd = ImageDraw.Draw(badge_ov)
    bd.rounded_rectangle((bx0, by0, bx0 + tw + 48, by0 + max(th, 32) + 28), radius=30, fill=(24, 16, 56, 160), outline=(255, 255, 255, 130), width=2)
    draw_mixed(bd, bx0 + 24, by0 + 42, tag_txt, lang, tp, tl, (255, 255, 255, 255))
    canvas.alpha_composite(badge_ov)

    # Auto-sized bold editorial headlines (never clipping right edge)
    h1_sz = 96 if lang == "zh" else 82
    h1p, h1l = load_font_pair(lang, h1_sz, bold=True)
    while measure_mixed(tmp_d, h1_txt, lang, h1p, h1l)[0] > 940 and h1_sz > 54:
        h1_sz -= 4
        h1p, h1l = load_font_pair(lang, h1_sz, bold=True)
    h2_sz = 70 if lang == "zh" else 60
    h2p, h2l = load_font_pair(lang, h2_sz, bold=True)
    while measure_mixed(tmp_d, h2_txt, lang, h2p, h2l)[0] > 940 and h2_sz > 40:
        h2_sz -= 3
        h2p, h2l = load_font_pair(lang, h2_sz, bold=True)

    sh_txt = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh_txt)
    draw_mixed(sd, 64, 276, h1_txt, lang, h1p, h1l, (8, 4, 24, 215))
    draw_mixed(sd, 64, 382, h2_txt, lang, h2p, h2l, (8, 4, 24, 215))
    canvas.alpha_composite(sh_txt.filter(ImageFilter.GaussianBlur(radius=12)))

    d = ImageDraw.Draw(canvas)
    draw_mixed(d, 64, 272, h1_txt, lang, h1p, h1l, (255, 255, 255, 255))
    draw_mixed(d, 64, 378, h2_txt, lang, h2p, h2l, (253, 224, 71, 255))

    # Lower-left bullets (max width ~540px so zero overlap with tilted lower-right phone!)
    b_sz = 30 if lang == "zh" else 26
    bp, bl = load_font_pair(lang, b_sz, bold=True)
    for line in bullets:
        while measure_mixed(d, line, lang, bp, bl)[0] > 530 and b_sz > 19:
            b_sz -= 1
            bp, bl = load_font_pair(lang, b_sz, bold=True)
    by = 1528
    for line in bullets:
        cx, cy = 76, by - 9
        d.polygon([(cx, cy - 9), (cx + 9, cy), (cx, cy + 9), (cx - 9, cy)], fill=(253, 224, 71, 255))
        draw_mixed(d, 102, by, line, lang, bp, bl, (250, 248, 255, 255))
        by += 54

    # Glowing violet URL pill
    pill_w, pill_h = 468, 76
    px0, py0 = 64, 1672
    grad = Image.new("RGBA", (pill_w, pill_h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for x in range(pill_w):
        t = x / max(1, pill_w - 1)
        gd.line([(x, 0), (x, pill_h)], fill=(int(59 + 80 * t), int(72 - 27 * t), int(238 - 6 * t), 255))
    pmask = Image.new("L", (pill_w, pill_h), 0)
    ImageDraw.Draw(pmask).rounded_rectangle((0, 0, pill_w - 1, pill_h - 1), radius=38, fill=255)
    canvas.paste(grad, (px0, py0), pmask)
    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle((px0 + 1, py0 + 1, px0 + pill_w - 1, py0 + pill_h - 1), radius=37, outline=(255, 255, 255, 130), width=2)
    _, f_u = load_font_pair("en", 36, bold=True)
    ut = "https://ailgns.dev"
    ub = d.textbbox((0, 0), ut, font=f_u)
    d.text((px0 + (pill_w - (ub[2] - ub[0])) // 2, py0 + (pill_h - (ub[3] - ub[1])) // 2 - ub[1] - 1), ut, font=f_u, fill=(255, 255, 255, 255))

    canvas.convert("RGB").save(dst_jpg, quality=93)
    log(f"Rendered ¥0 Cover -> {dst_jpg}")


def pick_intro_clip(topic_id: str, lang: str, explicit_intro: str = "") -> str:
    if explicit_intro:
        p = explicit_intro if os.path.isabs(explicit_intro) else os.path.join(VAULT_DIR, explicit_intro)
        if os.path.exists(p):
            return p
    clips = sorted([os.path.join(VAULT_DIR, f) for f in os.listdir(VAULT_DIR) if f.startswith("intro_") and f.endswith(".mp4")])
    if not clips:
        raise FileNotFoundError(f"No intro_*.mp4 clips in {VAULT_DIR}")
    idx = int(hashlib.md5(f"{topic_id}:{lang}".encode()).hexdigest(), 16) % len(clips)
    return clips[idx]


def produce_video(
    topic_id: str,
    lang: str,
    out_dir: str,
    vo_mp3: str = "",
    whisper_json: str = "",
    intro_clip: str = "",
    hero_jpg: str = "",
    fresh_model: bool = False,
) -> dict:
    import concurrent.futures

    t_start = time.time()
    os.makedirs(out_dir, exist_ok=True)
    ov_dir = os.path.join(out_dir, "overlays")
    os.makedirs(ov_dir, exist_ok=True)
    topic = get_topic(topic_id)
    ff = get_ffmpeg()

    # 1. Run Voiceover + (optional) Fresh One-Time Localized Model in parallel!
    persona_meta = None
    if fresh_model and not intro_clip:
        from persona_cast import generate_fresh_model
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
            f_model = ex.submit(generate_fresh_model, lang, out_dir)
            if vo_mp3 and whisper_json and os.path.exists(vo_mp3) and os.path.exists(whisper_json):
                wd = json.load(open(whisper_json, "r", encoding="utf-8"))
                vo_path = vo_mp3
                f_vo = None
            else:
                f_vo = ex.submit(generate_voiceover, topic, lang, out_dir)
            persona_meta = f_model.result()
            intro_clip = persona_meta["intro_mp4"]
            hero_jpg = persona_meta["portrait_path"]
            if f_vo is not None:
                vo_path, wd = f_vo.result()
    else:
        if vo_mp3 and whisper_json and os.path.exists(vo_mp3) and os.path.exists(whisper_json):
            wd = json.load(open(whisper_json, "r", encoding="utf-8"))
            vo_path = vo_mp3
            log(f"Reusing pre-verified VO: {vo_path} ({wd.get('duration', 0):.2f}s)")
        else:
            vo_path, wd = generate_voiceover(topic, lang, out_dir)

    vo_dur = float(wd.get("duration") or probe_duration(vo_path) or 21.0)
    vo_delay_ms = 200
    off = vo_delay_ms / 1000.0
    total_dur = round(max(19.5, vo_dur + off + 0.85), 2)

    # 2. Dynamic Beat Alignment (guarantees Apple white gallery arrives ON BEAT right as 'ailgns.dev' starts!)
    url_sent_start = find_url_start_time(wd, lang)
    domain_start = find_domain_word_time(wd, url_sent_start)
    # In outro_3d_helix_gallery_1080p.mp4, white Apple gallery locks in cleanly at local t=6.20s
    act1_dur = 5.05
    xfade1 = 0.35
    xfade2 = 0.45
    act2_start = round(act1_dur - xfade1, 2)  # 4.70s
    # Align outro local t=6.20s to global (domain_start + off - 0.15s)
    desired_act3_start = round((domain_start + off - 0.15) - 6.20, 2)
    act3_start = max(11.40, min(total_dur - 7.40, desired_act3_start))
    act2_dur = round((act3_start + xfade2) - act2_start, 2)
    act3_dur = round(total_dur - act3_start, 2)
    endcard_start = round(max(act3_start + 6.10, domain_start + off - 0.25), 2)
    log(f"Timeline ({total_dur:.2f}s): Act1=0..{act1_dur}s | Act2={act2_start}..{act2_start+act2_dur:.2f}s ({act2_dur}s) | Act3+4={act3_start}..{total_dur}s ({act3_dur}s) | EndCard@{endcard_start}s")

    # 3. Render Act 2 (3D Silver-Titanium iPhone live localized UI with matching fresh-model room bokeh!)
    tpl = build_titanium_iphone_template(body_w=628, body_h=1292, bezel=16)
    ui_png, cta_xy = resolve_ui_asset(topic_id, lang)
    act2_mp4 = os.path.join(out_dir, "act2_iphone.mp4")
    tap_local_t = render_act2_iphone(act2_mp4, ui_png, cta_xy, act2_dur, tpl, hero_jpg=hero_jpg)
    tap_global_ms = int(round((act2_start + tap_local_t) * 1000))

    # 4. Stitch Act 1 (Vault Heroine) + Act 2 (3D iPhone) + Act 3+4 (Vault 3D Helix + Apple Gallery)
    act1_src = pick_intro_clip(topic_id, lang, intro_clip)
    outro_vault = os.path.join(VAULT_DIR, "outro_3d_helix_gallery_1080p.mp4")
    stitched_mp4 = os.path.join(out_dir, "master_visual.mp4")
    log(f"Using vault intro: {os.path.basename(act1_src)} | UI: {os.path.basename(os.path.dirname(ui_png))}/{os.path.basename(ui_png)}")

    stitch_cmd = [
        ff, "-y",
        "-i", act1_src,
        "-i", act2_mp4,
        "-i", outro_vault,
        "-filter_complex",
        f"[0:v]trim=start=0:end={act1_dur:.2f},setpts=PTS-STARTPTS,fps={FPS},"
        f"scale={W}:{H}:flags=lanczos:force_original_aspect_ratio=increase,crop={W}:{H},"
        f"unsharp=5:5:0.42:3:3:0.12,format=yuv420p,setsar=1[v0];"
        f"[1:v]trim=start=0:end={act2_dur:.2f},setpts=PTS-STARTPTS,fps={FPS},format=yuv420p,setsar=1[v1];"
        f"[2:v]setpts=PTS-STARTPTS,fps={FPS},scale={W}:{H}:flags=lanczos,"
        f"tpad=stop_mode=clone:stop_duration=4.0,trim=start=0:end={act3_dur:.2f},format=yuv420p,setsar=1[v2];"
        f"[v0][v1]xfade=transition=dissolve:duration={xfade1:.2f}:offset={act2_start:.2f}[v01];"
        f"[v01][v2]xfade=transition=fadewhite:duration={xfade2:.2f}:offset={act3_start:.2f}[vout]",
        "-map", "[vout]",
        "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
        "-crf", "14", "-preset", "fast", stitched_mp4,
    ]
    r = subprocess.run(stitch_cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"Stitch error:\n{r.stderr[-2500:]}")

    # 5. Subtitles + End-Card + Crystal Chime + Final 1080p Broadcast Mix
    timed_cues = align_cues_to_whisper(topic["scripts"][lang]["cues"], wd, off, lang, url_sent_start, domain_start)
    overlays = []
    for cid, txt, hl, st, en, lbg in timed_cues:
        if st >= endcard_start - 0.15:
            continue
        en_clamped = min(en, endcard_start - 0.10)
        if en_clamped <= st + 0.35:
            continue
        p = os.path.join(ov_dir, f"{cid}.png")
        make_caption_png(p, txt, lang, highlight=hl, light_bg=lbg)
        overlays.append((p, st, en_clamped, 0.12, 0.12))

    end_png = os.path.join(ov_dir, "endcard.png")
    make_endcard_png(end_png, topic, lang)
    overlays.append((end_png, endcard_start, total_dur, 0.35, 0.01))

    chime_wav = os.path.join(ov_dir, "tap_chime.wav")
    synth_crystal_chime(chime_wav)

    bgm_mp3 = os.path.join(VAULT_DIR, "bgm_luxury_23s.mp3")
    out_mp4 = os.path.join(out_dir, f"AiLGNS_{topic_id}_{lang}_1080p.mp4")

    cmd = [ff, "-y", "-i", stitched_mp4]
    for ov_path, _, _, _, _ in overlays:
        cmd += ["-loop", "1", "-t", f"{total_dur:.2f}", "-i", ov_path]
    vo_idx = 1 + len(overlays)
    bgm_idx = vo_idx + 1
    chime_idx = vo_idx + 2
    cmd += ["-i", vo_path, "-i", bgm_mp3, "-i", chime_wav]

    filters = []
    cur = "0:v"
    for i, (_, st, en, fin, fout) in enumerate(overlays):
        inp = f"{i+1}:v"
        ol, vl = f"ov{i}", f"v{i}"
        filters.append(
            f"[{inp}]format=rgba,"
            f"fade=t=in:st={st:.2f}:d={fin:.2f}:alpha=1,"
            f"fade=t=out:st={max(st+fin, en-fout):.2f}:d={fout:.2f}:alpha=1[{ol}]"
        )
        filters.append(f"[{cur}][{ol}]overlay=0:0:enable='between(t,{st:.2f},{en:.2f})':shortest=1[{vl}]")
        cur = vl

    # Seamlessly loop/pad BGM cleanly if total_dur > 23s
    filters.append(f"[{vo_idx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={vo_delay_ms}|{vo_delay_ms},loudnorm=I=-14:TP=-1.5:LRA=9[vo]")
    filters.append(
        f"[{bgm_idx}:a]aresample=48000,aformat=channel_layouts=stereo,"
        f"aloop=loop=1:size=1056000,atrim=0:{total_dur:.2f},volume=0.22,"
        f"afade=t=in:st=0:d=0.5,afade=t=out:st={total_dur-1.3:.2f}:d=1.3[bgm]"
    )
    filters.append(f"[{chime_idx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={tap_global_ms}|{tap_global_ms},volume=0.46[chime]")
    filters.append(f"[bgm][vo][chime]amix=inputs=3:duration=longest:dropout_transition=2:normalize=0,atrim=0:{total_dur:.2f},alimiter=limit=0.95[aout]")

    cmd += [
        "-filter_complex", ";".join(filters),
        "-map", f"[{cur}]", "-map", "[aout]",
        "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
        "-crf", "16", "-preset", "medium",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-movflags", "+faststart", "-t", f"{total_dur:.2f}", out_mp4,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Final mix error:\n{res.stderr[-2500:]}")

    # 6. Cover Poster (featuring today's fresh one-time beauty!) + 6-frame QA Strip
    cover_jpg = os.path.join(out_dir, f"AiLGNS_{topic_id}_{lang}_Cover.jpg")
    make_localized_cover(cover_jpg, topic_id, lang, ui_png, cta_xy, tpl, hero_jpg=hero_jpg)

    qa_times = [2.2, act2_start + 1.5, act2_start + act2_dur * 0.52, (tap_global_ms / 1000.0) + 0.22, act3_start + 2.5, total_dur - 1.2]
    thumbs = []
    for idx, ts in enumerate(qa_times):
        fp = os.path.join(ov_dir, f"qa_{idx}.jpg")
        subprocess.run([ff, "-y", "-ss", f"{min(total_dur-0.2, ts):.2f}", "-i", out_mp4, "-frames:v", "1", "-q:v", "3", fp], capture_output=True)
        if os.path.exists(fp):
            thumbs.append(Image.open(fp).resize((300, 533), Image.Resampling.LANCZOS))
    qa_strip = os.path.join(out_dir, f"qa_strip_{topic_id}_{lang}.jpg")
    if thumbs:
        sheet = Image.new("RGB", (300 * len(thumbs), 533), (10, 10, 14))
        for i, im in enumerate(thumbs):
            sheet.paste(im, (i * 300, 0))
        sheet.save(qa_strip, quality=88)

    # Clean heavy intermediate mp4s to keep disk light
    for tmpf in (act2_mp4, stitched_mp4):
        if os.path.exists(tmpf):
            os.remove(tmpf)

    summary = {
        "topic": topic_id,
        "lang": lang,
        "mp4_path": out_mp4,
        "cover_path": cover_jpg,
        "qa_strip": qa_strip,
        "duration": total_dur,
        "size_mb": round(os.path.getsize(out_mp4) / 1024 / 1024, 2),
        "intro_used": os.path.basename(act1_src),
        "fresh_model": bool(persona_meta),
        "persona_combo": persona_meta.get("combo_key") if persona_meta else "",
        "elapsed_s": round(time.time() - t_start, 1),
    }
    log(f"DONE {topic_id}/{lang} -> {out_mp4} ({summary['size_mb']} MB) in {summary['elapsed_s']}s")
    return summary


def main():
    ap = argparse.ArgumentParser(description="AiLGNS Modular Cinema Block Engine v3")
    ap.add_argument("--topic", required=True)
    ap.add_argument("--lang", default="zh", choices=("zh", "en", "ko", "hi"))
    ap.add_argument("--out", required=True)
    ap.add_argument("--vo-mp3", default="")
    ap.add_argument("--whisper-json", default="")
    ap.add_argument("--intro", default="")
    ap.add_argument("--hero-jpg", default="")
    ap.add_argument("--fresh-model", action="store_true", help="Generate a brand-new one-time localized Nano Banana Pro beauty + Hailuo 6s intro")
    args = ap.parse_args()
    res = produce_video(args.topic, args.lang, args.out, args.vo_mp3, args.whisper_json, args.intro, args.hero_jpg, args.fresh_model)
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
