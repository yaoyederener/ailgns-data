// 📈 Anubis 全链 Ave 看盘（#/chart，仅展示 Anubis 链 Chain ID 6714 所有代币）
//   #/chart               仿 Ave.ai 全链行情榜：热门 / 自选 / 涨幅榜 / 跌幅榜 / 核心生态 / 链上美股 / 新币 AiSwap / 全部代币 + 合约搜索 + 多维排序
//   #/chart/<slug|0x...>  仿 Ave.ai 专业单币终端：5m/1h/6h/24h 涨跌热力条 + 全周期 K 线 + 多池切换 + 实时链上成交 + 持币 Top 20 + 合约安全体检 + 一键交易直达
//   #/chart/lp            AiLGNS-LGNS LP 参考价
(function () {
  "use strict";
  var A = window.AIL;
  var FAV_KEY = "ave:anubis:favs";
  var MKT_CACHE = "ave:anubis:mkt:v4";
  var timer = 0, kc = null;
  var mkt = null, lpQuoteMem = null;
  var curCat = "all", curRank = "vol", curSort = "vol24", curDir = -1, curQuery = "", showLimit = 60, showUnpooled = false;
  var detailTab = "trades", tradeFilter = "all", activePoolAddr = "";

  function isZh() { return !window.AIL_LANG || /^zh/i.test(window.AIL_LANG) || window.AIL_LANG === "hant"; }
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function low(s) { return String(s || "").toLowerCase(); }
  function isAddr(s) { return /^0x[0-9a-f]{40}$/.test(low(s)); }
  function short(a) { a = String(a || ""); return a.length > 12 ? (a.slice(0, 6) + "…" + a.slice(-4)) : a; }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : "—"; }

  function fmtPx(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return "—";
    if (n >= 1000) return "$" + num(n, 2);
    if (n >= 10) return "$" + num(n, 2);
    if (n >= 1) return "$" + num(n, 3);
    if (n >= 0.01) return "$" + num(n, 4);
    if (n >= 0.0001) return "$" + num(n, 6);
    if (n >= 1e-8) return "$" + n.toFixed(8).replace(/0+$/, "");
    return "$" + n.toExponential(2);
  }
  function fmtQty(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return "0";
    if (n >= 1e6) return big(n);
    if (n >= 100) return num(n, 2);
    if (n >= 1) return num(n, 3);
    return num(n, 5);
  }
  function big(v) {
    v = Number(v) || 0;
    if (v <= 0) return "—";
    if (isZh()) return v >= 1e8 ? num(v / 1e8, 2) + "亿" : v >= 1e4 ? num(v / 1e4, 1) + "万" : num(v, v >= 100 ? 0 : 2);
    return v >= 1e9 ? num(v / 1e9, 2) + "B" : v >= 1e6 ? num(v / 1e6, 2) + "M" : v >= 1e3 ? num(v / 1e3, 1) + "K" : num(v, v >= 100 ? 0 : 2);
  }
  function usd(v) {
    v = Number(v) || 0;
    return v > 0 ? ("$" + big(v)) : "—";
  }
  function hms(t) {
    var d = new Date(t * 1000 + 8 * 3600e3), p = function (n) { return String(n).padStart(2, "0"); };
    return p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds());
  }
  function getJSON(u) { return fetch(u).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error((j && j.error) || ("http " + r.status)); return j; }); }); }

  // 自选（localStorage 持久保存）
  function loadFavs() {
    try {
      var a = JSON.parse(localStorage.getItem(FAV_KEY) || "null");
      if (Array.isArray(a)) return a.map(low);
    } catch (e) {}
    return ["0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", "0x4d1d808a081fdac440703b3765fc61f8028c06b8", "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c"];
  }
  function saveFavs(list) { try { localStorage.setItem(FAV_KEY, JSON.stringify(list.slice(0, 120))); } catch (e) {} }
  function isFav(addr) { return loadFavs().indexOf(low(addr)) >= 0; }
  function toggleFav(addr) {
    var a = low(addr), list = loadFavs(), idx = list.indexOf(a);
    if (idx >= 0) list.splice(idx, 1); else list.unshift(a);
    saveFavs(list);
    return idx < 0;
  }

  function chgPill(v, sm) {
    if (v === null || v === undefined || !isFinite(Number(v))) return '<span class="cht-chg na' + (sm ? " sm" : "") + '">—</span>';
    var n = Number(v);
    return '<span class="cht-chg ' + (n >= 0 ? "up" : "dn") + (sm ? " sm" : "") + '">' + (n >= 0 ? "+" : "") + n.toFixed(2) + "%</span>";
  }
  function sparkSvg(cl, up) {
    if (!cl || cl.length < 2) return "";
    var lo = Math.min.apply(null, cl), hi = Math.max.apply(null, cl), span = hi - lo || 1, n = cl.length;
    var pts = cl.map(function (v, i) { return (i / (n - 1) * 58 + 1).toFixed(1) + "," + (20 - (v - lo) / span * 17).toFixed(1); }).join(" ");
    return '<svg class="cht-sp" viewBox="0 0 60 22" aria-hidden="true"><polyline points="' + pts + '" fill="none" stroke="' + (up ? "#0ecb81" : "#f6465d") + '" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  }
  function hashHue(s) {
    var h = 250; s = String(s || "");
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }
  function avatarHtml(tk, sz) {
    sz = sz || 34;
    var sym = String((tk && tk.sym) || "?").replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, "").slice(0, 2).toUpperCase() || "?";
    var hue = hashHue(tk && (tk.addr || tk.sym));
    var bg = "linear-gradient(135deg,hsl(" + hue + ",72%,56%),hsl(" + ((hue + 38) % 360) + ",74%,45%))";
    var img = tk && tk.ico ? '<img src="' + esc(tk.ico) + '" alt="" width="' + sz + '" height="' + sz + '" loading="lazy" data-ave-img>' : "";
    return '<span class="ave-av" style="width:' + sz + "px;height:" + sz + "px;background:" + bg + '"><i>' + esc(sym) + "</i>" + img + '<em class="ave-ch" title="Anubis 链"><img src="icons/tokens/chain-anubis.png?v=4" alt="" width="15" height="15"></em></span>';
  }
  function bindImgFallback(root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll("img[data-ave-img]"), function (img) {
      if (img.dataset.bound) return;
      img.dataset.bound = "1";
      img.addEventListener("error", function () { img.style.display = "none"; });
    });
  }
  function badgeHtml(tk) {
    if (!tk) return "";
    if (tk.verify === "fake") return '<em class="ave-bdg bad">🚨 ' + T("仿冒风险") + "</em>";
    if (tk.cat === "core") return '<em class="ave-bdg core">' + T("官方核心") + "</em>";
    if (tk.cat === "stock") return '<em class="ave-bdg stk">' + T("美股") + "</em>";
    if (tk.verify === "aiswap" || tk.isAiSwap) return '<em class="ave-bdg ai">AiSwap</em>';
    if (tk.isNew) return '<em class="ave-bdg new">' + T("新币") + "</em>";
    return "";
  }
  function bsBarHtml(buys, sells) {
    var b = Number(buys) || 0, s = Number(sells) || 0, tot = b + s;
    if (!tot) return "";
    var bp = Math.max(4, Math.min(96, Math.round((b / tot) * 100)));
    return '<span class="ave-bsbar" title="24h ' + T("买") + " " + b + " / " + T("卖") + " " + s + '"><i class="b" style="width:' + bp + '%"></i><i class="s" style="width:' + (100 - bp) + '%"></i></span>';
  }

  function copyText(txt, btnEl, resetLabel) {
    var ok = function () {
      if (!btnEl) return;
      btnEl.textContent = "✅ " + T("已复制");
      setTimeout(function () { btnEl.textContent = resetLabel || T("复制"); }, 1800);
    };
    var fallback = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = txt; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-999px;top:0";
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, 999);
        var res = document.execCommand("copy");
        document.body.removeChild(ta);
        if (res) ok();
      } catch (e) {}
    };
    try { navigator.clipboard.writeText(txt).then(ok, fallback); } catch (e) { fallback(); }
  }

  function loadMarket() {
    return getJSON("/api/anubis-market").then(function (d) {
      if (d && d.ok && Array.isArray(d.tokens)) {
        mkt = d;
        try { localStorage.setItem(MKT_CACHE, JSON.stringify({ stats: d.stats, tokens: d.tokens.slice(0, 80), at: d.at })); } catch (e) {}
      }
      return mkt;
    });
  }
  function loadCachedMarket() {
    if (mkt) return;
    try {
      var j = JSON.parse(localStorage.getItem(MKT_CACHE) || "null");
      if (j && Array.isArray(j.tokens) && j.tokens.length) mkt = j;
    } catch (e) {}
  }
  function loadLpQuote() {
    var kit = A.otcKit;
    if (!kit || !kit.lpQuote) return Promise.resolve(null);
    return kit.lpQuote().then(function (q) { lpQuoteMem = q; return q; }, function () { return lpQuoteMem; });
  }

  // ═══════════════════ 1. Anubis 全链行情大盘 (#/chart) ═══════════════════
  function filterAndSortTokens() {
    var raw = (mkt && mkt.tokens) ? mkt.tokens.slice() : [];
    var favs = loadFavs();
    var q = low(curQuery).trim();

    if (q) {
      raw = raw.filter(function (t) {
        return low(t.sym).indexOf(q) >= 0 || low(t.name).indexOf(q) >= 0 || low(t.addr).indexOf(q) >= 0 || low(t.slug).indexOf(q) >= 0;
      });
    } else {
      // 第一层：按板块分类筛选（全部 / 生态 / 美股 / 新币 / 自选）
      if (curCat === "fav") {
        raw = raw.filter(function (t) { return favs.indexOf(low(t.addr)) >= 0; });
      } else if (curCat === "eco") {
        raw = raw.filter(function (t) { return t.px > 0 && t.verify !== "fake" && (t.cat === "core" || t.cat === "eco" || t.cat === "major"); });
      } else if (curCat === "stock") {
        raw = raw.filter(function (t) { return t.px > 0 && t.verify !== "fake" && t.cat === "stock"; });
      } else if (curCat === "new") {
        raw = raw.filter(function (t) { return t.px > 0 && t.verify !== "fake" && (t.isNew || t.isAiSwap || t.cat === "aiswap" || (t.cat === "meme" && t.liq >= 10)); });
      } else {
        raw = raw.filter(function (t) { return (showUnpooled ? true : (t.px > 0 && t.verify !== "fake")); });
      }

      // 第二层：榜单门槛防刷屏（波动/涨跌要求真实底池 >= $200，市值榜过滤底池 < $5,000 防仿盘假市值）
      if (curCat !== "fav") {
        if (curRank === "swing" || curRank === "gain" || curRank === "lose") {
          raw = raw.filter(function (t) { return t.px > 0 && t.c24 !== null && isFinite(t.c24) && t.liq >= 200; });
        } else if (curRank === "liq") {
          raw = raw.filter(function (t) { return t.px > 0 && t.liq > 0; });
        } else if (curRank === "fdv") {
          raw = raw.filter(function (t) { return t.px > 0 && t.fdv > 0 && t.liq >= 5000; });
        }
      }
    }

    // 排序执行：优先响应表头自定义排序或当前激活榜单
    if (curSort === "swing") {
      raw.sort(function (a, b) {
        var pa = a.px > 0 ? 1 : 0, pb = b.px > 0 ? 1 : 0;
        if (pa !== pb) return pb - pa;
        var ma = a.c24 !== null && isFinite(a.c24) ? Math.abs(a.c24) : -1;
        var mb = b.c24 !== null && isFinite(b.c24) ? Math.abs(b.c24) : -1;
        return mb !== ma ? (mb - ma) : ((b.vol24 || 0) - (a.vol24 || 0));
      });
    } else if (curSort === "vol24" && curDir < 0) {
      raw.sort(function (a, b) {
        var pa = a.px > 0 ? 1 : 0, pb = b.px > 0 ? 1 : 0;
        if (pa !== pb) return pb - pa;
        if ((b.vol24 || 0) !== (a.vol24 || 0)) return (b.vol24 || 0) - (a.vol24 || 0);
        var ma = a.c24 !== null && isFinite(a.c24) ? Math.abs(a.c24) : -1;
        var mb = b.c24 !== null && isFinite(b.c24) ? Math.abs(b.c24) : -1;
        if (mb !== ma && (b.liq >= 200 || a.liq >= 200)) return mb - ma;
        return (b.liq || 0) - (a.liq || 0);
      });
    } else {
      raw.sort(function (a, b) {
        var pa = a.px > 0 ? 1 : 0, pb = b.px > 0 ? 1 : 0;
        if (pa !== pb) return pb - pa;
        var va = Number(a[curSort]), vb = Number(b[curSort]);
        if (!isFinite(va)) va = -1e18;
        if (!isFinite(vb)) vb = -1e18;
        return (va - vb) * curDir;
      });
    }
    return raw;
  }

  function rowHtml(t) {
    var fav = isFav(t.addr);
    var href = "#/chart/" + encodeURIComponent(t.slug || t.addr);
    var subTxt = (t.pool ? (esc(t.dex || "RocketSwap") + " · /" + esc(t.quoteSym || "DAI")) : T("暂未建池")) +
      (t.liq > 0 ? (" · " + T("池") + " " + usd(t.liq)) : (t.holders > 0 ? (" · " + big(t.holders) + " " + T("持币")) : ""));
    var sp = t.spark ? sparkSvg(t.spark, (t.c24 || 0) >= 0) : "";
    var bCnt = Number(t.buys24) || 0, sCnt = Number(t.sells24) || 0;
    // 手机端价格下方小字随当前榜单智能联动（底池榜显池、市值榜显值、其它榜显成交额）
    var mobSub = curRank === "liq"
      ? (t.liq > 0 ? (T("池") + " " + usd(t.liq)) : "")
      : (curRank === "fdv"
          ? (t.fdv > 0 ? (T("值") + " " + usd(t.fdv)) : "")
          : (t.vol24 > 0 ? (T("额") + " " + usd(t.vol24)) : (t.liq > 0 ? (T("池") + " " + usd(t.liq)) : (t.holders > 0 ? (big(t.holders) + " " + T("人")) : ""))));
    var col6Val = curRank === "fdv" ? usd(t.fdv) : usd(t.liq);
    return '<div class="ave-row' + (t.verify === "fake" ? " fake" : "") + '">' +
      '<button type="button" class="ave-star' + (fav ? " on" : "") + '" data-fav="' + esc(t.addr) + '" aria-label="' + T("自选") + '">' + (fav ? "★" : "☆") + "</button>" +
      '<a class="ave-main" href="' + href + '">' +
        '<div class="ave-tok">' +
          avatarHtml(t, 34) +
          '<div class="ave-nm">' +
            '<div class="ave-nml"><b>' + esc(t.sym) + "</b>" + badgeHtml(t) + "</div>" +
            '<small>' + subTxt + "</small>" +
          "</div>" +
        "</div>" +
        '<div class="ave-c-px">' +
          "<b>" + fmtPx(t.px) + "</b>" +
          (mobSub ? ('<small class="ave-m-vol">' + mobSub + "</small>") : "") +
          bsBarHtml(bCnt, sCnt) +
        "</div>" +
        '<div class="ave-c-1h">' + chgPill(t.c1h, true) + "</div>" +
        '<div class="ave-c-24">' + chgPill(t.c24, false) + "</div>" +
        '<div class="ave-c-vol">' + usd(t.vol24) + "</div>" +
        '<div class="ave-c-liq">' + col6Val + "</div>" +
        '<div class="ave-c-hol">' + (sp || (t.holders > 0 ? ('<span>' + big(t.holders) + "</span>") : "—")) + "</div>" +
      "</a>" +
    "</div>";
  }

  function lpRowHtml() {
    var px = lpQuoteMem && lpQuoteMem.px ? ("$" + big(lpQuoteMem.px)) : "—";
    return '<div class="ave-row">' +
      '<span class="ave-star dim">💧</span>' +
      '<a class="ave-main" href="#/chart/lp">' +
        '<div class="ave-tok">' +
          '<span class="ave-av" style="width:34px;height:34px;background:linear-gradient(135deg,#7c3aed,#2563eb)"><img src="icons/tokens/lp.png?v=2" alt="" width="34" height="34" data-ave-img><em class="ave-ch" title="Anubis 链"><img src="icons/tokens/chain-anubis.png?v=4" alt="" width="15" height="15"></em></span>' +
          '<div class="ave-nm"><div class="ave-nml"><b>AiLGNS-LGNS LP</b><em class="ave-bdg core">' + T("参考价") + '</em></div><small>' + T("按池内双币 DEX 卖出折算 · 去 OTC 买卖") + "</small></div>" +
        "</div>" +
        '<div class="ave-c-px"><b>' + px + '</b><small class="ave-m-vol">DAI / LP</small></div>' +
        '<div class="ave-c-1h"><span class="cht-chg na sm">—</span></div>' +
        '<div class="ave-c-24"><span class="cht-chg na">LP</span></div>' +
        '<div class="ave-c-vol">—</div><div class="ave-c-liq">—</div><div class="ave-c-hol">—</div>' +
      "</a>" +
    "</div>";
  }

  function paintListBody() {
    var st = mkt && mkt.stats;
    var kEl = document.getElementById("ave-kpis");
    if (kEl) {
      var pricedCnt = st ? (st.pricedTokens || st.liquidTokens || st.totalTokens) : null;
      kEl.innerHTML =
        '<div><span>' + T("Anubis 有价币") + '</span><b>' + (st ? (pricedCnt + " / " + st.totalTokens) : "…") + "</b></div>" +
        '<div><span>' + T("活跃流动池") + '</span><b>' + (st ? st.activePools : "…") + "</b></div>" +
        '<div><span>' + T("24h 全链成交") + '</span><b class="hi">' + (st ? usd(st.totalVol24) : "…") + "</b></div>" +
        '<div><span>' + T("全链池子 TVL") + '</span><b class="ok">' + (st ? usd(st.totalLiq) : "…") + "</b></div>";
    }
    var favCntEl = document.getElementById("ave-fav-cnt");
    if (favCntEl) favCntEl.textContent = loadFavs().length ? (" " + loadFavs().length) : "";

    var rowsEl = document.getElementById("ave-rows");
    if (!rowsEl) return;
    if (!mkt) {
      rowsEl.innerHTML = '<div class="ave-empty">' + T("正在同步 Anubis 链全链代币与流动池行情…") + "</div>";
      return;
    }

    var list = filterAndSortTokens();
    var q = curQuery.trim();
    var directHtml = "";
    if (isAddr(q) && !list.some(function (t) { return low(t.addr) === low(q); })) {
      directHtml = '<a class="ave-direct" href="#/chart/' + esc(low(q)) + '">🔍 ' + T("实时查链打开该 Anubis 合约地址：") + '<code class="mono">' + esc(short(q)) + "</code> →</a>";
    }

    var vis = list.slice(0, showLimit);
    var lpExtra = (!q && curRank === "vol" && (curCat === "eco" || curCat === "all")) ? lpRowHtml() : "";
    if (!vis.length && !directHtml && !lpExtra) {
      rowsEl.innerHTML = '<div class="ave-empty">' +
        (curCat === "fav"
          ? T("暂无自选代币，点任意代币左侧 ☆ 即可加入自选列表。")
          : (q ? (T("未找到匹配的 Anubis 代币；若为新发合约，请粘贴完整 0x 开头 42 位 Anubis 合约地址实时查链。")) : T("该分类下暂无满足条件的代币，可切换榜单查看。"))) +
      "</div>";
      return;
    }

    var unpooledCnt = (!q && curCat === "all" && curRank === "vol" && !showUnpooled && mkt && mkt.tokens)
      ? mkt.tokens.filter(function (t) { return !(t.px > 0) || t.verify === "fake"; }).length
      : 0;
    var moreHtml = list.length > vis.length
      ? '<button type="button" class="ave-more-btn" id="ave-more">' + T("展开更多 Anubis 代币") + "（" + T("已显示") + " " + vis.length + " / " + list.length + "）</button>"
      : (unpooledCnt > 0
          ? '<button type="button" class="ave-more-btn" id="ave-unpooled">' + T("查看暂未建池链上合约") + "（" + unpooledCnt + "）</button>"
          : "");

    rowsEl.innerHTML = directHtml + vis.map(rowHtml).join("") + lpExtra + moreHtml;
    bindImgFallback(rowsEl);

    Array.prototype.forEach.call(rowsEl.querySelectorAll("[data-fav]"), function (b) {
      b.onclick = function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        toggleFav(b.getAttribute("data-fav"));
        paintListBody();
      };
    });
    var mb = document.getElementById("ave-more");
    if (mb) mb.onclick = function () { showLimit += 60; paintListBody(); };
    var ub = document.getElementById("ave-unpooled");
    if (ub) ub.onclick = function () { showUnpooled = true; showLimit = 120; paintListBody(); };
  }

  function sortArrow(col) {
    if (curSort !== col) return "";
    return curDir < 0 ? " ↓" : " ↑";
  }

  function paintListShell(id) {
    // 币安/OKX 标准两层全显：第 1 层 5 板块（手机一排满显），第 2 层 6 榜单（手机 3×2 全显）
    var cats = [
      ["all",   T("全链")],
      ["eco",   T("生态")],
      ["stock", T("美股")],
      ["new",   T("新币")],
      ["fav",   T("自选") + '<i id="ave-fav-cnt"></i>']
    ];
    var ranks = [
      ["vol",   "🔥 " + T("成交榜")],
      ["swing", "⚡ " + T("波动榜")],
      ["gain",  "📈 " + T("涨幅榜")],
      ["lose",  "📉 " + T("跌幅榜")],
      ["liq",   "💧 " + T("底池榜")],
      ["fdv",   "👑 " + T("市值榜")]
    ];
    var col6Sort = curRank === "fdv" ? "fdv" : "liq";
    var col6Label = curRank === "fdv" ? T("估值 (FDV)") : T("池子 TVL");

    A.app.innerHTML =
      '<div class="ave" id="ave-root">' +
        '<section class="card ave-hero">' +
          '<div class="ave-htop">' +
            '<div class="ave-hl">' +
              '<span class="ave-logo"><img src="icons/tokens/chain-anubis.png?v=4" alt="Anubis" width="32" height="32"></span>' +
              '<div><h2>' + T("Anubis 看盘") + ' <em class="ave-pill">' + T("Ave 行情") + '</em></h2><p class="muted">' + T("仅展示 Anubis 公链（Chain 6714）全部代币 · 链上实时 K 线与成交") + "</p></div>" +
            "</div>" +
            '<button type="button" class="ave-ref" id="ave-ref" aria-label="' + T("刷新") + '"><i class="ave-dot"></i> ' + T("实时") + " ↻</button>" +
          "</div>" +
          '<div class="ave-search">' +
            '<input id="ave-q" type="search" value="' + esc(curQuery) + '" placeholder="' + T("搜索 Anubis 链代币名称、符号，或粘贴任意 0x 合约地址直达 K 线…") + '" autocomplete="off" spellcheck="false">' +
            '<button type="button" class="ave-sgo" id="ave-sgo">' + T("搜索") + "</button>" +
          "</div>" +
          '<div class="ave-kpis" id="ave-kpis"></div>' +
        "</section>" +
        '<section class="card ave-board">' +
          '<div class="ave-cats" id="ave-cats">' +
            cats.map(function (it) { return '<button type="button" class="' + (curCat === it[0] ? "on" : "") + '" data-cat="' + it[0] + '">' + it[1] + "</button>"; }).join("") +
          "</div>" +
          '<div class="ave-ranks" id="ave-ranks">' +
            ranks.map(function (it) { return '<button type="button" class="' + (curRank === it[0] ? "on" : "") + '" data-rank="' + it[0] + '">' + it[1] + "</button>"; }).join("") +
          "</div>" +
          '<div class="ave-th" id="ave-th">' +
            '<span></span>' +
            '<div class="ave-th-in">' +
              '<button type="button" data-sort="vol24">' + T("代币 / 流动池") + "</button>" +
              '<button type="button" class="r" data-sort="px">' + T("最新价") + sortArrow("px") + "</button>" +
              '<button type="button" class="r ave-c-1h" data-sort="c1h">1h' + sortArrow("c1h") + "</button>" +
              '<button type="button" class="r" data-sort="c24">24h' + (curSort === "swing" ? " ↕" : sortArrow("c24")) + "</button>" +
              '<button type="button" class="r ave-c-vol" data-sort="vol24">' + T("24h 成交额") + sortArrow("vol24") + "</button>" +
              '<button type="button" class="r ave-c-liq" data-sort="' + col6Sort + '">' + col6Label + sortArrow(col6Sort) + "</button>" +
              '<button type="button" class="r ave-c-hol" data-sort="holders">' + T("持币 / 走势") + sortArrow("holders") + "</button>" +
            "</div>" +
          "</div>" +
          '<div class="ave-rows" id="ave-rows"></div>' +
          '<p class="muted cht-tip">' + T("行情仅收录 Anubis 链（Chain ID 6714）链上代币与流动池（RocketSwap V2/V3 · AiSwap · Blockscout），支持粘贴任意 Anubis 0x 合约地址实时查盘。LGNS 在 DEX 卖出有较高卖税，买卖建议优先走本站 OTC。") + "</p>" +
        "</section>" +
      "</div>";

    var qInp = document.getElementById("ave-q");
    var qBtn = document.getElementById("ave-sgo");
    var runSearch = function () {
      var v = qInp ? qInp.value.trim() : "";
      if (isAddr(v)) { location.hash = "#/chart/" + low(v); return; }
      curQuery = v; showLimit = 60; paintListBody();
    };
    if (qInp) {
      qInp.oninput = function () { curQuery = qInp.value; showLimit = 60; paintListBody(); };
      qInp.onkeydown = function (e) { if (e.key === "Enter") runSearch(); };
    }
    if (qBtn) qBtn.onclick = runSearch;

    var refBtn = document.getElementById("ave-ref");
    if (refBtn) refBtn.onclick = function () {
      refBtn.disabled = true;
      loadMarket().then(function () { refBtn.disabled = false; if (A.isCurrent(id)) paintListBody(); }, function () { refBtn.disabled = false; });
    };

    Array.prototype.forEach.call(document.querySelectorAll("#ave-cats [data-cat]"), function (b) {
      b.onclick = function () {
        curCat = b.getAttribute("data-cat");
        showLimit = 60; showUnpooled = false;
        paintListShell(id); paintListBody();
      };
    });

    Array.prototype.forEach.call(document.querySelectorAll("#ave-ranks [data-rank]"), function (b) {
      b.onclick = function () {
        curRank = b.getAttribute("data-rank");
        if (curRank === "vol") { curSort = "vol24"; curDir = -1; }
        else if (curRank === "swing") { curSort = "swing"; curDir = -1; }
        else if (curRank === "gain") { curSort = "c24"; curDir = -1; }
        else if (curRank === "lose") { curSort = "c24"; curDir = 1; }
        else if (curRank === "liq") { curSort = "liq"; curDir = -1; }
        else if (curRank === "fdv") { curSort = "fdv"; curDir = -1; }
        showLimit = 60; showUnpooled = false;
        paintListShell(id); paintListBody();
      };
    });

    Array.prototype.forEach.call(document.querySelectorAll("#ave-th [data-sort]"), function (b) {
      b.onclick = function () {
        var col = b.getAttribute("data-sort");
        if (curSort === col) curDir = -curDir;
        else { curSort = col; curDir = -1; }
        if (col === "vol24") curRank = "vol";
        else if (col === "liq") curRank = "liq";
        else if (col === "fdv") curRank = "fdv";
        else if (col === "c24") curRank = curDir < 0 ? "gain" : "lose";
        paintListShell(id);
        paintListBody();
      };
    });
  }

  function pageList(id) {
    loadCachedMarket();
    paintListShell(id);
    paintListBody();
    var tick = function () {
      if (!A.isCurrent(id)) { clearInterval(timer); return; }
      if (document.hidden) return;
      loadMarket().then(function () { if (A.isCurrent(id)) paintListBody(); }, function () {});
      loadLpQuote().then(function () { if (A.isCurrent(id) && curRank === "vol" && (curCat === "eco" || curCat === "all")) paintListBody(); });
    };
    tick();
    timer = setInterval(tick, 20000);
  }

  // ═══════════════════ 2. Ave 单币深度终端 (#/chart/<slug|0x...>) ═══════════════════
  function renderDetailTabs(d) {
    var box = document.getElementById("ave-dbody");
    if (!box || !d || !d.token) return;
    var tk = d.token, trades = d.trades || [], holders = d.holders || [], aud = d.audit || {};

    if (detailTab === "trades") {
      var list = tradeFilter === "b"
        ? trades.filter(function (x) { return x.s === "b"; })
        : tradeFilter === "s"
          ? trades.filter(function (x) { return x.s === "s"; })
          : trades;
      var fltBar =
        '<div class="ave-tflt">' +
          '<button type="button" class="' + (tradeFilter === "all" ? "on" : "") + '" data-tf="all">' + T("全部") + " (" + trades.length + ")</button>" +
          '<button type="button" class="up ' + (tradeFilter === "b" ? "on" : "") + '" data-tf="b">' + T("只看买入") + "</button>" +
          '<button type="button" class="dn ' + (tradeFilter === "s" ? "on" : "") + '" data-tf="s">' + T("只看卖出") + "</button>" +
        "</div>";
      box.innerHTML = fltBar + (list.length
        ? '<div class="cht-trs"><div class="cht-th"><span>' + T("时间") + "</span><span>" + T("方向") + "</span><span>" + T("金额 ($)") + "</span><span>" + T("数量") + "</span><span>" + T("钱包") + "</span></div>" +
          list.map(function (x) {
            var b = x.s === "b";
            return '<a class="cht-t ' + (b ? "up" : "dn") + '" href="#/scan/tx/' + esc(x.tx) + '"><span>' + hms(x.t) + "</span><span>" + (b ? T("买入") : T("卖出")) + "</span><span>$" + num(x.d, 2) + "</span><span>" + fmtQty(x.q) + '</span><span class="cht-a">' + esc(short(x.a)) + "</span></a>";
          }).join("") + "</div>"
        : '<div class="ave-empty">' + T("该流动池近期暂无 0.5 美元以上链上成交") + "</div>");
      Array.prototype.forEach.call(box.querySelectorAll("[data-tf]"), function (b) {
        b.onclick = function () { tradeFilter = b.getAttribute("data-tf"); renderDetailTabs(d); };
      });
      return;
    }

    if (detailTab === "holders") {
      box.innerHTML =
        '<div class="ave-hsum">' +
          '<span>' + T("持币总地址数：") + "<b>" + (tk.holders ? big(tk.holders) : "—") + "</b></span>" +
          '<span>' + T("前 10 非池集中度：") + '<b class="' + (aud.top10Pct > 60 ? "dn" : "ok") + '">' + (aud.top10Pct ? aud.top10Pct.toFixed(1) + "%" : "—") + "</b></span>" +
        "</div>" +
        (holders.length
          ? '<div class="ave-hlist">' + holders.map(function (h, i) {
              var w = Math.max(2, Math.min(100, h.pct));
              return '<a class="ave-hrow" href="#/scan/' + esc(h.a) + '">' +
                '<span class="ave-hrk">#' + (i + 1) + "</span>" +
                '<span class="ave-ha mono">' + esc(short(h.a)) + ' <em class="ave-htag' + (h.isPool ? " pool" : h.isDead ? " dead" : "") + '">' + esc(T(h.tag)) + "</em></span>" +
                '<span class="ave-hq">' + fmtQty(h.amt) + "</span>" +
                '<span class="ave-hp"><b>' + h.pct.toFixed(2) + '%</b><i class="ave-hbar"><s style="width:' + w + '%"></s></i></span>' +
              "</a>";
            }).join("") + "</div>"
          : '<div class="ave-empty">' + T("暂无持币排行数据，可点上方「中文账本」查看链上明细。") + "</div>");
      return;
    }

    if (detailTab === "pools") {
      var ps = tk.pools || [];
      box.innerHTML = ps.length
        ? '<div class="ave-plist">' + ps.map(function (p) {
            var on = low(p.pool) === low(tk.activePool);
            return '<button type="button" class="ave-prow' + (on ? " on" : "") + '" data-pickpool="' + esc(p.pool) + '">' +
              '<div class="ave-pl"><b>' + esc(tk.sym) + " / " + esc(p.quoteSym || "DAI") + ' <em class="ave-htag pool">' + esc(p.dex || "RocketSwap") + "</em></b><small class=\"mono\">" + esc(short(p.pool)) + "</small></div>" +
              '<div class="ave-pr"><b>TVL ' + usd(p.liq) + "</b><small>" + (p.vol24 > 0 ? ("24h " + usd(p.vol24)) : (on ? T("当前看盘池") : T("点击切换"))) + "</small></div>" +
            "</button>";
          }).join("") + "</div>"
        : '<div class="ave-empty">' + T("暂未在 RocketSwap / AiSwap 发现活跃流动池。") + "</div>";
      Array.prototype.forEach.call(box.querySelectorAll("[data-pickpool]"), function (b) {
        b.onclick = function () {
          var nextP = b.getAttribute("data-pickpool");
          if (nextP && low(nextP) !== low(activePoolAddr)) {
            activePoolAddr = nextP;
            loadAndPaintDetail(d._pageId, d._queryKey, true);
          }
        };
      });
      return;
    }

    // 安全体检（Ave 风格）
    var liqTxt = aud.liqGrade === "high" ? T("充沛（深度优良）") : aud.liqGrade === "mid" ? T("正常") : aud.liqGrade === "low" ? T("偏低（注意滑点）") : T("极低或无池（高风险）");
    var liqCls = aud.liqGrade === "high" || aud.liqGrade === "mid" ? "ok" : (aud.liqGrade === "low" ? "warn" : "bad");
    var items = [
      [aud.fake ? "bad" : "ok", T("仿冒假币检测"), aud.fake ? T("高危仿冒假币！非官方代币，切勿交易") : (aud.official ? T("已收录官方核心 / 生态认证代币") : T("未命中本站假币黑名单（新币仍需自查）"))],
      [liqCls, T("流动池深度评级"), liqTxt + (tk.liq > 0 ? (" · " + usd(tk.liq)) : "")],
      [aud.sellTax === "high" ? "warn" : aud.sellTax === "low" ? "warn" : "ok", T("DEX 卖税提醒"), aud.taxNote || T("常规链上池子，以实际交易预演为准")],
      [aud.top10Pct > 65 ? "warn" : "ok", T("筹码集中度（前 10 非池）"), aud.top10Pct > 0 ? (aud.top10Pct.toFixed(1) + "%" + (aud.top10Pct > 65 ? (" · " + T("持仓偏集中，注意大户砸盘风险")) : (" · " + T("分布较均衡")))) : T("暂无数据")],
      ["ok", T("所属公链 / 精度"), "Anubis (Chain ID 6714) · " + (tk.dec || 18) + " decimals"],
      ["ok", T("发行总量"), tk.supply ? big(tk.supply) + " " + esc(tk.sym) : "—"]
    ];
    box.innerHTML =
      '<div class="ave-aud">' +
        items.map(function (it) {
          var ico = it[0] === "ok" ? "✅" : it[0] === "warn" ? "⚠️" : "🚨";
          return '<div class="ave-aud-i ' + it[0] + '"><span>' + ico + " <b>" + it[1] + "</b></span><small>" + it[2] + "</small></div>";
        }).join("") +
      "</div>" +
      (tk.resTok > 0 && tk.resQuote > 0
        ? '<p class="muted cht-tip">' + T("当前池子实时储备：") + "<b>" + big(tk.resTok) + " " + esc(tk.sym) + "</b> + <b>" + big(tk.resQuote) + " " + esc(tk.activeQuoteSym || "DAI") + "</b></p>"
        : "");
  }

  function startDetailChart(id, tk) {
    if (kc) { try { kc.stop(); } catch (e) {} kc = null; }
    var host = document.getElementById("cht-k");
    if (!host) return;
    if (!tk || !tk.activePool) {
      host.innerHTML = '<div class="ave-empty">' + T("该代币暂未发现活跃流动池，暂无 K 线数据。") + "</div>";
      return;
    }
    if (!A.kchart) return;
    var kp = tk.kParams || {};
    var isCoreAil = low(tk.activePool) === "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0";
    var isCoreLgns = low(tk.activePool) === "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0";
    if (isCoreAil || isCoreLgns) {
      kc = A.kchart(host, {
        i: "15m",
        m: isCoreLgns ? "lgns" : "",
        d: isCoreLgns ? 4 : 2,
        unit: "DAI",
        noOrc: isCoreLgns,
        foot: esc(tk.sym) + "/DAI " + T("Anubis 链上池子真实成交 · 北京时间 · 黄线 MA7 · 紫线 MA25"),
        alive: function () { return A.isCurrent(id); }
      });
    } else {
      var pAddr = kp.pool || tk.activePool;
      var qStr = "&kind=" + encodeURIComponent(kp.kind || tk.activeKind || "v2") +
        "&flip=" + (kp.flip ? "1" : "0") +
        "&gtflip=" + (kp.gtFlip ? "1" : "0") +
        "&d0=" + (kp.d0 != null ? kp.d0 : tk.dec) +
        "&d1=" + (kp.d1 != null ? kp.d1 : 18) +
        "&qpx=" + encodeURIComponent(String(kp.qpx || tk.activeQuoteUsd || 1));
      kc = A.kchart(host, {
        i: "15m",
        d: "auto",
        unit: "USD",
        ck: "ave:" + pAddr.slice(2, 12) + ":" + (kp.flip ? 1 : 0),
        noOrc: true,
        noAutoPick: true,
        url: function (iv, n) { return "/api/anubis-market?act=ohlcv&pool=" + encodeURIComponent(pAddr) + "&i=" + iv + "&n=" + n + qStr; },
        foot: esc(tk.sym) + "/" + esc(tk.activeQuoteSym || "DAI") + " (" + esc(tk.dex || "Anubis DEX") + ") · " + T("北京时间 · 黄线 MA7 · 紫线 MA25"),
        alive: function () { return A.isCurrent(id); }
      });
    }
  }

  function paintDetail(id, qKey, d, restartChart) {
    var tk = d.token;
    d._pageId = id; d._queryKey = qKey;
    var fav = isFav(tk.addr);
    var isCoreOtc = tk.slug === "ailgns" || tk.slug === "lgns" || tk.slug === "glgns";

    var heatCells = [
      ["5m", tk.c5m], ["1h", tk.c1h], ["6h", tk.c6h], ["24h", tk.c24]
    ].map(function (it) {
      var v = it[1];
      var cls = (v === null || v === undefined || !isFinite(v)) ? "na" : (v >= 0 ? "up" : "dn");
      var txt = cls === "na" ? "—" : ((v >= 0 ? "+" : "") + Number(v).toFixed(2) + "%");
      return '<div class="ave-heat-i ' + cls + '"><span>' + it[0] + "</span><b>" + txt + "</b></div>";
    }).join("");

    var warnBanner = tk.verify === "fake"
      ? '<div class="ave-warn bad">🚨 ' + esc(tk.tax || T("高危仿冒假币，非官方代币，严禁购买或授权！")) + "</div>"
      : (tk.tax ? '<div class="ave-warn">' + "⚠️ " + esc(tk.tax) + "</div>" : "");

    var bCnt = Number(tk.buys24) || 0, sCnt = Number(tk.sells24) || 0;
    var actBtns = tk.verify === "fake"
      ? '<a class="ave-btn ghost" href="#/scan/' + esc(tk.addr) + '">🔍 ' + T("在中文账本核查该风险合约") + "</a>"
      : (tk.trade ? '<a class="btn ave-btn" href="' + esc(tk.trade) + '">⚡ ' + esc(T(tk.tradeLb || "去交易")) + " " + esc(tk.sym) + "</a>" : "") +
        (isCoreOtc ? '<a class="ave-btn sub" href="#/lpmatch">🤝 ' + T("去 LP 拼车") + "</a>" : "") +
        '<a class="ave-btn ghost" href="#/scan/' + esc(tk.addr) + '">📒 ' + T("中文账本") + "</a>";

    var dtabs = [
      ["trades",  "📊 " + T("实时成交")],
      ["holders", "👥 " + T("持币 Top20")],
      ["pools",   "💧 " + T("流动池") + " (" + ((tk.pools && tk.pools.length) || (tk.activePool ? 1 : 0)) + ")"],
      ["audit",   "🛡️ " + T("安全体检")]
    ];

    var root = document.getElementById("ave-det");
    if (!root || restartChart) {
      A.app.innerHTML =
        '<div class="ave" id="ave-det">' +
          '<section class="card cht">' +
            '<div class="ave-dnav">' +
              '<a class="cht-back" href="#/chart">‹ ' + T("返回 Anubis 看盘") + "</a>" +
              '<div class="ave-dnav-r">' +
                '<button type="button" class="ave-mini' + (fav ? " on" : "") + '" id="ave-dfav">' + (fav ? ("★ " + T("已自选")) : ("☆ " + T("加自选"))) + "</button>" +
                '<button type="button" class="ave-mini" id="ave-dshare">🔗 ' + T("复制链接") + "</button>" +
              "</div>" +
            "</div>" +
            '<div class="cht-top ave-dhead">' +
              avatarHtml(tk, 42) +
              '<span class="cht-nm">' +
                '<b class="ave-dtitle">' + esc(tk.sym) + " <i>/ " + esc(tk.activeQuoteSym || "DAI") + "</i> " + badgeHtml(tk) + "</b>" +
                "<small>" + esc(tk.name || tk.sym) + " · " + esc(tk.dex || "Anubis") + " · Anubis (6714)</small>" +
              "</span>" +
            "</div>" +
            '<button type="button" class="cht-ca" id="cht-ca" data-addrguard-skip data-ca="' + esc(tk.addr) + '">' +
              '<span class="cht-ca-l"><small>' + esc(tk.sym) + " " + T("合约地址（Anubis 链）") + "</small><code>" + esc(tk.addr) + "</code></span>" +
              '<span class="cht-ca-b" id="cht-ca-b">' + T("复制") + "</span>" +
            "</button>" +
            warnBanner +
            '<div class="ave-pxbar" id="ave-pxbar">' +
              '<div class="cht-px"><b>' + fmtPx(tk.px) + "</b>" + chgPill(tk.c24, false) + "<small>Anubis DEX · " + T("24 小时") + "</small></div>" +
              '<div class="ave-heat">' + heatCells + "</div>" +
            "</div>" +
            '<div class="cht-st ave-st6" id="cht-st">' +
              '<div><small>' + T("池子流动性 (TVL)") + "</small><b>" + usd(tk.liq) + "</b></div>" +
              '<div><small>' + T("24h 成交额") + "</small><b>" + usd(tk.vol24) + "</b></div>" +
              '<div><small>' + T("估值 (FDV)") + "</small><b>" + usd(tk.fdv) + "</b></div>" +
              '<div><small>' + T("持币地址") + "</small><b>" + (tk.holders ? big(tk.holders) : "—") + "</b></div>" +
              '<div><small>' + T("24h 买 / 卖") + "</small><b>" + (bCnt + sCnt > 0 ? ('<i class="up">' + (bCnt >= 1000 ? (bCnt / 1000).toFixed(1) + "K" : bCnt) + '</i> / <i class="dn">' + (sCnt >= 1000 ? (sCnt / 1000).toFixed(1) + "K" : sCnt) + "</i>") : "—") + "</b>" + bsBarHtml(bCnt, sCnt) + "</div>" +
              '<div><small>' + T("发行总量") + "</small><b>" + (tk.supply ? big(tk.supply) : "—") + "</b></div>" +
            "</div>" +
            '<div id="cht-k"></div>' +
            '<div class="ave-acts">' + actBtns + "</div>" +
            '<div class="ave-dtabs" id="ave-dtabs">' +
              dtabs.map(function (it) { return '<button type="button" class="' + (detailTab === it[0] ? "on" : "") + '" data-dtab="' + it[0] + '">' + it[1] + "</button>"; }).join("") +
            "</div>" +
            '<div id="ave-dbody"></div>' +
          "</section>" +
        "</div>";

      bindImgFallback(document.getElementById("ave-det"));
      var caB = document.getElementById("cht-ca");
      if (caB) caB.onclick = function () { copyText(tk.addr, document.getElementById("cht-ca-b"), T("复制")); };
      var favB = document.getElementById("ave-dfav");
      if (favB) favB.onclick = function () {
        var nowF = toggleFav(tk.addr);
        favB.classList.toggle("on", nowF);
        favB.textContent = nowF ? ("★ " + T("已自选")) : ("☆ " + T("加自选"));
      };
      var shB = document.getElementById("ave-dshare");
      if (shB) shB.onclick = function () { copyText("https://ailgns.dev/#/chart/" + (tk.slug || tk.addr), shB, "🔗 " + T("复制链接")); };
      Array.prototype.forEach.call(document.querySelectorAll("#ave-dtabs [data-dtab]"), function (b) {
        b.onclick = function () {
          detailTab = b.getAttribute("data-dtab");
          Array.prototype.forEach.call(document.querySelectorAll("#ave-dtabs [data-dtab]"), function (x) { x.classList.toggle("on", x === b); });
          renderDetailTabs(d);
        };
      });
      startDetailChart(id, tk);
    } else {
      // 增量刷新价格与指标，不销毁正在拖动缩放的 K 线！
      var pb = document.getElementById("ave-pxbar");
      if (pb) pb.innerHTML = '<div class="cht-px"><b>' + fmtPx(tk.px) + "</b>" + chgPill(tk.c24, false) + "<small>Anubis DEX · " + T("24 小时") + "</small></div>" + '<div class="ave-heat">' + heatCells + "</div>";
      var stEl = document.getElementById("cht-st");
      if (stEl) stEl.innerHTML =
        '<div><small>' + T("池子流动性 (TVL)") + "</small><b>" + usd(tk.liq) + "</b></div>" +
        '<div><small>' + T("24h 成交额") + "</small><b>" + usd(tk.vol24) + "</b></div>" +
        '<div><small>' + T("估值 (FDV)") + "</small><b>" + usd(tk.fdv) + "</b></div>" +
        '<div><small>' + T("持币地址") + "</small><b>" + (tk.holders ? big(tk.holders) : "—") + "</b></div>" +
        '<div><small>' + T("24h 买 / 卖") + "</small><b>" + (bCnt + sCnt > 0 ? ('<i class="up">' + (bCnt >= 1000 ? (bCnt / 1000).toFixed(1) + "K" : bCnt) + '</i> / <i class="dn">' + (sCnt >= 1000 ? (sCnt / 1000).toFixed(1) + "K" : sCnt) + "</i>") : "—") + "</b>" + bsBarHtml(bCnt, sCnt) + "</div>" +
        '<div><small>' + T("发行总量") + "</small><b>" + (tk.supply ? big(tk.supply) : "—") + "</b></div>";
    }
    renderDetailTabs(d);
  }

  function loadAndPaintDetail(id, qKey, restartChart) {
    var url = "/api/anubis-market?act=token&q=" + encodeURIComponent(qKey) + (activePoolAddr ? ("&pool=" + encodeURIComponent(activePoolAddr)) : "");
    return getJSON(url).then(function (d) {
      if (!A.isCurrent(id)) return;
      if (!d || !d.ok || !d.token) throw new Error((d && d.error) || T("未找到该 Anubis 链代币"));
      activePoolAddr = d.token.activePool || activePoolAddr;
      paintDetail(id, qKey, d, !!restartChart);
    });
  }

  function pageCoin(id, qKey) {
    activePoolAddr = "";
    detailTab = "trades";
    tradeFilter = "all";
    A.app.innerHTML =
      '<div class="ave"><section class="card cht">' +
        '<a class="cht-back" href="#/chart">‹ ' + T("返回 Anubis 看盘") + "</a>" +
        '<div class="ave-empty">' + T("正在从 Anubis 链读取代币实时价格、K 线、持币与成交记录…") + "</div>" +
      "</section></div>";

    var first = true;
    var tick = function () {
      if (!A.isCurrent(id)) { clearInterval(timer); return; }
      if (!first && document.hidden) return;
      var needInit = first;
      first = false;
      loadAndPaintDetail(id, qKey, needInit).catch(function (e) {
        if (!A.isCurrent(id) || !needInit) return;
        A.app.innerHTML =
          '<div class="ave"><section class="card cht">' +
            '<a class="cht-back" href="#/chart">‹ ' + T("返回 Anubis 看盘") + "</a>" +
            '<div class="ave-warn bad">⚠️ ' + esc(e && e.message || T("未在 Anubis 链查到该代币，请确认合约地址正确。")) + "</div>" +
          "</section></div>";
      });
    };
    tick();
    timer = setInterval(tick, 12000);
  }

  // ═══════════════════ 3. LP 参考价页 (#/chart/lp) ═══════════════════
  function pageLp(id) {
    var ca = "0xc5029d6e80D2FDCE321B2b51010E9Ce3b1eDf1a2";
    var paint = function () {
      var q = lpQuoteMem;
      var el = document.getElementById("cht-px");
      if (el) el.innerHTML = "<b>" + (q ? ("$" + big(q.px)) : "—") + "</b><small>DAI / 1 LP（" + T("参考价") + "）</small>";
      var st = document.getElementById("cht-st");
      if (st && q) {
        st.innerHTML =
          '<div><small>' + T("1 个 LP 含 AiLGNS") + "</small><b>" + num(q.ail, 2) + "</b></div>" +
          '<div><small>' + T("1 个 LP 含 LGNS") + "</small><b>" + big(q.lgns) + "</b></div>" +
          '<div><small>' + T("LGNS 卖出手续费") + "</small><b>" + (q.tax * 100).toFixed(1) + "%</b></div>" +
          '<div><small>' + T("AiLGNS 部分值") + "</small><b>" + big(q.vAil) + " DAI</b></div>" +
          '<div><small>' + T("LGNS 部分值") + "</small><b>" + big(q.vLgns) + " DAI</b></div>" +
          '<div><small>' + T("合计参考价") + "</small><b>" + big(q.px) + " DAI</b></div>";
      }
    };
    A.app.innerHTML =
      '<div class="ave"><section class="card cht">' +
        '<a class="cht-back" href="#/chart">‹ ' + T("返回 Anubis 看盘") + "</a>" +
        '<div class="cht-top"><img src="icons/tokens/lp.png?v=2" alt="" width="40" height="40"><span class="cht-nm"><b>AiLGNS-LGNS LP <i>/ DAI</i></b><small>' + T("Anubis 链流动池凭证 · 参考价") + "</small></span></div>" +
        '<button type="button" class="cht-ca" id="cht-ca" data-addrguard-skip data-ca="' + ca + '"><span class="cht-ca-l"><small>LP ' + T("合约地址（Anubis 链）") + "</small><code>" + ca + '</code></span><span class="cht-ca-b" id="cht-ca-b">' + T("复制") + "</span></button>" +
        '<div class="cht-px" id="cht-px"></div><div class="cht-st" id="cht-st"></div>' +
        '<p class="muted cht-tip">' + T("LP 没有直接买卖的 DEX 池子，所以没有 K 线；参考价按 1 个 LP 内含的 AiLGNS 与 LGNS 卖出到手 DAI 折算。") + "</p>" +
        '<div class="ave-acts"><a class="btn ave-btn" href="#/otc/lp">⚡ ' + T("去本站 LP 市场买卖") + '</a><a class="ave-btn ghost" href="#/lpmatch">🤝 ' + T("去 LP 拼车") + "</a></div>" +
      "</section></div>";
    var caB = document.getElementById("cht-ca");
    if (caB) caB.onclick = function () { copyText(ca, document.getElementById("cht-ca-b"), T("复制")); };
    paint();
    var tick = function () {
      if (!A.isCurrent(id)) { clearInterval(timer); return; }
      if (document.hidden) return;
      loadLpQuote().then(function () { if (A.isCurrent(id)) paint(); });
    };
    tick(); timer = setInterval(tick, 30000);
  }

  A.pages.chart = function (id) {
    clearInterval(timer);
    if (kc) { try { kc.stop(); } catch (e) {} kc = null; }
    var k = decodeURIComponent((location.hash.split("/")[2] || "").split("?")[0]).trim().toLowerCase();
    try {
      if (k === "lp") pageLp(id);
      else if (k) pageCoin(id, k);
      else pageList(id);
    } catch (e) {
      A.app.innerHTML = '<section class="card"><p class="muted">' + T("看盘页加载异常，请刷新重试。") + "</p></section>";
    }
  };
})();
