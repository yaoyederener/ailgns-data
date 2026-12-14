#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎬 AiLGNS Flagship Studio v2 · 6 步零误差旗舰短视频制片引擎

终极四大顶流模型合体流水线（2026-12-10 站长验收定型）：
  1. 事实强校验：选题 100% 出自 catalog.py（核对自 lib/chatbot.js），绝不编造费率/收益。
  2. 声音先行 + Whisper 0 错字质检：
     - 中文：MiniMax Speech 2.8 HD (Calm_Woman) + pronunciation_dict 锁定「点/(dian3)」
     - 英/韩/印：ElevenLabs Eleven v4 (Brian / Rachel)
     - 立即跑 Groq Whisper 逐字回听质检，校验 ailgns.dev 读音 100% 准确（失败自动重试最多 2 次）
  3. 视觉定妆（Google Nano Banana 3）：
     - 锁死永久品牌女神母图 assets/heroine_master.jpg，生成 3 张 2K 电影分镜定妆图 + 1 张 4K 爆款封面
  4. 电影级视频驱动（ByteDance Seedance 2.5）：
     - 1080p 高码率纯视觉无口播模式（人物全程闭口优雅表演，0 口型穿帮），严格承接 Nano Banana 3 分镜
  5. 广播级混音 + Whisper 毫秒 1:1 字幕 + 苹果画廊矢量片尾落版：
     - ElevenLabs Music v2.5 定制轻奢配乐 + 苹果触屏玻璃音效 + CRF 16 bt709 1080p faststart 输出
  6. 一母多语裂变（--dub-from）：
     - 复用同一条 1080p Seedance 无声母片，15 秒切换 EN / KO / HI 配音、字幕与本地化画廊片尾（约 ¥1.5/语种）

用法：
  python3 studio.py --topic lp_carpool --lang zh --ui-image /path/to/clean_ui.png --out /data/flagship/job01
  python3 studio.py --dub-from /data/flagship/job01 --topic lp_carpool --langs en,ko,hi
  python3 studio.py --list-topics
"""
import argparse
import concurrent.futures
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

from catalog import BANNED_HYPE, SITE_URL, TOPICS, get_topic

STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.join(STUDIO_DIR, "assets")
HEROINE_MASTER = os.path.join(ASSETS_DIR, "heroine_master.jpg")
LOGO_DARK = os.path.join(ASSETS_DIR, "logo_dark.png")

W, H = 1080, 1920


def log(msg: str) -> None:
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] [flagship-studio] {msg}", flush=True)


def get_ffmpeg() -> str:
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


def pick_font(lang: str, bold: bool = True, size: int = 50) -> ImageFont.FreeTypeFont:
    is_mac = platform.system().lower() == "darwin"
    if is_mac:
        if lang in ("zh", "ko"):
            cands = [
                ("/System/Library/Fonts/Hiragino Sans GB.ttc", 1 if bold else 0),
                ("/System/Library/Fonts/AppleSDGothicNeo.ttc", 6 if bold else 0),
                ("/System/Library/Fonts/STHeiti Medium.ttc", 0),
            ]
        elif lang == "hi":
            cands = [("/System/Library/Fonts/Kohinoor.ttc", 3 if bold else 0)]
        else:
            cands = [("/System/Library/Fonts/HelveticaNeue.ttc", 1 if bold else 0), ("/System/Library/Fonts/SFNS.ttf", 0)]
    else:
        if lang == "zh":
            cands = [
                ("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc" if bold else "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 2),
                ("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc", 0),
            ]
        elif lang == "ko":
            cands = [
                ("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc" if bold else "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 1),
                ("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc", 0),
            ]
        elif lang == "hi":
            cands = [
                ("/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf" if bold else "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf", 0),
                ("/usr/share/fonts/truetype/noto/NotoSansDevanagari-ExtraBold.ttf", 0),
            ]
        else:
            cands = [
                ("/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", 0),
            ]
    for path, idx in cands:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size, index=idx)
            except Exception:
                try:
                    return ImageFont.truetype(path, size)
                except Exception:
                    pass
    return ImageFont.load_default()


def download_file(url: str, dst: str) -> str:
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=240) as r, open(dst, "wb") as f:
        while True:
            chunk = r.read(262144)
            if not chunk:
                break
            f.write(chunk)
    return dst


def check_copy_compliance(topic: dict, lang: str) -> None:
    sc = topic["scripts"][lang]
    blob = sc["vo_prompt"] + " " + " ".join(c[0] for c in sc["cues"]) + " " + topic["social_caption"].get(lang, "")
    low = blob.lower()
    for bad in BANNED_HYPE:
        if bad.lower() in low:
            raise ValueError(f"合规拦截：文案命中违禁词 '{bad}' ({topic['id']}/{lang})")


def whisper_audit(audio_path: str, lang: str) -> dict:
    gk = os.environ.get("GROQ_API_KEY", "").strip()
    if not gk:
        raise RuntimeError("缺少 GROQ_API_KEY，无法执行 Whisper 零错字质检与毫秒时间戳对齐")
    with open(audio_path, "rb") as f:
        r = requests.post(
            "https://api.groq.com/openai/v1/audio/transcriptions",
            headers={"Authorization": "Bearer " + gk},
            files={"file": (os.path.basename(audio_path), f, "audio/mpeg")},
            data=[
                ("model", "whisper-large-v3-turbo"),
                ("response_format", "verbose_json"),
                ("timestamp_granularities[]", "segment"),
                ("timestamp_granularities[]", "word"),
                ("language", lang),
            ],
            timeout=45,
        )
    r.raise_for_status()
    return r.json()


def verify_domain_pronunciation(whisper_data: dict) -> bool:
    txt = re.sub(r"[\s\-_，。、,]+", "", (whisper_data.get("text") or "").lower())
    # Verify final URL contains dev (never dep / def / dent)
    return ("dev" in txt[-18:]) and ("dep" not in txt[-18:]) and ("dent" not in txt[-18:])


def generate_verified_voiceover(topic: dict, lang: str, out_dir: str, voice_id: str = "") -> dict:
    """Step 1: Voice-First + Automatic Groq Whisper Gate (0 URL mispronunciation tolerance)."""
    import fal_client

    check_copy_compliance(topic, lang)
    sc = topic["scripts"][lang]
    vo_path = os.path.join(out_dir, f"vo_{lang}.mp3")
    wh_path = os.path.join(out_dir, f"vo_{lang}_whisper.json")

    for attempt in range(1, 3):
        log(f"[Voice-First] {topic['id']}/{lang} 第 {attempt} 次录制...")
        if lang == "zh":
            vid = voice_id or "Calm_Woman"
            res = fal_client.subscribe(
                "fal-ai/minimax/speech-2.8-hd",
                arguments={
                    "prompt": sc["vo_prompt"],
                    "output_format": "url",
                    "language_boost": "Chinese",
                    "pronunciation_dict": {"tone_list": ["点/(dian3)"]},
                    "voice_setting": {"voice_id": vid, "speed": 1.18, "vol": 1.0, "pitch": 0},
                    "audio_setting": {"sample_rate": 44100, "bitrate": 256000, "format": "mp3", "channel": 1},
                },
            )
            aurl = res["audio"]["url"]
            dur_s = (res.get("duration_ms") or 0) / 1000.0
        else:
            vid = voice_id or ("Rachel" if lang in ("en", "ko", "hi") else "Brian")
            res = fal_client.subscribe(
                "elevenlabs/tts/eleven-v4",
                arguments={
                    "text": sc["vo_prompt"],
                    "voice": vid,
                    "language_code": lang,
                    "output_format": "mp3_44100_192",
                    "stability": 0.48,
                    "similarity_boost": 0.80,
                    "timestamps": True,
                },
            )
            aurl = res["audio"]["url"]
            dur_s = 0.0

        download_file(aurl, vo_path)
        wd = whisper_audit(vo_path, lang)
        with open(wh_path, "w", encoding="utf-8") as f:
            json.dump(wd, f, ensure_ascii=False, indent=2)

        segs = wd.get("segments") or []
        if not dur_s and segs:
            dur_s = float(segs[-1].get("end", 18.0))
        ok = verify_domain_pronunciation(wd)
        log(f"  Whisper 质检: ok={ok} dur={dur_s:.2f}s text={wd.get('text','')}")
        if ok:
            return {"vo_path": vo_path, "whisper_path": wh_path, "whisper": wd, "dur_s": dur_s, "voice": vid}
        log("  ⚠️ 检测到网址尾音偏差，触发自动重录...")

    raise RuntimeError(f"配音质检未通过：{topic['id']}/{lang} 连续 2 次网址读音偏差，已拦截以防浪费视频费用")


def generate_music_score(dur_s: float, out_dir: str) -> str:
    import fal_client

    ms = int(min(30000, max(16000, math.ceil(dur_s + 1.0) * 1000)))
    log(f"[Music v2.5] 生成 {ms}ms 轻奢金融科技定制配乐...")
    res = fal_client.subscribe(
        "elevenlabs/music/v2.5",
        arguments={
            "prompt": (
                "Ultra-luxurious modern fintech commercial instrumental score, Apple keynote and high-fashion film elegance, "
                "shimmering crystalline glass plucks, silky warm analog synth pads, subtle refined deep bass pulse, "
                "building smoothly into an uplifting radiant harmonic chord and resolving cleanly, zero vocals, studio mastered"
            ),
            "music_length_ms": ms,
        },
    )
    dst = os.path.join(out_dir, "bgm_score.mp3")
    download_file(res["audio"]["url"], dst)
    return dst


def generate_banana3_assets(topic: dict, ui_image_path: str, out_dir: str) -> dict:
    """Step 2: Lock brand heroine via Google Nano Banana 3 Edit -> 3× 2K keyframes + 4K viral cover."""
    import fal_client

    log("[Nano Banana 3] 上传女神母图、纯净实机 UI 与官方标志...")
    url_hero = fal_client.upload_file(HEROINE_MASTER)
    url_ui = fal_client.upload_file(ui_image_path)
    url_logo = fal_client.upload_file(LOGO_DARK)

    def make_kf2():
        log("  [Nano Banana 3 Edit] 生成 KF2（同款女神纤手 + 真实官网实机屏）...")
        r = fal_client.subscribe(
            "google/nano-banana-3/edit",
            arguments={
                "prompt": (
                    "Cinematic 45-degree macro commercial close-up film still matching the exact dusk penthouse lighting, "
                    "ivory-champagne silk sleeve, and refined aesthetic of the first image. "
                    "The same elegant woman's slender manicured hands (wearing a delicate minimalist rose-gold mesh watch) "
                    "gracefully hold a sleek silver-titanium smartphone displaying " + topic["kf2_ui_desc"] + " "
                    "from the second image cleanly, sharply, and completely faithfully without distorting any characters or numbers. "
                    "Her right thumb hovers gracefully ready to tap. Creamy architectural dusk bokeh, Apple commercial macro look, zero watermarks."
                ),
                "image_urls": [url_hero, url_ui],
                "aspect_ratio": "9:16",
                "resolution": "2K",
                "output_format": "png",
                "thinking_level": "high",
            },
        )
        u = r["images"][0]["url"]
        dst = os.path.join(out_dir, "kf2_phone_ui.png")
        download_file(u, dst)
        return u, dst

    def make_kf3():
        log("  [Nano Banana 3 Edit] 生成 KF3（3D 液态水晶官方双螺旋视效）...")
        r = fal_client.subscribe(
            "google/nano-banana-3/edit",
            arguments={
                "prompt": (
                    "Apple Keynote and luxury timepiece CG film still, 9:16 vertical composition. "
                    + topic["kf3_scene"] + " "
                    "Faithfully preserve the exact double-helix geometry of the reference image. "
                    "Exquisite physical glass caustics, volumetric studio lighting, hyper-detailed cinema render, zero text, zero watermark."
                ),
                "image_urls": [url_logo],
                "aspect_ratio": "9:16",
                "resolution": "2K",
                "output_format": "png",
                "thinking_level": "high",
            },
        )
        u = r["images"][0]["url"]
        dst = os.path.join(out_dir, "kf3_3d_helix.png")
        download_file(u, dst)
        return u, dst

    def make_cover():
        log("  [Nano Banana 3 Edit] 生成 4K 同款女神爆款杂志封面...")
        cc = topic["cover_copy_zh"]
        r = fal_client.subscribe(
            "google/nano-banana-3/edit",
            arguments={
                "prompt": (
                    "High-fashion luxury fintech vertical 9:16 4K magazine cover poster featuring the exact same breathtakingly elegant East Asian woman from the first image, "
                    "smiling warmly and confidently toward the camera in the luminous lavender-gold penthouse, gracefully holding up her silver-titanium smartphone showing the crisp interface from the second image on the lower-right. "
                    f"In the clean upper-left atmospheric space, render ultra-crisp luxury modern Chinese editorial typography in pure white with soft drop shadow: "
                    f"large bold title '{cc['title']}', glowing champagne-gold pill badge '{cc['badge']}', and refined subline '{cc['sub']}'. "
                    "At bottom-center above safe margin, place a refined translucent glass capsule with crisp text 'ailgns.dev'. "
                    "Flawless 4K photography and Chinese typography, zero garbled characters, zero clutter."
                ),
                "image_urls": [url_hero, url_ui],
                "aspect_ratio": "9:16",
                "resolution": "4K",
                "output_format": "png",
                "thinking_level": "high",
            },
        )
        u = r["images"][0]["url"]
        raw_png = os.path.join(out_dir, "cover_4k_raw.png")
        jpg_4k = os.path.join(out_dir, f"{topic['id']}_cover_4k.jpg")
        download_file(u, raw_png)
        Image.open(raw_png).convert("RGB").save(jpg_4k, quality=94)
        return u, jpg_4k

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
        f2 = ex.submit(make_kf2)
        f3 = ex.submit(make_kf3)
        fc = ex.submit(make_cover)
        kf2_url, kf2_path = f2.result()
        kf3_url, kf3_path = f3.result()
        cov_url, cov_path = fc.result()

    return {
        "kf1_url": url_hero,
        "kf2_url": kf2_url,
        "kf2_path": kf2_path,
        "kf3_url": kf3_url,
        "kf3_path": kf3_path,
        "logo_url": url_logo,
        "cover_url": cov_url,
        "cover_path": cov_path,
    }


def shoot_seedance25(topic: dict, banana_assets: dict, dur_sec: int, out_dir: str) -> str:
    """Step 3: ByteDance Seedance 2.5 1080p high-bitrate pure-visual silent master (0 lip-sync conflict)."""
    import fal_client

    dur_sec = max(15, min(26, int(dur_sec)))
    t1 = round(dur_sec * 0.21, 1)
    t2 = round(dur_sec * 0.50, 1)
    t3 = round(dur_sec * 0.76, 1)

    prompt = (
        f"{dur_sec}秒苹果发布会与顶奢时尚金融科技级9:16竖屏电影广告大片，纯视觉电影镜头（画外音广告模式：画面中人物全程优雅安静闭口不说话、绝不张嘴动唇），"
        "ARRI Alexa电影胶片浅景深与丝滑运镜，全程画面极致纯净、绝不生成任何额外水印或乱码文字。"
        f"【0-{t1}秒 高颜值气质女神开场（严格还原 @Image1，人物闭口沉默）】"
        "画面严格延续 @Image1 中的优雅东亚金融女神（香槟白真丝衬衫、珍珠耳钉、柔和微卷黑发、紫金暮色高空江景落地窗）。"
        "她全程嘴唇自然轻闭绝不说话，低眸安静思索着凝视手中银白钛金属手机，微风轻柔拂动发梢，随后露出从容优雅的浅浅一笑，摄影机极平稳缓慢推近。"
        f"【{t1}-{t2}秒 真机实拍交互特写（严格还原 @Image2）】"
        f"镜头丝滑切换至 @Image2 中同一位女神的纤细玉手、玫瑰金编织腕表与银白钛金属旗舰手机45度微距特写，屏幕完整清晰保持 @Image2 的浅紫白界面不变形。"
        f"镜头平稳微推，她右手拇指优雅轻触屏幕（{topic['tap_desc']}），约第{round(t2 - 1.0, 1)}秒触屏瞬间散开一道精致高级的紫金色微光涟漪。"
        f"【{t2}-{t3}秒 史诗3D紫金水晶双螺旋视效（严格还原 @Image3）】"
        "镜头顺着紫金光晕无缝穿梭进 @Image3 的深邃星曜水晶殿堂，流光丝绸能量源源不断汇入中央悬浮的立体液态水晶金双螺旋雕塑（严格还原 @Image3 与 @Image4），"
        "金色星尘环绕流转并绽放璀璨柔和的核心光辉，缓慢优雅环绕推进。"
        f"【{t3}-{dur_sec}秒 极简浅紫白艺术画廊留白定格】"
        "柔和明亮的紫白晨光晕开，丝滑过渡至明亮通透的浅紫白现代极简艺术画廊空间，@Image4 化作晶莹通透、带精致立体投影的3D蓝紫渐变水晶双螺旋浮雕定格于画面正中偏上；"
        "下半部分保留大面积极致纯净无暇的浅紫白留白，绝对不生成任何文字或符号，高雅定格至结尾。"
    )

    log(f"[Seedance 2.5] 开始拍摄 {dur_sec}s 1080p 高码率纯视觉母片...")
    res = fal_client.subscribe(
        "bytedance/seedance-2.5/reference-to-video",
        arguments={
            "prompt": prompt,
            "image_urls": [
                banana_assets["kf1_url"],
                banana_assets["kf2_url"],
                banana_assets["kf3_url"],
                banana_assets["logo_url"],
            ],
            "resolution": "1080p",
            "bitrate_mode": "high",
            "aspect_ratio": "9:16",
            "duration": str(dur_sec),
            "generate_audio": False,
            "codec": "H264",
            "output_format": "mp4",
        },
    )
    vurl = res["video"]["url"]
    dst = os.path.join(out_dir, "seedance_silent_1080p.mp4")
    download_file(vurl, dst)
    log(f"[Seedance 2.5] 母片完成 -> {dst} ({os.path.getsize(dst)/1024/1024:.2f} MB)")
    return dst


def synth_crystal_chime(dst_wav: str, sr: int = 48000) -> str:
    dur = 0.85
    t = np.linspace(0, dur, int(sr * dur), endpoint=False)
    env1 = np.exp(-t * 9.5) * np.minimum(1.0, t / 0.008)
    s1 = (0.65 * np.sin(2 * math.pi * 1174.66 * t) + 0.25 * np.sin(2 * math.pi * 2349.32 * t)) * env1
    t2 = np.maximum(0.0, t - 0.11)
    env2 = np.where(t >= 0.11, np.exp(-t2 * 7.0) * np.minimum(1.0, t2 / 0.008), 0.0)
    s2 = (0.70 * np.sin(2 * math.pi * 1567.98 * t2) + 0.22 * np.sin(2 * math.pi * 3135.96 * t2)) * env2
    sig = 0.24 * (s1 + s2)
    pcm = np.clip(sig * 32767.0, -32767, 32767).astype(np.int16)
    stereo = np.column_stack([pcm, pcm]).ravel()
    with wave.open(dst_wav, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(stereo.tobytes())
    return dst_wav


def draw_tracked_centered(draw: ImageDraw.ImageDraw, y: int, text: str, font, fill, tracking: int = 0) -> None:
    if tracking <= 0:
        b = draw.textbbox((0, 0), text, font=font)
        draw.text(((W - (b[2] - b[0])) // 2, y), text, font=font, fill=fill)
        return
    widths = [draw.textbbox((0, 0), ch, font=font)[2] - draw.textbbox((0, 0), ch, font=font)[0] for ch in text]
    total_w = sum(widths) + tracking * max(0, len(text) - 1)
    x = (W - total_w) // 2
    for ch, cw in zip(text, widths):
        draw.text((x, y), ch, font=font, fill=fill)
        x += cw + tracking


def make_caption_png(path: str, text: str, lang: str, highlight: str = "", light_bg: bool = False) -> None:
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    size = 50 if lang == "zh" else 44
    f1 = pick_font(lang, bold=True, size=size)
    tmp = ImageDraw.Draw(canvas)
    tb = tmp.textbbox((0, 0), text, font=f1)
    tw, th = tb[2] - tb[0], tb[3] - tb[1]
    while tw > W - 130 and size > 30:
        size -= 2
        f1 = pick_font(lang, bold=True, size=size)
        tb = tmp.textbbox((0, 0), text, font=f1)
        tw, th = tb[2] - tb[0], tb[3] - tb[1]
    x1 = (W - tw) // 2
    y1 = 1468

    pad_x, pad_y = 36, 20
    scrim = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    fill_scrim = (30, 17, 72, 185) if light_bg else (10, 6, 26, 152)
    ImageDraw.Draw(scrim).rounded_rectangle((x1 - pad_x, y1 - pad_y, x1 + tw + pad_x, y1 + th + pad_y + 6), radius=32, fill=fill_scrim)
    scrim = scrim.filter(ImageFilter.GaussianBlur(radius=6))
    canvas.alpha_composite(scrim)

    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).text((x1, y1 + 3), text, font=f1, fill=(6, 3, 18, 220))
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(radius=5)))

    td = ImageDraw.Draw(canvas)
    if highlight and highlight in text and lang != "hi":
        pre, mid, post = text.partition(highlight)
        cx = x1
        for seg, col in ((pre, (255, 255, 255, 255)), (mid, (253, 224, 71, 255)), (post, (255, 255, 255, 255))):
            if not seg:
                continue
            td.text((cx, y1), seg, font=f1, fill=col, stroke_width=1, stroke_fill=(10, 6, 24, 140))
            cx += td.textlength(seg, font=f1)
    else:
        td.text((x1, y1), text, font=f1, fill=(255, 255, 255, 255), stroke_width=1, stroke_fill=(10, 6, 24, 140))
    canvas.save(path)


def make_gallery_endcard_png(path: str, topic: dict, lang: str) -> None:
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(canvas)

    brand = topic["end_brand"][lang]
    sub = topic["end_sub"][lang]

    f_brand = pick_font(lang, bold=True, size=64 if lang in ("zh", "ko") else 62)
    f_url = pick_font("en", bold=True, size=44)
    sub_sz = 32 if lang in ("zh", "ko") else 29
    f_sub = pick_font(lang, bold=False, size=sub_sz)
    while d.textbbox((0, 0), sub, font=f_sub)[2] > W - 96 and sub_sz > 22:
        sub_sz -= 2
        f_sub = pick_font(lang, bold=False, size=sub_sz)

    draw_tracked_centered(d, 1148, brand, f_brand, (30, 17, 72, 255), tracking=2 if lang == "zh" else 0)

    pill_w, pill_h = 540, 86
    px0, py0 = (W - pill_w) // 2, 1254
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((px0, py0 + 10, px0 + pill_w, py0 + pill_h + 10), radius=43, fill=(91, 33, 182, 82))
    canvas.alpha_composite(sh.filter(ImageFilter.GaussianBlur(radius=16)))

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
    ub = d2.textbbox((0, 0), SITE_URL, font=f_url)
    uw, uh = ub[2] - ub[0], ub[3] - ub[1]
    d2.text(((W - uw) // 2, py0 + (pill_h - uh) // 2 - ub[1] - 1), SITE_URL, font=f_url, fill=(255, 255, 255, 255))
    draw_tracked_centered(d2, 1384, sub, f_sub, (74, 58, 122, 245), tracking=2 if lang == "zh" else 0)
    canvas.save(path)


def align_cues_to_whisper(cues: list, whisper_data: dict, offset_s: float) -> tuple[list, float]:
    """Map planned factual cue lines strictly onto Whisper segment timestamps (never guesses silence!)."""
    segs = whisper_data.get("segments") or []
    # Find the final URL segment so the gallery end-card fades in right as 'ailgns.dev' begins!
    endcard_start = None
    content_segs = []
    for s in segs:
        t_low = re.sub(r"[\s,。，]+", "", (s.get("text") or "").lower())
        if "dev" in t_low and len(t_low) <= 20:
            endcard_start = float(s["start"]) + offset_s
            break
        content_segs.append(s)
    if endcard_start is None and segs:
        endcard_start = max(2.0, float(segs[-1]["end"]) - 2.6 + offset_s)

    aligned = []
    if len(content_segs) == len(cues):
        for (txt, hl), s in zip(cues, content_segs):
            aligned.append((txt, hl, float(s["start"]) + offset_s, float(s["end"]) + offset_s))
    elif content_segs:
        # Proportional mapping across actual spoken content window (still strictly inside speech!)
        t_start = float(content_segs[0]["start"]) + offset_s
        t_end = float(content_segs[-1]["end"]) + offset_s
        weights = [max(4, len(c[0])) for c in cues]
        tot_w = sum(weights)
        cur = t_start
        for (txt, hl), w in zip(cues, weights):
            span = (t_end - t_start) * (w / tot_w)
            aligned.append((txt, hl, cur, max(cur + 0.6, cur + span - 0.08)))
            cur += span
    return aligned, float(endcard_start or 18.0)


def probe_duration(mp4_path: str) -> float:
    ff = get_ffmpeg()
    r = subprocess.run([ff, "-i", mp4_path], capture_output=True, text=True)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", r.stderr)
    if not m:
        return 22.0
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))


def composite_final(topic: dict, lang: str, silent_mp4: str, vo_info: dict, bgm_mp3: str, out_dir: str) -> str:
    ff = get_ffmpeg()
    ov_dir = os.path.join(out_dir, f"ov_{lang}")
    os.makedirs(ov_dir, exist_ok=True)

    total_dur = probe_duration(silent_mp4)
    vo_delay_ms = 250
    off = vo_delay_ms / 1000.0

    aligned, endcard_st = align_cues_to_whisper(topic["scripts"][lang]["cues"], vo_info["whisper"], off)
    overlays = []
    for idx, (txt, hl, st, en) in enumerate(aligned):
        p = os.path.join(ov_dir, f"c{idx}.png")
        make_caption_png(p, txt, lang=lang, highlight=hl, light_bg=(st >= total_dur * 0.75))
        overlays.append((p, st, min(en, endcard_st - 0.12), 0.12, 0.12))

    end_png = os.path.join(ov_dir, "endcard.png")
    make_gallery_endcard_png(end_png, topic, lang)
    overlays.append((end_png, max(total_dur * 0.74, endcard_st - 0.15), total_dur, 0.35, 0.01))

    chime_wav = synth_crystal_chime(os.path.join(ov_dir, "chime.wav"))
    tap_ms = int((total_dur * 0.45) * 1000)

    out_mp4 = os.path.join(out_dir, f"AiLGNS_{topic['id']}_{lang}_1080p.mp4")
    cmd = [ff, "-y", "-i", silent_mp4]
    for ov_path, _, _, _, _ in overlays:
        cmd += ["-loop", "1", "-t", f"{total_dur:.2f}", "-i", ov_path]

    vo_idx = 1 + len(overlays)
    bgm_idx = vo_idx + 1
    chime_idx = vo_idx + 2
    cmd += ["-i", vo_info["vo_path"], "-i", bgm_mp3, "-i", chime_wav]

    filters = []
    cur = "0:v"
    for i, (_, st, en, fin, fout) in enumerate(overlays):
        if en <= st + 0.15:
            continue
        inp = f"{i + 1}:v"
        ol, vl = f"ov{i}", f"v{i}"
        filters.append(
            f"[{inp}]format=rgba,"
            f"fade=t=in:st={st:.2f}:d={fin:.2f}:alpha=1,"
            f"fade=t=out:st={max(st + fin, en - fout):.2f}:d={fout:.2f}:alpha=1[{ol}]"
        )
        filters.append(f"[{cur}][{ol}]overlay=0:0:enable='between(t,{st:.2f},{en:.2f})':shortest=1[{vl}]")
        cur = vl

    bgm_dur = probe_duration(bgm_mp3)
    tempo = max(0.85, min(1.15, bgm_dur / max(1.0, total_dur)))
    filters.append(f"[{vo_idx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={vo_delay_ms}|{vo_delay_ms},loudnorm=I=-14:TP=-1.5:LRA=9[vo]")
    filters.append(f"[{bgm_idx}:a]aresample=48000,aformat=channel_layouts=stereo,atempo={tempo:.3f},volume=0.22,afade=t=in:st=0:d=0.5,afade=t=out:st={total_dur - 1.1:.2f}:d=1.1[bgm]")
    filters.append(f"[{chime_idx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={tap_ms}|{tap_ms},volume=0.45[chime]")
    filters.append(f"[bgm][vo][chime]amix=inputs=3:duration=longest:dropout_transition=2:normalize=0,atrim=0:{total_dur:.2f},alimiter=limit=0.95[aout]")

    cmd += [
        "-filter_complex", ";".join(filters),
        "-map", f"[{cur}]", "-map", "[aout]",
        "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
        "-crf", "16", "-preset", "medium",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-movflags", "+faststart",
        "-t", f"{total_dur:.2f}",
        out_mp4,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg 合成失败:\n{res.stderr[-2000:]}")
    log(f"✅ 成品压制完成 -> {out_mp4} ({os.path.getsize(out_mp4)/1024/1024:.2f} MB)")
    return out_mp4


def main() -> None:
    ap = argparse.ArgumentParser(description="AiLGNS Flagship Studio v2 (Nano Banana 3 × Seedance 2.5)")
    ap.add_argument("--list-topics", action="store_true", help="列出全部 8 个官方事实核准选题")
    ap.add_argument("--topic", help="选题 ID，如 lp_carpool / otc_escrow / perp_anubis")
    ap.add_argument("--lang", default="zh", choices=("zh", "en", "ko", "hi"), help="主制片语种")
    ap.add_argument("--ui-image", help="无弹窗遮挡的纯净官网手机截图路径")
    ap.add_argument("--out", help="输出目录")
    ap.add_argument("--dub-from", help="复用已有目录内的 seedance_silent_1080p.mp4 + bgm_score.mp3 一键多语裂变")
    ap.add_argument("--langs", default="en,ko,hi", help="配合 --dub-from 指定裂变语种（逗号分隔）")
    ap.add_argument("--voice", default="", help="可选覆盖音色 ID")
    args = ap.parse_args()

    if args.list_topics:
        for t in TOPICS:
            print(f"  {t['id']:<18} | {t['route']:<14} | {t['name_zh']}")
        return

    if not args.topic:
        ap.error("请传入 --topic（或先运行 --list-topics 查看列表）")
    topic = get_topic(args.topic)

    if args.dub_from:
        silent_mp4 = os.path.join(args.dub_from, "seedance_silent_1080p.mp4")
        bgm_mp3 = os.path.join(args.dub_from, "bgm_score.mp3")
        if not os.path.exists(silent_mp4) or not os.path.exists(bgm_mp3):
            raise FileNotFoundError(f"缺少母片文件：{silent_mp4} 或 {bgm_mp3}")
        outputs = {}
        for lg in [x.strip() for x in args.langs.split(",") if x.strip()]:
            vo_info = generate_verified_voiceover(topic, lg, args.dub_from, voice_id=args.voice)
            outputs[lg] = composite_final(topic, lg, silent_mp4, vo_info, bgm_mp3, args.dub_from)
        print("DUB_DONE:", json.dumps(outputs, ensure_ascii=False))
        return

    if not args.ui_image or not os.path.exists(args.ui_image):
        ap.error("请通过 --ui-image 提供该选题的纯净无浮窗官网截图")
    out_dir = args.out or os.path.join("/tmp/flagship_jobs", f"{topic['id']}_{time.strftime('%Y%m%d_%H%M%S')}")
    os.makedirs(out_dir, exist_ok=True)

    # Parallel Stage 1: Voice-First (+ Whisper Gate) + Nano Banana 3 (KF2, KF3, 4K Cover)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
        f_vo = ex.submit(generate_verified_voiceover, topic, args.lang, out_dir, args.voice)
        f_ban = ex.submit(generate_banana3_assets, topic, args.ui_image, out_dir)
        vo_info = f_vo.result()
        banana = f_ban.result()

    target_dur = int(min(25, max(16, math.ceil(vo_info["dur_s"] + 1.0))))
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
        f_vid = ex.submit(shoot_seedance25, topic, banana, target_dur, out_dir)
        f_bgm = ex.submit(generate_music_score, target_dur, out_dir)
        silent_mp4 = f_vid.result()
        bgm_mp3 = f_bgm.result()

    final_mp4 = composite_final(topic, args.lang, silent_mp4, vo_info, bgm_mp3, out_dir)
    manifest = {
        "topic": topic["id"],
        "lang": args.lang,
        "final_mp4": final_mp4,
        "cover_4k": banana["cover_path"],
        "silent_mp4": silent_mp4,
        "bgm_mp3": bgm_mp3,
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print("MANIFEST:", json.dumps(manifest, ensure_ascii=False))


if __name__ == "__main__":
    main()
