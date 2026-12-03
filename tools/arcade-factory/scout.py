#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🔍 Agent 1 · 双引擎全球爆款雷达（X 实时热榜 + 全球高留存游戏趋势）
1. Engine A (x-trend): 实时抓取 X/Twitter 全球/美/韩/印实时热榜（trends24.in）+ CoinGecko 实时热币/Web3叙事，
   过滤政治敏感与商业商标，把当日 X 最火话题/热梗转化为真正好玩、高爽感、自带社媒传播基因的原创小游戏！
2. Engine B (viral-hit): 结合 itch.io Top Web / Hacker News Show HN / GitHub HTML5 热门与站内 /api/arcade 真实充值反馈，
   挑选高留存深玩法品类（肉鸽割草、塔防、倍率冒险、弹珠、飞刀Boss、三消、贪吃蛇大乱斗等）。
"""
import json
import os
import re
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLAY = ROOT / "play"

TRADEMARK_BLOCK = re.compile(
    r"\b(mario|pokemon|pikachu|minecraft|tetris|pacman|pac-man|sonic|zelda|kirby|disney|marvel|flappy bird|angry birds|candy crush|clash royale|subway surfers|roblox|fortnite|nintendo|playstation|xbox|valorant|genshin|league of legends|iron man|batman|spider-man)\b",
    re.I,
)

# 全球高留存、高付费转化的深度爽游品类池（绝不做枯燥浅层小玩具）
VIRAL_BACKLOG = [
    ("neon-mines-rush", "strategy", "高肾上腺素倍率扫雷爬塔（Web3 玩家付费率最高玩法：5×5 量子雷区翻格叠加倍率 1.2x→50x，随时落袋锁定积分或连胜冲榜，3大道具：透视安全格 / 免爆护盾 / 倍率翻倍）"),
    ("tower-defense-nova", "strategy", "赛博星环塔防（真正好玩的多波次策略塔防：建造并升级激光塔/冰冻塔/电磁炮塔拦截霓虹敌军波次与巨型 Boss，道具：金币空投 / 全图冰封 / 轨道核爆）"),
    ("brick-breaker-orbit", "arcade", "百球弹射打砖块（Ballz 爆款物理弹球：瞄准发射 10→100 颗连珠能量球疯狂反弹粉碎数字方块，吃道具球扩张弹幕，道具：激光清底行 / 双倍弹球 / 绝境清半屏）"),
    ("knife-galaxy-boss", "arcade", "飞刃插星球 Boss 战（Knife Hit 爽感街机：单指精准将光刃射入变速旋转星核，切碎星晶并每 3 关挑战机械 Boss，道具：子弹时间慢放 / 爆裂贯穿刃 / 绝境复活）"),
    ("snake-arena-glow", "arcade", "霓虹贪吃蛇大乱斗（Slither.io 单机竞技版：丝滑摇杆走位加速漂移围杀 12 条智能 AI 蛇抢食发光能量尸体，道具：无敌磁力冲刺 / 体积暴涨 / 复活保留长度）"),
    ("pinball-cyber-rush", "arcade", "赛博霓虹弹珠台（高爽感真实物理弹珠台：左右挡板反弹能量球狂撞 10× 倍率缓冲器与连击斜坡，触发多球狂潮，道具：三球狂潮 / 底部防漏激光盾 / 分数双倍）"),
    ("tile-triple-zen", "puzzle", "霓虹三消羊了个羊（Triple Tile Match 高转化解谜：多层立体霓虹方块点选进 7 格槽三连消除，越往后越上头，道具：移出 3 张暂存 / 全局洗牌 / 撤回复活）"),
    ("drop-2048-chain", "merge", "重力下落 2048 连爆（Drop the Number 爽感合成：选择轨道下落 2/4/8/16 方块触发多级连锁合并冲 4096，道具：砸碎阻碍块 / 清除底行 / 绝境复活）"),
    ("water-sort-alchemy", "puzzle", "赛博魔药分类（Water Sort 爆款解谜：倾倒发光霓虹魔药将同色归入试管，关卡递增带连胜奖，道具：加空试管 / 撤回一步 / 直接通关）"),
    ("asteroid-turbo-rush", "arcade", "光速隧道飙车（霓虹 3 车道极速闪避：左右切道漂移吃能源星、撞碎倍率门、躲激光障与流星雨，道具：超级磁铁 / 护盾冲撞 / 满速复活）"),
    ("dungeon-blade-dash", "arcade", "地牢瞬斩肉鸽（划屏瞬移一击必杀：手指拖拽瞄准瞬移路径一刀穿透整排怪物触发连斩倍率，每清一关三选一强化，道具：全屏雷斩 / 护盾 / 满血复活）"),
    ("plinko-cosmos-drop", "strategy", "深空霓虹弹珠倍率塔（Plinko 爽感物理掉落：连续投放发光能量球穿过 12 层霓虹钉阵冲刺底部 15×/50× 黄金槽，连中暴击狂潮，道具：十连黄金球 / 扩大高倍槽 / 补充能量球）"),
]


def _fetch_text(url: str, timeout: int = 9) -> str:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 (compatible; AiLGNSRadar/2.0; +https://ailgns.dev/play/)"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "ignore")


def fetch_x_realtime_trends() -> dict:
    """抓取 X（Twitter）全球 / 美 / 韩 / 印 实时热榜 + CoinGecko 实时热币"""
    out = {"global": [], "us": [], "kr": [], "in": [], "crypto": []}
    for key, url in [
        ("global", "https://trends24.in/"),
        ("us", "https://trends24.in/united-states/"),
        ("kr", "https://trends24.in/korea/"),
        ("in", "https://trends24.in/india/"),
    ]:
        try:
            html = _fetch_text(url, timeout=9)
            m = re.search(r"<ol[^>]*class=[\"']?trend-card__list[\"']?[^>]*>([\s\S]*?)</ol>", html)
            chunk = m.group(1) if m else html[:40000]
            items = re.findall(r"<a[^>]*class=[\"']?trend-link[\"']?[^>]*>([^<]+)</a>", chunk)
            if not items:
                items = re.findall(r"<a[^>]+href=\"https://twitter\.com/search[^>]*>([^<]+)</a>", chunk)
            clean = []
            for it in items[:14]:
                t = it.strip()
                if t and not TRADEMARK_BLOCK.search(t) and t not in clean:
                    clean.append(t)
            out[key] = clean[:10]
        except Exception:
            pass

    try:
        cg = json.loads(_fetch_text("https://api.coingecko.com/api/v3/search/trending", timeout=9))
        out["crypto"] = [
            f"{c['item']['name']} ({c['item']['symbol']})"
            for c in (cg.get("coins") or [])[:8]
            if c.get("item")
        ]
    except Exception:
        pass
    return out


def fetch_global_game_trends() -> str:
    snippets = []
    try:
        itch = _fetch_text("https://itch.io/games/top-sellers/platform-web.xml", timeout=9)
        root = ET.fromstring(itch)
        titles = [it.findtext("title") or "" for it in root.findall("./channel/item")[:8]]
        titles = [t for t in titles if t and not TRADEMARK_BLOCK.search(t)]
        if titles:
            snippets.append("itch.io Top Web Games: " + " | ".join(titles[:6]))
    except Exception:
        pass
    try:
        hn = json.loads(_fetch_text("https://hn.algolia.com/api/v1/search_by_date?query=game&tags=show_hn&hitsPerPage=6", timeout=9))
        ht = [h.get("title") or "" for h in (hn.get("hits") or []) if h.get("title") and not TRADEMARK_BLOCK.search(h.get("title") or "")]
        if ht:
            snippets.append("Show HN Web Games: " + " | ".join(ht[:5]))
    except Exception:
        pass
    try:
        st = json.loads(_fetch_text("https://ailgns.dev/api/arcade", timeout=8)).get("stats") or {}
        snippets.append(f"Live Arcade Stats: players={st.get('players', 0)}, paidDai={st.get('paidDai', 0)}, buys={st.get('buys', 0)}")
    except Exception:
        pass
    return "\n".join(snippets)


def call_llm(api_key: str, base_url: str, model: str, system: str, user: str, max_tokens: int = 4096) -> dict:
    last_err = None
    for attempt in range(2):
        try:
            body = json.dumps({
                "model": model,
                "temperature": 0.45 if attempt == 0 else 0.25,
                "max_tokens": max_tokens,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
            }).encode("utf-8")
            req = urllib.request.Request(
                base_url.rstrip("/") + "/chat/completions",
                data=body,
                headers={"Content-Type": "application/json", "Authorization": "Bearer " + api_key},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=120) as resp:
                d = json.loads(resp.read().decode("utf-8"))
                return json.loads(d["choices"][0]["message"]["content"])
        except Exception as e:
            last_err = e
    raise RuntimeError(f"Scout LLM failed: {last_err}")


def pick_next_gdd(api_key: str, base_url: str, model: str, forced_slug: str = "", mode: str = "viral-hit") -> dict:
    cat = json.loads((PLAY / "catalog.json").read_text(encoding="utf-8"))
    existing = {g["slug"] for g in (cat.get("games") or [])}

    x_trends = fetch_x_realtime_trends() if mode == "x-trend" else {}
    game_trends = fetch_global_game_trends()

    if mode == "x-trend" and not forced_slug:
        x_summary = json.dumps(x_trends, ensure_ascii=False)
        print(f"[scout:x-trend] Live X Trends -> US:{x_trends.get('us', [])[:4]} Crypto:{x_trends.get('crypto', [])[:4]}", flush=True)
        mode_directive = (
            "MODE = LIVE X (TWITTER) REAL-TIME TRENDING HIT!\n"
            f"TODAY'S LIVE X & CRYPTO REAL-TIME CHARTS:\n{x_summary}\n"
            "Pick ONE hot, exciting, SAFE, NON-POLITICAL, NON-TRADEMARKED live trend from the charts above "
            "(e.g. Bitcoin/Crypto rally, AI surge, Space/Tech, Viral Puzzle/Combat/Racing/Meme wave — NEVER politicians, tragedies, or copyrighted brands!).\n"
            "Turn that exact live X trend into a GENUINELY ADDICTIVE, HIGH-ADRENALINE arcade/roguelike/multiplier game that players will immediately share on X!\n"
            "Set `category` = \"x-trend\", `sourceEngine` = \"x-trend\", and `xTrendTopic` = the exact live trend you rode.\n"
            "Make the gameplay DEEP & FUN (real dodging/shooting/risk-reward multiplier/combo waves/bosses — NEVER a boring click-to-increment cookie clicker!)."
        )
    else:
        chosen = None
        if forced_slug:
            for row in VIRAL_BACKLOG:
                if row[0] == forced_slug:
                    chosen = row
                    break
            if not chosen:
                chosen = (forced_slug, "arcade", f"高爽感原创 HTML5 竖屏爆款游戏：{forced_slug}")
        else:
            for row in VIRAL_BACKLOG:
                if row[0] not in existing:
                    chosen = row
                    break
        mode_directive = (
            f"MODE = HIGH-RETENTION VIRAL GAME HIT!\n"
            + (
                f"Build this proven ultra-addictive viral concept (not yet published): slug={chosen[0]}, category={chosen[1]}, concept={chosen[2]}"
                if chosen
                else "Invent a fresh, deeply replayable action roguelike, multiplier strategy, or physics arcade hit NOT in existing slugs."
            )
            + "\nSet `sourceEngine` = \"ai-hit\"."
        )

    sys_prompt = """You are the Chief Game Producer of AiLGNS AI Arcade (ailgns.dev/play/).
Design ONE GENUINELY FUN, HIGH-RETENTION commercial-grade HTML5 Canvas web game that players love playing for 15+ minutes on mobile portrait (390x844) & desktop, and eagerly spend Arcade Coins (DAI / AiLGNS / LGNS) on 3 high-impact power-ups (15 / 25 / 40 coins).

STRICT FUN & SAFETY RULES:
- ZERO boring shallow toys! Every game MUST have: (a) tactile responsive controls (touch drag/tap + keyboard/mouse), (b) escalating challenge (waves/levels/bosses OR risk-reward multipliers), (c) combo streaks + screen shake + particles + floating crit/score popups, and (d) 3 genuinely exciting power-ups.
- 100% ORIGINAL name, visuals, and code. ZERO trademarked IPs, ZERO political controversies, ZERO real people defamation.
- `category` MUST be one of: "x-trend", "arcade", "strategy", "puzzle", "merge".
- `slug` MUST be lowercase kebab-case (4-30 chars, [a-z0-9-]) and NOT in existing slugs.
- Provide rich, natural, SEO-optimized copy for ALL 4 languages: "zh", "en", "ko", "hi".
- Return STRICT JSON matching this exact schema:
{
  "slug": "...",
  "category": "x-trend|arcade|strategy|puzzle|merge",
  "sourceEngine": "x-trend|ai-hit",
  "xTrendTopic": "exact live X/crypto trend if x-trend else empty string",
  "wide": false,
  "sourceTrend": "concise summary of why this game is viral right now",
  "mechanicSpec": "DETAILED engineering blueprint: exact Canvas layout, touch+mouse controls, core loop math, escalating waves/levels/multipliers, combo & juice FX, game over rule, and exact mechanics of all 3 power-up items",
  "title": {"zh": "...", "en": "...", "ko": "...", "hi": "..."},
  "tagline": {"zh": "...", "en": "...", "ko": "...", "hi": "..."},
  "desc": {"zh": "...", "en": "...", "ko": "...", "hi": "..."},
  "howTo": {"zh": ["...", "...", "..."], "en": ["...", "...", "..."], "ko": ["...", "...", "..."], "hi": ["...", "...", "..."]},
  "items": [
    {"id": "item1", "cost": 15, "name": {"zh": "...", "en": "...", "ko": "...", "hi": "..."}},
    {"id": "item2", "cost": 25, "name": {"zh": "...", "en": "...", "ko": "...", "hi": "..."}},
    {"id": "revive", "cost": 40, "name": {"zh": "...", "en": "...", "ko": "...", "hi": "..."}}
  ],
  "faq": {
    "zh": [{"q": "...", "a": "..."}, {"q": "...", "a": "..."}, {"q": "...", "a": "..."}],
    "en": [{"q": "...", "a": "..."}, {"q": "...", "a": "..."}, {"q": "...", "a": "..."}],
    "ko": [{"q": "...", "a": "..."}, {"q": "...", "a": "..."}, {"q": "...", "a": "..."}],
    "hi": [{"q": "...", "a": "..."}, {"q": "...", "a": "..."}, {"q": "...", "a": "..."}]
  }
}"""

    user_prompt = (
        f"Already published slugs (DO NOT reuse): {sorted(existing)}\n\n"
        f"{mode_directive}\n\n"
        f"Global Web Game Context:\n{game_trends}\n\n"
        "Generate the complete GDD JSON now."
    )
    gdd = call_llm(api_key, base_url, model, sys_prompt, user_prompt, max_tokens=4096)
    gdd["slug"] = re.sub(r"[^a-z0-9-]", "-", str(gdd.get("slug") or "neon-rush").lower()).strip("-")[:30]
    if not gdd["slug"] or gdd["slug"] in existing:
        gdd["slug"] = (gdd["slug"][:24] or "neon-game") + "-x"
    if mode == "x-trend":
        gdd["category"] = "x-trend"
        gdd["sourceEngine"] = "x-trend"
    return gdd
