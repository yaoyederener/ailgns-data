// ⚡ 抢算力加速专页（#/power）：每天北京时间 00:00 / 12:00 官方 PowerLedger 各释放 100 万 DAI 算力额度
// 四重实测提速：① 抢前提前授权 DAI（把 2 次钱包确认压成开抢瞬间 1 次）② 高 Gas 插队档位（实测 Anubis 链区块严格按 gasPrice 降序打包，仅多花 ~0.02–0.06 DAI）
// ③ 服务器 + 链上精准校时倒计时与归零秒弹（主按钮同步倒计时，明确告诉客户几点几分点哪里）④ 跳过慢速 estimateGas（预填 350,000 安全气量）+ 实时剩余额度尾盘一键贴额
(function () {
  "use strict";

  var A = window.AIL;
  var DAI    = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var AILGNS = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
  var LEDGER = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b";
  var LENS   = "0xa69a60b8d97d43031c00f16742eb6989553796fc";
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
    deposited: "0xf92c8133"
  };
  var SLOT_MS = 12 * 3600 * 1000;
  var BJ_OFF  = 8 * 3600 * 1000;
  var GAS_LIMIT_HEX = "0x55730"; // 350,000 gas（实测 71 笔成功 participate 峰值 229,704，多留 52% 安全裕量，跳过慢速 estimateGas）
  var GAS_KEEP_WEI  = 10n ** 17n; // 0.10 DAI，保证 250 gwei 极速插队也绝不因 Gas 不足报错
  var REUSE_APP_WEI = 100000n * (10n ** 18n); // 10 万 DAI 充裕授权（老玩家可选免下次再授）
  var TIERS = [
    { id: "std",   gwei: 15,  name: "普通",    tag: "",     cost: "≈0.003 DAI" },
    { id: "fast",  gwei: 80,  name: "🚀 加速", tag: "推荐", cost: "≈0.018 DAI" },
    { id: "turbo", gwei: 150, name: "⚡ 极速", tag: "",     cost: "≈0.035 DAI" },
    { id: "max",   gwei: 250, name: "🔥 顶格", tag: "",     cost: "≈0.058 DAI" }
  ];

  var pageId = 0, account = null, busy = false, hooked = false;
  var cap = null, user = null;
  var clockOff = 0; // serverNowMs - Date.now()
  var amtStr = "", tierId = "fast", appMode = "exact", autoFire = false, firedSlot = 0;
  var sayMsg = "", sayKind = "", sayTx = "";
  var tickT = 0, pollT = 0, polling = false, lastSec = -1;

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
    return TIERS[1];
  }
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
      if (!amtStr && user.dai > GAS_KEEP_WEI) {
        amtStr = fPlain(user.dai - GAS_KEEP_WEI);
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
    if (A.isCurrent(pageId)) {
      paintUserAndForm();
      if (account) fetchUser();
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
    var hasAllow = !!(user && amt > 0n && user.allow >= amt);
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
        ? T("链上实时同步 · 额满即止 · 选 80/150 gwei 插队抢头排")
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
      var alTxt  = user ? (user.allow >= REUSE_APP_WEI / 2n ? T("充裕") : f(user.allow, 2)) : "…";
      var powWei = user ? (user.activePow + user.pendingPow) : 0n;
      var powTxt = user ? f(powWei, 1) : "…";
      var needDai = user && user.dai < 10n ** 18n && user.ail > 0n;
      box.innerHTML = '<div class="pw-stats">' +
        '<div><span>' + T("钱包 DAI") + '</span><b>' + daiTxt + '</b></div>' +
        '<div><span>' + T("已授权 DAI") + '</span><b class="' + (user && user.allow > 0n ? "ok" : "") + '">' + alTxt + '</b></div>' +
        '<div><span>' + T("我的算力") + '</span><b>' + powTxt + '</b></div>' +
        '</div>' +
        '<div class="pw-ufoot"><span class="mono pw-addr">' + A.short(account) + '</span>' +
        '<div class="pw-links">' +
        (needDai ? '<a class="pw-lk hi" href="#/otc">' + T("有 AiLGNS → 去 OTC 换 DAI") + '</a>' : '<a class="pw-lk" href="#/otc">' + T("去 OTC 换 DAI") + '</a>') +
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
    var hasAllow = !!(user && amt > 0n && user.allow >= amt);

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

    // 尾盘贴额提示
    var fitEl = document.getElementById("pw-fit");
    if (fitEl) {
      if (open && cap && cap.remaining >= 10n ** 16n && amt > cap.remaining) {
        var safeWei = cap.remaining > 10n ** 16n ? (cap.remaining - 10n ** 15n) : cap.remaining;
        var safeStr = fPlain(safeWei);
        fitEl.hidden = false;
        fitEl.innerHTML = '<span>' + T("⚡ 当前仅剩") + ' <b>' + f(cap.remaining, 2) + ' DAI</b>，' + T("超出额度会失败") + '</span>' +
          '<button type="button" class="pw-fit-btn" data-fit="' + A.esc(safeStr) + '">' + T("一键改为") + " " + A.esc(safeStr) + " DAI</button>";
      } else {
        fitEl.hidden = true;
      }
    }

    // 步骤 ②：提前授权按钮 & 状态
    var appBtn = document.getElementById("pw-app-btn");
    var appOk  = document.getElementById("pw-app-ok");
    var appRow = document.getElementById("pw-app-row");
    var appTip = document.getElementById("pw-app-tip");
    if (appBtn && appOk && appRow) {
      if (hasAllow) {
        appBtn.hidden = true;
        appRow.hidden = true;
        if (appTip) appTip.hidden = true;
        appOk.hidden = false;
        appOk.innerHTML = '<b>✅ ' + T("提前授权已完成！") + '</b><span>' + T("已授") + " " + (user.allow >= REUSE_APP_WEI / 2n ? T("充裕额度") : f(user.allow, 2) + " DAI") + T(" · 现在只需盯紧下方按钮倒计时，归零立刻点！") + '</span>';
      } else {
        appOk.hidden = true;
        appRow.hidden = false;
        if (appTip) appTip.hidden = false;
        appBtn.hidden = false;
        appBtn.disabled = busy;
        appBtn.className = "pw-app-btn" + (hasAmt ? " hot" : "");
        var appTarget = appMode === "reuse" ? T("充裕额度（10万 DAI）") : (amt > 0n ? f(amt, 2) + " DAI" : "DAI");
        appBtn.textContent = busy ? T("正在处理…") : ("🔓 " + T("现在就提前授权") + " " + appTarget);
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
    var amt = parseAmt();
    if (amt <= 0n && appMode !== "reuse") {
      say(T("请先填写要投入的 DAI 数量"), "bad");
      var inp = document.getElementById("pw-amt"); if (inp) { try { inp.focus(); } catch (e) {} }
      return;
    }
    var target = appMode === "reuse" ? (amt > REUSE_APP_WEI ? amt : REUSE_APP_WEI) : amt;
    busy = true; say(T("正在准备提前授权 DAI…"), ""); paintStepsAndForm();
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var curA = String(K().account() || "").toLowerCase();
      if (curA && curA !== account) setAcct(curA);
      return K().send(DAI, SEL.approve + u(LEDGER) + u(target), function (m) { say(m, ""); },
        T("提前授权 DAI 给官方算力合约（") + (appMode === "reuse" ? T("充裕额度") : f(target, 2) + " DAI") + "）");
    }).then(function () {
      busy = false;
      var w = winOf(nowSync());
      say("✅ " + T("提前授权成功！不会扣币。请盯住下方大按钮倒计时，") + w.targetTxt + T(" 归零那一刻立刻点它！"), "ok");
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
    var needGasWei = 350000n * BigInt(t.gwei) * 1000000000n;
    if (user && user.dai >= amt && (user.dai - amt) < needGasWei && user.nativeGas < needGasWei) {
      say(T("请至少留出 0.10 DAI 作为极速插队 Gas 费（可点「留 Gas 全投」）"), "bad");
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
        say(T("检测到尚未提前授权 DAI，正在补做授权（下次建议开抢前先点②）…"), "");
        return K().send(DAI, SEL.approve + u(LEDGER) + u(amt), function (m) { say(m, ""); }, T("授权这一次要投的 DAI（") + f(amt, 2) + " DAI）");
      });
    }).then(function () {
      var eth = A.wallet.get();
      var tx = {
        from: account,
        to: LEDGER,
        data: SEL.participate + u(amt),
        gas: GAS_LIMIT_HEX,
        gasPrice: "0x" + (BigInt(t.gwei) * 1000000000n).toString(16)
      };
      say("⚡ " + T("直连官方 PowerLedger 合约 · 请在钱包立刻点确认") + "（" + t.gwei + " gwei " + T("插队") + "）", "");
      return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [tx] });
    }).then(function (hash) {
      say("🚀 " + T("已广播上链（") + t.gwei + " gwei" + T("），正在等待区块确认…"), "", String(hash));
      return A.wallet.waitOn("anubis", String(hash)).then(function () { return String(hash); });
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
    if (!A.isCurrent(pageId)) { clearInterval(tickT); clearTimeout(pollT); return; }
    var ms = nowSync(), w = winOf(ms), open = isWindowOpen();
    paintClockDom(ms, w, open);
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
      var ref = e.target.closest("#pw-ref");
      if (ref) { fetchCap(true); if (account) fetchUser(); return; }
      var pct = e.target.closest("[data-pct]");
      if (pct) {
        if (!user || user.dai <= 0n) { say(T("请先连接钱包并确认钱包有 DAI"), "bad"); return; }
        var p = Number(pct.getAttribute("data-pct"));
        var maxSpend = user.dai > GAS_KEEP_WEI ? (user.dai - GAS_KEEP_WEI) : 0n;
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
        tierId = tr.getAttribute("data-tier") || "fast";
        try { localStorage.setItem("pw:tier", tierId); } catch (x) {}
        Array.prototype.forEach.call(root.querySelectorAll("[data-tier]"), function (b) {
          b.classList.toggle("on", b.getAttribute("data-tier") === tierId);
        });
        paintStepsAndForm();
        return;
      }
      var am = e.target.closest("[data-amode]");
      if (am) {
        appMode = am.getAttribute("data-amode") || "exact";
        Array.prototype.forEach.call(root.querySelectorAll("[data-amode]"), function (b) {
          b.classList.toggle("on", b.getAttribute("data-amode") === appMode);
        });
        paintStepsAndForm();
        return;
      }
      if (e.target.closest("#pw-app-btn")) { doApprove(); return; }
      if (e.target.closest("#pw-go-btn"))  { doParticipate(false); return; }
    });
  }

  A.pages.power = function (id) {
    pageId = id;
    clearInterval(tickT); clearTimeout(pollT);
    busy = false; sayMsg = ""; sayKind = ""; sayTx = ""; autoFire = false; lastSec = -1;
    try { K().useMarket("ailgns"); } catch (e) {}
    try {
      var st = localStorage.getItem("pw:tier");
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
        if (!document.hidden && A.isCurrent(pageId)) { fetchCap(true); if (account) fetchUser(); }
      });
    }

    var tierHtml = TIERS.map(function (t) {
      return '<button type="button" class="pw-tier' + (t.id === tierId ? " on" : "") + '" data-tier="' + t.id + '">' +
        '<span class="pw-tn">' + T(t.name) + (t.tag ? '<em>' + T(t.tag) + '</em>' : '') + '</span>' +
        '<b>' + t.gwei + ' gwei</b>' +
        '<small>' + A.esc(t.cost) + '</small>' +
        '</button>';
    }).join("");

    A.app.innerHTML = '<div class="u2d pw" id="pw-root">' +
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
        '<div class="pw-sec-h"><b>' + T("① 投入 DAI 数量") + '</b><span class="pw-sec-tip">' + T("自动预留 0.10 DAI 当极速 Gas") + '</span></div>' +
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
          '<div class="pw-sec-h"><b>' + T("② 抢前提前授权 DAI") + '</b><span class="pw-sec-pill">' + T("关键提速步") + '</span></div>' +
          '<p class="pw-auth-note" id="pw-app-tip">' + T("现在就能先点授权，不会扣走你的币！做好这一步，开抢时只需点 1 次确认直接进场。") + '</p>' +
          '<div class="pw-app-row" id="pw-app-row">' +
            '<span class="pw-app-lb">' + T("授权额度：") + '</span>' +
            '<button type="button" class="pw-chip on" data-amode="exact">' + T("本次金额") + '</button>' +
            '<button type="button" class="pw-chip" data-amode="reuse">' + T("充裕额度（免下次重授）") + '</button>' +
          '</div>' +
          '<button type="button" class="pw-app-btn" id="pw-app-btn">🔓 ' + T("现在就提前授权 DAI") + '</button>' +
          '<div class="pw-app-ok" id="pw-app-ok" hidden></div>' +
        '</div>' +

        '<div class="pw-sec-h pw-mt"><b>' + T("③ 选加速档位 · 到点点这里开抢") + '</b><span class="pw-sec-tip">' + T("链上按 Gas 从高到低打包") + '</span></div>' +
        '<div class="pw-tiers">' + tierHtml + '</div>' +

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
          '<p class="note">' + T("① 为什么在这里抢快这么多？普通入口到点才授权+投入（弹 2 次钱包确认，还要等慢速 Gas 估算），白白慢 5–10 秒。本页支持提前授权、跳过估算、直传 80–250 gwei 插队，开抢瞬间 1 次确认直接进头排。") + '</p>' +
          '<p class="note">' + T("② 官方什么时候放额度？每天北京时间 00:00 和 12:00 整点自动各释放 100 万 DAI 额度（全天 200 万 DAI），通常 1 分钟左右抢空，建议提前 3 分钟打开本页完成②授权。") + '</p>' +
          '<p class="note">' + T("③ 能不能代付 Gas 或帮我代抢？官方 PowerLedger 合约只有本人调用入口，谁签发交易算力就永久记在谁的地址上，第三方合约无法代抢。而且 Anubis 链原生 Gas 就是 DAI，就算开 150 gwei 极速插队一笔也只需约 0.035 DAI（不到 4 分钱），你钱包里本身就有 DAI，完全不需要托管私钥或代付。") + '</p>' +
          '<p class="note">' + T("④ 全程直连官方 PowerLedger 合约，本站 0 手续费、不经手任何资金；若极少数钱包自动覆盖 Gas 价，可在钱包确认页手动调高 Gas Price。") + '</p>' +
        '</details>' +
      '</section>' +
    '</div>';

    bindEvents();
    paintLive();
    paintUserAndForm();
    fetchCap(true);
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
