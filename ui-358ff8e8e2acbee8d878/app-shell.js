// App 壳页脚本（CSP 不允许内联脚本）。四层防失联寻址：自有域名池 → 链上防失联公告牌（AilgnsDomainBeacon）→ GitHub 兜底 → 离线交流群二维码
(function () {
  "use strict";
  var FALLBACK = ["ailgns.dev", "ailgnsotc.com", "ailgnsotc.net", "ailgnsotc.org", "ailgnsotc.cc", "ailgnsotc.xyz", "ailgns-data.pages.dev"];
  // 🛡️ 链上防失联公告牌（AilgnsDomainBeacon，仅站长钱包 0xEdb9… 可改，公开只读）：即使所有自有域名全被墙，通过公链公共节点也能拉回最新可用域名
  var BEACON = "0x88258ef74f372a65b64b0552046d2331623b105c";
  var BEACON_RPCS = ["https://rpc.anubispace.org", "https://rpc2.anubispace.org", "https://rpc3.anubispace.org", "https://rpc.ailgns.dev"];
  var RAW_URL = "https://raw.githubusercontent.com/yaoyederener/ailgns-data/main/domains.json";
  var HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]{2,63})+$/i;
  var WALLETS = [["OKX", "okx", function (u) { return "okx://wallet/dapp/url?dappUrl=" + encodeURIComponent(u); }], ["Bitget", "bitget", function (u) { return "bitkeep://bkconnect?action=dapp&url=" + encodeURIComponent(u); }], ["TokenPocket", "tokenpocket", function (u) { return "tpdapp://open?params=" + encodeURIComponent(JSON.stringify({ url: u })); }], ["imToken", "imtoken", function (u) { return "imtokenv2://navigate/DappView?url=" + encodeURIComponent(u); }], ["MetaMask", "metamask", function (u) { return "https://metamask.app.link/dapp/" + u.replace(/^https?:\/\//, ""); }], ["AC 钱包", "astracore", null]];
  // AC 钱包（AstraCore Wallet，工单 #555，2026-11-29）：它没有「带着网址打开 DApp」的跳转，点图标复制网址并提示三步粘贴打开
  var list = [], status = {}, best = "", timer = null, srcTag = "";
  function $(id) { return document.getElementById(id); }
  function toast(t) { var el = $("toast"); el.textContent = t; el.style.opacity = 1; setTimeout(function () { el.style.opacity = 0; }, 1600); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fetchT(url, ms, opts) {
    var ac = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { ac && ac.abort(); }, ms);
    var cfg = Object.assign({ cache: "no-store" }, opts || {});
    if (ac) cfg.signal = ac.signal;
    return fetch(url, cfg).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e; });
  }
  function cleanHost(s) {
    s = String(s || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    return HOST_RE.test(s) ? s : "";
  }
  // 解码 Solidity ABI string 返回值（纯 JS，零依赖）
  function decAbiStr(hex) {
    if (!hex || typeof hex !== "string" || hex.indexOf("0x") !== 0 || hex.length < 130) return "";
    try {
      var off = parseInt(hex.slice(2, 66), 16) * 2;
      if (isNaN(off) || 2 + off + 64 > hex.length) return "";
      var len = parseInt(hex.slice(2 + off, 2 + off + 64), 16);
      if (!len || len > 2048 || 2 + off + 64 + len * 2 > hex.length) return "";
      var body = hex.slice(2 + off + 64, 2 + off + 64 + len * 2);
      var bytes = new Uint8Array(len);
      for (var i = 0; i < len; i++) bytes[i] = parseInt(body.slice(i * 2, i * 2 + 2), 16);
      return typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8").decode(bytes) : decodeURIComponent(escape(String.fromCharCode.apply(null, bytes)));
    } catch (e) { return ""; }
  }
  function rpcCall(rpcUrl, data) {
    return fetchT(rpcUrl, 5000, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: BEACON, data: data }, "latest"] })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.result && j.result !== "0x") return j.result;
      throw new Error("empty");
    });
  }
  function mergeHosts(hosts, tag) {
    var seen = {}, next = [], changed = false;
    hosts.forEach(function (raw, idx) {
      var h = cleanHost(typeof raw === "string" ? raw : raw && raw.h);
      if (!h || seen[h]) return;
      seen[h] = 1;
      var old = list.filter(function (x) { return x.h === h; })[0];
      next.push({ h: h, main: idx === 0, tag: (raw && raw.tag) || (old && old.tag) || "" });
    });
    if (!next.length) return false;
    if (next.length !== list.length || next.some(function (x, i) { return !list[i] || list[i].h !== x.h; })) changed = true;
    if (changed) {
      list = next;
      if (tag) srcTag = tag;
      try { localStorage.setItem("doms", JSON.stringify(list)); } catch (e) {}
      paint();
      check();
    }
    return true;
  }
  function showNotice(txt) {
    var el = $("bcn");
    if (!el) return;
    txt = String(txt || "").trim();
    if (!txt) { el.hidden = true; return; }
    el.textContent = "📢 链上最新公告：" + txt;
    el.hidden = false;
  }
  // 🛡️ 第 2 层兜底：从链上公告牌（AilgnsDomainBeacon）并行读最新官方网址与紧急公告
  function pullBeacon() {
    var i = 0;
    function step() {
      if (i >= BEACON_RPCS.length) return Promise.resolve(false);
      var url = BEACON_RPCS[i++];
      return Promise.all([rpcCall(url, "0x440df4f4"), rpcCall(url, "0x9c94e6c6").catch(function () { return ""; })]).then(function (res) {
        var domStr = decAbiStr(res[0]), ntcStr = decAbiStr(res[1]);
        if (ntcStr) showNotice(ntcStr);
        var arr = domStr.split(/[\s,;，；]+/).map(cleanHost).filter(Boolean);
        if (!arr.length) return step();
        mergeHosts(arr, "🛡️ 已从链上公告牌同步");
        return true;
      }).catch(step);
    }
    return step();
  }
  // 🛟 第 3 层兜底：从 GitHub Raw 拉取 domains.json
  function pullRaw() {
    return fetchT(RAW_URL, 6000).then(function (r) { return r.json(); }).then(function (j) {
      var arr = (j && Array.isArray(j.list) && j.list) || (Array.isArray(j) && j) || [];
      return arr.length ? mergeHosts(arr, "🛟 已从备用源同步") : false;
    }).catch(function () { return false; });
  }
  var h = new Date().getHours(); $("hi").textContent = h < 5 ? "夜猫子" : h < 11 ? "早上好" : h < 14 ? "中午好" : h < 18 ? "下午好" : "晚上好";
  function load() {
    try { var c = JSON.parse(localStorage.getItem("doms") || "null"); if (c && c.length) list = c; } catch (e) {}
    if (!list.length) list = FALLBACK.map(function (x, i) { return { h: x, main: i === 0 }; });
    paint(); check(); walletsPaint();
    // 📈 装机统计：从桌面图标打开的，每天记一次「桌面打开」(a1)，这台手机第一次记「新装」(an)
    try {
      var sa = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone, today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
      var hit = function (e) { try { navigator.sendBeacon("/api/hit?e=" + e); } catch (x) {} };
      if (sa) { if (localStorage.getItem("st:a1") !== today) { localStorage.setItem("st:a1", today); hit("a1"); } if (!localStorage.getItem("st:app")) { localStorage.setItem("st:app", today); hit("an"); } }
    } catch (e) {}
    // 平时静默核对链上公告牌（站长链上发布新域名或紧急公告时，不用等老域名全挂也能提前同步进手机）
    pullBeacon();
    (function pull(i) {
      if (i >= list.length) {
        // 第 1 层全部自有域名都拉不到：触发链上公告牌 + GitHub Raw 兜底
        pullBeacon().then(function (ok) { if (!ok) return pullRaw(); });
        return;
      }
      fetchT("https://" + list[i].h + "/api/domains", 5000).then(function (r) { return r.json(); }).then(function (j) {
        if (j && j.list && j.list.length) mergeHosts(j.list, "");
      }).catch(function () { pull(i + 1); });
    })(0);
  }
  var ms = {}; // 每个网址实测耗时（毫秒）：按最快的排，大陆客户自动走 ailgnsotc.cc
  // 图片探活兜底：万一旧缓存 CSP 拦截了对未来新域名的 fetch，用 img-src https: 加载 favicon 照样能测通并计耗时
  function imgPing(host, timeoutMs) {
    return new Promise(function (resolve) {
      var img = new Image(), done = false, t0 = Date.now();
      var fin = function (ok) { if (done) return; done = true; clearTimeout(tm); resolve(ok ? Date.now() - t0 : -1); };
      var tm = setTimeout(function () { fin(false); }, timeoutMs || 5000);
      img.onload = function () { fin(true); };
      img.onerror = function () { fin(false); };
      img.src = "https://" + host + "/ui-358ff8e8e2acbee8d878/favicon.png?p=" + t0;
    });
  }
  function check() {
    list.forEach(function (d) {
      if (status[d.h] === "ok") return;
      status[d.h] = "wait"; paint();
      var t0 = Date.now();
      fetchT("https://" + d.h + "/api/domains", 6000).then(function (r) {
        if (r.ok) { status[d.h] = "ok"; ms[d.h] = Date.now() - t0; return; }
        throw new Error("http");
      }).catch(function () {
        return imgPing(d.h, 5000).then(function (dt) {
          if (dt >= 0) { status[d.h] = "ok"; ms[d.h] = dt; }
          else { status[d.h] = "bad"; ms[d.h] = 99999; }
        });
      }).then(function () { paint(); pick(); });
    });
  }
  function pick() {
    var oks = list.filter(function (d) { return status[d.h] === "ok"; }), st = $("st");
    if (!oks.length) { if (list.every(function (d) { return status[d.h] === "bad"; })) { st.className = "st bad"; st.lastElementChild.textContent = "网站都打不开，看下面群二维码"; } return; }
    // 谁最快用谁（相差不到 150 毫秒时主站优先，免得来回跳）
    var sorted = oks.slice().sort(function (a, b) { return (ms[a.h] || 99999) - (ms[b.h] || 99999); }), mainOk = oks.filter(function (d) { return d.main; })[0];
    best = (mainOk && (ms[mainOk.h] || 99999) - (ms[sorted[0].h] || 99999) < 150 ? mainOk : sorted[0]).h;
    st.className = "st ok"; st.lastElementChild.textContent = (srcTag ? srcTag + " · " : "") + best + " 可用" + (ms[best] && ms[best] < 99999 ? "（" + ms[best] + " 毫秒）" : "");
    $("full").href = "https://" + best + "/#/otc?full=1"; var es = $("enter-sub"); if (es) es.textContent = "现在能用：" + best; paint();
    walletsPaint();
    clearInterval(timer); var k = 0;
    timer = setInterval(function () { var rows = document.querySelectorAll(".dom.ok"); if (!rows.length) return; rows.forEach(function (r) { r.classList.remove("hot"); }); rows[k % rows.length].classList.add("hot"); k++; }, 1800);
  }
  function paint() {
    $("doms").innerHTML = list.map(function (d) {
      var s = status[d.h] || "wait", isBest = best && d.h === best;
      return '<div class="dom ' + s + (isBest ? " best" : "") + '"><i></i><span class="h">' + esc(d.h) + "</span>" + (isBest ? '<span class="tag">✅ 推荐</span>' : d.main ? '<span class="tag" style="color:#5a35d6;background:#efe9ff">主网址</span>' : "") + '<button type="button" data-cp="' + esc(d.h) + '">复制</button></div>';
    }).join("");
    $("doms").querySelectorAll("[data-cp]").forEach(function (b) { b.onclick = function (e) { e.preventDefault(); e.stopPropagation(); var u = "https://" + b.getAttribute("data-cp") + "/"; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { toast("已复制 " + u); }, function () { prompt("复制这个网址", u); }); }; });
  }
  function walletsPaint() {
    var url = "https://" + (best || list[0].h) + "/#/otc";
    var go = $("full"); if (go) go.href = "https://" + (best || list[0].h) + "/#/otc?full=1";
    $("wl").innerHTML = WALLETS.map(function (w, i) { return '<a href="' + (w[2] ? w[2](url) : "#") + '"' + (w[2] ? "" : ' data-cpw="' + i + '"') + '><img src="/ui-358ff8e8e2acbee8d878/icons/wallets/' + w[1] + '.png?v=1" alt=""><span>' + w[0] + "</span></a>"; }).join("");
    $("wl").querySelectorAll("[data-cpw]").forEach(function (a) {
      a.onclick = function (e) {
        e.preventDefault();
        var h = $("wlh"), n = esc(WALLETS[Number(a.getAttribute("data-cpw"))][0]);
        var say = function (ok) {
          h.innerHTML = (ok ? "✅ 网址已复制。" : "先长按复制这个网址：<b>" + esc(url) + "</b><br>") + n + "不能从这里直接跳进网页，请：① 打开 " + n + " App　② 进它的「浏览器」　③ 在顶部地址栏粘贴打开，就能连钱包交易。<br>打开后可以在 " + n + "里收藏本站，下次直接从那里进。";
          h.hidden = false;
        };
        (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { say(true); }, function () { say(false); });
      };
    });
  }
  $("ask").onsubmit = function (e) {
    e.preventDefault();
    var q = $("q").value.trim(), host = best || list[0].h;
    if (/工单后台|站长后台/.test(q.replace(/\s+/g, ""))) { location.href = "/?full=1#/feedback/admin"; return; }
    location.href = "https://" + host + "/?full=1&chat=" + encodeURIComponent(q || "你好") + "#/otc";
  };
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(function () {});
    navigator.serviceWorker.addEventListener("controllerchange", function () { try { if (sessionStorage.getItem("shell:rl")) return; sessionStorage.setItem("shell:rl", "1"); } catch (e) {} location.reload(); });
  }
  (function () {
    var cur = (document.querySelector('meta[name="shell-ver"]') || {}).content || "";
    fetchT("/app?chk=" + Date.now(), 8000).then(function (r) { return r.ok ? r.text() : ""; }).then(function (html) {
      var m = html.match(/name="shell-ver" content="(\d+)"/);
      if (m && cur && m[1] !== cur) { try { if (sessionStorage.getItem("shell:rl")) return; sessionStorage.setItem("shell:rl", "1"); } catch (e) {} location.reload(); }
    }).catch(function () {});
  })();
  load();
})();
