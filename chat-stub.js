// 💬 客服按钮超轻首屏占位壳（<1 KB gzip）：首页零阻塞先画左下角客服按钮与小耳朵，点击或呼出 A.chatOpen() 时按需秒加载完整 dist/chat.js（含 143 条 FAQ 与 AI 对话）
(function () {
  "use strict";
  function initStub() {
    if (document.getElementById("cb")) return;
    var w = document.createElement("div");
    w.innerHTML = '<div class="cb" id="cb" data-stub="1">' +
      '<button class="cb-fab" aria-label="在线客服"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.2 3.4c-.5.4-1.3 0-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" fill="currentColor"/><circle cx="9" cy="9.6" r="1.2" fill="#7027d9"/><circle cx="12" cy="9.6" r="1.2" fill="#7027d9"/><circle cx="15" cy="9.6" r="1.2" fill="#7027d9"/></svg><span>客服</span></button>' +
      '<button class="cb-hide" type="button" aria-label="收起客服按钮">×</button>' +
      '<button class="cb-tab" type="button" aria-label="展开客服按钮"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.2 3.4c-.5.4-1.3 0-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" fill="currentColor"/><circle cx="9" cy="9.6" r="1.2" fill="#7027d9"/><circle cx="12" cy="9.6" r="1.2" fill="#7027d9"/><circle cx="15" cy="9.6" r="1.2" fill="#7027d9"/></svg><span>客服</span></button>' +
      "</div>";
    var root = w.firstChild;
    document.body.appendChild(root);
    try { if (localStorage.getItem("cb:mini")) root.classList.add("mini"); } catch (e) {}
    var loading = false;
    function bootFull(openNow, q) {
      if (openNow) window._AIL_CHAT_OPEN = { open: true, q: q || "" };
      if (loading) return;
      loading = true;
      var lb = window.AIL && (window.AIL.useBundle || window.AIL.loadBundle);
      if (lb) {
        lb("chat").then(function () {
          // 若脚本未能替换占位壳（如异常中断），恢复 loading 允许用户重新点击加载
          if (document.querySelector('#cb[data-stub="1"]')) loading = false;
        }, function () { loading = false; });
      } else {
        loading = false;
      }
    }
    var fab = root.querySelector(".cb-fab");
    var hide = root.querySelector(".cb-hide");
    var tab = root.querySelector(".cb-tab");
    fab.onclick = function () { bootFull(true, ""); };
    hide.onclick = function (e) {
      e.stopPropagation();
      root.classList.add("mini");
      try { localStorage.setItem("cb:mini", "1"); } catch (x) {}
    };
    tab.onclick = function () {
      root.classList.remove("mini");
      try { localStorage.removeItem("cb:mini"); } catch (x) {}
      setTimeout(function () { if (!fab.getClientRects().length) bootFull(true, ""); }, 0);
    };
    if (window.AIL && !window.AIL.chatOpen) {
      window.AIL.chatOpen = function (q) { bootFull(true, q || ""); };
    }
    try {
      var cq = new URLSearchParams(location.search).get("chat");
      if (cq) bootFull(true, cq);
    } catch (e) {}
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initStub); else initStub();
})();
