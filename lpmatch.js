// 🤝 撮合 LP · 442 分账（#/lpmatch，站长 2026-12-08 拍板）
//   · 独立普通 EOA 专户地址（零自定义托管合约，彻底杜绝智能合约漏洞与官方升级卡死风险）
//   · 大户/提供方出 AiLGNS（不卖币），客户出等值 gLGNS 或 LGNS，配对进官方 Helix 高息池（0% 加/拆池税）
//   · 平台垫付官方涡轮 DAI，从总产出先扣实际涡轮与周转成本（默认 3.5%，链上可查），剩余净收益 40% 客户 / 40% 提供方 / 20% 平台
//   · 资金全链路直连官方合约（HelixRouter / GaugeLPManager / Turbine / LFEO），每笔入场、质押、分账、打款、退本均经链上回执核验留证
(function () {
  "use strict";

  var A = window.AIL;
  var K = function () { return A.otcKit; };
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  var DAI          = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var AILGNS       = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
  var LGNS         = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
  var GLGNS        = "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c";
  var PAIR_DAI     = "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0";
  var HELIX_ROUTER = "0x0527935979d10685b8571fa02a8dedbd6f3024e3";
  var GAUGE_MGR    = "0x5ddc8a13eabda89593beb885ab8b2afda26a3587";
  var GAUGE_REG    = "0x8b52b9e85f7ce788c2c141cc2eb98965c705abb0";
  var GAUGE_VOT    = "0x81a42a20f754dbecf7aee69685d844a880dea618";
  var GAUGE_HLT    = "0xb8bc3c6b90aadd9aff393ecb4297b7fd6876f510";
  var CLOCK        = "0x6c5352e15a8327c3f44898fe220100edc2989c58";
  var TURBINE      = "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad";

  var POOLS = [
    { id: "glgns", name: "AiLGNS / gLGNS", pair: "0xbfaae809c1803ec4ae73a506309b3036c48d65a8", tokAddr: GLGNS, tokSym: "gLGNS", tokDec: 18, tokDp: 6, ico: "icons/tokens/glgns.png?v=1", hot: 1 },
    { id: "lgns",  name: "AiLGNS / LGNS",  pair: "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2", tokAddr: LGNS,  tokSym: "LGNS",  tokDec: 9,  tokDp: 2, ico: "icons/tokens/lgns.png?v=1",  hot: 0 }
  ];
  var POOL_MAP = { glgns: POOLS[0], lgns: POOLS[1] };

  var SEL = {
    bal: "0x70a08231", allow: "0xdd62ed3e", approve: "0x095ea7b3", transfer: "0xa9059cbb",
    reserves: "0x0902f1ac", totalSupply: "0x18160ddd",
    addLp: "0xe8e33700", remLp: "0x44483d53",
    lpOf: "0x963fdeb3", pending: "0xb3204c26", totalActive: "0x5ce84e86",
    deposit: "0x47e7ef24", exit: "0xef693bed", claim: "0x1e83409a",
    statusOf: "0x97a5d5b5", weightOf: "0x8935ced5", hltLatest: "0x4a4aac1a", curEpoch: "0x76671808",
    turbClaimed: "0x9886c2a5", turbQuote: "0xed1bd76c", turbActivate: "0xd96c5110",
    turbLocksOf: "0xc3f9ab58", turbLockOf: "0x632a4861", turbUnlock: "0xadaace55"
  };

  var EPOCH_BUDGET_AIL = 2019.230769;
  var DRAFT_KEY = "lpmatch-draft-v1";
  var KEY_CACHE = "lpmatch-akey";
  var CFG_GUARD_KEY = "lpmatch-cfg-guard-v1";

  var pageId = 0, account = null, hooked = false, busy = false;
  var tab = "match"; // match | mine | admin
  var selPoolId = "glgns";
  var amtStr = "";
  var apiData = null;
  var poolInfo = null; // { ailPx, pools: { glgns, lgns } }
  var userBals = { ailgns: 0n, glgns: 0n, lgns: 0n, dai: 0n };
  var vaultLocks = null; // { readyIds:[], readyAmt:0n, lockedAmt:0n, lockedCount:0, quote:null }
  var showAdminTab = false;
  var cfgEditOpen = false;
  var topupOpen = false;
  var adminKeyInput = "";
  function syncAdminKey() {
    try {
      var k = sessionStorage.getItem(KEY_CACHE) || localStorage.getItem("fbKey") || localStorage.getItem("ptnKey") || "";
      if (k) { adminKeyInput = k; showAdminTab = true; }
    } catch (e) {}
  }
  syncAdminKey();
  var draft = {};
  try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}") || {}; } catch (e) { draft = {}; }
  var sayMsg = "", sayKind = "", sayTx = "";

  function saveDraft() { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch (e) {} }
  function low(s) { return String(s || "").toLowerCase(); }
  function u(v) {
    if (typeof v === "string" && /^0x[0-9a-fA-F]+$/.test(v)) return v.slice(2).toLowerCase().padStart(64, "0");
    return BigInt(v || 0).toString(16).padStart(64, "0");
  }
  function bi(h) { try { return h && h.length >= 3 ? BigInt(h) : 0n; } catch (e) { return 0n; } }
  function word(h, i) { return "0x" + String(h || "").slice(2 + i * 64, 66 + i * 64); }
  function pow10(d) { return 10n ** BigInt(d); }
  function toNum(w, dec) { return Number(w || 0n) / Math.pow(10, dec); }
  function parseDec(str, dec) {
    str = String(str || "").replace(/,/g, "").trim();
    if (!str || !/^\d+(\.\d*)?$/.test(str)) return 0n;
    var p = str.split("."), whole = p[0] || "0", frac = (p[1] || "").slice(0, dec).padEnd(dec, "0");
    try { return BigInt(whole) * pow10(dec) + BigInt(frac || "0"); } catch (e) { return 0n; }
  }
  function fmtBig(w, dec, dp) {
    if (!w || w <= 0n) return "0";
    dp = dp == null ? 4 : dp;
    var v = Number(w) / Math.pow(10, dec);
    if (!isFinite(v)) return "0";
    if (v > 0 && v < Math.pow(10, -dp)) return "<" + Math.pow(10, -dp).toFixed(dp);
    return v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: dp });
  }
  function fmtNum(v, dp) {
    v = Number(v) || 0;
    if (!isFinite(v) || v <= 0) return "0";
    dp = dp == null ? 2 : dp;
    if (v > 0 && v < Math.pow(10, -dp)) return "<" + Math.pow(10, -dp).toFixed(dp);
    return v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: dp });
  }
  function floorStr(w, dec, dp) {
    if (!w || w <= 0n) return "";
    var cut = pow10(Math.max(0, dec - dp)), q = w / cut, p = pow10(dp);
    var i = q / p, f = (q % p).toString().padStart(dp, "0").replace(/0+$/, "");
    return i.toString() + (f ? "." + f : "");
  }
  function fmtDay(ms) {
    if (!ms) return "—";
    var d = new Date(Number(ms) + 8 * 3600e3);
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
  }
  function fmtDateTime(ms) {
    if (!ms) return "—";
    var d = new Date(Number(ms) + 8 * 3600e3);
    return fmtDay(ms) + " " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
  }
  function utf8hex(t) {
    var b = new TextEncoder().encode(t), h = "0x";
    for (var i = 0; i < b.length; i++) h += b[i].toString(16).padStart(2, "0");
    return h;
  }
  function claimText(addr, amt, ts) { return "AiLGNS 撮合 LP · 申请领取收益\n钱包地址：" + low(addr) + "\n申请数量：" + String(amt || "") + " AiLGNS\n时间：" + ts; }
  function exitText(addr, posId, ts) { return "AiLGNS 撮合 LP · 申请到期撤出\n钱包地址：" + low(addr) + "\n仓位编号：" + String(posId || "") + "\n时间：" + ts; }
  function adminText(addr, action, ref, ts) { return "AiLGNS 撮合 LP · 管理确认\n操作钱包：" + low(addr) + "\n动作：" + String(action || "") + "\n单号：" + String(ref || "-") + "\n时间：" + ts; }

  function say(msg, kind, tx) {
    sayMsg = msg || ""; sayKind = kind || ""; sayTx = tx || "";
    var el = document.getElementById("lm-say");
    if (!el) return;
    if (!sayMsg) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.className = "en-say" + (sayKind ? " " + sayKind : "");
    el.innerHTML = "<span>" + esc(sayMsg) + "</span>" +
      (sayTx ? ' <a class="en-txa" href="#/scan/' + esc(sayTx) + '">' + T("查看链上记录") + " →</a>" : "");
    if (kind === "bad" || kind === "ok") {
      try { var r = el.getBoundingClientRect(); if (r.top < 60 || r.bottom > window.innerHeight - 16) el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
    }
  }

  // ---------- 1. 数据读取：后端接口 + 防 KV 边缘延迟 + 实时链上双池 APR + 钱包余额 ----------
  function readCfgGuard() {
    try {
      var g = JSON.parse(localStorage.getItem(CFG_GUARD_KEY) || "null");
      if (g && g.cfg && g.savedAt && Date.now() - g.savedAt < 120000) return g;
    } catch (e) {}
    return null;
  }
  function saveCfgGuard(cfg, chain) {
    try { localStorage.setItem(CFG_GUARD_KEY, JSON.stringify({ cfg: cfg, chain: chain || null, savedAt: Date.now() })); } catch (e) {}
  }
  function applyGuardToApi(j) {
    var g = readCfgGuard();
    if (!g || !j || !j.cfg) return j;
    if ((Number(g.cfg.updatedAt) || 0) > (Number(j.cfg.updatedAt) || 0)) {
      j.cfg = Object.assign({}, j.cfg, g.cfg);
      j.open = Boolean(j.cfg.vault && !j.cfg.paused);
      if (g.chain) {
        j.chain = g.chain;
        var vb = (g.chain.vault && g.chain.vault.ailBal) || 0;
        if (j.quota) {
          j.quota.vaultAilBal = vb;
          j.quota.availableMatchAil = Math.max(0, Math.floor((vb - (j.quota.reservedRewardAil || 0) - (j.quota.pendingAilReserve || 0)) * 1e6) / 1e6);
        }
      }
    }
    return j;
  }
  function loadApi() {
    syncAdminKey();
    var hdrs = {};
    if (adminKeyInput) hdrs["x-key"] = adminKeyInput;
    var qs = "?_t=" + Date.now() + (account ? "&a=" + account : "");
    return fetch("/api/lpmatch" + qs, { cache: "no-store", headers: hdrs })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok) {
          apiData = applyGuardToApi(j);
          if (apiData.isAdmin) {
            showAdminTab = true;
            if (/^#\/lpmatch\/admin\b/.test(location.hash)) tab = "admin";
          }
        }
        return apiData;
      }, function () { return apiData; });
  }

  function loadPools() {
    var calls = [
      ["eth_call", [{ to: CLOCK, data: SEL.curEpoch }, "latest"]],
      ["eth_call", [{ to: PAIR_DAI, data: SEL.reserves }, "latest"]]
    ];
    POOLS.forEach(function (p) {
      calls.push(["eth_call", [{ to: p.pair, data: SEL.reserves }, "latest"]]);
      calls.push(["eth_call", [{ to: p.pair, data: SEL.totalSupply }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_REG, data: SEL.statusOf + u(p.pair) }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_HLT, data: SEL.hltLatest + u(p.pair) }, "latest"]]);
      calls.push(["eth_call", [{ to: GAUGE_MGR, data: SEL.totalActive + u(p.pair) }, "latest"]]);
      calls.push(["eth_call", [{ to: p.pair, data: SEL.bal + u(GAUGE_MGR) }, "latest"]]);
    });
    return A.rpcMany(calls).then(function (rs) {
      var epoch = Number(bi(rs[0]) || 11n);
      var rDai0 = bi(word(rs[1], 0)), rDai1 = bi(word(rs[1], 1));
      var ailPx = (rDai0 > 0n && rDai1 > 0n) ? (toNum(rDai1, 18) / toNum(rDai0, 18)) : 900;
      var wCalls = [];
      POOLS.forEach(function (p) {
        wCalls.push(["eth_call", [{ to: GAUGE_VOT, data: SEL.weightOf + u(epoch) + u(p.pair) }, "latest"]]);
        wCalls.push(["eth_call", [{ to: GAUGE_VOT, data: SEL.weightOf + u(Math.max(1, epoch - 1)) + u(p.pair) }, "latest"]]);
      });
      return A.rpcMany(wCalls).then(function (ws) {
        var map = {};
        POOLS.forEach(function (p, i) {
          var b = 2 + i * 6;
          var r0 = bi(word(rs[b], 0)), r1 = bi(word(rs[b], 1));
          var sup = bi(rs[b + 1]);
          var status = Number(bi(rs[b + 2]));
          var hlt = rs[b + 3] || "";
          var capBps = hlt.length >= 194 ? Number(bi(word(hlt, 2))) : 5000;
          var activeLp = bi(rs[b + 4]), gaugeLp = bi(rs[b + 5]);
          var wCur = Number(bi(ws[i * 2])), wPrev = Number(bi(ws[i * 2 + 1]));
          var weightBps = wCur > 0 ? wCur : wPrev;
          var aNum = toNum(r0, 18), bNum = toNum(r1, p.tokDec);
          var bPx = bNum > 0 ? (aNum * ailPx / bNum) : 0;
          var tvl = aNum * ailPx * 2;
          var stakedLp = activeLp > 0n ? activeLp : gaugeLp;
          var stakedTvl = sup > 0n ? tvl * Math.min(1, toNum(stakedLp, 18) / toNum(sup, 18)) : 0;
          var epochAil = (status === 1 && weightBps > 0 && capBps > 0) ? (EPOCH_BUDGET_AIL * (weightBps / 10000) * (capBps / 10000)) : 0;
          var apr = (epochAil > 0 && stakedTvl > 1000) ? ((epochAil * 52 * ailPx) / stakedTvl * 100) : 0;
          map[p.id] = { id: p.id, r0: r0, r1: r1, sup: sup, bPx: bPx, tvl: tvl, stakedTvl: stakedTvl, apr: apr, dailyAil: epochAil / 7, active: status === 1 };
        });
        poolInfo = { ailPx: ailPx, pools: map };
        return poolInfo;
      });
    }, function () { return poolInfo; });
  }

  function loadUserBals() {
    if (!account) { userBals = { ailgns: 0n, glgns: 0n, lgns: 0n, dai: 0n }; return Promise.resolve(); }
    return A.rpcMany([
      ["eth_call", [{ to: AILGNS, data: SEL.bal + u(account) }, "latest"]],
      ["eth_call", [{ to: GLGNS,  data: SEL.bal + u(account) }, "latest"]],
      ["eth_call", [{ to: LGNS,   data: SEL.bal + u(account) }, "latest"]],
      ["eth_call", [{ to: DAI,    data: SEL.bal + u(account) }, "latest"]]
    ]).then(function (rs) {
      userBals = { ailgns: bi(rs[0]), glgns: bi(rs[1]), lgns: bi(rs[2]), dai: bi(rs[3]) };
    }, function () {});
  }

  function loadVaultTurbine() {
    var vault = apiData && apiData.cfg && apiData.cfg.vault;
    if (!vault || !showAdminTab) { vaultLocks = null; return Promise.resolve(); }
    return A.rpcMany([
      ["eth_call", [{ to: TURBINE, data: SEL.turbClaimed + u(vault) }, "latest"]],
      ["eth_call", [{ to: TURBINE, data: SEL.turbLocksOf + u(vault) }, "latest"]]
    ]).then(function (rs) {
      var waitAmt = bi(rs[0]);
      var hex = rs[1] || "", n = hex.length >= 130 ? Number(bi(word(hex, 1))) : 0, ids = [];
      for (var i = Math.max(0, n - 25); i < n; i++) ids.push(bi(word(hex, 2 + i)));
      var calls = ids.map(function (id) { return ["eth_call", [{ to: TURBINE, data: SEL.turbLockOf + u(id) }, "latest"]]; });
      if (waitAmt > 0n) calls.push(["eth_call", [{ to: TURBINE, data: SEL.turbQuote + u(waitAmt) }, "latest"]]);
      if (!calls.length) { vaultLocks = { waitAmt: waitAmt, readyIds: [], readyAmt: 0n, lockedAmt: 0n, lockedCount: 0, quote: null }; return; }
      return A.rpcMany(calls).then(function (lr) {
        var now = Math.floor(Date.now() / 1000), readyIds = [], readyAmt = 0n, lockedAmt = 0n, lockedCount = 0;
        for (var j = 0; j < ids.length; j++) {
          var h = lr[j] || ""; if (h.length < 258) continue;
          var amt = bi(word(h, 1)), at = Number(bi(word(h, 2))), done = bi(word(h, 3)) > 0n;
          if (done || amt <= 0n) continue;
          if (at <= now) { readyIds.push(ids[j]); readyAmt += amt; }
          else { lockedCount++; lockedAmt += amt; }
        }
        var q = null;
        if (waitAmt > 0n) {
          var qh = lr[ids.length] || "";
          if (qh.length >= 194) q = { buy: bi(word(qh, 0)), fee: bi(word(qh, 1)), total: bi(word(qh, 2)) };
        }
        vaultLocks = { waitAmt: waitAmt, readyIds: readyIds, readyAmt: readyAmt, lockedAmt: lockedAmt, lockedCount: lockedCount, quote: q };
      });
    }, function () { vaultLocks = null; });
  }

  function refreshAll() {
    return Promise.all([loadApi(), loadPools(), loadUserBals()]).then(function () {
      return loadVaultTurbine();
    }).then(function () {
      if (A.isCurrent(pageId)) paintAll();
    });
  }

  // ---------- 2. 计算客户净年化与撮合预览 ----------
  // 客户只出 50% 本金（配对提供方 50% AiLGNS 合成 2 倍价值 LP）→ 客户按 40% 分净收益 = 官方年化 × (1 - recoup) × 0.80
  function custNetApr(officialApr) {
    var bps = (apiData && apiData.cfg && apiData.cfg.recoupBps) || 350;
    return officialApr > 0 ? officialApr * (1 - bps / 10000) * 0.80 : 0;
  }

  function availMatchAil() {
    return (apiData && apiData.quota && apiData.quota.availableMatchAil) || 0;
  }

  function maxTokBForPool(pid) {
    var pd = poolInfo && poolInfo.pools[pid], av = availMatchAil();
    if (!pd || !(av > 0) || pd.r0 <= 0n || pd.r1 <= 0n) return 0n;
    var p = POOL_MAP[pid];
    // 留 0.5% 缓冲防止链上储备微动超过余量
    var ailWei = parseDec((av * 0.995).toFixed(6), 18);
    return (ailWei * pd.r1) / pd.r0;
  }

  // ---------- 3. 通用链上辅助 ----------
  function ensureApprove(token, spender, need, label) {
    return A.rpc("eth_call", [{ to: token, data: SEL.allow + u(account) + u(spender) }, "latest"]).then(function (h) {
      if (bi(h) >= need) return;
      return K().send(token, SEL.approve + u(spender) + u(need), function (m) { say(m, ""); }, label);
    });
  }

  function signAdminPayload(action, ref, extra) {
    var body = Object.assign({ action: action, ref: ref || "-" }, extra || {});
    if (adminKeyInput) {
      body.key = adminKeyInput;
      return Promise.resolve(body);
    }
    var ts = Date.now();
    return K().ready().then(function () {
      account = low(K().account());
      say(T("请在钱包里签名确认本次管理操作（0 Gas，不花钱）…"), "");
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(adminText(account, action, ref || "-", ts)), account] });
    }).then(function (sig) {
      body.adminAddr = account;
      body.ts = ts;
      body.sig = sig;
      return body;
    });
  }

  function postApi(body) {
    return fetch("/api/lpmatch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.ok) throw new Error((j && j.error) || T("提交失败，请重试"));
      return j;
    });
  }

  // ---------- 4. 客户操作：转币登记撮合 / 申请领收益 / 申请到期撤出 ----------
  function doJoin() {
    if (busy) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) { say(T("撮合专户普通地址尚未绑定，请等待站长启用。"), "bad"); return; }
    if (cfg.paused) { say(T("当前暂停新单接入，已有仓位收益与撤出不受影响。"), "bad"); return; }

    var p = POOL_MAP[selPoolId], pd = poolInfo && poolInfo.pools[selPoolId];
    var isDraftResume = draft && draft.tx && draft.poolId === selPoolId && (!account || low(draft.by) === low(account));

    if (!isDraftResume) {
      var amtW = parseDec(amtStr, p.tokDec);
      if (amtW <= 0n) { say(T("请先输入你要投入的") + " " + p.tokSym + " " + T("数量"), "bad"); return; }
      var sideDai = pd ? toNum(amtW, p.tokDec) * pd.bPx : 0;
      if (sideDai > 0 && sideDai < cfg.minSideDai) {
        say(T("单边投入至少需约") + " " + cfg.minSideDai + " DAI " + T("等值（合体双边 ≥110 DAI，稳过官方 Gauge 100 DAI 质押门槛）。"), "bad");
        return;
      }
      var maxB = maxTokBForPool(selPoolId);
      if (maxB > 0n && amtW > maxB) {
        say(T("超出当前专户可撮合 AiLGNS 额度，请调小数量（最多约") + " " + fmtBig(maxB, p.tokDec, p.tokDp) + " " + p.tokSym + "）。", "bad");
        return;
      }
      if (account && amtW > userBals[selPoolId]) {
        say(T("钱包里的") + " " + p.tokSym + " " + T("余额不足。"), "bad");
        return;
      }
    }

    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (draft.by && low(draft.by) !== account) { draft = {}; saveDraft(); }
      if (draft.tx && draft.poolId === selPoolId) return draft.tx;

      var amtW2 = parseDec(amtStr, p.tokDec);
      return K().balance(p.tokAddr, account).then(function (bal) {
        if (BigInt(bal) < amtW2) throw new Error(T("钱包里的") + " " + p.tokSym + " " + T("余额不足"));
        say(T("请在钱包确认转入") + " " + amtStr + " " + p.tokSym + " " + T("到撮合专户普通地址（0 税转账）…"), "");
        return K().send(p.tokAddr, SEL.transfer + u(cfg.vault) + u(amtW2), function (m) { say(m, ""); }, T("转入") + " " + p.tokSym + " " + T("至撮合专户"));
      }).then(function (tx) {
        var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
        if (!/^0x[0-9a-fA-F]{64}$/.test(txh)) throw new Error(T("未获取到链上交易哈希，请到账本核对后重试"));
        draft = { by: account, poolId: selPoolId, tx: txh };
        saveDraft();
        return txh;
      });
    }).then(function (txh) {
      say(T("转账已上链，正在核验回执并登记你的撮合仓位…"), "");
      return postApi({ action: "join", a: account, poolId: selPoolId, tx: txh }).then(function (res) {
        draft = {}; saveDraft(); amtStr = "";
        busy = false;
        say("🎉 " + T("登记成功！订单号") + " " + ((res.position && res.position.id) || "") + "，" + T("运营配对 AiLGNS 质押进官方池后会发站内信通知你。"), "ok", txh);
        return refreshAll();
      });
    }).catch(function (e) {
      busy = false;
      say(K().niceError(e), "bad");
      paintBody();
    });
  }

  function doRequestClaim(role, maxAmt) {
    if (busy || !(maxAmt > 0)) return;
    var amtS = maxAmt.toFixed(6).replace(/\.?0+$/, "");
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      var ts = Date.now();
      say(T("请在钱包签名申请领取") + " " + amtS + " AiLGNS（0 Gas，不花钱）…", "");
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(claimText(account, amtS, ts)), account] })
        .then(function (sig) { return postApi({ action: "request_claim", a: account, role: role, amt: amtS, ts: ts, sig: sig }); });
    }).then(function () {
      busy = false;
      say("✅ " + T("提现申请已提交（") + amtS + " AiLGNS），" + T("专户链上打款后会立刻通知你。"), "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function doRequestExit(posId) {
    if (busy) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      var ts = Date.now();
      say(T("请在钱包签名提交到期撤出申请（0 Gas，不花钱）…"), "");
      return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [utf8hex(exitText(account, posId, ts)), account] })
        .then(function (sig) { return postApi({ action: "request_exit", a: account, posId: posId, ts: ts, sig: sig }); });
    }).then(function () {
      busy = false;
      say("✅ " + T("到期撤出申请已提交，运营撤池拆回双币后会原路退回你的本金并附上链上交易号。"), "ok");
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  // 提供方补充 AiLGNS 额度（标准 0 税 ERC-20 transfer 到专户地址）
  function doLeaderTopUp(inputId) {
    if (busy) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) { say(T("请先绑定撮合专户普通地址"), "bad"); return; }
    var inp = document.getElementById(inputId || "lm-lead-in"), val = inp ? inp.value.trim() : "";
    var amtW = parseDec(val, 18);
    if (amtW <= 0n) { say(T("请输入要转入专户的 AiLGNS 数量"), "bad"); return; }
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      say(T("请在钱包确认转入") + " " + val + " AiLGNS " + T("至撮合专户普通地址…"), "");
      return K().send(AILGNS, SEL.transfer + u(cfg.vault) + u(amtW), function (m) { say(m, ""); }, T("提供方转入 AiLGNS 额度"));
    }).then(function (tx) {
      var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      busy = false;
      topupOpen = false;
      say("✅ " + T("已转入") + " " + val + " AiLGNS " + T("到撮合专户，可撮合额度已实时更新！"), "ok", txh);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  // ---------- 5. 专户工作台（站长/操作员直连官方合约，零服务器私钥） ----------
  function doSaveConfig() {
    if (busy) return;
    var cur = (apiData && apiData.cfg) || {};
    var vEl = document.getElementById("lm-cfg-vault");
    var lEl = document.getElementById("lm-cfg-leader");
    var rEl = document.getElementById("lm-cfg-recoup");
    var dEl = document.getElementById("lm-cfg-lock");
    var pEl = document.getElementById("lm-cfg-paused");
    var vault = vEl ? vEl.value.trim() : (cur.vault || "");
    var leader = lEl ? lEl.value.trim() : (cur.leader || "");
    var recoupPct = rEl ? Number(rEl.value || "3.5") : ((cur.recoupBps || 350) / 100);
    var lockDays = dEl ? Number(dEl.value || "30") : (cur.lockDays || 30);
    var paused = pEl ? !!pEl.checked : !!cur.paused;
    var kEl = document.getElementById("lm-cfg-key");
    if (kEl && kEl.value.trim()) {
      adminKeyInput = kEl.value.trim();
      try { sessionStorage.setItem(KEY_CACHE, adminKeyInput); } catch (e) {}
    }
    if (!/^0x[0-9a-fA-F]{40}$/.test(vault)) {
      say(T("请填入正确的 0x 开头 42 位普通钱包地址"), "bad");
      return;
    }
    busy = true; paintBody();
    signAdminPayload("set_config", vault.slice(0, 12) || "cfg", {
      vault: vault,
      leader: leader,
      recoupBps: Math.round(recoupPct * 100),
      lockDays: Math.round(lockDays),
      paused: paused
    }).then(postApi).then(function (res) {
      busy = false;
      cfgEditOpen = false;
      if (res && res.cfg) {
        saveCfgGuard(res.cfg, res.chain);
        if (!apiData) apiData = { ok: true, cfg: res.cfg, chain: res.chain || null, quota: { vaultAilBal: 0, reservedRewardAil: 0, pendingAilReserve: 0, availableMatchAil: 0 }, stats: {} };
        else {
          apiData.cfg = Object.assign({}, apiData.cfg, res.cfg);
          apiData.open = Boolean(apiData.cfg.vault && !apiData.cfg.paused);
          if (res.chain) {
            apiData.chain = res.chain;
            var vb = (res.chain.vault && res.chain.vault.ailBal) || 0;
            if (apiData.quota) {
              apiData.quota.vaultAilBal = vb;
              apiData.quota.availableMatchAil = Math.max(0, Math.floor((vb - (apiData.quota.reservedRewardAil || 0) - (apiData.quota.pendingAilReserve || 0)) * 1e6) / 1e6);
            }
          }
        }
      }
      var hasAil = apiData && apiData.chain && apiData.chain.vault && apiData.chain.vault.ailBal > 0;
      say("✅ " + T("专户地址已绑定生效！") + (hasAil ? "" : " " + T("往专户转入 AiLGNS 后即可开始接单。")), "ok");
      paintAll();
      return loadVaultTurbine().then(function () { if (A.isCurrent(pageId)) paintAll(); });
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  // 工作台一键：官方 HelixRouter.addLiquidity（0税）→ 官方 GaugeLPManager.deposit → 自动核验登记
  function opAddAndStake(pos) {
    if (busy) return;
    var cfg = apiData && apiData.cfg, p = POOL_MAP[pos.poolId];
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) {
        throw new Error(T("请先切换钱包为撮合专户普通地址") + "（" + A.short(cfg.vault) + "）" + T("再执行一键加池质押"));
      }
      var tokBWei = BigInt(pos.tokBWei || "0");
      if (tokBWei <= 0n) throw new Error(T("订单币数异常"));
      return A.rpcMany([
        ["eth_call", [{ to: p.pair, data: SEL.reserves }, "latest"]],
        ["eth_call", [{ to: AILGNS, data: SEL.bal + u(account) }, "latest"]],
        ["eth_call", [{ to: p.tokAddr, data: SEL.bal + u(account) }, "latest"]],
        ["eth_call", [{ to: p.pair, data: SEL.bal + u(account) }, "latest"]]
      ]).then(function (rs) {
        var r0 = bi(word(rs[0], 0)), r1 = bi(word(rs[0], 1));
        var ailBal = bi(rs[1]), bBal = bi(rs[2]), lpBefore = bi(rs[3]);
        if (r0 <= 0n || r1 <= 0n) throw new Error(T("池子储备读取失败"));
        var ailNeed = (tokBWei * r0 / r1) * 1003n / 1000n + 1n;
        if (ailBal < ailNeed) throw new Error(T("专户 AiLGNS 余额不足以配对（需约") + " " + fmtBig(ailNeed, 18, 4) + " AiLGNS）");
        if (bBal < tokBWei) throw new Error(T("专户") + " " + p.tokSym + " " + T("余额不足（需") + " " + pos.tokBAmt + "）");
        var minA = (tokBWei * r0 / r1) * 97n / 100n;
        var minB = tokBWei * 97n / 100n;
        var dl = BigInt(Math.floor(Date.now() / 1000) + 1200);
        return ensureApprove(AILGNS, HELIX_ROUTER, ailNeed, T("授权 AiLGNS 给官方 HelixRouter"))
          .then(function () { return ensureApprove(p.tokAddr, HELIX_ROUTER, tokBWei, T("授权") + " " + p.tokSym + " " + T("给官方 HelixRouter")); })
          .then(function () {
            say(T("正在调用官方 HelixRouter 0 税合成") + " " + p.name + " LP…", "");
            var data = SEL.addLp + u(AILGNS) + u(p.tokAddr) + u(ailNeed) + u(tokBWei) + u(minA) + u(minB) + u(account) + u(dl);
            return K().send(HELIX_ROUTER, data, function (m) { say(m, ""); }, T("官方 0 税合成 LP"));
          })
          .then(function () {
            return A.rpcMany([
              ["eth_call", [{ to: p.pair, data: SEL.bal + u(account) }, "latest"]],
              ["eth_call", [{ to: AILGNS, data: SEL.bal + u(account) }, "latest"]]
            ]);
          })
          .then(function (rs2) {
            var lpAfter = bi(rs2[0]), lpGot = lpAfter > lpBefore ? lpAfter - lpBefore : lpAfter;
            var ailAfter = bi(rs2[1]), ailUsedNum = ailBal > ailAfter ? toNum(ailBal - ailAfter, 18) : pos.ailEst;
            if (lpGot <= 0n) throw new Error(T("未检测到新增 LP，请检查链上记录"));
            return ensureApprove(p.pair, GAUGE_MGR, lpGot, T("授权 LP 给官方 GaugeLPManager"))
              .then(function () {
                say(T("正在质押 LP 进官方 GaugeLPManager…"), "");
                return K().send(GAUGE_MGR, SEL.deposit + u(p.pair) + u(lpGot), function (m) { say(m, ""); }, T("质押进官方 Gauge"));
              })
              .then(function (stx) {
                var stakeTx = (stx && (stx.transactionHash || (typeof stx === "string" ? stx : ""))) || "";
                return signAdminPayload("mark_staked", pos.id, { posId: pos.id, stakeTx: stakeTx, ailUsed: ailUsedNum })
                  .then(postApi)
                  .then(function () { return stakeTx; });
              });
          });
      });
    }).then(function (stakeTx) {
      busy = false;
      say("🎉 " + T("仓位") + " " + pos.id + " " + T("已完成官方加池 + 质押并链上核验登记！"), "ok", stakeTx);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opRefundOrder(pos) {
    if (busy) return;
    var cfg = apiData && apiData.cfg, p = POOL_MAP[pos.poolId];
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请切换钱包为撮合专户普通地址") + "（" + A.short(cfg.vault) + "）");
      var tokBWei = BigInt(pos.tokBWei || "0");
      say(T("正在原路退回") + " " + pos.tokBAmt + " " + p.tokSym + " " + T("给客户…"), "");
      return K().send(p.tokAddr, SEL.transfer + u(pos.customer) + u(tokBWei), function (m) { say(m, ""); }, T("原路退回客户配对币"));
    }).then(function (tx) {
      var rtx = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      return signAdminPayload("mark_refunded", pos.id, { posId: pos.id, refundTx: rtx }).then(postApi).then(function () { return rtx; });
    }).then(function (rtx) {
      busy = false;
      say("↩️ " + T("已原路退回客户并核验登记！"), "ok", rtx);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opClaimGauge(pid) {
    if (busy) return;
    var cfg = apiData && apiData.cfg, p = POOL_MAP[pid];
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请切换钱包为撮合专户普通地址") + "（" + A.short(cfg.vault) + "）");
      return K().send(GAUGE_MGR, SEL.claim + u(p.pair), function (m) { say(m, ""); }, T("领取") + " " + p.name + " " + T("排放到涡轮"));
    }).then(function (tx) {
      var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      busy = false;
      say("✅ " + p.name + " " + T("排放已领入官方涡轮，现在可执行第 ② 步垫付 DAI 激活！"), "ok", txh);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opActivateTurbine() {
    if (busy || !vaultLocks || !(vaultLocks.waitAmt > 0n) || !vaultLocks.quote) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请切换钱包为撮合专户普通地址") + "（" + A.short(cfg.vault) + "）");
      var maxDai = vaultLocks.quote.total * 101n / 100n;
      var dl = BigInt(Math.floor(Date.now() / 1000) + 1800);
      return ensureApprove(DAI, TURBINE, maxDai, T("授权 DAI 激活官方涡轮"))
        .then(function () {
          say(T("正在激活官方涡轮（市价买回的等量 AiLGNS 将立即回到专户，排放锁 24h）…"), "");
          return K().send(TURBINE, SEL.turbActivate + u(vaultLocks.waitAmt) + u(maxDai) + u(dl), function (m) { say(m, ""); }, T("激活官方涡轮"));
        });
    }).then(function (tx) {
      var txh = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      busy = false;
      say("✅ " + T("涡轮激活成功！市价购得的等量 AiLGNS 已秒到专户（可立即变现回笼 DAI），24h 后点第 ③ 步一键解锁并 442 分账。"), "ok", txh);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opUnlockAndSettle(poolScope) {
    if (busy || !vaultLocks || !vaultLocks.readyIds.length) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请切换钱包为撮合专户普通地址") + "（" + A.short(cfg.vault) + "）");
      var ids = vaultLocks.readyIds;
      var data = SEL.turbUnlock + u(32) + u(ids.length) + ids.map(function (id) { return u(id); }).join("");
      say(T("正在领回已解锁的") + " " + ids.length + " " + T("笔涡轮排放…"), "");
      return K().send(TURBINE, data, function (m) { say(m, ""); }, T("领取已解锁涡轮排放"));
    }).then(function (tx) {
      var utx = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      say(T("已解锁到账，正在链上核验并按 442 自动分账到每个在押仓位…"), "");
      return signAdminPayload("settle_unlock", utx.slice(0, 14), { unlockTx: utx, poolId: poolScope || "all" })
        .then(postApi)
        .then(function (res) { return { utx: utx, round: res.round }; });
    }).then(function (r) {
      busy = false;
      say("🎉 " + T("本期 442 分账完成！毛解锁") + " " + fmtNum(r.round.grossAil, 4) + " AiLGNS，" + T("净分账") + " " + fmtNum(r.round.netAil, 4) + " AiLGNS（" + r.round.posCount + " " + T("个活跃仓位已入账）！"), "ok", r.utx);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  function opManualSettleTx() {
    if (busy) return;
    var txIn = ((document.getElementById("lm-settle-tx") || {}).value || "").trim();
    var pIn = ((document.getElementById("lm-settle-pool") || {}).value || "all");
    if (!/^0x[0-9a-fA-F]{64}$/.test(txIn)) { say(T("请填入有效的涡轮解锁交易号（0x 开头 66 位）"), "bad"); return; }
    busy = true; paintBody();
    signAdminPayload("settle_unlock", txIn.slice(0, 14), { unlockTx: txIn, poolId: pIn })
      .then(postApi)
      .then(function (res) {
        busy = false;
        say("🎉 " + T("链上核验通过！毛解锁") + " " + fmtNum(res.round.grossAil, 4) + " AiLGNS，" + T("442 净分账已完成！"), "ok", txIn);
        return refreshAll();
      }).catch(function (e) {
        busy = false; say(K().niceError(e), "bad"); paintBody();
      });
  }

  function opPayReward(py) {
    if (busy) return;
    var cfg = apiData && apiData.cfg;
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请切换钱包为撮合专户普通地址") + "（" + A.short(cfg.vault) + "）");
      var wei = parseDec(String(py.amtAil), 18);
      if (wei <= 0n) throw new Error(T("打款金额异常"));
      say(T("正在打款") + " " + py.amtAil + " AiLGNS " + T("给") + " " + A.short(py.to) + "…", "");
      return K().send(AILGNS, SEL.transfer + u(py.to) + u(wei), function (m) { say(m, ""); }, T("发放撮合 LP 收益"));
    }).then(function (tx) {
      var ptx = (tx && (tx.transactionHash || (typeof tx === "string" ? tx : ""))) || "";
      return signAdminPayload("mark_paid", py.id, { payoutId: py.id, payTx: ptx }).then(postApi).then(function () { return ptx; });
    }).then(function (ptx) {
      busy = false;
      say("✅ " + T("收益已链上打款并自动核销！"), "ok", ptx);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  // 到期撤出：Gauge.exit → HelixRouter.removeLiquidity(0税) → 拆出的 tokB 直转客户 → 链上核验结清
  function opExitAndReturn(pos) {
    if (busy) return;
    var cfg = apiData && apiData.cfg, p = POOL_MAP[pos.poolId];
    if (!cfg || !cfg.vault) return;
    busy = true; paintBody();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      account = low(K().account());
      if (account !== low(cfg.vault)) throw new Error(T("请切换钱包为撮合专户普通地址") + "（" + A.short(cfg.vault) + "）");
      var lpShare = BigInt(pos.lpShares || "0");
      if (lpShare <= 0n) throw new Error(T("该仓位 LP 份额为 0"));
      var exitTx = "";
      return A.rpcMany([
        ["eth_call", [{ to: p.pair, data: SEL.bal + u(account) }, "latest"]],
        ["eth_call", [{ to: AILGNS, data: SEL.bal + u(account) }, "latest"]],
        ["eth_call", [{ to: p.tokAddr, data: SEL.bal + u(account) }, "latest"]]
      ]).then(function (rs0) {
        var lpBefore = bi(rs0[0]), ailBefore = bi(rs0[1]), bBefore = bi(rs0[2]);
        say(T("第 1/3 步：正在从官方 Gauge 撤出该仓位 LP（95% 返还，5% 官方 POL）…"), "");
        return K().send(GAUGE_MGR, SEL.exit + u(p.pair) + u(lpShare), function (m) { say(m, ""); }, T("从官方 Gauge 撤出 LP"))
          .then(function (etx) {
            exitTx = (etx && (etx.transactionHash || (typeof etx === "string" ? etx : ""))) || "";
            return A.rpcMany([
              ["eth_call", [{ to: p.pair, data: SEL.bal + u(account) }, "latest"]],
              ["eth_call", [{ to: p.pair, data: SEL.reserves }, "latest"]],
              ["eth_call", [{ to: p.pair, data: SEL.totalSupply }, "latest"]]
            ]);
          })
          .then(function (rs1) {
            var lpNow = bi(rs1[0]), lpDelta = lpNow > lpBefore ? lpNow - lpBefore : lpNow;
            var cap95 = lpShare * 9505n / 10000n;
            var lpToBurn = lpDelta > cap95 ? cap95 : lpDelta; // 若官方触发 AutoFullExit，严格只拆本仓位对应的 95% LP
            var r0 = bi(word(rs1[1], 0)), r1 = bi(word(rs1[1], 1)), sup = bi(rs1[2]);
            if (lpToBurn <= 0n || sup <= 0n) throw new Error(T("未检测到可拆的 LP"));
            var minA = (lpToBurn * r0 / sup) * 97n / 100n;
            var minB = (lpToBurn * r1 / sup) * 97n / 100n;
            var dl = BigInt(Math.floor(Date.now() / 1000) + 1200);
            return ensureApprove(p.pair, HELIX_ROUTER, lpToBurn, T("授权 LP 给官方 HelixRouter 拆池"))
              .then(function () {
                say(T("第 2/3 步：正在调官方 HelixRouter 0 税拆回双币…"), "");
                return K().send(HELIX_ROUTER, SEL.remLp + u(AILGNS) + u(p.tokAddr) + u(lpToBurn) + u(minA) + u(minB) + u(dl), function (m) { say(m, ""); }, T("官方 0 税拆回原币"));
              });
          })
          .then(function () {
            return A.rpcMany([
              ["eth_call", [{ to: AILGNS, data: SEL.bal + u(account) }, "latest"]],
              ["eth_call", [{ to: p.tokAddr, data: SEL.bal + u(account) }, "latest"]]
            ]);
          })
          .then(function (rs2) {
            var ailOut = bi(rs2[0]) > ailBefore ? bi(rs2[0]) - ailBefore : 0n;
            var bOut = bi(rs2[1]) > bBefore ? bi(rs2[1]) - bBefore : 0n;
            if (bOut <= 0n) throw new Error(T("拆池未产生配对币，请核对链上记录"));
            say(T("第 3/3 步：正在把拆出的") + " " + fmtBig(bOut, p.tokDec, p.tokDp) + " " + p.tokSym + " " + T("原路发回客户钱包…"), "");
            return K().send(p.tokAddr, SEL.transfer + u(pos.customer) + u(bOut), function (m) { say(m, ""); }, T("原币返还客户本金"))
              .then(function (rtx) {
                var retTx = (rtx && (rtx.transactionHash || (typeof rtx === "string" ? rtx : ""))) || "";
                return signAdminPayload("mark_exited", pos.id, {
                  posId: pos.id, exitTx: exitTx, returnTokBTx: retTx, returnAilAmt: toNum(ailOut, 18).toFixed(4)
                }).then(postApi).then(function () { return { retTx: retTx, bOut: bOut, ailOut: ailOut }; });
              });
          });
      });
    }).then(function (r) {
      busy = false;
      say("🎉 " + T("仓位") + " " + pos.id + " " + T("已全部撤出结清！") + fmtBig(r.bOut, p.tokDec, p.tokDp) + " " + p.tokSym + " " + T("已返还客户，") + fmtBig(r.ailOut, 18, 4) + " AiLGNS " + T("已回到专户额度。"), "ok", r.retTx);
      return refreshAll();
    }).catch(function (e) {
      busy = false; say(K().niceError(e), "bad"); paintBody();
    });
  }

  // ---------- 6. 页面渲染 ----------
  function paintHero() {
    var admNav = document.getElementById("lm-adnav");
    if (admNav) {
      if (showAdminTab) {
        if (!admNav.innerHTML && A.adNav) admNav.innerHTML = A.adNav("labs", { innerOnly: true });
        admNav.hidden = false;
      } else {
        admNav.hidden = true;
        if (admNav.innerHTML) admNav.innerHTML = "";
      }
    }

    var walBox = document.getElementById("lm-wal");
    if (walBox) {
      walBox.innerHTML = account
        ? '<span class="mono en-addr">' + esc(A.short(account)) + '</span><button type="button" class="en-ref" id="lm-ref" aria-label="' + T("刷新数据") + '">↻</button>'
        : '<button type="button" class="en-conn" id="lm-conn">' + T("连接钱包") + "</button>";
    }

    var cfg = apiData && apiData.cfg, st = apiData && apiData.stats;
    var avAil = availMatchAil(), ailPx = (poolInfo && poolInfo.ailPx) || (apiData && apiData.chain && apiData.chain.ailPx) || 900;
    var bestApr = 0;
    if (poolInfo) POOLS.forEach(function (p) { var a = custNetApr(poolInfo.pools[p.id].apr); if (a > bestApr) bestApr = a; });

    var k1 = document.getElementById("lm-k-avail"), k2 = document.getElementById("lm-k-apr"), k3 = document.getElementById("lm-k-pos"), k4 = document.getElementById("lm-k-dist");
    if (k1) k1.textContent = apiData ? (fmtNum(avAil, 3) + " AiLGNS") : "…";
    if (k2) k2.textContent = bestApr > 0 ? (bestApr.toFixed(1) + "%") : "…";
    if (k3) k3.textContent = st ? (st.activePositions + " " + T("笔")) : "—";
    if (k4) k4.textContent = st ? (fmtNum(st.totalDistributedNetAil, 4) + " AiLGNS") : "—";

    var vbar = document.getElementById("lm-vbar");
    if (vbar) {
      if (cfg && cfg.vault) {
        vbar.className = "lm-vbar" + (avAil > 0 ? "" : " warn");
        vbar.innerHTML =
          '<span>🔐 ' + T("公开专户") + '</span>' +
          '<a class="mono" href="#/scan/' + esc(cfg.vault) + '">' + esc(A.short(cfg.vault)) + "</a>" +
          (avAil > 0
            ? '<em class="lm-vusd">≈$' + fmtNum(avAil * ailPx, 0) + " " + T("可配对") + "</em>"
            : '<em class="lm-vusd warn">' + T("待转入 AiLGNS 额度") + "</em>");
      } else {
        vbar.className = "lm-vbar warn";
        vbar.innerHTML = '<span>⏳ ' + T("专户地址待绑定，请在「专户工作台」一键填入。") + "</span>";
      }
    }
  }

  function paintTabs() {
    var bar = document.getElementById("lm-tabs"); if (!bar) return;
    var tabs = [
      ["match", "🤝 " + T("我要撮合")],
      ["mine",  "📋 " + T("我的仓位 & 收益")]
    ];
    if (showAdminTab) tabs.push(["admin", "🛠 " + T("专户工作台")]);
    bar.className = "en-tabs lm-tabs" + (tabs.length === 2 ? " two" : "");
    bar.innerHTML = tabs.map(function (it) {
      return '<button type="button" class="' + (tab === it[0] ? "on" : "") + '" data-lmtab="' + it[0] + '">' + it[1] + "</button>";
    }).join("");
  }

  function statusTag(st) {
    var map = {
      pending_stake: ["wait", "⏳ " + T("待配对质押")],
      active:        ["ok",   "🟢 " + T("质押产息中")],
      exit_requested:["warn", "📤 " + T("申请撤出中")],
      exited:        ["dim",  "✅ " + T("已撤出结清")],
      refunded:      ["dim",  "↩️ " + T("已原路退回")]
    };
    var x = map[st] || ["dim", st];
    return '<span class="lm-st ' + x[0] + '">' + x[1] + "</span>";
  }

  function paintBody() {
    var body = document.getElementById("lm-body"); if (!body) return;
    var cfg = (apiData && apiData.cfg) || { recoupBps: 350, lockDays: 30, minSideDai: 55, vault: "", paused: false };
    var recoupPct = (cfg.recoupBps / 100).toFixed(1).replace(/\.0$/, "") + "%";

    // ===== TAB 1: 客户撮合入场 =====
    if (tab === "match") {
      var p = POOL_MAP[selPoolId], pd = poolInfo && poolInfo.pools[selPoolId];
      var curBal = userBals[selPoolId] || 0n;
      var maxB = maxTokBForPool(selPoolId);
      var amtW = parseDec(amtStr, p.tokDec);
      var ailPairW = (pd && pd.r0 > 0n && pd.r1 > 0n && amtW > 0n) ? (amtW * pd.r0 / pd.r1) : 0n;
      var sideDai = pd && amtW > 0n ? toNum(amtW, p.tokDec) * pd.bPx : 0;
      var lpDai = sideDai * 2;
      var netApr = pd ? custNetApr(pd.apr) : 0;
      var dailyCustDai = sideDai > 0 && netApr > 0 ? (sideDai * (netApr / 100) / 365) : 0;
      var ailPx = (poolInfo && poolInfo.ailPx) || 900;
      var dailyCustAil = ailPx > 0 ? dailyCustDai / ailPx : 0;
      var hasDraft = !!(draft && draft.tx && draft.poolId === selPoolId && (!account || low(draft.by) === low(account)));

      var poolCards = POOLS.map(function (pl) {
        var d = poolInfo && poolInfo.pools[pl.id];
        var offApr = d ? d.apr : 0, myApr = custNetApr(offApr);
        var mb = maxTokBForPool(pl.id);
        return '<button type="button" class="en-pcard live' + (pl.id === selPoolId ? " on" : "") + '" data-lmpool="' + pl.id + '">' +
          '<div class="en-ptop">' +
            '<span class="en-picos"><img src="icons/tokens/ailgns.png?v=1" alt=""><img src="' + pl.ico + '" alt=""></span>' +
            '<span class="en-pnm"><b>' + esc(pl.name) + '</b><em class="on">' + T("出") + " " + pl.tokSym + " · " + T("免买 AiLGNS") + "</em></span>" +
            '<span class="en-papr"><b>' + (myApr > 0 ? myApr.toFixed(1) + "%" : "…") + "</b><small>" + T("客户本金净年化") + "</small></span>" +
          "</div>" +
          '<div class="en-pmeta">' +
            '<span>' + T("官方池年化") + " " + (offApr > 0 ? offApr.toFixed(1) + "%" : "…") + "</span>" +
            '<span class="hi">' + T("可接最多") + " " + (mb > 0n ? fmtBig(mb, pl.tokDec, Math.min(pl.tokDp, 4)) + " " + pl.tokSym : "0") + "</span>" +
          "</div></button>";
      }).join("");

      var splitBar =
        '<div class="lm-split">' +
          '<div class="lm-sp-bar"><i style="width:40%" class="c">40% ' + T("归你") + '</i><i style="width:40%" class="l">40% ' + T("提供方") + '</i><i style="width:20%" class="p">20% ' + T("平台") + "</i></div>" +
          '<p class="muted en-sm">' + T("锁") + " " + cfg.lockDays + " " + T("天 · 平台垫付涡轮，先扣") + " <b>" + recoupPct + "</b> " + T("实际成本，余下按 442 分。") + "</p>" +
        "</div>";

      var calcHtml = "";
      if (amtW > 0n && pd) {
        calcHtml =
          '<div class="en-plan">' +
            '<div class="en-pl-sum">' +
              '<div><span>' + T("免费帮你配对") + '</span><b class="ok">' + fmtBig(ailPairW, 18, 4) + " AiLGNS <small>(≈$" + fmtNum(sideDai, 0) + ")</small></b></div>" +
              '<div><span>' + T("预计你每天净赚") + '</span><b class="ok">+' + fmtNum(dailyCustAil, 5) + " AiLGNS <small>(≈$" + fmtNum(dailyCustDai, 2) + ")</small></b></div>" +
            "</div>" +
          "</div>";
      }

      var avNow = availMatchAil();
      var open = Boolean(cfg.vault && !cfg.paused);
      var btnTxt = !open
        ? (cfg.paused ? "⏸ " + T("当前暂停新单接入") : "⏳ " + T("专户准备中"))
        : hasDraft
          ? "👉 " + T("币已转入，点这里完成核验登记")
          : avNow <= 0
            ? "⏳ " + T("专户暂无可配对 AiLGNS，待补充额度")
            : !account
              ? "🔗 " + T("连接钱包开始撮合")
              : amtW > 0n
                ? "🤝 " + T("确认投入") + " " + esc(amtStr) + " " + p.tokSym
                : "🤝 " + T("输入") + " " + p.tokSym + " " + T("数量即可参与");

      body.innerHTML =
        '<div class="en-sec-h"><b>' + T("① 选币种") + '</b><span class="en-pill">' + T("只需单边 · 442 分账") + "</span></div>" +
        '<div class="en-pools">' + poolCards + "</div>" +
        splitBar +
        '<div class="en-sec-h"><b>' + T("② 填数量") + '</b><span class="muted">' + T("余额：") + (account ? fmtBig(curBal, p.tokDec, p.tokDp) + " " + p.tokSym : T("连钱包可见")) + "</span></div>" +
        '<div class="u2d-box en-inp">' +
          '<input id="lm-amt" type="text" inputmode="decimal" autocomplete="off" placeholder="' + T("最低约") + " " + cfg.minSideDai + " DAI " + T("等值") + " " + p.tokSym + '" value="' + esc(amtStr) + '">' +
          '<span class="en-unit">' + p.tokSym + "</span>" +
        "</div>" +
        '<div class="en-pcts">' +
          '<button type="button" data-lmpct="25">25%</button>' +
          '<button type="button" data-lmpct="50">50%</button>' +
          '<button type="button" data-lmpct="75">75%</button>' +
          '<button type="button" data-lmpct="max">' + T("最大可撮合") + "</button>" +
        "</div>" +
        calcHtml +
        '<button type="button" class="en-go" id="lm-join"' + (busy || !open || (!hasDraft && avNow <= 0) ? " disabled" : "") + ">" + btnTxt + "</button>" +
        '<p class="muted en-sm lm-tip">🛡️ ' + T("标准 0 税转入公开普通专户（无合约漏洞），到期官方撤押留 5% POL，其余原币退回；不保本保收益。") + "</p>" +
        renderSettleList();
      return;
    }

    // ===== TAB 2: 我的仓位 & 收益 =====
    if (tab === "mine") {
      if (!account) {
        body.innerHTML = '<div class="en-empty"><p>' + T("连接钱包后查看你的撮合仓位、每日 442 分红与提现记录") + '</p><button type="button" class="en-go" id="lm-conn2">' + T("连接钱包查看") + "</button></div>";
        return;
      }
      var sm = (apiData && apiData.mySummary) || { earnedAil: 0, paidAil: 0, reqLockedAil: 0, claimableAil: 0 };
      var myPos = (apiData && apiData.myPositions) || [];
      var myPay = (apiData && apiData.myPayouts) || [];
      var now = Date.now();

      var sumHtml =
        '<div class="lm-sum-grid">' +
          '<div><span>' + T("累计净收益") + '</span><b>' + fmtNum(sm.earnedAil, 6) + " AiLGNS</b></div>" +
          '<div><span>' + T("已打款到钱包") + '</span><b>' + fmtNum(sm.paidAil, 6) + " AiLGNS</b></div>" +
          '<div><span>' + T("待领取") + '</span><b class="ok">' + fmtNum(sm.claimableAil, 6) + " AiLGNS</b>" + (sm.reqLockedAil > 0 ? "<small>" + T("处理中") + " " + fmtNum(sm.reqLockedAil, 4) + "</small>" : "") + "</div>" +
        "</div>" +
        (sm.claimableAil > 0
          ? '<button type="button" class="en-go sub" id="lm-claim-me"' + (busy ? " disabled" : "") + '>💸 ' + T("申请领取") + " " + fmtNum(sm.claimableAil, 6) + " AiLGNS " + T("到钱包（0 Gas 签名）") + "</button>"
          : '<p class="muted en-sm">' + T("每期涡轮解锁完成 442 分账后，你的 40% AiLGNS 净收益会自动累加到这里，随时可免 Gas 签名申请打款。") + "</p>");

      var posHtml = myPos.length ? myPos.map(function (pos) {
        var unlocked = pos.unlockAt > 0 && now >= pos.unlockAt;
        return '<div class="en-pos">' +
          '<div class="en-pos-h"><b>' + esc(POOL_MAP[pos.poolId].name) + ' <small class="mono">' + esc(pos.id) + "</small></b>" + statusTag(pos.status) + "</div>" +
          '<div class="en-pos-g">' +
            '<div><span>' + T("你投入本金") + '</span><b>' + esc(pos.tokBAmt) + " " + esc(pos.tokBSym) + "</b></div>" +
            '<div><span>' + T("配对 AiLGNS") + '</span><b>' + fmtNum(pos.ailUsed || pos.ailEst, 4) + " AiLGNS</b></div>" +
            '<div><span>' + T("已累计 40% 收益") + '</span><b class="hi">' + fmtNum(pos.earnedAil, 6) + " AiLGNS</b></div>" +
            '<div><span>' + T("解锁日期") + '</span><b>' + (pos.unlockAt ? fmtDay(pos.unlockAt) + (unlocked ? " (" + T("已到期") + ")" : "") : T("待质押起算")) + "</b></div>" +
          "</div>" +
          '<div class="lm-txs">' +
            '<a href="#/scan/' + esc(pos.depositTx) + '">' + T("入场转账") + "</a>" +
            (pos.stakeTx ? ' · <a href="#/scan/' + esc(pos.stakeTx) + '">' + T("官方质押") + "</a>" : "") +
            (pos.returnTokBTx ? ' · <a href="#/scan/' + esc(pos.returnTokBTx) + '">' + T("本金返还") + " (" + esc(pos.returnTokBAmt) + " " + esc(pos.tokBSym) + ")</a>" : "") +
            (pos.refundTx ? ' · <a href="#/scan/' + esc(pos.refundTx) + '">' + T("原路退回") + "</a>" : "") +
          "</div>" +
          (pos.status === "active" && unlocked
            ? '<button type="button" class="en-go" data-reqexit="' + esc(pos.id) + '"' + (busy ? " disabled" : "") + '>📤 ' + T("已满锁定期 · 申请到期撤出本金") + "</button>"
            : "") +
        "</div>";
      }).join("") : '<div class="en-empty"><p>' + T("你还没有撮合 LP 仓位，切回「🤝 我要撮合」用 gLGNS 或 LGNS 即可参与。") + "</p></div>";

      var payHtml = myPay.length
        ? '<div class="en-sec-h en-mt"><b>🧾 ' + T("我的收益打款记录") + "</b></div>" + myPay.map(function (py) {
            return '<div class="lm-pay-row"><span>' + fmtDateTime(py.reqAt) + ' · <b>' + fmtNum(py.amtAil, 6) + ' AiLGNS</b></span>' +
              (py.status === "paid"
                ? '<a class="ok" href="#/scan/' + esc(py.payTx) + '">✅ ' + T("已打款 · 查链上") + "</a>"
                : '<span class="warn">⏳ ' + T("待专户打款") + "</span>") +
            "</div>";
          }).join("")
        : "";

      // 若是提供方（领导）或管理员，额外展示提供方 AiLGNS 端卡片
      var leaderHtml = "";
      if (apiData && apiData.isLeader) {
        var la = (apiData.stats && apiData.stats.leaderAcct) || { earned: 0, paid: 0 };
        var lDue = Math.max(0, Math.floor((la.earned - la.paid) * 1e6) / 1e6);
        leaderHtml =
          '<div class="lm-lead-box">' +
            '<div class="en-sec-h"><b>🏦 ' + T("AiLGNS 提供方（领导端）专属面板") + '</b><span class="en-pill">40% ' + T("净收益") + "</span></div>" +
            '<div class="lm-sum-grid">' +
              '<div><span>' + T("专户剩余可撮合") + '</span><b>' + fmtNum(availMatchAil(), 4) + " AiLGNS</b></div>" +
              '<div><span>' + T("提供方累计 40%") + '</span><b>' + fmtNum(la.earned, 6) + " AiLGNS</b></div>" +
              '<div><span>' + T("待领 40% 收益") + '</span><b class="ok">' + fmtNum(lDue, 6) + " AiLGNS</b></div>" +
            "</div>" +
            '<div class="lm-topup">' +
              '<input id="lm-lead-in" type="text" inputmode="decimal" placeholder="' + T("输入补充 AiLGNS 数量（钱包余") + " " + fmtBig(userBals.ailgns, 18, 4) + ')">' +
              '<button type="button" class="en-un-btn" id="lm-lead-go"' + (busy || !cfg.vault ? " disabled" : "") + '>➕ ' + T("转入补充额度") + "</button>" +
            "</div>" +
            (lDue > 0 ? '<button type="button" class="en-go sub" id="lm-claim-lead"' + (busy ? " disabled" : "") + '>💸 ' + T("申请领取提供方 40% 收益（") + fmtNum(lDue, 6) + " AiLGNS）</button>" : "") +
          "</div>";
      }

      body.innerHTML =
        '<div class="en-sec-h"><b>💰 ' + T("我的 442 分红收益") + "</b></div>" +
        sumHtml +
        '<div class="en-sec-h en-mt"><b>📋 ' + T("我的撮合仓位（") + myPos.length + "）</b></div>" +
        posHtml + payHtml + leaderHtml;
      return;
    }

    // ===== TAB 3: 极简专户工作台（已绑定后配置自动收起，只突出下一步操作）=====
    var allPos = (apiData && apiData.allPositions) || [];
    var allPay = (apiData && apiData.allPayouts) || [];
    var pendStake = allPos.filter(function (x) { return x.status === "pending_stake"; });
    var exitList = allPos.filter(function (x) { return x.status === "exit_requested" || (x.status === "active" && x.unlockAt > 0 && Date.now() >= x.unlockAt); });
    var pendPay = allPay.filter(function (x) { return x.status === "requested"; });
    var vc = apiData && apiData.chain && apiData.chain.vault;
    var pa = (apiData && apiData.stats && apiData.stats.platformAcct) || { earned: 0, paid: 0, recouped: 0 };
    var avAilNow = availMatchAil();
    var needBind = !cfg.vault;
    var showForm = needBind || cfgEditOpen;

    // 1) 专户状态卡片（已绑定一目了然，未绑定/点修改才展开表单）
    var bindFormHtml =
      '<div class="lm-fgrid">' +
        '<label><span>' + T("撮合专户普通地址（0x...）") + '</span>' +
          '<div class="lm-inrow"><input id="lm-cfg-vault" type="text" placeholder="0x..." value="' + esc(cfg.vault || "") + '">' +
          '<button type="button" class="lm-mini-btn" id="lm-fill-wal">📌 ' + T("填当前钱包") + "</button></div>" +
        "</label>" +
        '<details class="lm-fold"><summary>⚙️ ' + T("高级规则（默认 3.5% 涡轮成本 · 锁 30 天 · 提供方同专户）") + "</summary>" +
          '<div class="lm-fgrid lm-adv">' +
            '<label><span>' + T("提供方（领导）收币地址（留空默认同专户）") + '</span><input id="lm-cfg-leader" type="text" placeholder="0x..." value="' + esc(cfg.leader || "") + '"></label>' +
            '<div class="lm-frow2">' +
              '<label><span>' + T("涡轮+周转成本 %（2.5~5.0）") + '</span><input id="lm-cfg-recoup" type="text" inputmode="decimal" value="' + esc((cfg.recoupBps / 100).toFixed(2).replace(/0+$/, "").replace(/\.$/, "")) + '"></label>' +
              '<label><span>' + T("默认锁定期（天）") + '</span><input id="lm-cfg-lock" type="text" inputmode="numeric" value="' + esc(cfg.lockDays) + '"></label>' +
            "</div>" +
            '<label class="lm-chk"><input id="lm-cfg-paused" type="checkbox"' + (cfg.paused ? " checked" : "") + '><span>' + T("暂停新单接入（不影响已有仓位分账与撤出）") + "</span></label>" +
            (!adminKeyInput ? '<label><span>' + T("管理口令（选填，已连站长钱包可留空）") + '</span><input id="lm-cfg-key" type="password" placeholder="' + T("选填") + '" value=""></label>' : "") +
          "</div>" +
        "</details>" +
        '<div class="lm-act-row">' +
          '<button type="button" class="en-go" id="lm-cfg-save"' + (busy ? " disabled" : "") + '>✅ ' + (needBind ? T("一键绑定专户地址") : T("保存修改")) + "</button>" +
          (!needBind ? '<button type="button" class="en-un-btn ghost" id="lm-cfg-cancel">' + T("取消") + "</button>" : "") +
        "</div>" +
      "</div>";

    var vaultCardHtml = "";
    if (needBind) {
      vaultCardHtml =
        '<div class="lm-adm-sec lm-step-hi">' +
          '<div class="en-sec-h"><b>① ' + T("先绑定一个普通专户地址") + '</b><span class="en-pill">' + T("只需 10 秒") + "</span></div>" +
          bindFormHtml +
        "</div>";
    } else {
      var topupInline = topupOpen
        ? '<div class="lm-topup lm-mt8">' +
            '<input id="lm-adm-topin" type="text" inputmode="decimal" placeholder="' + T("输入转入 AiLGNS 数量（当前钱包余") + " " + fmtBig(userBals.ailgns, 18, 4) + ')">' +
            '<button type="button" class="en-un-btn" id="lm-adm-topgo"' + (busy ? " disabled" : "") + '>🚀 ' + T("确认转入") + "</button>" +
          "</div>"
        : "";
      var nextBanner = avAilNow <= 0
        ? '<div class="lm-next-box warn">' +
            '<b>👉 ' + T("下一步：往专户转入 AiLGNS 即可接单") + "</b>" +
            '<p>' + T("专户地址已绑定生效，目前 AiLGNS 余额为 0。往下面地址转入 AiLGNS（0 税普通转账）后，可撮合额度会自动显示，客户就能下单。") + "</p>" +
            '<div class="lm-act-row">' +
              '<button type="button" class="en-un-btn" id="lm-cp-vault">📋 ' + T("复制专户地址") + "</button>" +
              '<button type="button" class="en-un-btn ghost" id="lm-tog-topup">➕ ' + (topupOpen ? T("收起转账框") : T("用当前钱包直接转入 AiLGNS")) + "</button>" +
            "</div>" +
            topupInline +
          "</div>"
        : '<div class="lm-next-box ok">' +
            '<span>🟢 <b>' + T("已开放接单") + "</b> · " + T("可配对") + " <b>" + fmtNum(avAilNow, 4) + " AiLGNS</b>（" + T("约接") + " $" + fmtNum(avAilNow * ((poolInfo && poolInfo.ailPx) || 900), 0) + " " + T("客户单边") + "）</span>" +
            '<button type="button" class="lm-mini-btn" id="lm-tog-topup">➕ ' + T("补充 AiLGNS") + "</button>" +
          "</div>" + topupInline;

      vaultCardHtml =
        '<div class="lm-adm-sec">' +
          '<div class="lm-vhead">' +
            '<div class="lm-vh-l"><b>✅ ' + T("专户已绑定") + '</b><a class="mono" href="#/scan/' + esc(cfg.vault) + '">' + esc(A.short(cfg.vault)) + '</a>' + (cfg.paused ? '<em class="lm-st warn">' + T("已暂停") + "</em>" : "") + "</div>" +
            '<div class="lm-vh-r">' +
              '<button type="button" class="lm-mini-btn" id="lm-cp-v2">📋 ' + T("复制") + "</button>" +
              '<button type="button" class="lm-mini-btn" id="lm-cfg-tog">⚙️ ' + (cfgEditOpen ? T("收起") : T("修改")) + "</button>" +
            "</div>" +
          "</div>" +
          (vc
            ? '<div class="lm-vgrid">' +
                '<div><span>' + T("可配对 AiLGNS") + '</span><b class="' + (avAilNow > 0 ? "ok" : "warn") + '">' + fmtNum(avAilNow, 4) + "</b></div>" +
                '<div><span>' + T("专户 DAI (Gas)") + '</span><b>' + fmtNum(vc.daiBal, 2) + "</b></div>" +
                '<div><span>' + T("专户 gLGNS") + '</span><b>' + fmtNum(vc.glgnsBal, 4) + "</b></div>" +
                '<div><span>' + T("专户 LGNS") + '</span><b>' + fmtNum(vc.lgnsBal, 2) + "</b></div>" +
              "</div>"
            : "") +
          nextBanner +
          (showForm ? '<div class="lm-mt8">' + bindFormHtml + "</div>" : "") +
        "</div>";
    }

    // 2) 待处理订单 + 放款 + 撤出（合并成一块，有事展开，没事一行）
    var todoCount = pendStake.length + pendPay.length + exitList.length;
    var todoCards = "";
    pendStake.forEach(function (pos) {
      todoCards += '<div class="en-pos">' +
        '<div class="en-pos-h"><b>📥 ' + T("新单待上池") + " · " + esc(POOL_MAP[pos.poolId].name) + '</b><span class="mono">' + esc(A.short(pos.customer)) + "</span></div>" +
        '<div class="en-pos-sub">' + T("已到账") + " <b>" + esc(pos.tokBAmt) + " " + esc(pos.tokBSym) + "</b>（≈$" + fmtNum(pos.sideDaiEst, 0) + "），" + T("配对约") + " <b>" + fmtNum(pos.ailEst, 4) + ' AiLGNS</b> · <a href="#/scan/' + esc(pos.depositTx) + '">' + T("查入账") + "</a></div>" +
        '<div class="lm-act-row">' +
          '<button type="button" class="en-un-btn" data-opstake="' + esc(pos.id) + '"' + (busy ? " disabled" : "") + '>⚡ ' + T("一键加池质押") + "</button>" +
          '<button type="button" class="en-un-btn ghost" data-oprefund="' + esc(pos.id) + '"' + (busy ? " disabled" : "") + '>↩️ ' + T("原路退回") + "</button>" +
        "</div></div>";
    });
    pendPay.forEach(function (py) {
      todoCards += '<div class="en-pos">' +
        '<div class="en-pos-h"><b>💸 ' + (py.role === "leader" ? T("提供方提现") : T("客户提现")) + " · " + fmtNum(py.amtAil, 6) + ' AiLGNS</b><span class="mono">' + esc(A.short(py.to)) + "</span></div>" +
        '<button type="button" class="en-un-btn" data-oppay="' + esc(py.id) + '"' + (busy ? " disabled" : "") + '>💸 ' + T("一键打款并核销") + "</button>" +
      "</div>";
    });
    exitList.forEach(function (pos) {
      todoCards += '<div class="en-pos">' +
        '<div class="en-pos-h"><b>🔓 ' + T("到期撤池退本") + " · " + esc(POOL_MAP[pos.poolId].name) + "</b>" + statusTag(pos.status) + "</div>" +
        '<div class="en-pos-sub">' + T("客户") + " " + esc(A.short(pos.customer)) + " · " + esc(pos.tokBAmt) + " " + esc(pos.tokBSym) + " · " + T("到期") + " " + fmtDay(pos.unlockAt) + "</div>" +
        '<button type="button" class="en-un-btn" data-opexit="' + esc(pos.id) + '"' + (busy ? " disabled" : "") + '>🔓 ' + T("一键撤池退回本金") + "</button>" +
      "</div>";
    });
    var todoHtml =
      '<div class="lm-adm-sec">' +
        '<div class="en-sec-h"><b>📥 ' + T("待办队列") + (todoCount > 0 ? "（" + todoCount + "）" : "") + '</b><span class="muted">' + T("新单") + " " + pendStake.length + " · " + T("打款") + " " + pendPay.length + " · " + T("撤出") + " " + exitList.length + "</span></div>" +
        (todoCount > 0 ? todoCards : '<p class="muted en-sm">✅ ' + T("暂无待处理的新单、提现或到期撤出。") + "</p>") +
      "</div>";

    // 3) 每日收息 & 442 自动分账（只突出当前该点的 1 个主动作）
    var pendTotal = vc ? ((vc.pendGlgns || 0) + (vc.pendLgns || 0)) : 0;
    var smartBtn = "";
    if (!vc) {
      smartBtn = '<p class="muted en-sm">' + T("绑定专户后自动检测待领收益与涡轮状态。") + "</p>";
    } else if (vaultLocks && vaultLocks.readyIds.length) {
      smartBtn = '<button type="button" class="en-go sub" id="lm-op-unlock"' + (busy ? " disabled" : "") + '>🎉 ' + T("一键解锁") + " " + fmtBig(vaultLocks.readyAmt, 18, 5) + " AiLGNS " + T("并自动 442 分账") + "</button>";
    } else if (vaultLocks && vaultLocks.waitAmt > 0n && vaultLocks.quote) {
      smartBtn = '<button type="button" class="en-go" id="lm-op-act"' + (busy ? " disabled" : "") + '>🌀 ' + T("一键垫付") + " " + fmtBig(vaultLocks.quote.total, 18, 2) + " DAI " + T("激活涡轮") + "</button>";
    } else if (vc.pendGlgns > 0 || vc.pendLgns > 0) {
      smartBtn = '<div class="lm-act-row">' +
        (vc.pendGlgns > 0 ? '<button type="button" class="en-un-btn" data-opclaim="glgns"' + (busy ? " disabled" : "") + '>🌾 ' + T("领取 gLGNS 池收益") + " (" + fmtNum(vc.pendGlgns, 4) + ")</button>" : "") +
        (vc.pendLgns > 0 ? '<button type="button" class="en-un-btn" data-opclaim="lgns"' + (busy ? " disabled" : "") + '>🌾 ' + T("领取 LGNS 池收益") + " (" + fmtNum(vc.pendLgns, 4) + ")</button>" : "") +
      "</div>";
    } else if (vaultLocks && vaultLocks.lockedCount > 0) {
      smartBtn = '<p class="muted en-sm">⏳ ' + T("涡轮锁仓中") + "（" + fmtBig(vaultLocks.lockedAmt, 18, 5) + " AiLGNS），" + T("满 24h 后这里自动出现「一键分账」按钮。") + "</p>";
    } else {
      smartBtn = '<p class="muted en-sm">' + T("暂无待收收益，有在押仓位后每天点这里 1 次即可完成收割、涡轮与 442 分账。") + "</p>";
    }

    var harvHtml =
      '<div class="lm-adm-sec">' +
        '<div class="en-sec-h"><b>🌾 ' + T("每日收息 & 442 分账") + '</b><span class="muted">' + T("平台已分") + " " + fmtNum(pa.earned, 4) + " AiLGNS</span></div>" +
        (vc
          ? '<div class="lm-sum-grid">' +
              '<div><span>' + T("池子待领") + '</span><b>' + fmtNum(pendTotal, 5) + " AiLGNS</b></div>" +
              '<div><span>' + T("涡轮待激活") + '</span><b>' + fmtNum(vc.turbClaimed, 4) + " AiLGNS</b></div>" +
              '<div><span>' + T("到期可分账") + '</span><b class="ok">' + (vaultLocks ? fmtBig(vaultLocks.readyAmt, 18, 5) : "0") + " AiLGNS</b></div>" +
            "</div>"
          : "") +
        smartBtn +
        '<details class="lm-fold lm-mt8"><summary>🔧 ' + T("高级：手动粘贴解锁交易号补录分账") + "</summary>" +
          '<div class="lm-manual-st">' +
            '<input id="lm-settle-tx" type="text" placeholder="' + T("粘贴解锁交易号 0x...") + '">' +
            '<select id="lm-settle-pool"><option value="all">' + T("全池按LP占比") + '</option><option value="glgns">AiLGNS/gLGNS</option><option value="lgns">AiLGNS/LGNS</option></select>' +
            '<button type="button" class="en-un-btn ghost" id="lm-settle-go"' + (busy ? " disabled" : "") + ">" + T("核验分账") + "</button>" +
          "</div>" +
        "</details>" +
      "</div>";

    body.innerHTML = vaultCardHtml + todoHtml + harvHtml;
  }

  function renderSettleList() {
    var list = (apiData && apiData.settles) || [];
    if (!list.length) {
      return '<details class="lm-fold lm-mt8"><summary>📢 ' + T("历期 442 分账公示（暂无记录，每期自动上链公示）") + '</summary><p class="muted en-sm">' + T("每次从官方涡轮解锁后，442 分账明细与链上交易号都会自动公示在这里，公开透明可查。") + "</p></details>";
    }
    var rows = list.slice(0, 12).map(function (st) {
      return '<div class="lm-st-row">' +
        '<div><b>' + fmtDateTime(st.at) + '</b><small>' + (st.poolId === "glgns" ? "AiLGNS/gLGNS" : st.poolId === "lgns" ? "AiLGNS/LGNS" : T("全部撮合池")) + " · " + st.posCount + " " + T("仓位") + "</small></div>" +
        '<div class="lm-st-r"><b>' + T("净分") + " " + fmtNum(st.netAil, 4) + ' AiLGNS</b><small>' + T("毛") + " " + fmtNum(st.grossAil, 4) + " · " + T("扣涡轮") + " " + (st.recoupBps / 100).toFixed(1) + '% · <a href="#/scan/' + esc(st.unlockTx) + '">' + T("查链上") + "</a></small></div>" +
      "</div>";
    }).join("");
    return '<div class="lm-settles"><div class="en-sec-h"><b>📢 ' + T("历期 442 分账公示") + "</b></div>" + rows + "</div>";
  }

  function paintAll() {
    paintHero();
    paintTabs();
    paintBody();
    wire();
  }

  function wire() {
    var root = document.getElementById("lm-root"); if (!root) return;
    var c1 = document.getElementById("lm-conn"), c2 = document.getElementById("lm-conn2"), rf = document.getElementById("lm-ref");
    var doConn = function () {
      try { K().useMarket("ailgns"); } catch (e) {}
      K().connect().then(function (a) { account = low(a); return refreshAll(); }, function (e) { say(K().niceError(e), "bad"); });
    };
    if (c1) c1.onclick = doConn;
    if (c2) c2.onclick = doConn;
    if (rf) rf.onclick = function () { refreshAll(); };

    Array.prototype.forEach.call(root.querySelectorAll("[data-lmtab]"), function (b) {
      b.onclick = function () { tab = b.getAttribute("data-lmtab"); say("", ""); paintAll(); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-lmpool]"), function (b) {
      b.onclick = function () { selPoolId = b.getAttribute("data-lmpool"); amtStr = ""; say("", ""); paintBody(); wire(); };
    });

    var inp = document.getElementById("lm-amt");
    if (inp) inp.oninput = function () { amtStr = inp.value; paintBody(); wire(); var n = document.getElementById("lm-amt"); if (n) { n.focus(); try { n.setSelectionRange(n.value.length, n.value.length); } catch (e) {} } };

    Array.prototype.forEach.call(root.querySelectorAll("[data-lmpct]"), function (b) {
      b.onclick = function () {
        var p = POOL_MAP[selPoolId], bal = userBals[selPoolId] || 0n, maxB = maxTokBForPool(selPoolId);
        var cap = (bal > 0n && maxB > 0n) ? (bal < maxB ? bal : maxB) : (bal > 0n ? bal : maxB);
        var k = b.getAttribute("data-lmpct");
        if (cap <= 0n) return;
        var w = k === "max" ? cap : (cap * BigInt(Number(k)) / 100n);
        amtStr = floorStr(w, p.tokDec, p.tokDp);
        paintBody(); wire();
      };
    });

    var jb = document.getElementById("lm-join");
    if (jb) jb.onclick = function () { if (!account) doConn(); else doJoin(); };

    var cm = document.getElementById("lm-claim-me");
    if (cm) cm.onclick = function () { doRequestClaim("customer", (apiData && apiData.mySummary && apiData.mySummary.claimableAil) || 0); };

    var cl = document.getElementById("lm-claim-lead");
    if (cl) cl.onclick = function () {
      var la = (apiData && apiData.stats && apiData.stats.leaderAcct) || { earned: 0, paid: 0 };
      doRequestClaim("leader", Math.max(0, Math.floor((la.earned - la.paid) * 1e6) / 1e6));
    };

    var lg = document.getElementById("lm-lead-go");
    if (lg) lg.onclick = function () { doLeaderTopUp("lm-lead-in"); };

    Array.prototype.forEach.call(root.querySelectorAll("[data-reqexit]"), function (b) {
      b.onclick = function () { doRequestExit(b.getAttribute("data-reqexit")); };
    });

    // 管理员工作台按钮
    var cs = document.getElementById("lm-cfg-save"); if (cs) cs.onclick = doSaveConfig;
    var ct = document.getElementById("lm-cfg-tog"); if (ct) ct.onclick = function () { cfgEditOpen = !cfgEditOpen; paintBody(); wire(); };
    var cc = document.getElementById("lm-cfg-cancel"); if (cc) cc.onclick = function () { cfgEditOpen = false; paintBody(); wire(); };
    var fw = document.getElementById("lm-fill-wal");
    if (fw) fw.onclick = function () {
      var fill = function (a) { var el = document.getElementById("lm-cfg-vault"); if (el && a) el.value = a; };
      if (account) fill(account);
      else {
        try { K().useMarket("ailgns"); } catch (e) {}
        K().connect().then(function (a) { account = low(a); fill(account); paintHero(); wire(); }, function (e) { say(K().niceError(e), "bad"); });
      }
    };
    var copyVault = function (btn) {
      var v = apiData && apiData.cfg && apiData.cfg.vault; if (!v) return;
      var ok = function () { var old = btn.textContent; btn.textContent = "✅ " + T("已复制"); setTimeout(function () { if (document.body.contains(btn)) btn.textContent = old; }, 1800); };
      try { navigator.clipboard.writeText(v).then(ok, function () { throw 0; }); } catch (e) {
        try { var ta = document.createElement("textarea"); ta.value = v; ta.style.cssText = "position:fixed;left:-999px"; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); ok(); } catch (e2) {}
      }
    };
    var cp1 = document.getElementById("lm-cp-vault"); if (cp1) cp1.onclick = function () { copyVault(cp1); };
    var cp2 = document.getElementById("lm-cp-v2"); if (cp2) cp2.onclick = function () { copyVault(cp2); };
    var tt = document.getElementById("lm-tog-topup"); if (tt) tt.onclick = function () { topupOpen = !topupOpen; paintBody(); wire(); };
    var tg = document.getElementById("lm-adm-topgo"); if (tg) tg.onclick = function () { doLeaderTopUp("lm-adm-topin"); };
    var oa = document.getElementById("lm-op-act"); if (oa) oa.onclick = opActivateTurbine;
    var ou = document.getElementById("lm-op-unlock"); if (ou) ou.onclick = function () { opUnlockAndSettle("all"); };
    var sg = document.getElementById("lm-settle-go"); if (sg) sg.onclick = opManualSettleTx;

    var allPos = (apiData && apiData.allPositions) || [];
    var allPay = (apiData && apiData.allPayouts) || [];
    Array.prototype.forEach.call(root.querySelectorAll("[data-opstake]"), function (b) {
      b.onclick = function () { var pos = allPos.find(function (x) { return x.id === b.getAttribute("data-opstake"); }); if (pos) opAddAndStake(pos); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-oprefund]"), function (b) {
      b.onclick = function () { var pos = allPos.find(function (x) { return x.id === b.getAttribute("data-oprefund"); }); if (pos) opRefundOrder(pos); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opclaim]"), function (b) {
      b.onclick = function () { opClaimGauge(b.getAttribute("data-opclaim")); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-oppay]"), function (b) {
      b.onclick = function () { var py = allPay.find(function (x) { return x.id === b.getAttribute("data-oppay"); }); if (py) opPayReward(py); };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-opexit]"), function (b) {
      b.onclick = function () { var pos = allPos.find(function (x) { return x.id === b.getAttribute("data-opexit"); }); if (pos) opExitAndReturn(pos); };
    });

    var admLk = document.getElementById("lm-open-adm");
    if (admLk) admLk.onclick = function () { showAdminTab = true; tab = "admin"; paintAll(); };
  }

  function renderPage(id) {
    pageId = id;
    syncAdminKey();
    if (/^#\/lpmatch\/admin\b/.test(location.hash) && showAdminTab) tab = "admin";
    try { if (K() && K().M && K().M().chain !== "anubis") K().useMarket("ailgns"); } catch (e) {}
    if (!hooked && A.wallets && A.wallets.onAccounts) {
      hooked = true;
      try {
        A.wallets.onAccounts(function (a) {
          if (location.hash.indexOf("#/lpmatch") === 0) {
            var na = a && a[0] ? low(a[0]) : "";
            if (na !== account) { account = na || null; if (A.isCurrent(pageId)) refreshAll(); }
          }
        });
      } catch (e) {}
    }

    A.app.innerHTML =
      '<div class="u2d en lm" id="lm-root">' +
        (A.adNav ? A.adNav("labs", { id: "lm-adnav", hidden: !showAdminTab }) : "") +
        '<section class="en-hero">' +
          '<div class="en-htop">' +
            '<div class="en-hl">' +
              '<span class="en-hico lm-hico"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"/><path d="M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M21 21v-2a4 4 0 0 0 -3 -3.85"/></svg></span>' +
              '<div><h2>' + T("撮合 LP · 442 高息分账") + ' <em class="en-pill">' + T("隐藏内测") + '</em></h2><p class="en-hsub">' + T("出单边 gLGNS / LGNS · 免费配对 AiLGNS 进官方池 · 平台垫付涡轮 · 净收益 40% 归你") + "</p></div>" +
            "</div>" +
            '<div class="en-wal" id="lm-wal"></div>' +
          "</div>" +
          '<div class="en-kpis">' +
            '<div><span>' + T("可撮合 AiLGNS") + '</span><b class="ok" id="lm-k-avail">…</b></div>' +
            '<div><span>' + T("客户最高净年化") + '</span><b class="hi" id="lm-k-apr">…</b></div>' +
            '<div><span>' + T("在押撮合仓位") + '</span><b id="lm-k-pos">—</b></div>' +
            '<div><span>' + T("累计 442 分红") + '</span><b id="lm-k-dist">—</b></div>' +
          "</div>" +
          '<div class="lm-vbar" id="lm-vbar"></div>' +
        "</section>" +
        '<section class="card en-card">' +
          '<div class="en-tabs lm-tabs two" id="lm-tabs"></div>' +
          '<div class="en-say" id="lm-say" hidden></div>' +
          '<div id="lm-body"><div class="en-loading">' + T("正在读取实时撮合额度与官方池年化…") + "</div></div>" +
        "</section>" +
        '<section class="card en-faq">' +
          '<details class="lm-fold"><summary><b>❓ ' + T("442 撮合怎么算？资金安全吗？（点开看 3 条大白话）") + '</b></summary>' +
            '<ol class="en-pl-ol lm-mt8">' +
              '<li><b>' + T("为什么用普通专户，不用自定义合约？") + '</b><small>' + T("普通地址直连官方 Helix / Gauge / 涡轮，零自定义合约漏洞，所有账目在账本公开可查。") + "</small></li>" +
              '<li><b>' + T("442 怎么分？涡轮谁出？") + '</b><small>' + T("平台自有 DAI 垫付涡轮，解锁后先扣实际涡轮与周转成本（默认 3.5%），剩余净收益 40% 客户 / 40% 提供方 / 20% 平台。") + "</small></li>" +
              '<li><b>' + T("到期怎么退本？") + '</b><small>' + T("满锁定期免 Gas 申请撤出：官方 Gauge 固定留 5% POL，95% LP 0 税拆回原币退回各自钱包。") + "</small></li>" +
            "</ol>" +
          "</details>" +
          '<div class="lm-foot-adm"><a class="en-next-lk" href="#/earn">💧 ' + T("单币自建 LP →") + '</a><button type="button" class="lm-adm-lk" id="lm-open-adm">🛠 ' + T("专户工作台") + "</button></div>" +
        "</section>" +
      "</div>";

    var sa = K() && K().silentAccount ? K().silentAccount() : Promise.resolve();
    sa.then(function () { account = low(K().account() || "") || null; }, function () {})
      .then(refreshAll);
  }

  A.pages.lpmatch = renderPage;
})();
