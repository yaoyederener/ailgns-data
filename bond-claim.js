// 🎫 抢销毁债券（#/power?tab=bond）：2026-12-29 起暂停收新单，这一页只留一个「全额取回押金」按钮。
// 页面上不挂余额：点按钮的那一刻才去合约里读，读到多少取多少，这样页面上就没有会过时的数字。
// 押金在不能升级的合约里，只有本人能取；直接读合约、直接请钱包发交易，后台停了也能取。
// 后台 functions/api/bond-claim.js 的 INTAKE_PAUSED 同时拒收；离线签名页 bond7702-signer.html 换成了停用说明。原来的页面在 git 记录 20b15973。
(function () {
  "use strict";

  var A = window.AIL, F = A.flow("pw-pane-bond", paint), T = F.T;
  var POOL = "0xca8dea976aee6122a80ef06b34a8ecc8f124f0e7";
  var SEL = { avail: "0xa0821be3", withdraw: "0x2e1a7d4d" };   // availableBalance(address) 现在能取多少 / withdraw(uint256) 只会转回给本人
  var last = {};   // 每个钱包上一笔取款在第几个区块：比它旧的回答不要

  function fmtN(n, d) {
    var v = Number(n || 0);
    return isFinite(v) ? v.toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d === undefined ? 2 : d }) : "—";
  }
  // 只舍不入：0.0000001 写成「不到 0.01」，不写成 0
  function dai(v) {
    if (v > 0n && v < 10n ** 16n) return T("不到 0.01");
    var c = v / 10n ** 16n;
    return (c / 100n).toLocaleString("en-US") + "." + String(c % 100n).padStart(2, "0");
  }

  // 这个钱包现在能取多少。有没有交易还没上链，另外问一次答出余额的那个节点（问不到就算了，不能因为它取不了钱）
  function look(a) {
    return F.read(function (n) {
      return [["eth_call", [{ to: POOL, data: SEL.avail + a.slice(2).padStart(64, "0") }, n]]];
    }, function (x) { return /^0x[0-9a-fA-F]{64}$/.test(x[0]); }).then(function (x) {
      if (!x || x.n < (last[a] || 0)) throw { say: T("没读到你的押金，可能是网络卡了。"), kind: "bad" };
      return F.one(x.k, [["eth_getTransactionCount", [a, "latest"]], ["eth_getTransactionCount", [a, "pending"]]]).then(function (q) {
        return { avail: BigInt(x.r[0]), queue: !!(q && q[0] && q[1]) && Number(q[1]) > Number(q[0]) };
      });
    });
  }

  // 切到 Anubis 链 → 现读这个钱包能取多少 → 马上请本人在钱包里确认，读到多少取多少 → 等上链
  function takeBack(me) {
    F.say(me, T("正在读取你的押金…"));
    return F.ready(me).then(function () { return look(me.a); }).then(function (r) {
      F.same(me);
      if (r.avail === 0n) throw { say: T("没有读到能取的押金。存过的话，换成当时存的那个钱包，或者过几分钟再点一次。") };   // 不下「没有押金」的结论：可能正锁在这一轮里，节点也可能都停在存钱以前
      if (r.queue) throw { say: T("这个钱包有一笔交易还没上链，后面的都要排在它后面。等它上链了再点一次。") };   // 多半就是上一次点的取款（刷新过页面、在别的页面点过也认得）
      me.amt = r.avail;
      // 平时用 6.9 万 gas，给到 15 万；20 gwei，一笔约 0.0014 DAI（链上最低收 12 gwei）
      return F.send(me, { to: POOL, data: SEL.withdraw + r.avail.toString(16).padStart(64, "0"), gas: "0x249f0", gasPrice: "0x4a817c800" }, T("请在钱包里点确认，把押金取回来。"));
    }).then(function (r) {
      last[me.a] = Math.max(last[me.a] || 0, Number(r.blockNumber) || 0);
      if (r.status !== "0x1") throw { say: T("这一笔在链上没有成功，没有动到押金。过一会儿再点一次。"), kind: "bad" };
      return T("取回了 {a} DAI，已经在你的钱包里。").replace("{a}", dai(me.amt)) + T("要是还有没取到的（比如正锁在这一轮里），过几分钟再点一次。");
    });
  }

  function paint() {
    var box = document.getElementById("pw-pane-bond"), sub = document.getElementById("pw-tab-bond-sub"), r = F.run, on = !!(r && r.on);
    if (sub) sub.textContent = T("暂停收新单");
    if (!box || !A.isCurrent(F.page)) return;
    var html = '<section class="u2d-card pw-card" id="pwbc-paused"><div class="pw-sec-h"><b>' + T("抢销毁债券已暂停收新单") + '</b></div>' +
      '<p class="pwb-sd">' + T("现在不收押金，也不收授权码。存过的押金随时可以全额取回。") + '</p>' +
      '<p class="pwb-sd">' + T("存过押金的，连上当时那个钱包就能取回。") + '</p>' +
      (on && r.amt > 0n ? '<div class="pwb-bal-pill"><span>' + T("正在取回") + ' · ' + A.short(r.a) + '</span><b>' + dai(r.amt) + ' DAI</b></div>' : '') +
      '<div class="pwb-acts"><button type="button" class="pwb-cta" id="pwbc-wd-btn"' + (on ? ' disabled' : '') + '>' + T("全额取回押金") + '</button></div>' +
      F.note("back") +
      '<p class="pwb-subnote">' + T("排过队的不用另外操作：押金取走，排队的票就用不了了。") + '</p></section>';
    if (box._h !== html || !box.firstChild) { box._h = html; box.innerHTML = html; }   // 内容没变就不重画，免得正要点的按钮被换掉
  }

  A.bondClaimUI = {
    init: function (id) {
      var box = document.getElementById("pw-pane-bond");
      if (box && !box._bc) { box._bc = true; box.addEventListener("click", function (e) { if (e.target.closest("#pwbc-wd-btn")) F.start("back", takeBack); }); }
      F.init(id);
    },
    setAccount: F.setAccount,
    tick: function () {},
    refreshSilent: function () {},
    onActivate: F.onActivate,
    renderAdminCard: function (container, adminKey) {
      if (!container || !adminKey) return;
      fetch("/api/bond-claim?admin=panel", { cache: "no-store", headers: { "x-key": adminKey } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || !d.ok || !container) return;
          var p = d.pool || {}, qf = (d.queues && d.queues.fixed) || [], qb = (d.queues && d.queues.bond) || [];
          var hb = d.hb || null;
          var hbAge = hb && hb.ts ? Math.max(0, Math.round((Date.now() - Number(hb.ts)) / 1000)) : -1;
          var hbTxt = !hb ? "⏳ 待守护进程首次心跳" : (hbAge <= 300 ? ("🟢 24h 债券引擎在线（" + hbAge + "秒前 · " + (hb.dryRun ? "演练" : "实盘") + "）") : ("🔴 心跳超时 " + hbAge + " 秒"));
          container.innerHTML =
            '<section class="u2d-card pw-card" style="margin-top:14px">' +
              '<div class="pwb-adm-hd"><div><b>🎫 24h 销毁债券自动抢领池 · 监控总览</b><p class="muted">' + A.esc(hbTxt) + '</p></div>' +
              '<a class="pw-node-btn ghost" href="#/power?tab=bond">打开客户页 →</a></div>' +
              '<div class="pwb-adm-kpis" style="margin-top:10px">' +
                '<div class="u2d-card pw-card pwb-akpi"><span class="pwb-ak-l">⛽ 债券独立热中继余额</span><b class="pwb-ak-v">' + (p.relayerDai !== undefined ? fmtN(p.relayerDai, 2) + " DAI" : "—") + '</b><p class="pwb-ak-s mono">' + A.esc(p.relayer || "") + '</p></div>' +
                '<div class="u2d-card pw-card pwb-akpi"><span class="pwb-ak-l">💰 1.5% 平台可提收益</span><b class="pwb-ak-v ok-txt">' + (p.protocolFeeCreditDai !== undefined ? fmtN(p.protocolFeeCreditDai, 4) + " DAI" : "—") + '</b><p class="pwb-ak-s">客户托管押金：' + (p.totalUserBalancesDai !== undefined ? fmtN(p.totalUserBalancesDai, 2) + " DAI" : "—") + ' · ' + (p.invariantOk ? "✅ 守恒" : "—") + '</p></div>' +
              '</div>' +
              '<div class="pwb-adm-hstats" style="margin-top:10px">' +
                '<span>🌊 固定价排队：<b>' + qf.length + '/40 户</b></span>' +
                '<span>⚡ 涡轮债排队：<b>' + qb.length + '/40 户</b></span>' +
                '<span>主池：<a class="mono" href="#/scan/address/' + A.esc(d.poolAddr || "") + '">' + A.short(d.poolAddr || "") + '</a></span>' +
                '<span>7702 委托：<a class="mono" href="#/scan/address/' + A.esc(d.delegateAddr || "") + '">' + A.short(d.delegateAddr || "") + '</a></span>' +
              '</div>' +
            '</section>';
        }).catch(function () {});
    }
  };
})();
