// 🔥 创世域名销毁进行中 #/genesis（站长 2026-11-09 定）：中奖领钱的人必须先销毁 1 枚创世名——烧自己的，或去市场任意买一枚来烧；中奖后 3 天不销毁视为放弃领奖。
// 这页做「讲规则 + 铸造实况 + 销毁按钮（选创世名 → 转黑洞）+ 引导去注册 / 去市场买」；数据走 /api/name-genesis（有缓存，秒开）
(function () {
  "use strict";
  // 烧完当场写明：这只是第一步，奖还没到手，还差第二步「邀请 3 人进 DeBox 二群」
  var GS_NEXT = '<div class="gs-stp"><b>⚠️ 奖还没到手：这只是第一步</b><ol><li class="done">第一步：销毁名字 ✅ 已完成</li><li class="now">第二步：必须成功邀请 3 位好友加入 DeBox「Ailgns OTC2群」（可保存领奖页带二群二维码的海报邀请好友），再到领奖页填写你和 3 位好友的群昵称提交人工审核（截图选传） 👉 现在做这一步</li><li>第三步：站长人工核对通过后，机器人自动发奖</li></ol><a class="nm-go" href="#/oracle">👉 去预言家页完成第二步：填 3 位好友昵称提交审核</a></div>';
  try {
    var A = window.AIL; if (!A || !A.pages) return;
    var GENESIS = 10000;
    function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
    function n(v) { return Number(v || 0).toLocaleString("en-US"); }
    function ago(s) { s = Math.max(0, Math.floor(Number(s) || 0)); return s < 60 ? "刚刚" : s < 3600 ? Math.floor(s / 60) + " 分钟前" : s < 86400 ? Math.floor(s / 3600) + " 小时前" : Math.floor(s / 86400) + " 天前"; }
    var rid = 0, timer = null, lastLeft = null, stGot = null, stBurn = null, stGenBurn = null, lastBurnData = null, lastTabRefresh = null;
    function paintStats() {
      var set = function (k, v) { var el = document.getElementById(k); if (el) el.textContent = v; };
      var gb = stGenBurn !== null ? stGenBurn : stBurn;
      if (gb !== null) set("gs-bn", n(gb));
      if (stGot !== null) { set("gs-bmint", n(Math.max(0, GENESIS - stGot))); if (gb !== null) set("gs-bleft", n(Math.max(0, stGot - gb))); }
    }
    function flip(n) { // 翻牌数字：和域名页创世卡同款（.gc-d），不足 4 位补 0
      var str = String(Math.max(0, n | 0)).padStart(4, "0");
      return str.split("").map(function (d, i) { return (str.length - i === 3 && i ? '<em class="gc-sep">,</em>' : "") + '<span class="gc-d">' + d + "</span>"; }).join("");
    }
    // 站长 2026-12-17：中奖用户已在活动领奖引导页（#/oracle、#/weekly）与中奖通知里看到防骗提示和引导；
    // 域名页（full=false）不再嵌入整张「中奖销毁领奖 / 警惕骗子」卡片，仅保留「创世域名销毁统计」；
    // 独立销毁页（#/genesis，full=true）去掉重复的「警惕骗子」和 4 步说明框，只留实际销毁按钮与一句话防误点提示。
    var seq = 0;
    function render(root, full) {
      rid = "r" + (++seq); lastLeft = null;
      clearInterval(timer); timer = setInterval(function () { if (!document.body.contains(root) || !root.querySelector("#gs-bn")) { clearInterval(timer); return; } load(); }, 15000); // 接口缓存 15 秒，跟着刷；容器没了就停
      root.innerHTML =
        '<section class="card gs-burned"><div class="gc-top"><h2>🔥 创世域名销毁统计</h2><span class="gc-live"><i></i>链上实时</span></div>' +
        '<div class="gs-bstats two"><div class="gs-bs hot"><small>🔥 已销毁</small><b id="gs-bn">—</b><span>永久消失</span></div><div class="gs-bs keep"><small>🌟 剩余创世域名</small><b id="gs-bleft">—</b><span>限量 10,000 − 已销毁</span></div></div>' +
        '<p class="gs-bcap">销毁记录（点「账本」看链上那笔）</p><ul class="gs-recent gs-blist" id="gs-blist"><li class="muted">读取中…</li></ul></section>' +
        (full ? '<section class="card gs-hero"><div class="gc-top"><h3>🏆 中奖的人在这里销毁领奖</h3></div>' +
        '<p class="muted"><b>中了神算子大奖的人：3 天内，用中奖的钱包新注册够数的 .ailgns 名字，再全部销毁。</b>点下面的按钮、连上中奖的钱包，页面会告诉你要几个、还差几个，一键做完。<b>创世名、以前注册的、别人转来的，烧了都不算，不要烧，也不要去买。</b></p>' +
        '<div class="gs-act"><button type="button" class="nm-go gs-off gs-on gs-burn">🔥 中奖的人点这里销毁领奖<small>没中奖的不用点</small></button><p class="gs-bwarn">⚠️ 风险提示：<b>中奖后再来烧，没中奖不要烧</b>。烧掉不退、不补偿，也不会因此多发奖。</p></div><div class="gs-burn-box"></div></section>' : "") +
        /* 站长 2026-11-26（看域名页）：「这里去掉，显得多余」→ 规则卡只在销毁页 #/genesis 出，嵌在域名页里的那份不出了 */
        (full ? '<section class="card gs-rule"><h3>📜 规则（大白话）</h3><ol>' +
        '<li><b>中了神算子大奖，领钱前要先注册并销毁名字。</b>要几个 = 奖金的 30% ÷ 5 DAI，页面会替你算好。烧 = 永久销毁，拿不回来；烧完机器人核对链上记录。</li>' +
        '<li><b>只认开奖以后、用中奖钱包新注册的名字。</b>创世名、以前注册的、别人转来的，烧了都不抵数。</li>' +
        '<li><b>一个名字只能抵一次奖。</b></li>' +
        '<li><b>中奖后 3 天内不销毁，视为放弃领奖。</b>从中奖通知发出算起，过期不补发。</li>' +
        '<li><b>怎么烧：</b>点上面红色按钮「中奖的人点这里销毁领奖」→ 连上中奖的钱包 → 点「一键注册并销毁」→ 钱包里确认。</li><li><b>📣 创世域名已全部注册完，预言家这样玩：</b><b>都要先设一个 .ailgns 主名字。</b>然后钱包里<b>至少持有 1 枚创世名</b>就永久能玩；没有创世名的，<b>从「预言家」页注册域名，每注册 1 个可以预测 5 次</b>（批量注册的、买来的不算）。名字挂在市场里卖的不算；创世名买来的、别人转来的下一轮才算。</li></ol>' +
        '<p class="muted">说明：所有活动为社区自治、娱乐性质，参与请自行承担风险。</p></section>' : "") +
        (full ? '<section class="card"><h3>🆕 刚刚注册的创世名</h3><ul class="gs-recent" id="gs-recent"><li class="muted">读取中…</li></ul></section>' : "");
      bindBurn(root);
      load(); loadBurns();
    }
    function page() { render(A.app, true); }
    function loadBurns() {
      var my = rid;
      fetch("/api/name-burns").then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); }).then(function (j) {
        if (my !== rid || !j) return;
        lastBurnData = j;
        if (typeof j.genBurned === "number") stGenBurn = j.genBurned;
        if (typeof j.genTotal === "number" && j.genTotal > 0) stGot = j.genTotal;
        stBurn = Number(j.n) || 0;
        paintStats();
        if (lastTabRefresh) lastTabRefresh(j);
        var ul = document.getElementById("gs-blist"); if (!ul) return;
        var all = j.list || [], FOLD = 3; // 默认只露 3 条，其余折叠（站长 2026-11-09）
        ul.innerHTML = all.slice(0, 50).map(function (x, i) {
          var who = x.from ? esc(x.from.slice(0, 6) + "…" + x.from.slice(-4)) : "";
          return '<li><div class="gs-bm"><b>' + esc(x.label || "（未知）") + ".ailgns</b> <span>" + (x.no ? "创世 #" + n(x.no) : "普通域名") + "</span><small>🔥 " + who + (x.t ? " · " + ago((Date.now() - x.t) / 1000) : "") + "</small></div>" +
            (x.tx ? '<a href="#/scan/' + esc(x.tx) + '">账本 ›</a>' : '<a href="#/scan/' + esc(x.from) + '">账本 ›</a>') + "</li>";
        }).map(function (h, i) { return i >= FOLD ? h.replace("<li>", '<li class="more">') : h; }).join("") || '<li class="muted">还没有人销毁</li>';
        var old = ul.nextElementSibling; if (old && old.classList.contains("gs-bmore")) old.remove();
        if (all.length > FOLD) { ul.classList.add("fold"); var bt = document.createElement("button"); bt.type = "button"; bt.className = "gs-bmore"; bt.textContent = "展开全部 " + n(all.length) + " 条 ▾"; bt.onclick = function () { var f = ul.classList.toggle("fold"); bt.textContent = f ? "展开全部 " + n(all.length) + " 条 ▾" : "收起 ▴"; }; ul.after(bt); }
      }).catch(function () { var ul = document.getElementById("gs-blist"); if (ul && my === rid) ul.innerHTML = '<li class="muted">读取失败，稍后自动重试</li>'; });
    }

    // 🔥 销毁领奖（站长 2026-11-09 定）：连钱包 → 列出钱包里的创世 .ailgns 名 → 选一枚 → 用 ERC721 transferFrom 转进黑洞地址（永久拿不回）
    // 不碰合约、不加权限：就是普通用户自己把 NFT 转给 0x…dEaD；机器人发奖前核对链上 Transfer→dEaD 记录，一枚只抵一次。钱包里没有就引导去市场买
    var DEAD = "0x000000000000000000000000000000000000dead";
    // 站长 2026-11-09：销毁界面也放到域名页铸造卡下方 → 抽成 html() + bind(root)，两个页面共用
    function burnHtml() { return '<div class="gs-act"><button type="button" class="nm-go gs-off gs-on gs-burn">🔥 中奖的人点这里销毁领奖<small>没中奖的不用点</small></button><p class="gs-bwarn">⚠️ 风险提示：<b>中奖后再来烧，没中奖不要烧</b>。烧掉不退、不补偿，也不会因此多发奖。</p></div><div class="gs-burn-box"></div>'; }
    function bindBurn(root) {
      if (!root) return;
      root.querySelectorAll(".gs-burn").forEach(function (bb) {
        var box = bb.closest(".gs-act") && bb.closest(".gs-act").nextElementSibling;
        if (!box || !box.classList.contains("gs-burn-box")) return;
        bb.onclick = function () { burnFlow(bb, box); };
      });
    }
    A.genesisBurn = { html: burnHtml, bind: bindBurn, full: function (root) { render(root, false); }, tab: renderBurnTab, refreshTab: refreshBurnTab };
    // 🏆 大奖一键工具（站长 2026-11-10 定）：注册 K 个随机 .ailgns 名字（5 DAI/个，一次授权、钱包支持就一次确认发一串）→ 查 tokenId → 全部转进黑洞。
    //    注册打「批量注册」标记（2026-11-11 起费用和普通注册一样：30% 谷歌社交账号钱包、70% 每日奖池）。机器人下次来取名单时核对黑洞记录数 ≥ 需要数才发奖
    // 🆕 大奖新规则的提醒（站长 2026-12-02）：只认开奖后、中奖钱包自己新注册的名字
    function jpTip(jp) {
      if (!jp || !jp.nw) return "";
      return '<p class="gs-bwarn"><b>⚠️ 只认这一期开奖之后、用这个中奖钱包新注册的名字。</b><span>以前注册的、别人转给你的名字不算，烧了也不抵数，请不要烧。</span>' +
        (jp.oldN > 0 ? '<span>你钱包里另有 <b>' + n(jp.oldN) + '</b> 个以前的名字，这里不会动它们。</span>' : "") + "</p>";
    }
    function jackpotPanel(box, jp, own, prim) {
      var nm = A.nm, acct = nm.account(), K = jp.need - (jp.bn || 0), price = jp.price || 5;
      // 🔥 钱包里已经有名字（先用批量注册注册好的）：直接烧已有的，不用再花钱注册。主名字不动；编号大的（新注册的）先烧
      // 🆕 2026-12-02 起开出的大奖（jp.nw）：只认这一期开奖之后、这个钱包自己新注册的名字（rb = 注册区块 > jp.blk，rs = 注册给本钱包）。
      //    以前注册的、别人转来的烧了不抵数 → 这里干脆不列出来，免得中奖人白烧；直接读链那条退路没有注册区块，一律当成不能烧，让他走「一键注册并销毁」
      var haveAll = (own || []).filter(function (x) { return x && /^[0-9a-f]{64}$/.test(String(x.id || "")) && !/^0+$/.test(x.id) && x.label && x.label !== prim; });
      var have = (jp.nw ? haveAll.filter(function (x) { return x.rs && jp.blk > 0 && x.rb > jp.blk; }) : haveAll).sort(function (x, y) { return (y.no || 0) - (x.no || 0) || (y.rb || 0) - (x.rb || 0); });
      jp.oldN = jp.nw ? haveAll.length - have.length : 0;
      var pick = have.slice(0, K);
      if (pick.length) return ownBurnPanel(box, jp, pick, have.length, prim, K);
      box.innerHTML = '<div class="gs-jp"><b>🏆 你有待领大奖 ' + n(jp.amt) + ' DAI（' + Number(jp.ail || 0).toFixed(4) + ' AiLGNS）</b>' +
        '<p>领奖前要注册并销毁 <b>' + n(jp.need) + '</b> 个 .ailgns 名字（奖金 30% ÷ ' + price + ' DAI），已烧 <b>' + n(jp.bn || 0) + '</b> 个，还差 <b>' + n(K) + '</b> 个，约 <b>' + n(K * price) + ' DAI</b>。这些名字是领奖用的：注册费进每日大奖奖池，不算极速预言家的票。</p>' + jpTip(jp) +
        '<p class="muted">点下面一键完成：先授权 DAI，再一次确认注册一批，再一次确认全部转进黑洞（钱包不支持批量就逐个确认，有进度）。截止 ' + new Date(jp.due + 8 * 3600e3).toISOString().slice(5, 16).replace("T", " ") + '（北京时间）。</p>' +
        '<button type="button" class="nm-go gs-off gs-on gs-jpgo">⚡ 一键注册并销毁 ' + n(K) + ' 个名字（约 ' + n(K * price) + ' DAI）</button><p class="muted gs-jpst"></p></div>';
      var go = box.querySelector(".gs-jpgo"), st = box.querySelector(".gs-jpst"), say = function (t) { st.textContent = t || ""; };
      go.onclick = function () {
        if (!(A.sure2 || confirm)("确认注册并销毁 " + K + " 个 .ailgns 名字（约 " + (K * price) + " DAI）吗？\n\n这些名字注册后会立刻转进黑洞地址，永久拿不回。")) return;
        go.disabled = true;
        var labels = [], chars = "abcdefghijklmnopqrstuvwxyz0123456789";
        for (var i = 0; i < K; i++) { var s = "jp"; for (var k = 0; k < 8; k++) s += chars[Math.floor(Math.random() * chars.length)]; labels.push(s); }
        var regd = [], ids = [];
        function chunks(arr, size) { var out = []; for (var i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size)); return out; }
        function seqP(items, fn) { return items.reduce(function (p, it, i) { return p.then(function () { return fn(it, i); }); }, Promise.resolve()); }
        nm.prepay(K * price, "DAI", say).then(function () {
          // ① 注册：每 50 个一批，先试一次确认发一串，不行就逐个
          return seqP(chunks(labels, 50), function (grp, gi) {
            say("注册第 " + (gi * 50 + 1) + "–" + (gi * 50 + grp.length) + " / " + K + " 个，请在钱包确认");
            var calls = grp.map(function (l) { return { to: nm.NAMES(), data: nm.regData(l, 1, "DAI", acct) }; });
            return nm.sendCalls(calls, say).then(function (ok) { if (ok) { regd = regd.concat(grp); return; } return seqP(grp, function (l, i) { say("注册第 " + (gi * 50 + i + 1) + " / " + K + " 个：" + l + ".ailgns，请在钱包确认"); return nm.register(l, 1, "DAI", function () {}, acct).then(function () { regd.push(l); }, function (e) { if (/reject|denied|cancel|取消|拒绝/i.test(String(e && e.message))) throw e; }); }); }, function () { return seqP(grp, function (l) { return nm.register(l, 1, "DAI", function () {}, acct).then(function () { regd.push(l); }, function () {}); }); });
          });
        }).then(function () {
          if (!regd.length) throw new Error("一个都没注册成功，请检查 DAI 余额后重试");
          chunks(regd, 100).forEach(function (grp) { try { fetch("/api/batch-mark", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ a: acct, names: grp }) }); } catch (x) {} });
          say("已注册 " + regd.length + " 个，正在读取编号…");
          return Promise.all(regd.map(function (l) { return nm.idOf(l).then(function (id) { return id; }, function () { return null; }); }));
        }).then(function (got) {
          ids = got.filter(function (x) { return x && /^[0-9a-f]{64}$/.test(x) && !/^0+$/.test(x); });
          // ② 销毁：全部转进黑洞，每 50 个一批
          var done = 0;
          return seqP(chunks(ids, 50), function (grp, gi) {
            say("销毁第 " + (gi * 50 + 1) + "–" + (gi * 50 + grp.length) + " / " + ids.length + " 个，请在钱包确认");
            var calls = grp.map(function (id) { return { to: nm.NAMES(), data: "0x23b872dd" + A.pad(acct) + A.pad(DEAD) + id }; });
            return nm.sendCalls(calls, say).then(function (ok) { if (ok) { done += grp.length; return; } return seqP(grp, function (id, i) { return nm.tx(nm.NAMES(), "0x23b872dd" + A.pad(acct) + A.pad(DEAD) + id, say, "🔥 销毁第 " + (gi * 50 + i + 1) + " / " + ids.length + " 个名字，请在钱包确认").then(function () { done++; }); }); }, function () { return seqP(grp, function (id) { return nm.tx(nm.NAMES(), "0x23b872dd" + A.pad(acct) + A.pad(DEAD) + id, say, "🔥 销毁名字，请在钱包确认").then(function () { done++; }); }); });
          }).then(function () { return done; });
        }).then(function (done) {
          box.innerHTML = '<div class="gs-bdone"><b>✅ 已注册并销毁 ' + n(done) + ' 个名字</b><p>名字烧够后还有最后一步：必须成功邀请 3 位好友加入 DeBox「Ailgns OTC2群」，到<a href="#/oracle">预言家页</a>填写你和 3 位好友的 DeBox 群昵称提交人工审核（截图选传），站长核对通过后机器人把大奖 AiLGNS 发到这个钱包。</p>' + (done < K ? '<p class="muted">还差 ' + n(K - done) + ' 个没完成，再点一次销毁按钮继续。</p>' : "") + '<p><a href="#/scan/' + acct + '">📒 在账本里看这些销毁 ›</a></p></div>';
          try { fetch("/api/hit?e=jpburn", { method: "POST" }); } catch (x) {}
          setTimeout(loadBurns, 5000); setTimeout(loadBurns, 60000);
        }).catch(function (e) { go.disabled = false; say(""); if (e && e.message !== "已取消") A.errTip((e && e.message) || "没完成，请重试", go); });
      };
    }
    // 🤖 机器人代烧（站长 2026-11-14）：普通钱包烧上千个名字要点上千次。改成：授权一次（setApprovalForAll 给代注册机器人钱包）+ 签名一次，
    //    机器人（monita/burn_bot.py，每 5 分钟一轮）替他转进黑洞；烧完这里出「取消授权」。委托接口 /api/burn-order
    var REG = "0x21425f852a1e0fb798fb9ebeb288def27bc0f2d1";
    function burnText(k, keep, a, day) { return "AiLGNS 代销毁委托\n请机器人把我钱包里的 " + k + " 个 .ailgns 名字转进黑洞地址（永久销毁，拿不回来），用来领取预言家大奖。\n不动的名字：" + (keep ? keep + ".ailgns" : "无") + "\n我的地址：" + a + "\n日期：" + day; } // 和 functions/api/burn-order.js、monita/burn_bot.py 一字不差
    function approved(acct) { return A.wallet.rpcOn("anubis", "eth_call", [{ to: A.nm.NAMES(), data: "0xe985e9c5" + A.pad(acct) + A.pad(REG) }, "latest"]).then(function (r) { return /1$/.test(String(r || "")); }, function () { return false; }); }
    function botOrder(acct) { return fetch("/api/burn-order?a=" + acct, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { return (j && j.order) || null; }, function () { return null; }); }
    // 授权还开着就给一个「取消授权」按钮（烧完、或者不想让机器人烧了，都点它）
    function revokeBtn(host, acct, tip) {
      if (!host) return;
      host.innerHTML = '<div class="gs-bot"><b>🔓 机器人的操作权还开着</b><p class="muted">' + tip + '</p><button type="button" class="nm-go gs-ghost gs-botoff">取消授权（钱包确认 1 次）</button><p class="muted gs-botst2"></p></div>';
      var b = host.querySelector(".gs-botoff"), st = host.querySelector(".gs-botst2");
      b.onclick = function () {
        b.disabled = true;
        A.nm.tx(A.nm.NAMES(), "0xa22cb465" + A.pad(REG) + "0".repeat(64), function (t) { st.textContent = t || ""; }, "取消机器人对你 .ailgns 名字的操作权，请在钱包确认").then(function () {
          host.innerHTML = '<div class="gs-bot"><b>✅ 已取消授权</b><p class="muted">机器人现在动不了你钱包里的任何名字。</p></div>';
        }, function (e) { b.disabled = false; st.textContent = ""; if (e && e.message !== "已取消") A.errTip((e && e.message) || "没完成，请重试", b); });
      };
    }
    function botPanel(host, jp, N, prim, acct, hideManual) {
      if (!host) return;
      var alive = function () { return document.body.contains(host); };
      function showRun(o) {
        hideManual(true);
        host.innerHTML = '<div class="gs-bot"><b>🤖 机器人正在替你烧：' + n(o.done || 0) + " / " + n(o.n) + '</b><p class="muted">每 5 分钟一轮，一轮几百个，全部烧完大约 10～20 分钟。这期间<b>不用再手点</b>，可以关掉页面，烧完会发站内信。' + (o.note ? "<br>" + esc(o.note) : "") + '</p><p class="muted gs-botst"></p></div>';
        setTimeout(function () { if (alive()) refresh(); }, 30000);
      }
      function showIdle(ap) {
        hideManual(false);
        host.innerHTML = '<div class="gs-bot"><b>🤖 嫌一个个点太累？授权一次，机器人替你烧</b>' +
          '<p class="muted">你只要在钱包确认 <b>1 次授权</b>、再 <b>签 1 次名</b>（签名不花钱）。之后机器人替你把这 ' + n(N) + ' 个名字转进黑洞，每 5 分钟一轮，大约 10～20 分钟烧完，Gas 我们出。' +
          '授权只管 .ailgns 名字，不碰你的 DAI 和别的币；' + (prim ? "主名字 <b>" + esc(prim) + ".ailgns</b> 不会动；" : "") + '烧完这里会出现「取消授权」按钮，记得点一下收回权限。</p>' +
          '<button type="button" class="nm-go gs-off gs-on gs-botgo">🤖 授权机器人代烧 ' + n(N) + ' 个名字</button><p class="muted gs-botst"></p>' + (ap ? '<div class="gs-botrv"></div>' : "") + "</div>";
        if (ap) revokeBtn(host.querySelector(".gs-botrv"), acct, "你之前授权过机器人。不想让机器人烧了，可以取消。");
        var go = host.querySelector(".gs-botgo"), st = host.querySelector(".gs-botst"), say = function (t) { st.textContent = t || ""; }, label = go.textContent;
        go.onclick = function () {
          if (go.getAttribute("data-sure") !== "1") {
            go.setAttribute("data-sure", "1"); go.textContent = "⚠️ 再点一次，确认让机器人烧 " + n(N) + " 个";
            say("机器人会把这 " + n(N) + " 个名字转进黑洞地址，永久拿不回来。确定的话，再点一次按钮。");
            setTimeout(function () { if (go.getAttribute("data-sure") === "1" && !go.disabled) { go.removeAttribute("data-sure"); go.textContent = label; say(""); } }, 15000);
            return;
          }
          go.disabled = true;
          var day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
          (ap ? Promise.resolve() : A.nm.tx(A.nm.NAMES(), "0xa22cb465" + A.pad(REG) + "0".repeat(63) + "1", say, "第 1 步：授权机器人操作你的 .ailgns 名字（只用来销毁），请在钱包确认")).then(function () {
            ap = true; say("第 2 步：请在钱包里签名委托（不花钱、不转账）");
            return A.nm.sign(burnText(N, prim, acct, day));
          }).then(function (sig) {
            say("正在提交委托…");
            return fetch("/api/burn-order", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ a: acct, n: N, keep: prim, day: day, sig: sig }) }).then(function (r) { return r.json(); });
          }).then(function (j) {
            if (!j || j.error) throw new Error((j && j.error) || "提交失败，请重试");
            showRun({ n: j.n || N, done: 0 });
          }).catch(function (e) { go.disabled = false; go.removeAttribute("data-sure"); go.textContent = label; say(ap ? "授权已经完成，只差签名委托：再点一次按钮接着做。" : ""); if (e && e.message !== "已取消") A.errTip((e && e.message) || "没完成，请重试", go); });
        };
      }
      function refresh() {
        Promise.all([botOrder(acct), approved(acct)]).then(function (r) {
          if (!alive()) return;
          var o = r[0], ap = r[1];
          if (o && o.state === "pending") return showRun(o);
          if (o && o.state === "done" && o.done >= o.n && Date.now() - (o.doneAt || 0) < 86400e3) { // 刚烧完：等网站核对（几分钟），先让他取消授权
            hideManual(true);
            host.innerHTML = '<div class="gs-bot"><b>✅ 机器人已烧完 ' + n(o.done) + ' 个名字</b><p class="muted">网站几分钟内核对完链上记录。</p>' + GS_NEXT + '<div class="gs-botrv"></div></div>';
            if (ap) revokeBtn(host.querySelector(".gs-botrv"), acct, "名字已经烧完，机器人用不着这个权限了，请点一下收回。");
            return;
          }
          showIdle(ap);
        });
      }
      refresh();
    }
    function ownBurnPanel(box, jp, pick, haveN, prim, K) {
      var nm = A.nm, acct = nm.account(), N = pick.length, label = "🔥 一键销毁钱包里的 " + n(N) + " 个名字";
      function chunks(arr, size) { var out = []; for (var i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size)); return out; }
      function seqP(items, fn) { return items.reduce(function (p, it, i) { return p.then(function () { return fn(it, i); }); }, Promise.resolve()); }
      box.innerHTML = '<div class="gs-jp"><b>🏆 你有待领大奖 ' + n(jp.amt) + ' DAI（' + Number(jp.ail || 0).toFixed(4) + ' AiLGNS）</b>' +
        '<p>领奖前要销毁 <b>' + n(jp.need) + '</b> 个 .ailgns 名字，已烧 <b>' + n(jp.bn || 0) + '</b> 个，还差 <b>' + n(K) + '</b> 个。</p>' +
        jpTip(jp) +
        (jp.nw ? '<p>✅ 你开奖后新注册的名字里，有 <b>' + n(haveN) + '</b> 个可以烧' + (prim ? "（主名字 <b>" + esc(prim) + ".ailgns</b> 不会动）" : "") + '。'
          : '<p>✅ 你钱包里已经有 <b>' + n(haveN) + '</b> 个名字可以烧' + (prim ? "（主名字 <b>" + esc(prim) + ".ailgns</b> 不会动）" : "") + '，<b>不用再花钱注册</b>。') + (N < K ? "烧完这 " + n(N) + " 个还差 " + n(K - N) + " 个，到时候这里会出现注册按钮。" : "") + '</p>' +
        '<details class="gs-jpl"><summary>看看要烧哪 ' + n(N) + ' 个（新注册的先烧）</summary><p>' + pick.map(function (x) { return esc(x.label); }).join("、") + '</p></details>' +
        '<button type="button" class="nm-go gs-off gs-on gs-jpburn">' + label + '</button>' +
        '<p class="muted">销毁 = 转进黑洞地址，<b>永久拿不回来</b>；不扣钱，只花一点 Gas（每个约 0.001 DAI）。钱包支持批量的，每 50 个确认一次；不支持的要一个一个确认，页面有进度，中途停了再点一次接着烧。截止 ' + new Date(jp.due + 8 * 3600e3).toISOString().slice(5, 16).replace("T", " ") + '（北京时间）。</p><p class="muted gs-jpst"></p><div class="gs-bothost"></div></div>';
      try { botPanel(box.querySelector(".gs-bothost"), jp, N, prim, acct, function (hide) { var b0 = box.querySelector(".gs-jpburn"); if (b0) b0.hidden = !!hide; }); } catch (eB) { /* 代烧面板出错不影响手动烧 */ }
      var bb = box.querySelector(".gs-jpburn"), st = box.querySelector(".gs-jpst"), say = function (t) { st.textContent = t || ""; };
      bb.onclick = function () {
        // 不用浏览器自带确认框（有的钱包浏览器不弹）：同一个按钮点两次
        if (bb.getAttribute("data-sure") !== "1") {
          bb.setAttribute("data-sure", "1"); bb.textContent = "⚠️ 再点一次，确认销毁 " + n(N) + " 个名字";
          say("这 " + n(N) + " 个名字会被转进黑洞地址，永久拿不回来。确定的话，再点一次按钮。");
          setTimeout(function () { if (bb.getAttribute("data-sure") === "1" && !bb.disabled) { bb.removeAttribute("data-sure"); bb.textContent = label; say(""); } }, 15000);
          return;
        }
        bb.disabled = true;
        var done = 0, fail = 0, stop = false;
        var dat = function (id) { return "0x23b872dd" + A.pad(acct) + A.pad(DEAD) + id; };
        var one = function (x, i) {
          if (stop) return;
          return nm.tx(nm.NAMES(), dat(x.id), say, "🔥 销毁第 " + (i + 1) + " / " + N + " 个：" + x.label + ".ailgns（已完成 " + done + " 个），请在钱包确认").then(function () { done++; },
            function (e) { if (/已取消|reject|denied|cancel|取消|拒绝/i.test(String(e && e.message))) stop = true; else fail++; }); /* 取消 = 停下；单个失败（比如刚烧过）跳过继续 */
        };
        seqP(chunks(pick, 50), function (grp, gi) {
          if (stop) return;
          var each = function () { return seqP(grp, function (x, i) { return one(x, gi * 50 + i); }); };
          say("销毁第 " + (gi * 50 + 1) + "–" + (gi * 50 + grp.length) + " / " + N + " 个，请在钱包确认");
          return nm.sendCalls(grp.map(function (x) { return { to: nm.NAMES(), data: dat(x.id) }; }), say).then(function (ok) { if (ok) { done += grp.length; return; } return each(); }, each);
        }).then(function () {
          box.innerHTML = '<div class="gs-bdone"><b>' + (done ? "✅ 已销毁 " + n(done) + " 个名字" : "还没有销毁") + '</b>' +
            (done >= K ? "<p>名字烧够了。</p>" + GS_NEXT
              : '<p class="muted">还差 ' + n(K - done) + ' 个' + (fail ? "（有 " + fail + " 个没成功）" : "") + '。等 1 分钟，再点一次上面的销毁按钮接着烧。</p>') +
            '<p><a href="#/scan/' + acct + '">📒 在账本里看这些销毁 ›</a></p></div>';
          if (done) { try { fetch("/api/hit?e=jpburn", { method: "POST" }); } catch (x) {} setTimeout(loadBurns, 5000); setTimeout(loadBurns, 60000); }
        }).catch(function (e) { bb.disabled = false; bb.removeAttribute("data-sure"); bb.textContent = label; say(""); A.errTip((e && e.message) || "没完成，请重试", bb); });
      };
    }
    function burnFlow(btn, box) {
      if (!box) return;
      var nm = A.nm; if (!nm || !nm.owned) { box.innerHTML = '<p class="muted">域名模块还没加载好，刷新一下再试</p>'; return; }
      var say = function (x) { var el = box.querySelector(".gs-bst"); if (el) el.textContent = x || ""; };
      btn.disabled = true; box.innerHTML = '<p class="muted gs-bst">正在连接钱包…</p>';
      var acct;
      var jp = null, prim = "", due = -1; // due = 这个钱包还有几笔奖等着烧名字（-1 = 没读到）； 这个钱包有没有待领大奖（要烧奖金 30% 的名字）；prim = 主名字（一键销毁时不动它）
      nm.connect().then(function (a) {
        acct = a; say("正在读取 " + A.short(a) + " 钱包里的创世名…");
        return fetch("/api/oracle?a=" + a).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { var d = (j && j.me && j.me.burnDue) || []; if (j && j.me && j.me.burnDays) due = d.length; prim = String((j && j.me && j.me.name) || "").replace(/\.ailgns$/, ""); jp = d.filter(function (x) { return (x.need > 1 || x.nw) && x.bn < x.need; })[0] || null; }, function () {});
      }).then(function () {
        // 先走服务器快照接口（秒出，不读链）；接口不通再退回手机自己读链（慢）
        return fetch("/api/name-owned?a=" + acct).then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
          .then(function (j) { return (j.list || []).map(function (x) { return { t: "ailgns", id: x.id, label: x.label, no: x.no, rb: x.rb || 0, rs: x.rs || 0 }; }); },
            function () { say("快照读不到，改为直接读链，会慢一点，请稍等…"); return nm.owned(acct); });
      }).then(function (all) {
        var list = (all || []).filter(function (x) { return x && x.no && x.t === "ailgns"; }).sort(function (x, y) { return x.no - y.no; });
        btn.disabled = false;
        if (jp) { jackpotPanel(box, jp, all, prim); return; }
        approved(acct).then(function (ap) { if (!ap || !document.body.contains(box)) return; var h = document.createElement("div"); box.insertBefore(h, box.firstChild); revokeBtn(h, acct, "你之前授权过机器人代烧名字。现在用不着了，请点一下收回权限。"); }, function () {}); // 🏆 大奖：走一键注册并销毁
        if (due < 1) { // 2027-01-01：以前在这里叫没中奖的人去买创世名、列出创世名让他烧；12-02 起大奖只认新注册的名字，烧了白烧
          box.innerHTML = due < 0 ? '<div class="gs-bnone"><b>没读到中奖记录</b><p>可能是网络卡了，请再点一次。</p></div>'
            : '<div class="gs-bnone"><b>这个钱包没有等着领的大奖</b><p>不用烧，也不用买名字。中奖的是别的钱包，就切换到那个钱包再点。刚开奖的，过几分钟再来看。</p></div>';
          return;
        }
        if (!list.length) {
          box.innerHTML = '<div class="gs-bnone"><b>😅 这个钱包（' + A.short(acct) + '）里没有创世名</b><p>去域名市场任意买一枚，买到后回到这页再点一次销毁按钮（刚买 / 刚注册的等 1 分钟再点）。</p>' +
            '<a class="nm-go gs-ghost" href="#/names">🛒 去域名市场买一枚</a><a class="nm-go gs-reg" href="#/names">🌟 还没铸满，也可以直接注册一枚</a>' +
            '<p class="muted">如果你的创世名在另一个钱包里，请切换到那个钱包再点销毁。</p></div>';
          return;
        }
        box.innerHTML = '<div class="gs-blist"><p><b>钱包 ' + A.short(acct) + '</b> 里有 <b>' + list.length + '</b> 枚创世名，选一枚销毁（编号越小越稀有，建议烧编号大的）：</p>' +
          list.map(function (x) { return '<div class="gs-bitem"><span><b>' + esc(x.label) + '.ailgns</b><small>🌟 创世域名 #' + n(x.no) + '</small></span><button type="button" class="gs-bpick" data-id="' + x.id + '" data-no="' + x.no + '" data-full="' + esc(x.label) + '.ailgns">🔥 销毁这枚</button></div>'; }).join("") +
          '<p class="muted">销毁 = 把它转进黑洞地址 0x…dEaD，<b>永久拿不回来</b>；只花一点 Gas，不扣钱。烧完机器人核对链上记录后发奖。</p><p class="muted gs-bst"></p></div>';
        box.querySelectorAll(".gs-bpick").forEach(function (b) {
          b.onclick = function () {
            var id = b.getAttribute("data-id"), no = b.getAttribute("data-no"), full = b.getAttribute("data-full");
            // 2026-11-12：不用浏览器自带的确认框（有的钱包浏览器不弹，客户点了没反应），改成同一个按钮点两次
            if (b.getAttribute("data-sure") !== "1") {
              box.querySelectorAll(".gs-bpick").forEach(function (x) { x.removeAttribute("data-sure"); x.textContent = "🔥 销毁这枚"; });
              b.setAttribute("data-sure", "1"); b.textContent = "⚠️ 再点一次，确认销毁";
              say("要销毁 " + full + "（创世 #" + no + "）：它会被转进黑洞地址，永久拿不回来，一枚只能抵一次奖。确定的话，再点一次那个按钮。");
              setTimeout(function () { if (b.getAttribute("data-sure") === "1" && !b.disabled) { b.removeAttribute("data-sure"); b.textContent = "🔥 销毁这枚"; say(""); } }, 15000);
              return;
            }
            b.removeAttribute("data-sure"); b.textContent = "🔥 销毁这枚";
            box.querySelectorAll(".gs-bpick").forEach(function (x) { x.disabled = true; });
            nm.tx(nm.NAMES(), "0x23b872dd" + A.pad(acct) + A.pad(DEAD) + id, say, "🔥 销毁 " + full + "（创世 #" + no + "）：转进黑洞地址，永久拿不回。请在钱包确认").then(function (h) {
              box.innerHTML = '<div class="gs-bdone"><b>✅ ' + esc(full) + '（创世 #' + n(no) + '）已销毁</b>' + GS_NEXT +
                '<p><a href="#/scan/' + h + '">📒 在账本里看这笔销毁 ›</a></p><p class="muted">交易 ' + h.slice(0, 10) + '…' + h.slice(-6) + '。一枚只抵一次奖，下次中奖要再烧一枚。</p></div>';
              try { fetch("/api/hit?e=burn", { method: "POST" }); } catch (x) {}
              setTimeout(loadBurns, 5000); setTimeout(loadBurns, 60000);
            }, function (e) {
              box.querySelectorAll(".gs-bpick").forEach(function (x) { x.disabled = false; }); say("");
              if (e && e.message !== "已取消") A.errTip((e && e.message) || "销毁失败", b);
            });
          };
        });
      }).catch(function (e) { btn.disabled = false; box.innerHTML = ""; A.errTip((e && e.message) || "连接钱包失败", btn); });
    }
    function load() {
      var my = rid;
      fetch("/api/name-genesis").then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); }).then(function (j) {
        if (my !== rid || !j) return;
        var got = Math.min(GENESIS, Number(j.n) || 0), left = Math.max(0, GENESIS - got), pct = Math.min(100, got / GENESIS * 100);
        var set = function (k, v) { var el = document.getElementById(k); if (el) el.textContent = v; };
        var fl = document.getElementById("gs-flip");
        if (fl && lastLeft !== left) { fl.innerHTML = flip(got); if (lastLeft !== null) { fl.classList.remove("gc-hit"); void fl.offsetWidth; fl.classList.add("gc-hit"); } lastLeft = left; }
        if (!left) { // 一万个全部铸满：没得注册了，只剩去市场买
          set("gs-cap", "🎉 10,000 枚创世名已全部铸造完成");
          set("gs-sub", "要领奖的只能去域名市场买一枚来烧");
          var reg = document.querySelector(".gs-reg"); if (reg) reg.hidden = true;
        } else { set("gs-sub", "每被注册 1 个，这里就跳 1 下 · 铸完永久没有（还能注册 " + n(left) + "）"); }
        set("gs-n", n(got)); set("gs-day", "+" + n(j.day)); set("gs-rest", n(left));
        if (typeof j.burned === "number") stGenBurn = j.burned;
        stGot = got; paintStats();
        var f = document.getElementById("gs-fill"); if (f) f.style.width = pct.toFixed(2) + "%";
        var ul = document.getElementById("gs-recent");
        if (ul) ul.innerHTML = (j.recent || []).slice(0, 8).map(function (r) { return "<li><b>" + esc(r.nm) + ".ailgns</b><span>#" + n(r.no) + "</span><small>" + ago(r.ago) + "</small></li>"; }).join("") || '<li class="muted">暂无</li>';
      }).catch(function () {
        if (my !== rid) return;
        var el = document.getElementById("gs-sub"); if (el) el.textContent = "读取失败，稍后自动重试";
        var ul = document.getElementById("gs-recent"); if (ul) ul.innerHTML = '<li class="muted">读取失败</li>';
      });
    }
    // ==================== 🔥 域名页第 5 栏目：创世通缩倒计时 + 一键批量销毁（2026-12-18） ====================
    var BATCH_BURNER = "0x91221a0d32457e0e4b86966f9e35994b0a520a03"; // 2026-12-18 Anubis 主网部署（区块 21987918，L2 5/5 全票+主网 9 项攻防通过）
    var T_XFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
    var SEL_BATCH_BURN = "0x5d5d468c"; // batchBurn(uint256[],uint256)
    var BATCH_MAX = 50;
    var TIERS = [
      { at: 10000, name: "起点" },
      { at: 8000, name: "稀有" },
      { at: 5000, name: "珍稀" },
      { at: 3000, name: "史诗" },
      { at: 1000, name: "传说" },
      { at: 500, name: "绝世" }
    ];
    var tabSeq = 0, tabTimer = null, tabReloadFn = null;

    function normLabel(s) {
      return String(s || "").trim().toLowerCase().replace(/\.ailgns$/, "");
    }
    function isHighShort(label) {
      var l = String(label || "");
      if (!l) return false;
      var len = Array.from(l).length;
      if (/[\u4e00-\u9fff]/.test(l)) return len <= 2;
      return len <= 3;
    }
    function validHexId(id) {
      return typeof id === "string" && /^[0-9a-f]{64}$/i.test(id) && !/^0+$/.test(id);
    }
    function encBatchBurn(ids, deadline) {
      var u = A.nm && A.nm.u256;
      if (!u) throw new Error("域名编码器未就绪");
      return SEL_BATCH_BURN + u(64) + u(deadline) + u(ids.length) + ids.map(function (id) { return String(id).toLowerCase().padStart(64, "0"); }).join("");
    }
    function burnerApproved(acct) {
      if (!BATCH_BURNER || !acct || !A.wallet || !A.wallet.rpcOn) return Promise.resolve(false);
      var nft = (A.nm && A.nm.AILGNS_NFT) || "0xbc408e9d7350967e7247c917a086cb4ece0ed988";
      return A.wallet.rpcOn("anubis", "eth_call", [{ to: nft, data: "0xe985e9c5" + A.pad(acct) + A.pad(BATCH_BURNER) }, "latest"])
        .then(function (r) { return /1$/.test(String(r || "")); }, function () { return false; });
    }
    function refreshBurnTab() {
      if (tabReloadFn) tabReloadFn();
    }

    function renderBurnTab(root) {
      if (!root) return;
      var mySeq = ++tabSeq;
      clearInterval(tabTimer);
      var alive = function () { return mySeq === tabSeq && document.body.contains(root); };

      var prevFlipStr = "", curGenLeft = null, curGenBurned = null, curGenTotal = null, curTotalBurn = null;
      var acct = String((A.nm && A.nm.account && A.nm.account()) || "").toLowerCase();
      var primaryLabel = "", primaryReadOk = false, isAp = false;
      var walletList = [], expiredCnt = 0, hasRs = false, walletReqSeq = 0, statsReqSeq = 0;
      var filterKind = "all", sortBy = "no_desc", searchQ = "", showLimit = 60, qComposing = false;
      var selected = {}, confirmOpen = false, confirmSnap = null, burning = false;
      var topNames = {};

      root.innerHTML =
        '<section class="card nmb-hero" id="nmb-hero">' +
          '<div class="nmb-eyebrow-row">' +
            '<span class="nmb-eyebrow">🔥 创世通缩倒计时 · 限量 10,000 枚永不增发</span>' +
            '<span class="nmb-live"><i></i>链上实时</span>' +
          '</div>' +
          '<h2 class="nmb-title">创世域名现存倒计时</h2>' +
          '<p class="nmb-lead">每永久销毁 1 枚创世域名，全网现存数量不可逆递减 1 枚，对应创世编号永久作废。</p>' +
          '<div class="nmb-flip-wrap" aria-live="polite">' +
            '<div class="nmb-flip" id="nmb-flip">' +
              '<span class="nmb-digit"><b>—</b></span><span class="nmb-digit"><b>—</b></span><span class="nmb-digit"><b>—</b></span><span class="nmb-digit"><b>—</b></span>' +
            '</div>' +
            '<span class="nmb-unit">枚现存</span>' +
          '</div>' +
          '<div class="nmb-recon">' +
            '<p class="nmb-recon-main" id="nmb-recon-main">正在读取链上实时通缩数据…</p>' +
            '<p class="nmb-recon-sub" id="nmb-recon-sub"><span>黑洞地址 <code>0x0000…dEaD</code></span>' +
              '<button type="button" class="nmb-copy" id="nmb-copy-dead" title="复制黑洞地址">复制</button>' +
              '<a class="nmb-verify" href="#/scan/' + DEAD + '">链上验账 ↗</a></p>' +
          '</div>' +
          '<div class="nmb-mile" id="nmb-mile">' +
            '<div class="nmb-mile-hd">' +
              '<span class="nmb-stage" id="nmb-stage">限量通缩进行中</span>' +
              '<strong class="nmb-next" id="nmb-next">—</strong>' +
            '</div>' +
            '<div class="nmb-track">' +
              '<div class="nmb-rail">' +
                '<div class="nmb-rail-bg"></div>' +
                '<div class="nmb-fill" id="nmb-fill"></div>' +
                TIERS.map(function (t, idx) {
                  var leftPct = (idx / (TIERS.length - 1)) * 100;
                  return '<i class="nmb-tdot" data-idx="' + idx + '" style="left:' + leftPct + '%"></i>';
                }).join("") +
              '</div>' +
              '<div class="nmb-nodes" id="nmb-nodes">' +
                TIERS.map(function (t, idx) {
                  var leftPct = (idx / (TIERS.length - 1)) * 100;
                  var edge = idx === 0 ? " first" : idx === TIERS.length - 1 ? " last" : "";
                  return '<div class="nmb-node' + edge + '" data-idx="' + idx + '" style="left:' + leftPct + '%"><b>' + n(t.at) + '</b><span>' + t.name + '</span></div>';
                }).join("") +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="nmb-jump-row"><button type="button" class="nmb-jump" id="nmb-jump">↓ 选择我的域名一键批量销毁</button></div>' +
        '</section>' +
        '<section class="card nmx-card nmb-console" id="nmb-console">' +
          '<div class="nmb-chead">' +
            '<div><h2>一键批量销毁</h2><p class="muted">单笔原子销毁最多 50 枚 · 转入黑洞永久消失 · 主名字链上自动锁定保护</p></div>' +
            '<button type="button" class="nmx-walbtn nmb-walbtn" id="nmb-walbtn">👛 连接钱包</button>' +
          '</div>' +
          '<div id="nmb-apstrip" hidden></div>' +
          '<div id="nmb-body"></div>' +
          '<div class="nmb-sticky" id="nmb-sticky" hidden>' +
            '<div class="nmb-sticky-in">' +
              '<div class="nmb-st-info"><strong id="nmb-st-cnt">已选 0 枚</strong><span id="nmb-st-preview"></span></div>' +
              '<button type="button" class="nmb-cta" id="nmb-go">🔥 准备销毁</button>' +
            '</div>' +
          '</div>' +
          '<div id="nmb-confirm" hidden></div>' +
          '<div id="nmb-result" hidden></div>' +
        '</section>' +
        '<div class="nmb-boards">' +
          '<section class="card nmx-card nmb-board">' +
            '<div class="card-head"><h3>🏆 创世销毁英雄榜</h3><span class="muted" id="nmb-top-sub">链上累计销毁 Top 10</span></div>' +
            '<ul class="nmb-toplist" id="nmb-toplist"><li class="muted">读取链上数据中…</li></ul>' +
          '</section>' +
          '<section class="card nmx-card nmb-board">' +
            '<div class="card-head"><h3>🔥 最新链上销毁</h3><span class="muted">点任意一行进中文账本核验</span></div>' +
            '<ul class="nmb-feed" id="nmb-feed"><li class="muted">读取链上数据中…</li></ul>' +
          '</section>' +
        '</div>';

      var copyDead = root.querySelector("#nmb-copy-dead");
      if (copyDead) copyDead.onclick = function () {
        var doneCopy = function () { copyDead.textContent = "已复制"; setTimeout(function () { if (alive()) copyDead.textContent = "复制"; }, 1800); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(DEAD).then(doneCopy, doneCopy);
        else doneCopy();
      };
      var jumpBtn = root.querySelector("#nmb-jump");
      if (jumpBtn) jumpBtn.onclick = function () {
        var c = root.querySelector("#nmb-console");
        if (c) c.scrollIntoView({ behavior: "smooth", block: "start" });
      };

      function paintFlip(leftVal) {
        var box = root.querySelector("#nmb-flip");
        if (!box) return;
        var val = Math.max(0, Math.floor(Number(leftVal) || 0));
        var raw = String(val).padStart(4, "0");
        var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        var chars = [];
        for (var i = 0; i < raw.length; i++) {
          if (val >= 1000 && raw.length - i === 3 && i > 0) chars.push({ sep: true, ch: "," });
          chars.push({ sep: false, ch: raw[i], pos: i });
        }
        var oldRaw = prevFlipStr;
        box.innerHTML = chars.map(function (c) {
          if (c.sep) return '<em class="nmb-comma">,</em>';
          var changed = !reduce && oldRaw && oldRaw.length === raw.length && oldRaw[c.pos] !== c.ch;
          return '<span class="nmb-digit' + (changed ? " tick" : "") + '"><b>' + c.ch + "</b></span>";
        }).join("");
        prevFlipStr = raw;
      }

      function paintMilestones(leftVal) {
        var fill = root.querySelector("#nmb-fill"), stageEl = root.querySelector("#nmb-stage"), nextEl = root.querySelector("#nmb-next");
        var nodes = root.querySelectorAll("#nmb-nodes .nmb-node");
        var dots = root.querySelectorAll("#nmb-mile .nmb-tdot");
        var v = Math.max(0, Math.floor(Number(leftVal) || 0));
        var segs = TIERS.length - 1, pct = 0, nextIdx = -1, reachedIdx = 0;
        if (v >= TIERS[0].at) {
          pct = 0; nextIdx = 1; reachedIdx = 0;
        } else if (v <= TIERS[segs].at) {
          pct = 100; nextIdx = -1; reachedIdx = segs;
        } else {
          for (var i = 0; i < segs; i++) {
            if (v <= TIERS[i].at && v > TIERS[i + 1].at) {
              var frac = (TIERS[i].at - v) / (TIERS[i].at - TIERS[i + 1].at);
              pct = ((i + frac) / segs) * 100;
              reachedIdx = i;
              nextIdx = i + 1;
              break;
            }
          }
        }
        if (fill) fill.style.width = Math.max(0, Math.min(100, pct)).toFixed(2) + "%";
        nodes.forEach(function (nd, idx) {
          nd.classList.toggle("done", idx <= reachedIdx && (idx > 0 || v < TIERS[0].at));
          nd.classList.toggle("next", idx === nextIdx);
        });
        dots.forEach(function (dt, idx) {
          dt.classList.toggle("done", idx <= reachedIdx && (idx > 0 || v < TIERS[0].at));
          dt.classList.toggle("next", idx === nextIdx);
        });
        if (stageEl) {
          stageEl.textContent = v <= TIERS[segs].at ? "🏆 已达「绝世」终极稀缺"
            : reachedIdx === 0 ? "当前阶段：限量通缩中"
            : "已达成「" + TIERS[reachedIdx].name + "」稀缺阶段";
        }
        if (nextEl) {
          if (nextIdx >= 0) {
            var diff = Math.max(0, v - TIERS[nextIdx].at);
            nextEl.textContent = "距 " + n(TIERS[nextIdx].at) + " 枚「" + TIERS[nextIdx].name + "」线仅差 " + n(diff) + " 枚";
          } else {
            nextEl.textContent = "全网仅存 " + n(v) + " 枚 · 绝世罕见";
          }
        }
      }

      function applyBurnStats(j) {
        if (!alive() || !j) return;
        var gTot = (typeof j.genTotal === "number" && j.genTotal > 0) ? j.genTotal : (typeof stGot === "number" && stGot > 0 ? stGot : null);
        var gBurn = typeof j.genBurned === "number" ? j.genBurned : (stGenBurn !== null ? stGenBurn : null);
        var gLeft = typeof j.genLeft === "number" ? j.genLeft : (gTot !== null && gBurn !== null ? Math.max(0, gTot - gBurn) : null);
        var totBurn = Number(j.n) || (gBurn || 0);
        curGenTotal = gTot; curGenBurned = gBurn; curGenLeft = gLeft; curTotalBurn = totBurn;
        if (gLeft !== null) {
          paintFlip(gLeft);
          paintMilestones(gLeft);
        }
        var rate = (gTot && gBurn !== null) ? (gBurn / gTot * 100).toFixed(2) : "—";
        var rm = root.querySelector("#nmb-recon-main"), rs = root.querySelector("#nmb-recon-sub");
        if (rm && gTot !== null && gBurn !== null) {
          rm.innerHTML = '<span class="nmb-nowrap">初始限量 <b>' + n(gTot) + '</b> 枚</span><i class="nmb-dotsep">·</i><span class="nmb-nowrap">创世永久销毁 <b class="nmb-hot">' + n(gBurn) + '</b> 枚</span><i class="nmb-dotsep">·</i><span class="nmb-nowrap">通缩率 <b class="nmb-gold">' + rate + '%</b></span>';
        }
        if (rs) {
          var extra = (gBurn !== null && totBurn > gBurn) ? '<span class="nmb-nowrap">含普通域名全网共销毁 <b>' + n(totBurn) + '</b> 枚</span><i class="nmb-dotsep">·</i>' : "";
          rs.innerHTML = extra + '<span class="nmb-nowrap">黑洞 <code>0x0000…dEaD</code></span><button type="button" class="nmb-copy" id="nmb-copy-dead">复制</button><a class="nmb-verify" href="#/scan/' + DEAD + '">链上验账 ↗</a>' + (BATCH_BURNER ? '<i class="nmb-dotsep">·</i><a class="nmb-verify" href="#/scan/' + BATCH_BURNER + '">批量合约 ↗</a>' : '');
          var cb = root.querySelector("#nmb-copy-dead");
          if (cb) cb.onclick = function () {
            var ok = function () { cb.textContent = "已复制"; setTimeout(function () { if (alive()) cb.textContent = "复制"; }, 1800); };
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(DEAD).then(ok, ok); else ok();
          };
        }
        paintBoards(j);
        updateSticky();
      }

      function paintBoards(j) {
        var topUl = root.querySelector("#nmb-toplist"), topSub = root.querySelector("#nmb-top-sub");
        var top = Array.isArray(j.top) ? j.top : [];
        if (topSub && top.length) topSub.textContent = "链上累计销毁 Top " + top.length;
        if (topUl) {
          if (!top.length) {
            topUl.innerHTML = '<li class="muted">暂无销毁排行记录</li>';
          } else {
            topUl.innerHTML = top.map(function (row, idx) {
              var addr = String(row.a || "").toLowerCase();
              var shortA = esc(addr.slice(0, 6) + "…" + addr.slice(-4));
              var medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "#" + (idx + 1);
              var cls = idx < 3 ? " nmb-rk-top" + (idx + 1) : "";
              var disp = topNames[addr] ? esc(topNames[addr]) + ".ailgns" : shortA;
              return '<li><a class="nmb-toprow" href="#/scan/' + esc(addr) + '">' +
                '<span class="nmb-rk' + cls + '">' + medal + '</span>' +
                '<span class="nmb-who" data-addr="' + esc(addr) + '"><b>' + disp + '</b>' + (topNames[addr] ? '<small>' + shortA + "</small>" : "") + '</span>' +
                '<span class="nmb-tcnt"><b>🔥 ' + n(row.g || 0) + ' 创世</b>' + (row.p ? '<small>含普通共 ' + n(row.n) + ' 枚</small>' : '<small>累计 ' + n(row.n) + ' 枚</small>') + '</span>' +
                '</a></li>';
            }).join("");
            if (A.nm && A.nm.primaryOf) {
              top.forEach(function (row) {
                var addr = String(row.a || "").toLowerCase();
                if (!addr || topNames[addr] !== undefined) return;
                topNames[addr] = "";
                A.nm.primaryOf(addr).then(function (nmStr) {
                  if (!nmStr || !alive()) return;
                  var cleanNm = String(nmStr).replace(/\.ailgns$/, "");
                  topNames[addr] = cleanNm;
                  var el = topUl.querySelector('.nmb-who[data-addr="' + addr + '"]');
                  if (el) el.innerHTML = "<b>" + esc(cleanNm) + ".ailgns</b><small>" + esc(addr.slice(0, 6) + "…" + addr.slice(-4)) + "</small>";
                });
              });
            }
          }
        }
        var feedUl = root.querySelector("#nmb-feed");
        if (feedUl) {
          var all = Array.isArray(j.list) ? j.list : [], FOLD = 8;
          feedUl.innerHTML = all.slice(0, 60).map(function (x, idx) {
            var who = x.from ? esc(String(x.from).slice(0, 6) + "…" + String(x.from).slice(-4)) : "";
            var href = x.tx ? "#/scan/" + esc(x.tx) : "#/scan/" + esc(x.from || DEAD);
            return '<li' + (idx >= FOLD ? ' class="more"' : "") + '><a class="nmb-frow" href="' + href + '">' +
              '<span class="nmb-fname"><b>' + esc(x.label || "（未知）") + '.ailgns</b>' +
                (x.no ? '<em class="nmb-tag-g">🌟 创世 #' + n(x.no) + '</em>' : '<em class="nmb-tag-p">普通域名</em>') +
              '</span>' +
              '<span class="nmb-fmeta"><small>' + who + (x.t ? " · " + ago((Date.now() - x.t) / 1000) : "") + '</small><i>账本 ›</i></span>' +
              '</a></li>';
          }).join("") || '<li class="muted">还没有销毁记录</li>';
          var oldMore = feedUl.nextElementSibling;
          if (oldMore && oldMore.classList.contains("nmb-fmore")) oldMore.remove();
          if (all.length > FOLD) {
            feedUl.classList.add("fold");
            var mb = document.createElement("button");
            mb.type = "button"; mb.className = "gs-bmore nmb-fmore";
            mb.textContent = "展开全部 " + n(Math.min(all.length, 60)) + " 条 ▾";
            mb.onclick = function () {
              var f = feedUl.classList.toggle("fold");
              mb.textContent = f ? "展开全部 " + n(Math.min(all.length, 60)) + " 条 ▾" : "收起 ▴";
            };
            feedUl.after(mb);
          }
        }
      }

      function fetchBurnStats() {
        var reqS = ++statsReqSeq;
        return fetch("/api/name-burns", { cache: "no-store" })
          .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
          .then(function (j) {
            if (!alive() || reqS !== statsReqSeq || !j) return;
            lastBurnData = j;
            if (typeof j.genBurned === "number") stGenBurn = j.genBurned;
            if (typeof j.genTotal === "number" && j.genTotal > 0) stGot = j.genTotal;
            stBurn = Number(j.n) || 0;
            paintStats();
            applyBurnStats(j);
          }).catch(function () {});
      }

      function getSelectedItems() {
        return walletList.filter(function (x) { return !!selected[x.id] && !x.isPrimary; });
      }
      function filteredList() {
        var qv = searchQ.trim().toLowerCase().replace(/\.ailgns$/, "");
        var arr = walletList.filter(function (x) {
          if (filterKind === "gen" && !x.no) return false;
          if (filterKind === "plain" && x.no) return false;
          if (filterKind === "bought" && x.rs) return false;
          if (qv) {
            var hitLabel = String(x.label || "").toLowerCase().indexOf(qv) >= 0;
            var hitNo = x.no && (String(x.no).indexOf(qv.replace(/^#/, "")) >= 0);
            if (!hitLabel && !hitNo) return false;
          }
          return true;
        });
        arr.sort(function (a, b) {
          if (a.isPrimary !== b.isPrimary) return a.isPrimary ? 1 : -1; // 主名字放最后，避免挡视线
          if (sortBy === "no_desc") {
            if (!!a.no !== !!b.no) return a.no ? -1 : 1;
            return (b.no || 0) - (a.no || 0) || a.label.localeCompare(b.label);
          }
          if (sortBy === "no_asc") {
            if (!!a.no !== !!b.no) return a.no ? -1 : 1;
            return (a.no || 1e9) - (b.no || 1e9) || a.label.localeCompare(b.label);
          }
          return a.label.localeCompare(b.label);
        });
        return arr;
      }

      function updateSticky() {
        var bar = root.querySelector("#nmb-sticky");
        if (!bar) return;
        var sel = getSelectedItems();
        if (!acct || !primaryReadOk || !sel.length || burning) { bar.hidden = true; return; }
        bar.hidden = false;
        var gCnt = sel.filter(function (x) { return x.no > 0; }).length;
        var pCnt = sel.length - gCnt;
        var cntEl = root.querySelector("#nmb-st-cnt"), preEl = root.querySelector("#nmb-st-preview"), goBtn = root.querySelector("#nmb-go");
        if (cntEl) cntEl.textContent = "已选 " + n(sel.length) + " 枚" + (gCnt && pCnt ? "（创世 " + gCnt + " · 普通 " + pCnt + "）" : gCnt ? "（创世域名）" : "（普通域名）");
        if (preEl) {
          if (gCnt > 0 && curGenLeft !== null) {
            var after = Math.max(0, curGenLeft - gCnt);
            preEl.innerHTML = '创世剩余 <span class="nmb-nowrap"><b>' + n(curGenLeft) + '</b> → <b class="nmb-gold">' + n(after) + ' 枚</b></span><small class="nmb-st-risk">销毁后永久不可恢复</small>';
          } else {
            preEl.innerHTML = '<span>转入黑洞 0x000…dEaD</span><small class="nmb-st-risk">销毁后永久不可恢复</small>';
          }
        }
        if (goBtn) goBtn.textContent = "🔥 准备销毁 " + n(sel.length) + " 枚";
      }

      function paintApprovalStrip() {
        var strip = root.querySelector("#nmb-apstrip");
        if (!strip) return;
        if (!acct || !BATCH_BURNER || !isAp) { strip.hidden = true; strip.innerHTML = ""; return; }
        strip.hidden = false;
        strip.innerHTML = '<div class="nmb-apstrip"><span>🔓 已开启批量销毁合约授权（零托管，仅本人调用有效）</span><button type="button" class="nmb-rvk" id="nmb-rvk-btn"' + (burning ? " disabled" : "") + '>收回授权</button></div>';
        var rb = strip.querySelector("#nmb-rvk-btn");
        if (rb) rb.onclick = function () {
          if (burning) return;
          // 撤销授权时立即作废已打开的确认面板，避免确认文案与实际执行模式不一致
          if (confirmOpen) { confirmOpen = false; confirmSnap = null; paintConfirmPanel(); updateSticky(); }
          rb.disabled = true; rb.textContent = "钱包确认中…";
          var nft = (A.nm && A.nm.AILGNS_NFT) || "0xbc408e9d7350967e7247c917a086cb4ece0ed988";
          A.nm.tx(nft, "0xa22cb465" + A.pad(BATCH_BURNER) + "0".repeat(64), function () {}, "收回批量销毁合约授权，请在钱包确认").then(function () {
            if (!alive()) return;
            isAp = false;
            confirmOpen = false; confirmSnap = null;
            paintConfirmPanel();
            paintApprovalStrip();
            updateSticky();
          }, function (e) {
            if (!alive()) return;
            rb.disabled = false; rb.textContent = "收回授权";
            if (e && e.message !== "已取消") A.errTip((e && e.message) || "收回授权失败", rb);
          });
        };
      }

      function paintConfirmPanel() {
        var box = root.querySelector("#nmb-confirm");
        if (!box) return;
        var sel = getSelectedItems();
        if (!confirmOpen || !sel.length || !primaryReadOk) { confirmSnap = null; box.hidden = true; box.innerHTML = ""; return; }
        box.hidden = false;
        var gCnt = sel.filter(function (x) { return x.no > 0; }).length;
        var pCnt = sel.length - gCnt;
        var highItems = sel.filter(function (x) { return (x.no > 0 && x.no <= 100) || isHighShort(x.label); });
        var useBatchContract = !!(BATCH_BURNER && (sel.length > 1 || isAp));
        var batches = useBatchContract ? Math.ceil(sel.length / BATCH_MAX) : 1;
        // 锁定确认快照（账户 + 授权态 + 交易路径 + 域名清单），执行前严格比对，任何变化强制重新核对
        var snap = {
          acct: acct,
          isAp: isAp,
          useBatchContract: useBatchContract,
          idsKey: sel.map(function (x) { return x.id; }).join(",")
        };
        confirmSnap = snap;
        var previewNames = sel.slice(0, 18).map(function (x) {
          return '<span class="nmb-cpill' + (x.no ? " g" : "") + '">' + esc(x.label) + ".ailgns" + (x.no ? " #" + n(x.no) : "") + "</span>";
        }).join("") + (sel.length > 18 ? '<span class="nmb-cpill more">…等共 ' + n(sel.length) + " 枚</span>" : "");
        var modeTip = !useBatchContract
          ? "仅 1 枚：发交易前将实时复核你的链上主名字，直接转入黑洞地址，钱包确认 <b>1 次</b>完成，无需授权。"
          : (isAp ? "已授权零托管批量销毁合约：本次分 <b>" + batches + " 批</b>（每批最多 50 枚），钱包仅需确认 <b>" + batches + " 次</b>即可全部销毁，且链上合约自动保护主名字。"
            : "首次批量销毁需先授权 1 次（零托管，仅本人调用有效），再分 <b>" + batches + " 批</b>（每批最多 50 枚）一键原子销毁，链上合约无条件保护主名字。");
        var protectNote = useBatchContract ? "你的主名字已由链上合约锁定保护。" : "发交易前将再次严格校验链上主名字防误烧。";
        box.innerHTML =
          '<div class="nmb-cbox">' +
            '<div class="nmb-chd"><h3>⚠️ 最后核对：永久销毁 ' + n(sel.length) + ' 枚域名</h3><button type="button" class="nmb-cx" id="nmb-cback">返回修改</button></div>' +
            '<p class="nmb-cwarn">销毁 = 转入黑洞地址 <code>0x0000…dEaD</code>，<b>永久不可撤销、永不退回</b>。' + protectNote + '</p>' +
            (highItems.length ? '<div class="nmb-chigh"><b>💎 高价值提醒：</b>你勾选了 ' + highItems.length + ' 枚极稀小号（#1–#100）或短位高价名（' + highItems.slice(0, 6).map(function (x) { return esc(x.label) + ".ailgns" + (x.no ? " #" + x.no : ""); }).join("、") + (highItems.length > 6 ? "…" : "") + '），请确认无误后再销毁！</div>' : "") +
            '<div class="nmb-cmeta">' +
              '<span>创世域名 <b>' + n(gCnt) + '</b> 枚</span>' +
              '<span>普通域名 <b>' + n(pCnt) + '</b> 枚</span>' +
              (gCnt > 0 && curGenLeft !== null ? '<span>销毁后创世现存 <b class="nmb-gold">' + n(Math.max(0, curGenLeft - gCnt)) + ' 枚</b></span>' : "") +
            '</div>' +
            '<div class="nmb-clist">' + previewNames + '</div>' +
            '<p class="muted nmb-cmode">' + modeTip + '</p>' +
            '<p class="nmb-cst" id="nmb-cst"></p>' +
            '<div class="nmb-cacts">' +
              '<button type="button" class="ghost nmb-cbtn-no" id="nmb-cno">再想想</button>' +
              '<button type="button" class="nmb-cbtn-go" id="nmb-cgo">🔥 确认永久销毁 ' + n(sel.length) + ' 枚</button>' +
            '</div>' +
          '</div>';
        var closeFn = function () { if (burning) return; confirmOpen = false; confirmSnap = null; paintConfirmPanel(); updateSticky(); };
        var b1 = box.querySelector("#nmb-cback"), b2 = box.querySelector("#nmb-cno"), go = box.querySelector("#nmb-cgo");
        if (b1) b1.onclick = closeFn;
        if (b2) b2.onclick = closeFn;
        if (go) go.onclick = function () { executeBatchBurn(sel, snap); };
        setTimeout(function () { if (alive() && !box.hidden) box.scrollIntoView({ behavior: "smooth", block: "center" }); }, 60);
      }

      // 严格链上回执核验（fail-closed）：必须拉到 rc 且 status===0x1，仅将真实匹配 Transfer(from→DEAD, tokenId) 的域名计入已销毁
      function waitVerifiedBurns(txHash, expectedList, fromAddr, nftAddr, say) {
        if (!txHash || !A.wallet || !A.wallet.rpcOn) return Promise.resolve({ state: "unverified", matched: [] });
        var deadTopic = "0x" + DEAD.slice(2).toLowerCase().padStart(64, "0");
        var acctTopic = "0x" + fromAddr.slice(2).toLowerCase().padStart(64, "0");
        var byId = {};
        expectedList.forEach(function (x) { byId[x.id.toLowerCase()] = x; });
        var tries = 0, MAX_TRIES = 10;
        function poll() {
          if (!alive()) return Promise.resolve({ state: "unverified", matched: [] });
          return A.wallet.rpcOn("anubis", "eth_getTransactionReceipt", [txHash]).then(function (rc) {
            if (!rc) {
              if (++tries >= MAX_TRIES) return { state: "unverified", matched: [] };
              if (say) say("⏳ 等待链上回执核验中（" + tries + "/" + MAX_TRIES + "）…");
              return new Promise(function (r) { setTimeout(r, 1500); }).then(poll);
            }
            if (String(rc.status || "").toLowerCase() !== "0x1") return { state: "reverted", matched: [] };
            var logs = Array.isArray(rc.logs) ? rc.logs : [], seen = {}, matched = [];
            logs.forEach(function (lg) {
              if (!lg || String(lg.address || "").toLowerCase() !== nftAddr.toLowerCase()) return;
              var tp = lg.topics || [];
              if (tp.length >= 4 && String(tp[0]).toLowerCase() === T_XFER_TOPIC && String(tp[1]).toLowerCase() === acctTopic && String(tp[2]).toLowerCase() === deadTopic) {
                var tid = String(tp[3]).toLowerCase().replace(/^0x/, "");
                if (byId[tid] && !seen[tid]) { seen[tid] = 1; matched.push(byId[tid]); }
              }
            });
            return { state: "ok", matched: matched };
          }, function () {
            if (++tries >= MAX_TRIES) return { state: "unverified", matched: [] };
            return new Promise(function (r) { setTimeout(r, 1500); }).then(poll);
          });
        }
        return poll();
      }

      function executeBatchBurn(items, snap) {
        if (burning || !items.length || !acct) return;
        var runAcct = acct;
        var liveA = String((A.nm && A.nm.account && A.nm.account()) || "").toLowerCase();
        if (liveA && liveA !== runAcct) { loadWallet(liveA); return; }
        var validItems = items.filter(function (x) { return x && !x.isPrimary && validHexId(x.id); });
        if (!primaryReadOk || !validItems.length) {
          confirmOpen = false; confirmSnap = null; paintConfirmPanel(); updateSticky();
          return;
        }
        // 核验确认快照一致性（账户 / 授权态 / 域名清单均未发生漂移），任何变更强制重新核对
        var curIdsKey = validItems.map(function (x) { return x.id; }).join(",");
        if (!snap || confirmSnap !== snap || snap.acct !== runAcct || snap.isAp !== isAp || snap.idsKey !== curIdsKey) {
          confirmOpen = false; confirmSnap = null;
          paintConfirmPanel(); updateSticky();
          A.errTip("授权状态或选择清单已变化，请重新核对确认后再销毁", root.querySelector("#nmb-go") || root);
          return;
        }
        burning = true;
        walletReqSeq++; // 立即作废销毁前发起的未完成钱包读取，防止旧列表覆盖新状态
        updateSticky();
        paintApprovalStrip();
        paintWalletUI(); // 立即冻结搜索框、排序、筛选、快选、网格全部复选框与刷新按钮
        var box = root.querySelector("#nmb-confirm");
        var st = box && box.querySelector("#nmb-cst");
        var go = box && box.querySelector("#nmb-cgo");
        var b1 = box && box.querySelector("#nmb-cback");
        var b2 = box && box.querySelector("#nmb-cno");
        if (go) { go.disabled = true; go.textContent = "执行中，请在钱包确认…"; }
        if (b1) b1.disabled = true;
        if (b2) b2.disabled = true;
        var say = function (t) { if (st) st.textContent = t || ""; };
        var nft = (A.nm && A.nm.AILGNS_NFT) || "0xbc408e9d7350967e7247c917a086cb4ece0ed988";

        var burnedIds = {}, burnedItems = [], txHashes = [], skippedTotal = 0, unverifiedTx = "", stopped = false;

        function finishBurn(errMsg, needReloadWallet) {
          burning = false;
          if (burnedItems.length || unverifiedTx) {
            walletList = walletList.filter(function (x) { return !burnedIds[x.id]; });
            // 清空本轮所有已提交选择（含被跳过/受保护项），防止残留单项被误点直烧
            validItems.forEach(function (x) { delete selected[x.id]; });
            confirmOpen = false; confirmSnap = null;
            paintConfirmPanel();
            paintWalletUI();
            var gDone = burnedItems.filter(function (x) { return x.no > 0; }).length;
            var resBox = root.querySelector("#nmb-result");
            if (resBox) {
              resBox.hidden = false;
              var headTxt = burnedItems.length
                ? ('🔥 链上已核验永久销毁 ' + n(burnedItems.length) + ' 枚域名' + (gDone ? '（含创世 ' + n(gDone) + ' 枚）' : ''))
                : '⏳ 交易已广播，等待链上回执核验';
              var extraNotes = [];
              if (skippedTotal > 0) extraNotes.push("另有 " + skippedTotal + " 枚已被合约跳过或受保护，未销毁（已自动取消勾选）。");
              if (unverifiedTx) extraNotes.push("有交易暂未拉到链上回执，请点下方账本链接核验后刷新钱包。");
              if (errMsg) extraNotes.push(errMsg);
              resBox.innerHTML =
                '<div class="nmb-done">' +
                  '<b>' + headTxt + '</b>' +
                  '<p>域名转入黑洞地址 <code>0x0000…dEaD</code> 后不可撤销，全网创世稀缺倒计时将以链上实时数据为准同步更新。' + (extraNotes.length ? '<br><span class="nmb-warn-txt">' + esc(extraNotes.join(" ")) + '</span>' : '') + '</p>' +
                  '<div class="nmb-txlinks">' + txHashes.map(function (h, i) {
                    return '<a href="#/scan/' + esc(h) + '">📒 第 ' + (i + 1) + ' 批链上凭证 (' + esc(h.slice(0, 8) + '…' + h.slice(-6)) + ') ›</a>';
                  }).join("") + '</div>' +
                '</div>';
              resBox.scrollIntoView({ behavior: "smooth", block: "center" });
            }
            paintApprovalStrip();
            if (burnedItems.length) {
              try { fetch("/api/hit?e=batchburn", { method: "POST" }); } catch (e0) {}
            }
            setTimeout(function () { if (alive()) { fetchBurnStats(); try { loadBurns(); } catch (e1) {} } }, 3500);
            setTimeout(function () {
              if (!alive()) return;
              if (acct === runAcct && !burning) loadWallet(runAcct);
              fetchBurnStats();
              try { loadBurns(); } catch (e2) {}
            }, 12000);
          } else {
            if (needReloadWallet) {
              validItems.forEach(function (x) { delete selected[x.id]; });
              confirmOpen = false; confirmSnap = null;
              paintConfirmPanel();
            } else {
              if (go) { go.disabled = false; go.textContent = "🔥 确认永久销毁 " + n(validItems.length) + " 枚"; }
              if (b1) b1.disabled = false;
              if (b2) b2.disabled = false;
            }
            paintWalletUI(); // 解除冻结并保证复选框状态与 selected 100% 同步
            paintApprovalStrip();
            if (errMsg && errMsg !== "已取消") { say(errMsg); A.errTip(errMsg, go || box); }
            else say("已取消，未销毁任何域名。");
            if (needReloadWallet && acct === runAcct) setTimeout(function () { if (alive() && !burning) loadWallet(runAcct); }, 800);
          }
          updateSticky();
        }

        function checkSameAcct() {
          var nowA = String((A.nm && A.nm.account && A.nm.account()) || "").toLowerCase();
          if (nowA && nowA !== runAcct) throw new Error("钱包账户已切换，已中止本次操作");
        }

        // 严格按确认快照锁定的路径执行（单枚直转前实时复核主名字标签 + tokenId 双重比对）
        if (!snap.useBatchContract) {
          var one = validItems[0];
          say("🛡️ 正在实时复核你的链上主名字保护状态…");
          var pChk = (A.nm && A.nm.primaryOfStrict) ? A.nm.primaryOfStrict(runAcct) : Promise.reject(new Error("主名字校验接口未就绪"));
          pChk.then(function (livePrim) {
            checkSameAcct();
            var normP = normLabel(livePrim), normOne = normLabel(one.label);
            if (normP && normP === normOne) {
              primaryLabel = normP;
              throw new Error("🛡️ 已拦截：" + one.label + ".ailgns 是你当前生效的主名字，不可直接销毁");
            }
            if (normP && A.nm && A.nm.idOf) {
              return A.nm.idOf(normP).then(function (primIdHex) {
                if (primIdHex && String(primIdHex).toLowerCase() === one.id.toLowerCase()) {
                  primaryLabel = normP;
                  throw new Error("🛡️ 已拦截：" + one.label + ".ailgns 是你当前生效的主名字，不可直接销毁");
                }
              });
            }
          }).then(function () {
            checkSameAcct();
            var data1 = "0x23b872dd" + A.pad(runAcct) + A.pad(DEAD) + one.id.toLowerCase();
            return A.nm.tx(nft, data1, say, "🔥 永久销毁 " + one.label + ".ailgns" + (one.no ? "（创世 #" + one.no + "）" : "") + "，请在钱包确认");
          }).then(function (h) {
            if (h) txHashes.push(h);
            return waitVerifiedBurns(h, [one], runAcct, nft, say).then(function (vr) {
              if (vr.state === "reverted") { finishBurn("链上交易已回滚，未销毁任何域名", true); return; }
              if (vr.state === "unverified") { unverifiedTx = h || "pending"; finishBurn("", true); return; }
              if (!vr.matched.length) { finishBurn("链上回执未检测到该域名转入黑洞，请刷新核对", true); return; }
              vr.matched.forEach(function (x) { burnedIds[x.id] = 1; burnedItems.push(x); });
              finishBurn("", false);
            });
          }).catch(function (e) {
            var m = (e && e.message) || "主名字校验失败，已中止销毁";
            finishBurn(m, /已拦截|已切换/.test(m));
          });
          return;
        }

        // 走零托管批量销毁合约 AilgnsNameBatchBurner（单笔最多 50 枚原子执行，链上无条件 PRIMARY_PROTECTED）
        function chunks(arr, size) { var out = []; for (var i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size)); return out; }
        function seqP(arr, fn) { return arr.reduce(function (p, it, idx) { return p.then(function () { return fn(it, idx); }); }, Promise.resolve()); }
        var grps = chunks(validItems, BATCH_MAX);
        (isAp ? Promise.resolve() : Promise.resolve().then(checkSameAcct).then(function () {
          return A.nm.tx(nft, "0xa22cb465" + A.pad(BATCH_BURNER) + "0".repeat(63) + "1", say, "第 1 步：授权零托管批量销毁合约（仅本人调用有效），请在钱包确认").then(function () { isAp = true; paintApprovalStrip(); });
        }))
          .then(function () {
            return seqP(grps, function (grp, gi) {
              if (stopped) return;
              checkSameAcct();
              var dl = Math.floor(Date.now() / 1000) + 1800;
              var calldata = encBatchBurn(grp.map(function (x) { return x.id; }), dl);
              var tip = "🔥 批量销毁第 " + (gi + 1) + "/" + grps.length + " 批（本批 " + grp.length + " 枚），请在钱包确认";
              return A.nm.tx(BATCH_BURNER, calldata, say, tip).then(function (h) {
                if (h) txHashes.push(h);
                return waitVerifiedBurns(h, grp, runAcct, nft, say).then(function (vr) {
                  if (vr.state === "reverted") {
                    stopped = true;
                    finishBurn("第 " + (gi + 1) + " 批链上已回滚（可能包含受保护的主名字或状态变化），已停止后续批次", true);
                    throw new Error("__HANDLED__");
                  }
                  if (vr.state === "unverified") {
                    stopped = true;
                    unverifiedTx = h || "pending";
                    finishBurn("第 " + (gi + 1) + " 批暂未拉到链上回执，已暂停后续批次以防重复提交", true);
                    throw new Error("__HANDLED__");
                  }
                  if (!vr.matched.length) {
                    stopped = true;
                    finishBurn("第 " + (gi + 1) + " 批回执未检测到有效销毁记录，已停止后续批次并刷新钱包", true);
                    throw new Error("__HANDLED__");
                  }
                  vr.matched.forEach(function (x) { if (!burnedIds[x.id]) { burnedIds[x.id] = 1; burnedItems.push(x); } });
                  if (vr.matched.length < grp.length) skippedTotal += (grp.length - vr.matched.length);
                });
              }, function (e) {
                if (e && e.message === "__HANDLED__") throw e;
                stopped = true;
                var msg = (e && e.message) || "销毁中断";
                if (burnedItems.length) finishBurn("已中断：已完成 " + burnedItems.length + " 枚，剩余未执行（" + msg + "）", true);
                else finishBurn(msg, false);
                throw new Error("__HANDLED__");
              });
            });
          })
          .then(function () { if (!stopped) finishBurn("", false); })
          .catch(function (e) {
            if (e && e.message === "__HANDLED__") return;
            finishBurn((e && e.message) || "操作未完成", false);
          });
      }

      // 仅重绘域名网格、快选计数与加载更多（不销毁搜索输入框，防止中文输入法中断）
      function paintGridSection() {
        var body = root.querySelector("#nmb-body");
        var wrap = body && body.querySelector("#nmb-gridwrap");
        if (!wrap) return;
        var list = filteredList(), vis = list.slice(0, showLimit);
        var burnableInFilter = primaryReadOk ? list.filter(function (x) { return !x.isPrimary; }) : [];
        var selCount = getSelectedItems().length;
        var qAllBtn = body.querySelector(".nmb-qall");
        if (qAllBtn) qAllBtn.textContent = "全选本筛选 (" + n(burnableInFilter.length) + ")";
        var qbar = body.querySelector(".nmb-quick");
        var clrBtn = body.querySelector(".nmb-qclr");
        if (clrBtn) { if (selCount) clrBtn.textContent = "清空已选 (" + n(selCount) + ")"; else clrBtn.remove(); }
        else if (selCount && qbar) {
          var nb = document.createElement("button"); nb.type = "button"; nb.className = "nmb-qclr"; nb.setAttribute("data-q", "0"); nb.textContent = "清空已选 (" + n(selCount) + ")"; qbar.appendChild(nb);
        }
        wrap.innerHTML =
          '<div class="nmb-grid" id="nmb-grid">' +
            (vis.length ? vis.map(function (x) {
              var dis = !primaryReadOk || x.isPrimary || burning;
              var ck = !dis && !!selected[x.id];
              var topG = x.no > 0 && x.no <= 100;
              var hiS = isHighShort(x.label);
              var tags = [];
              if (x.no) tags.push('<em class="nmb-tg">🌟 创世 #' + n(x.no) + '</em>');
              else tags.push('<em class="nmb-tp">普通域名</em>');
              if (x.isPrimary) tags.push('<em class="nmb-tlock">🛡️ 主名字 · 已锁定</em>');
              else if (topG) tags.push('<em class="nmb-thi">👑 极稀小号</em>');
              else if (hiS) tags.push('<em class="nmb-thi">💎 短名</em>');
              var srcMeta = (!x.isPrimary && hasRs && !x.rs) ? '<span class="nmb-srcm">买来</span>' : "";
              return '<label class="nmb-item' + (ck ? " checked" : "") + (dis ? " locked" : "") + '">' +
                '<input type="checkbox" class="nmb-chk" data-id="' + esc(x.id) + '"' + (ck ? " checked" : "") + (dis ? " disabled" : "") + '>' +
                '<span class="nmb-ckmark" aria-hidden="true"></span>' +
                '<b class="nmb-inm">' + esc(x.label) + '<small>.ailgns</small></b>' +
                '<span class="nmb-itags">' + tags.join("") + srcMeta + '</span>' +
              '</label>';
            }).join("") : '<p class="muted nmb-none">当前筛选下没有匹配的域名</p>') +
          '</div>' +
          (list.length > showLimit ? '<button type="button" class="gs-bmore nmb-more" id="nmb-more">展开更多（还有 ' + n(list.length - showLimit) + ' 枚）▾</button>' : "");
        var grid = wrap.querySelector("#nmb-grid");
        if (grid) grid.onchange = function (e) {
          if (burning || !primaryReadOk) return;
          var c = e.target.closest(".nmb-chk"); if (!c || c.disabled) return;
          var id = c.getAttribute("data-id");
          if (c.checked) selected[id] = 1; else delete selected[id];
          var lbl = c.closest(".nmb-item");
          if (lbl) lbl.classList.toggle("checked", c.checked);
          var sc = getSelectedItems().length;
          var cb2 = body.querySelector(".nmb-qclr");
          if (cb2) { if (sc) cb2.textContent = "清空已选 (" + n(sc) + ")"; else cb2.remove(); }
          else if (sc && qbar) {
            var nb2 = document.createElement("button"); nb2.type = "button"; nb2.className = "nmb-qclr"; nb2.setAttribute("data-q", "0"); nb2.textContent = "清空已选 (" + n(sc) + ")"; qbar.appendChild(nb2);
          }
          if (confirmOpen) paintConfirmPanel();
          updateSticky();
        };
        var mb = wrap.querySelector("#nmb-more");
        if (mb) mb.onclick = function () { if (burning) return; showLimit += 60; paintGridSection(); };
      }

      function paintWalletUI() {
        var body = root.querySelector("#nmb-body"), wbtn = root.querySelector("#nmb-walbtn");
        if (!body) return;
        if (wbtn) { wbtn.textContent = acct ? ("🔄 " + A.short(acct)) : "👛 连接钱包"; wbtn.disabled = burning; }
        if (!acct) {
          body.innerHTML =
            '<div class="nmb-empty">' +
              '<div class="nmb-egrid">' +
                '<div><b>⚡ 单笔最多烧 50 枚</b><span>零托管批量合约原子执行，手机不用逐个狂点确认</span></div>' +
                '<div><b>🛡️ 主名字链上硬锁</b><span>当前主名字自动锁定不可勾选，合约层二次拦截防误烧</span></div>' +
                '<div><b>🛒 一键筛「买来的」</b><span>快速区分买来的域名与本人自注册域名，精准批量销毁</span></div>' +
              '</div>' +
              '<button type="button" class="nmb-cta nmb-con-cta" id="nmb-con-big">👛 连接钱包，选择要销毁的域名</button>' +
            '</div>';
          var cb = body.querySelector("#nmb-con-big");
          if (cb) cb.onclick = connectAndLoad;
          updateSticky();
          return;
        }
        var totalN = walletList.length;
        var genN = walletList.filter(function (x) { return x.no > 0; }).length;
        var plainN = totalN - genN;
        var boughtN = walletList.filter(function (x) { return !x.rs; }).length;
        if (!totalN) {
          body.innerHTML =
            '<div class="nmb-empty">' +
              '<p><b>钱包 ' + A.short(acct) + ' 里暂时没有可销毁的有效 .ailgns 域名</b></p>' +
              '<p class="muted">' + (expiredCnt ? '已过滤 ' + expiredCnt + ' 个已过期域名；' : '') + '挂在市场里出售中的域名需先撤单回钱包才能销毁。</p>' +
              '<div class="nmb-eacts"><button type="button" class="nmx-walbtn" id="nmb-go-mk">🛒 去域名市场扫单</button><button type="button" class="ghost nmb-refbtn" id="nmb-ref2">🔄 重新读取</button></div>' +
            '</div>';
          var gm = body.querySelector("#nmb-go-mk"), r2 = body.querySelector("#nmb-ref2");
          if (gm) gm.onclick = function () { if (window.__nmSwitchTab) window.__nmSwitchTab("market", true); };
          if (r2) r2.onclick = function () { if (!burning) loadWallet(acct); };
          updateSticky();
          return;
        }
        var list = filteredList();
        var burnableInFilter = primaryReadOk ? list.filter(function (x) { return !x.isPrimary; }) : [];
        var selCount = getSelectedItems().length;
        var lockDis = (!primaryReadOk || burning) ? " disabled" : "";
        body.innerHTML =
          (!primaryReadOk ? '<div class="nmb-note-warn"><span>⚠️ 主名字状态读取失败：为防止误烧你的主名字，已暂停勾选销毁，请重新读取主名字状态。</span><button type="button" class="nmb-rvk" id="nmb-retry-prim">🔄 重新读取</button></div>' : "") +
          '<div class="nmb-filters" id="nmb-filters">' +
            '<button type="button" data-fk="all"' + (filterKind === "all" ? ' class="on"' : "") + '>全部 <em>' + n(totalN) + '</em></button>' +
            '<button type="button" data-fk="gen"' + (filterKind === "gen" ? ' class="on"' : "") + '>🌟 仅创世 <em>' + n(genN) + '</em></button>' +
            (hasRs ? '<button type="button" data-fk="bought"' + (filterKind === "bought" ? ' class="on"' : "") + '>🛒 买来的 <em>' + n(boughtN) + '</em></button>' : "") +
            '<button type="button" data-fk="plain"' + (filterKind === "plain" ? ' class="on"' : "") + '>普通 <em>' + n(plainN) + '</em></button>' +
          '</div>' +
          '<div class="nmb-tools">' +
            '<input type="search" class="nmb-q" id="nmb-q" placeholder="搜域名或创世编号…" value="' + esc(searchQ) + '"' + (burning ? " disabled" : "") + '>' +
            '<select class="nmb-sort" id="nmb-sort" aria-label="排序方式"' + (burning ? " disabled" : "") + '>' +
              '<option value="no_desc"' + (sortBy === "no_desc" ? " selected" : "") + '>编号从大到小（建议先烧大号）</option>' +
              '<option value="no_asc"' + (sortBy === "no_asc" ? " selected" : "") + '>编号从小到大</option>' +
              '<option value="name"' + (sortBy === "name" ? " selected" : "") + '>名称排序</option>' +
            '</select>' +
          '</div>' +
          '<div class="nmb-quick">' +
            '<button type="button" data-q="10"' + lockDis + '>选 10 枚</button>' +
            '<button type="button" data-q="20"' + lockDis + '>选 20 枚</button>' +
            '<button type="button" data-q="50"' + lockDis + '>选 50 枚</button>' +
            '<button type="button" class="nmb-qall" data-q="all"' + lockDis + '>全选本筛选 (' + n(burnableInFilter.length) + ')</button>' +
            (selCount ? '<button type="button" class="nmb-qclr" data-q="0"' + (burning ? " disabled" : "") + '>清空已选 (' + n(selCount) + ')</button>' : "") +
          '</div>' +
          '<div id="nmb-gridwrap"></div>' +
          '<p class="muted nmb-foot-tip">提示：挂在域名市场出售中的域名需先撤单回钱包才能销毁。' + (expiredCnt ? '（已自动隐藏 ' + expiredCnt + ' 个已过期域名）' : '') + '</p>';

        var rp = body.querySelector("#nmb-retry-prim");
        if (rp) rp.onclick = function () { if (!burning) loadWallet(acct); };
        var fbox = body.querySelector("#nmb-filters");
        if (fbox) fbox.onclick = function (e) {
          if (burning) return;
          var b = e.target.closest("button[data-fk]"); if (!b) return;
          filterKind = b.getAttribute("data-fk"); showLimit = 60;
          fbox.querySelectorAll("button[data-fk]").forEach(function (x) { x.classList.toggle("on", x === b); });
          paintGridSection();
        };
        var qi = body.querySelector("#nmb-q");
        if (qi) {
          qi.addEventListener("compositionstart", function () { qComposing = true; });
          qi.addEventListener("compositionend", function () { qComposing = false; if (burning) return; searchQ = qi.value; showLimit = 60; paintGridSection(); });
          qi.oninput = function (e) { if (burning || qComposing || (e && e.isComposing)) return; searchQ = qi.value; showLimit = 60; paintGridSection(); };
        }
        var sb = body.querySelector("#nmb-sort");
        if (sb) sb.onchange = function () { if (burning) return; sortBy = sb.value; paintGridSection(); };
        var qbar = body.querySelector(".nmb-quick");
        if (qbar) qbar.onclick = function (e) {
          if (burning || !primaryReadOk) return;
          var b = e.target.closest("button[data-q]"); if (!b || b.disabled) return;
          var v = b.getAttribute("data-q");
          var curBurnable = filteredList().filter(function (x) { return !x.isPrimary; });
          if (v === "0") { selected = {}; confirmOpen = false; }
          else if (v === "all") { curBurnable.forEach(function (x) { selected[x.id] = 1; }); }
          else {
            var k = Number(v) || 0;
            selected = {};
            curBurnable.slice(0, k).forEach(function (x) { selected[x.id] = 1; });
          }
          paintConfirmPanel();
          paintGridSection();
          updateSticky();
        };
        paintGridSection();
        updateSticky();
      }

      function loadWallet(a) {
        if (!a || !alive() || burning) return;
        var reqAcct = String(a).toLowerCase();
        var switched = reqAcct !== acct;
        acct = reqAcct;
        var reqId = ++walletReqSeq;
        if (switched) { selected = {}; confirmOpen = false; walletList = []; primaryLabel = ""; primaryReadOk = false; isAp = false; }
        var body = root.querySelector("#nmb-body"), wbtn = root.querySelector("#nmb-walbtn");
        if (wbtn) wbtn.textContent = "读取中…";
        if (body && (switched || !walletList.length)) body.innerHTML = '<p class="muted nmb-loading">正在读取 ' + A.short(reqAcct) + ' 钱包里的 .ailgns 域名与主名字保护状态…</p>';
        var nowSec = Math.floor(Date.now() / 1000);
        var strictPrim = (A.nm && A.nm.primaryOfStrict)
          ? A.nm.primaryOfStrict(reqAcct).then(function (p) { return { ok: true, label: String(p || "").toLowerCase().replace(/\.ailgns$/, "") }; }, function () { return { ok: false, label: "" }; })
          : Promise.resolve({ ok: false, label: "" });
        Promise.all([
          fetch("/api/name-owned?a=" + reqAcct, { cache: "no-store" })
            .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
            .then(function (j) {
              return { hasRs: true, rows: (j.list || []).map(function (x) {
                return { id: String(x.id || "").toLowerCase(), label: x.label || "", no: Number(x.no) || 0, exp: Number(x.exp) || 0, rs: x.rs ? 1 : 0 };
              }) };
            }, function () {
              return A.nm && A.nm.owned ? A.nm.owned(reqAcct).then(function (arr) {
                return { hasRs: false, rows: (arr || []).filter(function (x) { return x && x.t === "ailgns"; }).map(function (x) {
                  return { id: String(x.id || "").toLowerCase(), label: x.label || "", no: Number(x.no) || 0, exp: Number(x.exp) || 0, rs: 1 };
                }) };
              }) : { hasRs: false, rows: [] };
            }),
          strictPrim,
          burnerApproved(reqAcct)
        ]).then(function (res) {
          // 严格请求序号 + 账户一致性守卫：丢弃过期/错账户异步回调
          if (!alive() || reqId !== walletReqSeq || reqAcct !== acct || burning) return;
          var ownedRes = res[0] || { hasRs: false, rows: [] };
          var primRes = res[1] || { ok: false, label: "" };
          hasRs = !!ownedRes.hasRs;
          primaryReadOk = !!primRes.ok;
          primaryLabel = primRes.ok ? primRes.label : "";
          isAp = !!res[2];
          expiredCnt = 0;
          walletList = [];
          (ownedRes.rows || []).forEach(function (x) {
            if (!x || !x.label || !validHexId(x.id)) return;
            if (x.exp && x.exp <= nowSec) { expiredCnt++; return; }
            x.label = normLabel(x.label);
            x.isPrimary = !!(primaryReadOk && primaryLabel && x.label === normLabel(primaryLabel));
            walletList.push(x);
          });
          if (!primaryReadOk) {
            selected = {};
          } else {
            var keepIds = {};
            walletList.forEach(function (x) { if (!x.isPrimary) keepIds[x.id] = 1; });
            Object.keys(selected).forEach(function (k) { if (!keepIds[k]) delete selected[k]; });
          }
          confirmOpen = false;
          paintApprovalStrip();
          paintConfirmPanel();
          paintWalletUI();
        }).catch(function () {
          if (!alive() || reqId !== walletReqSeq || reqAcct !== acct) return;
          if (body) body.innerHTML = '<p class="muted nmb-loading">读取钱包域名失败，请点击右上角按钮重试</p>';
          if (wbtn) wbtn.textContent = "🔄 重试读取";
        });
      }

      function connectAndLoad() {
        if (!A.nm || !A.nm.connect || burning) return;
        var wbtn = root.querySelector("#nmb-walbtn");
        if (wbtn) wbtn.textContent = "连接中…";
        A.nm.connect().then(function (a) {
          var got = a || (A.nm.account && A.nm.account()) || "";
          if (!alive()) return;
          if (got) loadWallet(got);
          else if (wbtn) wbtn.textContent = acct ? ("🔄 " + A.short(acct)) : "👛 连接钱包";
        }, function (e) {
          if (!alive()) return;
          if (wbtn) wbtn.textContent = acct ? ("🔄 " + A.short(acct)) : "👛 连接钱包";
          if (e && e.message !== "已取消") A.errTip((e && e.message) || "连接钱包失败", wbtn || root);
        });
      }

      var wbtn = root.querySelector("#nmb-walbtn");
      if (wbtn) wbtn.onclick = function () { if (burning) return; if (acct) loadWallet(acct); else connectAndLoad(); };
      var goBtn = root.querySelector("#nmb-go");
      if (goBtn) goBtn.onclick = function () {
        if (!primaryReadOk || !getSelectedItems().length || burning) return;
        confirmOpen = true;
        paintConfirmPanel();
      };

      tabReloadFn = function () {
        fetchBurnStats();
        if (burning) return;
        var curA = String((A.nm && A.nm.account && A.nm.account()) || "").toLowerCase();
        // 每次切回销毁页均重读当前钱包与主名字锁定状态，杜绝在「我的域名」改设主名字后的陈旧状态 TOCTOU
        if (curA) loadWallet(curA);
      };
      lastTabRefresh = applyBurnStats;

      if (lastBurnData) applyBurnStats(lastBurnData);
      fetchBurnStats();
      if (acct) loadWallet(acct);
      else paintWalletUI();

      tabTimer = setInterval(function () {
        if (!alive()) { clearInterval(tabTimer); return; }
        fetchBurnStats();
      }, 15000);
    }

    A.pages.genesis = page;
  } catch (e) { try { console.warn("genesis.js", e); } catch (x) {} }
})();
