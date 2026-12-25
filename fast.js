// ⚡ 极速预言家 #/fast（站长 2026-11-12 定稿，试运行，不宣传）
// 10 分钟一期，猜 0 到 9。票 = 新注册的纯数字 .ailgns 域名，1 DAI = 1 票。下注 = 给极速池转 0 个 DAI（只花 Gas），数据里带「ailgns-fast:数字:票数」。
// 这页只读 /api/fast，下注时才连钱包发一笔 0 DAI 转账；算账和发奖都不在这里。
(function () {
  var A = window.AIL, W = A.wallet, DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var SHOW_RES = true; /* 「资金池余额」那一行：站长 2026-11-14 说「显示资金池金额」，正式站也显示（本期没人下注时「本期奖池」是 0，容易被当成没钱） */
  try { window.AIL.wallets.onAccounts(function (a) { var x = a && a[0] ? String(a[0]).toLowerCase() : ""; if (x === acct) return; acct = x; eth = null; if (el("fx-main")) load(); }); } catch (e) { /* 老版本钱包模块没有这个入口 */ } // 钱包里换了账户：票数、记录换成新账户的
  var data = null, acct = "", eth = null, picks = [], qty = 1, busy = false, tick = 0, poll = 0, lastR = 0, mineOpen = false, doneOpen = {};
  /* 工单 #583（2026-11-30，老玩家）：「看中一个数字，点下注发现票不够 → 退出去买票 → 买完回来数字没了」「下注弹窗内一键补票」「预设票数模板」。
     ① 没票时点下注：不再跳去域名页，就在这一页弹出买票窗口（和「去买票」链接同一个窗口）；
     ② 去买票那一刻记个时间 keepT：之后 20 分钟内这一页不管重画几次（买票窗口关掉、买完回来都会重画），选好的数字和倍数都不清，再点一下就押；
     ③ 倍数加「5 倍 / 10 倍 / 20 倍」三个快捷按钮（超过这一期还能押的张数就按最多的算）。 */
  var keepT = 0;
  function stash() { keepT = Date.now(); }
  function buyHere() {
    stash();
    if (!A.useBundle) { location.hash = "#/names/batch"; return; }
    A.useBundle("names").then(function () {
      if (!A.nm || !A.nm.setDaily || !A.namesBatch) { location.hash = "#/names/batch"; return; }
      A.nm.setDaily(false); A.namesBatch.open({ tickets: true, stay: true });
    }, function () { location.hash = "#/names/batch"; });
  }
  /* 站长 2026-11-28：「优先显示域名昵称，没有域名的显示地址」→ 明细里的钱包先查主名字（A.nameOf，全站同一份缓存）：有名字显示名字，没有显示 0x1234…abcd。
     查到的记在 fxNm 里，页面每 10 秒重画时直接用，不会先闪一下地址再变名字 */
  var fxNm = {};
  function whoLabel(a) {
    var n = fxNm[a];
    if (!n) return esc(A.short ? A.short(a) : short(a));
    if (A.nameHtml && A.nameGen && (A.nameGen(a) || A.nameGen(n)) > 0) return A.nameHtml(a, n, "", A.nameGen(a) || A.nameGen(n));
    return '<span class="fx-dnm">' + esc(n) + "</span>";
  }
  function fillWho(root) {
    if (!A.nameOf) return;
    Array.prototype.forEach.call(root.querySelectorAll("[data-fxa]"), function (e) {
      var a = e.getAttribute("data-fxa"); if (a in fxNm) return;
      fxNm[a] = ""; // 查的时候先记成「没有」，同一个地址不重复查
      A.nameOf(a).then(function (n) {
        fxNm[a] = n || "";
        if (n) Array.prototype.forEach.call(document.querySelectorAll('[data-fxa="' + a + '"]'), function (x) { x.innerHTML = whoLabel(a); x.title = a; });
      }, function () { delete fxNm[a]; });
    });
  }
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function two(n) { return (n < 10 ? "0" : "") + n; }
  // 🔍 核对开奖（工单 #564–#566）：现场去链上读这个区块，把哈希换成 10 进制给客户看最后一位
  // 「用转换工具自己算」（站长 2026-11-30 选方案 A）：链到第三方 RapidTables，网址 ?x= 带上哈希，点开就是 10 进制结果。
  // 只能换成实测过「64 位哈希一位不差」的工具：很多转换器按小数算，会出 3.1e+76 这种、最后一位是错的（calculator.net、omnicalculator 都不行），客户会以为我们作弊
  var HEX2DEC = "https://www.rapidtables.com/convert/number/hex-to-decimal.html";
  function verifyDraw(b, d, r) {
    var m = document.createElement("div"); m.className = "modal";
    var url = "https://anubisscan.io/block/" + b;
    m.innerHTML = '<div class="modal-box fx-vf"><div class="card-head"><h2>🔍 怎么核对 ' + at(r) + ' 这一期</h2><button type="button" class="ghost" data-close style="padding:4px 12px">关闭</button></div><div class="fx-vfb-body"><p class="muted">读取中…</p></div></div>';
    document.body.appendChild(m);
    m.addEventListener("click", function (e) { if (e.target === m || e.target.closest("[data-close]")) m.remove(); });
    var body = m.querySelector(".fx-vfb-body");
    W.rpcOn("anubis", "eth_getBlockByNumber", ["0x" + b.toString(16), false]).then(function (blk) {
      if (!blk || !/^0x[0-9a-fA-F]{64}$/.test(String(blk.hash))) throw new Error("no block"); /* 区块哈希一定是 0x + 64 位：不是就当没读到（这串要放进网址和页面） */
      var hx = String(blk.hash), dec = "";
      try { dec = BigInt(hx).toString(10); } catch (e) { dec = ""; }
      var t = new Date(Number(blk.timestamp) * 1000), tm = two(t.getHours()) + ":" + two(t.getMinutes()) + ":" + two(t.getSeconds());
      var last = dec ? dec.slice(-1) : String(d), ok = !dec || Number(last) === d;
      body.innerHTML = '<ol class="fx-vf-ol">' +
        "<li><b>开奖区块</b><span>本期截止后，链上出的第一个区块：</span><b class=\"mono\">#" + b + "</b><span>（" + tm + " 出块）</span></li>" +
        "<li><b>它的哈希</b><span>区块浏览器上看到的就是这一串（16 进制，0x 开头、带字母）：</span><code class=\"mono fx-vf-h\">" + hx + '</code><button type="button" class="ghost fx-vf-cp">复制哈希</button></li>' +
        (dec ? "<li><b>换成 10 进制</b><span>同一个数，换成我们平常用的 10 进制：</span><code class=\"mono fx-vf-h\">" + dec.slice(0, -1) + '<b class="fx-vf-last">' + last + "</b></code></li>" : "") +
        "<li><b>看最后一位</b><span>10 进制的最后一位是 </span><b class=\"fx-vf-last\">" + last + "</b><span>，就是这一期的开奖数字（也就是哈希除以 10 的余数）。</span></li></ol>" +
        (ok ? "" : '<p class="nm-bad">算出来和本站记录的开奖数字对不上，请截图提工单。</p>') +
        '<div class="fx-vf-go"><a class="fx-vf-tool" href="' + HEX2DEC + "?x=" + hx + '" target="_blank" rel="noopener">用转换工具自己算&nbsp;↗</a><a class="fx-vf-scan" href="' + url + '" target="_blank" rel="noopener">去区块浏览器看&nbsp;↗</a></div>' +
        '<p class="note">转换工具是第三方网站（RapidTables），点开时哈希已经填好。往下滑到 Decimal 那一行，看最后一位是不是 <b>' + last + "</b>（后面的小字 10 是进制标记，不算）。</p>"; /* 手机上 RapidTables 第一屏只有输入框，结果在下面；窄屏时小字 10 可能被拆到下一行，所以认准 Decimal 那一行 */
      var cp = body.querySelector(".fx-vf-cp");
      if (cp) cp.onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(hx) : Promise.reject()).then(function () { cp.textContent = "已复制"; }, function () { cp.textContent = "请长按哈希复制"; }); };
    }).catch(function () {
      body.innerHTML = '<p class="muted">区块暂时没读到（网络慢）。也可以直接<a href="' + url + '" target="_blank" rel="noopener">去链上浏览器看这个区块&nbsp;↗</a>：把它的哈希（0x 开头那一串）换成 10 进制，最后一位就是开奖数字。换算可以用<a href="' + HEX2DEC + '" target="_blank" rel="noopener">这个转换工具&nbsp;↗</a></p>';
    });
  }
  function at(r) { var d = new Date((r + 1) * 600 * 1000); return two(d.getHours()) + ":" + two(d.getMinutes()); } // 这一期几点开奖（手机当地时间）
  function money(v) { return (Math.floor(Number(v || 0) * 100) / 100).toFixed(2); }
  function short(a) { return a.slice(0, 6) + "…" + a.slice(-4); }
  var stT = "", stBad = false;
  function say(t, bad) { stT = t || ""; stBad = !!bad; var s = el("fx-st"); if (s) { s.textContent = stT; s.className = "fx-st" + (stBad ? " bad" : ""); } }

  function load() {
    return fetch("/api/fast" + (acct ? "?a=" + acct : ""), { cache: "no-store" }).then(function (r) { return r.json().then(function (j) { if (!r.ok && !j.error) throw new Error("bad"); return j; }); }).then(function (j) {
      if (j.error) throw new Error(j.error);
      data = j; try { localStorage.setItem("fx:last", JSON.stringify(j)); } catch (e) {}
      paint();
    }).catch(function () { if (!data) { var b = el("fx-main"); if (b) b.innerHTML = '<p class="muted">数据没读出来，稍等几秒会自动再试。</p>'; } });
  }

  /* 🎟 刚买的票秒到账（站长 2026-11-14）：买票窗口付款成功后记在 localStorage 的 fx:pend = { a, target, n, t }，target = 账本追上后我应该有几张。
     账本还没追上（差 20 个区块）时，差的那几张先算进可押的票；这时下注在链上排在出票之后，两边账本都认。账本追上或过 3 分钟就作废。 */
  function pend() { try { var p = JSON.parse(localStorage.getItem("fx:pend") || "null"); return p && acct && p.a === String(acct).toLowerCase() && Date.now() - p.t < 180000 ? p : null; } catch (e) { return null; } }
  function extra() {
    var me = data && data.me, p = me && data.v2 ? pend() : null; if (!p) return 0;
    var x = p.target - me.left;
    if (x <= 0) { try { localStorage.removeItem("fx:pend"); } catch (e) { /* 删不掉也只是多留 3 分钟 */ } return 0; }
    return x;
  }
  function left() { return data && data.me ? data.me.left + extra() : 0; }
  // 站长 2026-11-17：赔率更正成「全包返 95%」后，页面上的数字不能再写死 1.9——跟着接口给的 payx 走（没开闸还是 1.9，开闸后 9.5）
  function PAYX() { return (data && data.payx) || 1.9; }
  function wf(k) { return String(+(PAYX() * (k || 1)).toFixed(2)); }
  /* 这一期我最多还能押几张：老票不限；新票每个钱包每期最多 cap2 张（站长 2026-11-14 定 100），已经押过的要扣掉 */
  function maxQ() {
    var me = data && data.me; if (!me) return 0;
    if (!data.v2 || !data.cap2) return me.left;
    var used = (me.bets || []).reduce(function (t, x) { return t + (x.st === "wait" && x.r === data.r ? (x.n2 || 0) : 0); }, 0);
    if (data.v4) { /* 老票 1.9、新票 9.5 分开以后：新票每期最多 cap2 张，1.9 的老票每期最多 capOld 张，各算各的 */
      var used3 = (me.bets || []).reduce(function (t, x) { return t + (x.st === "wait" && x.r === data.r ? (x.n3 || 0) : 0); }, 0);
      return (me.left1 || 0) + Math.min((me.left3 || 0) + extra(), Math.max(0, data.cap2 - used3)) + Math.min(me.left2 || 0, Math.max(0, (data.capOld || 0) - used));
    }
    return (me.left1 || 0) + Math.min((me.left2 || 0) + (me.left3 || 0) + extra(), Math.max(0, data.cap2 - used));
  }
  /* 这一期还能押几张 9.5 的新票（最老的纯数字票先用，所以要先扣掉）；没分开时返回 -1 */
  function newRoom() {
    var me = data && data.me; if (!me || !data.v4) return -1;
    var used3 = (me.bets || []).reduce(function (t, x) { return t + (x.st === "wait" && x.r === data.r ? (x.n3 || 0) : 0); }, 0);
    return Math.min((me.left3 || 0) + extra(), Math.max(0, data.cap2 - used3));
  }
  /* 多选数字（站长 2026-11-14）：选了 k 个数字，每个数字压一样多，所以每个数字最多 = 这一期还能押的 ÷ k */
  function maxPer() { return Math.floor(maxQ() / Math.max(1, picks.length)); }
  function dsText() { return picks.slice().sort().join("、"); }
  // 走势图。数据没变就不重画（页面每几秒刷新一次，重画会把客户滚到一半的位置弄丢）
  var trendSig = "";
  function paintTrend() {
    var sec = el("fx-trend"), box = el("fxt"); if (!sec || !box) return;
    var L = (data && data.trend) || [];
    if (L.length < 2) { sec.hidden = true; return; }
    sec.hidden = false;
    var sig = L.length + ":" + L[L.length - 1][0] + ":" + L[0][0];
    if (sig === trendSig && box.firstChild) return;
    var old = box.querySelector(".fxt-sc"), stay = old && old.scrollHeight - old.scrollTop - old.clientHeight > 40 ? old.scrollTop : -1; // 客户往上翻着看：位置不动；本来就在最下面：继续跟着最新的
    trendSig = sig;
    var miss = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], maxm = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], pts = [], rows = "", c;
    L.forEach(function (x, i) {
      var d = Number(x[1]), cells = "";
      for (c = 0; c < 10; c++) {
        if (c === d) { miss[c] = 0; cnt[c]++; cells += '<span class="hit"><b>' + d + "</b></span>"; }
        else { miss[c]++; if (miss[c] > maxm[c]) maxm[c] = miss[c]; cells += "<span>" + miss[c] + "</span>"; }
      }
      pts.push((d + 0.5) + "," + (i + 0.5));
      rows += '<div class="fxt-r' + ((i + 1) % 5 === 0 ? " g5" : "") + '"><i>' + at(x[0]) + "</i>" + cells + "</div>";
    });
    var head = '<div class="fxt-r fxt-h"><i>开奖</i>' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return "<span>" + n + "</span>"; }).join("") + "</div>";
    var foot = function (name, arr) { return '<div class="fxt-r fxt-f"><i>' + name + "</i>" + arr.map(function (n) { return "<span>" + n + "</span>"; }).join("") + "</div>"; };
    box.innerHTML = '<div class="fxt-sc">' + head + '<div class="fxt-b">' + rows +
      '<svg class="fxt-ln" viewBox="0 0 10 ' + L.length + '" preserveAspectRatio="none" aria-hidden="true"><polyline points="' + pts.join(" ") + '"/></svg></div>' +
      '<div class="fxt-ft">' + foot("出现次数", cnt) + foot("当前遗漏", miss) + foot("最大遗漏", maxm) + "</div></div>" +
      '<p class="fxt-n">共 ' + L.length + " 期（" + at(L[0][0]) + " – " + at(L[L.length - 1][0]) + "）· 可以上下滑动</p>";
    var sc = box.querySelector(".fxt-sc"); if (sc) sc.scrollTop = stay >= 0 ? stay : sc.scrollHeight;
  }
  function paint() {
    var box = el("fx-main"); if (!box || !data) return;
    if (!data.open) { box.innerHTML = '<p class="fx-closed">⏳ 还没开放。开放时会在这里直接能玩，不用做任何准备。</p>'; ["fx-draws", "fx-mine", "fx-done"].forEach(function (i) { if (el(i)) el(i).hidden = true; }); return; }
    var me = data.me, have = left(), v2 = !!data.v2; /* v2 = 新规则已生效（接口说了算） */
    var oldOn = v2 && (data.left1 > 0 || data.tk > 0 || data.carry > 0), myOld = v2 && me && me.left1 > 0; /* 还有没有老票在用 */
    var oldMine = myOld || !!(v2 && me && (me.bets || []).some(function (x) { return x.st === "wait" && x.r === data.r && x.n > (x.n2 || 0) + (x.n3 || 0); })); /* 我手里有老票 / 这一期押了老票：才给我看老奖池那一行 */
    if (!data.multi && picks.length > 1) picks = picks.slice(0, 1);
    if (qty > maxPer()) qty = Math.max(1, maxPer());
    var rk = v2 + ":" + !!data.v4 + ":" + PAYX() + ":" + !!data.oldVoid + ":" + data.cap2 + ":" + data.capd; if (ruleV2 !== rk) { /* 老票作废那一刻规则第 5 条要跟着换 */ ruleV2 = rk; var rb = el("fx-rules"), sb = el("fx-sub"); if (rb) rb.innerHTML = rulesH(v2); if (sb) sb.textContent = subT(v2); }
    var grid = "";
    for (var d = 0; d < 10; d++) grid += '<button type="button" class="fx-d' + (picks.indexOf(d) >= 0 ? " on" : "") + '" data-d="' + d + '"><b>' + d + "</b><i>" + (data.by[d] ? data.by[d] + " 票" : "还没人压") + (data.capd != null && (data.by[d] || 0) >= data.capd ? " · 满了" : "") + "</i></button>";
    box.innerHTML =
      (data.trial ? '<p class="fx-trial">🧪 预览演示：还没正式开始，现在下注<b>不发奖</b>，只用来看页面。</p>' : "") +
      '<div class="fx-hero"><p class="fx-t">本期 <b>' + at(data.r) + '</b> 开奖，还剩</p><p class="fx-clock" id="fx-clock">--:--</p>' +
      (v2 ? '<p class="fx-pot">猜中每张票发 <b>' + wf() + ' DAI</b></p><p class="fx-pot2">押 1 张猜中发 ' + wf() + ' DAI，押 10 张猜中发 <b>' + wf(10) + ' DAI</b>（1 张票 = 1 DAI）· 本期已压 ' + (data.tk + (data.tk2 || 0)) + " 票</p>" +
          (data.v4 && me && me.left2 > 0 ? '<p class="fx-res">你有 <b>' + me.left2 + "</b> 张 11 月 18 日前买的票，按买的时候的规则：猜中每张发 <b>" + data.payOld + " DAI</b>。" + (me.left3 > 0 ? "下注先用新买的票（" + me.left3 + " 张，每张 " + wf() + "），用完才用它们。" : "新买的票才是每张 " + wf() + " DAI。") + "</p>" : "") +
          (oldOn && oldMine ? '<p class="fx-res">你的老票（规则调整前买的）按老规则：本期老奖池 <b>' + money(data.pot) + " DAI</b>，已压 " + data.tk + " 张老票，猜中的按票数分。</p>" : "")
        : data.res && SHOW_RES
          ? '<p class="fx-pot">资金池 <b>' + money(data.res.dai) + " DAI</b></p>" +
            '<p class="fx-pot2">本期已压 ' + data.tk + " 票 · 本期可分 <b>" + money(data.pot) + " DAI</b>" + (data.carry > 0 ? "（含前面滚过来的 " + money(data.carry) + "）" : "") + "</p>" +
            '<p class="fx-res">资金池是<a href="#/scan/' + data.pool + '">链上实际余额</a>' + (data.res.ail > 0 ? "（另有 " + data.res.ail.toFixed(4) + " AiLGNS）" : "") + "。猜中的人按票数分「本期可分」那部分，不是分整个资金池。已卖出、还没下注的票有 <b>" + Number(data.left || 0).toLocaleString("en-US") + "</b> 张。</p>"
          : '<p class="fx-pot">本期奖池 <b>' + money(data.pot) + " DAI</b></p>" +
            '<p class="fx-pot2">' + (data.carry > 0 ? "其中 " + money(data.carry) + " DAI 是前面没人猜中滚过来的 · " : "") + "已压 " + data.tk + " 票</p>") +
      (v2 && data.res && SHOW_RES ? '<div class="fx-pool"><span class="fx-pool-l">💰 奖池</span><b class="fx-pool-n">' + money(data.res.dai + (data.transit || 0)) + ' DAI</b>' +
        '<a class="fx-pool-v" href="#/scan/' + data.pool + '">🔗 链上验证 ›</a>' +
        '' + (data.transit > 0 ? '<p class="fx-pool-t">其中 ' + money(data.transit) + ' DAI 是刚卖出的票款，正在转进奖池钱包（一般十几分钟内到），链上查到的会暂时少这么多。</p>' : "") + '<div class="fx-tags"><i>✅ 全额兑付</i><i>⚡ 中奖秒发 · 约 1 分钟到账</i></div></div>' : "") + "</div>" +
      '<div class="fx-me">' + (!acct ? '还不知道你是谁。<button type="button" class="fx-link" id="fx-conn">连接钱包看我的票</button>'
        : have > 0 ? "钱包 " + short(acct) + " 还有 <b>" + have + "</b> 张票" + (extra() > 0 ? "（刚买的 " + extra() + " 张已到账，现在就能押）" : "") + (myOld ? (me.left2 > 0 ? "（其中老票 " + me.left1 + " 张，先用老票）" : "（都是老票，按老规则）") : "") + (v2 ? ' <a class="fx-more" href="#/names/batch">＋ 买更多票</a>' : "")
        : v2 ? "钱包 " + short(acct) + " 现在<b>没有票</b>。注册任意域名就有票，付 5 DAI 就是 5 票（一次至少注册 2 个）。"
        : "钱包 " + short(acct) + " 现在<b>没有票</b>。注册一个纯数字域名就有票，付 5 DAI 就是 5 张。") + "</div>" +
      (acct && have <= 0 ? (v2 ? '<a class="fx-go" href="#/names/batch" id="fx-buy">去买票（批量注册，至少 2 个域名）</a>' : '<a class="fx-go" href="#/names">去买票（注册纯数字域名）</a>') : v2 ? '<a class="fx-go fx-go2" href="#/names/batch">🎟 注册域名买极速票（批量注册，至少 2 个）→</a>' : "") + /* 站长 2026-11-25：极速预言家一个注册入口，一直都在 */
      '<p class="fx-h">' + (data.multi ? "① 选数字（可以多选 0-9）" : "① 选一个数字") + '</p><div class="fx-grid">' + grid + "</div>" +
      (picks.length > 1 ? '<p class="note fx-mn">选了 ' + picks.length + " 个数字，押 1 倍 = " + picks.length + " 张票。开奖只开 1 个数字，所以最多只会中 1 个。" + (picks.length >= 10 ? "<b>10 个全选一定亏</b>：押 1 倍花 10 张，只拿回 " + wf() + "。" : "") + "</p>" : "") +
      '<p class="fx-h">② 押几倍<small class="fx-hs">1 倍 = 每个选中的数字押 1 张票</small></p><div class="fx-qty"><button type="button" id="fx-minus">−</button><b id="fx-n">' + qty + '</b><button type="button" id="fx-plus">＋</button><button type="button" class="fx-all" id="fx-all">全压</button></div>' +
      '<div class="fx-qks"><span>常用：</span><button type="button" class="fx-qk" data-q="5">5 倍</button><button type="button" class="fx-qk" data-q="10">10 倍</button><button type="button" class="fx-qk" data-q="20">20 倍</button></div>' +
      '<button type="button" class="fx-bet" id="fx-bet"></button><p class="fx-st" id="fx-st"></p>' +
      (v2 ? '<p class="note">猜中：每张票发 ' + wf() + ' DAI（本金 1 + 净赚 ' + String(+(PAYX() - 1).toFixed(2)) + '），换成 AiLGNS 自动转到你的钱包；不分别人的钱。猜不中：这几张票就用掉了。' + (myOld ? "你的老票猜中还按老规则分老奖池。" : "") + "</p>"
        : '<p class="note">猜中：和本期所有猜中的人按票数平分奖池，奖金换成 AiLGNS 自动转到你的钱包。猜不中：这几张票就用掉了。</p>');
    say(stT, stBad); betLabel(); clock();
    // 最近开奖
    paintTrend();
    var dr = el("fx-draws");
    if (dr) { dr.hidden = false; dr.querySelector(".fx-balls").innerHTML = data.draws.map(function (x) {
      /* 站长 2026-11-17：显示开奖区块哈希换算成数字的末 6 位，最后一位（开奖数字）高亮；点格子去链上浏览器看那个区块。接口没给尾数的老记录照旧只显示数字 */
      var tail = x.d != null && /^\d{6}$/.test(String(x.h || "")) && String(x.h).slice(-1) === String(x.d) ? String(x.h) : "";
      var inner = "<b>" + (x.d == null ? "…" : (tail ? '<small class="fx-tl">…' + tail.slice(0, 5) + "</small>" : "") + x.d) + "</b><i>" + at(x.r) + "</i>";
      // 工单 #564–#566（2026-11-30）：以前点格子直接跳区块浏览器，那里的哈希是 16 进制（0x…带字母），客户不会换算，对不上开奖数字。
      //   现在点格子先弹「怎么核对」：开奖区块、16 进制哈希、换成 10 进制后的完整数字、最后一位就是开奖数字，再给浏览器链接
      return tail && Number(x.b) > 0 ? '<button type="button" class="fx-ball fx-vfb" data-b="' + Number(x.b) + '" data-d="' + Number(x.d) + '" data-r="' + Number(x.r) + '">' + inner + '<em class="fx-vfh">🔍 点击核对</em></button>' : '<span class="fx-ball' + (x.d == null ? " wait" : "") + '">' + inner + "</span>";
    }).join("");
      dr.querySelectorAll(".fx-vfb").forEach(function (bt) { bt.onclick = function () { verifyDraw(Number(bt.getAttribute("data-b")), Number(bt.getAttribute("data-d")), Number(bt.getAttribute("data-r"))); }; });
    }
    // 我的下注
    var mb = el("fx-mine");
    if (mb) {
      var bets = (me && me.bets) || [];
      mb.hidden = !acct;
      // 站长 2026-11-16：只露最新 5 条，其余折叠。页面每 10 秒重画一次，所以把「展开没展开」记在 mineOpen 里，免得客户刚点开又自己合上
      var betRow = function (x) {
        var res = x.st === "wait" ? '<span class="fx-tag wait">等开奖</span>' : x.st === "win" ? '<span class="fx-tag win">中了 ' + money(x.pay) + " DAI" + (x.ail ? "，已发 " + x.ail + " AiLGNS" : data.trial ? "" : "，几分钟内到账") + "</span>" : '<span class="fx-tag lose">没中，开的是 ' + x.open + "</span>";
        return '<div class="fx-row"><span><b>' + at(x.r) + "</b> 期　压 <b>" + x.d + "</b>　" + x.n + " 票</span>" + res + "</div>";
      };
      mb.querySelector(".fx-list").innerHTML = bets.length ? bets.slice(0, 5).map(betRow).join("") + (bets.length > 5 ? '<details class="fx-older"' + (mineOpen ? " open" : "") + "><summary>展开更早的 " + (bets.length - 5) + " 条</summary>" + bets.slice(5).map(betRow).join("") + "</details>" : "") : '<p class="muted">还没有下注记录。</p>';
      var md = mb.querySelector(".fx-older"); if (md) md.ontoggle = function () { mineOpen = md.open; };
    }
    // 最近有人下注的几期
    var dn = el("fx-done");
    if (dn) {
      dn.hidden = !data.done.length;
      /* 🧾 站长 2026-11-28：「这里能不能详细一点，谁押注了什么，中了什么，多少金额」→ 每一期点开：每个钱包押了哪几个数字、各几票，
         谁中了、中了多少 DAI、已经发了多少 AiLGNS（点开看发奖交易）。地址显示成 0x1234…abcd，设了主名字的会自动换成名字。
         页面每 10 秒重画一次，点开了哪几期记在 doneOpen 里，免得刚点开又合上 */
      var detail = function (x) {
        var w = x.who; if (!w) return "";
        var mine = function (a) { return acct && a === acct ? "（我）" : ""; }, pay = {};
        (w.pays || []).forEach(function (p) { pay[p[0]] = p; });
        var by = {}, order = [];
        (w.bets || []).forEach(function (b) { if (!by[b[0]]) { by[b[0]] = []; order.push(b[0]); } by[b[0]].push(b); });
        order.sort(function (p, q) { return (pay[q] ? pay[q][1] : -1) - (pay[p] ? pay[p][1] : -1); }); // 中了的排前面，中得多的在前
        var rows = order.map(function (a) {
          var p = pay[a], got = p ? '<span class="fx-dwin">🎉 中 ' + money(p[1]) + " DAI" + (p[2] ? ' · <a href="#/scan/' + esc(p[3]) + '">已发 ' + p[2] + " AiLGNS ›</a>" : data.trial ? "" : "，待发") + "</span>" : "";
          return '<div class="fx-drow' + (p ? " win" : "") + '"><a class="fx-dwho" data-fxa="' + esc(a) + '" title="' + esc(a) + '" href="#/scan/' + esc(a) + '">' + whoLabel(a) + "</a>" + mine(a) + '<span class="fx-dbets">押 ' + by[a].map(function (b) { return '<b class="' + (b[1] === x.d ? "hit" : "") + '">' + b[1] + "</b>×" + b[2] + " 票"; }).join("、") + "</span>" + got + "</div>";
        }).join("");
        return '<div class="fx-det"><p class="fx-dh">开奖数字 <b>' + x.d + "</b> · " + order.length + " 个钱包押了 " + (x.tk + (x.tk2 || 0)) + " 票" + (order.length ? "" : "（本期没人押）") + "</p>" + rows +
          (order.length && !(w.pays || []).length ? '<p class="fx-dnone">没人押中 ' + x.d + "</p>" : "") + "</div>";
      };
      dn.querySelector(".fx-list").innerHTML = data.done.map(function (x) {
        var n2 = x.tk2 || 0;
        return '<details class="fx-dd" data-r="' + x.r + '"' + (doneOpen[x.r] ? " open" : "") + '><summary class="fx-row"><span><b>' + at(x.r) + "</b> 期　开 <b>" + x.d + "</b>　" + (x.tk + n2) + " 票" + (x.tk || !n2 ? "　" + (n2 ? "老奖池 " : "奖池 ") + money(x.pot) : "") + "</span>" + (x.winners ? '<span class="fx-tag win">' + x.winners + " 人中 ▾</span>" : '<span class="fx-tag wait">' + (x.tk || !n2 ? "没人中，滚存" : "没人中") + " ▾</span>") + "</summary>" + detail(x) + "</details>";
      }).join("");
      Array.prototype.forEach.call(dn.querySelectorAll(".fx-dd"), function (d) { d.ontoggle = function () { var r = d.getAttribute("data-r"); if (d.open) doneOpen[r] = 1; else delete doneOpen[r]; }; });
      fillWho(dn); // 钱包换成域名昵称
    }
  }
  function betLabel() {
    var b = el("fx-bet"); if (!b) return;
    var have = left(), secs = data ? data.ends - Date.now() / 1000 : 0;
    b.disabled = busy;
    b.textContent = busy ? "处理中…" : !acct ? "连接钱包再下注" : have <= 0 ? "没有票，先去买票" : !picks.length ? "先选数字" : "押 " + qty + " 倍，猜 " + dsText() + "（共 " + qty * picks.length + " 张票）";
    b.className = "fx-bet" + (!busy && (!acct || (have > 0 && picks.length)) ? " ready" : "");
    if (el("fx-n")) el("fx-n").textContent = qty;
    if (!busy && acct && have > 0 && picks.length && secs < 20 && secs > -5) say("本期快结束了，现在压多半会算到下一期。");
  }
  function clock() {
    var c = el("fx-clock"); if (!c || !data || !data.open) return;
    var s = Math.floor(data.ends - Date.now() / 1000);
    if (s <= 0) { c.textContent = "开奖中…"; if (lastR !== data.r) { lastR = data.r; setTimeout(load, 6000); } return; }
    c.textContent = two(Math.floor(s / 60)) + ":" + two(s % 60);
  }

  function connect() {
    return A.wallets.choose().then(function (p) { eth = p; return A.wallets.ask(eth, { method: "eth_requestAccounts" }); })
      .then(function (a) { acct = String(a[0]).toLowerCase(); return W.switchTo(eth, "anubis"); }).then(function () { return load(); });
  }
  function hexOf(txt) { return Array.prototype.map.call(new TextEncoder().encode(txt), function (b) { return b.toString(16).padStart(2, "0"); }).join(""); }
  function bet() {
    if (busy) return;
    if (!acct || !eth) { busy = true; betLabel(); say("请在钱包里点「连接」"); return connect().then(function () { busy = false; say(""); paint(); if (picks.length && left() > 0) bet(); /* 连上了、有票、数字也选好了：直接接着下注，不用再点一次 */ }, function (e) { busy = false; betLabel(); say((e && e.message) || "钱包没连上", true); }); }
    var have = left();
    if (have <= 0) return buyHere(); /* #583：没票就在这一页买，选好的数字留着 */
    if (!picks.length) return say("先在上面点一个数字。", true);
    if (data.v2 && maxQ() <= 0) return say("这一期你已经押满 " + data.cap2 + " 张了，每个钱包每期最多押 " + data.cap2 + " 张。等下一期再押。", true);
    var k = picks.length, ds = picks.slice().sort();
    if (maxPer() < 1) return say("票不够：选了 " + k + " 个数字，每个至少 1 张要 " + k + " 张票，你这一期最多还能押 " + maxQ() + " 张。少选几个数字，或者先去买票。", true);
    var n = Math.min(qty, maxPer()), tot = n * k, d = dsText(); /* n = 每个数字几张，tot = 一共几张 */
    /* 🛡 每个数字每期的总限额（站长 2026-11-30「按 20% 做」；lib/fast.js 的 CAPD_ROUND 开闸后 data.capd 才有数）：押之前先看选的数字还剩多少额度，
       不够就先说清楚——真押上去超出的那部分不算下注（票不丢，留在钱包里），但客户会以为押上了 */
    if (data.capd != null) {
      var tight = ds.filter(function (x) { return data.capd - (data.by[x] || 0) < n; });
      if (tight.length) {
        var rm = Math.max(0, Math.min.apply(null, tight.map(function (x) { return data.capd - (data.by[x] || 0); })));
        return say("🛡 数字 " + tight.join("、") + " 这一期快押满了：每个数字每期所有人加起来最多押 " + data.capd + " 张（资金池的 " + data.capdPct + "%，保证猜中的都发得出）。" + (rm > 0 ? "每个数字改成最多 " + rm + " 张，或者换个数字。" : "换个数字，或者等下一期。"), true);
      }
    }
    var win = data.v2 ? "猜中每张票发 " + wf() + " DAI" : "猜中平分奖池";
    /* 老票 1.9、新票 9.5：这一笔里会用到 1.9 的老票就要说清楚，别让人以为全是 9.5。一笔里按数字从小到大依次用票，先用新票 */
    var room = newRoom(), oldest = (data.me && data.me.left1) || 0;
    if (room >= 0 && tot - oldest > room) {
      var nNew = Math.max(0, room), nOld = tot - oldest - nNew;
      win = nNew > 0 ? "这 " + tot + " 张里有 " + nNew + " 张新票（猜中每张 " + wf() + " DAI）和 " + nOld + " 张 11 月 18 日前买的票（猜中每张 " + data.payOld + " DAI）" + (k > 1 ? "，新票先用在小的数字上" : "")
        : "这 " + nOld + " 张都是 11 月 18 日前买的票：猜中每张发 " + data.payOld + " DAI（新买的票才是 " + wf() + "）";
    }
    if (!(A.sure2 || confirm)(k === 1
      ? "确定押 " + n + " 倍，猜 " + d + "，一共 " + tot + " 张票吗？\n\n① 钱包会弹出来，显示「转账 0 DAI」，这是正常的，只花一点点 Gas\n② " + win + "；猜不中，这 " + n + " 张票就用掉了\n③ 发出去以后不能撤回"
      : "确定押 " + n + " 倍（每个数字 " + n + " 张），猜 " + d + "，一共 " + tot + " 张票吗？\n\n① 钱包只弹一次，显示「转账 0 DAI」，这是正常的，只花一点点 Gas\n② 开奖只开 1 个数字：" + win + "，其余数字的票就用掉了" + (k >= 10 ? "\n⚠️ 10 个数字全选一定亏" : "") + "\n③ 发出去以后不能撤回")) return;
    var tx = { from: acct, to: DAI, data: "0xa9059cbb" + data.pool.slice(2).padStart(64, "0") + "".padStart(64, "0") + hexOf("ailgns-fast:" + ds.join("") + ":" + n) }; /* 多个数字写成「0123:1」，一个数字还是老写法「7:3」 */
    busy = true; betLabel(); say("请在钱包里点「确认」（显示转账 0 DAI 是正常的）");
    W.switchTo(eth, "anubis").then(function () { return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [tx] }); })
      .then(function (h) { say("已发出，等链上记账，大约十几秒…"); return W.waitOn("anubis", h); })
      .then(function () { try { var p0 = pend(); if (p0) { p0.target -= tot; localStorage.setItem("fx:pend", JSON.stringify(p0)); } } catch (e9) { /* 记不了就等账本 */ } busy = false; picks = []; say("✅ 押好了：" + n + " 倍，猜 " + d + "，共 " + tot + " 张票。开奖后在下面「我的下注」看结果。"); setTimeout(load, 2500); setTimeout(load, 8000); betLabel(); })
      .catch(function (e) { busy = false; betLabel(); say(/reject|denied|取消|cancel/i.test((e && e.message) || "") ? "你在钱包里点了取消，没有下注。" : "没发出去：" + ((e && e.message) || "请稍后再试"), true); });
  }

  var ruleV2 = false;
  function subT(v2) { return v2 ? "10 分钟开一期，猜一个 0 到 9 的数字。猜中每张票发 " + wf() + " DAI。" : "10 分钟开一期，猜一个 0 到 9 的数字。猜中的人平分本期奖池。"; }
  function rulesH(v2) { // 规则说明：新规则生效前后各一套（和 lib/fast.js、monita/fast_oracle.py 的算法一致，改规则三处一起改）
    if (!v2) return '<h2>规则一共六条</h2><ol class="bn-rules">' +
      "<li><b>票从哪来</b><span>注册一个纯数字的 .ailgns 域名，付多少 DAI 就得多少张票，5 DAI 就是 5 张。票记在付款的钱包上，续费不算。要自己点注册才有票，交给机器人代点的暂时不算。</span></li>" +
      "<li><b>怎么猜</b><span>每 10 分钟一期。选一个 0 到 9 的数字，压几张票，在钱包里点一次确认。票可以存着，哪一期想玩再用。</span></li>" +
      "<li><b>怎么开奖</b><span>本期结束后，链上出的第一个区块，它的哈希除以 10 的余数就是开奖数字。谁也没法提前知道，谁都能自己上链核对。</span></li>" +
      "<li><b>奖池怎么分</b><span>每张票带 0.9 DAI 进本期奖池，另外 0.1 DAI 是平台服务费。猜中的人按票数平分奖池。</span></li>" +
      "<li><b>奖金怎么发</b><span>只发 AiLGNS。分到的 DAI 按本站 OTC 的价格换成 AiLGNS，开奖后约 1 分钟自动转到你下注的钱包，不用自己领。</span></li>" +
      "<li><b>没人猜中</b><span>整个奖池滚到下一期。</span></li></ol>" +
      '<p class="bn-warn">⚠️ 猜不中，压的票就用掉了，不退。请只用闲钱玩。</p>';
    /* 站长 2026-11-27「规则一律按新的来，老票不要了，简化规则，让人一目了然」：七条 + 两段老票说明 → 五条大白话。数字跟接口走（猜中发多少、每期上限）。
       老票作废那一期（lib/fast.js 的 OLD_VOID_ROUND）之前，第 5 条提前说什么时候作废；作废以后只说「只有一种票」 */
    var cap = (data && data.cap2) || 20, vAt = data && data.oldVoidAt, soon = data && !data.oldVoid && vAt && vAt * 1000 > Date.now();
    var when = soon ? (function (d) { return (d.getMonth() + 1) + " 月 " + d.getDate() + " 日 " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); })(new Date(vAt * 1000)) : "";
    return '<h2>规则一共五条</h2><ol class="bn-rules">' +
      "<li><b>票怎么来</b><span>用「批量注册」10 分钟内注册 2 个及以上 .ailgns 域名，每个域名付多少 DAI 就得多少张票（5 DAI = 5 张）。只注册 1 个、续费都不算票。批量注册的域名只算极速票，不给每日预言家的预测次数。</span></li>" +
      "<li><b>怎么猜</b><span>每 10 分钟一期。选 0 到 9 的数字（可以多选），每个数字押几张票，钱包确认一次。每个钱包每期最多押 <strong>" + cap + "</strong> 张。" + (data && data.capdPct ? "另外每个数字每期所有人加起来有总限额：资金池的 " + data.capdPct + "% ÷ " + wf() + (data.capd != null ? "，这一期是 <strong>" + data.capd + "</strong> 张" : "") + "；资金池越大限额越高。满了就押不进去，票留在钱包里下期再用。" : "") + "</span></li>" +
      "<li><b>怎么开奖</b><span>本期结束后链上出的第一个区块，它的哈希除以 10 的余数就是开奖数字。谁都能上链核对。</span></li>" +
      "<li><b>猜中发多少</b><span>每张票发 <strong>" + wf() + " DAI</strong>，换成 AiLGNS，开奖后约 1 分钟自动到你下注的钱包。没猜中，票就用掉了，不退。</span></li>" +
      (soon ? "<li><b>老票作废</b><span><strong>" + when + "</strong> 起老票（11 月 18 日前买的票、更早的纯数字域名票）作废，之后只有上面这一种票。</span></li>"
        : "<li><b>只有一种票</b><span>所有票都按上面这一套规则，以前的老票已经作废。</span></li>") + "</ol>" +
      '<p class="bn-warn">⚠️ 十个数字只开一个，平均下来是输的。请只用闲钱玩。</p>';
  }
  function render() {
    ruleV2 = false;
    A.app.innerHTML = '<div id="fx-wrap">' +
      '<section class="card fx"><h1>⚡ 极速预言家 <small>试运行</small></h1><p class="sub" id="fx-sub">' + subT(false) + '</p><a class="fx-px" href="#/oracle"><span>AiLGNS 现价</span><b id="fx-px">…</b><span>DAI</span><i>去猜价格 ›</i></a><div id="fx-main"><p class="muted">读取中…</p></div></section>' +
      '<section class="card fx" id="fx-draws" hidden><h2>最近开奖</h2><div class="fx-balls"></div><p class="note">开奖数字 = 开奖区块哈希换成 10 进制后的<b>最后一位</b>。<b>点任意一格</b>看这一期怎么核对。</p></section>' +
      // 📈 走势图（站长 2026-11-20：照彩票走势图的样子做）：一期一行、0–9 十列，开出来的数字是一个球，球和球连线；别的格子写「遗漏」= 这个数字已经连续几期没开
      '<section class="card fx" id="fx-trend" hidden><h2>走势图</h2><div id="fxt"></div><p class="note">一行是一期，最下面是最新的。小数字是「遗漏」：这个数字连续几期没开。</p><p class="note">每期数字来自区块哈希，互不相关，走势图<b>不能用来预测下一期</b>。</p></section>' +
      '<section class="card fx" id="fx-mine" hidden><h2>我的下注</h2><div class="fx-list"></div></section>' +
      '<section class="card fx" id="fx-done" hidden><h2>最近几期结果</h2><div class="fx-list"></div></section>' +
      '<section class="card fx" id="fx-rules">' + rulesH(false) + "</section>" +
      '<section class="card fx"><h2>常见问题</h2>' +
      "<details><summary>票用完了，域名还在吗？</summary><p>在。域名照常能用、能转、能卖，只是不能再换票。</p></details>" +
      "<details><summary>钱包为什么显示「转账 0 DAI」？</summary><p>下注是给极速奖池发一笔 0 元转账，里面写着你猜的数字和票数。只花一点点 Gas。</p></details>" +
      "<details><summary>快结束的时候压，算哪一期？</summary><p>看交易上链的时间：上链时本期已结束就算下一期。最后 20 秒建议等下一期。</p></details>" +
      "<details><summary>压的票比我有的多会怎样？</summary><p>按你剩下的票数算。一张都不剩的那笔作废，只白花了 Gas。</p></details></section></div>";
    try { var sv = JSON.parse(localStorage.getItem("fx:last") || "null"); if (sv && sv.open && Date.now() / 1000 - sv.now < 600) { data = sv; data.me = null; paint(); } } catch (e) {}
    stT = ""; if (Date.now() - keepT > 20 * 60e3) picks = []; /* #583：刚去买过票（20 分钟内）就不清，选好的数字和倍数原样留着 */
    el("fx-wrap").addEventListener("click", function (ev) {
      var t = ev.target; if (!t || !t.closest || !el("fx-main")) return;
      var d = t.closest(".fx-d");
      if (d) { var dv = Number(d.getAttribute("data-d")), at = picks.indexOf(dv);
        if (data && data.multi) { if (at >= 0) picks.splice(at, 1); else picks.push(dv); } else picks = at >= 0 ? [] : [dv]; /* 能多选时点一下选上、再点一下取消 */
        say(""); paint(); return; }
      if (t.closest("#fx-buy")) { try { sessionStorage.setItem("nm:batch", "1"); } catch (e) { /* 存不了就只是打开域名页，客户自己点批量注册 */ } return; } /* 去买票：到域名页后自动打开批量注册 */
      if (t.closest("#fx-conn")) { say("请在钱包里点「连接」"); connect().then(function () { say(""); }, function (e) { say((e && e.message) || "钱包没连上", true); }); return; }
      if (t.closest("#fx-minus")) { qty = Math.max(1, qty - 1); betLabel(); return; }
      if (t.closest("#fx-plus")) { qty = Math.min(Math.max(1, maxPer()), qty + 1); betLabel(); return; }
      if (t.closest("#fx-all")) { qty = Math.max(1, maxPer()); betLabel(); return; }
      var qk = t.closest(".fx-qk"); if (qk) { qty = Math.max(1, Math.min(Math.max(1, maxPer()), Number(qk.getAttribute("data-q")) || 1)); betLabel(); return; } /* #583 常用倍数：票不够就按最多能押的算 */
      if (t.closest("#fx-bet")) bet();
    });
    // AiLGNS 现价行情条（站长 2026-11-15）：只是行情参考，开奖还是按区块哈希，和价格无关；读服务器 5 秒缓存，读不到就不显示数字
    var px = function () { try { fetch("/api/px").then(function (x) { return x.ok ? x.json() : null; }).then(function (j) { var e = el("fx-px"); if (!e || !j || !j.r) return; var w = j.r.slice(2), ail = BigInt("0x" + w.slice(0, 64)), d = BigInt("0x" + w.slice(64, 128)); if (ail > 0n) e.textContent = (Number((d * 1000000n) / ail) / 1e6).toFixed(4); }).catch(function () {}); } catch (e) {} };
    var go = function () { load(); px(); };
    try { if (!acct && A.wallets && A.wallets.silent) A.wallets.silent().then(function (a) { if (a) acct = String(a).toLowerCase(); go(); }, go); else go(); } catch (e) { go(); }
    clearInterval(tick); clearInterval(poll);
    tick = setInterval(function () { if (!el("fx-main")) { clearInterval(tick); return; } try { clock(); } catch (e) {} }, 1000);
    poll = setInterval(function () { if (!el("fx-main")) { clearInterval(poll); return; } if (!document.hidden && !busy) load(); if (!document.hidden) px(); }, 10000);
  }
  /* 站长 2026-11-25：极速预言家的注册（买票）就在极速页里做，不跳到域名页 */
  if (!window.__fxRegBound) {
    window.__fxRegBound = true;
    document.addEventListener("click", function (e) {
      try {
        var a = e.target && e.target.closest ? e.target.closest('a[href="#/names/batch"]') : null;
        if (!a || location.hash.indexOf("#/fast") !== 0 || !A.useBundle) return;
        e.preventDefault(); stash();
        A.useBundle("names").then(function () {
          if (!A.nm || !A.nm.setDaily || !A.namesBatch) { location.hash = "#/names/batch"; return; }
          A.nm.setDaily(false); A.namesBatch.open({ tickets: true, stay: true });
        }, function () { location.hash = "#/names/batch"; });
      } catch (x) { /* 出错就让链接照常跳转 */ }
    });
  }
  A.pages.fast = function () { try { render(); } catch (e) { A.app.innerHTML = '<section class="card"><p class="muted">页面没画出来，请刷新再试。</p></section>'; } };
})();
