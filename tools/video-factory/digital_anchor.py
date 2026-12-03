#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🎙️ AiLGNS 数字人主播生成与精准对口型引擎（基于 fal.ai）
支持两种无缝切换的生产档位（同一把 FAL_KEY）：
  1. latentsync（默认 · 批量日更省钱王，约 ¥1.4/条）：
     - 首次自动用 anchor_{lang}.jpg 生成 10 秒「首尾同帧无缝循环」演播室自然呼吸/眨眼/微点头底片并永久缓存到 /data/state/anchors/；
     - 之后每条成片只按音频时长无缝拼接循环底片 -> 调 fal-ai/latentsync（40s 内一口价 $0.20）输出 100% 精准对口型视频！
  2. kling_avatar（王牌旗舰档 · 单图直出头部表情与肢体动作，约 $0.056/秒）：
     - 直接上传 anchor_{lang}.jpg + 外语配音调 fal-ai/kling-video/v1/standard/ai-avatar，适合主页置顶王牌大片！
"""
import math
import os
import subprocess
import tempfile

import requests

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.join(SCRIPT_DIR, "assets")


def _download_file(url: str, dst: str) -> str:
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with requests.get(url, stream=True, timeout=180) as r:
        r.raise_for_status()
        with open(dst, "wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 256):
                if chunk:
                    f.write(chunk)
    return dst


def ensure_base_loop_video(lang: str, state_dir: str, log_fn=print) -> str:
    """
    确保该语种的数字人演播室自然微动循环底片存在（首次生成一次永久复用！）。
    使用首尾帧一致（start=end=anchor_{lang}.jpg）生成 5~10 秒自然眨眼呼吸微点头视频，循环时 0 跳帧。
    """
    cache_dir = os.path.join(state_dir, "anchors")
    os.makedirs(cache_dir, exist_ok=True)
    cached = os.path.join(cache_dir, f"anchor_{lang}_base.mp4")
    if os.path.exists(cached) and os.path.getsize(cached) > 100_000:
        return cached

    # 也支持直接放入 assets/anchor_{lang}_base.mp4 预置底片
    bundled = os.path.join(ASSETS_DIR, f"anchor_{lang}_base.mp4")
    if os.path.exists(bundled) and os.path.getsize(bundled) > 100_000:
        return bundled

    portrait = os.path.join(ASSETS_DIR, f"anchor_{lang}.jpg")
    if not os.path.exists(portrait):
        portrait = os.path.join(ASSETS_DIR, "anchor_en.jpg")
    if not os.path.exists(portrait):
        raise FileNotFoundError(f"缺少主播定妆照：{portrait}")

    import fal_client

    log_fn(f"🎬 首次为 {lang} 主播生成无缝演播室微动底片（仅生成 1 次，后续永久复用）…")
    img_url = fal_client.upload_file(portrait)
    prompt = (
        "Static locked studio camera, professional Web3 financial news anchor sitting calmly looking straight "
        "into the camera lens, natural subtle breathing, gentle realistic eye blinking twice, tiny warm confident "
        "head nod, mouth relaxed and gently closed, steady studio bokeh background, photorealistic broadcast lighting."
    )

    # 优先使用支持首尾同帧无缝闭环的模型（O3 Standard -> V2.1 Pro -> V1 Standard 兜底）
    candidates = [
        (
            "fal-ai/kling-video/o3/standard/image-to-video",
            {"prompt": prompt, "image_url": img_url, "end_image_url": img_url, "duration": "5", "generate_audio": False},
        ),
        (
            "fal-ai/kling-video/v2.1/pro/image-to-video",
            {"prompt": prompt, "image_url": img_url, "tail_image_url": img_url, "duration": "5"},
        ),
        (
            "fal-ai/kling-video/v1/standard/image-to-video",
            {"prompt": prompt, "image_url": img_url, "duration": "5"},
        ),
    ]

    last_err = None
    for ep, args in candidates:
        try:
            log_fn(f"  -> 调用 {ep} …")
            res = fal_client.subscribe(ep, arguments=args)
            vurl = (res.get("video") or {}).get("url")
            if vurl:
                _download_file(vurl, cached)
                log_fn(f"✅ 主播底片已永久缓存：{cached} ({os.path.getsize(cached)/1024/1024:.2f} MB)")
                return cached
        except Exception as e:
            last_err = e
            log_fn(f"  ⚠️ {ep} 不可用，切换备用模型：{e}")

    raise RuntimeError(f"无法生成主播底片：{last_err}")


def _make_seamless_loop(ff: str, base_mp4: str, target_dur: float, out_mp4: str) -> str:
    """将 5s/10s 主播微动底片通过正放+倒放无缝平铺至目标时长（25fps、720x720 居中，确保 LatentSync 极速且 0 跳帧）"""
    # 先把单段底片统一为 720x720 25fps，并拼成「正放 + 倒放」10 秒超丝滑循环单元
    with tempfile.TemporaryDirectory() as td:
        pingpong = os.path.join(td, "pp.mp4")
        subprocess.run([
            ff, "-y", "-hide_banner", "-loglevel", "error",
            "-i", base_mp4,
            "-filter_complex",
            "[0:v]scale=720:720:force_original_aspect_ratio=increase,crop=720:720,fps=25,setsar=1[fwd];"
            "[fwd]split[f1][f2];[f2]reverse,trim=start_frame=1,setpts=PTS-STARTPTS[rev];"
            "[f1][rev]concat=n=2:v=1:a=0[out]",
            "-map", "[out]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p",
            pingpong,
        ], check=True)
        subprocess.run([
            ff, "-y", "-hide_banner", "-loglevel", "error",
            "-stream_loop", "-1", "-i", pingpong,
            "-t", f"{target_dur:.2f}",
            "-c", "copy", "-movflags", "+faststart",
            out_mp4,
        ], check=True)
    return out_mp4


def generate_talking_anchor(
    ff: str,
    lang: str,
    dub_wav: str,
    total_dur: float,
    work_sub: str,
    state_dir: str,
    tag: str,
    engine: str = "latentsync",
    log_fn=print,
) -> str:
    """
    为指定语种和纯净外语配音生成精准对口型的数字人演播室视频，返回本地 MP4 路径。
    支持自动缓存（若工作目录已存在有效对口型视频则直接复用，绝不重复扣费）。
    """
    out_mp4 = os.path.join(work_sub, f"anchor_{tag}_{lang}_{engine}.mp4")
    if os.path.exists(out_mp4) and os.path.getsize(out_mp4) > 100_000:
        return out_mp4

    if not os.environ.get("FAL_KEY", "").strip():
        raise RuntimeError("未配置 FAL_KEY，无法调用数字人对口型接口")

    import fal_client

    # 将配音压成轻量 128k MP3 上传（比 WAV 小 10 倍、秒传）
    audio_mp3 = os.path.join(work_sub, f"anchor_audio_{tag}_{lang}.mp3")
    subprocess.run([
        ff, "-y", "-hide_banner", "-loglevel", "error",
        "-i", dub_wav, "-ac", "1", "-ar", "44100", "-b:a", "128k", "-t", f"{total_dur:.2f}",
        audio_mp3,
    ], check=True)
    audio_url = fal_client.upload_file(audio_mp3)

    if engine == "kling_avatar":
        portrait = os.path.join(ASSETS_DIR, f"anchor_{lang}.jpg")
        if not os.path.exists(portrait):
            portrait = os.path.join(ASSETS_DIR, "anchor_en.jpg")
        img_url = fal_client.upload_file(portrait)
        log_fn(f"🗣️ 调用 Kling AI Avatar 生成电影级对口型数字人 ({lang}, {total_dur:.1f}s)…")
        res = fal_client.subscribe(
            "fal-ai/kling-video/v1/standard/ai-avatar",
            arguments={
                "image_url": img_url,
                "audio_url": audio_url,
                "prompt": "Professional financial news anchor speaking clearly and passionately to the camera with natural facial expressions, subtle head movement, and confident broadcast presence.",
            },
        )
        vurl = (res.get("video") or {}).get("url")
        if not vurl:
            raise RuntimeError(f"Kling Avatar 未返回视频 URL：{res}")
        _download_file(vurl, out_mp4)
        log_fn(f"✅ Kling Avatar 数字人完成：{out_mp4} ({os.path.getsize(out_mp4)/1024/1024:.2f} MB)")
        return out_mp4

    # 默认：LatentSync 超省钱日更流水线（约 $0.20 / 40s）
    base_mp4 = ensure_base_loop_video(lang, state_dir, log_fn=log_fn)
    loop_mp4 = os.path.join(work_sub, f"anchor_loop_{tag}_{lang}.mp4")
    _make_seamless_loop(ff, base_mp4, total_dur, loop_mp4)
    video_url = fal_client.upload_file(loop_mp4)

    log_fn(f"🗣️ 调用 fal-ai/latentsync 精准对口型 ({lang}, {total_dur:.1f}s)…")
    res = fal_client.subscribe(
        "fal-ai/latentsync",
        arguments={
            "video_url": video_url,
            "audio_url": audio_url,
        },
    )
    vurl = (res.get("video") or {}).get("url")
    if not vurl:
        raise RuntimeError(f"LatentSync 未返回视频 URL：{res}")
    _download_file(vurl, out_mp4)
    log_fn(f"✅ LatentSync 数字人对口型完成：{out_mp4} ({os.path.getsize(out_mp4)/1024/1024:.2f} MB)")
    return out_mp4
