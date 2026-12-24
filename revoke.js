// 🛡️ 多链高危授权安全检测 & 一键撤销（#/revoke 与别名 #/butter · 入口：☰ 更多 → 官方助手）
// 专注检测 2026-12-24 Butter Network Router V3.0 / V3.1 历史代币授权，支持 6 条 EVM 公链并发实查 + 自定义代币补查 + 链上标准 approve(spender, 0) 一键撤销
// 严格 fail-closed：仅当链上回执成功且复读 allowance 确认为 0（verified===true）才标已撤销；所有异步请求绑定 scanSeq + owner 防止跨钱包污染
(function () {
  "use strict";
  var A = window.AIL;
  var accCb = null;
  try {
    if (A.wallets && A.wallets.onAccounts) {
      A.wallets.onAccounts(function (accs) {
        try { if (accCb) accCb(accs); } catch (e) {}
      });
    }
  } catch (e) {}

  var SPENDER_ALLOWLIST = {
    "0xee030ec6f4307411607e55acd08e628ae6655b86": "Butter Network Router V3.0",
    "0xee0319cf0bca5d09333f9f6277743e8de31bd69a": "Butter Network Router V3.1"
  };

  var CHAINS = [
    {
      key: "polygon", id: 137, hex: "0x89", name: "Polygon", short: "POL", gas: "POL", color: "#7B3FE4",
      rpcs: ["https://polygon-bor-rpc.publicnode.com"], scan: "https://polygonscan.com",
      addParams: { chainId: "0x89", chainName: "Polygon Mainnet", nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 }, rpcUrls: ["https://polygon-bor-rpc.publicnode.com"], blockExplorerUrls: ["https://polygonscan.com"] }
    },
    {
      key: "bsc", id: 56, hex: "0x38", name: "BSC 币安链", short: "BSC", gas: "BNB", color: "#D19A00",
      rpcs: ["https://bsc-rpc.publicnode.com"], scan: "https://bscscan.com",
      addParams: { chainId: "0x38", chainName: "BNB Smart Chain", nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 }, rpcUrls: ["https://bsc-rpc.publicnode.com"], blockExplorerUrls: ["https://bscscan.com"] }
    },
    {
      key: "ethereum", id: 1, hex: "0x1", name: "Ethereum", short: "ETH", gas: "ETH", color: "#4E68D8",
      rpcs: ["https://ethereum-rpc.publicnode.com"], scan: "https://etherscan.io",
      addParams: { chainId: "0x1", chainName: "Ethereum Mainnet", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://ethereum-rpc.publicnode.com"], blockExplorerUrls: ["https://etherscan.io"] }
    },
    {
      key: "arbitrum", id: 42161, hex: "0xa4b1", name: "Arbitrum", short: "ARB", gas: "ETH", color: "#2874C8",
      rpcs: ["https://arbitrum-one-rpc.publicnode.com"], scan: "https://arbiscan.io",
      addParams: { chainId: "0xa4b1", chainName: "Arbitrum One", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://arbitrum-one-rpc.publicnode.com"], blockExplorerUrls: ["https://arbiscan.io"] }
    },
    {
      key: "base", id: 8453, hex: "0x2105", name: "Base", short: "BASE", gas: "ETH", color: "#1A5CFF",
      rpcs: ["https://base-rpc.publicnode.com"], scan: "https://basescan.org",
      addParams: { chainId: "0x2105", chainName: "Base", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://base-rpc.publicnode.com"], blockExplorerUrls: ["https://basescan.org"] }
    },
    {
      key: "optimism", id: 10, hex: "0xa", name: "Optimism", short: "OP", gas: "ETH", color: "#D92D3A",
      rpcs: ["https://optimism-rpc.publicnode.com"], scan: "https://optimistic.etherscan.io",
      addParams: { chainId: "0xa", chainName: "OP Mainnet", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://optimism-rpc.publicnode.com"], blockExplorerUrls: ["https://optimistic.etherscan.io"] }
    }
  ];
  var CHAIN_MAP = {};
  var CHAIN_INDEX = {};
  CHAINS.forEach(function (c, idx) { CHAIN_MAP[c.key] = c; CHAIN_INDEX[c.key] = idx; });

  var TRON_ADDRS = [
    { label: "Butter Router V3.0（极危）", addr: "TPYm4fQJxmoBuhAbNWCBx2ehzhVJ1fxFNP" },
    { label: "Butter Router V3.1", addr: "TRXHvKozuwbyRZLyPShscieHfGduwvsBFo" },
    { label: "Butter Bridge V3.1", addr: "TXsDYB9ovFEFg4cja6gn1t1tpmrnSbYhHA" }
  ];

  var SHARE_URL = "https://ailgns.dev/#/revoke";
  var SHARE_TEXT = "🚨 安全提醒：第三方跨链协议 Butter Network Router 合约被黑客利用旧授权盗币（OKX 等钱包默认跨链可能用过）！\n" +
    "免费 2 秒一键自查 Polygon / BSC / ETH / Arbitrum / Base / Optimism 六链是否留有高危授权（免连钱包免签名），查到可直接一键撤销 👉 " + SHARE_URL + "\n" +
    "（注：AiLGNS 平台从未接入该合约，Anubis 链 0 风险，请曾在外链跨过链的朋友立刻自查！）";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function lc(s) { return String(s || "").trim().toLowerCase(); }
  function isAddr(s) { return /^0x[0-9a-f]{40}$/i.test(String(s || "").trim()); }
  function shortAddr(a) { return a && a.length >= 12 ? a.slice(0, 6) + "…" + a.slice(-4) : String(a || ""); }
  function pad32(addr) { return lc(addr).replace(/^0x/, "").padStart(64, "0"); }
  function parseChainId(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : -1;
    var s = String(v || "").trim();
    if (!s) return -1;
    return /^0x/i.test(s) ? parseInt(s, 16) : parseInt(s, 10);
  }
  function isReceiptSuccess(rc) {
    if (!rc) return false;
    var st = rc.status;
    return st === "0x1" || st === "0x01" || st === 1 || st === true || st === "1";
  }
  function isReceiptFailed(rc) {
    if (!rc) return false;
    var st = rc.status;
    return st === "0x0" || st === "0x00" || st === 0 || st === false || st === "0";
  }
  function riskKey(ownerAddr, r) {
    return [lc(ownerAddr), r.chain, lc(r.tokenAddr), lc(r.spenderAddr)].join(":");
  }
  function customTokKey(ownerAddr, chainKey, tokenAddr) {
    return [lc(ownerAddr), chainKey, lc(tokenAddr)].join(":");
  }
  function sortRisks(list) {
    return (list || []).sort(function (x, y) {
      if (Boolean(x.hasBalance) !== Boolean(y.hasBalance)) return x.hasBalance ? -1 : 1;
      if (x.severity !== y.severity) return x.severity === "critical" ? -1 : 1;
      if (Boolean(x.unlimited) !== Boolean(y.unlimited)) return x.unlimited ? -1 : 1;
      var ix = CHAIN_INDEX[x.chain];
      var iy = CHAIN_INDEX[y.chain];
      return (ix == null ? 99 : ix) - (iy == null ? 99 : iy);
    });
  }
  function fetchRevokeApi(qs, timeoutMs, label) {
    return withTimeout(
      fetch("/api/revoke?" + qs, { cache: "no-store" })
        .then(function (r) { return r.json().then(function (j) { return { status: r.status, j: j }; }); }),
      timeoutMs || 22000,
      label || "检测接口超时"
    );
  }
  function withTimeout(p, ms, label) {
    var timer;
    return Promise.race([
      p,
      new Promise(function (_, rej) {
        timer = setTimeout(function () { rej(new Error(label || "请求超时")); }, ms);
      })
    ]).then(function (v) { clearTimeout(timer); return v; }, function (e) { clearTimeout(timer); throw e; });
  }

  function copyText(txt, btn) {
    var done = function () {
      if (!btn) return;
      var orig = btn.getAttribute("data-orig") || btn.textContent;
      btn.setAttribute("data-orig", orig);
      btn.textContent = "✅ 已复制";
      setTimeout(function () { if (document.body.contains(btn)) btn.textContent = orig; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, function () { fallbackCopy(txt, done); });
    } else {
      fallbackCopy(txt, done);
    }
  }
  function fallbackCopy(txt, cb) {
    try {
      var ta = document.createElement("textarea");
      ta.value = txt;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:-9999px;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      if (cb) cb();
    } catch (e) {}
  }

  function isUserCancelErr(e) {
    var msg = String((e && (e.shortMessage || e.message || (e.data && e.data.message))) || e || "");
    var code = e && (e.code || (e.data && e.data.originalError && e.data.originalError.code));
    return code === 4001 || /4001|user rejected|user denied|cancel/i.test(msg);
  }

  function niceErr(e) {
    var msg = String((e && (e.shortMessage || e.message || (e.data && e.data.message))) || e || "操作失败");
    if (isUserCancelErr(e)) return "你取消了钱包确认，未发起交易";
    if (/insufficient funds|gas required exceeds/i.test(msg)) return "该链原生 Gas 币不足，请先留少量 Gas 再撤销";
    if (/unrecognized chain|4902/i.test(msg)) return "钱包尚未添加该公链网络，请在钱包中允许添加网络后重试";
    return msg.slice(0, 120);
  }

  function ensureChain(eth, chainInfo) {
    return withTimeout(A.wallets.ask(eth, { method: "eth_chainId" }), 12000, "读取当前网络超时").then(function (cur) {
      if (parseChainId(cur) === chainInfo.id) return true;
      return withTimeout(A.wallets.ask(eth, {
        method: "wallet_switchEthereumChain",
        params: [{ chainId: chainInfo.hex }]
      }), 25000, "切换网络超时").catch(function (err) {
        var code = err && (err.code || (err.data && err.data.originalError && err.data.originalError.code));
        if (code === 4902 || /unrecognized chain|4902|not added/i.test(String((err && err.message) || ""))) {
          return withTimeout(A.wallets.ask(eth, {
            method: "wallet_addEthereumChain",
            params: [chainInfo.addParams]
          }), 25000, "添加网络超时");
        }
        throw err;
      }).then(function () {
        return withTimeout(A.wallets.ask(eth, { method: "eth_chainId" }), 12000, "复核网络超时").then(function (after) {
          if (parseChainId(after) !== chainInfo.id) {
            throw new Error("请先在钱包中手动切换到 " + chainInfo.name + "（Chain ID " + chainInfo.id + "）后再点撤销");
          }
          return true;
        });
      });
    });
  }

  function rpcCallFallback(rpcs, method, params, timeoutMs) {
    var i = 0;
    function step() {
      if (i >= rpcs.length) return Promise.reject(new Error("RPC 节点不可用"));
      var url = rpcs[i++];
      return withTimeout(fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j || j.error) throw new Error((j && j.error && j.error.message) || "RPC_ERR");
        return j.result;
      }), timeoutMs || 6000, "RPC 超时").catch(function () { return step(); });
    }
    return step();
  }

  // 严格链上归零复核：先查同链钱包节点，再查 /api/revoke，再查备用公共 RPC；重试 3 次，只有确认返回 32 字节全零才返回 verified:true
  function verifyZeroOnChain(eth, chainInfo, owner, tokenAddr, spenderAddr) {
    var callData = "0xdd62ed3e" + pad32(owner) + pad32(spenderAddr);
    var attempt = 0;
    function tryOnce() {
      attempt++;
      // 1) 优先同链钱包节点（避免公共 RPC 滞后 1 个块）
      var pWallet = withTimeout(A.wallets.ask(eth, { method: "eth_chainId" }), 4000, "chainId")
        .then(function (cid) {
          if (parseChainId(cid) !== chainInfo.id) throw new Error("DIFF_CHAIN");
          return withTimeout(A.wallets.ask(eth, { method: "eth_call", params: [{ to: tokenAddr, data: callData }, "latest"] }), 6000, "eth_call");
        })
        .then(function (hex) {
          if (typeof hex !== "string" || !/^0x[0-9a-f]{64}$/i.test(hex)) throw new Error("BAD_HEX");
          return /^0x0{64}$/.test(hex) ? "ZERO" : "NONZERO";
        });
      // 2) 兜底后端 /api/revoke 实时查询（禁用缓存）
      var pApi = function () {
        return fetchRevokeApi(
          "a=" + encodeURIComponent(owner) + "&chain=" + encodeURIComponent(chainInfo.key) + "&token=" + encodeURIComponent(tokenAddr),
          8000,
          "复核接口超时"
        ).then(function (res) {
          var j = res && res.j;
          if (!j || !j.ok) throw new Error("API_NOT_OK");
          var still = (j.risks || []).some(function (x) { return lc(x.spenderAddr) === lc(spenderAddr); });
          return still ? "NONZERO" : "ZERO";
        });
      };
      // 3) 再兜底公共多节点直查
      var pRpc = function () {
        return rpcCallFallback(chainInfo.rpcs, "eth_call", [{ to: tokenAddr, data: callData }, "latest"], 6000)
          .then(function (hex) {
            if (typeof hex !== "string" || !/^0x[0-9a-f]{64}$/i.test(hex)) throw new Error("BAD_RPC_HEX");
            return /^0x0{64}$/.test(hex) ? "ZERO" : "NONZERO";
          });
      };
      return pWallet.catch(pApi).catch(pRpc).then(function (status) {
        if (status === "ZERO") return { verified: true, stillNonZero: false };
        if (attempt < 3) {
          return new Promise(function (ok) { setTimeout(ok, 1600); }).then(tryOnce);
        }
        return { verified: false, stillNonZero: true };
      }).catch(function () {
        if (attempt < 3) {
          return new Promise(function (ok) { setTimeout(ok, 1600); }).then(tryOnce);
        }
        return { verified: false, stillNonZero: false };
      });
    }
    return tryOnce();
  }

  function waitTxAndVerifyZero(eth, chainInfo, txHash, owner, tokenAddr, spenderAddr) {
    var deadline = Date.now() + 90000;
    function poll() {
      // 若用户中途切链导致钱包返回 null，同样补查直连公共 RPC，绝不误判卡死
      var pRec = withTimeout(A.wallets.ask(eth, { method: "eth_getTransactionReceipt", params: [txHash] }), 6000, "receipt")
        .catch(function () { return null; })
        .then(function (rc) {
          if (rc && rc.blockNumber) return rc;
          return rpcCallFallback(chainInfo.rpcs, "eth_getTransactionReceipt", [txHash], 6000).catch(function () { return null; });
        });
      return pRec.then(function (rc) {
        if (rc && rc.blockNumber) {
          if (isReceiptFailed(rc) || !isReceiptSuccess(rc)) {
            var revErr = new Error("链上撤销交易执行失败（reverted），授权尚未取消，请重试");
            revErr.clearPending = true;
            throw revErr;
          }
          return verifyZeroOnChain(eth, chainInfo, owner, tokenAddr, spenderAddr).then(function (v) {
            if (v.stillNonZero) {
              var nzErr = new Error("交易已上链但链上复读授权仍不为 0，请点击重新检测并重试撤销");
              nzErr.clearPending = true;
              throw nzErr;
            }
            return { txHash: txHash, verified: v.verified === true, pending: v.verified !== true };
          });
        }
        if (Date.now() > deadline) return { txHash: txHash, verified: false, pending: true };
        return new Promise(function (ok) { setTimeout(ok, 2200); }).then(poll);
      });
    }
    return poll();
  }

  function renderRevoke(id, routeArg) {
    var appEl = document.getElementById("app");
    if (!appEl) return;
    appEl.innerHTML = '<div id="rv-root"></div>';
    var root = document.getElementById("rv-root");
    if (!root) return;
    var alive = function () { return (A.isCurrent ? A.isCurrent(id) : true) && !!document.getElementById("rv-root"); };

    var initialQuery = String(routeArg || "").trim();
    if (!isAddr(initialQuery) && !/^[^\s./@]+\.ailgns$/i.test(initialQuery)) initialQuery = "";

    var state = {
      wallet: lc((A.wallets && A.wallets.account && A.wallets.account()) || ""),
      query: initialQuery,
      scanSeq: 0,         // 递增扫描版本号：彻底隔离并发重扫/单链重试/跨钱包撤销回调
      customSeq: 0,       // 独立自定义补查版本号
      retrySeq: 0,        // 独立单链重试版本号
      rescanSeq: 0,       // 独立单行复查版本号
      mutateSeq: 0,       // 撤销变更版本号：撤销启动/确认时递增，拒绝旧查询响应覆盖最新撤销态
      scanning: false,
      retryingChain: "",
      rescanningKey: "",
      err: "",
      data: null,
      revokedMap: {},     // owner:chain:token:spender -> { txHash, scanTx } (严格仅存 verified===true)
      pendingMap: {},     // owner:chain:token:spender -> { txHash, scanTx } (未确认/未核验归零，仍留在风险列表)
      customWatched: {},  // owner:chain:token -> { owner, chain, tokenAddr, lastRisks } (持久化自定义高危代币，重扫必同步复查)
      customFailedMap: {},// owner:chain:token -> true (自定义代币复查失败时强制 fail-closed，绝不误标安全)
      busyKey: "",        // 当前正在撤销的 owner:chain:token:spender
      batchRunning: false,
      batchMsg: "",
      customChain: "polygon",
      customToken: "",
      customBusy: false,
      customErr: "",
      customOkMsg: "",
      openSec: { custom: false, tron: false, share: false }
    };

    function curOwner() { return (state.data && state.data.addr) ? lc(state.data.addr) : ""; }
    function isAnyBusy() {
      return Boolean(state.busyKey || state.batchRunning || state.customBusy || state.retryingChain || state.rescanningKey);
    }

    function mergeRisksDedup(ownerAddr, baseList, incomingList, clearRevoked) {
      var map = {};
      var order = [];
      function put(item, isIncoming) {
        if (!item) return;
        var k = riskKey(ownerAddr, item);
        if (!Object.prototype.hasOwnProperty.call(map, k)) {
          order.push(k);
          map[k] = item;
        } else if (isIncoming) {
          map[k] = item;
        }
        if (isIncoming && clearRevoked) delete state.revokedMap[k];
      }
      (baseList || []).forEach(function (x) { put(x, false); });
      (incomingList || []).forEach(function (x) { put(x, true); });
      return sortRisks(order.map(function (k) { return map[k]; }));
    }

    function countCustomFailedFor(ow) {
      if (!ow) return 0;
      var pfx = ow + ":";
      return Object.keys(state.customFailedMap).filter(function (k) { return k.indexOf(pfx) === 0; }).length;
    }

    function recomputeSummary(d, ow) {
      if (!d) return;
      var chains = d.chains || [];
      var risks = d.risks || [];
      var failCnt = chains.filter(function (c) { return !c.ok; }).length;
      var customFailCnt = countCustomFailedFor(ow);
      var checkedSum = chains.reduce(function (s, c) { return s + (c.checked || 0); }, 0);
      d.summary = {
        totalChains: chains.length,
        okChains: chains.length - failCnt,
        failedChains: failCnt,
        customFailedCount: customFailCnt,
        totalChecked: checkedSum,
        riskCount: risks.length,
        urgentCount: risks.filter(function (x) { return x.hasBalance; }).length,
        unknownBalCount: risks.filter(function (x) { return x.balKnown === false; }).length,
        safe: failCnt === 0 && customFailCnt === 0 && risks.length === 0
      };
    }

    function clearPendingForToken(ow, chainKey, tokenAddr, keepSpenderSet) {
      var pfx = customTokKey(ow, chainKey, tokenAddr) + ":";
      Object.keys(state.pendingMap).forEach(function (pk) {
        if (pk.indexOf(pfx) === 0 && (!keepSpenderSet || !keepSpenderSet[pk])) {
          delete state.pendingMap[pk];
        }
      });
    }

    function removeWatchedRisk(ow, chainKey, tokenAddr, spenderAddr) {
      var ctk = customTokKey(ow, chainKey, tokenAddr);
      var entry = state.customWatched[ctk];
      if (!entry) return;
      entry.lastRisks = (entry.lastRisks || []).filter(function (x) { return lc(x.spenderAddr) !== lc(spenderAddr); });
      // 若该代币仍带有 customFailedMap（上次双 spender 复查失败），绝不提前清除失败标记与追踪记录，须等双 spender 完整复查通过！
      if (!entry.lastRisks.length && !state.customFailedMap[ctk]) {
        delete state.customWatched[ctk];
      }
    }

    function activeRisks() {
      var ow = curOwner();
      if (!ow || !state.data || !Array.isArray(state.data.risks)) return [];
      var seen = {};
      var out = [];
      state.data.risks.forEach(function (r) {
        var k = riskKey(ow, r);
        if (!seen[k] && !state.revokedMap[k]) {
          seen[k] = 1;
          out.push(r);
        }
      });
      return out;
    }

    function verifiedCountForCurrent() {
      var ow = curOwner();
      if (!ow || !state.data || !Array.isArray(state.data.risks)) return 0;
      var seen = {};
      var cnt = 0;
      state.data.risks.forEach(function (r) {
        var k = riskKey(ow, r);
        if (!seen[k] && state.revokedMap[k]) {
          seen[k] = 1;
          cnt++;
        }
      });
      return cnt;
    }

    function makeFatalWalletErr(msg) {
      var e = new Error(msg);
      e.fatalWallet = true;
      return e;
    }

    function connectWalletForRevoke(needMatchOwner) {
      if (!A.wallets || !A.wallets.choose) {
        return Promise.reject(makeFatalWalletErr("未检测到 Web3 钱包插件，请在 OKX / TP / Bitget / MetaMask 钱包内置浏览器打开本页"));
      }
      var curEth = A.wallets.current && A.wallets.current();
      var p = curEth
        ? withTimeout(A.wallets.ask(curEth, { method: "eth_accounts" }), 8000, "读取钱包账户超时")
            .then(function (accs) {
              var a = lc(accs && accs[0]);
              if (isAddr(a)) { state.wallet = a; return { eth: curEth, acc: a }; }
              return withTimeout(A.wallets.ask(curEth, { method: "eth_requestAccounts" }), 90000, "钱包连接确认超时，请重试").then(function (a2) {
                var aa = lc(a2 && a2[0]);
                if (!isAddr(aa)) throw makeFatalWalletErr("未获取到钱包地址");
                state.wallet = aa;
                return { eth: curEth, acc: aa };
              });
            })
        : withTimeout(A.wallets.choose(), 90000, "选择钱包超时，请重试").then(function (w) {
            if (!w || !w.provider) throw makeFatalWalletErr("未连接钱包");
            return withTimeout(A.wallets.ask(w.provider, { method: "eth_requestAccounts" }), 90000, "钱包连接确认超时，请重试").then(function (accs) {
              var a = lc(accs && accs[0]);
              if (!isAddr(a)) throw makeFatalWalletErr("未获取到钱包地址");
              state.wallet = a;
              return { eth: w.provider, acc: a };
            });
          });
      return p.then(function (res) {
        if (needMatchOwner && lc(res.acc) !== lc(needMatchOwner)) {
          throw makeFatalWalletErr("当前连接钱包（" + shortAddr(res.acc) + "）与被检测钱包（" + shortAddr(needMatchOwner) + "）不一致，请在钱包里切换到 " + shortAddr(needMatchOwner) + " 后再撤销！");
        }
        return res;
      }).catch(function (e) {
        // 钱包断连、账户读取/连接超时等统一标为 fatalWallet，批量撤销立即中止并保留真实报错
        if (e && !isUserCancelErr(e)) e.fatalWallet = true;
        throw e;
      });
    }

    function runScan(rawTarget) {
      if (state.busyKey || state.batchRunning) {
        state.batchMsg = "⏳ 正在撤销授权并等待链上确认，请稍候完成后再切换钱包检测";
        paint();
        return;
      }
      var target = String(rawTarget != null ? rawTarget : state.query).trim();
      state.query = target;
      var seq = ++state.scanSeq;
      state.customSeq++;
      state.retrySeq++;
      state.rescanSeq++;
      state.data = null;
      state.retryingChain = "";
      state.rescanningKey = "";
      state.customBusy = false;
      state.batchMsg = "";
      state.customErr = "";
      state.customOkMsg = "";
      if (!target) {
        state.scanning = false;
        state.err = "请先输入 0x 钱包地址或 .ailgns 域名，或点「连接钱包一键自查」";
        paint();
        return;
      }
      if (!isAddr(target) && !/^[^\s./@]+\.ailgns$/i.test(target)) {
        state.scanning = false;
        state.err = "格式不对：请输入 0x 开头 42 位钱包地址，或已注册的 .ailgns 域名";
        paint();
        return;
      }
      state.scanning = true;
      state.err = "";
      paint();

      fetchRevokeApi("a=" + encodeURIComponent(target), 22000, "检测接口超时").then(function (res) {
        if (!alive() || state.scanSeq !== seq) return;
        if (!res.j || !res.j.ok) {
          state.scanning = false;
          state.err = (res.j && res.j.error) || "检测失败，请稍后重试";
          state.data = null;
          paint();
          return;
        }
        var d = res.j;
        var ow = lc(d.addr);
        var watchedList = Object.keys(state.customWatched)
          .filter(function (k) { return state.customWatched[k] && state.customWatched[k].owner === ow; })
          .map(function (k) { return { key: k, entry: state.customWatched[k] }; });

        var customPromise = watchedList.length
          ? Promise.all(watchedList.map(function (w) {
              return fetchRevokeApi(
                "a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(w.entry.chain) + "&token=" + encodeURIComponent(w.entry.tokenAddr),
                22000,
                "自定义代币复查超时"
              ).then(function (r) { return { w: w, j: r && r.j }; }).catch(function () { return { w: w, j: null }; });
            }))
          : Promise.resolve([]);

        return customPromise.then(function (customResults) {
          if (!alive() || state.scanSeq !== seq) return;
          state.scanning = false;

          var customLiveRisks = [];
          var okChainSet = {};
          (d.chains || []).forEach(function (c) { if (c.ok) okChainSet[c.chain] = 1; });

          customResults.forEach(function (cr) {
            var ctk = cr.w.key;
            var entry = cr.w.entry;
            var j = cr.j;
            if (j && j.ok) {
              delete state.customFailedMap[ctk];
              if (j.risks && j.risks.length) {
                entry.lastRisks = j.risks;
                var keepSet = {};
                j.risks.forEach(function (x) {
                  customLiveRisks.push(x);
                  keepSet[riskKey(ow, x)] = 1;
                });
                clearPendingForToken(ow, entry.chain, entry.tokenAddr, keepSet);
              } else {
                // 该自定义代币单独复查明确归零，才允许清除追踪与待确认状态
                delete state.customWatched[ctk];
                clearPendingForToken(ow, entry.chain, entry.tokenAddr, null);
              }
            } else {
              // Fail-Closed：自定义代币复查失败时完整保留原风险与 pending，绝不误标安全
              state.customFailedMap[ctk] = true;
              (entry.lastRisks || []).forEach(function (x) { customLiveRisks.push(x); });
            }
          });

          d.risks = mergeRisksDedup(ow, d.risks || [], customLiveRisks, true);
          var liveSet = {};
          d.risks.forEach(function (x) {
            var lk = riskKey(ow, x);
            liveSet[lk] = 1;
            delete state.revokedMap[lk];
          });

          // 仅对本次已成功扫完的预设公链上、非追踪中自定义代币的 pendingMap 执行归零清理
          Object.keys(state.pendingMap).forEach(function (pk) {
            if (pk.indexOf(ow + ":") !== 0 || liveSet[pk]) return;
            var parts = pk.split(":");
            var chKey = parts[1] || "";
            var tokAddr = parts[2] || "";
            var ctk = customTokKey(ow, chKey, tokAddr);
            if (state.customWatched[ctk] || state.customFailedMap[ctk]) return;
            if (okChainSet[chKey]) delete state.pendingMap[pk];
          });

          recomputeSummary(d, ow);
          state.data = d;
          state.err = "";
          paint();
        });
      }).catch(function (e) {
        if (!alive() || state.scanSeq !== seq) return;
        state.scanning = false;
        state.data = null;
        state.err = "网络请求失败（" + niceErr(e) + "），请点击重试";
        paint();
      });
    }

    function retryFailedChains(onlyChainKey) {
      var ow = curOwner();
      if (!ow || state.scanning || isAnyBusy()) return;
      var targets = onlyChainKey
        ? [onlyChainKey]
        : (state.data.chains || []).filter(function (c) { return !c.ok; }).map(function (c) { return c.chain; });
      if (!targets.length) return;
      var seq = state.scanSeq;
      var rSeq = ++state.retrySeq;
      var mSeq = state.mutateSeq;
      var snapData = state.data;
      state.retryingChain = onlyChainKey || "all";
      paint();
      Promise.all(targets.map(function (ck) {
        return fetchRevokeApi("a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(ck), 22000, "单链重试超时")
          .then(function (r) { return r && r.j; })
          .catch(function () { return null; });
      })).then(function (list) {
        if (state.retrySeq === rSeq) state.retryingChain = "";
        if (!alive() || state.scanSeq !== seq || state.mutateSeq !== mSeq || state.data !== snapData) { paint(); return; }
        var cur = state.data;
        list.forEach(function (res, i) {
          if (!res || !res.ok || lc(res.addr) !== ow || !Array.isArray(res.chains) || !res.chains.length) return;
          var ck = targets[i];
          var newCh = res.chains[0];
          cur.chains = (cur.chains || []).map(function (c) { return c.chain === ck ? newCh : c; });
          if (newCh.ok) {
            var kept = (cur.risks || []).filter(function (x) { return x.chain !== ck || x.custom; });
            cur.risks = mergeRisksDedup(ow, kept, res.risks || [], true);
            var chLive = {};
            cur.risks.forEach(function (x) { if (x.chain === ck) chLive[riskKey(ow, x)] = 1; });
            Object.keys(state.pendingMap).forEach(function (pk) {
              if (pk.indexOf(ow + ":" + ck + ":") !== 0 || chLive[pk]) return;
              var parts = pk.split(":");
              var ctk = customTokKey(ow, ck, parts[2] || "");
              if (!state.customWatched[ctk] && !state.customFailedMap[ctk]) delete state.pendingMap[pk];
            });
          } else if (res.risks && res.risks.length) {
            cur.risks = mergeRisksDedup(ow, cur.risks || [], res.risks, true);
          }
        });
        recomputeSummary(cur, ow);
        paint();
      });
    }

    function rescanCustomRisk(r) {
      var ow = curOwner();
      if (!ow || !r || state.scanning || isAnyBusy()) return;
      var k = riskKey(ow, r);
      var ctk = customTokKey(ow, r.chain, r.tokenAddr);
      var seq = state.scanSeq;
      var rcSeq = ++state.rescanSeq;
      var mSeq = state.mutateSeq;
      var snapData = state.data;
      state.rescanningKey = k;
      state.batchMsg = "正在链上复查 " + r.chainName + " · " + r.tokenSym + " 授权是否归零…";
      paint();
      fetchRevokeApi(
        "a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(r.chain) + "&token=" + encodeURIComponent(r.tokenAddr),
        22000,
        "自定义代币复查超时"
      ).then(function (res) {
        if (state.rescanSeq === rcSeq) state.rescanningKey = "";
        if (!alive() || state.scanSeq !== seq || state.mutateSeq !== mSeq || state.data !== snapData) { paint(); return; }
        var j = res && res.j;
        if (!j || !j.ok) {
          state.batchMsg = "❌ " + r.tokenSym + " 链上复查失败（" + ((j && j.error) || "节点超时") + "），为防漏报仍保留风险项，请重试";
          paint();
          return;
        }
        delete state.customFailedMap[ctk];
        var otherRisks = (state.data.risks || []).filter(function (x) {
          return !(x.chain === r.chain && lc(x.tokenAddr) === lc(r.tokenAddr));
        });
        if (j.risks && j.risks.length) {
          state.customWatched[ctk] = { owner: ow, chain: r.chain, tokenAddr: lc(r.tokenAddr), lastRisks: j.risks };
          var liveTokenSet = {};
          j.risks.forEach(function (x) {
            var xk = riskKey(ow, x);
            liveTokenSet[xk] = 1;
            delete state.revokedMap[xk];
          });
          // 仅清除已确认归零的 spender 的 pendingMap，保留其他仍在途待确认 spender 的 pending 状态
          clearPendingForToken(ow, r.chain, r.tokenAddr, liveTokenSet);
          state.data.risks = mergeRisksDedup(ow, otherRisks, j.risks, true);
          state.batchMsg = liveTokenSet[k]
            ? ("❌ 链上复查 " + r.tokenSym + " 授权仍不为 0，请等待交易上链或重新撤销！")
            : ("✅ 链上已确认 " + r.tokenSym + " 对 " + r.spenderName + " 授权归零（该代币另有其他风险待处理）");
        } else {
          delete state.customWatched[ctk];
          clearPendingForToken(ow, r.chain, r.tokenAddr, null);
          state.data.risks = otherRisks;
          state.batchMsg = "✅ 链上复查确认 " + r.chainName + " · " + r.tokenSym + " 对 Butter 授权已全部归零！";
        }
        recomputeSummary(state.data, ow);
        paint();
      }).catch(function (e) {
        if (state.rescanSeq === rcSeq) state.rescanningKey = "";
        if (!alive() || state.scanSeq !== seq || state.mutateSeq !== mSeq || state.data !== snapData) { paint(); return; }
        state.batchMsg = "❌ " + r.tokenSym + " 链上复查超时（" + niceErr(e) + "），仍保留待确认状态，请稍后重试";
        paint();
      });
    }

    function runCustomCheck() {
      var ow = curOwner();
      if (!ow) {
        state.customErr = "请先在上方输入并检测钱包地址";
        paint();
        return;
      }
      if (state.scanning || isAnyBusy()) return;
      var tok = lc(state.customToken);
      if (!isAddr(tok)) {
        state.customErr = "请输入有效的 0x 开头 42 位代币合约地址";
        paint();
        return;
      }
      var chKey = state.customChain;
      var ctk = customTokKey(ow, chKey, tok);
      var seq = state.scanSeq;
      var cSeq = ++state.customSeq;
      var mSeq = state.mutateSeq;
      var snapData = state.data;
      state.customBusy = true;
      state.customErr = "";
      state.customOkMsg = "";
      paint();
      fetchRevokeApi(
        "a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(chKey) + "&token=" + encodeURIComponent(tok),
        22000,
        "自定义代币查询超时"
      ).then(function (res) {
        if (state.customSeq === cSeq) state.customBusy = false;
        if (!alive() || state.scanSeq !== seq || state.mutateSeq !== mSeq || state.data !== snapData) { paint(); return; }
        var j = res && res.j;
        if (!j || !j.ok) {
          state.customErr = (j && j.error) || "查询失败，请核对公链与代币合约地址";
        } else if (j.risks && j.risks.length) {
          delete state.customFailedMap[ctk];
          state.customWatched[ctk] = { owner: ow, chain: chKey, tokenAddr: tok, lastRisks: j.risks };
          var keepSet = {};
          j.risks.forEach(function (x) {
            var xk = riskKey(ow, x);
            keepSet[xk] = 1;
            delete state.revokedMap[xk];
          });
          clearPendingForToken(ow, chKey, tok, keepSet);
          var baseOther = (state.data.risks || []).filter(function (x) {
            return !(x.chain === chKey && lc(x.tokenAddr) === tok);
          });
          state.data.risks = mergeRisksDedup(ow, baseOther, j.risks, true);
          recomputeSummary(state.data, ow);
          state.customOkMsg = "🚨 发现 " + j.risks.length + " 条 " + j.tokenSym + " 对 Butter 合约的授权，已更新至上方风险列表，请立即撤销！";
        } else {
          // 明确核验归零：同步移除该代币旧风险记录与待确认状态，避免页面结果矛盾
          delete state.customWatched[ctk];
          delete state.customFailedMap[ctk];
          clearPendingForToken(ow, chKey, tok, null);
          state.data.risks = (state.data.risks || []).filter(function (x) {
            return !(x.chain === chKey && lc(x.tokenAddr) === tok);
          });
          recomputeSummary(state.data, ow);
          state.customOkMsg = "✅ 已核验 " + j.chainName + " 上的 " + j.tokenSym + "（余额 " + j.balFmt + "）：对 Butter V3.0 / V3.1 授权均为 0，安全！";
        }
        paint();
      }).catch(function (e) {
        if (state.customSeq === cSeq) state.customBusy = false;
        if (!alive() || state.scanSeq !== seq || state.mutateSeq !== mSeq) { paint(); return; }
        state.customErr = "自定义代币查询失败：" + niceErr(e);
        paint();
      });
    }

    function revokeSingle(r, fromBatch) {
      var targetOwner = curOwner();
      var blocked = fromBatch
        ? Boolean(state.scanning || state.busyKey || state.customBusy || state.retryingChain || state.rescanningKey)
        : Boolean(state.scanning || isAnyBusy());
      if (!r || !targetOwner || blocked) {
        return Promise.resolve({ ok: false, verified: false, userCancel: false, fatalWallet: false });
      }
      var spL = lc(r.spenderAddr);
      var tokL = lc(r.tokenAddr);
      var chInfo = CHAIN_MAP[r.chain];
      if (!SPENDER_ALLOWLIST[spL] || !isAddr(tokL) || !chInfo) {
        state.batchMsg = "安全校检未通过：目标合约不在允许撤销名单中";
        paint();
        return Promise.resolve({ ok: false, verified: false, userCancel: false, fatalWallet: false });
      }
      var seq = state.scanSeq;
      var k = riskKey(targetOwner, r);
      state.mutateSeq++;
      state.busyKey = k;
      state.batchMsg = "正在准备撤销 " + chInfo.name + " · " + r.tokenSym + " 对 " + r.spenderName + " 的授权…";
      paint();

      return Promise.resolve().then(function () {
        return connectWalletForRevoke(targetOwner);
      }).then(function (w) {
        if (!alive() || state.scanSeq !== seq) throw new Error("SCAN_CHANGED");
        return ensureChain(w.eth, chInfo).then(function () {
          if (!alive() || state.scanSeq !== seq) throw new Error("SCAN_CHANGED");
          // 严格构造标准 ERC-20 approve(spender, 0) — 永不授权非零额度，并显式携带 chainId 防切链竞态
          var data = "0x095ea7b3" + pad32(spL) + "0000000000000000000000000000000000000000000000000000000000000000";
          state.batchMsg = "请在钱包确认撤销 " + chInfo.name + " · " + r.tokenSym + " 授权（额度将清零为 0，仅需少量 " + chInfo.gas + " Gas）…";
          paint();
          return withTimeout(A.wallets.ask(w.eth, {
            method: "eth_sendTransaction",
            params: [{ from: w.acc, to: tokL, data: data, value: "0x0", chainId: chInfo.hex }]
          }), 120000, "等待钱包签名确认超时，请检查钱包弹窗后重试").catch(function (txErr) {
            if (txErr && /超时/.test(String(txErr.message || ""))) txErr.fatalWallet = true;
            throw txErr;
          }).then(function (txHash) {
            if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash || ""))) {
              throw new Error("未拿到交易哈希，请在钱包记录确认是否已发出");
            }
            if (!alive() || state.scanSeq !== seq) throw new Error("SCAN_CHANGED");
            state.pendingMap[k] = { txHash: txHash, scanTx: chInfo.scan + "/tx/" + txHash };
            state.batchMsg = "撤销交易已发出（" + shortAddr(txHash) + "），正在等待链上出块并复核额度归零…";
            paint();
            return waitTxAndVerifyZero(w.eth, chInfo, txHash, targetOwner, tokL, spL);
          });
        });
      }).then(function (done) {
        if (!alive() || state.scanSeq !== seq || curOwner() !== targetOwner) {
          if (state.busyKey === k) state.busyKey = "";
          return { ok: false, verified: false, userCancel: false, fatalWallet: false };
        }
        state.busyKey = "";
        var scanTx = chInfo.scan + "/tx/" + done.txHash;
        if (done.verified === true && !done.pending) {
          state.mutateSeq++;
          delete state.pendingMap[k];
          state.revokedMap[k] = { txHash: done.txHash, scanTx: scanTx };
          removeWatchedRisk(targetOwner, r.chain, tokL, spL);
          recomputeSummary(state.data, targetOwner);
          state.batchMsg = "✅ 已链上确认撤销 " + chInfo.name + " · " + r.tokenSym + " 对 " + r.spenderName + " 的授权（额度已归零）！";
          paint();
          return { ok: true, verified: true, userCancel: false, fatalWallet: false };
        }
        // Fail-Closed：未出块确认或未复读归零，绝不写入 revokedMap、绝不从风险列表移除！
        state.pendingMap[k] = { txHash: done.txHash, scanTx: scanTx };
        state.batchMsg = "⏳ " + chInfo.name + " · " + r.tokenSym + " 交易已提交但暂未确认归零（切勿离开），请稍后点「复查归零」核验！";
        paint();
        return { ok: false, verified: false, userCancel: false, fatalWallet: false, pending: true };
      }).catch(function (e) {
        var changed = e && e.message === "SCAN_CHANGED";
        if (state.busyKey === k) state.busyKey = "";
        if (!alive() || changed || state.scanSeq !== seq) return { ok: false, verified: false, userCancel: false, fatalWallet: false };
        if (e && e.clearPending) delete state.pendingMap[k];
        var cancel = isUserCancelErr(e);
        var fatalW = Boolean(e && e.fatalWallet);
        state.batchMsg = "❌ " + chInfo.name + " · " + r.tokenSym + " 撤销未完成：" + niceErr(e);
        paint();
        return { ok: false, verified: false, userCancel: cancel, fatalWallet: fatalW };
      });
    }

    function revokeAllSeq() {
      var targetOwner = curOwner();
      if (!targetOwner || state.scanning || isAnyBusy()) return;
      var keys = activeRisks().map(function (x) { return riskKey(targetOwner, x); });
      var seq = state.scanSeq;
      if (!keys.length) return;
      state.batchRunning = true;
      paint();
      var verifiedCnt = 0;
      var pendingCnt = 0;
      var failCnt = 0;
      var idx = 0;
      function finish(stoppedByUser, keepErrMsg) {
        state.batchRunning = false;
        if (!alive() || state.scanSeq !== seq || curOwner() !== targetOwner) return;
        if (keepErrMsg) { paint(); return; }
        var rem = activeRisks().length;
        var failedCh = (state.data && state.data.summary && state.data.summary.failedChains) || 0;
        var customFail = (state.data && state.data.summary && state.data.summary.customFailedCount) || 0;
        if (rem === 0 && failedCh === 0 && customFail === 0) {
          state.batchMsg = "✅ 全部 " + verifiedCnt + " 条高危授权已链上确认归零，所查项均安全！";
        } else if (stoppedByUser) {
          state.batchMsg = "已中止批量撤销：已确认归零 " + verifiedCnt + " 条，仍剩余 " + rem + " 条高危授权待撤销。";
        } else {
          state.batchMsg = "批量处理结束：已确认归零 " + verifiedCnt + " 条" +
            (pendingCnt ? ("、待链上确认 " + pendingCnt + " 条") : "") +
            (failCnt ? ("、未完成 " + failCnt + " 条") : "") +
            (failedCh ? ("，另有 " + failedCh + " 条公链超时待重试") : "") +
            (customFail ? ("，另有 " + customFail + " 项自定义代币待复查") : "") +
            "，请继续处理剩余高危项！";
        }
        paint();
      }
      function next() {
        if (!alive() || state.scanSeq !== seq || curOwner() !== targetOwner) {
          state.batchRunning = false;
          return;
        }
        // 每次发交易前从当前实时 activeRisks() 按 riskKey 查找，已消失或已归零的项自动跳过
        var cur = null;
        var liveList = activeRisks();
        while (idx < keys.length && !cur) {
          var wantK = keys[idx++];
          if (state.revokedMap[wantK]) continue;
          cur = liveList.filter(function (x) { return riskKey(targetOwner, x) === wantK; })[0] || null;
        }
        if (!cur) { finish(false, false); return; }
        revokeSingle(cur, true).then(function (res) {
          if (res && res.verified) verifiedCnt++;
          else if (res && res.pending) pendingCnt++;
          else failCnt++;
          // 用户主动取消或钱包断连/超时/地址不匹配时立即中止批量，保留精准提示
          if (res && res.fatalWallet) { finish(true, true); return; }
          if (res && res.userCancel) { finish(true, false); return; }
          next();
        });
      }
      next();
    }

    function chainIconHtml(ch) {
      return '<span class="rv-cico" style="--cc:' + ch.color + '">' + esc(ch.short) + "</span>";
    }

    function paint() {
      if (!alive()) return;
      var d = state.data;
      var ow = curOwner();
      var remRisks = activeRisks();
      var revokedCount = verifiedCountForCurrent();
      var failedChains = d ? (d.summary && d.summary.failedChains || 0) : 0;
      var okChains = d ? (d.summary && d.summary.okChains != null ? d.summary.okChains : (6 - failedChains)) : 0;
      var customFailedCnt = d ? (d.summary && d.summary.customFailedCount || 0) : 0;
      var urgentRem = remRisks.filter(function (x) { return x.hasBalance; }).length;
      var unknownBalRem = remRisks.filter(function (x) { return x.balKnown === false; }).length;
      var remChainSet = {};
      remRisks.forEach(function (x) { remChainSet[x.chain] = 1; });
      var remChainCount = Object.keys(remChainSet).length;
      var isConnected = isAddr(state.wallet);
      var isBusy = isAnyBusy();

      // 6 链胶囊进度区（手机端 2 列 × 3 行完整展示全名，零省略号）
      var chainGridHtml = '<div class="rv-cgrid">' + CHAINS.map(function (ch) {
        var cData = d && d.chains ? d.chains.filter(function (x) { return x.chain === ch.key; })[0] : null;
        var stCls = "idle";
        var stTxt = "待检测";
        if (state.scanning || state.retryingChain === ch.key || (state.retryingChain === "all" && cData && !cData.ok)) {
          stCls = "loading";
          stTxt = "扫描中…";
        } else if (cData) {
          if (!cData.ok) {
            stCls = "warn";
            stTxt = "查询超时 · 重试";
          } else {
            var leftOnChain = remRisks.filter(function (x) { return x.chain === ch.key; }).length;
            if (leftOnChain > 0) {
              stCls = "bad";
              stTxt = leftOnChain + " 条高危";
            } else {
              stCls = "ok";
              stTxt = "安全";
            }
          }
        }
        var clickable = stCls === "warn" && !isBusy;
        return '<button type="button" class="rv-cpill ' + stCls + '"' + (clickable ? ' data-retry-chain="' + ch.key + '"' : " disabled") + '>' +
          '<span class="rv-cp-top">' + chainIconHtml(ch) + '<span class="rv-cp-name">' + esc(ch.name) + "</span></span>" +
          '<span class="rv-cp-st">' + esc(stTxt) + "</span>" +
        "</button>";
      }).join("") + "</div>";

      // Anubis 链独立安心徽标（严格复用纯黑圆底 #060805 + 荧光绿 #86db02 官方链标）
      var anubisStripHtml =
        '<div class="rv-anubis">' +
          '<div class="rv-an-l">' +
            '<span class="rv-an-ico"><img src="icons/tokens/chain-anubis.png" alt="Anubis" width="22" height="22"></span>' +
            '<div class="rv-an-txt"><b>Anubis 公链（Chain 6714）未部署 Butter 合约 · 本次事件零风险</b>' +
            '<span>本站从未接入 Butter Network，站内跨链桥与 LP 拼车资产完全不受影响</span></div>' +
          "</div>" +
          '<a class="rv-an-link" href="#/scan">查 Anubis 链授权 →</a>' +
        "</div>";

      // 汇总结果警报卡（扫描完成后紧接输入框展示，直入手机 390×844 首屏！）
      var summaryBannerHtml = "";
      var riskListHtml = "";
      if (state.err) {
        summaryBannerHtml = '<div id="rv-res-anchor" class="rv-banner warn"><div class="rv-b-in"><b>⚠️ ' + esc(state.err) + "</b></div></div>";
      } else if (state.scanning) {
        summaryBannerHtml =
          '<div id="rv-res-anchor" class="rv-card rv-loading">' +
            '<div class="rv-spin" aria-hidden="true"></div>' +
            '<div><b>正在并发扫描 6 条公链 86 项链上授权…</b><p>正在实时读取 6 条公链主流代币对 Butter Router V3.0 与 V3.1 的授权状态</p></div>' +
          "</div>";
      } else if (d) {
        if (failedChains > 0) {
          summaryBannerHtml +=
            '<div id="rv-res-anchor" class="rv-banner warn">' +
              '<div class="rv-b-in"><b>⚠️ 有 ' + failedChains + ' 条公链节点查询超时，尚未完成全部核验</b>' +
              '<p>已核验 ' + okChains + '/6 条链 · 为防漏报风险，超时公链绝不标为安全，请点击右侧按钮重试。</p></div>' +
              '<button type="button" class="rv-btn-sm warn" data-retry-all' + (state.retryingChain || isBusy ? " disabled" : "") + '>🔄 重试超时公链</button>' +
            "</div>";
        }
        if (customFailedCnt > 0) {
          summaryBannerHtml +=
            '<div class="rv-banner warn">' +
              '<div class="rv-b-in"><b>⚠️ 有 ' + customFailedCnt + ' 项自定义代币复查超时，未标为安全</b>' +
              '<p>请点击对应风险项的「复查归零」或顶部「重新检测」再次链上核验。</p></div>' +
              '<button type="button" class="rv-btn-sm warn" data-rescan' + (isBusy ? " disabled" : "") + '>🔄 重新检测</button>' +
            "</div>";
        }
        if (remRisks.length > 0) {
          var hintTxt = urgentRem > 0
            ? "钱包内有可被划扣余额，请立即撤销（将在钱包中逐笔确认）"
            : (unknownBalRem > 0
              ? "部分代币余额未能读取，建议立即全部撤销"
              : "当前余额虽为 0，仍须清零防日后转入被秒转");
          summaryBannerHtml +=
            '<div' + (failedChains === 0 ? ' id="rv-res-anchor"' : "") + ' class="rv-banner bad">' +
              '<div class="rv-b-in">' +
                '<div class="rv-b-kicker">🚨 高危授权警报 · 建议立即撤销</div>' +
                '<div class="rv-stat-row">' +
                  '<span class="rv-stat-n">' + remRisks.length + '</span><span class="rv-stat-u">条高危授权</span>' +
                  '<span class="rv-stat-sep">·</span>' +
                  '<span class="rv-stat-s">涉及 ' + remChainCount + ' 条公链</span>' +
                  (failedChains > 0 ? ('<span class="rv-stat-sep">·</span><span class="rv-stat-s">已核验 ' + okChains + '/6 条链</span>') : "") +
                  (urgentRem > 0 ? ('<span class="rv-urg-tag">含 ' + urgentRem + ' 条有余额急撤</span>') : "") +
                  (unknownBalRem > 0 ? ('<span class="rv-urg-tag">含 ' + unknownBalRem + ' 条余额待核实</span>') : "") +
                "</div>" +
                '<p class="rv-b-addr"><span>被检钱包：</span><code class="mono">' + esc(d.domain ? (d.domain + " (" + shortAddr(d.addr) + ")") : shortAddr(d.addr)) + "</code></p>" +
                '<p class="rv-b-hint">' + esc(hintTxt) + "</p>" +
              "</div>" +
              '<button type="button" class="rv-btn-danger" data-revoke-all' + (isBusy ? " disabled" : "") + '>' +
                (state.batchRunning ? "⏳ 批量撤销中…" : ("🧹 批量撤销（" + remRisks.length + " 项）")) +
              "</button>" +
            "</div>";
        } else if (failedChains === 0 && customFailedCnt === 0) {
          summaryBannerHtml +=
            '<div id="rv-res-anchor" class="rv-banner ok">' +
              '<div class="rv-b-in">' +
                '<div class="rv-b-kicker">🛡️ 6 链主流代币核验通过</div>' +
                '<b>✅ 所列主流代币未检出 Butter 高危授权</b>' +
                '<p class="rv-b-addr"><span>被检钱包：</span><code class="mono">' + esc(d.domain ? (d.domain + " (" + shortAddr(d.addr) + ")") : shortAddr(d.addr)) + "</code></p>" +
                '<p class="rv-b-hint">已查 6 链主流代币共 ' + (d.summary.totalChecked || 86) + ' 项授权均为 0；如有列表外小众币请用下方「自定义代币合约补查」' +
                  (revokedCount > 0 ? ("（含刚确认撤销 " + revokedCount + " 条）") : "") +
                "</p>" +
              "</div>" +
              '<button type="button" class="rv-btn-sm ok" data-rescan' + (isBusy ? " disabled" : "") + '>🔄 重新检测</button>' +
            "</div>";
        }

        if (state.batchMsg) {
          var mCls = state.batchMsg.indexOf("✅") === 0 ? "ok" : (state.batchMsg.indexOf("❌") === 0 ? "bad" : "info");
          summaryBannerHtml += '<div class="rv-toast ' + mCls + '">' + esc(state.batchMsg) + "</div>";
        }

        if (d.risks && d.risks.length) {
          riskListHtml = '<div class="rv-list">' + d.risks.map(function (r) {
            var k = riskKey(ow, r);
            var ch = CHAIN_MAP[r.chain] || { short: r.chain, name: r.chainName, color: "#6342D8", gas: r.gas };
            var rev = state.revokedMap[k];
            var pend = !rev && state.pendingMap[k];
            var isRowBusy = state.busyKey === k;
            var rowCls = rev ? "done" : (pend ? "pend" : (r.hasBalance ? "urgent" : "risk"));
            var gasTxt = r.gasKnown
              ? (r.hasGas ? ("Gas " + r.gasBal + " " + r.gas) : ("⚠️ 缺 " + r.gas + " Gas"))
              : ("需少量 " + r.gas + " Gas");
            return '<div class="rv-item ' + rowCls + '">' +
              '<div class="rv-it-asset">' +
                '<div class="rv-it-ch">' + chainIconHtml(ch) + '<span>' + esc(r.chainName) + "</span>" +
                  (r.hasBalance && !rev ? '<em class="rv-pill-urg">钱包有币 · 急撤</em>' : "") +
                  (r.custom ? '<em class="rv-pill-cst">自定义币</em>' : "") +
                "</div>" +
                '<div class="rv-it-tok"><b>' + esc(r.tokenSym) + '</b><span class="rv-it-bal">' + esc(r.balKnown === false ? "余额未知" : ("余额 " + r.balFmt)) + "</span></div>" +
              "</div>" +
              '<div class="rv-it-sp">' +
                '<div class="rv-it-spn">' + esc(r.spenderName) + (r.severity === "critical" ? ' <em class="rv-pill-crit">已被利用</em>' : "") + "</div>" +
                '<div class="rv-it-spa mono">' + esc(shortAddr(r.spenderAddr)) +
                  ' <button type="button" class="rv-mini-cp" data-copy="' + esc(r.spenderAddr) + '">复制</button></div>' +
              "</div>" +
              '<div class="rv-it-alw">' +
                '<span class="rv-alw-lb">当前授权额度</span>' +
                '<b class="' + (rev ? "ok" : (pend ? "warn" : (r.unlimited ? "bad" : "warn"))) + '">' +
                  (rev ? "0（已撤销）" : (pend ? "待链上确认归零" : esc(r.allowanceFmt))) +
                "</b>" +
                (!rev ? ('<span class="' + (r.gasKnown && !r.hasGas ? "rv-gas-warn" : "rv-gas-ok") + '">' + esc(gasTxt) + "</span>") : "") +
              "</div>" +
              '<div class="rv-it-act">' +
                (rev
                  ? ('<span class="rv-done-badge">✅ 已安全撤销</span>' + (rev.scanTx ? '<a class="rv-tx-lk" href="' + esc(rev.scanTx) + '" target="_blank" rel="noopener">查看链上凭证 ↗</a>' : ""))
                  : (pend
                    ? ('<div class="rv-pend-acts">' +
                        (r.custom
                          ? ('<button type="button" class="rv-btn-sm warn" data-rescan-custom="' + esc(k) + '"' + (isBusy || state.rescanningKey ? " disabled" : "") + '>' + (state.rescanningKey === k ? "复查中…" : "🔄 复查归零") + "</button>")
                          : ('<button type="button" class="rv-btn-sm warn" data-rescan' + (isBusy ? " disabled" : "") + '>🔄 复查归零</button>')) +
                        '<button type="button" class="rv-btn-rev" data-revoke-key="' + esc(k) + '"' + (isBusy ? " disabled" : "") + '>' + (isRowBusy ? "确认中…" : "重新撤销") + "</button>" +
                       "</div>" +
                       (pend.scanTx ? '<a class="rv-tx-lk" href="' + esc(pend.scanTx) + '" target="_blank" rel="noopener">查看待确认交易 ↗</a>' : ""))
                    : '<button type="button" class="rv-btn-rev" data-revoke-key="' + esc(k) + '"' + (isBusy ? " disabled" : "") + '>' + (isRowBusy ? "确认中…" : "🛡️ 立即撤销") + "</button>")) +
              "</div>" +
            "</div>";
          }).join("") + "</div>";
        }
      }

      // 底部轻巧可折叠工具区
      var toolsHtml =
        '<div class="rv-tools">' +
          '<div class="rv-acc' + (state.openSec.custom ? " open" : "") + '">' +
            '<button type="button" class="rv-acc-hd" data-toggle-sec="custom">' +
              '<span class="rv-acc-t">🔎 自定义代币合约补查</span><span class="rv-acc-sub">查列表外的任意 ERC-20 代币</span><i class="rv-chev">›</i>' +
            "</button>" +
            (state.openSec.custom ? (
              '<div class="rv-acc-bd">' +
                '<div class="rv-cst-row">' +
                  '<select class="rv-sel" id="rv-cst-chain" aria-label="选择公链">' +
                    CHAINS.map(function (c) { return '<option value="' + c.key + '"' + (state.customChain === c.key ? " selected" : "") + '>' + esc(c.name) + "</option>"; }).join("") +
                  "</select>" +
                  '<input class="rv-inp sm" id="rv-cst-tok" type="text" placeholder="粘贴 0x 开头的代币合约地址…" value="' + esc(state.customToken) + '" autocomplete="off" spellcheck="false">' +
                  '<button type="button" class="rv-btn-sm pri" id="rv-cst-go"' + (state.customBusy || isBusy ? " disabled" : "") + '>' + (state.customBusy ? "查询中…" : "检测该代币") + "</button>" +
                "</div>" +
                (state.customErr ? '<p class="rv-msg bad">' + esc(state.customErr) + "</p>" : "") +
                (state.customOkMsg ? '<p class="rv-msg ' + (state.customOkMsg.indexOf("🚨") === 0 ? "bad" : "ok") + '">' + esc(state.customOkMsg) + "</p>" : "") +
              "</div>"
            ) : "") +
          "</div>" +

          '<div class="rv-acc' + (state.openSec.tron ? " open" : "") + '">' +
            '<button type="button" class="rv-acc-hd" data-toggle-sec="tron">' +
              '<span class="rv-acc-t">🔴 波场（TRON）钱包风险合约与取消指引</span><span class="rv-acc-sub">如用过波场跨链必看</span><i class="rv-chev">›</i>' +
            "</button>" +
            (state.openSec.tron ? (
              '<div class="rv-acc-bd">' +
                '<p class="rv-note">波场 TRON 网络不走 EVM 钱包签名，若你曾用波场钱包做过跨链，请立刻打开 <b>OKX 钱包 / TronLink / TP 钱包 → 资产安全 → 授权管理（TRON 链）</b>，对照以下 Butter 波场合约核查并撤销 USDT 等代币授权：</p>' +
                '<div class="rv-tron-list">' + TRON_ADDRS.map(function (t) {
                  return '<div class="rv-tron-row"><span><b>' + esc(t.label) + '</b><code class="mono">' + esc(t.addr) + '</code></span><button type="button" class="rv-mini-cp" data-copy="' + esc(t.addr) + '">复制地址</button></div>';
                }).join("") + "</div>" +
              "</div>"
            ) : "") +
          "</div>" +

          '<div class="rv-acc' + (state.openSec.share ? " open" : "") + '">' +
            '<button type="button" class="rv-acc-hd" data-toggle-sec="share">' +
              '<span class="rv-acc-t">📤 分享安全检测链接给朋友 / 微信群 / DeBox 群</span><span class="rv-acc-sub">不带个人地址 · 保护隐私</span><i class="rv-chev">›</i>' +
            "</button>" +
            (state.openSec.share ? (
              '<div class="rv-acc-bd">' +
                '<div class="rv-share-box">' +
                  '<div class="rv-share-url mono">' + esc(SHARE_URL) + "</div>" +
                  '<div class="rv-share-acts">' +
                    '<button type="button" class="rv-btn-sm pri" data-copy="' + esc(SHARE_URL) + '">🔗 复制检测链接</button>' +
                    '<button type="button" class="rv-btn-sm" data-copy="' + esc(SHARE_TEXT) + '">📋 复制群内安全提醒文案</button>' +
                  "</div>" +
                "</div>" +
              "</div>"
            ) : "") +
          "</div>" +
        "</div>";

      var emptyHintHtml = (!d && !state.scanning && !state.err)
        ? '<div class="rv-guide-row">' +
            '<div class="rv-gstep"><b>1</b><span>粘贴你的 0x 地址或 .ailgns 域名，免连钱包即可 2 秒查 6 条公链</span></div>' +
            '<div class="rv-gstep"><b>2</b><span>同时核查 Butter Router V3.0 与 V3.1，有余额的极危项自动标红置顶</span></div>' +
            '<div class="rv-gstep"><b>3</b><span>查到风险再连钱包点「立即撤销」，仅发送标准清零交易，0 平台费</span></div>' +
          "</div>"
        : "";

      // 关键视觉层次：扫描完成后「警报汇总 + 明细」立刻置于搜索框正下方直入首屏，6 链胶囊紧随其下；未扫描时展示 6 链预览 + 3 步说明
      var hasResult = Boolean(d || state.scanning || state.err);
      root.innerHTML =
        '<div class="rv-r">' +
          '<section class="rv-card rv-hero">' +
            '<div class="rv-hd">' +
              '<div class="rv-hd-l">' +
                '<div class="rv-kicker"><span class="rv-dot"></span>2026-12-24 紧急安全自查工具 · 免费直连</div>' +
                '<h1 class="rv-title">多链高危授权安全检测</h1>' +
                '<p class="rv-sub">Butter Router V3 专项 · 免签名 · 6 链实查</p>' +
              "</div>" +
              '<div class="rv-hd-acts">' +
                '<button type="button" class="rv-btn-help" id="rv-btn-help">💬 问客服</button>' +
                '<button type="button" class="rv-btn-share" data-copy="' + esc(SHARE_URL) + '">🔗 复制链接分享</button>' +
              "</div>" +
            "</div>" +
            '<div class="rv-search">' +
              '<div class="rv-inp-wrap">' +
                '<input class="rv-inp" id="rv-q" type="text" placeholder="输入或粘贴 0x 钱包地址，或 .ailgns 域名…" value="' + esc(state.query) + '" autocomplete="off" spellcheck="false"' + (isBusy ? " disabled" : "") + ">" +
                (state.query && !isBusy ? '<button type="button" class="rv-clr" id="rv-clr" aria-label="清空">✕</button>' : "") +
              "</div>" +
              '<button type="button" class="rv-btn-pri" id="rv-go"' + (state.scanning || isBusy ? " disabled" : "") + '>' + (state.scanning ? "扫描中…" : "🔍 开始检测") + "</button>" +
            "</div>" +
            '<div class="rv-quick">' +
              '<div class="rv-qbtns">' +
                (isConnected
                  ? '<button type="button" class="rv-qbtn" id="rv-use-cur"' + (isBusy ? " disabled" : "") + '>👛 查当前钱包（' + esc(shortAddr(state.wallet)) + "）</button>"
                  : '<button type="button" class="rv-qbtn" id="rv-conn-scan"' + (isBusy ? " disabled" : "") + '>👛 连接钱包自查</button>') +
                '<button type="button" class="rv-qbtn" id="rv-paste"' + (isBusy ? " disabled" : "") + '>📋 粘贴地址</button>' +
              "</div>" +
              '<span class="rv-qnote">🛡️ 绝不索要私钥或助记词 · 仅发标准 approve(0)</span>' +
            "</div>" +
            (hasResult ? "" : (chainGridHtml + anubisStripHtml)) +
          "</section>" +
          (hasResult ? (summaryBannerHtml + riskListHtml + '<section class="rv-card rv-chains-card"><div class="rv-sec-hd"><b>6 条公链实时检测状态</b><span>覆盖主流稳定币与高频代币</span></div>' + chainGridHtml + anubisStripHtml + "</section>") : emptyHintHtml) +
          toolsHtml +
        "</div>";
    }

    // 统一事件委托（只绑定在独立 #rv-root，绝不污染 #app）
    root.onclick = function (ev) {
      if (!alive()) return;
      var t = ev.target;
      if (!t || !t.closest) return;

      var cpBtn = t.closest("[data-copy]");
      if (cpBtn) {
        copyText(cpBtn.getAttribute("data-copy") || "", cpBtn);
        return;
      }
      if (t.closest("#rv-btn-help")) {
        var fab = document.querySelector(".cb-fab") || document.querySelector(".cb-tab");
        if (fab) fab.click();
        return;
      }
      if (t.closest("#rv-go")) {
        var inp = document.getElementById("rv-q");
        runScan(inp ? inp.value : state.query);
        return;
      }
      if (t.closest("#rv-clr")) {
        if (state.busyKey || state.batchRunning) return;
        state.query = "";
        state.err = "";
        paint();
        var inp0 = document.getElementById("rv-q");
        if (inp0) inp0.focus();
        return;
      }
      if (t.closest("#rv-use-cur")) {
        if (isAddr(state.wallet)) runScan(state.wallet);
        return;
      }
      if (t.closest("#rv-conn-scan")) {
        if (state.busyKey || state.batchRunning) return;
        connectWalletForRevoke("").then(function (w) {
          if (!alive()) return;
          state.wallet = w.acc;
          runScan(w.acc);
        }).catch(function (e) {
          if (!alive()) return;
          state.err = niceErr(e);
          paint();
        });
        return;
      }
      if (t.closest("#rv-paste")) {
        if (state.busyKey || state.batchRunning) return;
        if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then(function (txt) {
            if (!alive()) return;
            var s = String(txt || "").trim();
            if (s) {
              state.query = s;
              paint();
              if (isAddr(s) || /^[^\s./@]+\.ailgns$/i.test(s)) runScan(s);
            }
          }).catch(function () {
            var inpP = document.getElementById("rv-q");
            if (inpP) inpP.focus();
          });
        } else {
          var inpP2 = document.getElementById("rv-q");
          if (inpP2) inpP2.focus();
        }
        return;
      }
      var retryCh = t.closest("[data-retry-chain]");
      if (retryCh) {
        retryFailedChains(retryCh.getAttribute("data-retry-chain"));
        return;
      }
      if (t.closest("[data-retry-all]")) {
        retryFailedChains("");
        return;
      }
      var rescanCst = t.closest("[data-rescan-custom]");
      if (rescanCst) {
        var crk = rescanCst.getAttribute("data-rescan-custom");
        var owC = curOwner();
        var hitC = owC && state.data && (state.data.risks || []).filter(function (x) { return riskKey(owC, x) === crk; })[0];
        if (hitC) rescanCustomRisk(hitC);
        return;
      }
      if (t.closest("[data-rescan]")) {
        if (state.data && state.data.addr) runScan(state.data.addr);
        return;
      }
      if (t.closest("[data-revoke-all]")) {
        revokeAllSeq();
        return;
      }
      var revOne = t.closest("[data-revoke-key]");
      if (revOne) {
        var rk = revOne.getAttribute("data-revoke-key");
        var ow = curOwner();
        var hit = ow && state.data && (state.data.risks || []).filter(function (x) { return riskKey(ow, x) === rk; })[0];
        if (hit) revokeSingle(hit, false);
        return;
      }
      var tog = t.closest("[data-toggle-sec]");
      if (tog) {
        var sec = tog.getAttribute("data-toggle-sec");
        state.openSec[sec] = !state.openSec[sec];
        paint();
        return;
      }
      if (t.closest("#rv-cst-go")) {
        var sel = document.getElementById("rv-cst-chain");
        var tokInp = document.getElementById("rv-cst-tok");
        if (sel) state.customChain = sel.value;
        if (tokInp) state.customToken = tokInp.value.trim();
        runCustomCheck();
        return;
      }
    };

    root.oninput = function (ev) {
      if (!alive()) return;
      var t = ev.target;
      if (!t) return;
      if (t.id === "rv-q") state.query = t.value;
      else if (t.id === "rv-cst-tok") state.customToken = t.value;
    };
    root.onchange = function (ev) {
      if (!alive()) return;
      if (ev.target && ev.target.id === "rv-cst-chain") state.customChain = ev.target.value;
    };
    root.onkeydown = function (ev) {
      if (!alive()) return;
      if (ev.key === "Enter" && ev.target && ev.target.id === "rv-q") {
        ev.preventDefault();
        runScan(ev.target.value);
      }
    };

    accCb = function (accs) {
      if (!alive()) return;
      var a = lc(accs && accs[0]);
      if (!isAddr(a)) {
        if (state.wallet) { state.wallet = ""; paint(); }
        return;
      }
      if (a !== state.wallet) {
        state.wallet = a;
        if (!state.query && !state.data && !isAnyBusy()) {
          runScan(a);
        } else {
          paint();
        }
      }
    };

    paint();
    if (initialQuery) {
      runScan(initialQuery);
    } else if (A.wallets && A.wallets.silent) {
      A.wallets.silent().then(function (a) {
        if (!alive()) return;
        if (isAddr(a)) {
          state.wallet = lc(a);
          if (!state.query && !state.data && !state.busyKey && !state.batchRunning) runScan(state.wallet);
          else paint();
        }
      }).catch(function () {});
    }
  }

  A.pages.revoke = renderRevoke;
  A.pages.butter = renderRevoke;
})();
