// 🍎 Apple HIG / Liquid Glass & Motion Engine（生产版）
// 严守：仅合成层 transform/opacity 动效、无 transition:all、无 scale(0)、无父级 CSS 变量驱动拖拽、100% 兼容 CSP、旧钱包 WebView 与 prefers-reduced-motion
(function () {
  "use strict";

  var root = document.documentElement;
  var reduceMQ = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  function reduced() { return !!(reduceMQ && reduceMQ.matches); }

  // 立即启用 Apple 视觉与动效层；手机 / 触控 / 钱包内置 WebView 同步标记 ap-lite 轻量高性能模式，
  // 彻底避免安卓 WebView（如荣耀 MagicOS + OKX）误报 pointer: fine 导致双层模糊与整页回流卡死（工单 #1366）
  var UA = (typeof navigator !== "undefined" && navigator.userAgent) || "";
  var isMobileUA = /Android|iPhone|iPad|iPod|OpenHarmony|ArkWeb|OKApp|OKEx|TokenPocket|BitKeep|Bitget|imToken|MetaMaskMobile|Trust\/|TrustWallet|AstraCore|MicroMessenger|DeBox|; wv\)/i.test(UA);
  var coarseMQ = window.matchMedia && window.matchMedia("(pointer: coarse), (any-pointer: coarse), (hover: none), (max-width: 900px)");
  function isLite() {
    return isMobileUA || !!(coarseMQ && coarseMQ.matches) || ((navigator.maxTouchPoints || 0) > 0 && window.innerWidth <= 1024);
  }
  function syncLiteClass() {
    try { root.classList.toggle("ap-lite", isLite()); } catch (e) {}
  }
  try {
    root.classList.add("ap-ui");
    syncLiteClass();
  } catch (e) {}

  // 1. 顶栏滚动 Liquid Glass 景深切换（passive 零主线程阻塞）
  var scrolled = false;
  function onScroll() {
    try {
      var s = window.scrollY > 10;
      if (s !== scrolled) {
        scrolled = s;
        if (document.body) document.body.classList.toggle("ap-scrolled", s);
      }
    } catch (e) {}
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // 2. 路由切换 Apple Push-Fade 动效（仅合成层，快速连点自动防抖；手机/钱包端跳过整页同步回流与 transform 动画防 WebView 卡死）
  var routeTimer = 0, routeRaf = 0, segT1 = 0, segT2 = 0;
  function playRouteIn() {
    try {
      if (reduced() || isLite()) return;
      var app = document.getElementById("app");
      if (!app) return;
      app.classList.remove("ap-route-in");
      void app.offsetWidth;
      app.classList.add("ap-route-in");
      clearTimeout(routeTimer);
      routeTimer = setTimeout(function () {
        if (app) app.classList.remove("ap-route-in");
      }, 340);
    } catch (e) {}
  }
  window.addEventListener("hashchange", function () {
    if (routeRaf) cancelAnimationFrame(routeRaf);
    clearTimeout(segT1);
    clearTimeout(segT2);
    routeRaf = requestAnimationFrame(function () {
      routeRaf = 0;
      playRouteIn();
      segT1 = setTimeout(syncAllSegs, 80);
      segT2 = setTimeout(syncAllSegs, 320);
    });
  });

  // 3. 分段控制器（Segmented Control）GPU 滑动玻璃滑块（不依赖 :scope，全钱包 WebView 兼容）
  var SEG_SELECTORS = [
    ".sweep .sw-side",
    "#otc-side",
    ".en-tabs",
    ".lm-tabs",
    ".of-tabs",
    ".tset-lang"
  ];
  var SEG_JOINED = SEG_SELECTORS.join(",");
  var segRO = null;
  if (typeof ResizeObserver === "function") {
    try {
      segRO = new ResizeObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i] && entries[i].target) syncSeg(entries[i].target);
        }
      });
    } catch (e) { segRO = null; }
  }

  function findThumb(host) {
    var ch = host.children;
    for (var i = 0; i < ch.length; i++) {
      if (ch[i].classList && ch[i].classList.contains("ap-seg-thumb")) return ch[i];
    }
    return null;
  }

  function syncSeg(host) {
    try {
      if (!host || !host.isConnected || !host.offsetParent) return;
      var active = host.querySelector("button.on, a.on");
      if (!active) return;
      host.classList.add("ap-seg-host");
      if (segRO && !host.__apRO) {
        host.__apRO = true;
        try { segRO.observe(host); } catch (e) {}
      }
      var thumb = findThumb(host);
      var isNew = false;
      if (!thumb) {
        thumb = document.createElement("span");
        thumb.className = "ap-seg-thumb";
        thumb.setAttribute("aria-hidden", "true");
        host.insertBefore(thumb, host.firstChild);
        isNew = true;
      }
      var hr = host.getBoundingClientRect();
      var ar = active.getBoundingClientRect();
      if (ar.width <= 0 || ar.height <= 0) return;
      var x = Math.round((ar.left - hr.left) * 10) / 10;
      var y = Math.round((ar.top - hr.top) * 10) / 10;
      var w = Math.round(ar.width * 10) / 10;
      var h = Math.round(ar.height * 10) / 10;

      var tone = "std";
      if (active.getAttribute("data-sw") === "buy" || active.getAttribute("data-side") === "buy") tone = "buy";
      else if (active.getAttribute("data-sw") === "sell" || active.getAttribute("data-side") === "sell") tone = "sell";
      thumb.setAttribute("data-tone", tone);

      if (isNew || reduced()) {
        thumb.style.transition = "none";
        thumb.style.width = w + "px";
        thumb.style.height = h + "px";
        thumb.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        thumb.style.opacity = "1";
        requestAnimationFrame(function () { if (thumb && thumb.isConnected) thumb.style.transition = ""; });
      } else {
        thumb.style.width = w + "px";
        thumb.style.height = h + "px";
        thumb.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        thumb.style.opacity = "1";
      }
    } catch (e) {}
  }

  function syncAllSegs() {
    try {
      var list = document.querySelectorAll(SEG_JOINED);
      for (var i = 0; i < list.length; i++) syncSeg(list[i]);
    } catch (e) {}
  }

  document.addEventListener("click", function (e) {
    try {
      var t = e.target;
      var host = t && t.closest && t.closest(SEG_JOINED);
      if (host) {
        requestAnimationFrame(function () { syncSeg(host); });
        setTimeout(function () { syncSeg(host); }, 55);
      }
    } catch (err) {}
  }, true);

  var resizeT = 0;
  window.addEventListener("resize", function () {
    syncLiteClass();
    clearTimeout(resizeT);
    resizeT = setTimeout(syncAllSegs, 80);
  }, { passive: true });

  // 4. 监听 Popover (.tset-pop) 展开时同步内部语言滑块位置（弹窗入场已全交纯 CSS，绝不卡死透明）
  function hookPopover(el) {
    if (!el || el.__apHooked) return;
    el.__apHooked = true;
    try {
      var mo = new MutationObserver(function () {
        if (!el.hidden) setTimeout(syncAllSegs, 40);
      });
      mo.observe(el, { attributes: true, attributeFilter: ["hidden"] });
    } catch (e) {}
  }

  function scanOverlays() {
    try {
      var pop = document.getElementById("tset-pop");
      if (pop) hookPopover(pop);
    } catch (e) {}
  }

  // 5. 抽屉菜单（.dw-panel）iOS 原生左滑关闭手势（直接改元素 transform，绝不改父级 CSS 变量）
  function bindDrawerSwipe() {
    try {
      var dw = document.querySelector(".dw");
      var panel = dw && dw.querySelector(".dw-panel");
      var mask = dw && dw.querySelector(".dw-mask");
      if (!dw || !panel || panel.__apSwipe) return;
      panel.__apSwipe = true;

      var startX = 0, startY = 0, startT = 0, dx = 0, panelW = 320, tracking = false, lockedAxis = "";
      function resetSwipe() {
        tracking = false;
        dx = 0;
        lockedAxis = "";
        panel.style.transition = "";
        panel.style.transform = "";
        if (mask) {
          mask.style.transition = "";
          mask.style.opacity = "";
        }
      }
      panel.__apResetSwipe = resetSwipe;

      panel.addEventListener("touchstart", function (e) {
        if (!dw.classList.contains("in") || !e.touches || e.touches.length !== 1) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        // 避开屏幕左右边缘 28px，不与荣耀 MagicOS / 安卓 / iOS 全面屏侧滑返回手势冲突（工单 #1366）
        if (startX < 28 || startX > window.innerWidth - 28) return;
        startT = Date.now();
        panelW = panel.offsetWidth || 320;
        dx = 0;
        tracking = true;
        lockedAxis = "";
      }, { passive: true });

      panel.addEventListener("touchmove", function (e) {
        if (!tracking || !e.touches || e.touches.length !== 1) return;
        var cx = e.touches[0].clientX - startX;
        var cy = e.touches[0].clientY - startY;
        if (!lockedAxis) {
          if (Math.abs(cx) < 8 && Math.abs(cy) < 8) return;
          lockedAxis = Math.abs(cx) > Math.abs(cy) ? "x" : "y";
        }
        if (lockedAxis !== "x") return;
        dx = cx < 0 ? cx : Math.min(16, cx * 0.16);
        panel.style.transition = "none";
        panel.style.transform = "translate3d(" + dx + "px,0,0)";
        if (mask && !isLite()) {
          mask.style.transition = "none";
          mask.style.opacity = String(Math.max(0, Math.min(1, 1 + dx / panelW)));
        }
      }, { passive: true });

      function endSwipe() {
        if (!tracking) return;
        var elapsed = Math.max(1, Date.now() - startT);
        var velocity = dx / elapsed;
        var shouldClose = lockedAxis === "x" && (dx < -72 || velocity < -0.45);
        resetSwipe();
        if (shouldClose) {
          var closeBtn = dw.querySelector(".dw-x");
          if (closeBtn) closeBtn.click();
        }
      }

      panel.addEventListener("touchend", endSwipe, { passive: true });
      panel.addEventListener("touchcancel", endSwipe, { passive: true });
    } catch (e) {}
  }

  // 智能 DOM 监听：仅在抽屉外部新增元素节点时响应（跳过每秒倒计时与抽屉宫格构建，零多余同步回流）
  var domObsTimer = 0;
  function hasAddedExternalElement(muts) {
    for (var i = 0; i < muts.length; i++) {
      var target = muts[i].target;
      if (target && target.closest && target.closest(".dw")) continue;
      var nodes = muts[i].addedNodes;
      for (var j = 0; j < nodes.length; j++) {
        var nd = nodes[j];
        if (nd && nd.nodeType === 1 && !(nd.classList && nd.classList.contains("dw"))) return true;
      }
    }
    return false;
  }

  var bodyObs = typeof MutationObserver === "function" ? new MutationObserver(function (muts) {
    if (!hasAddedExternalElement(muts)) return;
    scanOverlays();
    bindDrawerSwipe();
    if (root.classList.contains("dw-lock")) return;
    clearTimeout(domObsTimer);
    domObsTimer = setTimeout(syncAllSegs, 70);
  }) : null;

  function init() {
    onScroll();
    scanOverlays();
    bindDrawerSwipe();
    syncAllSegs();
    setTimeout(syncAllSegs, 450);
    if (bodyObs && document.body) {
      try { bodyObs.observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
