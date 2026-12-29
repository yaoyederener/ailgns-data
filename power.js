// ⚡ 抢算力加速专页（#/power）：每天北京时间 00:00 / 12:00 官方 PowerLedger 各释放 100 万 DAI 算力额度
// 四重实测提速：① 抢前提前授权 DAI（把 2 次钱包确认压成开抢瞬间 1 次）② 高 Gas 插队档位（实测 Anubis 链区块严格按 gasPrice 降序打包，仅多花 ~0.02–0.06 DAI）
// ③ 服务器 + 链上精准校时倒计时与归零秒弹（主按钮同步倒计时，明确告诉客户几点几分点哪里）④ 跳过慢速 estimateGas（预填 350,000 安全气量）+ 实时剩余额度尾盘一键贴额
(function () {
  "use strict";

  var A = window.AIL;
  var DAI    = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var LGNS   = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
  var AILGNS = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
  var LEDGER = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b";
  var GATE   = "0xb975fd9b03ff440d6a43a52a7f072154cb520a4b";
  var CLOCK  = "0x6c5352e15a8327c3f44898fe220100edc2989c58";
  var LENS   = "0xa69a60b8d97d43031c00f16742eb6989553796fc";
  var PRIV_RPC = "https://rpc.ailgns.dev";
  var CHAIN_HEX = "0x1a3a", CHAIN_ID = 6714, EXPLORER = "https://ailgns.dev/#/scan", EXPLORER_ORIGIN = "https://ailgns.dev";
  // 只读私人节点指纹探针（见 rpc.ailgns.dev nginx njs）：钱包真连本站节点回 0x61696c676e732d70726976，走官方公共节点回 0x
  var PROBE_TO = "0x000000000000000000000000000000000000a119";
  var PROBE_DATA = "0x61696c67";
  var PROBE_RES = "0x61696c676e732d70726976";
  var walRpcState = "init", walGuideOpen = false, walGuideTab = "", walHookedEth = null;
  var BURN_PUBLIC = true, burnPreview = false;
  // 站长 2026-12-29：销毁拼车先暂停收单，优化方案。恢复：这里和 functions/api/burn-pool.js 的 INTAKE_PAUSED 一起改回 false
  var BURN_PAUSED = true;
  var activeTab = "dai"; // "dai" | "burn" | "bond"
  var burnPool = null, burnUser = null, burnBusy = false, burnPresetId = "p128", burnDepStr = "200", burnSayMsg = "", burnSayKind = "", burnSayTx = "", privPingMs = null;
  var BURN_MAX_DEP_DAI = 200, BURN_MIN_DEP_DAI = 50;
  var BURN_PRESETS = [
    { id: "p90",  gweiWan: 90,  costDai: 142, estMin: 128, estMax: 135, label: "稳健档",     sub: "90万 gwei · 封顶 142 DAI（含10%服务费）" },
    { id: "p115", gweiWan: 115, costDai: 180, estMin: 163, estMax: 172, label: "推荐档",     sub: "115万 gwei · 封顶 180 DAI（含10%服务费）" },
    { id: "p128", gweiWan: 128, costDai: 200, estMin: 182, estMax: 192, label: "冲刺夺标档", sub: "128万 gwei · 封顶 200 DAI（含10%服务费）" }
  ];
  var SEL = {
    bal: "0x70a08231",
    allow: "0xdd62ed3e",
    approve: "0x095ea7b3",
    participate: "0x845c9306",
    activePow: "0x6cf2fa36",
    pendingPow: "0xaa81a38f",
    remToday: "0x7e1a72f0",
    capToday: "0xd29b59c5",
    dailyCap: "0x1732f076",
    open: "0x549c4627",
    rateBps: "0xbe7f8c68",
    minDai: "0xa2b7b1c5",
    deposited: "0xf92c8133",
    stakeOf: "0x42623360",
    burnEpochOf: "0x99e02c2d",
    burnIntervalEpochs: "0x29e55d58",
    currentEpoch: "0x76671808",
    poolDeposit: "0xb6b55f25",
    poolWithdraw: "0x2e1a7d4d",
    poolBal: "0x27e235e3",
    claimProtocolFee: "0x7018ce3e",
    setFeeBps: "0x72c27b62"
  };
  var SLOT_MS = 12 * 3600 * 1000;
  var BJ_OFF  = 8 * 3600 * 1000;
  var GAS_LIMIT     = 320000n; // 320,000 gas（实测 71 笔成功 participate 峰值 229,704，多留 39% 安全裕量，跳过慢速 estimateGas）
  var GAS_LIMIT_HEX = "0x4e200";
  var MAX_UINT      = (1n << 256n) - 1n; // 最大额度授权：一次授权，以后每天 0 点/12 点永久免重授
  var BIG_ALLOW     = 10n ** 30n; // 大于此阈值显示为「最大额度」
  // 实测 Anubis 三个官方节点均放行 5,000 / 10,000 gwei（比 60 gwei 抢跑脚本高 83~166 倍，区块头排稳抢）
  // keep = 该档位建议自动留足的 DAI Gas 费（确保预检 + 连续冲锋绝不因缺 Gas 失败）
  var TIERS = [
    { id: "fast",  gwei: 500,  keepDai: 0.5, name: "⚡ 极速",     tag: "",     cost: "≈0.11 DAI" },
    { id: "high",  gwei: 1500, keepDai: 0.8, name: "🚀 高阶",     tag: "",     cost: "≈0.34 DAI" },
    { id: "rush",  gwei: 2800, keepDai: 1.2, name: "🔥 暴冲",     tag: "",     cost: "≈0.64 DAI" },
    { id: "king",  gwei: 6000, keepDai: 2.5, name: "👑 最高必抢", tag: "默认", cost: "≈1.38 DAI" }
  ];

  var pageId = 0, account = null, busy = false, hooked = false;
  var cap = null, user = null;
  var clockOff = 0; // serverNowMs - Date.now()
  var amtStr = "", tierId = "king", autoFire = false, firedSlot = 0;
  var sayMsg = "", sayKind = "", sayTx = "";
  var tickT = 0, pollT = 0, burnPollT = 0, polling = false, lastSec = -1;

  function K() { return A.otcKit; }
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function u(v) { return K().u256(v); }
  function bi(x) { try { return BigInt(x || "0"); } catch (e) { return 0n; } }
  function f(wei, d) {
    var v = Number(wei || 0n) / 1e18;
    return v.toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d === undefined ? 2 : d });
  }
  function fPlain(wei) {
    var whole = (wei || 0n) / 10n ** 18n, frac = ((wei || 0n) % 10n ** 18n) * 100n / 10n ** 18n;
    return frac ? whole.toString() + "." + frac.toString().padStart(2, "0").replace(/0+$/, "") : whole.toString();
  }
  function nowSync() { return Date.now() + clockOff; }
  function winOf(ms) {
    var slot = Math.floor((ms + BJ_OFF) / SLOT_MS);
    var startMs = slot * SLOT_MS - BJ_OFF;
    var nextMs  = (slot + 1) * SLOT_MS - BJ_OFF;
    var curDay  = Math.floor((ms + BJ_OFF) / 86400000);
    var nxtDay  = Math.floor((nextMs + BJ_OFF) / 86400000);
    var nextH   = new Date(nextMs + BJ_OFF).getUTCHours();
    var targetTxt = (nxtDay > curDay ? T("明天") : T("今天")) + " " + (nextH === 0 ? "00:00:00" : "12:00:00");
    return { slot: slot, startMs: startMs, nextMs: nextMs, nextH: nextH, targetTxt: targetTxt, hhmm: nextH === 0 ? "00:00" : "12:00" };
  }
  function curTier() {
    for (var i = 0; i < TIERS.length; i++) if (TIERS[i].id === tierId) return TIERS[i];
    return TIERS[3];
  }
  function keepWei() { return BigInt(Math.round(curTier().keepDai * 100)) * 10n ** 16n; }
  function keepStrLabel() { return curTier().keepDai.toFixed(2).replace(/0$/, ""); }
  function lockGasWei(gwei) { return GAS_LIMIT * BigInt(gwei) * 1000000000n; }
  function parseAmt() {
    if (!amtStr) return 0n;
    try { return BigInt(K().toWei(amtStr.replace(/,/g, "").trim(), 18)); } catch (e) { return 0n; }
  }
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function cdParts(ms) {
    if (ms <= 0) return { h: "00", m: "00", s: "00", d: "0", sec: 0, text: "00:00:00" };
    var sec = Math.floor(ms / 1000);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60, d = Math.floor((ms % 1000) / 100);
    var hh = pad2(h), mm = pad2(m), ss = pad2(s);
    return {
      h: hh, m: mm, s: ss, d: String(d), sec: sec,
      text: ms < 60000 ? (ss + "." + d + "s") : (hh + ":" + mm + ":" + ss)
    };
  }
  function isWindowOpen() {
    if (!cap || !cap.depositsOpen) return false;
    if (cap.remaining >= 10n ** 16n) return true; // 链上剩余 >= 0.01 DAI
    // 刚过 00:00:00 / 12:00:00 的前 6 秒内，避免 1 秒轮询延迟拦住第一区块抢跑
    var ms = nowSync(), w = winOf(ms);
    if (ms - w.startMs >= 300 && ms - w.startMs <= 6000 && cap.fetchedAt < w.startMs + 2500) return true;
    return false;
  }

  function loadCapRpc() {
    var list = [
      ["eth_getBlockByNumber", ["latest", false]],
      ["eth_gasPrice", []],
      ["eth_call", [{ to: LENS,   data: SEL.remToday }, "latest"]],
      ["eth_call", [{ to: LENS,   data: SEL.capToday }, "latest"]],
      ["eth_call", [{ to: LEDGER, data: SEL.dailyCap }, "latest"]],
      ["eth_call", [{ to: LEDGER, data: SEL.open }, "latest"]],
      ["eth_call", [{ to: LEDGER, data: SEL.rateBps }, "latest"]],
      ["eth_call", [{ to: LEDGER, data: SEL.minDai }, "latest"]],
      ["eth_call", [{ to: LEDGER, data: SEL.deposited }, "latest"]]
    ];
    return A.rpcMany(list).then(function (rs) {
      var blk = rs[0], nowMs = Date.now(), w = winOf(nowMs);
      return {
        nowMs: nowMs,
        blockNum: blk && blk.number ? Number(BigInt(blk.number)) : 0,
        blockTs: blk && blk.timestamp ? Number(BigInt(blk.timestamp)) : Math.floor(nowMs / 1000),
        gasWei: bi(rs[1] || "0x2cb417800"),
        remaining: bi(rs[2]),
        capToday: bi(rs[3]) || 1000000n * 10n ** 18n,
        dailyCap: bi(rs[4]) || 1000000n * 10n ** 18n,
        depositsOpen: bi(rs[5]) !== 0n,
        rateBps: Number(bi(rs[6]) || 25000n),
        minDai: bi(rs[7]),
        depositedToday: bi(rs[8]),
        nextOpenMs: w.nextMs,
        nextBjHour: w.nextH,
        fetchedAt: nowMs
      };
    });
  }

  function fetchCap(fresh) {
    if (polling) return Promise.resolve(cap);
    polling = true;
    var t0 = Date.now();
    return fetch("/api/power-cap" + (fresh ? "?fresh=1" : ""), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) throw new Error("api");
        var t1 = Date.now(), rtt = Math.min(3000, Math.max(0, t1 - t0));
        clockOff = (j.nowMs + Math.round(rtt / 2)) - t1;
        return {
          nowMs: j.nowMs,
          blockNum: j.blockNum || 0,
          blockTs: j.blockTs || 0,
          gasWei: bi(j.gasWei),
          remaining: bi(j.remaining),
          capToday: bi(j.capToday),
          dailyCap: bi(j.dailyCap),
          depositsOpen: !!j.depositsOpen,
          rateBps: Number(j.rateBps || 25000),
          minDai: bi(j.minDai),
          depositedToday: bi(j.depositedToday),
          nextOpenMs: j.nextOpenMs,
          nextBjHour: j.nextBjHour,
          fetchedAt: nowSync()
        };
      })
      .catch(function () { return loadCapRpc(); })
      .then(function (c) {
        polling = false;
        cap = c;
        if (A.isCurrent(pageId)) paintLive();
        schedulePoll();
        return c;
      }, function () {
        polling = false;
        schedulePoll();
        return cap;
      });
  }

  function fetchUser() {
    if (!account) { user = null; return Promise.resolve(null); }
    var who = account.slice(2).padStart(64, "0");
    var led = LEDGER.slice(2).padStart(64, "0");
    var list = [
      ["eth_call", [{ to: DAI,    data: SEL.bal + who }, "latest"]],
      ["eth_call", [{ to: DAI,    data: SEL.allow + who + led }, "latest"]],
      ["eth_call", [{ to: AILGNS, data: SEL.bal + who }, "latest"]],
      ["eth_call", [{ to: LEDGER, data: SEL.activePow + who }, "latest"]],
      ["eth_call", [{ to: LEDGER, data: SEL.pendingPow + who }, "latest"]],
      ["eth_getBalance", [account, "latest"]]
    ];
    return A.rpcMany(list).then(function (rs) {
      user = {
        dai: bi(rs[0]),
        allow: bi(rs[1]),
        ail: bi(rs[2]),
        activePow: bi(rs[3]),
        pendingPow: bi(rs[4]),
        nativeGas: bi(rs[5])
      };
      if (!amtStr && user.dai > keepWei()) {
        amtStr = fPlain(user.dai - keepWei());
      }
      if (A.isCurrent(pageId)) paintUserAndForm();
      return user;
    }, function () { return user; });
  }

  function schedulePoll() {
    clearTimeout(pollT);
    if (!A.isCurrent(pageId)) return;
    if (document.hidden) { pollT = setTimeout(function () { schedulePoll(); }, 5000); return; }
    var ms = nowSync(), w = winOf(ms), leftMs = w.nextMs - ms;
    var open = isWindowOpen();
    var gap = (open || leftMs <= 25000 || (ms - w.startMs <= 90000)) ? 1500 : 15000;
    pollT = setTimeout(function () {
      if (!A.isCurrent(pageId)) return;
      fetchCap(open || leftMs <= 15000);
    }, gap);
  }

  function say(msg, kind, tx) {
    sayMsg = msg || ""; sayKind = kind || ""; sayTx = tx || "";
    var el = document.getElementById("pw-say");
    if (!el) return;
    if (!sayMsg) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.className = "pw-say" + (sayKind ? " " + sayKind : "");
    el.innerHTML = "<span>" + A.esc(sayMsg) + "</span>" +
      (sayTx ? ' <a class="pw-txa" href="#/scan/tx/' + A.esc(sayTx) + '">' + T("查看链上记录") + " →</a>" : "");
  }

  function setAcct(a) {
    account = a ? String(a).toLowerCase() : null;
    if (account) { try { localStorage.setItem("pw:last", account); } catch (e) {} }
    user = null;
    burnUser = null;
    if (A.isCurrent(pageId)) {
      paintUserAndForm();
      if (account) { fetchUser(); if (burnPreview) fetchBurnUser(); }
      // 换了钱包：上一个钱包的排队状态马上清掉，按新钱包重查
      if (burnPreview && (burnPool || activeTab === "burn")) { if (burnPool) burnPool.myTicket = null; fetchBurnPool(true); }
      if (burnPreview) paintBurnPane();
      if (A.bondClaimUI) A.bondClaimUI.setAccount(account);
    }
  }

  function roundCapInfo() {
    if (!cap) return { rem: 0n, roundCap: 1000000n * 10n ** 18n, used: 0n, pct: 0 };
    var rc = cap.dailyCap > 0n ? cap.dailyCap : (1000000n * 10n ** 18n);
    var rem = cap.remaining > rc ? rc : cap.remaining;
    var used = rc > rem ? rc - rem : 0n;
    var pct = rc > 0n ? Math.min(100, Math.max(0, Number(used * 1000n / rc) / 10)) : 100;
    return { rem: rem, roundCap: rc, used: used, pct: pct };
  }

  function paintClockDom(ms, w, open) {
    var leftMs = Math.max(0, w.nextMs - ms);
    var p = cdParts(leftMs);
    var hEl = document.getElementById("pw-dh");
    var mEl = document.getElementById("pw-dm");
    var sEl = document.getElementById("pw-ds");
    var dEl = document.getElementById("pw-dd");
    var sBox = document.getElementById("pw-ds-box");
    var cdTiles = document.getElementById("pw-cd-tiles");
    var liveVal = document.getElementById("pw-live-val");

    if (cdTiles && liveVal) {
      cdTiles.hidden = open;
      liveVal.hidden = !open;
    }
    if (!open) {
      if (hEl && hEl.textContent !== p.h) hEl.textContent = p.h;
      if (mEl && mEl.textContent !== p.m) mEl.textContent = p.m;
      if (sEl && sEl.textContent !== p.s) {
        sEl.textContent = p.s;
        if (sBox && lastSec !== p.sec) {
          lastSec = p.sec;
          sBox.classList.remove("tick");
          void sBox.offsetWidth;
          sBox.classList.add("tick");
        }
      }
      if (dEl) {
        if (leftMs < 60000) { dEl.hidden = false; dEl.textContent = "." + p.d; }
        else dEl.hidden = true;
      }
    } else if (liveVal) {
      liveVal.textContent = (cap && cap.remaining >= 10n ** 16n) ? (f(cap.remaining, 2) + " DAI") : T("已开闸！立即抢");
    }

    // 同步更新主按钮上的实时倒计时 + 明确提示几点几分点击！
    var goBtn = document.getElementById("pw-go-btn");
    var goTop = document.getElementById("pw-go-top");
    var goSub = document.getElementById("pw-go-sub");
    var goProg = document.getElementById("pw-go-prog");
    if (!goBtn || !goTop || !goSub) return;

    var amt = parseAmt();
    var hasAllow = !!(user && (user.allow >= BIG_ALLOW || (amt > 0n && user.allow >= amt)));
    var t = curTier();

    if (busy) {
      goBtn.className = "pw-go busy";
      goTop.textContent = "⏳ " + T("交易进行中，请看钱包…");
      goSub.textContent = T("确认后自动上链记账，请勿重复点击");
      if (goProg) goProg.style.transform = "scaleX(1)";
      return;
    }
    if (cap && !cap.depositsOpen) {
      goBtn.className = "pw-go wait";
      goTop.textContent = T("官方暂停入金中");
      goSub.textContent = T("开放后将自动解锁抢算力按钮");
      if (goProg) goProg.style.transform = "scaleX(0)";
      return;
    }
    if (open) {
      goBtn.className = "pw-go ready";
      goTop.textContent = "⚡ " + T("正在放额度！立刻点我抢算力") + "（" + t.gwei + " gwei）";
      goSub.textContent = (cap && cap.remaining >= 10n ** 16n)
        ? (T("当前剩余") + " " + f(cap.remaining, 2) + " DAI · " + (hasAllow ? T("已提前授权，1 次确认秒进") : T("点击立即抢入")))
        : T("刚开闸！立即点击抢占头排区块");
      if (goProg) goProg.style.transform = "scaleX(1)";
      return;
    }

    // 按钮倒计时三段式节奏：>60s 沉稳明确 / 60s~10s 橙金预备 / <=10s 高燃冲刺读秒
    var ratio = Math.max(0.03, Math.min(1, 1 - (leftMs / SLOT_MS)));
    if (goProg) goProg.style.transform = "scaleX(" + ratio.toFixed(4) + ")";

    if (leftMs <= 10000) {
      goBtn.className = "pw-go sprint";
      goTop.textContent = "🚨 " + T("倒数") + " " + p.s + "." + p.d + " " + T("秒！马上点这里抢算力");
      goSub.textContent = T("北京时间") + " " + w.targetTxt + " " + T("归零即刻解锁 · 别刷新");
    } else if (leftMs <= 60000) {
      goBtn.className = "pw-go soon";
      goTop.textContent = "🔥 " + T("手指就位！") + " " + p.s + "." + p.d + " " + T("秒后点这里开抢");
      goSub.textContent = hasAllow
        ? (T("已提前授权 ·") + " " + w.targetTxt + " " + T("一到立刻点我（") + t.gwei + " gwei）")
        : (T("请于") + " " + w.targetTxt + " " + T("准点点击 · 建议先完成上方②授权"));
    } else {
      goBtn.className = "pw-go wait" + (hasAllow ? " armed" : "");
      goTop.textContent = "⏰ " + T("还有") + " " + p.h + ":" + p.m + ":" + p.s + " " + T("开抢");
      goSub.textContent = hasAllow
        ? ("✅ " + T("已提前授权！请于") + " " + w.targetTxt + " " + T("（北京时间）准点点这里"))
        : (T("请先点上面「提前授权」，再到") + " " + w.targetTxt + " " + T("点这里抢"));
    }
  }

  function paintLive() {
    var ms = nowSync(), w = winOf(ms), leftMs = Math.max(0, w.nextMs - ms);
    var open = isWindowOpen(), rc = roundCapInfo();
    var badge = document.getElementById("pw-badge");
    var cdLab = document.getElementById("pw-cd-lab");
    var cdSub = document.getElementById("pw-cd-sub");
    var hero  = document.getElementById("pw-hero");
    var barF  = document.getElementById("pw-bar-f");
    var remEl = document.getElementById("pw-rem");
    var capEl = document.getElementById("pw-cap");
    var gasEl = document.getElementById("pw-netgas");
    var rateEl = document.getElementById("pw-rate");

    if (hero) hero.className = "pw-hero" + (open ? " live" : leftMs <= 60000 ? " soon" : "");
    if (badge) {
      if (!cap) badge.innerHTML = '<i></i><em>' + T("读取链上额度…") + '</em>';
      else if (!cap.depositsOpen) badge.innerHTML = '<i></i><em>' + T("官方暂停入金") + '</em>';
      else if (open) badge.innerHTML = '<i></i><em>' + T("正在放额度 · 快抢") + '</em>';
      else if (leftMs <= 60000) badge.innerHTML = '<i></i><em>' + T("即将开闸 · 准备点") + '</em>';
      else badge.innerHTML = '<i></i><em>' + T("本场已满 · 等下场") + '</em>';
      badge.className = "pw-live" + (open ? " on" : leftMs <= 60000 ? " hot" : "");
    }
    if (cdLab) {
      cdLab.textContent = open
        ? T("🔥 当前可投剩余额度（实时链上）")
        : (T("距离下一场开抢") + " · " + w.targetTxt + " " + T("（北京时间）"));
    }
    if (cdSub) {
      var perRound = cap ? f(rc.roundCap, 0) : "1,000,000";
      cdSub.textContent = open
        ? T("链上实时同步 · 额满即止 · 默认 6,000 gwei（≈1.38 DAI）最高规格稳抢头排")
        : T("链上精准校时 · 每天 00:00 与 12:00 各放") + " " + perRound + " DAI";
    }
    if (barF) barF.style.transform = "scaleX(" + (open ? Math.max(0.02, (100 - rc.pct) / 100) : 0).toFixed(4) + ")";
    if (remEl) remEl.textContent = cap ? f(cap.remaining, 2) + " DAI" : "—";
    if (capEl) capEl.textContent = cap ? f(rc.roundCap, 0) + " DAI" : "1,000,000 DAI";
    if (gasEl) {
      var g = cap ? (Number(cap.gasWei) / 1e9) : 12;
      gasEl.textContent = (g > 0 ? g.toFixed(g < 10 ? 1 : 0) : "12") + " gwei";
    }
    if (rateEl) rateEl.textContent = cap ? ((cap.rateBps || 25000) / 10000).toFixed(2).replace(/\.?0+$/, "") + "×" : "2.5×";

    paintClockDom(ms, w, open);
    paintStepsAndForm();
  }

  function paintUserAndForm() {
    var box = document.getElementById("pw-uwrap");
    if (!box) return;
    if (!account) {
      box.innerHTML = '<div class="pw-conn"><div class="pw-conn-t"><b>' + T("第 1 步：连接钱包，准备提前授权") + '</b><p class="muted">' +
        T("提前授权不会扣走你的币，只为让开抢瞬间少点 1 次确认，直接快人 5~10 秒。") +
        '</p></div><button type="button" class="pw-btn-sm" id="pw-conn-btn">' + T("连接钱包") + '</button></div>';
      var cb = document.getElementById("pw-conn-btn");
      if (cb) cb.onclick = function () {
        K().connect().then(function (a) { setAcct(a || K().account()); }).catch(function (e) { say(K().niceError(e), "bad"); });
      };
    } else {
      var daiTxt = user ? f(user.dai, 2) : "…";
      var isMaxAl = !!(user && user.allow >= BIG_ALLOW);
      var alTxt  = user ? (isMaxAl ? T("最大额度") : f(user.allow, 2)) : "…";
      var powWei = user ? (user.activePow + user.pendingPow) : 0n;
      var powTxt = user ? f(powWei, 1) : "…";
      var hasAil = !!(user && user.ail >= 10n ** 12n);
      var kw = keepWei();
      var noDai  = !!(user && user.dai <= kw);
      var noDaiHtml = "";
      if (noDai) {
        if (hasAil) {
          noDaiHtml = '<div class="pw-nodai">' +
            '<div class="pw-nodai-t"><b>💰 ' + T("钱包暂无足够 DAI（你有") + " " + f(user.ail, 4) + ' AiLGNS）</b>' +
            '<p>' + T("先去本站 OTC 把 AiLGNS 卖成 DAI（0 滑点、省去高卖税，并留足") + " " + keepStrLabel() + " DAI " + T("作高 Gas 费），卖完回来就能一键抢算力！") + '</p></div>' +
            '<a class="pw-nodai-btn" href="#/otc/sell">⚡ ' + T("去 OTC 卖 AiLGNS 换 DAI") + ' →</a></div>';
        } else {
          noDaiHtml = '<div class="pw-nodai">' +
            '<div class="pw-nodai-t"><b>💰 ' + T("钱包里还没有可用 DAI") + '</b>' +
            '<p>' + T("抢算力需准备 Anubis 链 DAI（并留足") + " " + keepStrLabel() + " DAI " + T("作最高规格 Gas 费）。可先去 OTC 卖 AiLGNS 换 DAI，或走 0 手续费跨链桥把 USDT 换成 DAI。") + '</p></div>' +
            '<div class="pw-nodai-acts">' +
            '<a class="pw-nodai-btn" href="#/otc/sell">⚡ ' + T("去 OTC 卖 AiLGNS") + ' →</a>' +
            '<a class="pw-nodai-btn ghost" href="#/usdt">🌉 ' + T("跨链桥换 DAI") + ' →</a>' +
            '</div></div>';
        }
      }
      box.innerHTML = '<div class="pw-stats">' +
        '<div><span>' + T("钱包 DAI") + '</span><b class="' + (noDai ? "warn" : "") + '">' + daiTxt + '</b></div>' +
        '<div><span>' + T("已授权 DAI") + '</span><b class="' + (user && user.allow > 0n ? "ok" : "") + '">' + alTxt + '</b></div>' +
        '<div><span>' + T("我的算力") + '</span><b>' + powTxt + '</b></div>' +
        '</div>' + noDaiHtml +
        '<div class="pw-ufoot"><span class="mono pw-addr">' + A.short(account) + '</span>' +
        '<div class="pw-links">' +
        (hasAil && !noDai ? '<a class="pw-lk hi" href="#/otc/sell">' + T("持有") + " " + f(user.ail, 2) + " AiLGNS → " + T("去 OTC 卖成 DAI") + '</a>'
          : '<a class="pw-lk" href="#/otc/sell">' + T("去 OTC 卖 AiLGNS") + '</a>') +
        '<a class="pw-lk" href="#/turbine">' + T("涡轮助手") + '</a>' +
        '</div></div>';
    }
    var inp = document.getElementById("pw-amt");
    if (inp && document.activeElement !== inp && inp.value !== amtStr) inp.value = amtStr;
    paintStepsAndForm();
  }

  function paintStepsAndForm() {
    var amt = parseAmt();
    var open = isWindowOpen();
    var hasAmt = !!(account && amt > 0n);
    var isMaxAl = !!(user && user.allow >= BIG_ALLOW);
    var hasAllow = !!(user && (isMaxAl || (amt > 0n && user.allow >= amt)));

    // 顶部极简 3 步导轨：① 填金额 → ② 提前授权 → ③ 到点秒抢
    var r1 = document.getElementById("pw-r1");
    var r2 = document.getElementById("pw-r2");
    var r3 = document.getElementById("pw-r3");
    if (r1 && r2 && r3) {
      r1.className = "pw-rs " + (hasAmt ? "done" : "now");
      r2.className = "pw-rs " + (hasAllow ? "done" : hasAmt ? "now" : "");
      r3.className = "pw-rs " + (open && hasAllow ? "now live" : hasAllow ? "now" : "");
      r1.querySelector("i").textContent = hasAmt ? "✓" : "1";
      r2.querySelector("i").textContent = hasAllow ? "✓" : "2";
      r3.querySelector("i").textContent = "3";
    }

    // 步数提示卡高亮（引导客户先把「提前授权」做完）
    var stepBox = document.getElementById("pw-step-auth");
    if (stepBox) {
      stepBox.className = "pw-step-auth" + (hasAllow ? " done" : hasAmt ? " focus" : "");
    }

    var rate = cap ? (cap.rateBps || 25000) : 25000;
    var estPow = amt > 0n ? (amt * BigInt(rate) / 10000n) : 0n;
    var estEl = document.getElementById("pw-est");
    if (estEl) {
      estEl.textContent = amt > 0n ? (T("预计新增算力：") + "+" + f(estPow, 2) + " " + T("算力")) : T("填好 DAI 数量后立刻点下方「提前授权」");
    }

    // 动态更新「自动留足 XX DAI 当高 Gas 费」文案
    var gasTipEl = document.getElementById("pw-gastip");
    if (gasTipEl) gasTipEl.textContent = T("自动留足") + " " + keepStrLabel() + " DAI " + T("当高 Gas 费");

    // 尾盘贴额提示 & 留足当前档位 Gas 费提醒
    var fitEl = document.getElementById("pw-fit");
    var kw = keepWei();
    if (fitEl) {
      if (open && cap && cap.remaining >= 10n ** 16n && amt > cap.remaining) {
        var safeWei = cap.remaining > 10n ** 16n ? (cap.remaining - 10n ** 15n) : cap.remaining;
        var safeStr = fPlain(safeWei);
        fitEl.hidden = false;
        fitEl.innerHTML = '<span>' + T("⚡ 当前仅剩") + ' <b>' + f(cap.remaining, 2) + ' DAI</b>，' + T("超出额度会失败") + '</span>' +
          '<button type="button" class="pw-fit-btn" data-fit="' + A.esc(safeStr) + '">' + T("一键改为") + " " + A.esc(safeStr) + " DAI</button>";
      } else if (user && amt > 0n && user.dai > kw && amt <= user.dai && (user.dai - amt) < kw) {
        var keepStr = fPlain(user.dai - kw);
        fitEl.hidden = false;
        fitEl.innerHTML = '<span>⛽ ' + T("当前档位请留足") + " " + keepStrLabel() + " DAI " + T("当 Gas 费，免得抢跑时钱包报余额不足") + '</span>' +
          '<button type="button" class="pw-fit-btn" data-fit="' + A.esc(keepStr) + '">' + T("自动留足") + " " + keepStrLabel() + " DAI</button>";
      } else {
        fitEl.hidden = true;
      }
    }

    // 步骤 ②：提前授权最大额度按钮 & 状态
    var appBtn = document.getElementById("pw-app-btn");
    var appOk  = document.getElementById("pw-app-ok");
    var appTip = document.getElementById("pw-app-tip");
    if (appBtn && appOk) {
      if (hasAllow) {
        appBtn.hidden = true;
        if (appTip) appTip.hidden = true;
        appOk.hidden = false;
        appOk.innerHTML = '<b>✅ ' + (isMaxAl ? T("已完成最大额度提前授权！") : T("提前授权已完成！")) + '</b><span>' +
          (isMaxAl ? T("以后每天 0 点 / 12 点开抢都免再授权，只需盯紧下方按钮倒计时归零点 1 下！")
            : (T("已授") + " " + f(user.allow, 2) + " DAI" + T(" · 现在只需盯紧下方按钮倒计时，归零立刻点！"))) + '</span>';
      } else {
        appOk.hidden = true;
        if (appTip) appTip.hidden = false;
        appBtn.hidden = false;
        appBtn.disabled = busy;
        appBtn.className = "pw-app-btn" + (account ? " hot" : "");
        appBtn.textContent = busy ? T("正在处理…") : ("🔓 " + T("一键提前授权最大额度 DAI（只需 1 次）"));
      }
    }

    var autoW = document.getElementById("pw-auto-w");
    if (autoW) autoW.hidden = open;

    // 同步按钮倒计时文字
    var ms = nowSync(), w = winOf(ms);
    paintClockDom(ms, w, open);
  }

  function doApprove() {
    if (busy) return;
    busy = true; say(T("正在准备提前授权最大额度 DAI…"), ""); paintStepsAndForm();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var curA = String(K().account() || "").toLowerCase();
      if (curA && curA !== account) setAcct(curA);
      return K().send(DAI, SEL.approve + u(LEDGER) + u(MAX_UINT), function (m) { say(m, ""); },
        T("提前授权最大额度 DAI 给官方算力合约（只需一次）"));
    }).then(function () {
      busy = false;
      var w = winOf(nowSync());
      say("✅ " + T("最大额度提前授权成功！不会扣币，以后每场开抢都免再授权。请盯住下方大按钮倒计时，") + w.targetTxt + T(" 归零那一刻立刻点它！"), "ok");
      return fetchUser();
    }).catch(function (e) {
      busy = false;
      say(K().niceError(e), "bad");
      paintStepsAndForm();
    });
  }

  function doParticipate(fromAuto) {
    if (busy) return;
    var ms0 = nowSync(), w0 = winOf(ms0), open = isWindowOpen();
    var amt = parseAmt();
    var hasAllow = !!(user && amt > 0n && user.allow >= amt);

    // 还没到点时客户提前点了主按钮：不死板卡住，温柔告诉他「还要等多久、先去点提前授权」
    if (!open && !fromAuto) {
      var p = cdParts(Math.max(0, w0.nextMs - ms0));
      if (!account) {
        say("💡 " + T("距离") + " " + w0.targetTxt + " " + T("开抢还有") + " " + p.text + "。" + T("现在先点上面「连接钱包」并完成提前授权，到点再点这里！"), "");
      } else if (!hasAllow) {
        say("💡 " + T("还没到开抢时间（还有") + " " + p.text + T("）。强烈建议先点上面的「现在就提前授权」，到") + " " + w0.targetTxt + " " + T("直接 1 下抢进！"), "");
        var ab = document.getElementById("pw-step-auth");
        if (ab && ab.scrollIntoView) { try { ab.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {} }
      } else {
        say("✅ " + T("你已完成提前授权！距离") + " " + w0.targetTxt + " " + T("开抢还有") + " " + p.text + T("，保持页面打开，按钮变绿那一秒立刻点它！"), "ok");
      }
      return;
    }

    if (amt <= 0n) { say(T("请先填写要投入的 DAI 数量"), "bad"); return; }
    if (cap && cap.minDai > 0n && amt < cap.minDai) { say(T("官方要求单笔最少") + " " + f(cap.minDai, 2) + " DAI", "bad"); return; }
    if (user && amt > user.dai) { say(T("钱包里的 DAI 余额不足"), "bad"); return; }
    var t = curTier();
    var needGasWei = lockGasWei(t.gwei);
    if (user && user.dai >= amt && (user.dai - amt) < needGasWei && user.nativeGas < needGasWei) {
      say(T("Gas 费不够！当前") + " " + t.gwei + " gwei " + T("档位请留足") + " " + keepStrLabel() + " DAI " + T("（点上方「留 Gas 全投」自动留足）"), "bad");
      return;
    }
    var justOpened = (ms0 - w0.startMs >= 0 && ms0 - w0.startMs <= 6000);
    if (!justOpened && cap && cap.remaining >= 10n ** 16n && amt > cap.remaining) {
      say(T("当前仅剩") + " " + f(cap.remaining, 2) + " DAI " + T("额度，请点上方「一键改为」贴额抢入"), "bad");
      return;
    }

    busy = true;
    say((fromAuto ? "🎯 " + T("已到点！正在自动弹出极速确认") : "⚡ " + T("正在发起极速抢算力")) + "（" + t.gwei + " gwei）…", "");
    paintStepsAndForm();
    try { K().useMarket("ailgns"); } catch (e) {}

    K().ready().then(function () {
      var curA = String(K().account() || "").toLowerCase();
      if (curA && curA !== account) account = curA;
      var alP = (user && user.allow >= amt) ? Promise.resolve(user.allow) : K().allowance(DAI, account, LEDGER);
      return alP.then(function (al) {
        if (al >= amt) return;
        say(T("检测到尚未提前授权 DAI，正在补做最大额度授权（下次建议开抢前先点②）…"), "");
        return K().send(DAI, SEL.approve + u(LEDGER) + u(MAX_UINT), function (m) { say(m, ""); }, T("授权最大额度 DAI 给官方算力合约（只需一次）"));
      });
    }).then(function () {
      var eth = A.wallet.get();
      var sendAt = function (gwei) {
        var tx = {
          from: account,
          to: LEDGER,
          data: SEL.participate + u(amt),
          gas: GAS_LIMIT_HEX,
          gasPrice: "0x" + (BigInt(gwei) * 1000000000n).toString(16)
        };
        say("⚡ " + T("直连官方 PowerLedger 合约 · 请在钱包立刻点确认") + "（" + gwei + " gwei " + T("插队") + "）", "");
        return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [tx] }).then(function (h) { return { hash: String(h), gwei: gwei }; });
      };
      // 如果客户钱包配了单笔 1 DAI 上限的自定义节点，自动无缝切到 2,800 gwei（0.90 DAI）重发不卡死
      return sendAt(t.gwei).catch(function (e) {
        var msg = String((e && e.message) || e || "");
        if (t.gwei > 2800 && /tx fee.*exceeds|configured cap|fee cap/i.test(msg)) {
          say("⚡ " + T("检测到当前节点限制单笔 Gas 上限 1 DAI，已自动切至 2,800 gwei 重发，请立刻确认！"), "");
          return sendAt(2800);
        }
        throw e;
      });
    }).then(function (res) {
      say("🚀 " + T("已广播上链（") + res.gwei + " gwei" + T("），正在等待区块确认…"), "", res.hash);
      return A.wallet.waitOn("anubis", res.hash).then(function () { return res.hash; });
    }).then(function (hash) {
      busy = false;
      amtStr = "";
      say("🎉 " + T("抢算力成功！") + " " + f(amt, 2) + " DAI " + T("已投入官方算力合约。"), "ok", hash);
      fetchCap(true);
      fetchUser();
    }).catch(function (e) {
      busy = false;
      var raw = String((e && e.message) || e || "");
      if (/daily DAI deposit cap|cap reached/i.test(raw)) {
        say("⚠️ " + T("本场额度刚好被抢完，这笔没成交，你的 DAI 没有动。下一场北京时间 00:00 / 12:00 再来！"), "bad");
      } else if (/交易被链上拒绝|reverted/i.test(raw)) {
        say("⚠️ " + T("链上未成交（多半是抢跑瞬间本场额度刚好被抢空），你的 DAI 没有动；可点刷新看剩余额度或等下一场 00:00 / 12:00。"), "bad");
      } else {
        say(K().niceError(e), "bad");
      }
      fetchCap(true);
      fetchUser();
      paintStepsAndForm();
    });
  }

  function onTick() {
    if (!A.isCurrent(pageId)) { clearInterval(tickT); clearTimeout(pollT); clearInterval(burnPollT); return; }
    var ms = nowSync(), w = winOf(ms), open = isWindowOpen();
    paintClockDom(ms, w, open);
    if (burnPreview) paintBurnClock();
    if (A.bondClaimUI) A.bondClaimUI.tick();
    // 刚跨过 00:00:00 / 12:00:00（+500ms 确保最新区块时间戳已过整点，不会提前 1 块回滚）
    if (ms - w.startMs >= 500 && ms - w.startMs <= 3500 && firedSlot !== w.slot) {
      firedSlot = w.slot;
      fetchCap(true);
      paintLive();
      if (autoFire && !busy && account && user) {
        var amt = parseAmt();
        if (amt > 0n && amt <= user.dai && user.allow >= amt) {
          doParticipate(true);
        } else if (amt > 0n && user.allow < amt) {
          say("⚠️ " + T("已到开抢时间！你还没提前授权 DAI，请立刻手动点击下方抢算力按钮。"), "bad");
        }
      }
    }
  }

  function pingPrivateRpc() {
    var el = document.getElementById("pw-rpc-ms");
    if (!el) return;
    var t0 = Date.now(), ac = window.AbortController ? new AbortController() : null, tm = ac && setTimeout(function () { ac.abort(); }, 5000);
    fetch(PRIV_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}', signal: ac ? ac.signal : undefined })
      .then(function (r) { clearTimeout(tm); if (!r.ok) throw new Error("http"); return r.json(); })
      .then(function (j) {
        if (!A.isCurrent(pageId)) return;
        var el2 = document.getElementById("pw-rpc-ms");
        if (!el2) return;
        var ms = Date.now() - t0;
        privPingMs = ms;
        if (j && j.result) { el2.className = "pw-rpc-ms ok"; el2.textContent = "● " + T("专线通畅") + " · " + ms + "ms"; }
        else { el2.className = "pw-rpc-ms"; el2.textContent = T("备用待命"); }
        var bp = document.getElementById("pwb-node-ms");
        if (bp) {
          bp.className = (j && j.result) ? "pwb-npill ok" : "pwb-npill";
          bp.textContent = (j && j.result) ? ("🛰 " + T("私人全节点") + " · " + ms + "ms") : ("🛰 " + T("私人节点备用中"));
        }
      }).catch(function () {
        clearTimeout(tm);
        var el2 = document.getElementById("pw-rpc-ms");
        if (el2 && A.isCurrent(pageId)) { el2.className = "pw-rpc-ms"; el2.textContent = T("请点右侧看教程"); }
      });
  }

  function getEth() {
    try {
      var c = A.wallets && A.wallets.current && A.wallets.current();
      if (c && c.request) return c;
      var ls = A.wallets && A.wallets.list && A.wallets.list();
      if (ls && ls[0] && ls[0].provider && ls[0].provider.request) return ls[0].provider;
    } catch (e) {}
    return window.ethereum || null;
  }

  function detectWalletKind(eth) {
    var p = eth || window.ethereum || {};
    if (p.isAstraCore) return { id: "other", name: "AC 钱包" };
    if (p.isOkxWallet || p.isOKExWallet || window.okxwallet) return { id: "okx", name: "OKX 钱包" };
    if (p.isTokenPocket) return { id: "tp", name: "TokenPocket" };
    if (p.isBitKeep || p.isBitgetWallet || window.bitkeep) return { id: "bitget", name: "Bitget 钱包" };
    if (p.isImToken) return { id: "imtoken", name: "imToken" };
    if (p.isMetaMask) return { id: "mm", name: "MetaMask" };
    return { id: "other", name: T("当前钱包") };
  }

  function withTimeout(p, ms) {
    return new Promise(function (resolve, reject) {
      var done = false, tm = setTimeout(function () { if (!done) { done = true; reject(new Error("timeout")); } }, ms);
      Promise.resolve(p).then(function (v) { if (!done) { done = true; clearTimeout(tm); resolve(v); } },
        function (e) { if (!done) { done = true; clearTimeout(tm); reject(e); } });
    });
  }

  // 100% 实测钱包后台当前究竟连着本站私人节点还是官方公共节点（零弹窗、只读 eth_call）
  function detectWalletRpc(eth) {
    eth = eth || getEth();
    if (!eth || !eth.request) return Promise.resolve({ state: "none" });
    return withTimeout(eth.request({ method: "eth_chainId" }), 4000).then(function (cid) {
      var num = typeof cid === "string" ? parseInt(cid, 16) : Number(cid);
      if (num !== CHAIN_ID) return { state: "wrong_chain", chainId: cid };
      return withTimeout(eth.request({ method: "eth_call", params: [{ to: PROBE_TO, data: PROBE_DATA }, "latest"] }), 5000).then(function (res) {
        return { state: String(res || "").toLowerCase() === PROBE_RES ? "priv" : "other" };
      });
    }).catch(function () { return { state: "unknown" }; });
  }

  function nodeSay(msg, kind) {
    var el = document.getElementById("pw-nsay");
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ""; return; }
    el.hidden = false;
    el.className = "pw-nsay" + (kind ? " " + kind : "");
    el.textContent = msg;
  }

  var GUIDE_TABS = [
    { id: "mm", label: "MetaMask" },
    { id: "okx", label: "OKX" },
    { id: "tp", label: "TP" },
    { id: "bitget", label: "Bitget" },
    { id: "other", label: "其他钱包" }
  ];

  function guideStepsFor(tabId) {
    if (tabId === "mm") return [
      T("退回钱包首页 → 点右下角「⚙ 设置」→「网络」→ 点「Anubis」"),
      T("点「默认 RPC URL」→「添加 RPC URL」，粘贴 https://rpc.ailgns.dev 并保存"),
      T("选中刚添加的 rpc.ailgns.dev 后切回本页，本页会自动检测并变绿确认！")
    ];
    if (tabId === "okx") return [
      T("退回钱包首页 → 点顶部当前网络 → 找到「Anubis」点右侧「编辑 / 节点设置」"),
      T("点「添加自定义节点」，粘贴 https://rpc.ailgns.dev 保存并选中"),
      T("切回本页，本页会自动检测并变绿确认！")
    ];
    if (tabId === "tp") return [
      T("点底部「我的」→「节点设置」→ 选「Anubis」"),
      T("点「添加自定义节点」，粘贴 https://rpc.ailgns.dev 保存并勾选"),
      T("切回本页，本页会自动检测并变绿确认！")
    ];
    if (tabId === "bitget") return [
      T("点「我的」→「网络设置」→ 找到「Anubis」→「RPC 节点」"),
      T("点「添加节点」，粘贴 https://rpc.ailgns.dev 保存并切换"),
      T("切回本页，本页会自动检测并变绿确认！")
    ];
    return [
      T("打开钱包「设置 → 网络 / 节点管理 → Anubis」"),
      T("找到 RPC 地址或「添加自定义节点」，粘贴 https://rpc.ailgns.dev 保存并选中"),
      T("切回本页点下方「我改好了，立即检测」，确认变绿即生效！")
    ];
  }

  function paintWalletNodeUi() {
    var box = document.getElementById("pw-node");
    var ws = document.getElementById("pw-wstat");
    var btn = document.getElementById("pw-rpc-add");
    var gEl = document.getElementById("pw-guide");
    if (!box) return;
    var isPriv = walRpcState === "priv";
    box.className = "pw-node" + (isPriv ? " on" : "");
    if (ws) {
      if (walRpcState === "priv") {
        ws.hidden = false;
        ws.className = "pw-wstat on";
        ws.innerHTML = '<span>✅ ' + T("实测：钱包当前已连本站私人专线（rpc.ailgns.dev）") + '</span><button type="button" class="pw-wchk" id="pw-rpc-chk">' + T("重测") + '</button>';
      } else if (walRpcState === "other") {
        ws.hidden = false;
        ws.className = "pw-wstat warn";
        ws.innerHTML = '<span>🟡 ' + T("实测：钱包当前仍在用官方公共节点（未切到私人专线）") + '</span><button type="button" class="pw-wchk" id="pw-rpc-chk">' + T("重测") + '</button>';
      } else if (walRpcState === "wrong_chain") {
        ws.hidden = false;
        ws.className = "pw-wstat";
        ws.innerHTML = '<span>⚪ ' + T("钱包当前不在 Anubis 链") + '</span><button type="button" class="pw-wchk" id="pw-rpc-chk">' + T("重测") + '</button>';
      } else {
        ws.hidden = true;
      }
    }
    if (btn && !btn.disabled) {
      btn.className = "pw-node-btn" + (isPriv ? " ok" : "");
      btn.textContent = isPriv ? ("✅ " + T("已连本站私人节点")) : (walRpcState === "wrong_chain" ? ("🛰 " + T("切到 Anubis 私人节点")) : ("🛰 " + T("一键切换私人节点")));
    }
    if (gEl) {
      if (!walGuideOpen || isPriv) {
        gEl.hidden = true;
      } else {
        var wk = detectWalletKind(getEth());
        var curTab = walGuideTab || wk.id;
        var steps = guideStepsFor(curTab);
        gEl.hidden = false;
        gEl.innerHTML =
          '<b class="g-hd">⚠️ ' + T("实测钱包后台仍在用官方节点（未自动切换）") + '</b>' +
          '<p>' + A.esc(wk.name) + T(" 出于安全限制，不允许网页直接修改已有 Anubis 网络的节点地址（点击一键会被钱包静默跳过）。按下面 3 步手动改一次，10 秒永久生效：") + '</p>' +
          '<div class="rpcp-gtabs">' + GUIDE_TABS.map(function (tb) {
            return '<button type="button" data-gtab="' + tb.id + '" class="' + (tb.id === curTab ? "on" : "") + '">' + A.esc(T(tb.label)) + '</button>';
          }).join("") + '</div>' +
          '<ol class="rpcp-gol">' + steps.map(function (s) { return '<li>' + A.esc(s) + '</li>'; }).join("") + '</ol>' +
          '<div class="rpcp-gacts">' +
            '<button type="button" class="g-cp" id="pw-g-cp">📋 ' + T("复制节点地址") + '</button>' +
            '<button type="button" class="g-re" id="pw-g-re">🔍 ' + T("我改好了，立即检测") + '</button>' +
          '</div>';
      }
    }
  }

  function refreshWalletRpc(showFeedback) {
    var eth = getEth();
    if (eth && eth.on && walHookedEth !== eth) {
      walHookedEth = eth;
      try { eth.on("chainChanged", function () { if (A.isCurrent(pageId)) refreshWalletRpc(false); }); } catch (e) {}
    }
    return detectWalletRpc(eth).then(function (r) {
      if (!A.isCurrent(pageId)) return r;
      walRpcState = r.state;
      if (r.state === "priv") {
        walGuideOpen = false;
        if (showFeedback) nodeSay("✅ " + T("实测已连上本站私人专线（rpc.ailgns.dev）！开抢交易将直连高速节点。"), "ok");
      } else if (showFeedback) {
        if (r.state === "other") nodeSay("🟡 " + T("实测钱包后台目前仍在用官方节点，请确认在钱包网络设置里已保存并选中 https://rpc.ailgns.dev 后再点检测。"), "warn");
        else if (r.state === "wrong_chain") nodeSay("⚪ " + T("钱包当前不在 Anubis（6714）网络，请先切到 Anubis 链。"), "warn");
        else nodeSay(T("当前浏览器未检测到已连接的钱包。"), "");
      }
      paintWalletNodeUi();
      return r;
    });
  }

  function copyRpc(btn, silent) {
    var done = function () {
      if (!btn) return;
      var o = btn.textContent; btn.textContent = "✅ " + T("已复制节点地址");
      setTimeout(function () { if (btn) btn.textContent = o; }, 2200);
    };
    var fb = function () {
      try {
        var x = document.createElement("textarea"); x.value = PRIV_RPC; x.setAttribute("readonly", "");
        x.style.cssText = "position:fixed;left:-999px;top:0"; document.body.appendChild(x);
        x.select(); x.setSelectionRange(0, 999); var ok = document.execCommand("copy"); document.body.removeChild(x);
        if (ok) done(); else if (!silent) nodeSay(T("请长按复制本站私人节点地址：") + " " + PRIV_RPC, "warn");
      } catch (e) { if (!silent) nodeSay(T("请长按复制本站私人节点地址：") + " " + PRIV_RPC, "warn"); }
    };
    try { navigator.clipboard.writeText(PRIV_RPC).then(done, fb); } catch (e) { fb(); }
  }

  function switchPrivateRpc(btn) {
    var eth = getEth();
    if (!eth || !eth.request) {
      copyRpc(btn);
      walGuideOpen = true;
      nodeSay("🛰 " + T("当前浏览器未检测到钱包插件，已为你复制私人节点地址") + " " + PRIV_RPC + T("，请打开钱包按下方步骤粘贴切换。"), "warn");
      paintWalletNodeUi();
      return;
    }
    if (walRpcState === "priv") {
      refreshWalletRpc(true);
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = T("正在尝试切换并实测…"); }
    nodeSay(T("正在请求钱包添加/切换私人节点，并在完成后自动实测验证…"), "");
    var req = function (payload) {
      var p = (A.wallets && A.wallets.ask) ? A.wallets.ask(eth, payload) : eth.request(payload);
      return withTimeout(p, 15000);
    };
    var pFull = [{ chainId: CHAIN_HEX, chainName: "Anubis", nativeCurrency: { name: "DAI", symbol: "DAI", decimals: 18 }, rpcUrls: [PRIV_RPC], blockExplorerUrls: [EXPLORER_ORIGIN] }];
    var pMin  = [{ chainId: CHAIN_HEX, chainName: "Anubis", nativeCurrency: { name: "DAI", symbol: "DAI", decimals: 18 }, rpcUrls: [PRIV_RPC] }];
    var userCanceled = false;
    req({ method: "wallet_addEthereumChain", params: pFull })
      .catch(function (e1) {
        if (e1 && e1.code === 4001) { userCanceled = true; throw e1; }
        return req({ method: "wallet_addEthereumChain", params: pMin }).catch(function (e2) {
          if (e2 && e2.code === 4001) { userCanceled = true; throw e2; }
          return null; // 钱包拒绝覆盖已有链：继续走下面真实探针核实并展示手动引导
        });
      })
      .then(function () {
        // 若钱包原本不在 Anubis 链且上面只是忽略了添加，顺手切回 Anubis 再探针核实
        var sw = walRpcState === "wrong_chain" ? req({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] }).catch(function () { return null; }) : Promise.resolve();
        // 等 400ms 让钱包完成底层 RPC 切换，再用真实 eth_call 探针核实，绝不虚报成功！
        return sw.then(function () { return new Promise(function (r) { setTimeout(r, 400); }); }).then(function () { return detectWalletRpc(eth); });
      })
      .then(function (probe) {
        if (!A.isCurrent(pageId)) return;
        if (btn) btn.disabled = false;
        walRpcState = probe.state;
        if (probe.state === "priv") {
          walGuideOpen = false;
          nodeSay("✅ " + T("实测切换成功！你的钱包后台现在已直连本站私人专线（rpc.ailgns.dev）。"), "ok");
        } else {
          copyRpc(null, true);
          walGuideOpen = true;
          walGuideTab = detectWalletKind(eth).id;
          nodeSay("📋 " + T("已自动复制节点地址 https://rpc.ailgns.dev，请按下方 3 步手动切换（10 秒搞定）。"), "warn");
        }
        paintWalletNodeUi();
      }, function () {
        if (!A.isCurrent(pageId)) return;
        if (btn) btn.disabled = false;
        if (userCanceled) nodeSay(T("你在钱包里取消了切换节点。"), "");
        paintWalletNodeUi();
      });
  }

  // ---------- 🔥 11:59 LGNS 销毁反垄断拼车（开源极窄 7702 + 新加坡私人节点 + 近 5 日真实链上战况） ----------
  var BURN_FALLBACK_BATTLE = {
    daysCount: 5, totalSlots: 2000, batchWon: 1985, batchSharePct: 99.25,
    soloWon: 15, soloFail: 638, soloWinPct: 2.3, soloFailPct: 97.7,
    latest: { day: 90, date: "2026-12-27", openBlock: 22716940, spanSec: 1, totalSlots: 400, batchWon: 400, soloWon: 0, soloFail: 138, maxSoloFailGwei: 911111, minWinGwei: 1001121, medWinGwei: 1202099, maxWinGwei: 1202099 },
    days: [
      { day: 86, date: "2026-12-23", openBlock: 22371466, spanSec: 2, totalSlots: 400, batchWon: 398, soloWon: 2, soloFail: 82, maxSoloFailGwei: 728889, minWinGwei: 684434, medWinGwei: 778226, maxWinGwei: 852789 },
      { day: 87, date: "2026-12-24", openBlock: 22457835, spanSec: 1, totalSlots: 400, batchWon: 393, soloWon: 7, soloFail: 135, maxSoloFailGwei: 766666, minWinGwei: 3030, medWinGwei: 804688, maxWinGwei: 900000 },
      { day: 88, date: "2026-12-25", openBlock: 22544207, spanSec: 2, totalSlots: 400, batchWon: 397, soloWon: 3, soloFail: 137, maxSoloFailGwei: 776555, minWinGwei: 790000, medWinGwei: 882789, maxWinGwei: 968000 },
      { day: 89, date: "2026-12-26", openBlock: 22630575, spanSec: 2, totalSlots: 400, batchWon: 397, soloWon: 3, soloFail: 146, maxSoloFailGwei: 799822, minWinGwei: 300000, medWinGwei: 966666, maxWinGwei: 1050093 },
      { day: 90, date: "2026-12-27", openBlock: 22716940, spanSec: 1, totalSlots: 400, batchWon: 400, soloWon: 0, soloFail: 138, maxSoloFailGwei: 911111, minWinGwei: 1001121, medWinGwei: 1202099, maxWinGwei: 1202099 }
    ]
  };
  var lgnsPriceUsd = 0.128;

  function curBurnPreset() {
    for (var i = 0; i < BURN_PRESETS.length; i++) if (BURN_PRESETS[i].id === burnPresetId) return BURN_PRESETS[i];
    return BURN_PRESETS[2];
  }
  function burnMaxDepDai() {
    var m = Number(burnPool && burnPool.maxDepositDai);
    return (isFinite(m) && m >= BURN_MIN_DEP_DAI && m <= BURN_MAX_DEP_DAI) ? Math.min(BURN_MAX_DEP_DAI, Math.floor(m)) : BURN_MAX_DEP_DAI;
  }
  function burnMaxDepWei() { return BigInt(burnMaxDepDai()) * 10n ** 18n; }
  function burnRemDepWei() {
    var mx = burnMaxDepWei(), cur = (burnUser && burnUser.poolBal) ? burnUser.poolBal : 0n;
    return mx > cur ? (mx - cur) : 0n;
  }

  function burnSay(msg, kind, tx) {
    burnSayMsg = msg || ""; burnSayKind = kind || ""; burnSayTx = tx || "";
    var el = document.getElementById("pwb-say");
    if (!el) return;
    if (!burnSayMsg) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.className = "pw-say" + (burnSayKind ? " " + burnSayKind : "");
    el.innerHTML = "<span>" + A.esc(burnSayMsg) + "</span>" +
      (burnSayTx ? ' <a class="pw-txa" href="#/scan/tx/' + A.esc(burnSayTx) + '">' + T("查看链上记录") + " →</a>" : "");
  }

  function nextBurnOpenMs(ms) {
    if (burnPool && burnPool.schedule && burnPool.schedule.targetOpenTs) {
      return Number(burnPool.schedule.targetOpenTs) * 1000;
    }
    var bj = ms + BJ_OFF;
    var day0 = Math.floor(bj / 86400000) * 86400000;
    var t1159 = day0 + 43140 * 1000 - BJ_OFF;
    return ms > t1159 + 15000 ? (t1159 + 86400000) : t1159;
  }

  function paintBurnClock() {
    var el = document.getElementById("pwb-clock");
    if (!el) return;
    var ms = nowSync();
    var targetMs = nextBurnOpenMs(ms);
    var left = targetMs - ms;
    var lab = document.getElementById("pwb-clab");
    if (left <= 0 && left >= -15000) {
      el.textContent = T("开闸抢跑中！");
      el.className = "pwb-clock live";
      if (lab) lab.textContent = T("🔥 11:59:00 15 秒窗口已开 · 新加坡私人节点扇出发车中");
      return;
    }
    var p = cdParts(Math.max(0, left));
    el.className = "pwb-clock" + (left <= 60000 ? " hot" : "");
    el.textContent = left < 60000 ? (p.s + "." + p.d + "s") : (p.h + ":" + p.m + ":" + p.s);
    if (lab) {
      var bjDayCur = Math.floor((ms + BJ_OFF) / 86400000);
      var bjDayTgt = Math.floor((targetMs + BJ_OFF) / 86400000);
      var prefix = bjDayTgt > bjDayCur ? T("明日") : T("今日");
      lab.textContent = T("距离下场开闸") + " · " + prefix + " 11:59:00 (UTC+8)";
    }
  }

  function burnQueueMeta() {
    var bp = burnPool;
    var q = (bp && bp.queue) || null;
    var sched = (bp && bp.schedule) || null;
    var maxB = (q && Number(q.maxBatch) > 0) ? Number(q.maxBatch) : 55;
    var unavail = !!(q && q.unavailable);
    var cnt = (q && !unavail && isFinite(Number(q.count))) ? Math.max(0, Math.floor(Number(q.count))) : null;
    var day = (q && Number(q.targetDay) > 0) ? Number(q.targetDay) : ((sched && Number(sched.targetDay) > 0) ? Number(sched.targetDay) : 0);
    var med = (q && q.medianCapGwei) ? fmtGweiWan(q.medianCapGwei) : T("待入队");
    var minTeam = 5;
    var left = cnt === null ? maxB : Math.max(0, maxB - cnt);
    var pct = cnt === null ? 0 : Math.min(100, Math.round((cnt / maxB) * 1000) / 10);
    var tone = "idle", badge = "";
    if (cnt === null) {
      badge = unavail ? ("⏳ " + T("队列同步中…")) : ("⏳ " + T("读取实时人数…"));
    } else if (cnt >= maxB) {
      tone = "full";
      badge = "🔥 " + T("本车已满员");
    } else if (cnt >= minTeam) {
      tone = "ready";
      badge = "✅ " + T("已成团 · 准点自动发车");
    } else if (cnt > 0) {
      tone = "soon";
      badge = "⏳ " + T("还差") + " " + (minTeam - cnt) + " " + T("户即满 5 户成团");
    } else {
      tone = "idle";
      badge = "🚀 " + T("开放入队 · 满 5 户成团");
    }
    var splitNote = "";
    if (cnt !== null && cnt >= minTeam) {
      var perDai = (142.5 / cnt).toFixed(cnt >= 20 ? 2 : 1);
      splitNote = T("按当前") + " " + cnt + " " + T("户满额早退人均约") + " " + perDai + " DAI（" + T("满 50 户低至 2.85 DAI") + "）";
    } else {
      splitNote = T("满 5 户成团发车 · 越多人拼车失败分摊越低（满 50 户约 2.85 DAI）");
    }
    var tabSub = cnt === null
      ? ("11:59 · " + T("400 名额"))
      : (cnt >= maxB ? ("11:59 · " + T("已满") + " " + cnt + "/" + maxB + " " + T("户")) : ("11:59 · " + T("已拼") + " " + cnt + "/" + maxB + " " + T("户")));
    return { cnt: cnt, maxB: maxB, left: left, pct: pct, day: day, med: med, tone: tone, badge: badge, splitNote: splitNote, tabSub: tabSub, minTeam: minTeam };
  }

  function paintBurnQueueOnly() {
    var m = burnQueueMeta();
    var tabSub = document.getElementById("pw-tab-burn-sub");
    if (tabSub) tabSub.textContent = m.tabSub;
    var card = document.getElementById("pwb-qcard");
    if (card) card.className = "pwb-qcard " + m.tone;
    var title = document.getElementById("pwb-qtitle");
    if (title) title.textContent = m.day ? (T("本场实时拼车") + " · Day " + m.day) : T("本场实时拼车");
    var badge = document.getElementById("pwb-qbadge");
    if (badge) badge.textContent = m.badge;
    var num = document.getElementById("pwb-qnum");
    if (num) num.textContent = m.cnt === null ? ("— / " + m.maxB) : (m.cnt + " / " + m.maxB);
    var leftEl = document.getElementById("pwb-qleft");
    if (leftEl) leftEl.textContent = m.cnt === null ? "—" : (m.left + " " + T("席"));
    var fill = document.getElementById("pwb-qfill");
    if (fill) fill.style.transform = "scaleX(" + (m.cnt > 0 ? Math.max(0.03, m.pct / 100) : 0).toFixed(4) + ")";
    var medEl = document.getElementById("pwb-qmed");
    if (medEl) medEl.textContent = m.med;
    var noteEl = document.getElementById("pwb-qnote");
    if (noteEl) noteEl.textContent = m.splitNote;
    var kpiQ = document.getElementById("pwb-kpi-q");
    if (kpiQ) kpiQ.textContent = (m.cnt === null ? "—" : (m.cnt + "/" + m.maxB + " " + T("户"))) + " · " + m.med;
  }

  function fetchBurnPool(silent) {
    var reqAcct = account, q = account ? ("?a=" + encodeURIComponent(account)) : "";
    return fetch("/api/burn-pool" + q, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
      .then(function (j) {
        if (j && j.ok) {
          if (reqAcct !== account) j.myTicket = (burnPool && burnPool.myTicket) || null;   // 这份是换钱包之前问的，排队状态不能用
          burnPool = j;
          if (account && j.poolReady && !(burnUser && burnUser.poolBalOk)) fetchBurnUser();   // 刚打开时合约地址还没到，押金没查成，这里补查
          if (A.isCurrent(pageId)) {
            if (silent && document.getElementById("pwb-qcard")) paintBurnQueueOnly();
            else paintBurnPane();
          }
        }
        return burnPool;
      }).catch(function () {
        if (A.isCurrent(pageId)) {
          if (silent && document.getElementById("pwb-qcard")) paintBurnQueueOnly();
          else paintBurnPane();
        }
        return burnPool;
      });
  }

  function fetchLgnsPrice() {
    return fetch("/api/cnh", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (j && j.prices && Number(j.prices.LGNS) > 0) {
          lgnsPriceUsd = Number(j.prices.LGNS);
          if (A.isCurrent(pageId)) paintBurnPane();
        }
      }).catch(function () {});
  }

  function fetchBurnUser() {
    if (!account) { burnUser = null; return Promise.resolve(null); }
    var reqAcct = account;
    var who = account.slice(2).padStart(64, "0");
    var led = LEDGER.slice(2).padStart(64, "0");
    var poolAddr = (burnPool && burnPool.poolReady && burnPool.poolAddr) ? burnPool.poolAddr : "";
    var list = [
      ["eth_call", [{ to: GATE, data: SEL.stakeOf + who }, "latest"]],
      ["eth_call", [{ to: LGNS, data: SEL.bal + who }, "latest"]],
      ["eth_call", [{ to: LGNS, data: SEL.allow + who + led }, "latest"]],
      ["eth_call", [{ to: GATE, data: SEL.burnEpochOf + who }, "latest"]],
      ["eth_getTransactionCount", [account, "latest"]],
      ["eth_getCode", [account, "latest"]],
      ["eth_call", [{ to: DAI, data: SEL.bal + who }, "latest"]],
      ["eth_call", [{ to: GATE, data: SEL.burnIntervalEpochs }, "latest"]],
      ["eth_call", [{ to: CLOCK, data: SEL.currentEpoch }, "latest"]]
    ];
    if (poolAddr) {
      list.push(["eth_call", [{ to: poolAddr, data: SEL.poolBal + who }, "latest"]]);
      list.push(["eth_call", [{ to: DAI, data: SEL.allow + who + poolAddr.slice(2).padStart(64, "0") }, "latest"]]);
    }
    return A.rpcMany(list).then(function (rs) {
      if (account !== reqAcct) return burnUser;   // 中途换了账户：这份是上一个账户的，不要
      var isU256 = function (x) { return typeof x === "string" && /^0x[0-9a-fA-F]{64}$/.test(x); };
      var balOk = !!(poolAddr && isU256(rs[9])), was = burnUser;
      var codeHex = String(rs[5] || "0x").toLowerCase();
      var burnEpValid = isU256(rs[3]);
      var burnEpBi = burnEpValid ? bi(rs[3]) : null;
      var chainIntBi = isU256(rs[7]) ? bi(rs[7]) : 0n;
      var chainEpBi = isU256(rs[8]) ? bi(rs[8]) : 0n;
      burnUser = {
        stakeLgns: bi(rs[0]),
        lgnsBal: bi(rs[1]),
        lgnsAllow: bi(rs[2]),
        burnEpochValid: burnEpValid,
        burnEpochBi: burnEpBi,
        burnEpoch: burnEpValid ? Number(burnEpBi) : -1,
        burnIntervalEpochs: (chainIntBi >= 1n && chainIntBi <= 520n) ? Number(chainIntBi) : 0,
        chainEpoch: (chainEpBi >= 1n && chainEpBi <= 1000000000n) ? Number(chainEpBi) : 0,
        nonce: Number(bi(rs[4])),
        codeHex: codeHex,
        isCleanEoa: codeHex === "0x" || codeHex === "",
        daiBal: bi(rs[6]),
        poolBal: balOk ? bi(rs[9]) : (was ? was.poolBal : 0n),
        poolBalOk: balOk || !!(was && was.poolBalOk),
        poolDaiAllow: poolAddr ? bi(rs[10]) : 0n
      };
      if (A.isCurrent(pageId)) paintBurnPane();
      return burnUser;
    }, function () { return burnUser; });
  }

  function fmtGweiWan(g) {
    var n = Number(g || 0);
    if (!n) return "—";
    return n >= 10000 ? ((n / 10000).toFixed(1).replace(/\.0$/, "") + T("万 gwei")) : (n.toLocaleString("en-US") + " gwei");
  }

  function buildSignerHref() {
    var p = curBurnPreset();
    var day = (burnPool && burnPool.schedule && burnPool.schedule.targetDay) || "";
    var dl  = (burnPool && burnPool.schedule && burnPool.schedule.targetDeadline) || "";
    var nn  = (burnUser && burnUser.nonce !== undefined) ? String(burnUser.nonce) : "";
    var feeBps = (burnPool && burnPool.schedule && burnPool.schedule.feeBps !== undefined) ? Number(burnPool.schedule.feeBps) : 1000;
    var addr = account ? String(account).toLowerCase() : "";
    return "/burn7702-signer#day=" + encodeURIComponent(String(day)) +
      "&deadline=" + encodeURIComponent(String(dl)) +
      "&nonce=" + encodeURIComponent(nn) +
      "&maxGwei=" + encodeURIComponent(String(p.gweiWan)) +
      "&maxCost=" + encodeURIComponent(String(p.costDai)) +
      "&maxFeeBps=" + encodeURIComponent(String(feeBps)) +
      (addr ? ("&addr=" + encodeURIComponent(addr)) : "");
  }

  function burnResultHtml(myT) {
    var resHead = myT.result.won
      ? ("🎉 " + T("本轮抢中 +1,000 DAI 算力！实扣 ") + myT.result.chargedDai + " DAI")
      : (Number(myT.result.chargedDai || 0) > 0
        ? ("ℹ️ " + T("本轮满额早退均摊 ") + myT.result.chargedDai + " DAI（0% 服务费）：" + A.esc(myT.result.note || ""))
        : ("ℹ️ " + T("本轮未成交（0 扣费）：") + A.esc(myT.result.note || "")));
    return '<div class="pwb-queued ' + (myT.result.won ? "ok" : "") + '"><b>' + resHead + '</b>' +
      '<p>' + (myT.result.execTx ? ('<a href="#/scan/tx/' + A.esc(myT.result.execTx) + '">' + T("查看发车交易") + ' →</a> · ') : "") +
      (myT.result.revokedClean ? ("✅ " + T("已确认还原纯净 EOA")) : ("⚠️ " + T("请点下方按钮复查 EOA 纯净度"))) + '</p></div>';
  }

  function burnRunsHtml(bp) {
    return (bp && bp.recentRuns && bp.recentRuns.length)
      ? '<div class="pwb-runs">' + bp.recentRuns.slice(0, 4).map(function (r) {
          return '<div class="pwb-run"><span>Day ' + Number(r.day) + '</span><span>' + T("中标") + ' <b>' + Number(r.won || 0) + '/' + Number(r.submitted || 0) + '</b></span><span>' + fmtGweiWan(r.gasPriceGwei) + '</span>' +
            (r.execTx ? '<a href="#/scan/tx/' + A.esc(r.execTx) + '">' + T("链上凭证") + ' →</a>' : '<span>' + A.esc(r.note || "") + '</span>') + '</div>';
        }).join("") + '</div>'
      : '<p class="muted pwb-empty-run">' + T("暂无实盘发车记录（首班实测完成后自动公示每一笔发车哈希、中标数与实扣明细）。") + '</p>';
  }

  // 暂停收单的页面：不能存、不能排队，只留「取回押金」「看结果」「检查钱包」
  function paintBurnPaused(box) {
    var sub = document.getElementById("pw-tab-burn-sub");
    if (sub) sub.textContent = T("暂停收单");
    var bp = burnPool, myT = bp && bp.myTicket;
    var known = !!(burnUser && burnUser.poolBalOk), bal = known ? burnUser.poolBal : 0n;
    var mine;
    if (!account) {
      mine = '<p class="pwb-sd">' + T("存过押金的，连上当时那个钱包就能取回。") + '</p>' +
        '<div class="pwb-acts"><button type="button" class="pwb-cta" id="pwb-conn-btn">' + T("连接钱包") + '</button></div>';
    } else if (!known) {
      mine = '<p class="pwb-sd">' + T("正在读取你的押金…") + '</p>';
    } else if (bal > 0n) {
      mine = '<div class="pwb-bal-pill"><span>' + T("可以取回") + ' · ' + A.short(account) + '</span><b>' + f(bal, 2) + ' DAI</b></div>' +
        '<div class="pwb-acts"><button type="button" class="pwb-cta" id="pwb-wd-btn"' + (burnBusy ? " disabled" : "") + '>' + T("全额取回押金") + '</button></div>' +
        '<p class="pwb-subnote">' + T("每天 11:58:15 到 11:59:30（北京时间）不能取，其余时间都可以。") + '</p>';
    } else {
      mine = '<p class="pwb-sd">' + A.short(account) + " · " + T("这个钱包没有押金。存过的话，换成当时那个钱包再看。") + '</p>';
    }
    if (myT && myT.state === "queued") mine += '<p class="pwb-sd">' + T("你排的那一班不会发车，也不扣钱，押金直接取回就行。") + '</p>';
    else if (myT && myT.result) mine += burnResultHtml(myT);
    var html = '<section class="u2d-card pw-card pwb-steps">' +
      '<div class="pwb-prelaunch"><b>' + T("销毁拼车暂停收单") + '</b><p>' + T("我们在优化方案，先不收新押金，也不能排队。恢复时间会写在这一页。") + '</p></div>' +
      '<div class="pwb-step"><div class="pwb-shd"><b>' + T("我的押金") + '</b></div>' + mine + '</div>' +
      '<div class="pwb-step"><div class="pwb-shd"><b>' + T("最近发车") + '</b></div>' + burnRunsHtml(bp) +
        '<p class="pwb-sd">' + T("上过车的钱包，点一下看看有没有恢复成普通钱包。") + '</p>' +
        '<div class="pwb-acts"><button type="button" class="pwb-cta sec" id="pwb-check-eoa">' + T("检查钱包状态") + '</button></div></div>' +
      '<div class="pw-say" id="pwb-say" hidden></div>' +
    '</section>';
    if (box._pz !== html || !box.firstChild) { box._pz = html; box.innerHTML = html; }   // 内容没变就不重画，免得正要点的按钮被换掉
    if (burnSayMsg) burnSay(burnSayMsg, burnSayKind, burnSayTx);
  }

  function paintBurnPane() {
    var box = document.getElementById("pw-pane-burn");
    if (!box) return;
    var bp = burnPool;
    if (BURN_PAUSED || (bp && bp.paused)) { paintBurnPaused(box); return; }
    box._pz = "";
    var sched = (bp && bp.schedule) || null;
    var bt = (bp && bp.battle) || BURN_FALLBACK_BATTLE;
    var lat = bt.latest || BURN_FALLBACK_BATTLE.latest;
    var remSlots = sched ? Number(sched.remainingSlotsToday || 0) : 0;
    var usedPct = Math.max(0, Math.min(100, Math.round(((400 - remSlots) / 400) * 100)));
    var qm = burnQueueMeta();
    var qCount = qm.cnt === null ? 0 : qm.cnt;
    var qMed = qm.med;
    var tabSubEl = document.getElementById("pw-tab-burn-sub");
    if (tabSubEl) tabSubEl.textContent = qm.tabSub;
    var minMarkPct = ((qm.minTeam / qm.maxB) * 100).toFixed(2);
    var poolReady = !!(bp && bp.poolReady && bp.poolAddr && bp.delegateAddr);
    var cd0 = evalBurnCooldown();
    var dispIntEp = cd0.dispIntEp;
    var dispIntDays = dispIntEp * 7;
    var minStake = sched ? bi(sched.minimumStakeLgns) : 20000000000000n;

    // 方案 A 实时性价比 & 双重熔断雷达（fail-closed：仅当 sched 与 profitGuard.canLaunch === true 同时成立时开放入队，提现始终可用）
    var pg = (bp && bp.profitGuard) || null;
    var minProfitLim = pg && pg.minProfitDai ? Number(pg.minProfitDai) : 50;
    var warnProfitLim = pg && pg.warnProfitDai ? Number(pg.warnProfitDai) : 60;
    var maxCapGwei = pg && pg.maxPoolGasGwei ? Number(pg.maxPoolGasGwei) : 1280000;
    var guardCanLaunch = !!(pg && pg.canLaunch === true && sched);
    var guardPaused = !guardCanLaunch;
    var lgns500Usd = (pg && pg.lgns500CostDai !== null && pg.lgns500CostDai !== undefined) ? Number(pg.lgns500CostDai) : (500 * lgnsPriceUsd);
    var daiBenchUsd = (pg && pg.daiChannelCostDai !== null && pg.daiChannelCostDai !== undefined) ? Number(pg.daiChannelCostDai) : 400;
    var estSoloFailDai = (Number(lat.maxSoloFailGwei || 911111) * 165749) / 1e9;
    var radarTone = "mid", radarLead = "", radarDesc = "";
    if (pg) {
      if (guardCanLaunch) {
        var np = Number(pg.estNetProfitDai || 0);
        radarTone = np >= warnProfitLim ? "good" : "mid";
        radarLead = (radarTone === "good" ? ("🟢 " + T("可抢窗口已开 · 预估净省约 ")) : ("🟡 " + T("利润贴近红线 · 仅省约 "))) + np.toFixed(0) + " DAI";
        radarDesc = T("预计出价 ") + fmtGweiWan(pg.plannedBidGwei) + " · 500 LGNS " + T("约") + " " + lgns500Usd.toFixed(0) + " DAI + " + T("Gas/费约") + " " + Number(pg.estGasFeeDai || 0).toFixed(0) + " DAI（" + T("对比 DAI 通道") + " " + daiBenchUsd.toFixed(0) + " DAI，" + T("低于") + " " + minProfitLim + " DAI " + T("自动停枪") + "）";
      } else if (pg.reason === "gas_over_cap") {
        radarTone = "bad";
        radarLead = "🛡️ " + T("自动休眠保护中（0 扣费）· 对手超 200 DAI 封顶");
        radarDesc = T("昨日中标 ") + fmtGweiWan(pg.latMedGwei) + " > " + T("本池 200 DAI 极限 ") + fmtGweiWan(maxCapGwei) + "，" + T("硬抢必败已自动停枪；建议改走 00:00/12:00 DAI 通道或等对手降温后自动开闸");
      } else if (pg.reason === "low_profit") {
        radarTone = "bad";
        radarLead = "🛑 " + T("低利润自动熔断停枪（0 扣费）· 跌破 ") + minProfitLim + " DAI " + T("红线");
        radarDesc = T("当前预估单号净省约 ") + (pg.estNetProfitDai !== null && pg.estNetProfitDai !== undefined ? Number(pg.estNetProfitDai).toFixed(1) : "0.0") + " DAI < " + minProfitLim + " DAI " + T("利润红线，已自动停枪保护本金，建议改走 00:00/12:00 DAI 通道或观望");
      } else {
        radarTone = "mid";
        radarLead = "⚠️ " + T("链上币价校验中 · 暂缓开枪（0 扣费）");
        radarDesc = T("待链上 LGNS 实时深池价格与排期校验通过后自动开放入队");
      }
    } else {
      var feeBpsNow = (sched && sched.feeBps !== undefined) ? Number(sched.feeBps) : 1000;
      var estBatchGasDai = ((Number(lat.medWinGwei || 1202099) * 135000) / 1e9) * (1 + feeBpsNow / 10000);
      var totalEstDai = lgns500Usd + estBatchGasDai;
      var saveDai = Math.max(0, daiBenchUsd - totalEstDai);
      radarTone = Number(lat.medWinGwei || 1202099) * 0.95 > maxCapGwei || saveDai < minProfitLim ? "bad" : "mid";
      radarLead = radarTone === "bad"
        ? ("🛡️ " + T("自动休眠保护中（0 扣费）· 超 200 DAI 封顶或低于 50 DAI 利润线"))
        : ("⚠️ " + T("链上币价校验中 · 暂缓开枪（0 扣费）"));
      radarDesc = T("单钱包最高 200 DAI 封顶（约 ") + fmtGweiWan(maxCapGwei) + "），" + T("对手超价或净省低于 50 DAI 自动停枪 0 扣费");
    }

    var heroCtaText = !account
      ? ("🔗 " + T("连接钱包 · 自查 4 项资格"))
      : (!poolReady ? ("📋 " + T("查看 3 步参与流程与风险说明")) : (guardPaused ? ("🛡️ " + T("查看熔断状态与提现管理")) : ("⚡ " + T("前往第一步 · 存入押金入队"))));
    var heroHintText = !poolReady
      ? T("合约正完成 L2 终审签章 · 当前可先查资格、查行情与下载核验开源签名器")
      : (guardPaused
        ? T("当前处于自动熔断休眠期（0 扣费停枪），已有押金随时可全额秒提，对手降温且利润 ≥ 50 DAI 时自动开闸")
        : (!account ? T("先连钱包核验老质押 ≥ 2 万与每月（28天）周期资格，零私钥上传") : T("钱包已连接 · 单钱包最高 200 DAI 封顶，非锁窗随时可存入与全额秒提")));

    // 4 项资格实测卡片
    var qHtml = "";
    if (!account) {
      qHtml = '<div class="pw-conn"><div class="pw-conn-t"><b>' + T("4 项销毁资格一键自查") + '</b><p class="muted">' +
        (dispIntEp === 4
          ? T("官方 LgnsBurnGate 合约硬性要求：老质押 ≥ 20,000 LGNS、余额 ≥ 500 LGNS、每 28 天（4 个 Epoch / 约 1 个月）限 1 次，空小号无法代抢。")
          : T("官方 LgnsBurnGate 合约硬性要求：老质押 ≥ 20,000 LGNS、余额 ≥ 500 LGNS、每 {0} 天（{1} 个 Epoch）限 1 次，空小号无法代抢。").replace("{0}", String(dispIntDays)).replace("{1}", String(dispIntEp))) +
        '</p></div><button type="button" class="pw-node-btn ghost" id="pwb-conn-btn">' + T("连接钱包自查") + '</button></div>';
    } else {
      var u0 = burnUser;
      var okStake = !!(u0 && u0.stakeLgns >= minStake);
      var okBal   = !!(u0 && u0.lgnsBal >= 500000000000n);
      var epKnown = (cd0.state === "ok" || cd0.state === "cooldown");
      var okEp    = (cd0.state === "ok");
      var nextOpenEpBi = cd0.nextOpenEpBi || 0n;
      var okClean = !!(u0 && u0.isCleanEoa);
      var okLgnsAl = !!(u0 && u0.lgnsAllow >= 500000000000n);
      var epTitle = dispIntEp === 4 ? T("冷却周期 (28天/约1月)") : T("冷却周期 ({0}天)").replace("{0}", String(dispIntDays));
      var epValHtml = !u0 || !epKnown
        ? "…"
        : (okEp ? ("✓ " + T("可参与")) : ("✗ " + T("冷却中 · 下次开放 Epoch {0}").replace("{0}", nextOpenEpBi.toString())));
      qHtml = '<div class="pwb-qgrid">' +
        '<div class="pwb-qi ' + (u0 ? (okStake ? "ok" : "bad") : "") + '"><span>' + T("老质押门槛 ≥ 2万") + '</span><b>' + (u0 ? ((okStake ? "✓ " : "✗ ") + (Number(u0.stakeLgns) / 1e9).toLocaleString("en-US", { maximumFractionDigits: 0 }) + " LGNS") : "…") + '</b></div>' +
        '<div class="pwb-qi ' + (u0 ? (okBal ? "ok" : "bad") : "") + '"><span>' + T("钱包余额 ≥ 500") + '</span><b>' + (u0 ? ((okBal ? "✓ " : "✗ ") + (Number(u0.lgnsBal) / 1e9).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " LGNS") : "…") + '</b></div>' +
        '<div class="pwb-qi ' + (u0 && epKnown ? (okEp ? "ok" : "bad") : "") + '"><span>' + epTitle + '</span><b>' + epValHtml + '</b></div>' +
        '<div class="pwb-qi ' + (u0 ? (okClean ? "ok" : "warn") : "") + '"><span>' + T("EOA 委托纯净度") + '</span><b>' + (u0 ? (okClean ? ("✓ " + T("纯净 EOA")) : ("⚠ " + T("存在 7702 委托"))) : "…") + '</b></div>' +
      '</div>' +
      '<div class="pw-ufoot"><span class="mono pw-addr">' + A.short(account) + (u0 ? (" · Nonce " + u0.nonce + " · " + T("钱包 DAI ") + f(u0.daiBal, 2)) : "") + '</span>' +
      '<div class="pw-links">' +
        (u0 && !okLgnsAl ? '<button type="button" class="pw-wchk" id="pwb-pre-lgns">⚡ ' + T("可选：手动预授 500 LGNS（V2 发车前也会自动 12 gwei 代预授）") + '</button>' : '<span class="pw-lk">✅ ' + T("已预授 500 LGNS") + '</span>') +
        '<button type="button" class="pw-wchk" id="pwb-recheck">🔍 ' + T("重查资格与 EOA") + '</button>' +
      '</div></div>';
    }

    // 5 日每日战报明细行
    var rowsHtml = (bt.days || []).slice().reverse().map(function (d) {
      var att = Number(d.soloWon || 0) + Number(d.soloFail || 0);
      var swp = att > 0 ? ((Number(d.soloWon || 0) / att) * 100).toFixed(1) + "%" : "0.0%";
      return '<tr>' +
        '<td>' + A.esc(d.date) + '</td>' +
        '<td><a class="mono" href="#/scan/block/' + Number(d.openBlock) + '">#' + Number(d.openBlock) + '</a></td>' +
        '<td>' + Number(d.spanSec) + 's</td>' +
        '<td><b>' + Number(d.batchWon) + '</b> / ' + Number(d.soloWon) + '</td>' +
        '<td class="bad-txt">' + Number(d.soloFail) + ' (' + swp + ')</td>' +
        '<td><b>' + fmtGweiWan(d.medWinGwei) + '</b></td>' +
      '</tr>';
    }).join("");

    // 封顶档位按钮（同时告知实耗远低于封顶、余款可提）
    var curPre = curBurnPreset();
    var maxDepDai = burnMaxDepDai();
    var maxDepWei = burnMaxDepWei();
    var curPoolBal = (burnUser && burnUser.poolBal) ? burnUser.poolBal : 0n;
    var remDepWei = burnRemDepWei();
    var preNeedWei = BigInt(curPre.costDai) * 10n ** 18n;
    var gapNeedWei = preNeedWei > curPoolBal ? (preNeedWei - curPoolBal) : 0n;
    if (gapNeedWei > remDepWei) gapNeedWei = remDepWei;
    var capPct = maxDepWei > 0n ? Math.min(100, Number((curPoolBal * 1000n) / maxDepWei) / 10) : 0;
    var atCap = curPoolBal >= maxDepWei;

    var presetHtml = BURN_PRESETS.map(function (p) {
      return '<button type="button" class="pwb-preset' + (p.id === burnPresetId ? " on" : "") + '" data-bpre="' + p.id + '">' +
        '<b>' + T(p.label) + '</b><small>' + A.esc(T(p.sub)) + '</small>' +
        '<em>' + T("实际约扣") + ' ' + p.estMin + '–' + p.estMax + ' DAI</em></button>';
    }).join("");

    var capBarHtml = '<div class="pwb-cap-bar' + (atCap ? " full" : "") + '">' +
      '<div class="pwb-cap-top">' +
        '<b>🛡️ ' + T("单钱包硬封顶：") + maxDepDai + ' DAI</b>' +
        '<span>' + (account ? (T("还可存入 ") + '<b>' + f(remDepWei, 2) + ' DAI</b>') : (T("最高出价约 ") + fmtGweiWan(maxCapGwei) + ' · ' + T("利润低于 ") + minProfitLim + ' DAI ' + T("自动停枪"))) + '</span>' +
      '</div>' +
      '<div class="pwb-cap-prog"><i style="width:' + capPct.toFixed(1) + '%"></i></div>' +
      '<div class="pwb-cap-foot">' +
        '<span>' + T("单钱包押金与单票封顶均严格限制在") + ' ' + maxDepDai + ' DAI ' + T("以内；当前所选") + '「' + T(curPre.label) + '」' + T("实耗预计仅扣约") + ' ' + curPre.estMin + '–' + curPre.estMax + ' DAI，' + T("对手超价或净省跌破") + ' ' + minProfitLim + ' DAI ' + T("自动 0 扣费停枪，余款随时秒提") + '。</span>' +
        (account && poolReady && burnUser
          ? (curPoolBal > maxDepWei
            ? '<span class="pwb-cap-ok">ℹ️ ' + T("当前池内余额高于 200 DAI 封顶，可随时点下方全额提现") + '</span>'
            : (gapNeedWei > 0n
              ? '<button type="button" class="pwb-cap-fill" id="pwb-fill-need" data-need="' + A.esc(fPlain(gapNeedWei)) + '">⚡ ' + T("一键补齐本档") + ' ' + f(gapNeedWei, 2) + ' DAI</button>'
              : '<span class="pwb-cap-ok">✅ ' + T("池内押金已覆盖当前档位，无需多存") + '</span>'))
          : '') +
      '</div>' +
    '</div>';

    var poolBalTxt = burnUser ? (f(burnUser.poolBal, 2) + " / " + maxDepDai + " DAI") : (poolReady ? ("0.00 / " + maxDepDai + " DAI") : T("待部署"));
    var myT = bp && bp.myTicket;
    var ticketStatusHtml = "";
    if (myT && myT.state === "queued") {
      ticketStatusHtml = '<div class="pwb-queued"><b>✅ ' + T("已成功加入第") + " " + myT.targetDay + " " + T("日 11:59 拼车队列！") + '</b>' +
        '<p>' + T("锁定 Nonce:") + " " + myT.nonce + " · " + T("最高 Gas:") + " " + fmtGweiWan(myT.maxGasPriceGwei) + " · " + T("单号成功封顶:") + " " + myT.maxTotalCostDai + " DAI · " + T("含成功 10% 服务费") + '</p>' +
        '<button type="button" class="pw-node-btn ghost" id="pwb-cancel-q">' + T("签名退出本轮队列") + '</button></div>';
    } else if (myT && myT.result) {
      ticketStatusHtml = burnResultHtml(myT);
    }

    var runsHtml = burnRunsHtml(bp);

    var nodePillTxt = privPingMs !== null ? ("🛰 " + T("私人全节点") + " · " + privPingMs + "ms") : ("🛰 " + T("私人全节点测速中…"));
    var nodePillCls = privPingMs !== null ? "pwb-npill ok" : "pwb-npill";
    var prevTa = document.getElementById("pwb-ticket-inp");
    var savedTa = prevTa ? prevTa.value : "";

    box.innerHTML =
      // ① 11:59 Hero 倒计时卡
      '<header class="pwb-hero">' +
        '<div class="pwb-htop">' +
          '<div class="pw-hleft">' +
            '<span class="pwb-hico" aria-hidden="true">🔥</span>' +
            '<div><h2>' + T("11:59 LGNS 销毁拼车 · 失败均摊成本极低") + '</h2><p class="pw-hsub">' + T("满额失败 50 户人均仅约 2.85 DAI（0% 服务费）· 未排上/停枪 0 扣费 · 200 DAI 硬封顶 · 零私钥") + '</p></div>' +
          '</div>' +
          '<div class="pwb-htop-r">' +
            '<span class="' + nodePillCls + '" id="pwb-node-ms">' + nodePillTxt + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="pwb-qcard ' + qm.tone + '" id="pwb-qcard">' +
          '<div class="pwb-qtop">' +
            '<div class="pwb-qtl"><i class="pwb-qdot" aria-hidden="true"></i><span id="pwb-qtitle">' + (qm.day ? (T("本场实时拼车") + " · Day " + qm.day) : T("本场实时拼车")) + '</span></div>' +
            '<span class="pwb-qbadge" id="pwb-qbadge">' + A.esc(qm.badge) + '</span>' +
          '</div>' +
          '<div class="pwb-qmain">' +
            '<div class="pwb-qbig"><span>' + T("本场已拼") + '</span><strong id="pwb-qnum">' + (qm.cnt === null ? ("— / " + qm.maxB) : (qm.cnt + " / " + qm.maxB)) + '</strong><em>' + T("户") + '</em></div>' +
            '<div class="pwb-qmeta">' +
              '<span>' + T("剩余席位") + ' <b id="pwb-qleft">' + (qm.cnt === null ? "—" : (qm.left + " " + T("席"))) + '</b></span>' +
              '<span>' + T("队列中位") + ' <b id="pwb-qmed">' + A.esc(qm.med) + '</b></span>' +
            '</div>' +
          '</div>' +
          '<div class="pwb-qprog" aria-label="' + T("本场拼车进度") + '">' +
            '<i class="pwb-qfill" id="pwb-qfill" style="transform:scaleX(' + (qm.cnt > 0 ? Math.max(0.03, qm.pct / 100) : 0).toFixed(4) + ')"></i>' +
            '<span class="pwb-qmark" style="left:' + minMarkPct + '%" title="' + T("满 5 户成团线") + '"></span>' +
          '</div>' +
          '<div class="pwb-qfoot" id="pwb-qnote">' + A.esc(qm.splitNote) + '</div>' +
        '</div>' +
        '<div class="pwb-cost-hi">' +
          '<div class="pwb-cost-top">' +
            '<b>💚 ' + T("成本写死在链上合约 · 失败均摊，成本极小") + '</b>' +
            '<span class="pwb-cost-tag">' + T("比单冲失败省 98%+") + '</span>' +
          '</div>' +
          '<div class="pwb-cost-grid">' +
            '<div class="pwb-cost-it good">' +
              '<span class="pwb-cost-k">' + T("满额失败 · 全队均摊") + '</span>' +
              '<strong>≈ 2.85 DAI</strong>' +
              '<small>' + T("50 户人均（10 户约 14 DAI · 0% 服务费），单冲失败常白烧 140–200 DAI") + '</small>' +
            '</div>' +
            '<div class="pwb-cost-it good">' +
              '<span class="pwb-cost-k">' + T("停枪 / 跳过 / 尾单") + '</span>' +
              '<strong>' + T("严格 0 扣费") + '</strong>' +
              '<small>' + T("满 5 户成团发车；不足 5 户、对手超封顶或净省跌破 50 DAI 自动停枪，一分不扣、押金随时秒提") + '</small>' +
            '</div>' +
            '<div class="pwb-cost-it main">' +
              '<span class="pwb-cost-k">' + T("仅真抢中才收费") + '</span>' +
              '<strong>' + T("实耗 + 10% 费") + '</strong>' +
              '<small>' + T("严格不超 200 DAI 封顶（125 万 gwei 实测约 188 DAI），余款原地保留") + '</small>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="pwb-cd">' +
          '<div class="pwb-clab" id="pwb-clab">' + T("距离下场开闸 · 11:59:00 (UTC+8)") + '</div>' +
          '<div class="pwb-clock" id="pwb-clock">--:--:--</div>' +
          '<div class="pwb-csub">' + T("每日仅 400 名额（200,000 LGNS = 400,000 DAI 算力）· 单笔固定 500 LGNS · 1–2 秒抢空") + '</div>' +
        '</div>' +
        '<div class="pw-bar-wrap">' +
          '<div class="pw-bar pwb-bar"><i style="transform:scaleX(' + (usedPct / 100).toFixed(4) + ')"></i></div>' +
          '<div class="pwb-kpis">' +
            '<div class="pwb-kpi"><span>' + T("今日剩余名额") + '</span><b>' + remSlots + ' / 400</b></div>' +
            '<div class="pwb-kpi"><span>' + T("单号固定换算力") + '</span><b>500 → 1,000</b></div>' +
            '<div class="pwb-kpi"><span>' + T("昨日中标中位 Gas") + '</span><b>' + fmtGweiWan(lat.medWinGwei) + '</b></div>' +
            '<div class="pwb-kpi pwb-kpi-hi"><span>' + T("本场已拼 / 中位") + '</span><b id="pwb-kpi-q">' + (qm.cnt === null ? "—" : (qCount + "/" + qm.maxB + " " + T("户"))) + ' · ' + qMed + '</b></div>' +
          '</div>' +
        '</div>' +
        '<div class="pwb-hero-cta">' +
          '<button type="button" class="pwb-cta pwb-hero-btn" id="pwb-hero-cta">' + heroCtaText + '</button>' +
          '<p class="pwb-hero-hint">' + heroHintText + '</p>' +
        '</div>' +
      '</header>' +

      // ② 近 5 日真实链上战况 & 真实成功率/失败率对比看板
      '<section class="u2d-card pw-card pwb-battle">' +
        '<div class="pw-sec-h"><b>📊 ' + T("近 5 日真实链上战况 & 成功率 / 失败率透明对比") + '</b><span class="pw-sec-pill">' + T("链上实测 · 绝不美化") + '</span></div>' +
        '<div class="pwb-cmp">' +
          '<div class="pwb-cbox bad">' +
            '<div class="pwb-chd"><b>⚠️ ' + T("散户单号直冲") + '</b><span>' + T("近 5 日实测") + '</span></div>' +
            '<div class="pwb-bigstat bad"><strong>' + bt.soloWinPct + '%</strong><span>' + T("近 5 日实测成功率 · 昨日") + ' ' + (lat.soloWon || 0) + '/400</span></div>' +
            '<div class="pwb-mrow"><span>' + T("历史失败率") + '</span><b class="bad-txt">' + bt.soloFailPct + '%（' + bt.soloFail + ' ' + T("笔白烧 Gas") + '）</b></div>' +
            '<div class="pwb-mrow"><span>' + T("单次失败损失") + '</span><b class="bad-txt">≈ ' + Math.round(estSoloFailDai) + ' DAI（140–200 DAI）</b></div>' +
            '<p class="pwb-cnote">' + T("昨日 11:59:00 首块 1 秒清空，单冲 91.1 万 gwei 仍 0 成交并白烧上百 DAI 手续费。") + '</p>' +
          '</div>' +
          '<div class="pwb-cbox good">' +
            '<div class="pwb-chd"><b>🛡️ ' + T("开源 7702 散户拼车") + '</b><span>30–55 ' + T("户聚合") + '</span></div>' +
            '<div class="pwb-bigstat good"><strong>80%–95%</strong><span>' + T("预估成功率（仅出价领先对手时）") + '</span></div>' +
            '<div class="pwb-mrow"><span>' + T("预期失败率") + '</span><b>' + T("约 5% – 20%（对手超封顶）") + '</b></div>' +
            '<div class="pwb-mrow"><span>' + T("失败 / 满额扣费") + '</span><b class="ok-txt">' + T("满额早退人头均摊约 2.85 DAI（50 户 · 0% 服务费）") + '</b></div>' +
            '<p class="pwb-cnote">' + T("近 5 日全网 99.25% 名额由批量 7702 拿走；V2 三阶段超低气耗将单户实耗压至 ~13.0 万 gas，200 DAI 封顶稳压 125–128 万 gwei，成功按实耗 Gas + 10% 服务费结账（绝不超签名封顶），满额早退 50 户人均仅约 2.85 DAI（相比单冲失败亏 140–200 DAI 省 98%+），未执行尾单 0 扣费。") + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="pwb-radar ' + radarTone + '"><strong>' + radarLead + '</strong><span>' + radarDesc + '</span></div>' +
        '<details class="pwb-hist">' +
          '<summary>' + T("展开查看近 5 日 11:59 每日链上真实区块与 Gas 明细") + '</summary>' +
          '<div class="pwb-tblw"><table class="pwb-tbl"><thead><tr><th>' + T("日期") + '</th><th>' + T("开闸块") + '</th><th>' + T("清空") + '</th><th>' + T("批扫/单冲") + '</th><th>' + T("单冲失败(胜率)") + '</th><th>' + T("中标中位 Gas") + '</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div>' +
        '</details>' +
      '</section>' +

      // 资格 4 项一键自查
      '<section class="u2d-card pw-card" id="pwb-qual-sec">' + qHtml + '</section>' +

      // ③ 极度清晰的「第一步、第二步、第三步」操作流
      '<section class="u2d-card pw-card pwb-steps" id="pwb-steps-sec">' +
        (!poolReady ? '<div class="pwb-prelaunch"><b>⏳ ' + T("拼车池合约正完成 L2 最终安全签章与主网部署") + '</b><p>' + T("合约已通过 Anubis 主网 eth_simulateV1 120 万 gwei 全量攻防验证；部署上线后本页将立即开放押金存入与 11:59 自动发车，目前可先用上方看板查行情、查资格、下载核验开源离线签名器。") + '</p></div>' : '') +
        (poolReady && guardPaused ? '<div class="pwb-guard-box"><b>' + A.esc(radarLead) + '</b><p>' + A.esc(radarDesc) + '</p><p class="muted">' + T("本池采用严格利润风控：仅在真能抢中且单号净省 ≥ ") + minProfitLim + T(" DAI 时才自动开闸收单发车；休眠期间不浪费一分 Gas，已有池内押金随时可一键全额提现。") + '</p></div>' : '') +

        '<div class="pwb-step">' +
          '<div class="pwb-shd"><span class="pwb-snum">' + T("第一步") + '</span><b>' + T("充入可随时秒提的 DAI Gas 押金，并选定个人封顶红线") + '</b></div>' +
          '<p class="pwb-sd">' + T("押金存于开源不可升级 V2 超低气耗拼车合约中：11:58:30 先以 12 gwei 自动验签并预授 500 LGNS，11:59:00 仅发 36 字节超轻交易把单户实耗压至 ~13.0 万 gas（200 DAI 封顶稳压 125–128 万 gwei）；仅成功抢中 +1,000 DAI 算力时按实耗 Gas + 10% 服务费结账（严格不超过封顶，余款原地保留随时可提）；满额早退 50 户人均仅约 2.85 DAI（0% 服务费）；未执行尾单 0 扣费；除每日 11:58:15–11:59:30 锁窗外随时全额秒提。") + '</p>' +
          '<div class="pwb-presets">' + presetHtml + '</div>' +
          capBarHtml +
          '<div class="pwb-dep-row">' +
            '<div class="pwb-bal-pill"><span>' + T("池内可提押金") + ' · ' + T("上限") + ' ' + maxDepDai + ' DAI</span><b>' + poolBalTxt + '</b></div>' +
            '<div class="u2d-box pw-inp-box pwb-dinp"><input id="pwb-dep-amt" type="text" inputmode="decimal" autocomplete="off" value="' + A.esc(burnDepStr) + '" placeholder="' + T("最高可存 ") + maxDepDai + '"><span class="pw-unit">DAI</span></div>' +
          '</div>' +
          '<div class="pwb-acts">' +
            '<button type="button" class="pwb-cta' + ((poolReady && !atCap) ? '' : ' wait') + '" id="pwb-dep-btn"' + (poolReady && !atCap && !burnBusy ? '' : ' disabled') + '>🔓 ' + (!poolReady ? T("合约待部署 · 部署后开启存入") : (atCap ? (T("已达单钱包 ") + maxDepDai + T(" DAI 最高限额（无需继续存入）")) : (T("存入 DAI 押金（单钱包最高 ") + maxDepDai + T(" DAI · 非锁窗随时可提）")))) + '</button>' +
            (poolReady && burnUser && burnUser.poolBal > 0n ? '<button type="button" class="pw-node-btn ghost" id="pwb-wd-btn">💸 ' + T("一键全额提现押金") + '</button>' : '') +
          '</div>' +
        '</div>' +

        '<div class="pwb-step">' +
          '<div class="pwb-shd"><span class="pwb-snum">' + T("第二步") + '</span><b>' + T("打开独立断网签名页生成「不含私钥的授权码」入队") + '</b></div>' +
          '<div class="pwb-auto-pill">🛡️ ' + T("安全铁律：本网页绝不索要私钥、绝不放私钥输入框！请到独立物理断网页开飞行模式签名（不熟悉的新手建议改走 00:00/12:00 DAI 通道，0 私钥且 Gas 仅约 1.38 DAI）。") + '</div>' +
          '<ol class="pwb-mini3">' +
            '<li><b>' + T("点下方紫色按钮打开独立断网签名页：") + '</b>' + T("本场次（") + (sched && sched.targetDay ? (T("第 ") + sched.targetDay + T(" 场")) : "11:59") + T("）、封顶 ") + curPre.costDai + T(" DAI 与钱包序号已全部自动填好，1 个字不用手填（页面物理禁网零发包）。") + '</li>' +
            '<li><b>' + T("开飞行模式断网 → 贴私钥生成并复制：") + '</b>' + T("进入签名页后先下拉手机开启「飞行模式」，再粘贴私钥点生成（生成瞬间自动销毁私钥），复制不含私钥的授权码。") + '</li>' +
            '<li><b>' + T("关飞行模式回本页粘贴入队：") + '</b>' + T("恢复网络回到本页，点下方「一键粘贴授权码」并提交即可，其余 11:59 自动发车与自动解绑全部由系统完成。") + '</li>' +
          '</ol>' +
          '<div class="pwb-acts">' +
            '<a class="pwb-cta pwb-cta-link" id="pwb-open-signer" href="' + A.esc(buildSignerHref()) + '" target="_blank" rel="noopener">🔐 ' + T("一键打开独立断网签名页（参数已自动填好 · 物理禁网）") + '</a>' +
          '</div>' +
          ticketStatusHtml +
          '<div class="pwb-ta-hd"><span>' + T("粘贴不含私钥的授权码入队") + '</span><button type="button" class="pwb-paste-btn" id="pwb-paste-ticket">📋 ' + T("一键粘贴授权码") + '</button></div>' +
          '<textarea id="pwb-ticket-inp" class="pwb-ta" rows="3" spellcheck="false" placeholder="' + T("在此粘贴独立断网签名页复制出来的授权码（不含任何私钥；误贴私钥将被浏览器本地立即拦截）") + '">' + A.esc(savedTa) + '</textarea>' +
          '<button type="button" class="pwb-cta' + ((poolReady && !guardPaused) ? '' : ' wait') + '" id="pwb-submit-ticket"' + (poolReady && !guardPaused && !burnBusy ? '' : ' disabled') + '>' + (!poolReady ? ('✅ ' + T("合约待部署 · 部署后开启入队")) : (guardPaused ? ('🛡️ ' + T("当前处于自动熔断休眠期 · 暂不收单（0 扣费）")) : ('✅ ' + T("核验授权码并加入 11:59 车队")))) + '</button>' +
          '<details class="pwb-geek"><summary>🛠️ ' + T("电脑端下载单文件离线版 / 复制一键参数码 / 查看合约（可选）") + '</summary>' +
            '<div class="pwb-acts">' +
              '<button type="button" class="pw-node-btn ghost" id="pwb-copy-params">📋 ' + T("复制一键参数码（离线文件专用）") + '</button>' +
              '<a class="pw-node-btn ghost" id="pwb-dl-signer" href="/burn7702-signer.html" download="ailgns-7702-offline-signer.html">💾 ' + T("电脑端下载单文件离线版 (.html)") + '</a>' +
            '</div>' +
            '<div class="pwb-meta-bar">' +
              (poolReady
                ? ('<span>Pool: <a class="mono" href="#/scan/address/' + A.esc(bp.poolAddr) + '">' + A.short(bp.poolAddr) + '</a> · Delegate: <a class="mono" href="#/scan/address/' + A.esc(bp.delegateAddr) + '">' + A.short(bp.delegateAddr) + '</a></span>')
                : ('<span>' + T("合约源码已开源：contracts/AilgnsBurn7702PoolV2.sol（零存储 · 不可升级 · 无转币函数）") + '</span>')) +
              '<span class="mono">Signer SHA256: ' + A.esc((bp && bp.signerSha256 ? bp.signerSha256 : "ec5bb68c3a262cd4").slice(0, 16)) + '…</span>' +
            '</div>' +
          '</details>' +
        '</div>' +

        '<div class="pwb-step">' +
          '<div class="pwb-shd"><span class="pwb-snum">' + T("第三步") + '</span><b>' + T("11:59:00 新加坡私人全节点发车、强制解绑与链上自查") + '</b></div>' +
          '<p class="pwb-sd">' + T("开闸瞬间新加坡本地全节点（GETH_RPC_TXFEECAP=0）监听 newHeads 并联合 4 个官方节点并发扇出发车；确认发车终态或过 15 秒窗口后自动广播解绑授权。发车完成后请点下方按钮链上实测确认钱包已恢复纯净 EOA。") + '</p>' +
          runsHtml +
          '<div class="pwb-acts">' +
            '<button type="button" class="pwb-cta sec" id="pwb-check-eoa">🔍 ' + T("一键检查钱包状态") + '</button>' +
          '</div>' +
          '<p class="pwb-subnote">' + T("点击后将实时查询链上 eth_getCode == 0x，确认钱包已 100% 还原纯净普通 EOA，无 7702 委托残留。") + '</p>' +
        '</div>' +
        '<div class="pw-say" id="pwb-say" hidden></div>' +
      '</section>' +

      // ④ ⚠️ 醒目常显：风险披露、真实成功率与失败率说明书（浅金底，默认完全展开，绝不折叠！）
      '<section class="u2d-card pw-card pwb-risk">' +
        '<div class="pwb-rhd"><b>⚠️ ' + T("风险披露与真实成功率 / 失败率说明（参与前必读）") + '</b></div>' +
        '<ol class="pwb-rlist">' +
          '<li><b>' + T("真实成功率、失败率与费率透明（绝不承诺包中）：") + '</b>' + T("近 5 日链上实测显示，散户单号直冲成功率仅 2.3%（昨日 0.0%）、失败率 97.7%，且单次失败常白烧 140–200 DAI。加入 30–55 户 V2 超低气耗 7702 拼车团后，出价领先对手时首块预期成功率约 80%–95%，成功按实耗 Gas 加收 10% 平台服务费（严格不超签名封顶，单户实耗约 13.0 万 gas）；若对手出价压过我方封顶（失败率约 5%–20%，极端内卷期更高）触发满额早退，合约将在开闸后以 12 gwei 无许可确定性结算按全队人数均摊极低早退 Gas（50 户每人约 2.85 DAI、10 户约 14 DAI，合约单户硬顶 25,000 gas × 发车气价，0% 服务费），未执行尾单与预检跳过单严格 0 扣费，余款 100% 保留可提。") + '</li>' +
          '<li><b>' + T("V2 超低气耗 200 DAI 封顶 + 低利润双重自动停枪保护：") + '</b>' + T("单钱包押金与单票封顶均严格控制在 200 DAI 以内，凭借 V2 三阶段超低气耗架构，10% 费率下合约最高可稳压约 128 万 gwei（主网 50 户满车 125 万 gwei 实测仅扣 187.97 DAI）；一旦对手中标气价超出本池封顶极限，或链上实时测算单号净省（对比 DAI 通道）跌破 50 DAI（40–60 DAI 红线），网站入队与新加坡发车引擎将同步自动休眠停枪（0 扣费），绝不盲目硬卷帮矿工打工。") + '</li>' +
          '<li><b>' + T("签完授权后至确认 7702 解绑归零前切勿动该钱包或转走 500 LGNS：") + '</b>' + T("期间若发其他交易导致 Nonce 变动，发车引擎会在 T-30s 自动跳过（0 扣费），或在解绑前令预签解绑 Nonce 失效；请务必等发车结算并确认解绑归零后（通常 11:59:10 前，极端拥堵不超过 11:59+122 秒）再操作钱包。若通过预检后临阵转走 500 LGNS 或撤质押导致链上违约，合约将拦截并仅实扣该户产生的极低废气报销中继（0% 服务费），防止恶意刷干中继钱包。") + '</li>' +
          '<li><b>' + T("全站永不索要私钥红线与新手慎用提醒：") + '</b>' + T("本站主网页与服务器永不索要私钥、绝不放置私钥输入框。仅支持在独立开源断网签名页（/burn7702-signer，内置 CSP connect-src 'none' 物理禁网，电脑端也可下载单文件离线保存）开启飞行模式/断网后本地生成不含私钥的授权码并粘贴入队；不熟悉离线签名流程或对资产安全有顾虑的新手，切勿勉强参与，直接改走 00:00 / 12:00 DAI 抢算力通道（纯钱包弹窗、0 私钥、Gas 仅约 1.38 DAI）即可。") + '</li>' +
          '<li><b>' + T("EIP-7702 委托持续性与链上复查责任：") + '</b>' + T("EIP-7702 委托在链上具有持续性。本白名单合约仅含 prepApprove500 / burn500Fast 两个销毁专用函数（且仅限不可升级 V2 主池调用）、零存储、限定 15 秒窗口且无任何转币能力，发车引擎目标在确认终态后约 2–5 秒自动广播您的 nonce+1 解绑签名；但受链上拥堵或 Nonce 异常影响不能做绝对瞬时保证，请发车后务必点击上方「一键核验 EOA 纯净度」确认 eth_getCode == 0x。") + '</li>' +
          '<li><b>' + T("75 秒发车锁窗与提现保障：") + '</b>' + T("每日 11:57:30 截单锁队列；合约仅在官方 Clock 判定的 11:58:15–11:59:30 共 75 秒暂停提现以防发车竞态（发车后若尚未完成 12 gwei 无许可确定性结算，锁窗最长延至 11:59+120 秒，结算完成即刻解锁、超 120 秒无条件自动零扣费解锁），其余时间任何管理员均无法冻结、延期或转移您的 DAI 押金，并支持 withdrawTo 提取至任意指定安全地址。") + '</li>' +
        '</ol>' +
      '</section>';

    paintBurnClock();
    if (burnSayMsg) burnSay(burnSayMsg, burnSayKind, burnSayTx);
  }

  function doPreApproveLgns() {
    if (burnBusy) return;
    burnBusy = true; burnSay(T("正在发起 12 gwei 精准授权 500 LGNS 给官方 PowerLedger（抢中可省约 $55 Gas）…"), "");
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      return K().send(LGNS, SEL.approve + u(LEDGER) + u(500000000000n), function (m) { burnSay(m, ""); }, T("提前授权 500 LGNS 给官方 PowerLedger"));
    }).then(function (h) {
      burnBusy = false;
      burnSay("✅ " + T("已完成 500 LGNS 提前授权！明日抢中可节省约 46,000 Gas（约 $55 DAI）。"), "ok", h || "");
      fetchBurnUser();
    }).catch(function (e) {
      burnBusy = false;
      burnSay(K().niceError(e), "bad");
    });
  }

  // 严格十进制定点金额解析（拒绝 1,50 等歧义逗号、科学计数法、负号及超 18 位小数）
  function parseStrictDaiWei(raw) {
    var s = String(raw == null ? "" : raw).trim();
    if (!s) return null;
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,18})?$/.test(s)) return null;
    var clean = s.replace(/,/g, "");
    var parts = clean.split(".");
    var whole = parts[0];
    var frac = (parts[1] || "").padEnd(18, "0");
    try { return BigInt(whole) * 10n ** 18n + BigInt(frac); } catch (e) { return null; }
  }

  function weiToExactDec(weiVal) {
    var w = 0n;
    try { w = BigInt(weiVal || 0); } catch (e) { return "0"; }
    if (w <= 0n) return "0";
    var whole = w / (10n ** 18n);
    var frac = (w % (10n ** 18n)).toString().padStart(18, "0").replace(/0+$/, "");
    return frac ? (whole.toString() + "." + frac) : whole.toString();
  }

  function validIntRange(v, minV, maxV) {
    return typeof v === "number" && Number.isSafeInteger(v) && v >= minV && v <= maxV;
  }

  // 统一三态冷却评估（ok / cooldown / unknown）：展示卡、存押金、打开签名页共用同一口径；提现、撤单与残留 7702 解绑不受此限
  function evalBurnCooldown() {
    var sched = burnPool && burnPool.schedule ? burnPool.schedule : null;
    var schedInt = sched && validIntRange(sched.burnIntervalEpochs, 1, 520) ? sched.burnIntervalEpochs : 0;
    var userInt = burnUser && validIntRange(burnUser.burnIntervalEpochs, 1, 520) ? burnUser.burnIntervalEpochs : 0;
    var intConflict = !!(schedInt && userInt && schedInt !== userInt);
    var liveIntEp = intConflict ? 0 : (schedInt || userInt || 0);
    var dispIntEp = intConflict ? Math.max(schedInt, userInt) : (liveIntEp || 4);
    if (intConflict) {
      return { state: "unknown", conflict: true, dispIntEp: dispIntEp, nextOpenEpBi: 0n, err: T("链上冷却参数正在同步，请稍候重试") };
    }
    if (!burnUser || !burnUser.burnEpochValid || typeof burnUser.burnEpochBi !== "bigint") {
      return { state: "unknown", conflict: false, dispIntEp: dispIntEp, nextOpenEpBi: 0n, err: T("正在读取链上销毁冷却资格，请稍候重试") };
    }
    var burnEpBi = burnUser.burnEpochBi;
    if (burnEpBi === 0n) {
      return { state: "ok", conflict: false, dispIntEp: dispIntEp, burnEpBi: 0n, nextOpenEpBi: 0n, err: "" };
    }
    var schedTargetEp = sched && validIntRange(sched.targetEpoch, 1, Number.MAX_SAFE_INTEGER) ? sched.targetEpoch : 0;
    if (!schedTargetEp || !liveIntEp) {
      return { state: "unknown", conflict: false, dispIntEp: dispIntEp, burnEpBi: burnEpBi, nextOpenEpBi: 0n, err: T("正在同步当前场次冷却参数，请稍候重试") };
    }
    var nextEp = burnEpBi + BigInt(liveIntEp);
    if (BigInt(schedTargetEp) < nextEp) {
      var days = liveIntEp * 7;
      var msg = liveIntEp === 4
        ? T("该钱包冷却期未满（上次销毁于 Epoch {0}，官方每 28 天/约 1 个月限 1 次，下次开放于 Epoch {1}）").replace("{0}", burnEpBi.toString()).replace("{1}", nextEp.toString())
        : T("该钱包冷却期未满（上次销毁于 Epoch {0}，官方每 {1} 天限 1 次，下次开放于 Epoch {2}）").replace("{0}", burnEpBi.toString()).replace("{1}", String(days)).replace("{2}", nextEp.toString());
      return { state: "cooldown", conflict: false, dispIntEp: liveIntEp, burnEpBi: burnEpBi, nextOpenEpBi: nextEp, err: msg };
    }
    return { state: "ok", conflict: false, dispIntEp: liveIntEp, burnEpBi: burnEpBi, nextOpenEpBi: nextEp, err: "" };
  }

  function doPoolDeposit() {
    if (burnBusy || !burnPool || !burnPool.poolReady) return;
    if (BURN_PAUSED || burnPool.paused) { burnSay(T("销毁拼车暂停收单中，暂时不能排队；已存的押金可以随时全额取回"), "bad"); return; }
    var cd = evalBurnCooldown();
    if (cd.state !== "ok") {
      if (cd.state === "unknown") { fetchBurnPool(); fetchBurnUser(); }
      burnSay((cd.state === "cooldown" ? "❌ " : "⏳ ") + cd.err, cd.state === "cooldown" ? "bad" : "");
      return;
    }
    var amtWei = parseStrictDaiWei(burnDepStr);
    var maxDepDai = burnMaxDepDai();
    var maxDepWei = burnMaxDepWei();
    var minDepWei = BigInt(BURN_MIN_DEP_DAI) * 10n ** 18n;
    if (amtWei === null || amtWei <= 0n) { burnSay(T("请输入有效的 DAI 数字金额（支持小数点，禁用逗号小数，单钱包最高 ") + maxDepDai + " DAI）", "bad"); return; }
    if (amtWei > maxDepWei) { burnSay(T("单钱包最高押金限额为 ") + maxDepDai + T(" DAI（每号每月/28天仅限烧 1 次，严禁无限多存）"), "bad"); return; }
    burnBusy = true; burnSay(T("正在核验链上池内余额并准备存入 DAI 押金…"), "");
    var poolAddr = burnPool.poolAddr;
    var checkPoolLimit = function (curA) {
      return A.rpcMany([["eth_call", [{ to: poolAddr, data: SEL.poolBal + curA.slice(2).padStart(64, "0") }, "latest"]]]).then(function (rs) {
        if (!rs || typeof rs[0] !== "string" || !/^0x[0-9a-fA-F]+$/.test(rs[0])) {
          throw new Error(T("链上池内余额读取失败，请稍后重试"));
        }
        var livePoolBal = bi(rs[0]);
        var remWei = maxDepWei > livePoolBal ? (maxDepWei - livePoolBal) : 0n;
        if (livePoolBal + amtWei > maxDepWei) {
          throw new Error(T("超出单钱包最高押金限额 ") + maxDepDai + T(" DAI（当前池内已有 ") + f(livePoolBal, 2) + T(" DAI，最多还可存入 ") + f(remWei, 2) + " DAI）");
        }
        if (livePoolBal + amtWei < minDepWei) {
          throw new Error(T("存入后池内押金总额需满 ") + BURN_MIN_DEP_DAI + T(" DAI 起步（建议按所选档位存足封顶额）"));
        }
      });
    };
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var curA = String(K().account() || "").toLowerCase();
      if (curA && curA !== account) setAcct(curA);
      // 链上实时重读池内已有押金，若触发第 1 步 approve 则确认后再次复核防并发多存超 500 DAI
      return checkPoolLimit(curA).then(function () {
        return K().allowance(DAI, curA, poolAddr).then(function (al) {
          if (al >= amtWei) return;
          burnSay(T("第 1/2 步：授权拼车池合约转入 DAI 押金…"), "");
          return K().send(DAI, SEL.approve + u(poolAddr) + u(amtWei), function (m) { burnSay(m, ""); }, T("授权 DAI 给拼车池合约"))
            .then(function () { return checkPoolLimit(curA); });
        });
      });
    }).then(function () {
      burnSay(T("第 2/2 步：确认存入 DAI 押金（非 75 秒锁窗随时可全额提现）…"), "");
      return K().send(poolAddr, SEL.poolDeposit + u(amtWei), function (m) { burnSay(m, ""); }, T("存入 DAI 押金至拼车池"));
    }).then(function (h) {
      burnBusy = false;
      burnSay("🎉 " + T("DAI 押金已安全存入拼车池！请继续第二步打开独立断网签名页，开飞行模式生成不含私钥的授权码后粘贴入队。"), "ok", h || "");
      fetchBurnUser();
      fetchBurnPool();
    }).catch(function (e) {
      burnBusy = false;
      burnSay(K().niceError(e), "bad");
      paintBurnPane();
    });
  }

  function doPoolWithdraw() {
    if (burnBusy || !burnPool || !burnPool.poolReady || !burnUser || burnUser.poolBal <= 0n) return;
    burnBusy = true; burnSay(T("正在发起全额提现 DAI 押金…"), "");
    var amt = burnUser.poolBal;
    var poolAddr = burnPool.poolAddr;
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var curA = String(K().account() || "").toLowerCase();
      if (curA && curA !== account) { setAcct(curA); throw new Error(T("钱包里现在是另一个账户，已经换成它了。看清楚押金再点一次。")); }   // 页面记着旧钱包、手机里已经换了：不拿旧钱包的数去取
      return K().send(poolAddr, SEL.poolWithdraw + u(amt), function (m) { burnSay(m, ""); }, T("从拼车池全额提现 DAI 押金"));
    }).then(function (h) {
      burnBusy = false;
      burnSay("✅ " + T("已全额提现") + " " + f(amt, 2) + " DAI " + T("回您的钱包！"), "ok", h || "");
      fetchBurnUser();
      fetchBurnPool();
    }).catch(function (e) {
      burnBusy = false;
      burnSay(K().niceError(e), "bad");
      paintBurnPane();
    });
  }

  function doSubmitTicket() {
    if (burnBusy || !burnPool || !burnPool.poolReady) return;
    if (BURN_PAUSED || burnPool.paused) { burnSay(T("销毁拼车暂停收单中，暂时不能排队；已存的押金可以随时全额取回"), "bad"); return; }
    var ta = document.getElementById("pwb-ticket-inp");
    var raw = ta ? ta.value.trim() : "";
    if (!raw) { burnSay(T("请先在离线签名器生成授权票据 JSON 后粘贴到上方输入框"), "bad"); return; }
    // 本地前端先做第一道防误贴私钥拦截！
    if (/^\s*(0x)?[0-9a-fA-F]{64}\s*$/.test(raw) || /"(?:privateKey|privKey|mnemonic|seedPhrase|secretKey)"\s*:/i.test(raw)) {
      burnSay("🛑 " + T("安全拦截：检测到您可能误粘贴了私钥或助记词！已立即在浏览器本地拦截，未发送到网络。请仅粘贴离线签名器生成的 JSON 授权票据！"), "bad");
      if (ta) ta.value = "";
      return;
    }
    var obj;
    try { obj = JSON.parse(raw); } catch (e) { burnSay(T("授权票据 JSON 格式有误，请完整复制离线签名器输出内容"), "bad"); return; }
    burnBusy = true; burnSay(T("正在服务端进行三重密码学验签与链上资格核验…"), "");
    fetch("/api/burn-pool", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "submit", ticket: obj })
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        burnBusy = false;
        if (!res.ok || !res.j || !res.j.ok) {
          var errMsg = (res.j && res.j.error) ? T(res.j.error) : T("入队校验失败");
          if (res.j && res.j.code === "COOLDOWN_ACTIVE" && res.j.burnEpoch && res.j.nextOpenEpoch) {
            var rInt = validIntRange(res.j.burnIntervalEpochs, 1, 520) ? res.j.burnIntervalEpochs : 4;
            errMsg = rInt === 4
              ? T("该钱包冷却期未满（上次销毁于 Epoch {0}，官方每 28 天/约 1 个月限 1 次，下次开放于 Epoch {1}）").replace("{0}", String(res.j.burnEpoch)).replace("{1}", String(res.j.nextOpenEpoch))
              : T("该钱包冷却期未满（上次销毁于 Epoch {0}，官方每 {1} 天限 1 次，下次开放于 Epoch {2}）").replace("{0}", String(res.j.burnEpoch)).replace("{1}", String(rInt * 7)).replace("{2}", String(res.j.nextOpenEpoch));
          }
          burnSay("❌ " + errMsg, "bad");
          return;
        }
        if (ta) ta.value = "";
        burnSay("🎉 " + T("三重验签通过！您已加入第") + " " + res.j.targetDay + " " + T("日 11:59 车队（当前共") + " " + res.j.queueCount + " " + T("户）。切记 11:59:05 前勿用该钱包发其他交易！"), "ok");
        fetchBurnPool();
      }).catch(function (e) {
        burnBusy = false;
        burnSay(T("网络请求失败：") + String((e && e.message) || e), "bad");
      });
  }

  function doCancelTicket() {
    if (burnBusy || !account || !burnPool || !burnPool.myTicket) return;
    var day = burnPool.myTicket.targetDay;
    var nonceTag = String(burnPool.myTicket.intentNonce || "0");
    var msg = "AiLGNS 退出 11:59 销毁拼车队列\n地址：" + account + "\n交易日：" + day + "\n票据号：" + nonceTag;
    burnBusy = true; burnSay(T("请在钱包签名确认退出本轮拼车队列…"), "");
    var eth = getEth();
    if (!eth || !eth.request) { burnBusy = false; burnSay(T("未检测到钱包"), "bad"); return; }
    var hexMsg = "0x" + Array.prototype.map.call(new TextEncoder().encode(msg), function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    A.wallets.ask(eth, { method: "personal_sign", params: [hexMsg, account] }).then(function (sig) {
      return fetch("/api/burn-pool", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "cancel", user: account, targetDay: day, sig: String(sig) })
      }).then(function (r) { return r.json(); });
    }).then(function (j) {
      burnBusy = false;
      if (j && j.ok) {
        burnSay("✅ " + T("已退出本轮 11:59 拼车队列，您的 DAI 押金随时可在第一步一键提现。"), "ok");
        fetchBurnPool();
      } else {
        burnSay("❌ " + ((j && j.error) || T("退出失败")), "bad");
      }
    }).catch(function (e) {
      burnBusy = false;
      burnSay(K().niceError(e), "bad");
    });
  }

  function doCheckEoaClean() {
    if (!account) {
      burnSay(T("请先连接钱包再核验 EOA 纯净度"), "bad");
      return;
    }
    burnSay(T("正在查询链上 eth_getCode 核验钱包纯净度…"), "");
    fetchBurnUser().then(function (u0) {
      if (!u0) { burnSay(T("链上查询失败，请稍后重试"), "bad"); return; }
      if (u0.isCleanEoa) {
        burnSay("✅ " + T("链上实测通过：") + A.short(account) + " " + T("的 eth_getCode == 0x，当前为 100% 纯净普通 EOA，无任何 7702 委托残留！"), "ok");
      } else {
        burnSay("⚠️ " + T("链上实测：该地址当前存在合约代码/7702 委托（") + u0.codeHex.slice(0, 18) + "…），" + T("若已过 11:59:15 仍未自动解绑，请联系客服或在离线签名器重签最新 Nonce 的归零解绑授权！"), "bad");
      }
    });
  }

  function copyBurnParams(btn) {
    var p = curBurnPreset();
    var day = (burnPool && burnPool.schedule && burnPool.schedule.targetDay) || "";
    var dl = (burnPool && burnPool.schedule && burnPool.schedule.targetDeadline) || "";
    var nn = burnUser ? String(burnUser.nonce) : "";
    var feeBps = (burnPool && burnPool.schedule && burnPool.schedule.feeBps !== undefined) ? Number(burnPool.schedule.feeBps) : 1000;
    var feePct = (feeBps / 100).toString();
    var addr = account ? String(account).toLowerCase() : "";
    if (!day || !dl || nn === "") {
      burnSay(T("请先连接钱包等待资格加载完毕，再复制一键参数码"), "bad");
      return;
    }
    var txt = "AIL7702|" + day + "|" + dl + "|" + nn + "|" + p.gweiWan + "|" + p.costDai + "|" + feePct + (addr ? ("|" + addr) : "");
    var done = function () {
      if (btn) { var o = btn.textContent; btn.textContent = "✅ " + T("已复制一键参数码"); setTimeout(function () { if (btn) btn.textContent = o; }, 2200); }
    };
    try { navigator.clipboard.writeText(txt).then(done, function () { burnSay(txt, ""); }); } catch (e) { burnSay(txt, ""); }
  }

  function switchPwTab(tab) {
    activeTab = (tab === "bond") ? "bond" : ((burnPreview && tab === "burn") ? "burn" : "dai");
    try {
      var prevQ = /[?&]burn_preview=1(?:&|$)/i.test(location.hash) ? "burn_preview=1" : "";
      var wantHash = activeTab === "burn"
        ? ("#/power?" + (prevQ ? prevQ + "&" : "") + "tab=burn")
        : (activeTab === "bond" ? "#/power?tab=bond" : (prevQ ? ("#/power?" + prevQ) : "#/power"));
      if (location.hash !== wantHash && window.history && history.replaceState) {
        history.replaceState(null, "", wantHash);
      }
    } catch (e) {}
    var dPane = document.getElementById("pw-pane-dai");
    var bPane = document.getElementById("pw-pane-burn");
    var bcPane = document.getElementById("pw-pane-bond");
    if (dPane) dPane.hidden = activeTab !== "dai";
    if (bPane) bPane.hidden = activeTab !== "burn";
    if (bcPane) bcPane.hidden = activeTab !== "bond";
    var root = document.getElementById("pw-root");
    if (root) {
      Array.prototype.forEach.call(root.querySelectorAll("[data-pwtab]"), function (b) {
        var on = b.getAttribute("data-pwtab") === activeTab;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
    }
    if (activeTab === "burn") {
      paintBurnPane();
      fetchBurnPool();
      if (account) fetchBurnUser();
    } else if (activeTab === "bond" && A.bondClaimUI) {
      A.bondClaimUI.onActivate();
    }
  }

  function bindEvents() {
    var root = document.getElementById("pw-root");
    if (!root) return;
    root.addEventListener("input", function (e) {
      if (e.target && e.target.id === "pw-amt") {
        amtStr = e.target.value;
        paintStepsAndForm();
      } else if (e.target && e.target.id === "pwb-dep-amt") {
        burnDepStr = e.target.value;
      }
    });
    root.addEventListener("change", function (e) {
      if (e.target && e.target.id === "pw-auto") {
        autoFire = !!e.target.checked;
        if (autoFire && (!user || user.allow <= 0n)) {
          say("💡 " + T("提醒：开启自动弹确认前，请先点上面「现在就提前授权」，否则归零时无法一步直发。"), "");
        }
      }
    });
    root.addEventListener("click", function (e) {
      var tabBtn = e.target.closest("[data-pwtab]");
      if (tabBtn) { switchPwTab(tabBtn.getAttribute("data-pwtab")); return; }
      var bpre = e.target.closest("[data-bpre]");
      if (bpre) {
        burnPresetId = bpre.getAttribute("data-bpre") || "p128";
        var wantWei = BigInt(curBurnPreset().costDai) * 10n ** 18n;
        var curP = (burnUser && burnUser.poolBal) ? burnUser.poolBal : 0n;
        var remW = burnRemDepWei();
        var sugWei = curP > 0n ? (wantWei > curP ? wantWei - curP : 0n) : wantWei;
        if (sugWei > remW) sugWei = remW;
        burnDepStr = sugWei > 0n ? fPlain(sugWei) : "";
        paintBurnPane();
        return;
      }
      var fillNeed = e.target.closest("#pwb-fill-need");
      if (fillNeed) {
        burnDepStr = fillNeed.getAttribute("data-need") || "";
        var dinp = document.getElementById("pwb-dep-amt");
        if (dinp) dinp.value = burnDepStr;
        burnSay("✅ " + T("已按当前档位精准填入待补齐差额，确认即可存入"), "ok");
        return;
      }
      if (e.target.closest("#pwb-hero-cta")) {
        if (!account) {
          K().connect().then(function (a) {
            setAcct(a || K().account());
            var qel = document.getElementById("pwb-qual-sec");
            if (qel) qel.scrollIntoView({ behavior: "smooth", block: "center" });
          }).catch(function (err) { burnSay(K().niceError(err), "bad"); });
        } else {
          var sel = document.getElementById("pwb-steps-sec");
          if (sel) sel.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }
      if (e.target.closest("#pwb-conn-btn")) {
        K().connect().then(function (a) { setAcct(a || K().account()); }).catch(function (err) { burnSay(K().niceError(err), "bad"); });
        return;
      }
      if (e.target.closest("#pwb-recheck") || e.target.closest("#pwb-check-eoa")) { doCheckEoaClean(); return; }
      if (e.target.closest("#pwb-pre-lgns")) { doPreApproveLgns(); return; }
      if (e.target.closest("#pwb-dep-btn")) { doPoolDeposit(); return; }
      if (e.target.closest("#pwb-wd-btn")) { doPoolWithdraw(); return; }
      if (e.target.closest("#pwb-submit-ticket")) { doSubmitTicket(); return; }
      if (e.target.closest("#pwb-cancel-q")) { doCancelTicket(); return; }
      if (e.target.closest("#pwb-open-signer")) {
        if (!account) {
          e.preventDefault();
          burnSay(T("请先连接钱包，系统才能自动为您填好本场参数与钱包序号！"), "bad");
          K().connect().then(function (a) {
            if (a) { setAcct(a); burnSay("✅ " + T("钱包已连接！请再点一次「一键打开断网签名页」即可自动填好全部参数。"), "ok"); }
          }).catch(function (err) { burnSay(K().niceError(err), "bad"); });
          return;
        }
        if (!burnUser || !(burnPool && burnPool.schedule && burnPool.schedule.targetDay)) {
          e.preventDefault();
          burnSay(T("正在读取您的钱包序号与场次信息，请 1 秒后再点一次打开…"), "");
          fetchBurnPool(); fetchBurnUser();
          return;
        }
        if (burnUser.isCleanEoa) {
          var cdOpen = evalBurnCooldown();
          if (cdOpen.state !== "ok") {
            e.preventDefault();
            if (cdOpen.state === "unknown") { fetchBurnPool(); fetchBurnUser(); }
            burnSay((cdOpen.state === "cooldown" ? "❌ " : "⏳ ") + cdOpen.err, cdOpen.state === "cooldown" ? "bad" : "");
            return;
          }
        }
        var linkEl = e.target.closest("#pwb-open-signer");
        if (linkEl) linkEl.setAttribute("href", buildSignerHref());
        return;
      }
      if (e.target.closest("#pwb-paste-ticket")) {
        var ta = document.getElementById("pwb-ticket-inp");
        if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then(function (t) {
            if (t && ta) {
              ta.value = t.trim();
              burnSay("✅ " + T("已粘贴授权码！直接点下方「核验授权码并加入 11:59 车队」即可。"), "ok");
            } else {
              burnSay(T("剪贴板为空，请先在签名页点击「一键复制授权码」。"), "bad");
            }
          }).catch(function () {
            if (ta) ta.focus();
            burnSay(T("手机浏览器未开启快捷读取剪贴板，请直接长按下方输入框点「粘贴」。"), "");
          });
        } else {
          if (ta) ta.focus();
          burnSay(T("请直接长按下方输入框点「粘贴」。"), "");
        }
        return;
      }
      var cpBtn = e.target.closest("#pwb-copy-params");
      if (cpBtn) { copyBurnParams(cpBtn); return; }
      var ref = e.target.closest("#pw-ref");
      if (ref) { fetchCap(true); if (account) fetchUser(); return; }
      var pct = e.target.closest("[data-pct]");
      if (pct) {
        var kw2 = keepWei();
        if (!user || user.dai <= kw2) {
          say(T("钱包可用 DAI 不足（当前档位需留足") + " " + keepStrLabel() + " DAI " + T("作高 Gas 费），请先去 OTC 卖 AiLGNS 换 DAI"), "bad");
          return;
        }
        var p = Number(pct.getAttribute("data-pct"));
        var maxSpend = user.dai - kw2;
        var v = p >= 100 ? maxSpend : (maxSpend * BigInt(p) / 100n);
        amtStr = fPlain(v);
        var inp = document.getElementById("pw-amt"); if (inp) inp.value = amtStr;
        paintStepsAndForm();
        return;
      }
      var fit = e.target.closest("[data-fit]");
      if (fit) {
        amtStr = fit.getAttribute("data-fit") || "";
        var inp2 = document.getElementById("pw-amt"); if (inp2) inp2.value = amtStr;
        say("");
        paintStepsAndForm();
        return;
      }
      var tr = e.target.closest("[data-tier]");
      if (tr) {
        tierId = tr.getAttribute("data-tier") || "king";
        try { localStorage.setItem("pw:tier2", tierId); } catch (x) {}
        Array.prototype.forEach.call(root.querySelectorAll("[data-tier]"), function (b) {
          b.classList.toggle("on", b.getAttribute("data-tier") === tierId);
        });
        paintUserAndForm();
        return;
      }
      if (e.target.closest("#pw-app-btn")) { doApprove(); return; }
      if (e.target.closest("#pw-go-btn"))  { doParticipate(false); return; }
      var rb = e.target.closest("#pw-rpc-add");
      if (rb) { switchPrivateRpc(rb); return; }
      var cb = e.target.closest("#pw-rpc-cp");
      if (cb) { copyRpc(cb); return; }
      var gcp = e.target.closest("#pw-g-cp");
      if (gcp) { copyRpc(gcp); return; }
      var gre = e.target.closest("#pw-g-re") || e.target.closest("#pw-rpc-chk");
      if (gre) { refreshWalletRpc(true); return; }
      var gtab = e.target.closest("[data-gtab]");
      if (gtab) { walGuideTab = gtab.getAttribute("data-gtab") || "mm"; paintWalletNodeUi(); return; }
    });
  }

  // ---------- 🔥 站长后台监控与冷钱包操作台（#/power/admin） ----------
  function renderBurnAdmin(rid) {
    var nav = A.adNav ? A.adNav("power") : "";
    var savedKey = "";
    try { savedKey = localStorage.getItem("fbKey") || ""; } catch (e) {}
    var curDayQ = 0, admData = null, admBusy = false, admSeq = 0, admAgeTimer = 0;

    A.app.innerHTML =
      nav +
      '<div class="u2d pw pwb-adm" id="pwb-adm-root" data-nolang="1">' +
        '<section class="u2d-card pw-card pwb-adm-top">' +
          '<div class="pwb-adm-hd">' +
            '<div>' +
              '<h2>🔥 11:59 LGNS 销毁拼车 · 站长后台</h2>' +
              '<p class="muted">全自动发车（新加坡私有节点 24×7 盯盘 + 自动报销）· 零私钥托管 · 冷钱包直提 10% 收益</p>' +
            '</div>' +
            '<div class="pwb-adm-hacts">' +
              '<a class="pw-node-btn ghost" href="#/power?burn_preview=1">👀 内部预览页</a>' +
              '<button type="button" class="pw-node-btn" id="pwb-adm-ref">🔄 刷新</button>' +
            '</div>' +
          '</div>' +
          '<div class="pwb-adm-auth" id="pwb-adm-auth"' + (savedKey ? ' hidden' : '') + '>' +
            '<input type="password" id="pwb-adm-key" placeholder="输入站长后台口令（同工单后台 · 勿填发车机密钥）" value="' + A.esc(savedKey) + '" autocomplete="current-password">' +
            '<button type="button" class="pwb-cta" id="pwb-adm-unlock">🔓 解锁后台监控</button>' +
          '</div>' +
          '<div class="pw-say" id="pwb-adm-msg" hidden></div>' +
        '</section>' +
        '<div id="pwb-adm-body"></div>' +
        '<div id="pwb-adm-bond-host"></div>' +
      '</div>';

    var sayA = function (t, kind, tx) {
      var m = document.getElementById("pwb-adm-msg"); if (!m) return;
      if (!t) { m.hidden = true; m.innerHTML = ""; return; }
      m.hidden = false;
      m.className = "pw-say" + (kind ? " " + kind : "");
      m.innerHTML = "<span>" + A.esc(t) + "</span>" + (tx ? ' <a class="pw-txa" href="#/scan/tx/' + A.esc(tx) + '">查看链上凭证 →</a>' : "");
    };
    var readKeyInput = function () {
      var inp = document.getElementById("pwb-adm-key");
      return String((inp && inp.value) || savedKey || "").trim();
    };
    var cpTxt = function (txt, btn) {
      if (!txt) { sayA("暂无可复制的地址", "bad"); return; }
      var markOk = function () {
        if (!btn) return;
        if (!btn.dataset.orig) btn.dataset.orig = btn.textContent;
        btn.textContent = "✅ 已复制";
        clearTimeout(Number(btn.dataset.tid || 0));
        btn.dataset.tid = String(setTimeout(function () { if (btn && btn.dataset.orig) btn.textContent = btn.dataset.orig; }, 1600));
      };
      var markFail = function () {
        sayA("剪贴板复制失败，请手动核对并复制地址：" + txt, "bad");
      };
      var fallbackCopy = function () {
        try {
          var ta = document.createElement("textarea");
          ta.value = txt;
          ta.setAttribute("readonly", "");
          ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
          document.body.appendChild(ta);
          ta.select();
          var ok = document.execCommand("copy");
          document.body.removeChild(ta);
          if (ok) markOk(); else markFail();
        } catch (e) { markFail(); }
      };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(txt).then(markOk, fallbackCopy);
      } else {
        fallbackCopy();
      }
    };
    var n2 = function (v) {
      var x = Number(v);
      return isFinite(x) ? x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—";
    };
    var stBadge = function (st) {
      var map = {
        queued: ["排队中", "q"],
        claimed: ["已认领待发", "cl"],
        won: ["已中标", "ok"],
        aborted: ["早退均摊", "ab"],
        skipped: ["已跳过(0扣)", "sk"],
        failed: ["临阵违约", "bad"],
        canceled: ["已撤单", "sk"]
      };
      var it = map[st] || [String(st || "—"), "sk"];
      return '<span class="pwb-ast pwb-ast-' + it[1] + '">' + A.esc(it[0]) + '</span>';
    };

    function loadAdmin(dayOverride, opts) {
      var keepMsg = !!(opts && opts.keepMsg);
      var k = readKeyInput();
      if (!k) {
        var ab = document.getElementById("pwb-adm-auth"); if (ab) ab.hidden = false;
        sayA("请先输入站长后台口令", "bad");
        return;
      }
      if (dayOverride !== undefined && dayOverride !== null) curDayQ = Number(dayOverride) || 0;
      var mySeq = ++admSeq;
      if (!keepMsg) sayA("正在同步主网合约账目与新加坡引擎心跳…", "");
      var qs = "?admin=panel" + (curDayQ > 0 ? ("&day=" + curDayQ) : "");
      fetch("/api/burn-pool" + qs, { cache: "no-store", headers: { "x-key": k } })
        .then(function (r) { return r.json().then(function (j) { return { status: r.status, j: j }; }); })
        .then(function (res) {
          if (!A.isCurrent(rid) || mySeq !== admSeq) return;
          if (res.status === 401 || !res.j || !res.j.ok) {
            var ab2 = document.getElementById("pwb-adm-auth"); if (ab2) ab2.hidden = false;
            throw new Error((res.j && res.j.error) || "口令无效或读取失败");
          }
          // 仅在 200 验证通过后才写入共享 fbKey，避免输错覆盖工单后台有效口令
          savedKey = k;
          try { localStorage.setItem("fbKey", k); } catch (e) {}
          var ab3 = document.getElementById("pwb-adm-auth"); if (ab3) ab3.hidden = true;
          if (!keepMsg) sayA("", "");
          admData = res.j;
          admData._loadedAt = Date.now();
          paintAdmin(res.j);
          var bcHost = document.getElementById("pwb-adm-bond-host");
          if (bcHost && A.bondClaimUI && A.bondClaimUI.renderAdminCard) A.bondClaimUI.renderAdminCard(bcHost, savedKey);
        })
        .catch(function (e) {
          if (!A.isCurrent(rid) || mySeq !== admSeq) return;
          sayA((e && e.message) || "加载失败", "bad");
        });
    }

    function computeHbView(d) {
      var hb = d.hb || null;
      var elapsed = Math.max(0, Date.now() - Number(d._loadedAt || Date.now()));
      var nowMs = Number(d.serverNowMs || Date.now()) + elapsed;
      var hbAgeSec = (hb && hb.ts) ? Math.max(0, Math.round((nowMs - Number(hb.ts)) / 1000)) : -1;
      var hbOnline = hbAgeSec >= 0 && hbAgeSec <= 420;
      var hasAlert = !!(hb && (hb.manualRevokes > 0 || hb.needsReconcile > 0 || hb.claimFailStreak >= 2));
      var hbTone = !hbOnline ? "bad" : (hb.dryRun || hasAlert ? "warn" : "ok");
      var hbHeadline = !hb
        ? "⚠️ 尚未收到新加坡发车引擎心跳（部署更新后 3 分钟内自动上线）"
        : (!hbOnline
          ? ("🔴 新加坡发车节点心跳已失联 " + hbAgeSec + " 秒，请立即检查发车守护服务状态！")
          : (hb.dryRun
            ? ("🟡 新加坡发车节点在线（" + hbAgeSec + " 秒前 · 演练模式 DRY_RUN=1，不会真实发车）")
            : (hb.manualRevokes > 0
              ? ("🚨 发车节点在线（" + hbAgeSec + " 秒前）但存在 " + hb.manualRevokes + " 笔需人工解绑告警！")
              : (hb.needsReconcile > 0
                ? ("🚨 发车节点在线（" + hbAgeSec + " 秒前）但存在 " + hb.needsReconcile + " 场待人工对账！")
                : (hb.claimFailStreak >= 2
                  ? ("🟡 发车节点在线（" + hbAgeSec + " 秒前 · 自动报销连续失败 " + hb.claimFailStreak + " 次，已暂停退避）")
                  : ("🟢 新加坡私有发车节点在线（" + hbAgeSec + " 秒前心跳 · 实盘自动发车 + 自动报销运行中）"))))));
      return { hbTone: hbTone, hbHeadline: hbHeadline };
    }

    function paintAdmin(d) {
      var box = document.getElementById("pwb-adm-body"); if (!box) return;
      clearInterval(admAgeTimer);
      var p = d.pool || null, hb = d.hb || null, capInfo = d.capacity || null, sched = d.schedule || {}, pg = d.profitGuard || null;
      var poolErr = (p && p.rpcError) ? String(p.rpcError) : (!p ? "合约未就绪或链上暂不可读" : "");
      var hbV = computeHbView(d);

      var maxU = capInfo ? Number(capInfo.maxUsers || 0) : 0;
      var refGwei = capInfo ? Number(capInfo.refGwei || 1280000) : 1280000;
      var pgTone = !pg ? "warn" : (pg.canLaunch ? (Number(pg.estNetProfitDai || 0) >= Number(pg.warnProfitDai || 60) ? "ok" : "warn") : "bad");
      var pgSummary = BURN_PAUSED
        ? "⏸ 已暂停收单：网页不收押金、不收票，客户取钱照常"
        : !pg
        ? "⚠️ 方案 A 利润熔断状态暂不可读"
        : (pg.canLaunch
          ? ("🟢 方案 A 可抢窗口 · 预估出价 " + fmtGweiWan(pg.plannedBidGwei) + " · 单号净省约 " + Number(pg.estNetProfitDai || 0).toFixed(1) + " DAI（≥ " + Number(pg.minProfitDai || 50) + " DAI 红线）")
          : ("🛡️ 方案 A 自动停枪休眠（0 扣费）· " + String(pg.reasonText || "")));
      var tiersHtml = (capInfo && capInfo.tiers) ? capInfo.tiers.map(function (tr) {
        var okT = tr.shortfallDai <= 0;
        return '<span class="pwb-atier ' + (okT ? "ok" : "") + '">' + tr.users + ' 户需 ' + Math.ceil(tr.needDai) + ' DAI' + (okT ? " ✓" : ("（差 " + Math.ceil(tr.shortfallDai) + "）")) + '</span>';
      }).join("") : "";

      var connA = String((K() && K().account && K().account()) || "").toLowerCase();
      var ownerAddr = String((p && p.owner) || "").toLowerCase();
      var isOwnerWallet = !!(connA && ownerAddr && connA === ownerAddr);

      var tList = Array.isArray(d.tickets) ? d.tickets : [];
      var targetDay = Number(sched.targetDay || d.day || 0);
      var showDay = Number(d.day || targetDay);
      var dayBtns = [targetDay, targetDay - 1, targetDay - 2].filter(function (x) { return x > 0; }).map(function (dy) {
        return '<button type="button" class="pwb-aday' + (dy === showDay ? " on" : "") + '" data-adm-day="' + dy + '">Day ' + dy + (dy === targetDay ? "（当前）" : "") + '</button>';
      }).join("");

      var tRows = d.ticketsReadError
        ? '<tr><td colspan="8" class="bad-txt" style="text-align:center;padding:18px">⚠️ 当日票据列表读取失败，请点击右上角刷新重试</td></tr>'
        : (tList.length ? tList.map(function (t) {
          var res = t.result || null;
          var activeRow = (t.state === "queued" || t.state === "claimed");
          var depHtml = "—";
          if (t.poolBalDai !== undefined) {
            if (!activeRow) {
              depHtml = '<span>' + n2(t.poolBalDai) + ' DAI</span>';
            } else if (t.depositOk === true) {
              depHtml = '<b class="ok-txt">' + n2(t.poolBalDai) + ' DAI</b> ✓';
            } else if (t.depositOk === false) {
              depHtml = '<b class="bad-txt">' + n2(t.poolBalDai) + ' DAI</b> ✗不足';
            } else {
              depHtml = '<span>' + n2(t.poolBalDai) + ' DAI</span> <span class="muted">（未知）</span>';
            }
          }
          var chgHtml = res && res.chargedDai !== null && res.chargedDai !== undefined ? (n2(res.chargedDai) + " DAI") : "—";
          var eoaHtml = res ? (res.revokedClean ? "✅ 0x" : "—") : "—";
          var txLinks = [];
          if (res && res.execTx) txLinks.push('<a href="#/scan/tx/' + A.esc(res.execTx) + '">发车TX</a>');
          if (res && res.settleTx) txLinks.push('<a href="#/scan/tx/' + A.esc(res.settleTx) + '">结算TX</a>');
          return '<tr>' +
            '<td><a class="mono" href="#/scan/address/' + A.esc(t.user) + '">' + A.short(t.user) + '</a></td>' +
            '<td>' + stBadge(t.state) + '</td>' +
            '<td>' + fmtGweiWan(t.maxGasPriceGwei) + '</td>' +
            '<td>' + n2(t.maxTotalCostDai) + ' DAI</td>' +
            '<td>' + depHtml + '</td>' +
            '<td>' + chgHtml + '</td>' +
            '<td>' + eoaHtml + '</td>' +
            '<td class="pwb-anote">' + (txLinks.length ? txLinks.join(" · ") + " " : "") + A.esc((res && res.note) || ("Nonce " + t.nonce)) + '</td>' +
          '</tr>';
        }).join("") : '<tr><td colspan="8" class="muted" style="text-align:center;padding:18px">Day ' + showDay + ' 暂无排队或发车记录</td></tr>');

      var runsRows = (d.recentRuns && d.recentRuns.length) ? d.recentRuns.map(function (r) {
        return '<div class="pwb-run"><b>Day ' + Number(r.day) + '</b><span>中标 <b>' + Number(r.won || 0) + '/' + Number(r.submitted || 0) + '</b></span><span>' + fmtGweiWan(r.gasPriceGwei) + '</span><span>总实扣 <b>' + n2(r.totalChargedDai || 0) + ' DAI</b></span>' +
          (r.execTx ? '<a href="#/scan/tx/' + A.esc(r.execTx) + '">链上凭证 →</a>' : '<span class="muted">' + A.esc(r.note || "") + '</span>') + '</div>';
      }).join("") : '<p class="muted pwb-empty-run">暂无实盘发车记录（首班发车后自动汇总每一场哈希、中标数与实扣）</p>';

      var addrs = [
        { k: "拼车池主合约 (Pool)", a: d.poolAddr || "" },
        { k: "白名单 7702 委托 (Delegate)", a: d.delegateAddr || "" },
        { k: "热中继钱包 (Relayer · 充 Gas)", a: (p && p.relayer) || "" },
        { k: "冷管理员钱包 (Owner · 提收益)", a: (p && p.owner) || "" }
      ];

      var invHtml = poolErr
        ? '<span class="muted">⚠️ 链上读取暂不可用（' + A.esc(poolErr) + '）</span>'
        : (p.invariantOk === true
          ? ('<span class="ok-txt">✅ 账目 100% 守恒</span>' + (p.blockNumber ? (' <span class="muted">#' + p.blockNumber + '</span>') : ''))
          : (p.invariantOk === false ? '<span class="bad-txt">🚨 守恒异常</span>' : '<span class="muted">⚠️ 核验状态未知</span>'));
      var lockHtml = poolErr
        ? '<span class="muted">未知</span>'
        : (p.isLockWindow === true ? '<b class="bad-txt">锁窗中</b>' : (p.isLockWindow === false ? '<b class="ok-txt">开放存取</b>' : '<span class="muted">未知</span>'));
      var exactClaimDefault = (!poolErr && p && p.protocolFeeCreditWei) ? weiToExactDec(p.protocolFeeCreditWei) : "0";
      var hasClaimable = !poolErr && p && bi(p.protocolFeeCreditWei || "0") > 0n;

      box.innerHTML =
        // 1) 新加坡自动发车引擎实时心跳条
        '<section class="u2d-card pw-card pwb-adm-hb ' + hbV.hbTone + '" id="pwb-adm-hb">' +
          '<div class="pwb-adm-hbt"><b id="pwb-adm-hbt">' + hbV.hbHeadline + '</b>' +
            (hb && hb.lastClaimTx ? ('<a class="pw-lk" href="#/scan/tx/' + A.esc(hb.lastClaimTx) + '">最近自动报销 ' + n2(hb.lastClaimDai) + ' DAI →</a>') : '') +
          '</div>' +
          '<div class="pwb-adm-flow">' +
            '<span>11:57:30 截单</span><i>→</i><span>11:58:15 锁窗</span><i>→</i><span>11:58:25 自动认领</span><i>→</i><span>11:58:30 7702 绑定 + 12 gwei 预授锁单</span><i>→</i><span>11:58:59.65 36B 极速发车</span><i>→</i><span>11:59:05 结算 + 解绑 + 报销</span>' +
          '</div>' +
          (hb ? ('<div class="pwb-adm-hstats">' +
            '<span>在途场次：<b>' + Number(hb.activeRuns || 0) + '</b></span>' +
            '<span>待解绑队列：<b>' + Number(hb.pendingRevokes || 0) + '</b></span>' +
            '<span>需人工解绑：<b class="' + (hb.manualRevokes > 0 ? "bad-txt" : "ok-txt") + '">' + Number(hb.manualRevokes || 0) + '</b></span>' +
            '<span>待人工对账：<b class="' + (hb.needsReconcile > 0 ? "bad-txt" : "ok-txt") + '">' + Number(hb.needsReconcile || 0) + '</b></span>' +
            '<span>待上报 Outbox：<b>' + Number(hb.pendingOutbox || 0) + '</b></span>' +
            '<span>早退结算气价：<b>' + Number(hb.settleGwei || 12) + ' gwei</b></span>' +
            '<span>自动报销：<b>' + (hb.autoClaimEnabled === false ? "已关闭" : ("≥ " + n2(hb.autoClaimMinDai || 5) + " DAI")) + '</b></span>' +
            '<span>方案 A 红线：' + ((hb.maxDepositDai == null || hb.minProfitDai == null)
              ? '<b class="bad-txt">未上报（引擎待升级）</b>'
              : ((Number(hb.maxDepositDai) !== Number(d.maxDepositDai || 200) || Number(hb.minProfitDai) !== Number(d.minProfitDai || 50))
                ? ('<b class="bad-txt">⚠️ 配置偏差（引擎 ' + Number(hb.maxDepositDai) + '/' + Number(hb.minProfitDai) + ' ≠ 网站 ' + Number(d.maxDepositDai || 200) + '/' + Number(d.minProfitDai || 50) + '）</b>')
                : ('<b class="ok-txt">封顶 ' + Number(hb.maxDepositDai) + ' DAI · 净省 ≥ ' + Number(hb.minProfitDai) + ' DAI ✓</b>'))) + '</span>' +
          '</div>') : '') +
          '<div class="pwb-adm-guard ' + pgTone + '"><b>' + A.esc(pgSummary) + '</b>' +
            (pg && pg.daiChannelCostDai !== null ? ('<span>500 LGNS 约 ' + Number(pg.lgns500CostDai || 0).toFixed(1) + ' DAI · DAI 通道基准 ' + Number(pg.daiChannelCostDai || 400).toFixed(0) + ' DAI · 200 DAI 最高气价 ' + fmtGweiWan(pg.maxPoolGasGwei) + ' · 利润死线气价 ' + fmtGweiWan(pg.profitMaxGasGwei) + '</span>') : '') +
          '</div>' +
        '</section>' +

        // 2) 四大资金与承载力核心 KPI 卡
        '<section class="pwb-adm-kpis">' +
          '<div class="u2d-card pw-card pwb-akpi">' +
            '<span class="pwb-ak-l">⛽ 热中继 Gas 备付余额</span>' +
            '<b class="pwb-ak-v">' + (!poolErr && p.relayerDai !== undefined ? n2(p.relayerDai) + ' DAI' : '—') + '</b>' +
            '<p class="pwb-ak-s ' + (poolErr ? "muted" : (maxU < 1 ? "bad-txt" : "ok-txt")) + '">' +
              (poolErr ? ('链上余额暂不可用') : ('按 ' + fmtGweiWan(refGwei) + ' 实算：<b>当前最多可发 ' + maxU + ' 户</b>' +
              (maxU < 1 && capInfo && capInfo.tiers[0] ? ('（距发 1 户差 ' + Math.ceil(capInfo.tiers[0].shortfallDai) + ' DAI）') : ''))) + '</p>' +
            '<div class="pwb-atiers">' + tiersHtml + '</div>' +
            (!poolErr && p.relayer ? '<div class="pwb-ak-acts"><button type="button" class="pw-wchk" data-adm-cp="' + A.esc(p.relayer) + '">📋 复制热中继充值地址</button><a class="pw-lk" href="#/scan/address/' + A.esc(p.relayer) + '">查账本 →</a></div>' : '') +
          '</div>' +
          '<div class="u2d-card pw-card pwb-akpi">' +
            '<span class="pwb-ak-l">💰 平台 10% 净收益（冷钱包可提）</span>' +
            '<b class="pwb-ak-v ok-txt">' + (!poolErr && p.protocolFeeCreditDai !== undefined ? n2(p.protocolFeeCreditDai) + ' DAI' : '—') + '</b>' +
            '<p class="pwb-ak-s">当前成功服务费率：<b>' + (!poolErr && p.feePct !== undefined ? p.feePct + '%' : '—') + '</b>（失败/早退恒为 0%）</p>' +
            '<p class="pwb-ak-s muted">冷管理员余额：' + (!poolErr && p.ownerDai !== undefined ? n2(p.ownerDai) + ' DAI' : '—') + '</p>' +
          '</div>' +
          '<div class="u2d-card pw-card pwb-akpi">' +
            '<span class="pwb-ak-l">🔄 待报销 Gas 回款（自动提回热中继）</span>' +
            '<b class="pwb-ak-v">' + (!poolErr && p.relayerCreditDai !== undefined ? n2(p.relayerCreditDai) + ' DAI' : '—') + '</b>' +
            '<p class="pwb-ak-s">满 5 DAI 且非发车窗平静期时，新加坡引擎自动以低 Gas（≤500 gwei）预演并提回热中继钱包，无需手工提取。</p>' +
          '</div>' +
          '<div class="u2d-card pw-card pwb-akpi">' +
            '<span class="pwb-ak-l">🏦 客户押金池 & 链上守恒核验</span>' +
            '<b class="pwb-ak-v">' + (!poolErr && p.totalUserBalancesDai !== undefined ? n2(p.totalUserBalancesDai) + ' DAI' : '—') + '</b>' +
            '<p class="pwb-ak-s">合约实持：<b>' + (!poolErr && p.poolDai !== undefined ? n2(p.poolDai) + ' DAI' : '—') + '</b> · ' + invHtml + '</p>' +
            '<p class="pwb-ak-s muted">单户页面/签名上限：<b>' + Number(d.maxDepositDai || 200) + ' DAI</b> · 锁窗：' + lockHtml + '</p>' +
          '</div>' +
        '</section>' +

        // 3) 当日 / 历史排期排队明细表（零原始签名脱敏视图）
        '<section class="u2d-card pw-card">' +
          '<div class="pwb-adm-hd">' +
            '<div><b>📋 排队与发车明细（Day ' + showDay + ' · 共 ' + tList.length + ' 户 · 零私钥脱敏视图）</b></div>' +
            '<div class="pwb-adays">' + dayBtns + '</div>' +
          '</div>' +
          '<div class="pwb-tblw"><table class="pwb-tbl pwb-atbl"><thead><tr><th>钱包</th><th>状态</th><th>Gas 上限</th><th>签名封顶</th><th>池内实存</th><th>实扣</th><th>EOA 还原</th><th>凭证 / 说明</th></tr></thead><tbody>' + tRows + '</tbody></table></div>' +
        '</section>' +

        // 4) 冷钱包直签管理操作（提取 10% 收益 / 调整费率）+ 主网核心地址
        '<section class="u2d-card pw-card pwb-adm-owner">' +
          '<div class="pwb-adm-hd">' +
            '<div><b>🔐 冷管理员链上操作（仅冷钱包 ' + (!poolErr && p.owner ? A.short(p.owner) : '—') + ' 可签名 · 服务器无权限）</b><p class="muted">提现收益与改费率均由您本地连接冷钱包直签链上合约，无托管风险。</p></div>' +
            '<button type="button" class="pw-node-btn ghost" id="pwb-adm-conn">' + (connA ? (isOwnerWallet ? ("✅ 已连冷钱包 " + A.short(connA)) : ("⚠️ 当前钱包非 Owner (" + A.short(connA) + ")")) : "🔗 连接冷管理员钱包") + '</button>' +
          '</div>' +
          '<div class="pwb-adm-forms">' +
            '<div class="pwb-aform">' +
              '<b>1. 提取平台 10% 净收益（claimProtocolFee）</b>' +
              '<label><span>收款地址（默认冷钱包）</span><input id="pwb-adm-to" type="text" value="' + A.esc((!poolErr && p.owner) || "") + '" spellcheck="false"></label>' +
              '<label><span>提取金额（DAI · 可提 ' + (!poolErr ? exactClaimDefault : "—") + '）</span><input id="pwb-adm-amt" type="text" inputmode="decimal" value="' + A.esc(exactClaimDefault) + '"></label>' +
              '<button type="button" class="pwb-cta" id="pwb-adm-claim"' + (admBusy || !hasClaimable ? ' disabled' : '') + '>💰 冷钱包签名提取收益</button>' +
            '</div>' +
            '<div class="pwb-aform">' +
              '<b>2. 调整成功服务费率（setFeeBps · 合约硬顶 20%）</b>' +
              '<label><span>新成功服务费比例（0% ~ 20%，最多 2 位小数，当前 ' + (!poolErr && p.feePct !== undefined ? p.feePct : "—") + '%）</span><input id="pwb-adm-fee" type="text" inputmode="decimal" value="' + A.esc(!poolErr && p.feePct !== undefined ? String(p.feePct) : "") + '"></label>' +
              '<p class="muted" style="margin:0;font-size:12px">仅对成功抢中算力的用户实耗 Gas 加收，满额早退与失败恒为 0%；不会超过用户已签 maxFeeBps。</p>' +
              '<button type="button" class="pwb-cta sec" id="pwb-adm-setfee"' + (admBusy || !!poolErr || (p && p.isLockWindow === true) ? ' disabled' : '') + '>' + (p && p.isLockWindow === true ? '⏳ 锁窗期内暂禁改费率' : '⚙️ 冷钱包签名更新费率') + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="pwb-aaddrs">' + addrs.map(function (it) {
            return '<div class="pwb-aaddr"><span>' + A.esc(it.k) + '</span>' +
              (it.a ? ('<div><a class="mono" href="#/scan/address/' + A.esc(it.a) + '">' + A.short(it.a) + '</a> <button type="button" class="pw-wchk" data-adm-cp="' + A.esc(it.a) + '">复制</button></div>') : '<span class="muted">—</span>') +
            '</div>';
          }).join("") + '</div>' +
        '</section>' +

        // 5) 近期实盘发车记录
        '<section class="u2d-card pw-card">' +
          '<div class="pw-sec-h"><b>🚀 近期实盘发车记录</b><span class="pw-sec-tip">每场发车结算后自动回传</span></div>' +
          runsRows +
        '</section>';

      admAgeTimer = setInterval(function () {
        if (!A.isCurrent(rid) || !admData) { clearInterval(admAgeTimer); return; }
        var v2 = computeHbView(admData);
        var hbBox = document.getElementById("pwb-adm-hb");
        var hbTxt = document.getElementById("pwb-adm-hbt");
        if (hbBox) hbBox.className = "u2d-card pw-card pwb-adm-hb " + v2.hbTone;
        if (hbTxt) hbTxt.textContent = v2.hbHeadline;
      }, 15000);

      Array.prototype.forEach.call(box.querySelectorAll("[data-adm-cp]"), function (b) {
        b.onclick = function () { cpTxt(b.getAttribute("data-adm-cp") || "", b); };
      });
      Array.prototype.forEach.call(box.querySelectorAll("[data-adm-day]"), function (b) {
        b.onclick = function () { loadAdmin(Number(b.getAttribute("data-adm-day"))); };
      });
      var connBtn = document.getElementById("pwb-adm-conn");
      if (connBtn) connBtn.onclick = function () {
        try { K().useMarket("ailgns"); } catch (e) {}
        K().connect().then(function () { if (admData) paintAdmin(admData); }).catch(function (e) { sayA(K().niceError(e), "bad"); });
      };
      var claimBtn = document.getElementById("pwb-adm-claim");
      if (claimBtn) claimBtn.onclick = function () {
        if (admBusy || !d.poolAddr || !p || !p.owner) return;
        var toA = String((document.getElementById("pwb-adm-to") || {}).value || "").trim();
        var amtStrA = String((document.getElementById("pwb-adm-amt") || {}).value || "").trim();
        if (!/^0x[0-9a-fA-F]{40}$/.test(toA) || toA.toLowerCase() === d.poolAddr.toLowerCase() || /^0x0{40}$/.test(toA)) {
          sayA("收款地址无效（不可为零地址或拼车池自身地址）", "bad"); return;
        }
        var amtW = parseStrictDaiWei(amtStrA);
        var availW = bi(p.protocolFeeCreditWei || "0");
        if (amtW === null || amtW <= 0n) { sayA("提取金额格式无效（禁用逗号小数，须为合法正数）", "bad"); return; }
        if (amtW > availW) { sayA("提取金额超过当前可提收益（最多 " + weiToExactDec(availW) + " DAI）", "bad"); return; }
        admBusy = true; sayA("正在调用冷钱包签名提取 " + weiToExactDec(amtW) + " DAI 平台收益至 " + A.short(toA) + "…", "");
        try { K().useMarket("ailgns"); } catch (e) {}
        K().ready().then(function () {
          var curW = String(K().account() || "").toLowerCase();
          if (curW !== ownerAddr) throw new Error("请先切换至冷管理员钱包 " + A.short(ownerAddr) + " 再执行提取");
          return K().send(d.poolAddr, SEL.claimProtocolFee + u(toA) + u(amtW), function (m) { sayA(m, ""); }, "提取销毁拼车 10% 平台收益");
        }).then(function (h) {
          admBusy = false;
          sayA("🎉 平台收益提取 " + weiToExactDec(amtW) + " DAI 已链上确认！", "ok", h || "");
          loadAdmin(showDay, { keepMsg: true });
        }).catch(function (e) { admBusy = false; sayA(K().niceError(e), "bad"); });
      };
      var feeBtn = document.getElementById("pwb-adm-setfee");
      if (feeBtn) feeBtn.onclick = function () {
        if (admBusy || !d.poolAddr || !p || !p.owner) return;
        if (p.isLockWindow === true) { sayA("当前正处于发车锁窗期内，请锁窗结束后再调整费率", "bad"); return; }
        var rawFee = String((document.getElementById("pwb-adm-fee") || {}).value || "").trim();
        // 严格定点正则校验：空字符串绝不转 0，禁用超 2 位小数静默舍入
        if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(rawFee)) {
          sayA("请输入明确的服务费比例（0 ~ 20，最多 2 位小数；清空输入框禁止提交）", "bad");
          return;
        }
        var fp = rawFee.split(".");
        var bps = parseInt(fp[0], 10) * 100 + parseInt((fp[1] || "").padEnd(2, "0"), 10);
        if (!Number.isSafeInteger(bps) || bps < 0 || bps > 2000) {
          sayA("服务费比例须在 0% ~ 20%（合约硬顶）之间", "bad");
          return;
        }
        admBusy = true; sayA("正在调用冷钱包签名更新成功服务费率为 " + (bps / 100).toFixed(2) + "%…", "");
        try { K().useMarket("ailgns"); } catch (e) {}
        K().ready().then(function () {
          var curW = String(K().account() || "").toLowerCase();
          if (curW !== ownerAddr) throw new Error("请先切换至冷管理员钱包 " + A.short(ownerAddr) + " 再修改费率");
          return K().send(d.poolAddr, SEL.setFeeBps + u(BigInt(bps)), function (m) { sayA(m, ""); }, "更新销毁拼车成功服务费比例");
        }).then(function (h) {
          admBusy = false;
          sayA("✅ 成功服务费率已更新为 " + (bps / 100).toFixed(2) + "%！", "ok", h || "");
          loadAdmin(showDay, { keepMsg: true });
        }).catch(function (e) { admBusy = false; sayA(K().niceError(e), "bad"); });
      };
    }

    var refB = document.getElementById("pwb-adm-ref"); if (refB) refB.onclick = function () { loadAdmin(); };
    var unB = document.getElementById("pwb-adm-unlock"); if (unB) unB.onclick = function () { loadAdmin(); };
    var kIn = document.getElementById("pwb-adm-key");
    if (kIn) kIn.onkeydown = function (e) { if (e.key === "Enter") loadAdmin(); };
    if (savedKey) loadAdmin();
  }

  A.pages.power = function (id) {
    pageId = id;
    clearInterval(tickT); clearTimeout(pollT); clearInterval(burnPollT);
    try { K().useMarket("ailgns"); } catch (e) {}
    if (/^#\/power\/admin\b/i.test(location.hash)) { renderBurnAdmin(id); return; }
    busy = false; sayMsg = ""; sayKind = ""; sayTx = ""; autoFire = false; lastSec = -1;
    try {
      var st = localStorage.getItem("pw:tier2");
      if (st && TIERS.some(function (x) { return x.id === st; })) tierId = st;
    } catch (e) {}

    account = String((K() && K().account && K().account()) || "").toLowerCase() || null;
    var known = !!account;
    if (!account) {
      try {
        var g = localStorage.getItem("pw:last") || localStorage.getItem("tbn:last") || "";
        if (/^0x[0-9a-f]{40}$/.test(g)) account = g;
      } catch (e) {}
    }
    if (!hooked) {
      hooked = true;
      try {
        A.wallets.onAccounts(function (a) {
          if (location.hash.indexOf("#/power") === 0) setAcct(a && a[0] ? String(a[0]).toLowerCase() : null);
        });
      } catch (e) {}
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden && A.isCurrent(pageId)) { fetchCap(true); if (account) fetchUser(); refreshWalletRpc(false); }
      });
      window.addEventListener("focus", function () {
        if (A.isCurrent(pageId)) refreshWalletRpc(false);
      });
    }

    var tierHtml = TIERS.map(function (t) {
      return '<button type="button" class="pw-tier' + (t.id === tierId ? " on" : "") + '" data-tier="' + t.id + '">' +
        '<span class="pw-tn">' + T(t.name) + (t.tag ? '<em>' + T(t.tag) + '</em>' : '') + '</span>' +
        '<b>' + t.gwei + ' gwei</b>' +
        '<small>' + A.esc(t.cost) + '</small>' +
        '</button>';
    }).join("");

    burnPreview = BURN_PUBLIC || /[?&]burn_preview=1(?:&|$)/i.test(location.hash);
    activeTab = (/[?&]tab=bond(?:&|$)/i.test(location.hash) || location.hash.indexOf("bond") !== -1)
      ? "bond"
      : ((burnPreview && location.hash.indexOf("burn") !== -1) ? "burn" : "dai");
    burnBusy = false; burnSayMsg = ""; burnSayKind = ""; burnSayTx = "";

    var tabsHtml = '<div class="pw-tabs' + (burnPreview ? " cols3" : "") + '" role="tablist" aria-label="' + T("抢算力通道切换") + '">' +
      '<button type="button" role="tab" class="pw-tab' + (activeTab === "dai" ? " on" : "") + '" data-pwtab="dai" aria-selected="' + (activeTab === "dai" ? "true" : "false") + '">' +
        '<b>⚡ ' + T("DAI 抢算力") + '</b><small>00:00 / 12:00</small>' +
      '</button>' +
      (burnPreview
        ? ('<button type="button" role="tab" class="pw-tab' + (activeTab === "burn" ? " on" : "") + '" data-pwtab="burn" aria-selected="' + (activeTab === "burn" ? "true" : "false") + '">' +
            '<b>🔥 ' + T("LGNS 销毁拼车") + '</b><small id="pw-tab-burn-sub">' + (BURN_PAUSED ? T("暂停收单") : ("11:59 · " + T("400 名额"))) + '</small>' +
          '</button>')
        : '') +
      '<button type="button" role="tab" class="pw-tab' + (activeTab === "bond" ? " on" : "") + '" data-pwtab="bond" aria-selected="' + (activeTab === "bond" ? "true" : "false") + '">' +
        '<b>🎫 ' + T("抢销毁债券") + '</b><small id="pw-tab-bond-sub">24h · ' + T("整点抢领") + '</small>' +
      '</button>' +
    '</div>';

    A.app.innerHTML = '<div class="u2d pw" id="pw-root">' +
      tabsHtml +

      '<div id="pw-pane-dai"' + (activeTab !== "dai" ? ' hidden' : '') + '>' +
      '<header class="pw-hero" id="pw-hero">' +
        '<div class="pw-orb pw-orb1" aria-hidden="true"></div>' +
        '<div class="pw-orb pw-orb2" aria-hidden="true"></div>' +
        '<div class="pw-htop">' +
          '<div class="pw-hleft">' +
            '<span class="pw-hico"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 3L5.5 13.5H11L10 21l8.5-11H13z"/></svg></span>' +
            '<div><h2>' + T("抢算力加速") + '</h2><p class="pw-hsub">' + T("每天 00:00 · 12:00 放额度 · 提前授权 + 高 Gas 插队") + '</p></div>' +
          '</div>' +
          '<span class="pw-live" id="pw-badge"><i></i><em>' + T("读取链上额度…") + '</em></span>' +
        '</div>' +

        '<div class="pw-cdbox">' +
          '<button type="button" class="pw-ref" id="pw-ref" aria-label="' + T("刷新额度") + '" title="' + T("刷新额度") + '">↻</button>' +
          '<div class="pw-cd-lab" id="pw-cd-lab">' + T("正在同步链上开抢倒计时…") + '</div>' +
          '<div class="pw-cd-tiles" id="pw-cd-tiles" aria-live="off">' +
            '<div class="pw-tile"><div class="pw-digit"><b id="pw-dh">00</b><i aria-hidden="true"></i></div><span>' + T("小时") + '</span></div>' +
            '<em class="pw-colon" aria-hidden="true">:</em>' +
            '<div class="pw-tile"><div class="pw-digit"><b id="pw-dm">00</b><i aria-hidden="true"></i></div><span>' + T("分钟") + '</span></div>' +
            '<em class="pw-colon" aria-hidden="true">:</em>' +
            '<div class="pw-tile"><div class="pw-digit sec" id="pw-ds-box"><b id="pw-ds">00</b><i aria-hidden="true"></i></div><span>' + T("秒钟") + '</span></div>' +
            '<span class="pw-dec" id="pw-dd" hidden>.0</span>' +
          '</div>' +
          '<div class="pw-live-val" id="pw-live-val" hidden>—</div>' +
          '<div class="pw-cd-sub" id="pw-cd-sub">' + T("每天北京时间 00:00 与 12:00 各放 1,000,000 DAI 额度") + '</div>' +
        '</div>' +

        '<div class="pw-bar-wrap">' +
          '<div class="pw-bar"><i id="pw-bar-f" style="transform:scaleX(0)"></i></div>' +
          '<div class="pw-kpis">' +
            '<div><span>' + T("当前剩余额度") + '</span><b id="pw-rem">—</b></div>' +
            '<div><span>' + T("单场总额度") + '</span><b id="pw-cap">1,000,000 DAI</b></div>' +
            '<div><span>' + T("当前基础 Gas") + '</span><b id="pw-netgas">12 gwei</b></div>' +
            '<div><span>' + T("算力倍率") + '</span><b id="pw-rate">2.5×</b></div>' +
          '</div>' +
        '</div>' +
      '</header>' +

      '<div class="pw-rail" role="list" aria-label="' + T("3 步极速抢算力") + '">' +
        '<div class="pw-rs now" id="pw-r1" role="listitem"><i>1</i><div><b>' + T("填金额") + '</b><small>' + T("连钱包备 DAI") + '</small></div></div>' +
        '<span class="pw-rline" aria-hidden="true"></span>' +
        '<div class="pw-rs" id="pw-r2" role="listitem"><i>2</i><div><b>' + T("提前授权") + '</b><small>' + T("不扣币 · 省 8 秒") + '</small></div></div>' +
        '<span class="pw-rline" aria-hidden="true"></span>' +
        '<div class="pw-rs" id="pw-r3" role="listitem"><i>3</i><div><b>' + T("到点秒抢") + '</b><small>' + T("归零点 1 下") + '</small></div></div>' +
      '</div>' +

      '<section class="u2d-card pw-card" id="pw-uwrap"></section>' +

      '<section class="u2d-card pw-card">' +
        '<div class="pw-sec-h"><b>' + T("① 投入 DAI 数量") + '</b><span class="pw-sec-tip" id="pw-gastip">' + T("自动留足 2.5 DAI 当高 Gas 费") + '</span></div>' +
        '<div class="u2d-box pw-inp-box">' +
          '<input id="pw-amt" type="text" inputmode="decimal" autocomplete="off" placeholder="' + T("输入要投入的 DAI 数量") + '" value="' + A.esc(amtStr) + '">' +
          '<span class="pw-unit">DAI</span>' +
        '</div>' +
        '<div class="pw-pcts">' +
          '<button type="button" data-pct="25">25%</button>' +
          '<button type="button" data-pct="50">50%</button>' +
          '<button type="button" data-pct="75">75%</button>' +
          '<button type="button" data-pct="100">' + T("留 Gas 全投") + '</button>' +
        '</div>' +
        '<div class="pw-est" id="pw-est">' + T("填好 DAI 数量后立刻点下方「提前授权」") + '</div>' +
        '<div class="pw-fit" id="pw-fit" hidden></div>' +

        '<div class="pw-step-auth" id="pw-step-auth">' +
          '<div class="pw-sec-h"><b>' + T("② 抢前提前授权最大额度 DAI") + '</b><span class="pw-sec-pill">' + T("只需 1 次 · 永久免授") + '</span></div>' +
          '<p class="pw-auth-note" id="pw-app-tip">' + T("只授权给官方 PowerLedger 算力合约，不会主动扣走你的币！提前做好这一步，以后每场开抢只需点 1 次确认。") + '</p>' +
          '<button type="button" class="pw-app-btn" id="pw-app-btn">🔓 ' + T("一键提前授权最大额度 DAI（只需 1 次）") + '</button>' +
          '<div class="pw-app-ok" id="pw-app-ok" hidden></div>' +
        '</div>' +

        '<div class="pw-sec-h pw-mt"><b>' + T("③ 选加速档位 · 到点点这里开抢") + '</b><span class="pw-sec-tip">' + T("链上按 Gas 从高到低打包") + '</span></div>' +
        '<div class="pw-tiers">' + tierHtml + '</div>' +

        '<div class="pw-node" id="pw-node">' +
          '<div class="pw-node-top">' +
            '<b>🛰 ' + T("本站私人高速节点（抢算力专线）") + '</b>' +
            '<span class="pw-rpc-ms" id="pw-rpc-ms">' + T("测速中…") + '</span>' +
          '</div>' +
          '<div class="pw-wstat" id="pw-wstat" hidden></div>' +
          '<p class="pw-node-p">' + T("0 点 / 12 点官方公共节点人多易卡顿。切换本站私人全节点直连广播（已放开 6,000+ gwei 最高规格，仅转发签名交易、不碰私钥）：") + ' <code>https://rpc.ailgns.dev</code></p>' +
          '<div class="pw-node-acts">' +
            '<button type="button" class="pw-node-btn" id="pw-rpc-add">🛰 ' + T("一键切换私人节点") + '</button>' +
            '<button type="button" class="pw-node-btn ghost" id="pw-rpc-cp">📋 ' + T("复制节点地址") + '</button>' +
            '<a class="pw-node-lk" href="#/rpc">' + T("手动教程") + ' →</a>' +
          '</div>' +
          '<div class="pw-nsay" id="pw-nsay" hidden></div>' +
          '<div class="rpcp-guide" id="pw-guide" hidden></div>' +
        '</div>' +

        '<label class="pw-auto" id="pw-auto-w"><input type="checkbox" id="pw-auto"><span>' + T("🎯 倒计时归零自动弹出钱包确认（需保持亮屏并先完成②授权）") + '</span></label>' +

        '<button type="button" class="pw-go wait" id="pw-go-btn">' +
          '<span class="pw-go-prog" id="pw-go-prog" aria-hidden="true"></span>' +
          '<span class="pw-go-in">' +
            '<strong id="pw-go-top">⏰ ' + T("正在同步开抢倒计时…") + '</strong>' +
            '<small id="pw-go-sub">' + T("请先完成上方②提前授权，归零一秒立刻点这里") + '</small>' +
          '</span>' +
        '</button>' +
        '<div class="pw-say" id="pw-say" hidden></div>' +
      '</section>' +

      '<section class="u2d-card u2d-faq pw-faq">' +
        '<details>' +
          '<summary><span class="u2d-fqh"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>' + T("抢算力秘籍 & 为什么不用代付 Gas") + '</span></summary>' +
          '<p class="note">' + T("① 为什么在这里抢快这么多？普通入口到点才授权+投入（弹 2 次钱包确认，还要等慢速 Gas 估算），白白慢 5–10 秒。本页支持提前一次授权最大额度、跳过估算、默认拉满最高规格 6,000 gwei（≈1.38 DAI，比 60 gwei 抢跑脚本高 100 倍）直接插队，开抢瞬间 1 次确认稳抢区块头排。") + '</p>' +
          '<p class="note">' + T("② 官方什么时候放额度？每天北京时间 00:00 和 12:00 整点自动各释放 100 万 DAI 额度（全天 200 万 DAI），通常 1 分钟左右抢空，建议提前 3 分钟打开本页完成②最大额度授权，并留足 2.5 DAI 作最高规格 Gas 费。") + '</p>' +
          '<p class="note">' + T("③ 能不能代付 Gas 或帮我代抢？官方 PowerLedger 合约只有本人调用入口，谁签发交易算力就永久记在谁的地址上，第三方合约无法代抢。而且 Anubis 链原生 Gas 就是 DAI，钱包里本身就有 DAI，页面已自动帮你留足最高规格 Gas 费，无需托管私钥、0 手续费最安全。") + '</p>' +
          '<p class="note">' + T("④ 全程直连官方 PowerLedger 合约，本站 0 手续费、不经手任何资金；若极少数钱包自动覆盖 Gas 价，可在钱包确认页手动调高 Gas Price。") + '</p>' +
        '</details>' +
      '</section>' +
      '</div>' +
      (burnPreview ? '<div id="pw-pane-burn"' + (activeTab !== "burn" ? ' hidden' : '') + '></div>' : '') +
      '<div id="pw-pane-bond"' + (activeTab !== "bond" ? ' hidden' : '') + '></div>' +
    '</div>';

    bindEvents();
    walRpcState = "init"; walGuideOpen = false;
    paintLive();
    paintUserAndForm();
    fetchCap(true);
    if (A.bondClaimUI) A.bondClaimUI.init(pageId, account);
    if (burnPreview) {
      paintBurnPane();
      fetchBurnPool();
      fetchLgnsPrice();
      burnPollT = setInterval(function () {
        if (!A.isCurrent(pageId)) { clearInterval(burnPollT); return; }
        if (!document.hidden) {
          fetchBurnPool(true);
          if (A.bondClaimUI) A.bondClaimUI.refreshSilent();
        }
      }, 15000);
    }
    pingPrivateRpc();
    refreshWalletRpc(false);
    if (account) { fetchUser(); if (burnPreview) fetchBurnUser(); }

    if (!known) {
      Promise.resolve().then(function () { return K().silentAccount(); }).then(function () {
        if (!A.isCurrent(pageId)) return;
        var real = String(K().account() || "").toLowerCase() || null;
        if (real && real !== account) setAcct(real);
      }, function () {});
    }

    tickT = setInterval(onTick, 100);
  };
})();
