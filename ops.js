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

  A.pages.admin = function (rid) {
    var k = key();
    if (!k) return login(rid);
    try { localStorage.setItem("fbKey", k); localStorage.setItem("ptnKey", k); } catch (e) {}

    var renderHub = function () {
      var sectionsHtml = HUB_SECTIONS.map(function (sec) {
        return '<div class="adm-sec">' +
          '<div class="adm-sec-hd"><h3>' + esc(sec.title) + '</h3><span class="muted">' + esc(sec.sub) + "</span></div>" +
          '<div class="adm-grid c' + sec.cols + '">' +
            sec.items.map(function (it) {
              var ext = it.ext ? ' target="_blank" rel="noopener"' : "";
              return '<a href="' + esc(it.href) + '" class="adm-card' + (it.live ? " has-live" : "") + '" data-hub="' + esc(it.id) + '"' + ext + ">" +
                '<div class="adm-c-top">' +
                  '<span class="adm-c-ic">' + it.icon + "</span>" +
                  '<div class="adm-c-ti"><b>' + esc(it.name) + (it.ext ? ' <small class="adm-ext">↗</small>' : "") + '</b><code class="adm-route">' + esc(it.route) + "</code></div>" +
                  '<span class="adm-badge" id="hub-bd-' + esc(it.id) + '" hidden></span>' +
                "</div>" +
                '<p class="adm-c-desc">' + esc(it.desc) + "</p>" +
                (it.live ? '<div class="adm-c-live" id="hub-lv-' + esc(it.id) + '">⏳ 正在同步实时状态…</div>' : "") +
                '<span class="adm-c-go">进入管理 →</span>' +
              "</a>";
            }).join("") +
          "</div>" +
        "</div>";
      }).join("");

      A.app.innerHTML =
        '<section class="card ops adm-hub" data-nolang="1">' +
          '<div class="adm-hd">' +
            '<div><h2>🧭 站长后台总控台 <small class="adm-pill">全站 23 个后台合一</small></h2>' +
            '<p class="muted adm-sub">收藏这一个入口（<code>https://ailgns.dev/#/admin</code>）即可一键进入 LP 拼车、CNY 出金、空投/派对奖池及全部后台，免重复输口令。</p></div>' +
            '<div class="adm-hd-acts">' +
              '<button type="button" class="lab-btn pri" id="hub-ref">🔄 刷新实时状态</button>' +
              '<button type="button" class="lab-btn" id="hub-cp">📋 复制总控台网址</button>' +
              '<button type="button" class="lab-btn" id="hub-out">🔒 退出</button>' +
            "</div>" +
          "</div>" +
          nav("admin") +
          sectionsHtml +
        "</section>";

      var setLive = function (id, html, tone, badgeText, badgeTone) {
        var el = document.getElementById("hub-lv-" + id);
        if (el) {
          el.className = "adm-c-live" + (tone ? " " + tone : "");
          el.innerHTML = html;
        }
        var bd = document.getElementById("hub-bd-" + id);
        if (bd) {
          if (badgeText) {
            bd.textContent = badgeText;
            bd.className = "adm-badge" + (badgeTone ? " " + badgeTone : "");
            bd.hidden = false;
          } else {
            bd.hidden = true;
          }
        }
      };

      var loadLive = function () {
        // 0) OTC 盘口与总盘快速状态（直接读缓存友好的 AiLGNS 盘口 + 最近成交）
        fetch("/api/fills?m=ailgns&_t=" + Date.now(), { cache: "no-store" })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!A.isCurrent(rid)) return;
            var list = (d && d.list) || [];
            var dayStart = Date.now() - 86400e3;
            var d24 = list.filter(function (x) { return Number(x.t || 0) * 1000 >= dayStart; });
            var vol = d24.reduce(function (s, x) { return s + Number(x.dai || 0); }, 0);
            var lastPx = list.length ? Number(list[0].px || 0) : 0;
            setLive("partner", "🟢 AiLGNS 最新成交 <b>$" + fmtMoney(lastPx, 2) + "</b> · 近 24h 样本 <b>" + d24.length + " 笔</b>（$" + fmtMoney(vol, 0) + "）· 点进看全站总营收", "ok", "核心现金牛", "ok");
          }).catch(function () { if (A.isCurrent(rid)) setLive("partner", "点击进入查看 OTC 7 市场手续费与全站总营收", "ok", "核心现金牛", "ok"); });

        // 1) LP 拼车实时状态
        fetch("/api/lpmatch?_t=" + Date.now(), { cache: "no-store", headers: { "x-key": k } })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!A.isCurrent(rid)) return;
            var st = (d && d.stats) || {}, v = (d && d.chain && d.chain.vault) || {};
            var ob = Number(st.openBatches || 0), ab = Number(st.activeBatches || 0);
            var pendRf = Array.isArray(d && d.refunds) ? d.refunds.filter(function (x) { return x && (x.status === "pending" || x.status === "requested"); }).length : 0;
            var txt = "拼车 <b>" + ob + "</b> 期 · 生息 <b>" + ab + "</b> 期 · 专户 <b>" + fmtMoney(v.ailBal, 3) + " AiLGNS</b> / <b>" + fmtMoney(v.daiBal, 1) + " DAI</b>";
            if (pendRf > 0) setLive("lpmatch", "⚠️ 待处理退款 <b>" + pendRf + "</b> 笔 · " + txt, "warn", "待退款 " + pendRf, "warn");
            else setLive("lpmatch", "🟢 " + txt, "ok", (ob + ab) > 0 ? "运行中" : "", "ok");
          }).catch(function () { if (A.isCurrent(rid)) setLive("lpmatch", "点击直接进入 LP 拼车专户后台查看", ""); });

        // 2) CNY 合规出金实时状态
        fetch("/api/cnh?admin=1&_t=" + Date.now(), { cache: "no-store", headers: { "x-key": k } })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!A.isCurrent(rid)) return;
            if (!d || !d.ok) { setLive("cnh", "点击进入查看 CNY 出金订单", ""); return; }
            var st = d.stats || {}, bot = d.botState || {};
            var pend = Number(st.pending || 0);
            var age = bot.updatedAt ? Math.max(0, Math.round((Number(d.now || Date.now()) - Number(bot.updatedAt)) / 1000)) : -1;
            var botSt = bot.circuitOpen ? "🛑 已熔断" : bot.pausedByAdmin ? "⏸ 已暂停" : (age >= 0 && age <= 300 ? "🟢 自动引擎在线" : "⚪ 引擎离线");
            var tone = bot.circuitOpen ? "bad" : (pend > 0 ? "warn" : "ok");
            var bTxt = bot.circuitOpen ? "已熔断" : (pend > 0 ? "待处理 " + pend : (age >= 0 && age <= 300 ? "在线" : ""));
            var bTone = bot.circuitOpen ? "bad" : (pend > 0 ? "warn" : "ok");
            setLive("cnh", botSt + " · 待核验/在途 <b>" + pend + "</b> 笔 · 今日净费 <b>+$" + fmtMoney(st.todayFeeUsd, 2) + "</b>", tone, bTxt, bTone);
          }).catch(function () { if (A.isCurrent(rid)) setLive("cnh", "点击直接进入 CNY 合规出金后台查看", ""); });

        // 3) 幸运随机空投统一奖池实时状态
        fetch("/api/lucky", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "admin_list", key: k }) })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!A.isCurrent(rid)) return;
            if (!d || !d.ok) { setLive("lucky", "点击进入查看统一奖池与复核列表", ""); return; }
            var p = d.pool || {}, list = d.list || [];
            var rv = list.filter(function (x) { return x && x.st === "rv"; }).length;
            var av = Number(p.avail || 0), bal = Number(p.bal || 0);
            var txt = "第 <b>" + Number(d.round || 1) + "</b> 期 · 奖池 <b>" + fmtMoney(bal, 2) + " DAI</b>（可开奖 <b>" + fmtMoney(av, 2) + " DAI</b>）· 已登记 <b>" + Number(d.registered || 0) + "</b> 人";
            if (rv > 0) setLive("lucky", "⚠️ 待复核大额领奖 <b>" + rv + "</b> 笔 · " + txt, "warn", "待复核 " + rv, "warn");
            else setLive("lucky", (av >= 100 ? "🎉 " : "🟢 ") + txt, av >= 100 ? "warn" : "ok", av >= 100 ? "可开奖" : "第 " + Number(d.round || 1) + " 期", av >= 100 ? "warn" : "ok");
          }).catch(function () { if (A.isCurrent(rid)) setLive("lucky", "点击直接进入幸运随机空投奖池后台", ""); });

        // 4) 随机派对双托管奖池实时状态
        fetch("/api/teahouse?_t=" + Date.now(), { cache: "no-store" })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!A.isCurrent(rid)) return;
            var r = (d && d.round) || {}, p = r.pool || {}, bot = (d && d.bot) || {};
            var tot = Number(p.totalDai || 0);
            setLive("party", (bot.healthy ? "🟢 守护在线" : "🟡 待同步") + " · 期号 <b>" + esc(r.id || "—") + "</b> · 当期奖池 <b>" + fmtMoney(tot, 2) + " DAI</b>", bot.healthy ? "ok" : "", bot.healthy ? "在线" : "", "ok");
          }).catch(function () { if (A.isCurrent(rid)) setLive("party", "点击直接进入随机派对奖池后台", ""); });

        // 5) 客服工单待处理数
        fetch("/api/feedback?pending=1&_t=" + Date.now(), { cache: "no-store", headers: { "x-key": k } })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!A.isCurrent(rid)) return;
            var n = Number((d && d.n) || 0), doing = Number((d && d.doing) || 0), urg = Number((d && d.urg) || 0);
            if (n > 0) setLive("feedback", (urg > 0 ? "🚨 加急 <b>" + urg + "</b> 张 · " : "🔔 ") + "新工单 <b>" + n + "</b> 张 · 处理中 <b>" + doing + "</b> 张", urg > 0 ? "bad" : "warn", "待处理 " + n, urg > 0 ? "bad" : "warn");
            else setLive("feedback", "✅ 当前无积压新工单 · 处理中 <b>" + doing + "</b> 张", "ok", "已清空", "ok");
          }).catch(function () { if (A.isCurrent(rid)) setLive("feedback", "点击直接进入客服工单后台", ""); });

        // 6) 创世十二生肖 NFT 空投隐藏预览实时进展
        fetch("/api/zodiac?_t=" + Date.now(), { cache: "no-store", headers: { "x-key": k } })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!A.isCurrent(rid)) return;
            if (!d || !d.ok) { setLive("zodiac", "🟢 14 支 10s 星穹琉璃有声视频已就绪 · 点击进入隐藏预览验收", "ok", "隐藏预览", "warn"); return; }
            var st = (d.state && d.state.stats) || {}, ls = (d.state && d.state.listings) || [];
            setLive(
              "zodiac",
              "🟢 <b>14 支 10s 有声视频就绪</b> · 沙盒已领 <b>" + fmtMoney(st.totalClaimed, 0) + "</b> 张 · 在售 <b>" + ls.length + "</b> 枚（地板 <b>$" + fmtMoney(st.floorDai, 0) + "</b>）· 待拍板上链合约",
              "ok",
              "隐藏验收中",
              "warn"
            );
          }).catch(function () { if (A.isCurrent(rid)) setLive("zodiac", "🟢 14 支 10s 星穹琉璃有声视频已就绪 · 点击进入隐藏预览验收", "ok", "隐藏验收中", "warn"); });
      };

      var bRef = document.getElementById("hub-ref");
      if (bRef) bRef.onclick = function () { loadLive(); };
      var bCp = document.getElementById("hub-cp");
      if (bCp) bCp.onclick = function () {
        var u = "https://ailgns.dev/#/admin";
        if (A.copyText) A.copyText(u, bCp, "✅ 已复制总控台网址");
        else { try { navigator.clipboard.writeText(u); bCp.textContent = "✅ 已复制"; setTimeout(function () { bCp.textContent = "📋 复制总控台网址"; }, 1800); } catch (e) {} }
      };
      var bOut = document.getElementById("hub-out");
      if (bOut) bOut.onclick = function () {
        clearBadKey();
        try { sessionStorage.clear(); } catch (e) {}
        login(rid, "已退出当前设备后台登录");
      };

      loadLive();
    };

    // 先做一次轻量口令校验（复用 /api/labs 权限校验，零额外接口）
    A.app.innerHTML = '<section class="card ops" data-nolang="1"><div class="card-head"><h2>🧭 站长后台总控台</h2><span class="muted">验证口令中…</span></div><p class="muted">⏳ 正在加载全站后台总览…</p></section>';
    fetch("/api/labs", { headers: { "x-key": k } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!A.isCurrent(rid)) return;
        if (j && j.error && /口令/.test(j.error)) { clearBadKey(); return login(rid, j.error); }
        renderHub();
      }, function () {
        if (A.isCurrent(rid)) renderHub();
      });
  };
})();
