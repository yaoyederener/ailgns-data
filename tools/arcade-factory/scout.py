#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🔍 Agent 1 · 全球爆款趋势雷达（Trend Scout）
1. 实时抓取全球热门网页/轻度小游戏榜单线索（GitHub html5-game 热门 + itch.io web 热门 + 全球常青高留存爆款玩法库）；
2. 过滤已上线游戏（play/catalog.json）与受版权保护商业 IP（Mario / Pokemon / Minecraft 等）；
3. 读取 /api/arcade 线上真实游玩与充值数据，向高转化玩法倾斜；
4. 调用 LLM 生成结构化《游戏策划案 GDD》与四语 GEO/SEO 文案。
"""
import json
import os
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLAY = ROOT / "play"

TRADEMARK_BLOCK = re.compile(
    r"\b(mario|pokemon|pikachu|minecraft|tetris|pacman|pac-man|sonic|zelda|kirby|disney|marvel|flappy bird|angry birds|candy crush|clash royale|subway surfers|roblox|fortnite)\b",
    re.I,
)

# 全球高留存、高内购转化的原创机制池（完全原创命名/美术/代码，规避一切商标）
VIRAL_BACKLOG = [
    ("hexa-sort-neon", "puzzle", "六边形色块堆叠消除（Hexa Sort 爆款机制：拖拽彩色六边形叠塔，相邻同色自动翻页合并满 10 个爆裂消除）"),
    ("brick-breaker-orbit", "arcade", "百球弹射打砖块（Ballz / Brick Breaker 爆款机制：瞄准发射连珠弹球撞击数字方块，每回合下落逼近底线，道具激光清行/双倍球数）"),
    ("tower-stack-sky", "arcade", "极限节奏堆高塔（Stack 爆款机制：精准点击切齐落块，连续完美重合触发扩大光环与音阶暴击，道具自动完美对齐/复活）"),
    ("knife-galaxy", "arcade", "飞刃插星球（Knife Hit 爆款机制：点击将光刃射入旋转核心，避开已有光刃并切碎星晶，每 5 关 Boss 变速，道具减速/复活）"),
    ("water-sort-lab", "puzzle", "霓虹魔药分类（Water Sort 爆款机制：点击倒液把同色霓虹药水归入同一试管，步步紧逼超上头，道具加空管/撤回/跳关）"),
    ("bubble-pop-cosmos", "puzzle", "星际泡泡龙（Bubble Shooter 爆款机制：反弹瞄准射击三消同色星泡，击落悬空大群触发暴击，道具彩虹球/激光清顶）"),
    ("arrow-escape-grid", "puzzle", "箭头迷宫解困（Tap Away / Arrow Escape 爆款机制：点击不被挡住的箭头块滑出棋盘，极简解压，道具炸毁阻挡块/洗牌）"),
    ("survivor-pulse", "arcade", "霓虹割草幸存者（Vampire Survivors 极简版：单指摇杆走位自动发射环形脉冲武器，升级三选一技能，道具全屏核爆/满血复活）"),
    ("tile-triple-zen", "puzzle", "霓虹三消羊了个羊（Triple Tile Match 爆款机制：多层叠牌点选进 7 格槽三连消除，极高道具转化率，道具移出 3 张/洗牌/撤回）"),
    ("drop-2048-chain", "merge", "下落合并 2048（Drop the Number 爆款机制：选择列下落数字方块，同数字相邻自动连锁合并冲 4096，道具砸碎/清底行）"),
    ("screw-unlock-pro", "puzzle", "拧螺丝拆板大师（Screw Jam 爆款机制：点击拧下彩色螺丝放入匹配色盒，释放重力铁板，道具加临时孔位/清盒）"),
    ("snake-arena-glow", "arcade", "光轨贪吃蛇大乱斗（Slither.io 单机版：单指丝滑转向吞食光豆围杀 AI 蛇抢尸体，道具加速无敌护盾/复活保长度）"),
    ("pinball-cyber", "arcade", "赛博弹珠台（Arcade Pinball 爆款机制：左右挡板反弹能量球击打倍率缓冲器与霓虹轨道，道具多球狂潮/防漏护盾）"),
    ("color-connect-flow", "puzzle", "光束连线大师（Flow Free 爆款机制：一笔连接成对同色能量节点铺满全盘不交叉，关卡递增，道具自动连一对/跳关）"),
    ("asteroid-dodge-rush", "arcade", "光速穿梭躲陨石（Subway/Tunnel 极简竖屏版：左右切道冲刺吃金星躲激光障，速度越来越快，道具磁铁/护盾复活）"),
]


def fetch_web_trends() -> str:
    snippets = []
    try:
        req = urllib.request.Request(
            "https://api.github.com/search/repositories?q=topic:html5-game+stars:>80&sort=updated&per_page=8",
            headers={"User-Agent": "ailgns-arcade-factory/1.0", "Accept": "application/vnd.github+json"},
        )
        with urllib.request.urlopen(req, timeout=10) as r:
            data = json.loads(r.read().decode("utf-8"))
            for it in (data.get("items") or [])[:8]:
                nm = f"{it.get('name', '')}: {(it.get('description') or '')[:90]}"
                if not TRADEMARK_BLOCK.search(nm):
                    snippets.append("GitHub: " + nm)
    except Exception:
        pass
    try:
        req2 = urllib.request.Request(
            "https://ailgns.dev/api/arcade",
            headers={"User-Agent": "ailgns-arcade-factory/1.0"},
        )
        with urllib.request.urlopen(req2, timeout=8) as r2:
            st = json.loads(r2.read().decode("utf-8")).get("stats") or {}
            snippets.append(f"Live Arcade Stats: players={st.get('players', 0)}, paidDai={st.get('paidDai', 0)}, buys={st.get('buys', 0)}")
    except Exception:
        pass
    return "\n".join(snippets)


def call_llm(api_key: str, base_url: str, model: str, system: str, user: str, max_tokens: int = 4096) -> dict:
    body = json.dumps({
        "model": model,
        "temperature": 0.4,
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


def pick_next_gdd(api_key: str, base_url: str, model: str, forced_slug: str = "") -> dict:
    cat = json.loads((PLAY / "catalog.json").read_text(encoding="utf-8"))
    existing = {g["slug"] for g in (cat.get("games") or [])}

    chosen = None
    if forced_slug:
        for row in VIRAL_BACKLOG:
            if row[0] == forced_slug:
                chosen = row
                break
        if not chosen:
            chosen = (forced_slug, "arcade", f"原创爆款 HTML5 手机竖屏小游戏：{forced_slug}")
    else:
        for row in VIRAL_BACKLOG:
            if row[0] not in existing:
                chosen = row
                break

    trends = fetch_web_trends()
    seed_hint = (
        f"Recommended next viral mechanic (not yet built): slug={chosen[0]}, category={chosen[1]}, concept={chosen[2]}"
        if chosen
        else "Invent a fresh, ultra-addictive original HTML5 mobile portrait hyper-casual game not in existing slugs."
    )

    sys_prompt = """You are the Chief Game Producer for AiLGNS AI Arcade (ailgns.dev/play/).
Design ONE ultra-addictive, commercial-grade HTML5 Canvas mini-game that players discover via Google/AI Search, play free immediately on mobile portrait (390x844) & desktop, and eagerly spend Arcade Coins (topped up via DAI / AiLGNS / LGNS) on 3 exciting power-ups (15 / 25 / 40 coins).

HARD RULES:
- 100% ORIGINAL name, art direction, and code. NEVER copy trademarked brands (Mario, Pokemon, Tetris, Minecraft, Candy Crush, etc.).
- Category MUST be one of: "puzzle", "merge", "arcade", "strategy".
- slug MUST be lowercase kebab-case (3-32 chars, [a-z0-9-]) and NOT in the existing list.
- Include complete, natural, SEO-rich localization for ALL 4 languages: "zh", "en", "ko", "hi".
- Return STRICT JSON matching this exact schema:
{
  "slug": "...",
  "category": "puzzle|merge|arcade|strategy",
  "wide": false,
  "sourceTrend": "short description of viral trend",
  "mechanicSpec": "detailed implementation spec for the game engineer: board/physics math, controls (touch+mouse), scoring, combo/juice, game over condition, and EXACT effect of each of the 3 power-up items",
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

    user_prompt = f"Already published slugs (DO NOT reuse): {sorted(existing)}\n{seed_hint}\nRecent web & arcade context:\n{trends}\nGenerate the complete GDD JSON now."
    gdd = call_llm(api_key, base_url, model, sys_prompt, user_prompt, max_tokens=4096)
    gdd["slug"] = re.sub(r"[^a-z0-9-]", "-", str(gdd.get("slug") or (chosen[0] if chosen else "neon-game")).lower()).strip("-")[:32]
    if gdd["slug"] in existing:
        gdd["slug"] = (gdd["slug"][:26] + "-v2")
    return gdd
