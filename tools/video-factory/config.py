# -*- coding: utf-8 -*-
"""
🎬 AiLGNS 多语种会议视频工厂配置（方案 A：完整版 + 每日 10 条精华段 × 英/韩/印三语）
支持在独立海外 Linux 服务器（8C16G Ubuntu 24.04 + Docker）24 小时无人值守运行，
绝不触碰生产香港机密钥与任何钱包私钥。
"""
import os

MEETINGS_API = os.environ.get("AILGNS_MEETINGS_API", "https://ailgns.dev/api/meetings")
SITE_SHORT_URL = "https://ailgns.dev/"
COMMUNITY_INVITE_URL = "https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322"
DEFAULT_LANGS = ("en", "ko", "hi")

# Web3 / AiLGNS 专属术语保护表（强制喂给翻译 LLM，严禁乱翻品牌与核心机制词）
GLOSSARY = {
    "AiLGNS": "AiLGNS (never translate)",
    "LGNS": "LGNS (never translate)",
    "Anubis": "Anubis Chain (never translate)",
    "Helix": "Helix Protocol / Helix (never translate)",
    "Awake": "Awake (never translate)",
    "局长 OTC": "Captain OTC (en) / 국장 OTC (ko) / Captain OTC (hi)",
    "ailgns.dev": "ailgns.dev (keep exact URL)",
    ".ailgns": ".ailgns Web3 domain",
    "涡轮": "Turbine (en) / 터빈 (ko) / टर्बाइन / Turbine (hi)",
    "静默": "Silent / Staking Lock (en) / 스테이킹 락업 (ko) / स्टेकिंग (hi)",
    "通缩": "Deflationary mechanism (en) / 디플레이션 구조 (ko) / डिफ्लेशनरी मॉडल (hi)",
    "债券": "Bond (en) / 본드 (ko) / बॉन्ड (hi)",
    "质押": "Staking (en) / 스테이킹 (ko) / स्टेकिंग (hi)",
    "跨链桥": "Zero-Fee Bridge (en) / 수수료 0% 브릿지 (ko) / 0-फीस ब्रिज (hi)",
}

# 各语种神经语音池（不同变体轮换音色，天然防重且听感自然）
VOICE_POOLS = {
    "en": [
        "en-US-AndrewMultilingualNeural",
        "en-US-BrianNeural",
        "en-US-EmmaMultilingualNeural",
        "en-GB-RyanNeural",
    ],
    "ko": [
        "ko-KR-InJoonNeural",
        "ko-KR-HyunsuMultilingualNeural",
        "ko-KR-SunHiNeural",
    ],
    "hi": [
        "hi-IN-MadhurNeural",
        "hi-IN-SwaraNeural",
    ],
}

# 数字人主播专属音色池（严格匹配各语种定妆照性别：EN 男主播 / KO 女主播 / HI 男主播）
ANCHOR_VOICE_POOLS = {
    "en": [
        "en-US-AndrewMultilingualNeural",
        "en-US-BrianNeural",
        "en-GB-RyanNeural",
    ],
    "ko": [
        "ko-KR-SunHiNeural",
    ],
    "hi": [
        "hi-IN-MadhurNeural",
    ],
}

# 各语种字幕字体（Linux Docker 使用 Noto 全家桶；macOS 自动匹配系统原生韩文/天城文字体，零方块乱码）
FONT_MAP = {
    "linux": {
        "en": "Noto Sans",
        "ko": "Noto Sans CJK KR",
        "hi": "Noto Sans Devanagari",
    },
    "darwin": {
        "en": "Helvetica Neue",
        "ko": "Apple SD Gothic Neo",
        "hi": "Kohinoor Devanagari",
    },
}

# 各语种品牌口号、CTA 与默认标签（用于竖屏包装与平台发布）
LANG_META = {
    "en": {
        "name": "English",
        "badge": "AiLGNS GLOBAL · EN DUB",
        "brief_badge": "AiLGNS GLOBAL · ailgns.dev",
        "cta": "0% Fee Web3 Hub  →  https://ailgns.dev",
        "full_cta": "Watch full conference & trade 0-fee OTC at https://ailgns.dev/ | Official Community Invite: https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322",
        "hashtags": "#LGNS #AiLGNS #Helix #Web3 #DeFi #Crypto #AnubisChain",
        "tz": "America/New_York",
        "golden_hours": [9, 13, 18, 20, 22],
    },
    "ko": {
        "name": "한국어",
        "badge": "AiLGNS 글로벌 · 한국어 더빙",
        "brief_badge": "AiLGNS 글로벌 · ailgns.dev",
        "cta": "수수료 0% 웹3 허브  →  https://ailgns.dev",
        "full_cta": "전체 컨퍼런스 및 수수료 0% OTC 거래 → https://ailgns.dev/ | 공식 커뮤니티 초대 가입 → https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322",
        "hashtags": "#LGNS #AiLGNS #Helix #웹3 #디파이 #코인 #크립토",
        "tz": "Asia/Seoul",
        "golden_hours": [12, 18, 20, 21, 22],
    },
    "hi": {
        "name": "हिन्दी",
        "badge": "AiLGNS ग्लोबल · हिन्दी डब",
        "brief_badge": "AiLGNS ग्लोबल · ailgns.dev",
        "cta": "0% फीस Web3 हब  →  https://ailgns.dev",
        "full_cta": "पूरी कॉन्फ्रेंस देखें और 0% फीस OTC ट्रेड करें → https://ailgns.dev/ | आधिकारिक कम्युनिटी रजिस्ट्रेशन → https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322",
        "hashtags": "#LGNS #AiLGNS #Helix #Web3India #CryptoIndia #DeFi #HindiCrypto",
        "tz": "Asia/Kolkata",
        "golden_hours": [13, 19, 20, 21, 22],
    },
}

# 5 套防重视觉皮肤（不同账号/变体自动轮换配色、边框、微调色与进度条，彻底告别重复画面限流）
SKINS = [
    {
        "id": "royal_violet",
        "bg_hex": "0x120B24",
        "accent_hex": "0x8B5CF6",
        "accent_ass": "&H00F65C8B",  # BGR for ASS
        "gold_ass": "&H0060D5FA",
        "bar_hex": "0xA78BFA",
        "eq_sat": 1.04,
        "eq_bright": 0.01,
        "zoom": 1.00,
    },
    {
        "id": "ruby_gold",
        "bg_hex": "0x1A0A10",
        "accent_hex": "0xD97706",
        "accent_ass": "&H000677D9",
        "gold_ass": "&H007CE0FF",
        "bar_hex": "0xF59E0B",
        "eq_sat": 1.06,
        "eq_bright": 0.00,
        "zoom": 1.02,
    },
    {
        "id": "obsidian_emerald",
        "bg_hex": "0x081714",
        "accent_hex": "0x10B981",
        "accent_ass": "&H0081B910",
        "gold_ass": "&H0086EFAC",
        "bar_hex": "0x34D399",
        "eq_sat": 1.03,
        "eq_bright": 0.01,
        "zoom": 1.03,
    },
    {
        "id": "sapphire_night",
        "bg_hex": "0x0A1226",
        "accent_hex": "0x3B82F6",
        "accent_ass": "&H00F6823B",
        "gold_ass": "&H00FDE68A",
        "bar_hex": "0x60A5FA",
        "eq_sat": 1.05,
        "eq_bright": -0.01,
        "zoom": 1.01,
    },
    {
        "id": "amethyst_gold",
        "bg_hex": "0x170D21",
        "accent_hex": "0xC026D3",
        "accent_ass": "&H00D326C0",
        "gold_ass": "&H0088E6FD",
        "bar_hex": "0xE879F9",
        "eq_sat": 1.02,
        "eq_bright": 0.02,
        "zoom": 1.02,
    },
]
