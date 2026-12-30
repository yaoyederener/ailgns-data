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
  var walRpcState = "init", walAuto = false, walGuideOpen = false, walGuideTab = "", walHookedEth = null;
  var activeTab = "dai"; // "dai" | "burn" | "ailgns" | "bond"
  var privPingMs = null;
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
  var tickT = 0, pollT = 0, bondPollT = 0, polling = false, lastSec = -1;

  function K() { return A.otcKit; }
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function u(v) { return K().u256(v); }
  function bi(x) { try { return BigInt(x || "0"); } catch (e) { return 0n; } }
  function f(wei, d) {
    var v = Number(wei || 0n) / 1e18;
    return v.toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d === undefined ? 2 : d });
  }
  function rfAmt(wei) { return (Number(wei) / 1e18).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 }); } // 有人只存了 0.064：只留两位会少显示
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

  // 这一笔拿到多少算力：看官方合约留下的那条「投入成功」记录（投了多少、拿到多少），读不出来就是 0，不乱写
  function gained(r) {
    try {
      var l = ((r && r.logs) || []).filter(function (x) { return x.address.toLowerCase() === LEDGER.toLowerCase() && x.topics[0] === "0x41fd86243836b698405554ae311d223dec7e355200f05fd658fb3adffe567668"; })[0];
      return l ? BigInt("0x" + l.data.slice(66, 130)) : 0n;
    } catch (e) { return 0n; }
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
    var was = account;
    account = a ? String(a).toLowerCase() : null;
    if (account) { try { localStorage.setItem("pw:last", account); } catch (e) {} }
    user = null;
    if (account !== was) rfReset();   // 换了钱包：上一个钱包的押金和提示马上清掉
    if (A.isCurrent(pageId)) {
      paintUserAndForm();
      if (account) fetchUser();
      fetchRefund();
      if (A.bondClaimUI) A.bondClaimUI.setAccount(account);
      if (A.burnHelperUI) A.burnHelperUI.setAccount(account);
      if (A.ailgnsBurnUI) A.ailgnsBurnUI.setAccount(account);
      if (A.wins) A.wins(activeTab, account);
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
      if (curA && curA !== account) setAcct(curA);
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
          data: SEL.participate + u(amt) + "61696c67",   // 末尾的 "ailg"：官方合约不看它（12-30 按今晚 0 点试跑过，拿到的算力一样），只为了在链上数得出本站帮客户抢到了几笔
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
      return A.wallet.waitOn("anubis", res.hash).then(function (r) { return { hash: res.hash, pow: gained(r) }; });
    }).then(function (o) {
      busy = false;
      amtStr = "";
      say("🎉 " + (o.pow > 0n ? T("抢到了！投入 {n} DAI，拿到 {a} 算力。").replace("{n}", f(amt, 2)).replace("{a}", f(o.pow, 2)) : T("抢算力成功！") + " " + f(amt, 2) + " DAI " + T("已投入官方算力合约。")), "ok", o.hash);
      fetchCap(true);
      fetchUser();
    }).catch(function (e) {
      busy = false;
      var raw = String((e && e.message) || e || "");
      if (/daily DAI deposit cap|cap reached/i.test(raw)) {
        say("⚠️ " + T("这一场没抢到，你的 DAI 没有动。技术人员会继续升级优化，下一场北京时间 00:00 / 12:00 接着来！"), "bad");
      } else if (/交易被链上拒绝|reverted/i.test(raw)) {
        say("⚠️ " + T("这一场没抢到，你的 DAI 没有动，只扣了矿工费。技术人员会继续升级优化，下一场北京时间 00:00 / 12:00 接着来！"), "bad");
      } else {
        say(K().niceError(e), "bad");
      }
      fetchCap(true);
      fetchUser();
      paintStepsAndForm();
    });
  }

  function onTick() {
    if (!A.isCurrent(pageId)) { clearInterval(tickT); clearTimeout(pollT); clearInterval(bondPollT); return; }
    var ms = nowSync(), w = winOf(ms), open = isWindowOpen();
    paintClockDom(ms, w, open);
    if (A.bondClaimUI) A.bondClaimUI.tick();
    if (autoFire && window.AIL_WALLET) window.AIL_WALLET.t = Date.now();   // 勾了「归零自动弹钱包」在等的，别让「自动换新版」把页面刷掉（刷掉就不会弹了）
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
        var x = String(res || "").toLowerCase(); return { state: x === PROBE_RES || x === "0x61696c676e732d6175746f" ? "priv" : "other", auto: x !== PROBE_RES };   // 后一个是「债券自动领」的节点 ailgns.dev/api/rpc，也是本站的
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
      T("回到欧易钱包首页 → 点左上角的九宫格 → 在「基础设置」里点「自定义网络」"),
      T("点「Anubis」那一行，把「RPC URL」换成 https://rpc.ailgns.dev，点「确认」"),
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
        ws.innerHTML = '<span>✅ ' + T(walAuto ? "实测：钱包已连本站的自动领节点，也是直连，不用再换" : "实测：钱包当前已连本站私人专线（rpc.ailgns.dev）") + '</span><button type="button" class="pw-wchk" id="pw-rpc-chk">' + T("重测") + '</button>';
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
      walRpcState = r.state; walAuto = !!r.auto;
      if (r.state === "priv") {
        walGuideOpen = false;
        if (showFeedback) nodeSay("✅ " + T(walAuto ? "实测：钱包已连本站的自动领节点，也是直连，不用再换" : "实测已连上本站私人专线（rpc.ailgns.dev）！开抢交易将直连高速节点。"), "ok");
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
        walRpcState = probe.state; walAuto = !!probe.auto;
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

  function fmtGweiWan(g) {
    var n = Number(g || 0);
    if (!n) return "—";
    return n >= 10000 ? ((n / 10000).toFixed(1).replace(/\.0$/, "") + T("万 gwei")) : (n.toLocaleString("en-US") + " gwei");
  }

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

  // ---------- 「LGNS 销毁拼车」已下线（站长 2026-12-29），这里只留取回押金 ----------
  // 押金在不能升级的合约里，只有本人能取。直接读合约、直接发交易，不经过后台接口，后台停了也能取。
  var RF_POOL = "0x3c199589131fc69c34bc0b753c5267103e068ad1";
  var rfBal = null, rfErr = false, rfBusy = "", rfSeq = 0, rfMsg = "", rfKind = "", rfTx = "", rfWho = "";

  function rfReset() { rfBal = null; rfErr = false; rfMsg = ""; rfKind = ""; rfTx = ""; }
  function rfSay(msg, kind, tx) { rfMsg = msg || ""; rfKind = kind || ""; rfTx = tx || ""; paintRefund(); }

  // 5 个节点隔 1 秒问一个，谁先答出数就用谁的；全都没答出来才算没读到，15 秒后再问一遍
  function fetchRefund() {
    var who = account, seq = ++rfSeq, left = 5;
    if (!who) { rfBal = null; rfErr = false; paintRefund(); return; }
    var ask = [["eth_call", [{ to: RF_POOL, data: SEL.poolBal + who.slice(2).padStart(64, "0") }, "latest"]]];
    var got = function (rs) {
      if (seq !== rfSeq || !left) return;   // 中途换了钱包、又问了一次，或者已经有节点答出来了：这份不要
      var ok = /^0x[0-9a-fA-F]{64}$/.test(String(rs && rs[0]));
      if (ok) { left = 0; rfBal = BigInt(rs[0]); rfWho = who; } else if (--left) return;
      rfErr = !ok; paintRefund();
    };
    [0, 1, 2, 3, 4].forEach(function (k) {
      setTimeout(function () {
        if (seq !== rfSeq || !left) return;
        Promise.race([A.rpcMany(ask, k + 5), new Promise(function (r) { setTimeout(r, 8000); })]).then(got, got);
      }, k * 1000);
    });
  }

  // 只有存着押金的钱包看得到这张卡（#/power?tab=burn 现在是「自动抢」，那边「要满足什么条件」里写了怎么找到它）
  function paintRefund() {
    var box = document.getElementById("pw-refund");
    if (!box) return;
    var has = rfBal !== null && rfBal > 0n;
    if (!has && !rfMsg) { box.hidden = true; box._h = ""; box.innerHTML = ""; return; }
    var body;
    if (!account) {
      body = '<p class="pwb-sd">' + T("存过押金的，连上当时那个钱包就能取回。") + '</p>' +
        '<div class="pwb-acts"><button type="button" class="pwb-cta" id="pw-rf-conn">' + T("连接钱包") + '</button></div>';
    } else if (has) {
      body = '<div class="pwb-bal-pill"><span>' + T("可以取回") + ' · ' + A.short(account) + '</span><b>' + rfAmt(rfBal) + ' DAI</b></div>' +
        '<div class="pwb-acts"><button type="button" class="pwb-cta" id="pw-rf-go"' + (rfBusy === account ? " disabled" : "") + '>' + T("全额取回押金") + '</button></div>' +
        '<p class="pwb-subnote">' + T("每天 11:58:15 到 11:59:30（北京时间）不能取，其余时间都可以。") + '</p>';
    } else if (rfBal !== null) {
      body = rfKind === "ok" ? "" : '<p class="pwb-sd">' + A.short(account) + " · " + T("这个钱包没有押金。存过的话，换成当时那个钱包再看。") + '</p>' +
        (K().account() ? "" : '<div class="pwb-acts"><button type="button" class="pwb-cta" id="pw-rf-conn">' + T("连接钱包") + '</button></div>');
    } else if (rfErr) {
      body = '<p class="pwb-sd">' + T("没读到你的押金，可能是网络卡了。") + '</p>' +
        '<div class="pwb-acts"><button type="button" class="pwb-cta sec" id="pw-rf-re">' + T("再读一次") + '</button></div>';
    } else {
      body = '<p class="pwb-sd">' + T("正在读取你的押金…") + '</p>';
    }
    var html = '<div class="pw-sec-h"><b>' + T("LGNS 销毁拼车已下线") + '</b></div>' +
      '<p class="pwb-sd">' + T("不再收押金，也不再发车。") + '</p>' + body +
      (rfMsg ? '<div class="pw-say' + (rfKind ? " " + rfKind : "") + '"><span>' + A.esc(rfMsg) + '</span>' +
        (rfTx ? ' <a class="pw-txa" href="#/scan/tx/' + A.esc(rfTx) + '">' + T("查看链上记录") + ' →</a>' : "") + '</div>' : "");
    if (box._h !== html) { box._h = html; box.innerHTML = html; }   // 内容没变就不重画，免得正要点的按钮被换掉
    box.hidden = false;
  }

  function doRefund() {
    if (!account || rfBusy === account || rfBal === null || rfBal <= 0n) return;
    if (rfWho !== account) { fetchRefund(); return; }   // 这个数是别的钱包的：先重读，不拿它去取
    var who = account, amt = rfBal, now = who;   // who = 点按钮时的钱包；now = 提示该给哪个钱包看
    rfBusy = who; rfSay(T("正在发起，请在钱包里确认…"), "");
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var cur = String(K().account() || "").toLowerCase();
      if (!cur) throw new Error(T("请先连接钱包"));
      if (cur !== who) { now = cur; setAcct(cur); throw new Error(T("钱包里现在是另一个账户，已经换成它了。看清楚押金再点一次。")); }
      return K().send(RF_POOL, SEL.poolWithdraw + u(amt), function (m) { if (account === who) rfSay(m, ""); }, T("全额取回拼车押金"));
    }).then(function (h) {
      if (rfBusy === who) rfBusy = "";
      if (account === who) { rfBal = 0n; rfSay("✅ " + T("押金已经回到你的钱包") + "：" + rfAmt(amt) + " DAI", "ok", (h && h.transactionHash) || ""); }
      fetchUser();
      setTimeout(fetchRefund, 4000);   // 等几个区块再读，免得读到取之前的旧数
    }).catch(function (e) {
      if (rfBusy === who) rfBusy = "";
      if (account === now) rfSay(/LOCK_WINDOW/.test(String(e && e.message)) ? T("每天 11:58:15 到 11:59:30（北京时间）不能取，其余时间都可以。") : K().niceError(e), "bad"); else paintRefund();   // 中途换了钱包：别把上一个钱包的报错写到新钱包上
    });
  }

  function switchPwTab(tab) {
    activeTab = /^(bond|burn|ailgns)$/.test(tab) ? tab : "dai";
    try {
      var wantHash = activeTab === "dai" ? "#/power" : "#/power?tab=" + activeTab;
      if (location.hash !== wantHash && window.history && history.replaceState) {
        history.replaceState(null, "", wantHash);
      }
    } catch (e) {}
    var dPane = document.getElementById("pw-pane-dai");
    var bcPane = document.getElementById("pw-pane-bond"), brPane = document.getElementById("pw-pane-burn"), abPane = document.getElementById("pw-pane-ailgns");
    if (dPane) dPane.hidden = activeTab !== "dai";
    if (bcPane) bcPane.hidden = activeTab !== "bond";
    if (brPane) brPane.hidden = activeTab !== "burn";
    if (abPane) abPane.hidden = activeTab !== "ailgns";
    var root = document.getElementById("pw-root");
    if (root) {
      Array.prototype.forEach.call(root.querySelectorAll("[data-pwtab]"), function (b) {
        var on = b.getAttribute("data-pwtab") === activeTab;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
    }
    if (activeTab === "bond" && A.bondClaimUI) {
      A.bondClaimUI.onActivate();
    }
    if (activeTab === "burn" && A.burnHelperUI) A.burnHelperUI.onActivate();
    if (activeTab === "ailgns" && A.ailgnsBurnUI) A.ailgnsBurnUI.onActivate();
    if (A.wins) A.wins(activeTab, account);
  }

  function bindEvents() {
    var root = document.getElementById("pw-root");
    if (!root) return;
    root.addEventListener("input", function (e) {
      if (e.target && e.target.id === "pw-amt") {
        amtStr = e.target.value;
        paintStepsAndForm();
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
      if (e.target.closest("#pw-rf-conn")) {
        K().connect().then(function (a) { setAcct(a || K().account()); }).catch(function (err) { rfSay(K().niceError(err), "bad"); });
        return;
      }
      if (e.target.closest("#pw-rf-go")) { doRefund(); return; }
      if (e.target.closest("#pw-rf-re")) { rfErr = false; paintRefund(); fetchRefund(); return; }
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
              '<h2>🔥 LGNS 销毁拼车（已下线）· 站长后台</h2>' +
              '<p class="muted">2026-12-29 下线：不收押金、不发车。这里只看客户还有多少押金没取，以及用冷钱包提走服务费</p>' +
            '</div>' +
            '<div class="pwb-adm-hacts">' +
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
      if (d.retired) return { hbTone: "ok", hbHeadline: "⏹ 已下线，发车程序停着是正常的" };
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
      var pgSummary = d.retired
        ? "⏹ 已下线：网页不收押金、不收票，客户取钱照常"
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
          sayA("🎉 平台收益提取 " + weiToExactDec(amtW) + " DAI 已链上确认！", "ok", (h && h.transactionHash) || "");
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
          sayA("✅ 成功服务费率已更新为 " + (bps / 100).toFixed(2) + "%！", "ok", (h && h.transactionHash) || "");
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
    clearInterval(tickT); clearTimeout(pollT); clearInterval(bondPollT);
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
        if (!document.hidden && A.isCurrent(pageId)) { fetchCap(true); if (account) { fetchUser(); fetchRefund(); } refreshWalletRpc(false); }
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

    activeTab = ((/[?&]tab=(bond|burn|ailgns)(?:&|$)/i.exec(location.hash) || [])[1] || (/bond/.test(location.hash) ? "bond" : "dai")).toLowerCase();
    rfReset(); rfBusy = "";

    var tabsHtml = '<div class="pw-tabs cols4" role="tablist" aria-label="' + T("抢算力通道切换") + '">' +
      '<button type="button" role="tab" class="pw-tab' + (activeTab === "dai" ? " on" : "") + '" data-pwtab="dai" aria-selected="' + (activeTab === "dai" ? "true" : "false") + '">' +
        '<b>⚡ ' + T("DAI 抢算力") + '</b><small>00:00 / 12:00</small>' +
      '</button>' +
      '<button type="button" role="tab" class="pw-tab' + (activeTab === "burn" ? " on" : "") + '" data-pwtab="burn" aria-selected="' + (activeTab === "burn" ? "true" : "false") + '">' +
        '<b>🔥 ' + T("LGNS 销毁") + '</b><small>' + T("每天 11:59") + '</small>' +
      '</button>' +
      '<button type="button" role="tab" class="pw-tab' + (activeTab === "ailgns" ? " on" : "") + '" data-pwtab="ailgns" aria-selected="' + (activeTab === "ailgns" ? "true" : "false") + '">' +
        '<b>🔥 ' + T("AiLGNS 销毁") + '</b><small>' + T("每天 0 点") + '</small>' +
      '</button>' +
      '<button type="button" role="tab" class="pw-tab' + (activeTab === "bond" ? " on" : "") + '" data-pwtab="bond" aria-selected="' + (activeTab === "bond" ? "true" : "false") + '">' +
        '<b>🎫 ' + T("抢销毁债券") + '</b><small id="pw-tab-bond-sub">' + T("每小时整点") + '</small>' +
      '</button>' +
    '</div>';

    A.app.innerHTML = '<div class="u2d pw" id="pw-root">' +
      '<section class="u2d-card pw-card" id="pw-refund" hidden></section>' +
      tabsHtml +
      '<section class="pwn" id="pw-wins" hidden></section>' +   // 战绩条：wins.js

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
      '<div id="pw-pane-burn"' + (activeTab !== "burn" ? ' hidden' : '') + '></div>' +
      '<div id="pw-pane-ailgns"' + (activeTab !== "ailgns" ? ' hidden' : '') + '></div>' +
      '<div id="pw-pane-bond"' + (activeTab !== "bond" ? ' hidden' : '') + '></div>' +
    '</div>';

    bindEvents();
    walRpcState = "init"; walGuideOpen = false;
    paintLive();
    paintUserAndForm();
    fetchCap(true);
    if (A.bondClaimUI) A.bondClaimUI.init(pageId, account);
    if (A.burnHelperUI) A.burnHelperUI.init(pageId, account);
    if (A.ailgnsBurnUI) A.ailgnsBurnUI.init(pageId, account);
    if (A.wins) A.wins(activeTab, account);
    paintRefund();
    fetchRefund();
    bondPollT = setInterval(function () {
      if (!A.isCurrent(pageId)) { clearInterval(bondPollT); return; }
      if (document.hidden) return;
      if (A.bondClaimUI) A.bondClaimUI.refreshSilent();
      if (A.burnHelperUI) A.burnHelperUI.refreshSilent();
      if (A.wins) A.wins(activeTab, account);
      if (account && rfErr) fetchRefund();   // 押金没读到就接着读
    }, 15000);
    pingPrivateRpc();
    refreshWalletRpc(false);
    if (account) fetchUser();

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
