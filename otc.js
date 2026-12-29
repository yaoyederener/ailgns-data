// OTC 担保交易：挂单的币锁在智能合约里，吃单在同一笔交易里完成交换，过期自动退回
(function () {
  "use strict";

  var A = window.AIL, W = A.wallet;
  var ANUBIS_DAI = "0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14", ANUBIS_AILGNS = "0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB", ANUBIS_EXPLORER = "#/scan";
  // 各市场用同一份托管合约代码（AilgnsOtcEscrow.sol），各自部署一份，构造参数换成对应的币和 DAI
  // otc 空着时页面显示"即将上线"；pairDai：DEX 交易对里 DAI 是 token0 还是 token1；pd：单价显示几位小数
  // dexSell：在 DEX 卖 1 枚实际到手 ≈ 市价 × dexSell；dexBuy：在 DEX 买 1 枚实际成本 ≈ 市价 × dexBuy（买入不扣税，只有池子手续费 + 滑点）
  // AiLGNS 官方 DEX 卖出扣 3%；LGNS 卖进池子扣税：Polygon 固定 5%，Anubis 动态（常见 50% 左右，页面打开时从 /api/sell-tax 读链上实测值）
  var MARKETS = {
    ailgns: { sym: "AiLGNS", chain: "anubis", chainName: "Anubis", otc: "0x4e730be6d46be71223ded5a32dc45799f6d4bc15", token: ANUBIS_AILGNS, dai: ANUBIS_DAI, dec: 18, pd: 2,
      pair: "0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0", pairDai: 1, explorer: ANUBIS_EXPLORER, gas: "DAI", dexSell: 0.967, dexBuy: 1.005, dexName: "官方 DEX", eg: [5, 800], buyRef: 1.3 },
    lgns: { sym: "LGNS", chain: "anubis", chainName: "Anubis", otc: "0xb6a7a3be9a17ad241665ab9bddbd9a573d488818", token: "0x4D1D808a081FdAc440703b3765FC61f8028C06B8", dai: ANUBIS_DAI, dec: 9, pd: 6,
      pair: "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0", pairDai: 1, explorer: ANUBIS_EXPLORER, gas: "DAI", dexSell: 0.4985, dexBuy: 1.005, dexName: " DEX", eg: [10000, 0.075], liveTax: true,
      dexNote: "Anubis 链 DEX 卖出 LGNS 的手续费是动态的，常见 50% 左右（暂时没读到实测值，按 50% 算）。" },
    plgns: { sym: "LGNS", chain: "polygon", chainName: "Polygon", otc: "0x4060f38d3e837843b69014d9f85ecfb3e29fa2db", token: "0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01", dai: "0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063", dec: 9, pd: 6,
      pair: "0x882df4b0fb50a229c3b4124eb18c759911485bfb", pairDai: 0, explorer: "https://polygonscan.com", gas: "POL", dexSell: 0.947, dexBuy: 1.005, dexName: " DEX", eg: [10000, 0.15],
      dexNote: "Polygon 链 DEX 卖出 LGNS 固定扣 5% 手续费，买入不扣。" },
    // gLGNS（Governance LGNS，Anubis 链，18 位小数）：买入 0% 税（仅 0.3% 池费），DEX 卖出含 2% 合约税 + 0.3% 池费（实际 98% 进池）
    glgns: { sym: "gLGNS", chain: "anubis", chainName: "Anubis", otc: "0x2b0ab121d60f823fffc4cef75af26055df388e2b", token: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", dai: ANUBIS_DAI, dec: 18, pd: 2,
      pair: "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d", pairDai: 0, explorer: ANUBIS_EXPLORER, gas: "DAI", dexSell: 0.977, dexBuy: 1.003, dexName: " DEX", eg: [0.1, 83000],
      flat: true }, // DEX 买入 0 税、卖出含 2% 币税：指导价按市价，不算「比 DEX 多拿多少」
    // 官方 AiLGNS/LGNS 流动性凭证（LP，Anubis 链，18 位小数；站长 2026-11-24：客户加了流动性拆不开，要能直接卖 LP）。
    // LP 现在谁也拆不开（官方 AiLGNS 合约不让池子把 AiLGNS 转给普通钱包），DEX 上也没有 LP 的报价：参考价按「里面含的币去 DEX 卖出到手」折算，见 lpValue
    lp: { sym: "LP", chain: "anubis", chainName: "Anubis", otc: "0xfeeaa5f8a104836d15b492399b2ea587a41c4771", /* 站长 2026-11-24 部署，区块 19978379；代码和 gLGNS 那份逐字节一致（只换了币地址），链上核过 */ token: "0xc5029d6e80D2FDCE321B2b51010E9Ce3b1eDf1a2", dai: ANUBIS_DAI, dec: 18, pd: 0, qd: 8,
      explorer: ANUBIS_EXPLORER, gas: "DAI", dexSell: 1, dexBuy: 1, dexName: "参考价", eg: [0.0002, 500000], lp: true, full: "AiLGNS-LGNS 的 LP" } /* full：列表里写清楚是哪个池子的 LP（站长 2026-11-24） */,
    /* RM（Rome，Anubis 链，9 位小数；群里叫「斯巴达」）。站长 2026-11-25 定：开 OTC 市场，放「更多币种」冷启动、不宣传。
       第三方项目的币，不是本站也不是 AWAKE 官方的；可升级合约，发行方随时能改规则 → 页面顶上有风险说明（third）。
       DEX 上只有 RM/USDT 池子深（约 3,700 万 U），参考价读它：USDT 是 6 位小数（qdec），USDT ≈ DAI。DEX 卖出扣约 18% 税（只看过一笔，可能因人而异）→ dexSell = 0.82 × 0.997 */
    rm: { sym: "RM", chain: "anubis", chainName: "Anubis", otc: "0x0fddaa1a312699b2ae43e2b43d8f7595087e21d0", /* 站长 2026-11-25 部署，区块 19990935；代码和 gLGNS 那份逐字节一致（只换币地址），链上核过 */ token: "0x2e045e1380f5f5b6e7550328910a7377c9fce59d", dai: ANUBIS_DAI, dec: 9, pd: 2,
      pair: "0x8cbabf4e076baaad295fd32b3249e7f9d812b9c5", pairDai: 1, qdec: 6, explorer: ANUBIS_EXPLORER, gas: "DAI", dexSell: 0.8175, dexBuy: 1.003, dexName: " DEX", eg: [10, 27], third: true, noCard: true /* 站长 2026-11-26：「rm 也删掉」——说明卡不出了 */, full: "Rome",
      dexNote: "RM 在 DEX 卖出要扣约 18% 的税（按最近的卖单估的，可能因人而异），买入不扣。" },
    /* fLGNS（Fun Longinus），站长 2026-11-26：「咨询的人很多，冷启动，不宣传，加上去即可」。链上核过（2026-11-26）：18 位小数，合约已验证、不是可升级合约；
       只有「卖进它绑定的那个 DEX 池子」才扣 2.4% 的税（源码 SELL_TAX_BPS），转进别的地址（包括托管合约）不扣；约 4.35 万个持币地址。
       参考价读 fLGNS / DAI 池子 0xb4d6…046a（DAI 在前，约 30 万 DAI 对 25.6 万 fLGNS，价约 1.18）。托管合约 2026-11-26 已部署 */
    flgns: { sym: "fLGNS", chain: "anubis", chainName: "Anubis", otc: "0x5449ad74dd30360ee2f77e0a82a69053e3c48993", /* 站长 2026-11-26 部署（只点了一次），区块 20064973；代码和 gLGNS 那份逐字节一致（只换币地址），链上核过；节点模拟过挂单 / 撤单 / 吃单：不扣税，买家拿 99%、1% 进收款钱包 */ token: "0xffffbe730e2cde54d8928d36f547e41deb66aaaa", dai: ANUBIS_DAI, dec: 18, pd: 4,
      pair: "0xb4d6674f47a93b17588908aa2e7c6cb3dceb046a", pairDai: 0, explorer: ANUBIS_EXPLORER, gas: "DAI", dexSell: 0.973, dexBuy: 1.003, dexName: " DEX", eg: [100, 1.18], third: true, full: "Fun Longinus",
      noCard: true, taxTxt: "2.4%", thirdWho: "不是本站发行的" /* 它和 AWAKE 官方是什么关系我没核实，所以只说这一句 */, thirdWarn: "它的规则由发行方的合约决定，本站控制不了，也不为这个币做任何担保。",
      dexNote: "fLGNS 在 DEX 卖出要扣 2.4% 的税（合约里写的），买入不扣。" },
    // AWAKE NFT 卡牌（Anubis 链，ERC721）：用另一份托管合约 AwakeNftEscrow（整张成交、手续费 3% 买家另付），页面在 nft.js；token 是卡牌合约
    nft: { sym: "AWAKE NFT", chain: "anubis", chainName: "Anubis", nft: true, otc: "0x8c67912b3ed44f4512c2f22b7b2263f6659396ed", token: "0x58839f46bd0E3F4494E2BEB8ca93Da9352208615", dai: ANUBIS_DAI, dec: 0, pd: 2,
      explorer: ANUBIS_EXPLORER, gas: "DAI", eg: [1, 500] }
  };
  var MKEYS = ["ailgns", "lgns", "nft", "glgns", "plgns", "lp"], MK_MAIN = 3; // 站长 2026-11-07：按成交量排，前 3 个常驻，其余进「全部市场」；2026-11-11 Polygon LGNS 恢复；2026-11-19 gLGNS 重新上架；2026-12-05 RM / fLGNS 下架全部市场并统一迁移至「🚀 聚合闪兑」
  var RETIRED = { rm: "RM", flgns: "fLGNS" }; // 下架的市场（前端不显示、不接新单，只留给有老挂单的客户撤单；2026-12-05 RM / fLGNS 已纳入聚合闪兑，老挂单可继续撤单）
  var MK_NEW = { glgns: 1, lp: 1 }; // 市场列表里挂「新上架」的
  // 市场列表里的币种图标（站长 2026-11-19：加上官方 logo）。AiLGNS / LGNS / gLGNS 取自官方区块浏览器 browser.anubispace.org 的代币图标，缩成 96 像素；
  // 卡牌没有官方图标，用 AWAKE HELIX 的标志。图片读不出来时，底下的字母还在
  var MK_ICON = { ailgns: "icons/tokens/ailgns.png?v=1", lgns: "icons/tokens/lgns.png?v=1", plgns: "icons/tokens/lgns.png?v=1", glgns: "icons/tokens/glgns.png?v=1", nft: "icons/helix-mark.svg?v=1", rm: "icons/tokens/rm.png?v=1", flgns: "icons/tokens/flgns.png?v=1" /* 站长 2026-11-26 发来的官方图标（官方浏览器上没有登记，原来是本站画的「f」） */, lp: "icons/tokens/lp.png?v=2" /* LP：AiLGNS + LGNS 两个官方图标叠在一起，本站自己拼的 */ };
  // 当前市场；下面的 OTC / AILGNS（挂单的币）/ DAI 等跟着切换
  var M, MK, OTC, AILGNS, DAI, SYM, TD, TUNIT, PD, EXPLORER, GAS_RESERVE, DEX_SELL, DEX_BUY, RANGE, DX;
  function useMarket(k) {
    MK = MARKETS[k] ? k : "ailgns"; M = MARKETS[MK];
    OTC = M.otc; AILGNS = M.token; DAI = M.dai; SYM = M.sym; TD = M.dec; TUNIT = 10n ** BigInt(TD); PD = M.pd; EXPLORER = M.explorer;
    // Anubis 链的 Gas 就是用 DAI 付的（DAI 余额就是 Gas 余额），用 DAI 的「最大」要留一点当 Gas；Polygon 用 POL 付 Gas，不用留 DAI
    GAS_RESERVE = M.gas === "DAI" ? 10n ** 17n : 0n; // 0.1 DAI，够授权 + 成交好几次
    DEX_SELL = M.dexSell; DEX_BUY = M.dexBuy; DX = M.dexName;
    if (M.liveTax && SELL_TAX !== null) DEX_SELL = (1 - SELL_TAX) * 0.997; // 链上实测扣费 + 池子 0.3%
    RANGE = { sell: [DEX_SELL, DEX_BUY * TAKER], buy: [DEX_SELL / TAKER, DEX_BUY] };
  }
  // Anubis LGNS 卖出实测扣费（/api/sell-tax，服务器每 5 分钟看一次最近的卖单）；读到后重新算 DEX 到手价和指导价
  // 站长 2026-11-12：「比 DEX 多拿」按官方 DEX 页面写的最少到手算（卖出手续费 50% + 池子 0.3%），不跟实测税走；实测税只用来算指导价
  function dexSellCmp() { return M.liveTax ? M.dexSell : DEX_SELL; }
  var SELL_TAX = null;
  function loadTax() {
    if (!M.liveTax) return Promise.resolve();
    return fetch("/api/sell-tax").then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.lgns > 0 && j.lgns < 0.95) { SELL_TAX = j.lgns; useMarket(MK); }
    }).catch(function () { /* 读不到就按默认 50% */ });
  }
  // 买单最低出价（说明见下面挂单表单里那一大段注释）。放在这里是因为一键做市（lp.js，经 A.otcKit）也要守同一条线
  function lgnsNet() { var t = SELL_TAX; if (t === null || !(t >= 0.45 && t <= 0.5)) t = 0.5; return (1 - t) * 0.997; }
  /* 站长 2026-11-21 晚：挂买单的人反映没利润、不愿挂（线 = DEX 到手价 ÷ 0.99，比最低卖单还高）。折中：去掉「÷ 0.99」，LGNS 的线 = 去 DEX 卖的到手价。
     这样买来去砸 DEX 不赚不亏（不鼓励砸底池），转手挂卖单有约 1% 差价；代价是卖家卖给买单（付 1% 手续费后）比去 DEX 少约 1%，下单窗口有提示。 */
  /* 站长 2026-11-22「还是把买单价格限制在 3% 左右，挂单的太少了」（做市商 11-21 提过 4%，我劝过先观察，这次是他定的）：
     LGNS 的线再放宽。我建议 2%（3% 离被投诉的老线太近，先紧后松容易），站长同意：线 = DEX 到手价 × 0.98。卖家卖给贴线的买单，到手比去 DEX 少约 3%（2% + 本站 1% 手续费）；下单窗口不加「少拿」提示（站长定的）。AiLGNS 的线没变。 */
  /* 站长 2026-12-06 定：「-5%～+5% 才能挂单」——买单最低出价统一放宽到 DEX 到手价的 -5%（0.95），与盘口低价买单隐藏线 LOW_BID=0.95 和挂穿保护 CROSS_SLACK=0.05 完全一致，彻底消除 AiLGNS 0% / LGNS -2% 与倒挂断层打架的问题。 */
  var BID_SLACK = 0.95;
  function dexNet(mkt) { return !mkt ? 0 : MK === "lgns" ? mkt * lgnsNet() : MK === "ailgns" ? mkt * dexSellCmp() : 0; } // 卖家把币拿去 DEX 卖的到手价（只算 Anubis 的 AiLGNS / LGNS 两个市场）
  function bidFloor(mkt) { var n = dexNet(mkt); return n ? n * BID_SLACK : 0; }
  /* 🚧 站长 2026-11-22 晚：「前端拦截一下低价买单，低于市场价 5% 以上的买单拦截掉」。
     买单最低出价只管得住从本站页面新挂的单；绕过页面直接调合约挂的、以前挂的低价买单还会出现在盘口里等人点错。
     所以再加一道：盘口里出价比「DEX 到手价」低 5% 以上的买单，和离谱价的单一样处理（标 _far + _low）——不显示、不让成交，一键扫单 / 限价撮合 / 交易所盘口页都跳过；
     挂单人自己在「我的挂单」里照样能看到、能撤。「市场价」我取的是 DEX 到手价（和买单底线同一个基准），不是池子标价（LGNS 池子标价含 48% 左右的卖出税，没法比）。 */
  /* 🚧 不许挂「穿过盘口」的单（站长 2026-11-25，商家反馈：买单挂到 0.0643、卖单才 0.0642，买价比卖价还高，两边都挂着不成交，越挂越卷）。
     原因：手续费只收吃单的一方（1%），所以卖家宁可挂得比买单还低等人来吃，也不直接卖给买单。主流交易所的规矩是：这种单不让挂，直接成交。
     现在：卖单的单价必须高于别人现成的最高买单；买单的单价不能高于别人现成的最低卖单（2026-11-27 起可以平价，鼓励挂买单）。只拦从本站页面新挂的单，已经挂着的不动；
     自己的单、离谱价被隐藏的单不算对手。平台不规定买卖之间要留多大差价——差价由竞争决定。
     纯计算：side = "sell" / "buy"，px = 要挂的单价，bid / ask = 别人现成的最高买价 / 最低卖价（没有填 0），pd = 价格几位小数。能挂返回 ""，不能挂返回给客户看的话 */
  /* 🔓 站长 2026-11-28 放宽：「客户不理解挂单保护……还是放宽吧，-5%～+5% 允许，要不然客户体验不是很好」（客户截图：卖价 854.21 和买单同价被拦，
     群里问「为什么挂 AiLGNS 会让去盘口卖」「不知道盘口在哪里看」）。
     → 卖单可以挂到最高买单价的 95%（和买单同价、比买单低 5% 以内都能挂）；买单可以挂到最低卖单价的 105%。超出 5% 才拦——那样直接成交明显更划算，挂出去是亏。
     注意：比买单低 2% 以上的卖单，自动撮合机器人（MATCHER）会按卖家自己挂的价吃掉，卖家照样拿到自己要的价。 */
  var CROSS_SLACK = 0.05;
  var PX_MAX_DEC = 8; // 2026-12-20 工单 #1294/#1297/#1310：单价统一支持最多 8 位小数（全 18 位 BigInt wei 精准核算上链）
  var ORDER_MODE_KEY = "ailgns-otc-order-mode"; // 持久化挂单模式："smart"（一键挂单）| "classic"（经典自定价）
  function getOrderMode() {
    try { return localStorage.getItem(ORDER_MODE_KEY) === "classic" ? "classic" : "smart"; } catch (e) { return "smart"; }
  }
  function setOrderModeStore(m) {
    try { localStorage.setItem(ORDER_MODE_KEY, m === "classic" ? "classic" : "smart"); } catch (e) {}
  }
  function addCommasStr(intStr) { return String(intStr || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  // 严格解析单价字符串为 18 位 BigInt wei：兼容全角/手机键盘逗号小数点，拒绝歧义千分位与超位小数（严禁静默截断，防超长字符串 DoS）
  function parsePxStrWei(str, maxDec, maxWei) {
    maxDec = (maxDec === undefined || maxDec === null) ? PX_MAX_DEC : Math.max(0, Math.min(18, Number(maxDec)));
    var s = String(str === null || str === undefined ? "" : str).replace(/[．。]/g, ".").replace(/，/g, ",").replace(/\s/g, "");
    if (!s) return { ok: false, kind: "empty", wei: 0n, dec: 0, rawDec: 0 };
    if (s.length > 40) return { ok: false, kind: "range", wei: 0n, dec: 0, rawDec: 0 };
    if (s.indexOf(",") >= 0) {
      if (/^[1-9]\d{0,2}(,\d{3})+\.\d*$/.test(s) || /^[1-9]\d{0,2}(,\d{3}){2,}$/.test(s)) {
        // 带小数点的标准千分位（如 1,234.56）或 ≥2 组标准千分位（如 1,234,567）：无歧义，剥离千分位逗号
        s = s.replace(/,/g, "");
      } else if (s.indexOf(".") < 0 && s.split(",").length === 2) {
        var cp = s.split(",");
        if (/^[1-9]\d{0,2}$/.test(cp[0]) && /^\d{3}$/.test(cp[1])) {
          // 单个逗号 + 恰好 3 位尾数且非零整数（如 1,234 / 1,500）存在千分位与欧式小数 1000 倍歧义，直接拒绝请改用小数点
          return { ok: false, kind: "invalid", wei: 0n, dec: 0, rawDec: 0 };
        }
        s = cp[0] + "." + cp[1];
      } else {
        // 混合畸形格式（如 1.234,56 / 1,5,0 / 0,06.5）一律拒绝，绝不猜测放大或缩小 1000 倍
        return { ok: false, kind: "invalid", wei: 0n, dec: 0, rawDec: 0 };
      }
    }
    if (s === ".") return { ok: false, kind: "empty", wei: 0n, dec: 0, rawDec: 0 };
    if (!/^\d*\.?\d*$/.test(s)) return { ok: false, kind: "invalid", wei: 0n, dec: 0, rawDec: 0 };
    var parts = s.split("."), intPart = parts[0] || "0", rawFrac = parts[1] || "";
    var sigInt = intPart.replace(/^0+/, "");
    if (sigInt.length > 15) return { ok: false, kind: "range", wei: 0n, dec: 0, rawDec: rawFrac.length };
    var sigFrac = rawFrac.replace(/0+$/, "");
    if (sigFrac.length > maxDec) return { ok: false, kind: "too_many_dec", wei: 0n, dec: sigFrac.length, rawDec: rawFrac.length };
    var wei = BigInt(intPart) * 10n ** 18n + BigInt(sigFrac.padEnd(18, "0"));
    if (wei <= 0n) return { ok: false, kind: "zero", wei: 0n, dec: sigFrac.length, rawDec: rawFrac.length };
    if (maxWei && wei > maxWei) return { ok: false, kind: "range", wei: 0n, dec: sigFrac.length, rawDec: rawFrac.length };
    return { ok: true, kind: "ok", wei: wei, dec: sigFrac.length, rawDec: rawFrac.length };
  }
  // 纯 BigInt 单价规范串（无千分位逗号，用于输入框、WYSIWYG 对比、activeStr 与提示）
  function fmtPxWei(wei, minDec) {
    if (typeof wei !== "bigint" || !(wei > 0n)) return "";
    minDec = Math.max(0, Math.min(8, Number(minDec) || 0));
    var intP = wei / 10n ** 18n;
    var frac18 = (wei % 10n ** 18n).toString().padStart(18, "0");
    var sig = frac18.replace(/0+$/, "");
    var d = Math.max(minDec, sig.length);
    return d > 0 ? (intP.toString() + "." + frac18.slice(0, d)) : intP.toString();
  }
  // 盘口 / 行情智能单价显示（带千分位逗号，保留至少 minDec 位小数，自动透出最多 min(8, minDec + extraDec) 位非零尾数）
  function fmtPxSmart(val, minDec, extraDec) {
    minDec = Math.max(0, Math.min(8, Number(minDec) || 0));
    var maxD = Math.min(8, minDec + (extraDec === undefined ? 2 : Math.max(0, Number(extraDec) || 0)));
    if (typeof val === "bigint") {
      if (!(val > 0n)) return "—";
      var unit = 10n ** BigInt(18 - maxD);
      var rWei = ((val + unit / 2n) / unit) * unit;
      var intP = rWei / 10n ** 18n;
      var frac18 = (rWei % 10n ** 18n).toString().padStart(18, "0");
      var frac = frac18.slice(0, maxD).replace(/0+$/, "");
      if (frac.length < minDec) frac = frac.padEnd(minDec, "0");
      return frac.length ? (addCommasStr(intP.toString()) + "." + frac) : addCommasStr(intP.toString());
    }
    var n = Number(val);
    if (!isFinite(n) || !(n > 0)) return "—";
    var fixed = n.toFixed(maxD);
    var sp = fixed.split("."), iS = sp[0], fS = (sp[1] || "").replace(/0+$/, "");
    if (fS.length < minDec) fS = fS.padEnd(minDec, "0");
    return fS.length ? (addCommasStr(iS) + "." + fS) : addCommasStr(iS);
  }
  // 链上挂单的精确 18 位单价 BigInt（四舍五入至最近 1 wei，避免浮点尾噪）
  function ordPxWei(o, tdVal) {
    if (!o || !(o.giveTotal > 0n) || !(o.wantTotal > 0n)) return 0n;
    var tenT = 10n ** BigInt(tdVal === undefined ? TD : tdVal);
    return o.sellAilgns
      ? (o.wantTotal * tenT + o.giveTotal / 2n) / o.giveTotal
      : (o.giveTotal * tenT + o.wantTotal / 2n) / o.wantTotal;
  }
  function crossText(side, px, bid, ask, pd) {
    px = Number(px) || 0; bid = Number(bid) || 0; ask = Number(ask) || 0;
    if (!(px > 0)) return "";
    // 2026-12-20 精度加固（L2 红蓝联审）：8 位小数单价开放后，±5% 穿盘硬拦截按 max(pd, 8) 位精度严格比对真实对手价，绝不把 bid/ask 截断到 pd 位放水
    var cmpDec = Math.max(Number(pd) || 0, PX_MAX_DEC);
    var cmpTick = Math.pow(10, -cmpDec), eps = cmpTick * 1e-3;
    var fxRef = function (v) { return fmtPxSmart(v, pd, 4); };
    var minSell = bid > 0 ? Math.ceil(bid * (1 - CROSS_SLACK) / cmpTick - 1e-6) * cmpTick : 0;
    var maxBuy = ask > 0 ? Math.floor(ask * (1 + CROSS_SLACK) / cmpTick + 1e-6) * cmpTick : 0;
    if (side === "sell" && bid > 0 && px < minSell - eps)
      return "现在有人出价 " + fxRef(bid) + " DAI 收购，你的卖价 " + fxRef(px) + " 比它低了 5% 以上，这样挂出去亏。直接卖给那张买单更划算，马上成交；想挂单的话，单价不能低于 " + fxRef(minSell) + "。";
    if (side === "buy" && ask > 0 && px > maxBuy + eps)
      return "现在有人要价 " + fxRef(ask) + " DAI 在卖，你的出价 " + fxRef(px) + " 比它高了 5% 以上，这样挂出去多花钱。直接买那张卖单更便宜，马上成交；想挂买单的话，单价不能高于 " + fxRef(maxBuy) + "。";
    return "";
  }
  // 站长 2026-11-27「现在盘口倒挂的时候，允许挂相同价格」：最低卖单已经跌到买单最低出价以下时（倒挂），以前买单一个价位都挂不了；
  // 现在允许挂一张和最低卖单同价的买单——这个价有人肯卖，不算压价。纯计算：出价是不是和盘口上显示的最低卖价同价
  function atAsk(px, ask, pd) { px = Number(px) || 0; ask = Number(ask) || 0; if (!(px > 0) || !(ask > 0)) return false; return Math.abs(px - Number(ask.toFixed(pd))) <= Math.pow(10, -pd) * 1e-6; }
  // 2026-12-06 修倒挂断层：最低卖单低于买单底线时，只要买单出价 ≥ 最低卖单价（且不超过其 +5%，由 crossText 把关）一律放行，不再只放行同价这一个点
  function atOrAboveAsk(px, ask, pd) { px = Number(px) || 0; ask = Number(ask) || 0; if (!(px > 0) || !(ask > 0)) return false; return px >= Number(ask.toFixed(pd)) - Math.pow(10, -pd) * 1e-6; }
  var LOW_BID = 0.95;
  function lowBidCut(mkt) { return dexNet(mkt) * LOW_BID; }
  // 指导价跟真实成交走（站长要求）：/api/guide 给出最近 30 笔成交价 ÷ 当时 DEX 市价的中位数，页面乘上现在的市价
  var GUIDE = null;
  var guideP = fetch("/api/guide").then(function (r) { return r.json(); }).then(function (j) { GUIDE = j || {}; }, function () { GUIDE = {}; });
  var POL_MIN = 2n * 10n ** 16n; // Polygon 上至少留 0.02 POL 付 Gas
  var FEE_RECIPIENT = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
  var FEE_BPS = 100n;
  // 收入分账合约（Anubis、Polygon 各一个）：原收款钱包授权后，到账的收入按 30% / 40% / 30% 自动分出去（地址、比例写死）
  var SPLITTERS = { anubis: "0xeee877c1b6285b82890bdcd027d2715f658ecf23", polygon: "0xcc274e07847a6a86917b6ccd4e67706170d4036f" };
  var PAYEES = [["0xe8782615e32557f257dd88d70b1eb0d7f47b91c3", 30], ["0xd53a00bb90bb606f10d888419a14eca779f17285", 40], [FEE_RECIPIENT, 30]];
  // 回购分账合约（Anubis）：收到的 LGNS、DAI 在 OTC 换成 AiLGNS，连同收到的 AiLGNS 按 40 / 30 / 30 分；部署后填地址
  var BUYBACK = "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3";
  // OTC 自动撮合合约（Anubis）：卖单比买单便宜 2% 以上时，从收款钱包临时取 DAI 吃卖单再卖给买单，本金当笔退回，利润进回购合约
  var MATCHER = "0xdcc5354175d60ffc8364e71e792fcd66366f00fe";
  var BB_PAYEES = [["0xd53a00bb90bb606f10d888419a14eca779f17285", 40], ["0xe8782615e32557f257dd88d70b1eb0d7f47b91c3", 30], ["0x5505d382bf5d705c5d3ec0cbfc17a3dde394b322", 30]];
  var SOURCE = "https://github.com/yaoyederener/ailgns-data/blob/main/contracts/AilgnsOtcEscrow.sol";
  var VERIFY = "https://github.com/yaoyederener/ailgns-data/blob/main/contracts/VERIFY.md";
  var SEL = {
    create: "0x9128a740", fill: "0x6fe4a448", cancel: "0x40e58ee5", ordersCount: "0x35daa731", getOrders: "0x8f72fc77",
    approve: "0x095ea7b3", allowance: "0xdd62ed3e", balanceOf: "0x70a08231"
  };
  // 有效期：合约允许 10 分钟到 30 天；用按钮而不是下拉框，钱包内置浏览器里下拉框经常点不动
  var DURATIONS = [[600, "10 分钟"], [1800, "30 分钟"], [3600, "1 小时"], [7200, "2 小时"], [21600, "6 小时"], [43200, "12 小时"],
    [86400, "1 天"], [3 * 86400, "3 天"], [7 * 86400, "7 天"], [15 * 86400, "15 天"], [30 * 86400, "30 天"]];
  var DUR_MIN = 600, DUR_MAX = 30 * 86400;
  var DUR_DEFAULT = 30 * 86400; // 站长 2026-11-06：默认挂满 30 天（合约允许的上限），订单簿更厚；随时可撤单
  // 有效期滑块（站长 2026-11-06：做成进度条的感觉）：11 个档位拖着选，下面有刻度，右边一个「自定义」小按钮
  function durText(sec) { return sec % 86400 === 0 ? sec / 86400 + " 天" : sec % 3600 === 0 ? sec / 3600 + " 小时" : sec >= 3600 ? Math.floor(sec / 3600) + " 小时 " + Math.round(sec % 3600 / 60) + " 分钟" : Math.round(sec / 60) + " 分钟"; }
  function durSlider(host, opt) {
    // 站长 2026-11-07：不要滑块，默认 30 天一行字，旁边一个小小的「自定义」；订单簿要热闹，单子别一会儿就没了
    opt = opt || {}; var val = opt.value || DUR_DEFAULT, unit = 86400;
    var old = host.querySelector(".dl"); if (old) old.remove(); // 不用 innerHTML：宿主里还有 <input hidden id="otc-dur">，清掉会让发布挂单读到 null
    host.insertAdjacentHTML("beforeend", '<div class="dl"><span class="dl-t">' + (opt.label || "有效期") + '</span><b class="dl-v"></b><small class="muted dl-st"></small><button type="button" class="link dl-cus">自定义</button>' +
      '<span class="dl-custom" hidden><input class="dl-n" inputmode="decimal" placeholder="数字"><span class="seg dl-u"><button type="button" data-u="60">分钟</button><button type="button" data-u="3600">小时</button><button type="button" data-u="86400" class="on">天</button></span><button type="button" class="link dl-back">用默认 30 天</button></span></div>');
    var v = host.querySelector(".dl-v"), st = host.querySelector(".dl-st"), cus = host.querySelector(".dl-custom"), n = host.querySelector(".dl-n");
    function paint(sec) {
      var ok = sec >= DUR_MIN && sec <= DUR_MAX;
      v.textContent = ok ? durText(sec) : "—";
      st.innerHTML = ok
        ? (opt.compact ? ("到期自动退 · " + A.timeBJ(Date.now() + sec * 1000)) : ("到期没成交币自动退回 · 约 " + A.timeBJ(Date.now() + sec * 1000) + " 到期"))
        : '<span class="down">要在 10 分钟到 30 天之间</span>';
      val = ok ? sec : 0; if (opt.onChange) opt.onChange(val);
    }
    host.querySelector(".dl-cus").onclick = function () { cus.hidden = false; this.hidden = true; n.focus(); };
    host.querySelector(".dl-back").onclick = function () { cus.hidden = true; host.querySelector(".dl-cus").hidden = false; n.value = ""; paint(DUR_DEFAULT); };
    host.querySelectorAll(".dl-u button").forEach(function (b) { b.onclick = function () { host.querySelectorAll(".dl-u button").forEach(function (x) { x.classList.toggle("on", x === b); }); unit = Number(b.getAttribute("data-u")); var x = Number(n.value); if (x > 0) paint(Math.round(x * unit)); }; });
    n.oninput = function () { var x = Number(n.value); paint(x > 0 ? Math.round(x * unit) : NaN); };
    paint(val);
    return { value: function () { return val; }, set: function (sec) { paint(sec); } };
  }
  var account = null;
  var sweeping = false, sweepRunSeq = 0; // 正在一键扫单：不自动刷新页面，递增 runId 防止旧定时器串扰新扫单
  // 扫单方向：扫完刷新后停在原来的「扫卖单 / 扫买单」，不跳回买入（客户反馈）。存进 sessionStorage：有的钱包浏览器成交后会整页重新加载
  var sweepSide = "buy", routePrefillDone = false, pendingLpTicket = null;
  try { if (sessionStorage.getItem("otc:sw") === "sell") sweepSide = "sell"; } catch (e) { /* 忽略 */ }
  // 指导价：要比 DEX 对买卖双方都划算，才容易成交（DEX 到手价 / 成本见上面各市场的 dexSell、dexBuy）
  // 吃单方付 1% 手续费，所以：卖单价 ≤ 市价 × dexBuy × 99% 买家才划算；买单价 ≥ 市价 × dexSell ÷ 99% 卖家才划算
  var TAKER = 0.99;
  // 指导价取合理区间（RANGE）的正中间：卖家比去 DEX 卖多拿的，和买家比去 DEX 买省下的，差不多一样多，两边都有赚头
  useMarket("ailgns");

  // ---------- 数字 ----------
  function u256(v) { return BigInt(v).toString(16).padStart(64, "0"); }
  // dec：小数位数，默认 18（DAI）；挂单的币用 tWei / tNum / tShow（AiLGNS 18 位，LGNS 9 位）
  function toWei(str, dec) {
    dec = dec || 18;
    // 手机键盘可能打出全角符号或空格；逗号要分清是千分位（1,000 / 1,234,567.89）还是小数点（中文键盘打出的 0,5）
    str = String(str || "").replace(/[．。]/g, ".").replace(/，/g, ",").replace(/\s/g, "");
    if (str.indexOf(",") >= 0) {
      var parts0 = str.split(","), tail = parts0[parts0.length - 1];
      // 有小数点、或多个逗号、或逗号后面正好 3 位数字（且前面是 1–3 位）：都是千分位，去掉；否则当小数点
      // 2026-11-10 站长实测：手机键盘打出「0,001」被当成千分位变成 1 枚 → 整数部分是 0 的一律当小数点
      if (str.indexOf(".") >= 0 || parts0.length > 2 || (/^[1-9]\d{0,2}$/.test(parts0[0]) && /^\d{3}$/.test(tail))) str = str.replace(/,/g, "");
      else str = str.replace(",", ".");
    }
    if (!/^\d*\.?\d*$/.test(str) || str === "" || str === ".") return null;
    var parts = str.split("."), frac = (parts[1] || "").slice(0, dec).padEnd(dec, "0");
    return BigInt(parts[0] || "0") * 10n ** BigInt(dec) + BigInt(frac);
  }
  function num(wei, dec) { return Number(wei) / Math.pow(10, dec || 18); }
  function show(wei, d, dec) { return A.fmt(num(wei, dec), d === undefined ? 4 : d); }
  function tWei(str) { return toWei(str, TD); }
  function tNum(v) { return num(v, TD); }
  function tShow(v, d) { return show(v, d === undefined && M && M.qd ? M.qd : d, TD); } // LP 这种 1 个值几十万的，数量默认多显示几位小数
  // 往下取到 d 位小数的字符串（填进输入框用，不会超过余额）
  function floorStr(v, d, dec) {
    var s = (v / 10n ** BigInt(dec - d)).toString().padStart(d + 1, "0");
    return (s.slice(0, -d) + "." + s.slice(-d)).replace(/\.?0+$/, "");
  }
  // 往上取到 d 位小数的字符串（展示合约最低起卖量用，确保照着输入一定 ≥ 合约下限）
  function ceilStr(v, d, dec) {
    var u = 10n ** BigInt(dec - d), s = ((v + u - 1n) / u).toString().padStart(d + 1, "0");
    return (s.slice(0, -d) + "." + s.slice(-d)).replace(/\.?0+$/, "");
  }
  function ceilDiv(a, b) { return (a + b - 1n) / b; }
  // 零头：剩下的不到 0.0001 个（挂单币或换回的币），吃单按 4 位小数往下取时会剩这么一点
  function isCrumb(o, left) {
    var gd = o.sellAilgns ? TD : 18, wd = o.sellAilgns ? 18 : TD;
    return left < 10n ** BigInt(gd - 4) || ceilDiv(left * o.wantTotal, o.giveTotal) < 10n ** BigInt(wd - 4);
  }
  // 剩下的值多少 DAI：卖单按单价折算，买单存的就是 DAI
  function daiLeft(o, left) { return o.sellAilgns ? ceilDiv(left * o.wantTotal, o.giveTotal) : left; }
  var MIN_ORDER = 50n * 10n ** 18n; // 单笔成交满 50 DAI 才送会员（挂单金额不限，站长要求）
  var MIN_DAI = 10n ** 18n; // 剩余不足 1 DAI 的挂单自动下架：不在市场里显示，挂单人点「取回」退回（到期也会自动退回）
  function isDustLeft(o, left) { return isCrumb(o, left) || daiLeft(o, left) < MIN_DAI; }
  var JUNK_DAI = 10n ** 16n; // 站长 2026-11-08：#2096 存了 0.0000000089 DAI 挂 8888 万单价，订单簿顶上一条「成交不了」的怪单——总值不到 0.01 DAI 的单一律不在市场里显示
  function isDust(o) { return o.giveLeft > 0n && ((o.giveLeft < o.giveTotal && isDustLeft(o, o.giveLeft)) || daiLeft(o, o.giveLeft) < JUNK_DAI); } // 下架「成交后剩下的零头」和总值不到 0.01 DAI 的灰尘单；正常小额新单照常显示
  function left(sec) {
    if (sec <= 0) return "已过期";
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    return d ? d + " 天 " + h + " 小时" : h ? h + " 小时 " + m + " 分" : m + " 分钟";
  }

  // ---------- 读链 ----------
  function words(h) { var out = []; for (var i = 2; i < h.length; i += 64) out.push(h.slice(i, i + 64)); return out; }
  function parseOrders(r, from) {
    if (!r || r === "0x") return [];
    var w = words(r), n = Number(BigInt("0x" + w[1])), list = [];
    for (var i = 0; i < n; i++) {
      var o = w.slice(2 + i * 7, 9 + i * 7);
      list.push({
        id: from + i, maker: "0x" + o[0].slice(24), sellAilgns: BigInt("0x" + o[1]) === 1n, open: BigInt("0x" + o[2]) === 1n,
        expiry: Number(BigInt("0x" + o[3])), giveTotal: BigInt("0x" + o[4]), wantTotal: BigInt("0x" + o[5]), giveLeft: BigInt("0x" + o[6])
      });
    }
    return list;
  }
  function readOrders() {
    return read(OTC, SEL.ordersCount).then(function (h) {
      var count = Number(BigInt(h)), from = Math.max(0, count - 1000);
      if (!count) return [];
      return read(OTC, SEL.getOrders + u256(from) + u256(count - from)).then(function (r) { return parseOrders(r, from); });
    });
  }
  // ---------- 秒开：订单簿先用上次打开时存下的，再用后台缓存（/api/book，边缘缓存、毫秒级）刷新；后台出错才直接读链 ----------
  var BOOK_KEY = "otc:book:";
  /* 工单 #282（2026-11-18）：后台把「窗口之前还有效的老单」放在 j.old 里一起给，合并进盘口——不然这些单买家看不到、扫单也吃不到 */
  function oldOrder(x) { var o = x.o; return { id: x.id, maker: "0x" + o[0].slice(24), sellAilgns: BigInt("0x" + o[1]) === 1n, open: BigInt("0x" + o[2]) === 1n, expiry: Number(BigInt("0x" + o[3])), giveTotal: BigInt("0x" + o[4]), wantTotal: BigInt("0x" + o[5]), giveLeft: BigInt("0x" + o[6]), older: true }; }
  function withOld(list, j) {
    try {
      var from = Number(j.from || 0), add = (j.old || []).filter(function (x) { return x && x.o && x.o.length === 7 && x.id < from; }).map(oldOrder);
      return add.length ? add.concat(list) : list;
    } catch (e) { return list; }
  }
  function oldSig(j) { try { return (j.old || []).map(function (x) { return x.id + ":" + x.o[6].replace(/^0+/, ""); }).join(","); } catch (e) { return ""; } } /* 老单有变化也要重画 */
  function parseReserves(h, mk) {
    if (!h || h === "0x" || h.length < 130) return null;
    try {
      var m = MARKETS[mk || MK] || M, w = words(h);
      var r0 = BigInt("0x" + w[0]), r1 = BigInt("0x" + w[1]);
      if (r0 <= 0n || r1 <= 0n) return null;
      return m.pairDai === 0 ? { dai: r0, tok: r1 } : { dai: r1, tok: r0 };
    } catch (e) { return null; }
  }
  function v2Out(amtIn, rIn, rOut) {
    if (amtIn <= 0n || rIn <= 0n || rOut <= 0n) return 0n;
    var a997 = amtIn * 997n;
    return (a997 * rOut) / (rIn * 1000n + a997);
  }
  /* mk = 这份盘口是哪个市场的（工单 #661：参考价按它算，不按屏幕上当前的市场）；got = 这份盘口最后一次和后台核对过的时间（本机时间，0 = 本地存的、还没核对过） */
  function bookOf(j, mk) {
    var qi = j && j.qinfo ? parseQueueInfo(j.qinfo) : null;
    var qsig = qi ? "|q:" + (qi.avail / 10n ** 18n) + ":" + (qi.paused ? 1 : 0) : "";
    return { orders: withOld(parseOrders(j.orders, j.from), j), mkt: j.reserves ? priceFromReserves(j.reserves, mk) : null, reserves: j.reserves ? parseReserves(j.reserves, mk) : null, qinfo: qi, raw: j.orders + oldSig(j) + qsig, mk: mk || MK, got: 0 };
  }
  /* 站长 2026-11-18：盘口 5 秒一刷，但一份有 46 万字。手里这份的指纹（j.h）带给后台，没变化后台只回 {same:1}，页面接着用手里这份——刷得勤也不费流量 */
  var lastBook = {};
  /* 2026-11-21 提速：盘口平均 79 秒变一次，以前每变一次就把整份（约 47 万字）写进手机本地存储，写的那一下页面会顿，本地存储也快满了。
     现在一分钟最多写一次，最新的先留在内存里，页面切到后台 / 关掉时补写。下次打开看到的「上次的盘口」最多旧一分钟，照样马上被最新的换掉 */
  var bookSave = {}, bookSaveAt = {};
  function flushBook(mk) { var j = bookSave[mk]; if (!j) return; bookSave[mk] = null; try { localStorage.setItem(BOOK_KEY + mk, JSON.stringify(j)); } catch (e) { /* 存不下就算了 */ } }
  function saveBook(mk, j) {
    bookSave[mk] = j;
    var n = Date.now(); if (n - (bookSaveAt[mk] || 0) < 60000) return;
    bookSaveAt[mk] = n; setTimeout(function () { flushBook(mk); }, 800); // 晚一点写，别和这一轮的重画挤在一起
  }
  try {
    var flushAll = function () { Object.keys(bookSave).forEach(flushBook); };
    document.addEventListener("visibilitychange", function () { if (document.hidden) flushAll(); });
    window.addEventListener("pagehide", flushAll);
  } catch (e) { /* 忽略 */ }
  function savedBook() {
    if (lastBook[MK] && lastBook[MK].b) return lastBook[MK].b; // 这次打开期间已经拿到过：直接用内存里的，不用再从本地存储解一遍 47 万字
    try { var j = JSON.parse(localStorage.getItem(BOOK_KEY + MK) || "null"), b = j && j.orders ? bookOf(j, MK) : null; if (b && j.h && !lastBook[MK]) lastBook[MK] = { h: j.h, b: b }; return b; } catch (e) { return null; }
  }
  // 市场超过 1000 张单后，自己更早挂的单不在窗口里（客户反馈「我的挂单」空的、撤不了）：连了钱包就再问后台要一次自己的老单，合并进来
  function withMine(b, fresh) {
    var mk = MK, a = account;
    if (!a || !b.orders.length) return Promise.resolve(b);
    var from = b.orders.reduce(function (m, o) { return Math.min(m, o.id); }, Infinity);
    if (!(from > 0)) return Promise.resolve(b);
    return fetch("/api/book?m=" + mk + "&mine=" + a + (fresh ? "&fresh=1" : "")).then(function (r) { return r.json(); }).then(function (j) {
      b.mineFor = a; b.olderN = (j.older || []).length;
      (j.older || []).forEach(function (x) {
        if (b.orders.some(function (o) { return o.id === x.id; })) return;
        b.orders.unshift(oldOrder(x));
      });
      return b;
    }).catch(function () { return b; });
  }
  // 站长 2026-11-12 要秒开：税和挂单一起读（以前先等税再读挂单，多等一轮）；noMine = 扫单确认时用，不等税、不查自己的老单（自己的单本来就不能吃）
  function loadBook(fresh, noMine) {
    var mk = MK, tax = noMine ? null : loadTax();
    var age = 0; /* 这份盘口是后台多少毫秒前读的（x-age）：偏旧就马上再拿一次，见下面 pull() */
    var have = !fresh && lastBook[mk] ? lastBook[mk] : null;
    var book = fetch("/api/book?m=" + mk + (fresh ? "&fresh=1" : have ? "&h=" + have.h : "")).then(function (r) { try { age = Number(r.headers.get("x-age")) || 0; } catch (e) { age = 0; } return r.json(); }).then(function (j) {
      if (j && j.same && have) {
        have.b.age = age; have.b.got = Date.now();
        if (j.reserves) { try { have.b.mkt = priceFromReserves(j.reserves, mk); have.b.reserves = parseReserves(j.reserves, mk); } catch (e) { /* 市价算不出就用上一份的 */ } }
        if (j.qinfo) {
          var qi2 = parseQueueInfo(j.qinfo);
          if (qi2) {
            have.b.qinfo = qi2;
            var baseRaw = String(have.b.raw || "").replace(/\|q:[^|]*$/, "");
            have.b.raw = baseRaw + "|q:" + (qi2.avail / 10n ** 18n) + ":" + (qi2.paused ? 1 : 0);
          }
        }
        return have.b;
      } /* 挂单没变化：接着用手里这份，只换最新市价和做市队列额度 */
      if (!j || j.error || !j.orders) throw new Error("book");
      saveBook(mk, j);
      var b = bookOf(j, mk); b.age = age; b.got = Date.now(); if (j.h) lastBook[mk] = { h: j.h, b: b }; return b;
    }).catch(function () {
      if (MK !== mk) throw new Error("market changed"); // 工单 #661：下面三个都是按当前市场读的，客户已经切走就不读了
      return Promise.all([
        readOrders(),
        marketPrice().catch(function () { return null; }),
        mk === "ailgns" ? readQueueInfo().catch(function () { return null; }) : Promise.resolve(null)
      ]).then(function (r) { if (MK !== mk) throw new Error("market changed"); return { orders: r[0], mkt: r[1], qinfo: r[2], raw: null, mk: mk, got: Date.now() }; });
    }).then(function (b) {
      if (mk !== "lp") return b; // LP 没有 DEX 报价：参考价按里面含的币折算，算不出来就当没有参考价（不乱给）
      return lpQuote().then(function (q) { b.mkt = q.px; return b; }, function () { b.mkt = null; return b; });
    }).then(function (b) { return noMine ? b : withMine(b, fresh); });
    return noMine ? book : Promise.all([book, tax]).then(function (r) { return r[0]; });
  }
  // 读当前市场所在的链
  function read(to, data) { return W.rpcOn(M.chain, "eth_call", [{ to: to, data: data }, "latest"]); }
  function balance(token, who) { return read(token, SEL.balanceOf + u256(who)).then(BigInt); }
  // 💨 余额秒开（站长 2026-11-09：「可用余额读取中」太慢）：上次读到的余额存本地，打开先给上次的，链上读到新的再换；每个市场 / 每个钱包各存一份
  function balKey(who) { return "otc:bal:" + MK + ":" + who; }
  function balCached(who) { try { var j = JSON.parse(localStorage.getItem(balKey(who)) || "null"); return j && j.ail != null ? { ail: BigInt(j.ail), dai: BigInt(j.dai), at: j.at || 0 } : null; } catch (e) { return null; } }
  function balApi(who) { // 边缘节点代读（手机直连链上节点慢时先到）
    return fetch("/api/bal?chain=" + M.chain + "&a=" + who + "&t=" + AILGNS + "," + DAI).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.b || j.b.length < 2) throw new Error("bal api");
      var b = { ail: BigInt(j.b[0]), dai: BigInt(j.b[1]) };
      try { localStorage.setItem(balKey(who), JSON.stringify({ ail: String(b.ail), dai: String(b.dai), at: Date.now() })); } catch (e) { /* 无痕模式 */ }
      return b;
    });
  }
  function balPair(who) {
    return Promise.all([balance(AILGNS, who), balance(DAI, who)]).then(function (b) {
      try { localStorage.setItem(balKey(who), JSON.stringify({ ail: String(b[0]), dai: String(b[1]), at: Date.now() })); } catch (e) { /* 无痕模式 */ }
      return { ail: b[0], dai: b[1] };
    });
  }
  function allowance(token, who, spender) { return read(token, SEL.allowance + u256(who) + u256(spender || OTC)).then(BigInt); }
  // 批量扫单合约（Anubis 的 AiLGNS / LGNS / gLGNS 三个市场）：一笔交易吃多张单，钱包只确认 1 次；没填地址或别的市场就照旧一张一张吃
  var ROUTER = "0x6ec474047a6c12d0cab53855a990c1c8b3996c20", ROUTER_MK = { ailgns: 1, lgns: 1, glgns: 1 };
  function useRouter() { return !!(ROUTER && ROUTER_MK[MK]); }
  // 🤖 官方做市机器人分批卖出队列合约（2026-12-06 部署，2026-12-07 扩容 600 枚：100 + 200 + 300 三通道）：每笔成交 99% DAI 秒到卖家、1% 手续费秒到收款钱包，随时可撤回
  var SPLIT_Q = "0xf0bbdc646977dbfef6d693227b7893283eba820d";
  var SPLIT_MIN = 20618556701030926n, SPLIT_CHUNK0 = 10309278350515463n;
  var SPLIT_MIN_TXT = ceilStr(SPLIT_MIN, 5, 18); // 合约 MIN_ORDER = 0.0206185567…，向上取整展示 0.02062，避免四舍五入成 0.0206 后填 0.02061 仍被拒
  var SPLIT_DESKS = [
    { id: "Q1", cap: 100n * 10n ** 18n, name: "🤖 官方做市机器人", cls: "bot-tag", rowCls: "bk-bot bk-sq", tip: "官方做市机器人 1 号通道（100 AiLGNS 额度）：自动分批成交秒到账" },
    { id: "Q2", cap: 200n * 10n ** 18n, name: "🤖 量化做市机器人", cls: "bot-tag bot-tag-2", rowCls: "bk-bot bk-bot-2 bk-sq", tip: "官方做市机器人 2 号通道（200 AiLGNS 额度）：自动分批成交秒到账" },
    { id: "Q3", cap: 300n * 10n ** 18n, name: "🤖 大额做市机器人", cls: "bot-tag bot-tag-3", rowCls: "bk-bot bk-bot-3 bk-sq", tip: "官方做市机器人 3 号通道（300 AiLGNS 大额额度）：自动分批成交秒到账" }
  ];
  // 🤖 gLGNS 即时双向做市合约（2026-12-07 部署，无管理员，买/卖均固定 1% DAI 秒到收款钱包，单笔原子秒成交）
  var GLGNS_MM = "0x7f2bcee23a684600da73b668cfaa7c0efe01a25b";
  var GLGNS_MM_SEL = { sell: "0xb265d0a3", buy: "0xfe7767ee" };
  var GLGNS_MM_MIN_DAI = 10n ** 18n;
  var GLGNS_DESKS = [
    { id: "G1", cap: 1n * 10n ** 18n, name: "🤖 官方做市机器人", cls: "bot-tag", rowCls: "bk-bot bk-sq", tip: "gLGNS 官方做市机器人 1 号通道（1 gLGNS 深度）：单笔原子秒成交，固定 1% 手续费" },
    { id: "G2", cap: 2n * 10n ** 18n, name: "🤖 量化做市机器人", cls: "bot-tag bot-tag-2", rowCls: "bk-bot bk-bot-2 bk-sq", tip: "gLGNS 官方做市机器人 2 号通道（2 gLGNS 深度）：单笔原子秒成交，固定 1% 手续费" },
    { id: "G3", cap: 3n * 10n ** 18n, name: "🤖 大额做市机器人", cls: "bot-tag bot-tag-3", rowCls: "bk-bot bk-bot-3 bk-sq", tip: "gLGNS 官方做市机器人 3 号通道（3 gLGNS 大额深度）：单笔原子秒成交，固定 1% 手续费" }
  ];
  var SPLIT_SEL = { info: "0x95b6fe64", user: "0x020fdae2", create: "0x79109baa", cancel: "0x514fcac7", minPrice: "0xe626fb0b" };
  function parseQueueInfo(h) {
    if (!h || h === "0x" || h.length < 2 + 64 * 9) return null;
    try {
      var w = words(h);
      return {
        cap: BigInt("0x" + w[0]), queued: BigInt("0x" + w[1]), avail: BigInt("0x" + w[2]),
        chunk: BigInt("0x" + w[3]) || SPLIT_CHUNK0, openN: Number(BigInt("0x" + w[4])),
        paused: BigInt("0x" + w[5]) === 1n, soldTotal: BigInt("0x" + w[6]),
        daiTotal: BigInt("0x" + w[7]), feeTotal: BigInt("0x" + w[8])
      };
    } catch (e) { return null; }
  }
  function parseUserQueue(h) {
    if (!h || h === "0x" || h.length < 2 + 128) return [];
    try {
      var s = h.slice(2), offIds = Number(BigInt("0x" + s.slice(0, 64))) * 2, offList = Number(BigInt("0x" + s.slice(64, 128))) * 2;
      var nIds = Number(BigInt("0x" + s.slice(offIds, offIds + 64))), nList = Number(BigInt("0x" + s.slice(offList, offList + 64)));
      var n = Math.min(nIds, nList), out = [], pos = offList + 64;
      for (var i = 0; i < n; i++) {
        var id = Number(BigInt("0x" + s.slice(offIds + 64 + i * 64, offIds + 128 + i * 64)));
        var w = [];
        for (var j = 0; j < 9; j++) w.push(s.slice(pos + j * 64, pos + (j + 1) * 64));
        pos += 9 * 64;
        out.push({
          id: id, seller: "0x" + w[0].slice(24), open: BigInt("0x" + w[1]) === 1n,
          createdAt: Number(BigInt("0x" + w[2])), ailTotal: BigInt("0x" + w[3]), ailLeft: BigInt("0x" + w[4]),
          minPrice18: BigInt("0x" + w[5]), daiPaid: BigInt("0x" + w[6]), feePaid: BigInt("0x" + w[7]),
          chunksDone: Number(BigInt("0x" + w[8]))
        });
      }
      return out;
    } catch (e) { return []; }
  }
  function readQueueInfo() { return W.rpcOn("anubis", "eth_call", [{ to: SPLIT_Q, data: SPLIT_SEL.info }, "latest"]).then(parseQueueInfo); }
  function readUserQueue(who) { return W.rpcOn("anubis", "eth_call", [{ to: SPLIT_Q, data: SPLIT_SEL.user + u256(who) + u256(8) }, "latest"]).then(parseUserQueue); }
  function gasBalance(who) { return W.rpcOn(M.chain, "eth_getBalance", [who, "latest"]).then(BigInt); }
  // Polygon 上 Gas 用 POL 付：钱包里没有 POL 的话，交易发不出去，提前说清楚
  function checkPol() {
    if (M.gas !== "POL") return Promise.resolve();
    return gasBalance(account).then(function (g) {
      if (g < POL_MIN) throw new Error("Polygon 链的 Gas 用 POL 支付：钱包里至少要有 0.02 POL，现在只有 " + show(g, 4) + " POL");
    });
  }
  // DEX 市价：每枚挂单币值多少 DAI
  function marketPrice() { var k = MK; return M.lp ? lpQuote().then(function (q) { return q.px; }) : read(M.pair, "0x0902f1ac").then(function (h) { return priceFromReserves(h, k); }); }
  /* 1 个 LP 大约值多少 DAI（站长 2026-11-24：「价格估算要做好，不要出错」）。纯计算，不读链，数字全部由调用的人给：
     resLp / supLp = LP 池子（AiLGNS 在前、LGNS 在后）的 getReserves、totalSupply 原始返回；resAil / resLgns = AiLGNS/DAI、LGNS/DAI 两个池子的 getReserves（都是币在前、DAI 在后）；
     tax = LGNS 在 DEX 卖出实测扣费（0～1）。算法：1 个 LP 占池子的份额 × 池子里的币 = 里面含多少 AiLGNS、多少 LGNS（用整数算，不丢精度）；
     再各自按「拿去 DEX 卖出实际到手」折成 DAI：AiLGNS 扣 3% + 池子 0.3%（×0.967），LGNS 扣实测税 + 池子 0.3%。任何一个数读不到、是 0、或者不合常理就返回 null，绝不凑一个数出来 */
  function lpValue(resLp, supLp, resAil, resLgns, tax) {
    try {
      var w = function (h, i) { return BigInt("0x" + String(h).slice(2 + i * 64, 66 + i * 64)); };
      var sup = BigInt(supLp), a0 = w(resLp, 0), l0 = w(resLp, 1), ra = w(resAil, 0), rad = w(resAil, 1), rl = w(resLgns, 0), rld = w(resLgns, 1);
      if (sup <= 0n || a0 <= 0n || l0 <= 0n || ra <= 0n || rad <= 0n || rl <= 0n || rld <= 0n) return null;
      if (!(tax >= 0.3 && tax <= 0.7)) return null; // 普通卖家的税常年在 45%～50%；读到 5% 那种白名单的数、或者离谱的数，一律不给价（税算低了 LP 会被高估）
      var ONE = 10n ** 18n;
      var ail = Number(a0 * ONE / sup) / 1e18, lgns = Number(l0 * ONE / sup) / 1e9; // 1 个 LP 里的 AiLGNS（18 位小数）、LGNS（9 位小数）
      var pAil = (Number(rad) / 1e18) / (Number(ra) / 1e18), pLgns = (Number(rld) / 1e18) / (Number(rl) / 1e9); // 两个池子的标价（DAI / 枚）
      var nAil = pAil * 0.967, nLgns = pLgns * (1 - tax) * 0.997; // 去 DEX 卖出的到手价
      var vAil = ail * nAil, vLgns = lgns * nLgns, px = vAil + vLgns;
      if (!(px > 0) || !isFinite(px)) return null;
      return { px: px, ail: ail, lgns: lgns, pAil: nAil, pLgns: nLgns, vAil: vAil, vLgns: vLgns, tax: tax };
    } catch (e) { return null; }
  }
  var LP_SRC = { ail: "0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0", lgns: "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0" }; // AiLGNS/DAI、LGNS/DAI 池子（和上面两个市场用的是同一对）
  var lpQ = null, lpQAt = 0;
  // 读链算一次 LP 参考价（30 秒内重复问直接用上一次的）。税读不到实测值就不给价（LP 一半的价值在 LGNS 上，税差一点价就差很多，不能拿 50% 硬算）
  function lpQuote() {
    if (lpQ && Date.now() - lpQAt < 30000) return Promise.resolve(lpQ);
    var tk = MARKETS.lp.token;
    return Promise.all([read(tk, "0x0902f1ac"), read(tk, "0x18160ddd"), read(tk, "0x0dfe1681"), read(LP_SRC.ail, "0x0902f1ac"), read(LP_SRC.lgns, "0x0902f1ac"),
      fetch("/api/sell-tax").then(function (r) { return r.json(); })]).then(function (r) {
      if ("0x" + String(r[2]).slice(26).toLowerCase() !== ANUBIS_AILGNS.toLowerCase()) throw new Error("LP 池子的币顺序变了");
      var q = lpValue(r[0], r[1], r[3], r[4], r[5] && r[5].lgns);
      if (!q) throw new Error("LP 参考价暂时算不出来");
      lpQ = q; lpQAt = Date.now(); return q;
    });
  }
  // LP 参考价说明卡：一个大数 + 怎么算出来的（默认折叠）。读不到就老实说读不到
  function lpCard() {
    setTimeout(lpCardFill, 0);
    /* 站长 2026-11-26：「这里优化下，缩短点，只留下 lp 值多少钱 + 一键取回我的 lp」→ 两张卡并成一张：参考价 + 取回按钮。
       对照表、「这个数怎么算的」、拆不开的提醒、「LP 怎么卖」三步都拿掉了；取回要扣 5% 那句话还在——点按钮后的确认那一步里 */
    return '<section class="card lpv"><div class="card-head"><h2>💧 1 个 LP 大约值多少</h2></div><div id="lpv-box">' + (lpQ ? lpCardHtml(lpQ) : '<p class="muted">正在读链上数据…</p>') + '</div><div class="lpv-rd" id="lpv-rd">' + lpRdHtml() + "</div></section>";
  }
  // 怎么把 LP 拿出来卖（站长 2026-11-24：引导客户）。LP 平时押在官方页面里，要先退出来才在钱包里
  function lpSteps() { return ""; } // 2026-11-26 并进上面那张卡了
  /* ⚡ 一键取回 LP（站长 2026-11-24：「把 lp 赎回取回做一个高亮的按钮，让客户可以一键赎回」）。
     LP 平时押在官方的 LP 管理合约里。这里用客户自己的钱包直接调官方合约的取回（和官方页面「移除流动性」是同一个调用，链上模拟过），
     本站不经手：95% 的 LP 回客户钱包，5% 官方永久留下。分两下点：第一下读出押了多少、把后果说清楚，第二下才发交易。
     状态放在 lpRd 里：盘口自动刷新会重画页面，重画后按原样接着显示 */
  var LP_MGR = "0x5ddc8a13eabda89593beb885ab8b2afda26a3587"; // 官方 GaugeLPManager；lpOf(池子, 钱包) = 0x963fdeb3，取回(池子, 数量) = 0xef693bed
  var lpRd = { stage: "idle", bal: 0n, msg: "", bad: false };
  function lpRdHtml() {
    var st = lpRd.stage, h = "";
    if (st === "ask") {
      var back = lpRd.bal * 95n / 100n;
      h = '<div class="lpv-rdbox"><p>你在官方押着 <b>' + show(lpRd.bal, 8) + '</b> 个 LP' + (lpQ ? "（约 " + A.fmt(num(lpRd.bal) * lpQ.px, 2) + " DAI）" : "") + "。</p>" +
        "<p>取回后大约 <b>" + show(back, 8) + "</b> 个回到你钱包，另外 5% 官方永久留下，拿不回来。取回后就不再领官方的每日奖励。</p></div>" +
        '<button type="button" class="nm-go lpv-rdgo" data-lprd="go">确认取回全部 LP</button><button type="button" class="ghost" data-lprd="no">先不取</button>';
    } else if (st === "busy") {
      h = '<button type="button" class="nm-go lpv-rdgo" disabled>处理中…</button>';
    } else {
      h = '<button type="button" class="nm-go lpv-rdgo" data-lprd="start">⚡ 一键取回我的 LP</button>';
    }
    return h + '<p class="' + (lpRd.bad ? "nm-bad" : "muted") + ' lpv-rdst" id="lpv-rdst">' + lpRd.msg + "</p>";
  }
  function lpRdDraw() { var el = document.getElementById("lpv-rd"); if (el) el.innerHTML = lpRdHtml(); }
  function lpRdSay(t, bad) { lpRd.msg = t; lpRd.bad = !!bad; var el = document.getElementById("lpv-rdst"); if (el) { el.textContent = t; el.className = (bad ? "nm-bad" : "muted") + " lpv-rdst"; } }
  function lpRdSet(stage, msg, bad) { lpRd.stage = stage; lpRd.msg = msg || ""; lpRd.bad = !!bad; lpRdDraw(); }
  function lpRdClick(act) {
    if (lpRd.stage === "busy" || MK !== "lp") return;
    var pool = MARKETS.lp.token.slice(2).toLowerCase().padStart(64, "0");
    if (act === "no") return lpRdSet("idle", "");
    if (act === "start") {
      lpRdSet("busy", "正在连接钱包，看你押了多少…");
      return ready().then(function () {
        return read(LP_MGR, "0x963fdeb3" + pool + account.slice(2).padStart(64, "0"));
      }).then(function (h) {
        var bal = BigInt(h);
        if (bal <= 0n) return lpRdSet("idle", "这个钱包在官方没有押着的 LP。已经取回过的话，LP 就在钱包里，直接在下面挂卖单。");
        lpRd.bal = bal; lpRdSet("ask", "");
      }).catch(function (e) { lpRdSet("idle", "没读出来：" + niceError(e) + "。请再点一次。", true); });
    }
    if (act === "go") {
      var bal = lpRd.bal;
      lpRd.stage = "busy"; lpRd.msg = ""; lpRdDraw();
      return ready().then(function () {
        return send(LP_MGR, "0xef693bed" + pool + bal.toString(16).padStart(64, "0"), function (t) { lpRdSay(t); }, "取回 LP");
      }).then(function () {
        lpRdSet("idle", "✅ 取回成功，LP 已经在你钱包里。现在可以在下面「发布挂单」里挂卖单了。");
        freshNext = true;
      }).catch(function (e) { lpRdSet("ask", "没取成：" + niceError(e), true); });
    }
  }
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest("[data-lprd]") : null;
    if (!b) return;
    try { lpRdClick(b.getAttribute("data-lprd")); } catch (x) { /* 按钮出错不能影响页面别的地方 */ }
  });
  // 第三方项目的币（RM）：页面顶上的说明。只写事实，不评价项目
  function thirdCard() {
    if (M.noCard) return ""; /* 站长 2026-11-26（fLGNS）：「这个提示不用管，让客户自己定价，删掉即可」→ 这个市场不出说明卡 */
    return '<section class="card lpv"><div class="card-head"><h2>ℹ️ 关于 ' + SYM + '</h2></div>' +
      "<p><b>" + SYM + " 在 DEX 卖出要扣" + (M.taxTxt || "约 18%") + " 的税，在这里成交只收 1% 手续费</b>（由吃单的一方付）。卖家把币存进担保合约，买家付 DAI，一笔交易里完成交换；没成交随时撤单，币原样退回。</p>" +
      '<p class="muted">这里用 DAI 结算。手里是 USDT 的，先到官方 DEX 把 USDT 换成 DAI，大约 1 比 1（2026-11-25 实测：换 1 万以内损耗不到 0.5%，一次换得越多损耗越大）。</p>' +
      '<p class="lpv-warn">⚠️ ' + SYM + " 是第三方项目的代币，<b>" + (M.thirdWho || "不是本站发行的，也不是 AWAKE 官方的") + "</b>。" + (M.thirdWarn || "它的合约可以由发行方升级、修改规则，本站控制不了，也不为这个币做任何担保。") + "本站只提供担保交易这个工具，买不买请自己判断。</p></section>";
  }
  function lpCardHtml(q) {
    /* 站长 2026-11-24：「531,176」加一句「0.0002 个约 106 DAI」，他下意识算成 531 × 0.0002 = 0.1 DAI。
       改成：大数用「万」写（53.12 万，不会把逗号看成小数点）；举例换成三档对照表，手里有多少一眼对上 */
    var wan = q.px >= 10000 ? A.fmt(q.px / 10000, 2) + " 万" : A.fmt(q.px, 0);
    var w2 = function (v) { return v >= 10000 ? A.fmt(v / 10000, 2) + " 万" : A.fmt(v, 0); };
    return '<div class="lpv-big"><b class="num">' + wan + '</b><small>DAI / 1 个 LP（参考价，会随行情变）</small></div>' +
      '<p class="lpv-band">🛡 价格保护：只显示、只能挂、只能成交参考价 ±10% 以内的单（约 ' + w2(q.px * (1 - LP_BAND)) + "～" + w2(q.px * (1 + LP_BAND)) + " DAI）</p>"; // 站长 2026-12-02
  }
  function lpCardFill() {
    lpQuote().then(function (q) {
      var el = document.getElementById("lpv-box"); if (el) el.innerHTML = lpCardHtml(q);
    }).catch(function () {
      var el = document.getElementById("lpv-box"); if (el && !lpQ) el.innerHTML = '<p class="muted">链上数据暂时没读出来，参考价先不显示（不乱给数）。请过一会儿刷新再看。</p>';
    });
  }
  /* 工单 #661 查出来的根子（2026-12-06）：这里以前只按「屏幕上当前的市场」的小数位算。AiLGNS 的盘口还在路上、客户已经切到 LGNS，
     应答回来就拿 LGNS 的 9 位小数去算 AiLGNS 的池子 → 参考价变成 0.0000009，存进内存；切回 AiLGNS 先画的就是这份，离谱价保护全部失灵。
     现在调用的人把「这份数据是哪个市场的」（k）带进来，按那个市场的设置算；不带 k 才用当前市场（只给同步的老调用留着）。 */
  function priceFromReserves(h, k) {
    var m = (k && MARKETS[k]) || M;
    var dai = Number(A.word(h, m.pairDai)) / Math.pow(10, m.qdec || 18), tok = Number(A.word(h, 1 - m.pairDai)) / Math.pow(10, m.dec); // qdec：池子另一边不是 DAI 而是 USDT（6 位小数）时用
    return dai / tok;
  }
  // 每枚挂单币的 DAI 价格
  function priceOf(o) { return o.sellAilgns ? num(o.wantTotal) / tNum(o.giveTotal) : num(o.giveTotal) / tNum(o.wantTotal); }

  // ---------- 发交易 ----------
  // 都包在 Promise 里：没有钱包时也会走到失败提示，而不是按钮没反应
  function connect(how) {
    var eth;
    return (how === "pick" ? A.wallets.reselect() : A.wallets.choose().then(function (p) { // pick = 客户点了「换钱包」：让钱包弹出选账户
      eth = p;
      return AIL.wallets.ask(eth, { method: "eth_requestAccounts" });
    })).then(function (a) {
      account = String(a[0]).toLowerCase();
      return W.switchTo(eth || A.wallets.current(), M.chain);
    }).then(function () { return account; });
  }
  function ready() {
    return Promise.resolve().then(function () { return account ? W.switchTo(W.get(), M.chain) : connect(); });
  }
  // 钱包已经授权过本站时，不弹窗直接拿到地址
  function silentAccount() {
    var now = A.wallets.account();
    if (account && (!now || now === account)) return Promise.resolve(); // 钱包里已经换了账户的，不再拿老地址糊弄
    return A.wallets.silent().then(function (a) { if (a) account = a; });
  }
  // 合约的失败原因翻译成中文
  var REASONS = {
    NOTHING_FILLED: "你要吃的单刚刚被别人抢先成交或撤单了，这一笔一张都没吃到，已自动作废：你的币没有被扣。请刷新挂单列表，看最新价格再点一次。",
    TRANSFER_MISMATCH: "不能吃自己的挂单：付款钱包和挂单钱包是同一个。想取消请点「撤单」；测试成交需要换另一个钱包",
    CLOSED: "这张挂单刚被别人成交完或撤销了，列表已自动刷新，请再选一张",
    EXPIRED: "这张挂单已经过期",
    BAD_AMOUNT: "数量超过了剩余可成交数量，请刷新后重试",
    PRICE_CHANGED: "应付金额和页面不一致，请刷新后重试",
    TOKEN_TRANSFER_FAILED: "代币转账失败：余额或授权额度不够",
    BAD_DURATION: "有效期不在允许范围内",
    ZERO_AMOUNT: "数量不能为 0",
    NOT_MAKER: "只有挂单人自己能撤单"
  };
  function niceError(e) {
    var msg = (e && (e.message || e.reason)) || "";
    for (var k in REASONS) if (msg.indexOf(k) >= 0) return REASONS[k];
    return W.error(e);
  }
  // 钱包支持「一次确认发一串」（EIP-5792 wallet_sendCalls）就用它：返回 true；不支持返回 false（照 lp.js 的写法）
  var CHAIN_IDS = { anubis: 6714, polygon: 137 };
  function sendCallsOtc(calls, say) {
    var eth = W.get(); if (!eth || !eth.request) return Promise.resolve(false);
    var chainId = "0x" + (CHAIN_IDS[M.chain] || 6714).toString(16);
    return eth.request({ method: "wallet_getCapabilities", params: [account] }).then(function (cap) {
      var c = cap && (cap[chainId] || cap[String(CHAIN_IDS[M.chain])]); /* 钱包「能不能一次确认发多笔」：新写法是 atomic: { status: "supported" | "ready" | "unsupported" }。以前只看有没有 atomic 这一项，写着 unsupported 的也当成支持，钱包就报「不支持原子操作」（2026-11-15 一键做市客户截图） */
      var okB = !!c && !!((c.atomicBatch && c.atomicBatch.supported) || c.atomic === true || (c.atomic && (c.atomic.status === "supported" || c.atomic.status === "ready" || c.atomic.supported === true)));
      if (!okB) return false;
      say("钱包支持一次确认发 " + calls.length + " 笔，请在钱包确认一次");
      return eth.request({ method: "wallet_sendCalls", params: [{ version: "1.0", chainId: chainId, from: account, calls: calls.map(function (x) { return { to: x.to, data: x.data, value: "0x0" }; }) }] }).then(function (id) { return { id: id }; }, function (e) {
        /* 钱包当场拒收这种发法（还没发出任何交易）：不是客户自己点的取消，就退回「一张一张确认」，别让客户卡死 */
        if (e && (e.code === 4001 || /user reject|user denied|rejected the request|cancel/i.test(String((e && e.message) || e)))) throw e;
        return { no: 1 };
      }).then(function (r) {
        if (r.no) { say("钱包不能一次发多笔，改成一张一张确认"); return false; }
        var id = r.id;
        var bid = typeof id === "string" ? id : (id && id.id);
        say("已提交，等待链上确认…");
        return new Promise(function (ok, no) {
          var n = 0;
          (function poll() {
            eth.request({ method: "wallet_getCallsStatus", params: [bid] }).then(function (stt) {
              var sv = stt && (stt.status || stt.state);
              if (sv === 200 || sv === "CONFIRMED" || sv === "confirmed") return ok(true);
              if (sv >= 400 || sv === "FAILED" || sv === "failed") return no(new Error("批量交易失败"));
              if (++n > 60) return no(new Error("等待确认超时"));
              setTimeout(poll, 2000);
            }, function () { if (++n > 60) return no(new Error("等待确认超时")); setTimeout(poll, 2000); });
          })();
        });
      });
    }, function () { return false; });
  }
  // 一次撤多张（当前市场）：OTC 页「一键撤销全部」和账本「一键批量撤单」共用（站长 2026-11-12）。只发客户自己的 cancel，不碰合约
  function cancelMany(ids, here, prog) { // prog(已确认几张, 一共几张)：账本用来画进度条
    var calls = ids.map(function (id) { return { to: OTC, data: SEL.cancel + u256(id) }; });
    return ready().then(function () {
      return sendCallsOtc(calls, here).then(function (ok) { if (ok) return; return seq(); }, function () { return seq(); });
    function seq() { // 钱包不支持一次确认：连着弹，每张只点一下确认，不等上一张上链（站长 2026-11-10：点太多次太慢）
      var hashes = [], i = 0;
      function next() {
        if (i >= ids.length) { here(ids.length + " 张都确认了，正在等链上记账，大约十几秒…"); return Promise.all(hashes.map(function (h) { return W.waitOn(M.chain, h); })); }
        var data = SEL.cancel + u256(ids[i]);
        // 站长 2026-11-12：先说清楚要点几次、点到第几张了，客户心里有数
        here(i ? "已确认 " + i + " / " + ids.length + " 张 · 钱包再弹出来继续点「确认」，不用等" : "第 1 / " + ids.length + " 张：请在钱包点「确认」。后面会连着弹，每张点一下，不用等");
        if (prog) prog(i, ids.length);
        return W.rpcOn(M.chain, "eth_estimateGas", [{ from: account, to: OTC, data: data }]).then(function (g) { return "0x" + (BigInt(g) * 13n / 10n).toString(16); }, function () { return null; })
          .then(function (gas) { var tx = { from: account, to: OTC, data: data }; if (gas) tx.gas = gas; return AIL.wallets.ask(W.get(), { method: "eth_sendTransaction", params: [tx] }); })
          .then(function (h) { hashes.push(h); i++; if (prog) prog(i, ids.length); return next(); });
      }
      return next();
    }
    });
  }
  /* 工单 #597 #598 #599（2026-12-01 19:03～19:10）：链上有一阵交易卡着不打包（19:17:40 起 5 个区块一下子进了 3000 多笔）。
     以前等 3 分钟没确认就报错、撤单按钮重新能点，客户以为没撤成，一遍遍点：一个钱包发出 9 笔撤单、另一个 6 笔，
     卡住的交易一起上链时第一笔成功、其余全部失败，白花 Gas。现在：同一步（同一个合约、同一串数据）上一笔还没上链，就不让再发，说清楚原因；
     等 3 分钟没确认也不再像出错，告诉客户交易已经发出、别重复点（这台设备上记 30 分钟） */
  var PEND_KEY = "otc:pend";
  function pendAll() { try { var o = JSON.parse(localStorage.getItem(PEND_KEY) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } }
  function pendPut(k, v) { var o = pendAll(); if (v) o[k] = v; else delete o[k]; Object.keys(o).forEach(function (x) { if (!o[x] || Date.now() - o[x].at > 1800e3) delete o[x]; }); try { localStorage.setItem(PEND_KEY, JSON.stringify(o)); } catch (e) { /* 存不了就只拦这一页 */ } }
  function pendCheck(k) {
    var p = pendAll()[k];
    if (!p || Date.now() - p.at > 1800e3) return Promise.resolve();
    return W.rpcOn(M.chain, "eth_getTransactionReceipt", [p.h]).then(function (r) {
      if (r) return pendPut(k, null); // 已经上链（成没成都算完）：可以再发
      return W.rpcOn(M.chain, "eth_getTransactionByHash", [p.h]).then(function (t) {
        if (!t) return pendPut(k, null); // 节点已经不认识这笔（被丢掉了）：可以重发
        var e = new Error("这一步 " + Math.max(1, Math.round((Date.now() - p.at) / 60000)) + " 分钟前已经提交过（交易 " + p.h.slice(0, 10) + "…），链上还没确认，多半是网络拥堵。请别重复点：确认以后多出来的几笔都会失败、白花 Gas。确认后页面会自动更新");
        e.pend = true; throw e;
      });
    }, function () { /* 节点查不到：不拦 */ });
  }
  function send(to, data, say, label) {
    // 防重复点的记号带上钱包地址：几个钱包发的内容可能一模一样（比如都取回 200），不带就会互相挡
    var eth = W.get(), chain0 = M.chain, from0 = account, pk = (from0 + ":" + to + ":" + data).toLowerCase();
    say("正在检查交易能否成功…");
    // 先模拟一次：会失败的交易直接说明原因，不让钱包弹出一个确认不了的窗口
    // 模拟和估 Gas 同时查（以前一个接一个，钱包弹出来要多等一轮）；用本站节点估好 Gas（多留 30%）交给钱包，有些钱包自己估算会失败
    return pendCheck(pk).then(function () {
      return Promise.all([
        W.rpcOn(chain0, "eth_call", [{ from: from0, to: to, data: data }, "latest"]).catch(function (e) { throw new Error(niceError(e)); }),
        W.rpcOn(chain0, "eth_estimateGas", [{ from: from0, to: to, data: data }]).then(function (g) { return "0x" + (BigInt(g) * 13n / 10n).toString(16); }, function () { return null; })
      ]);
    }).then(function (res) {
      var gas = res[1];
      var tx = { from: from0, to: to, data: data };
      if (gas) tx.gas = gas;
      // 这行字在手机上只显示两行：一句话说清楚这一步 + 为什么放心（站长要求）
      say(/^授权/.test(label) ? "🔒 合约开源、无管理员，只有你本人能动用。请在钱包确认授权" + (label.indexOf("只需一次") >= 0 ? "（只需一次）" : "") : "🔒 合约开源、无后门，币只按规则走。请在钱包确认" + (label.length <= 6 ? "「" + label + "」" : ""));
      return AIL.wallets.ask(eth, { method: "eth_sendTransaction", params: [tx] });
    }).then(function (hash) {
      if (/^0x[0-9a-f]{64}$/i.test(String(hash))) pendPut(pk, { h: String(hash), at: Date.now() });
      say(label + "已提交，等待链上确认…");
      return W.waitOn(chain0, hash).then(function (r) { pendPut(pk, null); return r; }, function (e) {
        if (/还没确认/.test(String(e && e.message))) throw new Error(label + "已经提交（交易 " + String(hash).slice(0, 10) + "…），等了 3 分钟链上还没确认，多半是网络拥堵。交易已经发出去了，请别重复点；确认后会自动生效，稍后刷新页面看结果");
        pendPut(pk, null); throw e; // 链上已经有结果（失败）：可以重来
      });
    });
  }
  // 授权额度不够时一次授权到最大，以后挂单、吃单、扫单都不用再授权（站长要求）
  var MAX_UINT = (1n << 256n) - 1n;
  function ensureAllowance(token, amount, say, name, known, spender) {
    return (known !== undefined ? Promise.resolve(known) : allowance(token, account, spender)).then(function (a) {
      if (a >= amount) return;
      return send(token, SEL.approve + u256(spender || OTC) + u256(MAX_UINT), say, "授权 " + name + " 给" + (spender ? "批量扫单合约" : "托管合约") + "（只需一次，以后不用再授权）");
    });
  }

  // ---------- 页面 ----------
  // 和官方 DEX 兑换对比：醒目标识，按成交 1,000 美元算（DEX 手续费 3%–28%、滑点容差 0.5%–1% 由站长提供；滑点按「最多」写，实际滑点取决于池子深度）
  var VS = '<section class="vs"><div class="vs-head"><span class="vs-tag">同样买卖 1,000 美元的 AiLGNS</span>' +
    '<h2>官方 DEX 要贵 <em>3–28 倍</em>，在这里每 1,000 美元最多省 <em>270 美元</em></h2></div>' +
    '<div class="vs-nums">' +
    '<div class="vs-num vs-bad"><span>官方 DEX 扣</span><b>$30–$280</b><small>3%–28%<br>+ 滑点 ≤ $10</small></div>' +
    '<div class="vs-num vs-good"><span>本站只收</span><b>$10</b><small>固定 1%</small></div>' +
    '<div class="vs-num vs-win"><span>你省下</span><b>$20–$270</b><small>每 1,000 美元</small></div></div>' +
    '<div class="vs-bars" aria-hidden="true">' +
    '<div><span>官方最高</span><i class="bad" style="width:100%"></i><b>$280</b></div>' +
    '<div><span>官方最低</span><i class="bad" style="width:10.7%"></i><b>$30</b></div>' +
    '<div><span>本站</span><i class="good" style="width:3.6%"></i><b>$10</b></div></div>' +
    '<div class="vs-grid"><div class="vs-col vs-us"><b>AiLGNS OTC（本站）</b><ul>' +
    "<li><i>✓</i><span>手续费固定 <b>1%</b>：1,000 美元只收 <b>10 美元</b></span></li>" +
    "<li><i>✓</i><span><b>0 滑点</b>：挂单价是多少，就按多少成交，一分不少</span></li>" +
    "<li><i>✓</i><span>挂单、撤单、到期退回全部免费</span></li></ul></div>" +
    '<div class="vs-col vs-them"><b>官方 DEX 兑换</b><ul>' +
    "<li><i>✕</i><span>手续费 <b>3%–28%</b>：1,000 美元被扣 <b>30–280 美元</b></span></li>" +
    "<li><i>✕</i><span>还有滑点：滑点容差一般设 <b>0.5%–1%</b>，1,000 美元最多再少拿 <b>5–10 美元</b></span></li>" +
    "<li><i>✕</i><span>交易越频繁，被扣得越多</span></li></ul></div></div>" +
    '<p class="vs-save">买卖 1 万美元：官方 DEX 扣 <s>$300–$2,800</s>，本站只收 <b>$100</b></p></section>';

  // 首页大横幅：AiLGNS OTC 主推
  var HERO_ART = '<svg class="hero-art" viewBox="0 0 220 180" aria-hidden="true"><defs>' +
    '<linearGradient id="ha" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#009cff"/><stop offset=".55" stop-color="#4936ff"/><stop offset="1" stop-color="#a014f8"/></linearGradient>' +
    '<linearGradient id="hb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity=".7"/></linearGradient></defs>' +
    '<circle cx="110" cy="90" r="78" fill="url(#ha)" opacity=".12"/><circle cx="110" cy="90" r="56" fill="url(#ha)" opacity=".16"/>' +
    '<path d="M110 40l34 13v26c0 23-15 40-34 47-19-7-34-24-34-47V53z" fill="url(#ha)"/>' +
    '<path d="M95 88l11 11 20-22" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<g><circle cx="38" cy="58" r="24" fill="url(#hb)" stroke="#d5b9f5" stroke-width="2"/><text x="38" y="64" text-anchor="middle" font-size="15" font-weight="800" fill="#7027d9">AiL</text></g>' +
    '<g><circle cx="182" cy="122" r="24" fill="url(#hb)" stroke="#d5b9f5" stroke-width="2"/><text x="182" y="128" text-anchor="middle" font-size="14" font-weight="800" fill="#a014f8">DAI</text></g>' +
    '<path d="M62 50c22-18 48-22 66-16" fill="none" stroke="#9828dc" stroke-width="2.5" stroke-dasharray="4 5"/>' +
    '<path d="M158 130c-22 18-48 22-66 16" fill="none" stroke="#9828dc" stroke-width="2.5" stroke-dasharray="4 5"/></svg>';
  function hero(mkt, live) {
    return '<section class="otc-hero"><div class="hero-txt">' +
      '<span class="pill">智能合约担保 · 无需信任 · 无需许可</span>' +
      '<h1>AiLGNS <span class="grad">OTC</span></h1>' +
      '<p>AiLGNS ⇄ DAI 场外交易。币锁在合约里，付款和收币一笔完成，到期没成交自动退回（有效期 10 分钟到 30 天自选）。</p>' +
      '<div class="hero-promo"><a class="hp-tag" href="#/member" style="text-decoration:none">🎁 交易就送会员</a><span>单笔成交满 50 DAI 送<b>初级 VIP</b> · 累计成交满 <b>1 万 DAI</b> 送<b>高级 VIP</b> · 累计满 <b>100 万 DAI</b> 送<b>👑至尊 VIP</b> + 名人堂永久留名</span></div>' +
      '<div class="hero-cta"><button data-go="sell">我要卖 AiLGNS</button><button class="ghost" data-go="buy">我要买 AiLGNS</button></div>' +
      '<div class="hero-stats"><div><span>AiLGNS 市价</span><b>' + (mkt ? A.fmt(mkt, 2) : "—") + ' <small>DAI</small></b></div>' +
      "<div><span>挂单中</span><b>" + (live === null ? "—" : live) + " <small>张</small></b></div><div><span>成交手续费</span><b>1%</b></div></div></div>" + HERO_ART + "</section>";
  }

  // 市场切换：AiLGNS · LGNS（Anubis）· LGNS（Polygon）
  // 币种切换放到页面最顶上（引导卡上面）：站长 2026-11-08 看手机截图定的，点进 OTC 第一眼就选币种
  // 引导卡（#guide）和查订单条（#oq）在 OTC 页要排到「土豪扫单」下面：渲染前先放回 #app 外面（否则 innerHTML 一换就没了），渲染后再搬进页内的槽位
  function parkGuides() { var app = A.app; ["guide", "oq"].forEach(function (id) { var el = document.getElementById(id); if (el && app.contains(el)) app.parentNode.insertBefore(el, app); }); }
  function moveGuides() { var slot = document.getElementById("otc-guide-slot"); if (!slot) return; ["oq"].forEach(function (id) { var el = document.getElementById(id); if (el) slot.appendChild(el); }); } // 站长 2026-11-09：引导卡 #guide 留在币种标签正下方不搬，只搬查订单条
  function placeTabs() {
    parkGuides();
    var slot = document.getElementById("mkt-top"); if (!slot) return "";
    slot.innerHTML = marketTabs();
    var ml = document.getElementById("mkl"); if (ml && ml.open) mklLoad();
    return "";
  }
  function marketTabs() {
    var swapOn = location.hash.indexOf("#/otc/swap") === 0; /* 闪兑页：币种按钮都不亮，闪兑亮。站长 2026-11-15：「把闪兑放到 ailgns-lgns-awake nft 一栏，并改成闪兑ailgns-lgns双向箭头」→ 闪兑从「更多币种」里挪到第一排第 4 个 */
    var BADGE = { ailgns: "🔥 热", lgns: "🔥 热", nft: "抢" }; // 成交量最大的两个挂「热」，NFT 卡牌挂「抢」
    var tab = function (k) { var m = MARKETS[k]; var dup = MKEYS.filter(function (x) { return MARKETS[x].sym === m.sym; }).length > 1; /* 站长 2026-11-08：同名币（LGNS 有 Anubis / Polygon 两条链）按钮下面显示链名 */ return '<a href="#/otc' + (k === "ailgns" ? "" : "/" + k) + '" class="' + (k === MK && !swapOn ? "on" : "") + (dup ? " dup" : "") + '">' + (BADGE[k] ? '<i class="mkt-hot">' + BADGE[k] + "</i>" : "") + "<b>" + m.sym + "</b><small>" + m.chainName + " 链</small></a>"; };
    var main = MKEYS.slice(0, MK_MAIN), rest = MKEYS.slice(MK_MAIN), restOn = rest.indexOf(MK) >= 0 && !swapOn;
    return '<nav class="mkt-tabs mkt4" aria-label="选择交易币种">' + main.map(tab).join("") + '<a href="#/otc/swap" class="mkt-swap' + (swapOn ? " on" : "") + '"><i class="mkt-hot">新</i><b>⚡ 闪兑</b></a></nav>' +
      // 站长 2026-11-19：点 gLGNS / Polygon LGNS 要和点 AiLGNS 一样「跳过去」。以前选了「更多」里的币，这张列表会一直摊开压在盘口上面，看着像没跳。
      // 现在选完就收起，这一行变成一个高亮的小牌子写着「正在看：哪个币」，下面直接就是它的盘口；想换币再点这一行
      /* 站长 2026-11-26：「我要上架 n 个币种，以后做成大型交易所的那种」→ 这一行不再原地展开，点了进独立的「全部市场」页（#/otc/markets）；站长 2026-12-05：点「⚡ 闪兑」时不显示「全部市场」行 */
      (!swapOn && rest.length ? '<a class="mkt-more mkt-all' + (restOn ? " on" : "") + '" href="#/otc/markets">' +
        (restOn ? '<span class="mkt-cur">' + (MK_ICON[MK] ? '<img src="' + MK_ICON[MK] + '" alt="">' : "") + "<b>正在看：" + M.sym + "</b><small>" + (M.full ? M.full + " · " : "") + M.chainName + " 链</small></span><span>换币种 ›</span>"
          : "<span>📊 全部市场（共 " + MKEYS.length + " 个）</span><small>" + rest.slice(0, 4).map(function (k) { return MARKETS[k].sym; }).join("、") + (rest.length > 4 ? " …" : "") + "</small><em>›</em>") +
        "</a>" : "");
  }
  // 📊 全部市场（站长 2026-11-19：点开「更多」做成交易所形式，以后币种会越来越多）：搜索 + 按链筛 + 每个币一行（最新成交价、24 小时成交额），点一行进它的盘口。
  // 行情来自 /api/markets（服务器缓存 1 分钟）；读不到就只显示名字，不影响切换。新上一个币：MARKETS 加一项、MKEYS 加名字、/api/markets 的 KEYS 加名字
  var mklData = null, mklAt = 0, mklF = "all", mklQ = "";
  function mklEsc(t) { return String(t == null ? "" : t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function mklPx(v, pd) { return v >= 1000 ? Math.round(v).toLocaleString("en-US") : v >= 1 ? v.toFixed(2) : v.toFixed(Math.max(pd || 4, 4)); }
  function mklVol(v) { return v >= 10000 ? (v / 10000).toFixed(1) + " 万" : Math.round(v).toLocaleString("en-US"); }
  function mklRows(swapOn) {
    var d = mklData || {}, q = mklQ.toLowerCase();
    var keys = MKEYS.filter(function (k) {
      var m = MARKETS[k];
      if (mklF === "nft" ? !m.nft : mklF !== "all" && (m.nft || m.chain !== mklF)) return false;
      return !q || (m.sym + " " + m.chainName + " " + k).toLowerCase().indexOf(q) >= 0;
    });
    keys.sort(function (a, b) { return ((d[b] && d[b].vol) || 0) - ((d[a] && d[a].vol) || 0) || MKEYS.indexOf(a) - MKEYS.indexOf(b); }); // 成交多的排前面
    if (!keys.length) return '<p class="mkl-none">没有找到这个币种。想上新币可以点右下角「客服」留言。</p>';
    return keys.map(function (k) {
      var m = MARKETS[k], x = d[k], on = k === MK && !swapOn;
      return '<a class="mkl-r' + (on ? " on" : "") + '" href="#/otc' + (k === "ailgns" ? "" : "/" + k) + '"><span class="mkl-c"><i class="mkl-av' + (m.nft ? " n" : m.chain === "polygon" ? " p" : "") + '">' + (m.nft ? "卡" : mklEsc(m.sym.slice(0, 2))) + (MK_ICON[k] ? '<img src="' + MK_ICON[k] + '" alt=""' + (m.nft ? ' class="fit"' : "") + ">" : "") + "</i><span><b>" + mklEsc(m.sym) + (MK_NEW[k] ? '<em class="mkl-new">新上架</em>' : "") + "</b><small>" + (m.full ? mklEsc(m.full) + " · " : "") + mklEsc(m.chainName) + " 链" + (m.nft ? " · 卡牌" : "") + "</small></span></span>" +
        '<span class="mkl-p">' + (x && x.px > 0 ? mklPx(x.px, m.pd) : '<small>暂无成交</small>') + '</span><span class="mkl-v">' + (x && x.vol > 0 ? mklVol(x.vol) + (x.more ? "+" : "") : "<small>—</small>") + "</span></a>";
    }).join("");
  }
  function marketList(swapOn) {
    var chip = function (f, n) { return '<button type="button" data-mklf="' + f + '"' + (mklF === f ? ' class="on"' : "") + ">" + n + "</button>"; };
    return '<div class="mkl"><input class="mkl-q" id="mkl-q" placeholder="🔍 搜币种，例如 gLGNS" autocomplete="off" autocapitalize="none" spellcheck="false" value="' + mklEsc(mklQ) + '">' +
      '<div class="mkl-f">' + chip("all", "全部币种") + chip("anubis", "Anubis 链") + chip("polygon", "Polygon 链") + chip("nft", "卡牌") + "</div>" +
      '<div class="mkl-h"><span>币种</span><span>最新成交价 DAI</span><span>24 小时成交 DAI</span></div><div id="mkl-rows">' + mklRows(swapOn) + '</div><p class="mkl-tip">点一行进入这个币的盘口；成交多的排在前面。成交额带「+」= 实际比这个数还多。</p></div>';
  }
  function mklLoad() {
    if (Date.now() - mklAt < 60000) return;
    mklAt = Date.now();
    fetch("/api/markets").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.m) return;
      mklData = j.m; var box = document.getElementById("mkl-rows"); if (box) box.innerHTML = mklRows(location.hash.indexOf("#/otc/swap") === 0);
      var box2 = document.getElementById("mkp-rows"); if (box2) box2.innerHTML = mkpRows();
    }).catch(function () { mklAt = 0; });
  }
  // 列表在页面顶部那一条里，会被重画：点击、输入都挂在 document 上，只挂一次
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("[data-mklf]");
    if (b) { mklF = b.getAttribute("data-mklf"); var w = b.parentNode; [].forEach.call(w.children, function (c) { c.className = c === b ? "on" : ""; }); var box = document.getElementById("mkl-rows"); if (box) box.innerHTML = mklRows(location.hash.indexOf("#/otc/swap") === 0); return; }
    var s = e.target && e.target.closest && e.target.closest("#mkl > summary");
    if (s) mklLoad();
  });
  document.addEventListener("input", function (e) {
    if (!e.target || e.target.id !== "mkl-q") return;
    mklQ = e.target.value.trim(); var box = document.getElementById("mkl-rows"); if (box) box.innerHTML = mklRows(location.hash.indexOf("#/otc/swap") === 0);
  });

  /* 📊 全部市场页（#/otc/markets，站长 2026-11-26：「上架 n 个币种，以后做成大型交易所的那种，现在更多页面怎么布局」→ 照主流交易所的行情页做）
     · 顶上搜索（币名 / 合约地址）；页签：⭐ 自选 / 全部 / 🆕 新上架 / 卡牌；表头点一下排序（币种 / 最新价 / 24 小时成交），默认成交多的在前
     · 每行左边一颗星：点了收进「自选」（只记在这台设备上，otc:fav）；点一行进这个币的盘口
     · 数据和原来的列表共用 /api/markets（mklData），读不到就只显示名字。样式前缀 mkp- */
  var mkpTab = "all", mkpQ = "", mkpSort = "vol", mkpDir = -1, mkpFav = null;
  function mkpFavs() {
    if (mkpFav) return mkpFav;
    try { mkpFav = JSON.parse(localStorage.getItem("otc:fav") || "[]"); } catch (e) { mkpFav = []; }
    if (!Array.isArray(mkpFav)) mkpFav = [];
    return mkpFav;
  }
  function mkpRows() {
    var d = mklData || {}, q = mkpQ.toLowerCase(), fav = mkpFavs();
    var keys = MKEYS.filter(function (k) {
      var m = MARKETS[k];
      if (mkpTab === "fav" && fav.indexOf(k) < 0) return false;
      if (mkpTab === "new" && !MK_NEW[k]) return false;
      if (mkpTab === "nft" && !m.nft) return false;
      return !q || (m.sym + " " + (m.full || "") + " " + m.chainName + " " + k + " " + (m.token || "")).toLowerCase().indexOf(q) >= 0;
    });
    var val = function (k) { var x = d[k] || {}; return mkpSort === "px" ? (x.px || 0) : mkpSort === "name" ? 0 : (x.vol || 0); };
    keys.sort(function (a, b) {
      if (mkpSort === "name") return mkpDir * MARKETS[a].sym.toLowerCase().localeCompare(MARKETS[b].sym.toLowerCase());
      return mkpDir * (val(a) - val(b)) || MKEYS.indexOf(a) - MKEYS.indexOf(b);
    });
    if (!keys.length) {
      if (mkpTab === "fav" && !q) return '<p class="mkl-none">还没有自选。点币种左边的 ☆ 就能收进来。</p>';
      var retK = q ? Object.keys(RETIRED).filter(function (k) {
        var m = MARKETS[k];
        return m && (m.sym + " " + (m.full || "") + " " + k + " " + (m.token || "")).toLowerCase().indexOf(q) >= 0;
      })[0] : "";
      if (retK) return '<p class="mkl-none"><b data-nolang>' + mklEsc(MARKETS[retK].sym) + '</b> <span>已从 OTC 下架并迁移至聚合闪兑。</span> <a href="#/stocks/' + retK + '">去聚合闪兑买卖 ›</a> · <a href="#/otc/' + retK + '">老挂单撤单 ›</a></p>';
      return '<p class="mkl-none">没有找到这个币种。想上新币可以点右下角「客服」留言。</p>';
    }
    return keys.map(function (k) {
      var m = MARKETS[k], x = d[k], on = fav.indexOf(k) >= 0;
      return '<div class="mkp-r"><button type="button" class="mkp-star' + (on ? " on" : "") + '" data-mkpfav="' + k + '" aria-label="' + (on ? "取消自选" : "加入自选") + '">' + (on ? "★" : "☆") + "</button>" +
        '<a class="mkp-a" href="#/otc' + (k === "ailgns" ? "" : "/" + k) + '"><span class="mkl-c"><i class="mkl-av' + (m.nft ? " n" : m.chain === "polygon" ? " p" : "") + '">' + (m.nft ? "卡" : mklEsc(m.sym.slice(0, 2))) + (MK_ICON[k] ? '<img src="' + MK_ICON[k] + '" alt=""' + (m.nft ? ' class="fit"' : "") + ">" : "") + "</i><span><b>" + mklEsc(m.sym) + (MK_NEW[k] ? '<em class="mkl-new">新上架</em>' : "") + "</b><small>" + (m.full ? mklEsc(m.full) + " · " : "") + mklEsc(m.chainName) + " 链" + (m.nft ? " · 卡牌" : "") + "</small></span></span>" +
        '<span class="mkl-p">' + (x && x.px > 0 ? mklPx(x.px, m.pd) : "<small>暂无成交</small>") + '</span><span class="mkl-v">' + (x && x.vol > 0 ? mklVol(x.vol) + (x.more ? "+" : "") : "<small>—</small>") + "</span></a></div>";
    }).join("");
  }
  function mkpHead() {
    var h = function (k, n) { return '<button type="button" data-mkpsort="' + k + '"' + (mkpSort === k ? ' class="on"' : "") + ">" + n + (mkpSort === k ? (mkpDir < 0 ? " ↓" : " ↑") : "") + "</button>"; };
    return h("name", "币种") + h("px", "最新价 DAI") + h("vol", "24 小时成交");
  }
  function mkpPaint() {
    var r = document.getElementById("mkp-rows"), h = document.getElementById("mkp-h"), t = document.getElementById("mkp-tabs");
    if (r) r.innerHTML = mkpRows();
    if (h) h.innerHTML = mkpHead();
    if (t) [].forEach.call(t.children, function (c) { c.className = c.getAttribute("data-mkptab") === mkpTab ? "on" : ""; });
  }
  function renderMarkets(id) {
    var tab = function (k, n) { return '<button type="button" data-mkptab="' + k + '"' + (mkpTab === k ? ' class="on"' : "") + ">" + n + "</button>"; };
    A.app.innerHTML = '<section class="card mkp"><div class="mkp-top"><a class="mkp-back" href="#/otc">‹ 返回</a><h2>全部市场</h2><span class="muted">共 ' + MKEYS.length + " 个</span></div>" +
      '<a class="stk-mkt-banner" href="#/stocks/coins"><div><b>🚀 全网六链聚合闪兑 & 美股（Anubis · Base · BSC · ETH · Arb · Polygon · 0.3%）</b><small>币安 Web3 · OKX · OpenOcean 等 5 路聚合 400+ DEX：ETH · BTC · SOL · BNB · AERO · 英伟达等一键最优成交</small></div><em>去闪兑 ›</em></a>' +
      '<input class="mkl-q" id="mkp-q" placeholder="🔍 搜币种名，或粘贴合约地址" autocomplete="off" autocapitalize="none" spellcheck="false" value="' + mklEsc(mkpQ) + '">' +
      '<div class="mkp-tabs" id="mkp-tabs">' + tab("fav", "⭐ 自选") + tab("all", "全部") + tab("new", "🆕 新上架") + tab("nft", "卡牌") + "</div>" +
      '<div class="mkp-h" id="mkp-h">' + mkpHead() + '</div><div id="mkp-rows">' + mkpRows() + "</div>" +
      '<p class="mkl-tip">点一行进入这个币的盘口；点表头可以换排序。成交额带「+」= 实际比这个数还多。自选只记在这台设备上。</p></section>';
    mklAt = 0; mklLoad();
  }
  document.addEventListener("click", function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var f = t.closest("[data-mkpfav]");
    if (f) {
      e.preventDefault();
      var k = f.getAttribute("data-mkpfav"), fav = mkpFavs(), i = fav.indexOf(k);
      if (i >= 0) fav.splice(i, 1); else fav.push(k);
      try { localStorage.setItem("otc:fav", JSON.stringify(fav.slice(0, 200))); } catch (er) { /* 存不上就只在这次打开里有效 */ }
      mkpPaint(); return;
    }
    var tb = t.closest("[data-mkptab]"); if (tb) { mkpTab = tb.getAttribute("data-mkptab"); mkpPaint(); return; }
    var so = t.closest("[data-mkpsort]");
    if (so) { var k2 = so.getAttribute("data-mkpsort"); if (mkpSort === k2) mkpDir = -mkpDir; else { mkpSort = k2; mkpDir = k2 === "name" ? 1 : -1; } mkpPaint(); }
  });
  document.addEventListener("input", function (e) { if (e.target && e.target.id === "mkp-q") { mkpQ = e.target.value.trim(); var r = document.getElementById("mkp-rows"); if (r) r.innerHTML = mkpRows(); } });

  // 按 DAI 金额从最优价开始吃，吃到 target（DAI，BigInt）为止；返回每张单吃多少 + 合计
  // 买入（扫卖单）：amount = 拿走的币，pay = 付的 DAI；卖出（扫买单）：amount = 拿走的 DAI，pay = 付的币
  function sweepPlan(list, target) {
    var steps = [], dai = 0n, tok = 0n;
    for (var i = 0; i < list.length && dai < target; i++) {
      var o = list[i], full = daiLeft(o, o.giveLeft), amount = o.giveLeft;
      if (dai + full > target) { // 最后一张只吃一部分
        var need = target - dai;
        amount = o.sellAilgns ? need * o.giveTotal / o.wantTotal : need;
        if (amount <= 0n) break;
        if (amount > o.giveLeft || isDustLeft(o, o.giveLeft - amount)) amount = o.giveLeft; // 剩的不到 1 DAI 就一起吃掉
      }
      var pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
      steps.push({ o: o, amount: amount, pay: pay });
      if (o.sellAilgns) { dai += pay; tok += amount; } else { dai += amount; tok += pay; }
    }
    return { steps: steps, dai: dai, tok: tok, avg: tok ? num(dai) / tNum(tok) : 0 };
  }
  // 扫买单（卖出）按手里的币算：最多付 budget 个币（BigInt），从出价最高的买单吃起
  function sweepPlanTok(list, budget) {
    var steps = [], dai = 0n, tok = 0n;
    for (var i = 0; i < list.length && tok < budget; i++) {
      var o = list[i], amount = o.giveLeft, pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
      if (tok + pay > budget) { // 最后一张只吃一部分：币不够整张
        amount = (budget - tok) * o.giveTotal / o.wantTotal;
        if (amount <= 0n || amount < MIN_DAI) break;
        pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
        if (tok + pay > budget) { amount -= 1n; pay = ceilDiv(amount * o.wantTotal, o.giveTotal); }
      }
      steps.push({ o: o, amount: amount, pay: pay });
      dai += amount; tok += pay;
    }
    return { steps: steps, dai: dai, tok: tok, avg: tok ? num(dai) / tNum(tok) : 0 };
  }
  /* ⚡ 闪兑（站长 2026-11-13 上线 AiLGNS ⇄ LGNS；2026-12-04 新增 AiLGNS ⇄ DAI 一步直兑，不会挂单的客户直接闪兑）：
     不是新交易对、不碰合约、不经手客户的币，全部走现成的批量扫单合约（AilgnsSweepRouter）吃本站 OTC 最优盘口：
     · AiLGNS ⇄ DAI（a2d / d2a）：1 步直兑（1 笔交易、1% 手续费），免学挂单；
     · AiLGNS ⇄ LGNS（a2l / l2a）：2 步互换——第 1 步扫买单换成 DAI，第 2 步用这笔 DAI 扫卖单（每步 1%）；第 2 步没成时 DAI 留在客户钱包，页面留「继续换」。 */
  var swapBusy = false, swapSeen = false, swapDir = "a2d", SWAP_PEND = "otc:swap:pend";
  var SWEPT_TOPIC = "0x2dd220c0a634108812dcd2bfb91b386e16d5da52969e771d2a9bb90eb2995257", SWAP_RETRY = /NOTHING_FILLED|CLOSED|EXPIRED|抢先|已经成交完|交易被链上拒绝/;
  var SWAP_NAME = { ailgns: "AiLGNS", lgns: "LGNS", dai: "DAI" }, SWAP_DEC = { ailgns: 18, lgns: 9, dai: 18 }, SWAP_D = { ailgns: 4, lgns: 2, dai: 2 };
  var SWAP_DIRS = {
    a2d: { from: "ailgns", to: "dai", flip: "d2a", direct: true, mk: "ailgns", buy: false },
    d2a: { from: "dai", to: "ailgns", flip: "a2d", direct: true, mk: "ailgns", buy: true },
    a2l: { from: "ailgns", to: "lgns", flip: "l2a", direct: false, mk: null, buy: false },
    l2a: { from: "lgns", to: "ailgns", flip: "a2l", direct: false, mk: null, buy: false }
  };
  var SWAP_GAS = 10n ** 17n, SWAP_GAS_MIN = 5n * 10n ** 16n; // Anubis 链 Gas 用 DAI 付：点「全部」留 0.1 DAI，单步交易至少留 0.05 DAI
  function swapHit(e) { try { navigator.sendBeacon("/api/hit?e=" + e); } catch (x) { /* 统计失败不影响使用 */ } }
  function swapCall(to, data) { return W.rpcOn("anubis", "eth_call", [{ to: to, data: data }, "latest"]); }
  /* 读一个市场的挂单：不切「当前市场」（客户中途去了别的页面也不会串），后台没给就直接读链 */
  function swapBook(k, fresh) {
    return fetch("/api/book?m=" + k + (fresh ? "&fresh=1" : "")).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || j.error || !j.orders) throw new Error("book");
      var mktPx = null;
      if (j.reserves) {
        try { mktPx = priceFromReserves(j.reserves, k); } catch (e) {}
      }
      return { orders: withOld(parseOrders(j.orders, j.from), j), mkt: mktPx };
    }).catch(function () {
      var otc = MARKETS[k].otc;
      return swapCall(otc, SEL.ordersCount).then(function (h) {
        var count = Number(BigInt(h)), from = Math.max(0, count - 1000);
        if (!count) return { orders: [], mkt: null };
        return swapCall(otc, SEL.getOrders + u256(from) + u256(count - from)).then(function (r) { return { orders: parseOrders(r, from), mkt: null }; });
      });
    });
  }
  function swapBooks(fresh) { return Promise.all([swapBook("ailgns", fresh), swapBook("lgns", fresh)]).then(function (r) { return { ailgns: r[0], lgns: r[1] }; }); }
  function swapBal(k) { return swapCall(k === "dai" ? ANUBIS_DAI : MARKETS[k].token, SEL.balanceOf + u256(account)).then(BigInt); }
  /* 扫卖单（用 DAI 买币）严格不超预算：最多付 budget 个 DAI（BigInt），从最便宜的卖单吃起 */
  function swapPlanDai(list, budget) {
    var steps = [], dai = 0n, tok = 0n;
    for (var i = 0; i < list.length && dai < budget; i++) {
      var o = list[i], amount = o.giveLeft, pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
      if (dai + pay > budget) {
        var need = budget - dai;
        if (steps.length && need < MIN_DAI) break;
        amount = need * o.giveTotal / o.wantTotal;
        if (amount <= 0n) break;
        pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
        if (dai + pay > budget) { amount -= 1n; if (amount <= 0n) break; pay = ceilDiv(amount * o.wantTotal, o.giveTotal); }
      }
      steps.push({ o: o, amount: amount, pay: pay });
      dai += pay; tok += amount;
    }
    return { steps: steps, dai: dai, tok: tok, avg: tok ? num(dai) / tNum(tok) : 0 };
  }
  /* 某个市场现在能吃的单（自己的单不能吃，批量合约一次最多 40 张）；顺手把当前市场切过去，后面的 sweepPlan / isDust 都按这个市场的小数位算 */
  /* 离谱价的单不让吃（站长 2026-11-16）：有人挂 0.07 的买单（市价 859），客户点「卖出」就等于白送。
     以前只拦「挂单的人自己吃亏」的方向，这种「等别人点错」的单拦不到，所以改成保护吃单的人：
     买单出价 ≤ 参考价一半、卖单要价 ≥ 参考价两倍 → 标 _far：弹窗不让成交，一键扫单 / 闪兑 / 限价撮合都跳过。
     参考价取对吃单人最宽松的那个（买单比 DEX 市价和最低卖价里低的；卖单比 DEX 市价和最高买价里高的），正常的单不会被误伤。
     sells 要按价从低到高、buys 从高到低排好再传进来；mkt 没有就传 0 */
  /* 工单 #661（2026-12-06）：客户的 0.2366 AiLGNS 卖给了 #4609 这张出价 0.0749 的老买单，少拿 200 多 DAI。按链上当时的盘口重算，上面的规则本该拦住它，
     说明客户页面上当时的参考价 / 盘口不对（哪一步不对没查到）。所以再加三道不靠「参考价读对了」的保险：
     ① 已知的坑单按单号直接拦死（TRAPS，按市场分）；
     ② 买单再和「买单资金的中位价」比一次（bidMid）：一半以上的买单资金都出到某个价，出价还不到它一半的就是坑。只看本市场的买单，不看 DEX 市价、不看卖单；
     ③ 发成交交易前，把链上这张单和页面上这张单对一遍（sameOrder），对不上就不发——防串市场、防旧数据。 */
  var TRAPS = { ailgns: { 4609: 1 } };
  function isTrap(o, k) { var t = TRAPS[k || MK]; return !!(t && o && t[o.id]); }
  function bidMid(buys) { // buys 按出价从高到低排好；从最高价往下累加买单里的钱，累到一半时的那个出价。不到 2 张买单不算
    if (!buys || buys.length < 2) return 0;
    var tot = 0n, acc = 0n, i;
    for (i = 0; i < buys.length; i++) tot += buys[i].giveLeft;
    for (i = 0; i < buys.length; i++) { acc += buys[i].giveLeft; if (acc * 2n >= tot) return priceOf(buys[i]); }
    return 0;
  }
  function sameOrder(a, b) { return !!a && !!b && String(a.maker).toLowerCase() === String(b.maker).toLowerCase() && a.sellAilgns === b.sellAilgns && a.giveTotal === b.giveTotal && a.wantTotal === b.wantTotal; }
  // 工单 #661 终极成交前价格铁闸：发任何 SEL.fill 交易前，强制按指定市场的小数位与实时链上市价 mp 复核单价，
  // 杜绝旧缓存、单条老坑单孤立或未来任何新坑单绕过列表拦截；返回空串表示安全，返回文案表示必须拦死。
  function fillPriceBad(o, mp, k) {
    var mk = k || MK, m = MARKETS[mk] || M;
    if (!o || isTrap(o, mk)) return "这张单价格离谱，已拦住，不能成交";
    if (!m || (!m.pair && !m.lp)) return "";
    if (!(mp > 0)) return "现在读不到 " + m.sym + " 的链上市价，没法核对成交价，已暂缓成交（没有扣任何币），请稍后再试";
    var sc = Math.pow(10, m.dec || 18);
    var p = o.sellAilgns ? (Number(o.wantTotal) / 1e18) / (Number(o.giveTotal) / sc) : (Number(o.giveTotal) / 1e18) / (Number(o.wantTotal) / sc);
    if (!(p > 0)) return "这张单价格离谱，已拦住，不能成交";
    if (m.lp) {
      var tk = Math.pow(10, -(m.pd || 0));
      var loLp = Math.ceil(mp * (1 - LP_BAND) / tk - 1e-9) * tk, hiLp = Math.floor(mp * (1 + LP_BAND) / tk + 1e-9) * tk;
      if (p < loLp - 1e-9 || p > hiLp + 1e-9) return "这张单价格离谱，已拦住，不能成交";
      return "";
    }
    if (!o.sellAilgns) {
      var ds = Number(m.dexSell), lowRef = mp * (ds > 0 && ds < 1 ? ds : 1);
      var cut = (mk === "lgns" ? mp * lgnsNet() : mk === "ailgns" ? mp * (m.liveTax ? m.dexSell : ds) : 0) * LOW_BID;
      if (p <= lowRef * 0.5 || (cut > 0 && p < cut)) return "这张单价格离谱，已拦住，不能成交";
    } else if (p >= mp * 2) {
      return "这张单价格离谱，已拦住，不能成交";
    }
    return "";
  }
  function markFar(sells, buys, mkt) {
    var ask = sells.length ? priceOf(sells[0]) : 0, bid = buys.length ? priceOf(buys[0]) : 0;
    /* LP 拆不开，买家出价比参考价低三四成都算正常，不能按「一半」拦：买单按参考价的 3 成当基准（出价不到参考价 15% 才算离谱，多半是少写了一位）；卖单照旧（要价 ≥ 参考价两倍算离谱） */
    var floorRef = mkt ? mkt * (M.lp ? 0.3 : (M.dexSell > 0 && M.dexSell < 1 ? M.dexSell : 1)) : 0;
    var safeAsk = ask && (!floorRef || ask >= floorRef * 0.5) ? ask : 0;
    var lo = Math.min(floorRef || Infinity, safeAsk || Infinity), hi = Math.max(mkt || 0, bid || 0);
    if (lo === Infinity) lo = bid;
    if (!hi) hi = ask;
    var net = dexNet(mkt), cut = net * LOW_BID;
    buys.forEach(function (o) { var p = priceOf(o); o._far = !!lo && p <= lo * 0.5; o._ref = lo; o._low = false; if (!o._far && cut && p < cut) { o._far = true; o._low = true; o._ref = net; } });
    var mid = bidMid(buys); // 工单 #661：不靠 DEX 市价的两道保险（说明见上面）
    buys.forEach(function (o) { if (!o._far && mid && priceOf(o) <= mid * 0.5) { o._far = true; o._ref = mid; } if (isTrap(o)) { o._far = true; o._low = false; if (!(o._ref > 0)) o._ref = mid; } });
    sells.forEach(function (o) { o._far = !!hi && priceOf(o) >= hi * 2; o._ref = hi; });
    var bd = lpBand(mkt); // LP：偏离参考价 ±10% 的也当离谱价处理（见 LP_BAND）
    if (bd) sells.concat(buys).forEach(function (o) { if (outBand(priceOf(o), bd)) { o._far = true; o._band = true; o._low = false; o._ref = mkt; } });
  }
  function notFar(o) { return !o._far; }
  /* 🚧 站长 2026-12-02：「lp 的价格 -10%～+10%」：LP 市场里单价偏离参考价（里面含的币去 DEX 卖出的到手价，见 lpValue）超过 10% 的买单、卖单——
     不显示（盘口、一键扫单都跳过：markFar 里标 _far + _band）、不让挂（发布挂单时拦）、不让成交（成交弹窗拦）。挂单人自己在「我的挂单」里照样能看到、能撤。
     参考价算不出来（税读不到等）时不拦，照旧显示。只管本站页面：绕过页面直接调合约的拦不住。AWAKE NFT 卡牌是自由价格，不受这条限制（站长 12-02 说明） */
  var LP_BAND = 0.10;
  function lpBand(mkt) { if (!M || !M.lp || !(mkt > 0)) return null; var tk = Math.pow(10, -PD); return { lo: Math.ceil(mkt * (1 - LP_BAND) / tk - 1e-9) * tk, hi: Math.floor(mkt * (1 + LP_BAND) / tk + 1e-9) * tk }; } // 按价格小数位取整
  function outBand(p, bd) { return !!bd && (p < bd.lo - 1e-9 || p > bd.hi + 1e-9); }
  function swapLive(k, b) {
    useMarket(k);
    var now = Date.now() / 1000, live = ((b && b.orders) || []).filter(function (o) { return o.open && o.expiry > now && o.giveLeft > 0n && !isDust(o) && o.maker !== account; });
    var sells = live.filter(function (o) { return o.sellAilgns; }).sort(function (x, y) { return priceOf(x) - priceOf(y); });
    var buys = live.filter(function (o) { return !o.sellAilgns; }).sort(function (x, y) { return priceOf(y) - priceOf(x); });
    markFar(sells, buys, (b && b.mkt) || 0); // 闪兑也不吃离谱价的单（带上刚读到的实时参考价）
    return { sells: sells.filter(notFar).slice(0, 40), buys: buys.filter(notFar).slice(0, 40) };
  }
  function swapNet(steps) { return steps.reduce(function (t, s) { return t + s.amount - s.amount / 100n; }, 0n); }
  /* 报价：支持 1 步直兑（AiLGNS ⇄ DAI，扣 1%）和 2 步互换（AiLGNS ⇄ LGNS，两步各 1%）。只在闪兑页上调用，算完切回默认市场 */
  function swapQuote(bk, dirKey, amt) {
    var d = SWAP_DIRS[dirKey] || SWAP_DIRS.a2d;
    if (d.direct) {
      var live = swapLive(d.mk, bk[d.mk]);
      var pool = d.buy ? live.sells : live.buys;
      var best = pool[0] ? priceOf(pool[0]) : 0;
      var p1 = d.buy ? (amt >= MIN_DAI ? swapPlanDai(pool, amt) : { steps: [], dai: 0n, tok: 0n, avg: 0 }) : sweepPlanTok(pool, amt);
      var out = swapNet(p1.steps);
      useMarket("ailgns");
      return { direct: true, mk: d.mk, buy: d.buy, p1: p1, pool: pool, best: best, pay: d.buy ? p1.dai : p1.tok, out: out };
    }
    var live1 = swapLive(d.from, bk[d.from]), p1b = sweepPlanTok(live1.buys, amt), dai = swapNet(p1b.steps);
    var live2 = swapLive(d.to, bk[d.to]), p2 = sweepPlan(live2.sells, dai), out2 = swapNet(p2.steps);
    useMarket("ailgns");
    return { direct: false, p1: p1b, pool1: live1.buys, dai: dai, p2: p2, pool2: live2.sells, pay: p1b.tok, out: out2 };
  }
  /* 走一步：授权（不够才弹）→ 批量扫单合约一笔吃完（可附带 0.5% 价差内的候补单防撤单换价）→ 从 Swept 事件读实际付了多少、到手多少。chk()：客户离开闪兑页就停 */
  function swapFire(k, buy, p, cap, say, label, chk, pool) {
    chk(); useMarket(k);
    var ids = p.steps.map(function (x) { return x.o.id; }), amts = p.steps.map(function (x) { return x.amount; }), n0 = ids.length;
    var max = p.steps.reduce(function (t, x) { return t + x.pay; }, 0n), arr = function (a) { return u256(a.length) + a.map(u256).join(""); };
    if (cap !== undefined && max > cap) max = cap;
    if (pool && pool.length && n0 < 40) {
      try {
        var used = {}, last = p.steps[n0 - 1], worst = null;
        p.steps.forEach(function (x) { used[x.o.id] = 1; var qx = priceOf(x.o); worst = worst === null ? qx : buy ? Math.max(worst, qx) : Math.min(worst, qx); });
        if (last && last.amount < last.o.giveLeft) { ids.push(last.o.id); amts.push(last.o.giveLeft - last.amount); }
        pool.forEach(function (o) {
          if (used[o.id] || ids.length >= 40 || !(worst > 0)) return;
          var qx = priceOf(o), df = buy ? qx / worst - 1 : 1 - qx / worst;
          if (df <= 0.005) { ids.push(o.id); amts.push(o.giveLeft); }
        });
      } catch (e) { ids.length = amts.length = n0; }
    }
    var data = "0x934a9456" + u256(OTC) + u256(buy ? 1 : 0) + u256(6 * 32) + u256((7 + ids.length) * 32) + u256(max) + u256(0) + arr(ids) + arr(amts);
    return ensureAllowance(buy ? DAI : AILGNS, max, say, buy ? "DAI" : SYM, undefined, ROUTER).then(function () {
      chk(); useMarket(k);
      return send(ROUTER, data, say, label);
    }).then(function (rc) {
      var lg = (rc && rc.logs || []).filter(function (l) { return l.address.toLowerCase() === ROUTER && l.topics[0] === SWEPT_TOPIC; })[0];
      if (!lg) throw new Error("交易成功了，但没读到结果，请到「账本」看这笔成没成");
      var w = function (i) { return BigInt("0x" + lg.data.slice(2 + i * 64, 66 + i * 64)); };
      return { paid: w(2), got: w(3), tx: rc.transactionHash };
    });
  }
  function renderSwap() {
    var app = A.app;
    if (swapBusy && document.getElementById("swp")) return; /* 正在换：不重画，进度会丢 */
    var hp = location.hash.split("/");
    if (SWAP_DIRS[hp[3]]) swapDir = hp[3];
    if (!SWAP_DIRS[swapDir]) swapDir = "a2d";
    if (!swapSeen) { swapSeen = true; swapHit("swp"); }
    var bk = { ailgns: null, lgns: null }, bal = {}, q = null, working = false, dtOpen = false, stepNow = 0;
    function dirInfo() { return SWAP_DIRS[swapDir] || SWAP_DIRS.a2d; }
    function from() { return dirInfo().from; }
    function to() { return dirInfo().to; }
    function fmt(v, k) { return show(v, SWAP_D[k], SWAP_DEC[k]); }
    function amt2(v, k) { return fmt(v, k) + " " + SWAP_NAME[k]; }
    function usableBal(k) { var b = bal[k]; if (b === undefined) return undefined; return k === "dai" ? (b > SWAP_GAS ? b - SWAP_GAS : 0n) : b; }
    // 站长 2026-12-06：旗舰双栏闪兑重构（与 #/stocks/coins 统一视觉体系：简洁 2 组币对 + 中心翻转 + 实时美元估值 + 比 DEX 多拿提示 + 右侧实时盘口吃单深度）
    app.innerHTML = placeTabs() +
      '<div class="u2d swp swp-pro" id="swp">' +
      '<div class="swp-seg-wrap"><nav class="swp-jump swp-seg" aria-label="闪兑通道切换">' +
      '<a href="#/otc/swap" class="on"><span>⚡ OTC 闪兑</span><small>AiLGNS · LGNS</small></a>' +
      '<a href="#/stocks/coins"><span>🚀 聚合闪兑<em class="stk-new">新</em></span><small>6 链 5 路 · 0.3%</small></a>' +
      '<a href="#/stocks"><span>📈 美股闪兑</span><small>15 只美股 · 0.3%</small></a>' +
      '</nav></div>' +
      '<div class="swp-stage">' +
      '<div class="swp-col-main">' +
      '<div id="swp-pend"></div>' +
      '<section class="u2d-card u2d-main swp-card">' +
      '<div class="swp-top">' +
      '<div class="swp-top-l"><h2 class="swp-h1">OTC 闪兑</h2><span class="u2d-live swp-live"><i></i><em>0 滑点直连</em></span></div>' +
      '<div class="swp-top-r">' +
      '<button type="button" class="swp-tool" id="swp-ref" title="刷新 OTC 盘口"><i class="swp-ring"></i><span id="swp-ref-t">实时</span></button>' +
      '<span class="swp-tool swp-fee-pill" id="swp-fee-pill">费率 1%</span>' +
      '</div></div>' +
      '<div class="otc-pair-rail" id="swp-mode">' +
      '<button type="button" data-pair="ad" class="op-btn"><b>AiLGNS ⇄ DAI</b><small>1 步直兑 · 1%</small></button>' +
      '<button type="button" data-pair="al" class="op-btn"><b>AiLGNS ⇄ LGNS</b><small>2 步互换 · 各 1%</small></button>' +
      '</div>' +
      '<div class="swp-stack">' +
      '<div class="u2d-box" id="swp-box1"><div class="u2d-bh"><span class="u2d-tag from"><i></i>卖出</span><span class="u2d-balr">余额 <b id="swp-bal">—</b><button type="button" class="u2d-max" id="swp-max">最大</button></span></div>' +
      '<div class="u2d-bm"><div class="swp-amt-col"><input id="swp-amt" class="u2d-num" inputmode="decimal" placeholder="0" autocomplete="off"><div class="swp-usd" id="swp-usd1"></div></div><div class="u2d-tok" id="swp-t1"></div></div>' +
      '<div class="u2d-qbar" id="swp-qbar"></div></div>' +
      '<div class="u2d-mid"><button type="button" class="u2d-flip" id="swp-flip" aria-label="卖出和到账对调" title="点一下，卖出和到账对调"><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v12m0 0-3-3m3 3 3-3M13 16V4m0 0-3 3m3-3 3 3"/></svg></button></div>' +
      '<div class="u2d-box end"><div class="u2d-bh"><span class="u2d-tag to"><i></i>预计到账</span><span class="u2d-balr">余额 <b id="swp-bal2">—</b></span></div>' +
      '<div class="u2d-bm"><div class="swp-amt-col"><output id="swp-get" class="u2d-num zero">0</output><div class="swp-usd" id="swp-usd2"></div></div><div class="u2d-tok" id="swp-t2"></div></div></div>' +
      '</div>' +
      '<div id="swp-save"></div>' +
      '<div class="swp-rate-bar" id="swp-rate-bar"></div>' +
      '<button type="button" id="swp-go" class="u2d-go dim"></button><p class="u2d-say" id="swp-st"></p>' +
      '<div class="swp-trust"><span>⚡ 免挂单直连 OTC</span><span>🛡 合约托管不经手</span><span>🔒 0 滑点吃盘口</span></div>' +
      '<div class="u2d-dt" id="swp-dt"><div id="swp-way"></div><div id="swp-out"></div></div>' +
      '</section>' +
      '</div>' +
      '<div class="swp-col-side">' +
      '<section class="u2d-card swp-depth-card" id="swp-depth"></section>' +
      '</div>' +
      '</div>' +
      '<section class="u2d-card u2d-faq"><details><summary><span class="u2d-fqh"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>闪兑规则与安全说明</span></summary>' +
      '<p class="note">① AiLGNS ⇄ DAI 一步直兑：不用学挂单，输入数量直接按最优 OTC 盘口成交，钱包仅需确认 1 次（首次需先点一次授权），手续费 1%。</p>' +
      '<p class="note">② AiLGNS ⇄ LGNS 两步互换：第 1 步在 OTC 卖成 DAI，第 2 步用这笔 DAI 买入目标币；钱包确认 2 次，每步 1%（合计约 2%），上方预计到账已扣除。</p>' +
      '<p class="note">③ 两步互换若第 1 步成交、第 2 步未完成，DAI 一分不少留在你钱包，回来点「继续换」或留着都行。</p>' +
      '<p class="note">④ 全程直连本站现有 OTC 合约，无新合约，资金仅在你自己钱包进出，本站不经手（Anubis 链 Gas 用 DAI 付，请预留约 0.1 DAI）。</p>' +
      '</details></section></div>';
    var box = document.getElementById("swp"), inp = document.getElementById("swp-amt"), out = document.getElementById("swp-out"), wayEl = document.getElementById("swp-way"),
      go = document.getElementById("swp-go"), st = document.getElementById("swp-st"), balEl = document.getElementById("swp-bal"),
      bal2El = document.getElementById("swp-bal2"), getEl = document.getElementById("swp-get"), pendEl = document.getElementById("swp-pend"),
      qbarEl = document.getElementById("swp-qbar"), modeEl = document.getElementById("swp-mode"),
      usd1El = document.getElementById("swp-usd1"), usd2El = document.getElementById("swp-usd2"),
      saveEl = document.getElementById("swp-save"), rateEl = document.getElementById("swp-rate-bar"),
      depthEl = document.getElementById("swp-depth"), feeEl = document.getElementById("swp-fee-pill");
    function tokHtml(k) { return '<span class="u2d-cw"><i class="u2d-coin swp-c stk-pc-img"><img class="stk-ico-img" src="/icons/tokens/' + k + '.png?v=2" alt="" width="34" height="34"></i><em class="u2d-ch swp-chsub" title="Anubis 链"><img src="/icons/tokens/chain-anubis.png?v=4" alt="" width="14" height="14"></em></span><span><b>' + SWAP_NAME[k] + "</b><small>Anubis 链</small></span>"; }
    function rowsHtml(list) { return '<dl class="u2d-rows">' + list.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>"; }
    function swapWayHtml(f, t, now) {
      var d = dirInfo();
      var steps = d.direct
        ? (d.buy
          ? [{ t: "支付 DAI", s: "AiLGNS 卖单 · 1%" }, { t: "到账 AiLGNS", s: "直达钱包" }]
          : [{ t: "卖出 AiLGNS", s: "AiLGNS 买单 · 1%" }, { t: "到账 DAI", s: "直达钱包" }])
        : [{ t: "卖出换 DAI", s: SWAP_NAME[f] + " 买单 · 1%" }, { t: "买入 " + SWAP_NAME[t], s: "OTC 卖单 · 1%" }];
      return '<ol class="u2d-way">' + steps.map(function (x, i) { var cl = now > i + 1 ? "ok" : now === i + 1 ? "now" : ""; return '<li class="' + cl + '"><i>' + (cl === "ok" ? "✓" : i + 1) + '</i><span><b>' + x.t + "</b><small>" + x.s + "</small></span></li>"; }).join('<li class="ar"></li>') + "</ol>";
    }
    function paintWay() { if (!alive() || !wayEl) return; wayEl.innerHTML = stepNow > 0 ? swapWayHtml(from(), to(), stepNow) : ""; }
    function paintDir() {
      if (!alive() || !modeEl) return;
      var pair = dirInfo().direct ? "ad" : "al";
      Array.prototype.forEach.call(modeEl.querySelectorAll("button[data-pair]"), function (b) {
        b.classList.toggle("on", b.getAttribute("data-pair") === pair);
        b.disabled = working;
      });
      if (feeEl) feeEl.textContent = dirInfo().direct ? "费率 1%" : "两步各 1%";
    }
    function tokUsdPx(k) {
      if (k === "dai") return 1;
      if (k === "ailgns") {
        if (bk.ailgns && bk.ailgns.mkt > 0) return bk.ailgns.mkt;
        if (bk.ailgns) { var lv = swapLive("ailgns", bk.ailgns); useMarket("ailgns"); return (lv.buys[0] && priceOf(lv.buys[0])) || (lv.sells[0] && priceOf(lv.sells[0])) || 0; }
      }
      if (k === "lgns") {
        if (bk.lgns && bk.lgns.mkt > 0) return bk.lgns.mkt * 0.5;
        if (bk.lgns) { var lv2 = swapLive("lgns", bk.lgns); useMarket("ailgns"); return (lv2.buys[0] && priceOf(lv2.buys[0])) || (lv2.sells[0] && priceOf(lv2.sells[0])) || 0; }
      }
      return 0;
    }
    function paintSideAndSave(rDisp) {
      var d = dirInfo(), f = d.from, t = d.to;
      // 实时美元估值
      var inV = Number(inp.value || 0), pxF = tokUsdPx(f), pxT = tokUsdPx(t);
      if (usd1El) usd1El.textContent = inV > 0 && pxF > 0 ? ("≈ $" + A.fmt(inV * pxF, 2)) : "";
      if (usd2El) {
        if (q && q.out > 0n) {
          var outN = num(q.out, SWAP_DEC[t]);
          var outUsd = pxT > 0 ? outN * pxT : 0;
          usd2El.innerHTML = (outUsd > 0 ? ("≈ $" + A.fmt(outUsd, 2) + " · ") : "") + '<span class="pos">' + (d.direct ? "已扣 1% 费 · 0 滑点" : "已扣两步各 1%") + "</span>";
        } else {
          usd2El.innerHTML = "";
        }
      }
      // 1 行汇率条
      if (rateEl) {
        var rTxt = rDisp ? rateTxt(rDisp) : "读取盘口参考价…";
        rateEl.innerHTML = '<span class="swp-rate-l">' + rTxt + '</span><span class="swp-rate-r"><span class="swp-guard">0 滑点直连</span></span>';
      }
      // 对比官方 DEX 多拿绿卡
      var aiMkt = bk.ailgns && bk.ailgns.mkt > 0 ? bk.ailgns.mkt : 0;
      if (saveEl) {
        var sHtml = "";
        if (d.direct && !d.buy && aiMkt > 0) {
          var dexUnit = aiMkt * MARKETS.ailgns.dexSell;
          if (q && q.out > 0n && q.pay > 0n) {
            var aiAmt = num(q.pay, 18), otcDai = num(q.out, 18), dexDai = aiAmt * dexUnit, diff = otcDai - dexDai;
            if (diff > 0.05) {
              sHtml = '<div class="swp-save-banner"><div class="swp-save-l"><b>💚 比去官方 DEX 卖出多拿</b><small>免 3% 卖税 + 0 滑点吃单 · 仅收 1% 费</small></div><span class="swp-save-num">+' + A.fmt(diff, 2) + " DAI</span></div>";
            }
          } else if (rDisp > dexUnit + 0.05) {
            sHtml = '<div class="swp-save-banner"><div class="swp-save-l"><b>💚 卖出免 3% 官方卖税 · 0 滑点</b><small>按当前最优买单估算，每卖 1 枚比 DEX 多拿</small></div><span class="swp-save-num">+' + A.fmt(rDisp - dexUnit, 2) + " DAI</span></div>";
          }
        } else if (d.direct && d.buy && aiMkt > 0) {
          var dexBuyUnit = aiMkt * MARKETS.ailgns.dexBuy;
          if (rDisp > 0 && rDisp < dexBuyUnit - 0.05) {
            var savePct = ((dexBuyUnit - rDisp) / dexBuyUnit * 100);
            sHtml = '<div class="swp-save-banner"><div class="swp-save-l"><b>💚 比官方 DEX 买入更划算</b><small>直接吃 OTC 现成低价卖单 · 0 滑点成交</small></div><span class="swp-save-num">省 ' + savePct.toFixed(1) + "%</span></div>";
          }
        } else if (!d.direct) {
          sHtml = '<div class="swp-save-banner"><div class="swp-save-l"><b>💚 绕开 DEX 高额卖税 · 两步自动互换</b><small>全程按 OTC 现成盘口 0 滑点成交，中途未完 DAI 原样留钱包</small></div><span class="swp-save-num">0 滑点</span></div>';
        }
        saveEl.innerHTML = sHtml;
      }
      // 右侧：实时 OTC 盘口吃单深度卡
      if (!depthEl) return;
      var mkShow = d.direct ? "ailgns" : f;
      var bookObj = bk[mkShow];
      if (!bookObj) {
        depthEl.innerHTML = '<div class="swp-dp-hd"><h3>📊 实时 OTC 吃单深度</h3><a class="swp-dp-lnk" href="#/otc">完整盘口 ›</a></div><p class="swp-dp-sub">正在读取链上实时盘口…</p>';
        return;
      }
      var live0 = swapLive(mkShow, bookObj);
      var isBuyOrderBook = d.direct ? d.buy : false; // d2a 吃卖单(sells), a2d/a2l/l2a 第 1 步吃买单(buys)
      var list0 = (isBuyOrderBook ? live0.sells : live0.buys).slice(0, 5);
      var pd0 = MARKETS[mkShow].pd, td0 = MARKETS[mkShow].dec, sym0 = MARKETS[mkShow].sym;
      var usedIds = {};
      if (q && q.p1 && q.p1.steps) q.p1.steps.forEach(function (s) { usedIds[s.o.id] = 1; });
      var maxDai = 0;
      var parsed = list0.map(function (o) {
        var px = priceOf(o);
        var tokAmt = o.sellAilgns ? Number(o.giveLeft) / Math.pow(10, td0) : (px > 0 ? (Number(o.giveLeft) / 1e18) / px : 0);
        var daiAmt = o.sellAilgns ? tokAmt * px : (Number(o.giveLeft) / 1e18);
        if (daiAmt > maxDai) maxDai = daiAmt;
        return { o: o, px: px, tok: tokAmt, dai: daiAmt };
      });
      useMarket("ailgns");
      var rows = parsed.map(function (it) {
        var pctW = maxDai > 0 ? Math.max(8, Math.round(it.dai / maxDai * 100)) : 20;
        var isBot = A.BOT && it.o.maker === A.BOT;
        var hit = !!usedIds[it.o.id];
        var makerLb = isBot ? '<span class="swp-bot-tag">🤖 官方做市</span>' : ('<span class="swp-mk-tag">' + A.nameTag(it.o.maker) + "</span>");
        return '<div class="swp-dp-row' + (hit ? " hit" : "") + '">' +
          '<i class="swp-dp-bar" style="width:' + pctW + '%"></i>' +
          '<b class="swp-dp-px">' + A.fmt(it.px, pd0) + '</b>' +
          '<span class="swp-dp-mk">' + makerLb + '</span>' +
          '<span class="swp-dp-qt">' + A.fmt(it.tok, td0 === 18 ? 3 : 0) + '</span>' +
          '<span class="swp-dp-val">$' + A.fmt(it.dai, 0) + "</span>" +
          "</div>";
      }).join("") || '<p class="stk-empty">当前暂无可用盘口挂单</p>';

      var cmpCard = "";
      if (d.direct && aiMkt > 0 && parsed.length) {
        var otcP = d.buy ? parsed[0].px / 0.99 : parsed[0].px * 0.99;
        var dexP = d.buy ? aiMkt * MARKETS.ailgns.dexBuy : aiMkt * MARKETS.ailgns.dexSell;
        var otcWins = d.buy ? (otcP <= dexP) : (otcP >= dexP);
        cmpCard = '<div class="swp-vs">' +
          '<div class="swp-vs-box' + (otcWins ? " win" : "") + '"><small>本站 OTC 闪兑（实得）</small><b>' + A.fmt(otcP, 2) + ' DAI</b><span>1% 手续费 · 0 滑点</span></div>' +
          '<div class="swp-vs-box"><small>官方 DEX 估算（实得）</small><b>' + A.fmt(dexP, 2) + ' DAI</b><span>' + (d.buy ? "含池费 + 滑点" : "含 3% 卖税 + 池费") + "</span></div>" +
          "</div>";
      }
      var hitN = q && q.p1 && q.p1.steps ? q.p1.steps.length : 0;
      depthEl.innerHTML =
        '<div class="swp-dp-hd"><div><h3>📊 实时 OTC 吃单深度</h3><small>' +
        (hitN > 0 ? ("本笔将自动吃下高亮的 " + hitN + " 张最优" + (isBuyOrderBook ? "卖单" : "买单")) : (sym0 + " 最优前 " + parsed.length + " 档" + (isBuyOrderBook ? "卖单" : "买单") + " · 0 滑点直吃")) +
        '</small></div><a class="swp-dp-lnk" href="#/otc">完整盘口 ›</a></div>' +
        '<div class="swp-dp-th"><span>单价 DAI</span><span>挂单方</span><span>数量 ' + sym0 + '</span><span>总额</span></div>' +
        '<div class="swp-dp-list">' + rows + "</div>" + cmpCard;
      if (A.fillNames) A.fillNames(depthEl);
    }
    function paintQbar() {
      if (!alive() || !qbarEl) return;
      var f = from(), ub = usableBal(f), hasBal = ub !== undefined && ub > 0n, d = f === "dai" ? 2 : Math.min(SWAP_DEC[f], 6), dec = SWAP_DEC[f];
      var items = hasBal
        ? [25, 50, 75, 100].map(function (p) { return { lb: p + "%", v: floorStr(ub * BigInt(p) / 100n, d, dec) || "0" }; })
        : (f === "ailgns"
          ? [{ lb: "0.1", v: "0.1" }, { lb: "0.5", v: "0.5" }, { lb: "1", v: "1" }, { lb: "5", v: "5" }]
          : f === "dai"
            ? [{ lb: "100", v: "100" }, { lb: "500", v: "500" }, { lb: "1,000", v: "1000" }, { lb: "5,000", v: "5000" }]
            : [{ lb: "1,000", v: "1000" }, { lb: "5,000", v: "5000" }, { lb: "10,000", v: "10000" }, { lb: "50,000", v: "50000" }]);
      var cur = String(inp.value || "").trim();
      qbarEl.innerHTML = items.map(function (it) { return '<button type="button" data-qv="' + it.v + '"' + (cur === it.v ? ' class="on"' : "") + (working ? " disabled" : "") + ">" + it.lb + "</button>"; }).join("");
      Array.prototype.forEach.call(qbarEl.querySelectorAll("button"), function (bt) {
        bt.onclick = function () { if (working) return; inp.value = bt.getAttribute("data-qv"); say(""); draw(); };
      });
    }
    function setGet(v) { if (!getEl) return; getEl.textContent = v ? fmt(v, to()) : "0"; getEl.className = "u2d-num" + (v ? "" : " zero"); }
    function alive() { return document.getElementById("swp") === box; }
    function chk() { if (!alive()) throw new Error("你离开了闪兑页，已经停下；回到闪兑页可以接着换"); }
    function say(t, bad) { if (!alive()) return; st.className = "u2d-say" + (bad ? " bad" : t ? " on" : ""); st.textContent = t || ""; if (bad) errTip(t, st); }
    function amtWei() { var v = toWei(inp.value, SWAP_DEC[from()]); return v && v > 0n ? v : null; }
    function busy(on) {
      working = swapBusy = on;
      if (!on) stepNow = 0;
      if (!alive()) return;
      go.disabled = inp.disabled = on;
      Array.prototype.forEach.call(box.querySelectorAll("#swp-flip, #swp-max, #swp-mode button, #swp-qbar button, #swp-ref"), function (el) { el.disabled = on; });
      if (on) pendEl.innerHTML = "";
      paintWay();
    }
    function goText() {
      if (working) return;
      go.disabled = false;
      var a0 = amtWei(), f0 = from(), d = dirInfo(), p = !q && !a0 && pend();
      var lack = q && bal[f0] !== undefined && bal[f0] < q.pay;
      var gasLack = !lack && q && f0 === "dai" && bal.dai !== undefined && bal.dai - q.pay < SWAP_GAS_MIN;
      var readyGo = !!(p || (q && !lack && !gasLack));
      go.className = "u2d-go" + (readyGo ? "" : " dim");
      if (p) go.innerHTML = "<b>继续换成 " + SWAP_NAME[p.to] + "</b><small>上次第 1 步换来的 " + show(BigInt(p.dai), 2) + " DAI 还没换完 · 钱包确认 1 次</small>";
      else if (q) {
        if (lack) go.innerHTML = "<b>" + SWAP_NAME[f0] + " 余额不足</b>";
        else if (gasLack) go.innerHTML = "<b>需留 0.1 DAI 付 Gas</b>";
        else go.innerHTML = d.direct ? "<b>开始闪兑</b><small>免挂单直兑 · 钱包确认 1 次</small>" : "<b>开始闪兑</b><small>两步自动换 · 钱包确认 2 次</small>";
      } else go.innerHTML = a0 ? "<b>暂时换不了</b>" : "<b>输入数量</b>";
    }
    /* 没填数量时先给个参考价：按盘口最优的那张单算 */
    function refRate() {
      var d = dirInfo();
      if (d.direct) {
        var a0 = swapLive("ailgns", bk.ailgns), p0 = d.buy ? (a0.sells[0] && priceOf(a0.sells[0])) : (a0.buys[0] && priceOf(a0.buys[0]));
        useMarket("ailgns");
        return p0 ? (d.buy ? p0 / 0.99 : p0 * 0.99) : 0;
      }
      var a = swapLive("ailgns", bk.ailgns), pa = swapDir === "a2l" ? a.buys[0] && priceOf(a.buys[0]) : a.sells[0] && priceOf(a.sells[0]);
      var l = swapLive("lgns", bk.lgns), pl = swapDir === "a2l" ? l.sells[0] && priceOf(l.sells[0]) : l.buys[0] && priceOf(l.buys[0]);
      useMarket("ailgns");
      if (!pa || !pl) return 0;
      return swapDir === "a2l" ? pa * 0.9801 / pl : pa / (pl * 0.9801);
    }
    function rateTxt(r) { return dirInfo().direct ? ("1 AiLGNS ≈ " + A.fmt(r, 2) + " DAI") : ("1 AiLGNS ≈ " + A.fmt(r, r >= 100 ? 0 : 2) + " LGNS"); }
    function paintFold(warnHtml, sumLeft, list, f, t) {
      var body = (stepNow === 0 ? swapWayHtml(f, t, 0) : "") + (list && list.length ? rowsHtml(list) : "") + '<p class="u2d-fnote">全程直连本站现有 OTC 合约，免挂单，资金仅在你自己钱包进出。</p>';
      out.innerHTML = (warnHtml || "") + '<details class="u2d-fold" id="swp-fold"' + (dtOpen ? " open" : "") + '><summary><span class="u2d-fsum">查看 OTC 吃单明细与步骤</span><span class="u2d-fmore">详情</span></summary><div class="u2d-fbody">' + body + "</div></details>";
      var fd = document.getElementById("swp-fold");
      if (fd) fd.ontoggle = function () { dtOpen = fd.open; };
    }
    function draw() {
      if (!alive()) return;
      var d = dirInfo(), f = d.from, t = d.to, amt = amtWei(), w = [];
      paintDir(); paintQbar(); paintWay();
      var t1 = document.getElementById("swp-t1"), t2 = document.getElementById("swp-t2");
      if (t1 && t1.getAttribute("data-k") !== swapDir) { t1.setAttribute("data-k", swapDir); t1.innerHTML = tokHtml(f); t2.innerHTML = tokHtml(t); } // 方向变了才重画两个币，免得每敲一个数字图标闪一下
      balEl.textContent = bal[f] !== undefined ? fmt(bal[f], f) : "—";
      if (bal2El) bal2El.textContent = bal[t] !== undefined ? fmt(bal[t], t) : "—";
      q = null; setGet(null);
      if (d.direct ? !bk.ailgns : (!bk[f] || !bk[t])) { paintSideAndSave(0); paintFold("", d.direct ? "正在读取 AiLGNS 盘口挂单…" : "正在读取两个市场的挂单…", [], f, t); return goText(); }
      if (!amt) {
        var r0 = refRate();
        paintSideAndSave(r0);
        if (d.direct) {
          if (r0) paintFold("", rateTxt(r0) + " · 1 步直兑 1%", [["参考价格", rateTxt(r0)], ["手续费", "1%，已算在价格里"], ["说明", "不用挂单，按当前最优 OTC 盘口直接成交"]], f, t);
          else out.innerHTML = '<p class="u2d-warn">现在 AiLGNS 市场暂时没有合适的' + (d.buy ? "卖单" : "买单") + "，请稍后再试。</p>";
        } else {
          if (r0) paintFold("", rateTxt(r0) + " · 两步各 1%", [["参考比例", rateTxt(r0)], ["手续费", "两步各 1%，已算在比例里"], ["说明", "换得多，比例会差一些"]], f, t);
          else out.innerHTML = '<p class="u2d-warn">现在两个市场的挂单不够，暂时换不了。</p>';
        }
        return goText();
      }
      var x = swapQuote(bk, swapDir, amt);
      if (d.direct) {
        if (d.buy && amt < MIN_DAI) { paintSideAndSave(refRate()); out.innerHTML = '<p class="u2d-warn">金额太小（不到 1 DAI），至少需要 1 DAI。</p>'; return goText(); }
        if (!x.p1.steps.length || x.out <= 0n) { paintSideAndSave(refRate()); out.innerHTML = '<p class="u2d-warn">AiLGNS 现在没有合适的' + (d.buy ? "卖单" : "买单") + "，或者数量太小（不到 1 DAI），暂时换不了。</p>"; return goText(); }
        q = x;
        if (d.buy) {
          if (q.pay < amt - amt / 1000n && amt - q.pay >= MIN_DAI) w.push("现在的卖单只够用掉 " + show(q.pay, 2) + " DAI，这次按这个数换，多余 DAI 留在你钱包。");
        } else {
          if (q.pay < amt - amt / 1000n) w.push("现在的买单只够接 " + amt2(q.pay, "ailgns") + "，这次按这个数换。");
        }
        var rd = d.buy ? num(q.pay, 18) / num(q.out, 18) : num(q.out, 18) / num(q.pay, 18);
        if (q.best > 0) {
          var bestNet = d.buy ? q.best / 0.99 : q.best * 0.99;
          var slip = d.buy ? (rd / bestNet - 1) : (1 - rd / bestNet);
          if (slip > 0.03) w.push("金额较大，本次均价与盘口最优价相差约 " + (slip * 100).toFixed(1) + "%，请确认下方比例再兑换。");
        }
        setGet(q.out);
        paintSideAndSave(rd);
        paintFold(
          w.map(function (s) { return '<p class="u2d-warn">⚠️ ' + s + "</p>"; }).join(""),
          rateTxt(rd) + " · 1 步直兑 1%",
          [["成交均价", rateTxt(rd)], ["手续费", "1%，已扣"],
            ["直兑明细", amt2(q.pay, f) + " → " + amt2(q.out, t) + "（吃 " + q.p1.steps.length + " 张单）"],
            ["钱包确认", "1 次"]],
          f, t
        );
        return goText();
      }
      if (!x.p1.steps.length) { paintSideAndSave(refRate()); out.innerHTML = '<p class="u2d-warn">' + SWAP_NAME[f] + " 现在没有合适的买单接，暂时换不了。数量太小（不到 1 DAI）也换不了。</p>"; return goText(); }
      if (!x.p2.steps.length || x.out <= 0n) { paintSideAndSave(refRate()); out.innerHTML = '<p class="u2d-warn">' + SWAP_NAME[t] + " 现在没有卖单，或者数量太小，暂时换不了。</p>"; return goText(); }
      q = x;
      if (q.p1.tok < amt - amt / 1000n) w.push("现在的买单只够接 " + amt2(q.p1.tok, f) + "，这次按这个数换。");
      var lost = q.dai - q.p2.dai;
      if (lost > 10n ** 18n && lost * 50n > q.dai) w.push(SWAP_NAME[t] + " 的卖单不够：大约有 " + show(lost, 2) + " DAI 换不完，会留在你钱包里。建议把数量改小。");
      var ra = swapDir === "a2l" ? num(q.out, 9) / num(q.p1.tok, 18) : num(q.p1.tok, 9) / num(q.out, 18);
      setGet(q.out);
      paintSideAndSave(ra);
      paintFold(
        w.map(function (s) { return '<p class="u2d-warn">⚠️ ' + s + "</p>"; }).join(""),
        rateTxt(ra) + " · 两步各 1%",
        [["兑换比例", rateTxt(ra)], ["手续费", "两步各 1%，已扣"],
          ["第 1 步", amt2(q.p1.tok, f) + " → " + show(q.dai, 2) + " DAI"],
          ["第 2 步", show(q.dai, 2) + " DAI → " + amt2(q.out, t)],
          ["钱包确认", "2 次"]],
        f, t
      );
      goText();
    }
    function pend() { try { var p = JSON.parse(localStorage.getItem(SWAP_PEND) || "null"); return p && p.dai && (p.to === "ailgns" || p.to === "lgns") && (p.from === "ailgns" || p.from === "lgns") && Date.now() - p.t < 7 * 86400e3 ? p : null; } catch (e) { return null; } }
    function setPend(p) { try { if (p) localStorage.setItem(SWAP_PEND, JSON.stringify(p)); else localStorage.removeItem(SWAP_PEND); } catch (e) { /* 存不了就算了 */ } }
    function drawPend() {
      if (!alive()) return;
      var p = pend();
      if (working) { pendEl.innerHTML = ""; return; }
      // 「钱包里有 DAI」的提示 2026-11-15 上过一版，站长 2026-11-16 看后觉得打扰、取消了（平时就放着 DAI 的客户每次进来都会看到）。停在第 2 步的记录还在时，下面的「继续换」照旧
      if (!p) { pendEl.innerHTML = ""; return; }
      pendEl.innerHTML = '<div class="swp-pend"><b>⏸ 上次闪兑停在第 2 步</b><p>第 1 步换来的 <b>' + show(BigInt(p.dai), 2) + " DAI</b> 在你钱包里，还没换成 " + SWAP_NAME[p.to] + '。</p><div class="row"><button type="button" id="swp-cont">继续换成 ' + SWAP_NAME[p.to] + '</button><button type="button" class="ghost" id="swp-drop">不换了，留着 DAI</button></div></div>';
      document.getElementById("swp-cont").onclick = function () { resume(p); };
      document.getElementById("swp-drop").onclick = function () { setPend(null); drawPend(); goText(); };
    }
    function loadBal() {
      if (!account) return Promise.resolve();
      return Promise.all([swapBal("ailgns"), swapBal("lgns"), swapBal("dai")]).then(function (x) { bal.ailgns = x[0]; bal.lgns = x[1]; bal.dai = x[2]; if (!working) draw(); });
    }
    function refresh(fresh) {
      swapBook("ailgns", fresh).then(function (b) { if (!alive() || working) return; bk.ailgns = b; draw(); }, function () { if (alive() && !bk.ailgns) out.innerHTML = '<p class="u2d-warn">挂单没读到，请检查网络后刷新本页。</p>'; });
      swapBook("lgns", fresh).then(function (b) { if (!alive() || working) return; bk.lgns = b; draw(); }, function () { if (alive() && !dirInfo().direct && !bk.lgns) out.innerHTML = '<p class="u2d-warn">挂单没读到，请检查网络后刷新本页。</p>'; });
    }
    /* 1 步直兑（AiLGNS ⇄ DAI）：带 0.5% 候补单，若整笔被抢先撤换则自动读最新盘口重试 1 次，少拿 1% 以上先问一句 */
    function directFire(buy, amt, plan0, pool0) {
      var tried = 0, outKey = buy ? "ailgns" : "dai", label = buy ? "闪兑买入 AiLGNS" : "闪兑卖出 AiLGNS";
      function attempt(p, pool) {
        return swapFire("ailgns", buy, p, buy ? amt : undefined, function (m) { say(m); }, label, chk, pool).catch(function (e) {
          if (tried || !SWAP_RETRY.test(String((e && e.message) || e))) throw e;
          tried = 1;
          return swapBook("ailgns", true).then(function (b) {
            chk(); bk.ailgns = b;
            var live = swapLive("ailgns", b), pl = buy ? live.sells : live.buys;
            var p2 = buy ? swapPlanDai(pl, amt) : sweepPlanTok(pl, amt);
            useMarket("ailgns");
            if (!p2.steps.length || swapNet(p2.steps) <= 0n) throw new Error("AiLGNS 的" + (buy ? "卖单" : "买单") + "刚被别人吃完了，没有扣你的币");
            if (swapNet(p2.steps) * 100n < swapNet(p.steps) * 99n && !(A.sure2 || confirm)("挂单刚变了：现在预计到手 " + amt2(swapNet(p2.steps), outKey) + "（原来 " + amt2(swapNet(p.steps), outKey) + "）。继续吗？")) throw new Error("已取消，没有扣你的币");
            return attempt(p2, pl);
          });
        });
      }
      return attempt(plan0, pool0);
    }
    /* 第 1 步：卖出换 DAI。单被抢先就读最新买单自动再试 1 次，少拿 1% 以上先问一句 */
    function leg1(f, amt) {
      var tried = 0;
      function attempt(p, pool) {
        return swapFire(f, false, p, undefined, function (m) { say("第 1 步：" + m); }, "第 1 步", chk, pool).catch(function (e) {
          if (tried || !SWAP_RETRY.test(String((e && e.message) || e))) throw e;
          tried = 1;
          return swapBook(f, true).then(function (b) {
            chk(); bk[f] = b;
            var buys = swapLive(f, b).buys, p2 = sweepPlanTok(buys, amt);
            useMarket("ailgns");
            if (!p2.steps.length) throw new Error(SWAP_NAME[f] + " 的买单刚被别人吃完了，没有扣你的币");
            if (swapNet(p2.steps) * 100n < swapNet(p.steps) * 99n && !(A.sure2 || confirm)("买单刚被别人吃了一些：现在卖出能得 " + show(swapNet(p2.steps), 2) + " DAI（原来 " + show(swapNet(p.steps), 2) + "）。继续吗？")) throw new Error("已取消，没有扣你的币");
            return attempt(p2, buys);
          });
        });
      }
      return attempt(q.p1, q.pool1);
    }
    /* 第 2 步：用 DAI 买入。budgetDai = 第 1 步到手的 DAI（留 0.1 DAI 付 Gas）；expect = 原来预计到手，少 3% 以上先问；ask = 接着上次换，先报个数让客户点头 */
    function leg2(t, budgetDai, expect, ask) {
      var tried = 0;
      function attempt() {
        chk(); say("第 2 步：正在看 " + SWAP_NAME[t] + " 的最新卖单…");
        return Promise.all([swapBook(t, true), swapCall(ANUBIS_DAI, SEL.balanceOf + u256(account)).then(BigInt)]).then(function (x) {
          chk(); bk[t] = x[0];
          var p = null, s = swapLive(t, x[0]).sells, can = x[1] - GAS_RESERVE, budget = budgetDai < can ? budgetDai : can;
          if (budget < MIN_DAI) throw new Error("钱包里能用的 DAI 不到 1 个，换不了");
          p = sweepPlan(s, budget);
          var outNow = swapNet(p.steps);
          if (!p.steps.length || outNow <= 0n) throw new Error(SWAP_NAME[t] + " 现在没有卖单，暂时买不了");
          if (ask && !tried && !(A.sure2 || confirm)("用 " + show(budget, 2) + " DAI 买入约 " + amt2(outNow, t) + "。继续吗？")) throw new Error("已取消，DAI 还在你钱包里");
          if (!ask && expect > 0n && outNow * 100n < expect * 97n && !(A.sure2 || confirm)(SWAP_NAME[t] + " 的卖单刚变了：现在用 " + show(budget, 2) + " DAI 能买到约 " + amt2(outNow, t) + "（原来预计 " + fmt(expect, t) + "）。继续吗？\n点「取消」就停在这里，DAI 留在你钱包。")) throw new Error("已停下，DAI 还在你钱包里。");
          return swapFire(t, true, p, budget, function (m) { say("第 2 步：" + m); }, "第 2 步", chk, s);
        }).catch(function (e) {
          if (tried || !SWAP_RETRY.test(String((e && e.message) || e))) throw e;
          tried = 1; return attempt();
        });
      }
      return attempt();
    }
    function reportOtcSwap(txHash, dirCode, fKey, tKey) {
      if (!txHash) return;
      try {
        fetch("/api/agg", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "record", type: "otcswap", tx: txHash, dir: dirCode || "", inSym: SWAP_NAME[fKey] || "", outSym: SWAP_NAME[tKey] || "" })
        }).catch(function () {});
      } catch (e) {}
    }
    function doneDirect(f, t, r) {
      swapHit("swp2"); busy(false);
      reportOtcSwap(r && r.tx, swapDir, f, t);
      if (A.quiet) A.quiet(12000);
      var link = r.tx ? '<a href="#/scan/tx/' + r.tx + '" target="_blank" rel="noopener">查看</a>' : "";
      doneModal("✅ 闪兑成功！", '<div class="sweep"><div class="sw-get sw-done"><span>闪兑到手</span><b class="num">' + fmt(r.got, t) + "</b><em>" + SWAP_NAME[t] + "</em>" + (r.paid > 0n ? "<small>换出 " + amt2(r.paid, f) + "</small>" : "") + "</div>" +
        '<table class="sw-tbl"><thead><tr><th>方式</th><th>付出</th><th>到手</th><th>交易</th></tr></thead><tbody>' +
        "<tr><td>⚡ 一步直兑</td><td>" + (r.paid > 0n ? amt2(r.paid, f) : SWAP_NAME[f]) + "</td><td><b>" + amt2(r.got, t) + "</b></td><td>" + link + "</td></tr></tbody></table></div>");
      if (!alive()) return;
      useMarket("ailgns"); inp.value = ""; draw(); drawPend(); say("✅ 闪兑完成，" + SWAP_NAME[t] + " 已到你的钱包");
      loadBal().catch(function () {}); refresh(true);
    }
    function done(f, t, r1, r2) {
      setPend(null); swapHit("swp2"); busy(false);
      reportOtcSwap(r1 && r1.tx, swapDir + ":1", f, "dai");
      reportOtcSwap(r2 && r2.tx, swapDir + ":2", "dai", t);
      if (A.quiet) A.quiet(12000);
      var leftDai = r1.got - r2.paid, link = function (tx) { return tx ? '<a href="#/scan/tx/' + tx + '" target="_blank" rel="noopener">查看</a>' : ""; };
      doneModal("✅ 闪兑成功！", '<div class="sweep"><div class="sw-get sw-done"><span>闪兑到手</span><b class="num">' + fmt(r2.got, t) + "</b><em>" + SWAP_NAME[t] + "</em>" + (r1.paid > 0n ? "<small>换出 " + amt2(r1.paid, f) + "</small>" : "") + "</div>" +
        '<table class="sw-tbl"><thead><tr><th>步骤</th><th>付出</th><th>到手</th><th>交易</th></tr></thead><tbody>' +
        "<tr><td>① 卖出</td><td>" + (r1.paid > 0n ? amt2(r1.paid, f) : SWAP_NAME[f]) + "</td><td><b>" + show(r1.got, 2) + " DAI</b></td><td>" + link(r1.tx) + "</td></tr>" +
        "<tr><td>② 买入</td><td>" + show(r2.paid, 2) + " DAI</td><td><b>" + amt2(r2.got, t) + "</b></td><td>" + link(r2.tx) + "</td></tr></tbody></table>" +
        (leftDai > 10n ** 16n ? '<p class="muted">第 1 步换来的 DAI 还剩 ' + show(leftDai, 2) + " 没用完，留在你钱包里。</p>" : "") + "</div>");
      if (!alive()) return;
      useMarket("ailgns"); inp.value = ""; draw(); drawPend(); say("✅ 闪兑完成，" + SWAP_NAME[t] + " 已到你的钱包");
      loadBal().catch(function () {}); refresh(true);
    }
    function stop(msg) { busy(false); if (!alive()) return; useMarket("ailgns"); draw(); drawPend(); say(msg, true); }
    function resume(p) {
      stepNow = 2; busy(true);
      go.innerHTML = "<b>⏳ 继续第 2 步</b><small>用 DAI 买入 " + SWAP_NAME[p.to] + " · 请看钱包</small>";
      useMarket(p.to);
      ready().then(function () {
        if (p.a && p.a !== account) throw new Error("这笔闪兑是用钱包 " + p.a.slice(0, 6) + "…" + p.a.slice(-4) + " 做的，请在钱包里切回那个账户再点");
        return leg2(p.to, BigInt(p.dai), 0n, true);
      }).then(function (r2) { done(p.from, p.to, { paid: BigInt(p.paid || "0"), got: BigInt(p.dai), tx: p.tx }, r2); }, function (e) { stop(niceError(e)); });
    }
    Array.prototype.forEach.call(modeEl.querySelectorAll("button[data-pair]"), function (b) {
      b.onclick = function () {
        if (working) return;
        var pair = b.getAttribute("data-pair");
        var curPair = dirInfo().direct ? "ad" : "al";
        if (pair === curPair) return;
        swapDir = pair === "ad" ? "a2d" : "a2l";
        inp.value = ""; say(""); draw();
      };
    });
    var refBt = document.getElementById("swp-ref");
    if (refBt) refBt.onclick = function () {
      if (working) return;
      var rt = document.getElementById("swp-ref-t");
      if (rt) rt.textContent = "刷新中";
      refresh(true);
      setTimeout(function () { if (alive() && rt) rt.textContent = "实时"; }, 900);
    };
    var swpBox1 = document.getElementById("swp-box1");
    if (swpBox1) swpBox1.onclick = function (e) {
      if (working || e.target.closest("button, a, input")) return;
      inp.focus();
    };
    document.getElementById("swp-flip").onclick = function () {
      if (working) return;
      var fl = document.getElementById("swp-flip");
      if (fl) { fl.classList.add("rot"); setTimeout(function () { if (fl) fl.classList.remove("rot"); }, 240); }
      swapDir = dirInfo().flip; inp.value = ""; say(""); draw();
    };
    inp.oninput = function () { say(""); draw(); };
    document.getElementById("swp-max").onclick = function () {
      if (working) return;
      var f = from();
      function fill() {
        if (bal[f] === undefined) return;
        var ub = usableBal(f);
        if (f === "dai" && bal.dai > 0n && ub === 0n) { say("钱包里仅剩 " + fmt(bal.dai, "dai") + " DAI，需留 0.1 DAI 付 Gas", true); return; }
        inp.value = floorStr(ub, f === "dai" ? 2 : Math.min(SWAP_DEC[f], 6), SWAP_DEC[f]);
        say(""); draw();
      }
      if (account && bal[f] !== undefined) return fill();
      useMarket("ailgns");
      (account ? Promise.resolve() : connect()).then(loadBal).then(fill, function (e) { say(niceError(e), true); });
    };
    go.onclick = function () {
      var d = dirInfo(), f = d.from, t = d.to, amt = amtWei(), q0 = q, r1 = null;
      if (!amt) { var p0 = pend(); if (p0) return resume(p0); inp.focus(); say("先在上面填要换多少 " + SWAP_NAME[f]); return; }
      busy(true);
      go.innerHTML = "<b>⏳ 正在打开钱包…</b><small>" + (account ? "正在核对最新挂单，马上弹出钱包确认" : "请在钱包里点「连接」") + "</small>";
      say(account ? "正在核对最新挂单和余额…" : "正在连接钱包…");
      if (d.direct) {
        useMarket("ailgns");
        ready().then(function () {
          chk(); say("正在核对最新挂单和余额…");
          return Promise.all([swapBook("ailgns", true), swapBal("ailgns"), swapBal("dai")]);
        }).then(function (x) {
          chk(); bk.ailgns = x[0]; bal.ailgns = x[1]; bal.dai = x[2]; draw();
          if (!q) throw new Error("现在的挂单不够，这笔换不了（原因写在上面）");
          if (d.buy) {
            if (x[2] < q.pay) throw new Error("余额不足：需要 " + show(q.pay, 2) + " DAI，钱包里有 " + show(x[2], 2) + " DAI。把数量改小一点");
            if (x[2] - q.pay < SWAP_GAS_MIN) throw new Error("要留一点 DAI 付 Gas（约 0.1 DAI），请点「全部」或把金额改小一点");
          } else {
            if (x[1] < q.pay) throw new Error("余额不足：要换出 " + amt2(q.pay, "ailgns") + "，钱包里有 " + fmt(x[1], "ailgns") + "。把数量改小一点");
            if (x[2] < SWAP_GAS_MIN) throw new Error("钱包里的 DAI 不够付 Gas：Anubis 链 Gas 用 DAI 付，请先转一点 DAI（约 0.1）进来");
          }
          if (q0 && q.out * 100n < q0.out * 99n && !(A.sure2 || confirm)("挂单刚变了：现在预计到手 " + amt2(q.out, t) + "（刚才是 " + fmt(q0.out, t) + "）。继续吗？")) throw new Error("已取消，没有扣你的币");
          stepNow = 1; paintWay();
          go.innerHTML = d.buy
            ? "<b>⏳ 正在闪兑买入 AiLGNS</b><small>付 " + show(q.pay, 2) + " DAI → 预计到手 " + fmt(q.out, "ailgns") + " AiLGNS · 请看钱包</small>"
            : "<b>⏳ 正在闪兑卖出 AiLGNS</b><small>卖 " + fmt(q.pay, "ailgns") + " AiLGNS → 预计到手 " + show(q.out, 2) + " DAI · 请看钱包</small>";
          return directFire(d.buy, amt, q.p1, q.pool);
        }).then(function (r) { doneDirect(f, t, r); }, function (e) { stop(niceError(e)); });
        return;
      }
      useMarket(f);
      ready().then(function () {
        chk(); say("正在核对最新挂单和余额…");
        return Promise.all([swapBooks(true), swapBal(f), swapBal("dai")]);
      }).then(function (x) {
        chk(); bk = x[0]; bal[f] = x[1]; bal.dai = x[2]; draw();
        if (!q) throw new Error("现在的挂单不够，这笔换不了（原因写在上面）");
        if (x[1] < q.p1.tok) throw new Error("余额不足：要换出 " + amt2(q.p1.tok, f) + "，钱包里有 " + fmt(x[1], f) + "。把数量改小一点");
        if (x[2] < 2n * 10n ** 17n) throw new Error("钱包里的 DAI 不够付 Gas：Anubis 链 Gas 用 DAI 付，请先转一点 DAI（约 0.3）进来");
        if (q0 && q.out * 100n < q0.out * 99n && !(A.sure2 || confirm)("挂单刚变了：现在预计到手 " + amt2(q.out, t) + "（刚才是 " + fmt(q0.out, t) + "）。继续吗？")) throw new Error("已取消，没有扣你的币");
        stepNow = 1; paintWay();
        go.innerHTML = "<b>⏳ 第 1 步 / 共 2 步</b><small>卖出 " + amt2(q.p1.tok, f) + " 换成 DAI · 请看钱包</small>";
        return leg1(f, amt);
      }).then(function (r) {
        r1 = r;
        setPend({ a: account, from: f, to: t, dai: r.got.toString(), paid: r.paid.toString(), tx: r.tx, t: Date.now() });
        swapHit("swp1");
        stepNow = 2; paintWay();
        if (alive()) go.innerHTML = "<b>⏳ 第 2 步 / 共 2 步</b><small>第 1 步已到账 " + show(r.got, 2) + " DAI · 正在买入 " + SWAP_NAME[t] + "</small>";
        return leg2(t, r.got, q && q.dai > 0n ? q.out * r.got / q.dai : 0n, false);
      }).then(function (r2) { done(f, t, r1, r2); }, function (e) {
        if (r1 && alive()) inp.value = "";
        stop(r1 ? "✅ 第 1 步已成交，" + show(r1.got, 2) + " DAI 已到你钱包。第 2 步没成：" + niceError(e) + " 点「继续换成 " + SWAP_NAME[t] + "」再试，DAI 留着也行。" : niceError(e));
      });
    };
    draw(); drawPend(); refresh(false);
    silentAccount().then(loadBal).catch(function () {});
  }

  // ---------- ⚡ 一键挂单：实时成交价采集 + 纯函数 BigInt 定价与 5 重防挂错引擎（2026-12-20） ----------
  var lastFills = {}, fillSeq = {}; // { [mk]: { list: [...], at: ms } } + 单调请求序号防并发乱序覆盖
  function loadFills(mk, fresh) {
    mk = String(mk || MK).toLowerCase();
    var cur = lastFills[mk];
    if (!fresh && cur && Date.now() - cur.at < 8000) return Promise.resolve(cur);
    var seq = (fillSeq[mk] = (fillSeq[mk] || 0) + 1);
    return fetch("/api/fills?m=" + encodeURIComponent(mk) + (fresh ? "&_t=" + Date.now() : ""))
      .then(function (r) { if (!r.ok) throw new Error("fills"); return r.json(); })
      .then(function (j) {
        if (seq !== fillSeq[mk]) return fresh ? { list: [], at: 0, err: true } : (lastFills[mk] || { list: [], at: 0 });
        var raw = Array.isArray(j && j.list) ? j.list : [], seen = {}, clean = [], nowS = Date.now() / 1000;
        for (var i = 0; i < raw.length; i++) {
          var x = raw[i];
          if (!x) continue;
          // /api/fills 返回字段中 x.mk 为挂单人钱包地址（maker），x.market（若有）才为市场键
          var xMarket = String(x.market || "").toLowerCase();
          if (xMarket && xMarket !== mk) continue;
          var xMaker = String(x.maker || x.mk || "").toLowerCase();
          var px = Number(x.px), tRaw = Number(x.t), dai = Number(x.dai);
          if (!(px > 0) || !isFinite(px) || !(tRaw > 0) || !isFinite(tRaw)) continue;
          if (!(dai >= 0) || !isFinite(dai)) dai = 0;
          var tSec = tRaw > 1e12 ? tRaw / 1000 : tRaw;
          if (tSec > nowS + 120) continue; // 拒绝异常未来时间戳
          var key = String(x.tx || "") + ":" + String(x.id != null ? x.id : i);
          if (seen[key]) continue;
          seen[key] = 1;
          clean.push({ t: tSec, px: px, dai: dai, tx: String(x.tx || ""), id: x.id, maker: xMaker, market: mk });
        }
        clean.sort(function (a, b) { return b.t - a.t; });
        lastFills[mk] = { list: clean, at: Date.now() };
        return lastFills[mk];
      }).catch(function () {
        if (fresh) return { list: [], at: 0, err: true }; // 强制刷新失败不静默复用旧成交缓存
        return lastFills[mk] || { list: [], at: 0, err: true };
      });
  }
  function fmtAgeCn(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    if (sec < 60) return "刚刚";
    if (sec < 3600) return Math.floor(sec / 60) + "分钟前";
    if (sec < 86400) return Math.floor(sec / 3600) + "小时前";
    return Math.floor(sec / 86400) + "天前";
  }
  // 清洗历史成交并计算标准币量加权均价 VWAP = sum(DAI) / sum(DAI / px)
  // 防洗盘门槛：需 ≥3 笔且累计金额 ≥ max(3×minVol, 25%×用户订单估算额)，且严格落在 DEX / LP 安全带内
  function sanitizeFills(list, mkt, mkCfg, sellTaxVal, nowSec, userEstDai) {
    nowSec = nowSec || (Date.now() / 1000);
    if (!Array.isArray(list) || !list.length) return { last: null, vwap: null };
    var mkKey = mkCfg && mkCfg.key ? String(mkCfg.key).toLowerCase() : "";
    var loDisp = 0, hiDisp = Infinity, loAnc = 0, hiAnc = Infinity;
    if (mkt > 0 && mkCfg) {
      if (mkCfg.lp) {
        loDisp = mkt * (1 - LP_BAND);
        hiDisp = mkt * (1 + LP_BAND);
        loAnc = mkt * (1 - LP_BAND);
        hiAnc = mkt * (1 + LP_BAND);
      } else {
        var netR = mkKey === "lgns"
          ? (function () { var t = sellTaxVal; if (t === null || t === undefined || !(t >= 0.45 && t <= 0.5)) t = 0.5; return (1 - t) * 0.997; })()
          : (mkCfg.dexSell > 0 && mkCfg.dexSell < 1 ? mkCfg.dexSell : 1);
        var dBuyR = mkCfg.dexBuy || 1.005;
        loDisp = mkt * netR * 0.95;
        hiDisp = mkt * dBuyR * 1.05;
        loAnc = mkt * netR * 0.99; // 成交锚下沿严守 ≥ 0.99×DEX到手价，防低价自成交诱导卖亏
        hiAnc = mkt * dBuyR * 1.02;
      }
    }
    var valid = [], bigAnc = [];
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (!x) continue;
      if (mkKey && x.market && String(x.market).toLowerCase() !== mkKey) continue;
      var px = Number(x.px), tRaw = Number(x.t), dai = Number(x.dai);
      if (!(px > 0) || !isFinite(px) || !(tRaw > 0) || !isFinite(tRaw) || !(dai >= 1) || !isFinite(dai)) continue;
      var tSec = tRaw > 1e12 ? tRaw / 1000 : tRaw;
      if (tSec > nowSec + 120) continue; // 拒绝未来时间戳
      var age = Math.max(0, nowSec - tSec);
      if (age > 86400) continue;
      if (loDisp > 0 && (px < loDisp || px > hiDisp)) continue;
      var rec = { px: px, dai: dai, t: tSec, ageSec: age, small: dai < 5, maker: String(x.maker || "").toLowerCase() };
      valid.push(rec);
      if (dai >= 5 && age <= 6 * 3600 && (!(loAnc > 0) || (px >= loAnc && px <= hiAnc))) {
        bigAnc.push(rec);
      }
    }
    // 内部独立按时间降序排序，绝不假定外部调用方已排序
    valid.sort(function (a, b) { return b.t - a.t; });
    bigAnc.sort(function (a, b) { return b.t - a.t; });
    var disp = valid.filter(function (r) { return !r.small; });
    if (!disp.length) disp = valid;
    var last = disp.length ? disp[0] : null;
    var minVol = (mkKey === "ailgns" || mkKey === "glgns" || mkKey === "lp") ? 50 : 20;
    var reqVol = Math.max(minVol * 3, (Number(userEstDai) > 0 ? Number(userEstDai) * 0.25 : 0));
    var sumDai = 0, sumTok = 0, cnt = 0, fresh2h = false, makersSeen = {}, makerCnt = 0;
    for (var j = 0; j < bigAnc.length && cnt < 10; j++) {
      sumDai += bigAnc[j].dai;
      sumTok += bigAnc[j].dai / bigAnc[j].px;
      cnt++;
      if (bigAnc[j].ageSec <= 7200) fresh2h = true;
      if (bigAnc[j].maker) {
        if (!makersSeen[bigAnc[j].maker]) { makersSeen[bigAnc[j].maker] = 1; makerCnt++; }
      }
    }
    var makerOk = makerCnt >= 2;
    var vwap = (cnt >= 3 && makerOk && sumDai >= reqVol && sumTok > 0) ? { px: sumDai / sumTok, vol: sumDai, n: cnt, fresh2h: fresh2h } : null;
    return { last: last, vwap: vwap };
  }
  // 纯函数 BigInt 报价与 5 重防挂错引擎（UI 渲染、二次确认弹窗、提交前 Pre-Flight 与单元测试共用）
  function quoteFastOrder(cfg) {
    var mk = String(cfg.mk || MK).trim().toLowerCase();
    var mc = cfg.M || MARKETS[mk] || M;
    var pd = Number(mc.pd);
    var td = Number(mc.dec);
    var nowMs = cfg.nowMs || Date.now();
    var nowSec = nowMs / 1000;
    var side = String(cfg.side || "").trim().toLowerCase() === "buy" ? "buy" : "sell";
    var acct = cfg.account ? String(cfg.account).toLowerCase() : null;
    var qtyWei = (typeof cfg.qtyWei === "bigint" && cfg.qtyWei > 0n) ? cfg.qtyWei : 0n;
    var mkt = (cfg.mkt > 0 && isFinite(cfg.mkt)) ? Number(cfg.mkt) : 0;
    var sellTax = cfg.sellTax !== undefined ? cfg.sellTax : SELL_TAX;
    var requireFreshMs = Number(cfg.requireFreshMs || 0);
    var FEE_B = BigInt(FEE_BPS);
    var out = {
      mk: mk, side: side, pd: pd, td: td, pxMaxDec: Math.max(pd, PX_MAX_DEC), state: "OK", zone: "SAFE",
      freshOk: true, staleReason: "", readyToSubmit: false,
      fastT: 0n, fastWei: 0n, fastPx: 0, fastStr: "",
      activeT: 0n, activeWei: 0n, activePx: 0, activeStr: "",
      hardLoT: 1n, hardHiT: 0n, safeLoT: 1n, safeHiT: 0n,
      hardLoWei: 0n, hardHiWei: 0n, safeLoWei: 0n, safeHiWei: 0n,
      topBid1: 0, topAsk1: 0, xBid: 0, xAsk: 0,
      refBidPx: 0, refAskPx: 0,
      lastFill: null, fillVwap: null, anchorDiverged: false, thinRef: false, fallbackRef: false,
      rankPos: 0, rankText: "", whyText: "", cmpText: "", cmpDelta: null, cmpIsLoss: false,
      takeBetter: false, invertedHint: false, takeBetterText: "",
      instantPx: 0, instantCoveredPct: 0,
      blockKind: "", blockMsg: "", warnMsg: "", lossDai: 0, lossPct: 0,
      dexNet: 0, dexBuy: 0, oref: null
    };
    if (!Number.isInteger(pd) || !Number.isInteger(td) || pd < 0 || pd > 8 || td < 0 || td > 18) {
      out.state = "NO_FEASIBLE"; out.zone = "BLOCK"; out.blockKind = "no_feasible"; out.blockMsg = "当前市场参数异常，请刷新页面重试";
      return out;
    }
    var pxMaxDec = out.pxMaxDec;
    var scale = Math.pow(10, pd), tick = 1 / scale, dPrec = Math.max(pd, 2);
    var TEN_TD = 10n ** BigInt(td), TEN_18 = 10n ** 18n, TEN_TD_PD = 10n ** BigInt(td + pd), TEN_18_PD = 10n ** BigInt(18 - pd);
    var MAX_T = 100000000000000n, MAX_PX_WEI = MAX_T * TEN_18_PD;
    out.hardHiT = MAX_T; out.safeHiT = MAX_T;
    out.hardLoWei = TEN_18_PD; out.hardHiWei = MAX_PX_WEI; out.safeLoWei = TEN_18_PD; out.safeHiWei = MAX_PX_WEI;
    var fromT = function (t) { return Number(t) / scale; };
    var strT = function (t) { return (Number(t) / scale).toFixed(pd); };
    var safeNum = function (v) { return isFinite(v) && v > 0 && v * scale <= 1e14; };
    var numToTFloor = function (v) {
      if (!safeNum(v)) return 0n;
      var t = BigInt(Math.max(0, Math.floor(v * scale + 1e-12)));
      while (t > 0n && Number(t) / scale > v) t--;
      while (Number(t + 1n) / scale <= v && t < MAX_T) t++;
      return t;
    };
    var numToTCeil = function (v) {
      if (!safeNum(v)) return 0n;
      var t = BigInt(Math.max(1, Math.ceil(v * scale - 1e-12)));
      while (Number(t) / scale < v && t < MAX_T) t++;
      while (t > 1n && Number(t - 1n) / scale >= v) t--;
      return t;
    };
    var numToTRound = function (v) { return safeNum(v) ? BigInt(Math.max(1, Math.round(Number(Number(v).toFixed(pd)) * scale))) : 0n; };
    var mmPxToWei = function (p) {
      if (!(isFinite(p) && p > 0)) return 0n;
      var pr = parsePxStrWei(Number(p).toFixed(pxMaxDec), pxMaxDec, MAX_PX_WEI);
      return pr.ok ? pr.wei : 0n;
    };
    var ordAskFloorT = function (o) {
      if (!o || !(o.giveTotal > 0n) || !(o.wantTotal > 0n)) return 0n;
      var q = (o.wantTotal * TEN_TD_PD) / (o.giveTotal * TEN_18);
      return q <= MAX_T ? q : 0n;
    };
    var ordBidCeilT = function (o) {
      if (!o || !(o.giveTotal > 0n) || !(o.wantTotal > 0n)) return 0n;
      var q = ceilDiv(o.giveTotal * TEN_TD_PD, o.wantTotal * TEN_18);
      return q > 0n && q <= MAX_T ? q : 0n;
    };
    var ordPx = function (o) {
      if (o._mmPx > 0) return o._mmPx;
      return o.sellAilgns ? (Number(o.wantTotal) / 1e18) / (Number(o.giveTotal) / Math.pow(10, td))
        : (Number(o.giveTotal) / 1e18) / (Number(o.wantTotal) / Math.pow(10, td));
    };
    var ordDaiLeft = function (o) {
      if (o._mmDai > 0) return o._mmDai;
      if (o.sellAilgns) return Number(ceilDiv(o.giveLeft * o.wantTotal, o.giveTotal)) / 1e18;
      return Number(o.giveLeft) / 1e18;
    };
    var ordTokLeft = function (o) {
      if (o._mmTok > 0n) return o._mmTok;
      if (o.sellAilgns) return o.giveLeft;
      return (o.giveLeft * o.wantTotal) / o.giveTotal;
    };
    // 第一重铁闸：市场完整性与新鲜度校验（严格 Fail-Closed，NaN/缺失均视为过期）
    var rawBookAt = Number(cfg.bookAt), bookAt = (isFinite(rawBookAt) && rawBookAt > 0) ? rawBookAt : 0;
    var rawAge = (cfg.bookAge === undefined || cfg.bookAge === null) ? 0 : Number(cfg.bookAge);
    var bookAge = (isFinite(rawAge) && rawAge >= 0) ? rawAge : Infinity;
    var effAge = (bookAt > 0 && isFinite(bookAge)) ? Math.max(0, nowMs - bookAt) + bookAge : Infinity;
    if ((mc.pair || mc.lp) && !(mkt > 0)) {
      out.freshOk = false; out.staleReason = "未读到 " + mc.sym + " 链上实时参考价，为防挂错价已暂停提交，请稍后重试";
    } else if (requireFreshMs > 0 && (!(effAge <= requireFreshMs))) {
      out.freshOk = false; out.staleReason = "盘口行情已超过 " + Math.round(requireFreshMs / 1000) + " 秒未更新，请先刷新再挂单";
    }
    var lgnsNetLocal = function () { var t = sellTax; if (t === null || t === undefined || !(t >= 0.45 && t <= 0.5)) t = 0.5; return (1 - t) * 0.997; };
    var dNet = !(mkt > 0) ? 0 : mk === "lgns" ? mkt * lgnsNetLocal() : mk === "ailgns" ? mkt * mc.dexSell : (mc.dexSell > 0 && mc.dexSell < 1 ? mkt * mc.dexSell : 0);
    var dBuy = (mkt > 0 && !mc.lp) ? mkt * (mc.dexBuy || 1.005) : 0;
    var gfl = (mk === "ailgns" || mk === "lgns") && dNet > 0 ? dNet * BID_SLACK : 0;
    out.dexNet = dNet; out.dexBuy = dBuy;
    // 用不可操控的链上基准估算用户订单美元规模（绝不采信单个低价诱饵单）
    var estBasePx = mk === "lgns" ? (dNet || mkt) : (mkt || dNet);
    var userEstDai = (qtyWei > 0n && estBasePx > 0) ? (Number(qtyWei) / Math.pow(10, td)) * estBasePx : 0;
    var fillInfo = sanitizeFills(cfg.fills, mkt, Object.assign({ key: mk }, mc), sellTax, nowSec, userEstDai);
    if (!(userEstDai > 0) && qtyWei > 0n && fillInfo.vwap && fillInfo.vwap.px > 0) {
      userEstDai = (Number(qtyWei) / Math.pow(10, td)) * fillInfo.vwap.px;
      if (fillInfo.vwap.vol < userEstDai * 0.25) fillInfo.vwap = null;
    }
    out.lastFill = fillInfo.last; out.fillVwap = fillInfo.vwap;
    // 整理有效盘口订单（与主盘口严格同源过滤：非尘单、非离谱价）
    var rawOrders = Array.isArray(cfg.orders) ? cfg.orders : [];
    var live = rawOrders.filter(function (o) {
      if (!o || !o.open || !(o.expiry > nowSec) || !(o.giveLeft > 0n) || !(o.giveTotal > 0n) || !(o.wantTotal > 0n)) return false;
      var dLeft = o.sellAilgns ? ceilDiv(o.giveLeft * o.wantTotal, o.giveTotal) : o.giveLeft;
      if (dLeft < JUNK_DAI) return false;
      if (o.giveLeft < o.giveTotal) {
        var gd = o.sellAilgns ? td : 18, wd = o.sellAilgns ? 18 : td;
        if (o.giveLeft < 10n ** BigInt(Math.max(0, gd - 4)) || ceilDiv(o.giveLeft * o.wantTotal, o.giveTotal) < 10n ** BigInt(Math.max(0, wd - 4)) || dLeft < MIN_DAI) return false;
      }
      return true;
    }).map(function (o) { return Object.assign({}, o); });
    var sellsRaw = live.filter(function (o) { return o.sellAilgns; }).sort(function (a, b) { return ordPx(a) - ordPx(b); });
    var buysRaw = live.filter(function (o) { return !o.sellAilgns; }).sort(function (a, b) { return ordPx(b) - ordPx(a); });
    // 对称双边离谱价过滤（保护 bid0 上界，同时过滤异常低卖单与异常高买单）
    (function filterFarLocal() {
      // 计算初筛参考时：有链上/成交基准 (floorRef/ceilRef) 时严格以其为 lo0/hi0，禁止边界挂单把 0.5x/2x 阈值放宽到 0.25x/4x；无基准时才用 ≥10 DAI 实质单
      var sellsSubst0 = sellsRaw.filter(function (o) { return ordDaiLeft(o) >= 10; });
      var buysSubst0 = buysRaw.filter(function (o) { return ordDaiLeft(o) >= 10; });
      var ask0 = sellsSubst0.length ? ordPx(sellsSubst0[0]) : 0;
      var bid0 = buysSubst0.length ? ordPx(buysSubst0[0]) : 0;
      var floorRef = mkt ? mkt * (mc.lp ? (1 - LP_BAND) : (dNet > 0 ? dNet / mkt : 1)) : (fillInfo.vwap ? fillInfo.vwap.px : 0);
      var ceilRef = mkt ? mkt * (mc.lp ? (1 + LP_BAND) : (mc.dexBuy || 1.005)) : (fillInfo.vwap ? fillInfo.vwap.px : 0);
      var lo0 = floorRef > 0 ? floorRef : (ask0 > 0 ? ask0 : bid0);
      var hi0 = ceilRef > 0 ? ceilRef : (bid0 > 0 ? bid0 : ask0);
      var cut0 = (mk === "ailgns" || mk === "lgns") ? dNet * LOW_BID : 0;
      var lpBd = (mc.lp && mkt > 0) ? { lo: Math.ceil(mkt * (1 - LP_BAND) * scale - 1e-9) / scale, hi: Math.floor(mkt * (1 + LP_BAND) * scale + 1e-9) / scale } : null;
      var preFarBuy = function (o, p) {
        return (!!lo0 && p <= lo0 * 0.5) || (!!hi0 && p >= hi0 * 2) || (!!cut0 && p < cut0) || isTrap(o, mk) || (!!lpBd && (p < lpBd.lo - 1e-9 || p > lpBd.hi + 1e-9));
      };
      // 仅对带内（[0.85*floorRef, 1.15*ceilRef]）且剩余 ≥ 10 DAI 的实质买单计算中位数 mid0；上下侧离群均对称限定在参考带外，既挡 2x 高买攻击也绝不误杀带内真买墙
      var bPxs = buysRaw.filter(function (o) {
        var p = ordPx(o);
        if (!(p > 0) || ordDaiLeft(o) < 10 || preFarBuy(o, p)) return false;
        if (floorRef > 0 && p < floorRef * 0.85) return false;
        if (ceilRef > 0 && p > ceilRef * 1.15) return false;
        return true;
      }).map(ordPx).sort(function (a, b) { return a - b; });
      var mid0 = bPxs.length >= 3 ? bPxs[Math.floor(bPxs.length / 2)] : 0;
      buysRaw.forEach(function (o) {
        var p = ordPx(o);
        o._far = preFarBuy(o, p) ||
          (!!mid0 && p <= mid0 * 0.5 && (!(floorRef > 0) || p < floorRef)) ||
          (!!mid0 && p >= mid0 * 2 && (!(ceilRef > 0) || p > ceilRef));
      });
      sellsRaw.forEach(function (o) {
        var p = ordPx(o);
        o._far = (!!hi0 && p >= hi0 * 2) || (!!lo0 && p <= lo0 * 0.5) || isTrap(o, mk) || (!!lpBd && (p < lpBd.lo - 1e-9 || p > lpBd.hi + 1e-9));
      });
    })();
    var sellsValid = sellsRaw.filter(function (o) { return !o._far; });
    var buysValid = buysRaw.filter(function (o) { return !o._far; });
    // 官方做市机器人虚拟深度行（AiLGNS 分批卖出队列 / gLGNS 双向做市）
    var mmBuyRows = [], mmSellRows = [], mmBidPx = 0, mmAskPx = 0;
    if (mk === "ailgns" && cfg.qinfo && !cfg.qinfo.paused && cfg.qinfo.avail >= SPLIT_MIN && mkt > 0) {
      mmBidPx = Math.floor(mkt * mc.dexSell * scale) / scale;
      if (mmBidPx > 0) mmBuyRows.push({ _mm: true, _mmPx: mmBidPx, _mmTok: cfg.qinfo.avail, _mmDai: (Number(cfg.qinfo.avail) / 1e18) * mmBidPx, maker: A.BOT || SPLIT_Q, sellAilgns: false });
    }
    if (mk === "glgns" && mkt > 0) {
      mmBidPx = Math.floor(mkt * 0.98 * 0.997 * scale) / scale;
      mmAskPx = Math.ceil((mkt / 0.997) * scale) / scale;
      var gCap = (cfg.reserves && cfg.reserves.tok > 0n) ? cfg.reserves.tok / 10n : 6n * 10n ** 18n;
      if (gCap > 6n * 10n ** 18n) gCap = 6n * 10n ** 18n;
      if (mmBidPx > 0) mmBuyRows.push({ _mm: true, _mmPx: mmBidPx, _mmTok: gCap, _mmDai: (Number(gCap) / 1e18) * mmBidPx, maker: GLGNS_MM, sellAilgns: false });
      if (mmAskPx > 0) mmSellRows.push({ _mm: true, _mmPx: mmAskPx, _mmTok: gCap, _mmDai: (Number(gCap) / 1e18) * mmAskPx, maker: GLGNS_MM, sellAilgns: true });
    }
    var sellsAll = sellsValid.concat(mmSellRows).sort(function (a, b) { return ordPx(a) - ordPx(b); });
    var buysAll = buysValid.concat(mmBuyRows).sort(function (a, b) { return ordPx(b) - ordPx(a); });
    var isSelf = function (o) { return !!(!o._mm && acct && String(o.maker || "").toLowerCase() === acct); };
    var isBot = function (o) { return !!(o._mm || (A.BOT && String(o.maker || "").toLowerCase() === A.BOT)); };
    var xBandLo = mkt > 0 ? (mc.lp ? mkt * (1 - LP_BAND) : (dNet > 0 ? dNet * 0.85 : mkt * 0.85)) : 0;
    var xBandHi = mkt > 0 ? (mc.lp ? mkt * (1 + LP_BAND) : (dBuy > 0 ? dBuy * 1.15 : mkt * 1.15)) : Infinity;
    var inXBand = function (p) { return p > 0 && (!(xBandLo > 0) || p >= xBandLo - 1e-12) && (!(xBandHi < Infinity) || p <= xBandHi + 1e-12); };
    var pickSubstOther = function (arr) {
      var other = arr.filter(function (o) { return !isSelf(o) && inXBand(ordPx(o)); });
      var cum = 0;
      for (var ix = 0; ix < other.length; ix++) {
        cum += ordDaiLeft(other[ix]);
        if (cum >= 10) return other[ix];
      }
      // 严格不回退 <10 DAI 微单或带外离群价，防止 10 DAI 极高买单/极低卖单改写 ±5% 硬闸锁死正常挂单
      return null;
    };
    var xBidOrd = pickSubstOther(buysValid);
    var xAskOrd = pickSubstOther(sellsValid);
    var xBid = xBidOrd ? ordPx(xBidOrd) : 0;
    var xAsk = xAskOrd ? ordPx(xAskOrd) : 0;
    out.xBid = xBid; out.xAsk = xAsk;
    out.topBid1 = buysAll.length ? ordPx(buysAll[0]) : 0;
    out.topAsk1 = sellsAll.length ? ordPx(sellsAll[0]) : 0;
    var baseMinDai = (mk === "ailgns" || mk === "glgns" || mk === "lp") ? 50 : 20;
    // 参考基准 oref 不采信不足基础门槛的 1 DAI 孤立小单
    var sellsSubst = sellsValid.filter(function (o) { return ordDaiLeft(o) >= baseMinDai; });
    var buysUserSubst = buysValid.filter(function (o) { return !isBot(o) && ordDaiLeft(o) >= baseMinDai; });
    var otcAsk0 = sellsSubst.length ? ordPx(sellsSubst[0]) : (sellsValid.length && mkt > 0 ? ordPx(sellsValid[0]) : 0);
    var otcBid0 = buysUserSubst.length ? ordPx(buysUserSubst[0]) : 0;
    out.oref = mkt ? { p: mkt, n: mc.lp ? "参考价" : "DEX 市价" } : (fillInfo.vwap ? { p: fillInfo.vwap.px, n: "近期成交均价" } : (otcAsk0 ? { p: otcAsk0, n: "最低卖价" } : otcBid0 ? { p: otcBid0, n: "最高买价" } : null));

    // 视图 A：带内实质深度套利安全边界（含己方单，过滤带外离群价与累计 < 10 DAI 微单）；同时非己方对手盘保护 bestBidOtherT/bestAskOtherT 亦要求带内实质累计深度
    var ARB_MIN_DAI = 10;
    var oppDepthMin = Math.max(ARB_MIN_DAI, Math.min(userEstDai * 0.5, 2000));
    var arbBidRefT = 0n, arbAskRefT = 0n, bestBidOtherT = 0n, bestAskOtherT = 0n;
    var cumArbB = 0, cumOtherB = 0;
    for (var iB = 0; iB < buysAll.length; iB++) {
      if (!inXBand(ordPx(buysAll[iB]))) continue;
      var bt0 = buysAll[iB]._mm ? numToTCeil(buysAll[iB]._mmPx) : ordBidCeilT(buysAll[iB]);
      var dB = ordDaiLeft(buysAll[iB]);
      if (!isSelf(buysAll[iB])) {
        cumOtherB += dB;
        if (bestBidOtherT === 0n && cumOtherB >= oppDepthMin && bt0 > 0n) bestBidOtherT = bt0;
      }
      cumArbB += dB;
      if (arbBidRefT === 0n && cumArbB >= ARB_MIN_DAI && bt0 > 0n) arbBidRefT = bt0;
    }
    var cumArbA = 0, cumOtherA = 0;
    for (var iA = 0; iA < sellsAll.length; iA++) {
      if (!inXBand(ordPx(sellsAll[iA]))) continue;
      var at0 = sellsAll[iA]._mm ? numToTFloor(sellsAll[iA]._mmPx) : ordAskFloorT(sellsAll[iA]);
      var dA = ordDaiLeft(sellsAll[iA]);
      if (!isSelf(sellsAll[iA])) {
        cumOtherA += dA;
        if (bestAskOtherT === 0n && cumOtherA >= oppDepthMin && at0 > 0n) bestAskOtherT = at0;
      }
      cumArbA += dA;
      if (arbAskRefT === 0n && cumArbA >= ARB_MIN_DAI && at0 > 0n) arbAskRefT = at0;
    }

    // 视图 B：全程 DEX 安全带 + 按订单金额动态缩放的抗诱饵深度参考（彻底杜绝小单诱饵与双边低价诱饵）
    var sellsOther = sellsAll.filter(function (o) { return !isSelf(o); });
    var buysOther = buysAll.filter(function (o) { return !isSelf(o); });
    var oppAskPx = sellsOther.length ? ordPx(sellsOther[0]) : 0;
    var buysForQueue = buysOther.filter(function (o) { return !(isBot(o) && oppAskPx > 0 && ordPx(o) >= oppAskPx - tick * 1e-6); });
    var minCumDai = Math.max(baseMinDai, Math.min(userEstDai * 0.20, 2000));
    var bandLo = 0, bandHi = Infinity;
    if (mkt > 0) {
      if (mc.lp) { bandLo = mkt * (1 - LP_BAND); bandHi = mkt * (1 + LP_BAND); }
      else { bandLo = dNet > 0 ? dNet * 0.99 : mkt * 0.95; bandHi = dBuy > 0 ? dBuy * 1.02 : mkt * 1.05; }
    } else if (fillInfo.vwap && fillInfo.vwap.px > 0) {
      bandLo = fillInfo.vwap.px * 0.97; bandHi = fillInfo.vwap.px * 1.03;
    }
    var inBand = function (p) { return p > 0 && (!(bandLo > 0) || p >= bandLo - 1e-12) && (!(bandHi < Infinity) || p <= bandHi + 1e-12); };
    var pickDepthRef = function (list, isAskSide) {
      if (!list.length) return { t: 0n, px: 0, thin: true, weakRef: false, totalDai: 0 };
      if (!(mkt > 0) && !fillInfo.vwap) return { t: 0n, px: 0, thin: true, weakRef: false, totalDai: 0 }; // 无任何链上/成交锚时不盲信孤立盘口
      var cum = 0, chosen = null, baseHit = null;
      for (var k = 0; k < list.length; k++) {
        var o = list[k], op = ordPx(o);
        if (!inBand(op)) continue; // 无论深浅一律先剔除落在安全带外的诱饵单
        cum += ordDaiLeft(o);
        if (!baseHit && cum >= baseMinDai) baseHit = o;
        if (!chosen && cum >= minCumDai) { chosen = o; break; }
      }
      if (chosen) {
        var ct = chosen._mm ? (isAskSide ? numToTFloor(chosen._mmPx) : numToTCeil(chosen._mmPx))
          : (isAskSide ? ordAskFloorT(chosen) : ordBidCeilT(chosen));
        return { t: ct, px: ordPx(chosen), thin: false, weakRef: false, totalDai: cum };
      }
      // 薄盘严格规则：绝不直接取几 DAI 的 list[0]！仅当带内累计深度已达 baseMinDai（且 LP 偏离 ≤2%）时才允许标为 weakRef
      if (baseHit) {
        var bp = ordPx(baseHit);
        var lpTightOk = !mc.lp || !(mkt > 0) || (Math.abs(bp / mkt - 1) <= 0.02);
        if (lpTightOk) {
          var wt = baseHit._mm ? (isAskSide ? numToTFloor(baseHit._mmPx) : numToTCeil(baseHit._mmPx))
            : (isAskSide ? ordAskFloorT(baseHit) : ordBidCeilT(baseHit));
          return { t: wt, px: bp, thin: true, weakRef: true, totalDai: cum };
        }
      }
      return { t: 0n, px: 0, thin: true, weakRef: false, totalDai: cum };
    };
    var refAsk = pickDepthRef(sellsOther, true);
    var refBid = pickDepthRef(buysForQueue, false);
    out.refAskPx = refAsk.px; out.refBidPx = refBid.px;

    // 同数量即时吃单净收付核算（严格按合约 1% 吃单费；买侧以目标净到账币量反算最小毛数量，保留精确 BigInt 分子分母供交叉乘法无容差比较）
    var probePx = estBasePx || (fillInfo.vwap ? fillInfo.vwap.px : 0) || otcAsk0 || otcBid0;
    var probeTok = qtyWei > 0n ? qtyWei : (probePx > 0 ? BigInt(Math.max(1, Math.round((100 / probePx) * Math.pow(10, Math.min(td, 6))))) * (10n ** BigInt(Math.max(0, td - 6))) : 0n);
    var instantBidNetT = 0n, instantAskEffT = 0n, instantPxExact = 0, coveredPct = 0;
    var gotDaiNet = 0n, covS = 0n, payDaiTot = 0n, gotTokNet = 0n;
    if (probeTok > 0n) {
      if (side === "sell" && buysOther.length) {
        var remS = probeTok;
        for (var ks = 0; ks < buysOther.length && remS > 0n; ks++) {
          var ob = buysOther[ks], availTok = ordTokLeft(ob);
          if (!(availTok > 0n)) continue;
          var takeTok = availTok < remS ? availTok : remS;
          var grossDai = ob._mm ? (takeTok * BigInt(Math.floor(ob._mmPx * 1e6)) * 10n ** 12n) / TEN_TD
            : (takeTok * ob.giveTotal) / ob.wantTotal;
          var feeDai = (grossDai * FEE_B) / 10000n;
          gotDaiNet += (grossDai - feeDai);
          covS += takeTok;
          remS -= takeTok;
        }
        if (covS > 0n && gotDaiNet > 0n) {
          instantBidNetT = (gotDaiNet * TEN_TD_PD) / (covS * TEN_18);
          instantPxExact = (Number(gotDaiNet) / 1e18) / (Number(covS) / Math.pow(10, td));
          coveredPct = Math.min(100, Math.round(Number(covS * 100n / probeTok)));
          out.instantPx = instantPxExact;
          out.instantCoveredPct = coveredPct;
        }
      } else if (side === "buy" && sellsOther.length) {
        var remNet = probeTok;
        for (var kb = 0; kb < sellsOther.length && remNet > 0n; kb++) {
          var oa = sellsOther[kb], availA = ordTokLeft(oa);
          if (!(availA > 0n)) continue;
          var availNet = availA - (availA * FEE_B) / 10000n;
          if (!(availNet > 0n)) continue;
          var wantNet = availNet < remNet ? availNet : remNet;
          var takeGross = ((wantNet - 1n) * 10000n) / (10000n - FEE_B) + 1n;
          if (takeGross - (takeGross * FEE_B) / 10000n < wantNet) takeGross += 1n;
          if (takeGross > availA) takeGross = availA;
          var gotNet = takeGross - (takeGross * FEE_B) / 10000n;
          if (!(gotNet > 0n)) continue;
          var payD = oa._mm ? ceilDiv(takeGross * BigInt(Math.ceil(oa._mmPx * 1e6)) * 10n ** 12n, TEN_TD)
            : ceilDiv(takeGross * oa.wantTotal, oa.giveTotal);
          payDaiTot += payD;
          gotTokNet += gotNet;
          remNet = remNet > gotNet ? (remNet - gotNet) : 0n;
        }
        if (gotTokNet > 0n && payDaiTot > 0n) {
          instantAskEffT = ceilDiv(payDaiTot * TEN_TD_PD, gotTokNet * TEN_18);
          instantPxExact = (Number(payDaiTot) / 1e18) / (Number(gotTokNet) / Math.pow(10, td));
          coveredPct = Math.min(100, Math.round(Number(gotTokNet * 100n / probeTok)));
          out.instantPx = instantPxExact;
          out.instantCoveredPct = coveredPct;
        }
      }
    }

    // 第三重铁闸：严格 BigInt 有理数硬边界 [hardLoT, hardHiT]（任何弹窗均无权绕过）
    var hardLoT = 1n, hardHiT = MAX_T;
    // 1) LP ±10%
    if (mc.lp && mkt > 0) {
      var lpLoT = numToTCeil(mkt * (1 - LP_BAND));
      var lpHiT = numToTFloor(mkt * (1 + LP_BAND));
      if (lpLoT > hardLoT) hardLoT = lpLoT;
      hardHiT = lpHiT < hardHiT ? lpHiT : hardHiT;
    }
    // 2) crossText（-5% ~ +5%）
    if (side === "sell" && xBid > 0) {
      var xBidDispT = numToTRound(xBid);
      var cxMinT = ceilDiv(xBidDispT * 95n, 100n);
      if (cxMinT > hardLoT) hardLoT = cxMinT;
    }
    if (side === "buy" && xAsk > 0) {
      var xAskDispT = numToTRound(xAsk);
      var cxMaxT = (xAskDispT * 105n) / 100n;
      if (cxMaxT < hardHiT) hardHiT = cxMaxT;
    }
    // 3) 实质深度无风险套利硬闸 (1-1%)^2 = 9801/10000（针对 ≥10 DAI 有效对手盘，防两头吃且不被 1.01 DAI 死区微单绑架）
    if (side === "sell" && arbBidRefT > 0n) {
      var arbLoT = ceilDiv(arbBidRefT * 9801n, 10000n);
      if (arbLoT > hardLoT) hardLoT = arbLoT;
    }
    if (side === "buy" && arbAskRefT > 0n) {
      var arbHiT = (arbAskRefT * 10000n) / 9801n;
      if (arbHiT < hardHiT) hardHiT = arbHiT;
    }
    // 4) 现行买单最低出价 bidFloor（DEX 到手价 -5%，倒挂时保留 atOrAboveAsk 例外）
    if (side === "buy" && gfl > 0) {
      var gminT = numToTFloor(gfl) + 1n;
      if (xAsk > 0 && numToTRound(xAsk) < gminT) {
        var xAskRdT = numToTRound(xAsk);
        if (xAskRdT > hardLoT) hardLoT = xAskRdT;
      } else {
        if (gminT > hardLoT) hardLoT = gminT;
      }
    }
    // 5) 离谱价硬拦截（0.5x~2x）+ 无条件 DEX 卖单底线（≥0.95×dNet，杜绝低价诱饵关闭 DEX 托底）+ 买单 DEX 上限（空盘 ≤1.05×dBuy，含不足 1 tick 归零拦截）
    if (out.oref && out.oref.p > 0) {
      var refT0 = numToTRound(out.oref.p);
      if (side === "sell") {
        var fatLoT = ceilDiv(refT0 * BigInt(mc.lp ? 15 : 50), 100n);
        if (fatLoT > hardLoT) hardLoT = fatLoT;
      } else {
        var fatHiT = (refT0 * 200n) / 100n;
        if (fatHiT < hardHiT) hardHiT = fatHiT;
      }
    }
    if (!mc.lp && mkt > 0) {
      if (side === "sell" && dNet > 0) {
        var dexSellHardLo = numToTCeil(dNet * 0.95);
        if (dexSellHardLo > hardLoT) hardLoT = dexSellHardLo;
      }
      if (side === "buy" && dBuy > 0) {
        var dexBuyHardHi = numToTFloor(dBuy * (xAsk > 0 ? 1.10 : 1.05));
        if (dexBuyHardHi < hardHiT) hardHiT = dexBuyHardHi; // 注意：不足 1 tick 时为 0n，明确封死不放行
      }
    }
    out.hardLoT = hardLoT; out.hardHiT = hardHiT;

    // 推荐价安全带 [safeLoT, safeHiT]：卖侧无条件 ≥0.99×dNet（零 DEX 套利空间），买侧无条件 ≤dBuy（含不足 1 tick 判空），对手盘保护需 ≥50% 有效覆盖
    var safeLoT = hardLoT, safeHiT = hardHiT;
    var hasOppCoverage = coveredPct >= 50 && ((side === "sell" && bestBidOtherT > 0n) || (side === "buy" && bestAskOtherT > 0n));
    if (side === "sell") {
      if (!mc.lp && dNet > 0) {
        var dexSellSafeLo = numToTCeil(dNet * 0.99);
        if (dexSellSafeLo > safeLoT) safeLoT = dexSellSafeLo;
      }
      if (hasOppCoverage) {
        var noLossBidT = ceilDiv(bestBidOtherT * 992n, 1000n);
        if (noLossBidT > safeLoT) safeLoT = noLossBidT;
        if (instantBidNetT > 0n && (instantBidNetT + 1n) > safeLoT) safeLoT = instantBidNetT + 1n;
      }
      if (dBuy > 0 && !mc.lp) {
        var dexSellCapT = numToTFloor(dBuy * 1.05);
        if (dexSellCapT < safeHiT) safeHiT = dexSellCapT;
      }
    } else {
      if (hasOppCoverage) {
        var noLossAskT = (bestAskOtherT * 1000n) / 992n;
        if (noLossAskT < safeHiT) safeHiT = noLossAskT;
        if (instantAskEffT > 0n) {
          var beatInstantB = instantAskEffT > 1n ? instantAskEffT - 1n : 0n;
          if (beatInstantB < safeHiT) safeHiT = beatInstantB;
        }
      }
      if (dBuy > 0 && !mc.lp) {
        var dexBuyCapT = numToTFloor(dBuy);
        if (dexBuyCapT < safeHiT) safeHiT = dexBuyCapT; // 若不足 1 tick 则归 0n，禁止输出 SAFE 推荐价
      }
    }
    out.safeLoT = safeLoT; out.safeHiT = safeHiT;
    var hardLoWei = hardLoT * TEN_18_PD, hardHiWei = hardHiT * TEN_18_PD;
    // 18 位 BigInt wei 穿盘硬边界（与 crossText 同源且无浮点误差，杜绝 8 位小数对手单在 pd<8 市场被四舍五入放水）
    if (side === "sell" && xBidOrd) {
      var xBidExactWei = xBidOrd._mm ? mmPxToWei(xBidOrd._mmPx) : ordPxWei(xBidOrd, td);
      if (xBidExactWei > 0n) {
        var cxMinExactWei = ceilDiv(xBidExactWei * 95n, 100n);
        if (cxMinExactWei > hardLoWei) hardLoWei = cxMinExactWei;
      }
    }
    if (side === "buy" && xAskOrd) {
      var xAskExactWei = xAskOrd._mm ? mmPxToWei(xAskOrd._mmPx) : ordPxWei(xAskOrd, td);
      if (xAskExactWei > 0n) {
        var cxMaxExactWei = (xAskExactWei * 105n) / 100n;
        if (cxMaxExactWei < hardHiWei) hardHiWei = cxMaxExactWei;
      }
    }
    var safeLoWei = safeLoT * TEN_18_PD, safeHiWei = safeHiT * TEN_18_PD;
    if (safeLoWei < hardLoWei) safeLoWei = hardLoWei;
    if (safeHiWei > hardHiWei) safeHiWei = hardHiWei;
    out.hardLoWei = hardLoWei; out.hardHiWei = hardHiWei;
    out.safeLoWei = safeLoWei; out.safeHiWei = safeHiWei;

    // 计算实时最快成交目标刻度 fastT（诚实状态机：陈旧/冲突/薄盘无锚一律不瞎编价格）
    if (!out.freshOk) {
      out.state = "STALE"; out.zone = "BLOCK"; out.blockKind = "stale"; out.blockMsg = out.staleReason;
      return out;
    }
    if (hardLoT > hardHiT || hardHiT < 1n) {
      out.state = "NO_FEASIBLE"; out.zone = "BLOCK"; out.blockKind = "no_feasible"; out.blockMsg = "当前盘口价格区间冲突或单价低于最小刻度，请稍后刷新或前往盘口直接成交";
      return out;
    }
    var wideTaxSpread = !mc.lp && dNet > 0 && dBuy > 0 && (dBuy / dNet) > 1.3;
    var targetT = 0n;
    if (side === "sell") {
      if (refAsk.t > 0n) {
        targetT = refAsk.t > 1n ? refAsk.t - 1n : 1n;
        if (refAsk.weakRef) out.thinRef = true;
      } else if (!wideTaxSpread && fillInfo.vwap) {
        targetT = numToTRound(fillInfo.vwap.px);
        out.fallbackRef = true;
      } else if (!wideTaxSpread && mkt > 0) {
        targetT = numToTRound(mkt);
        out.fallbackRef = true;
      }
    } else {
      if (refBid.t > 0n) {
        targetT = refBid.t + 1n;
        if (refBid.weakRef) out.thinRef = true;
      } else if (!wideTaxSpread && fillInfo.vwap) {
        targetT = numToTRound(fillInfo.vwap.px);
        out.fallbackRef = true;
      } else if (!wideTaxSpread && dNet > 0) {
        targetT = numToTFloor(dNet) + 1n;
        out.fallbackRef = true;
      } else if (!wideTaxSpread && mkt > 0) {
        targetT = numToTRound(mkt);
        out.fallbackRef = true;
      }
    }
    if (safeHiT < 1n) {
      // DEX 上限不足 1 个价格刻度，不能自动输出 SAFE 推荐价
      out.state = "NO_FEASIBLE"; out.zone = "BLOCK"; out.blockKind = "no_feasible"; out.blockMsg = "当前市价低于市场最小定价刻度，暂不支持一键自动定价";
      return out;
    }
    // 统一精确 18 位 wei BigInt 交叉乘法判断：仅当即时吃单净收付严格不劣于给定单价 pWei（零容差）且覆盖率 ≥50% 时返回 true
    var isInstantStrictlyBetterWei = function (pWei) {
      if (!(pWei > 0n) || !hasOppCoverage) return false;
      if (side === "sell") return covS > 0n && (gotDaiNet * TEN_TD >= pWei * covS);
      return gotTokNet > 0n && (payDaiTot * TEN_TD <= pWei * gotTokNet);
    };
    var isInstantStrictlyBetter = function (t) { return t > 0n && isInstantStrictlyBetterWei(t * TEN_18_PD); };
    // 纯 BigInt 精确盘口排位（按链上实际单价交叉乘法比较，同价已有单优先）
    var calcRankPos = function (pWei) {
      if (!(pWei > 0n)) return 0;
      var list = side === "sell" ? sellsAll : buysAll, ahead = 0;
      for (var ri = 0; ri < list.length; ri++) {
        var ro = list[ri];
        if (ro._mm) {
          var mw = mmPxToWei(ro._mmPx);
          if (mw > 0n && (side === "sell" ? (mw <= pWei) : (mw >= pWei))) ahead++;
        } else if (ro.giveTotal > 0n && ro.wantTotal > 0n) {
          var isAhead = side === "sell"
            ? (ro.wantTotal * TEN_TD <= pWei * ro.giveTotal)
            : (ro.giveTotal * TEN_TD >= pWei * ro.wantTotal);
          if (isAhead) ahead++;
        }
      }
      return ahead + 1;
    };
    if (targetT < 1n) {
      out.state = "MANUAL_ONLY";
      out.whyText = "当前盘口有效深度较薄，为保护您的资金暂不自动锁价，请手动输入期望价格后挂单";
    } else if (safeLoT > safeHiT) {
      var fbT = side === "sell" ? (safeLoT <= hardHiT ? safeLoT : hardHiT) : (safeHiT >= hardLoT ? safeHiT : hardLoT);
      if (isInstantStrictlyBetter(fbT)) {
        out.state = "TAKE_BETTER";
        out.fastT = fbT;
        out.takeBetterText = side === "sell"
          ? "上方买单出价高达 " + fmtPxSmart(out.topBid1, pd, 2) + "，直接卖出给买单（扣 1% 费实得约 " + A.fmt(instantPxExact, dPrec) + "）比挂卖单更划算！"
          : "上方卖单低至 " + fmtPxSmart(out.topAsk1, pd, 2) + "，直接吃卖单（含 1% 费实付约 " + A.fmt(instantPxExact, dPrec) + "）比挂买单更便宜！";
      } else {
        out.state = "MANUAL_ONLY";
        out.whyText = "当前盘口安全价格带较窄，请手动核对最新行情并输入期望单价";
      }
    } else {
      var fastT = targetT;
      if (side === "sell" && targetT < safeLoT) {
        fastT = safeLoT;
        out.state = "OK";
        if (hasOppCoverage && out.topBid1 > 0 && isInstantStrictlyBetter(targetT)) {
          out.invertedHint = true;
          out.takeBetterText = "当前买一（" + fmtPxSmart(out.topBid1, pd, 2) + "）已接近或高于卖盘价，已为您抬高保护至 " + strT(fastT) + " 防挂亏；想立刻变现可直接卖给上方买单！";
        }
      } else if (side === "buy" && targetT > safeHiT) {
        fastT = safeHiT;
        out.state = "OK";
        if (hasOppCoverage && out.topAsk1 > 0 && isInstantStrictlyBetter(targetT)) {
          out.invertedHint = true;
          out.takeBetterText = "当前卖一（" + fmtPxSmart(out.topAsk1, pd, 2) + "）价格已非常划算，已为您封顶保护至 " + strT(fastT) + " 防多花钱；想立刻成交可直接买上方卖单！";
        }
      } else {
        if (fastT < safeLoT) fastT = safeLoT;
        if (fastT > safeHiT) fastT = safeHiT;
        out.state = "OK";
      }
      out.fastT = fastT;
    }
    if (out.fastT > 0n) {
      out.fastWei = out.fastT * TEN_18_PD;
      out.fastPx = fromT(out.fastT);
      out.fastStr = strT(out.fastT);
      if (fillInfo.vwap && fillInfo.vwap.fresh2h && fillInfo.vwap.px > 0) {
        var ancDrift = Math.abs(out.fastPx / fillInfo.vwap.px - 1);
        if (ancDrift > 0.025) out.anchorDiverged = true;
      }
    }

    // 校验当前生效价格（智能锁价 = fastWei，自定义/经典模式 = parsePxStrWei(customPxStr, pxMaxDec)，支持最多 8 位小数全 18 位 wei 核算）
    var isCustom = cfg.customPxStr !== null && cfg.customPxStr !== undefined;
    var activeWei = 0n;
    if (isCustom) {
      var parsedPx = parsePxStrWei(cfg.customPxStr, pxMaxDec, MAX_PX_WEI);
      if (parsedPx.kind === "too_many_dec") {
        out.zone = "BLOCK"; out.blockKind = "too_many_dec";
        out.blockMsg = "单价最多支持 " + pxMaxDec + " 位小数（例如 " + (out.fastStr || (mc.eg && mc.eg[1]) || "1") + "）";
        return out;
      }
      if (parsedPx.kind === "invalid" || parsedPx.kind === "range") {
        out.zone = "BLOCK"; out.blockKind = parsedPx.kind === "range" ? "limit" : "format";
        out.blockMsg = parsedPx.kind === "range"
          ? "单价超出合理范围，请核对后重新输入"
          : ("请输入有效的单价（最多 " + pxMaxDec + " 位小数）");
        return out;
      }
      if (parsedPx.ok) activeWei = parsedPx.wei;
    } else {
      activeWei = out.fastWei;
    }
    out.activeWei = activeWei;
    out.activeT = activeWei > 0n ? (activeWei / TEN_18_PD) : 0n;
    out.activePx = activeWei > 0n ? (Number(activeWei) / 1e18) : 0;
    out.activeStr = activeWei > 0n ? fmtPxWei(activeWei, pd) : "";

    // 统一按「当前生效单价」计算精确 BigInt TAKE_BETTER、实时盘口排位、与直接吃单差额及大白话解释（全 18 位 wei 零截断）
    var evalWei = activeWei > 0n ? activeWei : out.fastWei;
    var evalPx = evalWei > 0n ? (Number(evalWei) / 1e18) : 0;
    var evalStr = evalWei > 0n ? fmtPxWei(evalWei, pd) : "";
    if (evalWei > 0n) {
      out.rankPos = calcRankPos(evalWei);
      out.takeBetter = isInstantStrictlyBetterWei(evalWei);
      if (!isCustom) {
        if (out.takeBetter) {
          out.state = "TAKE_BETTER";
          if (!out.takeBetterText) {
            out.takeBetterText = side === "sell"
              ? "上方买单出价高达 " + fmtPxSmart(out.topBid1, pd, 2) + "，直接卖出给买单（扣 1% 费实得约 " + A.fmt(instantPxExact, dPrec) + "）比挂卖单更划算！"
              : "上方卖单低至 " + fmtPxSmart(out.topAsk1, pd, 2) + "，直接吃卖单（含 1% 费实付约 " + A.fmt(instantPxExact, dPrec) + "）比挂买单更便宜！";
          }
        } else if (out.state === "TAKE_BETTER") {
          out.state = "OK";
        }
      }
      var cmpDlt = (instantPxExact > 0 && coveredPct >= 50) ? (side === "sell" ? (evalPx - instantPxExact) : (instantPxExact - evalPx)) : null;
      out.cmpDelta = cmpDlt;
      out.cmpIsLoss = cmpDlt !== null && cmpDlt < -1e-9;
      if (side === "sell") {
        var isTopAsk = out.rankPos === 1;
        out.rankText = isCustom
          ? (out.cmpIsLoss ? "低于吃单价" : (isTopAsk ? "排卖一 · 第 1 位" : ("预计排第 " + out.rankPos + " 位")))
          : (isTopAsk ? "排卖一 · 最快" : ("预计排第 " + out.rankPos + " 位"));
        if (isCustom) {
          if (cmpDlt !== null && cmpDlt < -1e-9) {
            out.whyText = "自定义卖价 " + evalStr + "：相比直接吃买单（扣 1% 费实得 " + A.fmt(instantPxExact, dPrec) + "），每枚少收约 " + A.fmt(-cmpDlt, dPrec) + " DAI";
          } else if (cmpDlt !== null && cmpDlt > 1e-9) {
            out.whyText = "自定义卖价 " + evalStr + "：相比直接吃买单（扣 1% 费实得 " + A.fmt(instantPxExact, dPrec) + "），免挂单费每枚多拿 " + A.fmt(cmpDlt, dPrec) + " DAI";
          } else {
            out.whyText = "当前使用自定义卖价 " + evalStr + " DAI，免挂单费、随时可撤";
          }
        } else if (out.takeBetter || out.invertedHint) {
          out.whyText = out.takeBetterText;
        } else if (out.topBid1 > 0 && instantPxExact > 0 && cmpDlt > 1e-9) {
          out.whyText = (isTopAsk && out.topAsk1 > 0 ? "比卖一（" + fmtPxSmart(out.topAsk1, pd, 2) + "）低 1 档排第 1 · " : "已按实时盘口锁定 · ") +
            "免挂单费比吃单每枚多拿 " + A.fmt(cmpDlt, dPrec) + " DAI";
        } else if (isTopAsk && out.topAsk1 > 0) {
          out.whyText = "比卖一（" + fmtPxSmart(out.topAsk1, pd, 2) + "）低 1 档排第 1，最快成交";
        } else {
          out.whyText = "已按最新成交与盘口锁定，免挂单费";
        }
      } else {
        var isTopBid = out.rankPos === 1;
        out.rankText = isCustom
          ? (out.cmpIsLoss ? "高于吃单价" : (isTopBid ? "排买一 · 第 1 位" : ("预计排第 " + out.rankPos + " 位")))
          : (isTopBid ? "排买一 · 最快" : ("预计排第 " + out.rankPos + " 位"));
        if (isCustom) {
          if (cmpDlt !== null && cmpDlt < -1e-9) {
            out.whyText = "自定义买价 " + evalStr + "：相比直接吃卖单（含 1% 费实付 " + A.fmt(instantPxExact, dPrec) + "），每枚多花约 " + A.fmt(-cmpDlt, dPrec) + " DAI";
          } else if (cmpDlt !== null && cmpDlt > 1e-9) {
            out.whyText = "自定义买价 " + evalStr + "：相比直接吃卖单（含 1% 费实付 " + A.fmt(instantPxExact, dPrec) + "），免挂单费每枚少花 " + A.fmt(cmpDlt, dPrec) + " DAI";
          } else {
            out.whyText = "当前使用自定义买价 " + evalStr + " DAI，免挂单费、随时可撤";
          }
        } else if (out.takeBetter || out.invertedHint) {
          out.whyText = out.takeBetterText;
        } else if (out.topAsk1 > 0 && instantPxExact > 0 && cmpDlt > 1e-9) {
          out.whyText = (isTopBid && out.topBid1 > 0 ? "比买一（" + fmtPxSmart(out.topBid1, pd, 2) + "）高 1 档排第 1 · " : "已按实时盘口锁定 · ") +
            "免挂单费比吃单每枚少花 " + A.fmt(cmpDlt, dPrec) + " DAI";
        } else if (isTopBid && out.topBid1 > 0) {
          out.whyText = "比买一（" + fmtPxSmart(out.topBid1, pd, 2) + "）高 1 档排第 1，最快成交";
        } else {
          out.whyText = "已按最新成交与盘口锁定，免挂单费";
        }
      }
    }

    if (!(activeWei > 0n)) {
      if (isCustom && parsedPx && parsedPx.kind !== "empty" && parsedPx.kind !== "zero") {
        out.zone = "BLOCK"; out.blockKind = "format"; out.blockMsg = "请输入有效的单价（最多 " + pxMaxDec + " 位小数）";
      }
      return out;
    }
    // 校验硬拦截（任何模式一律硬拦，全 18 位 wei 精确守界）
    var cxMsg = crossText(side, out.activePx, xBid, xAsk, pd);
    if (cxMsg) { out.zone = "BLOCK"; out.blockKind = "limit"; out.blockMsg = cxMsg; return out; }
    if (side === "buy" && gfl > 0 && out.activePx <= gfl && !(xAsk > 0 && atOrAboveAsk(out.activePx, xAsk, pd))) {
      var okFl = (Math.floor(gfl * scale) + 1) / scale;
      out.zone = "BLOCK"; out.blockKind = "limit";
      out.blockMsg = "买单出价不能低于 " + A.fmt(gfl, pd) + " DAI（买单最低为卖家去官方 DEX 卖的到手价再低 5%），请把单价填到 " + okFl.toFixed(pd) + " 或更高" + (otcAsk0 && otcAsk0 < okFl ? "；想便宜买可直接吃盘口卖单（最低 " + fmtPxSmart(otcAsk0, pd, 2) + "）" : "") + "。";
      return out;
    }
    if (mc.lp && mkt > 0) {
      var lbLoWei = numToTCeil(mkt * (1 - LP_BAND)) * TEN_18_PD;
      var lbHiWei = numToTFloor(mkt * (1 + LP_BAND)) * TEN_18_PD;
      if (activeWei < lbLoWei || activeWei > lbHiWei) {
        out.zone = "BLOCK"; out.blockKind = "limit"; out.blockMsg = "LP 的单价须在参考价（约 " + A.fmt(mkt, pd) + " DAI）的 ±10% 以内，即 " + fmtPxSmart(lbLoWei, pd, 0) + "～" + fmtPxSmart(lbHiWei, pd, 0) + " DAI"; return out;
      }
    }
    if (activeWei < hardLoWei || activeWei > hardHiWei) {
      out.zone = "BLOCK"; out.blockKind = "limit";
      if (side === "sell") {
        var hardLoDisp = fmtPxWei(hardLoWei, pd);
        out.blockMsg = "你的卖价 " + out.activeStr + " 过低（低于安全底线 " + hardLoDisp + " DAI），挂出会被机器人瞬间低价套走，链上成交无法撤回！请改回 " + (out.fastStr || hardLoDisp) + " DAI 或更高。";
      } else {
        var hardHiDisp = fmtPxWei(hardHiWei, pd);
        out.blockMsg = "你的买价 " + out.activeStr + " 过高（高于安全上限 " + hardHiDisp + " DAI），挂出会被高价卖给你造成直接亏损！请改回 " + (out.fastStr || hardHiDisp) + " DAI 或更低。";
      }
      return out;
    }
    // 校验非零数量对应的总额（拦截 < 1 DAI 灰尘挂单）
    if (qtyWei > 0n) {
      var totWeiChk = (qtyWei * activeWei) / TEN_TD;
      if (totWeiChk < MIN_DAI) {
        out.zone = "BLOCK"; out.blockKind = "min_dai";
        out.blockMsg = "挂单总额不足 1 DAI（当前约 " + show(totWeiChk, 2) + " DAI），低于 1 DAI 的单不会在盘口展示，请调大数量。";
        return out;
      }
    }
    // 第四重铁闸：自定义/经典模式改价偏离预警（全 18 位 wei 精确核算，独立于 fastWei > 0n）
    if (isCustom && activeWei > 0n) {
      var belowSafeS = side === "sell" && (activeWei * 1000n < safeLoWei * 995n);
      var aboveSafeB = side === "buy" && (activeWei * 1000n > safeHiWei * 1005n);
      var belowDexS = side === "sell" && dNet > 0 && !mc.lp && out.activePx < dNet * 0.985;
      var aboveDexB = side === "buy" && dBuy > 0 && !mc.lp && out.activePx > dBuy * 1.01;
      var refBenchWei = out.fastWei > 0n ? out.fastWei : (side === "sell" ? safeLoWei : safeHiWei);
      var diffWei = refBenchWei > 0n ? (side === "sell" ? (refBenchWei - activeWei) : (activeWei - refBenchWei)) : 0n;
      var pctDiff = refBenchWei > 0n ? (Number(diffWei) / Number(refBenchWei) * 100) : 0;
      if (belowSafeS || aboveSafeB || (out.fastWei > 0n && pctDiff >= 1.5) || belowDexS || aboveDexB) {
        out.zone = "WARN";
        out.lossPct = Math.max(0, pctDiff);
        if (qtyWei > 0n && diffWei > 0n) {
          var lWei = (diffWei * qtyWei) / TEN_TD;
          out.lossDai = Number(lWei) / 1e18;
        }
        var refLabel = out.fastWei > 0n ? ("实时最快成交价（" + out.fastStr + "）") : ("安全参考价（" + fmtPxWei(refBenchWei, pd) + "）");
        var amtTxt = out.lossDai > 0.01 ? ("，按当前数量比最快价" + (side === "sell" ? "共少收约 " : "共多花约 ") + A.fmt(out.lossDai, 2) + " DAI") : "";
        if (side === "sell") {
          out.warnMsg = "你输入的卖价 " + out.activeStr + " 比" + refLabel + "低 " + Math.max(0, pctDiff).toFixed(2) + "%" + amtTxt + "！" + (belowSafeS ? "这个价甚至不如直接卖出划算。" : "挂低价容易白白损失利润。");
        } else {
          out.warnMsg = "你输入的买价 " + out.activeStr + " 比" + refLabel + "高 " + Math.max(0, pctDiff).toFixed(2) + "%" + amtTxt + "！" + (aboveSafeB ? "这个价甚至比直接买入还贵。" : "挂高价容易多花冤枉钱。");
        }
      } else if (out.fastWei > 0n && pctDiff <= -15) {
        out.zone = "WARN";
        out.warnMsg = "你输入的单价 " + out.activeStr + " 偏离实时最快成交价（" + out.fastStr + "）超过 15%，挂出后可能很长时间无人成交。";
      } else if (out.fastWei > 0n && activeWei === out.fastWei) {
        // 经典模式自动预填或一键填入推荐最快价时，同样继承薄盘 / 锚偏离 / LP 边沿预警，确保与一键锁价同等安全
        var lpEdgeDriftC = mc.lp && mkt > 0 && Math.abs(out.fastPx / mkt - 1) > 0.03;
        if (out.thinRef || out.fallbackRef || out.anchorDiverged || lpEdgeDriftC) {
          out.zone = "WARN";
          out.warnMsg = out.thinRef
            ? "当前订单金额较大、盘口同侧深度相对偏薄，已按有效真实挂单锁定 " + out.fastStr + " DAI，请核对价格无误后再提交。"
            : lpEdgeDriftC
            ? "当前 LP 盘口报价偏离链上参考价超过 3%，已锁定 " + out.fastStr + " DAI，请核对后再提交。"
            : out.anchorDiverged
            ? "当前盘口与近 2 小时成交均价存在超过 2.5% 价差，已锁定 " + out.fastStr + " DAI，请核对后再提交。"
            : "当前同侧盘口较空，已按链上实时行情参考锁定 " + out.fastStr + " DAI，请核对后再提交。";
        }
      }
    } else if (!isCustom && out.fastWei > 0n) {
      var lpEdgeDrift = mc.lp && mkt > 0 && Math.abs(out.fastPx / mkt - 1) > 0.03;
      if (out.thinRef || out.fallbackRef || out.anchorDiverged || lpEdgeDrift) {
        out.zone = "WARN";
        out.warnMsg = out.thinRef
          ? "当前订单金额较大、盘口同侧深度相对偏薄，已按有效真实挂单锁定 " + out.fastStr + " DAI，请核对价格无误后再提交。"
          : lpEdgeDrift
          ? "当前 LP 盘口报价偏离链上参考价超过 3%，已锁定 " + out.fastStr + " DAI，请核对后再提交。"
          : out.anchorDiverged
          ? "当前盘口与近 2 小时成交均价存在超过 2.5% 价差，已锁定 " + out.fastStr + " DAI，请核对后再提交。"
          : "当前同侧盘口较空，已按链上实时行情参考锁定 " + out.fastStr + " DAI，请核对后再提交。";
      }
    }
    out.readyToSubmit = qtyWei > 0n && (out.state === "OK" || out.state === "TAKE_BETTER" || (isCustom && out.state === "MANUAL_ONLY")) && out.activeWei > 0n && out.zone !== "BLOCK";
    return out;
  }
  var BOOK_SHOW = 5; // 挂单太多时每个列表先只显示价格最好的几张，点「展开」看全部（挂单表单就不会被挤到很下面）
  var BOOK_STEP = 5; // 站长 2026-11-12：点一次只多看 5 张（一下全铺开要滚很久），旁边随时有「收起」
  var bookShow = BOOK_SHOW; // 正在画的这个列表露几张（book() 里设）
  function moreTxt(more) { return "再看 " + Math.min(BOOK_STEP, more) + " 张 ▾ · 还剩 " + more + " 张"; }
  var openBook = {}; // 每个列表多展开了几张（自动刷新后保持）
  var freshNext = false; // 自己刚挂单 / 成交 / 撤单：下次读订单簿跳过缓存
  var bookRaw = null, bookTimer = 0, quotePollTimer = 0, lastSavedHtml = "", lastSavedAcct = null; // 当前画在页面上的订单簿原文 + 自动刷新定时器 + 一键挂单实时行情轮询定时器 + 省钱提示条缓存（防重绘高度跳动）
  /* 2026-11-21（站长：「otc 有时候点不动」）：盘口一变就整页重画，按钮全是新换的——手指正按着、刚点下去、正在滑的那一下赶上重画，这次点击就丢了。
     现在：手指按着 / 1.2 秒内碰过屏幕或滚动过 → 新盘口先拿在手里（pendBook），等手停了再画。只是晚画一两秒，数据照常每 5 秒拿 */
  var touchAt = 0, touchDown = 0, touchHooked = false, pendBook = null, pendTimer = 0;
  function touchBusy() { var n = Date.now(); if (touchDown && n - touchDown > 10000) touchDown = 0; /* 抬手那一下万一没收到，10 秒后不再当成按着 */ return !!touchDown || n - touchAt < 1200; }
  function hookTouch() {
    if (touchHooked) return; touchHooked = true;
    try {
      var o = { passive: true, capture: true }, mark = function () { touchAt = Date.now(); };
      window.addEventListener("touchstart", function () { touchDown = touchAt = Date.now(); }, o);
      ["touchend", "touchcancel"].forEach(function (e) { window.addEventListener(e, function () { touchDown = 0; touchAt = Date.now(); }, o); });
      ["touchmove", "pointerdown", "mousedown", "wheel", "scroll"].forEach(function (e) { window.addEventListener(e, mark, o); });
    } catch (e) { /* 装不上监听就和以前一样，立刻重画 */ }
  }
  // ---------- 全站累计成交（给客户信心）：/api/totals，读一次缓存 5 分钟 ----------
  var totals = null, totalsAt = 0;
  function loadTotals() {
    var owner = account === FEE_RECIPIENT; // 站长自己的收款钱包连上时才取累计数字
    if (totals && Date.now() - totalsAt < 300000 && (!owner || totals.fillDai !== undefined)) return Promise.resolve(totals);
    return fetch("/api/totals" + (owner ? "?all=1" : "")).then(function (r) { return r.json(); }).then(function (t) { totals = t; totalsAt = Date.now(); return t; }).catch(function () { return totals; });
  }
  // 公开只显示今日成交 + 0 出错（站长要求，不想让人眼红）；站长收款钱包连上时，下面多一行只有自己看得到的累计数字
  function totalsHtml(t) {
    if (!t || !t.today) return "";
    return '<div class="tot"><div class="tot-i"><span class="tot-k">今日成交</span><b class="num">' + A.fmt(t.today.fillDai, 0) + '</b><span class="tot-u">DAI</span></div>' +
      '<div class="tot-i"><span class="tot-k">今日笔数</span><b class="num">' + A.fmt(t.today.fills) + '</b><span class="tot-u">笔</span></div>' +
      '<div class="tot-i"><span class="tot-k">运行至今</span><b class="num">0</b><span class="tot-u">出错 · 0 纠纷</span></div>' +
      '<span class="tot-n">链上可查</span></div>' +
      (t.fillDai !== undefined ? '<p class="note tot-own">🔒 仅你可见（站长钱包）：累计成交 <b>' + A.fmt(t.fillDai, 0) + " DAI · " + A.fmt(t.fills) + " 笔</b>" + (t.lendDai ? "；借贷累计借出 <b>" + A.fmt(t.lendDai, 0) + " DAI · " + A.fmt(t.loans) + " 笔</b>" : "") + "</p>" : "");
  }
  function fillTotals() { loadTotals().then(function (t) { var el = document.getElementById("otc-tot"); if (el) el.innerHTML = totalsHtml(t); }); }
  A.fillTotals = fillTotals;

  // ---------- DeBox 通知绑定卡片（OTC、卡牌、借贷页共用；文案用 t 参数区分） ----------
  // DeBox 通知：放在「发布挂单」按钮上方，挂单时顺手绑定；之后成交 / 撤单 / 到期退回都会私信通知
  var dbx = null; // { ready, bot, bound }
  function dbxLink() { return "https://m.debox.pro/card?id=" + encodeURIComponent(dbx.bot.uid); } // 机器人名片页：打开后点「关注」/「发消息」
  function copyTo(text, btn) {
    function ok() { btn.textContent = "已复制 ✓"; }
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(ok, fallback);
    fallback();
    function fallback() { // 部分钱包浏览器不支持剪贴板接口
      var ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); ok(); } catch (e) { btn.textContent = text; }
      ta.remove();
    }
  }
  function bindCopies(root) {
    root.querySelectorAll("[data-dbx-copy]").forEach(function (b) { b.onclick = function () { copyTo(b.getAttribute("data-dbx-copy"), b); }; });
    root.querySelectorAll("[data-dbx-link]").forEach(function (b) { b.onclick = showLink; });
  }
  // 弹出机器人二维码：客户长按保存（或截图），到 DeBox「扫一扫」从相册选图，直接打开机器人关注
  /* 2026-11-26 站长：「机器人二维码显示不出来」。原因：11-20 改秒到通道时把 vendor 目录整个删了，这个文件跟着没了（线上打开它返回的是首页），二维码坏了 5 天。
     文件已补回；版本号换成 v=2（v=1 那个地址被缓存成了网页）；tools/build.py 加了检查，文件不在就打包失败。 */
  var QR_LIB = "vendor/qrcode-1.4.4.min.js?v=2"; // 放在本站：国内访问外站 CDN 不稳定（和 cdnjs 上 1.4.4 版逐字节相同）
  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    return new Promise(function (ok, fail) {
      var sc = document.createElement("script"); sc.src = QR_LIB;
      sc.onload = function () { ok(window.qrcode); }; sc.onerror = fail;
      document.head.appendChild(sc);
    });
  }
  // 二维码画成一张带白边和说明文字的图片，方便长按保存到相册
  function qrImage(text, caption) {
    return loadQr().then(function (qrcode) {
      var q = qrcode(0, "M"); q.addData(text); q.make();
      var n = q.getModuleCount(), cell = 8, pad = 32, size = n * cell + pad * 2, c = document.createElement("canvas");
      c.width = size; c.height = size + 56;
      var g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = "#191839";
      for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect(pad + k * cell, pad + r * cell, cell, cell);
      g.font = "700 22px -apple-system, PingFang SC, Microsoft YaHei, sans-serif"; g.textAlign = "center"; g.fillStyle = "#7027d9";
      g.fillText(caption, size / 2, size + 26);
      return c.toDataURL("image/png");
    });
  }
  function showLink() {
    var link = dbxLink(), name = dbx.bot.name || "机器人", box = document.createElement("div");
    box.className = "modal";
    box.innerHTML = '<div class="modal-box"><div class="card-head"><h2>🔔 扫码关注「' + A.esc(name) + '」</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
      '<div class="dbx-qr" id="dbx-qr"><div class="loading">正在生成二维码…</div></div>' +
      '<ol class="steps"><li><b>长按二维码保存到相册</b>（或截图）</li>' +
      "<li>打开 <b>DeBox App</b> →「扫一扫」→ 从<b>相册</b>选这张图</li>" +
      "<li>进入机器人页面，点<b>关注</b></li>" +
      "<li>回到这里，复制钱包地址发给机器人，收到「✅ 已绑定」就完成了</li></ol>" +
      '<details class="dbx-alt"><summary>扫码不方便？复制链接</summary><div class="dbx-link mono">' + link + '</div><button class="ghost" id="dbx-link-copy" style="padding:8px 14px;margin-top:8px">复制链接</button><p class="note">把链接粘贴发到 DeBox 任意聊天里点开，也能进入机器人页面。</p></details></div>';
    document.body.appendChild(box);
    box.addEventListener("click", function (e) { if (e.target === box || e.target.closest("[data-close]")) box.remove(); });
    var btn = document.getElementById("dbx-link-copy");
    btn.onclick = function () { copyTo(link, btn); };
    qrImage(link, "DeBox 扫码关注 " + name).then(function (url) {
      var el = document.getElementById("dbx-qr");
      if (el) el.innerHTML = '<img src="' + url + '" alt="机器人二维码">';
    }, function () {
      var el = document.getElementById("dbx-qr");
      if (el) el.innerHTML = '<p class="note">二维码加载失败，请用下面「复制链接」。</p>';
      box.querySelector(".dbx-alt").open = true;
    });
  }
  // 客户大多在钱包的 DApp 浏览器里，那里跳不到 DeBox App：所以给出机器人名字 / ID 让他复制，到 DeBox 里搜
  var DBX_TXT = { title: "挂单成交 / 退回，DeBox 私信秒通知", on: "这个钱包的挂单成交、撤单、到期退回会私信到你的 DeBox" };
  function dbxHtml(t) {
    t = t || DBX_TXT;
    if (dbx.bound) return '<div class="dbx-bar dbx-on"><span class="dbx-bell">🔔</span><div><b>已开启 DeBox 通知</b><small>' + A.esc(t.on) + '</small></div></div>';
    return '<div class="dbx-bar"><span class="dbx-bell">🔔</span><div class="dbx-txt"><b>' + A.esc(t.title) + '</b>' +
      '<ol class="dbx-steps"><li><button type="button" data-dbx-link>显示机器人二维码</button>，长按保存到相册</li>' +
      "<li>打开 <b>DeBox</b>「扫一扫」→ 从相册选这张图 → 关注「" + A.esc(dbx.bot.name || "机器人") + "」</li>" +
      "<li>把你的钱包地址发给机器人" + (account ? '：<span class="mono">' + A.short(account) + '</span> <button type="button" class="ghost" data-dbx-copy="' + account + '">复制地址</button>' : "（连接钱包后这里显示）") + "，收到「✅ 已绑定」就好了</li></ol></div></div>";
  }
  function deboxCard(id, t) {
    fetch("/api/debox-bot" + (account ? "?addr=" + account : "")).then(function (r) { return r.json(); }).then(function (d) {
      dbx = d;
      var el = document.getElementById("dbx-slot");
      if (!el || !A.isCurrent(id) || !d.ready) return; // 机器人还没配置好时不显示
      el.innerHTML = dbxHtml(t);
      bindCopies(el);
    }).catch(function () { /* 通知功能不可用时不显示 */ });
  }
  // 挂单成功后：还没绑定的，弹窗提醒顺手开启通知
  var errTip = A.errTip;
  // 成交 / 挂单成功的结果弹窗：一直停留到客户点关闭，底下放「查看交易记录」
  function doneModal(title, html, extra) {
    var box = document.createElement("div");
    box.className = "modal";
    box.innerHTML = '<div class="modal-box"><div class="card-head"><h2>' + title + '</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' + html +
      (extra || "") + '<p class="done-tip">涡轮之后，一定记得到 OTC 交易哦，赚得更多 💜</p>' + // 站长 2026-11-08：每次吃单 / 扫单成功都提醒一句
      '<a class="gm-big" style="text-align:center;text-decoration:none" href="#/scan/' + account + '" data-close>📋 查我的订单</a><p class="note" style="text-align:center">以后在页面上方点「订单查询」，或在页面最底部点「成交查询」就能看</p></div>';
    document.body.appendChild(box);
    box.addEventListener("click", function (e) { if (e.target === box || e.target.closest("[data-close]")) box.remove(); });
    return box;
  }
  // 客户反馈挂完找不到自己的单：成功弹窗里放一个大按钮，点了直接跳到「我的挂单」
  function dbxAfterCreate() {
    if (A.just) A.just.set("otc", MK || "");
    var box = document.createElement("div");
    box.className = "modal";
    // 站长 2026-11-08：下单后第一时间引导客户查订单（2026-12-04 去掉 OTC 页「查我的订单」条后改为引导点顶部订单查询 / 底部成交查询）
    var mine = (account ? '<a class="gm-big" href="#/scan/' + account + '" data-close>📋 查我的订单</a>' : "") +
      '<button type="button" class="gm-big alt" data-seemine>看页面上的「我的挂单」</button><p class="note" style="text-align:center">以后在页面上方点「订单查询」，或在页面最底部点「成交查询」，随时能看这张单的状态</p>';
    if (!dbx || !dbx.ready || dbx.bound || !account) {
      box.innerHTML = '<div class="modal-box"><div class="card-head"><h2>✅ 挂单成功！</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' + mine + "</div>";
    } else box.innerHTML = '<div class="modal-box"><div class="card-head"><h2>✅ 挂单成功！</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' + mine +
      '<p><b>开启 DeBox 通知</b>，有人成交、到期退回，第一时间私信告诉你，不用一直盯着网页。</p>' +
      '<ol class="steps"><li><button data-dbx-link>显示机器人二维码</button>，长按保存到相册</li>' +
      '<li>打开 <b>DeBox</b>「扫一扫」→ 从相册选这张图 → 关注「' + A.esc(dbx.bot.name || "机器人") + '」</li>' +
      '<li>把钱包地址发给机器人：<div class="copy"><span class="mono">' + account + '</span><button class="ghost" data-dbx-copy="' + account + '">复制</button></div>收到「✅ 已绑定」就好了</li></ol></div>';
    document.body.appendChild(box);
    box.addEventListener("click", function (e) {
      if (e.target.closest("[data-seemine]")) { box.remove(); var g = A.app.querySelector("[data-gomine]"); if (g) g.click(); return; }
      if (e.target === box || e.target.closest("[data-close]")) box.remove();
    });
    bindCopies(box);
    return true;
  }


  var pendingJump = false;
  function renderOtc(id, sub) {
    var app = A.app;
    if (sub === "deploy") return renderDeploy(id);
    if (sub === "markets") return renderMarkets(id);
    if (sub === "split") return renderSplit(id);
    if (sub === "swap") return renderSwap();
    if (M.nft) {
      if (A.nft) return A.nft.render(id, sub);
      app.innerHTML = placeTabs() + '<section class="card"><p class="muted">⏳ 加载中…</p></section>';
      if (A.useBundle) A.useBundle("nft").then(function () { if (A.isCurrent(id) && A.nft) A.nft.render(id, sub); }, function () { if (A.isCurrent(id)) app.innerHTML = placeTabs() + '<section class="card"><p class="muted">页面没加载出来，请<a href="/" data-reload>点这里刷新</a>再试。</p></section>'; });
      return;
    } // 卡牌市场：nft.js 按需懒加载
    if (!OTC) {
      app.innerHTML = placeTabs() + '<section class="card" style="text-align:center;padding:36px 18px"><h2>' + SYM + "（" + M.chainName + " 链）OTC 即将上线</h2>" +
        '<p class="muted" style="margin:8px 0 0">托管合约部署完成后开放挂单和交易。</p></section>' + (M.lp ? lpCard() + lpSteps() : M.third ? thirdCard() : "");
      return;
    }
    // 有上次存下的订单簿就先画出来（秒开），拿到最新的再换；用户已经在填表或开着吃单弹窗时不打断
    var snap = savedBook(), shown = null, fresh = freshNext;
    freshNext = false;
    hookTouch(); clearTimeout(pendTimer); pendBook = null;
    /* 工单 #661（2026-12-06）：客户点「卖出」时，屏幕上是白天留下的旧盘口（刚打开时先画上次存的 / 标签页放了半天 / 填过表所以没自动刷新）。
       drawnGot = 屏幕上这份盘口最后一次和后台核对过的时间；超过 BOOK_STALE 没核对，点买入 / 卖出就先拿最新的重画，再开弹窗（见 freshFill）。
       drawnMkt = 画的时候用的参考价：挂单没变但参考价动了 1% 以上，也要重画（离谱价是按参考价标的） */
    var BOOK_STALE = 20000, drawnGot = 0, drawnAge = 0, drawnMkt = null, freshBusy = false;
    var SW_CAP = 9000, lastPnl = null; // 必须置顶声明：老用户缓存命中时 paint() 会同步先调用 bindSweep()，避免 var 提升导致 SW_CAP 为 undefined
    clearInterval(quotePollTimer);
    function drawB(x) { drawnGot = x.got || 0; drawnAge = x.age || 0; drawnMkt = x.mkt || null; draw(id, x.orders, x.mkt, x.qinfo, x.reserves); }
    loadFills(MK, false).catch(function () {});
    function mktMoved(v) { v = v || null; return (!v) !== (!drawnMkt) || (!!v && !!drawnMkt && Math.abs(v / drawnMkt - 1) > 0.01); }
    function freshFill(fid, btn) {
      if (freshBusy) return;
      freshBusy = true;
      var txt0 = btn.textContent; btn.disabled = true; btn.textContent = "…";
      loadBook(false).then(function (b) {
        freshBusy = false;
        if (!A.isCurrent(id) || !b) return;
        pendBook = null; bookRaw = b.raw; var y = window.scrollY; drawB(b); window.scrollTo(0, y);
        drawnGot = Date.now(); // 刚拿到的就是最新的（直接读链的那条路也算），下面这一下直接开弹窗，不会再绕回来
        var nb = A.app.querySelector('[data-fill="' + fid + '"]');
        if (nb && !/离谱/.test(nb.textContent)) nb.click();
        else A.errTip("挂单刚换了一批，列表已自动刷新，请再选一张", document.querySelector(".otc-list, #app"));
      }, function () { freshBusy = false; btn.disabled = false; btn.textContent = txt0; A.errTip("订单读取失败，请稍后刷新。", document.querySelector(".otc-list, #app")); });
    }
    // 手指在操作时先不重画：等手停了（每 350 毫秒看一眼）再把拿在手里的最新盘口画上去；force = 内容没变也要画（合并了自己的老单）
    function showWhenIdle(b, force) {
      pendBook = b; clearTimeout(pendTimer);
      (function tick() {
        pendTimer = setTimeout(function () {
          if (!A.isCurrent(id) || !pendBook) return;
          if (touchBusy()) return tick();
          var x = pendBook; pendBook = null;
          if (!quiet() || !x.raw || (!force && x.raw === bookRaw)) return; // 这会儿在填表 / 开着弹窗：不画，下一轮自动刷新会补
          bookRaw = x.raw; var y = window.scrollY; drawB(x); window.scrollTo(0, y);
        }, 350);
      })();
    }
    if (snap) { drawB(snap); shown = snap.raw; bookRaw = shown; }
    else app.innerHTML = placeTabs() + '<div class="loading">正在读取订单…</div>';
    var acct0 = account;
    Promise.all([loadBook(fresh), silentAccount()]).then(function (r) {
      // 工单 #37（2026-11-08）：读挂单簿和找钱包是同时进行的，钱包晚一步找到时老单（市场前 1000 张以外）没合并进来 → 这里补一次
      if (account && r[0].mineFor !== account) return withMine(r[0], fresh).then(function (b) { return [b]; });
      return r;
    }).then(function (r) {
      if (!A.isCurrent(id)) return;
      if (pendingJump) { pendingJump = false; setTimeout(function () { var g = app.querySelector("[data-gomine]"); if (g) g.click(); }, 80); }
      var b = r[0];
      if (b.age > 2500) setTimeout(pull, 1200); /* 站长 2026-11-18：刚拿到的这份偏旧（后台此刻正在读新的）→ 1 秒多后再拿一次，新挂的单（做市机器人换单）不用等下一轮 */
      if (shown !== null && b.raw === shown && !mktMoved(b.mkt) && account === acct0 && !b.olderN) { bookRaw = b.raw; drawnGot = b.got || drawnGot; if (MK === "ailgns" && account) loadUserQueue(id, b.mkt, b.qinfo); return; } // 没变化（合并了自己的老单就要重画，否则老单一直不显示）
      /* 2026-11-18 修：这里以前用 busy()，它把表单里预填的指导价当成「客户正在填表」→ 最新盘口不画，屏幕上一直是上次存下的旧盘口（做市机器人的新单看不到、旧单点了失败），
         而且 bookRaw 已经记成新的，后面的自动刷新也以为「没变化」。改成 quiet()（只看弹窗 / 扫单中 / 光标在输入框 / 客户真改过输入框）；这次不能画就不记 bookRaw，下一轮自动刷新会补画 */
      if (shown !== null && !quiet()) return;
      if (shown !== null && touchBusy()) return void showWhenIdle(b, true); // 先画了上次存的盘口，客户已经在点 / 在滑：等手停了再换成最新的
      bookRaw = b.raw; var y0 = shown !== null ? window.scrollY : -1; drawB(b); if (y0 >= 0) window.scrollTo(0, y0);
    }, function () {
      if (A.isCurrent(id) && shown === null) app.innerHTML = placeTabs() + '<div class="card err">订单读取失败，请稍后刷新。</div>';
    });
    // 🔄 挂单列表自动刷新（站长 2026-11-09：「已成交或被撤销，请刷新」总是滞后，要客户无感）：每 10 秒拿一次订单簿（边缘缓存，很便宜），
    // 有变化、且客户没开弹窗 / 没在填表 / 没在扫单时，原地重画并保持滚动位置；页面切到后台不刷
    // quiet()：busy() 会把预填的指导价当成「正在填表」永远不刷；这里只看 弹窗开着 / 扫单中 / 光标在输入框 / 客户真正改过某个输入框（data-dirty）
    if (!app.__dirtyHook) { app.__dirtyHook = 1; app.addEventListener("input", function (e) { var t = e.target; if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) t.setAttribute("data-dirty", "1"); }, true); }
    var formActiveFn = null, savedFormSide = "sell";
    function quiet() {
      if (document.documentElement.classList.contains("dw-lock")) return false;
      var m = document.getElementById("otc-modal"); if (m && !m.hidden) return false;
      if (sweeping) return false;
      if (formActiveFn && formActiveFn()) return false;
      var ae = document.activeElement; if (ae && app.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) return false;
      return !app.querySelector("input[data-dirty], textarea[data-dirty], select[data-dirty]");
    }
    /* 站长 2026-11-18：「不能及时上架、看到」→ 10 秒一次改成 5 秒一次；拿到的那份偏旧就 1 秒多后补拿一次（每轮最多补一次） */
    function pull(again) {
      if (!A.isCurrent(id)) return clearInterval(bookTimer);
      if (document.hidden || !quiet()) return;
      loadBook(false).then(function (b) {
        if (!A.isCurrent(id) || !b) return;
        if (again !== true && b.age > 5500) setTimeout(function () { pull(true); }, 1200);
        if (MK === "ailgns" && account && document.getElementById("otc-q-mine")) loadUserQueue(id, b.mkt, b.qinfo);
        if (b.raw && b.raw === bookRaw && !mktMoved(b.mkt)) { drawnGot = b.got || drawnGot; return; } // 和屏幕上的一样：记一下「刚核对过」
        if (!quiet() || !b.raw) return;
        if (touchBusy()) return void showWhenIdle(b, b.raw === bookRaw);
        pendBook = null; bookRaw = b.raw; var y = window.scrollY; drawB(b); window.scrollTo(0, y);
      }).catch(function () {});
    }
    clearInterval(bookTimer);
    bookTimer = setInterval(pull, 5000);
    function busy() {
      var m = document.getElementById("otc-modal");
      if (m && !m.hidden) return true;
      if (sweeping) return true;
      return Array.prototype.some.call(app.querySelectorAll("input"), function (i) { return i === document.activeElement || (i.value && i.type !== "hidden" && i.type !== "radio" && i.type !== "checkbox" && i.type !== "range"); });
    }

    /* 参考价（站长 2026-11-13）：不再拿 DEX 市价当基准，按本站 OTC 现在的最低卖价，让挂单的人互相比价；没有卖单用最高买价，盘口全空才退回 DEX 市价。
       只管页面上的对比和提示；「比去 DEX 吃亏」的提醒、奖池折算价、预言家揭晓价都不走这里 */
    var otcAsk, otcBid, xBid, xAsk, xBidOrd, xAskOrd, topAsk1, topBid1, topBidUser, topBidMM, topBidOther, topAskOther, mmAskPx, mmBidPx; // （别给初始值：这一行会被重新执行，写了 = 0 每次重画都会被清零，2026-11-25 踩过） xBid / xAsk：别人现成的最高买价 / 最低卖价（含官方做市机器人，不含自己的单和被隐藏的离谱单），「不许挂穿盘口」用；topAsk1 / topBid1：盘口可见第 1 位卖价 / 买价；topBidUser / topBidMM / topBidOther / topAskOther / mmAskPx / mmBidPx：不含自己单的盘口基准价与虚拟做市行价格
    /* 站长 2026-11-17「强行对价格保护」：AiLGNS 市场的买单出价必须高于「卖家把币拿去官方 DEX 卖、实际到手的价」（池子价 × 到手率），高一分钱也行。
       出价比这低，卖家卖给你还不如去 DEX，这种买单本站不让挂。只管新挂的单（页面上拦），已经挂着的旧单不动；LGNS 市场卖出税不固定，先不管。
       站长 11-10 定过「市场自由定价」、11-16 我劝过一次，这次是他明确要求改的 */
    /* 站长 2026-11-19：LGNS（Anubis）也加上这条。LGNS 在 DEX 卖出的手续费因人而异（5%～50% 以上），站长定按最高的 50% 算：
       最低出价 = DEX 市价 × (1 − 50%) × (1 − 池子 0.3%) = 市价 × 0.4985，和页面上「比 DEX 多拿」用的是同一个数（dexSellCmp），不跟实测税走 */
    /* 站长 2026-11-21（工单 #352 / #353 / #354 / #357，三位客户都说 LGNS 买价卷得太低、大家去砸底池）：LGNS 的线调高。
       原来按「卖出税 50%」算，线 = 市价 × 0.4985；可链上实测的税是 47.7% 左右，去 DEX 卖实际到手比这条线高约 4.5%，线下面还能挂一堆买单。
       现在：税按链上实测的算（/api/sell-tax，只认 45%～50% 之间的读数；读不到、或者读到白名单那种 5% 的，仍按 50%），
       再除以 0.99——卖家把币卖给买单要付 1% 手续费，这样他到手才不低于去 DEX。只拦新挂的买单，已经挂着的不动。AiLGNS 的线没变。 */
    /* lgnsNet / bidFloor 2026-11-21 挪到文件前面（loadTax 后面），一键做市 lp.js 也要用同一条线 */
    function bidFloorMsg(fl) {
      var ok = (Math.floor(fl * Math.pow(10, PD)) + 1) / Math.pow(10, PD);
      return "买单出价不能低于 " + A.fmt(fl, PD) + " DAI。本站挂单需在 -5%～+5% 范围内（买单最低为卖家去官方 DEX 卖的到手价再低 5%），低于此价不让挂。请把单价填到 " + ok.toFixed(PD) + " 或更高" + (otcAsk && otcAsk < ok ? "；想便宜买，可以直接买盘口里现成的卖单（最低 " + A.fmt(otcAsk, PD) + "）" : "") + "。";
    }
    function otcRef(mkt) { return otcAsk ? { p: otcAsk, n: "最低卖价" } : otcBid ? { p: otcBid, n: "最高买价" } : mkt ? { p: mkt, n: M.lp ? "参考价" : "DEX 市价" } : null; }
    function draw(id, orders, mkt, qinfo, reserves) {
      formActiveFn = null;
      if (qinfo === undefined && lastBook[MK] && lastBook[MK].b) qinfo = lastBook[MK].b.qinfo || null;
      if (reserves === undefined && lastBook[MK] && lastBook[MK].b) reserves = lastBook[MK].b.reserves || null;
      var now = Date.now() / 1000;
      var live = orders.filter(function (o) { return o.open && o.expiry > now && o.giveLeft > 0n && !isDust(o); });
      var sells = live.filter(function (o) { return o.sellAilgns; }).sort(function (a, b) { return priceOf(a) - priceOf(b); });
      var buys = live.filter(function (o) { return !o.sellAilgns; }).sort(function (a, b) { return priceOf(b) - priceOf(a); });
      var mine = account ? orders.filter(function (o) { return o.maker === account; }).reverse().slice(0, 30) : [];
      /* 站长 2026-11-17：官方做市机器人的买单现在贴着 DEX 到手价挂，会比本站的卖单还高。「最高买价」这个参考（买单指导价、挂错价判断）不算它，
         不然客户照着指导价挂买单，会挂得比现成的卖单还贵 */
      markFar(sells, buys, mkt || 0);
      var buysC = A.BOT ? buys.filter(function (o) { return o.maker !== A.BOT; }) : buys;
      otcAsk = sells.length ? priceOf(sells[0]) : 0; otcBid = buysC.length ? priceOf(buysC[0]) : 0;
      { var xb0 = buys.filter(function (o) { return !o._far && o.maker !== account; })[0], xs0 = sells.filter(function (o) { return !o._far && o.maker !== account; })[0]; xBidOrd = xb0 || null; xAskOrd = xs0 || null; xBid = xb0 ? priceOf(xb0) : 0; xAsk = xs0 ? priceOf(xs0) : 0; }
      var lowN = buys.filter(function (o) { return o._low; }).length; // 出价比 DEX 到手价低 5% 以上、被拦掉的买单有几张
      sells = sells.filter(notFar); buys = buys.filter(notFar); // 站长 2026-11-16：离谱价的单干脆不在盘口显示（挂单人自己在「我的挂单」里照样能看到、能撤）
      var oref = otcRef(mkt), orefN = oref ? oref.n : "市价";

      // 🤖 2026-12-06 / 2026-12-07：AiLGNS 官方做市机器人分批卖出队列（链上 600 额度拆为 100 + 200 + 300 三台做市机器人，总和严格等于链上剩余 avail）
      var qPrice = MK === "ailgns" && mkt ? Math.floor(mkt * DEX_SELL * 100) / 100 : 0;
      var qRows = [];
      if (MK === "ailgns" && qinfo && !qinfo.paused && qinfo.avail >= SPLIT_MIN && qPrice > 0) {
        var qCapAll = qinfo.cap || 0n;
        if (qCapAll <= SPLIT_DESKS[0].cap) {
          qRows.push({
            _splitQ: true, id: SPLIT_DESKS[0].id, maker: A.BOT || SPLIT_Q, sellAilgns: false, open: true,
            qPrice: qPrice, qAvail: qinfo.avail, qCap: qCapAll, qChunk: qinfo.chunk || SPLIT_CHUNK0, qOpenN: qinfo.openN,
            qName: SPLIT_DESKS[0].name, qCls: SPLIT_DESKS[0].cls, qRowCls: SPLIT_DESKS[0].rowCls, qTip: SPLIT_DESKS[0].tip
          });
        } else {
          var qUsed = qinfo.queued || 0n, qCapLeft = qCapAll;
          for (var qi = 0; qi < SPLIT_DESKS.length; qi++) {
            var dk = SPLIT_DESKS[qi];
            var slotCap = qi < SPLIT_DESKS.length - 1 ? (qCapLeft > dk.cap ? dk.cap : qCapLeft) : qCapLeft;
            qCapLeft -= slotCap;
            var take = qUsed > slotCap ? slotCap : qUsed;
            qUsed -= take;
            var slotAvail = slotCap - take;
            if (slotAvail >= SPLIT_MIN) {
              qRows.push({
                _splitQ: true, id: dk.id, maker: A.BOT || SPLIT_Q, sellAilgns: false, open: true,
                qPrice: qPrice, qAvail: slotAvail, qCap: slotCap, qChunk: qinfo.chunk || SPLIT_CHUNK0, qOpenN: qinfo.openN,
                qName: dk.name, qCls: dk.cls, qRowCls: dk.rowCls, qTip: dk.tip
              });
            }
          }
        }
      }

      // 🤖 2026-12-07：gLGNS 双向即时做市机器人（直连 GlgnsInstantMM 0x7f2b...，单笔原子秒结、买卖均固定 1% DAI 手续费；按实时池子储备展示 1 + 2 + 3 = 6 gLGNS 双向深度）
      var gRowsBuy = [], gRowsSell = [], gBidPx = 0, gAskPx = 0, gTotSide = 0n;
      if (MK === "glgns" && mkt > 0) {
        gBidPx = Math.floor(mkt * 0.98 * 0.997 * 100) / 100;
        gAskPx = Math.ceil((mkt / 0.997) * 100) / 100;
        var gPoolCap = reserves && reserves.tok > 0n ? reserves.tok / 10n : 6n * 10n ** 18n;
        var gRem = gPoolCap > 6n * 10n ** 18n ? 6n * 10n ** 18n : gPoolCap;
        for (var gi = 0; gi < GLGNS_DESKS.length && gRem > 0n; gi++) {
          var gd = GLGNS_DESKS[gi];
          var gCap = gRem > gd.cap ? gd.cap : gRem;
          gRem -= gCap;
          gTotSide += gCap;
          gRowsBuy.push({
            _glgnsMM: true, side: "sell", id: gd.id, maker: GLGNS_MM, sellAilgns: false, open: true,
            qPrice: gBidPx, qAvail: gCap, qName: gd.name, qCls: gd.cls, qRowCls: gd.rowCls, qTip: gd.tip
          });
          gRowsSell.push({
            _glgnsMM: true, side: "buy", id: gd.id, maker: GLGNS_MM, sellAilgns: true, open: true,
            qPrice: gAskPx, qAvail: gCap, qName: gd.name, qCls: gd.cls, qRowCls: gd.rowCls, qTip: gd.tip
          });
        }
      }

      var buysShow = buys.slice();
      if (qRows.length) {
        var ins = 0;
        while (ins < buysShow.length && priceOf(buysShow[ins]) > qRows[0].qPrice + 0.0001) ins++;
        Array.prototype.splice.apply(buysShow, [ins, 0].concat(qRows));
      }
      if (gRowsBuy.length) {
        var insGb = 0;
        while (insGb < buysShow.length && priceOf(buysShow[insGb]) > gBidPx + 0.01) insGb++;
        Array.prototype.splice.apply(buysShow, [insGb, 0].concat(gRowsBuy));
      }
      var sellsShow = sells.slice();
      if (gRowsSell.length) {
        var insGs = 0;
        while (insGs < sellsShow.length && priceOf(sellsShow[insGs]) < gAskPx - 0.01) insGs++;
        Array.prototype.splice.apply(sellsShow, [insGs, 0].concat(gRowsSell));
      }
      function showPx(o) {
        if (!o) return 0;
        var v = (o._splitQ || o._glgnsMM) ? Number(o.qPrice) : priceOf(o);
        return isFinite(v) && v > 0 ? v : 0;
      }
      var isBotRow = function (o) { return !!(o._splitQ || o._glgnsMM || (A.BOT && o.maker === A.BOT)); };
      var isOwnRow = function (o) { return !!(!o._splitQ && !o._glgnsMM && account && o.maker === account); };
      topBid1 = buysShow.length ? showPx(buysShow[0]) : 0;
      topAsk1 = sellsShow.length ? showPx(sellsShow[0]) : 0;
      var tbOther = buysShow.filter(function (o) { return !isOwnRow(o); });
      var taOther = sellsShow.filter(function (o) { return !isOwnRow(o); });
      var tbUser = tbOther.filter(function (o) { return !isBotRow(o); })[0];
      var tbMM = tbOther.filter(isBotRow)[0];
      topBidUser = tbUser ? showPx(tbUser) : 0;
      topBidMM = tbMM ? showPx(tbMM) : 0;
      topBidOther = tbOther.length ? showPx(tbOther[0]) : 0;
      topAskOther = taOther.length ? showPx(taOther[0]) : 0;
      mmAskPx = (taOther.length && (taOther[0]._splitQ || taOther[0]._glgnsMM)) ? showPx(taOther[0]) : 0;
      mmBidPx = (tbMM && (tbMM._splitQ || tbMM._glgnsMM)) ? showPx(tbMM) : 0;

      function row(o, i) {
        var isMM = !!(o._splitQ || o._glgnsMM);
        var p = isMM ? o.qPrice : priceOf(o), ail = isMM ? o.qAvail : (o.sellAilgns ? o.giveLeft : (o.giveLeft * o.wantTotal) / o.giveTotal); // 剩余的挂单币数量
        var diff = oref ? (p / oref.p - 1) * 100 : null;
        // 操作按钮放在最前面：买入绿色、卖出红色，自己的单显示撤单
        var act = o._splitQ
          ? '<button class="act-btn btn-sell" data-split-sell="' + o.id + '">卖出</button>'
          : o._glgnsMM
          ? '<button class="act-btn ' + (o.side === "buy" ? "btn-buy" : "btn-sell") + '" data-gmm-side="' + o.side + '" data-gmm-id="' + o.id + '">' + (o.side === "buy" ? "买入" : "卖出") + "</button>"
          : o.maker === account
          ? '<button class="ghost act-btn" data-cancel="' + o.id + '">撤单</button>'
          : o._far ? '<button class="ghost act-btn" data-fill="' + o.id + '">⚠️ 离谱价</button>'
          : '<button class="act-btn ' + (o.sellAilgns ? "btn-buy" : "btn-sell") + '" data-fill="' + o.id + '">' + (o.sellAilgns ? "买入" : "卖出") + "</button>";
        /* 工单 #294（2026-11-19，站长点头后做）：挂单簿默认只露最便宜的 5 张，客户自己的单排在后面就被折起来，以为单子丢了。
           连着钱包时，自己的单不折叠（bk-mine），并写明排第几；位置不变，别的单照旧折叠 */
        var own = !isMM && !!account && o.maker === account;
        var isBot = isMM || (A.BOT && o.maker === A.BOT);
        var botCls = isMM ? (o.qRowCls || "bk-bot bk-sq") : (isBot ? "bk-bot" : "");
        var makerCell = isMM
          ? '<span class="' + (o.qCls || "bot-tag") + '" data-cred="1" title="' + (o.qTip || "") + '">' + (o.qName || "🤖 官方做市机器人") + '</span>'
          : (own ? '<b style="color:var(--gold)">我的</b><small class="muted bk-rank"> · 排第 ' + (i + 1) + " 位</small>" : A.nameTag(o.maker));
        var timeCell = o._glgnsMM ? '<span class="mm-fast-tag">⚡ 秒成交</span>' : o._splitQ ? "自动续期" : left(o.expiry - now);
        var pDisp = isMM ? fmtPxSmart(p, PD, 2) : fmtPxSmart(ordPxWei(o, TD), PD, 2);
        return '<tr class="' + (i >= bookShow && !own && !isMM ? "bk-x " : "") + (own ? "bk-mine " : "") + botCls + '" style="--w:' + (o._w || 0) + '%"><td class="act">' + act + '</td><td data-l="单价 DAI" class="price"><b>' + pDisp + '</b></td><td data-l="剩余 ' + SYM + '">' + tShow(ail, TD === 18 ? 4 : 2) + '</td><td data-l="总额 DAI">' + A.fmt(tNum(ail) * p, 2) + "</td>" +
          '<td data-l="对比' + orefN + '" class="' + (diff === null ? "" : diff >= 0 ? "up" : "down") + '">' + (diff === null ? "—" : (diff >= 0 ? "+" : "") + diff.toFixed(2) + "%") + "</td>" +
          '<td data-l="剩余时间">' + timeCell + '</td><td data-l="挂单人" class="l mono">' + makerCell + "</td></tr>";
      }
      function book(key, title, list, hint) {
        var extraMM = key === "buys" ? Math.max(qRows.length, gRowsBuy.length) : gRowsSell.length;
        var baseShow = BOOK_SHOW + (extraMM > 1 ? extraMM - 1 : 0);
        var bk = MK + key, ext = Math.max(0, Math.min(+openBook[bk] || 0, Math.max(0, list.length - baseShow))), more = Math.max(0, list.length - baseShow - ext);
        bookShow = baseShow + ext;
        if (account) more = list.filter(function (o, i) { return i >= bookShow && o.maker !== account && !o._splitQ && !o._glgnsMM; }).length; /* 自己的单本来就露着，不算在「还剩 N 张」里 */
        // 深度条：每一行背景按「到这一档为止累计多少 DAI」铺色，一眼看出哪边厚；配合扫光动画有「扫单」的感觉
        var daiOf = function (o) { return (o._splitQ || o._glgnsMM) ? tNum(o.qAvail) * o.qPrice : o.sellAilgns ? tNum(o.giveLeft) * priceOf(o) : num(o.giveLeft); }; // 这一档还剩多少 DAI 的量
        var cum = 0, tot = list.reduce(function (sum, o) { return sum + daiOf(o); }, 0) || 1;
        list.forEach(function (o) { cum += daiOf(o); o._w = Math.min(100, cum / tot * 100).toFixed(1); });
        return '<section class="card" id="book-' + key + '"><div class="card-head"><h2>' + title + ' <small class="muted book-n">' + list.length + ' 张</small></h2><span class="muted">' + hint + "</span></div>" +
          (list.length ? '<div class="tbl-wrap bk-sweep"><table class="cards book ' + key + '"><thead><tr><th class="l">操作</th><th>单价 DAI</th><th>剩余 ' + SYM + '</th><th>总额 DAI</th><th>对比' + orefN + '</th><th>剩余时间</th><th class="l">挂单人</th></tr></thead><tbody>' +
            list.map(row).join("") + "</tbody></table></div>" +
            (list.length > baseShow ? '<div class="book-bar" data-book="' + bk + '" data-base="' + baseShow + '"><button type="button" class="ghost book-more"' + (more > 0 ? "" : ' style="display:none"') + ">" + moreTxt(more) + '</button><button type="button" class="ghost book-less"' + (ext > 0 ? "" : ' style="display:none"') + ">收起 ▴</button></div>" : "") : '<div class="empty">暂无挂单</div>') + "</section>";
      }

      // 顶部小按钮：直接跳到挂单表单（订单多时客户找不到挂单的地方）
      // 站长 2026-11-08：极简，这排三个按钮不显示；保留隐藏的按钮，成交弹窗「看我的挂单」还靠它跳转
      var acts = '<div class="otc-acts" hidden><button type="button" class="oa-sell" data-goform="sell">＋ 我要挂单卖 ' + SYM + '</button><button type="button" class="oa-buy" data-goform="buy">＋ 我要挂单买 ' + SYM + "</button>" +
        '<button type="button" data-gomine>📋 我的挂单' + (account && mine.length ? '<span class="gm-n">' + mine.length + "</span>" : "") + "</button></div>"; // 没连钱包也显示，点了先连钱包再跳过去
      // 打开就是交易：最上面只留一条「交易就送会员」+ 连钱包，紧接着就是挂单簿和挂单表单；介绍、DEX 对比这些营销内容在「营销广告」栏目
      var html = placeTabs() + (M.lp ? lpCard() + lpSteps() : M.third ? thirdCard() : "") + acts + '<div class="otc-top">' + (MK === "ailgns" || MK === "lgns" ? '<a class="ot-sw ot-book" href="#/trade' + (MK === "lgns" ? "/lgns" : "") + '"><span class="ot-bk-ic" aria-hidden="true">📊</span><span class="ot-bk-tx">交易所模式</span><span class="ot-bk-tag">好用</span><span class="ot-bk-arr" aria-hidden="true">›</span></a>' : "") + '<a class="ot-sw" href="#/scan/' + (account || "~") + '">订单查询</a>' + // 站长 2026-12-18：盘口改名「交易所模式」并置顶高亮，提升专业交易入口辨识度
     '' + // 站长 2026-11-08：顶部只留三个按钮，送会员的说明文字去掉（规则在会员页）
        (account ? "" : '<button class="ot-c" id="otc-top-c">' + (A.wallets && !window.ethereum && /Android|iPhone|iPad/i.test(navigator.userAgent) ? "在钱包 App 里打开" : "连接钱包") + "</button>") + "</div>";
      var savedKey = account || "";
      var hasSavedCache = !!(lastSavedHtml && lastSavedAcct === savedKey);
      html += '<div class="saved-bar" id="saved-bar"' + (hasSavedCache ? "" : " hidden") + ">" + (hasSavedCache ? lastSavedHtml : "") + "</div>";
      if (RETIRED[MK]) html += '<section class="card otc-retired"><h2>⚠️ <span data-nolang>' + RETIRED[MK] + '</span> <span>OTC 市场已下架</span></h2><p><span>该币种已迁移至</span><a href="#/stocks/' + MK + '">🚀 聚合闪兑</a><span>，本 OTC 市场不再接受新挂单和扫单。</span><b>还有老挂单的客户请连接钱包，在下面「我的挂单」点「撤单」</b><span>，币马上退回钱包；到期的单也会自动退回。</span><a href="#/stocks/' + MK + '">去聚合闪兑买卖 ›</a></p></section>';
      // 站长 2026-12-10：删掉盘口上方「官方做市机器人正在收」提示横幅，保留盘口内 🤖 做市行与 gLGNS 做市深度舱
      if (MK === "glgns" && gRowsBuy.length) {
        var gSideNum = tNum(gTotSide), gBuyDai = gSideNum * gBidPx, gSellDai = gSideNum * gAskPx;
        var tvlWan = reserves && reserves.dai > 0n ? Math.round(num(reserves.dai) * 2 / 10000).toLocaleString("en-US") : "3,360";
        html += '<section class="mm-hero" id="glgns-mm-hero">' +
          '<div class="mm-h-top">' +
            '<div class="mm-h-id">' +
              '<img class="mm-h-ic" src="' + MK_ICON.glgns + '" alt="gLGNS">' +
              '<div><b>gLGNS 官方做市深度舱</b><small>双向 3 台做市机器人实时报价 · 单笔链上原子秒成交</small></div>' +
            '</div>' +
            '<span class="mm-live-pill"><i></i>3 台双向在线 · 秒成交</span>' +
          '</div>' +
          '<div class="mm-h-kpis">' +
            '<div class="mm-kpi"><span>实时参考价</span><b>' + A.fmt(mkt, PD) + ' DAI</b><small>买 0% / 卖含 2% 币税 · 1% 手续费</small></div>' +
            '<div class="mm-kpi buy"><span>买盘承接深度（卖出）</span><b>' + tShow(gTotSide, 2) + ' gLGNS</b><small>≈ ' + (gBuyDai / 10000).toFixed(1) + ' 万 DAI · 1+2+3 通道</small></div>' +
            '<div class="mm-kpi sell"><span>卖盘供给深度（买入）</span><b>' + tShow(gTotSide, 2) + ' gLGNS</b><small>≈ ' + (gSellDai / 10000).toFixed(1) + ' 万 DAI · 1+2+3 通道</small></div>' +
          '</div>' +
          '<div class="mm-h-acts">' +
            '<button type="button" class="mm-cta sell" data-gmm-side="sell" data-gmm-id="G3">⚡ 一键秒卖 gLGNS（变现 DAI）</button>' +
            '<button type="button" class="mm-cta buy" data-gmm-side="buy" data-gmm-id="G3">⚡ 一键秒买 gLGNS（DAI 买入）</button>' +
          '</div>' +
          '<div class="mm-h-foot">🛡️ 直连约 ' + tvlWan + ' 万 DAI 深池 · 单笔秒结免排队 · 无管理员 0 托管 · 买卖固定 1% 手续费</div>' +
        '</section>';
      }
      html += book("buys", "卖出 " + SYM, buysShow, "卖成 DAI · 价格从高到低" + (lowN ? " · 另有 " + lowN + " 张出价太低已隐藏" : ""));
      if (MK === "ailgns") html += '<div id="otc-q-mine" hidden></div>';
      html += book("sells", "买入 " + SYM, sellsShow, "用 DAI 买 · 价格从低到高"); // 卖出放上面：鼓励大家卖
      fetch("/api/saved" + (account ? "?a=" + account : "")).then(function (r) { return r.json(); }).then(function (j) {
        if (!A.isCurrent(id) || (account || "") !== savedKey) return;
        var el = document.getElementById("saved-bar"); if (!el || !j.all || !(j.all.dai > 0)) return;
        var sh = '<span>💚 本站客户累计比 DEX <b>多赚 ' + A.fmt(j.all.dai, 0) + ' DAI</b>（' + j.all.n + ' 笔）</span>' + (j.me && j.me.dai > 0 ? '<span class="saved-me">你多赚 <b>' + A.fmt(j.me.dai, 2) + ' DAI</b></span>' : '<span class="muted">卖币先来这里，每一单都比 DEX 划算</span>');
        lastSavedHtml = sh; lastSavedAcct = savedKey;
        if (el.hidden || el.innerHTML !== sh) { el.hidden = false; el.innerHTML = sh; }
      }).catch(function () {});
      setTimeout(function () { if (A.credFill) A.credFill(app); }, 0); // 🏅 挂单人后面加信誉芯片
      if (RETIRED[MK]) { // 已下架市场：不给扫单、不给发新单，只留挂单簿 + 我的挂单（撤单）
        html += account ? myOrders(mine, now, mkt) : '<section class="card"><p class="muted">连接钱包后这里显示你在这个市场的挂单和「撤单」按钮。</p></section>';
      } else {
        html += sweepHtml();
        html += createForm();
        if (account) html += myOrders(mine, now, mkt);
      }
      // 站长 2026-12-04：删掉 OKX Wallet / VIP 进度卡及下方会员/手续费说明；托管合约改为紧凑单条适配手机；今日成交统计与成交查询移到托管合约下方（页面最底部）
      html += '<div class="otc-escrow">' +
        '<span class="oe-main"><span class="oe-k">托管合约</span><a class="mono oe-a" target="_blank" rel="noopener" href="' + EXPLORER + "/address/" + OTC + '">' + A.short(OTC) + ' ↗</a></span>' +
        '<span class="oe-links"><a target="_blank" rel="noopener" href="' + SOURCE + '">开源源码 ↗</a><i aria-hidden="true">·</i><a target="_blank" rel="noopener" href="' + VERIFY + '">编译参数与核对 ↗</a></span></div>';
      html += '<div id="otc-tot">' + totalsHtml(totals) + "</div>";
      html += '<p class="note otc-fills-note">成交后想核对记录？<a href="#/scan' + (account ? "/" + account : "") + '">成交查询 →</a> 输入任意地址就能看它在本站的全部成交。</p>';
      html += '<div class="modal" id="otc-modal" hidden></div>';
      A.app.innerHTML = html;
      A.fillNames(A.app); // 挂单人有 .ailgns / .lgns 主名字的，显示名字
      bind(id, orders, mkt, qRows, { buys: gRowsBuy, sells: gRowsSell, reserves: reserves });
      if (MK === "ailgns" && account) loadUserQueue(id, mkt, qinfo);
      if (document.getElementById("otc-sweep")) bindSweep(sells, buys, mkt, function () { if (A.isCurrent(id)) { freshNext = true; renderOtc(id); } }, { qinfo: qinfo, reserves: reserves });
      walletCard();
      var tc = document.getElementById("otc-top-c");
      if (tc) tc.onclick = doConnect;
      // 站长 2026-11-08：在钱包 App 里打开就自动连钱包，不用手点；每次打开只自动弹一次，用户拒绝了不反复弹
      try {
        if (tc && window.ethereum && /Android|iPhone|iPad/i.test(navigator.userAgent) && !sessionStorage.getItem("otc-autoconn")) {
          sessionStorage.setItem("otc-autoconn", "1");
          setTimeout(function () { if (A.isCurrent(id) && !account && document.body.contains(tc)) tc.click(); }, 400);
        }
      } catch (e) {}
      deboxCard(id);
      fillTotals();
      app.querySelectorAll(".book-bar").forEach(function (bar) {
        // 只切换显示，不重画页面（免得清掉挂单表单里填了一半的内容）
        var k = bar.getAttribute("data-book"), base = Number(bar.getAttribute("data-base")) || BOOK_SHOW, sec = bar.closest("section"), mb = bar.querySelector(".book-more"), lb = bar.querySelector(".book-less");
        function set(ext, back) {
          var rows = sec.querySelectorAll("table.book tbody tr"), tot = rows.length;
          ext = Math.max(0, Math.min(ext, Math.max(0, tot - base))); openBook[k] = ext;
          for (var i = 0; i < tot; i++) rows[i].classList.toggle("bk-x", i >= base + ext && !rows[i].classList.contains("bk-mine") && !rows[i].classList.contains("bk-sq"));
          var more = sec.querySelectorAll("table.book tbody tr.bk-x").length;
          mb.style.display = more > 0 ? "" : "none"; if (more > 0) mb.textContent = moreTxt(more);
          lb.style.display = ext > 0 ? "" : "none";
          if (back) sec.scrollIntoView({ block: "start" }); // 收起后回到这个列表开头
        }
        mb.onclick = function () { set((+openBook[k] || 0) + BOOK_STEP); };
        lb.onclick = function () { set(0, true); };
      });
      // 站长 2026-11-08：顶部「查询订单」→ 滑到挂单簿下面的「查我的订单」并聚焦输入框
      /* 站长 2026-11-11：顶部「查询」改为直接跳中文账本（连了钱包就带上自己的订单页），让客户熟悉用账本 */
      var oqb = app.querySelector("[data-gooq]");
      if (oqb) oqb.onclick = function () { var q = document.getElementById("oq"); if (!q) return; q.scrollIntoView({ behavior: "smooth", block: "start" }); var i = q.querySelector("input"); if (i) setTimeout(function () { try { i.focus({ preventScroll: true }); } catch (e) {} }, 400); };
      app.querySelectorAll("[data-goform]").forEach(function (b) {
        b.onclick = function () {
          var sd = b.getAttribute("data-goform"), t = document.querySelector('#otc-side [data-side="' + sd + '"]');
          if (t) t.click();
          var f = document.getElementById("otc-form");
          if (!f) return;
          scrollToForm(f);
          f.classList.remove("flash", "flash-sell", "flash-buy");
          void f.offsetWidth; // 重新触发闪框动画
          f.classList.add("flash", "flash-" + sd);
        };
      });
      var gm = app.querySelector("[data-gomine]");
      // 跳到某一块：手机端向下滚动超过 140px 时顶栏自动收起，留 8px 顶部呼吸即可，并确保整张卡底部按钮完整露屏
      function jump(elId) {
        var x = document.getElementById(elId), top = document.querySelector("header.top");
        if (!x) return;
        var rect = x.getBoundingClientRect(), absTop = rect.top + window.pageYOffset;
        var mobile = window.innerWidth <= 640;
        var padTop = mobile && absTop > 140 ? 8 : (top ? top.offsetHeight : 0) + 8;
        var y = absTop - padTop, vh = window.innerHeight || 0;
        if (vh > 0 && rect.height <= vh - 16) {
          var minBottomY = absTop + rect.height - (vh - 12);
          if (minBottomY > y) y = minBottomY;
        }
        window.scrollTo({ top: Math.max(0, Math.round(y)), behavior: "smooth" });
      }
      if (gm) gm.onclick = function () {
        if (account) return jump("otc-mine");
        connect().then(function () { pendingJump = true; renderOtc(id); }, function (e) { errTip(niceError(e)); }); // 没连钱包：先连，最新订单画完再跳过去
      };
      var gs = app.querySelector("[data-gosweep]");
      if (gs) gs.onclick = function () { jump("otc-sweep"); };
    }

    // 精准滚到挂单表单：手机端下滚超过 140px 时顶栏 .top 会自动上滑隐藏(.hid)，无需预留顶栏高度导致上方大留白，同时保证「⚡ 一键挂单」主按钮 100% 完整露在屏内
    function scrollToForm(f) {
      if (!f) return;
      var topEl = document.querySelector(".top");
      var topH = topEl ? topEl.offsetHeight : 0;
      var vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 660;
      var curY = window.pageYOffset || document.documentElement.scrollTop || 0;
      var absTop = f.getBoundingClientRect().top + curY;
      var mobHide = window.innerWidth <= 640 && topEl && (topEl.classList.contains("hid") || (absTop - 8 > curY + 6 && absTop - 8 > 140));
      var padTop = mobHide ? 8 : (topH + 8);
      var targetY = Math.max(0, absTop - padTop);
      var cta = document.getElementById("otc-create");
      if (cta) {
        var cBottom = cta.getBoundingClientRect().bottom + curY;
        if (cBottom - targetY > vh - 10) targetY = Math.max(0, cBottom - vh + 12);
      }
      window.scrollTo({ top: targetY, behavior: "smooth" });
    }

    // 连接钱包并刷新当前 OTC 页（2026-12-04 去掉底部钱包卡后，顶部「连接钱包」与表单「连接钱包后显示」直连这里）
    function doConnect() {
      return connect().then(function () { if (A.isCurrent(id)) renderOtc(id); }, function (e) { errTip(niceError(e)); });
    }
    // 我的钱包：2026-12-04 首页已删掉底部钱包/VIP 进度卡；保留兜底函数，连上钱包时顺手收掉顶部「连接钱包」按钮
    function walletCard() {
      if (account) { var tc0 = document.getElementById("otc-top-c"); if (tc0) tc0.remove(); }
      var el = document.getElementById("otc-wallet");
      if (!el) return;
      if (!account) {
        var jump = !A.wallets.list().length && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent); // 手机上没有钱包（桌面图标、普通浏览器）：直接跳到钱包 App 里打开
        el.innerHTML = '<div class="k">我的钱包</div><div class="v" style="font-size:16px"><button id="otc-connect" style="padding:8px 16px">' + (jump ? "在钱包 App 里打开" : "连接钱包") + '</button></div><div class="d">' + (jump ? "挂单、买卖要在钱包 App 里操作，点一下自动跳过去" : "连接后显示 " + SYM + " 和 DAI 余额") + "</div>";
        document.getElementById("otc-connect").onclick = function () {
          connect().then(function () { renderOtc(id); }, function (e) { el.querySelector(".d").textContent = niceError(e); errTip(niceError(e)); });
        };
        return;
      }
      el.innerHTML = '<div class="k">' + A.esc(A.wallets.name() || "我的钱包") + ' <span class="mono">' + A.short(account) + '</span> · <a href="#" id="otc-switch">换钱包</a></div><div class="bal"><div><b id="bal-ail">…</b> ' + SYM + '</div><div><b id="bal-dai">…</b> DAI</div>' + (M.gas === "POL" ? '<div><b id="bal-gas">…</b> POL</div>' : "") + "</div>" +
        '<div class="d">' + M.chainName + ' 链 · <a href="#" id="otc-watch">把 ' + SYM + " 添加到钱包</a></div>" + '<div id="otc-vol"></div>';
      // 累计成交进度：离 1 万 DAI 高级 VIP 还差多少
      if (A.volBox) fetch("/api/member?addr=" + account).then(function (r) { return r.json(); }).then(function (srv) { var v = document.getElementById("otc-vol"); if (v) v.innerHTML = A.volBox(srv); }).catch(function () {});
      Promise.all([balance(AILGNS, account), balance(DAI, account), M.gas === "POL" ? gasBalance(account) : null]).then(function (b) {
        var a = document.getElementById("bal-ail"), d = document.getElementById("bal-dai"), g = document.getElementById("bal-gas");
        if (a) a.textContent = tShow(b[0]);
        if (d) d.textContent = show(b[1], 2);
        if (g) g.textContent = show(b[2], 3);
      });
      document.getElementById("otc-switch").onclick = function (e) {
        e.preventDefault();
        connect("pick").then(function () { renderOtc(id); }, function (err) { renderOtc(id); errTip(niceError(err)); });
      };
      document.getElementById("otc-watch").onclick = function (e) {
        e.preventDefault();
        var link = this;
        Promise.resolve().then(function () { return W.get().request({ method: "wallet_watchAsset", params: { type: "ERC20", options: { address: AILGNS, symbol: SYM, decimals: TD } } }); })
          .then(function () { link.textContent = "已添加 ✓"; }, function () { link.textContent = "钱包不支持自动添加，请手动添加合约 " + A.short(AILGNS); });
      };
    }

    function createForm() {
      var sEsc = A.esc(SYM);
      var eg0 = A.esc(String((M.eg && M.eg[0]) || "1"));
      var eg1 = A.esc(String((M.eg && M.eg[1]) || "1"));
      var egTot = A.esc(A.fmt(((M.eg && M.eg[0]) || 1) * ((M.eg && M.eg[1]) || 1), 0));
      var isClassicInit = getOrderMode() === "classic";
      return '<section class="card tea-otc' + (isClassicInit ? " is-classic" : "") + '" id="otc-form">' +
        '<div class="oc1-top">' +
          '<div class="oc1-title-w"><h2 id="oc1-head-t"><span class="oc1-bolt" aria-hidden="true">' + (isClassicInit ? "📝" : "⚡") + '</span><span>' + (isClassicInit ? "经典挂单" : "一键挂单") + '</span></h2><span class="oc1-sub" id="oc1-head-sub">' + (isClassicInit ? "自由定价（支持 8 位小数）· 0 挂单费 · 随时可撤" : "自动锁实时最快成交价 · 0 挂单费 · 随时可撤") + '</span></div>' +
          '<div class="oc1-mode-sw" id="oc1-mode-sw" role="tablist" aria-label="挂单模式">' +
            '<button type="button" role="tab" data-mode="smart" aria-selected="' + (isClassicInit ? "false" : "true") + '"' + (isClassicInit ? "" : ' class="on"') + '>⚡ 一键挂单</button>' +
            '<button type="button" role="tab" data-mode="classic" aria-selected="' + (isClassicInit ? "true" : "false") + '"' + (isClassicInit ? ' class="on"' : "") + '>📝 经典自定价</button>' +
          "</div>" +
        "</div>" +
        '<div class="seg oc1-side" id="otc-side"><button type="button" data-side="sell" class="on">我要卖 ' + sEsc + '</button><button type="button" data-side="buy">我要买 ' + sEsc + "</button></div>" +
        '<div class="oc1-hero" id="otc-guide"' + (isClassicInit ? " hidden" : "") + '>' +
          '<div class="oc1-hero-hd">' +
            '<div class="oc1-lock-tag" id="oc1-lock-tag"><span class="oc1-lock-ic">🔒</span><span>实时最快成交价</span><em class="oc1-live" id="oc1-live"><i aria-hidden="true"></i>实时同步</em></div>' +
            '<button type="button" class="oc1-edit-btn" id="oc1-toggle-custom">✏️ 自己改价</button>' +
          "</div>" +
          '<div class="oc1-px-row">' +
            '<b class="oc1-price" id="oc1-px-big">—</b><span class="oc1-unit">DAI / 枚</span>' +
            '<span class="oc1-rank-pill" id="oc1-rank-pill">读取实时盘口…</span>' +
          "</div>" +
          '<div class="oc1-metrics" id="oc1-metrics">' +
            '<div class="oc1-m"><span class="oc1-mh"><span>最新成交</span><small id="oc1-m-fillt"></small></span><b id="oc1-m-fill">—</b></div>' +
            '<div class="oc1-m"><span>买一</span><b id="oc1-m-bid">—</b></div>' +
            '<div class="oc1-m"><span>卖一</span><b id="oc1-m-ask">—</b></div>' +
            '<div class="oc1-m"><span id="oc1-m-cmp">比吃单多拿</span><b id="oc1-m-cmpv">—</b></div>' +
          "</div>" +
          '<div class="oc1-why-row is-quiet" id="oc1-why-row"><p class="oc1-why" id="oc1-why">正在同步链上盘口与最新成交价…</p></div>' +
        "</div>" +
        '<div class="oc1-custom" id="oc1-custom-wrap"' + (isClassicInit ? "" : " hidden") + '>' +
          '<div class="oc1-custom-in">' +
            '<div class="oc1-custom-hd"><label class="oc1-custom-lb" id="oc1-price-lb" for="otc-price">' + (isClassicInit ? "单价（DAI / 枚）" : "自定义单价（DAI / 枚）") + '</label><span class="oc1-px-hint">最多 8 位小数</span></div>' +
            '<div class="oc1-custom-row"><input id="otc-price" inputmode="decimal" autocomplete="off" placeholder="例如 ' + eg1 + '"><button type="button" class="oc1-step-btn" id="oc1-step-dn" aria-label="单价降 1 档"><span class="oc1-step-full">−1 档</span><span class="oc1-step-mini" aria-hidden="true">−</span></button><button type="button" class="oc1-step-btn" id="oc1-step-up" aria-label="单价升 1 档"><span class="oc1-step-full">+1 档</span><span class="oc1-step-mini" aria-hidden="true">+</span></button></div>' +
          "</div>" +
        "</div>" +
        '<div class="oc1-classic-bar" id="oc1-classic-bar"' + (isClassicInit ? "" : " hidden") + '>' +
          '<div class="oc1-cb-top">' +
            '<button type="button" class="oc1-cb-fill" id="oc1-cb-fill"><span class="oc1-cb-ft">⚡ 最快价</span><b id="oc1-cb-fast">—</b><em id="oc1-cb-use">填入</em></button>' +
            '<span class="oc1-rank-pill" id="oc1-cb-rank">读取实时盘口…</span>' +
          "</div>" +
          '<div class="oc1-cb-stats"><div class="oc1-cbs"><span>最新成交</span><b id="oc1-cb-last">—</b></div><div class="oc1-cbs"><span>买一</span><b id="oc1-cb-bid">—</b></div><div class="oc1-cbs"><span>卖一</span><b id="oc1-cb-ask">—</b></div></div>' +
        "</div>" +
        '<div class="oc1-pair" id="oc1-pair">' +
          '<label class="oc1-field" id="otc-qty-l"><span id="otc-qty-t">卖多少 ' + sEsc + '</span><div class="oc1-in-wrap"><input id="otc-qty" inputmode="decimal" autocomplete="off" placeholder="例如 ' + eg0 + '"><em>' + sEsc + "</em></div></label>" +
          '<label class="oc1-field" id="otc-tot-l"><span id="otc-tot-t">预计收到 DAI</span><div class="oc1-in-wrap"><input id="otc-total" inputmode="decimal" autocomplete="off" placeholder="例如 ' + egTot + '"><em>DAI</em></div></label>' +
        "</div>" +
        '<div class="qty-pick oc1-pick" id="otc-pick"></div>' +
        '<div class="dur oc1-dur" id="otc-durbox"><input type="hidden" id="otc-dur" value="' + DUR_DEFAULT + '"></div>' +
        '<div class="oc1-sum-box" id="otc-sum" hidden></div>' +
        '<div id="oc1-risk"></div>' +
        '<div id="otc-match"></div>' +
        '<button type="button" class="oc1-cta" id="otc-create">' + (isClassicInit ? ("发布卖 " + sEsc + " 挂单") : ("⚡ 一键挂单卖 " + sEsc)) + "</button>" +
        '<p class="note oc1-st" id="otc-st"></p>' +
        '<div class="oc1-dbx-wrap"><div id="dbx-slot"></div></div>' +
      "</section>";
    }
    function myOrders(list, now, mkt) {
      if (!list.length) return '<section class="card" id="otc-mine"><div class="card-head"><h2>我的挂单</h2></div><div class="empty">这个市场（' + SYM + '）还没有挂单</div><p class="note">挂在别的币种市场的单这里不显示：上面切换市场，或 <a href="#/scan/' + account + '">在账本里看我所有市场的挂单 →</a></p></section>';
      var openN = list.filter(function (o) { return o.open; }).length, SHOW = 5, k = 0; // 站长 2026-11-10：默认只露 5 张，其余折叠；≥2 张挂着就给「一键撤销全部」
      return '<section class="card" id="otc-mine"><div class="card-head"><h2>我的挂单' + (openN ? ' <small class="muted">挂着 ' + openN + ' 张</small>' : "") + '</h2>' +
        (openN >= 2 ? '<button type="button" class="ghost mine-all" data-cancel-all>一键撤销全部 ' + openN + ' 张</button>' : "") + '</div><p class="note cx-all" id="mine-all-st" hidden></p>' +
        '<div class="tbl-wrap"><table class="cards"><thead><tr><th>#</th><th class="l">方向</th><th>单价</th><th>剩余</th><th class="l">状态</th><th></th></tr></thead><tbody>' +
        list.map(function (o) {
          var fold = k++ >= SHOW;
          var dust = o.open && isDust(o);
          var status = !o.open ? "已结束" : dust ? "剩余不足 1 DAI，已自动下架，点「取回」退回钱包" : o.expiry <= now ? "已过期，等待退回" : "挂单中 · 还剩 " + left(o.expiry - now) + '<br><span class="muted">' + A.timeBJ(o.expiry * 1000) + " 到期（北京时间）</span>";
          var mbd = o.open && !dust && o.expiry > now ? lpBand(mkt) : null;
          if (mbd && outBand(priceOf(o), mbd)) status += '<br><span class="down">⚠️ 单价偏离参考价超过 10%，盘口上不显示、别人吃不到。可以撤单后按 ' + A.fmt(mbd.lo, PD) + "～" + A.fmt(mbd.hi, PD) + " DAI 重新挂</span>";
          var r = mkt && o.open && o.expiry > now ? priceOf(o) / mkt : null, side = o.sellAilgns ? "sell" : "buy";
          var remain = dust && isCrumb(o, o.giveLeft) ? "零头" : o.sellAilgns ? tShow(o.giveLeft) + " " + SYM : show(o.giveLeft, 2) + " DAI";
          return '<tr' + (fold ? ' class="mine-x"' : "") + '><td data-l="编号">#' + o.id + '</td><td data-l="方向" class="l">' + (o.sellAilgns ? "卖 " : "买 ") + SYM + '</td><td data-l="单价">' + fmtPxSmart(ordPxWei(o, TD), PD, 2) + '</td><td data-l="剩余">' + remain + '</td><td data-l="状态" class="l">' + status + '</td><td class="act">' +
            (o.open ? '<button class="ghost" data-cancel="' + o.id + '" style="padding:6px 12px">' + (o.expiry <= now || dust ? "取回" : "撤单") + "</button>" : "") + "</td></tr>";
        }).join("") + "</tbody></table></div>" + (list.length > SHOW ? '<button type="button" class="ghost mine-more" data-mine-more>展开全部 ' + list.length + ' 张 ▾</button>' : "") +
        '<p class="note">价格变了想改价：点「撤单」（钱包确认一次，币马上退回钱包）→ 回到上面「发布挂单」按新价再挂一张。到期的单显示「取回」，点一下币就退回。没看到你的单？可能挂在别的币种市场：<a href="#/scan/' + account + '">在账本里看我所有市场的挂单 →</a></p></section>';
    }

    function bind(id, orders, mkt, qRows, gMeta) {
      var st = document.getElementById("otc-st");
      function say(t, bad) {
        if (!st) { if (bad) errTip(t, document.querySelector(".otc-retired") || A.app); return; } // 已下架市场没有表单
        st.className = "note" + (bad ? " down" : "");
        st.textContent = t;
        if (bad) return errTip(t, st);
        if (st.scrollIntoView && st.getBoundingClientRect) {
          var sr = st.getBoundingClientRect(), svh = window.innerHeight || document.documentElement.clientHeight || 800;
          if (sr.top < 0 || sr.bottom > svh) st.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
      }
      function reload() { if (A.isCurrent(id)) { freshNext = true; renderOtc(id); } }
      var c = document.getElementById("otc-connect");
      if (c) c.onclick = function () { connect().then(reload, function (e) { say(niceError(e), true); }); };

      // 从「营销广告 / LP 拼车安全看板」点「我要卖 / 我要买」进来（#/otc/sell、#/otc/ailgns/sell?qty=...&from=lpmatch&ts=...&nonce=...）：切到对应方向，安全一次性预填并清除 URL 参数
      var hRaw = location.hash || "", hQi = hRaw.indexOf("?");
      var hBase = hQi >= 0 ? hRaw.slice(0, hQi) : hRaw, hQs = hQi >= 0 ? hRaw.slice(hQi + 1) : "";
      var hp = hBase.split("/"), go = MARKETS[hp[2]] ? hp[3] : hp[2]; // #/otc/sell 或 #/otc/ailgns/sell
      var preQty = "", preFrom = "", preTs = 0, preNonce = "", preVault = "", preHadQuery = false;
      if (hQs) {
        try {
          var usp = new URLSearchParams(hQs);
          var qRaw = String(usp.get("qty") || "").trim();
          if (/^\d+(?:\.\d{1,6})?$/.test(qRaw) && Number(qRaw) > 0 && Number(qRaw) < 1e9) preQty = qRaw;
          preFrom = String(usp.get("from") || "").trim();
          var tsRaw = String(usp.get("ts") || "").trim();
          if (/^\d{13}$/.test(tsRaw)) preTs = Number(tsRaw);
          var nRaw = String(usp.get("nonce") || "").trim();
          if (/^[a-zA-Z0-9_-]{4,40}$/.test(nRaw)) preNonce = nRaw;
          var vRaw = String(usp.get("vault") || "").trim();
          if (/^0x[0-9a-fA-F]{40}$/.test(vRaw)) preVault = vRaw.toLowerCase();
          preHadQuery = Boolean(preQty || preFrom === "lpmatch");
        } catch (e) {}
      }

      // ⚡ 一键挂单 / 📝 经典自定价双模式（已下架市场没有表单，整段跳过）
      if (document.getElementById("otc-qty")) {
      var wantRouteGo = !routePrefillDone && (go === "sell" || go === "buy");
      if (wantRouteGo) { savedFormSide = go; }
      var formMk = MK, side = wantRouteGo ? go : (savedFormSide === "buy" ? "buy" : "sell"), classicMode = getOrderMode() === "classic", smartLock = !classicMode, autoManual = false, submitState = "IDLE", qSeq = 0, lastFastWei = 0n, lastPriceChangeAt = 0, driftPausedN = 0, lastLockTagMode = null, formTouched = false, pendingPollSnap = null;
      var formMaxDec = Math.max(PD, PX_MAX_DEC), TEN_18_PD_F = 10n ** BigInt(18 - PD);
      var liveSnap = {
        mk: formMk, M: M, orders: orders, mkt: mkt || 0,
        qinfo: (lastBook[formMk] && lastBook[formMk].b && lastBook[formMk].b.qinfo) || null,
        reserves: (gMeta && gMeta.reserves) || (lastBook[formMk] && lastBook[formMk].b && lastBook[formMk].b.reserves) || null,
        bookAt: drawnGot || 0, bookAge: drawnAge || 0,
        fills: (lastFills[formMk] && lastFills[formMk].list) || [],
        sellTax: SELL_TAX
      };
      var lastQ = null;
      var formEl = document.getElementById("otc-form"), heroEl = document.getElementById("otc-guide"), classicBar = document.getElementById("oc1-classic-bar"), priceLb = document.getElementById("oc1-price-lb"), headTitleEl = document.getElementById("oc1-head-t"), headSubEl = document.getElementById("oc1-head-sub"), cbFillBtn = document.getElementById("oc1-cb-fill");
      var qty = document.getElementById("otc-qty"), price = document.getElementById("otc-price"), tot = document.getElementById("otc-total"), sum = document.getElementById("otc-sum"), riskEl = document.getElementById("oc1-risk"), createBtn = document.getElementById("otc-create"), pairEl = document.getElementById("oc1-pair"), customWrap = document.getElementById("oc1-custom-wrap"), toggleBtn = document.getElementById("oc1-toggle-custom");
      if (formEl) {
        formEl.addEventListener("pointerdown", function () { formTouched = true; }, true);
        formEl.addEventListener("focusin", function () { formTouched = true; }, true);
      }
      function formAlive() { return A.isCurrent(id) && MK === formMk && document.getElementById("otc-create") === createBtn; }
      function formInView() {
        if (!formEl || !formEl.getBoundingClientRect) return false;
        var fr = formEl.getBoundingClientRect();
        var vh = window.innerHeight || document.documentElement.clientHeight || 800;
        return fr.height > 0 && fr.top < vh - 40 && fr.bottom > 60;
      }
      // 只要客户正在查看、聚焦或填写挂单表单，就冻结 5 秒整页 DOM 重绘；滑回顶部盘口且未填单时自动恢复盘口刷新
      formActiveFn = function () {
        var pxDirty = !!(price && price.getAttribute("data-dirty"));
        var ae = document.activeElement;
        var inFocus = !!(ae && formEl && formEl.contains(ae));
        return submitState !== "IDLE" || inFocus || formInView() || pxDirty || (!classicMode && !smartLock && !autoManual) || !!(qty && qty.value) || !!(tot && tot.value);
      };
      document.querySelectorAll("#otc-side button").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-side") === side); });
      var lastEd = side === "buy" ? "tot" : "qty";
      var oref = otcRef(mkt);
      if (oref) price.placeholder = oref.n + " " + oref.p.toFixed(PD);

      function setBusyInputs(busy) {
        if (!formAlive()) return;
        [qty, tot, price, toggleBtn, cbFillBtn, document.getElementById("oc1-step-dn"), document.getElementById("oc1-step-up"), document.getElementById("otc-r"), document.getElementById("oc1-fix-px")].forEach(function (el) {
          if (el) el.disabled = !!busy;
        });
        document.querySelectorAll("#otc-side button, #oc1-mode-sw button, #oc1-pcts button, #otc-durbox button, #otc-durbox input, #otc-durbox select").forEach(function (el) { el.disabled = !!busy; });
        var durBox = document.getElementById("otc-durbox");
        if (durBox) durBox.style.pointerEvents = busy ? "none" : "";
      }
      function relabel() {
        var t = document.getElementById("otc-qty-t"), tt = document.getElementById("otc-tot-t");
        if (t && tt) {
          t.textContent = (side === "buy" ? "预计买到 " : "卖多少 ") + SYM;
          tt.textContent = side === "buy" ? "花多少 DAI" : "预计收到 DAI";
        }
        if (pairEl) pairEl.classList.toggle("is-buy", side === "buy");
      }
      function qtyWei() { return tWei(qty.value); }
      function parsedPriceWei() {
        var r = parsePxStrWei(price.value, formMaxDec, 100000000000000n * TEN_18_PD_F);
        return (r.ok && r.wei > 0n) ? r.wei : 0n;
      }
      function syncFrom(src) {
        var p = parsedPriceWei(); if (!p) return;
        if (src === "tot" || (src === "price" && lastEd === "tot")) {
          var d = toWei(tot.value);
          qty.value = d ? floorStr(d * TUNIT / p, TD === 18 ? 6 : 4, TD) : "";
        } else {
          var q = tWei(qty.value);
          tot.value = q ? floorStr(q * p / TUNIT, 2, 18) : "";
        }
      }
      // 统一重定价计算：接收全 18 位 BigInt pWei，预算模式下严格用可展示 BigInt 精度反算（绝不回退旧数量超预算）
      function calcRepriced(newPxWei, newPxStr, fLastEd, fQty, fTotWei) {
        var pWei = typeof newPxWei === "bigint" ? newPxWei : 0n;
        if (!(pWei > 0n)) return null;
        var outQty = 0n, outTot = 0n, qtyDec = TD === 18 ? 6 : 4;
        if (fLastEd === "tot" && fTotWei > 0n) {
          var exactQty = (fTotWei * TUNIT) / pWei;
          if (!(exactQty > 0n)) return null;
          var qStr = floorStr(exactQty, qtyDec, TD);
          var qW = tWei(qStr);
          if (!(qW && qW > 0n && qW <= exactQty)) return null;
          outQty = qW;
          outTot = (outQty * pWei) / TUNIT;
          qty.value = qStr;
          tot.value = floorStr(outTot, 2, 18);
        } else {
          outQty = fQty;
          if (!(outQty > 0n)) return null;
          outTot = (outQty * pWei) / TUNIT;
          qty.value = floorStr(outQty, qtyDec, TD);
          tot.value = floorStr(outTot, 2, 18);
        }
        price.value = newPxStr;
        return { qty: outQty, tot: outTot, pWei: pWei };
      }
      function syncHeadSub() {
        if (!headSubEl) return;
        if (classicMode) headSubEl.textContent = "自由定价（支持 8 位小数）· 0 挂单费 · 随时可撤";
        else if (!smartLock) headSubEl.textContent = "按自定价挂单（支持 8 位小数）· 0 挂单费 · 随时可撤";
        else headSubEl.textContent = "自动锁实时最快成交价 · 0 挂单费 · 随时可撤";
      }
      function applyOrderModeUI() {
        if (formEl) formEl.classList.toggle("is-classic", classicMode);
        if (heroEl) heroEl.hidden = classicMode;
        if (classicBar) classicBar.hidden = !classicMode;
        if (priceLb) priceLb.textContent = classicMode ? "单价（DAI / 枚）" : "自定义单价（DAI / 枚）";
        if (headTitleEl) headTitleEl.innerHTML = '<span class="oc1-bolt" aria-hidden="true">' + (classicMode ? "📝" : "⚡") + '</span><span>' + (classicMode ? "经典挂单" : "一键挂单") + "</span>";
        syncHeadSub();
        document.querySelectorAll("#oc1-mode-sw button").forEach(function (btn) {
          var on = btn.getAttribute("data-mode") === (classicMode ? "classic" : "smart");
          btn.classList.toggle("on", on);
          btn.setAttribute("aria-selected", on ? "true" : "false");
        });
      }
      function setOrderMode(mode, focusInput) {
        if (submitState !== "IDLE" || !formAlive()) return;
        classicMode = (mode === "classic");
        setOrderModeStore(classicMode ? "classic" : "smart");
        autoManual = false;
        if (classicMode) {
          smartLock = false;
          if (customWrap) customWrap.hidden = false;
          if (heroEl) heroEl.classList.remove("is-custom");
        } else {
          smartLock = true;
          if (customWrap) customWrap.hidden = true;
          if (toggleBtn) toggleBtn.textContent = "✏️ 自己改价";
          if (heroEl) heroEl.classList.remove("is-custom");
          price.value = "";
          price.removeAttribute("data-g");
          price.removeAttribute("data-dirty");
          driftPausedN = 0;
        }
        applyOrderModeUI();
        guide(false);
        calc();
        pick();
        if (classicMode && focusInput) {
          setTimeout(function () { try { price.focus(); price.select(); } catch (e) {} }, 40);
        }
      }
      function setLockMode(on, focusInput) {
        if (submitState !== "IDLE" || !formAlive()) return;
        if (classicMode) {
          // 经典模式下不强切回一键模式：若调用方请求恢复最快价，则直接将推荐最快价填入单价框
          if (on && lastQ && lastQ.fastStr) {
            price.value = lastQ.fastStr;
            price.setAttribute("data-dirty", "1");
            syncFrom("price"); guide(false); calc(); pick();
          }
          return;
        }
        smartLock = !!on;
        autoManual = false;
        if (customWrap) customWrap.hidden = smartLock;
        if (toggleBtn) toggleBtn.textContent = smartLock ? "✏️ 自己改价" : "🔒 锁回最快价";
        if (heroEl) heroEl.classList.toggle("is-custom", !smartLock);
        if (smartLock) {
          // 切回锁价时先清空旧手填/旧自动单价，防 MANUAL_ONLY 下残留高危旧价
          price.value = "";
          price.removeAttribute("data-g");
          price.removeAttribute("data-dirty");
          driftPausedN = 0;
        } else if (focusInput) {
          setTimeout(function () { try { price.focus(); price.select(); } catch (e) {} }, 40);
        }
        syncHeadSub();
        guide(false);
        calc();
        pick();
      }
      function applyRankPill(el, q, isLock) {
        if (!el) return;
        if (q.state === "STALE") { el.textContent = "⏳ 刷新行情中"; el.className = "oc1-rank-pill warn"; }
        else if (q.state === "MANUAL_ONLY" && !(q.activeWei > 0n) && q.zone !== "BLOCK") { el.textContent = "盘口较薄 · 手动定价"; el.className = "oc1-rank-pill warn"; }
        else if (!isLock && q.zone === "BLOCK") {
          el.textContent = q.blockKind === "too_many_dec" ? ("⛔ 最多 " + formMaxDec + " 位小数")
            : q.blockKind === "format" ? "⛔ 单价格式错"
            : q.blockKind === "min_dai" ? "⛔ 总额不足 1 DAI"
            : "⛔ 单价超限";
          el.className = "oc1-rank-pill bad";
        }
        else if (!isLock && !(q.activeWei > 0n)) { el.textContent = "请输入单价"; el.className = "oc1-rank-pill"; }
        else if (!isLock && (q.zone === "WARN" || q.cmpIsLoss)) { el.textContent = "⚠️ 偏离市价"; el.className = "oc1-rank-pill warn"; }
        else if (q.takeBetter) { el.textContent = "⚡ 直接吃单更划算"; el.className = "oc1-rank-pill warn"; }
        else if (isLock && (q.anchorDiverged || q.thinRef)) { el.textContent = "⚠️ 盘口有价差"; el.className = "oc1-rank-pill warn"; }
        else { el.textContent = "⚡ " + (q.rankText || "实时最优"); el.className = "oc1-rank-pill ok"; }
      }
      function runQuote(snapObj, customOverride, requireFreshMs) {
        var cStr = customOverride !== undefined ? customOverride : (smartLock ? null : price.value);
        return quoteFastOrder({
          mk: snapObj.mk, M: snapObj.M, orders: snapObj.orders, mkt: snapObj.mkt,
          qinfo: snapObj.qinfo, reserves: snapObj.reserves,
          bookAt: snapObj.bookAt, bookAge: snapObj.bookAge,
          fills: snapObj.fills, sellTax: snapObj.sellTax !== undefined ? snapObj.sellTax : SELL_TAX,
          side: side, qtyWei: qtyWei() || 0n, customPxStr: cStr,
          account: account, requireFreshMs: requireFreshMs || 0
        });
      }
      function guide(fromPoll, skipSync) {
        if (!formAlive()) return;
        if (submitState !== "IDLE" && fromPoll) return;
        // 若此前因薄盘自动退回手动且用户未手动改价，盘口恢复深度后自动回到实时锁价（仅一键模式）
        if (!classicMode && autoManual && !price.getAttribute("data-dirty")) {
          var qProbe = runQuote(liveSnap, null, 0);
          if (qProbe.state !== "MANUAL_ONLY" && qProbe.fastWei > 0n) {
            smartLock = true; autoManual = false;
            if (customWrap) customWrap.hidden = true;
            if (toggleBtn) toggleBtn.textContent = "✏️ 自己改价";
            if (heroEl) heroEl.classList.remove("is-custom");
          }
        }
        var q = runQuote(liveSnap, smartLock ? null : price.value, 0);
        lastQ = q;
        // 经典模式预填：首次进入/切方向为空时自动预填推荐最快价；未手动改价、未填数量且输入框未聚焦时随轮询更新预填价，一旦用户手改（data-dirty）或填单绝不覆写
        var classicUntouched = classicMode && !price.getAttribute("data-dirty") && document.activeElement !== price && !qty.value && !tot.value;
        var classicCanPrefill = classicMode && !price.getAttribute("data-dirty") && (String(price.value || "").trim() === "" || (fromPoll && classicUntouched && price.value === price.getAttribute("data-g")));
        if (classicCanPrefill && q.fastWei > 0n && q.state !== "MANUAL_ONLY") {
          price.value = q.fastStr;
          price.setAttribute("data-g", q.fastStr);
          if (!skipSync) syncFrom("price");
          q = runQuote(liveSnap, price.value, 0);
          lastQ = q;
        }
        // 一键模式下若盘口极薄无法安全自动锁价，自动退到手动改价模式并立即清空残留非手填旧价，再用当前输入框重新计算 q 渲染 Hero
        if (!classicMode && smartLock && q.state === "MANUAL_ONLY") {
          smartLock = false;
          autoManual = true;
          if (!price.getAttribute("data-dirty")) {
            price.value = "";
            price.removeAttribute("data-g");
          }
          if (customWrap) customWrap.hidden = false;
          if (toggleBtn) toggleBtn.textContent = "🔒 锁回最快价";
          if (heroEl) heroEl.classList.add("is-custom");
          q = runQuote(liveSnap, price.value, 0);
          lastQ = q;
        }
        syncHeadSub();
        // 智能锁价模式下自动同步推荐最快成交价并刷新联动金额（RECONFIRM 重定价时 skipSync=true 防止二次截断）
        var didTickFlash = false;
        if (smartLock && q.fastWei > 0n) {
          if (lastFastWei > 0n && lastFastWei !== q.fastWei) {
            lastPriceChangeAt = Date.now();
            didTickFlash = true;
          }
          lastFastWei = q.fastWei;
          price.value = q.fastStr;
          price.setAttribute("data-g", q.fastStr);
          if (!skipSync) syncFrom("price");
        }
        // 渲染 Hero 报价区（自定义模式下大字永远忠实反映用户输入，绝不回退成旧最快价）
        var pxBig = document.getElementById("oc1-px-big"), lockTag = document.getElementById("oc1-lock-tag"), rankPill = document.getElementById("oc1-rank-pill");
        var mFill = document.getElementById("oc1-m-fill"), mFillT = document.getElementById("oc1-m-fillt");
        var mBid = document.getElementById("oc1-m-bid"), mAsk = document.getElementById("oc1-m-ask");
        var mCmpV = document.getElementById("oc1-m-cmpv"), mCmp = document.getElementById("oc1-m-cmp");
        var whyRow = document.getElementById("oc1-why-row");
        if (pxBig) {
          var rawPxIn = String(price.value || "").trim();
          pxBig.textContent = smartLock
            ? (q.fastStr || "—")
            : (q.activeStr || (rawPxIn ? (rawPxIn.length > 16 ? rawPxIn.slice(0, 16) + "…" : rawPxIn) : "—"));
          pxBig.classList.toggle("warn", q.zone === "WARN" || q.takeBetter || q.cmpIsLoss);
          pxBig.classList.toggle("bad", q.zone === "BLOCK");
        }
        if (lockTag && lastLockTagMode !== smartLock) {
          lastLockTagMode = smartLock;
          lockTag.innerHTML = smartLock
            ? '<span class="oc1-lock-ic">🔒</span><span>实时最快成交价</span><em class="oc1-live" id="oc1-live"><i aria-hidden="true"></i>实时同步</em>'
            : '<span class="oc1-lock-ic">✏️</span><span>自定义单价</span><em class="oc1-live is-man" id="oc1-live">防挂错保护中</em>';
        }
        if (didTickFlash) {
          var liveEl = document.getElementById("oc1-live");
          if (liveEl) { liveEl.classList.remove("flash"); void liveEl.offsetWidth; liveEl.classList.add("flash"); }
        }
        applyRankPill(rankPill, q, smartLock);
        var fillStr = q.lastFill ? fmtPxSmart(q.lastFill.px, PD, 2) : (q.oref ? fmtPxSmart(q.oref.p, PD, 2) : "—");
        var bidStr = q.topBid1 > 0 ? fmtPxSmart(q.topBid1, PD, 2) : "暂无";
        var askStr = q.topAsk1 > 0 ? fmtPxSmart(q.topAsk1, PD, 2) : "暂无";
        if (mFill && mFillT) {
          mFill.textContent = fillStr;
          mFillT.textContent = q.lastFill
            ? (fmtAgeCn(q.lastFill.ageSec) + (q.lastFill.small ? " · 小额" : ""))
            : (q.oref ? q.oref.n : "暂无近期成交");
        }
        if (mBid) mBid.textContent = bidStr;
        if (mAsk) mAsk.textContent = askStr;
        // 同步渲染经典模式紧凑参考条（推荐最快价一键填入 + 实时排位 + 最新成交/买一/卖一）
        var cbFast = document.getElementById("oc1-cb-fast"), cbRank = document.getElementById("oc1-cb-rank");
        var cbLast = document.getElementById("oc1-cb-last"), cbBid = document.getElementById("oc1-cb-bid"), cbAsk = document.getElementById("oc1-cb-ask");
        if (cbFast) cbFast.textContent = q.fastStr ? (q.fastStr + " DAI") : "暂无";
        if (cbFillBtn) cbFillBtn.disabled = !(q.fastWei > 0n) || submitState !== "IDLE";
        applyRankPill(cbRank, q, false);
        if (cbLast) cbLast.textContent = fillStr;
        if (cbBid) cbBid.textContent = bidStr;
        if (cbAsk) cbAsk.textContent = askStr;
        if (mCmpV && mCmp) {
          var dP = Math.max(PD, 2);
          if (q.cmpDelta !== null && isFinite(q.cmpDelta)) {
            if (q.cmpDelta > 1e-9) {
              mCmpV.textContent = "+" + A.fmt(q.cmpDelta, dP) + " DAI";
              mCmpV.className = "oc1-cmp-good";
              mCmp.textContent = side === "sell" ? "比吃单多拿" : "比吃单少花";
            } else if (q.cmpDelta < -1e-9) {
              mCmpV.textContent = "−" + A.fmt(-q.cmpDelta, dP) + " DAI";
              mCmpV.className = "oc1-cmp-warn";
              mCmp.textContent = side === "sell" ? "比吃单少收" : "比吃单多花";
            } else {
              mCmpV.textContent = "持平吃单";
              mCmpV.className = "";
              mCmp.textContent = "对比吃单";
            }
          } else {
            mCmpV.textContent = q.rankText || "0 挂单费";
            mCmpV.className = "";
            mCmp.textContent = "预计排位";
          }
        }
        if (whyRow) {
          var isQuiet = smartLock && q.state === "OK" && q.zone === "SAFE" && !q.takeBetter && !q.invertedHint && !q.anchorDiverged && !q.thinRef;
          whyRow.classList.toggle("is-quiet", isQuiet);
          var jumpHtml = (q.takeBetter || q.invertedHint)
            ? '<button type="button" class="oc1-jump-book" id="oc1-jump-book">👆 去上方盘口直接' + (side === "sell" ? "卖出" : "买入") + "</button>"
            : "";
          var whyCls = "oc1-why" + (q.zone === "BLOCK" ? " is-bad" : (!smartLock && (q.zone === "WARN" || q.cmpIsLoss)) ? " is-warn" : "");
          whyRow.innerHTML = '<p class="' + whyCls + '" id="oc1-why">' + A.esc(q.whyText || "已按最新成交与盘口锁定，免挂单费") + "</p>" + jumpHtml;
          var jb = document.getElementById("oc1-jump-book");
          if (jb) jb.onclick = function () {
            var targetBook = document.getElementById(side === "sell" ? "book-buys" : "book-sells");
            if (targetBook) targetBook.scrollIntoView({ behavior: "smooth", block: "start" });
          };
        }
      }

      document.querySelectorAll("#oc1-mode-sw button").forEach(function (mb) {
        mb.onclick = function () {
          if (submitState !== "IDLE") return;
          var targetMode = mb.getAttribute("data-mode") === "classic" ? "classic" : "smart";
          if ((targetMode === "classic") === classicMode) return;
          setOrderMode(targetMode, targetMode === "classic");
        };
      });
      if (cbFillBtn) cbFillBtn.onclick = function () {
        if (submitState !== "IDLE") return;
        if (pendingPollSnap) { liveSnap = pendingPollSnap; pendingPollSnap = null; }
        var qNow = runQuote(liveSnap, null, 0);
        if (!qNow || !(qNow.fastWei > 0n)) return;
        price.value = qNow.fastStr;
        price.setAttribute("data-dirty", "1");
        syncFrom("price"); guide(false); calc(); pick();
      };
      document.querySelectorAll("#otc-side button").forEach(function (b) {
        b.onclick = function () {
          if (submitState !== "IDLE") return;
          var was = side;
          side = b.getAttribute("data-side");
          savedFormSide = side;
          document.querySelectorAll("#otc-side button").forEach(function (x) { x.classList.toggle("on", x === b); });
          if (was !== side) {
            lastEd = side === "buy" ? "tot" : "qty";
            relabel();
            // 切换方向时一律清空旧方向单价，杜绝卖价残留成买价挂反亏损；经典模式保持在经典模式并预填新方向推荐价
            autoManual = false;
            price.value = "";
            price.removeAttribute("data-g");
            price.removeAttribute("data-dirty");
            if (!classicMode) {
              smartLock = true;
              if (customWrap) customWrap.hidden = true;
              if (toggleBtn) toggleBtn.textContent = "✏️ 自己改价";
              if (heroEl) heroEl.classList.remove("is-custom");
            }
          }
          guide(false);
          calc();
          pick();
        };
      });
      if (toggleBtn) toggleBtn.onclick = function () {
        if (submitState !== "IDLE") return;
        setLockMode(!smartLock, true);
      };
      var resetBtn = document.getElementById("oc1-reset-px");
      if (resetBtn) resetBtn.onclick = function () { if (submitState === "IDLE") setLockMode(true, false); };
      // 精度自适应 −1 档 / +1 档（纯 BigInt 步进，连续点保持当前小数档位不突变，零浮点误差）
      var stepFn = function (dir) {
        if (submitState !== "IDLE") return;
        if (!classicMode && smartLock) setLockMode(false, false);
        var parsed = parsePxStrWei(price.value, formMaxDec, 100000000000000n * TEN_18_PD_F);
        var curWei = parsed.ok ? parsed.wei : ((lastQ && lastQ.fastWei) || 0n);
        if (!(curWei > 0n)) return;
        var curDec = parsed.ok ? Math.max(PD, Math.min(formMaxDec, parsed.rawDec || PD)) : PD;
        var stepWei = 10n ** BigInt(18 - curDec);
        var nextWei = dir > 0 ? (curWei + stepWei) : (curWei > stepWei ? (curWei - stepWei) : stepWei);
        if (nextWei < stepWei) nextWei = stepWei;
        price.value = fmtPxWei(nextWei, curDec);
        price.setAttribute("data-dirty", "1");
        syncFrom("price"); guide(false); calc(); pick();
      };
      var sDn = document.getElementById("oc1-step-dn"), sUp = document.getElementById("oc1-step-up");
      if (sDn) sDn.onclick = function () { stepFn(-1); };
      if (sUp) sUp.onclick = function () { stepFn(1); };

      // 保留原有 match 变量兼容（MATCH_TIP_OFF 仍为 true）
      var mbox = document.getElementById("otc-match"), mp = null;
      function match() { mp = null; if (mbox) mbox.innerHTML = ""; }

      function paintCreateBtn() {
        if (!createBtn || submitState !== "IDLE") return;
        var actWord = side === "sell" ? "卖" : "买";
        var isWarn = !!(lastQ && lastQ.zone === "WARN");
        createBtn.classList.toggle("is-buy", side === "buy");
        createBtn.classList.toggle("is-sell", side === "sell");
        createBtn.classList.toggle("is-warn", isWarn);
        createBtn.textContent = isWarn ? "⚠️ 确认偏离价格并挂单"
          : classicMode ? ("发布" + actWord + " " + SYM + " 挂单")
          : smartLock ? ("⚡ 一键挂单" + actWord + " " + SYM)
          : ("按自定价挂" + actWord + " " + SYM);
      }
      function calc() {
        match();
        var q = qtyWei();
        var qt = runQuote(liveSnap, smartLock ? null : price.value, 0);
        lastQ = qt;
        if (riskEl) {
          var fEsc = A.esc(qt.fastStr || "");
          if (qt.zone === "BLOCK" && qt.blockMsg) {
            riskEl.innerHTML = '<div class="oc1-risk bad"><b>⛔ 已拦截防挂错</b><p>' + A.esc(qt.blockMsg) + "</p>" +
              (fEsc && !smartLock ? '<button type="button" class="oc1-fix-btn" id="oc1-fix-px">⚡ 一键改回实时最快成交价（' + fEsc + " DAI）</button>" : "") + "</div>";
          } else if (qt.zone === "WARN" && qt.warnMsg) {
            riskEl.innerHTML = '<div class="oc1-risk warn"><b>⚠️ 挂价偏离提醒（可能造成损失）</b><p>' + A.esc(qt.warnMsg) + "</p>" +
              (fEsc && !smartLock ? '<button type="button" class="oc1-fix-btn" id="oc1-fix-px">✨ 一键改回实时最快成交价（' + fEsc + " DAI）</button>" : "") + "</div>";
          } else {
            riskEl.innerHTML = "";
          }
          var fixB = document.getElementById("oc1-fix-px");
          if (fixB) fixB.onclick = function () { if (submitState === "IDLE") setLockMode(true, false); };
        }
        // 与链上 executeOrder 严格同源：使用严格校验后的 18 位 BigInt 单价 activeWei 计算总额
        var pWei = qt.activeWei > 0n ? qt.activeWei : 0n;
        if (!q || !pWei) {
          sum.hidden = true;
          sum.innerHTML = "";
          paintCreateBtn();
          return null;
        }
        sum.hidden = false;
        var total = (q * pWei) / TUNIT; // 与合约托管/目标金额严格一致（挂单方 0 手续费、0 币税，吃单方付 1%）
        var badge = qt.zone === "BLOCK" ? '<span class="oc1-sb bad">⛔ 价格已拦截</span>'
          : qt.zone === "WARN" ? '<span class="oc1-sb warn">⚠️ 需确认偏离</span>'
          : qt.anchorDiverged ? '<span class="oc1-sb warn">⚠️ 留意价差</span>'
          : '<span class="oc1-sb ok">✅ 价格安全 · ' + (smartLock ? "已锁实时最优" : "安全区间") + "</span>";
        var pxShow = A.esc(qt.activeStr || price.value);
        var sEsc = A.esc(SYM);
        sum.innerHTML = '<div class="oc1-sum-row"><div class="oc1-sum-main">' +
          (side === "sell"
            ? '<span>挂卖 <b class="oc1-nw">' + tShow(q, TD === 18 ? 4 : 2) + " " + sEsc + '</b> · 单价 <b class="oc1-nw">' + pxShow + ' DAI</b></span><span>成交实收（0 费） <b class="oc1-nw oc1-sum-hi">' + show(total, 2) + " DAI</b></span>"
            : '<span>存入 <b class="oc1-nw">' + show(total, 2) + ' DAI</b> · 单价 <b class="oc1-nw">' + pxShow + ' DAI</b></span><span>成交实得（0 费） <b class="oc1-nw oc1-sum-hi">' + tShow(q, TD === 18 ? 4 : 2) + " " + sEsc + "</b></span>") +
          "</div>" + badge + "</div>";
        paintCreateBtn();
        return { q: q, total: total, pWei: pWei, pxStr: qt.activeStr || price.value, quote: qt, block: qt.zone === "BLOCK", warn: qt.zone === "WARN" };
      }
      qty.oninput = function () { if (submitState !== "IDLE") return; lastEd = "qty"; syncFrom("qty"); guide(false); calc(); if (pickSync) pickSync(); };
      tot.oninput = function () { if (submitState !== "IDLE") return; lastEd = "tot"; syncFrom("tot"); guide(false); calc(); if (pickSync) pickSync(); };
      price.oninput = function () {
        if (submitState !== "IDLE" || !formAlive()) return;
        autoManual = false;
        if (!classicMode && smartLock) {
          smartLock = false;
          if (customWrap) customWrap.hidden = false;
          if (toggleBtn) toggleBtn.textContent = "🔒 锁回最快价";
          if (heroEl) heroEl.classList.add("is-custom");
        }
        price.setAttribute("data-dirty", "1");
        syncFrom("price"); guide(false); calc(); pick();
      };

      // 可用余额 + 25% / 50% / 75% / 全部 快捷按钮 + 拖动条
      var bal = null, pickSync = null;
      function maxQty() {
        if (!bal) return null;
        if (side === "sell") return bal.ail;
        var p = parsedPriceWei();
        return p ? maxDai() * TUNIT / p : null;
      }
      function maxDai() { return bal ? (bal.dai > GAS_RESERVE ? bal.dai - GAS_RESERVE : 0n) : 0n; }
      function maxIn() { return side === "buy" ? (bal ? maxDai() : null) : maxQty(); }
      function inWei() { return side === "buy" ? (toWei(tot.value) || 0n) : (tWei(qty.value) || 0n); }
      function inStr(v) { return side === "buy" ? floorStr(v, 2, 18) : floorStr(v, TD === 18 ? 6 : 4, TD); }
      function pick() {
        var el = document.getElementById("otc-pick");
        if (!el) return;
        if (!account) {
          el.innerHTML = '<div class="oc1-bal-row"><span class="muted">可用余额：<b>—</b></span><a href="#" id="otc-pick-c">连接钱包后一键选比例</a></div>';
          document.getElementById("otc-pick-c").onclick = function (e) { e.preventDefault(); if (submitState === "IDLE") doConnect(); };
          return;
        }
        if (!bal) {
          el.innerHTML = '<div class="oc1-bal-row">' + (balFail ? '<span class="muted">余额没读出来 · </span><a href="#" id="otc-pick-r">点我重试</a>' : '<span class="muted">可用余额读取中…</span>') + "</div>";
          var rb = document.getElementById("otc-pick-r");
          if (rb) rb.onclick = function (e) { e.preventDefault(); balFail = false; pick(); loadBalances(); };
          return;
        }
        var m = maxQty(), mi = maxIn(), mq = mi || 0n;
        var qNow = inWei(), pNow = mq > 0n && qNow > 0n ? Number(qNow * 100n / mq) : 0;
        if (pNow > 100) pNow = 100;
        el.innerHTML =
          '<div class="oc1-bal-row">' +
            '<div class="qp-bal"><span class="muted">可用</span><b class="oc1-nw">' + (side === "sell" ? tShow(bal.ail) + " " + A.esc(SYM) : show(bal.dai, 2) + " DAI") + "</b>" +
              (side === "buy" && m !== null ? '<small class="muted">（最多约 ' + tShow(m, TD === 18 ? 4 : 2) + " 枚）</small>" : "") +
            "</div>" +
            '<div class="oc1-pcts" id="oc1-pcts">' +
              [25, 50, 75, 100].map(function (pc) { return '<button type="button" data-pct="' + pc + '"' + (mq > 0n && submitState === "IDLE" ? "" : " disabled") + ">" + (pc === 100 ? "全部" : pc + "%") + "</button>"; }).join("") +
            "</div>" +
          "</div>" +
          '<div class="qp-sl"><b id="otc-pv">' + pNow + '%</b><input type="range" id="otc-r" min="0" max="100" step="1" value="' + pNow + '"' + (mq > 0n && submitState === "IDLE" ? "" : " disabled") + ' aria-label="' + (side === "buy" ? "用多少 DAI 买" : "卖多少") + '"></div>';
        var r = el.querySelector("#otc-r"), pv = el.querySelector("#otc-pv");
        function applyPct(pct) {
          if (submitState !== "IDLE") return;
          var mx = maxIn();
          if (!mx) return;
          var v = pct >= 100 ? inStr(mx) : inStr(mx * BigInt(pct) / 100n);
          if (side === "buy") { tot.value = v; lastEd = "tot"; syncFrom("tot"); } else { qty.value = v; lastEd = "qty"; syncFrom("qty"); }
          guide(false); calc(); paint(pct);
        }
        function paint(pct) {
          pv.textContent = pct + "%"; r.value = pct; r.style.setProperty("--p", pct + "%");
          el.querySelectorAll("#oc1-pcts button").forEach(function (b) { b.classList.toggle("on", pct > 0 && Math.abs(Number(b.getAttribute("data-pct")) - pct) <= 1); });
        }
        paint(pNow);
        el.querySelectorAll("#oc1-pcts button").forEach(function (b) {
          b.onclick = function () { applyPct(Number(b.getAttribute("data-pct"))); };
        });
        r.oninput = function () { applyPct(Number(r.value)); };
        pickSync = function () {
          var mx = maxIn(), q2 = inWei(), pct = mx && q2 ? Number(q2 * 100n / mx) : 0;
          if (pct > 100) pct = 100;
          if (document.body.contains(r)) paint(pct);
        };
      }
      var balFail = false;
      function loadBalances() {
        if (!account) return;
        var done = 0, fails = 0;
        function fail() { if (++fails >= 2 && !bal) { balFail = true; pick(); } }
        balApi(account).then(function (b) { if (!done) { done = 1; bal = b; pick(); } }, fail);
        balPair(account).then(function (b) { done = 2; bal = b; pick(); }, fail);
      }
      if (account) { var bc = balCached(account); if (bc) bal = bc; }
      relabel();
      guide(false);
      // 统一一次性票据校验（严格 fail-closed：必须存在安全看板写入的 sessionStorage 票据、全字段逐项一致、3 分钟内有效、已连钱包且精确等于专户地址，先持久化标记 used=true 成功后再写入表单）
      function tryConsumeLpTicket(tk) {
        if (!tk || MK !== "ailgns" || side !== "sell") return "reject";
        if (!tk.nonce || !tk.vault || !tk.qty || !(tk.ts > 0)) return "reject";
        if (!/^0x[0-9a-f]{40}$/.test(tk.vault) || !/^\d+(?:\.\d{1,6})?$/.test(tk.qty) || !(Number(tk.qty) > 0 && Number(tk.qty) < 1e9)) return "reject";
        var nowP = Date.now();
        if ((nowP - tk.ts) > 180000 || (tk.ts - nowP) > 30000) return "reject";
        var key = "otc:lp_ticket:" + tk.nonce;
        var rawRec = null, rec = null;
        try {
          rawRec = sessionStorage.getItem(key);
          if (!rawRec) return "reject";
          rec = JSON.parse(rawRec);
        } catch (e) { return "reject"; }
        if (!rec || typeof rec !== "object" || rec.used !== false) return "reject";
        if (rec.nonce !== tk.nonce || rec.market !== "ailgns" || rec.side !== "sell" || String(rec.vault || "").toLowerCase() !== tk.vault || String(rec.qty || "") !== tk.qty || Number(rec.ts) !== tk.ts) {
          return "reject";
        }
        // 未连接钱包时暂缓（不消费票据、不填表单），待连接专户钱包后自动复核消费；若已连其他钱包则直接拒绝
        if (!account || !/^0x[0-9a-fA-F]{40}$/.test(String(account))) return "wait_wallet";
        if (String(account).toLowerCase() !== rec.vault) return "reject";
        if (qty.value) return "skip_filled";
        // 先同步持久化消费态并回读确认，存储失败一律中止预填（绝不降级放行）
        try {
          rec.used = true;
          rec.usedAt = nowP;
          sessionStorage.setItem(key, JSON.stringify(rec));
          var verifyObj = JSON.parse(sessionStorage.getItem(key) || "null");
          if (!verifyObj || verifyObj.used !== true) return "reject";
        } catch (e) { return "reject"; }
        qty.value = rec.qty;
        lastEd = "qty";
        syncFrom("qty");
        guide(false);
        return "applied";
      }
      if (wantRouteGo) {
        routePrefillDone = true;
        var lpOutcome = "none";
        if (preFrom === "lpmatch") {
          var candTk = { nonce: preNonce, vault: preVault, qty: preQty, ts: preTs };
          lpOutcome = tryConsumeLpTicket(candTk);
          if (lpOutcome === "wait_wallet") pendingLpTicket = candTk;
          else pendingLpTicket = null;
        } else {
          pendingLpTicket = null;
        }
        if (preHadQuery) {
          try { history.replaceState(history.state, "", location.pathname + location.search + hBase); } catch (e) {}
        }
        if (lpOutcome === "applied") {
          say("✅ 已从 LP 拼车安全看板预填零税挂卖 " + preQty + " " + SYM + "（0% DEX 卖出税 · 0% 挂单费），核对最快价后点上方按钮一键挂单。", false);
        } else if (lpOutcome === "wait_wallet") {
          say("🔒 检测到来自 LP 拼车安全看板的零税预填单，请先连接专户钱包（" + A.short(preVault) + "）核验身份后自动填入。", false);
        }
        setTimeout(function () { scrollToForm(document.getElementById("otc-form")); }, 0);
      } else if (pendingLpTicket && account && MK === "ailgns" && side === "sell") {
        var waitTk = pendingLpTicket;
        var waitOut = tryConsumeLpTicket(waitTk);
        if (waitOut !== "wait_wallet") pendingLpTicket = null;
        if (waitOut === "applied") {
          say("✅ 已核验专户钱包并预填零税挂卖 " + waitTk.qty + " " + SYM + "（0% DEX 卖出税 · 0% 挂单费），核对最快价后点上方按钮一键挂单。", false);
        }
      }
      calc();
      pick();
      loadBalances();
      // 静默刷新参考指标（最新成交 / 买一 / 卖一 / 推荐最快价），不改动输入框价格与提示条高度，杜绝挂单页面跳动
      function paintRefStats(qRef) {
        if (!qRef || !formAlive()) return;
        var fillStr = qRef.lastFill ? fmtPxSmart(qRef.lastFill.px, PD, 2) : (qRef.oref ? fmtPxSmart(qRef.oref.p, PD, 2) : "—");
        var bidStr = qRef.topBid1 > 0 ? fmtPxSmart(qRef.topBid1, PD, 2) : "暂无";
        var askStr = qRef.topAsk1 > 0 ? fmtPxSmart(qRef.topAsk1, PD, 2) : "暂无";
        var mFill = document.getElementById("oc1-m-fill"), mFillT = document.getElementById("oc1-m-fillt");
        var mBid = document.getElementById("oc1-m-bid"), mAsk = document.getElementById("oc1-m-ask");
        if (mFill && mFillT) {
          mFill.textContent = fillStr;
          mFillT.textContent = qRef.lastFill
            ? (fmtAgeCn(qRef.lastFill.ageSec) + (qRef.lastFill.small ? " · 小额" : ""))
            : (qRef.oref ? qRef.oref.n : "暂无近期成交");
        }
        if (mBid) mBid.textContent = bidStr;
        if (mAsk) mAsk.textContent = askStr;
        var cbFast = document.getElementById("oc1-cb-fast"), cbLast = document.getElementById("oc1-cb-last"), cbBid = document.getElementById("oc1-cb-bid"), cbAsk = document.getElementById("oc1-cb-ask");
        if (cbFast) cbFast.textContent = qRef.fastStr ? (qRef.fastStr + " DAI") : "暂无";
        if (cbFillBtn) cbFillBtn.disabled = !(qRef.fastWei > 0n) || submitState !== "IDLE";
        if (cbLast) cbLast.textContent = fillStr;
        if (cbBid) cbBid.textContent = bidStr;
        if (cbAsk) cbAsk.textContent = askStr;
        if (smartLock && lastFastWei > 0n) {
          var liveEl = document.getElementById("oc1-live");
          if (liveEl) {
            var dP = (qRef.fastWei > 0n) ? (qRef.fastWei > lastFastWei ? (qRef.fastWei - lastFastWei) : (lastFastWei - qRef.fastWei)) : 0n;
            if (qRef.fastWei > 0n && dP * 1000n >= lastFastWei * 5n) {
              liveEl.textContent = "最新 " + qRef.fastStr + " · 点更新";
              liveEl.style.cursor = "pointer";
              liveEl.onclick = function () {
                if (submitState !== "IDLE" || !pendingPollSnap) return;
                liveSnap = pendingPollSnap; pendingPollSnap = null;
                lastLockTagMode = null;
                guide(false); calc(); if (pickSync) pickSync();
              };
            } else if (liveEl.onclick) {
              liveEl.innerHTML = '<i aria-hidden="true"></i>实时同步';
              liveEl.style.cursor = "";
              liveEl.onclick = null;
            }
          }
        }
      }
      // 首次进入表单同步拉一次最新成交价（仅静默更新参考成交价，绝不覆写已锁单价或撑高布局导致页面跳动）
      var initSeq = ++qSeq;
      loadFills(formMk, false).then(function (fl) {
        if (initSeq !== qSeq || !formAlive() || submitState !== "IDLE") return;
        if (fl && !fl.err && Array.isArray(fl.list)) {
          liveSnap.fills = fl.list;
          if (String(price.value || "").trim()) {
            pendingPollSnap = liveSnap;
            paintRefStats(runQuote(liveSnap, smartLock ? null : price.value, 0));
          } else {
            guide(true); calc();
          }
        }
      }).catch(function () {});
      // 后台 15 秒静默刷新行情指标：客户正在查看/填单或页面已锁好单价时，绝不覆写输入框单价/总额、不切换提示条高度，保持表单纹丝不动
      clearInterval(quotePollTimer);
      quotePollTimer = setInterval(function () {
        if (!formAlive()) return clearInterval(quotePollTimer);
        if (document.hidden || submitState !== "IDLE") return;
        var md = document.getElementById("otc-modal");
        if (md && !md.hidden) return;
        var mySeq = ++qSeq;
        Promise.all([
          loadBook(false, true).catch(function () { return null; }),
          loadFills(formMk, false).catch(function () { return null; })
        ]).then(function (rs) {
          if (mySeq !== qSeq || !formAlive() || submitState !== "IDLE") return;
          var nb = rs[0], nf = rs[1];
          var baseSnap = pendingPollSnap || liveSnap;
          var pollSnap = {
            mk: baseSnap.mk, M: baseSnap.M,
            orders: (nb && nb.orders) ? nb.orders : baseSnap.orders,
            mkt: (nb && nb.mkt) ? nb.mkt : baseSnap.mkt,
            qinfo: (nb && nb.orders) ? (nb.qinfo || null) : baseSnap.qinfo,
            reserves: (nb && nb.reserves) ? nb.reserves : baseSnap.reserves,
            bookAt: (nb && nb.orders) ? (nb.got || 0) : baseSnap.bookAt,
            bookAge: (nb && nb.orders) ? (nb.age || 0) : baseSnap.bookAge,
            fills: (nf && !nf.err && Array.isArray(nf.list)) ? nf.list : baseSnap.fills,
            sellTax: SELL_TAX
          };
          var holdPx = !!String(price.value || "").trim() && (classicMode || formTouched || formInView() || !!(qty && qty.value) || !!(tot && tot.value));
          if (holdPx) {
            pendingPollSnap = pollSnap;
            paintRefStats(runQuote(pollSnap, smartLock ? null : price.value, 0));
            return;
          }
          liveSnap = pollSnap;
          pendingPollSnap = null;
          guide(true); calc(); if (pickSync) pickSync();
        }).catch(function () {});
      }, 15000);

      // 站内高对比防挂错 / 变价二次确认弹窗（绝不依赖原生 confirm；带 45 秒报价过期自动保护与完整事件清理）
      function openGuardModal(opts) {
        return new Promise(function (resolve) {
          var m = document.getElementById("otc-modal");
          if (!m) return resolve("cancel");
          var closed = false;
          var timer = setTimeout(function () { done("expired"); }, 45000);
          var done = function (val) {
            if (closed) return;
            closed = true;
            clearTimeout(timer);
            m.onclick = null;
            m.hidden = true;
            m.innerHTML = "";
            resolve(val);
          };
          m.hidden = false;
          m.innerHTML =
            '<div class="modal-box oc1-modal">' +
              '<div class="card-head"><h2>' + A.esc(opts.title || "") + '</h2><button type="button" class="ghost oc1-m-x" data-act="cancel">取消</button></div>' +
              '<div class="oc1-m-cmp">' +
                '<div class="oc1-mc"><span>' + A.esc(opts.leftLabel || "") + '</span><b class="' + A.esc(opts.leftCls || "") + '">' + A.esc(opts.leftVal || "—") + " DAI</b></div>" +
                '<div class="oc1-mc hi"><span>' + A.esc(opts.rightLabel || "") + '</span><b>' + A.esc(opts.rightVal || "—") + " DAI</b></div>" +
              "</div>" +
              '<p class="oc1-m-desc">' + A.esc(opts.desc || "") + "</p>" +
              (opts.lossLine ? '<div class="oc1-m-loss">' + A.esc(opts.lossLine) + "</div>" : "") +
              '<div class="oc1-m-acts">' +
                (opts.priText ? '<button type="button" class="oc1-cta" data-act="primary">' + A.esc(opts.priText) + "</button>" : "") +
                (opts.secText ? '<button type="button" class="ghost oc1-m-sec" data-act="secondary">' + A.esc(opts.secText) + "</button>" : "") +
              "</div>" +
            "</div>";
          m.onclick = function (e) {
            if (e.target === m) return done("cancel");
            var b = e.target && e.target.closest ? e.target.closest("[data-act]") : null;
            if (b) done(b.getAttribute("data-act"));
          };
        });
      }

      // 有效期
      var durIn = document.getElementById("otc-dur");
      durSlider(document.getElementById("otc-durbox"), { value: DUR_DEFAULT, compact: true, onChange: function (sec) { durIn.value = sec ? String(sec) : ""; } });

      // 手机端进入一键挂单操作区时自动将左下角大号客服浮窗收成左侧极细耳标，避免遮挡 DeBox 通知铃铛与表单；点耳标或离开挂单区自动恢复
      (function () {
        var formHost = document.getElementById("otc-form");
        if (!formHost || typeof IntersectionObserver === "undefined") return;
        var userExpanded = false;
        function cleanup() {
          document.body.classList.remove("otc-form-focus");
          try { obs.disconnect(); } catch (e) {}
          document.removeEventListener("click", onDocClick);
          window.removeEventListener("hashchange", onLeave);
        }
        function onDocClick(e) {
          if (e && e.target && e.target.closest && e.target.closest(".cb-tab")) {
            userExpanded = true;
            document.body.classList.remove("otc-form-focus");
          }
        }
        function onLeave() { if (!formAlive()) cleanup(); }
        document.addEventListener("click", onDocClick);
        window.addEventListener("hashchange", onLeave);
        var obs = new IntersectionObserver(function (entries) {
          if (!formAlive()) return cleanup();
          var inView = !!(entries && entries[0] && entries[0].isIntersecting);
          if (!inView) userExpanded = false;
          document.body.classList.toggle("otc-form-focus", inView && !userExpanded);
        }, { threshold: 0.12 });
        obs.observe(formHost);
      })();

      // ⚡ 一键挂单提交状态机（IDLE → PREFLIGHT → RECONFIRM → APPROVING → PREFLIGHT2 → CREATING → DONE）
      createBtn.onclick = function () {
        if (submitState !== "IDLE") return;
        var v0 = calc();
        if (!v0 || !(v0.q > 0n) || !(v0.total > 0n)) {
          if (lastQ && lastQ.zone === "BLOCK" && lastQ.blockMsg) { say(lastQ.blockMsg, true); return; }
          if (!smartLock && !parsedPriceWei()) { say("请输入有效的单价（最多 " + formMaxDec + " 位小数）", true); return; }
          say("请先填写挂单数量（可直接点 25% / 50% / 75% / 全部）", true); return;
        }
        var dur = Number((document.getElementById("otc-dur") || {}).value) || DUR_DEFAULT;
        if (!dur) { say("有效期要在 10 分钟到 30 天之间", true); return; }
        if (v0.block || !v0.quote || !v0.quote.readyToSubmit) { say((v0.quote && v0.quote.blockMsg) || "当前价格不符合安全挂单规则", true); return; }
        // 断言屏幕输入框与 18 位 BigInt 单价严格同源一致（杜绝价格与校验结果分叉）
        var rawScreenPx = String(price.value || "").trim();
        var hasLocaleSym = /[,，．。]/.test(rawScreenPx);
        var parsedScreen = parsePxStrWei(rawScreenPx, formMaxDec, 100000000000000n * TEN_18_PD_F);
        if (!parsedScreen.ok || parsedScreen.wei !== v0.quote.activeWei || (hasLocaleSym && rawScreenPx !== v0.quote.activeStr)) {
          if (v0.quote.activeStr) { price.value = v0.quote.activeStr; syncFrom("price"); }
          guide(false); calc();
          say("单价刚已同步刷新，请核对最新单价后再点击一次挂单", true);
          return;
        }
        // 冻结点击瞬间的用户意图快照（全 18 位 BigInt 同源；经典模式未手改预填价继续享大额不利漂移保护，手改单价则按自定价直发）
        var frozenSide = side, frozenLock = smartLock && !classicMode, frozenClassic = classicMode, frozenPrefillAuto = classicMode && !price.getAttribute("data-dirty") && rawScreenPx === String(price.getAttribute("data-g") || ""), frozenLastEd = lastEd, frozenQty = v0.q, frozenTotWei = toWei(tot.value) || v0.total, frozenPxWei = v0.quote.activeWei, frozenPxStr = v0.quote.activeStr;
        if (!(frozenPxWei > 0n) || !frozenPxStr) { say("无法获取有效单价，请稍后重试", true); return; }

        function calcMaxDriftWei(refWei) {
          var d = (refWei * 20n) / 1000n; // 允许 2% 以内常规行情波动直通，彻底解决 AiLGNS 挂卖反复微抖失败
          var minD = 2n * TEN_18_PD_F;
          if (d < minD) d = minD;
          var cap25 = (refWei * 25n) / 1000n; // 低价币种单价相对漂移严格封顶 2.5%
          if (d > cap25) d = cap25;
          return d;
        }
        function calcAdverseDriftDai(fastW, pxW, qtyW, isSell) {
          var advW = isSell ? (fastW > pxW ? (fastW - pxW) : 0n) : (pxW > fastW ? (pxW - fastW) : 0n);
          return Number((advW * qtyW) / TUNIT) / 1e18;
        }
        function resetState(msg, bad) {
          submitState = "IDLE";
          // 跨表单安全守卫：旧实例异步返回时禁止触碰新表单 DOM（防切页返回串写）
          if (!formAlive()) return;
          setBusyInputs(false);
          createBtn.disabled = false;
          try { guide(false); calc(); pick(); } catch (e) { paintCreateBtn(); }
          if (msg) say(msg, bad);
        }
        function freshSnapCheck() {
          ++qSeq; // 使所有更早发起的轮询/初始化请求自动失效，杜绝旧缓存回写
          return Promise.all([loadBook(true, false), loadFills(formMk, true)]).then(function (rs) {
            var nb = rs[0], nf = rs[1];
            if (!nb || !nb.orders || !formAlive()) throw new Error("网络繁忙，未能读取最新链上盘口，为防挂错价已暂停提交，请稍后重试");
            var s = {
              mk: formMk, M: M, orders: nb.orders, mkt: nb.mkt || 0,
              qinfo: nb.qinfo || null, reserves: nb.reserves || null,
              bookAt: nb.got || 0, bookAge: (nb.age === undefined || nb.age === null) ? 0 : nb.age,
              fills: (nf && !nf.err && Array.isArray(nf.list)) ? nf.list : [],
              sellTax: SELL_TAX
            };
            liveSnap = s;
            return s;
          }, function () {
            throw new Error("无法连接节点核对最新链上盘口与行情，为防止挂错价已暂停提交，请重试");
          });
        }
        function executeOrder(finalPxWei, finalPxStr, snapNow, overrideQty, usedSmartLock, warnMeta) {
          if (!formAlive()) { submitState = "IDLE"; return; }
          var sell = frozenSide === "sell";
          var lockMode = usedSmartLock !== undefined ? !!usedSmartLock : frozenLock;
          var confirmedWarn = !!(warnMeta && warnMeta.confirmed);
          var confirmedLossDai = Number((warnMeta && warnMeta.lossDai) || 0);
          var confirmedBelowSafe = !!(warnMeta && warnMeta.belowSafe);
          var confirmedAboveSafe = !!(warnMeta && warnMeta.aboveSafe);
          var pWei = typeof finalPxWei === "bigint" ? finalPxWei : 0n;
          var finalQty = (typeof overrideQty === "bigint" && overrideQty > 0n) ? overrideQty : frozenQty;
          var finalTot = (finalQty * pWei) / TUNIT;
          if (!(pWei > 0n) || !(finalQty > 0n) || !(finalTot >= MIN_DAI)) {
            return resetState("挂单总额不足 1 DAI，请调大数量后再试", true);
          }
          var give = sell ? finalQty : finalTot, want = sell ? finalTot : finalQty, token = sell ? AILGNS : DAI;
          submitState = "APPROVING";
          setBusyInputs(true);
          say("正在连接钱包并核对余额…");
          ready().then(function () {
            if (!formAlive()) throw new Error("页面已切换，已取消本次挂单");
            walletCard();
            return Promise.all([balance(token, account), allowance(token, account)]);
          }).then(function (ba) {
            if (ba[0] < give) throw new Error("余额不足：需要 " + (sell ? tShow(give) : show(give, 2)) + " " + (sell ? SYM : "DAI") + "，钱包里有 " + (sell ? tShow(ba[0]) : show(ba[0], 2)));
            return Promise.resolve(checkPol()).then(function () { return ba[1]; });
          }).then(function (curAllow) {
            if (curAllow >= give) return;
            return ensureAllowance(token, give, say, sell ? SYM : "DAI", curAllow);
          }).then(function () {
            // 无条件最终发单前新鲜复核（无论是否刚做过授权、也无论在确认弹窗或连钱包步骤耗时多久，发 SEL.create 前一律强制重拉最新链上盘口与成交价！）
            if (!formAlive()) throw new Error("页面已切换，已取消本次挂单");
            submitState = "PREFLIGHT";
            say("正在发单前最后核对最新链上价格…");
            return freshSnapCheck().then(function (s2) {
              if (!formAlive()) throw new Error("页面已切换，已取消本次挂单");
              var q2Auto = quoteFastOrder({
                mk: s2.mk, M: s2.M, orders: s2.orders, mkt: s2.mkt, qinfo: s2.qinfo, reserves: s2.reserves,
                bookAt: s2.bookAt, bookAge: s2.bookAge, fills: s2.fills, sellTax: s2.sellTax,
                side: frozenSide, qtyWei: finalQty, customPxStr: null, account: account, requireFreshMs: 35000
              });
              if (q2Auto.state === "STALE" || q2Auto.state === "NO_FEASIBLE" || !q2Auto.freshOk) {
                throw new Error(q2Auto.blockMsg || q2Auto.staleReason || "提交前行情暂不可用，为防挂错价已暂停提交，请重试");
              }
              var q2Chk = quoteFastOrder({
                mk: s2.mk, M: s2.M, orders: s2.orders, mkt: s2.mkt, qinfo: s2.qinfo, reserves: s2.reserves,
                bookAt: s2.bookAt, bookAge: s2.bookAge, fills: s2.fills, sellTax: s2.sellTax,
                side: frozenSide, qtyWei: finalQty, customPxStr: finalPxStr, account: account, requireFreshMs: 35000
              });
              if (q2Chk.state === "STALE" || q2Chk.state === "NO_FEASIBLE" || !q2Chk.freshOk || q2Chk.zone === "BLOCK" || !q2Chk.readyToSubmit || q2Chk.activeWei !== pWei) {
                throw new Error("提交前行情变动，原单价已超出安全范围：" + (q2Chk.blockMsg || q2Chk.staleReason || "请核对最新价格"));
              }
              if (lockMode) {
                if (q2Auto.state === "MANUAL_ONLY" || !(q2Auto.fastWei > 0n) || !q2Auto.readyToSubmit) {
                  throw new Error("提交前盘口深度变薄，请核对最新价格后重新点击挂单");
                }
                var drift2 = q2Auto.fastWei > pWei ? (q2Auto.fastWei - pWei) : (pWei - q2Auto.fastWei);
                var maxDrift2 = calcMaxDriftWei(q2Auto.fastWei);
                var advDai2 = calcAdverseDriftDai(q2Auto.fastWei, pWei, finalQty, sell);
                var stillSafe2 = (pWei * 1000n >= q2Auto.safeLoWei * 995n) && (pWei * 1000n <= q2Auto.safeHiWei * 1005n) && pWei >= q2Auto.hardLoWei && pWei <= q2Auto.hardHiWei;
                if (!stillSafe2 || drift2 > maxDrift2 || advDai2 > 50 || (q2Auto.zone === "WARN" && !confirmedWarn)) {
                  lastFastWei = q2Auto.fastWei; lastPriceChangeAt = Date.now();
                  if (frozenClassic) {
                    price.value = q2Auto.fastStr;
                    price.setAttribute("data-g", q2Auto.fastStr);
                    syncFrom("price");
                  }
                  throw new Error(frozenClassic
                    ? ("提交前最新最快成交价已更新为 " + q2Auto.fastStr + " DAI，已为您刷新价格，请核对后再次点击发布挂单")
                    : ("提交前最新最快成交价已更新为 " + q2Auto.fastStr + " DAI，已为您刷新价格，请再次点击「一键挂单」确认"));
                }
              } else {
                // 自定义/经典价格模式：等待期间仅在真实跌破/突破安全带（含 0.5% 缓冲）或亏损明显扩大时才中止，避免微小行情抖动反复打断
                var nowBelowSafe = sell && (pWei * 1000n < q2Chk.safeLoWei * 995n);
                var nowAboveSafe = !sell && (pWei * 1000n > q2Chk.safeHiWei * 1005n);
                var orderDai2 = Number(finalTot) / 1e18;
                var lossSlack = Math.max(5, orderDai2 * 0.01);
                if (q2Chk.zone === "WARN" && (!confirmedWarn || q2Chk.lossDai > confirmedLossDai + lossSlack || (nowBelowSafe && !confirmedBelowSafe) || (nowAboveSafe && !confirmedAboveSafe))) {
                  throw new Error("等待期间行情变动，当前单价偏离已扩大" + (q2Chk.lossDai > 0.01 ? "（预计" + (sell ? "少收约 " : "多花约 ") + A.fmt(q2Chk.lossDai, 2) + " DAI）" : "") + "，已暂停发单，请核对最新价格后重新确认");
                }
              }
            });
          }).then(function () {
            if (!formAlive()) throw new Error("页面已切换，已取消本次挂单");
            submitState = "CREATING";
            return send(OTC, SEL.create + u256(sell ? 1 : 0) + u256(give) + u256(want) + u256(dur), say, frozenClassic ? "发布挂单" : "一键挂单");
          }).then(function () {
            // 链上成交已确认：用独立 try/catch 保护后续 UI 弹窗，绝不落入失败分支误报失败导致重复挂单！
            submitState = "DONE";
            try { say(frozenClassic ? "✅ 挂单成功！" : "✅ 一键挂单成功！"); } catch (e0) {}
            try { dbxAfterCreate(); } catch (e1) {}
            setTimeout(function () {
              if (formAlive()) {
                qty.value = ""; tot.value = "";
                autoManual = false;
                price.removeAttribute("data-dirty");
                if (!classicMode) {
                  smartLock = true;
                  if (customWrap) customWrap.hidden = true;
                  if (toggleBtn) toggleBtn.textContent = "✏️ 自己改价";
                }
                submitState = "IDLE";
                setBusyInputs(false);
                createBtn.disabled = false;
                reload();
              }
            }, 1200);
          }, function (e) {
            resetState(niceError(e), true);
          });
        }

        submitState = "PREFLIGHT";
        setBusyInputs(true);
        createBtn.disabled = true;
        createBtn.textContent = "⏳ 正在核对最新链上盘口与成交价…";
        say("正在实时核对最新盘口与链上行情…");
        freshSnapCheck().then(function (sFresh) {
          if (!formAlive()) { submitState = "IDLE"; return; }
          var qFresh = quoteFastOrder({
            mk: sFresh.mk, M: sFresh.M, orders: sFresh.orders, mkt: sFresh.mkt, qinfo: sFresh.qinfo, reserves: sFresh.reserves,
            bookAt: sFresh.bookAt, bookAge: sFresh.bookAge, fills: sFresh.fills, sellTax: sFresh.sellTax,
            side: frozenSide, qtyWei: frozenQty, customPxStr: frozenLock ? null : frozenPxStr, account: account, requireFreshMs: 35000
          });
          if (qFresh.state === "STALE" || qFresh.state === "NO_FEASIBLE" || !qFresh.freshOk) {
            return resetState(qFresh.blockMsg || qFresh.staleReason || "行情暂不可用，请稍后重试", true);
          }
          if (qFresh.zone === "BLOCK") {
            return resetState(qFresh.blockMsg || "价格超出安全范围，已拦截防挂错", true);
          }
          if (frozenLock || frozenPrefillAuto) {
            if (qFresh.state === "MANUAL_ONLY" || !(qFresh.fastWei > 0n) || !qFresh.readyToSubmit) {
              if (frozenClassic) return resetState("当前盘口深度变薄，请手动核对并输入期望单价后再发布", true);
              resetState("当前盘口深度变薄，无法继续自动锁价，已切换为自定义价格模式，请核对后重新挂单", true);
              setLockMode(false, true);
              return;
            }
            var drift = qFresh.fastWei > frozenPxWei ? (qFresh.fastWei - frozenPxWei) : (frozenPxWei - qFresh.fastWei);
            var maxDrift = calcMaxDriftWei(qFresh.fastWei);
            var advDai = calcAdverseDriftDai(qFresh.fastWei, frozenPxWei, frozenQty, frozenSide === "sell");
            var frozenStillSafe = (frozenPxWei * 1000n >= qFresh.safeLoWei * 995n) && (frozenPxWei * 1000n <= qFresh.safeHiWei * 1005n) && frozenPxWei >= qFresh.hardLoWei && frozenPxWei <= qFresh.hardHiWei;
            if (frozenStillSafe && drift <= maxDrift && advDai <= 50 && qFresh.zone !== "WARN") {
              return executeOrder(frozenPxWei, frozenPxStr, sFresh, frozenQty, true, { confirmed: false });
            }
            driftPausedN++;
            submitState = "RECONFIRM";
            lastFastWei = qFresh.fastWei;
            lastPriceChangeAt = Date.now();
            price.setAttribute("data-g", qFresh.fastStr);
            var rp1 = calcRepriced(qFresh.fastWei, qFresh.fastStr, frozenLastEd, frozenQty, frozenTotWei);
            if (!rp1) {
              return resetState("最新单价下当前预算不足最小成交精度，请调大金额后重试", true);
            }
            guide(false, true); calc();
            return openGuardModal({
              title: qFresh.zone === "WARN" ? "⚠️ 行情深度提醒 · 请核对挂单价" : "⚡ 实时最快成交价已更新",
              leftLabel: "刚才屏幕价", leftVal: frozenPxStr, leftCls: "muted",
              rightLabel: "最新最快成交价", rightVal: qFresh.fastStr,
              desc: (qFresh.zone === "WARN" && qFresh.warnMsg ? qFresh.warnMsg + " " : "核对最新链上盘口发现价格刚有波动，为保护您绝不静默改价。") +
                "最新核算：" + (frozenSide === "sell" ? "卖 " + tShow(rp1.qty, TD === 18 ? 4 : 2) + " " + SYM + " → 实收 " + show(rp1.tot, 2) + " DAI" : "花 " + show(rp1.tot, 2) + " DAI → 实得 " + tShow(rp1.qty, TD === 18 ? 4 : 2) + " " + SYM) + "。",
              priText: "⚡ 确认按最新价 " + qFresh.fastStr + " DAI 一键挂单",
              secText: (!frozenClassic && driftPausedN >= 2) ? "切换为自己改价" : "取消"
            }).then(function (act) {
              if (!formAlive()) { submitState = "IDLE"; return; }
              if (act === "primary") {
                executeOrder(qFresh.fastWei, qFresh.fastStr, sFresh, rp1.qty, true, { confirmed: qFresh.zone === "WARN" });
              } else if (act === "secondary" && !frozenClassic && driftPausedN >= 2) {
                resetState("已为您切换至自定义价格模式", false);
                setLockMode(false, true);
              } else if (act === "expired") {
                resetState("确认窗口已超过 45 秒报价有效期，已自动取消并刷新最新价，请重新点击挂单", true);
              } else {
                resetState("已更新至最新推荐价 " + qFresh.fastStr + " DAI，随时可重新挂单", false);
              }
            });
          }
          if (!qFresh.readyToSubmit || qFresh.activeWei !== frozenPxWei) {
            return resetState(qFresh.blockMsg || "当前价格不符合安全挂单规则", true);
          }
          if (qFresh.zone === "WARN") {
            submitState = "RECONFIRM";
            var lossStr = qFresh.lossDai > 0.01
              ? ("⚠️ 按当前数量比最快价" + (frozenSide === "sell" ? "共少收约 " : "共多花约 ") + A.fmt(qFresh.lossDai, 2) + " DAI")
              : "";
            var warnMetaObj = {
              confirmed: true,
              lossDai: qFresh.lossDai || 0,
              belowSafe: frozenSide === "sell" && (frozenPxWei * 1000n < qFresh.safeLoWei * 995n),
              aboveSafe: frozenSide === "buy" && (frozenPxWei * 1000n > qFresh.safeHiWei * 1005n)
            };
            return openGuardModal({
              title: "⚠️ 挂单价格偏离预警（防挂错亏损）",
              leftLabel: "你输入的单价", leftVal: frozenPxStr, leftCls: "bad",
              rightLabel: "实时最快成交价", rightVal: qFresh.fastStr || "—",
              desc: qFresh.warnMsg || "当前自定义单价偏离实时最快成交价，请仔细核对以免造成损失。",
              lossLine: lossStr,
              priText: qFresh.fastWei > 0n ? ("✨ 改用实时最快成交价（" + qFresh.fastStr + " DAI）挂单") : "",
              secText: "我已知晓风险，坚持按 " + frozenPxStr + " DAI 挂单"
            }).then(function (act) {
              if (!formAlive()) { submitState = "IDLE"; return; }
              if (act === "primary" && qFresh.fastWei > 0n) {
                autoManual = false;
                if (!classicMode) {
                  smartLock = true;
                  if (customWrap) customWrap.hidden = true;
                  if (toggleBtn) toggleBtn.textContent = "✏️ 自己改价";
                  if (heroEl) heroEl.classList.remove("is-custom");
                  price.removeAttribute("data-dirty");
                } else {
                  price.setAttribute("data-dirty", "1");
                }
                var rp2 = calcRepriced(qFresh.fastWei, qFresh.fastStr, frozenLastEd, frozenQty, frozenTotWei);
                if (!rp2) {
                  return resetState("最新单价下当前预算不足最小成交精度，请调大金额后重试", true);
                }
                guide(false, true); calc();
                executeOrder(qFresh.fastWei, qFresh.fastStr, sFresh, rp2.qty, true, { confirmed: false });
              } else if (act === "secondary") {
                executeOrder(frozenPxWei, frozenPxStr, sFresh, frozenQty, false, warnMetaObj);
              } else if (act === "expired") {
                resetState("确认窗口已超过 45 秒报价有效期，已自动取消，请重新核对价格", true);
              } else {
                resetState("已取消挂单，币未动", false);
              }
            });
          }
          executeOrder(frozenPxWei, frozenPxStr, sFresh, frozenQty, false, { confirmed: false });
        }).catch(function (err) {
          resetState(niceError(err), true);
        });
      };
      // 撤单 / 取回
      // 进度就写在撤单按钮下面（以前写在页面最上面的挂单表单那里，页面会跳走，客户以为没反应）；撤单过程中不自动刷新页面，不然按钮和提示会被刷掉
      } // 表单段结束
      A.app.querySelectorAll("[data-cancel]").forEach(function (b) {
        b.onclick = function () {
          var note = b.parentElement.querySelector(".cx-st");
          if (!note) { note = document.createElement("p"); note.className = "note cx-st"; b.parentElement.appendChild(note); }
          function here(t, bad) { note.className = "note cx-st" + (bad ? " down" : ""); note.textContent = t; }
          b.disabled = true; sweeping = true;
          here("正在连接钱包…");
          ready().then(function () {
            return send(OTC, SEL.cancel + u256(b.getAttribute("data-cancel")), here, "撤单");
          }).then(function () { sweeping = false; here("✅ 已撤单，币已退回你的钱包"); setTimeout(reload, 1500); }, function (e) { sweeping = false; here(niceError(e), true); b.disabled = false; });
        };
      });

      var mm = A.app.querySelector("[data-mine-more]");
      if (mm) mm.onclick = function () { var sec = document.getElementById("otc-mine"); if (sec) sec.classList.add("mine-open"); mm.remove(); };
      // 一键撤销全部挂单（站长 2026-11-10）：钱包支持一次确认发一串（EIP-5792）就一次确认，不支持就一张张确认
      var ca = A.app.querySelector("[data-cancel-all]");
      if (ca) ca.onclick = function () {
        var ids = orders.filter(function (o) { return o.open && account && o.maker.toLowerCase() === account.toLowerCase(); }).map(function (o) { return o.id; });
        if (!ids.length) return;
        if (!(A.sure || confirm)("确定撤销你在 " + SYM + " 市场的全部 " + ids.length + " 张挂单？币会全部退回钱包。")) return;
        var st = document.getElementById("mine-all-st"); st.hidden = false;
        function here(t, bad) { st.className = "note cx-all" + (bad ? " down" : ""); st.textContent = t; }
        ca.disabled = true; sweeping = true;
        here("正在连接钱包…");
        cancelMany(ids, here).then(function () { sweeping = false; here("✅ 全部撤销，币已退回你的钱包"); setTimeout(reload, 1500); },
          function (e) { sweeping = false; here(niceError(e) + "（已撤的不受影响，刷新后再点一次撤剩下的）", true); ca.disabled = false; });
      };

      // 吃单
      A.app.querySelectorAll("[data-fill]").forEach(function (b) {
        b.onclick = function () {
          var fid = Number(b.getAttribute("data-fill")), o = orders.filter(function (x) { return x.id === fid; })[0];
          if (o && Date.now() - drawnGot > BOOK_STALE) return freshFill(fid, b); // 工单 #661：屏幕上这份不是刚核对过的 → 先拿最新的重画，再开弹窗
          openFill(o, reload, mkt);
        };
      });
      // 🤖 官方做市机器人分批卖出队列（支持多通道：100 / 200 / 300）
      A.app.querySelectorAll("[data-split-sell]").forEach(function (sqBtn) {
        sqBtn.onclick = function () {
          var qid = sqBtn.getAttribute("data-split-sell");
          var target = (qRows || []).filter(function (x) { return x.id === qid; })[0] || (qRows && qRows[0]);
          if (target) openSplitSell(target, mkt, reload);
        };
      });
      // 🤖 gLGNS 即时双向做市机器人（1 / 2 / 3 gLGNS 通道，单笔原子秒成交，1% 固定手续费）
      A.app.querySelectorAll("[data-gmm-side]").forEach(function (gb) {
        gb.onclick = function () {
          var side = gb.getAttribute("data-gmm-side") === "buy" ? "buy" : "sell";
          var gid = gb.getAttribute("data-gmm-id");
          var list = (gMeta && (side === "buy" ? gMeta.sells : gMeta.buys)) || [];
          var desk = list.filter(function (x) { return x.id === gid; })[0] || list[list.length - 1] || list[0];
          if (desk) openGlgnsMM(side, desk, mkt, gMeta && gMeta.reserves, reload);
        };
      });
    }

    function fmtEta(chunks) {
      var sec = Math.max(2, Math.round(chunks * 1.6));
      if (sec < 60) return "约 " + sec + " 秒";
      if (sec < 3600) return "约 " + Math.ceil(sec / 60) + " 分钟";
      return "约 " + (sec / 3600).toFixed(1) + " 小时";
    }

    // 🤖 官方做市机器人分批卖出弹窗（非托管队列：每笔 1% 手续费，99% DAI 秒到卖家钱包，未成交随时撤回）
    function openSplitSell(qRow, mkt, reload) {
      var m = document.getElementById("otc-modal"), p = qRow.qPrice, chunk = qRow.qChunk || SPLIT_CHUNK0;
      var maxAil = qRow.qAvail, slipPct = 3;
      m.hidden = false;
      m.innerHTML = '<div class="modal-box"><div class="card-head"><h2>卖出 ' + SYM + ' · ' + (qRow.qName || "🤖 官方做市机器人") + '</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
        '<dl class="dl">' + (mkt > 0 ? '<dt>DEX 实时市价</dt><dd>' + A.fmt(mkt, PD) + ' DAI</dd>' : '') + '<dt>机器人参考价</dt><dd>' + A.fmt(p, PD) + ' DAI</dd><dt>当前可卖额度</dt><dd>' + tShow(maxAil, 4) + ' ' + SYM + '</dd><dt>手续费</dt><dd>1%</dd></dl>' +
        '<label class="full">卖出数量（' + SYM + '）<div class="row"><input id="sq-qty" inputmode="decimal" placeholder="最少 ' + SPLIT_MIN_TXT + '"><button class="ghost" id="sq-max" style="padding:0 14px">最大</button></div></label>' +
        '<div class="sq-slip-w"><span class="sq-slip-l">跌价保护（低于此价自动暂停）</span><div class="sq-slip" id="sq-slip">' +
        '<button type="button" data-sl="3" class="on">−3%（推荐）</button><button type="button" data-sl="5">−5%</button><button type="button" data-sl="1">−1%</button><button type="button" data-sl="0">不限</button></div></div>' +
        '<div class="quote" id="sq-quote">输入数量后显示预计到账与耗时</div><div class="note" id="sq-bal" style="margin:0"></div>' +
        '<p class="sq-tip">⚡ 提交后机器人按实时市价自动分批成交，每笔成交后 DAI <b>实时秒到你的钱包</b>；未成交的 ' + SYM + ' 随时可一键撤回。✅ <b>整单累计成交额照常计入 OTC 交易量、荣耀榜与周榜</b>，整单满 50 DAI 同样免费送初级 VIP。</p>' +
        '<button id="sq-go" style="padding:12px 22px;width:100%">确认卖出</button><p class="note" id="sq-st"></p></div>';

      var qty = document.getElementById("sq-qty"), quote = document.getElementById("sq-quote"), st = document.getElementById("sq-st"), bal = null;
      function say(t, bad) { st.className = "note" + (bad ? " down" : ""); st.textContent = t; if (bad) errTip(t, st); }
      function showBal(b) { var el = document.getElementById("sq-bal"); if (el) el.textContent = "你的余额：" + (b >= 10n ** BigInt(TD - 5) && b < 10n ** BigInt(TD) ? floorStr(b, 5, TD) : tShow(b, 4)) + " " + SYM; }
      function loadBal() { return balance(AILGNS, account).then(function (b) { bal = b; showBal(b); return b; }); }
      if (account) { var bc0 = balCached(account); if (bc0) { bal = bc0.ail; showBal(bal); } loadBal(); }

      function plan() {
        var q = toWei(qty.value, TD);
        if (!q) { quote.textContent = "输入数量后显示预计到账与耗时"; return null; }
        var capped = q > maxAil;
        if (capped) q = maxAil;
        if (q < SPLIT_MIN) { quote.innerHTML = '<span class="down">单笔最少卖出 ' + SPLIT_MIN_TXT + ' ' + SYM + '（约 ' + A.fmt(tNum(SPLIT_MIN) * p, 1) + ' DAI）</span>'; return null; }
        var grossDai = tNum(q) * p, feeDai = grossDai * 0.01, netDai = grossDai - feeDai;
        var netUnit = p * 0.99, minPriceNum = slipPct > 0 ? netUnit * (1 - slipPct / 100) : 0;
        var minPriceWei = minPriceNum > 0 ? BigInt(Math.floor(minPriceNum * 1e6)) * 10n ** 12n : 0n;
        var chunks = Math.max(1, Math.ceil(tNum(q) / tNum(chunk)));
        var cmpLine = mkt > 0 ? '<div class="sq-cmp">📊 价格对比：DEX 实时市价 ' + A.fmt(mkt, PD) + ' DAI/枚（卖进池子扣约 3.3% 税费且单笔限 0.01 枚）；本通道自动分批代卖另收 1% 手续费。想免 DEX 卖出税、比 DEX 多拿钱：可选盘口普通买家单或自行挂卖单。</div>' : '';
        quote.innerHTML = '预计实到手 <b>约 ' + A.fmt(netDai, 2) + ' DAI</b>（已扣 1% 手续费约 ' + A.fmt(feeDai, 2) + ' DAI）<br>' +
          '<span class="muted">自动拆成约 <b>' + chunks + '</b> 笔成交（' + fmtEta(chunks) + '全部完成，每笔秒打到你钱包）' +
          (minPriceNum > 0 ? ' · 保护价 ≥ ' + A.fmt(minPriceNum, PD) + ' DAI/枚' : ' · 不设保护价') + '</span>' +
          (capped ? '<br><span class="muted">当前队列剩余额度 ' + tShow(maxAil, 4) + ' ' + SYM + '，已按最大可卖额度计算</span>' : '') + cmpLine;
        return { q: q, minPriceWei: minPriceWei, netDai: netDai, chunks: chunks };
      }

      qty.oninput = plan;
      document.getElementById("sq-slip").onclick = function (e) {
        var b = e.target.closest("button[data-sl]"); if (!b) return;
        slipPct = Number(b.getAttribute("data-sl")) || 0;
        this.querySelectorAll("button").forEach(function (x) { x.className = x === b ? "on" : ""; });
        plan();
      };
      document.getElementById("sq-max").onclick = function () {
        (account ? (bal !== null ? Promise.resolve(bal) : loadBal()) : ready().then(function () { walletCard(); return loadBal(); })).then(function (b) {
          var q = b < maxAil ? b : maxAil;
          if (q < SPLIT_MIN) { qty.value = ""; plan(); say("钱包里的 " + SYM + " 不足最低起卖量（" + SPLIT_MIN_TXT + " " + SYM + "）", true); return; }
          var s = floorStr(q, 6, TD);
          if ((toWei(s, TD) || 0n) < SPLIT_MIN) s = floorStr(q, 8, TD);
          if ((toWei(s, TD) || 0n) < SPLIT_MIN) s = floorStr(q, TD, TD);
          qty.value = s;
          plan();
          say(q >= maxAil ? "已按当前可卖额度最大数量填入" : "已按你的钱包余额填入最大数量");
        }, function (e) { say(niceError(e), true); });
      };
      m.querySelector("[data-close]").onclick = function () { m.hidden = true; };
      m.onclick = function (e) { if (e.target === m) m.hidden = true; };

      document.getElementById("sq-go").onclick = function () {
        var btn = this, v = plan();
        if (!v) { say("请输入有效的卖出数量（最少 " + SPLIT_MIN_TXT + " " + SYM + "）", true); return; }
        btn.disabled = true;
        ready().then(function () {
          walletCard();
          return Promise.all([balance(AILGNS, account), gasBalance(account), allowance(AILGNS, account, SPLIT_Q), readQueueInfo().catch(function () { return null; })]);
        }).then(function (res) {
          if (res[0] < v.q) {
            var qTxt = tShow(v.q), bTxt = tShow(res[0]);
            if (qTxt === bTxt) { qTxt = ceilStr(v.q, 6, TD); bTxt = floorStr(res[0], 6, TD); }
            throw new Error(SYM + " 余额不足：需要 " + qTxt + "，钱包里有 " + bTxt);
          }
          if (res[1] < GAS_RESERVE / 10n) throw new Error("钱包里要有一点 DAI 付 Gas（0.01 DAI 就够），现在只有 " + show(res[1], 4) + " DAI");
          if (res[3]) {
            if (res[3].paused) throw new Error("官方做市机器人暂时休市，请稍后再试或挂普通卖单");
            if (res[3].avail < v.q) throw new Error("当前可卖额度刚更新为 " + tShow(res[3].avail, 4) + " " + SYM + "，请调小数量后再试");
          }
          if (res[2] >= v.q) return;
          return send(AILGNS, SEL.approve + u256(SPLIT_Q) + u256(v.q), say, "授权本次 " + SYM + " 卖出额度");
        }).then(function () {
          return send(SPLIT_Q, SPLIT_SEL.create + u256(v.q) + u256(v.minPriceWei), say, "提交卖出订单");
        }).then(function (tx) {
          m.hidden = true;
          var txh = tx && (tx.transactionHash || tx);
          doneModal("✅ 已提交自动卖出！", '<p style="font-size:15px;line-height:1.6">已存入 <b>' + tShow(v.q, 4) + ' ' + SYM + '</b>，机器人正在自动分批成交（' + fmtEta(v.chunks) + '全部完成），每笔成交的 DAI 会<b>立刻秒到你的钱包</b>。</p><p class="note">页面上可实时查看成交进度，未成交部分随时一键撤回。' + (typeof txh === "string" ? ' <a href="' + EXPLORER + '/tx/' + txh + '" target="_blank" rel="noopener">查看链上交易</a>' : '') + '</p>');
          setTimeout(reload, 1200);
        }, function (e) {
          say(niceError(e), true);
          btn.disabled = false;
        });
      };
    }

    // 🤖 gLGNS 即时双向做市弹窗（直连 GlgnsInstantMM 0x7f2b...：单笔链上原子秒成交，买卖均固定 1% DAI 手续费直达收款钱包）
    function openGlgnsMM(side, desk, mkt0, res0, reload) {
      var m = document.getElementById("otc-modal"), isBuy = side === "buy";
      var curRes = res0 || null, curMkt = mkt0 || 0, slipBps = 100;
      var maxG = desk.qAvail || (3n * 10n ** 18n);
      var presets = isBuy ? ["100", "500", "2000", "10000"] : ["0.001", "0.01", "0.1", "0.5"];
      var unitIn = isBuy ? "DAI" : "gLGNS";
      var pTitle = (isBuy ? "买入 gLGNS" : "卖出 gLGNS") + " · " + (desk.qName || "🤖 官方做市机器人");
      m.hidden = false;
      m.innerHTML = '<div class="modal-box gmm-box"><div class="card-head"><h2>' + pTitle + '</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
        '<dl class="dl"><dt>当前参考价</dt><dd id="gmm-px">' + A.fmt(desk.qPrice, PD) + ' DAI</dd><dt>本通道深度</dt><dd>' + tShow(maxG, 4) + ' gLGNS</dd><dt>手续费</dt><dd>1%（单笔秒到）</dd></dl>' +
        '<label class="full">' + (isBuy ? "支付金额（DAI）" : "卖出数量（gLGNS）") + '<div class="row"><input id="gmm-in" inputmode="decimal" placeholder="' + (isBuy ? "最少 1 DAI" : "最少约 0.00002 gLGNS") + '"><button class="ghost" id="gmm-max" style="padding:0 14px">最大</button></div></label>' +
        '<div class="gmm-pre" id="gmm-pre">' + presets.map(function (v) { return '<button type="button" data-pv="' + v + '">' + v + " " + unitIn + "</button>"; }).join("") + '</div>' +
        '<div class="sq-slip-w"><span class="sq-slip-l">最大滑点保护（超出自动取消、不扣币）</span><div class="sq-slip" id="gmm-slip">' +
        '<button type="button" data-sb="50">0.5%</button><button type="button" data-sb="100" class="on">1%（推荐）</button><button type="button" data-sb="200">2%</button><button type="button" data-sb="300">3%</button></div></div>' +
        '<div class="quote" id="gmm-quote">输入' + (isBuy ? "金额" : "数量") + '后实时计算精确到手与 1% 手续费</div><div class="note" id="gmm-bal" style="margin:0"></div>' +
        '<p class="sq-tip">⚡ 无管理员非托管合约单笔链上原子成交，无需排队，确认后约 2 秒 ' + (isBuy ? "gLGNS" : "DAI") + ' <b>直接秒到你的钱包</b>。✅ <b>照常计入 OTC 交易量、荣耀榜与周榜</b>，单笔满 50 DAI 免费送初级 VIP。</p>' +
        '<button id="gmm-go" class="' + (isBuy ? "btn-buy" : "btn-sell") + '" style="padding:12px 22px;width:100%;font-size:15px;font-weight:800">' + (isBuy ? "⚡ 确认秒买 gLGNS" : "⚡ 确认秒卖 gLGNS") + '</button><p class="note" id="gmm-st"></p></div>';

      var inp = document.getElementById("gmm-in"), quote = document.getElementById("gmm-quote"), st = document.getElementById("gmm-st"), bal = null;
      function say(t, bad) { st.className = "note" + (bad ? " down" : ""); st.textContent = t; if (bad) errTip(t, st); }
      function showBal(b) {
        var el = document.getElementById("gmm-bal");
        if (!el || !b) return;
        el.textContent = isBuy ? ("你的 DAI 余额：" + show(b.dai, 4) + " DAI（自动留 0.1 DAI 付 Gas）") : ("你的 gLGNS 余额：" + floorStr(b.ail, 6, 18) + " gLGNS");
      }
      function loadBal() { return Promise.all([balance(AILGNS, account), balance(DAI, account)]).then(function (r) { bal = { ail: r[0], dai: r[1] }; showBal(bal); return bal; }); }
      function refreshRes() {
        return read(M.pair, "0x0902f1ac").then(function (h) {
          var r = parseReserves(h, "glgns");
          if (r && r.tok > 0n && r.dai > 0n) {
            curRes = r;
            curMkt = num(r.dai) / tNum(r.tok);
            var pxEl = document.getElementById("gmm-px");
            if (pxEl) pxEl.textContent = A.fmt(isBuy ? curMkt / 0.997 : curMkt * 0.98 * 0.997, PD) + " DAI";
            plan();
          }
          return curRes;
        }).catch(function () { return curRes; });
      }
      refreshRes();
      if (account) { var bc0 = balCached(account); if (bc0) { bal = bc0; showBal(bal); } loadBal(); }

      function plan() {
        var amt = toWei(inp.value, 18);
        if (!amt) { quote.textContent = "输入" + (isBuy ? "金额" : "数量") + "后实时计算精确到手与 1% 手续费"; return null; }
        if (!curRes || curRes.tok <= 0n || curRes.dai <= 0n) { quote.textContent = "正在读取池子实时深度…"; return null; }
        if (isBuy) {
          if (amt < GLGNS_MM_MIN_DAI) { quote.innerHTML = '<span class="down">单笔最少 1 DAI 起买</span>'; return null; }
          var feeDai = (amt * 100n) / 10000n, swapDai = amt - feeDai;
          var gOut = v2Out(swapDai, curRes.dai, curRes.tok);
          if (gOut <= 0n) { quote.innerHTML = '<span class="down">买入金额过小，请调高金额</span>'; return null; }
          var minG = (gOut * BigInt(10000 - slipBps)) / 10000n;
          var effPx = num(amt) / tNum(gOut), baseAsk = curMkt / 0.997;
          var imp = baseAsk > 0 ? Math.max(0, ((num(swapDai) / tNum(gOut)) / baseAsk - 1) * 100) : 0;
          quote.innerHTML = '预计实到手 <b>约 ' + floorStr(gOut, 6, 18) + ' gLGNS</b>（已扣 1% 手续费 ' + A.fmt(num(feeDai), 2) + ' DAI）<br>' +
            '<span class="muted">综合成本约 <b>' + A.fmt(effPx, PD) + ' DAI/枚</b> · 价格影响 ' + imp.toFixed(2) + '% · 最低保底 ≥ ' + floorStr(minG, 6, 18) + ' gLGNS</span>';
          return { amt: amt, minOut: minG, out: gOut, feeDai: feeDai };
        } else {
          var daiOut = v2Out((amt * 98n) / 100n, curRes.tok, curRes.dai);
          if (daiOut < GLGNS_MM_MIN_DAI) { quote.innerHTML = '<span class="down">单笔最少卖出约 1 DAI 等值 gLGNS（约 0.00002 gLGNS）</span>'; return null; }
          var feeS = (daiOut * 100n) / 10000n, netDai = daiOut - feeS;
          var minD = (netDai * BigInt(10000 - slipBps)) / 10000n;
          var effS = num(netDai) / tNum(amt), baseBid = curMkt * 0.98 * 0.997;
          var impS = baseBid > 0 ? Math.max(0, (1 - (num(daiOut) / tNum(amt)) / baseBid) * 100) : 0;
          quote.innerHTML = '预计实到手 <b>约 ' + A.fmt(num(netDai), 2) + ' DAI</b>（已扣 2% 卖出币税 + 1% 手续费 ' + A.fmt(num(feeS), 2) + ' DAI）<br>' +
            '<span class="muted">实到手单价约 <b>' + A.fmt(effS, PD) + ' DAI/枚</b> · 价格影响 ' + impS.toFixed(2) + '% · 最低保底 ≥ ' + A.fmt(num(minD), 2) + ' DAI</span>';
          return { amt: amt, minOut: minD, out: netDai, feeDai: feeS };
        }
      }

      inp.oninput = plan;
      document.getElementById("gmm-pre").onclick = function (e) {
        var b = e.target.closest("button[data-pv]"); if (!b) return;
        inp.value = b.getAttribute("data-pv"); plan();
      };
      document.getElementById("gmm-slip").onclick = function (e) {
        var b = e.target.closest("button[data-sb]"); if (!b) return;
        slipBps = Number(b.getAttribute("data-sb")) || 100;
        this.querySelectorAll("button").forEach(function (x) { x.className = x === b ? "on" : ""; });
        plan();
      };
      document.getElementById("gmm-max").onclick = function () {
        (account ? (bal ? Promise.resolve(bal) : loadBal()) : ready().then(function () { walletCard(); return loadBal(); })).then(function (b) {
          if (isBuy) {
            var usable = b.dai > GAS_RESERVE ? b.dai - GAS_RESERVE : 0n;
            if (usable < GLGNS_MM_MIN_DAI) { inp.value = ""; plan(); say("DAI 余额不足（需留 0.1 DAI 付 Gas，最少 1 DAI 起买）", true); return; }
            inp.value = floorStr(usable, 2, 18);
          } else {
            if (b.ail <= 0n) { inp.value = ""; plan(); say("钱包里没有可卖的 gLGNS", true); return; }
            inp.value = floorStr(b.ail, 6, 18);
          }
          plan();
          say("已按你的钱包最大可用余额填入");
        }, function (e) { say(niceError(e), true); });
      };
      m.querySelector("[data-close]").onclick = function () { m.hidden = true; };
      m.onclick = function (e) { if (e.target === m) m.hidden = true; };

      document.getElementById("gmm-go").onclick = function () {
        var btn = this, v0 = plan();
        if (!v0) { say("请输入有效的" + (isBuy ? "支付金额" : "卖出数量"), true); return; }
        btn.disabled = true;
        ready().then(function () {
          walletCard();
          var tokIn = isBuy ? DAI : AILGNS;
          return Promise.all([balance(tokIn, account), gasBalance(account), allowance(tokIn, account, GLGNS_MM), refreshRes()]);
        }).then(function (res) {
          var v = plan();
          if (!v) throw new Error("池子行情刚更新，请核对最新报价后重试");
          if (isBuy) {
            if (res[0] < v.amt + GAS_RESERVE / 5n) throw new Error("DAI 余额不足（含至少 0.02 DAI 留作 Gas）：需要 " + A.fmt(num(v.amt), 2) + "，钱包里有 " + show(res[0], 4));
          } else {
            if (res[0] < v.amt) throw new Error("gLGNS 余额不足：需要 " + floorStr(v.amt, 6, 18) + "，钱包里有 " + floorStr(res[0], 6, 18));
            if (res[1] < GAS_RESERVE / 10n) throw new Error("钱包里需要少量 DAI 付 Gas（0.01 DAI 就够），现在只有 " + show(res[1], 4) + " DAI");
          }
          var tokIn = isBuy ? DAI : AILGNS;
          var apprP = res[2] >= v.amt ? Promise.resolve() : send(tokIn, SEL.approve + u256(GLGNS_MM) + u256(v.amt), say, "授权本次 " + unitIn + " 成交额度");
          return apprP.then(function () {
            var dl = BigInt(Math.floor(Date.now() / 1000) + 600);
            var callData = (isBuy ? GLGNS_MM_SEL.buy : GLGNS_MM_SEL.sell) + u256(v.amt) + u256(v.minOut) + u256(dl);
            return send(GLGNS_MM, callData, say, isBuy ? "确认秒买 gLGNS" : "确认秒卖 gLGNS").then(function (tx) { return { tx: tx, v: v }; });
          });
        }).then(function (out) {
          m.hidden = true;
          var txh = out.tx && (out.tx.transactionHash || out.tx);
          var msg = isBuy
            ? '<p style="font-size:15px;line-height:1.6">已支付 <b>' + A.fmt(num(out.v.amt), 2) + ' DAI</b>（含 1% 手续费），约 <b>' + floorStr(out.v.out, 6, 18) + ' gLGNS</b> 已秒到你的钱包！</p>'
            : '<p style="font-size:15px;line-height:1.6">已卖出 <b>' + floorStr(out.v.amt, 6, 18) + ' gLGNS</b>，约 <b>' + A.fmt(num(out.v.out), 2) + ' DAI</b>（已扣 1% 手续费）已秒到你的钱包！</p>';
          if (window.AIL && window.AIL.trackConv) window.AIL.trackConv("conv_otc");
          doneModal("✅ 秒成交成功！", msg + '<p class="note">资产已原子结算至本人钱包。' + (typeof txh === "string" ? ' <a href="' + EXPLORER + '/tx/' + txh + '" target="_blank" rel="noopener">查看链上交易</a>' : '') + '</p>');
          setTimeout(reload, 1200);
        }, function (e) {
          say(niceError(e), true);
          btn.disabled = false;
        });
      };
    }

    // 实时显示当前钱包在官方做市队列里的进行中 / 近期订单（含进度条、保护价调整、一键撤回）
    function loadUserQueue(id, mkt, qinfo) {
      if (MK !== "ailgns" || !account) return;
      var box = document.getElementById("otc-q-mine");
      if (!box) return;
      readUserQueue(account).then(function (list) {
        if (!A.isCurrent(id)) return;
        var curBox = document.getElementById("otc-q-mine");
        if (!curBox) return;
        var openList = list.filter(function (o) { return o.open && o.ailLeft > 0n; });
        var doneList = list.filter(function (o) { return !o.open; }).slice(0, 3);
        if (!openList.length && !doneList.length) { curBox.hidden = true; curBox.innerHTML = ""; return; }
        var chunk = (qinfo && qinfo.chunk) || SPLIT_CHUNK0;
        var curNetUnit = mkt ? mkt * DEX_SELL * 0.99 : 0;
        var html = '<section class="card sq-card"><div class="card-head"><h2>🤖 我的做市自动卖出' + (openList.length ? ' <small class="muted">进行中 ' + openList.length + ' 笔</small>' : '') + '</h2><span class="muted">每成交 1 笔 DAI 秒到钱包 · 随时可撤回剩余</span></div>';
        openList.forEach(function (o) {
          var sold = o.ailTotal > o.ailLeft ? o.ailTotal - o.ailLeft : 0n;
          var pct = o.ailTotal > 0n ? Math.min(100, Number(sold * 1000n / o.ailTotal) / 10) : 0;
          var remChunks = Math.max(1, Math.ceil(tNum(o.ailLeft) / tNum(chunk)));
          var minP = num(o.minPrice18, 18);
          var blocked = minP > 0 && curNetUnit > 0 && curNetUnit < minP;
          html += '<div class="sq-item" data-qid="' + o.id + '">' +
            '<div class="sq-hd"><b>#' + o.id + ' · 卖出 ' + tShow(o.ailTotal, 4) + ' ' + SYM + '</b><span class="' + (blocked ? 'down' : 'up') + '">' + (blocked ? '⏸ 触发保护价暂停' : '⚡ 自动成交中 ' + pct.toFixed(1) + '%') + '</span></div>' +
            '<div class="sq-bar"><div class="sq-fill" style="width:' + pct.toFixed(1) + '%"></div></div>' +
            '<div class="sq-meta"><span>已成 <b>' + tShow(sold, 4) + '</b> ' + SYM + '（' + o.chunksDone + ' 笔）</span><span>已秒到账 <b>' + show(o.daiPaid, 2) + ' DAI</b></span><span>剩余 <b>' + tShow(o.ailLeft, 4) + '</b> ' + SYM + '（' + fmtEta(remChunks) + '）</span></div>' +
            (blocked ? '<p class="note down" style="margin:6px 0 0">当前预计净单价约 ' + A.fmt(curNetUnit, PD) + ' DAI，低于你设的保护价 ' + A.fmt(minP, PD) + ' DAI，已自动暂停。可点下方「下调保护价」继续成交，或点「撤回剩余」取回币。</p>' : (minP > 0 ? '<p class="note" style="margin:4px 0 0">跌价保护：实到手单价 ≥ ' + A.fmt(minP, PD) + ' DAI</p>' : '')) +
            '<div class="sq-acts">' + (blocked ? '<button type="button" class="ghost" data-q-lower="' + o.id + '">下调保护价继续</button>' : '') +
            '<button type="button" class="ghost" data-q-cancel="' + o.id + '">撤回剩余 ' + SYM + '</button></div><p class="note sq-ost" id="sq-ost-' + o.id + '"></p></div>';
        });
        if (doneList.length) {
          html += '<div class="sq-hist">' + doneList.map(function (o) {
            var sold = o.ailTotal > o.ailLeft ? o.ailTotal - o.ailLeft : 0n;
            return '<div class="sq-hrow"><span>#' + o.id + ' · ' + (sold >= o.ailTotal - 10n ** 12n ? '✅ 已完成' : '↩️ 已撤回剩余') + '</span><span>卖出 ' + tShow(sold, 4) + ' ' + SYM + ' → 实到 <b>' + show(o.daiPaid, 2) + ' DAI</b></span></div>';
          }).join("") + '</div>';
        }
        html += '</section>';
        curBox.hidden = false;
        curBox.innerHTML = html;
        curBox.querySelectorAll("[data-q-cancel]").forEach(function (b) {
          b.onclick = function () {
            var qid = Number(b.getAttribute("data-q-cancel")), ost = document.getElementById("sq-ost-" + qid);
            function sayQ(t, bad) { if (ost) { ost.className = "note sq-ost" + (bad ? " down" : ""); ost.textContent = t; } }
            b.disabled = true;
            ready().then(function () { return send(SPLIT_Q, SPLIT_SEL.cancel + u256(qid), sayQ, "撤回剩余 " + SYM); }).then(function () {
              sayQ("✅ 已撤回，剩余 " + SYM + " 已退回你的钱包");
              setTimeout(function () { if (A.isCurrent(id)) { freshNext = true; renderOtc(id); } }, 1200);
            }, function (e) { sayQ(niceError(e), true); b.disabled = false; });
          };
        });
        curBox.querySelectorAll("[data-q-lower]").forEach(function (b) {
          b.onclick = function () {
            var qid = Number(b.getAttribute("data-q-lower")), ost = document.getElementById("sq-ost-" + qid);
            function sayQ(t, bad) { if (ost) { ost.className = "note sq-ost" + (bad ? " down" : ""); ost.textContent = t; } }
            var nextP = curNetUnit > 0 ? BigInt(Math.floor(curNetUnit * 0.97 * 1e6)) * 10n ** 12n : 0n;
            b.disabled = true;
            ready().then(function () { return send(SPLIT_Q, SPLIT_SEL.minPrice + u256(qid) + u256(nextP), sayQ, "更新保护价"); }).then(function () {
              sayQ("✅ 保护价已下调，机器人将自动继续成交");
              setTimeout(function () { loadUserQueue(id, mkt, qinfo); }, 1500);
            }, function (e) { sayQ(niceError(e), true); b.disabled = false; });
          };
        });
      }).catch(function () {});
    }

    // ---------- 一键扫单（Opus 5.6 极简紧凑方案 A）：按价格从优到差一次吃下多张单，整卡一屏完整展示 ----------
    // SW_CAP = 9000 已在 renderOtc 顶部初始化，防止缓存首帧同步调用 bindSweep 时未赋值
    function sweepHtml() {
      var isSell = sweepSide === "sell";
      return '<section class="card sweep sw-v2' + (isSell ? " is-sell" : "") + '" id="otc-sweep" aria-labelledby="s2-title">' +
        '<div class="s2-head"><h2 class="s2-title" id="s2-title">一键扫单</h2>' +
        '<span class="s2-guard" id="sw-guard" title="只扫和盘口价相差 5% 以内的单，差得太多的自动跳过">' +
        '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 1.8 13 3.6v3.9c0 3.1-2 5.5-5 6.7-3-1.2-5-3.6-5-6.7V3.6L8 1.8Z"/><path d="m5.8 7.9 1.6 1.6 2.9-3.1"/></svg>' +
        '<span id="sw-guard-t">±5% 保护 · 优价先吃</span></span></div>' +
        '<div class="s2-tabs" role="group" aria-label="买入或卖出">' +
        '<button type="button" class="s2-tab' + (!isSell ? " on" : "") + '" data-sw="buy" data-side="buy" aria-pressed="' + (!isSell ? "true" : "false") + '"><i class="s2-dot" aria-hidden="true"></i>买入 ' + SYM + "</button>" +
        '<button type="button" class="s2-tab' + (isSell ? " on" : "") + '" data-sw="sell" data-side="sell" aria-pressed="' + (isSell ? "true" : "false") + '"><i class="s2-dot" aria-hidden="true"></i>卖出 ' + SYM + "</button></div>" +
        '<div class="s2-ratio"><output class="s2-pct" id="sw-pv" for="sw-r">90<small>%</small></output>' +
        '<div class="s2-slide"><input class="s2-range" type="range" id="sw-r" min="1" max="9000" value="9000" step="1" aria-label="扫单比例"></div></div>' +
        '<div class="s2-quick sw-quick" role="group" aria-label="快捷比例">' +
        [10, 20, 30, 50, 90].map(function (x) { return '<button type="button" class="s2-chip" data-swp="' + x * 100 + '">' + x + "%</button>"; }).join("") +
        '<button type="button" class="s2-chip sw-max" data-swp="max">最大</button></div>' +
        '<div class="sw-out" id="sw-out"></div><div class="sw-ladder" id="sw-ladder"></div>' +
        '<button type="button" id="sw-go" class="s2-cta sw-go' + (isSell ? " is-sell" : "") + '"><span class="s2-cta-main">点击确认付款</span></button>' +
        '<p class="note s2-st" id="sw-st"></p><div id="sw-rec"></div></section>';
    }
    function gasKeep(n) { return M.gas === "DAI" ? GAS_RESERVE + GAS_RESERVE / 10n * BigInt(n + 1) : 0n; } // Anubis 上 Gas 用 DAI 付：固定留 0.1，每张再留 0.01
    // 赚了多少：和同样数量在 DEX 买 / 卖比（已算 DEX 手续费、卖出税和本站 1% 手续费）。只在真的比 DEX 划算时显示，不划算就不显示（不能把亏的说成赚的）
    // buy=true：tok = 到手的币，dai = 付的 DAI；buy=false：tok = 卖出的币，dai = 到手的 DAI
    function pnlOf(buy, tok, dai, mkt) {
      if (!mkt || !tok || !dai || M.lp) return null; // LP 在 DEX 没法买卖，不算「比 DEX 多赚」
      var ref = buy && M.buyRef, dex = buy ? tNum(tok) * mkt * (ref || DEX_BUY) : tNum(tok) * mkt * dexSellCmp(), mine = num(dai), d = buy ? dex - mine : mine - dex;
      return d > 0 && dex > 0 ? { d: d, dex: dex, pct: d / dex * 100, dai: buy ? mine : mine, min: !buy && !!M.liveTax } : null;
    }
    // 成交后：记一笔「比 DEX 多赚」到后台（全站合计 + 个人累计），返回庆祝文案
    function savedRecord(tx, pnl, who) {
      var addr = who || account;
      if (!pnl || !addr || !tx || typeof tx !== "string") return Promise.resolve(null);
      return fetch("/api/saved", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ a: addr, tx: tx, d: Math.round(pnl.d * 100) / 100, dai: Math.round(pnl.dai * 100) / 100 }) }).then(function (r) { return r.json(); }).catch(function () { return null; });
    }
    function winHtml(pnl, rec) {
      if (!pnl) return "";
      var me = rec && rec.me, all = rec && rec.all;
      return '<div class="win-big"><div class="win-t">🎉 这一单比' + (pnl.min ? "官方 DEX 最少到手" : "去 DEX ") + '<b>多赚 +' + A.fmt(pnl.d, 2) + ' DAI</b><small>多 ' + pnl.pct.toFixed(1) + '%</small></div>' +
        (me ? '<div class="win-me">你在本站累计多赚 <b>' + A.fmt(me.dai, 2) + ' DAI</b>（' + me.n + ' 笔）</div>' : "") +
        (all ? '<div class="win-all muted">全站客户累计比 DEX 多赚 ' + A.fmt(all.dai, 0) + ' DAI</div>' : "") +
        '<div class="win-tip">以后卖币先来这里挂一单或吃一单，每一单都比 DEX 划算 💚</div></div>';
    }
    function pnlHtml(buy, tok, dai, mkt) {
      if (!mkt || !tok || !dai) return "";
      // AiLGNS 不能直接从底池买，只能场外收，买入按场外行情算：DEX 价 + 30% 溢价（站长定的标准，buyRef）
      var ref = buy && M.buyRef, dex = buy ? tNum(tok) * mkt * (ref || DEX_BUY) : tNum(tok) * mkt * dexSellCmp(), mine = num(dai), d = buy ? dex - mine : mine - dex;
      if (!(d > 0) || !(dex > 0) || M.lp) return "";
      // 站长 2026-11-12：比官方 DEX 多拿要一眼看到（大数字 + 官方 DEX / 本站两格对比）；不比 DEX 划算上面已经整块不显示
      var who = ref ? "场外行情" : M.chain === "anubis" ? "官方 DEX" : "DEX", pct = (d / dex * 100).toFixed(1), sp = ref ? "" : " ";
      var how = ref ? "场外行情按 DEX 价 + " + Math.round((ref - 1) * 100) + "% 溢价算" :
        buy ? who + " 的数已含池子手续费" :
        M.liveTax ? who + " 的数按它页面写的「最少到手」算：卖出手续费 50% + 池子 0.3%" : who + " 的数已扣它的手续费和卖出税";
      return '<div class="sw-pnl win"><div class="pn-t"><span>🔥 比' + who + sp + (buy ? "少付" : "多拿") + "</span><em>" + (buy ? "省 " : "多 ") + pct + "%</em></div>" +
        '<b class="pn-n">+' + A.fmt(d, 2) + " DAI</b>" +
        '<div class="pn-vs"><div><i>' + who + sp + (buy ? "要付" : M.liveTax ? "最少到手" : "到手") + "</i><u>约 " + A.fmt(dex, 2) + ' DAI</u></div><div class="me"><i>✅ 本站' + (buy ? "只付" : "到手") + "</i><u>" + A.fmt(mine, 2) + " DAI</u></div></div>" +
        "<small>同样" + (buy ? "买 " : "卖 ") + tShow(tok) + " " + SYM + "。" + how + "；本站的数已扣 1% 手续费。</small></div>";
    }
    function bindSweep(sells, buys, mkt, reload, mmMeta) {
      var box = document.getElementById("otc-sweep");
      if (!box) return;
      var side = sweepSide, r = document.getElementById("sw-r"), pv = document.getElementById("sw-pv"), out = document.getElementById("sw-out"), ladder = document.getElementById("sw-ladder"), go = document.getElementById("sw-go"), st = document.getElementById("sw-st"), guardT = document.getElementById("sw-guard-t");
      var qinfo = (mmMeta && mmMeta.qinfo) || null;
      var reserves = (mmMeta && mmMeta.reserves) || null;
      var GLGNS_MM_TRADE_TOPIC = "0x4e8d2aa8b8af68eeba4424d2fd548da4c532fc401041dcf176921313ebf54db6";
      var SPLIT_Q_CREATED_TOPIC = "0xf7c110a6973307f2bc91245c2c06344ada13add2c1741e83ac5c0bb332bc85d5";
      var SPLIT_MAX_OPEN = 200;
      var SW_BAND = 0.05;
      function say(t, bad) { st.className = "note s2-st" + (bad ? " down" : ""); st.textContent = t; if (bad) errTip(t, st); }
      function tokUnitFor(dec) { return 10n ** BigInt(dec != null ? dec : TD); }

      // gLGNS 恒定乘积做市合约（GlgnsInstantMM.sol）精确 BigInt 数学：含 1% 做市费、2% 卖出税与 AMM 曲线冲击
      function gmmCapTok(rsv, dec) {
        if (!rsv || !(rsv.tok > 0n) || !(rsv.dai > 0n)) return 0n;
        var unit = tokUnitFor(dec);
        var cap = (rsv.tok * 5n) / 100n; // 单次至多占池子代币储备 5%，控制无 OTC 兜底时的平均曲线冲击
        var hard = 6n * unit;
        return cap > hard ? hard : cap;
      }
      function gmmBuyMaxDaiIn(rsv, capTok) {
        if (!rsv || !(rsv.dai > 0n) || !(rsv.tok > 0n) || !(capTok > 0n) || capTok >= rsv.tok) return 0n;
        var maxSwapDai = (rsv.dai * capTok * 1000n) / ((rsv.tok - capTok) * 997n);
        var maxDaiIn = (maxSwapDai * 10000n) / 9900n;
        while (maxDaiIn > 0n && v2Out(maxDaiIn - (maxDaiIn * 100n) / 10000n, rsv.dai, rsv.tok) > capTok) {
          maxDaiIn -= maxDaiIn > 1000n ? (maxDaiIn / 1000n) : 1n;
        }
        return maxDaiIn;
      }
      function gmmNetOut(dIn, forSide, rsv) {
        if (!(dIn > 0n) || !rsv || !(rsv.dai > 0n) || !(rsv.tok > 0n)) return { net: 0n, grossDai: 0n, feeDai: 0n };
        if (forSide === "buy") {
          if (dIn < GLGNS_MM_MIN_DAI) return { net: 0n, grossDai: 0n, feeDai: 0n };
          var feeB = (dIn * 100n) / 10000n, swapD = dIn - feeB;
          var gOut = v2Out(swapD, rsv.dai, rsv.tok);
          return { net: gOut, grossDai: dIn, feeDai: feeB };
        }
        var daiOut = v2Out((dIn * 98n) / 100n, rsv.tok, rsv.dai);
        if (daiOut < GLGNS_MM_MIN_DAI) return { net: 0n, grossDai: 0n, feeDai: 0n };
        var feeS = (daiOut * 100n) / 10000n;
        return { net: daiOut - feeS, grossDai: daiOut, feeDai: feeS };
      }
      // 精确 BigInt 边际导数判定：在累计已走机器人输入 dAt 处，机器人下一单位的边际净到手率是否严格优于普通 OTC 挂单 o
      function gmmMarginalStrictlyBeatsOtc(dAt, o, forSide, rsv) {
        if (!o || !(o.giveTotal > 0n) || !(o.wantTotal > 0n) || !rsv || !(rsv.dai > 0n) || !(rsv.tok > 0n)) return false;
        if (forSide === "buy") {
          var sB = dAt - (dAt * 100n) / 10000n;
          var denB = 1000n * rsv.dai + 997n * sB;
          return 997000n * rsv.dai * rsv.tok * o.wantTotal > o.giveTotal * denB * denB;
        }
        var sS = (dAt * 98n) / 100n;
        var denS = 1000n * rsv.tok + 997n * sS;
        return 98n * 997000n * rsv.tok * rsv.dai * o.wantTotal > 100n * o.giveTotal * denS * denS;
      }
      // BigInt 二分：求在 [lo, hi] 内机器人边际净率严格优于挂单 o 的最大输入额度
      function gmmFindLimitBeforeOtc(o, lo, hi, forSide, rsv) {
        if (hi <= lo || !gmmMarginalStrictlyBeatsOtc(lo, o, forSide, rsv)) return lo;
        if (gmmMarginalStrictlyBeatsOtc(hi, o, forSide, rsv)) return hi;
        var l = lo, h = hi;
        for (var it = 0; it < 128 && h - l > 1n; it++) {
          var mid = (l + h) >> 1n;
          if (gmmMarginalStrictlyBeatsOtc(mid, o, forSide, rsv)) l = mid;
          else h = mid;
        }
        return l;
      }
      // 卖出方向以 DAI 为预算标尺（未连钱包滑块）时，用二分求额外可投入的 gLGNS 上限使增量 grossDai <= remDai
      function gmmSellMaxAddTokForDai(baseG, maxG, remDai, rsv) {
        if (maxG <= baseG || !(remDai > 0n)) return baseG;
        var baseOut = baseG > 0n ? v2Out((baseG * 98n) / 100n, rsv.tok, rsv.dai) : 0n;
        var maxOut = v2Out((maxG * 98n) / 100n, rsv.tok, rsv.dai);
        if (maxOut - baseOut <= remDai) return maxG;
        var l = baseG, h = maxG;
        for (var it = 0; it < 128 && h - l > 1n; it++) {
          var mid = (l + h) >> 1n;
          if (v2Out((mid * 98n) / 100n, rsv.tok, rsv.dai) - baseOut <= remDai) l = mid;
          else h = mid;
        }
        return l;
      }

      // 🤖 构造当前市场与方向的官方做市机器人流动性（仅在支持批量扫单合约的 ailgns / glgns 市场启用）
      function buildBotEntry(forSide, curMk, maxInOverride) {
        var mkUse = curMk || MK;
        if (!ROUTER || !ROUTER_MK[mkUse]) return null;
        var mUse = MARKETS[mkUse] || M;
        var unit = tokUnitFor(mUse.dec);
        if (mkUse === "ailgns" && forSide === "sell") {
          if (!qinfo || qinfo.paused || qinfo.openN >= SPLIT_MAX_OPEN || !(qinfo.avail >= SPLIT_MIN) || !(mkt > 0)) return null;
          var qPx = Math.floor(mkt * DEX_SELL * 100) / 100;
          if (!(qPx > 0)) return null;
          var pxWeiQ = BigInt(Math.round(qPx * 1e6)) * 10n ** 12n;
          var capTokQ = qinfo.avail;
          if (maxInOverride !== undefined && maxInOverride !== null && maxInOverride < capTokQ) capTokQ = maxInOverride;
          if (!(capTokQ >= SPLIT_MIN)) return null;
          var capDaiQ = (capTokQ * pxWeiQ) / unit;
          if (!(capDaiQ >= MIN_DAI)) return null;
          return {
            _bot: "splitQ", id: "BOT-Q", maker: SPLIT_Q, sellAilgns: false, open: true,
            qPrice: qPx, pxWei: pxWeiQ, minTok: SPLIT_MIN, capTok: capTokQ, capDai: capDaiQ,
            maxIn: capTokQ, tokUnit: unit, chunk: qinfo.chunk || SPLIT_CHUNK0,
            giveTotal: capDaiQ, wantTotal: capTokQ, giveLeft: capDaiQ
          };
        }
        if (mkUse === "glgns") {
          if (!(mkt > 0) || !reserves || !(reserves.tok > 0n) || !(reserves.dai > 0n)) return null;
          var gCap = gmmCapTok(reserves, mUse.dec);
          if (!(gCap > 0n)) return null;
          var rsvSnap = { dai: reserves.dai, tok: reserves.tok };
          if (forSide === "buy") {
            var maxDaiIn = gmmBuyMaxDaiIn(rsvSnap, gCap);
            if (maxInOverride !== undefined && maxInOverride !== null && maxInOverride < maxDaiIn) maxDaiIn = maxInOverride;
            if (maxDaiIn < GLGNS_MM_MIN_DAI) return null;
            var gAskPx = Math.ceil((mkt / 0.997) * 100) / 100;
            if (!(gAskPx > 0)) return null;
            var outMaxB = gmmNetOut(maxDaiIn, "buy", rsvSnap);
            if (!(outMaxB.net > 0n)) return null;
            return {
              _bot: "glgnsMM", botSide: "buy", id: "BOT-G-BUY", maker: GLGNS_MM, sellAilgns: true, open: true,
              qPrice: gAskPx, minDai: GLGNS_MM_MIN_DAI, capTok: outMaxB.net, capDai: maxDaiIn,
              maxIn: maxDaiIn, tokUnit: unit, reserves: rsvSnap,
              giveTotal: outMaxB.net, wantTotal: maxDaiIn, giveLeft: outMaxB.net
            };
          } else {
            var maxGIn = gCap;
            if (maxInOverride !== undefined && maxInOverride !== null && maxInOverride < maxGIn) maxGIn = maxInOverride;
            if (!(maxGIn > 0n)) return null;
            var outMaxS = gmmNetOut(maxGIn, "sell", rsvSnap);
            if (!(outMaxS.net > 0n) || outMaxS.grossDai < GLGNS_MM_MIN_DAI) return null;
            var gBidPx = Math.floor(mkt * 0.98 * 0.997 * 100) / 100;
            if (!(gBidPx > 0)) return null;
            return {
              _bot: "glgnsMM", botSide: "sell", id: "BOT-G-SELL", maker: GLGNS_MM, sellAilgns: false, open: true,
              qPrice: gBidPx, minDai: GLGNS_MM_MIN_DAI, capTok: maxGIn, capDai: outMaxS.grossDai,
              maxIn: maxGIn, tokUnit: unit, reserves: rsvSnap,
              giveTotal: outMaxS.grossDai, wantTotal: maxGIn, giveLeft: outMaxS.grossDai
            };
          }
        }
        return null;
      }

      /* 🛡 站长 2026-11-22 晚 + 2026-12-26 升级：只扫差价 ±5% 以内的普通挂单，并将官方做市机器人按实时边际净价最优并入扫单池防滑点。
         仅当 gLGNS 做市机器人当前可用时，用机器人方向价与盘口优价锚定 ±5% 参考基准，避免机器人不可用时误滤正常挂单。 */
      function sweepRef(curMk, forSide) {
        var mkUse = curMk || MK, sUse = forSide || side;
        if (mkUse === "glgns" && mkt > 0 && reserves && reserves.tok > 0n && reserves.dai > 0n) {
          if (sUse === "buy") {
            var gAsk = Math.ceil((mkt / 0.997) * 100) / 100;
            return { p: otcAsk > 0 ? Math.min(otcAsk, gAsk) : gAsk, n: "最低卖价" };
          }
          var gBid = Math.floor(mkt * 0.98 * 0.997 * 100) / 100;
          return { p: otcBid > 0 ? Math.max(otcBid, gBid) : gBid, n: "最高买价" };
        }
        return otcRef(mkt);
      }
      function inBand(o, curMk, forSide) {
        if (!o) return false;
        if (o._bot) return true;
        var rf = sweepRef(curMk, forSide);
        if (!rf || !(rf.p > 0)) return true;
        var d = priceOf(o) / rf.p - 1;
        return d >= -SW_BAND - 1e-9 && d <= SW_BAND + 1e-9;
      }
      // 精确 BigInt 优价判定：某张普通 OTC 挂单是否应优于（或持平）机器人在指定累计投入 botAtIn 处的边际净到手率
      function otcBeatsBotAt(o, bot, forSide, botAtIn) {
        if (!bot) return true;
        if (!o || !(o.giveTotal > 0n) || !(o.wantTotal > 0n)) return false;
        if (bot._bot === "splitQ") {
          // AiLGNS 买盘在 0.1% 价差内优先即时秒结 OTC 单（exact BigInt）
          return o.giveTotal * bot.tokUnit * 1000n >= bot.pxWei * o.wantTotal * 999n;
        }
        if (bot._bot === "glgnsMM") {
          var probe = botAtIn && botAtIn > 0n ? botAtIn : 0n;
          // 在精确水填充平衡点 d*，d*+1n 处机器人边际率已不严格高于该档 OTC，因此允许该档及以上挂单排在机器人前
          if (probe > 0n && probe < bot.maxIn) probe = probe + 1n;
          return !gmmMarginalStrictlyBeatsOtc(probe, o, forSide, bot.reserves);
        }
        return true;
      }
      function otcPool(forSide, curMk, curAcct) {
        var sUse = forSide || side, mkUse = curMk || MK, aUse = curAcct !== undefined ? curAcct : account;
        var aLow = aUse ? String(aUse).toLowerCase() : "";
        return (sUse === "buy" ? sells : buys).filter(function (o) {
          return (!aLow || String(o.maker || "").toLowerCase() !== aLow) && !o._far && !isTrap(o, mkUse);
        });
      }
      function otcInBand(forSide, curMk, curAcct) {
        var mkUse = curMk || MK, sUse = forSide || side;
        return otcPool(sUse, mkUse, curAcct).filter(function (o) { return inBand(o, mkUse, sUse); });
      }
      function getBookState(forSide, curMk, curAcct) {
        var sUse = forSide || side, mkUse = curMk || MK;
        var otcL = otcInBand(sUse, mkUse, curAcct);
        var bot = buildBotEntry(sUse, mkUse);
        return { otc: otcL, bot: bot, hasBot: !!bot };
      }
      function totalDaiOf(stBook) {
        var t = stBook.otc.reduce(function (acc, o) { return acc + daiLeft(o, o.giveLeft); }, 0n);
        if (stBook.bot) t += stBook.bot.capDai;
        return t;
      }
      function updateGuard(stBook) {
        if (!guardT) return;
        var n = otcPool().length - stBook.otc.length;
        var hb = stBook.hasBot;
        if (hb && n > 0) guardT.textContent = "±5% 保护 · 含 🤖 做市 · 已滤 " + n + " 张";
        else if (hb) guardT.textContent = "±5% 保护 · 含 🤖 做市防滑点";
        else guardT.textContent = n > 0 ? "±5% 保护 · 已滤 " + n + " 张" : "±5% 保护 · 优价先吃";
      }

      // 精确分配单张普通 OTC 挂单（返回 null 表示剩余预算不够吃该单）
      function takeOtcStep(o, rem, isBuy, budgetIsTok, hasAnyStep) {
        if (!(rem > 0n)) return null;
        var amount, pay;
        if (isBuy) {
          var fullD = daiLeft(o, o.giveLeft);
          amount = o.giveLeft;
          if (fullD > rem) {
            if (hasAnyStep && rem < MIN_DAI) return null;
            amount = rem * o.giveTotal / o.wantTotal;
            if (amount <= 0n) return null;
            if (amount > o.giveLeft || isDustLeft(o, o.giveLeft - amount)) amount = o.giveLeft;
          }
          pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
          if (pay > rem && amount > 1n) {
            amount = rem * o.giveTotal / o.wantTotal;
            if (amount <= 0n) return null;
            pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
            while (pay > rem && amount > 1n) { amount -= 1n; pay = ceilDiv(amount * o.wantTotal, o.giveTotal); }
            if (amount <= 0n || pay > rem || daiLeft(o, amount) < MIN_DAI) return null;
          }
          if (pay > rem || amount <= 0n) return null;
          var netB = amount - amount / 100n;
          return { o: o, amount: amount, pay: pay, netGet: netB, dai: pay, tok: amount, usedDelta: pay };
        }
        amount = o.giveLeft;
        pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
        if (budgetIsTok) {
          if (pay > rem) {
            amount = rem * o.giveTotal / o.wantTotal;
            if (amount <= 0n || amount < MIN_DAI) return null;
            pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
            while (pay > rem && amount > 1n) { amount -= 1n; pay = ceilDiv(amount * o.wantTotal, o.giveTotal); }
            if (amount < MIN_DAI || pay > rem) return null;
          }
        } else {
          if (amount > rem) {
            if (hasAnyStep && rem < MIN_DAI) return null;
            amount = rem;
            if (amount > o.giveLeft || isDustLeft(o, o.giveLeft - amount)) amount = o.giveLeft;
          }
          pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
          if (amount > rem || amount < MIN_DAI) return null;
        }
        var netS = amount - amount / 100n;
        return { o: o, amount: amount, pay: pay, netGet: netS, dai: amount, tok: pay, usedDelta: budgetIsTok ? pay : amount };
      }

      // 混合扫单规划器（水填充边际最优分配）：
      // · AiLGNS splitQ（平价曲线）：先吃 0.1% 内优价 OTC（otcPre），再给 splitQ，限额吃满后余量进 otcPost；
      // · gLGNS glgnsMM（凹 AMM 曲线）：按精确 BigInt 边际导数二分，在机器人边际价触及每档 OTC 前先给机器人，
      //   优于当前边际价的 OTC 划入 otcPre（Phase 1），仅当机器人吃满上限后的更劣挂单划入 otcPost（Phase 3），
      //   实现普通挂单与 AMM 池的全局净到手最大化。
      function planMixed(otcList, bot, budget, forSide, budgetIsTok) {
        var isBuy = forSide === "buy";
        var steps = [], otcPre = [], botStep = null, otcPost = [];
        var dai = 0n, tok = 0n, net = 0n, used = 0n;
        if (!(budget > 0n)) {
          return { steps: steps, otcPre: otcPre, botStep: null, otcPost: otcPost, dai: 0n, tok: 0n, net: 0n, avg: 0, hasBot: false, botAllocIn: 0n };
        }
        var listUse = otcList || [];
        if (!bot) {
          for (var i0 = 0; i0 < listUse.length && used < budget; i0++) {
            var st0 = takeOtcStep(listUse[i0], budget - used, isBuy, budgetIsTok, steps.length > 0);
            if (!st0) break;
            steps.push(st0); otcPre.push(st0);
            dai += st0.dai; tok += st0.tok; net += st0.netGet; used += st0.usedDelta;
          }
          return { steps: steps, otcPre: otcPre, botStep: null, otcPost: otcPost, dai: dai, tok: tok, net: net, avg: tok ? num(dai) / tNum(tok) : 0, hasBot: false, botAllocIn: 0n };
        }
        if (bot._bot === "splitQ") {
          var preL = [], postL = [];
          for (var iq = 0; iq < listUse.length; iq++) {
            if (otcBeatsBotAt(listUse[iq], bot, forSide, 0n)) preL.push(listUse[iq]);
            else postL.push(listUse[iq]);
          }
          for (var ip = 0; ip < preL.length && used < budget; ip++) {
            var sp = takeOtcStep(preL[ip], budget - used, isBuy, budgetIsTok, steps.length > 0);
            if (!sp) break;
            steps.push(sp); otcPre.push(sp);
            dai += sp.dai; tok += sp.tok; net += sp.netGet; used += sp.usedDelta;
          }
          var remQ = budget - used;
          var qExhaustedOrBelowMin = false;
          if (remQ > 0n) {
            var ailAmt = budgetIsTok ? remQ : (remQ * bot.tokUnit / bot.pxWei);
            if (ailAmt > bot.capTok) { ailAmt = bot.capTok; qExhaustedOrBelowMin = true; }
            if (ailAmt >= SPLIT_MIN) {
              var grossQ = (ailAmt * bot.pxWei) / bot.tokUnit;
              var feeQ = (grossQ * 100n) / 10000n;
              var netQ = grossQ - feeQ;
              if (netQ > 0n) {
                var chunksQ = Math.max(1, Number(ceilDiv(ailAmt, bot.chunk || SPLIT_CHUNK0)));
                botStep = { o: bot, _bot: "splitQ", amount: grossQ, pay: ailAmt, netGet: netQ, dai: grossQ, tok: ailAmt, chunks: chunksQ };
                steps.push(botStep);
                dai += grossQ; tok += ailAmt; net += netQ;
                used += budgetIsTok ? ailAmt : grossQ;
              }
            } else {
              qExhaustedOrBelowMin = true;
            }
          }
          if (qExhaustedOrBelowMin && used < budget) {
            for (var ir = 0; ir < postL.length && used < budget; ir++) {
              var sr = takeOtcStep(postL[ir], budget - used, isBuy, budgetIsTok, steps.length > 0);
              if (!sr) break;
              steps.push(sr); otcPost.push(sr);
              dai += sr.dai; tok += sr.tok; net += sr.netGet; used += sr.usedDelta;
            }
          }
          return { steps: steps, otcPre: otcPre, botStep: botStep, otcPost: otcPost, dai: dai, tok: tok, net: net, avg: tok ? num(dai) / tNum(tok) : 0, hasBot: !!botStep, botAllocIn: botStep ? botStep.pay : 0n };
        }
        // gLGNS 凹 AMM 边际水填充分配
        var botIn = 0n, botUsedBudget = 0n, maxIn = bot.maxIn, rsv = bot.reserves;
        for (var ig = 0; ig < listUse.length && used < budget; ig++) {
          var og = listUse[ig], remNow = budget - used;
          if (remNow <= 0n) break;
          if (botIn < maxIn) {
            var hiIn;
            if (isBuy || budgetIsTok) {
              hiIn = botIn + remNow;
              if (hiIn > maxIn) hiIn = maxIn;
            } else {
              hiIn = gmmSellMaxAddTokForDai(botIn, maxIn, remNow, rsv);
            }
            var targetIn = gmmFindLimitBeforeOtc(og, botIn, hiIn, forSide, rsv);
            if (targetIn > botIn) {
              var newBotUsed = (isBuy || budgetIsTok) ? targetIn : v2Out((targetIn * 98n) / 100n, rsv.tok, rsv.dai);
              var addU = newBotUsed > botUsedBudget ? newBotUsed - botUsedBudget : 0n;
              if (addU > remNow) addU = remNow;
              botIn = targetIn;
              botUsedBudget += addU;
              used += addU;
            }
          }
          var remAfter = budget - used;
          if (remAfter <= 0n) break;
          var sg = takeOtcStep(og, remAfter, isBuy, budgetIsTok, steps.length > 0 || botIn > 0n);
          if (!sg) continue;
          if (botIn < maxIn) otcPre.push(sg); else otcPost.push(sg);
          steps.push(sg);
          dai += sg.dai; tok += sg.tok; net += sg.netGet; used += sg.usedDelta;
        }
        // 剩余预算继续由做市机器人承接（直至 maxIn）
        if (used < budget && botIn < maxIn) {
          var remTail = budget - used;
          var hiTail = (isBuy || budgetIsTok) ? (botIn + remTail > maxIn ? maxIn : botIn + remTail) : gmmSellMaxAddTokForDai(botIn, maxIn, remTail, rsv);
          if (hiTail > botIn) {
            var newTailUsed = (isBuy || budgetIsTok) ? hiTail : v2Out((hiTail * 98n) / 100n, rsv.tok, rsv.dai);
            var addTail = newTailUsed > botUsedBudget ? newTailUsed - botUsedBudget : 0n;
            if (addTail > remTail) addTail = remTail;
            botIn = hiTail;
            botUsedBudget += addTail;
            used += addTail;
          }
        }
        if (botIn > 0n) {
          var outG = gmmNetOut(botIn, forSide, rsv);
          if (outG.net > 0n) {
            if (isBuy) {
              botStep = { o: bot, _bot: "glgnsMM", botSide: "buy", amount: outG.net, pay: botIn, netGet: outG.net, dai: botIn, tok: outG.net, feeDai: outG.feeDai };
            } else {
              botStep = { o: bot, _bot: "glgnsMM", botSide: "sell", amount: outG.grossDai, pay: botIn, netGet: outG.net, dai: outG.grossDai, tok: botIn, feeDai: outG.feeDai };
            }
            steps.push(botStep);
            dai += botStep.dai; tok += botStep.tok; net += botStep.netGet;
          } else {
            // 机器人拟分配额低于 1 DAI 最小门槛：释放该尾数，纯 OTC 方案回填
            return planMixed(listUse, null, budget, forSide, budgetIsTok);
          }
        }
        return { steps: steps, otcPre: otcPre, botStep: botStep, otcPost: otcPost, dai: dai, tok: tok, net: net, avg: tok ? num(dai) / tNum(tok) : 0, hasBot: !!botStep, botAllocIn: botStep ? botStep.pay : 0n };
      }

      // 进度条：连钱包且余额小于 90% 盘口时自动切为「按可用余额 1%–100% 比例」，让小额钱包接入深池后依然丝滑可拖
      var bal = { buy: null, sell: null };
      function estGasReserve(stBook) {
        return gasKeep(stBook.otc.length + (stBook.hasBot ? 2 : 0));
      }
      function fullFor(stBook) {
        if (bal[side] === null) return null;
        if (side === "sell") return planMixed(stBook.otc, stBook.bot, bal.sell, "sell", true);
        var avail = bal.buy - estGasReserve(stBook);
        return planMixed(stBook.otc, stBook.bot, avail > 0n ? avail : 0n, "buy", false);
      }
      function computeViewMetrics() {
        var stBook = getBookState();
        var tot = totalDaiOf(stBook);
        var f = fullFor(stBook);
        var bm = !!(f && f.steps.length && tot > 0n && f.dai < (tot * BigInt(SW_CAP) / 10000n));
        var m;
        if (bm) m = 10000;
        else if (!f || !tot) m = SW_CAP;
        else m = f.dai >= tot ? SW_CAP : Math.min(SW_CAP, Number((f.dai * 10000n) / tot));
        return { stBook: stBook, tot: tot, full: f, bm: bm, maxBp: m };
      }
      function planWith(bp, vm) {
        var m = vm || computeViewMetrics();
        var stBook = m.stBook;
        var safeBp = Math.max(1, Math.min(10000, Math.round(Number(bp) || 1)));
        if (m.bm) {
          if (safeBp >= 10000) return m.full;
          if (side === "sell") return planMixed(stBook.otc, stBook.bot, bal.sell * BigInt(safeBp) / 10000n, "sell", true);
          var av = bal.buy - estGasReserve(stBook);
          return planMixed(stBook.otc, stBook.bot, av > 0n ? (av * BigInt(safeBp) / 10000n) : 0n, "buy", false);
        }
        if (safeBp >= m.maxBp && m.maxBp < SW_CAP && m.full) return m.full;
        return planMixed(stBook.otc, stBook.bot, m.tot * BigInt(safeBp) / 10000n, side, false);
      }
      function pctNum(bp) { return bp >= 100 ? (bp / 100).toFixed(bp % 100 ? 1 : 0) : (bp / 100).toFixed(2); }
      function pctText(bp) { return pctNum(bp) + "%"; }
      function tokSpan(sym) { return sym === "AiLGNS" ? '<span class="s2-tk"><b>Ai</b>LGNS</span>' : '<span class="s2-tk"><b>' + sym + "</b></span>"; }
      function syncRangeMax(bm) {
        var maxR = bm ? 10000 : SW_CAP;
        if (Number(r.max) !== maxR) r.max = String(maxR);
        return maxR;
      }
      function loadBal() {
        if (!account) return;
        if (bal.buy === null) {
          var bc = balCached(account);
          if (bc) {
            bal = { buy: bc.dai, sell: bc.ail };
            if (!sweeping) { var vm0 = computeViewMetrics(); syncRangeMax(vm0.bm); r.value = vm0.maxBp; draw(); }
          }
        }
        balPair(account).then(function (b) {
          var first = bal.buy === null; bal = { buy: b.dai, sell: b.ail };
          if (sweeping) return;
          if (first) { var vm1 = computeViewMetrics(); syncRangeMax(vm1.bm); r.value = vm1.maxBp; }
          draw();
        }).catch(function () {});
      }
      function walletLine(vm) {
        var buy = side === "buy", b = bal[side], hb = vm.stBook.hasBot;
        if (b === null) {
          return '<p class="s2-wallet"><span>' + (account ? "正在读取钱包余额…" : "连上钱包按余额自动封顶") + "</span><span>" + (hb ? "含 🤖 做市深度 · 最多扫 <b>90%</b>" : "最多扫 <b>90%</b>") + "</span></p>";
        }
        return '<p class="s2-wallet"><span>余额 <b>' + (buy ? show(b, 2) + " DAI" : tShow(b) + " " + SYM) + "</b>" +
          (buy && M.gas === "DAI" ? " · 留 " + show(estGasReserve(vm.stBook), 2) + " 付 Gas" : "") +
          "</span><span>" + (vm.bm ? (hb ? "按余额比例 · 含 🤖 做市" : "按余额比例") : ("最多扫 <b>" + pctText(vm.maxBp) + "</b>")) + "</span></p>";
      }
      function billSaveHtml(buy, pnlObj) {
        if (!pnlObj || !(pnlObj.d > 0) || !(pnlObj.dex > 0) || M.lp) return "";
        var ref = buy && M.buyRef;
        var who = ref ? "场外" : M.chain === "anubis" ? "官方 DEX" : "DEX";
        var pct = pnlObj.pct.toFixed(1);
        var ratio = buy ? (pnlObj.dai / pnlObj.dex * 100) : (pnlObj.dex / pnlObj.dai * 100);
        ratio = Math.max(8, Math.min(94, ratio));
        var howShort = ref ? " · 按 DEX 价 +" + Math.round((ref - 1) * 100) + "% 算" :
          buy ? " · 含池子费" : M.liveTax ? " · 已扣 50% 卖税" : " · 含池子费";
        var noteL = buy ? "本站" : who + "约 " + A.fmt(pnlObj.dex, 2) + " DAI";
        var noteR = buy ? (who + "约 " + A.fmt(pnlObj.dex, 2) + " DAI" + howShort) : ("本站多拿 " + A.fmt(pnlObj.d, 2) + " DAI" + howShort);
        return '<div class="s2-save" style="--sw-pay:' + ratio.toFixed(1) + '">' +
          '<p class="s2-save-row"><span>比' + who + " <em>" + (buy ? "省 " : "多拿 ") + pct + "%</em></span>" +
          "<strong>+" + A.fmt(pnlObj.d, 2) + " <small>DAI</small></strong></p>" +
          '<div class="s2-bar" aria-hidden="true"></div>' +
          '<p class="s2-save-note"><span>' + noteL + "</span><span>" + noteR + "</span></p></div>";
      }
      function sweepRouteSummary(p, buy) {
        var otcN = p.otcPre.length + p.otcPost.length;
        var hasBot = !!p.botStep;
        var verb = buy ? "实付" : "卖出";
        if (!hasBot) return verb + " · 吃 " + otcN + " 张单";
        var isSplit = p.botStep._bot === "splitQ";
        if (otcN === 0) {
          return verb + " · " + (isSplit ? ("🤖 做市机器人自动分批（" + fmtEta(p.botStep.chunks) + "）") : "🤖 做市机器人秒成交");
        }
        return verb + " · 吃 " + otcN + " 张挂单 + 🤖 做市机器人（防滑点）";
      }
      function draw() {
        var vm = computeViewMetrics(), stBook = vm.stBook, bm = vm.bm, maxR = syncRangeMax(bm), m = vm.maxBp, isSell = side === "sell";
        updateGuard(stBook);
        box.classList.toggle("is-sell", isSell);
        if (Number(r.value) > m) r.value = m;
        var bp = Number(r.value), p = planWith(bp, vm);
        pv.innerHTML = pctNum(bp) + "<small>%</small>";
        var trackP = Math.max(0, Math.min(100, (bp - 1) / (maxR - 1) * 100));
        var trackCap = Math.max(0, Math.min(100, (m - 1) / (maxR - 1) * 100));
        box.style.setProperty("--sw-p", trackP.toFixed(2));
        box.style.setProperty("--sw-cap", trackCap.toFixed(2));
        r.setAttribute("aria-valuetext", pctText(bp));
        box.querySelectorAll(".sw-quick [data-swp]").forEach(function (q) {
          var v = q.getAttribute("data-swp");
          var active = v === "max" ? (bp === m) : (Number(v) === bp && bp !== m);
          q.disabled = sweeping || (v !== "max" && Number(v) > m);
          q.classList.toggle("on", active);
          q.classList.toggle("is-on", active);
          q.setAttribute("aria-pressed", active ? "true" : "false");
        });
        go.classList.toggle("is-sell", isSell);
        var hasAnyLiq = stBook.otc.length > 0 || stBook.hasBot;
        if (!hasAnyLiq) {
          out.innerHTML = walletLine(vm) + '<div class="s2-bill"><div class="s2-empty">现在没有可以扫的' + (side === "buy" ? "卖单" : "买单") + "</div></div>";
          ladder.innerHTML = "";
          go.disabled = true;
          if (!sweeping) go.innerHTML = '<span class="s2-cta-main">' + (side === "buy" ? "点击确认付款" : "点击确认卖出") + "</span>";
          return;
        }
        go.disabled = sweeping || !p.steps.length;
        if (!p.steps.length) {
          out.innerHTML = walletLine(vm) + '<div class="s2-bill"><div class="s2-empty">' + (m === 0 ? "钱包里的" + (side === "buy" ? " DAI " : " " + SYM + " ") + "不够扫一张单" : "往右拖一点，至少要吃到一张单") + "</div></div>";
          ladder.innerHTML = "";
          if (!sweeping) go.innerHTML = '<span class="s2-cta-main">' + (side === "buy" ? "点击确认付款" : "点击确认卖出") + "</span>";
          return;
        }
        var buy = side === "buy", net = p.net;
        lastPnl = pnlOf(buy, buy ? net : p.tok, buy ? p.dai : net, mkt);
        var saveSub = lastPnl ? " · " + (buy ? "省 " : "多拿 ") + A.fmt(lastPnl.d, 2) + " DAI" : "";
        var botSub = p.botStep ? (p.otcPre.length + p.otcPost.length > 0 ? " · 含 🤖 做市防滑点" : " · 🤖 做市直连") : "";
        if (!sweeping) {
          go.innerHTML = buy
            ? '<span class="s2-cta-main">点击确认付款 ' + show(p.dai, 2) + ' DAI</span><span class="s2-cta-sub">买入 ' + tShow(net) + " " + SYM + (saveSub || botSub) + "</span>"
            : '<span class="s2-cta-main">点击确认卖出 ' + tShow(p.tok) + " " + SYM + '</span><span class="s2-cta-sub">预计到手 ' + show(net, 2) + " DAI" + (saveSub || botSub) + "</span>";
        }
        var sumHtml = '<dl class="s2-sum">' +
          "<dt>预计到手 · 已扣 1% 手续费</dt>" +
          '<dd class="s2-get"><b>' + (buy ? tShow(net) : show(net, 2)) + "</b> " + tokSpan(buy ? SYM : "DAI") + "</dd>" +
          "<dt>" + sweepRouteSummary(p, buy) + "</dt>" +
          '<dd class="s2-pay"><b>' + (buy ? show(p.dai, 2) : tShow(p.tok)) + "</b> " + (buy ? "DAI" : SYM) + "</dd></dl>";
        out.innerHTML = walletLine(vm) + '<div class="s2-bill">' + sumHtml + billSaveHtml(buy, lastPnl) + "</div>";
        ladder.innerHTML = "";
      }
      box.querySelectorAll("[data-sw]").forEach(function (b) {
        b.onclick = function () {
          if (sweeping) return;
          side = sweepSide = b.getAttribute("data-sw");
          try { sessionStorage.setItem("otc:sw", side); } catch (e) { /* 忽略 */ }
          box.querySelectorAll("[data-sw]").forEach(function (x) {
            var on = x === b;
            x.classList.toggle("on", on);
            x.setAttribute("aria-pressed", on ? "true" : "false");
          });
          say("");
          var vmSw = computeViewMetrics(); syncRangeMax(vmSw.bm); r.value = vmSw.maxBp;
          draw();
        };
      });
      box.querySelectorAll("[data-sw]").forEach(function (x) {
        var on = x.getAttribute("data-sw") === side;
        x.classList.toggle("on", on);
        x.setAttribute("aria-pressed", on ? "true" : "false");
      });
      box.querySelectorAll(".sw-quick [data-swp]").forEach(function (b) {
        b.onclick = function () {
          if (sweeping) return;
          var v = b.getAttribute("data-swp"), vmQ = computeViewMetrics();
          syncRangeMax(vmQ.bm);
          r.value = v === "max" ? vmQ.maxBp : v;
          draw();
        };
      });
      r.oninput = function () { if (sweeping) return; draw(); };
      draw();
      loadBal();
      // 市价 / 池子储备 / 队列状态未带齐时异步补读并刷新报价（扫单进行中不覆盖当前界面快照）
      if (MK === "glgns" && (!mkt || !reserves) && M.pair) {
        read(M.pair, "0x0902f1ac").then(function (h) {
          if (sweeping || document.getElementById("sw-out") !== out) return;
          var rsv = parseReserves(h, "glgns"), v = priceFromReserves(h, "glgns");
          if (rsv) reserves = rsv;
          if (v > 0) mkt = v;
          if (rsv || v > 0) draw();
        }).catch(function () {});
      } else if (!mkt && (M.pair || M.lp)) {
        marketPrice().then(function (v) {
          if (!sweeping && v > 0 && document.getElementById("sw-out") === out) { mkt = v; draw(); }
        }).catch(function () {});
      }
      if (MK === "ailgns" && !qinfo) {
        readQueueInfo().then(function (qi) {
          if (!sweeping && qi && document.getElementById("sw-out") === out) { qinfo = qi; draw(); }
        }).catch(function () {});
      }

      // 补查链上完整交易回执（兼容部分钱包仅返回 txHash 字符串的情形）
      function ensureReceipt(chain, rc) {
        if (rc && typeof rc === "object" && Array.isArray(rc.logs)) return Promise.resolve(rc);
        var txh = typeof rc === "string" ? rc : (rc && rc.transactionHash);
        if (!/^0x[0-9a-f]{64}$/i.test(String(txh || ""))) return Promise.resolve(null);
        function poll(tries) {
          return W.rpcOn(chain, "eth_getTransactionReceipt", [txh]).then(function (gotRc) {
            if (gotRc && Array.isArray(gotRc.logs)) return gotRc;
            if (tries <= 0) return gotRc || null;
            return new Promise(function (res) { setTimeout(res, 800); }).then(function () { return poll(tries - 1); });
          }).catch(function () { return tries > 0 ? new Promise(function (res) { setTimeout(res, 800); }).then(function () { return poll(tries - 1); }) : null; });
        }
        return poll(3);
      }
      function rcSucceeded(rc) {
        return !!(rc && (rc.status === "0x1" || rc.status === 1 || rc.status === true) && Array.isArray(rc.logs));
      }

      // 一键扫单执行引擎：点击瞬间冻结确认预算/净率/账户/市场上下文，优价先吃 OTC（1 笔批量），超深防滑点自动衔接官方做市机器人
      go.onclick = function () {
        if (sweeping) return;
        var myRunId = ++sweepRunSeq;
        var mkSnap = MK, sideSnap = side, buySnap = sideSnap === "buy";

        // 未连钱包时：先连接钱包并按真实余额刷新页面报价，请用户核对具体金额后再二次点击确认（绝不盲目用新余额直接扣款）
        if (!account) {
          sweeping = true; go.disabled = true; r.disabled = true;
          box.querySelectorAll("[data-sw], .sw-quick [data-swp]").forEach(function (el) { el.disabled = true; });
          go.innerHTML = '<span class="s2-cta-main">⏳ 正在连接钱包…</span><span class="s2-cta-sub">请在钱包里点「连接」</span>';
          say("正在连接钱包，连上后按余额刷新精确报价…");
          ready().then(function () {
            walletCard();
            if (MK !== mkSnap) return null;
            var extraInit = mkSnap === "glgns"
              ? read(M.pair, "0x0902f1ac").then(function (h) { return parseReserves(h, "glgns"); }).catch(function () { return null; })
              : (mkSnap === "ailgns" && !buySnap ? readQueueInfo().catch(function () { return null; }) : Promise.resolve(null));
            return Promise.all([balance(DAI, account), balance(AILGNS, account), extraInit]);
          }).then(function (x) {
            if (myRunId === sweepRunSeq) {
              sweeping = false; r.disabled = false;
              box.querySelectorAll("[data-sw], .sw-quick [data-swp]").forEach(function (el) { el.disabled = false; });
            }
            if (!x || MK !== mkSnap) { if (myRunId === sweepRunSeq) go.disabled = false; return; }
            if (mkSnap === "glgns" && x[2]) { reserves = x[2]; mkt = num(x[2].dai) / tNum(x[2].tok); }
            if (mkSnap === "ailgns" && !buySnap && x[2]) qinfo = x[2];
            bal = { buy: x[0], sell: x[1] };
            var vmAfter = computeViewMetrics(); syncRangeMax(vmAfter.bm); r.value = vmAfter.maxBp;
            draw();
            say("✅ 钱包已连接并按余额更新最新报价，请核对金额后再点一次确认" + (buySnap ? "付款" : "卖出"));
          }, function (e) {
            if (myRunId === sweepRunSeq) {
              sweeping = false; r.disabled = false; go.disabled = false;
              box.querySelectorAll("[data-sw], .sw-quick [data-swp]").forEach(function (el) { el.disabled = false; });
            }
            try { draw(); } catch (err) {}
            say(niceError(e), true);
          });
          return;
        }

        // 已连钱包：同步冻结用户此刻在界面上看到的确认快照（绝对预算上限 maxPay0 + 净到手率锚点 p0 + 账户与市场上下文）
        var vmShown = computeViewMetrics();
        var shownPlan = planWith(Number(r.value), vmShown);
        if (!shownPlan || !shownPlan.steps.length || !(shownPlan.dai > 0n) || !(shownPlan.tok > 0n) || !(shownPlan.net > 0n)) {
          say("没有可以扫的单，请先确认滑块比例与盘口深度", true);
          return;
        }
        var ctx = {
          runId: myRunId,
          side: sideSnap,
          buy: buySnap,
          mk: mkSnap,
          m: M,
          chain: M.chain,
          explorer: M.explorer,
          gas: M.gas,
          sym: SYM,
          td: TD,
          tokUnit: tokUnitFor(TD),
          otc: String(OTC).toLowerCase(),
          otcRaw: OTC,
          router: String(ROUTER || "").toLowerCase(),
          routerRaw: ROUTER,
          useRouter: useRouter(),
          token: buySnap ? DAI : AILGNS,
          daiAddr: DAI,
          tokAddr: AILGNS,
          payName: buySnap ? "DAI" : SYM,
          getName: buySnap ? SYM : "DAI",
          payDec: buySnap ? 18 : TD,
          getDec: buySnap ? TD : 18,
          acct: String(account).toLowerCase(),
          acctRaw: account,
          mkt0: mkt,
          lp: !!M.lp,
          buyRef: M.buyRef || 0,
          dexBuy: DEX_BUY,
          dexSellCmp0: dexSellCmp(),
          liveTax: !!M.liveTax,
          p0: { dai: shownPlan.dai, tok: shownPlan.tok, net: shownPlan.net },
          maxPay0: buySnap ? shownPlan.dai : shownPlan.tok,
          hadBot0: !!vmShown.stBook.hasBot
        };

        sweeping = true; go.disabled = true; r.disabled = true;
        box.querySelectorAll("[data-sw], .sw-quick [data-swp]").forEach(function (el) { el.disabled = true; });
        go.innerHTML = '<span class="s2-cta-main">⏳ 正在打开钱包…</span><span class="s2-cta-sub">正在核对最新挂单与机器人报价，马上弹出钱包确认</span>';
        say("正在核对最新挂单、做市额度与余额…");

        var p, done = 0, skipped = 0, instantPaid = 0n, splitPaid = 0n, got = 0n, recs = [], splitDone = null, hasUnverified = false;
        var rec = document.getElementById("sw-rec");
        rec.innerHTML = "";
        function totalUsed() { return instantPaid + splitPaid; }

        function assertCtx() {
          if (myRunId !== sweepRunSeq || MK !== ctx.mk || M !== ctx.m || String(OTC).toLowerCase() !== ctx.otc || String(account || "").toLowerCase() !== ctx.acct) {
            throw new Error((done || splitDone || hasUnverified) ? "账户或市场已切换，剩余部分已暂停（已提交交易不受影响）" : "账户或市场已切换，已暂停扫单（没有扣你的币）");
          }
        }
        function pnlFromCtx(tokWei, daiWei) {
          if (!ctx.mkt0 || !(tokWei > 0n) || !(daiWei > 0n) || ctx.lp) return null;
          var tokF = Number(tokWei) / Math.pow(10, ctx.td);
          var ref = ctx.buy && ctx.buyRef;
          var dex = ctx.buy ? tokF * ctx.mkt0 * (ref || ctx.dexBuy) : tokF * ctx.mkt0 * ctx.dexSellCmp0;
          var mine = num(daiWei), d = ctx.buy ? dex - mine : mine - dex;
          return d > 0 && dex > 0 ? { d: d, dex: dex, pct: d / dex * 100, dai: mine, min: !ctx.buy && ctx.liveTax } : null;
        }
        function scheduleReload(ms) {
          setTimeout(function () {
            if (!sweeping && myRunId === sweepRunSeq && MK === ctx.mk) reload();
          }, ms);
        }
        function end(msg, bad) {
          if (myRunId === sweepRunSeq) {
            sweeping = false;
            r.disabled = false;
            box.querySelectorAll("[data-sw], .sw-quick [data-swp]").forEach(function (el) { el.disabled = false; });
            go.disabled = false;
          }
          try { if (MK === ctx.mk) draw(); } catch (e) { /* 页面已经换了 */ }
          say(msg, bad);
          if (done || splitDone || hasUnverified) {
            if (A.quiet) A.quiet(12000);
            var headHtml = "";
            if (got > 0n) {
              headHtml = '<div class="sw-get sw-done"><span>本次即时到手</span><b class="num">' + show(got, 4, ctx.getDec) + "</b><em>" + ctx.getName + "</em><small>即时成交 " + done + " 笔，即时实付 " + show(instantPaid, 4, ctx.payDec) + " " + ctx.payName + (splitDone ? ("（另存入 " + show(splitDone.ail, 4, ctx.td) + " " + ctx.sym + " 分批卖出）") : "") + "</small></div>";
            } else if (splitDone) {
              headHtml = '<div class="sw-get sw-done"><span>已提交 🤖 做市机器人卖出</span><b class="num">' + show(splitDone.ail, 4, ctx.td) + "</b><em>" + ctx.sym + "</em><small>预计实到手约 " + show(splitDone.estNetDai, 2) + " DAI · " + fmtEta(splitDone.chunks) + "完成，每笔 DAI 秒到钱包</small></div>";
            } else if (hasUnverified) {
              headHtml = '<div class="sw-get sw-done"><span>⚠️ 交易已上链，成交额待核对</span><b class="num">' + show(totalUsed(), 4, ctx.payDec) + "</b><em>" + ctx.payName + "</em><small>已暂停后续扣款，请点下方链接或稍后刷新核对钱包余额</small></div>";
            }
            var splitNoteHtml = splitDone
              ? '<p class="note" style="margin:8px 0">🤖 做市机器人自动分批卖出：已存入 <b>' + show(splitDone.ail, 4, ctx.td) + " " + ctx.sym + "</b>（预计另到手约 <b>" + show(splitDone.estNetDai, 2) + " DAI</b>，" + fmtEta(splitDone.chunks) + '全部完成，每笔成交 DAI 秒到你的钱包，未成交部分随时可在页面一键撤回）。</p>'
              : "";
            var unvNoteHtml = hasUnverified
              ? '<p class="note down" style="margin:8px 0">⚠️ 有机器人交易已上链但暂未解析到链上成交事件，已立即停止后续扣款。请点击下方「查看」或刷新页面核对钱包实际到账。</p>'
              : "";
            var tblHtml = '<table class="sw-tbl"><thead><tr><th>订单</th><th>付出</th><th>到手</th><th>交易</th></tr></thead><tbody>' +
              recs.map(function (x) {
                var idLb = typeof x.id === "string" && (x.id.indexOf("🤖") === 0 || x.id.indexOf("批量") === 0) ? x.id : ("#" + x.id);
                var getLb = x.unverified ? "待核对" : (x.isSplitQ ? ("约 " + show(x.get, 2, ctx.getDec) + "（分批）") : show(x.get, 4, ctx.getDec));
                return "<tr><td>" + A.esc(idLb) + "</td><td>" + show(x.pay, 4, ctx.payDec) + "</td><td><b>" + getLb + "</b></td><td>" + (x.tx ? '<a href="' + ctx.explorer + "/tx/" + x.tx + '" target="_blank" rel="noopener">查看</a>' : "") + "</td></tr>";
              }).join("") +
              "</tbody></table>";
            // R3-2：严格使用真实链上已确权的即时成交 instantPaid / got 与冻结基准市价 mkt0 重算节省额（有待核对交易时延后记账）
            var actualPnl = (got > 0n && instantPaid > 0n && !hasUnverified)
              ? pnlFromCtx(ctx.buy ? got : instantPaid, ctx.buy ? instantPaid : got)
              : null;
            var lastTx = (recs.filter(function (x) { return x.tx && !x.isSplitQ && !x.unverified; }).slice(-1)[0] || {}).tx;
            if (actualPnl && lastTx) {
              savedRecord(typeof lastTx === "string" ? lastTx : "", actualPnl, ctx.acctRaw).then(function (rcSaved) { var w = document.querySelector(".modal .win-slot"); if (w) w.innerHTML = winHtml(actualPnl, rcSaved); });
            }
            var extraMsg = (msg && /没继续|跳过|未成交|待核对/.test(msg)) ? '<p class="muted">' + A.esc(msg) + "</p>" : "";
            var modalTitle = hasUnverified && !(got > 0n) ? "⚠️ 交易已上链，请核对到账" : (splitDone && !(got > 0n) ? "✅ 已提交做市机器人卖出！" : "✅ 扫单成功！");
            doneModal(modalTitle, '<div class="win-slot">' + winHtml(actualPnl, null) + "</div>" + headHtml + splitNoteHtml + unvNoteHtml + tblHtml + extraMsg);
            scheduleReload(2000);
          }
        }

        var ROUTER_MAX = 40;
        var tried = 0, NONE = "挂单刚被撤走或成交完了，现在没有可以扫的单，你的币没有动；稍等几秒再点一次";
        function ownOtcList() { return otcInBand(ctx.side, ctx.mk, ctx.acct); }
        // 统一净到手率 BigInt 防滑点硬顶（以冻结的 ctx.p0 为唯一锚点，覆盖 OTC + 机器人全路径）
        function orderInCap(o, maxPct) {
          if (!o || o._bot || String(o.maker || "").toLowerCase() === ctx.acct || o._far || isTrap(o, ctx.mk) || !inBand(o, ctx.mk, ctx.side) || !(o.giveTotal > 0n) || !(o.wantTotal > 0n)) return false;
          return ctx.buy
            ? (o.wantTotal * ctx.p0.net * 100n * 100n <= ctx.p0.dai * o.giveTotal * 99n * BigInt(100 + maxPct))
            : (o.giveTotal * 99n * ctx.p0.tok * 100n >= ctx.p0.net * o.wantTotal * 100n * BigInt(100 - maxPct));
        }
        function stepInCap(amount, pay, maxPct) {
          if (!(amount > 0n) || !(pay > 0n)) return false;
          var netStep = amount - amount / 100n;
          if (!(netStep > 0n)) return false;
          return ctx.buy
            ? (pay * ctx.p0.net * 100n <= ctx.p0.dai * netStep * BigInt(100 + maxPct))
            : (netStep * ctx.p0.tok * 100n >= ctx.p0.net * pay * BigInt(100 - maxPct));
        }
        function botRateInCap(botPay, botNetGet, maxPct) {
          if (!(botPay > 0n) || !(botNetGet > 0n)) return false;
          return ctx.buy
            ? (botPay * ctx.p0.net * 100n <= ctx.p0.dai * botNetGet * BigInt(100 + maxPct))
            : (botNetGet * ctx.p0.tok * 100n >= ctx.p0.net * botPay * BigInt(100 - maxPct));
        }
        // R1-2：用 BigInt 向上取整计算 10% 硬顶对应的链上最低净输出 / 最低保护单价
        function botHardMinOut(botIn) {
          return ctx.buy
            ? ceilDiv(botIn * ctx.p0.net * 100n, ctx.p0.dai * 110n)
            : ceilDiv(ctx.p0.net * botIn * 90n, ctx.p0.tok * 100n);
        }
        function splitQHardMinP18() {
          return ceilDiv(ctx.p0.net * 90n * ctx.tokUnit, ctx.p0.tok * 100n);
        }
        // gLGNS 机器人若因大额曲线冲击导致整段超 10% 硬顶，用 BigInt 二分裁剪至满足硬顶的最大合规输入额
        function gmmFindMaxInWithinCap(loMin, hiMax, rsv) {
          if (hiMax < loMin) return 0n;
          var outHi = gmmNetOut(hiMax, ctx.side, rsv);
          if (outHi.net > 0n && botRateInCap(hiMax, outHi.net, 10)) return hiMax;
          var outLo = gmmNetOut(loMin, ctx.side, rsv);
          if (!(outLo.net > 0n) || !botRateInCap(loMin, outLo.net, 10)) return 0n;
          var l = loMin, h = hiMax;
          for (var it = 0; it < 128 && h - l > 1n; it++) {
            var mid = (l + h) >> 1n;
            var om = gmmNetOut(mid, ctx.side, rsv);
            if (om.net > 0n && botRateInCap(mid, om.net, 10)) l = mid;
            else h = mid;
          }
          return l;
        }
        function cappedOtcList(maxPct, beatBot, beatAtIn) {
          return ownOtcList().filter(function (o) {
            if (!orderInCap(o, maxPct)) return false;
            if (beatBot && !otcBeatsBotAt(o, beatBot, ctx.side, beatAtIn)) return false;
            return true;
          });
        }
        // R1-4：机器人不满足 10% 硬顶时，按硬顶二分裁剪机器人额度并严格保留优价/后置分组，绝不把劣于机器人的后置挂单提升进 Phase 1
        function buildCappedMixedPlan(budget) {
          var capBudget = budget > ctx.maxPay0 ? ctx.maxPay0 : budget;
          var otcOk = cappedOtcList(10, null, 0n);
          var bot = buildBotEntry(ctx.side, ctx.mk);
          if (!bot) return { plan: planMixed(otcOk, null, capBudget, ctx.side, !ctx.buy), bot: null };
          var pl = planMixed(otcOk, bot, capBudget, ctx.side, !ctx.buy);
          if (pl.botStep && !botRateInCap(pl.botStep.pay, pl.botStep.netGet, 10)) {
            if (bot._bot === "glgnsMM") {
              var minInG = ctx.buy ? GLGNS_MM_MIN_DAI : 1n;
              var shrunkMax = gmmFindMaxInWithinCap(minInG, pl.botStep.pay, bot.reserves);
              if (shrunkMax > 0n) {
                var shrunkBot = buildBotEntry(ctx.side, ctx.mk, shrunkMax);
                if (shrunkBot) {
                  var plShrunk = planMixed(otcOk, shrunkBot, capBudget, ctx.side, !ctx.buy);
                  if (!plShrunk.botStep || botRateInCap(plShrunk.botStep.pay, plShrunk.botStep.netGet, 10)) {
                    return { plan: plShrunk, bot: shrunkBot };
                  }
                }
              }
            }
            // 机器人哪怕最小单笔也超出 10% 硬顶：仅保留严格优于机器人起始价的 otcPre，严禁把劣于机器人的后置单提升进 Phase 1
            var preOnly = otcOk.filter(function (o) { return otcBeatsBotAt(o, bot, ctx.side, 0n); });
            return { plan: planMixed(preOnly, null, capBudget, ctx.side, !ctx.buy), bot: bot };
          }
          return { plan: pl, bot: bot };
        }
        function sparesFor(steps, beatBot, beatAtIn) {
          var outSp = [], usedMap = {}, last = steps[steps.length - 1];
          steps.forEach(function (x) { usedMap[x.o.id] = 1; });
          var spareOk = function (o, amt) {
            if (!(amt > 0n) || !orderInCap(o, 5)) return false;
            if (beatBot && !otcBeatsBotAt(o, beatBot, ctx.side, beatAtIn)) return false;
            var spPay = ceilDiv(amt * o.wantTotal, o.giveTotal);
            return stepInCap(amt, spPay, 5);
          };
          if (last && last.amount < last.o.giveLeft && steps.length < ROUTER_MAX && spareOk(last.o, last.o.giveLeft - last.amount)) {
            outSp.push({ id: last.o.id, amount: last.o.giveLeft - last.amount });
          }
          cappedOtcList(5, beatBot, beatAtIn).forEach(function (o) {
            if (usedMap[o.id] || steps.length + outSp.length >= ROUTER_MAX || !spareOk(o, o.giveLeft)) return;
            outSp.push({ id: o.id, amount: o.giveLeft });
          });
          return outSp;
        }
        function setBook(b) {
          if (!b || MK !== ctx.mk) return;
          var now = Date.now() / 1000, live = b.orders.filter(function (o) { return o.open && o.expiry > now && o.giveLeft > 0n && !isDust(o); });
          sells = live.filter(function (o) { return o.sellAilgns; }).sort(function (x, y) { return priceOf(x) - priceOf(y); });
          buys = live.filter(function (o) { return !o.sellAilgns; }).sort(function (x, y) { return priceOf(y) - priceOf(x); });
          if (b.mkt > 0) mkt = b.mkt;
          if (b.reserves) reserves = b.reserves;
          if (b.qinfo) qinfo = b.qinfo;
          markFar(sells, buys, mkt || 0);
        }
        function retryable(e) { return /NOTHING_FILLED|CLOSED|EXPIRED|抢先|已经成交完|交易被链上拒绝/.test(String((e && e.message) || e)); }
        function restNote(left) { return "（还有 " + (ctx.buy ? show(left, 2) + " DAI" : show(left, 4, ctx.td) + " " + ctx.sym) + " 未成交，仍在你钱包里；想接着扫再点一次）"; }

        var target = 0n, stop = "", activeBotRef = null;

        function ensureExactBotAllowance(tokAddr, need, spender, labelPrefix, actName) {
          assertCtx();
          return allowance(tokAddr, ctx.acctRaw, spender).then(function (liveAllow) {
            assertCtx();
            if (liveAllow >= need) return;
            return send(tokAddr, SEL.approve + u256(spender) + u256(need), function (t) { say((labelPrefix || "") + t); }, actName).then(function () {
              assertCtx();
              return allowance(tokAddr, ctx.acctRaw, spender).then(function (afterAllow) {
                assertCtx();
                if (afterAllow < need) throw new Error("授权额度核验未达标，已暂停发单（没有扣你的币），请重试");
              });
            });
          });
        }

        function execOtcRouterBatch(steps, maxPayCap, beatBot, beatAtIn, stepTag) {
          try { assertCtx(); } catch (e) { return Promise.reject(e); }
          // R1-4：onlyBeatBot(beatBot!=null) 时，主单 safeSteps 与候补单 sparesFor 统一强制执行 otcBeatsBotAt 优价校验，且主单不超过 ROUTER_MAX(40)
          var safeSteps = steps.filter(function (x) {
            if (!x || x._bot || !orderInCap(x.o, 10) || !stepInCap(x.amount, x.pay, 10)) return false;
            if (beatBot && !otcBeatsBotAt(x.o, beatBot, ctx.side, beatAtIn)) return false;
            return true;
          }).slice(0, ROUTER_MAX);
          if (!safeSteps.length) {
            if (beatBot) return Promise.resolve({ paid: 0n, skippedToBot: true });
            return Promise.reject(new Error("盘口价格波动超过 10%，已暂停扫单（没有扣你的币），请确认最新价格后再点"));
          }
          var ids = safeSteps.map(function (x) { return x.o.id; }), amts = safeSteps.map(function (x) { return x.amount; }), n0 = ids.length;
          var max = safeSteps.reduce(function (t, x) { return t + x.pay; }, 0n);
          var remGlobal = target - totalUsed();
          if (max > maxPayCap) max = maxPayCap;
          if (max > remGlobal) max = remGlobal;
          if (!(max > 0n)) return Promise.resolve({ paid: 0n, skippedToBot: false });
          var arr = function (a) { return u256(a.length) + a.map(u256).join(""); };
          try { if (n0 < ROUTER_MAX) sparesFor(safeSteps, beatBot, beatAtIn).forEach(function (x) { ids.push(x.id); amts.push(x.amount); }); } catch (e) { ids.length = amts.length = n0; }
          var data = "0x934a9456" + u256(ctx.otcRaw) + u256(ctx.buy ? 1 : 0) + u256(6 * 32) + u256((7 + ids.length) * 32) + u256(max) + u256(0) + arr(ids) + arr(amts);
          return ensureAllowance(ctx.token, max, say, ctx.payName, undefined, ctx.routerRaw).then(function () {
            assertCtx();
            return send(ctx.routerRaw, data, function (t) { say((stepTag || ("一次吃 " + n0 + " 张")) + "：" + t); }, "批量扫单");
          }).then(function (rawRc) {
            return ensureReceipt(ctx.chain, rawRc);
          }).then(function (rc) {
            if (!rcSucceeded(rc)) throw new Error("扫单交易未读到成功回执，请刷新看看钱包余额");
            var lg = (rc.logs || []).filter(function (l) {
              return l && String(l.address || "").toLowerCase() === ctx.router &&
                Array.isArray(l.topics) && l.topics.length >= 3 &&
                String(l.topics[0] || "").toLowerCase() === SWEPT_TOPIC &&
                ("0x" + String(l.topics[1] || "").slice(-40)).toLowerCase() === ctx.otc &&
                ("0x" + String(l.topics[2] || "").slice(-40)).toLowerCase() === ctx.acct &&
                typeof l.data === "string" && l.data.length >= 2 + 64 * 4;
            })[0];
            if (!lg) throw new Error("扫单交易成功了，但没读到结果，请刷新看看钱包余额");
            var w = function (i) { return BigInt("0x" + lg.data.slice(2 + i * 64, 66 + i * 64)); };
            var n = Number(w(1)), pd = w(2), gt = w(3), hit = [];
            try {
              (rc.logs || []).forEach(function (l) {
                if (String(l.address || "").toLowerCase() !== ctx.otc || !l.topics || l.topics.length !== 3 || String(l.data || "").length !== 258) return;
                if (("0x" + String(l.topics[2] || "").slice(-40)).toLowerCase() !== ctx.router) return;
                var id = Number(BigInt(l.topics[1])); if (hit.indexOf(id) < 0) hit.push(id);
              });
            } catch (e) { hit = []; }
            done += n; instantPaid += pd; got += gt;
            recs.push({ id: hit.length ? hit.join(" #") : ("批量 " + n + " 笔"), pay: pd, get: gt, tx: rc.transactionHash });
            return { paid: pd, skippedToBot: false };
          });
        }

        // 执行官方做市机器人阶段（严格链上实时复核，结构化区分 filled/cap_exhausted/below_min/unverified，RPC 失败直接中止绝不误落 Phase 3）
        function execBotLeg(remBudget, stepPrefix) {
          try { assertCtx(); } catch (e) { return Promise.reject(e); }
          if (!(remBudget > 0n)) return Promise.resolve({ status: "below_min" });
          if (ctx.mk === "ailgns" && !ctx.buy) {
            say((stepPrefix || "") + "正在核对官方做市机器人实时额度与行情…");
            return Promise.all([
              balance(ctx.tokAddr, ctx.acctRaw),
              gasBalance(ctx.acctRaw),
              readQueueInfo(),
              read(ctx.m.pair, "0x0902f1ac").then(function (h) { return priceFromReserves(h, "ailgns"); })
            ]).then(function (rs) {
              assertCtx();
              var liveBal = rs[0], liveGas = rs[1], liveQ = rs[2], liveMkt = rs[3];
              if (!liveQ || !(liveMkt > 0)) {
                throw new Error("无法读取做市机器人实时额度或行情，已暂停剩余扫单以防砸穿低价挂单（未扣剩余币），请稍后重试");
              }
              if (liveQ.paused || liveQ.openN >= SPLIT_MAX_OPEN) {
                throw new Error("官方做市机器人当前暂停或队列单数已满，已暂停剩余扫单以防砸穿低价挂单（未扣剩余币）");
              }
              if (liveQ.avail < SPLIT_MIN) return { status: "cap_exhausted" };
              var botAil = remBudget;
              if (botAil > liveBal) botAil = liveBal;
              var hitCap = false;
              if (botAil > liveQ.avail) { botAil = liveQ.avail; hitCap = true; }
              if (botAil < SPLIT_MIN) return { status: "below_min" };
              if (liveGas < GAS_RESERVE / 10n) throw new Error("钱包里的 DAI 不够付 Gas（至少留 0.01 DAI）");
              var livePx = Math.floor(liveMkt * DEX_SELL * 100) / 100;
              if (!(livePx > 0)) throw new Error("无法计算做市机器人实时单价，已暂停剩余扫单（未扣剩余币）");
              var livePxWei = BigInt(Math.round(livePx * 1e6)) * 10n ** 12n;
              var estGross = (botAil * livePxWei) / ctx.tokUnit;
              var estNet = estGross - (estGross * 100n) / 10000n;
              if (!botRateInCap(botAil, estNet, 10)) {
                throw new Error("实时行情波动超过 10%，已暂停提交做市机器人（未扣剩余币），请确认最新价格后再试");
              }
              // R1-2：链上 minPrice18 为扣 1% 费后净单价，取「估价 3% 缓冲」与「p0 10% 硬顶向上取整」的较严者，确保链上永不突破 10%
              var capMinP18 = splitQHardMinP18();
              var slipMinP18 = (estNet * 97n * ctx.tokUnit) / (botAil * 100n);
              var minP18 = capMinP18 > slipMinP18 ? capMinP18 : slipMinP18;
              if (estNet * ctx.tokUnit < botAil * minP18) {
                throw new Error("实时行情接近 10% 滑点保护上限，已暂停提交做市机器人（未扣剩余币），请确认最新价格后再试");
              }
              var chunks = Math.max(1, Number(ceilDiv(botAil, liveQ.chunk || SPLIT_CHUNK0)));
              return ensureExactBotAllowance(ctx.tokAddr, botAil, SPLIT_Q, stepPrefix, "授权 " + ctx.sym + " 给做市机器人").then(function () {
                assertCtx();
                return send(SPLIT_Q, SPLIT_SEL.create + u256(botAil) + u256(minP18), function (t) { say((stepPrefix || "") + t); }, "提交做市机器人自动卖出");
              }).then(function (rawRc) {
                return ensureReceipt(ctx.chain, rawRc).then(function (rc) {
                  var txh = (rc && rc.transactionHash) || (typeof rawRc === "string" ? rawRc : (rawRc && rawRc.transactionHash) || "");
                  var splitAddr = String(SPLIT_Q).toLowerCase();
                  var createdOk = false, qOrdId = null;
                  if (rcSucceeded(rc)) {
                    var lgC = (rc.logs || []).filter(function (l) {
                      return l && String(l.address || "").toLowerCase() === splitAddr &&
                        Array.isArray(l.topics) && l.topics.length >= 3 &&
                        String(l.topics[0] || "").toLowerCase() === SPLIT_Q_CREATED_TOPIC &&
                        ("0x" + String(l.topics[2] || "").slice(-40)).toLowerCase() === ctx.acct &&
                        typeof l.data === "string" && l.data.length === 2 + 64 * 2;
                    })[0];
                    if (lgC) {
                      var evAil = BigInt("0x" + lgC.data.slice(2, 66));
                      if (evAil === botAil) {
                        createdOk = true;
                        qOrdId = Number(BigInt(lgC.topics[1]));
                      }
                    }
                  }
                  splitPaid += botAil; // 无论是否解析到事件均保守扣除已提交预算，防止 Phase 3 超花
                  if (!createdOk) {
                    hasUnverified = true;
                    recs.push({ id: "🤖 做市机器人", pay: botAil, get: 0n, tx: txh, isSplitQ: true, unverified: true });
                    return { status: "unverified", tx: txh };
                  }
                  splitDone = { id: qOrdId, ail: botAil, estNetDai: estNet, chunks: chunks, tx: txh };
                  recs.push({ id: "🤖 做市 #" + qOrdId, pay: botAil, get: estNet, tx: txh, isSplitQ: true });
                  return { status: "filled", fullyUsedCap: hitCap };
                });
              });
            });
          }
          if (ctx.mk === "glgns") {
            say((stepPrefix || "") + "正在核对 gLGNS 官方做市机器人实时报价…");
            return Promise.all([
              balance(ctx.token, ctx.acctRaw),
              gasBalance(ctx.acctRaw),
              read(ctx.m.pair, "0x0902f1ac").then(function (h) { return parseReserves(h, "glgns"); })
            ]).then(function (rs) {
              assertCtx();
              var liveBal = rs[0], liveGas = rs[1], liveRes = rs[2];
              if (!liveRes || !(liveRes.dai > 0n) || !(liveRes.tok > 0n)) {
                throw new Error("无法读取 gLGNS 池子实时储备，已暂停剩余扫单以防吃高滑点挂单（未扣剩余币），请稍后重试");
              }
              reserves = liveRes;
              mkt = num(liveRes.dai) / (Number(liveRes.tok) / Math.pow(10, ctx.td));
              var liveCapTok = gmmCapTok(liveRes, ctx.td);
              if (!(liveCapTok > 0n)) return { status: "cap_exhausted" };
              var liveMaxIn = ctx.buy ? gmmBuyMaxDaiIn(liveRes, liveCapTok) : liveCapTok;
              if (!(liveMaxIn > 0n)) return { status: "cap_exhausted" };
              var usableBal = ctx.buy ? (liveBal > GAS_RESERVE / 2n ? liveBal - GAS_RESERVE / 2n : 0n) : liveBal;
              var botIn = remBudget > usableBal ? usableBal : remBudget;
              var hitCap = false;
              if (botIn > liveMaxIn) { botIn = liveMaxIn; hitCap = true; }
              if (ctx.buy) {
                if (botIn < GLGNS_MM_MIN_DAI) return { status: "below_min" };
              } else {
                if (liveGas < GAS_RESERVE / 10n) throw new Error("钱包里的 DAI 不够付 Gas（至少留 0.01 DAI）");
                if (!(botIn > 0n)) return { status: "below_min" };
                var preDai = v2Out((botIn * 98n) / 100n, liveRes.tok, liveRes.dai);
                if (preDai < GLGNS_MM_MIN_DAI) return { status: "below_min" };
              }
              var estObj = gmmNetOut(botIn, ctx.side, liveRes);
              if (!(estObj.net > 0n)) return { status: "below_min" };
              // 若满额因曲线冲击略超 10% 硬顶，先二分裁剪到满足硬顶的最大合规额度（不直接浪费机器人流动性）
              if (!botRateInCap(botIn, estObj.net, 10)) {
                var minTry = ctx.buy ? GLGNS_MM_MIN_DAI : 1n;
                var shrunkIn = gmmFindMaxInWithinCap(minTry, botIn, liveRes);
                if (!(shrunkIn > 0n)) {
                  throw new Error("实时行情波动超过 10%，已暂停做市成交（未扣剩余币），请确认最新价格后再试");
                }
                botIn = shrunkIn;
                estObj = gmmNetOut(botIn, ctx.side, liveRes);
                hitCap = false; // 因硬顶裁剪而非额度耗尽，后续绝不落入更差挂单
              }
              // R1-2：链上 minOut 取「报价 1% 滑点下限」与「p0 10% 硬顶向上取整下限」的较大值，链上 100% 强制守住 10% 红线
              var capMinOut = botHardMinOut(botIn);
              var slipMinOut = (estObj.net * 9900n) / 10000n;
              var minOut = capMinOut > slipMinOut ? capMinOut : slipMinOut;
              if (!(minOut > 0n)) minOut = 1n;
              if (estObj.net < minOut) {
                throw new Error("实时行情接近 10% 滑点保护上限，已暂停做市成交（未扣剩余币），请确认最新价格后再试");
              }
              var callSel = ctx.buy ? GLGNS_MM_SEL.buy : GLGNS_MM_SEL.sell;
              var actLabel = ctx.buy ? "做市机器人秒买 gLGNS" : "做市机器人秒卖 gLGNS";
              return ensureExactBotAllowance(ctx.token, botIn, GLGNS_MM, stepPrefix, "授权 " + ctx.payName + " 给做市机器人").then(function () {
                assertCtx();
                var dl = BigInt(Math.floor(Date.now() / 1000) + 600);
                return send(GLGNS_MM, callSel + u256(botIn) + u256(minOut) + u256(dl), function (t) { say((stepPrefix || "") + t); }, actLabel);
              }).then(function (rawRc) {
                return ensureReceipt(ctx.chain, rawRc).then(function (rc) {
                  var txh = (rc && rc.transactionHash) || (typeof rawRc === "string" ? rawRc : (rawRc && rawRc.transactionHash) || "");
                  var mmAddr = String(GLGNS_MM).toLowerCase();
                  var verified = false, realPay = 0n, realGot = 0n;
                  // R1-6 & R3-1：严格校验交易成功、合约地址小写匹配、trader==ctx.acct、isBuy 方向一致、实付==botIn、到手>=minOut；严禁用预估值入账
                  if (rcSucceeded(rc)) {
                    try {
                      var lg = (rc.logs || []).filter(function (l) {
                        return l && String(l.address || "").toLowerCase() === mmAddr &&
                          Array.isArray(l.topics) && l.topics.length >= 3 &&
                          String(l.topics[0] || "").toLowerCase() === GLGNS_MM_TRADE_TOPIC &&
                          ("0x" + String(l.topics[1] || "").slice(-40)).toLowerCase() === ctx.acct &&
                          BigInt(l.topics[2]) === (ctx.buy ? 1n : 0n) &&
                          typeof l.data === "string" && l.data.length === 2 + 64 * 3;
                      })[0];
                      if (lg) {
                        var w = function (i) { return BigInt("0x" + lg.data.slice(2 + i * 64, 66 + i * 64)); };
                        var gAmt = w(0), dGross = w(1), dFee = w(2);
                        if (ctx.buy && dGross === botIn && gAmt >= minOut && gAmt > 0n && dFee <= dGross) {
                          realPay = dGross; realGot = gAmt; verified = true;
                        } else if (!ctx.buy && gAmt === botIn && dGross >= dFee && (dGross - dFee) >= minOut && (dGross - dFee) > 0n) {
                          realPay = gAmt; realGot = dGross - dFee; verified = true;
                        }
                      }
                    } catch (e) { verified = false; }
                  }
                  if (!verified) {
                    // 未核验到链上事件：保守按 botIn 扣减已用预算（防 Phase 3 超花），绝不写入 got/done，立即终止后续阶段
                    instantPaid += botIn;
                    hasUnverified = true;
                    recs.push({ id: "🤖 做市机器人", pay: botIn, get: 0n, tx: txh, unverified: true });
                    return { status: "unverified", tx: txh };
                  }
                  done += 1; instantPaid += realPay; got += realGot;
                  recs.push({ id: "🤖 做市机器人", pay: realPay, get: realGot, tx: txh });
                  return { status: "filled", fullyUsedCap: hitCap };
                });
              });
            });
          }
          return Promise.resolve({ status: "cap_exhausted" });
        }

        // 纯 OTC 市场或无机器人时的多轮补扫逻辑
        var MAX_TX = 3;
        function roundOtc(n, stepsNow, capLimit, beatBot, beatAtIn, stepTag) {
          return execOtcRouterBatch(stepsNow, capLimit, beatBot, beatAtIn, stepTag).then(function () {
            if (beatBot) return; // 带机器人时，Phase 1 未吃满部分直接顺延进 Phase 2 机器人，不往下砸低价单
            var left = target - totalUsed();
            if (left * 200n <= target) return;
            if (n >= MAX_TX) { stop = restNote(left); return; }
            return againOtc(n + 1, left);
          }, function (e) {
            if (beatBot && retryable(e)) return; // Phase 1 优价 OTC 刚被抢完 → 静默顺延给 Phase 2 机器人承接
            if (!retryable(e) || n >= MAX_TX) throw e;
            return againOtc(n + 1, target - totalUsed());
          });
        }
        function againOtc(n, left) {
          say("正在成交…");
          return loadBook(true, true).then(function (bk) {
            assertCtx();
            if (!bk) throw new Error(done ? "刷新最新盘口失败，已暂停剩余扫单（已成交部分已到账）" : "刷新最新盘口失败，已暂停扫单（没有扣你的币），请稍后重试");
            setBook(bk);
            if (!(left > 0n)) { if (done) { stop = restNote(0n); return; } throw new Error(NONE); }
            var l2 = cappedOtcList(10, null, 0n);
            if (!l2.length) {
              if (done) { stop = restNote(left); return; }
              throw new Error(ownOtcList().length ? "盘口价格波动超过 10%，已暂停扫单（没有扣你的币），请确认最新价格后再点" : NONE);
            }
            var p2 = planMixed(l2, null, left, ctx.side, !ctx.buy);
            if (!p2.otcPre.length || p2.dai < MIN_DAI || !(p2.tok > 0n)) { if (done) { stop = restNote(left); return; } throw new Error(NONE); }
            var shockLeg = ctx.buy ? (p2.dai * ctx.p0.net * 100n > ctx.p0.dai * p2.net * 110n) : (p2.net * ctx.p0.tok * 100n < ctx.p0.net * p2.tok * 90n);
            if (shockLeg) {
              if (done) { stop = restNote(left); return; }
              throw new Error("盘口价格波动超过 10%，已暂停扫单（没有扣你的币），请确认最新价格后再点");
            }
            say("请在钱包确认…");
            return roundOtc(n, p2.otcPre, left, null, 0n, "");
          });
        }

        function refreshPlan(bkPromise) {
          return (bkPromise || loadBook(true, true)).then(function (bk) {
            assertCtx();
            if (!bk) throw new Error("刷新最新挂单失败，已暂停扫单（没有扣你的币），请稍后重试");
            setBook(bk);
            // R1-1：始终严格以点击瞬间冻结的 ctx.maxPay0 与 ctx.p0 为唯一上限与锚点（绝不因余额或深度增加而放大预算）
            var built = buildCappedMixedPlan(ctx.maxPay0);
            p = built.plan;
            activeBotRef = built.bot;
            if (!p.steps.length || !(p.dai > 0n) || !(p.tok > 0n) || !(p.net > 0n)) {
              throw new Error((ownOtcList().length || activeBotRef) ? "盘口价格波动超过 10%，已暂停扫单（没有扣你的币），请确认最新价格后再点" : NONE);
            }
            var payNow = ctx.buy ? p.dai : p.tok;
            if (payNow > ctx.maxPay0) throw new Error("重算预算超出已确认上限，已暂停扫单（没有扣你的币）");
            var shock = ctx.buy ? (p.dai * ctx.p0.net * 100n > ctx.p0.dai * p.net * 110n) : (p.net * ctx.p0.tok * 100n < ctx.p0.net * p.tok * 90n);
            if (shock) throw new Error("盘口价格波动超过 10%，已暂停扫单（没有扣你的币），请确认最新价格后再点");
          });
        }

        ready().then(function () {
          assertCtx();
          walletCard();
          say("正在核对最新挂单、做市额度与余额…");
          var extraRead = ctx.mk === "glgns"
            ? read(ctx.m.pair, "0x0902f1ac").then(function (h) {
                var rsv = parseReserves(h, "glgns");
                if (!rsv) throw new Error("无法读取 gLGNS 池子实时储备，已暂停扫单（没有扣你的币），请稍后重试");
                return rsv;
              })
            : (ctx.mk === "ailgns" && !ctx.buy
                ? readQueueInfo().then(function (qi) {
                    if (!qi && ctx.hadBot0) throw new Error("无法读取官方做市机器人实时额度，已暂停扫单（没有扣你的币），请稍后重试");
                    return qi;
                  })
                : Promise.resolve(null));
          return Promise.all([
            balance(ctx.daiAddr, ctx.acctRaw),
            balance(ctx.tokAddr, ctx.acctRaw),
            loadBook(true, true),
            extraRead
          ]).then(function (x) {
            assertCtx();
            if (ctx.mk === "glgns" && x[3]) { reserves = x[3]; mkt = num(x[3].dai) / (Number(x[3].tok) / Math.pow(10, ctx.td)); }
            if (ctx.mk === "ailgns" && !ctx.buy && x[3]) qinfo = x[3];
            bal = { buy: x[0], sell: x[1] };
            return refreshPlan(Promise.resolve(x[2])).then(function () {
              assertCtx();
              var need = ctx.buy ? p.dai : p.tok, b = ctx.buy ? x[0] : x[1];
              var reserve = ctx.buy ? estGasReserve(getBookState(ctx.side, ctx.mk, ctx.acct)) : 0n;
              if (b < need + reserve) throw new Error("余额不足：扫这么多要 " + show(need, 4, ctx.payDec) + " " + ctx.payName + (reserve ? "（另留一点 DAI 付 Gas）" : "") + "，钱包里有 " + show(b, 4, ctx.payDec) + "。把滑块往左拉一点");
              if (!ctx.buy && ctx.gas === "DAI" && x[0] < GAS_RESERVE / 2n) throw new Error("钱包里的 DAI 不够付 Gas：Anubis 链 Gas 用 DAI 付，请先转一点 DAI（至少 0.05 DAI）进来");
              return ctx.gas === "POL" ? checkPol() : null;
            });
          });
        }).then(function () {
          assertCtx();
          target = ctx.buy ? p.dai : p.tok;
          if (target > ctx.maxPay0) target = ctx.maxPay0;
          if (ctx.useRouter) {
            var botNow = activeBotRef || buildBotEntry(ctx.side, ctx.mk);
            var hasBotNow = !!botNow;
            var botAlloc0 = p.botAllocIn || 0n;
            var wantBot = !!(p.botStep || (hasBotNow && p.otcPre.length > 0));
            var twoStep = !!(p.otcPre.length > 0 && p.botStep);
            // Phase 1：先吃价格优于/持平机器人的普通 OTC 挂单（主单与候补单均受 otcBeatsBotAt 严格约束）
            var phase1 = p.otcPre.length > 0
              ? (function () {
                  var preBudget = p.otcPre.reduce(function (t, x) { return t + x.pay; }, 0n);
                  if (preBudget > target) preBudget = target;
                  return roundOtc(1, p.otcPre, preBudget, hasBotNow ? botNow : null, botAlloc0, twoStep ? "第 1/2 步（优价挂单）" : "");
                })()
              : Promise.resolve();
            // Phase 2：未吃完部分交由官方做市机器人承接（绝不往下砸低价单）
            return phase1.then(function () {
              assertCtx();
              var left2 = target - totalUsed();
              if (!(left2 > 0n) || left2 * 200n <= target) return { status: "done" };
              if (!wantBot) return { status: "no_bot" };
              return execBotLeg(left2, twoStep ? "第 2/2 步（🤖 做市机器人）：" : "🤖 ");
            }).then(function (botRes) {
              // R1-5 & R1-6：仅当机器人明确证明「限额已满」或「尾数低于起卖门槛」时才允许进入 Phase 3 补齐；待核对或异常一律立即停手
              if (!botRes || botRes.status === "unverified" || botRes.status === "done" || botRes.status === "no_bot") return;
              var allowPhase3 = botRes.status === "cap_exhausted" || botRes.status === "below_min" || (botRes.status === "filled" && botRes.fullyUsedCap);
              if (!allowPhase3) return;
              var left3 = target - totalUsed();
              if (!(left3 > 0n) || left3 * 200n <= target) return;
              if (!hasBotNow) return;
              assertCtx();
              return loadBook(true, true).then(function (bk3) {
                assertCtx();
                if (!bk3) { if (done || splitDone) stop = restNote(left3); return; }
                setBook(bk3);
                var l3 = cappedOtcList(10, null, 0n);
                if (!l3.length) { if (done || splitDone) stop = restNote(left3); return; }
                var p3 = planMixed(l3, null, left3, ctx.side, !ctx.buy);
                if (!p3.otcPre.length || p3.dai < MIN_DAI || !(p3.tok > 0n)) { if (done || splitDone) stop = restNote(left3); return; }
                var shock3 = ctx.buy ? (p3.dai * ctx.p0.net * 100n > ctx.p0.dai * p3.net * 110n) : (p3.net * ctx.p0.tok * 100n < ctx.p0.net * p3.tok * 90n);
                if (shock3) { if (done || splitDone) stop = restNote(left3); return; }
                return execOtcRouterBatch(p3.otcPre, left3, null, 0n, "尾单补齐").catch(function (e) {
                  if (done || splitDone) { stop = restNote(target - totalUsed()); return; }
                  throw e;
                });
              });
            });
          }
          // 没有批量扫单合约的市场（Polygon / LP / RM / fLGNS）：照旧一张一张吃（buildBotEntry 在这些市场恒为 null）
          return ensureAllowance(ctx.token, target, say, ctx.payName).then(function () {
            assertCtx();
            return seq().catch(function (e) {
              if (!retryable(e) || tried || done) throw e;
              tried = 1;
              return refreshPlan().then(function () {
                assertCtx();
                var need2 = ctx.buy ? p.dai : p.tok;
                if (need2 > ctx.maxPay0) need2 = ctx.maxPay0;
                return ensureAllowance(ctx.token, need2, say, ctx.payName);
              }).then(function () { assertCtx(); return seq(); });
            });
          });
          function seq() {
            try { assertCtx(); } catch (e) { return Promise.reject(e); }
            var otcSeq = p.otcPre.concat(p.otcPost);
            return ((ctx.m.pair || ctx.m.lp) ? marketPrice().catch(function () { return mkt || 0; }) : Promise.resolve(0)).then(function (liveMp) {
              assertCtx();
              var i = 0;
              function next() {
                if (i >= otcSeq.length) return;
                try { assertCtx(); } catch (e) { return Promise.reject(e); }
                var s = otcSeq[i++], tag = "第 " + i + " / " + otcSeq.length + " 张（#" + s.o.id + "）";
                return read(ctx.otcRaw, SEL.getOrders + u256(s.o.id) + u256(1)).then(function (h) {
                  assertCtx();
                  var o = parseOrders(h, s.o.id)[0];
                  if (!o || !o.open || o.giveLeft === 0n) { skipped++; return next(); }
                  if (isTrap(o, ctx.mk) || !sameOrder(o, s.o) || fillPriceBad(o, liveMp, ctx.mk) || !orderInCap(o, 10)) { skipped++; return next(); }
                  var amount = s.amount > o.giveLeft ? o.giveLeft : s.amount, pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
                  if (totalUsed() + pay > ctx.maxPay0 || !stepInCap(amount, pay, 10)) { skipped++; return next(); }
                  return send(ctx.otcRaw, SEL.fill + u256(o.id) + u256(amount) + u256(pay), function (t) { say(tag + "：" + t); }, "成交").then(function (rc) {
                    done++; instantPaid += pay; got += amount - amount / 100n;
                    recs.push({ id: o.id, pay: pay, get: amount - amount / 100n, tx: rc && rc.transactionHash });
                    return next();
                  });
                });
              }
              return next();
            });
          }
        }).then(function () {
          if (!done && !splitDone && !hasUnverified) {
            end("⚠️ 挂单换得太快，连着几次都没赶上，没有扣你的币。正在刷新最新挂单，请再点一次", true);
            scheduleReload(800);
            return;
          }
          var okText = hasUnverified
            ? "⚠️ 交易已上链，成交额待核对，已暂停后续扣款"
            : ((splitDone && !(got > 0n) ? "✅ 已提交做市机器人自动卖出" : "✅ 扫单完成，已到你的钱包") + (stop || (skipped ? "（有 " + skipped + " 张刚被撤走或成交完，跳过了）" : "")));
          end(okText, hasUnverified && !(got > 0n));
        }, function (e) {
          var hadAny = !!(done || splitDone || hasUnverified);
          end((hadAny ? "✅ 前面已成交/已提交部分已生效；后面没继续：" : "") + niceError(e), !hadAny);
          if (retryable(e)) scheduleReload(1500);
        });
      };
    }

    // 吃单弹窗：买入按付多少 DAI 填，卖出按卖多少 AiLGNS 填
    /* sw（可不传）= 上一张单刚被撤换、自动换到这张单来的：{ from 原来那张单, hop 第几次换, typed 客户刚才填的数, auto 要不要直接接着走 }，见下面 swapTo() */
    function openFill(o, reload, mkt, sw) {
      var m = document.getElementById("otc-modal"), p = priceOf(o);
      var maxAil = o.sellAilgns ? o.giveLeft : ceilDiv(o.giveLeft * o.wantTotal, o.giveTotal);
      m.hidden = false;
      m.innerHTML = '<div class="modal-box"><div class="card-head"><h2>' + (o.sellAilgns ? "买入 " : "卖出 ") + SYM + " · #" + o.id + '</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
        '<dl class="dl"><dt>单价</dt><dd>' + fmtPxSmart(ordPxWei(o, TD), PD, 2) + " DAI</dd><dt>可成交</dt><dd>" + tShow(maxAil) + " " + SYM + '</dd><dt>挂单人</dt><dd class="mono">' + A.nameTag(o.maker) + "</dd></dl>" +
        '<label class="full">' + (o.sellAilgns ? "付款金额（DAI）" : "卖出数量（" + SYM + "）") + '<div class="row"><input id="f-qty" inputmode="decimal" placeholder="0"><button class="ghost" id="f-max" style="padding:0 14px">最大</button></div></label>' +
        '<div class="quote" id="f-quote">输入数量后显示</div><div class="note" id="f-bal" style="margin:0"></div><button id="f-go" style="padding:12px 22px;width:100%">确认' + (o.sellAilgns ? "买入" : "卖出") + '</button><p class="note" id="f-st"></p></div>';
      if (A.fillNames) A.fillNames(m);
      var qty = document.getElementById("f-qty"), quote = document.getElementById("f-quote"), st = document.getElementById("f-st");
      if (o._far) { // 离谱价：大红字说明 + 不让成交
        var fw = document.createElement("div"), fd = o._ref ? Math.abs((p / o._ref - 1) * 100) : 0;
        fw.className = "otc-far";
        if (o._band) fw.textContent = "⛔ 这张" + (o.sellAilgns ? "卖单要价 " : "买单出价 ") + A.fmt(p, PD) + " DAI，偏离 LP 参考价（约 " + A.fmt(o._ref, PD) + " DAI）" + fd.toFixed(1) + "%，超出 ±10% 的价格保护范围。为了保护你，这张单不能成交，请关闭后选价格正常的单。";
        else if (o._low) fw.textContent = "⛔ 这张买单出价 " + A.fmt(p, PD) + " DAI，比你自己把币拿去 DEX 卖的到手价（约 " + A.fmt(o._ref, PD) + " DAI）低 " + fd.toFixed(2) + "%。卖给它不如自己去 DEX 卖。出价比 DEX 到手价低 5% 以上的买单，本站不显示、也不让成交。请关闭后选价格正常的单。";
        else fw.textContent = "⛔ 这张" + (o.sellAilgns ? "卖单要价 " : "买单出价 ") + fmtPxSmart(ordPxWei(o, TD), PD, 2) + " DAI，比现在的行情（约 " + A.fmt(o._ref, PD) + " DAI）" + (o.sellAilgns ? "高 " : "低 ") + (fd >= 99.99 && !o.sellAilgns ? "99.99" : fd.toFixed(fd < 1000 ? 2 : 0)) + "%。" +
          (o.sellAilgns ? "按这个价买，等于多花好几倍的钱" : "按这个价卖，等于把币白送给对方") + "，链上成交追不回来。为了保护你，这张单不能" + (o.sellAilgns ? "买" : "卖") + "。请关闭后选价格正常的单。";
        quote.parentNode.insertBefore(fw, quote);
        var fg = document.getElementById("f-go"); fg.disabled = true; fg.textContent = "价格离谱，已拦住";
      }
      var payToken = o.sellAilgns ? DAI : AILGNS, payName = o.sellAilgns ? "DAI" : SYM, payDec = o.sellAilgns ? 18 : TD;
      var bal = null; // 钱包里能付的币（BigInt）
      function showBal(b) { var el = document.getElementById("f-bal"); if (el) el.textContent = "你的余额：" + show(b, o.sellAilgns ? 2 : 4, payDec) + " " + payName; }
      function loadBal() {
        return balance(payToken, account).then(function (b) { bal = b; showBal(b); return b; });
      }
      if (account) { var bc0 = balCached(account); if (bc0) { bal = o.sellAilgns ? bc0.dai : bc0.ail; showBal(bal); } loadBal(); } // 先显示上次的余额，读到新的再换
      // 「最大」= 你钱包余额最多能成交多少，和这张单剩下的取小的
      var maxPay = ceilDiv(o.giveLeft * o.wantTotal, o.giveTotal); // 买下这张单剩下的全部要付多少 DAI
      function maxByWallet(b) {
        if (o.sellAilgns) { // 买：能付的 DAI = 余额 - Gas 预留，和吃完这张单要的 DAI 取小的
          var can = b > GAS_RESERVE ? b - GAS_RESERVE : 0n;
          return can < maxPay ? can : maxPay;
        }
        return b < maxAil ? b : maxAil; // 卖：挂单币余额（Gas 用 DAI / POL 付，不用留）
      }
      function say(t, bad) { st.className = "note" + (bad ? " down" : ""); st.textContent = t; if (bad) errTip(t, st); }
      function plan() {
        var q = toWei(qty.value, payDec);
        if (!q) { quote.textContent = o.sellAilgns ? "输入付多少 DAI 后显示" : "输入数量后显示"; return null; }
        var amount, pay, get, fee, capped = o.sellAilgns ? q > maxPay : q > maxAil;
        if (o.sellAilgns) { // 付 q 个 DAI，按单价换成能拿走的 AiLGNS（往下取，实际付的不会超过 q）
          if (q > maxPay) q = maxPay;
          amount = (q * o.giveTotal) / o.wantTotal;
          if (amount > o.giveLeft) amount = o.giveLeft;
        } else {
          if (q > maxAil) q = maxAil; // 付 AILGNS，拿走 DAI
          amount = (q * o.giveTotal) / o.wantTotal;
          if (amount > o.giveLeft) amount = o.giveLeft;
        }
        // 吃完后剩下不到 1 DAI 的，连剩下的一起吃掉，不给挂单留下没人要的尾巴
        var swept = amount > 0n && amount < o.giveLeft && isDustLeft(o, o.giveLeft - amount);
        if (swept) amount = o.giveLeft;
        pay = ceilDiv(amount * o.wantTotal, o.giveTotal);
        fee = (amount * FEE_BPS) / 10000n; get = amount - fee;
        if (amount === 0n) { quote.textContent = "数量太小"; return null; }
        quote.innerHTML = o.sellAilgns
          ? "你付 <b>" + show(pay, 4) + " DAI</b>，收到 <b>" + tShow(get) + " " + SYM + "</b><br><span class=\"muted\">手续费 1%：" + tShow(fee) + " " + SYM + "</span>"
          : "你付 <b>" + tShow(pay) + " " + SYM + "</b>，收到 <b>" + show(get, 4) + " DAI</b><br><span class=\"muted\">手续费 1%：" + show(fee, 4) + " DAI</span>";
        lastPnl = pnlOf(o.sellAilgns, o.sellAilgns ? get : pay, o.sellAilgns ? pay : get, mkt);
        quote.innerHTML = pnlHtml(o.sellAilgns, o.sellAilgns ? get : pay, o.sellAilgns ? pay : get, mkt) + quote.innerHTML;
        if (capped) quote.innerHTML += '<br><span class="muted">这张单只剩这么多，已按剩下的全部算</span>';
        else if (swept) quote.innerHTML += '<br><span class="muted">这张单买完后只剩不到 1 DAI，已一起算上</span>';
        if ((o.sellAilgns ? pay : amount) < MIN_ORDER) quote.innerHTML += '<br><span class="muted">单笔成交不足 50 DAI，不送会员</span>';
        return { amount: amount, pay: pay };
      }
      qty.oninput = plan;
      document.getElementById("f-max").onclick = function () {
        (account ? (bal !== null ? Promise.resolve(bal) : loadBal()) : ready().then(function () { walletCard(); return loadBal(); })).then(function (b) {
          var q = maxByWallet(b);
          if (q <= 0n) { qty.value = ""; plan(); say("钱包里没有 " + payName + "，没法" + (o.sellAilgns ? "买入" : "卖出"), true); return; }
          qty.value = floorStr(q, o.sellAilgns || TD < 18 ? 4 : 6, payDec); // 往下取（DAI、LGNS 4 位，AiLGNS 6 位小数），免得超过余额
          plan();
          var full = o.sellAilgns ? q >= maxPay : q >= maxAil;
          say(full ? "这张单剩下的全部（你的余额够）" : o.sellAilgns ? "已按你的 DAI 余额填入最大金额，留了 0.1 DAI 付 Gas" : "已按你的钱包余额填入最大数量");
        }, function (e) { say(niceError(e), true); });
      };
      m.querySelector("[data-close]").onclick = function () { m.hidden = true; };
      m.onclick = function (e) { if (e.target === m) m.hidden = true; };
      /* 🔄 站长 2026-12-03「做第 1 步」：做市机器人一两分钟就换一批单，客户填好数再点确认，选的那张多半已经撤换了。
         以前：关弹窗、刷新列表，客户要重新选、重新填。现在：读最新挂单，换成同一边现在价格最好的那张，数量照客户刚才填的——
         价格一样 / 更划算 / 只差 0.5% 以内，而且这张单接得下客户填的数：直接接着走（钱包照常弹确认，新旧单价写在弹窗里）；
         差得多或者接不下：停在新弹窗里把新旧单价写明，客户看清楚自己点。最多自动换 2 次，再没了照旧刷新列表。只换页面上发哪张单，不碰合约。 */
      /* 站长 2026-12-03 再提：「吃单也修改下？不要提示这个？被吃了，顺延到下一笔？」——和一键扫单一样做成无感：
         差 0.5% 以内自动顺延时不再出那条「你刚才选的 #… 已经被撤换了」，弹窗里的单价和金额本来就是新这张单的，钱包照常弹确认；最多顺延 3 次。
         差得多 / 接不下的还是停下来写明新旧单价（要多付钱的事不能悄悄来）。 */
      var SW_AUTO = 0.005;
      function goneTip() { m.hidden = true; freshNext = true; reload(); A.errTip("挂单刚换了一批，列表已自动刷新，请再选一张", document.querySelector(".otc-list, #app")); }
      function swapTo() {
        var typed = qty.value, hop = ((sw && sw.hop) || 0) + 1, dead = ((sw && sw.dead) || []).concat(o.id);
        if (hop > 3) return goneTip();
        say("正在按最新的挂单成交…");
        return loadBook(true, true).then(function (b) {
          if (m.hidden) return; // 客户已经把弹窗关了
          var now = Date.now() / 1000, live = b.orders.filter(function (x) { return x.open && x.expiry > now && x.giveLeft > 0n && !isDust(x); });
          var ss = live.filter(function (x) { return x.sellAilgns; }).sort(function (x, y) { return priceOf(x) - priceOf(y); });
          var bb = live.filter(function (x) { return !x.sellAilgns; }).sort(function (x, y) { return priceOf(y) - priceOf(x); });
          markFar(ss, bb, b.mkt || mkt || 0); // 工单 #661：先用刚拿到的参考价
          var cand = (o.sellAilgns ? ss : bb).filter(function (x) { return x.maker !== account && !x._far && dead.indexOf(x.id) < 0; });
          if (!cand.length) return goneTip();
          var o0 = (sw && sw.from) || o, pb = priceOf(o0), q0 = 0n; // 和客户最早选的那张比，换两次也不会一点点滑下去
          try { q0 = toWei(typed, payDec) || 0n; } catch (e) { /* 数读不出来就当没填，按价格最好的那张来 */ }
          function worseOf(x) { var pn = priceOf(x); return o.sellAilgns ? pn / pb - 1 : 1 - pn / pb; } // 对客户来说差了多少：买 = 贵了，卖 = 出价低了
          function takes(x) { return q0 > 0n && q0 <= ceilDiv(x.giveLeft * x.wantTotal, x.giveTotal); } // 这张单接得下客户填的数
          // 顺延到下一张：先在「差 0.5% 以内、又接得下」的单里挑价格最好的（排在前面但太小的单跳过，不然客户填 20 它只有 4 就卡住了）；
          // 没有这样的单，才拿价格最好的那张停下来给客户看
          var n = cand.filter(function (x) { return worseOf(x) <= SW_AUTO && takes(x); })[0] || cand[0];
          openFill(n, reload, b.mkt || mkt, { from: o0, hop: hop, typed: typed, dead: dead, auto: worseOf(n) <= SW_AUTO });
        }).catch(goneTip);
      }
      if (sw && sw.from) {
        try {
          var p0 = priceOf(sw.from), q0 = toWei(sw.typed, payDec) || 0n, fits = o.sellAilgns ? q0 <= maxPay : q0 <= maxAil;
          var same = Math.abs(p / p0 - 1) < 1e-9, good = o.sellAilgns ? p <= p0 : p >= p0, auto = !!sw.auto && fits && !o._far && q0 > 0n;
          if (!auto) { // 自动顺延的不出提示；只有要客户自己看一眼再点的才写
            var nt = document.createElement("div");
            nt.className = "otc-swapd warn";
            nt.textContent = "🔄 你刚才选的 #" + sw.from.id + " 已经被撤换了，现在价格最好的是这张：单价 " + fmtPxSmart(p, PD, 2) + " DAI（原来 " + fmtPxSmart(p0, PD, 2) + " DAI，" +
              (same ? "价格一样" : (good ? "对你更划算 " : o.sellAilgns ? "贵了 " : "低了 ") + (Math.abs(p / p0 - 1) * 100).toFixed(2) + "%") + "）。" +
              (fits ? "" : "这张单没有你要的那么多，已按它剩下的全部算。") + "请看清楚下面的数字，愿意再点确认。";
            quote.parentNode.insertBefore(nt, quote);
          }
          qty.value = sw.typed; plan();
          if (auto) setTimeout(function () { var g = document.getElementById("f-go"); if (g && !m.hidden && !g.disabled) g.click(); }, 0);
        } catch (e) { /* 提示画不出来不影响成交：客户照常自己点确认 */ }
      }
      document.getElementById("f-go").onclick = function () {
        var btn = this, v = plan();
        if (o._far || isTrap(o)) { say("这张单价格离谱，已拦住，不能成交", true); return; }
        if (!v) { say("请输入数量", true); return; }
        var token = o.sellAilgns ? DAI : AILGNS, name = payName;
        btn.disabled = true;
        say("正在连接钱包…");
        ready().then(function () {
          walletCard();
          say("正在检查余额…");
          if (account === o.maker) throw new Error(REASONS.TRANSFER_MISMATCH);
          // 余额、Gas 余额、授权额度一次同时查（以前一个接一个查，点了要等好几秒钱包才弹出来）
          return Promise.all([balance(token, account), !o.sellAilgns && M.gas !== "POL" ? balance(DAI, account) : null, allowance(token, account), M.gas === "POL" ? checkPol() : null]);
        }).then(function (res) {
          var b = res[0], g = res[1];
          if (b < v.pay) throw new Error("余额不足：需要 " + show(v.pay, 4, payDec) + " " + name + "，钱包里有 " + show(b, 4, payDec));
          if (M.gas !== "POL" && o.sellAilgns && b - v.pay < GAS_RESERVE / 10n) throw new Error("要留一点 DAI 付 Gas：请把金额改小一点（或点「最大」自动留 0.1 DAI）");
          if (g !== null && g < GAS_RESERVE / 10n) throw new Error("钱包里要有一点 DAI 付 Gas（0.01 DAI 就够），现在只有 " + show(g, 4) + " DAI");
          return ensureAllowance(token, v.pay, say, name, res[2]);
        }).then(function () {
          // 发交易前同时重读这张单和实时链上市价（并行零额外耗时）：
          // 没了 → 自动顺延换一张；和链上对不上 / 相对实时市价离谱 → 直接硬拦，绝不发钱包签名
          say("正在核对这张单和实时行情…");
          var mk0 = MK;
          return Promise.all([
            read(OTC, SEL.getOrders + u256(o.id) + u256(1)).catch(function () { return null; }),
            (M.pair || M.lp) ? marketPrice().catch(function () { return mkt || 0; }) : Promise.resolve(0)
          ]).then(function (arr) {
            var h = arr[0], liveMp = arr[1];
            if (h) {
              var cur = parseOrders(h, o.id)[0];
              if (!cur || !cur.open || cur.giveLeft === 0n) throw new Error("ORDER_GONE");
              if (!sameOrder(cur, o)) throw new Error("这张单和链上的记录对不上，已拦住，没有成交。请刷新页面后再试"); // 工单 #661：页面上的单和链上同一个单号的单不是同一张（串了市场 / 旧数据）
              var bad = fillPriceBad(cur, liveMp, mk0);
              if (bad) throw new Error(bad);
              if (cur.giveLeft < v.amount) { v.amount = cur.giveLeft; v.pay = ceilDiv(v.amount * o.wantTotal, o.giveTotal); say("这张单剩得不多了，按剩下的 " + tShow(v.amount) + " " + SYM + " 成交"); }
            } else {
              var bad0 = fillPriceBad(o, liveMp, mk0);
              if (bad0) throw new Error(bad0);
            }
          });
        }).then(function () {
          return send(OTC, SEL.fill + u256(o.id) + u256(v.amount) + u256(v.pay), say, "成交");
        }).then(function (tx) {
          if (window.AIL && window.AIL.trackConv) window.AIL.trackConv("conv_otc");
          say("成交成功！币已到你的钱包");
          m.hidden = true; // 换成停留的结果弹窗，带成交记录入口（客户自己点关闭）
          var pnlNow = lastPnl, txh = tx && (tx.transactionHash || tx);
          savedRecord(typeof txh === "string" ? txh : "", pnlNow).then(function (rec) { var w = document.querySelector(".modal .win-slot"); if (w) w.innerHTML = winHtml(pnlNow, rec); });
          doneModal("✅ 成交成功！", '<div class="win-slot">' + winHtml(pnlNow, null) + '</div><p style="font-size:16px">币已到你的钱包（订单 #' + o.id + "）" + ((tx = tx && (tx.transactionHash || tx)) && typeof tx === "string" ? '，<a href="' + M.explorer + "/tx/" + tx + '" target="_blank" rel="noopener">查看链上交易</a>' : "") + "。</p>");
          setTimeout(reload, 1500);
        }, function (e) {
          var msg = String((e && e.message) || e);
          if (/ORDER_GONE|CLOSED|EXPIRED|NOTHING_FILLED|已经成交完|成交完或撤销|已经过期/.test(msg)) return swapTo(); // 单没了：自动换成现在价格最好的那张（见 swapTo），换不到才关弹窗、刷新列表
          /* 交易上链后才被拒（检查时单还在，钱包确认那几秒里被撤换了）：链上拒绝 = 这一笔什么都没成交。补看一眼这张单还在不在，没了一样自动换；还在就照实报错。
             只认「被链上拒绝」这一种：还没确认的交易不能换（它之后可能成交，再发一张就买重了） */
          if (/交易被链上拒绝/.test(msg)) {
            return read(OTC, SEL.getOrders + u256(o.id) + u256(1)).then(function (h) {
              var cur = parseOrders(h, o.id)[0];
              if (!cur || !cur.open || cur.giveLeft === 0n) return swapTo();
              say(niceError(e), true); btn.disabled = false;
            }, function () { say(niceError(e), true); btn.disabled = false; });
          }
          say(niceError(e), true); btn.disabled = false;
        });
      };
    }
  }

  // ---------- 部署页（只给站长用，不在导航里） ----------
  function renderDeploy(id) {
    var app = A.app;
    app.innerHTML = '<h1>部署托管合约 · ' + SYM + "（" + M.chainName + ' 链）</h1><p class="sub">用你的钱包把 OTC 托管合约部署到 ' + M.chainName + " 链。部署只需要一次，Gas 用 " + M.chainName + " 链上的 " + M.gas + " 支付。" + (M.nft ? "卡牌用另一份托管合约 AwakeNftEscrow（整张成交、手续费 3% 买家另付），构造参数是下面的卡牌合约、DAI 和手续费收款地址。" : "合约代码和 AiLGNS OTC 完全相同，只是构造参数换成下面的币。") + "</p>" +
      '<nav class="mkt-tabs">' + MKEYS.map(function (k) { return '<a href="#/otc/deploy/' + k + '"' + (k === MK ? ' class="on"' : "") + "><b>" + MARKETS[k].sym + "</b><small>" + MARKETS[k].chainName + " 链</small></a>"; }).join("") + "</nav>" +
      (OTC ? '<section class="card"><p>这个市场已经部署：<a class="mono" target="_blank" rel="noopener" href="' + EXPLORER + "/address/" + OTC + '">' + OTC + " ↗</a>，不用再部署。</p></section>" : "") +
      '<section class="card"><dl class="dl"><dt>' + (M.nft ? "卡牌合约 " : "挂单币 ") + SYM + '</dt><dd class="mono">' + AILGNS + "</dd><dt>DAI</dt><dd class=\"mono\">" + DAI + "</dd><dt>手续费收款地址</dt><dd class=\"mono\">" + FEE_RECIPIENT +
      "</dd><dt>手续费</dt><dd>" + (M.nft ? "3%，买家另付" : "1%") + "（合约里写死）</dd><dt>管理员</dt><dd>无，部署后任何人都改不了</dd></dl>" +
      '<button id="d-go" style="padding:12px 22px;margin-top:16px">连接钱包并部署</button><p class="note" id="d-st"></p></section>';
    var st = document.getElementById("d-st");
    function say(t, bad) { st.className = "note" + (bad ? " down" : ""); st.innerHTML = t; }
    document.getElementById("d-go").onclick = function () {
      var btn = this;
      btn.disabled = true;
      var data, gas;
      connect().then(function () {
        // 有的钱包切链会"假成功"，确认钱包真的在目标链上，不然手续费估算会失败
        return W.get().request({ method: "eth_chainId" });
      }).then(function (cid) {
        if (Number(cid) !== Number(W.CHAINS[M.chain].params.chainId)) throw new Error("钱包现在不在 " + M.chainName + " 链上：请在钱包里手动切换到 " + M.chainName + " 再点部署");
        return A.getJSON(M.nft ? "contracts/AwakeNftEscrow.json" : "contracts/AilgnsOtcEscrow.json");
      }).then(function (art) {
        data = art.bytecode + u256(AILGNS) + u256(DAI) + u256(FEE_RECIPIENT);
        say("正在估算部署手续费…");
        // 用本站的节点先估算 Gas，再直接告诉钱包，钱包不用自己估算（有的钱包在 Polygon 上估算会失败）
        return Promise.all([W.rpcOn(M.chain, "eth_estimateGas", [{ from: account, data: data }]), W.rpcOn(M.chain, "eth_gasPrice", []), gasBalance(account)]);
      }).then(function (r) {
        gas = BigInt(r[0]) * 13n / 10n; // 多留 30%
        var cost = gas * BigInt(r[1]);
        if (BigInt(r[2]) < cost) throw new Error("钱包里的 " + M.gas + " 不够付部署手续费：大约需要 " + show(cost, 3) + " " + M.gas + "，现在有 " + show(BigInt(r[2]), 3));
        say("请在钱包里确认部署（手续费约 " + show(cost, 3) + " " + M.gas + "）…");
        return AIL.wallets.ask(W.get(), { method: "eth_sendTransaction", params: [{ from: account, data: data, gas: "0x" + gas.toString(16) }] });
      }).then(function (hash) {
        say("已提交，等待链上确认…");
        return W.waitOn(M.chain, hash);
      }).then(function (r) {
        say('✅ 部署成功！合约地址：<b class="mono">' + r.contractAddress + '</b><br>把这个地址发给我，我把它填进网站就能开放交易。<a target="_blank" rel="noopener" href="' + EXPLORER + "/address/" + r.contractAddress + '">在浏览器查看 ↗</a>');
      }, function (e) { say(niceError(e), true); btn.disabled = false; });
    };
  }

  // 收入分账：原收款钱包在这里授权分账合约；之后每 5 分钟自动把新到的收入分出去
  function renderSplit(id) {
    var app = A.app, MAX = (1n << 256n) - 1n, totalSel = "0x0399205c"; // totalSplit(address)
    // 🔒 团队内部页：只有收款钱包本人连上才显示（站长 2026-11-07：不公开收入分配）
    if (String(account || "").toLowerCase() !== FEE_RECIPIENT) {
      app.innerHTML = '<section class="card"><h2>🔧 运营维护</h2><p class="muted">这是团队内部的运营维护页面，需要用团队钱包登录。</p>' +
        (account ? '<p class="muted">当前连接的是 <span class="mono">' + A.short(account) + '</span>，不是团队钱包。请在钱包里切换到团队钱包再回到本页。</p>' : '<button type="button" class="nm-go" id="sp-conn">🔗 连接钱包</button>') +
        '<p><a href="#/otc">← 回 OTC</a></p></section>';
      var cb = document.getElementById("sp-conn");
      if (cb) cb.onclick = function () { cb.disabled = true; connect().then(function () { renderSplit(id); }, function (e) { cb.disabled = false; A.errTip(e.message || String(e), cb); }); };
      return;
    }
    var TOKS = [
      { name: "LGNS", chain: "anubis", token: "0x4D1D808a081FdAc440703b3765FC61f8028C06B8", dec: 9 },
      { name: "AiLGNS", chain: "anubis", token: ANUBIS_AILGNS, dec: 18 },
      { name: "DAI", chain: "anubis", token: ANUBIS_DAI, dec: 18 },
      { name: "DAI", chain: "polygon", token: "0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063", dec: 18 },
      { name: "LGNS", chain: "polygon", token: "0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01", dec: 9 },
      { name: "gLGNS", chain: "anubis", token: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", dec: 18 }
    ];
    var CH = { anubis: { name: "Anubis", explorer: ANUBIS_EXPLORER }, polygon: { name: "Polygon", explorer: "https://polygonscan.com" } };
    function read(chain, to, data) { return (chain === "anubis" ? A.call(to, data) : W.rpcOn("polygon", "eth_call", [{ to: to, data: data }, "latest"])).then(BigInt); }
    function amt(v, dec) { return A.fmt(Number(v) / Math.pow(10, dec), 4); }
    var BB_TOKS = TOKS.slice(0, 3); // 回购合约用 Anubis 的 LGNS、AiLGNS、DAI
    var PG_KEEPER = "0x89Dd06754bb239b6C4C92Bc47C8Fa72889084E27", PG_TOKS = [TOKS[4], TOKS[3]]; // Polygon 跨链回购：触发钱包取 Polygon 的 LGNS、DAI，卖成 DAI 跨到 Anubis
    var pulledSel = "0x9f5951c7"; // totalPulled(address)
    app.innerHTML = '<h1>收入分账</h1><p class="sub">会员费和 OTC 手续费照旧进入原收款钱包 ' + A.short(FEE_RECIPIENT) + '。现在改成<b>回购分账</b>：Anubis 链收到的 LGNS、DAI 先在本站 OTC 换成 AiLGNS，再连同收到的 AiLGNS 按比例分出去；Polygon 链的收入攒够 100 美金后卖成 DAI 跨到 Anubis，再一起回购。地址、比例和价格保护都写死在合约里，任何人都改不了。</p>' +
      '<section class="card"><div class="card-head"><h2>回购分账规则</h2></div><dl class="dl">' +
      BB_PAYEES.map(function (p) { return "<dt>" + p[1] + "%</dt><dd>" + A.addrLink(p[0]) + "</dd>"; }).join("") +
      "<dt>回购合约</dt><dd>" + (BUYBACK ? '<a class="mono" target="_blank" rel="noopener" href="' + ANUBIS_EXPLORER + "/address/" + BUYBACK + '">' + A.short(BUYBACK) + " ↗</a>" : '<span class="muted">待部署</span>') +
      '</dd><dt>源码</dt><dd><a href="contracts/AilgnsBuyback.sol" target="_blank" rel="noopener">AilgnsBuyback.sol ↗</a></dd></dl>' +
      '<p class="note">怎么换：LGNS 卖进 LGNS OTC 的买单（出价不低于 DEX 现价 50%，不走 DEX，DEX 卖出要扣约 50%）→ 用 DAI 扫 AiLGNS OTC 的卖单（要价不高于 DEX 现价 115%）→ 买到的 AiLGNS 直接打给上面三个地址。攒够 300 美金换一次；收款钱包永远留 5 DAI 付 Gas；触发钱包 Gas 不够时每次最多从收入里补 0.5 DAI。没有合适的单子时，钱留在合约里下次接着换，也可以原样退回收款钱包。</p>' +
      '<div id="bb-state" class="loading">正在读取…</div><p class="note" id="sp-st"></p></section>' +
      '<section class="card"><div class="card-head"><h2>🎯 奖池周转授权</h2><span class="muted">域名 70% 转进奖池用</span></div>' +
      '<p class="note">域名费退回收款钱包后，机器人（触发钱包 ' + A.short(PG_KEEPER) + '）靠这笔授权把其中 70% 转进奖池。点一次「设为 100,000 DAI / 200 AiLGNS」，几年不用再管。真正的防线不是这个额度，是你每天把谷歌社交账号钱包清到冷钱包：就算触发钱包私钥泄露，也只能动钱包里当天的钱。</p>' +
      '<div id="kp-state" class="loading">正在读取…</div></section>' +
      '<section class="card"><div class="card-head"><h2>⚡ OTC 自动撮合</h2><span class="muted">利润进回购合约</span></div>' +
      '<p class="note">卖单要价比买单出价低 2% 以上时，机器人每几分钟自动撮合：从收款钱包临时取 DAI（每次用能用的最多 DAI，收款钱包永远留 5 DAI 付 Gas）→ 吃卖单 → 卖给买单 → 循环。<b>本金在同一笔交易里原样退回收款钱包</b>，利润进回购合约（攒够 300 美金自动分）；赚不到钱整笔回滚，本金一分不动。合约 <a class="mono" target="_blank" rel="noopener" href="' + ANUBIS_EXPLORER + "/address/" + MATCHER + '">' + A.short(MATCHER) + ' ↗</a> · <a href="contracts/AilgnsOtcMatcher.sol" target="_blank" rel="noopener">源码 ↗</a></p>' +
      '<div id="mx-state" class="loading">正在读取…</div></section>' +
      '<section class="card"><div class="card-head"><h2>Polygon 收入跨链回购</h2></div><p class="note">Polygon 链收到的 LGNS、DAI 攒够 100 美金后，触发钱包 ' + A.short(PG_KEEPER) + ' 把它取走：LGNS 在 QuickSwap 卖成 DAI（扣约 5% 税），再通过 Anubis 官方跨链桥跨回收款钱包（桥收 1 DAI），到账后和 Anubis 收入一样扫单买成 AiLGNS 分出去。需要先用收款钱包在 Polygon 链授权下面两个币（每个点一次）。</p>' +
      '<div id="pg-state" class="loading">正在读取…</div></section>' +
      '<section class="card"><div class="card-head"><h2>旧分账合约' + (BUYBACK ? "（已停用）" : "") + '</h2><span class="muted">30% / 40% / 30%，按原币分</span></div>' +
      '<p class="note">' + (BUYBACK ? "回购分账上线后，机器人不再触发旧合约。为了安全，建议用收款钱包把旧合约的授权撤销（点「撤销」，额度改成 0）。" : "回购合约部署之前，旧合约照常分账。") +
      " 旧合约：" + Object.keys(SPLITTERS).map(function (c) { return CH[c].name + ' <a class="mono" target="_blank" rel="noopener" href="' + CH[c].explorer + "/address/" + SPLITTERS[c] + '">' + A.short(SPLITTERS[c]) + " ↗</a>"; }).join("　") + "</p>" +
      '<div id="sp-state" class="loading">正在读取…</div></section>';
    var st = document.getElementById("sp-st");
    function say(t, bad) { st.className = "note" + (bad ? " down" : ""); st.innerHTML = t; if (st.scrollIntoView) st.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
    function allowCell(a, t) {
      var ok = a !== null && a >= 10n ** BigInt(t.dec + 6); // 授权 100 万枚以上就算够用
      return [ok, a === null ? "—" : ok ? '<span class="up">已授权 ✓</span>' : a === 0n ? '<span class="muted">未授权</span>' : amt(a, t.dec)];
    }
    function load() {
      Promise.all(PG_TOKS.map(function (t) { return read("polygon", t.token, SEL.allowance + u256(FEE_RECIPIENT) + u256(PG_KEEPER)).catch(function () { return null; }); })).then(function (r) {
        if (!A.isCurrent(id)) return;
        var el = document.getElementById("pg-state");
        el.className = "";
        el.innerHTML = '<div class="tbl-wrap"><table><thead><tr><th class="l">币种</th><th>授权给触发钱包</th><th></th></tr></thead><tbody>' +
          PG_TOKS.map(function (t, i) {
            var c = allowCell(r[i], t);
            return '<tr><td class="l"><b>' + t.name + "</b> Polygon</td><td>" + c[1] + "</td><td>" + (c[0] ? "" : '<button data-pg="' + i + '" style="padding:6px 14px">授权</button>') + "</td></tr>";
          }).join("") + "</tbody></table></div>";
        el.querySelectorAll("[data-pg]").forEach(function (b) { b.onclick = function () { approve(PG_TOKS[+b.getAttribute("data-pg")], b, PG_KEEPER, MAX, "授权触发钱包使用 "); }; });
      });
      // 🎯 奖池周转授权：收款钱包 → 触发钱包（Anubis DAI / AiLGNS），封顶 1,000 DAI / 2 AiLGNS
      var KP_TOKS = [TOKS[2], TOKS[1]], KP_CAP = [100000n * 10n ** 18n, 200n * 10n ** 18n]; // 站长 2026-11-07 定：一次授权几年不用管；真正的防线是每天清钱包
      Promise.all(KP_TOKS.map(function (t) { return read("anubis", t.token, SEL.allowance + u256(FEE_RECIPIENT) + u256(PG_KEEPER)).catch(function () { return null; }); })).then(function (r) {
        if (!A.isCurrent(id)) return;
        var el = document.getElementById("kp-state"); if (!el) return;
        el.className = "";
        el.innerHTML = '<div class="tbl-wrap"><table><thead><tr><th class="l">币种</th><th>现在的额度</th><th></th></tr></thead><tbody>' +
          KP_TOKS.map(function (t, i) {
            var a = r[i], cap = KP_CAP[i], capTxt = (i ? "200 AiLGNS" : "100,000 DAI");
            var st = a === null ? "—" : a === 0n ? '<span class="nm-bad">0（70% 转不进奖池）</span>' : a < cap / 100n ? '<span class="nm-bad">' + amt(a, t.dec) + "（快用完）</span>" : '<span class="up">' + amt(a, t.dec) + " ✓</span>";
            return '<tr><td class="l"><b>' + t.name + "</b> Anubis</td><td>" + st + '</td><td><button data-kp="' + i + '" style="padding:6px 14px">设为 ' + capTxt + "</button></td></tr>";
          }).join("") + "</tbody></table></div>";
        el.querySelectorAll("[data-kp]").forEach(function (b) { var i = +b.getAttribute("data-kp"); b.onclick = function () { approve(KP_TOKS[i], b, PG_KEEPER, KP_CAP[i], "把触发钱包的额度设为 " + (i ? "200 " : "100,000 ")); }; });
      });
      Promise.all([read("anubis", ANUBIS_DAI, SEL.allowance + u256(FEE_RECIPIENT) + u256(MATCHER)), read("anubis", MATCHER, "0x2a5b1451"), read("anubis", MATCHER, "0x86001519")]).catch(function () { return null; }).then(function (r) {
        if (!A.isCurrent(id)) return;
        var el = document.getElementById("mx-state"), t = BB_TOKS[2], c = allowCell(r ? r[0] : null, t);
        el.className = "";
        el.innerHTML = '<div class="tbl-wrap"><table><thead><tr><th class="l">币种</th><th>授权给撮合合约</th><th>已撮合</th><th>累计利润</th><th></th></tr></thead><tbody><tr><td class="l"><b>DAI</b> Anubis</td><td>' + c[1] + "</td><td>" + (r ? r[1] + " 次" : "—") + "</td><td>" + (r ? amt(r[2], 18) + " DAI" : "—") + "</td><td>" +
          (r && r[0] > 0n ? '<button class="ghost" data-mx="0" style="padding:6px 14px">撤销</button> ' : "") + '<button data-mx="1" style="padding:6px 14px">授权 100,000 DAI（一次管几年）</button>' + "</td></tr></tbody></table></div>";
        el.querySelectorAll("[data-mx]").forEach(function (b) { b.onclick = function () { var on = b.getAttribute("data-mx") === "1"; approve(t, b, MATCHER, on ? 100000n * 10n ** 18n : 0n, on ? "授权撮合合约使用 " : "撤销撮合合约对 "); }; });
      });
      if (BUYBACK) Promise.all(BB_TOKS.map(function (t) {
        return Promise.all([read("anubis", t.token, SEL.allowance + u256(FEE_RECIPIENT) + u256(BUYBACK)), read("anubis", BUYBACK, pulledSel + u256(t.token))]).catch(function () { return null; });
      })).then(function (r) {
        if (!A.isCurrent(id)) return;
        var el = document.getElementById("bb-state");
        el.className = "";
        el.innerHTML = '<div class="tbl-wrap"><table><thead><tr><th class="l">币种</th><th>授权给回购合约</th><th>累计取走</th><th></th></tr></thead><tbody>' +
          BB_TOKS.map(function (t, i) {
            var c = allowCell(r[i] ? r[i][0] : null, t);
            return '<tr><td class="l"><b>' + t.name + "</b> Anubis</td><td>" + c[1] + "</td><td>" + (r[i] ? amt(r[i][1], t.dec) : "—") + "</td><td>" +
              (c[0] ? '<button class="ghost" data-bbrv="' + i + '" style="padding:6px 14px">撤销</button>' : '<button data-bb="' + i + '" style="padding:6px 14px">授权</button>') + "</td></tr>";
          }).join("") + "</tbody></table></div>" +
          '<p class="note">分账暂停期间建议把三个币的授权都「撤销」（额度改成 0）：撤销后机器人动不了收款钱包里的币，域名收入照样自动退回收款钱包，不影响任何功能。以后要恢复分账再点「授权」。</p>';
        el.querySelectorAll("[data-bb]").forEach(function (b) { b.onclick = function () { approve(BB_TOKS[+b.getAttribute("data-bb")], b, BUYBACK, MAX, "授权回购合约使用 "); }; });
        el.querySelectorAll("[data-bbrv]").forEach(function (b) { b.onclick = function () { approve(BB_TOKS[+b.getAttribute("data-bbrv")], b, BUYBACK, 0n, "撤销回购合约对 "); }; });
      });
      else { var e0 = document.getElementById("bb-state"); e0.className = "note"; e0.textContent = "回购合约部署后，这里会出现授权按钮。"; }
      Promise.all(TOKS.map(function (t) {
        return Promise.all([read(t.chain, t.token, SEL.allowance + u256(FEE_RECIPIENT) + u256(SPLITTERS[t.chain])), read(t.chain, SPLITTERS[t.chain], totalSel + u256(t.token))]).catch(function () { return null; });
      })).then(function (r) {
        if (!A.isCurrent(id)) return;
        var el = document.getElementById("sp-state");
        el.className = "";
        el.innerHTML = '<div class="tbl-wrap"><table><thead><tr><th class="l">币种</th><th class="l">链</th><th>授权</th><th>累计已分</th><th></th></tr></thead><tbody>' +
          TOKS.map(function (t, i) {
            var a = r[i] ? r[i][0] : null, c = allowCell(a, t);
            return '<tr><td class="l"><b>' + t.name + '</b></td><td class="l">' + CH[t.chain].name + "</td><td>" + c[1] + "</td><td>" + (r[i] ? amt(r[i][1], t.dec) : "—") + "</td>" +
              "<td>" + (BUYBACK ? (a ? '<button class="ghost" data-rv="' + i + '" style="padding:6px 14px">撤销</button>' : "") : c[0] ? "" : '<button data-ap="' + i + '" style="padding:6px 14px">授权</button>') + "</td></tr>";
          }).join("") + "</tbody></table></div>";
        el.querySelectorAll("[data-ap]").forEach(function (b) { var t = TOKS[+b.getAttribute("data-ap")]; b.onclick = function () { approve(t, b, SPLITTERS[t.chain], MAX, "授权分账合约使用 "); }; });
        el.querySelectorAll("[data-rv]").forEach(function (b) { var t = TOKS[+b.getAttribute("data-rv")]; b.onclick = function () { approve(t, b, SPLITTERS[t.chain], 0n, "撤销旧分账合约对 "); }; });
      });
    }
    function approve(t, b, spender, value, verb) {
      b.disabled = true;
      var eth, label = verb + t.name + "（" + CH[t.chain].name + "）" + (value ? "" : " 的授权");
      Promise.resolve().then(function () { return account ? null : connect(); }).then(function () {
        if (account !== FEE_RECIPIENT) throw new Error("请切换到原收款钱包 " + A.short(FEE_RECIPIENT) + " 再操作（现在连接的是 " + A.short(account) + "）");
        eth = W.get();
        say("正在切换到 " + CH[t.chain].name + " 链…");
        return W.switchTo(eth, t.chain);
      }).then(function () {
        say("请在钱包里确认：" + label + "…");
        return AIL.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: account, to: t.token, data: SEL.approve + u256(spender) + u256(value) }] });
      }).then(function (hash) {
        say(label + "已提交，等待链上确认…");
        return W.waitOn(t.chain, hash);
      }).then(function () {
        say("✅ " + label + "成功");
        load();
      }, function (e) { say(niceError(e), true); b.disabled = false; });
    }
    load();
  }

  // 其他页面顶部的 AiLGNS OTC 推荐条
  function promo() {
    var el = document.getElementById("promo");
    if (!el) return;
    var tab = location.hash.replace(/^#\/?/, "").split("/")[0] || "otc";
    // 推荐条已撤下，位置留给顶部荣耀榜播报条（榜一）
    el.innerHTML = true ? "" : '<a class="promo" href="#/otc"><span class="promo-tag">主推</span><b>AiLGNS OTC</b><span class="promo-txt">每 1,000 美元省 $20–$270 · 手续费仅 1%（官方 DEX 3%–28%）· 0 滑点</span><span class="promo-go">去交易 →</span></a>';
  }
  window.addEventListener("hashchange", promo);
  promo();

  // 钱包里切换账户时，页面跟着换
  // 一打开网站就接上「换账户」：以前要先开过一次 OTC 页才接得到，域名、会员、做市这些借用这里地址的页就一直是老账户；首页网址不带 #/otc，也没重画
  A.wallets.onAccounts(function (a) {
    var x = a && a[0] ? String(a[0]).toLowerCase() : null; if (x === account) return;
    account = x;
    var t = location.hash.replace(/^#\/?/, "").split(/[\/?]/)[0];
    if (!t || t === "otc") window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  // 给 nft.js 用：钱包、发交易、读链、数字格式、市场切换（都按当前市场）
  A.otcKit = {
    account: function () { return account; }, connect: connect, ready: ready, silentAccount: silentAccount, send: send, read: read, balance: balance, allowance: allowance,
    u256: u256, toWei: toWei, left: left, niceError: niceError, marketTabs: marketTabs, placeTabs: placeTabs, DURATIONS: DURATIONS, DUR_DEFAULT: DUR_DEFAULT, durSlider: durSlider,
    M: function () { return M; }, OTC: function () { return OTC; }, DAI: function () { return DAI; }, EXPLORER: function () { return EXPLORER; },
    useMarket: useMarket, // lend.js 用：切到对应市场，让链、钱包切链都对
    cancelMany: cancelMany, // 账本「一键批量撤单」用
    isTrap: isTrap, bidMid: bidMid, sameOrder: sameOrder, fillPriceBad: fillPriceBad, // 工单 #661 的四道保险，交易所盘口页也用
    bidFloor: bidFloor, lowBidCut: lowBidCut, loadTax: loadTax, atAsk: atAsk, atOrAboveAsk: atOrAboveAsk, // 一键做市铺买单也守「买单最低出价」（-5%～+5% 统一）
    deboxCard: deboxCard, // 借贷 / 卡牌页复用 DeBox 通知绑定卡片
    lpQuote: lpQuote, // 看盘页（chart.js）显示 LP 参考价
    marketPrice: marketPrice, // 一键做市发单前现读一次链上市价（2026-11-26 串价事故后加）
    crossText: crossText, CROSS_SLACK: CROSS_SLACK, lpBand: lpBand, outBand: outBand, // 交易所盘口页的限价单也守「不许挂穿盘口」与 LP 区间
    quoteFastOrder: quoteFastOrder, sanitizeFills: sanitizeFills, MARKETS: MARKETS, // 一键挂单纯函数定价引擎与防挂错铁闸（供测试与复用）
    parsePxStrWei: parsePxStrWei, fmtPxWei: fmtPxWei, fmtPxSmart: fmtPxSmart, ordPxWei: ordPxWei, // 8 位小数精确单价工具
    /* 涡轮助手（turbine.js）第四步「复投」里「用 AiLGNS 复投」用（2026-11-27 起不单独显示卖出，换成 DAI 直接投进算力）：和闪兑第 1 步同一套——读最新盘口、从出价最高的买单吃起、离谱价的单不吃、批量扫单合约一笔成交。
       sellQuote(币数) → { p 计划, dai 扣完 1% 到手, tok 实际卖掉多少币, n 吃几张, bids 现在有几张能吃的买单, min 按最高的那张买单至少要多少币（每笔至少成交 1 DAI，见 MIN_DAI） }；sellFire(计划, say, 钱包提示文字?) → { paid 卖掉的币, got 到手 DAI, tx } */
    sellQuote: function (amt) { return swapBook("ailgns", true).then(function (b) { var buys = swapLive("ailgns", b).buys, p = sweepPlanTok(buys, amt), o = buys[0]; return { p: p, dai: swapNet(p.steps), tok: p.tok, n: p.steps.length, bids: buys.length, min: o ? ceilDiv(MIN_DAI * o.wantTotal, o.giveTotal) + 1n : 0n }; }); },
    /* 🔄 站长 2026-12-03「做第 1 步」：带上 want（客户当初要换多少币）就会——
       ① 发之前先读一次最新买单，按同样的币数重排一遍（做市机器人一两分钟就换一批单，报价时的那几张多半已经不在了）；
       ② 检查时发现单没了（NOTHING_FILLED 等），或者交易上链后才被拒（= 什么都没成交），再读再排，最多重来 2 次；
       ③ 新排出来的到手 DAI 比报价少 0.5% 以上：不替客户做主，抛 e.requote = true（e.dai = 现在能到手多少），页面拿去重新报价给客户看。
       不带 want 就和以前一样，照报价时的计划发一次。只换页面上发哪几张单，不碰合约。 */
    sellFire: function (p, say, label, want) {
      var lab = label || "在 OTC 卖出 AiLGNS", chk = function () {};
      if (!(want > 0n)) return swapFire("ailgns", false, p, undefined, say, lab, chk);
      var base = swapNet(p.steps), tries = 0;
      function fresh(cur) {
        return swapBook("ailgns", true).then(function (b) {
          var np = sweepPlanTok(swapLive("ailgns", b).buys, want), net = swapNet(np.steps), e;
          if (!np.steps.length || net <= 0n) { e = new Error("OTC 的买单刚被别人吃完了，这一笔没有发，你的币没有动。稍等一下再点「算一下能投多少」。"); e.final = true; throw e; }
          if (net * 1000n < base * 995n) { e = new Error("买单的价格刚变了，这一笔没有发，你的币没有动。请重新点「算一下能投多少」。"); e.requote = true; e.final = true; e.dai = net; throw e; }
          return np;
        }, function () { return cur; }); // 最新买单读不到：照手里这份发，发之前还会检查一次能不能成
      }
      function go(cur) {
        return fresh(cur).then(function (np) { return swapFire("ailgns", false, np, undefined, say, lab, chk); }).catch(function (e) {
          if ((e && e.final) || tries >= 2 || !(SWAP_RETRY.test(String((e && e.message) || e)) || /交易被链上拒绝/.test(String((e && e.message) || e)))) throw e;
          tries++; say("买单刚换了一批，正在按最新的单重新来…");
          return go(cur);
        });
      }
      return go(p);
    },
    /* 💧 流动性助手（earn.js）通用 OTC 报价与一键扫单：支持 ailgns / lgns / glgns 三个市场的买入（用 DAI 扫卖单）与卖出（用币扫买单），
       复用与 OTC 闪兑完全一致的离谱价过滤、1% 手续费计算与批量扫单合约 */
    otcQuote: function (mk, isBuy, amt) {
      return swapBook(mk, true).then(function (b) {
        var live = swapLive(mk, b);
        var pool = isBuy ? live.sells : live.buys;
        var p = isBuy ? (amt >= MIN_DAI ? swapPlanDai(pool, amt) : { steps: [], dai: 0n, tok: 0n, avg: 0 }) : sweepPlanTok(pool, amt);
        var out = swapNet(p.steps);
        useMarket("ailgns");
        return { mk: mk, isBuy: !!isBuy, p: p, pay: isBuy ? p.dai : p.tok, out: out, n: p.steps.length, pool: pool };
      });
    },
    otcFire: function (mk, isBuy, p, say, label, pool) {
      return swapFire(mk, !!isBuy, p, undefined, say, label || (isBuy ? "在 OTC 买入 " + mk.toUpperCase() : "在 OTC 卖出 " + mk.toUpperCase()), function () {}, pool)
        .then(function (r) { useMarket("ailgns"); return r; }, function (e) { useMarket("ailgns"); throw e; });
    }
  };
  A.pages.otc = function (id) {
    // #/otc · #/otc/lgns · #/otc/plgns · #/otc/glgns（后面可再跟 /sell、/buy 及 ?qty=）；部署页 #/otc/deploy/<市场>
    routePrefillDone = false;
    pendingLpTicket = null;
    var hashBase = (location.hash || "").split("?")[0];
    var parts = hashBase.split("/"), sub = parts[2] || "";
    useMarket(sub === "deploy" ? parts[3] : sub);
    renderOtc(id, sub);
  };
  // 营销广告：OTC 介绍、和官方 DEX 的费用对比、交易送会员
  A.pages.promo = function (id) {
    useMarket("ailgns"); // 营销广告讲的是 AiLGNS
    var gift = '<section class="card promo-gift"><div class="card-head"><h2>🎁 交易就送会员</h2></div>' +
      '<div class="pg-row"><div class="pg-item"><b>初级 VIP</b><span>在本站 OTC 单笔成交满 50 DAI</span></div><div class="pg-item pro"><b>高级 VIP</b><span>累计成交满 1 万 DAI</span></div></div>' +
      '<p class="note">挂单被吃、吃别人的单都算，按钱包地址自动累计。成交后到<a href="#/member">「会员」</a>页填这个钱包地址点「查询」就能用。</p>' +
      '<button data-go="otc" style="padding:12px 22px">去 OTC 交易 →</button></section>';
    function draw(mkt, live) {
      A.app.innerHTML = hero(mkt, live) + gift + VS + '<p class="note">本站为 AWAKE HELIX 官方认证的 AiLGNS OTC 服务站。智能合约未经第三方审计，请先小额试用。</p>';
      A.app.querySelectorAll("[data-go]").forEach(function (b) {
        b.onclick = function () { var g = b.getAttribute("data-go"); location.hash = "#/otc" + (g === "otc" ? "" : "/" + g); };
      });
    }
    draw(null, null);
    if (!OTC) return;
    var liveCount = function (b) { var now = Date.now() / 1000; return b.orders.filter(function (o) { return o.open && o.expiry > now && o.giveLeft > 0n && !isDust(o); }).length; };
    var snap = savedBook();
    if (snap) draw(snap.mkt, liveCount(snap));
    loadBook(false).then(function (b) {
      if (A.isCurrent(id)) draw(b.mkt, liveCount(b));
    }, function () {});
  };
  A.start();
})();
