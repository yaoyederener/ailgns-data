// 🧭 站长统一后台总控台 #/admin + 📝 待办页 #/todo + 🧪 开发中… #/labs + 📣 发站内信 #/notify（内部，和工单后台同一个口令）
(function () {
  var A = window.AIL;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function key() { try { return localStorage.getItem("fbKey") || localStorage.getItem("ptnKey") || ""; } catch (e) { return ""; } }
  function clearBadKey() { try { localStorage.removeItem("fbKey"); localStorage.removeItem("ptnKey"); } catch (e) {} }
  function tm(t) { var x = new Date(t + 8 * 3600e3); return (x.getUTCMonth() + 1) + "/" + x.getUTCDate() + " " + String(x.getUTCHours()).padStart(2, "0") + ":" + String(x.getUTCMinutes()).padStart(2, "0"); }
  var LV = { red: "🔴", yellow: "🟡", green: "🟢" };
  function login(rid, msg) {
    var h = location.hash || "";
    var title = h.indexOf("#/admin") === 0 ? "🧭 站长后台总控台" : h.indexOf("#/notify") === 0 ? "📣 发站内信" : h.indexOf("#/labs") === 0 ? "🧪 开发中…" : "📝 待办";
    A.app.innerHTML = '<section class="card ptn-login" data-nolang="1"><h2>' + title + '</h2><p class="muted">输入一次站长后台口令，全站 21 个后台免重复登录互通。</p>' + (msg ? '<p class="nm-bad">' + esc(msg) + "</p>" : "") +
      '<input id="ops-k" type="password" placeholder="口令" autocomplete="current-password"><button type="button" class="nm-go" id="ops-go">进入</button></section>';
    var go = document.getElementById("ops-go"), inp = document.getElementById("ops-k");
    go.onclick = function () {
      var v = inp.value.trim(); if (!v) return;
      try { localStorage.setItem("fbKey", v); localStorage.setItem("ptnKey", v); } catch (e) {}
      if (location.hash.indexOf("#/admin") === 0) A.pages.admin(rid);
      else if (location.hash.indexOf("#/notify") === 0) A.pages.notify(rid);
      else if (location.hash.indexOf("#/labs") === 0) A.pages.labs(rid);
      else A.pages.todo(rid);
    };
    inp.onkeydown = function (e) { if (e.key === "Enter") go.click(); };
  }
  function nav(cur) {
    return A.adNav ? A.adNav(cur) : "";
  }
  // 站长 2026-11-12：「弄个动态的滚动页，把紧急、重要的推送放前面滚动」→ 导航下面一条滚动条：红的在前、黄的在后，4 秒换一条，点一下跳到下面的详情
  function hot(j) { var rs = j.risks || []; return rs.filter(function (r) { return r.level === "red"; }).concat(rs.filter(function (r) { return r.level === "yellow"; })); }
  function roll(j) {
    var hs = hot(j);
    if (!hs.length) return '<div class="ops-roll ok"><div class="ops-ri"><b>🟢 现在没有紧急的事</b><span>下面的清单有空再看</span></div></div>';
    return '<div class="ops-roll" id="ops-roll"><div class="ops-rt" id="ops-rt">' + hs.concat(hs.length > 1 ? [hs[0]] : []).map(function (r) {
      return '<div class="ops-ri ' + r.level + '"><b>' + LV[r.level] + " " + (r.level === "red" ? "紧急" : "重要") + "：" + esc(r.title) + "</b><span>👉 " + esc(r.todo) + "</span></div>";
    }).join("") + '</div><i class="ops-rn" id="ops-rn">1/' + hs.length + "</i></div>";
  }
  function rollGo(n) {
    try {
      var box = document.getElementById("ops-roll"), t = document.getElementById("ops-rt"), num = document.getElementById("ops-rn");
      if (!box || !t) return;
      box.onclick = function () { var x = document.getElementById("ops-now"); if (x) x.scrollIntoView({ behavior: "smooth", block: "start" }); };
      if (n < 2) return;
      var i = 0, hold = false;
      box.onmouseenter = box.ontouchstart = function () { hold = true; };
      box.onmouseleave = box.ontouchend = function () { hold = false; };
      var iv = setInterval(function () {
        try {
          if (!document.body.contains(box)) { clearInterval(iv); return; }
          if (hold || document.hidden) return;
          i++; t.style.transition = "transform .45s ease"; t.style.transform = "translateY(-" + (i * 54) + "px)";
          if (num) num.textContent = ((i % n) + 1) + "/" + n;
          if (i === n) setTimeout(function () { i = 0; t.style.transition = "none"; t.style.transform = "translateY(0)"; }, 500);
        } catch (e) { clearInterval(iv); }
      }, 4000);
    } catch (e) {}
  }
  function li(items, f) { return '<ul class="ops-ul">' + items.map(f).join("") + "</ul>"; }
  // 站长 2026-11-26：「把网站优化和待办合并成一个」→ 原来「网站优化」页里的长资料（最坏情况 / 安全维护 / 定的方案 / 学习清单）收成一段，折叠放在待办页最底下
  function refDoc(j) {
    if (!j || !j.worst) return "";
    return '<details class="td-ref"><summary>📚 资料（最坏情况 / 安全维护 / 定的方案 / 学习清单），有空再看</summary>' +
      '<h3 class="ad-h">☠️ 最坏情况与防护（按损失从大到小）</h3>' + li(j.worst, function (w) { return "<li><b>" + esc(w.t) + '</b><div class="ops-k">会丢什么</div><p>' + esc(w.lose) + '</p><div class="ops-k">怎么防</div><p>' + esc(w.guard) + "</p>" + (w.done ? '<div class="ops-k ok">✅ 已经做了</div><p>' + esc(w.done) + "</p>" : "") + (w.next ? '<div class="ops-k go">🔧 继续优化</div><p>' + esc(w.next) + "</p>" : "") + "</li>"; }) +
      '<h3 class="ad-h">🔐 网站怎么维护保证安全</h3><h4 class="ops-h4">每天</h4>' + li(j.security.daily, function (x) { return "<li><b>" + esc(x.t) + "</b><p>" + esc(x.d) + "</p></li>"; }) +
      '<h4 class="ops-h4">每周</h4>' + li(j.security.weekly, function (x) { return "<li><b>" + esc(x.t) + "</b><p>" + esc(x.d) + "</p></li>"; }) +
      '<h4 class="ops-h4">永远不做</h4>' + li(j.security.never, function (x) { return "<li><b>" + esc(x.t) + "</b><p>" + esc(x.d) + "</p></li>"; }) +
      '<h3 class="ad-h">📜 你定的方案（新的在前）</h3>' + li(j.decisions || [], function (x) { return '<li><span class="muted">' + esc(x.d) + "</span> " + esc(x.t) + "</li>"; }) +
      '<h3 class="ad-h">📚 学习清单</h3>' + li(j.learn || [], function (x) { return "<li><b>" + esc(x.t) + '</b><div class="ops-k">为什么</div><p>' + esc(x.why) + '</p><div class="ops-k">怎么练</div><p>' + esc(x.how) + "</p></li>"; }) +
      "</details>";
  }
  // 📝 站长待办（2026-11-10 站长：「很多想一半没有执行，在这里提醒我继续优化」）：清单在 lib/todo.js 由开发维护；勾「做完了」存服务器
  var TD_ST = { "动手": ["🔴 要你亲自动手", "td-do"], "拍板": ["🟣 等你拍板", "td-pick"], "半成": ["🟠 想了一半没做", "td-half"], "长期": ["🔵 长期 / 基础设施", "td-long"], "跟进": ["🟢 开发在查在盯", "td-follow"] };
  A.pages.todo = function (rid) {
    var k = key(); if (!k) return login(rid);
    A.app.innerHTML = '<section class="card"><p class="muted">读取中…</p></section>';
    // 风险和资料来自原「网站优化」的接口；它读不出来不影响待办清单
    var opsP = fetch("/api/ops?key=" + encodeURIComponent(k)).then(function (r) { return r.json(); }).then(function (o) { return o && !o.error ? o : {}; }, function () { return {}; });
    Promise.all([fetch("/api/todo?key=" + encodeURIComponent(k)).then(function (r) { return r.json(); }), opsP]).then(function (both) {
      var j = both[0], o = both[1];
      if (!A.isCurrent(rid)) return;
      if (j.error) { if (/口令/.test(j.error)) { try { localStorage.removeItem("fbKey"); } catch (e) {} return login(rid, j.error); } A.app.innerHTML = '<section class="card"><p class="nm-bad">' + esc(j.error) + "</p></section>"; return; }
      var done = j.done || {}, items = j.items || [], open = items.filter(function (x) { return !done[x.id]; }), closed = items.filter(function (x) { return done[x.id] && Date.now() - done[x.id] < 7 * 86400e3; });
      var risks = hot(o); // 红的在前、黄的在后
      // 滚动条：紧急风险 → 重要风险 → 要你动手的 → 其余高优先的
      var rollList = risks.concat(open.filter(function (x) { return x.st === "动手"; }).concat(open.filter(function (x) { return x.st !== "动手" && x.pri === "高"; })).map(function (x) { return { level: "yellow", title: x.t, todo: x.next }; }));
      var card = function (x) {
        var dn = !!done[x.id];
        return '<li class="td-it' + (dn ? " done" : "") + ' pri-' + (x.pri === "高" ? "h" : x.pri === "中" ? "m" : "l") + '"><div class="td-h"><b>' + (dn ? "✅ " : "") + esc(x.t) + '</b><span class="td-pri">' + esc(x.pri) + "</span></div>" +
          '<p class="td-why">' + esc(x.why) + '</p><p class="td-next">👉 ' + esc(x.next) + '</p>' +
          '<div class="td-f"><small class="muted">' + esc(x.d) + (dn ? " · 做完于 " + tm(done[x.id]) : "") + '</small><button type="button" class="td-tg" data-id="' + esc(x.id) + '" data-done="' + (dn ? "0" : "1") + '">' + (dn ? "恢复" : "做完了 ✓") + "</button></div></li>";
      };
      var groups = Object.keys(TD_ST).map(function (st) { var l = open.filter(function (x) { return x.st === st; }); return l.length ? '<h3 class="ad-h">' + TD_ST[st][0] + "（" + l.length + "）</h3>" + li(l, card) : ""; }).join("");
      A.app.innerHTML = '<section class="card ops"><div class="card-head"><h2>📝 待办</h2><span class="muted">清单更新于 ' + esc(j.updated) + "</span></div>" + nav("todo") + roll({ risks: rollList }) +
        '<p class="muted ptn-note">上面滚动的是紧急、重要的事。做完一项点「做完了 ✓」，它就从清单里消失。</p>' +
        '<div id="ops-now">' + (risks.length ? '<h3 class="ad-h">🚦 现在的风险（' + risks.length + "）" + (o.risksAt ? '<small class="muted"> ' + tm(o.risksAt) + " 算的</small>" : "") + '</h3><div class="ptn-risks">' + risks.map(function (r) {
          return '<div class="ptn-risk ' + r.level + '"><div class="ptn-rh">' + LV[r.level] + " <b>" + esc(r.title) + "</b><i>" + esc(r.who) + "</i></div><p>" + esc(r.why) + '</p><p class="ptn-todo">👉 ' + esc(r.todo) + "</p></div>";
        }).join("") + "</div>" : "") + "</div>" +
        (open.length ? groups : '<p class="muted">全部做完了 🎉</p>') +
        (closed.length ? '<details class="td-done"><summary>刚做完的（' + closed.length + '），点错了可以在这里恢复</summary>' + li(closed, card) + "</details>" : "") +
        refDoc(o) +
        '<p class="muted ptn-note">清单由开发维护：你每说一个新想法、每定一条规则都会加进来；做完的直接删掉。</p></section>';
      rollGo(rollList.length);
      A.app.querySelectorAll(".td-tg").forEach(function (b) {
        b.onclick = function () {
          b.disabled = true;
          fetch("/api/todo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: k, id: b.getAttribute("data-id"), done: b.getAttribute("data-done") === "1" }) })
            .then(function (r) { return r.json(); }).then(function (r2) { if (r2.error) { A.errTip(r2.error, b); b.disabled = false; return; } A.pages.todo(rid); }, function () { b.disabled = false; });
        };
      });
    }, function (e) { if (A.isCurrent(rid)) A.app.innerHTML = '<section class="card"><p class="nm-bad">读取失败：' + esc(e.message || e) + "</p></section>"; });
  };
  A.pages.ops = A.pages.todo; // 旧网址 #/ops 也进合并后的待办页
  // 📣 站长给指定地址发站内信（2026-11-08）
  function tm2(t) { var d = new Date(t + 8 * 3600e3); return d.toISOString().slice(5, 16).replace("T", " "); }
  function logHtml(log) {
    if (!log || !log.length) return '<p class="muted">还没发过</p>';
    return log.map(function (x) { return '<div class="ntf-log"><small class="muted">' + tm2(x.t) + " · 发给 " + x.to.length + " 个地址</small><p>" + esc(x.msg) + '</p><small class="mono muted">' + x.to.map(function (a) { return a.slice(0, 6) + "…" + a.slice(-4); }).join("、") + "</small></div>"; }).join("");
  }
  // 🧪 后台「开发中…」审核台（2026-12-08 站长定：正在开发或内测的新产品先放这里，实测确认后再放前台展示）
  A.pages.labs = function (rid) {
    var k = key(); if (!k) return login(rid);
    A.app.innerHTML = '<section class="card ops"><div class="card-head"><h2>🧪 开发中…</h2><span class="muted">读取中…</span></div>' + nav("labs") + '<p class="muted">正在读取内测与开发中产品…</p></section>';
    fetch("/api/labs", { headers: { "x-key": k } }).then(function (r) { return r.json(); }).then(function (j) {
      if (!A.isCurrent(rid)) return;
      if (j.error) {
        if (/口令/.test(j.error)) { clearBadKey(); return login(rid, j.error); }
        A.app.innerHTML = '<section class="card">' + nav("labs") + '<p class="nm-bad">' + esc(j.error) + "</p></section>";
        return;
      }
      var items = j.items || [], marks = j.marks || {};
      var ready = items.filter(function (x) { return x.stage === "ready"; });
      var building = items.filter(function (x) { return x.stage === "building"; });
      var internal = items.filter(function (x) { return x.stage === "internal"; });

      function linkHtml(ls) {
        if (!ls || !ls.length) return "";
        return '<div class="lab-acts">' + ls.map(function (l) {
          var ext = /^https?:/.test(l.href) ? ' target="_blank" rel="noopener"' : "";
          return '<a href="' + esc(l.href) + '" class="lab-btn' + (l.primary ? " pri" : "") + '"' + ext + ">" + esc(l.label) + "</a>";
        }).join("") + "</div>";
      }

      function readyCard(x) {
        var mk = marks[x.id] || {}, ok = !!mk.approved;
        var doneList = (x.done && x.done.length) ? '<ul class="lab-ul">' + x.done.map(function (d) { return "<li>✅ " + esc(d) + "</li>"; }).join("") + "</ul>" : "";
        return '<article class="lab-card ready' + (ok ? " approved" : "") + '">' +
          '<div class="lab-hd"><div class="lab-ti"><span class="lab-ic">' + esc(x.icon || "🧪") + "</span><div><b>" + esc(x.name) + '</b><small class="muted">更新于 ' + esc(x.date || "") + "</small></div></div>" +
          '<span class="lab-pill ' + (ok ? "ok" : "wait") + '">' + (ok ? "✅ 已验可放前台" : esc(x.tag || "内测待审核")) + "</span></div>" +
          (x.id === "lpmatch" ? '<div class="lab-live" id="lab-live-lpmatch">⏳ 正在读取专户绑定与实时链上余额…</div>' : "") +
          '<p class="lab-sum">' + esc(x.summary) + "</p>" +
          doneList +
          (x.check ? '<div class="lab-chk"><b>📋 验收步骤：</b>' + esc(x.check) + "</div>" : "") +
          (x.releasePlan ? '<p class="lab-rel">🚀 ' + esc(x.releasePlan) + "</p>" : "") +
          linkHtml(x.links) +
          '<div class="lab-rev">' +
            '<div class="lab-rev-r">' +
              '<button type="button" class="lab-ok' + (ok ? " on" : "") + '" data-lab-id="' + esc(x.id) + '" data-lab-ok="' + (ok ? "0" : "1") + '">' + (ok ? "↩ 改回「待审核」" : "✅ 确认审核通过（可上线前台）") + "</button>" +
              (ok && mk.at ? '<small class="muted">已确认于 ' + tm(mk.at) + "</small>" : '<small class="muted">未确认前不会放到前台菜单</small>') +
            "</div>" +
            '<div class="lab-note-r">' +
              '<input type="text" class="lab-note-in" data-lab-note="' + esc(x.id) + '" maxlength="300" placeholder="写一句审核意见或修改要求（点保存留档）" value="' + esc(mk.note || "") + '">' +
              '<button type="button" class="lab-save" data-lab-save="' + esc(x.id) + '">保存备注</button>' +
            "</div>" +
          "</div>" +
        "</article>";
      }

      function miniCard(x) {
        return '<article class="lab-card ' + esc(x.stage) + '">' +
          '<div class="lab-hd"><div class="lab-ti"><span class="lab-ic">' + esc(x.icon || "🛠") + "</span><div><b>" + esc(x.name) + '</b><small class="muted">' + esc(x.date || "") + "</small></div></div>" +
          '<span class="lab-pill ' + (x.stage === "internal" ? "dim" : "dev") + '">' + esc(x.tag || "开发中") + "</span></div>" +
          '<p class="lab-sum">' + esc(x.summary) + "</p>" +
          (x.check ? '<p class="lab-next">👉 ' + esc(x.check) + "</p>" : "") +
          linkHtml(x.links) +
        "</article>";
      }

      A.app.innerHTML =
        '<section class="card ops lab-page">' +
          '<div class="card-head"><h2>🧪 开发中… <small class="muted">内测与上线审核台</small></h2><span class="muted">更新于 ' + esc(j.updated || "") + "</span></div>" +
          nav("labs") +
          '<p class="muted lab-intro">所有正在开发或刚做完的新功能，都先挂在这里隐藏内测（前台菜单、客服、更新日志均不露出）；你实测点头后，再一键放开上线前台。</p>' +
          '<div class="lab-kpis">' +
            '<div class="lab-kpi ok"><span>🟢 内测待审</span><b>' + ready.length + " 项</b></div>" +
            '<div class="lab-kpi dev"><span>🚧 开发筹备</span><b>' + building.length + " 项</b></div>" +
            '<div class="lab-kpi dim"><span>🧰 内部工具</span><b>' + internal.length + " 项</b></div>" +
          "</div>" +
          '<h3 class="ad-h">🟢 内测就绪 · 待你验收放前台（' + ready.length + "）</h3>" +
          (ready.length ? '<div class="lab-list">' + ready.map(readyCard).join("") + "</div>" : '<p class="muted">目前没有待验收的新产品。</p>') +
          '<h3 class="ad-h">🚧 开发中 / 筹备排期（' + building.length + "）</h3>" +
          '<div class="lab-grid">' + building.map(miniCard).join("") + "</div>" +
          '<h3 class="ad-h">🧰 站长内部工具（仅自用 · 不放前台）</h3>' +
          '<div class="lab-grid">' + internal.map(miniCard).join("") + "</div>" +
        "</section>";

      function postMark(payload, btn) {
        if (btn) btn.disabled = true;
        payload.key = k;
        fetch("/api/labs", { method: "POST", headers: { "Content-Type": "application/json", "x-key": k }, body: JSON.stringify(payload) })
          .then(function (r) { return r.json(); })
          .then(function (r2) {
            if (r2.error) { A.errTip(r2.error, btn); if (btn) btn.disabled = false; return; }
            A.pages.labs(rid);
          }, function () { if (btn) btn.disabled = false; });
      }

      A.app.querySelectorAll("[data-lab-ok]").forEach(function (b) {
        b.onclick = function () {
          postMark({ id: b.getAttribute("data-lab-id"), approved: b.getAttribute("data-lab-ok") === "1" }, b);
        };
      });
      A.app.querySelectorAll("[data-lab-save]").forEach(function (b) {
        b.onclick = function () {
          var id = b.getAttribute("data-lab-save");
          var inp = A.app.querySelector('[data-lab-note="' + id + '"]');
          postMark({ id: id, note: inp ? inp.value : "" }, b);
        };
      });

      // 实时同步撮合 LP 专户绑定与余额（绑定完回到「开发中…」一眼可见最新状态）
      var lv = document.getElementById("lab-live-lpmatch");
      if (lv) {
        fetch("/api/lpmatch?_t=" + Date.now(), { cache: "no-store", headers: { "x-key": k } })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!A.isCurrent(rid) || !document.body.contains(lv)) return;
            var c = d && d.cfg, v = d && d.chain && d.chain.vault, st = d && d.stats;
            var av = (d && d.quota && d.quota.availableMatchAil) || 0;
            if (c && c.vault) {
              var ob = (st && st.openBatches) || 0, ab = (st && st.activeBatches) || 0;
              lv.className = "lab-live " + (ob > 0 || ab > 0 ? "ok" : "warn");
              var sh = c.vault.slice(0, 6) + "…" + c.vault.slice(-4);
              lv.innerHTML = (ob > 0 || ab > 0 ? "🟢 " : "🟡 ") +
                "<b>专户已绑定</b> <a class=\"mono\" href=\"#/scan/" + esc(c.vault) + "\">" + esc(sh) + "</a> · " +
                "专户 <b>" + Number((v && v.ailBal) || 0).toFixed(4).replace(/\.?0+$/, "") + " AiLGNS</b> / <b>" + Number((v && v.daiBal) || 0).toFixed(2) + " DAI</b> · " +
                "拼车 <b>" + ob + "</b> 期 / 生息 <b>" + ab + "</b> 期" +
                (ob === 0 && ab === 0 ? " — <span>点下方「🛠 直达专户工作台」开第 1 期拼车即可开测</span>" : "");
            } else {
              lv.className = "lab-live warn";
              lv.textContent = "⏳ 专户尚未绑定：点下方「🛠 直达专户工作台」10 秒填入即可。";
            }
          }, function () { if (document.body.contains(lv)) lv.hidden = true; });
      }
    }, function (e) {
      if (A.isCurrent(rid)) A.app.innerHTML = '<section class="card">' + nav("labs") + '<p class="nm-bad">读取失败：' + esc(e.message || e) + "</p></section>";
    });
  };
  A.pages.notify = function (rid) {
    var k = key(); if (!k) return login(rid);
    A.app.innerHTML = '<section class="card ops"><div class="card-head"><h2>📣 发站内信</h2><span class="muted">只有站长能用</span></div>' + nav("notify") +
      '<label class="ntf-l">发给谁（钱包地址，一行一个，最多 50 个）</label><textarea id="ntf-to" rows="4" placeholder="0x…&#10;0x…"></textarea>' +
      '<button type="button" class="link" id="ntf-all">＋ 填入「全部 OTC 商户」（✔ 认证商家及以上，按本周名单）</button>' +
      '<label class="ntf-l">内容（1200 字以内）</label><textarea id="ntf-msg" rows="5" maxlength="1200" placeholder="比如：恭喜你获得本周贡献王，奖金已发到你的钱包，请查收 💜"></textarea>' +
      '<label class="ntf-l">点开跳到哪一页（可不填）</label><input id="ntf-link" placeholder="#/oracle">' +
      '<button type="button" class="nm-go" id="ntf-go">发送</button><p id="ntf-st" class="muted"></p>' +
      '<h3 class="ad-h">🗂 发送记录</h3><div id="ntf-log"><p class="muted">读取中…</p></div>' +
      '<p class="muted ptn-note">对方会在「📬 收件箱」看到，标题是「📣 站长通知」；开了通知的手机、电脑会弹提醒。</p></section>';
    var post = function (o) { o.key = k; return fetch("/api/inbox", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) }).then(function (r) { return r.json(); }); };
    post({ action: "adminlog" }).then(function (j) {
      if (!A.isCurrent(rid)) return;
      if (j.error && /口令/.test(j.error)) { try { localStorage.removeItem("fbKey"); } catch (e) {} return login(rid, j.error); }
      document.getElementById("ntf-log").innerHTML = j.error ? '<p class="nm-bad">' + esc(j.error) + "</p>" : logHtml(j.log);
    }, function () {});
    document.getElementById("ntf-all").onclick = function () { var t = document.getElementById("ntf-to"); if (!/@商户/.test(t.value)) t.value = "@商户" + (t.value.trim() ? "\n" + t.value.trim() : ""); };
    document.getElementById("ntf-go").onclick = function () {
      var b = this, st = document.getElementById("ntf-st"), to = document.getElementById("ntf-to").value, msg = document.getElementById("ntf-msg").value.trim(), link = document.getElementById("ntf-link").value.trim();
      var n = (to.toLowerCase().match(/0x[0-9a-f]{40}/g) || []).length, all = /@商户/.test(to);
      if (!n && !all) { st.textContent = "❌ 没找到有效地址"; return; }
      if (msg.length < 2) { st.textContent = "❌ 内容太短"; return; }
      if (!confirm(all ? "确定发给全部 OTC 商户" + (n ? "（再加 " + n + " 个地址）" : "") + "？" : "确定发给 " + n + " 个地址？")) return;
      b.disabled = true; st.textContent = "发送中…";
      post({ action: "admin", to: to, msg: msg, link: link }).then(function (j) {
        b.disabled = false;
        if (j.error) { st.textContent = "❌ " + j.error; return; }
        st.textContent = "✅ 已发给 " + j.n + " 个地址"; document.getElementById("ntf-msg").value = "";
        document.getElementById("ntf-log").innerHTML = logHtml(j.log);
      }, function (e) { b.disabled = false; st.textContent = "❌ 发送失败：" + (e.message || e); });
    };
  };

  // 🧭 站长统一后台总控台（#/admin）：按重要程度与收入高低排布——第一梯队 OTC后台 / LP拼车后台 / CNY出金后台（未来爆款），其余按收入降序分类
  var HUB_SECTIONS = [
    {
      title: "🔥 第一梯队 · 核心创收与资金调度",
      sub: "最重要与最高收入引擎：OTC 总盘 → 独立结算互转 → LP 拼车高息大池 → CNY 合规出金（未来爆款）",
      cols: 4,
      items: [
        { id: "partner", icon: "📊", name: "OTC 后台总盘（数据面板）", href: "#/partner", route: "#/partner", desc: "第一大核心收入：OTC 7 市场 1% 手续费、域名/借贷/会员净营收总盘、日/周/月曲线与合伙人分账。", live: 1 },
        { id: "settle", icon: "💸", name: "独立结算与高频互转台", href: "#/partner/settle", route: "#/partner/settle", desc: "站长专属高频互转与分账台：自定义增删常用账户、五币实时查链余额、动态比例分账与安全直转。" },
        { id: "lpmatch", icon: "🤝", name: "LP 拼车专户后台", href: "#/lpmatch/admin", route: "#/lpmatch/admin", desc: "核心持续收益引擎：541 分账 10% 平台净留存、开期管理、单币撮合发车、退款核验与每 3 天自动分红。", live: 1 },
        { id: "cnh", icon: "💴", name: "CNY 合规出金后台（未来爆款）", href: "#/cnh/admin", route: "#/cnh/admin", desc: "未来最大增量引擎：Anubis DAI 合规结汇 1.7% 净费（300 万美金/日架构）、7×24 自动打款监控与跨链归集。", live: 1 }
      ]
    },
    {
      title: "💰 第二梯队 · 交易创收与高客单业务",
      sub: "直接产生手续费、差价套利或抽佣收入的后台（按收入贡献从高到低）",
      cols: 2,
      items: [
        { id: "swap", icon: "⚡", name: "闪兑深度报表", href: "#/partner/swap", route: "#/partner/swap", desc: "全网 6 链聚合闪兑 + 美股闪兑 0.3% 路由费 + OTC 闪兑逐笔链上回执实收手续费。" },
        { id: "orders", icon: "📋", name: "OTC 全站订单监控", href: "#/orders", route: "#/orders", desc: "实时巡检 OTC 7 大币种市场在挂订单簿、域名挂单与最新链上成交明细。" },
        { id: "arb", icon: "🤖", name: "套利做市监控", href: "#/arb", route: "#/arb", desc: "OTC ⇄ 官方 DEX 自动差价套利钱包余额、累计净利与每笔两腿成交记录。" },
        { id: "rescue", icon: "🛡️", name: "被盗资产抢回控制台", href: "#/rescue/admin", route: "#/rescue/admin", desc: "高客单价资产追回服务：V4 永动金库周转监控、多案自动抢回守护进程管理。" }
      ]
    },
    {
      title: "📈 第三梯队 · 获客留存与奖池激励",
      sub: "拉新引流、留住大客户、激活成交复购的核心增长后台",
      cols: 2,
      items: [
        { id: "feedback", icon: "📮", name: "客户工单后台", href: "#/feedback/admin", route: "#/feedback/admin", desc: "大客户成交保障生命线：加急工单处理、AI 自动分诊、每日预言家神算子领奖审核。", live: 1 },
        { id: "growth", icon: "🚀", name: "流量推广计划", href: "#/partner/growth", route: "#/partner/growth", desc: "推广链接（?from=）渠道归因、转化漏斗追踪与裂变拉新排期。" },
        { id: "aireport", icon: "📈", name: "三站 AI · SEO 增长驾驶舱", href: "https://ailgns.dev/admin/ai-report/", route: "/admin/ai-report/", desc: "ailgns.dev · anubispulse.com · lgnswiki.org 三站自然搜索与 AI 推荐免费获客监控。", ext: 1 },
        { id: "lucky", icon: "🎲", name: "幸运随机空投奖池后台", href: "#/lucky/admin", route: "#/lucky/admin", desc: "全站唯一统一激励池 0xf1a8…a6c2 余额监控、手动/自动开奖与大额锦鲤截图复核。", live: 1 }
      ]
    },
    {
      title: "🎁 第四梯队 · 衍生变现与社群促活",
      sub: "潜力返佣通道、创世生肖 NFT 空投市场、社群裂变玩法与客户触达转化素材",
      cols: 3,
      items: [
        { id: "zodiac", icon: "🐲", name: "创世十二生肖 NFT 空投（隐藏预览）", href: "#/zodiac-preview", route: "#/zodiac-preview", desc: "创世域名专属空投：14 支 10s 星穹琉璃有声无水印视频、星座点亮改名权、守护神召唤与 8.8% 手续费独立交易市场原型。", live: 1 },
        { id: "party", icon: "🎉", name: "随机派对奖池后台", href: "#/party/admin", route: "#/party/admin", desc: "每晚 22:00 双托管自动开奖奖池余额、守护进程健康状态与公告配置。", live: 1 },
        { id: "offramp", icon: "💳", name: "全球消费卡配置台", href: "#/offramp/admin", route: "#/offramp/admin", desc: "配置 RedotPay / BiyaPay 消费卡返佣链接、Transak 参数与大额通道状态。" },
        { id: "notify", icon: "📣", name: "站长发站内信", href: "#/notify", route: "#/notify", desc: "向认证 OTC 商户或指定大户钱包定向推送站内通知与弹窗提醒，拉动复购。" },
        { id: "videos", icon: "🎬", name: "视频教程管理", href: "#/videos/admin", route: "#/videos/admin", desc: "上传与排序小白操作教程与每日社区会议视频，降低新手上手流失。" }
      ]
    },
    {
      title: "🛠 第五梯队 · 站务维护与内部辅助",
      sub: "宣传素材、内测审核、风险巡检与站长个人备忘",
      cols: 5,
      items: [
        { id: "posters", icon: "🖼", name: "宣传海报管理", href: "#/posters/admin", route: "#/posters/admin", desc: "上传、替换与排序各业务宣传海报与进群二维码。" },
        { id: "labs", icon: "🧪", name: "开发中… 审核台", href: "#/labs", route: "#/labs", desc: "隐藏内测新功能验收与上线前台放行清单。" },
        { id: "todo", icon: "📝", name: "站长待办与风险", href: "#/todo", route: "#/todo", desc: "每日紧急风险巡检滚动条、待办事项与安全手册。" },
        { id: "updates", icon: "🆕", name: "更新日志管理", href: "#/updates", route: "#/updates", desc: "记录平台版本更新历史（自动同步喂给 AI 客服）。" },
        { id: "med", icon: "💊", name: "吃药打卡", href: "#/med", route: "#/med", desc: "站长个人每日定时服药记录与提醒。" }
      ]
    }
  ];

  function fmtMoney(v, d) {
    var n = Number(v || 0);
    if (!isFinite(n)) return "0";
    return n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: d == null ? 2 : d });
  }

  function fmtAgeSec(sec) {
    if (sec == null || sec < 0) return "未上报";
    if (sec < 60) return sec + " 秒前";
    if (sec < 3600) return Math.floor(sec / 60) + " 分钟前";
    return Math.floor(sec / 3600) + " 小时前";
  }

  function fmtDeadline(ts) {
    if (!ts || ts <= 0) return "无硬截止";
    var diff = ts - Date.now();
    if (diff <= 0) return "已到期";
    var min = Math.floor(diff / 60000);
    if (min < 60) return "剩 " + min + " 分钟";
    var hr = Math.floor(min / 60);
    if (hr < 48) return "剩 " + hr + " 小时";
    return "剩 " + Math.ceil(hr / 24) + " 天";
  }

  function parseJsonSafe(s, fb) {
    try { return typeof s === "string" ? JSON.parse(s) : (s || fb); } catch (e) { return fb; }
  }

  A.pages.admin = function (rid) {
    var curTab = "today";
    try {
      var mTab = /[?&]tab=(today|products|system)/.exec(location.hash || "");
      if (mTab) curTab = mTab[1];
    } catch (e) {}

    var hubSectionsHtml = function () {
      return HUB_SECTIONS.map(function (sec) {
        return '<div class="adm-sec">' +
          '<div class="adm-sec-hd"><h3>' + esc(sec.title) + '</h3><span class="muted">' + esc(sec.sub) + "</span></div>" +
          '<div class="adm-grid c' + sec.cols + '">' +
            sec.items.map(function (it) {
              var ext = it.ext ? ' target="_blank" rel="noopener"' : "";
              return '<a href="' + esc(it.href) + '" class="adm-card" data-hub="' + esc(it.id) + '"' + ext + ">" +
                '<div class="adm-c-top">' +
                  '<span class="adm-c-ic">' + it.icon + "</span>" +
                  '<div class="adm-c-ti"><b>' + esc(it.name) + (it.ext ? ' <small class="adm-ext">↗</small>' : "") + '</b><code class="adm-route">' + esc(it.route) + "</code></div>" +
                "</div>" +
                '<p class="adm-c-desc">' + esc(it.desc) + "</p>" +
                '<span class="adm-c-go">进入管理 →</span>' +
              "</a>";
            }).join("") +
          "</div>" +
        "</div>";
      }).join("");
    };

    var postCockpit = function (payload) {
      return fetch("/api/cockpit", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload || {})
      }).then(function (r) {
        if (r.type === "opaqueredirect" || r.status === 401) {
          return { ok: false, authRequired: true, _httpStatus: r.status || 401, _jsonValid: false, error: "登录会话已过期，请重新输入作战台专属 Key" };
        }
        return r.json().then(function (j) {
          if (j && typeof j === "object" && !Array.isArray(j)) {
            return Object.assign({}, j, { _httpStatus: r.status, _jsonValid: true });
          }
          return { ok: false, error: "响应格式异常", _httpStatus: r.status, _jsonValid: false };
        }, function () {
          return { ok: false, error: "响应解析失败", _httpStatus: r.status, _jsonValid: false };
        });
      });
    };

    var isAllowedPrimaryHost = function () {
      try {
        var h = String((location && location.hostname) || "").toLowerCase();
        // 单元测试沙箱无 hostname 时放行，真实浏览器严格锁定主域名，绝不在镜像域/pages.dev 渲染主 Key 输入框
        if (!h) return true;
        return h === "ailgns.dev" || h === "www.ailgns.dev";
      } catch (e) {
        return false;
      }
    };

    var renderWrongHost = function (msg) {
      if (!A.isCurrent(rid)) return;
      A.app.innerHTML =
        '<section class="card ops ck-shell" data-nolang="1">' +
          '<div class="ck-login-box">' +
            '<div class="ck-login-ic">🛡️</div>' +
            '<h2>请通过官方主域名访问作战台</h2>' +
            '<p class="muted">' + esc(msg || "为保护专属 Key 安全，作战台仅允许在官方主域名 https://ailgns.dev 登录，禁止在镜像域或预览域输入口令。") + '</p>' +
            '<a href="https://ailgns.dev/#/admin" class="ck-btn pri ck-login-go">🔗 前往 https://ailgns.dev/#/admin</a>' +
          '</div>' +
        '</section>';
    };

    var renderLoadError = function (msg) {
      if (!A.isCurrent(rid)) return;
      A.app.innerHTML =
        '<section class="card ops ck-shell" data-nolang="1">' +
          '<div class="ck-login-box">' +
            '<div class="ck-login-ic">⚠️</div>' +
            '<h2>作战台数据读取失败</h2>' +
            '<p class="muted">' + esc(msg || "网络波动，未能读取最新快照（无需重新登录）。") + '</p>' +
            '<button type="button" class="ck-btn pri ck-login-go" id="ck-retry-load">🔄 重新加载</button>' +
          '</div>' +
        '</section>';
      var retryBtn = document.getElementById("ck-retry-load");
      if (retryBtn) retryBtn.onclick = function () { retryBtn.disabled = true; loadSnapshot(); };
    };

    var renderNeedLogin = function (msg) {
      if (!A.isCurrent(rid)) return;
      if (!isAllowedPrimaryHost()) { renderWrongHost(""); return; }
      A.app.innerHTML =
        '<section class="card ops ck-shell" data-nolang="1">' +
          '<div class="ck-login-box">' +
            '<div class="ck-login-ic">🧭</div>' +
            '<h2>AiLGNS 站长每日一步步作战台</h2>' +
            '<p class="muted">输入作战台专属 Key（已保存至 1Password），一次登录 30 天免输，无需邮箱验证码。</p>' +
            (msg ? '<p class="ck-login-err" id="ck-login-err">' + esc(msg) + '</p>' : '<p class="ck-login-err" id="ck-login-err" hidden></p>') +
            '<form id="ck-login-form" class="ck-login-form" method="post" autocomplete="on">' +
              '<input type="text" name="username" value="ailgns-cockpit" autocomplete="username" tabindex="-1" aria-hidden="true" hidden>' +
              '<input id="ck-key-in" class="ck-login-in" type="password" name="password" placeholder="粘贴或自动填充作战台专属 Key" autocomplete="current-password" required>' +
              '<button type="submit" class="ck-btn pri ck-login-go" id="ck-key-go">🔐 验证专属 Key 进入作战台</button>' +
            '</form>' +
            '<details class="ck-legacy-fold"><summary>📂 直接查看 23 个子后台快捷入口</summary><div class="ck-legacy-hub">' + hubSectionsHtml() + '</div></details>' +
          '</div>' +
        '</section>';
      var form = document.getElementById("ck-login-form");
      var inp = document.getElementById("ck-key-in");
      var btn = document.getElementById("ck-key-go");
      var errEl = document.getElementById("ck-login-err");
      if (form && inp && btn) {
        form.onsubmit = function (ev) {
          ev.preventDefault();
          var v = String(inp.value || "").trim();
          if (!v) return;
          btn.disabled = true;
          btn.textContent = "验证中…";
          if (errEl) { errEl.textContent = ""; errEl.hidden = true; }
          fetch("/api/cockpit", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "login", key: v })
          }).then(function (r) {
            return r.json().then(function (j) { return { status: r.status, j: j }; }, function () { return { status: r.status, j: null }; });
          }).then(function (res) {
            if (!A.isCurrent(rid)) return;
            if (res && res.status === 200 && res.j && res.j.ok) {
              inp.value = "";
              snapReqSeq++;
              loadSnapshot();
              return;
            }
            if (res && res.status === 403) {
              renderWrongHost(res.j && res.j.error ? String(res.j.error) : "");
              return;
            }
            btn.disabled = false;
            btn.textContent = "🔐 验证专属 Key 进入作战台";
            var em = (res && res.j && res.j.error) ? String(res.j.error) : "验证失败，请核对专属 Key 后重试";
            if (errEl) { errEl.textContent = em; errEl.hidden = false; }
          }, function () {
            if (!A.isCurrent(rid)) return;
            btn.disabled = false;
            btn.textContent = "🔐 验证专属 Key 进入作战台";
            if (errEl) { errEl.textContent = "网络波动，请稍后重试"; errEl.hidden = false; }
          });
        };
      }
    };

    var state = { snap: null, notice: "", pendingAssetOps: {}, inflightAssetOps: {}, inflightByAsset: {}, clockAnchorServerMs: null, clockAnchorMonoMs: null };
    try {
      var lvRaw = sessionStorage.getItem("ck_last_verify");
      if (lvRaw) {
        sessionStorage.removeItem("ck_last_verify");
        var lv = parseJsonSafe(lvRaw, null);
        if (lv && lv.stepStatus === "done") state.notice = "✅ 上一步已核验完成，已自动推进到下一步！";
        else if (lv && lv.needsShadowConfirm) state.notice = "🟢 实时核验已达标（影子观察期）：请点击「与实际一致 ✓」关闭此步。";
        else if (lv && lv.checkReason) state.notice = "⏳ 核验返回：" + String(lv.checkReason);
      }
    } catch (e) {}

    // per-tab 独占 sessionStorage + 按 (ownerEmail, assetId) 资产级单槽持久化幂等 + 服务端版本乐观锁管理器：
    // 1) 每个资产单槽完整持久化 {id, createdAt, action, assetId, productId, expectedVersion}，
    //    跨标签页并发由服务端资产单调版本号 expectedVersion 拦截，单标签页内由资产级单槽阻止相反操作乱序覆盖；
    // 2) 使用 snap.serverNowMs + 单调时钟 performance.now() 锚定时间，彻底免疫运行中系统校时跳变；
    // 3) readOpSlot 严格区分 absent / ok / error（读取异常或损坏 JSON 绝不当空覆写）；
    // 4) 彻底取消客户端基于本地/应用时间擅自清槽——即便超过 24h，也保留原凭证向服务端确认，
    //    仅在收到服务端匹配的明确终态（HTTP 200 ok+terminal 或 400/404/409 terminal 且 operationId 匹配）后，按 expectedOpId 精确清槽并校验删除回读！
    var OP_SLOT_PREFIX = "ck_op_v5:";
    var ASSET_OP_TTL_MS = 24 * 3600 * 1000;
    var monoNow = function () {
      try {
        if (typeof performance !== "undefined" && typeof performance.now === "function") {
          var v = performance.now();
          if (Number.isFinite(v)) return v;
        }
      } catch (e) {}
      return null;
    };
    var syncServerClock = function (serverNowMs) {
      var ms = Number(serverNowMs);
      if (Number.isSafeInteger(ms) && ms >= 1577836800000 && ms < 4102444800000) {
        state.clockAnchorServerMs = ms;
        state.clockAnchorMonoMs = monoNow();
      }
    };
    var hasServerClockAnchor = function () {
      return Number.isSafeInteger(state.clockAnchorServerMs) && state.clockAnchorMonoMs !== null;
    };
    var anchoredNow = function () {
      if (hasServerClockAnchor()) {
        var curM = monoNow();
        if (curM !== null) {
          return Math.round(state.clockAnchorServerMs + Math.max(0, curM - state.clockAnchorMonoMs));
        }
      }
      if (Number.isSafeInteger(state.clockAnchorServerMs)) return state.clockAnchorServerMs;
      return Date.now();
    };
    var MAX_ASSET_VERSION = Number.MAX_SAFE_INTEGER - 1;
    var normalizeOpEntry = function (val) {
      if (!val || typeof val !== "object" || Array.isArray(val)) return null;
      var id = typeof val.id === "string" ? val.id.trim() : "";
      var createdAt = Number(val.createdAt || 0);
      var action = typeof val.action === "string" ? val.action : "";
      var assetId = typeof val.assetId === "string" ? val.assetId.trim() : "";
      if (typeof val.productId !== "string") return null;
      var productId = val.productId.trim();
      var expectedVersion = val.expectedVersion;
      var m = /^[A-Za-z][A-Za-z0-9]{1,15}_(\d{13})_[A-Za-z0-9-]{6,48}$/.exec(id);
      if (!m || Number(m[1]) !== createdAt) return null;
      if (!Number.isSafeInteger(createdAt) || createdAt < 1577836800000 || createdAt >= 4102444800000) return null;
      if (action !== "claim_asset" && action !== "ignore_asset") return null;
      if (!assetId) return null;
      if (action === "claim_asset" && (!productId || !/^[A-Za-z0-9_.-]{1,48}$/.test(productId))) return null;
      if (action === "ignore_asset" && productId !== "") return null;
      if (typeof expectedVersion !== "number" || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= MAX_ASSET_VERSION) return null;
      return {
        id: id,
        createdAt: createdAt,
        action: action,
        assetId: assetId,
        productId: productId,
        expectedVersion: expectedVersion,
        persisted: true,
      };
    };
    var getSessionStore = function () {
      try { return window.sessionStorage || null; } catch (e) { return null; }
    };
    var slotKeyFor = function (assetKey) { return OP_SLOT_PREFIX + assetKey; };
    var readOpSlot = function (assetKey) {
      var st = getSessionStore();
      if (!st) return { status: "error", error: "当前浏览器不支持 sessionStorage，为防止重复写入已拦截本次操作" };
      var raw;
      try { raw = st.getItem(slotKeyFor(assetKey)); } catch (e) {
        return { status: "error", error: "读取浏览器会话存储失败，无法确认是否存在未决幂等凭证，请刷新或恢复存储权限后重试" };
      }
      if (raw === null || raw === undefined) return { status: "absent" };
      try {
        var parsed = JSON.parse(raw);
        var norm = normalizeOpEntry(parsed);
        if (!norm) return { status: "error", error: "本地未决操作凭证已损坏，为防止覆盖原凭证已拦截；请关闭并重新打开当前标签页（或清理该标签页会话存储）后重试" };
        return { status: "ok", entry: norm };
      } catch (e2) {
        return { status: "error", error: "本地未决操作凭证解析失败，为防止重复提交已拦截；请关闭并重新打开当前标签页（或清理会话存储）后重试" };
      }
    };
    var writeOpSlot = function (assetKey, entry) {
      var st = getSessionStore();
      if (!st || !entry || !entry.id || !Number.isSafeInteger(entry.createdAt)) return false;
      var sk = slotKeyFor(assetKey);
      var payload = JSON.stringify({
        id: entry.id,
        createdAt: entry.createdAt,
        action: entry.action,
        assetId: entry.assetId,
        productId: entry.productId,
        expectedVersion: entry.expectedVersion,
      });
      try {
        st.setItem(sk, payload);
        if (st.getItem(sk) === payload) {
          entry.persisted = true;
          return true;
        }
      } catch (e) {}
      entry.persisted = false;
      return false;
    };
    var assetSlotKey = function (aid) {
      var who = (state.snap && state.snap.ownerEmail) ? String(state.snap.ownerEmail) : "owner";
      return JSON.stringify([who, String(aid || "")]);
    };
    var findAssetVersionState = function (aid) {
      var list = (state.snap && Array.isArray(state.snap.assets)) ? state.snap.assets : [];
      for (var i = 0; i < list.length; i++) {
        if (list[i] && String(list[i].id || "") === String(aid || "")) {
          var v = list[i].version;
          if (typeof v !== "number" || !Number.isSafeInteger(v) || v < -1) return { status: "missing" };
          if (v === -1) return { status: "corrupt" };
          if (v >= MAX_ASSET_VERSION) return { status: "exhausted" };
          return { status: "ok", version: v };
        }
      }
      return { status: "missing" };
    };
    var clearAssetOpId = function (assetKey, expectedOpId) {
      var st = getSessionStore();
      if (!st) return { ok: false, error: "会话存储不可用，无法清理已完成凭证" };
      var rd = readOpSlot(assetKey);
      if (rd.status === "error") return { ok: false, error: rd.error };
      if (rd.status === "ok" && rd.entry.id === expectedOpId) {
        try {
          st.removeItem(slotKeyFor(assetKey));
          if (st.getItem(slotKeyFor(assetKey)) !== null) {
            return { ok: false, error: "清除本地已完成凭证后回读校验失败，请刷新页面" };
          }
        } catch (e) {
          return { ok: false, error: "清除本地已完成凭证失败，请刷新页面避免重放旧操作" };
        }
      }
      if (Object.prototype.hasOwnProperty.call(state.pendingAssetOps, assetKey)) {
        var cur = state.pendingAssetOps[assetKey];
        if (cur && cur.id === expectedOpId) delete state.pendingAssetOps[assetKey];
      }
      return { ok: true };
    };
    var actionLabel = function (act) { return act === "claim_asset" ? "认领" : "忽略"; };
    var acquireAssetOp = function (assetKey, act, aid, pid, prefix) {
      var now = anchoredNow();
      var slot = readOpSlot(assetKey);
      if (slot.status === "error") {
        return { ok: false, storageError: true, error: slot.error };
      }
      var existing = slot.status === "ok" ? slot.entry : state.pendingAssetOps[assetKey];
      if (existing) {
        state.pendingAssetOps[assetKey] = existing;
        // 资产级严格互斥：未拿到服务端明确终态前绝不按本地时间擅自清槽，也绝不允许同资产发起相反操作或改参数！
        // 即便本地判断已超过 24h，也保留原 id/createdAt/expectedVersion 发给服务端由数据库权威时钟裁决（命中永久回执或持久化 D:409E）。
        if (existing.action !== act || existing.assetId !== aid || existing.productId !== pid) {
          return {
            ok: false,
            conflictPending: true,
            error: "该资产存在未确认的「" + actionLabel(existing.action) + "」操作（上次结果未明），为防止乱序覆盖已拦截本次「" + actionLabel(act) + "」；请先点击原「" + actionLabel(existing.action) + "」完成服务端确认后再切换操作",
          };
        }
        if (!writeOpSlot(assetKey, existing)) {
          return { ok: false, storageError: true, error: "浏览器会话存储写入受限，无法校验幂等凭证持久化，请清理空间或恢复权限后重试" };
        }
        return { ok: true, id: existing.id, createdAt: existing.createdAt, expectedVersion: existing.expectedVersion };
      }
      var verState = findAssetVersionState(aid);
      if (verState.status === "corrupt") {
        return { ok: false, versionCorrupt: true, error: "该资产版本元数据已损坏（-1），请先排查修复数据库后再操作" };
      }
      if (verState.status === "exhausted") {
        return { ok: false, versionExhausted: true, error: "该资产版本号已达安全上限，不可继续提交" };
      }
      if (verState.status !== "ok") {
        return { ok: false, resyncSnapshot: true, error: "未读取到该资产最新版本号，正在刷新快照，请稍候重试" };
      }
      var curVer = verState.version;
      var rnd = (typeof crypto !== "undefined" && crypto.randomUUID)
        ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
        : (Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10)).slice(0, 16);
      var entry = {
        id: prefix + "_" + now + "_" + rnd,
        createdAt: now,
        action: act,
        assetId: aid,
        productId: pid,
        expectedVersion: curVer,
        persisted: false,
      };
      if (!writeOpSlot(assetKey, entry)) {
        return { ok: false, storageError: true, error: "浏览器会话存储不可用或已满，为防止重复写入已拦截本次操作，请清理空间后重试" };
      }
      state.pendingAssetOps[assetKey] = entry;
      return { ok: true, id: entry.id, createdAt: entry.createdAt, expectedVersion: entry.expectedVersion };
    };
    var isDefinitiveSuccess = function (r, expectedOpId) {
      return !!(
        r &&
        r._jsonValid === true &&
        r._httpStatus === 200 &&
        r.ok === true &&
        r.terminal === true &&
        r.expired !== true &&
        !r.error &&
        r.operationId === expectedOpId
      );
    };
    var isDefinitiveTerminalErr = function (r, expectedOpId) {
      if (!r || r._jsonValid !== true || r.ok !== false || r.terminal !== true || r.operationId !== expectedOpId) return false;
      var st = Number(r._httpStatus || 0);
      return st === 400 || st === 404 || st === 409;
    };

    var renderApp = function () {
      if (!A.isCurrent(rid)) return;
      var s = state.snap;
      if (!s) return;
      var sigMap = {};
      (s.signals || []).forEach(function (sg) { sigMap[sg.id] = sg; });
      var prodMap = {};
      (s.products || []).forEach(function (p) { prodMap[p.id] = p; });

      var tickOk = s.tickAgeSec >= 0 && s.tickAgeSec <= 180;
      var sgOk = s.sgAgeSec >= 0 && s.sgAgeSec <= 300;
      var headBar =
        '<div class="ck-top">' +
          '<div class="ck-top-l">' +
            '<span class="ck-date">📅 ' + esc(s.planDate || "") + '</span>' +
            '<span class="ck-prog">已完成 <b>' + Number(s.doneCount || 0) + "/" + Number(s.totalFrozen || 0) + '</b></span>' +
          '</div>' +
          '<div class="ck-top-r">' +
            '<span class="ck-dot ' + (tickOk ? "ok" : "warn") + '">云端 ' + esc(fmtAgeSec(s.tickAgeSec)) + '</span>' +
            '<span class="ck-dot ' + (sgOk ? "ok" : "warn") + '">新加坡 ' + esc(fmtAgeSec(s.sgAgeSec)) + '</span>' +
            '<button type="button" class="ck-mini-btn" id="ck-ref-now">🔄 刷新</button>' +
            '<button type="button" class="ck-mini-btn" id="ck-logout-btn">🚪 退出</button>' +
          '</div>' +
        '</div>' +
        '<div class="ck-tabs" role="tablist">' +
          '<button type="button" class="ck-tab' + (curTab === "today" ? " on" : "") + '" data-ck-tab="today">🎯 今日</button>' +
          '<button type="button" class="ck-tab' + (curTab === "products" ? " on" : "") + '" data-ck-tab="products">📌 产品·待办</button>' +
          '<button type="button" class="ck-tab' + (curTab === "system" ? " on" : "") + '" data-ck-tab="system">📂 系统·后台</button>' +
        '</div>' +
        (state.notice ? '<div class="ck-toast" id="ck-toast">' + esc(state.notice) + '</div>' : "");

      var renderRescueGasBox = function (onlyAlert) {
        var rw = s.rescueWallets;
        var list = rw && Array.isArray(rw.wallets) ? rw.wallets : [];
        if (!list.length) return "";
        var totalN = list.length;
        var critN = list.filter(function (w) { return w && w.level === "critical"; }).length;
        var warnN = list.filter(function (w) { return w && w.level === "warn"; }).length;
        var okN = list.filter(function (w) { return w && w.level === "ok"; }).length;
        var unkN = totalN - critN - warnN - okN;
        var need = list.filter(function (w) { return w && (w.level === "critical" || w.level === "warn"); });
        var fetchedAt = Number((rw && rw.fetchedAt) || 0);
        var ageSec = fetchedAt > 0 ? Math.max(0, Math.floor((Date.now() - fetchedAt) / 1000)) : -1;
        var isStale = ageSec > 300;
        if (onlyAlert && !need.length && unkN < totalN) return "";
        var sevOrd = { critical: 0, warn: 1, unknown: 2, ok: 3 };
        var rowsToShow = list.slice().sort(function (a, b) {
          return (sevOrd[a.level] !== undefined ? sevOrd[a.level] : 9) - (sevOrd[b.level] !== undefined ? sevOrd[b.level] : 9);
        });
        var ageTxt = ageSec >= 0 ? (" · " + fmtAgeSec(ageSec)) : "";
        var statusTxt = need.length
          ? (need.length + " 个需补气" + (unkN ? (" · " + unkN + " 个待刷新") : ""))
          : (unkN > 0
            ? (unkN + "/" + totalN + " 待刷新")
            : (isStale ? ("快照偏旧，请刷新") : (okN + "/" + totalN + " 充足 ✓")));
        var hdTitle = onlyAlert
          ? (need.length
            ? ((critN ? "🚨 防抢小号余额告急 · 请立即充值" : "⚠️ 防抢小号水位偏低 · 建议尽快补气") + "（" + need.length + " 个" + ageTxt + "）")
            : ("⚪ 防抢小号余额读取超时 · 请点刷新复核（" + unkN + "/" + totalN + "）"))
          : ("⛽ 防抢 " + totalN + " 小号实时弹药与充值地址（" + statusTxt + ageTxt + "）");
        var boxCls = onlyAlert ? (critN ? " is-crit" : (warnN ? " is-warn" : "")) : (critN ? " is-crit" : (warnN ? " is-warn" : ""));
        var rowsHtml = rowsToShow.map(function (w) {
          var cls = w.level === "critical" ? "bad" : (w.level === "warn" ? "warn" : (w.level === "ok" ? "ok" : "unk"));
          var stTxt = w.level === "critical" ? "🔴 请立即充值" : (w.level === "warn" ? "🟡 建议补气" : (w.level === "ok" ? "🟢 充足" : "⚪ 待刷新"));
          var balTxt = (w.dai !== null && w.dai !== undefined && isFinite(Number(w.dai))) ? (Number(w.dai).toFixed(2) + " DAI") : "—";
          return '<div class="ck-gas-row is-' + cls + '">' +
            '<div class="ck-gas-main">' +
              '<div class="ck-gas-hd">' +
                '<span class="ck-tag ' + (cls === "unk" ? "muted" : cls) + '">' + stTxt + '</span>' +
                '<b>' + esc(w.label) + '</b>' +
                '<span class="muted ck-sm">(' + esc(w.role) + ')</span>' +
                '<b class="ck-gas-bal">' + esc(balTxt) + '</b>' +
                '<span class="muted ck-sm">红线 &lt;' + Number(w.critDai || 0) + ' · 建议 ' + esc(w.targetText || "") + '</span>' +
              '</div>' +
              '<div class="ck-gas-addr-line">' +
                '<a class="ck-gas-addr" href="#/scan/address/' + esc(w.address) + '">' + esc(w.address) + '</a>' +
                '<button type="button" class="ck-mini-btn ck-copy-btn" data-ck-copy="' + esc(w.address) + '">复制地址</button>' +
              '</div>' +
              (w.level !== "ok" ? '<div class="ck-gas-act">👉 ' + esc(w.actionText || "") + '</div>' : '<div class="muted ck-sm">' + esc(w.roleNote || "") + '</div>') +
            '</div>' +
          '</div>';
        }).join("");
        return '<div class="ck-box ck-gas-box' + boxCls + '">' +
          '<div class="ck-gas-top"><h3 class="ck-box-h">' + esc(hdTitle) + '</h3><a href="#/rescue/admin" class="ck-mini-link">去抢回后台 →</a></div>' +
          '<div class="ck-gas-grid">' + rowsHtml + '</div>' +
        '</div>';
      };

      var bodyHtml = "";
      if (curTab === "today") {
        // 1) P0 红条置顶（不占 5 步名额）
        var p0Html = (s.p0Steps || []).map(function (p0) {
          var sg = sigMap[p0.signal_id] || {};
          var acked = Number(sg.acked_episode || 0) >= Number(p0.episode || 0) && Number(sg.acked_at || 0) > 0;
          return '<div class="ck-p0">' +
            '<div class="ck-p0-hd"><span class="ck-tag bad">🚨 P0 止血</span>' + (acked ? '<span class="ck-tag muted">已静音15分</span>' : "") + '</div>' +
            '<div class="ck-p0-ti">' + esc(p0.title) + '</div>' +
            '<div class="ck-p0-acts">' +
              '<button type="button" class="ck-btn bad" data-ck-go="' + esc(p0.id) + '">立即处理 →</button>' +
              '<button type="button" class="ck-btn" data-ck-verify="' + esc(p0.id) + '">🔍 核验</button>' +
              (!acked ? '<button type="button" class="ck-btn ghost" data-ck-ack="' + esc(p0.id) + '">我知道了</button>' : "") +
            '</div>' +
          '</div>';
        }).join("");

        // 2) 今日 5 步主卡（仅展开当前第 1 个未完成步骤，其余各缩 1 行）
        var frozen = s.frozenSteps || [];
        var activeStep = null;
        for (var i = 0; i < frozen.length; i++) {
          if (frozen[i].status !== "done" && frozen[i].status !== "expired" && frozen[i].status !== "superseded") {
            activeStep = frozen[i];
            break;
          }
        }

        var activeHtml = "";
        if (s.canFinishToday) {
          activeHtml =
            '<div class="ck-done-card">' +
              '<div class="ck-done-ic">🎉</div>' +
              '<h3>今天收工！</h3>' +
              '<p class="muted">今日锁定步骤已全部闭环，所有核心资金信号绿灯在线、无未结 P0 止血项。</p>' +
              '<button type="button" class="ck-btn" id="ck-freeze-btn">🔄 复查是否有新候选</button>' +
            '</div>';
        } else if (activeStep) {
          var scObj = parseJsonSafe(activeStep.score_json, {});
          var prod = prodMap[activeStep.product_id] || {};
          var sig = activeStep.signal_id ? sigMap[activeStep.signal_id] : null;
          var isShadow = activeStep.verify_mode === "shadow";
          var isManual = activeStep.verify_mode === "manual";
          var shadowReady = isShadow && sig && sig.effective_status === "OK";
          activeHtml =
            '<div class="ck-cur-card">' +
              '<div class="ck-cur-meta">' +
                '<span class="ck-step-no">第 ' + Number(activeStep.slot || 1) + ' 步</span>' +
                (activeStep.lane === "strategic" ? '<span class="ck-tag strat">🚀 固定战略位</span>' : "") +
                (Number(activeStep.owes_user || 0) === 1 ? '<span class="ck-tag warn">欠用户 · 不可延后</span>' : "") +
                (isShadow ? '<span class="ck-tag shadow">影子观察中</span>' : "") +
                '<span class="ck-dl">⏱ ' + esc(fmtDeadline(activeStep.deadline_at)) + '</span>' +
              '</div>' +
              '<h3 class="ck-cur-ti">' + esc((prod.icon ? prod.icon + " " : "") + activeStep.title) + '</h3>' +
              (scObj.summary ? '<div class="ck-score-line">' + esc(scObj.summary) + '</div>' : "") +
              (activeStep.action_hint ? '<p class="ck-cur-hint">' + esc(activeStep.action_hint) + '</p>' : "") +
              (isManual && activeStep.lane === "strategic"
                ? '<input type="text" class="ck-next-in" id="ck-next-act" placeholder="完成后顺手填一句：该项目的下一步动作（选填，防停滞）" maxlength="100">'
                : "") +
              '<div class="ck-cur-acts">' +
                '<button type="button" class="ck-btn pri" data-ck-go="' + esc(activeStep.id) + '">🚀 去处理</button>' +
                (isManual
                  ? '<button type="button" class="ck-btn ok" data-ck-manual="' + esc(activeStep.id) + '">✓ 确认已完成</button>'
                  : '<button type="button" class="ck-btn" data-ck-verify="' + esc(activeStep.id) + '">🔍 实时核验</button>') +
                (shadowReady
                  ? '<button type="button" class="ck-btn ok" data-ck-shadow-ok="' + esc(activeStep.id) + '">✓ 与实际一致（关闭）</button>' +
                    '<button type="button" class="ck-btn ghost" data-ck-shadow-bad="' + esc(activeStep.id) + '">⚠️ 有误判</button>'
                  : "") +
                (Number(activeStep.owes_user || 0) === 0
                  ? '<button type="button" class="ck-btn ghost" data-ck-snooze="' + esc(activeStep.id) + '">今天不做</button>'
                  : "") +
              '</div>' +
            '</div>';
        } else {
          activeHtml =
            '<div class="ck-empty-card">' +
              '<h3>📋 今日清单暂未生成或暂无待办</h3>' +
              '<p class="muted">' + (s.finishReason && s.finishReason !== "all_clear" ? ("当前尚不可标收工（" + esc(s.finishReason) + "）") : "每天北京时间 08:30 自动锁定今日 5 步，也可现在手动生成。") + '</p>' +
              '<button type="button" class="ck-btn pri" id="ck-freeze-btn">✨ 立即生成今日 5 步</button>' +
            '</div>';
        }

        // 3) 其余步骤各占一行
        var listHtml = frozen.length
          ? '<div class="ck-queue">' + frozen.map(function (st) {
              var isDone = st.status === "done";
              var isCur = activeStep && activeStep.id === st.id;
              var mark = isDone ? "✓" : isCur ? "▶" : (st.lane === "strategic" ? "☆" : "○");
              return '<div class="ck-q-row' + (isDone ? " done" : isCur ? " cur" : "") + '">' +
                '<span class="ck-q-mk">' + mark + '</span>' +
                '<span class="ck-q-no">' + Number(st.slot || 0) + '</span>' +
                '<span class="ck-q-ti">' + esc(st.title) + '</span>' +
                '<span class="ck-q-st">' + esc(isDone ? "已完成" : (st.status === "snoozed" ? "已延后" : fmtDeadline(st.deadline_at))) + '</span>' +
              '</div>';
            }).join("") + '</div>'
          : "";

        var debtFoot = Number(s.owesOpenCount || 0) > 0
          ? '<div class="ck-debt-bar">⚠️ 当前欠用户未结义务 <b>' + Number(s.owesOpenCount) + '</b> 项（跨日不清零，直到真实结清）</div>'
          : "";

        var gasAlertTop = renderRescueGasBox(true);
        var gasAllBottom = gasAlertTop ? "" : renderRescueGasBox(false);
        bodyHtml = p0Html + gasAlertTop + activeHtml + listHtml + debtFoot + gasAllBottom;
      } else if (curTab === "products") {
        // 产品潜力排档 + 新增候补 + 旧待办冷库
        var prodRows = (s.products || []).map(function (p) {
          var opts = ["S+", "S", "A", "B"].map(function (t) {
            return '<option value="' + t + '"' + (p.tier === t ? " selected" : "") + '>' + t + '</option>';
          }).join("");
          return '<div class="ck-prod-row">' +
            '<div class="ck-prod-l"><span class="ck-prod-ic">' + esc(p.icon || "📦") + '</span><div><b>' + esc(p.name) + '</b><div class="muted ck-sm">' + (p.revenue_key ? ("收入口径：" + esc(p.revenue_key)) : "收入未接入（按潜力排序）") + ' · ' + esc(p.stage === "prelaunch" ? "冷启动/待上线" : "运行中") + '</div></div></div>' +
            '<div class="ck-prod-r">' +
              '<select class="ck-tier-sel" data-ck-tier="' + esc(p.id) + '" aria-label="潜力档位">' + opts + '</select>' +
              '<a href="' + esc(p.admin_route || "#/admin") + '" class="ck-mini-link">后台 →</a>' +
            '</div>' +
          '</div>';
        }).join("");

        var prodOpts = (s.products || []).map(function (p) {
          return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>';
        }).join("");

        var addBlHtml =
          '<div class="ck-box">' +
            '<h3 class="ck-box-h">➕ 记一条明日候选事项（自动参与次日 08:30 排序）</h3>' +
            '<div class="ck-add-row">' +
              '<select id="ck-bl-prod" class="ck-in">' + prodOpts + '</select>' +
              '<select id="ck-bl-lane" class="ck-in"><option value="strategic">🚀 战略大项目</option><option value="ops">🛠 日常运营</option></select>' +
              '<input type="text" id="ck-bl-title" class="ck-in ck-in-wide" placeholder="用动词写清一步动作（45分钟内可做完）" maxlength="100">' +
              '<button type="button" class="ck-btn pri" id="ck-bl-add">加入候选</button>' +
            '</div>' +
          '</div>';

        var blListHtml = (s.backlog || []).length
          ? '<div class="ck-box"><h3 class="ck-box-h">📋 当前候选池（' + s.backlog.length + ' 项）</h3>' +
              s.backlog.map(function (b) {
                var pr = prodMap[b.product_id] || {};
                return '<div class="ck-q-row"><span class="ck-q-mk">' + (b.lane === "strategic" ? "🚀" : "○") + '</span><span class="ck-q-ti"><b>' + esc(pr.name || b.product_id) + '</b> · ' + esc(b.title) + '</span><span class="ck-q-st">' + esc(fmtDeadline(b.deadline_at)) + '</span></div>';
              }).join("") +
            '</div>'
          : "";

        var coldItems = (s.legacyTodo || []).map(function (it) {
          return '<div class="ck-cold-row">' +
            '<div class="ck-cold-l"><b>' + esc(it.title) + '</b><div class="muted ck-sm">' + esc(it.note) + '</div></div>' +
            (it.reclaimed
              ? '<span class="ck-tag ok">已捞回</span>'
              : '<button type="button" class="ck-mini-btn" data-ck-reclaim="' + esc(it.id) + '">捞回候选</button>') +
          '</div>';
        }).join("");

        bodyHtml =
          '<div class="ck-box"><h3 class="ck-box-h">🏆 产品未来潜力排档（硬限 S+ ≤ 2 个、S ≤ 3 个，30 天必复评）</h3>' + prodRows + '</div>' +
          addBlHtml +
          blListHtml +
          '<details class="ck-box ck-cold-box"><summary class="ck-box-h">🧊 旧待办冷库（原 #/todo 只读保留，共 ' + (s.legacyTodo || []).length + ' 条，按需逐条捞回）</summary>' + coldItems + '</details>';
      } else {
        // 系统体检 + 资产发现 + 原 23 后台全量入口
        var sigRows = (s.signals || []).map(function (sg) {
          var st = sg.effective_status || sg.status || "UNKNOWN";
          var cls = st === "OK" ? "ok" : (st === "BREACH" ? "bad" : "unk");
          var icon = st === "OK" ? "🟢" : (st === "BREACH" ? "🔴" : "⚪");
          var age = sg.evaluated_at ? Math.max(0, Math.round((s.serverNowMs - Number(sg.evaluated_at)) / 1000)) : -1;
          return '<div class="ck-sig-row">' +
            '<div class="ck-sig-l"><span class="ck-sig-badge ' + cls + '">' + icon + " " + esc(st) + '</span><div><b>' + esc(sg.title) + '</b><div class="muted ck-sm">' + esc(sg.id) + ' · 模式：' + (sg.mode === "auto" ? "自动核销" : "影子观察") + ' · 原因：' + esc(sg.effective_reason || sg.reason_code || "ok") + '</div></div></div>' +
            '<span class="ck-q-st">' + esc(fmtAgeSec(age)) + '</span>' +
          '</div>';
        }).join("");

        var assetRows = (s.assets || []).length
          ? (s.assets || []).map(function (as) {
              var stCls = as.state === "unclaimed" ? "warn" : (as.state === "suspected_offline" ? "bad" : "ok");
              var stTxt = as.state === "unclaimed" ? "待认领" : (as.state === "suspected_offline" ? "疑似下线" : (as.state === "ignored" ? "已忽略" : "已认领"));
              return '<div class="ck-sig-row">' +
                '<div class="ck-sig-l"><span class="ck-tag ' + stCls + '">' + stTxt + '</span><div><b>' + esc(as.native_id) + '</b><div class="muted ck-sm">来源：' + esc(as.source) + (as.product_id ? (" · 归属：" + esc(as.product_id)) : "") + '</div></div></div>' +
                (as.state === "unclaimed"
                  ? '<span class="ck-ret-acts"><button type="button" class="ck-mini-btn" data-ck-claim="' + esc(as.id) + '">认领</button><button type="button" class="ck-mini-btn" data-ck-ignore="' + esc(as.id) + '">忽略</button></span>'
                  : "") +
              '</div>';
            }).join("")
          : '<p class="muted ck-sm">新加坡看门狗上报后，全量守护服务与未来新站点将自动出现在此处供一键认领。</p>';

        bodyHtml =
          renderRescueGasBox(false) +
          '<div class="ck-box"><h3 class="ck-box-h">🚦 核心三值信号体检（OK / BREACH / UNKNOWN · 零假绿灯）</h3>' + (sigRows || '<p class="muted ck-sm">等待首次定时评估…</p>') + '</div>' +
          '<div class="ck-box"><h3 class="ck-box-h">🛰️ 自动发现资产清单（' + (s.assets || []).length + ' 项）</h3>' + assetRows + '</div>' +
          '<div class="ck-box"><h3 class="ck-box-h">📂 全站 23 个子后台快捷入口</h3>' + hubSectionsHtml() + '</div>';
      }

      A.app.innerHTML = '<section class="card ops ck-shell" data-nolang="1">' + headBar + bodyHtml + '</section>';

      // 绑定所有事件（严格无内联事件，100% CSP 合规）
      A.app.querySelectorAll("[data-ck-copy]").forEach(function (b) {
        b.onclick = function (ev) {
          if (ev) ev.stopPropagation();
          var txt = b.getAttribute("data-ck-copy") || "";
          if (!txt) return;
          if (A.copyText) A.copyText(txt, b);
          else if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { b.textContent = "已复制"; setTimeout(function () { b.textContent = "复制地址"; }, 1200); });
        };
      });
      A.app.querySelectorAll("[data-ck-tab]").forEach(function (b) {
        b.onclick = function () { curTab = b.getAttribute("data-ck-tab"); state.notice = ""; renderApp(); };
      });
      var refBtn = document.getElementById("ck-ref-now");
      if (refBtn) refBtn.onclick = function () {
        refBtn.disabled = true; refBtn.textContent = "刷新中…";
        postCockpit({ action: "refresh_now" }).then(function (r) {
          if (!A.isCurrent(rid)) return;
          if (r && r.authRequired) { renderNeedLogin(r.error); return; }
          state.notice = r && r.ok ? "✅ 已完成最新实时巡检" : ("⚠️ " + (r && r.error ? r.error : "刷新失败"));
          loadSnapshot();
        });
      };
      var outBtn = document.getElementById("ck-logout-btn");
      if (outBtn) outBtn.onclick = function () {
        outBtn.disabled = true;
        snapReqSeq++;
        postCockpit({ action: "logout" }).then(function (r) {
          if (!A.isCurrent(rid)) return;
          if (r && (r.ok || r.authRequired)) {
            snapReqSeq++;
            state.snap = null;
            state.notice = "";
            renderNeedLogin("已安全退出当前设备登录（服务端令牌已吊销）。");
          } else {
            outBtn.disabled = false;
            state.notice = "⚠️ 退出请求未确认，请重试以确保清除会话";
            renderApp();
          }
        }, function () {
          if (!A.isCurrent(rid)) return;
          outBtn.disabled = false;
          state.notice = "⚠️ 网络波动，退出未确认，请重试";
          renderApp();
        });
      };
      var frzBtn = document.getElementById("ck-freeze-btn");
      if (frzBtn) frzBtn.onclick = function () {
        frzBtn.disabled = true;
        postCockpit({ action: "freeze_today" }).then(function (r) {
          state.notice = r && r.ok ? "✅ 今日 5 步清单已更新" : ("⚠️ " + (r && r.error ? r.error : "生成失败"));
          loadSnapshot();
        });
      };
      A.app.querySelectorAll("[data-ck-go]").forEach(function (b) {
        b.onclick = function () {
          var sid = b.getAttribute("data-ck-go");
          var target = (s.allActiveSteps || []).find(function (x) { return x.id === sid; });
          if (!target) return;
          try { sessionStorage.setItem("ck_active_step", JSON.stringify({ stepId: target.id, slot: target.slot, title: target.title })); } catch (e) {}
          postCockpit({ action: "start_step", stepId: sid }).catch(function () {});
          var rt = target.admin_route || "#/admin";
          if (rt.indexOf("#/") === 0) location.hash = rt;
          else window.open(rt, "_blank", "noopener");
        };
      });
      A.app.querySelectorAll("[data-ck-verify]").forEach(function (b) {
        b.onclick = function () {
          var sid = b.getAttribute("data-ck-verify");
          b.disabled = true; b.textContent = "核验中…";
          postCockpit({ action: "verify_step", stepId: sid }).then(function (r) {
            if (r && r.stepStatus === "done") state.notice = "✅ 实时核验通过，本步已完成！";
            else if (r && r.needsShadowConfirm) state.notice = "🟢 影子核验已达标：请点「与实际一致（关闭）」完成核对。";
            else state.notice = "⏳ 尚未满足闭环条件：" + String((r && (r.checkReason || r.error || r.signalReason)) || "请继续处理");
            loadSnapshot();
          });
        };
      });
      A.app.querySelectorAll("[data-ck-manual]").forEach(function (b) {
        b.onclick = function () {
          var sid = b.getAttribute("data-ck-manual");
          var nxtEl = document.getElementById("ck-next-act");
          b.disabled = true;
          postCockpit({ action: "manual_done", stepId: sid, nextAction: nxtEl ? nxtEl.value : "" }).then(function (r) {
            state.notice = r && r.ok ? "✅ 已记录完成，自动推进到下一步！" : ("⚠️ " + (r && r.error ? r.error : "操作失败"));
            loadSnapshot();
          });
        };
      });
      A.app.querySelectorAll("[data-ck-shadow-ok]").forEach(function (b) {
        b.onclick = function () {
          b.disabled = true;
          postCockpit({ action: "confirm_shadow", stepId: b.getAttribute("data-ck-shadow-ok"), agree: true }).then(function (r) {
            state.notice = r && r.ok ? "✅ 已确认影子结果与实际一致，步骤关闭！" : ("⚠️ " + (r && r.error ? r.error : "关闭失败"));
            loadSnapshot();
          });
        };
      });
      A.app.querySelectorAll("[data-ck-shadow-bad]").forEach(function (b) {
        b.onclick = function () {
          b.disabled = true;
          postCockpit({ action: "confirm_shadow", stepId: b.getAttribute("data-ck-shadow-bad"), agree: false }).then(function (r) {
            state.notice = r && r.message ? ("⚠️ " + r.message) : "⚠️ 已上报偏差";
            loadSnapshot();
          });
        };
      });
      A.app.querySelectorAll("[data-ck-ack]").forEach(function (b) {
        b.onclick = function () {
          b.disabled = true;
          postCockpit({ action: "ack_p0", stepId: b.getAttribute("data-ck-ack") }).then(function () {
            state.notice = "🔕 已静音该 P0 催办 15 分钟（问题未解除前红条保留）";
            loadSnapshot();
          });
        };
      });
      A.app.querySelectorAll("[data-ck-snooze]").forEach(function (b) {
        b.onclick = function () {
          b.disabled = true;
          postCockpit({ action: "snooze_step", stepId: b.getAttribute("data-ck-snooze"), hours: 6 }).then(function (r) {
            state.notice = r && r.ok ? "⏸ 已延后 6 小时" : ("⚠️ " + (r && r.error ? r.error : "不可延后"));
            loadSnapshot();
          });
        };
      });
      A.app.querySelectorAll("[data-ck-tier]").forEach(function (sel) {
        sel.onchange = function () {
          postCockpit({ action: "update_tier", productId: sel.getAttribute("data-ck-tier"), tier: sel.value }).then(function (r) {
            state.notice = r && r.ok ? "✅ 已更新未来潜力档位并重置 30 天复评日" : ("⚠️ " + (r && r.error ? r.error : "保存失败"));
            loadSnapshot();
          });
        };
      });
      var addBlBtn = document.getElementById("ck-bl-add");
      if (addBlBtn) addBlBtn.onclick = function () {
        var ti = document.getElementById("ck-bl-title");
        var pr = document.getElementById("ck-bl-prod");
        var ln = document.getElementById("ck-bl-lane");
        if (!ti || !ti.value.trim()) { state.notice = "⚠️ 请先填写具体动词标题"; renderApp(); return; }
        addBlBtn.disabled = true;
        postCockpit({ action: "add_backlog", productId: pr.value, lane: ln.value, title: ti.value.trim() }).then(function (r) {
          state.notice = r && r.ok ? "✅ 已加入候选池（下次冻结自动排序）" : ("⚠️ " + (r && r.error ? r.error : "添加失败"));
          loadSnapshot();
        });
      };
      A.app.querySelectorAll("[data-ck-reclaim]").forEach(function (b) {
        b.onclick = function () {
          b.disabled = true;
          postCockpit({ action: "reclaim_todo", legacyId: b.getAttribute("data-ck-reclaim"), productId: "otc", days: 7 }).then(function (r) {
            state.notice = r && r.ok ? "✅ 已捞回至明日候选池（不影响今日 5 步）" : ("⚠️ " + (r && r.error ? r.error : "捞回失败"));
            loadSnapshot();
          });
        };
      });
      var runAssetOp = function (b, act, aid, pid, prefix, okLabel, failLabel) {
        var k = assetSlotKey(aid);
        if (state.inflightAssetOps[k] || (aid && state.inflightByAsset[aid])) {
          state.notice = "⏳ 该资产操作正在确认中，请稍候…";
          renderApp();
          return;
        }
        var acq = acquireAssetOp(k, act, aid, pid, prefix);
        if (!acq.ok) {
          state.notice = "⚠️ " + acq.error;
          if (acq.resyncSnapshot) loadSnapshot();
          else renderApp();
          return;
        }
        b.disabled = true;
        var opId = acq.id;
        var opCreatedAtMs = acq.createdAt;
        var expectedVersion = acq.expectedVersion;
        state.inflightAssetOps[k] = opId;
        if (aid) state.inflightByAsset[aid] = opId;
        var payload = { action: act, assetId: aid, operationId: opId, opCreatedAtMs: opCreatedAtMs, expectedVersion: expectedVersion };
        if (act === "claim_asset") payload.productId = pid;
        postCockpit(payload).then(function (r) {
          if (state.inflightAssetOps[k] === opId) delete state.inflightAssetOps[k];
          if (aid && state.inflightByAsset[aid] === opId) delete state.inflightByAsset[aid];
          if (r && r._jsonValid === true && r.serverNowMs) syncServerClock(r.serverNowMs);
          if (isDefinitiveSuccess(r, opId)) {
            var clrOk = clearAssetOpId(k, opId);
            if (!A.isCurrent(rid)) return;
            if (!clrOk.ok) {
              state.notice = "⚠️ 操作已成功，但本地凭证清理异常：" + clrOk.error;
            } else if (r.replayed) {
              var curLbl = r.currentState === null ? "资产已移除" : String(r.currentState || r.state || "已同步");
              state.notice = "ℹ️ 已确认历史提交记录（最新状态：" + curLbl + "），正在刷新快照…";
            } else {
              state.notice = okLabel;
            }
            loadSnapshot();
          } else if (isDefinitiveTerminalErr(r, opId)) {
            var clrErr = clearAssetOpId(k, opId);
            if (!A.isCurrent(rid)) return;
            state.notice = "⚠️ " + (r.error || failLabel) + (clrErr.ok ? "" : ("（" + clrErr.error + "）"));
            if ((r._httpStatus === 409 || r.expired || r.versionConflict) && !r.versionCorrupt && !r.versionExhausted) loadSnapshot();
            else renderApp();
          } else if (r && r.authRequired) {
            if (!A.isCurrent(rid)) return;
            renderNeedLogin(r.error || "登录会话已过期，请重新输入作战台专属 Key");
          } else {
            if (!A.isCurrent(rid)) return;
            state.notice = "⚠️ " + ((r && r.error) || failLabel) + "（已保留幂等凭证，点击可安全重试）";
            renderApp();
          }
        }, function () {
          if (state.inflightAssetOps[k] === opId) delete state.inflightAssetOps[k];
          if (aid && state.inflightByAsset[aid] === opId) delete state.inflightByAsset[aid];
          if (!A.isCurrent(rid)) return;
          state.notice = "⚠️ 网络波动，已保留幂等凭证，请点击安全重试";
          renderApp();
        });
      };
      A.app.querySelectorAll("[data-ck-claim]").forEach(function (b) {
        b.onclick = function () {
          var aid = b.getAttribute("data-ck-claim") || "";
          runAssetOp(b, "claim_asset", aid, "cnh", "claim", "✅ 已认领资产", "认领未确认");
        };
      });
      A.app.querySelectorAll("[data-ck-ignore]").forEach(function (b) {
        b.onclick = function () {
          var aid = b.getAttribute("data-ck-ignore") || "";
          runAssetOp(b, "ignore_asset", aid, "", "ignore", "已标记忽略该资产", "忽略未确认");
        };
      });
    };

    var snapReqSeq = 0;
    var loadSnapshot = function () {
      if (!isAllowedPrimaryHost()) { renderWrongHost(""); return; }
      var mySeq = ++snapReqSeq;
      fetch("/api/cockpit?_t=" + Date.now(), { credentials: "same-origin", cache: "no-store", redirect: "manual" })
        .then(function (r) {
          if (!A.isCurrent(rid) || mySeq !== snapReqSeq) return null;
          if (r.type === "opaqueredirect" || r.status === 401) {
            renderNeedLogin("");
            return null;
          }
          if (r.status === 403) {
            return r.json().then(function (j) {
              if (!A.isCurrent(rid) || mySeq !== snapReqSeq) return null;
              renderWrongHost((j && j.error) ? String(j.error) : "");
              return null;
            }, function () {
              if (A.isCurrent(rid) && mySeq === snapReqSeq) renderWrongHost("");
              return null;
            });
          }
          return r.json().then(function (j) { return { status: r.status, j: j }; }, function () { return { status: r.status, j: null }; });
        })
        .then(function (res) {
          if (!res || !A.isCurrent(rid) || mySeq !== snapReqSeq) return;
          var j = res.j;
          if (!j || !j.ok) {
            if (j && j.authRequired) return renderNeedLogin("");
            renderLoadError((j && j.error) ? String(j.error) : ("作战台快照读取异常（HTTP " + String(res.status || 0) + "）"));
            return;
          }
          state.snap = j;
          syncServerClock(j.serverNowMs);
          renderApp();
        }, function () {
          if (A.isCurrent(rid) && mySeq === snapReqSeq) renderLoadError("网络波动，未能读取作战台快照，请点击重试。");
        });
    };

    if (!isAllowedPrimaryHost()) { renderWrongHost(""); return; }
    A.app.innerHTML = '<section class="card ops ck-shell" data-nolang="1"><p class="muted">⏳ 正在加载站长每日作战台…</p></section>';
    loadSnapshot();
  };
})();
