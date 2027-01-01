// 📡 8 站外围矩阵效果追踪与运营中台（#/matrix-ops · 隐藏直达 · 老板与郁飞共用，零敏感数据）
(function () {
  "use strict";
  var A = window.AIL;

  var S = {
    rid: 0,
    reqSeq: 0,
    loading: false,
    err: "",
    data: null,
    days: 14,
    group: "all",       // all | core2 | arena6 | todo
    sortBy: "clicks",   // clicks | pages | score | recent
    copiedKey: "",
    copiedTimer: 0,
    guideOpen: false
  };

  function esc(s) {
    return String(s === undefined || s === null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function fmtInt(n) {
    var x = Number(n) || 0;
    return x.toLocaleString("en-US");
  }

  function fmtAgo(isoOrMs) {
    if (!isoOrMs) return "暂无记录";
    var ms = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
    if (!ms || isNaN(ms)) return "暂无记录";
    var diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diff < 60) return "刚刚";
    if (diff < 3600) return Math.floor(diff / 60) + " 分钟前";
    if (diff < 86400) return Math.floor(diff / 3600) + " 小时前";
    var days = Math.floor(diff / 86400);
    if (days < 30) return days + " 天前";
    try { return new Date(ms + 8 * 3600e3).toISOString().slice(0, 10); } catch (e) { return days + " 天前"; }
  }

  function fmtBjClock(ms) {
    if (!ms) return "—";
    try {
      var d = new Date(ms + 8 * 3600e3).toISOString();
      return d.slice(5, 10) + " " + d.slice(11, 16) + " 北京时间";
    } catch (e) { return "—"; }
  }

  function copyText(text, key) {
    function done() {
      S.copiedKey = key;
      clearTimeout(S.copiedTimer);
      S.copiedTimer = setTimeout(function () {
        S.copiedKey = "";
        paint();
      }, 2200);
      paint();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, cb) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    } catch (e) {}
    if (cb) cb();
  }

  function ensureNoIndex() {
    try {
      var m = document.querySelector('meta[name="robots"][data-mxo="1"]');
      if (!m) {
        m = document.createElement("meta");
        m.setAttribute("name", "robots");
        m.setAttribute("data-mxo", "1");
        document.head.appendChild(m);
      }
      m.setAttribute("content", "noindex, nofollow");
    } catch (e) {}
  }

  function scoreTone(sc) {
    if (sc >= 85) return "is-good";
    if (sc >= 65) return "is-warn";
    return "is-bad";
  }

  function filteredSites() {
    var list = (S.data && Array.isArray(S.data.sites)) ? S.data.sites.slice() : [];
    if (S.group === "core2") list = list.filter(function (x) { return x.group === "core2"; });
    else if (S.group === "arena6") list = list.filter(function (x) { return x.group === "arena6"; });
    else if (S.group === "todo") list = list.filter(function (x) { return (x.probe && x.probe.tasks && x.probe.tasks.length > 0); });

    list.sort(function (a, b) {
      if (S.sortBy === "pages") {
        return ((b.probe && b.probe.sitemapUrls) || 0) - ((a.probe && a.probe.sitemapUrls) || 0);
      }
      if (S.sortBy === "score") {
        return ((a.probe && a.probe.score) || 0) - ((b.probe && b.probe.score) || 0);
      }
      if (S.sortBy === "recent") {
        var ta = Date.parse((a.github && a.github.latest && a.github.latest.at) || "") || 0;
        var tb = Date.parse((b.github && b.github.latest && b.github.latest.at) || "") || 0;
        return tb - ta;
      }
      // 默认按引流效果排行（近7天点击 UV → 近14天UV → 体检分）
      var ca = (a.traffic && a.traffic.d7Uv) || 0;
      var cb = (b.traffic && b.traffic.d7Uv) || 0;
      if (cb !== ca) return cb - ca;
      var c14a = (a.traffic && a.traffic.d14Uv) || 0;
      var c14b = (b.traffic && b.traffic.d14Uv) || 0;
      if (c14b !== c14a) return c14b - c14a;
      return ((b.probe && b.probe.score) || 0) - ((a.probe && a.probe.score) || 0);
    });
    return list;
  }

  function renderSparkline(daily7) {
    var arr = Array.isArray(daily7) && daily7.length ? daily7 : [];
    if (!arr.length) return '<div class="mxo-spark-empty">暂无 7 日点击走势</div>';
    var maxV = 1;
    for (var i = 0; i < arr.length; i++) {
      if ((arr[i].uv || 0) > maxV) maxV = arr[i].uv || 0;
    }
    var cols = arr.map(function (it) {
      var uv = it.uv || 0;
      var pct = uv > 0 ? Math.max(14, Math.round((uv / maxV) * 100)) : 6;
      return (
        '<div class="mxo-sp-col" title="' + esc(it.d) + '：' + uv + ' 人点击 / ' + (it.pv || 0) + ' 浏览">' +
          '<div class="mxo-sp-bar-wrap"><span class="mxo-sp-bar' + (uv > 0 ? " has-v" : "") + '" style="height:' + pct + '%"></span></div>' +
          '<span class="mxo-sp-day">' + esc(String(it.d || "").slice(3)) + '</span>' +
        '</div>'
      );
    }).join("");
    return '<div class="mxo-spark">' + cols + '</div>';
  }

  function renderHeroHtml() {
    var d = S.data;
    var sum = (d && d.summary) || {};
    var periodLbl = S.days === 7 ? "近 7 天" : (S.days === 30 ? "近 30 天" : "近 14 天");
    var refreshTxt = S.loading ? "⏳ 实时体检拉取中…" : "↻ 立即重测 8 站";
    var copyAllTxt = S.copiedKey === "ALL_FROM" ? "✓ 已复制 8 站归因链接" : "📋 复制 8 站标准 ?from= 链接";

    return (
      '<section class="mxo-hero">' +
        '<div class="mxo-hero-top">' +
          '<div class="mxo-hero-id">' +
            '<div class="mxo-badges">' +
              '<span class="mxo-badge is-priv">🔒 隐藏协作前台 · 搜索引擎禁止收录</span>' +
              '<span class="mxo-badge is-lock">🛡️ 主站 ailgns.dev 权限已独立隔离</span>' +
            '</div>' +
            '<h1 class="mxo-title">8 站引流矩阵 · 效果追踪与发布中台</h1>' +
            '<p class="mxo-sub">老板与运营（<code>Yufei0322</code>）同屏协同：实时核查 8 站发布页面数、GitHub 改动记录、主站真实引流点击/连钱包转化与 SEO/AEO/GEO 体检分，看完直接点进对应仓库修改，推 <code>main</code> 1 分钟自动上线。</p>' +
          '</div>' +
          '<div class="mxo-hero-acts">' +
            '<button type="button" class="mxo-btn is-pri" id="mxo-refresh"' + (S.loading ? " disabled" : "") + '>' + refreshTxt + '</button>' +
            '<button type="button" class="mxo-btn" id="mxo-copy-all">' + copyAllTxt + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="mxo-meta-bar">' +
          '<span>统计窗口：<b>' + periodLbl + '</b>（今日数据实时直读）</span>' +
          '<span>站点体检：<b>' + fmtBjClock(d && d.probeAt) + '</b></span>' +
          '<span>仓库动态：<b>' + fmtBjClock(d && d.ghAt) + '</b>' + (d && d.ghRateLimited ? ' <em class="mxo-warn-t">(GitHub 匿名限流，已回退缓存)</em>' : '') + '</span>' +
        '</div>' +
        '<div class="mxo-kpi-grid">' +
          '<div class="mxo-kpi">' +
            '<div class="mxo-kpi-l">8 站在线健康</div>' +
            '<div class="mxo-kpi-v">' + (d ? (sum.onlineCount + ' / ' + sum.siteCount) : '—') + '</div>' +
            '<div class="mxo-kpi-s">平均体检分 <b>' + (d ? (sum.avgScore + '/100') : '—') + '</b> · 均耗时 ' + (d ? (sum.avgTtfb + ' ms') : '—') + '</div>' +
          '</div>' +
          '<div class="mxo-kpi">' +
            '<div class="mxo-kpi-l">累计已发布页面</div>' +
            '<div class="mxo-kpi-v">' + (d ? fmtInt(sum.totalPages) : '—') + '<small> 页</small></div>' +
            '<div class="mxo-kpi-s">近 7 天提交 <b>' + (d ? sum.totalCommits7d : '—') + ' 次</b> · 郁飞提交 <b class="mxo-hl">' + (d ? sum.totalYufei7d : '—') + ' 次</b></div>' +
          '</div>' +
          '<div class="mxo-kpi">' +
            '<div class="mxo-kpi-l">带回主站真实点击</div>' +
            '<div class="mxo-kpi-v">' + (d ? fmtInt(sum.totalD7Uv) : '—') + '<small> 人 / 7天</small></div>' +
            '<div class="mxo-kpi-s">今日 <b>' + (d ? (sum.totalTodayUv + ' 人 / ' + sum.totalTodayPv + ' 浏览') : '—') + '</b> · ' + periodLbl + '累计 <b>' + (d ? sum.totalD14Uv : '—') + '</b> 人</div>' +
          '</div>' +
          '<div class="mxo-kpi">' +
            '<div class="mxo-kpi-l">主站深度转化与榜首</div>' +
            '<div class="mxo-kpi-v">' + (d ? fmtInt(sum.totalD14W) : '—') + '<small> 连钱包</small></div>' +
            '<div class="mxo-kpi-s">深度转化 <b>' + (d ? sum.totalD14Conv : '—') + '</b> · 当前领跑 <b>' + esc((sum.winner && sum.winner.domain) || "—") + '</b></div>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderControlsHtml() {
    var periods = [
      { k: 7, lbl: "近 7 天" },
      { k: 14, lbl: "近 14 天" },
      { k: 30, lbl: "近 30 天" }
    ];
    var groups = [
      { k: "all", lbl: "全部 8 站" },
      { k: "core2", lbl: "老站情报百科 (2)" },
      { k: "arena6", lbl: "大模型赛马站 (6)" },
      { k: "todo", lbl: "有待优化项" }
    ];
    var sorts = [
      { k: "clicks", lbl: "按引流效果" },
      { k: "pages", lbl: "按发布页数" },
      { k: "score", lbl: "低体检分优先修" },
      { k: "recent", lbl: "按最近更新" }
    ];
    return (
      '<section class="mxo-bar">' +
        '<div class="mxo-seg-group">' +
          '<span class="mxo-seg-lbl">分组</span>' +
          groups.map(function (g) {
            return '<button type="button" class="mxo-pill' + (S.group === g.k ? " on" : "") + '" data-mxo-group="' + g.k + '">' + g.lbl + '</button>';
          }).join("") +
        '</div>' +
        '<div class="mxo-seg-group">' +
          '<span class="mxo-seg-lbl">排序</span>' +
          sorts.map(function (so) {
            return '<button type="button" class="mxo-pill' + (S.sortBy === so.k ? " on" : "") + '" data-mxo-sort="' + so.k + '">' + so.lbl + '</button>';
          }).join("") +
        '</div>' +
        '<div class="mxo-seg-group">' +
          '<span class="mxo-seg-lbl">周期</span>' +
          periods.map(function (p) {
            return '<button type="button" class="mxo-pill' + (S.days === p.k ? " on" : "") + '" data-mxo-days="' + p.k + '">' + p.lbl + '</button>';
          }).join("") +
        '</div>' +
      '</section>'
    );
  }

  function renderRankTableHtml(list) {
    if (!list.length) return "";
    var pLbl = S.days === 7 ? "7天" : (S.days === 30 ? "30天" : "14天");
    var rows = list.map(function (s, idx) {
      var pr = s.probe || {};
      var tr = s.traffic || {};
      var gh = s.github || {};
      var online = pr.http === 200;
      var scCls = scoreTone(pr.score || 0);
      var lat = gh.latest || null;
      return (
        '<tr>' +
          '<td class="mxo-td-rk">' + (idx + 1) + '</td>' +
          '<td class="mxo-td-site">' +
            '<div class="mxo-ts-name"><i class="mxo-dot ' + (online ? "is-ok" : "is-err") + '"></i><b>' + esc(s.brand) + '</b></div>' +
            '<div class="mxo-ts-sub">' + esc(s.domain) + ' · ' + esc(s.model) + '</div>' +
          '</td>' +
          '<td class="mxo-num"><b>' + fmtInt(pr.sitemapUrls || 0) + '</b> 页</td>' +
          '<td class="mxo-num">' + fmtInt(gh.commits7d || 0) + (gh.yufei7d > 0 ? ' <span class="mxo-yf-tag">郁飞 ' + gh.yufei7d + '</span>' : '') + '</td>' +
          '<td class="mxo-num"><b>' + fmtInt(tr.todayUv || 0) + '</b> / ' + fmtInt(tr.d7Uv || 0) + ' / ' + fmtInt(tr.d14Uv || 0) + '</td>' +
          '<td class="mxo-num">' + fmtInt(tr.d14W || 0) + ' / ' + fmtInt(tr.d14Conv || 0) + '</td>' +
          '<td><span class="mxo-sc-pill ' + scCls + '">' + (pr.score || 0) + '/100</span></td>' +
          '<td class="mxo-td-act">' +
            '<a class="mxo-mini-a" href="https://' + esc(s.domain) + '/" target="_blank" rel="noopener noreferrer nofollow">打开</a>' +
            '<a class="mxo-mini-a is-gh" href="https://github.com/' + esc(s.repo) + '" target="_blank" rel="noopener noreferrer nofollow">去修改</a>' +
          '</td>' +
        '</tr>'
      );
    }).join("");

    return (
      '<section class="mxo-panel">' +
        '<div class="mxo-panel-hd">' +
          '<h2>🏆 8 站赛马效果总表</h2>' +
          '<span class="mxo-panel-tip">点击列口径：今日 / 7天 / ' + pLbl + ' 独立访客（连钱包 / 深度转化）</span>' +
        '</div>' +
        '<div class="mxo-tbl-wrap">' +
          '<table class="mxo-tbl">' +
            '<thead><tr>' +
              '<th>#</th><th>网站与定位</th><th>已发布</th><th>7天提交</th><th>点击（今/7天/' + pLbl + '）</th><th>钱包/转化</th><th>体检分</th><th>直达</th>' +
            '</tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table>' +
        '</div>' +
      '</section>'
    );
  }

  function renderSiteCardHtml(s) {
    var pr = s.probe || {};
    var tr = s.traffic || {};
    var gh = s.github || {};
    var lat = gh.latest || null;
    var online = pr.http === 200;
    var sc = pr.score || 0;
    var scCls = scoreTone(sc);
    var fromUrl = "https://ailgns.dev/?from=" + s.fromTag;
    var copied = S.copiedKey === ("FROM_" + s.id);
    var tasks = Array.isArray(pr.tasks) ? pr.tasks : [];

    var checks = [
      { ok: online, lbl: online ? ("HTTPS 200 · " + (pr.ttfb || 0) + "ms") : ("异常 HTTP " + (pr.http || "超时")) },
      { ok: pr.sitemapOk && (pr.sitemapUrls || 0) > 0, lbl: "Sitemap " + (pr.sitemapUrls || 0) + " 页" },
      { ok: !!pr.robotsOk, lbl: pr.robotsOk ? "AI 爬虫放行" : "Robots 异常" },
      { ok: !!pr.llmsOk, lbl: pr.llmsOk ? ("llms.txt " + Math.round((pr.llmsBytes || 0) / 1024 * 10) / 10 + "KB") : "缺 llms.txt" },
      { ok: !!pr.hasFromTag, lbl: pr.hasFromTag ? "含 ?from= 归因" : (pr.hubLinkCount > 0 ? "主站链缺 ?from=" : "缺主站引流链") }
    ];

    var topEntriesHtml = (tr.topEntries && tr.topEntries.length)
      ? '<div class="mxo-entries"><span>热门进主站页：</span>' + tr.topEntries.map(function (e) {
          return '<code>' + esc(e.path) + ' (' + e.n + ')</code>';
        }).join("") + '</div>'
      : '<div class="mxo-entries is-dim"><span>热门进主站页：</span>暂未捕获到点击，建议检查各按钮是否带 <code>?from=' + esc(s.fromTag) + '</code></div>';

    var tasksHtml = tasks.length
      ? '<div class="mxo-tasks">' +
          '<div class="mxo-tasks-hd">🔧 自动诊断待优化（' + tasks.length + ' 项）</div>' +
          '<ul>' + tasks.slice(0, 4).map(function (tk) {
            return '<li class="is-' + esc(tk.lv || "med") + '">' + esc(tk.msg) + '</li>';
          }).join("") + '</ul>' +
        '</div>'
      : '<div class="mxo-tasks is-clean">✅ 全部基础 SEO / AEO / GEO 与主站归因指标已达标，继续持续更新优质多语种长尾内容即可。</div>';

    var commitHtml = lat
      ? '<div class="mxo-commit">' +
          '<span class="mxo-cm-au' + (lat.isYufei ? " is-yf" : "") + '">' + (lat.isYufei ? "👤 郁飞 " : "🛠️ ") + esc(lat.author) + '</span>' +
          '<span class="mxo-cm-t">' + esc(fmtAgo(lat.at)) + '</span>' +
          '<span class="mxo-cm-msg" title="' + esc(lat.msg) + '">' + esc(lat.msg) + '</span>' +
        '</div>'
      : '<div class="mxo-commit is-dim">暂无近期 GitHub 提交记录（或限流缓存中）</div>';

    return (
      '<article class="mxo-card">' +
        '<div class="mxo-card-hd">' +
          '<div class="mxo-card-title-wrap">' +
            '<div class="mxo-card-tags">' +
              '<span class="mxo-tag is-grp">' + esc(s.groupLabel) + '</span>' +
              '<span class="mxo-tag">' + esc(s.model) + '</span>' +
              '<span class="mxo-tag">' + esc((s.langs || []).join("/").toUpperCase()) + '</span>' +
            '</div>' +
            '<h3 class="mxo-card-name"><i class="mxo-dot ' + (online ? "is-ok" : "is-err") + '"></i>' + esc(s.brand) + '</h3>' +
            '<div class="mxo-card-dom">' + esc(s.domain) + ' · ' + esc(s.desc) + '</div>' +
          '</div>' +
          '<div class="mxo-score-box ' + scCls + '">' +
            '<div class="mxo-score-n">' + sc + '</div>' +
            '<div class="mxo-score-l">体检分</div>' +
          '</div>' +
        '</div>' +

        '<div class="mxo-stat4">' +
          '<div class="mxo-st"><label>已发布页面</label><b>' + fmtInt(pr.sitemapUrls || 0) + '</b><em>Sitemap 收录</em></div>' +
          '<div class="mxo-st"><label>7 天引流点击</label><b>' + fmtInt(tr.d7Uv || 0) + '</b><em>今日 ' + fmtInt(tr.todayUv || 0) + ' / ' + S.days + '天 ' + fmtInt(tr.d14Uv || 0) + '</em></div>' +
          '<div class="mxo-st"><label>7 天发布次数</label><b>' + fmtInt(gh.commits7d || 0) + '</b><em>郁飞贡献 ' + fmtInt(gh.yufei7d || 0) + ' 次</em></div>' +
          '<div class="mxo-st"><label>主站连钱包</label><b>' + fmtInt(tr.d14W || 0) + '</b><em>深度转化 ' + fmtInt(tr.d14Conv || 0) + '</em></div>' +
        '</div>' +

        '<div class="mxo-trend-row">' +
          '<div class="mxo-trend-hd"><span>近 7 天引流主站走势</span><b>' + fmtInt(tr.d7Pv || 0) + ' 浏览</b></div>' +
          renderSparkline(tr.daily7) +
          topEntriesHtml +
        '</div>' +

        '<div class="mxo-checks">' +
          checks.map(function (c) {
            return '<span class="mxo-chk ' + (c.ok ? "is-ok" : "is-no") + '">' + (c.ok ? "✓ " : "✕ ") + esc(c.lbl) + '</span>';
          }).join("") +
        '</div>' +

        commitHtml +
        tasksHtml +

        '<div class="mxo-card-acts">' +
          '<a class="mxo-act-btn is-pri" href="https://github.com/' + esc(s.repo) + '" target="_blank" rel="noopener noreferrer nofollow">📝 去 GitHub 修改</a>' +
          '<a class="mxo-act-btn" href="https://' + esc(s.domain) + '/" target="_blank" rel="noopener noreferrer nofollow">🌐 打开站点</a>' +
          '<a class="mxo-act-btn" href="https://github.com/' + esc(s.repo) + '/commits/main" target="_blank" rel="noopener noreferrer nofollow">📜 提交记录</a>' +
          '<a class="mxo-act-btn" href="https://www.google.com/search?q=site%3A' + encodeURIComponent(s.domain) + '" target="_blank" rel="noopener noreferrer nofollow">🔍 Google收录</a>' +
          '<a class="mxo-act-btn" href="https://www.bing.com/search?q=site%3A' + encodeURIComponent(s.domain) + '" target="_blank" rel="noopener noreferrer nofollow">🔎 Bing收录</a>' +
          '<button type="button" class="mxo-act-btn" data-mxo-copy="' + esc(fromUrl) + '" data-mxo-ck="FROM_' + esc(s.id) + '">' + (copied ? "✓ 已复制归因链" : "📋 复制 ?from=") + '</button>' +
        '</div>' +
      '</article>'
    );
  }

  function renderGuideHtml() {
    var sites = (S.data && S.data.sites) || [];
    var rows = sites.map(function (s) {
      return '<tr><td><b>' + esc(s.domain) + '</b></td><td><code>https://ailgns.dev/?from=' + esc(s.fromTag) + '</code></td><td><code>' + esc(s.repo) + '</code></td></tr>';
    }).join("");
    return (
      '<section class="mxo-guide">' +
        '<button type="button" class="mxo-guide-tog" id="mxo-guide-tog">' +
          '<span>📘 郁飞（Yufei0322）8 站修改、自动上线与 ?from= 精准归因操作规范</span>' +
          '<b>' + (S.guideOpen ? "收起 ▲" : "展开 ▼") + '</b>' +
        '</button>' +
        (S.guideOpen ? (
          '<div class="mxo-guide-body">' +
            '<ol class="mxo-guide-steps">' +
              '<li><b>先看效果再改站</b>：先看上方赛马总表和各站「待优化项」，优先修体检分低、页面少、或点击为 0 的站。</li>' +
              '<li><b>精准归因铁律</b>：把每个引流站里指向主站 <code>ailgns.dev</code> 的按钮和正文链接，都统一加上对应 <code>?from=站点代号</code>（如下表），这样哪怕手机钱包内置浏览器丢了 Referrer，点击也能 100% 计入该站成绩！</li>' +
              '<li><b>推代码即自动上线</b>：用 <code>Yufei0322</code> 修改本地仓库 → 自检无报错 → <code>git commit</code> → <code>git push origin main</code>，Cloudflare Pages 约 1 分钟自动部署上线，回到本页点「立即重测 8 站」即可验收最新页面数与体检分。</li>' +
              '<li><b>绝对红线</b>：严禁复制完全一样的模板文章做站群重复内容（每站保持独立视觉与选题定位）；严禁伪造链上数据或官方承诺；严禁写入任何私钥或密钥。</li>' +
            '</ol>' +
            (rows ? '<div class="mxo-tbl-wrap"><table class="mxo-tbl is-sm"><thead><tr><th>引流域名</th><th>标准主站引流链接（带归因）</th><th>GitHub 仓库</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '') +
          '</div>'
        ) : '') +
      '</section>'
    );
  }

  function paint() {
    if (!A.app || !A.isCurrent(S.rid)) return;
    ensureNoIndex();
    var list = filteredSites();
    var bodyHtml = "";
    if (S.err && !S.data) {
      bodyHtml = '<section class="mxo-empty"><p>⚠️ 看板加载失败：' + esc(S.err) + '</p><button type="button" class="mxo-btn is-pri" id="mxo-retry">重试加载</button></section>';
    } else if (!S.data && S.loading) {
      bodyHtml = '<section class="mxo-empty"><p>⏳ 正在并发实时体检全部 8 座引流站、拉取 GitHub 发布动态与主站真实点击数据…</p></section>';
    } else {
      bodyHtml =
        renderControlsHtml() +
        renderRankTableHtml(list) +
        (list.length
          ? '<section class="mxo-grid">' + list.map(renderSiteCardHtml).join("") + '</section>'
          : '<section class="mxo-empty"><p>当前筛选条件下没有站点。</p></section>') +
        renderGuideHtml();
    }

    A.app.innerHTML =
      '<main class="mxo-shell">' +
        renderHeroHtml() +
        (S.err && S.data ? '<div class="mxo-err-bar">⚠️ 最近一次刷新失败：' + esc(S.err) + '（当前展示上次结果）</div>' : '') +
        bodyHtml +
      '</main>';
    bindEvents();
  }

  function bindEvents() {
    var root = A.app;
    if (!root) return;
    var refBtn = document.getElementById("mxo-refresh");
    if (refBtn) refBtn.addEventListener("click", function () { load(true); });
    var retryBtn = document.getElementById("mxo-retry");
    if (retryBtn) retryBtn.addEventListener("click", function () { load(true); });

    var copyAll = document.getElementById("mxo-copy-all");
    if (copyAll) {
      copyAll.addEventListener("click", function () {
        var sites = (S.data && S.data.sites) || [];
        var lines = sites.map(function (s) {
          return s.domain + " -> https://ailgns.dev/?from=" + s.fromTag;
        }).join("\n");
        if (lines) copyText(lines, "ALL_FROM");
      });
    }

    var guideTog = document.getElementById("mxo-guide-tog");
    if (guideTog) {
      guideTog.addEventListener("click", function () {
        S.guideOpen = !S.guideOpen;
        paint();
      });
    }

    root.querySelectorAll("[data-mxo-group]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        S.group = btn.getAttribute("data-mxo-group") || "all";
        paint();
      });
    });
    root.querySelectorAll("[data-mxo-sort]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        S.sortBy = btn.getAttribute("data-mxo-sort") || "clicks";
        paint();
      });
    });
    root.querySelectorAll("[data-mxo-days]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var nd = Number(btn.getAttribute("data-mxo-days")) || 14;
        if (nd !== S.days) {
          S.days = nd;
          load(false);
        }
      });
    });
    root.querySelectorAll("[data-mxo-copy]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        copyText(btn.getAttribute("data-mxo-copy") || "", btn.getAttribute("data-mxo-ck") || "ONE");
      });
    });
  }

  function load(fresh) {
    var rid = S.rid;
    var seq = ++S.reqSeq;
    S.loading = true;
    S.err = "";
    paint();
    var q = "/api/matrix-ops?days=" + encodeURIComponent(String(S.days)) + (fresh ? "&fresh=1" : "");
    fetch(q, { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (j) {
        if (!A.isCurrent(rid) || seq !== S.reqSeq) return;
        S.loading = false;
        if (!j || !j.ok) {
          S.err = (j && j.error) || "接口返回异常";
        } else {
          S.data = j;
        }
        paint();
      })
      .catch(function (e) {
        if (!A.isCurrent(rid) || seq !== S.reqSeq) return;
        S.loading = false;
        S.err = String((e && e.message) || e || "网络请求失败");
        paint();
      });
  }

  function render(id) {
    S.rid = id;
    S.reqSeq++;
    S.loading = false;
    S.err = "";
    ensureNoIndex();
    paint();
    load(false);
  }

  A.pages["matrix-ops"] = render;
})();
