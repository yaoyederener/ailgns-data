// Debox 发帖活动预览页 #/debox：只做规则展示、资格检查、提交审核。
// 内测预览不发放任何 LGNS；真钱发放（热钱包/预算/幂等）另做。
(function () {
  var A = window.AIL;
  var S = { eth: null, account: "", moment: "", check: null, note: "", busy: false, sent: null };
  var D = { reward: 15, perDay: 1, perWeek: 5, minLevel: 2, minLikes: 5, minLgns: 1000, minAil: 1, minAgeHours: 24, budget: 10000 };
  function esc(x) { return A.esc(String(x == null ? "" : x)); }
  function short(a) { a = String(a || ""); return a ? a.slice(0, 6) + "…" + a.slice(-4) : ""; }
  function n(x) { return Number(x || 0).toLocaleString("en-US"); }
  function n2(x) { return Number(x || 0).toLocaleString("en-US", { maximumFractionDigits: 3 }); }
  function utf8hex(str) { var b = unescape(encodeURIComponent(str)), h = "0x"; for (var i = 0; i < b.length; i++) h += b.charCodeAt(i).toString(16).padStart(2, "0"); return h; }
  function signText(address, moment, ts) { return "AiLGNS Debox 发帖活动\n钱包：" + address + "\n动态：" + moment + "\n时间：" + ts + "\n只是签名，不花钱、不转账。"; }
  function momentOf(input) {
    var s = String(input || "").trim();
    if (/^[A-Za-z0-9_-]{6,}$/.test(s)) return s;
    var m = s.match(/(?:moment|post|m)\/([A-Za-z0-9_-]{6,})/) || s.match(/([A-Za-z0-9_-]{6,})\/?(?:[?#]|$)/);
    return m ? m[1] : "";
  }
  function checkIcon(p) { return p === true ? "✅" : p === false ? "❌" : "⏳"; }
  function renderCheck() {
    var c = S.check;
    if (!c) return '<p class="dbx-muted">连接钱包、填帖子链接后点「检查资格」。</p>';
    var rows = (c.checks || []).map(function (x) {
      return '<li class="dbx-chk ' + (x.pass === true ? "ok" : x.pass === false ? "bad" : "wait") + '"><b>' + checkIcon(x.pass) + " " + esc(x.name) + "</b><span>" + esc(x.detail) + "</span></li>";
    }).join("");
    var likes = c.likes ? "现在 " + n(c.likes.total) + " 个赞" : "点赞数未读到";
    var bal = c.balances ? n2(c.balances.lgns) + " LGNS · " + n2(c.balances.ail) + " AiLGNS" : "持仓未读到";
    var manual = (c.manual || []).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("");
    return '<div class="dbx-res"><div class="dbx-res-top"><b>自动检查</b><span class="dbx-tag ' + (c.eligible ? "on" : "off") + '">' + (c.eligible ? "自动项通过" : "有项未过") + "</span></div>" +
      '<ul class="dbx-chks">' + rows + "</ul>" +
      '<div class="dbx-res-meta"><span>' + esc(likes) + "</span><span>" + esc(bal) + "</span><span>状态：" + (c.status === "auto_pending" ? "待审核（自动项已过）" : "转人工复核") + "</span></div>" +
      (manual ? '<details class="dbx-manual" open><summary>需要人工复核的项</summary><ul>' + manual + "</ul></details>" : "") +
      "</div>";
  }
  function paint() {
    var app = document.getElementById("app");
    if (!app) return;
    var wallet = S.account
      ? '<span class="dbx-addr" title="' + esc(S.account) + '">' + esc(short(S.account)) + '</span><button type="button" class="dbx-btn ghost" id="dbx-wallet">换钱包</button>'
      : '<button type="button" class="dbx-btn" id="dbx-wallet"' + (S.busy ? " disabled" : "") + '>连接钱包</button>';
    var sent = S.sent ? '<div class="dbx-sent"><b>✅ 已提交审核（预览）</b><p>编号 ' + esc(S.sent.id) + '。这是内测预览，<b>不会发放 LGNS</b>；正式版审核通过后自动发放。</p></div>' : "";
    app.innerHTML =
      '<section class="dbx-page">' +
      '<div class="dbx-hero"><span class="dbx-pill">内测预览 · 规则待站长确认 · 不会发放</span>' +
      '<h1>Debox 发帖，帮我们宣传</h1>' +
      '<p>发一条 Debox 帖子，审核通过后奖励 <b>' + D.reward + ' LGNS</b>。真实用户、有效帖子才发。</p>' +
      '<div class="dbx-stats"><span><b>' + D.reward + '</b> LGNS/条</span><span><b>' + D.perDay + '</b> 条/天</span><span><b>' + D.perWeek + '</b> 条/周</span><span><b>' + D.minAgeHours + 'h</b> 后有效</span><span><b>' + D.minLikes + '</b> 赞起</span></div></div>' +
      '<section class="card dbx-card"><h2>① 先检查资格</h2><p class="dbx-muted">连接钱包 → 粘贴 Debox 帖子链接/动态 ID → 自动检查能查的项，查不到的转人工。</p>' +
      '<div class="dbx-row">' + wallet + '<span id="dbx-st" class="dbx-st">' + esc(S.note) + "</span></div>" +
      '<div class="dbx-field"><label for="dbx-moment">Debox 帖子链接 / 动态 ID</label><input id="dbx-moment" class="dbx-input" maxlength="300" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="粘贴 m.debox.pro/... 的帖子链接，或动态 ID" value="' + esc(S.moment) + '"></div>' +
      '<button type="button" class="dbx-btn" id="dbx-check"' + (S.busy ? " disabled" : "") + '>检查资格</button>' +
      '<div class="dbx-res-wrap">' + renderCheck() + "</div></section>" +
      '<section class="card dbx-card"><h2>② 活动规则（草案）</h2><div class="dbx-rules">' +
      "<div><b>奖励</b><span>每条有效帖子 " + D.reward + " LGNS；每人每天 " + D.perDay + " 条、每周 " + D.perWeek + " 条；活动预算 " + n(D.budget) + " LGNS/月（草案）。</span></div>" +
      "<div><b>真实用户</b><span>Debox 等级 ≥ " + D.minLevel + "；钱包已绑定 Debox；钱包持有 ≥ " + n(D.minLgns) + " LGNS 或 ≥ " + D.minAil + " AiLGNS。新注册、空钱包、多号刷量不算。</span></div>" +
      "<div><b>有效帖子</b><span>公开、含 #AiLGNS + 本站链接、至少 " + D.minLikes + " 个赞、发布满 " + D.minAgeHours + " 小时、不删、不重复；买赞/刷量不算。</span></div>" +
      "<div><b>发放</b><span>正式版审核通过后自动发到绑定钱包；内测预览不发放。自动发放要先确认热钱包、每日预算和限额。</span></div>" +
      "</div></section>" +
      '<section class="card dbx-card dbx-why"><h2>为什么没有“浏览数 / 注册时间”</h2><p>Debox 公开 API 只提供用户公开信息（昵称/地址/等级）和某条动态的点赞数/点赞人；<b>没有注册时间、浏览数、帖子正文/作者接口</b>。所以：</p><ul>' +
      "<li>观看数：不能自动判；用点赞数 + 人工复核代替。</li><li>注册时间：不能自动判；用 Debox 等级 + 钱包绑定 + 链上持仓 + 人工复核账号历史代替。</li><li>帖子是不是本人发的、内容是否合格、是否满 " + D.minAgeHours + " 小时：人工看。</li></ul>" +
      '<p class="dbx-muted">如果你在 Debox 开发者后台给机器人开了用户/动态权限，点赞和用户信息能自动查；否则页面会显示“转人工”。</p></section>' +
      '<section class="card dbx-card dbx-submit"><h2>③ 提交审核</h2>' +
      '<p class="dbx-muted">检查完、确认帖子没问题后，用钱包签一条免费消息（不转账）提交。内测只记录，不发钱。</p>' +
      '<button type="button" class="dbx-btn big" id="dbx-submit"' + (S.check ? "" : " disabled") + '>提交审核（预览不发放）</button>' + sent +
      '<p class="dbx-muted dbx-foot">正式版：审核通过后 1 分钟内自动发 ' + D.reward + ' LGNS；秒发需要热钱包/预算/限额，规则确认后再接。</p></section>' +
      '<section class="card dbx-card"><h2>常见问题</h2><details><summary>新注册的 Debox 账号算吗？</summary><p>草案不算：要求等级 ≥ ' + D.minLevel + '、钱包绑定、钱包有持仓，再加人工看账号历史。</p></details>' +
      '<details><summary>点赞可以买吗？</summary><p>不行。买赞/刷量/多号一经发现取消资格；点赞只作参考，最终人工复核。</p></details>' +
      '<details><summary>什么时候到账？</summary><p>正式版审核通过后自动到账；现在是内测预览，不发放。真钱发放需要先确认热钱包和每日预算。</p></details></section>' +
      "</section>";
    var w = document.getElementById("dbx-wallet"); if (w) w.onclick = connect;
    var c = document.getElementById("dbx-check"); if (c) c.onclick = check;
    var s = document.getElementById("dbx-submit"); if (s) s.onclick = submit;
    var m = document.getElementById("dbx-moment"); if (m) m.oninput = function () { S.moment = m.value; };
  }
  function say(t) { S.note = t || ""; paint(); }
  function connect() {
    if (S.busy) return;
    S.busy = true; S.note = ""; paint();
    A.wallets.choose().then(function (eth) {
      S.eth = eth;
      return A.wallets.ask(eth, { method: "eth_requestAccounts" });
    }).then(function (a) {
      S.account = String((a && a[0]) || "").toLowerCase();
      S.check = null;
      if (!/^0x[0-9a-f]{40}$/.test(S.account)) throw new Error("没拿到钱包地址");
    }).catch(function (e) { S.note = (e && e.message) || "钱包连接失败"; })
      .then(function () { S.busy = false; paint(); });
  }
  function check() {
    if (S.busy) return;
    var input = document.getElementById("dbx-moment");
    S.moment = input ? input.value.trim() : S.moment;
    var moment = momentOf(S.moment);
    if (!S.account) return say("先连接钱包。");
    if (!moment) return say("请粘贴 Debox 帖子链接或动态 ID。");
    S.busy = true; S.note = "检查中…"; paint();
    fetch("/api/debox-promo?check=1&address=" + encodeURIComponent(S.account) + "&moment=" + encodeURIComponent(moment), { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || j.error) throw new Error((j && j.error) || "检查失败");
        S.check = j; S.moment = moment; S.note = "";
      }).catch(function (e) { S.note = (e && e.message) || "检查失败"; S.check = null; })
      .then(function () { S.busy = false; paint(); });
  }
  function submit() {
    if (S.busy) return;
    if (!S.account) return say("先连接钱包。");
    if (!S.check) return say("先点「检查资格」。");
    var moment = S.check.moment || momentOf(S.moment);
    var ts = Date.now();
    var msg = signText(S.account, moment, ts);
    S.busy = true; S.note = "请在钱包里签名…"; paint();
    A.wallets.ask(S.eth, { method: "personal_sign", params: [utf8hex(msg), S.account] })
      .then(function (sig) {
        return fetch("/api/debox-promo", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "submit", address: S.account, moment: moment, ts: ts, sig: sig }) })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error((j && j.error) || "提交失败"); return j; }); });
      }).then(function (j) { S.sent = j; S.note = ""; })
      .catch(function (e) { S.note = (e && e.message) || "签名/提交失败"; })
      .then(function () { S.busy = false; paint(); });
  }
  window.AIL.pages.debox = function () {
    paint();
    try {
      if (A.wallets && A.wallets.silent) A.wallets.silent().then(function (a) {
        a = String(a || "").toLowerCase();
        if (/^0x[0-9a-f]{40}$/.test(a) && !S.account) { S.account = a; paint(); }
      }, function () {});
    } catch (e) {}
  };
})();
