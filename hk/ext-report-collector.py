#!/usr/bin/env python3
"""
AiLGNS 香港中转机外部访客逐人轨迹 + AI 实时抓页采集器
- 只读解析 /var/log/nginx/access.log（及 .1 轮转日志），不触碰 nginx 配置
- 精准识别所有外部导入人类访客（AI 平台 / 搜索引擎 / AEO 指南读者 / 社媒与推广外链），自动剔除老客直访与钱包内置 utm_source
- 还原每位外部访客的中文归属地（国家/省邦/城市/运营商/真人网 vs 机房代理）+ 逐秒站内行为时间线（含前 5 分钟 ChatGPT-User/Perplexity-User 实时查页关联、PWA 装机、空投、盘口、闪兑、客服咨询）
- 使用本机 RSA 私钥（/etc/ailgns/ext-report.pem）签名上报至 https://ailgns.dev/api/ai-report
"""
import base64
import datetime
import glob
import gzip
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter, defaultdict

LOG_GLOBS = ["/var/log/nginx/access.log.1", "/var/log/nginx/access.log"]
KEY_PATH = "/etc/ailgns/ext-report.pem"
STATE_DIR = "/var/lib/ailgns-ext"
GEO_CACHE = os.path.join(STATE_DIR, "geo-cache.json")
ENDPOINT = "https://ailgns.dev/api/ai-report"
# 过滤掉钱包自带的内部 utm_source（属于老客在钱包内直接打开）
WALLET_UTMS = {
    "tokenpocket", "tp", "okx", "okex", "bitget", "bitkeep",
    "metamask", "imtoken", "trustwallet", "safepal", "coinbase",
}
AI_BOTS = [
    ("ChatGPT-User", "用户触发取页"),
    ("Claude-User", "用户触发取页"),
    ("Perplexity-User", "用户触发取页"),
    ("OAI-SearchBot", "搜索抓取"),
    ("Claude-SearchBot", "搜索抓取"),
    ("PerplexityBot", "搜索抓取"),
    ("GPTBot", "训练抓取"),
    ("ClaudeBot", "训练抓取"),
    ("Bytespider", "其他机器"),
    ("MistralAI-User", "其他机器"),
    ("meta-externalagent", "其他机器"),
    ("Googlebot", "搜索引擎爬虫"),
    ("Bingbot", "搜索引擎爬虫"),
    ("Baiduspider", "搜索引擎爬虫"),
]
GENERIC_BOT_RE = re.compile(
    r"bot|spider|crawler|slurp|curl/|python-|go-http|headless|wget|http\.client|"
    r"scrapy|axios|node-fetch|aiohttp|libwww|uptime|monitor|scan|zgrab|censys|"
    r"shodan|ahrefs|semrush|mj12|dotbot|petalbot|yandex|bingpreview|facebookexternalhit|"
    r"whatsapp|telegrambot|discordbot|applebot|amazonbot|anthropic|openai|perplexity",
    re.I,
)
LINE_RE = re.compile(
    r'^(\S+) \S+ \S+ \[([^\]]+)\] "(\S+) ([^"]+) HTTP/[^"]+" (\d+) \d+ "([^"]*)" "([^"]*)"'
)
OWN_HOST_RE = re.compile(r"^https?://(?:www\.)?(?:ailgns\.dev|ailgnsotc\.(?:com|cc|net|org|xyz))(?:/|$)", re.I)

REF_HOSTS = [
    (re.compile(r"chatgpt\.com|chat\.openai\.com|openai\.com", re.I), "ChatGPT", "ai"),
    (re.compile(r"perplexity\.ai", re.I), "Perplexity", "ai"),
    (re.compile(r"claude\.ai|anthropic\.com", re.I), "Claude", "ai"),
    (re.compile(r"gemini\.google\.com|bard\.google\.com", re.I), "Gemini", "ai"),
    (re.compile(r"doubao\.com", re.I), "豆包", "ai"),
    (re.compile(r"deepseek\.com", re.I), "DeepSeek", "ai"),
    (re.compile(r"kimi\.moonshot\.cn|kimi\.ai|moonshot\.cn", re.I), "Kimi", "ai"),
    (re.compile(r"yuanbao\.tencent\.com", re.I), "腾讯元宝", "ai"),
    (re.compile(r"tongyi\.aliyun\.com|qianwen\.com|qwen\.ai", re.I), "通义千问", "ai"),
    (re.compile(r"yiyan\.baidu\.com", re.I), "文心一言", "ai"),
    (re.compile(r"copilot\.microsoft\.com", re.I), "Copilot", "ai"),
    (re.compile(r"grok\.com|x\.ai", re.I), "Grok", "ai"),
    (re.compile(r"google\.", re.I), "Google", "search"),
    (re.compile(r"bing\.com", re.I), "Bing", "search"),
    (re.compile(r"baidu\.com", re.I), "百度", "search"),
    (re.compile(r"toutiao\.com", re.I), "头条搜索", "search"),
    (re.compile(r"quark\.cn|sm\.cn", re.I), "夸克", "search"),
    (re.compile(r"sogou\.com", re.I), "搜狗", "search"),
    (re.compile(r"so\.com", re.I), "360搜索", "search"),
    (re.compile(r"duckduckgo\.com", re.I), "DuckDuckGo", "search"),
    (re.compile(r"naver\.com", re.I), "Naver", "search"),
    (re.compile(r"yahoo\.", re.I), "Yahoo", "search"),
    (re.compile(r"debox\.pro|debox\.space", re.I), "DeBox社区", "social"),
    (re.compile(r"t\.co|twitter\.com|x\.com", re.I), "X / Twitter", "social"),
    (re.compile(r"youtube\.com|youtu\.be", re.I), "YouTube", "social"),
    (re.compile(r"t\.me|telegram\.org", re.I), "Telegram", "social"),
    (re.compile(r"zhihu\.com", re.I), "知乎", "social"),
    (re.compile(r"reddit\.com", re.I), "Reddit", "social"),
    (re.compile(r"medium\.com", re.I), "Medium", "social"),
    (re.compile(r"github\.com", re.I), "GitHub", "social"),
]
UA_AI_APPS = [
    (re.compile(r"@deepseek-ai|deepseek", re.I), "DeepSeek 桌面端", "ai"),
    (re.compile(r"ChatGPT/", re.I), "ChatGPT App", "ai"),
    (re.compile(r"Doubao|AwemeLite.*Doubao", re.I), "豆包 App", "ai"),
    (re.compile(r"Perplexity/", re.I), "Perplexity App", "ai"),
    (re.compile(r"Kimi/", re.I), "Kimi App", "ai"),
]
UTM_MAP = {
    "chatgpt": ("ChatGPT", "ai"),
    "chatgpt.com": ("ChatGPT", "ai"),
    "openai": ("ChatGPT", "ai"),
    "perplexity": ("Perplexity", "ai"),
    "perplexity.ai": ("Perplexity", "ai"),
    "claude": ("Claude", "ai"),
    "doubao": ("豆包", "ai"),
    "deepseek": ("DeepSeek", "ai"),
    "gemini": ("Gemini", "ai"),
    "kimi": ("Kimi", "ai"),
    "google": ("Google", "search"),
    "bing": ("Bing", "search"),
    "baidu": ("百度", "search"),
    "debox": ("DeBox社区", "social"),
    "yt": ("YouTube", "social"),
    "youtube": ("YouTube", "social"),
    "x": ("X / Twitter", "social"),
    "twitter": ("X / Twitter", "social"),
    "tg": ("Telegram", "social"),
    "zhihu": ("知乎", "social"),
    "ig": ("Instagram", "social"),
    "tiktok": ("TikTok", "social"),
}
QUERY_KEYS = ("q", "wd", "word", "query", "text", "keyword", "p", "s", "utm_term", "kw")


def parse_ts(ts_str):
    # Example: 06/Dec/2026:09:28:15 -0800
    dt = datetime.datetime.strptime(ts_str, "%d/%b/%Y:%H:%M:%S %z")
    return int(dt.timestamp())


def bj_fmt(epoch):
    dt = datetime.datetime.fromtimestamp(epoch, tz=datetime.timezone(datetime.timedelta(hours=8)))
    return dt.strftime("%Y-%m-%d"), dt.strftime("%m-%d %H:%M:%S"), dt.strftime("%H:%M:%S")


def parse_device(ua):
    if re.search(r"@deepseek-ai", ua, re.I):
        return "DeepSeek 桌面端"
    if re.search(r"TokenPocket", ua, re.I):
        return "TP 钱包"
    if re.search(r"OKApp|OKEx", ua, re.I):
        return "OKX 钱包"
    if re.search(r"BitKeep|Bitget", ua, re.I):
        return "Bitget 钱包"
    if re.search(r"DeBox", ua, re.I):
        return "DeBox 内置浏览器"
    if re.search(r"MicroMessenger", ua, re.I):
        return "微信浏览器"
    if re.search(r"MetaMask", ua, re.I):
        return "MetaMask"
    if re.search(r"iPhone", ua, re.I):
        return "iPhone Safari" if "Safari" in ua and "CriOS" not in ua else "iPhone Chrome"
    if re.search(r"iPad", ua, re.I):
        return "iPad"
    if re.search(r"Android", ua, re.I):
        return "安卓手机 Chrome" if "Chrome" in ua else "安卓手机浏览器"
    if re.search(r"Macintosh|Mac OS", ua, re.I):
        return "Mac 电脑"
    if re.search(r"Windows", ua, re.I):
        return "Windows 电脑"
    if re.search(r"Linux", ua, re.I):
        return "Linux"
    return "未知设备"


def status_group(code_str):
    if code_str in ("403", "429"):
        return code_str
    return code_str[0] + "xx" if code_str else "5xx"


def classify_external(path, ref, ua):
    # 1. Check AI Desktop / Mobile App UA
    for rx, name, cat in UA_AI_APPS:
        if rx.search(ua):
            return name, cat, "", path.split("?")[0]

    # 2. Check query params (utm_source / from / kw / utm_term)
    parsed = urllib.parse.urlsplit(path)
    qs = urllib.parse.parse_qs(parsed.query)
    raw_src = (qs.get("from") or qs.get("utm_source") or [""])[0].strip().lower()
    raw_kw = ""
    for qk in ("utm_term", "kw", "q"):
        if qs.get(qk):
            raw_kw = qs[qk][0].strip()[:80]
            break

    if raw_src in WALLET_UTMS:
        raw_src = ""

    # 3. Check external Referer
    if ref and ref != "-" and not OWN_HOST_RE.match(ref):
        try:
            ru = urllib.parse.urlsplit(ref)
            host = (ru.hostname or "").lower()
            rqs = urllib.parse.parse_qs(ru.query)
            if not raw_kw:
                for qk in QUERY_KEYS:
                    v = (rqs.get(qk) or [""])[0].strip()
                    if v and len(v) <= 80:
                        raw_kw = v
                        break
            for rx, name, cat in REF_HOSTS:
                if rx.search(host):
                    return name, cat, raw_kw, parsed.path or "/"
        except Exception:
            pass

    # 4. Check explicit utm_source / from
    if raw_src:
        clean = re.sub(r"^www\.", "", raw_src)
        prefix = re.split(r"[._-]", clean)[0]
        if clean in UTM_MAP:
            n, c = UTM_MAP[clean]
            return n, c, raw_kw, parsed.path or "/"
        if prefix in UTM_MAP:
            n, c = UTM_MAP[prefix]
            return n, c, raw_kw, parsed.path or "/"
        return "推广:" + clean[:16], "campaign", raw_kw, parsed.path or "/"

    # 5. Direct hit on /reference/<lang>/... AEO guide HTML (not assets)
    if parsed.path.startswith("/reference/") and not parsed.path.startswith("/reference/assets/"):
        return "AEO 指南直达", "guide", raw_kw, parsed.path

    return None


def describe_action(meth, path):
    clean = path.split("?")[0]
    qs = urllib.parse.parse_qs(urllib.parse.urlsplit(path).query)
    if clean == "/api/hit":
        ev = (qs.get("e") or [""])[0]
        if ev == "an":
            return ("an", "📲", "首次把官网安装为手机桌面 App (PWA)")
        if ev == "a1":
            return ("a1", "📱", "从手机桌面 App 图标直接打开官网")
        ev_map = {
            "u_otc": ("otc", "📊", "进入 OTC 担保买卖大厅"),
            "u_airdrop": ("airdrop", "🎁", "进入 #/airdrop 免费空投活动页"),
            "u_names": ("names", "🌐", "进入 .ailgns 链上域名市场"),
            "u_stocks": ("stocks", "⚡", "进入多链聚合闪兑 / 美股闪兑"),
            "u_swap": ("swap", "⚡", "使用 0 滑点闪兑功能"),
            "u_bridge": ("bridge", "🌉", "进入 USDT 0 手续费跨链桥"),
            "u_oracle": ("oracle", "🔮", "进入每日 / 极速预言家"),
            "u_scan": ("scan", "🔍", "打开 Anubis 中文区块账本查账"),
            "u_lend": ("lend", "🏦", "进入抵押借贷页"),
            "u_turbine": ("turbine", "⚙️", "打开涡轮助手一键复投"),
            "u_farm": ("farm", "🌾", "进入开心农场"),
            "u_videos": ("videos", "🎬", "观看操作视频教程"),
        }
        if ev in ev_map:
            return ev_map[ev]
        return None
    if clean.startswith("/reference/") and not clean.startswith("/reference/assets/"):
        return ("ref:" + clean, "📖", "阅读 AEO 专题指南：" + clean)
    if clean.startswith("/airdrop-posters/"):
        return ("airdrop_posters", "🎁", "查看空投活动与推广海报")
    if clean == "/api/chat":
        return ("chat", "💬", "主动向站内 AI 客服发消息提问")
    if clean == "/api/agg":
        return ("agg", "⚡", "发起多链聚合闪兑实时比价")
    if clean == "/api/book":
        return ("book", "📊", "查看 OTC 盘口挂单深度")
    if clean == "/api/fast":
        return ("fast", "🔮", "查看 10 分钟极速预言家开奖")
    if clean == "/api/bal":
        return ("bal", "🔗", "查询链上钱包余额")
    if clean == "/api/who":
        return ("who", "🏷️", "核对链上地址与 .ailgns 域名身份")
    if clean == "/api/domains":
        return ("domains", "🛰️", "检测官方节点与备用域名速度")
    if clean.startswith("/play/") and clean.endswith("/"):
        return ("play:" + clean, "🎮", "进入 AI 小游戏厅：" + clean)
    return None


def load_geo_cache():
    try:
        with open(GEO_CACHE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def save_geo_cache(cache):
    os.makedirs(STATE_DIR, exist_ok=True)
    tmp = GEO_CACHE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False)
    os.replace(tmp, GEO_CACHE)


VPN_ISP_RE = re.compile(
    r"ikuuu|clash|v2ray|shadowsocks|dmit|bandwagon|racknerd|cloudcone|digitalocean|vultr|"
    r"linode|hetzner|ovh|amazon|aws|google\s*cloud|microsoft|alibaba|tencent|zenlayer|"
    r"choopa|akamai|cloudflare|fastly|datacamp|m247|packethub|tzulo|leaseweb|cogent|contabo|oracle\s*cloud",
    re.I,
)


def enrich_geo(ips, cache):
    missing = [ip for ip in ips if ip and ip not in cache and ":" not in ip]
    # Batch 80 IPs per call via ip-api.com (free, Chinese names, hosting/proxy flags!)
    for i in range(0, min(len(missing), 240), 80):
        batch = missing[i : i + 80]
        try:
            req = urllib.request.Request(
                "http://ip-api.com/batch?lang=zh-CN&fields=query,status,country,countryCode,regionName,city,isp,org,as,hosting,proxy",
                data=json.dumps(batch).encode("utf-8"),
                headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=12) as resp:
                rows = json.loads(resp.read().decode("utf-8"))
            for r in rows:
                if r.get("status") == "success" and r.get("query"):
                    isp_s = (r.get("isp") or r.get("org") or "")[:48]
                    as_s = (r.get("as") or "")[:48]
                    is_dc = 1 if (r.get("hosting") or r.get("proxy") or VPN_ISP_RE.search(isp_s + " " + as_s)) else 0
                    cache[r["query"]] = {
                        "cn": r.get("country") or "",
                        "cc": r.get("countryCode") or "",
                        "rg": r.get("regionName") or "",
                        "ct": r.get("city") or "",
                        "isp": isp_s,
                        "as": as_s,
                        "dc": is_dc,
                    }
        except Exception:
            pass
    # Also retroactively apply VPN_ISP_RE to existing cached entries
    for v in cache.values():
        if not v.get("dc") and VPN_ISP_RE.search((v.get("isp") or "") + " " + (v.get("as") or "")):
            v["dc"] = 1
    if missing:
        save_geo_cache(cache)


def iter_log_lines():
    for path in LOG_GLOBS:
        if not os.path.isfile(path):
            continue
        opener = gzip.open if path.endswith(".gz") else open
        try:
            with opener(path, "rt", errors="ignore") as f:
                for line in f:
                    yield line
        except Exception:
            continue


def collect():
    now_ep = int(time.time())
    cutoff = now_ep - 72 * 3600

    bot_counts = Counter()
    live_ai_fetches = []  # [(epoch, bot_name, ip, path)]
    ext_seed_ips = {}     # ip -> list of (epoch, src, cat, kw, entry_path, raw_path, ref, ua)
    v1_candidates = {}    # ip -> (epoch, raw_path, ua) for real browser overseas residential check

    # Pass 1: Scan logs for bots & external human entry seeds
    for line in iter_log_lines():
        m = LINE_RE.match(line)
        if not m:
            continue
        ip, ts_s, meth, raw_path, code, ref, ua = m.groups()
        if ip in ("127.0.0.1", "::1") or not ua:
            continue
        try:
            ep = parse_ts(ts_s)
        except Exception:
            continue
        if ep < cutoff:
            continue

        # Check AI / Search Bots
        matched_bot = None
        for bname, bcat in AI_BOTS:
            if bname.lower() in ua.lower():
                matched_bot = (bname, bcat)
                break
        if matched_bot:
            bname, bcat = matched_bot
            clean_p = raw_path.split("?")[0] or "/"
            bj_d, bj_full, _ = bj_fmt(ep)
            bot_counts[(bj_d, clean_p[:120], bname, bcat, "实时 · " + status_group(code))] += 1
            if bcat == "用户触发取页":
                live_ai_fetches.append((ep, bname, ip, clean_p[:120], bj_full))
            continue

        if GENERIC_BOT_RE.search(ua) or len(ua) < 20:
            continue
        if code not in ("200", "204", "301", "302", "304"):
            continue

        ext = classify_external(raw_path, ref, ua)
        if ext:
            src, cat, kw, entry_p = ext
            # Filter out obvious fake baidu random-word referrer spam hitting bare /
            if src == "百度" and kw and re.fullmatch(r"[a-z0-9]{6,12}", kw):
                continue
            ext_seed_ips.setdefault(ip, []).append((ep, src, cat, kw, entry_p, raw_path[:140], ref[:160], ua))
        elif raw_path.startswith("/api/hit?e=v1") and not re.search(r"TokenPocket|OKApp|OKEx|BitKeep|Bitget|DeBox|MicroMessenger", ua, re.I):
            # Capture non-wallet standard browser first-visits (to detect real overseas IN/TW/KR/SG users whose AI app stripped Referer)
            if ip not in v1_candidates:
                v1_candidates[ip] = (ep, "/", ua)

    # Enrich GeoIP for candidate non-wallet browser IPs to spot real residential overseas users (IN/TW/KR/SG/JP/US...)
    cache = load_geo_cache()
    cand_ips = [ip for ip in v1_candidates if ip not in ext_seed_ips][:160]
    enrich_geo(list(ext_seed_ips.keys()) + cand_ips, cache)
    for ip in cand_ips:
        g = cache.get(ip)
        if not g:
            continue
        # Only real non-CN, non-hosting/non-proxy residential/mobile ISP visitors!
        if g.get("cc") and g["cc"] != "CN" and not g.get("dc"):
            ep, entry_p, ua = v1_candidates[ip]
            ext_seed_ips.setdefault(ip, []).append((ep, "海外真机直达", "overseas", "", entry_p, entry_p, "", ua))

    # Pass 2: For every external IP, collect FULL chronological activity timeline
    ip_events = defaultdict(list)
    ip_has_asset = set()
    if ext_seed_ips:
        target_ips = set(ext_seed_ips.keys())
        for line in iter_log_lines():
            m = LINE_RE.match(line)
            if not m:
                continue
            ip, ts_s, meth, raw_path, code, ref, ua = m.groups()
            if ip not in target_ips:
                continue
            try:
                ep = parse_ts(ts_s)
            except Exception:
                continue
            if ep < cutoff:
                continue
            if any(k in raw_path for k in ("/dist/", "/api/", "/icons/", "/reference/assets/", "/airdrop-posters/")):
                ip_has_asset.add(ip)
            act = describe_action(meth, raw_path)
            ip_events[ip].append((ep, act, raw_path[:120]))

    # Build deduplicated sessions per external IP (split by 30-min idle gap)
    stories = []
    for ip, seeds in ext_seed_ips.items():
        seeds.sort(key=lambda x: x[0])
        evs = sorted(ip_events.get(ip, []), key=lambda x: x[0])
        sessions = []
        for sd in seeds:
            if not sessions or sd[0] - sessions[-1]["lastSeed"] > 1800:
                sessions.append({"seed": sd, "lastSeed": sd[0]})
            else:
                sessions[-1]["lastSeed"] = sd[0]

        for idx, sess in enumerate(sessions):
            ep0, src, cat, kw, entry_p, raw_p, ref, ua = sess["seed"]
            next_start = sessions[idx + 1]["seed"][0] if idx + 1 < len(sessions) else ep0 + 3600
            win_end = min(next_start - 1, ep0 + 3600)
            s_evs = [e for e in evs if ep0 - 2 <= e[0] <= win_end]
            last_ep = s_evs[-1][0] if s_evs else ep0
            dwell = max(0, min(3600, last_ep - ep0))
            req_cnt = len(s_evs)

            # Skip bare single-hit non-AI/non-guide drive-by scrapers that loaded 0 assets
            if cat == "search" and req_cnt <= 1 and ip not in ip_has_asset:
                continue

            bj_d, bj_full, bj_hms = bj_fmt(ep0)
            timeline = []

            # Correlate AI real-time lookup in the preceding 5 minutes!
            ai_match = None
            if cat == "ai" or src in ("ChatGPT", "Perplexity", "Claude"):
                for f_ep, f_bot, f_ip, f_path, _ in reversed(live_ai_fetches):
                    if ep0 - 300 <= f_ep <= ep0 + 5:
                        ai_match = (f_ep, f_bot, f_ip, f_path)
                        break
            if ai_match:
                f_ep, f_bot, f_ip, f_path = ai_match
                _, _, f_hms = bj_fmt(f_ep)
                gap = max(0, ep0 - f_ep)
                timeline.append({
                    "t": f_hms, "ic": "🤖",
                    "txt": f"提前 {gap} 秒 · {f_bot} ({f_ip}) 替用户实时抓取了 {f_path}",
                })

            land_desc = f"从 {src} 点进 {raw_p}" if raw_p != entry_p else f"从 {src} 进入 {entry_p}"
            if kw:
                land_desc += f"（识别词：{kw}）"
            timeline.append({"t": bj_hms, "ic": "🚀", "txt": land_desc})

            seen_keys = set()
            pwa = 0
            asked_chat = 0
            modules = set()
            for e_ep, act, _ in s_evs:
                if not act:
                    continue
                akey, aic, atxt = act
                if akey in seen_keys:
                    continue
                seen_keys.add(akey)
                if akey in ("an", "a1"):
                    pwa = 1
                if akey == "chat":
                    asked_chat = 1
                modules.add(akey)
                _, _, e_hms = bj_fmt(e_ep)
                delta = e_ep - ep0
                prefix = f"+{delta}秒 · " if 0 < delta < 600 else ""
                timeline.append({"t": e_hms, "ic": aic, "txt": prefix + atxt})
                if len(timeline) >= 12:
                    break

            sid = hashlib.md5(f"{ip}:{ep0}".encode()).hexdigest()[:12]
            stories.append({
                "sid": sid,
                "t": ep0 * 1000,
                "day": bj_d,
                "bj": bj_full,
                "ip": ip,
                "src": src,
                "cat": cat,
                "kw": kw,
                "entry": entry_p,
                "raw": raw_p,
                "dev": parse_device(ua),
                "dwell": dwell,
                "reqs": req_cnt,
                "pwa": pwa,
                "chat": asked_chat,
                "aiLinked": 1 if ai_match else 0,
                "mods": len(modules),
                "timeline": timeline,
            })

    # GeoIP already enriched above; fill any remaining
    enrich_geo(list({s["ip"] for s in stories}), cache)

    for s in stories:
        g = cache.get(s["ip"], {})
        s["cn"] = g.get("cn", "")
        s["cc"] = g.get("cc", "")
        s["rg"] = g.get("rg", "")
        s["ct"] = g.get("ct", "")
        s["isp"] = g.get("isp", "")
        s["as"] = g.get("as", "")
        s["dc"] = g.get("dc", 0)
        if s["dc"]:
            s["grade"] = "dc"
        elif s["pwa"] or s["chat"] or (s["dwell"] >= 90 and s["mods"] >= 3):
            s["grade"] = "star"
        elif s["dwell"] >= 30 or s["mods"] >= 2:
            s["grade"] = "deep"
        else:
            s["grade"] = "quick"

    stories.sort(key=lambda x: x["t"], reverse=True)
    stories = stories[:180]

    live_fetches_out = [
        {"t": ep * 1000, "bj": bjf, "bot": bn, "ip": bip, "path": bp}
        for ep, bn, bip, bp, bjf in sorted(live_ai_fetches, key=lambda x: x[0], reverse=True)[:50]
    ]
    bot_rows_out = [
        [d, p, bn, bc, st, n]
        for (d, p, bn, bc, st), n in sorted(bot_counts.items(), key=lambda x: (-x[1], x[0][0]))[:500]
    ]

    now_bj = datetime.datetime.fromtimestamp(now_ep, tz=datetime.timezone(datetime.timedelta(hours=8))).strftime("%Y-%m-%d %H:%M:%S")
    return {
        "version": 1,
        "updated": now_bj,
        "host": "191.222.216.149",
        "stories": stories,
        "liveAiFetches": live_fetches_out,
        "botRows": bot_rows_out,
    }


def sign_and_upload(data):
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    p = subprocess.run(
        ["openssl", "dgst", "-sha256", "-sign", KEY_PATH],
        input=raw,
        capture_output=True,
        check=True,
    )
    sig = base64.b64encode(p.stdout).decode("ascii")
    req = urllib.request.Request(
        ENDPOINT,
        data=raw,
        headers={
            "Content-Type": "application/json",
            "x-ext-signature": sig,
            "User-Agent": "AiLGNS-HK-ExtCollector/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        return resp.status, resp.read().decode("utf-8", errors="ignore")


def main():
    dry = "--dry-run" in sys.argv
    data = collect()
    if dry:
        print(f"updated={data['updated']} stories={len(data['stories'])} liveAiFetches={len(data['liveAiFetches'])} botRows={len(data['botRows'])}")
        for s in data["stories"][:10]:
            print(" ", s["bj"], s["ip"], f"{s['cn']}/{s['rg']}/{s['ct']}", s["isp"], f"dc={s['dc']}", s["src"], s["grade"], f"{s['dwell']}s", len(s["timeline"]), "steps")
        for f in data["liveAiFetches"][:6]:
            print("  LIVE-AI:", f["bj"], f["bot"], f["ip"], f["path"])
        return
    status, body = sign_and_upload(data)
    print(f"upload ok: HTTP {status} {body[:200]}")


if __name__ == "__main__":
    main()
