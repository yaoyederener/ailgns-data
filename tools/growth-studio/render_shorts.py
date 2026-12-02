#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎬 局长 OTC · 全自动引流短视频渲染引擎 (Light Lavender Glass Shorts Studio)

特点：
  - 完全匹配 https://ailgns.dev/ 原生浅紫白 + 纯白玻璃卡片视觉风格（告别黑底审美疲劳）
  - 无头 Chrome 实时真机录屏（支持自动点击模拟桌、滚动空投海报、自动隐藏浮窗）
  - 本地 Apple Silicon MLX Qwen3-TTS 多语配音（默认川普网感解说，原生支持扩韩语/英语）
  - 1080×1920 9:16 高清 24fps H.264/AAC faststart，时长严控 < 58 秒（100% 兼容 YouTube Shorts 与 X）
  - 字幕与卡片避开 YouTube Shorts / X 底部操作栏安全区

用法：
  python3 tools/growth-studio/render_shorts.py --all
  python3 tools/growth-studio/render_shorts.py --only short_01_zero_fee
"""
import argparse
import datetime
import hashlib
import json
import math
import os
import subprocess
import sys

import imageio_ffmpeg
import numpy as np
import qrcode
import soundfile as sf
from PIL import Image, ImageDraw, ImageFilter, ImageFont

STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(STUDIO_DIR))
sys.path.insert(0, STUDIO_DIR)
from promo_catalog import LANG_PROFILES, SHORTS  # noqa: E402

STUDIO_HOME = os.environ.get("AILGNS_GROWTH_HOME", os.path.expanduser("~/.ailgns-growth-studio"))
ASSETS_DIR = os.path.join(STUDIO_HOME, "assets")
WORK_DIR = os.path.join(STUDIO_HOME, "work")
CAP_DIR = os.path.join(WORK_DIR, "captures")
AUD_CACHE = os.path.join(WORK_DIR, "audio_cache")
OUT_DIR = os.path.join(STUDIO_HOME, "out")

BGM_PATH = os.path.join(REPO_ROOT, "snd/ddz/bgm.wav")
FONT_BOLD = "/System/Library/Fonts/Hiragino Sans GB.ttc"  # index 2 = W6
FONT_PF = "/System/Library/AssetsV2/com_apple_MobileAsset_Font8/86ba2c91f017a3749571a82f2c6d890ac7ffb2fb.asset/AssetData/PingFang.ttc"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

W, H = 1080, 1920
FPS = 24
GAP_SEC = 0.22
VOICE_MODEL = "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit"

HIDE_FLOATERS_JS = """
() => {
  const sels = ['#cs-fab', '.cs-fab', '#chat-fab', '.chat-fab', '[id*="chat"]', '[class*="kefu"]',
                '#toast', '.toast', '.install-bar', '.pwa-tip', '[id*="fresh"]'];
  sels.forEach(s => document.querySelectorAll(s).forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width < 260 && r.height < 140) el.style.display = 'none';
  }));
  // Hide floating bottom-left customer service button explicitly
  document.querySelectorAll('button, a, div').forEach(el => {
    const st = getComputedStyle(el);
    if (st.position === 'fixed') {
      const t = (el.innerText || '').trim();
      if (t.includes('客服') || el.className.toString().includes('cb-')) el.style.display = 'none';
    }
  });
}
"""


def log(msg):
    ts = datetime.datetime.now().strftime("%H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def f_bold(sz):
    return ImageFont.truetype(FONT_BOLD, sz, index=2)


def f_semi(sz):
    return ImageFont.truetype(FONT_PF, sz, index=11)


def f_med(sz):
    return ImageFont.truetype(FONT_PF, sz, index=7)


def fit_font(draw, text, maker, max_sz, min_sz, max_w):
    for sz in range(max_sz, min_sz - 1, -1):
        f = maker(sz)
        b = draw.textbbox((0, 0), text, font=f)
        if (b[2] - b[0]) <= max_w:
            return f
    return maker(min_sz)


def wrap_text(draw, text, font, max_w):
    lines, cur = [], ""
    for ch in text:
        if ch == "\n":
            lines.append(cur)
            cur = ""
            continue
        test = cur + ch
        b = draw.textbbox((0, 0), test, font=font)
        if (b[2] - b[0]) > max_w and cur:
            lines.append(cur)
            cur = ch
        else:
            cur = test
    if cur:
        lines.append(cur)
    return lines


def make_light_bg():
    """Bright pastel lavender-white ambient background matching https://ailgns.dev/."""
    arr = np.zeros((H, W, 3), dtype=np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    nx, ny = xx / W, yy / H
    arr[:, :, 0] = 247 - 11 * ny
    arr[:, :, 1] = 244 - 13 * ny
    arr[:, :, 2] = 255 - 1 * ny
    # Soft pastel violet glow top-left
    g1 = np.exp(-(((nx - 0.14) / 0.55) ** 2 + ((ny - 0.12) / 0.28) ** 2))
    arr[:, :, 0] -= 10 * g1
    arr[:, :, 1] -= 18 * g1
    # Warm champagne peach glow top-right
    g2 = np.exp(-(((nx - 0.88) / 0.50) ** 2 + ((ny - 0.16) / 0.26) ** 2))
    arr[:, :, 0] += 8 * g2
    arr[:, :, 1] += 2 * g2
    arr[:, :, 2] -= 14 * g2
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB").convert("RGBA")


def draw_shadow_card(canvas, box, radius, fill=(255, 255, 255, 248), border=(224, 214, 255, 255), border_w=2,
                     shadow_rgba=(106, 76, 224, 30), shadow_blur=18, shadow_dy=8):
    x1, y1, x2, y2 = box
    sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([x1, y1 + shadow_dy, x2, y2 + shadow_dy], radius=radius, fill=shadow_rgba)
    sh = sh.filter(ImageFilter.GaussianBlur(shadow_blur))
    canvas.alpha_composite(sh)
    ov = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(ov).rounded_rectangle([x1, y1, x2, y2], radius=radius, fill=fill, outline=border, width=border_w)
    canvas.alpha_composite(ov)


def draw_pill_centered(canvas, text, font, cx, y, fill, border, text_col, px=32, py=12, shadow=True):
    d = ImageDraw.Draw(canvas)
    b = d.textbbox((0, 0), text, font=font)
    tw, th = b[2] - b[0], b[3] - b[1]
    rw, rh = tw + px * 2, th + py * 2
    x1, y1 = int(cx - rw / 2), int(y)
    if shadow:
        draw_shadow_card(canvas, [x1, y1, x1 + rw, y1 + rh], rh // 2, fill=fill, border=border, border_w=2,
                         shadow_rgba=(106, 76, 224, 28), shadow_blur=12, shadow_dy=5)
    else:
        ov = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
        ImageDraw.Draw(ov).rounded_rectangle([x1, y1, x1 + rw, y1 + rh], radius=rh // 2, fill=fill, outline=border, width=2)
        canvas.alpha_composite(ov)
    d = ImageDraw.Draw(canvas)
    d.text((int(cx - tw / 2 - b[0]), int(y1 + (rh - th) / 2 - b[1])), text, font=font, fill=text_col)
    return rh


def make_qr(url, size=290):
    qr = qrcode.QRCode(version=None, error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=10, border=2)
    qr.add_data(url)
    qr.make(fit=True)
    return qr.make_image(fill_color=(36, 24, 82), back_color=(255, 255, 255)).convert("RGBA").resize(
        (size, size), Image.Resampling.NEAREST
    )


# ---------------------------------------------------------------------------
# 1. Live Headless Chrome Screen Capture
# ---------------------------------------------------------------------------
def capture_shorts(shorts_list):
    from playwright.sync_api import sync_playwright

    os.makedirs(CAP_DIR, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        pg = ctx.new_page()
        for sh in shorts_list:
            sdir = os.path.join(CAP_DIR, sh["slug"])
            os.makedirs(sdir, exist_ok=True)
            for sc in sh["scenes"]:
                if sc["kind"] != "screen":
                    continue
                out_png = os.path.join(sdir, f"{sc['key']}.png")
                pg.goto(sc["url"], wait_until="domcontentloaded", timeout=35000)
                pg.wait_for_timeout(sc.get("wait_ms", 3600))
                pg.evaluate(HIDE_FLOATERS_JS)
                for act in sc.get("actions", []):
                    t = act["type"]
                    try:
                        if t == "scroll":
                            pg.evaluate(f"window.scrollTo(0, {int(act['y'])})")
                            pg.wait_for_timeout(act.get("wait_ms", 600))
                        elif t == "click_text":
                            pg.get_by_text(act["text"], exact=act.get("exact", False)).first.click(timeout=5000)
                            pg.wait_for_timeout(act.get("wait_ms", 1200))
                        elif t == "click_selector":
                            pg.locator(act["selector"]).first.click(timeout=5000)
                            pg.wait_for_timeout(act.get("wait_ms", 1000))
                    except Exception as e:
                        log(f"  ⚠️ 交互动作跳过 ({sh['slug']}/{sc['key']} {act}): {e}")
                pg.evaluate(HIDE_FLOATERS_JS)
                pg.screenshot(path=out_png)
                sc["_shot_path"] = out_png
            log(f"  ✓ 实拍完成: {sh['slug']}")
        browser.close()


# ---------------------------------------------------------------------------
# 2. Local MLX Qwen3-TTS Voice Engine (Multi-language ready + line cache)
# ---------------------------------------------------------------------------
class VoiceEngine:
    def __init__(self):
        self.model = None

    def _ensure_loaded(self):
        if self.model is not None:
            return
        log("加载 Apple Silicon MLX Qwen3-TTS 配音引擎…")
        from mlx_audio.tts.utils import load_model

        self.model = load_model(VOICE_MODEL)

    @staticmethod
    def _clean_audio(audio, sr):
        abs_a = np.abs(audio)
        nz = np.where(abs_a > 0.008)[0]
        if len(nz) > 0:
            s = max(0, nz[0] - int(0.04 * sr))
            e = min(len(audio), nz[-1] + int(0.08 * sr))
            audio = audio[s:e]
        win = int(0.02 * sr)
        max_sil = int(0.28 * sr)
        out, sil = [], 0
        for i in range(0, len(audio), win):
            ch = audio[i : i + win]
            if np.max(np.abs(ch)) < 0.009:
                sil += len(ch)
                if sil <= max_sil:
                    out.append(ch)
            else:
                sil = 0
                out.append(ch)
        audio = np.concatenate(out) if out else audio
        peak = float(np.max(np.abs(audio))) + 1e-6
        return (audio / peak * 0.92).astype(np.float32)

    def synthesize_line(self, speech_text, profile):
        os.makedirs(AUD_CACHE, exist_ok=True)
        sig = f"{VOICE_MODEL}|{profile['tts_language']}|{profile['speaker']}|{profile['instruct']}|{speech_text}"
        h = hashlib.sha256(sig.encode("utf-8")).hexdigest()[:16]
        wav_path = os.path.join(AUD_CACHE, f"{h}.wav")
        if os.path.exists(wav_path) and os.path.getsize(wav_path) > 4000:
            return wav_path
        self._ensure_loaded()
        best_audio, best_sr = None, 24000
        for attempt, temp in enumerate((0.58, 0.75)):
            chunks, sr = [], 24000
            for res in self.model.generate_custom_voice(
                text=speech_text,
                speaker=profile["speaker"],
                language=profile["tts_language"],
                instruct=profile["instruct"],
                temperature=temp,
                max_tokens=240,
                top_p=0.90,
                repetition_penalty=1.12,
            ):
                chunks.append(np.array(res.audio, dtype=np.float32))
                sr = res.sample_rate
            cand = self._clean_audio(np.concatenate(chunks), sr)
            best_audio, best_sr = cand, sr
            if len(cand) / sr <= 14.5:
                break
            log(f"    ⚠️ TTS 超长 ({len(cand)/sr:.1f}s)，自动换采样重试…")
        sf.write(wav_path, best_audio, best_sr, subtype="PCM_16")
        log(f"    ♪ 配音完成 ({len(best_audio)/best_sr:.1f}s): {speech_text[:18]}…")
        return wav_path


def prepare_audio(sh, voice_engine):
    profile = LANG_PROFILES[sh.get("lang", "zh")]
    swork = os.path.join(WORK_DIR, "build", sh["slug"])
    os.makedirs(swork, exist_ok=True)
    clips, timeline, cur_t = [], [], 0.0
    sr = 44100
    last_idx = len(sh["scenes"]) - 1

    for idx, sc in enumerate(sh["scenes"]):
        raw_wav = voice_engine.synthesize_line(sc["speech"], profile)
        fast_wav = os.path.join(swork, f"{sc['key']}_fast.wav")
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", raw_wav,
             "-filter:a", f"atempo={profile['atempo']}", "-ar", str(sr), "-ac", "1", fast_wav],
            check=True,
        )
        data, _ = sf.read(fast_wav, dtype="float32")
        if idx == 0:
            data = np.concatenate([np.zeros(int(0.18 * sr), dtype=np.float32), data])
        elif idx == last_idx:
            data = np.concatenate([data, np.zeros(int(0.65 * sr), dtype=np.float32)])
        gap = np.zeros(int(GAP_SEC * sr), dtype=np.float32) if idx != last_idx else np.zeros(0, dtype=np.float32)
        seg_dur = (len(data) + len(gap)) / sr
        timeline.append({"key": sc["key"], "start": cur_t, "end": cur_t + seg_dur, "dur": seg_dur})
        clips.append(data)
        if len(gap):
            clips.append(gap)
        cur_t += seg_dur

    voice = np.concatenate(clips)
    bgm_44 = os.path.join(WORK_DIR, "bgm_44k.wav")
    if not os.path.exists(bgm_44):
        subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", BGM_PATH, "-ar", str(sr), "-ac", "1", bgm_44], check=True)
    bgm_raw, _ = sf.read(bgm_44, dtype="float32")
    reps = int(math.ceil(len(voice) / len(bgm_raw))) + 1
    bgm = np.tile(bgm_raw, reps)[: len(voice)]
    fin, fout = min(int(0.8 * sr), len(bgm) // 4), min(int(1.6 * sr), len(bgm) // 3)
    bgm[:fin] *= np.linspace(0, 1, fin, dtype=np.float32)
    bgm[-fout:] *= np.linspace(1, 0, fout, dtype=np.float32)

    mix = np.clip(voice * 0.93 + bgm * 0.065, -0.98, 0.98)
    mix_path = os.path.join(swork, "master_mix.wav")
    sf.write(mix_path, mix, sr, subtype="PCM_16")
    return mix_path, timeline, cur_t


# ---------------------------------------------------------------------------
# 3. Light-Lavender Glass Video Frame Compositor
# ---------------------------------------------------------------------------
def load_light_cover(name, fallback_bg):
    path = os.path.join(ASSETS_DIR, name or "")
    if not os.path.exists(path):
        return fallback_bg.copy()
    bg = Image.open(path).convert("RGBA")
    bw, bh = bg.size
    scale = max(W / bw, H / bh)
    nw, nh = int(bw * scale), int(bh * scale)
    bg = bg.resize((nw, nh), Image.Resampling.LANCZOS)
    cx0, cy0 = (nw - W) // 2, (nh - H) // 2
    canvas = bg.crop((cx0, cy0, cx0 + W, cy0 + H))
    # Smooth pastel lavender wash over lower half for crisp typography
    wash = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    wpx = wash.load()
    ys, yf = int(H * 0.44), int(H * 0.55)
    for y in range(ys, H):
        k = max(0.0, min(1.0, (y - ys) / max(1, yf - ys)))
        a = int(238 * (k ** 1.25))
        for x in range(W):
            wpx[x, y] = (245, 242, 255, a)
    return Image.alpha_composite(canvas, wash)


def build_intro_and_cover(sh, fallback_bg):
    profile = LANG_PROFILES[sh.get("lang", "zh")]
    bg = load_light_cover(sh.get("cover_bg"), fallback_bg)

    # Top brand pill
    draw_pill_centered(
        bg, profile["badge_top"], f_semi(27), W // 2, 74,
        (255, 255, 255, 240), (218, 206, 255, 255), (78, 52, 206, 255), px=34, py=13
    )

    # Hook Tag pill right above main headline
    draw_pill_centered(
        bg, sh["hook_tag"], f_bold(32), W // 2, 926,
        (109, 74, 255, 255), (144, 118, 255, 255), (255, 255, 255, 255), px=38, py=14
    )

    d = ImageDraw.Draw(bg)
    h1 = sh["hook_h1"]
    f1 = fit_font(d, h1, f_bold, 92, 62, W - 96)
    b1 = d.textbbox((0, 0), h1, font=f1)
    tx1 = int(W / 2 - (b1[2] - b1[0]) / 2 - b1[0])
    d.text((tx1, 1030), h1, font=f1, fill=(106, 76, 224, 34))
    d.text((tx1, 1024), h1, font=f1, fill=(32, 21, 78, 255))

    h2 = sh["hook_h2"]
    f2 = fit_font(d, h2, f_semi, 44, 30, W - 110)
    b2 = d.textbbox((0, 0), h2, font=f2)
    tx2 = int(W / 2 - (b2[2] - b2[0]) / 2 - b2[0])
    d.text((tx2, 1148), h2, font=f2, fill=(92, 60, 232, 255))

    # Crisp glass caption box (positioned well above Shorts bottom UI safe zone!)
    sc0 = sh["scenes"][0]
    draw_caption_card(bg, sc0["caption"], y_top=1260)

    # Subtle URL anchor pill
    draw_pill_centered(
        bg, "https://ailgns.dev/", f_bold(36), W // 2, 1510,
        (255, 255, 255, 245), (206, 192, 255, 255), (91, 56, 245, 255), px=44, py=14
    )
    return bg


def draw_caption_card(canvas, text, y_top=1448):
    # Pure white frosted glass caption card, staying above y=1690 so YouTube Shorts / X bottom bar never obscures text!
    margin = 64
    card_h = 196
    draw_shadow_card(
        canvas, [margin, y_top, W - margin, y_top + card_h], radius=30,
        fill=(255, 255, 255, 246), border=(216, 204, 255, 255), border_w=2,
        shadow_rgba=(100, 70, 224, 30), shadow_blur=18, shadow_dy=8
    )
    d = ImageDraw.Draw(canvas)
    cf = f_semi(36)
    lines = wrap_text(d, text, cf, W - margin * 2 - 72)[:3]
    lh = 50
    tot_h = len(lines) * lh
    sy = y_top + (card_h - tot_h) // 2 - 4
    for i, ln in enumerate(lines):
        b = d.textbbox((0, 0), ln, font=cf)
        tx = int(W / 2 - (b[2] - b[0]) / 2 - b[0])
        d.text((tx, sy + i * lh), ln, font=cf, fill=(36, 26, 82, 255))


def build_screen_base(sc, light_bg):
    bg = light_bg.copy()
    # Step badge pill
    draw_pill_centered(
        bg, sc["badge"], f_bold(26), W // 2, 62,
        (109, 74, 255, 255), (144, 118, 255, 255), (255, 255, 255, 255), px=32, py=10
    )
    # Bold headline
    d = ImageDraw.Draw(bg)
    hf = fit_font(d, sc["headline"], f_bold, 54, 36, W - 96)
    hb = d.textbbox((0, 0), sc["headline"], font=hf)
    d.text((int(W / 2 - (hb[2] - hb[0]) / 2 - hb[0]), 134), sc["headline"], font=hf, fill=(32, 21, 78, 255))

    # Pure-white sleek floating phone bezel in center: x=244..836 (w=592), y=224..1416 (h=1192)
    px1, py1, px2, py2 = 244, 224, 836, 1416
    draw_shadow_card(
        bg, [px1 - 14, py1 - 14, px2 + 14, py2 + 14], radius=56,
        fill=(255, 255, 255, 255), border=(216, 204, 255, 255), border_w=3,
        shadow_rgba=(92, 62, 224, 42), shadow_blur=28, shadow_dy=14
    )

    # Caption card below phone (y=1456..1652, cleanly above Shorts bottom chrome!)
    draw_caption_card(bg, sc["caption"], y_top=1456)

    # Bottom subtle brand footer
    d = ImageDraw.Draw(bg)
    ff = f_semi(24)
    ft = "浅紫官网认准短网址 · https://ailgns.dev/"
    fb = d.textbbox((0, 0), ft, font=ff)
    d.text((int(W / 2 - (fb[2] - fb[0]) / 2 - fb[0]), 1680), ft, font=ff, fill=(108, 92, 168, 255))
    return bg, (px1, py1, px2, py2)


def build_outro_base(sh, light_bg):
    profile = LANG_PROFILES[sh.get("lang", "zh")]
    bg = light_bg.copy()

    draw_pill_centered(
        bg, profile["badge_top"], f_semi(27), W // 2, 118,
        (255, 255, 255, 242), (218, 206, 255, 255), (82, 54, 214, 255), px=34, py=13
    )

    # Center pure-white frosted QR CTA Card
    cx1, cy1, cx2, cy2 = 76, 236, W - 76, 1456
    draw_shadow_card(
        bg, [cx1, cy1, cx2, cy2], radius=44,
        fill=(255, 255, 255, 252), border=(216, 204, 255, 255), border_w=3,
        shadow_rgba=(100, 70, 224, 38), shadow_blur=26, shadow_dy=12
    )

    draw_pill_centered(
        bg, sh["scenes"][-1]["badge"], f_bold(32), W // 2, cy1 + 58,
        (109, 74, 255, 255), (144, 118, 255, 255), (255, 255, 255, 255), px=40, py=14
    )

    d = ImageDraw.Draw(bg)
    uf = f_bold(76)
    ut = "https://ailgns.dev/"
    ub = d.textbbox((0, 0), ut, font=uf)
    d.text((int(W / 2 - (ub[2] - ub[0]) / 2 - ub[0]), cy1 + 162), ut, font=uf, fill=(91, 56, 245, 255))

    sf = fit_font(d, sh["outro_sub"], f_semi, 34, 24, (cx2 - cx1) - 80)
    sb = d.textbbox((0, 0), sh["outro_sub"], font=sf)
    d.text((int(W / 2 - (sb[2] - sb[0]) / 2 - sb[0]), cy1 + 278), sh["outro_sub"], font=sf, fill=(84, 74, 132, 255))

    # Crisp QR code frame
    qsz = 420
    qx, qy = (W - qsz) // 2, cy1 + 372
    draw_shadow_card(
        bg, [qx - 24, qy - 24, qx + qsz + 24, qy + qsz + 24], radius=34,
        fill=(249, 247, 255, 255), border=(222, 212, 255, 255), border_w=2,
        shadow_rgba=(106, 76, 224, 20), shadow_blur=14, shadow_dy=6
    )
    bg.alpha_composite(make_qr("https://ailgns.dev/", size=qsz), (qx, qy))

    d = ImageDraw.Draw(bg)
    cf = f_bold(36)
    ct = profile["outro_cta"] + " · 支持 OKX / TP / 小狐狸"
    cf = fit_font(d, ct, f_semi, 30, 22, (cx2 - cx1) - 80)
    cb = d.textbbox((0, 0), ct, font=cf)
    d.text((int(W / 2 - (cb[2] - cb[0]) / 2 - cb[0]), qy + qsz + 58), ct, font=cf, fill=(102, 72, 232, 255))

    # Bottom caption pill inside card
    cf2 = f_semi(34)
    lines = wrap_text(d, sh["scenes"][-1]["caption"], cf2, (cx2 - cx1) - 100)[:2]
    for i, ln in enumerate(lines):
        b = d.textbbox((0, 0), ln, font=cf2)
        d.text((int(W / 2 - (b[2] - b[0]) / 2 - b[0]), qy + qsz + 132 + i * 48), ln, font=cf2, fill=(44, 34, 92, 255))

    return bg


def render_one_short(sh, voice_engine, light_bg):
    os.makedirs(OUT_DIR, exist_ok=True)
    slug = sh["slug"]
    log(f"🎙️ 合成配音与混音: {slug}")
    mix_path, timeline, total_dur = prepare_audio(sh, voice_engine)
    log(f"  ✓ 音频总长 {total_dur:.2f}s (YouTube Shorts 上限 60s)")
    if total_dur >= 59.5:
        log(f"  ⚠️ 提醒: {slug} 时长接近 60s ({total_dur:.2f}s)")

    # Save crisp 1080x1920 cover JPG
    intro_frame = build_intro_and_cover(sh, light_bg)
    cover_jpg = os.path.join(OUT_DIR, f"{slug}.jpg")
    intro_frame.convert("RGB").save(cover_jpg, "JPEG", quality=92, optimize=True)

    # Prebuild static base layers & screen shots
    scene_assets = []
    for sc, tl in zip(sh["scenes"], timeline):
        if sc["kind"] == "intro":
            scene_assets.append(("static", intro_frame.convert("RGB"), tl))
        elif sc["kind"] == "outro":
            outro_frame = build_outro_base(sh, light_bg)
            scene_assets.append(("static", outro_frame.convert("RGB"), tl))
        else:
            base, pbox = build_screen_base(sc, light_bg)
            shot = Image.open(sc["_shot_path"]).convert("RGB")
            pw, ph = pbox[2] - pbox[0], pbox[3] - pbox[1]
            # Rounded phone viewport mask
            pmask = Image.new("L", (pw, ph), 0)
            ImageDraw.Draw(pmask).rounded_rectangle([0, 0, pw - 1, ph - 1], radius=44, fill=255)
            scene_assets.append(("screen", (base, pbox, shot, pmask, sc.get("focus")), tl))

    out_mp4 = os.path.join(OUT_DIR, f"{slug}.mp4")
    tmp_mp4 = out_mp4 + ".tmp.mp4"
    cmd = [
        FFMPEG, "-y", "-loglevel", "error",
        "-f", "rawvideo", "-vcodec", "rawvideo", "-s", f"{W}x{H}", "-pix_fmt", "rgb24", "-r", str(FPS), "-i", "-",
        "-i", mix_path,
        "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-shortest",
        tmp_mp4,
    ]
    log(f"🎞️ 渲染高清竖屏 MP4: {slug} ({int(round(total_dur * FPS))} 帧)…")
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)

    total_frames = int(math.ceil(total_dur * FPS))
    for fi in range(total_frames):
        t = fi / FPS
        # Find active scene
        active = scene_assets[-1]
        for item in scene_assets:
            if t < item[2]["end"]:
                active = item
                break
        kind, payload, tl = active
        local_p = max(0.0, min(1.0, (t - tl["start"]) / max(0.01, tl["dur"])))

        if kind == "static":
            frame_rgb = payload.copy()
        else:
            base, (px1, py1, px2, py2), shot, pmask, focus = payload
            pw, ph = px2 - px1, py2 - py1
            # Gentle Ken Burns zoom-in (1.00 -> 1.045) for lively motion
            zoom = 1.0 + 0.045 * local_p
            sw, sh_im = shot.size
            # Fit width cleanly to phone screen with gentle zoom
            scale = max(pw / sw, ph / sh_im) * zoom
            rw, rh = int(sw * scale), int(sh_im * scale)
            resized = shot.resize((rw, rh), Image.Resampling.BILINEAR)
            cx = (rw - pw) // 2
            cy = int((rh - ph) * 0.20 * local_p)
            crop = resized.crop((cx, cy, cx + pw, cy + ph))

            frame = base.copy()
            frame.paste(crop, (px1, py1), pmask)

            # Animated pulsing violet focus ring
            if focus:
                fx = int(px1 + pw * focus[0])
                fy = int(py1 + ph * focus[1])
                pulse = 0.5 + 0.5 * math.sin(t * 7.5)
                rad = int(26 + 18 * pulse)
                alpha = int(195 - 95 * pulse)
                ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
                od = ImageDraw.Draw(ov)
                od.ellipse([fx - rad, fy - rad, fx + rad, fy + rad], outline=(109, 74, 255, alpha), width=6)
                od.ellipse([fx - 10, fy - 10, fx + 10, fy + 10], fill=(249, 115, 22, 220), outline=(255, 255, 255, 255), width=3)
                frame.alpha_composite(ov)
            frame_rgb = frame.convert("RGB")

        # Sleek top progress bar (royal violet -> warm orange)
        prog_w = max(4, int(W * (t / max(0.01, total_dur))))
        d = ImageDraw.Draw(frame_rgb)
        d.rectangle([0, 0, prog_w, 8], fill=(109, 74, 255))

        proc.stdin.write(frame_rgb.tobytes())

    proc.stdin.close()
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"FFmpeg 编码失败 (exit {ret})")
    os.replace(tmp_mp4, out_mp4)

    # Save accompanying publish metadata JSON
    meta = {
        "slug": slug,
        "lang": sh.get("lang", "zh"),
        "pillar": sh["pillar"],
        "duration_sec": round(total_dur, 2),
        "size_bytes": os.path.getsize(out_mp4),
        "yt_title": sh["yt_title"],
        "yt_desc": sh["yt_desc"],
        "yt_tags": sh["yt_tags"],
        "yt_comment": sh["yt_comment"],
        "x_text": sh["x_text"],
        "rendered_at": datetime.datetime.now().isoformat(timespec="seconds"),
    }
    with open(os.path.join(OUT_DIR, f"{slug}.json"), "w", encoding="utf-8") as mf:
        json.dump(meta, mf, indent=2, ensure_ascii=False)
    log(f"✅ 完成: {out_mp4} ({meta['size_bytes']/1024/1024:.2f} MB, {meta['duration_sec']}s)")
    return out_mp4, cover_jpg, meta


def main():
    ap = argparse.ArgumentParser(description="AiLGNS 全自动引流短视频渲染器")
    ap.add_argument("--all", action="store_true", help="渲染节目单全部短视频")
    ap.add_argument("--only", default="", help="仅渲染指定 slug（逗号分隔）")
    args = ap.parse_args()

    wanted = set(x.strip() for x in args.only.split(",") if x.strip()) if args.only else None
    targets = [s for s in SHORTS if (not wanted or s["slug"] in wanted)]
    if not targets:
        raise SystemExit("未匹配到任何短视频 slug")

    log(f"🚀 开始实拍抓取 {len(targets)} 条引流短视频页面…")
    capture_shorts(targets)
    light_bg = make_light_bg()
    ve = VoiceEngine()
    for sh in targets:
        render_one_short(sh, ve, light_bg)
    log("🎉 全部引流短视频渲染完成！")


if __name__ == "__main__":
    main()
