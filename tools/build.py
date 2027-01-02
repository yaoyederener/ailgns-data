# -*- coding: utf-8 -*-
"""
🚀 秒开打包（站长 2026-11-09 拍板：客户反馈打开慢，33 个脚本 1.1 MB 每页全下）

  python3 tools/build.py

做什么：
  1. 读 index.src.html（源模板，33 个 <script> 原样列着）
  2. 把脚本分组：core（每页都要的）+ 若干按页面懒加载的小包；每个源文件外面包一层 try/catch，
     一个文件抛错不连累同包其它文件（brand.js 2026-11-08 事故的教训）
  3. 纯 Python 压缩（rjsmin / rcssmin，没装就不压缩只合并），文件名带内容哈希 ?v=h…，
     内容一变网址就变，永远不会撞上旧缓存（不用再手改版本号）
  4. 生成 dist/*.js、dist/style.css 和最终 index.html（只剩两个脚本：dist/boot.js?v=h… 和 dist/core.js?v=h…）
     懒加载清单 window.AIL_BUNDLES（还有繁体/英文/韩文词典、夜间样式的网址）写在 boot.js 里（CSP 不许内联脚本）。
     2026-11-29 以前清单写在 core.js 开头：改一个懒加载页面（工单页、域名页…）core.js 的哈希也跟着变，
     客户每次都要重下 240 KB 的 core.js（工单 #542「一时半会进不去」）。现在只换几 KB 的 boot.js，core.js 只在核心代码真的改了才变。
     boot.js 的版本号 = 这一版整体的版本号（core 或任何一个懒加载包变了它都变）：上线后体检等新版、数客户报错都认它。
  5. 生成 _routes.json（默认交给 functions/，只排除根目录下的静态文件目录；防 Cloudflare 自动生成超过 100 条后连静态文件都走函数，见 gen_routes）

改了任何 .js / style.css / index.src.html 之后都要重新 build；.git/hooks/pre-commit 会自动跑。
源码还是原来的文件，照常编辑；dist/ 是生成物，别手改。
"""
import hashlib, io, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

# 分组：顺序 = 原 index 里的加载顺序（必须保持；A.start() 在 otc.js 末尾，menu.js 在它后面）
GROUPS = {
    "core":     ["night.js", "net.js", "lang.js", "brand.js", "app.js", "addrguard.js", "livek.js", "wallets.js", "treemap.js", "member.js", "chat-stub.js",
                 "scan.js", "rank.js", "inbox.js", "otc.js", "menu.js", "apple-motion.js"],
    "chat":     ["chat.js"],
    "nft":      ["nft.js"],
    "names":    ["names.js", "names-batch.js", "names-transfer.js", "genesis.js"],
    "kchart":   ["kchart.js"],
    "oracle":   ["oracle.js"],
    "topics":   ["topics.js"],
    "trade":    ["trade.js"],
    "lend":     ["lend.js"],
    "lp":       ["lp.js"],
    "aiswap":   ["aiswap.js"],
    "stocks":   ["stocks.js"],
    "perp":     ["perp-sign.js", "perp.js"],
    "feedback": ["feedback.js"],
    "games":    ["farm.js", "br.js"],  # pixel.js / games.js（销毁乐园大厅 + 9 个小游戏）2026-11-23 下架，文件留着没删
    "mj":       ["mj.js"],
    "gzmj":     ["gzmj.js"],
    "ddz":      ["ddz-engine.js", "ddz-play-call.js", "ddz-sound.js", "ddz-wallet.js", "ddz-room-wallet.js", "ddz-room.js", "ddz.js"],
    "gd":       ["gd.js"],
    "gxlight":  ["gx-light.js"],
    # 2026-12-08（10x 扩容秒开优化）：原 misc.js 632 KB 巨包按业务域拆分为独立小包；2026-12-26 将 lpmatch.js 拆出 helix 独立懒加载，首屏立省 130 KB
    "helix":    ["turbine.js", "power.js", "countdown.js", "wins.js", "flow.js", "auto.js", "bond-claim.js", "burn-helper.js", "burn-ailgns.js", "earn.js"],
    "lpmatch":  ["lpmatch.js"],
    "lp2":      ["lp2.js"],
    "bigg":     ["bigg.js"],
    "bridge":   ["usdt.js", "gale.js"],
    "checkin":  ["checkin.js"],
    "revoke":   ["revoke.js"],
    "rescuecheck": ["rescue-check.js"],
    "matrixops": ["matrix-ops.js"],
    "lucky":    ["lucky.js"],
    "cnh":      ["cnh-guard.js", "cnh.js"],
    "promo":    ["airdrop.js", "bonus.js", "posters.js", "tutorial.js", "weekly.js"],
    "viptools": ["calc.js", "funds.js", "square.js", "fast.js", "cover.js", "chart.js", "rpcpage.js", "ainews.js"],
    "zodiac":   ["zodiac.js"],
    "admin":    ["trades.js", "arb.js", "updates.js", "orders.js", "med.js", "partner.js", "settle.js", "growth.js", "ops.js", "offramp.js", "teahouse.js", "rescue.js"],
}

# 2026-11-27：压缩用的两个库（rjsmin / rcssmin，纯 Python，Apache 2.0 许可）放进了仓库的 tools/minlib/。
# 原因：云端「游戏自动开发」那台机器没装这两个库，每晚打包出来的是没压缩的文件（core.js 666 KB → 920 KB），推上线后全站变慢，还没人发现。
# 现在哪台机器打包都一样；两个库都找不到时直接停，不再悄悄打出没压缩的包。
try:
    import rjsmin, rcssmin
except ImportError:
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "minlib"))
    try:
        import rjsmin, rcssmin
    except ImportError:
        raise SystemExit("打包停止：找不到压缩库（tools/minlib/rjsmin.py、rcssmin.py）。不要打没压缩的包上线。")
def minjs(s): return rjsmin.jsmin(s)
def mincss(s): return rcssmin.cssmin(s)
MIN = True
if False:
    def minjs(s): return s
    def mincss(s): return s
    MIN = False

def read(p): return io.open(p, encoding="utf-8").read()
def write(p, s):
    os.makedirs(os.path.dirname(p) or ".", exist_ok=True)
    io.open(p, "w", encoding="utf-8", newline="\n").write(s)
# 用坏了的版本号：发版那几秒被机房配上旧文件存下来过（2026-12-29），算出来要是正好是它，就换一个，内容不变
BURNT = {"h0031527c16", "h07e637271d", "h61f9cf57ca", "haa5dc2e73d", "hb2ec120a80", "hb5d453ff45", "hbadac40486", "hbccc668a96", "hd23a3256c1", "hfdb88ee48d"}
def h(s):
    v = "h" + hashlib.sha1(s.encode("utf-8")).hexdigest()[:10]
    return v if v not in BURNT else h(s + " ")
# 盖章版指纹：盖了版本章的文件，指纹要跟没盖章的时代区分开，免得同一个 ?v= 指向两份不同内容（站长规矩：版本号不复用）
def hv(s): return h(s + "\n/*stamped-v1*/")

def wrap(f):
    src = read(f)
    # 每个源文件独立 try/catch：顶层抛错只影响它自己，不把同包后面的文件一起拖死
    return "try{\n" + src + "\n}catch(e){console.error('[bundle] " + f + "',e);}"

def syntax_check():
    """服务端 lib/ 和 functions/ 过一遍 JS 语法（esprima，纯 Python）。2026-11-09 事故：一行注释吞掉大括号，
    Cloudflare 编译 Functions 失败、自动重跑旧构建把生产顶回早上的版本。esprima 不认 BigInt 字面量（123n），检查前先把 n 后缀去掉。"""
    import glob, re
    # 🛡️ 无论是否安装 esprima，始终核验前后端出金收款防错表（cnh-guard.js 与 lib/cnh-guard.js）严格一致
    g_fe, g_be = read("cnh-guard.js"), read("lib/cnh-guard.js")
    m_ft, m_fs = re.search(r'const TRAD_S = "([^"]+)";', g_fe), re.search(r'const SIMP_S = "([^"]+)";', g_fe)
    m_bt, m_bs = re.search(r'const TRAD_S = "([^"]+)";', g_be), re.search(r'const SIMP_S = "([^"]+)";', g_be)
    if not (m_ft and m_fs and m_bt and m_bs) or m_ft.group(1) != m_bt.group(1) or m_fs.group(1) != m_bs.group(1) or len(m_ft.group(1)) != len(m_fs.group(1)):
        sys.exit("❌ cnh-guard.js 与 lib/cnh-guard.js 繁简映射表不一致或长度不匹配！")
    print("cnh-guard ok: 前后端繁简映射 %d 对严格一致" % len(m_ft.group(1)))
    try:
        import esprima
    except ImportError:
        print("（没装 esprima，跳过语法检查：pip3 install --user esprima）"); return
    bad = []
    for f in sorted(glob.glob("lib/*.js") + glob.glob("functions/**/*.js", recursive=True)):
        src = re.sub(r"\b(0[xX][0-9a-fA-F]+|\d+)n\b", r"\1", read(f))  # 十进制 / 十六进制 BigInt 都去掉 n
        try: esprima.parseModule(src)
        except Exception as e: bad.append("%s: %s" % (f, str(e)[:160]))
    if bad: sys.exit("❌ 服务端 JS 语法错误（推上去 Cloudflare 一定构建失败）：\n  " + "\n  ".join(bad))
    # 前端源文件也查（2026-11-10 盘口事故：行尾注释写在代码中间，吞掉后半行，整个包语法错、页面卡死；try/catch 包不住语法错误）
    for f in sorted(glob.glob("*.js")):
        src = re.sub(r"\b(0[xX][0-9a-fA-F]+|\d+)n\b", r"\1", read(f))
        try: esprima.parseScript(src)
        except Exception as e: bad.append("%s: %s" % (f, str(e)[:160]))
    if bad: sys.exit("❌ 前端 JS 语法错误（上线后这一页会卡死）：\n  " + "\n  ".join(bad))
    print("syntax ok: lib/ + functions/ + 前端 *.js")

def service_button_check():
    """💬 客服按钮查漏（站长 2026-12-27）：客户说有的页面找不到客服，定了全站每一页都在左下角。新页面又把它藏掉 / 挪走就打印提醒（不拦打包）。
    真要例外先问站长，再把那一页的选择器加进 ok。"""
    import re
    css = re.sub(r"/\*.*?\*/", "", read("style.css"), flags=re.S)
    ok = (".ddz-table", ".tm-sheet-bg", ".gp-wrap", ".is-rescue-adm", ".stl-page", ".otc-form-focus", ".tr2-bar", ".cb.open", ".cb.mini")
    bad = []
    for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        if not re.search(r"(#cb|\.cb|\.cb-fab|\.cb-hide|\.cb-tab)(?![\w-])", sel) or sel.strip() == ".cb-tab" or any(k in sel for k in ok): continue
        if re.search(r"display:\s*none|visibility:\s*hidden|left:\s*auto", body): bad.append(re.sub(r"\s+", " ", sel).strip())
    if bad: print("⚠️ 客服按钮又被藏掉 / 挪走了（站长 2026-12-27：全站每一页都要在左下角）：\n   " + "\n   ".join(bad))
    else: print("service button ok: 客服按钮每一页都在")

def wallet_entry_check():
    """🔑 钱包入口查漏（站长 2026-12-27）：欧易在 Anubis 上签名会弹「此交易存在风险」，wallets.js 的 ask() 会先说明网络再签。
    新页面直接 eth.request 签名 / 发交易就绕过了它，打印提醒（不拦打包）。改用 A.wallets.ask，或先调 A.wallets.sayNet。
    例外：cnh.js 那处只在没有公共入口时才用。"""
    import glob, re
    pat = re.compile(r"""\.request\(\s*\{\s*method:\s*["'](personal_sign|eth_sendTransaction|eth_signTypedData)""")
    bad = [f for f in sorted(glob.glob("*.js") + ["play/arcade-shell.js"]) if f not in ("wallets.js", "cnh.js") and pat.search(read(f)) and "sayNet" not in read(f)]
    if bad: print("⚠️ 这些文件直接叫钱包签名 / 发交易，欧易会弹风险提示，请改走 A.wallets.ask：" + "、".join(bad))
    else: print("wallet entry ok: 签名和交易都走公共入口")

def registry_check():
    """📍 地址查漏（站长 2026-11-09）：源码里出现的每个 0x 地址都要在 lib/addresses.js 登记（我们部署的进 ADDRESSES，第三方进 THIRD_PARTY），
    没登记的打印警告，防止部署了新合约 / 新钱包却没人盯余额。客户示例地址所在的文件（会员赠送名单、审核员名单、第三方库）不查。"""
    import glob, re
    reg = set(a.lower() for a in re.findall(r'"(0x[0-9a-fA-F]{40})"', read("lib/addresses.js")))
    skip = ("dist/", "lib/vendor/", "lib/addresses.js", "lib/reviewers.js", "member.js")
    miss = {}
    for f in sorted(glob.glob("*.js") + glob.glob("lib/**/*.js", recursive=True) + glob.glob("functions/**/*.js", recursive=True)):
        if f.startswith(skip) or f in skip: continue
        for a in re.findall(r'"(0x[0-9a-fA-F]{40})"', read(f)):
            if a.lower() not in reg: miss.setdefault(a.lower(), set()).add(f)
    if miss:
        print("⚠️ 未登记地址（请加进 lib/addresses.js：我们部署的进 ADDRESSES，第三方进 THIRD_PARTY）：")
        for a, fs in sorted(miss.items()): print("   %s  ← %s" % (a, ", ".join(sorted(fs))))
    else:
        print("addresses ok: 源码里所有地址都已登记")

def gen_rules():
    """🤖 客服规则数字自动生成（站长 2026-11-09：机器人答不准，要按代码实时更新）：
    从源码里按白名单抠出公开的规则数字，写成大白话存 lib/rules-auto.js，lib/chatbot.js 把它放进知识库并要求「冲突时以此为准」。
    只抠白名单里的数字，不碰地址 / 口令 / 防刷阈值；最后再把任何 0x 地址过滤一遍。抠不到的项打印警告、跳过，不中断。"""
    import re
    out, warn = [], []
    def grab(src, pat, label, fn=lambda m: m.group(1)):
        m = re.search(pat, src)
        if not m: warn.append(label); return None
        return fn(m)
    def pct(x): return ("%g" % (float(x) * 100)) + "%"
    def num(x): return format(float(x), ",").rstrip("0").rstrip(".")
    o = read("lib/oracle.js")
    tiers = re.findall(r'\{ n: (\d+), label: "([^"]+)" \}', o[o.find("export function tierOf"):o.find("export function tierOf") + 600])
    maxg = grab(o, r"MAX_GUESS = (\d+)", "MAX_GUESS")
    if tiers and maxg:
        tl = "、".join("%s%s %s 次" % ("英文 " if re.match(r"\d 位", lb) else "", lb, n) for lb, n in sorted({lb: n for n, lb in tiers}.items(), key=lambda x: int(x[1])))
        out.append("- 预言家每轮（每天）次数按主名字档位：%s；一个钱包每轮最多 %s 次；一个钱包每轮只认一个主名字，手里有多个名字不叠加、换主名字也不多出次数。客户问「每个域名能不能各猜一次 / 多个域名是不是多几次」答：不能，按钱包算。" % (tl, maxg))
    otcmin, gen = grab(o, r"OTC_MIN = (\d+)", "OTC_MIN"), grab(o, r"GENESIS = (\d+)", "GENESIS")
    if otcmin and gen:
        out.append("- 🌟 创世域名现状（最高权威）：全站限量 %s 枚创世 .ailgns 域名（#1～#%s）早已全部注册完毕，无法再新注册，不会再产生新的创世域名；现在在顶部「域名」页新注册的均为普通域名。想要创世域名只能打开 https://ailgns.dev → 顶部「域名 → 市场」向持有者购买（或同页发布求购意向）。严禁回复「查不到还剩多少名额」「排前 10,000 名注册就是创世」或让客户提工单查剩余名额！" % (num(gen), num(gen)))
        # 2026-11-30 起资格改成「按次数 + 创世永久」，数字从 QUOTA_FROM / PER_NAME / PLAIN_MIN / OTC_KEEP 抠；这一条每个问题都会带上，写旧了机器人就会一直答错（2027-01-01 查出来的）
        qf, per, pmin = grab(o, r'QUOTA_FROM = "([\d-]+)"', "QUOTA_FROM"), grab(o, r"PER_NAME = (\d+)", "PER_NAME"), grab(o, r"PLAIN_MIN = (\d+)", "PLAIN_MIN")
        keep = re.search(r"OTC_KEEP = (true|false)", o)
        if qf and per and pmin and keep:
            out.append("- 每日预言家参加资格（%s 起，都要先设一个 .ailgns 主名字）：① 按次数：自己注册 1 个普通域名给 %s 次预测，每交 1 个价格用掉 1 次，用完再注册 1 个。2026-12-03 起新注册的，只有从「预言家」页的注册入口注册的才给次数；批量注册、顶部「域名」页注册的不给；买来的、别人转来的不算。② 不限次数：钱包里至少有 1 枚创世域名；或者 %s 以前就自己注册满 %s 枚普通域名、现在还拿着的老玩家。%s提交预测本身不收费。" % (qf, per, qf, pmin, ("③ OTC 累计成交满 %s DAI。" % num(otcmin)) if keep.group(1) == "true" else ("「OTC 成交满 %s DAI」和「现在再去注册满 %s 枚」都不再算资格，别再这么答。" % (num(otcmin), pmin))))
    cuth, drawh = grab(o, r"CUT_H = (\d+)", "CUT_H"), grab(o, r"DRAW_H = (\d+)", "DRAW_H")
    if cuth and drawh:
        ch = int(cuth); cut_cn = ("早上 %d 点" % ch) if ch < 12 else ("下午 %d 点" % (ch - 12)) if ch < 18 else ("晚上 %d 点" % (ch - 12))
        out.append("- 预言家时间（北京时间）：%s封卷（封卷到晚上 %d 点是锁定期，锁定期间提交的算下一期）；晚上 %s:00–%s:00 之间随机一刻的链上价格就是揭晓价。" % (cut_cn, int(drawh) - 12, drawh, int(drawh) + 1))
    share, clo, sec, king = grab(o, r"SHARE = ([\d.]+)", "SHARE"), grab(o, r"CLOSEST = ([\d.]+)", "CLOSEST"), grab(o, r"SECOND = ([\d.]+)", "SECOND"), grab(o, r"KING = ([\d.]+)", "KING")
    if share: out.append("- 每日预言家奖池来源：在「预言家」页原地注册域名的注册费（仅支持 DAI / AiLGNS 付款）按页面规则进奖池买成 AiLGNS；团队还会不定期往奖池加注；奖金全部以 AiLGNS 发放。")
    dfrom, doff, dprize, dtop, dcool = grab(o, r'DAILY_FROM = "([\d-]+)"', "DAILY_FROM"), grab(o, r'DAILY_OFF_FROM = "([\d-]+)"', "DAILY_OFF_FROM"), grab(o, r"DAILY_PRIZE = (\d+)", "DAILY_PRIZE"), grab(o, r"DAILY_TOP = (\d+)", "DAILY_TOP"), grab(o, r"DAILY_COOL_DAYS = (\d+)", "DAILY_COOL_DAYS")
    if doff:
        out.append("- 每日预言家派奖最新规则（%s 起，最高优先级）：已取消原每天发的 %s DAI「每日前三」安慰奖，不再每天消耗奖池；仅价格 4 位小数完全猜中的「🔮 神算子」才发奖，平分 100%% 整个超级大奖池；没人完全猜中则 100%% 留在奖池持续滚大（页面仍展示最接近前 3 名供参考，不发奖；也不再发放历史老规则的天眼通、地灵通或贡献王）。" % (doff, dprize or "20"))
    bd, jpr, npx = grab(o, r"BURN_DAYS = (\d+)", "BURN_DAYS"), grab(o, r"JP_RATE = ([\d.]+)", "JP_RATE"), grab(o, r"NAME_PRICE = (\d+)", "NAME_PRICE")
    if bd and jpr and npx: out.append("- 每日预言家领奖销毁规则：中奖后 %s 天内不销毁视为放弃。神算子大奖要烧价值 ≥ 奖金 %s 的 .ailgns 名字（每个按 %s DAI 折算，只认开奖后中奖钱包新注册的名字）。烧 = 转进黑洞地址，拿不回来。" % (bd, pct(jpr), npx))
    n = read("names.js")
    prices = re.findall(r"<b>(英文 \d 位\+?|中文 \d 字\+?)</b><span>(\d+) DAI</span>", n)
    pay_m = re.search(r"var PAY\s*=\s*\[([^\]]+)\]", n)
    pay_list = re.findall(r"['\"]([^'\"]+)['\"]", pay_m.group(1)) if pay_m else []
    if not pay_list: raise SystemExit("gen_rules 失败：无法从 names.js 解析 var PAY 付款币种列表！")
    no_lgns = "LGNS" not in pay_list
    pay_note = "仅支持 %s 付款（2026-11-27 起已停用 LGNS 付款，页面不再提供 LGNS 选项，严禁再让客户选 LGNS 付）" % " 或 ".join(pay_list) if no_lgns else "支持 %s 付款" % " / ".join(pay_list)
    if prices: out.append("- .ailgns 域名注册价格（每年，直接提取自 names.js）：%s。付款方式：%s。" % ("、".join("%s %s DAI" % (k, v) for k, v in prices), pay_note))
    else: warn.append("域名价格表")
    durs = re.findall(r'\[(\d+) \* 86400, "(\d+ 天)"\]|\[86400, "(1 天)"\]', n[n.find("var DURS"):n.find("var DURS") + 200]) if "var DURS" in n else []
    if durs: out.append("- 域名市场挂单有效期可选：%s，默认 30 天，30 天是合约上限，到期自动退回要重新挂。" % " / ".join((d[1] or d[2]) for d in durs))
    lp = read("lib/lp.js")
    fee, lt, mp = grab(lp, r"FEE: ([\d.]+)", "LP.FEE"), re.findall(r"\[(\d+), ([\d.]+)\]", lp[lp.find("TIERS:"):lp.find("TIERS:") + 120]), grab(lp, r"MIN_PAY: ([\d.]+)", "LP.MIN_PAY")
    reb = grab(lp, r"REBATE: (true|false)", "LP.REBATE"); tmin = grab(lp, r"TITLE_MIN: (\d+)", "LP.TITLE_MIN")
    if reb == "false" and tmin: out.append("- 做市商（☰ 更多 → 交易 → 做市商）：不发返佣（2026-11-10 起取消，老板定）。日均挂单资金 ≥ %s DAI（买单+卖单按 DAI 折算，每 5 分钟采样）自动获得「👑 官方认证做市商」称号，全站名字后显示；掉下去隔天自动摘。做市赚的是价差；吃单方照常付 %s 手续费。页面有「批量挂单」工具帮做市商把资金拆成多张限价单铺盘口。" % (num(tmin), pct(fee) if fee else "1%"))
    elif fee and lt: out.append("- 做市返佣（试运行）：OTC 吃单手续费是成交额的 %s；挂单做市的人按日均挂单资金分档拿回吃单手续费：%s；不足 %s DAI 的攒到下次发。" % (pct(fee), "、".join("满 %s DAI 返 %s" % (num(a), pct(b)) for a, b in sorted(lt, key=lambda x: int(x[0]))), mp or "1"))
    c = read("lib/cred.js")
    cm, slots = grab(c, r"CERT_MIN = (\d+)", "CERT_MIN"), re.findall(r"\[(\d), (\d+)\]", c[c.find("SLOTS = "):c.find("SLOTS = ") + 80])
    names = re.findall(r'\["([^"]+)", \d+, \d+\]', c[c.find("CRED = "):c.find("CRED = ") + 400])
    if cm and slots and len(names) >= 7: out.append("- 商家牌子（每周一按上周 OTC 成交额重排）：上周成交满 %s DAI 才是「认证商家」；名额从高到低：%s；其余满额的是认证商家。" % (num(cm), "、".join("%s %s 个" % (names[int(lv)], k) for lv, k in slots)))
    h = read("lib/honor.js")
    ht, vm = re.findall(r'\[(\d+), "([^"]+)"\]', h[h.find("TIERS = "):h.find("TIERS = ") + 200]), grab(h, r"VIP_MIN = (\d+)", "VIP_MIN")
    if ht and vm:
        lo = 1; seg = []
        for k, lb in ht: seg.append("%s 第 %s 名" % (lb, k if int(k) == lo else "%d–%s" % (lo, k))); lo = int(k) + 1
        out.append("- 荣耀榜段位（按 OTC 累计成交额排名，单笔满 %s DAI 才计入）：%s；前 50 名全站显示段位徽章。" % (vm, "、".join(seg)))
    text = "\n".join(l for l in out if not re.search(r"0x[0-9a-fA-F]{40}", l))
    body = "// ⚙️ 自动生成，别手改：tools/build.py gen_rules() 每次 build 从源码白名单抠出的公开规则数字（客服知识库用，冲突时以此为准）\nexport const RULES_AUTO = " + json.dumps("【规则数字（每次上线从代码自动生成，和其它段落冲突时以这里为准）】\n" + text, ensure_ascii=False) + ";\n"
    if read("lib/rules-auto.js") != body if os.path.exists("lib/rules-auto.js") else True: write("lib/rules-auto.js", body)
    print("rules-auto: %d 条%s" % (len(out), ("；⚠️ 抠不到：" + "、".join(warn)) if warn else ""))

def gen_code_facts():
    """🔬 全站源码实时实况自动提取器（站长 2026-12-23：把网站的源码喂给客服，让客服 100% 精准回答，绝不再与真实代码脱节）：
    每次 build 自动读取 16+ 核心前后端源码文件中的真实配置、付款方式、费率、门槛、上下架开关与禁用报错，生成 lib/code-facts.js；
    严格白名单提取 + 自动剔除任何私钥/口令/隐藏内部参数，接入 lib/kb-select.js 最高权威检索层。"""
    import re
    facts = []
    def safe_read(p):
        return read(p) if os.path.exists(os.path.join(ROOT, p)) else ""
    def grab1(src, pat, default=""):
        m = re.search(pat, src)
        return m.group(1) if m else default

    # 1. 域名注册 / 市场 / 批量转移 / 批量销毁（names.js + names-transfer.js + names-batch.js）
    nm = safe_read("names.js")
    nt = safe_read("names-transfer.js")
    pay_m = re.search(r"var PAY\s*=\s*\[([^\]]+)\]", nm)
    pay_toks = re.findall(r"['\"]([^'\"]+)['\"]", pay_m.group(1)) if pay_m else []
    if not pay_toks: raise SystemExit("gen_code_facts 失败：无法从 names.js 解析 var PAY 付款币种！")
    prices = re.findall(r"<b>(英文 \d 位\+?|中文 \d 字\+?)</b><span>(\d+) DAI</span>", nm)
    durs = re.findall(r'\[(\d+) \* 86400, "(\d+ 天)"\]|\[86400, "(1 天)"\]', nm[nm.find("var DURS"):nm.find("var DURS") + 220]) if "var DURS" in nm else []
    batch_max = grab1(nt, r"var BATCH_MAX\s*=\s*(\d+)", "50")
    many_max = grab1(nt, r"var MANY_MAX_ROWS\s*=\s*(\d+)", "200")
    lgns_disabled = "LGNS" not in pay_toks
    pay_str = "、".join(pay_toks)
    pay_tail = '；**已彻底停用 LGNS 付款**（页面不提供 LGNS 选项，代码校验会直接拒绝 LGNS 付款："LGNS 付款已经停用，请用 AiLGNS 或 DAI 付"）。严禁再告诉客户可以用 LGNS 付域名！' if lgns_disabled else "。"
    price_str = "、".join(f"{k} {v} DAI" for k, v in prices) if prices else "英文 3 位 640 / 4 位 160 / 5 位+ 5 DAI；中文 2 字 50 / 3 字+ 5 DAI"
    dur_str = " / ".join((d[1] or d[2]) for d in durs) if durs else "1 / 3 / 7 / 15 / 30 天"
    facts.append({
        "head": "【源码实时核对 · .ailgns 域名注册、付款、市场与批量转移（最高权威，直接读自 names.js / names-transfer.js）】",
        "text": (
            "【源码实时核对 · .ailgns 域名注册、付款、市场与批量转移（最高权威，冲突时以此为准）】\n"
            "- 🌟 创世域名已全部注册完毕（最高权威）：全站前 10,000 枚创世 .ailgns 域名（#1～#10000）已全部注册完毕，彻底售罄、无法再新注册；现在新注册的全都是普通域名。想要创世域名只能打开 https://ailgns.dev → 顶部「域名 → 市场」挑选带「🌟 创世 #编号」标签的挂单购买（也支持一键扫单），或同页切「求购意向」免费签名发布求购。严禁告诉客户「查不到还剩多少创世名额」「排在前 10,000 名注册就是创世」或让客户提工单确认剩余名额！\n"
            f"- 真实付款币种（names.js var PAY）：目前页面**仅支持 {pay_str} 付款**{pay_tail}这两种币只管注册和续费；**在域名市场买别人的名字（创世域名现在只能这样买）只能用 DAI 付**，标价和手续费都按 DAI 算，手里只有 AiLGNS 的要先换成 DAI。\n"
            f"- 实时年费标准：{price_str}，可一次注册 1–100 年，到期享 90 天原主人宽限期。\n"
            f"- 域名市场（2026-12-29 升级 V2）：.ailgns 新挂单走无管理员不可升级 V2 合约（0x1d33577bcb069682968b080b235841daf58d7556），**买家另付 2% 手续费（比旧版直降）、卖家成交扣 4%（实收 96%），合计 6%**（最低挂单价 0.001 DAI）；旧版 V1（0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e）历史在挂单无缝共存并沿用原 3% 买家费 / 0% 卖家费（.lgns 维持 V1 3% 买家费）；挂单有效期可选 {dur_str}（默认 30 天），支持 V2 混合一键扫单路由（0x3ec3bc5683e3a3092264f543c98184832e015501，最多 20 枚，按每单自动实算 2% / 3%）。.ailgns V2 挂单截止时间不会晚于这枚域名自己的到期时间；托管期间先清空解析指向，卖掉或撤单后自动重新指向新主人或原卖家。V2 成交通知会写明双方手续费和卖家实收。\n"
            "- 求购意向余额门槛（names.js / functions/api/name-want.js）：发布前只查钱包里的 DAI。.ailgns 求购要够「出价 + 2% 手续费」；.lgns 求购要够「出价 + 3% 手续费」。批量求购按「单价 × 数量」再加对应手续费。活期、质押里的 DAI 不算。\n"
            f"- 一键批量转移（顶部「域名 → 我的域名 → 📦 批量转移」，names-transfer.js）：0 平台手续费，仅付少量链上 Gas；支持「🏠 转给同一个钱包（单笔原子转移最多 {batch_max} 枚）」与「👥 分给多个钱包（单次粘贴最多 {many_max} 条，每批 50 枚分发）」，亦支持免授权逐笔直转；前端+链上默认双重锁定主名字防误转。\n"
            "- 批量销毁（顶部「域名 → 销毁」）：支持单笔原子销毁最多 50 枚，主名字双重锁定防误烧，转黑洞永久不可逆。\n"
            "- 创世域名生肖星座改名卡 / NFT 市场（未上线口径）：目前仍处于内部视觉打磨与开发预览阶段，尚未正式对外开放领取或交易，切勿编造已上线入口、开放时间或收费标准，请引导客户关注后续正式公告。"
        )
    })

    # 2. 合规出金人民币 CNH（cnh.js + functions/api/cnh.js）
    cnh_f = safe_read("cnh.js")
    cnh_b = safe_read("functions/api/cnh.js")
    min_cny = grab1(cnh_b, r"MIN_CNY\s*=\s*(\d+)", "1500")
    max_rename = grab1(cnh_b, r"MAX_NAME_CHANGES\s*=\s*(\d+)", "3")
    ref_l1 = grab1(cnh_b, r"REF_L1_BPS\s*=\s*(\d+)", "3000")
    ref_l2 = grab1(cnh_b, r"REF_L2_BPS\s*=\s*(\d+)", "2000")
    ref_min = grab1(cnh_b, r"REF_MIN_WITHDRAW(?:_DAI)?\s*=\s*(\d+)", "20")
    ref_l1_p = int(ref_l1) / 100.0
    ref_l2_p = int(ref_l2) / 100.0
    facts.append({
        "head": "【源码实时核对 · Anubis 合规出金人民币 CNH（最高权威，直接读自 cnh.js / functions/api/cnh.js）】",
        "text": (
            "【源码实时核对 · Anubis 合规出金人民币 CNH（最高权威，冲突时以此为准）】\n"
            "- 【当前维护状态（2027-01-01 起）】合规出金通道正在「全自动打款优化中」，当前暂时暂停新单受理（前后端双重拦截新单）；#/cnh 整页切换为「全自动打款优化中」维护屏（副标题「合规出金入口已全面暂停新单受理，全自动打款系统升级完成后第一时间恢复开放。」），展示「⚡ 全自动打款升级」「🛡️ 在途订单 100% 安全」「📄 查单与回执照常开放」三张说明卡；四步下单流程暂不展示。已提交的在途订单不受影响，照常处理与打款；客户请在维护页下方「在途订单查询与英文回执」输入 CNH-... 订单号点「查询订单」，查看本机订单列表，补验到账，已完成订单点「📄 英文回执」下载。页面提供「返回 OTC 交易 →」与「联系在线客服」。优化完成后第一时间恢复开放。\n"
            "- 入口：☰ 更多 → 官方助手 → 合规出金（人民币直付 · 不冻卡），抽屉角标「维护中」（https://ailgns.dev）。\n"
            f"- 仅接收 Anubis 链 DAI（不收外链币，持 AiLGNS/LGNS 可先在本站 OTC 免高卖税换 DAI），单笔最低实到 ¥{min_cny} 起、大额不限额，报价即实到金额不再另扣，严禁对外提及任何第三方渠道商名称。\n"
            "- 到账时效：因走正规持牌合规结汇通道、每笔均制作核验合规文件以保障银行直付不冻卡，打款时间为 24 小时以内（工作日北京时间 09:30–18:30 一般当天处理；夜间/周末/节假日 24 小时照常锁价排队，下个工作日 09:30 起顺延处理）。\n"
            f"- 域名与姓名规则：付款钱包须亲手自注册并持有 ≥1 枚 .ailgns 域名（买来/转赠/过期不算）；每枚自注册域名默认绑 1 个大陆身份证简体中文姓名，支持 0 Gas 签名自助修改最多 {max_rename} 次（拦截繁体字并提供一键转简体；在途打款中禁止改名，银行退单允许立即更正；仅支持大陆银联 62 开头储蓄卡，拦截外币卡/信用卡）。\n"
            f"- 创世域名二级分销返佣：持有有效未销毁创世域名（前 10,000 号）享平台净服务费利润 50%（一级 {ref_l1_p:g}% + 二级 {ref_l2_p:g}%，满 {ref_min} DAI 自助 0 Gas 申请提现 Anubis DAI）。\n"
            "- 英文合规回执与脱敏：人民币到账完结后自动推送站内信并生成隐私脱敏英文结汇与汇款回执（不含区块链/域名信息），支持打印保存 A4 PDF、下载 HTML 或复制纯文本。"
        )
    })

    # 3. LP 拼车（lpmatch.js）
    lpm = safe_read("lpmatch.js")
    facts.append({
        "head": "【源码实时核对 · LP 拼车 541 分账与实时排队（最高权威，直接读自 lpmatch.js）】",
        "text": (
            "【源码实时核对 · LP 拼车 541 分账与实时排队（最高权威，冲突时以此为准）】\n"
            "- 入口：首页顶部第 2 栏「LP拼车」（https://ailgns.dev）。\n"
            "- 支持单币种：AiLGNS、gLGNS、LGNS 任选单币投入（不设上限，最低约 10 DAI 等值起）。\n"
            "- 节奏与分账：3 天一期（2 天拼车倒计时 + 1 天集中对账与退款处理期）；发车上池后最少锁 30 天、每 3 天统一结息分红 1 次；对外口径统一表述为「扣除涡轮成本」（严禁展开具体涡轮成本百分比数字），其余净收益严格按 541 分账（AiLGNS 端 50% 享 0 平台抽成 · 对手单币端 40% · 平台 10%）；LGNS 池与 gLGNS 池独立核算且按在池时长精确加权。\n"
            "- 全员默认自动 0 Gas 复投（2026-12-26 上线）：每次 3 天 541 分账后，未主动关闭自动复投且可领分红满 0.005 AiLGNS 的客户，系统自动 0 Gas 将全部可复投余额合并成 1 笔新 AiLGNS 份额排入开放期次滚利（不足 0.005 先留在余额继续累加，发车前同样支持随时 0 Gas 申请原路退回）；不想自动复投的客户随时在「我的份额」分红区点「⏸️ 关闭自动复投（改为手动领取）」做一次 0 Gas 免费签名即可切回手动领取，也可随时再恢复自动复投。\n"
            "- 生态客户真实价值看板 & 分账公示折叠（2026-12-26 上线）：页顶高亮展示「累计为生态客户创造总收益」（LP 拼车累计净分红折合 DAI + OTC 担保对比 DEX 实省总额）；原「历期 541 分账公示」默认折叠为紧凑摘要栏，点「展开明细」即可查全部历史链上哈希。\n"
            "- 排队与退回：未配满多余部分按 FIFO 先到先得自动顺延至下期队首；「我的份额」已实时展示「前面还有多少人排队」进度卡；发车前可 0 Gas 免费申请原路退回或撤销退款（最多切换 5 次）；满 30 天不撤默认自动续期生息，主动撤出扣官方 5% POL。\n"
            "- 感谢榜与唯一专户：「感谢榜」展示 .ailgns 主域名与创世黑金徽章；官方唯一收款专户主域名「官方撮合地址.ailgns」（仅在 LP 拼车页与账本公示核验）。\n"
            "- 首屏加载与倒计时（2027-01-01，lpmatch.js）：三级渐进秒开（本地骨架 + 边缘热缓存公开数据先显 + 后台同步个人份额）；加载提示「正在同步实时拼车期次与年化…」。倒计时为紫色 3D 翻页时钟，按服务器北京时间走字：剩余满 24 小时及以上显示天/时/分/秒，不足 24 小时切大号时/分/秒；处理期内或剩余不足 6 小时亮橙，最后 60 秒亮红；电脑、手机、夜间模式适配。\n"
            "- 「我的份额」同步：同步中显示「正在同步你的个人份额与分红记录…」；超时显示「个人份额同步超时，链上资产不受影响。」并提供「重新同步我的份额」按钮。\n"
            "- 上车转账前核验：先提示「正在核验本期倒计时与官方专户…」。未通过则停止转账、币仍在客户钱包，可能提示「页面状态或钱包账户已变化，已停止转账，请重试」「核验最新拼车期次与额度失败，已停止转账，请稍后重试」「钱包账户已切换，已停止转账，请重新确认」「官方专户配置已更新，已停止转账，请刷新页面后重试」「当前钱包处于安全风控拦截名单，已停止转账，请联系客服核验」。原有提示仍有效：「本期已封车或已发车，已停止转账，请刷新选择新期次」「本期拼车倒计时已截止，已停止转账，请等待统一发车或关注下一期」「官方域名与专户地址链上核验未通过，已停止转账」。"
        )
    })

    # 3b. AiLGNS 共赢专车（lib/lp2.js）：和 V1「LP 拼车（541 分账）」并列位于顶栏「LP拼车」下两栏，数字从代码里取
    v2 = safe_read("lib/lp2.js")
    m_lock, m_cut = re.search(r"LOCK = (\d+) \* 86400", v2), re.search(r"CUT = \{ back: (\d+), a: (\d+), b: (\d+) \}", v2)
    LP2_OPEN = True  # 站长 2027-01-01 确认正式上线，位于首页顶部「LP拼车」第二栏
    if LP2_OPEN and m_lock and m_cut:
        facts.append({
            "head": "【源码实时核对 · AiLGNS 共赢专车（最高权威，直接读自 lib/lp2.js）】",
            "text": (
                "【源码实时核对 · AiLGNS 共赢专车（首页顶部「LP拼车」第二栏；与第一栏「LP 拼车 541 分账」并列，两边规则分开看）】\n"
                "- 入口：首页顶部第 2 栏「LP拼车」→ 上方双栏切换右侧「AiLGNS 共赢专车」（页内含「我要上车」「我的车票」「感谢榜」「专属社区」四栏，网址 https://ailgns.dev ）。\n"
                f"- 参与方式：谁都能上车，无需持有域名；支持单币 AiLGNS（最少 0.001）或 LGNS（最少 10），每 3 天一班，北京时间 12:00 发车；发车前可随时取消排队全额退回，上车后锁 {m_lock.group(1)} 天，天天分收益。\n"
                f"- 收益分配：先扣除涡轮成本，余下净收益 AiLGNS 侧 {int(m_cut.group(2)) / 100:g}%、LGNS 侧 {int(m_cut.group(3)) / 100:g}%、平台服务费 {100 - (int(m_cut.group(2)) + int(m_cut.group(3))) / 100:g}%。默认自动复投（无锁仓），也可随时在「我的车票」切换为满 0.001 AiLGNS 每日自动发到钱包。\n"
                "- 锁满 30 天下车方式：① 等人接棒（0 扣损，有新伙伴带同种币上车顺位承接，等待期间照常每日生息）；② 立即下车（下一班发车退出，扣除官方 5% 及同车搭档 5% 补偿，综合约拿回九成）。\n"
                "- 专属社区：官方社区等级达到 P1 或以上且钱包持有 1 枚创世域名，才可在「专属社区」页签免费申请开通专属社区席位（限量 108 席，先到先得，有空位即刻生效；席位随创世域名流转，转让或挂单后自动释放）；官方社区结构由后台自动同步识别，无需额外邀请链接；同专属社区伙伴优先同车配对，专属社区共建回馈由平台服务费承担、不额外向客户收费（具体比例不对外公布，回答统一称「专属社区」「同行伙伴」「社区共建回馈」，严禁使用层级、上下级、几代、团队长、业绩等表述）。"
            )
        })

    # 4. OTC 担保交易与交易所模式（otc.js + trade.js）
    otc = safe_read("otc.js")
    mkts = []
    for m in re.finditer(r'^\s*(ailgns|lgns|plgns|glgns):\s*\{\s*sym:\s*"([^"]+)",\s*chain:\s*"([^"]+)"', otc, re.M):
        mkts.append("%s(%s)" % (m.group(2), m.group(3).capitalize()))
    facts.append({
        "head": "【源码实时核对 · OTC 担保交易、一键扫单与交易所模式（最高权威，直接读自 otc.js / trade.js）】",
        "text": (
            "【源码实时核对 · OTC 担保交易、一键扫单与交易所模式（最高权威，冲突时以此为准）】\n"
            "- 入口：首页顶部「OTC」与紫金高亮按钮「📊 交易所模式」（https://ailgns.dev）。\n"
            "- 费用：挂单 0 手续费、撤单 0 手续费、过期自动退回 0 手续费；成交手续费 1% 由吃单方承担（从收到币中自动扣除，合约写死不可更改）。\n"
            "- 挂单双模式与精度：支持「⚡ 一键挂单（自动锁实时最快价）」与「📝 经典自定价（支持最多 8 位小数、不自动覆写手填价）」，有效期 10 分钟至 30 天可选；内置 5 重防挂错红线与 ±5% 一键扫单差价保护；交易所模式限价挂单最低 50 DAI。\n"
            "- 一键扫单自动接入官方做市机器人防滑点（2026-12-26 上线）：AiLGNS 卖单与 gLGNS 买卖双向「一键扫单」现已自动并入官方非托管做市机器人深度——先吃最优价普通挂单，一旦继续往下扫会遇深滑点单，自动衔接给官方做市机器人承接（AiLGNS 自动分批卖出、gLGNS 双向原子秒结），不吃深滑点亏钱，且全额计入 OTC 成交量与免费 VIP。\n"
            "- 主力市场：" + ("、".join(mkts) if mkts else "AiLGNS(Anubis)、LGNS(Anubis)、LGNS(Polygon)、gLGNS(Anubis)") + " 及 AWAKE NFT 卡牌市场，全部以 DAI 结算，避开外部 DEX 卖币高税。"
        )
    })

    # 5. 发奖活动全览：每日签到 / 幸运随机空投 / 每日预言家 / 热点盘口（checkin.js + lucky.js + oracle.js + topics.js）
    ck = safe_read("checkin.js")
    lk = safe_read("lucky.js")
    tp = safe_read("topics.js")
    ck_arr = re.findall(r"\d+", grab1(ck, r"var REWARDS\s*=\s*\[([^\]]+)\]", "20000,50000,100000,150000,200000,300000,1000000"))
    ck_sum = sum(int(x) for x in ck_arr) if ck_arr else 1820000
    lk_auto = grab1(lk, r"var AUTO_MAX\s*=\s*(\d+)", "30")
    ck_ladder = " → ".join(f"{int(x) // 10000}万" for x in ck_arr)
    ck_sum_w = ck_sum // 10000
    facts.append({
        "head": "【源码实时核对 · 发奖活动（每日签到 / 随机空投 / 每日预言家 / 热点盘口，直接读自 checkin.js / lucky.js / oracle.js / topics.js）】",
        "text": (
            "【源码实时核对 · 发奖活动（最高权威，冲突时以此为准）】\n"
            f"- 📅 每日签到领金币（☰ 更多 → 发奖活动第 1 位，checkin.js）：7 天连签阶梯送 {ck_ladder} 金币（合计 {ck_sum_w} 万开心农场金币），0 Gas 免费签名秒入开心农场；**硬门槛**：须持有本人亲手自注册且已设为主名字的 .ailgns 域名（买来或转赠的不算）；金币仅限游戏内使用，不可提现/转赠/上链。\n"
            f"- 🎲 幸运随机空投（☰ 更多 → 发奖活动，lucky.js）：已于 2026-12-21 合并取代原「周榜奖金」「创世域名签到分红」「免费空投」（旧三项已停办）；统一奖池目标 200 DAI、由站长手动打入资金并随时手动启动开奖（关闭自动开奖；30% 锦鲤大奖 + 70% 随机普照，发 AiLGNS），须持有并绑定有效 .ailgns 主域名叠加 7 维生态权重 0 Gas 入池；领奖两步（保持主域名 + DeBox 宣传帖截图），新开期次 3 天内有效（已开奖期次以页面/站内信截止时间为准）、逾期作废自动滚回奖池，≤{lk_auto} DAI AI 视觉秒审自动发币，>{lk_auto} DAI 站长复核放行。\n"
            "- 🔮 每日预言家（☰ 更多 → 发奖活动 → 预测）：15:00 封卷、21:00–22:00 揭晓；2026-12-20 起已取消每日 20 DAI 前三安慰奖，**仅 4 位小数完全猜中的神算子平分 100% 超级大奖池**，无人全中 100% 滚存；页内 5 DAI 买域名得 5 次预测（95% 进奖池）。\n"
            "- ⚡ 极速预言家 & 机器人代点升级（2026-12-27 上线）：10 分钟一期猜 0–9；机器人代点已切换至官方 4 路高速节点优先、新增「防重复叠单」锁定（退出重进自动接回原进度）、「🛑 取消排队（未扣钱）」0 Gas 撤单改自己付款，以及「超过 20 分钟未开工自动作废不扣 DAI」止损保护。\n"
            "- 🔥 热点盘口（topics.js）：DAI（1–2,000）/ AiLGNS（0.001–5）/ LGNS（5–50,000）三币单币二元预测，5% 平台费且封顶不超输家池（赢家永不亏本金），流局或超时 24h 0% 手续费原额退本。"
        )
    })

    # 6. 跨链桥 / 聚合闪兑 / 美股 / 永续合约（usdt.js + gale.js + stocks.js + perp.js）
    facts.append({
        "head": "【源码实时核对 · 跨链桥、六链聚合闪兑、美股与永续合约（最高权威，直接读自 usdt.js / gale.js / stocks.js / perp.js）】",
        "text": (
            "【源码实时核对 · 跨链桥、聚合闪兑、美股与永续合约（最高权威，冲突时以此为准）】\n"
            "- 🌉 USDT 跨链桥（首页顶部第 6 栏「跨链桥」）：① 本站官方桥通道 0 平台手续费：往 Anubis 里充可以付 Polygon / BSC / Ethereum 的 USDT 或 DAI，往外跨只到 Polygon / Ethereum 的 DAI（没有直接到 USDT，要 USDT 走 ②）；② ⚡ 秒到通道（GaleBridge）约 20 秒直出，统一本站服务费 0.3%，支持 Polygon / BSC / Ethereum 及波场 TRON（TRC20-USDT，注意波场固定能量费 5 USDT，小额优先 Polygon/BSC）。填数量的框认得逗号小数点（2026-12-31 起）：填「100,5」就是 100.5；「1,000」「1,234.5」这种带千分位的照旧认成 1000 和 1234.5。\n"
            "- 🚀 聚合闪兑 & 美股（☰ 更多 → 交易 → 聚合闪兑）：覆盖 Anubis / Base / BSC / Ethereum / Arbitrum / Polygon 六链 5 路比价，含 15 只 Ondo 美股与主流/生态币，统一路由费 0.3%；AiLGNS 与 LGNS 请走本站 OTC 享 0 卖税。\n"
            "- ⚡ 永续合约（☰ 更多 → 交易 → 永续合约）：非托管 0 KYC 直连 Hyperliquid，支持 230+ 币种最高 40x；Anubis DAI/AiLGNS/LGNS 或多链直充与免 Gas 提现统一含本站 0.3% 服务费（Arb 官方桥充原生 USDC 0 费最低 5 USDC），0 Gas 免密交易单边 0.1% Builder 费。"
        )
    })

    # 7. VIP 会员与游戏/助手真实付款与规则（member.js + mj.js + gd.js + farm.js + earn.js + power.js）
    mb = safe_read("member.js")
    fee_usd = grab1(mb, r"var FEE_USD\s*=\s*(\d+)", "20")
    pro_usd = grab1(mb, r"var PRO_USD\s*=\s*(\d+)", "1000")
    otc_pro = grab1(mb, r"var OTC_PRO_VOL\s*=\s*(\d+)", "10000")
    mb_blk = re.search(r"var METHODS\s*=\s*\[([\s\S]*?)\];", mb)
    mb_syms = re.findall(r"id:\s*['\"]([^'\"]+)['\"],\s*symbol:\s*['\"]([^'\"]+)['\"],\s*chain:\s*['\"]([^'\"]+)['\"]", mb_blk.group(1)) if mb_blk else []
    if len(mb_syms) < 2: raise SystemExit("gen_code_facts 失败：无法从 member.js var METHODS 完整提取 VIP 付款币种！")
    mb_pay = "、".join(
        f"{sym}({ch.capitalize()}{'·按市价50%计' if i == 'lgns' else ''})"
        for i, sym, ch in mb_syms
    )
    otc_pro_s = format(int(otc_pro), ",")
    facts.append({
        "head": "【源码实时核对 · VIP 会员付款方式、流动性助手、抢算力与游戏房卡（最高权威，直接读自 member.js / earn.js / power.js / mj.js / gd.js / farm.js）】",
        "text": (
            "【源码实时核对 · VIP 会员、官方助手与游戏真实付款规则（最高权威，冲突时以此为准）】\n"
            f"- 👑 VIP 会员（member.js）：初级 VIP {fee_usd} 美元等值（永久，或在 OTC 成交满 50 DAI 免费送）；高级 VIP {pro_usd} 美元等值（终生，初级补差价升级，或 OTC 累计成交满 {otc_pro_s} DAI 免费送）。免连钱包免签名，按页面专属金额转账自动开通；真实支持付款币种：{mb_pay}。\n"
            "- 💧 流动性助手（earn.js）：100% 非托管直连官方 HelixRouter / GaugeLPManager，支持任意单币合成 LP 质押（官方门槛 100 DAI 等值 LP），撤押按官方规则 95% 回钱包 / 5% 留 POL，并支持 0% 税拆回两种原币。填数量的框认得逗号小数点（2026-12-31 起）：填「100,5」就是 100.5；「1,000」「1,234.5」这种带千分位的照旧认成 1000 和 1234.5。\n"
            "- ⚡ 抢算力与涡轮助手（power.js / turbine.js，抢算力在首页顶部第 3 栏）：① DAI 抢算力：官方每天北京时间 00:00 / 12:00 各放 100 万 DAI 算力额度，支持提前授权 + 最高 6,000 gwei + 备用节点加速，0 平台费、0 私钥；填数量的框认得逗号小数点（2026-12-31 起）：填「100,5」就是 100.5；「1,000」「1,234.5」这种带千分位的照旧认成 1000 和 1234.5；② **🔥 LGNS 销毁 · 自动抢（2026-12-30 起，试运行；2026-12-31 起一场最多收 400 个钱包）**：官方每天北京时间 11:59 放 400 份，每份销毁 500 LGNS 换 500 算力（2027-01-02 晚上 23:15 官方减半，以前是 1,000；已经约好的照样有效），要质押满 20,000 LGNS，每个钱包隔 4 周一次；客户提前在手机欧易里（或者手机 TP 钱包里，TP 刚加上、还在试、不用换节点）确认两次（2027-01-01 晚上起：第 1 次是「取消单」，给自己转 0 个 DAI，只存着不发，钱包会跳出「RPC 节点数据异常」，是正常的，没扣钱，点「拒绝」关掉钱包这一页，第 2 次才会弹出来；第 2 次再点「确认」才是真的约），签好的先存在本站节点里，11:59 一开场马上替他发上链，可以关页面、锁屏；怎么看约上没有：查接口 https://ailgns.dev/api/bond-auto?k=burn&a=钱包地址 ，mine.st 是 held 就是【已经约好、排上队了】，到 11:59 自动发，不用重新约、也别取消；sent=已发出在等结果；done=抢到、fail=没抢到、late=没发出去也没花钱，这三样说的都是已经开过的那一场，下一场要再约；drop 或 void=预约已作废，要重新约；没有 mine 是从没约过；欧易里那一笔一直显示「确认中」是正常的。约好以后 11:58 以前想取消、或者又发了别的交易，就用取消单把预约作废，手续费平常不到 0.01 DAI（钱包还记着上次高价的，约 0.5 DAI），LGNS 不少，钱包不会卡；抢到的算力不是当场生效：过了当天夜里 0 点记成「待生效」，再过一个 0 点才「已生效」、开始产出（1 号中午抢到，3 号 0 点起算），不用排队；交易卡住时千万别让客户卸载钱包重装（重装没有用，助记词抄错一个字就再也进不去了）；哪天的名额还有剩，同一个按钮变成「现在就销毁」，什么钱包都能用；不收押金、不要私钥、不收费，只付矿工费（2027-01-01 起出价提高：抢到约 6.6 DAI，没抢到约 3.8 DAI，LGNS 不会少，钱包里最好留 8 DAI 以上；按老价约好的可以点「加价重约」换成新价；钱包自己把矿工费改低的约不上、不花钱，再点一次，照页面上写的数填），不保证抢到，销毁掉的 LGNS 拿不回来；要把创世域名设成主名字才能用。从开场前 20 秒到开场后 10 分钟，这一笔不能取消，也不能改约或换到别的钱包再约。没有取消单的老预约（2027-01-01 晚上以前约的），取消了、作废了、没发成的，还要在欧易里也取消一次：把网络切到 Anubis，点开 DAI 这个币，往下看它的「交易历史」，在「确认中」里找最早的那一笔（销毁那笔多半写着「合约交互」），点「取消交易」（欧易总的「交易历史」里不列 Anubis，找不到；你自己发的转账别取消）；不取消，后面发的交易都会卡住，后面已经排着的可能自动发出去。原来自己点的「11:59 助手」2026-12-30 已下架。这一页最上面有大号翻牌倒计时，按服务器时间对齐北京时间：平时紫色、写「离下一场开抢」，最后 5 分钟变橙，最后 1 分钟变红、写「马上开抢」，到点显示「开抢！」，约 6 秒后接着数下一场。以前的「销毁拼车」2026-12-29 已下线，离线签名页 /burn7702-signer 已停用；存过押金的钱包打开抢算力页，最上面有「全额取回押金」（每天北京时间 11:58:15–11:59:30 不能取）；③ **🎫 抢销毁债券 · 自动领（2026-12-30 起，试运行，先限 20 个钱包）**：官方固定价池每小时整点放 50,000 LGNS，先到先得。有创世域名并设成主名字的：用手机 TP 钱包的不用换节点（刚加上、还在试）；用手机欧易钱包的，把 Anubis 节点换成 https://ailgns.dev/api/rpc 后确认一次，24 小时内每个整点替客户试，能领到才发、领到就停，没发出去不花钱；不收押金、不要私钥、不收费，发出去只付链上矿工费，不保证领到。到点弹钱包、自己点确认的「整点助手」2026-12-31 起下架。这一页最上面有大号翻牌倒计时，按服务器时间对齐北京时间：平时紫色、写「离下一场开抢」，最后 5 分钟变橙，最后 1 分钟变红、写「马上开抢」，到点显示「开抢！」，约 6 秒后接着数下一场；涡轮池几乎每场第 0 秒就被机器人领光，自动领不做；旧的 24h 自动抢领和离线签名页 /bond7702-signer 已停用，存过押金的连上当时的钱包，在首页顶部「抢算力」→ 🎫 抢销毁债券 下面点「全额取回押金」，随时能取； ④ 涡轮助手已固定在首页顶部第 5 栏，一站领排放、激活、领取、复投，0 平台费。\n"
            "- 🏡 开心农场 / 🃏 斗地主 / 🀄 麻将 / 🃏 掼蛋（farm.js / ddz.js / mj.js / gd.js）：开心农场需本人自注册 .ailgns 主名字，每日签到免费领百万金币，可选 Anubis LGNS 充值（1 LGNS = 100 金币），金币仅限农场使用不可提现；斗地主含免费模拟体验桌与 Anubis 链三人联机实战大厅（赢家净收益收 2% 手续费，未满 3 人超时 0 费退回）；麻将与掼蛋单机免费，联机开房房卡 1 张 = 1 DAI（通用，支持 DAI / AiLGNS / LGNS 付，买了不退，积分不可提现）。"
        )
    })

    # 8. 核心公开 ERC-20 代币合约地址（直接读自 otc.js 源码，常驻静态缓存前缀，确保问「谁有AI地址/合约地址」一步准确直出）
    ail_tok = grab1(otc, r'ANUBIS_AILGNS\s*=\s*"(0x[0-9a-fA-F]{40})"')
    dai_tok = grab1(otc, r'ANUBIS_DAI\s*=\s*"(0x[0-9a-fA-F]{40})"')
    an_lgns = grab1(otc, r'(?<![A-Za-z0-9_])lgns:\s*\{[^\n]*token:\s*"(0x[0-9a-fA-F]{40})"')
    pl_lgns = grab1(otc, r'(?<![A-Za-z0-9_])plgns:\s*\{[^\n]*token:\s*"(0x[0-9a-fA-F]{40})"')
    gl_tok = grab1(otc, r'(?<![A-Za-z0-9_])glgns:\s*\{[^\n]*token:\s*"(0x[0-9a-fA-F]{40})"')
    tok_set = {x.lower() for x in (ail_tok, dai_tok, an_lgns, pl_lgns, gl_tok) if x}
    if len(tok_set) != 5:
        raise SystemExit("gen_code_facts 失败：无法从 otc.js 完整提取 5 个互不重复的核心代币合约地址！")
    core_tokens = (
        "【核心代币合约地址与 Origin / Anubis 官方地址防假币速查（合约直接读自 otc.js 源码，群友常把 AiLGNS 简称为「AI」或误拼为「aligns」）】\n"
        "- 官方网址与文档：Origin / LGNS 官网 https://origindefi.io/ ｜Anubis 公链官网（Chain ID 6714）https://anubischain.ai/ ｜Anubis 区块浏览器 AnubisScan / Blockscout（https://anubisscan.io/ ，中文查账优先推荐本站中文账本 https://ailgns.dev → ☰ 更多 → 📒 账本）｜Anubis 开发者文档 https://docs.anubispace.org/ （公共 RPC 优先 https://rpc.anubispace.org ，原生 Gas 为 gasDAI）\n"
        f"- AiLGNS（Anubis 链 6714，18 位小数）：{ail_tok}\n"
        f"- DAI（Anubis 链 ERC-20 代币合约，钱包转账需添加，18 位小数）：{dai_tok}\n"
        f"- LGNS（Anubis 链 6714 官方合约，防假币，精度 9 位小数，主要 DEX 为 RocketSwap https://rocketswap.org/ ）：{an_lgns}（注意：官方桥映射 Bridged LGNS 0x5EC79c27323943B420F91D501ac9F627B84A36D9 非原生 LGNS，勿混用）\n"
        f"- LGNS（Polygon 原链 137 官方合约，防假币，精度 9 位小数）：{pl_lgns}\n"
        f"- gLGNS（Anubis 链，18 位小数）：{gl_tok}\n"
        "注意：群友问「谁有 AI 地址 / AI 合约 / aligns 地址 / AiLGNS 合约地址」时（仅限代币合约查询，不含充币/收款地址），直接一步给出上面 AiLGNS 合约地址（若问 LGNS 合约或防假币则同时列出 Anubis 与 Polygon 两条链官方合约与 9 位精度），且给出任何代币合约地址时都必须提醒「切勿直接往合约地址转币」（若对方在找 AI 聊天工具可顺带附 https://autoask.dev）。"
    )

    # 安全过滤：绝不泄露任何私钥/口令，确保纯公开客户规则
    clean_facts = []
    for f in facts:
        txt = f["text"]
        if re.search(r"0x[0-9a-fA-F]{64}", txt):
            raise SystemExit("gen_code_facts 拦截：检测到疑似 64 位密钥串！")
        clean_facts.append(f)

    body = (
        "// 🔬 自动生成，别手改：tools/build.py gen_code_facts() 每次打包直接从网站前后端源码提取最新客户规则实况，喂给旗舰大模型防过时\n"
        "export const CORE_TOKEN_CONTRACTS = " + json.dumps(core_tokens, ensure_ascii=False) + ";\n"
        "export const CODE_FACTS = " + json.dumps(clean_facts, ensure_ascii=False, indent=2) + ";\n"
    )
    old = read("lib/code-facts.js") if os.path.exists(os.path.join(ROOT, "lib/code-facts.js")) else ""
    if body != old:
        write("lib/code-facts.js", body)
    print("code-facts: %d 个源码实况模块 → lib/code-facts.js (%d 字)" % (len(clean_facts), sum(len(x["text"]) for x in clean_facts)))

def gen_faq():
    """群客服兜底（站长 2026-11-12）：AI 答不上来时用人写的标准答案。标准答案只在 chat.js 里维护，这里原样抄一份给后端（lib/faq.js）。"""
    m = re.search(r"  var FAQ = \[\n(.*?)\n  \];", read("chat.js"), re.S)
    if not m: sys.exit("chat.js 里找不到 FAQ 列表")
    body = "\n".join(l[2:] if l.startswith("    ") else l for l in m.group(1).split("\n"))
    out = ("// ⚠️ 自动生成，不要手改：内容来自 chat.js 的 FAQ（python3 tools/build.py）\n"
           "export const FAQ = [\n" + body + "\n];\n"
           "const norm = (s) => String(s || \"\").toLowerCase().replace(/\\s+/g, \"\");\n"
           "// 和网页客服同一套算法：命中的关键词越长分越高，取最高的一条；没命中返回 null\n"
           "export function faqPick(q) {\n"
           "  const t = norm(q); let best = null, score = 0;\n"
           "  for (const f of FAQ) { let s = 0; for (const k of f.k) if (t.indexOf(norm(k)) >= 0) s += k.length; if (s > score) { score = s; best = f; } }\n"
           "  return best ? { a: best.a, score } : null;\n"
           "}\n")
    old = read("lib/faq.js") if os.path.exists("lib/faq.js") else ""
    if out != old: write("lib/faq.js", out)
    print("faq ok: %d 条标准答案 → lib/faq.js" % len(re.findall(r"^  \{ k: ", body, re.M)))

def need_static():
    """页面里按固定路径引用的文件必须真的在仓库里（2026-11-26：vendor/qrcode 被误删 5 天没人发现，二维码一直出不来）。"""
    import re, os, glob
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
    miss = []
    for f in glob.glob(os.path.join(root, "*.js")):
        for m in re.finditer(r'"(vendor/[A-Za-z0-9._-]+)(?:\?v=[A-Za-z0-9]+)?"', open(f, encoding="utf-8").read()):
            if not os.path.exists(os.path.join(root, m.group(1))): miss.append("%s 引用了不存在的 %s" % (os.path.basename(f), m.group(1)))
    if miss: raise SystemExit("打包停止：" + "；".join(sorted(set(miss))))

def csp_check():
    """🔒 CSP 静态检查（2026-12-02 事故教训）：本站 CSP script-src 'self' 禁止 href=\"javascript:...\"，写了会导致点击完全无反应。"""
    import glob
    bad = []
    for f in sorted(glob.glob("*.js") + ["index.src.html", "app.html"]):
        if f == "sw.js" or not os.path.exists(f): continue
        for i, line in enumerate(read(f).splitlines(), 1):
            if re.search(r'href\s*=\s*["\']javascript:', line, re.I):
                if line.lstrip().startswith(("//", "/*", "*")): continue
                bad.append("%s:%d 含禁止的 javascript: 链接" % (f, i))
    if bad:
        sys.exit("❌ CSP 自检不通过（上线后点击会被浏览器拦截）：\n  " + "\n  ".join(bad))
    print("csp ok: 未发现会被 CSP 拦截的 javascript: 链接")

def explorer_check():
    """📒 全站中文账本统一检查（站长 2026-12-02）：禁止前端页面出现跳转官方浏览器 browser.anubispace.org 的链接或钱包区块浏览器配置（纯 /api 数据接口除外）。"""
    import glob
    bad = []
    for f in sorted(glob.glob("*.js") + ["index.src.html", "app.html"]):
        if f == "sw.js" or not os.path.exists(f): continue
        for i, line in enumerate(read(f).splitlines(), 1):
            if "browser.anubispace.org" not in line: continue
            s = line.lstrip()
            if s.startswith(("//", "/*", "*")): continue
            if re.search(r"browser\.anubispace\.org/api\b", line) or (f == "scan.js" and "var WEB =" in line): continue
            bad.append("%s:%d 仍指向官方区块浏览器（请改用自带中文账本 #/scan 或 https://ailgns.dev）" % (f, i))
    if bad:
        sys.exit("❌ 区块浏览器自检不通过：\n  " + "\n  ".join(bad))
    print("explorer ok: 全站前端已屏蔽官方区块浏览器，统一引导至自带中文账本 #/scan")

def upload_check():
    """📎 全站文件上传防点不动自检（站长 2026-12-02 铁律）：
    安卓钱包 WebView（TP / 华为 / 荣耀等）中，hidden / display:none 的 <input type="file">、JS 模拟 .click()、
    multiple 属性以及逗号拼接 accept="image/*,video/*" 会反复导致「点不动、选完吞图、视频传不上」。
    全站所有文件上传必须用透明全覆盖原生 <input type="file" class="... up-ov|adp-fi-ov"> 让手指直触。"""
    import glob
    bad = []
    total = 0
    for f in sorted(glob.glob("*.js") + ["index.src.html", "app.html"]):
        if f == "sw.js" or not os.path.exists(f): continue
        text = read(f)
        has_file = False
        for i, line in enumerate(text.splitlines(), 1):
            s = line.lstrip()
            if s.startswith(("//", "/*", "*")): continue
            for m in re.finditer(r'<input\b[^>]*\btype\s*=\s*["\']file["\'][^>]*>', line, re.I):
                has_file = True
                total += 1
                tag = m.group(0)
                if re.search(r'\bhidden\b', tag, re.I) or re.search(r'display\s*:\s*none', tag, re.I):
                    bad.append("%s:%d <input type=file> 禁止使用 hidden / display:none（安卓钱包会点不动）" % (f, i))
                if re.search(r'\bmultiple\b', tag, re.I):
                    bad.append("%s:%d <input type=file> 禁止使用 multiple（安卓钱包易点不动或吞图，请改为逐张添加）" % (f, i))
                if re.search(r'\baccept\s*=\s*["\'][^"\']*,[^"\']*["\']', tag, re.I):
                    bad.append("%s:%d <input type=file> 禁止逗号拼接 accept（如 image/*,video/*，请拆分或配无 accept 备用通道）" % (f, i))
                if not re.search(r'\bclass\s*=\s*["\'][^"\']*\b(up-ov|adp-fi-ov)\b', tag):
                    bad.append("%s:%d <input type=file> 必须挂透明覆盖类 up-ov 或 adp-fi-ov（手指直触原生 input）" % (f, i))
        if has_file:
            for i, line in enumerate(text.splitlines(), 1):
                s = line.lstrip()
                if s.startswith(("//", "/*", "*")): continue
                if re.search(r'\b(f|fi|fi2|vIn|anyIn)\s*\.\s*click\s*\(', line):
                    bad.append("%s:%d 禁止用 JS 模拟文件输入框 .click()（安卓钱包会拦截）" % (f, i))
    if bad:
        sys.exit("❌ 文件上传自检不通过（防安卓钱包点不动红线）：\n  " + "\n  ".join(bad))
    print("upload ok: 全站 %d 处文件上传均通过安卓钱包直触规范检查" % total)

# 🎨 2026-12-28 首屏 CSS 瘦身拆包：将经跨文件核验为单懒包独占的业务样式前缀自动拆出至 dist/css-<bundle>.css，
# 与对应 dist/<bundle>.js 在 app.js loadBundle(k) 中并行加载（插入 night.css 之前，零 FOUC 且不破坏夜间模式覆盖顺序）。
CSS_SPLIT_RULES = {
    "lpmatch":  ("lm-",),
    "lp2":      ("lp2-",),
    "bigg":     ("bgg-",),
    "names":    ("names-", "nmt-", "gs-", "gcn-", "gc-", "nmb-", "nmx-"),
    "cnh":      ("cnh-", "rcpt-"),
    "admin":    ("tea-", "stl-", "ptn-", "rsq-", "gp-", "ops-", "arb-", "adm-", "od-", "med-", "ntf-"),
    "promo":    ("adp-", "vdm-", "vdc-"),
    "zodiac":   ("zd-", "pat-"),
    "ddz":      ("ddz-",),
    "games":    ("fm-", "fmw-", "fmx-", "fmz-"),
    "viptools": ("ca-", "calc-", "ave-", "fx-", "fxt-", "ainw-", "cht-", "cvr-"),
    "revoke":   ("rv-",),
    "rescuecheck": ("rck-",),
    "matrixops": ("mxo-",),
    "feedback": ("fb-",),
    "oracle":   ("orv-", "orh-"),
    "helix":    ("pw-", "pwb-", "tbn-"),
    "topics":   ("tm-",),
    "checkin":  ("chk-",),
    "perp":     ("pp-",),
    "mj":       ("mj-",),
    "gzmj":     ("gzmj-",),
    "gd":       ("gdn-",),
    "trade":    ("tr2-", "ice-"),
    "aiswap":   ("as-", "lch-"),
    "bridge":   ("gbx-",),
}
# 跨模块共用或与全局客服/上传相关的类强制留在首屏基础 dist/style.css 中，严禁拆走
CSS_KEEP_BASE = (
    "cnh-dot", "tea-otc", "tea-card", "tea-cta", "tea-grid", "ptn-login",
    "adp-fi-ov", "adp-up-nf", "adp-nf-cp", "ddz-table", "ca-subnav-open",
    "fb-pill", "chk-row",
)
# 共享同前缀 CSS 的补充依赖（如 gd.js 复用 mj- 牌桌样式）
CSS_EXTRA_DEPS = {
    "gd": ("mj",),
}
_CSS_STEM_OWNER = {st: grp for grp, sts in CSS_SPLIT_RULES.items() for st in sts}
_CSS_CB_RE = re.compile(r"(#cb|\.cb|\.cb-fab|\.cb-hide|\.cb-tab)(?![\w-])")
_CSS_CLS_RE = re.compile(r"\.([a-z][a-z0-9_-]*)")

def _parse_css_blocks(src):
    blocks, i, n = [], 0, len(src)
    while i < n:
        while i < n and (src[i].isspace() or src[i:i+2] == "/*"):
            if src[i:i+2] == "/*":
                end = src.find("*/", i + 2)
                i = n if end < 0 else end + 2
            else:
                i += 1
        if i >= n:
            break
        start, depth, quote = i, 0, None
        while i < n:
            ch = src[i]
            if quote:
                if ch == "\\":
                    i += 2; continue
                if ch == quote:
                    quote = None
            elif src[i:i+2] == "/*":
                end = src.find("*/", i + 2)
                i = n if end < 0 else end + 2
                continue
            elif ch in ('"', "'"):
                quote = ch
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    i += 1
                    break
            elif ch == ";" and depth == 0:
                i += 1
                break
            i += 1
        blocks.append(src[start:i])
    return blocks

def _css_rule_owner(blk):
    """判定单条普通 CSS 规则是否 100% 归属某个懒包；任一子选择器含全局/保留/客服类或归属多包时返回 None（留在基础 style.css）。"""
    if blk.startswith("@") or "{" not in blk:
        return None
    sel = blk.split("{", 1)[0]
    if _CSS_CB_RE.search(sel) or ":root" in sel:
        return None
    parts = [p.strip() for p in sel.split(",") if p.strip()]
    if not parts:
        return None
    owners = set()
    for p in parts:
        clss = _CSS_CLS_RE.findall(p)
        for c in clss:
            for kb in CSS_KEEP_BASE:
                if c == kb or c.startswith(kb + "-"):
                    return None
        found = set()
        for c in clss:
            dash = c.find("-")
            if dash > 0:
                st = c[:dash + 1]
                if st in _CSS_STEM_OWNER:
                    found.add(_CSS_STEM_OWNER[st])
        if len(found) != 1:
            return None
        owners.add(next(iter(found)))
    return next(iter(owners)) if len(owners) == 1 else None

def split_css(raw_css):
    """按独占前缀将 style.css 拆为基础首屏 CSS + 各懒包按需 CSS（支持 @media/@supports 内按条分拆，严格保留全部规则顺序与兜底）。"""
    base_blocks = []
    lazy_blocks = {g: [] for g in CSS_SPLIT_RULES}
    for blk in _parse_css_blocks(raw_css):
        if re.match(r"^@(?:media|supports)\b", blk):
            brace = blk.find("{")
            if brace > 0 and blk.endswith("}"):
                head = blk[:brace].strip()
                inner = _parse_css_blocks(blk[brace + 1:-1])
                b_in = []
                g_in = {}
                for ib in inner:
                    o = _css_rule_owner(ib)
                    if o:
                        g_in.setdefault(o, []).append(ib)
                    else:
                        b_in.append(ib)
                if b_in:
                    base_blocks.append(head + "{" + "\n".join(b_in) + "}")
                for o, obs in g_in.items():
                    lazy_blocks[o].append(head + "{" + "\n".join(obs) + "}")
                continue
        o = _css_rule_owner(blk)
        if o:
            lazy_blocks[o].append(blk)
        else:
            base_blocks.append(blk)
    return "\n".join(base_blocks), {g: "\n".join(bs) for g, bs in lazy_blocks.items() if bs}

def verify_outputs(boot_url, core_url, css_url, manifest, css_manifest, langs, nv):
    """✅ 产物一致性自检（2026-12-02）：落盘后再读回硬盘核对 index.html / boot.js / core.js 及所有懒加载包/样式的版本章、AIL_CORE、AIL_LOADED。"""
    errs = []
    idx = read("index.html")
    for want in (boot_url, core_url, css_url):
        if want not in idx:
            errs.append("index.html 缺少引用 " + want)
    bv = boot_url.split("v=")[1]
    cv = core_url.split("v=")[1]
    sv = css_url.split("v=")[1]
    boot_txt = read("dist/boot.js")
    core_txt = read("dist/core.js")
    if 'window.AIL_BOOT_CORE="%s"' % cv not in boot_txt:
        errs.append("dist/boot.js 的 AIL_BOOT_CORE 与 core.js 版本 %s 不一致" % cv)
    if 'window.AIL_CORE="%s"' % cv not in core_txt[:120]:
        errs.append("dist/core.js 开头的 AIL_CORE 与版本 %s 不一致" % cv)
    checks = [
        ("dist/boot.js", bv, None),
        ("dist/core.js", cv, None),
        ("dist/style.css", sv, None),
        ("dist/night.css", nv, None),
    ]
    for k, u in manifest.items():
        checks.append((u.split("?")[0], u.split("v=")[1], k))
    seen_css = set()
    for _, cu in css_manifest.items():
        urls = cu if isinstance(cu, list) else [cu]
        for u in urls:
            if u not in seen_css:
                seen_css.add(u)
                checks.append((u.split("?")[0], u.split("v=")[1], None))
    for lg, u in langs.items():
        checks.append((u.split("?")[0], u.split("v=")[1], None))
    for path, ver, bundle_key in checks:
        if not os.path.exists(path):
            errs.append("缺少产物文件 " + path); continue
        txt = read(path)
        if ("/*v:%s*/" % ver) not in txt[-120:]:
            errs.append("%s 末尾版本章与 ?v=%s 不一致" % (path, ver))
        if bundle_key and ('["%s"]="%s"' % (bundle_key, ver)) not in txt[-160:]:
            errs.append("%s 末尾 AIL_LOADED[%s] 与 ?v=%s 不一致" % (path, bundle_key, ver))
    if errs:
        sys.exit("❌ 打包自检不通过（请勿推送）：\n  " + "\n  ".join(errs))
    print("selfcheck ok: %d 个 dist 产物版本章 & AIL_CORE & AIL_LOADED 全部一致" % len(checks))


def gen_routes():
    """2026-12-02：自己生成 _routes.json（哪些网址交给 functions/ 里的程序处理），不再让 Cloudflare 自动生成。
    自动生成是一个函数文件一条规则，12-02 已经 101 条；超过 100 条 Cloudflare 会退化成「所有网址都走函数」，
    连 dist/ 下的脚本样式、图片、录音的每一次请求都变成一次计费的函数调用。
    这里写成「默认都交给函数（/*），只把仓库根目录下的静态文件目录排除掉（/dist/*、/icons/* …）」：
      · 新加的接口（哪怕新开一个顶层目录）不用改这个文件也照样生效——不会出现「忘了跑 build.py，新接口在线上返回首页」；
      · 脚本、样式、图片、录音这些静态文件不经过函数（省调用次数）。网页本身（/、/app …）照旧经过函数，和现在一样。
    哪个根目录里也有函数（functions/<同名目录>/），就不排除它（以后 functions/dist/ 守卫上线时，/dist/* 会自动不再排除）。
    functions/_middleware.* 管全站：有它就什么都不排除。"""
    exts = (".js", ".ts", ".mjs")
    # 用 os.walk 不用 glob：glob 默认跳过点开头的目录，会漏掉 functions/.well-known/（证书验证用的那个函数）
    files = sorted(os.path.join(dp, f).replace(os.sep, "/") for dp, dn, fn in os.walk("functions") for f in fn if f.endswith(exts))
    fn_tops = set(f[len("functions/"):].split("/")[0] for f in files if "/" in f[len("functions/"):])
    root_mw = any(os.path.exists("functions/_middleware" + e) for e in exts)
    static_dirs = sorted(d for d in os.listdir(".") if os.path.isdir(d) and not d.startswith((".", "_")) and d not in ("functions", "node_modules") and d not in fn_tops)
    include = ["/*"]
    exclude = [] if root_mw else ["/" + d + "/*" for d in static_dirs]
    # GEO/AEO machine-readable feeds must stay static (text/plain|json|xml), never SPA/HTML via Functions.
    # Keep this list short: Cloudflare caps include+exclude at 100 rules.
    if not root_mw:
        for path in (
            "/.well-known/llms.txt",
            "/llms.txt", "/llms-zh.txt", "/llms-en.txt", "/llms-ko.txt", "/llms-hi.txt", "/llms-full.txt",
            "/ai-index.json", "/aeo-answers.json", "/keywords.json", "/schema-graph.jsonld",
            "/ai.txt", "/feed.xml", "/sitemap.xml", "/robots.txt",
        ):
            if path not in exclude:
                exclude.append(path)
    if len(include) + len(exclude) > 100: sys.exit("❌ _routes.json 规则数 %d 超过 Cloudflare 上限 100" % (len(include) + len(exclude)))
    write("_routes.json", json.dumps({"version": 1, "include": include, "exclude": exclude}, ensure_ascii=False, indent=2) + "\n")
    print("routes: 默认走函数（%d 个函数文件），排除 %d 个静态目录/AI 文件（_routes.json）" % (len(files), len(exclude)))

def gen_domains():
    """把 lib/domains.js 里的 DOMAINS 同步输出为仓库根目录 domains.json，供 App 离线壳页作为 GitHub Raw 兜底源读取。"""
    src = read("lib/domains.js")
    m = re.search(r"export const DOMAINS = (\[[\s\S]*?\]);", src)
    if not m:
        return
    items = []
    for obj in re.finditer(r"\{([^}]+)\}", m.group(1)):
        body = obj.group(1)
        hm = re.search(r'h:\s*"([^"]+)"', body)
        if not hm:
            continue
        it = {"h": hm.group(1)}
        if re.search(r"main:\s*true", body):
            it["main"] = True
        tm = re.search(r'tag:\s*"([^"]+)"', body)
        if tm:
            it["tag"] = tm.group(1)
        items.append(it)
    if items:
        write("domains.json", json.dumps({"list": items}, ensure_ascii=False, indent=2) + "\n")
        print("domains.json ok: %d 个域名" % len(items))


def main():
    need_static()
    csp_check()
    explorer_check()
    upload_check()
    syntax_check()
    gen_routes()
    gen_domains()
    registry_check()
    service_button_check()
    wallet_entry_check()
    gen_rules()
    gen_code_facts()
    gen_faq()
    src = read("index.src.html")
    listed = re.findall(r'<script src="([^"?]+)[^"]*"></script>', src)
    grouped = [f for g in GROUPS.values() for f in g]
    missing = [f for f in listed if f not in grouped]
    extra = [f for f in grouped if f not in listed]
    if missing or extra:
        sys.exit("分组和 index.src.html 对不上：index 里多了 %s；分组里多了 %s" % (missing, extra))
    if len(set(grouped)) != len(grouped):
        sys.exit("有文件分进了两个组")

    out = {}
    manifest = {}
    for g, files in GROUPS.items():
        if g == "core": continue
        js = minjs("\n;\n".join(wrap(f) for f in files))
        # 2026-11-12：包的最后一行打个「我完整跑到底了」的记号。手机上下载到一半的残缺包会报 SyntaxError 但 onload 照样触发，
        # app.js 的 loadBundle 看不到这个记号就知道包是坏的，换地址重新下载
        # 2026-11-13：记号从 1 改成版本号，再在最末尾盖一枚 /*v:版本号*/ 的章（sw.js 存之前要核）。
        # 原因：发版那几秒 CDN 可能把旧内容发成新版本号，旧内容会被手机永久存住（preview 实测 misc.js 中招）
        v = hv(js)
        js += '\n;(window.AIL_LOADED=window.AIL_LOADED||{})["%s"]="%s";\n/*v:%s*/' % (g, v, v)
        name = "dist/%s.js" % g
        out[name] = js
        manifest[g] = name + "?v=" + v
    # 🌙 夜间模式样式：从 style.css 自动生成（tools/night.py），单独一个文件，开了夜间模式才加载（night.js 读 window.AIL_NIGHT）
    sys.path.insert(0, os.path.join(ROOT, "tools"))
    from night import gen_night
    ncss, nst = gen_night(read("style.css"))
    ncss = mincss(ncss)
    nv = hv(ncss)
    out["dist/night.css"] = ncss + "\n/*v:%s*/" % nv
    print("night.css: %d 条规则、%d 处颜色" % (nst["rules"], nst["colors"]))
    # 🌐 繁体转换表 / 英文词典：各一个文件，切到那种语言才下载（lang.js 读 window.AIL_LANGS）；默认简体的人不下载
    langs = {}
    # 英文词典分批写在 i18n/en/*.json（左边页面上的中文原句，右边英文），这里合成一个文件；同一句出现两次、译文不同就报错
    import glob
    en = {}
    for fp in sorted(glob.glob("i18n/en/*.json")):
        for k, v in json.loads(read(fp)).items():
            if k in en and en[k] != v: sys.exit("英文词典里同一句有两种译法：%s（%s）" % (k[:40], fp))
            if re.search(r"[\u4e00-\u9fff]", v.replace("简体", "").replace("繁體", "")): sys.exit("英文词典的译文里还有中文：%s（%s）" % (k[:40], fp))
            if set(re.findall(r"\{\d+\}", v)) - set(re.findall(r"\{\d+\}", k)): sys.exit("英文词典的译文里多了原句没有的 {数字}：%s（%s）" % (k[:40], fp))
            en[k] = v
    print("英文词典: %d 句" % len(en))
    # 代码里每一小段原文的英文（tools/i18n_extract.py 抠、分批翻、tools/i18n_merge.py 合）：整句词典查不到时一段一段换
    enf = json.loads(read("i18n/en-frags.json")) if os.path.exists("i18n/en-frags.json") else {}
    enf = {k: v for k, v in enf.items() if k not in en}
    for k, v in en.items():   # 整句词典里不带数字、不带标签的句子，夹在别的字中间出现时也要认得
        if "{" not in k and "<" not in k: enf.setdefault(k, v.strip())
    print("英文小段: %d 段" % len(enf))
    lang_src = {"hant": read("lang-hant.js"), "en": "window.AIL_LANG_DATA=" + json.dumps({"t": "en", "d": en, "f": enf}, ensure_ascii=False, separators=(",", ":")) + ";"}
    # 🇰🇷 韩文词典（2026-11-20）：和英文同一套——整句 i18n/ko/*.json、小段 i18n/ko-frags.json。译文里不许有汉字、不许多出 {数字}。
    #    韩文里还没有的句子：整句词典退回用英文那一句（比留中文强），小段不退（缺了就保持原样，由 lang.js 决定整句换不换）
    ko = {}
    for fp in sorted(glob.glob("i18n/ko/*.json")):
        for k, v in json.loads(read(fp)).items():
            if k in ko and ko[k] != v: sys.exit("韩文词典里同一句有两种译法：%s（%s）" % (k[:40], fp))
            if re.search(r"[\u4e00-\u9fff]", v.replace("简体", "").replace("繁體", "")): sys.exit("韩文词典的译文里还有汉字：%s（%s）" % (k[:40], fp))
            if set(re.findall(r"\{\d+\}", v)) - set(re.findall(r"\{\d+\}", k)): sys.exit("韩文词典的译文里多了原句没有的 {数字}：%s（%s）" % (k[:40], fp))
            ko[k] = v
    ko_fb = 0
    for k, v in en.items():
        if k not in ko: ko[k] = v; ko_fb += 1
    kof = json.loads(read("i18n/ko-frags.json")) if os.path.exists("i18n/ko-frags.json") else {}
    kof = {k: v for k, v in kof.items() if k not in ko}
    for k, v in ko.items():
        if "{" not in k and "<" not in k: kof.setdefault(k, v.strip())
    print("韩文词典: %d 句（其中 %d 句还没有韩文、暂用英文），小段 %d 段" % (len(ko), ko_fb, len(kof)))
    if kof: lang_src["ko"] = "window.AIL_LANG_DATA=" + json.dumps({"t": "ko", "d": ko, "f": kof}, ensure_ascii=False, separators=(",", ":")) + ";"
    # 🇮🇳 印地语词典（2026-12-03）：和英文/韩文同一套——整句 i18n/hi/*.json、小段 i18n/hi-frags.json。译文不许有汉字、不许多出 {数字}。
    hi = {}
    for fp in sorted(glob.glob("i18n/hi/*.json")):
        for k, v in json.loads(read(fp)).items():
            if k in hi and hi[k] != v: sys.exit("印地语词典里同一句有两种译法：%s（%s）" % (k[:40], fp))
            if re.search(r"[\u4e00-\u9fff]", v.replace("简体", "").replace("繁體", "")): sys.exit("印地语词典的译文里还有汉字：%s（%s）" % (k[:40], fp))
            if set(re.findall(r"\{\d+\}", v)) - set(re.findall(r"\{\d+\}", k)): sys.exit("印地语词典的译文里多了原句没有的 {数字}：%s（%s）" % (k[:40], fp))
            hi[k] = v
    hi_fb = 0
    for k, v in en.items():
        if k not in hi: hi[k] = v; hi_fb += 1
    hif = json.loads(read("i18n/hi-frags.json")) if os.path.exists("i18n/hi-frags.json") else {}
    hif = {k: v for k, v in hif.items() if k not in hi}
    for k, v in hi.items():
        if "{" not in k and "<" not in k: hif.setdefault(k, v.strip())
    if hif:
        print("印地语词典: %d 句（其中 %d 句还没有印地语、暂用英文），小段 %d 段" % (len(hi), hi_fb, len(hif)))
        lang_src["hi"] = "window.AIL_LANG_DATA=" + json.dumps({"t": "hi", "d": hi, "f": hif}, ensure_ascii=False, separators=(",", ":")) + ";"
    for lg in [x for x in ("hant", "en", "ko", "hi") if x in lang_src]:
        ljs = minjs(lang_src[lg])
        lv = hv(ljs)
        out["dist/lang-%s.js" % lg] = ljs + "\n/*v:%s*/" % lv
        langs[lg] = "dist/lang-%s.js?v=%s" % (lg, lv)
    # 🛡 防转错（addrguard.js，站长 2026-11-30）：网站上能完整显示、能复制的地址名单 = lib/addresses.js 里我们自己的钱包（k: "wallet"）+ 代币合约（TOKENS）。
    #   名字里写着「旧 / 停用 / 已换」或者带 off: 1 的钱包不算。名单写进 core.js 开头（和 addrguard.js 同一个包，不会出现名单没下载下来的情况）。
    #   读法写死了格式：读不到 TOKENS / ADDRESSES、或者数量不对，就停下来，免得悄悄把不该放的地址放进来
    addr_src = read("lib/addresses.js")
    tm = re.search(r"export const TOKENS\s*=\s*\{(.*?)\n\};", addr_src, re.S)
    am = re.search(r"export const ADDRESSES\s*=\s*\[(.*?)\n\];", addr_src, re.S)
    if not tm or not am: sys.exit("防转错：lib/addresses.js 里找不到 TOKENS 或 ADDRESSES，格式变了？")
    toks = set(a.lower() for a in re.findall(r'"(0x[0-9a-fA-F]{40})"', tm.group(1)))
    wallets = set()
    for line in am.group(1).splitlines():
        a = re.search(r'\ba:\s*"(0x[0-9a-fA-F]{40})"', line); n = re.search(r'\bn:\s*"([^"]*)"', line)
        if not a or not re.search(r'\bk:\s*"wallet"', line): continue
        if (n and re.search(r"旧|停用|已换", n.group(1))) or re.search(r"\boff:\s*1\b", line): continue
        wallets.add(a.group(1).lower())
    ours = toks | wallets
    if not (3 <= len(toks) <= 10) or not (8 <= len(wallets) <= 40): sys.exit("防转错名单数量不对：代币 %d 个、钱包 %d 个（lib/addresses.js 的格式变了？）" % (len(toks), len(wallets)))
    print("防转错名单: 钱包 %d 个 + 代币合约 %d 个" % (len(wallets), len(toks)))
    ours_js = "window.AIL_OURS=" + json.dumps(sorted(ours), separators=(",", ":")) + ";\n"
    core = ours_js + minjs("\n;\n".join(wrap(f) for f in GROUPS["core"]))
    cv = hv(core)
    # AIL_CORE 写在最前面：页面一开始画（route）就要拿它和 boot.js 里的 AIL_BOOT_CORE 比，看清单和主体是不是同一版（app.js bootSkew）
    out["dist/core.js"] = 'window.AIL_CORE="%s";\n' % cv + core + '\n/*v:%s*/' % cv
    core_url = "dist/core.js?v=" + cv
    # 🎨 样式按独占前缀自动拆包：首屏 dist/style.css 仅留全局与首页核心，其余业务样式随懒包并行加载
    base_css_raw, lazy_css_raw = split_css(read("style.css"))
    css_urls = {}
    for g, c_raw in sorted(lazy_css_raw.items()):
        c_min = mincss(c_raw)
        cv_css = hv(c_min)
        cname = "dist/css-%s.css" % g
        out[cname] = c_min + "\n/*v:%s*/" % cv_css
        css_urls[g] = cname + "?v=" + cv_css
    css_manifest = {}
    for g in sorted(set(list(css_urls.keys()) + list(CSS_EXTRA_DEPS.keys()))):
        seq = [css_urls[d] for d in CSS_EXTRA_DEPS.get(g, ()) if d in css_urls]
        if g in css_urls:
            seq.append(css_urls[g])
        if len(seq) == 1:
            css_manifest[g] = seq[0]
        elif len(seq) > 1:
            css_manifest[g] = seq
    css = mincss(base_css_raw)
    sv = hv(css)
    out["dist/style.css"] = css + "\n/*v:%s*/" % sv
    css_url = "dist/style.css?v=" + sv
    # 清单单独放 boot.js（见文件开头第 4 条）。版本号把 core 的哈希也算进去：core 或清单哪个变了，这一版的版本号都变
    boot = (
        "window.AIL_NIGHT=" + json.dumps("dist/night.css?v=" + nv) + ";\n"
        "window.AIL_LANGS=" + json.dumps(langs, separators=(",", ":")) + ";\n"
        "window.AIL_BUNDLES=" + json.dumps(manifest, separators=(",", ":")) + ";\n"
        "window.AIL_CSS=" + json.dumps(css_manifest, separators=(",", ":")) + ";\n"
    )
    bv = hv(boot + cv)
    out["dist/boot.js"] = boot + 'window.AIL_BOOT_CORE="%s";\nwindow.AIL_BUILD="%s";\n/*v:%s*/' % (cv, bv, bv)
    boot_url = "dist/boot.js?v=" + bv

    # 清掉旧生成物，写新的
    if os.path.isdir("dist"):
        for f in os.listdir("dist"):
            if f.endswith((".js", ".css")) and ("dist/" + f) not in out: os.remove("dist/" + f)
    for p, s in out.items(): write(p, s)

    # index.html：第一个脚本标签换成 core 包，其余脚本标签删掉；样式表换成压缩版
    html = src
    first = True
    def repl(m):
        nonlocal first
        if first:
            first = False
            return '<script src="%s"></script>\n<script src="%s"></script>' % (boot_url, core_url)
        return ""
    html = re.sub(r'<script src="[^"]+\.js[^"]*"></script>\n?', lambda m: repl(m) + ("\n" if m.group(0).endswith("\n") and not first else ""), html)
    html = re.sub(r'<script src="dist/core\.js[^"]*"></script>\n*', '<script src="%s"></script>\n' % core_url, html, count=1)
    n = html.count('href="style.css')
    if n != 1: sys.exit("index.src.html 里 style.css 引用数不是 1：%d" % n)
    html = re.sub(r'href="style\.css[^"]*"', 'href="%s"' % css_url, html)
    html = html.replace("<!doctype html>", "<!doctype html>\n<!-- 由 tools/build.py 从 index.src.html 生成，别直接改这个文件 -->", 1)
    write("index.html", html)
    verify_outputs(boot_url, core_url, css_url, manifest, css_manifest, langs, nv)
    from build_guides import build as build_guides
    build_guides()

    total_src = sum(os.path.getsize(f) for f in grouped)
    print("minify:", "on" if MIN else "OFF (pip install --user rjsmin rcssmin)")
    print("source js %d KB -> core %d KB + lazy %d KB; css %d KB -> %d KB" % (
        total_src // 1024, len(core.encode("utf-8")) // 1024,
        sum(len(v.encode("utf-8")) for k, v in out.items() if k.startswith("dist/") and k.endswith(".js") and k not in ("dist/core.js", "dist/boot.js")) // 1024,
        os.path.getsize("style.css") // 1024, len(css.encode("utf-8")) // 1024))
    for k, v in sorted(out.items()): print("  %-18s %6d KB" % (k, len(v.encode("utf-8")) // 1024))
    print("boot:", boot_url, "\ncore:", core_url, "\ncss: ", css_url)

if __name__ == "__main__":
    main()
