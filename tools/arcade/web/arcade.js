// 每日开源小游戏页面脚本。只做三件事：点「开始玩」才载入游戏 iframe、重新载入 / 全屏按钮、记录入口 / 开始游玩 / 回访次数。
// 统计：沿用站内已有的自家计数接口 /api/hit（只记次数，不设 cookie、不记地址 / IP / 设备号）；游戏本身不接任何统计。
(function () {
  "use strict";
  var body = document.body, key = body.getAttribute("data-key") || "", src = body.getAttribute("data-src") || "";
  function dnt() { try { return navigator.doNotTrack === "1" || window.doNotTrack === "1"; } catch (e) { return false; } }
  function track(e) { if (dnt()) return; try { navigator.sendBeacon("/api/hit?e=" + e + "_" + key); } catch (x) { /* 统计失败不影响使用 */ } }
  function today() { return new Date().toISOString().slice(0, 10); }
  // 入口 + 新访客 / 回访：本机只存「这个页面上次是哪天来的」，同一天同一页只记一次
  try {
    if (key) {
      var seen = {}; try { seen = JSON.parse(localStorage.getItem("ax:seen") || "{}") || {}; } catch (e) { seen = {}; }
      var last = seen[key], d = today();
      if (last !== d) { track("axo"); track(last ? "axr" : "axn"); seen[key] = d; try { localStorage.setItem("ax:seen", JSON.stringify(seen)); } catch (e) { /* 记不住就按这次算 */ } }
    }
  } catch (e) { /* 忽略 */ }

  var stage = document.getElementById("ax-stage"), play = document.getElementById("ax-play"), reload = document.getElementById("ax-reload"), full = document.getElementById("ax-full");
  function mount() {
    if (!stage || !src) return;
    var old = stage.querySelector("iframe"); if (old) old.remove();
    var f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts allow-same-origin"); // 不给弹窗 / 跳转顶层 / 表单 / 对话框 / 下载
    f.setAttribute("referrerpolicy", "no-referrer"); f.setAttribute("allow", ""); f.setAttribute("title", document.title);
    f.src = src; stage.appendChild(f);
    var p = stage.querySelector(".poster"); if (p) p.style.display = "none";
  }
  if (play) play.addEventListener("click", function () { mount(); track("axp"); });
  if (reload) reload.addEventListener("click", function () { mount(); });
  if (full) full.addEventListener("click", function () { if (stage && stage.requestFullscreen) stage.requestFullscreen().catch(function () {}); /* 对宿主容器全屏，iframe 不开 fullscreen 权限 */ });
})();
