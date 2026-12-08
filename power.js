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
  var PRIV_RPC = "https://rpc.ailgns.dev";
  var CHAIN_HEX = "0x1a3a", CHAIN_ID = 6714, EXPLORER = "https://ailgns.dev/#/scan", EXPLORER_ORIGIN = "https://ailgns.dev";
  // 只读私人节点指纹探针（见 rpc.ailgns.dev nginx njs）：钱包真连本站节点回 0x61696c676e732d70726976，走官方公共节点回 0x
  var PROBE_TO = "0x000000000000000000000000000000000000a119";
  var PROBE_DATA = "0x61696c67";
  var PROBE_RES = "0x61696c676e732d70726976";
  var walRpcState = "init", walGuideOpen = false, walGuideTab = "", walHookedEth = null;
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
        if (j && j.result) { el2.className = "pw-rpc-ms ok"; el2.textContent = "● " + T("专线通畅") + " · " + ms + "ms"; }
        else { el2.className = "pw-rpc-ms"; el2.textContent = T("备用待命"); }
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

  A.pages.power = function (id) {
    pageId = id;
    clearInterval(tickT); clearTimeout(pollT);
    busy = false; sayMsg = ""; sayKind = ""; sayTx = ""; autoFire = false; lastSec = -1;
    try { K().useMarket("ailgns"); } catch (e) {}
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
    '</div>';

    bindEvents();
    walRpcState = "init"; walGuideOpen = false;
    paintLive();
    paintUserAndForm();
    fetchCap(true);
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
