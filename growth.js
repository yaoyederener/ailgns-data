/* 🚀 流量推广 · 全网霸屏增长指挥部（#/partner/growth）
 * 严格遵循 GPT-6.3 Astra 视觉基线（浅紫雾面画布 × 白瓷玻璃 × 精密金融排版）与 _headers CSP 规范（零内联事件、ES2019）
 */
(function () {
  var A = window.AIL; if (!A) return;
  var esc = A.esc;

  function key() {
    try { return localStorage.getItem("ptnKey") || localStorage.getItem("fbKey") || ""; } catch (e) { return ""; }
  }
  function saveKey(v) {
    try { localStorage.setItem("ptnKey", v); } catch (e) {}
  }
  function clearKeys() {
    try { localStorage.removeItem("ptnKey"); localStorage.removeItem("fbKey"); } catch (e) {}
  }
  function fmtNum(n) {
    var v = Number(n) || 0;
    if (v >= 100000000) return (v / 100000000).toFixed(v % 100000000 === 0 ? 0 : 1) + "亿";
    if (v >= 10000) return (v / 10000).toFixed(v >= 100000 ? 0 : 1) + "万";
    return v.toLocaleString("en-US");
  }
  function copyText(txt, btn, okLabel) {
    var old = btn ? btn.textContent : "";
    var done = function () {
      if (!btn) return;
      btn.textContent = okLabel || "已复制 ✓";
      setTimeout(function () { btn.textContent = old; }, 1800);
    };
    var fallback = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = txt;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;left:-9999px;opacity:0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        done();
      } catch (e) {}
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done, fallback);
      } else {
        fallback();
      }
    } catch (e) {
      fallback();
    }
  }
  function buildTrackedUrl(code, targetPath) {
    var p = String(targetPath || "/#/otc").trim();
    if (p.indexOf("/") !== 0) p = "/" + p;
    var hashIdx = p.indexOf("#");
    var basePath = hashIdx >= 0 ? p.slice(0, hashIdx) : p;
    var hashPart = hashIdx >= 0 ? p.slice(hashIdx) : "";
    var sep = basePath.indexOf("?") >= 0 ? "&" : "?";
    return "https://ailgns.dev" + basePath + sep + "from=" + encodeURIComponent(code) + hashPart;
  }
  function buildViralCopy(lang, url, channel) {
    if (lang === "en") {
      return "Zero-slippage Anubis OTC + single-token LP Carpool + instant AI-verified scam check. Live on AiLGNS (" + (channel || "official") + "): " + url;
    }
    if (lang === "ko") {
      return "Anubis 체인 제로 슬리피지 OTC · 단코인 LP 공동참여 · 실시간 온체인 검증까지 한 번에. 공식 링크: " + url;
    }
    if (lang === "hi") {
      return "Anubis Chain par zero-slippage OTC, single-token LP carpool aur live on-chain verification — abhi check karein: " + url;
    }
    return "Anubis 链零滑点 OTC 吃单 + 单币 LP 拼车 541 分账 + 免费钱包安全核验，认准唯一官方主站：" + url;
  }

  var STATUS_META = {
    running: { label: "运行中", cls: "gp-st-run" },
    scaling: { label: "扩容中", cls: "gp-st-scale" },
    ready: { label: "待放量", cls: "gp-st-ready" },
    planned: { label: "规划中", cls: "gp-st-plan" },
  };

  // 收敛后台次级导航为单行高频入口 + 按需展开完整 4 组后台菜单，释放首屏空间（全站六色顶部导航零改动）
  function renderAdminNav() {
    if (!A.adNav) return "";
    var full = A.adNav("growth");
    return (
      '<div class="gp-adbar">' +
      '<div class="gp-adbar-row">' +
      '<span class="gp-adbar-cur">🚀 流量推广</span>' +
      '<a href="#/admin" class="gp-adbar-lnk">🧭 总览</a>' +
      '<a href="#/lpmatch/admin" class="gp-adbar-lnk">LP拼车</a>' +
      '<a href="#/cnh/admin" class="gp-adbar-lnk gp-desk-only">CNY出金</a>' +
      '<a href="#/lucky/admin" class="gp-adbar-lnk gp-desk-only">空投奖池</a>' +
      '<a href="#/partner" class="gp-adbar-lnk gp-desk-only">数据面板</a>' +
      '<a href="https://ailgns.dev/admin/ai-report/" target="_blank" rel="noopener" class="gp-adbar-lnk gp-desk-only">AI 流量</a>' +
      '<button type="button" id="gp-nav-toggle" class="gp-adbar-more" aria-expanded="false">☰ 全部后台</button>' +
      "</div>" +
      '<div id="gp-nav-drawer" class="gp-adbar-drawer" hidden>' + full + "</div>" +
      "</div>"
    );
  }
  function bindAdminNav() {
    var btn = document.getElementById("gp-nav-toggle");
    var box = document.getElementById("gp-nav-drawer");
    if (!btn || !box) return;
    btn.addEventListener("click", function () {
      var open = box.hidden;
      box.hidden = !open;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.textContent = open ? "✕ 收起菜单" : "☰ 全部后台";
    });
  }

  function apiGet() {
    var k = key();
    return fetch("/api/growth-plan?_t=" + Date.now(), {
      cache: "no-store",
      headers: { "x-admin-key": k },
    }).then(function (r) {
      return r.json().then(function (j) { return { status: r.status, body: j }; });
    });
  }

  function apiPost(payload) {
    var k = key();
    return fetch("/api/growth-plan", {
      method: "POST",
      cache: "no-store",
      headers: { "content-type": "application/json", "x-admin-key": k },
      body: JSON.stringify(payload || {}),
    }).then(function (r) {
      return r.json().then(function (j) { return { status: r.status, body: j }; });
    });
  }

  function renderLogin(rid, msg) {
    A.app.innerHTML =
      '<div class="gp-wrap">' +
      renderAdminNav() +
      '<section class="gp-card gp-login">' +
      '<h1 class="gp-h1">全网霸屏增长指挥部</h1>' +
      '<p class="gp-body">站长与合伙人专用：输入后台口令后查看实时流量雷达、六大霸屏增长引擎、每日 AI 自进化方案与 ?from= 追踪短链库。</p>' +
      (msg ? '<p class="gp-err">' + esc(msg) + "</p>" : "") +
      '<div class="gp-login-row">' +
      '<input id="gp-k" type="password" class="gp-inp" placeholder="输入站长 / 合伙人口令" autocomplete="current-password">' +
      '<button type="button" id="gp-go" class="gp-primary">进入增长指挥部</button>' +
      "</div></section></div>";
    bindAdminNav();
    var inp = document.getElementById("gp-k");
    var go = document.getElementById("gp-go");
    var submit = function () {
      var v = (inp && inp.value ? inp.value : "").trim();
      if (!v) return;
      saveKey(v);
      loadHub(rid);
    };
    if (go) go.addEventListener("click", submit);
    if (inp) inp.addEventListener("keydown", function (e) { if (e.key === "Enter") submit(); });
  }

  function renderHub(rid, data, state) {
    state = state || {};
    var plan = data.plan || {};
    var tel = data.telemetry || {};
    var isOwner = !!data.isOwner;
    var engines = Array.isArray(plan.engines) ? plan.engines : [];
    var experiments = Array.isArray(plan.experiments) ? plan.experiments : [];
    var roadmap = Array.isArray(plan.roadmap) ? plan.roadmap : [];
    var campaigns = Array.isArray(plan.campaigns) ? plan.campaigns : [];
    var dailyLogs = Array.isArray(plan.dailyLogs) ? plan.dailyLogs : [];
    var latest = dailyLogs[0] || null;
    var histLogs = dailyLogs.slice(1, 8);
    var editEngId = state.editEngId || "";
    var activeLang = state.copyLang || "zh";

    var vidEng = engines.filter(function (e) { return e && e.id === "video_matrix"; })[0] || { currentDaily: 12, targetDaily: 1000 };
    var pSeoEng = engines.filter(function (e) { return e && e.id === "edge_pseo"; })[0] || { currentDaily: tel.indexedPages || 302, targetDaily: 100000 };
    var doneCount = roadmap.filter(function (t) { return t && t.done; }).length;
    var totalTasks = roadmap.length || 0;
    var sovText = tel.aiSovPct !== null && tel.aiSovPct !== undefined ? (Number(tel.aiSovPct).toFixed(1) + "%") : (fmtNum(tel.aiBotHits || 0) + " 抓");
    var sovSub = tel.aiSovPct !== null && tel.aiSovPct !== undefined
      ? ("AI 爬虫 " + fmtNum(tel.aiBotHits || 0) + " 次 · 6-Agent 在线")
      : ("AI 引荐 " + fmtNum(tel.aiRefHits || 0) + " 次 · 三站协同");

    // 1) Hero Command Banner + Unified 4-KPI Strip (KPI #1 anchored at 36px, #2-#4 at 28px)
    var heroHtml =
      '<section class="gp-card gp-hero">' +
      '<div class="gp-hero-top">' +
      '<div class="gp-hero-l">' +
      '<div class="gp-eyebrow-row">' +
      '<span class="gp-badge gp-badge-neutral">AI 进化第 ' + esc(String(plan.cycleCount || 1)) + " 轮</span>" +
      '<span class="gp-badge gp-badge-live">每日 09:00 自动进化 + TG 简报</span>' +
      (isOwner ? "" : '<span class="gp-badge gp-badge-neutral">只读视图</span>') +
      "</div>" +
      '<h1 class="gp-h1">全网霸屏增长指挥部</h1>' +
      '<p class="gp-sub">上次进化：' + esc(plan.updatedAt || "刚刚") + " BJ · 三站矩阵 × Mac Mini M5 Pro 并发产能</p>" +
      "</div>" +
      '<div class="gp-hero-r">' +
      (isOwner
        ? '<button type="button" id="gp-evolve-btn" class="gp-primary"' + (state.evolving ? " disabled" : "") + ">" + (state.evolving ? "⏳ 前沿大模型推演中…" : "🤖 立即 AI 进化今日方案") + "</button>"
        : '<button type="button" class="gp-primary" disabled>需站长口令触发进化</button>') +
      '<div class="gp-sec-btns">' +
      '<a href="https://ailgns.dev/admin/ai-report/" target="_blank" rel="noopener" class="gp-ghost">AI 流量明细 ↗</a>' +
      '<a href="#/partner/swap" class="gp-ghost">闪兑报表</a>' +
      "</div>" +
      "</div>" +
      "</div>" +
      '<div id="gp-toast" class="gp-toast" hidden></div>' +
      '<div class="gp-kpi-strip">' +
      '<div class="gp-kpi gp-kpi-lead">' +
      '<span class="gp-kpi-lbl">近 7 日站内 UV</span>' +
      '<strong class="gp-num gp-num-lead">' + esc(fmtNum(tel.uv7d || 0)) + "</strong>" +
      '<span class="gp-kpi-sub">今日 UV ' + esc(fmtNum(tel.todayUv || 0)) + " · 7日 PV " + esc(fmtNum(tel.pv7d || 0)) + "</span>" +
      "</div>" +
      '<div class="gp-kpi">' +
      '<span class="gp-kpi-lbl">AI 声量 / 爬虫抓取</span>' +
      '<strong class="gp-num gp-num-green">' + esc(sovText) + "</strong>" +
      '<span class="gp-kpi-sub">' + esc(sovSub) + "</span>" +
      "</div>" +
      '<div class="gp-kpi">' +
      '<span class="gp-kpi-lbl">程序化语义网页基座</span>' +
      '<strong class="gp-num">' + esc(fmtNum(Math.max(tel.indexedPages || 0, pSeoEng.currentDaily || 0))) + "</strong>" +
      '<span class="gp-kpi-sub">阶段目标 ' + esc(fmtNum(pSeoEng.targetDaily || 100000)) + " 页（冲亿级 SSR）</span>" +
      "</div>" +
      '<div class="gp-kpi">' +
      '<span class="gp-kpi-lbl">短视频矩阵日产能</span>' +
      '<strong class="gp-num">' + esc(fmtNum(vidEng.currentDaily || 0)) + "<small> / " + esc(fmtNum(vidEng.targetDaily || 1000)) + "</small></strong>" +
      '<span class="gp-kpi-sub">清单完成 ' + esc(String(doneCount)) + " / " + esc(String(totalTasks)) + " 项</span>" +
      "</div>" +
      "</div>" +
      "</section>";

    // 2) Today's AI Daily Strategy Card: crisp 3-tier priority (Lead #01 highlighted with 3px left bar, #02/#03 clean hairlines; history & North-Star tucked in native details)
    var actionsHtml = (latest && Array.isArray(latest.topActions) ? latest.topActions : []).map(function (act, idx) {
      var num = idx < 9 ? "0" + (idx + 1) : String(idx + 1);
      var cleanAct = String(act || "").replace(/^\s*\d+[.、)\s]+/, "");
      var cls = idx === 0 ? "gp-act-item gp-act-lead" : "gp-act-item";
      return '<li class="' + cls + '"><span class="gp-act-no">' + num + '</span><span class="gp-act-txt">' + esc(cleanAct) + "</span></li>";
    }).join("");

    var sugTask = latest && latest.suggestedTask && latest.suggestedTask.title ? latest.suggestedTask : null;
    var sugHtml = (sugTask && isOwner)
      ? '<div class="gp-sug-bar">' +
        '<div><span class="gp-sug-lbl">AI 新增任务提案 · ' + esc(sugTask.phase || "P1") + "</span><p>" + esc(sugTask.title) + "</p></div>" +
        '<button type="button" id="gp-adopt-sug" class="gp-ghost gp-sm-btn">＋ 采纳加入清单</button>' +
        "</div>"
      : "";

    var kwHtml = (Array.isArray(tel.topKeywords) && tel.topKeywords.length)
      ? '<div class="gp-kw-row"><span class="gp-kw-lbl">核心热词</span>' +
        tel.topKeywords.slice(0, 5).map(function (kw) { return '<span class="gp-chip">' + esc(kw) + "</span>"; }).join("") +
        "</div>"
      : "";

    var histHtml = histLogs.length
      ? '<details class="gp-fold"><summary class="gp-fold-sum">历史 ' + histLogs.length + " 期 AI 进化档案</summary><div class=\"gp-hist-list\">" +
        histLogs.map(function (lg) {
          return '<div class="gp-hist-it">' +
            '<div class="gp-hist-h"><b>' + esc(lg.day || "") + "</b><span>" + esc(lg.headline || "") + "</span><em>" + esc(lg.model || "") + "</em></div>" +
            '<p class="gp-hist-p">' + esc(lg.diagnosis || "") + "</p>" +
            "</div>";
        }).join("") +
        "</div></details>"
      : "";

    var dailyHtml =
      '<section class="gp-card gp-daily">' +
      '<div class="gp-sec-head">' +
      '<div><h2 class="gp-h2">今日 AI 每日进化作战卡</h2>' +
      '<p class="gp-muted">' + esc((latest && latest.day) || "") + " · " + esc((latest && latest.kpiFocus) || "") + "</p></div>" +
      '<span class="gp-pill-gold">重点押注</span>' +
      "</div>" +
      '<div class="gp-headline">' + esc((latest && latest.headline) || "点击右上角立即生成今日最新增长策略") + "</div>" +
      '<p class="gp-diag">' + esc((latest && latest.diagnosis) || "") + "</p>" +
      '<ol class="gp-act-list">' + actionsHtml + "</ol>" +
      (latest && latest.nextBigBet
        ? '<div class="gp-bet"><span class="gp-bet-tag">今日颠覆式押注</span><p>' + esc(latest.nextBigBet) + "</p></div>"
        : "") +
      sugHtml +
      kwHtml +
      '<div class="gp-daily-folds">' +
      '<details class="gp-fold"><summary class="gp-fold-sum">站长北极星战略指令（展开编辑）</summary>' +
      '<div class="gp-ns-inner">' +
      '<textarea id="gp-ns-inp" class="gp-ta" rows="2" maxlength="800"' + (isOwner ? "" : " readonly") + ">" + esc(plan.northStar || "") + "</textarea>" +
      (isOwner ? '<div class="gp-ns-foot"><button type="button" id="gp-ns-save" class="gp-ghost gp-sm-btn">保存战略指令</button></div>' : "") +
      "</div></details>" +
      histHtml +
      "</div>" +
      "</section>";

    // 3) High-Frequency Execution Zone moved right after Daily Action Card (instant access to Roadmap + ?from= Links!)
    var tasksHtml = roadmap.map(function (t) {
      var pCls = t.phase === "P0" ? "gp-ph-p0" : (t.phase === "P1" ? "gp-ph-p1" : "gp-ph-p2");
      return '<li class="gp-task' + (t.done ? " is-done" : "") + '">' +
        '<button type="button" class="gp-chk" data-task-toggle="' + esc(t.id) + '" data-task-next="' + (t.done ? "0" : "1") + '"' + (isOwner ? "" : " disabled") + ' aria-label="切换完成状态"><span class="gp-chk-box">' + (t.done ? "✓" : "") + "</span></button>" +
        '<div class="gp-task-body">' +
        '<div class="gp-task-meta"><span class="gp-ph ' + pCls + '">' + esc(t.phase || "P1") + "</span><span>影响：" + esc(t.impact || "高") + "</span><span>" + esc(t.owner || "") + "</span></div>" +
        '<div class="gp-task-t">' + esc(t.title || "") + "</div>" +
        "</div>" +
        (isOwner ? '<button type="button" class="gp-del-btn" data-task-del="' + esc(t.id) + '" aria-label="删除任务">×</button>' : "") +
        "</li>";
    }).join("");

    var campHtml = campaigns.map(function (c) {
      var fullUrl = buildTrackedUrl(c.code, c.targetPath);
      var copyTxt = buildViralCopy(activeLang, fullUrl, c.channel);
      return '<div class="gp-cmp-it">' +
        '<div class="gp-cmp-top"><b>' + esc(c.channel || c.code) + "</b><code>?from=" + esc(c.code) + "</code>" +
        (isOwner ? '<button type="button" class="gp-del-btn" data-cmp-del="' + esc(c.id) + '" aria-label="删除渠道">×</button>' : "") +
        "</div>" +
        '<div class="gp-cmp-url">' + esc(fullUrl) + "</div>" +
        (c.note ? '<div class="gp-cmp-note">' + esc(c.note) + "</div>" : "") +
        '<div class="gp-cmp-acts">' +
        '<button type="button" class="gp-ghost gp-xs-btn" data-cp-url="' + esc(fullUrl) + '">复制短链</button>' +
        '<button type="button" class="gp-ghost gp-xs-btn" data-cp-copy="' + esc(copyTxt) + '">复制' + (activeLang === "zh" ? "中文" : activeLang === "en" ? "英文" : activeLang === "ko" ? "韩文" : "印地语") + "爆款文案</button>" +
        "</div></div>";
    }).join("");

    var execHtml =
      '<section class="gp-exec-grid">' +
      '<div class="gp-card gp-road">' +
      '<div class="gp-sec-head"><div><h2 class="gp-h2">霸屏落地清单（P0 / P1 / P2）</h2><p class="gp-muted">已完成 ' + doneCount + " / " + roadmap.length + " 项 · 随时勾选或追加站长新想法</p></div></div>" +
      (isOwner
        ? '<form id="gp-add-task-form" class="gp-add-form">' +
          '<select id="gp-nt-ph" class="gp-sel gp-sel-sm"><option value="P0">P0</option><option value="P1" selected>P1</option><option value="P2">P2</option></select>' +
          '<input id="gp-nt-txt" type="text" class="gp-inp" maxlength="120" placeholder="输入新的引流想法或待落地动作…">' +
          '<button type="submit" class="gp-ghost gp-sm-btn gp-add-btn">＋ 加入</button>' +
          "</form>"
        : "") +
      '<ul class="gp-task-list">' + (tasksHtml || '<li class="gp-empty">暂无任务</li>') + "</ul>" +
      "</div>" +
      '<div class="gp-card gp-utm">' +
      '<div class="gp-sec-head">' +
      '<div><h2 class="gp-h2">?from= 追踪短链与四语素材库</h2><p class="gp-muted">每个视频/帖子/KOL 独立归因，直连 AI 流量面板看转化</p></div>' +
      '<div class="gp-lang-sw" role="group" aria-label="文案语言">' +
      ["zh", "en", "ko", "hi"].map(function (lg) {
        var lbl = lg === "zh" ? "中" : lg === "en" ? "EN" : lg === "ko" ? "한" : "HI";
        return '<button type="button" class="gp-lg-b' + (activeLang === lg ? " on" : "") + '" data-gp-lang="' + lg + '">' + lbl + "</button>";
      }).join("") +
      "</div>" +
      "</div>" +
      (isOwner
        ? '<form id="gp-add-cmp-form" class="gp-cmp-form">' +
          '<input id="gp-cm-code" type="text" class="gp-inp" maxlength="32" placeholder="渠道码 如 tt_kr_01">' +
          '<input id="gp-cm-ch" type="text" class="gp-inp" maxlength="40" placeholder="渠道名称 如 TikTok韩语1号">' +
          '<select id="gp-cm-path" class="gp-sel">' +
          '<option value="/#/otc">落地：OTC 零滑点交易 (/#/otc)</option>' +
          '<option value="/#/lpmatch">落地：LP 拼车 541 分账 (/#/lpmatch)</option>' +
          '<option value="/#/names">落地：.ailgns 域名市场 (/#/names)</option>' +
          '<option value="/#/topics">落地：热点盘口预测 (/#/topics)</option>' +
          '<option value="/reference/zh/">落地：中文指南中心 (/reference/zh/)</option>' +
          '<option value="/reference/en/">落地：英文指南中心 (/reference/en/)</option>' +
          '<option value="/reference/ko/">落地：韩文指南中心 (/reference/ko/)</option>' +
          '<option value="/reference/hi/">落地：印地语指南 (/reference/hi/)</option>' +
          "</select>" +
          '<button type="submit" class="gp-ghost gp-sm-btn gp-add-btn">生成并保存短链</button>' +
          "</form>"
        : "") +
      '<div class="gp-cmp-list">' + (campHtml || '<p class="gp-empty">暂无追踪短链</p>') + "</div>" +
      "</div>" +
      "</section>";

    // 4) 6 Domination Engines Grid (desktop: full aligned 2x3; mobile: crisp summary + native details progressive disclosure)
    var enginesHtml =
      '<section class="gp-sec">' +
      '<div class="gp-sec-bar">' +
      '<div><h2 class="gp-h2">六大霸屏增长引擎矩阵</h2><p class="gp-muted">边缘动态页 × 本地 M5 Pro 并发视频 × 全球官方 API 错峰分发 × AI 心智霸屏</p></div>' +
      '<div class="gp-tri-pills">' +
      (tel.triSites || []).map(function (s) {
        var dotCls = s.online === false ? "gp-dot-off" : (s.online === null ? "gp-dot-sync" : "gp-dot-on");
        return '<a href="https://' + esc(s.domain) + '/" target="_blank" rel="noopener" class="gp-site-pill"><i class="' + dotCls + '"></i>' + esc(s.domain) + "</a>";
      }).join("") +
      "</div>" +
      "</div>" +
      '<div class="gp-grid">' +
      engines.map(function (e) {
        var st = STATUS_META[e.status] || STATUS_META.planned;
        var cur = Number(e.currentDaily) || 0;
        var tgt = Math.max(1, Number(e.targetDaily) || 100);
        var pct = Math.min(100, Math.max(cur > 0 ? 3 : 0, Math.round((cur / tgt) * 100)));
        var isEd = isOwner && editEngId === e.id;
        return '<article class="gp-card gp-eng" data-eng="' + esc(e.id) + '">' +
          '<div class="gp-eng-top">' +
          '<h3 class="gp-eng-h3">' + esc(e.name || "") + "</h3>" +
          '<span class="gp-st ' + st.cls + '">' + st.label + "</span>" +
          "</div>" +
          '<div class="gp-eng-metric">' +
          '<div class="gp-eng-vals"><strong class="gp-num-sm">' + esc(fmtNum(cur)) + "</strong><span> / 目标 " + esc(fmtNum(tgt)) + " " + esc(e.unit || "") + "</span></div>" +
          '<span class="gp-eng-pct">' + pct + "%</span>" +
          "</div>" +
          '<div class="gp-bar"><span class="gp-bar-fill" style="width:' + pct + '%"></span></div>' +
          '<div class="gp-eng-vis">' + esc(e.scaleVision || "") + "</div>" +
          '<div class="gp-eng-desk-body">' +
          '<p class="gp-eng-desc">' + esc(e.summary || "") + "</p>" +
          "</div>" +
          '<details class="gp-eng-mob-det"><summary class="gp-eng-mob-sum">展开架构说明与技术栈</summary>' +
          '<p class="gp-eng-desc">' + esc(e.summary || "") + "</p>" +
          '<div class="gp-tags">' + (e.stack || []).map(function (t) { return '<span class="gp-tag">' + esc(t) + "</span>"; }).join("") + "</div>" +
          "</details>" +
          '<div class="gp-eng-foot">' +
          '<div class="gp-tags gp-desk-only-flex">' + (e.stack || []).map(function (t) { return '<span class="gp-tag">' + esc(t) + "</span>"; }).join("") + "</div>" +
          (isOwner ? '<button type="button" class="gp-link-btn" data-eng-edit="' + esc(e.id) + '">' + (isEd ? "收起调参" : "调整进度") + "</button>" : "") +
          "</div>" +
          (isEd
            ? '<div class="gp-eng-editor">' +
              '<label>状态<select class="gp-sel" data-ef-st="' + esc(e.id) + '">' +
              '<option value="running"' + (e.status === "running" ? " selected" : "") + ">运行中</option>" +
              '<option value="scaling"' + (e.status === "scaling" ? " selected" : "") + ">扩容中</option>" +
              '<option value="ready"' + (e.status === "ready" ? " selected" : "") + ">待放量</option>" +
              '<option value="planned"' + (e.status === "planned" ? " selected" : "") + ">规划中</option>" +
              "</select></label>" +
              '<label>当前数值<input type="number" min="0" max="1000000000" class="gp-inp" data-ef-cur="' + esc(e.id) + '" value="' + esc(String(cur)) + '"></label>' +
              '<label>目标数值<input type="number" min="1" max="1000000000" class="gp-inp" data-ef-tgt="' + esc(e.id) + '" value="' + esc(String(tgt)) + '"></label>' +
              '<button type="button" class="gp-primary gp-sm-btn" data-eng-save="' + esc(e.id) + '">保存</button>' +
              "</div>"
            : "") +
          "</article>";
      }).join("") +
      "</div></section>";

    // 5) Frontier Breakthrough Experiments (desktop: 3x2 grid; mobile: top 3 visible + native details for remaining 3)
    function renderExpCard(ex) {
      return '<article class="gp-card gp-exp">' +
        '<div class="gp-exp-top"><span class="gp-exp-tag">' + esc(ex.tag || "") + '</span><span class="gp-exp-hor">' + esc(ex.horizon || "") + "</span></div>" +
        '<h3 class="gp-exp-t">' + esc(ex.title || "") + "</h3>" +
        '<div class="gp-exp-pot">预期杠杆：<b>' + esc(ex.potential || "") + "</b></div>" +
        '<p class="gp-exp-d">' + esc(ex.desc || "") + "</p>" +
        "</article>";
    }
    var expTop = experiments.slice(0, 3);
    var expRest = experiments.slice(3);
    var expHtml =
      '<section class="gp-sec">' +
      '<div class="gp-sec-bar"><div><h2 class="gp-h2">前沿颠覆式增长实验舱</h2><p class="gp-muted">用边缘亿级页面、病毒微工具、M5 Pro 本地渲染农场与开放智能体生态实现指数级曝光</p></div></div>' +
      '<div class="gp-exp-grid gp-exp-desk">' + experiments.map(renderExpCard).join("") + "</div>" +
      '<div class="gp-exp-mob">' +
      '<div class="gp-exp-grid">' + expTop.map(renderExpCard).join("") + "</div>" +
      (expRest.length
        ? '<details class="gp-exp-more"><summary class="gp-exp-more-btn">查看全部 ' + experiments.length + ' 项前沿增长实验（含另外 ' + expRest.length + ' 项）</summary><div class="gp-exp-grid gp-exp-rest">' + expRest.map(renderExpCard).join("") + "</div></details>"
        : "") +
      "</div>" +
      "</section>";

    A.app.innerHTML =
      '<div class="gp-wrap">' +
      renderAdminNav() +
      heroHtml +
      dailyHtml +
      execHtml +
      enginesHtml +
      expHtml +
      "</div>";
    bindAdminNav();

    var toast = document.getElementById("gp-toast");
    function showToast(msg, isErr) {
      if (!toast) return;
      toast.textContent = msg;
      toast.className = "gp-toast" + (isErr ? " is-err" : "");
      toast.hidden = false;
      clearTimeout(toast._tm);
      toast._tm = setTimeout(function () { toast.hidden = true; }, 4200);
    }

    function applySlotResp(body) {
      if (!body || typeof body !== "object") return;
      if (body.updatedAt) data.plan.updatedAt = body.updatedAt;
      if (body.slot === "logs") {
        if (body.cycleCount !== undefined) data.plan.cycleCount = body.cycleCount;
        if (Array.isArray(body.dailyLogs)) data.plan.dailyLogs = body.dailyLogs;
        if (body.telemetry) data.telemetry = body.telemetry;
      } else if (body.slot === "tasks" && Array.isArray(body.roadmap)) {
        data.plan.roadmap = body.roadmap;
      } else if (body.slot === "engines" && Array.isArray(body.engines)) {
        data.plan.engines = body.engines;
      } else if (body.slot === "northstar" && typeof body.northStar === "string") {
        data.plan.northStar = body.northStar;
      } else if (body.slot === "campaigns" && Array.isArray(body.campaigns)) {
        data.plan.campaigns = body.campaigns;
      } else if (body.plan) {
        data.plan = body.plan;
      }
    }

    // Bind AI daily evolve button (pending state persisted outside DOM in state.evolving)
    var evoBtn = document.getElementById("gp-evolve-btn");
    if (evoBtn && isOwner) {
      evoBtn.addEventListener("click", function () {
        if (state.evolving || evoBtn.disabled) return;
        state.evolving = true;
        evoBtn.disabled = true;
        evoBtn.textContent = "⏳ 前沿大模型推演中…";
        apiPost({ action: "evolve", source: "manual" }).then(function (res) {
          state.evolving = false;
          if (!A.isCurrent(rid)) return;
          if (res.status === 200 && res.body && res.body.ok) {
            applySlotResp(res.body);
            renderHub(rid, data, state);
            var t2 = document.getElementById("gp-toast");
            if (t2) {
              t2.textContent = "✅ 第 " + (data.plan.cycleCount || 1) + " 轮 AI 增长方案已进化并落盘（引擎：" + ((res.body.latest && res.body.latest.model) || "AI") + "）";
              t2.className = "gp-toast";
              t2.hidden = false;
            }
          } else {
            renderHub(rid, data, state);
            var tErr = document.getElementById("gp-toast");
            if (tErr) { tErr.textContent = "进化失败：" + ((res.body && res.body.error) || ("HTTP " + res.status)); tErr.className = "gp-toast is-err"; tErr.hidden = false; }
          }
        }, function (e) {
          state.evolving = false;
          if (!A.isCurrent(rid)) return;
          renderHub(rid, data, state);
          var tErr = document.getElementById("gp-toast");
          if (tErr) { tErr.textContent = "网络异常：" + (e.message || e); tErr.className = "gp-toast is-err"; tErr.hidden = false; }
        });
      });
    }

    // Bind 1-click adopt AI suggested task
    var adoptBtn = document.getElementById("gp-adopt-sug");
    if (adoptBtn && sugTask && isOwner) {
      adoptBtn.addEventListener("click", function () {
        adoptBtn.disabled = true;
        apiPost({
          action: "add_task",
          phase: sugTask.phase || "P1",
          title: sugTask.title,
          impact: sugTask.impact || "高",
          owner: sugTask.owner || "AI 提案",
        }).then(function (res) {
          if (!A.isCurrent(rid)) return;
          if (res.status === 200 && res.body && res.body.ok) {
            applySlotResp(res.body);
            renderHub(rid, data, state);
            var t2 = document.getElementById("gp-toast");
            if (t2) { t2.textContent = "✅ 已将该 AI 提案加入霸屏落地清单"; t2.className = "gp-toast"; t2.hidden = false; }
          } else {
            adoptBtn.disabled = false;
            showToast((res.body && res.body.error) || "加入失败", true);
          }
        }, function () { adoptBtn.disabled = false; });
      });
    }

    // Bind North Star save
    var nsSave = document.getElementById("gp-ns-save");
    var nsInp = document.getElementById("gp-ns-inp");
    if (nsSave && nsInp && isOwner) {
      nsSave.addEventListener("click", function () {
        var val = nsInp.value.trim();
        if (val.length < 4) return showToast("战略指令至少 4 个字", true);
        nsSave.disabled = true;
        apiPost({ action: "save_strategy_note", northStar: val }).then(function (res) {
          nsSave.disabled = false;
          if (!A.isCurrent(rid)) return;
          if (res.status === 200 && res.body && res.body.ok) {
            applySlotResp(res.body);
            showToast("✅ 站长战略指令已保存，下次 AI 每日进化将优先按此推演");
          } else {
            showToast("保存失败：" + ((res.body && res.body.error) || res.status), true);
          }
        }, function (e) { nsSave.disabled = false; showToast("保存失败：" + (e.message || e), true); });
      });
    }

    // Bind Engine editor toggle & save
    Array.prototype.forEach.call(A.app.querySelectorAll("[data-eng-edit]"), function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-eng-edit");
        state.editEngId = state.editEngId === id ? "" : id;
        renderHub(rid, data, state);
      });
    });
    Array.prototype.forEach.call(A.app.querySelectorAll("[data-eng-save]"), function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-eng-save");
        var stEl = A.app.querySelector('[data-ef-st="' + id + '"]');
        var curEl = A.app.querySelector('[data-ef-cur="' + id + '"]');
        var tgtEl = A.app.querySelector('[data-ef-tgt="' + id + '"]');
        b.disabled = true;
        apiPost({
          action: "update_engine",
          id: id,
          status: stEl ? stEl.value : undefined,
          currentDaily: curEl ? Number(curEl.value) : undefined,
          targetDaily: tgtEl ? Number(tgtEl.value) : undefined,
        }).then(function (res) {
          if (!A.isCurrent(rid)) return;
          if (res.status === 200 && res.body && res.body.ok) {
            applySlotResp(res.body);
            state.editEngId = "";
            renderHub(rid, data, state);
          } else {
            b.disabled = false;
            showToast("更新失败：" + ((res.body && res.body.error) || res.status), true);
          }
        }, function (e) { b.disabled = false; showToast("更新失败：" + (e.message || e), true); });
      });
    });

    // Bind Task toggle (idempotent explicit done) / add / delete
    Array.prototype.forEach.call(A.app.querySelectorAll("[data-task-toggle]"), function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-task-toggle");
        var nextDone = b.getAttribute("data-task-next") === "1";
        b.disabled = true;
        apiPost({ action: "toggle_task", id: id, done: nextDone }).then(function (res) {
          if (!A.isCurrent(rid)) return;
          if (res.status === 200 && res.body && res.body.ok) {
            applySlotResp(res.body);
            renderHub(rid, data, state);
          } else { b.disabled = false; showToast("操作失败", true); }
        }, function () { b.disabled = false; });
      });
    });
    Array.prototype.forEach.call(A.app.querySelectorAll("[data-task-del]"), function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-task-del");
        b.disabled = true;
        apiPost({ action: "delete_task", id: id }).then(function (res) {
          if (!A.isCurrent(rid)) return;
          if (res.status === 200 && res.body && res.body.ok) {
            applySlotResp(res.body);
            renderHub(rid, data, state);
          } else { b.disabled = false; showToast("删除失败", true); }
        }, function () { b.disabled = false; });
      });
    });
    var addTaskForm = document.getElementById("gp-add-task-form");
    if (addTaskForm && isOwner) {
      addTaskForm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var inp = document.getElementById("gp-nt-txt");
        var ph = document.getElementById("gp-nt-ph");
        var title = inp ? inp.value.trim() : "";
        if (title.length < 2) return showToast("请输入至少 2 个字的任务描述", true);
        apiPost({ action: "add_task", phase: ph ? ph.value : "P1", title: title, impact: "极高", owner: "站长" }).then(function (res) {
          if (!A.isCurrent(rid)) return;
          if (res.status === 200 && res.body && res.body.ok) {
            applySlotResp(res.body);
            renderHub(rid, data, state);
          } else showToast("新增失败：" + ((res.body && res.body.error) || res.status), true);
        });
      });
    }

    // Bind Language switch & Campaign actions
    Array.prototype.forEach.call(A.app.querySelectorAll("[data-gp-lang]"), function (b) {
      b.addEventListener("click", function () {
        state.copyLang = b.getAttribute("data-gp-lang") || "zh";
        renderHub(rid, data, state);
      });
    });
    var addCmpForm = document.getElementById("gp-add-cmp-form");
    if (addCmpForm && isOwner) {
      addCmpForm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var codeEl = document.getElementById("gp-cm-code");
        var chEl = document.getElementById("gp-cm-ch");
        var pathEl = document.getElementById("gp-cm-path");
        var code = codeEl ? codeEl.value.trim() : "";
        if (!code) return showToast("请填写渠道码（如 yt_kr_01）", true);
        apiPost({
          action: "save_campaign",
          code: code,
          channel: (chEl && chEl.value.trim()) || code,
          targetPath: pathEl ? pathEl.value : "/#/otc",
        }).then(function (res) {
          if (!A.isCurrent(rid)) return;
          if (res.status === 200 && res.body && res.body.ok) {
            applySlotResp(res.body);
            renderHub(rid, data, state);
          } else showToast("保存短链失败：" + ((res.body && res.body.error) || res.status), true);
        });
      });
    }
    Array.prototype.forEach.call(A.app.querySelectorAll("[data-cmp-del]"), function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-cmp-del");
        b.disabled = true;
        apiPost({ action: "delete_campaign", id: id }).then(function (res) {
          if (!A.isCurrent(rid)) return;
          if (res.status === 200 && res.body && res.body.ok) {
            applySlotResp(res.body);
            renderHub(rid, data, state);
          } else { b.disabled = false; }
        });
      });
    });
    Array.prototype.forEach.call(A.app.querySelectorAll("[data-cp-url]"), function (b) {
      b.addEventListener("click", function () { copyText(b.getAttribute("data-cp-url"), b, "短链已复制 ✓"); });
    });
    Array.prototype.forEach.call(A.app.querySelectorAll("[data-cp-copy]"), function (b) {
      b.addEventListener("click", function () { copyText(b.getAttribute("data-cp-copy"), b, "文案已复制 ✓"); });
    });
  }

  function loadHub(rid) {
    var k = key();
    if (!k) return renderLogin(rid);
    A.app.innerHTML =
      '<div class="gp-wrap">' +
      renderAdminNav() +
      '<section class="gp-card"><p class="gp-muted">⏳ 正在载入全网霸屏增长指挥部与实时流量数据…</p></section></div>';
    bindAdminNav();
    apiGet().then(function (res) {
      if (!A.isCurrent(rid)) return;
      if (res.status === 403 || (res.body && /口令/.test(res.body.error || ""))) {
        clearKeys();
        return renderLogin(rid, (res.body && res.body.error) || "口令不对，请重新输入");
      }
      if (res.status !== 200 || !res.body || !res.body.ok) {
        A.app.innerHTML =
          '<div class="gp-wrap">' +
          renderAdminNav() +
          '<section class="gp-card"><p class="gp-err">读取失败：' + esc((res.body && res.body.error) || ("HTTP " + res.status)) + "</p></section></div>";
        bindAdminNav();
        return;
      }
      renderHub(rid, res.body, { copyLang: "zh" });
    }, function (e) {
      if (!A.isCurrent(rid)) return;
      A.app.innerHTML =
        '<div class="gp-wrap">' +
        renderAdminNav() +
        '<section class="gp-card"><p class="gp-err">读取异常：' + esc(e.message || e) + "</p></section></div>";
      bindAdminNav();
    });
  }

  A.renderGrowthHub = loadHub;
})();
