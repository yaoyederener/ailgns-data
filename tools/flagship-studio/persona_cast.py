#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
✨ AiLGNS Daily One-Time Beauty Casting Engine (Plan C: 4 Localized Models/Day, Never Repeated)

Generates a unique, never-repeated 2K editorial luxury portrait via `fal-ai/nano-banana-pro` ($0.15)
+ 6s closed-lip ARRI Alexa cinema intro via `fal-ai/minimax/hailuo-2.3-fast/standard/image-to-video` ($0.19)
tailored to each target market:
  - zh: Refined Chinese quiet-luxury fintech woman (Shanghai / HK / Singapore / Kyoto / Monaco)
  - en: Refined Western/international cosmopolitan executive woman (Manhattan / Zurich / London / Miami)
  - ko: Refined Korean Gangnam quiet-luxury woman (Seoul / Han River / Seongsu / Jeju)
  - hi: Refined modern Indian executive woman (Mumbai / Dubai / Bengaluru / New Delhi luxury skyline)

Every generated model is used ONCE for that single video + its Act 2 bokeh backdrop + its magazine cover, then retired!
"""
import json
import os
import random
import secrets
import time
import urllib.request

DATA_DIR = os.environ.get("FLAGSHIP_DATA_DIR", "/data/flagship")
HISTORY_PATH = os.path.join(DATA_DIR, "persona_history.json")

LOCALE_CASTING = {
    "zh": [
        "an elegant 27-year-old East Asian Chinese woman with refined porcelain skin, softly waved dark hair, delicate pearl stud earrings, poised serene confidence",
        "a sophisticated 28-year-old Chinese woman with natural radiant editorial beauty, sleek shoulder-length dark hair, understated platinum studs, calm executive aura",
        "a graceful 26-year-old East Asian Chinese woman with luminous glass skin, soft chestnut-black hair tucked behind one ear, refined minimalist gold jewelry, warm quiet-luxury presence",
        "a poised 29-year-old Chinese fintech executive woman with striking delicate features, glossy dark hair in a loose chic low chignon, tiny diamond studs, effortless wealth aesthetic",
    ],
    "en": [
        "an elegant 28-year-old European woman with refined natural editorial beauty, warm honey-brunette softly waved hair, tiny gold hoop earrings, poised Apple-keynote executive presence",
        "a sophisticated 27-year-old Scandinavian-American woman with luminous clear skin, sleek soft-blonde hair styled effortlessly, delicate pearl studs, quiet-luxury Wall Street elegance",
        "a poised 29-year-old cosmopolitan Mediterranean woman with expressive dark eyes, glossy espresso-brown waves, minimal rose-gold ear studs, serene luxury confidence",
        "a refined 27-year-old British woman with natural freckles and radiant editorial complexion, chic auburn-brown bob, understated diamond studs, Vogue financial aesthetic",
    ],
    "ko": [
        "an elegant 26-year-old Korean woman with flawless dewy glass skin, sleek dark-brown layered hair, minimalist silver ear studs, Seoul Gangnam quiet-luxury aura",
        "a sophisticated 27-year-old Korean woman with delicate refined Seoul editorial features, soft black waves, subtle pearl drop earrings, cool poised chaebol-chic elegance",
        "a graceful 25-year-old Korean woman with luminous porcelain skin, neat low silk-ribbon ponytail, understated white-gold studs, serene minimalist luxury vibe",
        "a poised 28-year-old Korean modern executive woman with natural soft makeup, chic dark shoulder-length hair, delicate platinum jewelry, calm metropolitan confidence",
    ],
    "hi": [
        "an elegant 27-year-old modern Indian woman with radiant warm bronze skin, glossy long dark-brown waved hair, delicate minimal gold stud earrings, Mumbai luxury executive poise",
        "a sophisticated 28-year-old contemporary South Asian Indian woman with striking expressive dark eyes, sleek dark hair swept over one shoulder, subtle diamond studs, high-fashion global fintech presence",
        "a graceful 26-year-old modern Indian woman with luminous natural editorial beauty, soft layered jet-black hair, understated pearl and gold ear studs, serene Dubai-luxury confidence",
        "a poised 29-year-old Indian cosmopolitan woman with refined features, chic textured dark waves, minimal champagne-gold jewelry, effortless quiet-luxury elegance",
    ],
}

OUTFITS = [
    "a tailored champagne-ivory silk button-down blouse",
    "a minimalist cream Italian cashmere mock-neck sweater",
    "a crisp pearl-white structured blazer draped over a soft beige silk camisole",
    "an understated warm taupe satin blouse with subtle tailored collar",
    "a refined dove-grey fine-knit cashmere cardigan over an ivory silk top",
    "a sleek midnight-navy tailored silk shirt with delicate cuff details",
    "a soft blush-champagne crepe blouse with clean architectural lines",
    "a minimalist espresso-mocha cashmere knit paired with a tailored warm-camel coat draped on shoulders",
]

SCENES = {
    "zh": [
        "inside a high-floor luxury penthouse overlooking a glowing twilight Shanghai Lujiazui skyline through floor-to-ceiling glass, soft golden-violet dusk bokeh",
        "inside a serene luxury sky lounge overlooking Victoria Harbour Hong Kong at golden hour, warm architectural wood and soft twilight reflections",
        "in a sunlit minimalist Singapore Marina Bay luxury residence with floor-to-ceiling windows, airy soft morning light and refined neutral marble interior",
        "inside an ultra-modern Tokyo-style private gallery lounge with warm oak panels, soft sunset window glow, and peaceful city skyline bokeh",
        "on a refined private yacht glass-walled salon at calm sunset over Monaco harbour, silky golden-amber reflections and crisp ocean dusk bokeh",
        "inside a quiet Zurich-inspired private banking conservatory cafe with arched glass windows, soft afternoon sunlight, and blurred European architectural bokeh",
    ],
    "en": [
        "inside a luxury Manhattan Soho penthouse loft overlooking golden-hour Midtown skyscrapers through tall steel-framed windows, warm sunset bokeh",
        "inside an architectural Zurich private gallery lounge with limestone walls and tall sunlit windows, soft crisp alpine-city afternoon light",
        "in a high-floor London Canary Wharf luxury sky residence at blue-hour dusk, glowing architectural skyline bokeh and warm interior lamp light",
        "on a serene Miami waterfront luxury terrace lounge at soft peach-gold sunset, subtle ocean horizon bokeh and airy architectural white stone",
        "inside a minimalist Milanese haute-couture studio salon with travertine accents, gentle diffused daylight streaming through tall sheer curtains",
        "in a quiet Stockholm modern penthouse library with warm oak slats and soft golden twilight glow across floor-to-ceiling windows",
    ],
    "ko": [
        "inside a sleek Seoul Gangnam high-rise luxury residence overlooking the glowing twilight Han River and Lotte Tower skyline through floor-to-ceiling glass",
        "in a serene Seongsu-dong minimalist architectural gallery cafe with soft concrete, warm oak, and diffused golden afternoon light through tall glass",
        "inside a quiet luxury Hannam-dong penthouse terrace lounge at purple-gold dusk, soft city lights shimmering in shallow f/1.4 bokeh",
        "in an airy Jeju cliffside modern glass pavilion overlooking a calm pastel sunset sea, crisp Korean editorial light and travertine interior",
        "inside a refined Seoul private members sky lounge with soft champagne ambient lighting and blurred metropolitan twilight horizon",
        "in a bright minimalist Cheongdam-dong designer atelier bathed in soft morning daylight with sheer linen curtains and subtle floral bokeh",
    ],
    "hi": [
        "inside a luxury Worli Mumbai sea-facing high-rise penthouse at golden sunset, Arabian Sea and Sea Link glowing softly in f/1.4 bokeh through tall glass",
        "inside an ultra-modern Dubai DIFC luxury sky lounge overlooking glowing twilight architectural towers, warm champagne-gold interior lighting",
        "in an airy contemporary Bengaluru luxury glass-walled villa lounge surrounded by soft morning sunlight, warm teak accents, and lush blurred courtyard light",
        "inside a refined New Delhi luxury art-gallery residence with warm sandstone architecture, tall sunlit windows, and serene golden afternoon glow",
        "inside a high-floor Abu Dhabi waterfront luxury suite at calm amber-violet dusk, gleaming skyline reflections and soft minimalist interior",
        "in a serene Singapore-style botanical luxury sky conservatory at golden hour, warm architectural brass details and soft glowing city bokeh",
    ],
}

MOTION_STYLES = [
    "ARRI Alexa slow smooth push-in. She glances calmly down at her silver titanium smartphone, then gracefully raises her eyes slightly with an understated warm closed-lip smile as soft ambient light glints across her hair.",
    "ARRI Alexa gentle lateral dolly movement. She looks thoughtfully toward the glowing window horizon for a beat, then smoothly lowers her gaze back to her silver titanium smartphone with poised serene focus, lips gently closed.",
    "ARRI Alexa subtle smooth pull-back reveal. She reads her silver titanium smartphone with calm mastery, giving a refined micro-nod and slight warm closed-lip smile as sunset light catches her earrings and silk fabric.",
    "ARRI Alexa slow cinematic push-in. She gently lowers her silver titanium smartphone slightly and lifts a calm confident gaze toward the camera with a serene closed-lip smile and natural blink.",
    "ARRI Alexa subtle upward tilt and soft zoom. Her thumb gracefully glides across the edge of her silver titanium smartphone while her eyes follow attentively, then she lifts her chin subtly with composed quiet confidence, lips softly closed.",
    "ARRI Alexa smooth gentle arc orbit. Shallow f/1.4 bokeh shimmers smoothly behind her as she reads her silver titanium smartphone with effortless poise, natural subtle breathing and warm closed-lip smile.",
]


def _dl(url: str, dst: str) -> str:
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=240) as r, open(dst, "wb") as f:
        while True:
            c = r.read(262144)
            if not c:
                break
            f.write(c)
    return dst


def _pick_fresh_combo(lang: str) -> dict:
    hist = []
    if os.path.exists(HISTORY_PATH):
        try:
            hist = json.load(open(HISTORY_PATH, "r", encoding="utf-8"))
        except Exception:
            hist = []
    recent_keys = {h.get("combo_key") for h in hist[-40:]}

    cast_list = LOCALE_CASTING.get(lang) or LOCALE_CASTING["en"]
    scene_list = SCENES.get(lang) or SCENES["en"]

    chosen = None
    for _ in range(30):
        ci = random.randrange(len(cast_list))
        oi = random.randrange(len(OUTFITS))
        si = random.randrange(len(scene_list))
        mi = random.randrange(len(MOTION_STYLES))
        key = f"{lang}:{ci}:{oi}:{si}"
        if key not in recent_keys:
            chosen = (ci, oi, si, mi, key)
            break
    if not chosen:
        ci, oi, si, mi = random.randrange(len(cast_list)), random.randrange(len(OUTFITS)), random.randrange(len(scene_list)), random.randrange(len(MOTION_STYLES))
        chosen = (ci, oi, si, mi, f"{lang}:{ci}:{oi}:{si}")

    ci, oi, si, mi, key = chosen
    seed = secrets.randbelow(2_000_000_000) + 1
    hist.append({"ts": time.strftime("%Y-%m-%d %H:%M:%S"), "lang": lang, "combo_key": key, "seed": seed})
    try:
        os.makedirs(os.path.dirname(os.path.abspath(HISTORY_PATH)), exist_ok=True)
        with open(HISTORY_PATH, "w", encoding="utf-8") as f:
            json.dump(hist[-200:], f, ensure_ascii=False, indent=2)
    except Exception:
        pass

    image_prompt = (
        f"Ultra-photorealistic 9:16 vertical luxury fintech commercial editorial still shot on ARRI Alexa 65 with 50mm f/1.4 Master Prime lens. "
        f"Subject: {cast_list[ci]}, wearing {OUTFITS[oi]}, standing gracefully {scene_list[si]}. "
        f"She naturally holds a sleek silver-titanium smartphone in her hands at chest level, glancing calmly down toward the phone with an understated serene closed-lip smile. "
        f"Framing: medium portrait with generous clean airy headroom in the top 26% of the frame (head centered cleanly in the middle third of the 9:16 vertical frame). "
        f"Natural skin pores, realistic hair strands, soft flattering rim light, subtle film grain, museum-grade color grading. "
        f"Strictly zero text, zero logos, zero watermarks, lips gently closed."
    )
    motion_prompt = (
        f"Luxury fintech commercial cinematography, {MOTION_STYLES[mi]} "
        f"Natural subtle breathing, realistic eye blink, gentle motion in hair and light reflections, photorealistic skin texture, "
        f"strictly zero talking mouth movement, lips remain softly closed throughout, no text, no distortion."
    )
    return {"combo_key": key, "seed": seed, "image_prompt": image_prompt, "motion_prompt": motion_prompt}


def generate_fresh_portrait(lang: str, out_jpg: str) -> dict:
    """Step A: Generate a brand-new 2K one-time localized editorial beauty portrait via Nano Banana Pro ($0.15)."""
    import fal_client

    spec = _pick_fresh_combo(lang)
    print(f"[persona-cast] Nano Banana Pro 2K portrait ({lang}, {spec['combo_key']}, seed={spec['seed']})...", flush=True)
    res = fal_client.subscribe(
        "fal-ai/nano-banana-pro",
        arguments={
            "prompt": spec["image_prompt"],
            "aspect_ratio": "9:16",
            "resolution": "2K",
            "output_format": "jpeg",
            "num_images": 1,
            "seed": spec["seed"],
        },
    )
    img_url = res["images"][0]["url"]
    _dl(img_url, out_jpg)
    spec["portrait_path"] = out_jpg
    spec["portrait_url"] = img_url
    print(f"[persona-cast] Portrait DONE -> {out_jpg} ({os.path.getsize(out_jpg)/1024:.1f} KB)", flush=True)
    return spec


def animate_fresh_portrait(portrait_url_or_path: str, motion_prompt: str, out_mp4: str) -> str:
    """Step B: Animate the fresh portrait into a 6s closed-lip luxury opener via Hailuo 2.3 Fast ($0.19)."""
    import fal_client

    img_url = portrait_url_or_path
    if not img_url.startswith("http"):
        img_url = fal_client.upload_file(portrait_url_or_path)
    print(f"[persona-cast] Hailuo 2.3 Fast 6s opener ($0.19)...", flush=True)
    res = fal_client.subscribe(
        "fal-ai/minimax/hailuo-2.3-fast/standard/image-to-video",
        arguments={
            "image_url": img_url,
            "prompt": motion_prompt,
            "duration": "6",
            "prompt_optimizer": False,
        },
    )
    _dl(res["video"]["url"], out_mp4)
    print(f"[persona-cast] Opener DONE -> {out_mp4} ({os.path.getsize(out_mp4)/1024/1024:.2f} MB)", flush=True)
    return out_mp4


def generate_fresh_model(lang: str, out_dir: str) -> dict:
    """One-stop generator: 1 brand-new Nano Banana Pro 2K beauty + 1 brand-new 6s Hailuo opener ($0.34 total)."""
    os.makedirs(out_dir, exist_ok=True)
    jpg_path = os.path.join(out_dir, f"fresh_heroine_{lang}.jpg")
    mp4_path = os.path.join(out_dir, f"fresh_intro_{lang}.mp4")
    spec = generate_fresh_portrait(lang, jpg_path)
    animate_fresh_portrait(spec["portrait_url"], spec["motion_prompt"], mp4_path)
    spec["intro_mp4"] = mp4_path
    return spec
