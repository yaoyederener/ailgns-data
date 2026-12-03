#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎬 AiLGNS 海外官号级品牌动效渲染引擎（风格 B1）
全自动将会议核心观点 + 英/韩/印纯外语配音渲染为 1080×1920 零中文穿帮的品牌动态大片：
  - 顶部官方 AiLGNS 双螺旋 Logo + 实时绿点 + 语种简报徽章
  - 中央暗黑磨砂玻璃主卡 + 官方代币 Logo 矩阵（LGNS / AiLGNS / Anubis / gLGNS / fLGNS 动态聚焦高亮）
  - 3 幕动态数据大字卡片（DeepSeek 自动从演讲提炼核心数字与卖点，ASS/HarfBuzz 渲染保证英/韩/印零乱码）
  - 32 柱语音驱动实时声波律动条（严格随真实外语配音振幅跳动）
  - 底部官方 AiLGNS Logo + ailgns.dev 导流胶囊 + 丝滑底部进度条
  - 零版权风险 Web3 氛围电子和弦底乐（-25 dB 轻垫底，配合场景切换柔和过渡音）
"""
import math
import os
import platform
import random
import re
import subprocess
import tempfile
import textwrap
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.join(SCRIPT_DIR, "assets")

W, H, FPS = 1080, 1920, 24

# 3 幕配色变体（按皮肤起始轮换，既高级又天然防重）
SCENE_PALETTES = [
    {"accent": (139, 92, 246), "gold": (250, 204, 21), "accent_ass": "&H00F65C8B", "gold_ass": "&H0015CCFA"},  # Royal Violet + Gold
    {"accent": (16, 185, 129), "gold": (110, 231, 183), "accent_ass": "&H0081B910", "gold_ass": "&H00B7E76E"},  # Obsidian Emerald + Mint
    {"accent": (245, 158, 11), "gold": (253, 224, 71), "accent_ass": "&H000B9EF5", "gold_ass": "&H0047E0FD"},  # Royal Gold
    {"accent": (59, 130, 246), "gold": (147, 197, 253), "accent_ass": "&H00F6823B", "gold_ass": "&H00FDC593"},  # Sapphire Blue
    {"accent": (192, 38, 211), "gold": (240, 171, 252), "accent_ass": "&H00D326C0", "gold_ass": "&H00FCABF0"},  # Amethyst Neon
]

TOKEN_META = {
    "lgns": ("token_lgns.png", "LGNS", (217, 119, 6)),
    "ailgns": ("token_ailgns.png", "AiLGNS", (139, 92, 246)),
    "anubis": ("token_anubis.png", "ANUBIS", (239, 68, 68)),
    "glgns": ("token_glgns.png", "gLGNS", (234, 179, 8)),
    "flgns": ("token_flgns.png", "fLGNS", (16, 185, 129)),
}


def _load_latin_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    cands = [
        "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/SFNS.ttf",
    ]
    for p in cands:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def _load_logo(filename: str) -> Image.Image | None:
    p = os.path.join(ASSETS_DIR, filename)
    if not os.path.exists(p):
        return None
    try:
        return Image.open(p).convert("RGBA")
    except Exception:
        return None


def _make_circular_badge(img: Image.Image, diam: int, ring_rgb: tuple, glow: bool = False) -> Image.Image:
    """将代币图标裁剪为抗锯齿圆形徽章并加金属光泽外环与可选霓虹光晕"""
    pad = 22 if glow else 8
    size = diam + pad * 2
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    cx, cy = size // 2, size // 2

    if glow:
        g = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        gd = ImageDraw.Draw(g)
        r = diam // 2 + 8
        gd.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(*ring_rgb, 145))
        g = g.filter(ImageFilter.GaussianBlur(radius=11))
        canvas.alpha_composite(g)

    # 暗色圆形底盘（让透明底 Logo 如 Anubis 在暗色卡片上清晰锐利）
    d = ImageDraw.Draw(canvas)
    r0 = diam // 2
    d.ellipse((cx - r0 - 3, cy - r0 - 3, cx + r0 + 3, cy + r0 + 3), fill=(18, 14, 34, 245))

    # 高倍率超采样圆形蒙版保证边缘丝滑无锯齿
    ss = 2
    inner = diam - 6
    src = img.resize((inner * ss, inner * ss), Image.Resampling.LANCZOS)
    mask = Image.new("L", (inner * ss, inner * ss), 0)
    md = ImageDraw.Draw(mask)
    md.ellipse((0, 0, inner * ss - 1, inner * ss - 1), fill=255)
    circ = Image.new("RGBA", (inner * ss, inner * ss), (0, 0, 0, 0))
    circ.paste(src, (0, 0), mask)
    circ = circ.resize((inner, inner), Image.Resampling.LANCZOS)
    canvas.alpha_composite(circ, (cx - inner // 2, cy - inner // 2))

    # 外圈亮边
    d.ellipse(
        (cx - r0 - 2, cy - r0 - 2, cx + r0 + 2, cy + r0 + 2),
        outline=(*ring_rgb, 240 if glow else 165),
        width=3 if glow else 2,
    )
    return canvas


def _make_grid_overlay() -> Image.Image:
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for x in range(0, W, 90):
        d.line([(x, 0), (x, H)], fill=(255, 255, 255, 10), width=1)
    for y in range(0, H, 90):
        d.line([(0, y), (W, y)], fill=(255, 255, 255, 10), width=1)
    return im


def _make_glow_blob(size: int, rgb: tuple, alpha: int) -> Image.Image:
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cx, cy, r = size // 2, size // 2, size // 2
    for step in range(16, 0, -1):
        frac = step / 16.0
        rr = int(r * frac)
        a = int(alpha * ((1.0 - frac) ** 1.8) / 3.0)
        if a > 0:
            d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=(*rgb, a))
    return im.filter(ImageFilter.GaussianBlur(radius=size // 10))


def _render_scene_plate(
    scene_idx: int,
    n_scenes: int,
    pal: dict,
    focus_token: str,
    grid: Image.Image,
    ailgns_mark: Image.Image | None,
    token_imgs: dict,
    f_ticker: ImageFont.FreeTypeFont,
    glow_shift: tuple,
) -> Image.Image:
    """预渲染单幕 1080×1920 品牌玻璃卡片与官方 Logo 底图（只需画 3 次，极大提速）"""
    accent = pal["accent"]
    gold = pal["gold"]

    bg = Image.new("RGBA", (W, H), (9, 6, 18, 255))
    g1 = _make_glow_blob(920, accent, 195)
    g2 = _make_glow_blob(740, gold, 115)
    bg.alpha_composite(g1, (-180 + glow_shift[0], 110 + glow_shift[1]))
    bg.alpha_composite(g2, (420 - glow_shift[0], 1030 - glow_shift[1]))
    bg.alpha_composite(grid, (0, 0))

    d = ImageDraw.Draw(bg)

    # 1. 顶部官方品牌胶囊（紧致居中，左置 AiLGNS 双螺旋 Logo + 呼吸绿点 + ailgns.dev）
    pill_w, pill_h = 600, 74
    px, py = (W - pill_w) // 2, 124
    d.rounded_rectangle(
        (px, py, px + pill_w, py + pill_h),
        radius=37,
        fill=(20, 15, 38, 225),
        outline=(*accent, 165),
        width=2,
    )
    if ailgns_mark is not None:
        mk = ailgns_mark.resize((46, 46), Image.Resampling.LANCZOS)
        bg.alpha_composite(mk, (px + 20, py + 14))

    # 场景切换指示条（3 段式）
    bar_y = 224
    bar_widths = [68 if i == scene_idx else 26 for i in range(n_scenes)]
    tot_bw = sum(bar_widths) + 18 * (n_scenes - 1)
    bx = (W - tot_bw) // 2
    for i, bw in enumerate(bar_widths):
        col = (*gold, 245) if i == scene_idx else (255, 255, 255, 58)
        d.rounded_rectangle((bx, bar_y, bx + bw, bar_y + 8), radius=4, fill=col)
        bx += bw + 18

    # 2. 中央奢华磨砂玻璃主卡（x=66..1014, y=276..1116）
    card_w, card_h = 948, 840
    cx, cy = (W - card_w) // 2, 276
    # 柔和外发光描边
    d.rounded_rectangle((cx - 5, cy - 5, cx + card_w + 5, cy + card_h + 5), radius=52, outline=(*accent, 85), width=6)
    # 主卡本体
    d.rounded_rectangle((cx, cy, cx + card_w, cy + card_h), radius=48, fill=(16, 12, 32, 232), outline=(*accent, 215), width=3)
    # 顶部玻璃高光线
    d.line([(cx + 68, cy + 3), (cx + card_w - 68, cy + 3)], fill=(255, 255, 255, 95), width=2)

    # 卡片右上角淡雅 AiLGNS 品牌水印（9% 透明度，增添机构质感）
    if ailgns_mark is not None:
        wm = ailgns_mark.resize((210, 210), Image.Resampling.LANCZOS).copy()
        r_c, g_c, b_c, a_c = wm.split()
        a_c = a_c.point(lambda v: int(v * 0.085))
        wm = Image.merge("RGBA", (r_c, g_c, b_c, a_c))
        bg.alpha_composite(wm, (cx + card_w - 236, cy + 24))

    # 3. 卡片上部：官方代币 Logo 矩阵条（以 AiLGNS 代币为核心 C 位居中放大发光，两侧辅以 LGNS / 关联生态币标）
    side_right = focus_token if focus_token in ("anubis", "glgns", "flgns") else "anubis"
    trio = ["lgns", "ailgns", side_right]

    row_cy = cy + 96
    positions = [W // 2 - 196, W // 2, W // 2 + 196]
    # 细微发光连接线串联 3 枚币标
    d.line([(positions[0] + 44, row_cy), (positions[1] - 62, row_cy)], fill=(*accent, 125), width=2)
    d.line([(positions[1] + 62, row_cy), (positions[2] - 44, row_cy)], fill=(*accent, 125), width=2)

    for idx_t, tk in enumerate(trio):
        is_center = idx_t == 1
        _, ticker, ring_c = TOKEN_META[tk]
        img_t = token_imgs.get(tk) or ailgns_mark
        diam = 100 if is_center else 62
        if img_t is not None:
            badge = _make_circular_badge(img_t, diam, gold if is_center else ring_c, glow=is_center)
            bg.alpha_composite(badge, (positions[idx_t] - badge.width // 2, row_cy - badge.height // 2))
        # 下方代币英文符号标签
        tb = d.textbbox((0, 0), ticker, font=f_ticker)
        tw = tb[2] - tb[0]
        ty = row_cy + (60 if is_center else 44)
        t_col = (*gold, 255) if is_center else (188, 182, 218, 200)
        d.text((positions[idx_t] - tw // 2, ty), ticker, font=f_ticker, fill=t_col)

    # 分隔细线（把代币条与下方数据主区优雅分开）
    d.line([(cx + 90, cy + 190), (cx + card_w - 90, cy + 190)], fill=(255, 255, 255, 28), width=1)

    # 4. 底部官方品牌 CTA 胶囊（紧致居中，左置 AiLGNS Logo + https://ailgns.dev）
    cta_w, cta_h = 780, 92
    cta_x, cta_y = (W - cta_w) // 2, 1656
    d.rounded_rectangle(
        (cta_x, cta_y, cta_x + cta_w, cta_y + cta_h),
        radius=46,
        fill=(22, 16, 40, 238),
        outline=(*gold, 215),
        width=3,
    )
    if ailgns_mark is not None:
        mk2 = ailgns_mark.resize((52, 52), Image.Resampling.LANCZOS)
        bg.alpha_composite(mk2, (cta_x + 22, cta_y + 20))

    return bg.convert("RGB")


def _mix_ambient_bgm(dub_wav: str, out_wav: str, total_dur: float, spans: list) -> np.ndarray:
    """
    将纯净外语配音与零版权 Web3 氛围电子和弦底乐混合（-25 dB 轻托底），
    同时返回按 24fps 计算好的逐帧人声 RMS 振幅数组（用于驱动声波律动条）。
    """
    with wave.open(dub_wav, "rb") as wf:
        sr = wf.getframerate()
        nch = wf.getnchannels()
        raw = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    if nch == 2:
        mono = 0.5 * (raw[0::2] + raw[1::2])
    else:
        mono = raw

    n_samples = max(len(mono), int(math.ceil(total_dur * sr)))
    voice = np.zeros(n_samples, dtype=np.float32)
    voice[:len(mono)] = mono

    # 合成柔和暗奢 Web3 和弦垫底（Am9 -> Fmaj7 -> G6）
    t_arr = np.arange(n_samples, dtype=np.float32) / sr
    pad = np.zeros(n_samples, dtype=np.float32)
    chords = [
        [110.0, 164.81, 220.0, 261.63, 329.63, 493.88],
        [87.31, 130.81, 174.61, 220.0, 261.63, 329.63],
        [98.00, 146.83, 196.00, 246.94, 329.63, 392.00],
    ]
    for si, (s0, s1) in enumerate(spans):
        ch = chords[si % len(chords)]
        i0, i1 = int(s0 * sr), min(n_samples, int(s1 * sr))
        if i1 <= i0 + 10:
            continue
        lt = t_arr[i0:i1]
        env = np.ones_like(lt)
        fade = min(int(0.55 * sr), len(env) // 3)
        if fade > 0:
            env[:fade] = np.linspace(0.0, 1.0, fade)
            env[-fade:] = np.linspace(1.0, 0.0, fade)
        seg = np.zeros_like(lt)
        for fi, freq in enumerate(ch):
            amp = 0.20 if fi == 0 else (0.11 if fi < 3 else 0.065)
            seg += amp * np.sin(2.0 * math.pi * freq * lt + fi * 0.65)
            seg += (amp * 0.22) * np.sin(2.0 * math.pi * (freq * 1.003) * lt)
        pulse = 0.86 + 0.14 * np.sin(2.0 * math.pi * 1.6 * lt)
        pad[i0:i1] += seg * env * pulse

    peak = float(np.max(np.abs(pad)))
    if peak > 1e-6:
        pad = pad / peak * 0.072

    # 切幕柔和低频过渡音
    for si in range(1, len(spans)):
        tc = spans[si][0]
        w_len = int(0.42 * sr)
        i0 = max(0, int((tc - 0.15) * sr))
        i1 = min(n_samples, i0 + w_len)
        if i1 > i0 + 8:
            lt = np.linspace(0.0, 1.0, i1 - i0, dtype=np.float32)
            whoosh = np.sin(2.0 * math.pi * (115.0 - 65.0 * lt) * lt) * (np.sin(math.pi * lt) ** 2) * 0.12
            pad[i0:i1] += whoosh

    # 立体声混音（人声居中清晰，底乐微宽）
    voice_boost = voice * 1.08
    shift = min(280, n_samples // 4)
    left = np.clip(voice_boost + pad, -0.96, 0.96)
    right = np.clip(voice_boost + np.roll(pad, shift), -0.96, 0.96)
    stereo = np.stack([left, right], axis=1)
    pcm16 = (stereo * 32767.0).astype(np.int16)
    with wave.open(out_wav, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())

    # 逐帧人声 RMS（驱动 32 柱声波条）
    n_frames = max(1, int(math.ceil(total_dur * FPS)))
    rms = np.zeros(n_frames, dtype=np.float32)
    hop = max(1, sr // FPS)
    for fi in range(n_frames):
        s_a = fi * hop
        s_b = min(n_samples, s_a + hop)
        if s_b > s_a:
            seg = voice[s_a:s_b]
            rms[fi] = float(np.sqrt(np.mean(seg * seg)))
    p95 = float(np.percentile(rms, 95)) if len(rms) else 0.0
    if p95 > 1e-5:
        rms = np.clip(rms / p95, 0.0, 1.0)
    return rms


def _ass_time(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    cs = min(99, int(round((sec - math.floor(sec)) * 100)))
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _esc_ass(t: str) -> str:
    return t.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\n", "\\N")


def _wrap_text(text: str, lang: str, max_chars: int, max_lines: int = 2) -> str:
    t = re.sub(r"\s+", " ", text).strip()
    lines = textwrap.wrap(t, width=max_chars, break_long_words=True, break_on_hyphens=False)
    if not lines:
        return ""
    if len(lines) > max_lines:
        lines = lines[:max_lines]
    return "\\N".join(_esc_ass(x) for x in lines)


def _split_sub_beats(aligned_subs: list, lang: str, max_chars_per_line: int, max_lines: int = 2) -> list:
    """将较长的单句字幕按字数比例自动切分为高频 1~2 行短视频节奏拍，杜绝任何字幕超宽裁切"""
    max_beat = max_chars_per_line * max_lines
    out = []
    for seg in aligned_subs:
        txt = re.sub(r"\s+", " ", (seg.get("text") or "")).strip()
        if not txt:
            continue
        st_s, ed_s = float(seg["start"]), float(seg["end"])
        dur = ed_s - st_s
        if dur < 0.15:
            continue
        if len(txt) <= max_beat:
            out.append({"start": st_s, "end": ed_s, "text": txt})
            continue
        # 按词边界（英文/韩文/印地语均为空格分词）切成每段 <= max_beat 的紧凑字幕拍
        words = txt.split(" ")
        beats = []
        cur = []
        for w in words:
            cand = (" ".join(cur + [w])).strip()
            if cur and len(cand) > max_beat:
                beats.append(" ".join(cur))
                cur = [w]
            else:
                cur.append(w)
        if cur:
            if beats and len(" ".join(cur)) < max_chars_per_line // 2 and len(beats[-1]) + 1 + len(" ".join(cur)) <= max_beat + 6:
                beats[-1] += " " + " ".join(cur)
            else:
                beats.append(" ".join(cur))
        tot_len = sum(len(b) for b in beats) or 1
        cur_t = st_s
        for b in beats:
            bd = dur * (len(b) / tot_len)
            out.append({"start": cur_t, "end": cur_t + bd, "text": b})
            cur_t += bd
    return out


def _normalize_cards(cards: list, lang: str, title: str, hook: str, lang_meta: dict) -> list:
    """确保始终有 3 张结构完整、字数适中的动态数据卡片"""
    fallback = [
        {
            "eyebrow": "01 / WEB3 INSIGHT",
            "stat": "LGNS",
            "sub": (hook.splitlines()[0] if hook else title)[:46],
            "pills": ["AILGNS GLOBAL", "DEFI PROTOCOL"],
            "token": "lgns",
        },
        {
            "eyebrow": "02 / ECOSYSTEM",
            "stat": "ANUBIS L1",
            "sub": title[:46],
            "pills": ["OMNICHAIN", "HIGH SPEED"],
            "token": "anubis",
        },
        {
            "eyebrow": "03 / ZERO-FEE HUB",
            "stat": "0% FEE",
            "sub": lang_meta.get("cta", "ailgns.dev")[:46],
            "pills": ["AILGNS.DEV", "VERIFIED OTC"],
            "token": "ailgns",
        },
    ]
    out = []
    src = cards if isinstance(cards, list) else []
    for i in range(3):
        raw = src[i] if i < len(src) and isinstance(src[i], dict) else fallback[i]
        fb = fallback[i]
        tok = str(raw.get("token", fb["token"])).strip().lower()
        if tok not in TOKEN_META:
            tok = fb["token"]
        pills = raw.get("pills")
        if not isinstance(pills, list) or not pills:
            pills = fb["pills"]
        pills = [str(x).strip()[:22] for x in pills[:2] if str(x).strip()] or fb["pills"]
        out.append({
            "eyebrow": str(raw.get("eyebrow") or fb["eyebrow"]).strip()[:36],
            "stat": str(raw.get("stat") or fb["stat"]).strip()[:20],
            "sub": str(raw.get("sub") or fb["sub"]).strip()[:54],
            "pills": pills,
            "token": tok,
        })
    return out


def _write_branded_ass(
    ass_path: str,
    font_name: str,
    lang: str,
    lang_meta: dict,
    cards: list,
    spans: list,
    palettes: list,
    aligned_subs: list,
    total_dur: float,
) -> str:
    """生成全语种 HarfBuzz 精准排版 ASS 字幕（负责顶部品牌字、卡片内 3 幕动态数据文字、下方大字幕与底部 CTA）"""
    # 全部 Spacing=0 保证天城文（印地语）连字与韩文字距零破损
    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
ScaledBorderAndShadow: yes
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: TopLabel,{font_name},30,&H00F8F6FF,&H00FFFFFF,&H00120B24,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,4,0,0,0,1
Style: Eyebrow,{font_name},32,&H0015CCFA,&H00FFFFFF,&H00120B24,&H00000000,-1,0,0,0,100,100,0,0,1,1,0,5,60,60,0,1
Style: HeroStat,{font_name},126,&H00FFFFFF,&H00FFFFFF,&H00381C6B,&H64000000,-1,0,0,0,100,100,0,0,1,4,4,5,80,80,0,1
Style: CardSub,{font_name},38,&H00EAE4F8,&H00FFFFFF,&H00120B24,&H00000000,-1,0,0,0,100,100,0,0,1,2,1,5,95,95,0,1
Style: CardPill,{font_name},30,&H00FFFFFF,&H00FFFFFF,&H003E1C22,&HB83E1C22,-1,0,0,0,100,100,0,0,3,12,0,5,90,90,0,1
Style: KineticSub,{font_name},56,&H00FFFFFF,&H0015CCFA,&H000D0818,&H96000000,-1,0,0,0,100,100,0,0,1,4.5,3,8,72,72,0,1
Style: BottomCTA,{font_name},32,&H00FFFFFF,&H00FFFFFF,&H00120B24,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,4,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev = []
    t_end = _ass_time(total_dur)

    # 1. 顶部品牌标签（紧挨左侧 AiLGNS Logo + 动态绿点，x=344, y=161）
    badge_txt = lang_meta.get("brief_badge") or lang_meta.get("badge") or "AiLGNS GLOBAL · ailgns.dev"
    if "ailgns.dev" in badge_txt:
        bl, br = badge_txt.split("ailgns.dev", 1)
        badge_ass = f"{_esc_ass(bl)}{{\\c&H0015CCFA&}}ailgns.dev{{\\c&H00F8F6FF&}}{_esc_ass(br)}"
    else:
        badge_ass = _esc_ass(badge_txt)
    ev.append(f"Dialogue: 3,0:00:00.00,{t_end},TopLabel,,0,0,0,,{{\\an4\\pos(344,161)}}{badge_ass}")

    # 2. 底部 CTA 文案（紧挨左侧 AiLGNS Logo，x=242, y=1702，金字突出 https://ailgns.dev）
    cta_raw = lang_meta.get("cta", "0% Fee Web3 Hub  →  https://ailgns.dev")
    url_token = "https://ailgns.dev" if "https://ailgns.dev" in cta_raw else ("ailgns.dev" if "ailgns.dev" in cta_raw else "")
    if url_token:
        left_p, right_p = cta_raw.split(url_token, 1)
        cta_ass = f"{_esc_ass(left_p)}{{\\c&H0015CCFA&}}{_esc_ass(url_token)}{{\\c&H00FFFFFF&}}{_esc_ass(right_p)}"
    else:
        cta_ass = _esc_ass(cta_raw)
    ev.append(f"Dialogue: 3,0:00:00.00,{t_end},BottomCTA,,0,0,0,,{{\\an4\\pos(242,1702)}}{cta_ass}")

    # 3. 3 幕动态卡片文字（与底图 3 幕无缝同步淡入淡出）
    sub_wrap = 24 if lang == "ko" else (28 if lang == "hi" else 32)
    for si, (card, (s0, s1), pal) in enumerate(zip(cards, spans, palettes)):
        ts0, ts1 = _ass_time(s0), _ass_time(s1)
        gold_ass = pal["gold_ass"]
        acc_ass = pal["accent_ass"]
        # Eyebrow (y=520)
        ev.append(
            f"Dialogue: 2,{ts0},{ts1},Eyebrow,,0,0,0,,"
            f"{{\\an5\\pos(540,518)\\fad(220,160)\\c{gold_ass}&}}{_esc_ass(card['eyebrow'])}"
        )
        # Hero Stat（按字符长度自动缩放字号，永不超框）
        st_txt = card["stat"]
        st_len = len(st_txt)
        if lang == "ko":
            fs = 104 if st_len <= 7 else (84 if st_len <= 11 else 66)
        elif lang == "hi":
            fs = 102 if st_len <= 8 else (80 if st_len <= 13 else 64)
        else:
            fs = 132 if st_len <= 7 else (106 if st_len <= 11 else (84 if st_len <= 15 else 68))
        ev.append(
            f"Dialogue: 2,{ts0},{ts1},HeroStat,,0,0,0,,"
            f"{{\\an5\\pos(540,628)\\fs{fs}\\3c{acc_ass}&\\fad(240,160)}}{_esc_ass(st_txt)}"
        )
        # Subtitle (y=748)
        sub_wrapped = _wrap_text(card["sub"], lang, sub_wrap, max_lines=2)
        ev.append(
            f"Dialogue: 2,{ts0},{ts1},CardSub,,0,0,0,,"
            f"{{\\an5\\pos(540,748)\\fad(260,160)}}{sub_wrapped}"
        )
        # 2 个卖点标签胶囊 (y=852)
        pill_line = "   ·   ".join(card["pills"][:2])
        ev.append(
            f"Dialogue: 2,{ts0},{ts1},CardPill,,0,0,0,,"
            f"{{\\an5\\pos(540,852)\\fad(280,160)\\c{gold_ass}&}}{_esc_ass(pill_line)}"
        )

    # 4. 下方动态口播大字幕（自动切拍为高频 1~2 行，安全区 y=1235，永不超宽）
    cap_wrap = 18 if lang == "ko" else (24 if lang == "hi" else 24)
    for seg in _split_sub_beats(aligned_subs, lang, cap_wrap, max_lines=2):
        wrapped = _wrap_text(seg["text"], lang, cap_wrap, max_lines=2)
        ev.append(
            f"Dialogue: 2,{_ass_time(seg['start'])},{_ass_time(seg['end'])},KineticSub,,0,0,0,,"
            f"{{\\an8\\pos(540,1230)\\fad(90,70)}}{wrapped}"
        )

    with open(ass_path, "w", encoding="utf-8") as f:
        f.write(header + "\n".join(ev) + "\n")
    return ass_path


def render_branded_native_video(
    ff: str,
    dub_wav: str,
    aligned_subs: list,
    lang: str,
    font_name: str,
    lang_meta: dict,
    skin: dict,
    skin_offset: int,
    total_dur: float,
    title: str,
    hook: str,
    cards_raw: list,
    out_mp4: str,
) -> str:
    """
    渲染风格 B1 海外官号级品牌动效竖屏视频（1080×1920 @ 24fps）：
    预渲染 3 幕品牌卡片 + 官方 AiLGNS & 代币 Logo + 实时声波律动条 -> 管道直推 ffmpeg + ASS 字幕烧录。
    """
    os.makedirs(os.path.dirname(out_mp4), exist_ok=True)
    cards = _normalize_cards(cards_raw, lang, title, hook, lang_meta)
    n_scenes = len(cards)
    seg_dur = total_dur / n_scenes
    spans = [(i * seg_dur, total_dur if i == n_scenes - 1 else (i + 1) * seg_dur) for i in range(n_scenes)]
    palettes = [SCENE_PALETTES[(skin_offset + i) % len(SCENE_PALETTES)] for i in range(n_scenes)]

    # 载入官方 Logo 资产
    ailgns_mark = _load_logo("ailgns_mark.png")
    token_imgs = {k: _load_logo(v[0]) for k, v in TOKEN_META.items()}
    grid = _make_grid_overlay()
    f_ticker = _load_latin_font(22, bold=True)

    # 预渲染 3 幕底图（加轻微随机光斑偏移实现跨账号视觉防重）
    rng = random.Random(skin_offset * 997 + len(title))
    plates = []
    for si in range(n_scenes):
        shift = (rng.randint(-45, 45), rng.randint(-35, 35))
        plates.append(
            _render_scene_plate(
                si, n_scenes, palettes[si], cards[si]["token"],
                grid, ailgns_mark, token_imgs, f_ticker, shift
            )
        )

    with tempfile.TemporaryDirectory() as td:
        mix_wav = os.path.join(td, "mix_bgm.wav")
        rms = _mix_ambient_bgm(dub_wav, mix_wav, total_dur, spans)

        ass_path = os.path.join(td, f"branded_{lang}.ass")
        _write_branded_ass(ass_path, font_name, lang, lang_meta, cards, spans, palettes, aligned_subs, total_dur)
        ass_esc = ass_path.replace("\\", "/").replace(":", "\\:").replace("'", "\\'")

        vcodec = "h264_videotoolbox" if platform.system().lower() == "darwin" else "libx264"
        v_opts = (
            ["-c:v", "h264_videotoolbox", "-b:v", "4800k"]
            if vcodec == "h264_videotoolbox"
            else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21"]
        )

        cmd = [
            ff, "-y", "-hide_banner", "-loglevel", "warning",
            "-f", "rawvideo", "-vcodec", "rawvideo", "-pix_fmt", "rgb24",
            "-s", f"{W}x{H}", "-r", str(FPS), "-i", "pipe:0",
            "-i", mix_wav,
            "-vf", f"ass='{ass_esc}'",
            "-map", "0:v:0", "-map", "1:a:0",
            *v_opts,
            "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "160k",
            "-map_metadata", "-1",
            "-metadata", f"comment=ailgns-b1-{skin['id']}-{random.randint(100000, 999999)}",
            "-movflags", "+faststart",
            "-t", f"{total_dur:.2f}",
            out_mp4,
        ]

        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        n_frames = max(1, int(math.ceil(total_dur * FPS)))

        # 声波律动条常量
        n_bars = 32
        bar_w = 14
        bar_sp = 24
        viz_w = (n_bars - 1) * bar_sp + bar_w
        vx0 = (W - viz_w) // 2
        vy_mid = 1012
        bar_shapes = [
            math.exp(-2.2 * (abs(bi - (n_bars - 1) / 2.0) / ((n_bars - 1) / 2.0)) ** 2)
            for bi in range(n_bars)
        ]

        def _lerp_rgb(c1, c2, frac):
            return (
                int(c1[0] + (c2[0] - c1[0]) * frac),
                int(c1[1] + (c2[1] - c1[1]) * frac),
                int(c1[2] + (c2[2] - c1[2]) * frac),
            )

        try:
            for fi in range(n_frames):
                t = fi / FPS
                # 确定当前幕
                si = n_scenes - 1
                for idx_s, (s0, s1) in enumerate(spans):
                    if s0 <= t < s1:
                        si = idx_s
                        break
                s0, _ = spans[si]
                pal = palettes[si]
                accent = pal["accent"]
                gold = pal["gold"]

                # 切幕 0.38s 丝滑叠化过渡
                dt_in = t - s0
                if si > 0 and dt_in < 0.38:
                    alpha = max(0.0, min(1.0, dt_in / 0.38))
                    frame = Image.blend(plates[si - 1], plates[si], alpha)
                else:
                    frame = plates[si].copy()

                d = ImageDraw.Draw(frame)

                # 顶部实时呼吸绿点（位于 AiLGNS Logo 右侧，x=316..332）
                pulse_k = 0.55 + 0.45 * math.sin(t * 5.2)
                dot_c = (int(52 * pulse_k), int(211 * pulse_k), int(153 * pulse_k))
                d.ellipse((316, 153, 332, 169), fill=dot_c)

                # 实时 32 柱语音声波律动条
                amp = float(rms[min(fi, len(rms) - 1)])
                for bi in range(n_bars):
                    dist = abs(bi - (n_bars - 1) / 2.0) / ((n_bars - 1) / 2.0)
                    w_mod = 0.52 + 0.48 * math.sin(t * 13.5 + bi * 0.62)
                    bh = max(12, int(12 + 106 * amp * bar_shapes[bi] * w_mod))
                    bx = vx0 + bi * bar_sp
                    col = _lerp_rgb(accent, gold, 1.0 - dist)
                    d.rounded_rectangle((bx, vy_mid - bh // 2, bx + bar_w, vy_mid + bh // 2), radius=7, fill=col)

                # 底部平滑进度条
                prog_w = int(W * min(1.0, t / max(0.1, total_dur)))
                d.rectangle((0, H - 14, W, H), fill=(32, 26, 52))
                if prog_w > 0:
                    d.rectangle((0, H - 14, prog_w, H), fill=gold)

                proc.stdin.write(frame.tobytes())
        finally:
            if proc.stdin:
                proc.stdin.close()

        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"branded B1 ffmpeg exited with code {ret}")

    return out_mp4


def _render_anchor_overlay_png(
    scene_idx: int,
    n_scenes: int,
    pal: dict,
    focus_token: str,
    lang: str,
    grid: Image.Image,
    ailgns_mark: Image.Image | None,
    token_imgs: dict,
    f_ticker: ImageFont.FreeTypeFont,
    glow_shift: tuple,
    out_png: str,
) -> str:
    """
    预渲染数字人上下分屏的透明镂空前景蒙版 PNG（1080×1920 RGBA）：
      - 顶部 AiLGNS GLOBAL · ailgns.dev 胶囊
      - 上半屏紧凑 AiLGNS 品牌数据卡（x=66..1014, y=204..714，AiLGNS 代币绝对 C 位居中发光）
      - 下半屏全透明圆角演播室视窗（x=66..1014, y=752..1598，底部自带柔和暗角渐变托底字幕 + 左上角 AiLGNS DESK 标识）
      - 底部官方 AiLGNS + https://ailgns.dev 导流胶囊
    由单条 ffmpeg C 级滤镜直接把真实对口型数字人视频贴进透明窗口，单条压片仅需 ~8 秒！
    """
    accent = pal["accent"]
    gold = pal["gold"]

    bg = Image.new("RGBA", (W, H), (9, 6, 18, 255))
    g1 = _make_glow_blob(880, accent, 195)
    g2 = _make_glow_blob(720, gold, 120)
    bg.alpha_composite(g1, (-180 + glow_shift[0], 80 + glow_shift[1]))
    bg.alpha_composite(g2, (440 - glow_shift[0], 1080 - glow_shift[1]))
    bg.alpha_composite(grid, (0, 0))

    d = ImageDraw.Draw(bg)

    # 1. 顶部官方品牌胶囊（紧致居中，含 AiLGNS 主标 + 绿点 + ailgns.dev）
    pw, ph = 600, 68
    px, py = (W - pw) // 2, 108
    d.rounded_rectangle((px, py, px + pw, py + ph), radius=34, fill=(20, 15, 38, 228), outline=(*accent, 175), width=2)
    if ailgns_mark is not None:
        bg.alpha_composite(ailgns_mark.resize((42, 42), Image.Resampling.LANCZOS), (px + 20, py + 13))
    d.ellipse((px + 76, py + 26, px + 92, py + 42), fill=(52, 211, 153, 255))

    # 2. 上半屏紧凑 AiLGNS 品牌数据卡（y=204..714）
    cw, ch = 948, 510
    cx, cy = (W - cw) // 2, 204
    d.rounded_rectangle((cx - 4, cy - 4, cx + cw + 4, cy + ch + 4), radius=46, outline=(*accent, 85), width=5)
    d.rounded_rectangle((cx, cy, cx + cw, cy + ch), radius=42, fill=(16, 12, 32, 234), outline=(*accent, 215), width=3)
    d.line([(cx + 64, cy + 3), (cx + cw - 64, cy + 3)], fill=(255, 255, 255, 95), width=2)

    # 卡片右上角淡雅 AiLGNS 水印
    if ailgns_mark is not None:
        wm = ailgns_mark.resize((170, 170), Image.Resampling.LANCZOS).copy()
        rc, gc, bc, ac = wm.split()
        wm = Image.merge("RGBA", (rc, gc, bc, ac.point(lambda v: int(v * 0.085))))
        bg.alpha_composite(wm, (cx + cw - 190, cy + 16))

    # 代币条（AiLGNS 绝对 C 位居中放大发光）
    side_right = focus_token if focus_token in ("anubis", "glgns", "flgns") else "anubis"
    trio = ["lgns", "ailgns", side_right]
    ry = cy + 80
    pos = [W // 2 - 178, W // 2, W // 2 + 178]
    d.line([(pos[0] + 38, ry), (pos[1] - 54, ry)], fill=(*accent, 130), width=2)
    d.line([(pos[1] + 54, ry), (pos[2] - 38, ry)], fill=(*accent, 130), width=2)
    for idx_t, tk in enumerate(trio):
        is_center = idx_t == 1
        _, ticker, ring_c = TOKEN_META[tk]
        img_t = token_imgs.get(tk) or ailgns_mark
        diam = 86 if is_center else 56
        if img_t is not None:
            badge = _make_circular_badge(img_t, diam, gold if is_center else ring_c, glow=is_center)
            bg.alpha_composite(badge, (pos[idx_t] - badge.width // 2, ry - badge.height // 2))
        tb = d.textbbox((0, 0), ticker, font=f_ticker)
        tw = tb[2] - tb[0]
        ty = ry + (50 if is_center else 38)
        d.text((pos[idx_t] - tw // 2, ty), ticker, font=f_ticker, fill=(*gold, 255) if is_center else (190, 185, 220, 210))

    d.line([(cx + 80, cy + 162), (cx + cw - 80, cy + 162)], fill=(255, 255, 255, 28), width=1)

    # 3. 底部官方 AiLGNS + https://ailgns.dev 导流胶囊（y=1646..1738）
    ctaw, ctah = 780, 92
    ctax, ctay = (W - ctaw) // 2, 1646
    d.rounded_rectangle((ctax, ctay, ctax + ctaw, ctay + ctah), radius=46, fill=(22, 16, 40, 238), outline=(*gold, 220), width=3)
    if ailgns_mark is not None:
        bg.alpha_composite(ailgns_mark.resize((52, 52), Image.Resampling.LANCZOS), (ctax + 22, ctay + 20))

    # 4. 镂空下半屏圆角演播室视窗（x=66..1014, y=752..1598, 948×846, radius=42）
    aw, ah = 948, 846
    ax, ay = (W - aw) // 2, 752
    cut_mask = Image.new("L", (W, H), 255)
    ImageDraw.Draw(cut_mask).rounded_rectangle((ax, ay, ax + aw, ay + ah), radius=42, fill=0)
    r_c, g_c, b_c, a_c = bg.split()
    a_c = Image.fromarray(np.minimum(np.array(a_c), np.array(cut_mask)))
    bg = Image.merge("RGBA", (r_c, g_c, b_c, a_c))

    # 在视窗底部铺一层柔和暗角渐变（只作用于透明窗底部 270px，衬托高对比大字幕且绝不遮挡嘴巴）
    vig = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    vd = ImageDraw.Draw(vig)
    for yy in range(ay + ah - 270, ay + ah):
        frac = (yy - (ay + ah - 270)) / 270.0
        va = int(218 * (frac ** 1.45))
        vd.line([(ax, yy), (ax + aw, yy)], fill=(9, 6, 18, va))
    # 裁剪暗角到圆角视窗内部
    in_mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(in_mask).rounded_rectangle((ax, ay, ax + aw, ay + ah), radius=42, fill=255)
    vr, vg, vb, va_ch = vig.split()
    va_ch = Image.fromarray(np.minimum(np.array(va_ch), np.array(in_mask)))
    bg.alpha_composite(Image.merge("RGBA", (vr, vg, vb, va_ch)))

    # 视窗亮金外框 + 左上角 AiLGNS DESK 机构标牌
    d2 = ImageDraw.Draw(bg)
    d2.rounded_rectangle((ax, ay, ax + aw, ay + ah), radius=42, outline=(*gold, 195), width=3)
    d2.rounded_rectangle((ax + 24, ay + 22, ax + 266, ay + 66), radius=22, fill=(14, 10, 28, 215), outline=(52, 211, 153, 185), width=2)
    d2.ellipse((ax + 40, ay + 36, ax + 54, ay + 50), fill=(52, 211, 153, 255))
    desk_txt = f"AiLGNS DESK · {lang.upper()}"
    d2.text((ax + 66, ay + 32), desk_txt, font=f_ticker, fill=(246, 245, 255, 248))

    bg.save(out_png)
    return out_png


def _write_anchor_split_ass(
    ass_path: str,
    font_name: str,
    lang: str,
    lang_meta: dict,
    cards: list,
    spans: list,
    palettes: list,
    aligned_subs: list,
    total_dur: float,
) -> str:
    """生成数字人上下分屏专用全语种 HarfBuzz ASS 字幕（顶部标签 + 上半屏紧凑数据卡 + 主播胸前大字幕 + 底部网址）"""
    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
ScaledBorderAndShadow: yes
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: TopLabel,{font_name},28,&H00F8F6FF,&H00FFFFFF,&H00120B24,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,4,0,0,0,1
Style: Eyebrow,{font_name},28,&H0015CCFA,&H00FFFFFF,&H00120B24,&H00000000,-1,0,0,0,100,100,0,0,1,1,0,5,60,60,0,1
Style: HeroStat,{font_name},112,&H00FFFFFF,&H00FFFFFF,&H00381C6B,&H64000000,-1,0,0,0,100,100,0,0,1,4,4,5,80,80,0,1
Style: CardSub,{font_name},34,&H00EAE4F8,&H00FFFFFF,&H00120B24,&H00000000,-1,0,0,0,100,100,0,0,1,2,1,5,95,95,0,1
Style: CardPill,{font_name},26,&H00FFFFFF,&H00FFFFFF,&H003E1C22,&HB83E1C22,-1,0,0,0,100,100,0,0,3,10,0,5,90,90,0,1
Style: AnchorSub,{font_name},52,&H00FFFFFF,&H0015CCFA,&H00090612,&HA000000,-1,0,0,0,100,100,0,0,1,4.5,3,2,96,96,356,1
Style: BottomCTA,{font_name},32,&H00FFFFFF,&H00FFFFFF,&H00120B24,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,4,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev = []
    t_end = _ass_time(total_dur)

    # 1. 顶部品牌标签（紧挨左侧 AiLGNS Logo + 绿点，x=344, y=142）
    badge_txt = lang_meta.get("brief_badge") or "AiLGNS GLOBAL · ailgns.dev"
    if "ailgns.dev" in badge_txt:
        bl, br = badge_txt.split("ailgns.dev", 1)
        badge_ass = f"{_esc_ass(bl)}{{\\c&H0015CCFA&}}ailgns.dev{{\\c&H00F8F6FF&}}{_esc_ass(br)}"
    else:
        badge_ass = _esc_ass(badge_txt)
    ev.append(f"Dialogue: 3,0:00:00.00,{t_end},TopLabel,,0,0,0,,{{\\an4\\pos(344,142)}}{badge_ass}")

    # 2. 底部 CTA 文案（x=242, y=1692）
    cta_raw = lang_meta.get("cta", "0% Fee Web3 Hub  →  https://ailgns.dev")
    url_token = "https://ailgns.dev" if "https://ailgns.dev" in cta_raw else ("ailgns.dev" if "ailgns.dev" in cta_raw else "")
    if url_token:
        left_p, right_p = cta_raw.split(url_token, 1)
        cta_ass = f"{_esc_ass(left_p)}{{\\c&H0015CCFA&}}{_esc_ass(url_token)}{{\\c&H00FFFFFF&}}{_esc_ass(right_p)}"
    else:
        cta_ass = _esc_ass(cta_raw)
    ev.append(f"Dialogue: 3,0:00:00.00,{t_end},BottomCTA,,0,0,0,,{{\\an4\\pos(242,1692)}}{cta_ass}")

    # 3. 上半屏紧凑卡片 3 幕动态文字（位于 y=385..670）
    sub_wrap = 24 if lang == "ko" else (28 if lang == "hi" else 34)
    for si, (card, (s0, s1), pal) in enumerate(zip(cards, spans, palettes)):
        ts0, ts1 = _ass_time(s0), _ass_time(s1)
        gold_ass = pal["gold_ass"]
        acc_ass = pal["accent_ass"]
        ev.append(
            f"Dialogue: 2,{ts0},{ts1},Eyebrow,,0,0,0,,"
            f"{{\\an5\\pos(540,404)\\fad(200,150)\\c{gold_ass}&}}{_esc_ass(card['eyebrow'])}"
        )
        st_txt = card["stat"]
        st_len = len(st_txt)
        if lang == "ko":
            fs = 96 if st_len <= 7 else (76 if st_len <= 11 else 60)
        elif lang == "hi":
            fs = 94 if st_len <= 8 else (74 if st_len <= 13 else 58)
        else:
            fs = 114 if st_len <= 7 else (92 if st_len <= 11 else (74 if st_len <= 15 else 60))
        ev.append(
            f"Dialogue: 2,{ts0},{ts1},HeroStat,,0,0,0,,"
            f"{{\\an5\\pos(540,492)\\fs{fs}\\3c{acc_ass}&\\fad(220,150)}}{_esc_ass(st_txt)}"
        )
        sub_wrapped = _wrap_text(card["sub"], lang, sub_wrap, max_lines=2)
        ev.append(
            f"Dialogue: 2,{ts0},{ts1},CardSub,,0,0,0,,"
            f"{{\\an5\\pos(540,590)\\fad(240,150)}}{sub_wrapped}"
        )
        pill_line = "   ·   ".join(card["pills"][:2])
        ev.append(
            f"Dialogue: 2,{ts0},{ts1},CardPill,,0,0,0,,"
            f"{{\\an5\\pos(540,664)\\fad(260,150)\\c{gold_ass}&}}{_esc_ass(pill_line)}"
        )

    # 4. 下半屏主播胸前大字幕（自动切拍 1~2 行，MarginV=356 精准落在暗角托底区，永不超宽、绝不挡脸）
    cap_wrap = 18 if lang == "ko" else (24 if lang == "hi" else 22)
    for seg in _split_sub_beats(aligned_subs, lang, cap_wrap, max_lines=2):
        wrapped = _wrap_text(seg["text"], lang, cap_wrap, max_lines=2)
        ev.append(
            f"Dialogue: 3,{_ass_time(seg['start'])},{_ass_time(seg['end'])},AnchorSub,,0,0,0,,"
            f"{{\\fad(80,60)}}{wrapped}"
        )

    with open(ass_path, "w", encoding="utf-8") as f:
        f.write(header + "\n".join(ev) + "\n")
    return ass_path


def render_anchor_split_video(
    ff: str,
    anchor_mp4: str,
    dub_wav: str,
    aligned_subs: list,
    lang: str,
    font_name: str,
    lang_meta: dict,
    skin: dict,
    skin_offset: int,
    total_dur: float,
    title: str,
    hook: str,
    cards_raw: list,
    out_mp4: str,
) -> str:
    """
    渲染「上：AiLGNS 品牌数据卡 · 下：精准对口型数字人演播室主播」1080×1920 旗舰广播成片！
    采用 3 张透明视窗 PNG + 单条 ffmpeg C 级滤镜直合，单条压片仅需 ~8 秒。
    """
    os.makedirs(os.path.dirname(out_mp4), exist_ok=True)
    cards = _normalize_cards(cards_raw, lang, title, hook, lang_meta)
    n_scenes = len(cards)
    seg_dur = total_dur / n_scenes
    spans = [(i * seg_dur, total_dur if i == n_scenes - 1 else (i + 1) * seg_dur) for i in range(n_scenes)]
    palettes = [SCENE_PALETTES[(skin_offset + i) % len(SCENE_PALETTES)] for i in range(n_scenes)]

    ailgns_mark = _load_logo("ailgns_mark.png")
    token_imgs = {k: _load_logo(v[0]) for k, v in TOKEN_META.items()}
    grid = _make_grid_overlay()
    f_ticker = _load_latin_font(20, bold=True)

    with tempfile.TemporaryDirectory() as td:
        mix_wav = os.path.join(td, "mix_bgm.wav")
        _mix_ambient_bgm(dub_wav, mix_wav, total_dur, spans)

        rng = random.Random(skin_offset * 733 + len(title))
        ov_paths = []
        for si in range(n_scenes):
            shift = (rng.randint(-38, 38), rng.randint(-28, 28))
            p = os.path.join(td, f"ov_{si}.png")
            _render_anchor_overlay_png(
                si, n_scenes, palettes[si], cards[si]["token"], lang,
                grid, ailgns_mark, token_imgs, f_ticker, shift, p
            )
            ov_paths.append(p)

        ass_path = os.path.join(td, f"anchor_{lang}.ass")
        _write_anchor_split_ass(ass_path, font_name, lang, lang_meta, cards, spans, palettes, aligned_subs, total_dur)
        ass_esc = ass_path.replace("\\", "/").replace(":", "\\:").replace("'", "\\'")

        vcodec = "h264_videotoolbox" if platform.system().lower() == "darwin" else "libx264"
        v_opts = (
            ["-c:v", "h264_videotoolbox", "-b:v", "5200k"]
            if vcodec == "h264_videotoolbox"
            else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20"]
        )

        # 输入：0=数字人视频，1=混音配音+BGM，2..4=3 幕透明镂空品牌前景 PNG
        # 滤镜链：把数字人按 948x846 精准裁剪并居中贴入下半屏 (66, 752)，再按时间区间叠 3 幕透明前景 + 进度条 + ASS 字幕
        bar_hex = skin.get("bar_hex", "0xF59E0B")
        fc_parts = [
            f"color=c=0x090612:s={W}x{H}:r=25:d={total_dur:.2f}[canvas]",
            "[0:v]scale=948:948:force_original_aspect_ratio=increase,crop=948:846:0:18,fps=25,setsar=1[anc]",
            "[canvas][anc]overlay=66:752:shortest=0[v0]",
        ]
        prev = "v0"
        for si, (s0, s1) in enumerate(spans):
            inp_idx = 2 + si
            nxt = f"v{si + 1}"
            cond = f"between(t,{s0:.3f},{s1 + 0.08:.3f})"
            fc_parts.append(f"[{prev}][{inp_idx}:v]overlay=0:0:enable='{cond}'[{nxt}]")
            prev = nxt

        fc_parts.append(
            f"[{prev}]drawbox=x=0:y=1906:w='iw*min(1,t/{max(1.0, total_dur):.2f})':h=14:color={bar_hex}@0.95:t=fill,"
            f"ass='{ass_esc}'[vout]"
        )

        cmd = [
            ff, "-y", "-hide_banner", "-loglevel", "warning",
            "-i", anchor_mp4,
            "-i", mix_wav,
            "-loop", "1", "-i", ov_paths[0],
            "-loop", "1", "-i", ov_paths[1],
            "-loop", "1", "-i", ov_paths[2],
            "-filter_complex", ";".join(fc_parts),
            "-map", "[vout]", "-map", "1:a:0",
            *v_opts,
            "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "160k",
            "-map_metadata", "-1",
            "-metadata", f"comment=ailgns-anchor-{skin['id']}-{random.randint(100000, 999999)}",
            "-movflags", "+faststart",
            "-t", f"{total_dur:.2f}",
            out_mp4,
        ]
        subprocess.run(cmd, check=True)

    return out_mp4
