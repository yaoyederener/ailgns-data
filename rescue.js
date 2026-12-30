// 🛡️ 被盗资产抢回后台 #/rescue/admin（仅站长口令可访问；绝不触碰私钥/助记词，所有链上控制均由老板钱包亲自弹窗签名）
(function () {
  "use strict";
  var A = window.AIL;
  var CHAIN_ID_HEX = "0x1a3a";
  var RPC_LIST = ["https://rpc.anubispace.org", "https://rpc4.anubispace.org", "https://rpc2.anubispace.org", "https://rpc3.anubispace.org", "https://rpc.ailgns.dev"];
  var OWNER_DEFAULT = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
  var DAI_ADDR = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  // Pinned audited V4/V5 Vault addresses (prevents spoofed OWNER() contract redirect)
  var PINNED_V4_VAULTS = {
    "0xd6e4e6f7ef0a8e95ac20158f8cb3988e9b0b340a": true,
    "0xd7012593add930e395e61cc40b21c0e3496b045c": true
  };
  var MAX_GAS_PRICE_WEI = BigInt("200000000000"); // 200 gwei hard safety cap
  var MIN_GAS_PRICE_WEI = BigInt("18000000000");  // 18 gwei floor (> Anubis 12 gwei)
  var SEL = {
    TRANSFER: "0xa9059cbb",
    WITHDRAW_ALL: "0x853828b6",
    SET_RES: "0xf6cd84ad",
    SET_ACT_P: "0xf4a18958",
    SET_OTC_P: "0x96389471",
    ACT_PAUSED: "0x827a3dd4",
    OTC_PAUSED: "0xe03b8bea",
    V4_OWNER: "0x117803e3"
  };
  var STATUS_META = {
    running: { label: "进行中", cls: "ok" },
    deployed: { label: "已部署", cls: "neutral" },
    pending_audit: { label: "待审核", cls: "warn" },
    paused: { label: "已暂停", cls: "warn" },
    completed: { label: "已结案", cls: "neutral" }
  };

  var S = {
    cases: [],
    leads: [],
    leadsPage: { totalPending: 0, pendingVictims: 0, totalAll: 0, hasMore: false, nextOffset: null, sort: "est" },
    leadsSort: "est",
    leadsOffset: 0,
    leadBusy: {},
    rescueWallets: null,
    prices: null,
    owner: OWNER_DEFAULT,
    filter: "all",
    expanded: { "RSQ-001": true, "RSQ-001-V4": true },
    form: { victim: "", client: "", ticket: "", splitClientBps: 7000 },
    inputs: {},
    diag: null,
    diagSnap: null,
    diagReqId: "",
    diagBusy: false,
    diagErr: "",
    provider: null,
    acct: "",
    walletGen: 0,
    txBusy: false,
    wallets: [],
    logs: [],
    loaded: false,
    authed: false,
    authKey: "",
    authGen: 0,
    renderId: 0,
    loadSeq: 0,
    caseSeq: {},
    diagSeq: 0,
    aiDiagBusy: {},
    aiDiagErr: {},
    aiDiagSeq: {},
    evOpen: {},
    evFilter: {},
    evShowAll: {}
  };

  // Scope quiet admin chrome strictly while on #/rescue* routes
  function syncBodyClass() {
    var h = location.hash || "";
    var on = /^#\/rescue(\/|\?|$)/.test(h);
    if (document.body) {
      if (on) document.body.classList.add("is-rescue-adm");
      else document.body.classList.remove("is-rescue-adm");
    }
  }
  if (typeof window !== "undefined") {
    window.addEventListener("hashchange", syncBodyClass);
    window.addEventListener("storage", function (ev) {
      if (!ev || ev.key === "fbKey" || ev.key === null) {
        if (key() !== S.authKey) clearSensitiveState("管理口令在另一标签页已变更，");
      }
    });
    window.addEventListener("eip6963:announceProvider", function (ev) {
      var d = ev && ev.detail;
      if (!d || !d.provider || !d.info) return;
      for (var i = 0; i < S.wallets.length; i++) {
        if (S.wallets[i].info.uuid === d.info.uuid) return;
      }
      S.wallets.push(d);
      var box = document.getElementById("rsq-wallet-choices");
      if (box) renderWalletChoices(box);
    });
    try { window.dispatchEvent(new Event("eip6963:requestProvider")); } catch (e) {}
  }

  function key() { try { return localStorage.getItem("fbKey") || ""; } catch (e) { return ""; } }

  function clearSensitiveState(msg) {
    S.authed = false;
    S.authKey = "";
    S.authGen++;
    S.loaded = false;
    S.cases = [];
    S.leads = [];
    S.leadsPage = { totalPending: 0, pendingVictims: 0, totalAll: 0, hasMore: false, nextOffset: null, sort: "est" };
    S.leadsSort = "est";
    S.leadsOffset = 0;
    S.leadBusy = {};
    S.rescueWallets = null;
    S.prices = null;
    S.form = { victim: "", client: "", ticket: "", splitClientBps: 7000 };
    S.inputs = {};
    S.diag = null;
    S.diagSnap = null;
    S.diagReqId = "";
    S.diagBusy = false;
    S.diagErr = "";
    S.logs = [];
    S.loadSeq++;
    S.diagSeq++;
    S.caseSeq = {};
    S.aiDiagBusy = {};
    S.aiDiagErr = {};
    S.aiDiagSeq = {};
    S.evOpen = {};
    S.evFilter = {};
    S.evShowAll = {};
    if (A.app && A.isCurrent(S.renderId)) {
      var note = msg || "管理会话已失效，";
      A.app.innerHTML = '<main class="tea-rescue" data-nolang="1"><section class="card"><h1>被盗资产抢回控制台</h1><p class="note down">' + esc(note) + ' 请重新前往 <a href="#/feedback/admin">工单后台</a> 验证管理口令。</p></section></main>';
    }
  }
  function esc(s) {
    return String(s === undefined || s === null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function shortAddr(a) {
    a = String(a || "");
    return a.length >= 16 ? a.slice(0, 6) + "…" + a.slice(-4) : a;
  }
  function fmtN(v, dp) {
    if (v === null || v === undefined) return "—";
    var n = Number(v);
    if (!isFinite(n)) return "—";
    return n.toLocaleString("en-US", { minimumFractionDigits: dp || 0, maximumFractionDigits: dp === undefined ? 2 : dp });
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    if (!sec) return "已可解锁";
    var d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    return (d ? d + "天 " : "") + (h ? h + "时 " : "") + m + "分";
  }
  function fmtAgo(ms) {
    if (!ms) return "暂无上报";
    var sec = Math.max(0, Math.floor((Date.now() - Number(ms)) / 1000));
    if (sec < 60) return sec + " 秒前";
    if (sec < 3600) return Math.floor(sec / 60) + " 分钟前";
    if (sec < 86400) return Math.floor(sec / 3600) + " 小时前";
    return Math.floor(sec / 86400) + " 天前";
  }
  function fmtClockShort(ms) {
    if (!ms) return "—";
    var d = new Date(Number(ms));
    if (!isFinite(d.getTime())) return "—";
    var p = function (n) { return n < 10 ? "0" + n : String(n); };
    return p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function fmtTokParts(m) {
    if (!m || typeof m !== "object") return [];
    var order = ["AILGNS", "LGNS", "GLGNS", "DAI", "SWEETS", "SLGNS"];
    var parts = [];
    for (var i = 0; i < order.length; i++) {
      var sym = order[i];
      var v = Number(m[sym] || 0);
      if (!isFinite(v) || v <= 0) continue;
      var dp = (sym === "AILGNS" || sym === "GLGNS") ? 4 : 2;
      var lbl = sym === "AILGNS" ? "AiLGNS" : (sym === "GLGNS" ? "gLGNS" : sym);
      parts.push(v.toFixed(dp).replace(/\.?0+$/, "") + " " + lbl);
    }
    return parts;
  }
  function fmtTokLine(m) {
    var parts = fmtTokParts(m);
    return parts.length ? parts.join(" + ") : "0";
  }
  function renderTokChips(m, zeroLabel) {
    var parts = fmtTokParts(m);
    if (!parts.length) return '<span class="tea-tok-chip is-empty">' + esc(zeroLabel || "0") + "</span>";
    return parts.map(function (p) { return '<span class="tea-tok-chip">' + esc(p) + "</span>"; }).join("");
  }
  function fmtStaleDur(ms) {
    if (!ms) return "";
    var sec = Math.max(0, Math.floor((Date.now() - Number(ms)) / 1000));
    if (sec < 3600) return Math.max(1, Math.floor(sec / 60)) + " 分钟";
    if (sec < 86400 * 2) return Math.floor(sec / 3600) + " 小时";
    return Math.floor(sec / 86400) + " 天";
  }
  function isCaseSvcDown(c) {
    if (!c || c.status !== "running") return false;
    var tele = c.telemetry || null;
    if (!tele || !tele.reportedAt) return false;
    var age = Math.max(0, Math.floor((Date.now() - Number(tele.reportedAt)) / 1000));
    return !tele.serviceActive || age > 600 || !!tele.haltReason;
  }
  function aiDiagMatchesCase(diag, caseVer) {
    if (!diag || typeof diag !== "object") return false;
    return Number(diag.sourceVersion || 0) === Number(caseVer || 1);
  }
  function outcomeBadgeMeta(c) {
    var oc = c && c.outcome ? c.outcome : null;
    if (!oc || oc.verdict === "unavailable") {
      return { short: "战绩同步中", cls: "neutral", headline: "链上战绩同步中" };
    }
    if (oc.verdict === "won_active") {
      return { short: "✓ 已抢回", cls: "ok", headline: "✓ 已抢回成功" };
    }
    if (oc.verdict === "won_with_leak") {
      var leakN = Number(oc.recentLoss24hCount) || 0;
      return {
        short: leakN > 0 ? "⚠ 曾抢回·近24h漏抢" + leakN + "笔" : "⚠ 曾抢回·守护失联",
        cls: "warn",
        headline: oc.verdictLabel || (leakN > 0 ? "部分抢回 · 近24小时漏抢 " + leakN + " 笔" : "曾抢回成功 · 守护已失联")
      };
    }
    if (oc.verdict === "partial") {
      return { short: "⚠ 战绩不完整", cls: "warn", headline: oc.verdictLabel || "战绩不完整（历史扫描截断）" };
    }
    if (oc.verdict === "lost") {
      return { short: "✗ 未抢回", cls: "bad", headline: oc.verdictLabel || "✗ 未抢成功（被黑客抢走）" };
    }
    return { short: "待抢回", cls: "neutral", headline: "待抢回（尚未发生链上交锋）" };
  }
  function isAiDiagNewer(cand, base) {
    if (!cand) return false;
    if (!base) return true;
    var cv = Number(cand.sourceVersion || 0), bv = Number(base.sourceVersion || 0);
    if (cv !== bv) return cv > bv;
    var cs = Number(cand.reqSeq || 0), bs = Number(base.reqSeq || 0);
    if (cs !== bs) return cs > bs;
    var ct = Number(cand.snapshotAt || cand.generatedAt || 0), bt = Number(base.snapshotAt || base.generatedAt || 0);
    return ct >= bt;
  }
  function padAddr(a) { return String(a || "").toLowerCase().replace(/^0x/, "").padStart(64, "0"); }
  function padU256(biVal) {
    var b = BigInt(biVal);
    var maxU = (BigInt(1) << BigInt(256)) - BigInt(1);
    if (b < BigInt(0) || b > maxU) throw new Error("参数超出 uint256 安全范围");
    return b.toString(16).padStart(64, "0");
  }
  function parseUnits(str, dec) {
    var clean = String(str || "").trim();
    if (!/^\d+(\.\d+)?$/.test(clean)) throw new Error("请输入合法正数金额");
    var parts = clean.split(".");
    if (parts[1] && parts[1].length > dec) throw new Error("小数位数超过上限（最多 " + dec + " 位）");
    if (Number(parts[0]) > 1e12) throw new Error("金额超出单笔安全上限");
    var fPart = ((parts[1] || "") + "0".repeat(dec)).slice(0, dec);
    var base = BigInt(1);
    for (var k = 0; k < dec; k++) base = base * BigInt(10);
    return BigInt(parts[0]) * base + BigInt(fPart || "0");
  }
  function randReqId() {
    return "rq" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function addLog(msg, txHash) {
    if (!S.authed || !key() || key() !== S.authKey) return;
    var ts = new Date().toTimeString().slice(0, 8);
    S.logs.unshift({ ts: ts, msg: msg, tx: txHash || "" });
    if (S.logs.length > 25) S.logs.length = 25;
    var box = document.getElementById("rsq-op-log");
    if (box) box.innerHTML = renderLogItems();
  }

  function renderLogItems() {
    if (!S.logs.length) return '<div class="rsq-log-empty">等待操作：连接老板钱包 0xEdb9…1e6 后即可直接管理 V4 金库。</div>';
    return S.logs.map(function (it) {
      var txHtml = it.tx ? ' <a class="rsq-tx-link" href="#/scan/tx/' + esc(it.tx) + '">查看交易 ' + esc(it.tx.slice(0, 10)) + "…</a>" : "";
      return '<div class="rsq-log-line"><span class="rsq-log-ts">[' + esc(it.ts) + "]</span> " + esc(it.msg) + txHtml + "</div>";
    }).join("");
  }

  function rpcCall(method, params) {
    var idx = 0, lastRpcErr = "";
    function next() {
      if (idx >= RPC_LIST.length) {
        return Promise.reject(new Error(lastRpcErr ? ("链上预检失败：" + lastRpcErr) : "Anubis RPC 节点均不可用"));
      }
      var url = RPC_LIST[idx++];
      return fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (j && !j.error && j.result !== undefined) return j.result;
        if (j && j.error && j.error.message) lastRpcErr = String(j.error.message);
        return next();
      }).catch(next);
    }
    return next();
  }

  function ensureAnubis(p) {
    return p.request({ method: "eth_chainId" }).then(function (cid) {
      if (String(cid || "").toLowerCase() === CHAIN_ID_HEX) { var w = window.AIL && window.AIL.wallets; return w && w.sayNet ? w.sayNet(p) : undefined; } // 欧易：先说明用的是 Anubis，免得弹「网络是否正确」
      return p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_ID_HEX }] }).catch(function (e) {
        var msg = String((e && e.message) || "");
        if ((e && e.code === 4902) || msg.indexOf("4902") >= 0 || msg.indexOf("Unrecognized") >= 0) {
          return p.request({
            method: "wallet_addEthereumChain",
            params: [{
              chainId: CHAIN_ID_HEX,
              chainName: "Anubis Mainnet",
              nativeCurrency: { name: "DAI", symbol: "DAI", decimals: 18 },
              rpcUrls: ["https://rpc2.anubispace.org", "https://rpc3.anubispace.org"],
              blockExplorerUrls: ["https://ailgns.dev/#/scan"]
            }]
          }).then(function () {
            return p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_ID_HEX }] }).catch(function () {});
          });
        }
        throw e;
      });
    }).then(function () {
      return p.request({ method: "eth_chainId" }).then(function (finalCid) {
        if (String(finalCid || "").toLowerCase() !== CHAIN_ID_HEX) {
          throw new Error("钱包未切换到 Anubis 主网 (6714)");
        }
      });
    });
  }

  function bindProviderListeners(p) {
    if (!p || typeof p.on !== "function" || p.__rsqBound) return;
    p.__rsqBound = true;
    p.on("accountsChanged", function (accts) {
      S.walletGen++;
      S.acct = accts && accts[0] ? String(accts[0]).toLowerCase() : "";
      if (A.isCurrent(S.renderId)) paint();
    });
    p.on("chainChanged", function () {
      S.walletGen++;
      if (A.isCurrent(S.renderId)) paint();
    });
  }

  function connectWallet(chosenProvider, label) {
    var p = chosenProvider || (S.wallets[0] && S.wallets[0].provider) || window.ethereum;
    if (!p) {
      addLog("未检测到浏览器钱包（OKX / MetaMask / TP），请在装有钱包的环境打开本页");
      return Promise.resolve(false);
    }
    var rid = S.renderId;
    return p.request({ method: "eth_requestAccounts" }).then(function (accts) {
      var a = accts && accts[0] ? String(accts[0]).toLowerCase() : "";
      if (!a) throw new Error("未授权账户");
      return ensureAnubis(p).then(function () {
        S.walletGen++;
        S.provider = p;
        S.acct = a;
        bindProviderListeners(p);
        var ok = a === String(S.owner || OWNER_DEFAULT).toLowerCase();
        addLog("已连接 " + (label || "浏览器钱包") + "：" + shortAddr(a) + (ok ? "（匹配老板 OWNER）" : "（⚠️ 非老板钱包，仅只读）"));
        if (A.isCurrent(rid)) paint();
        return true;
      });
    }).catch(function (e) {
      addLog("连接钱包失败：" + String((e && e.message) || e));
      return false;
    });
  }

  function waitReceipt(txHash, label, rid) {
    var tries = 0;
    function poll() {
      tries++;
      rpcCall("eth_getTransactionReceipt", [txHash]).then(function (rc) {
        if (rc) {
          var ok = String(rc.status || "").toLowerCase() === "0x1";
          addLog(ok ? "🎉 「" + label + "」链上已确认成功！" : "❌ 「" + label + "」链上执行失败（回滚）！", txHash);
          if (A.isCurrent(rid)) loadData(rid, true);
          return;
        }
        if (tries < 15) setTimeout(poll, 2500);
      }).catch(function () {
        if (tries < 15) setTimeout(poll, 2500);
      });
    }
    setTimeout(poll, 3000);
  }

  // Re-fetch fresh case record right before signing so stale/rebound/completed vault can NEVER receive funds!
  function verifyCaseFresh(cid, expectVault, expectVer, allowCompletedWithdraw) {
    var k = key();
    if (!k || k !== S.authKey) {
      clearSensitiveState("管理会话已失效，");
      return Promise.reject(new Error("管理会话已失效，请重新验证口令"));
    }
    return fetch("/api/rescue?caseId=" + encodeURIComponent(cid) + "&live=0", { headers: { "x-key": k } })
      .then(function (r) {
        if (r.status === 401 || r.status === 403) {
          clearSensitiveState("管理口令已失效，");
          throw new Error("管理口令已失效，已中止签名");
        }
        return r.json();
      })
      .then(function (j) {
        if (!j || !j.ok || !j.item) throw new Error("无法复核案件最新状态，已中止");
        if (j.item.status === "completed" && !allowCompletedWithdraw) {
          throw new Error("该案件已结案，禁止发起链上操作（仅允许老板提回金库残留资产）！");
        }
        if (String(j.item.vault || "").toLowerCase() !== String(expectVault || "").toLowerCase()) {
          throw new Error("案件绑定的金库地址已变更，请刷新后核对！");
        }
        if (Number(j.item.version || 1) !== Number(expectVer || 1)) {
          throw new Error("案件版本已变更（v" + j.item.version + "），请刷新页面后再操作！");
        }
        return j.item;
      });
  }

  // Synchronous mutex + frozen wallet context + pre-sign case version/vault/OWNER verification + receipt polling
  function sendOwnerTx(opts) {
    if (S.txBusy) {
      addLog("⏳ 上一笔签名尚在处理中，请稍候…");
      return Promise.resolve();
    }
    S.txBusy = true; // Set synchronously BEFORE any async await (kills double-click race!)
    var label = opts.label, to = opts.to, data = opts.data;
    var reqOwner = String(opts.expectedOwner || S.owner || OWNER_DEFAULT).toLowerCase();
    var rid = S.renderId, aGen = S.authGen;
    var conn = (S.provider && S.acct) ? Promise.resolve(true) : connectWallet();

    return conn.then(function (ok) {
      if (!ok || !S.provider || !S.acct) throw new Error("钱包未连接");
      if (aGen !== S.authGen || !S.authed) throw new Error("管理会话已失效，已取消签名");
      var p = S.provider, from = S.acct.toLowerCase(), gen = S.walletGen;
      if (from !== reqOwner) throw new Error("当前钱包 " + shortAddr(from) + " 不是老板钱包 " + shortAddr(reqOwner));

      if (opts.vaultAddr && !PINNED_V4_VAULTS[String(opts.vaultAddr).toLowerCase()]) {
        throw new Error("目标金库不在前端已审计白名单内，已强制拦截！新金库部署后请先登记白名单");
      }

      var allowDoneW = Boolean(opts.allowCompletedWithdraw && data === SEL.WITHDRAW_ALL && opts.vaultAddr && String(to || "").toLowerCase() === String(opts.vaultAddr).toLowerCase());
      var freshP = opts.caseId ? verifyCaseFresh(opts.caseId, opts.vaultAddr, opts.caseVersion, allowDoneW) : Promise.resolve(null);
      return freshP.then(function () {
        if (!opts.vaultAddr) return;
        return rpcCall("eth_call", [{ to: opts.vaultAddr, data: SEL.V4_OWNER }, "latest"]).then(function (hex) {
          if (!hex || hex.length < 66) throw new Error("无法校验金库合约 OWNER()，已中止");
          var onChainOwner = ("0x" + hex.slice(-40)).toLowerCase();
          if (onChainOwner !== reqOwner) throw new Error("链上金库 OWNER(" + shortAddr(onChainOwner) + ") 与老板钱包不符，已中止！");
        });
      }).then(function () {
        if (opts.toggleSel === undefined) return;
        return rpcCall("eth_call", [{ to: opts.vaultAddr, data: opts.toggleSel }, "latest"]).then(function (hex) {
          if (!hex || hex.length < 66) throw new Error("无法读取链上当前开关状态，已中止");
          var curPaused = BigInt(hex) !== BigInt(0);
          if (curPaused === opts.targetPaused) {
            if (A.isCurrent(rid)) refreshOneCase(opts.caseId);
            throw new Error("链上已处于「" + (curPaused ? "已暂停" : "运行中") + "」状态，无需重复签名");
          }
        });
      }).then(function () {
        return ensureAnubis(p);
      }).then(function () {
        if (gen !== S.walletGen || aGen !== S.authGen || !S.authed) throw new Error("会话或钱包状态已变更，已取消");
        return Promise.all([
          rpcCall("eth_estimateGas", [{ from: from, to: to, data: data }]),
          rpcCall("eth_gasPrice", [])
        ]);
      }).then(function (estRes) {
        if (gen !== S.walletGen || aGen !== S.authGen || !S.authed) throw new Error("会话或钱包状态已变更，已取消发送");
        var est = (BigInt(estRes[0]) * BigInt(130)) / BigInt(100);
        var minGas = BigInt(80000);
        var gasHex = "0x" + (est > minGas ? est : minGas).toString(16);
        var gp = BigInt(estRes[1]);
        var targetGp = gp > MIN_GAS_PRICE_WEI ? (gp * BigInt(120)) / BigInt(100) : MIN_GAS_PRICE_WEI;
        if (targetGp > MAX_GAS_PRICE_WEI) targetGp = MAX_GAS_PRICE_WEI;
        var gasPriceHex = "0x" + targetGp.toString(16);

        return Promise.all([
          p.request({ method: "eth_chainId" }),
          p.request({ method: "eth_accounts" }),
          opts.caseId ? verifyCaseFresh(opts.caseId, opts.vaultAddr, opts.caseVersion, allowDoneW) : Promise.resolve(null)
        ]).then(function (chk) {
          if (gen !== S.walletGen || aGen !== S.authGen || !S.authed) throw new Error("会话或钱包状态已变更，已取消发送");
          if (String(chk[0] || "").toLowerCase() !== CHAIN_ID_HEX) throw new Error("当前网络不是 Anubis 主网 (6714)");
          var liveAcct = chk[1] && chk[1][0] ? String(chk[1][0]).toLowerCase() : "";
          if (liveAcct !== from || liveAcct !== reqOwner) throw new Error("当前活跃账户已切换，不是老板钱包");
          addLog("⏳ 发起「" + label + "」，请在钱包弹窗确认签名…");
          return p.request({
            method: "eth_sendTransaction",
            params: [{ from: from, to: to, data: data, gas: gasHex, gasPrice: gasPriceHex, chainId: CHAIN_ID_HEX }]
          });
        });
      }).then(function (txHash) {
        addLog("📤 「" + label + "」已广播，等待链上确认…", txHash);
        waitReceipt(txHash, label, rid);
      });
    }).catch(function (e) {
      addLog("❌ 「" + label + "」：" + String((e && e.message) || e).slice(0, 150));
    }).finally(function () {
      S.txBusy = false;
    });
  }

  function renderWalletChoices(box) {
    if (!box) return;
    if (S.wallets.length <= 1) { box.innerHTML = ""; return; }
    box.innerHTML = S.wallets.map(function (w, i) {
      return '<button type="button" class="ghost rsq-btn-sm" data-widx="' + i + '">切换 ' + esc(w.info.name) + "</button>";
    }).join("");
    box.querySelectorAll("[data-widx]").forEach(function (b) {
      b.addEventListener("click", function () {
        var d = S.wallets[Number(b.getAttribute("data-widx"))];
        if (d) connectWallet(d.provider, d.info.name);
      });
    });
  }

  function apiPost(payload) {
    var k = key();
    if (!k || (S.authed && k !== S.authKey)) {
      clearSensitiveState("管理会话已变更或失效，");
      return Promise.resolve({ ok: false, error: "口令未验证" });
    }
    var aGen = S.authGen;
    return fetch("/api/rescue", {
      method: "POST",
      headers: { "content-type": "application/json", "x-key": k },
      body: JSON.stringify(payload)
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) {
        clearSensitiveState("管理口令已失效，");
        return { ok: false, error: "口令不对" };
      }
      if (aGen !== S.authGen || key() !== k) return { ok: false, error: "会话已过期" };
      return r.json();
    });
  }

  // Monotonic merge helper: compare version/updatedAt, reuse liveVault/outcome/ruleDiag ONLY when addresses & status match, and ONLY accept aiDiag whose sourceVersion strictly matches target case version
  function mergeOne(oldC, newC) {
    if (!oldC) {
      if (newC && newC.aiDiag && !aiDiagMatchesCase(newC.aiDiag, newC.version)) {
        return Object.assign({}, newC, { aiDiag: null });
      }
      return newC;
    }
    var oldVer = Number(oldC.version || 1), newVer = Number(newC.version || 1);
    var oldUp = Number(oldC.updatedAt || 0), newUp = Number(newC.updatedAt || 0);
    var oldTeleAt = (oldC.telemetry && Number(oldC.telemetry.reportedAt || 0)) || 0;
    var newTeleAt = (newC.telemetry && Number(newC.telemetry.reportedAt || 0)) || 0;
    var bestTele = oldTeleAt > newTeleAt ? oldC.telemetry : (newC.telemetry || oldC.telemetry || null);
    if (newVer < oldVer || (newVer === oldVer && newUp < oldUp)) {
      var oldValidAi = aiDiagMatchesCase(oldC.aiDiag, oldVer) ? oldC.aiDiag : null;
      var newValidAiOld = aiDiagMatchesCase(newC.aiDiag, oldVer) ? newC.aiDiag : null;
      var bestOldAi = isAiDiagNewer(newValidAiOld, oldValidAi) ? newValidAiOld : oldValidAi;
      if (bestTele === oldC.telemetry && bestOldAi === oldC.aiDiag) return oldC;
      return Object.assign({}, oldC, { telemetry: bestTele, aiDiag: bestOldAi });
    }
    var oldAiForNew = aiDiagMatchesCase(oldC.aiDiag, newVer) ? oldC.aiDiag : null;
    var newAiForNew = aiDiagMatchesCase(newC.aiDiag, newVer) ? newC.aiDiag : null;
    var bestAi = isAiDiagNewer(newAiForNew, oldAiForNew) ? newAiForNew : oldAiForNew;
    var sameAddrs = String(oldC.vault || "") === String(newC.vault || "") &&
      String(oldC.sponsor || "") === String(newC.sponsor || "") &&
      String(oldC.owner || "") === String(newC.owner || "");
    var sameContext = sameAddrs &&
      String(oldC.victim || "") === String(newC.victim || "") &&
      String(oldC.client || "") === String(newC.client || "") &&
      String(oldC.executor || "") === String(newC.executor || "") &&
      String(oldC.status || "") === String(newC.status || "");
    var oldFv = (oldC.liveVault && !oldC.liveVault.error && Number(oldC.liveVault.fetchedAt || 0)) || 0;
    var newFv = (newC.liveVault && !newC.liveVault.error && Number(newC.liveVault.fetchedAt || 0)) || 0;
    var bestLv = (sameAddrs && oldFv > newFv && oldC.liveVault && !oldC.liveVault.error)
      ? oldC.liveVault
      : ((newC.liveVault && !newC.liveVault.error) ? newC.liveVault : (sameAddrs && oldC.liveVault ? oldC.liveVault : newC.liveVault));
    var oldOcValid = oldC.outcome && oldC.outcome.verdict !== "unavailable";
    var newOcValid = newC.outcome && newC.outcome.verdict !== "unavailable";
    var oldOcAt = (oldOcValid && Number(oldC.outcome.fetchedAt || 0)) || 0;
    var newOcAt = (newOcValid && Number(newC.outcome.fetchedAt || 0)) || 0;
    var bestOc = (sameContext && oldOcValid && (!newOcValid || oldOcAt > newOcAt))
      ? oldC.outcome
      : (newC.outcome || (sameContext ? oldC.outcome : null));
    var oldRdAt = (oldC.ruleDiag && Number(oldC.ruleDiag.generatedAt || 0)) || 0;
    var newRdAt = (newC.ruleDiag && Number(newC.ruleDiag.generatedAt || 0)) || 0;
    var bestRd = (sameContext && oldRdAt > newRdAt && oldC.ruleDiag) ? oldC.ruleDiag : (newC.ruleDiag || (sameContext ? oldC.ruleDiag : null));
    return Object.assign({}, newC, { liveVault: bestLv, telemetry: bestTele, outcome: bestOc, ruleDiag: bestRd, aiDiag: bestAi });
  }

  function mergeCaseItem(item) {
    if (!item || !item.id) return;
    var found = false;
    for (var i = 0; i < S.cases.length; i++) {
      if (S.cases[i].id === item.id) {
        S.cases[i] = mergeOne(S.cases[i], item);
        found = true;
        break;
      }
    }
    if (!found) S.cases.push(item);
  }

  function applyRescueWallets(rw, isFull) {
    if (rw && typeof rw === "object" && Array.isArray(rw.wallets) && rw.wallets.length) {
      var curAt = (S.rescueWallets && Number(S.rescueWallets.fetchedAt || 0)) || 0;
      var newAt = Number(rw.fetchedAt || 0);
      if (!S.rescueWallets || !newAt || newAt >= curAt) {
        S.rescueWallets = rw;
      }
      return;
    }
    if (isFull) S.rescueWallets = null;
  }

  function loadData(id, silent) {
    var k = key();
    if (!k) { clearSensitiveState("本页面仅限站长后台使用，"); return; }
    if (S.authKey && S.authKey !== k) clearSensitiveState();
    var seq = ++S.loadSeq;
    // Bump every caseSeq so any older in-flight refreshOneCase cannot overwrite this newer loadData!
    Object.keys(S.caseSeq).forEach(function (cid) { S.caseSeq[cid] = (S.caseSeq[cid] || 0) + 1; });
    if (!silent) {
      var st = document.getElementById("rsq-sync-state");
      if (st) st.textContent = "同步中…";
    }
    fetch("/api/rescue?live=1&leadsSort=" + encodeURIComponent(S.leadsSort || "est") + "&leadsOffset=" + Number(S.leadsOffset || 0), { headers: { "x-key": k } })
      .then(function (r) {
        if (r.status === 401 || r.status === 403) {
          clearSensitiveState("管理口令不对或已失效，");
          return null;
        }
        return r.json();
      })
      .then(function (j) {
        if (!j || !A.isCurrent(id) || seq !== S.loadSeq) return;
        if (j.error) {
          if (/口令/.test(String(j.error))) { clearSensitiveState(j.error + "，"); return; }
          A.app.innerHTML = '<main class="tea-rescue" data-nolang="1"><section class="card"><h1>🛡️ 被盗资产抢回</h1><p class="note down">' + esc(j.error) + "</p></section></main>";
          return;
        }
        if (key() !== k) { clearSensitiveState(); return; }
        var oldMap = {};
        S.cases.forEach(function (x) { if (x && x.id) oldMap[x.id] = x; });
        var incoming = Array.isArray(j.cases) ? j.cases : [];
        S.cases = incoming.map(function (c) { return mergeOne(oldMap[c.id], c); });
        S.leads = Array.isArray(j.leads) ? j.leads : [];
        if (j.leadsPage && typeof j.leadsPage === "object") S.leadsPage = j.leadsPage;
        applyRescueWallets(j.rescueWallets, true);
        S.prices = j.prices || null;
        S.owner = j.owner || OWNER_DEFAULT;
        S.authed = true;
        S.authKey = k;
        S.loaded = true;
        paint();
      })
      .catch(function () {
        if (!A.isCurrent(id) || seq !== S.loadSeq) return;
        var st = document.getElementById("rsq-sync-state");
        if (st) st.textContent = "读取失败，请点刷新";
      });
  }

  function refreshOneCase(cid) {
    var k = key(), id = S.renderId;
    if (!k || !cid || !S.authed || k !== S.authKey) return;
    var myLoadSeq = S.loadSeq;
    var cSeq = (S.caseSeq[cid] || 0) + 1;
    S.caseSeq[cid] = cSeq;
    fetch("/api/rescue?caseId=" + encodeURIComponent(cid), { headers: { "x-key": k } })
      .then(function (r) {
        if (r.status === 401 || r.status === 403) {
          clearSensitiveState("管理口令已失效，");
          return null;
        }
        return r.json();
      })
      .then(function (j) {
        if (!j || !A.isCurrent(id) || S.loadSeq !== myLoadSeq || S.caseSeq[cid] !== cSeq) return;
        if (!j.ok || !j.item || !S.authed || key() !== S.authKey) return;
        applyRescueWallets(j.rescueWallets, false);
        mergeCaseItem(j.item);
        paint();
      }).catch(function () {});
  }

  // Clean 1-row admin bar (replaces noisy 2-row 4-group block, keeps full A.adNav inside collapsible dropdown)
  function renderCompactAdminBar() {
    var fullNav = A.adNav ? A.adNav("rescue") : "";
    return '<div class="rsq-adbar">' +
      '<div class="rsq-adbar-links">' +
      '<span class="rsq-adbar-cur">🛡️ 被盗抢回</span>' +
      '<a href="#/partner" class="rsq-adbar-lnk">OTC总盘</a>' +
      '<a href="#/lpmatch/admin" class="rsq-adbar-lnk">LP拼车</a>' +
      '<a href="#/cnh/admin" class="rsq-adbar-lnk">CNY出金</a>' +
      '<a href="#/feedback/admin" class="rsq-adbar-lnk">工单</a>' +
      '<a href="#/admin" class="rsq-adbar-lnk">🧭 总控台</a>' +
      "</div>" +
      (fullNav ? '<details class="rsq-adbar-more"><summary>全部后台 ▾</summary><div class="rsq-adbar-drop">' + fullNav + "</div></details>" : "") +
      "</div>";
  }

  // Strict 2-column address row (minmax(0,1fr) 44px) with full 44x44px touch target copy button
  function accountRow(label, addr, subNote) {
    if (!addr) return '<div class="rsq-acct-row"><div class="rsq-acct-info"><span class="rsq-acct-k">' + esc(label) + '</span><span class="rsq-muted">未绑定</span></div></div>';
    return '<div class="rsq-acct-row">' +
      '<div class="rsq-acct-info">' +
      '<span class="rsq-acct-k">' + esc(label) + "</span>" +
      '<a class="rsq-mono-link" href="#/scan/address/' + esc(addr) + '" title="' + esc(addr) + '">' + esc(shortAddr(addr)) + "</a>" +
      (subNote ? '<span class="rsq-acct-sub">' + esc(subNote) + "</span>" : "") +
      "</div>" +
      '<button type="button" class="rsq-copy" data-copy="' + esc(addr) + '" aria-label="复制' + esc(label) + '">复制</button>' +
      "</div>";
  }

  function renderHeroHtml() {
    var running = S.cases.filter(function (c) { return c.status === "running"; });
    var primary = running[0] || S.cases[0] || null;
    var lv = primary && primary.liveVault && !primary.liveVault.error ? primary.liveVault : null;
    var tele = primary && primary.telemetry ? primary.telemetry : null;
    var dai = lv && lv.dai !== null ? lv.dai : null;
    var target = lv && lv.targetReserveDai ? lv.targetReserveDai : 250;
    var pct = dai !== null && target > 0 ? Math.min(100, Math.max(0, Math.round((dai / target) * 100))) : 0;
    var teleAge = tele && tele.reportedAt ? Math.max(0, Math.floor((Date.now() - Number(tele.reportedAt)) / 1000)) : null;
    var svcOk = !!(tele && tele.serviceActive && teleAge !== null && teleAge <= 240 && !tele.haltReason);
    var svcLost = !!(tele && (!tele.serviceActive || (teleAge !== null && teleAge > 600) || tele.haltReason));
    var svcCls = svcOk ? "rsq-ok" : (svcLost ? "rsq-bad" : "rsq-warn");
    var svcTxt = tele ? (svcOk ? "● 在线运行" : (svcLost ? "⛔ 守护失联" : "● 心跳延迟")) : "● 链上直读";

    return '<section class="card rsq-hero">' +
      '<div class="rsq-hero-main">' +
      '<div class="rsq-hero-eyebrow"><img class="rsq-chain-ic" src="icons/tokens/chain-anubis.png" alt="Anubis"><span>V4 永动金库周转余额 · ' + esc(primary ? primary.id : "暂无") + "</span></div>" +
      '<div class="tea-value">' + (dai !== null ? fmtN(dai, 2) + " <small>DAI</small>" : "—") + "</div>" +
      '<div class="rsq-res-meta"><span>储备线 ' + fmtN(target, 0) + " DAI</span><span>" + (dai !== null ? pct + "% 已就绪" : "同步中") + "</span></div>" +
      '<div class="tea-track"><div class="tea-fill" style="width:' + pct + '%"></div></div>' +
      "</div>" +
      '<div class="rsq-kpi"><div class="rsq-kpi-k">进行中案件</div><div class="rsq-kpi-v">' + running.length + " <small>/ " + S.cases.length + '</small></div><div class="rsq-kpi-s">多案独立自动化</div></div>' +
      '<div class="rsq-kpi"><div class="rsq-kpi-k">今日自动额度</div><div class="rsq-kpi-v">' + (lv ? fmtN(lv.dailyActDai, 1) : "—") + ' <small>/ 600</small></div><div class="rsq-kpi-s">OTC ' + (lv ? fmtN(lv.dailyOtcDai, 1) : "—") + " / 800 DAI</div></div>" +
      '<div class="rsq-kpi"><div class="rsq-kpi-k">服务与预言机</div><div class="rsq-kpi-v ' + svcCls + '">' + svcTxt + '</div><div class="rsq-kpi-s">TWAP ' + (lv && lv.twapReady !== null ? lv.twapReady : "—") + "/3 · Gas " + (lv ? fmtN(lv.sponsorDai, 2) : "—") + " DAI</div></div>" +
      "</section>";
  }

  function renderGasWalletsHtml() {
    var rw = S.rescueWallets;
    var list = rw && Array.isArray(rw.wallets) ? rw.wallets : [];
    if (!list.length) return "";
    var critList = list.filter(function (w) { return w && w.level === "critical"; });
    var warnList = list.filter(function (w) { return w && w.level === "warn"; });
    var okList = list.filter(function (w) { return w && w.level === "ok"; });
    var unkList = list.filter(function (w) { return !w || (w.level !== "critical" && w.level !== "warn" && w.level !== "ok"); });
    var needList = critList.concat(warnList);
    var fetchedAt = Number(rw && rw.fetchedAt || 0);
    var ageMs = fetchedAt > 0 ? Math.max(0, Date.now() - fetchedAt) : 0;
    var isStale = fetchedAt > 0 && ageMs > 300000;
    var ageTag = fetchedAt > 0 ? (" · " + fmtAgo(fetchedAt)) : "";
    var allFreshOk = okList.length === list.length && !unkList.length && !isStale;
    var sumCls = critList.length ? "bad" : (warnList.length ? "warn" : (allFreshOk ? "ok" : "neutral"));
    var sumTxt = critList.length
      ? ("🔴 " + critList.length + " 个急需充值" + (warnList.length ? (" · " + warnList.length + " 个建议补气") : "") + ageTag)
      : (warnList.length
        ? ("🟡 " + warnList.length + " 个建议补气" + ageTag)
        : (unkList.length
          ? ("⚪ " + unkList.length + "/" + list.length + " 余额待刷新" + ageTag)
          : (isStale
            ? ("⚪ 快照偏旧（" + fmtStaleDur(fetchedAt) + "前），请刷新")
            : ("🟢 " + okList.length + "/" + list.length + " 小号弹药充足" + ageTag))));

    var alertBanner = needList.length
      ? '<div class="rsq-gas-alert ' + (critList.length ? "is-bad" : "is-warn") + '">' +
        '<div class="rsq-gas-alert-hd">' + (critList.length ? "🚨 需要您立即充值" : "⚠️ 建议尽快补气") + "（共 " + needList.length + " 个防抢小号低于警戒线）</div>" +
        '<div class="rsq-gas-alert-list">' + needList.map(function (w) {
          var hasD = w.dai !== null && w.dai !== undefined && isFinite(Number(w.dai));
          return '<div class="rsq-gas-alert-row">' +
            '<div class="rsq-gas-alert-txt"><b>' + esc(w.label) + "</b>（" + esc(w.role) + "）当前仅余 <b>" + (hasD ? fmtN(w.dai, 2) + " DAI" : "—") + "</b> → " + esc(w.actionText) +
            ' <a class="rsq-mono-link" href="#/scan/address/' + esc(w.address) + '" title="' + esc(w.address) + '">' + esc(w.address) + "</a></div>" +
            '<button type="button" class="rsq-copy" data-copy="' + esc(w.address) + '">复制地址</button>' +
            "</div>";
        }).join("") + "</div></div>"
      : "";

    var cardsHtml = list.map(function (w) {
      var stCls = w.level === "critical" ? "bad" : (w.level === "warn" ? "warn" : (w.level === "ok" ? "ok" : "neutral"));
      var stLbl = w.level === "critical" ? "🔴 请立即充值" : (w.level === "warn" ? "🟡 建议补气" : (w.level === "ok" ? "🟢 充足" : "⚪ 待刷新"));
      var hasDai = w.dai !== null && w.dai !== undefined && isFinite(Number(w.dai));
      var daiNum = hasDai ? Number(w.dai) : null;
      var tgtNum = Number(w.targetDai || 0);
      var pct = (daiNum !== null && isFinite(tgtNum) && tgtNum > 0) ? Math.min(100, Math.max(0, Math.round((daiNum / tgtNum) * 100))) : 0;
      return '<div class="rsq-gas-item is-' + stCls + '">' +
        '<div class="rsq-gas-top">' +
        '<div class="rsq-gas-name"><span class="rsq-gas-grp">' + esc(w.group) + "</span><b>" + esc(w.label) + '</b><span class="rsq-gas-role">' + esc(w.role) + "</span></div>" +
        '<span class="rsq-status-txt ' + stCls + '">' + stLbl + "</span>" +
        "</div>" +
        '<div class="rsq-gas-bal-row">' +
        '<b class="rsq-gas-bal">' + (daiNum !== null ? fmtN(daiNum, 2) + " <small>DAI</small>" : "—") + "</b>" +
        '<span class="rsq-gas-thr">红线 &lt;' + fmtN(w.critDai, 0) + " · 建议 " + esc(w.targetText) + "</span>" +
        "</div>" +
        '<div class="rsq-gas-track"><div class="rsq-gas-fill is-' + stCls + '" style="width:' + pct + '%"></div></div>' +
        '<div class="rsq-gas-addr-row">' +
        '<a class="rsq-mono-link rsq-gas-addr" href="#/scan/address/' + esc(w.address) + '" title="' + esc(w.address) + '">' + esc(w.address) + "</a>" +
        '<button type="button" class="rsq-copy" data-copy="' + esc(w.address) + '" aria-label="复制' + esc(w.label) + '地址">复制</button>' +
        "</div>" +
        '<div class="rsq-gas-foot">' + esc(w.roleNote) + (w.level !== "ok" ? " · <b>" + esc(w.actionText) + "</b>" : "") + "</div>" +
        "</div>";
    }).join("");

    return '<section class="card rsq-gas-card">' +
      '<div class="rsq-sec-hd"><h2>⛽ 防抢 ' + list.length + ' 小号实时弹药与充值面板</h2><span class="rsq-status-txt ' + sumCls + '">' + esc(sumTxt) + "</span></div>" +
      alertBanner +
      '<div class="rsq-gas-grid">' + cardsHtml + "</div>" +
      "</section>";
  }

  function renderLeadsHtml() {
    var all = Array.isArray(S.leads) ? S.leads : [];
    var pending = all.filter(function (x) { return x && x.status === "pending"; });
    var lp = S.leadsPage || { totalPending: pending.length, pendingVictims: 0, hasMore: false, nextOffset: null };
    var previewLink = "https://ailgns.dev/rescue-check";
    var sortBar = '<button type="button" class="ghost rsq-btn-sm' + (S.leadsSort === "est" ? " is-on" : "") + '" data-leads-sort="est">按估值</button>' +
      '<button type="button" class="ghost rsq-btn-sm' + (S.leadsSort === "newest" ? " is-on" : "") + '" data-leads-sort="newest">按最新</button>';

    if (!pending.length && !lp.totalPending) {
      return '<section class="card rsq-leads-card is-empty">' +
        '<div class="rsq-sec-hd"><h2>📥 群体救援待审申请（0 条待审）</h2>' +
        '<div class="rsq-leads-hd-acts"><span class="rsq-muted">隐藏预览页：<code>/rescue-check</code></span>' +
        '<button type="button" class="rsq-copy" data-copy="' + esc(previewLink) + '">复制预览链接</button></div></div>' +
        "</section>";
    }
    var rows = pending.map(function (ld) {
      var busy = !!S.leadBusy[ld.id];
      var contested = !!ld.contested;
      var estTxt = ld.estDai !== null && ld.estDai !== undefined && isFinite(Number(ld.estDai))
        ? ("约 " + fmtN(ld.estDai, 2) + " DAI" + (ld.valuationPartial ? "（部分报价）" : ""))
        : "估值待复核";
      var ck = ld.codeKind === "MALICIOUS_7702" ? "☠️ 恶意 7702" : (ld.codeKind === "UNKNOWN_7702" ? "⚠️ 未知 7702" : (ld.codeKind === "EOA" ? "普通 EOA" : esc(ld.codeKind || "—")));
      var ckCls = ld.codeKind === "MALICIOUS_7702" ? "bad" : (ld.codeKind === "UNKNOWN_7702" ? "warn" : "neutral");
      return '<div class="rsq-lead-item' + (contested ? " is-contested" : "") + '">' +
        (contested
          ? '<div class="rsq-lead-warn">🚨 多方竞争认领：同一受害地址存在 ' + Number(ld.distinctSafeForVictim || 2) + ' 个不同收款地址申请！已锁定一键建档，请先人工核实原主并将冒领记录「忽略归档」。</div>'
          : "") +
        '<div class="rsq-lead-top">' +
          '<div class="rsq-lead-meta"><b>' + esc(ld.id) + '</b><span class="rsq-status-txt ' + ckCls + '">' + ck + '</span><span class="rsq-lead-est">' + esc(estTxt) + '</span><span class="rsq-muted">' + esc(fmtAgo(ld.createdAt)) + '</span></div>' +
          '<div class="rsq-lead-acts">' +
            '<button type="button" class="nm-go rsq-btn-sm" data-lead-fill="' + esc(ld.id) + '"' + (busy || contested ? " disabled" : "") + ' title="' + (contested ? "存在竞争申请，请先核实并忽略冒领记录" : "") + '">' + (contested ? "竞争锁定" : "一键填入建档") + '</button>' +
            '<button type="button" class="ghost rsq-btn-sm" data-lead-rej="' + esc(ld.id) + '"' + (busy ? " disabled" : "") + '>忽略归档</button>' +
          '</div>' +
        '</div>' +
        '<div class="rsq-lead-grid">' +
          '<div><span class="rsq-muted">被盗地址：</span><a class="rsq-mono-link" href="#/scan/address/' + esc(ld.victim) + '" title="' + esc(ld.victim) + '">' + esc(shortAddr(ld.victim)) + '</a></div>' +
          '<div><span class="rsq-muted">安全新地址：</span><a class="rsq-mono-link" href="#/scan/address/' + esc(ld.safeClient) + '" title="' + esc(ld.safeClient) + '">' + esc(shortAddr(ld.safeClient)) + '</a></div>' +
          '<div><span class="rsq-muted">联系方式：</span><b>' + esc(ld.contact) + '</b></div>' +
        '</div>' +
        (ld.note ? '<div class="rsq-lead-note">说明：' + esc(ld.note) + '</div>' : "") +
      '</div>';
    }).join("");

    var pagerHtml = (S.leadsOffset > 0 || lp.hasMore)
      ? '<div class="rsq-leads-pager">' +
          (S.leadsOffset > 0 ? '<button type="button" class="ghost rsq-btn-sm" data-leads-page="prev">← 上一页</button>' : "") +
          '<span class="rsq-muted">第 ' + (Math.floor(S.leadsOffset / 50) + 1) + ' 页 · 共 ' + Number(lp.totalPending || pending.length) + ' 条待审</span>' +
          (lp.hasMore ? '<button type="button" class="ghost rsq-btn-sm" data-leads-page="next">下一页 →</button>' : "") +
        '</div>'
      : "";

    return '<section class="card rsq-leads-card">' +
      '<div class="rsq-sec-hd"><h2>📥 群体救援待审申请（共 ' + Number(lp.totalPending || pending.length) + ' 条 · ' + Number(lp.pendingVictims || pending.length) + ' 户）</h2>' +
      '<div class="rsq-leads-hd-acts">' + sortBar + '<button type="button" class="rsq-copy" data-copy="' + esc(previewLink) + '">复制隐藏预览链接</button></div></div>' +
      '<div class="rsq-leads-list">' + (rows || '<p class="rsq-muted">本页暂无待审记录。</p>') + '</div>' +
      pagerHtml +
      "</section>";
  }

  function diagMatchesForm() {
    if (!S.diag || !S.diagSnap || S.diagBusy) return false;
    var curV = String(S.form.victim || "").trim().toLowerCase();
    var curC = String(S.form.client || "").trim().toLowerCase();
    return curV === S.diagSnap.victim && curC === S.diagSnap.client;
  }

  function renderDiagResultHtml() {
    var errBanner = S.diagErr ? '<div class="rsq-alert bad">' + esc(S.diagErr) + "</div>" : "";
    if (!S.diag || !diagMatchesForm()) return errBanner;
    var d = S.diag, c = d.code || {}, bl = d.blacklist || {}, tb = d.turbine || {}, og = d.origin || {}, sp = d.spot || {}, val = d.valuation || {};
    var riskCls = c.risk === "critical" ? "bad" : (c.risk === "warn" ? "warn" : "ok");
    var clientNote = "";
    var canCreate = !d.existingCaseId && !S.diagBusy;
    if (d.clientCheck) {
      clientNote = d.clientCheck.ok
        ? '<span class="rsq-status-txt ok">✓ 安全收款地址已核验（纯 EOA）</span>'
        : '<span class="rsq-status-txt bad">⛔ ' + esc(d.clientCheck.error || "安全地址不合规") + "</span>";
      if (!d.clientCheck.ok) canCreate = false;
    }
    var splitPct = Math.round((Number(S.form.splitClientBps) || 7000) / 100);
    var valNum = val.estTotalDai === null ? "报价暂不可用" : fmtN(val.estTotalDai, 2);
    var valUnit = val.estTotalDai === null ? "" : " DAI";
    var resTxt = val.recommendedReserveDai === null ? "待链上重新报价" : "建议初始周转储备 " + fmtN(val.recommendedReserveDai, 0) + " DAI";
    return errBanner + '<div class="rsq-diag-out">' +
      '<div class="rsq-diag-head">' +
      '<span class="rsq-status-txt ' + riskCls + '">' + esc(c.label || "未知") + "</span>" +
      '<span class="rsq-sep-dot">·</span>' +
      '<span class="rsq-status-txt ' + (bl.flagged ? "bad" : "neutral") + '">' + (bl.flagged ? "已入防盗名单" + (bl.ticketId ? " #" + esc(bl.ticketId) : "") : "未在黑名单") + "</span>" +
      (clientNote ? '<span class="rsq-sep-dot">·</span>' + clientNote : "") +
      (d.existingCaseId ? '<span class="rsq-sep-dot">·</span><span class="rsq-status-txt neutral">已在列表 ' + esc(d.existingCaseId) + "</span>" : "") +
      "</div>" +
      '<div class="rsq-diag-grid">' +
      '<div class="rsq-dg"><div class="rsq-dg-t">1 · 授权与委托</div>' +
      '<div class="rsq-dg-v">' + esc(c.kind) + (c.delegate ? ' · <a class="rsq-mono-link" href="#/scan/address/' + esc(c.delegate) + '">' + esc(shortAddr(c.delegate)) + "</a>" : "") + "</div>" +
      '<div class="rsq-dg-s">' + (bl.safeRefundTo ? "已登记安全地址：" + esc(shortAddr(bl.safeRefundTo)) : "建档须指定已核验的纯 EOA 安全新地址") + "</div></div>" +
      '<div class="rsq-dg"><div class="rsq-dg-t">2 · Helix 涡轮锁仓</div>' +
      '<div class="rsq-dg-v">可抢 ' + fmtN(tb.unlockedAil, 4) + " · 锁中 " + fmtN(tb.lockedAil, 4) + " AiLGNS</div>" +
      '<div class="rsq-dg-s">共扫描 ' + (tb.totalLocksScanned || 0) + (tb.locksTruncated ? "（链上共 " + tb.totalLocksOnChain + " 笔，已截断前 200）" : "") + " 笔 · " + (tb.nextUnlockLeftSec ? "最近解锁 " + fmtDur(tb.nextUnlockLeftSec) + "（" + fmtN(tb.nextUnlockAmt, 3) + "）" : "暂无待解锁倒计时") + "</div></div>" +
      '<div class="rsq-dg"><div class="rsq-dg-t">3 · 待激活与本金</div>' +
      '<div class="rsq-dg-v">待激活 ' + fmtN(tb.totalPendingActAil, 4) + " AiLGNS</div>" +
      '<div class="rsq-dg-s">预计激活所需本金：' + (tb.activateCostUnknown ? "报价暂超时" : fmtN(tb.activateCostDai, 2) + " DAI") + "（已领取 " + fmtN(tb.claimedAil, 3) + " + 待领 " + fmtN(tb.pendingVaultAil, 3) + "）</div></div>" +
      '<div class="rsq-dg"><div class="rsq-dg-t">4 · Origin 仓位与现货</div>' +
      '<div class="rsq-dg-v">A360 ' + (og.a360 === null ? "—" : og.a360) + " · B600 " + (og.b600 === null ? "—" : og.b600) + " · F_ACT " + (og.fAct === null ? "—" : og.fAct) + "</div>" +
      '<div class="rsq-dg-s">现货：' + fmtN(sp.DAI, 2) + " DAI · " + fmtN(sp.AILGNS, 4) + " Ai · " + fmtN(sp.LGNS, 1) + " LGNS · " + fmtN(sp.GLGNS, 4) + " gLGNS</div></div>" +
      "</div>" +
      '<div class="rsq-diag-foot">' +
      '<div class="rsq-val-gold"><span class="rsq-val-k">预计可追回净估值</span><div class="rsq-val-line"><b class="rsq-val-num">' + esc(valNum) + '</b><span class="rsq-val-unit">' + esc(valUnit) + '</span></div><span class="rsq-val-sub">' + esc(resTxt) + (val.partial ? "（部分链上读取不完整）" : "") + "</span></div>" +
      '<div class="rsq-diag-actions">' +
      (canCreate ? '<button type="button" class="nm-go rsq-btn-create" id="rsq-create-btn">➕ 建档入列（' + splitPct + "% 客户 / " + (100 - splitPct) + "% 平台）</button>" : "") +
      "</div></div></div>";
  }

  function renderOutcomeInner(c) {
    var oc = c && c.outcome ? c.outcome : null;
    var ob = outcomeBadgeMeta(c);
    var cPct = Math.round((c.splitClientBps || 7000) / 100), fPct = 100 - cPct;
    var unavailable = !oc || oc.verdict === "unavailable";
    var wins = !unavailable ? (Number(oc.winCount) || 0) : 0;
    var losses = !unavailable ? (Number(oc.lossCount) || 0) : 0;
    var total = wins + losses;
    var ratePct = !unavailable && oc.winRatePct !== null && oc.winRatePct !== undefined ? Number(oc.winRatePct) : null;
    var truncTag = (!unavailable && oc.truncated) ? " · 样本部分截断" : "";

    var statMid = unavailable
      ? '<span class="rsq-muted">' + esc((oc && oc.error) || "正在读取链上真实转账战绩…") + "</span>"
      : (total > 0
        ? '<span class="rsq-oc-stat">我方 <b>' + wins + "</b> 笔 · 黑客 <b>" + losses + "</b> 笔 · 胜率 <b>" + (ratePct !== null ? ratePct + "%" : "—") + '</b><span class="rsq-muted">（建档至今' + esc(truncTag) + "）</span></span>"
        : '<span class="rsq-muted">' + (oc.truncated ? "历史记录扫描截断，请刷新或在站内账本复核" : "建档至今暂无链上划转记录") + "</span>");

    var lastWinHtml = (!unavailable && oc.lastWinAt)
      ? '<span class="rsq-oc-last">最近抢回：' + (oc.lastWinTx ? '<a class="rsq-mono-link" href="#/scan/tx/' + esc(oc.lastWinTx) + '">' + esc(fmtAgo(oc.lastWinAt)) + "</a>" : esc(fmtAgo(oc.lastWinAt))) + "</span>"
      : '<span class="rsq-oc-last rsq-muted">最近抢回：—</span>';

    var rateTrackHtml = '<div class="tea-rate-track' + (losses > 0 ? " has-loss" : "") + '">' +
      (ratePct !== null ? '<div class="tea-rate-fill" style="width:' + Math.max(0, Math.min(100, ratePct)) + '%"></div>' : "") +
      "</div>";

    var cliMain = unavailable ? "—" : (oc.clientDaiVal !== null && oc.clientDaiVal !== undefined ? "约 " + fmtN(oc.clientDaiVal, 2) + " DAI" : fmtTokLine(oc.clientReceived));
    var pltMain = unavailable ? "—" : (oc.platformDaiVal !== null && oc.platformDaiVal !== undefined ? "约 " + fmtN(oc.platformDaiVal, 2) + " DAI" : fmtTokLine(oc.platformReceived));
    var hasLoss = !unavailable && losses > 0;
    var isTrunc = !unavailable && !!oc.truncated;
    var hakMain = unavailable ? "—" : (hasLoss
      ? (oc.hackerDaiVal !== null && oc.hackerDaiVal !== undefined ? "约 " + fmtN(oc.hackerDaiVal, 2) + " DAI" : fmtTokLine(oc.hackerTaken))
      : (isTrunc ? "损失未知（扫描截断）" : "0 DAI · 零损失"));

    var hakSub = unavailable ? "等待链上同步" : (hasLoss
      ? (oc.recentLoss24hCount > 0
        ? '<b class="rsq-oc-urgent">近 24 小时漏抢 ' + oc.recentLoss24hCount + " 笔" + (oc.hacker24hDaiVal !== null && oc.hacker24hDaiVal !== undefined ? "（约 " + fmtN(oc.hacker24hDaiVal, 2) + " DAI）" : "") + "</b> · 按当前链上价估值"
        : "近 24 小时零漏抢 · 历史累计 " + losses + " 笔")
      : (isTrunc ? "已扫描范围内未发现外流，但部分历史截断，请刷新核实" : "近 24 小时零漏抢 · 暂无黑客得手记录"));

    var kpiHtml = '<div class="tea-kpi">' +
      '<div class="tea-kpi-item is-win">' +
      '<div class="tea-kpi-top"><span class="tea-kpi-k"><i class="tea-dot ok"></i>客户安全地址实收</span><span class="tea-kpi-pct">约定分账 ' + cPct + "%</span></div>" +
      '<b class="tea-kpi-v is-hero-amt">' + esc(cliMain) + "</b>" +
      '<div class="tea-tok-list">' + (unavailable ? '<span class="tea-tok-chip is-empty">—</span>' : renderTokChips(oc.clientReceived, "暂无到账")) + "</div>" +
      '<span class="valuation-note">按当前链上实时价折算</span>' +
      '<span class="settlement-note">按约定 ' + cPct + "% 实时直达安全地址 · " + (c.client ? '<a class="rsq-mono-link" href="#/scan/address/' + esc(c.client) + '">' + esc(shortAddr(c.client)) + "</a>" : "未绑定") + "</span>" +
      "</div>" +
      '<div class="tea-kpi-item">' +
      '<div class="tea-kpi-top"><span class="tea-kpi-k"><i class="tea-dot brand"></i>平台 / V4 金库实收</span><span class="tea-kpi-pct">约定分账 ' + fPct + "%</span></div>" +
      '<b class="tea-kpi-v">' + esc(pltMain) + "</b>" +
      '<div class="tea-tok-list">' + (unavailable ? '<span class="tea-tok-chip is-empty">—</span>' : renderTokChips(oc.platformReceived, "暂无到账")) + "</div>" +
      '<span class="valuation-note">按当前链上实时价折算</span>' +
      '<span class="settlement-note">含约定 ' + fPct + "% 分成、V4 金库激活回流与历史归集（故总估值占比高于 " + fPct + "%）</span>" +
      "</div>" +
      '<div class="tea-kpi-item ' + (hasLoss ? "is-loss" : (isTrunc ? "is-warn-kpi" : "is-zero")) + '">' +
      '<div class="tea-kpi-top"><span class="tea-kpi-k"><i class="tea-dot ' + (hasLoss ? "bad" : (isTrunc ? "warn" : "ok")) + '"></i>黑客抢走损失</span><span class="tea-kpi-pct">' + (hasLoss ? "累计 " + losses + " 笔" : (isTrunc ? "待复核" : "0 笔")) + "</span></div>" +
      '<b class="tea-kpi-v">' + esc(hakMain) + "</b>" +
      '<div class="tea-tok-list">' + (unavailable ? '<span class="tea-tok-chip is-empty">—</span>' : (hasLoss ? renderTokChips(oc.hackerTaken, "0") : '<span class="tea-tok-chip is-empty">' + (isTrunc ? "已扫描范围未见外流" : "暂无外流") + "</span>")) + "</div>" +
      '<span class="valuation-note">按当前链上实时价折算（建档至今累计）</span>' +
      '<span class="settlement-note">' + hakSub + "</span>" +
      "</div>" +
      "</div>";

    var stObj = (!unavailable && oc.stats) ? oc.stats : null;
    var s24 = stObj && stObj.recent24h ? stObj.recent24h : null;
    var s7 = stObj && stObj.recent7d ? stObj.recent7d : null;
    var sAll = stObj && stObj.allTime ? stObj.allTime : null;

    var lastLossHtml = (!unavailable && oc.lastLossAt)
      ? (oc.lastLossTx ? '<a class="rsq-mono-link" href="#/scan/tx/' + esc(oc.lastLossTx) + '">' + esc(fmtAgo(oc.lastLossAt)) + "</a>" : esc(fmtAgo(oc.lastLossAt)))
      : "暂无";

    var s24Win = s24 ? (Number(s24.winCount) || 0) : (Number(oc && oc.recentWin24hCount) || 0);
    var s24Loss = s24 ? (Number(s24.lossCount) || 0) : (Number(oc && oc.recentLoss24hCount) || 0);
    var s24Rate = s24 && s24.winRatePct != null && isFinite(Number(s24.winRatePct)) ? (Number(s24.winRatePct) + "%") : "—";
    var s24LossVal = s24 && s24.lossDaiVal != null && isFinite(Number(s24.lossDaiVal)) ? Number(s24.lossDaiVal) : null;
    var s24WinVal = s24 && s24.winDaiVal != null && isFinite(Number(s24.winDaiVal)) ? Number(s24.winDaiVal) : null;
    var s24Note = s24Loss > 0
      ? (s24LossVal !== null && s24LossVal > 0 ? " · 漏抢约 " + fmtN(s24LossVal, 2) + " DAI" : " · 漏抢 " + s24Loss + " 笔（估值未知）")
      : (s24WinVal !== null && s24WinVal > 0 ? " · 抢回约 " + fmtN(s24WinVal, 2) + " DAI · 0 漏抢" : " · 0 漏抢");

    var s7Loss = s7 ? (Number(s7.lossCount) || 0) : 0;
    var s7Rate = s7 && s7.winRatePct != null && isFinite(Number(s7.winRatePct)) ? (Number(s7.winRatePct) + "%") : "—";
    var s7LossVal = s7 && s7.lossDaiVal != null && isFinite(Number(s7.lossDaiVal)) ? Number(s7.lossDaiVal) : null;
    var s7WinVal = s7 && s7.winDaiVal != null && isFinite(Number(s7.winDaiVal)) ? Number(s7.winDaiVal) : null;
    var s7Note = s7Loss > 0
      ? (s7LossVal !== null && s7LossVal > 0 ? " · 7天损失约 " + fmtN(s7LossVal, 2) + " DAI" : " · 7天失败 " + s7Loss + " 笔（估值未知）")
      : (s7WinVal !== null && s7WinVal > 0 ? " · 抢回约 " + fmtN(s7WinVal, 2) + " DAI" : "");

    var maxLossNum = sAll && sAll.maxLossDai != null && isFinite(Number(sAll.maxLossDai)) ? Number(sAll.maxLossDai) : null;
    var maxWinNum = sAll && sAll.maxWinDai != null && isFinite(Number(sAll.maxWinDai)) ? Number(sAll.maxWinDai) : null;

    var periodHtml = !unavailable
      ? '<div class="rsq-period-grid">' +
        '<div class="rsq-period-item' + (s24Loss > 0 ? " is-bad" : "") + '">' +
        '<span class="rsq-period-k">近 24 小时</span>' +
        '<b class="rsq-period-v">抢回 ' + s24Win + ' · 失败 <span class="' + (s24Loss > 0 ? "rsq-bad" : "") + '">' + s24Loss + "</span></b>" +
        '<span class="rsq-period-s">胜率 ' + s24Rate + s24Note + "</span>" +
        "</div>" +
        '<div class="rsq-period-item' + (s7Loss > 0 ? " is-warn" : "") + '">' +
        '<span class="rsq-period-k">近 7 天统计</span>' +
        '<b class="rsq-period-v">抢回 ' + (s7 ? s7.winCount : "—") + ' · 失败 <span class="' + (s7Loss > 0 ? "rsq-bad" : "") + '">' + (s7 ? s7.lossCount : "—") + "</span></b>" +
        '<span class="rsq-period-s">胜率 ' + s7Rate + s7Note + "</span>" +
        "</div>" +
        '<div class="rsq-period-item' + (hasLoss ? " is-bad" : "") + '">' +
        '<span class="rsq-period-k">失败与最大单笔损失</span>' +
        '<b class="rsq-period-v">' + (maxLossNum !== null ? "最大失 " + fmtN(maxLossNum, 2) + " DAI" : (hasLoss ? "累计 " + losses + " 笔" : "0 笔失败")) + "</b>" +
        '<span class="rsq-period-s">最近漏抢：' + lastLossHtml + (sAll && sAll.mixedLeakCount > 0 ? " · 含混杂外流 " + sAll.mixedLeakCount + " 笔" : "") + "</span>" +
        "</div>" +
        '<div class="rsq-period-item">' +
        '<span class="rsq-period-k">链上扫描覆盖</span>' +
        '<b class="rsq-period-v">' + (sAll ? sAll.scannedTxCount : total) + " 笔对抗</b>" +
        '<span class="rsq-period-s">' + (maxWinNum !== null ? "最大抢回 " + fmtN(maxWinNum, 2) + " DAI · " : "") + "共扫 " + (Number(oc.scannedTransfers) || 0) + " 条转账</span>" +
        "</div>" +
        "</div>"
      : "";

    var rawRecent = (!unavailable && Array.isArray(oc.recentEvents)) ? oc.recentEvents : [];
    var rawLosses = (!unavailable && Array.isArray(oc.lossEvents)) ? oc.lossEvents : [];
    var byTxEv = {}, mergedAll = [];
    rawLosses.concat(rawRecent).forEach(function (ev) {
      if (!ev) return;
      var k = ev.tx || (String(ev.at || 0) + ":" + String(ev.outcome || ""));
      if (byTxEv[k]) return;
      byTxEv[k] = true;
      mergedAll.push(ev);
    });
    mergedAll.sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); });
    var lossOnly = mergedAll.filter(function (ev) { return ev.outcome !== "win" || !!ev.mixedLeak; });
    var winOnly = mergedAll.filter(function (ev) { return ev.outcome === "win" && !ev.mixedLeak; });
    var lossFirst = lossOnly.concat(winOnly);

    var curEvFlt = S.evFilter[c.id] || "loss_first";
    var displayList = curEvFlt === "loss" ? lossOnly
      : (curEvFlt === "win" ? winOnly
      : (curEvFlt === "time" ? mergedAll : lossFirst));
    var showAll = !!S.evShowAll[c.id];
    var visLimit = showAll ? displayList.length : 30;
    var visList = displayList.slice(0, visLimit);

    var evFoldHtml = "";
    if (mergedAll.length) {
      var fltBtns = [
        ["loss_first", "🔴 失败优先 (" + lossOnly.length + "/" + mergedAll.length + ")"],
        ["loss", "✗ 仅看失败 (" + lossOnly.length + ")"],
        ["win", "✓ 仅看抢回 (" + winOnly.length + ")"],
        ["time", "🕒 纯按时间 (" + mergedAll.length + ")"]
      ].map(function (f) {
        return '<button type="button" class="rsq-ev-fbtn' + (curEvFlt === f[0] ? " on" : "") + (f[0] === "loss" && lossOnly.length > 0 ? " has-loss" : "") + '" data-ev-flt="' + f[0] + '" data-ev-cid="' + esc(c.id) + '">' + f[1] + "</button>";
      }).join("");

      var rowsHtml = visList.length ? visList.map(function (ev) {
        var isW = ev.outcome === "win";
        var isLeak = isW && !!ev.mixedLeak;
        var rowCls = !isW ? "is-loss-row" : (isLeak ? "is-leak-row" : "");
        var sideTxt = isW ? (isLeak ? "⚠ 抢回含外流" : "✓ 我方抢回") : "✗ 黑客抢走";
        var sideCls = isW ? (isLeak ? "warn" : "ok") : "bad";
        var tokTxt = fmtTokLine(ev.tokens) + (ev.estDai !== null && ev.estDai !== undefined ? "（约 " + fmtN(ev.estDai, 2) + " DAI）" : "");
        if (isLeak && ev.leakedTokens) {
          tokTxt += " · 外流 " + fmtTokLine(ev.leakedTokens) + (ev.leakedDai !== null && ev.leakedDai !== undefined ? "（约 " + fmtN(ev.leakedDai, 2) + " DAI）" : "");
        }
        var destAddr = (!isW ? ev.counterparty : (isLeak && ev.leakCounterparty ? ev.leakCounterparty : ev.counterparty));
        var isLeakDest = isLeak && !!ev.leakCounterparty;
        var cpPrefix = isLeakDest ? '<span class="rsq-warn">外流→ </span>' : "";
        var cpHtml = destAddr ? (cpPrefix + '<a class="rsq-mono-link rsq-ev-lnk" href="#/scan/address/' + esc(destAddr) + '" title="' + esc(destAddr) + '">' + esc(shortAddr(destAddr)) + "</a>") : "—";
        var txHtml = ev.tx ? '<a class="rsq-mono-link rsq-ev-lnk" href="#/scan/tx/' + esc(ev.tx) + '"><span class="rsq-ev-tx-desk">' + esc(ev.tx.slice(0, 10)) + '…</span><span class="rsq-ev-tx-mob">交易详情 ↗</span></a>' : "—";
        return '<tr class="' + rowCls + '">' +
          '<td class="rsq-ev-t">' + esc(fmtClockShort(ev.at)) + "</td>" +
          '<td class="rsq-ev-s"><span class="rsq-status-txt ' + sideCls + '">' + esc(sideTxt) + "</span></td>" +
          '<td class="rsq-ev-amt">' + esc(tokTxt) + "</td>" +
          '<td class="rsq-ev-to"><span class="rsq-ev-mob-k">' + (!isW ? "黑客收款" : (isLeakDest ? "外流去向" : "去向")) + "</span>" + cpHtml + "</td>" +
          '<td class="rsq-ev-tx">' + txHtml + "</td>" +
          "</tr>";
      }).join("") : '<tr><td colspan="5" class="rsq-muted" style="text-align:center;padding:16px">' + (curEvFlt === "loss" ? (lossOnly.length === 0 ? "扫描范围内 0 笔黑客得手 ✓" : "暂无符合条件的失败记录") : (curEvFlt === "win" ? "当前筛选下暂无抢回记录" : "当前筛选下暂无链上记录")) + "</td></tr>";

      var moreBtnHtml = displayList.length > 30
        ? '<div class="rsq-ev-more-wrap"><button type="button" class="ghost rsq-ev-more" data-ev-more="' + esc(c.id) + '">' + (showAll ? "收起至前 30 笔 ▴" : ("展开全部 " + displayList.length + " 笔明细（剩余 " + (displayList.length - 30) + " 笔）▾")) + "</button></div>"
        : "";

      evFoldHtml = '<div class="rsq-ev-box" data-ev-cid="' + esc(c.id) + '">' +
        '<div class="rsq-ev-headbar">' +
        '<div class="rsq-ev-hd">链上胜负明细（展示 ' + visList.length + " / " + displayList.length + " 笔" + (lossOnly.length > 0 ? " · 失败 " + lossOnly.length + " 笔已优先置顶" : " · 0 笔黑客得手") + (oc.truncated ? " · 部分早期记录截断" : "") + "）</div>" +
        '<div class="rsq-ev-flts">' + fltBtns + "</div>" +
        "</div>" +
        '<div class="rsq-ev-wrap"><table class="rsq-ev-tbl"><colgroup><col style="width:15%"><col style="width:15%"><col style="width:36%"><col style="width:17%"><col style="width:17%"></colgroup><thead><tr><th class="rsq-ev-t">时间</th><th class="rsq-ev-s">胜负</th><th class="rsq-ev-amt">币额与估值</th><th class="rsq-ev-to">去向</th><th class="rsq-ev-tx">链上哈希</th></tr></thead><tbody>' +
        rowsHtml + "</tbody></table></div>" + moreBtnHtml + "</div>";
    }

    return '<div class="rsq-oc-bar">' +
      '<div class="rsq-oc-head-l"><span class="rsq-sec-tag">01 · 是否抢成功</span><b class="rsq-oc-verdict ' + ob.cls + '">' + esc(ob.headline) + "</b></div>" +
      '<div class="rsq-oc-head-m">' + statMid + "</div>" +
      '<div class="rsq-oc-head-r">' + lastWinHtml + "</div>" +
      "</div>" + rateTrackHtml + kpiHtml + periodHtml + evFoldHtml;
  }

  function renderAiDiagInner(c) {
    var rd = c && c.ruleDiag ? c.ruleDiag : null;
    var items = rd && Array.isArray(rd.items) ? rd.items : [];
    var ai = (c && c.aiDiag && aiDiagMatchesCase(c.aiDiag, c.version)) ? c.aiDiag : null;
    var busy = !!S.aiDiagBusy[c.id];
    var errTxt = S.aiDiagErr[c.id] || "";
    var hlCls = rd ? (rd.health === "critical" ? "bad" : (rd.health === "warn" ? "warn" : "ok")) : "neutral";
    var hlTxt = rd && rd.headline ? rd.headline : "等待链上与心跳数据完成诊断";

    var tipsHtml = items.length ? ('<div class="tea-tip-list">' + items.map(function (it) {
      var lv = it.level === "critical" ? "bad" : (it.level === "warn" ? "warn" : "ok");
      var lvTxt = it.level === "critical" ? "紧急止损" : (it.level === "warn" ? "建议优化" : "状态健康");
      return '<div class="tea-tip is-' + lv + '">' +
        '<div class="tea-tip-hd"><span class="tea-tip-lvl ' + lv + '">' + lvTxt + "</span><b>" + esc(it.title) + "</b></div>" +
        '<div class="tea-tip-ev"><span>依据：</span>' + esc(it.evidence) + "</div>" +
        '<div class="tea-tip-act"><span>优化：</span>' + esc(it.action) + "</div>" +
        "</div>";
    }).join("") + "</div>") : '<p class="rsq-muted">暂未生成实时规则诊断，请点击右上角刷新。</p>';

    var deepHtml = "";
    if (errTxt) deepHtml += '<div class="rsq-alert bad">' + esc(errTxt) + "</div>";
    if (ai && ai.summary) {
      var rcList = Array.isArray(ai.rootCauses) && ai.rootCauses.length
        ? '<div class="rsq-ai-subhd">核心根因</div><ul class="rsq-ai-ul">' + ai.rootCauses.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>"
        : "";
      var optList = Array.isArray(ai.optimizations) && ai.optimizations.length
        ? '<div class="rsq-ai-subhd">优先优化建议</div><div class="rsq-ai-opts">' + ai.optimizations.map(function (op) {
            var pr = String(op.priority || "P1").toUpperCase();
            var prCls = pr === "P0" ? "bad" : (pr === "P1" ? "warn" : "neutral");
            return '<div class="rsq-ai-opt"><span class="rsq-pri ' + prCls + '">' + esc(pr) + '</span><div class="rsq-ai-opt-b"><b>' + esc(op.title) + "</b><p>" + esc(op.detail) + "</p></div></div>";
          }).join("") + "</div>"
        : "";
      deepHtml += '<div class="rsq-ai-deep">' +
        '<div class="rsq-ai-deep-hd"><b>✦ 深度 AI 实战复盘</b><span class="rsq-muted">' + esc(ai.engine || "前沿大模型") + " · " + esc(fmtAgo(ai.generatedAt)) + "</span></div>" +
        '<p class="rsq-ai-sum">' + esc(ai.summary) + "</p>" +
        rcList + optList +
        "</div>";
    }

    return '<div class="rsq-ai-hd">' +
      '<div class="rsq-ai-hd-l"><span class="rsq-sec-tag">02 · AI 实战诊断与优化建议</span><span class="rsq-status-txt ' + hlCls + '">' + esc(hlTxt) + "</span></div>" +
      '<div class="rsq-ai-hd-r">' +
      '<button type="button" class="tea-ai" data-ai-diag="' + esc(c.id) + '"' + (busy ? " disabled" : "") + ">" + (busy ? "⏳ 深度分析中…" : (ai ? "✦ 重新深度诊断" : "✦ 深度 AI 诊断")) + "</button>" +
      (ai && ai.generatedAt ? '<span class="rsq-ai-stamp">' + esc(ai.engine || "AI") + " · " + esc(fmtAgo(ai.generatedAt)) + "</span>" : "") +
      "</div>" +
      "</div>" + tipsHtml + deepHtml;
  }

  function renderCaseCard(c) {
    var stMeta = STATUS_META[c.status] || { label: c.status, cls: "neutral" };
    var ob = outcomeBadgeMeta(c);
    var open = !!S.expanded[c.id];
    var lv = c.liveVault && !c.liveVault.error ? c.liveVault : null;
    var tele = c.telemetry || null;
    var cPct = Math.round((c.splitClientBps || 7000) / 100), fPct = 100 - cPct;
    var pct = lv && lv.dai !== null && lv.targetReserveDai > 0 ? Math.min(100, Math.round((lv.dai / lv.targetReserveDai) * 100)) : 0;
    var activeOtc = lv && lv.activeOrders ? [
      lv.activeOrders.AILGNS ? "Ai#" + lv.activeOrders.AILGNS : "",
      lv.activeOrders.LGNS ? "LGNS#" + lv.activeOrders.LGNS : "",
      lv.activeOrders.GLGNS ? "g#" + lv.activeOrders.GLGNS : ""
    ].filter(Boolean).join(" · ") : "";

    var svcDown = isCaseSvcDown(c);
    var headStatusHtml = (c.status === "running" && svcDown)
      ? '<span class="rsq-status-txt neutral">案件进行中</span><span class="rsq-sep-dot">·</span><span class="rsq-status-txt bad">⛔ 守护失联 ' + esc(fmtStaleDur(tele && tele.reportedAt)) + "</span>"
      : '<span class="rsq-status-txt ' + stMeta.cls + '">' + (c.status === "running" ? "● " : "") + esc(stMeta.label) + "</span>";
    // 折叠态在案头展示精简战果摘要，展开态由下方 20px「01 是否抢成功」主结论独立承担，减少信息重复
    var headVerdictHtml = !open
      ? '<span class="rsq-sep-dot">·</span><span class="rsq-status-txt ' + ob.cls + '" id="rsq-head-ob-' + esc(c.id) + '">' + esc(ob.short) + "</span>"
      : "";
    var headHtml = '<div class="rsq-case-head" data-toggle="' + esc(c.id) + '" role="button" tabindex="0">' +
      '<div class="rsq-case-title">' +
      '<span class="rsq-case-id">' + esc(c.id) + "</span>" +
      "<b>" + esc(c.label) + "</b>" +
      headStatusHtml +
      headVerdictHtml +
      '<span class="rsq-meta-plain">约定 ' + cPct + "% / " + fPct + "% 分账</span>" +
      "</div>" +
      '<div class="rsq-case-summary">' +
      (lv && lv.dai !== null ? '<span class="rsq-sum-wrap"><span class="rsq-sum-lbl">金库周转</span><span class="rsq-sum-num">' + fmtN(lv.dai, 2) + " DAI</span></span>" : (c.estTotalDai ? '<span class="rsq-sum-num gold">估 ' + fmtN(c.estTotalDai, 0) + " DAI</span>" : "")) +
      '<span class="rsq-chev">' + (open ? "收起 ▴" : "展开 ▾") + "</span>" +
      "</div></div>";

    if (!open) return '<article class="card rsq-case">' + headHtml + "</article>";

    var statusOpts = ["pending_audit", "deployed", "running", "paused", "completed"].map(function (k) {
      return '<option value="' + k + '"' + (c.status === k ? " selected" : "") + ">" + STATUS_META[k].label + "</option>";
    }).join("");

    var savedIn = S.inputs[c.id] || {};
    var fundVal = savedIn.fund !== undefined ? savedIn.fund : "100";
    var resVal = savedIn.res !== undefined ? savedIn.res : String(Math.round((lv && lv.targetReserveDai) || 250));

    // Order per Astra: 01 是否抢成功 → 02 AI 实战诊断与优化建议 → 资金归属账户 → 实时指标与老板控制
    var bodyHtml = '<div class="rsq-case-body">' +
      '<section class="rsq-oc-box" id="rsq-oc-zone-' + esc(c.id) + '">' + renderOutcomeInner(c) + "</section>" +
      '<section class="rsq-ai-box" id="rsq-ai-zone-' + esc(c.id) + '">' + renderAiDiagInner(c) + "</section>" +
      '<div class="rsq-acct-box">' +
      '<div class="rsq-acct-hd">资金归属账户（核心）</div>' +
      '<div class="rsq-acct-grid">' +
      accountRow("原始钱包", c.victim, "被盗受害地址") +
      accountRow("安全收款钱包", c.client, cPct + "% 分账直达 · 纯 EOA") +
      "</div>" +
      '<details class="rsq-tech-fold"><summary>技术合约与代付详情（V4 金库 · 7702 执行器 · 代付 Sponsor）</summary>' +
      '<div class="rsq-acct-grid rsq-tech-grid">' +
      accountRow("V4 永动金库", c.vault, c.vault ? "AutoLoopV4" : "") +
      accountRow("7702 执行器", c.executor, c.executor ? cPct + "/" + fPct + " Split" : "") +
      accountRow("代付 Sponsor", c.sponsor, lv ? "Gas " + fmtN(lv.sponsorDai, 2) + " DAI" : "") +
      "</div></details>" +
      "</div>";

    if (c.vault && c.status !== "completed") {
      var actUnknown = !lv || lv.activatePaused === null;
      var otcUnknown = !lv || lv.otcPaused === null;
      var actSt = actUnknown ? "状态未知" : (lv.activatePaused ? "已暂停" : "自动中");
      var otcSt = otcUnknown ? "状态未知" : (lv.otcPaused ? "已暂停" : "自动中");
      var nextActTarget = actUnknown ? "" : (lv.activatePaused ? "0" : "1");
      var nextOtcTarget = otcUnknown ? "" : (lv.otcPaused ? "0" : "1");
      var actLbl = actUnknown ? "激活状态同步中" : (lv.activatePaused ? "▶ 恢复自动激活" : "⏸ 暂停自动激活");
      var otcLbl = otcUnknown ? "OTC 状态同步中" : (lv.otcPaused ? "▶ 恢复自动 OTC" : "⏸ 暂停自动 OTC");

      bodyHtml += '<div class="rsq-metrics">' +
        '<div class="rsq-m"><span class="rsq-m-k">金库周转 DAI / 储备线</span><b class="rsq-m-v">' + (lv ? fmtN(lv.dai, 2) + " / " + fmtN(lv.targetReserveDai, 0) + " DAI" : "同步中…") + '</b><div class="tea-track" style="margin-top:6px"><div class="tea-fill" style="width:' + pct + '%"></div></div></div>' +
        '<div class="rsq-m"><span class="rsq-m-k">待卖代币库存</span><b class="rsq-m-v">' + (lv ? fmtN(lv.ailgns, 4) + " Ai · " + fmtN(lv.lgns, 2) + " LGNS" : "—") + '</b><span class="rsq-m-s">gLGNS ' + (lv ? fmtN(lv.glgns, 5) : "—") + " · 代付 Gas " + (lv ? fmtN(lv.sponsorDai, 2) : "—") + " DAI</span></div>" +
        '<div class="rsq-m"><span class="rsq-m-k">TWAP 与 OTC 挂单</span><b class="rsq-m-v">TWAP ' + (lv && lv.twapReady !== null ? lv.twapReady : "—") + "/3 · " + (activeOtc || "空闲待挂单") + '</b><span class="rsq-m-s">激活：' + actSt + " · OTC：" + otcSt + "</span></div>" +
        '<div class="rsq-m"><span class="rsq-m-k">服务器守护心跳</span><b class="rsq-m-v ' + (tele ? (svcDown || !tele.serviceActive ? "rsq-bad" : "rsq-ok") : "") + '">' + (tele ? ((svcDown || !tele.serviceActive) ? ("⛔ 守护失联 " + fmtStaleDur(tele.reportedAt)) : ("● 在线运行" + (tele.nextNonce !== null && tele.nextNonce !== undefined ? " · Nonce #" + tele.nextNonce : ""))) : "待接入心跳") + '</b><span class="rsq-m-s">' + (tele ? "最后心跳 " + fmtAgo(tele.reportedAt) + (tele.nextNonce !== null && tele.nextNonce !== undefined && (svcDown || !tele.serviceActive) ? " · Nonce #" + tele.nextNonce : "") + (tele.lastTx ? ' · <a class="rsq-tx-link" href="#/scan/tx/' + esc(tele.lastTx) + '">最新交易</a>' : "") : esc(c.serviceName || "独立进程")) + "</span></div>" +
        "</div>";

      bodyHtml += '<div class="rsq-ctrl-panel">' +
        '<div class="rsq-ctrl-grid">' +
        '<div class="rsq-ctrl-grp"><label class="rsq-lbl" for="rsq-fund-' + esc(c.id) + '">存入周转 DAI</label><input id="rsq-fund-' + esc(c.id) + '" data-in-cid="' + esc(c.id) + '" data-in-k="fund" type="number" min="1" step="10" value="' + esc(fundVal) + '" class="rsq-num"><button type="button" class="nm-go rsq-btn-sm" data-v4-act="fund" data-cid="' + esc(c.id) + '">转入 V4</button></div>' +
        '<div class="rsq-ctrl-grp"><label class="rsq-lbl" for="rsq-res-' + esc(c.id) + '">目标储备线 (10~2000)</label><input id="rsq-res-' + esc(c.id) + '" data-in-cid="' + esc(c.id) + '" data-in-k="res" type="number" min="10" max="2000" step="10" value="' + esc(resVal) + '" class="rsq-num"><button type="button" class="ghost rsq-btn-sm" data-v4-act="set_res" data-cid="' + esc(c.id) + '">修改储备线</button></div>' +
        "</div>" +
        '<div class="rsq-ctrl-row rsq-ctrl-toggles">' +
        '<div class="rsq-ctrl-pair">' +
        '<button type="button" class="ghost rsq-btn-sm" data-v4-act="toggle_act" data-cid="' + esc(c.id) + '" data-target="' + nextActTarget + '"' + (actUnknown ? " disabled" : "") + ">" + actLbl + "</button>" +
        '<button type="button" class="ghost rsq-btn-sm" data-v4-act="toggle_otc" data-cid="' + esc(c.id) + '" data-target="' + nextOtcTarget + '"' + (otcUnknown ? " disabled" : "") + ">" + otcLbl + "</button>" +
        "</div>" +
        '<div class="rsq-ctrl-meta">' +
        '<div class="rsq-status-edit"><label class="rsq-lbl">案件状态</label><select class="rsq-sel" data-case-st="' + esc(c.id) + '">' + statusOpts + "</select></div>" +
        (c.ticketId ? '<a class="ghost rsq-btn-sm" href="#/feedback/admin/' + esc(c.ticketId) + '">工单 #' + esc(c.ticketId) + "</a>" : "") +
        "</div>" +
        "</div>" +
        '<div class="rsq-danger-zone">' +
        '<div class="rsq-danger-txt"><b>紧急资产撤离区（高危操作）</b><span>将金库 ' + esc(shortAddr(c.vault)) + " 内全部 DAI 与待卖代币全额退回老板钱包 " + esc(shortAddr(c.owner || S.owner)) + "，仅用于止损或结案清算。</span></div>" +
        '<button type="button" class="rsq-btn-danger" data-v4-act="withdraw_all" data-cid="' + esc(c.id) + '">紧急提回金库全部资产</button>' +
        "</div></div>";
    } else {
      bodyHtml += '<div class="rsq-ctrl-row rsq-ctrl-toggles">' +
        '<div class="rsq-status-edit"><label class="rsq-lbl">推进流程状态</label><select class="rsq-sel" data-case-st="' + esc(c.id) + '">' + statusOpts + "</select></div>" +
        (c.ticketId ? '<a class="ghost rsq-btn-sm" href="#/feedback/admin/' + esc(c.ticketId) + '">查看工单 #' + esc(c.ticketId) + "</a>" : "") +
        '<span class="rsq-muted">待完成合约审计与部署后绑定 V4 金库地址即可在线控制</span>' +
        "</div>";
    }

    if (c.note) bodyHtml += '<p class="rsq-case-note">' + esc(c.note) + "</p>";

    if (tele && tele.recentLogs && tele.recentLogs.length) {
      bodyHtml += '<details class="rsq-tele-details"><summary>服务器最近执行动态（' + tele.recentLogs.length + " 条 · 上报于 " + fmtAgo(tele.reportedAt) + '）</summary><div class="rsq-tele-logs">' +
        tele.recentLogs.slice().reverse().map(function (ln) { return '<div class="rsq-tele-line">' + esc(ln) + "</div>"; }).join("") +
        "</div></details>";
    }

    bodyHtml += "</div>";
    return '<article class="card rsq-case">' + headHtml + bodyHtml + "</article>";
  }

  function paint() {
    var app = A.app;
    if (!app) return;
    var curK = key();
    if (!S.authed || !curK || curK !== S.authKey) {
      if (S.authed || S.cases.length) clearSensitiveState("管理会话已失效，");
      return;
    }
    syncBodyClass();
    var isOwner = S.acct && S.acct.toLowerCase() === String(S.owner || OWNER_DEFAULT).toLowerCase();
    var wCls = !S.acct ? "warn" : (isOwner ? "ok" : "bad");
    var wTxt = !S.acct ? "未连接老板钱包" : (isOwner ? "✓ 已连老板钱包 " + shortAddr(S.acct) : "⚠️ 非老板钱包 " + shortAddr(S.acct));

    var filtered = S.filter === "all" ? S.cases : S.cases.filter(function (c) { return c.status === S.filter; });
    var filtersHtml = [
      ["all", "全部 (" + S.cases.length + ")"],
      ["running", "进行中"],
      ["pending_audit", "待审核"],
      ["deployed", "已部署"],
      ["paused", "已暂停"],
      ["completed", "已结案"]
    ].map(function (f) {
      return '<button type="button" class="rsq-ftab' + (S.filter === f[0] ? " on" : "") + '" data-flt="' + f[0] + '">' + f[1] + "</button>";
    }).join("");

    var splitOpts = [
      [7000, "分账 70% 客户 / 30% 平台"],
      [8000, "分账 80% 客户 / 20% 平台"],
      [6000, "分账 60% 客户 / 40% 平台"]
    ].map(function (o) {
      return '<option value="' + o[0] + '"' + (Number(S.form.splitClientBps) === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
    }).join("");

    app.innerHTML =
      '<main class="tea-rescue" data-nolang="1">' +
      '<section class="card rsq-top">' +
      renderCompactAdminBar() +
      '<div class="rsq-top-bar">' +
      '<div><h1>被盗资产抢回控制台</h1><p class="rsq-sub">只读链上诊断与 V4 永动金库管理 · 后台零私钥存储，全部交易由老板钱包签名确认</p></div>' +
      '<div class="rsq-top-act">' +
      '<span class="rsq-status-txt ' + wCls + '">' + esc(wTxt) + "</span>" +
      '<button type="button" class="ghost rsq-btn-sm" id="rsq-btn-conn">' + (S.acct ? "切换钱包" : "连接老板钱包") + "</button>" +
      '<button type="button" class="ghost rsq-btn-sm" id="rsq-btn-ref">刷新</button>' +
      "</div></div>" +
      '<div id="rsq-wallet-choices" class="rsq-wchoices"></div>' +
      '<div class="rsq-sync-row"><span id="rsq-sync-state" class="rsq-muted">Anubis 主网 · ' + (S.prices ? "AiLGNS $" + fmtN(S.prices.AILGNS, 2) + " · LGNS $" + fmtN(S.prices.LGNS, 4) + " · gLGNS $" + fmtN(S.prices.GLGNS, 2) : "实时链上直读") + "</span></div>" +
      "</section>" +

      renderHeroHtml() +
      renderGasWalletsHtml() +
      renderLeadsHtml() +

      '<section class="card tea-intake">' +
      '<div class="rsq-sec-hd"><h2>新案一键链上诊断与建档</h2><span class="rsq-muted">自动扫描 7702 委托、黑名单、涡轮锁仓、待激活成本与净估值</span></div>' +
      '<div class="rsq-intake-main">' +
      '<input id="rsq-in-victim" type="text" class="rsq-inp" placeholder="粘贴被盗受害钱包地址（0x 开头 42 位）" value="' + esc(S.form.victim) + '" autocomplete="off" spellcheck="false">' +
      '<button type="button" class="nm-go" id="rsq-btn-diag"' + (S.diagBusy ? " disabled" : "") + ">" + (S.diagBusy ? "正在扫描链上资产…" : "一键链上诊断") + "</button>" +
      "</div>" +
      '<div class="rsq-intake-sub">' +
      '<input id="rsq-in-client" type="text" class="rsq-inp" placeholder="客户新安全收款地址 0x…（纯 EOA，建档必填）" value="' + esc(S.form.client) + '" autocomplete="off" spellcheck="false">' +
      '<input id="rsq-in-ticket" type="text" class="rsq-inp" placeholder="关联工单号（选填，如 758）" value="' + esc(S.form.ticket) + '" autocomplete="off">' +
      '<select id="rsq-in-split" class="rsq-sel">' + splitOpts + "</select>" +
      "</div>" +
      renderDiagResultHtml() +
      "</section>" +

      '<section class="tea-cases">' +
      '<div class="rsq-filter-bar">' + filtersHtml + "</div>" +
      (filtered.length ? filtered.map(renderCaseCard).join("") : '<section class="card"><p class="rsq-muted">当前筛选下暂无抢回案件。</p></section>') +
      "</section>" +

      '<section class="card rsq-log-card">' +
      '<div class="rsq-sec-hd"><h2>老板签名操作日志</h2><span class="rsq-muted">记录本页发起的链上交易与确认回执</span></div>' +
      '<div id="rsq-op-log" class="rsq-log-box">' + renderLogItems() + "</div>" +
      "</section>" +
      "</main>";

    bindEvents();
  }

  function refreshCaseZonesInPlace(cid) {
    var c = S.cases.find(function (x) { return x.id === cid; });
    if (!c) return;
    var ob = outcomeBadgeMeta(c);
    var headOb = document.getElementById("rsq-head-ob-" + cid);
    if (headOb) {
      headOb.className = "rsq-status-txt " + ob.cls;
      headOb.textContent = ob.short;
    }
    var ocZone = document.getElementById("rsq-oc-zone-" + cid);
    if (ocZone) {
      ocZone.innerHTML = renderOutcomeInner(c);
      bindOutcomeFold(ocZone);
    }
    var aiZone = document.getElementById("rsq-ai-zone-" + cid);
    if (aiZone) {
      aiZone.innerHTML = renderAiDiagInner(c);
      bindAiDiagButtons(aiZone);
    }
  }

  function bindOutcomeFold(scope) {
    scope = scope || A.app;
    if (!scope) return;
    scope.querySelectorAll("[data-ev-flt]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cid = btn.getAttribute("data-ev-cid");
        var flt = btn.getAttribute("data-ev-flt") || "loss_first";
        if (!cid) return;
        S.evFilter[cid] = flt;
        S.evShowAll[cid] = false;
        refreshCaseZonesInPlace(cid);
      });
    });
    scope.querySelectorAll("[data-ev-more]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cid = btn.getAttribute("data-ev-more");
        if (!cid) return;
        S.evShowAll[cid] = !S.evShowAll[cid];
        refreshCaseZonesInPlace(cid);
      });
    });
  }

  function runCaseAiDiagnose(cid) {
    if (!cid || S.aiDiagBusy[cid]) return;
    var snapCase = S.cases.find(function (x) { return x.id === cid; });
    if (!snapCase) return;
    var snapVer = Number(snapCase.version || 1);
    var snapKey = [snapCase.victim, snapCase.client, snapCase.vault, snapCase.executor, snapCase.sponsor, snapCase.owner, snapCase.status].join("|");
    var rid = S.renderId, aGen = S.authGen;
    var seq = (S.aiDiagSeq[cid] || 0) + 1;
    S.aiDiagSeq[cid] = seq;
    S.aiDiagBusy[cid] = true;
    S.aiDiagErr[cid] = "";
    refreshCaseZonesInPlace(cid);
    apiPost({ action: "ai_diagnose", caseId: cid, expectedVersion: snapVer }).then(function (j) {
      if (S.aiDiagSeq[cid] === seq) S.aiDiagBusy[cid] = false;
      if (!A.isCurrent(rid) || aGen !== S.authGen || S.aiDiagSeq[cid] !== seq) return;
      var cur = S.cases.find(function (x) { return x.id === cid; });
      if (!cur) return;
      var curKey = [cur.victim, cur.client, cur.vault, cur.executor, cur.sponsor, cur.owner, cur.status].join("|");
      var curVer = Number(cur.version || 1);
      // 严守快照一致性：案件版本或地址/状态在诊断期间已变化，或后端判定 stale 时，禁止合并旧响应，直接触发单案同步
      if (curVer !== snapVer || curKey !== snapKey || (j && j.stale)) {
        S.aiDiagErr[cid] = (j && j.error) || "案件版本或地址已更新，正在同步最新状态…";
        refreshCaseZonesInPlace(cid);
        refreshOneCase(cid);
        return;
      }
      // 统一经 mergeCaseItem(mergeOne) 按时间戳/版本/序号单调合并，严禁直接覆盖覆盖较新的实时战绩或金库读数
      var candidate = Object.assign({}, cur, {
        outcome: (j && j.outcome) ? j.outcome : null,
        ruleDiag: (j && j.ruleDiag) ? j.ruleDiag : null,
        liveVault: (j && j.liveVault && !j.liveVault.error) ? j.liveVault : null,
        aiDiag: (j && j.ok && j.aiDiag) ? j.aiDiag : null
      });
      mergeCaseItem(candidate);
      if (j && j.rescueWallets) applyRescueWallets(j.rescueWallets, false);
      if (!j || !j.ok || !j.aiDiag) {
        S.aiDiagErr[cid] = (j && j.error) || "深度 AI 诊断暂不可用，请稍后重试";
      } else {
        S.aiDiagErr[cid] = "";
        addLog("✦ 已完成 " + cid + " 深度 AI 实战诊断（" + (j.aiDiag.engine || "AI") + "）");
      }
      refreshCaseZonesInPlace(cid);
    }).catch(function () {
      if (S.aiDiagSeq[cid] === seq) S.aiDiagBusy[cid] = false;
      if (!A.isCurrent(rid) || aGen !== S.authGen || S.aiDiagSeq[cid] !== seq) return;
      S.aiDiagErr[cid] = "网络异常，深度 AI 诊断未完成";
      refreshCaseZonesInPlace(cid);
    });
  }

  function bindAiDiagButtons(scope) {
    if (!scope) return;
    scope.querySelectorAll("[data-ai-diag]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var cid = btn.getAttribute("data-ai-diag");
        if (cid) runCaseAiDiagnose(cid);
      });
    });
  }

  function bindEvents() {
    var wc = document.getElementById("rsq-wallet-choices");
    if (wc) renderWalletChoices(wc);
    bindOutcomeFold(A.app);
    bindAiDiagButtons(A.app);

    var bc = document.getElementById("rsq-btn-conn");
    if (bc) bc.addEventListener("click", function () { connectWallet(); });

    var br = document.getElementById("rsq-btn-ref");
    if (br) br.addEventListener("click", function () { loadData(S.renderId, false); });

    var inV = document.getElementById("rsq-in-victim");
    var inC = document.getElementById("rsq-in-client");
    var inT = document.getElementById("rsq-in-ticket");
    var inS = document.getElementById("rsq-in-split");
    if (inV) inV.addEventListener("input", function () {
      S.form.victim = inV.value;
      if (S.diag && !diagMatchesForm()) { S.diag = null; S.diagSnap = null; S.diagReqId = ""; paint(); }
    });
    if (inC) inC.addEventListener("input", function () {
      S.form.client = inC.value;
      if (S.diag && !diagMatchesForm()) { S.diag = null; S.diagSnap = null; S.diagReqId = ""; paint(); }
    });
    if (inT) inT.addEventListener("input", function () { S.form.ticket = inT.value; });
    if (inS) inS.addEventListener("change", function () {
      S.form.splitClientBps = Number(inS.value) || 7000;
      var btn = document.getElementById("rsq-create-btn");
      if (btn) {
        var sp = Math.round(S.form.splitClientBps / 100);
        btn.textContent = "➕ 建档入列（" + sp + "% 客户 / " + (100 - sp) + "% 平台）";
      }
    });

    A.app.querySelectorAll("[data-in-cid]").forEach(function (el) {
      el.addEventListener("input", function () {
        var cid = el.getAttribute("data-in-cid"), k = el.getAttribute("data-in-k");
        if (!S.inputs[cid]) S.inputs[cid] = {};
        S.inputs[cid][k] = el.value;
      });
    });

    var bd = document.getElementById("rsq-btn-diag");
    if (bd) bd.addEventListener("click", function () {
      var v = String(S.form.victim || "").trim();
      var c = String(S.form.client || "").trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(v)) {
        S.diag = null; S.diagSnap = null; S.diagErr = "请输入合法的 42 位 0x 受害钱包地址";
        paint();
        return;
      }
      var seq = ++S.diagSeq, rid = S.renderId;
      S.diag = null; S.diagSnap = null; S.diagReqId = ""; S.diagBusy = true; S.diagErr = "";
      paint();
      apiPost({ action: "diagnose", victim: v, client: c }).then(function (j) {
        if (seq === S.diagSeq) S.diagBusy = false;
        if (!A.isCurrent(rid) || seq !== S.diagSeq) return;
        if (!j || !j.ok) {
          S.diagErr = (j && j.error) || "诊断失败，请重试";
          S.diag = null; S.diagSnap = null; S.diagReqId = "";
        } else {
          S.diag = j.diag;
          S.diagSnap = { victim: v.toLowerCase(), client: c.toLowerCase() };
          S.diagReqId = randReqId();
          S.diagErr = "";
        }
        paint();
      }).catch(function () {
        if (seq === S.diagSeq) S.diagBusy = false;
        if (!A.isCurrent(rid) || seq !== S.diagSeq) return;
        S.diagErr = "网络异常，请重试"; paint();
      });
    });

    var bcr = document.getElementById("rsq-create-btn");
    if (bcr) bcr.addEventListener("click", function () {
      if (!S.diag || !diagMatchesForm()) return;
      var c = String(S.form.client || "").trim() || (S.diag.blacklist && S.diag.blacklist.safeRefundTo) || "";
      var tk = String(S.form.ticket || "").trim() || (S.diag.blacklist && S.diag.blacklist.ticketId) || "";
      var sp = Number(S.form.splitClientBps) || 7000;
      if (!/^0x[0-9a-fA-F]{40}$/.test(c)) {
        S.diagErr = "建档前请填写客户核实的新安全收款地址（42 位纯 EOA 0x 地址）并重新点击诊断";
        paint();
        return;
      }
      bcr.disabled = true;
      var rid = S.renderId, dseq = S.diagSeq, aGen = S.authGen;
      if (!S.diagReqId) S.diagReqId = randReqId();
      var reqId = S.diagReqId;
      apiPost({
        action: "create_case",
        clientReqId: reqId,
        victim: S.diag.victim,
        client: c,
        ticketId: tk,
        splitClientBps: sp,
        estTotalDai: (S.diag.valuation && !S.diag.valuation.partial && S.diag.valuation.estTotalDai !== null) ? S.diag.valuation.estTotalDai : null,
        note: "链上诊断建档：" + (S.diag.code ? S.diag.code.kind : "") + "，待激活 " + (S.diag.turbine ? S.diag.turbine.totalPendingActAil : 0) + " AiLGNS"
      }).then(function (j) {
        if (!A.isCurrent(rid) || aGen !== S.authGen || dseq !== S.diagSeq || reqId !== S.diagReqId) return;
        if (!j || !j.ok) {
          S.diagErr = (j && j.error) || "建档失败";
          paint();
          return;
        }
        S.expanded[j.item.id] = true;
        addLog("✅ 已新建抢回案件 " + j.item.id + "（" + shortAddr(j.item.victim) + "，" + Math.round(sp / 100) + "% 客户）");
        S.diag = null; S.diagSnap = null; S.diagReqId = "";
        S.form.victim = ""; S.form.client = ""; S.form.ticket = "";
        loadData(rid, false);
      }).catch(function () {
        if (!A.isCurrent(rid) || aGen !== S.authGen || dseq !== S.diagSeq) return;
        S.diagErr = "网络异常，建档未完成"; paint();
      });
    });

    A.app.querySelectorAll("[data-leads-sort]").forEach(function (b) {
      b.addEventListener("click", function () {
        var ns = b.getAttribute("data-leads-sort") === "newest" ? "newest" : "est";
        if (S.leadsSort === ns) return;
        S.leadsSort = ns;
        S.leadsOffset = 0;
        loadData(S.renderId, false);
      });
    });

    A.app.querySelectorAll("[data-leads-page]").forEach(function (b) {
      b.addEventListener("click", function () {
        var dir = b.getAttribute("data-leads-page");
        if (dir === "next" && S.leadsPage && S.leadsPage.hasMore) S.leadsOffset += 50;
        else if (dir === "prev") S.leadsOffset = Math.max(0, S.leadsOffset - 50);
        loadData(S.renderId, false);
      });
    });

    A.app.querySelectorAll("[data-lead-fill]").forEach(function (b) {
      b.addEventListener("click", function () {
        var lid = b.getAttribute("data-lead-fill");
        var ld = S.leads.find(function (x) { return x && x.id === lid; });
        if (!ld || ld.contested) return;
        S.form.victim = ld.victim || "";
        S.form.client = ld.safeClient || "";
        S.form.ticket = ld.id || "";
        S.diag = null; S.diagSnap = null; S.diagReqId = ""; S.diagErr = "";
        paint();
        var intake = A.app.querySelector(".tea-intake");
        if (intake && intake.scrollIntoView) { try { intake.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {} }
        var diagBtn = document.getElementById("rsq-btn-diag");
        if (diagBtn) diagBtn.click();
      });
    });

    A.app.querySelectorAll("[data-lead-rej]").forEach(function (b) {
      b.addEventListener("click", function () {
        var lid = b.getAttribute("data-lead-rej");
        if (!lid || S.leadBusy[lid]) return;
        if (!window.confirm("确认忽略并归档申请 " + lid + " 吗？归档后该地址可重新提交。")) return;
        S.leadBusy[lid] = true;
        paint();
        apiPost({ action: "update_lead", leadId: lid, status: "rejected" }).then(function (j) {
          delete S.leadBusy[lid];
          if (j && j.ok) {
            addLog("已忽略归档群体申请 " + lid);
            loadData(S.renderId, true);
          } else {
            addLog("❌ 归档失败：" + ((j && j.error) || "未知错误"));
            paint();
          }
        }).catch(function () {
          delete S.leadBusy[lid];
          addLog("❌ 网络异常，归档申请失败");
          paint();
        });
      });
    });

    A.app.querySelectorAll("[data-flt]").forEach(function (b) {
      b.addEventListener("click", function () {
        S.filter = b.getAttribute("data-flt") || "all";
        paint();
      });
    });

    A.app.querySelectorAll("[data-toggle]").forEach(function (el) {
      el.addEventListener("click", function () {
        var cid = el.getAttribute("data-toggle");
        S.expanded[cid] = !S.expanded[cid];
        paint();
        if (S.expanded[cid]) refreshOneCase(cid);
      });
    });

    A.app.querySelectorAll("[data-copy]").forEach(function (b) {
      b.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var txt = b.getAttribute("data-copy") || "";
        if (A.copyText) A.copyText(txt, b);
        else if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { b.textContent = "已复制"; setTimeout(function () { b.textContent = "复制"; }, 1200); });
      });
    });

    A.app.querySelectorAll("[data-case-st]").forEach(function (sel) {
      sel.addEventListener("change", function () {
        var cid = sel.getAttribute("data-case-st"), st = sel.value;
        var c = S.cases.find(function (x) { return x.id === cid; });
        if (st === "completed") {
          var balHint = (c && c.liveVault && c.liveVault.dai > 0) ? "\n⚠️ 当前金库仍有 " + fmtN(c.liveVault.dai, 2) + " DAI，建议先执行「紧急提回 V4 全部资产」再结案！" : "";
          if (!window.confirm("确认将案件 " + cid + " 标记为「已结案」吗？结案后页面将隐藏金库操作面板。" + balHint)) {
            sel.value = c ? c.status : "paused";
            return;
          }
        }
        apiPost({ action: "update_case", id: cid, status: st, expectedVersion: c ? (c.version || 1) : 1 }).then(function (j) {
          if (j && j.ok) {
            addLog("已更新案件 " + cid + " 状态为「" + (STATUS_META[st] ? STATUS_META[st].label : st) + "」");
            loadData(S.renderId, true);
          } else {
            addLog("❌ 更新状态失败：" + ((j && j.error) || "未知错误"));
            loadData(S.renderId, true);
          }
        }).catch(function () {
          addLog("❌ 网络异常，状态更新失败");
          loadData(S.renderId, true);
        });
      });
    });

    A.app.querySelectorAll("[data-v4-act]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var act = btn.getAttribute("data-v4-act"), cid = btn.getAttribute("data-cid");
        var c = S.cases.find(function (x) { return x.id === cid; });
        if (!c || !c.vault) return;
        try {
          if (act === "fund") {
            var inp = document.getElementById("rsq-fund-" + cid);
            var valStr = inp ? inp.value : "100";
            var wei = parseUnits(valStr, 18);
            if (wei <= BigInt(0)) throw new Error("存入金额必须大于 0");
            if (!PINNED_V4_VAULTS[String(c.vault).toLowerCase()]) {
              throw new Error("目标金库不在前端已审计白名单内，已拒绝存入！新金库部署后请先登记 PINNED_V4_VAULTS");
            }
            if (!window.confirm("转账核对：向 " + cid + " 金库转入 " + valStr + " DAI？\n完整金库地址（已通过白名单核验）：\n" + c.vault + "\n（系统将在签名前复核案件版本、金库绑定及链上 OWNER）")) return;
            sendOwnerTx({
              label: "向 " + cid + " 金库存入 " + valStr + " DAI",
              to: DAI_ADDR,
              data: SEL.TRANSFER + padAddr(c.vault) + padU256(wei),
              expectedOwner: c.owner,
              vaultAddr: c.vault,
              caseId: cid,
              caseVersion: c.version || 1
            });
          } else if (act === "set_res") {
            var inpR = document.getElementById("rsq-res-" + cid);
            var n = Number(inpR ? inpR.value : 250);
            if (!isFinite(n) || n < 10 || n > 2000) throw new Error("储备线须在 10~2000 DAI 之间");
            sendOwnerTx({
              label: "设置 " + cid + " 目标储备线为 " + n + " DAI",
              to: c.vault,
              data: SEL.SET_RES + padU256(parseUnits(String(n), 18)),
              expectedOwner: c.owner,
              vaultAddr: c.vault,
              caseId: cid,
              caseVersion: c.version || 1
            });
          } else if (act === "toggle_act" || act === "toggle_otc") {
            var tgtRaw = btn.getAttribute("data-target");
            if (tgtRaw !== "0" && tgtRaw !== "1") throw new Error("当前开关状态未知，请先刷新");
            var targetPaused = tgtRaw === "1";
            var isAct = act === "toggle_act";
            sendOwnerTx({
              label: (targetPaused ? "暂停 " : "恢复 ") + cid + (isAct ? " 自动激活" : " 自动 OTC"),
              to: c.vault,
              data: (isAct ? SEL.SET_ACT_P : SEL.SET_OTC_P) + padU256(targetPaused ? 1 : 0),
              expectedOwner: c.owner,
              vaultAddr: c.vault,
              caseId: cid,
              caseVersion: c.version || 1,
              toggleSel: isAct ? SEL.ACT_PAUSED : SEL.OTC_PAUSED,
              targetPaused: targetPaused
            });
          } else if (act === "withdraw_all") {
            if (!window.confirm("高危确认：确定紧急提回 " + cid + " 金库内的全部 DAI 与待卖代币至老板钱包 " + (c.owner || S.owner) + " 吗？\n目标金库：" + c.vault)) return;
            sendOwnerTx({
              label: "紧急提回 " + cid + " 金库全部资产",
              to: c.vault,
              data: SEL.WITHDRAW_ALL,
              expectedOwner: c.owner,
              vaultAddr: c.vault,
              caseId: cid,
              caseVersion: c.version || 1,
              allowCompletedWithdraw: true
            });
          }
        } catch (e) {
          addLog("⚠️ " + String((e && e.message) || e));
        }
      });
    });
  }

  function render(id) {
    S.renderId = id;
    S.diagBusy = false;
    S.diagSeq++;
    syncBodyClass();
    var k = key();
    if (!k) {
      clearSensitiveState();
      A.app.innerHTML = '<main class="tea-rescue" data-nolang="1"><section class="card"><h1>被盗资产抢回控制台</h1><p class="note">本页面仅限站长后台使用。请先前往 <a href="#/feedback/admin">工单后台</a> 验证一次口令后返回。</p></section></main>';
      return;
    }
    if (S.authKey && S.authKey !== k) clearSensitiveState();
    if (!S.loaded || !S.authed) {
      A.app.innerHTML = '<main class="tea-rescue" data-nolang="1"><section class="card">' + renderCompactAdminBar() + '<h1>被盗资产抢回控制台</h1><p class="muted" style="margin-top:12px">⏳ 正在同步链上 V4 金库与案件状态…</p></section></main>';
    } else {
      paint();
    }
    loadData(id, false);
  }

  A.pages.rescue = render;
})();
