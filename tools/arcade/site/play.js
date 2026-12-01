/* 每日开源小游戏 · 页面脚本（本站自己的脚本，没有任何第三方）
   1 查「单款下架」开关：被下架就不加载游戏框  2 把游戏框的地址设上去  3 只记三件事：进入游戏页、开始游玩、回访（用本站已有的 /api/hit 计数，不带任何个人标识） */
(function () {
  "use strict";
  var d = document, root = d.documentElement, slug = root.getAttribute("data-slug") || "", tok = root.getAttribute("data-tok") || "", page = root.getAttribute("data-page") || "";
  function beacon(e) { try { if (navigator.doNotTrack === "1") return; navigator.sendBeacon("/api/hit?e=" + e); } catch (x) {} }
  var LS = null; try { LS = window.localStorage; } catch (x) {}
  function get(k) { try { return LS && LS.getItem(k); } catch (x) { return null; } }
  function put(k, v) { try { LS && LS.setItem(k, v); } catch (x) {} }
  var today = new Date().toISOString().slice(0, 10), first = get("ailgns_play_first"), isReturn = !!first && first < today;
  if (!first) put("ailgns_play_first", today);
  if (page === "list") { beacon("g_pl"); return; }
  if (page !== "game") return;
  var stage = d.getElementById("stage"), frame = d.getElementById("game");
  function gone(msg) { if (stage) stage.innerHTML = '<div class="gone">' + msg + "</div>"; }
  function boot() {
    if (!frame) return;
    frame.src = frame.getAttribute("data-src");
    beacon("g_pe" + tok); beacon(isReturn ? "g_pr" + tok : "g_pn" + tok);
    var started = false, origin = frame.getAttribute("data-origin");
    window.addEventListener("message", function (e) {
      if (e.origin !== "null" && e.origin !== origin) return; // 沙箱里的游戏来源是 "null"
      if (e.source !== frame.contentWindow) return;
      var m = e.data; if (!m || m.ailgnsArcade !== 1 || m.event !== "start" || m.slug !== slug || started) return;
      started = true; beacon("g_ps" + tok);
    });
  }
  fetch("/play/control.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (c) {
    if (c && c.disabled && c.disabled[slug]) return gone("这款游戏已下架。<br><a href=\"/play/\">回到小游戏列表</a>");
    boot();
  });
})();
