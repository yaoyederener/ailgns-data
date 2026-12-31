// .ailgns 域名：注册 xxx.ailgns、绑定地址、设主名字、查名字（合约 contracts/AilgnsNames.sol，按名字长度定价）
// 收费全部直接进回购分账合约；合约没部署前 NAMES 留空，页面只能看价格、不能注册（预览）
(function () {
  "use strict";

  var A = window.AIL, W = A.wallet;
  // 两个后缀各一个合约（同一份规则）；网址 #/names/xxx.lgns 打开 .lgns，默认 .ailgns
  var CONTRACTS = { ailgns: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", lgns: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3" }; // 第 3 版（中文价格、DAI/LGNS/AiLGNS 付款、最多 100 年），Anubis 区块 18161697 / 18161710
  var TLD = "ailgns", NAMES = CONTRACTS.ailgns;
  // 域名市场：.ailgns 新挂单走 V2（无管理员、买家 2% + 卖家 4% = 6%），与 V1 历史旧单（买家 3%）无缝共存；.lgns 维持 V1
  var START = { ailgns: 18161697, lgns: 18161710 }; // 合约部署区块，从这里开始读链上记录
  var GENESIS = 10000; // 前 1 万个付费注册的名字是「创世域名」，按链上注册顺序编号
 var T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  // 创世徽章：和会员勋章同一种做法（渐变圆章 + 虚线内圈 + 白色图案），站点紫色，中间一颗星
  // 💎 稀有度（站长 2026-11-08 定）：只看名字本身，人人都珍贵，没有「普通」档
  function rarity(l) {
    l = String(l || "").toLowerCase(); var c = Array.from(l), n = c.length, d = /^\d+$/.test(l), han = /^[一-鿿]+$/.test(l);
    var same = n > 1 && c.every(function (x) { return x === c[0]; }), pal = n >= 3 && c.slice().reverse().join("") === l, seq = false;
    if (d && n >= 3) { var up = true, dn = true; for (var i = 1; i < n; i++) { var k = +c[i] - +c[i - 1]; if (k !== 1) up = false; if (k !== -1) dn = false; } seq = up || dn; }
    if (n === 1) return [4, han ? "单个汉字，一字千金" : "只有 1 个字符，全站屈指可数"];
    if (d && same) return [4, n + " 位同号，独一无二"];
    if (n === 2) return [3, "只有 2 个字符，极为罕见"];
    if (d && /^(520|1314|5201314|168|1688|518|666|888|999|6868|8686|9898|8899|6688)$/.test(l)) return [3, "吉祥号，寓意满满"];
    if (d && n === 3) return [3, "3 位数字号，全站只有 1000 个"];
    if (d && seq) return [3, "顺子号，步步高升"];
    if (d && n === 4 && (/^(\d)\1(\d)\2$/.test(l) || /^(\d)(\d)\1\2$/.test(l) || pal)) return [3, "4 位对子 / 回文号，非常抢手"];
    if (d && n === 4) return [2, "4 位数字号，全站只有 1 万个"];
    if (d && /^[689]+$/.test(l)) return [2, "全是 6、8、9 吉利数字"];
    if (n === 3) return [2, "只有 3 个字符，短而好记"];
    if (han && n === 4) return [2, "四字好名，寓意吉祥"];
    if (d && pal) return [2, "回文号，正读反读都一样"];
    return [1, "独一无二，全网只此一个"];
  }
  var RAR = { 4: "🐉 传承一亿年", 3: "💎 绝世罕见", 2: "🌟 稀有", 1: "💠 珍藏" };
  function rarTag(l) { var r = rarity(l); return '<span class="nm-rar t' + r[0] + '"><b>' + RAR[r[0]] + "</b><small>" + r[1] + "</small></span>"; }
  A.rarity = rarity;
  // 普通域名的标志（站长 2026-11-21：「普通域名的 logo，设计一个，要写上普通域名，明显和创世域名有区别」）：
  // 创世 = 金色放光的大徽章；普通 = 灰白的素圆牌，上面直接写「普通 / 域名」，不发光、不带金色。字按语言换（标了 data-nolang，翻译脚本不碰）。
  // 只在「确实读到了创世编号表、这个名字不在表里」时才用；表没读到就还是显示 🌐，宁可不标也不能把创世错标成普通。
  function plainEmblem(s) {
    var L = window.AIL_LANG === "en" ? ["REGULAR", "NAME", 7.4, 9] : window.AIL_LANG === "ko" ? ["일반", "도메인", 13, 10] : window.AIL_LANG === "hi" ? ["साधारण", "डोमेन", 10.5, 10.5] : ["普通", "域名", 14, 14];
    var tx = function (y, t, z) { return '<text x="32" y="' + y + '" text-anchor="middle" font-size="' + z + '" font-weight="800" fill="#4b5563" font-family="system-ui,-apple-system,PingFang SC,sans-serif">' + t + "</text>"; };
    return '<svg class="pl-emb" data-nolang width="' + s + '" height="' + s + '" viewBox="0 0 64 64" aria-hidden="true">' +
      '<circle cx="32" cy="32" r="27" fill="#e9ecf1" stroke="#b7bfcb" stroke-width="1.6"/>' +
      '<circle cx="32" cy="32" r="22.2" fill="#f9fafb" stroke="#cdd3dc" stroke-width="1" stroke-dasharray="1.6 2.6"/>' +
      tx(30, L[0], L[2]) + tx(46, L[1], L[3]) + "</svg>";
  }
  var PLAIN_TAG = '<em class="nm-my-pl">普通域名</em>';
  function genEmblem(s) {
    var rays = "";
    for (var i = 0; i < 24; i++) { var a = i * 15, w = i % 2 ? 2.2 : 3.4, h = i % 2 ? 7 : 10; rays += '<rect x="' + (32 - w / 2) + '" y="1" width="' + w + '" height="' + h + '" rx="1" fill="url(#gnRay)" transform="rotate(' + a + ' 32 32)"/>'; }
    return '<svg class="gen-emb" width="' + s + '" height="' + s + '" viewBox="0 0 64 64" aria-hidden="true"><defs>' +
      '<linearGradient id="gnRay" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2b3"/><stop offset="1" stop-color="#e3a71c"/></linearGradient>' +
      '<linearGradient id="gnGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff5c2"/><stop offset=".35" stop-color="#f3c54a"/><stop offset=".6" stop-color="#c98a12"/><stop offset=".8" stop-color="#f7d564"/><stop offset="1" stop-color="#b8780a"/></linearGradient>' +
      '<radialGradient id="gnCore" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#9b4dff"/><stop offset=".55" stop-color="#5a1fd1"/><stop offset="1" stop-color="#2a0e6e"/></radialGradient>' +
      '<linearGradient id="gnStar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8d6"/><stop offset=".5" stop-color="#f5c93d"/><stop offset="1" stop-color="#d0920f"/></linearGradient>' +
      '<linearGradient id="gnGem" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#8ad7ff"/><stop offset="1" stop-color="#1e6fe8"/></linearGradient></defs>' +
      rays +
      '<circle cx="32" cy="32" r="24.5" fill="url(#gnGold)"/>' +
      '<circle cx="32" cy="32" r="21.2" fill="url(#gnCore)" stroke="#fff3c4" stroke-width="1.1"/>' +
      '<circle cx="32" cy="32" r="18.6" fill="none" stroke="#f7d564" stroke-opacity=".55" stroke-width=".9" stroke-dasharray="1.2 2.2"/>' +
      '<path d="M32 15l4.9 10.9 11.9 1.1-9 7.9 2.7 11.7L32 40.5l-10.5 6.1 2.7-11.7-9-7.9 11.9-1.1z" fill="url(#gnStar)" stroke="#7a4c00" stroke-width=".6" stroke-linejoin="round"/>' +
      '<path d="M32 15l4.9 10.9 11.9 1.1-9 7.9L32 30.5z" fill="#ffffff" opacity=".22"/>' +
      '<circle cx="32" cy="31.5" r="3.1" fill="url(#gnGem)" stroke="#7a4c00" stroke-width=".4"/>' +
      '<text x="32" y="52.5" text-anchor="middle" font-size="6.2" font-weight="900" letter-spacing="1.2" fill="#ffe08a" font-family="system-ui,sans-serif">GENESIS</text></svg>';
  }

 var T_REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a", T_FILL = "0xdef4cdb91e8c5e2777b0bf9645ce2c7e0b64a3b3fb94e37c6d78cde1043f80cb";
  var OTC_V1 = { ailgns: "0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e", lgns: "0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d" }; // V1：Anubis 区块 18161704 / 18161717（买家 3% / 卖家 0%）
  var OTC_V2 = { ailgns: "0x1d33577bcb069682968b080b235841daf58d7556" }; // V2：Anubis 区块 22942397（买家 2% + 卖家 4% = 6%，直达谷歌钱包）
  var OTC = { ailgns: OTC_V2.ailgns, lgns: OTC_V1.lgns }; // 新挂单默认合约（.ailgns 走 V2，.lgns 维持 V1）
  var OTC_ALL = { ailgns: [OTC_V2.ailgns, OTC_V1.ailgns], lgns: [OTC_V1.lgns] };
  var OTC_START = { "0x1d33577bcb069682968b080b235841daf58d7556": 22942397, "0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e": 18161704, "0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d": 18161717 };
  var V2_MIN_PRICE_WEI = 10n ** 15n, V2_FEE_TO = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
  var NAME_SWEEP_V1 = "0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e", NAME_SWEEP_V1_START = 21513929;
  var NAME_SWEEP = "0x3ec3bc5683e3a3092264f543c98184832e015501", NAME_SWEEP_START = 22942418; // 域名批量扫单路由 V2（2026-12-29 部署，支持 .ailgns V1/V2 与 .lgns 混合扫单）
  var NAME_SWEEP_ALL = [[NAME_SWEEP, NAME_SWEEP_START], [NAME_SWEEP_V1, NAME_SWEEP_V1_START]];
  var NAME_SWEEP_SET = { "0x3ec3bc5683e3a3092264f543c98184832e015501": 1, "0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e": 1 };
  function isV2Otc(addr) { return String(addr || "").toLowerCase() === OTC_V2.ailgns; }
  function isOtcAddr(tld, addr) { var a = String(addr || "").toLowerCase(), arr = OTC_ALL[tld] || []; return arr.indexOf(a) >= 0; }
  function buyerFeeBpsOf(addr) { return isV2Otc(addr) ? 200n : 300n; }
  function sellerFeeBpsOf(addr) { return isV2Otc(addr) ? 400n : 0n; }
  function buyerFeePctOf(addr) { return isV2Otc(addr) ? 2 : 3; }
  function buyerPayWei(priceWei, addr) { var w = BigInt(priceWei || 0n); return w + (w * buyerFeeBpsOf(addr)) / 10000n; }
  function sellerNetWei(priceWei, addr) { var w = BigInt(priceWei || 0n); return w - (w * sellerFeeBpsOf(addr)) / 10000n; }
  function parseDaiWei(p) {
    var m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(String(p || "").trim());
    if (!m) return 0n;
    return BigInt(m[1]) * 10n ** 18n + BigInt(((m[2] || "") + "000000").slice(0, 6)) * 10n ** 12n;
  }
  function fmtWei(w) {
    w = BigInt(w || 0n);
    var neg = w < 0n; if (neg) w = -w;
    var scaled = w / 10n ** 10n; // 8 位小数：精确表示任意 6 位标价乘以 2% / 3% / 4%，零舍入误差
    var i = scaled / 100000000n, f = (scaled % 100000000n).toString().padStart(8, "0").replace(/0+$/, "");
    return (neg ? "-" : "") + i.toString() + (f ? "." + f : "");
  }
  function orderKey(it) { return String((it && (it.O || it.o)) || OTC_V1[(it && it.t) || "ailgns"] || "").toLowerCase() + ":" + it.id; }
  var T_NAME_BOUGHT = "0xe289b66243dd752e329230e70faee25e16a1a962b79df1ab216a90ccb71f8c02", T_NAME_SWEPT = "0xb901bfe4a042d42aab40c3085f4e30dbfb3d9a62461a81065f97f26c41c0e39b";
  var SEL_NM_SWEEP = "0x25d20a62", MAX_UINT = (1n << 256n) - 1n;
  var DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var ZERO = "0x" + "0".repeat(40);
  var SEL = { available: "0xaeb8ce9b", register: "0xd868a84f", renew: "0x26e43e37", quote: "0x13b0be33", resolve: "0x461a4478", nameOf: "0xf5c57382", idOf: "0x5fd846f2", expires: "0xcb52c823", ownerOf: "0x6352211e", setPrimary: "0x38e74feb", setAddr: "0xeba36dbd", labelOf: "0x36bf1f0c", oList: "0xca690ea2", oBuy: "0xd6febde8", oCancel: "0x40e58ee5", oCount: "0x35daa731", oGet: "0x8f72fc77", getApproved: "0x081812fc", nftApprove: "0x095ea7b3", allowance: "0xdd62ed3e", approve: "0x095ea7b3" };

  // 和合约一致：a-z、0-9、-、常用汉字（4E00–9FFF），中文一个字算 1 个字符；英文最少 3 个，带汉字最少 2 个，最多 32 个
  function chars(s) { return Array.from(s).length; }
  function valid(s) { var n = chars(s); return /^[a-z0-9\u4e00-\u9fff-]+$/.test(s) && n >= (cn(s) ? 2 : 3) && n <= 32 && s[0] !== "-" && s[s.length - 1] !== "-"; }
  function cn(s) { return /[\u4e00-\u9fff]/.test(s); }
  // 带汉字：2 个字 50、3 个字及以上 5；英文：3 位 640、4 位 160、5 位及以上 5（DAI / 年）
  function yearPrice(s) { var n = chars(s); return cn(s) ? (n === 2 ? 50 : 5) : n === 3 ? 640 : n === 4 ? 160 : 5; }
  // 付款币种：AiLGNS 优先，再 DAI（合约按 DEX 实时价格换算）
  // 🚫 站长 2026-11-27「去掉 LGNS 付款，这玩意出错很多次了」：本站不再提供 LGNS 付款（合约本身仍收 LGNS，只是页面不给这个选项）。
  //   原因：LGNS 在 DEX 卖出要扣税（11-27 约 48%），合约写死改不了，只能先单独补一笔「卖出税差价」再注册，分 2 笔经常出错
  //   （第 1 笔付了、第 2 笔没点，钱卡在差价里，见工单 #518），客户还要多付近 1 倍。下面关于 LGNS 补差的代码留着：读老客户没用完的差价（topUpCredit）还要用。
  // LGNS：合约按 DEX 现价收，但 LGNS 在 DEX 卖出要扣税（动态，约 50%），平台收到的只值一部分。
  // 合约写死改不了，所以用 LGNS 付时先单独补一笔「卖出税差价」给分账合约（PAYEE），再注册：总共付 合约报价 ÷ (1 − 税率)
  var TOK = { AiLGNS: { a: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", d: 18 }, DAI: { a: DAI, d: 18 }, LGNS: { a: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", d: 9 } };
  var PAY = ["AiLGNS", "DAI"]; // 页面上能选的付款币种（TOK 里的 LGNS 只用来读余额、算老差价）
  var PAYEE = "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3"; // 域名合约的收款地址（回购分账合约）
  var taxP = null;
  function lgnsTax() { // 现在 LGNS 在 DEX 卖出扣多少（万分比）；测不到按 50%
    if (!taxP) taxP = fetch("/api/sell-tax").then(function (r) { return r.json(); }).then(function (j) { var t = j && j.lgns; return t > 0.03 && t < 0.9 ? t : 0.5; }, function () { return 0.5; })
      .then(function (t) { return BigInt(Math.round(t * 10000)); });
    return taxP;
  }
  // LGNS 提示里的「换成 DAI / AiLGNS 付」按钮：点了等于点上面的付款按钮
  function lgnsSwitch() { return ' <button type="button" class="nm-sw" data-sw="DAI">换成 DAI 付</button> <button type="button" class="nm-sw" data-sw="AiLGNS">换成 AiLGNS 付</button>'; }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".nm-sw"); if (!b) return;
    var p = document.querySelector('.nm-pay[data-for="nm-k"] button[data-k="' + b.getAttribute("data-sw") + '"]'); if (p) p.click();
  });
  var topUpAt = 0, topUpAmt = ""; // 刚补完差价：第 2 笔的大字提示里说「差价已补好」
  function topUp(q) { return lgnsTax().then(function (bp) { return q * bp / (10000n - bp); }); } // 合约收 q 个 LGNS 时要补的差价
  // 付款币种直接摊开三个按钮（下拉框客户以为只有 AiLGNS）；隐藏的 select 仍是数据来源，原有 onchange 照用
  function tokSel(id) {
    return '<select id="' + id + '" hidden>' + PAY.map(function (k) { return "<option>" + k + "</option>"; }).join("") + "</select>" +
      '<span class="nm-pay" data-for="' + id + '">' + PAY.map(function (k, i) { return '<button type="button" data-k="' + k + '"' + (i ? "" : ' class="on"') + ">" + k + "</button>"; }).join("") + "</span>";
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".nm-pay button"); if (!b) return;
    e.preventDefault();
    var g = b.parentNode, sel = document.getElementById(g.getAttribute("data-for")); if (!sel) return;
    g.querySelectorAll("button").forEach(function (x) { x.className = x === b ? "on" : ""; });
    sel.value = b.getAttribute("data-k"); sel.dispatchEvent(new Event("change"));
  });
  function fmt(x, d) { var v = Number(x) / Math.pow(10, d); return v >= 100 ? v.toFixed(2) : v >= 1 ? v.toFixed(4) : v.toPrecision(4); }
  function quote(dai, k, targetNames) { // dai 个 DAI 用 k 币要付多少（最小单位）
    var wei = BigInt(dai) * 10n ** 18n;
    if (k === "DAI") return Promise.resolve(wei);
    return W.rpcOn("anubis", "eth_call", [{ to: targetNames || NAMES, data: SEL.quote + u256(wei) + A.pad(TOK[k].a) }, "latest"]).then(function (r) { return BigInt(r); });
  }
  // 授权并返回付款参数：最多多付 2%，防止付款时币价小幅变动导致失败
  // 差价余额：这个地址转给分账合约的 LGNS 里，不在注册交易里的算「补差价」；每次用 LGNS 注册成功，按时间顺序用掉最早的一笔补差价。剩下没用掉的就是余额
  /* 读一段链上记录，读不到再试两次（2026-11-14：客户网络不好，补过的差价没认出来，再注册提示 LGNS 不够） */
  function logsTry(q, n) {
    return W.rpcOn("anubis", "eth_getLogs", [q]).then(function (r) { if (!r) throw new Error("空"); return r; }).catch(function (e) {
      if ((n || 0) >= 2) throw e;
      return new Promise(function (ok) { setTimeout(ok, 500); }).then(function () { return logsTry(q, (n || 0) + 1); });
    });
  }
  /* 这台手机上记一笔「补过差价、还没注册成」：链上记录实在读不到时拿它抵扣，注册成功就清掉 */
  function tuKey() { return "nm:tu:" + String(account || "").toLowerCase(); }
  function tuSave(v) { try { localStorage.setItem(tuKey(), String(v)); } catch (e) { /* 存不上不要紧，链上有记录 */ } }
  function tuClear() { try { localStorage.removeItem(tuKey()); } catch (e) { /* 同上 */ } }
  function tuLocal() { try { var v = localStorage.getItem(tuKey()); return v && /^\d+$/.test(v) ? BigInt(v) : 0n; } catch (e) { return 0n; } }
  function topUpCredit() {
    var L = TOK.LGNS.a, me = "0x" + A.pad(account), to = "0x" + A.pad(PAYEE), regs = {};
    Object.keys(CONTRACTS).forEach(function (t) { regs[CONTRACTS[t]] = 1; });
    return W.rpcOn("anubis", "eth_blockNumber", []).then(function (h) {
      var latest = parseInt(h, 16), ranges = [];
      for (var b = START.ailgns; b <= latest; b += 5000) ranges.push([b, Math.min(latest, b + 4999)]);
      return A.pool(ranges, 6, function (r) {
        return logsTry({ address: L, fromBlock: "0x" + r[0].toString(16), toBlock: "0x" + r[1].toString(16), topics: [T_XFER, me, to] });
      });
    }).then(function (chunks) {
      var xs = [].concat.apply([], chunks.map(function (c) { if (!c) throw new Error("读链上记录失败"); return c; }));
      return Promise.all(xs.map(function (l) {
        return W.rpcOn("anubis", "eth_getTransactionReceipt", [l.transactionHash]).then(function (rc) {
          var isReg = (rc.logs || []).some(function (y) { return y.topics[0] === T_REG && regs[String(y.address).toLowerCase()]; });
          return { b: parseInt(l.blockNumber, 16), i: parseInt(l.logIndex, 16), v: BigInt(l.data), reg: isReg };
        });
      }));
    }).then(function (ev) {
      // 按时间顺序记账：补差价 +；每次用 LGNS 注册，按现在的税率扣掉这次该补的差价；最低到 0（以前税率低时多扣的不倒找）
      ev.sort(function (x, y) { return x.b - y.b || x.i - y.i; });
      return lgnsTax().then(function (bp) {
        var c = 0n;
        ev.forEach(function (x) { if (!x.reg) c += x.v; else { c -= x.v * bp / (10000n - bp); if (c < 0n) c = 0n; } });
        return c;
      });
    }).then(function (c) {
      // 站长从自己钱包手动退过的 LGNS，从余额里扣掉，避免退了钱还能再抵扣
      if (c <= 0n) return c;
      var owners = Object.keys(A.hidden || {});
      return W.rpcOn("anubis", "eth_blockNumber", []).then(function (h) {
        var latest = parseInt(h, 16), jobs = [];
        owners.forEach(function (o) { for (var b = START.ailgns; b <= latest; b += 5000) jobs.push([o, b, Math.min(latest, b + 4999)]); });
        return A.pool(jobs, 6, function (j) {
          return logsTry({ address: L, fromBlock: "0x" + j[1].toString(16), toBlock: "0x" + j[2].toString(16), topics: [T_XFER, "0x" + A.pad(j[0]), me] });
        });
      }).then(function (chunks) {
        var back = 0n;
        chunks.forEach(function (x) { if (!x) throw new Error("读链上记录失败"); x.forEach(function (l) { back += BigInt(l.data); }); });
        return c > back ? c - back : 0n;
      });
    });
  }
  function prepay(dai, k, say, targetNames) {
    if (PAY.indexOf(k) < 0) return Promise.reject(new Error("LGNS 付款已经停用，请用 AiLGNS 或 DAI 付")); // 老页面没刷新还选着 LGNS 的：直接拦下
    var regAddr = targetNames || NAMES;
    var t = TOK[k], max, lgLeft = null, ks = PAY;
    // 站长 2026-11-12「点注册反应慢」：余额、授权额度和报价同时查（以前一个等一个，钱包要晚几秒才弹）
    var balP = Promise.all(ks.map(function (x) { return W.rpcOn("anubis", "eth_call", [{ to: TOK[x].a, data: "0x70a08231" + A.pad(account) }, "latest"]).then(BigInt, function () { return -1n; }); })
      .concat([W.rpcOn("anubis", "eth_getBalance", [account, "latest"]).then(BigInt, function () { return -1n; })]));
    var alwP = W.rpcOn("anubis", "eth_call", [{ to: t.a, data: SEL.allowance + A.pad(account) + A.pad(regAddr) }, "latest"]);
    alwP.catch(function () {});
    return quote(dai, k, regAddr).then(function (q) {
      // 先查余额：币不够时钱包的「确定」是灰的点不动，客户不知道为什么，这里先说清楚
      return balP.then(function (bal) {
        if (bal[ks.length] === 0n) throw new Error("你的钱包里没有 Anubis 链的 Gas 币，付不了手续费（钱包「确定」会点不动）。请先转一点 Gas 币进这个钱包再来");
        var mine = bal[ks.indexOf(k)];
        if (k !== "LGNS" && mine >= 0n && mine < q) {
          var have = ks.filter(function (x, i) { return x !== k && bal[i] > 0n; }).map(function (x) { return x + " " + fmt(bal[ks.indexOf(x)], TOK[x].d); });
          throw new Error(k + " 不够：要约 " + fmt(q, TOK[k].d) + " " + k + "，你的钱包只有 " + fmt(mine, TOK[k].d) + "（钱包「确定」会点不动）（活期 / 质押里的币不算，要先「赎回」取回钱包才能付）。" +
            (have.length ? "你钱包里有 " + have.join("、") + "，点上面「付款」换成它付就行" : "请先往钱包里转 AiLGNS 或 DAI"));
        }
        return q;
      });
    }).then(function (q) {
      if (k !== "LGNS") return q;
      // LGNS：先把卖出税差价转给收款的分账合约，再注册（先补后注册，注册没完成的差价联系客服退回）
      // 之前补过差价、但注册没完成的（比如钱包里点了取消），这次直接抵扣，不再重复收
      return Promise.all([topUp(q), topUpCredit().catch(function () { return 0n; })]).then(function (z) {
        var e = z[0], cr = z[1];
        if (cr > 0n) { say("✅ 你之前补过的 " + fmt(cr, 9) + " LGNS 差价还没用上，这次直接抵扣"); e = cr * 100n >= e * 90n ? 0n : e - cr; }
        return W.rpcOn("anubis", "eth_call", [{ to: t.a, data: "0x70a08231" + A.pad(account) }, "latest"]).then(function (b) {
          lgLeft = BigInt(b) - e; // 补完差价后钱包还剩多少 LGNS：付注册费的上限不能超过它
          if (BigInt(b) < q + e) throw new Error("LGNS 不够：一共要约 " + fmt(q + e, 9) + " LGNS（含 DEX 卖出税补差），你的钱包只有 " + fmt(BigInt(b), 9) + "（活期 / 质押里的币不算，要先「赎回」取回钱包才能付）");
          if (!e) { if (cr > 0n) { topUpAt = Date.now(); topUpAmt = fmt(cr, 9); } return; }
          return tx(t.a, "0xa9059cbb" + A.pad(PAYEE) + u256(e), say, "💸 第 1 笔：补 DEX 卖出税差价 " + fmt(e, 9) + " LGNS（LGNS 在 DEX 卖出要扣税，这部分补给平台；作为运营费用）。请在钱包确认").then(function () {
            topUpAt = Date.now(); topUpAmt = fmt(e, 9); tuSave(e);
            say("✅ 第 1 笔完成：差价 " + topUpAmt + " LGNS 已补好（网站记住了，不会重复扣）。马上弹第 2 笔付注册费，千万别关页面");
          });
        }).then(function () { return q; });
      });
    }).then(function (q) {
      max = k === "DAI" ? q : q * 102n / 100n;
      if (k === "LGNS" && lgLeft !== null && max > lgLeft) max = lgLeft; // 余额刚好够（比如要 112.8 有 113）：不再因为 2% 价格余量判成不够 // DAI 价格固定：扣多少授权多少；AiLGNS / LGNS 按 DEX 实时价，留 2% 防价格在确认期间变动（实际只扣当时价格）
      return alwP;
    }).then(function (a) {
      if (BigInt(a) >= max) return; // 额度还够：跳过授权，钱包只弹「注册」一次
      // 只授权这一次要付的金额（客户反馈多授权不放心）：扣多少，授权多少
      return tx(t.a, SEL.approve + A.pad(regAddr) + u256(max), say, "🔒 授权（不扣钱）：只授权这次要付的 " + fmt(max, t.d) + " " + k + (k === "DAI" ? "" : "（含 2% 价格波动余量，实际按付款时价格扣）") + "。请在钱包确认");
    }).then(function () { return A.pad(t.a) + u256(max); });
  }
  function u256(v) { return BigInt(v).toString(16).padStart(64, "0"); }
  function str(s) { // ABI 编码 string 的尾部：长度 + 内容补齐 32 字节
    var h = Array.prototype.map.call(new TextEncoder().encode(s), function (x) { return x.toString(16).padStart(2, "0"); }).join("");
    return u256(h.length / 2) + h.padEnd(Math.ceil(h.length / 64) * 64, "0");
  }
  function call(data) { return W.rpcOn("anubis", "eth_call", [{ to: NAMES, data: data }, "latest"]); }
  function word(r, i) { return r.slice(2 + i * 64, 66 + i * 64); }
  function addrOf(r) { return "0x" + word(r, 0).slice(24); }
  function decStr(r) {
    var off = parseInt(word(r, 0), 16) / 32, len = parseInt(word(r, off), 16), h = r.slice(2 + (off + 1) * 64, 2 + (off + 1) * 64 + len * 2);
    return new TextDecoder().decode(new Uint8Array((h.match(/../g) || []).map(function (x) { return parseInt(x, 16); })));
  }
  var infoCache = {};
  // 最近被抢注：默认只露 3 个，点「展开」才显示全部；卡片 15 秒重画一次，所以状态放外面
  var gcOpen = false;
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".gc-more"); if (!b) return;
    gcOpen = !gcOpen;
    b.parentNode.classList.toggle("open", gcOpen);
    b.textContent = gcOpen ? "收起 ▴" : "展开全部 " + b.parentNode.querySelectorAll(".nmx-rchip, span").length + " 个 ▾";
  });
  function info(label) { // 能否注册、指向谁、主人、到期时间（同一个名字 20 秒内不重复查链）
    var key = TLD + ":" + label, c = infoCache[key];
    if (c && Date.now() - c.t < 20000) return c.p;
    var p = info1(label);
    infoCache[key] = { t: Date.now(), p: p };
    p.catch(function () { delete infoCache[key]; });
    return p;
  }
  // 「能不能注册」这一问：主节点 0.7 秒没回，就同时问备用节点，谁先回用谁（节点偶尔卡几秒，客户以为网站坏了）
  function hedged(data) {
    return new Promise(function (ok, no) {
      var done = 0, fails = 0, total = 1, tm;
      function fin(v) { if (!done) { done = 1; clearTimeout(tm); ok(v); } }
      function bad(e) { if (++fails >= total && !done) { done = 1; clearTimeout(tm); no(e); } }
      tm = setTimeout(function () { total++; A.rpc("eth_call", [{ to: NAMES, data: data }, "latest"], 1).then(fin, bad); }, 700);
      call(data).then(fin, bad);
    });
  }
  function info1(label) {
    var s = "0000000000000000000000000000000000000000000000000000000000000020" + str(label);
    // 站长 2026-11-12「查询很慢」：三个读链同时发，但「能不能注册」一回来就出结果，不等另外两个
    var aP = hedged(SEL.available + s), rP = hedged(SEL.resolve + s), iP = hedged(SEL.idOf + s);
    rP.catch(function () {}); iP.catch(function () {});
    return aP.then(function (a) {
      if (BigInt("0x" + word(a, 0)) === 1n) return { free: true, addr: ZERO, id: null, exp: 0, owner: null }; // 能注册：不用再查指向、主人、到期，直接出结果
      return Promise.all([rP, iP]).then(function (r) {
        var id = word(r[1], 0);
        return Promise.all([hedged(SEL.expires + id), hedged(SEL.ownerOf + id).catch(function () { return null; })]).then(function (x) {
          return { free: false, addr: addrOf(r[0]), id: id, exp: Number(BigInt("0x" + word(x[0], 0))), owner: x[1] ? addrOf(x[1]) : null };
        });
      });
    });
  }
  function date(t) { var d = new Date(t * 1000); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  // 连钱包 → 切到 Anubis → 发交易 → 等确认
  var eth, account;
  try { A.wallets.onAccounts(function (a) { var x = a && a[0] ? String(a[0]).toLowerCase() : null; if (x === (account || null)) return; account = x; eth = null; }); } catch (e) { /* 老版本钱包模块没有这个入口 */ } // 钱包里换了账户：这里跟着换，下次发交易重新连；页面由 wallets.js 重画
  // 现在停在哪一栏、最近一次画这页时的网址：同一个网址原地重画（换了账户、刚打开时新数据晚到、批量注册完）要留在客户那一栏，以前一重画就被踢回「注册」
  var tabNow = { tab: "reg", view: "list" }, lastHash = "";
  var autoAsked = false, onGot = null; // 这次打开网页有没有主动请过钱包连接；客户同意时页面可能已经重画过，交给最新的那一页去接
  // 现在连着的地址以 wallets.js 记的为准：☰ 菜单里连上的、在钱包里换了账户的都认。换了钱包（电脑上多个插件）连接也跟着换，下次发交易重新连
  function nowAcct() {
    var wa = A.wallets && A.wallets.account && A.wallets.account();
    if (wa && String(wa).toLowerCase() !== account) { account = String(wa).toLowerCase(); if (eth && A.wallets.current && A.wallets.current() !== eth) eth = null; }
    return account;
  }
  function connect() {
    return A.wallets.choose().then(function (p) { eth = p; return A.wallets.ask(eth, { method: "eth_requestAccounts" }); })
      .then(function (a) { account = String(a[0]).toLowerCase(); return W.switchTo(eth, "anubis"); }).then(function () { return account; });
  }
  function tx(to, data, say, msg) {
    // 页面打开时只是静默认出了钱包地址，真要发交易时再正式连接钱包、切到 Anubis
    return (eth ? Promise.resolve() : connect()).then(function () {
      say(msg);
      return W.rpcOn("anubis", "eth_call", [{ from: account, to: to, data: data }, "latest"]).catch(function (e) {
        var em = (e && e.message) || "";
        if (/TOO_FEW_FILLED/.test(em)) { var gone = new Error("stale"); gone.bsStale = true; throw gone; }
        if (/allowance|0xfb8f41b2/i.test(em)) throw new Error("授权额度不够：请在钱包授权弹窗里直接点确定，不要改小授权额度");
        throw new Error(/PAY_FAILED|DAI_CALL_FAILED|transfer|0xe450d38c/i.test(em) ? "DAI 不够（还要一点 DAI 付 Gas）" : "交易会失败：" + (em || "请检查名字和余额"));
      })
      .then(function () { bigTip(msg); return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: account, to: to, data: data }] }); });
    })
      .then(function (h) { bigTip(""); say("已提交，等待链上确认…"); return W.waitOn("anubis", h).then(function () { if (A.nameForget) A.nameForget(account); return h; }); }, function (e) { bigTip(""); throw e; });
  }
  // 🛡️ 域名挂卖首次授权醒目安全说明卡（提前化解钱包黄色「未知 NFT 合集 / 全部转移权限」提醒，告知客户官方合约完全安全）
  function mktSafeCard(tld) {
    var t = tld === "lgns" ? "lgns" : "ailgns";
    var O = OTC[t] || OTC.ailgns;
    var shortO = O.slice(0, 6) + "…" + O.slice(-4);
    return '<div class="nm-safe-box" role="note">' +
      '<div class="nm-safe-hd"><span class="nm-safe-badge">🛡️ 官方合约安全提示</span><b>首次挂单看到钱包「黄色提醒」请放心点确认</b></div>' +
      '<p class="nm-safe-lead">首次挂卖时，钱包顶部会弹出黄色提示「<b>允许 ' + shortO + ' 转移你所有未知 NFT 合集？</b>」——这是 Anubis 链钱包对域名 NFT 的标准提醒，<b>完全安全</b>：</p>' +
      '<ul class="nm-safe-list">' +
        '<li><b>官方无管理员托管合约</b>：授权地址 <a class="mono" href="#/scan/' + O + '">' + shortO + '</a> 是本站开源、无管理员、不可升级的 <code>.' + t + '</code> 域名市场合约（点击可进账本核验）；</li>' +
        '<li><b>只托管你挂卖的那枚，绝不动其它资产</b>：因为新链钱包未收录合集名才显示「未知」，合约<b>只会转移你主动点发布挂单的那枚域名</b>，绝不会动未挂卖域名，也碰不到钱包里的 DAI / AiLGNS / LGNS；</li>' +
        '<li><b>不扣款 · 只需授权 1 次 · 随时可撤</b>：授权本身不收费（仅约 0.001 DAI Gas），以后再挂无需重复授权，成交前可随时免费撤单，授权也可去 <a href="#/scan">🔑 授权检查</a> 一键撤销。</li>' +
      '</ul>' +
    '</div>';
  }
  // 大字提示层：钱包弹出前先告诉老人家「点绿色确定」，点一下就关
  function bigTip(msg) {
    var el = document.getElementById("nm-big");
    if (!msg) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement("div"); el.id = "nm-big"; el.onclick = function () { el.remove(); }; document.body.appendChild(el); }
    // 每一步说清楚「扣不扣钱」：客户以为确认几次就付了几次钱
    if (Date.now() - tipAt > 180000) { tipN = 0; tipTotal = 0; } // 别的操作（挂单、设主名字）重新从第 1 次数
    tipAt = Date.now(); tipN++;
    var t = String(msg), kind = /消费上限/.test(t)
      ? '<b class="nm-warn">⚠️ 钱包里如果有「消费上限 / 金额」数字，千万不要改！</b><br>那是名字的编号，不是价格，直接点确定'
      : /域名市场首次授权|批量销毁合约|批量转移合约/.test(t)
        ? '<div class="nm-big-safe"><b>🛡️ 看到钱包黄色「允许转移所有未知 NFT 合集」提醒请放心！</b><span>这是本站官方无管理员合约的标准授权，<b>完全安全、不扣钱</b>，仅操作你主动选中的域名，绝不动其它域名和资金，只需确认这一次。</span></div>'
      : /首次授权/.test(t)
        ? '这一步是<b class="nm-free">首次授权，不扣钱</b>，只需一次，以后每次扫单只要确认 1 次'
      : /授权/.test(t)
        ? '这一步是<b class="nm-free">授权，不扣钱</b>，只是允许合约收这一次的款'
      : /一笔买下/.test(t)
        ? '这一步是<b>一键扫单付款</b>，一次买下全部选中域名，已被买走的自动跳过不扣钱'
      : /补 DEX/.test(t)
        ? "这一步是补 LGNS 卖出税差价（只有用 LGNS 付才有）"
      : /转赠/.test(t)
        ? '这一步是<b class="nm-free">转赠，不扣钱</b>，只花一点 Gas；名字马上到对方钱包'
      : /^签名$/.test(t)
        ? '这一步只是<b class="nm-free">签名，不扣钱、不花 Gas</b>，证明是你本人出价'
      : /注册|续费/.test(t)
        ? (Date.now() - topUpAt < 600000 ? '✅ 第 1 笔差价 ' + topUpAmt + ' LGNS 已补好（<b>不会重复扣</b>）<br>这是<b>第 2 笔：真正付注册费</b>，付完名字就到手，千万别取消' : '这一步才是<b>真正付款</b>，付完名字就到手')
      : "";
    el.innerHTML = '<div class="nm-big-in"><div class="nm-big-ico">👛</div><b>钱包马上弹出来</b><p>请点钱包<b>最下面绿色的「确定」</b></p>' +
      '<p class="nm-big-step">第 <b>' + tipN + "</b> 次确认" + (tipTotal ? "（最多 " + tipTotal + " 次）" : "") + "</p>" + (kind ? '<div class="nm-big-kind">' + kind + "</div>" : "") + '<small>' + String(msg).replace(/^🔒\s*/, "").replace(/[<>]/g, "") + "</small><em>（看不到钱包？点这里关掉提示）</em></div>";
  }
  var tipN = 0, tipTotal = 0, tipAt = 0;
  // 名字授权给市场：有的钱包把它当成「代币授权」，显示可改的「消费上限」，客户把价格填进去，名字编号就被改掉、链上拒绝
  function nftOk(C, O, id, say) {
    function on(d) { return W.rpcOn("anubis", "eth_call", [{ to: C, data: d }, "latest"]); }
    // 改成「一次授权全部名字」（setApprovalForAll）：钱包里没有可改的数字，以后再挂别的名字也不用再授权
    var all = function () { return on("0xe985e9c5" + A.pad(account) + A.pad(O)).then(function (r) { return BigInt(r) === 1n; }); };
    var shortO = O.slice(0, 6) + "…" + O.slice(-4);
    return Promise.all([on(SEL.getApproved + id), all()]).then(function (g) {
      if (addrOf(g[0]) === O || g[1]) return;
      return tx(C, "0xa22cb465" + A.pad(O) + u256(1), say, "🔒 第 1 步：域名市场首次授权（官方合约 " + shortO + "，不扣钱，只需一次）。钱包弹出黄色「未知 NFT 合集」属正常安全提示，放心点确认").catch(function (e) {
        if (/reject|denied|cancel|取消|拒绝签名|User/i.test((e && e.message) || "")) throw new Error("您取消了首次授权。提示：钱包里的黄色「未知 NFT 合集」提醒对应本站官方市场合约 " + shortO + "，完全安全、只托管您挂卖的域名且不扣款，放心点确认即可继续挂单。");
        throw new Error("授权没成功，请重新点「发布挂单」，钱包里直接点确定。");
      }).then(function () {
        return all().then(function (ok) { if (!ok) throw new Error("授权没生效，请重新点「发布挂单」，钱包里直接点确定。"); });
      });
    });
  } // 大字提示里的「第几次确认 / 最多几次」
  // 📦 批量注册（names-batch.js）要用的内部函数
  function regData(label, years, k, to) { var t = TOK[k]; return SEL.register + u256(0xa0) + A.pad(to) + u256(years) + A.pad(t.a) + u256(BigInt(yearPrice(label) * years) * 10n ** 18n) + str(label); }
  // 钱包支持「一次确认发一串」（EIP-5792 wallet_sendCalls）就用它：返回 true；不支持返回 false
  function sendCalls(calls, say) {
    if (!eth || !eth.request) return Promise.resolve(false);
    var chainId = "0x" + (6714).toString(16);
    return eth.request({ method: "wallet_getCapabilities", params: [account] }).then(function (cap) {
      var c = cap && (cap[chainId] || cap["6714"] || cap[6714]); /* 钱包「能不能一次确认发多笔」：新写法是 atomic: { status: "supported" | "ready" | "unsupported" }。以前只看有没有 atomic 这一项，写着 unsupported 的也当成支持，钱包就报「不支持原子操作」（2026-11-15 一键做市客户截图） */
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
          var n = 0, fail = function (msg) { var err = new Error(msg); err.batchSubmitted = true; err.batchId = bid; return no(err); };
          (function poll() {
            try {
              Promise.resolve(eth.request({ method: "wallet_getCallsStatus", params: [bid] })).then(function (st) {
                var s = st && (st.status || st.state);
                if (s === 200 || s === "CONFIRMED" || s === "success") return ok(st || true);
                if (s >= 400 || s === "FAILED" || s === "failure") return fail("打包交易失败");
                if (++n > 120) return fail("等待超时");
                setTimeout(poll, 2000);
              }, function (e) {
                return fail(String((e && e.message) || e || "打包状态查询异常"));
              });
            } catch (e) {
              return fail(String((e && e.message) || e || "打包状态查询异常"));
            }
          })();
        });
      });
    }, function () { return false; });
  }
  A.nm = { yearPrice: yearPrice, valid: valid, connect: connect, prepay: prepay, register: register, regData: regData, sendCalls: sendCalls, srcDaily: function () { return SRC_DAILY; }, setDaily: function (v) { SRC_DAILY = !!v; }, account: function () { return account; }, NAMES: function () { return NAMES; }, AILGNS_NFT: CONTRACTS.ailgns,
    CONTRACTS: CONTRACTS, OTC: OTC, OTC_ALL: OTC_ALL, SEL: SEL, str: str, word: word, addrOf: addrOf, decStr: decStr,
    tx: tx, DAI: DAI, owned: ownedList, ownedAll: ownedListAll, u256: u256, // 销毁页（genesis.js）与批量转移（names-transfer.js）共用
    primaryOf: function (addr) { return call2(CONTRACTS.ailgns, SEL.nameOf + A.pad(addr)).then(function (r) { try { return decStr(r); } catch (e) { return ""; } }, function () { return ""; }); },
    primaryOfStrict: function (addr) { return primaryOfStrictFor("ailgns", addr); },
    primaryOfStrictFor: primaryOfStrictFor,
    idOf: function (label) { return call(SEL.idOf + u256(0x20) + str(label)).then(function (r) { return word(r, 0); }); }, // 大奖一键注册并销毁：名字 → tokenId（64 位 hex）
    idOfFor: function (tld, label) {
      var C = CONTRACTS[tld] || CONTRACTS.ailgns;
      return call2(C, SEL.idOf + u256(0x20) + str(label)).then(function (r) { return word(r, 0); });
    },
    resolveName: function (tld, label) {
      var C = CONTRACTS[tld] || CONTRACTS.ailgns;
      return call2(C, SEL.resolve + u256(0x20) + str(label)).then(addrOf);
    },
    allowance: function (token, spender) { return call2(token, SEL.allowance + A.pad(account) + A.pad(spender)).then(BigInt); },
    balance: function (token) { return call2(token, "0x70a08231" + A.pad(account)).then(BigInt); },
    sign: function (text) { return connect().then(function () { bigTip("签名"); return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(text), account] }); }).then(function (r) { bigTip(""); return r; }, function (e) { bigTip(""); throw e; }); } };
  function primaryOfStrictFor(tld, addr) {
    var C = CONTRACTS[tld] || CONTRACTS.ailgns;
    if (!/^0x[0-9a-f]{40}$/i.test(String(addr || ""))) return Promise.reject(new Error("地址格式无效"));
    return call2(C, SEL.nameOf + A.pad(addr)).then(function (r) {
      if (typeof r !== "string" || !/^0x[0-9a-f]{128,}$/i.test(r)) throw new Error("主名字链上返回格式异常");
      var off = parseInt(r.slice(2, 66), 16), byteLen = parseInt(r.slice(66, 130), 16);
      if (off !== 32 || !isFinite(byteLen) || byteLen < 0 || byteLen > 256 || r.length < 130 + byteLen * 2) {
        throw new Error("主名字 ABI 载荷异常");
      }
      return String(decStr(r) || "").trim().toLowerCase().replace(/\.(ailgns|lgns)$/, "");
    });
  }
  // 注册进度条：按提示文字往前走，只进不退；等链上确认时慢慢爬
  function progSay(st) {
    var bar = document.createElement("div"), p = 0, tm; bar.className = "nm-prog"; bar.innerHTML = "<i></i>"; st.before(bar);
    function to(x) { p = Math.max(p, x); bar.firstChild.style.width = p + "%"; }
    var say = function (t) {
      st.textContent = t; clearInterval(tm);
      if (/连接钱包/.test(t)) to(10);
      else if (/查余额/.test(t)) to(28);
      else if (/请在钱包确认/.test(t)) to(Math.max(45, Math.min(p + 10, 82)));
      else if (/已提交/.test(t)) { var cap = Math.min(p + 18, 97); to(p + 4); tm = setInterval(function () { to(p + (cap - p) * 0.15); }, 600); }
    };
    say.done = function () { clearInterval(tm); if (bar.parentNode) bar.parentNode.removeChild(bar); };
    return say;
  }
  function call2(to, data) { return W.rpcOn("anubis", "eth_call", [{ to: to, data: data }, "latest"]); }
  /* 🏷 注册入口标记（站长 2026-11-25：「想玩每日预测就从每日预言家的界面注册，奖金分别进不同的奖池」）。
     链上本来分不出客户是从哪个页面注册的。办法：从每日预言家页进来注册时，在注册交易的数据最后多带 8 个字节的记号（AILDAILY）。
     合约不看多出来的这几个字节（2026-11-25 在链上模拟过，带不带结果一样），注册照常；转钱的机器人和极速预言家的记票程序认这个记号：
     带记号的注册费 95% 进每日预言家奖池，并且不算极速预言家的票。记号和生效区块在 lib/fast.js（DAILY_TAG / DAILY_TAG_GATE）和 monita/fast_oracle.py 里，三处要一致。
     用 LGNS 付的不带记号（LGNS 付的域名费本来就不进每日奖池）。只对 .ailgns 有效。 */
  var DAILY_TAG = "41494c4441494c59", SRC_DAILY = false;
  function register(label, years, k, say, to) { // to：帮别人注册时填对方地址，名字直接归对方
    var regAddr = NAMES, regTld = TLD, isDaily = SRC_DAILY;
    tipN = 0; tipAt = Date.now(); tipTotal = k === "LGNS" ? 3 : 2;
    say("⏳ 正在连接钱包…");
    return connect().then(function () { say("⏳ 正在查余额和价格，马上弹出钱包…"); return prepay(yearPrice(label) * years, k, say, regAddr); }).then(function (p) {
      var who = to || account, data = SEL.register + u256(0xa0) + A.pad(who) + u256(years) + p + str(label) + (isDaily && k !== "LGNS" && regTld === "ailgns" ? DAILY_TAG : "");
      return tx(regAddr, data, say, "💰 付注册费：注册 " + label + "." + regTld + (to ? " 给 " + to.slice(0, 6) + "…" + to.slice(-4) : " 给你自己的地址") + "。请在钱包确认").then(function (h) { if (k === "LGNS") tuClear(); return h; });
    });
  }

  var activeRid = 0;
  function page(rid, arg) {
    var back = rid === activeRid + 1 && location.hash === lastHash ? tabNow : null; tabNow = { tab: "reg", view: "list" }; // 中间没去过别的页、网址也没变 = 原地重画
    activeRid = rid;
    function alive() { return rid === activeRid && (!A.isCurrent || A.isCurrent(rid)); }
    // 路由只保留 0x 地址参数，名字自己从网址里取
    var wantBatch = /^#\/names\/batch$/.test(location.hash); /* ailgns.dev/#/names/batch = 直接打开批量注册（极速预言家「去买票」、客服给客户的网址都用它；不靠浏览器记标记，新标签页打开也行） */
    var q = wantBatch ? "" : decodeURIComponent((location.hash.split("/")[2] || "").split("?")[0]).toLowerCase(), m = q.match(/\.(ailgns|lgns)$/); // ?pri=1 是预言家页跳过来设主名字的标记
    if (q === "otc" || q === "want" || q === "mine" || q === "burn" || q === "transfer") q = ""; // #/names/otc、#/names/want、#/names/mine、#/names/burn、#/names/transfer 是子栏目，不是搜索域名
    // 每日预言家入口：#/names/~daily 进来 → 记住「这次是从每日预言家来注册的」，之后在域名页里搜名字、付款都带记号；回到光秃秃的 #/names（点顶部「域名」）就退出
    try {
      if (wantBatch) sessionStorage.removeItem("nm:src"); // 批量注册是极速预言家通道：不带每日预言家的记号
      if (q === "~daily") { sessionStorage.setItem("nm:src", "daily"); sessionStorage.setItem("nm:one", "1"); q = ""; }
      else if (/^#\/names\/?$/.test(location.hash)) sessionStorage.removeItem("nm:src");
      SRC_DAILY = sessionStorage.getItem("nm:src") === "daily";
    } catch (e0) { SRC_DAILY = q === "~daily"; if (q === "~daily") q = ""; }
    TLD = m ? m[1] : "ailgns";
    NAMES = CONTRACTS[TLD]; window.__nmTLD = TLD;
    q = q.replace(/\.(ailgns|lgns)$/, "");
    if (TLD !== "ailgns") SRC_DAILY = false;
    A.app.innerHTML =
      '<div class="nmx-shell">' +
      '<nav class="nmx-tabs" id="nmx-tabs" role="tablist" aria-label="域名分区">' +
        '<button type="button" role="tab" aria-selected="true" data-tab="reg" class="on">注册</button>' +
        '<button type="button" role="tab" aria-selected="false" data-tab="market">市场<em class="nmx-cnt" id="nmx-mk-cnt" hidden></em></button>' +
        '<button type="button" role="tab" aria-selected="false" data-tab="rank">排行榜</button>' +
        '<button type="button" role="tab" aria-selected="false" data-tab="mine">我的域名</button>' +
        '<button type="button" role="tab" aria-selected="false" data-tab="burn">销毁</button>' +
      '</nav>' +
      '<div class="nmx-pane" id="nmx-p-reg">' +
        (SRC_DAILY ? '<section class="card nm-src nmx-src"><b>🔮 你是从「每日预言家」进来注册的</b><p>每注册 1 个给 <b>5 次每日预言家预测</b>，注册费的 <b>95% 进每日预言家奖池</b>。要用 <b>DAI 或 AiLGNS</b> 付才算。</p><p class="muted">这样注册的域名不算极速预言家的票。</p><button type="button" class="nm-one" id="nm-one"><b>🎲 帮我挑名字</b><span>随机 / 自己填 / AI 起名 · 5 DAI 一个</span></button><a href="#/names" class="nm-src-x">只想买名字、不参加预测 → 改为普通注册</a></section>' : "") +
        '<section class="card nm-hero nmx-hero">' +
          '<div class="nmx-eyebrow"><img class="nmx-chain-ic" src="icons/tokens/chain-anubis.png" alt="Anubis Chain" width="18" height="18">Anubis Chain · 链上 NFT 域名系统</div>' +
          '<h1 class="nmx-h1">注册你的 <span class="nmx-grad">.' + esc(TLD) + '</span></h1>' +
          '<p class="nmx-sub">你的 Web3 链上身份 NFT，存放在钱包里，<span class="nmx-nw">可转让、可买卖</span>；<span class="nmx-nw">设为主名字解锁全站生态权益。</span></p>' +
          '<form class="nm-search nmx-search" id="nm-f">' +
            '<span class="nmx-sico" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7.5"/><path d="M20 20l-3.8-3.8"/></svg></span>' +
            '<input id="nm-q" placeholder="输入中文或英文名" autocomplete="off" autocapitalize="none" spellcheck="false" value="' + esc(q) + '">' +
            '<select id="nm-t" hidden><option value="ailgns">.ailgns</option><option value="lgns">.lgns</option></select>' +
            '<span class="nm-tld nmx-tld">.' + esc(TLD) + '</span>' +
            '<button type="submit" class="nmx-sbtn">搜索</button>' +
          '</form>' +
          '<p class="nm-hint nmx-hint" id="nm-hint">例如 发财 / satoshi，输入后立即显示能否注册</p>' +
          '<ol class="nm-steps nmx-steps" id="nm-steps"><li data-s="1"><b>1</b>注册名字</li><li data-s="2"><b>2</b>设为主名字</li><li data-s="3"><b>3</b>OTC 出售</li></ol>' +
          '<div id="nm-r" class="nmx-res"></div>' +
        '</section>' +
        '<section class="nmx-kpis" id="nmx-kpis" aria-label="链上核心实时数据">' +
          '<button type="button" class="nmx-kpi nmx-kpi-gen nmx-kpi-btn" id="nmx-kpi-gencard">' +
            '<div class="nmx-kpi-h"><span>创世剩余 / 已销毁</span><i class="nmx-live">去销毁 ›</i></div>' +
            '<div class="nmx-kpi-v" id="nmx-kpi-gen"><span class="nmx-mono">—</span></div>' +
            '<div class="nmx-kpi-bar" id="nmx-kpi-bar" hidden><i></i></div>' +
            '<small class="nmx-ksub" id="nmx-kpi-gsub">限量 10,000 枚创世永久编号</small>' +
          '</button>' +
          '<a class="nmx-kpi nmx-kpi-pool" href="#/lucky">' +
            '<div class="nmx-kpi-h"><span>🎲 幸运随机空投</span><em>创世享 ×3 签 ›</em></div>' +
            '<div class="nmx-kpi-v nmx-gold" id="nmx-kpi-pool"><span class="nmx-mono">—</span></div>' +
            '<small class="nmx-ksub"><span>统一空投奖池实时余额</span><i class="nmx-kdot"> · </i><span>抽锦鲤发 AiLGNS</span></small>' +
          '</a>' +
          '<div class="nmx-kpi nmx-kpi-px">' +
            '<div class="nmx-kpi-h"><span>支持双币支付</span><i>0 滑点</i></div>' +
            '<div class="nmx-kpi-v" id="nmx-kpi-px"><span class="nmx-mono">AiLGNS / DAI</span></div>' +
            '<small id="nmx-kpi-psub">AiLGNS 按 DEX 实时价自动换算</small>' +
          '</div>' +
        '</section>' +
        '<section class="card nmx-pcard" id="nmx-price-card">' +
          '<div class="nmx-ch"><h2>注册价格</h2><span class="muted">按年 · 按名字长度 · 支持 AiLGNS / DAI 付款</span></div>' +
          '<div class="nm-pbox nmx-pbox"><div class="nm-price nm-pc nmx-price">' +
            '<div class="nmx-ptier nmx-ptier-top"><b>英文 3 位</b><span>640 DAI</span><small class="nm-q nmx-mono" data-dai="640"></small></div>' +
            '<div class="nmx-ptier nmx-ptier-hi"><b>英文 4 位</b><span>160 DAI</span><small class="nm-q nmx-mono" data-dai="160"></small></div>' +
            '<div class="nmx-ptier"><b>英文 5 位+</b><span>5 DAI</span><small class="nm-q nmx-mono" data-dai="5"></small></div>' +
            '<div class="nmx-ptier nmx-ptier-cn"><b>中文 2 字</b><span>50 DAI</span><small class="nm-q nmx-mono" data-dai="50"></small></div>' +
            '<div class="nmx-ptier"><b>中文 3 字+</b><span>5 DAI</span><small class="nm-q nmx-mono" data-dai="5"></small></div>' +
          '</div>' +
          '<details class="nm-pdet nmx-pdet"><summary>用什么付、注册规则</summary><p class="muted">可以用 <b>AiLGNS、DAI</b> 付。AiLGNS 按 DEX 实时价格换算，<b>没有滑点</b>。<span id="nm-px"></span></p><ul class="nm-rules"><li>可以用<b>中文</b>、小写字母、数字、连字符 -；英文最少 3 位，中文最少 2 个字</li><li>一次买 1–100 年（买 100 年相当于永久）；到期后有 <b>90 天宽限期</b>，只有原主人能续费</li><li>🌟 前 1 万个注册的名字是<b>创世域名</b>（已全部注册完毕，现需从市场购买），按链上注册顺序永久编号</li><li>每个名字是一个 NFT，可以转让、买卖；转让后自动指向新主人</li><li>🔒 合约开源、无管理员、不能升级，平台也收不走你的名字</li></ul></details></div>' +
        '</section>' +
        '<div id="nm-genc"></div>' +
        '<div class="nmx-live2"><div id="nm-genc-live"></div><div id="nm-burnc"></div></div>' +
      '</div>' +
      '<div class="nmx-pane" id="nmx-p-market" hidden>' +
        '<section class="card nmx-card" id="nm-mkcard"><div class="card-head"><div class="nmx-mk-hd"><h2>域名市场</h2><span class="muted">一手交钱一手交名字 · 新单买家 2% / 卖家 4%</span></div><button type="button" class="nmx-help-btn" id="nmx-mk-help" aria-label="在线客服" title="在线客服"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4 3.2V16h-.5A2.5 2.5 0 0 1 4 13.5z"/><path d="M8.5 10h.01M12 10h.01M15.5 10h.01"/></svg></button></div>' +
          '<div class="seg nmx-seg" id="nm-side"><button type="button" data-side="buy" class="on">我要买域名</button><button type="button" data-side="sell" id="nm-sellgo">我要卖域名</button><button type="button" data-side="want">求购意向</button><button type="button" data-side="mine">我的挂单</button></div>' +
          '<div id="nm-mk"></div><div id="nm-sp" hidden></div><div id="nm-wp" hidden></div><div id="nm-minep" hidden><div id="nm-mo"></div><p class="muted">成交记录在「我的域名」下方 <a href="#" id="nm-toord">🧾 域名订单查询 →</a></p></div></section>' +
      '</div>' +
      '<div class="nmx-pane" id="nmx-p-rank" hidden>' +
        '<section class="card nmx-card"><div class="card-head"><h2>成交排行</h2><span class="muted">链上真实成交数据</span></div><div id="nm-rank"></div></section>' +
      '</div>' +
      '<div class="nmx-pane" id="nmx-p-mine" hidden>' +
        '<div class="nmt-subbar" id="nmt-subbar" role="tablist" aria-label="我的域名功能切换">' +
          '<button type="button" role="tab" aria-selected="true" data-mview="list" class="on nmt-hit">📋 域名列表</button>' +
          '<button type="button" role="tab" aria-selected="false" data-mview="transfer" class="nmt-hit">📦 批量转移</button>' +
        '</div>' +
        '<div id="nmt-view-list">' +
          '<section class="card nmx-card" id="nm-mycard"><div class="card-head"><h2>域名查询</h2><button type="button" class="nm-myw nmx-walbtn" id="nm-myw">👛 查我的钱包</button></div>' +
            '<form class="nm-search nmx-qsearch" id="nm-myf"><input id="nm-mya" placeholder="输入 0x 地址或域名" autocomplete="off" autocapitalize="none" spellcheck="false"><button type="submit">查询</button></form>' +
            '<div id="nm-myr"></div></section>' +
          '<section class="card nmx-card" id="nm-ord"><div class="card-head"><h2>域名订单查询</h2><span class="muted">在挂的单 + 买入 / 卖出记录，链上可查</span></div>' +
            '<div class="nm-rk nmx-rk"><input id="nm-oa" placeholder="输入钱包地址 0x… 查挂单与成交" autocomplete="off" autocapitalize="none" spellcheck="false"><button type="button" id="nm-ob">查询</button></div><div id="nm-olo"></div><div id="nm-ol"></div></section>' +
        '</div>' +
        '<div id="nmt-view-transfer" hidden></div>' +
      '</div>' +
      '<div class="nmx-pane" id="nmx-p-burn" hidden></div>' +
      '</div>';
    document.getElementById("nm-t").value = TLD;

    // 5 分区标签切换（注册 / 市场 / 排行榜 / 我的域名 / 销毁）
    var curTab = "reg", burnMounted = false, mineView = "list", transferMounted = false;
    function switchMineView(view) {
      if (view !== "transfer") view = "list";
      mineView = tabNow.view = view;
      var sb = document.getElementById("nmt-subbar");
      if (sb) sb.querySelectorAll("button[data-mview]").forEach(function (b) {
        var on = b.getAttribute("data-mview") === view;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
      var vl = document.getElementById("nmt-view-list"), vt = document.getElementById("nmt-view-transfer");
      if (vl) vl.hidden = view !== "list";
      if (vt) vt.hidden = view !== "transfer";
      if (view === "transfer" && vt && A.namesTransfer && A.namesTransfer.mount) {
        if (!transferMounted) { transferMounted = true; A.namesTransfer.mount(vt); }
        else if (A.namesTransfer.refresh) A.namesTransfer.refresh();
      }
    }
    var nmtSubbar = document.getElementById("nmt-subbar");
    if (nmtSubbar) nmtSubbar.onclick = function (e) {
      var b = e.target.closest("button[data-mview]"); if (!b) return;
      switchMineView(b.getAttribute("data-mview"));
    };
    function switchTab(tab, noScroll) {
      if (["reg", "market", "rank", "mine", "burn"].indexOf(tab) < 0) tab = "reg";
      curTab = tabNow.tab = tab;
      var nav = document.getElementById("nmx-tabs");
      if (nav) nav.querySelectorAll("button[data-tab]").forEach(function (b) {
        var on = b.getAttribute("data-tab") === tab;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
      ["reg", "market", "rank", "mine", "burn"].forEach(function (k) {
        var p = document.getElementById("nmx-p-" + k);
        if (p) p.hidden = k !== tab;
      });
      if (tab === "mine") {
        autoMine();
        if (account) {
          var oi = document.getElementById("nm-oa"), ol = document.getElementById("nm-ol");
          if (oi && !oi.value) oi.value = account;
          if (ol && !ol.innerHTML) orders(account);
        }
        if (mineView === "transfer" && A.namesTransfer && A.namesTransfer.refresh) A.namesTransfer.refresh();
      }
      if (tab === "burn" && A.genesisBurn && A.genesisBurn.tab) {
        var bp = document.getElementById("nmx-p-burn");
        if (bp) {
          if (!burnMounted) { burnMounted = true; A.genesisBurn.tab(bp); }
          else if (A.genesisBurn.refreshTab) A.genesisBurn.refreshTab();
        }
      }
      if (!noScroll) {
        var sh = document.querySelector(".nmx-tabs");
        if (sh) sh.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
    var gencardBtn = document.getElementById("nmx-kpi-gencard");
    if (gencardBtn) gencardBtn.onclick = function () { switchTab("burn", true); };
    var mkHelp = document.getElementById("nmx-mk-help");
    if (mkHelp) mkHelp.onclick = function () { var cf = document.querySelector("#cb .cb-fab"); if (cf) cf.click(); };
    var nmxTabs = document.getElementById("nmx-tabs");
    if (nmxTabs) nmxTabs.onclick = function (e) {
      var b = e.target.closest("button[data-tab]"); if (!b) return;
      switchTab(b.getAttribute("data-tab"), true);
    };
    window.__nmSwitchTab = switchTab;

    // 数字 300ms 平滑滚动计数（尊重 prefers-reduced-motion）
    function countUp(el, target, fmtFn) {
      if (!el || isNaN(target)) return;
      var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      var from = Number(el.getAttribute("data-num"));
      if (reduce || isNaN(from) || el.getAttribute("data-num") === null) {
        el.setAttribute("data-num", String(target));
        el.textContent = fmtFn(target);
        return;
      }
      if (Math.abs(from - target) < 1e-9) { el.textContent = fmtFn(target); return; }
      var t0 = performance.now(), dur = 300;
      el.setAttribute("data-num", String(target));
      (function step(now) {
        var p = Math.min(1, (now - t0) / dur), ease = 1 - Math.pow(1 - p, 3);
        el.textContent = fmtFn(from + (target - from) * ease);
        if (p < 1) requestAnimationFrame(step);
      })(t0);
    }
    window.__nmCountUp = countUp;

    /* 🔮 每日预言家入口（站长 2026-11-25：「普通域名一个注册入口，极速预言一个注册入口，每日预言家一个注册入口」）：
       域名页只管普通注册（上面的搜索框）；极速预言家从它自己的页面「去买票」进来（#/names/batch）；每日预言家从预言家页进来（#/names/~daily）——
       进来后顶上有提示条，自动打开挑名字的窗口，注册交易带记号（注册费 95% 进每日奖池、不算极速票） */
    var nob = document.getElementById("nm-one"); if (nob) nob.onclick = function () { if (A.namesBatch) A.namesBatch.open({ one: true }); };
    try { if (SRC_DAILY && sessionStorage.getItem("nm:one")) { sessionStorage.removeItem("nm:one"); setTimeout(function () { try { if (A.namesBatch && document.getElementById("nm-one")) A.namesBatch.open({ one: true }); } catch (e2) { /* 打不开就让客户自己点 */ } }, 400); } } catch (e3) { /* 忽略 */ }
    try { var ssB = false; try { ssB = !!sessionStorage.getItem("nm:batch"); if (ssB) sessionStorage.removeItem("nm:batch"); } catch (e0) { /* 读不了标记就只看网址 */ }
      if (wantBatch) { try { history.replaceState(null, "", "#/names"); } catch (e1) { /* 改不了网址不影响打开 */ } }
      if (wantBatch || ssB) { setTimeout(function () { try { if (A.namesBatch) A.namesBatch.open({ tickets: true }); } /* 从「去买票」/ #/names/batch 进来：极简买票窗口；域名页的「📦 批量注册」按钮还是完整版 */ catch (e2) { /* 打不开就让客户自己点 */ } }, 400); } } catch (e) { /* 从极速预言家「去买票」过来：自动打开批量注册；读不了标记就算了 */ }
    var tl = document.querySelector(".nm-tld"); if (tl) tl.textContent = "." + TLD;
    var f = document.getElementById("nm-f"), inp = document.getElementById("nm-q"), out = document.getElementById("nm-r");
    var stp = document.getElementById("nm-steps"); // 步骤条以前只是显示用，点了没反应（客服让客户去点「设为主名字」，客户点的就是这里，#545）
    if (stp) stp.onclick = function (e) {
      var li = e.target.closest("li[data-s]"); if (!li) return;
      var s2 = li.getAttribute("data-s"), q2 = function (sel) { return document.querySelector(sel); };
      var t2 = s2 === "1" ? inp : s2 === "2" ? q2("#nm-pri") || q2("#nm-fix") || q2("#nm-next .nm-guide") || q2("#nm-r .nm-mv") : q2("#nm-go4") || q2("#nm-sell");
      if (t2) { t2.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      var hn = document.getElementById("nm-hint"); // 还没有可去的地方：在步骤条下面那行小字里说一声（不用红色的「没成功」）
      if (hn) { hn.textContent = s2 === "2" ? "👇 先搜出你的名字（或点上面「我的域名」，再点进你的名字），下面就会出现「设为我的主名字」按钮" : "👇 先搜出你的名字并点进去，下面就有「挂到市场卖」"; hn.scrollIntoView({ behavior: "smooth", block: "center" }); }
    };
    f.onsubmit = function (e) {
      e.preventDefault();
      var v = inp.value.trim().toLowerCase().replace(/\.(ailgns|lgns)$/, ""), t = document.getElementById("nm-t").value;
      if (t !== TLD) { location.hash = "#/names/" + encodeURIComponent(v) + "." + t; return; } // 换后缀：整页换成另一个合约
      // 同一个后缀：只换地址栏、不重新加载整页（以前每搜一次整页的市场、排行都重新读链，很慢）
      if (v !== q) { q = v; try { history.replaceState(null, "", "#/names/" + encodeURIComponent(v) + "." + t); } catch (x) { /* 忽略 */ } }
      show(v);
      // 点了「搜索」：收起手机键盘，把结果（注册按钮）滚到眼前
      if (e.isTrusted !== false && !e.auto) { inp.blur(); setTimeout(function () { out.scrollIntoView({ behavior: "smooth", block: "start" }); }, 300); }
    };
    // 边打字边查：中文输入法组词完成后再查，停顿 0.35 秒先查链上，按「搜索」时结果多半已好
    var typing, qComp = false;
    function triggerSearch() {
      clearTimeout(typing);
      var v = inp.value.toLowerCase(); if (v !== inp.value) inp.value = v;
      v = v.trim().replace(/\.(ailgns|lgns)$/, "");
      var hint = document.getElementById("nm-hint");
      if (hint) hint.innerHTML = v ? "正在匹配 <b>" + esc(v) + "." + TLD + "</b>，可注册即可直接选年限付款" : "输入你想要的名字，下面立即显示能否注册";
      if (valid(v)) typing = setTimeout(function () { if (!qComp && document.getElementById("nm-t").value === TLD) f.onsubmit({ preventDefault: function () {}, auto: true }); }, 350);
    }
    inp.addEventListener("compositionstart", function () { qComp = true; clearTimeout(typing); });
    inp.addEventListener("compositionend", function () { qComp = false; triggerSearch(); });
    inp.oninput = function (e) { if (qComp || (e && e.isComposing)) { clearTimeout(typing); return; } triggerSearch(); };
    // 我的域名：填地址（或用当前钱包）→ 列出这个地址名下所有 .ailgns / .lgns 名字，创世域名大大地显示创世徽章
    var mySeq = 0; // 只认最后一次查询：自动查的还没回来、客户又查了别的，晚到的旧结果不能盖掉新的
    function walBtn(show) { var w = document.getElementById("nm-myw"); if (w) w.hidden = !show; } // 正看着自己的名单：「查我的钱包」收起来；看别人的、没查到：露出来，一点就回到自己的
    function myNames(a) {
      var o = document.getElementById("nm-myr");
      if (!/^0x[0-9a-f]{40}$/.test(a)) { A.errTip("地址格式不对：0x 开头，一共 42 位", document.getElementById("nm-myf")); return; }
      var self = a === account, my = ++mySeq;
      walBtn(!self);
      if ((A.hidden || {})[a] && !self) { o.innerHTML = '<p class="muted">🔒 这个地址的持有人选择匿名</p>'; return; }
      o.innerHTML = '<p class="muted">查询中…</p>';
      ownedList(a).then(function (all) {
        if (my !== mySeq) return;
        var HN = A.hiddenNames || {}, list = all.filter(function (x) { return x && x.label && !(A.nameBanned && A.nameBanned(x.label)) && (self || !HN[x.label + "." + x.t]); }); // 涉政名字连自己的列表都不显示
        list.sort(function (x, y) { return (x.no || 1e9) - (y.no || 1e9); });
        if (!list.length) {
          var seen = {}, mv = (movedOf[a] || []).filter(function (x) { var k = x.t + ":" + x.label; if (!x.label || seen[k]) return false; seen[k] = 1; return true; }), sh = function (x) { return x.slice(0, 6) + "…" + x.slice(-4); };
          var onMk = mv.filter(function (x) { return isOtcAddr(x.t, x.to); }); mv = mv.filter(function (x) { return !isOtcAddr(x.t, x.to); });
          o.innerHTML = (onMk.length ? '<div class="nm-mv"><b>🛒 这个钱包有 ' + onMk.length + ' 个域名正在域名市场出售</b>' + onMk.map(function (x) {
            return '<div><a href="#/names/' + encodeURIComponent(x.label + "." + x.t) + '">' + esc(x.label) + "." + x.t + "</a> · 挂单中（暂时托管在市场合约，卖掉前随时可以撤单拿回）</div>";
          }).join("") + "<small>挂单详情、撤单、置顶都在下面的「挂单」列表里。</small></div>" : "") + (mv.length ? '<div class="nm-mv"><b>📦 这个钱包注册/收到过 ' + mv.length + ' 个域名，但现在不在这个钱包：</b>' + mv.map(function (x) {
            return '<div><a href="#/names/' + encodeURIComponent(x.label + "." + x.t) + '">' + esc(x.label) + "." + x.t + "</a> → 现在在 <code>" + sh(x.to) + "</code></div>";
          }).join("") + '<small>说明域名已经转到别的钱包（或卖掉了）。用上面显示的那个钱包登录/查询，就能看到它。</small></div>'
            : onMk.length ? "" : '<p class="muted">这个地址钱包里没有域名（刚注册的等 10 秒再查）。</p><p class="muted">💡 如果你确定注册过：可能是用<b>另一个钱包</b>注册的。换成注册时付款的那个钱包地址再查一次。</p>') + '<div id="nm-myo"></div>'; paidRec(a, o, self); myOpen(a, document.getElementById("nm-myo")); return; }
        var g = list.filter(function (x) { return x.no; }).length;
        o.innerHTML = '<div class="nmt-sum-bar"><p class="nm-my-sum" id="nm-mysum">共 <b>' + list.length + "</b> 个域名" + (g ? "，其中 <b>" + g + "</b> 个是🌟创世域名" : "") + "</p>" + (self && list.length >= 2 ? '<button type="button" class="nmt-quick-btn" id="nmt-quick-open">📦 批量转移 →</button>' : "") + "</div>" + list.map(function (x) {
          var full = '<span class="nm-my-l">' + esc(x.label) + '</span><span class="nm-my-tld">.' + x.t + "</span>";
          var href = "#/names/" + encodeURIComponent(x.label + "." + x.t);
          var pl = !x.no && x.gk && x.t === "ailgns"; // 普通域名：创世表读到了、这个名字不在里面
          return '<div class="nm-my' + (x.no ? " gen" : "") + '"><a class="nm-my-a" href="' + href + '">' +
            (x.no ? genEmblem(68) : pl ? plainEmblem(60) : '<span class="nm-my-dot">🌐</span>') +
            '<span class="nm-my-t"><b>' + full + "</b>" + (x.no ? '<em class="nm-my-no">创世域名 #' + x.no + "</em>" : pl ? PLAIN_TAG : "") + (x.exp ? "<small>到期 " + date(x.exp) + "</small>" : "") + "</span></a>" +
            (self ? '<span class="nm-my-btns">' + giveBtn(x.t, x.id, x.label + "." + x.t) + '<button type="button" class="nm-my-sell" data-full="' + esc(x.label + "." + x.t) + '">挂单出售</button></span>' : "") + "</div>";
        }).join("") + '<div id="nm-myo"></div>';
        var n0 = list.length;
        var ts = {}; list.forEach(function (x) { ts[x.t] = 1; });
        Object.keys(ts).forEach(function (t) {
          W.rpcOn("anubis", "eth_call", [{ to: CONTRACTS[t], data: SEL.nameOf + A.pad(a) }, "latest"]).then(function (x) { try { return decStr(x); } catch (e) { return ""; } }, function () { return null; }).then(function (p) {
            var sm = document.getElementById("nm-mysum"); if (!sm) return;
            var d = document.createElement("div"); d.className = "nm-mv";
            if (p === "") { d.innerHTML = "<b>⚠️ 这个钱包还没设 ." + t + " 主名字（主号）</b>" + (self ? "不设主名字就<b>不能玩预言家、不能发站内信</b>。点下面任意一个名字进去，按「设为我的主名字」就行（免费，只付一点 Gas）。" : "<small>如果这是你的钱包：点上面的<b>「👛 查我的钱包」</b>（用这个钱包连接），再点下面任意一个名字进去，按「设为我的主名字」。</small>"); }
            else if (self) {
              // 已有主名字：给「取消主名字」（站长 2026-11-09）。合约 setPrimary(0) 就是取消，不用改合约
              d.innerHTML = "<b>✅ 这个钱包的 ." + t + " 主名字：" + esc(p) + "." + t + '</b> <button type="button" class="ghost nm-unpri">取消主名字</button><small>取消后<b>不能玩预言家、不能发站内信</b>。想换名字不用先取消，直接进那个名字的页面点「设为我的主名字」。</small><p class="muted nm-st" hidden></p>';
              d.querySelector(".nm-unpri").onclick = function () {
                var b = this, st = d.querySelector(".nm-st");
                if (!(A.sure || confirm)("确定取消主名字 " + p + "." + t + "？取消后不能玩预言家、不能发站内信，随时可以再设回来。")) return;
                b.disabled = true; st.hidden = false;
                tx(CONTRACTS[t], SEL.setPrimary + "0".repeat(64), function (m) { st.textContent = m; }, "🔒 取消主名字（不花钱，只付一点 Gas）。请在钱包确认").then(function () {
                  if (A.nameCache) A.nameCache[a] = "";
                  d.innerHTML = "<b>✅ 已取消 ." + t + " 主名字</b><small>你的地址在本站重新显示成 0x…。想再设，点任意一个名字进去按「设为我的主名字」（免费）。</small>";
                }, function (e) { b.disabled = false; st.textContent = ""; A.errTip((e && e.message) || String(e), b); });
              };
            } else return;
            sm.parentNode.insertBefore(d, sm);
          });
        });
        paidRec(a, o, self); myOpen(a, document.getElementById("nm-myo")).then(function (k) { var sm = document.getElementById("nm-mysum"); if (sm && k) sm.innerHTML = "共 <b>" + (n0 + k) + "</b> 个域名：钱包里 <b>" + n0 + "</b> 个" + (g ? "（🌟创世 " + g + " 个）" : "") + " + <b>挂单中 " + k + "</b> 个（在最下面，卖出后就不算了）"; }); // 挂在市场里的名字在托管合约名下，钱包里查不到：单独列在下面
      }, function () { if (my !== mySeq) return; o.innerHTML = '<p class="muted">查询失败，请稍后再试</p>'; walBtn(true); });
    }
    // 👛 一进「我的域名」就查连着的钱包，不用再点「查我的钱包」（站长 2026-12-28）。框里已经填了东西、下面已经有结果的不动它。
    // 还没连过的：手机钱包里（只有一个钱包）主动请它连一次，点了取消就不再弹，按钮还在；没有钱包、装了好几个钱包的不弹。
    // 只问地址，不切网络：看名单用不着，真要发交易时 connect() 会切
    function autoMine() {
      var i = document.getElementById("nm-mya"), o = document.getElementById("nm-myr");
      if (curTab !== "mine" || !i || !o || i.value.trim() || o.innerHTML) return;
      if (nowAcct()) { i.value = account; myNames(account); return; }
      if (autoAsked || !A.wallets || !A.wallets.silent) return;
      autoAsked = true;
      A.wallets.silent().then(function (a) {
        if (a) return [a];
        if (A.wallets.list().length !== 1) { autoAsked = false; return null; } // 没弹过，等有了钱包再说
        return A.wallets.choose().then(function (p) { return A.wallets.ask(p, { method: "eth_requestAccounts" }); });
      }).then(function (a) { if (a && onGot) onGot(a[0]); }, function () { /* 客户没同意：按钮还在，想看时自己点 */ });
    }
    // 认出钱包地址以后：注册那栏的结果、订单查询、我的域名都跟上
    function gotAcct(a) {
      a = String(a).toLowerCase();
      if (a !== account) { account = a; show(q); ordInit(); }
      autoMine();
      if (mineView === "transfer" && A.namesTransfer && A.namesTransfer.refresh) A.namesTransfer.refresh();
    }
    onGot = function (a) { if (alive()) gotAcct(a); };
    // 框里是自己的地址时，点进去就全选：直接打字就能查别人的，不用先一个个删
    document.getElementById("nm-mya").onfocus = function () { var t = this; if (account && t.value === account) setTimeout(function () { try { t.setSelectionRange(0, t.value.length); } catch (e) { /* 选不中就自己删 */ } }, 0); };
    // 「我要卖」：连钱包 → 列出我名下的域名 → 每个旁边「挂单出售」→ 打开这个名字的页面并直接弹出挂单设置
    document.getElementById("nm-side").onclick = function (e) {
      var b = e.target.closest("button[data-side]"); if (!b) return;
      var side = b.getAttribute("data-side");
      this.querySelectorAll("button").forEach(function (x) { x.className = x === b ? "on" : ""; });
      document.getElementById("nm-mk").hidden = side !== "buy"; document.getElementById("nm-sp").hidden = side !== "sell"; document.getElementById("nm-wp").hidden = side !== "want"; document.getElementById("nm-minep").hidden = side !== "mine";
      if (side === "sell") sellPanel();
      if (side === "want") wantPanel();
      if (side === "mine") {
        var mo = document.getElementById("nm-mo"); mo.innerHTML = '<p class="muted">连接钱包后显示你正在挂的单…</p>';
        connect().then(function () { myOpen(account, mo); var oi = document.getElementById("nm-oa"); if (oi) { oi.value = account; orders(account); } }, function (e) { mo.innerHTML = '<p class="muted">请先连接钱包</p>'; A.errTip(e.message || String(e), b); });
      }
    };
    document.getElementById("nm-myr").onclick = function (e) {
      var qb = e.target.closest("#nmt-quick-open"); if (qb) { switchMineView("transfer"); return; }
      var gv = e.target.closest(".nm-my-give"); if (gv) { giveForm(gv); return; }
      var b = e.target.closest(".nm-my-sell"); if (!b) return;
      try { sessionStorage.setItem("nm:sellpick", b.getAttribute("data-full")); } catch (x) { /* 忽略 */ }
      switchTab("market", true);
      var sg = document.getElementById("nm-sellgo"); if (sg) { sg.click(); sg.scrollIntoView({ behavior: "smooth", block: "start" }); }
    };
    document.getElementById("nm-myf").onsubmit = function (e) {
      e.preventDefault();
      var a = document.getElementById("nm-mya").value.trim().toLowerCase();
      if (/^0x[0-9a-f]{40}$/.test(a)) { myNames(a); return; }
      if (/^0x[0-9a-f]*$/.test(a)) { A.errTip("地址不完整：0x 开头，一共 42 位", e.target); return; }
      lookName(a);
    };
    document.getElementById("nm-myw").onclick = function () {
      connect().then(function () { var mya = document.getElementById("nm-mya"); if (!mya) return; /* 连钱包时客户可能已离开域名页 */ mya.value = account; myNames(account); }, function (e) { A.errTip(e.message || String(e), document.getElementById("nm-myw")); });
    };
    if (/^#\/names\/mine(?:$|[/?#])/i.test(location.hash)) switchTab("mine", true);
    if (/^#\/names\/transfer(?:$|[/?#])/i.test(location.hash)) { switchTab("mine", true); switchMineView("transfer"); }
    if (/^#\/names\/burn(?:$|[/?#])/i.test(location.hash)) switchTab("burn", true);
    A.nm.refreshMyNames = function (a) {
      var mya = document.getElementById("nm-mya");
      if (mya && String(mya.value || "").trim().toLowerCase() === String(a || "").toLowerCase()) {
        genCache = {};
        myNames(a);
      }
    };
    // 🎁 转赠：主人把名字转给别的地址（比如小号转大号）。不扣钱，只花一点 Gas；对方可以填 0x 地址或域名
    function giveBtn(t, id, full) { return '<button type="button" class="nm-my-give" data-t="' + t + '" data-id="' + id + '" data-full="' + esc(full) + '">🎁 转赠</button>'; }
    function giveForm(b) {
      var item = b.closest(".nm-my"), old = item.nextElementSibling;
      if (old && old.classList.contains("nm-give")) { old.remove(); return; }
      var t = b.getAttribute("data-t"), id = b.getAttribute("data-id"), full = b.getAttribute("data-full"), box = document.createElement("div");
      box.className = "nm-give";
      box.innerHTML = '<p>把 <b>' + esc(full) + '</b> 转给：</p><div class="nm-search"><input placeholder="对方的 0x 地址，或对方的域名" autocomplete="off" autocapitalize="none" spellcheck="false"><button type="button">确认转赠</button></div><p class="muted nm-st"></p>';
      item.after(box);
      var inp = box.querySelector("input"), go = box.querySelector("button"), st = box.querySelector(".nm-st"), say = function (x) { st.textContent = x; };
      inp.focus();
      go.onclick = function () {
        var v = inp.value.trim().toLowerCase();
        if (!v) { A.errTip("请填对方的地址或域名", go); return; }
        go.disabled = true;
        var toP;
        if (/^0x[0-9a-f]{40}$/.test(v)) toP = Promise.resolve(v);
        else {
          var m = v.match(/^(.+?)(?:\.(ailgns|lgns))?$/), lb = m && m[1], tt = (m && m[2]) || "ailgns";
          if (!lb || /^0x/.test(v) || /\s|\./.test(lb)) { go.disabled = false; A.errTip("地址不对：0x 开头一共 42 位，或者填对方的域名", go); return; }
          say("查询 " + lb + "." + tt + " 指向的地址…");
          toP = W.rpcOn("anubis", "eth_call", [{ to: CONTRACTS[tt], data: SEL.resolve + "0000000000000000000000000000000000000000000000000000000000000020" + str(lb) }, "latest"]).then(function (r) {
            var ad = addrOf(r); if (/^0x0{40}$/.test(ad)) throw new Error(lb + "." + tt + " 还没被注册，或者没有指向地址"); return ad;
          });
        }
        var to;
        toP.then(function (ad) {
          to = ad;
          return eth ? null : connect();
        }).then(function () {
          if (to === account) throw new Error("不能转给自己（就是你现在连接的钱包）");
          return W.rpcOn("anubis", "eth_call", [{ to: CONTRACTS[t], data: SEL.ownerOf + id }, "latest"]);
        }).then(function (ow) {
          if (addrOf(ow) !== account) throw new Error("这个名字不在你当前连接的钱包里（主人是 " + A.short(addrOf(ow)) + "），请切换到主人钱包");
          if (!(A.sure2 || confirm)("确认把 " + full + " 转给\n" + to + " 吗？\n\n转出后名字归对方，不能撤回。")) throw new Error("已取消");
          return tx(CONTRACTS[t], "0x23b872dd" + A.pad(account) + A.pad(to) + id, say, "🎁 转赠 " + full + " 给 " + to.slice(0, 6) + "…" + to.slice(-4) + "。请在钱包确认");
        }).then(function () {
          say("✅ 已转给 " + A.short(to) + "，名字已经到对方钱包");
          genCache = {}; setTimeout(function () { myNames(account); }, 1500);
        }, function (e) { go.disabled = false; say(""); if (e && e.message !== "已取消") A.errTip((e && e.message) || "转赠失败", go); });
      };
    }
    // 查一个域名：是谁的、指向哪里、是不是创世域名（创世的大大地显示创世徽章）；站长和保护名单显示匿名
    function lookName(a) {
      var o = document.getElementById("nm-myr"), btn = document.getElementById("nm-myf");
      function on(c, data) { return W.rpcOn("anubis", "eth_call", [{ to: c, data: data }, "latest"]); }
      var PROT = A.hidden || {}, HN = A.hiddenNames || {};
      var m = a.match(/^(.+?)(?:\.(ailgns|lgns))?$/), label = m && m[1], t = (m && m[2]) || TLD;
      if (!label || /\s|\./.test(label)) { A.errTip("请输入 0x 钱包地址，或者域名（比如 发财.ailgns）", btn); return; }
      var full = label + "." + t, s = "0000000000000000000000000000000000000000000000000000000000000020" + str(label);
      var my = ++mySeq; walBtn(true);
      o.innerHTML = '<p class="muted">查询中…</p>';
      Promise.all([on(CONTRACTS[t], SEL.resolve + s), on(CONTRACTS[t], SEL.idOf + s)]).then(function (r) {
        var ad = addrOf(r[0]), id = r[1].slice(2);
        return on(CONTRACTS[t], SEL.ownerOf + id).then(function (ow) { return addrOf(ow); }, function () { return ""; }).then(function (owner) {
          if (my !== mySeq) return;
          if (!owner || /^0x0{40}$/.test(owner)) { o.innerHTML = '<p class="nm-ok">🎉 <b>' + esc(full) + '</b> 还没被注册，<a href="#/names/' + encodeURIComponent(full) + '">现在去注册 →</a></p>'; return; }
          var anon = PROT[ad] || PROT[owner] || HN[full], sale = isOtcAddr(t, owner);
          // 页面打开后才注册的名字不在旧的创世编号表里：查不到就重新读一次链（刚注册的也能马上显示创世编号）
          var gP = genesis(t).then(function (g) { if (g[id]) return g; delete genCache[t]; genApi = null; return genesis(t); }).catch(function () { return {}; });
          return gP.then(function (g) {
            if (my !== mySeq) return;
            var no = anon ? 0 : g[id], href = "#/names/" + encodeURIComponent(full);
            var pl = !no && !anon && t === "ailgns" && Object.keys(g).length > 0; // 普通域名：创世表读到了、这个名字不在里面（匿名的不标）
            o.innerHTML = '<div class="nm-my' + (no ? " gen" : "") + '"><a class="nm-my-a" href="' + href + '">' + (no ? genEmblem(68) : pl ? plainEmblem(60) : '<span class="nm-my-dot">🌐</span>') +
              '<span class="nm-my-t"><b><span class="nm-my-l">' + esc(label) + '</span><span class="nm-my-tld">.' + t + "</span></b>" + (no ? '<em class="nm-my-no">创世域名 #' + no + "</em>" : pl ? PLAIN_TAG : "") + rarTag(label) +
              "<small>" + (anon ? "🔒 持有人选择匿名" : sale ? "🛒 正在域名市场出售，点开可以买" : "主人 " + A.nameTag(owner)) + "</small></span></a>" +
              (account && owner === account ? '<span class="nm-my-btns">' + giveBtn(t, id, full) + "</span>" : "") + "</div>" +
              (anon || sale ? "" : '<p class="muted" style="word-break:break-all">指向地址：<span class="mono">' + ad + "</span></p>");
          });
        });
      }).catch(function () { if (my === mySeq) o.innerHTML = '<p class="muted">查询失败，请稍后再试</p>'; });
    }

    // 续费框：选年数（最长「永久」= 合约允许的最多年数：到期时间最多到现在 + 101 年）
    function renewBox(v, exp) {
      var Y = 365 * 86400, now = Date.now() / 1000, max = Math.min(100, Math.floor((now + 101 * Y - exp - 86400) / Y));
      if (max < 1) return '<div class="nm-renewbox"><b>🔄 续费</b><p class="muted">已经续满（永久），不用再续</p></div>';
      var opts = [1, 2, 3, 5, 10].filter(function (y) { return y < max; }).concat([max]);
      return '<div class="nm-renewbox"><div class="nm-rb-h"><b>🔄 续费</b><small class="muted">谁都能帮续 · 名字还是原主人的</small></div>' +
        '<div class="nm-pay nm-yrs" id="nm-ry" data-max="' + max + '">' + opts.map(function (y, i) { return '<button type="button" data-y="' + y + '"' + (i ? "" : ' class="on"') + ">" + (y === max && y > 10 ? "♾️ 永久（" + y + " 年）" : y + " 年") + "</button>"; }).join("") + "</div>" +
        '<p class="nm-total" id="nm-rtot"></p><div class="nm-rb-f"><label class="nm-rk">用 ' + tokSel("nm-rk") + ' 付</label><button type="button" class="nm-go" id="nm-renew">续费</button></div></div>';
    }
    var showSeq = 0;
    function show(v) {
      var my = ++showSeq;
      if (!v) { out.innerHTML = ""; return; }
      if (A.nameBanned && A.nameBanned(v)) { out.innerHTML = '<p class="nm-bad">「' + esc(v) + '」这个名字本站不开放注册，也不会显示，请换一个。</p>'; return; }
      if (!valid(v)) { out.innerHTML = '<p class="nm-bad">「' + esc(v) + '」不能用：可以用中文、小写字母、数字、-；英文最少 3 位，中文最少 2 个字，最多 32 个字，不能以 - 开头或结尾</p>'; return; }
      var buy = '<div class="nm-yr"><span class="nm-yr-t">买几年</span><select id="nm-y" hidden>' + [1, 2, 3, 5, 10, 100].map(function (y) { return '<option value="' + y + '">' + y + " 年</option>"; }).join("") + "</select>" +
        '<span class="nm-pay nm-yrs" data-for="nm-y">' + [1, 2, 3, 5, 10, 100].map(function (y, i) { return '<button type="button" data-k="' + y + '"' + (i ? "" : ' class="on"') + ">" + (y === 100 ? "100 年<small>永久</small>" : y + " 年") + "</button>"; }).join("") + "</span></div>" +
        '<p class="nm-total" id="nm-total"></p><div class="nm-buy"><label>付款 ' + tokSel("nm-k") + '</label><b id="nm-cost">' + yearPrice(v) + ' DAI</b></div>' +
        '<label class="nm-for"><input type="checkbox" id="nm-for"> 🤝 帮别人注册（志愿者代办：我付钱，名字归对方）</label>' +
        '<div class="nm-for-box" id="nm-for-box" hidden><input id="nm-to" placeholder="对方的钱包地址 0x…" autocomplete="off" autocapitalize="none" spellcheck="false"><p class="muted">名字会直接注册到对方地址上，对方什么都不用点。请仔细核对地址，填错了收不回来。</p></div>' +
        '<button type="button" class="nm-go" id="nm-go">注册 ' + esc(v) + "." + TLD + "</button><p class=\"muted nm-st\" id=\"nm-st\"></p>";
      if (!NAMES) {
        out.innerHTML = '<p class="nm-ok"><b>' + esc(v) + "." + TLD + '</b> 名字合规，' + yearPrice(v) + " DAI / 年</p>" + buy;
        bindBuy(v, true);
        return;
      }
      out.innerHTML = '<div class="nm-wait"><p>⏳ 正在查 <b>' + esc(v) + "." + TLD + '</b> 能不能注册…</p><div class="nm-prog nm-prog-run"><i></i></div><small id="nm-slow" hidden>链上有点慢，再等几秒就出来，不用重复点</small></div>';
      setTimeout(function () { var sl = document.getElementById("nm-slow"); if (alive() && my === showSeq && sl) sl.hidden = false; }, 2500);
      info(v).then(function (r) {
        if (!alive() || my !== showSeq || !document.body.contains(out)) return; // 已经换了别的名字，或页面已经重画，这个结果作废
        // .lgns 暂停新注册（站长决定先只开放 .ailgns）；已注册的老名字照常显示、续费、转赠、改指向
        if (r.free && TLD === "lgns") { out.innerHTML = '<p class="muted">.lgns 暂不开放注册，<a href="#/names/' + encodeURIComponent(v) + '.ailgns">看看 ' + esc(v) + '.ailgns →</a></p>'; return; }
        if (r.free) { stepTo(1); out.innerHTML = '<p class="nm-ok">🎉 <b>' + esc(v) + "." + TLD + "</b> 可以注册！</p>" + rarTag(v) + buy; bindBuy(v); return; }
        nowAcct(); // 以前要重新进页面才认得出，主人自己看到的是「已经被别人注册了」（工单 #545）
        var mine = account && r.owner === account, now = Date.now() / 1000;
        var anon = !mine && (PROTECT[r.owner] || PROTECT[r.addr] || (A.hiddenNames || {})[v + "." + TLD]); // 匿名持有人：不显示地址、编号
        var onSale = r.owner && isOtcAddr(TLD, r.owner);
        out.innerHTML = (onSale ? '<div class="nm-sale" id="nm-sale"><p class="muted">🛒 这个名字正在市场出售，读取价格中…</p></div>' : "") + '<p class="nm-bad"><b>' + esc(v) + "." + TLD + "</b> 已被注册</p>" +
          '<dl class="nm-dl"><dt>指向地址</dt><dd class="mono">' + (anon ? "🔒 匿名" : onSale ? "🛒 域名市场托管中（挂单出售）" : r.addr !== ZERO ? r.addr : "—") + "</dd><dt>主人</dt><dd class=\"mono\">" + (anon ? "🔒 匿名持有人" : onSale ? "🛒 域名市场托管中，卖出后直接过户给买家" : r.owner || "已过期（宽限期中）") + "</dd><dt>到期</dt><dd>" + date(r.exp) + (r.exp < now ? "（宽限期到 " + date(r.exp + 90 * 86400) + "）" : "") + "</dd></dl>" +
          rarTag(v) + '<p class="nm-gen" id="nm-gen"></p>' + (onSale ? "" : mine ? renewBox(v, r.exp) : (account ? '<div class="nm-taken">❌ <b>' + esc(v + "." + TLD) + '</b> 已经被别人注册了，<b>不能注册</b>。请换一个名字。</div>' : '<div class="nm-taken">❌ <b>' + esc(v + "." + TLD) + '</b> 已被注册，<b>不能再注册</b>。如果这个名字是你的：<button type="button" class="nm-go" id="nm-own">👛 连接持有它的钱包</button> 连上后这里会出现「设为我的主名字」。</div>') + '<details class="nm-rdet"><summary>我是持有人的朋友，要帮他续费（名字不会变成你的）</summary>' + renewBox(v, r.exp) + '</details>') + '<p class="muted nm-st" id="nm-st"></p>' +
          (mine ? '<div id="nm-next"></div>' : anon ? "" : '<div id="nm-next"></div><a class="nm-scan" href="#/scan/' + encodeURIComponent(v + "." + TLD) + '">🔎 链上查询这个名字 →</a>') +
          (mine ? '<div class="nm-act"><button type="button" id="nm-set" style="background:transparent;color:#1677ff;box-shadow:inset 0 0 0 1.5px #1677ff">改指向地址</button>' + (OTC[TLD] && TLD === "ailgns" ? '<button type="button" id="nm-sell">挂到市场卖</button>' : "") + "</div>" : "");
        var st = document.getElementById("nm-st"), say = function (t) { st.textContent = t; };
        var own = document.getElementById("nm-own");
        if (own) own.onclick = function () { own.disabled = true; connect().then(function () { delete infoCache[TLD + ":" + v]; show(v); }, function (e) { own.disabled = false; A.errTip(e.message || String(e), own); }); };
        if (!anon) genesis().then(function (g) { var e = document.getElementById("nm-gen"); if (e && g[r.id]) e.textContent = "🌟 创世域名 #" + g[r.id]; }, function () {});
        var rn = document.getElementById("nm-renew");
        if (rn) {
          var ry = document.getElementById("nm-ry"), rt = document.getElementById("nm-rtot");
          var yrs = function () { var b = ry.querySelector(".on"); return b ? Number(b.getAttribute("data-y")) : 1; };
          var paint = function () {
            var y = yrs(), ex = new Date((r.exp + y * 365 * 86400) * 1000);
            rt.innerHTML = "续费 <b>" + y + " 年</b>：" + yearPrice(v) + " DAI × " + y + " = <b>" + yearPrice(v) * y + " DAI</b> · 新到期 <b>" + date(ex / 1000) + "</b>";
            rn.textContent = "🔄 续费 " + (b100(y) ? "到永久（" + y + " 年）" : y + " 年") + " · " + yearPrice(v) * y + " DAI";
          };
          var b100 = function (y) { return y === Number(ry.getAttribute("data-max")) && y > 10; };
          ry.onclick = function (e) { var b = e.target.closest("button[data-y]"); if (!b) return; ry.querySelectorAll("button").forEach(function (x) { x.className = x === b ? "on" : ""; }); paint(); };
          paint();
          rn.onclick = function () {
            if (rn.disabled) return;
            var k = document.getElementById("nm-rk").value, y = yrs(), regAddr = NAMES;
            rn.disabled = true;
            connect().then(function () { return prepay(yearPrice(v) * y, k, say, regAddr); })
              .then(function (p) { return tx(regAddr, SEL.renew + u256(0x80) + u256(y) + p + str(v), say, "💰 付续费：续费 " + y + " 年（" + yearPrice(v) * y + " DAI）。请在钱包确认"); })
              .then(function () { rn.disabled = false; say("✅ 续费成功"); delete infoCache[TLD + ":" + v]; show(v); }, function (e) { rn.disabled = false; say(""); A.errTip(e.message || String(e), st); });
          };
        }
        if (onSale) listings().then(function (ls) {
          var it = ls.filter(function (x) { return x.t === TLD && x.tid === r.id && !x.expired; })[0], sb = document.getElementById("nm-sale");
          if (!sb) return;
          if (!it) { sb.innerHTML = '<p class="muted">🛒 这个名字在市场合约里（挂单可能刚过期，等卖家取回）</p>'; return; }
          var p = fmtWei(it.price), bp = fmtWei(buyerPayWei(it.price, it.O)), fpct = buyerFeePctOf(it.O), me = account && it.maker === account;
          sb.innerHTML = '<p class="nm-sale-t">🛒 <b>' + esc(v) + "." + TLD + '</b> 正在出售</p><p class="nm-sale-p"><b>' + p + ' DAI</b><small>买家付 ' + bp + " DAI（含 " + fpct + "%" + (isV2Otc(it.O) ? "" : " 旧单") + "）· 剩 " + leftT(it.expiry - Date.now() / 1000) + '</small></p><p class="muted">卖家 <span class="mono">' + (me ? "我" : A.nameTag ? A.nameTag(it.maker) : A.short(it.maker)) + '</span></p>' +
            '<button type="button" class="nm-go" id="nm-salego">' + (me ? "撤单" : "立即买入") + '</button><p class="muted nm-st" id="nm-sst"></p>';
          var sg = document.getElementById("nm-salego"), sst = document.getElementById("nm-sst");
          sg.onclick = function () { sg.disabled = true; buyIt(it, sg, function (t) { sst.textContent = t; }).then(function () { sst.textContent = "✅ 成功"; delete infoCache[TLD + ":" + v]; show(v); market(); ordAfter(); }, function (e) { sg.disabled = false; sst.textContent = ""; A.errTip(e.message || String(e), sg); }); };
        });
        if (!mine) { stepTo(1); if (r.owner && !/^0x0+$/.test(r.owner) && !onSale) priHint(document.getElementById("nm-next"), v, r.owner); return; } // 挂单中的名字主人是市场合约，不提示设主名字
        guide(document.getElementById("nm-next"), v, r);
        document.getElementById("nm-set").onclick = function () {
          var q = "让 " + v + "." + TLD + " 指向哪个地址？";
          (A.askText ? A.askText(q, account) : Promise.resolve(prompt(q, account))).then(function (a) { /* Bitget 等钱包不弹输入框：改走页面内输入框 */
            a = (a || "").trim().toLowerCase();
            if (!a) return;
            if (!/^0x[0-9a-f]{40}$/.test(a)) { A.errTip("地址格式不对", st); return; }
            var go = function () { tx(NAMES, SEL.setAddr + r.id + A.pad(a), say, "🔒 修改指向地址。请在钱包确认").then(function () { say("✅ 已修改"); delete infoCache[TLD + ":" + v]; show(v); }, function (e) { say(""); A.errTip(e.message || String(e), st); }); };
            if (a !== r.addr) return go();
            delete infoCache[TLD + ":" + v]; // 页面上的指向可能是旧的（缓存 20 秒）：先读一次链上现在的，真没变才拦（审查 2026-11-30）
            info(v).then(function (r2) { if (r2 && r2.addr === a) A.errTip("这个名字已经指向这个地址了，不用改。改指向不会设主名字：要设主名字，请点上面的「设为我的主名字」（已经设好的会显示「✅ 第 2 步完成」）", st); else go(); }, go);
          });
        };
        var sell = document.getElementById("nm-sell");
        if (sell) sell.onclick = function () { sellForm(v, r, st); };
        var want = null; try { want = sessionStorage.getItem("nm:sell"); } catch (x) { /* 忽略 */ }
        if (want && want === v + "." + TLD) { try { sessionStorage.removeItem("nm:sell"); } catch (x) { /* 忽略 */ } if (sell) sell.click(); else A.errTip("这个名字现在不能挂单（可能已经在市场里了）", st); }
      }, function () { out.innerHTML = '<p class="muted">查询失败，请稍后再试</p>'; });
    }
    // 挂单设置页：和 OTC「发布挂单」同一套样式（价格 + 有效期 + 到手金额），代替原来的弹窗
    function sellForm(v, r, st) {
      var old = document.getElementById("nm-sf"); if (old) old.remove();
      var DURS = [[86400, "1 天"], [3 * 86400, "3 天"], [7 * 86400, "7 天"], [15 * 86400, "15 天"], [30 * 86400, "30 天"]], dur = 30 * 86400; // 站长 2026-11-09：默认挂满 30 天（合约上限），别让名字静悄悄下架
      var box = document.createElement("section");
      box.className = "card"; box.id = "nm-sf";
      box.innerHTML = '<div class="card-head"><h2>挂单出售 ' + esc(v + "." + TLD) + '</h2><span class="muted">名字先存进托管合约，成交前随时可撤</span></div>' +
        '<div class="form-grid"><label>售价（DAI）<input id="nm-sf-p" inputmode="decimal" placeholder="例如 100"></label></div>' +
        '<div class="dur"><span class="dur-t">有效期 <small class="muted">到期没卖掉，名字自动退回</small></span>' +
        '<div class="dur-opts" id="nm-sf-d">' + DURS.map(function (d) { return '<button type="button" data-d="' + d[0] + '"' + (d[0] === dur ? ' class="on"' : "") + ">" + d[1] + "</button>"; }).join("") + "</div></div>" +
        '<p class="note" id="nm-sf-sum">填好售价后显示你能拿到多少</p>' +
        mktSafeCard(TLD) +
        '<div style="display:flex;gap:10px;flex-wrap:wrap"><button id="nm-sf-go" style="padding:12px 22px">发布挂单</button><button type="button" class="ghost" id="nm-sf-x" style="padding:12px 22px">取消</button></div>' +
        '<p class="note" id="nm-sf-st"></p>';
      out.appendChild(box);
      box.scrollIntoView({ behavior: "smooth", block: "start" });
      var pi = document.getElementById("nm-sf-p"), sum = document.getElementById("nm-sf-sum"), sst = document.getElementById("nm-sf-st"), go = document.getElementById("nm-sf-go"), O = OTC[TLD], v2 = isV2Otc(O);
      function ok(p) { var w = parseDaiWei(p); return v2 ? w >= V2_MIN_PRICE_WEI : w > 0n; }
      function upd() {
        var p = pi.value.trim(), w = parseDaiWei(p);
        if (!ok(p)) { sum.textContent = v2 && w > 0n ? "最低挂单价 0.001 DAI" : "填好售价后显示你能拿到多少"; return; }
        sum.innerHTML = v2
          ? "成交后你实收 <b>" + fmtWei(sellerNetWei(w, O)) + " DAI</b>（扣 4% 卖方手续费）· 买家付 <b>" + fmtWei(buyerPayWei(w, O)) + " DAI</b>（含 2% 买方手续费）"
          : "你拿到 <b>" + fmtWei(w) + " DAI</b>（完整标价）· 买家付 " + fmtWei(buyerPayWei(w, O)) + " DAI（含 3% 手续费）";
      }
      pi.oninput = upd; setTimeout(function () { pi.focus(); }, 300);
      document.getElementById("nm-sf-d").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        dur = Number(b.getAttribute("data-d"));
        this.querySelectorAll("button").forEach(function (x) { x.className = x === b ? "on" : ""; });
      };
      document.getElementById("nm-sf-x").onclick = function () { box.remove(); };
      function say(t) { sst.textContent = t; }
      go.onclick = function () {
        var p = pi.value.trim(), wei = parseDaiWei(p);
        if (!ok(p)) { A.errTip(v2 ? "价格格式不对或低于 0.001 DAI，请填数字（如 100）" : "价格格式不对，填数字，比如 100", go); return; }
        // 名字在挂单期间 + 30 天内不能到期，防止挂在市场里过期
        if (r.exp < Date.now() / 1000 + dur + 30 * 86400) { A.errTip("名字快到期了，先续费再挂单（或选短一点的有效期）", go); return; }
        go.disabled = true;
        notStolen(r.id).then(function () { return nftOk(NAMES, O, r.id, say); }).then(function () {
          return tx(O, SEL.oList + r.id + u256(wei) + u256(dur), say, "🔒 第 2 步：挂单 " + p + " DAI，名字存进市场合约。请在钱包确认");
        }).then(function () { say("✅ 已挂到市场"); listedDone(v, p); market(); show(v); }, function (e) { go.disabled = false; say(""); A.errTip(e.message || String(e), go); });
      };
    }
    // 傻瓜式三步：① 注册 ② 设为主名字 ③ OTC 出售（站长要求去掉「链上查询」）。每步做完都能「继续注册下一个」，并显示我注册了几个、排第几
    /* 客户已经切到别的页面时按钮不在了：不在就不绑，别报错 */
    function bindAgain() { var ab = document.getElementById("nm-again"); if (ab) ab.onclick = again; }
    function again() { // 回到第 1 步，接着注册下一个
      inp.value = ""; out.innerHTML = ""; stepTo(1);
      history.replaceState(null, "", "#/names");
      inp.scrollIntoView({ behavior: "smooth", block: "center" }); inp.focus();
    }
    function mine(box) { // 我注册了几个、排第几（.ailgns 和 .lgns 合起来算，只算付费注册）
      if (!account) return;
      regStats(account).then(function (x) {
        if (!x.n) return;
        box.innerHTML = '<div class="nm-mine">🏅 你已注册 <b>' + x.n + "</b> 个域名，排第 <b>" + x.rank + "</b> 名（共 " + x.total + " 人）" +
          (x.rank > 1 ? "，再注册 <b>" + x.gap + "</b> 个就超过第 " + (x.rank - 1) + " 名" : "，👑 你是注册王！") + "</div>";
      }, function () {});
    }
    function guide(box, v, r, fast) {
      var full = v + "." + TLD;
      var chk = call(SEL.nameOf + A.pad(account)).then(function (x) { return decStr(x) === v; }, function () { return false; });
      // fast：刚注册完，第 2 步按钮马上出来；后台查到已经是主名字再换成「完成」
      if (fast) { draw(false); chk.then(function (d) { if (d && document.body.contains(box)) draw(true); }); } else chk.then(draw);
      function draw(done) {
        if (!box || !document.body.contains(box)) return; /* 查完主名字时客户已经离开这一页：不画了 */
        if (done) {
          stepTo(3);
          box.innerHTML = '<div class="nm-guide"><p class="nm-ok">✅ 第 2 步完成：<b>' + esc(full) + '</b> 是你的主名字，你的地址在本站会显示成这个名字</p>' + (TLD === "ailgns" ? '<a class="nm-go nm-go-or" href="#/oracle">🔮 现在就能玩预言家了，去预测 →</a>' : "") + '<div id="nm-mine"></div>' +
            (OTC[TLD] ? '<button type="button" class="nm-go nm-go4" id="nm-go4">第 3 步：挂到 OTC 市场出售</button><p class="muted">想转手赚钱就挂单：你定价格，买家付 DAI 后名字自动过户（' + (isV2Otc(OTC[TLD]) ? "买家另付 2% 手续费，卖家成交扣 4%、实收 96%" : "你拿完整标价，买家另付 3% 手续费") + '）。不卖就不用做这一步。</p>' : "") +
            '<button type="button" class="nm-go nm-again" id="nm-again">➕ 继续注册下一个</button></div>';
          mine(document.getElementById("nm-mine"));
          bindAgain();
          var g4 = document.getElementById("nm-go4");
          if (g4) g4.onclick = function () {
            var sell = document.getElementById("nm-sell");
            if (sell) sell.click(); else show(v); // 刚注册完的页面没有挂单按钮，先刷新成完整页面
          };
          return;
        }
        stepTo(2);
        if (r.addr !== account) {
          if (r.owner !== account) { box.innerHTML = '<div class="nm-guide"><p class="muted">这个名字不在你当前连接的钱包里，请切换到注册它的钱包再打开。</p></div>'; return; }
          box.innerHTML = '<div class="nm-guide"><button type="button" class="nm-go" id="nm-fix">第 2 步：把名字指向我的地址</button>' +
            '<p class="muted">不花钱，只付一点 Gas。做完再点一次「设为主名字」就完成了。</p><p class="muted nm-st" id="nm-fst"></p></div>';
          var fb = document.getElementById("nm-fix"), fst = document.getElementById("nm-fst");
          fb.onclick = function () {
            fb.disabled = true;
            tx(NAMES, SEL.setAddr + r.id + A.pad(account), function (t) { fst.textContent = t; }, "🔒 把名字指向你的地址（不花钱，只付一点 Gas）。请在钱包确认")
              .then(function () { delete infoCache[TLD + ":" + v]; show(v); }, function (e) { fb.disabled = false; fst.textContent = ""; A.errTip(e.message || String(e), fb); });
          };
          return;
        }
        box.innerHTML = '<div class="nm-guide nm-pri-box"><p class="nm-pri-why">⚠️ <b>还差最后一步才能玩预言家、发站内信</b><small>注册好了，但还没设为主名字。</small></p><div id="nm-mine"></div><button type="button" class="nm-go nm-go-pri" id="nm-pri">第 2 步：设为我的主名字（免费）</button>' +
          '<p class="muted">不花钱，只付一点 Gas。设好后你的地址在本站显示为 <b>' + esc(full) + '</b>。一个钱包只有一个主名字。</p><p class="muted nm-st" id="nm-pst"></p>' +
          '<button type="button" class="nm-skip" id="nm-again">这个钱包已经有主名字了，跳过 →</button></div>';
        if (/[?&]pri=1/.test(location.hash)) setTimeout(function () { var e = document.getElementById("nm-pri"); if (e) e.scrollIntoView({ behavior: "smooth", block: "center" }); }, 200);
        mine(document.getElementById("nm-mine"));
        bindAgain();
        var b = document.getElementById("nm-pri"), pst = document.getElementById("nm-pst");
        b.onclick = function () {
          b.disabled = true; pst.textContent = "⏳ 马上弹出钱包…";
          (r.ready || Promise.resolve()).then(function () { return tx(NAMES, SEL.setPrimary + r.id, function (t) { pst.textContent = t; }, "🔒 设置主名字（不花钱，只付一点 Gas）。请在钱包确认"); })
            .then(function () { show(v); }, function (e) { b.disabled = false; pst.textContent = ""; var m = e.message || String(e);
              if (/NOT_YOURS/.test(m)) { // 合约说名字没指向你：页面上的是旧信息（刚改过指向 / 换了钱包）。重新读一遍，按新出现的按钮走（不叫客户去点「改指向地址」：那边拿的也是旧信息，会来回打转）
                if (r.ready) m = "链上还没同步好，等几秒再点一次";
                else { m = "页面上的信息和链上对不上（可能刚改过指向，或换了钱包），正在重新读取，请按下面新出现的按钮操作"; delete infoCache[TLD + ":" + v]; var seq0 = showSeq; setTimeout(function () { if (showSeq === seq0) show(v); }, 2500); } // 这 2.5 秒里客户又搜了别的名字就不换回来
              }
              A.errTip(m, b); });
        };
      }
    }
    function stepTo(n) {
      document.querySelectorAll("#nm-steps li").forEach(function (li) {
        var s = Number(li.getAttribute("data-s"));
        li.className = s < n ? "done" : s === n ? "on" : "";
      });
    }

    // 自动选币：查钱包里哪种币够付，直接帮客户选好（大爷大妈不用自己挑）；都不够就大字说明
    function autoPick(v, y, kk) {
      if (!account) return;
      var dai = yearPrice(v) * y.value, ks = PAY, tip = document.getElementById("nm-pick");
      Promise.all(ks.map(function (k) {
        return Promise.all([quote(dai, k).then(function (q) { return k === "LGNS" ? topUp(q).then(function (e) { return q + e; }) : q; }),
          W.rpcOn("anubis", "eth_call", [{ to: TOK[k].a, data: "0x70a08231" + A.pad(account) }, "latest"]).then(BigInt)]).then(function (x) { return x[1] >= x[0] * 102n / 100n; }, function () { return false; });
      })).then(function (ok) {
        if (!document.getElementById("nm-go")) return;
        var i = ok.indexOf(true), box = tip || document.createElement("p");
        box.id = "nm-pick"; box.className = "nm-pick";
        if (!tip) document.getElementById("nm-go").before(box);
        if (i < 0) { box.innerHTML = "⚠️ 你的钱包里 AiLGNS、DAI 都不够付这个名字。<b>活期 / 质押里的币不算，要先「赎回」取回钱包；或者找志愿者帮你代注册。</b>"; return; }
        if (kk.value !== ks[i]) { var pb = document.querySelector('.nm-pay button[data-k="' + ks[i] + '"]'); if (pb) pb.click(); }
        box.innerHTML = "✅ 已自动帮你选好：用你钱包里的 <b>" + ks[i] + "</b> 付款，直接点下面蓝色按钮就行";
      });
    }
    function bindBuy(v, preview) {
      var y = document.getElementById("nm-y"), st = document.getElementById("nm-st");
      var kk = document.getElementById("nm-k"), cost = document.getElementById("nm-cost");
      if (!y || !kk || !document.getElementById("nm-go")) return; /* 注册表单已经不在页面上（客户切走了） */
      var cn = document.getElementById("nm-cn");
      if (!cn) { cn = document.createElement("p"); cn.id = "nm-cn"; cn.className = "nm-cn"; document.getElementById("nm-go").before(cn); }
      y.onchange = kk.onchange = function () { // 换年数或币种：显示要付多少个币
        var dai = yearPrice(v) * y.value, k = kk.value, yy = Number(y.value), ex = new Date(); ex.setFullYear(ex.getFullYear() + yy);
        var tt = document.getElementById("nm-total");
        if (tt) tt.innerHTML = "📅 买 <b>" + (yy === 100 ? "100 年（永久）" : yy + " 年") + "</b>：" + yearPrice(v) + " DAI × " + yy + " 年 = 一共 <b>" + dai + " DAI</b> · 到期 " + date(ex / 1000) + (yy === 100 ? "" : "<small>（到期前可以续费）</small>");
        cn.className = "nm-cn" + (k === "LGNS" ? " nm-cn-warn" : "");
        cn.innerHTML = k === "LGNS" ? "⚠️ <b>用 LGNS 付要多付卖出税差，分 2 笔扣钱</b>：① 先补差价 ② 再付注册费。<b>第 1 笔扣完一定要点完第 2 笔</b>，中途别关页面。<br>👉 用 <b>DAI / AiLGNS</b> 付只扣 1 笔、不多付：" + lgnsSwitch()
          : "ℹ️ 只付<b>一次钱</b>。第一次注册钱包弹 <b>2 次</b>：① 授权（<b>不扣钱</b>）② 注册付款；<b>以后再注册只弹 1 次</b>。";
        cost.textContent = dai + " DAI";
        if (k === "DAI" || preview) return;
        quote(dai, k).then(function (q) {
          if (k !== "LGNS") return q;
          return Promise.all([topUp(q), lgnsTax()]).then(function (z) {
            // 把两笔各多少写清楚：客户以为「少了 51 个」是丢钱
            if (kk.value === k) cn.innerHTML = "⚠️ <b>用 LGNS 付要多付约 " + Math.round(Number(z[1]) / 100) + "% 卖出税差，分 2 笔扣钱</b>：<br>① 先补差价约 <b>" + fmt(z[0], 9) + "</b> LGNS → ② 再付注册费约 <b>" + fmt(q, 9) + "</b> LGNS，合计约 <b>" + fmt(q + z[0], 9) + " LGNS</b>。<br><b>第 1 笔扣完一定要点完第 2 笔</b>，中途别关页面。<br>👉 用 <b>DAI / AiLGNS</b> 付只扣 1 笔、不多付：" + lgnsSwitch();
            return q + z[0];
          });
        }).then(function (q) { if (kk.value === k) cost.textContent = "≈ " + fmt(q, TOK[k].d) + " " + k + (k === "LGNS" ? "（2 笔合计）" : ""); }, function () { cost.textContent = dai + " DAI"; });
      };
      kk.onchange();
      var forCb = document.getElementById("nm-for");
      if (forCb) forCb.onchange = function () { document.getElementById("nm-for-box").hidden = !forCb.checked; if (forCb.checked) document.getElementById("nm-to").focus(); };
      if (!preview) autoPick(v, y, kk);
      y.addEventListener("change", function () { if (!preview) autoPick(v, y, kk); });
      document.getElementById("nm-go").onclick = function () {
        if (preview) { st.textContent = "⏳ 合约还没上线，这里是预览"; return; }
        var b = this, to = "";
        if (forCb && forCb.checked) {
          to = document.getElementById("nm-to").value.trim().toLowerCase();
          if (!/^0x[0-9a-f]{40}$/.test(to)) { A.errTip("对方地址格式不对：要以 0x 开头，一共 42 位", b); return; }
          if (to === account) to = "";
          else if (!(A.sure2 || confirm)("确认帮这个地址注册吗？\n\n" + v + "." + TLD + "\n→ " + to + "\n\n地址填错了收不回来")) return;
        }
        b.disabled = true; b.textContent = "⏳ 注册中，请稍等…";
        var say = progSay(st);
        // 名字的编号是按名字算出来的，注册前就能拿到：注册一成功马上出第 2 步，不用再等读链
        var idP = call(SEL.idOf + "0000000000000000000000000000000000000000000000000000000000000020" + str(v)).then(function (x) { return word(x, 0); });
        idP.catch(function () {});
        register(v, Number(y.value), kk.value, say, to).then(function () {
          if (window.AIL && window.AIL.trackConv) window.AIL.trackConv("conv_name");
          say.done(); st.textContent = "";
          if (to) { // 帮别人注册：名字已经在对方地址上，后面的「设主名字」只能对方自己做，这里不引导
            delete infoCache[TLD + ":" + v];
            out.innerHTML = '<p class="nm-ok nm-big">✅ 代注册成功：<b>' + esc(v) + "." + TLD + '</b> 已经归 <span class="mono">' + to.slice(0, 6) + "…" + to.slice(-4) + '</span></p><p class="nm-gen" id="nm-gen"></p>' +
              '<p class="muted">对方以后转账、收款报这个名字就行。</p><button type="button" class="nm-go nm-again" id="nm-again">➕ 继续帮下一个人注册</button>';
            bindAgain();
            info1(v).then(function (r) { genesis().then(function (g) { var e = document.getElementById("nm-gen"); if (e && g[r.id]) e.textContent = "🌟 创世域名 #" + g[r.id]; }, function () {}); }, function () {});
            return;
          }
          out.innerHTML = '<p class="nm-ok nm-big">✅ 第 1 步完成：<b>' + esc(v) + "." + TLD + '</b> 注册成功，已经指向你的地址</p><p class="nm-gen" id="nm-gen"></p><div id="nm-next"><p class="muted">正在准备第 2 步…</p></div>';
          out.scrollIntoView({ behavior: "smooth", block: "start" });
          delete infoCache[TLD + ":" + v]; // 注册前查过的缓存是「还没注册」，不能用
          // 后台核对链上已经认到这个名字（个别节点会慢一两秒）；第 2 步按钮不等它，点的时候才等
          var ready = (function fresh(n) { return info1(v).then(function (r) { return (r.free || r.addr !== account) && n > 0 ? new Promise(function (ok) { setTimeout(ok, 2500); }).then(function () { return fresh(n - 1); }) : r; }); })(4).then(function (r) {
            infoCache[TLD + ":" + v] = { t: Date.now(), p: Promise.resolve(r) };
            genesis().then(function (g) { var e = document.getElementById("nm-gen"); if (e && g[r.id]) e.textContent = "🌟 你是创世域名 #" + g[r.id]; }, function () {});
            return r;
          });
          ready.catch(function () {});
          idP.then(function (id) { var nx = document.getElementById("nm-next"); if (nx) guide(nx, v, { addr: account, owner: account, id: id, ready: ready.then(function () {}, function () {}) }, true); },
            function () { ready.then(function (r) { var nx = document.getElementById("nm-next"); if (nx) guide(nx, v, r); }, function () {}); });
        }, function (e) { say.done(); b.disabled = false; b.textContent = "注册 " + v + "." + TLD; st.textContent = ""; A.errTip(e.message || String(e), b); });
      };
    }
    stepTo(1);
    // 已经连过钱包的，静默认出地址，打开自己的名字就直接显示第 2 / 3 步
    if (!account && A.wallets && A.wallets.silent) A.wallets.silent().then(function (a) { if (a && !account && alive()) gotAcct(a); }, function () {});
    show(q);
    market();
    ranks();
    ordInit();
    livePrices();
    genCard();
    // 菜单「域名 OTC」（#/names/otc）：直接切到市场标签；「求购创世域名」（#/names/want）：直达市场 → 求购意向
    if (/^#\/names\/otc(?:$|[/?#])/i.test(location.hash)) switchTab("market", true);
    if (/^#\/names\/want(?:$|[/?#])/i.test(location.hash)) {
      switchTab("market", true);
      var wantBtn = document.querySelector('#nm-side button[data-side="want"]');
      if (wantBtn) wantBtn.click();
    }
    lastHash = location.hash;
    if (back && !q) { // 原地重画：回到客户刚才那一栏（数据是现在这个账户的）
      if (curTab !== back.tab) switchTab(back.tab, true);
      if (back.tab === "mine" && mineView !== back.view) switchMineView(back.view);
    }
  }

  // 读某个合约的某种事件：从部署区块开始，每次 5000 块；读过的存在本机，下次只读新增的
  // 2026-12-15：加内存缓存 + 并发请求合并，避免同时触发多份 1MB+ 日志解析；超大日志只留内存不写 localStorage，防安卓钱包主线程卡死
  var logsMem = {}, logsPend = {};
  function logs(addr, topic, from) {
    var key = "nmlog:" + addr + ":" + topic.slice(2, 10);
    if (logsMem[key] && Date.now() - logsMem[key].t < 20000) return Promise.resolve(logsMem[key].l);
    if (logsPend[key]) return logsPend[key];
    var c = null;
    if (logsMem[key] && logsMem[key].l && logsMem[key].l.length) {
      c = { to: logsMem[key].to, l: logsMem[key].l.slice() };
    } else {
      try { c = JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { /* 无痕模式 */ }
    }
    c = c || { to: from - 1, l: [] };
    // 本地没缓存或落后很多：先拉服务器快照（一次拿到全部历史），再只从链上补最新几个块
    var snap = c.to < from + 1000 || !c.l.length ? fetch("/api/name-logs?a=" + addr + "&t=" + topic).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j && j.to > c.to) c = j; }, function () {}) : Promise.resolve();
    var p = snap.then(function () { return W.rpcOn("anubis", "eth_blockNumber", []); }).then(function (h) {
      var latest = parseInt(h, 16), ranges = [];
      for (var b = c.to + 1; b <= latest; b += 5000) ranges.push([b, Math.min(latest, b + 4999)]);
      return A.pool(ranges, 4, function (r) {
        return W.rpcOn("anubis", "eth_getLogs", [{ address: addr, fromBlock: "0x" + r[0].toString(16), toBlock: "0x" + r[1].toString(16), topics: [topic] }]);
      }).then(function (chunks) {
        chunks.forEach(function (x) { if (!x) throw new Error("读链上记录失败"); });
        [].concat.apply([], chunks).forEach(function (l) { c.l.push([parseInt(l.blockNumber, 16), l.topics, l.data]); });
        c.to = latest;
        logsMem[key] = { t: Date.now(), to: c.to, l: c.l };
        if (c.l.length <= 2000) {
          try { localStorage.setItem(key, JSON.stringify(c)); } catch (e) { /* 存不下就下次重读 */ }
        } else {
          try { localStorage.removeItem(key); } catch (e) { /* 清理旧超限缓存，防止下次冷启动从旧块号重扫 */ }
        }
        return c.l;
      });
    });
    logsPend[key] = p;
    p.then(function () { delete logsPend[key]; }, function () { delete logsPend[key]; });
    return p;
  }
  // 注册排名：.ailgns 和 .lgns 两个合约的付费注册合起来，按注册个数排（官方保留名不算）
  function regStats(me) {
    return Promise.all(["ailgns", "lgns"].map(function (t) { return logs(CONTRACTS[t], T_REG, START[t]); })).then(function (all) {
      var c = {};
      all.forEach(function (l) { l.forEach(function (x) { if (BigInt("0x" + x[2].slice(66, 130)) > 0n) { var o = "0x" + x[1][2].slice(26); c[o] = (c[o] || 0) + 1; } }); });
      var n = c[me] || 0, above = Object.keys(c).filter(function (a) { return c[a] > n; }).map(function (a) { return c[a]; });
      return { n: n, rank: above.length + 1, total: Object.keys(c).length, gap: above.length ? Math.min.apply(null, above) - n + 1 : 0 };
    });
  }
  // 创世编号：按链上顺序，每个名字第一次付费注册排一个号（官方保留名不算），前 1 万个
  var genCache = {};
  // 服务器算好的创世数据（/api/name-genesis，30 秒缓存，秒开）：{ n, day, recent, g }；拿不到就退回自己读链
  var genApi = null, genApiAt = 0;
  function genesisApi() {
    if (genApi && Date.now() - genApiAt < 15000) return genApi;
    genApiAt = Date.now();
    genApi = fetch("/api/name-genesis").then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); }).then(function (j) { if (!j || !j.g) throw new Error("bad"); return j; });
    genApi.catch(function () { genApi = null; });
    return genApi;
  }
  function genesis(t) {
    var TLD = t || window.__nmTLD || "ailgns"; // 默认当前页面的后缀
    if (!genCache[TLD] && TLD === "ailgns") genCache[TLD] = genesisApi().then(function (j) { return j.g; }, function () { delete genCache[TLD]; return genesisChain(TLD); });
    if (!genCache[TLD]) genCache[TLD] = genesisChain(TLD);
    return genCache[TLD];
  }
  function genesisChain(TLD) {
    if (!genCache[TLD]) genCache[TLD] = logs(CONTRACTS[TLD], T_REG, START[TLD]).then(function (l) {
      var g = {}, n = 0;
      l.forEach(function (x) { var id = x[1][1].slice(2); if (!g[id] && BigInt("0x" + x[2].slice(66, 130)) > 0n && n < GENESIS) g[id] = ++n; });
      return g;
    }, function (e) { delete genCache[TLD]; throw e; });
    return genCache[TLD];
  }
  // 创世域名营销卡：剩余数量实时倒计时（每 15 秒读一次链，有人注册就当场减一、弹出「刚刚又有人抢注」），全部是链上真实数字，不编
  var gcTimer = null, gcLast = -1, blockTs = {};
  // 站长自己的钱包：注册的名字不出现在「最近被抢注」里，别人搜到也不显示创世编号（只有主人自己看得到）
  var PROTECT = A.hidden || {};
  function bts(b) { // 区块时间（秒），缓存
    if (!blockTs[b]) blockTs[b] = A.brpc("eth_getBlockByNumber", ["0x" + b.toString(16), false]).then(function (x) { return parseInt(x.timestamp, 16); });
    return blockTs[b];
  }
  function ago(sec) { return sec < 60 ? "刚刚" : sec < 3600 ? Math.floor(sec / 60) + " 分钟前" : sec < 86400 ? Math.floor(sec / 3600) + " 小时前" : Math.floor(sec / 86400) + " 天前"; }
  function flip(n) { // 翻牌数字：每一位一个牌子，不足 4 位前面补 0（10,000 → 9,994）
    var s = String(n).padStart(4, "0");
    return s.split("").map(function (d, i) { return (s.length - i === 3 && i ? '<em class="gc-sep">,</em>' : "") + '<span class="gc-d">' + d + "</span>"; }).join("");
  }
  /* 站长 2026-11-21：创世 1 万个注册完了 → 这张卡改成「创世域名分红计划开启」，大数字显示「分红奖池累计金额」，钱由站长手动打进奖池钱包。
     GEN_POOL = 奖池钱包地址（和 functions/api/name-genesis.js 里的同一个，改一边必须改另一边）；空着 = 站长还没给地址，金额显示 0。
     金额 = 这个钱包在链上的 DAI 余额（Anubis 上 DAI 就是原生币）。现在还没开始往外发，余额就是累计；以后开始发了，要改成「余额 + 已发出去的」，别让数字倒着走 */
  var GEN_POOL = "0xf1a871f4f732fb2217cda4e4224d2b2d3b4aa6c2"; // 2026-11-21 在站长电脑上生成的专用钱包（登记在 lib/addresses.js「创世分红奖池」）
  function poolOf(j) {
    if (j && typeof j.pool === "number") return Promise.resolve(j.pool);
    if (!GEN_POOL) return Promise.resolve(null);
    return A.brpc("eth_getBalance", [GEN_POOL, "latest"]).then(function (x) { return Number(BigInt(x) / 10n ** 16n) / 100; }, function () { return null; });
  }
  function withPool(d, j) { return d.n < GENESIS || TLD !== "ailgns" ? d : poolOf(j).then(function (v) { d.pool = v; return d; }); }
  function gcRead() {
    if (TLD === "ailgns") return genesisApi().then(function (j) { return withPool({ n: j.n, day: j.day, recent: j.recent, newest: j.newest }, j); }, function () { return gcReadChain().then(function (d) { return withPool(d, null); }); });
    return gcReadChain();
  }
  function gcReadChain() {
    return logs(NAMES, T_REG, START[TLD]).then(function (l) {
      var seen = {}, list = [];
      l.forEach(function (x) { var id = x[1][1]; if (!seen[id] && BigInt("0x" + x[2].slice(66, 130)) > 0n && list.length < GENESIS) { seen[id] = 1; list.push(x); } });
      var last = list.filter(function (x) { return !PROTECT["0x" + x[1][2].slice(26)]; }).slice(-10).reverse(), latestBlock = l.length ? l[l.length - 1][0] : 0;
      return Promise.all([A.brpc("eth_getBlockByNumber", ["latest", false])].concat(last.map(function (x) { return bts(x[0]); }))).then(function (t) {
        var now = parseInt(t[0].timestamp, 16), head = parseInt(t[0].number, 16);
        // 近 24 小时：按最近一个注册的区块和现在的时间差估出每块秒数，再数 24 小时内的注册
        var spb = last.length && head > last[0][0] ? Math.max(0.5, (now - t[1]) / (head - last[0][0])) : 2;
        var from = head - Math.floor(86400 / spb), day = list.filter(function (x) { return x[0] >= from; }).length;
        return { n: list.length, day: day, recent: last.map(function (x, i) { var nm = ""; try { nm = decStr(x[2]); } catch (e) { /* 忽略 */ } return { nm: nm, ago: now - t[i + 1], no: list.indexOf(x) + 1 }; })
          .filter(function (r) { return r.nm && !(A.hiddenNames || {})[r.nm + "." + TLD]; }) };
      });
    });
  }
  function genCard() {
    var r0 = activeRid, box = document.getElementById("nm-genc"), liveBox = document.getElementById("nm-genc-live");
    clearInterval(gcTimer); gcLast = -1;
    if (!box || !NAMES) return;
    // 同步销毁统计到首屏核心指标卡（与 #nm-burnc 共用真实链上数据，不编造）
    var syncBurnKpi = function (nGot) {
      var bnEl = document.getElementById("gs-bn"), blEl = document.getElementById("gs-bleft");
      var kEl = document.getElementById("nmx-kpi-gen"), subEl = document.getElementById("nmx-kpi-gsub"), barEl = document.getElementById("nmx-kpi-bar");
      if (!kEl) return;
      var parseN = function (el) { var t = el ? String(el.textContent || "").replace(/[^\d]/g, "") : ""; return t ? Number(t) : null; };
      var bn = parseN(bnEl), bl = parseN(blEl);
      if (bn !== null && bl !== null && bn + bl > 0) {
        kEl.innerHTML = '<span class="nmx-mono" id="nmx-k-left"></span><em class="nmx-kpi-sep">/</em><span class="nmx-mono nmx-burn-num" id="nmx-k-burn"></span>';
        var cu = window.__nmCountUp;
        if (cu) { cu(document.getElementById("nmx-k-left"), bl, function (v) { return Math.round(v).toLocaleString("en-US"); }); cu(document.getElementById("nmx-k-burn"), bn, function (v) { return Math.round(v).toLocaleString("en-US"); }); }
        if (subEl) subEl.innerHTML = "<span>剩余 " + bl.toLocaleString("en-US") + ' 枚</span><i class="nmx-kdot"> · </i><span>已销毁 ' + bn.toLocaleString("en-US") + " 枚</span>";
        if (barEl) { barEl.hidden = false; barEl.firstChild.style.width = Math.min(100, Math.max(1.5, bn / (bn + bl) * 100)).toFixed(2) + "%"; }
      } else if (typeof nGot === "number") {
        var left0 = Math.max(0, GENESIS - nGot);
        kEl.innerHTML = '<span class="nmx-mono">' + left0.toLocaleString("en-US") + '</span>';
        if (subEl) subEl.textContent = left0 > 0 ? "限量 10,000 枚 · 已注册 " + nGot.toLocaleString("en-US") + " 枚" : "10,000 枚创世已全部铸造完毕";
      }
    };
    var bc = document.getElementById("nm-burnc");
    if (bc && A.genesisBurn && A.genesisBurn.full) {
      A.genesisBurn.full(bc);
      if (typeof MutationObserver === "function") {
        var mo = new MutationObserver(function () { if (r0 !== activeRid || (A.isCurrent && !A.isCurrent(r0))) { mo.disconnect(); return; } syncBurnKpi(); });
        mo.observe(bc, { childList: true, subtree: true, characterData: true });
      }
    }
    var myTimer = 0;
    function draw(d) {
      var b = document.getElementById("nm-genc"), lb = document.getElementById("nm-genc-live");
      if (!b || r0 !== activeRid || (A.isCurrent && !A.isCurrent(r0))) { clearInterval(myTimer); return; } // 离开了域名页
      var n = d.n, left = GENESIS - n, pct = Math.max(n / GENESIS * 100, 0.6), changed = gcLast >= 0 && n > gcLast;
      syncBurnKpi(n);
      if (typeof d.pool === "number") {
        var poolEl = document.getElementById("nmx-kpi-pool");
        if (poolEl) {
          if (!poolEl.querySelector("#nmx-k-pool")) poolEl.innerHTML = '<span class="nmx-mono" id="nmx-k-pool"></span><small>DAI</small>';
          var kp = document.getElementById("nmx-k-pool");
          if (window.__nmCountUp && kp) window.__nmCountUp(kp, d.pool, function (v) { return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); });
          else if (kp) kp.textContent = d.pool.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
      }
      if (left <= 0 && TLD === "ailgns") { // 创世卖完了：权益说明区 + 实时动态区
        var pv = typeof d.pool === "number" ? d.pool : 0;
        var psvg = function (dPath) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + dPath + "</svg>"; };
        var tile = function (ic, t, x, tag, gold) { return '<div class="gcn-t nmx-perk"><i' + (gold ? ' class="nmx-ic-gold"' : "") + ">" + psvg(ic) + '</i><div><b>' + t + (tag ? '<em>' + tag + "</em>" : "") + "</b><small>" + x + "</small></div></div>"; };
        b.innerHTML = '<section class="card gcn nmx-perks">' +
          '<div class="nmx-ch"><div><span class="nmx-eyebrow-sm">主名字权益</span><h2>设为主名字，解锁全站身份与玩法</h2></div><div class="nmx-start-px"><b class="nmx-mono">5</b><span>DAI / 年起</span></div></div>' +
          '<p class="nmx-perks-sub">一串 0x 开头的地址谁也记不住。换成一个名字，全站都认它。</p>' +
          '<div class="gcn-grid nmx-pgrid">' +
          tile('<path d="M12 20V10"/><path d="M12 10c0-4 3-6 7-6 0 4-2 7-7 7"/><path d="M12 13c0-3-2.5-5-6-5 0 3.5 2 6 6 6"/>', "玩农场要它", "要有自己注册的主名字，才能玩、才能上榜", "必需") +
          tile('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2.5"/><path d="M12 2v2M12 20v2"/>', "每日预言家的资格", "设好主名字，从预言家页注册 1 个 = 5 次预测") +
          tile('<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>', "极速预言家的票", "批量注册时，每注册 1 个域名就是 1 张票") +
          tile('<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/>', "上荣耀榜", "手里有自己注册的域名，才会出现在榜上", "", true) +
          tile('<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="2"/><path d="M6.5 16c.5-1.5 1.5-2 2.5-2s2 .5 2.5 2"/><path d="M14 10h4M14 14h3"/>', "全站显示你的名字", "账本、挂单、榜单里显示名字，不是一串地址") +
          tile('<path d="M21 12V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2"/><path d="M16 12h5v3h-5a1.5 1.5 0 0 1 0-3z"/>', "是你自己的", "名字在你钱包里，可以转给别人，也可以挂到域名市场", "", true) +
          "</div>" +
          '<p class="gcn-own nmx-own">☝️ 农场、预言家、荣耀榜<b>只认你自己注册的名字</b>。从域名市场买来的、别人转来的普通域名不算（创世域名除外）。</p>' +
          '<div class="nmx-perks-ft"><button type="button" class="gcn-go nmx-btn-gold" id="gc-go">✍️ 现在注册一个 →</button><span class="muted">注册后点进名字，选「设为我的主名字」，上面这些就都能用了。</span></div>' +
          '<p class="gcn-own nmx-own">🌟 <b>创世域名专属</b>：抢销毁债券（自动领）、LGNS 销毁自动抢、AiLGNS 销毁 0 点助手，把创世域名设成主名字才能用。<a href="#/power?tab=bond">去看看 ›</a></p>' +
          '<a class="gcn-bonus nmx-bonus" href="#/lucky"><span>🎲 幸运随机空投统一奖池（创世 ×3 签）</span><b class="nmx-mono">' + pv.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' DAI</b><em>免费一键入池 →</em></a></section>';
        if (lb) {
          var rs = d.newest && d.newest.length ? d.newest : d.recent, isNew = rs === d.newest;
          lb.innerHTML = '<section class="card nmx-livecard"><div class="gc-top"><h3>🆕 最新注册动态</h3><span class="gc-live"><i></i>链上实时</span></div>' +
            (rs && rs.length ? '<div class="gcn-recent nmx-recent' + (gcOpen ? " open" : "") + '"><small>' + (isNew ? "刚刚有人注册：" : "最后注册的几个：") + "</small><div class=\"nmx-rlist\">" +
              rs.map(function (r) { return '<a class="nmx-rchip" href="#/names/' + encodeURIComponent(r.nm + "." + TLD) + '"><b>' + esc(r.nm) + "." + TLD + '</b><em>' + ago(r.ago) + "</em></a>"; }).join("") + "</div>" +
              (rs.length > 4 ? '<button type="button" class="gc-more">' + (gcOpen ? "收起 ▴" : "展开全部 " + rs.length + " 个 ▾") + "</button>" : "") + "</div>"
              : '<p class="muted">等待最新链上注册…</p>') + "</section>";
        }
        var gg = document.getElementById("gc-go");
        if (gg) gg.onclick = function () { var i2 = document.getElementById("nm-q"); if (i2) { i2.scrollIntoView({ block: "center", behavior: "smooth" }); setTimeout(function () { try { i2.focus(); } catch (e) {} }, 350); } };
        gcLast = n;
        return;
      }
      var tier = n < 10 ? ["前 10 号", 10] : n < 100 ? ["前 100 号", 100] : n < 1000 ? ["前 1,000 号", 1000] : null;
      b.innerHTML = '<div class="gc' + (changed ? " gc-hit" : "") + '">' +
        '<div class="gc-top"><span class="gc-tag">🌟 创世域名 · 公平发射</span><span class="gc-live"><i></i>链上实时</span></div>' +
        '<div class="gc-cd"><small>.' + TLD + ' 创世域名 · 全球限量 10,000 个 · 仅剩</small><div class="gc-flip">' + flip(left) + '</div><small>售完永久没有，第 10,001 个起再也不是创世域名</small></div>' +
        '<div class="gc-bar"><i style="width:' + pct.toFixed(2) + '%"></i></div>' +
        '<div class="gc-num"><div><small>已被抢注</small><b>' + n.toLocaleString() + '</b></div><div><small>近 24 小时</small><b>+' + d.day + '</b></div><div><small>你现在注册就是</small><b class="gc-me">创世 #' + (n + 1).toLocaleString() + "</b></div></div>" +
        (tier ? '<p class="gc-hot">🏅 <b>' + tier[0] + "</b>（编号越小越稀有）只剩 <b>" + (tier[1] - n) + "</b> 个，抢完就只能拿更大的号</p>" : "") +
        (changed ? '<p class="gc-flash">⚡ 刚刚又有 <b>' + (n - gcLast) + "</b> 个创世域名被抢注，现在只剩 <b>" + left.toLocaleString() + "</b> 个</p>" : "") +
        '<ul class="gc-pts"><li>🔥 <b>限量 1 万，售完永久没有</b>：合约写死，谁都加不了</li><li>⚖️ <b>公平发射</b>：人人同价，先到先得，官方不占创世编号</li><li>🔢 <b>链上永久编号</b>：注册顺序刻在区块链上，永远改不了</li><li>💎 <b>好名字只有一个</b>：被别人注册了就是别人的，只能去市场高价买</li></ul>' +
        '<button type="button" class="gc-go" id="gc-go">⚡ 立即抢注创世 #' + (n + 1).toLocaleString() + "</button></div>";
      if (lb && d.recent && d.recent.length) {
        lb.innerHTML = '<section class="card nmx-livecard"><div class="gc-top"><h3>🆕 最近被抢注</h3><span class="gc-live"><i></i>链上实时</span></div>' +
          '<div class="gc-recent nmx-recent' + (gcOpen ? " open" : "") + '"><div class="nmx-rlist">' + d.recent.map(function (r) { return '<a class="nmx-rchip" href="#/names/' + encodeURIComponent(r.nm + "." + TLD) + '"><b>' + esc(r.nm) + "." + TLD + '</b><em>#' + r.no + " · " + ago(r.ago) + "</em></a>"; }).join("") + "</div>" +
          (d.recent.length > 4 ? '<button type="button" class="gc-more">' + (gcOpen ? "收起 ▴" : "展开全部 " + d.recent.length + " 个 ▾") + "</button>" : "") + "</div></section>";
      }
      document.getElementById("gc-go").onclick = function () { var i = document.getElementById("nm-q"); if (i) { i.scrollIntoView({ block: "center", behavior: "smooth" }); i.focus(); i.classList.remove("nm-flash"); void i.offsetWidth; i.classList.add("nm-flash"); } };
      gcLast = n;
    }
    gcRead().then(draw, function () { if (r0 !== activeRid) return; var b = document.getElementById("nm-genc"); if (b) b.innerHTML = ""; });
    myTimer = gcTimer = setInterval(function () { if (r0 !== activeRid || (A.isCurrent && !A.isCurrent(r0)) || !document.getElementById("nm-genc")) { clearInterval(myTimer); return; } if (!document.hidden) gcRead().then(draw, function () {}); }, 15000);
  }
  // 价格表：每档下面标出用 AiLGNS 付要多少个（合约 quote = DEX 实时价格）。2026-11-27 起不再列 LGNS（LGNS 付款已停用）
  function livePrices() {
    var r0 = activeRid, els = document.querySelectorAll(".nm-q");
    if (!els.length || !NAMES) return;
    quote(1, "AiLGNS").then(function (q0) {
      if (r0 !== activeRid || (A.isCurrent && !A.isCurrent(r0))) return;
      els.forEach(function (el) { var d = BigInt(el.getAttribute("data-dai")); el.innerHTML = "≈ " + fmt(q0 * d, 18) + " AiLGNS"; });
      var daiPerAil = 1e18 / Number(q0);
      var px = document.getElementById("nm-px");
      if (px) px.textContent = " 现在 1 AiLGNS ≈ " + daiPerAil.toFixed(2) + " DAI。";
      var kpx = document.getElementById("nmx-kpi-px");
      if (kpx) kpx.innerHTML = '<span class="nmx-mono">' + daiPerAil.toFixed(2) + '</span><small>DAI / AiLGNS</small>';
    }, function () {});
  }

  // 🧾 域名订单查询：按地址列出在域名市场买入 / 卖出的成交（成交 Filled + 挂单 Created 找出对方）
  var T_CREATED = "0xabeda1aaf527ebcdd00999e25c2ae410eec4a6098fe233573eb8d956dd149bff";
  // 📋 某个地址正在挂的单（.ailgns + 老的 .lgns 挂单都显示）；是自己的可以直接撤单
  // 挂单成功：一直停留的醒目弹窗（客户反馈挂完找不到单）。两个按钮：看我的挂单（高亮刚挂的）/ 去账本
  function listedDone(full, price) {
    full = String(full || "").toLowerCase(); if (!/\./.test(full)) full += "." + TLD;
    if (A.just) A.just.set("names", full);
    var box = document.createElement("div"); box.className = "modal";
    box.innerHTML = '<div class="modal-box nm-done"><div class="card-head"><h2>✅ 挂单成功！</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
      '<div class="nm-done-row"><span class="nm-done-ico">🏷</span><div><b>' + A.esc(full) + '</b><br><span class="muted">标价 ' + A.esc(String(price)) + ' DAI · 已存进市场合约，' + (/\.lgns$/i.test(full) ? "有人买下 DAI 直接到你钱包" : "成交后自动扣 4% 卖方手续费，96% DAI 秒到你钱包") + '</span></div></div>' +
      '<button type="button" class="gm-big" data-seemine>📋 查看我的挂单（刚挂的会高亮）</button>' +
      (account ? '<a class="gm-big alt" style="text-align:center;text-decoration:none" href="#/scan/' + account + '/names" data-close>📒 去账本看「域名」类订单</a>' : "") +
      '<p class="note" style="text-align:center">以后在任何页面顶部「📋 查我的订单 → 域名」都能找到它</p></div>';
    document.body.appendChild(box);
    box.addEventListener("click", function (e) {
      if (e.target.closest("[data-seemine]")) { box.remove(); if (window.__nmSwitchTab) window.__nmSwitchTab("market", true); var b = document.querySelector('#nm-side button[data-side="mine"]'); if (b) { b.click(); setTimeout(function () { var m = document.getElementById("nm-minep"); if (m) m.scrollIntoView({ behavior: "smooth", block: "start" }); }, 100); } return; }
      if (e.target === box || e.target.closest("[data-close]")) box.remove();
    });
  }
  function myOpen(a, box) {
    var r0 = activeRid;
    if (!box || !/^0x[0-9a-f]{40}$/.test(a || "")) return Promise.resolve(0);
    box.innerHTML = '<p class="muted">读取挂单中…</p>';
    return listings(true).then(function (all) {
      if (r0 !== activeRid || !document.body.contains(box)) return 0;
      var list = all.filter(function (x) { return x.maker === a; }), me = account && a === account, now2 = Date.now() / 1000;
      if (!list.length) { box.innerHTML = '<p class="muted">📋 ' + (me ? "你" : A.short(a)) + ' 现在没有在挂的单。' + (me ? '点上面「我要卖域名」就能挂。' : "") + "</p>"; return 0; }
      box.innerHTML = '<h3 class="nm-oh">📋 ' + (me ? "我的" : A.short(a) + " 的") + "挂单（" + list.length + ' 个在卖）</h3><div class="nm-otbl"><table><thead><tr><th>操作</th><th>域名</th><th>标价</th><th>实收 / 买家付</th><th>剩余时间</th></tr></thead><tbody>' +
        list.map(function (it, i) {
          var p = fmtWei(it.price), bp = fmtWei(buyerPayWei(it.price, it.O)), sn = fmtWei(sellerNetWei(it.price, it.O)), v2 = isV2Otc(it.O);
          var just = A.just && A.just.has("names", it.label + "." + it.t);
          return '<tr' + (just ? ' class="nm-just"' : '') + '><td class="nm-oact">' + (just ? '<span class="nm-justtag">🆕 刚挂的</span>' : '') + (me ? (it.expired ? "" : '<button type="button" class="act-btn nm-pinbtn" data-op="' + i + '">⭐ 置顶</button>') + '<button type="button" class="ghost act-btn" data-oc="' + i + '">' + (it.expired ? "取回" : "撤单") + '</button>' : it.expired ? "已过期" : "在卖") + '</td><td class="nm-onm"><a href="#/names/' + encodeURIComponent(it.label + "." + it.t) + '"><b>' + esc(it.label) + "." + it.t + '</b></a></td><td class="nm-opx"><b>' + p + ' DAI</b></td><td class="nm-obp">实收 <b>' + sn + '</b>' + (v2 ? '（扣 4%）' : '（旧单 0 费）') + ' · 买家付 ' + bp + '（含 ' + (v2 ? "2%" : "3%") + '）</td><td class="nm-olt">⏱ ' + (it.expired ? "已过期，点「取回」名字退回钱包" : leftT(it.expiry - now2)) + "</td></tr>";
        }).join("") + '</tbody></table></div><p class="muted nm-st" id="nm-ost"></p>';
      var st = document.getElementById("nm-ost"), say = function (t) { if (st) st.textContent = t; };
      var jr = box.querySelector("tr.nm-just"); if (jr) setTimeout(function () { jr.scrollIntoView({ behavior: "smooth", block: "center" }); }, 150);
      if (me) pinRetry(say);
      box.querySelectorAll("button[data-op]").forEach(function (b) {
        b.onclick = function () { pinIt(list[Number(b.getAttribute("data-op"))], b, say); };
      });
      box.querySelectorAll("button[data-oc]").forEach(function (b) {
        b.onclick = function () { b.disabled = true; buyIt(list[Number(b.getAttribute("data-oc"))], b, say).then(function () { say("✅ 名字已退回你的钱包"); market(); setTimeout(function () { myOpen(a, box); }, 3000); }, function (e) { b.disabled = false; say(""); A.errTip(e.message || String(e), b); }); };
      });
      return list.length;
    }).catch(function () { box.innerHTML = '<p class="muted">挂单读取失败，请稍后再试</p>'; });
  }
  // 买入成功后：订单查询自动填上自己的地址并刷新（链上记录要几秒才出来）
  function ordAfter() { var inp = document.getElementById("nm-oa"); if (!inp || !account) return; inp.value = account; logsMem = {}; setTimeout(function () { orders(account); }, 4000); }
  function ordInit() {
    var r0 = activeRid, inp = document.getElementById("nm-oa"), btn = document.getElementById("nm-ob"), card = document.getElementById("nm-ord");
    if (!inp || !btn) return;
    var loaded = false;
    function autoLoad() {
      if (loaded || !account || r0 !== activeRid || (A.isCurrent && !A.isCurrent(r0))) return;
      loaded = true;
      orders(account);
    }
    if (account) {
      inp.value = account;
      if (card && typeof IntersectionObserver === "function") {
        var io = new IntersectionObserver(function (es) {
          if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); autoLoad(); }
        }, { rootMargin: "360px" });
        io.observe(card);
      } else {
        setTimeout(autoLoad, 900);
      }
    }
    btn.onclick = function () { loaded = true; orders(inp.value.trim().toLowerCase()); };
    var to = document.getElementById("nm-toord"); if (to) to.onclick = function (e) { e.preventDefault(); if (window.__nmSwitchTab) window.__nmSwitchTab("mine", true); if (card) card.scrollIntoView({ behavior: "smooth" }); autoLoad(); };
    inp.onkeydown = function (e) { if (e.key === "Enter") btn.click(); };
  }
  function orders(a) {
    var r0 = activeRid, out = document.getElementById("nm-ol"); if (!out) return;
    a = String(a || "").trim().toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(a)) { out.innerHTML = '<p class="muted">请填正确的钱包地址（0x 开头 42 位）</p>'; return; }
    out.innerHTML = '<p class="muted">查询中…</p>';
    myOpen(a, document.getElementById("nm-olo"));
    var pad = "0x" + A.pad(a);
    var mkJobs = [];
    Object.keys(OTC_ALL).forEach(function (t) {
      OTC_ALL[t].forEach(function (O) {
        mkJobs.push(Promise.all([logs(O, T_FILL, OTC_START[O] || START[t]), logs(O, T_CREATED, OTC_START[O] || START[t])]).then(function (x) { return { t: t, O: O, fill: x[0], cr: x[1] }; }).catch(function () { return { t: t, O: O, fill: [], cr: [] }; }));
      });
    });
    Promise.all([
      Promise.all(NAME_SWEEP_ALL.map(function (sw) { return logs(sw[0], T_NAME_BOUGHT, sw[1]).catch(function () { return []; }); }))
    ].concat(mkJobs)).then(function (all) {
      if (r0 !== activeRid || !document.body.contains(out)) return;
      var swBuy = {};
      [].concat.apply([], all[0]).forEach(function (l) {
        if (l[1] && l[1].length >= 4) swBuy[("0x" + l[1][1].slice(26)).toLowerCase() + ":" + String(l[1][2]).toLowerCase()] = ("0x" + l[1][3].slice(26)).toLowerCase();
      });
      var rows = [].concat.apply([], all.slice(1).map(function (g) {
        var t = g.t, O = g.O.toLowerCase(), mk = {};
        g.cr.forEach(function (l) { mk[String(l[1][1]).toLowerCase()] = { maker: ("0x" + l[1][2].slice(26)).toLowerCase(), sell: BigInt("0x" + l[2].slice(2, 66)) === 1n }; });
        return g.fill.map(function (l) {
          var idKey = String(l[1][1]).toLowerCase(), o = mk[idKey] || {}, taker = ("0x" + l[1][2].slice(26)).toLowerCase();
          if (NAME_SWEEP_SET[taker]) taker = swBuy[O + ":" + idKey] || taker;
          var buyer = o.sell === false ? o.maker : taker, seller = o.sell === false ? taker : o.maker;
          return { t: t, b: l[0], id: parseInt(l[1][1], 16), tid: l[2].slice(2, 66), price: BigInt("0x" + l[2].slice(66, 130)), buy: buyer === a, sell: seller === a, other: buyer === a ? seller : buyer };
        }).filter(function (r) { return r.buy || r.sell; });
      })).sort(function (x, y) { return y.b - x.b; }).slice(0, 50);
      if (!rows.length) { out.innerHTML = '<p class="muted">' + A.short(a) + ' 在域名市场还没有成交记录。</p>'; return; }
      return Promise.all(rows.map(function (r) {
        return Promise.all([
          A.bcall(CONTRACTS[r.t], SEL.labelOf + r.tid).then(decStr).catch(function () { return "#" + r.id; }),
          A.brpc("eth_getBlockByNumber", ["0x" + r.b.toString(16), false]).then(function (b) { return parseInt(b.timestamp, 16); }).catch(function () { return 0; }),
        ]);
      })).then(function (info) {
        if (r0 !== activeRid || !document.body.contains(out)) return;
        var bought = 0, sold = 0;
        var html = rows.map(function (r, i) {
          var d = info[i][1] ? new Date((info[i][1] + 8 * 3600) * 1000).toISOString().slice(0, 16).replace("T", " ") : "", dai = Number(r.price / 10n ** 12n) / 1e6;
          if (r.buy) bought += dai; else sold += dai;
          return '<tr><td class="nm-ot">' + d + '</td><td class="nm-od"><b>' + esc(info[i][0]) + "." + r.t + '</b></td><td class="nm-os">' + (r.buy ? '<span class="nm-ob-b">买入</span>' : '<span class="nm-ob-s">卖出</span>') + '</td><td class="nm-op"><b>' + dai + ' DAI</b></td><td class="nm-oo">' + (r.other ? A.short(r.other) : "") + '</td><td class="nm-obk"><span class="muted">区块 ' + r.b + "</span></td></tr>";
        }).join("");
        out.innerHTML = '<details class="nm-ohist"><summary class="nm-ohist-s"><span class="nm-ohist-t">📜 成交记录<span class="nm-ohist-n">（共 ' + rows.length + ' 条）</span></span><span class="nm-ohist-tg"><span class="nm-ohist-x">展开</span><span class="nm-ohist-c">收起</span></span></summary><div class="nm-ohist-b"><p class="muted">共 ' + rows.length + " 笔 · 买入 " + Math.round(bought * 100) / 100 + " DAI · 卖出 " + Math.round(sold * 100) / 100 + ' DAI（成交价，不含手续费）</p><div class="nm-otbl nm-ftbl"><table><thead><tr><th>时间（北京）</th><th>域名</th><th>方向</th><th>成交价</th><th>对方</th><th>链上凭证</th></tr></thead><tbody>' + html + "</tbody></table></div></div></details>"; /* 成交记录默认折叠（站长 2026-12-22：购买记录下面太多了，折叠一下） */
      });
    }).catch(function () { out.innerHTML = '<p class="muted">查询失败，请稍后再试</p>'; });
  }

  // 成交排行：最贵 10 笔 + 最近 50 笔（站长 2026-11-21：近期成交都列出来；最新成交放在一个能上下滑的框里；手机上只先显示最新成交，最贵成交折叠着）
  var RANK_LAST = 50; // 最新成交列多少笔
  function ranks() {
    var r0 = activeRid, box = document.getElementById("nm-rank"), os = OTC_ALL[TLD] || [];
    if (!box || !os.length) return;
    box.innerHTML = '<p class="muted">读取中…</p>';
    Promise.all([
      Promise.all(os.map(function (O) { return logs(O, T_FILL, OTC_START[O] || START[TLD]).catch(function () { return []; }); })),
      genesis().catch(function () { return {}; })
    ]).then(function (x) {
      if (r0 !== activeRid || !document.body.contains(box)) return;
      var fills = [].concat.apply([], x[0]).map(function (l) { return { b: l[0], tid: l[2].slice(2, 66), price: BigInt("0x" + l[2].slice(66, 130)) }; }).sort(function (a, b) { return a.b - b.b; }), g = x[1];
      if (!fills.length) { box.innerHTML = '<p class="muted">还没有成交。第一笔成交会出现在这里！</p>'; return; }
      var top = fills.slice().sort(function (a, b) { return a.price > b.price ? -1 : a.price < b.price ? 1 : 0; }).slice(0, 10), last = fills.slice(-RANK_LAST).reverse(), all = top.concat(last), names = {};
      return Promise.all(all.map(function (f) { return names[f.tid] || (names[f.tid] = A.bcall(NAMES, SEL.labelOf + f.tid).then(decStr)); })).then(function (labels) {
        if (r0 !== activeRid || !document.body.contains(box)) return;
        all.forEach(function (f, i) { f.label = labels[i]; });
        var row = function (f, i) { return '<li><span>' + (i + 1) + ". <b>" + esc(f.label) + "." + TLD + "</b>" + (g[f.tid] ? ' <i class="nm-gb">🌟 创世 #' + g[f.tid] + "</i>" : "") + "</span><b>" + Number(f.price / 10n ** 12n) / 1e6 + " DAI</b></li>"; };
        var wide = !window.matchMedia || !window.matchMedia("(max-width:560px)").matches; // 电脑：两栏都摊开；手机：最贵成交折叠，点一下才展开
        box.innerHTML = '<div class="nm-rk2"><details class="nm-fx-top"' + (wide ? " open" : "") + '><summary><h3>💎 最贵成交</h3><i class="nm-fx-tg">点开看</i></summary><ol>' + top.map(row).join("") + '</ol></details>' +
          '<div class="nm-fx-new"><h3>🕒 最新成交</h3><ol class="nm-fx-sc">' + last.map(row).join("") + "</ol>" + (last.length > 10 ? '<p class="nm-fx-more">最近 ' + last.length + " 笔，往下滑看更多</p>" : "") + "</div></div>";
      });
    }).catch(function () { box.innerHTML = '<p class="muted">读取失败，请稍后再试</p>'; });
  }

  // 域名市场：读最近 200 张单里还在卖的
  // 某个地址名下现在有哪些名字（两个后缀）：读 Transfer 记录找候选，再用 ownerOf 确认还在他手里
  // 名字已注册但还不是持有人的主名字（主号）→ 提示用持有钱包连接本页设置
  function priHint(box, v, owner) {
    if (!box) return;
    call(SEL.nameOf + A.pad(owner)).then(function (x) { try { return decStr(x); } catch (e) { return ""; } }, function () { return null; }).then(function (p) {
      if (p === null || p === v || !document.body.contains(box)) return;
      box.innerHTML = '<div class="nm-mv"><b>⚠️ ' + esc(v + "." + TLD) + ' 还没设为主名字（主号）</b>' +
        (p ? "持有人现在的主名字是 <b>" + esc(p + "." + TLD) + "</b>。" : "持有人还没设置任何主名字。") +
        '<small>' + (account ? "你现在连的钱包不是它的持有人。如果这是你的名字：在钱包 App 里换成持有它的钱包 <code>" + owner.slice(0, 6) + "…" + owner.slice(-4) + "</code>，换好后重新搜一下这个名字（或刷新本页），就会出现「设为我的主名字」按钮（不花钱，只付一点 Gas）。" : "如果这是你的名字：点上面的「👛 连接持有它的钱包」（用持有它的钱包 <code>" + owner.slice(0, 6) + "…" + owner.slice(-4) + "</code> 连接），就会出现「设为我的主名字」按钮（不花钱，只付一点 Gas）。") + '</small></div>';
    });
  }
  // 付款注册记录：按这个钱包付过的注册费查（帮别人注册的、注册后转走的都能查到），并标出哪些还没设主名字
  function paidRec(a, o, self) {
    var d = document.createElement("div"); d.className = "nm-mv nm-paid"; d.innerHTML = "<b>📜 付款注册记录</b><small>查询中…</small>"; o.appendChild(d);
    var sh = function (x) { return x ? x.slice(0, 6) + "…" + x.slice(-4) : "?"; };
    // 🚑 2026-12-22：以前接口一直不回，这里就永远停在「查询中…」。现在最多等 15 秒，超时 / 失败都给出提示和「重新查询」按钮
    var fail = function (msg) {
      if (!document.body.contains(d)) return;
      d.innerHTML = "<b>📜 付款注册记录</b><small>" + msg + '</small> <button type="button" class="nm-paid-retry">🔄 重新查询</button>';
      var b = d.querySelector(".nm-paid-retry"); if (b) b.onclick = function () { d.innerHTML = "<b>📜 付款注册记录</b><small>查询中…</small>"; load(); };
    };
    var load = function () {
    var ac = typeof AbortController !== "undefined" ? new AbortController() : null, timedOut = false;
    var tm = setTimeout(function () { timedOut = true; if (ac) ac.abort(); else fail("查询超时，请点「重新查询」再试一次"); }, 15000);
    fetch("/api/name-paid?a=" + a, ac ? { signal: ac.signal } : undefined).then(function (r) { return r.json(); }).then(function (j) {
      clearTimeout(tm);
      if (!document.body.contains(d)) return;
      if (j.error || !Array.isArray(j.list)) { fail(esc(j.error || "查询失败，请稍后再试")); return; }
      var RN = (j.list || []).filter(function (x) { return x.kind === "renew" && x.owner !== a; }), L = (j.list || []).filter(function (x) { return x.kind === "reg"; });
      var rnHtml = RN.length ? '<div class="nm-pr"><em>⚠️ 这个钱包还付过 ' + RN.length + " 次「续费」，续的是别人的名字（钱付了，名字还是原主人的）：</em>" + RN.map(function (x) { return " " + esc(x.label + "." + x.t) + "（持有人 <code>" + sh(x.owner) + "</code>）"; }).join("，") + "</div>" : "";
      if (j.error) { d.innerHTML = "<b>📜 付款注册记录</b><small>" + esc(j.error) + "</small>"; return; }
      if (!L.length) { d.innerHTML = "<b>📜 付款注册记录</b>" + rnHtml + "<small>这个钱包没有付款<b>注册</b>过域名。如果你确定注册过，请换成当时付款的钱包地址再查。</small>"; return; }
      var bad = 0;
      d.innerHTML = "<b>📜 这个钱包付款注册过 " + L.length + " 个域名</b>" + L.map(function (x) {
        var full = x.label + "." + x.t, here = x.owner === a, pri = x.primary === x.label, st;
        var onMk = x.owner && isOtcAddr(x.t, x.owner);
        if (onMk) return '<div class="nm-pr"><a href="#/names/' + encodeURIComponent(full) + '">' + esc(full) + "</a> <span>🛒 正在域名市场出售（托管在市场合约）</span></div>";
        if (String(x.owner || "").toLowerCase() === "0x000000000000000000000000000000000000dead") return '<div class="nm-pr"><a href="#/names/' + encodeURIComponent(full) + '">' + esc(full) + "</a> <span>🔥 已销毁（转进黑洞地址，永久消失）</span></div>"; /* 烧掉的名字：不提「转走了」「未设主名字」，免得看不懂（站长 2026-11-14 截图） */
        if (!x.owner) st = "⚪ 已过期或已释放";
        else if (!here) st = "📦 现在在 <code>" + sh(x.owner) + "</code>" + (x.to !== a ? "（注册时就是给这个地址的）" : "（注册后转走了）");
        else st = "✅ 在这个钱包";
        if (x.owner && !pri) { bad++; st += " · <em>⚠️ 未设主名字</em>"; }
        return '<div class="nm-pr"><a href="#/names/' + encodeURIComponent(full) + '">' + esc(full) + "</a> <span>" + st + "</span></div>";
      }).join("") + rnHtml + (bad ? "<small>⚠️ 标「未设主名字」的：用它<b>现在所在的钱包</b>连接本站，点进名字按「设为我的主名字」（不花钱，只付一点 Gas）。一个钱包只能有一个主名字。</small>" : "");
    }, function () { clearTimeout(tm); fail(timedOut ? "查询超时，请点「重新查询」再试一次" : "查询失败，请稍后再试"); });
    };
    load();
  }
  var movedOf = {}; // 曾经进过这个钱包、现在已经不在的名字（转走了 / 卖掉了）
  function ownedList(a) {
    // 🚀 先走服务端索引 /api/name-owned（站长 2026-11-09：查询超过 5 秒）：日志快照算好的，1 秒内出；接口挂了再退回老办法扫链
    return fetch("/api/name-owned?a=" + a).then(function (r) { if (!r.ok) throw new Error("api"); return r.json(); }).then(function (j) {
      if (!j || !Array.isArray(j.list)) throw new Error("api");
      movedOf[a] = (j.moved || []).map(function (x) { return { t: "ailgns", label: x.label, to: x.to }; });
      return j.list.map(function (x) { return { t: "ailgns", id: x.id, label: x.label, exp: x.exp || 0, no: x.no || 0, gk: j.gk ? 1 : 0 }; });
    }).catch(function () { return ownedListChain(a); });
  }
  function ownedSingleTldChain(t, a) {
    var C = CONTRACTS[t];
    if (!C) return Promise.resolve([]);
    var pad = "0x" + A.pad(a);
    function on(d) { return A.bcall(C, d); }
    return logs(C, T_XFER, START[t]).then(function (l) {
      var ids = {}; l.forEach(function (x) { if (x[1][2] === pad) ids[x[1][3]] = 1; });
      return Promise.all(Object.keys(ids).map(function (id) {
        var h = id.slice(2);
        return on(SEL.ownerOf + h).then(function (w) {
          var cur = addrOf(w);
          if (cur !== a) return null;
          return Promise.all([on(SEL.labelOf + h), on(SEL.expires + h), genesis(t).catch(function () { return {}; })]).then(function (x) {
            return { t: t, id: h, label: decStr(x[0]), exp: Number(BigInt("0x" + word(x[1], 0))), no: x[2][h] || 0, gk: 0 };
          });
        }, function () { return null; });
      }));
    }).then(function (xs) { return xs.filter(function (x) { return x && x.label; }); }, function () { return []; });
  }
  function ownedListAll(a) {
    var ailP = ownedList(a);
    var lgnsP = W.rpcOn("anubis", "eth_call", [{ to: CONTRACTS.lgns, data: "0x70a08231" + A.pad(a) }, "latest"])
      .then(function (r) { return BigInt(r || "0x0") > 0n ? ownedSingleTldChain("lgns", a) : []; }, function () { return []; });
    return Promise.all([ailP, lgnsP]).then(function (res) {
      var seen = {}, out = [];
      (res[0] || []).concat(res[1] || []).forEach(function (x) {
        if (!x || !x.id) return;
        var k = x.t + ":" + String(x.id).toLowerCase();
        if (!seen[k]) { seen[k] = 1; out.push(x); }
      });
      return out;
    });
  }
  function ownedListChain(a) {
    movedOf[a] = [];
    var pad = "0x" + A.pad(a), tlds = Object.keys(CONTRACTS);
    tlds.forEach(function (t) { delete genCache[t]; }); // 创世编号重新读（增量，很快），刚注册的名字也能拿到编号
    return Promise.all(tlds.map(function (t) {
      var C = CONTRACTS[t];
      function on(d) { return A.bcall(C, d); } // 攒批读：名字多的钱包也只发几次请求
      return logs(C, T_XFER, START[t]).then(function (l) {
        var ids = {}; l.forEach(function (x) { if (x[1][2] === pad) ids[x[1][3]] = 1; });
        return Promise.all(Object.keys(ids).map(function (id) {
          var h = id.slice(2);
          return on(SEL.ownerOf + h).then(function (w) {
            var cur = addrOf(w);
            if (cur !== a) { return on(SEL.labelOf + h).then(function (l) { (movedOf[a] = movedOf[a] || []).push({ t: t, label: decStr(l), to: cur }); return null; }, function () { return null; }); }
            return Promise.all([on(SEL.labelOf + h), on(SEL.expires + h), genesis(t)]).then(function (x) {
              return { t: t, id: h, label: decStr(x[0]), exp: Number(BigInt("0x" + word(x[1], 0))), no: x[2][h] || 0 };
            });
          }, function () { return null; });
        }));
      });
    })).then(function (all) { return [].concat.apply([], all).filter(function (x) { return x && x.label; }); });
  }
  function leftT(sec) {
    if (sec <= 0) return "已过期";
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    return d ? d + " 天 " + h + " 小时" : h ? h + " 小时 " + m + " 分" : m + " 分钟";
  }
  // 「我要卖域名」面板：和 AiLGNS OTC 一样，先直接显示挂单表单，不弹钱包；点「发布挂单」时才连钱包、核对名字是不是你的
  function sellPanel() {
    var box = document.getElementById("nm-sp"); if (!box) return;
    var DURS = [[86400, "1 天"], [3 * 86400, "3 天"], [7 * 86400, "7 天"], [15 * 86400, "15 天"], [30 * 86400, "30 天"]], dur = 30 * 86400; // 站长 2026-11-09：默认挂满 30 天（合约上限），别让名字静悄悄下架
    var pre = ""; try { pre = sessionStorage.getItem("nm:sellpick") || ""; sessionStorage.removeItem("nm:sellpick"); } catch (x) { /* 忽略 */ }
    box.innerHTML = '<div class="form-grid"><label>要卖的域名<input id="nm-sp-n" list="nm-sp-dl" placeholder="例如 发财.ailgns" autocomplete="off" autocapitalize="none" spellcheck="false" value="' + esc(pre) + '"><datalist id="nm-sp-dl"></datalist></label>' +
      '<label>售价（DAI）<input id="nm-sp-p" inputmode="decimal" placeholder="例如 100"></label></div>' +
      '<div class="nm-sp-mine" id="nm-sp-mine"></div><p class="note" id="nm-sp-vol"></p>' +
      '<div class="dur"><span class="dur-t">有效期 <small class="muted">到期没卖掉，名字自动退回</small></span><div class="dur-opts" id="nm-sp-d">' + DURS.map(function (d) { return '<button type="button" data-d="' + d[0] + '"' + (d[0] === dur ? ' class="on"' : "") + ">" + d[1] + "</button>"; }).join("") + "</div></div>" +
      '<p class="note" id="nm-sp-sum">填好售价后显示你能拿到多少</p>' +
      '<div id="nm-sp-safe">' + mktSafeCard("ailgns") + '</div>' +
      '<button id="nm-sp-go" style="padding:12px 22px">发布挂单</button><p class="note" id="nm-sp-st">点「发布挂单」时才会连接钱包；名字先存进托管合约，成交前随时可撤</p>';
    var ni = document.getElementById("nm-sp-n"), pi = document.getElementById("nm-sp-p"), sum = document.getElementById("nm-sp-sum"), sst = document.getElementById("nm-sp-st"), go = document.getElementById("nm-sp-go"), safeBox = document.getElementById("nm-sp-safe"), safeTld = "ailgns";
    function curSellTld() { return /\.lgns$/i.test((ni.value || "").trim()) ? "lgns" : "ailgns"; }
    function updSum() {
      var t = curSellTld(), O = OTC[t], v2 = isV2Otc(O), p = pi.value.trim(), w = parseDaiWei(p);
      if (v2 ? w < V2_MIN_PRICE_WEI : w <= 0n) { sum.textContent = v2 && w > 0n ? "最低挂单价 0.001 DAI" : "填好售价后显示你能拿到多少"; return; }
      sum.innerHTML = v2
        ? "成交后你实收 <b>" + fmtWei(sellerNetWei(w, O)) + " DAI</b>（扣 4% 卖方手续费）· 买家付 <b>" + fmtWei(buyerPayWei(w, O)) + " DAI</b>（含 2% 买方手续费）"
        : "你拿到 <b>" + fmtWei(w) + " DAI</b>（完整标价，卖家 0 手续费）· 买家付 " + fmtWei(buyerPayWei(w, O)) + " DAI（含 3%）";
    }
    function syncSafe() {
      var nt = curSellTld();
      if (nt !== safeTld && safeBox) { safeTld = nt; safeBox.innerHTML = mktSafeCard(nt); }
      updSum();
    }
    ni.oninput = syncSafe;
    syncSafe();
    try { var pp = sessionStorage.getItem("nm:sellprice"); sessionStorage.removeItem("nm:sellprice"); if (pp) { pi.value = pp; setTimeout(function () { updSum(); }, 0); } } catch (x) { /* 忽略 */ }
    if (account) otcVols([account]).then(function (v) { var e = document.getElementById("nm-sp-vol"), vol = v[account] || 0; if (e) e.innerHTML = "📊 你的 OTC 累计成交：<b>" + A.fmt(vol, 2) + " DAI</b>" + (vol ? "，挂单会排在成交比你少的卖家前面" : "（还没有，挂单排在有成交的卖家后面）") + ' · <a href="#/names/otc">排名规则</a>'; });
    // 已经连过钱包的：把名下的域名列成按钮，点一下就填好（不弹钱包）
    if (account) ownedList(account).then(function (list) {
      var m = document.getElementById("nm-sp-mine"); if (!m || !list.length) return;
      list.sort(function (x, y) { return (x.no || 1e9) - (y.no || 1e9); });
      var dl = document.getElementById("nm-sp-dl"); if (dl) dl.innerHTML = list.map(function (x) { return '<option value="' + esc(x.label + "." + x.t) + '">'; }).join("");
      m.innerHTML = '<small class="muted">你的域名：</small>' + list.map(function (x) { return '<button type="button" data-n="' + esc(x.label + "." + x.t) + '">' + esc(x.label) + "." + x.t + (x.no ? " 🌟#" + x.no : "") + "</button>"; }).join("");
      m.onclick = function (e) { var b = e.target.closest("button[data-n]"); if (!b) return; ni.value = b.getAttribute("data-n"); syncSafe(); m.querySelectorAll("button").forEach(function (y) { y.className = y === b ? "on" : ""; }); pi.focus(); };
    }, function () {});
    pi.oninput = updSum;
    document.getElementById("nm-sp-d").onclick = function (e) { var b = e.target.closest("button"); if (!b) return; dur = Number(b.getAttribute("data-d")); this.querySelectorAll("button").forEach(function (x) { x.className = x === b ? "on" : ""; }); };
    function say(t) { sst.textContent = t; }
    go.onclick = function () {
      var raw = ni.value.trim().toLowerCase(), p = pi.value.trim(), m = raw.match(/^(.+?)(?:\.(ailgns|lgns))?$/), label = m && m[1], t = (m && m[2]) || "ailgns";
      if (!label) { A.errTip("请填要卖的域名，比如 发财.ailgns", go); return; }
      var O = OTC[t], C = CONTRACTS[t], v2 = isV2Otc(O), wei = parseDaiWei(p);
      if (!O) { A.errTip("." + t + " 市场还没开放", go); return; }
      if (v2 ? wei < V2_MIN_PRICE_WEI : wei <= 0n) { A.errTip(v2 ? "价格格式不对或低于 0.001 DAI，请填数字（如 100）" : "价格格式不对，填数字，比如 100", go); return; }
      function on(d) { return W.rpcOn("anubis", "eth_call", [{ to: C, data: d }, "latest"]); }
      var id;
      go.disabled = true;
      connect().then(function () {
        return on(SEL.idOf + "0000000000000000000000000000000000000000000000000000000000000020" + str(label));
      }).then(function (r) {
        id = word(r, 0);
        return Promise.all([on(SEL.ownerOf + id).then(addrOf, function () { return ""; }), on(SEL.expires + id)]);
      }).then(function (x) {
        if (x[0] !== account) throw new Error(isOtcAddr(t, x[0]) ? label + "." + t + " 已经在市场里挂着了" : label + "." + t + " 不在你当前连接的钱包里，请换成注册它的钱包");
        if (Number(BigInt("0x" + word(x[1], 0))) < Date.now() / 1000 + dur + 30 * 86400) throw new Error("这个名字快到期了，先续费再挂单（或选短一点的有效期）");
        return notStolen(id).then(function () { return nftOk(C, O, id, say); });
      }).then(function () {
        return tx(O, SEL.oList + id + u256(wei) + u256(dur), say, "🔒 第 2 步：挂单 " + p + " DAI，名字存进市场合约。请在钱包确认");
      }).then(function () {
        say("✅ 已挂到市场"); go.disabled = false; ni.value = ""; pi.value = "";
        listedDone(label + "." + t, p); market();
      }, function (e) { go.disabled = false; say(""); A.errTip(e.message || String(e), go); });
    };
  }
  // 📢 求购意向（不上链、不锁钱）：买家留「想要哪个名字、出多少」，出价高的排前面；名字主人按这个价挂单，买家再去买入
  function wantPanel() {
    var box = document.getElementById("nm-wp"); if (!box) return;
    // 批量求购（2026-12-22 站长拍板）：求购意向只收「任意创世域名」，可以一次求购 1～50 枚；「指定某个名字」入口去掉，老的指定名字求购在列表里照常显示
    box.innerHTML = '<p class="nm-w-kind"><b class="nm-wk-any">💎 任意创世域名</b></p>' +
      '<div class="form-grid"><label>出价（DAI / 枚）<input id="nm-w-p" inputmode="decimal" placeholder="例如 500"></label>' +
      '<label>求购数量（枚）<input id="nm-w-q" inputmode="numeric" value="1" autocomplete="off"></label>' +
      '</div><div class="nm-wq" id="nm-w-qp"><small class="muted">快捷数量</small>' + [1, 5, 10, 20].map(function (q) { return '<button type="button" data-q="' + q + '"' + (q === 1 ? ' class="on"' : "") + ">" + q + "</button>"; }).join("") + "</div>" +
      '<p class="note nm-w-sum" id="nm-w-sum"></p>' +
      '<button id="nm-w-go" style="padding:12px 22px;margin-top:10px">📢 签名发布求购</button>' +
      '<p class="note" id="nm-w-tip"><span>填单价和数量：谁手里有创世域名、愿意按这个价卖，就会挂单给你，你再点「买入」。</span><b>签名不扣钱、不花 Gas</b>，随时能撤；钱包里 DAI 要够「单价 × 数量 + 2% 手续费」。</p><p class="note" id="nm-w-st"></p><div id="nm-w-list"><p class="muted">读取中…</p></div>';
    var go = document.getElementById("nm-w-go"), wst = document.getElementById("nm-w-st"), pi = document.getElementById("nm-w-p"), qi = document.getElementById("nm-w-q"), qp = document.getElementById("nm-w-qp"), sum = document.getElementById("nm-w-sum");
    function qtyNow() { var v = qi.value.trim(); return /^\d+$/.test(v) ? Number(v) : NaN; }
    function sumSet() {
      var p = Math.round(Number(pi.value.trim()) * 100) / 100, q = qtyNow();
      qp.querySelectorAll("button[data-q]").forEach(function (b) { b.classList.toggle("on", Number(b.getAttribute("data-q")) === q); });
      sum.innerHTML = p >= 1 && q >= 1 && q <= QMAX ? "需校验余额：单价 " + p + " × " + q + " 枚 + 2% 手续费 = <b>" + (Math.ceil(p * q * 1.02 * 100) / 100) + " DAI</b>" : "";
    }
    pi.oninput = sumSet; qi.oninput = sumSet;
    qp.onclick = function (e) { var b = e.target.closest("button[data-q]"); if (!b) return; qi.value = b.getAttribute("data-q"); sumSet(); };
    go.onclick = function () {
      var raw = WANT_ANY, p = Math.round(Number(pi.value.trim()) * 100) / 100, q = qtyNow(), day = bjDay();
      if (!(p >= 1)) { A.errTip("出价至少 1 DAI", go); return; }
      if (!(q >= 1 && q <= QMAX)) { A.errTip("求购数量要是 1 到 " + QMAX + " 之间的整数", go); return; }
      go.disabled = true; wst.textContent = "";
      // 任意创世域名：没有具体名字，不用查「有没有人注册」
      Promise.resolve().then(function () {
        wst.textContent = "请在钱包确认连接…";
        return (eth ? Promise.resolve() : connect()).then(function () {
          wst.textContent = "检查钱包里的 DAI…";
          return W.rpcOn("anubis", "eth_call", [{ to: DAI, data: "0x70a08231" + account.slice(2).padStart(64, "0") }, "latest"]);
        }).then(function (r) {
          var have = Number(BigInt(r) / 10n ** 14n) / 1e4, want = Math.ceil(p * q * 1.02 * 100) / 100;
          if (have < want) throw new Error("钱包里 DAI 不够：" + (q > 1 ? "单价 " + p + " × " + q + " 枚" : "出价 " + p) + " + 2% 手续费 = " + want + " DAI，你现在只有 " + have + " DAI（活期/质押里的不算）");
          bigTip("签名");
          wst.textContent = "请在钱包里签名（只是签名，不扣钱、不花 Gas）…";
          return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(wantText(raw, p, account, day, q)), account] });
        }).then(function (sig) {
          bigTip(""); wst.textContent = "正在发布…";
          return fetch("/api/name-want", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: raw, price: p, qty: q, by: account, day: day, sig: sig }) }).then(function (x) { return x.json(); });
        }).then(function (j) {
          go.disabled = false;
          if (j.error) throw new Error(j.error);
          wst.textContent = "✅ 已发布，有创世域名的人看到会按你的价格挂单。记得常回来看看";
          loadWants();
        });
      }).catch(function (e) { bigTip(""); go.disabled = false; wst.textContent = ""; A.errTip((e && e.message) || "发布失败，请稍后再试", go); });
    };
    loadWants();
  }
  // 签名文字必须和 functions/api/name-want.js 里一字不差
  var WANT_ANY = "任意一枚创世域名", QMAX = 50; // 站长 2026-11-21：求购意向简单点，默认「求购任意一枚创世域名」，只填一个价格。WANT_ANY 和服务器的 ANY 一字不差
  // 数量 1 枚沿用旧签名文字（老页面、老数据兼容）；批量（2 枚以上）多一行「数量：N 枚」
  function wantText(name, price, by, day, qty) { return "AiLGNS 域名求购\n我想用 " + price + " DAI 买 " + name + (qty > 1 ? "\n数量：" + qty + " 枚" : "") + "\n出价地址：" + by + "\n日期：" + day; }
  function cancelText(id, by, day) { return "AiLGNS 域名求购撤单\n撤销求购 " + id + "\n出价地址：" + by + "\n日期：" + day; }
  function bjDay() { return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); }
  function utf8hex(str) { var b = unescape(encodeURIComponent(str)), h = "0x"; for (var i = 0; i < b.length; i++) h += b.charCodeAt(i).toString(16).padStart(2, "0"); return h; }
  function loadWants() {
    fetch("/api/name-want", { cache: "no-store" }).then(function (x) { return x.json(); }).then(function (j) { drawWants(j.list || []); }, function () { var el = document.getElementById("nm-w-list"); if (el) el.innerHTML = '<p class="muted">读取失败，请稍后再试</p>'; });
  }
  function drawWants(list) {
    var el = document.getElementById("nm-w-list"); if (!el) return;
    if (!list.length) { el.innerHTML = '<p class="muted">还没有求购意向，第一个出价吧</p>'; return; }
    list = list.slice().sort(function (a, b) { return b.price - a.price || a.at - b.at; });
    Promise.all([listings().then(function (ls) { return ls; }, function () { return []; }), genesis("ailgns").then(function (m) { return m || {}; }, function () { return {}; })]).then(function (r) {
      var ls = r[0], gm = r[1];
      var sale = {}, gsale = []; ls.forEach(function (x) { if (x.expired) return; sale[x.label + "." + x.t] = x; if (x.t === "ailgns" && gm[x.tid] > 0) gsale.push(x); });
      gsale.sort(function (a, b) { return a.price < b.price ? -1 : a.price > b.price ? 1 : 0; });
      function px(it) { return Number(it.price / 10n ** 12n) / 1e6; }
      function qtyOf(w) { var q = Number(w.qty); return w.name === WANT_ANY && q >= 1 && q <= QMAX && q === Math.floor(q) ? q : 1; }
      // 「任意一枚创世域名」的求购：在卖的创世域名里最便宜、又不超过出价的那一个，算「已有人按这个价挂单」
      function saleOf(w) { if (w.name !== WANT_ANY) return sale[w.name]; var c = gsale[0]; return c && px(c) <= w.price ? c : null; }
      // 批量求购：不超过单价的在卖创世域名，从便宜到贵，最多列到求购数量
      var multi = {};
      function salesFor(w) { return gsale.filter(function (c) { return px(c) <= w.price; }).slice(0, qtyOf(w)); }
      var now = Date.now();
      el.innerHTML = '<div class="tbl-wrap"><table class="cards book nm-wt"><thead><tr><th class="l">操作</th><th class="l">想要的域名</th><th>出价 DAI</th><th class="l">出价人</th><th>时间</th></tr></thead><tbody>' + list.map(function (w, i) {
        var it = saleOf(w), any = w.name === WANT_ANY, q = qtyOf(w), mine = account && w.by === account, act, priceCell = "<b>" + w.price + "</b>";
        if (q > 1) {
          var ms = salesFor(w); multi[i] = ms;
          priceCell += '<small class="nm-w-tot">× ' + q + " 枚 = " + Math.round(w.price * q * 100) / 100 + "</small>";
          act = mine ? '<button type="button" class="act-btn" data-wc="' + i + '">撤单</button>' : "";
          if (ms.length && (!mine || ms.some(function (x) { return x.maker === account; }))) {
            act += '<div class="nm-wbuys">' + ms.map(function (x, k) { return '<button type="button" class="act-btn btn-buy" data-wm="' + i + ":" + k + '">' + esc(x.label + "." + x.t) + " " + px(x) + " · 买入</button>"; }).join("") + "</div>";
          }
          if (!mine) act += '<button type="button" class="act-btn btn-sell" data-ws="' + i + '">我有创世域名，按这个价卖</button>';
        } else {
          act = mine ? '<button type="button" class="act-btn" data-wc="' + i + '">撤单</button>'
            : it ? '<button type="button" class="act-btn btn-buy" data-wb="' + i + '">' + (any ? esc(it.label + "." + it.t) + " " : "已挂单 ") + px(it) + " · 买入</button>"
            : '<button type="button" class="act-btn btn-sell" data-ws="' + i + '">' + (any ? "我有创世域名，按这个价卖" : "我是主人，按这个价卖") + "</button>";
        }
        var nm = any && q > 1 ? "任意创世域名 × " + q + " 枚" : w.name;
        return '<tr' + (w.ok === false ? ' class="nm-wdim"' : "") + '><td class="act">' + act + '</td><td data-l="想要的域名" class="l"><b' + (any ? ' class="nm-wk-any"' : "") + ">" + (any ? "💎 " : "") + esc(nm) + '</b></td><td data-l="出价 DAI" class="price">' + priceCell + "</td>" +
          '<td data-l="出价人" class="l mono">' + (A.nameTag ? A.nameTag(w.by) : A.short(w.by)) + (w.ok === false ? ' <span class="nm-wbad">余额不足</span>' : ' <span class="nm-wok">✅ 余额已验证</span>') + '</td><td data-l="时间">' + ago((now - w.at) / 1000) + "</td></tr>";
      }).join("") + '</tbody></table></div><p class="muted nm-st" id="nm-w-st2"></p>';
      var st2 = document.getElementById("nm-w-st2");
      el.querySelectorAll("button[data-ws]").forEach(function (b) {
        b.onclick = function () {
          var w = list[Number(b.getAttribute("data-ws"))];
          try { if (w.name !== WANT_ANY) sessionStorage.setItem("nm:sellpick", w.name); sessionStorage.setItem("nm:sellprice", String(w.price)); } catch (x) { /* 忽略 */ }
          var sg = document.getElementById("nm-sellgo"); sg.click(); sg.scrollIntoView({ behavior: "smooth", block: "start" });
        };
      });
      el.querySelectorAll("button[data-wc]").forEach(function (b) {
        b.onclick = function () {
          var w = list[Number(b.getAttribute("data-wc"))], day = bjDay();
          b.disabled = true; st2.textContent = "请在钱包里签名撤单（不扣钱、不花 Gas）…";
          (eth ? Promise.resolve() : connect()).then(function () {
            if (account !== w.by) throw new Error("请切换到出价的钱包 " + A.short(w.by));
            return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(cancelText(w.id, account, day)), account] });
          }).then(function (sig) {
            return fetch("/api/name-want", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel", id: w.id, by: account, day: day, sig: sig }) }).then(function (x) { return x.json(); });
          }).then(function (j) { if (j.error) throw new Error(j.error); st2.textContent = "✅ 已撤单"; loadWants(); }, function (e) { b.disabled = false; st2.textContent = ""; A.errTip(e.message || String(e), b); });
        };
      });
      el.querySelectorAll("button[data-wb]").forEach(function (b) {
        b.onclick = function () {
          var it = saleOf(list[Number(b.getAttribute("data-wb"))]);
          buyIt(it, b, function (t) { st2.textContent = t; }).then(function () { st2.textContent = "✅ 成功"; market(); wantPanel(); ordAfter(); }, function (e) { st2.textContent = ""; A.errTip(e.message || String(e), b); });
        };
      });
      el.querySelectorAll("button[data-wm]").forEach(function (b) {
        b.onclick = function () {
          var a = b.getAttribute("data-wm").split(":"), it = (multi[Number(a[0])] || [])[Number(a[1])]; if (!it) return;
          buyIt(it, b, function (t) { st2.textContent = t; }).then(function () { st2.textContent = "✅ 成功"; market(); wantPanel(); ordAfter(); }, function (e) { st2.textContent = ""; A.errTip(e.message || String(e), b); });
        };
      });
    });
  }

  var lsP = null, lsAt = 0;
  /* ⚠️ 被盗域名名单（站长 2026-11-24）：服务器给（/api/name-stolen，5 分钟内复用）。读不到就当没有，不挡正常客户；市场接口那头本来就滤过一遍 */
  var stolenSet = null, stolenAt = 0, STOLEN_MSG = "这个域名已被原主人报失（涉嫌被盗），本站不支持挂单出售。有疑问请提工单。";
  function stolenList() {
    if (stolenSet && Date.now() - stolenAt < 300000) return Promise.resolve(stolenSet);
    return fetch("/api/name-stolen").then(function (r) { return r.json(); }).then(function (j) { var s = {}; (j.list || []).forEach(function (x) { s[String(x).toLowerCase()] = 1; }); stolenSet = s; stolenAt = Date.now(); return s; }).catch(function () { return stolenSet || {}; });
  }
  function tidKey(id) { return String(id || "").toLowerCase().replace(/^0x/, ""); }
  function notStolen(id) { return stolenList().then(function (s) { if (s[tidKey(id)]) throw new Error(STOLEN_MSG); }); }
  var lsPend = null, lsPendAt = 0;
  function listings(fresh) { // 两个市场里所有在卖的名字（15 秒内复用；1.5 秒内并发复用同一请求防连点重复拉）
    if (lsPend && Date.now() - lsPendAt < 1500) return lsPend;
    if (lsP && !fresh && Date.now() - lsAt < 15000) return lsP;
    var again = !!lsP; lsAt = lsPendAt = Date.now();
    var tlds = Object.keys(OTC).filter(function (t) { return OTC[t]; });
    // 先用服务器批量读好的列表（一次请求）；服务器出问题再退回自己逐个读链
    lsP = fetch("/api/name-market" + (fresh && again ? "?f=1" : "")).then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); }).then(function (j) {
      if (!j.list) throw new Error("bad");
      return j.list.map(function (it) { it.price = BigInt(it.price); return it; });
    }).catch(function () { return slowListings(tlds); })
      .then(function (l) { var F = A.FLAG || {}; return stolenList().then(function (S) { return l.filter(function (it) { return !F[String(it.maker || "").toLowerCase()] && !S[tidKey(it.tid)]; }); }); }); /* ⚠️ 涉嫌盗号钱包的挂单不展示（接口已经滤过，这里再滤一次，管住自己读链的那条路） */
    lsPend = lsP;
    lsP.then(function () { if (lsPend === lsP) lsPend = null; }, function () { if (lsPend === lsP) lsPend = null; lsP = null; });
    return lsP;
  }
  function slowListings(tlds) {
    var slots = [];
    tlds.forEach(function (t) { (OTC_ALL[t] || []).forEach(function (O) { slots.push([t, O]); }); });
    return Promise.all(slots.map(function (sl) {
      var t = sl[0], O = sl[1], C = CONTRACTS[t], v2 = isV2Otc(O);
      var oc = function (data) { return W.rpcOn("anubis", "eth_call", [{ to: O, data: data }, "latest"]); };
      var nc = function (data) { return W.rpcOn("anubis", "eth_call", [{ to: C, data: data }, "latest"]); };
      return oc(SEL.oCount).then(function (c) {
        var n = Number(BigInt(c)), from = 0; // 全部挂单都读
        if (!n) return [];
        return oc(SEL.oGet + u256(from) + u256(n - from)).then(function (res) {
          var w = (res.slice(2).match(/.{64}/g) || []), cnt = w.length > 1 ? Number(BigInt("0x" + w[1])) : 0, now = Date.now() / 1000, list = [];
          for (var i = 0; i < cnt; i++) {
            var o = w.slice(2 + i * 6, 8 + i * 6);
            var it = { t: t, O: O, v: v2 ? 2 : 1, bf: v2 ? 200 : 300, sf: v2 ? 400 : 0, id: from + i, maker: "0x" + o[0].slice(24), sell: o[1].slice(-1) === "1", open: o[2].slice(-1) === "1", expiry: Number(BigInt("0x" + o[3])), tid: o[4], price: BigInt("0x" + o[5]) };
            if (it.sell && it.open) { it.expired = it.expiry <= now; list.push(it); } // 过期没取回的也留着，卖家在「我的挂单」里取回
          }
          return Promise.all(list.map(function (it) {
            return Promise.all([nc(SEL.labelOf + it.tid), nc(SEL.expires + it.tid)]).then(function (x) { it.label = decStr(x[0]); it.exp = Number(BigInt("0x" + word(x[1], 0))); return it; });
          }));
        });
      }).catch(function () { return []; });
    })).then(function (all) { return [].concat.apply([], all); });
  }
  // 买一个在卖的名字：按该单合约实算买方费（V2 = 2%、V1 旧单 = 3%）→ 授权 DAI → 付款，名字同一笔交易到钱包；自己的单就是撤单
  function buyIt(it, b, say) {
    var O = String(it.O || OTC[it.t]).toLowerCase(), id = it.id, price = it.price, total = buyerPayWei(price, O), pct = buyerFeePctOf(O);
    return connect().then(function () {
      if (it.maker === account) return tx(O, SEL.oCancel + u256(id), say, "🔒 撤单，名字退回你的钱包。请在钱包确认");
      if (isV2Otc(O) && account === V2_FEE_TO) throw new Error("收款钱包不能买入 V2 市场挂单（合约内置防自买保护），请切换到其它钱包购买");
      return W.rpcOn("anubis", "eth_call", [{ to: DAI, data: SEL.allowance + A.pad(account) + A.pad(O) }, "latest"]).then(function (a) {
        if (BigInt(a) < total) return tx(DAI, SEL.approve + A.pad(O) + u256(total), say, "🔒 第 1 步：授权市场合约收 " + fmtWei(total) + " DAI（含 " + pct + "% 手续费）。请在钱包确认");
      }).then(function () { return tx(O, SEL.oBuy + u256(id) + u256(total), say, "🔒 第 2 步：付款，名字同一笔交易直接到你钱包。请在钱包确认"); });
    });
  }
  // ⭐ 付费置顶：卖家付 DAI（进回购分账，和域名收入一起分），可选 3 / 7 / 30 / 90 天（时间越长起步价越高），出得多的排前面；没卖掉也不退
  var BUYBACK = "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3", PIN_MIN = 10;
  var PIN_TIERS = [{ d: 3, min: 10 }, { d: 7, min: 20 }, { d: 30, min: 80 }, { d: 90, min: 200 }]; // 接口读不到时用这份，和 functions/api/name-pin.js 一致
  function pinKey(it) { return String(it.O || it.o || OTC_V1[it.t] || "").toLowerCase() + ":" + it.id; }
  function pinsGet() {
    return fetch("/api/name-pin?r=" + Date.now()).then(function (r) { return r.json(); }).then(function (j) {
      var m = {}; (j.pins || []).forEach(function (p) { m[pinKey(p)] = p.amt; }); m._top = (j.pins || []).map(function (p) { return p.amt; }); m._exp = {}; (j.pins || []).forEach(function (p) { m._exp[pinKey(p)] = p.exp; });
      if (j.tiers && j.tiers.length) m._tiers = j.tiers; return m;
    }, function () { return { _top: [] }; });
  }
  function pinPost(p, say) {
    return fetch("/api/name-pin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.error || "登记失败");
      try { localStorage.removeItem("nmPinTx"); } catch (e) {}
      say("✅ 置顶成功！累计 " + j.amt + " DAI，现在排第 " + j.rank + " 位，到 " + new Date(j.exp).toLocaleString() + " 结束");
      market(); return j;
    });
  }
  function pinRetry(say) { // 付了钱但登记没成功（网络断了等）：下次打开自动补登记
    var p; try { p = JSON.parse(localStorage.getItem("nmPinTx") || "null"); } catch (e) {}
    if (p) pinPost(p, say).catch(function (e) { if (/用过|卖掉|没有成功|找不到/.test(e.message)) try { localStorage.removeItem("nmPinTx"); } catch (x) {} });
  }
  // 付费置顶：页面里直接弹一个输入框（以前用浏览器 prompt，很多钱包 App 里弹不出来，点了像没反应）
  function pinIt(it, b, say) {
    var old = document.getElementById("nm-pinbox"); if (old) old.remove();
    var box = document.createElement("div"); box.id = "nm-pinbox"; box.className = "nm-pinbox"; box.innerHTML = '<p class="muted">读取置顶行情…</p>';
    var row = b.closest("tr"), tbl = b.closest(".nm-otbl");
    (tbl || row).parentNode.insertBefore(box, (tbl || row).nextSibling);
    box.scrollIntoView({ behavior: "smooth", block: "center" });
    pinsGet().then(function (m) {
      var pk = pinKey(it), top = m._top || [], mine = m[pk] || 0, mexp = (m._exp || {})[pk], beat = top.length ? Math.floor(top[0] - mine + 1) : 0;
      var tiers = m._tiers || PIN_TIERS, tier = tiers[0];
      box.innerHTML = '<b>⭐ 付费置顶「' + esc(it.label + "." + it.t) + '」</b>' +
        '<p class="nm-pin-t">① 置顶多久？时间越长，起步价越高</p>' +
        '<div class="nm-pin-d">' + tiers.map(function (x, k) { return '<button type="button" data-pd="' + k + '"><b>' + x.d + ' 天</b><i>' + x.min + ' DAI 起</i></button>'; }).join("") + "</div>" +
        '<ul><li>出价越高排越前（同一张单再付会累加，到期时间只会延后）</li><li>从你的钱包直接付</li><li>⚠️ 到期没卖掉也不退</li></ul>' +
        '<p class="nm-pin-now">' + (top.length ? "现在置顶出价：<b>" + top.slice(0, 5).join(" / ") + "</b> DAI" : "现在还没有人置顶，你付了就是第 1 名") + (mine ? "<br>你这张单已付 <b>" + mine + "</b> DAI" + (mexp ? "，置顶到 " + new Date(mexp).toLocaleString() : "") : "") + "</p>" +
        '<p class="nm-pin-t">② 付多少？</p>' +
        '<div class="nm-pin-q" id="nm-pinq"></div>' +
        '<div class="nm-pin-in"><input id="nm-pinv" inputmode="decimal" value=""><span>DAI</span></div>' +
        '<div class="nm-pin-b"><button type="button" class="nm-go" id="nm-pinok">⭐ 确认付款置顶</button><button type="button" class="ghost" id="nm-pinno">取消</button></div><p class="nm-st" id="nm-pinst"></p>';
      var inp = box.querySelector("#nm-pinv"), st = box.querySelector("#nm-pinst"), ok = box.querySelector("#nm-pinok");
      var say2 = function (t) { st.textContent = t; say(t); };
      var pick = function (k) { // 选天数：换起步价、快捷金额、默认出价（想排第 1 就比现在最高的多 1）
        tier = tiers[k] || tiers[0];
        box.querySelectorAll("[data-pd]").forEach(function (d) { d.classList.toggle("on", Number(d.getAttribute("data-pd")) === k); });
        var qs = [tier.min, tier.min * 2, tier.min * 5]; if (beat > tier.min && qs.indexOf(beat) < 0) qs.push(beat);
        var qb = box.querySelector("#nm-pinq");
        qb.innerHTML = qs.sort(function (a, c) { return a - c; }).map(function (x) { return '<button type="button" data-pq="' + x + '">' + x + (x === beat ? "<i>排第 1</i>" : "") + "</button>"; }).join("");
        qb.querySelectorAll("[data-pq]").forEach(function (q) { q.onclick = function () { inp.value = q.getAttribute("data-pq"); }; });
        inp.value = Math.max(tier.min, beat); ok.textContent = "⭐ 确认付款，置顶 " + tier.d + " 天"; st.textContent = "";
      };
      box.querySelectorAll("[data-pd]").forEach(function (d) { d.onclick = function () { pick(Number(d.getAttribute("data-pd"))); }; });
      pick(0);
      box.querySelector("#nm-pinno").onclick = function () { box.remove(); };
      ok.onclick = function () {
        var v = String(inp.value || "").trim().replace(/[，,]/g, ""), n = Number(v);
        if (!(n >= tier.min) || !/^\d+(\.\d{1,2})?$/.test(v)) { st.textContent = "⚠️ 置顶 " + tier.d + " 天最少 " + tier.min + " DAI，最多 2 位小数"; inp.focus(); return; }
        ok.disabled = true; b.disabled = true;
        var wei = BigInt(Math.round(n * 100)) * 10n ** 16n;
        tx(DAI, "0xa9059cbb" + A.pad(BUYBACK) + u256(wei), say2, "⭐ 付置顶费 " + n + " DAI（置顶 " + tier.d + " 天，不退）。请在钱包确认").then(function (h) {
          var p = { tx: h, t: it.t, o: it.O, id: it.id, days: tier.d };
          try { localStorage.setItem("nmPinTx", JSON.stringify(p)); } catch (e) {}
          say2("付款成功，登记置顶中…");
          return pinPost(p, say2);
        }).then(function () { ok.disabled = false; b.disabled = false; }, function (e) { ok.disabled = false; b.disabled = false; st.textContent = ""; A.errTip(e.message || String(e), ok); });
      };
    }, function () { box.innerHTML = '<p class="muted">置顶行情读取失败，请稍后再试</p>'; });
  }
  function market() {
    var r0 = activeRid, box = document.getElementById("nm-mk");
    if (!box) return;
    box.innerHTML = '<p class="muted">读取中…</p>';
    var tlds = Object.keys(OTC).filter(function (t) { return OTC[t]; });
    listings(true).then(function (list) {
      if (r0 !== activeRid || !document.body.contains(box)) return;
      list = list.filter(function (x) { return !x.expired && (x.t !== "lgns" || (account && x.maker === account)); }); // 过期的不在市场里显示；.lgns 暂停：市场只显示 .ailgns；自己挂的老 .lgns 单照样显示（能看到、能撤）
      if (!list.length) { box.innerHTML = '<p class="muted">还没有人挂单。点上面「我要卖域名」就能挂。</p>' + rankRules(); rankLookup(); return; }
      var makers = list.map(function (x) { return x.maker; }).filter(function (a, i, z) { return z.indexOf(a) === i; });
      return Promise.all([otcVols(makers), pinsGet()].concat(tlds.map(function (t) {
        return list.some(function (it) { return it.t === t; }) ? genesis(t).catch(function () { return {}; }) : Promise.resolve({});
      }))).then(function (r) {
        if (r0 !== activeRid || !document.body.contains(box)) return;
        list.forEach(function (it) { it.pin = r[1][pinKey(it)] || 0; });
        draw(list, r[0], r.slice(2));
      });
    }).catch(function () { if (r0 === activeRid && document.body.contains(box)) box.innerHTML = '<p class="muted">读取失败，请稍后再试</p>'; });
    function draw(full, vols, gens) {
      if (r0 !== activeRid || !document.body.contains(box)) return;
    // 市场标签上显示实时在卖总数徽标
    var mkCntEl = document.getElementById("nmx-mk-cnt");
    if (mkCntEl && full && full.length) { mkCntEl.textContent = String(full.length); mkCntEl.hidden = false; }
      var list = full;
      list.forEach(function (it) { var ti = tlds.indexOf(it.t); it.vol = vols[it.maker] || 0; it.gno = gens[ti][it.tid] || 0; it.cost = yearPrice(it.label); /* 名字一年的注册价，不看买了几年 */ });
      // 🔍 搜索：按域名或卖家地址 / 名字筛选（挂单多了一页页翻找不到）
      var q = mkQ.trim().toLowerCase().replace(/\.(ailgns|lgns)$/, "");
      if (q) list = full.filter(function (it) { return it.label.toLowerCase().indexOf(q) >= 0 || it.maker.indexOf(q) >= 0 || ((A.nameCache || {})[it.maker] || "").toLowerCase().indexOf(q) >= 0; });
      // 🌟 两个栏目（站长 2026-11-21：「普通域名放在一个栏目里，创世域名放在一个栏目里，不要放在一起，创世域名要高亮突出」）。
      // 创世表没读到时分不出来：不显示栏目，照老样子一张表全列，宁可不分也不能把创世分到普通里。
      // 搜索时两个栏目各数各的；当前栏目没搜到、另一个栏目有，就自动跳过去。
      var gKnown = tlds.some(function (t, i) { return t === "ailgns" && Object.keys(gens[i] || {}).length > 0; }), cntG = 0, cntP = 0;
      list.forEach(function (it) { if (it.gno > 0) cntG++; else cntP++; });
      if (gKnown) {
        if (!mkKindSet && !q) mkKind = cntG ? "gen" : "plain";
        if (q && (mkKind === "gen" ? !cntG && cntP : !cntP && cntG)) mkKind = mkKind === "gen" ? "plain" : "gen";
        list = list.filter(function (it) { return mkKind === "gen" ? it.gno > 0 : !(it.gno > 0); });
      }
      var kindBar = !gKnown ? "" : '<div class="nm-kd" id="nm-kd">' +
        '<button type="button" data-kd="gen" class="nm-kd-g' + (mkKind === "gen" ? " on" : "") + '"><b>🌟 创世域名</b><span>限量 1 万个 · 带创世编号 · 享随机空投高倍权重</span><em>' + cntG + (q ? " 个符合" : " 个在卖") + "</em></button>" +
        '<button type="button" data-kd="plain" class="nm-kd-p' + (mkKind === "plain" ? " on" : "") + '"><b>普通域名</b><span>支持全站主名字 · 享基础空投资格</span><em>' + cntP + (q ? " 个符合" : " 个在卖") + "</em></button></div>";
      // ✨ AI 推荐（站长 2026-11-09）：只显示 AI 挑出的那 20 个，按 AI 给的顺序，理由写在名字下面
      var aiMap = null;
      if (mkSort === "ai") {
        if (aiPicks === null) { aiPicks = []; aiErr = "loading"; fetch("/api/name-ai").then(function (r) { return r.json(); }).then(function (j) { aiPicks = j.picks || []; aiAt = j.at || 0; aiErr = j.err || ""; draw(full, vols, gens); }, function () { aiErr = "fail"; draw(full, vols, gens); }); }
        aiMap = {}; aiPicks.forEach(function (p, k) { aiMap[pinKey(p)] = { k: k, why: p.why, tag: p.tag }; });
        list = list.filter(function (it) { return aiMap[orderKey(it)]; });
        list.forEach(function (it) { var m = aiMap[orderKey(it)]; it.why = m.why; it.tag = m.tag; it.aik = m.k; });
      }
      // 排名规则（推荐）：① 卖家 OTC 累计成交多的在前 ② 名字一年注册价高的在前（3 位 640、4 位 160、中文 2 字 50…）③ 创世编号小的在前 ④ 新挂的在前
      list.sort(mkSort === "ai" ? function (a, b) { return a.aik - b.aik; } : mkSort === "price" ? function (a, b) { return a.price < b.price ? -1 : a.price > b.price ? 1 : 0; }
        : mkSort === "priced" ? function (a, b) { return a.price > b.price ? -1 : a.price < b.price ? 1 : 0; } // 价格高→低（站长 2026-11-09）
        : mkSort === "new" ? function (a, b) { return (b.v || 1) - (a.v || 1) || b.id - a.id; }
        : function (a, b) { return b.pin - a.pin || b.vol - a.vol || b.cost - a.cost || (a.gno || 1e9) - (b.gno || 1e9) || (a.t === b.t ? 0 : a.t === "ailgns" ? -1 : 1) || (b.v || 1) - (a.v || 1) || b.id - a.id; });
      var now2 = Date.now() / 1000, showN = mkShow(), vis = list.slice(0, showN);
      var sortOpts = [["price", "价格低→高"], ["priced", "价格高→低"], ["rec", "推荐排序"], ["ai", "✨ AI 推荐"], ["new", "最新挂单"]];
      box.innerHTML = kindBar + (mkSort !== "rec" ? "" : '<div class="nm-rulebar"><b>📋 挂单展示规则</b><span>⭐ <b>付费置顶</b>的排最前（出价高的在前）</span><span>① 卖家 <b>OTC 累计成交越多</b>，越靠前</span><span>② 名字<b>注册价越高</b>（越稀缺），越靠前</span><span>③ <b>创世编号越小</b>，越靠前</span><span>④ 都一样的，新挂的在前</span></div>') +
        '<div class="nm-mkq"><input id="nm-mkq" placeholder="搜索域名或卖家地址" autocomplete="off" autocapitalize="none" spellcheck="false" value="' + esc(mkQ) + '">' + (q ? '<span class="muted">找到 ' + (gKnown ? cntG + cntP : list.length) + " 个</span>" : "") + "</div>" +
        '<div class="seg nm-sort" id="nm-sort">' + sortOpts.map(function (x) { return '<button type="button" data-s="' + x[0] + '"' + (mkSort === x[0] ? ' class="on"' : "") + ">" + x[1] + "</button>"; }).join("") + "</div>" +
        '<div class="nmx-mbar">' +
          '<select class="nmx-msort-sel" id="nm-msort-sel" aria-label="排序方式">' + sortOpts.map(function (x) { return '<option value="' + x[0] + '"' + (mkSort === x[0] ? " selected" : "") + ">排序：" + x[1] + "</option>"; }).join("") + "</select>" +
          (bsCheap(list).length >= 2 ? '<button type="button" class="nm-bs-open" id="nm-bs-open"><b>🧹 一键扫单</b><small>从最便宜的开始，确认 1 次买好几个</small></button>' : "") +
        '</div><div id="nm-bs">' + bsNoteHtml() + "</div>" +
        (mkSort === "ai" ? '<p class="muted nm-aidisc">✨ AI 每小时从全部挂单里挑 20 个，只按<b>寓意、稀缺、性价比</b>三条看名字和价格，不看卖家' + (aiAt ? " · 更新于 " + new Date(aiAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Shanghai" }) : "") + ' · 仅供参考，不构成投资建议</p>' +
          (!list.length ? '<p class="muted nm-aiempty">' + (aiErr === "loading" ? "✨ AI 正在挑选，几秒后自动显示…" : aiErr ? "AI 这会儿没答上来，稍后再点一次，或先看「推荐排序」" : "这一小时 AI 没挑出特别值得推荐的，看看其它排序") + "</p>" : "") : "") +
        (!list.length && mkSort !== "ai" ? '<p class="muted nm-kd-none">' + (q ? "没有搜到符合的挂单。" : "这个栏目现在没有挂单。") + "</p>" : "") +
        '<div class="tbl-wrap"><table class="cards book"><thead><tr><th class="l">操作</th><th class="l">域名</th><th class="r">标价 DAI</th><th class="r">买家付（含费）</th><th class="r">剩余时间</th><th class="l">卖家</th></tr></thead><tbody>' + vis.map(function (it, i) {
        var mine = account && it.maker === account, p = fmtWei(it.price), bp = fmtWei(buyerPayWei(it.price, it.O)), v2 = isV2Otc(it.O);
        var act = mine ? '<button type="button" class="ghost act-btn" data-i="' + i + '" data-m="1">撤单</button>'
          : '<button type="button" class="act-btn btn-buy" data-i="' + i + '" data-m="0">买入</button>';
        var rc = (it.pin && mkSort === "rec" ? "nm-pinrow" : "") + (gKnown && it.gno > 0 ? " nm-grow" : "");
        return '<tr' + (rc ? ' class="' + rc.trim() + '"' : "") + '><td class="act">' + act + '</td><td data-l="域名" class="l">' + (it.pin && mkSort === "rec" ? '<span class="nm-pin">⭐ 置顶</span> ' : "") + '<b>' + esc(it.label) + "." + it.t + '</b> <i class="nm-gb" data-g="' + it.t + ":" + it.tid + '"></i>' + (mkSort === "ai" && it.why ? '<small class="nm-why"><i>' + esc(it.tag || "推荐") + "</i>" + esc(it.why) + "</small>" : "") + '</td>' +
          '<td data-l="标价" class="price r"><b>' + p + '</b><small class="nmx-u"> DAI</small></td><td data-l="含费实付" class="r nmx-payv"><b>' + bp + '</b><small class="nmx-u"> DAI</small><span class="nm-fee-tag' + (v2 ? "" : " old") + '">' + (v2 ? "含 2%" : "旧单 3%") + '</span></td><td data-l="剩余" class="r nmx-tleft">' + leftT(it.expiry - now2) + '</td>' +
          '<td data-l="卖家" class="l mono">' + (mine ? '<b style="color:var(--gold)">我的</b>' : (A.nameTag ? A.nameTag(it.maker) : A.short(it.maker))) +
          '<br><small class="nm-vol">' + (it.vol ? "OTC 累计成交 " + A.fmt(it.vol, 2) + " DAI" : "暂无 OTC 成交") + "</small></td></tr>";
      }).join("") + '</tbody></table></div>' + (list.length > mkStep() ? '<div class="nm-morebar">' + (list.length > showN ? '<button type="button" class="nm-more" id="nm-mkmore">再看 ' + Math.min(mkStep(), list.length - showN) + " 个 ▼ <small>（已显示 " + showN + " / " + list.length + "）</small></button>" : "") + (showN > mkStep() ? '<button type="button" class="nm-more nm-less" id="nm-mkless">收起 ▲</button>' : "") + "</div>" : "") + '<p class="muted nm-st" id="nm-mst"></p>' + rankRules();
      var more = document.getElementById("nm-mkmore");
      if (more) more.onclick = function () { mkN = mkShow() + mkStep(); draw(full, vols, gens); };
      var less = document.getElementById("nm-mkless");
      if (less) less.onclick = function () { mkN = 0; draw(full, vols, gens); box.scrollIntoView({ behavior: "smooth", block: "start" }); };
      box.querySelectorAll("[data-g]").forEach(function (e) {
        // 站长 2026-11-21：「普通域名挂卖的时候要明显标注普通域名，要明显区分创世域名」。创世 = 金色标签，其余 .ailgns = 灰色「普通域名」标签。
        // 创世表没读到（空的）时两种都不标：宁可不标，也不能把创世错标成普通
        var k = e.getAttribute("data-g").split(":"), gm = gens[tlds.indexOf(k[0])] || {}, n = gm[k[1]];
        if (n) { e.textContent = "🌟 创世 #" + n; e.className = "nm-gb nm-gb-g"; }
        else if (k[0] === "ailgns" && Object.keys(gm).length) { e.textContent = "普通域名"; e.className = "nm-gb nm-gb-p"; }
      });
      if (A.fillNames) A.fillNames(box);
      var kd = document.getElementById("nm-kd");
      if (kd) kd.onclick = function (e) { var b = e.target.closest("button[data-kd]"); if (!b) return; mkKind = b.getAttribute("data-kd"); mkKindSet = true; mkN = 0; draw(full, vols, gens); };
      var qi = document.getElementById("nm-mkq"), qt, mkComp = false;
      if (qi) {
        var runQ = function () {
          clearTimeout(qt);
          qt = setTimeout(function () {
            if (mkComp) return;
            mkQ = qi.value; mkN = 0;
            draw(full, vols, gens);
            var n = document.getElementById("nm-mkq");
            if (n) { n.focus(); try { n.setSelectionRange(n.value.length, n.value.length); } catch (e) {} }
          }, 300);
        };
        qi.addEventListener("compositionstart", function () { mkComp = true; clearTimeout(qt); });
        qi.addEventListener("compositionend", function () { mkComp = false; runQ(); });
        qi.oninput = function (e) { if (mkComp || (e && e.isComposing)) { clearTimeout(qt); return; } runQ(); };
      }
      document.getElementById("nm-sort").onclick = function (e) { var b = e.target.closest("button[data-s]"); if (!b) return; mkSort = b.getAttribute("data-s"); draw(full, vols, gens); };
      var msel = document.getElementById("nm-msort-sel");
      if (msel) msel.onchange = function () { mkSort = msel.value; draw(full, vols, gens); };
      rankLookup();
      var bsB = document.getElementById("nm-bs-open");
      if (bsB) bsB.onclick = function () { sweepBox(list, gKnown ? mkKind : ""); };
      var st = document.getElementById("nm-mst"), say = function (t) { st.textContent = t; };
      box.querySelectorAll("button[data-i]").forEach(function (b) {
        b.onclick = function () {
          buyIt(list[Number(b.getAttribute("data-i"))], b, say).then(function () { say("✅ 成功，订单已记录在下方「🧾 域名订单查询」"); market(); ordAfter(); }, function (e) { say(""); A.errTip(e.message || String(e), b); });
        };
      });
    }
  }
  // 🧹 一键扫单（2026-12-29 升级：接入混合扫单路由合约 AilgnsNameSweepRouterV2，一笔交易混合买下最多 20 个 V1/V2 域名）：
  // 首次只需一次 DAI 授权（支持 EIP-5792 的钱包可把授权 + 扫单合并成 1 次确认），之后每次扫单都只要确认 1 次；
  // 合约两阶段精确扣款：按每单合约自动算 2%（V2 新单）或 3%（V1 旧单），中途被买走/下架/变价自动跳过，只扣实际买到的钱，不滞留余额
  var BS_MAX = 20, bsNote = null, bsNoteAt = 0;
  function bsCheap(list) { return list.filter(function (it) { return !it.expired && !(account && it.maker === account) && !(account === V2_FEE_TO && isV2Otc(it.O)); }).sort(function (a, b) { var pa = bsPay(a), pb = bsPay(b); return pa < pb ? -1 : pa > pb ? 1 : a.id - b.id; }); }
  function bsDai(w) { return fmtWei(w); }
  function bsPay(it) { return buyerPayWei(it.price, it.O); }
  function bsNoteHtml() { return bsNote && Date.now() - bsNoteAt < 180000 ? '<div class="nm-bs-done' + (/^⚠️/.test(bsNote[0]) ? " nm-bs-warn" : "") + '">' + bsNote.map(function (t) { return "<p>" + esc(t) + "</p>"; }).join("") + "</div>" : ""; }
  function encNameSweep(items, minGot, deadline) {
    var n = items.length, step = (1 + n) * 32, off0 = 160, off1 = off0 + step, off2 = off1 + step;
    return SEL_NM_SWEEP + u256(off0) + u256(off1) + u256(off2) + u256(minGot) + u256(deadline) +
      u256(n) + items.map(function (it) { return A.pad(it.O); }).join("") +
      u256(n) + items.map(function (it) { return u256(it.id); }).join("") +
      u256(n) + items.map(function (it) { return u256(bsPay(it)); }).join("");
  }
  function parseSwept(rc, buyer) {
    if (!rc) return null;
    if (rc.status === false || rc.status === 0) return { failed: true };
    if (typeof rc.status === "string" && /^0x[0-9a-fA-F]+$|^\d+$/.test(rc.status.trim())) {
      try { if (BigInt(rc.status.trim()) === 0n) return { failed: true }; } catch (e) { /* 忽略非数值状态 */ }
    }
    var ls = rc.logs || [], who = String(buyer || account || "").toLowerCase();
    for (var i = ls.length - 1; i >= 0; i--) {
      var l = ls[i];
      if (String(l.address || "").toLowerCase() === NAME_SWEEP && l.topics && String(l.topics[0] || "").toLowerCase() === T_NAME_SWEPT && l.topics.length >= 2 && l.data && l.data.length >= 130) {
        var evBuyer = ("0x" + String(l.topics[1]).slice(26)).toLowerCase();
        if (who && evBuyer !== who) continue;
        return { got: Number(BigInt("0x" + l.data.slice(2, 66))), paid: BigInt("0x" + l.data.slice(66, 130)) };
      }
    }
    // 兜底：若 NameSwept 缺失但存在归属当前买家的 NameBought 日志，按 NameBought 汇总真实成交数与实付额
    var bgot = 0, bpaid = 0n;
    for (var j = 0; j < ls.length; j++) {
      var b = ls[j];
      if (String(b.address || "").toLowerCase() === NAME_SWEEP && b.topics && String(b.topics[0] || "").toLowerCase() === T_NAME_BOUGHT && b.topics.length >= 4 && b.data && b.data.length >= 194) {
        var bBuyer = ("0x" + String(b.topics[3]).slice(26)).toLowerCase();
        if (who && bBuyer !== who) continue;
        bgot++; bpaid += BigInt("0x" + b.data.slice(66, 130)) + BigInt("0x" + b.data.slice(130, 194));
      }
    }
    return bgot > 0 ? { got: bgot, paid: bpaid } : null;
  }
  function fetchSweptReceipt(h, buyer) {
    var get1 = function () { return W.rpcOn("anubis", "eth_getTransactionReceipt", [h]).catch(function () { return null; }); };
    return get1().then(function (rc) {
      if (rc) return parseSwept(rc, buyer);
      return new Promise(function (ok) { setTimeout(ok, 1500); }).then(get1).then(function (rc2) { return parseSwept(rc2, buyer); });
    });
  }
  function sweepBox(list, kind) {
    var box = document.getElementById("nm-bs"); if (!box) return;
    if (box.querySelector(".nm-bs")) { box.innerHTML = ""; return; } // 再点一次收起
    bsNote = null;
    var all = bsCheap(list), cap = Math.min(BS_MAX, all.length), n = Math.min(5, cap), busy = false;
    var opts = [3, 5, 10, 20].filter(function (k) { return k < cap; }); opts.push(cap);
    function paint() {
      var picks = all.slice(0, n), sum = 0n, pay = 0n, nV2 = 0, nV1 = 0;
      picks.forEach(function (it) { sum += it.price; pay += bsPay(it); if (isV2Otc(it.O)) nV2++; else nV1++; });
      var feeTxt = nV2 && !nV1 ? "标价合计 " + bsDai(sum) + " DAI + 2% 买方手续费" : !nV2 ? "标价合计 " + bsDai(sum) + " DAI + 3% 旧单手续费" : "标价合计 " + bsDai(sum) + " DAI + 手续费 " + bsDai(pay - sum) + " DAI（新单 2% · 旧单 3%）";
      box.innerHTML = '<div class="nm-bs"><b class="nm-bs-h">🧹 一键扫单' + (kind === "gen" ? " · 创世域名" : kind === "plain" ? " · 普通域名" : "") + "</b>" +
        '<p class="nm-bs-t">从最便宜的开始，买几个？</p>' +
        '<div class="nm-bs-n">' + opts.map(function (k) { return '<button type="button" data-bn="' + k + '"' + (k === n ? ' class="on"' : "") + ">" + (k === all.length ? "全部 " + k + " 个" : k + " 个") + "</button>"; }).join("") + "</div>" +
        '<ol class="nm-bs-l">' + picks.map(function (it) { return "<li><span>" + esc(it.label) + "." + it.t + (it.gno > 0 ? " <i>🌟 #" + it.gno + "</i>" : "") + ' <em class="nm-bs-f">' + (isV2Otc(it.O) ? "2%" : "旧单3%") + "</em></span><b>" + bsDai(it.price) + "</b></li>"; }).join("") + "</ol>" +
        '<p class="nm-bs-sum"><b>共 ' + n + " 个 · 你一共付 " + bsDai(pay) + " DAI</b><small>" + feeTxt + "</small></p>" +
        '<div class="nm-bs-b"><button type="button" class="nm-go" id="nm-bs-ok">🧹 确认扫 ' + n + ' 个（1 次确认）</button><button type="button" class="ghost" id="nm-bs-no">取消</button></div>' +
        '<p class="nm-st" id="nm-bs-st"></p>' +
        '<p class="muted nm-bs-tip">通过链上批量扫单合约一笔交易买完，钱包只需确认 1 次（首次使用需多点 1 次免费授权，以后每次扫单都只要确认 1 次）。中途被别人先买走的自动跳过，只扣实际买到的钱。</p></div>';
      box.querySelectorAll("[data-bn]").forEach(function (b) { b.onclick = function () { if (busy) return; n = Number(b.getAttribute("data-bn")); paint(); }; });
      box.querySelector("#nm-bs-no").onclick = function () { if (!busy) box.innerHTML = ""; };
      var ok = box.querySelector("#nm-bs-ok"), st = box.querySelector("#nm-bs-st"), say = function (t) { st.textContent = t; };
      ok.onclick = function () {
        if (busy) return; busy = true; ok.disabled = true;
        sweepRun(picks, say).then(function (r) {
          var m = [r.unparsed ? "⚠️ 扫单交易已提交，但暂未解析到结算回执；请自行在钱包或下方「🧾 域名订单查询」核对实际成交与扣款"
            : r.got ? "✅ 扫单完成：一笔买到 " + r.got + " 个，一共付了 " + bsDai(r.paid) + " DAI" : "⚠️ 一个也没买到，没有扣你的钱"];
          if (!r.unparsed && r.skip) m.push(r.skip + " 个已被别人买走或下架，自动跳过，没扣那几个的钱");
          if (!r.unparsed && r.got) m.push("买到的名字已经在你钱包里，下方「🧾 域名订单查询」能看到");
          bsNote = m; bsNoteAt = Date.now(); market(); ordAfter();
        }, function (e) {
          busy = false; ok.disabled = false; say("");
          // 页面上的挂单是旧的（选的都已被买走 / 下架）：直接换成最新挂单，让客户再点一次，不用自己刷新
          if (e && e.bsStale) { bsNote = ["⚠️ 挂单刚刚有变化，你选的那几个已经被别人买走了，没有扣你的钱", "下面已经换成最新的挂单，请再点一次「🧹 一键扫单」"]; bsNoteAt = Date.now(); market(); return; }
          A.errTip(e.message || String(e), ok);
        });
      };
    }
    paint();
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  function sweepRun(picks, say) {
    var res = { got: 0, paid: 0n, skip: 0, unparsed: false }, NO = /reject|denied|cancel|取消|拒绝/i;
    return connect().then(function () { say("正在核对最新挂单和余额…"); return listings(true); }).then(function (fresh) {
      var live = {}; fresh.forEach(function (x) { if (!x.expired) live[orderKey(x)] = x; });
      var ok = picks.filter(function (it) { var x = live[orderKey(it)]; return x && x.price === it.price && x.maker !== account && !(account === V2_FEE_TO && isV2Otc(x.O)); });
      res.skip = picks.length - ok.length;
      if (!ok.length) {
        if (account === V2_FEE_TO && picks.some(function (it) { return isV2Otc(it.O); })) throw new Error("收款钱包不能买入 V2 市场挂单（合约内置防自买保护），请切换到其它钱包购买");
        var gone = new Error("stale"); gone.bsStale = true; throw gone;
      }
      var total = 0n;
      ok.forEach(function (it) { total += bsPay(it); });
      var gasBuf = ok.length <= 3 ? 10000000000000000n : 40000000000000000n; // 预留 0.01–0.04 DAI 付 Gas（20 单满载实测约 0.022 DAI）
      return Promise.all([
        W.rpcOn("anubis", "eth_call", [{ to: DAI, data: "0x70a08231" + A.pad(account) }, "latest"]).then(BigInt).catch(function () { return -1n; }),
        W.rpcOn("anubis", "eth_call", [{ to: DAI, data: SEL.allowance + A.pad(account) + A.pad(NAME_SWEEP) }, "latest"]).then(BigInt).catch(function () { return 0n; })
      ]).then(function (x) {
        var bal = x[0], alw = x[1];
        if (bal >= 0n && bal < total + gasBuf) throw new Error("DAI 不够：这 " + ok.length + " 个一共要 " + bsDai(total) + " DAI（另留约 " + bsDai(gasBuf) + " DAI 付 Gas），你钱包里有 " + bsDai(bal) + " DAI。少选几个再试");
        var sweepMsg = "🧹 确认付款：一笔买下 " + ok.length + " 个域名（最多付 " + bsDai(total) + " DAI，按单实算 2%/3% 买方手续费；已被买走的自动跳过不扣钱）。请在钱包确认";
        var applyParsed = function (s) {
          if (s && s.failed) throw new Error("扫单交易链上执行失败，未扣域名款（仅消耗少量 Gas）");
          if (s && s.got > 0) { res.got = s.got; res.paid = s.paid; res.skip = Math.max(0, picks.length - s.got); }
          else { res.unparsed = true; }
        };
        var runSweep = function () {
          var data = encNameSweep(ok, 1, Math.floor(Date.now() / 1000) + 600);
          return tx(NAME_SWEEP, data, say, sweepMsg).then(function (h) { return fetchSweptReceipt(h, account); }).then(applyParsed);
        };
        if (alw >= total) {
          tipN = 0; tipAt = Date.now(); tipTotal = 1;
          return runSweep();
        }
        // 首次使用尚未授权：先试钱包原生 EIP-5792 原子打包（授权 + 扫单 1 次确认）；仅在钱包明确不支持或未提交时才降级为两步，已受理批次绝不重复提交
        var appData = SEL.approve + A.pad(NAME_SWEEP) + u256(MAX_UINT);
        var batchData = encNameSweep(ok, 1, Math.floor(Date.now() / 1000) + 600);
        var twoStep = function () {
          tipN = 0; tipAt = Date.now(); tipTotal = 2;
          return tx(DAI, appData, say, "🔒 首次授权 DAI 额度给域名批量扫单合约（不扣钱，只需一次，以后每次扫单只要确认 1 次；合约无管理员且仅在你本人扫单时按实买金额扣款）。请在钱包确认").then(runSweep);
        };
        return sendCalls([{ to: DAI, data: appData }, { to: NAME_SWEEP, data: batchData }], say).then(function (st) {
          if (!st) return twoStep();
          var rcs = (st && st.receipts) || [], found = null, txHash = "";
          for (var i = rcs.length - 1; i >= 0 && !found; i--) {
            var p = parseSwept(rcs[i], account);
            if (p) found = p;
            if (!txHash && rcs[i] && rcs[i].transactionHash) txHash = rcs[i].transactionHash;
          }
          if (found) { applyParsed(found); return; }
          if (txHash) return fetchSweptReceipt(txHash, account).then(applyParsed);
          res.unparsed = true;
        }, function (e) {
          if (NO.test(String((e && e.message) || e)) || (e && e.code === 4001)) throw e;
          if (e && e.batchSubmitted) throw new Error("打包交易已提交，等待回执超时或状态异常；请先在钱包或下方「🧾 域名订单查询」核对是否已成交，避免重复提交");
          return twoStep();
        });
      });
    }).then(function () { return res; });
  }
  // 挂单多：手机先显示 5 个、电脑 10 个，点「再看」每次多显示同样多个，不一下子全铺开
  var mkKind = "gen", mkKindSet = false; // 市场的两个栏目：gen 创世域名 / plain 普通域名；没点过就默认创世（没有创世挂单才默认普通）
  var mkSort = "price", mkN = 0, mkQ = "", aiPicks = null, aiAt = 0, aiErr = ""; // ✨ AI 推荐：/api/name-ai 每小时挑 20 个 + 理由
  function mkStep() { return innerWidth < 640 ? 5 : 10; }
  function mkShow() { return mkN || mkStep(); }
  // 卖家的「OTC 累计成交」：和会员卡上同一个数（本站 OTC 单笔满 50 DAI 的成交累计）
  function otcVols(as) {
    if (!as.length) return Promise.resolve({});
    return fetch("/api/member?vols=" + as.join(",")).then(function (r) { return r.json(); }).then(function (j) { return j.vols || {}; }, function () { return {}; });
  }
  function rankRules() {
    return '<details class="nm-rules"><summary>📋 规则详细说明 · 查我的 OTC 成交额</summary><ol>' +
      "<li><b>卖家 OTC 累计成交越多，排越前。</b>就是会员卡上的「OTC 累计成交」：在本站 OTC（AiLGNS / LGNS / gLGNS / NFT 卡牌 / 域名）单笔成交满 50 DAI 的金额累计。成交多说明信誉好，买家更放心。</li>" +
      "<li><b>成交一样的，按名字一年的注册价排</b>：英文 3 位（640 DAI）＞ 4 位（160 DAI）＞ 中文 2 字（50 DAI）＞ 普通名字（5 DAI），越稀缺越靠前；只看名字本身，和买了几年无关。</li>" +
      "<li><b>再一样的，按创世编号排</b>：创世 #1 最前，编号越小越靠前。</li>" +
      "<li><b>都一样的，按挂单时间排</b>，新挂的在前。</li></ol>" +
      '<p class="muted">想排前面？多在 <a href="#/otc">OTC 交易</a> 成交就行。也可以点上面「价格低→高」「最新挂单」换排序。每笔成交合计 6% 手续费（买家 2% + 卖家 4%），刷单不划算。</p>' +
      '<div class="nm-rk"><input id="nm-rk-a" placeholder="填钱包地址，查你的 OTC 累计成交" autocomplete="off" autocapitalize="none" spellcheck="false"><button type="button" id="nm-rk-go">查询</button></div><p class="note" id="nm-rk-r"></p></details>';
  }
  function rankLookup() {
    var inp = document.getElementById("nm-rk-a"), go = document.getElementById("nm-rk-go"), out = document.getElementById("nm-rk-r");
    if (!inp) return;
    if (account) inp.value = account;
    var run = function () {
      var a = inp.value.trim().toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(a)) { A.errTip("请填 0x 开头的钱包地址", go); return; }
      out.textContent = "查询中…";
      otcVols([a]).then(function (v) {
        var vol = v[a] || 0;
        out.innerHTML = vol ? "✅ " + A.short(a) + " 的 OTC 累计成交：<b>" + A.fmt(vol, 2) + " DAI</b>。挂单时会排在成交比你少的卖家前面" : A.short(a) + " 还没有 OTC 成交（单笔满 50 DAI 才计入）。挂单会排在有成交的卖家后面，创世名字按编号排";
      });
    };
    go.onclick = run;
    if (account) run();
  }

  A.pages.names = page;
})();
