// 📦 域名一键批量转移工作台（2026-12-23）
// 支持 1 对 1 钱包搬家/小号归集（batchTransfer）与 1 对多团队分发（batchTransferMany）；
// 搭配零托管、无管理员、不可升级合约 AilgnsNameBatchTransfer（0x1352…59e5，单笔最多 50 枚）及免授权逐笔直转模式。
(function () {
  "use strict";

  var A = window.AIL;
  if (!A) return;

  var BATCH_TRANSFER = "0x1352fdb8b810fb6945da0cd1daddb1ebbab159e5"; // 2026-12-23 Anubis 主网部署（区块 22406993，L2 4/4 全票 + 23 项主网实链攻防通过）
  var BATCH_BURNER = "0x91221a0d32457e0e4b86966f9e35994b0a520a03";
  var ANUBIS_NFT = "0x34c0d64107c305944be39a980f954808793d357d";
  var ANUBIS_OTC = "0xc72b68704225a62e5349ed0a97cbc1289e33a191";
  var DEAD = "0x000000000000000000000000000000000000dead";
  var ZERO = "0x0000000000000000000000000000000000000000";
  var TOK_AILGNS = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
  var TOK_LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
  var T_XFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

  var SEL_BATCH_XFER = "0x255e7d36"; // batchTransfer(address,address,uint256[],uint256,bool)
  var SEL_BATCH_MANY = "0x76ae430c"; // batchTransferMany(address,address[],uint256[],uint256,bool)
  var SEL_SAFE_XFER = "0x42842e0e";  // safeTransferFrom(address,address,uint256)
  var SEL_SET_AP_ALL = "0xa22cb465"; // setApprovalForAll(address,bool)
  var SEL_IS_AP_ALL = "0xe985e9c5";  // isApprovedForAll(address,address)
  var BATCH_MAX = 50;
  var MANY_MAX_ROWS = 200;

  var mountSeq = 0;
  var activeReload = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function fmtN(v) {
    return (Number(v) || 0).toLocaleString("en-US");
  }
  function fmtDate(t) {
    if (!t) return "";
    var d = new Date(t * 1000);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function validAddr(a) {
    return typeof a === "string" && /^0x[0-9a-f]{40}$/i.test(a);
  }
  function validHexId(id) {
    return typeof id === "string" && /^[0-9a-f]{64}$/i.test(id) && !/^0+$/.test(id);
  }
  function normLabel(s) {
    return String(s || "").trim().toLowerCase().replace(/\.(ailgns|lgns)$/, "");
  }
  function itemKey(it) {
    return String(it.t || "ailgns") + ":" + String(it.id || "").toLowerCase();
  }
  function isHighShort(label) {
    var l = String(label || "");
    if (!l) return false;
    var len = Array.from(l).length;
    if (/[\u4e00-\u9fff]/.test(l)) return len <= 2;
    return len <= 3;
  }
  function shortAddr(a) {
    a = String(a || "");
    return a.length >= 12 ? a.slice(0, 6) + "…" + a.slice(-4) : a;
  }
  // 完整 42 位防投毒固定两行分组展示（首 6 位 + 尾 6 位连续高亮绝不断行拆散）
  function fullAddrHtml(a) {
    a = String(a || "").toLowerCase();
    if (!validAddr(a)) return esc(a);
    var line1 = '<span class="nmt-addr-ln"><b class="nmt-addr-hi">' + esc(a.slice(0, 6)) + '</b>' +
      '<span class="nmt-addr-mid">' + esc(a.slice(6, 10) + " " + a.slice(10, 14) + " " + a.slice(14, 18) + " " + a.slice(18, 22)) + '</span></span>';
    var line2 = '<span class="nmt-addr-ln"><span class="nmt-addr-mid">' + esc(a.slice(22, 26) + " " + a.slice(26, 30) + " " + a.slice(30, 34) + " " + a.slice(34, 36)) + '</span>' +
      '<b class="nmt-addr-hi">' + esc(a.slice(36)) + '</b></span>';
    return '<div class="nmt-addr-full mono" data-nolang>' + line1 + line2 + '</div>';
  }
  function checkForbiddenRecipient(to, acct) {
    var addr = String(to || "").toLowerCase();
    if (!validAddr(addr)) return { bad: true, reason: "地址格式不对：需要 0x 开头的 42 位钱包地址，或有效域名" };
    if (addr === ZERO) return { bad: true, reason: "禁止转入零地址（0x000…0000）" };
    try {
      if (BigInt(addr) <= 0xffn) return { bad: true, reason: "禁止转入链上预编译保留地址" };
    } catch (e) { /* 忽略 */ }
    if (addr === DEAD) return { bad: true, dead: true, reason: "这是永久销毁黑洞地址（0x000…dEaD）！如需销毁域名，请前往顶部「销毁」标签页" };
    if (acct && addr === String(acct).toLowerCase()) return { bad: true, reason: "不能转给自己当前连接的钱包" };
    var nm = A.nm || {};
    var C = nm.CONTRACTS || { ailgns: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", lgns: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3" };
    var O = nm.OTC || { ailgns: "0x1d33577bcb069682968b080b235841daf58d7556", lgns: "0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d" };
    var DAI = (nm.DAI || "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14").toLowerCase();
    var sysMap = {};
    sysMap[BATCH_TRANSFER] = "批量转移合约自身";
    sysMap[BATCH_BURNER] = "批量销毁合约";
    sysMap[String(C.ailgns || "").toLowerCase()] = ".ailgns 域名合约";
    sysMap[String(C.lgns || "").toLowerCase()] = ".lgns 域名合约";
    sysMap[ANUBIS_NFT] = ".anubis 域名合约";
    sysMap[String(O.ailgns || "").toLowerCase()] = ".ailgns 域名市场 V2 托管合约";
    sysMap["0x1d33577bcb069682968b080b235841daf58d7556"] = ".ailgns 域名市场 V2 托管合约";
    sysMap["0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e"] = ".ailgns 域名市场 V1 托管合约";
    sysMap[String(O.lgns || "").toLowerCase()] = ".lgns 域名市场托管合约";
    sysMap["0x3ec3bc5683e3a3092264f543c98184832e015501"] = "域名批量扫单路由 V2";
    sysMap["0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e"] = "域名批量扫单路由 V1";
    sysMap[ANUBIS_OTC] = ".anubis 域名市场托管合约";
    sysMap[DAI] = "DAI 代币合约";
    sysMap[TOK_AILGNS] = "AiLGNS 代币合约";
    sysMap[TOK_LGNS] = "LGNS 代币合约";
    if (sysMap[addr]) return { bad: true, reason: "禁止直接转入「" + sysMap[addr] + "」，避免资产异常或锁死" };
    return { bad: false, reason: "" };
  }
  function friendlyErr(raw) {
    var s = String((raw && raw.message) || raw || "");
    if (/reject|denied|cancel|取消|拒绝/i.test(s)) return "已取消";
    if (/PRIMARY_PROTECTED/i.test(s)) return "🛡️ 链上合约已拦截：清单包含你当前生效的主名字，请先取消勾选或开启「同时转出主名字」开关";
    if (/USE_BATCH_BURNER/i.test(s)) return "🚫 禁止在批量转移中转入黑洞地址，如需永久销毁请前往「销毁」标签页";
    if (/SELF_TRANSFER/i.test(s)) return "🚫 不能转给自己当前连接的钱包";
    if (/UNSAFE_RECEIVER/i.test(s)) return "🛡️ 目标合约不支持接收 ERC-721 域名 NFT，链上已安全拦截以防域名永久锁死";
    if (/DEADLINE_EXPIRED/i.test(s)) return "⏳ 交易已超时，请重新点击确认发起";
    if (/DUPLICATE_ID/i.test(s)) return "🚫 清单包含重复域名，请检查后重试";
    if (/NOT_ALLOWED/i.test(s)) return "🔒 批量转移合约授权未生效，请重新确认授权";
    if (/NOTHING_TRANSFERRED/i.test(s)) return "⚠️ 选中的域名已不在你当前钱包或已过期，请刷新域名列表";
    if (/ZERO_RECIPIENT|PRECOMPILE_RECIPIENT|SELF_CONTRACT|NFT_CONTRACT/i.test(s)) return "🚫 收款地址不合法，已安全拦截";
    return s || "转移失败，请稍后重试";
  }

  function encBatchTransfer(nft, to, ids, deadline, allowPrimary) {
    var u = A.nm && A.nm.u256;
    if (!u) throw new Error("域名编码器未就绪");
    return SEL_BATCH_XFER +
      A.pad(nft) +
      A.pad(to) +
      u(160) +
      u(deadline) +
      u(allowPrimary ? 1 : 0) +
      u(ids.length) +
      ids.map(function (id) { return String(id).toLowerCase().padStart(64, "0"); }).join("");
  }

  function encBatchTransferMany(nft, recipients, ids, deadline, allowPrimary) {
    var u = A.nm && A.nm.u256;
    if (!u) throw new Error("域名编码器未就绪");
    var offR = 160;
    var offIds = offR + (1 + recipients.length) * 32;
    return SEL_BATCH_MANY +
      A.pad(nft) +
      u(offR) +
      u(offIds) +
      u(deadline) +
      u(allowPrimary ? 1 : 0) +
      u(recipients.length) +
      recipients.map(function (r) { return A.pad(r); }).join("") +
      u(ids.length) +
      ids.map(function (id) { return String(id).toLowerCase().padStart(64, "0"); }).join("");
  }

  function encSafeTransfer(from, to, id) {
    return SEL_SAFE_XFER + A.pad(from) + A.pad(to) + String(id).toLowerCase().padStart(64, "0");
  }

  function isApprovedForTld(tld, acct) {
    var C = (A.nm && A.nm.CONTRACTS) || {};
    var nft = C[tld];
    if (!nft || !acct || !A.wallet || !A.wallet.rpcOn) return Promise.resolve(false);
    return A.wallet.rpcOn("anubis", "eth_call", [{ to: nft, data: SEL_IS_AP_ALL + A.pad(acct) + A.pad(BATCH_TRANSFER) }, "latest"])
      .then(function (r) { return /^0x0{63}1$/i.test(String(r || "").trim()); }, function () { return false; });
  }

  function resolveInputTarget(raw, acct) {
    var v = String(raw || "").trim().toLowerCase();
    if (!v) return Promise.resolve({ ok: false, empty: true, raw: "", addr: "", viaName: "", revName: "", isContract: false, codeChecked: false, reason: "" });
    var nm = A.nm || {}, W = A.wallet;
    var p;
    if (validAddr(v)) {
      p = Promise.resolve({ addr: v, viaName: "" });
    } else {
      if (/^0x/i.test(v)) {
        return Promise.resolve({ ok: false, empty: false, raw: v, addr: "", viaName: "", revName: "", isContract: false, codeChecked: false, reason: "地址不完整：0x 开头一共 42 位，或直接输入对方域名（如 发财.ailgns）" });
      }
      var m = v.match(/^(.+?)(?:\.(ailgns|lgns))?$/);
      var lb = m && m[1], tt = (m && m[2]) || "ailgns";
      if (!lb || /\s|\./.test(lb) || !nm.resolveName) {
        return Promise.resolve({ ok: false, empty: false, raw: v, addr: "", viaName: "", revName: "", isContract: false, codeChecked: false, reason: "收款格式不对：请填 0x 钱包地址，或域名（如 发财.ailgns）" });
      }
      p = nm.resolveName(tt, lb).then(function (ad) {
        if (!validAddr(ad) || ad === ZERO) throw new Error(lb + "." + tt + " 尚未注册或未设置指向地址");
        return { addr: ad.toLowerCase(), viaName: lb + "." + tt };
      });
    }
    return p.then(function (res) {
      var badChk = checkForbiddenRecipient(res.addr, acct);
      if (badChk.bad) {
        return { ok: false, empty: false, raw: v, addr: res.addr, viaName: res.viaName, revName: "", isContract: false, codeChecked: false, dead: !!badChk.dead, reason: badChk.reason };
      }
      var codeP = (W && W.rpcOn) ? W.rpcOn("anubis", "eth_getCode", [res.addr, "latest"]).then(function (c) {
        var s = String(c || "0x").toLowerCase();
        return { checked: true, isContract: s !== "0x" && s !== "0x0" && s.length > 2 };
      }, function () { return { checked: false, isContract: false }; }) : Promise.resolve({ checked: false, isContract: false });
      var revP = (!res.viaName && nm.primaryOf) ? nm.primaryOf(res.addr).then(function (pName) {
        var c = normLabel(pName);
        return c ? c + ".ailgns" : "";
      }, function () { return ""; }) : Promise.resolve("");
      return Promise.all([codeP, revP]).then(function (arr) {
        return {
          ok: true,
          empty: false,
          raw: v,
          addr: res.addr,
          viaName: res.viaName,
          revName: arr[1] || "",
          isContract: !!arr[0].isContract,
          codeChecked: !!arr[0].checked,
          reason: ""
        };
      });
    }, function (e) {
      return { ok: false, empty: false, raw: v, addr: "", viaName: "", revName: "", isContract: false, codeChecked: false, reason: (e && e.message) || "域名解析失败，请稍后重试" };
    });
  }

  function parseStatusOk(rc) {
    if (!rc) return false;
    if (rc.status === true || rc.status === 1) return true;
    if (typeof rc.status === "string") {
      try { return BigInt(rc.status.trim()) === 1n; } catch (e) { return false; }
    }
    return false;
  }

  // 严格链上回执核验（fail-closed）：仅将链上真实发出 Transfer(from=runAcct, to=expectedTo, id=expectedId) 的域名计为已转出
  function waitVerifiedTransfers(txHash, expectedPairs, fromAddr, nftAddr, say, alive) {
    if (!txHash || !A.wallet || !A.wallet.rpcOn) return Promise.resolve({ state: "unverified", matched: [], missed: expectedPairs.slice() });
    var acctTopic = "0x" + String(fromAddr).slice(2).toLowerCase().padStart(64, "0");
    var byId = {};
    expectedPairs.forEach(function (p) {
      byId[String(p.item.id).toLowerCase()] = p;
    });
    var tries = 0, MAX_TRIES = 12;
    function poll() {
      if (alive && !alive()) return Promise.resolve({ state: "unverified", matched: [], missed: expectedPairs.slice() });
      return A.wallet.rpcOn("anubis", "eth_getTransactionReceipt", [txHash]).then(function (rc) {
        if (!rc) {
          if (++tries >= MAX_TRIES) return { state: "unverified", matched: [], missed: expectedPairs.slice() };
          if (say) say("⏳ 等待链上回执核验中（" + tries + "/" + MAX_TRIES + "）…");
          return new Promise(function (r) { setTimeout(r, 1500); }).then(poll);
        }
        if (!parseStatusOk(rc)) return { state: "reverted", matched: [], missed: expectedPairs.slice() };
        var logs = Array.isArray(rc.logs) ? rc.logs : [];
        var seen = {}, matched = [];
        logs.forEach(function (lg) {
          if (!lg || String(lg.address || "").toLowerCase() !== String(nftAddr).toLowerCase()) return;
          var tp = lg.topics || [];
          if (tp.length >= 4 && String(tp[0]).toLowerCase() === T_XFER_TOPIC && String(tp[1]).toLowerCase() === acctTopic) {
            var tid = String(tp[3]).toLowerCase().replace(/^0x/, "");
            var pair = byId[tid];
            if (pair && !seen[tid]) {
              var toTopic = "0x" + String(pair.to).slice(2).toLowerCase().padStart(64, "0");
              if (String(tp[2]).toLowerCase() === toTopic) {
                seen[tid] = 1;
                matched.push(pair);
              }
            }
          }
        });
        var missed = expectedPairs.filter(function (p) { return !seen[String(p.item.id).toLowerCase()]; });
        return { state: "ok", matched: matched, missed: missed };
      }, function () {
        if (++tries >= MAX_TRIES) return { state: "unverified", matched: [], missed: expectedPairs.slice() };
        return new Promise(function (r) { setTimeout(r, 1500); }).then(poll);
      });
    }
    return poll();
  }

  function mount(root) {
    if (!root) return;
    var mySeq = ++mountSeq;
    var alive = function () { return mySeq === mountSeq && document.body.contains(root); };

    var acct = String((A.nm && A.nm.account && A.nm.account()) || "").toLowerCase();
    var mode = "one";         // "one" = 1对1搬家归集 | "many" = 1对多团队分发
    var execMode = "batch";   // "batch" = ⚡ 批量合约（1笔最多50枚） | "direct" = 🔁 逐笔直转（免授权）
    var allowPrimary = false; // 默认链上+前端双重锁定主名字
    var walletList = [];      // [{ t, id, label, exp, no, gk, isPrimary }]
    var primaryMap = { ailgns: "", lgns: "" };
    var primaryIdMap = { ailgns: "", lgns: "" };
    var primaryOkMap = { ailgns: false, lgns: false };
    var apMap = { ailgns: false, lgns: false };
    var loadingWallet = false;
    var walletErr = "";
    var walletReqSeq = 0;

    // 选域名筛选状态（1 对 1）
    var searchQ = "", qComp = false, filterKind = "all", filterTld = "all", sortBy = "no_asc", showLimit = 60;
    var selected = {}; // key (tld:id) => 1

    // 1 对 1 收款人解析状态
    var oneInput = "", oneRes = null, oneResolving = false, oneSeq = 0, oneTimer = null;

    // 1 对多解析状态
    var manyText = "", manyRows = [], manyParsing = false, manySeq = 0;

    // 确认与执行状态
    var confirmOpen = false, confirmSnap = null, transferring = false;

    root.innerHTML =
      '<div class="nmt-wrap" id="nmt-wrap">' +
        '<section class="card nmt-card nmt-hero" id="nmt-hero">' +
          '<div class="nmt-hero-top">' +
            '<div class="nmt-eyebrow"><img class="nmx-chain-ic" src="icons/tokens/chain-anubis.png" alt="Anubis Chain" width="18" height="18"><span>Anubis Chain · 零托管无管理员域名批量转移</span></div>' +
            '<div class="nmt-hero-acts">' +
              '<button type="button" class="nmx-walbtn nmt-hit" id="nmt-walbtn">👛 连接钱包</button>' +
              '<button type="button" class="nmt-ghost-sm nmt-hit" id="nmt-refresh" hidden>🔄 刷新域名</button>' +
            '</div>' +
          '</div>' +
          '<div class="nmt-hero-main">' +
            '<div class="nmt-stat">' +
              '<div class="nmt-stat-num"><span class="nmt-stat-label" id="nmt-hero-lbl">已选待转移</span><strong id="nmt-hero-cnt">0</strong><span class="nmt-stat-unit">枚</span></div>' +
              '<p class="nmt-stat-sub" id="nmt-hero-sub">支持 .ailgns / .lgns 域名一键打包转移，单笔最多 50 枚，链上防合约锁死且默认保护主名字。</p>' +
            '</div>' +
            '<div class="nmt-mode-seg" id="nmt-mode-seg" role="tablist" aria-label="批量转移模式">' +
              '<button type="button" role="tab" aria-selected="true" data-mode="one" class="on nmt-hit">🏠 转给同一个钱包<small>搬家 / 小号归集</small></button>' +
              '<button type="button" role="tab" aria-selected="false" data-mode="many" class="nmt-hit">👥 分给多个钱包<small>团队分发 1 对多</small></button>' +
            '</div>' +
          '</div>' +
          '<div id="nmt-apstrip" hidden></div>' +
        '</section>' +
        '<div id="nmt-body"></div>' +
        '<div class="nmt-sticky" id="nmt-sticky" hidden>' +
          '<div class="nmt-sticky-in">' +
            '<div class="nmt-st-info"><strong id="nmt-st-cnt">已选 0 枚</strong><span id="nmt-st-sub"></span></div>' +
            '<button type="button" class="nmt-go nmt-hit" id="nmt-prepare">📦 核对并准备转移</button>' +
          '</div>' +
        '</div>' +
        '<div id="nmt-confirm" hidden></div>' +
        '<div id="nmt-result" hidden></div>' +
      '</div>';

    function invalidateConfirm() {
      if (confirmOpen || confirmSnap) {
        confirmOpen = false;
        confirmSnap = null;
        paintConfirm();
      }
    }

    function hasAnyTld(tld) {
      return walletList.some(function (x) { return x.t === tld; });
    }

    function isItemLockedPrimary(it) {
      if (!it) return true;
      if (!primaryOkMap[it.t]) return true; // fail-closed：未成功读到该后缀主名字前禁止勾选
      return !!it.isPrimary && !allowPrimary;
    }

    function getSelectedItems() {
      return walletList.filter(function (x) {
        return !!selected[itemKey(x)] && !isItemLockedPrimary(x) && validHexId(x.id);
      });
    }

    function getValidManyRows() {
      return manyRows.filter(function (r) { return r && r.ok && r.item && validAddr(r.to) && !isItemLockedPrimary(r.item); });
    }

    function getBadManyRows() {
      return manyRows.filter(function (r) { return r && (!r.ok || (r.item && isItemLockedPrimary(r.item))); });
    }

    function updateHeroAndSticky() {
      var walBtn = root.querySelector("#nmt-walbtn");
      var refBtn = root.querySelector("#nmt-refresh");
      if (walBtn) {
        walBtn.disabled = transferring;
        walBtn.textContent = acct ? ("👛 " + shortAddr(acct)) : "👛 连接钱包";
      }
      if (refBtn) {
        refBtn.hidden = !acct;
        refBtn.disabled = transferring || loadingWallet;
      }

      var cntEl = root.querySelector("#nmt-hero-cnt");
      var lblEl = root.querySelector("#nmt-hero-lbl");
      var subEl = root.querySelector("#nmt-hero-sub");
      var sticky = root.querySelector("#nmt-sticky");
      var stCnt = root.querySelector("#nmt-st-cnt");
      var stSub = root.querySelector("#nmt-st-sub");
      var goBtn = root.querySelector("#nmt-prepare");

      var activeItems = mode === "one" ? getSelectedItems() : getValidManyRows().map(function (r) { return r.item; });
      var totalCnt = activeItems.length;
      var genCnt = activeItems.filter(function (x) { return x.no > 0; }).length;
      var plainCnt = totalCnt - genCnt;
      var hasPrim = activeItems.some(function (x) { return x.isPrimary; });

      if (cntEl) cntEl.textContent = fmtN(totalCnt);
      if (lblEl) lblEl.textContent = mode === "one" ? "已选待转移" : "有效待分发";
      if (subEl) {
        if (!acct) {
          subEl.textContent = "连接持有域名的钱包后即可勾选多个 .ailgns / .lgns 域名一键转移，单笔最多 50 枚。";
        } else if (loadingWallet) {
          subEl.textContent = "正在读取钱包里的链上域名与主名字保护状态…";
        } else {
          var ownedGen = walletList.filter(function (x) { return x.no > 0; }).length;
          var ownedPlain = walletList.length - ownedGen;
          var lockedPri = walletList.filter(function (x) { return isItemLockedPrimary(x); }).length;
          var segs = ['<span>当前钱包共持有 ' + fmtN(walletList.length) + ' 枚</span>'];
          if (ownedGen) segs.push('<span>创世 ' + fmtN(ownedGen) + ' / 普通 ' + fmtN(ownedPlain) + '</span>');
          if (lockedPri) segs.push('<span>受保护主名 ' + fmtN(lockedPri) + ' 枚</span>');
          if (hasPrim) segs.push('<span>本次含主名字</span>');
          subEl.innerHTML = segs.join('<span class="nmt-dot"> · </span>');
        }
      }

      if (!sticky) return;
      if (!acct || !walletList.length || confirmOpen) {
        sticky.hidden = true;
        return;
      }
      var showBar = totalCnt > 0 || (mode === "many" && manyRows.length > 0);
      sticky.hidden = !showBar;
      if (!showBar) return;

      var badMany = mode === "many" ? getBadManyRows().length : 0;
      if (stCnt) {
        stCnt.textContent = "已选 " + fmtN(totalCnt) + " 枚" + (genCnt ? " · 创世 " + fmtN(genCnt) + " / 普通 " + fmtN(plainCnt) : "");
      }
      if (stSub) {
        if (mode === "one") {
          if (oneResolving) stSub.textContent = "正在解析收款目标…";
          else if (oneRes && oneRes.ok) {
            var modeTag = execMode === "batch" ? "⚡ 一键打包模式" : "🔁 逐笔直转模式";
            stSub.innerHTML = '<span>收款方：</span><span class="mono" data-nolang>' + esc(oneRes.viaName ? oneRes.viaName + " (" + shortAddr(oneRes.addr) + ")" : shortAddr(oneRes.addr)) + '</span><span class="nmt-dot"> · </span><span>' + modeTag + '</span>';
          }
          else if (oneRes && oneRes.reason) stSub.textContent = "⚠️ " + oneRes.reason;
          else stSub.textContent = "请在右侧填写目标 0x 地址或域名";
        } else {
          if (badMany > 0) stSub.textContent = "⚠️ 名单中有 " + badMany + " 行异常或冲突，请先修正或一键移除";
          else stSub.innerHTML = '<span>共分发给 ' + countUniqueRecipients(getValidManyRows()) + ' 个收款钱包</span><span class="nmt-dot"> · </span><span>' + (execMode === "batch" ? "⚡ 一键打包模式" : "🔁 逐笔直转模式") + '</span>';
        }
      }
      if (goBtn) {
        var ready = false;
        if (mode === "one") {
          ready = totalCnt > 0 && !oneResolving && !!(oneRes && oneRes.ok);
        } else {
          ready = totalCnt > 0 && !manyParsing && badMany === 0;
        }
        goBtn.disabled = transferring || loadingWallet || !ready;
        goBtn.textContent = transferring ? "执行中…" : ("📦 核对并转移 " + fmtN(totalCnt) + " 枚");
      }
    }

    function countUniqueRecipients(rows) {
      var m = {};
      rows.forEach(function (r) { if (r && r.to) m[r.to] = 1; });
      return Object.keys(m).length;
    }

    function paintApprovalStrip() {
      var strip = root.querySelector("#nmt-apstrip");
      if (!strip) return;
      var approvedTlds = ["ailgns", "lgns"].filter(function (t) { return !!apMap[t]; });
      if (!acct || !approvedTlds.length) {
        strip.hidden = true;
        strip.innerHTML = "";
        return;
      }
      strip.hidden = false;
      strip.innerHTML =
        '<div class="nmt-apstrip">' +
          '<span>🔓 已授权零托管批量转移合约（仅本人调用有效，零托管 · ' + approvedTlds.map(function (t) { return "." + t; }).join(" / ") + '）</span>' +
          '<div class="nmt-ap-btns">' +
            approvedTlds.map(function (t) {
              return '<button type="button" class="nmt-rvk" data-rvk-tld="' + t + '"' + (transferring ? " disabled" : "") + '>收回 .' + t + ' 授权</button>';
            }).join("") +
          '</div>' +
        '</div>';
    }

    function revokeApproval(tld, btn) {
      if (transferring || !acct) return;
      var C = (A.nm && A.nm.CONTRACTS) || {};
      var nft = C[tld];
      if (!nft) return;
      invalidateConfirm();
      if (btn) { btn.disabled = true; btn.textContent = "钱包确认中…"; }
      A.nm.tx(nft, SEL_SET_AP_ALL + A.pad(BATCH_TRANSFER) + "0".repeat(64), function () {}, "收回 ." + tld + " 批量转移合约授权，请在钱包确认").then(function () {
        if (!alive()) return;
        apMap[tld] = false;
        invalidateConfirm();
        paintApprovalStrip();
        updateHeroAndSticky();
      }, function (e) {
        if (!alive()) return;
        if (btn) { btn.disabled = false; btn.textContent = "收回 ." + tld + " 授权"; }
        var msg = friendlyErr(e);
        if (msg !== "已取消") A.errTip(msg, btn || root);
      });
    }

    function getFilteredList() {
      var q = searchQ.trim().toLowerCase().replace(/\.(ailgns|lgns)$/, "");
      var out = walletList.filter(function (x) {
        if (filterTld !== "all" && x.t !== filterTld) return false;
        if (filterKind === "gen" && !(x.no > 0)) return false;
        if (filterKind === "plain" && x.no > 0) return false;
        if (filterKind === "nonpri" && x.isPrimary) return false;
        if (q) {
          var noStr = x.no ? "#" + x.no : "";
          if (x.label.toLowerCase().indexOf(q) < 0 && noStr.indexOf(q) < 0 && String(x.no || "").indexOf(q) < 0) return false;
        }
        return true;
      });
      out.sort(function (a, b) {
        if (sortBy === "name") return a.label.localeCompare(b.label) || a.t.localeCompare(b.t);
        if (sortBy === "exp") return (a.exp || 9e12) - (b.exp || 9e12) || (a.no || 1e9) - (b.no || 1e9);
        return (a.no || 1e9) - (b.no || 1e9) || a.label.localeCompare(b.label);
      });
      return out;
    }

    function paintBody() {
      var body = root.querySelector("#nmt-body");
      if (!body) return;

      if (!acct) {
        body.innerHTML =
          '<section class="card nmt-card nmt-empty">' +
            '<div class="nmt-empty-ico">📦</div>' +
            '<h3>连接钱包，开始批量转移域名</h3>' +
            '<p class="muted">支持一次性把多枚 .ailgns / .lgns 域名搬家到新钱包，或按名单批量发给团队成员。</p>' +
            '<div class="nmt-pillars">' +
              '<div><b>⚡ 1 笔转最多 50 枚</b><small>走官方零托管批量合约，告别逐个点确认</small></div>' +
              '<div><b>🛡️ 防合约陷阱锁死</b><small>链上安全校验，拒转黑洞、自身与不兼容合约</small></div>' +
              '<div><b>👑 默认保护主名字</b><small>防误转影响签到与预言家，需搬家可手动解锁</small></div>' +
            '</div>' +
            '<button type="button" class="nmt-go nmt-hit nmt-empty-btn" id="nmt-connect-cta">👛 连接钱包查看我的域名</button>' +
            '<p class="nmt-contract-foot">官方零托管批量合约：<a class="mono" href="#/scan/' + BATCH_TRANSFER + '">' + shortAddr(BATCH_TRANSFER) + ' ↗</a> · 开源无管理员 · 随时可撤授权</p>' +
          '</section>';
        updateHeroAndSticky();
        return;
      }

      if (loadingWallet) {
        body.innerHTML =
          '<section class="card nmt-card nmt-empty">' +
            '<p class="muted">⏳ 正在读取钱包里的 .ailgns / .lgns 域名与链上主名字状态…</p>' +
          '</section>';
        updateHeroAndSticky();
        return;
      }

      if (walletErr) {
        body.innerHTML =
          '<section class="card nmt-card nmt-empty">' +
            '<p class="nmt-err-txt">⚠️ ' + esc(walletErr) + '</p>' +
            '<button type="button" class="nmt-go nmt-hit" id="nmt-retry-load">🔄 重新读取</button>' +
          '</section>';
        updateHeroAndSticky();
        return;
      }

      if (!walletList.length) {
        body.innerHTML =
          '<section class="card nmt-card nmt-empty">' +
            '<div class="nmt-empty-ico">🌐</div>' +
            '<h3>当前钱包里还没有可转移的域名</h3>' +
            '<p class="muted">如果你在域名市场挂着单，挂单中的域名暂由市场合约托管，撤单后即可批量转移；若刚注册请等 10 秒点右上角「刷新域名」。</p>' +
            '<a class="nmt-go nmt-hit nmt-empty-link" href="#/names">去注册或查看域名市场 →</a>' +
          '</section>';
        updateHeroAndSticky();
        return;
      }

      var hasPri = walletList.some(function (x) { return x.isPrimary; });
      var priLabels = walletList.filter(function (x) { return x.isPrimary; }).map(function (x) { return x.label + "." + x.t; });
      var anyPriFail = ["ailgns", "lgns"].some(function (t) { return hasAnyTld(t) && !primaryOkMap[t]; });

      var priGateHtml = anyPriFail
        ? '<div class="nmt-pri-gate warn"><b>⚠️ 主名字链上校验失败，已暂时锁定选择以防误转</b><p>请点击右上角「🔄 刷新域名」重新读取链上主名字后再操作。</p></div>'
        : hasPri
          ? '<label class="nmt-pri-gate' + (allowPrimary ? " unlocked" : "") + '">' +
              '<input type="checkbox" id="nmt-allow-pri"' + (allowPrimary ? " checked" : "") + (transferring ? " disabled" : "") + '>' +
              '<span><b>🔓 本次同时转出主名字（全钱包搬家）</b><small>' +
                (allowPrimary
                  ? '已解锁主名字 <b data-nolang>' + esc(priLabels.join("、")) + '</b>：转出后原钱包将失去主名字，新钱包收到后可免费重新设为「我的主名字」。注意：每日签到/农场/预言家仅认自己注册的普通主名字，转赠后的普通域名不算（创世域名除外）。'
                  : '默认已锁定主名字 <b data-nolang>' + esc(priLabels.join("、")) + '</b> 防误转。如确需连同主名字一起搬家，勾选此开关即可解锁。') +
              '</small></span>' +
            '</label>'
          : "";

      var execModeHtml =
        '<div class="nmt-exec-box">' +
          '<div class="nmt-sec-hd"><b>执行方式</b><a class="nmt-scan-link" href="#/scan/' + BATCH_TRANSFER + '"><span>批量合约</span> <span class="mono" data-nolang>' + shortAddr(BATCH_TRANSFER) + ' ↗</span></a></div>' +
          '<div class="nmt-exec-seg" id="nmt-exec-seg">' +
            '<button type="button" data-exec="batch" class="nmt-hit' + (execMode === "batch" ? " on" : "") + '"' + (transferring ? " disabled" : "") + '>' +
              '<b>⚡ 一键打包模式</b><span>1 笔最多 50 枚 · 省去逐个确认</span>' +
            '</button>' +
            '<button type="button" data-exec="direct" class="nmt-hit' + (execMode === "direct" ? " on" : "") + '"' + (transferring ? " disabled" : "") + '>' +
              '<b>🔁 逐笔直转模式</b><span>免合约授权 · 适合 1–5 枚</span>' +
            '</button>' +
          '</div>' +
          '<p class="nmt-exec-tip">' +
            (execMode === "batch"
              ? '通过官方零托管无管理员合约一笔原子转出（首次使用需授权 1 次，不扣钱，仅本人调用有效，随时可收回授权）。'
              : '直接逐枚调用域名合约 safeTransferFrom，无需任何合约授权，每枚需在钱包确认 1 次。') +
          '</p>' +
        '</div>';

      if (mode === "one") {
        body.innerHTML =
          '<div class="nmt-grid">' +
            '<section class="card nmt-card nmt-left">' +
              '<div class="nmt-sec-hd"><h3>① 选择要转移的域名</h3><span class="muted" id="nmt-list-meta"></span></div>' +
              priGateHtml +
              '<div class="nmt-tools">' +
                '<input id="nmt-search" class="nmt-search" placeholder="搜索域名名称或创世编号…" value="' + esc(searchQ) + '" autocomplete="off" autocapitalize="none" spellcheck="false"' + (transferring ? " disabled" : "") + '>' +
                '<select id="nmt-sort" class="nmt-sort" aria-label="排序方式"' + (transferring ? " disabled" : "") + '>' +
                  '<option value="no_asc"' + (sortBy === "no_asc" ? " selected" : "") + '>按创世编号优先</option>' +
                  '<option value="name"' + (sortBy === "name" ? " selected" : "") + '>按名称 A-Z</option>' +
                  '<option value="exp"' + (sortBy === "exp" ? " selected" : "") + '>按到期最早</option>' +
                '</select>' +
              '</div>' +
              '<div class="nmt-chips" id="nmt-chips"></div>' +
              '<details class="nmt-qfold"' + (window.innerWidth > 560 ? " open" : "") + '>' +
                '<summary class="nmt-qfold-hd nmt-hit">⚡ 快捷批量勾选</summary>' +
                '<div class="nmt-qacts" id="nmt-qacts">' +
                  '<button type="button" data-qa="plain"' + (transferring ? " disabled" : "") + '>全选普通</button>' +
                  '<button type="button" data-qa="nonpri"' + (transferring ? " disabled" : "") + '>全选非主名</button>' +
                  '<button type="button" data-qa="invert"' + (transferring ? " disabled" : "") + '>反选当前</button>' +
                  '<button type="button" data-qa="clear"' + (transferring ? " disabled" : "") + '>清空已选</button>' +
                '</div>' +
              '</details>' +
              '<div class="nmt-cards" id="nmt-cards"></div>' +
              '<div class="nmt-morewrap" id="nmt-morewrap"></div>' +
            '</section>' +
            '<aside class="card nmt-card nmt-right">' +
              '<div class="nmt-sec-hd"><h3>② 填写并核对收款钱包</h3><span class="nmt-safe-tag">防地址投毒校验</span></div>' +
              '<label class="nmt-field-lbl" for="nmt-to">目标接收地址或域名</label>' +
              '<div class="nmt-rcpt-in">' +
                '<input id="nmt-to" placeholder="输入 0x… 地址，或对方 .ailgns 域名" value="' + esc(oneInput) + '" autocomplete="off" autocapitalize="none" spellcheck="false"' + (transferring ? " disabled" : "") + '>' +
                '<button type="button" id="nmt-to-check" class="nmt-hit"' + (transferring ? " disabled" : "") + '>解析核验</button>' +
              '</div>' +
              '<div id="nmt-rcpt-box" class="nmt-rcpt-box" data-addrguard-skip></div>' +
              execModeHtml +
              '<div class="nmt-safety-notes">' +
                '<b>🛡️ 转移前必读</b>' +
                '<ul>' +
                  '<li>域名转出后归对方钱包所有，链上交易确认后<b>不可撤回</b>，且域名指向地址会自动更新为对方钱包。</li>' +
                  '<li>安全转移会自动拦截黑洞地址、自身钱包及不支持 NFT 的合约地址，避免资产锁死。</li>' +
                '</ul>' +
              '</div>' +
            '</aside>' +
          '</div>';
        paintOneList();
        paintOneRecipient();
      } else {
        body.innerHTML =
          '<div class="nmt-grid">' +
            '<section class="card nmt-card nmt-left">' +
              '<div class="nmt-sec-hd"><h3>① 粘贴 1 对多分发名单</h3><span class="muted">每行 1 条：域名, 收款地址或域名</span></div>' +
              priGateHtml +
              '<textarea id="nmt-many-ta" class="nmt-many-ta" rows="7" placeholder="每行一条，支持逗号、空格或箭头分隔，例如：\n发财.ailgns, 0x1234…abcd\n好运.ailgns, 朋友.ailgns"' + (transferring ? " disabled" : "") + '>' + esc(manyText) + '</textarea>' +
              '<div class="nmt-many-acts">' +
                '<button type="button" class="nmt-go nmt-hit" id="nmt-many-parse"' + (transferring || manyParsing ? " disabled" : "") + '>' + (manyParsing ? "⏳ 解析核验中…" : "🔍 解析并核对名单") + '</button>' +
                '<button type="button" class="nmt-ghost-sm nmt-hit" id="nmt-many-fill"' + (transferring ? " disabled" : "") + '>📋 填入我的域名模板</button>' +
                '<button type="button" class="nmt-ghost-sm nmt-hit" id="nmt-many-clear"' + (transferring ? " disabled" : "") + '>清空</button>' +
              '</div>' +
              '<div id="nmt-many-table" class="nmt-many-table" data-addrguard-skip></div>' +
            '</section>' +
            '<aside class="card nmt-card nmt-right">' +
              '<div class="nmt-sec-hd"><h3>② 分发核验与执行方式</h3><span class="nmt-safe-tag">逐行链上验真</span></div>' +
              '<div id="nmt-many-sum" class="nmt-many-sum"></div>' +
              execModeHtml +
              '<div class="nmt-safety-notes">' +
                '<b>👥 团队分发说明</b>' +
                '<ul>' +
                  '<li>支持单次粘贴最多 200 条，系统按后缀自动拆分为每批 ≤ 50 枚一键打包分发。</li>' +
                  '<li>系统会自动拦截重复域名、不在当前钱包的域名、黑洞/自身/非法收款地址；签名前将再次链上复核所有收款域名指向。</li>' +
                '</ul>' +
              '</div>' +
            '</aside>' +
          '</div>';
        paintManyTable();
      }

      bindBodyInputs();
      updateHeroAndSticky();
    }

    function paintOneList() {
      var chips = root.querySelector("#nmt-chips");
      var cards = root.querySelector("#nmt-cards");
      var meta = root.querySelector("#nmt-list-meta");
      var moreWrap = root.querySelector("#nmt-morewrap");
      if (!cards) return;

      var allCnt = walletList.length;
      var genCnt = walletList.filter(function (x) { return x.no > 0; }).length;
      var plainCnt = allCnt - genCnt;
      var nonPriCnt = walletList.filter(function (x) { return !x.isPrimary; }).length;
      var hasLgns = hasAnyTld("lgns");

      if (chips) {
        chips.innerHTML =
          '<button type="button" data-fk="all" class="' + (filterKind === "all" ? "on" : "") + '"' + (transferring ? " disabled" : "") + '>全部 (' + fmtN(allCnt) + ')</button>' +
          (genCnt ? '<button type="button" data-fk="gen" class="' + (filterKind === "gen" ? "on" : "") + '"' + (transferring ? " disabled" : "") + '>🌟 创世 (' + fmtN(genCnt) + ')</button>' : "") +
          '<button type="button" data-fk="plain" class="' + (filterKind === "plain" ? "on" : "") + '"' + (transferring ? " disabled" : "") + '>普通 (' + fmtN(plainCnt) + ')</button>' +
          '<button type="button" data-fk="nonpri" class="' + (filterKind === "nonpri" ? "on" : "") + '"' + (transferring ? " disabled" : "") + '>仅非主名 (' + fmtN(nonPriCnt) + ')</button>' +
          (hasLgns
            ? '<span class="nmt-chip-sep"></span>' +
              '<button type="button" data-ft="all" class="' + (filterTld === "all" ? "on" : "") + '"' + (transferring ? " disabled" : "") + '>全后缀</button>' +
              '<button type="button" data-ft="ailgns" class="' + (filterTld === "ailgns" ? "on" : "") + '"' + (transferring ? " disabled" : "") + '>.ailgns</button>' +
              '<button type="button" data-ft="lgns" class="' + (filterTld === "lgns" ? "on" : "") + '"' + (transferring ? " disabled" : "") + '>.lgns</button>'
            : "");
      }

      var list = getFilteredList();
      if (meta) meta.textContent = "筛选出 " + fmtN(list.length) + " / 共 " + fmtN(allCnt) + " 枚";
      if (!list.length) {
        cards.innerHTML = '<p class="muted nmt-none">没有符合条件的域名，试试清空搜索或切换筛选。</p>';
        if (moreWrap) moreWrap.innerHTML = "";
        return;
      }

      var vis = list.slice(0, showLimit);
      cards.innerHTML = vis.map(function (it) {
        var k = itemKey(it);
        var locked = isItemLockedPrimary(it);
        var checked = !locked && !!selected[k];
        var cls = "nmt-item" + (it.no ? " gen" : "") + (checked ? " sel" : "") + (locked ? " locked" : "");
        var badge = it.no
          ? '<span class="nmt-badge gen">🌟 创世 #' + fmtN(it.no) + '</span>'
          : (it.gk && it.t === "ailgns" ? '<span class="nmt-badge plain">普通域名</span>' : '<span class="nmt-badge plain">.' + esc(it.t) + '</span>');
        var priBadge = it.isPrimary
          ? (locked ? '<span class="nmt-badge pri-lock">👑 主名字 · 已保护</span>' : '<span class="nmt-badge pri-open">👑 主名字 · 已解锁</span>')
          : "";
        return '<div class="' + cls + '" data-item-key="' + esc(k) + '">' +
          '<div class="nmt-chk-wrap">' +
            (locked
              ? '<span class="nmt-lock-ic" title="主名字默认锁定保护">🔒</span>'
              : '<input type="checkbox" class="nmt-chk" data-chk-key="' + esc(k) + '"' + (checked ? " checked" : "") + (transferring ? " disabled" : "") + ' aria-label="选择 ' + esc(it.label + "." + it.t) + '">') +
          '</div>' +
          '<div class="nmt-item-info">' +
            '<div class="nmt-item-name" data-nolang><b>' + esc(it.label) + '</b><span>.' + esc(it.t) + '</span></div>' +
            '<div class="nmt-item-tags">' + badge + priBadge + (it.exp ? '<small>到期 ' + fmtDate(it.exp) + '</small>' : "") + '</div>' +
          '</div>' +
        '</div>';
      }).join("");

      if (moreWrap) {
        moreWrap.innerHTML = list.length > showLimit
          ? '<button type="button" class="nmt-ghost-sm nmt-hit" id="nmt-show-more">展开更多（剩余 ' + fmtN(list.length - showLimit) + ' 枚）▾</button>'
          : "";
      }
    }

    function paintOneRecipient() {
      var box = root.querySelector("#nmt-rcpt-box");
      if (!box) return;
      if (oneResolving) {
        box.innerHTML = '<div class="nmt-rcpt-st loading">⏳ 正在链上解析并核验收款地址…</div>';
        return;
      }
      if (!oneRes || oneRes.empty) {
        box.innerHTML = '<div class="nmt-rcpt-st idle">输入目标 0x 地址或对方 .ailgns / .lgns 域名后，这里会高亮显示完整 42 位地址并自动查验地址类型。</div>';
        return;
      }
      if (!oneRes.ok) {
        box.innerHTML =
          '<div class="nmt-rcpt-st bad">' +
            '<b>🚫 ' + esc(oneRes.reason) + '</b>' +
            (oneRes.dead ? '<a class="nmt-dead-go" href="#/names/burn">前往「销毁」标签页 →</a>' : "") +
          '</div>';
        return;
      }
      var typeBadge = oneRes.isContract
        ? '<span class="nmt-rtype warn">⚠️ 合约地址（不支持 NFT 接收会自动回滚防锁死）</span>'
        : oneRes.codeChecked
          ? '<span class="nmt-rtype ok">🟢 普通钱包（EOA）· 请逐位核对首尾字符</span>'
          : '<span class="nmt-rtype mid">ℹ️ 未读到地址类型 · 合约将在链上防锁死校验</span>';
      box.innerHTML =
        '<div class="nmt-rcpt-st ok">' +
          '<div class="nmt-rcpt-top">' + typeBadge + '<a class="nmt-scan-link" href="#/scan/' + esc(oneRes.addr) + '">账本核验 ↗</a></div>' +
          (oneRes.viaName ? '<p class="nmt-rcpt-via">域名解析：<b data-nolang>' + esc(oneRes.viaName) + '</b> →</p>' : "") +
          '<div class="nmt-rcpt-addr-wrap">' + fullAddrHtml(oneRes.addr) + '<button type="button" class="nmt-copy-addr" data-copy-addr="' + esc(oneRes.addr) + '">📋 复制</button></div>' +
          (oneRes.revName ? '<p class="nmt-rcpt-rev">🪪 对方链上主名字：<b data-nolang>' + esc(oneRes.revName) + '</b></p>' : "") +
        '</div>';
    }

    function paintManyTable() {
      var tbl = root.querySelector("#nmt-many-table");
      var sum = root.querySelector("#nmt-many-sum");
      if (!tbl || !sum) return;

      var validR = getValidManyRows();
      var badR = getBadManyRows();
      if (!manyRows.length) {
        tbl.innerHTML = '<p class="muted nmt-none">粘贴名单后点击「🔍 解析并核对名单」，这里将逐行展示归属、主名字与收款地址验真结果。</p>';
        sum.innerHTML = '<div class="nmt-msum-box idle">等待解析 1 对多分发名单…</div>';
        return;
      }

      sum.innerHTML =
        '<div class="nmt-msum-box' + (badR.length ? " warn" : " ok") + '">' +
          '<div class="nmt-msum-nums">' +
            '<div><span>有效条目</span><b>' + fmtN(validR.length) + '</b></div>' +
            '<div><span>收款钱包</span><b>' + fmtN(countUniqueRecipients(validR)) + '</b></div>' +
            '<div><span>异常冲突</span><b class="' + (badR.length ? "bad" : "") + '">' + fmtN(badR.length) + '</b></div>' +
          '</div>' +
          (badR.length
            ? '<div class="nmt-msum-fix"><span>需修正或移除全部异常条目后才可转移</span><button type="button" class="nmt-ghost-sm" id="nmt-many-dropbad"' + (transferring ? " disabled" : "") + '>🧹 一键移除异常行</button></div>'
            : '<p class="nmt-msum-ok">✅ 全部条目已通过归属、去重与安全地址校验</p>') +
        '</div>';

      tbl.innerHTML =
        '<div class="nmt-mrows">' +
        manyRows.map(function (r, idx) {
          var priBlocked = r.item && isItemLockedPrimary(r.item);
          var ok = r.ok && !priBlocked;
          var errText = priBlocked ? "主名字已锁定保护（请开启上方解锁开关或移除此行）" : r.err;
          return '<div class="nmt-mrow' + (ok ? " ok" : " bad") + '">' +
            '<div class="nmt-mrow-main">' +
              '<div class="nmt-mrow-l">' +
                '<span class="nmt-mrow-idx">#' + (idx + 1) + '</span>' +
                '<b data-nolang>' + esc(r.domainRaw || "—") + '</b>' +
                (r.item && r.item.no ? '<span class="nmt-badge gen">🌟 #' + fmtN(r.item.no) + '</span>' : "") +
                (r.item && r.item.isPrimary ? '<span class="nmt-badge pri-open">👑 主名</span>' : "") +
              '</div>' +
              '<div class="nmt-mrow-r">' +
                (ok
                  ? '<span class="nmt-mrow-arrow">→</span>' +
                    (r.viaName ? '<span class="nmt-mrow-via" data-nolang>' + esc(r.viaName) + '</span>' : "") +
                    fullAddrHtml(r.to) +
                    (r.isContract ? '<span class="nmt-badge warn">合约</span>' : '<span class="nmt-badge ok">EOA</span>')
                  : '<span class="nmt-mrow-err">❌ ' + esc(errText || "格式错误") + '</span>') +
              '</div>' +
            '</div>' +
            '<button type="button" class="nmt-mrow-del" data-del-row="' + idx + '" title="移除此行"' + (transferring ? " disabled" : "") + '>×</button>' +
          '</div>';
        }).join("") +
        '</div>';
    }

    function triggerResolveOne(immediate) {
      clearTimeout(oneTimer);
      var raw = String(oneInput || "").trim();
      var my = ++oneSeq;
      oneRes = null;
      invalidateConfirm();
      if (!raw) {
        oneResolving = false;
        paintOneRecipient();
        updateHeroAndSticky();
        return;
      }
      oneResolving = true;
      paintOneRecipient();
      updateHeroAndSticky();
      var run = function () {
        resolveInputTarget(raw, acct).then(function (r) {
          if (!alive() || my !== oneSeq) return;
          oneRes = r;
          oneResolving = false;
          paintOneRecipient();
          updateHeroAndSticky();
        });
      };
      if (immediate) run();
      else oneTimer = setTimeout(run, 420);
    }

    function resetManyParse() {
      manySeq++;
      manyParsing = false;
      manyRows = [];
      invalidateConfirm();
      var pBtn = root.querySelector("#nmt-many-parse");
      if (pBtn) {
        pBtn.disabled = transferring;
        pBtn.textContent = "🔍 解析并核对名单";
      }
      paintManyTable();
      updateHeroAndSticky();
    }

    function parseManyInput() {
      if (transferring) return;
      resetManyParse();
      var lines = String(manyText || "").split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (!lines.length) {
        return;
      }
      if (lines.length > MANY_MAX_ROWS) {
        A.errTip("单次最多解析 " + MANY_MAX_ROWS + " 条分发记录，请分批粘贴", root.querySelector("#nmt-many-parse") || root);
        return;
      }
      var my = ++manySeq;
      manyParsing = true;
      paintBody();

      var parsed, uniqTargets, cache;
      try {
        // 构建当前钱包域名索引（使用 Object.create(null) 彻底规避 constructor/__proto__ 原型碰撞）
        var byFull = Object.create(null), byBare = Object.create(null);
        walletList.forEach(function (it) {
          var full = it.label.toLowerCase() + "." + it.t;
          byFull[full] = it;
          var bareKey = it.label.toLowerCase();
          if (!byBare[bareKey]) byBare[bareKey] = [];
          byBare[bareKey].push(it);
        });

        parsed = lines.map(function (line) {
          var norm = line.replace(/\s*(?:->|=>|→)\s*/g, ",").replace(/[，;；\t]+/g, ",");
          var parts = norm.indexOf(",") >= 0 ? norm.split(",").map(function (x) { return x.trim(); }).filter(Boolean) : norm.split(/\s+/).filter(Boolean);
          if (parts.length !== 2) {
            return { domainRaw: line, targetRaw: "", ok: false, err: "格式不对：每行仅保留两项「域名, 收款地址或域名」" };
          }
          var dRaw = parts[0].toLowerCase(), tRaw = parts[1].toLowerCase();
          var item = null;
          if (/\.(ailgns|lgns)$/.test(dRaw)) {
            item = byFull[dRaw] || null;
          } else {
            var cands = byBare[dRaw] || [];
            if (cands.length === 1) item = cands[0];
            else if (cands.length > 1) return { domainRaw: dRaw, targetRaw: tRaw, ok: false, err: "同时存在 .ailgns 与 .lgns 同名域名，请写全后缀" };
          }
          if (!item) return { domainRaw: dRaw, targetRaw: tRaw, ok: false, err: "当前钱包未持有该域名（或在市场挂单中）" };
          return { domainRaw: item.label + "." + item.t, targetRaw: tRaw, item: item, ok: true, err: "" };
        });

        // 去重检测：同一域名不能重复出现在两行
        var seenKey = Object.create(null);
        parsed.forEach(function (r) {
          if (!r.item) return;
          var k = itemKey(r.item);
          if (seenKey[k]) {
            r.ok = false;
            r.err = "名单中重复出现该域名，请删除重复行";
          } else {
            seenKey[k] = 1;
          }
        });

        // 对所有唯一目标做并发解析（去重缓存，最多 6 并发）
        uniqTargets = [];
        var tMap = Object.create(null);
        parsed.forEach(function (r) {
          if (r.ok && r.targetRaw && !tMap[r.targetRaw]) {
            tMap[r.targetRaw] = 1;
            uniqTargets.push(r.targetRaw);
          }
        });
        cache = Object.create(null);
      } catch (syncErr) {
        resetManyParse();
        paintBody();
        A.errTip("名单解析异常，请检查格式后重试", root.querySelector("#nmt-many-parse") || root);
        return;
      }
      var poolFn = A.pool || function (arr, lim, fn) {
        var idx = 0, out = [];
        function worker() {
          if (idx >= arr.length) return Promise.resolve();
          var cur = idx++;
          return Promise.resolve(fn(arr[cur])).then(function (res) { out[cur] = res; return worker(); });
        }
        var ws = [];
        for (var i = 0; i < Math.min(lim || 6, arr.length); i++) ws.push(worker());
        return Promise.all(ws).then(function () { return out; });
      };
      poolFn(uniqTargets, 6, function (rawT) {
        return resolveInputTarget(rawT, acct).then(function (res) { cache[rawT] = res; });
      }).then(function () {
        if (!alive() || my !== manySeq) return;
        manyRows = parsed.map(function (r) {
          if (!r.ok) return r;
          var tr = cache[r.targetRaw];
          if (!tr || !tr.ok) {
            r.ok = false;
            r.err = (tr && tr.reason) || "收款目标解析失败";
            return r;
          }
          r.to = tr.addr;
          r.viaName = tr.viaName;
          r.isContract = tr.isContract;
          return r;
        });
        manyParsing = false;
        paintBody();
      }, function () {
        if (!alive() || my !== manySeq) return;
        resetManyParse();
        paintBody();
        A.errTip("名单解析失败，请稍后重试", root.querySelector("#nmt-many-parse") || root);
      });
    }

    function bindBodyInputs() {
      var sInp = root.querySelector("#nmt-search");
      if (sInp) {
        sInp.addEventListener("compositionstart", function () { qComp = true; });
        sInp.addEventListener("compositionend", function () { qComp = false; searchQ = sInp.value; showLimit = 60; paintOneList(); });
        sInp.oninput = function (e) { if (qComp || (e && e.isComposing)) return; searchQ = sInp.value; showLimit = 60; paintOneList(); };
      }
      var sSel = root.querySelector("#nmt-sort");
      if (sSel) {
        sSel.onchange = function () { sortBy = sSel.value; paintOneList(); };
      }
      var priCb = root.querySelector("#nmt-allow-pri");
      if (priCb) {
        priCb.onchange = function () {
          if (transferring) { priCb.checked = allowPrimary; return; }
          allowPrimary = !!priCb.checked;
          if (!allowPrimary) {
            walletList.forEach(function (x) { if (x.isPrimary) delete selected[itemKey(x)]; });
          }
          invalidateConfirm();
          paintBody();
        };
      }
      var toInp = root.querySelector("#nmt-to");
      if (toInp) {
        toInp.oninput = function () {
          oneInput = toInp.value;
          triggerResolveOne(false);
        };
        toInp.onkeydown = function (e) {
          if (e.key === "Enter") { e.preventDefault(); oneInput = toInp.value; triggerResolveOne(true); }
        };
      }
      var ta = root.querySelector("#nmt-many-ta");
      if (ta) {
        ta.oninput = function () {
          manyText = ta.value;
          resetManyParse();
        };
      }
    }

    function buildExecutionPlan() {
      var pairs = [];
      if (mode === "one") {
        var normIn = String(oneInput || "").trim().toLowerCase();
        if (oneResolving || !oneRes || !oneRes.ok || oneRes.raw !== normIn) return null;
        var items = getSelectedItems();
        if (!items.length) return null;
        pairs = items.map(function (it) {
          return { item: it, to: oneRes.addr, targetRaw: oneRes.raw, viaName: oneRes.viaName, isContract: oneRes.isContract };
        });
      } else {
        if (getBadManyRows().length > 0) return null;
        var vr = getValidManyRows();
        if (!vr.length) return null;
        pairs = vr.map(function (r) {
          return { item: r.item, to: r.to, targetRaw: r.targetRaw, viaName: r.viaName, isContract: r.isContract };
        });
      }
      // 按后缀分组（.ailgns / .lgns 分别调用各自白名单合约），每组按 50 枚分批
      var byTld = {};
      pairs.forEach(function (p) {
        var t = p.item.t || "ailgns";
        if (!byTld[t]) byTld[t] = [];
        byTld[t].push(p);
      });
      var tlds = Object.keys(byTld);
      // 单枚且未授权时，自动走免授权直转更省步骤；否则按用户选的 execMode 执行
      var actualExec = execMode;
      if (execMode === "batch" && pairs.length === 1 && !apMap[pairs[0].item.t]) {
        actualExec = "direct";
      }
      var batches = [];
      tlds.forEach(function (t) {
        var arr = byTld[t];
        if (actualExec === "direct") {
          arr.forEach(function (p) { batches.push({ tld: t, pairs: [p] }); });
        } else {
          for (var i = 0; i < arr.length; i += BATCH_MAX) {
            batches.push({ tld: t, pairs: arr.slice(i, i + BATCH_MAX) });
          }
        }
      });
      var needApprovals = actualExec === "batch" ? tlds.filter(function (t) { return !apMap[t]; }) : [];
      return {
        mode: mode,
        actualExec: actualExec,
        pairs: pairs,
        tlds: tlds,
        batches: batches,
        needApprovals: needApprovals
      };
    }

    function paintConfirm() {
      var box = root.querySelector("#nmt-confirm");
      if (!box) return;
      if (!confirmOpen) {
        confirmSnap = null;
        box.hidden = true;
        box.innerHTML = "";
        updateHeroAndSticky();
        return;
      }
      var plan = buildExecutionPlan();
      if (!plan || !plan.pairs.length) {
        confirmOpen = false;
        confirmSnap = null;
        box.hidden = true;
        box.innerHTML = "";
        updateHeroAndSticky();
        return;
      }
      box.hidden = false;
      var pairs = plan.pairs;
      var gCnt = pairs.filter(function (p) { return p.item.no > 0; }).length;
      var pCnt = pairs.length - gCnt;
      var priItems = pairs.filter(function (p) { return p.item.isPrimary; });
      var highItems = pairs.filter(function (p) { return (p.item.no > 0 && p.item.no <= 100) || isHighShort(p.item.label); });
      var hasContract = pairs.some(function (p) { return p.isContract; });

      // 锁定不可变确认快照：执行前严格核对账户、授权态、主名字开关、模式及精确 (tld:id->to) 清单
      var snap = {
        acct: acct,
        mode: mode,
        execMode: execMode,
        actualExec: plan.actualExec,
        allowPrimary: allowPrimary,
        apKey: (apMap.ailgns ? "1" : "0") + (apMap.lgns ? "1" : "0"),
        pairsKey: pairs.map(function (p) { return itemKey(p.item) + "->" + p.to; }).join("|"),
        plan: plan
      };
      confirmSnap = snap;

      var rcptSummaryHtml = mode === "one"
        ? '<div class="nmt-crcpt" data-addrguard-skip>' +
            '<span class="nmt-crcpt-lbl">收款钱包（请逐位核对首尾字符）</span>' +
            (oneRes.viaName ? '<div class="nmt-crcpt-via">解析自域名 <b data-nolang>' + esc(oneRes.viaName) + '</b></div>' : "") +
            '<div class="nmt-crcpt-addr">' + fullAddrHtml(oneRes.addr) + '</div>' +
            (oneRes.revName ? '<div class="nmt-crcpt-rev">🪪 对方主名字：<b data-nolang>' + esc(oneRes.revName) + '</b></div>' : "") +
          '</div>'
        : '<div class="nmt-crcpt" data-addrguard-skip>' +
            '<span class="nmt-crcpt-lbl">1 对多团队分发（共 ' + fmtN(pairs.length) + ' 枚 → ' + fmtN(countUniqueRecipients(pairs)) + ' 个不同钱包）</span>' +
            '<div class="nmt-cmany-list">' +
              pairs.slice(0, 12).map(function (p) {
                return '<div><b data-nolang>' + esc(p.item.label + "." + p.item.t) + '</b> → <span class="mono" data-nolang>' + esc(p.to) + '</span></div>';
              }).join("") +
              (pairs.length > 12 ? '<div class="muted">…等共 ' + fmtN(pairs.length) + ' 条分发记录</div>' : "") +
            '</div>' +
          '</div>';

      var previewPills = pairs.slice(0, 18).map(function (p) {
        return '<span class="nmt-cpill' + (p.item.no ? " g" : "") + '" data-nolang>' +
          esc(p.item.label) + "." + esc(p.item.t) +
          (p.item.no ? " #" + fmtN(p.item.no) : "") +
          (p.item.isPrimary ? " 👑" : "") +
        '</span>';
      }).join("") + (pairs.length > 18 ? '<span class="nmt-cpill more">…等共 ' + fmtN(pairs.length) + ' 枚</span>' : "");

      var totalSteps = plan.needApprovals.length + plan.batches.length;
      var modeDesc = plan.actualExec === "direct"
        ? "免合约授权直转：钱包确认 <b>" + totalSteps + " 次</b>（不扣域名款，仅付极少量 Gas），直接通过安全转移送达对方钱包。"
        : (plan.needApprovals.length
          ? "走官方零托管批量合约：钱包需先确认 <b>" + plan.needApprovals.length + " 次免费授权</b>（仅本人调用有效，不扣钱），再分 <b>" + plan.batches.length + " 批</b>（每批最多 50 枚）打包转出，共确认 <b>" + totalSteps + " 次</b>。"
          : "已授权官方零托管批量合约：本次分 <b>" + plan.batches.length + " 批</b>（每批最多 50 枚），钱包仅需确认 <b>" + plan.batches.length + " 次</b>即可全部转出。");

      box.innerHTML =
        '<section class="card nmt-card nmt-cbox">' +
          '<div class="nmt-chd"><h3>🛡️ 最后核对：转移 ' + fmtN(pairs.length) + ' 枚域名</h3><button type="button" class="nmt-ghost-sm" id="nmt-cback">返回修改</button></div>' +
          rcptSummaryHtml +
          '<p class="nmt-cwarn">转移后域名立即归对方钱包所有，指向地址自动更新为收款方，<b>链上不可撤回</b>。</p>' +
          (priItems.length ? '<div class="nmt-chigh pri"><b>👑 主名字迁出确认：</b>本次包含你的主名字 <span data-nolang>' + priItems.map(function (p) { return esc(p.item.label + "." + p.item.t); }).join("、") + '</span>。转出后原钱包将失去主名字，需在新钱包免费重设！</div>' : "") +
          (highItems.length ? '<div class="nmt-chigh"><b>💎 高价值提醒：</b>包含 ' + highItems.length + ' 枚极稀创世小号（#1–#100）或短位高价名（<span data-nolang>' + highItems.slice(0, 6).map(function (p) { return esc(p.item.label + "." + p.item.t) + (p.item.no ? " #" + p.item.no : ""); }).join("、") + (highItems.length > 6 ? "…" : "") + '</span>），请务必核实收款地址！</div>' : "") +
          (hasContract ? '<div class="nmt-chigh"><b>⚠️ 合约收款提醒：</b>收款目标中包含合约地址。本功能全程采用 safeTransferFrom 安全转移，若对方合约不支持 ERC-721 接收将自动回滚，绝不会锁死域名。</div>' : "") +
          '<div class="nmt-cmeta">' +
            '<span>创世域名 <b>' + fmtN(gCnt) + '</b> 枚</span>' +
            '<span>普通域名 <b>' + fmtN(pCnt) + '</b> 枚</span>' +
            '<span>后缀 <b>' + plan.tlds.map(function (t) { return "." + t; }).join(" + ") + '</b></span>' +
          '</div>' +
          '<div class="nmt-clist">' + previewPills + '</div>' +
          '<p class="muted nmt-cmode">' + modeDesc + '</p>' +
          '<div class="nmt-prog" id="nmt-cprog" hidden><i></i></div>' +
          '<p class="nmt-cst" id="nmt-cst"></p>' +
          '<div class="nmt-cacts">' +
            '<button type="button" class="nmt-ghost-sm nmt-hit" id="nmt-cno">再想想</button>' +
            '<button type="button" class="nmt-go nmt-hit" id="nmt-cgo">🚀 确认转移 ' + fmtN(pairs.length) + ' 枚域名</button>' +
          '</div>' +
        '</section>';

      updateHeroAndSticky();
      setTimeout(function () { if (alive() && !box.hidden) box.scrollIntoView({ behavior: "smooth", block: "center" }); }, 60);
    }

    function executeBatchTransfer(snap) {
      if (transferring || !snap || !acct) return;
      var runAcct = acct;
      var liveA = String((A.nm && A.nm.account && A.nm.account()) || "").toLowerCase();
      if (liveA && liveA !== runAcct) {
        loadWallet(liveA);
        return;
      }
      var freshPlan = buildExecutionPlan();
      var freshPairsKey = freshPlan ? freshPlan.pairs.map(function (p) { return itemKey(p.item) + "->" + p.to; }).join("|") : "";
      var freshApKey = (apMap.ailgns ? "1" : "0") + (apMap.lgns ? "1" : "0");
      if (!freshPlan || confirmSnap !== snap || snap.acct !== runAcct || snap.mode !== mode || snap.execMode !== execMode || snap.allowPrimary !== allowPrimary || snap.apKey !== freshApKey || snap.pairsKey !== freshPairsKey) {
        invalidateConfirm();
        A.errTip("授权态、收款地址或域名清单已变化，请重新核对确认", root);
        return;
      }

      transferring = true;
      walletReqSeq++; // 作废此前在途钱包读取
      paintApprovalStrip();
      paintBody();
      updateHeroAndSticky();

      var box = root.querySelector("#nmt-confirm");
      var st = box && box.querySelector("#nmt-cst");
      var prog = box && box.querySelector("#nmt-cprog");
      var go = box && box.querySelector("#nmt-cgo");
      var b1 = box && box.querySelector("#nmt-cback");
      var b2 = box && box.querySelector("#nmt-cno");
      if (go) { go.disabled = true; go.textContent = "执行中，请在钱包确认…"; }
      if (b1) b1.disabled = true;
      if (b2) b2.disabled = true;
      if (prog) { prog.hidden = false; prog.firstChild.style.width = "10%"; }
      var say = function (t) { if (st) st.textContent = t || ""; };
      var setProg = function (pct) { if (prog && prog.firstChild) prog.firstChild.style.width = Math.max(8, Math.min(100, pct)) + "%"; };

      var movedKeys = {}, movedPairs = [], missedPairs = [], txRecords = [], unverifiedTx = "", stopped = false;

      function checkSameAcct() {
        if (!alive()) throw new Error("页面已切换，已安全中止本次转移");
        var nowA = String((A.nm && A.nm.account && A.nm.account()) || "").toLowerCase();
        if (nowA && nowA !== runAcct) throw new Error("钱包账户已切换，已安全中止本次转移");
      }

      function finishTransfer(errMsg, needReloadWallet) {
        transferring = false;
        if (movedPairs.length || unverifiedTx) {
          walletList = walletList.filter(function (x) { return !movedKeys[itemKey(x)]; });
          snap.plan.pairs.forEach(function (p) { delete selected[itemKey(p.item)]; });
          if (mode === "many") {
            manyRows = manyRows.filter(function (r) { return !r.item || !movedKeys[itemKey(r.item)]; });
            manyText = manyRows.map(function (r) { return r.domainRaw + ", " + (r.viaName || r.targetRaw || r.to || ""); }).join("\n");
          }
          confirmOpen = false;
          confirmSnap = null;
          paintConfirm();
          paintBody();
          paintApprovalStrip();

          var resBox = root.querySelector("#nmt-result");
          if (resBox) {
            resBox.hidden = false;
            var gDone = movedPairs.filter(function (p) { return p.item.no > 0; }).length;
            var headTxt = movedPairs.length
              ? ("✅ 链上已核验转移 " + fmtN(movedPairs.length) + " 枚域名" + (gDone ? "（含创世 " + fmtN(gDone) + " 枚）" : ""))
              : "⏳ 交易已广播，等待链上回执核验";
            var notes = [];
            if (missedPairs.length) {
              notes.push("另有 " + missedPairs.length + " 枚未被转出（可能已不在当前钱包或已过期）：" + missedPairs.slice(0, 6).map(function (p) { return p.item.label + "." + p.item.t; }).join("、") + (missedPairs.length > 6 ? "…" : ""));
            }
            if (unverifiedTx) notes.push("部分批次暂未拉到链上回执，请点击下方账本链接核验后刷新钱包。");
            if (errMsg) notes.push(errMsg);
            resBox.innerHTML =
              '<section class="card nmt-card nmt-done">' +
                '<h3>' + headTxt + '</h3>' +
                '<p>已转移域名已归对方钱包所有，指向地址已自动更新为收款方。' + (notes.length ? '<br><span class="nmt-warn-txt">' + esc(notes.join(" ")) + '</span>' : "") + '</p>' +
                '<div class="nmt-txlinks">' + txRecords.map(function (tr, i) {
                  return '<a href="#/scan/' + esc(tr.hash) + '">📒 第 ' + (i + 1) + ' 批（.' + esc(tr.tld) + ' · ' + tr.count + ' 枚）' + esc(tr.hash.slice(0, 8) + "…" + tr.hash.slice(-6)) + ' ›</a>';
                }).join("") + '</div>' +
              '</section>';
            resBox.scrollIntoView({ behavior: "smooth", block: "center" });
          }
          if (movedPairs.length) {
            try { fetch("/api/hit?e=batchtransfer", { method: "POST" }); } catch (e0) {}
          }
          setTimeout(function () {
            if (!alive()) return;
            if (acct === runAcct && !transferring) loadWallet(runAcct);
            if (A.nm && A.nm.refreshMyNames) A.nm.refreshMyNames(runAcct);
          }, 3500);
        } else {
          if (needReloadWallet) {
            invalidateConfirm();
          } else {
            if (go) { go.disabled = false; go.textContent = "🚀 确认转移 " + fmtN(snap.plan.pairs.length) + " 枚域名"; }
            if (b1) b1.disabled = false;
            if (b2) b2.disabled = false;
            if (prog) prog.hidden = true;
          }
          paintBody();
          paintApprovalStrip();
          var fMsg = String(errMsg || "");
          if (fMsg && fMsg !== "已取消") { say(fMsg); A.errTip(fMsg, go || box || root); }
          else say("已取消，未转移任何域名。");
          if (needReloadWallet && acct === runAcct) {
            setTimeout(function () { if (alive() && !transferring && acct === runAcct) loadWallet(runAcct); }, 900);
          }
        }
        updateHeroAndSticky();
      }

      // 🛡️ 签名前双重实时复核：
      // 1) 重新解析所有通过域名输入的收款目标，并对每条记录逐一核对地址是否漂移，漂移立即中止；
      // 2) 当 allowPrimary == false 时实时复核链上主名字，防状态变化导致误转主名字。
      say("🛡️ 正在进行签名前实时链上安全复核…");
      var uniqDomainNames = [];
      var seenVN = {};
      snap.plan.pairs.forEach(function (p) {
        if (p.viaName && !seenVN[p.viaName]) {
          seenVN[p.viaName] = 1;
          uniqDomainNames.push(p.viaName);
        }
      });
      var reResolveChecks = uniqDomainNames.map(function (vName) {
        return resolveInputTarget(vName, runAcct).then(function (freshR) {
          if (!freshR || !freshR.ok) {
            throw new Error("🛡️ 收款域名 " + vName + " 实时核验失败，已安全中止！请重新解析核对后再转移");
          }
          for (var i = 0; i < snap.plan.pairs.length; i++) {
            var p = snap.plan.pairs[i];
            if (p.viaName === vName && p.to !== freshR.addr) {
              throw new Error("🛡️ 收款域名 " + vName + " 指向的地址刚刚发生变化，已安全中止！请重新解析核对后再转移");
            }
          }
        });
      });

      var priChecks = snap.allowPrimary ? [] : snap.plan.tlds.map(function (tld) {
        if (!A.nm || !A.nm.primaryOfStrictFor) return Promise.reject(new Error("主名字校验接口未就绪"));
        return A.nm.primaryOfStrictFor(tld, runAcct).then(function (liveRaw) {
          var livePrim = normLabel(liveRaw);
          if (!livePrim) return;
          var tldPairs = snap.plan.pairs.filter(function (p) { return p.item.t === tld; });
          for (var i = 0; i < tldPairs.length; i++) {
            if (normLabel(tldPairs[i].item.label) === livePrim) {
              throw new Error("🛡️ 已拦截：" + tldPairs[i].item.label + "." + tld + " 是你当前生效的主名字，请刷新后重试");
            }
          }
          if (A.nm.idOfFor) {
            return A.nm.idOfFor(tld, livePrim).then(function (primIdHex) {
              var pid = String(primIdHex || "").toLowerCase();
              for (var j = 0; j < tldPairs.length; j++) {
                if (pid && tldPairs[j].item.id.toLowerCase() === pid) {
                  throw new Error("🛡️ 已拦截：" + tldPairs[j].item.label + "." + tld + " 是你当前生效的主名字，请刷新后重试");
                }
              }
            });
          }
        });
      });

      function seqP(arr, fn) {
        return arr.reduce(function (p, it, idx) { return p.then(function () { return fn(it, idx); }); }, Promise.resolve());
      }

      Promise.all(reResolveChecks.concat(priChecks)).then(function () {
        checkSameAcct();
        setProg(22);
        var C = (A.nm && A.nm.CONTRACTS) || {};
        // 第 1 阶段：若走批量合约模式，为尚未授权的后缀逐一申请授权并链上回读核验
        return seqP(snap.plan.needApprovals, function (tld, ai) {
          checkSameAcct();
          var nft = C[tld];
          var tip = "🔒 第 " + (ai + 1) + " 步：授权零托管批量转移合约操作 ." + tld + " 域名（不扣钱，仅本人调用有效，随时可撤），请在钱包确认";
          return A.nm.tx(nft, SEL_SET_AP_ALL + A.pad(BATCH_TRANSFER) + "0".repeat(63) + "1", say, tip).then(function () {
            return isApprovedForTld(tld, runAcct).then(function (okAp) {
              if (!okAp) throw new Error("授权尚未在链上生效，请重新确认");
              apMap[tld] = true;
              paintApprovalStrip();
            });
          });
        }).then(function () {
          // 第 2 阶段：按批次发送转移交易并做严格 Transfer 日志核验
          var totalB = snap.plan.batches.length;
          return seqP(snap.plan.batches, function (b, bi) {
            if (stopped) return;
            checkSameAcct();
            var nft = C[b.tld];
            var basePct = 28 + Math.round((bi / Math.max(1, totalB)) * 68);
            setProg(basePct);
            var txP;
            if (snap.plan.actualExec === "direct") {
              var oneP = b.pairs[0];
              var d1 = encSafeTransfer(runAcct, oneP.to, oneP.item.id);
              var tip1 = "🎁 转赠第 " + (bi + 1) + "/" + totalB + " 枚：" + oneP.item.label + "." + b.tld + " → " + shortAddr(oneP.to) + "（不扣款，仅付 Gas），请在钱包确认";
              txP = A.nm.tx(nft, d1, say, tip1);
            } else {
              var dl = Math.floor(Date.now() / 1000) + 1800;
              var ids = b.pairs.map(function (p) { return p.item.id; });
              var calldata = snap.mode === "one"
                ? encBatchTransfer(nft, b.pairs[0].to, ids, dl, snap.allowPrimary)
                : encBatchTransferMany(nft, b.pairs.map(function (p) { return p.to; }), ids, dl, snap.allowPrimary);
              var tipB = "📦 批量转移第 " + (bi + 1) + "/" + totalB + " 批（." + b.tld + " · 本批 " + b.pairs.length + " 枚），请在钱包确认";
              txP = A.nm.tx(BATCH_TRANSFER, calldata, say, tipB);
            }
            return txP.then(function (h) {
              return waitVerifiedTransfers(h, b.pairs, runAcct, nft, say, alive).then(function (vr) {
                if (vr.state === "reverted") {
                  stopped = true;
                  finishTransfer("第 " + (bi + 1) + " 批链上已回滚（可能含受保护主名字、不支持 NFT 的合约地址或状态变化），已停止后续批次", true);
                  throw new Error("__HANDLED__");
                }
                if (vr.state === "unverified") {
                  stopped = true;
                  unverifiedTx = h || "pending";
                  if (h) txRecords.push({ hash: h, tld: b.tld, count: b.pairs.length });
                  finishTransfer("第 " + (bi + 1) + " 批暂未拉到链上回执，已暂停后续批次以防重复提交", true);
                  throw new Error("__HANDLED__");
                }
                if (!vr.matched.length) {
                  stopped = true;
                  finishTransfer("第 " + (bi + 1) + " 批回执未检测到有效转移日志，已停止后续批次并刷新钱包", true);
                  throw new Error("__HANDLED__");
                }
                if (h) txRecords.push({ hash: h, tld: b.tld, count: vr.matched.length });
                vr.matched.forEach(function (p) {
                  var k = itemKey(p.item);
                  if (!movedKeys[k]) { movedKeys[k] = 1; movedPairs.push(p); }
                });
                vr.missed.forEach(function (p) { missedPairs.push(p); });
              });
            }, function (e) {
              if (e && e.message === "__HANDLED__") throw e;
              stopped = true;
              var m = friendlyErr(e);
              if (movedPairs.length) finishTransfer("已中断：已完成 " + movedPairs.length + " 枚，剩余未发送（" + m + "）", true);
              else finishTransfer(m, false);
              throw new Error("__HANDLED__");
            });
          });
        }).then(function () {
          if (!stopped) {
            setProg(100);
            finishTransfer("", false);
          }
        });
      }).catch(function (e) {
        if (e && e.message === "__HANDLED__") return;
        var m = friendlyErr(e);
        finishTransfer(m, /发生变化|已拦截|已切换/.test(m));
      });
    }

    function loadWallet(addr) {
      var a = String(addr || "").toLowerCase();
      if (!validAddr(a)) {
        acct = "";
        walletList = [];
        selected = {};
        apMap = { ailgns: false, lgns: false };
        invalidateConfirm();
        paintApprovalStrip();
        paintBody();
        return;
      }
      var switchedAcct = a !== acct;
      acct = a;
      if (switchedAcct) {
        clearTimeout(oneTimer);
        oneInput = "";
        oneRes = null;
        oneResolving = false;
        oneSeq++;
        allowPrimary = false;
        walletList = [];
        selected = {};
        manyRows = [];
        manyText = "";
        manySeq++;
        manyParsing = false;
        apMap = { ailgns: false, lgns: false };
        primaryMap = { ailgns: "", lgns: "" };
        primaryIdMap = { ailgns: "", lgns: "" };
        primaryOkMap = { ailgns: false, lgns: false };
      }
      var myReq = ++walletReqSeq;
      loadingWallet = true;
      walletErr = "";
      invalidateConfirm();
      paintApprovalStrip();
      paintBody();

      var nm = A.nm || {};
      var ownP = nm.ownedAll ? nm.ownedAll(a) : (nm.owned ? nm.owned(a) : Promise.resolve([]));
      var pAil = nm.primaryOfStrictFor ? nm.primaryOfStrictFor("ailgns", a).then(function (v) { return { ok: true, v: normLabel(v) }; }, function () { return { ok: false, v: "" }; }) : Promise.resolve({ ok: false, v: "" });
      var pLgns = nm.primaryOfStrictFor ? nm.primaryOfStrictFor("lgns", a).then(function (v) { return { ok: true, v: normLabel(v) }; }, function () { return { ok: false, v: "" }; }) : Promise.resolve({ ok: false, v: "" });
      var apAil = isApprovedForTld("ailgns", a);
      var apLgns = isApprovedForTld("lgns", a);

      Promise.all([ownP, pAil, pLgns, apAil, apLgns]).then(function (r) {
        if (!alive() || myReq !== walletReqSeq) return;
        var list = Array.isArray(r[0]) ? r[0] : [];
        primaryOkMap = { ailgns: !!r[1].ok, lgns: !!r[2].ok };
        primaryMap = { ailgns: r[1].v || "", lgns: r[2].v || "" };
        apMap = { ailgns: !!r[3], lgns: !!r[4] };

        // 计算主名字 tokenId（严格对齐合约 idOf）
        var idPs = ["ailgns", "lgns"].map(function (t) {
          if (primaryMap[t] && nm.idOfFor) {
            return nm.idOfFor(t, primaryMap[t]).then(function (hex) { return String(hex || "").toLowerCase(); }, function () { return ""; });
          }
          return Promise.resolve("");
        });
        return Promise.all(idPs).then(function (pids) {
          if (!alive() || myReq !== walletReqSeq) return;
          primaryIdMap = { ailgns: pids[0] || "", lgns: pids[1] || "" };
          var HN = A.hiddenNames || {};
          walletList = list.filter(function (x) {
            return x && x.label && validHexId(x.id) && !(A.nameBanned && A.nameBanned(x.label));
          }).map(function (x) {
            var t = x.t === "lgns" ? "lgns" : "ailgns";
            var lb = normLabel(x.label);
            var idLow = String(x.id).toLowerCase();
            var isPri = !!(primaryOkMap[t] && ((primaryMap[t] && lb === primaryMap[t]) || (primaryIdMap[t] && idLow === primaryIdMap[t])));
            return {
              t: t,
              id: idLow,
              label: x.label,
              exp: x.exp || 0,
              no: x.no || 0,
              gk: x.gk ? 1 : 0,
              isPrimary: isPri,
              hidden: !!HN[x.label + "." + t]
            };
          });
          // 清理已不存在或新锁定主名字的残留勾选，并作废 1 对多中绑定旧 item 对象的缓存行
          var existMap = Object.create(null);
          walletList.forEach(function (x) { existMap[itemKey(x)] = x; });
          Object.keys(selected).forEach(function (k) {
            if (!existMap[k] || isItemLockedPrimary(existMap[k])) delete selected[k];
          });
          if (manyRows.length) {
            manySeq++;
            manyParsing = false;
            manyRows = [];
          }
          loadingWallet = false;
          paintApprovalStrip();
          paintBody();
        });
      }, function () {
        if (!alive() || myReq !== walletReqSeq) return;
        loadingWallet = false;
        walletErr = "读取链上域名失败，请稍后点「重新读取」";
        paintBody();
      });
    }

    function connectAndLoad() {
      if (transferring) return;
      if (!A.nm || !A.nm.connect) return;
      A.nm.connect().then(function (a) {
        if (!alive()) return;
        loadWallet(a);
      }, function (e) {
        if (!alive()) return;
        var msg = friendlyErr(e);
        if (msg !== "已取消") A.errTip(msg, root.querySelector("#nmt-walbtn") || root);
      });
    }

    // 原生 ES2019 统一事件委托（0 内联事件，100% 符合 _headers CSP）
    root.onclick = function (e) {
      var t = e.target;
      if (!t || !t.closest) return;

      var walB = t.closest("#nmt-walbtn, #nmt-connect-cta");
      if (walB) { connectAndLoad(); return; }

      var refB = t.closest("#nmt-refresh, #nmt-retry-load");
      if (refB) { if (acct && !transferring) loadWallet(acct); return; }

      var modeB = t.closest("#nmt-mode-seg button[data-mode]");
      if (modeB) {
        if (transferring) return;
        var nextM = modeB.getAttribute("data-mode");
        if (nextM !== mode) {
          mode = nextM;
          root.querySelectorAll("#nmt-mode-seg button[data-mode]").forEach(function (b) {
            var on = b.getAttribute("data-mode") === mode;
            b.classList.toggle("on", on);
            b.setAttribute("aria-selected", on ? "true" : "false");
          });
          invalidateConfirm();
          paintBody();
        }
        return;
      }

      var rvkB = t.closest("button[data-rvk-tld]");
      if (rvkB) { revokeApproval(rvkB.getAttribute("data-rvk-tld"), rvkB); return; }

      var execB = t.closest("#nmt-exec-seg button[data-exec]");
      if (execB) {
        if (transferring) return;
        execMode = execB.getAttribute("data-exec") === "direct" ? "direct" : "batch";
        invalidateConfirm();
        paintBody();
        return;
      }

      var fkB = t.closest("#nmt-chips button[data-fk]");
      if (fkB) {
        if (transferring) return;
        filterKind = fkB.getAttribute("data-fk");
        showLimit = 60;
        paintOneList();
        return;
      }

      var ftB = t.closest("#nmt-chips button[data-ft]");
      if (ftB) {
        if (transferring) return;
        filterTld = ftB.getAttribute("data-ft");
        showLimit = 60;
        paintOneList();
        return;
      }

      var qaB = t.closest("#nmt-qacts button[data-qa]");
      if (qaB) {
        if (transferring) return;
        var act = qaB.getAttribute("data-qa");
        var list = getFilteredList();
        if (act === "clear") {
          selected = {};
        } else if (act === "plain") {
          list.forEach(function (x) { if (!x.no && !isItemLockedPrimary(x)) selected[itemKey(x)] = 1; });
        } else if (act === "nonpri") {
          list.forEach(function (x) { if (!x.isPrimary && !isItemLockedPrimary(x)) selected[itemKey(x)] = 1; });
        } else if (act === "invert") {
          list.forEach(function (x) {
            if (isItemLockedPrimary(x)) return;
            var k = itemKey(x);
            if (selected[k]) delete selected[k]; else selected[k] = 1;
          });
        }
        invalidateConfirm();
        paintOneList();
        updateHeroAndSticky();
        return;
      }

      var moreB = t.closest("#nmt-show-more");
      if (moreB) {
        showLimit += 60;
        paintOneList();
        return;
      }

      var chkB = t.closest(".nmt-chk");
      if (chkB) {
        if (transferring) return;
        var ck = chkB.getAttribute("data-chk-key");
        if (chkB.checked) selected[ck] = 1; else delete selected[ck];
        invalidateConfirm();
        var cardEl = chkB.closest(".nmt-item");
        if (cardEl) cardEl.classList.toggle("sel", !!chkB.checked);
        updateHeroAndSticky();
        return;
      }

      var cardItem = t.closest(".nmt-item");
      if (cardItem && !t.closest("input, button, a")) {
        if (transferring || cardItem.classList.contains("locked")) return;
        var ik = cardItem.getAttribute("data-item-key");
        var cb = cardItem.querySelector(".nmt-chk");
        if (cb && !cb.disabled) {
          cb.checked = !cb.checked;
          if (cb.checked) selected[ik] = 1; else delete selected[ik];
          cardItem.classList.toggle("sel", cb.checked);
          invalidateConfirm();
          updateHeroAndSticky();
        }
        return;
      }

      var toChkB = t.closest("#nmt-to-check");
      if (toChkB) {
        var inp = root.querySelector("#nmt-to");
        if (inp) oneInput = inp.value;
        triggerResolveOne(true);
        return;
      }

      var cpAddrB = t.closest("button[data-copy-addr]");
      if (cpAddrB) {
        var rawA = cpAddrB.getAttribute("data-copy-addr") || "";
        if (rawA && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(rawA).then(function () {
            cpAddrB.textContent = "✅ 已复制";
            setTimeout(function () { if (alive()) cpAddrB.textContent = "📋 复制"; }, 1600);
          }, function () {});
        }
        return;
      }

      var mpB = t.closest("#nmt-many-parse");
      if (mpB) {
        var ta = root.querySelector("#nmt-many-ta");
        if (ta) manyText = ta.value;
        parseManyInput();
        return;
      }

      var mfB = t.closest("#nmt-many-fill");
      if (mfB) {
        if (transferring) return;
        var sample = walletList.filter(function (x) { return !isItemLockedPrimary(x); }).slice(0, 5);
        if (!sample.length) { A.errTip("当前没有可填入的非主名域名", mfB); return; }
        manyText = sample.map(function (x) { return x.label + "." + x.t + ", 0x请替换为收款地址或域名"; }).join("\n");
        var ta2 = root.querySelector("#nmt-many-ta");
        if (ta2) { ta2.value = manyText; ta2.focus(); }
        resetManyParse();
        return;
      }

      var mcB = t.closest("#nmt-many-clear");
      if (mcB) {
        if (transferring) return;
        manyText = "";
        var ta3 = root.querySelector("#nmt-many-ta");
        if (ta3) ta3.value = "";
        resetManyParse();
        paintBody();
        return;
      }

      var dropBadB = t.closest("#nmt-many-dropbad");
      if (dropBadB) {
        if (transferring) return;
        manyRows = getValidManyRows();
        manyText = manyRows.map(function (r) { return r.domainRaw + ", " + (r.viaName || r.to); }).join("\n");
        invalidateConfirm();
        paintBody();
        return;
      }

      var delRowB = t.closest("button[data-del-row]");
      if (delRowB) {
        if (transferring) return;
        var idx = Number(delRowB.getAttribute("data-del-row"));
        if (idx >= 0 && idx < manyRows.length) {
          manyRows.splice(idx, 1);
          manyText = manyRows.map(function (r) { return r.domainRaw + ", " + (r.viaName || r.targetRaw || r.to || ""); }).join("\n");
          var taDel = root.querySelector("#nmt-many-ta");
          if (taDel) taDel.value = manyText;
          invalidateConfirm();
          paintManyTable();
          updateHeroAndSticky();
        }
        return;
      }

      var prepB = t.closest("#nmt-prepare");
      if (prepB) {
        if (transferring || prepB.disabled) return;
        confirmOpen = true;
        paintConfirm();
        return;
      }

      var cBack = t.closest("#nmt-cback, #nmt-cno");
      if (cBack) {
        if (transferring) return;
        invalidateConfirm();
        return;
      }

      var cGo = t.closest("#nmt-cgo");
      if (cGo) {
        if (transferring || !confirmSnap) return;
        executeBatchTransfer(confirmSnap);
        return;
      }
    };

    activeReload = function () {
      if (!alive() || transferring) return;
      var curA = String((A.nm && A.nm.account && A.nm.account()) || "").toLowerCase();
      if (curA && curA !== acct) loadWallet(curA);
      else if (curA && !walletList.length && !loadingWallet) loadWallet(curA);
      else updateHeroAndSticky();
    };

    // 首次挂载：若已静默认出或连接过钱包，自动拉取域名列表
    if (acct) {
      loadWallet(acct);
    } else if (A.wallets && A.wallets.silent) {
      paintBody();
      A.wallets.silent().then(function (sa) {
        if (!alive() || acct || !sa) return;
        loadWallet(String(sa).toLowerCase());
      }, function () {});
    } else {
      paintBody();
    }
  }

  function refresh() {
    if (activeReload) activeReload();
  }

  A.namesTransfer = {
    mount: mount,
    refresh: refresh,
    CONTRACT: BATCH_TRANSFER
  };
})();
