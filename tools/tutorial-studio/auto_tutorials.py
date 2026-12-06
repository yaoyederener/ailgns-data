#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎬 局长 OTC · 全自动视频教程工坊 (Auto Tutorial Studio)

全链路全自动闭环：
  1. 自动实拍：无头 Chrome 手机真机视图抓取最新线上页面（支持滚动/点击交互，自动隐藏浮窗客服）
  2. 智能查重：对比页面视觉变化（忽略实时币价小数波动）+ 脚本文本哈希，仅重渲发生变化的集数
  3. 自动配音：本机 Apple Silicon MLX Qwen3-TTS 生成亲切四川普通话（按句哈希缓存）+ 轻配乐混音
  4. 自动渲染：1080×1920 9:16 竖屏高清 H.264/AAC faststart MP4 + 540×960 课程封面 JPG
  5. 自动上传：rsync 推送到香港 CN2 节点 /var/www/ailgns-tutorials/，原子替换 manifest.json
  6. 自动验收：线上校验 manifest.json 与每条 MP4 的 HTTP 200 / Accept-Ranges 秒播头

用法：
  python3 tools/tutorial-studio/auto_tutorials.py --all
  python3 tools/tutorial-studio/auto_tutorials.py --all --force
  python3 tools/tutorial-studio/auto_tutorials.py --only bridge_guide,ddz_guide --force
  python3 tools/tutorial-studio/auto_tutorials.py --upload-only
"""
import argparse
import datetime
import hashlib
import json
import math
import os
import subprocess
import sys
import time
import urllib.request

import imageio_ffmpeg
import numpy as np
import qrcode
import soundfile as sf
from PIL import Image, ImageDraw, ImageFilter, ImageFont

STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(STUDIO_DIR))
sys.path.insert(0, STUDIO_DIR)
from catalog import EPISODES  # noqa: E402

STUDIO_HOME = os.environ.get("AILGNS_STUDIO_HOME", os.path.expanduser("~/.ailgns-tutorial-studio"))
ASSETS_DIR = os.path.join(STUDIO_HOME, "assets")
WORK_DIR = os.path.join(STUDIO_HOME, "work")
CAP_DIR = os.path.join(WORK_DIR, "captures")
AUD_CACHE = os.path.join(WORK_DIR, "audio_cache")
OUT_DIR = os.path.join(WORK_DIR, "out")
STATE_PATH = os.path.join(WORK_DIR, "state.json")

BGM_PATH = os.path.join(REPO_ROOT, "snd/ddz/bgm.wav")
CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FONT_BOLD = "/System/Library/Fonts/Hiragino Sans GB.ttc"  # index 2 = W6
FONT_PF = "/System/Library/AssetsV2/com_apple_MobileAsset_Font8/86ba2c91f017a3749571a82f2c6d890ac7ffb2fb.asset/AssetData/PingFang.ttc"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

REMOTE_HOST = os.environ.get("AILGNS_HK_HOST", "root@191.222.216.149")
REMOTE_DIR = os.environ.get("AILGNS_HK_TUT_DIR", "/var/www/ailgns-tutorials")
PUBLIC_BASE = os.environ.get("AILGNS_PUBLIC_BASE", "https://ailgns.dev")

W, H = 1080, 1920
FPS = 24
ATEMPO = 1.14
GAP_SEC = 0.25
RENDER_VERSION = "v2.0"
VOICE_MODEL = "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit"
VOICE_SPEAKER = "Eric"
VOICE_INSTRUCT = "用亲切自然、语速明快干脆的成都四川普通话热情讲解，吐字清晰利落、节奏紧凑有活力，不要拖腔，不要停顿太久"
VISUAL_DIFF_THRESHOLD = 4.5  # Out of 255 grayscale; ignores tiny live price fluctuations


def log(msg):
    ts = datetime.datetime.now().strftime("%H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def f_bold(size):
    return ImageFont.truetype(FONT_BOLD, size, index=2)


def f_semi(size):
    return ImageFont.truetype(FONT_PF, size, index=11)


def f_med(size):
    return ImageFont.truetype(FONT_PF, size, index=7)


def make_bg_canvas():
    arr = np.zeros((H, W, 3), dtype=np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    nx, ny = xx / W, yy / H
    arr[:, :, 0] = 10 + 6 * (1 - ny)
    arr[:, :, 1] = 11 + 6 * (1 - ny)
    arr[:, :, 2] = 24 + 14 * (1 - ny)
    d1 = np.exp(-(((nx - 0.15) / 0.55) ** 2 + ((ny - 0.08) / 0.28) ** 2))
    arr[:, :, 0] += 58 * d1
    arr[:, :, 1] += 26 * d1
    arr[:, :, 2] += 110 * d1
    d2 = np.exp(-(((nx - 0.88) / 0.48) ** 2 + ((ny - 0.14) / 0.25) ** 2))
    arr[:, :, 0] += 92 * d2
    arr[:, :, 1] += 62 * d2
    arr[:, :, 2] += 16 * d2
    d3 = np.exp(-(((nx - 0.5) / 0.65) ** 2 + ((ny - 0.96) / 0.22) ** 2))
    arr[:, :, 0] += 22 * d3
    arr[:, :, 1] += 36 * d3
    arr[:, :, 2] += 44 * d3
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB").convert("RGBA")


def wrap_cn(draw, text, font, max_w):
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


def draw_pill(base, text, font, cx, y, bg_rgba, border_rgba, text_rgba, px=28, py=10):
    d = ImageDraw.Draw(base)
    b = d.textbbox((0, 0), text, font=font)
    tw, th = b[2] - b[0], b[3] - b[1]
    rw, rh = tw + px * 2, th + py * 2
    x1, y1 = int(cx - rw / 2), int(y)
    ov = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ImageDraw.Draw(ov).rounded_rectangle(
        [x1, y1, x1 + rw, y1 + rh], radius=rh // 2, fill=bg_rgba, outline=border_rgba, width=2
    )
    base.alpha_composite(ov)
    d = ImageDraw.Draw(base)
    d.text((int(cx - tw / 2 - b[0]), int(y1 + (rh - th) / 2 - b[1])), text, font=font, fill=text_rgba)
    return rh


def make_qr(url, size=390):
    qr = qrcode.QRCode(version=None, error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=10, border=2)
    qr.add_data(url)
    qr.make(fit=True)
    return qr.make_image(fill_color=(14, 15, 32), back_color=(255, 255, 255)).convert("RGBA").resize(
        (size, size), Image.Resampling.NEAREST
    )


def build_phone_mask(pw, ph, rad):
    mask = Image.new("L", (pw, ph), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, pw - 1, ph - 1], radius=rad, fill=255)
    return mask


# ---------------------------------------------------------------------------
# 1. Live Headless Chrome Auto-Capture + Visual Diff
# ---------------------------------------------------------------------------
HIDE_FLOATERS_JS = """() => {
  document.querySelectorAll('*').forEach(el => {
    const st = getComputedStyle(el);
    if (st.position !== 'fixed') return;
    const r = el.getBoundingClientRect();
    const txt = (el.innerText || '').trim();
    // Hide floating customer-service bubble, its tiny close-x wrapper, and bottom PWA install banner
    if (/客服|装到电脑桌面|失联保险/.test(txt)) {
      el.style.display = 'none';
      if (el.parentElement && getComputedStyle(el.parentElement).position === 'fixed') {
        el.parentElement.style.display = 'none';
      }
    } else if (r.bottom > window.innerHeight - 130 && r.left < 140 && r.width < 130 && r.height < 100 && (txt === '×' || txt === '✕' || txt === '')) {
      el.style.display = 'none';
    }
  });
}"""


def capture_episodes(episodes):
    """Capture live mobile screenshots for all screen scenes across selected episodes."""
    from playwright.sync_api import sync_playwright

    os.makedirs(CAP_DIR, exist_ok=True)
    log(f"开始实拍线上手机画面（共 {len(episodes)} 集）…")
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME_BIN, headless=True)
        ctx = browser.new_context(
            viewport={"width": 390, "height": 844},
            device_scale_factor=2,
            is_mobile=True,
            has_touch=True,
            locale="zh-CN",
        )
        pg = ctx.new_page()
        for ep in episodes:
            ep_dir = os.path.join(CAP_DIR, ep["slug"])
            os.makedirs(ep_dir, exist_ok=True)
            for sc in ep["scenes"]:
                if sc["kind"] != "screen":
                    continue
                out_png = os.path.join(ep_dir, f"{sc['key']}.png")
                url = sc["url"]
                pg.goto(url, wait_until="domcontentloaded", timeout=35000)
                pg.wait_for_timeout(sc.get("wait_ms", 3600))
                pg.evaluate(HIDE_FLOATERS_JS)
                for act in sc.get("actions", []):
                    t = act["type"]
                    try:
                        if t == "scroll":
                            pg.evaluate(f"window.scrollTo(0, {int(act['y'])})")
                            pg.wait_for_timeout(act.get("wait_ms", 600))
                        elif t == "click_text":
                            pg.get_by_text(act["text"], exact=act.get("exact", False)).first.click(timeout=3500)
                            pg.wait_for_timeout(act.get("wait_ms", 800))
                        elif t == "click_selector":
                            pg.locator(act["selector"]).first.click(timeout=3500)
                            pg.wait_for_timeout(act.get("wait_ms", 800))
                    except Exception as e:
                        log(f"  ⚠️ 交互动作跳过 ({ep['slug']}/{sc['key']} {act}): {e}")
                pg.evaluate(HIDE_FLOATERS_JS)
                pg.screenshot(path=out_png)
                sc["_shot_path"] = out_png
            log(f"  ✓ 实拍完成: {ep['slug']}")
        browser.close()


def visual_sig(png_path):
    """Compact 24x52 grayscale signature to detect real layout/UI changes while ignoring price ticks."""
    im = Image.open(png_path).convert("L").resize((24, 52), Image.Resampling.BILINEAR)
    return np.asarray(im, dtype=np.float32).flatten().tolist()


def max_visual_diff(old_sigs, new_sigs):
    if not old_sigs or set(old_sigs.keys()) != set(new_sigs.keys()):
        return 999.0
    diffs = []
    for k, nv in new_sigs.items():
        ov = old_sigs.get(k)
        if not ov or len(ov) != len(nv):
            return 999.0
        a = np.asarray(ov, dtype=np.float32)
        b = np.asarray(nv, dtype=np.float32)
        diffs.append(float(np.mean(np.abs(a - b))))
    return max(diffs) if diffs else 0.0


def episode_script_hash(ep):
    clean = {k: v for k, v in ep.items() if k != "scenes"}
    clean["scenes"] = [{sk: sv for sk, sv in s.items() if not sk.startswith("_")} for s in ep["scenes"]]
    payload = json.dumps({"render": RENDER_VERSION, "voice": [VOICE_MODEL, VOICE_SPEAKER, VOICE_INSTRUCT, ATEMPO], "ep": clean},
                         sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


# ---------------------------------------------------------------------------
# 2. Local Apple Silicon MLX Qwen3-TTS Voice Synthesis (Cached per Line)
# ---------------------------------------------------------------------------
class VoiceEngine:
    def __init__(self):
        self.model = None

    def _ensure_loaded(self):
        if self.model is not None:
            return
        log("加载 Apple Silicon MLX Qwen3-TTS 四川话配音引擎…")
        from mlx_audio.tts.utils import load_model

        self.model = load_model(VOICE_MODEL)

    @staticmethod
    def _clean_audio(audio, sr):
        abs_a = np.abs(audio)
        nz = np.where(abs_a > 0.008)[0]
        if len(nz) > 0:
            s = max(0, nz[0] - int(0.05 * sr))
            e = min(len(audio), nz[-1] + int(0.10 * sr))
            audio = audio[s:e]
        win = int(0.02 * sr)
        max_sil = int(0.32 * sr)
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
        return (audio / peak * 0.90).astype(np.float32)

    def synthesize_line(self, speech_text):
        os.makedirs(AUD_CACHE, exist_ok=True)
        h = hashlib.sha256(f"{VOICE_MODEL}|{VOICE_SPEAKER}|{VOICE_INSTRUCT}|{speech_text}".encode("utf-8")).hexdigest()[:16]
        wav_path = os.path.join(AUD_CACHE, f"{h}.wav")
        if os.path.exists(wav_path) and os.path.getsize(wav_path) > 4000:
            return wav_path
        self._ensure_loaded()
        chunks, sr = [], 24000
        for res in self.model.generate_custom_voice(
            text=speech_text,
            speaker=VOICE_SPEAKER,
            language="Chinese",
            instruct=VOICE_INSTRUCT,
            temperature=0.55,
            top_p=0.90,
            repetition_penalty=1.08,
        ):
            chunks.append(np.array(res.audio, dtype=np.float32))
            sr = res.sample_rate
        audio = self._clean_audio(np.concatenate(chunks), sr)
        sf.write(wav_path, audio, sr, subtype="PCM_16")
        return wav_path


def prepare_episode_audio(ep, voice_engine):
    ep_work = os.path.join(WORK_DIR, "build", ep["slug"])
    os.makedirs(ep_work, exist_ok=True)
    clips, timeline, cur_t = [], [], 0.0
    sr = 44100
    last_idx = len(ep["scenes"]) - 1

    for idx, sc in enumerate(ep["scenes"]):
        raw_wav = voice_engine.synthesize_line(sc["speech"])
        fast_wav = os.path.join(ep_work, f"{sc['key']}_fast.wav")
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", raw_wav,
             "-filter:a", f"atempo={ATEMPO}", "-ar", str(sr), "-ac", "1", fast_wav],
            check=True,
        )
        data, _ = sf.read(fast_wav, dtype="float32")
        if idx == 0:
            data = np.concatenate([np.zeros(int(0.25 * sr), dtype=np.float32), data])
        elif idx == last_idx:
            data = np.concatenate([data, np.zeros(int(0.80 * sr), dtype=np.float32)])
        gap = np.zeros(int(GAP_SEC * sr), dtype=np.float32) if idx != last_idx else np.zeros(0, dtype=np.float32)
        seg_dur = (len(data) + len(gap)) / sr
        timeline.append({"key": sc["key"], "start": cur_t, "end": cur_t + seg_dur, "dur": seg_dur})
        clips.append(data)
        if len(gap):
            clips.append(gap)
        cur_t += seg_dur

    voice = np.concatenate(clips)
    # Mix soft guzheng/pipa BGM ducked at -23 dB
    bgm_44 = os.path.join(WORK_DIR, "bgm_44k.wav")
    if not os.path.exists(bgm_44):
        subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", BGM_PATH, "-ar", str(sr), "-ac", "1", bgm_44], check=True)
    bgm_raw, _ = sf.read(bgm_44, dtype="float32")
    reps = int(math.ceil(len(voice) / len(bgm_raw))) + 1
    bgm = np.tile(bgm_raw, reps)[: len(voice)]
    fin, fout = min(int(1.2 * sr), len(bgm) // 4), min(int(2.2 * sr), len(bgm) // 3)
    bgm[:fin] *= np.linspace(0, 1, fin, dtype=np.float32)
    bgm[-fout:] *= np.linspace(1, 0, fout, dtype=np.float32)

    mix = np.clip(voice * 0.92 + bgm * 0.068, -0.98, 0.98)
    mix_path = os.path.join(ep_work, "master_mix.wav")
    sf.write(mix_path, mix, sr, subtype="PCM_16")
    return mix_path, timeline, cur_t


# ---------------------------------------------------------------------------
# 3. 9:16 HD Video + Crisp Vertical Cover Poster Renderer
# ---------------------------------------------------------------------------
def load_cover_bg(name, fallback_bg):
    path = os.path.join(ASSETS_DIR, name or "")
    if not os.path.exists(path):
        return fallback_bg.copy()
    bg = Image.open(path).convert("RGBA")
    bw, bh = bg.size
    ratio = W / H
    if bw / bh > ratio:
        nw = int(bh * ratio)
        bg = bg.crop(((bw - nw) // 2, 0, (bw + nw) // 2, bh))
    else:
        nh = int(bw / ratio)
        bg = bg.crop((0, (bh - nh) // 2, bw, (bh + nh) // 2))
    bg = bg.resize((W, H), Image.Resampling.LANCZOS)
    grad = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = grad.load()
    for y in range(int(H * 0.42), H):
        k = max(0.0, min(1.0, (y - H * 0.42) / (H * 0.16)))
        a = int(236 * (k ** 1.3))
        for x in range(W):
            px[x, y] = (9, 10, 22, a)
    return Image.alpha_composite(bg, grad)


def build_intro_base(ep, fallback_bg):
    bg = load_cover_bg(ep.get("cover_bg"), fallback_bg)
    draw_pill(
        bg, "加拿大局长技术团队 · 实名开发维护", f_semi(28), W // 2, 58,
        (18, 16, 38, 218), (248, 206, 98, 185), (255, 240, 184, 255), px=34, py=13
    )
    d = ImageDraw.Draw(bg)
    h1 = ep.get("cover_h1", ep["short_title"])
    h2 = ep.get("cover_h2", ep["topic"])
    # Auto-fit title font size
    sz1 = 104 if len(h1) <= 6 else 84
    sz2 = 72 if len(h2) <= 9 else 58
    for text, y, sz, col in [
        (h1, 910, sz1, (255, 222, 108, 255)),
        (h2, 1052, sz2, (255, 252, 240, 255)),
        ("https://ailgns.dev/", 1172, 50, (168, 236, 255, 255)),
    ]:
        f = f_bold(sz)
        b = d.textbbox((0, 0), text, font=f)
        if (b[2] - b[0]) > W - 90:
            f = f_bold(int(sz * (W - 90) / max(1, b[2] - b[0])))
            b = d.textbbox((0, 0), text, font=f)
        tx = int(W / 2 - (b[2] - b[0]) / 2 - b[0])
        d.text((tx, y + 5), text, font=f, fill=(0, 0, 0, 185))
        d.text((tx, y), text, font=f, fill=col)

    tags = ep.get("cover_tags", [])[:6]
    cols = 3 if len(tags) > 4 else 2
    for idx, tg in enumerate(tags):
        r, c = divmod(idx, cols)
        if cols == 3:
            cx = 215 + c * 325
        else:
            cx = 310 + c * 460
        cy = 1310 + r * 86
        draw_pill(bg, tg, f_semi(28), cx, cy, (24, 22, 48, 228), (246, 206, 104, 155), (255, 242, 198, 255), px=26, py=13)
    return bg


def build_cover_poster(ep, intro_base, total_dur, out_jpg):
    """Export crisp 540x960 course cover thumbnail for #/videos cards."""
    cov = intro_base.copy()
    # Top kicker badge
    draw_pill(
        cov, ep.get("cover_kicker", f"川普精讲 · {ep['badge']}"), f_bold(32), W // 2, 148,
        (245, 172, 22, 245), (255, 248, 210, 245), (36, 18, 0, 255), px=36, py=12
    )
    # Center translucent gold play circle over artwork
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    cx, cy, rad = W // 2, 540, 88
    od.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=(14, 15, 32, 165), outline=(255, 220, 104, 235), width=6)
    od.polygon([(cx - 26, cy - 36), (cx - 26, cy + 36), (cx + 42, cy)], fill=(255, 230, 126, 250))
    cov.alpha_composite(ov)

    # Bottom duration & voice badge
    mm, ss = divmod(int(round(total_dur)), 60)
    dur_txt = f"川普语音实拍 · 时长 {mm}:{ss:02d}"
    draw_pill(
        cov, dur_txt, f_semi(32), W // 2, 1620,
        (16, 16, 36, 235), (246, 206, 104, 175), (255, 244, 204, 255), px=38, py=16
    )
    d = ImageDraw.Draw(cov)
    url_line = "局长 OTC 官网直达：https://ailgns.dev/"
    uf = f_semi(30)
    ub = d.textbbox((0, 0), url_line, font=uf)
    d.text((int(W / 2 - (ub[2] - ub[0]) / 2 - ub[0]), 1768), url_line, font=uf, fill=(255, 218, 106, 245))

    cov.convert("RGB").resize((540, 960), Image.Resampling.LANCZOS).save(out_jpg, "JPEG", quality=88, optimize=True)


def build_outro_base(base_bg):
    frame = base_bg.copy()
    draw_pill(
        frame, "加拿大局长技术团队 · 实名开发维护", f_semi(28), W // 2, 108,
        (22, 20, 44, 220), (248, 206, 98, 180), (255, 240, 184, 255), px=34, py=13
    )
    d = ImageDraw.Draw(frame)
    for text, y, sz, col in [
        ("局长 OTC 服务站", 230, 88, (255, 222, 108, 255)),
        ("安全透明 · 零套路一站式体验", 350, 44, (236, 240, 255, 255)),
    ]:
        f = f_bold(sz)
        b = d.textbbox((0, 0), text, font=f)
        tx = int(W / 2 - (b[2] - b[0]) / 2 - b[0])
        d.text((tx, y + 4), text, font=f, fill=(0, 0, 0, 180))
        d.text((tx, y), text, font=f, fill=col)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(ov).rounded_rectangle(
        [140, 470, W - 140, 1340], radius=44, fill=(18, 18, 38, 235), outline=(248, 206, 98, 180), width=3
    )
    frame.alpha_composite(ov)

    qr = make_qr("https://ailgns.dev/", size=390)
    qx, qy = (W - 390) // 2, 540
    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(ov2).rounded_rectangle([qx - 22, qy - 22, qx + 412, qy + 412], radius=30, fill=(255, 255, 255, 255))
    frame.alpha_composite(ov2)
    frame.alpha_composite(qr, (qx, qy))

    d = ImageDraw.Draw(frame)
    for text, y, sz, col in [
        ("https://ailgns.dev/", 1015, 62, (255, 232, 136, 255)),
        ("扫码或钱包浏览器直接打开", 1110, 34, (220, 230, 250, 255)),
        ("支持 OKX / TP / 小狐狸等任意钱包", 1170, 28, (168, 182, 212, 255)),
        ("更多教程随时看 ailgns.dev/#/videos", 1240, 30, (134, 239, 172, 255)),
    ]:
        f = f_bold(sz) if sz >= 60 else f_semi(sz)
        b = d.textbbox((0, 0), text, font=f)
        d.text((int(W / 2 - (b[2] - b[0]) / 2 - b[0]), y), text, font=f, fill=col)
    return frame


def render_header(frame, step_txt, title_txt):
    draw_pill(
        frame, step_txt, f_semi(28), W // 2, 46,
        (28, 22, 54, 220), (248, 206, 98, 185), (255, 234, 150, 255), px=34, py=11
    )
    d = ImageDraw.Draw(frame)
    tf = f_bold(54)
    tb = d.textbbox((0, 0), title_txt, font=tf)
    if (tb[2] - tb[0]) > W - 80:
        tf = f_bold(int(54 * (W - 80) / max(1, tb[2] - tb[0])))
        tb = d.textbbox((0, 0), title_txt, font=tf)
    tx = int(W / 2 - (tb[2] - tb[0]) / 2 - tb[0])
    d.text((tx, 134), title_txt, font=tf, fill=(0, 0, 0, 180))
    d.text((tx, 130), title_txt, font=tf, fill=(255, 250, 236, 255))


def render_subtitle_and_footer(frame, sub_text, global_prog):
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    od.rectangle([0, 0, W, 10], fill=(255, 255, 255, 28))
    od.rectangle([0, 0, int(W * max(0.01, min(1.0, global_prog))), 10], fill=(250, 204, 82, 255))

    bx1, by1, bx2, by2 = 44, 1586, W - 44, 1814
    od.rounded_rectangle([bx1, by1, bx2, by2], radius=28, fill=(12, 13, 28, 228), outline=(246, 206, 104, 145), width=2)
    frame.alpha_composite(ov)

    d = ImageDraw.Draw(frame)
    sfont = f_bold(37)
    lines = wrap_cn(d, sub_text, sfont, (bx2 - bx1) - 64)[:2]
    line_h = 56
    sy = by1 + (by2 - by1 - len(lines) * line_h) // 2 + 4
    for ln in lines:
        b = d.textbbox((0, 0), ln, font=sfont)
        tx = int(W / 2 - (b[2] - b[0]) / 2 - b[0])
        d.text((tx, sy + 2), ln, font=sfont, fill=(0, 0, 0, 180))
        d.text((tx, sy), ln, font=sfont, fill=(255, 250, 232, 255))
        sy += line_h

    url_line = "局长 OTC 官网直达：https://ailgns.dev/"
    uf = f_semi(30)
    ub = d.textbbox((0, 0), url_line, font=uf)
    d.text((int(W / 2 - (ub[2] - ub[0]) / 2 - ub[0]), 1844), url_line, font=uf, fill=(255, 218, 106, 240))


def render_episode(ep, voice_engine, base_bg, phone_stage_bg, outro_base, phone_mask):
    t0 = time.time()
    os.makedirs(OUT_DIR, exist_ok=True)
    slug = ep["slug"]
    out_mp4 = os.path.join(OUT_DIR, f"{slug}.mp4")
    out_jpg = os.path.join(OUT_DIR, f"{slug}.jpg")

    log(f"🎬 开始生成 [{slug}] {ep['title']} …")
    mix_wav, timeline, total_dur = prepare_episode_audio(ep, voice_engine)
    total_frames = int(math.ceil(total_dur * FPS))

    intro_base = build_intro_base(ep, base_bg)
    build_cover_poster(ep, intro_base, total_dur, out_jpg)

    PW, PH = 600, 1298
    PX, PY = (W - PW) // 2, 242
    scenes_by_key = {s["key"]: s for s in ep["scenes"]}

    shots, screen_bases = {}, {}
    for sc in ep["scenes"]:
        if sc["kind"] == "screen":
            im = Image.open(sc["_shot_path"]).convert("RGBA")
            shots[sc["key"]] = im.resize((int(PW * 1.08), int(PH * 1.08)), Image.Resampling.LANCZOS)
            sb = phone_stage_bg.copy()
            render_header(sb, sc["step"], sc["title"])
            screen_bases[sc["key"]] = sb

    tmp_mp4 = out_mp4 + ".tmp.mp4"
    cmd = [
        FFMPEG, "-y", "-loglevel", "warning",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "pipe:0",
        "-i", mix_wav,
        "-c:v", "libx264", "-preset", "medium", "-crf", "22", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart",
        "-shortest",
        tmp_mp4,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    black_bg = Image.new("RGBA", (W, H), (8, 9, 18, 255))

    try:
        for fidx in range(total_frames):
            t = fidx / FPS
            seg = timeline[-1]
            for item in timeline:
                if item["start"] <= t < item["end"]:
                    seg = item
                    break
            key = seg["key"]
            sc = scenes_by_key[key]
            local_t = max(0.0, t - seg["start"])
            u = min(1.0, local_t / max(0.01, seg["dur"]))
            g_prog = t / max(0.01, total_dur)
            parts = sc["sub_parts"]
            sub_txt = parts[0] if u < 0.48 else parts[1]

            if sc["kind"] == "intro":
                scale = 1.0 + 0.045 * u
                nw, nh = int(W * scale), int(H * scale)
                zoomed = intro_base.resize((nw, nh), Image.Resampling.BILINEAR)
                cx0, cy0 = (nw - W) // 2, (nh - H) // 2
                frame = zoomed.crop((cx0, cy0, cx0 + W, cy0 + H)).copy()
                render_subtitle_and_footer(frame, sub_txt, g_prog)
            elif sc["kind"] == "outro":
                frame = outro_base.copy()
                pulse = 0.5 + 0.5 * math.sin(local_t * 5.0)
                ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
                ImageDraw.Draw(ov).rounded_rectangle(
                    [136, 466, W - 136, 1344], radius=48,
                    outline=(255, 224, 110, int(90 + 130 * pulse)), width=4
                )
                frame.alpha_composite(ov)
                render_subtitle_and_footer(frame, sub_txt, g_prog)
            else:
                frame = screen_bases[key].copy()
                s_src = shots[key]
                sw, sh = s_src.size
                z = 1.0 + 0.032 * (0.5 - 0.5 * math.cos(math.pi * u))
                crop_w = int(PW * (sw / PW) / z)
                crop_h = int(PH * (sh / PH) / z)
                ox = (sw - crop_w) // 2
                oy = int((sh - crop_h) * 0.22)
                screen_img = s_src.crop((ox, oy, ox + crop_w, oy + crop_h)).resize((PW, PH), Image.Resampling.BILINEAR)
                frame.paste(screen_img, (PX, PY), phone_mask)

                hl_alpha = min(1.0, local_t / 0.35)
                pulse = 0.5 + 0.5 * math.sin(local_t * 6.0)
                rx1, ry1, rx2, ry2 = sc["hl"]
                hx1, hy1 = int(PX + rx1 * PW), int(PY + ry1 * PH)
                hx2, hy2 = int(PX + rx2 * PW), int(PY + ry2 * PH)

                ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
                od = ImageDraw.Draw(ov)
                od.rounded_rectangle([hx1 - 5, hy1 - 5, hx2 + 5, hy2 + 5], radius=24,
                                     outline=(255, 196, 36, int((75 + 95 * pulse) * hl_alpha)), width=10)
                od.rounded_rectangle([hx1, hy1, hx2, hy2], radius=20,
                                     outline=(255, 232, 120, int(245 * hl_alpha)), width=5)

                if sc.get("hl_extra_top") and u > 0.45:
                    ex1, ey1, ex2, ey2 = sc["hl_extra_top"]
                    od.rounded_rectangle(
                        [int(PX + ex1 * PW), int(PY + ey1 * PH), int(PX + ex2 * PW), int(PY + ey2 * PH)],
                        radius=14, outline=(255, 90, 70, int(170 + 85 * pulse)), width=5
                    )
                frame.alpha_composite(ov)

                if sc.get("hl_label") and hl_alpha > 0.2:
                    pos = sc.get("hl_pos", "top")
                    if pos == "bottom":
                        ly = min(PY + PH - 56, hy2 - 20)
                    elif pos == "top_border":
                        ly = max(PY + 18, hy1 - 24)
                    else:
                        ly = max(PY + 18, hy1 - 52)
                    bob = int(4 * math.sin(local_t * 5.2))
                    # Clamp center x so pill never overflows phone frame edge
                    draw_pill(
                        frame, sc["hl_label"], f_bold(25), max(PX + 180, min(PX + PW - 180, (hx1 + hx2) // 2)),
                        ly + bob, (245, 172, 22, int(248 * hl_alpha)), (255, 248, 210, int(245 * hl_alpha)),
                        (38, 18, 0, int(255 * hl_alpha)), px=24, py=9
                    )

                render_subtitle_and_footer(frame, sub_txt, g_prog)

            if t < 0.25:
                frame = Image.blend(black_bg, frame, t / 0.25)
            elif total_dur - t < 0.35:
                frame = Image.blend(black_bg, frame, max(0.0, (total_dur - t) / 0.35))

            proc.stdin.write(frame.convert("RGB").tobytes())
    finally:
        proc.stdin.close()
        rc = proc.wait()
        if rc != 0:
            raise RuntimeError(f"ffmpeg failed for {slug} with rc={rc}")

    os.replace(tmp_mp4, out_mp4)
    size_bytes = os.path.getsize(out_mp4)
    h = hashlib.sha256(open(out_mp4, "rb").read()).hexdigest()[:10]
    log(f"  ✅ 完成 [{slug}] {total_dur:.1f}s · {size_bytes/1048576:.2f} MB · v={h} (耗时 {time.time()-t0:.1f}s)")
    return {"duration": round(total_dur, 1), "size": size_bytes, "v": h}


# ---------------------------------------------------------------------------
# 4. Atomic Upload to HK CN2 Server + Live Verification
# ---------------------------------------------------------------------------
def build_manifest(state):
    items = []
    for ep in sorted(EPISODES, key=lambda x: x["order"]):
        slug = ep["slug"]
        st = state.get("episodes", {}).get(slug)
        if not st:
            continue
        v = st["v"]
        items.append({
            "slug": slug,
            "order": ep["order"],
            "badge": ep["badge"],
            "topic": ep["topic"],
            "cat": ep["cat"],
            "title": ep["title"],
            "short_title": ep["short_title"],
            "summary": ep["summary"],
            "duration": st["duration"],
            "size": st["size"],
            "v": v,
            "updated_at": st["updated_at"],
            "video": f"/tutorials/{slug}.mp4?v={v}",
            "poster": f"/tutorials/{slug}.jpg?v={v}",
        })
    return {
        "schema": 1,
        "series": "局长 OTC 川普实拍精讲",
        "updated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "count": len(items),
        "items": items,
    }


def upload_and_verify(manifest):
    os.makedirs(OUT_DIR, exist_ok=True)
    mf_local = os.path.join(OUT_DIR, "manifest.json")
    with open(mf_local, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    log(f"🚀 自动上传视频与封面到香港 CN2 节点 ({REMOTE_HOST}:{REMOTE_DIR}) …")
    # Check existing remote file sizes so unchanged MP4/JPG are skipped cleanly (zero rsync dependency)
    rem_out = subprocess.check_output(
        ["ssh", "-o", "BatchMode=yes", REMOTE_HOST,
         f"mkdir -p {REMOTE_DIR} && stat -c '%n %s' {REMOTE_DIR}/*.mp4 {REMOTE_DIR}/*.jpg 2>/dev/null || true"],
        text=True,
    )
    remote_sizes = {}
    for ln in rem_out.splitlines():
        parts = ln.strip().rsplit(" ", 1)
        if len(parts) == 2 and parts[1].isdigit():
            remote_sizes[os.path.basename(parts[0])] = int(parts[1])

    # Determine which local files to upload (always upload JPG covers; upload MP4 if size differs or forced)
    to_push = []
    for it in manifest["items"]:
        for ext in (".mp4", ".jpg"):
            fn = f"{it['slug']}{ext}"
            lp = os.path.join(OUT_DIR, fn)
            if not os.path.exists(lp):
                continue
            lsz = os.path.getsize(lp)
            if ext == ".jpg" or remote_sizes.get(fn) != lsz:
                to_push.append((fn, lp))

    for fn, lp in to_push:
        log(f"  ↑ 上传 {fn} ({os.path.getsize(lp)/1048576:.2f} MB) …")
        subprocess.run(["scp", "-q", lp, f"{REMOTE_HOST}:{REMOTE_DIR}/{fn}.tmp"], check=True)
        subprocess.run(
            ["ssh", "-o", "BatchMode=yes", REMOTE_HOST,
             f"chmod 644 {REMOTE_DIR}/{fn}.tmp && mv {REMOTE_DIR}/{fn}.tmp {REMOTE_DIR}/{fn}"],
            check=True,
        )

    # Atomic manifest swap so visitors never see partial updates
    subprocess.run(["scp", "-q", mf_local, f"{REMOTE_HOST}:{REMOTE_DIR}/manifest.json.tmp"], check=True)
    subprocess.run(
        ["ssh", "-o", "BatchMode=yes", REMOTE_HOST,
         f"chmod 644 {REMOTE_DIR}/manifest.json.tmp && mv {REMOTE_DIR}/manifest.json.tmp {REMOTE_DIR}/manifest.json"],
        check=True,
    )
    log("🔍 自动线上验收中…")
    mf_url = f"{PUBLIC_BASE}/tutorials/manifest.json?_={int(time.time())}"
    req = urllib.request.Request(mf_url, headers={"User-Agent": "ailgns-tutorial-studio/2.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        live_mf = json.loads(r.read().decode("utf-8"))
    assert live_mf.get("count") == manifest["count"], f"manifest count mismatch: {live_mf.get('count')} != {manifest['count']}"
    for it in live_mf["items"]:
        v_url = PUBLIC_BASE + it["video"]
        hreq = urllib.request.Request(v_url, method="HEAD", headers={"User-Agent": "ailgns-tutorial-studio/2.0"})
        with urllib.request.urlopen(hreq, timeout=20) as hr:
            assert hr.status == 200, f"video {v_url} status {hr.status}"
            ar = hr.headers.get("Accept-Ranges", "")
            assert "bytes" in ar.lower(), f"missing Accept-Ranges on {v_url}: {ar}"
    log(f"✅ 线上验收通过：{live_mf['count']} 集视频 + 封面 + Range 秒播头全部正常！")


def load_state():
    if os.path.exists(STATE_PATH):
        try:
            with open(STATE_PATH, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {"episodes": {}}


def save_state(state):
    os.makedirs(os.path.dirname(STATE_PATH), exist_ok=True)
    tmp = STATE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=2)
    os.replace(tmp, STATE_PATH)


def main():
    ap = argparse.ArgumentParser(description="局长 OTC 全自动视频教程工坊")
    ap.add_argument("--all", action="store_true", help="处理目录中的全部教程")
    ap.add_argument("--only", type=str, default="", help="仅处理指定 slug（逗号分隔）")
    ap.add_argument("--force", action="store_true", help="强制重新渲染，无视视觉与脚本缓存")
    ap.add_argument("--no-upload", action="store_true", help="只本地渲染，不上传香港节点")
    ap.add_argument("--upload-only", action="store_true", help="只同步现有成品与 manifest 到香港节点")
    args = ap.parse_args()

    os.makedirs(WORK_DIR, exist_ok=True)
    state = load_state()

    if args.upload_only:
        mf = build_manifest(state)
        upload_and_verify(mf)
        return

    if args.only:
        want = set(x.strip() for x in args.only.split(",") if x.strip())
        target = [ep for ep in EPISODES if ep["slug"] in want]
    else:
        target = list(EPISODES)

    if not target:
        raise SystemExit("未匹配到任何教程 slug")

    capture_episodes(target)

    # Decide which episodes need rendering
    to_render = []
    new_sigs_map = {}
    for ep in target:
        slug = ep["slug"]
        shash = episode_script_hash(ep)
        sigs = {sc["key"]: visual_sig(sc["_shot_path"]) for sc in ep["scenes"] if sc["kind"] == "screen"}
        new_sigs_map[slug] = (shash, sigs)
        prev = state.get("episodes", {}).get(slug, {})
        mp4_ok = os.path.exists(os.path.join(OUT_DIR, f"{slug}.mp4"))
        jpg_ok = os.path.exists(os.path.join(OUT_DIR, f"{slug}.jpg"))
        vdiff = max_visual_diff(prev.get("visual_sigs"), sigs)
        reason = None
        if args.force:
            reason = "force"
        elif not (mp4_ok and jpg_ok):
            reason = "missing_output"
        elif prev.get("script_hash") != shash:
            reason = "script_changed"
        elif vdiff > VISUAL_DIFF_THRESHOLD:
            reason = f"ui_changed(diff={vdiff:.2f})"
        if reason:
            log(f"🔄 需要更新 [{slug}] 原因: {reason}")
            to_render.append(ep)
        else:
            log(f"⏭️ 跳过 [{slug}] 界面与脚本均未变化 (diff={vdiff:.2f})")

    if to_render:
        base_bg = make_bg_canvas()
        outro_base = build_outro_base(base_bg)
        PW, PH = 600, 1298
        PX, PY, PRAD = (W - PW) // 2, 242, 52
        phone_mask = build_phone_mask(PW, PH, PRAD)
        bezel = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(bezel).rounded_rectangle(
            [PX - 16, PY - 16, PX + PW + 16, PY + PH + 16], radius=PRAD + 14,
            fill=(14, 15, 24, 255), outline=(245, 206, 110, 155), width=3
        )
        glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(glow).rounded_rectangle(
            [PX - 12, PY - 12, PX + PW + 12, PY + PH + 12], radius=PRAD + 12, fill=(139, 92, 246, 55)
        )
        phone_stage_bg = Image.alpha_composite(Image.alpha_composite(base_bg, glow.filter(ImageFilter.GaussianBlur(28))), bezel)

        voice_engine = VoiceEngine()
        now_iso = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
        for ep in to_render:
            slug = ep["slug"]
            meta = render_episode(ep, voice_engine, base_bg, phone_stage_bg, outro_base, phone_mask)
            shash, sigs = new_sigs_map[slug]
            state.setdefault("episodes", {})[slug] = {
                "script_hash": shash,
                "visual_sigs": sigs,
                "duration": meta["duration"],
                "size": meta["size"],
                "v": meta["v"],
                "updated_at": now_iso,
            }
            save_state(state)

    manifest = build_manifest(state)
    if not args.no_upload:
        if to_render or args.force or not os.path.exists(os.path.join(OUT_DIR, "manifest.json")):
            upload_and_verify(manifest)
        else:
            log("✨ 全部教程均为最新，无需重复上传。")
    log("🎉 本次全自动视频教程任务完成！")


if __name__ == "__main__":
    main()
