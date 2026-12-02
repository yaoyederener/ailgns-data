// ⚡ 算力代抢 · 代理后台（配套 power-agent.html）。只检查地址、调 /api/power-list，不碰私钥。
(function () {
  "use strict";
  var RPCS = ["https://rpc.anubispace.org", "https://rpc2.anubispace.org", "https://rpc3.anubispace.org"];
  var GATE = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b";   // 官方算力合约
  var LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";   // LGNS（9 位小数）
  var DELEGATE = "0x28ccd6a92bb70cb08d9180ccaeb9ebc513916eea"; // 本项目委托合约（客户授权后钱包应指向它）
  var BURN = "0xffa6b88a" + (500n * 10n ** 9n).toString(16).padStart(64, "0");
  var $ = function (id) { return document.getElementById(id); };
  var key = "";

  function pad(a) { return a.toLowerCase().replace("0x", "").padStart(64, "0"); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function rpc(method, params, i) {
    i = i || 0;
    return fetch(RPCS[i], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j.error) { var e = new Error(j.error.message || "节点报错"); e.rpc = 1; throw e; } return j.result; })
      .catch(function (e) { if (!e.rpc && i < RPCS.length - 1) return rpc(method, params, i + 1); throw e; });
  }
  function api(body) {
    return fetch("/api/power-list", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.assign({ key: key }, body)) })
      .then(function (r) { return r.json(); });
  }
  function nextOpen() { // 下一次北京时间 11:59:00（Unix 秒）
    var now = Date.now(), d = new Date(now + 8 * 3600e3);
    var t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 11, 59, 0) - 8 * 3600e3;
    if (t < now) t += 86400e3;
    return Math.floor(t / 1000);
  }
  function fmt(n, d) { return Number(n).toLocaleString("zh-CN", { maximumFractionDigits: d == null ? 2 : d }); }

  // 检查一个地址：授权了吗、LGNS 够吗、有资格吗。返回 { a, ready, reason }
  function checkOne(a) {
    var open = nextOpen();
    return Promise.all([
      rpc("eth_getCode", [a, "latest"]),
      rpc("eth_call", [{ to: LGNS, data: "0x70a08231" + pad(a) }, "latest"]),
      rpc("eth_call", [{ to: LGNS, data: "0xdd62ed3e" + pad(a) + pad(GATE) }, "latest"]),
      rpc("eth_call", [{ from: a, to: GATE, data: BURN, gas: "0x61a80" }, "latest", {}, { time: "0x" + open.toString(16) }]).then(function () { return ""; }, function (e) { return e.message || "" })
    ]).then(function (r) {
      var code = String(r[0]).toLowerCase(), lg = Number(BigInt(r[1])) / 1e9, al = BigInt(r[2]), sim = r[3];
      var deleg = code.indexOf("0xef0100") === 0 ? "0x" + code.slice(8, 48) : null;
      var probs = [];
      if (deleg !== DELEGATE) probs.push(deleg ? "挂的是别的委托" : (code === "0x" || code === "0x0" ? "还没授权" : "是合约，不是普通钱包"));
      if (lg < 500) probs.push("LGNS 只有 " + fmt(lg, 1) + "（要 ≥500）");
      if (al < 500n * 10n ** 9n) probs.push("没授权 LGNS 给算力合约");
      if (/stake below minimum/.test(sim)) probs.push("质押不够 2 万 LGNS，没资格");
      else if (/already burned this epoch/.test(sim)) probs.push("本周已抢过（授权和资格都OK）");
      else if (sim && !/not open today/.test(sim)) probs.push("模拟失败：" + sim.slice(0, 40));
      var ready = deleg === DELEGATE && lg >= 500 && al >= 500n * 10n ** 9n && (!sim || /not open today|already burned/.test(sim));
      return { a: a, ready: ready, reason: probs.length ? probs.join("；") : "✅ 一切就绪，可加入", lgns: lg };
    }).catch(function (e) { return { a: a, ready: false, reason: "查询出错：" + (e.message || e).slice(0, 40) }; });
  }

  function doCheck() {
    var raw = $("addrs").value.match(/0x[0-9a-fA-F]{40}/g) || [];
    var list = [...new Set(raw.map(function (x) { return x.toLowerCase(); }))];
    if (!list.length) { $("checkOut").innerHTML = '<p class="bad">没找到有效地址（要 0x 开头的 42 位地址）</p>'; return; }
    $("btnCheck").disabled = true; $("btnCheck").textContent = "检查中…";
    $("checkOut").innerHTML = '<p class="muted">正在逐个查链…（' + list.length + ' 个）</p>';
    Promise.all(list.map(checkOne)).then(function (res) {
      var rows = res.map(function (r, i) {
        return '<tr><td><input type="checkbox" class="pick" data-a="' + r.a + '"' + (r.ready ? " checked" : "") + '></td>' +
          '<td class="addr">' + esc(r.a) + '</td><td class="' + (r.ready ? "ok" : "bad") + '">' + esc(r.reason) + "</td></tr>";
      }).join("");
      var n = res.filter(function (r) { return r.ready; }).length;
      $("checkOut").innerHTML = '<table><tr><th></th><th>地址</th><th>情况</th></tr>' + rows + "</table>" +
        '<div class="row" style="margin-top:10px"><button class="big" id="btnAdd" type="button" style="margin:0">加入勾选的（' + n + ' 个就绪）</button>' +
        '<span class="muted" id="addMsg"></span></div>';
      $("btnAdd").addEventListener("click", doAdd);
    }).catch(function (e) { $("checkOut").innerHTML = '<p class="bad">出错：' + esc(e.message || e) + "</p>"; })
      .then(function () { $("btnCheck").disabled = false; $("btnCheck").textContent = "检查资格"; });
  }

  function doAdd() {
    var picks = [].slice.call(document.querySelectorAll(".pick:checked")).map(function (c) { return c.getAttribute("data-a"); });
    if (!picks.length) { $("addMsg").textContent = "没勾选"; return; }
    $("btnAdd").disabled = true; $("addMsg").textContent = "提交中…";
    api({ action: "addmany", list: picks }).then(function (j) {
      if (j.error) { $("addMsg").innerHTML = '<span class="bad">失败：' + esc(j.error) + "</span>"; }
      else { $("addMsg").innerHTML = '<span class="ok">已加入 ' + j.n + " 个</span>"; $("addrs").value = ""; $("checkOut").innerHTML = ""; loadList(); }
    }).catch(function (e) { $("addMsg").innerHTML = '<span class="bad">出错：' + esc(e.message || e) + "</span>"; })
      .then(function () { if ($("btnAdd")) $("btnAdd").disabled = false; });
  }

  function loadList() {
    fetch("/api/power-list?list=1&key=" + encodeURIComponent(key)).then(function (r) { return r.json(); }).then(function (j) {
      if (j.error) { $("listOut").innerHTML = '<p class="bad">读取失败：' + esc(j.error) + "</p>"; return; }
      var L = j.list || [];
      var on = L.filter(function (x) { return x.on; }).length;
      $("listSummary").textContent = "共 " + L.length + " 个客户，其中 " + on + " 个在抢。服务器每天 11:57 自动逐个检查并抢，小号 Gas 不够会自动停。";
      if (!L.length) { $("listOut").innerHTML = '<p class="muted">名单是空的</p>'; return; }
      $("listOut").innerHTML = '<table><tr><th>地址</th><th>状态</th><th>加入时间</th><th>操作</th></tr>' + L.map(function (x) {
        var d = x.added ? new Date(x.added).toLocaleDateString("zh-CN") : "—";
        return '<tr><td class="addr">' + esc(x.a) + '</td><td><span class="pill ' + (x.on ? "pon" : "poff") + '">' + (x.on ? "在抢" : "已暂停") + "</span></td><td class='muted'>" + d + "</td>" +
          '<td><button class="ghost mini act" data-act="toggle" data-a="' + x.a + '" data-on="' + (x.on ? 0 : 1) + '">' + (x.on ? "暂停" : "恢复") + '</button> ' +
          '<button class="ghost mini act" data-act="remove" data-a="' + x.a + '" style="color:#c62828">移除</button></td></tr>';
      }).join("") + "</table>";
      [].slice.call(document.querySelectorAll(".act")).forEach(function (b) { b.addEventListener("click", onAct); });
    }).catch(function (e) { $("listOut").innerHTML = '<p class="bad">出错：' + esc(e.message || e) + "</p>"; });
  }

  function onAct(e) {
    var b = e.currentTarget, act = b.getAttribute("data-act"), a = b.getAttribute("data-a");
    if (act === "remove" && !confirm("把 " + a + " 移出名单？")) return;
    b.disabled = true;
    var body = act === "toggle" ? { action: "toggle", a: a, on: b.getAttribute("data-on") === "1" } : { action: "remove", a: a };
    api(body).then(function (j) { if (j.error) { alert("失败：" + j.error); b.disabled = false; } else loadList(); });
  }

  function login() {
    var k = $("key").value.trim(); if (!k) return;
    $("btnLogin").disabled = true; $("loginMsg").textContent = "验证中…";
    fetch("/api/power-list?list=1&key=" + encodeURIComponent(k)).then(function (r) { return r.json(); }).then(function (j) {
      if (j.error) { $("loginMsg").innerHTML = '<span class="bad">口令不对</span>'; $("btnLogin").disabled = false; return; }
      key = k; try { sessionStorage.setItem("pwAgentKey", k); } catch (e) {}
      $("login").classList.add("hide"); $("app").classList.remove("hide");
      renderList(j);
    }).catch(function () { $("loginMsg").innerHTML = '<span class="bad">网络出错</span>'; $("btnLogin").disabled = false; });
  }
  function renderList(j) { loadList(); }

  $("btnLogin").addEventListener("click", login);
  $("key").addEventListener("keydown", function (e) { if (e.key === "Enter") login(); });
  $("btnCheck").addEventListener("click", doCheck);
  $("btnRefresh").addEventListener("click", loadList);
  try { var saved = sessionStorage.getItem("pwAgentKey"); if (saved) { $("key").value = saved; login(); } } catch (e) {}
})();
