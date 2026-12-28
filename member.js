// 会员：按地址开通（不连钱包、不签名），填会员地址下单，用任何钱包转专属金额，付 Anubis 链的 LGNS（按市价 50% 计）/ DAI / AiLGNS 开通（2026-12-28 起不收 Polygon 链）。初级 VIP 20 美元永久；高级 VIP（尊享级）1000 美元终生，多出导出数据和结构图优先刷新
(function () {
  "use strict";

  var A = window.AIL;
  var RECEIVER = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 两条链都收到这个地址
  var FEE_USD = 20; // 初级 VIP：20 美元等值，永久
  var OTC_PRO_VOL = 10000; // OTC 累计成交满 1 万 DAI 送高级 VIP
  var PRO_USD = 1000; // 高级 VIP（尊享级）：1000 美元等值，终生；初级补 980 升级
  var TIERS = { basic: { name: "初级 VIP", short: "初级" }, pro: { name: "高级 VIP · 尊享级", short: "高级" } };
  var START_BLOCK = 17790000; // Anubis：会员功能上线前的转账不算
  var EXPLORER_API = "https://browser.anubispace.org/api";
  var EXPLORER = "#/scan";
  var KEY = "ailgns-member-v1";
  var TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

  var CHAINS = {
    anubis: {
      name: "Anubis", explorer: EXPLORER, gas: "DAI",
      params: { chainId: "0x1a3a", chainName: "Anubis Chain", nativeCurrency: { name: "gasDAI", symbol: "DAI", decimals: 18 }, rpcUrls: ["https://rpc.anubispace.org"], blockExplorerUrls: ["https://ailgns.dev"] }
    },
    polygon: {
      name: "Polygon", explorer: "https://polygonscan.com", gas: "POL", rpc: "https://polygon-bor-rpc.publicnode.com",
      params: { chainId: "0x89", chainName: "Polygon", nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 }, rpcUrls: ["https://polygon-bor-rpc.publicnode.com"], blockExplorerUrls: ["https://polygonscan.com"] }
    },
    bsc: { // 2026-11-20：USDT 跨链桥加 BSC（只用于 #/usdt：读余额、换币、过桥到 Anubis）
      name: "BSC", explorer: "https://bscscan.com", gas: "BNB", rpc: "https://bsc-rpc.publicnode.com",
      params: { chainId: "0x38", chainName: "BNB Smart Chain", nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 }, rpcUrls: ["https://bsc-rpc.publicnode.com"], blockExplorerUrls: ["https://bscscan.com"] }
    },
    ethereum: { // 2026-12-05：多链 DEX 聚合闪兑加以太坊主网（用于 #/stocks/coins）
      name: "Ethereum", explorer: "https://etherscan.io", gas: "ETH", rpc: "https://ethereum-rpc.publicnode.com",
      params: { chainId: "0x1", chainName: "Ethereum Mainnet", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://ethereum-rpc.publicnode.com"], blockExplorerUrls: ["https://etherscan.io"] }
    },
    base: { // 2026-12-06：高交易量 EVM 第 2 大公链 Base（用于 #/stocks/coins 5 路超级聚合）
      name: "Base", explorer: "https://basescan.org", gas: "ETH", rpc: "https://base-rpc.publicnode.com",
      params: { chainId: "0x2105", chainName: "Base", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://base-rpc.publicnode.com"], blockExplorerUrls: ["https://basescan.org"] }
    },
    arbitrum: { // 2026-12-06：高交易量 EVM 公链 Arbitrum One（用于 #/stocks/coins 5 路超级聚合）
      name: "Arbitrum", explorer: "https://arbiscan.io", gas: "ETH", rpc: "https://arbitrum-one-rpc.publicnode.com",
      params: { chainId: "0xa4b1", chainName: "Arbitrum One", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://arbitrum-one-rpc.publicnode.com"], blockExplorerUrls: ["https://arbiscan.io"] }
    }
  };

  // 付款方式：都按美元等值、实时价格折算。站长 2026-12-28 定：只收 Anubis 链的 LGNS、DAI、AiLGNS，Polygon 链的两种不收了
  // off = 不让人选、不收新订单。那两行不能删：以前用它们付过的会员还要认，付款记录还要显示
  // scan = 没下单、直接转到收款地址的也算会员付款。DAI 绝不能开：手续费、域名钱每天有上万笔 DAI 转进同一个地址，开了会把别的付款当成会员费；DAI 只认订单的专属金额
  // Anubis 链的 LGNS 卖出要扣 50% 手续费，所以按市价的 50% 计价（同样 20 美元要付两倍数量）
  var METHODS = [
    { id: "lgns", symbol: "LGNS", chain: "anubis", scan: 1, token: "0x4D1D808a081FdAc440703b3765FC61f8028C06B8", dec: 9, digits: 0, tol: 0.97, haircut: 0.5, price: function (b) { return pairPrice("0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0", 9, b).then(function (p) { return p * 0.5; }); } },
    { id: "dai_anubis", symbol: "DAI", chain: "anubis", token: "0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14", dec: 18, digits: 2, tol: 0.999, price: function () { return Promise.resolve(1); } },
    { id: "ailgns", symbol: "AiLGNS", chain: "anubis", scan: 1, token: "0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB", dec: 18, digits: 4, tol: 0.97, price: function (b) { return pairPrice("0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0", 18, b); } },
    { id: "lgns_poly", off: 1, symbol: "LGNS", chain: "polygon", token: "0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01", dec: 9, digits: 0, tol: 0.97, price: function () { return polyLgnsPrice(); } },
    { id: "dai", off: 1, symbol: "DAI", chain: "polygon", token: "0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063", dec: 18, digits: 2, tol: 0.999, price: function () { return Promise.resolve(1); } }
  ];
  // Polygon 上 LGNS 的价格：QuickSwap LGNS/DAI 池（token0 = DAI，token1 = LGNS）
  function polyLgnsPrice() {
    return rpcOn("polygon", "eth_call", [{ to: "0x882df4b0fb50a229c3b4124eb18c759911485bfb", data: "0x0902f1ac" }, "latest"]).then(function (h) {
      return (Number(A.word(h, 0)) / 1e18) / (Number(A.word(h, 1)) / 1e9);
    });
  }
  var PAYS = METHODS.filter(function (m) { return !m.off; }); // 现在能选的
  function method(id) { return METHODS.filter(function (m) { return m.id === id; })[0] || METHODS[0]; }

  // ---------- 读链 ----------
  function rpcOn(chain, m, params) {
    if (chain === "anubis") return A.rpc(m, params);
    return fetch(CHAINS[chain].rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: params }) })
      .then(function (r) { return r.json(); }).then(function (j) { if (j.error) throw new Error(j.error.message); return j.result; });
  }
  // Uniswap V2 式交易对：token0 是被定价的币，token1 是 DAI
  function pairPrice(pair, dec0, block) {
    return A.rpc("eth_call", [{ to: pair, data: "0x0902f1ac" }, block ? "0x" + block.toString(16) : "latest"]).then(function (h) {
      return (Number(A.word(h, 1)) / 1e18) / (Number(A.word(h, 0)) / Math.pow(10, dec0));
    });
  }
  // 需要多少枚（向上取整到这个币的显示精度）
  function need(m, price, usd) { var k = Math.pow(10, m.digits); return Math.ceil((usd || FEE_USD) / price * k) / k; }
  function units(m, amount) { return BigInt(Math.round(amount * Math.pow(10, m.digits))) * 10n ** BigInt(m.dec - m.digits); }
  function show(m, amount) { return A.fmt(amount, m.digits) + " " + m.symbol; }

  // 一笔转账值多少美元：按付款那个区块之前的价格算（价格容差记在付款方一边）
  var HAIRCUT_FROM = 17853796; // Anubis LGNS 按 50% 计价从这个区块开始；之前付的老会员仍按全价算，不受影响
  function value(m, amount, block, tx) {
    return m.price(m.chain === "anubis" ? block - 1 : null).then(function (p) {
      if (m.haircut && block < HAIRCUT_FROM) p = p / m.haircut;
      return { method: m.id, chain: m.chain, tx: tx, block: block, paid: amount, usd: amount * p / m.tol };
    });
  }
  // 累计付款决定等级：满 20 美元初级，满 1000 美元高级（初级补 980 即可升级）
  function tierOf(usd) { return usd >= PRO_USD ? "pro" : usd >= FEE_USD ? "basic" : null; }
  function tally(list) {
    var seen = {}, payments = [];
    list.forEach(function (p) { if (p && !seen[p.tx]) { seen[p.tx] = 1; payments.push(p); } });
    var usd = payments.reduce(function (t, p) { return t + p.usd; }, 0);
    return { payments: payments, usd: usd, tier: tierOf(usd) };
  }

  // 按地址找以前直接转的付款（用区块浏览器接口）。2026-12-28 起不再读 Polygon：那 14 天的窗口里一笔都没有，却要客户的手机发一百多个请求，断一个就整次报「付款记录暂时查不到」
  // lite：只问区块浏览器，连不上就算了（已经够初级的人用；备用办法要让手机发两千多个请求，不值得）
  function findAnubis(addr, m, lite) {
    var url = EXPLORER_API + "?module=account&action=tokentx&address=" + addr + "&contractaddress=" + m.token + "&startblock=" + START_BLOCK + "&page=1&offset=200&sort=asc";
    return A.getJSON(url).then(function (r) {
      if (!r || !Array.isArray(r.result)) throw new Error("浏览器接口没返回数据");
      return r.result.filter(function (t) { return t.from.toLowerCase() === addr && t.to.toLowerCase() === RECEIVER; }).map(function (t) { return [Number(t.value) / Math.pow(10, m.dec), Number(t.blockNumber), t.hash]; });
    }).catch(function (e) { // 区块浏览器接口连不上时，直接用节点查转账日志
      if (lite) throw e;
      return rpcOn("anubis", "eth_blockNumber", []).then(function (h) {
        var latest = parseInt(h, 16), ranges = [];
        for (var b = START_BLOCK; b <= latest; b += 5000) ranges.push([b, Math.min(latest, b + 4999)]);
        return A.pool(ranges, 4, function (r) {
          return rpcOn("anubis", "eth_getLogs", [{ address: m.token, fromBlock: "0x" + r[0].toString(16), toBlock: "0x" + r[1].toString(16), topics: [TRANSFER, "0x" + A.pad(addr), "0x" + A.pad(RECEIVER)] }]);
        });
      }).then(function (chunks) {
        return [].concat.apply([], chunks.map(function (c) { if (!c) throw new Error("Anubis 节点查询失败"); return c; })).map(function (l) { return [Number(BigInt(l.data)) / Math.pow(10, m.dec), parseInt(l.blockNumber, 16), l.transactionHash]; });
      });
    }).then(function (txs) {
      return A.pool(txs, 4, function (t) { return value(m, t[0], t[1], t[2]); });
    }).then(function (ps) {
      if (ps.some(function (p) { return !p; })) throw new Error("付款当时的价格读不到"); // 读失败不能当成没付款
      return ps;
    });
  }
  // 找到这个地址的全部付款并算出等级；一笔都没有返回 null
  // 站长手动开通的会员：赠送，或者付款方式不对但钱已收到；会和链上找到的付款一起累计，之后补差价照样能升级
  var MANUAL = {
    "0x6b26fa44754ef4927f0b1aec486ea6bea730a48a": { usd: PRO_USD, note: "赠送" },
    "0x573a0a61a2d6946c7033ec12aba79b70d1da290c": { usd: PRO_USD, note: "赠送" },
    "0xb80e42e9eef4410a5ad48bdd070806b969029dce": { usd: FEE_USD, note: "赠送" },
    "0x5f6f3adb13f650e90758053deca1a6eab12b156d": { usd: PRO_USD, note: "赠送" },
    "0xd923bd2b62292ad0f315a819c73a6ccfd867a8f6": { usd: FEE_USD, note: "赠送" },
    "0xcf220963e3da0686bfcd2ae7dbc4079bb48ddf2f": { usd: FEE_USD, note: "赠送" },
    "0x533541836ee55db6727a94fb5453a595d8c2252e": { usd: PRO_USD, note: "赠送" },
    "0xd839a4e4d74b1b2a542037dadb9dcb3809b18341": { usd: FEE_USD, note: "赠送" },
    "0xb11aab69a5c31789d887bd29c4f28c84d2bff835": { usd: PRO_USD, note: "赠送" },
    // 下了高级订单、付了 5981.1278 LGNS（Polygon），当时没锁定美元价值，币价一跌被按现价算成不够：按订单开通高级
    "0x042e556ffaac805ba0dad484208d5e94a7a71be2": { usd: PRO_USD, note: "高级 VIP（Polygon LGNS 5981.1278 枚，按下单时价格）", chain: "polygon", tx: "0xd4a658d468b345b00185751718bd98d6f1044c3489fb3cdebef6ed9f788f0f9f" },
    "0xb23aadf2367746f1a3db36a618c6d6f097e5c6e7": { usd: FEE_USD, note: "手动开通（Anubis 链 DAI 20 枚）", chain: "anubis", tx: "0x384b455267ede4b3e0bfdf89435c6bf0ebf14640776ff39a044580119a1b20cf" }
  };
  // OTC 累计成交进度（客户想知道离 1 万 DAI 高级 VIP 还差多少）：counted = 计入会员的成交（单笔满 50 DAI），all = 全部成交
  function volBox(srv) {
    var t = srv && srv.otcTrader, all = srv && srv.otcAll, vol = (t && t.vol) || 0, n = (t && t.n) || 0, allVol = (all && all.vol) || 0, pct = Math.min(100, vol / OTC_PRO_VOL * 100);
    var left = OTC_PRO_VOL - vol;
    return '<div class="vol"><div class="vol-h"><b>OTC 累计成交 ' + A.fmt(vol, 2) + ' DAI</b><span class="muted">' + (n ? n + " 笔" : "还没有计入会员的成交") + "</span></div>" +
      '<div class="vol-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<div class="vol-f">' + (vol >= OTC_PRO_VOL ? '<span class="up">✅ 已达到高级 VIP 门槛（1 万 DAI）</span>' : (vol >= VIP_MIN_FILL_SHOW ? "✅ 初级 VIP 已达标 · " : "") + "距高级 VIP 还差 <b>" + A.fmt(left, 2) + " DAI</b>") +
      (allVol > vol + 0.01 ? '<br><span class="muted">另有 ' + A.fmt(allVol - vol, 2) + " DAI 的小额成交（单笔不足 50 DAI）不计入</span>" : "") +
      '<br><span class="muted">只算单笔/整单满 50 DAI 的成交，常规买卖、一键扫单及官方做市机器人成交均合并计入</span></div></div>';
  }
  var VIP_MIN_FILL_SHOW = 49.9; // 满 50 的规则，留 0.1 给抹掉的零头（和服务器一致）
  A.volBox = volBox;
  // 这个地址自己转给收款地址的全部付款（没下单直接转的，算付款地址自己的）
  function ownPayments(addr, lite) {
    // 查失败就报错，免得把已开通的会员当成没开通
    var tries = METHODS.filter(function (m) { return m.scan; }).map(function (m) { return findAnubis(addr, m, lite).catch(function () { var e = new Error("付款记录暂时查不到（网络不稳），请稍后再点一次「查询」"); e.unread = 1; throw e; }); });
    return Promise.all(tries).then(function (r) { return [].concat.apply([], r); });
  }
  function memberApi(addr, txs) {
    return fetch("/api/member?addr=" + addr + (txs && txs.length ? "&txs=" + txs.join(",") : "")).then(function (r) {
      if (!r.ok) throw new Error("会员查询暂时不可用，请稍后再试");
      return r.json();
    });
  }
  // 两个地址的记录合在一起算时：有一个已经是高级就直接用，不等另一个（另一个查链失败或很慢，不该把高级会员拖成没开通）
  // 有一个是初级：另一个最多再等 6 秒，查不到也先按初级用，标上 part（没查全）。两个都没查出会员、又有查失败的，才报错。full 见 lookup
  var WAIT = 6000;
  function proFirst(ps, full) {
    return new Promise(function (ok, no) {
      var left = ps.length, out = ps.map(function () { return null; }), bad = null;
      function end() {
        var hit = out.filter(function (t) { return t && t.tier; })[0];
        if (bad && (full || !hit)) return no(bad);
        if (bad || left) hit.part = 1;
        ok(out.slice());
      }
      ps.forEach(function (p, i) {
        p.then(function (t) { out[i] = t; if (t && t.tier === "pro") ok(out.slice()); else if (t && t.tier && !full) setTimeout(end, WAIT); }, function (e) { bad = bad || e; }).then(function () { if (--left === 0) end(); });
      });
    });
  }
  // 查一个地址是不是会员：按订单认到它名下的付款 + 它自己直接转的付款 + 以前小号代开给它的付款 + 站长手动开通 + 在 OTC 成交过（送初级）；一笔都没有返回 null
  // full：付高级的钱之前用，付款记录必须查全，查不全就报错（免得以前付过的人重复付）
  function lookup(addr, asInherit, full) {
    addr = addr.toLowerCase();
    var trade = null, part = 0;
    return memberApi(addr).then(function (srv) {
      // 会员已转赠给别人：原地址不再是会员（页面提示转给了谁）
      if (!asInherit && srv.transferredTo) { var e = new Error("TRANSFERRED"); e.to = srv.transferredTo; throw e; }
      // 别人把会员转赠给了这个地址：原地址的全部记录（付款、赠送、OTC 成交）加上这个地址自己的记录一起算，转来的记录标明来源
      // 自己的记录也要算：不然随便一个非会员地址签个名"转赠"过来，就能把这个地址自己的会员顶掉
      if (!asInherit && srv.inheritFrom) {
        return proFirst([lookup(srv.inheritFrom, true, full), lookup(addr, true, full)], full).then(function (r) {
          var t = r[0], mine = r[1], part = (t && t.part) || (mine && mine.part);
          if (!t) { if (mine) mine.inheritFrom = srv.inheritFrom; return { done: mine }; } // 原地址没记录也标上：收过转赠的地址不能再转出
          t.payments.forEach(function (p) { p.inheritFrom = srv.inheritFrom; });
          if (mine) t = tally(t.payments.concat(mine.payments));
          if (part) t.part = 1;
          t.inheritFrom = srv.inheritFrom;
          return { done: t }; // 已经算完：下面那步直接返回（不包一层的话，下面会把结果当成付款列表去拼，报 r[0].concat 错）
        });
      }
      trade = srv.otcTrader;
      // 工单 #1640（2026-12-25）：服务器上已有的记录（OTC 成交、下单时锁定了美元价值的付款、站长手动开通）已经够高级，就不再去两条链上翻付款记录。
      // 高级是最高等级，多查到付款也不会变；以前客户的网络连不上 Polygon 节点，整次查询就报「付款记录暂时查不到」，够格的高级会员一直显示成没开通
      var man = MANUAL[addr], locked = (srv.payments || []).filter(function (p) { return p.usd; });
      var has = tally([man && { tx: man.tx || "manual", usd: man.usd }, trade && { tx: "otc", usd: (trade.vol || 0) >= OTC_PRO_VOL ? PRO_USD : FEE_USD }].concat(locked)).tier, sure = has === "pro";
      // 站长 2026-12-28：单笔成交满 50 DAI 就是初级会员，很多人够了却不是。成交记录就在我们服务器上，以前还非要等客户的手机把链上的付款记录都读完，读不到就整次报「付款记录暂时查不到」。
      // 现在服务器上的记录已经够初级的：付款记录最多等 6 秒，读不到就先按初级开通，标上 part（付款只会让等级更高；网站后台会再查，查到高级自动升）
      function opt(p, spare) {
        if (!has || sure || full) return p;
        return Promise.race([p, new Promise(function (ok, late) { setTimeout(late, WAIT); })]).catch(function () { part = 1; return spare; });
      }
      function asIs(p) { return { method: p.method, chain: p.chain, tx: p.tx, block: p.block, paid: p.paid, usd: p.usd }; }
      var own = sure || srv.giftedTo ? Promise.resolve([]) : opt(ownPayments(addr, has && !full), []); // 以前给别人代开过的小号：它的付款算大号的
      var gift = !sure && srv.giftPayer ? opt(ownPayments(srv.giftPayer, has && !full), []) : Promise.resolve([]);
      // 按订单付的款：下单时已锁定美元价值（usd）就直接用，不再按现价重算；以前的老订单没有锁定，照旧按价格算
      var orders = opt(Promise.all((sure ? locked : srv.payments || []).map(function (p) { return p.usd ? asIs(p) : value(method(p.method), p.paid, p.block, p.tx); })), locked.map(asIs));
      return Promise.all([own, gift, orders]);
    }).then(function (r) {
      if (r && !Array.isArray(r)) return r.done;
      var direct = r[0].concat(r[1]), txs = direct.map(function (p) { return p.tx; }).filter(function (t) { return /^0x[0-9a-f]{64}$/.test(t); });
      // 自己转出去、但其实是给别的地址下单付的款，不算自己的
      return (txs.length ? memberApi(addr, txs).then(function (d) { return d.claimed || []; }) : Promise.resolve([])).then(function (claimed) {
        var list = direct.filter(function (p) { return claimed.indexOf(p.tx) < 0; }).concat(r[2]), manual = MANUAL[addr];
        // 放在最前面：同一笔交易链上也查得到时，以手动开通的记录为准（去重时留第一条）
        if (manual) list.unshift({ method: "manual", chain: manual.chain || "anubis", tx: manual.tx || "manual:" + addr, note: manual.note, paid: 0, usd: manual.usd });
        // OTC 成交送会员：单笔成交满 50 DAI 送初级，这样的成交累计满 1 万 DAI 送高级
        if (trade) {
          var vol = trade.vol || 0, big = vol >= OTC_PRO_VOL;
          list.push({ method: "otc", chain: trade.chain || "anubis", tx: "otc:" + addr, ref: trade.tx, paid: 0, usd: big ? PRO_USD : FEE_USD,
            note: "OTC 成交赠送" + (big ? "高级" : "初级") + " VIP（累计成交 " + A.fmt(vol, 2) + " DAI" + (big ? "" : "，满 " + A.fmt(OTC_PRO_VOL) + " DAI 送高级") + "）" });
        }
        var t = tally(list);
        if (part) t.part = 1;
        return t.payments.length ? t : null;
      });
    });
  }

  // ---------- 会员状态（存在本浏览器：只记会员地址和等级，不用签名） ----------
  function member() {
    try {
      var m = JSON.parse(localStorage.getItem(KEY));
      if (m && !m.tier) { // 分级之前开通的会员：按初级 20 美元记
        m.tier = m.method === "gift" ? "pro" : "basic";
        m.payments = m.tx ? [{ method: m.method, chain: m.chain, tx: m.tx, block: m.block, paid: m.paid, usd: FEE_USD }] : [];
        m.usd = m.method === "gift" ? PRO_USD : FEE_USD;
      }
      // 站长手动开通了高级、但本浏览器以前存的是初级：直接改成高级（不用联网查）
      var man = m && m.tier !== "pro" && MANUAL[m.addr];
      if (man && man.usd >= PRO_USD) {
        m.tier = "pro"; m.usd = man.usd;
        m.payments = [{ method: "manual", chain: man.chain || "anubis", tx: man.tx || "manual:" + m.addr, note: man.note, paid: 0, usd: man.usd }];
        saveMember(m);
      }
      return m;
    } catch (e) { return null; }
  }
  function isPro() { var m = member(); return !!(m && m.tier === "pro"); }
  function saveMember(m) { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { /* 隐私模式不保存 */ } rosterPut(m); }
  // 一个人有好几个会员账户（站长 2026-12-25）：在这个浏览器里查到过的都记下来（最多 12 个），会员区里点一下就切，不用再粘贴地址、重新查
  var LIST_KEY = "ailgns-member-list", SEEN_KEY = "ailgns-member-wallet", AREA = ["team", "growth", "tgrowth", "tree"];
  var leftAddr = "", notMem = {}, looking = "", lookNo = 0; // leftAddr = 刚点「换个地址」换下来的；notMem = 查过不是会员的；looking = 正在查的
  function rosterRaw() { try { var l = JSON.parse(localStorage.getItem(LIST_KEY)); return Array.isArray(l) ? l.filter(function (x) { return x && /^0x[0-9a-f]{40}$/.test(x.addr || "") && TIERS[x.tier]; }) : []; } catch (e) { return []; } }
  function rosterSave(l) { try { localStorage.setItem(LIST_KEY, JSON.stringify(l.slice(-12))); } catch (e) { /* 隐私模式不保存 */ } }
  function rosterPut(m) {
    if (!m || !m.addr || !TIERS[m.tier]) return;
    var l = rosterRaw(), at = -1; l.forEach(function (x, i) { if (x.addr === m.addr) at = i; });
    if (at >= 0) l[at] = m; else l.push(m);
    rosterSave(l);
  }
  function rosterDrop(addr) { rosterSave(rosterRaw().filter(function (x) { return x.addr !== addr; })); }
  function roster() { var l = rosterRaw(), m = member(); if (m && !l.some(function (x) { return x.addr === m.addr; })) l.unshift(m); return l; }
  function logout() { try { localStorage.removeItem(KEY); } catch (e) { /* 忽略 */ } }
  function activate(addr, t) {
    saveMember({ addr: addr.toLowerCase(), tier: t.tier, usd: t.usd, payments: t.payments, at: Date.now(), inheritFrom: t.inheritFrom || undefined, part: t.part || undefined }); // inheritFrom：会员是别人转来的（卡上不再给「转赠」按钮）；part：付款记录还没查全（见 lookup）
    warmTree(addr);
  }
  // 还没到账的订单记在本浏览器，关掉页面回来接着等
  var ORDER_KEY = "ailgns-member-order";
  function pendingOrder() {
    try { var o = JSON.parse(localStorage.getItem(ORDER_KEY)); return o && o.expires > Date.now() ? o : null; } catch (e) { return null; }
  }
  function saveOrder(o) { try { if (o) localStorage.setItem(ORDER_KEY, JSON.stringify(o)); else localStorage.removeItem(ORDER_KEY); } catch (e) { /* 忽略 */ } }

  // ---------- 钱包：只用来付款（OTC 也用），不签名 ----------
  var CHAIN = CHAINS.anubis.params; // otc.js 用的是 Anubis 链
  // 当前选中的钱包（由 wallets.js 自动识别、让用户选择）
  function wallet() {
    var p = A.wallets.current();
    if (!p) throw new Error("请先连接钱包");
    return p;
  }
  /* 把钱包 / 节点抛出来的错误读成一句话：有的钱包不按标准给 message，给的是一串字、或者藏在 error / data / msg 里。
     以前这些一律显示成「操作没完成，请刷新页面再试一次」，客户和我们都不知道真实原因（2026-11-14 LGNS 一键做市的反馈） */
  function errWords(e) {
    if (!e) return "";
    if (typeof e === "string") return e;
    var m = e.message || e.reason || e.msg || e.details || e.shortMessage || "";
    if (!m && e.error) m = typeof e.error === "string" ? e.error : (e.error.message || e.error.reason || (e.error.data && e.error.data.message) || "");
    if (!m && e.data) m = typeof e.data === "string" ? e.data : (e.data.message || e.data.reason || (e.data.originalError && e.data.originalError.message) || "");
    if (!m && e.cause) m = typeof e.cause === "string" ? e.cause : (e.cause.message || "");
    if (!m) { try { m = JSON.stringify(e); } catch (x) { m = ""; } if (m === "{}" || m === "null") m = e.code !== undefined ? "wallet error code " + e.code : ""; }
    return String(m || "").slice(0, 300);
  }
  function errCode(e) {
    if (!e || typeof e !== "object") return NaN;
    var c = e.code;
    if (c === undefined && e.error) c = e.error.code;
    if (c === undefined && e.data && e.data.originalError) c = e.data.originalError.code;
    if (c === undefined && e.cause) c = e.cause.code;
    return Number(c);
  }
  function isUserReject(e) {
    var m = errWords(e);
    return errCode(e) === 4001 || /user reject|user denied|rejected the request|\bcancell?ed\b|\bcancel\b|用户拒绝|已拒绝|已取消|拒绝了/i.test(m);
  }
  function isPendingErr(e) {
    var m = errWords(e);
    return errCode(e) === -32002 || /already pending|already in progress|pending request/i.test(m);
  }
  var ANUBIS_ADD_GUIDE = "钱包提示「不支持该网络」：通常是钱包里还没添加 Anubis 自定义网络，或当前用的是欧易 AA 智能账户。请切回普通助记词/私钥钱包，在「网络管理 → 添加自定义网络」手动填入：网络名 Anubis、RPC https://rpc.anubispace.org（备用 https://rpc.ailgns.dev）、链 ID 6714、符号 DAI、浏览器 https://ailgns.dev，保存切到 Anubis 后刷新本页再连接。";
  function walletError(e) {
    var m = errWords(e);
    if (isUserReject(e)) return "钱包没有把这笔操作发出去：一般是在钱包里点了「拒绝 / 取消」。想继续就再点一次，在钱包里点「确认」。（钱包原话：" + (m || "code 4001").slice(0, 80) + "）";
    var nonAnubis = e && e._ailChain && e._ailChain !== "anubis";
    if (!nonAnubis && (m === ANUBIS_ADD_GUIDE || errCode(e) === 4902 || /unrecognized chain|unknown chain|unsupported chain|chain.*not support|not support.*chain|不支持该网络|不支持此网络|不支持网络|不支援該網路|지원하지 않는 네트워크/i.test(m))) {
      return ANUBIS_ADD_GUIDE;
    }
    // 2026-11-16（链暂停出块约 9 分钟后，客户发布挂单 / 一键撤单看到一串英文 replacement transaction underpriced）：
    // 意思是钱包里前一笔还在排队，新的这笔和它抢同一个位置、被节点拒了。给人话，别让客户对着英文重复点
    // 2026-11-16 错误日志又补几句钱包 / 节点的英文
    if (/gas price below minimum|gas tip cap|max priority fee per gas (too low|below)/i.test(m)) return "钱包给这笔交易出的 Gas 费太低，被链拒绝了，没有扣钱。请再点一次；还不行，在钱包确认页把 Gas 费选「快」，或手动把小费（Priority Fee）填到 12 Gwei 以上。";
    if (/^\s*transaction failed\.?\s*$/i.test(m)) return "钱包说这笔交易没成功，没给更多说明。先别重复点：到「账本」看这笔成没成，没成再操作一次。";
    if (/no bridge available/i.test(m)) return "钱包 App 没接住这次请求。请先打开钱包解锁，再回来点一次；还不行就把本页关掉重新打开。";
    if (/network request failed/i.test(m)) return "网络没连上（可能是网络不稳或网址被拦）。换个网络试试，或打开 App「永久入口」换一个网址。";
    if (/replacement transaction underpriced|transaction underpriced|nonce too low|already known|in-flight transaction limit/i.test(m)) return "钱包里还有一笔交易在排队没确认，新的这笔发不出去，没有扣钱。请先别重复点：等前一笔确认了再操作（平时几秒；链拥堵或暂停出块时会久一些）。着急的话，在钱包的交易记录里把排队的那一笔点「加速」或「取消」，再回来操作。";
    return m || "操作没完成，请刷新页面再试一次；还不行就提交工单。";
  }
  // 已经在这条链上就不再切换（有些钱包 App 切到「当前同一条链」时不回应，按钮就一直灰着没反应）；钱包 25 秒不回应就提示客户手动切链
  // 2026-12-15 欧易（OKX）等钱包兼容：未添加 Anubis 自定义链时部分版本返回中文「不支持该网络」或非 4902 错误码，只要不是用户点取消/已有待处理请求/超时就自动调 wallet_addEthereumChain（失败再降级无浏览器字段精简版），加完链后复查 eth_chainId 未切过来则补切一次
  function switchTo(eth, chain) {
    var chainKey = chain || "anubis", cfg = CHAINS[chainKey] || CHAINS.anubis, params = cfg.params, name = cfg.name || "Anubis", added = false;
    var wantId = parseInt(params.chainId, 16);
    function tagErr(e) { try { if (e && typeof e === "object") e._ailChain = chainKey; } catch (x) {} return e; }
    function sameChain(id) {
      if (id === null || id === undefined || id === "") return false;
      var n = typeof id === "string" && /^0x/i.test(id.trim()) ? parseInt(id.trim(), 16) : Number(id);
      return n === wantId;
    }
    function timeout(p, ms) {
      var tm;
      var tp = new Promise(function (_, fail) {
        tm = setTimeout(function () {
          var te = new Error("钱包没有响应：请在钱包 App 里手动切换到 " + name + " 链，然后刷新页面再试");
          te._ailTimeout = 1;
          fail(te);
        }, ms || 25000);
      });
      return Promise.race([Promise.resolve(p), tp]).then(function (v) { clearTimeout(tm); return v; }, function (e) { clearTimeout(tm); throw e; });
    }
    function stopFallback(e) { return isUserReject(e) || isPendingErr(e) || !!(e && e._ailTimeout); }
    function addChain() {
      var pMin = {
        chainId: params.chainId,
        chainName: chainKey === "anubis" ? "Anubis" : params.chainName,
        nativeCurrency: chainKey === "anubis" ? { name: "DAI", symbol: "DAI", decimals: 18 } : params.nativeCurrency,
        rpcUrls: params.rpcUrls
      };
      return timeout(eth.request({ method: "wallet_addEthereumChain", params: [params] }), 30000).catch(function (e2) {
        if (stopFallback(e2)) throw tagErr(e2);
        return timeout(eth.request({ method: "wallet_addEthereumChain", params: [pMin] }), 30000).catch(function (e3) {
          if (stopFallback(e3)) throw tagErr(e3);
          if (chainKey === "anubis") throw new Error(ANUBIS_ADD_GUIDE);
          throw tagErr(e3);
        });
      }).then(function () {
        added = true;
        return new Promise(function (ok) { setTimeout(ok, 350); });
      }).then(function () {
        return timeout(eth.request({ method: "eth_chainId" }), 8000).catch(function () { return null; });
      }).then(function (afterId) {
        if (sameChain(afterId)) return null;
        return timeout(eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: params.chainId }] }), 25000).catch(function (e4) {
          if (stopFallback(e4)) throw tagErr(e4);
          if (chainKey === "anubis") throw new Error(ANUBIS_ADD_GUIDE);
          throw tagErr(e4);
        });
      });
    }
    function needsAdd(e) {
      if (stopFallback(e)) return false;
      if (chainKey === "anubis") return true;
      return errCode(e) === 4902 || /4902|unrecognized|not added|unknown chain|unsupported|not support|不支持|不支援|지원하지/i.test(errWords(e));
    }
    return timeout(eth.request({ method: "eth_chainId" }), 10000).catch(function () { return null; }).then(function (id) {
      if (sameChain(id)) return chainKey === "anubis" ? watchDai(eth, false) : null;
      return timeout(eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: params.chainId }] }), 25000).catch(function (e) {
        if (!needsAdd(e)) throw tagErr(e);
        return addChain();
      }).then(function () { return chainKey === "anubis" ? watchDai(eth, added) : null; });
    });
  }
  // 钱包里网络自带的 DAI 只能付 Gas、转不出去（Anubis 链的规矩）；能转账的是 DAI 合约这个代币。
  // 所以客户通过本站加好网络后，顺手请钱包把它加进代币列表（钱包多弹一次确认）。
  // 加网络成功先记「要问」（dai:want）；真正问的时候钱包必须已经在 Anubis 链上（OKX 加完网络不会马上切过去，
  // 2026-11-15 站长实测没弹）：先等几秒，还没切过去就留到下一次操作再问。钱包答了（同意 / 拒绝 / 不支持 / 15 秒不回应）才记「问过」。
  // 任何情况都不挡后面的操作。
  function watchDai(eth, added) {
    try {
      if (added) localStorage.setItem("dai:want", "1");
      // dai:watch 是第一版留下的记号：那一版加完网络就记了「问过」但多半没真问出来，这里当成「要问」
      if (!(localStorage.getItem("dai:want") || localStorage.getItem("dai:watch")) || localStorage.getItem("dai:watch2")) return null;
    } catch (e) { return null; }
    var want = parseInt(CHAINS.anubis.params.chainId, 16), done = function () { try { localStorage.setItem("dai:watch2", "1"); } catch (e) {} };
    var onChain = function (n) {
      return eth.request({ method: "eth_chainId" }).then(function (id) {
        if (parseInt(id, 16) === want) return true;
        if (n <= 0) return false;
        return new Promise(function (ok) { setTimeout(ok, 700); }).then(function () { return onChain(n - 1); });
      });
    };
    var ask = Promise.resolve().then(function () { return onChain(added ? 6 : 0); }).then(function (yes) {
      if (!yes) return null;
      return eth.request({ method: "wallet_watchAsset", params: { type: "ERC20", options: { address: "0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14", symbol: "DAI", decimals: 18 } } }).then(done, done);
    }).catch(function () { return null; });
    return Promise.race([ask, new Promise(function (ok) { setTimeout(function () { ok("slow"); }, 15000); })]).then(function (r) { if (r === "slow") done(); });
  }
  function switchChain(eth) { return switchTo(eth, "anubis"); }
  function waitOn(chain, hash) {
    var tries = 0;
    return new Promise(function (ok, fail) {
      (function poll() {
        rpcOn(chain, "eth_getTransactionReceipt", [hash]).then(function (r) {
          if (r) return r.status === "0x1" ? ok(r) : fail(new Error("转账失败（交易被链上拒绝）"));
          if (++tries > 90) return fail(new Error("等了 3 分钟还没确认，到账后这里会自动开通"));
          setTimeout(poll, 2000);
        }, function () { setTimeout(poll, 3000); });
      })();
    });
  }
  function waitReceipt(hash) { return waitOn("anubis", hash); }

  // 用网页里的钱包直接付订单金额（任何钱包都行，付完返回交易哈希）
  function payOrder(o, status) {
    var m = method(o.method), chain = CHAINS[m.chain], eth, from, units = BigInt(o.units);
    return A.wallets.choose().then(function (p) {
      eth = p;
      status("🔒 只读地址，不动你的币。请在钱包确认连接");
      return AIL.wallets.ask(eth, { method: "eth_requestAccounts" });
    }).then(function (accs) {
      from = String(accs[0]).toLowerCase();
      status("正在切换到 " + chain.name + " 链…");
      return switchTo(eth, m.chain);
    }).then(function () {
      return rpcOn(m.chain, "eth_call", [{ to: m.token, data: "0x70a08231" + A.pad(from) }, "latest"]);
    }).then(function (bal) {
      var gas = m.symbol === chain.gas ? 10n ** 16n : 0n; // 用 DAI 付：Gas 也从同一笔 DAI 里扣，要多留 0.01
      if (BigInt(bal) < units + gas) throw new Error(chain.name + " 链上的这个钱包里只有 " + A.fmt(Number(BigInt(bal)) / Math.pow(10, m.dec), m.digits + 4) + " " + m.symbol + "，需要 " + o.amount + (gas ? "，另留 0.01 付 Gas" : ""));
      status("请在钱包里确认转账 " + o.amount + " " + m.symbol + "（Gas 用 " + chain.gas + "）…");
      var data = "0xa9059cbb" + A.pad(RECEIVER) + units.toString(16).padStart(64, "0");
      return AIL.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: from, to: m.token, data: data }] });
    }).then(function (hash) {
      status("已提交，等待 " + chain.name + " 链确认…（通常几秒钟）");
      return waitOn(m.chain, hash).then(function () { return hash; });
    });
  }
  function checkOrder(o, tx) {
    return fetch("/api/member", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "check", id: o.id, tx: tx || "" }) }).then(function (r) { return r.json(); });
  }

  // 提前让服务器把结构图算好：会员一打开网站就悄悄预热，等点进结构图时已经是现成的；高级会员优先刷新
  function warmTree(a) {
    try { fetch("/api/tree?root=" + a.toLowerCase() + (isPro() ? "&tier=pro" : ""), { keepalive: true }).catch(function () {}); } catch (e) { /* 忽略 */ }
  }

  // 两个等级各自有什么
  var PERKS = {
    basic: ["团队与等级（会员地址）", "团队新增业绩：今天、昨天、近 7 天", "新生态涡轮业绩：今天、昨天、近 7 天，具体到地址明细", "团队结构图：定位、筛选、逐层展开", "算力收益计算器：左/右螺旋 6 方案实时推演与 CSV 导出", "结构图每 30 分钟更新"],
    pro: ["包含初级 VIP 全部功能", "上级查询：查自己团队里任意地址（比如卖币地址）的整条上级线", "导出全部数据：结构图长图、完整名单 CSV、新增业绩与涡轮业绩表格", "结构图优先刷新：每 5 分钟更新", "尊享级标识，一次付款终生有效"]
  };
  function perkList(t) { return '<ul class="perks">' + PERKS[t].map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ul>"; }
  // 会员标志：高级 VIP 是金色皇冠勋章，初级 VIP 是绿色盾牌
  // VIP 徽章：高级 = 金色放射光环 + 紫金勋章 + 皇冠 + 月桂；初级 = 银紫盾徽。都是纯 SVG，放多大都清晰
  function vipEmblem(t, size) {
    var s = size || 22;
    if (t === "pro") {
      var rays = "";
      for (var i = 0; i < 24; i++) { var a = i * 15, w = i % 2 ? 2.2 : 3.4, h = i % 2 ? 7 : 10; rays += '<rect x="' + (32 - w / 2) + '" y="1" width="' + w + '" height="' + h + '" rx="1" fill="url(#vpRay)" transform="rotate(' + a + ' 32 32)"/>'; }
      return '<svg class="vip-emb" width="' + s + '" height="' + s + '" viewBox="0 0 64 64" aria-hidden="true"><defs>' +
        '<linearGradient id="vpRay" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2b3"/><stop offset="1" stop-color="#e3a71c"/></linearGradient>' +
        '<linearGradient id="vpGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff5c2"/><stop offset=".35" stop-color="#f3c54a"/><stop offset=".6" stop-color="#c98a12"/><stop offset=".8" stop-color="#f7d564"/><stop offset="1" stop-color="#b8780a"/></linearGradient>' +
        '<radialGradient id="vpCore" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#9b4dff"/><stop offset=".55" stop-color="#5a1fd1"/><stop offset="1" stop-color="#2a0e6e"/></radialGradient>' +
        '<linearGradient id="vpCrown" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8d6"/><stop offset=".5" stop-color="#f5c93d"/><stop offset="1" stop-color="#d0920f"/></linearGradient>' +
        '<linearGradient id="vpGem" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#8ad7ff"/><stop offset="1" stop-color="#1e6fe8"/></linearGradient></defs>' +
        rays +
        '<circle cx="32" cy="32" r="24.5" fill="url(#vpGold)"/>' +
        '<circle cx="32" cy="32" r="21.2" fill="url(#vpCore)" stroke="#fff3c4" stroke-width="1.1"/>' +
        '<circle cx="32" cy="32" r="18.6" fill="none" stroke="#f7d564" stroke-opacity=".55" stroke-width=".9" stroke-dasharray="1.2 2.2"/>' +
        // 月桂叶（左右各一支）
        '<g fill="url(#vpCrown)" opacity=".95"><path d="M15.5 36c1.8-5.4 5-9.2 9.6-11.3-3.2 3.4-5.2 7.3-6.1 11.8z"/><path d="M16.2 41.6c2.9-4.3 6.6-6.8 11-7.6-4 2.7-7.1 5.3-9.5 8.9z"/><path d="M18.9 46.2c3.5-3.2 7.3-4.6 11.4-4.3-4.3 1.6-7.8 3.3-10.4 5.8z"/>' +
        '<path d="M48.5 36c-1.8-5.4-5-9.2-9.6-11.3 3.2 3.4 5.2 7.3 6.1 11.8z"/><path d="M47.8 41.6c-2.9-4.3-6.6-6.8-11-7.6 4 2.7 7.1 5.3 9.5 8.9z"/><path d="M45.1 46.2c-3.5-3.2-7.3-4.6-11.4-4.3 4.3 1.6 7.8 3.3 10.4 5.8z"/></g>' +
        // 皇冠
        '<path d="M21 39.5l-2.2-12.6 7.4 5.4L32 21.5l5.8 10.8 7.4-5.4L43 39.5z" fill="url(#vpCrown)" stroke="#7a4c00" stroke-width=".6" stroke-linejoin="round"/>' +
        '<rect x="21" y="40.6" width="22" height="4.4" rx="1.4" fill="url(#vpCrown)" stroke="#7a4c00" stroke-width=".6"/>' +
        '<path d="M32 19.2l1.9 2.9-1.9 2.9-1.9-2.9z" fill="url(#vpGem)"/><circle cx="18.5" cy="26.2" r="1.7" fill="url(#vpGem)"/><circle cx="45.5" cy="26.2" r="1.7" fill="url(#vpGem)"/>' +
        '<circle cx="26.5" cy="42.8" r="1" fill="#2a0e6e" opacity=".55"/><circle cx="32" cy="42.8" r="1.2" fill="#2a0e6e" opacity=".55"/><circle cx="37.5" cy="42.8" r="1" fill="#2a0e6e" opacity=".55"/>' +
        '<path d="M26 24.5c2.5-1.6 5-2.4 7.5-2.4" fill="none" stroke="#ffffff" stroke-opacity=".5" stroke-width="1" stroke-linecap="round"/></svg>';
    }
    return '<svg class="vip-emb" width="' + s + '" height="' + s + '" viewBox="0 0 64 64" aria-hidden="true"><defs>' +
      '<linearGradient id="vbRim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".4" stop-color="#c9d4e6"/><stop offset=".7" stop-color="#8a9bb8"/><stop offset="1" stop-color="#e6edf7"/></linearGradient>' +
      '<linearGradient id="vbCore" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9b6bff"/><stop offset="1" stop-color="#5a2fd6"/></linearGradient>' +
      '<linearGradient id="vbCrown" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d6def0"/></linearGradient></defs>' +
      '<path d="M32 3l23 8.5v16.5c0 15.6-9.8 27-23 32-13.2-5-23-16.4-23-32V11.5z" fill="url(#vbRim)"/>' +
      '<path d="M32 7.5l18.6 6.9v13.8c0 13.1-8 22.7-18.6 27-10.6-4.3-18.6-13.9-18.6-27V14.4z" fill="url(#vbCore)" stroke="#ffffff" stroke-opacity=".7" stroke-width="1"/>' +
      '<path d="M22.5 37l-2-10.6 6.5 4.6L32 22l5 9 6.5-4.6-2 10.6z" fill="url(#vbCrown)"/><rect x="22.5" y="38.2" width="19" height="3.6" rx="1.2" fill="url(#vbCrown)"/>' +
      '<circle cx="32" cy="20" r="1.6" fill="#ffffff"/><circle cx="20" cy="25.5" r="1.4" fill="#ffffff"/><circle cx="44" cy="25.5" r="1.4" fill="#ffffff"/>' +
      '<path d="M24 14.5c2.6-1.5 5.3-2.3 8-2.3" fill="none" stroke="#ffffff" stroke-opacity=".6" stroke-width="1" stroke-linecap="round"/></svg>';
  }

  function tierBadge(t) { return '<span class="vip vip-' + t + '">' + vipEmblem(t, 18) + TIERS[t].name + "</span>"; }

  // ---------- 页面：会员 ----------
  function renderMember(id) {
    var app = A.app, m = member();
    var head = '<h1>会员</h1><p class="sub sub-x">会员开在<b>地址</b>上：填地址、点付款，确认一笔转账就开通，<b>不用签名、不用授权</b>。</p>';
    if (m && m.tier === "pro") {
      app.innerHTML = head + memberCard(m) + '<section class="card"><div class="card-head"><h2>高级权益</h2><span class="muted">终生有效</span></div>' + perkList("pro") + "</section>";
      fillVol(m.addr);
      return;
    }
    // 未开通：填地址、选等级再付款；初级会员：补差价升级
    var upgrade = !!m, plan = upgrade ? "pro" : "basic", po = pendingOrder();
    app.innerHTML = head + (upgrade ? memberCard(m) : "") + '<div class="loading">正在读取实时价格…</div>';
    if (upgrade) fillVol(m.addr);
    Promise.all(PAYS.map(function (x) { return x.price().catch(function () { return null; }); })).then(function (prices) {
      if (!A.isCurrent(id)) return;
      function usdNow() { return upgrade ? PRO_USD - FEE_USD : plan === "pro" ? PRO_USD : FEE_USD; }
      function want() { return upgrade || plan === "pro" ? "pro" : "basic"; }
      var pick = PAYS.filter(function (x, i) { return prices[i]; })[0] || PAYS[0];
      function needOf(x) { var i = PAYS.indexOf(x); return prices[i] ? need(x, prices[i], usdNow()) : null; }

      var who = upgrade ? "" : '<section class="card"><div class="card-head"><h2>第 1 步：输入要开通会员的地址</h2></div>' +
        '<p class="addr-help">会员开在这个地址上，团队、业绩、结构图都查这个地址。</p>' +
        '<div class="addr-box"><input id="mem-addr" class="mono" placeholder="粘贴要开通会员的地址" autocomplete="off" spellcheck="false" value="' + (po ? po.target : "") + '"><button id="mem-q">查询</button></div>' +
        '<div id="q-out"></div>' +
        '<ul class="addr-tips"><li><b>在本站 OTC 交易就送会员：单笔成交满 50 DAI 送初级 VIP，累计成交满 1 万 DAI 送高级 VIP，累计满 100 万 DAI 送👑至尊 VIP + 名人堂永久留名</b>，填交易的地址点「查询」就能用。</li><li>可以用小号付款给大号开通，大号不用任何操作。</li>' +
        "<li>已开通的点「查询」直接恢复；未开通的会出现付款按钮。</li>" +
        "<li>开通后不能更改地址，请核对清楚。</li></ul></section>";
      var plans = upgrade
        ? '<section class="card plan-up"><div class="card-head"><h2>' + vipEmblem("pro", 26) + ' 升级 ' + TIERS.pro.name + '</h2><span class="muted">你已付 ' + FEE_USD + " 美元，补差价即可</span></div>" +
          '<div class="plan-price"><b class="num">' + (PRO_USD - FEE_USD) + '</b><small>美元等值 · 终生</small></div>' + perkList("pro") + "</section>"
        : '<div class="plans">' +
          '<button class="plan plan-basic on" data-plan="basic"><span class="plan-name">' + vipEmblem("basic", 26) + TIERS.basic.name + '</span><span class="plan-price"><b class="num">' + FEE_USD + '</b><small>美元等值 · 永久</small></span>' + perkList("basic") + "</button>" +
          '<button class="plan plan-pro" data-plan="pro"><span class="plan-tag">尊享级专用</span><span class="plan-name">' + vipEmblem("pro", 26) + TIERS.pro.name + '</span><span class="plan-price"><b class="num">' + PRO_USD + '</b><small>美元等值 · 终生</small></span>' + perkList("pro") + "</button></div>" +
          '<p class="note">先开初级也可以，以后补 ' + (PRO_USD - FEE_USD) + " 美元差价升级高级。</p>";

      app.innerHTML = head + (upgrade ? memberCard(m) : "") + who + plans +
        '<section class="card"><div class="card-head"><h2>选择付款方式</h2><span class="muted" id="pay-usd"></span></div><div class="paylist">' +
        PAYS.map(function (x, i) {
          var c = CHAINS[x.chain];
          return '<button class="payopt' + (x === pick ? " on" : "") + '" data-m="' + x.id + '"' + (prices[i] ? "" : " disabled") + '>' +
            '<span class="payopt-tok">' + x.symbol + '</span><span class="payopt-chain">' + c.name + ' 链</span>' +
            '<b class="num" data-amt="' + x.id + '">—</b><small>' + (x.symbol === "DAI" ? "稳定币，1 DAI = 1 美元" : x.haircut ? "按市价 " + x.haircut * 100 + "% 计：" + A.fmt(prices[i], 5) + " DAI（卖出扣 " + (100 - x.haircut * 100) + "%）" : "单价 " + A.fmt(prices[i], x.digits ? 2 : 5) + " DAI") + "</small></button>";
        }).join("") + "</div></section>" +
        '<section class="card" id="pay-card"><div class="card-head"><h2>' + (upgrade ? "付款升级" : "付款开通") + "</h2>" + (upgrade ? "" : '<a href="#/tree">先看看效果 →</a>') + "</div>" +
        '<div id="order-box"><button class="paybtn" id="go"></button>' +
        '<p class="note">点按钮后在钱包里确认一笔转账就行（只是转账，<b>不签名、不授权</b>），到账几秒钟自动开通' + (upgrade ? "高级" : "") + "。</p></div>" +
        '<p class="note" id="st"></p></section>' +
        '<p class="note">手机上请在 <b>OKX、Bitget Wallet、TokenPocket、MetaMask</b> 等钱包的「DApp 浏览器 / 发现」里打开 <b>ailgns.dev</b> 付款；没有钱包浏览器也可以按页面给的金额手动转账。</p>' +
        '<p class="note">本站为 AWAKE HELIX 官方认证的 AiLGNS OTC 服务站，会员费由本站收取。只收上面几种币，转错币或转错链无法开通，也无法退回。本站不会向你索取私钥或助记词，开通会员也不需要签名或授权；除了你自愿付的会员费，任何以本站名义要求转账、授权的都是诈骗。</p>';

      var st = document.getElementById("st"), go = document.getElementById("go"), polling = null, checked = null;
      function say(t, bad) { st.className = "note" + (bad ? " down" : ""); st.textContent = t; if (bad) AIL.errTip(st.textContent, st); }
      function addrNow() {
        if (upgrade) return m.addr;
        var v = (document.getElementById("mem-addr").value || "").trim().toLowerCase();
        return /^0x[0-9a-f]{40}$/.test(v) ? v : null;
      }
      function payLabel() {
        var n = needOf(pick);
        return n ? "付款 " + A.fmt(n, pick.digits) + " " + pick.symbol + "（" + CHAINS[pick.chain].name + "），" + (upgrade ? "升级高级 VIP" : "开通" + TIERS[want()].short + " VIP") : "这种币的价格暂时读不到";
      }
      function describe() {
        PAYS.forEach(function (x) { var n = needOf(x), el = app.querySelector('[data-amt="' + x.id + '"]'); if (el) el.textContent = n ? A.fmt(n, x.digits) : "—"; });
        var pu = document.getElementById("pay-usd"); if (!pu) return; // 已经离开会员页（价格刷新晚到）：不再更新，避免报错
        pu.textContent = "已按实时价格折算成 " + usdNow() + " 美元";
        app.querySelectorAll(".paybtn").forEach(function (b) { if (b.id === "go" || b.id === "q-pay") b.textContent = payLabel(); });
      }
      describe();
      app.querySelectorAll(".plan").forEach(function (b) {
        b.onclick = function () {
          plan = b.getAttribute("data-plan");
          app.querySelectorAll(".plan").forEach(function (x) { x.classList.toggle("on", x === b); });
          describe();
        };
      });
      app.querySelectorAll(".payopt").forEach(function (b) {
        b.onclick = function () {
          pick = method(b.getAttribute("data-m"));
          app.querySelectorAll(".payopt").forEach(function (x) { x.classList.toggle("on", x === b); });
          describe();
        };
      });
      // 开通或升级成功：达到想要的等级就跳走，否则说明还差多少
      function finish(addr, t, w, dest) { /* dest：成功后跳去哪；不给就照旧去结构图 */
        activate(addr, t);
        subnav();
        if (memAuto) { memAuto = false; renderMember(id); return; } // 自动查出来的：留在会员中心显示会员卡，不跳团队结构图
        if (w === "pro" && t.tier !== "pro") {
          say("已开通" + TIERS[t.tier].name + "（累计约 " + A.fmt(t.usd, 2) + " 美元）。升级高级还差约 " + A.fmt(PRO_USD - t.usd, 2) + " 美元。");
          setTimeout(function () { renderMember(id); }, 1500);
          return;
        }
        say(TIERS[t.tier].name + " 已开通！");
        setTimeout(function () { location.hash = dest || "#/tree"; }, 800);
      }
      // 查询：是会员就直接恢复；不是会员就在输入框下面直接给付款按钮
      var q = document.getElementById("mem-q"), qOut = document.getElementById("q-out");
      // 连过钱包：第 1 步地址框自动填当前钱包地址并自动查一次（客户不用再粘贴）；没连钱包或已有订单地址的照旧
      var memIn = document.getElementById("mem-addr"), memAuto = false;
      function memFill(acc) { if (acc && q && memIn && !memIn.value && document.body.contains(q) && !q.disabled) { memIn.value = acc; memAuto = true; q.click(); } }
      A.wallets.silent().then(function (w) { if (w && w !== leftAddr && A.isCurrent(id)) memFill(w); }).catch(function () {}); // 每次都现问钱包（授权过的不弹窗）：以前用别的页记着的地址，钱包里换了账户还是填老的
      if (q) q.onclick = function () {
        var a = addrNow();
        if (!a) { qOut.innerHTML = '<p class="note down">地址格式不对</p>'; return; }
        q.disabled = true;
        A.track("q_member");
        function showVol() { memberApi(a).then(function (srv) { var v = document.getElementById("q-vol"); if (v) v.innerHTML = volBox(srv); }).catch(function () {}); }
        qOut.innerHTML = '<p class="note">正在查这个地址的会员记录…（几秒钟）</p>';
        lookup(a).then(function (t) {
          q.disabled = false;
          if (!document.body.contains(qOut)) return; // 工单 #70：结果回来前客户已切到别的页，容器没了，直接忽略（原来会报 q-pay 为 null）
          if (t && t.tier) { qOut.innerHTML = '<p class="note up">这个地址已经是' + TIERS[t.tier].name + "，正在恢复…</p>"; return finish(a, t, t.tier, "#/growth/" + a); } /* 站长 2026-11-19：输入地址点「查询」、查到是会员 → 直接跳到这个地址的「团队新增业绩」（以前跳结构图）；付款开通成功后的跳转没动 */
          checked = a;
          qOut.innerHTML = '<div class="q-pay"><p>这个地址<b>还不是会员</b>，可以直接付款开通：</p><button class="paybtn" id="q-pay"></button>' +
            '<p class="muted">想换等级或换币种，在下面选好再点付款。</p></div><div id="q-vol"></div>';
          showVol();
          describe();
          var qp = document.getElementById("q-pay"); if (qp) qp.onclick = function () { start(this); };
        }, function (e) {
          q.disabled = false;
          if (e && e.message === "TRANSFERRED") { qOut.innerHTML = '<p class="note down">这个地址的会员已转赠给 ' + A.esc(e.to) + '，请用新地址查询。</p>'; return; }
          qOut.innerHTML = '<p class="note down">' + A.esc(walletError(e)) + '</p><div id="q-vol"></div>';
          showVol(); // 付款记录读不到时，至少让客户看到自己的成交够不够
        });
      };

      // 订单：一般直接弹钱包付款；没有钱包时显示手动转账的金额和地址
      function stop() { if (polling) clearInterval(polling); polling = null; }
      function showOrder(o, autoPay) {
        var x = method(o.method), c = CHAINS[x.chain], box = document.getElementById("order-box"), hasWallet = A.wallets.list().length > 0;
        var hm = A.timeBJ(o.expires) + "（北京时间）"; // 客户主要在国内，时间一律按北京时间显示
        var manual = '<div class="ob-line"><span class="muted">在</span><b>' + c.name + ' 链</b><span class="muted">转</span><b>' + x.symbol + '</b><span class="muted">（合约 ' + A.short(x.token) + "）</span></div>" +
          (x.symbol === c.gas ? '<div class="muted" style="margin-top:10px">钱包里自带的 DAI 只能付 Gas，转不出去。请先在钱包里用这个合约地址添加代币 DAI，再从它转：</div><div class="copy"><span class="mono">' + x.token + '</span><button class="ghost" id="ob-ct">复制</button></div>' : "") +
          '<div class="ob-amt"><b class="num">' + o.amount + "</b><span>" + x.symbol + '</span><button class="ghost" id="ob-ca">复制金额</button></div>' +
          '<div class="ob-warn">金额必须<b>一模一样</b>，最后几位小数是这笔订单的识别码，多一位少一位都认不到；不要从交易所直接提币（会扣手续费）</div>' +
          '<div class="muted" style="margin-top:10px">收款地址</div><div class="copy"><span class="mono">' + RECEIVER + '</span><button class="ghost" id="ob-cr">复制</button></div>';
        box.innerHTML = '<div class="order-box">' +
          '<dl class="dl"><dt>会员地址</dt><dd>' + A.addrLink(o.target) + "</dd><dt>开通</dt><dd>" + (o.plan === "pro" || upgrade ? TIERS.pro.name : TIERS.basic.name) + "</dd><dt>金额</dt><dd><b>" + o.amount + " " + x.symbol + "</b>（" + c.name + " 链）</dd><dt>有效期</dt><dd>" + hm + " 前付款</dd></dl>" +
          (hasWallet ? '<button class="paybtn" id="ob-pay">用钱包付款 ' + o.amount + " " + x.symbol + "</button>" +
            '<details class="ob-tx"><summary>不想在这里付？用其他钱包手动转账</summary>' + manual + "</details>"
            : '<button class="paybtn" id="ob-open">在钱包 App 里打开，一键付款</button><p class="note">这里连不了钱包，点上面的按钮会跳到你的钱包 App 并打开这一页，订单会保留。也可以按下面的金额，用任何钱包手动转账：</p>' + manual) +
          '<details class="ob-tx"><summary>已经转了，但一直没到账？</summary><div class="copy" style="margin-top:8px"><input id="ob-h" class="mono" placeholder="贴交易哈希 0x…" spellcheck="false"><button class="ghost" id="ob-hgo">核对</button></div></details>' +
          '<button class="ghost" id="ob-new" style="margin-top:12px;padding:8px 14px">换等级 / 换币种，重新下单</button></div>';
        document.getElementById("ob-ca").onclick = function () { copyText(o.amount, this); };
        document.getElementById("ob-cr").onclick = function () { copyText(RECEIVER, this); };
        var ct = document.getElementById("ob-ct"); if (ct) ct.onclick = function () { copyText(x.token, this); };
        document.getElementById("ob-new").onclick = function () { saveOrder(null); stop(); renderMember(id); };
        var pb = document.getElementById("ob-pay"), ob = document.getElementById("ob-open");
        if (ob) ob.onclick = function () { A.wallets.openIn(); };
        function walletPay() {
          pb.disabled = true;
          payOrder(o, say).then(function (hash) { say("已确认，正在开通…"); return poll(hash); }).catch(function (e) { say(walletError(e), true); pb.disabled = false; pb.textContent = "重新付款 " + o.amount + " " + x.symbol; });
        }
        if (pb) pb.onclick = walletPay;
        document.getElementById("ob-hgo").onclick = function () {
          var h = (document.getElementById("ob-h").value.match(/0x[0-9a-fA-F]{64}/) || [])[0];
          if (!h) { say("交易哈希格式不对", true); return; }
          say("正在核对…");
          poll(h.toLowerCase()).then(function (paid) { if (!paid) say("这笔交易对不上：要在 " + c.name + " 链上转 " + o.amount + " " + x.symbol + " 到收款地址", true); });
        };
        var w = upgrade || o.plan === "pro" ? "pro" : "basic";
        function poll(tx) {
          if (!A.isCurrent(id)) { stop(); return Promise.resolve(false); }
          return checkOrder(o, tx).then(function (d) {
            if (d.error) throw new Error(d.error);
            if (!d.paid) return false;
            stop();
            saveOrder(null);
            say("已收到 " + o.amount + " " + x.symbol + "，正在开通…");
            return lookup(o.target).then(function (t) {
              if (!t || !t.tier) throw new Error("已收到付款，但累计金额还不够开通，请联系站长");
              finish(o.target, t, w);
              return true;
            });
          }).catch(function (e) { say(walletError(e), true); return false; });
        }
        stop();
        polling = setInterval(function () { poll(); }, 10000);
        document.getElementById("pay-card").scrollIntoView({ behavior: "smooth", block: "start" });
        if (pb && autoPay) walletPay();
        else poll();
      }
      if (po && (!upgrade || po.target === m.addr)) { plan = po.plan || plan; showOrder(po, false); say("你有一笔还没付完的订单，点按钮付款，或者按金额手动转账。"); }

      // 点付款：核对地址 → 下单（拿到专属金额）→ 直接弹钱包付款
      function start(btn) {
        var a = addrNow(), w = want();
        if (!a) {
          say("请先填写要开通会员的地址", true);
          var el = document.getElementById("mem-addr");
          if (el) { el.focus(); el.scrollIntoView({ behavior: "smooth", block: "center" }); }
          return;
        }
        btn.disabled = true;
        var ask = upgrade ? m.part : checked !== a; // 初级会员的付款记录上次没查全：补差价之前先查全
        say(ask ? "正在核对这个地址有没有开通过…" : "正在生成订单…");
        (ask ? lookup(a, false, w === "pro") : Promise.resolve(null)).then(function (t) {
          if (t && t.tier && (t.tier === "pro" || w === "basic")) { finish(a, t, w); throw null; }
          if (t && t.tier) { activate(a, t); upgrade = true; m = member(); describe(); } // 已是初级：接着补差价
          var n = needOf(pick);
          if (!n) throw new Error("这种币的价格暂时读不到，换一种付款方式");
          var old = pendingOrder();
          if (old && old.target === a && old.method === pick.id && old.plan === w && old.expires - Date.now() > 3600000) return old; // 同样的订单接着用
          return fetch("/api/member", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "order", target: a, method: pick.id, amount: n.toFixed(pick.digits), usd: usdNow() }) }).then(function (r) { return r.json(); });
        }).then(function (o) {
          if (o.error) throw new Error(o.error);
          o.plan = w;
          saveOrder(o);
          say("");
          showOrder(o, true);
        }).catch(function (e) {
          if (e === null) return; // 已经开通，直接跳转
          say(e && e.message === "TRANSFERRED" ? "这个地址的会员已经转赠给 " + (e.to || "别的地址") + "，这个地址不能再开通会员；请换一个地址" : e && e.unread ? "以前的付款记录没查全（网络不稳），怕你重复付款，先没有下单。请换个网络再点一次。" : walletError(e), true); btn.disabled = false;
        });
      }
      go.onclick = function () { start(go); };
      if (upgrade) fillVol(m.addr);
    }, function () {
      if (A.isCurrent(id)) app.innerHTML = head + '<div class="card err">价格暂时读不到，请稍后刷新。</div>';
    });
  }
  function memberCard(m) {
    var pays = (m.payments || []).map(function (p) {
      var pm = method(p.method), pc = CHAINS[p.chain || "anubis"], pre = p.inheritFrom ? "由 " + A.short(p.inheritFrom) + " 转赠：" : "";
      if (p.method === "manual" || p.method === "gift" || p.method === "otc") { var ref = p.ref || p.tx || ""; return pre + A.esc(p.note || "赠送") + (/^0x/.test(ref) ? ' <a target="_blank" rel="noopener" href="' + pc.explorer + "/tx/" + ref + '">交易 ↗</a>' : ""); }
      return pre + show(pm, p.paid) + "（" + pc.name + '） <a target="_blank" rel="noopener" href="' + pc.explorer + "/tx/" + p.tx + '">交易 ↗</a>';
    }).join("<br>") + (m.payments && m.payments.length > 1 ? "<br><span class=\"muted\">累计约 " + A.fmt(m.usd, 2) + " 美元</span>" : "");
    var t = m.tier;
    var mcard = '<div class="mcard mcard-' + t + '"><div class="mcard-shine"></div>' +
      '<div class="mcard-top"><span class="mcard-brand">AiLGNS 服务站 · MEMBERSHIP</span><span class="mcard-ok">✓ 已验证</span></div>' +
      '<div class="mcard-main">' + vipEmblem(t, 64) + '<div><div class="mcard-tier">' + (t === "pro" ? "高级 VIP" : "初级 VIP") + "</div>" +
      '<div class="mcard-sub">' + (t === "pro" ? "尊享级 · 终生会员" : "永久会员") + "</div></div></div>" +
      '<div class="mcard-foot"><span class="mono">' + A.short(m.addr) + "</span><span>" + (t === "pro" ? "终生有效" : "永久有效") + "</span></div></div>";
    return '<section class="card">' + mcard + '<dl class="dl" style="margin-top:16px">' +
      "<dt>会员地址</dt><dd>" + A.addrLink(m.addr) + "</dd><dt>付款</dt><dd>" + (pays || "—") + "</dd></dl>" +
      '<div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap"><a class="btn" style="padding:10px 18px" href="#/tree">去画结构图 →</a><a class="ghost" style="padding:10px 18px" href="#/calc">算力收益计算器 →</a><button class="ghost" id="logout" style="padding:10px 18px">换个地址</button>' +
      (m.inheritFrom || (m.payments || []).some(function (p) { return p && p.inheritFrom; }) ? "" : '<button class="ghost" id="xfer-open" style="padding:10px 18px">转赠给其他地址</button>') + "</div>" + // 付款记录带 inheritFrom 的也算（本机存的老记录没有 inheritFrom 这一项）
      '<div id="xfer-box" hidden></div><div id="mc-vol"></div>' +
      '<p class="note">换手机、换浏览器时，在会员中心填会员地址点「查询」就能恢复，不用重复付款，也不用连接钱包。</p></section>';
  }
  // 会员卡下面补上 OTC 累计成交进度（页面画完后异步填）
  function fillVol(addr) {
    memberApi(addr).then(function (srv) { var v = document.getElementById("mc-vol"); if (v) v.innerHTML = volBox(srv); }).catch(function () {});
  }
  // 会员转赠：原地址的钱包签一条文字（不是交易、不花 Gas），服务器核对后把会员记到新地址；每个地址只能转出一次、接收一次，不可撤销
  // 文字模板必须和 functions/api/member.js 里的一字不差
  function transferText(from, to, day) { return "AiLGNS 服务站会员转赠\n把地址 " + from + " 的会员（含 VIP 等级和 OTC 累计成交）永久转赠给地址 " + to + "。\n转赠后原地址不再是会员，此操作不可撤销。\n日期：" + day; }
  function utf8hex(str) { var b = unescape(encodeURIComponent(str)), h = "0x"; for (var i = 0; i < b.length; i++) h += b.charCodeAt(i).toString(16).padStart(2, "0"); return h; }
  document.addEventListener("click", function (e) {
    if (!e.target.closest || !e.target.closest("#xfer-open")) return;
    var box = document.getElementById("xfer-box"), m = member();
    if (!box || !m) return;
    box.hidden = false;
    box.innerHTML = '<div class="xfer"><h3>转赠会员给其他地址</h3><p class="muted">适合用小号交易、大号使用的情况。转赠后<b>本地址不再是会员</b>，VIP 等级和 OTC 累计成交都归新地址；每个地址只能转出一次、接收一次，<b>不可撤销</b>。需要用本会员地址 ' + A.short(m.addr) + ' 的钱包签一条文字确认（只是签名，不是转账，不花 Gas）。</p>' +
      '<div class="addr-box"><input id="xfer-to" class="mono" placeholder="粘贴接收会员的新地址" autocomplete="off" spellcheck="false"><button id="xfer-go">签名并转赠</button></div><p class="note" id="xfer-st"></p></div>';
    var st = document.getElementById("xfer-st");
    function say(t, bad) { st.className = "note" + (bad ? " down" : ""); st.innerHTML = t; if (bad) AIL.errTip(st.textContent, st); }
    document.getElementById("xfer-go").onclick = function () {
      var btn = this, to = (document.getElementById("xfer-to").value || "").trim().toLowerCase(), from = m.addr;
      if (!A.isAddr(to)) { say("新地址格式不对", true); return; }
      if (to === from) { say("不能转赠给自己", true); return; }
      if (!(A.sure2 || confirm)("确认把 " + A.short(from) + " 的会员永久转赠给 " + A.short(to) + " 吗？转赠后本地址不再是会员，不可撤销。")) return;
      btn.disabled = true;
      var day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), text = transferText(from, to, day), eth;
      say("🔒 只读地址，不动你的币。请在钱包确认连接");
      A.wallets.choose().then(function (p) { eth = p; return AIL.wallets.ask(eth, { method: "eth_requestAccounts" }); }).then(function (a) {
        var cur = String(a[0] || "").toLowerCase();
        if (cur !== from) throw new Error("钱包当前地址是 " + A.short(cur) + "，请切换到会员地址 " + A.short(from) + " 再试");
        say("请在钱包里签名确认转赠（只是签名，不花 Gas）…");
        return AIL.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(text), from] });
      }).then(function (sig) {
        say("正在核对签名…");
        return fetch("/api/member", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "transfer", from: from, to: to, day: day, sig: sig }) }).then(function (r) { return r.json(); });
      }).then(function (r) {
        if (r.error) throw new Error(r.error);
        logout(); rosterDrop(from);
        say("✅ 已转赠给 " + A.short(to) + "。让对方在会员中心填新地址点「查询」就能使用。本地址已不再是会员。");
        setTimeout(function () { A.ownOnly = null; subnav(); window.dispatchEvent(new HashChangeEvent("hashchange")); }, 4000);
      }).catch(function (e) { say(walletError(e), true); btn.disabled = false; });
    };
  });
  // 退出按钮：页面会重画（比如价格读完后），所以在 document 上统一监听，按钮换了也照样有效
  document.addEventListener("click", function (e) {
    if (!e.target.closest || !e.target.closest("#logout")) return;
    e.preventDefault();
    leftAddr = (member() || {}).addr || ""; // 刚换下来的这个地址不自动填回去：以前钱包还连着它，一点「换个地址」马上又填回来、查出来，等于换不掉
    logout();
    A.ownOnly = null;
    subnav();
    window.dispatchEvent(new HashChangeEvent("hashchange")); // 重新渲染当前页面
  });
  // 初级会员看到的高级功能按钮上加个小标记
  function proMark(b) { if (b && member() && !isPro() && !b.querySelector(".vip-mini")) b.insertAdjacentHTML("beforeend", ' <span class="vip-mini">高级</span>'); }
  // 高级专属：初级会员点导出时弹出升级提示
  function proOnly(fn) {
    return function () {
      if (!member() || isPro()) return fn.apply(this, arguments);
      var box = document.createElement("div");
      box.className = "modal";
      box.innerHTML = '<div class="modal-box"><div class="card-head"><h2>高级 VIP 专属</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
        "<p>导出图片、完整名单和表格是 " + TIERS.pro.name + " 的功能。你已付 " + FEE_USD + " 美元，补 <b>" + (PRO_USD - FEE_USD) + " 美元</b>差价即可终生升级。</p>" + perkList("pro") +
        '<a class="btn" href="#/member" data-close style="padding:12px 18px;text-align:center">去升级 →</a></div>';
      document.body.appendChild(box);
      box.addEventListener("click", function (e) { if (e.target === box || e.target.closest("[data-close]")) box.remove(); });
    };
  }

  // ---------- 页面：结构图 ----------
  var NODE_W = 220, NODE_H = 66, GAP_X = 64, GAP_Y = 14, MAX_CHILDREN = 30;
  var COLORS = { bg: "#f8f7fc", node: "#ffffff", line: "#d5b9f5", text: "#191839", muted: "#848298", gold: "#7027d9", up: "#16a34a", chip: "#f3ebff" };

  function loadNode(a) {
    return Promise.all([A.api("/community/" + a), A.api("/level/" + a).catch(function () { return null; })]).then(function (r) {
      var c = r[0], l = r[1];
      return { a: a.toLowerCase(), level: l ? l.level : 0, team: A.n(c.team), power: A.n(c.teamActivePower), self: l ? A.n(l.selfPower) : 0, direct: A.n(c.direct), children: null, expanded: false };
    });
  }
  function loadChildren(node) {
    return A.allReferrals(node.a, 300).then(function (refs) {
      return A.pool(refs.list, 6, loadNode).then(function (kids) {
        kids = kids.filter(Boolean).sort(function (x, y) { return y.power - x.power || y.team - x.team; });
        // 没有团队、没有等级的直推不单独画，合并成一个"还有 N 个"
        var shown = kids.filter(function (k) { return k.team > 0 || k.level > 0; }).slice(0, MAX_CHILDREN);
        node.more = Math.max(0, refs.total - shown.length);
        node.children = shown;
        node.children.forEach(function (k, i) { k.zone = i < 3 && k.power > 0 ? i + 1 : 0; });
      });
    });
  }

  // 完整团队结构：服务器已经算好每个人的上级、算力、等级（/api/tree，存在 KV 里，一般 0.1 秒内返回）
  // 8 万个地址以上的超大团队：GitHub Actions 生成压缩二进制文件，从 /api/bigtree 下载
  // 服务器暂时不可用时，退回到旧办法：拿团队名单，在浏览器里批量读算力和等级
  // 结果统一是 A.treeMap.team() 的定长数组结构
  var POWER_OF = "0x4f343040"; // totalPowerOf(address)：已登记算力（含排队中的），和官方「团队算力」口径接近
  function fullTree(root, progress) {
    return fetch("/api/tree?root=" + root + (isPro() ? "&tier=pro" : "")).then(function (r) {
      if (!r.ok) throw new Error("tree " + r.status);
      return r.json();
    }).then(function (t) {
      if (t.big) return bigTree(root, progress);
      if (t.v !== 3) throw new Error("old tree format");
      return fromList(root, t.list, [t.rootPower].concat(t.list.map(function (x) { return x[4]; })), [t.rootLevel].concat(t.list.map(function (x) { return x[5]; })), t.at);
    }).catch(function (e) { if (e && e.building) throw e; return fullTreeInBrowser(root, progress); });
  }
  // 超大团队：边下载边显示进度；还没生成好时抛出 {building: true}
  function bigTree(root, progress) {
    if (progress) progress("团队超过 8 万个地址，正在下载完整数据…");
    return fetch("/api/bigtree?root=" + root).then(function (r) {
      if (r.status === 404) throw { building: true };
      if (!r.ok) throw new Error("bigtree " + r.status);
      if (!r.body || !r.body.getReader) return r.arrayBuffer();
      var reader = r.body.getReader(), parts = [], got = 0;
      return (function pump() {
        return reader.read().then(function (x) {
          if (x.done) {
            var out = new Uint8Array(got), o = 0;
            parts.forEach(function (p) { out.set(p, o); o += p.length; });
            return out.buffer;
          }
          parts.push(x.value); got += x.value.length;
          if (progress) progress("正在下载团队数据… " + (got / 1048576).toFixed(1) + " MB");
          return pump();
        });
      })();
    }).then(function (buf) {
      if (progress) progress("正在整理团队结构…");
      return A.treeMap.fromBinary(buf);
    });
  }
  // list：[地址, 直推线, 层级, 上级位置(-1=root)]；pw / lv：按 [root].concat(list) 的顺序
  function fromList(root, list, pw, lv, at) {
    var n = list.length + 1, parent = new Int32Array(n), self = new Float64Array(n), level = new Uint8Array(n);
    parent[0] = -1; self[0] = pw[0] || 0; level[0] = lv ? lv[0] || 0 : 0;
    list.forEach(function (x, i) { parent[i + 1] = x[3] + 1; self[i + 1] = pw[i + 1] || 0; level[i + 1] = lv ? lv[i + 1] || 0 : 0; });
    return A.treeMap.team({ n: n, addr: A.treeMap.hexBytes([root].concat(list.map(function (x) { return x[0]; }))), parent: parent, self: self, level: level, at: at });
  }
  function fullTreeInBrowser(root, progress) {
    return fetch("/api/team?root=" + root).then(function (r) {
      if (!r.ok) throw new Error("team " + r.status);
      return r.json();
    }).then(function (c) {
      if (c.v !== 2) throw new Error("old team format");
      var all = [root].concat(c.list.map(function (x) { return x[0]; }));
      if (progress) progress("正在读取 " + A.fmt(all.length) + " 个地址的算力…");
      var calls = all.map(function (a) { return ["eth_call", [{ to: POWER, data: POWER_OF + A.pad(a) }, "latest"]]; }), chunks = [];
      for (var i = 0; i < calls.length; i += 300) chunks.push(calls.slice(i, i + 300));
      return A.pool(chunks, 4, batchRpc).then(function (parts) {
        var pw = [].concat.apply([], parts).map(function (h) { return h ? Number(BigInt(h.slice(0, 66))) / 1e18 : 0; });
        var D = fromList(root, c.list, pw, null, c.at);
        // 只给团队算力够大的人查官方等级（P1 至少要三个区各 5 万 DAI）
        var big = [];
        for (var j = 0; j < D.n; j++) if (D.power[j] >= 300000) big.push(j);
        big = big.sort(function (x, y) { return D.power[y] - D.power[x]; }).slice(0, 120);
        if (progress) progress("正在读取等级…");
        return A.pool(big, 6, function (j) {
          return A.api("/level/" + D.addr(j)).then(function (l) { D.level[j] = l.level || 0; }, function () {});
        }).then(function () { return D; });
      });
    });
  }

  // 从左到右的树：每个节点占的高度 = 展开后的叶子数
  function layout(root) {
    var nodes = [], edges = [], y = 0;
    function walk(n, depth) {
      n.x = depth * (NODE_W + GAP_X);
      var kids = n.expanded && n.children ? n.children.slice() : [];
      if (n.expanded && n.more) kids.push({ moreOf: n, count: n.more, x: 0 });
      if (!kids.length) { n.y = y; y += NODE_H + GAP_Y; }
      else {
        kids.forEach(function (k) { if (k.moreOf) { k.x = (depth + 1) * (NODE_W + GAP_X); k.y = y; y += NODE_H + GAP_Y; nodes.push(k); } else walk(k, depth + 1); edges.push([n, k]); });
        n.y = (kids[0].y + kids[kids.length - 1].y) / 2;
      }
      nodes.push(n);
    }
    walk(root, 0);
    return { nodes: nodes, edges: edges, w: Math.max.apply(null, nodes.map(function (n) { return n.x; })) + NODE_W, h: y - GAP_Y };
  }

  function nodeSvg(n, root) {
    var e = A.esc;
    if (n.moreOf) {
      return '<g transform="translate(' + n.x + "," + n.y + ')"><rect width="' + NODE_W + '" height="' + NODE_H + '" rx="10" fill="none" stroke="' + COLORS.line + '" stroke-dasharray="5 4"/>' +
        '<text x="14" y="28" fill="' + COLORS.muted + '" font-size="13">还有 ' + A.fmt(n.count) + " 个直推</text>" +
        '<text x="14" y="48" fill="' + COLORS.muted + '" font-size="12">团队较小，没有画出（可用定位查找）</text></g>';
    }
    var stroke = n.hl ? "#a014f8" : n === root ? COLORS.gold : n.level ? COLORS.gold : COLORS.line;
    var badge = n.level ? "P" + n.level : "—";
    var zone = n.zone ? ["一区", "二区", "三区"][n.zone - 1] : "";
    var s = '<g class="node" data-a="' + n.a + '" transform="translate(' + n.x + "," + n.y + ')" style="cursor:' + (n.direct ? "pointer" : "default") + '">' +
      "<title>" + e(n.a) + "\n团队 " + A.fmt(n.team) + " 个地址 · 团队入金 " + A.fmt(A.toDai(n.power)) + " DAI · 直推 " + A.fmt(n.direct) + "</title>" +
      (n.hl ? '<rect x="-6" y="-6" width="' + (NODE_W + 12) + '" height="' + (NODE_H + 12) + '" rx="14" fill="rgba(255,122,26,.16)"/>' : "") +
      '<rect width="' + NODE_W + '" height="' + NODE_H + '" rx="10" fill="' + (n.hl ? "#f3ebff" : COLORS.node) + '" stroke="' + stroke + '" stroke-width="' + (n.hl ? 3 : n === root ? 2 : 1.2) + '"/>' +
      '<text x="14" y="23" fill="' + COLORS.text + '" font-size="13" font-family="ui-monospace,Menlo,Consolas,monospace" font-weight="600">' + A.short(n.a) + "</text>" +
      '<rect x="' + (NODE_W - 48) + '" y="9" width="36" height="19" rx="5" fill="' + (n.level ? COLORS.gold : COLORS.chip) + '"/>' +
      '<text x="' + (NODE_W - 30) + '" y="23" text-anchor="middle" fill="' + (n.level ? "#fff" : COLORS.muted) + '" font-size="12" font-weight="700">' + badge + "</text>" +
      (zone ? '<text x="' + (NODE_W - 56) + '" y="23" text-anchor="end" fill="' + COLORS.gold + '" font-size="11">' + zone + "</text>" : "") +
      '<text x="14" y="43" fill="' + COLORS.muted + '" font-size="12">团队 <tspan fill="' + COLORS.text + '">' + A.fmt(n.team) + '</tspan> 个地址 · 入金 <tspan fill="' + COLORS.text + '">' + A.wan(A.toDai(n.power)).replace(" ", "") + "</tspan> DAI</text>" +
      '<text x="14" y="59" fill="' + COLORS.muted + '" font-size="12">直推 ' + A.fmt(n.direct) + (n.self ? " · 个人入金 " + A.wan(A.toDai(n.self)).replace(" ", "") : "") + "</text>";
    if (n.direct) { // 右边的 + / −：手机上手指好点，做大一点
      var open = n.expanded, plusFill = n.coach ? COLORS.gold : open ? COLORS.bg : "#f3ebff";
      s += (n.coach ? '<circle class="coach-ring" cx="' + NODE_W + '" cy="' + NODE_H / 2 + '" r="15" fill="none" stroke="' + COLORS.gold + '" stroke-width="3"/>' : "") +
        '<circle cx="' + NODE_W + '" cy="' + NODE_H / 2 + '" r="14" fill="' + plusFill + '" stroke="' + (n.coach ? COLORS.gold : "#d5b9f5") + '" stroke-width="1.5"/>' +
        '<text x="' + NODE_W + '" y="' + (NODE_H / 2 + 6) + '" text-anchor="middle" fill="' + (n.coach ? "#fff" : COLORS.gold) + '" font-size="19" font-weight="700">' + (n.loading ? "…" : open ? "−" : "+") + "</text>";
    }
    return s + "</g>";
  }

  function treeSvg(root) {
    var L = layout(root), pad = 24;
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (L.w + pad * 2) + '" height="' + (L.h + pad * 2) + '" viewBox="' + -pad + " " + -pad + " " + (L.w + pad * 2) + " " + (L.h + pad * 2) + '" font-family="-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif">' +
      '<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="' + COLORS.line + '"/></marker></defs>';
    L.edges.forEach(function (e) {
      var a = e[0], b = e[1], x1 = a.x + NODE_W + 10, y1 = a.y + NODE_H / 2, x2 = b.x - 2, y2 = b.y + NODE_H / 2, mx = (x1 + x2) / 2;
      s += '<path d="M' + x1 + "," + y1 + " C" + mx + "," + y1 + " " + mx + "," + y2 + " " + x2 + "," + y2 + '" fill="none" stroke="' + COLORS.line + '" stroke-width="1.4" marker-end="url(#arr)"/>';
    });
    L.nodes.forEach(function (n) { s += nodeSvg(n, root); });
    return { svg: s + "</svg>", w: L.w + pad * 2, h: L.h + pad * 2 };
  }

  // 平移缩放：鼠标拖动、滚轮缩放、双指缩放
  function panZoom(box, inner) {
    var k = 1, tx = 0, ty = 0, pts = {}, last = null, moved = false;
    function apply() { inner.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + k + ")"; }
    function zoomAt(f, cx, cy) {
      var nk = Math.min(3, Math.max(0.15, k * f));
      tx = cx - (cx - tx) * nk / k; ty = cy - (cy - ty) * nk / k; k = nk; apply();
    }
    box.addEventListener("wheel", function (e) {
      e.preventDefault();
      var r = box.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    box.addEventListener("pointerdown", function (e) { pts[e.pointerId] = [e.clientX, e.clientY]; moved = false; last = null; });
    box.addEventListener("pointermove", function (e) {
      if (!pts[e.pointerId]) return;
      var ids = Object.keys(pts), prev = pts[e.pointerId];
      pts[e.pointerId] = [e.clientX, e.clientY];
      if (ids.length === 1) {
        var dx = e.clientX - prev[0], dy = e.clientY - prev[1];
        if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
        if (moved) { try { box.setPointerCapture(e.pointerId); } catch (x) { /* 苹果手机手指已抬起时会报错，不影响拖动 */ } tx += dx; ty += dy; apply(); }
      } else if (ids.length === 2) {
        var p = pts[ids[0]], q = pts[ids[1]], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        var r = box.getBoundingClientRect();
        if (last) zoomAt(d / last, (p[0] + q[0]) / 2 - r.left, (p[1] + q[1]) / 2 - r.top);
        last = d; moved = true;
      }
    });
    function up(e) { delete pts[e.pointerId]; if (Object.keys(pts).length < 2) last = null; }
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", up);
    return {
      zoom: function (f) { zoomAt(f, box.clientWidth / 2, box.clientHeight / 2); },
      // 优先看得清：最小缩到 0.5，太高的树从顶部开始，往下拖着看
      // focusY：图太高放不下时，把这一行（一般是自己）放在屏幕中间
      fit: function (w, h, focusY) {
        k = Math.max(0.5, Math.min(1, (box.clientWidth - 16) / w, (box.clientHeight - 16) / h));
        tx = Math.max(8, (box.clientWidth - w * k) / 2);
        ty = h * k < box.clientHeight ? (box.clientHeight - h * k) / 2 : focusY ? Math.min(8, Math.max(box.clientHeight - h * k - 8, box.clientHeight / 2 - focusY * k)) : 8;
        apply();
      },
      center: function (x, y, nk) {
        k = nk || Math.max(k, 0.9);
        tx = box.clientWidth / 2 - x * k; ty = box.clientHeight / 2 - y * k; apply();
      },
      shift: function (dx, dy) { tx += dx * k; ty += dy * k; apply(); }, // 画布坐标里移动 (dx, dy)
      // 从画布 x 开始、宽 w 的一段如果右边超出屏幕，就往左挪，但 x 不移出左边
      showRight: function (x, w) {
        var right = tx + (x + w) * k, over = right - (box.clientWidth - 8);
        if (over > 0) { tx -= Math.min(over, tx + x * k - 8); apply(); }
      },
      wasDrag: function () { return moved; }
    };
  }

  // 导出一张完整长图：当前展开的整棵树画在一张图上。
  // 手机浏览器一张画布最多约 1600 万像素（iPhone 的上限），边长最多 3.2 万像素，超出就整体缩小；缩得太小时提示字会偏小
  var MAX_AREA = 16000000, MAX_SIDE = 32000, HEAD = 72;
  function renderImages(root) {
    var t = treeSvg(root), count = 0;
    (function walk(n) { count++; if (n.expanded && n.children) n.children.forEach(walk); })(root);
    var w = t.w, h = t.h + HEAD;
    var scale = Math.min(2, 2400 / w, MAX_SIDE / h, Math.sqrt(MAX_AREA / (w * h)));
    var svg = t.svg.replace("<svg ", '<svg style="background:' + COLORS.bg + '" ');
    return new Promise(function (ok, fail) {
      var img = new Image();
      img.onload = function () {
        var W = Math.round(w * scale), H = Math.round(h * scale), c = document.createElement("canvas");
        c.width = W; c.height = H;
        var g = c.getContext("2d"), font = "-apple-system, PingFang SC, Microsoft YaHei, sans-serif";
        g.fillStyle = COLORS.bg; g.fillRect(0, 0, W, H);
        g.save(); g.scale(scale, scale);
        // 顶部标题
        g.fillStyle = COLORS.gold; g.fillRect(0, 0, w, 5);
        g.fillStyle = COLORS.text; g.font = "800 22px " + font; g.fillText("团队结构图", 24, 38);
        g.fillStyle = COLORS.muted; g.font = "500 14px " + font;
        g.fillText(A.short(root.a) + " · 团队 " + A.fmt(root.team) + " 个地址 · 团队入金 " + A.wan(A.toDai(root.power)).replace(" ", "") + " DAI · 图中展开了 " + A.fmt(count) + " 个地址", 24, 60);
        g.drawImage(img, 0, HEAD, t.w, t.h);
        g.restore();
        g.font = "600 " + Math.max(11, Math.round(13 * scale)) + "px " + font; g.fillStyle = "rgba(112, 39, 217, .6)"; g.textAlign = "right";
        g.fillText("AiLGNS 服务站 · ailgns.dev", W - 16, H - 14);
        var url = c.toDataURL("image/jpeg", 0.9);
        ok({ urls: [url], note: scale < 0.45 ? "展开的内容很多，为了放进一张图整体缩小了，图里的字会偏小，放大看。想要字更清楚，可以先「收起」一部分再导出。" : "" });
      };
      img.onerror = function () { fail(new Error("图片生成失败：展开的内容太多，请先收起一部分再导出")); };
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
  }
  function dataUrlFile(url, name) {
    var bin = atob(url.split(",")[1]), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new File([arr], name, { type: "image/jpeg" });
  }
  // 导出图片弹窗：make() 返回图片 dataURL 列表；手机长按保存或分享到微信
  function exportModal(name, make) {
    var box = document.createElement("div");
    box.className = "modal";
    box.innerHTML = '<div class="modal-box export-box"><div class="card-head"><h2>导出图片</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div><div class="loading">正在生成图片…</div></div>';
    document.body.appendChild(box);
    box.addEventListener("click", function (e) { if (e.target === box || e.target.closest("[data-close]")) box.remove(); });
    function show(res) {
      var urls = res.urls || res, note = res.note || "";
      var files = urls.map(function (u, i) { return dataUrlFile(u, name + (urls.length > 1 ? "-" + (i + 1) : "") + ".jpg"); });
      var canShare = navigator.canShare && navigator.canShare({ files: files });
      box.querySelector(".modal-box").innerHTML = '<div class="card-head"><h2>导出图片' + (urls.length > 1 ? "（共 " + urls.length + " 张）" : "") + '</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
        '<div class="export-tip"><b>手机：长按图片</b> → 保存到相册，或发送给微信好友。导出的是当前展开的整棵树：想导出哪些人，先展开到哪里。' + (note ? '<br><span class="down">' + A.esc(note) + "</span>" : "") + "</div>" +
        '<div class="export-actions">' + (canShare ? '<button id="ex-share">分享 / 保存到相册</button>' : "") + '<button class="ghost" id="ex-dl">下载到电脑</button></div>' +
        '<div class="export-imgs">' + urls.map(function (u, i) { return '<img src="' + u + '" alt="团队结构图 第 ' + (i + 1) + ' 张">'; }).join("") + "</div>";
      var sh = document.getElementById("ex-share");
      if (sh) sh.onclick = function () { navigator.share({ files: files, title: "团队结构图" }).catch(function () {}); };
      document.getElementById("ex-dl").onclick = function () {
        urls.forEach(function (u, i) {
          var a = document.createElement("a");
          a.href = u; a.download = files[i].name;
          document.body.appendChild(a); a.click(); a.remove();
        });
      };
    }
    setTimeout(function () {
      Promise.resolve().then(make).then(show, function (e) {
        var l = box.querySelector(".loading");
        if (l) { l.className = "card err"; l.textContent = (e && e.message) || "图片生成失败"; }
      });
    }, 30);
  }
  function exportPng(root) { exportModal("AiLGNS团队-" + root.a.slice(2, 8), function () { return renderImages(root); }); }
  // 完整名单表格：每个地址的上级、层级、所属直推线、直推、团队地址数和算力（大团队分块拼，避免一个超长字符串）
  function exportCsv(D) {
    var line = new Int32Array(D.n), parts = ["\ufeff地址,上级,第几层,所属直推线,直推地址数,团队地址数,个人入金DAI,团队入金DAI\n"], buf = [];
    for (var i = 1; i < D.n; i++) {
      var p = D.parent[i];
      line[i] = p === 0 ? i : line[p];
      buf.push([D.addr(i), D.addr(p), D.depth[i], D.addr(line[i]), D.start[i + 1] - D.start[i], D.team[i], Math.round(A.toDai(D.self[i])), Math.round(A.toDai(D.power[i]))].join(","));
      if (buf.length === 20000) { parts.push(buf.join("\n") + "\n"); buf = []; }
    }
    parts.push(buf.join("\n"));
    var blob = new Blob(parts, { type: "text/csv" }), name = "AiLGNS团队名单-" + D.addr(0).slice(2, 8) + ".csv";
    var file = window.File ? new File([blob], name, { type: "text/csv" }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], title: "团队完整名单" }).catch(function () {});
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }
  function diagramHtml(note) {
    return '<div class="tree-bar"><button class="ghost" data-z="1.25">放大</button><button class="ghost" data-z="0.8">缩小</button><button class="ghost" data-fit>适应屏幕</button>' +
      '<button class="ghost" data-expand>展开下一层</button><button class="ghost" data-all>全部展开</button><button class="ghost" data-fold>收起</button>' +
      '<button data-png>导出图片</button><button class="ghost" data-csv hidden>导出完整名单</button><span class="muted" id="tree-status"></span></div>' +
      '<div class="tree-find" id="tree-find" hidden><input id="find-a" placeholder="输入你团队里的地址（可只输前几位）" autocomplete="off" spellcheck="false"><button id="find-go">定位</button>' +
      "</div>" +
      '<div class="tree-path" id="tree-path" hidden></div>' +
      '<div class="tree-box" id="tree-box"><div class="tree-inner" id="tree-inner"></div></div><p class="note">' + note + "</p>";
  }

  // 示例图、以及服务器不可用时的备用方式：SVG 树，点 + 逐层展开；load(n) 负责读取节点的直推
  function mountDiagram(id, root, load) {
    var app = A.app;
    var box = document.getElementById("tree-box"), inner = document.getElementById("tree-inner"), st = document.getElementById("tree-status");
    var pz = panZoom(box, inner), size;
    function draw(fit) {
      var t = treeSvg(root);
      inner.innerHTML = t.svg;
      size = t;
      if (fit) pz.fit(t.w, t.h, root.y + 24 + NODE_H / 2);
    }
    // 展开/收起后重新排版，点的那个节点会挪位置；把画面跟着挪回来，让它留在原来的位置上
    function drawKeep(n) {
      var ox = n.x, oy = n.y;
      draw();
      pz.shift(ox - n.x, oy - n.y);
      if (n.expanded) pz.showRight(n.x + 24, NODE_W * 2 + GAP_X); // 展开后让下一层露出来（手机屏幕窄）
    }
    draw(true);
    inner.addEventListener("click", function (e) {
      if (pz.wasDrag()) return;
      var g = e.target.closest(".node");
      if (!g) return;
      var n = find(root, g.getAttribute("data-a"));
      if (!n || !n.direct || n.loading || n === root && !n.children) return;
      if (n.children) { n.expanded = !n.expanded; drawKeep(n); return; }
      n.loading = true; drawKeep(n);
      load(n).then(function () { n.loading = false; n.expanded = true; if (A.isCurrent(id)) drawKeep(n); }, function () { n.loading = false; drawKeep(n); });
    });
    app.querySelector("[data-fit]").onclick = function () { pz.fit(size.w, size.h, root.y + 24 + NODE_H / 2); };
    app.querySelectorAll("[data-z]").forEach(function (b) { b.onclick = function () { pz.zoom(Number(b.getAttribute("data-z"))); }; });
    app.querySelector("[data-png]").onclick = proOnly(function () { exportPng(root); });
    // 全部展开：逐层读取
    app.querySelector("[data-all]").onclick = function () {
      var round = 0;
      (function more() {
        var leaves = [];
        (function walk(n) { if (n.expanded && n.children) n.children.forEach(walk); else if (n.direct && !n.moreOf) leaves.push(n); })(root);
        if (!leaves.length || ++round > 30) { st.textContent = "已全部展开"; if (A.isCurrent(id)) draw(true); return; }
        st.textContent = "正在展开第 " + round + " 层…";
        A.pool(leaves, 6, function (n) { return n.children ? Promise.resolve(n.expanded = true) : load(n).then(function () { n.expanded = true; }); }).then(more);
      })();
    };
    app.querySelector("[data-fold]").onclick = function () {
      (function walk(n) { n.expanded = false; (n.children || []).forEach(walk); })(root);
      root.expanded = true;
      st.textContent = "";
      draw(true);
    };
    proMark(app.querySelector("[data-png]"));
    app.querySelector("[data-expand]").onclick = function () {
      // 展开当前最外层里所有有直推的节点
      var leaves = [];
      (function walk(n) { if (n.expanded && n.children) n.children.forEach(walk); else if (n.direct && !n.moreOf) leaves.push(n); })(root);
      if (!leaves.length) { st.textContent = "已经全部展开"; return; }
      leaves = leaves.slice(0, 40);
      var done = 0;
      st.textContent = "正在展开 " + leaves.length + " 个节点…";
      A.pool(leaves, 3, function (n) {
        if (n.children) { n.expanded = true; return Promise.resolve(); }
        return load(n).then(function () { n.expanded = true; });
      }, function () { done++; st.textContent = "正在展开 " + done + " / " + leaves.length; }).then(function () {
        st.textContent = "";
        if (A.isCurrent(id)) draw(true);
      });
    };
  }

  // ---------- 树状结构图（完整数据）：点 + 一层层往下展开，带新手引导 ----------
  // 数据是 A.treeMap.team() 的定长数组；只给展开过的地址建节点对象，所以百万地址的团队也不卡
  var SHOW_CAP = window.innerWidth < 600 ? 300 : 600; // 「全部展开」一次最多画多少个框：太大手机会白屏，也看不清
  var GUIDE_KEY = "ailgns-tree-guide-done";
  function treeHtml(note) {
    return '<div class="tree-guide" id="tree-guide"><span><b>1</b>点框右边的 <i class="g-plus">+</i> 展开他的下级</span><span><b>2</b>一层层往下点，直到看到你想找的人</span><span><b>3</b>双指缩放、拖动查看；点「收起」从头再来</span><a href="#" id="guide-again">再看一遍引导</a></div>' +
      '<div class="tree-bar"><button class="ghost" data-z="1.25">放大</button><button class="ghost" data-z="0.8">缩小</button><button class="ghost" data-fit>适应屏幕</button>' +
      '<button class="ghost" data-expand>展开下一层</button><button class="ghost" data-all>全部展开</button><button class="ghost" data-fold>收起</button>' +
      '<button data-png>导出图片</button><button class="ghost" data-csv>导出完整名单</button><span class="muted" id="tree-status"></span></div>' +
      '<div class="tree-find" id="tree-find"><input id="find-a" placeholder="定位：输入团队里的地址（开头或结尾 4 位以上）" autocomplete="off" spellcheck="false"><button id="find-go">定位</button></div>' +
      '<div class="tree-box" id="tree-box"><div class="tree-inner" id="tree-inner"></div><div class="coach" id="coach" hidden></div></div>' +
      '<div class="tree-path" id="tree-path" hidden></div><p class="note">' + note + "</p>";
  }
  function mountTree(id, D) {
    var app = A.app, box = document.getElementById("tree-box"), inner = document.getElementById("tree-inner"), st = document.getElementById("tree-status");
    var pathEl = document.getElementById("tree-path"), input = document.getElementById("find-a"), coachEl = document.getElementById("coach");
    var pz = panZoom(box, inner), size, nodes = {}, byAddr = {}, pinned = {};
    function nodeOf(i) {
      if (nodes[i]) return nodes[i];
      var n = nodes[i] = { i: i, a: D.addr(i), team: D.team[i], power: D.power[i], self: D.self[i], level: D.level[i], zone: D.zone[i], direct: D.start[i + 1] - D.start[i], children: null, expanded: false };
      return (byAddr[n.a] = n);
    }
    // 下级：有团队、有等级或被定位到的，按算力最多画 MAX_CHILDREN 个；其余合并成「还有 N 个直推」
    function kidsOf(n) {
      var ks = D.kids(n.i), shown = [];
      for (var t = 0; t < ks.length; t++) {
        var k = ks[t];
        if (pinned[k] || ((D.team[k] > 0 || D.level[k] > 0) && shown.length < MAX_CHILDREN)) shown.push(k);
      }
      n.children = shown.map(function (k) { var c = nodeOf(k); c.parent = n; return c; });
      n.more = ks.length - shown.length;
    }
    var root = nodeOf(0);
    kidsOf(root); root.expanded = true;
    function draw(fit) {
      var t = treeSvg(root);
      inner.innerHTML = t.svg;
      size = t;
      if (fit) pz.fit(t.w, t.h, root.y + 24 + NODE_H / 2);
      coach();
    }
    // 展开/收起后重新排版：画面跟住点的那个节点，再往左挪一点让下一层露出来
    function drawKeep(n) {
      var ox = n.x, oy = n.y;
      draw();
      pz.shift(ox - n.x, oy - n.y);
      if (n.expanded) pz.showRight(n.x + 24, NODE_W * 2 + GAP_X);
      coach();
    }
    function toggle(n) {
      if (!n.direct) return;
      if (!n.children) kidsOf(n);
      n.expanded = !n.expanded;
      if (n.expanded && guide.target === n) guide.next(n);
      drawKeep(n);
    }
    function shown(n) { var c = 1; if (n.expanded && n.children) { n.children.forEach(function (k) { c += shown(k); }); if (n.more) c++; } return c; }

    // ---- 新手引导：一个气泡指着该点的 +，跟着展开一步步往下 ----
    var guide = { step: 0, target: null };
    guide.start = function () {
      guide.step = 1;
      guide.point(root.children && root.children[0]);
    };
    guide.point = function (n) {
      if (guide.target) guide.target.coach = false;
      guide.target = n && n.direct ? n : null;
      if (!guide.target) return guide.end();
      n.coach = true;
      draw();
      pz.center(n.x + 24 + NODE_W * 0.6, n.y + 24 + NODE_H / 2, Math.max(0.7, Math.min(1, (box.clientWidth - 40) / (NODE_W * 1.6))));
      coach();
    };
    guide.next = function (n) {
      guide.step++;
      if (guide.step > 3) return guide.end(true);
      var nx = (n.children || [])[0];
      setTimeout(function () { guide.point(nx); }, 60);
    };
    guide.end = function (done) {
      if (guide.target) guide.target.coach = false;
      guide.target = null; guide.step = 0;
      coachEl.hidden = true;
      if (done) { try { localStorage.setItem(GUIDE_KEY, "1"); } catch (e) { /* 忽略 */ } st.textContent = "学会了！接着点任意 + 往下看，点「收起」从头再来"; }
      draw();
    };
    var TIPS = ["", "👆 点这个 <b>+</b>，展开他的下级", "很好！继续点 <b>+</b>，再往下一层", "最后一步：再点一次 <b>+</b>"];
    function coach() {
      var n = guide.target;
      if (!n) { coachEl.hidden = true; return; }
      var g = inner.querySelector('.node[data-a="' + n.a + '"] circle:last-of-type');
      if (!g) { coachEl.hidden = true; return; }
      var r = g.getBoundingClientRect(), b = box.getBoundingClientRect();
      coachEl.hidden = false;
      coachEl.innerHTML = '<div class="coach-txt">' + TIPS[guide.step] + '<small>' + A.short(n.a) + " 的团队有 " + A.fmt(n.team) + ' 个地址</small></div><button class="coach-skip" type="button">跳过</button>';
      var x = r.left - b.left + r.width / 2, y = r.top - b.top;
      coachEl.style.left = Math.max(8, Math.min(box.clientWidth - 228, x - 200)) + "px";
      coachEl.style.top = Math.max(8, y - coachEl.offsetHeight - 12) + "px";
      coachEl.style.setProperty("--arrow", Math.max(16, Math.min(204, x - parseFloat(coachEl.style.left))) + "px");
      coachEl.querySelector(".coach-skip").onclick = function (e) { e.stopPropagation(); guide.end(true); };
    }
    document.getElementById("guide-again").onclick = function (e) {
      e.preventDefault();
      (function walk(n) { n.expanded = false; (n.children || []).forEach(walk); })(root);
      root.expanded = true;
      draw(true);
      guide.start();
    };

    // 点一个地址：展开/收起他的下级，并在图下面显示他在团队里的位置
    inner.addEventListener("click", function (e) {
      if (pz.wasDrag()) return;
      var g = e.target.closest(".node");
      if (!g) return;
      var n = byAddr[g.getAttribute("data-a")];
      if (!n) return;
      if (n !== root) showPath(n.i);
      toggle(n);
    });
    function showPath(i) {
      var p = D.path(i), line = p[1];
      pathEl.hidden = false;
      pathEl.innerHTML = '<div class="tp-head"><b>' + (i === 0 ? "你自己" : "第 " + (p.length - 1) + " 层 · 位置 " + D.pos(i)) + "</b>" +
        (i === 0 ? "" : '<span class="muted">' + (D.zone[line] ? ["一区", "二区", "三区"][D.zone[line] - 1] + " · " : "") + "属于直推线 " + A.short(D.addr(line)) + "</span>") + "</div>" +
        '<div class="tp-chain">' + p.map(function (x, k) {
          return '<button class="tp-step' + (x === i ? " on" : "") + '" data-go="' + x + '"><span>' + (k === 0 ? "你" : "第 " + k + " 层") + '</span><b class="mono">' + A.short(D.addr(x)) + "</b><small>团队 " + A.fmt(D.team[x]) + " 个地址" + (D.level[x] ? " · P" + D.level[x] : "") + "</small></button>";
        }).join('<i class="tp-arrow">›</i>') + "</div>";
      pathEl.querySelectorAll("[data-go]").forEach(function (b) { b.onclick = function () { locate(+b.getAttribute("data-go")); }; });
    }
    // 定位：把从自己到他的路径一层层展开，画出来并高亮
    function locate(i) {
      Object.keys(nodes).forEach(function (k) { nodes[k].hl = false; });
      var p = D.path(i);
      p.forEach(function (x) { pinned[x] = true; });
      p.slice(0, -1).forEach(function (x) { var n = nodeOf(x); kidsOf(n); n.expanded = true; });
      var t = nodeOf(i);
      t.hl = true;
      draw();
      pz.center(t.x + 24 + NODE_W / 2, t.y + 24 + NODE_H / 2, 1);
      showPath(i);
      box.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    function search() {
      var q = input.value.trim();
      if (!q) return;
      var hits = D.find(q);
      if (!hits.length) { st.textContent = /^(0x)?[0-9a-f]{4,}$/i.test(q) ? "这个地址不在你的团队里" : "请输入地址的开头或结尾 4 位以上"; return; }
      if (hits.length > 1) { st.textContent = "有 " + (hits.length >= 20 ? "很多" : hits.length) + " 个地址匹配，请多输几位"; return; }
      st.textContent = "";
      locate(hits[0]);
    }
    document.getElementById("find-go").onclick = search;
    input.onkeydown = function (e) { if (e.key === "Enter") search(); };

    app.querySelector("[data-fit]").onclick = function () { pz.fit(size.w, size.h, root.y + 24 + NODE_H / 2); };
    app.querySelectorAll("[data-z]").forEach(function (b) { b.onclick = function () { pz.zoom(Number(b.getAttribute("data-z"))); }; });
    // 展开下一层 / 全部展开：一层层来，画的框超过 SHOW_CAP 个就停
    function expandLevel() {
      var leaves = [];
      (function walk(n) { if (n.expanded && n.children) n.children.forEach(walk); else if (n.direct) leaves.push(n); })(root);
      if (!leaves.length) return 0;
      // 团队大的先展开，加到上限为止
      leaves.sort(function (x, y) { return y.team - x.team; });
      var total = shown(root), opened = 0;
      for (var k = 0; k < leaves.length; k++) {
        var n = leaves[k];
        if (!n.children) kidsOf(n);
        var add = n.children.length + (n.more ? 1 : 0);
        if (total + add > SHOW_CAP) break;
        n.expanded = true; total += add; opened++;
      }
      return opened === leaves.length ? 1 : opened ? -2 : -1; // 1 整层展开；-2 展开了一部分；-1 一个都放不下
    }
    var TOO_BIG = "团队太大，再展开一层画不下了。请点具体某个人右边的 + 往下看，或用上面的定位查找。";
    app.querySelector("[data-expand]").onclick = function () {
      var r = expandLevel();
      st.textContent = r === 0 ? "已经全部展开" : r === -1 ? TOO_BIG : r === -2 ? "这一层太多，先展开了团队最大的几个。" + TOO_BIG : "";
      if (r !== 0 && r !== -1) draw(true);
    };
    app.querySelector("[data-all]").onclick = function () {
      var r;
      while ((r = expandLevel()) > 0) { /* 一层层展开 */ }
      st.textContent = r === 0 ? "已全部展开" : "已展开 " + A.fmt(shown(root)) + " 个框（团队大的优先）。" + TOO_BIG;
      draw(true);
    };
    app.querySelector("[data-fold]").onclick = function () {
      (function walk(n) { n.expanded = false; (n.children || []).forEach(walk); })(root);
      root.expanded = true;
      st.textContent = "";
      draw(true);
    };
    var png = app.querySelector("[data-png]"), csv = app.querySelector("[data-csv]");
    png.onclick = proOnly(function () { exportPng(root); });
    csv.onclick = proOnly(function () { exportCsv(D); });
    proMark(png); proMark(csv);

    draw(true);
    var done = false;
    try { done = localStorage.getItem(GUIDE_KEY) === "1"; } catch (e) { /* 隐私模式 */ }
    if (!done && root.children && root.children.length) guide.start();
  }

  // 示例团队：随机生成 3000 个地址，给没开通的访客看效果（地址和数据都是假的）
  function demoData() {
    var seed = 20261030, N = 3000, parent = new Int32Array(N), self = new Float64Array(N), addr = new Uint8Array(N * 20);
    function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
    for (var b = 0; b < addr.length; b++) addr[b] = Math.floor(rnd() * 256);
    parent[0] = -1; self[0] = 25000;
    for (var i = 1; i < N; i++) {
      parent[i] = Math.floor(Math.pow(rnd(), 1.8) * i); // 偏向挂在早期地址下面：又宽又深
      self[i] = rnd() < 0.35 ? 0 : Math.round(500 + Math.pow(rnd(), 3) * 60000);
    }
    var D = A.treeMap.team({ n: N, addr: addr, parent: parent, self: self, level: new Uint8Array(N), at: Date.now() });
    for (i = 0; i < N; i++) D.level[i] = D.power[i] >= 3.75e6 ? 3 : D.power[i] >= 1.1e6 ? 2 : D.power[i] >= 3.8e5 ? 1 : 0;
    return D;
  }

  var LEGEND_TREE = "紫色边框 = 有 P 等级（来自官方接口）；一区、二区、三区按团队入金从大到小估算，以官方等级为准。入金 = 已登记算力 ÷ 2.5，折算成真实投入的 DAI；团队入金 = 下级所有地址的入金之和（含排队生效中的）。每层最多画出团队入金最多的 " + MAX_CHILDREN + " 个直推，没有团队的直推合并显示，可用定位查找。";
  var LEGEND = "紫色边框 = 有 P 等级；一区、二区、三区按团队入金从大到小估算，以官方等级为准。入金 = 算力 ÷ 2.5。每层最多画出入金最多的 " + MAX_CHILDREN + " 个直推，没有团队的直推合并显示。";

  function renderTree(id, addr) {
    var app = A.app, m = member();
    if (!m) {
      app.innerHTML = '<h1>团队结构图 <span class="lv p1" style="vertical-align:4px">会员</span></h1>' +
        '<p class="sub">开通会员后，就能画出你自己团队的结构图。下面是<b>示例效果</b>，可以直接点、拖、缩放试试。</p>' +
        '<div class="demo-cta"><div><b>' + "初级 " + FEE_USD + " 美元永久 · 高级 " + PRO_USD + " 美元终生" + '</b><span class="muted">填地址、转账，到账自动开通</span></div><a class="btn" href="#/member">开通会员 →</a></div>' +
        '<div class="features">' +
        '<div class="feature"><b>整条线一目了然</b><span class="muted">谁是一区、二区、三区，每条线多少个地址、入金多少 DAI</span></div>' +
        '<div class="feature"><b>一层层往下点</b><span class="muted">点 + 展开任意一个地址的下级，几十层、上万个地址也流畅</span></div>' +
        '<div class="feature"><b>等级标得清清楚楚</b><span class="muted">P1–P7 紫色标记，数据来自官方接口</span></div>' +
        '<div class="feature"><b>导出图片 · 高级 VIP</b><span class="muted">一键保存高清图片、完整名单，直接发团队群</span></div></div>' +
        '<div class="demo-tag">示例效果 · 地址和数据都是随机生成的</div>' +
        treeHtml(LEGEND_TREE);
      mountTree(id, demoData());
      return;
    }
    var head = '<h1>团队结构图 <span class="lv p1" style="vertical-align:4px">会员</span></h1><p class="sub">点地址框右边的 + 往下展开；拖动平移，双指缩放；可导出图片。</p>';
    var form = ownBar(m);
    if (!addr) {
      app.innerHTML = head + form + '<div class="empty">输入一个地址开始画图，或者 <a href="#/tree/' + m.addr + '">画我自己的团队</a></div>';
      bindForm();
      return;
    }
    app.innerHTML = head + form + '<div class="loading" id="tree-loading">正在读取团队…</div>';
    bindForm();
    var root;
    fullTree(addr, function (t) { var el = document.getElementById("tree-loading"); if (el) el.textContent = t; }).then(function (d) {
      if (!A.isCurrent(id)) return;
      app.innerHTML = head + form + treeHtml(LEGEND_TREE);
      mountTree(id, d);
      var st = document.getElementById("tree-status");
      if (st && d.at && !st.textContent) st.textContent = "数据更新于 " + Math.max(1, Math.round((Date.now() - d.at) / 60000)) + " 分钟前 · " + (isPro() ? "高级会员每 5 分钟更新" : "每 30 分钟更新");
    }).catch(function (e) {
      if (e && e.building) { // 超大团队第一次打开：后台还在整理
        if (A.isCurrent(id)) app.innerHTML = head + form + '<div class="card"><h2>团队很大，正在后台整理</h2><p class="muted" style="margin-top:8px">你的团队超过 8 万个地址，第一次需要在后台把整个团队读出来，大约需要 10–30 分钟。可以先去别的页面，稍后再回来刷新。</p></div>';
        return;
      }
      // 服务器不可用时退回逐个读取
      return loadNode(addr).then(function (r) {
      root = r;
      if (!root.direct) return;
      root.expanded = true;
      return loadChildren(root);
    }).then(function () {
      if (!A.isCurrent(id)) return;
      app.innerHTML = head + form + diagramHtml(LEGEND);
      mountDiagram(id, root, loadChildren);
    }, function () {
      if (A.isCurrent(id)) app.innerHTML = head + form + '<div class="card err">读取失败，请稍后再试。</div>';
    });
    });
  }

  function find(n, a) {
    if (n.a === a) return n;
    var kids = n.children || [];
    for (var i = 0; i < kids.length; i++) { var r = find(kids[i], a); if (r) return r; }
    return null;
  }
  function bindForm(route) {
    var f = A.app.querySelector("form[data-custom]");
    if (!f) return;
    f.onsubmit = function (e) {
      e.preventDefault();
      var a = f.a.value.trim();
      if (!A.isAddr(a)) { f.a.style.borderColor = "var(--down)"; f.a.focus(); return; }
      location.hash = "#/" + (route || "tree") + "/" + a.toLowerCase();
    };
  }

  // ---------- 团队新增业绩（会员）：一段时间内团队里谁投了多少 DAI ----------
  var POWER = "0x9E68F61E2615cc1D2C4a2D0026bFc1EBFdf68C1b";
  var DAI_QUEUED = "0x41fd86243836b698405554ae311d223dec7e355200f05fd658fb3adffe567668"; // 用 DAI 买算力：topics[1]=地址，data=[DAI, 算力]
  var LGNS_BURN = "0x16b309670cfc6e855d1def7ee55e395827e8a8694f4c701ffe0adbc7b75121cc"; // 销毁 LGNS 换算力：topics[1]=地址，data=[LGNS(9 位小数), 算力]
  /* 2026-11-18（客户反馈「销毁 LGNS 统计得太少」）：链上销毁 LGNS 有两条路。上面 LGNS_BURN 是算力合约里每天中午放的一批（每笔固定 500 LGNS 换 1000 算力，一天 400 笔 = 20 万枚）；
     另一条在质押合约 STAKE 里（用户按市价销毁，一天约 100 笔、七八十万枚），以前完全没读。事件：topics[2]=地址，data=[按市价折的 DAI, LGNS(9 位小数), DAI×2.5]。
     链上核过 3 笔：这一种销毁之后，官方算力合约里那个人的已登记算力没有增加（DAI 买入和中午那批都会增加）→ 数量统计进来、逐笔列出，但不计入「新增入金」 */
  var STAKE = "0x0664f1369209677fecb279f5ec3df1e53a22212e";
  var LGNS_BURN2 = "0x13b44a18f3f1ffeb7b3e65ecd3210084fae31ad0ed6a2a9ce02f67427deb06f5";
  var COMMUNITY = "0xc9f9a8a2dBf8188AD6610e0239105CAbE67c4993";
  var ANUBIS_RPCS = location.hostname === "ailgnsotc.cc" ? ["https://ailgnsotc.cc/rpc", "https://rpc.anubispace.org", "https://rpc2.anubispace.org", "https://rpc3.anubispace.org", "https://rpc.ailgns.dev"] : ["https://rpc.anubispace.org", "https://rpc2.anubispace.org", "https://rpc3.anubispace.org", "https://ailgnsotc.cc/rpc", "https://rpc.ailgns.dev"]; // 香港中转节点（2026-11-10）

  function batchRpc(calls, k) {
    k = k || 0;
    var body = calls.map(function (c, i) { return { jsonrpc: "2.0", id: i, method: c[0], params: c[1] }; });
    return fetch(ANUBIS_RPCS[k % ANUBIS_RPCS.length], { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); }).then(function (arr) {
        var out = [];
        arr.forEach(function (x) { out[x.id] = x.error ? null : x.result; });
        return out;
      }).catch(function (e) { if (k < ANUBIS_RPCS.length - 1) return batchRpc(calls, k + 1); throw e; });
  }
  // 从 root 往下一层层读出整个团队：地址 → { line: 属于哪条直推线, depth: 第几层 }
  // 每一层只问一次链：同时拿"直推人数"和"第一个直推"，人数多的下一轮再补读，往返次数减半
  // 读完在浏览器里存 30 分钟；服务器那边所有访客共享缓存
  var teamCache = {}, TEAM_TTL = 30 * 60 * 1000; // 本机缓存 30 分钟；服务器那边共享缓存，过期也很快
  function teamKey(root) { return "ailgns-team-v1-" + root; }
  function loadTeamCache(root) {
    if (teamCache[root]) return teamCache[root];
    try {
      var c = JSON.parse(localStorage.getItem(teamKey(root)));
      if (!c) return null;
      var team = {};
      team[root] = { line: "self", depth: 0 };
      c.list.forEach(function (x) { team[x[0]] = { line: c.lines[x[1]], depth: x[2] }; });
      return (teamCache[root] = { at: c.at, team: team });
    } catch (e) { return null; }
  }
  function saveTeamCache(root, team) {
    var lines = [], idx = {}, list = [];
    Object.keys(team).forEach(function (a) {
      if (a === root) return;
      var L = team[a].line;
      if (!(L in idx)) { idx[L] = lines.length; lines.push(L); }
      list.push([a, idx[L], team[a].depth]);
    });
    teamCache[root] = { at: Date.now(), team: team };
    try { localStorage.setItem(teamKey(root), JSON.stringify({ at: Date.now(), lines: lines, list: list })); } catch (e) { /* 太大存不下就只放内存 */ }
  }
  // 先问本站服务器（所有访客共享的缓存，一般 1 秒内）；服务器不可用时再在浏览器里自己读
  function serverTeam(root, fresh) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = ctl && setTimeout(function () { ctl.abort(); }, 90000);
    return fetch("/api/team?root=" + root + (fresh ? "&fresh=1" : ""), ctl ? { signal: ctl.signal } : {}).then(function (r) {
      if (!r.ok) throw new Error("server " + r.status);
      return r.json();
    }).then(function (c) {
      if (timer) clearTimeout(timer);
      var team = {};
      team[root] = { line: "self", depth: 0 };
      c.list.forEach(function (x) { team[x[0]] = { line: c.lines[x[1]], depth: x[2] }; });
      try { localStorage.setItem(teamKey(root), JSON.stringify({ at: c.at, lines: c.lines, list: c.list })); } catch (e) { /* 存不下就只放内存 */ }
      teamCache[root] = { at: c.at, team: team };
      return team;
    });
  }
  function buildTeam(root, progress, fresh) {
    var hit = fresh ? null : loadTeamCache(root);
    if (hit && Date.now() - hit.at < TEAM_TTL) return Promise.resolve(hit.team);
    return serverTeam(root, fresh).catch(function () {
      return bigTeam(root).catch(function () { return browserTeam(root, progress); });
    });
  }
  // 超大团队（8 万个地址以上）：用结构图的压缩数据，做一个按地址查「属于哪条直推线、第几层」的查找表
  // 不给每个地址建对象：team[地址] 用 Proxy 现查（地址前 6 字节做键，再核对完整地址）
  function bigTeam(root) {
    return fetch("/api/tree?root=" + root).then(function (r) { return r.json(); }).then(function (t) {
      if (!t.big) throw new Error("not big");
      return bigTree(root);
    }).then(function (D) {
      var idx = new Map(), b = D.bytes, line = new Int32Array(D.n);
      for (var i = 0; i < D.n; i++) {
        var o = i * 20;
        idx.set(((b[o] * 256 + b[o + 1]) * 256 + b[o + 2]) * 16777216 + (b[o + 3] * 256 + b[o + 4]) * 256 + b[o + 5], i);
        if (i > 0) line[i] = D.parent[i] === 0 ? i : line[D.parent[i]];
      }
      var team = new Proxy({}, {
        get: function (_, a) {
          if (a === "__n") return D.n - 1;
          if (typeof a !== "string" || !/^0x[0-9a-f]{40}$/.test(a)) return undefined;
          var j = idx.get(parseInt(a.slice(2, 14), 16));
          if (j === undefined || D.addr(j) !== a) return undefined;
          return j === 0 ? { line: "self", depth: 0 } : { line: D.addr(line[j]), depth: D.depth[j] };
        }
      });
      teamCache[root] = { at: D.at, team: team };
      return team;
    });
  }
  function browserTeam(root, progress) {
    var team = {}, jobs = [{ parent: root, off: 0, lim: 1, probe: true }], rounds = 0;
    team[root] = { line: "self", depth: 0 };
    function refCall(a, off, lim) {
      return ["eth_call", [{ to: COMMUNITY, data: "0xc01b35a1" + A.pad(a) + off.toString(16).padStart(64, "0") + lim.toString(16).padStart(64, "0") }, "latest"]];
    }
    function batched(calls) {
      var chunks = [];
      for (var i = 0; i < calls.length; i += 300) chunks.push(calls.slice(i, i + 300));
      return A.pool(chunks, 4, batchRpc).then(function (r) { return [].concat.apply([], r); });
    }
    function add(parent, h, next) {
      var len = parseInt(h.slice(2 + 128, 2 + 192), 16), par = team[parent];
      for (var k = 0; k < len; k++) {
        var c = "0x" + h.slice(2 + (3 + k) * 64 + 24, 2 + (4 + k) * 64);
        if (team[c]) continue;
        team[c] = { line: parent === root ? c : par.line, depth: par.depth + 1 };
        next.push({ parent: c, off: 0, lim: 1, probe: true }); // 新成员下一轮去探他的直推
      }
    }
    function step() {
      if (!jobs.length || ++rounds > 400) {
        saveTeamCache(root, team);
        return Promise.resolve(team);
      }
      return batched(jobs.map(function (j) { return refCall(j.parent, j.off, j.lim); })).then(function (res) {
        var next = [];
        jobs.forEach(function (j, i) {
          var h = res[i];
          if (!h) return; // 没有直推时合约会拒绝 limit=1，说明是 0 个
          if (j.probe) {
            var total = parseInt(h.slice(2, 66), 16);
            for (var off = 1; off < total; off += 100) next.push({ parent: j.parent, off: off, lim: Math.min(100, total - off) });
          }
          add(j.parent, h, next);
        });
        jobs = next;
        if (progress) progress(team);
        return step();
      });
    }
    return step();
  }
  // 找到时间戳对应的区块（Anubis 大约 1 秒一个块）
  function blockAt(ts, latest) {
    var lo = Math.max(1, latest.n - Math.ceil((latest.t - ts) * 1.1) - 2000), hi = latest.n;
    function tsOf(n) { return A.rpc("eth_getBlockByNumber", ["0x" + n.toString(16), false]).then(function (b) { return parseInt(b.timestamp, 16); }); }
    function search() {
      if (hi - lo <= 1) return Promise.resolve(hi);
      var mid = Math.floor((lo + hi) / 2);
      return tsOf(mid).then(function (t) { if (t < ts) lo = mid; else hi = mid; return search(); });
    }
    return tsOf(lo).then(function (t) { if (t >= ts) lo = Math.max(1, lo - 200000); return search(); });
  }
  function depositsBetween(from, to, only2) { /* only2 = 只补读质押合约那种销毁（每日文件还是旧格式时用） */
    var ranges = [];
    if (to < from) return Promise.resolve([]);
    for (var b = from; b <= to; b += 5000) ranges.push([b, Math.min(to, b + 4999)]);
    var groups = [];
    for (var i = 0; i < ranges.length; i += 25) groups.push(ranges.slice(i, i + 25)); // 25 段打包成一次请求
    return A.pool(groups, 3, function (g) {
      return batchRpc(g.map(function (r) {
        return ["eth_getLogs", [{ address: only2 ? STAKE : [POWER, STAKE], topics: [only2 ? [LGNS_BURN2] : [DAI_QUEUED, LGNS_BURN, LGNS_BURN2]], fromBlock: "0x" + r[0].toString(16), toBlock: "0x" + r[1].toString(16) }]];
      })).then(function (res) {
        if (res.some(function (x) { return x == null; })) throw new Error("部分记录没读到");
        return [].concat.apply([], res);
      });
    }).then(function (chunks) {
      return [].concat.apply([], chunks.map(function (c) { return c || []; })).map(function (l) {
        if (l.topics[0] === LGNS_BURN2) return { addr: "0x" + l.topics[2].slice(26), kind: "LGNS", stake: true, dai: 0, lgns: Number(BigInt("0x" + l.data.slice(66, 130))) / 1e9,
          val: Number(BigInt("0x" + l.data.slice(2, 66))) / 1e18, power: 0, block: parseInt(l.blockNumber, 16), tx: l.transactionHash };
        var d = l.data.slice(2), lgns = l.topics[0] === LGNS_BURN, amt = Number(BigInt("0x" + d.slice(0, 64)));
        return { addr: "0x" + l.topics[1].slice(26), kind: lgns ? "LGNS" : "DAI", dai: lgns ? 0 : amt / 1e18, lgns: lgns ? amt / 1e9 : 0,
          power: Number(BigInt("0x" + d.slice(64, 128))) / 1e18, block: parseInt(l.blockNumber, 16), tx: l.transactionHash };
      });
    });
  }

  // 每天（北京时间）最后一个区块，资金流向数据里已经有了，直接查表，不用二分查找
  var dayEnds = null;
  function loadDayEnds() {
    if (dayEnds) return Promise.resolve(dayEnds);
    return A.getJSON("/api/flows").catch(function () {
      return A.getJSON("https://raw.githubusercontent.com/yaoyederener/monita/main/data/ailgns_flows.json");
    }).catch(function () { return { days: [] }; }).then(function (f) {
      dayEnds = {};
      (f.days || []).forEach(function (d) { if (d.final) dayEnds[d.date] = d.end_block; });
      return dayEnds;
    });
  }
  function bjDate(ts) { return new Date((ts + 8 * 3600) * 1000).toISOString().slice(0, 10); }
  function periodBlocks(r, latest) {
    return loadDayEnds().then(function (ends) {
      var startEnd = ends[bjDate(r[0] - 1)], stopEnd = r[1] ? ends[bjDate(r[1] - 1)] : null;
      return Promise.all([
        startEnd ? startEnd + 1 : blockAt(r[0], latest),
        r[1] ? (stopEnd || blockAt(r[1], latest).then(function (x) { return x - 1; })) : latest.n
      ]);
    });
  }

  // 优先读每天整理好的投资记录文件（Cloudflare 边缘缓存，很快）；文件还没覆盖到的最近一段，再直接查链补上
  function dayFile(date) {
    return A.getJSON("/api/deposits/" + date).catch(function () {
      return A.getJSON("https://raw.githubusercontent.com/yaoyederener/monita/main/data/deposits/" + date + ".json");
    }).catch(function () { return null; });
  }
  function loadDeposits(r, from, to) {
    var dates = [];
    for (var t = r[0]; t < (r[1] || Date.now() / 1000); t += 86400) dates.push(bjDate(t));
    return Promise.all(dates.map(dayFile)).then(function (files) {
      if (files.some(function (f) { return !f; })) return depositsBetween(from, to); // 有缺的就整段查链
      var rows = [], covered = 0, gaps = [], fails = [];
      files.forEach(function (f) {
        covered = Math.max(covered, f.to);
        f.rows.forEach(function (x) {
          if (x[4] < from || x[4] > to) return;
          var burn = x[1] === 1;
          rows.push({ addr: "0x" + x[0], kind: burn ? "LGNS" : "DAI", dai: burn ? 0 : x[2], lgns: burn ? x[2] : 0, power: x[3], block: x[4], tx: null });
        });
        if (f.v >= 2) (f.rows2 || []).forEach(function (x) { /* [地址, LGNS, 按市价折的 DAI, 区块] */
          if (x[3] < from || x[3] > to) return;
          rows.push({ addr: "0x" + x[0], kind: "LGNS", stake: true, dai: 0, lgns: x[1], val: x[2], power: 0, block: x[3], tx: null });
        });
        else gaps.push([Math.max(from, f.from), Math.min(to, f.to)]);
        /* 站长 2026-11-19「显示出来」：中午点了销毁但没抢到名额的地址。失败的交易链上不留事件，浏览器里查不了，由每日文件给（[地址, 想销毁的 LGNS, 区块]）；文件还没扫到的日子就没有 */
        (f.fails || []).forEach(function (x) { if (x[2] >= from && x[2] <= to) fails.push({ addr: "0x" + x[0], lgns: x[1], block: x[2] }); });
      });
      var jobs = gaps.map(function (g) { return depositsBetween(g[0], g[1], true); });
      if (covered < to) jobs.push(depositsBetween(covered + 1, to));
      return Promise.all(jobs).then(function (more) { var all = rows.concat.apply(rows, more); all.fails = fails; return all; });
    });
  }

  var PERIODS = [["today", "今天"], ["yesterday", "昨天"], ["7d", "近 7 天"]];
  function periodRange(key) {
    var bjMidnight = Math.floor((Date.now() / 1000 + 8 * 3600) / 86400) * 86400 - 8 * 3600; // 北京时间今天 0 点
    if (key === "yesterday") return [bjMidnight - 86400, bjMidnight];
    if (key === "7d") return [bjMidnight - 6 * 86400, null];
    return [bjMidnight, null];
  }

  function teamGrowth(id, root, el) {
    if (!el || !member()) return;
    root = root.toLowerCase();
    var period = "today", lastRows = [];
    function shell(body) {
      el.innerHTML = '<div class="card-head"><h2>团队新增业绩</h2><div class="seg" id="g-period">' +
        PERIODS.map(function (p) { return '<button data-p="' + p[0] + '"' + (p[0] === period ? ' class="on"' : "") + ">" + p[1] + "</button>"; }).join("") + "</div></div>" + body;
      el.querySelectorAll("#g-period button").forEach(function (b) { b.onclick = function () { period = b.getAttribute("data-p"); run(); }; });
    }
    function run(fresh) {
      var my = ++runId, r = periodRange(period), latest, from, to, deps = null, team = null, teamDone = false, at = null;
      var say = function (t) { if (my === runId && A.isCurrent(id)) shell('<div class="loading">' + t + "</div>"); };
      var cached = !fresh && loadTeamCache(root);
      say(cached ? "正在读取投资记录…" : "正在读取投资记录和团队名单…");
      function render() {
        if (my !== runId || !A.isCurrent(id) || !deps || !team) return;
        var t0 = r[0], t1 = r[1] || latest.t, span = Math.max(1, to - from);
        var rows = deps.filter(function (d) { return team[d.addr]; }).map(function (d) {
          var k = team[d.addr];
          return { addr: d.addr, kind: d.kind, stake: !!d.stake, val: d.val || 0, dai: d.dai, lgns: d.lgns, power: d.power, tx: d.tx, block: d.block, line: k.line, depth: k.depth, t: t0 + (d.block - from) / span * (t1 - t0) };
        }).sort(function (a, b) { return b.t - a.t; });
        lastRows = rows;
        var n = team.__n || Object.keys(team).length - 1;
        var missed = (deps.fails || []).filter(function (x) { return team[x.addr] && team[x.addr].line !== "self"; }).map(function (x) { return { addr: x.addr, lgns: x.lgns, line: team[x.addr].line, depth: team[x.addr].depth }; });
        draw(rows, deps.length, teamDone
          ? '团队 ' + A.fmt(n) + ' 个地址 · 名单更新于 ' + (at ? Math.max(1, Math.round((Date.now() - at) / 60000)) + " 分钟前" : "刚刚") + ' · <a href="#" id="g-refresh">重新读取团队</a>'
          : '<span class="spin"></span>团队名单读取中，已读到 ' + A.fmt(n) + " 个地址，结果还在补充…", missed);
      }
      var teamP = buildTeam(root, function (t) { team = t; render(); }, fresh).then(function (t) {
        team = t; teamDone = true; at = teamCache[root] ? teamCache[root].at : Date.now(); render();
      });
      A.rpc("eth_getBlockByNumber", ["latest", false]).then(function (b) {
        latest = { n: parseInt(b.number, 16), t: parseInt(b.timestamp, 16) };
        return periodBlocks(r, latest);
      }).then(function (bs) {
        from = bs[0]; to = bs[1];
        return loadDeposits(r, from, to);
      }).then(function (d) {
        deps = d;
        if (!team) say("共 " + A.fmt(d.length) + " 笔投资，正在读取团队名单…");
        render();
        return teamP;
      }).catch(function () {
        if (my === runId && A.isCurrent(id)) shell('<div class="card err">读取失败，请稍后再试。</div>');
      });
    }
    function draw(rows, scanned, status, missed) {
      missed = missed || [];
      var team = rows.filter(function (r) { return r.line !== "self"; }), self = rows.filter(function (r) { return r.line === "self"; });
      var sum = function (l, k) { return l.reduce(function (t, r) { return t + r[k || "power"]; }, 0); };
      var uniq = function (l) { return Object.keys(l.reduce(function (o, r) { o[r.addr] = 1; return o; }, {})).length; };
      var paid = team.filter(function (r) { return !r.stake; }), stk = team.filter(function (r) { return r.stake; }); /* stk = 质押合约里销毁 LGNS 的：只统计数量，不算入金 */
      var lines = {};
      team.forEach(function (r) {
        var L = lines[r.line] || (lines[r.line] = { line: r.line, power: 0, dai: 0, lgns: 0, n: 0, who: {} });
        L.power += r.power; L.dai += r.dai; L.lgns += r.lgns; L.n++; L.who[r.addr] = 1;
      });
      var lineList = Object.keys(lines).map(function (k) { return lines[k]; }).sort(function (a, b) { return b.power - a.power; });
      var fmtT = function (t) { return new Date(t * 1000).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }); };
      var html = '<div class="kpis" style="margin-top:4px"><div class="kpi hero"><div class="k">团队新增入金</div><div class="v num">' + A.fmt(A.toDai(sum(team)), 2) + '<small>DAI</small></div><div class="d">' + paid.length + " 笔 · " + uniq(paid) + " 个地址</div></div>" +
        '<div class="kpi"><div class="k">其中 DAI 投入</div><div class="v num">' + A.fmt(sum(team, "dai"), 2) + '<small>DAI</small></div><div class="d">真实 DAI，P 等级按这个算</div></div>' +
        '<div class="kpi"><div class="k">团队销毁 LGNS</div><div class="v num">' + A.fmt(sum(team, "lgns"), 2) + '<small>LGNS</small></div><div class="d">' +
          (stk.length ? "换算力 " + A.fmt(sum(paid, "lgns"), 0) + " 枚（计入新增入金）+ 质押合约里销毁 " + A.fmt(sum(stk, "lgns"), 0) + " 枚 · " + stk.length + " 笔（约值 " + A.fmt(sum(stk, "val"), 0) + " DAI，不计入新增入金）" : "按换来的算力 ÷ 2.5 计入新增入金") + '</div></div>' +
        '<div class="kpi"><div class="k">本人新增入金</div><div class="v num">' + A.fmt(A.toDai(sum(self)), 2) + '<small>DAI</small></div><div class="d">' + self.length + " 笔（不计入团队）</div></div></div>";
      if (missed.length) {
        var mLg = missed.reduce(function (t, x) { return t + x.lgns; }, 0);
        html += '<details class="g-miss"><summary><b>⏳ 另有 ' + missed.length + ' 个地址点了「销毁 LGNS」但没抢到名额</b><span>想销毁 ' + A.fmt(mLg, 0) + ' LGNS · 交易失败，LGNS 还在钱包里，没有被销毁，不计入上面的数字 · 点开看是谁</span></summary>' +
          '<p class="note">算力合约里的销毁每天中午 11:59 开放，全网只有 400 个名额，一两秒就抢完。下面是那几分钟里点了销毁、当天又没成功的团队地址。</p><div class="g-miss-list">' +
          missed.slice(0, 300).map(function (x) { return '<div class="g-miss-row">' + A.addrLink(x.addr, "team") + '<small class="muted">直推线 ' + A.short(x.line) + " · 第 " + x.depth + " 层 · 想销毁 " + A.fmt(x.lgns, 0) + " LGNS</small></div>"; }).join("") +
          (missed.length > 300 ? '<p class="note">只列出前 300 个。</p>' : "") + "</div></details>";
      }
      html = '<p class="note g-status">' + status + "</p>" + html;
      if (!rows.length) {
        shell(html + '<div class="empty">这段时间团队里没有新增投资（全网共 ' + A.fmt(scanned) + " 笔）" + (missed.length ? "；上面是点了销毁但没抢到的地址" : "") + "</div>");
        bindRefresh();
        return;
      }
      // 💰 谁在入金（高级 VIP）：这段时间伞下入金的地址去重列出来，点一下复制，不用导出
      var byAddr = {};
      paid.forEach(function (r) { var x = byAddr[r.addr] || (byAddr[r.addr] = { addr: r.addr, power: 0, n: 0, line: r.line, depth: r.depth, t: r.t }); x.power += r.power; x.n++; if (r.t > x.t) x.t = r.t; });
      var radar = Object.keys(byAddr).map(function (k) { return byAddr[k]; }).sort(function (a, b) { return b.power - a.power; });
      var plabel = (PERIODS.filter(function (p) { return p[0] === period; })[0] || ["", "这段时间"])[1];
      html += '<section class="radar"><div class="card-head"><h3 class="g-h" style="margin:0">💰 谁在入金 <span class="vip vip-pro" style="font-size:12px;vertical-align:2px">' + vipEmblem("pro", 14) + '高级 VIP</span></h3><span class="muted">' + plabel + "伞下入金 " + radar.length + " 个地址 · 点「复制」直接拿地址，不用导出</span></div>" +
        (isPro()
          ? '<div class="radar-acts"><button class="ghost" id="rd-all">复制全部地址（' + radar.length + '）</button><button class="ghost" id="rd-all2">复制地址 + 金额</button></div>' +
            '<div class="radar-list">' + radar.map(function (x) {
              return '<div class="rd-row"><div class="rd-main"><span class="mono rd-addr">' + x.addr + '</span><small class="muted">' + fmtT(x.t) + " · " + x.n + " 笔 · 直推线 " + A.short(x.line) + " · 第 " + x.depth + ' 层</small></div><b class="num">+' + A.fmt(A.toDai(x.power), 2) + ' DAI</b><button class="ghost rd-copy" data-a="' + x.addr + '">复制</button></div>';
            }).join("") + "</div>"
          : '<div class="rd-lock"><span class="muted">高级 VIP 专属：' + plabel + '伞下入金的 ' + radar.length + ' 个地址全部列出，单个复制或一键复制全部，不用导出表格、不用翻结构图。</span><button class="ghost" id="rd-unlock">解锁高级 VIP</button></div>') + "</section>";
      html += '<h3 class="g-h">按直推线</h3><div class="tbl-wrap"><table class="cards"><thead><tr><th class="l">直推线</th><th>新增入金 DAI</th><th>DAI 投入</th><th>销毁 LGNS</th><th>笔数</th><th>地址数</th></tr></thead><tbody>' +
        lineList.map(function (L) {
          return '<tr><td data-l="直推线" class="l">' + A.addrLink(L.line, "team") + '</td><td data-l="新增入金 DAI"><b>' + A.fmt(A.toDai(L.power), 2) + '</b></td><td data-l="DAI 投入">' + A.fmt(L.dai, 2) + '</td><td data-l="销毁 LGNS">' + A.fmt(L.lgns, 2) +
            '</td><td data-l="笔数">' + L.n + '</td><td data-l="地址数">' + Object.keys(L.who).length + "</td></tr>";
        }).join("") + "</tbody></table></div>";
      html += '<div class="card-head" style="margin-top:18px"><h3 class="g-h" style="margin:0">具体地址</h3><button class="ghost" id="g-csv" style="padding:6px 14px">导出表格</button></div><div class="tbl-wrap"><table class="cards"><thead><tr><th class="l">时间</th><th class="l">地址</th><th class="l">方式</th><th>投入</th><th>新增入金 DAI</th><th class="l">所属直推线</th><th>第几层</th></tr></thead><tbody>' +
        rows.slice(0, 500).map(function (r) {
          return '<tr><td data-l="时间" class="l">' + fmtT(r.t) + '</td><td data-l="地址" class="l">' + A.addrLink(r.addr, "team") + '</td><td data-l="方式" class="l">' + (r.stake ? "销毁 LGNS（质押合约）" : r.kind === "LGNS" ? "销毁 LGNS" : "DAI 买入") +
            '</td><td data-l="投入">' + (r.kind === "LGNS" ? A.fmt(r.lgns, 2) + " LGNS" : A.fmt(r.dai, 2) + " DAI") + '</td><td data-l="新增入金 DAI">' + (r.stake ? '<span class="muted">不计 · 约值 ' + A.fmt(r.val, 0) + " DAI</span>" : "<b>" + A.fmt(A.toDai(r.power), 2) + "</b>") +
            '</td><td data-l="所属直推线" class="l">' + (r.line === "self" ? "本人" : A.addrLink(r.line, "team")) + '</td><td data-l="第几层">' + (r.line === "self" ? "—" : r.depth) + "</td></tr>";
        }).join("") + "</tbody></table></div>" +
        (rows.length > 500 ? '<p class="note">只显示最近 500 笔，导出表格可以拿到全部 ' + rows.length + " 笔。</p>" : "") +
        '<p class="note">团队里每一笔用 DAI 买算力、销毁 LGNS 换算力，都对应到具体地址和交易。新增入金 = 新增算力 ÷ 2.5。在质押合约里按市价销毁的 LGNS 只统计数量，不计入新增入金。<b>这里只统计链上成功销毁的</b>，没抢到名额的失败交易不算。时间按区块估算，误差在一分钟以内。</p>';
      shell(html);
      bindRefresh();
      document.getElementById("g-csv").onclick = proOnly(function () {
        // 导出只要两列：地址、新增入金 DAI（站长要求，别的都不加）
        var csv = "地址,新增入金DAI\n" + lastRows.filter(function (r) { return !r.stake; }).map(function (r) { return r.addr + "," + (Math.round(A.toDai(r.power) * 100) / 100); }).join("\n");
        // 钱包内置浏览器大多不支持下载文件：手机上改成把表格内容显示出来、一键复制（粘到微信 / Excel 都能用）
        if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || !("download" in document.createElement("a"))) {
          var tsv = lastRows.filter(function (r) { return !r.stake; }).map(function (r) { return r.addr + "  " + (Math.round(A.toDai(r.power) * 100) / 100) + " DAI"; }).join("\n");
          var box = document.getElementById("g-csv-box");
          if (!box) { box = document.createElement("div"); box.id = "g-csv-box"; document.getElementById("g-csv").parentNode.insertAdjacentElement("afterend", box); }
          box.innerHTML = '<div class="csv-box"><div class="card-head"><b>地址 + 金额（' + lastRows.length + ' 行）</b><button class="ghost" id="g-csv-copy" style="padding:6px 14px">复制全部</button></div><textarea readonly rows="6"></textarea><p class="muted">手机浏览器不能直接下载文件：点「复制全部」，每行一个地址和金额，直接粘到微信或备忘录。</p></div>';
          box.querySelector("textarea").value = tsv;
          document.getElementById("g-csv-copy").onclick = function () { copyText(tsv, this); };
          box.scrollIntoView({ behavior: "smooth", block: "nearest" });
          return;
        }
        var a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
        a.download = "团队新增业绩-" + root.slice(2, 8) + "-" + period + ".csv";
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      });
      proMark(document.getElementById("g-csv"));
      // 谁在入金：复制
      el.querySelectorAll(".rd-copy").forEach(function (b) { b.onclick = function () { copyText(b.getAttribute("data-a"), b); }; });
      var ra = document.getElementById("rd-all"), ra2 = document.getElementById("rd-all2"), ru = document.getElementById("rd-unlock");
      if (ra) ra.onclick = function () { copyText(radar.map(function (x) { return x.addr; }).join("\n"), ra); };
      if (ra2) ra2.onclick = function () { copyText(radar.map(function (x) { return x.addr + "\t" + A.fmt(A.toDai(x.power), 2) + " DAI\t" + x.n + " 笔"; }).join("\n"), ra2); };
      if (ru) ru.onclick = proOnly(function () {});
    }
    function bindRefresh() {
      var b = document.getElementById("g-refresh");
      if (b) b.onclick = function (e) { e.preventDefault(); delete teamCache[root]; run(true); };
    }
    run();
  }
  var runId = 0;
  A.teamGrowth = teamGrowth;

  // 顶部显示会员地址，不能输入别的地址；要查别的会员地址就去会员中心换
  function ownBar(m) {
    return '<div class="ownbar"><span>会员地址</span><b class="mono">' + A.short(m.addr) + '</b><span class="muted">只能查询这个地址 · <a href="#/member">换地址</a></span></div>';
  }

  // 团队新增业绩：会员专属的单独页面
  function renderGrowth(id, addr) {
    var app = A.app, m = member();
    var head = '<h1>团队新增业绩 <span class="lv p1" style="vertical-align:4px">会员</span></h1>' +
      '<p class="sub">你的团队今天、昨天、近 7 天新增了多少业绩：按直推线汇总，列出每一笔的具体地址（高级 VIP 可导出表格）。</p>';
    if (!m) {
      app.innerHTML = head +
        '<div class="demo-cta"><div><b>会员专属功能</b><span class="muted">' + FEE_USD + ' 美元起（LGNS / AiLGNS / DAI 任选），初级永久、高级终生</span></div><a class="btn" href="#/member">开通会员 →</a></div>' +
        '<div class="features">' +
        '<div class="feature"><b>团队新增入金</b><span class="muted">今天 / 昨天 / 近 7 天，团队新增了多少 DAI 一眼看到</span></div>' +
        '<div class="feature"><b>按直推线汇总</b><span class="muted">哪条线在增长、增长了多少，按多少排序</span></div>' +
        '<div class="feature"><b>具体到每个地址</b><span class="muted">谁、什么时候、投了多少 DAI 或销毁多少 LGNS</span></div>' +
        '<div class="feature"><b>导出表格 · 高级 VIP</b><span class="muted">一键下载，Excel 直接打开，带交易哈希可核对</span></div></div>';
      return;
    }
    var form = ownBar(m);
    if (!addr) {
      app.innerHTML = head + form + '<div class="empty">输入一个地址开始查询，或者 <a href="#/growth/' + m.addr + '">查我自己的团队</a></div>';
      bindForm("growth");
      return;
    }
    app.innerHTML = head + form + '<div class="crumbs"><b class="mono">' + A.short(addr) + '</b><a href="#/team/' + addr + '" style="margin-left:auto">团队与等级 →</a><a href="#/tree/' + addr + '">结构图 →</a></div>' +
      '<div class="tg-sw"><a class="on" href="#/growth/' + addr + '">📊 算力 / 销毁业绩</a><a href="#/tgrowth/' + addr + '">🌀 新生态涡轮业绩 <em class="tg-new">新</em></a></div>' +
      '<section class="card" id="growth"></section>';
    bindForm("growth");
    teamGrowth(id, addr, document.getElementById("growth"));
  }

  // ---------- 新生态涡轮业绩（会员）：Helix 涡轮（0xe884…9bad）链上激活明细，具体到每个地址 ----------
  var HTURBINE = "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad";
  var HTURBINE_ACT = "0xacaa259a17211f2c464e051f86e9a8b4fccdd520290cc654066eb91e6d23359a"; // Activated(user, ailgns, buyDai, feeDai, ...)
  var HT_MAGIC = 0x41495442;
  var HEX256 = (function () { var a = []; for (var i = 0; i < 256; i++) a.push(i.toString(16).padStart(2, "0")); return a; })();
  function bytesToAddr(u8, off) {
    var s = "0x";
    for (var i = 0; i < 20; i++) s += HEX256[u8[off + i]];
    return s;
  }
  function turbineBetween(from, to) {
    if (to < from) return Promise.resolve([]);
    var ranges = [];
    for (var b = from; b <= to; b += 5000) ranges.push([b, Math.min(to, b + 4999)]);
    var groups = [];
    for (var i = 0; i < ranges.length; i += 8) groups.push(ranges.slice(i, i + 8));
    return A.pool(groups, 3, function (g) {
      return batchRpc(g.map(function (r) {
        return ["eth_getLogs", [{ address: HTURBINE, topics: [HTURBINE_ACT], fromBlock: "0x" + r[0].toString(16), toBlock: "0x" + r[1].toString(16) }]];
      })).then(function (res) {
        if (res.some(function (x) { return x == null; })) throw new Error("部分涡轮记录没读到");
        return [].concat.apply([], res);
      });
    }).then(function (chunks) {
      return [].concat.apply([], chunks.map(function (c) { return c || []; })).map(function (l) {
        var d = l.data.slice(2);
        var ail = Number(BigInt("0x" + d.slice(0, 64))) / 1e18;
        var buy = Number(BigInt("0x" + d.slice(64, 128))) / 1e18;
        var fee = Number(BigInt("0x" + d.slice(128, 192))) / 1e18;
        return { addr: ("0x" + l.topics[1].slice(26)).toLowerCase(), buy: buy, fee: fee, paid: buy + fee, ail: ail, block: parseInt(l.blockNumber, 16) };
      });
    });
  }
  function turbineDayBin(date) {
    function get(url) {
      return fetch(url).then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.arrayBuffer(); });
    }
    return get("/api/turbine-days/" + date).catch(function () {
      return get("/hk/turbine/" + date + ".bin");
    }).then(function (buf) {
      if (!buf || buf.byteLength < 24) return null;
      var dv = new DataView(buf);
      if (dv.getUint32(0, true) !== HT_MAGIC) return null;
      return { date: date, from: dv.getUint32(8, true), to: dv.getUint32(12, true), final: (dv.getUint32(16, true) & 1) === 1, count: dv.getUint32(20, true), buf: buf };
    }).catch(function () { return null; });
  }
  function loadTurbineDays(r, from, to, latest, team) {
    var dates = [];
    for (var t = r[0]; t < (r[1] || Date.now() / 1000); t += 86400) dates.push({ d: bjDate(t), t0: t, t1: Math.min(t + 86400, r[1] || latest.t) });
    return Promise.all(dates.map(function (x) { return turbineDayBin(x.d).then(function (b) { return { meta: x, bin: b }; }); })).then(function (parts) {
      var rows = [], scanned = 0, covered = 0, missingAny = false;
      parts.forEach(function (p) {
        if (!p.bin) { missingAny = true; return; }
        var b = p.bin, u8 = new Uint8Array(b.buf), dv = new DataView(b.buf);
        var span = Math.max(1, b.to - b.from), dt0 = p.meta.t0, dt1 = p.meta.t1;
        scanned += b.count;
        if (b.to > covered) covered = b.to;
        for (var i = 0, off = 24; i < b.count; i++, off += 36) {
          var blk = dv.getUint32(off + 32, true);
          if (blk < from || blk > to) continue;
          var addr = bytesToAddr(u8, off);
          var info = team[addr];
          if (!info) continue;
          var buy = dv.getUint32(off + 20, true) / 100;
          var fee = dv.getUint32(off + 24, true) / 100;
          var ail = dv.getUint32(off + 28, true) / 10000;
          rows.push({ addr: addr, buy: buy, fee: fee, paid: buy + fee, ail: ail, block: blk, line: info.line, depth: info.depth, t: dt0 + (blk - b.from) / span * (dt1 - dt0) });
        }
      });
      if (missingAny && !scanned) {
        // 索引未就绪时：若时间跨度 <= 9 万块（约 1 天）直接从链补扫；更长则提示稍候
        if (to - from > 100000) return { rows: rows, scanned: 0, partial: true };
        return turbineBetween(from, to).then(function (raw) {
          var span = Math.max(1, to - from), t0 = r[0], t1 = r[1] || latest.t;
          raw.forEach(function (d) {
            var info = team[d.addr];
            if (!info) return;
            rows.push({ addr: d.addr, buy: d.buy, fee: d.fee, paid: d.paid, ail: d.ail, block: d.block, line: info.line, depth: info.depth, t: t0 + (d.block - from) / span * (t1 - t0) });
          });
          return { rows: rows, scanned: raw.length, partial: false };
        });
      }
      // 补齐最新未落盘的几分钟区块（最多补最近 15000 块，约 4 小时）
      var needTail = covered > 0 && covered < to && (to - covered) <= 15000;
      if (!needTail) return { rows: rows, scanned: scanned, partial: missingAny };
      return turbineBetween(covered + 1, to).then(function (raw) {
        var span = Math.max(1, to - covered), tailT0 = latest.t - (to - covered), tailT1 = latest.t;
        scanned += raw.length;
        raw.forEach(function (d) {
          var info = team[d.addr];
          if (!info) return;
          rows.push({ addr: d.addr, buy: d.buy, fee: d.fee, paid: d.paid, ail: d.ail, block: d.block, line: info.line, depth: info.depth, t: tailT0 + (d.block - covered) / span * Math.max(1, tailT1 - tailT0) });
        });
        return { rows: rows, scanned: scanned, partial: missingAny };
      }).catch(function () {
        return { rows: rows, scanned: scanned, partial: missingAny };
      });
    });
  }

  function turbineGrowth(id, root, el) {
    if (!el || !member()) return;
    root = root.toLowerCase();
    var period = "today", lastRows = [], fltQ = "";
    function shell(body) {
      el.innerHTML = '<div class="card-head"><h2>🌀 新生态涡轮业绩</h2><div class="seg" id="tg-period">' +
        PERIODS.map(function (p) { return '<button data-p="' + p[0] + '"' + (p[0] === period ? ' class="on"' : "") + ">" + p[1] + "</button>"; }).join("") + "</div></div>" + body;
      el.querySelectorAll("#tg-period button").forEach(function (b) { b.onclick = function () { period = b.getAttribute("data-p"); fltQ = ""; run(); }; });
    }
    function run(fresh) {
      var my = ++runId, r = periodRange(period), latest, from, to, team = null, at = null;
      var say = function (t) { if (my === runId && A.isCurrent(id)) shell('<div class="loading">' + t + "</div>"); };
      var cached = !fresh && loadTeamCache(root);
      say(cached ? "正在读取新生态涡轮激活记录…" : "正在读取团队名单与新生态涡轮激活记录…");
      Promise.all([
        buildTeam(root, null, fresh).then(function (t) { team = t; at = teamCache[root] ? teamCache[root].at : Date.now(); return t; }),
        A.rpc("eth_getBlockByNumber", ["latest", false]).then(function (b) {
          latest = { n: parseInt(b.number, 16), t: parseInt(b.timestamp, 16) };
          return periodBlocks(r, latest);
        })
      ]).then(function (res) {
        if (my !== runId || !A.isCurrent(id)) return;
        from = res[1][0]; to = res[1][1];
        say("正在按团队名单匹配涡轮激活明细…");
        return loadTurbineDays(r, from, to, latest, team);
      }).then(function (pack) {
        if (!pack || my !== runId || !A.isCurrent(id)) return;
        var rows = pack.rows.sort(function (a, b) { return b.t - a.t; });
        lastRows = rows;
        var n = team.__n || Object.keys(team).length - 1;
        var st = '团队 ' + A.fmt(n) + ' 个地址 · 全网扫描 ' + A.fmt(pack.scanned) + ' 笔涡轮激活 · 名单更新于 ' + (at ? Math.max(1, Math.round((Date.now() - at) / 60000)) + " 分钟前" : "刚刚") +
          (pack.partial ? " · 部分早期日期正在后台同步" : "") + ' · <a href="#" id="tg-refresh">重新读取团队</a>';
        draw(rows, pack.scanned, st);
      }).catch(function () {
        if (my === runId && A.isCurrent(id)) shell('<div class="card err">涡轮业绩读取失败，请稍后再试。</div>');
      });
    }
    function draw(rows, scanned, status) {
      var teamRows = rows.filter(function (r) { return r.line !== "self"; }), selfRows = rows.filter(function (r) { return r.line === "self"; });
      var sum = function (l, k) { return l.reduce(function (t, r) { return t + (r[k] || 0); }, 0); };
      var uniq = function (l) { return Object.keys(l.reduce(function (o, r) { o[r.addr] = 1; return o; }, {})).length; };
      var lines = {};
      teamRows.forEach(function (r) {
        var L = lines[r.line] || (lines[r.line] = { line: r.line, paid: 0, buy: 0, fee: 0, ail: 0, n: 0, who: {} });
        L.paid += r.paid; L.buy += r.buy; L.fee += r.fee; L.ail += r.ail; L.n++; L.who[r.addr] = 1;
      });
      var lineList = Object.keys(lines).map(function (k) { return lines[k]; }).sort(function (a, b) { return b.paid - a.paid; });
      var fmtT = function (t) { return new Date(t * 1000).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }); };

      var html = '<p class="note g-status">' + status + "</p>" +
        '<div class="kpis" style="margin-top:4px">' +
        '<div class="kpi hero"><div class="k">团队涡轮业绩（实付 DAI）</div><div class="v num">' + A.fmt(sum(teamRows, "paid"), 2) + '<small>DAI</small></div><div class="d">' + teamRows.length + " 笔 · " + uniq(teamRows) + " 个地址</div></div>" +
        '<div class="kpi"><div class="k">其中净入池买盘</div><div class="v num">' + A.fmt(sum(teamRows, "buy"), 2) + '<small>DAI</small></div><div class="d">另有 2.5% 官方手续费 ' + A.fmt(sum(teamRows, "fee"), 2) + " DAI</div></div>" +
        '<div class="kpi"><div class="k">团队激活 AiLGNS</div><div class="v num">' + A.fmt(sum(teamRows, "ail"), 4) + '<small>AiLGNS</small></div><div class="d">Helix 涡轮（0xe884…9bad）实测激活</div></div>' +
        '<div class="kpi"><div class="k">本人涡轮业绩</div><div class="v num">' + A.fmt(sum(selfRows, "paid"), 2) + '<small>DAI</small></div><div class="d">' + selfRows.length + " 笔 · " + A.fmt(sum(selfRows, "ail"), 4) + " AiLGNS（不计入团队）</div></div></div>";

      if (!rows.length) {
        shell(html + '<div class="empty">这段时间团队里没有新生态涡轮激活记录（全网共扫描 ' + A.fmt(scanned) + " 笔）。</div>");
        bindRefresh();
        return;
      }

      // 🌀 谁在激活涡轮（高级 VIP 雷达区）：去重按实付 DAI 从大到小排，地址列表默认折叠按需展开
      var byAddr = {};
      teamRows.forEach(function (r) {
        var x = byAddr[r.addr] || (byAddr[r.addr] = { addr: r.addr, paid: 0, buy: 0, ail: 0, n: 0, line: r.line, depth: r.depth, t: r.t });
        x.paid += r.paid; x.buy += r.buy; x.ail += r.ail; x.n++; if (r.t > x.t) x.t = r.t;
      });
      var radar = Object.keys(byAddr).map(function (k) { return byAddr[k]; }).sort(function (a, b) { return b.paid - a.paid; });
      var plabel = (PERIODS.filter(function (p) { return p[0] === period; })[0] || ["", "这段时间"])[1];
      html += '<section class="radar"><div class="card-head"><h3 class="g-h" style="margin:0">🌀 谁在激活涡轮 <span class="vip vip-pro" style="font-size:12px;vertical-align:2px">' + vipEmblem("pro", 14) + '高级 VIP</span></h3><span class="muted">' + plabel + "伞下涡轮激活 " + radar.length + " 个地址 · 按实付 DAI 从大到小排</span></div>" +
        (isPro()
          ? '<div class="radar-acts"><button class="ghost" id="trd-all">复制全部地址（' + radar.length + '）</button><button class="ghost" id="trd-all2">复制地址 + 金额</button><button class="ghost tg-btn-fold" id="trd-toggle">展开地址列表（' + radar.length + '）▾</button></div><div id="trd-box" hidden></div>'
          : '<div class="rd-lock"><span class="muted">高级 VIP 专属：' + plabel + '伞下激活涡轮的 ' + radar.length + ' 个地址按业绩从高到低列出，单个复制或一键复制全部，不用翻结构图。</span><button class="ghost" id="trd-unlock">解锁高级 VIP</button></div>') + "</section>";

      html += '<h3 class="g-h">按直推线汇总</h3><div id="tg-lines-box"></div>';

      var uniqAll = uniq(rows);
      html += '<section class="tg-fold" id="tg-fold"><div class="tg-fold-hd" id="tg-fold-hd">' +
        '<div class="tg-fold-title"><h3 class="g-h" style="margin:0">涡轮业绩地址明细</h3><span class="tg-cnt">共 ' + rows.length + " 笔 · " + uniqAll + ' 个地址</span></div>' +
        '<div class="tg-fold-acts"><button class="ghost tg-btn-fold" id="tg-toggle">展开明细 ▾</button><button class="ghost" id="tg-csv" style="padding:6px 14px">导出表格</button></div></div>' +
        '<div class="tg-fold-hint" id="tg-fold-hint">已默认折叠（共 ' + rows.length + " 笔 · " + uniqAll + ' 个地址），点击「展开明细」查看或按地址筛选。</div>' +
        '<div id="tg-detail-body" hidden><div class="tg-tools" style="margin-top:10px"><input class="tg-flt" id="tg-q" placeholder="筛选地址或直推线…" value="' + A.esc(fltQ) + '" autocomplete="off" spellcheck="false"></div><div id="tg-tbl-box"></div></div></section>' +
        '<p class="note">统计新生态 Helix 涡轮合约（0xe884…9bad）链上每一次成功激活记录。实付 DAI = 进底池买币的净买盘 DAI + 2.5% 官方手续费，每笔均对应具体钱包地址。每日索引约每 2 分钟增量同步，并自动补齐最新区块，时间按区块估算误差在一分钟以内。</p>';

      shell(html);
      bindRefresh();

      // 直推线汇总：默认显示前 8 条，超过 8 条折叠展开
      var linesOpen = false;
      function paintLines() {
        var lb = document.getElementById("tg-lines-box");
        if (!lb) return;
        var show = linesOpen ? lineList : lineList.slice(0, 8);
        lb.innerHTML = '<div class="tbl-wrap"><table class="cards"><thead><tr><th class="l">直推线</th><th>实付 DAI</th><th>净买盘 DAI</th><th>激活 AiLGNS</th><th>笔数</th><th>地址数</th></tr></thead><tbody>' +
          show.map(function (L) {
            return '<tr><td data-l="直推线" class="l">' + A.addrLink(L.line, "team") + '</td><td data-l="实付 DAI"><b>' + A.fmt(L.paid, 2) + '</b></td><td data-l="净买盘 DAI">' + A.fmt(L.buy, 2) + '</td><td data-l="激活 AiLGNS">' + A.fmt(L.ail, 4) +
              '</td><td data-l="笔数">' + L.n + '</td><td data-l="地址数">' + Object.keys(L.who).length + "</td></tr>";
          }).join("") + "</tbody></table></div>" +
          (lineList.length > 8 ? '<div class="tg-more-bar"><button class="ghost" id="tg-lines-more">' + (linesOpen ? "收起直推线 ▴" : "展开全部 " + lineList.length + " 条直推线 ▾") + "</button></div>" : "");
        var lm = document.getElementById("tg-lines-more");
        if (lm) lm.onclick = function () { linesOpen = !linesOpen; paintLines(); };
      }
      paintLines();

      // 高级 VIP 雷达列表：默认折叠，点击展开时懒渲染
      var radarOpen = false, radarPainted = false;
      var trdBtn = document.getElementById("trd-toggle"), trdBox = document.getElementById("trd-box");
      if (trdBtn && trdBox) trdBtn.onclick = function () {
        radarOpen = !radarOpen;
        if (radarOpen && !radarPainted) {
          radarPainted = true;
          trdBox.innerHTML = '<div class="radar-list">' + radar.slice(0, 300).map(function (x) {
            return '<div class="rd-row"><div class="rd-main"><span class="mono rd-addr">' + x.addr + '</span><small class="muted">' + fmtT(x.t) + " · " + x.n + " 笔 · " + A.fmt(x.ail, 4) + " AiLGNS · 直推线 " + A.short(x.line) + " · 第 " + x.depth + ' 层</small></div><b class="num">+' + A.fmt(x.paid, 2) + ' DAI</b><button class="ghost rd-copy" data-a="' + x.addr + '">复制</button></div>';
          }).join("") + (radar.length > 300 ? '<p class="note">仅显示前 300 个地址，点下方「导出表格」可拿全量明细。</p>' : "") + "</div>";
          trdBox.querySelectorAll(".rd-copy").forEach(function (b) { b.onclick = function () { copyText(b.getAttribute("data-a"), b); }; });
        }
        trdBox.hidden = !radarOpen;
        trdBtn.textContent = radarOpen ? "收起地址列表 ▴" : "展开地址列表（" + radar.length + "）▾";
      };

      // 涡轮业绩地址明细：默认折叠，展开后默认每次展示 20 笔、按需继续展开
      var detailOpen = false, detailLim = 20;
      var togBtn = document.getElementById("tg-toggle"), bodyEl = document.getElementById("tg-detail-body"), hintEl = document.getElementById("tg-fold-hint");
      function setDetailOpen(open) {
        detailOpen = open;
        if (bodyEl) bodyEl.hidden = !open;
        if (hintEl) hintEl.hidden = open;
        if (togBtn) togBtn.textContent = open ? "收起明细 ▴" : "展开明细 ▾";
        if (open) paintTable();
      }
      function paintTable() {
        var q = fltQ.trim().toLowerCase();
        var list = q ? rows.filter(function (r) { return r.addr.indexOf(q) >= 0 || r.line.indexOf(q) >= 0; }) : rows;
        var box = document.getElementById("tg-tbl-box");
        if (!box) return;
        if (!list.length) { box.innerHTML = '<div class="empty">没有匹配的地址明细。</div>'; return; }
        var maxCap = Math.min(list.length, 500), lim = Math.min(detailLim, maxCap);
        var moreHtml = "";
        if (lim < maxCap || lim > 10) {
          moreHtml = '<div class="tg-more-bar">' +
            (lim < maxCap ? '<button class="ghost" id="tg-more">显示更多（已显示 ' + lim + " / " + maxCap + ' 笔）▾</button>' : "") +
            '<button class="ghost" id="tg-collapse-btm">收起明细 ▴</button></div>';
        }
        box.innerHTML = '<div class="tbl-wrap"><table class="cards"><thead><tr><th class="l">时间</th><th class="l">地址</th><th>激活 AiLGNS</th><th>实付 DAI（含费）</th><th>净买盘 DAI</th><th class="l">所属直推线</th><th>第几层</th></tr></thead><tbody>' +
          list.slice(0, lim).map(function (r) {
            return '<tr><td data-l="时间" class="l">' + fmtT(r.t) + '</td><td data-l="地址" class="l">' + A.addrLink(r.addr, "team") + '</td><td data-l="激活 AiLGNS">' + A.fmt(r.ail, 4) +
              '</td><td data-l="实付 DAI"><b>' + A.fmt(r.paid, 2) + '</b></td><td data-l="净买盘 DAI">' + A.fmt(r.buy, 2) +
              '</td><td data-l="所属直推线" class="l">' + (r.line === "self" ? "本人" : A.addrLink(r.line, "team")) + '</td><td data-l="第几层">' + (r.line === "self" ? "—" : r.depth) + "</td></tr>";
          }).join("") + "</tbody></table></div>" + moreHtml +
          (list.length > 500 && lim >= 500 ? '<p class="note">只显示最近 500 笔，导出表格可拿到全部 ' + list.length + " 笔。</p>" : "");
        var mb = document.getElementById("tg-more"), cb = document.getElementById("tg-collapse-btm");
        if (mb) mb.onclick = function () { detailLim = Math.min(500, detailLim + 50); paintTable(); };
        if (cb) cb.onclick = function () {
          setDetailOpen(false);
          var fd = document.getElementById("tg-fold");
          if (fd) fd.scrollIntoView({ behavior: "smooth", block: "nearest" });
        };
      }
      if (togBtn) togBtn.onclick = function () { setDetailOpen(!detailOpen); };
      if (hintEl) hintEl.onclick = function () { setDetailOpen(true); };
      var qEl = document.getElementById("tg-q");
      if (qEl) qEl.oninput = function () { fltQ = qEl.value; detailLim = 20; paintTable(); };

      document.getElementById("tg-csv").onclick = proOnly(function () {
        var csv = "时间,地址,激活AiLGNS,实付DAI,净买盘DAI,手续费DAI,所属直推线,第几层\n" + lastRows.map(function (r) {
          return [fmtT(r.t), r.addr, r.ail.toFixed(4), r.paid.toFixed(2), r.buy.toFixed(2), r.fee.toFixed(2), r.line === "self" ? "本人" : r.line, r.line === "self" ? 0 : r.depth].join(",");
        }).join("\n");
        if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || !("download" in document.createElement("a"))) {
          var tsv = lastRows.map(function (r) { return r.addr + "  " + r.paid.toFixed(2) + " DAI  (" + r.ail.toFixed(4) + " AiLGNS)"; }).join("\n");
          var box = document.getElementById("tg-csv-box");
          if (!box) { box = document.createElement("div"); box.id = "tg-csv-box"; document.getElementById("tg-fold-hd").insertAdjacentElement("afterend", box); }
          box.innerHTML = '<div class="csv-box"><div class="card-head"><b>涡轮地址 + 实付 DAI（' + lastRows.length + ' 行）</b><button class="ghost" id="tg-csv-copy" style="padding:6px 14px">复制全部</button></div><textarea readonly rows="6"></textarea><p class="muted">手机浏览器不能直接下载文件：点「复制全部」，直接粘到微信或备忘录。</p></div>';
          box.querySelector("textarea").value = tsv;
          document.getElementById("tg-csv-copy").onclick = function () { copyText(tsv, this); };
          box.scrollIntoView({ behavior: "smooth", block: "nearest" });
          return;
        }
        var a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
        a.download = "新生态涡轮业绩-" + root.slice(2, 8) + "-" + period + ".csv";
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      });
      proMark(document.getElementById("tg-csv"));
      var ra = document.getElementById("trd-all"), ra2 = document.getElementById("trd-all2"), ru = document.getElementById("trd-unlock");
      if (ra) ra.onclick = function () { copyText(radar.map(function (x) { return x.addr; }).join("\n"), ra); };
      if (ra2) ra2.onclick = function () { copyText(radar.map(function (x) { return x.addr + "\t" + x.paid.toFixed(2) + " DAI\t" + x.ail.toFixed(4) + " AiLGNS\t" + x.n + " 笔"; }).join("\n"), ra2); };
      if (ru) ru.onclick = proOnly(function () {});
    }
    function bindRefresh() {
      var b = document.getElementById("tg-refresh");
      if (b) b.onclick = function (e) { e.preventDefault(); delete teamCache[root]; run(true); };
    }
    run();
  }
  A.turbineGrowth = turbineGrowth;

  // 新生态涡轮业绩：会员专属页面（#/tgrowth）
  function renderTurbineGrowth(id, addr) {
    var app = A.app, m = member();
    var head = '<h1>🌀 新生态涡轮业绩 <span class="lv p1" style="vertical-align:4px">会员</span></h1>' +
      '<p class="sub">统计团队今天、昨天、近 7 天在新生态 Helix 涡轮（0xe884…9bad）的真实激活业绩：按直推线汇总，具体到每个地址与金额（高级 VIP 可一键复制与导出表格）。</p>';
    if (!m) {
      app.innerHTML = head +
        '<div class="demo-cta"><div><b>会员专属功能</b><span class="muted">' + FEE_USD + ' 美元起（LGNS / AiLGNS / DAI 任选），初级永久、高级终生</span></div><a class="btn" href="#/member">开通会员 →</a></div>' +
        '<div class="features">' +
        '<div class="feature"><b>团队涡轮业绩汇总</b><span class="muted">今天 / 昨天 / 近 7 天实付 DAI、净买盘 DAI 与激活 AiLGNS 一眼看清</span></div>' +
        '<div class="feature"><b>按直推线排行</b><span class="muted">每条直推线有多少个地址在激活涡轮、各自贡献多少业绩</span></div>' +
        '<div class="feature"><b>具体到每个地址</b><span class="muted">精确记录谁、什么时间激活了多少 AiLGNS、付了多少 DAI，支持按地址筛选</span></div>' +
        '<div class="feature"><b>一键复制与导出 · 高级 VIP</b><span class="muted">伞下激活地址一键复制或导出 CSV 表格，发团队群对账超方便</span></div></div>';
      return;
    }
    var form = ownBar(m);
    if (!addr) {
      app.innerHTML = head + form + '<div class="empty">输入一个地址开始查询，或者 <a href="#/tgrowth/' + m.addr + '">查我自己的涡轮业绩</a></div>';
      bindForm("tgrowth");
      return;
    }
    app.innerHTML = head + form + '<div class="crumbs"><b class="mono">' + A.short(addr) + '</b><a href="#/team/' + addr + '" style="margin-left:auto">团队与等级 →</a><a href="#/tree/' + addr + '">结构图 →</a></div>' +
      '<div class="tg-sw"><a href="#/growth/' + addr + '">📊 算力 / 销毁业绩</a><a class="on" href="#/tgrowth/' + addr + '">🌀 新生态涡轮业绩 <em class="tg-new">新</em></a></div>' +
      '<section class="card" id="tgrowth"></section>';
    bindForm("tgrowth");
    turbineGrowth(id, addr, document.getElementById("tgrowth"));
  }

  // 团队与等级：会员专属
  function renderTeamGate(id, addr) {
    if (member()) return A.renderTeam(id, addr);
    A.app.innerHTML = '<h1>团队与等级 <span class="lv p1" style="vertical-align:4px">会员</span></h1>' +
      '<p class="sub">查看会员地址的直推线、每条线的团队地址数和入金（DAI）、三个区业绩，以及官方 P1–P7 等级。</p>' +
      '<div class="demo-cta"><div><b>会员专属功能</b><span class="muted">' + FEE_USD + ' 美元起（LGNS / AiLGNS / DAI 任选），初级永久、高级终生</span></div><a class="btn" href="#/member">开通会员 →</a></div>' +
      '<div class="features">' +
      '<div class="feature"><b>直推线一览</b><span class="muted">每条线的等级、团队地址数、团队入金，按入金排序</span></div>' +
      '<div class="feature"><b>三个区业绩</b><span class="muted">对比下一级门槛，差多少一目了然</span></div>' +
      '<div class="feature"><b>一层层往下查</b><span class="muted">点任意直推，继续看他的团队</span></div>' +
      '<div class="feature"><b>全网等级分布</b><span class="muted">P1–P7 各有多少个地址、门槛多少</span></div></div>' +
      '<p class="note">开通后同时解锁「团队新增业绩」「新生态涡轮业绩」和「团队结构图」。<a href="#/tree">先看看结构图示例 →</a></p>';
  }

  // ---------- 页面：上级查询（高级 VIP）：输入任意地址（比如卖币的地址），列出他的所有上级，一直到最顶层 ----------
  function copyText(text, btn) {
    if (A.addrCopyBlocked && A.addrCopyBlocked(text)) { A.addrGuardWarn(); return; } // 🛡 防转错：别人的单个地址不给复制（addrguard.js）
    function ok() { var t = btn.textContent; btn.textContent = "已复制 ✓"; setTimeout(function () { btn.textContent = t; }, 1500); }
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(ok, fallback);
    fallback();
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); ok(); } catch (e) { btn.textContent = "请长按地址复制"; }
      ta.remove();
    }
  }
  function renderUpline(id, addr) {
    var app = A.app, head = '<h1>上级查询 <span class="vip vip-pro" style="font-size:.5em">' + vipEmblem("pro", 18) + '高级 VIP</span></h1>' +
      '<p class="sub">输入团队里的任意地址（比如卖币地址），列出他的整条上级线，可一次复制，用来锁定他在哪条线。</p>';
    if (!isPro()) {
      app.innerHTML = head + '<div class="demo-cta"><div><b>高级 VIP · 尊享级专属</b><span class="muted">' + (member() ? "你已是初级 VIP，补 " + (PRO_USD - FEE_USD) + " 美元差价即可升级" : PRO_USD + " 美元等值，一次付款终生使用") + '</span></div><a class="btn" href="#/member">' + (member() ? "去升级 →" : "开通会员 →") + "</a></div>" +
        '<div class="features"><div class="feature"><b>卖币地址锁定上级</b><span class="muted">输入团队里的卖币地址，立刻看到他的上级、上级的上级，一直到最顶层</span></div>' +
        '<div class="feature"><b>整条链一键复制</b><span class="muted">整条上级链一次复制，直接发给团队长</span></div>' +
        '<div class="feature"><b>标出 P 等级</b><span class="muted">链上哪个上级有官方 P 等级，一眼看到</span></div></div>';
      return;
    }
    app.innerHTML = head + '<form class="search" id="up-form"><input id="up-a" placeholder="输入要查的地址 0x…" value="' + A.esc(/^0x[0-9a-fA-F]{40}$/.test(addr) && window.AIL.addrOK && !window.AIL.addrOK(addr) ? "" : (addr || "")) + '" autocomplete="off" spellcheck="false"><button>查询上级</button></form><div id="up-out"></div>';
    document.getElementById("up-form").onsubmit = function (e) {
      e.preventDefault();
      var a = document.getElementById("up-a").value.trim().toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(a)) { document.getElementById("up-out").innerHTML = '<div class="card err">地址格式不对</div>'; return; }
      if (a !== addr) location.hash = "#/upline/" + a; else show(a);
    };
    if (addr) show(addr);
    function show(a) {
      var out = document.getElementById("up-out");
      out.innerHTML = '<div class="loading">正在一层层往上查…（第一次查一条很长的链可能要 10 秒左右，查过的秒出）</div>';
      fetch("/api/upline?addr=" + a).then(function (r) { return r.json(); }).then(function (d) {
        if (!A.isCurrent(id)) return;
        if (d.error) throw new Error(d.error);
        var me = member().addr;
        if (a !== me && !d.chain.some(function (x) { return String(x.a).toLowerCase() === me; })) {
          out.innerHTML = '<div class="card err">这个地址不在你的团队里（会员地址 ' + A.short(me) + ' 不是他的上级）。上级查询只能查自己团队里的地址。</div>';
          return;
        }
        if (!d.chain.length) { out.innerHTML = '<div class="card">' + (d.bound ? "这个地址已经是最顶层，没有上级。" : "这个地址还没有绑定推荐人，查不到上级。") + "</div>"; return; }
        var rows = d.chain.map(function (x, i) {
          return '<div class="up-row"><span class="up-n">上 ' + (i + 1) + ' 级</span><span class="mono up-a">' + x.a + "</span>" +
            (x.level ? '<span class="lv p' + Math.min(x.level, 7) + '">P' + x.level + "</span>" : "") +
            '<span class="up-act"><button class="ghost" data-copy="' + x.a + '">复制</button><a href="#/wallet/' + x.a + '">查看</a></span></div>';
        }).join("");
        var plain = d.chain.map(function (x) { return x.a; }).join("\n");
        var labeled = "查询地址：" + a + "\n" + d.chain.map(function (x, i) { return "上" + (i + 1) + "级：" + x.a + (x.level ? "（P" + x.level + "）" : ""); }).join("\n");
        var leaders = d.chain.filter(function (x) { return x.level; }).length;
        out.innerHTML = '<section class="card"><div class="card-head"><h2>共 ' + d.chain.length + " 层上级</h2>" + '<span class="muted">' + (leaders ? "其中 " + leaders + " 个有 P 等级" : "") + "</span></div>" +
          '<div class="up-row up-self"><span class="up-n">查询地址</span><span class="mono up-a">' + a + '</span><span class="up-act"><button class="ghost" data-copy="' + a + '">复制</button></span></div>' +
          '<div class="up-list">' + rows + "</div>" +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px"><button id="up-copy-all">复制全部上级地址</button><button class="ghost" id="up-copy-lab">复制带层级的列表</button></div>' +
          '<p class="note">上 1 级是他的直接推荐人，数字越大越靠近最顶层。</p></section>';
        out.querySelectorAll("[data-copy]").forEach(function (b) { b.onclick = function () { copyText(b.getAttribute("data-copy"), b); }; });
        document.getElementById("up-copy-all").onclick = function () { copyText(plain, this); };
        document.getElementById("up-copy-lab").onclick = function () { copyText(labeled, this); };
      }).catch(function (e) {
        if (A.isCurrent(id)) out.innerHTML = '<div class="card err">' + A.esc((e && e.message) || "查询失败，请稍后重试") + "</div>";
      });
    }
  }

  // 会员区的二级菜单：会员中心 / 钱包快查 / 收益计算器 / 团队与等级 / 团队新增业绩 / 涡轮业绩 / 团队结构图 / 上级查询 / 官方资金池（9 格 3×3 对称）
  function subnav() {
    var el = document.getElementById("subnav");
    if (!el) return;
    var tab = (location.hash.replace(/^#\/?/, "").split("/")[0]) || "";
    if (["member", "wallet", "calc", "team", "growth", "tgrowth", "tree", "upline", "funds"].indexOf(tab) < 0) { el.hidden = true; return; }
    var lock = member() ? "" : ' <span class="lock">🔒</span>';
    el.hidden = false;
    var mm = member();
    // 每项一个小图标；手机上排成三行 3×3 对称宫格，不用左右拖
    var ICON = {
      member: '<path d="M4 17h16l-1.6-8.5-4.4 3.3L12 6l-2 5.8-4.4-3.3z"/><path d="M5 20h14"/>',
      wallet: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.3"/>',
      calc: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><rect x="7.5" y="6.2" width="9" height="3.2" rx="1"/><path d="M8 13h1.5M11.25 13h1.5M14.5 13H16M8 16.8h1.5M11.25 16.8h1.5M14.5 16.8H16"/>',
      team: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.8 14.2c2.4.2 4 1.8 4.6 4.8"/>',
      growth: '<path d="M4 19h16"/><path d="M5 15l4.5-4.5 3.5 3 6-6.5"/><path d="M14.5 7H19v4.5"/>',
      tgrowth: '<circle cx="12" cy="12" r="2.2"/><path d="M12 9.8V4.5c2.2 0 4 1.2 4.8 3"/><path d="M14.2 12h5.3c0 2.2-1.2 4-3 4.8"/><path d="M12 14.2v5.3c-2.2 0-4-1.2-4.8-3"/><path d="M9.8 12H4.5c0-2.2 1.2-4 3-4.8"/>',
      tree: '<rect x="9" y="3" width="6" height="4.5" rx="1.2"/><rect x="3" y="16" width="6" height="4.5" rx="1.2"/><rect x="15" y="16" width="6" height="4.5" rx="1.2"/><path d="M12 7.5V12M6 16v-2.5h12V16"/>',
      upline: '<path d="M12 21V8"/><path d="M7 12.5L12 7.5l5 5"/><circle cx="12" cy="4" r="1.6"/>',
      funds: '<path d="M4 20h16"/><rect x="5" y="11" width="3.4" height="6" rx="1"/><rect x="10.3" y="6" width="3.4" height="11" rx="1"/><rect x="15.6" y="9" width="3.4" height="8" rx="1"/>',
      rank: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8.5 20h7M10 17h4"/>'
    };
    el.innerHTML = [["member", "会员中心", mm ? ' <span class="vip-mini ' + (mm.tier === "pro" ? "gold" : "green") + '">' + TIERS[mm.tier].short + "</span>" : ""], ["wallet", "钱包快查", ""], ["calc", "收益计算器", ' <span class="vip-mini green">新</span>'], ["team", "团队与等级", lock], ["growth", "团队新增业绩", lock], ["tgrowth", "涡轮业绩", lock], ["tree", "团队结构图", lock], ["upline", "上级查询", isPro() ? "" : ' <span class="vip-mini">高级</span>'], ["funds", "官方资金池", ' <span class="vip-mini green">免费</span>']].map(function (t) {
      return '<a href="#/' + t[0] + '"' + (t[0] === tab ? ' class="on"' : "") + '><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[t[0]] + "</svg><span>" + t[1] + t[2] + "</span></a>";
    }).join("") + (tab === "member" || AREA.indexOf(tab) >= 0 ? '<div class="mem-sw" data-mem-sw>' + switchRow() + "</div>" : ""); // 「切换账户」：会员中心、团队、业绩、涡轮业绩、结构图共用这一行
  }
  window.addEventListener("hashchange", subnav);
  subnav(); // 直接打开 #/wallet 这类不是 member.js 渲染的页面，也要显示二级菜单

  // ---------- 切换账户 ----------
  // 那一行里有：这个浏览器查到过的其他会员账户、钱包里现在连着的账户。没有别的账户就不出现
  function areaTab() { return location.hash.replace(/^#\/?/, "").split(/[\/?]/)[0]; }
  function walletNow() { return (A.wallets && A.wallets.account && A.wallets.account()) || ""; }
  function switchRow() {
    var m = member(), w = walletNow(), l = roster().filter(function (x) { return !m || x.addr !== m.addr; });
    var h = l.map(function (x) { return '<button type="button" class="ghost" data-mem="' + x.addr + '"><b class="mono">' + A.short(x.addr) + "</b><span>" + TIERS[x.tier].short + "</span></button>"; }).join("");
    var box = m ? null : document.getElementById("mem-addr"), at = m ? m.addr : ((box && box.value) || "").trim().toLowerCase(); // at = 这一页现在讲的是哪个地址
    if (at && w && w !== at && !l.some(function (x) { return x.addr === w; })) {
      h += notMem[w] ? '<span class="mem-no"><b class="mono">' + A.short(w) + "</b><span>还不是会员</span></span>"
        : '<button type="button" class="ghost" data-mem="' + w + '"' + (looking === w ? " disabled" : "") + '><b class="mono">' + A.short(w) + "</b><span>" + (looking === w ? "正在查…" : "当前钱包") + "</span></button>";
    }
    if (w && (m || h)) h += '<button type="button" class="ghost" data-mem-pick>从钱包里选</button>'; // 有的钱包（MetaMask 等）新账户没连过本站时不会自动换，要请钱包弹出「选账户」
    return h ? "<span>切换账户</span>" + h : "";
  }
  function paintRow() { [].forEach.call(document.querySelectorAll("[data-mem-sw]"), function (b) { var h = switchRow(); if (b.innerHTML !== h) b.innerHTML = h; }); }
  // 切到另一个会员账户：人还在同一个功能里，数据换成新账户的
  function useMember(x) {
    lookNo++; looking = ""; leftAddr = "";
    saveMember(x); warmTree(x.addr); A.ownOnly = null; subnav();
    var t = areaTab();
    if (AREA.indexOf(t) >= 0) location.replace("#/" + t + "/" + x.addr);
    else if (t === "member") window.dispatchEvent(new HashChangeEvent("hashchange"));
    recheck(true);
  }
  // 没在这个浏览器查过的账户：查一次，是会员就切过去；不是就在那一行写明，页面还留在原来的账户
  function askMember(a) {
    if (looking === a) return;
    var no = ++lookNo; looking = a; paintRow();
    lookup(a).then(function (t) {
      if (no !== lookNo) return; // 等的时候客户自己又点了别的账户：以客户点的为准
      looking = "";
      if (t && t.tier) return useMember({ addr: a, tier: t.tier, usd: t.usd, payments: t.payments, at: Date.now(), inheritFrom: t.inheritFrom || undefined, part: t.part || undefined });
      notMem[a] = 1; paintRow();
    }, function (e) { if (no !== lookNo) return; looking = ""; if (e && e.message === "TRANSFERRED") notMem[a] = 1; paintRow(); });
  }
  // 进会员区、或者人就在会员区里：钱包和上次来的时候不是同一个账户了，就跟到新账户。钱包没换过的不动（客户自己选的是哪个就看哪个）
  // 会员中心里摆着付款表单的（没开通、或初级待升级）绝不自动换：客户常常是特意换成小号来给大号付款，页面跟着换，钱就记到小号头上了。只在上面给个能点的账户
  function follow() {
    var m = member(), w = walletNow(), s = ""; if (!w) return;
    if (areaTab() === "member" && (!m || m.tier !== "pro")) return paintRow();
    try { s = localStorage.getItem(SEEN_KEY) || ""; localStorage.setItem(SEEN_KEY, w); } catch (e) { /* 隐私模式不保存 */ }
    var hit = roster().filter(function (x) { return x.addr === w; })[0];
    if (!m || m.addr === w || !s || s === w || notMem[w]) return paintRow();
    if (hit) return useMember(hit);
    askMember(w);
  }
  function enter() { try { A.wallets.silent().then(follow, function () { /* 没连钱包：不用跟 */ }); } catch (e) { /* 忽略 */ } }
  A.wallets.onAccounts(function () {
    var t = areaTab(); leftAddr = "";
    if (t !== "member" && AREA.indexOf(t) < 0) return; // 不在会员区：先不查，等进会员区再说
    var box = t === "member" && !member() && document.getElementById("mem-addr");
    if (box && !box.value && !pendingOrder()) { window.dispatchEvent(new HashChangeEvent("hashchange")); return; } // 停在填地址那一步、框还空着：填上新账户。框里已经有地址的不动
    follow();
  });
  document.addEventListener("click", function (e) {
    var pk = e.target.closest && e.target.closest("[data-mem-pick]");
    if (pk) {
      e.preventDefault(); var was = walletNow();
      A.wallets.reselect().then(function (a) { // 选了新账户的，下面 onAccounts 会接着换；还是老账户就告诉客户怎么办
        if (String((a && a[0]) || "").toLowerCase() === was) AIL.errTip("钱包给的还是这个账户。请先在钱包里切到要用的账户，网站几秒内会自动跟着换。", document.querySelector("[data-mem-sw]"));
      }, function (err) { AIL.errTip(walletError(err), document.querySelector("[data-mem-sw]")); });
      return;
    }
    var b = e.target.closest && e.target.closest("[data-mem]"); if (!b || b.disabled) return;
    e.preventDefault();
    var a = b.getAttribute("data-mem"), hit = roster().filter(function (x) { return x.addr === a; })[0];
    if (hit) useMember(hit); else askMember(a);
  });
  A.pages.member = function (id, a) { subnav(); renderMember(id, a); enter(); };
  // 会员功能只能查会员地址：地址不是会员地址就转回会员地址
  function ownOnly(route, render) {
    return function (id, a) {
      var m = member();
      A.ownOnly = m ? m.addr : null;
      if (m && a !== m.addr) { location.replace("#/" + route + "/" + m.addr); return; }
      subnav();
      render(id, a);
      enter();
    };
  }
  window.addEventListener("hashchange", function () {
    var tab = location.hash.replace(/^#\/?/, "").split("/")[0];
    if (["team", "growth", "tgrowth", "tree"].indexOf(tab) < 0) A.ownOnly = null;
  });
  if (member()) warmTree(member().addr);
  // 本浏览器存的是初级：打开网站时后台再查一次（站长手动升级、补差价到账、OTC 成交满额等），查到高级就自动升级，不用顾客手动「换个地址」重查
  function recheck(now) {
    var m = member();
    if (!m) return;
    rosterPut(m);
    // 这个地址的会员已经转赠给别人：本浏览器自动退出
    memberApi(m.addr).then(function (srv) { if (srv.transferredTo) rosterDrop(m.addr); if (srv.transferredTo && member() && member().addr === m.addr) { logout(); A.ownOnly = null; subnav(); window.dispatchEvent(new HashChangeEvent("hashchange")); } }).catch(function () {});
    if (m.tier === "pro") return;
    try { if (!now && Date.now() - Number(sessionStorage.getItem("ailgns-recheck") || 0) < 600000) return; sessionStorage.setItem("ailgns-recheck", String(Date.now())); } catch (e) { /* 忽略 */ }
    lookup(m.addr).then(function (t) {
      var now = member();
      if (!t || !now || now.addr !== m.addr || now.tier === "pro") return;
      if (t.tier !== "pro") { if (now.part && !t.part) { delete now.part; saveMember(now); } return; } // 这回查全了，还是初级
      activate(m.addr, t);
      subnav();
      window.dispatchEvent(new HashChangeEvent("hashchange")); // 重新渲染当前页面
    }).catch(function () {});
  }
  recheck();
  A.pages.tree = ownOnly("tree", renderTree);
  A.pages.team = ownOnly("team", renderTeamGate);
  A.pages.growth = ownOnly("growth", renderGrowth);
  A.pages.tgrowth = ownOnly("tgrowth", renderTurbineGrowth);
  A.pages.upline = function (id, a) { A.ownOnly = null; subnav(); renderUpline(id, a); };
  // 暴露会员状态给会员区工具页（如 #/calc 导出 CSV 鉴权）
  A.isMember = function () { return !!member(); };
  A.isPro = isPro;
  // 给 otc.js 用的钱包工具
  A.wallet = { get: wallet, switchChain: switchChain, switchTo: switchTo, waitReceipt: waitReceipt, waitOn: waitOn, rpcOn: rpcOn, error: walletError, CHAIN: CHAIN, CHAINS: CHAINS };
})();
