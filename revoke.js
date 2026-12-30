// 🛡️ 全链钱包授权安全中心（#/revoke 与别名 #/butter · 入口：☰ 更多 → 官方助手 → 授权检测）
// 7 链并发流式实查：Anubis 公链（6714）+ Polygon / BSC / Ethereum / Arbitrum / Base / Optimism
// 全量列出：高危漏洞/钓鱼/黑名单授权 + 高危 EIP-7702 账户委托 + 其它外部授权（一键取消）+ 官方/本站合约清晰标注
// 严格 fail-closed：仅当链上回执成功且复读 allowance===0 / isApprovedForAll===false / eth_getCode==="0x"（verified===true）才标已撤销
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
 // 7 链配置（Anubis 公链排第一位，严格使用官方节点优先、自建 rpc.ailgns.dev 排最后兜底；所有前端 RPC 均在 _headers CSP connect-src 白名单内）
 var CHAINS = [
  {
   key: "anubis", id: 6714, hex: "0x1a3a", name: "Anubis", fullName: "Anubis 公链", short: "ANB", gas: "gasDAI", color: "#060805", isAnubis: true,
   rpcs: ["https://rpc.anubispace.org", "https://rpc2.anubispace.org", "https://rpc3.anubispace.org", "https://rpc.ailgns.dev"],
   scanTx: "#/scan/tx/", internalScan: true,
   addParams: { chainId: "0x1a3a", chainName: "Anubis Chain", nativeCurrency: { name: "gasDAI", symbol: "gasDAI", decimals: 18 }, rpcUrls: ["https://rpc.anubispace.org"], blockExplorerUrls: ["https://ailgns.dev/#/scan"] }
  },
  {
   key: "polygon", id: 137, hex: "0x89", name: "Polygon", fullName: "Polygon", short: "POL", gas: "POL", color: "#7B3FE4",
   rpcs: ["https://polygon-bor-rpc.publicnode.com"], scanTx: "https://polygonscan.com/tx/",
   addParams: { chainId: "0x89", chainName: "Polygon Mainnet", nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 }, rpcUrls: ["https://polygon-bor-rpc.publicnode.com"], blockExplorerUrls: ["https://polygonscan.com"] }
  },
  {
   key: "bsc", id: 56, hex: "0x38", name: "BSC", fullName: "BSC 币安链", short: "BSC", gas: "BNB", color: "#D19A00",
   rpcs: ["https://bsc-rpc.publicnode.com"], scanTx: "https://bscscan.com/tx/",
   addParams: { chainId: "0x38", chainName: "BNB Smart Chain", nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 }, rpcUrls: ["https://bsc-rpc.publicnode.com"], blockExplorerUrls: ["https://bscscan.com"] }
  },
  {
   key: "ethereum", id: 1, hex: "0x1", name: "Ethereum", fullName: "Ethereum", short: "ETH", gas: "ETH", color: "#4E68D8",
   rpcs: ["https://ethereum-rpc.publicnode.com"], scanTx: "https://etherscan.io/tx/",
   addParams: { chainId: "0x1", chainName: "Ethereum Mainnet", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://ethereum-rpc.publicnode.com"], blockExplorerUrls: ["https://etherscan.io"] }
  },
  {
   key: "arbitrum", id: 42161, hex: "0xa4b1", name: "Arbitrum", fullName: "Arbitrum", short: "ARB", gas: "ETH", color: "#2874C8",
   rpcs: ["https://arbitrum-one-rpc.publicnode.com"], scanTx: "https://arbiscan.io/tx/",
   addParams: { chainId: "0xa4b1", chainName: "Arbitrum One", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://arbitrum-one-rpc.publicnode.com"], blockExplorerUrls: ["https://arbiscan.io"] }
  },
  {
   key: "base", id: 8453, hex: "0x2105", name: "Base", fullName: "Base", short: "BASE", gas: "ETH", color: "#1A5CFF",
   rpcs: ["https://base-rpc.publicnode.com"], scanTx: "https://basescan.org/tx/",
   addParams: { chainId: "0x2105", chainName: "Base", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://base-rpc.publicnode.com"], blockExplorerUrls: ["https://basescan.org"] }
  },
  {
   key: "optimism", id: 10, hex: "0xa", name: "Optimism", fullName: "Optimism", short: "OP", gas: "ETH", color: "#D92D3A",
   rpcs: ["https://optimism-rpc.publicnode.com"], scanTx: "https://optimistic.etherscan.io/tx/",
   addParams: { chainId: "0xa", chainName: "OP Mainnet", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://optimism-rpc.publicnode.com"], blockExplorerUrls: ["https://optimistic.etherscan.io"] }
  }
 ];
 var CHAIN_MAP = {};
 var CHAIN_INDEX = {};
 CHAINS.forEach(function (c, idx) { CHAIN_MAP[c.key] = c; CHAIN_INDEX[c.key] = idx; });
 var ZERO_ADDR = "0x0000000000000000000000000000000000000000";
 var DEAD_ADDR = "0x000000000000000000000000000000000000dead";
 var TRON_ADDRS = [
  { label: "Butter Router V3.0（极危）", addr: "TPYm4fQJxmoBuhAbNWCBx2ehzhVJ1fxFNP" },
  { label: "Butter Router V3.1", addr: "TRXHvKozuwbyRZLyPShscieHfGduwvsBFo" },
  { label: "Butter Bridge V3.1", addr: "TXsDYB9ovFEFg4cja6gn1t1tpmrnSbYhHA" }
 ];
 var SHARE_URL = "https://ailgns.dev/#/revoke";
 var SHARE_TEXT = "🛡️ 免费全链钱包授权安全体检（支持 Anubis + Polygon / BSC / ETH / Arbitrum / Base / Optimism 7 链）：\n" +
  "免连钱包免签名，秒查全部高危授权（Butter 漏洞、钓鱼合约、恶意 EIP-7702 委托）+ 标注官方/本站合约 + 其它授权一键取消 👉 " + SHARE_URL;
 function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
   return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
 }
 function lc(s) { return String(s || "").trim().toLowerCase(); }
 function isAddr(s) { return /^0x[0-9a-f]{40}$/i.test(String(s || "").trim()); }
 function shortAddr(a) { return a && a.length >= 12 ? a.slice(0, 6) + "…" + a.slice(-4) : String(a || ""); }
 function pad32(addr) { return lc(addr).replace(/^0x/, "").padStart(64, "0"); }
 function pad32UintStr(numStr) {
  var s = String(numStr || "").trim();
  if (!/^\d{1,78}$/.test(s)) return "";
  try {
   var bi = window.BigInt(s);
   var hex = bi.toString(16);
   if (hex.length > 64) return "";
   return hex.padStart(64, "0");
  } catch (e) { return ""; }
 }
 function addOneHex(hexStr) {
  var s = String(hexStr || "").trim();
  if (!/^0x[0-9a-f]+$/i.test(s)) return "";
  try {
   return "0x" + (window.BigInt(s) + window.BigInt(1)).toString(16);
  } catch (e) { return ""; }
 }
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
 function itemKey(ownerAddr, r) {
  var base = [lc(ownerAddr), r.chain, lc(r.tokenAddr), lc(r.spenderAddr), r.kind === "nft" ? "nft" : "erc20"];
  if (r.kind === "nft" && r.nftScope === "token" && r.tokenId) base.push(String(r.tokenId));
  return base.join(":");
 }
 function delKey(ownerAddr, d) {
  return [lc(ownerAddr), d.chain, "7702", lc(d.delegate)].join(":");
 }
 function customTokKey(ownerAddr, chainKey, tokenAddr) {
  return [lc(ownerAddr), chainKey, lc(tokenAddr)].join(":");
 }
 function tierRank(t) {
  return t === "critical" ? 0 : (t === "unknown" ? 1 : (t === "official" ? 2 : 3));
 }
 function sortItems(list) {
  return (list || []).sort(function (x, y) {
   var tr = tierRank(x.tier) - tierRank(y.tier);
   if (tr !== 0) return tr;
   if (Boolean(x.hasBalance) !== Boolean(y.hasBalance)) return x.hasBalance ? -1 : 1;
   if (Boolean(x.unlimited) !== Boolean(y.unlimited)) return x.unlimited ? -1 : 1;
   var ix = CHAIN_INDEX[x.chain];
   var iy = CHAIN_INDEX[y.chain];
   return (ix == null ? 99 : ix) - (iy == null ? 99 : iy);
  });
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
 function fetchRevokeApi(qs, timeoutMs, label) {
  return withTimeout(
   fetch("/api/revoke?" + qs, { cache: "no-store" })
    .then(function (r) { return r.json().then(function (j) { return { status: r.status, j: j }; }); }),
   timeoutMs || 18000,
   label || "检测接口超时"
  );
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
 function isUnsupported7702Err(e) {
  var msg = String((e && (e.shortMessage || e.message || (e.data && e.data.message))) || e || "");
  var code = e && (e.code || (e.data && e.data.originalError && e.data.originalError.code));
  return code === -32601 || code === -32602 || code === 4200 || /not support|unsupported|method not found|authorizationList|type.*4|eip-?7702|invalid.*transaction.*type/i.test(msg);
 }
 function niceErr(e) {
  var msg = String((e && (e.shortMessage || e.message || (e.data && e.data.message))) || e || "操作失败");
  if (isUserCancelErr(e)) return "你取消了钱包确认，未发起交易";
  if (/insufficient funds|gas required exceeds/i.test(msg)) return "该链原生 Gas 币不足，请先留少量 Gas 再取消";
  if (/unrecognized chain|4902/i.test(msg)) return "钱包尚未添加该公链网络，请在钱包中允许添加网络后重试";
  return msg.slice(0, 120);
 }
 function makeFatalWalletErr(msg) {
  var e = new Error(msg);
  e.fatalWallet = true;
  return e;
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
     }), 25000, "添加网络超时").then(function () {
      // 部分手机钱包添加网络后不会自动切链，再补一次 switch 确保就位
      return withTimeout(A.wallets.ask(eth, { method: "eth_chainId" }), 8000, "复核网络超时").then(function (mid) {
       if (parseChainId(mid) === chainInfo.id) return true;
       return withTimeout(A.wallets.ask(eth, {
        method: "wallet_switchEthereumChain",
        params: [{ chainId: chainInfo.hex }]
       }), 20000, "切换网络超时");
      });
     });
    }
    throw err;
   }).then(function () {
    return withTimeout(A.wallets.ask(eth, { method: "eth_chainId" }), 12000, "复核网络超时").then(function (after) {
     if (parseChainId(after) !== chainInfo.id) {
      throw makeFatalWalletErr("请先在钱包中手动切换到 " + chainInfo.fullName + "（Chain ID " + chainInfo.id + "）后再点取消");
     }
     return true;
    });
   });
  }).catch(function (e) {
   if (e && !isUserCancelErr(e) && /超时|disconnect|not connected/i.test(String(e.message || ""))) e.fatalWallet = true;
   throw e;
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
   }), timeoutMs || 5500, "RPC 超时").catch(function () { return step(); });
  }
  return step();
 }
 // 严格链上归零复核（ERC-20 allowance===0 / NFT isApprovedForAll===false / ERC-721 单枚 getApproved===0）：
 // 钱包 eth_call 前后双核 chainId，且即便钱包返回 0 也必须经后端/公共 RPC 交叉确认防异常 provider 假零误报！
 function verifyZeroOnChain(eth, chainInfo, owner, tokenAddr, spenderAddr, isNft, nftScope, tokenId) {
  var isSingleNft = Boolean(isNft && nftScope === "token" && tokenId);
  var tidPad = isSingleNft ? pad32UintStr(tokenId) : "";
  var callData = isSingleNft
   ? ("0x081812fc" + tidPad)
   : ((isNft ? "0xe985e9c5" : "0xdd62ed3e") + pad32(owner) + pad32(spenderAddr));
  var ownerCallData = isSingleNft ? ("0x6352211e" + tidPad) : "";
  var attempt = 0;
  function pApiCheck() {
   return fetchRevokeApi(
    "a=" + encodeURIComponent(owner) + "&chain=" + encodeURIComponent(chainInfo.key) +
    "&token=" + encodeURIComponent(tokenAddr) + "&spender=" + encodeURIComponent(spenderAddr) +
    (isNft ? "&kind=nft" : "") +
    (isSingleNft ? ("&tokenId=" + encodeURIComponent(String(tokenId))) : ""),
    8000,
    "复核接口超时"
   ).then(function (res) {
    var j = res && res.j;
    if (!j || !j.ok || typeof j.isZero !== "boolean") throw new Error("API_NOT_OK");
    return j.isZero === true ? "ZERO" : "NONZERO";
   });
  }
  function pRpcCheck() {
   if (isSingleNft) {
    if (!tidPad) return Promise.reject(new Error("BAD_TID"));
    return Promise.all([
     rpcCallFallback(chainInfo.rpcs, "eth_call", [{ to: tokenAddr, data: ownerCallData }, "latest"], 5500),
     rpcCallFallback(chainInfo.rpcs, "eth_call", [{ to: tokenAddr, data: callData }, "latest"], 5500)
    ]).then(function (arr) {
     var owHex = arr[0], apHex = arr[1];
     if (typeof owHex !== "string" || !/^0x[0-9a-f]{64}$/i.test(owHex)) throw new Error("BAD_OW_HEX");
     if (typeof apHex !== "string" || !/^0x[0-9a-f]{64}$/i.test(apHex)) throw new Error("BAD_AP_HEX");
     var curOw = "0x" + owHex.slice(-40).toLowerCase();
     var curAp = "0x" + apHex.slice(-40).toLowerCase();
     return (curOw !== lc(owner) || curAp === ZERO_ADDR) ? "ZERO" : "NONZERO";
    });
   }
   return rpcCallFallback(chainInfo.rpcs, "eth_call", [{ to: tokenAddr, data: callData }, "latest"], 5500)
    .then(function (hex) {
     if (typeof hex !== "string" || !/^0x[0-9a-f]{64}$/i.test(hex)) throw new Error("BAD_RPC_HEX");
     return /^0x0{64}$/.test(hex) ? "ZERO" : "NONZERO";
    });
  }
  function pWalletCheck() {
   if (isSingleNft && !tidPad) return Promise.reject(new Error("BAD_TID"));
   return withTimeout(A.wallets.ask(eth, { method: "eth_chainId" }), 4000, "chainId")
    .then(function (cid1) {
     if (parseChainId(cid1) !== chainInfo.id) throw new Error("DIFF_CHAIN");
     return withTimeout(A.wallets.ask(eth, { method: "eth_call", params: [{ to: tokenAddr, data: callData }, "latest"] }), 5500, "eth_call");
    })
    .then(function (hex) {
     return withTimeout(A.wallets.ask(eth, { method: "eth_chainId" }), 3500, "chainId2").then(function (cid2) {
      if (parseChainId(cid2) !== chainInfo.id) throw new Error("DIFF_CHAIN_AFTER");
      if (typeof hex !== "string" || !/^0x[0-9a-f]{64}$/i.test(hex)) throw new Error("BAD_HEX");
      return /^0x0{64}$/.test(hex) ? "ZERO" : "NONZERO";
     });
    });
  }
  function tryOnce() {
   attempt++;
   // 优先以独立后端/公共 RPC 为真值交叉复核，防止异常钱包 provider 返回假 0 误报已撤销！
   return pApiCheck().catch(pRpcCheck).then(function (extStatus) {
    if (extStatus === "ZERO") return { verified: true, stillNonZero: false };
    // 若外部节点短暂落后 1 块，等待重试后再复读（绝不单凭钱包返回 0 就放行）
    if (attempt < 3) {
     return new Promise(function (ok) { setTimeout(ok, 2200); }).then(tryOnce);
    }
    return { verified: false, stillNonZero: true };
   }).catch(function () {
    // 仅当后端与公共 RPC 全部不可达时，降级探查钱包但仍不轻信，保留 pending 等用户点复查
    return pWalletCheck().then(function (wSt) {
     if (wSt === "NONZERO") return { verified: false, stillNonZero: true };
     if (attempt < 3) return new Promise(function (ok) { setTimeout(ok, 2200); }).then(tryOnce);
     return { verified: false, stillNonZero: false };
    }).catch(function () {
     if (attempt < 3) return new Promise(function (ok) { setTimeout(ok, 2200); }).then(tryOnce);
     return { verified: false, stillNonZero: false };
    });
   });
  }
  return tryOnce();
 }
 // 严格链上 7702 归零复核（严格要求 eip7702.active === false 且 eth_getCode === "0x"）
 function verify7702Cleared(chainInfo, owner) {
  var attempt = 0;
  function tryOnce() {
   attempt++;
   return fetchRevokeApi("a=" + encodeURIComponent(owner) + "&chain=" + encodeURIComponent(chainInfo.key) + "&mode=7702", 8000, "复核 7702 超时")
    .then(function (res) {
     var j = res && res.j;
     if (!j || !j.ok || !j.eip7702 || typeof j.eip7702.active !== "boolean") throw new Error("BAD_7702_RES");
     return j.eip7702.active === false ? "CLEARED" : "ACTIVE";
    })
    .catch(function () {
     return rpcCallFallback(chainInfo.rpcs, "eth_getCode", [owner, "latest"], 5500).then(function (code) {
      var c = lc(code || "");
      if (!/^0x[0-9a-f]*$/.test(c)) throw new Error("BAD_CODE");
      return c === "0x" ? "CLEARED" : "ACTIVE";
     });
    })
    .then(function (st) {
     if (st === "CLEARED") return { verified: true, stillActive: false };
     if (attempt < 3) return new Promise(function (ok) { setTimeout(ok, 2200); }).then(tryOnce);
     return { verified: false, stillActive: true };
    })
    .catch(function () {
     if (attempt < 3) return new Promise(function (ok) { setTimeout(ok, 2200); }).then(tryOnce);
     return { verified: false, stillActive: false };
    });
  }
  return tryOnce();
 }
 function waitTxAndVerify(eth, chainInfo, txHash, verifyFn) {
  var deadline = Date.now() + 90000;
  function poll() {
   var pRec = withTimeout(A.wallets.ask(eth, { method: "eth_getTransactionReceipt", params: [txHash] }), 5500, "receipt")
    .catch(function () { return null; })
    .then(function (rc) {
     if (rc && rc.blockNumber) return rc;
     return rpcCallFallback(chainInfo.rpcs, "eth_getTransactionReceipt", [txHash], 5500).catch(function () { return null; });
    });
   return pRec.then(function (rc) {
    if (rc && rc.blockNumber) {
     if (isReceiptFailed(rc) || !isReceiptSuccess(rc)) {
      var revErr = new Error("链上撤销交易执行失败（reverted），授权尚未取消，请重试");
      revErr.clearPending = true;
      throw revErr;
     }
     return verifyFn().then(function (v) {
      if (v.stillNonZero || v.stillActive) {
       var nzErr = new Error("交易已上链但链上复读状态仍未清零，请点击复查并重试");
       nzErr.clearPending = true;
       throw nzErr;
      }
      return { txHash: txHash, verified: v.verified === true, pending: v.verified !== true };
     });
    }
    if (Date.now() > deadline) return { txHash: txHash, verified: false, pending: true };
    return new Promise(function (ok) { setTimeout(ok, 1800); }).then(poll);
   });
  }
  return poll();
 }
 function txLinkHtml(chInfo, txHash, label) {
  if (!txHash || !chInfo) return "";
  var href = chInfo.scanTx + txHash;
  if (chInfo.internalScan) {
   return '<a class="rv-tx-lk" href="' + esc(href) + '">' + esc(label) + "</a>";
  }
  return '<a class="rv-tx-lk" href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(label) + "</a>";
 }
 function chainIconHtml(ch) {
  if (ch && ch.isAnubis) {
   return '<span class="rv-cico anubis"><img src="icons/tokens/chain-anubis.png" alt="Anubis" width="16" height="16"></span>';
  }
  return '<span class="rv-cico" style="--cc:' + ((ch && ch.color) || "#6545D8") + '">' + esc((ch && ch.short) || "EVM") + "</span>";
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
   owner: "",
   domain: "",
   editingAddr: false,
   scanSeq: 0,
   customSeq: 0,
   retrySeq: 0,
   rescanSeq: 0,
   chainMutateSeq: {},   // chKey -> int（按单链隔离变更版本，避免 A 链撤销误杀 B-G 链流式扫描！）
   customTokSeq: {},     // owner:chain:token -> int（按单币隔离后台复查/手动补查/撤销版本）
   customBgLoading: 0,   // 后台已追踪自定义代币复查进行中数量
   resolving: false,
   err: "",
   chainStates: {},      // key -> { status: "idle"|"loading"|"ok"|"error", data: chainObj|null, error: "" }
   items: [],            // 7 链全部生效授权（ERC-20 + NFT）
   delegations: [],      // 7 链全部生效 EIP-7702 委托
   selectedChain: "all", // "all" | chainKey
   selectedTab: "all",   // "all" | "critical" | "unknown" | "official"
   revokedMap: {},       // itemKey -> { txHash, scanTx, chKey }
   pendingMap: {},       // itemKey -> { txHash, scanTx, chKey }
   revoked7702: {},      // delKey -> { txHash, chKey }
   pending7702: {},      // delKey -> { txHash, chKey }
   guide7702Open: {},    // delKey -> true (当钱包不支持外部 Type-4 时原位展开 2 步关闭引导)
   customWatched: {},    // owner:chain:token -> { owner, chain, tokenAddr, lastItems }
   customFailedMap: {},  // owner:chain:token -> true
   busyKey: "",
   batchRunning: false,
   batchKind: "",        // "critical" | "unknown"
   batchMsg: "",
   retryingChain: "",
   rescanningKey: "",
   customChain: "anubis",
   customToken: "",
   customBusy: false,
   customErr: "",
   customOkMsg: "",
   openSec: { custom: false, tron: false, share: false }
  };
  function resetChainStates(status) {
   state.chainStates = {};
   CHAINS.forEach(function (c) {
    state.chainStates[c.key] = { status: status || "idle", data: null, error: "" };
   });
  }
  resetChainStates("idle");
  function curOwner() { return state.owner || ""; }
  function getChainMutate(chKey) { return state.chainMutateSeq[chKey] || 0; }
  function bumpChainMutate(chKey) {
   if (!chKey) return 0;
   state.chainMutateSeq[chKey] = (state.chainMutateSeq[chKey] || 0) + 1;
   return state.chainMutateSeq[chKey];
  }
  function bumpCustomTokSeq(ctk) {
   if (!ctk) return 0;
   state.customTokSeq[ctk] = (state.customTokSeq[ctk] || 0) + 1;
   return state.customTokSeq[ctk];
  }
  function isScanningChains() {
   if (state.resolving || state.customBgLoading > 0) return true;
   return CHAINS.some(function (c) { return state.chainStates[c.key] && state.chainStates[c.key].status === "loading"; });
  }
  function isAnyBusy() {
   return Boolean(state.busyKey || state.batchRunning || state.customBusy || state.retryingChain || state.rescanningKey);
  }
  function mergeItemsDedup(ownerAddr, baseList, incomingList, clearRevoked) {
   var map = {};
   var order = [];
   function put(item, isIncoming) {
    if (!item) return;
    var k = itemKey(ownerAddr, item);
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
   return sortItems(order.map(function (k) { return map[k]; }));
  }
  function activeItems(filterTier) {
   var ow = curOwner();
   if (!ow) return [];
   var seen = {};
   var out = [];
   state.items.forEach(function (r) {
    var k = itemKey(ow, r);
    if (seen[k] || state.revokedMap[k]) return;
    if (filterTier && r.tier !== filterTier) return;
    seen[k] = 1;
    out.push(r);
   });
   return out;
  }
  function activeDelegations(onlyCritical) {
   var ow = curOwner();
   if (!ow) return [];
   return state.delegations.filter(function (d) {
    var k = delKey(ow, d);
    if (state.revoked7702[k]) return false;
    if (onlyCritical && d.tier !== "critical") return false;
    return true;
   });
  }
  function clearCustomPendingForToken(ow, chainKey, tokenAddr, prevCustomItems, keepSet) {
   // 仅清理本次自定义补查明确覆盖到的历史 custom 键，绝不误删全量扫描中同代币其它 spender 的 pending 状态！
   (prevCustomItems || []).forEach(function (x) {
    var pk = itemKey(ow, x);
    if (!keepSet || !keepSet[pk]) delete state.pendingMap[pk];
   });
  }
  function removeWatchedItem(ow, chainKey, tokenAddr, spenderAddr) {
   var ctk = customTokKey(ow, chainKey, tokenAddr);
   var entry = state.customWatched[ctk];
   if (!entry) return;
   entry.lastItems = (entry.lastItems || []).filter(function (x) { return lc(x.spenderAddr) !== lc(spenderAddr); });
   if (!entry.lastItems.length && !state.customFailedMap[ctk]) {
    delete state.customWatched[ctk];
   }
  }
  function countCustomFailedFor(ow) {
   if (!ow) return 0;
   var pfx = ow + ":";
   return Object.keys(state.customFailedMap).filter(function (k) { return k.indexOf(pfx) === 0; }).length;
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
     throw makeFatalWalletErr("当前连接钱包（" + shortAddr(res.acc) + "）与被检测钱包（" + shortAddr(needMatchOwner) + "）不一致，请在钱包里切换到 " + shortAddr(needMatchOwner) + " 后再取消！");
    }
    return res;
   }).catch(function (e) {
    if (e && !isUserCancelErr(e)) e.fatalWallet = true;
    throw e;
   });
  }
  // ⚡ 7 链独立并发流式扫描（按链维护版本，单链撤销绝不卡死其它链；部分失败仍保留已检出高危授权与 7702！）
  function filterKnownChainItems(list) {
   return (list || []).filter(function (x) { return x && CHAIN_MAP[x.chain]; });
  }
  function applySingleChainResponse(ow, chKey, j) {
   var cObj = (j && Array.isArray(j.chains) && j.chains[0]) || null;
   var validItems = filterKnownChainItems(j && j.items);
   var validDels = (j && Array.isArray(j.delegations) ? j.delegations : []).filter(function (d) {
    return d && d.active === true && CHAIN_MAP[d.chain];
   });
   if (!j || !j.ok || !cObj || !cObj.ok) {
    state.chainStates[chKey] = {
     status: "error",
     data: cObj,
     error: (cObj && cObj.error) || (j && j.error) || "节点超时"
    };
    if (validItems.length) {
     state.items = mergeItemsDedup(ow, state.items, validItems, true);
    }
    if (validDels.length) {
     var otherDelErr = state.delegations.filter(function (d) { return d.chain !== chKey; });
     validDels.forEach(function (d) { delete state.revoked7702[delKey(ow, d)]; });
     state.delegations = otherDelErr.concat(validDels).sort(function (a, b) {
      return (a.tier === "critical" ? 0 : 1) - (b.tier === "critical" ? 0 : 1);
     });
    }
    return;
   }
   state.chainStates[chKey] = { status: "ok", data: cObj, error: "" };
   // 替换该链非 custom 授权并按 key 去重（保留该链已追踪的自定义代币风险）
   var keptOther = state.items.filter(function (x) { return x.chain !== chKey || x.custom; });
   state.items = mergeItemsDedup(ow, keptOther, validItems, true);
   // 清理该链已确认归零的非 custom pendingMap
   var liveOnChain = {};
   state.items.forEach(function (x) { if (x.chain === chKey) liveOnChain[itemKey(ow, x)] = 1; });
   Object.keys(state.pendingMap).forEach(function (pk) {
    if (pk.indexOf(ow + ":" + chKey + ":") !== 0 || liveOnChain[pk]) return;
    var parts = pk.split(":");
    var ctk = customTokKey(ow, chKey, parts[2] || "");
    if (!state.customWatched[ctk] && !state.customFailedMap[ctk]) delete state.pendingMap[pk];
   });
   // 更新该链 EIP-7702 委托状态
   var otherDel = state.delegations.filter(function (d) { return d.chain !== chKey; });
   validDels.forEach(function (d) { delete state.revoked7702[delKey(ow, d)]; });
   if (!validDels.length) {
    Object.keys(state.pending7702).forEach(function (dk) {
     if (dk.indexOf(ow + ":" + chKey + ":7702:") === 0) delete state.pending7702[dk];
    });
   }
   state.delegations = otherDel.concat(validDels).sort(function (a, b) {
    return (a.tier === "critical" ? 0 : 1) - (b.tier === "critical" ? 0 : 1);
   });
  }
  function launchChainFetch(ow, chKey, seq, mSeq) {
   state.chainStates[chKey] = { status: "loading", data: null, error: "" };
   fetchRevokeApi("a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(chKey), 18000, chKey + " 节点超时")
    .then(function (res) {
     if (!alive() || state.scanSeq !== seq || state.owner !== ow) return;
     // 若请求期间仅该链发生了撤销操作，立即用最新版本重拉该链，绝不卡死在 loading！
     if (mSeq !== undefined && getChainMutate(chKey) !== mSeq) {
      launchChainFetch(ow, chKey, seq, getChainMutate(chKey));
      return;
     }
     applySingleChainResponse(ow, chKey, res && res.j);
     paint();
    })
    .catch(function (e) {
     if (!alive() || state.scanSeq !== seq || state.owner !== ow) return;
     // 无论是否发生过撤销，失败一律置为 error 以便用户随时单点重试！
     state.chainStates[chKey] = { status: "error", data: null, error: niceErr(e) };
     paint();
    });
  }
  function applyCustomItems(ow, chKey, tok, prevCustom, incomingItems) {
   var ctk = customTokKey(ow, chKey, tok);
   var baseOther = state.items.filter(function (x) {
    return !(x.custom && x.chain === chKey && lc(x.tokenAddr) === lc(tok));
   });
   var newCustom = filterKnownChainItems(incomingItems).map(function (x) { x.custom = true; return x; });
   if (newCustom.length) {
    delete state.customFailedMap[ctk];
    state.customWatched[ctk] = { owner: ow, chain: chKey, tokenAddr: lc(tok), lastItems: newCustom };
    var keepSet = {};
    newCustom.forEach(function (x) { keepSet[itemKey(ow, x)] = 1; delete state.revokedMap[itemKey(ow, x)]; });
    clearCustomPendingForToken(ow, chKey, tok, prevCustom, keepSet);
    state.items = mergeItemsDedup(ow, baseOther, newCustom, true);
    return { list: newCustom, keepSet: keepSet };
   }
   delete state.customWatched[ctk];
   delete state.customFailedMap[ctk];
   clearCustomPendingForToken(ow, chKey, tok, prevCustom, null);
   state.items = baseOther;
   return { list: [], keepSet: {} };
  }
  function recheckWatchedCustomForOwner(ow, seq) {
   var watched = Object.keys(state.customWatched)
    .filter(function (k) { return state.customWatched[k] && state.customWatched[k].owner === ow; })
    .map(function (k) { return { key: k, entry: state.customWatched[k] }; });
   if (!watched.length) return;
   watched.forEach(function (w) {
    var ctk = w.key;
    var entry = w.entry;
    var myTokSeq = bumpCustomTokSeq(ctk);
    var myChainMut = getChainMutate(entry.chain);
    state.customBgLoading++;
    fetchRevokeApi(
     "a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(entry.chain) + "&token=" + encodeURIComponent(entry.tokenAddr),
     18000,
     "自定义代币复查超时"
    ).then(function (res) {
     state.customBgLoading = Math.max(0, state.customBgLoading - 1);
     if (!alive() || state.scanSeq !== seq || state.owner !== ow) return;
     if (state.customTokSeq[ctk] !== myTokSeq || getChainMutate(entry.chain) !== myChainMut) { paint(); return; }
     var j = res && res.j;
     if (j && j.ok) {
      applyCustomItems(ow, entry.chain, entry.tokenAddr, entry.lastItems || [], j.items);
     } else {
      state.customFailedMap[ctk] = true;
      state.items = mergeItemsDedup(ow, state.items, entry.lastItems || [], false);
     }
     paint();
    }).catch(function () {
     state.customBgLoading = Math.max(0, state.customBgLoading - 1);
     if (!alive() || state.scanSeq !== seq || state.owner !== ow) return;
     if (state.customTokSeq[ctk] !== myTokSeq || getChainMutate(entry.chain) !== myChainMut) { paint(); return; }
     state.customFailedMap[ctk] = true;
     state.items = mergeItemsDedup(ow, state.items, entry.lastItems || [], false);
     paint();
    });
   });
  }
  function runScan(rawTarget) {
   if (isAnyBusy()) {
    state.batchMsg = "⏳ 正在执行授权操作或复查，请稍候完成后再重新检测";
    paint();
    return;
   }
   var target = String(rawTarget != null ? rawTarget : state.query).trim();
   state.query = target;
   // 先完成输入格式校验，再递增值使旧扫描失效，避免无效输入把进行中的扫描卡在 loading！
   if (!target) {
    state.err = "请先输入 0x 钱包地址或 .ailgns 域名，或点「连接钱包一键自查」";
    paint();
    return;
   }
   if (!isAddr(target) && !/^[^\s./@]+\.ailgns$/i.test(target)) {
    state.err = "格式不对：请输入 0x 开头 42 位钱包地址，或已注册的 .ailgns 域名";
    paint();
    return;
   }
   var seq = ++state.scanSeq;
   state.customSeq++;
   state.retrySeq++;
   state.rescanSeq++;
   state.customBgLoading = 0;
   state.retryingChain = "";
   state.rescanningKey = "";
   state.customBusy = false;
   state.batchMsg = "";
   state.customErr = "";
   state.customOkMsg = "";
   state.err = "";
   state.editingAddr = false;
   state.selectedChain = "all";
   state.selectedTab = "all";
   state.items = [];
   state.delegations = [];
   resetChainStates("loading");
   function startAll7(ownerAddr, domainName) {
    if (!alive() || state.scanSeq !== seq) return;
    state.resolving = false;
    state.owner = lc(ownerAddr);
    state.domain = domainName || "";
    paint();
    // 7 条公链同时并发独立拉取，每条链使用独立版本计数，互不干扰！
    CHAINS.forEach(function (c) {
     launchChainFetch(state.owner, c.key, seq, getChainMutate(c.key));
    });
    recheckWatchedCustomForOwner(state.owner, seq);
   }
   if (isAddr(target)) {
    startAll7(target, "");
   } else {
    state.resolving = true;
    state.owner = "";
    state.domain = "";
    paint();
    fetchRevokeApi("a=" + encodeURIComponent(target) + "&mode=resolve", 12000, "域名解析超时")
     .then(function (res) {
      if (!alive() || state.scanSeq !== seq) return;
      var j = res && res.j;
      if (!j || !j.ok || !isAddr(j.addr)) {
       state.resolving = false;
       resetChainStates("idle");
       state.err = (j && j.error) || "域名解析失败，请核对后重试";
       paint();
       return;
      }
      startAll7(j.addr, j.domain || target);
     })
     .catch(function (e) {
      if (!alive() || state.scanSeq !== seq) return;
      state.resolving = false;
      resetChainStates("idle");
      state.err = "域名解析失败（" + niceErr(e) + "），请直接输入 0x 地址或重试";
      paint();
     });
   }
  }
  function retryFailedChains(onlyChainKey) {
   var ow = curOwner();
   if (!ow || state.resolving || isAnyBusy()) return;
   var targets = onlyChainKey
    ? [onlyChainKey]
    : CHAINS.filter(function (c) {
      var st = state.chainStates[c.key];
      return st && st.status === "error";
     }).map(function (c) { return c.key; });
   if (!targets.length) return;
   var seq = state.scanSeq;
   var rSeq = ++state.retrySeq;
   var snapMut = {};
   state.retryingChain = onlyChainKey || "all";
   targets.forEach(function (ck) {
    snapMut[ck] = getChainMutate(ck);
    state.chainStates[ck] = { status: "loading", data: null, error: "" };
   });
   paint();
   Promise.all(targets.map(function (ck) {
    return fetchRevokeApi("a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(ck), 18000, ck + " 重试超时")
     .then(function (res) { return { ck: ck, j: res && res.j, err: "" }; })
     .catch(function (e) { return { ck: ck, j: null, err: niceErr(e) }; });
   })).then(function (list) {
    if (state.retrySeq === rSeq) state.retryingChain = "";
    if (!alive() || state.scanSeq !== seq || state.owner !== ow) { paint(); return; }
    list.forEach(function (one) {
     if (one.j) {
      if (getChainMutate(one.ck) !== snapMut[one.ck]) {
       launchChainFetch(ow, one.ck, seq, getChainMutate(one.ck));
      } else {
       applySingleChainResponse(ow, one.ck, one.j);
      }
     } else {
      state.chainStates[one.ck] = { status: "error", data: null, error: one.err || "节点超时" };
     }
    });
    paint();
   });
  }
  // 单条授权复查归零（支持 ERC-20 / NFT 全集 / ERC-721 单枚 / 自定义代币）
  function rescanSingleItem(r) {
   var ow = curOwner();
   if (!ow || !r || state.resolving || isAnyBusy()) return;
   var k = itemKey(ow, r);
   var ctk = customTokKey(ow, r.chain, r.tokenAddr);
   var seq = state.scanSeq;
   var rcSeq = ++state.rescanSeq;
   var myChainMut = getChainMutate(r.chain);
   var myTokSeq = r.custom ? bumpCustomTokSeq(ctk) : 0;
   state.rescanningKey = k;
   state.batchMsg = "正在链上复查 " + r.chainName + " · " + r.tokenSym + " 授权是否归零…";
   paint();
   var isSingleNft = Boolean(r.kind === "nft" && r.nftScope === "token" && r.tokenId);
   var qs = r.custom
    ? ("a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(r.chain) + "&token=" + encodeURIComponent(r.tokenAddr))
    : ("a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(r.chain) + "&token=" + encodeURIComponent(r.tokenAddr) + "&spender=" + encodeURIComponent(r.spenderAddr) + (r.kind === "nft" ? "&kind=nft" : "") + (isSingleNft ? ("&tokenId=" + encodeURIComponent(String(r.tokenId))) : ""));
   fetchRevokeApi(qs, 15000, "链上复查超时").then(function (res) {
    if (state.rescanSeq === rcSeq) state.rescanningKey = "";
    if (!alive() || state.scanSeq !== seq || getChainMutate(r.chain) !== myChainMut || state.owner !== ow) { paint(); return; }
    if (r.custom && state.customTokSeq[ctk] !== myTokSeq) { paint(); return; }
    var j = res && res.j;
    if (!j || !j.ok) {
     if (r.custom && state.customWatched[ctk]) state.customFailedMap[ctk] = true;
     state.batchMsg = "❌ " + r.tokenSym + " 复查失败（" + ((j && j.error) || "节点超时") + "），为防漏报仍保留风险项";
     paint();
     return;
    }
    if (r.custom) {
     var prevCustom = (state.customWatched[ctk] && state.customWatched[ctk].lastItems) || [r];
     var applied = applyCustomItems(ow, r.chain, r.tokenAddr, prevCustom, j.items);
     state.batchMsg = applied.list.length
      ? (applied.keepSet[k]
       ? ("⏳ 链上复查 " + r.tokenSym + " 授权仍未归零，请等待交易上链或重新取消")
       : ("✅ 链上确认 " + r.tokenSym + " 对 " + r.spenderName + " 授权已归零！"))
      : ("✅ 链上确认 " + r.chainName + " · " + r.tokenSym + " 对已知高危名单授权已归零！");
    } else {
     if (j.isZero === true) {
      var pend = state.pendingMap[k];
      delete state.pendingMap[k];
      state.revokedMap[k] = { txHash: pend ? pend.txHash : "", chKey: r.chain };
      state.batchMsg = "✅ 链上复查确认 " + r.chainName + " · " + r.tokenSym + " 授权已归零！";
     } else {
      state.batchMsg = "⏳ 链上复查 " + r.tokenSym + " 授权仍不为 0，请等待交易确认或重新取消";
     }
    }
    paint();
   }).catch(function (e) {
    if (state.rescanSeq === rcSeq) state.rescanningKey = "";
    if (!alive() || state.scanSeq !== seq || getChainMutate(r.chain) !== myChainMut || state.owner !== ow) { paint(); return; }
    if (r.custom && state.customWatched[ctk]) state.customFailedMap[ctk] = true;
    state.batchMsg = "❌ " + r.tokenSym + " 复查超时（" + niceErr(e) + "），仍保留原风险状态";
    paint();
   });
  }
  // 单链 EIP-7702 实时复查（严格布尔校验 active === false；若委托目标变更同步更新界面！）
  function rescan7702(d) {
   var ow = curOwner();
   if (!ow || !d || state.resolving || isAnyBusy()) return;
   var dk = delKey(ow, d);
   var seq = state.scanSeq;
   var rcSeq = ++state.rescanSeq;
   var myChainMut = getChainMutate(d.chain);
   state.rescanningKey = dk;
   state.batchMsg = "正在复查 " + d.chainName + " 钱包 EIP-7702 委托状态…";
   paint();
   fetchRevokeApi("a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(d.chain) + "&mode=7702", 12000, "复查 7702 超时")
    .then(function (res) {
     if (state.rescanSeq === rcSeq) state.rescanningKey = "";
     if (!alive() || state.scanSeq !== seq || getChainMutate(d.chain) !== myChainMut || state.owner !== ow) { paint(); return; }
     var j = res && res.j;
     if (!j || !j.ok || !j.eip7702 || typeof j.eip7702.active !== "boolean") {
      state.batchMsg = "❌ 复查 7702 失败，请重试";
      paint();
      return;
     }
     if (j.eip7702.active === false) {
      var pend = state.pending7702[dk];
      delete state.pending7702[dk];
      delete state.guide7702Open[dk];
      state.revoked7702[dk] = { txHash: pend ? pend.txHash : "", chKey: d.chain };
      state.batchMsg = "✅ 已链上确认 " + d.chainName + " 的 EIP-7702 账户委托已清零恢复普通钱包！";
     } else {
      // 若委托目标发生变化，同步刷新 state.delegations 以防展示旧委托地址
      if (CHAIN_MAP[j.eip7702.chain]) {
       var rest = state.delegations.filter(function (x) { return x.chain !== d.chain; });
       state.delegations = rest.concat([j.eip7702]).sort(function (a, b) {
        return (a.tier === "critical" ? 0 : 1) - (b.tier === "critical" ? 0 : 1);
       });
      }
      state.batchMsg = "⚠️ 链上复查 " + d.chainName + " 仍挂载 7702 委托（" + shortAddr(j.eip7702.delegate) + "），尚未清除";
     }
     paint();
    })
    .catch(function (e) {
     if (state.rescanSeq === rcSeq) state.rescanningKey = "";
     if (!alive() || state.scanSeq !== seq || getChainMutate(d.chain) !== myChainMut || state.owner !== ow) { paint(); return; }
     state.batchMsg = "❌ 复查 7702 超时（" + niceErr(e) + "），请重试";
     paint();
    });
  }
  // 自定义代币补查（覆盖跨链高危漏洞 + Anubis 假币黑名单；非破坏式合并，绝不误删全量扫描中其它授权！）
  function runCustomCheck() {
   var ow = curOwner();
   if (!ow) {
    state.customErr = "请先在上方输入并检测钱包地址";
    paint();
    return;
   }
   if (state.resolving || isAnyBusy()) return;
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
   var myTokSeq = bumpCustomTokSeq(ctk);
   var myChainMut = getChainMutate(chKey);
   state.customBusy = true;
   state.customErr = "";
   state.customOkMsg = "";
   paint();
   fetchRevokeApi(
    "a=" + encodeURIComponent(ow) + "&chain=" + encodeURIComponent(chKey) + "&token=" + encodeURIComponent(tok),
    18000,
    "自定义代币查询超时"
   ).then(function (res) {
    if (state.customSeq === cSeq) state.customBusy = false;
    if (!alive() || state.scanSeq !== seq || state.customTokSeq[ctk] !== myTokSeq || getChainMutate(chKey) !== myChainMut || state.owner !== ow) { paint(); return; }
    var j = res && res.j;
    if (!j || !j.ok) {
     if (state.customWatched[ctk]) state.customFailedMap[ctk] = true;
     state.customErr = (j && j.error) || "查询失败，请核对公链与代币合约地址";
    } else {
     var prevCustom = (state.customWatched[ctk] && state.customWatched[ctk].lastItems) || [];
     var applied = applyCustomItems(ow, chKey, tok, prevCustom, j.items);
     state.customOkMsg = applied.list.length
      ? ("🚨 发现 " + applied.list.length + " 条 " + j.tokenSym + " 高危授权，已加入上方列表，请立即取消！")
      : ("✅ 已核验 " + j.chainName + " 上的 " + j.tokenSym + "（余额 " + j.balFmt + "）：对已知高危漏洞/黑名单合约授权均为 0（其它第三方授权请结合上方全链列表查看）");
    }
    paint();
   }).catch(function (e) {
    if (state.customSeq === cSeq) state.customBusy = false;
    if (!alive() || state.scanSeq !== seq || state.customTokSeq[ctk] !== myTokSeq || getChainMutate(chKey) !== myChainMut) { paint(); return; }
    if (state.customWatched[ctk]) state.customFailedMap[ctk] = true;
    state.customErr = "自定义代币查询失败：" + niceErr(e);
    paint();
   });
  }
  // 🛡️ 单条授权撤销（严格只构造 approve(spender, 0) / setApprovalForAll(operator, false) / approve(0x0, tokenId)）
  function revokeSingle(r, fromBatch) {
   var targetOwner = curOwner();
   var blocked = fromBatch
    ? Boolean(state.resolving || state.busyKey || state.customBusy || state.retryingChain || state.rescanningKey)
    : Boolean(state.resolving || isAnyBusy());
   if (!r || !targetOwner || blocked) {
    return Promise.resolve({ ok: false, verified: false, userCancel: false, fatalWallet: false });
   }
   var spL = lc(r.spenderAddr);
   var tokL = lc(r.tokenAddr);
   var chInfo = CHAIN_MAP[r.chain];
   var isNft = r.kind === "nft";
   var isSingleNft = Boolean(isNft && r.nftScope === "token" && r.tokenId);
   var tidPad = isSingleNft ? pad32UintStr(r.tokenId) : "";
   if (!isAddr(spL) || !isAddr(tokL) || !chInfo || (isSingleNft && !tidPad)) {
    state.batchMsg = "安全校验未通过：合约参数无效";
    paint();
    return Promise.resolve({ ok: false, verified: false, userCancel: false, fatalWallet: false });
   }
   var seq = state.scanSeq;
   var k = itemKey(targetOwner, r);
   var ctk = customTokKey(targetOwner, r.chain, tokL);
   bumpChainMutate(r.chain);
   bumpCustomTokSeq(ctk);
   state.busyKey = k;
   state.batchMsg = "正在准备取消 " + chInfo.fullName + " · " + r.tokenSym + " 对 " + r.spenderName + " 的授权…";
   paint();
   return Promise.resolve().then(function () {
    return connectWalletForRevoke(targetOwner);
   }).then(function (w) {
    if (!alive() || state.scanSeq !== seq) throw new Error("SCAN_CHANGED");
    return ensureChain(w.eth, chInfo).then(function () {
     if (!alive() || state.scanSeq !== seq) throw new Error("SCAN_CHANGED");
     // 严格构造标准清零交易：
     // 1) ERC-721 单枚授权: approve(address(0), tokenId)
     // 2) NFT 全集授权: setApprovalForAll(operator, false)
     // 3) ERC-20 代币授权: approve(spender, 0)
     var data = isSingleNft
      ? ("0x095ea7b3" + pad32(ZERO_ADDR) + tidPad)
      : ((isNft ? "0xa22cb465" : "0x095ea7b3") + pad32(spL) + "0000000000000000000000000000000000000000000000000000000000000000");
     state.batchMsg = "请在钱包确认取消 " + chInfo.fullName + " · " + r.tokenSym + " 授权（额度归零，仅需少量 " + chInfo.gas + " Gas）…";
     paint();
     return withTimeout(A.wallets.ask(w.eth, {
      method: "eth_sendTransaction",
      params: [{ from: w.acc, to: tokL, data: data, value: "0x0", chainId: chInfo.hex }]
     }), 120000, "等待钱包签名确认超时，请检查钱包弹窗后重试").catch(function (txErr) {
      if (txErr && /超时|disconnect|not connected/i.test(String(txErr.message || ""))) txErr.fatalWallet = true;
      throw txErr;
     }).then(function (txHash) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash || ""))) {
       throw new Error("未拿到交易哈希，请在钱包记录确认是否已发出");
      }
      if (!alive() || state.scanSeq !== seq) throw new Error("SCAN_CHANGED");
      state.pendingMap[k] = { txHash: txHash, chKey: r.chain };
      state.batchMsg = "取消交易已发出（" + shortAddr(txHash) + "），正在等待出块并链上复核归零…";
      paint();
      return waitTxAndVerify(w.eth, chInfo, txHash, function () {
       return verifyZeroOnChain(w.eth, chInfo, targetOwner, tokL, spL, isNft, r.nftScope, r.tokenId);
      });
     });
    });
   }).then(function (done) {
    if (!alive() || state.scanSeq !== seq || curOwner() !== targetOwner) {
     if (state.busyKey === k) state.busyKey = "";
     return { ok: false, verified: false, userCancel: false, fatalWallet: false };
    }
    state.busyKey = "";
    if (done.verified === true && !done.pending) {
     bumpChainMutate(r.chain);
     bumpCustomTokSeq(ctk);
     delete state.pendingMap[k];
     state.revokedMap[k] = { txHash: done.txHash, chKey: r.chain };
     removeWatchedItem(targetOwner, r.chain, tokL, spL);
     state.batchMsg = "✅ 已链上确认取消 " + chInfo.fullName + " · " + r.tokenSym + " 对 " + r.spenderName + " 的授权！";
     paint();
     return { ok: true, verified: true, userCancel: false, fatalWallet: false };
    }
    state.pendingMap[k] = { txHash: done.txHash, chKey: r.chain };
    state.batchMsg = "⏳ " + chInfo.fullName + " · " + r.tokenSym + " 交易已提交但暂未确认归零，请稍后点「复查归零」核验！";
    paint();
    return { ok: false, verified: false, userCancel: false, fatalWallet: false, pending: true };
   }).catch(function (e) {
    var changed = e && e.message === "SCAN_CHANGED";
    if (state.busyKey === k) state.busyKey = "";
    if (!alive() || changed || state.scanSeq !== seq) return { ok: false, verified: false, userCancel: false, fatalWallet: false };
    if (e && e.clearPending) delete state.pendingMap[k];
    var cancel = isUserCancelErr(e);
    var fatalW = Boolean(e && e.fatalWallet);
    state.batchMsg = "❌ " + chInfo.fullName + " · " + r.tokenSym + " 取消未完成：" + niceErr(e);
    paint();
    return { ok: false, verified: false, userCancel: cancel, fatalWallet: fatalW };
   });
  }
  // ☠️ 一键取消高危 EIP-7702 账户委托：
  //   严禁 to=自身地址（防钱包剥离 authorizationList 时误调恶意委托代码）；
  //   严禁 nonce 读取失败回退 0x0（失败直接展开 2 步原生钱包关闭指引）；
  //   交易发往无代码惰性黑洞地址 DEAD_ADDR 且 value=0x0、data=0x，零自调用风险！
  function revoke7702(d) {
   var targetOwner = curOwner();
   if (!d || !targetOwner || state.resolving || isAnyBusy()) return;
   var chInfo = CHAIN_MAP[d.chain];
   if (!chInfo) return;
   var dk = delKey(targetOwner, d);
   var seq = state.scanSeq;
   bumpChainMutate(d.chain);
   state.busyKey = dk;
   state.batchMsg = "正在连接钱包尝试清除 " + chInfo.fullName + " 上的 EIP-7702 委托（指向零地址）…";
   paint();
   Promise.resolve().then(function () {
    return connectWalletForRevoke(targetOwner);
   }).then(function (w) {
    if (!alive() || state.scanSeq !== seq) throw new Error("SCAN_CHANGED");
    return ensureChain(w.eth, chInfo).then(function () {
     if (!alive() || state.scanSeq !== seq) throw new Error("SCAN_CHANGED");
     // 必须精确读到链上 pending nonce（绝不回退 0x0）；失败直接引导钱包原生 2 步关闭！
     return withTimeout(A.wallets.ask(w.eth, { method: "eth_getTransactionCount", params: [w.acc, "pending"] }), 8000, "读取账户 nonce 超时")
      .then(function (nonceHex) {
       var nextNonce = addOneHex(nonceHex);
       if (!nextNonce) throw new Error("UNSUPPORTED_7702_NONCE");
       state.batchMsg = "请在钱包确认清除 " + chInfo.fullName + " EIP-7702 账户委托（清空为 0x000…0000）…";
       paint();
       return withTimeout(A.wallets.ask(w.eth, {
        method: "eth_sendTransaction",
        params: [{
         from: w.acc,
         to: DEAD_ADDR,
         value: "0x0",
         data: "0x",
         type: "0x4",
         chainId: chInfo.hex,
         authorizationList: [{ chainId: chInfo.hex, address: ZERO_ADDR, nonce: nextNonce }]
        }]
       }), 90000, "等待钱包确认清除 7702 超时").then(function (txHash) {
        if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash || ""))) {
         throw new Error("UNSUPPORTED_7702_WALLET");
        }
        if (!alive() || state.scanSeq !== seq) throw new Error("SCAN_CHANGED");
        state.pending7702[dk] = { txHash: txHash, chKey: d.chain };
        state.batchMsg = "7702 清除交易已发出（" + shortAddr(txHash) + "），正在等待链上确认代码清零…";
        paint();
        return waitTxAndVerify(w.eth, chInfo, txHash, function () {
         return verify7702Cleared(chInfo, targetOwner);
        });
       });
      });
    });
   }).then(function (done) {
    if (!alive() || state.scanSeq !== seq || curOwner() !== targetOwner) {
     if (state.busyKey === dk) state.busyKey = "";
     return;
    }
    state.busyKey = "";
    if (done.verified === true && !done.pending) {
     bumpChainMutate(d.chain);
     delete state.pending7702[dk];
     delete state.guide7702Open[dk];
     state.revoked7702[dk] = { txHash: done.txHash, chKey: d.chain };
     state.batchMsg = "✅ 已链上确认清除 " + chInfo.fullName + " 的 EIP-7702 账户委托，钱包已恢复为普通安全账户！";
    } else {
     state.pending7702[dk] = { txHash: done.txHash, chKey: d.chain };
     state.batchMsg = "⏳ 7702 清除交易已提交但暂未确认，请稍后点「复查归零」确认！";
    }
    paint();
   }).catch(function (e) {
    var changed = e && e.message === "SCAN_CHANGED";
    if (state.busyKey === dk) state.busyKey = "";
    if (!alive() || changed || state.scanSeq !== seq) return;
    if (e && e.clearPending) delete state.pending7702[dk];
    if (isUserCancelErr(e)) {
     state.batchMsg = "❌ 你取消了钱包确认，7702 委托尚未清除";
    } else if (isUnsupported7702Err(e) || String((e && e.message) || "").indexOf("UNSUPPORTED_7702") >= 0) {
     state.guide7702Open[dk] = true;
     state.batchMsg = "ℹ️ 当前钱包暂不支持网页直接发起 7702 Type-4 撤销交易，已为你展开钱包自带 2 步一键关闭步骤，关完点「复查归零」即时核验！";
    } else {
     state.guide7702Open[dk] = true;
     state.batchMsg = "❌ 7702 清除未完成：" + niceErr(e) + "（也可按下方钱包原生 2 步引导直接关闭）";
    }
    paint();
   });
  }
  // 🧹 分类批量一键取消（严格白名单：仅允许 "critical" 高危 或 "unknown" 其它外部授权；绝不误撤官方/本站合约）
  function revokeBatch(targetTier) {
   if (targetTier !== "critical" && targetTier !== "unknown") return;
   var targetOwner = curOwner();
   if (!targetOwner || state.resolving || isAnyBusy()) return;
   var keys = activeItems(targetTier)
    .filter(function (x) { return !state.pendingMap[itemKey(targetOwner, x)]; })
    .map(function (x) { return itemKey(targetOwner, x); });
   if (!keys.length) {
    state.batchMsg = "当前没有待发起的新增授权项（已有待链上确认的请点击「复查归零」或单条重撤）";
    paint();
    return;
   }
   var seq = state.scanSeq;
   state.batchRunning = true;
   state.batchKind = targetTier;
   paint();
   var verifiedCnt = 0, pendingCnt = 0, failCnt = 0, idx = 0;
   var label = targetTier === "critical" ? "高危授权" : "其它非官方授权";
   function finish(stoppedByUser, keepErrMsg) {
    state.batchRunning = false;
    state.batchKind = "";
    if (!alive() || state.scanSeq !== seq || curOwner() !== targetOwner) return;
    if (keepErrMsg) { paint(); return; }
    var rem = activeItems(targetTier).length;
    if (rem === 0) {
     state.batchMsg = "✅ 全部 " + verifiedCnt + " 条" + label + "已链上确认取消归零！";
    } else if (stoppedByUser) {
     state.batchMsg = "已中止批量取消：已确认归零 " + verifiedCnt + " 条，仍剩余 " + rem + " 条" + label + "待处理。";
    } else {
     state.batchMsg = "批量取消结束：已确认归零 " + verifiedCnt + " 条" +
      (pendingCnt ? ("、待链上确认 " + pendingCnt + " 条") : "") +
      (failCnt ? ("、未完成 " + failCnt + " 条") : "") +
      "，仍剩余 " + rem + " 条" + label + "。";
    }
    paint();
   }
   function next() {
    if (!alive() || state.scanSeq !== seq || curOwner() !== targetOwner) {
     state.batchRunning = false;
     state.batchKind = "";
     return;
    }
    var cur = null;
    var liveList = activeItems(targetTier);
    while (idx < keys.length && !cur) {
     var wantK = keys[idx++];
     if (state.revokedMap[wantK] || state.pendingMap[wantK]) continue;
     cur = liveList.filter(function (x) { return itemKey(targetOwner, x) === wantK; })[0] || null;
    }
    if (!cur) { finish(false, false); return; }
    revokeSingle(cur, true).then(function (res) {
     if (res && res.verified) verifiedCnt++;
     else if (res && res.pending) pendingCnt++;
     else failCnt++;
     if (res && res.fatalWallet) { finish(true, true); return; }
     if (res && res.userCancel) { finish(true, false); return; }
     next();
    });
   }
   next();
  }
  // 🎨 渲染层（100% 落地 GPT-6.3 Astra 商业视觉方案 + 四级标注 + 7 链流式筛选）
  function paint() {
   if (!alive()) return;
   var ow = curOwner();
   var hasSession = Boolean(ow || state.resolving || state.err);
   var isBusy = isAnyBusy();
   var scanningAny = isScanningChains();
   var isConnected = isAddr(state.wallet);
   // 统计 7 链扫描进度
   var okChains = 0, failChains = 0, loadingChains = 0, partialChains = 0;
   CHAINS.forEach(function (c) {
    var st = state.chainStates[c.key] || { status: "idle" };
    if (st.status === "ok") {
     okChains++;
     if (st.data && st.data.partialDiscovery) partialChains++;
    } else if (st.status === "error") failChains++;
    else if (st.status === "loading") loadingChains++;
   });
   var customFailCnt = countCustomFailedFor(ow);
   var critItems = activeItems("critical");
   var unkItems = activeItems("unknown");
   var offItems = activeItems("official").concat(activeItems("ours"));
   var allActive = activeItems();
   var critBatchable = critItems.filter(function (x) { return !state.pendingMap[itemKey(ow, x)]; });
   var unkBatchable = unkItems.filter(function (x) { return !state.pendingMap[itemKey(ow, x)]; });
   var allDels = activeDelegations(false);
   var badDels = activeDelegations(true);
   var totalCrit = critItems.length + badDels.length;
   var urgentCrit = critItems.filter(function (x) { return x.hasBalance; }).length + badDels.length;
   var allItemsCount = state.items.length;
   // 顶部：未检或切换地址时显示完整搜索卡；检测中/已出结果收起成紧凑一行让风险直达首屏！
   var headerHtml = "";
   if (!hasSession || state.editingAddr) {
    headerHtml =
  '<section class="rv-card rv-hero">' +
  '<div class="rv-hd">' +
  '<div class="rv-hd-l">' +
  '<h1 class="rv-title">全链钱包授权安全中心</h1>' +
  '<p class="rv-sub">Anubis + 6 大外链并发实查 · 高危漏洞 · EIP-7702 委托 · 其它授权一键取消</p>' +
  "</div>" +
  '<div class="rv-hd-acts">' +
  '<button type="button" class="rv-btn-help" id="rv-btn-help">💬 问客服</button>' +
  '<button type="button" class="rv-btn-share" data-copy="' + esc(SHARE_URL) + '">🔗 分享链接</button>' +
  "</div>" +
  "</div>" +
  '<div class="rv-search">' +
  '<div class="rv-inp-wrap">' +
  '<input class="rv-inp" id="rv-q" type="text" placeholder="输入或粘贴 0x 钱包地址，或 .ailgns 域名…" value="' + esc(state.query) + '" autocomplete="off" spellcheck="false"' + (isBusy ? " disabled" : "") + ">" +
        (state.query && !isBusy ? '<button type="button" class="rv-clr" id="rv-clr" aria-label="清空">✕</button>' : "") +
  "</div>" +
  '<button type="button" class="rv-btn-pri" id="rv-go"' + (state.resolving || isBusy ? " disabled" : "") + '>' + (state.resolving ? "解析中…" : "🔍 开始全面体检") + "</button>" +
  "</div>" +
  '<div class="rv-quick">' +
  '<div class="rv-qbtns">' +
        (isConnected
  ? '<button type="button" class="rv-qbtn" id="rv-use-cur"' + (isBusy ? " disabled" : "") + '>👛 查当前钱包（' + esc(shortAddr(state.wallet)) + "）</button>"
  : '<button type="button" class="rv-qbtn" id="rv-conn-scan"' + (isBusy ? " disabled" : "") + '>👛 连接钱包一键自查</button>') +
  '<button type="button" class="rv-qbtn" id="rv-paste"' + (isBusy ? " disabled" : "") + '>📋 粘贴地址</button>' +
  "</div>" +
  '<span class="rv-qnote">🛡️ 免连钱包免签名 · 绝不索要私钥或助记词 · 0 平台费</span>' +
  "</div>" +
  "</section>";
   } else {
    headerHtml =
  '<section class="rv-card rv-compact-bar">' +
  '<div class="rv-cb-l">' +
  '<span class="rv-cb-tag">全链授权体检</span>' +
  '<code class="rv-cb-addr mono">' + esc(state.domain ? (state.domain + " (" + shortAddr(ow) + ")") : (ow ? shortAddr(ow) : state.query)) + "</code>" +
       (ow ? '<button type="button" class="rv-mini-cp" data-copy="' + esc(ow) + '">复制</button>' : "") +
  "</div>" +
  '<div class="rv-cb-acts">' +
  '<button type="button" class="rv-cbtn" id="rv-edit-addr"' + (isBusy ? " disabled" : "") + '>✏️ 换地址</button>' +
  '<button type="button" class="rv-cbtn" data-rescan-all' + (isBusy || state.resolving ? " disabled" : "") + '>🔄 重扫</button>' +
  '<button type="button" class="rv-cbtn" id="rv-btn-help">💬 客服</button>' +
  '<button type="button" class="rv-cbtn pri" data-copy="' + esc(SHARE_URL) + '">🔗 分享</button>' +
  "</div>" +
  "</section>";
   }
   // 风险总览卡（仅在已发起扫描后显示）
   var overviewHtml = "";
   if (state.err) {
    overviewHtml = '<div class="rv-banner warn"><div class="rv-b-in"><b>⚠️ ' + esc(state.err) + "</b></div></div>";
   } else if (state.resolving) {
    overviewHtml =
  '<div class="rv-card rv-loading">' +
  '<div class="rv-spin" aria-hidden="true"></div>' +
  '<div><b>正在解析 .ailgns 域名地址…</b><p>解析完成后将并发扫描 Anubis 及 6 条主流公链全部授权与 EIP-7702 委托</p></div>' +
  "</div>";
   } else if (ow) {
    var progPct = Math.round(((okChains + failChains) / CHAINS.length) * 100);
    var ovTone = totalCrit > 0 ? "bad" : (failChains > 0 || customFailCnt > 0 ? "warn" : (unkItems.length > 0 ? "unk" : (loadingChains > 0 ? "info" : "ok")));
    var ovKicker = totalCrit > 0
     ? "🚨 检出高危风险 · 建议立即处理"
     : (loadingChains > 0
      ? ("⏳ 正在 7 链并发实查（已完成 " + (okChains + failChains) + "/7 条链）")
      : (failChains > 0 || customFailCnt > 0
       ? ("⚠️ 有 " + (failChains + customFailCnt) + " 项节点查询超时，尚未完成全部核验")
       : (unkItems.length > 0
        ? "⚠️ 未发现已知恶意漏洞，但有其它外部授权建议清理"
        : (partialChains > 0
         ? "🛡️ 核心高危核验通过 · 部分链仅覆盖必查名单"
         : "🛡️ 7 链实查通过 · 未检出高危授权与恶意 7702"))));
    var critBreakHtml = "";
    if (critItems.length > 0 && badDels.length > 0) {
     critBreakHtml = '<span class="rv-hero-break">' + critItems.length + ' 项代币授权 + ' + badDels.length + ' 项账户委托</span>';
    } else if (critItems.length > 0) {
     critBreakHtml = '<span class="rv-hero-break">含 ' + critItems.length + ' 项高危代币授权</span>';
    } else if (badDels.length > 0) {
     critBreakHtml = '<span class="rv-hero-break">含 ' + badDels.length + ' 项高危 7702 委托</span>';
    }
    overviewHtml =
  '<section class="rv-overview ' + ovTone + '">' +
  '<div class="rv-ov-l">' +
  '<div class="rv-b-kicker">' + esc(ovKicker) + "</div>" +
  '<div class="rv-metrics">' +
  '<div class="rv-m hero ' + (totalCrit > 0 ? "bad" : "ok") + '">' +
  '<div class="rv-m-main"><b class="rv-m-n">' + totalCrit + '</b><span>项高危</span></div>' +
         critBreakHtml +
  "</div>" +
  '<div class="rv-m-subgrid">' +
  '<div class="rv-m ' + (unkItems.length > 0 ? "unk" : "") + '"><b class="rv-m-n">' + unkItems.length + '</b><span>项其它外部</span></div>' +
  '<div class="rv-m off"><b class="rv-m-n">' + offItems.length + '</b><span>项官方/本站</span></div>' +
  '<div class="rv-m ' + (badDels.length > 0 ? "bad" : "") + '"><b class="rv-m-n">' + allDels.length + '</b><span>项账户委托</span></div>' +
  "</div>" +
  "</div>" +
  '<div class="rv-prog-wrap">' +
  '<div class="rv-prog-bar"><i style="width:' + progPct + '%"></i></div>' +
  '<div class="rv-prog-txt"><span>已核验 ' + okChains + '/7 条链</span>' +
         (urgentCrit > 0 ? ('<span class="rv-dot">·</span><span>含 ' + urgentCrit + ' 项极危急撤</span>') : "") +
         (failChains > 0 ? ('<span class="rv-dot">·</span><span>' + failChains + ' 条超时</span>') : "") +
         (allDels.length === 0 && okChains === CHAINS.length ? '<span class="rv-dot">·</span><span>全 7 链无 7702 委托</span>' : "") +
  "</div>" +
  "</div>" +
  "</div>" +
  '<div class="rv-ov-acts">' +
       (critBatchable.length > 0
  ? ('<button type="button" class="rv-btn-danger" data-batch-tier="critical"' + (isBusy ? " disabled" : "") + '>' +
          (state.batchRunning && state.batchKind === "critical" ? "⏳ 正在批量撤销高危…" : ("🧹 撤销 " + critBatchable.length + " 项高危代币授权")) +
  "</button>")
        : "") +
       (unkBatchable.length > 0
  ? ('<button type="button" class="rv-btn-unk-all" data-batch-tier="unknown"' + (isBusy ? " disabled" : "") + '>' +
          (state.batchRunning && state.batchKind === "unknown" ? "⏳ 正在批量取消其它…" : ("🧹 清理 " + unkBatchable.length + " 项其它外部授权")) +
  "</button>")
        : "") +
       (failChains > 0
  ? ('<button type="button" class="rv-btn-sm warn" data-retry-all' + (isBusy || scanningAny ? " disabled" : "") + '>🔄 重试超时公链（' + failChains + "）</button>")
        : "") +
  "</div>" +
  "</section>";
   }
   // 独立醒目的「EIP-7702 账户委托检测」卡片区（任一链检出即置顶显示！）
   var eip7702Html = "";
   if (ow && state.delegations.length > 0) {
    eip7702Html =
  '<section class="rv-card rv-7702-card' + (badDels.length > 0 ? " bad" : "") + '">' +
  '<div class="rv-7702-hd">' +
  '<b>' + (badDels.length > 0 ? ("⚡ 检测到恶意账户委托（" + state.delegations.length + " 项）") : ("⚡ 检测到 EIP-7702 账户委托（" + state.delegations.length + " 项）")) + "</b>" +
  "</div>" +
  '<div class="rv-7702-list">' + state.delegations.map(function (d) {
       var dk = delKey(ow, d);
       var ch = CHAIN_MAP[d.chain];
       var rev = state.revoked7702[dk];
       var pend = !rev && state.pending7702[dk];
       var rowBusy = state.busyKey === dk;
       var guideOpen = Boolean(state.guide7702Open[dk]) && !rev;
       var clsTone = rev ? "done" : (d.tier === "critical" ? "bad" : "off");
       return '<div class="rv-7702-row ' + clsTone + '">' +
  '<div class="rv-7702-main">' +
  '<div class="rv-7702-top">' +
          chainIconHtml(ch) + '<b>' + esc(d.chainName) + "</b>" +
  '<em class="rv-tag ' + (rev ? "ok" : (d.tier === "critical" ? "bad" : "off")) + '">' + esc(rev ? "✅ 已清除恢复普通账户" : d.badge) + "</em>" +
  "</div>" +
         (d.tier === "critical" && !rev
  ? '<div class="rv-7702-warn">⚠️ 请勿转入 Gas 或代币，谨防黑客秒扫！</div>'
  : '<div class="rv-7702-lbl">' + esc(d.label) + "</div>") +
  '<div class="rv-7702-addr"><span>委托合约：</span><code class="mono">' + esc(shortAddr(d.delegate)) + '</code>' +
  '<button type="button" class="rv-mini-cp" data-copy="' + esc(d.delegate) + '">复制</button>' +
  "</div>" +
  '<details class="rv-7702-det">' +
  '<summary>查看 EIP-7702 原理与风险详情</summary>' +
  '<div class="rv-7702-det-bd">' +
  '<p class="rv-7702-why"><b>' + esc(d.label) + '</b>：' + esc(d.reason) + "</p>" +
  '<p class="rv-7702-tech">钱包地址链上代码以 <code>0xef0100</code> 开头即代表挂载了 EIP-7702 账户委托，委托合约可代理操作钱包权限。</p>' +
  "</div>" +
  "</details>" +
  "</div>" +
  '<div class="rv-7702-act">' +
         (rev
  ? ('<span class="rv-done-badge">✅ 已安全清除</span>' + (rev.txHash ? txLinkHtml(ch, rev.txHash, "查看链上凭证 ↗") : ""))
  : ('<button type="button" class="' + (d.tier === "critical" ? "rv-btn-danger sm" : "rv-btn-rev") + '" data-revoke-7702="' + esc(dk) + '"' + (isBusy ? " disabled" : "") + '>' +
            (rowBusy ? "处理中…" : "🛡️ 取消 1 项账户委托") +
  "</button>" +
  '<div class="rv-7702-subacts">' +
  '<button type="button" class="rv-btn-xs" data-rescan-7702="' + esc(dk) + '"' + (isBusy ? " disabled" : "") + '>' + (state.rescanningKey === dk ? "复查中…" : "🔄 复查归零") + "</button>" +
  '<button type="button" class="rv-btn-xs" data-toggle-7702-guide="' + esc(dk) + '">' + (guideOpen ? "收起指引" : "钱包关闭指引") + "</button>" +
  "</div>" +
           (pend && pend.txHash ? txLinkHtml(ch, pend.txHash, "查看待确认交易 ↗") : ""))) +
  "</div>" +
        (guideOpen ? (
  '<div class="rv-7702-guide">' +
  '<b>📖 如当前钱包限制外部网页直接发 Type-4，请按 2 步在钱包内原生一键关闭：</b>' +
  '<ul>' +
  '<li><b>MetaMask 小狐狸：</b>点顶部账户名 →「账户详情」→「智能账户（Smart Account）」→ 关闭 <b>' + esc(d.chainName) + '</b> 开关并确认。</li>' +
  '<li><b>OKX 钱包：</b>打开「首页 → 更多/安全中心 → 授权管理 → EIP-7702 委托」→ 找到 <code>' + esc(shortAddr(d.delegate)) + '</code> 点撤销。</li>' +
  '<li><b>TokenPocket / Bitget：</b>打开对应钱包「安全检测 / 授权管理 → 智能账户/7702」→ 点关闭委托恢复普通 EOA 账户。</li>' +
  "</ul>" +
          (d.malicious ? '<p class="rv-7702-trap">🚨 <b>防盗提醒（Gas Trap）：</b>该 7702 合约属于恶意自动扫币黑名单，<b>切勿直接往此钱包充入 Gas</b>（会被黑客几秒内抢扫）！如钱包内仍有 Anubis 链锁仓或待领资产，请立刻进入 <a href="#/rescue-check/' + esc(ow) + '">🛡️ 资产抢回（抢不到不收费）</a> 免费查可追回估值并提交排队，或通过 <a href="#/feedback">📮 官方工单</a> 联系团队。</p>' : "") +
  "</div>"
        ) : "") +
  "</div>";
      }).join("") + "</div>" +
  "</section>";
   }
   // 实时操作反馈 Toast
   var toastHtml = "";
   if (state.batchMsg) {
    var mCls = state.batchMsg.indexOf("✅") === 0 ? "ok" : (state.batchMsg.indexOf("❌") === 0 ? "bad" : "info");
    toastHtml = '<div class="rv-toast ' + mCls + '">' + esc(state.batchMsg) + "</div>";
   }
   // 7 链流式状态与筛选栏（含「全部 7 链」共 8 格）
   var chainBarHtml =
    '<section class="rv-card rv-chains-card">' +
  '<div class="rv-sec-hd"><b>7 条公链实时状态（点链名可筛选 · 超时可单点重试）</b><span>Anubis 全量日志 · 外链全量 + Multicall3 实链核验</span></div>' +
  '<div class="rv-cgrid">' +
  '<button type="button" class="rv-cpill all' + (state.selectedChain === "all" ? " active" : "") + '" data-filter-chain="all">' +
  '<span class="rv-cp-top"><span class="rv-cico" style="--cc:#6545D8">ALL</span><span class="rv-cp-name">全部 7 链</span></span>' +
  '<span class="rv-cp-st">' + (ow ? (allActive.length + " 项代币授权") : "准备就绪") + "</span>" +
  "</button>" +
      CHAINS.map(function (ch) {
       var cs = state.chainStates[ch.key] || { status: "idle", data: null, error: "" };
       var stCls = cs.status;
       var stTxt = "待检测";
       if (cs.status === "loading") {
        stTxt = "扫描中…";
       } else if (cs.status === "error") {
        stCls = "warn";
        stTxt = "超时 · 点重试";
       } else if (cs.status === "ok") {
        var cTokCrit = critItems.filter(function (x) { return x.chain === ch.key; }).length;
        var cDelCrit = badDels.filter(function (d) { return d.chain === ch.key; }).length;
        var cCrit = cTokCrit + cDelCrit;
        var cUnk = unkItems.filter(function (x) { return x.chain === ch.key; }).length;
        var cTot = allActive.filter(function (x) { return x.chain === ch.key; }).length;
        if (cCrit > 0) {
         stCls = "bad";
         stTxt = (cTokCrit === 0 && cDelCrit > 0) ? (cDelCrit + " 高危委托") : (cCrit + " 高危");
        }
        else if (cUnk > 0) { stCls = "unk"; stTxt = cUnk + " 其它"; }
        else if (cTot > 0) { stCls = "ok"; stTxt = cTot + " 官方"; }
        else { stCls = "ok"; stTxt = "0 授权"; }
       }
       var isActive = state.selectedChain === ch.key;
       var attr = cs.status === "error"
        ? (' data-retry-chain="' + ch.key + '"' + (isBusy ? " disabled" : ""))
        : (' data-filter-chain="' + ch.key + '"');
       return '<button type="button" class="rv-cpill ' + stCls + (isActive ? " active" : "") + '"' + attr + '>' +
  '<span class="rv-cp-top">' + chainIconHtml(ch) + '<span class="rv-cp-name">' + esc(ch.name) + "</span></span>" +
  '<span class="rv-cp-st">' + esc(stTxt) + "</span>" +
  "</button>";
      }).join("") +
  "</div>" +
    "</section>";
   // 四级分组 Tab + 全量授权明细列表
   var listSectionHtml = "";
   if (ow) {
    var chainScoped = state.selectedChain === "all"
     ? state.items
     : state.items.filter(function (x) { return x.chain === state.selectedChain; });
    var cntAll = chainScoped.length;
    var cntCrit = chainScoped.filter(function (x) { return x.tier === "critical"; }).length;
    var cntUnk = chainScoped.filter(function (x) { return x.tier === "unknown"; }).length;
    var cntOff = chainScoped.filter(function (x) { return x.tier === "official" || x.tier === "ours"; }).length;
    var visibleItems = chainScoped.filter(function (x) {
     if (state.selectedTab === "critical") return x.tier === "critical";
     if (state.selectedTab === "unknown") return x.tier === "unknown";
     if (state.selectedTab === "official") return x.tier === "official" || x.tier === "ours";
     return true;
    });
    var tabsHtml =
  '<div class="rv-tabs" role="tablist">' +
  '<button type="button" class="rv-tab' + (state.selectedTab === "all" ? " active" : "") + '" data-tab="all">代币授权（' + cntAll + "）</button>" +
  '<button type="button" class="rv-tab bad' + (state.selectedTab === "critical" ? " active" : "") + '" data-tab="critical">🚨 高危风险（' + cntCrit + "）</button>" +
  '<button type="button" class="rv-tab unk' + (state.selectedTab === "unknown" ? " active" : "") + '" data-tab="unknown">⚠️ 其它外部（' + cntUnk + "）</button>" +
  '<button type="button" class="rv-tab off' + (state.selectedTab === "official" ? " active" : "") + '" data-tab="official">🏛 官方与本站（' + cntOff + "）</button>" +
  "</div>";
    var rowsHtml = "";
    if (!visibleItems.length) {
     var selChainFailed = state.selectedChain !== "all" && state.chainStates[state.selectedChain] && state.chainStates[state.selectedChain].status === "error";
     rowsHtml = '<div class="rv-empty">' +
      (scanningAny
       ? "⏳ 正在并发读取各公链授权记录，稍候即出…"
       : ((selChainFailed || (state.selectedChain === "all" && failChains > 0))
        ? "⚠️ 部分公链查询超时，请点击上方超时公链重试完成核验"
        : (state.selectedTab === "critical"
         ? "✅ 当前筛选范围内未检出高危风险授权"
         : (state.selectedTab === "unknown"
          ? "✅ 当前筛选范围内没有其它未知外部授权"
          : (allItemsCount === 0 ? "✅ 当前 7 链未检出生效中的代币/NFT 授权" : "当前分类下暂无授权记录"))))) +
  "</div>";
    } else {
     rowsHtml = '<div class="rv-list">' + visibleItems.map(function (r) {
      var k = itemKey(ow, r);
      var ch = CHAIN_MAP[r.chain] || { short: r.chain, name: r.chainName, color: "#6545D8", gas: r.gas };
      var rev = state.revokedMap[k];
      var pend = !rev && state.pendingMap[k];
      var isRowBusy = state.busyKey === k;
      var isOff = r.tier === "official" || r.tier === "ours";
      var rowCls = rev ? "done" : (pend ? "pend" : (r.tier === "critical" ? (r.hasBalance ? "urgent" : "crit") : (r.tier === "unknown" ? "unk" : (r.tier === "ours" ? "ours" : "off"))));
      var badgeCls = r.tier === "critical" ? "bad" : (r.tier === "unknown" ? "unk" : (r.tier === "ours" ? "ours" : "off"));
      var rawBadge = String(r.badge || "");
      var hasEmoji = /^[\u2600-\u27BF\uD83C-\uDBFF]/.test(rawBadge);
      var badgePrefix = hasEmoji ? "" : (r.tier === "critical" ? "🚨 " : (r.tier === "unknown" ? "⚠️ " : (r.tier === "ours" ? "✅ " : "🏛 ")));
      var gasTxt = r.gasKnown
       ? (r.hasGas ? ("Gas " + r.gasBal + " " + r.gas) : ("⚠️ 缺 " + r.gas))
       : ("需少量 " + r.gas);
      return '<div class="rv-item ' + rowCls + '">' +
  '<div class="rv-it-asset">' +
  '<div class="rv-it-ch">' + chainIconHtml(ch) + '<span>' + esc(ch.name) + "</span>" +
         (r.tier === "critical" && r.hasBalance && !rev ? '<em class="rv-pill-urg">有币急撤</em>' : "") +
         (r.kind === "nft" ? '<em class="rv-pill-nft">NFT</em>' : "") +
         (r.custom ? '<em class="rv-pill-cst">补查</em>' : "") +
  "</div>" +
  '<div class="rv-it-tok"><b>' + esc(r.tokenSym) + '</b><span class="rv-it-bal">' + esc(r.kind === "nft" ? (r.nftScope === "token" && r.balFmt ? r.balFmt : "全部集合权限") : (r.balKnown === false ? "余额未知" : ("余额 " + r.balFmt))) + "</span></div>" +
  "</div>" +
  '<div class="rv-it-sp">' +
  '<div class="rv-it-spn"><em class="rv-tag ' + badgeCls + '">' + badgePrefix + esc(rawBadge) + '</em> <span class="rv-sp-title">' + esc(r.spenderName) + "</span></div>" +
  '<div class="rv-it-spa"><code class="mono">' + esc(shortAddr(r.spenderAddr)) + '</code>' +
  '<button type="button" class="rv-mini-cp" data-copy="' + esc(r.spenderAddr) + '">复制</button>' +
         (r.note ? ('<span class="rv-sp-note">' + esc(r.note) + "</span>") : "") +
  "</div>" +
  "</div>" +
  '<div class="rv-it-alw">' +
  '<b class="' + (rev ? "ok" : (pend ? "warn" : (r.tier === "critical" ? "bad" : (r.tier === "unknown" ? "unk" : "ink")))) + '">' +
         (rev ? "0（已取消）" : (pend ? "待链上确认" : esc(r.allowanceFmt))) +
  "</b>" +
        (!rev ? ('<span class="' + (r.gasKnown && !r.hasGas ? "rv-gas-warn" : "rv-gas-ok") + '">' + esc(gasTxt) + "</span>") : "") +
  "</div>" +
  '<div class="rv-it-act">' +
        (rev
  ? ('<span class="rv-done-badge">✅ 已取消</span>' + (rev.txHash ? txLinkHtml(ch, rev.txHash, "链上凭证 ↗") : ""))
         : (pend
  ? ('<div class="rv-pend-acts">' +
  '<button type="button" class="rv-btn-xs warn" data-rescan-item="' + esc(k) + '"' + (isBusy ? " disabled" : "") + '>' + (state.rescanningKey === k ? "复查中…" : "🔄 复查") + "</button>" +
  '<button type="button" class="rv-btn-rev sm" data-revoke-key="' + esc(k) + '"' + (isBusy ? " disabled" : "") + '>' + (isRowBusy ? "确认中…" : "重撤") + "</button>" +
  "</div>" +
           (pend.txHash ? txLinkHtml(ch, pend.txHash, "待确认交易 ↗") : ""))
  : ('<button type="button" class="' + (r.tier === "critical" ? "rv-btn-rev danger" : (isOff ? "rv-btn-rev ghost" : "rv-btn-rev")) + '" data-revoke-key="' + esc(k) + '"' + (isBusy ? " disabled" : "") + '>' +
            (isRowBusy ? "确认中…" : (r.tier === "critical" ? "🛡️ 立即撤销" : (isOff ? "取消授权" : "🧹 取消授权"))) +
  "</button>"))) +
  "</div>" +
  "</div>";
     }).join("") + "</div>";
    }
    listSectionHtml =
  '<section class="rv-card rv-list-card">' +
      tabsHtml +
      rowsHtml +
  "</section>";
   }
   var emptyGuideHtml = !hasSession
    ? '<div class="rv-guide-row">' +
  '<div class="rv-gstep"><b>1</b><span>免连钱包粘贴 0x 地址或 .ailgns 域名，7 条公链独立并发秒查，彻底告别超时</span></div>' +
  '<div class="rv-gstep"><b>2</b><span>自动列出全部高危漏洞、钓鱼合约、EIP-7702 委托与其它未知授权，官方与本站合约清晰标出</span></div>' +
  '<div class="rv-gstep"><b>3</b><span>支持「一键撤销高危」「一键取消其它非官方授权」与「EIP-7702 一键取消」，0 平台费</span></div>' +
  "</div>"
    : "";
   // 底部可折叠工具区（资产抢回直达 / 自定义代币补查 / 波场指引 / 隐私分享）
   var rescueHref = ow ? ("#/rescue-check/" + esc(ow)) : "#/rescue-check";
   var toolsHtml =
    '<div class="rv-tools">' +
  '<div class="rv-acc">' +
  '<a class="rv-acc-hd" href="' + rescueHref + '" style="text-decoration:none">' +
  '<span class="rv-acc-t">🛡️ 钱包已被盗 / 中了 7702 恶意委托？前往「资产抢回」</span><span class="rv-acc-sub">免私钥免费查估值 · 抢不到不收费</span><i class="rv-chev">›</i>' +
  "</a>" +
  "</div>" +
  '<div class="rv-acc' + (state.openSec.custom ? " open" : "") + '">' +
  '<button type="button" class="rv-acc-hd" data-toggle-sec="custom">' +
  '<span class="rv-acc-t">🔎 自定义代币合约补查</span><span class="rv-acc-sub">针对未收录的小众币直查 8 大高危漏洞与假币黑名单</span><i class="rv-chev">›</i>' +
  "</button>" +
      (state.openSec.custom ? (
  '<div class="rv-acc-bd">' +
  '<div class="rv-cst-row">' +
  '<select class="rv-sel" id="rv-cst-chain" aria-label="选择公链">' +
          CHAINS.map(function (c) { return '<option value="' + c.key + '"' + (state.customChain === c.key ? " selected" : "") + '>' + esc(c.fullName) + "</option>"; }).join("") +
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
  '<span class="rv-acc-t">🔴 波场（TRON）风险合约与撤销指引</span><span class="rv-acc-sub">如曾用波场跨链必看</span><i class="rv-chev">›</i>' +
  "</button>" +
      (state.openSec.tron ? (
  '<div class="rv-acc-bd">' +
  '<p class="rv-note">波场 TRON 不走 EVM 钱包签名，请打开 <b>OKX 钱包 / TronLink / TP 钱包 → 资产安全 → 授权管理（TRON）</b> 对照以下风险合约撤销 USDT 等授权：</p>' +
  '<div class="rv-tron-list">' + TRON_ADDRS.map(function (t) {
         return '<div class="rv-tron-row"><span><b>' + esc(t.label) + '</b><code class="mono">' + esc(t.addr) + '</code></span><button type="button" class="rv-mini-cp" data-copy="' + esc(t.addr) + '">复制地址</button></div>';
        }).join("") + "</div>" +
  "</div>"
      ) : "") +
  "</div>" +
  '<div class="rv-acc' + (state.openSec.share ? " open" : "") + '">' +
  '<button type="button" class="rv-acc-hd" data-toggle-sec="share">' +
  '<span class="rv-acc-t">📤 分享全链安全检测链接给朋友 / 微信群 / DeBox 群</span><span class="rv-acc-sub">不带个人地址 · 保护隐私</span><i class="rv-chev">›</i>' +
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
   root.innerHTML =
    '<div class="rv-r">' +
     headerHtml +
     overviewHtml +
     eip7702Html +
     toastHtml +
     chainBarHtml +
     listSectionHtml +
     emptyGuideHtml +
     toolsHtml +
    "</div>";
  }
  // 统一事件委托（仅绑定独立 #rv-root）
  root.onclick = function (ev) {
   if (!alive()) return;
   var t = ev.target;
   if (!t || !t.closest) return;
   var cpBtn = t.closest("[data-copy]");
   if (cpBtn) { copyText(cpBtn.getAttribute("data-copy") || "", cpBtn); return; }
   if (t.closest("#rv-btn-help")) {
    var fab = document.querySelector(".cb-fab") || document.querySelector(".cb-tab");
    if (fab) fab.click();
    return;
   }
   if (t.closest("#rv-edit-addr")) {
    if (isAnyBusy()) return;
    state.editingAddr = true;
    paint();
    var qEl = document.getElementById("rv-q");
    if (qEl) { qEl.focus(); qEl.select(); }
    return;
   }
   if (t.closest("#rv-go")) {
    var inp = document.getElementById("rv-q");
    runScan(inp ? inp.value : state.query);
    return;
   }
   if (t.closest("#rv-clr")) {
    if (isAnyBusy()) return;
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
    if (isAnyBusy()) return;
    var connSeq = state.scanSeq;
    connectWalletForRevoke("").then(function (w) {
     if (!alive() || state.scanSeq !== connSeq) return;
     state.wallet = w.acc;
     runScan(w.acc);
    }).catch(function (e) {
     if (!alive() || state.scanSeq !== connSeq) return;
     state.err = niceErr(e);
     paint();
    });
    return;
   }
   if (t.closest("#rv-paste")) {
    if (isAnyBusy()) return;
    var pasteSeq = state.scanSeq;
    if (navigator.clipboard && navigator.clipboard.readText) {
     navigator.clipboard.readText().then(function (txt) {
      if (!alive() || state.scanSeq !== pasteSeq) return;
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
   if (t.closest("[data-rescan-all]")) {
    if (state.owner || state.query) runScan(state.domain || state.owner || state.query);
    return;
   }
   var retryCh = t.closest("[data-retry-chain]");
   if (retryCh) { retryFailedChains(retryCh.getAttribute("data-retry-chain")); return; }
   if (t.closest("[data-retry-all]")) { retryFailedChains(""); return; }
   var filtCh = t.closest("[data-filter-chain]");
   if (filtCh) {
    state.selectedChain = filtCh.getAttribute("data-filter-chain") || "all";
    paint();
    return;
   }
   var tabBtn = t.closest("[data-tab]");
   if (tabBtn) {
    state.selectedTab = tabBtn.getAttribute("data-tab") || "all";
    paint();
    return;
   }
   var batchBtn = t.closest("[data-batch-tier]");
   if (batchBtn) {
    revokeBatch(batchBtn.getAttribute("data-batch-tier"));
    return;
   }
   var revOne = t.closest("[data-revoke-key]");
   if (revOne) {
    var rk = revOne.getAttribute("data-revoke-key");
    var ow = curOwner();
    var hit = ow && state.items.filter(function (x) { return itemKey(ow, x) === rk; })[0];
    if (hit) revokeSingle(hit, false);
    return;
   }
   var rescanItemBtn = t.closest("[data-rescan-item]");
   if (rescanItemBtn) {
    var ik = rescanItemBtn.getAttribute("data-rescan-item");
    var ow2 = curOwner();
    var hit2 = ow2 && state.items.filter(function (x) { return itemKey(ow2, x) === ik; })[0];
    if (hit2) rescanSingleItem(hit2);
    return;
   }
   var rev7 = t.closest("[data-revoke-7702]");
   if (rev7) {
    var dk = rev7.getAttribute("data-revoke-7702");
    var ow3 = curOwner();
    var hitD = ow3 && state.delegations.filter(function (d) { return delKey(ow3, d) === dk; })[0];
    if (hitD) revoke7702(hitD);
    return;
   }
   var rs7 = t.closest("[data-rescan-7702]");
   if (rs7) {
    var dk2 = rs7.getAttribute("data-rescan-7702");
    var ow4 = curOwner();
    var hitD2 = ow4 && state.delegations.filter(function (d) { return delKey(ow4, d) === dk2; })[0];
    if (hitD2) rescan7702(hitD2);
    return;
   }
   var gd7 = t.closest("[data-toggle-7702-guide]");
   if (gd7) {
    var dk3 = gd7.getAttribute("data-toggle-7702-guide");
    state.guide7702Open[dk3] = !state.guide7702Open[dk3];
    paint();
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
    if (!state.query && !state.owner && !isAnyBusy()) {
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
     if (!state.query && !state.owner && !isAnyBusy()) runScan(state.wallet);
     else paint();
    }
   }).catch(function () {});
  }
 }
 A.pages.revoke = renderRevoke;
 A.pages.butter = renderRevoke;
})();
