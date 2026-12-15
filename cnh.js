// 💴 币种直转人民币（Anubis 链 DAI / AiLGNS / LGNS 一键直兑 + BAXS 外部 USDT 充币）
// 隐藏内测路由：#/cnh（客户丝滑直兑页） + #/cnh/admin（后台配置与 BAXS 履约台）
// 严守前后台分离与隐藏内测：前台导航、抽屉菜单、客服、更新日志均不露出，仅通过直达链接或 #/labs 进入。
(function () {
  "use strict";
  var A = window.AIL;
  var K = function () { return A.otcKit; };
  var LS_ORDS = "cnh_my_orders_v1";
  var LS_PEND = "cnh_pend_anubis_v1";
  var DEFAULT_ANUBIS_WAL = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
  var ANUBIS_DAI_ADDR = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";

  var rid = 0, pubData = null, admData = null, account = "", accDomain = "";
  var payMode = "anubis"; // "anubis" (DAI / AiLGNS / LGNS 一键直兑) | "usdt" (TRC20 / ERC20 / SOL)
  var selAsset = "DAI";   // "DAI" | "AiLGNS" | "LGNS"
  var selNet = "TRC20";   // "TRC20" | "ERC20" | "SOL"
  var amtStr = "20", activeId = "", busy = false, admFilter = "all";
  var bals = { DAI: null, AiLGNS: null, LGNS: null };
  var draft = { name: "", mobile: "", idCard: "", bankName: "", cardNo: "", remarks: "", wallet: "" };
  var pollTimer = 0;

  var NET_META = {
    ANUBIS: { label: "Anubis 链", short: "Anubis", txUrl: "" },
    TRC20:  { label: "Tron (TRC20)", short: "TRC20", txUrl: "https://tronscan.org/#/transaction/" },
    ERC20:  { label: "Ethereum (ERC20)", short: "ERC20", txUrl: "https://etherscan.io/tx/" },
    SOL:    { label: "Solana (SOL)", short: "Solana", txUrl: "https://solscan.io/tx/" }
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function g(id) { return document.getElementById(id); }
  function low(s) { return String(s || "").toLowerCase(); }
  function pad(a) { return low(a).replace(/^0x/, "").padStart(64, "0"); }
  function shortAddr(a) { a = String(a || ""); return a.length > 12 ? (a.slice(0, 6) + "…" + a.slice(-4)) : a; }
  function two(n) { return (n < 10 ? "0" : "") + Math.max(0, Math.floor(n)); }
  function round2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
  function round4(v) { return Math.round((Number(v) || 0) * 10000) / 10000; }
  function round6(v) { return Math.round((Number(v) || 0) * 1e6) / 1e6; }
  function num(v, d) {
    var n = Number(v);
    return isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }) : "—";
  }
  function fmtTok(v, sym) {
    var n = Number(v);
    if (!isFinite(n)) return "—";
    var d = sym === "AiLGNS" ? (n < 1 ? 4 : 3) : (sym === "LGNS" ? 2 : 2);
    return n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: d });
  }
  function bjTime(ms) {
    if (!ms) return "—";
    var d = new Date(Number(ms) + 8 * 3600e3);
    return two(d.getUTCMonth() + 1) + "-" + two(d.getUTCDate()) + " " + two(d.getUTCHours()) + ":" + two(d.getUTCMinutes());
  }
  function adminKey() {
    try { return localStorage.getItem("fbKey") || localStorage.getItem("ptnKey") || ""; } catch (e) { return ""; }
  }
  function clearBadKey() {
    try { localStorage.removeItem("fbKey"); } catch (e) {}
  }

  function toRawAmount(valStr, dec) {
    var s = String(valStr || "").trim().replace(/,/g, "");
    if (!/^\d+(\.\d+)?$/.test(s)) return 0n;
    var parts = s.split(".");
    var intP = parts[0] || "0";
    var fracP = (parts[1] || "").slice(0, dec);
    while (fracP.length < dec) fracP += "0";
    return BigInt(intP) * (10n ** BigInt(dec)) + BigInt(fracP || "0");
  }

  function rawToFloat(raw, dec) {
    if (raw == null) return null;
    try {
      var b = BigInt(raw);
      if (dec === 9) return Number(b) / 1e9;
      return Number(b / (10n ** 12n)) / 1e6;
    } catch (e) { return null; }
  }

  function syncDraftFromDom() {
    if (g("cnh-name")) draft.name = g("cnh-name").value;
    if (g("cnh-mob")) draft.mobile = g("cnh-mob").value;
    if (g("cnh-idcard")) draft.idCard = g("cnh-idcard").value;
    if (g("cnh-bank")) draft.bankName = g("cnh-bank").value;
    if (g("cnh-card")) draft.cardNo = g("cnh-card").value;
    if (g("cnh-rem")) draft.remarks = g("cnh-rem").value;
    if (g("cnh-wal")) draft.wallet = g("cnh-wal").value;
  }

  function loadSavedIds() {
    try {
      var arr = JSON.parse(localStorage.getItem(LS_ORDS) || "[]");
      return Array.isArray(arr) ? arr.filter(function (x) { return /^CNH-\d{8}-[A-Z0-9]{4,8}$/.test(String(x || "")); }).slice(0, 20) : [];
    } catch (e) { return []; }
  }
  function saveOrderId(id) {
    if (!id) return;
    var arr = loadSavedIds().filter(function (x) { return x !== id; });
    arr.unshift(id);
    try { localStorage.setItem(LS_ORDS, JSON.stringify(arr.slice(0, 20))); } catch (e) {}
  }
  function savePendAnubis(obj) {
    try {
      if (!obj) localStorage.removeItem(LS_PEND);
      else localStorage.setItem(LS_PEND, JSON.stringify(obj));
    } catch (e) {}
  }
  function loadPendAnubis() {
    try { return JSON.parse(localStorage.getItem(LS_PEND) || "null"); } catch (e) { return null; }
  }

  function copyText(txt, btnEl, resetLabel) {
    var oldTxt = resetLabel || (btnEl ? btnEl.textContent : "复制");
    var ok = function () {
      if (!btnEl) return;
      btnEl.textContent = "✅ 已复制";
      setTimeout(function () { btnEl.textContent = oldTxt; }, 1600);
    };
    var fb = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = txt; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-999px;top:0";
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, 9999);
        var r = document.execCommand("copy");
        document.body.removeChild(ta);
        if (r) ok();
      } catch (e) {}
    };
    try { navigator.clipboard.writeText(txt).then(ok, fb); } catch (e) { fb(); }
  }

  function getCurAnubisTok() {
    var list = (pubData && pubData.cfg && pubData.cfg.anubisTokens) || [];
    return list.filter(function (x) { return x.id === selAsset; })[0] || list[0] || { id: "DAI", sym: "DAI", dec: 18, priceUsd: 1, spreadBps: 0, quick: [10, 50, 100, 500, 1000], ready: false };
  }

  function calcQuoteLocal(asset, amount, prices, cfg) {
    var a = round6(Number(amount) || 0);
    var px = (asset === "USDT" || asset === "DAI") ? 1 : round6(Number((prices && prices[asset]) || 0));
    if (!(a > 0) || !(px > 0) || !cfg) {
      return { asset: asset, amount: 0, tokenPriceUsd: px, equivUsdt: 0, usdGross: 0, spreadBps: 0, spreadUsd: 0, platformFeeBps: 0, platformFeeUsd: 0, baxsFeeBps: 0, baxsCryptoFeeUsd: 0, platformTotalBps: 0, totalFeeBps: 0, usdNet: 0, cnhGross: 0, rmbTransferFee: (cfg && cfg.rmbTransferFee) || 0, cnhNet: 0, effRate: 0, effCnhPerToken: 0 };
    }
    var equivUsdt = round2(a * px);
    var usdGross = round4(a * px * Number(cfg.usdtToUsd || 0.99881));
    var baxsFeeBps = Math.min(200, Math.max(0, Number(cfg.cryptoFeeBps != null ? cfg.cryptoFeeBps : 30)));
    var daiCapBps = Math.min(200, Math.max(30, Number(cfg.daiCapBps != null ? cfg.daiCapBps : 200)));
    var platCapBps = Math.min(200, Math.max(0, Number(cfg.platformCapBps != null ? cfg.platformCapBps : 200)));
    var cfgPlatBps = Math.min(200, Math.max(0, Number(cfg.platformFeeBps != null ? cfg.platformFeeBps : 170)));
    var spreadBps = 0;
    var platformFeeBps = 0;
    if (asset === "USDT" || asset === "DAI") {
      var rawPlat = Math.min(platCapBps, cfgPlatBps + (asset === "DAI" ? Number(cfg.daiSpreadBps || 0) : 0));
      platformFeeBps = Math.max(0, Math.min(rawPlat, Math.max(0, daiCapBps - baxsFeeBps)));
    } else {
      spreadBps = Math.min(platCapBps, Math.max(0, Number(cfg.tokenSpreadBps != null ? cfg.tokenSpreadBps : 100)));
      platformFeeBps = Math.max(0, Math.min(cfgPlatBps, platCapBps - spreadBps));
    }
    var platformTotalBps = spreadBps + platformFeeBps;
    var totalFeeBps = platformTotalBps + baxsFeeBps;
    var spreadUsd = round4(usdGross * (spreadBps / 10000));
    var platformFeeUsd = round4(usdGross * (platformFeeBps / 10000));
    var baxsCryptoFeeUsd = round4(usdGross * (baxsFeeBps / 10000));
    var usdNet = Math.max(0, round4(usdGross - spreadUsd - platformFeeUsd - baxsCryptoFeeUsd));
    var cnhGross = round2(usdNet * Number(cfg.usdToCnh || 6.668));
    var rmbFee = Number(cfg.rmbTransferFee || 0);
    var cnhNet = Math.max(0, round2(cnhGross - rmbFee));
    return {
      asset: asset,
      amount: a,
      tokenPriceUsd: px,
      equivUsdt: equivUsdt,
      usdGross: usdGross,
      spreadBps: spreadBps,
      spreadUsd: spreadUsd,
      platformFeeBps: platformFeeBps,
      platformFeeUsd: platformFeeUsd,
      baxsFeeBps: baxsFeeBps,
      baxsCryptoFeeUsd: baxsCryptoFeeUsd,
      platformTotalBps: platformTotalBps,
      totalFeeBps: totalFeeBps,
      usdNet: usdNet,
      cnhGross: cnhGross,
      rmbTransferFee: rmbFee,
      cnhNet: cnhNet,
      effRate: equivUsdt > 0 ? round4(cnhNet / equivUsdt) : 0,
      effCnhPerToken: a > 0 ? round4(cnhNet / a) : 0
    };
  }

  function refreshWalletBalances() {
    var kit = K();
    if (!account || !kit || !kit.balance || !pubData || !pubData.cfg) return Promise.resolve();
    var toks = pubData.cfg.anubisTokens || [];
    if (A.nameOf && !accDomain) {
      A.nameOf(account).then(function (nm) {
        if (nm) { accDomain = nm; if (A.isCurrent(rid) && !/^#\/cnh\/admin\b/.test(location.hash)) updateBalDom(); }
      }, function () {});
    }
    return Promise.all(toks.map(function (t) {
      return kit.balance(t.addr, account).then(function (w) {
        bals[t.id] = rawToFloat(w, t.dec);
      }, function () {});
    })).then(function () {
      if (A.isCurrent(rid) && !/^#\/cnh\/admin\b/.test(location.hash)) updateBalDom();
    });
  }

  function updateBalDom() {
    var wEl = g("cnh-wal-who");
    if (wEl && account) wEl.textContent = accDomain ? (accDomain + " (" + shortAddr(account) + ")") : shortAddr(account);
    ["DAI", "AiLGNS", "LGNS"].forEach(function (sym) {
      var el = g("cnh-bal-" + sym);
      if (el) el.textContent = bals[sym] != null ? ("余额 " + fmtTok(bals[sym], sym)) : (account ? "读取中…" : "连接查看余额");
    });
    var curBalEl = g("cnh-cur-bal");
    if (curBalEl && payMode === "anubis") {
      curBalEl.textContent = bals[selAsset] != null ? ("可用 " + fmtTok(bals[selAsset], selAsset) + " " + selAsset) : "";
    }
  }

  function fetchPublic(extraId) {
    var ids = loadSavedIds();
    if (extraId && ids.indexOf(extraId) < 0) ids.unshift(extraId);
    var qs = [];
    if (ids.length) qs.push("orders=" + encodeURIComponent(ids.slice(0, 20).join(",")));
    if (account) qs.push("a=" + encodeURIComponent(account));
    return fetch("/api/cnh" + (qs.length ? ("?" + qs.join("&")) : "")).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok) {
        pubData = j;
        var nets = (j.cfg && j.cfg.nets) || [];
        var cur = nets.filter(function (x) { return x.id === selNet; })[0];
        if (!cur || !cur.ready) {
          var firstReady = nets.filter(function (x) { return x.ready; })[0];
          if (firstReady) selNet = firstReady.id;
        }
        if (j.cfg && !j.cfg.anubisReady && j.cfg.anyUsdtReady) payMode = "usdt";
        if (!activeId && j.orders && j.orders.length) activeId = j.orders[0].id;
      }
      return pubData;
    });
  }

  function txLinkHtml(net, hash) {
    if (!hash) return '<span class="muted">尚未提交</span>';
    var shortH = hash.length > 22 ? (hash.slice(0, 10) + "…" + hash.slice(-8)) : hash;
    // Anubis 链严守全站中文账本规范：绝不跳外部官方浏览器
    if (net === "ANUBIS") {
      return '<a class="cnh-txlk mono" href="#/scan/tx/' + esc(hash) + '">' + esc(shortH) + "（中文账本）›</a>";
    }
    var m = NET_META[net];
    if (m && m.txUrl) {
      return '<a class="cnh-txlk mono" href="' + esc(m.txUrl + hash) + '" target="_blank" rel="noopener">' + esc(shortH) + " ↗</a>";
    }
    return '<code class="mono">' + esc(shortH) + "</code>";
  }

  function statusBadge(st) {
    var meta = (pubData && pubData.statusMeta && pubData.statusMeta[st]) || (admData && admData.statusMeta && admData.statusMeta[st]) || { label: st, tone: "muted" };
    return '<span class="cnh-st ' + esc(meta.tone || "muted") + '">' + esc(meta.label || st) + "</span>";
  }

  function defaultAmtForAsset(sym) {
    if (sym === "AiLGNS") return "0.02";
    if (sym === "LGNS") return "100";
    return "20";
  }

  function updateQuoteDom() {
    if (!pubData || !pubData.cfg) return;
    var cfg = pubData.cfg;
    var activeAsset = payMode === "anubis" ? selAsset : "USDT";
    var q = calcQuoteLocal(activeAsset, amtStr, pubData.prices, cfg);

    var outEl = g("cnh-q-cnh");
    if (outEl) outEl.textContent = q.cnhNet > 0 ? ("¥ " + num(q.cnhNet, 2)) : "¥ 0.00";

    var rateEl = g("cnh-q-rate");
    if (rateEl) {
      if (q.cnhNet > 0) {
        if (activeAsset === "DAI" || activeAsset === "USDT") {
          rateEl.textContent = "1 " + activeAsset + " ≈ ¥" + num(q.effCnhPerToken, 4);
        } else {
          rateEl.textContent = "1 " + activeAsset + " ≈ $" + num(q.tokenPriceUsd, activeAsset === "LGNS" ? 4 : 2) + " ≈ ¥" + num(q.effCnhPerToken, 2);
        }
      } else {
        rateEl.textContent = "输入数量实时试算";
      }
    }

    var eqEl = g("cnh-amt-eq");
    if (eqEl) {
      eqEl.textContent = q.equivUsdt > 0 ? ("≈ $" + num(q.equivUsdt, 2) + " USD") : "";
    }

    var bdEl = g("cnh-q-bd");
    if (bdEl) {
      var fmtPct = function (bps) { return (Number(bps || 0) / 100).toFixed(2).replace(/\.00$/, ""); };
      var rows = "";
      if (q.spreadBps > 0) {
        rows += '<div><span>① ' + esc(activeAsset) + ' 平台 OTC 卖币手续费（' + esc(fmtPct(q.spreadBps)) + '%）</span><b>-$' + num(q.spreadUsd, 2) + " USD</b></div>";
      }
      if (q.platformFeeBps > 0) {
        var capTxt = q.spreadBps > 0 ? ('含 OTC 平台共 ' + fmtPct(q.platformTotalBps) + '% 封顶') : ('含 BAXS 共 ' + fmtPct(q.totalFeeBps) + '% 封顶');
        rows += '<div><span>' + (q.spreadBps > 0 ? "②" : "①") + ' 平台出金服务费（' + esc(fmtPct(q.platformFeeBps)) + '% · ' + esc(capTxt) + '）</span><b>-$' + num(q.platformFeeUsd, 2) + " USD</b></div>";
      }
      rows += '<div><span>' + (q.spreadBps > 0 ? "③" : "②") + ' BAXS 换汇（USDT→USD ' + esc(fmtPct(q.baxsFeeBps)) + '% · USD→CNH ' + num(cfg.usdToCnh, 4) + ' · 0 费）</span><b>' + (q.cnhGross > 0 ? ("¥" + num(q.cnhGross, 2)) : "—") + "</b></div>";
      rows += '<div><span>' + (q.spreadBps > 0 ? "④" : "③") + ' 大陆银行卡打款（BAXS RMB Settlement）</span><b class="ok">' + (cfg.rmbTransferFee > 0 ? ("-¥" + num(cfg.rmbTransferFee, 2)) : "0 CNH 免手续费") + "</b></div>";
      bdEl.innerHTML = rows;
    }

    var goBtn = g("cnh-go");
    if (goBtn && !busy && payMode === "anubis" && cfg.anubisReady && !cfg.paused) {
      var dispAmt = Number(amtStr) > 0 ? (amtStr + " " + activeAsset) : activeAsset;
      var dispRmb = q.cnhNet > 0 ? (" → 约 ¥" + num(q.cnhNet, 2)) : "";
      goBtn.textContent = "⚡ 一键转入 " + dispAmt + dispRmb;
    }
  }

  function localValidateRecipient() {
    var name = (g("cnh-name") ? g("cnh-name").value : draft.name).trim();
    var mobile = (g("cnh-mob") ? g("cnh-mob").value : draft.mobile).replace(/[\s-]/g, "");
    var idCard = (g("cnh-idcard") ? g("cnh-idcard").value : draft.idCard).replace(/\s+/g, "").toUpperCase();
    var bankName = (g("cnh-bank") ? g("cnh-bank").value : draft.bankName).trim();
    var cardNo = (g("cnh-card") ? g("cnh-card").value : draft.cardNo).replace(/[\s-]/g, "");
    var remarks = (g("cnh-rem") ? g("cnh-rem").value : draft.remarks).trim();
    if (!/^[\u4e00-\u9fa5·]{2,20}$/.test(name)) return { ok: false, error: "请先填写真实中文收款人姓名（需与银行卡开户名一致）" };
    if (!/^1[3-9]\d{9}$/.test(mobile)) return { ok: false, error: "请先填写有效的 11 位中国大陆手机号" };
    if (!/^\d{17}[\dX]$/.test(idCard)) return { ok: false, error: "请先填写有效的 18 位中国大陆身份证号" };
    if (bankName.length < 2) return { ok: false, error: "请先填写或点选收款银行名称" };
    if (!/^\d{12,22}$/.test(cardNo)) return { ok: false, error: "请先填写有效的收款银行卡号（12–22 位纯数字）" };
    return { ok: true, recipient: { name: name, mobile: mobile, idCard: idCard, bankName: bankName, cardNo: cardNo, remarks: remarks } };
  }

  function say(txt) { var el = g("cnh-say"); if (el) el.textContent = txt || ""; }

  function verifyAnubisTxApi(orderId, txHash) {
    busy = true;
    say("⏳ 正在直连 Anubis 链核验转账回执并锁单…");
    return fetch("/api/cnh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "verify_anubis", orderId: orderId, txHash: txHash })
    }).then(function (r) { return r.json(); }).then(function (j) {
      busy = false;
      if (!j || !j.ok) {
        say("⚠️ " + ((j && j.error) || "链上核验暂未完成，可稍后点「立即补验到账」重试"));
        return false;
      }
      savePendAnubis(null);
      saveOrderId(orderId);
      activeId = orderId;
      say("✅ Anubis 链上已自动核验到账！BAXS 将尽快完成换汇并汇入你的银行卡。");
      return fetchPublic(orderId).then(function () {
        if (!A.isCurrent(rid)) return true;
        renderPublic();
        refreshWalletBalances();
        var card = g("cnh-act-card");
        if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
        return true;
      });
    }, function () {
      busy = false;
      say("⚠️ 网络波动，你的链上转账已发出，请点上方「立即补验到账」重试。");
      return false;
    });
  }

  function sendAnubisTokenForOrder(order, tok) {
    var kit = K();
    if (!kit) return Promise.reject(new Error("钱包组件加载中，请稍候重试"));
    var rawAmt = toRawAmount(String(order.tokenAmt), tok.dec);
    if (rawAmt <= 0n) return Promise.reject(new Error("转出数量无效"));
    var ensure = kit.connect ? kit.connect() : Promise.reject(new Error("未检测到钱包"));
    return ensure.then(function () {
      account = kit.account();
      if (!account) throw new Error("请先连接钱包");
      if (kit.M && kit.M().chain !== "anubis" && kit.useMarket) kit.useMarket("ailgns");
      return Promise.all([
        kit.balance(tok.addr, account),
        tok.id === "DAI" ? Promise.resolve(null) : kit.balance(ANUBIS_DAI_ADDR, account)
      ]);
    }).then(function (bs) {
      var tokBal = bs[0];
      var gasDaiBal = tok.id === "DAI" ? bs[0] : bs[1];
      var gasBuf = 5n * (10n ** 16n); // 0.05 DAI Gas 预留
      if (tok.id === "DAI") {
        if (tokBal < rawAmt + gasBuf) throw new Error("Anubis DAI 余额不足（需 " + order.tokenAmt + " DAI，另留少量付 Gas）");
      } else {
        if (tokBal < rawAmt) throw new Error("钱包 " + tok.sym + " 余额不足：需要 " + order.tokenAmt + " " + tok.sym);
        if (gasDaiBal != null && gasDaiBal < gasBuf) throw new Error("Anubis 链 Gas（DAI）不足，请保留至少 0.05 DAI 付 Gas");
      }
      say("✍️ 请在钱包确认转入 " + order.tokenAmt + " " + tok.sym + " 至官方专户…");
      var callData = "0xa9059cbb" + pad(order.depositAddr) + rawAmt.toString(16).padStart(64, "0");
      return kit.send(tok.addr, callData, say, "直转人民币 · 转入 " + order.tokenAmt + " " + tok.sym);
    }).then(function (rc) {
      if (!rc || !rc.transactionHash) throw new Error("未拿到链上交易哈希，请检查钱包转账记录");
      savePendAnubis({ orderId: order.id, tx: rc.transactionHash, asset: tok.sym, amt: order.tokenAmt, t: Date.now() });
      return verifyAnubisTxApi(order.id, rc.transactionHash);
    });
  }

  function startAnubisConvert(manualOnly) {
    if (busy || !pubData || !pubData.cfg) return;
    syncDraftFromDom();
    var cfg = pubData.cfg;
    var tok = getCurAnubisTok();
    var q = calcQuoteLocal(tok.id, amtStr, pubData.prices, cfg);
    if (!(q.amount > 0)) { A.errTip("请输入大于 0 的 " + tok.sym + " 数量", g("cnh-go")); return; }
    if (q.equivUsdt < cfg.minUsdt) { A.errTip("当前折合 $" + num(q.equivUsdt, 2) + "，最低起兑为 $" + cfg.minUsdt, g("cnh-go")); return; }
    if (q.equivUsdt > cfg.maxUsdt) { A.errTip("当前折合 $" + num(q.equivUsdt, 2) + "，单笔上限为 $" + cfg.maxUsdt, g("cnh-go")); return; }
    var vr = localValidateRecipient();
    if (!vr.ok) { A.errTip(vr.error, g("cnh-go")); return; }

    var kit = K();
    if (!manualOnly && (!kit || !kit.connect)) {
      A.errTip("未检测到网页/App 钱包，请改用「手动创建单号转币」或用钱包浏览器打开", g("cnh-go"));
      return;
    }

    busy = true;
    var goBtn = g("cnh-go");
    if (goBtn) goBtn.disabled = true;

    var preConn = manualOnly
      ? Promise.resolve()
      : (say("🔗 正在连接钱包并切换到 Anubis 链…"), kit.connect().then(function () {
          account = kit.account() || account;
          if (!account) throw new Error("请先连接钱包");
          if (kit.M && kit.M().chain !== "anubis" && kit.useMarket) kit.useMarket("ailgns");
        }));

    preConn.then(function () {
      say("📝 正在锁定实时报价并生成直转人民币单号…");
      return fetch("/api/cnh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          net: "ANUBIS",
          asset: tok.id,
          tokenAmt: q.amount,
          wallet: account || (draft.wallet || "").trim(),
          manual: !!manualOnly,
          recipient: vr.recipient
        })
      }).then(function (r) { return r.json(); });
    }).then(function (j) {
      if (!j || !j.ok || !j.order) throw new Error((j && j.error) || "创建订单失败");
      saveOrderId(j.order.id);
      activeId = j.order.id;
      draft = { name: "", mobile: "", idCard: "", bankName: "", cardNo: "", remarks: "", wallet: account || "" };
      if (manualOnly) {
        busy = false;
        say("");
        return fetchPublic(j.order.id).then(function () {
          if (!A.isCurrent(rid)) return;
          renderPublic();
          var card = g("cnh-act-card");
          if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
      return sendAnubisTokenForOrder(j.order, tok);
    }).catch(function (e) {
      busy = false;
      say("");
      if (goBtn) goBtn.disabled = false;
      fetchPublic(activeId).then(function () { if (A.isCurrent(rid)) renderPublic(); }, function () {});
      A.errTip((kit && kit.niceError) ? kit.niceError(e) : String((e && e.message) || e), g("cnh-go") || A.app);
    });
  }

  function renderActiveOrderCard(o) {
    if (!o) return "";
    var meta = (pubData && pubData.statusMeta && pubData.statusMeta[o.status]) || { label: o.status, step: 1, tone: "wait" };
    var step = Number(meta.step || 0);
    var isAnubis = o.net === "ANUBIS";
    var assetSym = o.asset || "USDT";
    var tokAmt = o.tokenAmt || o.usdt || 0;
    var steps = isAnubis
      ? ["1. 转入 " + assetSym, "2. 链上自动核验", "3. BAXS 换汇", "4. 人民币到账"]
      : ["1. 转入 USDT", "2. 核验到账", "3. BAXS 换汇", "4. 人民币到账"];
    var canSubmitTx = (o.status === "pending_usdt" || o.status === "paid_usdt");
    var r = o.recipient || {};
    var showCnh = o.actualCnh > 0 ? o.actualCnh : (o.quote ? o.quote.cnhNet : 0);

    return '<section class="card cnh-act" id="cnh-act-card">' +
      '<div class="cnh-act-hd">' +
        '<div><small>当前直兑单号</small><b class="mono">' + esc(o.id) + '</b> <button type="button" class="cnh-mini" id="cnh-cp-oid">复制单号</button></div>' +
        statusBadge(o.status) +
      "</div>" +
      (step > 0
        ? ('<div class="cnh-steps">' + steps.map(function (lb, idx) {
            var cls = (idx + 1 < step) ? "done" : ((idx + 1 === step) ? "cur" : "");
            return '<div class="' + cls + '"><i>' + (idx + 1) + "</i><span>" + esc(lb) + "</span></div>";
          }).join("") + "</div>")
        : "") +
      (o.chainVerified
        ? ('<div class="cnh-verified-bar">✅ <b>Anubis 链上已自动核验到账</b>（区块 #' + esc(o.chainBlock) + ' · 实收 ' + fmtTok(tokAmt, assetSym) + ' ' + esc(assetSym) + '），BAXS 即将完成换汇并汇入你的银行卡！</div>')
        : "") +
      '<div class="cnh-act-sum">' +
        '<div><small>转出资产</small><b>' + fmtTok(tokAmt, assetSym) + " " + esc(assetSym) + " (" + esc(isAnubis ? "Anubis" : o.net) + ")</b></div>" +
        '<div><small>' + (o.status === "done" ? "实际到账人民币" : "预计实到银行卡") + '</small><b class="ok">¥' + num(showCnh, 2) + "</b></div>" +
        '<div><small>收款人 / 银行</small><b>' + esc(r.name || "—") + " · " + esc(r.bankName || "—") + "</b></div>" +
        '<div><small>收款卡号（已脱敏）</small><b class="mono">' + esc(r.cardNo || "—") + "</b></div>" +
      "</div>" +
      ((o.status === "pending_usdt" || o.status === "paid_usdt")
        ? ('<div class="cnh-dep">' +
            '<div class="cnh-dep-hd"><span>📥 请转入 <b>' + fmtTok(tokAmt, assetSym) + " " + esc(assetSym) + "</b> 至官方专户</span><em>" + (isAnubis ? "Anubis 链" : ("仅限 " + esc(o.net) + " 网络")) + "</em></div>" +
            '<div class="cnh-dep-addr"><code class="mono">' + esc(o.depositAddr) + '</code><button type="button" class="cnh-cp-big" id="cnh-cp-dep">📋 复制地址</button></div>' +
            (isAnubis && o.status === "pending_usdt"
              ? '<button type="button" class="btn cnh-pay-now" id="cnh-pay-now">⚡ 直接拉起钱包一键转入 ' + fmtTok(tokAmt, assetSym) + " " + esc(assetSym) + "</button>"
              : "") +
            '<p class="cnh-dep-warn">⚠️ ' + (isAnubis
              ? ('请确保在 <b>Anubis 公链</b> 转入正确的 <b>' + esc(assetSym) + '</b>，到账后系统直连链上 2 秒自动核验！')
              : ('仅转入 <b>' + esc(o.net) + '</b> 链上的 USDT（最小 > 1 USDT，预计 0–3 分钟到账）；请勿转错公链。')) + "</p>" +
          "</div>")
        : "") +
      (canSubmitTx
        ? ('<div class="cnh-txbox">' +
            '<label><span>' + (isAnubis ? "已从其他钱包转出？粘贴 Anubis 交易哈希（0x...）立即自动核验" : ("转出后请粘贴 " + esc(o.net) + " 交易哈希（TxHash）提交核验")) + '</span>' +
              '<input id="cnh-tx-in" type="text" value="' + esc(o.txHash || "") + '" placeholder="' + (isAnubis ? "0x 开头的 66 位交易哈希" : "粘贴钱包转账详情里的交易哈希") + '">' +
            "</label>" +
            '<button type="button" class="btn cnh-tx-go" id="cnh-tx-go">' + (isAnubis ? "🔍 立即链上自动核验到账" : (o.txHash ? "🔄 更新转账哈希" : "✅ 我已转出 USDT，提交核验")) + "</button>" +
          "</div>")
        : "") +
      '<div class="cnh-act-meta">' +
        '<div><span>下单时间</span><b>' + bjTime(o.createdAt) + "</b></div>" +
        '<div><span>链上转账哈希</span><b>' + txLinkHtml(o.net, o.txHash) + "</b></div>" +
        (o.baxsRef ? ('<div><span>BAXS 打款参考号</span><b class="mono">' + esc(o.baxsRef) + "</b></div>") : "") +
        (o.adminNote ? ('<div><span>处理说明</span><b>' + esc(o.adminNote) + "</b></div>") : "") +
      "</div>" +
    "</section>";
  }

  function renderPublic() {
    if (!pubData || !pubData.cfg) {
      A.app.innerHTML = '<section class="card"><p class="muted">⏳ 正在读取币种直转人民币实时汇率…</p></section>';
      return;
    }
    var cfg = pubData.cfg;
    var fx = pubData.fxWindow || { open: true, hktTime: "--:--", windowText: "09:00–次日 07:59 HKT" };
    var anubisToks = cfg.anubisTokens || [];
    var curTok = getCurAnubisTok();
    var nets = cfg.nets || [];
    var curNetObj = nets.filter(function (x) { return x.id === selNet; })[0] || nets[0] || { id: "TRC20", short: "TRC20", ready: false };
    var orders = pubData.orders || [];
    var activeOrd = orders.filter(function (x) { return x.id === activeId; })[0] || null;
    var q100 = calcQuoteLocal("DAI", 100, pubData.prices, cfg);
    var cFeePct = (Number(cfg.cryptoFeeBps || 0) / 100).toFixed(2).replace(/\.00$/, "");
    var pendAnubis = loadPendAnubis();
    var quickList = payMode === "anubis" ? (curTok.quick || [10, 50, 100, 500, 1000]) : [10, 20, 50, 100, 500];
    var activeSym = payMode === "anubis" ? curTok.sym : "USDT";
    var canSubmit = !cfg.paused && !busy && (payMode === "anubis" ? curTok.ready : curNetObj.ready);

    A.app.innerHTML =
      '<div class="cnh">' +
        '<section class="card cnh-hero">' +
          '<div class="cnh-htop">' +
            '<div class="cnh-brand">' +
              '<span class="cnh-emblem" aria-hidden="true">💴</span>' +
              '<div>' +
                '<h2>Anubis 币种直转人民币 <em class="cnh-tag">BAXS 通道内测</em></h2>' +
                '<p class="muted">支持 Anubis 链 DAI / AiLGNS / LGNS 钱包一键直兑，或外部 USDT 直充大陆个人银行卡</p>' +
              "</div>" +
            "</div>" +
            '<div class="cnh-hbadges">' +
              '<span class="cnh-chain"><img src="icons/tokens/chain-anubis.png?v=4" width="16" height="16" alt="Anubis"> Anubis 链直连</span>' +
              '<span class="cnh-win ' + (fx.open ? "open" : "closed") + '">' +
                (fx.open ? ("🟢 换汇开放 · HKT " + esc(fx.hktTime)) : ("🟡 休市(08-09 HKT) · " + esc(fx.hktTime))) +
              "</span>" +
            "</div>" +
          "</div>" +
          (cfg.notice ? ('<div class="cnh-notice">📣 ' + esc(cfg.notice) + "</div>") : "") +
          (!fx.open ? ('<div class="cnh-warn-bar">⏰ ' + esc(fx.closedText) + "</div>") : "") +
          (pendAnubis && pendAnubis.orderId && pendAnubis.tx
            ? ('<div class="cnh-pend"><span>⚡ 检测到一笔 Anubis 转账待补验（单号 <b class="mono">' + esc(pendAnubis.orderId) + "</b> · " + esc(pendAnubis.amt) + " " + esc(pendAnubis.asset) + '）</span><button type="button" class="cnh-rec" id="cnh-rec-go">立即补验到账</button></div>')
            : "") +
          '<div class="cnh-ribbon">' +
            '<div><small>① 支持资产</small><b>DAI · AiLGNS · LGNS · USDT</b></div>' +
            '<div><small>② 综合费率封顶</small><b>DAI 2% 封顶 · 币种多 1% OTC</b></div>' +
            '<div><small>③ 大陆银行卡费</small><b class="ok">' + (cfg.rmbTransferFee > 0 ? ("¥" + num(cfg.rmbTransferFee, 2)) : "0 CNH 免手续费") + "</b></div>" +
            '<div><small>④ 稳定币实到手价</small><b class="pri">1 DAI ≈ ¥' + num(q100.effRate, 4) + "</b></div>" +
          "</div>" +
        "</section>" +

        (activeOrd ? renderActiveOrderCard(activeOrd) : "") +

        '<section class="card cnh-form-card">' +
          '<div class="cnh-mode-tabs">' +
            '<button type="button" class="' + (payMode === "anubis" ? "on" : "") + '" data-cnh-mode="anubis">' +
              '<img src="icons/tokens/chain-anubis.png?v=4" width="18" height="18" alt="">' +
              '<span><b>Anubis 链一键直兑</b><small>DAI · AiLGNS · LGNS · 免贴哈希</small></span>' +
            "</button>" +
            '<button type="button" class="' + (payMode === "usdt" ? "on" : "") + '" data-cnh-mode="usdt">' +
              '<img src="icons/tokens/usdt.png?v=1" width="18" height="18" alt="">' +
              '<span><b>外部 USDT 充币</b><small>TRC20 · ERC20 · Solana</small></span>' +
            "</button>" +
          "</div>" +

          (payMode === "anubis"
            ? ('<div class="cnh-walbar">' +
                '<div class="cnh-wal-l">' +
                  '<span class="cnh-dot ' + (account ? "on" : "") + '"></span>' +
                  '<span id="cnh-wal-who">' + (account ? (accDomain ? esc(accDomain + " (" + shortAddr(account) + ")") : esc(shortAddr(account))) : "未连接钱包（连接后自动显示余额并一键直转）") + "</span>" +
                "</div>" +
                '<button type="button" class="cnh-mini ' + (account ? "" : "pri") + '" id="cnh-conn">' + (account ? "🔄 刷新余额" : "🔗 连接钱包") + "</button>" +
              "</div>" +
              '<div class="cnh-toks">' +
                anubisToks.map(function (t) {
                  var on = t.id === selAsset;
                  var pxStr = t.id === "DAI" ? "$1.00" : (t.priceUsd > 0 ? ("$" + num(t.priceUsd, t.id === "LGNS" ? 4 : 2)) : "读价中");
                  var bTxt = bals[t.id] != null ? ("余额 " + fmtTok(bals[t.id], t.id)) : (account ? "读取中…" : "连接查看余额");
                  return '<button type="button" class="cnh-tok' + (on ? " on" : "") + '" data-cnh-asset="' + esc(t.id) + '">' +
                    '<div class="cnh-tok-ic"><img class="timg" src="' + esc(t.ico) + '" alt="' + esc(t.sym) + '"><img class="cimg" src="icons/tokens/chain-anubis.png?v=4" alt="Anubis"></div>' +
                    '<div class="cnh-tok-b">' +
                      '<div class="cnh-tok-t"><b>' + esc(t.sym) + '</b><em>' + esc(pxStr) + "</em></div>" +
                      '<small class="cnh-tok-tag">' + esc(t.tag) + "</small>" +
                      '<small class="cnh-tok-bal" id="cnh-bal-' + esc(t.id) + '">' + esc(bTxt) + "</small>" +
                    "</div>" +
                  "</button>";
                }).join("") +
              "</div>")
            : ('<div class="cnh-nets">' +
                nets.map(function (n) {
                  var on = n.id === selNet;
                  return '<button type="button" class="cnh-net' + (on ? " on" : "") + (n.ready ? "" : " off") + '" data-cnh-net="' + esc(n.id) + '">' +
                    '<div class="cnh-net-t"><b>' + esc(n.short) + '</b><em>' + esc(n.badge) + "</em></div>" +
                    '<small>' + (n.ready ? ("✅ 已就绪 · " + esc(n.eta)) : "未配置充币地址") + "</small>" +
                  "</button>";
                }).join("") +
              "</div>")) +

          '<div class="cnh-shd"><h3>① 输入转出 ' + esc(activeSym) + ' 数量</h3><span class="cnh-lim" id="cnh-cur-bal">' + (payMode === "anubis" && bals[selAsset] != null ? ("可用 " + fmtTok(bals[selAsset], selAsset) + " " + esc(selAsset)) : ("$" + num(cfg.minUsdt, 0) + " – $" + num(cfg.maxUsdt, 0))) + "</span></div>" +
          '<div class="cnh-amt-wrap">' +
            '<div class="cnh-amt-in">' +
              '<span class="cnh-coin">' + esc(activeSym) + "</span>" +
              '<input id="cnh-amt" type="number" inputmode="decimal" step="any" value="' + esc(amtStr) + '" placeholder="输入 ' + esc(activeSym) + ' 数量">' +
              '<span class="cnh-amt-eq" id="cnh-amt-eq"></span>' +
            "</div>" +
            '<div class="cnh-qchips">' +
              quickList.map(function (v) {
                return '<button type="button" class="' + (Number(amtStr) === v ? "on" : "") + '" data-cnh-amt="' + v + '">' + v + "</button>";
              }).join("") +
              (payMode === "anubis" && bals[selAsset] > 0
                ? '<button type="button" class="max" id="cnh-max">全部</button>'
                : "") +
            "</div>" +
          "</div>" +

          '<div class="cnh-qbox">' +
            '<div class="cnh-qtop"><span>预计实到银行卡（人民币）</span><b id="cnh-q-cnh">—</b></div>' +
            '<div class="cnh-qsub"><span id="cnh-q-rate">—</span><span>换汇时段：' + esc(fx.windowText) + "</span></div>" +
            '<div class="cnh-qbd" id="cnh-q-bd"></div>' +
          "</div>" +

          '<div class="cnh-shd cnh-shd2"><h3>② 填写中国大陆收款银行卡（BAXS 官方必填 5 项）</h3><span class="muted">仅个人借记卡 · 前台自动脱敏</span></div>' +
          '<div class="cnh-fields">' +
            '<div class="cnh-f2">' +
              '<label><span>收款人中文姓名 <i>*</i></span><input id="cnh-name" type="text" autocomplete="name" value="' + esc(draft.name) + '" placeholder="需与银行卡开户名完全一致"></label>' +
              '<label><span>中国大陆手机号 <i>*</i></span><input id="cnh-mob" type="tel" inputmode="tel" autocomplete="tel" value="' + esc(draft.mobile) + '" placeholder="11 位大陆手机号"></label>' +
            "</div>" +
            '<label><span>中国大陆身份证号 <i>*</i></span><input id="cnh-idcard" type="text" value="' + esc(draft.idCard) + '" placeholder="18 位身份证号（末位 X 自动大写）"></label>' +
            '<label><span>收款银行名称 <i>*</i></span><input id="cnh-bank" type="text" value="' + esc(draft.bankName) + '" placeholder="例如：中国工商银行 / 招商银行"></label>' +
            '<div class="cnh-banks">' +
              (pubData.banks || []).slice(0, 8).map(function (b) {
                var shortB = b === "中国银行" ? "中行" : b.replace(/^中国/, "").replace(/银行$/, "");
                return '<button type="button" class="cnh-bk" data-cnh-bk="' + esc(b) + '">' + esc(shortB) + "</button>";
              }).join("") +
            "</div>" +
            '<label><span>银行卡号（借记卡）<i>*</i></span><input id="cnh-card" type="text" inputmode="numeric" value="' + esc(draft.cardNo) + '" placeholder="12–22 位纯数字卡号"></label>' +
            '<div class="cnh-f2">' +
              '<label><span>备注（选填）</span><input id="cnh-rem" type="text" value="' + esc(draft.remarks) + '" placeholder="如：首笔内测验证"></label>' +
              '<label><span>站内信通知钱包（选填）</span><input id="cnh-wal" type="text" value="' + esc(draft.wallet || account || "") + '" placeholder="连接钱包自动填入，到账收小铃铛通知"></label>' +
            "</div>" +
          "</div>" +

          '<button type="button" class="btn cnh-submit" id="cnh-go"' + (!canSubmit ? " disabled" : "") + '>' +
            (cfg.paused ? "通道暂时维护中" : (payMode === "anubis"
              ? (curTok.ready ? ("⚡ 一键转入 " + esc(amtStr || "0") + " " + esc(curTok.sym) + " 并直转人民币") : ("请先在后台开启 Anubis 链收款钱包"))
              : (curNetObj.ready ? ("🚀 生成测试单并获取 " + esc(curNetObj.short) + " 充币地址") : ("请先在后台配置 " + esc(curNetObj.short) + " 充币地址")))) +
          "</button>" +
          (payMode === "anubis" && curTok.ready && !cfg.paused
            ? '<button type="button" class="cnh-manual-btn" id="cnh-go-manual">📱 币在另一台手机或交易所？点此先建单再手动转账</button>'
            : "") +
          '<p class="cnh-say muted" id="cnh-say"></p>' +
        "</section>" +

        '<section class="card cnh-my">' +
          '<div class="cnh-shd"><h3>📋 我的直兑订单记录</h3><div class="cnh-lk"><input id="cnh-find-in" type="text" placeholder="输入 CNH-... 单号查询"><button type="button" class="cnh-mini" id="cnh-find-go">查询</button></div></div>' +
          (orders.length
            ? ('<div class="cnh-olist">' + orders.map(function (o) {
                var on = o.id === activeId;
                var cnhVal = o.actualCnh > 0 ? o.actualCnh : (o.quote ? o.quote.cnhNet : 0);
                var sym = o.asset || "USDT";
                var amtV = o.tokenAmt || o.usdt || 0;
                return '<button type="button" class="cnh-orow' + (on ? " on" : "") + '" data-cnh-oid="' + esc(o.id) + '">' +
                  '<div class="cnh-ol"><b class="mono">' + esc(o.id) + "</b><small>" + bjTime(o.createdAt) + " · " + esc(o.net === "ANUBIS" ? "Anubis" : o.net) + " · " + esc((o.recipient && o.recipient.bankName) || "") + "</small></div>" +
                  '<div class="cnh-or"><b>' + fmtTok(amtV, sym) + " " + esc(sym) + " → ¥" + num(cnhVal, 2) + "</b>" + statusBadge(o.status) + "</div>" +
                "</button>";
              }).join("") + "</div>")
            : '<p class="cnh-empty">暂无本机记录；完成一键直兑或下单后可随时在此查看链上核验状态和人民币打款进度。</p>') +
        "</section>" +

        '<section class="card cnh-rules">' +
          '<h3>📖 丝滑直转人民币说明（Anubis × BAXS）</h3>' +
          '<ol>' +
            '<li><b>Anubis 链 1 步直转（最丝滑）：</b>直接用钱包里的 <b>DAI / AiLGNS / LGNS</b> 一键签名转入官方专户，后端直连 Anubis 链 2 秒自动核验到账并锁定实时人民币金额，<b>无需手动跨链、无需去 DEX 交 LGNS 高卖税、无需手动粘贴哈希</b>。</li>' +
            '<li><b>外部 USDT 直充：</b>若资金在交易所或其他公链，可切换「外部 USDT 充币」支持 BAXS 实测激活的 <b>TRC20 / ERC20 / Solana</b> 三条链。</li>' +
            '<li><b>透明费率与 2% 封顶承诺：</b>DAI / USDT 综合损耗严格 <b>≤ 2.0% 封顶</b>（含 BAXS 0.30% 换汇费 + 1.70% 平台服务费）；AiLGNS / LGNS 含 <b>1.0% 平台 OTC 卖币手续费</b>，平台总收费同样严格 <b>≤ 2.0% 封顶</b>（外加 BAXS 0.30%）。USD→CNH 0 费（<b>09:00–次日 07:59 HKT</b> 开放），大陆个人卡 <code>RMB Settlement</code> <b>0 CNH</b> 手续费。</li>' +
            '<li><b>隐私与防盗保护：</b>收款人 5 项信息前台严格脱敏；全站已核实被盗/黑客黑名单钱包自动拦截，保障资金安全。</li>' +
          "</ol>" +
        "</section>" +
      "</div>";

    updateQuoteDom();

    // 模式切换
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-mode]"), function (b) {
      b.onclick = function () {
        syncDraftFromDom();
        payMode = b.getAttribute("data-cnh-mode");
        amtStr = payMode === "anubis" ? defaultAmtForAsset(selAsset) : "20";
        renderPublic();
      };
    });

    // Anubis 币种切换
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-asset]"), function (b) {
      b.onclick = function () {
        syncDraftFromDom();
        selAsset = b.getAttribute("data-cnh-asset");
        amtStr = defaultAmtForAsset(selAsset);
        renderPublic();
      };
    });

    // 连接钱包 / 刷新余额
    var connBtn = g("cnh-conn");
    if (connBtn) {
      connBtn.onclick = function () {
        var kit = K();
        if (!kit || !kit.connect) { A.errTip("未检测到钱包，请在钱包内置浏览器打开", connBtn); return; }
        connBtn.disabled = true;
        kit.connect().then(function () {
          account = kit.account() || "";
          if (kit.M && kit.M().chain !== "anubis" && kit.useMarket) kit.useMarket("ailgns");
          if (account && !draft.wallet) draft.wallet = account;
          return fetchPublic("").then(refreshWalletBalances);
        }).then(function () {
          connBtn.disabled = false;
          if (A.isCurrent(rid)) renderPublic();
        }, function (e) {
          connBtn.disabled = false;
          A.errTip((kit.niceError ? kit.niceError(e) : String((e && e.message) || e)), connBtn);
        });
      };
    }

    // 金额输入 & 快捷按钮 & 全部按钮
    var amtIn = g("cnh-amt");
    if (amtIn) {
      amtIn.oninput = function () {
        amtStr = amtIn.value;
        Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (b) {
          b.classList.toggle("on", Number(b.getAttribute("data-cnh-amt")) === Number(amtStr));
        });
        updateQuoteDom();
      };
    }
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (b) {
      b.onclick = function () {
        amtStr = b.getAttribute("data-cnh-amt");
        if (amtIn) amtIn.value = amtStr;
        Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (x) { x.classList.toggle("on", x === b); });
        updateQuoteDom();
      };
    });
    var maxBtn = g("cnh-max");
    if (maxBtn && payMode === "anubis" && bals[selAsset] > 0) {
      maxBtn.onclick = function () {
        var avail = selAsset === "DAI" ? Math.max(0, bals.DAI - 0.1) : bals[selAsset];
        var d = selAsset === "AiLGNS" ? 4 : 2;
        amtStr = String(Math.floor(avail * Math.pow(10, d)) / Math.pow(10, d));
        if (amtIn) amtIn.value = amtStr;
        updateQuoteDom();
      };
    }

    // 外部 USDT 网络切换
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-net]"), function (b) {
      b.onclick = function () {
        syncDraftFromDom();
        selNet = b.getAttribute("data-cnh-net");
        renderPublic();
      };
    });

    // 银行快捷点选 & 草稿同步
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-bk]"), function (b) {
      b.onclick = function () {
        var inp = g("cnh-bank");
        if (inp) { inp.value = b.getAttribute("data-cnh-bk"); draft.bankName = inp.value; }
      };
    });
    ["cnh-name", "cnh-mob", "cnh-idcard", "cnh-bank", "cnh-card", "cnh-rem", "cnh-wal"].forEach(function (eid) {
      if (g(eid)) g(eid).oninput = syncDraftFromDom;
    });

    // 补验按钮
    var recGo = g("cnh-rec-go");
    if (recGo && pendAnubis && pendAnubis.orderId && pendAnubis.tx) {
      recGo.onclick = function () { verifyAnubisTxApi(pendAnubis.orderId, pendAnubis.tx); };
    }

    // 切换订单
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-oid]"), function (b) {
      b.onclick = function () {
        syncDraftFromDom();
        activeId = b.getAttribute("data-cnh-oid");
        renderPublic();
        var card = g("cnh-act-card");
        if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    });

    // 活跃订单按钮
    if (activeOrd) {
      var cpOid = g("cnh-cp-oid");
      if (cpOid) cpOid.onclick = function () { copyText(activeOrd.id, cpOid, "复制单号"); };
      var cpDep = g("cnh-cp-dep");
      if (cpDep) cpDep.onclick = function () { copyText(activeOrd.depositAddr, cpDep, "📋 复制地址"); };
      var payNow = g("cnh-pay-now");
      if (payNow && activeOrd.net === "ANUBIS") {
        payNow.onclick = function () {
          var tokObj = anubisToks.filter(function (x) { return x.id === (activeOrd.asset || "DAI"); })[0];
          if (!tokObj) return;
          busy = true;
          payNow.disabled = true;
          sendAnubisTokenForOrder(activeOrd, tokObj).catch(function (e) {
            busy = false;
            payNow.disabled = false;
            var kit = K();
            A.errTip((kit && kit.niceError) ? kit.niceError(e) : String((e && e.message) || e), payNow);
          });
        };
      }
      var txGo = g("cnh-tx-go");
      if (txGo) {
        txGo.onclick = function () {
          var txVal = g("cnh-tx-in") ? g("cnh-tx-in").value.trim() : "";
          if (!txVal) { A.errTip("请先粘贴交易哈希", txGo); return; }
          if (activeOrd.net === "ANUBIS") {
            verifyAnubisTxApi(activeOrd.id, txVal);
            return;
          }
          txGo.disabled = true;
          fetch("/api/cnh", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "submit_tx", orderId: activeOrd.id, txHash: txVal })
          }).then(function (r) { return r.json(); }).then(function (j) {
            txGo.disabled = false;
            if (!j || !j.ok) { A.errTip((j && j.error) || "提交失败", txGo); return; }
            fetchPublic(activeOrd.id).then(function () { if (A.isCurrent(rid)) renderPublic(); });
          }, function () {
            txGo.disabled = false;
            A.errTip("网络波动，请重试", txGo);
          });
        };
      }
    }

    // 单号查询
    var findGo = g("cnh-find-go");
    if (findGo) {
      var doFind = function () {
        var v = g("cnh-find-in") ? g("cnh-find-in").value.trim().toUpperCase() : "";
        if (!/^CNH-\d{8}-[A-Z0-9]{4,8}$/.test(v)) { A.errTip("请输入正确的单号（格式 CNH-YYYYMMDD-XXXX）", findGo); return; }
        saveOrderId(v);
        activeId = v;
        fetchPublic(v).then(function () { if (A.isCurrent(rid)) renderPublic(); });
      };
      findGo.onclick = doFind;
      if (g("cnh-find-in")) g("cnh-find-in").onkeydown = function (e) { if (e.key === "Enter") doFind(); };
    }

    // 主按钮：Anubis 一键直转 vs 外部 USDT 下单
    var goBtn = g("cnh-go");
    if (goBtn) {
      goBtn.onclick = function () {
        if (payMode === "anubis") {
          startAnubisConvert(false);
          return;
        }
        if (busy) return;
        syncDraftFromDom();
        var vr = localValidateRecipient();
        if (!vr.ok) { A.errTip(vr.error, goBtn); return; }
        busy = true;
        goBtn.disabled = true;
        say("⏳ 正在生成测试单并校验收款信息…");
        fetch("/api/cnh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create",
            net: selNet,
            usdt: Number(g("cnh-amt") ? g("cnh-amt").value : amtStr),
            wallet: g("cnh-wal") ? g("cnh-wal").value.trim() : "",
            recipient: vr.recipient
          })
        }).then(function (r) { return r.json(); }).then(function (j) {
          busy = false;
          goBtn.disabled = false;
          if (!j || !j.ok) {
            say("");
            A.errTip((j && j.error) || "下单失败", goBtn);
            return;
          }
          saveOrderId(j.order.id);
          activeId = j.order.id;
          draft = { name: "", mobile: "", idCard: "", bankName: "", cardNo: "", remarks: "", wallet: account || "" };
          fetchPublic(j.order.id).then(function () {
            if (!A.isCurrent(rid)) return;
            renderPublic();
            var card = g("cnh-act-card");
            if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
          });
        }, function () {
          busy = false;
          goBtn.disabled = false;
          say("");
          A.errTip("网络异常，请重试", goBtn);
        });
      };
    }

    var manBtn = g("cnh-go-manual");
    if (manBtn) {
      manBtn.onclick = function () { startAnubisConvert(true); };
    }
  }

  // ═══════════════════ 后台配置与 BAXS 履约台 (#/cnh/admin) ═══════════════════
  function renderAdminLogin(id, errMsg) {
    A.app.innerHTML =
      '<section class="card ops">' +
        '<h2>💴 币种直转人民币（Anubis × BAXS）· 后台履约台</h2>' +
        (errMsg ? ('<p class="nm-bad">' + esc(errMsg) + "</p>") : "") +
        '<p class="muted">请输入站长管理口令（与工单 / 开发中后台相同）。</p>' +
        '<div class="cnh-alog"><input id="cnh-ak" type="password" placeholder="输入管理口令"><button type="button" class="btn" id="cnh-ago">进入后台</button></div>' +
      "</section>";
    var go = function () {
      var v = g("cnh-ak") ? g("cnh-ak").value.trim() : "";
      if (!v) return;
      try { localStorage.setItem("fbKey", v); } catch (e) {}
      pageAdmin(id);
    };
    if (g("cnh-ago")) g("cnh-ago").onclick = go;
    if (g("cnh-ak")) g("cnh-ak").onkeydown = function (e) { if (e.key === "Enter") go(); };
  }

  function adminPost(payload, btn, id) {
    var k = adminKey();
    if (!k) { renderAdminLogin(id); return Promise.resolve(); }
    if (btn) btn.disabled = true;
    payload.key = k;
    return fetch("/api/cnh", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-key": k },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (btn) btn.disabled = false;
      if (!j || !j.ok) {
        if (j && /口令/.test(j.error || "")) { clearBadKey(); renderAdminLogin(id, j.error); return; }
        A.errTip((j && j.error) || "操作失败", btn || A.app);
        return;
      }
      pageAdmin(id);
    }, function (e) {
      if (btn) btn.disabled = false;
      A.errTip(String((e && e.message) || "网络错误"), btn || A.app);
    });
  }

  function exportBaxsCsv(orders) {
    var rows = orders.filter(function (o) {
      return o.status === "paid_usdt" || o.status === "usdt_received" || o.status === "baxs_processing";
    });
    if (!rows.length) rows = orders.filter(function (o) { return o.status !== "cancelled" && o.status !== "refunded"; });
    if (!rows.length) { A.errTip("当前没有可导出的测试单", A.app); return; }
    var csvEsc = function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; };
    var head = ["OrderID", "RecipientName", "Mobile", "IDCard", "BankName", "BankCardNo", "Asset", "TokenAmt", "EquivUSD", "Network", "EstCNH", "Remarks"];
    var lines = [head.map(csvEsc).join(",")];
    rows.forEach(function (o) {
      var r = o.recipient || {};
      var cnh = o.actualCnh > 0 ? o.actualCnh : (o.quote ? o.quote.cnhNet : 0);
      lines.push([o.id, r.name, r.mobile, "'" + r.idCard, r.bankName, "'" + r.cardNo, o.asset || "USDT", o.tokenAmt || o.usdt, o.usdt, o.net, cnh, r.remarks || o.id].map(csvEsc).join(","));
    });
    var blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "baxs-cnh-batch-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function pageAdmin(id) {
    rid = id;
    var k = adminKey();
    if (!k) return renderAdminLogin(id);
    A.app.innerHTML = '<section class="card ops"><h2>💴 币种直转人民币（Anubis × BAXS）· 后台履约台</h2>' + (A.adNav ? A.adNav("labs") : "") + '<p class="muted">⏳ 正在读取后台订单…</p></section>';
    fetch("/api/cnh?admin=1", { headers: { "x-key": k } }).then(function (r) { return r.json(); }).then(function (d) {
      if (!A.isCurrent(id)) return;
      if (!d || !d.ok) {
        if (d && /口令/.test(d.error || "")) { clearBadKey(); renderAdminLogin(id, d.error); return; }
        A.app.innerHTML = '<section class="card ops"><p class="nm-bad">' + esc((d && d.error) || "读取失败") + "</p></section>";
        return;
      }
      admData = d;
      var cfg = d.cfg || {}, addrs = cfg.addrs || {}, fx = d.fxWindow || {}, st = d.stats || {}, px = d.prices || {}, bot = d.botState || {};
      var botAgeSec = bot.updatedAt ? Math.max(0, Math.round((Number(d.now || Date.now()) - Number(bot.updatedAt)) / 1000)) : -1;
      var botOnline = botAgeSec >= 0 && botAgeSec <= 300;
      var botBal = bot.baxsBal || {};
      var botBadge = bot.circuitOpen
        ? '<span class="cnh-st warn">🛑 已安全熔断</span>'
        : bot.pausedByAdmin
          ? '<span class="cnh-st wait">⏸ 已远程暂停</span>'
          : botOnline
            ? ('<span class="cnh-st ok">🟢 7×24 在线 · ' + (bot.mode === "live" ? "实盘全自动" : "模拟演练") + "</span>")
            : '<span class="cnh-st muted">⚪ 未连接 / 离线</span>';
      var botCard =
        '<div class="cnh-bot-card' + (bot.circuitOpen ? " danger" : (bot.pausedByAdmin ? " paused" : (botOnline ? " online" : ""))) + '">' +
          '<div class="cnh-bot-hd">' +
            '<div><b>🤖 Mac mini 7×24 全自动打款引擎</b> ' + botBadge + '</div>' +
            '<div class="cnh-bot-acts">' +
              (bot.pausedByAdmin || bot.circuitOpen
                ? '<button type="button" class="cnh-mini pri" id="ca-bot-resume">▶ 恢复自动打款' + (bot.circuitOpen ? "并解除熔断" : "") + "</button>"
                : '<button type="button" class="cnh-mini warn" id="ca-bot-pause">⏸ 远程一键急停</button>') +
            "</div>" +
          "</div>" +
          '<div class="cnh-bot-grid">' +
            '<div><small>窗口状态</small><b>A出款 ' + (bot.workerAOk ? "🟢" : "⚪") + " · B审计 " + (bot.workerBOk ? "🟢" : "⚪") + "</b></div>" +
            '<div><small>BAXS 可用 CNH 池</small><b class="ok">¥' + num(botBal.cnh, 2) + (botBal.cnhFrozen > 0 ? (" <small>冻 ¥" + num(botBal.cnhFrozen, 0) + "</small>") : "") + "</b></div>" +
            '<div><small>BAXS USD / USDT</small><b>$' + num(botBal.usd, 2) + " / " + num(botBal.usdt, 2) + " U</b></div>" +
            '<div><small>今日自动已付 / 心跳</small><b>¥' + num(bot.dailyAutoCnh, 2) + " · " + (botAgeSec >= 0 ? (botAgeSec < 60 ? (botAgeSec + "秒前") : (Math.round(botAgeSec / 60) + "分钟前")) : "未上报") + "</b></div>" +
          "</div>" +
          (bot.circuitOpen ? ('<p class="cnh-bot-err">🛑 熔断原因：' + esc(bot.circuitReason || "未知异常") + "</p>") : "") +
          (bot.pausedByAdmin && bot.pauseReason ? ('<p class="cnh-bot-note">⏸ 暂停备注：' + esc(bot.pauseReason) + "</p>") : "") +
          (bot.note ? ('<p class="cnh-bot-note">📝 ' + esc(bot.note) + "</p>") : "") +
        "</div>";
      var allOrds = d.orders || [];
      var shown = allOrds.filter(function (o) {
        if (admFilter === "pending") return o.status === "pending_usdt" || o.status === "paid_usdt" || o.status === "usdt_received" || o.status === "baxs_processing";
        if (admFilter === "done") return o.status === "done";
        return true;
      });
      var q100 = calcQuoteLocal("DAI", 100, px, cfg);

      A.app.innerHTML =
        '<section class="card ops cnh-adm">' +
          '<div class="card-head">' +
            '<h2>💴 币种直转人民币（Anubis × BAXS）· 后台履约台</h2>' +
            '<div class="cnh-ahd-btns">' +
              '<a href="#/cnh" class="lab-btn pri">👀 打开内测下单页</a>' +
              '<a href="https://biz.baxs.ca/" target="_blank" rel="noopener" class="lab-btn">🏦 打开 BAXS 商户后台 ↗</a>' +
            "</div>" +
          "</div>" +
          (A.adNav ? A.adNav("labs") : "") +

          '<div class="cnh-baxs-note">' +
            '<b>📌 实时链路与 BAXS 备忘（LIQI TRADING CO., LTD.）：</b>' +
            '<span>Anubis 链上实时价：<b>AiLGNS $' + num(px.AiLGNS, 2) + '</b> · <b>LGNS $' + num(px.LGNS, 4) + '</b> · BAXS 换汇窗口 <b>' + esc(fx.windowText || "09:00–07:59 HKT") + '</b>（当前 ' + (fx.open ? "🟢 开放中" : "🟡 休市") + '）· 大陆个人卡 <b>0 CNH</b>。</span>' +
            '<span class="warn">⚠️ BAXS 提醒：商业注册证书将于 2026-12-31 到期，请及时在 BAXS 后台更新。</span>' +
          "</div>" +
          botCard +

          '<div class="cnh-akpis">' +
            '<div><small>总测试单</small><b>' + (st.total || 0) + " 笔</b></div>" +
            '<div><small>待核验 / 待打款</small><b>' + (st.pending || 0) + " 笔</b></div>" +
            '<div><small>已到账人民币</small><b class="ok">¥' + num(st.doneCnh, 2) + "</b></div>" +
            '<div><small>当前稳定币折算</small><b class="pri">1 U ≈ ¥' + num(q100.effRate, 4) + "</b></div>" +
          "</div>" +

          '<div class="cnh-asec">' +
            '<h3>1️⃣ Anubis 链直收（DAI / AiLGNS / LGNS）+ BAXS 充币地址与汇率</h3>' +
            '<div class="cnh-af">' +
              '<div class="cnh-anubis-box">' +
                '<div class="cnh-ab-hd"><b><img src="icons/tokens/chain-anubis.png?v=4" width="16" height="16" alt=""> Anubis 链一键直兑收款设置</b><label class="cnh-chk"><input id="ca-an-en" type="checkbox"' + (cfg.anubisEnabled ? " checked" : "") + '> 开启 Anubis 直兑</label></div>' +
                '<label><span>Anubis 直收钱包（收 DAI / AiLGNS / LGNS，默认站长主收款钱包）</span>' +
                  '<div class="cnh-in-btn"><input id="ca-an-addr" type="text" value="' + esc(cfg.anubisAddr || "") + '" placeholder="0x 开头的 42 位 Anubis 钱包地址"><button type="button" class="cnh-mini" id="ca-an-def">填入默认 0xEdb9…</button></div>' +
                "</label>" +
                '<div class="cnh-a2">' +
                  '<label><span>DAI 额外折算加点 (bps, 默认 0)</span><input id="ca-dsp" type="number" min="0" max="200" step="1" value="' + esc(cfg.daiSpreadBps) + '"></label>' +
                  '<label><span>AiLGNS / LGNS 平台 OTC 费 (bps, 默认 100=1%)</span><input id="ca-tsp" type="number" min="0" max="200" step="1" value="' + esc(cfg.tokenSpreadBps) + '"></label>' +
                "</div>" +
              "</div>" +
              '<label><span>BAXS · Tron (TRC20) USDT 充币地址（可选 · 外部 U 推荐）</span><input id="ca-trc" type="text" value="' + esc(addrs.TRC20 || "") + '" placeholder="T 开头的 34 位波场充币地址"></label>' +
              '<div class="cnh-a2">' +
                '<label><span>BAXS · Ethereum (ERC20) USDT 地址（可选）</span><input id="ca-erc" type="text" value="' + esc(addrs.ERC20 || "") + '" placeholder="0x 开头的 42 位以太坊充币地址"></label>' +
                '<label><span>BAXS · Solana (SOL) USDT 地址（可选）</span><input id="ca-sol" type="text" value="' + esc(addrs.SOL || "") + '" placeholder="Solana Base58 充币地址"></label>' +
              "</div>" +
              '<div class="cnh-a3">' +
                '<label><span>USDT → USD 参考价</span><input id="ca-u2u" type="number" step="0.00001" value="' + esc(cfg.usdtToUsd) + '"></label>' +
                '<label><span>BAXS 换汇费 (bps, 30=0.3%)</span><input id="ca-cfee" type="number" step="1" value="' + esc(cfg.cryptoFeeBps) + '"></label>' +
                '<label><span>USD → CNH 参考汇率</span><input id="ca-u2c" type="number" step="0.0001" value="' + esc(cfg.usdToCnh) + '"></label>' +
              "</div>" +
              '<div class="cnh-a3">' +
                '<label><span>大陆打款费 (CNH, 默认 0)</span><input id="ca-rfee" type="number" step="0.01" value="' + esc(cfg.rmbTransferFee) + '"></label>' +
                '<label><span>平台服务费 (bps, 默认 170=1.7%, 最高 200)</span><input id="ca-pfee" type="number" min="0" max="200" step="1" value="' + esc(cfg.platformFeeBps) + '"></label>' +
                '<label><span>最低 / 最高折合美元 ($USD)</span><div class="cnh-mm"><input id="ca-min" type="number" step="1" value="' + esc(cfg.minUsdt) + '"><span>–</span><input id="ca-max" type="number" step="1" value="' + esc(cfg.maxUsdt) + '"></div></label>' +
              "</div>" +
              '<label><span>顶部公告条（可选）</span><input id="ca-not" type="text" value="' + esc(cfg.notice || "") + '" placeholder="例如：Anubis 链 DAI / AiLGNS / LGNS 一键直转人民币内测开放中"></label>' +
              '<div class="cnh-achk-row">' +
                '<label class="cnh-chk"><input id="ca-pause" type="checkbox"' + (cfg.paused ? " checked" : "") + "> 暂停全通道新单</label>" +
                '<span class="cnh-live-est" id="ca-est">当前折算：1 U ≈ ¥' + num(q100.effRate, 4) + "</span>" +
              "</div>" +
              '<button type="button" class="btn" id="ca-save">💾 保存全部地址与汇率配置</button>' +
            "</div>" +
          "</div>" +

          '<div class="cnh-asec">' +
            '<div class="cnh-atbar">' +
              '<h3>2️⃣ 测试订单履约台（完整未脱敏收款信息）</h3>' +
              '<div class="cnh-atacts">' +
                '<div class="cnh-ftabs">' +
                  '<button type="button" class="' + (admFilter === "all" ? "on" : "") + '" data-ca-flt="all">全部 (' + allOrds.length + ")</button>" +
                  '<button type="button" class="' + (admFilter === "pending" ? "on" : "") + '" data-ca-flt="pending">待处理 (' + (st.pending || 0) + ")</button>" +
                  '<button type="button" class="' + (admFilter === "done" ? "on" : "") + '" data-ca-flt="done">已完成 (' + (st.done || 0) + ")</button>" +
                "</div>" +
                '<button type="button" class="cnh-mini pri" id="ca-csv">📥 导出 BAXS 批量 CSV</button>' +
              "</div>" +
            "</div>" +
            (shown.length
              ? ('<div class="cnh-aords">' + shown.map(function (o, idx) {
                  var r = o.recipient || {};
                  var q = o.quote || {};
                  var sym = o.asset || "USDT";
                  var tokAmt = o.tokenAmt || o.usdt || 0;
                  var estCnh = o.actualCnh > 0 ? o.actualCnh : (q.cnhNet || 0);
                  return '<div class="cnh-aord">' +
                    '<div class="cnh-aord-hd">' +
                      '<div><b class="mono">' + esc(o.id) + "</b> <span class=\"muted\">" + bjTime(o.createdAt) + "</span>" + (o.chainVerified ? (' <span class="cnh-vtag">✅ 链上已核验 #' + esc(o.chainBlock) + "</span>") : "") + "</div>" +
                      statusBadge(o.status) +
                    "</div>" +
                    '<div class="cnh-aord-amt">' +
                      '<span>实收 <b>' + fmtTok(tokAmt, sym) + " " + esc(sym) + "</b>（" + esc(o.net === "ANUBIS" ? "Anubis" : o.net) + " · 折合 $" + num(o.usdt, 2) + "）</span>" +
                      '<span>→ 预计打款 <b class="ok">¥' + num(estCnh, 2) + " CNH</b></span>" +
                      '<span>哈希：' + txLinkHtml(o.net, o.txHash) + "</span>" +
                      (o.baxsRef || o.baxsStatus ? ('<span>BAXS：<b>' + esc(o.baxsRef || "待生成") + "</b>" + (o.baxsStatus ? (" · " + esc(o.baxsStatus)) : "") + "</span>") : "") +
                      (o.visionCheck && o.visionCheck.model ? ('<span>👁 本地视觉双审：' + esc(o.visionCheck.model) + "</span>") : "") +
                    "</div>" +
                    '<div class="cnh-rec-grid">' +
                      '<div><small>收款人姓名</small><b>' + esc(r.name) + '</b><button type="button" class="cnh-cp1" data-cp-i="' + idx + '" data-cp-f="name">复制</button></div>' +
                      '<div><small>手机号</small><b class="mono">' + esc(r.mobile) + '</b><button type="button" class="cnh-cp1" data-cp-i="' + idx + '" data-cp-f="mobile">复制</button></div>' +
                      '<div><small>身份证号</small><b class="mono">' + esc(r.idCard) + '</b><button type="button" class="cnh-cp1" data-cp-i="' + idx + '" data-cp-f="idCard">复制</button></div>' +
                      '<div><small>收款银行</small><b>' + esc(r.bankName) + '</b><button type="button" class="cnh-cp1" data-cp-i="' + idx + '" data-cp-f="bankName">复制</button></div>' +
                      '<div class="wide"><small>银行卡号</small><b class="mono">' + esc(r.cardNo) + '</b><button type="button" class="cnh-cp1" data-cp-i="' + idx + '" data-cp-f="cardNo">复制</button></div>' +
                      (r.remarks ? ('<div class="wide"><small>客户备注</small><b>' + esc(r.remarks) + "</b></div>") : "") +
                    "</div>" +
                    '<div class="cnh-aord-ops">' +
                      '<button type="button" class="cnh-mini" data-cp-all="' + idx + '">📋 复制整单 5 项</button>' +
                      '<button type="button" class="cnh-mini" data-st-id="' + esc(o.id) + '" data-st-to="usdt_received">1. 确认资产已到账</button>' +
                      '<button type="button" class="cnh-mini" data-st-id="' + esc(o.id) + '" data-st-to="baxs_processing">2. BAXS 换汇打款中</button>' +
                    "</div>" +
                    '<div class="cnh-aord-done">' +
                      '<input type="number" step="0.01" placeholder="实到人民币 CNH" value="' + esc(estCnh || "") + '" data-dn-cnh="' + esc(o.id) + '">' +
                      '<input type="text" placeholder="BAXS 打款参考号（选填）" value="' + esc(o.baxsRef || "") + '" data-dn-ref="' + esc(o.id) + '">' +
                      '<input type="text" placeholder="备注（选填）" value="' + esc(o.adminNote || "") + '" data-dn-note="' + esc(o.id) + '">' +
                      '<button type="button" class="btn cnh-dn-go" data-dn-go="' + esc(o.id) + '">✅ 标记人民币已到账</button>' +
                      '<button type="button" class="cnh-mini warn" data-st-id="' + esc(o.id) + '" data-st-to="refunded">↩️ 已退回</button>' +
                      '<button type="button" class="cnh-mini muted" data-st-id="' + esc(o.id) + '" data-st-to="cancelled">取消</button>' +
                    "</div>" +
                  "</div>";
                }).join("") + "</div>")
              : '<p class="cnh-empty">当前筛选下暂无测试订单；点右上角「👀 打开内测下单页」即可用 Anubis 链 DAI / AiLGNS / LGNS 一键测试！</p>') +
          "</div>" +
        "</section>";

      if (g("ca-an-def")) {
        g("ca-an-def").onclick = function () { if (g("ca-an-addr")) g("ca-an-addr").value = DEFAULT_ANUBIS_WAL; };
      }
      if (g("ca-bot-pause")) {
        g("ca-bot-pause").onclick = function () {
          adminPost({ action: "admin_bot_pause", paused: true, reason: "站长在 #/cnh/admin 手动急停" }, g("ca-bot-pause"), id);
        };
      }
      if (g("ca-bot-resume")) {
        g("ca-bot-resume").onclick = function () {
          var payload = { action: "admin_bot_pause", paused: false, clearCircuit: !!bot.circuitOpen };
          if (bot.circuitOpen && bot.ctrlUpdatedAt !== undefined) payload.expectedCtrlUpdatedAt = Number(bot.ctrlUpdatedAt || 0);
          adminPost(payload, g("ca-bot-resume"), id);
        };
      }

      var updateAdmEst = function () {
        var tmp = {
          daiSpreadBps: Number(g("ca-dsp").value),
          tokenSpreadBps: Number(g("ca-tsp").value),
          usdtToUsd: Number(g("ca-u2u").value),
          cryptoFeeBps: Number(g("ca-cfee").value),
          usdToCnh: Number(g("ca-u2c").value),
          rmbTransferFee: Number(g("ca-rfee").value),
          platformFeeBps: Number(g("ca-pfee").value),
          daiCapBps: 200,
          platformCapBps: 200
        };
        var qd = calcQuoteLocal("DAI", 100, px, tmp);
        var qa = calcQuoteLocal("AiLGNS", 1, px, tmp);
        if (g("ca-est")) g("ca-est").textContent = "DAI 总扣 " + (qd.totalFeeBps / 100).toFixed(2) + "%（1 DAI ≈ ¥" + num(qd.effRate, 4) + "）· 币种平台 " + (qa.platformTotalBps / 100).toFixed(2) + "% 封顶 + BAXS " + (qa.baxsFeeBps / 100).toFixed(2) + "%";
      };
      ["ca-dsp", "ca-tsp", "ca-u2u", "ca-cfee", "ca-u2c", "ca-rfee", "ca-pfee"].forEach(function (eid) {
        if (g(eid)) g(eid).oninput = updateAdmEst;
      });

      g("ca-save").onclick = function () {
        adminPost({
          action: "admin_cfg",
          anubisEnabled: g("ca-an-en").checked,
          anubisAddr: g("ca-an-addr").value.trim(),
          daiSpreadBps: Number(g("ca-dsp").value),
          tokenSpreadBps: Number(g("ca-tsp").value),
          addrs: {
            TRC20: g("ca-trc").value.trim(),
            ERC20: g("ca-erc").value.trim(),
            SOL: g("ca-sol").value.trim()
          },
          usdtToUsd: Number(g("ca-u2u").value),
          cryptoFeeBps: Number(g("ca-cfee").value),
          usdToCnh: Number(g("ca-u2c").value),
          rmbTransferFee: Number(g("ca-rfee").value),
          platformFeeBps: Number(g("ca-pfee").value),
          minUsdt: Number(g("ca-min").value),
          maxUsdt: Number(g("ca-max").value),
          notice: g("ca-not").value.trim(),
          paused: g("ca-pause").checked
        }, g("ca-save"), id);
      };

      Array.prototype.forEach.call(document.querySelectorAll("[data-ca-flt]"), function (b) {
        b.onclick = function () { admFilter = b.getAttribute("data-ca-flt"); pageAdmin(id); };
      });
      if (g("ca-csv")) g("ca-csv").onclick = function () { exportBaxsCsv(allOrds); };

      Array.prototype.forEach.call(document.querySelectorAll("[data-cp-i]"), function (b) {
        b.onclick = function () {
          var o = shown[Number(b.getAttribute("data-cp-i"))];
          var f = b.getAttribute("data-cp-f");
          if (o && o.recipient && o.recipient[f]) copyText(String(o.recipient[f]), b, "复制");
        };
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-cp-all]"), function (b) {
        b.onclick = function () {
          var o = shown[Number(b.getAttribute("data-cp-all"))];
          if (!o || !o.recipient) return;
          var r = o.recipient;
          var txt = "单号：" + o.id + "\n姓名：" + r.name + "\n手机：" + r.mobile + "\n身份证：" + r.idCard + "\n银行：" + r.bankName + "\n卡号：" + r.cardNo + (r.remarks ? ("\n备注：" + r.remarks) : "");
          copyText(txt, b, "📋 复制整单 5 项");
        };
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-st-id]"), function (b) {
        b.onclick = function () {
          var oid = b.getAttribute("data-st-id");
          var stTo = b.getAttribute("data-st-to");
          var noteEl = document.querySelector('[data-dn-note="' + oid + '"]');
          adminPost({ action: "admin_status", orderId: oid, status: stTo, adminNote: noteEl ? noteEl.value.trim() : "" }, b, id);
        };
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-dn-go]"), function (b) {
        b.onclick = function () {
          var oid = b.getAttribute("data-dn-go");
          var cnhEl = document.querySelector('[data-dn-cnh="' + oid + '"]');
          var refEl = document.querySelector('[data-dn-ref="' + oid + '"]');
          var noteEl = document.querySelector('[data-dn-note="' + oid + '"]');
          adminPost({
            action: "admin_status",
            orderId: oid,
            status: "done",
            actualCnh: cnhEl ? Number(cnhEl.value) : 0,
            baxsRef: refEl ? refEl.value.trim() : "",
            adminNote: noteEl ? noteEl.value.trim() : ""
          }, b, id);
        };
      });
    }, function () {
      if (A.isCurrent(id)) A.app.innerHTML = '<section class="card ops"><p class="nm-bad">读取后台数据失败，请刷新重试。</p></section>';
    });
  }

  function cleanup() {
    clearInterval(pollTimer);
    pollTimer = 0;
  }

  A.pages.cnh = function (id) {
    cleanup();
    rid = id;
    if (/^#\/cnh\/admin\b/.test(location.hash)) return pageAdmin(id);
    A.app.innerHTML = '<section class="card"><p class="muted">⏳ 正在打开 Anubis 币种直转人民币内测页…</p></section>';
    var sa = K() && K().silentAccount ? K().silentAccount() : Promise.resolve();
    sa.then(function () { account = K() ? (K().account() || "") : ""; }, function () {})
      .then(function () { return fetchPublic(""); })
      .then(function () {
        if (!A.isCurrent(id)) return;
        renderPublic();
        refreshWalletBalances();
        pollTimer = setInterval(function () {
          if (!A.isCurrent(id)) { cleanup(); return; }
          if (document.hidden || busy) return;
          var el = document.activeElement;
          if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
          if (!activeId) return;
          syncDraftFromDom();
          fetchPublic(activeId).then(function () { if (A.isCurrent(id)) renderPublic(); }, function () {});
        }, 15000);
      }, function () {
        if (A.isCurrent(id)) A.app.innerHTML = '<section class="card"><p class="muted">通道数据加载失败，请刷新重试。</p></section>';
      });
  };
})();
