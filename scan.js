// AiLGNS 账本（2026-11-05 起）：只服务本站的中文链上记录。搜域名 / 地址 / 交易哈希，每一笔翻译成一句人话（买入、卖出、挂单、注册、借贷、转账…）
// 链上数据借用 Anubis 官方浏览器（Blockscout）的公开接口；区块、Gas、日志这些统统不显示
(function () {
  "use strict";

  var A = window.AIL, W = A.wallet;
  var WEB = "https://browser.anubispace.org";
  var NAMES = { ailgns: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", lgns: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3" };
  var SEL = { resolve: "0x461a4478", nameOf: "0xf5c57382", idOf: "0x5fd846f2", expires: "0xcb52c823", ownerOf: "0x6352211e" };
  var METHODS = { // 常见方法的中文名（我们的合约没在官方浏览器开源验证，它显示不出名字）
    "0xd868a84f": "注册域名", "0x26e43e37": "续费域名", "0x38e74feb": "设主名字", "0xeba36dbd": "改指向", "0xa9059cbb": "转账", "0x095ea7b3": "授权",
    "0x23b872dd": "转移", "0xca690ea2": "挂单卖", "0xd6febde8": "买", "0x40e58ee5": "撤单", "0x833f43c2": "自动补 Gas", "0x25d20a62": "域名一键扫单",
    "0xc824bdee": "LP 拼车批量直发（V2 防重）", "0x4885b254": "LP 拼车批量直发"
  };
  /* ❌ 失败的交易：把原因翻成大白话（站长待办 2026-11-26「客户看到『失败』不知道为什么」）
     官方浏览器大多不给失败原因（revert_reason 是空的），所以自己查：用「这笔交易前一个区块」的链上状态把同一笔交易再模拟一遍（eth_call），
     合约会报出同样的错误码（比如 CLOSED），再查下面这张表翻成中文。表里的错误码来自本站全部合约（contracts/*.sol）+ DEX 池子 / 代币常见的报错。
     模拟出来没报错（多半是同一个区块里别人先动了），或者节点查不到，就照实说「查不出具体原因」，不瞎猜 */
  var WHY = {
    CLOSED: "这张单已经成交完或被挂单人撤掉了，你晚了一步",
    EXPIRED: "已经过期了（单子到期，或者交易等太久超时）",
    EXPIRED_OR_NONE: "这个域名已经过期或不存在",
    NO_ORDER: "找不到这张单",
    BAD_AMOUNT: "数量不对：比这张单剩下的还多，或者是 0",
    PRICE_CHANGED: "价格变了：提交时的价格和成交时对不上，为了保护你自动取消了，刷新后按新价格再来",
    NOT_MAKER: "只有挂单的人自己才能撤这张单",
    OWN_ORDER: "不能买自己挂的单",
    OWN_LOAN: "不能接自己发的借贷单",
    NOT_OPEN: "这张借贷单已经被别人接走或撤掉了",
    NOT_ACTIVE: "这笔借款已经还清或已经结束了",
    NOT_DUE: "还没到期，现在还不能执行",
    NOT_OFFER: "这张单的类型不对（不是放贷单）",
    NOT_REQUEST: "这张单的类型不对（不是借款单）",
    NOT_SELL_ORDER: "这张单不是卖单",
    NOT_BID: "这张单不是买单",
    NO_LOAN: "找不到这笔借贷",
    TAKEN: "这个名字已经被别人注册了",
    BAD_NAME: "名字格式不对（只能用规定的字符和长度）",
    BAD_YEARS: "年数不对（超出能注册 / 续费的年限）",
    NOT_RENEWABLE: "这个域名已经过了宽限期或不存在，不能续费",
    TOO_LONG: "续费年数太多，超过了上限",
    NOT_OWNER: "你不是这个的主人，不能操作",
    NOT_YOURS: "这个域名现在不归你，或者已经过期",
    NOT_ALLOWED: "没有权限做这个操作",
    NOT_WHITELISTED: "这个地址不在自动补 Gas 白名单里",
    BAL_SUFFICIENT: "这个机器人钱包 Gas 余额充足，不需要补气",
    DAILY_CAP_EXCEEDED: "今天的自动补 Gas 累计已达 150 DAI 上限",
    SOURCE_LOW: "收款钱包剩余 DAI 不足保底 10 DAI，暂不扣款",
    NO_ALLOWANCE: "收款钱包尚未给自动补 Gas 合约授权额度",
    AMOUNT_TOO_SMALL: "本次可补 Gas 低于 1 DAI 最低门槛",
    WRONG_FROM: "转出的地址不对（它已经不在这个钱包里了）",
    UNSAFE_RECEIVER: "收的那个合约不能接收域名",
    NONE: "这个域名不存在",
    PAY_FAILED: "付款没成功：钱包里的币不够，或者给合约的授权额度不够",
    NO_PRICE: "读不到这个币的价格（池子是空的）",
    BAD_TOKEN: "不支持用这个币",
    ZERO_AMOUNT: "数量是 0",
    ZERO_PRICE: "价格是 0",
    BAD_DURATION: "挂单时长不对（太短或太长）",
    BAD_TERM: "借款期限不对（太短或太长）",
    REPAY_LT_PRINCIPAL: "还款金额不能比借款少",
    TOO_MANY_ORDERS: "一次处理的单子太多了",
    BAD_ORDERS: "一次选的单子太多或数据对不上",
    NOTHING_FILLED: "一张都没买到：选中的单子都已经被别人买走或撤掉了",
    TOO_FEW_FILLED: "选中的域名挂单都已被别人买走、撤单或价格变动，已自动取消且没有扣钱",
    DEADLINE_EXPIRED: "交易确认超时，为保护你的价格已自动取消，请重新发起",
    BAD_MARKET: "不支持的市场合约地址",
    BAD_ARGS: "一次选中的域名数量超出限制（最多 20 个）或参数有误",
    BAD_MIN_GOT: "最少成交数量设置不对",
    DAI_CALL_FAILED: "DAI 扣款失败：钱包里的 DAI 不够，或给扫单合约的授权额度不够",
    DAI_PULL_MISMATCH: "DAI 到账数量对不上，已自动取消",
    NFT_NOT_DELIVERED: "域名未能成功转入你的钱包，已自动取消",
    DAI_LEFT_IN_ROUTER: "扫单结算金额异常，已自动取消且没有扣钱",
    ORDER_ALREADY_PAID: "这笔订单链上已发放过，防重合约已自动拦截禁止重复付款",
    NO_TOKEN_CODE: "代币合约地址无效",
    BAD_LEN: "批量发放参数数量对不上或超出单批上限",
    BAD_ITEM: "收款地址或金额格式有误",
    XFER_FAIL: "代币扣款失败：专户余额不足或本次授权额度不够",
    GOT_TOO_LITTLE: "价格变动，买到的数量比你设的最低数量还少，自动取消了",
    BOUGHT_TOO_LITTLE: "价格变动，买到的太少，自动取消了",
    NFT_NOT_RECEIVED: "NFT 没有转进来",
    TRANSFER_MISMATCH: "币转过去的数量对不上（这个币转账会扣税或有限制，本站合约不接这种币）",
    PULL_MISMATCH: "币转进来的数量对不上（这个币转账会扣税或有限制）",
    TOKEN_TRANSFER_FAILED: "转币失败：钱包里的币不够，或者给合约的授权额度不够",
    TOKEN_CALL_FAILED: "转币失败：钱包里的币不够，或者给合约的授权额度不够",
    TRANSFER_FAILED: "转币失败（这个币有转账限制或要扣税，或者余额不够）",
    TRANSFER_FROM_FAILED: "转币失败：钱包里的币不够，或者给合约的授权额度不够",
    INSUFFICIENT_OUTPUT_AMOUNT: "价格变动太大：按你设的滑点换不到那么多，自动取消了（可以把滑点调高一点再试）",
    INSUFFICIENT_INPUT_AMOUNT: "没有先把币打进池子就去换（一般是机器人或脚本的操作）",
    INSUFFICIENT_LIQUIDITY: "池子里的币不够换",
    INSUFFICIENT_A_AMOUNT: "价格变动，加流动性的数量对不上，自动取消了",
    INSUFFICIENT_B_AMOUNT: "价格变动，加流动性的数量对不上，自动取消了",
    K: "价格变动或这个币转账扣税，池子算出来的数对不上",
    LOCKED: "池子正忙（同一时刻有别的操作），请再试一次",
    REENTRANT: "合约正忙（同一时刻有别的操作），请再试一次",
    BALANCE: "余额不够",
    ALLOWANCE: "授权额度不够：要先在钱包里点「授权」再操作",
    "transfer amount exceeds balance": "钱包里的币不够",
    "insufficient-balance": "钱包里的币不够",
    "insufficient balance": "钱包里的币不够",
    "insufficient allowance": "授权额度不够：要先在钱包里点「授权」再操作",
    "insufficient-allowance": "授权额度不够：要先在钱包里点「授权」再操作",
    "transfer amount exceeds allowance": "授权额度不够：要先在钱包里点「授权」再操作",
    "transfers closed": "这个 NFT 现在不能转",
    "mounted, transfer locked": "这个 NFT 正在使用中（已挂载），暂时不能转",
    "not owner": "你不是这个 NFT 的主人",
    "not approved": "这个 NFT 没有授权给合约"
  };
  // OpenZeppelin 5 的自定义错误（4 字节编号）、Solidity 内部错误
  var WHY_SEL = { "0xe450d38c": "钱包里的币不够", "0xfb8f41b2": "授权额度不够：要先在钱包里点「授权」再操作", "0xec442f05": "收款地址不对", "0x96c6fd1e": "付款地址不对", "0x7e273289": "这个 NFT 不存在", "0x64283d7b": "你不是这个 NFT 的主人", "0x177e802f": "这个 NFT 没有授权给合约" };
  var PANIC = { 1: "合约内部检查没通过", 17: "合约计算出错（数字超出范围）", 18: "合约计算出错（除以 0）", 50: "合约读数据越界" };
  // 失败那一行要说清楚「想做什么」：METHODS 之外再补几个本站页面常用的操作（只在失败那一行用）
  var TRIED = { "0x9128a740": "OTC 挂单", "0x6fe4a448": "OTC 买 / 卖（吃单）", "0x992001bd": "发放贷单", "0x2fedd319": "发借款单", "0x4fd9efc4": "接借贷单", "0x371fd8e6": "还款",
    "0x25e2ba9e": "NFT 挂买单", "0xf4b7d249": "NFT 卖给买单", "0x022c0d9f": "在池子里换币", "0x38ed1739": "在 DEX 换币", "0x5c11d795": "在 DEX 换币", "0x8803dbee": "在 DEX 换币",
    "0xe8e33700": "加流动性", "0xbaa2abde": "撤流动性", "0x44483d53": "撤流动性", "0x47e7ef24": "质押 LP", "0xef693bed": "撤出 LP 质押", "0xbc25cf77": "从池子取多余的币",
    "0xc824bdee": "LP 拼车批量直发（V2 防重）", "0x4885b254": "LP 拼车批量直发" };
  function failed(t) { // 官方浏览器：status = ok / error；result 在内部交易还没索引完时是 awaiting_internal_transactions（不代表失败）
    if (!t) return false;
    if (t.status) return t.status === "error";
    return !!t.result && !/^(success|pending|awaiting_internal_transactions)$/.test(t.result);
  }
  function hexStr(h) { try { var b = h.match(/../g).map(function (x) { return parseInt(x, 16); }); return new TextDecoder().decode(new Uint8Array(b)); } catch (e) { return ""; } }
  function decodeRevert(data) { // 合约退回的原始数据 → 错误码文字（解不出返回 ""）
    data = String(data || "").toLowerCase();
    if (data.slice(0, 10) === "0x08c379a0" && data.length >= 138) { var n = parseInt(data.slice(74, 138), 16); return hexStr(data.slice(138, 138 + n * 2)); }
    if (data.slice(0, 10) === "0x4e487b71") return "PANIC:" + parseInt(data.slice(10, 74), 16);
    if (/^0x[0-9a-f]{8}/.test(data) && WHY_SEL[data.slice(0, 10)]) return "SEL:" + data.slice(0, 10);
    return "";
  }
  function plainWhy(code) { // 错误码 → 大白话；对不上的原样带上英文，方便客服查
    if (!code) return "";
    if (code.indexOf("PANIC:") === 0) return PANIC[+code.slice(6)] || "合约内部出错";
    if (code.indexOf("SEL:") === 0) return WHY_SEL[code.slice(4)];
    var c = code.trim(), tail = c.split(":").pop().trim(), low = c.toLowerCase();
    if (WHY[c]) return WHY[c];
    if (WHY[tail]) return WHY[tail]; // UniswapV2: INSUFFICIENT_OUTPUT_AMOUNT、ERC721: not owner 这类带前缀的
    for (var k in WHY) if (/[a-z]/.test(k) && low.indexOf(k) >= 0) return WHY[k]; // ERC20: transfer amount exceeds balance、Dai/insufficient-balance
    return "合约拒绝了这笔操作（合约给的原因：" + c.slice(0, 60) + "）"; // 纯文字，显示时再转义
  }
  var whyCache = {};
  function whyFail(t) { // 一笔失败的交易 → Promise<一句大白话>
    var h = t && t.hash; if (!h) return Promise.resolve("");
    if (whyCache[h]) return whyCache[h];
    var tpw = tpWhy(t); if (tpw) return (whyCache[h] = Promise.resolve(tpw)); // 第三方程序 / 第三方合约没吃到单（见 tpWhy）
    var gasOut = Number(t.gas_used) > 0 && Number(t.gas_limit) > 0 && Number(t.gas_used) >= Number(t.gas_limit) * 0.97;
    var gasTxt = "Gas 上限设得太低，没跑完就用光了。下次别改钱包里的 Gas 设置，用默认的再试";
    var rr = t.revert_reason, given = "";
    if (rr && typeof rr === "object") given = rr.raw ? decodeRevert(rr.raw) : ((rr.parameters || []).filter(function (p) { return p && p.name === "reason"; })[0] || {}).value || "";
    else if (typeof rr === "string") given = /^0x/.test(rr) ? decodeRevert(rr) : rr;
    var p;
    if (given) p = Promise.resolve(plainWhy(given));
    else if (/out of gas/i.test(t.result || "") || gasOut) p = Promise.resolve(gasTxt);
    else if (!t.to || !t.to.hash || !t.block_number) p = Promise.resolve("");
    else p = A.rpc("eth_call", [{ from: t.from && t.from.hash, to: t.to.hash, data: t.raw_input || "0x", value: "0x" + BigInt(t.value || 0).toString(16), gas: "0x" + Number(t.gas_limit || 3e6).toString(16) }, "0x" + (Number(t.block_number) - 1).toString(16)])
      .then(function () { return "具体原因查不出来（多半是同一时刻有人先操作了，比如单子刚被别人买走）"; }, function (e) {
        var code = decodeRevert(e && e.data) || decodeRevert(((e && e.message) || "").match(/0x[0-9a-fA-F]{8,}/) ? e.message.match(/0x[0-9a-fA-F]{8,}/)[0] : "");
        if (!code && e && /execution reverted: ([^:]+)/.test(e.message || "")) code = (e.message.match(/execution reverted: ([^:]+)/) || [])[1];
        if (code && /^0x$/i.test(code.trim())) code = "";
        return code ? plainWhy(code) : (e && e.code === 3 ? "合约拒绝了这笔操作，但没有给出原因" : "");
      });
    whyCache[h] = p.then(function (s) { return s || "具体原因查不出来"; }, function () { return "具体原因查不出来"; });
    return whyCache[h];
  }
  function gasFeeTxt(t) { var f = t && t.fee && Number(t.fee.value) / 1e18; return f > 0 ? "，只扣了" + (f < 0.001 ? "不到 0.001" : " " + f.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")) + " DAI 的 Gas 费" : ""; }
  // 账本列表里失败的那几行：画完以后再一条条去查原因（失败的交易很少，挨个查就行）
  function whyFill(box, txs) {
    var q = Array.prototype.slice.call(box.querySelectorAll(".lg-why[data-h]:not([data-done])"));
    (function next() {
      var el = q.shift(); if (!el) return;
      el.setAttribute("data-done", "1");
      var t = txs[el.getAttribute("data-h")]; if (!t) { el.textContent = ""; return next(); }
      var tw = tpWhy(t, 1); if (tw) { el.textContent = "原因：" + tw; return next(); } // 账本那一行用短的说法
      whyFail(t).then(function (s) { el.textContent = "原因：" + s; next(); });
    })();
  }
  var ZERO = "0x" + "0".repeat(40);
  // 平台自己的合约：直接显示中文名，客户一眼看懂钱去哪了
  var KNOWN = {};
  // 🏷 身份标注（站长 2026-11-25）：给个别钱包在名字后面挂一个小牌子。不替换他自己的域名，只是跟在后面；全站凡是用 fillNames 显示名字的地方都会带上
  var BADGE = { "0x54a5f81a97def228f2df92596e7a8d43e4f4d674": "🧑‍🌾 官方农场体验官" };
  KNOWN[ZERO] = "🆕 新注册";
  var DEAD = "0x000000000000000000000000000000000000dead"; KNOWN[DEAD] = "🔥 黑洞地址（永久销毁）";
  // 🔒 团队运营地址（站长 2026-11-07：维护团队隐私，账本里统一显示为「运营维护」，不展示明细）
  var TEAM = {};
  ["0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3", "0xeee877c1b6285b82890bdcd027d2715f658ecf23", "0xcc274e07847a6a86917b6ccd4e67706170d4036f",
   "0xd53a00bb90bb606f10d888419a14eca779f17285", "0xe8782615e32557f257dd88d70b1eb0d7f47b91c3", "0x5505d382bf5d705c5d3ec0cbfc17a3dde394b322",
   "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", "0x89dd06754bb239b6c4c92bc47c8fa72889084e27", "0x06cc2a46d7ad17496c2de9c61362808e06b44437", "0x728f7ecb50760d4655b71753b58dd478c09646c2", "0x33b5facad6e75232aa80fc14df8a500963da2aef"].forEach(function (x) { TEAM[x] = 1; KNOWN[x] = "🔧 运营维护"; });
  KNOWN["0x06cc2a46d7ad17496c2de9c61362808e06b44437"] = "🤖 官方做市机器人"; // 站长 2026-11-17
  KNOWN["0xf0bbdc646977dbfef6d693227b7893283eba820d"] = "🤖 官方做市机器人"; // 站长 2026-12-06 分批卖出队列合约
  KNOWN["0x7f2bcee23a684600da73b668cfaa7c0efe01a25b"] = "🤖 官方做市机器人（gLGNS）"; // 站长 2026-12-07 gLGNS 即时双向做市合约
  KNOWN["0x88258ef74f372a65b64b0552046d2331623b105c"] = "🛡️ 链上防失联公告牌"; // 站长 2026-12-07 App 离线壳页域名公告合约
  KNOWN["0xdee883146124ab29cd36939c6daf46576e6f681b"] = "⛽ 自动补 Gas 合约"; // 站长 2026-12-06 无管理员自动补气合约
  KNOWN["0x5b4946b040d1cc4730a54949c51bbdb622258389"] = "🤝 官方撮合 LP 专户"; // 站长 2026-12-08 绑定：撮合 LP 唯一公开专户（普通 EOA）
  KNOWN["0x5de6907df4af1e21fbae8b0031139c73c77227c1"] = "🛡️ LP 拼车批量直发合约（V2 防重）"; // 站长 2026-12-14 部署：零托管、无管理员、链上订单级永久防重批量直发合约
  KNOWN["0x01b1d8f184f9dff6337c5e8f8ec91f14e68203f2"] = "🛡️ LP 拼车批量直发合约（V1）"; // 站长 2026-12-12 部署：零托管批量发送合约（已升级至 V2）
  KNOWN["0x0188cb88025571652853c847f6db7bddf4abba54"] = "🛡️ 合规出金自动跨链白名单合约"; // 站长 2026-12-17 部署：零托管、无管理员、链上防重自动跨链白名单合约
  KNOWN["0x531cb6e05654082757a7a32a7822ff2c6f9f57b2"] = "🃏 斗地主托管合约";
  var BATCH_SEND = { "0x5de6907df4af1e21fbae8b0031139c73c77227c1": 1, "0x01b1d8f184f9dff6337c5e8f8ec91f14e68203f2": 1 };
  var LP_VAULT = "0x5b4946b040d1cc4730a54949c51bbdb622258389";
  /* ⚠️ 涉嫌盗号的钱包（站长 2026-11-24，工单 #429；2026-12-10 增补 EIP-7702 盗刷黑客）：全站显示成警告，域名市场不展示它们的挂单，LP 拼车禁退禁打款。名单要和 lib/flagged.js 一致 */
  var FLAG = {}, FLAG_NAME = "⚠️ 涉嫌盗号钱包";
  ["0x63bd82a6b92baaf35aa21ab9aebbc22d56656069", "0xc5e29a77f8c5d800f9ef43df137fcb54b1503b2e", "0x8da1aad78fdc8348b43d64dad1b612a1f957caff", "0x68d1e337ab00b27593349129cdaf61232d43672f", "0x4c53c44961422fedfc6ee6ef7f893b3e02cc312e", "0xc80615456610ed7ddcfcaef6b8137d4f2cbc2841"].forEach(function (x) { FLAG[x] = 1; KNOWN[x] = FLAG_NAME; });
  /* 站长 2026-12-05 / 2026-12-10 / 2026-12-11：各涉嫌盗号地址的链上核实说明 */
  var FLAG_WHY = {};
  FLAG_WHY["0xc5e29a77f8c5d800f9ef43df137fcb54b1503b2e"] = "<p>有客户报案并经链上逐笔核实：该地址在 2026 年 11 月 22 日接收了被骗走的 27 个创世域名，并于 2026 年 12 月 10 日持续在数十秒内自动扫走被盗钱包（0x4ee1…7e01）的 DAI 与 AiLGNS。</p><p>本站域名市场不展示这个地址的挂单，LP 拼车已全局禁止向其退款或打款。请不要和它交易，不要向它付款。</p>";
  FLAG_WHY["0x8da1aad78fdc8348b43d64dad1b612a1f957caff"] = "<p>有客户报案：2026 年 12 月 5 日，钱包里的 AiLGNS 被这个地址用「授权」划走——客户以前给它的合约点过授权。它也是「假 AILGNS」的收款地址。技术人员已经逐笔核对过链上记录。</p><p>给过它或它的合约授权的，请马上到自己的账本页「🔑 授权检查」里取消。本站域名市场不展示这个地址的挂单。请不要和它交易，不要向它付款。</p>";
  FLAG_WHY["0x68d1e337ab00b27593349129cdaf61232d43672f"] = "<p>有客户报案并经链上核实：2026 年 12 月 9 日，攻击者通过恶意 EIP-7702 自动扫币合约，在 12 秒内将受害人钱包（0x965c…c6a2）里的 25,000 LGNS 盗转至该地址（工单 #712/#719）。</p><p>本站已将该地址列入风控黑名单，严禁向其退款、打款或与它交易。</p>";
  FLAG_WHY["0x4c53c44961422fedfc6ee6ef7f893b3e02cc312e"] = "<p>经链上与设备指纹交叉核实：2026 年 12 月 11 日，盗号黑客冒充被盗钱包（0x4ee1…7e01）失主提交假工单 #779，企图将冻结中的 15,500 LGNS 骗退至该全新空钱包。</p><p>本站已将该地址列入全站风控黑名单，严禁向其退款、打款或与它交易。</p>";
  FLAG_WHY["0xc80615456610ed7ddcfcaef6b8137d4f2cbc2841"] = "<p>经链上核实：2026 年 12 月 11 日，该地址直接盗刷划走了被盗钱包（0x4ee1…7e01）中的 LGNS 与 gLGNS，属同案关联黑客钱包。</p><p>本站已将该地址列入全站风控黑名单，严禁向其退款、打款或与它交易。</p>";
  /* 🚨 已报失被盗的受害人钱包（站长 2026-12-10，和 lib/flagged.js STOLEN_VICTIMS 一致）：严禁再向这些地址退款、打款或转 Gas，防止币一进去就被黑客秒扫！ */
  var STOLEN = {
    "0x4ee1881324250dfbbe33290ea124c49ca3a97e01": "2026 年 12 月 10 日机主报失（工单 #758）：链上核实转入该钱包的 DAI / AiLGNS 均在 13～47 秒内被黑客 0xc5e2…3b2e 自动扫走。本站已将其列入 LP 拼车防盗黑名单，严禁原路退款或向此地址转币！",
    "0x965c34c0071d7b3071cc60cb5a9be63c19e9c6a2": "2026 年 12 月 9 日机主报失（工单 #712）：链上核实该钱包已被植入恶意 EIP-7702 自动扫币合约（0xef0100dd84…63c3），转入币会在十几秒内被盗走。本站已将其列入防盗黑名单，严禁原路退款或向此地址转任何币/Gas！"
  };
  A.FLAG = FLAG; A.FLAG_NAME = FLAG_NAME; A.STOLEN = STOLEN;
  /* 🚫 假 AILGNS（站长 2026-11-25「通过这个人的地址找到假币，合约地址进行标记」，工单 #473，链上逐个核过）：
     有人仿冒本站做了一个深色的「AiLGNS OTC 担保交易」页面，卖一个叫「新 AILGNS」的币（合约 0xdf14…，全链只有 5 个地址持有，不是真 AiLGNS 0x256e…）。
     0xb18f… 发的币，整批转给 0x8da1…；0x8da1… 部署了下面 6 个照抄 OTC 的交易合约，买家付的 DAI 直接进 0x8da1…。只做显示上的警告，不影响别的功能。 */
  var FAKE_TOKEN = "0xdf14564c8a4a6a55a1dc5ed0e966c414c1e22092", FAKE = {};
  FAKE[FAKE_TOKEN] = "🚫 假 AILGNS（不是真的 AiLGNS）";
  ["0x94ad9d377ce48ee83487cdd3f78f3e07a2b4d8f5", "0x78e126b836e40b9fb6d937629fa9ef7d78a59d48", "0xdd5e47faa3c5e54e46dbd2c2d5c4930c4f4d0a1d", "0x93f3b88539076bb8a71eb4fabdf9bdc87c01aa71",
   "0xdc786545eabd4dd569b69f25f0d41d3bb9eda142", "0x592546753d8dcb268ffcfd6b7bcb602ebc1224cf",
   /* 站长 2026-12-05「加进去」：仿冒网站 ailgns.fun 后台列的另外 2 个合约，链上读过收费人都是 0x8da1 */
   "0xf99a3cd817a6f9e0372ed6c42bf2b3bc2e724bfc", "0x79ee8e9420e9af490a7195633c95b3913a852867"].forEach(function (x) { FAKE[x] = "🚫 卖假 AILGNS 的仿冒交易合约"; });
  FAKE["0x8da1aad78fdc8348b43d64dad1b612a1f957caff"] = "🚫 卖假 AILGNS 的收款地址";
  FAKE["0xb18f0a4d5911fc78cd6151ca014f15653ac285f1"] = "🚫 假 AILGNS 的发币地址";
  Object.keys(FAKE).forEach(function (x) { KNOWN[x] = FAKE[x]; });
  function fakeSym(tok, sym) { var h = tok && (tok.address_hash || tok.address || tok.hash); return String(h || "").toLowerCase() === FAKE_TOKEN ? "🚫假AILGNS" : sym; }
  /* 🔍 第三方自动交易程序（站长 2026-11-29：挂单 #17776 的成交页写着「❓ 未知合约」——「为啥显示不是本站合约？是机器人吗？怎么标注比较好」，选了方案 A：灰色小牌 + 点开看依据）。
     别人写的程序：用自己的合约通过本站 OTC 托管合约按挂单价吃单，同一笔交易里再到 DEX 池子转手。不是本站的，也不是官方的；下面每个地址都在链上核过（2026-11-29）。
     只登记合约和建合约的钱包。发指令的钱包会换（4 天换出 20 个），不登记：交易发给名单里「接指令的合约」时，当场给发起交易的钱包挂牌（见 txView、tpSender）。
     不并进 KNOWN / REG：并进 KNOWN 名字会变紫色、地址页标题带「👤」、授权检查把它当「认识的」；并进 REG 交易页的说明整个不出。要和 lib/addresses.js 的 THIRD_PARTY 一起改。
     用词（白居易原则）：叫「第三方程序」，不叫「机器人」（免得和「🤖 官方做市机器人」混）；只说链上查得到的事，不说它安全，也不说它坏；颜色用中性灰（客户不用动手，不用橙；没有证据说它坏，不用红）。
     名单外的：交易经过本站 OTC 托管合约、对象又是不认识的合约，挂虚线「第三方合约」，写明「本站还没核对过它是谁的」（见 tpOf、tpHint）。
     p 第几个程序；r 角色；x 接指令的合约（交易发给它）；k 在本站吃单、付钱的合约；wl 核对过只接受名单里的钱包调用 */
  var TP = {
    "0x4e2b5452d32d9b3d887d86f9fd91ce8450d79bcc": { p: 1, r: "接指令的合约", x: 1, wl: 1 }, // wl：只接受它名单里的钱包调用（本站 11/29 模拟过：陌生钱包调用退回 0x16c618d8）
    "0x7a2822ecc2338cd56ed7f28dc1bd29edb8f75221": { p: 1, r: "钱包合约", k: 1 },
    "0x27fbfb1fe594113a00acd0ab9d0a5f7d40d3cbc6": { p: 1, r: "以前用的合约", x: 1 },
    "0x8a4033400ba52622f2676a8b56a007cce9afdfcd": { p: 1, r: "建合约的钱包" },
    "0x300903b9b403bede7309a882d15c25b70cb0a9b4": { p: 2, r: "合约", x: 1, k: 1 },
    "0xdac1f9865cd6f3a713edbc64b769d6996d6b1ef0": { p: 2, r: "建合约的钱包" }
  };
  var POOLN = { "0xc75b6dbbd393cbca0f8da76eae532e0a9d7d11da": "LGNS/USDT 池子" }; // 第三方程序转手卖币的池子（不在官方名单里，2026-11-29 链上核过）；官方名单里的池子用官方的名字
  function lc(z) { return String(z && z.hash !== undefined ? z.hash : z || "").toLowerCase(); }
  function tag3p(txt, auto) { return ' <i class="sc-3p' + (auto ? " auto" : "") + '">' + txt + "</i>"; }
  function tpTag(a, role) { var p = TP[lc(a)]; return p ? tag3p("第三方程序" + (role ? " · " + p.r : "")) : tag3p("第三方合约", 1); } // 地址后面的灰牌：名单里的写「第三方程序」（role 为真时带上角色）；名单外自动认出来的写虚线「第三方合约」
  var ERC20_SEL = { "0x095ea7b3": 1, "0x39509351": 1, "0xa9059cbb": 1, "0x23b872dd": 1, "0xd505accf": 1 }; // 代币的授权、转账（比如客户授权 fLGNS 失败）：不算第三方合约的指令
  function tpHint(t) { // 这笔交易是不是第三方程序 / 第三方合约发的：{ p: 程序号（名单外是 0）, otc: 指令里有没有本站 OTC 托管合约的地址 }；都不是 → null
    var to = lc(t && t.to); if (!to) return null;
    var raw = String(t.raw_input || "").toLowerCase(), otc = Object.keys(OTC_M).some(function (x) { return raw.indexOf(x.slice(2)) > 9; });
    if (TP[to] && (TP[to].x || TP[to].k)) return { p: TP[to].p, otc: otc };
    if (!otc || !t.to.is_contract || t.to.proxy_type === "eip7702" || TP[to] || KNOWN[to] || REG[to] || OFFICIAL[to] || OTC_M[to] || FLAG[to] || FAKE[to] || C.sweep[to] || ERC20_SEL[raw.slice(0, 10)]) return null;
    return { p: 0, otc: true };
  }
  function tpWhy(t, short) { // 第三方程序 / 第三方合约没成功的那一笔：直接说原因，不再去节点模拟（以前一页几十次 RPC，还会露出 0x938d2ee5 这种代码）
    var th = t && failed(t) ? tpHint(t) : null; if (!th) return "";
    if (th.p === 1 && th.otc) return short ? "被它自己的合约退回" : "被它自己的合约退回了。它常让几个钱包同时发同一个指令，只有一个能成交，其余的就这样退回，只花它自己的 Gas"; // 程序 1 冲本站挂单的：链上看到的规律（同一区块几个钱包发同一个指令）
    if (th.p) return short ? "被它自己的合约退回" : "被它自己的合约退回了，只花它自己的 Gas";
    return short ? "没成交，被退回了" : "这笔没成交，被退回了。它的指令里写着本站 OTC 托管合约的地址，看起来是想吃单"; // 名单外的：不说是谁退回的（没核对过）
  }
  // 一笔成功的交易：是不是第三方程序（名单里的）/ 第三方合约（名单外的）在本站 OTC 吃单 → 交易页的一句话、灰框和依据要用的数；不是就 null
  //   托管合约 fill：吃单方把挂单人要的币直接付给挂单人；托管合约把挂单里的币（扣 1% 手续费）放给吃单方，手续费进本站收款钱包（contracts/AilgnsOtcEscrow.sol:77-98）
  function tpOf(t, tt) {
    if (!t || failed(t)) return null;
    var th = tpHint(t), p = th ? th.p : 0, to = lc(t.to), DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
    if (!th && (!to || !t.to.is_contract || t.to.proxy_type === "eip7702" || TP[to] || KNOWN[to] || REG[to] || OFFICIAL[to] || OTC_M[to] || FLAG[to] || FAKE[to] || C.sweep[to])) return null;
    tt = tt || [];
    var tok = function (x) { return lc(x.token && (x.token.address_hash || x.token.address)); };
    var val = function (x) { var d = Number(x.total && x.total.decimals || 18); return x.total && x.total.value ? big(x.total.value, d) : 0; };
    var rel = tt.filter(function (x) { return OTC_M[lc(x.from)] && !TEAM[lc(x.to)]; }); // 托管合约放给吃单方的
    if (!rel.length) return p > 0 ? { p: p, n: 0 } : null; // 名单里的程序做别的事（没在本站吃单）：只说它是谁，不说成交
    var otc = lc(rel[0].from), m = OTC_M[otc], taker = lc(rel[0].to), relTok = tok(rel[0]), sell = relTok !== DAI; // 放出来的是币 → 吃的是卖单（第三方买币）
    if (p === 0 && rel.some(function (x) { return x.to && x.to.proxy_type === "eip7702"; })) return null; // 吃单方是普通人的 7702 智能钱包：不算第三方合约
    var fee = tt.filter(function (x) { return lc(x.from) === otc && TEAM[lc(x.to)] && tok(x) === relTok; });
    var back = {}; tt.forEach(function (x) { if (lc(x.to) === taker) back[lc(x.from)] = 1; }); // 给吃单方转过东西的：托管合约、池子
    var pays = tt.filter(function (x) { return lc(x.from) === taker && !back[lc(x.to)] && !OTC_M[lc(x.to)]; }); // 吃单方直接付给挂单人的
    if (!pays.length || (p === 0 && !(rel[0].to && rel[0].to.is_contract))) return p > 0 ? { p: p, n: 0 } : null; // 吃单方没在同一笔里付钱给挂单人：不是成交（撤单、过期退回）；名单外的吃单方还得是合约
    var sum = function (l, pred) { return l.filter(pred).reduce(function (s, x) { return s + val(x); }, 0); };
    var isDai = function (x) { return tok(x) === DAI; }, notDai = function (x) { return tok(x) !== DAI; };
    var coin = sell ? sum(rel, notDai) + sum(fee, notDai) : sum(pays, notDai), dai = sell ? sum(pays, isDai) : sum(rel, isDai);
    var dex = tt.filter(function (x) { return sell ? lc(x.from) === taker && back[lc(x.to)] && !OTC_M[lc(x.to)] && tok(x) === relTok : lc(x.to) === taker && !OTC_M[lc(x.from)] && notDai(x) && x.from && x.from.is_contract; })[0];
    var pool = dex ? lc(sell ? dex.to : dex.from) : "";
    var nm = p > 0 ? "第三方程序" : "第三方合约";
    var one = "<b>在本站 " + esc(m.sym) + " OTC 成交</b>：" + nm + (sell ? "买下 " + fmtN(coin, m.sym) + (dai > 0 ? "，付给挂单人 " + fmtN(dai, "DAI") : "") : "卖给挂单人 " + fmtN(coin, m.sym) + (dai > 0 ? "，收到 " + fmtN(dai, "DAI") : "")) + (rel.length > 1 ? "（一共 " + rel.length + " 张挂单）" : "");
    return { p: p, n: rel.length, sell: sell, sym: m.sym, taker: taker, coin: coin, dai: dai, pool: pool, one: one };
  }
  function tpLink(z) { return '<a href="#/scan/' + z + '">' + who0(z) + "</a>"; }
  function tpSrc(reg) { return '<span class="sc-3ps">来源：本站查 Anubis 链上记录得出' + (reg ? " · 名单 2026-11-29 核对" : "") + ' · 看法不对？<a href="#/feedback">发工单告诉我们</a></span>'; }
  var TP_WHY = { // 名单里存的依据（写明日期；会过时的数字不写）
    1: ["接指令的合约 " + "0x4e2b5452d32d9b3d887d86f9fd91ce8450d79bcc" + "（11/25 14:20 建）、钱包合约 " + "0x7a2822ecc2338cd56ed7f28dc1bd29edb8f75221" + "（11/24 01:55 建）和以前用的合约 " + "0x27fbfb1fe594113a00acd0ab9d0a5f7d40d3cbc6" + "（11/25 03:02 建），都是钱包 " + "0x8a4033400ba52622f2676a8b56a007cce9afdfcd" + " 建的，源码都没有公开。",
      "接指令的合约 " + "0x4e2b5452d32d9b3d887d86f9fd91ce8450d79bcc" + " 只接受它自己名单里的钱包调用，用别的钱包调用会被它拒绝（本站 11/29 模拟过）。"],
    2: ["合约 " + "0x300903b9b403bede7309a882d15c25b70cb0a9b4" + " 是钱包 " + "0xdac1f9865cd6f3a713edbc64b769d6996d6b1ef0" + " 在 11/15 00:42 建的，源码没有公开。"]
  };
  function tpWhyHtml(p) { return (TP_WHY[p] || []).map(function (s) { return s.replace(/0x[0-9a-f]{40}/g, function (z) { return tpLink(z); }); }); }
  function tpBox(t, tp, tf) { // 交易页：第三方程序 / 第三方合约的灰框（替换橙色「未知合约」）+ 点开看依据。tp：成功那一笔的 tpOf；tf：没成功那一笔的 tpHint
    var reg = tp ? tp.p > 0 : !!(tf && tf.p > 0), P = reg ? (tp ? tp.p : tf.p) : 0, sym = tp && tp.sym ? esc(tp.sym) : "";
    var main = !reg ? "<b>第三方合约</b>：这笔交易用的合约不是本站的，也不在官方合约名单里，本站还没核对过它是谁的。" : tp && tp.n ? "<b>第三方程序</b>：发起这笔交易的是第三方的自动交易程序，不是本站的，也不在官方合约名单里。" : "<b>第三方程序</b>：这笔交易的对象是第三方自动交易程序的合约，不是本站的，也不在官方合约名单里。";
    if (tp && tp.n) main += tp.sell ? "它在本站 OTC 按挂单价买下了这部分 " + sym + "，挂单人的 DAI 已经到账，挂单人不用做任何事。" : "它在本站 OTC 按挂单价把 " + fmtN(tp.coin, tp.sym) + " 卖给了挂单人，挂单人买到的币已经到账，挂单人不用做任何事。";
    else if (tf) main += "这笔没成交，没有动任何人的币。";
    else main += "这笔没有在本站 OTC 成交。";
    if (!reg) main += "不认识它，就别给它授权。";
    var why = [];
    if (tp && tp.n) why.push("这笔交易里，本站 " + sym + " OTC 托管合约记了 " + tp.n + " 次成交：挂单里的 " + (tp.sell ? sym : "DAI") + " 放给了合约 " + tpLink(tp.taker) + (tp.sell ? "，挂单人收到了它付的 DAI。" : "，挂单人收到了它付的 " + sym + "。"));
    if (P) why = why.concat(tpWhyHtml(P));
    else why.push("这个合约不在本站名单、官方名单里，也不在本站核对过的第三方程序名单里。");
    if (tp && tp.pool) why.push((tp.sell ? "它买到的 " + sym + " 在同一笔交易里被卖进了 " : "卖给挂单人的 " + sym + " 是在同一笔交易里从 ") + (OFFICIAL[tp.pool] ? "官方 " + esc(OFFICIAL[tp.pool]) : POOLN[tp.pool] || "DEX 池子") + " " + tpLink(tp.pool) + (tp.sell ? "。" : " 买来的。"));
    return '<div class="sc-unk tp"><p>' + main + '</p><details class="sc-3pd"><summary>依据（' + why.length + " 条）</summary><ul>" + why.map(function (s) { return "<li>" + s + "</li>"; }).join("") + "</ul>" + tpSrc(reg) + "</details></div>";
  }
  function tpCard(a) { // 第三方程序的地址页：最上面一张说明卡（站长定的白居易原则：先说它是什么、和你有什么关系）。地址直接拼进句子（翻译按代码里的原文一段一段对，不能用占位符）
    var p = TP[a], W1 = "0x7a2822ecc2338cd56ed7f28dc1bd29edb8f75221", X1 = "0x4e2b5452d32d9b3d887d86f9fd91ce8450d79bcc", X0 = "0x27fbfb1fe594113a00acd0ab9d0a5f7d40d3cbc6", X2 = "0x300903b9b403bede7309a882d15c25b70cb0a9b4", ps = [];
    if (a === X1) ps = ["这是一个<b>第三方自动交易程序</b>接指令的合约，不是本站的，也不在官方合约名单里。它的钱包们把指令发到这里，再由它的钱包合约 " + tpLink(W1) + " 去本站 OTC 吃单，买到的币在同一笔交易里卖进 DEX 池子。它也在别的市场和 DEX 池子之间买卖，那些和本站无关。", "下面的流水里有很多「没成功」：它常让几个钱包同时发同一个指令，只有一个能成交，其余的被它自己的合约退回，只花它自己的 Gas。"];
    else if (a === W1) ps = ["这是一个<b>第三方自动交易程序</b>的钱包合约，它的钱和买到的币都先到这里。它不是本站的，也不在官方合约名单里。它在本站 OTC 吃单时从这里付钱，买到的币在同一笔交易里卖进 DEX 池子。它也在别的市场和 DEX 池子之间买卖，那些和本站无关。", "下面流水里那些「收到 … DAI」「收到 … USDT」，大多是它在 DEX 池子卖币换回的钱，不是谁转给它的。"];
    else if (a === X0) ps = ["这是同一个<b>第三方自动交易程序</b>以前用的接指令的合约（11/25 03:02 建），后来换成了 " + tpLink(X1) + "。它不是本站的，也不在官方合约名单里。"];
    else if (a === X2) ps = ["这是另一个<b>第三方自动交易程序</b>的合约，不是本站的，也不在官方合约名单里，和 " + tpLink(X1) + " 那个程序是不同的钱包建的。很多个钱包轮流给它发指令，它在本站 OTC 吃单后，在同一笔交易里把币卖进 DEX 池子。"];
    else if (p.p === 1) ps = ["这个钱包建了一个<b>第三方自动交易程序</b>：接指令的合约 " + tpLink(X1) + "、钱包合约 " + tpLink(W1) + "，还有以前用的合约 " + tpLink(X0) + "。它不是本站的钱包。"];
    else ps = ["这个钱包建了<b>第三方自动交易程序</b>的合约 " + tpLink(X2) + "，它不是本站的钱包。"];
    var why = tpWhyHtml(p.p).concat(p.k || p.x ? ["它在本站吃单走的是本站 OTC 托管合约：托管合约按挂单价算钱，每一笔都在交易页上能逐笔看到。"] : []);
    return '<section class="card sc-3pc"><h2>第三方程序 · ' + esc(p.r) + "</h2>" + ps.map(function (x, i) { return "<p" + (i ? ' class="muted"' : "") + ">" + x + "</p>"; }).join("") + '<details class="sc-3pd"><summary>依据（' + why.length + " 条）</summary><ul>" + why.map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ul>" + tpSrc(1) + "</details></section>";
  }
  function tpSender(a, items) { // 发指令的钱包（不登记）：账本第一页里有 3 笔以上发给名单里接指令的合约，就在余额卡下面说一声；成交过才挂牌
    if (TP[a] || !items || !items.length) return;
    var ex = null, n = 0, ok = 0;
    items.forEach(function (t) { var z = lc(t.to); if (TP[z] && TP[z].x && lc(t.from) === a) { n++; ex = ex || z; if (!failed(t)) ok++; } });
    if (n < 3) return;
    var bc = document.querySelector("#sc-out .sc-balc") || document.querySelector(".sc-balc"); if (!bc || bc.querySelector(".sc-3pw")) return;
    var role = TP[ex].r;
    bc.insertAdjacentHTML("beforeend", '<p class="sc-3pw">' + (ok ? tag3p("第三方程序 · 发指令的钱包").slice(1) + " 这个钱包在替第三方程序发指令：最近 " + items.length + " 笔交易里，" + n + " 笔是发给它的" + role + " " + tpLink(ex) + " 的（成交 " + ok + " 笔）。" + (TP[ex].wl ? "那个合约只接受它自己名单里的钱包调用，这个钱包的指令成交过，说明它在名单里。" : "") + "它不是本站的钱包。" : "这个钱包最近 " + items.length + " 笔交易里，" + n + " 笔是发给第三方程序的" + role + " " + tpLink(ex) + " 的（都没成交）。") + "</p>");
    fillNames(bc);
  }
  KNOWN["0xdcc5354175d60ffc8364e71e792fcd66366f00fe"] = "OTC 自动撮合合约";
  KNOWN["0xf09b0cd8bd6ed6fa528284f53fc8e9df753b62de"] = "🏆 OTC 商户奖金池"; // 站长 2026-11-15：手续费周榜的奖金钱包，账本里统一叫这个名字
  KNOWN["0x6ec474047a6c12d0cab53855a990c1c8b3996c20"] = "OTC 批量扫单合约";
  KNOWN["0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e"] = "域名批量扫单路由";
  KNOWN["0x91221a0d32457e0e4b86966f9e35994b0a520a03"] = "域名一键批量销毁合约";
  KNOWN["0xb6a7a3be9a17ad241665ab9bddbd9a573d488818"] = "LGNS OTC";
  KNOWN["0x4e730be6d46be71223ded5a32dc45799f6d4bc15"] = "AiLGNS OTC";
  KNOWN["0x2b0ab121d60f823fffc4cef75af26055df388e2b"] = "gLGNS OTC";
  KNOWN["0xfeeaa5f8a104836d15b492399b2ea587a41c4771"] = "LP OTC";
  KNOWN["0x0fddaa1a312699b2ae43e2b43d8f7595087e21d0"] = "RM OTC";
  KNOWN["0x5449ad74dd30360ee2f77e0a82a69053e3c48993"] = "fLGNS OTC";
  KNOWN["0xf1fb8f098979dc29a3020070ac93ef24f1b2ca4c"] = "像素墙 / 游戏";
  KNOWN[NAMES.ailgns] = ".ailgns 域名合约";
  KNOWN[NAMES.lgns] = ".lgns 域名合约";
  KNOWN["0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e"] = ".ailgns 域名市场";
  KNOWN["0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d"] = ".lgns 域名市场";

  /* OFFICIAL-BEGIN 官方合约名单（站长 2026-11-25：账本里把官方合约标出名字）。取自两个官方站自己的前端代码：
     anubis.origindefi.io（LGNS）和 awakehelix.io（AiLGNS），每个地址都在链上核过。官方改了合约要重新生成（脚本见 站长备忘 / 记忆 project-ledger-upgrade） */
  var OFFICIAL = {
    "0xf7e78f731dcdaa18a9a1cbeac6e73590e1128cc4": "官方账户 Accountant",
    "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb": "AiLGNS 代币",
    "0x39ba6313f3c59cac5611b8cf308d084551e9d60f": "AiLGNS/A 池子",
    "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0": "AiLGNS/DAI 池子",
    "0xbfaae809c1803ec4ae73a506309b3036c48d65a8": "AiLGNS/gLGNS 池子",
    "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2": "AiLGNS/LGNS 池子",
    "0x8a36a456e95cd55ea8cbd79ccc798fd1f716db68": "AiLGNS/USDT 池子",
    "0xa921267c56b3a57696d6fd7949c9fad0a8e0c177": "A 代币",
    "0xda24d74aa53c68911648b90a23517f8a92d3e730": "A/DAI 池子",
    "0xb39d8759d59592363395e4c66a3d4e4acc9bc09d": "销毁 NFT 工厂",
    "0x70a7e5e20b4f416e802c2297be7ac229467ef788": "官方账户 Burn Queue",
    "0x616799578b7a9fcff46b6519c2460d07fba8cfd3": "社区基金",
    "0x3deea5f638ca0dfb03a0873cf4c0b90ba50e1aa2": "社区金库",
    "0x2e0d9d461a1b567112a9b824d939fb583853daa7": "每日结算",
    "0x621e693a002f13fc0d87fdcd00de2c8bafceed04": "DAI/USD 预言机",
    "0x0645460f6f485153775154451fe1322fdbb2233c": "生态储备",
    "0x6aab661e1a99b20d1dae581ab0e1250e6f753a19": "排放计划",
    "0x6c5352e15a8327c3f44898fe220100edc2989c58": "纪元时钟",
    "0xaf6f4e641c86a25518509bc840051a8652af598a": "池子工厂",
    "0x7088e192b9b7f41a07bb3f79378e13454d8a80d5": "手续费归集",
    "0x6ee8344ae4785af3099b3dc5e603d88babce0ecb": "官方账户 Fundraise Importer",
    "0xb8bc3c6b90aadd9aff393ecb4297b7fd6876f510": "Gauge 健康度",
    "0x5ddc8a13eabda89593beb885ab8b2afda26a3587": "流动性池 LP 质押",
    "0x8b52b9e85f7ce788c2c141cc2eb98965c705abb0": "Gauge 登记",
    "0xdb752f219a79c8d9d6f6674e5ea295c2c5431d1f": "Gauge 金库",
    "0x81a42a20f754dbecf7aee69685d844a880dea618": "Gauge 投票",
    "0x1a5007a65610b1b55c0d78626b0b7fe1c590feec": "治理激励金库",
    "0x2628aad0b92e319d444b40201a96487fc6f6555d": "官方账户 Health Feeder",
    "0x0527935979d10685b8571fa02a8dedbd6f3024e3": "Helix 路由（添加流动性）",
    "0x22841307af7e663f8ce784230c8f8e10a46888cf": "保险金库",
    "0x9fafb6998eac3bc221da7b26d70373533b312914": "官方账户 Keeper",
    "0xa4e362201f74a9ea4f227b941026ce6c9397c196": "LFEO",
    "0xf61c45b0e63623231a874f2a2df03bf9f6abad9f": "官方账户 Lfeo Syncer",
    "0xb975fd9b03ff440d6a43a52a7f072154cb520a4b": "LGNS 销毁入口",
    "0xf73d1c309ea87a0bf8b6896d49349321242061ab": "官方账户 Lp Airdrop Distributor",
    "0xf0e9ec153f68bfa2fc8c76165db2b80579dcb217": "LP 空投金库",
    "0x732e959fed889626686f9fbe57233fe32b771963": "价格预言机",
    "0x8da328455407aba25e46b4bc270672e208b4eda1": "官方账户 Oracle Updater",
    "0x825d1b92d9cb744c9583999b6f57893e96d9b9c7": "POL 金库（协议自有流动性）",
    "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b": "Power 账本",
    "0xa69a60b8d97d43031c00f16742eb6989553796fc": "Power 账本查询",
    "0x9120720b1bfd3e06fd5295fa2b4182859d178e30": "官方账户 Pp Admin",
    "0x18f46e10cc82fd4dc8fcd7844170f871cc87ce78": "官方账户 Pp Keeper",
    "0x2c36beff699ba473d7bb0eb829d1fe723eeed963": "价格平衡执行",
    "0x915527db1ac1444c454346f6076381a0b75c5a2c": "价格保护金库",
    "0x77e6ab1c5557fd456b0656304e0e5c02a6d7dcca": "生产 NFT",
    "0x27cb55ee75e777ff972b74b6e68782d12bd4ec46": "协议储备",
    "0xb16325f0565a2d83031735a7ac6495b5bc72e422": "风控合约",
    "0x99d9bd14dbd760785acfd8f816c0348f0e88fe60": "官方账户 Risk Feeder",
    "0x156befcce20fa219caa5bc31b67909337ba41efd": "机器人参数时间锁",
    "0xf7cdc210aea57ebdb6cb3e53e1526bea31c0c3a6": "官方账户 Robot Treasury",
    "0xd56603bbe579ebf742cebdbca3af2c69f8152233": "机器人升级时间锁",
    "0xf55f487df255c41a5d40c14faa917ffda8d7defd": "官方账户 Root Finalizer",
    "0xefcba560a18210a2c7103a09ddcd24a5fde5afda": "卖出手续费转换",
    "0xe925d91d226f2c2a8cf357f421582b25738d9e97": "官方账户 Token Initial Fee",
    "0xe98f3366ac45a799531e5e779079b364fabccc00": "官方账户 Token Operator",
    "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad": "Helix 涡轮",
    "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e": "USDT 代币",
    "0xf14c0e3da42fc36a416e6036dc4c7ca0375b734f": "USDT/DAI 池子",
    "0x52d7f7745d4ba3de6c3a0b503815878aee7edf14": "veAiLGNS 投票权",
    "0x853aa8e3a3c55d7124c0f8bc2cca826645fb0f15": "记账合约",
    "0x31fe4354218e387a236c531c5ccee8149474e773": "活跃积分销毁",
    "0x1e5feec473f7f445fc7f5feec0beabb2270b0b4e": "活跃积分质押",
    "0xebd08fa8768c366fcccd8130aa3c0b35dc50f9a6": "聚合器",
    "0x58839f46bd0e3f4494e2beb8ca93da9352208615": "AWAKE NFT 卡牌",
    "0xf190ab12b73bfe1b626379af96e8f1859ec91f20": "债券质押",
    "0x4d47845750185bc654da1a6a571e5a13e6506929": "官方跨链桥",
    "0x11b10c9827c5b7071e96fcaa143b4e6e86b17c69": "销毁债券",
    "0x3f403751975e1eb06d95901f7ff246513444e71f": "销毁债券（固定）",
    "0x6170743b440696e17c9c0dbc551e0b8c010694d8": "销毁债券奖励发放",
    "0xf7a0cacdf0810609ee5618247c4121b799e41664": "蛛网奖励发放",
    "0xc9f9a8a2dbf8188ad6610e0239105cabe67c4993": "社区合约",
    "0x943c6462d9a5a3ccadc12ef6ad34b9518e6128f6": "贡献积分",
    "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14": "DAI",
    "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d": "gLGNS/DAI 池子",
    "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0": "LGNS/DAI 池子",
    "0x579a71890ae0e99806f75cd2e006bb07559c3b49": "DAO 发放",
    "0xcaf7a121ae9a36606caee1e177797143a2a5c777": "DAO 投票",
    "0x5584cdeb1369673c91c6ad7ebea0ce7cb630ce60": "折扣质押",
    "0x030590921e9841e1d2104642ed285c83b5f0ddb5": "募集合约",
    "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c": "gLGNS 代币",
    "0xac9e27714266766ab0a6908c6ccd899e7f90108f": "gLGNS 线性释放",
    "0xa3007b26b64f0f43b56c8c67a12917faab02fc42": "治理 NFT 铸造",
    "0x5e6d77f8071642561c999e97c1022108b8d5de57": "IDO 账本",
    "0xb4e5b7665186229d8a5b0ba3706c5c119dd1b47b": "指数预言机",
    "0xf7788f5a5cbbafac4120c63c79dcd9f1931c7824": "即时质押",
    "0x8c6c69d640a392645ebcd021d3bfd8dd177ccefb": "Kopek",
    "0x4d1d808a081fdac440703b3765fc61f8028c06b8": "LGNS 代币",
    "0x4ff8e905ab40ed18355b0b2c0dfae8213d5d8d90": "LGNS ILO",
    "0x88ea98af226cd4402a3873400308a4d78784ece6": "长期质押 360 天",
    "0x04ed22c6d1d020a9b5e032e93d79ab28293ef72f": "长期质押 600 天",
    "0x6d59827207b1e9ca32ea9b6247270a0e7023d9a9": "抽奖",
    "0x0664f1369209677fecb279f5ec3df1e53a22212e": "新涡轮",
    "0x229e0aa54ebcfd887a1c06bc649ad1afca87486a": "新涡轮 4x",
    "0x8250f8eeaae5b6e21043fbd8c61c70e1b0906109": "新涡轮（社区）",
    "0x71b514b8d08f61e39e24442c2fc83297584c1dd6": "新涡轮社区发放",
    "0xbe1eca1b4cb8aef5055feb146e1f9285167fb0e2": "推广 Kedi",
    "0x2243ae29f73137d678197b61b0621ae942845b8c": "sLGNS（质押凭证）",
    "0x7a2e3fa6ea60437f0441b8eb5e60674b80339228": "LGNS 质押",
    "0x3e412e02b6157fbe80b6c6697f3ce1142e629019": "兑换路由（DEX）",
    "0x92b53785090f6fe0717ca3cf5db8f8040d3b070b": "涡轮"
  };
  /* OFFICIAL-END */
  // 官方的：KNOWN 里还没有名字的才补（本站自己起过名的不动）。A.OFFICIAL 给别的页面用
  Object.keys(OFFICIAL).forEach(function (x) { if (!KNOWN[x]) KNOWN[x] = "🏛 官方 · " + OFFICIAL[x]; });
  A.OFFICIAL = OFFICIAL;
  // 本站自己部署的合约（lib/addresses.js 里 k: "contract" 的那些）：授权清单里高亮「本站合约 · 安全」。新部署合约要同步
  var OURS = {}; "0188cb88025571652853c847f6db7bddf4abba54 01b1d8f184f9dff6337c5e8f8ec91f14e68203f2 531cb6e05654082757a7a32a7822ff2c6f9f57b2 5449ad74dd30360ee2f77e0a82a69053e3c48993 5de6907df4af1e21fbae8b0031139c73c77227c1 00e674bb1559557966a6c2244c36d12a63218a5f 0fddaa1a312699b2ae43e2b43d8f7595087e21d0 242ab392571d325d814a48892ac16115a6d285dc 2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d 2b0ab121d60f823fffc4cef75af26055df388e2b 4060f38d3e837843b69014d9f85ecfb3e29fa2db 431c87b1ec15cb955c60262bd4d2ce798281e501 439cb33e9c5d7a26dd1fa503efe6fd3033ac173b 477abc5b8f2de7bf50e0728a44707ca0c670a982 4e730be6d46be71223ded5a32dc45799f6d4bc15 6ec474047a6c12d0cab53855a990c1c8b3996c20 7bf0cf0e4fcdaef1d3173843a16e4b5d2347784e 7f2bcee23a684600da73b668cfaa7c0efe01a25b 88258ef74f372a65b64b0552046d2331623b105c 8c67912b3ed44f4512c2f22b7b2263f6659396ed 8d84d678d195e770caad263d1c37967ec796165c 93af23fe74e5180f54f0996fa6bb6c157775f7f3 99f47ca8e7ed873e01a337aefc5b75f5328d2da3 a5cadd70dca00c5a91631d4550b1ca6234019314 b6a7a3be9a17ad241665ab9bddbd9a573d488818 bc408e9d7350967e7247c917a086cb4ece0ed988 c5da7d212aad698008d2bf6004aca2ee352a6723 cb3670db84ec9e9dd8c9f341e461c29e4e789a7e cc274e07847a6a86917b6ccd4e67706170d4036f dcc5354175d60ffc8364e71e792fcd66366f00fe dcf7429615615d02bf77d30ea6fa2e19cdd03a8e 91221a0d32457e0e4b86966f9e35994b0a520a03 dee883146124ab29cd36939c6daf46576e6f681b eee877c1b6285b82890bdcd027d2715f658ecf23 f0bbdc646977dbfef6d693227b7893283eba820d f1d45cfbcd430d5e90cc5fa25e8958cc3c798abe f1fb8f098979dc29a3020070ac93ef24f1b2ca4c feeaa5f8a104836d15b492399b2ea587a41c4771".split(" ").forEach(function (x) { OURS["0x" + x] = 1; });
  // 本站自己的合约 / 钱包，和已经登记过的第三方（池子、跨链桥路由等）：只用来判断「认不认识」，不显示名字。和 lib/addresses.js 同步（tools 里重新生成）
  var REG = {}; "0188cb88025571652853c847f6db7bddf4abba54 33b5facad6e75232aa80fc14df8a500963da2aef 01b1d8f184f9dff6337c5e8f8ec91f14e68203f2 531cb6e05654082757a7a32a7822ff2c6f9f57b2 5449ad74dd30360ee2f77e0a82a69053e3c48993 5b4946b040d1cc4730a54949c51bbdb622258389 5de6907df4af1e21fbae8b0031139c73c77227c1 7f2bcee23a684600da73b668cfaa7c0efe01a25b 88258ef74f372a65b64b0552046d2331623b105c a5cadd70dca00c5a91631d4550b1ca6234019314 0000000000000000000000000000000000000000 000000000000000000000000000000000000dead 0000000000000000000000000000000000a11905 00e674bb1559557966a6c2244c36d12a63218a5f 06cc2a46d7ad17496c2de9c61362808e06b44437 0fddaa1a312699b2ae43e2b43d8f7595087e21d0 16b309670cfc6e855d1def7ee55e395827e8a869 1af3f329e8be154074d8769d1ffa4ee058b1dbc3 21425f852a1e0fb798fb9ebeb288def27bc0f2d1 242ab392571d325d814a48892ac16115a6d285dc 2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d 2b0ab121d60f823fffc4cef75af26055df388e2b 2e045e1380f5f5b6e7550328910a7377c9fce59d 3b528845f03a46016bed5f1b9178707b7ac277bb 3c499c542cef5e3811e1192ce70d8cc03d5c3359 4060f38d3e837843b69014d9f85ecfb3e29fa2db 41fd86243836b698405554ae311d223dec7e3552 431c87b1ec15cb955c60262bd4d2ce798281e501 439cb33e9c5d7a26dd1fa503efe6fd3033ac173b 477abc5b8f2de7bf50e0728a44707ca0c670a982 4e730be6d46be71223ded5a32dc45799f6d4bc15 5505d382bf5d705c5d3ec0cbfc17a3dde394b322 55d398326f99059ff775485246999027b3197955 57b515c5cc7fe248b5ab32b6ef461a914020723f 589b441a19fdfd28aee5e57891a842e96d91de31 5daf3a821b562cc4131e37ac501e6b79a8dfc4c1 6131b5fae19ea4f9d964eac0408e4408b66337b5 6a000f20005980200259b80c5102003040001068 6b175474e89094c44da98b954eedeac495271d0f 6c18c9226c30bd3057b9606ba5b506efd4c2506a 6ec474047a6c12d0cab53855a990c1c8b3996c20 701876eb1b6cea82774f7041e092f7740624af81 728f7ecb50760d4655b71753b58dd478c09646c2 7bf0cf0e4fcdaef1d3173843a16e4b5d2347784e 7dd9c7cbc32df500fa3c06fd60cd62c4e97b2eef 85ff1e15cabca867f244b9c2465227477f251972 8610bf581b1c10cb7d372f93b8cdcde382a7c1d1 882df4b0fb50a229c3b4124eb18c759911485bfb 8932fe7726c1ee743f662f485c3e5a5d1d595f71 89dd06754bb239b6c4c92bc47c8fa72889084e27 8ac76a51cc950d9822d68b83fe1ad97b32cd580d 8c67912b3ed44f4512c2f22b7b2263f6659396ed 8cbabf4e076baaad295fd32b3249e7f9d812b9c5 8d84d678d195e770caad263d1c37967ec796165c 8f3cf7ad23cd3cadbd9735aff958023239c6a063 93af23fe74e5180f54f0996fa6bb6c157775f7f3 98dc516992437ad3c750bc7fd9916624599c324c 99f47ca8e7ed873e01a337aefc5b75f5328d2da3 a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48 a2c1ec79872d2c961cbd33ef750659e3b2439647 ab907917d541313e2ded546f39912c6d508c04f1 ae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab b6a7a3be9a17ad241665ab9bddbd9a573d488818 bc408e9d7350967e7247c917a086cb4ece0ed988 c2132d05d31c914a87c6611c10748aeb04b58e8f c5da7d212aad698008d2bf6004aca2ee352a6723 c615f91a31791f1bf4ac7f7fdc60525bf1804186 cb3670db84ec9e9dd8c9f341e461c29e4e789a7e cc274e07847a6a86917b6ccd4e67706170d4036f cc95906da4b92b3a5c4b187553050df0f90eae08 d1a5c8492ed1773ca0f1a97abad71afb122a750a d53a00bb90bb606f10d888419a14eca779f17285 d69fd045e23c8a45c6b3f6b9a4ef66592d51dba4 dac17f958d2ee523a2206206994597c13d831ec7 dcc5354175d60ffc8364e71e792fcd66366f00fe dcf7429615615d02bf77d30ea6fa2e19cdd03a8e 91221a0d32457e0e4b86966f9e35994b0a520a03 dee883146124ab29cd36939c6daf46576e6f681b e8782615e32557f257dd88d70b1eb0d7f47b91c3 eb51d9a39ad5eef215dc0bf39a8821ff804a0f01 edb9c6900a11d2dd37da6b59f3604c35a39db1e6 eee877c1b6285b82890bdcd027d2715f658ecf23 f09b0cd8bd6ed6fa528284f53fc8e9df753b62de f0bbdc646977dbfef6d693227b7893283eba820d f1a871f4f732fb2217cda4e4224d2b2d3b4aa6c2 f1d45cfbcd430d5e90cc5fa25e8958cc3c798abe f1fb8f098979dc29a3020070ac93ef24f1b2ca4c f1fb9ce9472dec231bced60d6aa729f5e403020b feeaa5f8a104836d15b492399b2ea587a41c4771".split(" ").forEach(function (x) { REG["0x" + x] = 1; });
  // 先走我们自己的缓存代理（/api/bs，30 秒边缘缓存，官方接口冷启动慢时也快）；代理不通再直连官方接口
  function viaProxy(p) {
    return fetch("/api/bs?p=" + encodeURIComponent(p)).then(function (r) { if (!r.ok || (r.headers.get("content-type") || "").indexOf("json") < 0) throw new Error("proxy"); return r.json(); })
      .catch(function () { return fetch(WEB + p).then(function (r) { if (!r.ok) throw new Error("浏览器接口返回 " + r.status); return r.json(); }); });
  }
  function get(path) { return viaProxy("/api/v2" + path); }
  function call(to, data) { return W.rpcOn("anubis", "eth_call", [{ to: to, data: data }, "latest"]); }
  function u256(v) { return BigInt(v).toString(16).padStart(64, "0"); }
  function str(s) {
    var h = Array.prototype.map.call(new TextEncoder().encode(s), function (x) { return x.toString(16).padStart(2, "0"); }).join("");
    return u256(32) + u256(h.length / 2) + h.padEnd(Math.ceil(h.length / 64) * 64, "0");
  }
  function decStr(r) {
    if (!r || r.length < 130) return "";
    var len = parseInt(r.slice(66, 130), 16), h = r.slice(130, 130 + len * 2);
    return new TextDecoder().decode(new Uint8Array((h.match(/../g) || []).map(function (x) { return parseInt(x, 16); })));
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  // 站长 2026-11-17「明细怎么都是 0」：一笔只有 0.000000008 LGNS 的零头成交，以前流向里写成「0」、说明里写成「8e-9」，看着像出了错。
  // 现在极小的数照实写成普通小数（最多 12 位），不再抹成 0，也不用科学计数法
  function small(x) { if (!(x > 0)) return "0"; var s = x.toFixed(12).replace(/0+$/, "").replace(/\.$/, ""); return s === "0" ? "不到 0.000000000001" : s; }
  function amt(v, d) { var x = Number(v || 0) / Math.pow(10, Number(d || 18)); if (x > 0 && x < 1e-4) return small(x); return x === 0 ? "0" : x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : x >= 1 ? x.toFixed(4).replace(/\.?0+$/, "") : x.toPrecision(4); }
  function ago(t) {
    var s = (Date.now() - new Date(t).getTime()) / 1000;
    return s < 60 ? Math.max(1, Math.round(s)) + " 秒前" : s < 3600 ? Math.round(s / 60) + " 分钟前" : s < 86400 ? Math.round(s / 3600) + " 小时前" : Math.round(s / 86400) + " 天前";
  }

  // 官方接口一次最多给 1000 条：满 1000 条就从最后一条的区块接着往后读（2026-11-08 .ailgns 主名字记录满 1000 条，新设名字的钱包不显示名字）
  function allLogs(addr, topic) {
    var out = [];
    function page(from, n) {
      return viaProxy("/api?module=logs&action=getLogs&fromBlock=" + from + "&toBlock=latest&address=" + addr + "&topic0=" + topic).then(function (d) {
        var r = d.result || []; out = out.concat(r);
        if (r.length < 1000 || n >= 40) return { result: out };
        var last = parseInt(r[r.length - 1].blockNumber, 16);
        return page(last > from ? last : from + 1, n + 1);
      });
    }
    return page(18161690, 1);
  }
  // 设过主名字的地址：读两个合约的 PrimaryChanged 记录（官方浏览器接口一次最多 1000 条），5 分钟刷新一次。
  // 只有这些地址才去链上查名字，全站成百上千个地址也不会每个都查
  var T_PRIMARY = "0xcce410882185feecc3dc31bf1f98597f94091d6830a2a5776ef494454c2f4930", cand = null, candAt = 0;
  function candidates() {
    if (!cand || Date.now() - candAt > 300000) {
      candAt = Date.now();
      cand = Promise.all(["ailgns", "lgns"].map(function (t) {
        return allLogs(NAMES[t], T_PRIMARY);
      })).then(function (x) {
        var set = {};
        x.forEach(function (d) { (d.result || []).forEach(function (l) { set["0x" + l.topics[1].slice(26)] = 1; }); });
        return set;
      }, function () { return null; }); // 读不到就退回每个地址都查
    }
    return cand;
  }
  // 地址 → 名字：优先显示 .ailgns，没设 .ailgns 才显示 .lgns；同一页里查过的记住
  var nameCache = {};
  // 没设主名字的地址：用他名下的域名代替钱包地址（读 Transfer 记录得出每个名字现在归谁，5 分钟刷新一次）
  var T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", owned = null, ownedAt = 0;
  function ownedMap() {
    if (!owned || Date.now() - ownedAt > 300000) {
      ownedAt = Date.now();
      owned = Promise.all(["ailgns", "lgns"].map(function (t) {
        return allLogs(NAMES[t], T_XFER).then(function (d) {
          var cur = {};
          // 挂在域名市场里的名字（转进托管合约），仍然算挂单人的
          var ESC = { "0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e": 1, "0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d": 1 };
          (d.result || []).forEach(function (l) { var to = "0x" + l.topics[2].slice(26), from = "0x" + l.topics[1].slice(26); cur[l.topics[3]] = { to: ESC[to] ? from : to, b: parseInt(l.blockNumber, 16) }; });
          return cur;
        });
      })).then(function (x) {
        var by = {};
        ["ailgns", "lgns"].forEach(function (t, i) {
          Object.keys(x[i]).forEach(function (id) { var o = x[i][id]; (by[o.to] = by[o.to] || []).push({ t: t, id: id, b: o.b }); });
        });
        // 优先 .ailgns，再按拿到的先后（最早的那个）
        Object.keys(by).forEach(function (a) { by[a].sort(function (p, q) { return (p.t === "ailgns" ? 0 : 1) - (q.t === "ailgns" ? 0 : 1) || p.b - q.b; }); });
        return by;
      }, function () { fails++; return {}; });
    }
    return owned;
  }
  function anyName(a) {
    return ownedMap().then(function (by) {
      var list = (by[a] || []).slice(0, 5), HN = A.hiddenNames || {};
      return list.reduce(function (pr, x) {
        return pr.then(function (got) {
          if (got) return got;
          return bcall(NAMES[x.t], "0x36bf1f0c" + x.id.slice(2)).then(function (r) { var n = decStr(r); return n && !HN[n + "." + x.t] ? n + "." + x.t : ""; }, function () { fails++; return ""; });
        });
      }, Promise.resolve(""));
    });
  }
  // 查名字用攒批读（站长 2026-11-11 提速）：几百个地址的名字合成几次请求，不再把页面自己的读链堵在后面
  var fails = 0;
  function bcall(to, data) { return A.bcall ? A.bcall(to, data) : call(to, data); }
  // 查到的名字记在浏览器里：下次打开直接用记住的，不用再读链；超过 5 分钟的在后台悄悄核对一遍，变了再换
  // nmc2 格式：[名字, 分钟时间戳, 创世编号(0=普通, 1..10000=创世)]
  var NMK = "nmc2", store = {}, saveT = 0, genCache = {}, genByName = {};
  try { store = JSON.parse(localStorage.getItem(NMK) || "{}") || {}; } catch (e) { store = {}; }
  Object.keys(store).forEach(function (k) {
    var v = store[k];
    if (v && v[2] > 0) { genCache[k] = Number(v[2]); if (v[0]) genByName[v[0]] = Number(v[2]); }
  });
  function remember(a, n, gno) {
    gno = Number(gno) || 0;
    store[a] = [n, Math.floor(Date.now() / 60000), gno];
    genCache[a] = gno;
    if (n && gno > 0) genByName[n] = gno;
    if (saveT) return;
    saveT = setTimeout(function () {
      saveT = 0;
      try {
        var ks = Object.keys(store);
        if (ks.length > 3000) ks.sort(function (x, y) { return store[x][1] - store[y][1]; }).slice(0, ks.length - 2000).forEach(function (k) { delete store[k]; });
        localStorage.setItem(NMK, JSON.stringify(store));
      } catch (e) {}
    }, 1500);
  }
  // 2026-11-21 提速（站长：「otc 有时候很卡，有时候点不动」）：名字改问服务器 /api/who（一批地址一次请求）。
  // 以前每次打开页面、之后每 5 分钟，手机都要把两个域名合约的全部记录下载一遍（17 个请求、6.4MB）来算名字，那十几秒页面发卡。
  // 服务器答不上来（没网、接口出错）才退回下面的老办法 lookupOld 自己读，名字不会因此显示不出来
  var nmAskQ = [], nmAskT = 0, nmAskBad = 0;
  function nmAskFlush() {
    nmAskT = 0;
    var q = nmAskQ; nmAskQ = [];
    for (var i = 0; i < q.length; i += 60) (function (part) {
      var list = part.map(function (x) { return x.a; });
      fetch("/api/who?a=" + list.join(",")).then(function (r) { if (!r.ok) throw new Error("who"); return r.json(); }).then(function (j) {
        if (!j || !j.n) throw new Error("who");
        nmAskBad = 0;
        part.forEach(function (x) { x.ok(j.n[x.a] || null); });
      }).catch(function () { nmAskBad = Date.now(); part.forEach(function (x) { x.ok(undefined); }); });
    })(q.slice(i, i + 60));
  }
  function nmAsk(a) { // 结果：{ p: [主名字…], o: [名下的域名…], g?: { 创世域名: 编号 } }；undefined = 服务器这次答不了
    if (nmAskBad && Date.now() - nmAskBad < 60000) return Promise.resolve(undefined); // 刚失败过：1 分钟内直接走老办法，别每个地址都去撞一次
    return new Promise(function (ok) { nmAskQ.push({ a: a, ok: ok }); if (!nmAskT) nmAskT = setTimeout(nmAskFlush, 40); });
  }
  function lookup(a) {
    a = String(a || "").toLowerCase();
    return nmAsk(a).then(function (r) {
      if (r === undefined) return lookupOld(a).then(function (n) { return { n: n || "", g: 0 }; });
      if (!r) return { n: "", g: 0 };
      var HN = A.hiddenNames || {}, ok = function (n) { return n && !HN[n]; };
      if (r.g) Object.keys(r.g).forEach(function (k) { if (!HN[k] && r.g[k] > 0) genByName[k] = Number(r.g[k]); });
      var nm = (r.p || []).filter(ok)[0] || (r.o || []).filter(ok)[0] || "";
      var gno = nm && r.g && r.g[nm] > 0 ? Number(r.g[nm]) : 0;
      return { n: nm, g: gno };
    }, function () { return lookupOld(a).then(function (n) { return { n: n || "", g: 0 }; }); });
  }
  function lookupOld(a) {
    return candidates().then(function (set) {
      if (set && !set[a]) return "";
      return Promise.all(["ailgns", "lgns"].map(function (t) {
        return bcall(NAMES[t], SEL.nameOf + A.pad(a)).then(function (r) { var n = decStr(r); return n && !(A.hiddenNames || {})[n + "." + t] ? n + "." + t : ""; }, function () { fails++; return ""; });
      })).then(function (x) { return x[0] || x[1]; });
    }).then(function (n) { return n || anyName(a); }); // 设了主名字用主名字；没设就用他名下的域名
  }
  // 读链查一次；中途有读不到的（结果可能不准）就不记，返回 null
  function fresh(a) {
    var f0 = fails;
    return lookup(a).then(function (res) {
      var n = res && typeof res === "object" ? (res.n || "") : (res || "");
      var g = res && typeof res === "object" ? (Number(res.g) || 0) : 0;
      if (!n && fails !== f0) return null;
      remember(a, n, g);
      return { n: n, g: g };
    }, function () { return null; });
  }
  function nameOf(a) {
    a = String(a).toLowerCase();
    if (A.hidden && A.hidden[a]) return Promise.resolve(""); // 匿名持有人：不把地址换成名字
    if (!nameCache[a]) {
      var c = store[a];
      if (c && typeof c[0] === "string" && !(c[0] && (A.hiddenNames || {})[c[0]])) {
        var cg = Number(c[2]) || 0;
        genCache[a] = cg;
        if (c[0] && cg > 0) genByName[c[0]] = cg;
        nameCache[a] = Promise.resolve(c[0]);
        if (Date.now() / 60000 - c[1] > 5) fresh(a).then(function (res) {
          if (!res || (res.n === c[0] && res.g === cg)) return;
          nameCache[a] = Promise.resolve(res.n);
          if (!timer) timer = setTimeout(swapAll, 300); // 名字或创世状态变了：补换一次
        });
      } else nameCache[a] = fresh(a).then(function (res) { return res ? (res.n || "") : ""; });
    }
    return nameCache[a];
  }
  function nameGen(aOrName) {
    if (!aOrName) return 0;
    var s = String(aOrName);
    if (/^0x[0-9a-f]{40}$/i.test(s)) return genCache[s.toLowerCase()] || 0;
    return genByName[s] || 0;
  }
  function nameHtml(a, nm, bg, gno) {
    if (!nm) return "";
    var g = gno != null ? Number(gno) : (nameGen(a) || nameGen(nm));
    if (g > 0) {
      var ic = bg ? esc(String(bg).trim()) : "👑";
      var m = String(nm).match(/^(.+?)(\.(?:ailgns|lgns))$/i);
      if (m) {
        return '<span class="sc-nm gn-nm" data-noname="1" data-gn="' + g + '">' +
          '<span class="gn-main"><span class="gn-star" aria-hidden="true">' + ic + '</span><span class="gn-lbl" data-nolang>' + esc(m[1]) + '</span></span>' +
          '<span class="gn-tail" data-nolang><span class="gn-tld">' + esc(m[2]) + '</span><span class="gn-no">#' + g + "</span></span>" +
          "</span>";
      }
      return '<span class="sc-nm gn-nm" data-noname="1" data-gn="' + g + '"><span class="gn-main"><span class="gn-star" aria-hidden="true">' + ic + '</span><span class="gn-lbl" data-nolang>' + esc(nm) + '</span></span><span class="gn-tail" data-nolang><span class="gn-no">#' + g + "</span></span></span>";
    }
    return '<b class="sc-nm">' + (bg || "") + esc(nm) + "</b>";
  }
  // 页面里所有 data-a 的地址，查到名字就换成「名字 + 短地址」
  // 「对方一键扫单」的行：查那笔交易是谁发的，把买家 / 卖家补上。同一笔只查一次；查不到就保持原样
  var swpCache = {};
  function sweepFill(root) {
    try {
      Array.prototype.slice.call(root.querySelectorAll(".lg-swp[data-swp]"), 0, 30).forEach(function (el) {
        var h = el.getAttribute("data-swp"), role = el.getAttribute("data-role") || "对方";
        el.removeAttribute("data-swp");
        if (!/^0x[0-9a-fA-F]{64}$/.test(h)) return;
        (swpCache[h] || (swpCache[h] = get("/transactions/" + h))).then(function (d) {
          var f = d && d.from && d.from.hash; if (!f || !document.body.contains(el)) return;
          el.innerHTML = "，" + role + " " + who(f.toLowerCase()) + "（一键扫单）";
          fillNames(el);
        }, function () { delete swpCache[h]; });
      });
    } catch (e) { /* 补不上就算了，不影响账本 */ }
  }
  function fillNames(root) {
    // 域名 NFT：把「LGNS Names」换成具体是哪个名字
    root.querySelectorAll("[data-nft]").forEach(function (e) {
      var x = e.getAttribute("data-nft").split(":");
      e.removeAttribute("data-nft");
      bcall(NAMES[x[0]], "0x36bf1f0c" + u256(x[1])).then(function (r) { var n = decStr(r); if (n) e.textContent = "🌐 " + n + "." + x[0]; }, function () {});
    });
    root.querySelectorAll("[data-a]").forEach(function (e) {
      try { var bd = BADGE[e.getAttribute("data-a").toLowerCase()]; if (bd && !e.getAttribute("data-bd")) { e.setAttribute("data-bd", "1"); e.insertAdjacentHTML("afterend", ' <i class="sc-bdg">' + bd + "</i>"); } } catch (e0) { /* 牌子挂不上不影响名字 */ }
      if (KNOWN[e.getAttribute("data-a").toLowerCase()]) return;
      // 只显示名字（不再跟一个短地址：那个短地址又会被全站换名字逻辑换成名字，变成重复两次）；完整地址放在鼠标悬停提示里
      var full = e.getAttribute("data-a");
      Promise.all([nameOf(full), A.rankReady || null]).then(function (x) {
        var n = x[0]; if (!n) return;
        var gno = nameGen(full) || nameGen(n);
        var bg = A.rankBadge && !(e.closest && e.closest("[data-nb]")) ? A.rankBadge(full) : "";
        e.innerHTML = nameHtml(full, n, bg, gno);
        e.title = full + (gno ? " · 🌟 创世域名 #" + gno : "") + (bg ? " · " + A.rankTitle(full) : "");
      });
    });
  }
  // ===== 账本（2026-11-05 站长定：只服务本站，每一笔翻译成人话，官方浏览器那些区块 / Gas / 日志统统不要）=====
  var C = {
    otc: { "0x4e730be6d46be71223ded5a32dc45799f6d4bc15": "AiLGNS", "0xb6a7a3be9a17ad241665ab9bddbd9a573d488818": "LGNS", "0x2b0ab121d60f823fffc4cef75af26055df388e2b": "gLGNS", "0x8c67912b3ed44f4512c2f22b7b2263f6659396ed": "AWAKE NFT 卡牌",
      "0xfeeaa5f8a104836d15b492399b2ea587a41c4771": "LP", "0x0fddaa1a312699b2ae43e2b43d8f7595087e21d0": "RM", "0x5449ad74dd30360ee2f77e0a82a69053e3c48993": "fLGNS" }, // 后 3 个市场以前漏了，成交写成「非本站」（审查 2026-11-30）
    market: { "0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e": 1, "0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d": 1 },
    loan: { "0x242ab392571d325d814a48892ac16115a6d285dc": "AiLGNS", "0x8d84d678d195e770caad263d1c37967ec796165c": "AiLGNS（旧）", "0x439cb33e9c5d7a26dd1fa503efe6fd3033ac173b": "LGNS", "0x00e674bb1559557966a6c2244c36d12a63218a5f": "gLGNS" },
    sweep: { "0xdcc5354175d60ffc8364e71e792fcd66366f00fe": 1, "0x6ec474047a6c12d0cab53855a990c1c8b3996c20": 1, "0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e": 1 }, nmSweep: "0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e", play: "0xf1fb8f098979dc29a3020070ac93ef24f1b2ca4c",
    buyback: "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3", pool: "0xd69fd045e23c8a45c6b3f6b9a4ef66592d51dba4",
    tokens: { "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14": "DAI", "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb": "AiLGNS", "0x4d1d808a081fdac440703b3765fc61f8028c06b8": "LGNS", "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c": "gLGNS" }
  };
  KNOWN[C.pool] = "预言家奖池钱包";
  C.fast = "0x8610bf581b1c10cb7d372f93b8cdcde382a7c1d1"; KNOWN[C.fast] = "⚡ 极速预言家奖池"; /* 站长 2026-11-14：这个地址在账本里标成「极速预言家奖池」 */
  C.topics = "0xa5cadd70dca00c5a91631d4550b1ca6234019314"; KNOWN[C.topics] = "🔥 热点话题预测合约";
  KNOWN["0xa546b66fcb4da55274ab909c46a4256474693f43"] = "🔥 热点盘口运营钱包";
  /* 🎁 创世分红奖池（站长 2026-12-01 公开地址让大家查验；12-02「账本更新不及时」时发现进账被写成「运营费用支出」）：
     进 = 团队钱包转入的普通域名销售收入，写「注入分红奖池」；出 = 机器人在 OTC 买 AiLGNS、转给中奖钱包，写「发放创世分红」；中奖钱包收到写「创世分红到账」 */
  C.gen = "0xf1a871f4f732fb2217cda4e4224d2b2d3b4aa6c2"; KNOWN[C.gen] = "🎁 创世分红奖池";
  var who = function (a) { return a ? '<span data-a="' + a + '" class="lg-who">' + (KNOWN[a.toLowerCase()] || A.short(a)) + "</span>" : ""; };
  var who0 = who; // 不挂牌的原样（交易页「对象」那一格、依据里自己挂带角色的牌）
  who = function (a) { return who0(a) + (a && TP[String(a).toLowerCase()] ? tpTag(a) : ""); }; // 第三方程序的地址后面挂灰牌，全站账本的句子都带上；牌子在名字外面，换名字时冲不掉
  var nftTag = function (m) { return m && m.nft ? '<b data-nft="' + m.nft.tld + ":" + m.nft.id + '">🌐 域名</b>' : ""; };
  function bj(ts) {
    if (!ts) return "待上链确认";
    var ms = new Date(ts).getTime();
    if (!isFinite(ms) || ms <= 0) return "待上链确认";
    var d = new Date(ms + 8 * 3600e3);
    return (d.getUTCMonth() + 1) + "/" + String(d.getUTCDate()).padStart(2, "0") + " " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
  }
  // 一笔交易里和「我」有关的币怎么动：进 / 出、币种、数量、对方
  function moves(a, tr) {
    return (tr || []).map(function (r) {
      var to = (r.to && r.to.hash || "").toLowerCase(), from = (r.from && r.from.hash || "").toLowerCase(), tok = (r.token && r.token.address_hash || "").toLowerCase();
      var tld = tok === NAMES.ailgns ? "ailgns" : tok === NAMES.lgns ? "lgns" : "", id = r.total && r.total.token_id;
      var card = !tld && id != null && (!r.total || r.total.value == null); // 卡牌这类 NFT 没有数量字段：一笔就是 1 张（以前显示成 0）
      return { dir: to === a ? "in" : from === a ? "out" : "", ca: tok, sym: tld ? "域名" : fakeSym(r.token, (r.token && r.token.symbol) || "?"), v: tld ? 0 : card ? 1 : Number(r.total && r.total.value || 0) / Math.pow(10, Number(r.total && r.total.decimals || 18)), card: card, vs: tld ? "" : card ? "1" : amt(r.total && r.total.value, r.total && r.total.decimals), nft: tld && id ? { tld: tld, id: id } : null, other: to === a ? from : to };
    }).filter(function (m) { return m.dir; });
  }
  var sumOf = function (ms, dir, sym) { return ms.filter(function (m) { return m.dir === dir && (!sym || m.sym === sym) && !m.nft; }).reduce(function (t, m) { return t + m.v; }, 0); };
  var fmtN = function (v, sym) { return "<b>" + (v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : v >= 1 ? +v.toFixed(4) : v > 0 && v < 1e-4 ? small(v) : +v.toPrecision(4)) + " " + esc(sym) + "</b>"; };
  var firstIn = function (ms, sym) { return ms.filter(function (m) { return m.dir === "in" && (!sym || m.sym === sym); })[0]; };
  var firstOut = function (ms, sym) { return ms.filter(function (m) { return m.dir === "out" && (!sym || m.sym === sym); })[0]; };
  // 站长 2026-11-12：客户看价 824.99、账本写「单价 833」以为被多收了。吃单方的 1% 手续费是从收到的币里扣的，
  // 所以直接吃单两个价都写：挂单价（OTC 页面上看到的那个）+ 算上手续费的价；扫单一次吃多张，只写均价并说明已含手续费
  // 站长 2026-11-25：「（含 1% 手续费合 851.465）」客户看不懂，还以为挂单的人也被收了手续费。改成说清楚三件事：
  // 对方挂的价是多少；手续费是吃单的一方付的、从哪里扣；挂单的一方不付
  var pxFee = function (dai, coin, buy) {
    if (!(coin > 0)) return "";
    var real = dai / coin;
    return "，对方挂单价 " + px3(buy ? real * 0.99 : real / 0.99) +
      '<br><small class="muted">' + (buy ? "吃单方付 1% 手续费（从买到的币里扣），算下来每枚合 " : "吃单方付 1% 手续费（从收到的 DAI 里扣），算下来每枚合 ") + px3(real) + "；挂单方不付手续费。</small>";
  };
  var pxAvg = function (dai, coin, buy) { return coin > 0 ? "，均价 " + px3(dai / coin) + "（已" + (buy ? "含" : "扣") + " 1% 手续费）" : ""; };
  // 链上留言：0 元交易，data = utf8("ailgns-msg:" + 文字)
  var MSG_PREFIX = "ailgns-msg:", GUESS_PREFIX = "ailgns-oracle-guess:", ANCHOR_PREFIX = "ailgns-oracle:";
  function decodeMsg(input) {
    if (!input || input.length < 2 + MSG_PREFIX.length * 2) return null;
    try {
      var bytes = new Uint8Array((input.slice(2).match(/../g) || []).map(function (x) { return parseInt(x, 16); }));
      var str = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return str.indexOf(MSG_PREFIX) === 0 ? str.slice(MSG_PREFIX.length).slice(0, 300) : null;
    } catch (e) { return null; }
  }
  function encodeMsg(txt) { return "0x" + Array.prototype.map.call(new TextEncoder().encode(MSG_PREFIX + txt), function (b) { return b.toString(16).padStart(2, "0"); }).join(""); }
  // 把一笔交易翻译成一句人话：返回 { ico, text }
  // 站长 2026-11-30：钱包里连着这个地址（钱包浏览器默认就连着）也算「自己看」——以前只认 OTC 页连上的，站长在钱包里看自己的运营钱包也被套成对外说法，找不到涡轮那笔卖出
  function isMe(a) { var k = (A.otcKit && A.otcKit.account && A.otcKit.account()) || (A.wallets && A.wallets.account && A.wallets.account()); return !!k && String(k).toLowerCase() === String(a).toLowerCase(); }
  // 🔧 运营地址对外的账本（站长 2026-11-10）：收入照原样，支出用婉转说法（买入托底 / 挂买单托底 / 注入奖池 / 运营维护支出）；站长自己连着钱包看照原样
  function translate(a, row) {
    var r = translate0(a, row);
    if (!r || !TEAM[a] || isMe(a)) return r;
    var t = row.tx; if (failed(t)) return r;
    var ms = moves(a, row.tr), to = t && t.to && t.to.hash ? t.to.hash.toLowerCase() : "";
    // 和 Helix 涡轮 / 算力 / 质押 / 治理合约打交道：照实写（「投入算力」「从涡轮领取」…）。以前运营钱包把 DAI 投入算力，被下面的通用规则写成
    //   「运营维护支出（服务器、节点、客服等日常维护）」，和事实不符（站长 2026-11-30 走涡轮那一笔）
    if (to && (BATCH_SEND[to] || STAKE_OF[to] || OTURB[to] || Object.keys(AWAY).some(function (k) { return AWAY[k] === to; }))) return r;
    var outs = ms.filter(function (m) { return m.dir === "out" && !m.nft; }), ins = ms.filter(function (m) { return m.dir === "in" && !m.nft; });
    var nat = t && Number(t.value) > 0 && ((t.from && t.from.hash) || "").toLowerCase() === a ? Number(t.value) / 1e18 : 0; // 原生 DAI 直接转账
    if (nat > 0 && !outs.length) outs.push({ dir: "out", sym: "DAI", v: nat, other: to });
    /* 官方做市机器人（站长 2026-11-17 晚：别的社区说它在砸盘，让我把账本「说漂亮一点，说在托底、护盘」）。
       我没有写「护盘」：它收来的币确实会卖进 DEX，链上谁都查得到，写成护盘一查就穿帮，反而坐实了「官方在骗人」。
       改成把每一笔照实写清楚——这才是对「砸盘」最有力的回应：它卖出的每一枚都是刚从本站客户手里买来的，团队没有抛过一枚自己的币，它手里也不留币。
       以前它在 DEX 的卖出会被下面的通用规则写成「运营维护支出」，那是错的 */
    if (A.BOT && a === A.BOT) {
      var bCoinOut = outs.filter(function (m) { return m.sym !== "DAI"; }), bDaiIn = ins.filter(function (m) { return m.sym === "DAI"; }).reduce(function (x, m) { return x + m.v; }, 0), bCoinIn = ins.filter(function (m) { return m.sym !== "DAI"; })[0];
      if (bCoinOut.length && bDaiIn > 0) return { ico: "🔁", text: "<b>对冲卖出</b> " + fmtN(bCoinOut.reduce(function (x, m) { return x + m.v; }, 0), bCoinOut[0].sym) + "，换回 " + fmtN(bDaiIn, "DAI") + "（这些币是刚从本站客户手里买来的；机器人不囤币，换回的 DAI 接着挂买单）" };
      if (bCoinIn && !outs.length) return { ico: "🛡️", text: "<b>买单成交</b>：有客户把 " + fmtN(bCoinIn.v, bCoinIn.sym) + " 卖给了机器人（机器人挂的买单接下了这笔卖出）" };
      if (!outs.length && bDaiIn > 0 && ins.some(function (m) { return C.otc[m.other]; })) return { ico: "↩️", text: "<b>撤回买单</b> " + fmtN(bDaiIn, "DAI") + "，按最新行情重新挂" };
    }
    if (!outs.length) { // 收入照原样；运营钱包之间互转的进账也说成内部调拨
      if (ins.length && ins.every(function (m) { return TEAM[m.other]; })) return { ico: "🔧", text: "<b>团队内部调拨</b> 收到 " + ins.map(function (m) { return fmtN(m.v, m.sym); }).join("、") + "（运营钱包之间划转）" };
      return r;
    }
    var daiOut = outs.filter(function (m) { return m.sym === "DAI"; }).reduce(function (x, m) { return x + m.v; }, 0), coinOut = outs.filter(function (m) { return m.sym !== "DAI"; })[0], coinIn = ins.filter(function (m) { return m.sym !== "DAI"; })[0];
    var list = outs.map(function (m) { return fmtN(m.v, m.sym); }).join("、");
    if (coinIn && daiOut > 0) return { ico: "🛡️", text: "<b>买入 " + esc(coinIn.sym) + " 托底</b>，花 " + fmtN(daiOut, "DAI") + " 买到 " + fmtN(coinIn.v, coinIn.sym) };
    // 用一键扫单 / 涡轮卖币、换回了 DAI：照实写成「一键扫单卖出」（一笔成交）。以前这里一律写成「挂单调节盘口，存入 … 到 OTC 托管合约」，
    //   还归进不涉及成交的那一类，站长 2026-11-30 用涡轮把 0.01 AiLGNS 换成 8.47 DAI 后「OTC 交易查不到」
    if ((C.sweep[to] || outs.some(function (m) { return C.sweep[m.other]; })) && ins.some(function (m) { return m.sym === "DAI"; })) return r;
    if (C.otc[to] || C.sweep[to] || outs.some(function (m) { return C.otc[m.other] || C.sweep[m.other]; })) {
      if (daiOut > 0) return { ico: "🛡️", text: "<b>挂买单托底</b>，存入 " + fmtN(daiOut, "DAI") + " 到 OTC 托管合约等人卖" };
      if (coinOut) return { ico: "⚖️", text: "<b>挂单调节盘口</b>，存入 " + fmtN(coinOut.v, coinOut.sym) + " 到 OTC 托管合约" };
    }
    if (outs.some(function (m) { return m.other === C.pool; })) return { ico: "🏆", text: "<b>注入预测奖池</b> " + list };
    if (outs.some(function (m) { return m.other === C.gen; })) return { ico: "🎁", text: "<b>注入创世分红奖池</b> " + list + "（普通域名的销售收入）" };
    if (outs.some(function (m) { return TEAM[m.other]; })) return { ico: "🔧", text: "<b>团队内部调拨</b> " + list + "（运营钱包之间划转）" };
    return { ico: "🔧", text: "<b>运营维护支出</b> " + list + "（服务器、节点、客服等日常维护）" };
  }
  function translate0(a, row) {
    var t = row.tx, ms = moves(a, row.tr), sel = t && (t.raw_input || "").slice(0, 10), to = t && t.to && t.to.hash ? t.to.hash.toLowerCase() : "", ok = !failed(t);
    var nftIn = ms.filter(function (m) { return m.nft && m.dir === "in"; })[0], nftOut = ms.filter(function (m) { return m.nft && m.dir === "out"; })[0];
    var daiIn = sumOf(ms, "in", "DAI"), daiOut = sumOf(ms, "out", "DAI");
    var coinIn = ms.filter(function (m) { return m.dir === "in" && !m.nft && m.sym !== "DAI"; })[0], coinOut = ms.filter(function (m) { return m.dir === "out" && !m.nft && m.sym !== "DAI"; })[0];
    var tfh = t && !ok ? tpHint(t) : null; // 第三方程序 / 第三方合约没成功：冲本站挂单的写「没吃到单」，别的写「和本站挂单无关」
    if (tfh) return { ico: "❌", text: (tfh.p ? "第三方程序" : "第三方合约") + (tfh.otc ? "这次<b>没吃到单</b>（币没动" : "这次的操作<b>没成功</b>，和本站挂单无关（币没动") + gasFeeTxt(t) + "）" + (t.hash ? '<br><span class="lg-why" data-h="' + esc(t.hash) + '">原因：查询中…</span>' : "") };
    // 给自己发的 0 金额交易（不动钱）：第三方程序的钱包出手前常这样发一笔；以前写成「与其他平台的合约交互」
    if (t && ok && to && to === lc(t.from) && !Number(t.value || 0) && (!t.raw_input || t.raw_input === "0x") && !ms.length) return { ico: "↻", text: "给自己发了一笔 0 金额的交易（不动钱）" };
    if (t && !ok) return { ico: "❌", text: (METHODS[sel] || TRIED[sel] ? "<b>" + (METHODS[sel] || TRIED[sel]) + "</b>没成功" : "这笔操作<b>没成功</b>") + "（币没动" + gasFeeTxt(t) + "）" + (t.hash ? '<br><span class="lg-why" data-h="' + esc(t.hash) + '">原因：查询中…</span>' : "") };
    // 🔮 预言家存证：客户自己写上链的预测 / 奖池钱包封卷后写的全期指纹
    var rawIn = t && t.raw_input && t.raw_input.length > 2 ? (function () { try { return decodeURIComponent(t.raw_input.slice(2).replace(/(..)/g, "%$1")); } catch (e) { return ""; } })() : "";
    var gm = rawIn.indexOf(GUESS_PREFIX) === 0 ? rawIn.slice(GUESS_PREFIX.length).match(/^(\d{4}-\d{2}-\d{2}):([\d.,]+)/) : null;
    if (gm) { var gday = gm[1], gps = gm[2].split(","), md = gday.slice(5).replace("-", "/"); return { ico: "🔮", cls: "lg-oracle", text: "<b>预言家链上存证</b>：" + (t.from && t.from.hash.toLowerCase() === a ? "我" : who(t.from.hash.toLowerCase())) + "预测 <b>" + md + " 期</b>揭晓价 <b>" + gps.join("、") + " DAI</b><span class=\"lg-orc\" data-day=\"" + gday + "\" data-ps=\"" + esc(gm[2]) + "\">…</span>" }; }
    var am = rawIn.indexOf(ANCHOR_PREFIX) === 0 ? rawIn.slice(ANCHOR_PREFIX.length).match(/^(\d{4}-\d{2}-\d{2}):([0-9a-f]{64})/) : null;
    if (am) return { ico: "🔗", cls: "lg-oracle", text: "<b>预言家封卷存证</b>：" + am[1].slice(5).replace("-", "/") + " 期全部预测的指纹 <span class=\"mono\">" + am[2].slice(0, 16) + "…</span> 写入链上（<a href=\"#/oracle\">去验证 ›</a>）" };
    var mtxt = t && to && !KNOWN[to] && !C.tokens[to] ? decodeMsg(t.raw_input) : null;
    if (mtxt) { var mfrom = (t.from && t.from.hash || "").toLowerCase(); return mfrom === a ? { ico: "💬", text: "给 " + who(to) + " <b>留言</b>：「" + esc(mtxt) + "」" } : { ico: "📬", text: who(mfrom) + " <b>给你留言</b>：「" + esc(mtxt) + "」" }; }
    // —— 自己没发交易、是别人的操作让钱进来：看那笔交易的方法，判断是「我的挂单成交」「手续费」还是「到期退回」（站长 2026-11-11）——
    // 合约里吃单的人把钱直接付给挂单人，所以以前这些都只显示成「收到 … 来自 …」
    if (!t && !nftIn && !nftOut) {
      var msel = (row.tr && row.tr[0] && row.tr[0].method) || "", FILLSEL = { "0x6fe4a448": 1, "0x934a9456": 1, "0xdb4361f1": 1, "0x9688b6ba": 1 };
      var viaBot = ms.some(function (m) { return C.sweep[m.other]; }), isFill = !!FILLSEL[msel] || viaBot || ms.some(function (m) { return TP[m.other] && TP[m.other].k; }); // 钱是名单里的第三方程序付的：它在本站 OTC 吃了我的单
      var inOtc = ms.filter(function (m) { return m.dir === "in" && C.otc[m.other]; })[0], feeTxt = inOtc && TEAM[a] ? "，另收手续费 " + fmtN(inOtc.v, inOtc.sym) : "";
      // 对方用「一键扫单」吃我的单：钱是扫单合约转过来的，看不出是谁（站长 2026-11-25：「扫单这边看不到买家钱包」）。
      //   先写「对方一键扫单」，页面画完再去查这笔交易是谁发的，补成「买家 / 卖家 某某（一键扫单）」，见 sweepFill
      var botTxt = function (x, role) { return C.sweep[x] ? (/撮合/.test(KNOWN[x] || "") ? "（自动撮合）" : '<span class="lg-swp" data-swp="' + esc(row.h || "") + '" data-role="' + role + '">（对方一键扫单）</span>') : ""; };
      var cpDai = ms.filter(function (m) { return m.dir === "in" && m.sym === "DAI" && !C.otc[m.other]; })[0];
      if (inOtc && msel === "0x34bfca5c") return { ico: "↩️", text: "<b>挂单到期</b>，自动退回 " + fmtN(inOtc.v, inOtc.sym) };
      if (isFill && daiIn && daiOut && !coinIn && !coinOut) return { ico: "🤖", text: "<b>自动撮合</b>：垫付 " + fmtN(daiOut, "DAI") + "，收回 " + fmtN(daiIn, "DAI") + (daiIn > daiOut ? "，赚 " + fmtN(daiIn - daiOut, "DAI") : "") };
      if (isFill && coinIn && !C.otc[coinIn.other] && !coinOut) return { ico: "✅", text: "<b>买单成交</b>，买入 " + fmtN(coinIn.v, coinIn.sym) + (botTxt(coinIn.other, "卖家") || "，卖家 " + who(coinIn.other)) + feeTxt };
      if (isFill && cpDai && !daiOut) return { ico: "✅", text: (cpDai.other === C.nmSweep ? "你的<b>域名卖出成交</b>，收到 " : "<b>卖单成交</b>，卖出收到 ") + fmtN(cpDai.v, "DAI") + (botTxt(cpDai.other, "买家") || "，买家 " + who(cpDai.other)) + feeTxt };
      if (inOtc && isFill && TEAM[a]) return { ico: "🪙", text: "<b>OTC 手续费收入</b> " + fmtN(inOtc.v, inOtc.sym) + "（" + esc(C.otc[inOtc.other]) + " 市场有人成交，合约自动扣的）" };
    }
    // —— LP 拼车官方批量直发合约（V2 订单防重 / V1，退款、541 分红、到期本金）——
    if (BATCH_SEND[to]) {
      var bOuts = ms.filter(function (m) { return m.dir === "out" && !m.nft; });
      var bIns = ms.filter(function (m) { return m.dir === "in" && !m.nft; });
      var bOfficial = lc(t && t.from) === LP_VAULT || bIns.some(function (m) { return m.other === LP_VAULT; });
      var bSum = function (l) {
        var o = [], k = Object.create(null);
        l.forEach(function (m) { if (!(m.sym in k)) { k[m.sym] = o.length; o.push({ sym: m.sym, v: 0 }); } o[k[m.sym]].v += m.v; });
        return o.map(function (x) { return fmtN(x.v, x.sym); }).join("、");
      };
      if (bOuts.length === 1) return { ico: "💸", text: "<b>" + (bOfficial ? "LP 拼车官方直发" : "批量合约直发") + "</b> " + fmtN(bOuts[0].v, bOuts[0].sym) + " 给 " + who(bOuts[0].other) + "（链上防重合约直发）" };
      if (bOuts.length > 1) return { ico: "💸", text: "<b>" + (bOfficial ? "LP 拼车官方批量直发" : "批量合约直发") + "</b>（共 " + bOuts.length + " 笔）：合计转出 " + bSum(bOuts) + "（链上防重合约直发）" };
      if (bIns.length) return { ico: "📥", text: "<b>" + (bOfficial ? "LP 拼车官方到账" : "批量合约到账") + "</b> " + bSum(bIns) + "（来自 " + who(bIns[0].other) + " · 链上防重直发）" };
      return { ico: "💸", text: "<b>" + (bOfficial ? "LP 拼车官方批量直发" : "批量防重直发合约交互") + "</b>（链上防重合约 · 退款 / 分红 / 到期本金）" };
    }
    // —— 一键扫单 / 自动撮合（合约替你一次吃多张单）——
    if (to === C.nmSweep || (!t && ms.some(function (m) { return m.other === C.nmSweep; }))) {
      var nftsIn = ms.filter(function (m) { return m.nft && m.dir === "in"; });
      if (nftsIn.length) return { ico: "🧹", text: "<b>域名一键扫单买入 " + nftsIn.length + " 个</b> " + nftsIn.slice(0, 3).map(nftTag).join("、") + (nftsIn.length > 3 ? " 等" : "") + (daiOut ? "，共付 " + fmtN(daiOut, "DAI") + "（含 3% 手续费）" : "") };
      if (!t && daiIn) return { ico: "✅", text: "你的<b>域名卖出成交</b>，收到 " + fmtN(daiIn, "DAI") + '<span class="lg-swp" data-swp="' + esc(row.h || "") + '" data-role="买家">（对方一键扫单）</span>' };
    }
    if (C.sweep[to] || (!t && ms.some(function (m) { return C.sweep[m.other]; }))) {
      if (coinIn && daiOut) return { ico: "🛒", text: "<b>一键扫单买入</b> " + fmtN(coinIn.v, coinIn.sym) + "，花了 " + fmtN(daiOut, "DAI") + pxAvg(daiOut, coinIn.v, true) };
      if (coinOut && daiIn) return { ico: "💰", text: "<b>一键扫单卖出</b> " + fmtN(coinOut.v, coinOut.sym) + "，收到 " + fmtN(daiIn, "DAI") + pxAvg(daiIn, coinOut.v, false) };
      if (coinIn) return { ico: "🛒", text: "<b>扫单买入</b>到账 " + fmtN(coinIn.v, coinIn.sym) };
      if (daiIn) return { ico: "💰", text: "<b>扫单卖出</b>到账 " + fmtN(daiIn, "DAI") };
      if (daiOut) return { ico: "🛒", text: "<b>一键扫单</b>，付出 " + fmtN(daiOut, "DAI") };
      return { ico: "⇄", text: "一键扫单操作" + (t && sel === "0x095ea7b3" ? "：授权（不扣钱）" : "") };
    }
    if (to === C.play) return { ico: "🎮", text: "<b>销毁乐园</b>" + (coinOut ? "：投入 " + fmtN(coinOut.v, coinOut.sym) : "：玩游戏 / 像素墙") };
    // —— OTC（币 / 卡牌）——
    if (C.otc[to]) {
      var mk = C.otc[to];
      if (sel === "0x6fe4a448" || sel === "0xd6febde8") { // 吃单 / 买
        if (coinIn && daiOut) return { ico: "🛒", text: "在 OTC <b>买入</b> " + fmtN(coinIn.v, coinIn.sym) + "，花了 " + fmtN(daiOut, "DAI") + pxFee(daiOut, coinIn.card ? 0 : coinIn.v, true) + (daiOut < 0.01 ? "<br><small class=\"muted\">金额极小：这是把一张挂单最后剩下的一点零头买走了（前面的成交除不尽留下的），不是出错，谁的钱都没有少。</small>" : "") };
        if (coinOut && daiIn) return { ico: "💰", text: "在 OTC <b>卖出</b> " + fmtN(coinOut.v, coinOut.sym) + "，收到 " + fmtN(daiIn, "DAI") + pxFee(daiIn, coinOut.card ? 0 : coinOut.v, false) };
        if (nftIn && daiOut) return { ico: "🛒", text: "在 OTC <b>买入</b>卡牌，花了 " + fmtN(daiOut, "DAI") };
      }
      if (sel === "0x9128a740" || sel === "0xca690ea2") { // 挂单
        if (coinOut) return { ico: "📌", text: "在 OTC <b>挂单卖出</b> " + fmtN(coinOut.v, coinOut.sym) + "（币先锁进合约，等买家）" };
        if (daiOut) return { ico: "📌", text: "在 OTC <b>挂单买入</b>，锁定 " + fmtN(daiOut, "DAI") + "（等卖家来成交）" };
        if (nftOut) return { ico: "📌", text: "在 OTC <b>挂单出售</b>卡牌" };
      }
      if (sel === "0x40e58ee5") return { ico: "↩️", text: "<b>撤单</b>，退回 " + (ms.filter(function (m) { return m.dir === "in"; }).map(function (m) { return m.nft ? "卡牌" : fmtN(m.v, m.sym); }).join("、") || "挂着的币") };
      if (!t && coinIn) return { ico: "✅", text: "你的 OTC <b>买单成交</b>，收到 " + fmtN(coinIn.v, coinIn.sym) + (daiIn ? "（多余的 DAI 也退回了）" : "") };
      if (!t && daiIn) return { ico: "✅", text: "你的 OTC <b>卖单成交</b>，收到 " + fmtN(daiIn, "DAI") };
      return { ico: "⇄", text: "OTC（" + esc(mk) + "）操作" + (METHODS[sel] ? "：" + METHODS[sel] : "") };
    }
    // —— 域名合约 ——
    if (to === NAMES.ailgns || to === NAMES.lgns) {
      if (sel === "0xd868a84f") return { ico: "🌐", text: "<b>注册域名</b> " + (nftTag(nftIn) || "") + (daiOut ? "，付 " + fmtN(daiOut, "DAI") : coinOut ? "，付 " + fmtN(coinOut.v, coinOut.sym) : "") };
      if (sel === "0x26e43e37") return { ico: "🔄", text: "<b>续费域名</b>" + (daiOut ? "，付 " + fmtN(daiOut, "DAI") : coinOut ? "，付 " + fmtN(coinOut.v, coinOut.sym) : "") + "（给谁的域名续费，名字还是原主人的）" };
      if (sel === "0x38e74feb") return { ico: "⭐", text: "<b>设置主名字</b>（以后别人看到这个地址就显示域名）" };
      if (sel === "0xeba36dbd") return { ico: "🔧", text: "<b>修改域名指向</b>的地址" };
      if (sel === "0xa22cb465" || sel === "0x095ea7b3") return { ico: "🔑", text: "<b>授权</b>域名市场代为转移域名（挂单前的准备，不花钱）" };
      if ((sel === "0x23b872dd" || sel === "0x42842e0e" || sel === "0xb88d4fde") && nftOut && nftOut.other === DEAD) return { ico: "🔥", text: "<b>销毁创世域名</b> " + nftTag(nftOut) + "（转进黑洞地址，永久拿不回；预言家领奖凭证，机器人核对后发奖）" };
      if (sel === "0x23b872dd" || sel === "0x42842e0e" || sel === "0xb88d4fde") return nftOut ? { ico: "🎁", text: "<b>转让域名</b> " + nftTag(nftOut) + " 给 " + who(nftOut.other) } : { ico: "📥", text: "<b>收到域名</b> " + nftTag(nftIn) + " 来自 " + who(nftIn && nftIn.other) };
    }
    // —— 域名市场 ——
    if (C.market[to]) {
      if (sel === "0xd6febde8") return { ico: "🛒", text: "<b>买入域名</b> " + nftTag(nftIn) + "，付 " + fmtN(daiOut, "DAI") + "（含 3% 手续费）" };
      if (sel === "0xca690ea2") return { ico: "🏷", text: "<b>域名挂单出售</b> " + nftTag(nftOut) + "（域名托管在市场合约，卖掉前随时可撤）" };
      if (sel === "0x40e58ee5") return { ico: "↩️", text: "<b>撤回域名挂单</b>，" + nftTag(nftIn) + " 退回钱包" };
      return { ico: "🏷", text: "域名市场操作" };
    }
    if (!t && daiIn && ms.some(function (m) { return C.market[m.other]; })) return { ico: "✅", text: "你的<b>域名卖出成交</b>，收到 " + fmtN(daiIn, "DAI") };
    // —— 借贷 ——
    if (C.loan[to]) {
      var L = { "0x2fedd319": ["🤝", "<b>抵押</b> " + (coinOut ? fmtN(coinOut.v, coinOut.sym) : "币") + " 发布借款单（等人出借 DAI）"], "0xa65e2cfd": ["💵", "<b>出借</b> " + fmtN(daiOut, "DAI") + " 给一张借款单（到期连本带息收回）"], "0x992001bd": ["📣", "<b>挂出借单</b>，锁定 " + fmtN(daiOut, "DAI") + "（等人来借）"], "0x4fd9efc4": ["💰", "<b>借到</b> " + fmtN(daiIn, "DAI") + (coinOut ? "，抵押 " + fmtN(coinOut.v, coinOut.sym) : "")], "0x371fd8e6": ["✅", "<b>还款</b> " + fmtN(daiOut, "DAI") + (coinIn ? "，取回抵押 " + fmtN(coinIn.v, coinIn.sym) : "")], "0x379607f5": ["⚖️", "<b>到期处置</b>：拿到 " + ms.filter(function (m) { return m.dir === "in"; }).map(function (m) { return fmtN(m.v, m.sym); }).join("、")], "0x40e58ee5": ["↩️", "<b>撤销借贷挂单</b>，退回 " + ms.filter(function (m) { return m.dir === "in"; }).map(function (m) { return fmtN(m.v, m.sym); }).join("、")] };
      if (L[sel]) return { ico: L[sel][0], text: L[sel][1] + "（" + esc(C.loan[to]) + " 借贷）" };
      return { ico: "🤝", text: "借贷操作（" + esc(C.loan[to]) + "）" };
    }
    if (!t && ms.some(function (m) { return C.loan[m.other]; })) return { ico: "✅", text: "借贷合约转来 " + ms.filter(function (m) { return m.dir === "in"; }).map(function (m) { return fmtN(m.v, m.sym); }).join("、") + "（对方还款 / 你的单成交 / 到期退回）" };
    // —— 普通转账、授权 ——
    if (a === C.gen && t && C.tokens[to] && sel === "0xa9059cbb" && firstOut(ms)) { var og = firstOut(ms); return { ico: "🎁", text: "<b>发放创世分红</b> " + fmtN(og.v, og.sym) + " 给 " + who(og.other) }; }
    if (t && C.tokens[to] && sel === "0xa9059cbb" && firstOut(ms)) { var o = firstOut(ms); return { ico: "💸", text: "<b>转出</b> " + fmtN(o.v, o.sym) + " 给 " + who(o.other) }; }
    if (t && C.tokens[to] && sel === "0x095ea7b3") return { ico: "🔑", text: "<b>授权</b> " + esc(C.tokens[to]) + "（允许合约在交易时扣币，本身不扣钱）" };
    if (t && (!t.raw_input || t.raw_input === "0x") && Number(t.value) > 0) return { ico: "💸", text: "<b>转出</b> " + fmtN(Number(t.value) / 1e18, "DAI") + " 给 " + who(to) };
    if (!t && ms.length) {
      var mi = ms.filter(function (m) { return m.dir === "in"; })[0];
      if (mi) {
        if (a === C.gen && TEAM[mi.other]) return { ico: "🎁", text: "<b>注入分红奖池</b> " + fmtN(mi.v, mi.sym) + "（普通域名的销售收入，团队钱包转入）" };
        if (mi.other === C.gen) return { ico: "🎁", text: "<b>创世分红到账</b> " + fmtN(mi.v, mi.sym) + "（分红奖池发放）" };
        if (TEAM[mi.other]) return { ico: "🔧", text: "<b>运营费用支出</b> " + fmtN(mi.v, mi.sym) + "（服务器、节点、客服等运营维护）" };
        if (mi.other === C.pool) return { ico: "🏆", text: "<b>预言家奖金到账</b> " + fmtN(mi.v, mi.sym) + "（奖池钱包发放）" };
        if (mi.other === LP_VAULT) return { ico: "📥", text: "<b>LP 拼车官方到账</b> " + fmtN(mi.v, mi.sym) + "（来自 " + who(mi.other) + " · 退款 / 分红 / 到期本金）" };
        return { ico: "📥", text: "<b>收到</b> " + (mi.nft ? "域名 " + nftTag(mi) : fmtN(mi.v, mi.sym)) + " 来自 " + who(mi.other) };
      }
    }
    // —— 别人替这个钱包发的交易（工单 #559，2026-11-30）：钱包开了 EIP-7702「智能账户」、委托给了合约，别的地址可以替它操作
    //   （被盗钱包抢救、钱包 App 的自动化都是这样）。以前写成「在其他平台用 X 换了 Y」「与其他平台的合约交互」，客户看不出钱转去了哪里，
    //   以为「转出记录不见了」。现在照实写：收到多少、转给了谁，谁替它发起的；一分钱没动的折叠进「不涉及钱的操作」
    if (t && to === a && lc(t.from) !== a && t.to && t.to.proxy_type === "eip7702") { // 只认浏览器标了 EIP-7702 委托的钱包（别的合约地址不算，审查 2026-11-30）
      var dIn = ms.filter(function (m) { return m.dir === "in" && !m.nft; }), dOut = ms.filter(function (m) { return m.dir === "out" && !m.nft; });
      var nIn = ms.filter(function (m) { return m.dir === "in" && m.nft; }), nOut = ms.filter(function (m) { return m.dir === "out" && m.nft; }), natIn = Number(t.value || 0) / 1e18;
      var bySym = function (l) { var o = [], k = {}; l.forEach(function (m) { if (!(m.sym in k)) { k[m.sym] = o.length; o.push({ sym: m.sym, v: 0 }); } o[k[m.sym]].v += m.v; }); return o.map(function (x) { return fmtN(x.v, x.sym); }).join("、"); };
      var srcs = {}; dIn.forEach(function (m) { srcs[m.other] = 1; }); var ns = Object.keys(srcs);
      var dests = {}, order = []; dOut.forEach(function (m) { if (!dests[m.other]) { dests[m.other] = []; order.push(m.other); } dests[m.other].push(m); });
      var parts = [];
      if (natIn > 0) parts.push("收到 " + fmtN(natIn, "DAI") + " 来自 " + who(lc(t.from)));
      if (dIn.length) parts.push("收到 " + bySym(dIn) + (ns.length === 1 ? " 来自 " + who(ns[0]) : "（来自 " + ns.length + " 个地址）"));
      nIn.forEach(function (m) { parts.push("收到域名 " + nftTag(m) + " 来自 " + who(m.other)); });
      order.forEach(function (d) { parts.push("转给 " + who(d) + " " + bySym(dests[d])); });
      nOut.forEach(function (m) { parts.push("把域名 " + nftTag(m) + " 转给 " + who(m.other)); });
      var note = '<br><small class="muted">这个钱包已委托给合约（EIP-7702），由下面这个地址代为发起：' + who(lc(t.from)) + "</small>";
      if (!parts.length) return { ico: "🤖", text: "<b>代操作</b>：这次没有动钱" + note };
      return { ico: dOut.length ? "📤" : "📥", text: "<b>代操作</b>：" + parts.join("；") + note };
    }
    // 不是本站的合约（DEX、质押、跨链桥等）：按币的进出说人话，不装懂
    var EXT = { "0xa694fc3a": "质押", "0x2e1a7d4d": "赎回", "0x3d18b912": "领取收益", "0x38ed1739": "DEX 兑换", "0x7ff36ab5": "DEX 兑换", "0x18cbafe5": "DEX 兑换", "0x8803dbee": "DEX 兑换", "0xe8e33700": "添加流动性", "0xbaa2abde": "移除流动性", "0x44483d53": "移除流动性", "0x47e7ef24": "质押 LP", "0xef693bed": "撤出 LP 质押",
      "0x5c11d795": "DEX 兑换", "0x791ac947": "DEX 兑换", "0xb6f9de95": "DEX 兑换", "0x4a25d94a": "DEX 兑换", "0xfb3bdb41": "DEX 兑换", "0x022c0d9f": "DEX 兑换" }; // 后 6 个：带手续费币的兑换、直接调池子（审查 2026-11-30 补）
    if (t && !KNOWN[to] && ms.length) {
      var ins = ms.filter(function (m) { return m.dir === "in" && !m.nft; }), outs = ms.filter(function (m) { return m.dir === "out" && !m.nft; }), lab = EXT[sel] || "其他平台";
      var sameTok = !EXT[sel] && !TRIED[sel] && ins.length && outs.length && outs.every(function (m) { return ins.some(function (n) { return n.ca === m.ca; }); }) && ins.every(function (n) { return outs.some(function (m) { return m.ca === n.ca; }); });
      if (sameTok) return { ico: "📤", text: "在<b>" + lab + "</b>收到 " + ins.map(function (m) { return fmtN(m.v, m.sym); }).join("、") + "，又转给 " + outs.map(function (m) { return who(m.other) + " " + fmtN(m.v, m.sym); }).join("、") + "（非本站）" }; // 工单 #559：同一种币进来又出去不是「换币」
      if (ins.length && outs.length) return { ico: "🔁", text: "在<b>" + lab + "</b>用 " + outs.map(function (m) { return fmtN(m.v, m.sym); }).join("、") + " 换了 " + ins.map(function (m) { return fmtN(m.v, m.sym); }).join("、") + "（非本站）" };
      if (outs.length) return { ico: "📤", text: "<b>" + (EXT[sel] || "转入其他平台") + "</b> " + outs.map(function (m) { return fmtN(m.v, m.sym); }).join("、") + "（非本站合约）" };
      if (ins.length) return { ico: "📥", text: "从<b>" + lab + "</b>收到 " + ins.map(function (m) { return fmtN(m.v, m.sym); }).join("、") + "（非本站合约）" };
    }
    // —— 官方合约（站长 2026-11-28「账本看不到客户在 Anubis 链上的情况」）：质押、治理锁仓、涡轮、算力按币的进出说人话；对不上的照旧走下面的通用说法，不装懂 ——
    if (t && (STAKE_OF[to] || OTURB[to] || to === AWAY.ve || to === AWAY.turbine || to === AWAY.vault || to === AWAY.airdrop || to === AWAY.lpMgr || to === AWAY.lfeo || to === AWAY.power)) {
      var oIn = ms.filter(function (m) { return m.dir === "in" && !m.nft; }), oOut = ms.filter(function (m) { return m.dir === "out" && !m.nft; });
      var lst = function (l) { return l.map(function (m) { return fmtN(m.v, m.sym); }).join("、"); };
      if (STAKE_OF[to]) {
        var sn = "官方" + (/^\d/.test(STAKE_OF[to]) ? " " : "") + STAKE_OF[to] + "质押"; // 整句放进一个粗体里：英文 / 韩文词典能整句对上（拆开逐词换会很别扭）
        if (oOut.length && !oIn.length) return { ico: "🔒", text: "<b>存入" + sn + "</b> " + lst(oOut) };
        if (oIn.length && !oOut.length) return { ico: "🔓", text: "<b>从" + sn + "取出</b> " + lst(oIn) };
      }
      if (to === AWAY.ve) {
        if (oOut.length && !oIn.length) return { ico: "🗳", text: "<b>治理锁仓（veAiLGNS）锁入</b> " + lst(oOut) };
        if (oIn.length && !oOut.length) return { ico: "🔓", text: "<b>从治理锁仓领回</b> " + lst(oIn) };
      }
      if (to === AWAY.turbine) { // 链上实际走法见 turbine.js：激活 = 付 DAI 按市价买同样数量马上到账，排放的那一份锁 24 小时
        if (oOut.length && oIn.length) return { ico: "🌀", text: "<b>激活涡轮</b>：付 " + lst(oOut) + "，马上到账 " + lst(oIn) + "（排放的那一份锁 24 小时后再领）" };
        if (oIn.length && !oOut.length) return { ico: "🌀", text: "<b>从 Helix 涡轮领取</b> " + lst(oIn) };
      }
      if ((to === AWAY.vault || to === AWAY.airdrop || to === AWAY.lpMgr) && !ms.length) return { ico: "🌀", text: "<b>" + (to === AWAY.vault ? "领取社区排放" : to === AWAY.lpMgr ? "领取 LP 池排放" : "领取 LP 空投") + "</b>（领进涡轮，激活后到账）" };
      if (to === AWAY.lfeo && oIn.length && !oOut.length) return { ico: "🌀", text: "<b>领取 LFEO 仓位奖励</b> " + lst(oIn) };
      if (to === AWAY.power && oOut.length && !oIn.length) return { ico: "⚡", text: (oOut.some(function (m) { return m.sym !== "DAI"; }) ? "<b>销毁换算力</b>：" : "<b>投入算力</b>：") + lst(oOut) };
      if (OTURB[to] && oOut.length && oIn.length) return { ico: "🌀", text: "<b>官方" + OTURB[to] + "</b>：付 " + lst(oOut) + "，收到 " + lst(oIn) };
      if (OTURB[to] && oIn.length && !oOut.length) return { ico: "🌀", text: "<b>官方" + OTURB[to] + "</b>：收到 " + lst(oIn) };
    }
    var k = KNOWN[to];
    return { ico: "🔧", text: (k ? "与「" + esc(k) + "」交互" : (EXT[sel] ? EXT[sel] + "（其他平台）" : "与其他平台的合约交互")) + (METHODS[sel] ? "：" + METHODS[sel] : "") + (ms.length ? "，" + ms.map(function (m) { return (m.dir === "in" ? "收到 " : "付出 ") + (m.nft ? "域名" : fmtN(m.v, m.sym)); }).join("、") : "") };
  }
  // 站长 2026-11-11：每一笔给一个简单判断（买入 AiLGNS / 卖出 AiLGNS / 挂单…），一眼扫过去就知道干了什么
  function tagOf(r) {
    var full = String(r.text).replace(/<[^>]+>/g, ""), s = full.replace(/（[^）]*）/g, ""), sym = (s.match(/AiLGNS|gLGNS|LGNS/) || [""])[0], i = r.ico; // 括号里是补充说明，不参与判断
    var what = /域名/.test(s) ? "域名" : /卡牌/.test(s) ? "卡牌" : sym ? " " + sym : "";
    if (i === "❌") return ["没成功", "bad"];
    if (i === "💬" || i === "📬") return ["留言", "etc"];
    if (/代操作/.test(s)) return ["代操作", "etc"];
    if (i === "🔮" || i === "🔗") return ["预测", "game"];
    if (i === "🔑" || /授权（/.test(full)) return ["授权", "etc"];
    if (i === "🎮") return ["游戏", "game"];
    if (/手续费收入/.test(s)) return ["手续费收入", "in"];
    if (/自动撮合：/.test(s)) return ["自动撮合", "buy"];
    if (/借贷|借款单|出借/.test(s)) return ["借贷", "loan"];
    if (i === "↩️") return [/到期/.test(s) ? "到期退回" : "撤单", "wait"];
    var s0 = s.replace(/对方挂单价|挂单方|挂单人/g, ""); // 站长 2026-12-01：接别人的单（「…，对方挂单价 859.350 · 挂单方不付手续费」）以前被这里认成「挂卖单」，客户以为是自己挂的那张单只回来 1188
    if (/挂单|挂买单|挂出/.test(s0) && !/成交/.test(s0)) return [/买入|买单/.test(s0) ? "挂买单" : /卖|出售/.test(s0) ? "挂卖单" : "挂单", "wait"];
    if (/买单成交|买入|托底/.test(s)) return ["买入" + what, "buy"];
    if (/卖单成交|卖出/.test(s)) return ["卖出" + (what || "成交"), "sell"];
    if (/奖金到账/.test(s)) return ["奖金到账", "in"];
    if (/创世分红到账/.test(s)) return ["分红到账", "in"]; // 🎁 创世分红（2026-12-02）：以前「奖池」两个字被下一行认成「预测」
    if (/注入分红奖池/.test(s)) return ["奖池进账", "in"];
    if (/注入创世分红奖池|发放创世分红/.test(s)) return ["创世分红", "out"];
    if (/预言家|预测|奖池/.test(s)) return ["预测", "game"];
    if (/销毁/.test(s)) return ["销毁", "out"];
    if (/注册域名/.test(s)) return ["注册域名", "name"];
    if (/续费域名/.test(s)) return ["续费域名", "name"];
    if (/收到域名/.test(s)) return ["收到域名", "in"];
    if (/转让域名/.test(s)) return ["转让域名", "out"];
    if (/域名/.test(s)) return ["域名", "name"];
    if (/存入官方.*质押|治理锁仓.*锁入/.test(s)) return ["质押", "wait"];
    if (/从官方.*质押取出|从治理锁仓领回/.test(s)) return ["取回", "in"];
    if (/领取社区排放|领取 LP 空投/.test(s)) return ["领排放", "in"];
    if (/激活涡轮|涡轮领取|^官方[^：]*涡轮[^：]*：付/.test(s)) return ["涡轮", "buy"];
    if (/投入算力/.test(s)) return ["算力", "out"];
    if (/LP 拼车官方到账/.test(s)) return ["LP 到账", "in"];
    if (/LP 拼车官方(批量)?直发/.test(s)) return ["LP 直发", "out"];
    if (/运营|调拨/.test(s)) return ["运营", "etc"];
    if (/换了|兑换|其他平台|非本站/.test(s)) return ["其他平台", "etc"];
    if (/转出|付出/.test(s)) return ["转出", "out"];
    if (/收到|转来|到账/.test(s)) return ["收款", "in"];
    if (/OTC/.test(s)) return ["OTC 操作", "etc"];
    return ["其他", "etc"];
  }
  var DIR = { "🔓": "in", "🌀": "trade", "🪙": "in", "🤖": "trade",  "📥": "in", "🏆": "in", "🎁": "in", "↩️": "in", "💸": "out", "📤": "out", "🔥": "out", "🛒": "trade", "💰": "trade", "✅": "trade", "⇄": "trade", "🔄": "trade", "🔁": "trade", "❌": "bad" };
  function rowHtml(a, row) {
    var r = row.wait ? { ico: "⏳", text: "这一笔的币还没读到（这个钱包记录多，正在往前翻）· 点右边「详情」能看完整明细" } : translate(a, row), tg = tagOf(r), money = row.wait || (row.tr && row.tr.length) || (row.tx && row.tx.value && Number(row.tx.value) > 0) || /收到|付出|转出|转入|买入|卖出|成交|退回|注册|续费/.test(r.text); // 工单 #559
    var hRef = "#/scan/" + row.h + (/^0x[0-9a-f]{40}$/i.test(a) ? "/" + a.toLowerCase() : ""), otcFill = /卖单成交|买单成交/.test(r.text);
    return '<div class="lg-row" data-h="' + esc(String(row.h || "").toLowerCase()) + '" data-kind="' + (r.cls ? "money" : money ? "money" : "other") + (r.cls ? '" data-cls="' + r.cls : "") + (DIR[r.ico] ? '" data-dir="' + DIR[r.ico] : "") + (otcFill ? '" data-otcfill="1' : "") + '"><span class="lg-ico">' + r.ico + '</span><div class="lg-main"><span class="lg-tag lg-k-' + tg[1] + '">' + tg[0] + '</span><div class="lg-txt">' + r.text + '</div><small>' + bj(row.t) + '</small></div><a class="lg-link" href="' + hRef + '" title="看详情">详情 ›</a></div>';
  }
  // 站长 2026-11-11：流水不要全折叠，先露最新 5 条，其余点「展开」再看
  function clipLg(box) {
    var open = !!box.getAttribute("data-open"), all = !!box.getAttribute("data-all"), vis = 0, hid = 0;
    box.querySelectorAll(".lg-row").forEach(function (r) {
      var counts = (all || r.getAttribute("data-kind") !== "other") && !r.classList.contains("lg-grp"); if (counts) vis++; // 收进挂单那一行的成交不算数
      var cut = !open && counts && vis > 5; if (cut) hid++;
      r.classList.toggle("lg-fold", cut); r.classList.toggle("lg-end", !open && counts && vis === 5);
    });
    box.classList.toggle("sc-clip", !open);
    var ub = box.querySelector(".sc-unfold"), hb = document.getElementById("sc-hbtn"), more = hid || box.querySelector(".sc-more") || box.querySelector(".sc-other");
    if (ub && (open || !more)) { ub.remove(); ub = null; }
    if (!open && more && !ub) { ub = document.createElement("button"); ub.type = "button"; ub.className = "sc-unfold"; ub.textContent = "展开看更多 ▾"; ub.onclick = function () { box.setAttribute("data-open", "1"); clipLg(box); }; box.appendChild(ub); }
    if (hb) { hb.hidden = !open; hb.onclick = function () { box.removeAttribute("data-open"); clipLg(box); var c = box.closest(".card"); if (c) window.scrollTo({ top: c.getBoundingClientRect().top + window.pageYOffset - 70, behavior: "smooth" }); }; }
  }
  /* 📦 一张挂单卖了多少钱（站长 2026-11-28 转客户反馈：「挂了一个卖单卖 1 个，回头看不知道卖了多少钱；被分成很多单成交，
     客户查订单只想知道这一单一共卖了多少钱；分了几单应该在订单详情里表现」）
     账本本来「一笔交易一行」：同一张挂单被分几次吃掉，就是好几行「卖单成交」，看不出属于哪张单、一共多少。
     现在：从官方浏览器的日志接口（走 /api/bs 代理，30 秒边缘缓存；RPC 的 eth_getLogs 一次最多查 5000 个区块，查不了全部历史）读
       这个钱包在各 OTC 市场挂过的单（Created），和每张单的成交 / 结束（Filled / Closed）→
       ① 账本里「挂卖单 / 挂买单」那一行直接写：卖出多少、一共收到多少 DAI、均价、分几笔；那几行成交收进这一行（点「看明细」展开），不再单独占行
       ② 点这张挂单的「详情」：列出每一笔成交和合计 ③ 点某一笔成交的「详情」：写明它属于哪张挂单，能跳回整张单
     只读不写。读不到（接口慢、出错）就照旧一笔一行；机器人 / 运营地址挂单成千上万，不做。
     几个 OTC 市场是同一套合约，事件一样（2026-11-28 逐个核过）。 */
  var OTC_M = { "0x4e730be6d46be71223ded5a32dc45799f6d4bc15": { sym: "AiLGNS", dec: 18 }, "0xb6a7a3be9a17ad241665ab9bddbd9a573d488818": { sym: "LGNS", dec: 9 }, "0x2b0ab121d60f823fffc4cef75af26055df388e2b": { sym: "gLGNS", dec: 18 },
    "0xfeeaa5f8a104836d15b492399b2ea587a41c4771": { sym: "LP", dec: 18 }, "0x0fddaa1a312699b2ae43e2b43d8f7595087e21d0": { sym: "RM", dec: 9 }, "0x5449ad74dd30360ee2f77e0a82a69053e3c48993": { sym: "fLGNS", dec: 18 } };
  var OTC_EV = { created: "0xabeda1aaf527ebcdd00999e25c2ae410eec4a6098fe233573eb8d956dd149bff", filled: "0x69c74c6fcd53500d036d8a37cc9514fb69b660b99d36728e8aba82e7a53b055d", closed: "0xec091cd14d8a8ba29bf6a14340c9c648295a414a131bd9ad694b621358842776" };
  // 只跳过挂单成千上万的自动化机器人 / 奖池 / 旧分账合约；人工运营与合伙人钱包照常按「一单一行」合并分笔成交（工单 #1024）
  var NO_GRP = { "0x06cc2a46d7ad17496c2de9c61362808e06b44437": 1, "0x89dd06754bb239b6c4c92bc47c8fa72889084e27": 1, "0x728f7ecb50760d4655b71753b58dd478c09646c2": 1,
    "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3": 1, "0xeee877c1b6285b82890bdcd027d2715f658ecf23": 1, "0xcc274e07847a6a86917b6ccd4e67706170d4036f": 1 };
  var ordCache = {}, ordById = {}, lastListHash = "", lastListAddr = "";
  function logsQ(q, tries, fromBlk) {
    var left = tries == null ? 2 : tries, fb = fromBlk == null ? 0 : fromBlk;
    return viaProxy("/api?module=logs&action=getLogs&fromBlock=" + fb + "&toBlock=latest&" + q).then(function (j) {
      if (j && Array.isArray(j.result)) return j.result;
      if (left > 0) return new Promise(function (ok) { setTimeout(ok, 650 * (3 - left)); }).then(function () { return logsQ(q, left - 1, fb); });
      return [];
    }, function (e) {
      if (left > 0) return new Promise(function (ok) { setTimeout(ok, 650 * (3 - left)); }).then(function () { return logsQ(q, left - 1, fb); });
      throw e;
    });
  }
  function logsAllQ(q) {
    var out = [], seen = {};
    function step(fb, n) {
      return logsQ(q, 2, fb).then(function (ls) {
        ls.forEach(function (l) {
          var k = String(l.transactionHash || "").toLowerCase() + ":" + String(l.logIndex != null ? l.logIndex : "");
          if (seen[k]) return; seen[k] = 1; out.push(l);
        });
        if (ls.length < 1000 || n >= 4) return out;
        var last = parseInt(ls[ls.length - 1].blockNumber, 16);
        return step(last > fb ? last : fb + 1, n + 1);
      });
    }
    return step(0, 1);
  }
  function wds(d) { return String(d || "").slice(2).match(/.{64}/g) || []; }
  function ordMake(otc, l) { var w = wds(l.data); return { otc: otc, id: BigInt(l.topics[1]).toString(), maker: "0x" + String((l.topics || [])[2] || "").slice(-40).toLowerCase(), h: String(l.transactionHash).toLowerCase(), ts: Number(l.timeStamp || 0) * 1000, sell: !!w[0] && w[0].slice(-1) === "1", give: BigInt("0x" + (w[1] || "0")), want: BigInt("0x" + (w[2] || "0")), exp: Number(BigInt("0x" + (w[3] || "0"))) }; }
  function ordersOf(otc, a) { // 这个钱包在这个市场挂过的所有单（新的在后；超过 1000 条自动向后翻页防截断最新挂单）
    var k = otc + ":" + a;
    return ordCache[k] || (ordCache[k] = logsAllQ("address=" + otc + "&topic0=" + OTC_EV.created + "&topic2=0x" + u256(a) + "&topic0_2_opr=and").then(function (ls) {
      var seen = {}, res = [];
      ls.forEach(function (l) {
        var o = ordMake(otc, l), idK = otc + ":" + o.id;
        if (seen[idK]) return; seen[idK] = 1;
        ordById[idK] = ordById[idK] || o;
        res.push(ordById[idK]);
      });
      return res;
    }, function (e) { delete ordCache[k]; throw e; }));
  }
  function ordEvents(o) { // 这张单的每一笔成交、怎么结束的（遇到上游偶发限流返回空数组时绝不缓存脏空结果）
    return o.evp || (o.evp = logsQ("address=" + o.otc + "&topic1=0x" + u256(o.id)).then(function (ls) {
      if (!ls.length) { delete o.evp; return null; }
      o.fills = []; o.closed = null;
      var seenF = {};
      ls.forEach(function (l, idx) {
        var t0 = String(l.topics[0]).toLowerCase(), w = wds(l.data), h = String(l.transactionHash).toLowerCase(), ts = Number(l.timeStamp || 0) * 1000;
        var blk = parseInt(l.blockNumber || "0", 16) || 0, li = parseInt(l.logIndex || "0", 16) || idx;
        if (t0 === OTC_EV.filled) {
          var fk = h + ":" + li; if (seenF[fk]) return; seenF[fk] = 1;
          o.fills.push({ h: h, ts: ts, blk: blk, li: li, tk: "0x" + String((l.topics || [])[2] || "").slice(-40).toLowerCase(), amt: BigInt("0x" + w[0]), paid: BigInt("0x" + w[1]), left: BigInt("0x" + w[3]) });
        } else if (t0 === OTC_EV.closed) o.closed = { h: h, ts: ts, back: BigInt("0x" + w[0]), exp: !!w[1] && w[1].slice(-1) === "1" };
      });
      o.fills.sort(function (x, y) { return (x.ts - y.ts) || (x.blk - y.blk) || (x.li - y.li); });
      return o;
    }, function (e) { delete o.evp; throw e; }));
  }
  function d2(v) { return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function ordSum(o) { // 合计：give 是挂出去的（卖单是币，买单是 DAI），paid 是挂单人收到的（卖单是 DAI，买单是币）
    var m = OTC_M[o.otc], gd = o.sell ? m.dec : 18, pd = o.sell ? 18 : m.dec, did = 0n, got = 0n;
    o.fills.forEach(function (f) { did += f.amt; got += f.paid; });
    var left = o.closed ? 0n : o.fills.length ? o.fills[o.fills.length - 1].left : o.give;
    var s = { sym: m.sym, give: big(o.give, gd), did: big(did, gd), got: big(got, pd), left: big(left, gd), back: o.closed ? big(o.closed.back, gd) : 0, n: o.fills.length, gd: gd, pd: pd };
    s.coin = o.sell ? s.did : s.got; s.dai = o.sell ? s.got : s.did; s.px = s.coin > 0 ? s.dai / s.coin : 0;
    s.want = big(o.want, o.sell ? 18 : m.dec); s.ask = o.sell ? (s.give ? s.want / s.give : 0) : (s.want ? s.give / s.want : 0); // 挂的单价
    s.all = o.fills.length > 0 && !(o.closed && o.closed.back > 0n) && left === 0n; // 全部成交
    s.open = !o.closed && left > 0n && o.exp * 1000 > Date.now();
    return s;
  }
  function ordLine(o, s) { // 一句话：这张单的结果
    var cs = esc(s.sym), half = function (x) { return fmtA(x) + " " + cs; };
    if (!s.n) return o.closed ? (o.closed.exp ? "⏰ 到期没成交，" : "↩️ 没成交，已撤单，") + (o.sell ? half(s.back) : d2(s.back) + " DAI") + " 已退回钱包" : s.open ? "⏳ 还没成交，挂着等" + (o.sell ? "买家" : "卖家") : "⏰ 已到期，等退回";
    var head = o.sell
      ? (s.all ? "✅ <b>已全部卖出</b> " + half(s.coin) : "已卖出 <b>" + fmtA(s.coin) + "</b> / " + half(s.give)) + "，一共收到 <b>" + d2(s.dai) + " DAI</b>"
      : (s.all ? "✅ <b>已全部买到</b> " + half(s.coin) : "已买到 <b>" + fmtA(s.coin) + " " + cs + "</b>") + "，一共花了 <b>" + d2(s.dai) + " DAI</b>" + (s.all ? "" : "（挂了 " + d2(s.give) + " DAI）");
    var tail = s.all ? "" : s.open ? " · 还剩 " + (o.sell ? half(s.left) : d2(s.left) + " DAI") + " 在挂" : o.closed ? " · 剩下的 " + (o.sell ? half(s.back) : d2(s.back) + " DAI") + (o.closed.exp ? " 到期" : " 撤单") + "退回了" : " · 已到期，剩下的等退回";
    return head + "（均价 " + px3(s.px) + "）" + tail;
  }
  function px3(v) { return v >= 1 ? v.toFixed(3) : String(Number(v.toPrecision(3))); } // 单价：1 以下留 3 位有效数字（0.0654 以前显示成 0.065）
  function ordFillRows(o, s, focus) { // 每一笔成交（订单详情里的明细），第三行写吃单方是谁（站长 2026-11-29：以前写死「不同的买家各吃了一部分」，其实常是同一个程序吃了好几笔）
    var fSfx = focus && /^0x[0-9a-f]{40}$/i.test(focus) ? "/" + focus.toLowerCase() : "";
    return o.fills.map(function (f, i) {
      var c = big(o.sell ? f.amt : f.paid, o.sell ? s.gd : s.pd), d = big(o.sell ? f.paid : f.amt, o.sell ? s.pd : s.gd), x = /^0x[0-9a-f]{40}$/.test(f.tk || "") ? f.tk : "";
      var by = x ? '<small class="lg-ofby">' + (o.sell ? "买家 " : "卖家 ") + (C.sweep[x] ? (/撮合/.test(KNOWN[x] || "") ? "自动撮合" : "一键扫单") : who(x)) + "</small>" : "";
      return '<a class="lg-of" data-h="' + esc(String(f.h || "").toLowerCase()) + '" href="#/scan/' + f.h + fSfx + '"><span>' + (i + 1) + ". " + (f.ts ? bj(f.ts) : "") + "</span><span>" + (o.sell ? "卖出 " : "买到 ") + fmtA(c) + " " + esc(s.sym) + (o.sell ? " → 收到 <b>" : " · 花了 <b>") + d2(d) + " DAI</b>" + by + "</span><i>›</i></a>";
    });
  }
  function ordFills(o, s, cur, focus) { // cur：交易页上「就是这一笔」。多于 6 笔先露 5 笔（这一笔一定露出来），其余点「再看 N 笔」
    var rows = ordFillRows(o, s, focus), hid = 0;
    if (!cur || rows.length <= 6) return rows.join("");
    return rows.map(function (r, i) { if (i < 5 || o.fills[i].h === cur) return r; hid++; return r.replace('<a class="lg-of"', '<a class="lg-of" hidden'); }).join("") + (hid ? '<button type="button" class="lg-ofm">再看 ' + hid + " 笔 ▾</button>" : "");
  }
  function ordPaint(box, o, a) { // 账本里：挂单那一行写上结果；属于这张单的成交行全部收进这一行（跨页成交也自动合成一张主单行）
    if (!o || !o.fills) return;
    var s = ordSum(o), lf = null, at = null;
    for (var fi = o.fills.length - 1; fi >= 0; fi--) {
      var candF = o.fills[fi];
      if (candF.h === o.h) continue;
      var candEl = box.querySelector('.lg-row[data-h="' + candF.h + '"]');
      if (candEl) { lf = candF; at = candEl; break; }
    }
    var row = box.querySelector('.lg-row[data-h="' + o.h + '"]');
    var maskedTeam = !!(a && TEAM[a] && !isMe(a));
    if (!row) {
      // 挂单本身已翻到更早的页，但它的几笔成交在当前页：在最新成交位置合成一张干净主单行，避免多笔分单刷屏（工单 #1024）
      if (!at || !s.n) return;
      var hRef = "#/scan/" + o.h + (/^0x[0-9a-f]{40}$/i.test(a || "") ? "/" + String(a).toLowerCase() : "");
      var baseTxt = maskedTeam
        ? (o.sell ? "<b>挂单调节盘口</b>，存入 " + fmtN(s.give, s.sym) + " 到 OTC 托管合约" : "<b>挂买单托底</b>，存入 " + fmtN(s.give, "DAI") + " 到 OTC 托管合约")
        : (o.sell ? "在 OTC <b>挂单卖出</b> " + fmtN(s.give, s.sym) : "在 OTC <b>挂单买入</b>，锁定 " + fmtN(s.give, "DAI"));
      var synth = document.createElement("div");
      synth.className = "lg-row";
      synth.setAttribute("data-h", o.h);
      synth.setAttribute("data-kind", "money");
      synth.setAttribute("data-dir", "trade");
      synth.setAttribute("data-ord-synth", "1");
      synth.innerHTML = '<span class="lg-ico">' + (s.all ? "✅" : "🔄") + '</span><div class="lg-main"><span class="lg-tag lg-k-' + (s.all ? (o.sell ? "sell" : "buy") : "wait") + '">' + (o.sell ? "卖单" : "买单") + (s.all ? " · 已成交" : " · 部分成交") + '</span><div class="lg-txt">' + baseTxt + '</div><small>' + (o.ts ? bj(o.ts) : "") + '</small></div><a class="lg-link" href="' + hRef + '" title="看详情">详情 ›</a>';
      at.parentNode.insertBefore(synth, at);
      row = synth;
    }
    var key = o.id + ":" + s.n + ":" + (o.closed ? 1 : 0);
    if (row.getAttribute("data-ord") === key) return;
    row.setAttribute("data-ord", key);
    var tg = row.querySelector(".lg-tag");
    if (tg && s.n) {
      tg.textContent = (o.sell ? "卖单" : "买单") + (s.all ? " · 已成交" : " · 部分成交");
      tg.className = "lg-tag lg-k-" + (s.all ? (o.sell ? "sell" : "buy") : "wait");
    }
    if (s.n) {
      var ic = row.querySelector(".lg-ico");
      if (ic) ic.textContent = s.all ? "✅" : "🔄";
      row.setAttribute("data-dir", "trade");
    }
    // 单子已经结束：不再写「等买家 / 等卖家来成交」。整句重写（保留外部视角下的运营婉转文案），翻译程序会再翻一遍新写的这句
    var tx = row.querySelector(".lg-txt");
    if (tx && !s.open && !maskedTeam) tx.innerHTML = o.sell ? "在 OTC <b>挂单卖出</b> " + fmtN(s.give, s.sym) : "在 OTC <b>挂单买入</b>，锁定 " + fmtN(s.give, "DAI");
    var old = row.querySelector(".lg-ord"); if (old) old.remove();
    var el = document.createElement("div"); el.className = "lg-ord";
    el.innerHTML = "<div>" + ordLine(o, s) + "</div>" + (s.n ? '<button type="button" class="lg-ofb">' + (s.n > 1 ? "分 " + s.n + " 笔成交 · 看明细 ▾" : "看成交明细 ▾") + '</button><div class="lg-ofl" hidden>' + ordFills(o, s, "", o.maker) + "</div>" : "");
    (row.querySelector(".lg-main") || row).appendChild(el);
    fillNames(el); // 每一笔的买家 / 卖家换成名字
    var b = el.querySelector(".lg-ofb"); if (b) b.onclick = function () { var l = el.querySelector(".lg-ofl"); l.hidden = !l.hidden; b.textContent = l.hidden ? (s.n > 1 ? "分 " + s.n + " 笔成交 · 看明细 ▾" : "看成交明细 ▾") : "收起 ▴"; };
    o.fills.forEach(function (f) { if (f.h === o.h) return; box.querySelectorAll('.lg-row[data-h="' + f.h + '"]').forEach(function (r) { r.classList.add("lg-grp"); }); }); // 成交行收进挂单那一行
    /* 站长 2026-12-01：还是「一张挂单一行」，但这一行排到最后一笔成交的时间上。以前留在挂单那天：11-30 21:29 成交到账的 1720 DAI 要往回翻到 11-29 那一行里才看得到，
       客户顺着时间看，只看到前面接别人买单的 1188，以为卖单只回来 1188。时间写「几点成交 · 几点挂出」 */
    if (at && at !== row && at.parentNode === row.parentNode) {
      at.parentNode.insertBefore(row, at);
      var tm = row.querySelector(".lg-main > small"); if (tm && lf && lf.ts) tm.textContent = bj(lf.ts) + (s.n > 1 ? " 最后一笔成交" : " 成交") + (o.ts ? " · " + bj(o.ts) + " 挂出" : "");
    }
  }
  function ordGroup(a, box, rows) {
    if (NO_GRP[a] || (A.BOT && a === A.BOT) || C.fast === a || C.pool === a) return; // 自动化做市机器人 / 奖池 / 旧合约：挂单太多，不做
    var seq = Number(box.getAttribute("data-ord-seq") || 0) + 1;
    box.setAttribute("data-ord-seq", String(seq));
    var alive = function () { return box.isConnected && box.getAttribute("data-ord-seq") === String(seq); };
    var hasUnmergedFill = function () { return !!box.querySelector('.lg-row[data-otcfill="1"]:not(.lg-grp)'); };
    var mk = {};
    rows.forEach(function (r) {
      var t = r.tx, to = t && t.to && String(t.to.hash || "").toLowerCase();
      if (to && OTC_M[to] && String(t.from && t.from.hash || "").toLowerCase() === a) mk[to] = 1;
      (r.tr || []).forEach(function (x) {
        var fx = x && x.from && String(x.from.hash || "").toLowerCase(), tx2 = x && x.to && String(x.to.hash || "").toLowerCase();
        if (fx && OTC_M[fx]) mk[fx] = 1;
        if (tx2 && OTC_M[tx2]) mk[tx2] = 1;
      });
    });
    // 按限流友好方式（最新单优先、最大并发 2）逐单拉取并立即合并，避免 20 路并发触发上游 429 导致分单漏合（工单 #1024）
    function runQueue(list, limit, worker) {
      var idx = 0, workers = [];
      for (var w = 0; w < Math.min(limit, list.length); w++) {
        workers.push((function next() {
          if (!alive() || idx >= list.length) return Promise.resolve();
          var item = list[idx++];
          return Promise.resolve().then(function () { return worker(item); }).catch(function () {}).then(next);
        })());
      }
      return Promise.all(workers);
    }
    function processMarket(otc) {
      if (!alive()) return Promise.resolve();
      return ordersOf(otc, a).then(function (os) {
        if (!alive() || !os || !os.length) return;
        var hit = os.filter(function (o) { return box.querySelector('.lg-row[data-h="' + o.h + '"]'); }).slice(-20);
        // 若当前页还有未合并的卖/买单成交（挂单本身在更早页），补充核对不在当前页的最近 6 张挂单
        if (hasUnmergedFill()) {
          var seenH = {}; hit.forEach(function (o) { seenH[o.h] = 1; });
          os.filter(function (o) { return !seenH[o.h]; }).slice(-6).forEach(function (o) { seenH[o.h] = 1; hit.push(o); });
        }
        if (!hit.length) return;
        hit.sort(function (x, y) { return (y.ts || 0) - (x.ts || 0); });
        return runQueue(hit, 2, function (o) {
          return ordEvents(o).then(function (res) {
            if (!alive() || !res) return;
            ordPaint(box, res, a);
            if (box.id === "sc-lg") clipLg(box);
          });
        });
      }).catch(function () { /* 读不到：照旧一笔一行 */ });
    }
    var primary = Object.keys(mk);
    runQueue(primary, 2, processMarket).then(function () {
      if (!alive() || !hasUnmergedFill()) return;
      // 跨页兜底：当前页全是成交行、挂单在更早页且首屏未出现该市场合约时，逐个核查其余 OTC 市场并在全部合并后立即停止
      var rest = Object.keys(OTC_M).filter(function (otc) { return !mk[otc]; });
      return runQueue(rest, 1, function (otc) {
        if (!alive() || !hasUnmergedFill()) return;
        return processMarket(otc);
      });
    });
  }
  // 交易详情页：这笔是挂单 → 列出每一笔成交和合计；这笔是某张挂单的一笔成交 → 优先只聚焦当前视角钱包自己的挂单，把同笔一键扫单里的他人记录收进折叠区（工单 #823）
  function ordDetail(h, t, tt, out, focusAddr) {
    var hLow = String(h).toLowerCase(), to = String(t.to && t.to.hash || "").toLowerCase(), from = String(t.from && t.from.hash || "").toLowerCase();
    var focus = /^0x[0-9a-f]{40}$/i.test(focusAddr || "") ? focusAddr.toLowerCase() : "";
    var touch = OTC_M[to] || C.sweep[to] || tt.some(function (x) { return OTC_M[String(x.from && x.from.hash || "").toLowerCase()] || OTC_M[String(x.to && x.to.hash || "").toLowerCase()]; });
    if (!touch) return;
    var slot = document.createElement("div"); slot.className = "lg-odet";
    var one = out.querySelector(".lg-one"); if (!one) return; one.parentNode.insertBefore(slot, one.nextSibling);
    function ordStatsHtml(o, s) {
      var cs = esc(s.sym);
      var qVal = o.sell ? fmtA(s.give) + " " + cs : fmtA(s.want) + " " + cs;
      var pVal = px3(s.ask) + " DAI";
      var dLab = o.sell ? "累计已卖" : "累计已买";
      var dVal = s.n ? fmtA(s.coin) + " " + cs + " · " + d2(s.dai) + " DAI" : "0 " + cs;
      return '<div class="lg-ord-kv">' +
        '<div><span>挂单数量</span><b>' + qVal + '</b></div>' +
        '<div><span>挂单单价</span><b>' + pVal + '</b></div>' +
        '<div><span>' + dLab + '</span><b>' + dVal + '</b></div>' +
        '</div>';
    }
    var show = function (o, me, viewerLabel, vAddr) { // me：这笔交易就是挂单本身；否则是这张单的其中一笔成交
      var s = ordSum(o), vSfx = vAddr && /^0x[0-9a-f]{40}$/i.test(vAddr) ? "/" + vAddr : "";
      var title = me ? "这张挂单后来怎么样了" : (viewerLabel ? viewerLabel + (o.sell ? "卖单" : "买单") + " #" + esc(o.id) : "这笔成交属于挂单 #" + esc(o.id));
      var meta = (o.ts ? bj(o.ts) + " 挂出" : "") + (me ? "" : (o.ts ? " · " : "") + '<a href="#/scan/' + o.h + vSfx + '">看整张单 ›</a>');
      return '<div class="lg-ordc"><div class="lg-ordc-hd"><h3 class="lg-h3">📦 ' + title + '</h3>' + (meta ? '<span class="muted">' + meta + '</span>' : '') + '</div>' +
        ordStatsHtml(o, s) +
        '<p class="lg-ordl">' + ordLine(o, s) + "</p>" +
        (s.n ? '<div class="lg-ofl">' + (s.n > 1 ? '<p class="muted">共 ' + s.n + " 笔成交：</p>" : "") + ordFills(o, s, me ? "" : hLow, vAddr || o.maker) + "</div>" : "") + "</div>";
    };
    if (OTC_M[to] && from) { // 可能就是挂单本身
      ordersOf(to, from).then(function (os) {
        var o = os.filter(function (x) { return x.h === hLow; })[0]; if (!o) return fillSide();
        return ordEvents(o).then(function () { if (!slot.isConnected) return; slot.innerHTML = show(o, true, "", focus || from); ofDone(); });
      }).catch(function () {});
    } else fillSide();
    /* 站长 2026-12-01：这一页的标题是按「发这笔交易的人」写的。别人吃了你的卖单，标题写的是买家那边「买入 1.98 AiLGNS，花了 1,720 DAI」，
       挂单的客户看了以为自己少收了钱。标题下面再写一行挂单人这一笔的结果；挂单人就是现在连着的钱包，就写成「你的卖单成交了」 */
    function makerLine(os, acc) {
      var lines = os.map(function (o) {
        var f = (o.fills || []).filter(function (x) { return x.h === hLow; })[0]; if (!f || !o.maker || o.maker === from) return null;
        var s = ordSum(o), c = big(o.sell ? f.amt : f.paid, o.sell ? s.gd : s.pd), d = big(o.sell ? f.paid : f.amt, o.sell ? s.pd : s.gd);
        return { o: o, txt: (o.sell ? "卖出 " + fmtA(c) + " " + esc(s.sym) + "，收到 <b>" + d2(d) + " DAI</b>" : "买到 " + fmtA(c) + " " + esc(s.sym) + "，付了 <b>" + d2(d) + " DAI</b>") };
      }).filter(Boolean);
      if (!lines.length || !one.isConnected) return;
      acc = String(acc || "").toLowerCase();
      var p = document.createElement("div"); p.className = "lg-mkr";
      p.innerHTML = lines.map(function (x) { return acc && acc === x.o.maker ? "✅ <b>你的" + (x.o.sell ? "卖单" : "买单") + " #" + esc(x.o.id) + " 成交了</b>：这一笔你" + x.txt : "📦 挂单人 " + who(x.o.maker) + " 的" + (x.o.sell ? "卖单" : "买单") + " #" + esc(x.o.id) + "，这一笔" + x.txt; }).join("<br>");
      one.insertAdjacentElement("afterend", p); fillNames(p);
    }
    function ofDone() { // 画完：买家换成名字；「再看 N 笔」点开
      fillNames(slot);
      slot.querySelectorAll(".lg-ofm").forEach(function (b) { b.onclick = function () { b.parentNode.querySelectorAll(".lg-of[hidden]").forEach(function (x) { x.hidden = false; }); b.remove(); }; });
    }
    function loadOrderById(otc, id) {
      var k = otc + ":" + id;
      var got = ordById[k] ? Promise.resolve(ordById[k]) : logsQ("address=" + otc + "&topic0=" + OTC_EV.created + "&topic1=0x" + u256(id) + "&topic0_1_opr=and").then(function (cs) { if (!cs[0]) return null; ordById[k] = ordById[k] || ordMake(otc, cs[0]); return ordById[k]; });
      return got.then(function (o) { return o ? ordEvents(o) : null; });
    }
    function applyFocusedView(myOs, viewer, isSelf, otherN) {
      if (!slot.isConnected) return;
      var label = isSelf ? "我的" : "该钱包";
      var myFillLines = myOs.map(function (o) {
        var fs = (o.fills || []).filter(function (x) { return x.h === hLow; }); if (!fs.length) return null;
        var s = ordSum(o), rawC = 0n, rawD = 0n;
        fs.forEach(function (f) { rawC += (o.sell ? f.amt : f.paid); rawD += (o.sell ? f.paid : f.amt); });
        var c = big(rawC, o.sell ? s.gd : s.pd), d = big(rawD, o.sell ? s.pd : s.gd);
        return (isSelf ? "<b>你的" : "<b>该钱包") + (o.sell ? "卖单" : "买单") + " #" + esc(o.id) + " 成交了</b>：这一笔" +
          (o.sell ? "卖出 " + fmtA(c) + " " + esc(s.sym) + "，收到 <b>" + d2(d) + " DAI</b>" : "买到 " + fmtA(c) + " " + esc(s.sym) + "，付了 <b>" + d2(d) + " DAI</b>");
      }).filter(Boolean);
      if (myFillLines.length && one) {
        one.classList.add("lg-one-mine");
        one.innerHTML = '<span class="lg-ico">✅</span><div>' + myFillLines.join("<br>") + "</div>";
      }
      var h2 = out.querySelector(".sc-txhead h2");
      if (h2) h2.textContent = isSelf ? "🧾 我的成交详情" : "🧾 这笔成交";
      slot.innerHTML = myOs.map(function (o) { return show(o, false, label, viewer); }).join("");
      slot.querySelectorAll('.lg-of[data-h="' + hLow + '"]').forEach(function (x) { x.classList.add("on"); x.querySelector("span").insertAdjacentHTML("beforeend", " · 就是这一笔"); });
      ofDone();
      // 若这笔交易还夹杂了同笔一键扫单里的他人挂单：把整笔链上扫单明细收进默认折叠区，只保留当前钱包自己的核心摘要与收付款流向（工单 #823）
      var raw = document.getElementById("sc-tx-raw");
      if (raw && !raw.closest(".lg-raw-fold") && (otherN > 0 || C.sweep[to])) {
        var myFlows = tt.filter(function (x) {
          var fx = (x.from && x.from.hash || "").toLowerCase(), gx = (x.to && x.to.hash || "").toLowerCase();
          return fx === viewer || gx === viewer;
        }).map(function (x) {
          var fx = (x.from && x.from.hash || "").toLowerCase(), gx = (x.to && x.to.hash || "").toLowerCase();
          var v = "<b>" + amt(x.total && x.total.value, x.total && x.total.decimals) + " " + esc(fakeSym(x.token, x.token && x.token.symbol || "")) + "</b>";
          return fx === viewer ? "转出 " + v : "收到 " + v;
        });
        var stHtml = (t.status === "ok" || t.result === "success") ? '<b class="nm-ok">✅ 成功</b>' : '<b class="muted">⏳ 确认中</b>';
        var myMeta = document.createElement("dl");
        myMeta.className = "nm-dl lg-my-dl";
        myMeta.innerHTML = "<dt>成交时间</dt><dd>" + (t.timestamp ? (bj(t.timestamp) + "（北京时间）") : "待上链确认") + "</dd>" +
          "<dt>状态</dt><dd>" + stHtml + "</dd>" +
          (myFlows.length ? "<dt>" + (isSelf ? "我的动账" : "本笔动账") + "</dt><dd>" + myFlows.join(" · ") + "</dd>" : "");
        var fold = document.createElement("details");
        fold.className = "lg-raw-fold";
        var sum = document.createElement("summary");
        sum.textContent = otherN > 0 ? "展开整笔链上交易原始明细（含同笔其他 " + otherN + " 张他人挂单）▾" : "展开整笔链上交易原始明细 ▾";
        raw.parentNode.insertBefore(myMeta, raw);
        raw.parentNode.insertBefore(fold, raw);
        fold.appendChild(sum);
        fold.appendChild(raw);
      }
      var btm = document.getElementById("sc-back-btm");
      var nextBack = (lastListHash && lastListAddr === viewer) ? lastListHash : "#/scan/" + viewer;
      if (btm) {
        btm.href = nextBack;
        btm.textContent = isSelf ? "← 回到我的账本" : "← 回到这个钱包的账本";
      }
      var bkTop = document.getElementById("sc-back");
      if (bkTop) bkTop.setAttribute("data-back", nextBack);
    }
    function fillSide() { // 一笔成交：从这笔交易的日志里找 Filled，优先只拉取当前视角钱包自己的挂单
      var accP = A.wallets && A.wallets.silent ? A.wallets.silent().then(function (x) { return String(x || "").toLowerCase(); }, function () { return ""; }) : Promise.resolve("");
      Promise.all([get("/transactions/" + h + "/logs"), accP]).then(function (res) {
        var d = res[0] || {}, myAcc = /^0x[0-9a-f]{40}$/.test(res[1] || "") ? res[1] : "";
        var viewer = focus || myAcc;
        var allLs = (d.items || []).filter(function (l) { var ad = String(l.address && (l.address.hash || l.address) || "").toLowerCase(); return OTC_M[ad] && String((l.topics || [])[0] || "").toLowerCase() === OTC_EV.filled; });
        if (!allLs.length) return;
        var seenK = {}, filledKeys = [], otcMap = {};
        allLs.forEach(function (l) {
          var otc = String(l.address.hash || l.address).toLowerCase(), id = BigInt(l.topics[1]).toString(), k = otc + ":" + id;
          if (!seenK[k]) { seenK[k] = 1; filledKeys.push({ otc: otc, id: id, k: k }); }
          otcMap[otc] = 1;
        });
        var otcs = Object.keys(otcMap);
        function showAllFallback() {
          return Promise.all(filledKeys.slice(0, 3).map(function (it) { return loadOrderById(it.otc, it.id); })).then(function (os) {
            if (!slot.isConnected) return;
            os = os.filter(Boolean);
            if (os.length) {
              slot.innerHTML = os.map(function (o) { return show(o, false, "", focus); }).join("") +
                (filledKeys.length > 3 ? '<p class="muted lg-more-ord">本笔扫单共成交 ' + filledKeys.length + " 张挂单，以上仅展示前 3 张。</p>" : "");
            }
            makerLine(os, myAcc);
            slot.querySelectorAll('.lg-of[data-h="' + hLow + '"]').forEach(function (x) { x.classList.add("on"); x.querySelector("span").insertAdjacentHTML("beforeend", " · 就是这一笔"); });
            ofDone();
          });
        }
        if (viewer && viewer !== from) {
          return Promise.all(otcs.map(function (otc) {
            return ordersOf(otc, viewer).then(function (os) { return { os: os, truncated: os.length >= 1000, err: false }; }, function () { return { os: [], truncated: false, err: true }; });
          })).then(function (sets) {
            var myHits = [], myHitKeys = {}, needDirect = false;
            sets.forEach(function (st) {
              if (st.err || st.truncated) needDirect = true;
              st.os.forEach(function (o) { var k = o.otc + ":" + o.id; if (seenK[k] && !myHitKeys[k]) { myHitKeys[k] = 1; myHits.push(o); } });
            });
            if (needDirect && filledKeys.length <= 12) {
              var extraKeys = filledKeys.filter(function (it) { return !myHitKeys[it.k]; });
              return Promise.all([
                Promise.all(myHits.map(function (o) { return ordEvents(o).catch(function () { return null; }); })),
                Promise.all(extraKeys.map(function (it) { return loadOrderById(it.otc, it.id).catch(function () { return null; }); }))
              ]).then(function (pair) {
                var allMine = pair[0].concat(pair[1]).filter(function (o) { return o && o.maker === viewer && (o.fills || []).some(function (f) { return f.h === hLow; }); });
                if (allMine.length) { applyFocusedView(allMine, viewer, Boolean(myAcc && viewer === myAcc), Math.max(0, filledKeys.length - allMine.length)); return; }
                return showAllFallback();
              });
            }
            if (myHits.length && !needDirect) {
              return Promise.all(myHits.map(function (o) { return ordEvents(o).catch(function () { return null; }); })).then(function (os) {
                os = os.filter(function (o) { return o && (o.fills || []).some(function (f) { return f.h === hLow; }); });
                if (os.length) { applyFocusedView(os, viewer, Boolean(myAcc && viewer === myAcc), Math.max(0, filledKeys.length - os.length)); return; }
                return showAllFallback();
              });
            }
            return showAllFallback();
          });
        }
        return showAllFallback();
      }).catch(function () {});
    }
  }
  // 账本列表：发出的交易 + 收到的币，合在一起按时间排；「再看更早的」两边各翻一页
  function ledger(a, box) {
    var nextTx = null, nextTt = null, first = true, rows = [], txs = {}, byRow = {}, trSeen = {}, floorTx = "", floorTt = "", busy = false, failTx = false, failTt = false;
    /* 工单 #559（2026-11-30）：交易和币是分两头一页页拉的（各 50 条）。交易频繁、或者不停有收益进账的钱包，50 笔币只覆盖最近十几个小时，50 笔交易能覆盖好几天：
       ① 更早的交易先显示出来时还没有它的币，只能写成没金额的「合约交互」；② 翻页拉到这些币时，以前看到「这笔交易显示过了」就整笔丢掉——客户说的「少了许多明细」。
       现在：后到的币补回它那一笔；币那一头比交易那一头落后时自动多翻几页币（每次最多 6 页，翻完再画一次）；
       还没翻到币的交易老实写「这笔的币还没读到」，不再写成「合约交互」或「没有动钱」；网络慢读失败的那一页，点「再看更早的」会重试（以前当成「已经拉完」） */
    function tkey(r) { return r.transaction_hash + ":" + (r.log_index != null ? r.log_index : (r.from && r.from.hash) + ">" + (r.to && r.to.hash) + ":" + JSON.stringify(r.total || {})); }
    function qs(n) { return n ? "?" + Object.keys(n).map(function (k) { return k + "=" + encodeURIComponent(n[k]); }).join("&") : ""; }
    function render() {
      if (!box.isConnected) return; // 已经换到别的页面了，别去改新页面上的东西
      if (!rows.length) { box.innerHTML = failTx || failTt ? '<p class="muted">记录暂时没读到（网络慢），<a href="#" class="sc-retry">点这里再试一次</a></p>' : '<p class="muted">这个地址还没有和本站有关的记录</p>'; var rt = box.querySelector(".sc-retry"); if (rt) rt.onclick = function (e) { e.preventDefault(); load(); }; return; }
      rows.forEach(function (r) { // 这一笔的币可能还没翻到：交易比已拉到的最早一笔币还早（浏览器标了动币），或者正卡在这一页的边上
        var ty = r.tx && r.tx.transaction_types;
        r.wait = !!nextTt && !!floorTt && !!r.t && ((r.t < floorTt && !!r.tx && !r.tr.length && (!ty || ty.indexOf("token_transfer") > -1)) || r.t === floorTt); // 没有时间的（个别合约页）不算
      });
      box.innerHTML = rows.map(function (r) { return rowHtml(a, r); }).join("") + (nextTx || nextTt || failTx || failTt ? '<button type="button" class="sc-more">再看更早的 ▾</button>' : "") + (failTx || failTt ? '<p class="muted">有一部分记录这次没读到（网络慢），点「再看更早的」会再试一次</p>' : "");
        var others = box.querySelectorAll('.lg-row[data-kind="other"]').length, all = !!box.getAttribute("data-all");
        if (others && !all) box.insertAdjacentHTML("beforeend", '<p class="muted sc-other">另有 ' + others + ' 条不涉及钱的操作（授权、设置等）· <a href="#" class="sc-showall">显示</a></p>');
        box.classList.toggle("sc-moneyonly", !all);
        var sa = box.querySelector(".sc-showall"); if (sa) sa.onclick = function (e) { e.preventDefault(); box.setAttribute("data-all", "1"); box.classList.remove("sc-moneyonly"); sa.parentNode.remove(); };
        var mb = box.querySelector(".sc-more"); if (mb) mb.onclick = function () { load(); };
        box.querySelectorAll('[data-cls="lg-oracle"]').forEach(function (r) { r.classList.add("lg-oracle"); });
        box.querySelectorAll(".lg-orc").forEach(function (el) { // 揭晓了就对照：差多少、有没有猜中
          var day = el.getAttribute("data-day"), ps = el.getAttribute("data-ps").split(",");
          fetch("/api/oracle?res=" + day).then(function (r) { return r.json(); }).then(function (j) {
            if (!j.px) { el.innerHTML = ' <i class="lg-orw">⏳ 等揭晓</i>'; return; }
            /* 11-15 那一期起猜 4 位小数（揭晓价存成 ×10000）；这里原来一律 ÷1000，新期数就大了 10 倍（站长 2026-11-25 截图：877.8752 对 8760.374）。修：按接口给的倍数算，没给就按日期判断 */
            var sc = j.sc || (day >= "2026-11-15" ? 10000 : 1000), dp = sc === 10000 ? 4 : 3;
            var px = j.px / sc, best = Math.min.apply(null, ps.map(function (p) { return Math.abs(Number(p) - px); }));
            el.innerHTML = " <b>揭晓 " + px.toFixed(dp) + "</b>" + (best < 0.5 / sc ? ' <i class="lg-orhit">🎯 完全猜中</i>' : " · 差 " + best.toFixed(dp));
          }).catch(function () { el.textContent = ""; });
        });
        var hs = document.getElementById("sc-hsum"), ht = "最近一笔 " + bj(rows[0].t); if (hs && box.id === "sc-lg" && hs.textContent !== ht) hs.textContent = ht;
        if (box.id === "sc-lg") clipLg(box);
        fillNames(box); sweepFill(box); whyFill(box, txs);
        ordGroup(a, box, rows); // 📦 同一张挂单的几笔成交收进挂单那一行，写上一共卖了多少钱
    }
    function step(gTx, gTt) {
      var pTx = gTx ? get("/addresses/" + a + "/transactions" + qs(nextTx)).then(function (d) { failTx = false; return d; }, function () { failTx = true; return null; }) : Promise.resolve(null);
      var pTt = gTt ? get("/addresses/" + a + "/token-transfers" + qs(nextTt)).then(function (d) { failTt = false; return d; }, function () { failTt = true; return null; }) : Promise.resolve(null);
      return Promise.all([pTx, pTt]).then(function (x) {
        var lx = x[0] ? x[0].items || [] : [], lr = x[1] ? x[1].items || [] : [];
        if (x[0]) { nextTx = x[0].next_page_params || null; if (lx.length) floorTx = lx[lx.length - 1].timestamp; } // 读失败：页码不动，下次重试这一页
        if (x[1]) { nextTt = x[1].next_page_params || null; if (lr.length) floorTt = lr[lr.length - 1].timestamp; }
        var byH = {};
        lr.forEach(function (r) { var k = tkey(r); if (trSeen[k]) return; trSeen[k] = 1; (byH[r.transaction_hash] = byH[r.transaction_hash] || []).push(r); });
        lx.forEach(function (t) {
          var R = byRow[t.hash];
          if (R) { if (!R.tx) { R.tx = t; txs[t.hash] = t; } return; } // 币先到、交易后到：补上交易
          txs[t.hash] = t; R = byRow[t.hash] = { t: t.timestamp, h: t.hash, tx: t, tr: byH[t.hash] || [] }; rows.push(R); delete byH[t.hash];
        });
        Object.keys(byH).forEach(function (h) {
          var R = byRow[h];
          if (R) { R.tr = R.tr.concat(byH[h]); return; } // 交易先到、币后到：补回这一笔（以前整笔丢掉）
          R = byRow[h] = { t: byH[h][0].timestamp, h: h, tx: null, tr: byH[h] }; rows.push(R);
        });
        rows.sort(function (p, q) { return new Date(q.t) - new Date(p.t); });
        return lx;
      });
    }
    function load() {
      if (busy) return Promise.resolve(); // 正在读：别重复拉同一页
      busy = true;
      var more = box.querySelector(".sc-more"); if (more) more.textContent = "读取中…";
      var n = 0;
      function catchUp() { // 币那一头落后（交易那一页覆盖的时间更长）：自动再翻几页币，最多 6 页
        if (!nextTt || failTt || !(floorTt > floorTx) || n >= 6 || !box.isConnected) return Promise.resolve(n > 0);
        n++; return step(false, true).then(catchUp);
      }
      return step(first || !!nextTx || failTx, first || !!nextTt || failTt).then(function (lx) {
        render();
        if (first && box.id === "sc-lg") tpSender(a, lx);
        first = false;
        return catchUp();
      }).then(function (more2) { if (more2) render(); }).then(function () { busy = false; }, function () { busy = false; });
    }
    return load();
  }

  function jumpToAppr() {
    var sec = document.getElementById("sc-apc");
    if (!sec) return false;
    sec.classList.remove("sc-apc-hi");
    void sec.offsetWidth;
    sec.classList.add("sc-apc-hi");
    window.scrollTo({ top: Math.max(0, sec.getBoundingClientRect().top + window.pageYOffset - 76), behavior: "smooth" });
    setTimeout(function () { if (sec && sec.isConnected) sec.classList.remove("sc-apc-hi"); }, 2600);
    return true;
  }

  function page() {
    var segs = location.hash.split("/").slice(2).map(function (x) { return decodeURIComponent(x || "").trim(); }).filter(Boolean);
    if (segs.length > 1 && /^(tx|address|token)$/.test(segs[0])) segs.shift(); // 兼容 #/scan/tx/哈希、#/scan/address/地址（全站以前指向官方浏览器的链接）
    var q = segs[0] || "", isAppr = segs[1] === "appr", cat = CATS[segs[1]] ? segs[1] : "";
    var focusAddr = /^0x[0-9a-f]{40}$/i.test(segs[1] || "") ? segs[1].toLowerCase() : "";
    // 站长 2026-11-12：点「订单查询」不要中转。#/scan/~/otc = 查我自己的：认出钱包就直接跳到结果，认不出才回搜索页
    if (q === "~") {
      A.app.innerHTML = '<section class="card"><p class="muted">查询中…</p></section>';
      var back = function () { if (location.hash.indexOf("#/scan/~") === 0) location.replace("#/scan"); };
      if (!A.wallets || !A.wallets.silent) return back();
      A.wallets.silent().then(function (acc) { if (location.hash.indexOf("#/scan/~") !== 0) return; if (acc) location.replace("#/scan/" + acc + (isAppr ? "/appr" : cat ? "/" + cat : "")); else back(); }, back);
      return;
    }
    var apJumpHtml = '<button type="button" class="sc-ap-jump" id="sc-ap-jump">🔑 授权检查</button>';
    /* 站长 2026-11-11：极简——一个高亮大搜索框 + 一行例子；2026-12-05 加特殊高亮「🔑 授权检查」直达按钮，资产被盗时一点直跳下面检查区 */
    A.app.innerHTML = '<section class="card sc-home"><form class="nm-search sc-search" id="sc-f"><input id="sc-q" placeholder="域名 / 钱包地址 / 交易哈希" autocomplete="off" autocapitalize="none" spellcheck="false" value="' + esc(/^0x[0-9a-fA-F]{40}$/.test(q) && window.AIL.addrOK && !window.AIL.addrOK(q) ? "" : q) + '"><button type="submit">查询</button></form>' /* 🛡 防转错：别人的完整地址不预填进搜索框 */ +
      '<p class="muted sc-tip">例：发财.ailgns、0x 开头的地址、交易哈希 · 每一笔都写成人话</p><div id="sc-me"><div class="sc-mine sc-mine-guest">' + apJumpHtml + '<span class="muted sc-ap-tip" id="sc-ap-hint">资产异常或疑似被盗？一键跳转检查钱包授权</span></div></div></section><div id="sc-out"></div>';
    function bindApJump(myAcc) {
      var b = document.getElementById("sc-ap-jump"); if (!b) return;
      b.onclick = function () {
        var inp = document.getElementById("sc-q"), v = inp ? inp.value.trim() : "", hint = document.getElementById("sc-ap-hint");
        var sameCur = !v || (q && v.toLowerCase() === q.toLowerCase());
        if (sameCur && jumpToAppr()) return;
        var target = v || myAcc || "";
        if (target) { location.hash = "#/scan/" + encodeURIComponent(target) + "/appr"; return; }
        if (inp) inp.focus();
        if (hint) { hint.hidden = false; hint.className = "sc-ap-tip sc-ap-err"; hint.textContent = TL("请先在上方输入钱包地址或域名，再点「授权检查」"); }
      };
    }
    bindApJump("");
    document.getElementById("sc-f").onsubmit = function (e) {
      e.preventDefault();
      var v = document.getElementById("sc-q").value.trim();
      if (v) location.hash = "#/scan/" + encodeURIComponent(v); // 站长 2026-12-04：点「查询」一律到「全部」，不沿用上一次的分类
    };
    var out = document.getElementById("sc-out");
    // 自动认出当前钱包：没输东西时直接给「查我的订单」四个按钮 + 高亮「授权检查」直达按钮，输入框也先填上
    if (A.wallets && A.wallets.silent) A.wallets.silent().then(function (acc) {
      var me = document.getElementById("sc-me"), inp = document.getElementById("sc-q"); if (!acc || !me) return;
      if (inp && !inp.value) inp.value = acc;
      me.innerHTML = '<div class="sc-mine"><span>👤 我的钱包 <b class="mono">' + A.short(acc) + '</b></span>' + catBtns(acc, q.toLowerCase() === acc && !isAppr ? (cat || "all") : "", apJumpHtml) + '<span class="muted sc-ap-tip" id="sc-ap-hint" hidden></span></div>';
      bindApJump(acc);
    }).catch(function () {});
    if (!q) return;
    var low = q.toLowerCase();
    out.innerHTML = '<section class="card"><p class="muted">查询中…</p></section>';
    var job;
    if (/^0x[0-9a-f]{64}$/.test(low)) job = txView(low, out, focusAddr);
    else if (/^0x[0-9a-f]{40}$/.test(low)) job = addrView(low, out, "", cat, isAppr);
    else job = nameView(low, out, cat, isAppr);
    job.catch(function (e) { out.innerHTML = '<section class="card"><p class="nm-bad">查询失败：' + esc(e.message || e) + "</p></section>"; });
  }

  // 域名：没写后缀就两个后缀都查
  function nameView(q, out, cat, isAppr) {
    var m = q.match(/^(.+)\.(ailgns|lgns)$/), tries = m ? [[m[1], m[2]]] : [[q, "ailgns"], [q, "lgns"]];
    return Promise.all(tries.map(function (t) { return call(NAMES[t[1]], SEL.resolve + str(t[0])).then(function (r) { return { label: t[0], tld: t[1], a: "0x" + r.slice(26) }; }); })).then(function (rs) {
      var hit = rs.filter(function (r) { return r.a !== ZERO; })[0];
      if (!hit) { out.innerHTML = '<section class="card"><p class="nm-bad">没找到「' + esc(q) + '」：这个域名还没注册或已过期</p><p><a href="#/names/' + encodeURIComponent(m ? q : q + ".ailgns") + '">去注册 →</a></p></section>'; return; }
      // 域名正在市场挂单：它暂时托管在市场合约里，别把合约当成主人显示（合约名下是所有在卖的域名）
      if (C.market[hit.a.toLowerCase()]) {
        return fetch("/api/name-market").then(function (r) { return r.json(); }).catch(function () { return {}; }).then(function (j) {
          var it = ((j && j.list) || []).filter(function (x) { return x.label === hit.label && x.t === hit.tld; })[0], full = hit.label + "." + hit.tld;
          var p = it ? Number(BigInt(it.price) / 10n ** 12n) / 1e6 : 0;
          out.innerHTML = '<section class="card"><h2>🏷 ' + esc(full) + '</h2><div class="lg-one"><span class="lg-ico">🏷</span><div>这个域名<b>正在域名市场挂单出售</b>' + (it ? "，标价 <b>" + p + " DAI</b>（买家付 " + Math.round(p * 1.03 * 100) / 100 + "，含 3% 手续费）" : "") + "，暂时托管在市场合约里，卖掉前卖家随时可以撤回。</div></div>" +
            (it ? "<p>卖家：" + who(it.maker) + "</p>" : "") +
            '<p><a class="nm-go" href="#/names/' + encodeURIComponent(full) + '">去看这个域名 / 买下它 →</a></p>' + (it ? '<p><a href="#/scan/' + it.maker + '">看卖家的账本 →</a></p>' : "") + "</section>";
          fillNames(out);
        });
      }
      if ((A.hidden && A.hidden[hit.a.toLowerCase()]) || (A.hiddenNames || {})[hit.label + "." + hit.tld]) { out.innerHTML = '<section class="card"><h2>🌐 ' + esc(hit.label + "." + hit.tld) + '</h2><p class="muted">🔒 这个域名的持有人选择匿名，不公开地址。</p></section>'; return; }
      return addrView(hit.a, out, hit.label + "." + hit.tld, cat, isAppr);
    });
  }

  // 地址拥有的 NFT：官方接口一页 50 个，旧版合约的保留名会占满第一页，所以翻页读完（最多 10 页）
  function allNfts(a) {
    var items = [];
    function page(next, n) {
      var q = next ? "&" + Object.keys(next).map(function (k) { return k + "=" + encodeURIComponent(next[k]); }).join("&") : "";
      return get("/addresses/" + a + "/nft?type=ERC-721" + q).then(function (d) {
        items = items.concat(d.items || []);
        return d.next_page_params && n < 10 ? page(d.next_page_params, n + 1) : { items: items };
      });
    }
    return page(null, 1).catch(function () { return { items: items }; });
  }
  // 🃏 卡牌 / NFT 显示框：AWAKE 卡牌直接读链（刚买完马上就有，不等官方浏览器收录），其它 NFT 用浏览器接口的结果；域名另有一栏，不在这里重复
  var AWAKE = "0x58839f46bd0e3f4494e2beb8ca93da9352208615", CARD_MAX = 60;
  /* 💼 押在别处的（站长 2026-11-25 起：账本只算钱包里的币，客户押在官方的看不到，以为钱没了 / 以为自己够门槛，工单 #447）。只读链上，不动钱；
     哪一处读不到就不显示那一行（不当成 0 写出来），都没有就整块不显示；折算用的价和上面余额是同一个（池子标价），只是「大约」 */
  /* 💼 押在别处的（站长 2026-11-28「账本功能，无法看到客户在 Anubis 链上的情况」）
     以前只读了官方 360 / 600 天两个质押 + LP + ILO / IDO。拿 11-27 那期预言家 542 个真实客户钱包核过：146 人在另外四个质押（即时 / 折扣 / 活跃积分 / 债券）里
     押着约 41 万枚 LGNS，账本上一个字都没有；75 人有算力；53 人的 Helix 涡轮里锁着 AiLGNS、28 人到期了还没领；24 人做了治理锁仓（veAiLGNS）；13 人有生产 NFT。
     现在照官方「我的资产」页（awakehelix.io）同一套读法补全：地址、函数名都从官方前端脚本核对过（2026-11-28），542 个钱包逐个试读都读得出。
       · 能取回 / 已经是这个钱包的（质押、LP、治理期限锁还没释放的 + 已释放可领的、涡轮里锁 24 小时的 + 到期可领的）按现价折成 DAI，算进「约值」；
       · 领进涡轮还没激活的、待领的社区排放和 LP 空投：要先在涡轮付等值 DAI 激活才到手，只列数，不算进约值；
       · 算力、治理永久锁（已经销毁换永久治理资格）、生产 NFT 额度：官方自己也不算资产，只列数、不估价 */
  var AWAY = { lpMgr: "0x5ddc8a13eabda89593beb885ab8b2afda26a3587", lp: "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2", lfeo: "0xa4e362201f74a9ea4f227b941026ce6c9397c196",
    lpPairs: ["0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0", "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2", "0xbfaae809c1803ec4ae73a506309b3036c48d65a8", "0x8a36a456e95cd55ea8cbd79ccc798fd1f716db68", "0x39ba6313f3c59cac5611b8cf308d084551e9d60f"],
    ilo: "0x4ff8e905ab40ed18355b0b2c0dfae8213d5d8d90", ido: "0x5e6d77f8071642561c999e97c1022108b8d5de57",
    ve: "0x52d7f7745d4ba3de6c3a0b503815878aee7edf14", clock: "0x6c5352e15a8327c3f44898fe220100edc2989c58", turbine: "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad",
    vault: "0x3deea5f638ca0dfb03a0873cf4c0b90ba50e1aa2", airdrop: "0xf0e9ec153f68bfa2fc8c76165db2b80579dcb217", power: "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b", pnft: "0x77e6ab1c5557fd456b0656304e0e5c02a6d7dcca" };
  // 官方六个质押合约各记各的账，都用 getDepositorBalance(钱包) 读押着多少 LGNS（9 位小数）；和 functions/api/bonus.js 的 STK 是同一份（2026-11-25 真实钱包核过）
  var STAKES = [["0x88ea98af226cd4402a3873400308a4d78784ece6", "360 天"], ["0x04ed22c6d1d020a9b5e032e93d79ab28293ef72f", "600 天"], ["0xf7788f5a5cbbafac4120c63c79dcd9f1931c7824", "即时"],
    ["0x5584cdeb1369673c91c6ad7ebea0ce7cb630ce60", "折扣"], ["0x1e5feec473f7f445fc7f5feec0beabb2270b0b4e", "活跃积分"], ["0xf190ab12b73bfe1b626379af96e8f1859ec91f20", "债券"]];
  var STAKE_OF = {}; STAKES.forEach(function (x) { STAKE_OF[x[0]] = x[1]; });
  var OTURB = { "0x92b53785090f6fe0717ca3cf5db8f8040d3b070b": "涡轮", "0x0664f1369209677fecb279f5ec3df1e53a22212e": "新涡轮", "0x229e0aa54ebcfd887a1c06bc649ad1afca87486a": "新涡轮 4x", "0x8250f8eeaae5b6e21043fbd8c61c70e1b0906109": "新涡轮（社区）" };
  var VE_MAX = 40; // 治理锁仓一个钱包最多读 40 个仓位（样本里最多的一位 31 个）
  var awayFor = "";
  function awayBox(a, px, fb) {
    awayFor = a; // 读链要几秒：这期间客户又查了别的钱包，晚到的这份就不能画上去
    var one = function (h) { return h && h.length >= 66 ? BigInt(h.slice(0, 66)) : null; };
    var rd = function (to, data) { return bcall(to, data).then(one, function () { return null; }); }; // 读一个数；读不到 = null（不当成 0）
    var raw = function (to, data) { return bcall(to, data).catch(function () { return null; }); };
    var A32 = u256(a), jobs = STAKES.map(function (x) { return rd(x[0], "0xb79215d6" + A32); }); // 0–5 六个质押
    jobs.push(rd(AWAY.lpMgr, "0x963fdeb3" + u256(AWAY.lp) + A32), raw(AWAY.lp, "0x0902f1ac"), rd(AWAY.lp, "0x18160ddd")); // 6 押着的 LP（lpOf），7 池子储备，8 LP 总量
    /* ILO 共建（站长 2026-11-25「我账户里还有 ILO 共建代币，没有扫出来」）：不是代币，是官方 ILO 合约里的参与记录，要直接问合约：
       getUserDeposits(address) 每笔 9 个数（DAI 等值、LGNS 数量、LP、价格、时间、期数、总奖励、已领、模式），
       getUserRewardSummary(address) = 奖励总值（DAI）、已释放、已领、现在可领（后三个是 LGNS，9 位小数）。官方 IDO 认购只读投入总额 totalDaiDeposited(address) */
    jobs.push(raw(AWAY.ilo, "0x2a5bf6d2" + A32), raw(AWAY.ilo, "0xc5d304e9" + A32), rd(AWAY.ido, "0xde4a534e" + A32)); // 9 ILO 每笔，10 ILO 奖励，11 IDO
    jobs.push(rd(AWAY.turbine, "0x9886c2a5" + A32), rd(AWAY.turbine, "0x59355736" + A32), rd(AWAY.turbine, "0x8903ab9d" + A32)); // 12 领进涡轮待激活 claimedBalance，13 锁 24 小时中 lockedBalanceOf，14 到期可领 claimableOf
    jobs.push(rd(AWAY.vault, "0xf44136a1" + A32), rd(AWAY.airdrop, "0xf44136a1" + A32)); // 15 社区排放待领，16 LP 空投待领（都是 pendingOf）
    jobs.push(rd(AWAY.power, "0x6cf2fa36" + A32), rd(AWAY.power, "0xaa81a38f" + A32), rd(AWAY.power, "0x4f343040" + A32)); // 17 有效算力 activePowerOf，18 待生效 pendingPowerOf，19 累计 totalPowerOf
    jobs.push(rd(AWAY.pnft, "0x70a08231" + A32), rd(AWAY.pnft, "0x98fddec6" + A32)); // 20 生产 NFT 张数，21 现在可用额度（DAI）consumableOf
    jobs.push(raw(AWAY.ve, "0xf867d46b" + A32), rd(AWAY.clock, "0x76671808")); // 22 治理锁仓的仓位编号 positionsOf，23 现在第几期 currentEpoch（一期 7 天）
    AWAY.lpPairs.forEach(function (pr) { jobs.push(rd(AWAY.lpMgr, "0xb3204c26" + u256(pr) + A32)); }); // 24..28 五个流动性池 LP 排放待领 pendingRewardOf
    Promise.all(jobs).then(function (r) {
      if (awayFor !== a) return null;
      var vw = (r[22] || "0x").slice(2).match(/.{64}/g) || [], n = vw.length > 1 ? Number(BigInt("0x" + vw[1])) : 0, ids = [];
      for (var i = 0; i < Math.min(n, VE_MAX) && vw.length >= 2 + n; i++) ids.push(BigInt("0x" + vw[2 + i]));
      // 每个仓位：positions(id) =（主人、种类 0 期限锁 / 1 永久、本金、起始期、锁几期、已领本金、已关闭），remainingPrincipalOf(id) = 还没释放的，claimableOf(id) = 已释放可领的
      return Promise.all(ids.map(function (id) { return Promise.all([raw(AWAY.ve, "0x99fbab88" + u256(id)), rd(AWAY.ve, "0xf7672c3f" + u256(id)), rd(AWAY.ve, "0x513bed12" + u256(id))]); }))
        .then(function (vp) { return { r: r, vp: vp }; });
    }).then(function (x) {
      if (!x || awayFor !== a) return;
      var r = x.r, card = document.querySelector(".sc-balc"), old = document.getElementById("sc-away"); if (old) old.remove();
      if (!card) return;
      var rows = [], rights = [], sum = 0, E18 = 10n ** 18n, pa = px.AiLGNS || 0, pl = px.LGNS || 0;
      var n18 = function (v) { return v === null || v === undefined ? 0 : Number(v * 1000000n / E18) / 1e6; };
      var row = function (ico, name, b, sm) { return '<div class="sc-aw"><span>' + ico + name + "</span><b>" + b + "</b>" + (sm ? "<small>" + sm + "</small>" : "") + "</div>"; };
      var img = function (k) { return '<img class="sc-ci" src="icons/tokens/' + k + ".png?v=" + (k === "lp" ? 2 : 1) + '" alt="">'; };
      // ① 官方质押（LGNS）
      STAKES.forEach(function (s, i) {
        var v = r[i]; if (v === null || v <= 0n) return; var q = Number(v) / 1e9; if (q < 0.01) return;
        var w = q * pl; sum += w; rows.push(row(img("lgns"), "官方质押 · " + s[1], fb(q) + " LGNS", w ? "≈ " + fb(w) + " DAI" : ""));
      });
      // ② 官方流动性池 LP
      if (r[6] !== null && r[6] > 0n && r[7] && r[7].length >= 130 && r[8] !== null && r[8] > 0n) {
        var r0 = BigInt("0x" + r[7].slice(2, 66)), r1 = BigInt("0x" + r[7].slice(66, 130));
        var ail = Number(r0 * r[6] / r[8]) / 1e18, lgn = Number(r1 * r[6] / r[8]) / 1e9, w2 = ail * pa + lgn * pl;
        if (ail > 1e-6 || lgn > 0.01) { sum += w2; rows.push(row(img("lp"), "官方流动性池 · 押着的 LP", fb(Number(r[6] * 100000000n / E18) / 1e8) + " 个", "里面含 " + fb(ail) + " AiLGNS + " + fb(lgn) + " LGNS" + (w2 ? "，≈ " + fb(w2) + " DAI" : ""))); }
      }
      // ③ 治理锁仓（veAiLGNS）：期限锁每 7 天按比例释放（26–208 期），永久锁 = 销毁换永久治理资格
      var ep = r[23] !== null ? Number(r[23]) : null, tRem = 0n, tCl = 0n, tN = 0, endMax = 0, perm = 0n, pN = 0;
      x.vp.forEach(function (p) {
        var w = (p[0] || "0x").slice(2).match(/.{64}/g) || []; if (w.length < 7) return;
        var kind = Number(BigInt("0x" + w[1])), principal = BigInt("0x" + w[2]), start = Number(BigInt("0x" + w[3])), lock = Number(BigInt("0x" + w[4])), closed = BigInt("0x" + w[6]) > 0n;
        if (kind === 1) { if (principal > 0n) { perm += principal; pN++; } return; }
        if (closed) return;
        tRem += p[1] || 0n; tCl += p[2] || 0n; tN++; if (start + lock > endMax) endMax = start + lock;
      });
      if (tRem + tCl > 0n) {
        var rem = n18(tRem), cl = n18(tCl), w3 = (rem + cl) * pa, wk = ep !== null ? endMax - ep : 0; sum += w3;
        rows.push(row(img("ailgns"), "治理锁仓 · 期限锁", fb(rem) + " AiLGNS", "还没释放 · " + tN + " 个仓位，每 7 天按比例释放" + (wk > 0 ? "，约 " + wk + " 周放完" : "") +
          (cl > 0 ? "；已释放可领 <b>" + fb(cl) + " AiLGNS</b>" : "") + (w3 ? "，≈ " + fb(w3) + " DAI" : "")));
      }
      // ④ Helix 涡轮：锁 24 小时的、到期可领的已经是这个钱包的；领进来还没激活的、待领的排放要先付等值 DAI 激活才到手
      var tLock = n18(r[13]), tCan = n18(r[14]), tWait = n18(r[12]);
      if (tLock + tCan > 0) {
        var w4 = (tLock + tCan) * pa; sum += w4;
        rows.push(row(img("ailgns"), "Helix 涡轮", fb(tLock + tCan) + " AiLGNS", [tLock > 0 ? "锁 24 小时中 " + fb(tLock) : "", tCan > 0 ? "<b>已到期可领 " + fb(tCan) + "</b>" : ""].filter(Boolean).join(" · ") + (w4 ? "，≈ " + fb(w4) + " DAI" : "")));
      }
      var eG = 0; for (var gi = 0; gi < AWAY.lpPairs.length; gi++) eG += n18(r[24 + gi]);
      var eV = n18(r[15]), eL = n18(r[16]), waitT = tWait + eV + eL + eG;
      if (waitT > 0) rows.push(row(img("ailgns"), "待激活的排放", fb(waitT) + " AiLGNS", [tWait > 0 ? "领进涡轮还没激活 " + fb(tWait) : "", eG > 0 ? "LP 池排放待领 " + fb(eG) : "", eV > 0 ? "社区排放待领 " + fb(eV) : "", eL > 0 ? "LP 空投待领 " + fb(eL) : ""].filter(Boolean).join(" · ") +
        "。要在涡轮付等值 DAI 激活才到手，不算进约值"));
      // ⑤ ILO 共建、IDO 认购（参与记录）
      try {
        var W2 = function (h) { return (h || "0x").slice(2).match(/.{64}/g) || []; }, dw = W2(r[9]), sw = W2(r[10]);
        var cnt = dw.length > 1 ? Number(BigInt("0x" + dw[1])) : 0;
        if (cnt > 0 && cnt < 500 && dw.length >= 2 + cnt * 9) {
          var dIn = 0, lIn = 0;
          for (var i = 0; i < cnt; i++) { dIn += Number(BigInt("0x" + dw[2 + i * 9])) / 1e18; lIn += Number(BigInt("0x" + dw[3 + i * 9])) / 1e9; }
          var rel = sw.length >= 4 ? Number(BigInt("0x" + sw[1])) / 1e9 : null, got = sw.length >= 4 ? Number(BigInt("0x" + sw[2])) / 1e9 : null, can = sw.length >= 4 ? Number(BigInt("0x" + sw[3])) / 1e9 : null;
          if (can) sum += can * pl;
          rows.push(row(img("lgns"), "官方 ILO 共建 · " + cnt + " 笔", "投入 " + fb(lIn) + " LGNS", "投入时约 " + fb(dIn) + " DAI" + (rel !== null ? " · 奖励已释放 " + fb(rel) + " LGNS，已领 " + fb(got) + "，现在可领 " + fb(can) : "")));
        }
      } catch (e) { /* 这一行读不懂就不显示 */ }
      if (r[11] !== null && r[11] > 0n) { var idoDai = Number(r[11]) / 1e18; if (idoDai >= 0.01) rows.push(row(img("dai"), "官方 IDO 认购", "投入 " + fb(idoDai) + " DAI", "释放和领取进度请到官方页面查看")); }
      // ⑥ 官方权益：不是钱，只列数（官方「我的资产」页也不把它们算进资产估值）
      var pw = n18(r[17]), pwWait = n18(r[18]), pwAll = n18(r[19]);
      if (pw > 0 || pwWait > 0) rights.push(row("⚡ ", "算力", fb(pw), (pwWait > 0 ? "待生效 " + fb(pwWait) + " · " : "") + (pwAll > pw ? "累计记入 " + fb(pwAll) + " · " : "") + "参与每天排放的资格，不是余额"));
      if (perm > 0n) rights.push(row("🔥 ", "治理永久锁", fb(n18(perm)) + " AiLGNS", pN + " 个仓位 · 已销毁换永久治理资格，不退回"));
      if (r[20] !== null && r[20] > 0n) rights.push(row("🏭 ", "生产 NFT", String(r[20]) + " 张", "现在可用额度 " + fb(n18(r[21])) + " DAI · 额度不是余额"));
      if (!rows.length && !rights.length) return;
      var claim = tCan > 0 || waitT > 0 || tCl > 0n;
      card.insertAdjacentHTML("beforeend", '<div class="sc-away" id="sc-away">' +
        (rows.length ? '<div class="sc-awh"><b>💼 押在别处的</b><span class="muted">' + (sum ? "约 " + fb(sum) + " DAI · " : "") + '<i class="sc-nw">不在钱包里</i></span></div>' + rows.join("") : "") +
        (rights.length ? '<div class="sc-awh sc-awh2"><b>🏛 官方权益</b><span class="muted">不是钱 · 不算进约值</span></div>' + rights.join("") : "") +
        '<p class="muted sc-awn">这些都在官方合约里，上面的「账户余额」没有算它们。约值只算能取回、已经属于这个钱包的部分；质押、LP、治理锁仓要到官方页面取回，涡轮里锁着的到点再领。' +
        (claim ? ' <a href="#/turbine">去涡轮助手领取 / 激活 ›</a>' : "") + "</p></div>");
    }).catch(function () { /* 读不到就不显示，不影响别的 */ });
  }
  /* 🔑 授权检查 + 一键取消（站长 2026-11-25：「让客户知道账户有哪些授权是很好的，出个一键取消授权功能」）。
     怎么查：翻这个钱包自己发出的操作（最近 300 笔），挑出「授权」那两种（代币 approve、NFT setApprovalForAll），
     再到链上读现在还剩多少额度——只列现在还生效的。读不到的那一条不列（不乱写）。
     取消 = 用客户自己的钱包把额度改成 0（NFT 是改成「不允许」），本站不经手、不收费（站长问过收 1 DAI，我建议不收：保命的功能收钱，该撤的人就不撤了）。
     只有连着的钱包就是这个地址时才出「取消」按钮 */
  var AP_PAGES = 6;
  function apprBind(a) {
    var btn = document.getElementById("sc-apgo"), box = document.getElementById("sc-apl"); if (!btn || !box) return;
    btn.onclick = function () {
      btn.disabled = true; btn.textContent = "正在查，稍等几秒…";
      apprScan(a).then(function (r) { btn.hidden = true; apprDraw(a, r, box); }, function () { btn.disabled = false; btn.textContent = "没查出来，再点一次"; });
    };
  }
  /* 提速（站长 2026-11-25「查授权有点慢，优化一下」）：原来要翻这个钱包发出的操作，一页一页排队翻最多 6 页，每页 1 秒多。
     现在直接问浏览器接口要「这个钱包的授权记录」（代币的 Approval、NFT 的 ApprovalForAll 两种事件，按钱包地址过滤），两个请求同时发，各不到半秒，
     而且是全部历史，不再只看最近 300 笔。剩余额度和小数位用批量读链一次读完。接口没回来就退回老办法（apprScanOld） */
  var AP_T20 = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925", AP_TALL = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31", AP_LOGMAX = 1000;
  function apprLogs(a, topic0) {
    var out = [], rounds = 0;
    function go(from) {
      return viaProxy("/api?module=logs&action=getLogs&fromBlock=" + from + "&toBlock=latest&topic0=" + topic0 + "&topic1=0x" + u256(a) + "&topic0_1_opr=and").then(function (j) {
        var r = j && j.result;
        if (!Array.isArray(r)) { if (j && /No (logs|records) found/i.test(String(j.message || ""))) return false; throw new Error("logs"); }
        out = out.concat(r); rounds++;
        if (r.length >= AP_LOGMAX && rounds < 4) { var last = Number(BigInt(r[r.length - 1].blockNumber)); if (last > from) return go(last); } // 一次最多给 1000 条：从最后一条的区块接着要
        return r.length >= AP_LOGMAX;
      });
    }
    return go(0).then(function (more) { return { logs: out, more: more }; });
  }
  function apprRead(a, list, more) {
    return Promise.all(list.map(function (x) {
      var q = x.all ? bcall(x.tok, "0xe985e9c5" + u256(a) + u256(x.sp)) : bcall(x.tok, "0xdd62ed3e" + u256(a) + u256(x.sp));
      var dec = x.all ? Promise.resolve(0) : bcall(x.tok, "0x313ce567").then(function (h) { var n = Number(BigInt(h)); return n >= 0 && n <= 36 ? n : 18; }, function () { return 18; });
      var nm = x.name || C.tokens[x.tok] || OFFICIAL[x.tok] ? Promise.resolve(x.name) : bcall(x.tok, "0x95d89b41").then(function (h) { return String(decStr(h) || "").slice(0, 16); }, function () { return ""; }); // 不认识的币：读它自己报的符号
      return Promise.all([q, dec, nm]).then(function (r) { x.v = r[0] && r[0].length >= 66 ? BigInt(r[0]) : null; x.dec = r[1]; x.name = r[2] || x.name; return x; }, function () { x.v = null; return x; });
    })).then(function (ls) { return { list: ls.filter(function (x) { return x.v !== null && x.v > 0n; }), more: more }; });
  }
  function apprScan(a) {
    return Promise.all([apprLogs(a, AP_T20), apprLogs(a, AP_TALL)]).then(function (r) {
      var pairs = {};
      [[r[0].logs, false], [r[1].logs, true]].forEach(function (g) {
        g[0].forEach(function (l) {
          var tp = (l.topics || []).filter(Boolean); if (tp.length !== 3) return; /* 接口会用 null 把主题补满 4 格，先去掉空的 */ // 4 个主题的是单个 NFT 的授权，不是额度，不列
          var tok = String(l.address || "").toLowerCase(), sp = "0x" + String(tp[2]).slice(-40).toLowerCase(), k = tok + sp + (g[1] ? "a" : "");
          if (!tok || /^0x0+$/.test(sp) || pairs[k]) return;
          pairs[k] = { tok: tok, sp: sp, all: g[1], name: "" };
        });
      });
      var capped = r[0].more || r[1].more;
      return apprRead(a, Object.keys(pairs).map(function (k) { return pairs[k]; }), capped ? "logs" : false).then(function (res) {
        if (!capped) return res;
        // 记录太多、没要全（给的是最早的那些）：把最近 300 笔操作里的授权也并进来，新做的授权不能漏
        return apprScanOld(a).then(function (o) {
          var have = {}; res.list.forEach(function (x) { have[x.tok + x.sp + (x.all ? "a" : "")] = 1; });
          o.list.forEach(function (x) { var k = x.tok + x.sp + (x.all ? "a" : ""); if (!have[k]) { have[k] = 1; res.list.push(x); } });
          return res;
        }, function () { return res; });
      });
    }).catch(function () { return apprScanOld(a); });
  }
  function apprScanOld(a) {
    var pairs = {}, pages = 0;
    function page(q) {
      return get("/addresses/" + a + "/transactions?filter=from" + q).then(function (d) {
        (d.items || []).forEach(function (x) {
          var ri = x.raw_input || "", sel = ri.slice(0, 10), tok = x.to && x.to.hash ? x.to.hash.toLowerCase() : "";
          if (!tok || ri.length < 138 || (sel !== "0x095ea7b3" && sel !== "0xa22cb465")) return;
          var sp = "0x" + ri.slice(34, 74).toLowerCase(), k = tok + sp + sel;
          if (/^0x0+$/.test(sp) || pairs[k]) return;
          pairs[k] = { tok: tok, sp: sp, all: sel === "0xa22cb465", name: (x.to && x.to.name) || "" };
        });
        pages++;
        var np = d.next_page_params;
        if (np && pages < AP_PAGES) return page("&" + Object.keys(np).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(np[k]); }).join("&"));
        return !!np;
      });
    }
    return page("").then(function (more) { return apprRead(a, Object.keys(pairs).map(function (k) { return pairs[k]; }), more); });
  }
  function apprDraw(a, r, box) {
    var me = isMe(a), short = function (z) { return z.slice(0, 6) + "…" + z.slice(-4); };
    var kind = function (x) { return (FLAG[x.sp] || FAKE[x.sp]) ? 0 : (KNOWN[x.sp] || REG[x.sp]) ? 2 : 1; }; // 0 被报案 1 不认识 2 认识
    var ls = r.list.sort(function (x, y) { return kind(x) - kind(y); });
    if (!ls.length) { box.innerHTML = '<p class="sc-apok">✅ 没查到还在生效的授权。</p>' + (r.more ? '<p class="muted">' + (r.more === "logs" ? "这个钱包的授权记录太多，只查了最早的几千条，更晚做的可能没列全。" : "只查了这个钱包最近 300 笔操作，更早做的授权这里看不到。") + "</p>" : ""); return; }
    var unk = ls.filter(function (x) { return kind(x) === 1; }).length, bad = ls.filter(function (x) { return kind(x) === 0; }).length;
    box.innerHTML = (bad ? '<p class="sc-apdanger">🚨 有 ' + bad + " 个授权给了<b>风险合约</b>（被客户报案的地址，或和假币有关的合约）。请马上取消，它现在还能动你的币。</p>" : "") +
      '<p class="' + (unk ? "sc-apwarn" : "sc-apok") + '">' + (unk ? "⚠️ 有 " + unk + " 个授权给了未知合约（不是本站的，也不在官方名单里）。不认识就建议取消。" : bad ? "其余的授权都是给本站或官方合约的。" : "✅ 现在生效的 " + ls.length + " 个授权，都是给本站或官方合约的，属于正常使用。") + "</p>" +
      (me && unk + bad > 0 ? '<button type="button" class="nm-go sc-apall" id="sc-apall">🧹 一键取消不是本站、也不是官方的授权（' + (unk + bad) + ' 个）</button><p class="muted nm-st sc-aps" id="sc-apalls">钱包会弹 ' + (unk + bad) + " 次确认，每次都点确认。只花一点 Gas，本站不收费。</p>" : "") +
      ls.map(function (x, i) {
        var k = kind(x), tok = C.tokens[x.tok] || (OFFICIAL[x.tok] ? OFFICIAL[x.tok].replace(/ 代币$/, "").replace(/ 池子$/, " 的 LP") : "") || x.name || short(x.tok);
        var our = !!OURS[x.sp], off = !!OFFICIAL[x.sp];
        /* 站长 2026-11-25：「官方合约也标记一下，其它标记未知合约，风险合约要警示出来」→ 四种标签：本站（绿）/ 官方（紫）/ 未知（橙）/ 风险（红，目前 = 被客户报案的地址） */
        var who2 = k === 0 ? '<b class="sc-aptag bad">🚨 风险合约 · ' + (FAKE[x.sp] ? "假币 / 仿冒" : "被客户报案") + "</b>" : our ? '<b class="sc-apsafe">✅ 本站合约 · 安全</b>' + (KNOWN[x.sp] ? " " + KNOWN[x.sp] : "") : off ? '<b class="sc-aptag off">🏛 官方合约</b> ' + esc(OFFICIAL[x.sp]) : KNOWN[x.sp] ? "<b>" + KNOWN[x.sp] + "</b>" : REG[x.sp] ? "<b>已登记的合约</b>" : '<b class="sc-aptag unk">❓ 未知合约</b>' + (TP[x.sp] ? tpTag(x.sp) : "");
        var amt2 = x.all ? "这个合约里你所有的 NFT（域名 / 卡牌）" : x.v > (1n << 200n) ? "不限数量" : "最多 " + amt(x.v.toString(), x.dec);
        return '<div class="sc-ap' + (k === 0 ? " bad" : k === 1 ? " unk" : our ? " safe" : off ? " off" : "") + '"><div class="sc-apt"><span>能动你的 <b>' + esc(tok) + "</b></span><small>" + amt2 + '</small></div><div class="sc-apw">给了 ' + who2 + ' <span class="mono muted">' + short(x.sp) + "</span></div>" +
          (me ? '<button type="button" class="' + (k < 2 ? "nm-go" : "sc-apx2") + ' sc-apx" data-apx="' + i + '">取消这个授权</button><p class="muted nm-st sc-aps"></p>' : "") + "</div>";
      }).join("") +
      (me ? '<p class="muted">给本站、官方合约的授权是平时交易要用的，取消后下次用到时钱包会让你重新授权一次，不影响资产。</p>' : '<p class="muted">用这个钱包连接本站后，每一条后面会出现「取消这个授权」按钮。</p>') +
      (r.more ? '<p class="muted">' + (r.more === "logs" ? "这个钱包的授权记录太多，只查了最早的几千条，更晚做的可能没列全。" : "只查了这个钱包最近 300 笔操作，更早做的授权这里看不到。") + "</p>" : "");
    /* 取消一条：用客户自己的钱包把额度改成 0（NFT 改成「不允许」） */
    var revoke = function (x, say) {
      var K2 = A.otcKit; if (!K2) return Promise.reject(new Error("钱包组件还没加载好，刷新再试"));
      try { K2.useMarket("ailgns"); } catch (e) { /* 只是为了让下面在 Anubis 链上发 */ }
      return K2.ready().then(function () {
        if (!isMe(a)) throw new Error("现在连着的不是这个钱包，取消不了");
        return K2.send(x.tok, x.all ? "0xa22cb465" + u256(x.sp) + u256(0) : "0x095ea7b3" + u256(x.sp) + u256(0), function (t) { say(t); }, "取消授权");
      });
    };
    var rowSay = function (b) { var st = b.parentNode.querySelector(".sc-aps"); return function (t, bad) { st.textContent = t; st.className = (bad ? "nm-bad" : "muted") + " nm-st sc-aps"; }; };
    Array.prototype.forEach.call(box.querySelectorAll("[data-apx]"), function (b) {
      b.onclick = function () {
        var x = ls[Number(b.getAttribute("data-apx"))], say = rowSay(b); if (!x || b.disabled) return;
        b.disabled = true; say("正在连接钱包…");
        revoke(x, say).then(function () { b.hidden = true; x.gone = 1; say("✅ 已取消，这个合约动不了你的币了。"); }, function (e) { b.disabled = false; say("没取消成：" + ((e && e.message) || e), true); });
      };
    });
    /* 🧹 一键取消（站长 2026-11-25：「加一个一键取消非本站合约和官方合约授权的按钮」）：把未知的、风险的一条一条发出去。
       普通钱包没法把几笔并成一笔，所以有几个就弹几次确认；中途有一条没成就停下，已经取消的不受影响，再点一次接着做剩下的 */
    var allBtn = document.getElementById("sc-apall"), allSt = document.getElementById("sc-apalls");
    if (allBtn && allSt) allBtn.onclick = function () {
      if (allBtn.disabled) return;
      var todo = ls.map(function (x, i) { return { x: x, i: i }; }).filter(function (o) { return kind(o.x) < 2 && !o.x.gone; }), total = todo.length, done = 0;
      var sayAll = function (t, bad) { allSt.textContent = t; allSt.className = (bad ? "nm-bad" : "muted") + " nm-st sc-aps"; };
      if (!total) { allBtn.hidden = true; sayAll("✅ 不是本站、也不是官方的授权，已经全部取消。"); return; }
      allBtn.disabled = true;
      var next = function () {
        if (!todo.length) { allBtn.hidden = true; sayAll("✅ " + done + " 个授权已经全部取消，这些合约动不了你的币了。"); return; }
        var o = todo.shift(), rb = box.querySelector('[data-apx="' + o.i + '"]'), say = rb ? rowSay(rb) : function () {};
        sayAll("正在取消第 " + (done + 1) + " / " + total + " 个，请在钱包里点确认…");
        if (rb) rb.disabled = true;
        revoke(o.x, say).then(function () { done++; o.x.gone = 1; if (rb) rb.hidden = true; say("✅ 已取消，这个合约动不了你的币了。"); next(); },
          function (e) { if (rb) rb.disabled = false; say("没取消成：" + ((e && e.message) || e), true); allBtn.disabled = false; allBtn.textContent = "🧹 接着取消剩下的（" + (total - done) + " 个）"; sayAll("已取消 " + done + " 个，第 " + (done + 1) + " 个没成：" + ((e && e.message) || e) + "。再点一次接着做。", true); });
      };
      next();
    };
  }
  function awakeCards(a) {
    return call(AWAKE, "0x70a08231" + u256(a)).then(function (h) {
      var n = Number(BigInt(h || "0x0")), idx = [];
      for (var i = 0; i < Math.min(n, CARD_MAX); i++) idx.push(i);
      return Promise.all(idx.map(function (i) { return call(AWAKE, "0x2f745c59" + u256(a) + u256(i)).then(function (r) { return BigInt(r).toString(); }, function () { return null; }); }))
        .then(function (ids) { return { n: n, ids: ids.filter(Boolean).sort(function (x, y) { return Number(x) - Number(y); }) }; });
    });
  }
  function cardsBox(a, nftJob) {
    var el = function (id) { return document.getElementById(id); };
    var sec = el("sc-cardc"); if (!sec) return;
    if (A.hidden && A.hidden[String(a).toLowerCase()]) return;
    Promise.all([awakeCards(a).catch(function () { return null; }), nftJob.catch(function () { return { items: [] }; })]).then(function (r) {
      var box = el("sc-cards"); if (!box || !el("sc-cardc")) return;
      var aw = r[0], other = ((r[1] && r[1].items) || []).filter(function (n) { var t = ((n.token || {}).address_hash || "").toLowerCase(); return t && t !== NAMES.ailgns && t !== NAMES.lgns && t !== AWAKE && OFFICIAL[t] && false; }); /* 站长 2026-11-25 再定：生产权 NFT 也「不要展示」（它不能转让、不能卖，放在这里没用）→ 这一栏只剩 AWAKE 卡牌 */ /* 站长 2026-11-25：这一栏只展示官方的（卡牌、官方发的其它 NFT / 徽章）；本站域名在下面「域名」那一栏。来历不明的 NFT 不显示——谁都能往别人钱包里塞 NFT，骗子常用这招引人去点 */
      var total = (aw ? aw.n : 0) + other.length, me = isMe(a);
      if (!total && !me) return; // 别人的钱包没有卡牌：不显示这一栏
      sec.hidden = false;
      el("sc-ch").textContent = "🃏 " + (me ? "我的卡牌" : "TA 的卡牌") + "（" + total + "）";
      if (!aw && !other.length) { box.innerHTML = '<p class="muted">卡牌暂时没读出来，刷新一下再看。</p>'; return; }
      if (!total) { box.innerHTML = '<p class="muted">这个钱包里现在没有卡牌。刚买的等几秒刷新一下；正在挂单出售的卡托管在市场里，卖掉或撤单前不在钱包。<a href="#/otc/nft">去卡牌市场 →</a></p>'; return; }
      var tiles = (aw ? aw.ids : []).map(function (id) { return '<a class="sc-nft sc-nftc" href="#/otc/nft"><img src="icons/nft/awake-card.jpg?v=1" alt="AWAKE 卡牌" width="130" height="200"><b>#' + esc(id) + "</b><small>AWAKE 卡牌</small></a>"; }) /* 图是官方网站「我的 NFT」里用的那张卡面（官方每张卡都显示同一张图，合约里没有单独的图片） */
        .concat(other.slice(0, CARD_MAX).map(function (n) { return '<span class="sc-nft"><i>🖼</i><b>#' + esc(String(n.id).slice(0, 10)) + "</b><small>🏛 " + esc(String(OFFICIAL[(n.token.address_hash || "").toLowerCase()] || n.token.symbol || "官方 NFT").slice(0, 14)) + "</small></span>"; }));
      var more = total - tiles.length;
      box.innerHTML = '<div class="sc-nfts">' + tiles.join("") + "</div>" + (more > 0 ? '<p class="muted">还有 ' + more + " 张没列出</p>" : "") +
        (aw && aw.n ? '<p class="muted sc-nftn">卡牌就在这个钱包里，钱包 App 不一定显示，以这里（链上）为准。</p>' : "");
    });
  }
  // ===== 正在进行中：这个地址在本站的挂单、借贷、预言（机器人会告诉客户的事，这里也能看）=====
  var MK = { ailgns: { sym: "AiLGNS", dec: 18, chain: "Anubis" }, lgns: { sym: "LGNS", dec: 9, chain: "Anubis" }, glgns: { sym: "gLGNS", dec: 18, chain: "Anubis" }, lp: { sym: "LP", dec: 18, chain: "Anubis" }, rm: { sym: "RM", dec: 9, chain: "Anubis" }, flgns: { sym: "fLGNS", dec: 18, chain: "Anubis" }, plgns: { sym: "LGNS", dec: 9, chain: "Polygon" } };
  var LOANS = { ailgns: { c: "0x242ab392571d325d814a48892ac16115a6d285dc", sym: "AiLGNS", dec: 18 }, lgns: { c: "0x439cb33e9c5d7a26dd1fa503efe6fd3033ac173b", sym: "LGNS", dec: 9 }, glgns: { c: "0x00e674bb1559557966a6c2244c36d12a63218a5f", sym: "gLGNS", dec: 18 } };
  var big = function (x, dec) { var b = BigInt(x); return dec >= 6 ? Number(b / BigInt(10) ** BigInt(dec - 6)) / 1e6 : Number(b) / Math.pow(10, dec); };
  var fmtA = function (v) { return v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : v >= 1 ? +v.toFixed(4) : v > 0 && v < 1e-4 ? small(v) : +v.toPrecision(4); };
  var leftT = function (sec) { if (sec <= 0) return "已到期"; var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60); return d ? d + " 天 " + h + " 小时" : h ? h + " 小时 " + m + " 分" : m + " 分钟"; };
  var wordsOf = function (r) { return (r || "0x").slice(2).match(/.{64}/g) || []; };
  function posRow(ico, html, href, cta, just, x) {
    x = x || {};
    var me = A.otcKit && A.otcKit.account && A.otcKit.account();
    var btn = x.cancel && me && x.owner === me ? '<button type="button" class="sc-cancel" data-cancel="' + x.id + '" data-k="' + x.k + '">撤单</button>' : "";
    if (x.cancel && x.owner && (!me || x.owner !== me)) x.st = (x.st || "") + '<div class="sc-guide">这是你的单？右上角连接挂单的钱包，这里就会出现「撤单」按钮。想改价：撤单（币马上退回钱包）→ 去 OTC 按新价重新挂。到期的单币会自动退回，不用管。</div>';
    else if (btn) x.st = (x.st || "") + '<div class="sc-guide">想改价：点「撤单」（钱包确认一次，币马上退回钱包）→ 去 <a href="#/otc">OTC</a> 按新价重新挂一张。到期的单币会自动退回。</div>';
    return '<div class="lg-row' + (just ? " lg-just" : "") + '"><span class="lg-ico">' + (just ? '<i class="lg-justtag">刚挂的</i>' : "") + '' + ico + '</span><div class="lg-main"><div class="lg-txt">' + html + "</div>" + (x.st ? '<div class="sc-stl">' + x.st + "</div>" : "") + "</div><span class=\"lg-acts\">" + btn + (href ? '<a class="lg-link" href="' + href + '">' + (cta || "去处理 ›") + "</a>" : "") + "</span></div>";
  }
  // 账本里直接撤单：切到对应市场，走 OTC 同一套 cancel（普通用户操作，不碰管理权限）
  function bindCancel(box, a, reload) {
    box.querySelectorAll("[data-cancel]").forEach(function (b) {
      b.onclick = function () {
        var K = A.otcKit, id = b.getAttribute("data-cancel"), k = b.getAttribute("data-k");
        if (!K || !K.useMarket) return;
        if (!(A.sure || confirm)("确定撤单 #" + id + "？撤了币马上退回你的钱包。")) return;
        b.disabled = true; b.textContent = "撤单中…";
        K.useMarket(k);
        K.ready().then(function () { return K.send(K.OTC(), "0x40e58ee5" + K.u256(id), function (t) { b.textContent = t.slice(0, 12); }, "撤单 #" + id); })
          .then(function () { b.textContent = "✅ 已撤回"; if (A.just) A.just.set("otc", k); setTimeout(reload, 2500); })
          .catch(function (e) { b.disabled = false; b.textContent = "撤单"; A.errTip(K.niceError ? K.niceError(e) : (e && e.message) || e, b); });
      };
    });
  }
  // 一键批量撤单（站长 2026-11-12：挂单太多，一张张点很累）：只撤自己的 OTC 挂单，按市场分组，走 OTC 页同一套「一键撤销」
  // 钱包支持一次确认发一串就只确认一次；不支持就连着弹，每张只点一下确认。不改合约，和客户自己一张张撤完全一样
  function bindCancelAll(box, reload) {
    var bs = box.querySelectorAll("[data-cancel]"); if (bs.length < 2 || !box.parentNode) return;
    var bar = document.createElement("div"); bar.className = "sc-call";
    bar.innerHTML = '<button type="button" class="sc-callbtn">🧹 一键撤掉全部 OTC 挂单（' + bs.length + ' 张）</button><div class="sc-callbar" hidden><i></i></div><p class="sc-callst" hidden></p>';
    box.parentNode.insertBefore(bar, box);
    var btn = bar.querySelector("button"), st = bar.querySelector(".sc-callst"), pb = bar.querySelector(".sc-callbar");
    function say(t, bad) { st.hidden = false; st.className = "sc-callst" + (bad ? " down" : ""); st.textContent = t; }
    btn.onclick = function () {
      var K = A.otcKit; if (!K || !K.useMarket || !K.cancelMany) return;
      var by = {}, ks = [], n = 0;
      box.querySelectorAll("[data-cancel]").forEach(function (b) { if (b.disabled) return; var k = b.getAttribute("data-k"); if (!by[k]) { by[k] = []; ks.push(k); } by[k].push(Number(b.getAttribute("data-cancel"))); n++; });
      if (!n) return;
      // 站长 2026-11-12：点之前先说清楚钱包会弹几次、要多久（以前客户以为点一次就完，钱包连着弹以为出错了）
      var secs = n * 3, how = secs < 60 ? secs + " 秒" : Math.ceil(secs / 60) + " 分钟";
      if (!(A.sure || confirm)("要撤掉全部 " + n + " 张 OTC 挂单吗？\n\n① 钱包会连着弹出 " + n + " 次，每次点「确认」就行\n② 不用等，连着点完，大约 " + how + "\n③ 币全部退回你的钱包，不收费" + (ks.length > 1 ? "\n④ 你的单分在 " + ks.length + " 个市场，会一个市场一个市场撤" : "") + "\n\n（少数钱包支持一次确认，那就只弹 1 次）")) return;
      btn.disabled = true; say("正在连接钱包…");
      var i = 0, base = 0;
      function prog(d) { pb.hidden = false; pb.firstChild.style.width = Math.round((base + d) / n * 100) + "%"; }
      (function next() {
        if (i >= ks.length) return Promise.resolve();
        var k = ks[i++], tag = ks.length > 1 && MK[k] ? "【" + MK[k].chain + " " + MK[k].sym + "】" : "";
        K.useMarket(k);
        return K.cancelMany(by[k], function (t) { say(tag + t); }, prog).then(function () { base += by[k].length; prog(0); if (A.just) A.just.set("otc", k); return next(); });
      })().then(function () { say("✅ " + n + " 张全部撤掉了，币已退回你的钱包"); setTimeout(reload, 2500); },
        function (e) { btn.disabled = false; say((K.niceError ? K.niceError(e) : (e && e.message) || String(e)) + "（已撤的不受影响，刷新页面后再点一次撤剩下的）", true); });
    };
  }
  function positions(a, box) {
    var now = Date.now() / 1000, out = [];
    var jobs = [];
    // OTC 挂单（四个币市场）
    Object.keys(MK).forEach(function (k) {
      var freshQ = A.otcKit && A.otcKit.account && A.otcKit.account() === a && A.just && A.just.list("otc").length ? "&fresh=1" : "";
      // 窗口里的最近 1000 张 + 窗口之外自己更早挂的单（市场超过 1000 张后老单会被挡住，客户以为单子丢了）
      jobs.push(Promise.all([fetch("/api/book?m=" + k + freshQ).then(function (r) { return r.json(); }), fetch("/api/book?m=" + k + "&mine=" + a + freshQ).then(function (r) { return r.json(); }).catch(function () { return { older: [] }; })]).then(function (dd) {
        var d = dd[0], w = wordsOf(d.orders), n = w.length > 1 ? Number(BigInt("0x" + w[1])) : 0, from = Number(d.from || 0), m = MK[k];
        var rows = []; for (var i = 0; i < n; i++) rows.push({ id: from + i, o: w.slice(2 + i * 7, 9 + i * 7) });
        (dd[1].older || []).forEach(function (x) { if (x.id < from) rows.push(x); });
        for (var r2 = 0; r2 < rows.length; r2++) {
          var o = rows[r2].o, oid = rows[r2].id; if (!o || o.length < 7) continue;
          var maker = "0x" + o[0].slice(24), sell = o[1].slice(-1) === "1", open = o[2].slice(-1) === "1", exp = Number(BigInt("0x" + o[3])), gT = BigInt("0x" + o[4]), wT = BigInt("0x" + o[5]), gL = BigInt("0x" + o[6]);
          if (maker !== a || !open || exp <= now || gL === 0n) continue;
          var giveLeft = big(gL, sell ? m.dec : 18), wantLeft = gT > 0n ? big(gL * wT / gT, sell ? 18 : m.dec) : 0;
          var px = sell ? (giveLeft ? wantLeft / giveLeft : 0) : (wantLeft ? giveLeft / wantLeft : 0);
          var lockTxt = sell ? fmtA(giveLeft) + " " + m.sym : fmtA(giveLeft) + " DAI";
          out.push({ t: exp, k: k, id: oid, cancel: true, st: '<span class="sc-st ok">✅ 挂单中 · 你的 ' + lockTxt + ' 安全锁在 OTC 托管合约里，没成交随时撤回，到期自动退回</span>',
            html: sell ? "<b>OTC 挂单卖出</b> " + fmtA(giveLeft) + " " + m.sym + "，要价 " + fmtA(wantLeft) + " DAI（单价 " + px3(px) + "）· 剩 " + leftT(exp - now) + (m.chain === "Polygon" ? " · Polygon 链" : "")
            : "<b>OTC 挂单买入</b> " + fmtA(wantLeft) + " " + m.sym + "，锁定 " + fmtA(giveLeft) + " DAI（单价 " + px3(px) + "）· 剩 " + leftT(exp - now) + (m.chain === "Polygon" ? " · Polygon 链" : ""), href: "#/otc" + (k === "ailgns" ? "" : "/" + k), cta: "去 OTC 看 ›", ico: "📌" });
        }
      }).catch(function () {}));
    });
    // 域名挂单
    var meNow = A.otcKit && A.otcKit.account && A.otcKit.account() === a; // 查自己：跳过缓存，刚挂的单马上能看到
    jobs.push(fetch("/api/name-market" + (meNow ? "?f=1" : "")).then(function (r) { return r.json(); }).then(function (d) {
      (d.list || []).forEach(function (x) {
        if (x.maker !== a) return;
        var p = big(x.price, 18), just = A.just && A.just.has("names", x.label + "." + x.t);
        out.push({ t: x.expiry, just: just, st: '<span class="sc-st ok">✅ 在卖 · 名字安全托管在域名市场合约里，没卖掉随时撤回（到「域名 → 我的挂单」撤单）</span>', html: "<b>域名挂单出售</b> " + esc(x.label + "." + x.t) + "，标价 " + fmtA(p) + " DAI · 剩 " + leftT(x.expiry - now), href: "#/names/" + encodeURIComponent(x.label + "." + x.t), ico: just ? "🆕" : "🏷" });
      });
    }).catch(function () {}));
    // 借贷（借款单 / 出借单 / 借款中）
    Object.keys(LOANS).forEach(function (k) {
      var L = LOANS[k];
      jobs.push(call(L.c, "0x9d11ed75").then(function (h) {
        var count = Number(BigInt(h)), from = Math.max(0, count - 1000);
        if (!count) return;
        return call(L.c, "0x86b20104" + u256(from) + u256(count - from)).then(function (r) {
          var w = wordsOf(r), n = w.length > 1 ? Number(BigInt("0x" + w[1])) : 0;
          for (var i = 0; i < n; i++) {
            var o = w.slice(2 + i * 10, 12 + i * 10); if (o.length < 10) break;
            var br = "0x" + o[0].slice(24), ld = "0x" + o[1].slice(24), isOffer = o[2].slice(-1) === "1", st = Number(BigInt("0x" + o[3])), exp = Number(BigInt("0x" + o[4])), term = Number(BigInt("0x" + o[5])), due = Number(BigInt("0x" + o[6]));
            var col = big("0x" + o[7], L.dec), prin = big("0x" + o[8], 18), rep = big("0x" + o[9], 18);
            if (br !== a && ld !== a) continue;
            if (st === 0 && exp > now) {
              if (isOffer && ld === a) out.push({ t: exp, st: '<span class="sc-st ok">✅ 等人来借 · 你的 DAI 安全锁在借贷合约里，没人借随时撤回</span>', html: "<b>出借单挂着</b>：锁定 " + fmtA(prin) + " DAI 等人来借，到期收 " + fmtA(rep) + " DAI（" + Math.round(term / 86400) + " 天）· 剩 " + leftT(exp - now), href: "#/lend" + (k === "ailgns" ? "" : "/" + k), ico: "📣" });
              else if (!isOffer && br === a) out.push({ t: exp, st: '<span class="sc-st ok">✅ 等人来借给你 · 你的抵押币安全锁在借贷合约里，没人接随时撤回</span>', html: "<b>借款单挂着</b>：抵押 " + fmtA(col) + " " + L.sym + "，想借 " + fmtA(prin) + " DAI，到期还 " + fmtA(rep) + " DAI（" + Math.round(term / 86400) + " 天）· 剩 " + leftT(exp - now), href: "#/lend" + (k === "ailgns" ? "" : "/" + k), ico: "🤝" });
            } else if (st === 1) {
              if (br === a) out.push({ t: due, st: '<span class="sc-st warn">⏳ 借款中 · 抵押币锁在借贷合约里，到期前还款就退回</span>', html: "<b>借款中</b>：借了 " + fmtA(prin) + " DAI，到期要还 <b>" + fmtA(rep) + " DAI</b>，抵押 " + fmtA(col) + " " + L.sym + " · " + (due > now ? "还剩 " + leftT(due - now) + "，记得按时还" : "<b class=\"nm-bad\">已过期，抵押可能被处置</b>"), href: "#/lend" + (k === "ailgns" ? "" : "/" + k), ico: "💰" });
              else out.push({ t: due, st: '<span class="sc-st ok">✅ 出借中 · 本金已借出，到期对方还款直接到你钱包；逾期抵押币归你</span>', html: "<b>出借中</b>：借出 " + fmtA(prin) + " DAI，到期收回 " + fmtA(rep) + " DAI · " + (due > now ? "还剩 " + leftT(due - now) : "<b>已到期</b>，对方没还可以处置抵押"), href: "#/lend" + (k === "ailgns" ? "" : "/" + k), ico: "💵" });
            }
          }
        });
      }).catch(function () {}));
    });
    // 预言家本轮预测
    jobs.push(fetch("/api/oracle?a=" + a).then(function (r) { return r.json(); }).then(function (d) {
      var me = d.me || {};
      if (me.ps && me.ps.length) out.push({ t: 0, html: "<b>预言家</b>：本轮已预测 " + me.ps.map(function (p) { return "<b>" + p + "</b>"; }).join("、") + (me.n ? "（" + me.used + "/" + me.n + " 次）" : "") + "，晚 9–10 点揭晓", href: "#/oracle", ico: "🔮", cta: "看排行 ›" });
    }).catch(function () {}));
    return Promise.all(jobs).then(function () {
      if (!box) return out;
      if (!box.isConnected) return out;
      var oc0 = box.parentNode && box.parentNode.querySelector(".sc-call"); if (oc0) oc0.remove();
      if (!out.length) { box.innerHTML = '<p class="muted">现在没有挂着的单、没有借贷、没有预测 · <a href="#/otc">去 OTC 挂一单 →</a></p>'; var ps0 = document.getElementById("sc-possum"); if (ps0) ps0.textContent = "暂时没有"; return out; }
      // 刚挂的 OTC 单：同一市场里编号最大的那张高亮
      if (A.just) A.just.list("otc").forEach(function (j) { var cand = out.filter(function (x) { return x.k && (!j.key || x.k === j.key); }); if (cand.length) { var top = cand.reduce(function (m, x) { return x.id > m.id ? x : m; }); top.just = true; top.ico = "🆕"; } });
      out.sort(function (x, y) { return (y.just ? 1 : 0) - (x.just ? 1 : 0); }); // 刚操作的排最前
      var soon = out.filter(function (x) { return x.t && x.t * 1000 - Date.now() < 86400e3 && x.t * 1000 > Date.now(); }).length, expired = out.filter(function (x) { return x.t && x.t * 1000 <= Date.now(); }).length;
      out.forEach(function (x) { if (x.t && x.t * 1000 - Date.now() < 86400e3 && x.t * 1000 > Date.now()) x.html = '<span class="sc-soon">⏰ 24 小时内到期</span> ' + x.html; });
      var ps = document.getElementById("sc-possum"); if (ps) ps.textContent = "共 " + out.length + " 件" + (soon ? " · ⏰ " + soon + " 件快到期" : "") + (expired ? " · " + expired + " 件已到期（会自动退回）" : "");
      box.innerHTML = out.map(function (x) { x.owner = a; return posRow(x.ico, x.html, x.href, x.cta, x.just, x); }).join("");
      bindCancel(box, a, function () { positions(a, box); });
      bindCancelAll(box, function () { positions(a, box); });
      fillNames(box);
      return out;
    });
  }
  // 给客服机器人用：这个钱包正在进行中的事，纯文字一行一条
  A.myPositions = function (a) { return positions(String(a).toLowerCase(), null).then(function (out) { return (out || []).map(function (x) { return x.html.replace(/<[^>]+>/g, ""); }); }).catch(function () { return []; }); };

  // ===== 留言：列表、写信、发送（0 元交易带 data，钱包签名，只花 Gas）=====
  var SEEN_KEY = "msgSeen";
  function msgRow(a, m) {
    var mine = m.from === a, other = mine ? m.to : m.from, otherName = mine ? m.toName : m.fromName;
    var d = new Date(m.t + 8 * 3600e3), when = (d.getUTCMonth() + 1) + "/" + String(d.getUTCDate()).padStart(2, "0") + " " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
    return '<div class="lg-row' + (mine ? " msg-me" : "") + '"><span class="lg-ico">' + (mine ? "💬" : "📬") + '</span><div class="lg-main"><div class="lg-txt">' + (mine ? "我 → " : "") + '<a href="#/scan/' + other + '"><b>' + esc(otherName || A.short(other)) + "</b></a>" + (mine ? "" : " → 我") + '：' + esc(m.txt) + '</div><small>' + when + "</small></div>" + (mine ? "" : '<a class="lg-link" href="#/scan/' + other + '">回复 ›</a>') + "</div>";
  }
  function messages(a, via) {
    var box = document.getElementById("sc-msgs"), btn = document.getElementById("sc-msgbtn"), form = document.getElementById("sc-msgbox"), ta = document.getElementById("sc-mtxt"), st = document.getElementById("sc-mst"), n = document.getElementById("sc-mn");
    if (!box || !btn) return; /* 留言区不在页面上（客户已经切到别的页） */
    var me = A.otcKit && A.otcKit.account && A.otcKit.account();
    if (me && me === a) { btn.textContent = "📬 这是我的信箱"; btn.disabled = true; try { localStorage.setItem(SEEN_KEY, String(Date.now())); } catch (e) {} var pill = document.getElementById("msg-pill"); if (pill) pill.remove(); }
    fetch("/api/msg?a=" + a).then(function (r) { return r.json(); }).then(function (d) {
      if (!box.isConnected) return;
      var list = d.list || [];
      box.innerHTML = list.length ? list.slice(0, 50).map(function (m) { return msgRow(a, m); }).join("") : '<p class="muted">还没有留言。' + (me === a ? "" : "点右上角「💬 给 TA 留言」，第一个打招呼。") + "</p>";
    }, function () { box.innerHTML = '<p class="muted">留言读取失败</p>'; });
    btn.onclick = function () { form.hidden = !form.hidden; if (!form.hidden) ta.focus(); };
    ta.oninput = function () { n.textContent = Array.from(ta.value).length; };
    document.getElementById("sc-msend").onclick = function () {
      var txt = ta.value.trim(), sb = this;
      if (!txt) return A.errTip("先写点什么", ta);
      if (Array.from(txt).length > 200) return A.errTip("最多 200 字", ta);
      if (/https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|xyz|io|app|cc|top|vip|cn|me|link|site|online|shop|pro)\b|t\.me|微信|微信号|vx|wx|weixin|wechat|qq|扣扣|电报|telegram|tg|飞机|whatsapp|line\b|手机号|电话|加我|加一下|私聊|私信我|联系方式|联系我|\d{11}/i.test(txt)) return A.errTip("🛡️ 留言里不能有网址或联系方式（微信、QQ、电报、手机号等）。为了防骗，所有交流只在链上进行，骗子才会让你加联系方式。请删掉再发。", ta);
      var say = function (t) { st.textContent = t; };
      sb.disabled = true;
      var acct;
      A.otcKit.connect().then(function (acc) {
        acct = acc;
        if (acct === a) throw new Error("不能给自己留言");
        say("检查发信资格…");
        return nameOf(acct);
      }).then(function (nm) {
        if (!nm) throw new Error("只有注册了 .ailgns 域名并设为主名字的钱包才能发信。去「域名」页注册一个（最低 5 DAI），设为主名字后再来");
        say("🔒 这是一笔 0 元转账，文字放在交易里，只花约 0.001 DAI 的 Gas。请在钱包确认");
        var eth = W.get();
        return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: acct, to: a, value: "0x0", data: encodeMsg(txt) }] });
      }).then(function (hash) {
        say("已提交，等待链上确认…");
        return W.waitOn("anubis", hash).then(function () { return hash; });
      }).then(function (hash) {
        say("链上已确认，正在通知对方…");
        return fetch("/api/msg", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tx: hash }) }).then(function (r) { return r.json(); });
      }).then(function (r) {
        if (r.error) throw new Error(r.error);
        say("✅ 留言已上链" + (r.notified ? "，对方的 DeBox 已收到提醒" : "，对方进站就能看到"));
        ta.value = ""; n.textContent = "0";
        if (r.item) { var empty = box.querySelector("p.muted"); if (empty) empty.remove(); box.insertAdjacentHTML("afterbegin", msgRow(a, r.item)); }
        sb.disabled = false;
      }).catch(function (e) { sb.disabled = false; say(""); A.errTip((e && (e.message || e.reason)) || String(e), sb); });
    };
  }
  // 全站：连过钱包的人有新留言时，左下角出现小提示
  function msgPill() {
    if (!A.wallets || !A.wallets.silent) return;
    A.wallets.silent().then(function (acc) {
      if (!acc) return;
      acc = String(acc).toLowerCase();
      var seen = 0; try { seen = Number(localStorage.getItem(SEEN_KEY) || 0); } catch (e) {}
      return fetch("/api/msg?a=" + acc).then(function (r) { return r.json(); }).then(function (d) {
        var fresh = (d.list || []).filter(function (m) { return m.to === acc && m.t > seen; }).length;
        if (!fresh || document.getElementById("msg-pill")) return;
        var el = document.createElement("a"); el.id = "msg-pill"; el.className = "msg-pill"; el.href = "#/scan/" + acc; el.textContent = "📬 " + fresh + " 条新留言";
        document.body.appendChild(el);
      });
    }).catch(function () {});
  }
  setTimeout(msgPill, 4000);

  // 地址：我的钱、我的域名、我做过的事
  // ===== 订单分类：OTC / 借贷 / 域名 / 其他（全站「查订单」都走这里）=====
  var CATS = { all: "全部", otc: '<i class="gd-xin">信</i> OTC', loan: "🤝 借贷", names: "🌐 域名", other: "✨ 其他" };
  function catOf(txt) { return /域名|注册|续费|\.ailgns|\.lgns|主名字|转赠|置顶|名字/.test(txt) ? "names" : /借|还款|出借|抵押|逾期|利息/.test(txt) ? "loan" : /OTC|挂单|吃单|成交|撤单|买入|卖出|盘口|求购|手续费|套利|回购/.test(txt) ? "otc" : "other"; }
  function catBtns(a, cur, extra) { return '<div class="seg sc-cats">' + Object.keys(CATS).map(function (k) { return '<a href="#/scan/' + a + (k === "all" ? "" : "/" + k) + '" data-cat="' + k + '"' + (k === cur ? ' class="on"' : "") + ">" + CATS[k] + '<b class="sc-n" hidden></b></a>'; }).join("") + (extra || "") + "</div>"; }
  // 「在本站的事」：每个分类按钮上标出有几单（OTC 2 · 借贷 0…），一眼看到有没有订单挂着
  /* 英文 / 韩文版：这里写的字要先翻好再写（2026-11-28 查到：线上英文版账本打开十来秒就卡死，韩文版同样）。
     原因：下面只在「字变了」时才写，写的是中文；翻译程序（lang.js）马上把它换成英文，这里一比「不一样」又写回中文，
     两个都在盯页面变化的程序你改我、我改你，停不下来。直接写译好的字，翻译程序就不用再动它了。中文版没有 AIL_LANG_T，照旧写中文 */
  function TL(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function posCounts(root) {
    var pos = root.querySelector("#sc-pos"); if (!pos) return;
    var n = { all: 0, otc: 0, loan: 0, names: 0, other: 0 };
    pos.querySelectorAll(".lg-row").forEach(function (r) { if (!r.getAttribute("data-cat")) r.setAttribute("data-cat", catOf(r.textContent || "")); n.all++; n[r.getAttribute("data-cat")] = (n[r.getAttribute("data-cat")] || 0) + 1; });
    root.querySelectorAll("#sc-posc .sc-cats a").forEach(function (b) { var k = b.getAttribute("data-cat"), c = n[k] || 0, e = b.querySelector(".sc-n"); var t = c ? TL(c + " 单") : "0"; e.hidden = false; if (e.textContent !== t) e.textContent = t; b.classList.toggle("has", c > 0); }); // 只在变了才写，不然会触发 MutationObserver 死循环
    var sum = document.getElementById("sc-possum"), st = TL(n.all ? "共 " + n.all + " 单在挂" : "没有在挂的订单"); if (sum && sum.textContent !== st) sum.textContent = st;
  }
  function applyCat(root, cat) {
    root.querySelectorAll(".lg-row").forEach(function (r) {
      if (r.closest("#sc-msgs")) return; // 留言不是订单，不参与筛选
      if (!r.getAttribute("data-cat")) r.setAttribute("data-cat", catOf(r.textContent || ""));
      r.classList.toggle("sc-hide", !!cat && cat !== "all" && r.getAttribute("data-cat") !== cat);
    });
    posCounts(root);
    var call = root.querySelector(".sc-call"); if (call) call.hidden = !!cat && cat !== "all" && cat !== "otc"; // 批量撤单只在「全部 / OTC」里出现
    root.querySelectorAll(".lg-list:not(#sc-msgs)").forEach(function (l) {
      var vis = l.querySelectorAll(".lg-row:not(.sc-hide)").length, none = l.querySelector(".sc-none");
      if (!vis && cat && cat !== "all" && l.querySelector(".lg-row") && !none) { none = document.createElement("p"); none.className = "muted sc-none"; none.textContent = TL("这一类暂时没有"); l.appendChild(none); }
      if (none && (vis || !cat || cat === "all")) none.remove();
    });
  }
  // 给其它页面用的「查订单」条：输入框自动填当前钱包，四个分类按钮，一键到账本
  A.orderQuery = function (host, cat) {
    host.innerHTML = '<section class="card oq"><form class="oq-f"><span class="oq-l">📋 查我的订单</span><input class="oq-in" placeholder="钱包地址 / 域名（连过钱包会自动填）" autocomplete="off" autocapitalize="none" spellcheck="false">' +
      '<span class="seg oq-seg">' + ["all", "otc", "loan", "names", "other"].map(function (k) { return '<button type="button" data-c="' + k + '"' + (k === "all" ? ' class="on"' : "") + ">" + CATS[k] + "</button>"; }).join("") + '</span><button type="submit" class="oq-go">查询</button></form></section>';
    var inp = host.querySelector(".oq-in"), seg = host.querySelector(".oq-seg"), c = "all"; // 站长 2026-12-04：点「查询」默认到「全部」（以前默认跳到 OTC 分类，客户的单不在那一类就以为没有）；想只看一类自己点分类按钮
    seg.onclick = function (e) { var b = e.target.closest("button[data-c]"); if (!b) return; c = b.getAttribute("data-c"); seg.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === b); }); if (inp.value.trim()) go(true); };
    // 没填地址：先自动去连钱包（钱包浏览器里一点就连上），连上直接查；连不上才提示（站长 2026-11-09 晚：客户以为没自动连钱包）
    var connecting = false;
    function go(trusted) {
      var v = inp.value.trim();
      if (!v) {
        // 排查用（站长 2026-11-09 晚：进域名页就弹这条，面板复现不了）：把触发现场悄悄记到错误日志，看是谁在没人点的时候提交了这个表单
        // 2026-11-12：客户亲手点「查询」但没填地址是正常操作（下面会自动连钱包），不再记到错误日志；只记不是人点的那种
        if (!trusted) try { navigator.sendBeacon("/api/err", JSON.stringify({ p: location.hash.slice(0, 60), m: "oq-empty trusted=" + trusted + " " + String((new Error()).stack || "").replace(/\s+/g, " ").slice(0, 220), ua: navigator.userAgent.slice(0, 100) })); } catch (e) {}
        if (!trusted) return; // 不是客户亲手点的（脚本 / 浏览器自动触发）：不弹、不连钱包
        var kit = A.otcKit;
        if (kit && kit.connect && !connecting) {
          connecting = true;
          kit.connect().then(function () { connecting = false; var a = kit.account && kit.account(); if (a) { inp.value = String(a).toLowerCase(); go(true); } else { inp.focus(); A.errTip("先连钱包，或粘贴一个钱包地址 / 域名", inp); } }, function () { connecting = false; inp.focus(); A.errTip("先连钱包，或粘贴一个钱包地址 / 域名", inp); });
          return;
        }
        inp.focus(); return A.errTip("先连钱包，或粘贴一个钱包地址 / 域名", inp);
      }
      location.hash = "#/scan/" + encodeURIComponent(v) + (c === "all" ? "" : "/" + c);
    }
    host.querySelector(".oq-f").onsubmit = function (e) { e.preventDefault(); go(!!(e && e.isTrusted)); };
    var fill = function (acc) { if (acc && !inp.value) inp.value = String(acc).toLowerCase(); };
    if (A.wallets && A.wallets.silent) A.wallets.silent().then(fill).catch(function () {});
    if (A.otcKit && A.otcKit.account && A.otcKit.account()) fill(A.otcKit.account());
    if (A.wallets && A.wallets.onAccounts) A.wallets.onAccounts(function (accs) { var a = Array.isArray(accs) ? accs[0] : accs; if (a) fill(a); }); // 钱包稍后连上也自动填
    return { set: function () { c = "all"; seg.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-c") === "all"); }); }, fill: fill }; // 换页面也回到「全部」
  };
  function addrView(a, out, via, cat, isAppr) {
    lastListAddr = a;
    lastListHash = "#/scan/" + a + (isAppr ? "/appr" : cat && CATS[cat] ? "/" + cat : "");
    var wait = '<p class="muted sc-wait">读取中…</p>';
    try { out.style.setProperty("--sc-h", String(225 + parseInt(a.slice(2, 8), 16) % 70)); } catch (e) {} // 每个地址一个专属的紫蓝色调（只管头像色）
    // 站长 2026-11-10：运营地址不再整页隐藏（站长自己也看不到挂单没法撤）；对外顶部一张说明卡，明细照常显示但支出说法婉转（见 translate）
    var teamNote = TEAM[a] && !isMe(a) ? '<section class="card"><h2>🔧 运营维护地址</h2><p>这是本站<b>运营维护和市场托底</b>用的地址：服务器、节点、客服、开发等日常开支，以及在 OTC 挂买单托底、注入预测奖池的资金都从这里出。</p><p class="muted">客户的钱从不经过这里：挂单资金在 OTC 托管合约，借贷资金在借贷合约，域名在域名合约，都可以在账本里查到每一笔。</p></section>' : "";
    // 站长随后还要加一句「把 AiLGNS 拉升 100 倍」：没写。那是对币价的承诺，机器人只是跟着 DEX 价挂买单、抬不了币价，写了就是骗客户进场，涨不到还要担责；只写了做得到的「把买单价挂得更高更稳」。手续费那句按他说的删了
    // 站长 2026-11-17 深夜：说明里不要出现「抛售」两个字（哪怕是「不是抛售」），那个词本身会引起恐慌 → 改讲它做的正事：把买单价格拉高。它会把收来的币换回 DAI 这件事照实保留
    if (FAKE[a]) teamNote = '<section class="card sc-flag"><h2>🚫 风险提示：假 AILGNS</h2><p>' + (a === FAKE_TOKEN ? '这个币叫「AILGNS / 新 AILGNS」，但它<b>不是真的 AiLGNS</b>，全链只有几个地址持有。真的 AiLGNS 合约是 0x256edb652db43e721ec6a12b6b51b6967d3bb8cb。' : '这个地址和「假 AILGNS」有关：有人仿冒本站做了一个「AiLGNS OTC 担保交易」页面，卖的是假币，买家付的 DAI 直接进了对方钱包。技术人员已经在链上逐个核对过。') + '</p><p>它不是本站的合约或钱包。请不要向它付款、不要给它授权；本站只有 ailgns.dev 这一个正式网址。</p><p>仿冒网站的网址是 ailgns.fun，它不是本站。请不要打开它，不要在上面连接钱包、点授权。</p><p class="muted">官方不会主动私聊你，不会索要助记词、私钥。</p></section>';
    if (FLAG[a]) teamNote = '<section class="card sc-flag"><h2>⚠️ 风险提示：涉嫌盗号钱包</h2>' + (FLAG_WHY[a] || '<p>有客户报案：2026 年 11 月 22 日被冒充客服的骗子骗走助记词，钱包里的创世域名被转到了这个地址。技术人员已经逐笔核对过链上记录。</p><p>本站域名市场已不再展示这个地址的挂单。请不要和它交易。</p>') + '<p class="muted">官方不会主动私聊你，不会索要助记词、私钥。凡是私聊你的「客服」都是骗子。</p></section>';
    if (STOLEN[a]) teamNote = '<section class="card sc-flag"><h2>🚨 安全提醒：已报失被盗钱包（严禁退款 / 转币）</h2><p>' + esc(STOLEN[a]) + '</p><p>请所有用户与工作人员切勿再向该地址转入任何代币、退款或 Gas 费，否则会立刻落入黑客手中。真实失主请通过「<a href="#/feedback">反馈工单</a>」联系官方人工核实处理。</p></section>';
    if (TP[a]) teamNote = tpCard(a);
    if (A.BOT && a === A.BOT && !isMe(a)) teamNote = '<section class="card"><h2>🤖 官方做市机器人</h2><p>这是团队的<b>做市机器人</b>，全天在本站 OTC 挂买单。它做的事只有一件：<b>把买单的价格拉高</b>，一直挂在紧贴官方 DEX 实际到手价的位置，让想卖 AiLGNS 的朋友随时有人接、卖得上价。</p>' +
      '<p>有它在，盘口上的最高买价比以前高出一截，而且全天不断档。</p>' +
      '<p class="muted">它是这样循环的：挂买单 → 有客户卖给它 → 把收到的币换回 DAI → 接着挂下一张买单。它自己不囤币，买进多少、换出多少，下面每一笔都能对上。</p><p>团队会继续努力，把买单的价格挂得更高、更稳。</p></section>';
    if (a === C.gen) teamNote = '<section class="card"><h2>🎁 创世分红奖池</h2><p>这是<b>创世域名分红的奖池钱包</b>，地址公开，谁都能查：普通域名的销售收入由团队钱包转进来；奖池满 500 DAI 自动开奖，中奖的钱从这里出——在本站 OTC 买成 AiLGNS，直接转到中奖钱包。</p><p class="muted">下面的余额是直接读链的实时数字。官方区块浏览器页面上的「余额」有时要晚几个小时才更新，以这里为准。<a href="#/bonus">看分红规则和开奖结果 ›</a></p></section>';
    if (a === "0x5b4946b040d1cc4730a54949c51bbdb622258389") teamNote = '<section class="card"><h2>🤝 官方撮合 LP 唯一专户</h2><p>这是 AiLGNS 官方<b>撮合 LP 唯一公开专户</b>（普通 EOA 钱包，零自定义托管合约），所有进出均在 Anubis 链上实时公开可查。</p><p class="mono" style="word-break:break-all;font-size:13px;font-weight:700;margin:6px 0">0x5b4946b040d1cc4730a54949c51bbdb622258389</p><p><button type="button" class="ghost sc-copy" data-cp="0x5b4946b040d1cc4730a54949c51bbdb622258389">📋 复制官方专户地址</button></p><p class="muted">防骗提醒：凡是私聊发来其它地址要求转币的都是骗子；建议始终通过官方页面核验地址与官方主域名后再发起转账。</p></section>';
    var fastNote = a === C.fast ? '<section class="card"><h2>⚡ 极速预言家奖池</h2><p>这是<b>极速预言家的奖池钱包</b>：客户批量注册域名换票的钱进到这里，猜中的奖金从这里发出（换成 AiLGNS 自动转到中奖的钱包）。</p><p class="muted">余额和每一笔进出都在链上，下面就能查。<a href="#/fast">去极速预言家 →</a></p></section>' : "";
    if (a === C.topics) fastNote += '<section class="card"><h2>🔥 热点话题预测合约（AilgnsTopicMarkets）</h2><p>这是 <b>100% 链上非托管二元预测奖池合约</b>：仅支持 DAI / AiLGNS / LGNS 单币专场，无管理员提款后门；正常揭晓收 5% 封顶手续费直达收款钱包，单边/流局/超时 24h 自动 0% 费全额退本金。</p><p class="muted">所有进出都在 Anubis 链上公开可查。<a href="#/topics">去热点盘口 →</a></p></section>';
    var S = { head: teamNote + fastNote + (C.market[a] ? '<section class="card"><p class="muted">🏷 这是<b>域名市场的托管合约</b>：所有正在出售的域名都暂时存在这里，不是某个人的钱包。下面列出的是全部在卖的域名。</p></section>' : "") +
      // 用地址查：上面搜索框里已经是地址了，不再重复显示（站长 2026-11-06）；用名字查才显示名字 + 地址
      (via || KNOWN[a] ? '<section class="card sc-head"><h2 id="sc-h2">' + (via ? "🌐 " + esc(via) : "👤 " + KNOWN[a]) + '</h2><p class="sc-addr"><span class="mono">' + a.slice(0, 6) + "…" + a.slice(-4) + '</span><button type="button" class="ghost sc-copy" data-cp="' + a + '">复制完整地址</button></p></section>' : '<div id="sc-head-slot"></div>') + '<div id="sc-who"></div>',
      msg: '<section class="card" id="sc-msgc"><div class="card-head"><h2>📬 留言</h2><button type="button" class="nm-go sc-msgbtn" id="sc-msgbtn">💬 给 TA 留言</button></div>' +
      '<div id="sc-msgbox" hidden><textarea id="sc-mtxt" maxlength="200" rows="3" placeholder="写给 TA 的话（200 字以内）。留言会永久记录在链上，所有人可见，只花约 0.001 DAI 的 Gas。"></textarea>' +
      '<div class="sc-mrow"><small class="muted"><span id="sc-mn">0</span>/200 · 只有注册了 .ailgns 域名并设为主名字的钱包才能发信</small><button type="button" class="nm-go" id="sc-msend">发送留言</button></div><p class="muted nm-st" id="sc-mst"></p></div>' +
      '<div class="lg-list" id="sc-msgs">' + wait + "</div></section>",
      bal: '<section class="card sc-balc"><div class="card-head"><h2>💰 账户余额</h2><span class="muted" id="sc-balsum"></span></div><div class="sc-bal" id="sc-bal">' + wait + '</div><div id="sc-balx"></div></section>',
      pos: '<section class="card" id="sc-posc"><div class="card-head"><h2>📌 在本站的事</h2><span class="muted" id="sc-possum">挂单 · 借贷 · 预测</span></div>' + catBtns(a, cat || "all") + '<div class="lg-list" id="sc-pos">' + wait + "</div></section>",
      // 站长 2026-11-23：客户买了卡牌在账户里找不到 → 账本加卡牌 / NFT 显示框（别人的钱包没有就不占地方，自己的钱包没有也说一声）
      cards: '<section class="card" id="sc-cardc" hidden><div class="card-head"><h2 id="sc-ch">🃏 我的卡牌</h2><span class="muted">买到的卡牌显示在这里</span></div><div id="sc-cards">' + wait + "</div></section>",
      names: '<section class="card"><h2 id="sc-nh">🌐 我的域名</h2><div id="sc-names">' + wait + "</div></section>",
      // 站长 2026-11-11：不全折叠，先露最新 5 条，其余点「展开看更多」（见 clipLg）
      hist: '<section class="card sc-histc"><div class="card-head"><div class="sc-fh"><h2>📜 钱的来龙去脉</h2><span class="muted" id="sc-hsum">转进来、转出去、买了什么 · 最新在上</span></div><button type="button" class="sc-hbtn" id="sc-hbtn" hidden>收起 ▴</button></div><div class="lg-list sc-clip" id="sc-lg">' + wait + "</div></section>" };
    // 顺序：查订单（带分类）或查自己的钱包时，「正在进行中」紧跟在钱包信息后面，一打开就看到；查别人才先看留言
    var mine = A.otcKit && A.otcKit.account && A.otcKit.account() === a;
    // 站长 2026-11-06 定（白居易原则：大爷大妈一眼看懂）：先看有多少钱 → 在本站有什么事（挂单/到期/借贷）→ 钱去了哪里 → 域名 → 留言
    /* 站长 2026-11-11：点「查看奖池钱包」进来，先看到大字承诺 */
    if (a === C.pool) S.pledge = '<section class="card sc-pledge"><div class="sc-pl-grid"><div><b>100%</b><span>奖金全在这个账户</span></div><div><b>足额</b><span>有多少发多少，不打折</span></div><div><b>秒发</b><span>中奖按规则自动发到你钱包</span></div></div>' +
      '<p class="muted">预言家页面大字显示的奖池，就是下面这个钱包的实际余额（AiLGNS 按现价折算），链上任何人可查、谁也改不了。</p></section>';
    if (a === C.pool) S.pays = '<section class="card sc-pays"><div class="card-head"><h2>💸 发放记录</h2><span class="muted">奖金从这个钱包发出 · 链上可查</span></div><div id="sc-pays">' + wait + '</div></section>';
    S.appr = '<section class="card" id="sc-apc"><div class="card-head"><h2>🔑 授权检查</h2><span class="muted">谁能动这个钱包的币</span></div>' +
      '<p class="muted">「授权」就是允许某个合约从这个钱包里扣币。用不着的、不认识的，建议取消。取消不收费，只花一点链上 Gas。</p>' +
      '<button type="button" class="ghost sc-apgo" id="sc-apgo">🔍 查一下这个钱包的授权</button><div id="sc-apl"></div></section>';
    if (TP[a]) S.msg = ""; // 第三方程序的地址：不显示留言卡
    out.innerHTML = ["head", "pledge", "bal", "cards", "pays", "pos", "appr", "hist", "names", "msg"].filter(function (k) { return S[k]; }).map(function (k) { return S[k]; }).join("");
    apprBind(a);
    // 📍 这个钱包最近从哪里连过网站：只有浏览器里存着站长口令（登录过工单后台）才去查、才显示；客户看不到这张卡（/api/geo 没口令一律拒绝）
    try {
      var gk = localStorage.getItem("fbKey");
      if (gk) fetch("/api/geo?key=" + encodeURIComponent(gk) + "&a=" + a).then(function (r) { return r.json(); }).then(function (g) {
        if (!g || g.error || !out.isConnected || !out.firstElementChild) return;
        var CN = { CN: "中国大陆", HK: "香港", TW: "台湾", MO: "澳门", US: "美国", CA: "加拿大", JP: "日本", KR: "韩国", SG: "新加坡", MY: "马来西亚", TH: "泰国", VN: "越南", AU: "澳大利亚", GB: "英国", DE: "德国", FR: "法国", AE: "阿联酋", KH: "柬埔寨", PH: "菲律宾", ID: "印尼" };
        var NET = function (n) { return /chinanet|china telecom/i.test(n) ? "中国电信" : /china mobile|cmnet/i.test(n) ? "中国移动" : /unicom/i.test(n) ? "中国联通" : /broadnet|broadcasting/i.test(n) ? "中国广电" : n; };
        var bjt = function (t) { var d = new Date(t + 8 * 3600e3); return (d.getUTCMonth() + 1) + "/" + String(d.getUTCDate()).padStart(2, "0") + " " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0"); };
        var l = g.list || [], el = document.createElement("section");
        el.className = "card sc-geo";
        el.innerHTML = '<div class="card-head"><h2>📍 连接地区</h2><span class="muted">只有站长看得到 · 留 30 天</span></div>' +
          (l.length ? l.map(function (x) { return '<div class="sc-pay"><div>' + (x.relay ? '<b>经香港中转机打开</b><br><small class="muted">修复前的记录：只记到了本站中转机，不是客户位置</small>' : '<b>' + esc((CN[x.c] || x.c) + (x.r ? " · " + x.r : "")) + '</b>' + (x.dc ? '<br><small style="color:#b45309">⚠️ 疑似 VPN / 机房，位置不可信</small>' : "") + (x.net ? '<br><small class="muted">网络：' + esc(NET(x.net)) + "</small>" : "")) + '</div><div class="sc-payr"><small class="muted">' + (x.t0 && x.t - x.t0 > 3600e3 ? bjt(x.t0) + " 起，最近 " : "") + bjt(x.t) + "（北京时间）</small></div></div>"; }).join("") : '<p class="muted">最近 30 天，没有人带着这个地址打开过本站（或者是在这个功能上线之前）。</p>') +
          '<p class="muted" style="font-size:12.5px">只到省，不存 IP。位置是按上网出口猜的：手机流量的出口可能在别的省，开 VPN 的显示的是机房位置。只能说明有人带着这个地址从那里打开过网站，不能证明就是钱包主人。只当参考。</p>';
        out.insertBefore(el, out.firstElementChild.nextSibling);
      }).catch(function () {});
    } catch (e) {}
    if (S.pays) fetch("/api/oracle").then(function (r) { return r.json(); }).then(function (j) {
      var KN = { king: "🏆 贡献王", closest: "🥇 天眼通", second: "🥈 地灵通", jackpot: "🎯 神算子", daily: "🎯 每日前三" }, box = document.getElementById("sc-pays"); if (!box) return;
      var l = (j.pays || []).slice().sort(function (x, y) { return x.day < y.day ? 1 : x.day > y.day ? -1 : 0; });
      // 站长 2026-11-15：只露最新 3 条，其余折叠
      var payRow = function (x) {
        return '<div class="sc-pay"><div><small class="muted">' + esc(x.day) + " · " + (KN[x.kind] || esc(x.kind)) + "</small><b>" + esc(x.name) + '</b></div><div class="sc-payr"><b>' + (x.ail ? Number(x.ail).toFixed(4) + " AiLGNS" : Number(x.amt).toFixed(2) + " DAI") + "</b><small class=\"muted\">≈ " + Number(x.amt || 0).toFixed(2) + " DAI</small>" +
          (x.tx ? '<a href="#/scan/' + esc(x.tx) + '">查看转账 →</a>' : "") + "</div></div>";
      };
      box.innerHTML = l.length ? l.slice(0, 3).map(payRow).join("") + (l.length > 3 ? '<details class="sc-paymore"><summary>展开更早的 ' + (l.length - 3) + " 条</summary>" + l.slice(3).map(payRow).join("") + "</details>" : "") : '<p class="muted">最近 14 天还没有发奖</p>';
    }).catch(function () { var b = document.getElementById("sc-pays"); if (b) b.innerHTML = '<p class="muted">发放记录暂时读不到，稍后刷新</p>'; });
    var cpb = out.querySelector(".sc-copy"); if (cpb) cpb.onclick = function () {
      var done = function () { cpb.textContent = "已复制"; };
      var old = function () { try { var t = document.createElement("textarea"); t.value = a; t.setAttribute("readonly", ""); t.style.cssText = "position:fixed;left:-999px;top:0;opacity:0"; document.body.appendChild(t); t.select(); var ok = document.execCommand("copy"); t.remove(); cpb.textContent = ok ? "已复制" : "请长按地址复制"; } catch (e) { cpb.textContent = "请长按地址复制"; } };
      try { navigator.clipboard.writeText(a).then(done, old); } catch (e) { old(); }
    };
    var el = function (id) { return document.getElementById(id); };
    nameOf(a).then(function (primary) {
      if (!el("sc-who")) return;
      if (A.credOf) A.credOf(a).then(function (c) {
        var bc = out.querySelector(".sc-balc .card-head"); if (!bc || KNOWN[a] || TP[a]) return;
        bc.insertAdjacentHTML("afterend", '<p class="sc-cred"><i class="cred cred' + c.lv + '">' + c.name + '</i> ' + (c.wk ? '上周本站 OTC 成交 <b>' + c.wk.vol.toLocaleString("en-US") + ' DAI</b> · ' + c.wk.n + ' 笔 · 排第 <b>' + c.wk.r + '</b>（共 ' + c.players + ' 人）' : '上周没有成交') + '<span class="muted"> · 累计 ' + c.vol.toLocaleString("en-US") + ' DAI · 牌子按上周名次评，每周一轮换，<a href="#/rank">看规则</a></span></p>');
      }).catch(function () {});
      var slot = el("sc-head-slot");
      var bdg = BADGE[a] ? ' <i class="sc-bdg">' + BADGE[a] + "</i>" : ""; // 身份标注：账本顶上的大名字后面也挂上
      var pg = primary ? (nameGen(a) || nameGen(primary)) : 0;
      if (primary && !via && slot) slot.outerHTML = '<section class="card sc-head"><h2>' + (pg > 0 ? nameHtml(a, primary, "", pg) : ("🌐 " + esc(primary))) + bdg + ' <small class="muted">这个钱包的名字</small></h2></section>';
      else if (bdg && slot) slot.outerHTML = '<section class="card sc-head"><h2>' + bdg + "</h2></section>";
      else if (slot) slot.remove();
      var bc = out.querySelector(".sc-balc"); if (bc && !primary && !KNOWN[a] && !TP[a]) bc.insertAdjacentHTML("beforeend", '<p class="muted sc-noname">这个钱包还没有名字 · <a href="#/names">花 5 DAI 起一个 →</a></p>');
      if (el("sc-who")) el("sc-who").remove();
    });
    // 余额：最值钱的三种大字（AiLGNS / LGNS / DAI），折算成 DAI 合计；其它币小字列出；Gas 不单列（这条链 Gas 就是 DAI）
    // 站长 2026-11-28 加 gLGNS：1 枚约 8 万多 DAI，以前混在「其它」里只写个 0.01，客户看不出值多少钱。只认官方 gLGNS 合约，同名的山寨币还在「其它」里
    var px = { AiLGNS: 0, LGNS: 0, gLGNS: 0 }, GLGNS = "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c";
    var pxJob = Promise.all([fetch("/api/book?m=ailgns").then(function (r) { return r.json(); }), fetch("/api/book?m=lgns").then(function (r) { return r.json(); })]).then(function (j) {
      var rs = function (x, dec) { var w = (x.reserves || "0x").slice(2).match(/.{64}/g); if (!w || w.length < 2) return 0; var r0 = Number(BigInt("0x" + w[0])) / Math.pow(10, dec), r1 = Number(BigInt("0x" + w[1])) / 1e18; return r0 ? r1 / r0 : 0; };
      px.AiLGNS = rs(j[0], 18); px.LGNS = rs(j[1], 9);
    }).catch(function () {});
    var pxG = fetch("/api/book?m=glgns").then(function (r) { return r.json(); }).then(function (x) { // gLGNS/DAI 池子：DAI 地址小、排在前面（和上面两个池子相反）
      var w = (x.reserves || "0x").slice(2).match(/.{64}/g); if (!w || w.length < 2) return;
      var d = Number(BigInt("0x" + w[0])) / 1e18, g = Number(BigInt("0x" + w[1])) / 1e18; px.gLGNS = g ? d / g : 0;
    }).catch(function () {});
    // 站长 2026-12-02「账本更新不及时」：官方浏览器记的余额有时比链上晚（DAI 付了手续费它不跟着减，原生余额有时晚几个小时）。
    //   四种主要的币直接读链（和钱包里看到的一样），读不到才用浏览器的；其它小币照旧用浏览器的
    var liveJob = Promise.all([W.rpcOn("anubis", "eth_getBalance", [a, "latest"]), call("0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", "0x70a08231" + u256(a)), call("0x4d1d808a081fdac440703b3765fc61f8028c06b8", "0x70a08231" + u256(a)), call(GLGNS, "0x70a08231" + u256(a))]).then(function (x) {
      var f = function (h, dec) { return Number(BigInt(h) / BigInt(Math.pow(10, dec - 6))) / 1e6; }; // 往下取到百万分之一
      return { DAI: f(x[0], 18), AiLGNS: f(x[1], 18), LGNS: f(x[2], 9), gLGNS: f(x[3], 18) };
    }).catch(function () { return null; });
    Promise.all([get("/addresses/" + a + "/token-balances").catch(function () { return []; }), pxJob, pxG, liveJob]).then(function (r) {
      var bals = r[0] || [], main = ["AiLGNS", "LGNS", "DAI", "gLGNS"], num = {}, others = [];
      bals.forEach(function (b) {
        if (!b.token || b.token.type !== "ERC-20") return;
        var v = Number(b.value || 0) / Math.pow(10, Number(b.token.decimals || 18)); if (v < 1e-6) return;
        var fk = fakeSym(b.token, ""), ta = String(b.token.address_hash || b.token.address || "").toLowerCase();
        if (!fk && main.indexOf(b.token.symbol) >= 0 && (b.token.symbol !== "gLGNS" || ta === GLGNS)) num[b.token.symbol] = v; else others.push({ sym: fk || b.token.symbol, v: v });
      });
      if (r[3]) Object.keys(r[3]).forEach(function (k) { if (r[3][k] >= 1e-6) num[k] = r[3][k]; else delete num[k]; }); // 链上读到的为准
      var box = el("sc-bal"); if (!box) return;
      var fb = function (v) { return v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : v >= 100 ? v.toFixed(2) : v >= 1 ? (+v.toFixed(4)).toString() : v ? (+v.toPrecision(4)).toString() : "0"; }; // 大字余额：数字别太长，手机上不换行
      var total = (num.DAI || 0) + (num.AiLGNS || 0) * px.AiLGNS + (num.LGNS || 0) * px.LGNS + (num.gLGNS || 0) * px.gLGNS;
      var have = main.map(function (k) { var v = num[k] || 0; return { k: k, v: v, worth: k === "DAI" ? v : v * (px[k] || 0) }; }).filter(function (c) { return c.v > 0; }).sort(function (x, y) { return y.worth - x.worth; }); // 站长 2026-11-07：为 0 的不显示，有钱的高亮、按价值排
      box.className = "sc-bal sc-n" + Math.min(have.length, 4);
      box.innerHTML = have.length ? have.map(function (c, i) {
        return '<div class="sc-coin sc-has' + (i === 0 ? " sc-top" : "") + '"><span><img class="sc-ci" src="icons/tokens/' + c.k.toLowerCase() + '.png?v=1" alt="">' + c.k + (c.k === "DAI" ? "（1 DAI ≈ 1 美元）" : "") + "</span><b>" + fb(c.v) + "</b>" + (c.k !== "DAI" && c.worth ? "<small>≈ " + fb(c.worth) + " DAI</small>" : "") + "</div>";
      }).join("") : '<div class="sc-coin sc-zero"><span>AiLGNS · LGNS · DAI</span><b>0</b></div>';
      var sum = el("sc-balsum"); if (sum) sum.textContent = total ? "一共约 " + fb(total) + " DAI" : "这个钱包现在没有钱";
      awayBox(a, px, fb);
      var bx = el("sc-balx"); if (bx) bx.innerHTML = others.length ? '<p class="muted sc-others">其它：' + others.sort(function (x, y) { return y.v - x.v; }).slice(0, 8).map(function (o) { return esc(o.sym) + " " + amt(String(Math.round(o.v * 1e6)), 6); }).join(" · ") + "</p>" : "";
    });
    var nftJob = allNfts(a);
    cardsBox(a, nftJob);
    nftJob.then(function (x) {
      var mine = (x.items || []).filter(function (n) { var t = (n.token.address_hash || "").toLowerCase(); return t === NAMES.ailgns || t === NAMES.lgns; });
      if (!el("sc-names")) return;
      if (A.hidden && A.hidden[String(a).toLowerCase()]) { el("sc-names").innerHTML = '<p class="muted">🔒 不公开</p>'; return; }
      el("sc-nh").textContent = "🌐 我的域名（" + mine.length + "）";
      el("sc-names").innerHTML = mine.length ? '<div class="sc-names">' + mine.map(function (n) {
        var nm = (n.metadata && n.metadata.name) || "", gn = nm ? nameGen(nm) : 0;
        if (gn > 0) return '<a class="gn-nm sc-gn-a" href="#/names/' + encodeURIComponent(nm) + '" title="🌟 创世域名 #' + gn + '"><span class="gn-star" aria-hidden="true">👑</span><span class="gn-txt" data-nolang>' + esc(nm) + '</span><span class="gn-no" data-nolang>#' + gn + "</span></a>";
        return '<a href="#/names/' + encodeURIComponent(nm) + '">' + esc(nm || "#" + String(n.id).slice(0, 8)) + "</a>";
      }).join("") + "</div>" : '<p class="muted">没有域名 · <a href="#/names">去注册 →</a></p>';
    });
    messages(a, via);
    positions(a, el("sc-pos"));
    // 分类筛选：列表是异步填进来的，变一次就重新打标签 + 过滤；带分类进来的直接滚到「正在进行中」
    if (window.MutationObserver) { var mo = new MutationObserver(function () { applyCat(out, cat); }); mo.observe(out, { childList: true, subtree: true }); }
    applyCat(out, cat);
    if (cat) setTimeout(function () { var p = el("sc-posc"); if (p) window.scrollTo({ top: p.getBoundingClientRect().top + window.pageYOffset - 70, behavior: "smooth" }); }, 700);
    if (isAppr) {
      setTimeout(function () { jumpToAppr(); }, 180);
      setTimeout(function () {
        var s = el("sc-apc"); if (!s) return;
        var top = s.getBoundingClientRect().top;
        if (top < 40 || top > 260) jumpToAppr();
      }, 850);
    }
    if (cat && cat !== "all" && el("sc-lg")) el("sc-lg").setAttribute("data-open", "1"); // 按分类查订单时不截断，不然筛完可能一条都看不到
    ledger(a, el("sc-lg"));
    return Promise.resolve();
  }

  // 交易哈希：一句人话 + 几个关键信息（带返回按钮与当前钱包视角聚焦，工单 #823）
  function txView(h, out, focusAddr) {
    var focus = /^0x[0-9a-f]{40}$/i.test(focusAddr || "") ? focusAddr.toLowerCase() : "";
    return Promise.all([get("/transactions/" + h), get("/transactions/" + h + "/token-transfers").catch(function () { return { items: [] }; })]).then(function (x) {
      var t = x[0], tt = x[1].items || [], a = (t.from && t.from.hash || "").toLowerCase();
      var viewAddr = focus && focus !== a ? focus : a;
      var r = translate(viewAddr, { tx: t, tr: tt, h: h, t: t.timestamp });
      var tp = tpOf(t, tt), tf = failed(t) ? tpHint(t) : null, tz = lc(t.to), tagged = {}; // 第三方程序 / 第三方合约：成功的 tp，没成功的 tf
      if (tp && tp.n && (!focus || focus === a)) r = { ico: "⇄", text: tp.one };
      var backAddr = focus || lastListAddr || a;
      var backHref = (lastListHash && (!focus || lastListAddr === focus)) ? lastListHash : "#/scan/" + (backAddr || "");
      var tpMark = function (z, role) { // 这笔交易里第三方的地址后面挂牌（流向里只在第一次出现时挂）
        if (TP[z]) return tpTag(z, role);
        if ((tp && tp.p === 0 && (z === tp.taker || z === tz)) || (tf && tf.p === 0 && z === tz)) return tag3p("第三方合约", 1);
        return "";
      };
      out.innerHTML = '<section class="card"><div class="card-head sc-txhead"><button type="button" class="sc-back" id="sc-back">← 返回</button><h2>🧾 这笔交易</h2></div>' +
        '<div class="lg-one"><span class="lg-ico">' + r.ico + '</span><div>' + r.text + "</div></div>" +
        '<div id="sc-tx-raw"><dl class="nm-dl"><dt>谁操作的</dt><dd>' + who(a) + (!TP[a] && TP[tz] && TP[tz].x && !failed(t) ? tag3p("第三方程序 · 发指令的钱包") : "") + "</dd><dt>时间</dt><dd>" + (t.timestamp ? (bj(t.timestamp) + "（北京时间）") : "待上链确认") + "</dd><dt>状态</dt><dd>" + (!failed(t) ? (t.status === "ok" || t.result === "success" ? '<b class="nm-ok">✅ 成功</b>' : '<b class="muted">⏳ 确认中</b>') : '<b class="nm-bad">❌ 失败</b>（币没动' + gasFeeTxt(t) + '）<div class="sc-why' + (tf ? " tp" : "") + '" id="sc-why">为什么：查询中…</div>') + "</dd><dt>链上 Gas 费</dt><dd>" + amt(t.fee && t.fee.value, 18) + " DAI</dd>" +
        (t.to && t.to.hash ? "<dt>对象</dt><dd>" + (KNOWN[t.to.hash.toLowerCase()] ? '<b class="sc-kn">' + KNOWN[t.to.hash.toLowerCase()] + "</b>" : who0(t.to.hash) + tpMark(tz, 1)) + "</dd>" : "") + "</dl>" +
        /* 站长 2026-11-25：交互的合约不是本站的、也不在官方名单里，要提醒。只说「不认识」，不说它一定有问题（我们没法替客户判断）；被报案的地址另有红字 */
        (function () {
          var z = t.to && t.to.hash ? t.to.hash.toLowerCase() : "";
          if (!z || !t.to.is_contract) return "";
          if (FAKE[z]) return '<p class="sc-unk bad">🚨 <b>假币 / 仿冒合约</b>：这笔交易的对象和「假 AILGNS」有关（不是本站的合约，卖的也不是真的 AiLGNS）。请不要再向它付款；给过它授权的，请到钱包页的「授权检查」里取消。</p>';
          if (FLAG[z]) return '<p class="sc-unk bad">🚨 <b>风险合约</b>：这笔交易的对象是被客户报案的地址，请不要再和它打交道；给过它授权的，请到钱包页的「授权检查」里取消。</p>';
          if (BATCH_SEND[z]) return '<p class="sc-unk ok">🛡️ 这是<b>本站官方部署的 LP 拼车零托管防重直发合约</b>（无管理员、不存币，同一订单链上永久只付 1 次，发完授权自动归零）。</p>';
          if (OFFICIAL[z]) return '<p class="sc-unk ok">🏛 这是<b>官方合约</b>（在官方网站公布的合约名单里）。</p>';
          if ((tp && (tp.n || tp.p > 0)) || tf) return tpBox(t, tp, tf); // 第三方程序 / 第三方合约：灰框，不用橙色（客户不用动手）
          if (KNOWN[z] || REG[z]) return "";
          return '<p class="sc-unk">❓ <b>未知合约</b>：这笔交易打交道的合约不是本站的，也不在官方合约名单里。不认识它的话请留意：别给未知合约授权，也别在它的页面上输入助记词。</p>';
        })() +
        (tt.length ? '<h3 class="lg-h3">🔁 这笔交易里币的流向</h3><div class="lg-flow">' + tt.map(function (x) {
          var tok = (x.token && x.token.address_hash || "").toLowerCase(), tld = tok === NAMES.ailgns ? "ailgns" : tok === NAMES.lgns ? "lgns" : "", id = x.total && x.total.token_id;
          var v = tld && id ? '<b data-nft="' + tld + ":" + id + '">🌐 域名</b>' : "<b>" + (id != null && (x.total || {}).value == null ? "1 张" : amt(x.total && x.total.value, x.total && x.total.decimals)) + " " + esc(fakeSym(x.token, x.token && x.token.symbol || "")) + (id != null && (x.total || {}).value == null ? "（#" + esc(String(id)) + "）" : "") + "</b>";
          var f =(x.from && x.from.hash || "").toLowerCase(), g = (x.to && x.to.hash || "").toLowerCase();
          var nm = function (z) { if (/^0x0+$/.test(z)) return "<b>🆕 新铸造</b>"; if (KNOWN[z]) return '<b class="sc-kn">' + KNOWN[z] + "</b>"; var g = tagged[z] ? "" : tpMark(z); if (g) tagged[z] = 1; return who0(z) + g; };
          return "<div>" + nm(f) + ' <span class="lg-arr">→</span> ' + nm(g) + "：" + v + "</div>";
        }).join("") + "</div>" : "") +
        /* 站长 2026-11-26：「转出地址最好显示域名名称，另外对方可以手动复制地址」→ 把这笔交易涉及的地址列出来：名字（有就显示）+ 完整地址 + 复制按钮 */
        (function () {
          var seen = {}, list = [];
          [a].concat(tt.map(function (x) { return (x.from && x.from.hash || "").toLowerCase(); }), tt.map(function (x) { return (x.to && x.to.hash || "").toLowerCase(); })).forEach(function (z) { if (/^0x[0-9a-f]{40}$/.test(z) && !/^0x0+$/.test(z) && !seen[z]) { seen[z] = 1; list.push(z); } });
          if (!list.length) return "";
          return '<h3 class="lg-h3">📋 相关地址</h3><div class="lg-addrs">' + list.map(function (z) {
            return '<div><span class="lg-an">' + (KNOWN[z] ? '<b class="sc-kn">' + KNOWN[z] + "</b>" : who0(z) + tpMark(z, 1)) + '</span>' + (!A.addrOK || A.addrOK(z) ? '<code>' + z + '</code><button type="button" class="ghost lg-cp" data-cp="' + z + '">复制</button>' : '<code data-noname="1">' + A.short(z) + '</code>') + '</div>'; // 🛡 防转错：别人的地址只给缩写、不给复制（addrguard.js）；缩写不再换成名字（上面一行已经写了名字）
          }).join("") + "</div>";
        })() + "</div>" +
        '<p class="muted lg-raw">交易编号 <span class="mono">' + h + '</span> · <a href="https://anubisscan.io/tx/' + h + '" target="_blank" rel="noopener">链上原始记录 ↗</a></p></section>' +
        '<p class="muted" style="text-align:center"><a id="sc-back-btm" href="' + esc(backHref) + '">← 回到 ' + (KNOWN[backAddr] || "这个钱包") + ' 的账本</a></p>';
      var bk = document.getElementById("sc-back");
      if (bk) {
        bk.setAttribute("data-back", backHref);
        bk.onclick = function () {
          var target = bk.getAttribute("data-back") || backHref;
          if (target && target !== location.hash) location.hash = target;
          else if (history.length > 1) history.back();
          else location.hash = "#/scan";
        };
      }
      fillNames(out);
      if (!failed(t)) try { ordDetail(h, t, tt, out, focus); } catch (e) { /* 挂单汇总出错不影响看交易 */ }
      if (failed(t)) whyFail(t).then(function (s) { var w = document.getElementById("sc-why"); if (w) w.innerHTML = "为什么：<b>" + esc(s) + "</b>"; out.querySelectorAll(".lg-why").forEach(function (e) { e.remove(); }); }); // 上面那句已经写了失败，原因放在「状态」那一格
      // 预言家奖池发出去的奖：中奖人领奖时把名字烧掉了，钱包里已经没有名字可显示 → 从发奖记录里按这笔交易找到他中奖用的名字，标在地址上
      if (a === PRIZE_POOL) fetch("/api/oracle").then(function (r) { return r.json(); }).then(function (j) {
        var p = ((j && j.pays) || []).filter(function (x) { return String(x.tx || "").toLowerCase() === String(h).toLowerCase(); })[0];
        if (!p || !p.name || !p.a) return;
        setTimeout(function () { // 等上面换名字的那一轮先跑完：钱包自己有名字的不动
          Array.prototype.forEach.call(out.querySelectorAll('.lg-who[data-a="' + String(p.a).toLowerCase() + '"]'), function (e) { if (/^0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}$/.test(e.textContent.trim())) { e.textContent = p.name + "（中奖用的名字）"; e.title = p.a; } });
        }, 900);
      }).catch(function () {});
    });
  }
  var PRIZE_POOL = "0xd69fd045e23c8a45c6b3f6b9a4ef66592d51dba4";
  // 点「复制」：把完整地址放进剪贴板；钱包浏览器不给用剪贴板时退回老办法，再不行就提示长按
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("[data-cp]"); if (!b) return;
    var text = b.getAttribute("data-cp"), old = b.textContent;
    if (A.addrCopyBlocked && A.addrCopyBlocked(text)) { A.addrGuardWarn(); return; } // 🛡 防转错：别人的单个地址不给复制（addrguard.js）
    var done = function () { b.textContent = "✅ 已复制"; setTimeout(function () { b.textContent = old; }, 1800); };
    var legacy = function () { try { var x = document.createElement("textarea"); x.value = text; x.setAttribute("readonly", ""); x.style.cssText = "position:fixed;left:-999px;top:0"; document.body.appendChild(x); x.select(); x.setSelectionRange(0, 999); var ok = document.execCommand("copy"); document.body.removeChild(x); if (ok) done(); else b.textContent = "请长按地址复制"; } catch (er) { b.textContent = "请长按地址复制"; } };
    try { navigator.clipboard.writeText(text).then(done, legacy); } catch (er) { legacy(); }
  });

  // 全站：页面上出现的短地址（0x1234…abcd），只要这个地址设了主名字，就换成域名显示
  var SKIP = { INPUT: 1, TEXTAREA: 1, SCRIPT: 1, STYLE: 1 }, SHORT_RE = /0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}/g, timer = 0, scanObs = null;
  function swapAll() {
    timer = 0;
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n, hits = [];
    while ((n = w.nextNode())) if (n.nodeValue.indexOf("…") >= 0 && /0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}/.test(n.nodeValue) && n.parentNode && !SKIP[n.parentNode.nodeName] && !(n.parentNode.closest && n.parentNode.closest("[data-noname]"))) hits.push(n); // data-noname：就要显示缩写（旁边已经写了名字或已渲染创世卡）
    hits.forEach(function (node) {
      (node.nodeValue.match(SHORT_RE) || []).forEach(function (s) {
        var full = A.shorts && A.shorts[s];
        if (!full) return;
        // 荣耀榜总榜前 50：名字前面加段位徽章（荣耀榜页面和顶部播报条里不加，避免重复）
        Promise.all([nameOf(full), A.rankReady || null]).then(function (x) {
          var isFlag = !!FLAG[String(full).toLowerCase()];
          var nm = isFlag ? FLAG_NAME : x[0], p = node.parentNode, nb = p && p.closest && p.closest("[data-nb]"), bg = !nb && A.rankBadge ? A.rankBadge(full) : "";
          if (!p || !p.isConnected || node.nodeValue.indexOf(s) < 0) return;
          if (!nm && (!bg || node.nodeValue.indexOf(bg + s) >= 0)) return;
          var gno = !isFlag && nm ? (nameGen(full) || nameGen(nm)) : 0;
          if (gno > 0 && p.nodeName !== "OPTION" && p.nodeName !== "TITLE") {
            var idx = node.nodeValue.indexOf(s);
            var before = node.nodeValue.slice(0, idx), after = node.nodeValue.slice(idx + s.length);
            var frag = document.createDocumentFragment();
            if (before) frag.appendChild(document.createTextNode(before));
            var tmp = document.createElement("span");
            tmp.innerHTML = nameHtml(full, nm, bg, gno);
            if (tmp.firstChild) frag.appendChild(tmp.firstChild);
            if (after) frag.appendChild(document.createTextNode(after));
            p.replaceChild(frag, node);
          } else {
            node.nodeValue = node.nodeValue.replace(s, bg + (nm || s));
          }
          if (p && !p.title) p.title = full + (gno ? " · 🌟 创世域名 #" + gno : "") + (bg ? " · " + A.rankTitle(full) : "");
          if (scanObs) scanObs.takeRecords();
        });
      });
    });
  }
  scanObs = new MutationObserver(function () { if (!timer) timer = setTimeout(swapAll, 300); });
  scanObs.observe(document.body, { childList: true, subtree: true, characterData: true });

  // 给 OTC 等页面用：地址先显示短地址，查到主名字后换成名字
  /* 站长 2026-11-17：做市钱包 0x06cc 全站统一显示成「🤖 官方做市机器人」（盘口、成交、账本都走这里）。
     名字站长 2026-11-17 最后定为「官方做市机器人」（先说「托底」，后改回）：这张买单量小、跟着 DEX 价走、会自动停机，不是保价。客服口径：有官方的买单在收，价格跟随 DEX，不承诺保价 */
  var BOT = "0x06cc2a46d7ad17496c2de9c61362808e06b44437";
  A.BOT = BOT; A.BOT_NAME = "🤖 官方做市机器人";
  A.nameTag = function (a) {
    if (String(a).toLowerCase() === BOT) return '<span class="bot-tag" data-cred="1" title="团队的做市机器人：买单价跟着官方 DEX 的实际到手价自动调整">' + A.BOT_NAME + "</span>";
    return '<span data-a="' + a + '">' + A.short(a) + "</span>";
  };
  A.fillNames = fillNames;
  // 🏅 信誉标志：按累计成交给挂单人加「信誉商家」等芯片（OTC 订单簿、账本头部用）。等级在 /api/cred 里定
  var CREDN = ["新客", "常客", "✔ 认证商家", "🥇 金牌商家", "💎 钻石商家", "👑 王牌商家", "🐋 镇店巨鲸"], credCache = {}, credAt = 0; // 等级定义同 lib/cred.js（2026-11-08 七级商家体系）
  A.credFill = function (root) {
    var els = Array.prototype.slice.call(root.querySelectorAll("[data-a]:not([data-cred])")), as = {};
    els.forEach(function (e) { var a = e.getAttribute("data-a").toLowerCase(); if (!KNOWN[a]) as[a] = 1; });
    var need = Object.keys(as).filter(function (a) { return !credCache[a] || Date.now() - credAt > 120000; });
    var p = need.length ? fetch("/api/cred?a=" + need.slice(0, 40).join(",")).then(function (r) { return r.json(); }).then(function (j) { Object.keys(j).forEach(function (a) { if (a.charAt(0) === "0") credCache[a] = j[a]; }); credAt = Date.now(); }).catch(function () {}) : Promise.resolve();
    p.then(function () {
      els.forEach(function (e) {
        var a = e.getAttribute("data-a").toLowerCase(), c = credCache[a]; e.setAttribute("data-cred", "1");
        if (!c || (c.lv < 1 && !c.king && !c.mm)) return;
        var last = e;
        // 站长 2026-11-10：一个名字只显示一个标志（留位置给域名），优先级：官方认证做市商 > 本周贡献王 > 商家等级
        if (c.mm) { var mc = document.createElement("i"); mc.className = "cred credmm"; mc.textContent = "👑 官方认证做市商"; mc.title = "👑 官方认证做市商：日均挂单 ≥ 1 万 DAI 的做市商或平台官方做市钱包，负责把盘口铺平，不拿返佣"; e.insertAdjacentElement("afterend", mc); last = mc; } /* 短标签「👑 做市商」，名字后面放得下（站长 2026-11-09 晚） */ // ✅ 官方做市商（站长 2026-11-09）；商家牌子照样往后挂
        if (c.mm) return;
        if (c.king) { var kc = document.createElement("i"); kc.className = "cred credking"; kc.textContent = "🏆 本周贡献王"; kc.title = "上周 OTC 手续费贡献前 3，标志挂 7 天"; last.insertAdjacentElement("afterend", kc); }
        if (c.king) return;
        if (c.lv >= 1) { var chip = document.createElement("i"); chip.className = "cred cred" + c.lv; chip.textContent = CREDN[c.lv]; chip.title = (c.wk ? "上周本站 OTC 成交 " + c.wk.vol.toLocaleString("en-US") + " DAI · " + c.wk.n + " 笔 · 排第 " + c.wk.r : "上周没成交") + " · 牌子按上周名次评，每周一轮换"; last.insertAdjacentElement("afterend", chip); last = chip; }
      });
    });
  };
  A.credOf = function (a) { return fetch("/api/cred?a=" + a).then(function (r) { return r.json(); }).then(function (j) { var c = j[String(a).toLowerCase()] || { vol: 0, n: 0, lv: 0, wk: null }; c.name = CREDN[c.lv]; c.players = j.players || 0; c.next = null; return c; }); };
  // 自己刚注册 / 设主名字 / 转让之后：忘掉记住的旧名字，下次显示重新读链
  A.nameForget = function (a) { a = String(a || "").toLowerCase(); delete nameCache[a]; delete genCache[a]; delete store[a]; try { localStorage.setItem(NMK, JSON.stringify(store)); } catch (e) {} };
  A.nameOf = nameOf; // 荣耀榜播报：没域名的大哥引导去注册
  A.nameGen = nameGen; // 同步查缓存的创世域名编号（0=非创世，1..10000=创世）
  A.nameHtml = nameHtml; // 统一渲染：创世域名→黑金黑卡土豪金，普通域名→蓝色
  A.pages.scan = page;
})();
