#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🔍 Agent 1 · S 级高付费商业爆款策划总监（Monetization-First Producer）
铁律：绝不做无聊的“单局躲障碍/简陋几何块”！
每日只从全球付费转化率最高的 4 大黄金模式中精选 1～2 款深度立项（可叠加当日 X 实时热榜主题换皮）：
  1. 99% 极度不甘心魔性闯关（拧螺丝拆板、霓虹挪车、魔药排序、六边形叠消）
  2. 永久养成 & 开箱/合成爆战力（必须接入 SDK.save/onSave 钱包云存档：合成炮台塔防、神兽融合、深空采矿升级）
  3. 心跳倍率夺宝 & 护盾保命（Plinko 50× 弹珠塔、星际火箭冲刺 Crash、幸运高塔爬楼）
  4. 高胜负欲竞技大乱斗（贪吃蛇吃鸡实时榜、地牢瞬斩肉鸽、百球弹射 Boss 战）
同时自动生成 Fal.ai 3D 商业海报与背景图提示词 `artTheme`！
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

# 全球最高付费转化率 S 级黄金玩法池（全部经过验证：永久存档 / 99% 卡关不甘心 / 心跳倍率 / 竞技攀比）
S_TIER_BACKLOG = [
    (
        "plinko-cosmos-50x", "strategy", "multiplier",
        "深空 50× 霓虹弹珠倍率塔（Plinko 高转化玩法）：玩家投放发光能量球落入 11 层霓虹水晶钉阵，冲刺底部 15×/50× 黄金巨奖槽，永久金库存档冲全服榜！3 大高付费道具：十连黄金狂潮球(15🪙)、扩大两端 50× 黄金槽(25🪙)、全盘 3× 狂暴倍率翻倍(40🪙)",
        "luxury glowing sci-fi golden plinko pegboard tower with cascading neon emerald and gold energy spheres hitting 50x jackpot crystal slots"
    ),
    (
        "screw-jam-steel", "puzzle", "almost-won",
        "拧螺丝拆钢板大师（Screw Jam 全球吸金王）：第 1 关 10 秒热身秒通，第 2 关多层彩色钢板被螺丝钉死，点击把同色螺丝拧进上方匹配色盒，钢板重力翻转掉落！卡在 85% 极度不甘心！道具：新增 2 个临时孔位(15🪙)、直接拆毁 1 块挡路钢板(25🪙)、清空临时孔+复活继续(40🪙)，永久云存档通关数",
        "glossy 3D isometric metallic neon mechanical puzzle plates held by colorful gleaming jewel screws and bolts over a bright workshop"
    ),
    (
        "merge-turret-defense", "arcade", "permanent-rpg",
        "合成炮台无限塔防（永久云存档养成塔防）：3×5 阵地购买并拖拽合并 Lv.1→Lv.20 激光炮/冰霜塔/核能电磁炮抵御无尽机械虫潮与巨型 Boss！连钱包永久保存炮台等级、章节波次与战力！道具：空投 3 座高阶炮台(15🪙)、全屏绝对零度核爆(25🪙)、永久炮台攻速+40%觉醒(40🪙)",
        "futuristic glossy 3D isometric sci-fi laser defense turrets and plasma cannons firing golden beams at glowing purple cyber swarms on a glowing fortress"
    ),
    (
        "rocket-crash-100x", "strategy", "multiplier",
        "星际火箭 100× 心跳冲刺（Crash 高肾上腺素倍率玩法）：火箭点火发射倍率从 1.00× 实时飙升至 5×、20×、100×！玩家须在爆炸前点击落袋计入永久金库冲全球榜；爆炸瞬间触发「🛡️ 40🪙 应急逃生舱护盾保住全部战果」！道具：下局起步 2× 推进器(15🪙)、实时倍率翻倍(25🪙)、防爆逃生盾保命(40🪙)",
        "sleek glossy golden and cyan futuristic rocket blasting through a neon starfield leaving blazing 100x golden plasma trails and crystal sparks"
    ),
    (
        "potion-sort-alchemy", "puzzle", "almost-won",
        "炼金魔药分类大师（Water Sort 99% 不甘心闯关）：精致玻璃试管盛满多层发光魔药，点击倾倒把同色魔药归入同管触发合成特效！第 1 关 10 秒爽通，后续关卡步步紧逼！永久存档通关数！道具：撤回 3 步(15🪙)、增加 1 支空水晶管(25🪙)、魔力一键破局(40🪙)",
        "magical luminous alchemy potion glass vials filled with glowing ruby sapphire emerald and gold swirling elixirs with sparkling dust"
    ),
    (
        "dragon-merge-idle", "arcade", "permanent-rpg",
        "神龙合成进化史（永久云存档开箱合成大 R 爽游）：在浮空神殿召唤并合并 Lv.1 小火龙→Lv.30 创世金龙自动喷火轰炸世界 Boss！连钱包永久保存全部神龙图鉴与总战力！道具：瞬间孵化 8 枚高阶龙蛋(15🪙)、召唤传说黄金龙王(25🪙)、永久龙焰战力+50%(40🪙)",
        "majestic 3D stylized glowing golden and ruby baby dragons hatching from ornate crystal eggs floating above a magical sunlit sky temple"
    ),
    (
        "parking-escape-3d", "puzzle", "almost-won",
        "赛博豪车挪车大逃亡（Parking Jam 爆款魔性解谜）：俯视 3D 霓虹豪车堵满车库，按顺序点击滑动箭头豪车驶出出口，第 1 关 10 秒爽通，第 2 关 90% 卡死！道具：直升机吊走挡路车(15🪙)、全部豪车重新洗位(25🪙)、无限步数复活通关(40🪙)",
        "vibrant glossy 3D isometric colorful futuristic sports cars arranged neatly in a sleek sunlit neon rooftop parking plaza"
    ),
    (
        "snake-royale-king", "arcade", "arena",
        "霓虹蛇王吃鸡大乱斗（高胜负欲竞技场 + 永久段位云存档）：单指丝滑转向加速漂移，与 14 条带昵称的 AI 蛇王实时拼杀抢食发光能量尸体，右侧实时排名压迫感拉满！道具：10秒无敌磁力狂吸(15🪙)、开局直接变身巨蟒(25🪙)、被撞瞬间复活保留 100% 长度复仇(40🪙)",
        "vibrant glowing neon crystal cosmic serpent coiled around radiant golden energy orbs battling rival glowing snakes in a luminous arena"
    ),
    (
        "hexa-tower-sort", "puzzle", "almost-won",
        "六边形琉璃叠消（Hexa Sort 高质感解压+卡关转化）：将底部多彩立体六边形叠塔拖上蜂窝棋盘，相邻同色自动如丝般翻页堆叠满 10 层炫酷爆裂消除！道具：刷新底部 3 组叠塔(15🪙)、雷霆锤砸碎任意格(25🪙)、清中心区绝境复活(40🪙)",
        "glossy 3D pastel jade ruby sapphire and gold hexagonal stacked crystal tiles flipping in midair with glowing golden sparkles"
    ),
    (
        "brick-boss-breaker", "arcade", "arena",
        "百球轰炸机甲 Boss（Ballz 爽感物理弹幕 + 永久球数升级）：瞄准发射 20→150 颗连珠能量球疯狂反弹粉碎数字装甲与巨型机甲 Boss！道具：激光清底行(15🪙)、双倍弹球狂潮(25🪙)、清半屏+无敌复活(40🪙)",
        "dynamic glossy neon energy spheres bouncing in brilliant cyan and gold laser trails shattering glowing crystal blocks and a cyber boss"
    ),
]


def _fetch_text(url: str, timeout: int = 9) -> str:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 (compatible; AiLGNSStudio/3.0; +https://ailgns.dev/play/)"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "ignore")


def fetch_x_realtime_trends() -> dict:
    out = {"global": [], "us": [], "kr": [], "in": [], "crypto": []}
    for key, url in [
        ("global", "https://trends24.in/"),
        ("us", "https://trends24.in/united-states/"),
        ("kr", "https://trends24.in/korea/"),
        ("in", "https://trends24.in/india/"),
    ]:
        try:
            html = _fetch_text(url, timeout=8)
            m = re.search(r"<ol[^>]*class=[\"']?trend-card__list[\"']?[^>]*>([\s\S]*?)</ol>", html)
            chunk = m.group(1) if m else html[:36000]
            items = re.findall(r"<a[^>]*class=[\"']?trend-link[\"']?[^>]*>([^<]+)</a>", chunk)
            clean = [it.strip() for it in items[:12] if it.strip() and not TRADEMARK_BLOCK.search(it)]
            out[key] = clean[:8]
        except Exception:
            pass
    try:
        cg = json.loads(_fetch_text("https://api.coingecko.com/api/v3/search/trending", timeout=8))
        out["crypto"] = [f"{c['item']['name']} ({c['item']['symbol']})" for c in (cg.get("coins") or [])[:6] if c.get("item")]
    except Exception:
        pass
    return out


def fetch_live_revenue_stats() -> str:
    try:
        st = json.loads(_fetch_text("https://ailgns.dev/api/arcade", timeout=8)).get("stats") or {}
        return f"Live Arcade Revenue: players={st.get('players', 0)}, paidDai={st.get('paidDai', 0)}, buys={st.get('buys', 0)}"
    except Exception:
        return ""


def call_llm_json(api_key: str, base_url: str, model: str, system: str, user: str, max_tokens: int = 4096) -> dict:
    # 优先使用深度规划模型（若 deepseek-reasoner 不支持 json_object 或报错则平滑降级到 deepseek-chat）
    models_to_try = [model]
    if model != "deepseek-chat":
        models_to_try.append("deepseek-chat")
    last_err = None
    for mdl in models_to_try:
        try:
            payload = {
                "model": mdl,
                "max_tokens": max_tokens,
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            }
            if mdl != "deepseek-reasoner":
                payload["temperature"] = 0.35
                payload["response_format"] = {"type": "json_object"}
            req = urllib.request.Request(
                base_url.rstrip("/") + "/chat/completions",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json", "Authorization": "Bearer " + api_key},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=150) as resp:
                d = json.loads(resp.read().decode("utf-8"))
                txt = (d["choices"][0]["message"]["content"] or "").strip()
                m = re.search(r"\{[\s\S]*\}", txt)
                return json.loads(m.group(0) if m else txt)
        except Exception as e:
            last_err = e
    raise RuntimeError(f"Scout LLM failed: {last_err}")


def pick_next_gdd(api_key: str, base_url: str, model: str, forced_slug: str = "", mode: str = "s-tier", skip_slugs=None) -> dict:
    cat = json.loads((PLAY / "catalog.json").read_text(encoding="utf-8"))
    existing = {g["slug"] for g in (cat.get("games") or [])}
    skipped = {str(s).strip() for s in (skip_slugs or []) if str(s).strip()}
    blocked = existing | skipped

    planner_model = os.environ.get("GF_PLANNER_MODEL", model)
    x_trends = fetch_x_realtime_trends() if mode == "x-trend" else {}
    rev_stats = fetch_live_revenue_stats()

    chosen = None
    if forced_slug:
        chosen = next((r for r in S_TIER_BACKLOG if r[0] == forced_slug), None)
        if not chosen:
            chosen = (forced_slug, "strategy", "multiplier", f"S 级高付费商业小游戏：{forced_slug}", f"vibrant glossy 3D commercial mobile game scene for {forced_slug}")
    else:
        chosen = next((r for r in S_TIER_BACKLOG if r[0] not in blocked), None)

    if chosen:
        seed_block = (
            f"PROVEN S-TIER HIGH-CONVERTING ARCHETYPE TO BUILD:\n"
            f"- slug: {chosen[0]}\n"
            f"- category: {chosen[1]}\n"
            f"- monetizationModel: {chosen[2]}\n"
            f"- coreConcept: {chosen[3]}\n"
            f"- suggestedArtTheme: {chosen[4]}\n"
        )
        if mode == "x-trend" and x_trends.get("crypto"):
            seed_block += f"- OPTIONAL LIVE X FLAVOR (weave lightly into theme WITHOUT weakening gameplay!): {json.dumps(x_trends, ensure_ascii=False)}\n"
    else:
        seed_block = (
            "Invent a BRAND-NEW S-Tier high-converting game using ONE of the 3 highest-paying models:\n"
            "(A) 99% Almost-Won 2-Stage Puzzle, (B) Permanent Cloud-Save Chest/Merge Progression RPG, or (C) Adrenaline 50x Multiplier Risk-Reward Vault.\n"
            f"Live X Context: {json.dumps(x_trends, ensure_ascii=False)}"
        )

    sys_prompt = """You are the Executive Producer of an S-Tier Top-Grossing Mobile & Web3 Arcade Studio (Supercell / Habby / Royal Match standard).
Design ONE GENUINELY ADDICTIVE, HIGH-CONVERTING commercial HTML5 game that players love playing AND willingly spend Arcade Coins (DAI / AiLGNS / LGNS) on!

NON-NEGOTIABLE S-TIER MONETIZATION & FUN RULES:
1. ZERO boring dodge-obstacles or flat single-run toys! Every game MUST use deep player psychology:
   - Either PERMANENT CLOUD-SAVED PROGRESSION (`SDK.save` / `SDK.onSave`: permanent gear, turret levels, awakening bonuses, bankroll, lifetime clears),
   - OR 2-STAGE ALMOST-WON PUZZLE CURVE (Stage 1 effortless 10s win -> Stage 2 thrilling 85% cliffhanger where players refuse to lose),
   - OR ADRENALINE MULTIPLIER RISK-REWARD (escalating 1.2x -> 50x+ with Cash Out + Shield Rescue on bust).
2. Design 3 IRRESISTIBLE Power-Ups (15 / 25 / 40 coins) that deliver massive emotional relief or permanent power.
3. Provide a vivid `artTheme` English visual prompt (NO text/watermarks, glossy Supercell 3D aesthetic) so Fal.ai Flux generates a jaw-dropping cover & stage backdrop!
4. 100% ORIGINAL IP, zero trademarks, natural SEO copy in ALL 4 languages: "zh", "en", "ko", "hi".

Return STRICT JSON ONLY:
{
  "slug": "...",
  "category": "arcade|strategy|puzzle|merge|x-trend",
  "sourceEngine": "s-tier",
  "monetizationModel": "almost-won|permanent-rpg|multiplier|arena",
  "artTheme": "vivid English 3D stylized game scene description for Fal.ai Flux (no text)",
  "wide": false,
  "sourceTrend": "short description of proven high-converting viral model",
  "mechanicSpec": "SUPER-DETAILED engineering blueprint: exact layout over bg.jpg, permanent SDK.save fields, exact 2-stage or multiplier/RPG progression math, visual juice (3D bevels, hitstop, particles, floating numbers, musical SDK.sfx), psychological loss-rescue overlay copy, and exact effect of all 3 buyItem power-ups",
  "title": {"zh": "...", "en": "...", "ko": "...", "hi": "..."},
  "tagline": {"zh": "...", "en": "...", "ko": "...", "hi": "..."},
  "desc": {"zh": "...", "en": "...", "ko": "...", "hi": "..."},
  "howTo": {"zh": ["...", "...", "..."], "en": ["...", "...", "..."], "ko": ["...", "...", "..."], "hi": ["...", "...", "..."]},
  "items": [
    {"id": "item1", "cost": 15, "name": {"zh": "...", "en": "...", "ko": "...", "hi": "..."}},
    {"id": "item2", "cost": 25, "name": {"zh": "...", "en": "...", "ko": "...", "hi": "..."}},
    {"id": "item3", "cost": 40, "name": {"zh": "...", "en": "...", "ko": "...", "hi": "..."}}
  ],
  "faq": {
    "zh": [{"q": "...", "a": "..."}, {"q": "...", "a": "..."}],
    "en": [{"q": "...", "a": "..."}, {"q": "...", "a": "..."}],
    "ko": [{"q": "...", "a": "..."}],
    "hi": [{"q": "...", "a": "..."}]
  }
}"""

    user_prompt = f"Already published or skipped slugs (DO NOT reuse): {sorted(blocked)}\n\n{seed_block}\n{rev_stats}\nGenerate the S-Tier GDD JSON now."
    gdd = call_llm_json(api_key, base_url, planner_model, sys_prompt, user_prompt, max_tokens=4096)
    gdd["slug"] = re.sub(r"[^a-z0-9-]", "-", str(gdd.get("slug") or (chosen[0] if chosen else "s-tier-hit")).lower()).strip("-")[:30]
    if not gdd["slug"] or gdd["slug"] in blocked:
        base_s = (gdd["slug"][:24] or "s-hit")
        cand = base_s + "-pro"
        idx = 2
        while cand in blocked:
            cand = f"{base_s[:22]}-v{idx}"
            idx += 1
        gdd["slug"] = cand
    gdd["sourceEngine"] = "s-tier"
    return gdd
