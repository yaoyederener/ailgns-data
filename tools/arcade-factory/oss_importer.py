#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
🏆 Engine B · 全球高分开源 HTML5 大作自动魔改导入器（MIT / BSD / Unlicense / Apache-2.0 白名单）
功能：
  1. 仅允许商业友好开源协议（MIT / Apache-2.0 / BSD-2-Clause / BSD-3-Clause / ISC / Unlicense / CC0-1.0），自动保留原仓库 LICENSE.txt；
  2. 自动下载静态源码，彻底剥离外链 CDN / 统计脚本 / 字体 / 内联 <script> / on*=，100% 适配本站严苛沙箱 CSP；
  3. 自动注入 /play/arcade-sdk.js 与专属 5 语浮动道具栏 game.js（双倍冲榜 / 慢放护盾 / 冲榜加成 + 手机触控适配 + 全局排行榜上报）；
  4. 自动写入 play/catalog.json、生成四语 GEO 静态页与 16:10 封面，并经 auditor.py 真实双端 Chrome 审计通过才放行！

用法：
  python3 tools/arcade-factory/oss_importer.py --list
  python3 tools/arcade-factory/oss_importer.py --slug radius-raid
  python3 tools/arcade-factory/oss_importer.py --next
"""
import argparse
import io
import json
import os
import re
import shutil
import urllib.request
import zipfile
from pathlib import Path

from auditor import audit_game
from gen_pages import build_all

ROOT = Path(__file__).resolve().parents[2]
PLAY = ROOT / "play"

ALLOWED_LICENSES = {"MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "Unlicense", "CC0-1.0", "Zlib"}

# 经过百万玩家验证「真好玩」且协议商业友好的精选开源 HTML5 大作库
CURATED_OSS = [
    {
        "slug": "radius-raid",
        "repo": "jackrugile/radius-raid-js13k",
        "branch": "master",
        "license": "MIT",
        "category": "classic",
        "wide": False,
        "keep_paths": ["index.html", "js/", "LICENSE.md"],
        "score_expr": "(window.$ && typeof $.score === 'number') ? $.score : 0",
        "touch_mode": "shooter",
        "title": {
            "zh": "星域弹幕突围 · 经典开源重制",
            "en": "Radius Raid · Cyber Space Shooter",
            "ko": "래디어스 레이드 · 우주 탄막 슈팅",
            "hi": "रेडियस रेड · साइबर स्पेस शूटर"
        },
        "tagline": {
            "zh": "传奇 JS13k 冠军双摇杆星际弹幕射击！横扫五类机械敌舰与终极弹幕狂潮。",
            "en": "Legendary MIT open-source neon twin-stick space shooter! Blast enemy waves, grab energy orbs & chase global high scores.",
            "ko": "전설적인 JS13k 우주 슈팅 명작! 사방에서 몰려드는 네온 적함을 격파하고 최고 기록에 도전하세요.",
            "hi": "प्रसिद्ध ओपन-सोर्स नियॉन स्पेस शूटर! दुश्मनों की लहरों को ध्वस्त करें और ग्लोबल लीडरबोर्ड टॉप करें।"
        },
        "desc": {
            "zh": "《星域弹幕突围》（Radius Raid）改编自 GitHub 高分 MIT 开源名作，现已针对手机触控与电脑鼠键双端优化，并接入 AiLGNS 乐园币双倍冲榜与慢放护盾道具，无需下载、无广告秒开即玩。",
            "en": "Radius Raid is an acclaimed MIT open-source HTML5 neon space shoot-'em-up enhanced for instant mobile & desktop play on AiLGNS AI Arcade with optional DAI / AiLGNS / LGNS power-ups.",
            "ko": "래디어스 레이드는 MIT 오픈소스 명작 슈팅 게임을 모바일·PC 모두 완벽 지원하도록 업그레이드한 네온 우주 슈터입니다.",
            "hi": "रेडियस रेड एक लोकप्रिय MIT ओपन-सोर्स HTML5 स्पेस शूटर है जिसे मोबाइल और डेस्कटॉप दोनों के लिए तुरंत खेलने योग्य बनाया गया है।"
        },
        "howTo": {
            "zh": ["点击画面中的 PLAY 开始战斗；电脑用 WASD/方向键移动 + 鼠标瞄准射击，手机直接拖动虚拟摇杆自动开火。", "消灭敌舰拾取武器升级与回血能量，连续击杀叠加倍率冲击高分。", "关键时刻开启底部乐园币道具：双倍冲榜、子弹时间慢放或护盾冲刺。"],
            "en": ["Tap PLAY to launch. Desktop: WASD/Arrows to move + mouse to aim/shoot; Mobile: drag anywhere to move & auto-fire.", "Destroy enemy formations, collect power orbs, and chain combos for huge scores.", "Activate Arcade Coin boosters below for 2× Score Rush, Slow-Mo Matrix, or Shield Surge."],
            "ko": ["PLAY를 눌러 시작하세요. PC는 WASD+마우스 조준, 모바일은 화면 드래그로 이동하며 자동 사격합니다.", "적 편대를 격파하고 에너지 오브를 모아 고득점 콤보를 이어가세요.", "하단 아케이드 코인 부스터로 2배 점수, 슬로우 모션, 보호막을 발동할 수 있습니다."],
            "hi": ["शुरू करने के लिए PLAY दबाएं। कंप्यूटर पर WASD+माउस, मोबाइल पर स्क्रीन ड्रैग करके मूव और ऑटो-फायर करें।", "दुश्मन जहाजों को नष्ट करें और बड़े स्कोर के लिए पावर ऑर्ब्स पकड़ें।", "नीचे दिए आर्केड कॉइन बूस्टर से 2× स्कोर, स्लो-मो या शील्ड सक्रिय करें।"]
        },
        "items": [
            {"id": "x2_score", "cost": 15, "name": {"zh": "2× 双倍冲榜(60s)", "en": "2× Score Rush (60s)", "ko": "2배 점수 러시(60초)", "hi": "2× स्कोर रश (60s)"}},
            {"id": "slow_mo", "cost": 25, "name": {"zh": "子弹时间慢放(15s)", "en": "Bullet-Time Slow (15s)", "ko": "불릿타임 슬로우(15초)", "hi": "स्लो-मो मैट्रिक्स (15s)"}},
            {"id": "mega_boost", "cost": 40, "name": {"zh": "满血护盾+冲榜加分", "en": "Max Shield + Score Surge", "ko": "풀 실드 + 보너스 점수", "hi": "फुल शील्ड + स्कोर बूस्ट"}}
        ],
        "faq": {
            "zh": [
                {"q": "《星域弹幕突围》需要下载吗？手机能玩吗？", "a": "无需下载、0 广告，在浏览器直接打开即可秒玩，已专门加入手机触屏拖动与自动开火适配。"},
                {"q": "为什么这款游戏标注了 MIT 开源？", "a": "本游戏基于 GitHub 经典 MIT 开源作品 Radius Raid 进行合规适配、沙箱隔离与四语道具增强，保留原作者 MIT 许可证。"},
                {"q": "乐园币怎么充值？支持哪些币？", "a": "连钱包首次免费领 50 乐园币，也可用 Anubis 链 DAI、AiLGNS、LGNS 充值全站通用。"}
            ],
            "en": [
                {"q": "Is Radius Raid free on mobile & desktop?", "a": "Yes! Play free in any mobile or desktop browser with zero downloads and zero ads."},
                {"q": "What license is Radius Raid based on?", "a": "Adapted from the acclaimed MIT-licensed open-source HTML5 classic jackrugile/radius-raid-js13k with strict sandbox isolation and AiLGNS Arcade Coin boosters."},
                {"q": "How do Arcade Coin boosters work?", "a": "Connect a wallet for 50 free welcome coins, or top up with Anubis DAI, AiLGNS, or LGNS."}
            ],
            "ko": [
                {"q": "모바일에서도 무료로 플레이할 수 있나요?", "a": "네, 설치와 광고 없이 모바일 터치 드래그 및 PC 키보드·마우스로 바로 무료 플레이할 수 있습니다."},
                {"q": "어떤 오픈소스 기반인가요?", "a": "MIT 라이선스 명작 Radius Raid를 AiLGNS 보안 샌드박스와 4개 국어·부스터 시스템으로 업그레이드했습니다."}
            ],
            "hi": [
                {"q": "क्या रेडियस रेड मोबाइल पर मुफ्त चलता है?", "a": "हां, बिना डाउनलोड और बिना विज्ञापन के मोबाइल और कंप्यूटर ब्राउज़र में तुरंत मुफ्त खेलें।"},
                {"q": "आर्केड कॉइन कैसे मिलते हैं?", "a": "वॉलेट जोड़ने पर 50 मुफ्त कॉइन मिलते हैं, या Anubis DAI / AiLGNS / LGNS से टॉप-अप करें।"}
            ]
        }
    },
    {
        "slug": "classic-2048",
        "repo": "gabrielecirulli/2048",
        "branch": "master",
        "license": "MIT",
        "category": "classic",
        "wide": False,
        "keep_paths": ["index.html", "js/", "style/", "LICENSE.txt"],
        "score_expr": "(function(){var el=document.querySelector('.score-container');return el?parseInt(el.textContent,10)||0:0;})()",
        "touch_mode": "native",
        "title": {
            "zh": "经典原版 2048 · 霓虹冲榜版",
            "en": "Classic 2048 · Neon Leaderboard Edition",
            "ko": "오리지널 2048 · 네온 랭킹 에디션",
            "hi": "क्लासिक 2048 · नियॉन लीडरबोर्ड एडिशन"
        },
        "tagline": {
            "zh": "全球 13,500+ 星标原版 MIT 2048！原汁原味丝滑滑动合成，叠加双倍积分冲全服榜。",
            "en": "The iconic 13,500-star MIT open-source 2048! Silky swipe & arrow merging upgraded with 2× Score Rush and global leaderboards.",
            "ko": "전 세계 13,500스타 오리지널 MIT 2048! 부드러운 스와이프 합치기에 글로벌 랭킹과 부스터를 더했습니다.",
            "hi": "दुनिया का प्रसिद्ध MIT ओपन-सोर्स 2048! स्मूद स्वाइप मर्जिंग, ग्लोबल लीडरबोर्ड और बूस्टर के साथ मुफ्त खेलें।"
        },
        "desc": {
            "zh": "基于原版 MIT 开源 2048 打造，保留最纯粹的 4×4 数字翻倍手感，新增全站 .ailgns 排行榜、四语支持与双倍冲榜道具，随时随地一秒开局。",
            "en": "Built directly from the original MIT-licensed 2048 with pristine 4×4 merge physics, now enhanced with 5-language support, .ailgns leaderboards, and optional Arcade Coin boosts.",
            "ko": "오리지널 MIT 2048의 완벽한 손맛을 그대로 유지하면서 글로벌 리더보드와 아케이드 코인 부스터를 결합했습니다.",
            "hi": "मूल MIT 2048 के सटीक 4×4 मर्ज गेमप्ले के साथ अब ग्लोबल लीडरबोर्ड और आर्केड कॉइन बूस्टर उपलब्ध हैं।"
        },
        "howTo": {
            "zh": ["手机滑动屏幕、电脑按方向键/WASD 移动所有数字方块。", "相同数字相撞自动合并翻倍，一路合成 2048、4096 甚至 8192！", "开启底部双倍冲榜道具，合并得分实时翻倍冲击全球榜首。"],
            "en": ["Swipe on mobile or use Arrow keys / WASD on desktop to slide tiles.", "Matching numbers merge and double — aim for 2048, 4096, and beyond!", "Use Arcade Coin boosters below for 2× Score Rush or Instant Bonus Surge."],
            "ko": ["모바일 스와이프 또는 PC 방향키/WASD로 숫자 타일을 이동하세요.", "같은 숫자가 만나면 합쳐져 2배가 됩니다. 2048과 4096에 도전하세요!", "하단 코인 부스터로 2배 점수 러시를 켜고 랭킹 1위를 노려보세요."],
            "hi": ["मोबाइल पर स्वाइप करें या कंप्यूटर पर एरो की/WASD दबाएं।", "समान संख्याएं मिलकर दोगुनी हो जाती हैं — 2048 और 4096 तक पहुंचें!", "2× स्कोर रश के लिए नीचे दिए आर्केड कॉइन बूस्टर का उपयोग करें।"]
        },
        "items": [
            {"id": "x2_score", "cost": 15, "name": {"zh": "2× 双倍冲榜(60s)", "en": "2× Score Rush (60s)", "ko": "2배 점수 러시(60초)", "hi": "2× स्कोर रश (60s)"}},
            {"id": "lucky_tile", "cost": 25, "name": {"zh": "幸运冲分 +500", "en": "Lucky +500 Bonus", "ko": "럭키 +500 보너스", "hi": "लकी +500 बोनस"}},
            {"id": "mega_boost", "cost": 40, "name": {"zh": "3× 狂暴冲榜(90s)", "en": "3× Hyper Rush (90s)", "ko": "3배 하이퍼 러시(90초)", "hi": "3× हाइपर रश (90s)"}}
        ],
        "faq": {
            "zh": [
                {"q": "这是原版 2048 吗？免费玩吗？", "a": "是的，基于 Gabriele Cirulli 原版 MIT 开源代码构建，零广告、免下载完全免费玩。"},
                {"q": "高分如何上全球排行榜？", "a": "在游戏顶部连接 Anubis 钱包签名登录（0 Gas）后，每局高分会自动同步至全站排行榜。"}
            ],
            "en": [
                {"q": "Is this the real open-source 2048?", "a": "Yes! Adapted from Gabriele Cirulli's official MIT-licensed 2048 with zero ads and instant mobile play."},
                {"q": "How do I save my high score to the leaderboard?", "a": "Connect your Anubis wallet once (0 gas sign-in) and your scores automatically post to the global board."}
            ],
            "ko": [
                {"q": "오리지널 2048 무료 게임인가요?", "a": "네, MIT 오픈소스 원작 2048 기반이며 광고와 설치 없이 완전 무료로 즐길 수 있습니다."}
            ],
            "hi": [
                {"q": "क्या यह असली ओपन-सोर्स 2048 है?", "a": "हां, यह मूल MIT 2048 पर आधारित है और बिना किसी विज्ञापन के बिल्कुल मुफ्त है।"}
            ]
        }
    },
    {
        "slug": "star-battle-mit",
        "repo": "gd4Ark/star-battle",
        "branch": "master",
        "license": "MIT",
        "category": "classic",
        "wide": False,
        "keep_paths": ["index.html", "css/", "js/", "img/", "sound/", "LICENSE"],
        "score_expr": "(function(){var el=document.querySelector('#score, .score');return el?parseInt(el.textContent.replace(/[^0-9]/g,''),10)||0:0;})()",
        "touch_mode": "native",
        "title": {
            "zh": "星际雷霆战机 · MIT 经典射击",
            "en": "Star Battle · MIT Arcade Spaceship",
            "ko": "스타 배틀 · 우주 전투기 슈팅",
            "hi": "स्टार बैटल · स्पेसशिप शूटर"
        },
        "tagline": {
            "zh": "GitHub 高星 MIT 开源星际战机射击大作！击毁敌舰收集燃料与积分，冲击全服排行榜。",
            "en": "High-star MIT open-source HTML5 spaceship shooter! Blast enemy squadrons, dodge asteroids & chase the global leaderboard.",
            "ko": "GitHub 인기 MIT 오픈소스 우주 전투기 슈팅! 적 편대를 격추하고 글로벌 랭킹에 도전하세요.",
            "hi": "लोकप्रिय MIT ओपन-सोर्स स्पेसशिप शूटर! दुश्मन जहाजों को नष्ट करें और ग्लोबल रैंक पाएं।"
        },
        "desc": {
            "zh": "基于 GitHub 350+ 星标 MIT 开源经典 Star Battle 适配，完整保留流畅宇宙战机射击手感与音效，并接入 AiLGNS 四语界面与乐园币双倍冲榜道具。",
            "en": "Adapted from the 350+ star MIT open-source classic Star Battle with crisp arcade spaceship combat, sandbox isolation, and optional DAI / AiLGNS / LGNS score boosters.",
            "ko": "MIT 오픈소스 명작 Star Battle을 AiLGNS 보안 샌드박스 및 아케이드 코인 부스터와 결합한 우주 슈팅 게임입니다.",
            "hi": "MIT ओपन-सोर्स क्लासिक Star Battle पर आधारित स्पेस शूटर, अब सैंडबॉक्स सुरक्षा और आर्केड कॉइन बूस्टर के साथ मुफ्त उपलब्ध।"
        },
        "howTo": {
            "zh": ["点击开始驾驶星际战机，使用方向键/WASD 走位并空格开火消灭迎面敌舰。", "注意拾取蓝色燃料罐保持航行能量，躲避陨石与敌方激光。", "开启底部乐园币道具享受双倍冲榜与护盾加分！"],
            "en": ["Launch your starfighter, steer with Arrow keys / WASD, and press Space to blast enemies.", "Collect fuel pods to keep flying and dodge incoming asteroids and plasma fire.", "Trigger Arcade Coin boosters below for 2× Score Rush and bonus points!"],
            "ko": ["방향키/WASD로 전투기를 조종하고 스페이스바로 적기를 격파하세요.", "연료 캡슐을 모아 생존하고 운석을 피하세요.", "하단 아케이드 코인 부스터로 2배 점수 러시를 발동하세요!"],
            "hi": ["एरो की/WASD से जहाज चलाएं और स्पेस से फायर करें।", "ईंधन इकट्ठा करें और दुश्मन के हमलों से बचें।", "2× स्कोर रश के लिए नीचे दिए आर्केड कॉइन बूस्टर चलाएं।"]
        },
        "items": [
            {"id": "x2_score", "cost": 15, "name": {"zh": "2× 双倍冲榜(60s)", "en": "2× Score Rush (60s)", "ko": "2배 점수 러시(60초)", "hi": "2× स्कोर रश (60s)"}},
            {"id": "fuel_boost", "cost": 25, "name": {"zh": "冲榜能量 +500", "en": "Score Surge +500", "ko": "에너지 보너스 +500", "hi": "स्कोर बूस्ट +500"}},
            {"id": "mega_boost", "cost": 40, "name": {"zh": "3× 狂暴冲榜(90s)", "en": "3× Hyper Rush (90s)", "ko": "3배 하이퍼 러시(90초)", "hi": "3× हाइपर रश (90s)"}}
        ],
        "faq": {
            "zh": [{"q": "这款战机射击游戏免费吗？", "a": "完全免费、零广告，基于 MIT 开源名作合规适配并在严苛沙箱内运行。"}],
            "en": [{"q": "Is Star Battle free to play online?", "a": "Yes! Play free in your browser with zero ads, adapted from the MIT open-source repository."}],
            "ko": [{"q": "무료로 플레이할 수 있나요?", "a": "네, MIT 오픈소스 원작 기반으로 광고 없이 무료 플레이 가능합니다."}],
            "hi": [{"q": "क्या स्टार बैटल मुफ्त है?", "a": "हां, बिना विज्ञापन और डाउनलोड के तुरंत मुफ्त खेलें।"}]
        }
    }
]


def build_bridge_js(spec: dict) -> str:
    """Generate a tailored, CSP-clean game.js bridge that adds 5-lang Arcade Coin Boost Bar + Leaderboard + Mobile Touch."""
    slug = spec["slug"]
    items = spec["items"]
    score_expr = spec["score_expr"]
    touch_mode = spec.get("touch_mode", "native")
    i18n_items = [
        {
            "id": it["id"],
            "cost": it["cost"],
            "zh": it["name"]["zh"],
            "hant": it["name"]["zh"],
            "en": it["name"]["en"],
            "ko": it["name"]["ko"],
            "hi": it["name"]["hi"],
        }
        for it in items
    ]
    return f"""(function () {{
  "use strict";
  var SDK = window.AIL_GAME || {{
    ready: function () {{}}, score: function () {{}},
    buyItem: function () {{ return Promise.resolve(false); }},
    onLang: function (fn) {{ fn("zh"); }},
    sfx: {{ click: function () {{}}, pop: function () {{}}, combo: function () {{}}, clear: function () {{}}, powerup: function () {{}}, gameover: function () {{}} }}
  }};
  var ITEMS = {json.dumps(i18n_items, ensure_ascii=False)};
  var LABELS = {{
    zh: {{ boost: "加成中", mult: "倍积分", slow: "慢放护盾", pad: "按住拖动走位·自动开火" }},
    hant: {{ boost: "加成中", mult: "倍積分", slow: "慢放護盾", pad: "按住拖動走位·自動開火" }},
    en: {{ boost: "ACTIVE", mult: "× SCORE", slow: "SLOW-MO", pad: "Drag to Move & Auto-Fire" }},
    ko: {{ boost: "발동중", mult: "배 점수", slow: "슬로우", pad: "드래그 이동 · 자동 사격" }},
    hi: {{ boost: "चालू", mult: "× स्कोर", slow: "स्लो-मो", pad: "ड्रैग करें · ऑटो-फायर" }}
  }};
  var lang = "zh";
  var scoreMult = 1, multUntil = 0, bonusPts = 0, lastRaw = 0, lastSent = 0;

  // Inject sleek dark-neon responsive shell CSS & floating bottom Arcade Coin Dock
  var st = document.createElement("style");
  st.textContent = [
    "html,body{{margin:0!important;padding:0!important;overflow:hidden!important;height:100%!important;background:#0a061c!important;}}",
    ".ail-oss-dock{{position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;display:grid;grid-template-columns:repeat(3,1fr);gap:6px;max-width:480px;margin:0 auto;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Noto Sans KR','Noto Sans Devanagari',system-ui,sans-serif;}}",
    ".ail-oss-dock .ibtn{{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-height:44px;padding:4px 5px;border-radius:12px;border:1px solid rgba(196,181,253,.35);background:linear-gradient(180deg,rgba(124,58,237,.86),rgba(59,7,100,.88));color:#fff;font-weight:800;font-size:11px;cursor:pointer;backdrop-filter:blur(8px);box-shadow:0 4px 14px rgba(0,0,0,.38);}}",
    ".ail-oss-dock .ibtn small{{font-size:10px;color:#fde047;font-weight:800;}}",
    ".ail-oss-dock .ibtn:active{{transform:scale(.95);}}",
    ".ail-oss-pill{{position:fixed;top:8px;right:8px;z-index:99999;padding:4px 10px;border-radius:999px;background:rgba(124,58,237,.9);color:#fde047;font:800 12px/1.3 system-ui,sans-serif;display:none;box-shadow:0 4px 14px rgba(124,58,237,.45);}}",
    ".ail-oss-flash{{position:fixed;inset:0;pointer-events:none;z-index:99998;opacity:0;background:radial-gradient(circle,rgba(250,204,21,.45),rgba(124,58,237,.18));transition:opacity .35s;}}",
    "{('.container{transform-origin:top center;margin:0 auto!important;padding-bottom:66px!important;} .heading{margin-bottom:6px!important;} .title{color:#fde047!important;font-size:48px!important;} .above-game,.game-explanation,.container>p,hr{display:none!important;} body{display:flex;align-items:flex-start;justify-content:center;padding-top:12px!important;}' if slug == 'classic-2048' else '')}",
    "{('#wrap{transform-origin:center center!important;}' if slug == 'radius-raid' else '')}"
  ].join("");
  document.head.appendChild(st);

  var pill = document.createElement("div");
  pill.className = "ail-oss-pill";
  document.body.appendChild(pill);

  var flash = document.createElement("div");
  flash.className = "ail-oss-flash";
  document.body.appendChild(flash);

  var dock = document.createElement("div");
  dock.className = "ail-oss-dock";
  var btns = [];
  ITEMS.forEach(function (it, idx) {{
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ibtn";
    var sp = document.createElement("span");
    var sm = document.createElement("small");
    sm.textContent = it.cost + " 🪙";
    b.appendChild(sp);
    b.appendChild(sm);
    b.addEventListener("click", function () {{
      SDK.buyItem(it.id, it.cost, it).then(function (ok) {{
        if (!ok) return;
        flash.style.opacity = "1";
        setTimeout(function () {{ flash.style.opacity = "0"; }}, 260);
        SDK.sfx.powerup();
        if (idx === 0) {{
          scoreMult = Math.max(scoreMult, 2);
          multUntil = Date.now() + 60000;
        }} else if (idx === 1) {{
          if (window.$ && $.hero) {{
            $.dt = 0.45;
            $.hero.life = Math.min(1, ($.hero.life || 0.5) + 0.5);
            setTimeout(function () {{ if (window.$) $.dt = 1; }}, 15000);
          }} else {{
            bonusPts += 500;
          }}
        }} else {{
          scoreMult = 3;
          multUntil = Date.now() + 90000;
          bonusPts += 800;
          if (window.$ && $.hero) {{
            $.hero.life = 1;
            if (Array.isArray($.enemies)) $.enemies.length = Math.min($.enemies.length, 2);
          }}
        }}
        reportScore(true);
      }});
    }});
    dock.appendChild(b);
    btns.push({{ el: sp, it: it }});
  }});
  document.body.appendChild(dock);

  function applyLang(l) {{
    lang = LABELS[l] ? l : "zh";
    btns.forEach(function (x) {{
      x.el.textContent = x.it[lang] || x.it.en;
    }});
  }}

  function fitLayout() {{
    var vw = window.innerWidth || 390;
    var vh = (window.innerHeight || 600) - 64;
    if ("{slug}" === "radius-raid") {{
      var wrap = document.getElementById("wrap");
      if (wrap) {{
        var w0 = wrap.offsetWidth || 820;
        var h0 = wrap.offsetHeight || 620;
        var sc = Math.min((vw - 12) / w0, (vh - 12) / h0, 1);
        wrap.style.left = "50%";
        wrap.style.top = Math.round(vh / 2) + "px";
        wrap.style.marginLeft = "0";
        wrap.style.marginTop = "0";
        wrap.style.transform = "translate(-50%,-50%) scale(" + sc.toFixed(3) + ")";
      }}
    }} else if ("{slug}" === "classic-2048") {{
      var c = document.querySelector(".container");
      if (c) {{
        var sc2 = Math.min((vw - 16) / 500, (vh - 16) / 600, 1);
        c.style.transform = "scale(" + sc2.toFixed(3) + ")";
      }}
    }}
  }}
  window.addEventListener("resize", fitLayout);
  setInterval(fitLayout, 500);
  setTimeout(fitLayout, 150);

  // Mobile touch bridge for desktop canvas shooter (Radius Raid)
  if ("{touch_mode}" === "shooter") {{
    var active = false, sx = 0, sy = 0;
    document.addEventListener("pointerdown", function (ev) {{
      if (ev.target && ev.target.closest && ev.target.closest(".ail-oss-dock")) return;
      // Auto-start game if on menu screen
      if (window.$ && $.state === "menu" && typeof $.setState === "function") {{
        $.setState("play");
      }}
      active = true; sx = ev.clientX; sy = ev.clientY;
      if (window.$ && $.mouse) $.mouse.down = 1;
    }});
    document.addEventListener("pointermove", function (ev) {{
      if (!active || !window.$ || !$.keys || !$.keys.state) return;
      var dx = ev.clientX - sx, dy = ev.clientY - sy;
      $.keys.state.left = dx < -12 ? 1 : 0;
      $.keys.state.right = dx > 12 ? 1 : 0;
      $.keys.state.up = dy < -12 ? 1 : 0;
      $.keys.state.down = dy > 12 ? 1 : 0;
      if ($.mouse) {{ $.mouse.down = 1; }}
    }});
    function stopTouch() {{
      active = false;
      if (window.$ && $.keys && $.keys.state) {{
        $.keys.state.left = $.keys.state.right = $.keys.state.up = $.keys.state.down = 0;
      }}
      if (window.$ && $.mouse) $.mouse.down = 0;
    }}
    document.addEventListener("pointerup", stopTouch);
    document.addEventListener("pointercancel", stopTouch);
  }}

  function readRawScore() {{
    try {{ return Number({score_expr}) || 0; }} catch (_) {{ return 0; }}
  }}

  function reportScore(force) {{
    var now = Date.now();
    if (now > multUntil) scoreMult = 1;
    var raw = readRawScore();
    if (raw > lastRaw) lastRaw = raw;
    var total = Math.round(lastRaw * scoreMult) + bonusPts;
    if (scoreMult > 1) {{
      var rem = Math.max(0, Math.ceil((multUntil - now) / 1000));
      pill.style.display = "block";
      pill.textContent = "⚡ " + scoreMult + (LABELS[lang].mult || "×") + " · " + rem + "s";
    }} else {{
      pill.style.display = "none";
    }}
    if (force || total - lastSent >= 50) {{
      lastSent = total;
      if (total > 0) SDK.score(total, false);
    }}
  }}
  setInterval(function () {{ reportScore(false); }}, 1200);

  SDK.onLang(applyLang);
  SDK.ready({{ slug: "{slug}" }});
}})();
"""


def sanitize_html_and_scripts(gdir: Path, slug: str, spec: dict):
    idx = gdir / "index.html"
    txt = idx.read_text(encoding="utf-8", errors="ignore")

    # 1. Remove external URLs (<script src="http...">, <link href="http...">, analytics, social buttons)
    txt = re.sub(r'<script[^>]+src=["\']https?://[^"\']+["\'][^>]*>\s*</script>', "", txt, flags=re.I)
    txt = re.sub(r'<link[^>]+href=["\']https?://[^"\']+["\'][^>]*/?>', "", txt, flags=re.I)
    txt = re.sub(r'https?://[^\s"\'<>)]+', "", txt, flags=re.I)

    # 2. Extract inline <script> blocks into local files so strict CSP passes 100%
    inline_idx = [0]
    def _extract_script(m):
        attrs = m.group(1) or ""
        body = (m.group(2) or "").strip()
        if not body:
            return m.group(0)
        if "gtag" in body or "google-analytics" in body or "twttr" in body:
            return ""
        fn = f"oss-inline-{inline_idx[0]}.js"
        inline_idx[0] += 1
        clean_body = re.sub(r"\b(alert|confirm|prompt)\s*\(", "void(", body)
        (gdir / fn).write_text(clean_body + "\n", encoding="utf-8")
        return f'<script src="{fn}"></script>'

    txt = re.sub(r"<script([^>]*)>([\s\S]*?)</script>", _extract_script, txt, flags=re.I)

    # 3. Strip inline on*= event attributes
    txt = re.sub(r'\s+on[a-z]+\s*=\s*"[^"]*"', "", txt, flags=re.I)
    txt = re.sub(r"\s+on[a-z]+\s*=\s*'[^']*'", "", txt, flags=re.I)

    # 4. Ensure mobile viewport meta exists
    if "viewport" not in txt.lower():
        txt = txt.replace("<head>", '<head>\n<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">', 1)

    # 5. Append /play/arcade-sdk.js and game.js right before </body>
    inject = '\n<script src="/play/arcade-sdk.js"></script>\n<script src="game.js"></script>\n'
    if "</body>" in txt.lower():
        txt = re.sub(r"</body>", inject + "</body>", txt, count=1, flags=re.I)
    else:
        txt += inject
    idx.write_text(txt, encoding="utf-8")

    # 6. Sanitize upstream JS files (remove external URLs & alert/confirm/prompt & localStorage exceptions in opaque null origin)
    for jf in gdir.rglob("*.js"):
        if jf.name == "game.js":
            continue
        code = jf.read_text(encoding="utf-8", errors="ignore")
        code = re.sub(r'https?://[^\s"\'`;)]+', "", code)
        code = re.sub(r"\b(alert|confirm|prompt)\s*\(", "void(", code)
        # Protect localStorage access in opaque CSP sandbox (origin === "null" throws SecurityError on window.localStorage!)
        if "localStorage" in code and "AIL_LS_SAFE" not in code:
            shim = (
                "/* AIL_LS_SAFE */ window.__ailMem=window.__ailMem||{};"
                "window.__ailStore=window.__ailStore||{"
                "getItem:function(k){return Object.prototype.hasOwnProperty.call(window.__ailMem,k)?window.__ailMem[k]:null;},"
                "setItem:function(k,v){window.__ailMem[k]=String(v);},"
                "removeItem:function(k){delete window.__ailMem[k];},"
                "clear:function(){window.__ailMem={};},"
                "getObject:function(k){var v=this.getItem(k);try{return v&&JSON.parse(v);}catch(e){return null;}},"
                "setObject:function(k,v){this.setItem(k,JSON.stringify(v));},"
                "removeObject:function(k){this.removeItem(k);}"
                "};"
                "function __ailLS(){try{var s=window.localStorage;if(s){s.getItem('__t');return s;}}catch(e){}return window.__ailStore;}\n"
            )
            code = shim + re.sub(r"\bwindow\.localStorage\b|\blocalStorage\b", "__ailLS()", code)
        jf.write_text(code, encoding="utf-8")

    # 7. Strip external @import / url(http...) in CSS files
    for cf in gdir.rglob("*.css"):
        css = cf.read_text(encoding="utf-8", errors="ignore")
        css = re.sub(r"@import\s+url\([^)]*https?://[^)]*\)\s*;?", "", css, flags=re.I)
        css = re.sub(r"https?://[^\s\"')]+", "", css)
        cf.write_text(css, encoding="utf-8")

    # 8. Write tailored game.js bridge
    (gdir / "game.js").write_text(build_bridge_js(spec), encoding="utf-8")


def import_oss_game(spec: dict, day: str = "2026-12-03"):
    slug = spec["slug"]
    repo = spec["repo"]
    branch = spec["branch"]
    lic = spec["license"]
    if lic not in ALLOWED_LICENSES:
        raise RuntimeError(f"License {lic} not in allowlist for {repo}")

    # Verify live license via GitHub API
    api_req = urllib.request.Request(
        f"https://api.github.com/repos/{repo}",
        headers={"User-Agent": "ailgns-oss-importer/2.0", "Accept": "application/vnd.github+json"},
    )
    with urllib.request.urlopen(api_req, timeout=15) as r:
        meta = json.loads(r.read().decode("utf-8"))
        spdx = (meta.get("license") or {}).get("spdx_id") or ""
        if spdx not in ALLOWED_LICENSES:
            raise RuntimeError(f"GitHub SPDX mismatch for {repo}: {spdx}")

    # Download zipball
    zip_url = f"https://codeload.github.com/{repo}/zip/refs/heads/{branch}"
    print(f"[oss] downloading {repo}@{branch} ({lic})...", flush=True)
    req = urllib.request.Request(zip_url, headers={"User-Agent": "ailgns-oss-importer/2.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        zbytes = r.read()

    gdir = PLAY / "g" / slug
    if gdir.exists():
        shutil.rmtree(gdir)
    gdir.mkdir(parents=True, exist_ok=True)

    keep = spec.get("keep_paths") or ["index.html", "js/", "style/", "css/", "assets/", "LICENSE", "LICENSE.txt", "LICENSE.md"]
    with zipfile.ZipFile(io.BytesIO(zbytes)) as zf:
        prefix = zf.namelist()[0].split("/")[0] + "/"
        for member in zf.namelist():
            if not member.startswith(prefix) or member.endswith("/"):
                continue
            rel = member[len(prefix):]
            if not any(rel == k or (k.endswith("/") and rel.startswith(k)) for k in keep):
                continue
            out = gdir / ("LICENSE.txt" if rel.lower().startswith("license") else rel)
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(zf.read(member))

    sanitize_html_and_scripts(gdir, slug, spec)

    # Temporarily add to catalog and run full real-browser QA + cover capture
    cat_path = PLAY / "catalog.json"
    orig_cat = cat_path.read_text(encoding="utf-8")
    cat = json.loads(orig_cat)
    cat["games"] = [g for g in cat["games"] if g["slug"] != slug]
    entry = {
        "slug": slug,
        "date": day,
        "status": "active",
        "category": spec["category"],
        "wide": bool(spec.get("wide")),
        "sourceEngine": "oss",
        "upstream": repo,
        "license": lic,
        "title": spec["title"],
        "tagline": spec["tagline"],
        "desc": spec["desc"],
        "howTo": spec["howTo"],
        "items": spec["items"],
        "faq": spec["faq"],
    }
    cat["games"].insert(0, entry)
    cat_path.write_text(json.dumps(cat, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    build_all()

    res = audit_game(slug, capture_cover=True)
    if not res["ok"]:
        print(f"[oss] ❌ {slug} failed QA ({res['stage']}): {res['errors']}", flush=True)
        cat_path.write_text(orig_cat, encoding="utf-8")
        shutil.rmtree(gdir, ignore_errors=True)
        build_all()
        return False, res["errors"]

    build_all()
    print(f"[oss] ✅ {slug} ({repo}, {lic}) imported & PASSED full QA!", flush=True)
    return True, []


def pick_next_oss():
    cat = json.loads((PLAY / "catalog.json").read_text(encoding="utf-8"))
    existing = {g["slug"] for g in (cat.get("games") or [])}
    for spec in CURATED_OSS:
        if spec["slug"] not in existing:
            return spec
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--slug", default="")
    ap.add_argument("--next", action="store_true")
    ap.add_argument("--day", default="2026-12-03")
    args = ap.parse_args()

    if args.list:
        for s in CURATED_OSS:
            print(f"{s['slug']:18s} | {s['license']:12s} | {s['repo']}")
        return

    spec = None
    if args.slug:
        spec = next((s for s in CURATED_OSS if s["slug"] == args.slug), None)
    elif args.next:
        spec = pick_next_oss()
    if not spec:
        print("[oss] No matching unimported OSS game found.")
        return

    ok, errs = import_oss_game(spec, day=args.day)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
