// AiLGNS 数据站：只读 Anubis 链上合约和 Awake Helix 官方公开接口
(function () {
  "use strict";

  // 🛡 域名自检（站长 2026-11-25：「骗子拿我的网站骗人」→ 先做这条）：整套代码被人原样搬到别的网址上运行时，整页盖一个红色警告，并悄悄把那个网址报回本站。
  //   拦不住肯花时间删掉这段的人，只防「原样搬走」的。自己的 6 个域名、Pages 预览地址、本机开发地址放行。出任何错都不影响页面。
  try {
    (function () {
      var h = String(location.hostname || "").toLowerCase().replace(/\.+$/, ""); // 2026-11-26：有的浏览器把网址写成 ailgns.dev.（末尾多一个点，是合法写法），以前被当成仿冒站弹红色警告；比对前先去掉末尾的点
      var mine = /^(.+\.)?(ailgns\.dev|ailgnsotc\.(com|net|org|cc|xyz)|ailgns-data\.pages\.dev)$/.test(h);
      var local = h === "" || h === "localhost" || h === "127.0.0.1" || h === "[::1]" || /\.(localhost|test)$/.test(h); // 2026-12-26 已退掉旧香港小机 140.235.99.27，不再对其免检
      if (mine || local) return;
      try { var b = JSON.stringify({ p: "host-check", m: "仿冒域名：" + location.protocol + "//" + location.host, ua: navigator.userAgent, v: "" }); if (!(navigator.sendBeacon && navigator.sendBeacon("https://ailgns.dev/api/err", b))) fetch("https://ailgns.dev/api/err", { method: "POST", body: b, mode: "no-cors", keepalive: true }).catch(function () {}); } catch (e) {}
      var show = function () {
        try {
          if (document.getElementById("ail-fake-host")) return;
          var d = document.createElement("div"); d.id = "ail-fake-host";
          d.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;background:#fff5f5;color:#7f1d1d;display:flex;align-items:center;justify-content:center;padding:24px;font:16px/1.7 -apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;overflow:auto";
          var box = document.createElement("div"); box.style.cssText = "max-width:420px;text-align:center";
          var add = function (tag, text, css) { var e = document.createElement(tag); e.textContent = text; if (css) e.style.cssText = css; box.appendChild(e); return e; };
          add("div", "⚠️", "font-size:56px;line-height:1.2");
          add("h1", "这不是 AiLGNS OTC 官方网站", "font-size:22px;margin:10px 0;color:#b91c1c");
          add("p", "你现在打开的网址是 " + h + "，它不是官方网址。请不要在这里连接钱包、授权或付款。", "margin:8px 0;word-break:break-all");
          add("p", "官方网址只有：ailgns.dev", "margin:8px 0;font-weight:700");
          var a = add("a", "去官方网站 ailgns.dev", "display:inline-block;margin:14px 0 10px;padding:12px 22px;border-radius:999px;background:#7c3aed;color:#fff;font-weight:700;text-decoration:none"); a.href = "https://ailgns.dev/"; a.rel = "noopener";
          add("p", "This is NOT the official AiLGNS OTC site. Do not connect your wallet, approve or pay here. Official site: ailgns.dev", "margin:8px 0;font-size:13px;color:#991b1b");
          d.appendChild(box); (document.body || document.documentElement).appendChild(d);
        } catch (e) {}
      };
      if (document.body) show(); else document.addEventListener("DOMContentLoaded", show);
      setInterval(show, 3000); // 被别的脚本删掉了就再盖回来
    })();
  } catch (e) {}

  // 苹果 Safari 不认 user-scalable=no：仅在 iOS 拦住双指缩放和双击放大；
  // 安卓/鸿蒙/手机钱包 WebView 靠 CSS touch-action: manipulation 原生防双击缩放，绝不在 document 挂全局非 passive touchmove/touchend 阻塞合成器或误吞 300ms 内的快速点击（工单 #1366）
  var isIOSUa = /iPhone|iPad|iPod/i.test(navigator.userAgent || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  document.addEventListener("gesturestart", function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener("gesturechange", function (e) { e.preventDefault(); }, { passive: false });
  if (isIOSUa) {
    document.addEventListener("touchmove", function (e) { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
    var lastTap = 0;
    document.addEventListener("touchend", function (e) {
      var now = Date.now();
      var el = e.target && (e.target.nodeType === 1 ? e.target : e.target.parentElement);
      if (now - lastTap < 300 && !(el && el.closest && el.closest("input, textarea, select, a, button, label, [role='button'], .dg-i"))) e.preventDefault();
      lastTap = now;
    }, { passive: false });
  }

  var API = "https://awakehelix.io/api/v1";
  // 历史数据走本站的 /api/flows（Cloudflare 边缘缓存），国内不用直连 GitHub；失败时再直连
  var FLOWS_URL = "/api/flows";
  var FLOWS_FALLBACK = "https://raw.githubusercontent.com/yaoyederener/monita/main/data/ailgns_flows.json";
  var NODE_RPC = "https://rpc.ailgns.dev"; // 本站自建节点：严格排在最后仅作备用兜底（站长 2026-12-21 铁律）
  // 默认优先使用 Anubis 官方高速节点（rpc / rpc4 / rpc2 / rpc3），移除已停用的旧香港反代，本站自建节点严格排最后仅作备用兜底
  var RPCS = ["https://rpc.anubispace.org", "https://rpc4.anubispace.org", "https://rpc2.anubispace.org", "https://rpc3.anubispace.org", NODE_RPC];
  var EXPLORER = "#/scan"; // 全站只用本站账本，不跳官方浏览器（站长 2026-11-05 定）
  var C = {
    PAIR: "0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0", // token0 = AILGNS, token1 = DAI
    DAI: "0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14",
    AILGNS: "0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB",
    RESERVE: "0x27Cb55eE75E777fF972B74B6E68782D12Bd4ec46",
    COMMUNITY: "0xc9f9a8a2dBf8188AD6610e0239105CAbE67c4993"
  };
  var WATCH_KEY = "ailgns-watch-v1";

  var app = document.getElementById("app");
  var tip = document.createElement("div");
  tip.className = "tip";
  document.body.appendChild(tip);
  var renderId = 0;

  // ---------- 格式化 ----------
  function n(v) { return typeof v === "number" ? v : parseFloat(v || 0); }
  function fmt(v, d) { return n(v).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function wan(v) {
    v = n(v);
    var a = Math.abs(v);
    if (a >= 1e8) return (v / 1e8).toFixed(2) + " 亿";
    if (a >= 1e4) return (v / 1e4).toFixed(a >= 1e6 ? 0 : 1).replace(/\.0$/, "") + " 万";
    return fmt(v, a < 10 ? 2 : 0);
  }
  function signed(v, f) { v = n(v); return (v > 0 ? "+" : v < 0 ? "−" : "") + (f || wan)(Math.abs(v)); }
  function cls(v) { return n(v) > 0 ? "up" : n(v) < 0 ? "down" : ""; }
  // 短地址顺便记下对应的完整地址：scan.js 全站把短地址换成 .ailgns / .lgns 域名时要用
  var SHORTS = {};
  function short(a) { var s = a.slice(0, 6) + "…" + a.slice(-4); if (isAddr(a)) SHORTS[s] = a.toLowerCase(); return s; }
  function isAddr(a) { return /^0x[0-9a-fA-F]{40}$/.test(a || ""); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lv(level) { return level ? '<span class="lv p' + level + '">P' + level + "</span>" : '<span class="lv">—</span>'; }
  function addrLink(a, route) {
    // 会员功能只能查会员地址：别人的地址只显示，不能点进去查
    var own = window.AIL && window.AIL.ownOnly;
    if (own && route && route !== "wallet" && a.toLowerCase() !== own) return '<span class="mono" title="' + a + '">' + short(a) + "</span>";
    return '<a class="mono" href="#/' + (route || "wallet") + "/" + a.toLowerCase() + '" title="' + a + '">' + short(a) + "</a>";
  }
  // 算力折算成真实入金：算力 ÷ 2.5 = 入金 DAI
  var POWER_PER_DAI = 2.5;
  function toDai(power) { return Number(power || 0) / POWER_PER_DAI; }
  function timeBJ(d) {
    return new Date(d).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  }

  // ---------- 数据 ----------
  function getJSON(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }
  function api(path) { return getJSON(API + path); }

  function rpc(method, params, i) {
    i = i || 0;
    // 一个节点 8 秒没回应就换下一个（以前没有超时，节点卡住时会一直等，钱包迟迟弹不出来）
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null, timer = ctl && setTimeout(function () { ctl.abort(); }, 8000);
    return fetch(RPCS[i % RPCS.length], {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params }),
      signal: ctl ? ctl.signal : undefined
    }).then(function (r) { clearTimeout(timer); return r.json(); }).then(function (j) {
      if (j.error) { var er = new Error(j.error.message); er.data = j.error.data; er.code = j.error.code; throw er; } // data = 合约退回的原始报错（账本翻失败原因要用）
      return j.result;
    }).catch(function (e) {
      if (e && e.code === 3) throw e; // 合约明确拒绝（execution reverted）：换节点结果也一样，别再挨个问一遍
      if (i < RPCS.length - 1) return rpc(method, params, i + 1);
      throw e;
    });
  }
  function call(to, data) { return rpc("eth_call", [{ to: to, data: data }, "latest"]); }
  // 一次请求读多条（站长 2026-11-11 提速）：全站查名字用，几百次读链合成几次请求。整批读不到就换下一个节点；单条出错的位置给 null
  function rpcMany(list, i) {
    i = i || 0;
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null, timer = ctl && setTimeout(function () { ctl.abort(); }, 8000);
    return fetch(RPCS[i % RPCS.length], {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(list.map(function (x, k) { return { jsonrpc: "2.0", id: k, method: x[0], params: x[1] }; })),
      signal: ctl ? ctl.signal : undefined
    }).then(function (r) { clearTimeout(timer); return r.json(); }).then(function (j) {
      if (!Array.isArray(j) || j.length !== list.length) throw new Error("batch");
      var out = list.map(function () { return null; });
      j.forEach(function (x) { if (x && !x.error && x.id >= 0 && x.id < out.length) out[x.id] = x.result; });
      return out;
    }).catch(function (e) {
      if (i < RPCS.length - 1) return rpcMany(list, i + 1);
      throw e;
    });
  }
  // 攒批读：30 毫秒内的读链请求合成一批（每批最多 100 条）。整批读不到、或其中某条出错，那几条退回老办法逐条读（会自动换节点）
  var bq = [], bt = 0;
  function brpc(method, params) {
    return new Promise(function (ok, no) { bq.push([method, params, ok, no]); if (!bt) bt = setTimeout(bflush, 30); });
  }
  function bflush() {
    bt = 0; var all = bq; bq = [];
    for (var i = 0; i < all.length; i += 100) (function (part) {
      if (part.length === 1) { rpc(part[0][0], part[0][1]).then(part[0][2], part[0][3]); return; }
      rpcMany(part).then(function (rs) {
        part.forEach(function (x, k) { if (rs[k] == null) rpc(x[0], x[1]).then(x[2], x[3]); else x[2](rs[k]); });
      }, function () { part.forEach(function (x) { rpc(x[0], x[1]).then(x[2], x[3]); }); });
    })(all.slice(i, i + 100));
  }
  function bcall(to, data) { return brpc("eth_call", [{ to: to, data: data }, "latest"]); }
  function pad(a) { return a.toLowerCase().replace("0x", "").padStart(64, "0"); }
  function word(hex, i) { return BigInt("0x" + (hex.slice(2 + i * 64, 2 + (i + 1) * 64) || "0")); }
  function units(b) { return Number(b / 10n ** 12n) / 1e6; }
  function balanceOf(token, who) { return call(token, "0x70a08231" + pad(who)).then(function (h) { return units(word(h, 0)); }); }
  function reserves() {
    return call(C.PAIR, "0x0902f1ac").then(function (h) { return { ail: units(word(h, 0)), dai: units(word(h, 1)) }; });
  }
  // 社区合约 referrals(address, offset, limit) → (总数, 直推地址[])
  function referrals(addr, offset, limit) {
    var data = "0xc01b35a1" + pad(addr) + offset.toString(16).padStart(64, "0") + limit.toString(16).padStart(64, "0");
    return call(C.COMMUNITY, data).then(function (h) {
      var total = Number(word(h, 0)), len = Number(word(h, 2)), out = [];
      for (var i = 0; i < len; i++) out.push("0x" + h.slice(2 + (3 + i) * 64 + 24, 2 + (4 + i) * 64));
      return { total: total, list: out };
    });
  }
  // limit 不能超过剩余数量，否则合约 revert，所以先读总数再分页
  function allReferrals(addr, cap) {
    return referrals(addr, 0, 0).then(function (first) {
      var total = first.total, want = Math.min(total, cap), pages = [];
      for (var off = 0; off < want; off += 50) pages.push(referrals(addr, off, Math.min(50, want - off)));
      return Promise.all(pages).then(function (ps) {
        return { total: total, list: [].concat.apply([], ps.map(function (p) { return p.list; })) };
      });
    });
  }

  // 并发受限地依次处理
  function pool(items, size, fn, onEach) {
    var i = 0, out = new Array(items.length);
    function next() {
      if (i >= items.length) return Promise.resolve();
      var k = i++;
      return fn(items[k]).then(function (r) { out[k] = r; }, function () { out[k] = null; }).then(function () {
        if (onEach) onEach(k, out[k]);
        return next();
      });
    }
    var workers = [];
    for (var w = 0; w < Math.min(size, items.length); w++) workers.push(next());
    return Promise.all(workers).then(function () { return out; });
  }

  // ---------- 关注列表（只存在本浏览器） ----------
  function watchList() { try { return JSON.parse(localStorage.getItem(WATCH_KEY)) || []; } catch (e) { return []; } }
  function setWatch(list) { try { localStorage.setItem(WATCH_KEY, JSON.stringify(list)); } catch (e) { /* 隐私模式下不保存 */ } }
  function toggleWatch(a) {
    a = a.toLowerCase();
    var l = watchList(), i = l.indexOf(a);
    if (i >= 0) l.splice(i, 1); else l.unshift(a);
    setWatch(l.slice(0, 20));
  }

  // ---------- 图表 ----------
  function bindTip(svg) {
    svg.addEventListener("mousemove", function (e) {
      var t = e.target.closest("[data-tip]");
      if (!t) { tip.style.display = "none"; return; }
      tip.innerHTML = t.getAttribute("data-tip");
      tip.style.display = "block";
      var x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
      tip.style.left = x + "px";
      tip.style.top = (e.clientY + 14) + "px";
    });
    svg.addEventListener("mouseleave", function () { tip.style.display = "none"; });
  }

  // 每日买入（向上）、卖出（向下）柱子，金点 = 池子净流入/流出
  function flowChart(days) {
    var W = 900, H = 260, L = 52, R = 10, T = 14, B = 26;
    var max = 1;
    days.forEach(function (d) { max = Math.max(max, d.buy_dai, d.sell_dai, Math.abs(d.net)); });
    var mid = T + (H - T - B) / 2, half = (H - T - B) / 2;
    var bw = (W - L - R) / days.length;
    var y = function (v) { return mid - v / max * half; };
    var s = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="每日买卖金额">';
    [1, .5, 0, -.5, -1].forEach(function (f) {
      var yy = mid - f * half;
      s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="#e7e4ef"' + (f === 0 ? "" : ' stroke-dasharray="3 4"') + "/>";
      s += '<text x="' + (L - 6) + '" y="' + (yy + 4) + '" text-anchor="end">' + (f === 0 ? "0" : (f < 0 ? "−" : "") + wan(Math.abs(f) * max).replace(" ", "")) + "</text>";
    });
    var pts = [];
    days.forEach(function (d, i) {
      var x = L + i * bw, w = Math.max(2, bw * .64), cx = x + bw / 2;
      var t = "<b>" + d.date + (d.final ? "" : "（今天）") + "</b><br>买入 " + fmt(d.buy_dai) + " DAI · " + fmt(d.buy_n) + " 笔<br>卖出 " +
        fmt(d.sell_dai) + " DAI · " + fmt(d.sell_n) + ' 笔<br>池子 <span class="' + cls(d.net) + '">' + signed(d.net, fmt) + " DAI</span>";
      s += '<g data-tip="' + esc(t) + '"><rect x="' + x + '" y="' + T + '" width="' + bw + '" height="' + (H - T - B) + '" fill="transparent"/>';
      s += '<rect x="' + (cx - w / 2) + '" y="' + y(d.buy_dai) + '" width="' + w + '" height="' + (mid - y(d.buy_dai)) + '" rx="2" fill="#16a34a" opacity="' + (d.final ? .85 : .5) + '"/>';
      s += '<rect x="' + (cx - w / 2) + '" y="' + mid + '" width="' + w + '" height="' + (y(-d.sell_dai) - mid) + '" rx="2" fill="#ef4444" opacity="' + (d.final ? .85 : .5) + '"/></g>';
      pts.push(cx + "," + y(d.net));
      if (i % Math.ceil(days.length / 8) === 0 || i === days.length - 1)
        s += '<text x="' + cx + '" y="' + (H - 8) + '" text-anchor="middle">' + d.date.slice(5).replace("-", "/") + "</text>";
    });
    s += '<polyline points="' + pts.join(" ") + '" fill="none" stroke="#7027d9" stroke-width="1.5" pointer-events="none"/>';
    pts.forEach(function (p) { var q = p.split(","); s += '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="2.6" fill="#7027d9" pointer-events="none"/>'; });
    return s + "</svg>";
  }

  // 主池 DAI 储备走势
  function lineChart(days, key, label) {
    var W = 900, H = 200, L = 52, R = 10, T = 12, B = 26;
    var vals = days.map(function (d) { return d[key]; });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (hi === lo) { hi += 1; lo -= 1; }
    var padv = (hi - lo) * .1; lo -= padv; hi += padv;
    var bw = (W - L - R) / days.length;
    var y = function (v) { return T + (hi - v) / (hi - lo) * (H - T - B); };
    var s = '<svg class="chart" style="height:200px" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="' + label + '">';
    [0, .5, 1].forEach(function (f) {
      var v = lo + (hi - lo) * f, yy = y(v);
      s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="#e7e4ef" stroke-dasharray="3 4"/>';
      s += '<text x="' + (L - 6) + '" y="' + (yy + 4) + '" text-anchor="end">' + wan(v).replace(" ", "") + "</text>";
    });
    var pts = days.map(function (d, i) { return (L + i * bw + bw / 2) + "," + y(d[key]); });
    s += '<polygon points="' + (L + bw / 2) + "," + (H - B) + " " + pts.join(" ") + " " + (L + (days.length - .5) * bw) + "," + (H - B) + '" fill="rgba(112,39,217,.10)"/>';
    s += '<polyline points="' + pts.join(" ") + '" fill="none" stroke="#7027d9" stroke-width="2"/>';
    days.forEach(function (d, i) {
      var cx = L + i * bw + bw / 2;
      s += '<rect data-tip="' + esc("<b>" + d.date + "</b><br>" + label + " " + fmt(d[key], key === "price_end" ? 2 : 0)) + '" x="' + (L + i * bw) + '" y="' + T + '" width="' + bw + '" height="' + (H - T - B) + '" fill="transparent"/>';
      if (i % Math.ceil(days.length / 8) === 0 || i === days.length - 1)
        s += '<text x="' + cx + '" y="' + (H - 8) + '" text-anchor="middle">' + d.date.slice(5).replace("-", "/") + "</text>";
    });
    return s + "</svg>";
  }

  // 大总结：今天是净流入还是净流出，再看近 7 天、30 天
  function verdict(days, updated) {
    var today = days[days.length - 1];
    var last7 = days.slice(-7), last30 = days.slice(-30);
    var sum = function (l) { return l.reduce(function (t, d) { return t + d.net; }, 0); };
    var net7 = sum(last7), net30 = sum(last30);
    var inDays = last7.filter(function (d) { return d.net > 0; }).length;
    var up = today.net >= 0;
    var trend = inDays >= 5 ? "资金持续流入" : inDays <= 2 ? "资金持续流出" : "资金进出拉锯";
    var arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (up ? "M12 4l8 9h-5v7H9v-7H4z" : "M12 20l8-9h-5V4H9v7H4z") + '" fill="currentColor"/></svg>';
    var mini = function (label, v, note) {
      return '<div class="vd-mini"><span>' + label + '</span><b class="' + cls(v) + '">' + signed(v) + ' <small>DAI</small></b><em class="' + cls(v) + '">' + (v >= 0 ? "净流入" : "净流出") + "</em>" + (note ? "<i>" + note + "</i>" : "") + "</div>";
    };
    return '<section class="verdict ' + (up ? "in" : "out") + '">' +
      '<div class="vd-main"><div class="vd-icon">' + arrow + '</div><div>' +
      '<div class="vd-label">今天 AiLGNS/DAI 主池</div>' +
      '<div class="vd-word">' + (up ? "净流入" : "净流出") + '</div>' +
      '<div class="vd-amt num">' + signed(today.net) + ' <small>DAI</small></div>' +
      '<div class="vd-sub">买单 <b class="up">' + wan(today.buy_dai) + '</b> · 卖单 <b class="down">' + wan(today.sell_dai) + "</b> · 截至 " + timeBJ(updated) + "</div></div></div>" +
      '<div class="vd-side"><div class="vd-trend"><b>' + trend + '</b><span>近 7 天有 ' + inDays + " 天净流入</span>" +
      '<div class="vd-dots">' + last7.map(function (d) { return '<i class="' + (d.net >= 0 ? "in" : "out") + '" title="' + d.date + " " + signed(d.net, fmt) + ' DAI"></i>'; }).join("") + "</div></div>" +
      mini("近 7 天合计", net7) + mini("近 30 天合计", net30) + "</div></section>";
  }

  // ---------- 页面：资金流向 ----------
  // 先用上次的数据马上画出来，再分头去取新数据，哪个先回来先更新哪个
  var FLOWS_CACHE = "ailgns-flows-cache-v1";
  function renderFlows(id) {
    var st = {}, pending = { flows: true };
    try { st = JSON.parse(localStorage.getItem(FLOWS_CACHE)) || {}; } catch (e) { st = {}; }
    var queued = false;
    function draw() {
      queued = false;
      if (id !== renderId) return;
      var flows = st.flows, res = st.res, reserveDai = st.reserveDai, power = st.power, overview = st.overview;
      var days = flows ? flows.days.map(function (d) { return Object.assign({ net: d.pool_dai_end - d.pool_dai_start }, d); }) : [];
      var today = days.length ? days[days.length - 1] : null;
      var yday = days.length > 1 ? days[days.length - 2] : null;
      var price = res ? res.dai / res.ail : null;
      var html = '<h1>资金流向</h1><p class="sub sub-x">AiLGNS/DAI 主池每天的买卖和净流入（北京时间）</p>';

      if (today) html += verdict(days, flows.updated);
      html += '<div class="kpis">';
      if (today) {
        html += '<div class="kpi"><div class="k">今天买单</div><div class="v num up">' + wan(today.buy_dai) + '<small>DAI</small></div><div class="d">' + fmt(today.buy_n) + " 笔 · 最大单笔 " + wan(today.buy_max) + "</div></div>";
        html += '<div class="kpi"><div class="k">今天卖单</div><div class="v num down">' + wan(today.sell_dai) + '<small>DAI</small></div><div class="d">' + fmt(today.sell_n) + " 笔 · 最大单笔 " + wan(today.sell_max) + "</div></div>";
      }
      if (price != null) {
        var chg = yday ? (price / yday.price_end - 1) * 100 : null;
        html += '<div class="kpi"><div class="k">AiLGNS 现价（主池实时）</div><div class="v num">' + fmt(price, 2) + "<small>DAI</small></div>" +
          (chg != null ? '<div class="d">较昨日收盘 <span class="' + cls(chg) + '">' + (chg >= 0 ? "+" : "") + chg.toFixed(2) + "%</span></div>" : "") + "</div>";
        html += '<div class="kpi"><div class="k">主池 DAI 储备（实时）</div><div class="v num">' + wan(res.dai) + '<small>DAI</small></div><div class="d">' + fmt(res.ail, 2) + " AiLGNS</div></div>";
      }
      if (reserveDai != null) html += '<div class="kpi"><div class="k">协议储备（实时）</div><div class="v num">' + wan(reserveDai) + '<small>DAI</small></div><div class="d">买算力的 DAI 都进这里</div></div>';
      if (power) html += '<div class="kpi"><div class="k">全网有效算力</div><div class="v num">' + wan(power.totalActivePower) + '</div><div class="d">' + fmt(power.participants) + " 个地址 · 今天新增 " + wan(power.today.newPower) + "</div></div>";
      if (overview && overview.latest) html += '<div class="kpi"><div class="k">24 小时新用户</div><div class="v num">' + fmt(overview.latest.new_users_24h) + '</div><div class="d">24 小时成交 ' + wan(overview.latest.volume_24h_usd) + " DAI</div></div>";
      html += "</div>";

      if (days.length) {
        var recent = days.slice(-30);
        var sumNet = recent.reduce(function (a, d) { return a + d.net; }, 0);
        html += '<section class="card"><div class="card-head"><h2>每日买卖</h2><div class="legend"><span><i style="background:#16a34a"></i>买入</span><span><i style="background:#ef4444"></i>卖出</span><span><i style="background:#7027d9"></i>池子净流入/流出</span></div></div>' +
          flowChart(recent) + '<p class="note">近 ' + recent.length + ' 天池子合计 <b class="' + cls(sumNet) + '">' + signed(sumNet) + " DAI</b>。今天的柱子颜色较浅，表示还没收盘。</p></section>";
        html += '<section class="card"><div class="card-head"><h2>主池 DAI 储备</h2><span class="muted">每天收盘时</span></div>' + lineChart(recent, "pool_dai_end", "主池 DAI") + "</section>";

        html += '<section class="card"><div class="card-head"><h2>每日明细</h2><span class="muted">池子变化 = 买卖差额 + 添加/撤出流动性</span></div><div class="tbl-wrap"><table><thead><tr>' +
          "<th>日期</th><th>买单</th><th>买入 DAI</th><th>卖单</th><th>卖出 DAI</th><th>池子净流入/流出</th><th>收盘价</th></tr></thead><tbody>";
        days.slice().reverse().forEach(function (d) {
          html += "<tr><td>" + d.date + (d.final ? "" : ' <span class="muted">今天</span>') + "</td><td>" + fmt(d.buy_n) + '</td><td class="up">' + fmt(d.buy_dai) + "</td><td>" + fmt(d.sell_n) +
            '</td><td class="down">' + fmt(d.sell_dai) + '</td><td class="' + cls(d.net) + '"><b>' + signed(d.net, fmt) + "</b></td><td>" + fmt(d.price_end, 2) + "</td></tr>";
        });
        html += "</tbody></table></div></section>";
      } else {
        html += pending.flows ? '<div class="loading">正在读取历史数据…</div>' : '<div class="card err">历史数据暂时读不到，稍后刷新再试。</div>';
      }
      app.innerHTML = html;
      app.querySelectorAll("svg.chart").forEach(bindTip);
    }
    function redraw() { if (!queued) { queued = true; setTimeout(draw, 30); } }
    function load(key, p) {
      pending[key] = true;
      p.then(function (v) {
        if (v == null) return;
        st[key] = v;
        try { localStorage.setItem(FLOWS_CACHE, JSON.stringify(st)); } catch (e) { /* 存不下就算了 */ }
      }, function () {}).then(function () { pending[key] = false; redraw(); });
    }
    draw();
    load("flows", getJSON(FLOWS_URL).catch(function () { return getJSON(FLOWS_FALLBACK); }));
    load("res", reserves());
    load("reserveDai", balanceOf(C.DAI, C.RESERVE));
    load("power", api("/power"));
    load("overview", api("/overview"));
  }

  // ---------- 页面：钱包快查 ----------
  function searchBox(route, value) {
    var chips = watchList().map(function (a) {
      return '<span class="chip"><a href="#/' + route + "/" + a + '" class="mono">' + short(a) + '</a><span class="x" data-unwatch="' + a + '" title="取消关注">✕</span></span>';
    }).join("");
    return '<form class="search" data-route="' + route + '"><input name="a" placeholder="粘贴钱包地址 0x…" autocomplete="off" spellcheck="false" value="' + esc(/^0x[0-9a-fA-F]{40}$/.test(value) && window.AIL.addrOK && !window.AIL.addrOK(value) ? "" : (value || "")) + '"><button>查询</button></form>' /* 🛡 防转错：别人的完整地址不预填 */ +
      (chips ? '<div class="chips"><span class="muted" style="font-size:12px">关注：</span>' + chips + "</div>" : "");
  }

  function renderWallet(id, addr) {
    var head = '<h1>钱包快查</h1><p class="sub sub-x">输入地址查等级、算力、团队、每日奖励和余额，不用连钱包。</p>';
    if (!addr) {
      var kit = window.AIL.otcKit, acc = (kit && kit.account && kit.account()) || "";
      if (acc) { location.replace("#/wallet/" + acc); return; } // 连过钱包：自动查自己的地址
      app.innerHTML = head + searchBox("wallet") + '<div class="empty">输入一个钱包地址开始查询</div>';
      if (kit && kit.silentAccount) kit.silentAccount().then(function () { var a2 = kit.account(); if (a2 && id === renderId && location.hash.replace(/^#\/?/, "") === "wallet") location.replace("#/wallet/" + a2); }).catch(function () {}); // 没先开过 OTC 页：静默问一次钱包
      return;
    }
    app.innerHTML = head + searchBox("wallet", addr) + '<div class="loading">正在查询…</div>';
    Promise.all([
      api("/level/" + addr).catch(function () { return null; }),
      api("/community/" + addr).catch(function () { return null; }),
      api("/power/" + addr + "?limit=50").catch(function () { return null; }),
      balanceOf(C.DAI, addr).catch(function () { return null; }),
      balanceOf(C.AILGNS, addr).catch(function () { return null; })
    ]).then(function (r) {
      if (id !== renderId) return;
      var lvl = r[0], com = r[1], pw = r[2], dai = r[3], ail = r[4];
      var watched = watchList().indexOf(addr) >= 0;
      var html = head + searchBox("wallet", addr);
      html += '<div class="card-head"><div class="mono" style="overflow-wrap:anywhere">' + addr + ' <a href="' + EXPLORER + "/address/" + addr + '" target="_blank" rel="noopener">浏览器 ↗</a></div>' +
        '<div style="display:flex;gap:8px"><button class="ghost" data-watch="' + addr + '" style="padding:8px 14px">' + (watched ? "★ 已关注" : "☆ 关注") + '</button><a class="btn" style="padding:8px 14px" href="#/team/' + addr + '">看团队 →</a></div></div>';

      html += '<div class="kpis">';
      html += '<div class="kpi hero"><div class="k">官方等级</div><div class="v">' + (lvl && lvl.level ? "P" + lvl.level : "无等级") + '</div><div class="d">' + (lvl ? "官方第 " + lvl.day + " 天评估" : "暂无评估") + "</div></div>";
      if (pw && pw.summary) html += '<div class="kpi"><div class="k">生效算力</div><div class="v num">' + wan(pw.summary.activePower) + '</div><div class="d">投入 ' + wan(pw.summary.totalDai) + " DAI · " + pw.summary.records + " 笔</div></div>";
      if (lvl) html += '<div class="kpi"><div class="k">ve 锁仓价值</div><div class="v num">' + wan(lvl.veUsd) + '<small>DAI</small></div><div class="d">个人业绩 ' + wan(lvl.selfPower) + "</div></div>";
      if (com) html += '<div class="kpi"><div class="k">团队</div><div class="v num">' + fmt(com.team) + '<small>个地址</small></div><div class="d">直推 ' + fmt(com.direct) + " · 团队入金 " + wan(toDai(com.teamActivePower)) + " DAI</div></div>";
      html += '<div class="kpi"><div class="k">钱包余额</div><div class="v num">' + (dai != null ? wan(dai) : "—") + '<small>DAI</small></div><div class="d">' + (ail != null ? fmt(ail, 4) : "—") + " AiLGNS</div></div>";
      html += "</div>";

      html += '<div class="grid2">';
      if (lvl) html += zonesCard(lvl);
      if (com) {
        html += '<section class="card"><div class="card-head"><h2>推荐关系</h2></div><dl class="dl">' +
          "<dt>推荐人</dt><dd>" + (com.referrer && isAddr(com.referrer) && !/^0x0+1?$/.test(com.referrer) ? addrLink(com.referrer) + '　<a href="#/upline/' + addr + '">查所有上级 →</a> <span class="vip-mini">高级</span>' : "—") + "</dd>" +
          "<dt>绑定时间</dt><dd>" + (com.boundAt ? timeBJ(com.boundAt) : "—") + "</dd>" +
          "<dt>所在层级</dt><dd>第 " + fmt(com.level) + " 层</dd>" +
          "<dt>直推地址数</dt><dd>" + fmt(com.direct) + "</dd>" +
          "<dt>团队地址数</dt><dd>" + fmt(com.team) + "</dd>" +
          "<dt>团队入金</dt><dd>" + fmt(toDai(com.teamActivePower)) + " DAI <span class=\"muted\">（团队算力 ÷ 2.5）</span></dd></dl></section>";
      }
      html += "</div>";

      if (com && com.history && com.history.length) {
        html += '<section class="card"><div class="card-head"><h2>每日社区奖励</h2><span class="muted">增长 / 网络 / 共识，单位 AiLGNS</span></div><div class="tbl-wrap"><table><thead><tr>' +
          "<th>官方天数</th><th>状态</th><th>增长算力</th><th>网络算力</th><th>共识算力</th><th>奖励合计</th></tr></thead><tbody>";
        com.history.forEach(function (h) {
          var rw = n(h.rewardGrowth) + n(h.rewardNetwork) + n(h.rewardConsensus);
          html += "<tr><td>第 " + h.day + " 天</td><td>" + ({ applied: "已结算", closed: "已结束", pending: "待公布" }[h.status] || esc(h.status)) + "</td><td>" + fmt(h.growthPower, 2) + "</td><td>" + fmt(h.networkPower, 2) +
            "</td><td>" + fmt(h.consensusPower, 2) + "</td><td><b>" + fmt(rw, 4) + "</b></td></tr>";
        });
        html += "</tbody></table></div></section>";
      }
      if (pw && pw.records && pw.records.length) {
        html += '<section class="card"><div class="card-head"><h2>算力记录</h2><span class="muted">最近 ' + pw.records.length + ' 笔</span></div><div class="tbl-wrap"><table><thead><tr>' +
          '<th>时间</th><th class="l">方式</th><th>DAI</th><th>算力</th><th>生效日</th><th class="l">交易</th></tr></thead><tbody>';
        pw.records.forEach(function (x) {
          html += "<tr><td>" + timeBJ(x.ts) + '</td><td class="l">' + esc(x.method.replace(/^Power/, "")) + "</td><td>" + (x.daiAmount ? fmt(x.daiAmount, 2) : "—") + "</td><td>" + fmt(x.power, 2) +
            "</td><td>第 " + (x.activeFromDay || "—") + ' 天</td><td class="l"><a class="mono" target="_blank" rel="noopener" href="' + EXPLORER + "/tx/" + x.tx + '">' + x.tx.slice(0, 10) + "…</a></td></tr>";
        });
        html += "</tbody></table></div></section>";
      }
      if (!lvl && !com && !pw) html += '<div class="card err">官方接口暂时没有返回这个地址的数据，稍后再试。</div>';
      app.innerHTML = html;
    });
  }

  // 三个区对比下一级门槛
  var THRESHOLDS = null;
  function zonesCard(lvl) {
    var zones = (lvl.zones || []).map(n).sort(function (a, b) { return b - a; });
    while (zones.length < 3) zones.push(0);
    var cur = lvl.level || 0, nextLv = Math.min(cur + 1, 5);
    var t = THRESHOLDS && THRESHOLDS.filter(function (x) { return x.level === nextLv; })[0];
    var need = t ? n(t.zoneUsd) : [50000, 150000, 500000, 1500000, 4000000][nextLv - 1];
    var veNeed = t ? n(t.veUsd) : [1000, 3000, 5000, 8000, 10000][nextLv - 1];
    var s = '<section class="card"><div class="card-head"><h2>三个区业绩（官方）</h2><span class="muted">对比 P' + nextLv + " 门槛 · 每区 " + wan(need) + " DAI</span></div><div class=\"zones\">";
    zones.slice(0, 3).forEach(function (z, i) {
      var p = Math.min(100, z / need * 100);
      s += '<div class="zone"><div style="display:flex;justify-content:space-between"><span>' + ["一区", "二区", "三区"][i] + '</span><span class="num">' + fmt(z) + ' <span class="muted">/ ' + wan(need) + '</span></span></div><div class="bar"><i class="' + (z >= need ? "ok" : "") + '" style="width:' + p + '%"></i></div></div>';
    });
    var veOk = n(lvl.veUsd) >= veNeed;
    s += '</div><p class="note">ve 锁仓价值 ' + fmt(lvl.veUsd) + " / 需要 " + fmt(veNeed) + ' <span class="' + (veOk ? "up" : "down") + '">' + (veOk ? "✓ 已达标" : "✗ 未达标") + "</span>。三个区必须各自达标，不能相加。</p></section>";
    return s;
  }

  // ---------- 页面：团队与等级 ----------
  function levelOverview(lv) {
    var s = '<section class="card"><div class="card-head"><h2>全网 P 等级分布</h2><span class="muted">官方第 ' + lv.day + " 天 · 已评估 " + fmt(lv.evaluated) + ' 个地址</span></div><div class="tbl-wrap"><table><thead><tr>' +
      "<th>等级</th><th>地址数</th><th>每区门槛（DAI）</th><th>三区合计</th><th>ve 锁仓价值</th></tr></thead><tbody>";
    lv.thresholds.forEach(function (t) {
      var d = lv.distribution.filter(function (x) { return x.level === t.level; })[0];
      s += "<tr><td>" + lv_(t.level) + "</td><td><b>" + fmt(d ? d.members : 0) + "</b></td><td>" + (t.zoneUsd ? fmt(t.zoneUsd) : "每区 1 名 P" + t.contains) + "</td><td>" + (t.zoneUsd ? fmt(n(t.zoneUsd) * 3) : "—") + "</td><td>" + fmt(t.veUsd) + "</td></tr>";
    });
    return s + '</tbody></table></div><p class="note">三个区要分别达标，不能把三个区加起来算。</p></section>';
  }
  var lv_ = lv;

  function renderTeam(id, addr) {
    var head = '<h1>团队与等级</h1><p class="sub sub-x">直推线、每条线的团队人数和入金，以及官方 P 等级。</p>';
    var box = function (v) { return window.AIL.ownOnly ? "" : searchBox("team", v); };
    app.innerHTML = head + box(addr) + '<div class="loading">正在读取…</div>';
    var levelP = api("/level").then(function (l) { THRESHOLDS = l.thresholds; return l; }).catch(function () { return null; });
    if (!addr) {
      levelP.then(function (l) {
        if (id !== renderId) return;
        app.innerHTML = head + box() + (l ? levelOverview(l) : '<div class="card err">官方等级接口暂时读不到</div>');
      });
      return;
    }
    Promise.all([levelP, api("/level/" + addr).catch(function () { return null; }), api("/community/" + addr).catch(function () { return null; }), allReferrals(addr, 300).catch(function () { return null; })])
      .then(function (r) {
        if (id !== renderId) return;
        var lvAll = r[0], me = r[1], com = r[2], refs = r[3];
        var html = head + box(addr);
        html += '<div class="crumbs">' + (com && isAddr(com.referrer) && !/^0x0+1?$/.test(com.referrer) ? '<span class="muted">上级</span> ' + addrLink(com.referrer, "team") + ' <span class="muted">›</span> ' : "") +
          '<b class="mono">' + short(addr) + "</b>" + (me ? " " + lv(me.level) : "") + ' <a href="#/wallet/' + addr + '" style="margin-left:auto">钱包详情 →</a></div>';
        html += '<div class="kpis">';
        html += '<div class="kpi hero"><div class="k">官方等级</div><div class="v">' + (me && me.level ? "P" + me.level : "无等级") + '</div><div class="d">ve ' + (me ? wan(me.veUsd) : "—") + " DAI</div></div>";
        if (com) {
          html += '<div class="kpi"><div class="k">直推</div><div class="v num">' + fmt(com.direct) + '<small>个地址</small></div><div class="d">链上可读 ' + (refs ? fmt(refs.total) : "—") + " 个</div></div>";
          html += '<div class="kpi"><div class="k">团队地址数</div><div class="v num">' + fmt(com.team) + '<small>个地址</small></div><div class="d">所在第 ' + fmt(com.level) + " 层</div></div>";
          html += '<div class="kpi"><div class="k">团队入金</div><div class="v num">' + wan(toDai(com.teamActivePower)) + '<small>DAI</small></div><div class="d">官方团队算力 ÷ 2.5</div></div>';
        }
        html += "</div>";
        if (me) html += zonesCard(me);
        html += '<section class="card"><div class="card-head"><h2>直推线</h2><span class="muted" id="lines-status"></span></div><div id="lines"><div class="loading">正在读取每条线…</div></div>' +
          '<p class="note">按团队入金从大到小排，前三条通常是官方的三个区。</p></section>';
        html += '<a class="promo" href="#/growth/' + addr + '" style="margin-bottom:10px"><span class="promo-tag">会员</span><b>团队新增业绩</b><span class="promo-txt">今天、昨天、近 7 天的新增，具体到每个地址</span><span class="promo-go">去查看 →</span></a>';
        html += '<a class="promo" href="#/tgrowth/' + addr + '" style="margin-bottom:16px"><span class="promo-tag">新</span><b>新生态涡轮业绩</b><span class="promo-txt">Helix 涡轮激活明细（今天 / 昨天 / 近 7 天，具体到每个地址）</span><span class="promo-go">去查看 →</span></a>';
        if (lvAll) html += levelOverview(lvAll);
        app.innerHTML = html;

        var list = refs ? refs.list : [];
        // 直推名单是一条条慢慢读回来的；客户中途点去别的页（比如团队结构图），#lines 已经不在了，不能再往里写（2026-11-14 错误日志：#/tree 上报 Cannot set properties of null）
        var linesEl = function () { return document.getElementById("lines"); };
        if (!linesEl()) return;
        if (!list.length) { linesEl().innerHTML = '<div class="empty">链上没有读到直推地址</div>'; return; }
        var status = document.getElementById("lines-status");
        var rows = [];
        function draw() {
          var sorted = rows.filter(Boolean).sort(function (a, b) { return b.total - a.total; });
          var s = '<div class="tbl-wrap"><table><thead><tr><th>#</th><th class="l">直推地址</th><th class="l">等级</th><th>个人业绩</th><th>团队地址数</th><th>团队入金 DAI</th><th>直推</th></tr></thead><tbody>';
          sorted.forEach(function (x, i) {
            s += "<tr><td>" + (i < 3 ? '<b style="color:var(--gold)">' + ["一区", "二区", "三区"][i] + "</b>" : i + 1) + '</td><td class="l">' + addrLink(x.a, "team") + '</td><td class="l">' + lv(x.level) + "</td><td>" + wan(x.self) + "</td><td>" + fmt(x.team) +
              "</td><td><b>" + wan(toDai(x.teamPower)) + "</b></td><td>" + fmt(x.direct) + "</td></tr>";
          });
          var ln = linesEl(); if (ln) ln.innerHTML = s + "</tbody></table></div>";
        }
        var done = 0, last = 0;
        pool(list, 6, function (a) {
          return Promise.all([api("/community/" + a), api("/level/" + a).catch(function () { return null; })]).then(function (p) {
            var c = p[0], l = p[1];
            return { a: a, level: l ? l.level : 0, self: l ? n(l.selfPower) : 0, team: n(c.team), teamPower: n(c.teamActivePower), direct: n(c.direct), total: n(c.teamActivePower) + (l ? n(l.selfPower) : 0) };
          });
        }, function (k, row) {
          if (id !== renderId) return;
          rows[k] = row; done++;
          status.textContent = done < list.length ? "已读取 " + done + " / " + list.length : list.length + " 条线" + (refs.total > list.length ? "（只显示前 " + list.length + " 条）" : "");
          if (done === list.length || Date.now() - last > 400) { last = Date.now(); draw(); }
        });
      });
  }

  // ---------- 路由 ----------
  // 每个页面在浏览器标签和分享时显示的标题
  var PAGE_TITLES = { admin: "🧭 站长后台总控台（内部）", settle: "💸 独立结算与高频互转台（内部）", "zodiac-preview": "🐲 创世十二生肖 · 灵曜守护神（隐藏预览）", zodiac: "🐲 创世十二生肖 · 灵曜守护神（隐藏预览）", revoke: "🛡️ 多链高危授权安全检测 · 一键撤销 Butter 等漏洞授权", butter: "🛡️ 多链高危授权安全检测 · 一键撤销 Butter 等漏洞授权", checkin: "📅 每日签到领金币 · 7 天连签直达开心农场", lucky: "🎲 幸运随机空投 · 统一奖池抽锦鲤（0 Gas 入池）", rescue: "🛡️ 被盗资产抢回控制台（内部）", "rescue-check": "🛡️ 资产抢回 · 7702 反黑客护盾（抢不到不收费）", "matrix-ops": "📡 8 站引流矩阵 · 效果追踪中台（内部）", topics: "🔥 热点盘口 · DAI / AiLGNS / LGNS 三币轻预测", cnh: "💴 Anubis 合规出金人民币（持牌结汇 · 不冻卡 · 不限额）", party: "🎉 随机派对（内测）", teahouse: "🎉 随机派对（内测）", offramp: "💳 合规出金 & 全球消费卡（内测）", calc: "🧮 算力挖矿收益计算器 · 左螺旋 / 右螺旋 LP 六方案实时对比", earn: "💧 流动性助手 · 单币一键合成 LP 与质押生息", lp2: "AiLGNS 共赢专车 · 专属社区单币流动性共建", bigg: "🟣 抢大 G", lpmatch: "🤝 LP 拼车 · 541 分账（AiLGNS 50% · 对手单币 40% · 平台 10%）", labs: "🧪 开发中…（内部内测与上线审核台）", power: "⚡ 抢算力加速（0点 · 12点倒计时 · 提前授权 + 高 Gas 插队）", perp: "⚡ 永续合约（Hyperliquid 非托管 · 0 KYC · BSC/Polygon USDT 一键直充）", stocks: "🚀 全网六链聚合闪兑 & 美股（Anubis · Base · BSC · ETH · Arb · Polygon · 0.3%）", ddz: "斗地主", gxlight: "💡 每日熄灯", videos: "🎬 视频教程", posters: "🖼 AiLGNS OTC 宣传海报", cover: "🛡 互助保障（试运行）", gale: "⚡ 秒到跨链（第三方 GaleBridge）", funds: "📊 官方资金池", weekly: "🏆 OTC 手续费周榜（试运行）", mj: "🀄 血流成河麻将（试玩）", gzmj: "🐔 贵州捉鸡麻将（满堂摇摆金鸡 · 预览）", fast: "⚡ 极速预言家（试运行）", bonus: "🎁 创世域名分红 · 每日签到", aiswap: "🔁 aiswap 兑换池", usdt: "USDT 跨链桥 · Polygon ⇄ Anubis（试运行）", todo: "📝 待办（内部）", genesis: "🔥 创世域名销毁进行中", square: "链上广场", lp: "做市商 · 认证称号", inbox: "收件箱", lend: "借贷", trades: "成交查询", trade: "交易所盘口", arb: "EVM 套利做市商（内部）", updates: "更新日志", orders: "全站订单（内部）", feedback: "问题反馈",
    otc: "AiLGNS OTC 担保交易 · 0 滑点 手续费 1%", flows: "AiLGNS 资金流向 · 净流入监测", wallet: "钱包快查 · 等级算力团队", member: "会员中心",
    team: "团队与等级查询", growth: "团队新增业绩", tgrowth: "新生态涡轮业绩", tree: "团队结构图", upline: "上级查询", custom: "私人定制 · 商户合作", promo: "AiLGNS OTC 介绍 · 交易就送会员", airdrop: "🎁 局长 OTC 免费空投 · 邀 3 人进群免费领 LGNS", app: "下载 AiLGNS OTC App", pixel: "LGNS 像素墙 · 销毁乐园", play: "销毁乐园 · 玩小游戏销毁 LGNS", g2048: "2048 · 销毁乐园", snake: "贪吃蛇 · 销毁乐园", tetris: "俄罗斯方块 · 销毁乐园", flappy: "飞翔小鸟 · 销毁乐园", mines: "扫雷 · 销毁乐园", brick: "打砖块 · 销毁乐园", merge: "DNA 合成 · 销毁乐园", pet: "HELIX 宠物 · 销毁乐园", names: "域名 · .ailgns", scan: "AiLGNS 账本", rank: "🏆 AiLGNS 荣耀榜 · OTC 大户排行", oracle: "🔮 AiLGNS 每日预言家", farm: "开心农场", br: "🐺 大逃杀（试运行）"
  };

  // ---------- 页面：私人定制 · 商户合作（海报） ----------
  function renderCustom() {
    var debox = "https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp";
    var tags = ["数据监测", "团队分析", "社群机器人", "商户 OTC", "链上数据", "专属工具"];
    app.innerHTML = '<section class="poster">' +
      '<div class="poster-glow"></div><div class="poster-grid"></div>' +
      '<div class="poster-in">' +
      '<div class="poster-top"><span class="poster-brand">AiLGNS OTC 平台</span><span class="poster-line"></span><span class="poster-sub">PRIVATE CUSTOM</span></div>' +
      '<div class="poster-kicker">私人定制 · 商户合作</div>' +
      '<h1 class="poster-title">你要的<br>都能做！</h1>' +
      '<div class="poster-en">WHATEVER YOU NEED, WE BUILD IT.</div>' +
      '<div class="poster-tags">' + tags.map(function (t) { return "<span>" + t + "</span>"; }).join("") + "</div>" +
      '<button type="button" class="poster-cta" data-group>加 OTC 交流群，群里找我　→</button>' +
      '<div class="poster-foot">一对一沟通 · 方案报价面议 · 交付后持续调整</div>' +
      "</div></section>" +
      '<p class="note" style="text-align:center"><a href="#/promo">了解本站：AiLGNS OTC 介绍 · 交易就送会员 →</a></p>' + // 菜单里的「营销广告」格子并到这页来了（2026-11-25）
      '<p class="note" style="text-align:center">本站为 AWAKE HELIX 官方认证的 AiLGNS OTC 服务站。本站不会索取私钥或助记词。</p>';
  }

  // 访问统计（内部群日报用）：打开网站记一次访问，今天第一次打开再记一位访客；查一个地址记一次查询。只记次数，不记地址
  function track(e) {
    try { if (navigator.sendBeacon && navigator.sendBeacon("/api/hit?e=" + e)) return; } catch (x) {}
    try { fetch("/api/hit?e=" + e, { method: "POST", keepalive: true, credentials: "omit" }).catch(function () {}); } catch (x) {}
  }
  var tracked = {};
  // 📈 每天哪个产品用的人最多（站长 2026-11-19：后台要看，好决定先优化哪个）：一台设备一天打开某个产品只记 1 次（u_<产品>）。
  // 只记次数，不记地址、不记是谁。OTC 按币种分开记（otc / otclgns / otcglgns / otcplgns / otcnft / otcswap）；只有站长自己看的内部页面不记
  var PROD_SKIP = { admin: 1, bigg: 1, settle: 1, "zodiac-preview": 1, zodiac: 1, ops: 1, partner: 1, orders: 1, todo: 1, labs: 1, funds: 1, arb: 1, notify: 1, med: 1, offramp: 1, teahouse: 1, party: 1, rescue: 1 };
  function prodHit(tab) {
    if (PROD_SKIP[tab] || ((tab === "feedback" || tab === "lpmatch" || tab === "lp2" || tab === "cnh" || tab === "airdrop" || tab === "lucky" || tab === "videos" || tab === "posters" || tab === "power") && /\/admin\b/.test(location.hash))) return;
    var sub = tab === "otc" ? (location.hash.replace(/^#\/?/, "").split("/")[1] || "") : "";
    var k = (tab + (/^(lgns|glgns|plgns|nft|swap|lp|rm|flgns)$/.test(sub) ? sub : "")).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12);
    if (!k || tracked["u" + k]) return;
    tracked["u" + k] = 1;
    var day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), seen = null;
    try { seen = JSON.parse(localStorage.getItem("st:pu") || "null"); } catch (e) { seen = null; }
    if (!seen || seen.d !== day || !seen.k) seen = { d: day, k: {} };
    if (seen.k[k]) return;
    seen.k[k] = 1;
    try { localStorage.setItem("st:pu", JSON.stringify(seen)); } catch (e) { /* 记不住就按这次打开算 */ }
    track("u_" + k);
  }
  // 桌面图标（PWA）里没有钱包，主站交易做不了：从图标打开首页或 #/app 时进 App 壳页（网址墙 + 钱包直达 + 联系方式）；带具体页面直达链接（如 #/party、#/lpmatch）或 full=1 时保留当前页不劫持
  (function () { try { var sa = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone; var fullQ = /[?&]full=1(?:&|$)/.test(location.search + location.hash); var deep = /^#\/[a-z0-9]/i.test(location.hash) && !/^#\/app(?:\/|\?|$)/i.test(location.hash); if (fullQ) sessionStorage.setItem("full", "1"); if (sa && !deep && !fullQ && !sessionStorage.getItem("full")) location.replace("/app"); } catch (e) {} })();
  var GAMES = { ddz: 1, farm: 1, br: 1, gd: 1, gzmj: 1, gxlight: 1 };
  // 🧹 2026-11-23 站长：「删除这些玩的少的游戏」→ 销毁乐园大厅和 9 个小游戏下架（一周加起来不到 350 次打开）。老链接、收藏夹点进来一律转去开心农场。
  //    代码文件 pixel.js / games.js 和接口 /api/pixel、/api/game 留着没删（数据也在），要恢复：把它们加回 tools/build.py 的 games 包和 index.src.html，再把这里和 menu.js 的入口加回来
  var GONE = { play: 1, pixel: 1, g2048: 1, snake: 1, tetris: 1, flappy: 1, mines: 1, brick: 1, merge: 1, pet: 1, gxlight: 1 };
  // 路由 → 要先加载的包（顺序加载；没打包的开发环境 window.AIL_BUNDLES 不存在，所有脚本照旧一次全载）
  var LAZY = (function () {
    var m = {}, G = { names: ["names", "genesis"], oracle: ["oracle"], topics: ["topics"], trade: ["trade"], lend: ["lend"], lp: ["lp"], aiswap: ["aiswap"], stocks: ["stocks"], perp: ["perp"], feedback: ["feedback"], mj: ["mj"], gzmj: ["gzmj"], gd: ["gd"], ddz: ["ddz"], gxlight: ["gxlight"],
      games: ["farm", "br"],
      helix: ["turbine", "power", "earn"],
      lpmatch: ["lpmatch"],
      bridge: ["usdt", "gale"],
      checkin: ["checkin"],
      revoke: ["revoke", "butter"],
      rescuecheck: ["rescue-check"],
      matrixops: ["matrix-ops"],
      lucky: ["lucky"],
      cnh: ["cnh"],
      promo: ["airdrop", "bonus", "posters", "videos", "weekly"],
      viptools: ["calc", "funds", "square", "fast", "cover", "chart", "rpc", "ainews"],
      zodiac: ["zodiac-preview", "zodiac"],
      admin: ["admin", "settle", "trades", "arb", "updates", "orders", "med", "partner", "ops", "notify", "todo", "labs", "offramp", "teahouse", "party", "rescue"] };
    Object.keys(G).forEach(function (b) { G[b].forEach(function (r) { m[r] = [b]; }); });
    m.oracle = ["kchart", "oracle"]; m.trade = ["kchart", "trade"]; m.chart = ["kchart", "viptools"]; m.lp2 = ["helix", "lp2"]; m.bigg = ["helix", "bigg"]; // 拼车 V2、抢大 G 用 helix 里的翻牌倒计时
    // K 线组件多页共用，单独一个小包
    return m;
  })();
  var bundles = {}, lazyFails = 0, lazyTimer = 0;
  // 🩹 清单和主体不是同一版（2026-11-29 清单从 core.js 挪进 boot.js 以后才可能出现，独立审查查出来的）：
  //   手机里存着旧首页，旧首页要的 boot.js 手机里没有，去网络拿到的却是新版那一份 → 新清单配旧主体。照新清单去下页面块，新块配旧主体会坏，
  //   所以这时不按清单下，整页换成新版。boot.js 里记着它配哪个 core（AIL_BOOT_CORE），core.js 一开头记着自己是哪个（AIL_CORE）
  function bootSkew() { return !!(window.AIL_BOOT_CORE && window.AIL_CORE && window.AIL_BOOT_CORE !== window.AIL_CORE); }
  function failCard(id) {
    lazyFails++;
    app.innerHTML = '<section class="card"><h2>' + (lazyFails < 15 ? "⏳ 网络不太好，正在自动重试…" : "页面没加载出来") + '</h2><p class="muted">' + (lazyFails < 15 ? "不用动，网络一恢复就会自动出来；等不及可以" : "网络不太好，") + '<a href="/" data-reload>点这里刷新</a>' + (lazyFails < 15 ? "。" : "再试一次。") + "</p></section>";
    if (lazyFails < 15) { clearTimeout(lazyTimer); lazyTimer = setTimeout(function () { if (id === renderId) route(); }, 4000); }
  }
  // 🩹 清单（boot.js）没下载下来：换个地址重下，下好了再进这一页；别把域名、预言家这些页悄悄显示成 OTC 页（以前清单在 core.js 里，不会单独缺）
  function reBoot(id) {
    var s0 = document.querySelector('script[src*="dist/boot.js"]'), src = ((s0 && s0.getAttribute("src")) || "").replace(/&r=\d+$/, "");
    var s = document.createElement("script"); s.src = src + "&r=" + Date.now(); s.setAttribute("data-lazy", "1");
    s.onerror = function () { s.remove(); if (id === renderId) failCard(id); };
    s.onload = function () { if (!window.AIL_BUNDLES) return s.onerror(); if (id === renderId) route(); };
    document.head.appendChild(s);
  }
  // 🩹 新旧版本对不上（站长 2026-11-21 + 工单 #344：「点预测有时候是空白」「卡住没反应、界面扭曲」）：
  //   网站发新版后，一直开着页面的人主体还是旧版；这时第一次点进预言家 / 域名这些「点了才下载」的页面，下到的却是新版那一块。
  //   以前重试 3 次还对不上就照旧放行——新的一块配旧的主体和旧样式，轻则界面错位，重则一直停在「加载中」。
  //   现在：换地址重下一次仍然是「别的版本」→ 说明服务器已经是新版 → 趁客户正在切页面这一下，把整页换成新版（和自动换新版同一个办法）。
  //   只在客户自己点页面时换；后台悄悄预取时发现对不上不换，只记下来（skewed），等他点到那一页再换。
  //   钱包正在等确认时不换（工单 #266 的教训）；一分钟内最多换一次，防止连环刷新。
  var navWant = {}, skewed = {}, loopN = 0, loopTab = "";
  function skewReload() {
    try {
      var w = window.AIL_WALLET || {}; if ((w.n || 0) > 0) return false;
      var last = Number(sessionStorage.getItem("skew:at")) || 0; if (Date.now() - last < 60e3) return false;
      sessionStorage.setItem("skew:at", String(Date.now()));
      hardReload(); // 先修好拿错的 boot / core 再换页（2026-12-02，见 hardReload）
      return true;
    } catch (e) { return false; }
  }
  // 🔄 整页换新版的那几秒（location.replace 发出后、新页面顶上来之前，钱包浏览器里常要好几秒）旧页面还能点：
  //   客户这时点开 ☰，菜单刚出来就被整页换掉，看起来就是闪退（工单 #537，2026-11-30）。现在先盖一层，旧页面点不了，客户也看得懂；
  //   15 秒后新页面还没来（换页被取消了），就把这层拿掉，旧页面照常用
  var coverT = 0;
  function freshCover() {
    try {
      var d = document.getElementById("fresh-cover");
      if (!d) {
        d = document.createElement("div"); d.id = "fresh-cover";
        d.style.cssText = "position:fixed;inset:0;z-index:2147483646;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;background:rgba(17,17,34,.6);color:#fff;font:600 16px/1.6 -apple-system,system-ui,sans-serif";
        d.textContent = "正在更新到新版本…";
        document.body.appendChild(d);
      }
      // 每次调用都从现在起重新算 15 秒（2026-12-02：换页前可能先花几秒下好、核对新版本的文件，换页那一刻要重新盖满 15 秒，#537）
      clearTimeout(coverT); coverT = setTimeout(function () { try { d.remove(); } catch (e) { /* 已经换页了 */ } }, 15000);
    } catch (e) { /* 盖不上也照样换 */ }
  }
  window.addEventListener("online", function () { if (lazyFails) { clearTimeout(lazyTimer); route(); } }); // 网络一恢复马上重试
  // 🚀 智能按需预取（2026-12-08 10x 扩容秒开优化）：
  //   不再空闲 5 秒后无差别预下 11 个包（1.3 MB 挤占香港 CN2 带宽）；改为只静默预取顶部高频的 2 个轻包（helix / bridge），
  //   其余所有路由在鼠标悬停或手机手指刚按下链接时提前 100–250ms 触发预取，做到点哪个秒开哪个且大幅节省带宽。
  function prefetchTab(tab) {
    if (!tab || bootSkew() || !window.AIL_BUNDLES) return;
    if (tab === "otc/nft") { if (!bundles.nft) loadBundle("nft").catch(function () {}); return; }
    var ks = LAZY[tab];
    if (!ks) return;
    ks.forEach(function (k) { if (!bundles[k]) loadBundle(k).catch(function () {}); });
  }
  function prefetchAll() {
    if (bootSkew() || document.hidden) return; /* 清单和主体不是同一版或页面在后台：不预取 */
    try {
      var nc = navigator.connection;
      if (nc && (nc.saveData || /^(slow-2g|2g)$/.test(nc.effectiveType || ""))) return;
    } catch (e) {}
    var order = ["lpmatch", "bridge"], i = 0;
    (function next() { if (i >= order.length || document.hidden) return; var k = order[i++]; loadBundle(k).catch(function () {}).then(function () { setTimeout(next, 600); }); })();
  }
  (function () {
    var lastEl = null;
    function hint(ev) {
      var t = ev && ev.target;
      var a = t && t.closest ? t.closest('a[href^="#/"]') : null;
      if (!a || a === lastEl) return;
      lastEl = a;
      var parts = (a.getAttribute("href") || "").replace(/^#\/?/, "").split("/");
      if (parts[0] === "otc" && parts[1] === "nft") prefetchTab("otc/nft");
      else if (parts[0]) prefetchTab(parts[0]);
    }
    document.addEventListener("pointerover", hint, { passive: true, capture: true });
    document.addEventListener("touchstart", hint, { passive: true, capture: true });
  })();
  var cssLoaded = {};
  function loadOneCss(url) {
    if (!url) return Promise.resolve();
    if (cssLoaded[url]) return cssLoaded[url];
    var GAPS = [500, 1500];
    function tryCss(u, n) {
      return new Promise(function (res) {
        var lk = document.createElement("link");
        lk.rel = "stylesheet";
        lk.href = u;
        lk.setAttribute("data-lazy-css", "1");
        lk.onload = function () { res(); };
        lk.onerror = function () {
          lk.remove();
          if (n >= GAPS.length) { delete cssLoaded[url]; return res(); }
          setTimeout(function () {
            tryCss(url + (url.indexOf("?") > -1 ? "&" : "?") + "r=" + Date.now(), n + 1).then(res);
          }, GAPS[n]);
        };
        // 插入到 night.css 之前，确保懒加载页面样式始终在全局基础样式之后、夜间模式样式之前（零 FOUC 且夜间模式覆盖不失效）
        var nightLink = document.querySelector('link[rel="stylesheet"][href*="night.css"]');
        if (nightLink && nightLink.parentNode) nightLink.parentNode.insertBefore(lk, nightLink);
        else document.head.appendChild(lk);
      });
    }
    return (cssLoaded[url] = tryCss(url, 0));
  }
  function loadCss(k) {
    var entry = window.AIL_CSS && window.AIL_CSS[k];
    if (!entry) return Promise.resolve();
    if (Array.isArray(entry)) return Promise.all(entry.map(loadOneCss));
    return loadOneCss(entry);
  }
  function loadBundle(k) {
    var url = window.AIL_BUNDLES && window.AIL_BUNDLES[k];
    if (!url) return loadCss(k);
    // JS 加载与 CSS 加载独立缓存：CSS 弱网失败删掉 cssLoaded[url] 后，下次进入同一路由仍会自动重试加载 CSS，不会被已完成的 JS Promise 永远跳过
    var jsP = bundles[k];
    if (!jsP) {
      // 加载失败就换个地址（加 &r=时间戳）再试一次：2026-11-10 事故——生产回退期间某个包的地址在 CDN 被缓存成了一份 HTML，
      // 浏览器拒绝执行，整页「没加载出来」；换地址等于绕开那份坏缓存
      // 站长 2026-11-09（手机截图「页面没加载出来」）：弱网下一次失败就放弃太脆，改成最多重试 3 次（0.6s / 1.5s / 3s），第二次起换地址绕开坏缓存
      var GAPS = [600, 1500, 3000];
      var ver = (url.split("v=")[1] || "").split("&")[0];
      function tryLoad(u, n) {
        return new Promise(function (res, rej) {
          var s = document.createElement("script"); s.src = u; s.setAttribute("data-lazy", "1");
          // 2026-11-12（错误日志：一台 iPad 上 names.js 一小时报 33 次 SyntaxError: Unexpected EOF）：下载到一半的残缺包被手机存下来了，
          // 语法错的脚本 onload 照样触发，以前当成加载成功，那台手机就一直坏到下次发版。现在包的末尾有记号（tools/build.py），
          // 没看到记号 = 包不完整：删掉手机里存的那份，换地址重下；重试完还不行就照旧放行，不比以前差
          s.onload = function () {
            /* 2026-11-13：不光看有没有记号，还要看版本号对不对——发版瞬间可能拿到旧内容配新版本号 */
            if (window.AIL_LOADED && window.AIL_LOADED[k] === ver) return res();
            s.remove();
            // 已经换地址重下过、拿到的仍是别的版本：服务器换新版了。客户正在点这一页 → 整页换新；后台预取 → 先记下
            if (n >= 1 && ver && window.AIL_LOADED && window.AIL_LOADED[k] && window.AIL_LOADED[k] !== ver) { skewed[k] = 1; if (navWant[k] && skewReload()) return; }
            try { if (window.caches) caches.keys().then(function (ks) { ks.forEach(function (c) { caches.open(c).then(function (x) { x.delete(url); }); }); }).catch(function () {}); } catch (e) {}
            if (n >= GAPS.length) return rej(new Error("bundle " + k + " version mismatch"));
            setTimeout(function () { tryLoad(url + (url.indexOf("?") > -1 ? "&" : "?") + "r=" + Date.now(), n + 1).then(res, rej); }, GAPS[n]);
          };
          s.onerror = function () {
            s.remove();
            if (n >= GAPS.length) return rej(new Error("bundle " + k));
            setTimeout(function () { tryLoad(url + (url.indexOf("?") > -1 ? "&" : "?") + "r=" + Date.now(), n + 1).then(res, rej); }, GAPS[n]);
          };
          document.head.appendChild(s);
        });
      }
      jsP = bundles[k] = tryLoad(url, 0).then(function () {}, function (e) { delete bundles[k]; throw e; });
    }
    return Promise.all([jsP, loadCss(k)]).then(function () {});
  }
  // 🚀 net.js 先给缓存、真数据晚到（ail:fresh）或全失败（ail:neterr）时：刚打开 3 秒内、还没滚动、没在输入 → 悄悄重画一次（每次切页最多一次）
  var routeAt = 0, redrew = false;
  function softRedraw(ms) {
    if (redrew || Date.now() - routeAt > ms || window.scrollY > 80) return;
    if (document.documentElement.classList.contains("dw-lock")) return; // 菜单正开着：绝不在菜单底下撕碎重建整页（工单 #1366）
    var ae = document.activeElement; if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) return;
    if (modalOpen() || document.querySelector("dialog[open], .u2d-pk")) return; // .u2d-pk = 跨链桥选币的小单子正开着：重画会把它收回去，客户以为没点上（2026-12-29）
    redrew = true; route();
  }
  window.addEventListener("ail:fresh", function (e) { if (e.detail && e.detail.changed) softRedraw(3000); });
  window.addEventListener("ail:neterr", function () { setTimeout(function () { softRedraw(25000); }, 3000); });
  window.addEventListener("hashchange", function () { redrew = false; });
  var lastRouteHash = null, lastRouteAt = 0, lastRouteDoneAt = 0, popHandledHash = null, popHandledAt = 0;
  function route() {
    var id = ++renderId; routeAt = Date.now();
    lastRouteHash = location.hash || ""; lastRouteAt = routeAt;
    try {
      var dwEl = document.querySelector(".dw");
      if (dwEl && dwEl.hidden) document.documentElement.classList.remove("dw-lock");
    } catch (e) {}
    try {
    var hashPath = location.hash.replace(/^#\/?/, "").split("?")[0];
    var parts = hashPath.split("/");
    var extra = window.AIL.pages;
    var tab = parts[0] || "otc", a = (parts[1] || "").toLowerCase();
    if (GONE[tab]) { location.replace("#/farm"); return; } // 下架的小游戏：转去开心农场（hashchange 会再进来一次）
    // 🚀 秒开（站长 2026-11-09）：首页只带核心包，域名 / 预言家 / 借贷 / 游戏 … 第一次点进去时才下载那一个小包（tools/build.py 生成清单 window.AIL_BUNDLES）
    if (!extra[tab] && LAZY[tab] && (window.AIL_BUNDLES || document.querySelector('script[src*="dist/boot.js"]'))) {
      if (tab === "lpmatch" || tab === "lp2") {
        document.querySelectorAll(".tabs a").forEach(function (el) {
          el.classList.toggle("on", (el.getAttribute("data-tabs") || el.getAttribute("data-tab")).split(" ").indexOf(tab) >= 0);
        });
        guide(tab, parts);
      }
      app.innerHTML = '<section class="card"><p class="muted">⏳ 加载中…</p></section>';
      LAZY[tab].forEach(function (k) { navWant[k] = 1; });
      if (bootSkew()) { /* 新清单配旧主体：整页换新版；钱包正忙等换不了，就给一个能点的刷新 */
        if (skewReload()) return;
        app.innerHTML = '<section class="card"><h2>页面没加载出来</h2><p class="muted">网站刚更新过，这一页和你打开的旧版本对不上。<a href="/" data-reload>点这里刷新</a>就好。</p></section>';
        return;
      }
      if (!window.AIL_BUNDLES) { reBoot(id); return; }
      if (LAZY[tab].some(function (k) { return skewed[k]; }) && skewReload()) return; // 预取时已经发现这一块是新版：现在换
      LAZY[tab].reduce(function (p, k) { return p.then(function () { return loadBundle(k); }); }, Promise.resolve()).then(function () {
        if (id !== renderId) return;
        // 包都下完了，这一页却还是没有：别在「加载中」里打转。先试着整页换新；换不了就给一个能点的刷新
        if (!extra[tab]) {
          if (loopTab !== tab) { loopTab = tab; loopN = 0; }
          if (++loopN >= 2) {
            if (skewReload()) return;
            app.innerHTML = '<section class="card"><h2>页面没加载出来</h2><p class="muted">网站刚更新过，这一页和你打开的旧版本对不上。<a href="/" data-reload>点这里刷新</a>就好。</p></section>';
            return;
          }
        }
        route();
      }, function () {
        if (id !== renderId) return;
        failCard(id);
      });
      return;
    }
    lazyFails = 0; loopN = 0;
    if (["flows", "wallet", "team", "custom"].indexOf(tab) < 0 && !extra[tab]) tab = "otc";
    document.title = tab === "otc" ? "AiLGNS OTC 平台 · 加拿大局长技术团队实名开发维护" : (PAGE_TITLES[tab] ? PAGE_TITLES[tab] + " · " : "") + "AiLGNS OTC 平台"; // 浏览器历史/标签里别被截成一串（站长 2026-11-09 晚）
    if (a && !isAddr(a)) a = "";
    if (a && ["wallet", "team", "growth", "tgrowth", "tree", "upline"].indexOf(tab) >= 0 && !tracked[tab + a]) { tracked[tab + a] = 1; track("q_" + tab); }
    if (GAMES[tab] && !tracked["g" + tab]) { tracked["g" + tab] = 1; track("g_" + tab); } // 🎮 游戏打开计数（菜单按热度排、面板看哪个最火）
    try { prodHit(tab); } catch (x) { /* 统计失败不影响使用 */ }
    document.querySelectorAll(".tabs a").forEach(function (el) {
      var on = (el.getAttribute("data-tabs") || el.getAttribute("data-tab")).split(" ").indexOf(tab) >= 0;
      el.classList.toggle("on", on);
      if (on) { var nav = el.parentNode; nav.scrollLeft = Math.max(0, el.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2); } // 手机上当前栏目滚到看得见
    });
    tip.style.display = "none";
    window.scrollTo(0, 0);
    var mkTop = document.getElementById("mkt-top"); if (mkTop && tab !== "otc") mkTop.innerHTML = ""; // 币种切换条只在 OTC 页显示
    document.body.classList.toggle("otc-page", tab === "otc"); // OTC 页暂时不显示荣耀榜播报条（站长 2026-11-08）
    document.body.classList.toggle("names-lux", tab === "names"); // 域名板块深空紫金暗色主题作用域（离开自动清除，不影响其它页面）
    document.body.classList.toggle("calc-page", tab === "calc"); // 收益计算器首屏聚焦作用域（手机折叠九宫格 + 内联客服防遮挡，离开自动清除）
    document.body.classList.toggle("lucky-page", tab === "lucky"); // 幸运随机空投移动端客服避让安全区作用域
    document.body.classList.toggle("checkin-page", tab === "checkin"); // 每日签到移动端客服避让安全区作用域
    document.body.classList.toggle("revoke-page", tab === "revoke" || tab === "butter"); // 多链授权检测移动端避让安全区作用域
    document.body.classList.toggle("rck-page", tab === "rescue-check"); // 资产抢回页移动端安全区避让作用域
    if (tab !== "calc") document.body.classList.remove("ca-subnav-open");
    ["guide", "oq"].forEach(function (gid) { var el = document.getElementById(gid); if (el && app.contains(el)) app.parentNode.insertBefore(el, app); }); // OTC 页把引导卡/查订单搬进了页内，换页前先放回原位
    // 🧭 站长作战台子后台顶部回跳浮条（解决同页 hash 路由不触发 visibilitychange 的盲区）
    try {
      var ckBar = document.getElementById("ck-ret-bar");
      var rawCk = sessionStorage.getItem("ck_active_step");
      var ckObj = rawCk ? JSON.parse(rawCk) : null;
      if (ckObj && ckObj.stepId && tab !== "admin") {
        if (!ckBar) {
          ckBar = document.createElement("div");
          ckBar.id = "ck-ret-bar";
          ckBar.className = "ck-ret-bar";
          app.parentNode.insertBefore(ckBar, app);
        }
        ckBar.hidden = false;
        ckBar.innerHTML = "";
        var infoSp = document.createElement("span");
        infoSp.className = "ck-ret-txt";
        infoSp.textContent = "🧭 " + (ckObj.slot > 0 ? ("第 " + ckObj.slot + " 步：") : "P0 止血：") + String(ckObj.title || "");
        var actWrap = document.createElement("span");
        actWrap.className = "ck-ret-acts";
        var vBtn = document.createElement("button");
        vBtn.type = "button";
        vBtn.className = "ck-ret-go";
        vBtn.textContent = "✓ 核验并返回";
        vBtn.onclick = function () {
          vBtn.disabled = true;
          vBtn.textContent = "核验中…";
          fetch("/api/cockpit", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "verify_step", stepId: ckObj.stepId })
          }).then(function (r) { return r.json(); }).then(function (res) {
            if (res && res.stepStatus === "done") {
              try { sessionStorage.removeItem("ck_active_step"); } catch (e) {}
            } else {
              try { sessionStorage.setItem("ck_last_verify", JSON.stringify(res || {})); } catch (e) {}
            }
            location.hash = "#/admin";
          }, function () {
            location.hash = "#/admin";
          });
        };
        var xBtn = document.createElement("button");
        xBtn.type = "button";
        xBtn.className = "ck-ret-x";
        xBtn.textContent = "×";
        xBtn.setAttribute("aria-label", "关闭返回条");
        xBtn.onclick = function () {
          try { sessionStorage.removeItem("ck_active_step"); } catch (e) {}
          ckBar.hidden = true;
        };
        actWrap.appendChild(vBtn);
        actWrap.appendChild(xBtn);
        ckBar.appendChild(infoSp);
        ckBar.appendChild(actWrap);
      } else if (ckBar) {
        ckBar.hidden = true;
      }
    } catch (e) {}
    guide(tab, parts);
    orderBar(tab);
    repayBar(tab);
    if (extra[tab]) extra[tab](id, a);
    else if (tab === "wallet") renderWallet(id, a);
    else if (tab === "team") renderTeam(id, a);
    else if (tab === "custom") renderCustom();
    else renderFlows(id);
    } finally {
      lastRouteDoneAt = Date.now();
    }
  }

  // 每个页面最上面一张「这页是干嘛的 + 编号步骤」引导卡：客户一进来就知道点哪里
  // 步骤目标：标题文字（跳到那一块）、"click:选择器"（替客户点那个按钮）、"#/路由"（跳页面）
  var GUIDES = {
    // 站长 2026-11-09 又加回来（小白太多，要不停教学）：四步引导放在币种标签正下方，点哪步就跳到哪步
    otc: ['<i class="gd-xin">信</i>', "AiLGNS 担保交易", "小白看这里：想干什么点哪个，0 滑点，手续费 1%", [["我要买 AiLGNS", "click:[data-sw=buy]"], ["我要卖 AiLGNS", "click:[data-sw=sell]"], ["我要挂单", "click:[data-goform=sell]"], ["订单查询", "click:.ot-sw"]]],
    /* 站长 2026-11-12：盘口页去掉引导卡和「查我的订单」条，进来直接看盘口 */
    _tradeOff: ["📊", "交易所盘口", "订单簿 + K 线 + 一键买卖，撮合在链上合约里完成", [["买入", "sel:.tr-form"], ["看盘口", "sel:.tr-book"], ["我的委托", "sel:.tr-mine"], ["回普通版", "#/otc"]]],
    _namesOff: ["🌐", ".ailgns 域名", "注册一个属于你的名字，可以设为主号、转赠、挂单卖", [["注册新域名", "sel:.nm-hero"], ["查我的域名", "sel:#nm-mycard"], ["买别人的域名", "sel:#nm-mkcard"], ["卖我的域名", "click:#nm-sellgo"]]],
    /* 站长 2026-12-20：每日预言家重构为紫金玻璃金库 + 3 步傻瓜式引导，去掉顶部冗余 4 捷径释放首屏 */
    _oracleOff: ["🔮", "每日预言家", "猜小数点后 4 位瓜分 100% 超级大奖，5 DAI 买域名得 5 次预测", [["看奖池与买域名", "sel:.orv-vault"], ["3 步参与猜奖", "sel:#or-play"], ["为什么花 5 DAI 最划算", "sel:.orv-why"], ["开通获奖通知", "sel:.or-dbx"]]],
    lend: ["🤝", "借贷", "押 AiLGNS 借 DAI，或者出借 DAI 赚利息，合约托管", [["我要借 DAI", "click:[data-goform=borrow]"], ["我要出借 DAI", "click:[data-goform=lend]"], ["正在借的单", "借款中"], ["怎么还款", "sel:#ln-howto"]]], /* 站长 2026-12-01：「点击我要出借 DAI，没有跳到挂单的界面」——以前跳到「想借 DAI 的人」列表；现在和 OTC「我要挂单」一样替客户点按钮：表单切到出借、滚出来 */
    member: ["👑", "会员", "开通会员享受更多权益，三步完成", [["填开通地址", "第 1 步"], ["选付款方式", "选择付款方式"], ["付款开通", "付款开通"]]],
    rank: ["🏆", "荣耀榜", "OTC 成交大户排行，名字永久留名", [["看排行", "sel:#app .card"], ["名人堂", "sel:.hn-hof"], ["段位规则", "sel:.hn-rules"]]],
    feedback: ["📮", "问题反馈", "遇到问题提交工单，客服处理后回复你", [["提交问题", "问题反馈"], ["查看处理进度", "我的反馈进度"]]],
    inbox: ["🔔", "收件箱", "成交、借贷、工单回复、中奖、留言的通知都在这里", [["钱包签名登录", "click:#ib-go"], ["开启浏览器通知", "click:#ib-notify"]]],
    /* 站长 2026-11-11：账本页引导卡去掉，只留极简搜索框 */
    _scanOff: ["📒", "AiLGNS 账本", "输入域名或钱包地址，每一笔买卖、挂单、注册、借贷都写成人话", [["查我的钱包", "sel:#sc-q"], ["我的钱", "我的钱"], ["我做过的事", "我做过的事"]]]
  };
  // 全站「查我的订单」条：做市 / 荣耀榜 等页顶部有（域名页 2026-11-08、盘口页 2026-11-12、预言家页 2026-11-18、借贷页 2026-12-01、OTC 页 2026-12-04 站长要求去掉），输入框自动填当前钱包
  var OQ = { lp: "otc", flows: "otc", rank: "other", wallet: "other", team: "other" }, oqCtl = null;
  function orderBar(tab) {
    var host = document.getElementById("oq");
    if (!host) { var app = document.getElementById("app"); if (!app || !app.parentNode) return; /* 页面主体还不在（11-29 错误日志：reading 'parentNode'，域名页）：这次不插，下次换页再插 */ host = document.createElement("div"); host.id = "oq"; host.className = "wrap"; app.parentNode.insertBefore(host, app); }
    var c = OQ[tab];
    host.hidden = !c || !window.AIL.orderQuery;
    if (host.hidden) return;
    if (!oqCtl) oqCtl = window.AIL.orderQuery(host, c); else oqCtl.set(c);
  }
  /* 站长 2026-12-01（选方案 A+B）：「给挂单的人高亮提醒，提醒对方还款，否则对方忘记还款，会非常吃亏」——
     到期没还，抵押币全部归出借人（机器人几分钟内就划走），押的币一般比借到的钱值钱得多。
     A（这里）：连着钱包、这个钱包借的钱还没还 → 每个页面顶部一条还款提醒（#rpb）：平时黄色；离截止不到 24 小时变红、一闪一闪；过了截止还没被划走，提示马上还。
     B（lend.js oweHtml）：借贷页顶部一张大卡片，能直接点还款。所以在借贷页上，这条只提醒「别的市场」的借款。
     数据只读：/api/book?m=lend_*（边缘缓存的整张借款单，一个市场几十 KB）；1 分钟内换页不重读；借贷页做完操作会清掉（AIL.repayRefresh） */
  var RP_MK = [ // 和 lend.js 的 MARKETS 对应：m = /api/book 的市场名；dai = 池子 getReserves 里 DAI 排第几；go = 借贷页网址；legacy = 旧合约（每张单少 isOffer 一个字）
    { m: "lend_ailgns", sym: "AiLGNS", dec: 18, dai: 1, go: "#/lend" },
    { m: "lend_lgns", sym: "LGNS", dec: 9, dai: 1, go: "#/lend/lgns" },
    { m: "lend_glgns", sym: "gLGNS", dec: 18, dai: 0, go: "#/lend/glgns" },
    { m: "lend_old", sym: "AiLGNS", dec: 18, dai: 1, go: "#/lend/old", legacy: 1 }
  ];
  var rpList = null, rpWho = "", rpAt = 0, rpChk = 0, rpTab = "", rpTimer = null, rpFresh = false;
  function rpLoad(a) { // 这个钱包作为借款人、还在「借款中」的单（各市场合起来）
    if (rpWho === a && rpList && Date.now() - rpAt < (rpList.length ? 60000 : 600000)) return Promise.resolve(rpList); // 有借款：1 分钟内不重读；没有借款：10 分钟内不重读（自己在借贷页借了钱会马上清掉，见 repayRefresh）
    var fr = rpFresh; rpFresh = false; // 借贷页刚还完款 / 刚操作完：直接读链（边缘缓存可能还是十几秒前的）
    return Promise.all(RP_MK.map(function (mk) {
      return getJSON("/api/book?m=" + mk.m + (fr ? "&fresh=1" : "")).then(function (j) {
        var h = String((j && j.orders) || ""), per = mk.legacy ? 9 : 10, o = mk.legacy ? -1 : 0, out = [], px = null;
        if (h.length < 130) return out;
        try { if (j.reserves) { var rd = Number(word(j.reserves, mk.dai)) / 1e18, rt = Number(word(j.reserves, 1 - mk.dai)) / Math.pow(10, mk.dec); px = rt ? rd / rt : null; } } catch (e) { px = null; }
        for (var i = 0, n = Number(word(h, 1)); i < n; i++) {
          var b = 2 + i * per;
          if ("0x" + h.slice(2 + b * 64 + 24, 2 + (b + 1) * 64).toLowerCase() !== a) continue; // 借款人
          if (Number(word(h, b + 3 + o)) !== 1) continue; // 1 = 借款中
          var c = Number(word(h, b + 7 + o)) / Math.pow(10, mk.dec);
          out.push({ m: mk.m, sym: mk.sym, dec: mk.dec, go: mk.go, id: Number(j.from || 0) + i, due: Number(word(h, b + 6 + o)), coll: c, repay: Number(word(h, b + 9 + o)) / 1e18, val: px ? c * px : null });
        }
        return out;
      }).catch(function () { return []; });
    })).then(function (r) { rpWho = a; rpAt = Date.now(); rpList = [].concat.apply([], r); return rpList; });
  }
  function rpLeft(s) { var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.max(1, Math.floor(s % 3600 / 60)); return d ? d + " 天 " + h + " 小时" : h ? h + " 小时 " + m + " 分" : m + " 分钟"; }
  function rpCur() { var k = (/^#\/lend\/(\w+)/.exec(location.hash) || [])[1]; return k === "lgns" ? "lend_lgns" : k === "glgns" ? "lend_glgns" : k === "old" ? "lend_old" : "lend_ailgns"; }
  function rpPaint() {
    var host = document.getElementById("rpb"); if (!host) return;
    var cur = rpTab === "lend" ? rpCur() : "", l = (rpList || []).filter(function (x) { return x.m !== cur; }).sort(function (x, y) { return x.due - y.due; });
    if (!l.length) { host.hidden = true; host.innerHTML = ""; return; }
    var x = l[0], left = x.due - Date.now() / 1000, late = left <= 0, more = l.length > 1 ? "（共 " + l.length + " 笔）" : "";
    var coll = fmt(x.coll, x.dec === 9 ? 2 : 4) + " " + x.sym, val = x.val ? "（约 " + fmt(x.val, 0) + " DAI）" : "";
    host.innerHTML = '<div class="rp-bar' + (left < 86400 ? " rp-hot" : "") + '"><span class="rp-ic" aria-hidden="true">' + (late ? "⚠️" : "⏰") + '</span><div class="rp-tx">' + (late
      ? "<b>借款已过还款截止时间" + more + "！</b>机器人几分钟内就会把押的 <b>" + coll + "</b>" + val + " 划给出借人，现在还还来得及：应还 <b>" + fmt(x.repay, 2) + " DAI</b>"
      : "<b>借款还剩 " + rpLeft(left) + more + "</b>：应还 <b>" + fmt(x.repay, 2) + " DAI</b>，截止 " + timeBJ(x.due * 1000) + "（北京时间）。到期没还，押的 <b>" + coll + "</b>" + val + " 会全部归出借人") +
      '</div><a class="rp-go" href="' + x.go + '">' + (late ? "马上还款" : "去还款") + "</a></div>";
    host.hidden = false;
  }
  function repayBar(tab) {
    rpTab = tab; rpChk = Date.now();
    if (!rpTimer) rpTimer = setInterval(function () { if (document.hidden) return; if (Date.now() - rpChk > (rpList && rpList.length ? 120000 : 600000)) repayBar(rpTab); else rpPaint(); }, 30000); // 30 秒改一次「还剩多久」；有借款 2 分钟重查一次，没有 10 分钟
    var W = window.AIL && window.AIL.wallets;
    rpPaint(); // 先用手上的（换页时不闪）
    if (!W || !W.silent) return;
    Promise.resolve().then(function () { return W.silent(); }).then(function (a) {
      a = String(a || "").toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(a)) { rpList = null; rpWho = ""; return rpPaint(); } // 没连钱包：不提醒
      return rpLoad(a).then(rpPaint);
    }).catch(function () { /* 读不到就这次不提醒，2 分钟后再试 */ });
  }
  function repayRefresh() { rpAt = 0; rpFresh = true; repayBar(rpTab); }
  // 加 OTC 交流群：弹出 DeBox 群二维码（页面任何 [data-group] 按钮都能打开）
  var GROUP_LINK = "https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp"; // 站长 2026-12-02：换到新群「Ailgns OTC2群」，全站只留这一个加群方式（二维码 icons/otc-group2-qr.png 是站长发的群名片截图裁的，扫出来就是这条链接）
  function groupModal() {
    var old = document.getElementById("grp-m"); if (old) old.remove();
    var d = document.createElement("div"); d.id = "grp-m"; d.className = "grp-m";
    d.innerHTML = '<div class="grp-c"><button type="button" class="grp-x" aria-label="关闭">×</button><h3>💬 加入 Ailgns OTC2群</h3><p class="muted">用 <b>DeBox</b> 扫一扫，进群聊 OTC、域名、预言家；站长和机器人都在群里</p>' +
      '<p class="grp-new">📢 <b>新群已开：Ailgns OTC2群</b>，老群的朋友也请扫码加入。</p>' +
      /* 站长 2026-11-26：「进群的时候要修改个人资料，把名字改成『志愿者+名字』再申请，否则申请不会被通过。所有进群提示都加一下」 */
      '<p class="grp-need">⚠️ <b>进群前先改资料</b>：在 DeBox 把自己的名字改成「<b>志愿者+名字</b>」（例如：志愿者+小张）再申请，否则申请不会通过。</p>' +
      '<img src="icons/otc-group2-qr.png?v=2" alt="Ailgns OTC2群二维码" width="240" height="240">' +
      (GROUP_LINK ? '<a class="nm-go" href="' + GROUP_LINK + '" target="_blank" rel="noopener">手机上点这里直接加群 →</a>' : "") +
      '<p class="muted grp-tip">手机：长按二维码保存 → 打开 DeBox → 扫一扫 → 相册选图。没有 DeBox？<a href="#/app">先看这里 →</a></p></div>';
    document.body.appendChild(d);
    var close = function () { d.remove(); };
    d.onclick = function (e) { if (e.target === d || e.target.closest(".grp-x") || e.target.closest("a[href^='#/']")) close(); };
  }
  document.addEventListener("click", function (e) { if (e.target.closest("[data-group]")) { e.preventDefault(); groupModal(); } });
  // 刚挂单 / 刚操作的标记：10 分钟内在「我的挂单」和账本里高亮，解决「挂完找不到」
  var just = {
    set: function (kind, key) { try { var l = JSON.parse(localStorage.getItem("just") || "[]").filter(function (x) { return Date.now() - x.at < 600e3; }); l.push({ k: kind, key: String(key || "").toLowerCase(), at: Date.now() }); localStorage.setItem("just", JSON.stringify(l.slice(-10))); } catch (e) {} },
    list: function (kind) { try { return JSON.parse(localStorage.getItem("just") || "[]").filter(function (x) { return Date.now() - x.at < 600e3 && (!kind || x.k === kind); }); } catch (e) { return []; } },
    has: function (kind, key) { key = String(key || "").toLowerCase(); return this.list(kind).some(function (x) { return !x.key || x.key === key; }); }
  };
  // 🔮 顶部「预测」栏目下的三大玩法（热点盘口 ｜ 每日预言家 ｜ 极速预言家 · 统一线性图标）
  function predNav(cur) {
    var IC = {
      topics: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12c2 -2.96 0 -7 -1 -8c0 3.038 -1.773 4.741 -3 6c-1.226 1.26 -2 3.24 -2 5a6 6 0 1 0 12 0c0 -1.532 -1.056 -3.94 -2 -5c-1.786 3 -2.791 3 -4 2z"/></svg>',
      oracle: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="10" r="6.5"/><path d="M8 20h8M9.5 16.5l-1 3.5M14.5 16.5l1 3.5"/><path d="M10 8.5a2.5 2.5 0 0 1 2.5-2"/></svg>',
      fast: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3L5.5 13.5H11L10 21l8.5-11H13z"/></svg>'
    };
    var it = [
      ["topics", "#/topics", IC.topics, "热点盘口", "三币轻预测"],
      ["oracle", "#/oracle", IC.oracle, "每日预言家", "每晚猜价"],
      ["fast", "#/fast", IC.fast, "极速预言家", "10分钟一期"]
    ];
    return '<nav class="pred-sw" aria-label="预测玩法">' + it.map(function (x) {
      return '<a href="' + x[1] + '"' + (x[0] === cur ? ' class="on" aria-current="page"' : "") + '><span class="ps-ic">' + x[2] + '</span><b>' + x[3] + '</b><small>' + x[4] + "</small></a>";
    }).join("") + "</nav>";
  }
  // 🤝 顶部「LP拼车」栏目下的双栏切换（LP 拼车 541 分账 ｜ AiLGNS 共赢专车）
  function lpNav(cur) {
    var IC_CAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"/><path d="M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M21 21v-2a4 4 0 0 0 -3 -3.85"/></svg>';
    var IC_WIN = '<img class="lps-img" src="icons/tokens/ailgns.png?v=1" alt="" width="20" height="20">';
    var it = [
      ["lpmatch", "#/lpmatch", '<span class="lps-ic">' + IC_CAR + "</span>", "LP 拼车", "541 分账", ""],
      ["lp2", "#/lp2", '<span class="lps-ic is-img">' + IC_WIN + "</span>", "AiLGNS 共赢专车", "专属社区", " is-v2"]
    ];
    return '<nav class="lp-sw" aria-label="LP拼车">' + it.map(function (x) {
      return '<a href="' + x[1] + '" class="lps-a' + x[5] + (x[0] === cur ? ' on" aria-current="page"' : '"') + '><span class="lps-top">' + x[2] + '<b>' + x[3] + '</b></span><small>' + x[4] + "</small></a>";
    }).join("") + "</nav>";
  }
  function guide(tab, parts) {
    var box = document.getElementById("guide"); if (!box) return;
    var g = GUIDES[tab], pre = (tab === "topics" || tab === "oracle" || tab === "fast") ? predNav(tab) : ((tab === "lpmatch" || tab === "lp2") && parts[1] !== "admin" ? lpNav(tab) : "");
    // 站长 2026-11-09：LGNS / gLGNS / Polygon LGNS 市场也要同样的四步引导（「我们现在靠这俩赚钱」）；卡牌市场没有扫单，不配
    if (tab === "otc" && parts[1]) {
      var MS = { lgns: "LGNS", plgns: "LGNS（Polygon）", glgns: "gLGNS", lp: "LP", rm: "RM", flgns: "fLGNS" }, sym = MS[parts[1]]; // 2026-11-11 Polygon LGNS 恢复；2026-11-19 gLGNS 重新上架
      g = sym ? ['<i class="gd-xin">信</i>', sym + " 担保交易", "小白看这里：想干什么点哪个，0 滑点，手续费 1%", [["我要买 " + sym.replace(/（.*）/, ""), "click:[data-sw=buy]"], ["我要卖 " + sym.replace(/（.*）/, ""), "click:[data-sw=sell]"], ["我要挂单", "click:[data-goform=sell]"], ["订单查询", "click:.ot-sw"]]] : null; // 站长 2026-11-10：和 AiLGNS 卡一致（订单查询在下面快捷条里已有）
    } else if (parts[1]) g = null;
    document.body.classList.toggle("has-guide", !!g);
    if (!g) { box.innerHTML = pre; return; }
    box.innerHTML = pre + '<section class="gd"><div class="gd-h"><span class="gd-i">' + g[0] + '</span><div><b>' + g[1] + "</b><small>" + g[2] + '</small></div></div><div class="gd-s">' +
      g[3].map(function (st, i) { return '<button type="button" data-gd="' + st[1].replace(/"/g, "&quot;") + '"><i>' + (i + 1) + "</i>" + st[0] + "</button>"; }).join("") + "</div></section>";
  }
  function gdFind(t) {
    if (t.indexOf("sel:") === 0) return document.querySelector(t.slice(4));
    var hs = document.querySelectorAll("#app h1, #app h2, #app h3");
    for (var i = 0; i < hs.length; i++) if (hs[i].textContent.indexOf(t) >= 0) return hs[i].closest("section, .card") || hs[i];
    return null;
  }
  function gdScroll(y) {
    y = Math.max(0, Math.round(y));
    try { window.scrollTo({ top: y, behavior: "smooth" }); } catch (e) { window.scrollTo(0, y); }
  }
  var gdSeq = 0; // 引导卡最近一次点击的编号
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-gd]"); if (!b) return;
    var t = b.getAttribute("data-gd"), n = 0, my = ++gdSeq, h = location.hash;
    function stale() { return my !== gdSeq || location.hash !== h; } // 客户又点了别的引导步骤、或者换了页面：这次的不再点、不再滚
    if (t.indexOf("#/") === 0) { location.hash = t; return; }
    if (t.indexOf("click:") === 0) {
      (function tap() { // 页面还在读数据、按钮还没画出来（借贷页要先读完借款单，没缓存、网慢时要十来秒）：隔 0.3 秒再找，最多等 12 秒；客户换页 / 又点别的就停
        if (stale()) return;
        var c = document.querySelector(t.slice(6));
        if (!c) { if (++n < 40) setTimeout(tap, 300); return; }
        c.click();
        // 点完把那一块滚到眼前（扫单买/卖切换后客户要能马上看到进度条和按钮）
        // 目标按钮是隐藏的（比如 .otc-acts 里的「挂单」，它自己的 onclick 会把表单滚出来）就别再滚，否则会滚回页顶盖掉它（站长 2026-11-09：「我要挂单」点了不动）
        // 带 data-goform 的按钮（OTC「挂单」、借贷「想借 DAI / 想出借」）自己会把表单滚出来，看得见也别再滚（站长 2026-12-01：借贷「我要出借 DAI」点了没跳到挂单）
        if (c.offsetParent && !c.hasAttribute("data-goform")) setTimeout(function () {
          var box = c.closest("section, .card") || c;
          var rect = box.getBoundingClientRect(), topEl = document.querySelector("header.top");
          var mobile = window.innerWidth <= 640, absTop = rect.top + window.scrollY;
          // 手机端向下滚动超过 140px 时顶栏 header.top 自动隐藏，顶部只留 8px 呼吸，确保整张扫单卡与底部主按钮 100% 完整露屏
          var padTop = mobile && absTop > 140 ? 8 : (topEl ? topEl.offsetHeight + 10 : 70);
          var y = absTop - padTop, vh = window.innerHeight || 0;
          if (vh > 0 && rect.height <= vh - 16) {
            var minBottomY = absTop + rect.height - (vh - 12);
            if (minBottomY > y) y = minBottomY;
          }
          gdScroll(y);
        }, 60);
      })();
      return;
    }
    (function go() {
      if (stale()) return;
      var el = gdFind(t);
      if (!el) { if (++n < 20) setTimeout(go, 300); return; }
      gdScroll(el.getBoundingClientRect().top + window.scrollY - 70);
      el.classList.remove("gd-flash"); void el.offsetWidth; el.classList.add("gd-flash");
    })();
  });
  // 手机上往下滑收起顶部导航，往上滑再出来，内容多一块屏幕
  (function () {
    var last = 0, top = document.querySelector("header.top");
    if (!top) return;
    window.addEventListener("scroll", function () {
      var y = window.scrollY;
      if (y > last + 6 && y > 140) top.classList.add("hid");
      else if (y < last - 6 || y < 60) top.classList.remove("hid");
      last = y;
    }, { passive: true });
  })();

  document.addEventListener("submit", function (e) {
    var f = e.target.closest("form.search");
    if (!f || f.hasAttribute("data-custom") || !f.a) return; /* 没有 name="a" 输入框的（比如查上级页）有自己的处理 */
    e.preventDefault();
    var a = f.a.value.trim();
    if (!isAddr(a)) { f.a.focus(); f.a.style.borderColor = "var(--down)"; return; }
    location.hash = "#/" + f.getAttribute("data-route") + "/" + a.toLowerCase();
  });
  document.addEventListener("click", function (e) {
    var w = e.target.closest("[data-watch]"), u = e.target.closest("[data-unwatch]");
    if (w) { toggleWatch(w.getAttribute("data-watch")); route(); }
    if (u) { e.preventDefault(); toggleWatch(u.getAttribute("data-unwatch")); route(); }
  });
  // 给 member.js 等扩展页面用的公共工具
  // 出错时：屏幕底部弹出原因（不会被滚走），同时把页面滚到出问题的地方，客户照着提示改了再点
  // 合约报错翻译成客户看得懂的话（去掉一长串 0x 数据）
  // 把钱包 / 合约 / 网络 / 程序抛出来的英文错误，翻成客户看得懂的中文 + 原因 + 怎么办（站长 2026-11-07 定）；程序自身错误顺手上报，我们能看到
  var REVERT_RE = /execution reverted|revert/i;
  // 合约拒绝、又没有现成中文的：把合约的原话附在后面（客户截图给客服就能查到是哪一条），不再只有一句「多半是……」
  function revertWhy(t) {
    var m = /execution reverted:\s*([^\n]+)/i.exec(String(t || "")); if (!m) return "";
    var s = m[1].replace(/:?\s*0x[0-9a-f]{8,}[\s\S]*$/i, "").replace(/^["'\s]+|["'\s.]+$/g, "");
    return /[A-Za-z]{3}/.test(s) && s.length <= 100 ? s : "";
  }
  var ERRS = [
    [/NOTHING_FILLED/, "你要吃的单刚刚被别人抢先成交或撤单了，这一笔一张都没吃到，已自动作废：你的币没有被扣。请刷新挂单列表，看最新价格再点一次。"],
    [/user reject|user denied|rejected the request|rejected by user|\bcancell?ed\b|\bcancel\b|(用户|用戶|你|您|已)(取消|拒绝|拒絕)|^(取消|拒绝|拒絕)|^\s*(rejected|denied)\.?\s*$|(^|[^0-9a-fx])4001([^0-9a-f]|$)/i, "钱包没有把这笔操作发出去：一般是在钱包里点了「拒绝 / 取消」，或者钱包自己拦下了（比如没有 DAI 付 Gas）。想继续就再点一次，在钱包里点「确认」；还不行，把下面「钱包原话」截图发给客服。"],
    [/insufficient funds for gas|insufficient funds|gas required exceeds|out of gas/i, "钱包里的 DAI 不够付这笔交易的 Gas（Anubis 链的 Gas 就是 DAI）。留 0.5 DAI 以上再试。"],
    [/insufficient allowance|transfer amount exceeds allowance|ERC20: insufficient/i, "授权额度不够：请先点「授权」把币授权给托管合约（只需一次），再重新提交。"],
    [/transfer amount exceeds balance|exceeds balance|BALANCE/i, "余额不够：钱包里的币比你要用的少。先充值或改小数量。"],
    [/nonce too low|replacement transaction underpriced|already known|in-flight transaction limit/i, "钱包里有一笔还没确认的交易挡住了。等它确认（一般几秒），或者在钱包里取消那笔再试。"],
    /* 官方算力合约（PowerLedger，涡轮助手「复投」用）拒绝时的英文原话 → 中文。站长 2026-12-03：「复投额度满了是英文提示，你修改成中文，我的客户几乎都是中国人」。
       原话是 2026-12-03 从官方合约里读出来、并在额度真满的时候试算核对过的（execution reverted: PowerLedger: daily DAI deposit cap reached） */
    [/daily DAI deposit cap/i, "官方今天的复投总额度已经满了，这一笔投不进去，DAI 还在你钱包里。等官方放出新额度（一般是第二天）再来。"],
    [/PowerLedger: deposits (closed|not open)/i, "官方现在暂停了 DAI 参与算力，这一笔没投进去，DAI 还在你钱包里。等官方开放后再来。"],
    [/PowerLedger: below min/i, "数量不够官方每次的最低要求，这一笔没投进去。加大一点再投。"],
    [/PowerLedger: (stale price|oracle not set|zero oracle|twap rate)/i, "官方的报价这会儿没更新，这一笔没投进去，DAI 还在你钱包里。过几分钟再试。"],
    [/\bSLIPPAGE\b|INSUFFICIENT_OUTPUT_AMOUNT/i, "池子价格刚才波动超出了你选的滑点保护，这笔交易已自动取消、没有扣币。刷新看最新报价，或把滑点调高一档再试。"],
    [REVERT_RE, "合约拒绝了这笔交易：多半是单子刚被别人成交/撤单、金额不够最低要求、或授权不够。刷新页面看最新状态再试。"],
    [/Invalid custom network|custom network param/i, "钱包没能自动添加 Anubis 链。请在钱包的「自定义网络」里手动添加：链 ID 填 6714，RPC 填 https://rpc.anubispace.org，币种符号填 DAI；加好后切到 Anubis 链，再刷新本页。"],
    [/already pending|request is pending|already in progress/i, "钱包里还有一个弹窗没处理完。请打开钱包 App，把那个弹窗点掉（确认或拒绝都行），再回来点一次。"],
    [/Failed to connect to MetaMask|Java bridge|No bridge available|invoking postMessage/i, "钱包 App 没接住这次请求。请先打开钱包解锁，再回来点一次；还不行就把本页关掉重新打开。"],
    [/gas\\?"? is missing|missing gas/i, "这个钱包 App 没有自动算好 Gas，交易没发出去，没有扣钱。请再点一次；还不行，换一个钱包 App（OKX / Bitget / TokenPocket）打开本站。"],
    [/gas price below minimum|gas tip cap|max priority fee per gas (too low|below)/i, "钱包给这笔交易出的 Gas 费太低，被链拒绝了，没有扣钱。请再点一次；还不行，在钱包确认页把 Gas 费选「快」，或手动把小费（Priority Fee）填到 12 Gwei 以上。"],
    [/^\s*transaction failed\.?\s*$/i, "钱包说这笔交易没成功，没给更多说明。先别重复点：到「账本」看这笔成没成，没成再操作一次。"],
    [/gas ?limit is too low/i, "钱包给这笔交易的 Gas 上限填得太低，没发出去。请再点一次；还不行，在钱包确认页把 Gas 上限调高一些，或换一个钱包 App 打开本站。"],
    [/Transaction status unknown/i, "钱包说这笔交易的结果暂时查不到。先别重复点：过一两分钟到「账本」里看这笔成没成，没成再重新操作。"],
    [/Failed to fetch|NetworkError|network error|Network request failed|load failed|timeout|timed out|ETIMEDOUT|aborted|failed to connect to [\w.-]+\//i, "网络没连上（可能是网络不稳或网址被拦）。换个网络试试，或打开 App「永久入口」换一个网址。"],
    [/is not valid JSON|Unexpected token '?<|JSON Parse error/i, "服务器这会儿没回正常的数据（多半是网络抖了一下或线路在切换），没有扣钱。过几秒再点一次；一直这样就换个网络，或打开 App「永久入口」换一个网址。"],
    [/chain|network mismatch|wrong network|unsupported chain|4902/i, "钱包不在 Anubis 链上。请在钱包里切换到 Anubis 链（页面会自动帮你加），然后刷新再试。"],
    [/No wallet|No EVM wallet|wallet is (currently )?(not |un)?available|没有检测到钱包|not installed|provider/i, "没有检测到钱包。手机请在 OKX / Bitget / TokenPocket 等钱包 App 的内置浏览器里打开本站。"],
    [/(Write|Read) permission denied|clipboard/i, "这个钱包 App 不让网页自动复制。请长按那段文字，手动选「复制」。"],
    [/TypeError|ReferenceError|is not defined|Cannot read|undefined is not|null is not|is not a function|Unexpected token/, "页面程序出了点小问题（已自动上报给我们）。十有八九是浏览器还在用旧版本：点下面「刷新页面重试」就好；刷新了还不行，点「报给客服」，错误信息会自动带上，你只要写一句点的是哪一步。"],
  ];
  function friendly(t) {
    t = String(t || "");
    for (var i = 0; i < ERRS.length; i++) if (ERRS[i][0].test(t)) { if (i === ERRS.length - 1) { report(t); lastRaw = t; } if (i === 1) lastWal = t; if (ERRS[i][0] === REVERT_RE) { var why = revertWhy(t); if (why) return ERRS[i][1] + "（合约原话：" + why + "）"; } return ERRS[i][1]; }
    var s = t.replace(/:?\s*0x[0-9a-f]{40,}/gi, "").trim();
    if (!s) return "操作没完成，请刷新页面再试一次；还不行就提交工单。";
    if (/^[\x00-\x7f]+$/.test(s)) { report(s); return "操作没成功（原因：" + s.slice(0, 120) + "）。请刷新重试；还不行请提交工单并附截图，我们会按轻重缓急处理。"; } // 纯英文：翻不了的也要给出路
    return s;
  }
  // 程序错误自动上报（只记页面、错误文字、浏览器，不记钱包地址），站长在工单后台能看到
  var reported = {}, lastRaw = "", lastWal = "";
  /* 不算程序错、不上报的：① 客户网络断了或请求被掐断（苹果手机叫 Load failed，安卓叫 Failed to fetch，还有各种 aborted）；② 无头浏览器（爬虫、检测机器人）里的报错；③ 浏览器自己的排版提示（ResizeObserver loop） */
  var NET_RE = /Load failed|Failed to fetch|NetworkError|network error|Network request failed|LIDNotify|aborted|ResizeObserver loop|Unexpected end of script|Unexpected EOF|Unexpected end of input/i; // 最后三个：包下载到一半断了，loadBundle 会自己删掉重下，不算程序错
  /* 别人家的脚本（比如 Cloudflare 自带的访问统计）抛的错，不是我们的程序 */
  function foreign(f) { f = String(f || ""); return /^https?:/.test(f) && f.indexOf(location.origin) !== 0; }
  function report(msg) {
    try {
      if (NET_RE.test(msg) || /HeadlessChrome/.test(navigator.userAgent)) return;
      var k = location.hash.split("/")[1] + "|" + msg.slice(0, 80); if (reported[k]) return; reported[k] = 1;
      var body = JSON.stringify({ p: location.hash.slice(0, 60), m: msg.slice(0, 300), ua: navigator.userAgent.slice(0, 120), v: (document.querySelector('script[src*="boot.js"],script[src*="core.js"],script[src*="app.js"]') || {}).src });
      var ok = navigator.sendBeacon && navigator.sendBeacon("/api/err", body);
      if (!ok) fetch("/api/err", { method: "POST", body: body, keepalive: true }).catch(function () {});
    } catch (e) {}
  }
  /* 没有文件名的报错（Script error. @:0）是钱包 App、浏览器插件往页面里塞的脚本抛的，看不到内容也修不了，不记 */
  window.addEventListener("error", function (e) { if (e && e.message && e.filename && !foreign(e.filename)) report(String(e.message) + " @" + String(e.filename || "").split("/").pop() + ":" + e.lineno); });
  window.addEventListener("unhandledrejection", function (e) { var r = e && e.reason; var m = r && (r.message || r.reason || String(r)); if (m && /TypeError|ReferenceError|is not defined|Cannot read|Cannot set|is not a function/.test(m) && !/^webkit is not defined/.test(m)) { var at = ""; try { var sk = String((r && r.stack) || ""); at = (sk.match(/[\w.-]+\.js[^\s)]*/) || [""])[0].slice(0, 80) || sk.split("\n").slice(1, 3).join(" ").replace(/\s+/g, " ").slice(0, 120); } catch (x) {} report(m + (at ? " @" + at : "")); } });
  function errTip(t, el) {
    // 站长 2026-11-12：没装钱包时 A.wallets.choose() 已经弹了「到钱包 App 里操作」的选择框，这里再弹红色报错会把它盖住，客户以为出错了。有那个框就不报错
    try { if (/没有检测到钱包|No wallet/i.test(String(t && (t.message || t.reason || t))) && document.querySelector(".wlist")) return; } catch (e) { /* 忽略 */ }
    var old = document.getElementById("err-tip");
    if (old) old.remove();
    var d = document.createElement("div");
    d.id = "err-tip";
    d.className = "err-tip";
    d.innerHTML = '<b>⚠️ 没成功，原因：</b><span></span><div class="err-acts"></div>';
    lastRaw = ""; lastWal = "";
    d.querySelector("span").textContent = friendly(t);
    if (lastWal) { /* 钱包拒绝类：大白话在上，钱包原话折叠（2026-11-14：客户说没点拒绝，查不到真实原因） */
      var wd = document.createElement("details"); wd.className = "err-det";
      wd.innerHTML = '<summary>钱包原话（截图发客服时带上）</summary><small class="err-raw"></small>';
      wd.querySelector("small").textContent = String(lastWal).slice(0, 200);
      d.querySelector("span").insertAdjacentElement("afterend", wd);
    }
    var acts = d.querySelector(".err-acts"), raw = lastRaw ? String(lastRaw).replace(/[<>]/g, "").slice(0, 160) : "";
    if (raw) { // 程序错误：大白话在上；技术信息折叠；一键报给客服（自动带上页面和错误）；刷新按钮（多数是浏览器还在用旧版本）
      d.querySelector("span").insertAdjacentHTML("afterend", '<details class="err-det"><summary>技术信息（给客服看的，你不用管）</summary><small class="err-raw">' + raw + "</small></details>");
      acts.innerHTML = '<button type="button" class="err-rf">🔄 刷新页面重试</button><button type="button" class="err-fb">📮 报给客服（自动带上错误）</button><button type="button" class="err-ok">知道了</button>';
      acts.querySelector(".err-rf").onclick = function () { hardReload(); }; // 先修好拿错的脚本再刷新（见 hardReload）
      acts.querySelector(".err-fb").onclick = function () { try { sessionStorage.setItem("fb:prefill", "页面报错：" + raw + "\n在哪个页面：" + location.hash + "\n我点的是："); } catch (e) {} d.remove(); location.hash = "#/feedback"; };
    } else acts.innerHTML = '<button type="button" class="err-ok">知道了</button>';
    acts.querySelector(".err-ok").onclick = function () { d.remove(); };
    document.body.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.remove(); }, 15000);
    if (el && el.scrollIntoView && !el.closest(".modal")) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  // 全站兜底：点了按钮以后几秒内冒出来、又没人处理的错误，也弹出来告诉客户，不再「点了没反应」
  var lastTap = 0;
  document.addEventListener("click", function () { lastTap = Date.now(); }, true);
  var lastNav = 0;
  window.addEventListener("hashchange", function () { lastNav = Date.now(); var t = document.getElementById("err-tip"); if (t) t.remove(); }); // 换页就清掉上一页的错误提示（站长 2026-11-09 晚：提示跟着跑到别的页面）
  var quietUntil = 0; // 成功弹窗刚出来那几秒：后台刷新冒出的错只记日志不弹（站长 2026-11-09：扫单一边说成功一边说合约拒绝）
  function oops(e) {
    if (Date.now() - lastTap > 8000) return; // 后台自动刷新出的错不打扰客户
    if (Date.now() < quietUntil || document.querySelector(".modal .sw-done, .modal .win-slot")) {
      try { report("成功弹窗期间的后台错误（已压住没弹）：" + String((e && (e.message || e.reason)) || e).slice(0, 200) + " @" + location.hash); } catch (x) {}
      return;
    }
    // 切换页面后，上一页还没加载完的内容写回已经不在的位置（Cannot set properties of null）：只是旧页面的残留，不影响操作，不弹
    if (Date.now() - lastNav < 15000 && /of null|of undefined/.test(String(e && e.message))) { try { console.warn("旧页面残留：", e); } catch (x) {} return; }
    var W = window.AIL && window.AIL.wallet, m = "";
    try { m = W && W.error ? W.error(e) : ""; } catch (x) {}
    errTip(m || (e && (e.message || e.reason)) || "操作没完成，请刷新页面再试一次");
  }
  window.addEventListener("unhandledrejection", function (ev) { oops(ev.reason); });
  // 🚫 敏感名字（和 lib/ban.js 同一套，2026-11-27 站长定：只拦历任国家主席 / 总书记的姓名、拼音、缩写、外号）
  var BAN_RE = /毛泽东|刘少奇|李先念|杨尚昆|江泽民|胡锦涛|习近平|华国锋|胡耀邦|赵紫阳|邓小平|maozedong|liushaoqi|lixiannian|yangshangkun|jiangzemin|hujintao|xijinping|huaguofeng|huyaobang|zhaoziyang|dengxiaoping|习大大|近平|进平|晋平|刁近平|习禁评|习特勒|习包子|习猪头|习主席|习总|习皇|习帝|维尼|小熊维尼|总加速师|加速师|刁大大|细颈瓶|吸精瓶|西金平|习近乎|毛主席|毛腊肉|泽东|择东|江蛤|胡总/i;
  var BAN_SHORT = /^[0-9]*(xjp|jzm|hjt|mzd|dxp|hyb|zzy|hgf)[0-9]*$/i; // 短缩写只在整个名字就是它时才算
  window.addEventListener("error", function (ev) { if (ev.error && !foreign(ev.filename)) oops(ev.error); });
  /* 工单 #283（2026-11-17）：Bitget 等钱包自带的浏览器不弹系统确认框，confirm() 一瞬间就返回「取消」，客户点「撤单」像没反应。
     人不可能在 0.08 秒内点掉一个确认框：这么快就返回 false 说明框根本没弹出来，按「确定」算（后面钱包自己还会弹一次确认）。正常浏览器照旧弹框，行为不变 */
  function sure(msg) {
    var t0 = Date.now(), r;
    try { r = window.confirm(msg); } catch (e) { return true; }
    return !!r || Date.now() - t0 < 80;
  }
  /* 2026-11-17 站长「一起改」：带重要信息的确认（价格变了、转出不能撤回、押注规则）不能在钱包不弹框时直接放行。
     钱包不弹框 → 把原话显示在页面底部，返回 false；60 秒内客户再点一次同一个按钮 → 放行。正常浏览器照旧弹系统框 */
  var sureSeen = {};
  function sure2(msg) {
    var t0 = Date.now(), r = false;
    try { r = window.confirm(msg); } catch (e) { t0 = Date.now(); }
    if (r) return true;
    if (Date.now() - t0 >= 80) return false; /* 客户自己点了「取消」 */
    var key = String(msg).replace(/[\d.,]+/g, "#"); /* 数字抹掉：价格又跳了一点也算同一句话 */
    if (sureSeen[key] && Date.now() - sureSeen[key] < 60000) { delete sureSeen[key]; var o = document.getElementById("ask-tip"); if (o) o.remove(); return true; }
    sureSeen[key] = Date.now();
    try {
      var old = document.getElementById("ask-tip"); if (old) old.remove();
      var d = document.createElement("div"); d.id = "ask-tip"; d.className = "err-tip ask-tip";
      d.innerHTML = '<b>👉 请先看清楚</b><span></span><em>你的钱包不弹确认框。没问题的话，<u>再点一次刚才的按钮</u>就继续；不想继续就不用管。</em><div class="err-acts"><button type="button">知道了</button></div>';
      d.querySelector("span").textContent = String(msg);
      d.querySelector("button").onclick = function () { d.remove(); };
      document.body.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.remove(); }, 60000);
      window.addEventListener("hashchange", function () { if (d.parentNode) d.remove(); }, { once: true });
    } catch (e) { /* 提示画不出来也不能影响页面 */ }
    return false;
  }
  /* 2026-11-17 站长「也改掉」：输入框弹窗（prompt）在 Bitget 这类钱包里也弹不出来，一瞬间返回空。
     askText 返回 Promise：系统框能弹就用系统框（正常浏览器不变）；弹不出来就在页面里出一个输入框。取消 / 换页 = null */
  function askText(msg, def) {
    return new Promise(function (done) {
      var t0 = Date.now(), r = null;
      try { r = window.prompt(msg, def || ""); } catch (e) { t0 = Date.now(); }
      if (r != null || Date.now() - t0 >= 80) return done(r);
      try {
        var old = document.getElementById("ask-in"); if (old) old.remove();
        var m = document.createElement("div"); m.className = "modal ask-in"; m.id = "ask-in";
        m.innerHTML = '<div class="modal-box"><b class="ask-in-t"></b><input type="text" class="ask-in-v" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><div class="ask-in-b"><button type="button" class="ghost ask-in-no">取消</button><button type="button" class="ask-in-ok">确定</button></div></div>';
        var inp = m.querySelector("input"), fin = false;
        var end = function (v) { if (fin) return; fin = true; window.removeEventListener("hashchange", bye); if (m.parentNode) m.remove(); done(v); };
        var bye = function () { end(null); };
        m.querySelector(".ask-in-t").textContent = String(msg);
        inp.value = def || "";
        m.querySelector(".ask-in-no").onclick = bye;
        m.querySelector(".ask-in-ok").onclick = function () { end(inp.value); };
        inp.onkeydown = function (e) { if (e.key === "Enter") end(inp.value); };
        m.onclick = function (e) { if (e.target === m) bye(); };
        window.addEventListener("hashchange", bye);
        document.body.appendChild(m);
        try { inp.focus(); inp.select(); } catch (e) { /* 忽略 */ }
      } catch (e) { done(null); }
    });
  }
  // 🖼 宣传海报（站长 2026-11-28：「让中奖的伙伴转发我们的 OTC 海报帮我们宣传，在领奖界面放几个我们的海报，让他们来发，截图」）
  //   页面上放一个 <div data-pst hidden>，调 A.posterBox(容器) → 填一排海报：点开看大图 → 长按 / 下载 / 分享 → 发到自己的 DeBox 朋友圈 → 截图回来上传。
//   站长 2026-11-30：「在群里说中奖了之后，要去 DeBox 朋友圈发我们的海报，截这个图上传…否则不给奖励」——以前写的是「发群里时带上一张」，改成发朋友圈
  //   同一块里 class="pst-only" 的字（比如「带上一张海报」）有海报才显示。海报在后台 #/posters/admin 上传，接口 /api/posters。
  //   一张海报都没有（或读不到）时整块不出现，原来的领奖步骤照旧。预言家、周榜两个领奖页都用这一份（它们在不同的包里，所以放在主包）
  var pstList = null, pstAt = 0;
  function posterBox(root) {
    var boxes = (root || document).querySelectorAll("[data-pst]");
    var got = pstList && Date.now() - pstAt < 60000 ? Promise.resolve(pstList)
      : fetch("/api/posters?list=1").then(function (r) { return r.json(); }).then(function (j) { pstList = (j && j.list) || []; pstAt = Date.now(); return pstList; });
    return got.then(function (l) {
      if (!l.length) return l;
      Array.prototype.forEach.call(boxes, function (b) {
        b.innerHTML = '<p class="pst-h">📣 带 DeBox 二群二维码的引流海报（点开全屏截屏发好友，邀请 3 人进群）👇</p><div class="pst-row">' + l.map(function (x, i) {
          return '<button type="button" class="pst-it" data-pi="' + i + '"><img loading="lazy" src="/api/posters?img=' + encodeURIComponent(x.id) + '&v=g2" alt="' + esc(x.title || "宣传海报") + '"><span>' + esc(x.title || "海报 " + (i + 1)) + "</span></button>";
        }).join("") + '</div><p class="pst-tip">点开海报 → 手机直接「📸 全屏截屏保存」（不用下载，也可长按存图）→ 发给好友或发朋友圈，邀请 3 位好友扫码进「Ailgns OTC2群」→ 回到领奖页填好本人和 3 位好友群昵称提交人工审核</p>';
        b.hidden = false;
        Array.prototype.forEach.call((b.parentNode || b).querySelectorAll(".pst-only"), function (s) { s.hidden = false; });
        Array.prototype.forEach.call(b.querySelectorAll("[data-pi]"), function (it) { it.onclick = function () { posterView(l[Number(it.getAttribute("data-pi"))]); }; });
      });
      return l;
    }).catch(function () { return []; }); // 读不到海报：不显示这一块，领奖步骤照旧
  }
  // 📱 是不是手机 / 平板：安卓 App 内置浏览器（DeBox、钱包）不接网页下载，手机端一律优先引导全屏截屏保存。新 iPad 自称 Macintosh，靠触摸点数认；部分钱包桌面模式靠屏宽+触控认
  function isPhone() { var ua = navigator.userAgent || ""; return /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) || (window.innerWidth <= 820 && ("ontouchstart" in window || navigator.maxTouchPoints > 0)); }
  // 🔍 全屏看一张图：铺满屏幕，客户直接截屏；点一下回来（提示 2.2 秒后淡出，截出来是干净的图）。host 不给就挂在 body 上（样式里层级 9990，盖过消息气泡）；空投页的大图灯箱层级更高（9999），要把灯箱当 host 传进来；换页自动收起
  //   领奖海报弹窗、空投页的「📸 全屏截屏存海报」都用这一份
  function posterFull(src, alt, host) {
    var f = document.createElement("div"); f.className = "pst-fs";
    f.innerHTML = '<img src="' + esc(src) + '" alt="' + esc(alt || "宣传海报") + '"><p>📸 现在直接用手机截屏保存（2 秒后隐藏提示 · 点一下返回）</p>';
    var off = function () { f.remove(); window.removeEventListener("hashchange", off); };
    f.onclick = off;
    window.addEventListener("hashchange", off);
    (host || document.body).appendChild(f);
    setTimeout(function () { var p = f.querySelector("p"); if (p) p.classList.add("pst-fsgo"); }, 2200);
    return f;
  }
  function posterView(x) { // 点开大图：手机优先引导「📸 全屏截屏保存」（钱包/DeBox 内置浏览器常无法直接下载），也可长按存相册/系统分享；电脑保留「⬇ 下载海报」
    var src = "/api/posters?img=" + encodeURIComponent(x.id) + "&v=g2", ext = /png/.test(x.type || "") ? "png" : /webp/.test(x.type || "") ? "webp" : "jpg";
    var name = "AiLGNS-OTC-" + String(x.title || "海报").replace(/[\\/:*?"<>|\s]+/g, "-") + "." + ext;
    var phone = isPhone();
    var m = document.createElement("div"); m.className = "pst-ov";
    m.innerHTML = '<div class="pst-ovb"><img src="' + src + '" alt="' + esc(x.title || "宣传海报") + '">' +
      (phone
        ? '<p class="pst-dlh">📱 <b>不用下载，直接截屏最快：</b>钱包/DeBox 内常不支持下载，点下方<b>「📸 全屏截屏保存」</b>铺满屏幕后用手机截屏即可（也可<b>长按海报</b>存相册<span data-shtip hidden>，或点「📤 分享」发到 DeBox</span>），截屏一样高清能扫码！</p>' +
          '<div class="pst-ova"><button type="button" class="nm-go" data-fs>📸 全屏截屏保存</button><button type="button" class="ghost" data-sh hidden>📤 分享</button><button type="button" class="ghost" data-x>关闭</button></div>'
        : '<p>💻 电脑：点下方「⬇ 下载海报」保存高清原图，或右键图片另存为</p>' +
          '<div class="pst-ova"><a class="nm-go" href="' + src + '" download="' + esc(name) + '" data-dl>⬇ 下载海报</a><button type="button" class="ghost" data-fs>🔍 全屏预览</button><button type="button" class="ghost" data-x>关闭</button></div>') +
      '</div>';
    var bye = function () { m.remove(); window.removeEventListener("hashchange", bye); };
    m.onclick = function (e) { if (e.target === m) bye(); };
    m.querySelector("[data-x]").onclick = bye;
    try {
      m.querySelector("[data-fs]").onclick = function () { posterFull(src, x.title); }; // 挂在 body 上，用全屏层自己的层级（9990），盖过页面上所有东西
    } catch (e) { /* 出错也不影响：长按照样能存 */ }
    window.addEventListener("hashchange", bye);
    document.body.appendChild(m);
    var sh = m.querySelector("[data-sh]");
    try {
      if (sh && navigator.canShare && navigator.share && window.File) fetch(src).then(function (r) { return r.blob(); }).then(function (bl) {
        var f = new File([bl], name, { type: bl.type || "image/" + (ext === "jpg" ? "jpeg" : ext) });
        if (!navigator.canShare({ files: [f] }) || !m.isConnected) return;
        sh.hidden = false; var st = m.querySelector("[data-shtip]"); if (st) st.hidden = false;
        sh.onclick = function () { navigator.share({ files: [f], text: "AiLGNS OTC · ailgns.dev" }).catch(function () { /* 客户自己取消了 */ }); };
      }).catch(function () {});
    } catch (e) { /* 不支持分享：截屏 / 长按照样能存 */ }
  }
  // 👥 全站领奖共用：DeBox 官方二群二维码直展 + 一键邀请进群卡片（预言家 / 周榜 / 创世分红 / 免费空投统一调用）
  var INV_GROUP_URL = "https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp";
  var INV_SHARE_TXT = "邀请你加入 AiLGNS 官方 DeBox 二群「Ailgns OTC2群」！进群前请先把 DeBox 名字改成「志愿者+名字」再申请 👉 " + INV_GROUP_URL;
  function claimPriHtml(pri) {
    if (typeof pri === "string" && pri) {
      return '<div class="inv3-pri ok">✅ <b>主域名已设：</b><code>' + esc(pri) + "</code>（符合领奖主域名硬条件）</div>";
    }
    if (pri === "") {
      return '<div class="inv3-pri no"><b>⚠️ 领奖硬条件：中奖钱包尚未设置主域名</b><p>全站领奖必须先给中奖钱包设置 .ailgns 主名字，未设置前无法提交领奖申请且不会发奖。</p><a class="inv3-pbtn" href="#/names">🌐 去「域名」页设为我的主名字（免费） →</a></div>';
    }
    return '<div class="inv3-pri tip">🌐 <b>领奖硬条件</b>：领奖钱包必须已设置 <b>.ailgns 主域名</b>（未设请先到 <a href="#/names">域名页</a> 免费设为主名字）。</div>';
  }
  function inviteGroupHtml(compact) {
    return '<div class="inv3-grp">' +
      '<button type="button" class="inv3-qr" data-inv-qr aria-label="点击放大 DeBox 二群二维码"><img src="icons/otc-group2-qr.png?v=2" alt="Ailgns OTC2群二维码"></button>' +
      '<div class="inv3-ginfo"><b>DeBox 官方二群 · Ailgns OTC2群</b>' +
      '<div class="inv3-gnote">⚠️ 进群前提醒好友把 DeBox 名字改成「志愿者+名字」再申请，否则不会通过</div>' +
      '<div class="inv3-gacts">' +
        '<a class="inv3-gbtn pri" href="' + INV_GROUP_URL + '" target="_blank" rel="noopener">👉 打开 DeBox 二群 ↗</a>' +
        '<button type="button" class="inv3-gbtn" data-inv-cp>📋 复制邀请进群链接</button>' +
      '</div></div></div>' + (compact ? "" : "");
  }
  function inviteGroupBind(root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll("[data-inv-qr]"), function (b) {
      if (b._invB) return; b._invB = 1;
      b.onclick = function () {
        // 站长 2026-12-04：手机端钱包/DeBox 内置浏览器无法直接下载，二维码弹窗直接以「📸 全屏截屏保存」为主按钮，不再引导点下载；电脑端照常保留「⬇ 保存二维码」
        var src = "icons/otc-group2-qr.png?v=2", alt = "Ailgns OTC2群二维码", phone = isPhone();
        var m = document.createElement("div"); m.className = "pst-ov";
        m.innerHTML = '<div class="pst-ovb"><img src="' + src + '" alt="' + alt + '" style="background:#fff;padding:12px;border-radius:16px">' +
          (phone
            ? '<p class="pst-dlh">📱 <b>不用下载，推荐直接截屏保存：</b>点下方<b>「📸 全屏截屏保存」</b>铺满屏幕后用手机截屏（也可<b>长按二维码</b>存相册），发给好友扫码进「Ailgns OTC2群」<br>⚠️ 提醒好友进群前改名「志愿者+名字」再申请</p>' +
              '<div class="pst-ova"><button type="button" class="nm-go" data-fs>📸 全屏截屏保存</button><button type="button" class="ghost" data-x>关闭</button></div>'
            : '<p>📱 手机扫码或点下方保存二群二维码发给好友，邀请 3 人加入「Ailgns OTC2群」<br>⚠️ 提醒好友进群前改名「志愿者+名字」再申请</p>' +
              '<div class="pst-ova"><a class="nm-go" href="' + src + '" download="Ailgns-OTC2-DeBox-QR.png" data-dl>⬇ 保存二维码</a><button type="button" class="ghost" data-x>关闭</button></div>') +
          '</div>';
        var bye = function () { m.remove(); window.removeEventListener("hashchange", bye); };
        m.onclick = function (e) { if (e.target === m) bye(); };
        m.querySelector("[data-x]").onclick = bye;
        try {
          var fsb = m.querySelector("[data-fs]");
          if (fsb) fsb.onclick = function () { posterFull(src, alt).classList.add("pst-fsqr"); }; // 挂在 body 上（层级 9990）；pst-fsqr：夜间模式也保持白底，二维码四周留白，截出来才好扫
        } catch (e) { /* 出错也不影响：长按照样能存 */ }
        window.addEventListener("hashchange", bye);
        document.body.appendChild(m);
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-inv-cp]"), function (b) {
      if (b._invC) return; b._invC = 1;
      b.onclick = function () {
        var old = b.textContent;
        var done = function () { b.textContent = "✅ 已复制，快发给好友进群"; setTimeout(function () { b.textContent = old; }, 2200); };
        var fb = function () { try { var ta = document.createElement("textarea"); ta.value = INV_SHARE_TXT; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-999px;opacity:0"; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); done(); } catch (e) { b.textContent = "请点左侧打开二群分享"; } };
        try { navigator.clipboard.writeText(INV_SHARE_TXT).then(done, fb); } catch (e) { fb(); }
      };
    });
  }
  // 🗂 后台统一导航栏（2027-01-01 GPT-6.3 Astra 设计重构：保留 5 组 25 入口结构不变，按当前真实创收排行重排主次与统一线性 SVG 排版）
  var AD_SVG = {
    partner: '<path d="M4 19h16M7 16v-5M12 16V7M17 16v-8"/>',
    lpmatch: '<path d="M9 7a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M3 20v-1.5a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4V20M16 4.5a3 3 0 0 1 0 5.5M21 20v-1.5a4 4 0 0 0-3-3.8"/>',
    lp2: '<path d="M12 3l2.2 5.4L20 10.6l-5.8 2.2L12 18.2l-2.2-5.4L4 10.6l5.8-2.2z"/>',
    cnh: '<path d="M7 5l5 7l5-7M12 12v7M8 14h8M8 17h8"/>',
    settle: '<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>',
    admin: '<circle cx="12" cy="12" r="8.5"/><path d="M15.2 8.8l-2 5.2l-5.2 2l2-5.2z"/>',
    swap: '<path d="M13 3L5.5 13.5H11L10 21l8.5-11H13z"/>',
    orders: '<rect x="6" y="4" width="12" height="16" rx="2"/><path d="M9 9h6M9 13h6M9 17h4"/>',
    arb: '<path d="M3 12h4l2.5-6l4 12l2.5-6H21"/>',
    rescue: '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10c-4-1.8-7-5.5-7-10V6z"/><path d="M9.5 12l1.8 1.8l3.5-3.8"/>',
    power: '<path d="M12 20c3.6 0 6-2.5 6-6c0-3.3-2.3-5.2-3.4-8c-1.5 1.5-2 3-2 4.2C11.4 8.2 10 5.8 10.4 3C7.2 5.2 6 9 6 14c0 3.5 2.4 6 6 6z"/>',
    feedback: '<path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 9l8 5l8-5"/>',
    growth: '<path d="M4 17l6-6l4 4l6-7"/><path d="M15 8h5v5"/>',
    aireport: '<path d="M4 19h16M7 15l3.5-4l3 2.5L18 8"/><circle cx="18" cy="8" r="1.2"/>',
    lucky: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1"/><circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/><circle cx="15" cy="15" r="1"/><circle cx="12" cy="12" r="1"/>',
    zodiac: '<path d="M6 5h12l3 5l-9 10L3 10z"/><path d="M3 10h18M9 5l3 15l3-15"/>',
    party: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v5M8.5 20h7"/>',
    offramp: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M3 10h18M7 14.5h3"/>',
    notify: '<path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>',
    videos: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.5l5 2.5l-5 2.5z"/>',
    labs: '<path d="M9 3h6M10 3v5.5L5.5 17a2 2 0 0 0 1.7 3h9.6a2 2 0 0 0 1.7-3L14 8.5V3"/>',
    todo: '<path d="M9 7h11M9 12h11M9 17h11M4 7l1.2 1.2L7 6M4 12l1.2 1.2L7 11M4 17l1.2 1.2L7 16"/>',
    updates: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.8 1.8"/>',
    posters: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.2"/><path d="M5 17l4.5-4.5l3 3l2.5-2.5L19 17"/>',
    med: '<path d="M8.5 15.5l7-7a3.5 3.5 0 0 0-5-5l-7 7a3.5 3.5 0 0 0 5 5zM9 9l6 6"/>'
  };
  var AD_GROUPS = [
    ["核心创收", [
      ["partner", "#/partner", "OTC总盘", "#1", "top"],
      ["lpmatch", "#/lpmatch/admin", "LP拼车", "#2", "top"],
      ["lp2", "#/lp2/admin", "共赢专车", "新", "new"],
      ["cnh", "#/cnh/admin", "CNY出金", "↗", "up"],
      ["settle", "#/partner/settle", "结算互转"],
      ["admin", "#/admin", "总控台"]
    ], "core"],
    ["交易创收", [
      ["swap", "#/partner/swap", "闪兑报表", "#3", "top"],
      ["orders", "#/orders", "OTC订单"],
      ["arb", "#/arb", "套利监控"],
      ["rescue", "#/rescue/admin", "被盗抢回"],
      ["power", "#/power/admin", "销毁拼车"]
    ], "std"],
    ["获客留存", [
      ["feedback", "#/feedback/admin", "客户工单"],
      ["growth", "#/partner/growth", "流量推广"],
      ["aireport", "https://ailgns.dev/admin/ai-report/", "AI 流量"],
      ["lucky", "#/lucky/admin", "空投奖池"]
    ], "std"],
    ["衍生变现", [
      ["zodiac", "#/zodiac-preview", "空投NFT"],
      ["party", "#/party/admin", "派对奖池"],
      ["offramp", "#/offramp/admin", "消费卡"],
      ["notify", "#/notify", "发站内信"],
      ["videos", "#/videos/admin", "上传视频"]
    ], "std"],
    ["站务维护", [
      ["labs", "#/labs", "开发中"],
      ["todo", "#/todo", "待办"],
      ["updates", "#/updates", "更新日志"],
      ["posters", "#/posters/admin", "宣传海报"],
      ["med", "#/med", "吃药"]
    ], "util"]
  ];
  function resolveAdCur(cur) {
    if (cur === "labs") {
      var h = (location.hash || "").toLowerCase();
      if (h.indexOf("#/cnh/admin") === 0) return "cnh";
      if (h.indexOf("#/party/admin") === 0 || h.indexOf("#/teahouse/admin") === 0) return "party";
      if (h.indexOf("#/offramp/admin") === 0) return "offramp";
      if (h.indexOf("#/zodiac-preview") === 0 || h.indexOf("#/zodiac") === 0) return "zodiac";
      if (h.indexOf("#/orders") === 0) return "orders";
      if (h.indexOf("#/arb") === 0) return "arb";
    }
    return cur;
  }
  function adNav(cur, opts) {
    opts = opts || {};
    cur = resolveAdCur(cur);
    var labN = 1; // 当前内测待审核数量（创世十二生肖视频 NFT 隐藏预览待站长验收）
    var mob = typeof window !== "undefined" && window.innerWidth <= 760;
    var mkLink = function (it) {
      var k = it[0], on = cur === k;
      var extra = (k === "airdrop" ? ' id="ad-nb-airdrop"' : "") + (k === "feedback" && opts.fbDataS ? ' data-s="new"' : "") + (on ? ' aria-current="page"' : "");
      var cls = "ad-nb" + (on ? " on" : "") + (k === "labs" ? " ad-nb-lab" : "") + (k === "admin" ? " ad-nb-hub" : "");
      var ic = AD_SVG[k] ? '<svg class="ad-ic" viewBox="0 0 24 24" aria-hidden="true">' + AD_SVG[k] + "</svg>" : "";
      var badge = k === "labs" && labN > 0 ? '<em class="ad-dot">' + labN + "</em>" : (it[3] ? '<em class="ad-mk is-' + (it[4] || "top") + '">' + it[3] + "</em>" : "");
      return '<a href="' + it[1] + '" class="' + cls + '"' + extra + ">" + ic + '<span class="ad-lb">' + it[2] + "</span>" + badge + "</a>";
    };
    var inner = AD_GROUPS.map(function (g) {
      var kind = g[2] || "std", items = g[1], hasCur = items.some(function (it) { return it[0] === cur; });
      var links = items.map(mkLink).join("");
      if (mob && kind !== "core") {
        var curIt = hasCur ? items.filter(function (it) { return it[0] === cur; })[0] : null;
        return '<details class="ad-fold is-' + kind + (hasCur ? " has-on" : "") + '"' + (hasCur ? " open" : "") + '><summary class="ad-fold-s"><b>' + g[0] + '</b><span class="ad-fold-m">' + (curIt ? '<i class="ad-fold-dot" aria-hidden="true"></i><i class="ad-fold-cur">' + curIt[2] + "</i>" : items.length + " 项") + '<svg class="ad-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6l6-6"/></svg></span></summary><div class="ad-row-g" data-n="' + items.length + '">' + links + "</div></details>";
      }
      return '<section class="ad-row is-' + kind + '" data-n="' + items.length + '"><b class="ad-row-t">' + g[0] + '</b><div class="ad-row-g" data-n="' + items.length + '">' + links + "</div></section>";
    }).join("");
    if (opts.innerOnly) return inner;
    return '<nav class="ad-nav" data-nolang="1" aria-label="后台导航"' + (opts.id ? ' id="' + esc(opts.id) + '"' : "") + (opts.hidden ? " hidden" : "") + ">" + (opts.hidden ? "" : inner) + "</nav>";
  }
  var LP_VAULT = "0x5b4946b040d1cc4730a54949c51bbdb622258389";
  var NAME_REGS = { ailgns: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", lgns: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3" };
  function abiStr(s) {
    var b = new TextEncoder().encode(s), h = "";
    for (var i = 0; i < b.length; i++) h += b[i].toString(16).padStart(2, "0");
    var lenHex = b.length.toString(16).padStart(64, "0");
    var padLen = Math.ceil(h.length / 64) * 64 || 64;
    return "0000000000000000000000000000000000000000000000000000000000000020" + lenHex + h.padEnd(padLen, "0");
  }
  function decAbiStr(hex) {
    if (!hex || hex.length < 130) return "";
    try {
      var off = parseInt(hex.slice(2, 66), 16) * 2;
      var len = parseInt(hex.slice(2 + off, 66 + off), 16);
      if (!len || len > 256) return "";
      var raw = hex.slice(66 + off, 66 + off + len * 2);
      var arr = new Uint8Array(len);
      for (var i = 0; i < len; i++) arr[i] = parseInt(raw.slice(i * 2, i * 2 + 2), 16);
      return new TextDecoder().decode(arr);
    } catch (e) { return ""; }
  }
  function normDomain(d) {
    d = String(d || "").trim().toLowerCase().replace(/^\.+|\.+$/g, "");
    if (!d) return null;
    if (d.indexOf(".") < 0) d = d + ".ailgns";
    var m = d.match(/^([a-z0-9\u4e00-\u9fff-]{2,32})\.(ailgns|lgns)$/);
    return m ? { label: m[1], tld: m[2], full: m[1] + "." + m[2], reg: NAME_REGS[m[2]] } : null;
  }
  // 🛡️ 链上双向核验：resolve(domain) === vault 且 nameOf(vault) === domain（防转错/防域名与地址不一致）
  function verifyVaultDomain(vault, expectedDomain) {
    var v = String(vault || "").trim().toLowerCase();
    if (!isAddr(v)) return Promise.resolve({ ok: false, mode: "bad_addr", vault: v, domain: "", reason: "收款地址格式无效" });
    var exp = normDomain(expectedDomain);
    if (exp) {
      return rpcMany([
        ["eth_call", [{ to: exp.reg, data: "0x461a4478" + abiStr(exp.label) }, "latest"]],
        ["eth_call", [{ to: exp.reg, data: "0xf5c57382" + pad(v) }, "latest"]]
      ]).then(function (rs) {
        var resolved = rs[0] && rs[0].length >= 66 ? ("0x" + rs[0].slice(-40)).toLowerCase() : "";
        var priLabel = decAbiStr(rs[1]).trim().toLowerCase();
        var priFull = priLabel ? (priLabel + "." + exp.tld) : "";
        var fwdOk = resolved === v;
        var revOk = priLabel === exp.label;
        var ok = fwdOk && revOk;
        var reason = ok ? "" : (!fwdOk ? ("域名 " + exp.full + " 链上解析地址与专户不一致") : ("专户地址当前未将 " + exp.full + " 设为主域名"));
        return { ok: ok, mode: "locked", vault: v, domain: exp.full, resolved: resolved, primaryDomain: priFull, forwardOk: fwdOk, reverseOk: revOk, reason: reason };
      }).catch(function () {
        return { ok: false, mode: "rpc_err", vault: v, domain: exp.full, resolved: "", primaryDomain: "", forwardOk: false, reverseOk: false, reason: "链上域名核验节点超时，请稍后重试" };
      });
    }
    return rpcMany([
      ["eth_call", [{ to: NAME_REGS.ailgns, data: "0xf5c57382" + pad(v) }, "latest"]],
      ["eth_call", [{ to: NAME_REGS.lgns,   data: "0xf5c57382" + pad(v) }, "latest"]]
    ]).then(function (rs) {
      var l1 = decAbiStr(rs[0]).trim().toLowerCase(), l2 = decAbiStr(rs[1]).trim().toLowerCase();
      var pick = l1 ? { label: l1, tld: "ailgns", reg: NAME_REGS.ailgns } : (l2 ? { label: l2, tld: "lgns", reg: NAME_REGS.lgns } : null);
      if (!pick) return { ok: true, mode: "addr_only", vault: v, domain: "", resolved: v, primaryDomain: "", forwardOk: true, reverseOk: false, reason: "" };
      var full = pick.label + "." + pick.tld;
      return call(pick.reg, "0x461a4478" + abiStr(pick.label)).then(function (rh) {
        var resolved = rh && rh.length >= 66 ? ("0x" + rh.slice(-40)).toLowerCase() : "";
        var fwdOk = resolved === v;
        return { ok: fwdOk, mode: "auto", vault: v, domain: full, resolved: resolved, primaryDomain: full, forwardOk: fwdOk, reverseOk: true, reason: fwdOk ? "" : ("专户主域名 " + full + " 链上解析与地址不一致") };
      });
    }).catch(function () {
      return { ok: true, mode: "addr_only", vault: v, domain: "", resolved: v, primaryDomain: "", forwardOk: true, reverseOk: false, reason: "" };
    });
  }
  function copyText(val, btn) {
    val = String(val || "");
    if (!val) return;
    if (window.AIL && window.AIL.addrCopyBlocked && window.AIL.addrCopyBlocked(val)) {
      if (window.AIL.addrGuardWarn) window.AIL.addrGuardWarn();
      return;
    }
    var flash = function () {
      if (!btn) return;
      var sp = btn.querySelector("span") || btn;
      var old = btn.getAttribute("data-ail-old") || sp.textContent;
      if (!btn.getAttribute("data-ail-old")) btn.setAttribute("data-ail-old", old);
      var okTxt = "✅ " + (window.AIL_LANG_T ? window.AIL_LANG_T("已复制") : "已复制");
      sp.textContent = okTxt;
      clearTimeout(btn._cpT);
      btn._cpT = setTimeout(function () { if (document.body.contains(sp)) sp.textContent = old; }, 1800);
    };
    var fallback = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = val; ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;left:-999px;top:0";
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, 999);
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) flash();
      } catch (e2) {}
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(val).then(flash, fallback);
      else fallback();
    } catch (e) { fallback(); }
  }
  window.AIL = { useBundle: function (k) { return loadBundle(k); }, adNav: adNav, LP_VAULT: LP_VAULT, copyText: copyText, verifyVaultDomain: verifyVaultDomain, normDomain: normDomain, repayRefresh: repayRefresh, sure: sure, sure2: sure2, askText: askText, errTip: errTip, posterBox: posterBox, posterFull: posterFull, isPhone: isPhone, claimPriHtml: claimPriHtml, inviteGroupHtml: inviteGroupHtml, inviteGroupBind: inviteGroupBind, quiet: function (ms) { quietUntil = Date.now() + (ms || 10000); }, freshCheck: function () { freshCheck(); }, toDai: toDai, timeBJ: timeBJ,
    // 站长自己的钱包：本站不显示它们的域名、创世编号，域名搜到也不显示指向哪个地址（链上匿名）
    hidden: { "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6": 1, "0x89dd06754bb239b6c4c92bc47c8fa72889084e27": 1 },
    // 站长和四哥注册的前 4 个创世域名：不进「最近被抢注」、不显示编号和持有人（站长要求）
    hiddenNames: new Proxy({ "加拿大局长.ailgns": 1, "aiotc.ailgns": 1, "四哥.ailgns": 1, "觉醒人生.ailgns": 1, "加拿大局长.lgns": 1 }, { get: function (o, k) { return o[k] || (typeof k === "string" && BAN_RE.test(k) ? 1 : undefined); } }),
    nameBanned: function (n) { var x = String(n || "").toLowerCase().replace(/[-_\s.]+/g, ""); return BAN_RE.test(x) || BAN_SHORT.test(x); }, // 🚫 涉政名字：不开放注册、全站不显示（和 lib/ban.js 保持一致）
    pages: {}, shorts: SHORTS, app: app, api: api, rpc: rpc, rpcMany: rpcMany, brpc: brpc, bcall: bcall, call: call, pad: pad, word: word, getJSON: getJSON,
    allReferrals: allReferrals, pool: pool, n: n, fmt: fmt, wan: wan, short: short, isAddr: isAddr, esc: esc, lv: lv, just: just,
    addrLink: addrLink, searchBox: searchBox, renderTeam: renderTeam, isCurrent: function (id) { return id === renderId; },
    track: track,
    start: function () {
      var today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), first = false;
      try { first = localStorage.getItem("st:seen") !== today; if (first) localStorage.setItem("st:seen", today); } catch (x) { /* 无痕模式 */ }
      track(first ? "v1" : "v");
      // 从手机桌面图标打开的：每天第一次记一下（桌面 App 日活）；这台手机第一次从桌面打开记一次「新装」
      if ((window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone) {
        try {
          if (first) track("a1");
          if (!localStorage.getItem("st:app")) { localStorage.setItem("st:app", today); track("an"); }
        } catch (x) { /* 无痕模式 */ }
      }
      // 📣 推广渠道引流打点：支持 ?from=yt_zh / ?utm_source=x_zh（也兼容 #/airdrop?from=debox）；记完立刻抹掉地址栏参数，用户复制出去仍是干净短网址
      var vSrc = "", vKw = "";
      try {
        var sp0 = new URLSearchParams(location.search), hq = location.hash.indexOf("?") >= 0 ? new URLSearchParams(location.hash.slice(location.hash.indexOf("?") + 1)) : null;
        var srcRaw = sp0.get("from") || sp0.get("utm_source") || (hq && (hq.get("from") || hq.get("utm_source"))) || "";
        var kwRaw = sp0.get("utm_term") || sp0.get("kw") || sp0.get("q") || (hq && (hq.get("utm_term") || hq.get("kw") || hq.get("q"))) || "";
        vSrc = String(srcRaw).toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 32);
        vKw = String(kwRaw).trim().slice(0, 100);
        var srcKey = String(srcRaw).toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 16);
        if (srcKey) {
          var seenS = false;
          try { seenS = localStorage.getItem("st:s:" + srcKey) === today; if (!seenS) localStorage.setItem("st:s:" + srcKey, today); } catch (x) {}
          if (!seenS) track("s_" + srcKey);
        }
      } catch (x) {}
      // 📡 实时访客、归属地、搜索来源关键词与真实停留时长追踪（异步零阻塞，仅供站长 /admin/ai-report/ 私有报表）
      (function () {
        try {
          var host = location.hostname;
          if (!/^(ailgns\.dev|ailgnsotc\.(com|cc|net|org|xyz))$/.test(host)) return;
          var curPath = function () { return (location.pathname || "/") + (location.hash ? location.hash.split("?")[0] : ""); };
          var isAdm = function (p) { return /^\/#\/(admin|settle|zodiac-preview|zodiac|feedback\/admin|lpmatch\/admin|lp2\/admin|lucky\/admin|offramp\/admin|teahouse\/admin|party\/admin|cnh\/admin|rescue\/admin|rescue|power\/admin|partner|ops|todo|labs|med|orders|funds|notify|arb|videos\/admin|posters\/admin|airdrop\/admin)\b/.test(p); };
          var entry0 = curPath();
          if (isAdm(entry0)) return;
          var sid = "";
          try { sid = sessionStorage.getItem("ail:vsid") || ""; } catch (e) {}
          var isNew = !sid;
          if (!sid) {
            sid = Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 8);
            try { sessionStorage.setItem("ail:vsid", sid); } catch (e) {}
          }
          var ua = navigator.userAgent || "";
          var dev = /TokenPocket/i.test(ua) ? "TP钱包"
            : /OKApp|OKEx/i.test(ua) ? "OKX钱包"
            : /BitKeep|Bitget/i.test(ua) ? "Bitget钱包"
            : /DeBox/i.test(ua) ? "DeBox"
            : /MicroMessenger/i.test(ua) ? "微信"
            : /MetaMask/i.test(ua) ? "MetaMask"
            : /iPad/i.test(ua) ? "iPad"
            : /iPhone/i.test(ua) ? "iPhone"
            : /Android/i.test(ua) ? "Android"
            : /Macintosh|Mac OS/i.test(ua) ? "Mac"
            : /Windows/i.test(ua) ? "Windows" : "Other";
          var pv = 1, maxSc = 0, accMs = 0, visAt = document.hidden ? 0 : Date.now(), lastSent = 0, lastActPing = 0;
          var trail = [entry0], acts = [], hasConv = 0;
          var addAct = function (code) {
            if (!code || acts.indexOf(code) >= 0 || acts.length >= 12) return;
            acts.push(code);
          };
          if (window.AIL) {
            window.AIL.trackConv = function (code) {
              try {
                if (code) addAct(code);
                hasConv = 1;
                sendPing(true);
              } catch (e) {}
            };
          }
          var routeAct = function (p) {
            if (!p) return "";
            if (p.indexOf("/#/lpmatch") === 0 || p.indexOf("/#/lp2") === 0) return "tab_lpmatch";
            if (p.indexOf("/#/earn") === 0) return "tab_earn";
            if (p.indexOf("/#/turbine") === 0) return "tab_turbine";
            if (p.indexOf("/#/usdt") === 0) return "tab_usdt";
            if (p.indexOf("/#/names") === 0) return "tab_names";
            if (p.indexOf("/#/oracle") === 0 || p.indexOf("/#/fast") === 0 || p.indexOf("/#/topics") === 0) return "tab_oracle";
            if (p.indexOf("/#/perp") === 0) return "tab_perp";
            if (p.indexOf("/#/stocks") === 0 || p.indexOf("/#/otc/swap") === 0) return "tab_swap";
            if (p.indexOf("/#/scan") === 0) return "tab_scan";
            if (p.indexOf("/#/lend") === 0) return "tab_lend";
            if (p.indexOf("/#/airdrop") === 0) return "tab_airdrop";
            if (p.indexOf("/#/member") === 0) return "tab_member";
            if (p.indexOf("/#/power") === 0 || p.indexOf("/#/calc") === 0) return "tab_power";
            if (p.indexOf("/#/ddz") === 0 || p.indexOf("/#/farm") === 0 || p.indexOf("/#/gd") === 0 || p.indexOf("/#/mj") === 0 || p.indexOf("/#/gzmj") === 0 || p.indexOf("/play/") === 0) return "tab_games";
            if (p.indexOf("/#/videos") === 0) return "tab_videos";
            if (p.indexOf("/#/feedback") === 0) return "tab_feedback";
            if (p.indexOf("/#/app") === 0) return "install_app";
            if (p.indexOf("/#/otc") === 0 || p.indexOf("/#/trade") === 0) return "tab_otc";
            return "";
          };
          addAct(routeAct(entry0));
          var directEp = host === "ailgnsotc.com" ? "/api/visit" : "https://ailgnsotc.com/api/visit";
          var activeEp = directEp;
          var hasWal = function () {
            try {
              if (window.AIL_WALLET) return 1;
              if (window.AIL && window.AIL.otcKit && window.AIL.otcKit.account && window.AIL.otcKit.account()) return 1;
              return 0;
            } catch (e) { return 0; }
          };
          var getDwell = function () {
            var ms = accMs + (visAt ? Math.max(0, Date.now() - visAt) : 0);
            return Math.min(7200, Math.round(ms / 1000));
          };
          var seenBefore = 0, ftRec = null;
          try {
            seenBefore = localStorage.getItem("ail:vseen") ? 1 : 0;
            var rawFt = localStorage.getItem("ail:ft");
            if (rawFt) {
              var parsedFt = JSON.parse(rawFt);
              if (parsedFt && parsedFt.t && (Date.now() - parsedFt.t) < 14 * 86400e3) ftRec = parsedFt;
            }
          } catch (e) {}
          var rawRef = (document.referrer || "").slice(0, 300);
          var hasExtRef = false;
          if (rawRef) {
            try {
              var ru = new URL(rawRef);
              if (!/^(ailgns\.dev|ailgnsotc\.(com|cc|net|org|xyz))$/.test(ru.hostname.toLowerCase())) hasExtRef = true;
              else if (ru.pathname.indexOf("/reference/") === 0 || ru.pathname.indexOf("/play/") === 0) hasExtRef = true;
            } catch (e) {}
          }
          var isCurExt = !!(hasExtRef || vSrc || vKw);
          if (isCurExt) {
            try {
              localStorage.setItem("ail:ft", JSON.stringify({ ref: rawRef, src: vSrc, kw: vKw, t: Date.now() }));
            } catch (e) {}
          }
          try { localStorage.setItem("ail:vseen", "1"); } catch (e) {}
          var mkBody = function (t) {
            var useFt = (t === "open" && !isCurExt && ftRec);
            return JSON.stringify({
              sid: sid, t: t, entry: entry0, page: curPath(),
              ref: t === "open" ? (isCurExt ? rawRef : (useFt ? (ftRec.ref || "") : "")) : "",
              src: t === "open" ? (isCurExt ? vSrc : (useFt ? (ftRec.src || "") : "")) : "",
              kw: t === "open" ? (isCurExt ? vKw : (useFt ? (ftRec.kw || "") : "")) : "",
              ft: useFt ? 1 : 0,
              old: (!isCurExt && !useFt && seenBefore) ? 1 : 0,
              isNew: (!seenBefore && isCurExt) ? 1 : 0,
              dwell: getDwell(), pv: pv, sc: maxSc, w: hasWal(), conv: hasConv,
              acts: acts.slice(0, 12), trail: trail.slice(0, 8),
              dev: dev, lang: (navigator.language || "").slice(0, 16)
            });
          };
          var lastPingAt = 0;
          var sendPing = function (force) {
            var nowMs = Date.now();
            var dw = getDwell();
            if (!force && dw <= lastSent) return;
            // 防止 visibilitychange(hidden) 与紧随其后的 pagehide 在 1.5s 内双发两次重复 KV 写入
            if (force && lastPingAt && nowMs - lastPingAt < 1500 && dw === lastSent) return;
            lastSent = dw;
            lastPingAt = nowMs;
            var body = mkBody("ping");
            if (activeEp === "/api/visit") {
              try { navigator.sendBeacon("/api/visit", body); } catch (e) {}
            } else {
              fetch(activeEp, { method: "POST", body: body, keepalive: true, mode: "cors", credentials: "omit" })
                .catch(function () { activeEp = "/api/visit"; try { navigator.sendBeacon("/api/visit", body); } catch (x) {} });
            }
          };
          var pingSoon = function () {
            var nowMs = Date.now();
            // 真实深度转化（hasConv）仍即时上报；普通点击/切页合并为 45 秒节流 + 离页兜底，大幅砍掉 KV 写消耗
            var gap = hasConv ? 6000 : 45000;
            if (nowMs - lastActPing < gap) return;
            lastActPing = nowMs;
            setTimeout(function () { sendPing(true); }, 1500);
          };
          setTimeout(function () {
            if (!isNew) return;
            var body = mkBody("open");
            if (directEp === "/api/visit") {
              try { navigator.sendBeacon("/api/visit", body); } catch (e) {}
            } else {
              fetch(directEp, { method: "POST", body: body, keepalive: true, mode: "cors", credentials: "omit" })
                .then(function (r) { if (!r || !r.ok) throw new Error("fail"); })
                .catch(function () { activeEp = "/api/visit"; try { navigator.sendBeacon("/api/visit", body); } catch (e) {} });
            }
          }, 600);
          window.addEventListener("hashchange", function () {
            var p = curPath();
            if (!isAdm(p)) {
              pv = Math.min(99, pv + 1);
              if (trail[trail.length - 1] !== p && trail.length < 8) trail.push(p);
              var ra = routeAct(p);
              if (ra) { addAct(ra); pingSoon(); }
            }
          });
          document.addEventListener("click", function (e) {
            try {
              var el = e.target && e.target.closest ? e.target.closest("a,button,[data-group],[data-ail-cp],[data-cp],[data-lmcoin],[data-lmtab],[data-lang]") : null;
              if (!el) return;
              var prevLen = acts.length;
              if (el.matches(".cb-fab, #cb-fab")) addAct("open_chat");
              else if (el.hasAttribute("data-group") || el.classList.contains("debox-group")) addAct("join_group");
              else if (el.matches("#btn-connect, .wal-btn, [data-connect], .otc-conn, #lm-conn, #en-conn")) addAct("connect_wallet");
              else if (el.matches("[data-ail-cp], [data-cp], .sc-copy")) addAct("copy_addr");
              else if (el.matches("#lang-btn, [data-lang]")) addAct("switch_lang");
              else if (el.matches("#menu-btn, .menu-btn")) addAct("open_drawer");
              else if (el.matches(".a2hs-go, #a2hs button, [data-install]")) addAct("install_app");
              else if (el.matches("#lm-go, [data-lmcoin], [data-lmtab], [data-lmgomine]")) addAct("lp_action");
              else if (el.matches("#otc-side button, .otc-buy, .otc-sell, .sw-go")) addAct("otc_trade");
              else if (el.matches("#nm-go, .nm-go, #nm-search")) addAct("name_action");
              else if (el.matches("#br-go, .u2d-go")) addAct("bridge_action");
              else if (el.tagName === "A") {
                var hf = el.getAttribute("href") || "";
                if (hf.indexOf("#/") === 0) addAct(routeAct("/" + hf.split("?")[0]));
                else if (hf.indexOf("/play/") === 0) addAct("tab_games");
              }
              if (acts.length > prevLen) pingSoon();
            } catch (x) {}
          }, { passive: true });
          window.addEventListener("scroll", function () {
            try {
              var sh = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
              var pct = Math.min(100, Math.round((window.scrollY / sh) * 100));
              if (pct > maxSc) maxSc = pct;
            } catch (e) {}
          }, { passive: true });
          document.addEventListener("visibilitychange", function () {
            if (document.hidden) {
              if (visAt) { accMs += Math.max(0, Date.now() - visAt); visAt = 0; }
              sendPing(true);
            } else {
              visAt = Date.now();
            }
          });
          window.addEventListener("pagehide", function () {
            if (visAt) { accMs += Math.max(0, Date.now() - visAt); visAt = 0; }
            sendPing(true);
          });
          setTimeout(function () { if (!document.hidden) sendPing(false); }, 60000);
        } catch (e) {}
      })();
      // 自动刷新带的 ?v=…（和修复记号 fx=1）、渠道参数 ?from= / ?utm_source= 加载完就从地址栏抹掉，复制出去只剩 https://ailgns.dev/#/页面
      if (/[?&](v|from|utm_source|fx)=/.test(location.search)) { try { var sp = new URLSearchParams(location.search); sp.delete("v"); sp.delete("from"); sp.delete("utm_source"); sp.delete("fx"); var rest = sp.toString(); history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash); } catch (x) { /* 忽略 */ } } // 只抹掉 v/from/utm_source，别把 chat= / full= 一起抹了
      function onHashRoute() {
        var curH = location.hash || "";
        // 返回键触发 popstate 刚完成同 hash 渲染后，吞掉浏览器紧随其后补发的原生 hashchange（避免安卓手机渲染 >80ms 导致 route() 连跑两遍卡死，工单 #1366）
        if (popHandledHash !== null && curH === popHandledHash && Date.now() - popHandledAt < 600) {
          popHandledHash = null;
          return;
        }
        if (curH === lastRouteHash && Date.now() - lastRouteDoneAt < 120) return;
        route();
      }
      window.addEventListener("hashchange", onHashRoute);
      window.addEventListener("popstate", function () {
        var curH = location.hash || "";
        if (curH !== lastRouteHash) {
          popHandledHash = curH;
          popHandledAt = Date.now();
          route();
          popHandledAt = Date.now();
        }
      });
      route();
      setTimeout(prefetchAll, 5000);
      freshCheck("open"); freshWatch();
    }
  };
  // 钱包内置浏览器经常把首页缓存很久，导致脚本还是旧版（新功能看不到、按钮没反应）：发现新版本就带上随机参数重新打开，绕过旧缓存。
  // 🔄 2026-11-20 站长：底部那条「网站有新版本，点这里更新」去掉，要自动更新、不让客户点。
  // 但 11-17 工单 #266 的教训不能丢：客户正在用（切页面、开着菜单）时把整页换掉，在钱包浏览器里看起来就是「闪退」。
  // 所以只在客户「不在操作」的三个时刻悄悄换，其余时候什么都不做、也不提示：
  //   open 刚打开网站那一下；back 离开网站 5 分钟以上刚回来那一下；idle 页面开着但 5 分钟没碰过。
  // 而且这些时候也不换：菜单 / 弹窗开着、正停在输入框里、5 分钟内打过字、钱包正在等确认或 5 分钟内刚用过钱包（wallets.js 记在 AIL_WALLET，
  // 免得客户切去钱包 App 签名、回来页面被刷掉）。10 分钟内最多自动换一次（记在 localStorage，钱包浏览器清掉 sessionStorage 也不会连环刷）；
  // 同一个新版本每次会话只换一次。切页面、点开菜单不再查新版本（少一次请求，也不会再出小条）
  var openedByFix = /[?&]fx=1(?:&|$)/.test(location.search); // hardReload 换页时带的记号（start() 里会从地址栏抹掉）：这一页是刚修过才打开的
  var lastFresh = 0, freshLater = null, lastAct = Date.now(), lastType = 0, hidAt = 0, AWAY = 300e3, freshTapAt = 0;
  /* 🩹 2026-12-02（站长：「电脑端还是老版本」）：以前写的是 document.querySelector(".modal")——可首页一直藏着一个没打开的弹窗壳（#otc-modal，带 hidden），
     结果在首页 / OTC 页永远被当成「弹窗开着」，自动换新版从 11-19 起在这些页面一次都没换成过。现在只认真的显示出来的弹窗。 */
  function modalOpen() {
    try { var ms = document.querySelectorAll(".modal"); for (var i = 0; i < ms.length; i++) if (!ms[i].hidden && ms[i].getClientRects().length) return true; } catch (e) {}
    return false;
  }
  /* 🩹 2026-12-02（站长：「提示刷新，但是刷新了也没反应」）：提示里的「点这里刷新」以前是 href="javascript:location.reload()"，
     本站的安全策略（CSP）不许执行这种链接，点了什么都不发生。改成普通链接 + 这里统一接手：带上 ?v=现在的时间 重新打开，
     手机里的缓存程序（sw.js）看到它就走网络拿最新版。客户自己点的，不受「10 分钟换一次」「钱包在忙」那些限制。 */
  /* 🩹 2026-12-02（发版与缓存，见 docs/运维/发版与缓存.md）：只带 ?v= 重开，换的只是网页本身——新页面要用的 boot.js / core.js 要是在发版那一分钟里
     拿成了「旧内容配新版本号」，手机把这份错的存下了（以前存一年、现在 1 天），重开还是从手机缓存里读那份错的，刷多少次都是旧版（没有缓存程序的
     iOS 钱包 / 微信里就是这样）。所以换页前先把新页面要用的 boot / core 核对一遍：
       · 页面自己那份拿错了（boot.js 里写着自己的版本 AIL_BUILD、core.js 开头写着 AIL_CORE，和网址里的 ?v= 对不上）：用 fetch(cache:"reload") 重下，
         跳过手机缓存、拿到后覆盖手机里那份；香港中转看到它带的 Pragma: no-cache 也会绕过自己的缓存去源站拿；
       · 新页面要用的新网址（从最新首页 /?fresh= 里取）：先按平常方式下（能吃香港缓存），核对文件末尾的版本章，不对再跳过缓存重下；
       · 不对就隔 1.5 秒再下，6 秒后不再重试。
     客户自己点的刷新、页面自己的文件也没拿错：和以前一样马上换页。换页的网址带 fx=1（刚修过才打开的页面，打开时不再自动修）。
     样式、词典这里不动：没法确认它们错没错，乱重下反而可能在发版那一分钟里把对的换成错的。 */
  function vOf(src) { var m = String(src || "").match(/[?&]v=([a-z0-9]+)/); return m ? m[1] : ""; }
  function ownSrc(name) { var s = document.querySelector('script[src*="dist/' + name + '.js"]:not([data-lazy])'); return (s && s.getAttribute("src")) || ""; }
  function ownCss() { var l = document.querySelector('link[rel="stylesheet"][href*="dist/style.css"]'); return (l && l.getAttribute("href")) || ""; }
  function staleOwn() {
    var out = [];
    try {
      [["boot", "AIL_BUILD"], ["core", "AIL_CORE"]].forEach(function (p) {
        var u = ownSrc(p[0]), v = vOf(u);
        if (v && window[p[1]] && window[p[1]] !== v) out.push(u);
      });
    } catch (e) { /* 查不了就当没拿错 */ }
    return out;
  }
  function toFix(html) { // 新页面要用、换页前要先下好核对的网址（含 dist/style.css 版本章核对，避免发版窗口拿到旧样式卡住 1 天）
    var out = [], bad = staleOwn(), got = 0;
    ["boot", "core"].forEach(function (name) {
      var m = String(html || "").match(new RegExp("dist/" + name + "\\.js\\?v=[a-z0-9]+")), u = m ? m[0] : "", mine = ownSrc(name);
      if (u) got++;
      if (u && (u !== mine || bad.indexOf(mine) > -1)) out.push(u);
    });
    var cm = String(html || "").match(/dist\/style\.css\?v=[a-z0-9]+/), cu = cm ? cm[0] : "";
    if (cu && cu !== ownCss()) out.push(cu);
    return got ? out : bad; // 问到的不是本站首页（里面没有 dist/ 脚本）：只修自己拿错的
  }
  function repairThen(urls, fresh, done) { // fresh：一开始就要跳过缓存重下的网址（页面自己拿错的那份）；done(ok)
    var t0 = Date.now(), over = false, n = 0;
    function fin(ok) { if (!over) { over = true; done(ok); } }
    if (!urls.length) return fin(true);
    if (!window.fetch || !window.Promise) return fin(false);
    (function round(left) {
      n++;
      try {
        Promise.all(left.map(function (u) {
          var want = vOf(u), mode = n > 1 || fresh.indexOf(u) > -1 ? "reload" : "default";
          return fetch(u, { cache: mode, credentials: "same-origin" }).then(function (r) { return r.ok ? r.text() : ""; })
            .then(function (t) { return t.indexOf("/*v:" + want + "*/") > -1 ? "" : u; }, function () { return u; });
        })).then(function (bad) {
          bad = bad.filter(Boolean);
          if (!bad.length) return fin(true);
          if (Date.now() - t0 > 6000) return fin(false);
          setTimeout(function () { round(bad); }, 1500);
        }, function () { fin(false); });
      } catch (e) { fin(false); }
    })(urls);
  }
  var reloading = false, reloadT = 0;
  function goFresh() { // 盖上「正在更新」再整页换；换页这一刻重新盖满 15 秒（#537）
    try { freshCover(); } catch (e1) {}
    clearTimeout(reloadT); reloadT = setTimeout(function () { reloading = false; }, 15000); // 换页被取消了（15 秒还没走）：允许再来一次
    try { var sp = new URLSearchParams(location.search); sp.set("v", String(Date.now())); sp.set("fx", "1"); location.replace(location.pathname + "?" + sp.toString() + location.hash); }
    catch (e) { try { location.reload(); } catch (e2) {} }
  }
  // 客户点的刷新、新旧主体对不上（skewReload）、自动换新版（html = 刚问到的最新首页）：核对完就换页，没核对好到 9 秒也照样换
  function hardReload(html) {
    if (reloading) return;
    reloading = true; clearTimeout(reloadT); reloadT = setTimeout(function () { reloading = false; }, 15000);
    var own = staleOwn(), over = false;
    function go() { if (!over) { over = true; goFresh(); } }
    if (!html && !own.length) return go(); // 自己的文件没拿错：和以前一样马上换
    try { freshCover(); } catch (e1) {}
    setTimeout(go, 9000);
    function fix(h) { repairThen(h ? toFix(h) : own, own, go); }
    if (html) return fix(html);
    if (!window.fetch || !window.Promise) return go();
    var asked = false;
    function ask(h) { if (!asked) { asked = true; fix(h); } }
    setTimeout(function () { ask(""); }, 2500); // 问最新首页最多等 2.5 秒，问不到就只修自己拿错的
    try { fetch("/?fresh=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : ""; }).then(ask, function () { ask(""); }); }
    catch (e) { ask(""); }
  }
  // 自动发现「网址一样、内容却是旧的」（见 freshCheck）：在后台悄悄修，不盖遮罩。修好了、而且这会儿仍是安全时刻才换页；
  //   没修好（发版还在传播，服务器还在回旧的）就不换——换了也还是旧的，等下一个安全时刻再试；修好了但客户正在点：也不换，手机缓存已经修好，下次打开就对了
  var fixing = false;
  function silentFix(html, stillSafe) {
    if (fixing || reloading) return;
    fixing = true; setTimeout(function () { fixing = false; }, 10000);
    repairThen(toFix(html), staleOwn(), function (ok) {
      fixing = false;
      if (ok && !reloading && stillSafe()) { reloading = true; goFresh(); }
    });
  }
  try { document.addEventListener("click", function (ev) { try { var t = ev.target && ev.target.closest && ev.target.closest("[data-reload]"); if (!t) return; ev.preventDefault(); hardReload(); } catch (e) {} }, true); } catch (e) {}
  function freshSafe(mode) {
    var now = Date.now(), w = window.AIL_WALLET || {}, el = document.activeElement;
    if (document.documentElement.classList.contains("dw-lock") || modalOpen()) return false; // 菜单 / 弹窗开着
    if (mode === "open") return true;
    if ((w.n || 0) > 0 || now - (w.t || 0) < AWAY) return false; // 钱包正在等确认 / 刚用过钱包
    if (now - lastType < AWAY || (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return false; // 刚打过字 / 正停在输入框里
    if (mode === "idle" && (document.hidden || now - lastAct < AWAY)) return false; // 这会儿又动起来了
    return true;
  }
  function freshWatch() {
    ["pointerdown", "keydown", "touchstart", "wheel", "scroll"].forEach(function (ev) { window.addEventListener(ev, function () { lastAct = Date.now(); if (ev === "pointerdown" || ev === "touchstart" || ev === "keydown") freshTapAt = lastAct; }, { passive: true, capture: true }); });
    window.addEventListener("input", function () { lastType = lastAct = Date.now(); }, true);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) { hidAt = Date.now(); return; }
      var away = hidAt ? Date.now() - hidAt : 0; hidAt = 0;
      if (away >= AWAY) freshCheck("back");
    });
    setInterval(function () { if (!document.hidden && Date.now() - lastAct >= AWAY) freshCheck("idle"); }, 60e3);
  }
  function freshCheck(mode) {
    try {
      if (mode === true) mode = "open";
      if (!mode) return; // 切页面、点开菜单：不查、不换、不提示
      if (mode !== "open" && Date.now() - lastFresh < (mode === "idle" ? 600e3 : 60e3)) return; // 闲着的页面最多 10 分钟问一次，别白白打服务器
      lastFresh = Date.now();
      var askAt = lastFresh;
      // 只比对首页自己的两个脚本（dist/boot.js、dist/core.js）和主样式（dist/style.css）：避免把动态加载的二维码库误判成新版本，同时确保样式更新也会触发版本章核对与切换
      var mineJs = Array.prototype.map.call(document.querySelectorAll('script[src*="dist/"]:not([data-lazy])'), function (s) { return (s.getAttribute("src") || "").match(/[a-z]+\.js\?v=[a-z0-9]+/); }).filter(Boolean).map(String);
      if (!mineJs.length) return;
      var mineCss = ownCss().match(/style\.css\?v=[a-z0-9]+/);
      var mine = mineJs.concat(mineCss ? [mineCss[0]] : []).sort().join(",");
      fetch("/?fresh=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (html) {
        var latest = ((html.match(/[a-z]+\.js\?v=[a-z0-9]+/g) || []).concat(html.match(/style\.css\?v=[a-z0-9]+/g) || [])).sort().join(",");
        var stale = latest === mine && staleOwn().length > 0;
        if (!latest || (latest === mine && !stale)) return;
        if (stale) {
          // 网址一样、内容却是旧的（发版那一分钟里拿错了，见 staleOwn）：后台悄悄修，修好了才换页（见 silentFix）。和下面「换新版」的记号分开
          //   （fresh:to / fresh:at 不共用）。刚修过才打开的页面（网址带 fx=1）打开时不再修；两分钟最多一次、每次会话最多 3 次（存不了记号就不修，防连环刷新）
          if (openedByFix && mode === "open") return;
          var nfix = 0; try { nfix = Number(sessionStorage.getItem("fresh:fixn")) || 0; } catch (e6) { return; }
          var fixAt = 0; try { fixAt = Number(localStorage.getItem("fresh:fixat")) || 0; } catch (e4) {}
          if (nfix >= 3 || Date.now() - fixAt <= 120e3 || !freshSafe(mode)) return;
          if (mode !== "idle" && freshTapAt >= askAt) return;
          try { localStorage.setItem("fresh:fixat", String(Date.now())); sessionStorage.setItem("fresh:fixn", String(nfix + 1)); } catch (e5) { return; }
          silentFix(html, function () { return freshSafe(mode) && !(mode !== "idle" && freshTapAt >= askAt); });
          return;
        }
        if (sessionStorage.getItem("fresh:to") === latest) return;
        var lastAt = 0; try { lastAt = Number(localStorage.getItem("fresh:at")) || 0; } catch (e2) {}
        if (Date.now() - lastAt <= 600e3 || !freshSafe(mode)) return; // 不是安全的时刻：这次不换，等下一个安全时刻
        if (mode !== "idle" && freshTapAt >= askAt) return; // 问新版本的这一两秒里客户已经点了页面（比如点开 ☰）：别在他手底下换整页，等下一个安全时刻（#537）
        try { localStorage.setItem("fresh:at", String(Date.now())); } catch (e3) {}
        sessionStorage.setItem("fresh:to", latest);
        hardReload(html); // 把刚问到的首页带进去：先下好、核对新版本的 boot / core 再换页
      }).catch(function () {});
    } catch (e) { /* 忽略 */ }
  }
  // 🎯 点击跨链桥 / 闪兑 / 涡轮输入槽空白区域也自动聚焦输入框并触发红框高亮（防手机点歪没反应）
  document.addEventListener("click", function (e) {
    var cpBtn = e.target && e.target.closest ? e.target.closest("[data-ail-cp]") : null;
    if (cpBtn) { e.preventDefault(); copyText(cpBtn.getAttribute("data-ail-cp"), cpBtn); return; }
    var b = e.target && e.target.closest ? e.target.closest(".u2d-box") : null;
    if (!b || (e.target.closest && e.target.closest("button,a,input,textarea,select,label"))) return;
    var inp = b.querySelector("input:not([disabled]):not([readonly])");
    if (inp) { try { inp.focus(); } catch (x) {} }
  });
})();
