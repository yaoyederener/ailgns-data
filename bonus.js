// 🎁 创世域名分红 · 每日签到页 #/bonus（站长 2026-11-21 定的五条：创世域名持有人 / 每日签到 / 奖池累计满 500 DAI 发一次 / 发 AiLGNS / 钱来自普通域名销售收入）
// 2026-11-21 站长补充：满 500 DAI 时「按票数随机抽 50 人」。
// 2026-11-23 站长要「大户拿得多、小户也雨露均沾」→ 50 份分两种抽法：WIN_T 份按票抽（票多中得多）+ WIN_W 份按钱包抽（每个签到钱包机会一样；按票已中的不再参加）。
// 2026-11-21 站长再定：「票多的占优势」→ 抽的是票不是钱包：从这一轮所有的票里抽 50 张，每张分一份（奖池的 1/50），同一个钱包可以中多张；总票数不到 50 张就每张都中、按票平分。
// （原来写的「一个钱包一轮最多中一次、中签的平分」会让大户拆钱包，已作废。）
// 这页做两件事：① 显示奖池现在多少、离 500 DAI 还差多少；② 让持有创世域名的钱包每天签到一次（钱包免费签名，不上链、不花钱）。
// 奖池金额来自 /api/name-genesis 的 pool（奖池钱包的链上余额）；签到记账在 /api/bonus。这页不转账、不调合约。
// 2026-12-01 站长定「方案 2」（规矩在 lib/bonusdraw.js）：一天的票 = √(创世域名枚数)；30 份按票抽、同一个钱包最多中 5 份；20 份阳光普照；
//   奖池满 500 DAI 自动开奖（封榜以后才出的区块哈希当种子）；中奖的人按三步推广、上传截图，AI 审核通过后机器人自动发 AiLGNS。不要求销毁创世域名。
//   这页多了两块：① 我中的奖 → 三步领奖卡（#bn-claim）；② 最近一次开奖结果（#bn-draw）。
(function () {
  var A = window.AIL, GOAL = 500, WIN = 50, WIN_T = 30, WIN_W = 20, WIN_CAP = 5, AI_TRIES = 3, POOL = "0xf1a871f4f732fb2217cda4e4224d2b2d3b4aa6c2", timer = 0, eth = null, account = "", info = null, busy = false, pool = null;
  function n(v) { return Number(v || 0).toLocaleString("en-US"); }
  function n2(v) { return Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function el(id) { return document.getElementById(id); }
  function short(a) { return a.slice(0, 6) + "…" + a.slice(-4); }
  function utf8hex(str) { var b = unescape(encodeURIComponent(str)), h = "0x"; for (var i = 0; i < b.length; i++) h += b.charCodeAt(i).toString(16).padStart(2, "0"); return h; }
  // 签名文字必须和 functions/api/bonus.js 里的 signText 一字不差
  function signText(day, a) { return "AiLGNS 创世域名分红 · 每日签到\n日期：" + day + "\n钱包：" + a + "\n只是签名，不花钱、不转账。"; }
  // 2026-11-21 夜 站长改门槛：AiLGNS ≥ 1 枚 或 LGNS ≥ 1 万枚（质押在官方池里的 LP 也算）；创世域名在小号里的，让主钱包签一次名「作保」。
  // 下面两段文字必须和 functions/api/bonus.js 里的 signTextM / bindText 一字不差
  function signTextM(day, a, m) { return "AiLGNS 创世域名分红 · 每日签到\n日期：" + day + "\n钱包：" + a + "\n主钱包：" + m + "\n只是签名，不花钱、不转账。"; }
  function bindText(main, sub, ts) { return "AiLGNS 创世域名分红 · 主钱包作保\n主钱包：" + main + "\n小号：" + sub + "\n时间：" + ts + "\n只是签名，不花钱、不转账。让这个小号用我的持仓过签到门槛。"; }
  function isAddr(x) { return /^0x[0-9a-f]{40}$/.test(x); }
  // 小号这边记着的主钱包地址：只存在这台设备的浏览器里（服务器不存，主钱包是谁由小号自己的签到签名说了算）
  function mainOf(a) { try { var m = String(localStorage.getItem("bn:main:" + a) || "").toLowerCase(); return isAddr(m) && m !== a ? m : ""; } catch (e) { return ""; } }
  function setMain(a, m) { try { if (m) localStorage.setItem("bn:main:" + a, m); else localStorage.removeItem("bn:main:" + a); } catch (e) {} }
  function sayB(t, bad) { var s = el("bn-b-st"); if (!s) return; s.textContent = t || ""; s.hidden = !t; s.className = "bn-st" + (bad ? " bad" : ""); }
  function say(t, bad) { var s = el("bn-st"); if (!s) return; s.textContent = t || ""; s.hidden = !t; s.className = "bn-st" + (bad ? " bad" : ""); }

  function paintPool() {
    if (!el("bn-pool")) return;
    // 奖池 = 钱包余额 − 上一轮中奖还没发的 − 留给机器人的手续费（接口算好的 pool.avail）；接口没给就退回读钱包余额
    var goal = Number(info && info.goal) || GOAL, pv = info && info.pool, has = pv && pv.avail != null ? Number(pv.avail) || 0 : pool === null ? null : Number(pool) || 0;
    var d0 = info && info.draws && info.draws[0], going = d0 && (d0.st === "close" || d0.st === "commit");
    el("bn-pool").textContent = has === null ? "…" : n2(has);
    el("bn-fill").style.width = Math.max(2, Math.min(100, Math.round((has || 0) / goal * 1000) / 10)) + "%";
    el("bn-need").textContent = has === null ? "读取中…" : going ? "🎲 正在开奖，几分钟后出结果" : has >= goal ? "奖池已满 " + n(goal) + " DAI，几分钟内自动开奖" : "还差 " + n2(goal - has) + " DAI 就开奖";
    var all = info && info.all;
    el("bn-all").textContent = all ? "第 " + n(info.round) + " 轮 · 已有 " + n(all.w) + " 个钱包签到，今天 " + n(all.today) + " 个" : "";
    var bk = el("bn-bk"); if (bk) { bk.hidden = !(pv && pv.bal != null); if (pv && pv.bal != null) bk.textContent = "钱包链上余额 " + n2(pv.bal) + " DAI" + (pv.owed > 0 ? "：其中 " + n2(pv.owed) + " DAI 是已经抽中、还没发的奖，" : "：其中 ") + "2 DAI 留给机器人付手续费，不算在奖池里。"; }
  }
  function paintMe() {
    var box = el("bn-me"), btn = el("bn-sign"); if (!box || !btn) return;
    var me = info && info.me;
    btn.disabled = busy;
    if (!account) { box.hidden = true; btn.textContent = "连接钱包签到"; return; }
    box.hidden = false;
    if (!me) { box.textContent = "钱包 " + short(account) + "：签到数据读取中…"; btn.textContent = "✍️ 今日签到（免费）"; return; }
    if (me.held < 0) { box.textContent = "钱包 " + short(account) + "：暂时没读到你的域名，过一分钟再来。"; btn.textContent = "✍️ 今日签到（免费）"; return; }
    if (me.held === 0 && me.back) { // 这个钱包没有创世域名，但它在给别的钱包作保：它是「放币的钱包」，签到要换到有创世域名的那个
      box.innerHTML = "钱包 " + short(account) + ' 里<b>没有创世域名</b>，所以不能用它签到。<br><span class="bn-lack">它是放币的钱包，已经在给 <b class="mono">' + short(me.back.s) + '</b> 作保（作保一次，永久有效）。请在钱包 App 里<b>切换到 <span class="mono">' + short(me.back.s) + "</span></b>（有创世域名的那个钱包），再回这页点签到，不用再填任何地址。</span>";
      btn.textContent = "请切换到有创世域名的钱包"; return;
    }
    if (me.held === 0) {
      box.innerHTML = "钱包 " + short(account) + " 里没有创世域名，有 1 枚就能签到。" + (me.days > 0 ? "（本轮已签 " + n(me.days) + " 天）" : "");
      btn.textContent = "去域名市场买创世域名 →"; return;
    }
    var lack = !me.signed && me.ok === false; // 持仓不够门槛：创世域名有了，AiLGNS / LGNS 都不够
    var got = "AiLGNS <b>" + ailFmt(me.ail) + "</b> 枚、LGNS <b>" + n(Math.floor(Number(me.lgns) || 0)) + "</b> 枚";
    box.innerHTML = "钱包 " + short(account) + " 有 <b>" + n(me.held) + "</b> 枚创世域名，签到一天记 <b>" + tf(me.tpd) + "</b> 票（√" + n(me.held) + "）。" +
      (me.days > 0 ? "<br>本轮已签 <b>" + n(me.days) + "</b> 天，共 <b>" + tf(me.tickets) + "</b> 票。" : "") +
      (lack ? '<br><span class="bn-lack">持仓还不够签到：现在算到 ' + got + "。要至少 " + n(me.ailNeed) + " 枚 AiLGNS，或至少 " + n(me.lgnsNeed) + " 枚 LGNS（质押的 LP 也算）。币在别的钱包？看下面「作保一次，永久有效」。</span>"
        : me.ok === true && !me.signed ? "<br>持仓够了：" + got + (me.main ? '，含放币的钱包 <b class="mono">' + short(me.main) + "</b> 的持仓（已作保，永久有效）。可以签到了。" : "。可以签到了。") : "") +
      (me.mainBad ? '<br><span class="bn-lack">你填的放币钱包 <b class="mono">' + short(me.mainBad) + "</b> 现在没有给这个钱包作保。请先用那个放币的钱包做下面第一步。</span>" : "") +
      (me.back ? '<br>这个钱包正在给 <b class="mono">' + short(me.back.s) + "</b> 作保。" : "");
    if (me.signed) { btn.textContent = "✅ 今天已签到，明天再来"; btn.disabled = true; }
    else if (lack) btn.textContent = "去 OTC 买 AiLGNS →";
    else btn.textContent = "✍️ 今日签到（免费）";
    try { var bm = el("bn-b-main"); if (bm && !bm.value && document.activeElement !== bm) bm.value = mainOf(account); } catch (e) {}
  }
  function tf(v) { v = Math.round((Number(v) || 0) * 10) / 10; return v.toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 1 : 0, maximumFractionDigits: 1 }); } // 票：方案 2 开平方以后有小数，留 1 位
  function ailFmt(v) { v = Number(v) || 0; return v >= 100 ? n(Math.floor(v)) : String(Math.floor(v * 10000) / 10000); } // 往下取，0.99996 不能显示成 1
  function paint() { try { paintPool(); paintMe(); } catch (e) {} try { paintClaim(); paintDraw(); } catch (e) {} }

  // 🏆 签到排行榜（站长 2026-11-21：「弄一个签到排行榜，把签到的创世域名都列出来」）：这一轮按票数排，每个钱包下面列出它现在手里的创世域名。
  // 先给上次存的，再去拿新的（接口那头缓存 60 秒）。手机先看前 10 个钱包、每个钱包先看 3 个名字，其余点开再看
  var rk = null, rkAll = false, rkOpen = {};
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function paintRank() {
    var box = el("bn-rk"); if (!box) return;
    if (!rk) { box.innerHTML = '<p class="muted">读取中…</p>'; return; }
    var list = rk.list || [];
    if (!list.length) { box.innerHTML = '<p class="muted">这一轮还没有人签到。你来当第一个。</p>'; return; }
    var show = rkAll ? list.length : Math.min(10, list.length);
    box.innerHTML = '<p class="bn-rk-top">第 ' + n(rk.round) + " 轮 · 共 " + n(rk.w) + ' 个钱包签到 · 按票数排</p><ol class="bn-rk-l">' + list.slice(0, show).map(function (r, i) {
      var g = r.g || [], open = !!rkOpen[r.a], cut = open ? g.length : Math.min(3, g.length), me = account && r.a === account;
      var who = me ? '<b class="bn-rk-me">我</b>' : (A.nameTag ? A.nameTag(r.a) : short(r.a));
      return '<li class="bn-rk-i' + (me ? " me" : "") + '"><div class="bn-rk-h"><i class="bn-rk-no' + (i < 3 ? " top" : "") + '">' + (i + 1) + '</i><span class="bn-rk-w mono">' + who + '</span><b class="bn-rk-t">' + tf(r.t) + " 票</b></div>" +
        '<p class="bn-rk-s">签到 ' + n(r.n) + " 天 · " + (r.td ? "今天已签" : "今天还没签") + (r.gn >= 0 ? " · 现在有 " + n(r.gn) + " 枚创世域名" : "") + "</p>" +
        (g.length ? '<p class="bn-rk-g">' + g.slice(0, cut).map(function (x) { return '<a href="#/names/' + encodeURIComponent(x[1] + ".ailgns") + '">🌟 ' + esc(x[1]) + ".ailgns <small>#" + x[0] + "</small></a>"; }).join("") +
          (g.length > 3 ? '<button type="button" class="bn-rk-more" data-rk="' + r.a + '">' + (open ? "收起" : "展开全部 " + n(r.gn) + " 枚") + "</button>" : "") +
          (open && r.gn > g.length ? '<span class="bn-rk-rest">还有 ' + n(r.gn - g.length) + " 枚没列出</span>" : "") + "</p>"
          : r.gn === 0 ? '<p class="bn-rk-g none">签到后名字已转走或挂到市场，现在钱包里没有创世域名</p>' : "") + "</li>";
    }).join("") + "</ol>" + (list.length > 10 ? '<button type="button" class="bn-rk-all" id="bn-rk-all">' + (rkAll ? "收起，只看前 10 名" : "再看后面 " + n(list.length - 10) + " 个钱包") + "</button>" : "") +
      (rk.w > list.length ? '<p class="note">榜上只列票数最多的 ' + n(list.length) + " 个钱包。</p>" : "");
    if (A.fillNames) A.fillNames(box);
  }
  function loadRank() {
    if (!rk) { try { var c = JSON.parse(localStorage.getItem("bn:rk") || "null"); if (c && c.list) rk = c; } catch (e) {} }
    try { paintRank(); } catch (e) {}
    return fetch("/api/bonus?rank=1").then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); }).then(function (j) {
      if (!j || !j.list) throw new Error("bad");
      rk = j; try { localStorage.setItem("bn:rk", JSON.stringify(j)); } catch (e) {}
      paintRank();
    }).catch(function () { try { if (!rk && el("bn-rk")) el("bn-rk").innerHTML = '<p class="muted">排行榜暂时没读到，稍后自动重试。</p>'; } catch (e) {} });
  }

  // 🎉 我中的奖：领奖引导卡（中奖记录在 info.me.wins）。① 邀请 3 位好友进 DeBox「Ailgns OTC2群」 ② 填本人和 3 位好友群昵称提交人工审核（截图选传）→ 站长核对通过后机器人自动发
  var DEBOX_GROUP = "https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp", upBusy = false, upMsg = {}, bnQ = {}, bnDraft = {}, drAll = false;
  var COPY = "🎉 我在 AiLGNS 创世域名分红中奖了！持有创世域名每天免费签到就能参加，奖池每满 500 DAI 自动开奖发 AiLGNS。\n快来加入官方 DeBox 二群「Ailgns OTC2群」（进群前请把名字改成「志愿者+名字」）：\n👉 https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp\n官网：https://ailgns.dev/";
  function bj(ms) { var d = new Date(ms + 8 * 3600e3); return (d.getUTCMonth() + 1) + " 月 " + d.getUTCDate() + " 日 " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0"); }
  function left(ms) { var t = Math.max(0, ms - Date.now()), dd = Math.floor(t / 86400e3), hh = Math.floor(t % 86400e3 / 3600e3); return dd > 0 ? dd + " 天 " + hh + " 小时" : hh > 0 ? hh + " 小时" : Math.ceil(t / 60e3) + " 分钟"; }
  function paintBnQ(r) {
    var q = bnQ[r] || [];
    var box = document.querySelector('#bn-claim .inv3-ths[data-r="' + r + '"]');
    var addTxt = document.querySelector('#bn-claim .bn-add-txt[data-r="' + r + '"]');
    var goBtn = document.querySelector('#bn-claim .bn-upgo[data-r="' + r + '"]');
    if (addTxt) addTxt.textContent = q.length >= 5 ? "📎 已满 5 张选传截图（可点缩略图 × 移除）" : "📎 选传：添加邀请/聊天截图（可不传 · " + q.length + " / 5）";
    if (goBtn) { goBtn.disabled = upBusy; goBtn.textContent = q.length ? "📨 提交资料（附 " + q.length + " 张截图）" : "📨 提交资料（20 DAI 及以下秒通过）"; }
    if (!box) return;
    box.innerHTML = q.map(function (src, k) {
      return '<div class="inv3-th"><img src="' + src + '" alt="补充截图 ' + (k + 1) + '"><button type="button" data-bnrm="' + r + ':' + k + '" aria-label="移除截图">✕</button></div>';
    }).join("");
  }
  function paintClaim(force) {
    var box = el("bn-claim"); if (!box) return;
    var ws = (account && info && info.me && info.me.wins) || [];
    var h = ws.map(function (w) {
      var what = n(w.n) + " 份，共 " + n(w.dai) + " DAI";
      if (w.st === "paid") return '<p class="bn-won">✅ 第 ' + w.r + " 轮创世分红 " + what + " 已发放" + (w.ail ? "：" + w.ail + " AiLGNS" : "") + (w.tx ? ' <a href="#/scan/' + w.tx + '">看这笔转账 ›</a>' : "") + "</p>";
      if (w.st === "gone") return '<p class="bn-won gone">第 ' + w.r + " 轮创世分红 " + what + " 过了领奖截止时间，按规则算放弃，钱留在奖池滚到下一轮。</p>";
      var okd = w.st === "ok" || w.st === "lock", inRev = w.st === "rv" || w.st === "ai", m = upMsg[w.r];
      var df = bnDraft[w.r] || {}, curDbx = df.dbx != null ? df.dbx : (w.dbx || ""), curInv = df.inv != null ? df.inv : (w.inv || "");
      var stp = function (k, title, done, now, body) { return '<div class="or-stp' + (done ? " done" : now ? " now" : "") + '"><div class="or-stp-h"><i>' + ["第一步", "第二步"][k - 1] + "</i><b>" + title + "</b><em>" + (done ? "✅ 已完成" : now ? "👉 现在做这一步" : "") + "</em></div>" + body + "</div>"; };
      var subd = (w.dbx || w.inv) ? '<div class="inv3-subd">👤 本人 DeBox：<b>' + esc(w.dbx || "未填") + "</b><br>👥 邀请好友：<b>" + esc(w.inv || "未填") + "</b></div>" : "";
      var stBox = okd ? '<div class="inv3-ai ok"><b>✅ 审核已通过（已符合领奖条件）</b>机器人会用这份 DAI 在本站 OTC 买成 AiLGNS 自动转到这个钱包，一般几分钟内到账' + (w.st === "lock" ? "（正在发放）" : "") + "。</div>"
        : inRev ? '<div class="inv3-ai rv"><b>🔎 已提交，等待站长人工审核</b>大额或风控复核订单一般当天核对完成，通过后机器人自动发奖。如需修改好友名单或补充截图，可在下方重新提交。' + subd + "</div>"
        : w.st === "bad" && w.why ? '<div class="inv3-ai bad"><b>❌ 上次提交暂未通过审核，请核对修改后重新提交</b>' + esc(w.why) + "</div>" : "";
      var up = okd ? "" :
        '<div class="inv3-guide"><b>⚡ 20 DAI 及以下提交即秒通过！（大额无异常同样自动放行）</b><ul>' +
        '<li>✅ 加入 <b>DeBox「Ailgns OTC2群」</b>（提醒好友进群前改名「志愿者+名字」），<b>不用找群内入群截图</b>。</li>' +
        '<li>✅ 填好下方你的 DeBox 昵称和邀请人/好友群昵称提交：<b>20 DAI 及以下小额秒通过</b>自动发奖；大额无异常自动放行，有异常自动转人工复核。</li>' +
        '<li>📎 聊天/邀请截图为<b>选传（0～5 张）</b>，不传图也可以直接提交。</li></ul></div>' +
        '<div class="inv3-form">' +
          '<label class="inv3-f"><span>我的 DeBox 昵称 <em>*</em></span><input type="text" class="bn-dbx" data-r="' + w.r + '" maxlength="64" autocomplete="off" placeholder="例：志愿者+小张" value="' + esc(curDbx) + '"></label>' +
          '<label class="inv3-f"><span>邀请好友 / 邀请人 DeBox 昵称 <em>*</em></span><textarea class="bn-inv" data-r="' + w.r + '" rows="2" maxlength="200" placeholder="小额填邀请人昵称或好友昵称；大额填3位好友（逗号隔开，例：志愿者+张三、志愿者+李四、志愿者+王五）">' + esc(curInv) + '</textarea></label>' +
        '</div>' +
        '<label class="nm-go or-say-up inv3-up-add up-lb"><input type="file" class="bn-up up-ov" data-r="' + w.r + '" accept="image/*"><span class="bn-add-txt" data-r="' + w.r + '">📎 选传：添加邀请/聊天截图（可不传 · 0 / 5）</span></label>' +
        '<div class="up-alt"><label class="up-alt-btn"><input type="file" class="bn-up up-ov" data-r="' + w.r + '"><span>点不动？用备用相册/文件通道</span></label></div>' +
        '<div class="inv3-ths" data-r="' + w.r + '"></div>' +
        '<button type="button" class="inv3-go bn-upgo" data-r="' + w.r + '">📨 提交资料（20 DAI 及以下秒通过）</button>' +
        '<div class="or-say-nf" data-r="' + w.r + '" hidden></div>' +
        '<p class="or-stp-tip">填好昵称直接点紫色按钮提交（不用签名、不花钱、可不传截图）；20 DAI 及以下提交即秒通过。</p>';
      var pri = info && info.me && ("primary" in info.me) ? info.me.primary : null;
      return '<div class="or-say bn-cl"><b>🎉 你中了第 ' + w.r + " 轮创世分红：" + what + "（发 AiLGNS）</b>" +
        "<small>" + (okd ? "领奖步骤都做完了，等机器人发放。" : "截止：北京时间 " + bj(w.due) + "（还剩 " + left(w.due) + "）。必须设置主域名并填好 DeBox 与邀请昵称才可领奖，不用销毁创世域名。") + "</small>" +
        (A.claimPriHtml ? A.claimPriHtml(pri) : "") +
        (okd ? "" : '<div class="inv3-ban"><span class="inv3-tag">🎯 领奖条件 · 必做</span><b>必须设置主域名 + 加入 DeBox「Ailgns OTC2群」并填好邀请昵称</b><p>先确保中奖钱包已在「域名」页设为主名字；填好你和邀请人/好友群昵称提交后，20 DAI 及以下秒通过、大额无异常自动放行。</p></div>') +
        stp(1, "加入 DeBox「Ailgns OTC2群」", okd, !okd && !inRev,
          (A.inviteGroupHtml ? A.inviteGroupHtml() : '<a class="or-say-g" href="' + DEBOX_GROUP + '" target="_blank" rel="noopener">👉 打开 DeBox 的 Ailgns OTC2群 ↗</a>') +
          '<div class="pst-box" data-pst hidden></div><a class="or-say-g" href="#/posters">🖼 查看全部带 DeBox 二群二维码的海报 ›</a>' +
          '<p>可复制这段邀请推荐语配海报一起发给好友：</p><textarea class="bn-cpx" readonly rows="4">' + esc(COPY) + '</textarea><button type="button" class="ghost bn-cpb">📋 复制这段话</button>') +
        stp(2, "填写邀请昵称 · 秒过或复核发奖", okd, !okd && !inRev, stBox + up + '<p class="or-say-st' + (m && m.bad ? " bad" : "") + '" data-r="' + w.r + '">' + esc((m && m.t) || "") + "</p>") + "</div>";
    }).join("");
    box.hidden = !h;
    if (box._h !== h && (force || !(document.activeElement && box.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)))) {
      box._h = h; box.innerHTML = h;
      if (A.posterBox && box.querySelector("[data-pst]")) A.posterBox(box);
      if (A.inviteGroupBind) A.inviteGroupBind(box);
    }
    ws.forEach(function (w) { paintBnQ(w.r); });
  }
  function sayU(r, t, bad) { upMsg[r] = t ? { t: t, bad: !!bad } : null; var x = document.querySelector('#bn-claim .or-say-st[data-r="' + r + '"]'); if (x) { x.textContent = t || ""; x.className = "or-say-st" + (bad ? " bad" : ""); } }
  var bnUpPend = null;
  function clearBnPend() { if (bnUpPend) { clearTimeout(bnUpPend.k); bnUpPend = null; } }
  function showBnNf(r) {
    if (upBusy) return;
    var nf = document.querySelector('#bn-claim .or-say-nf[data-r="' + r + '"]');
    if (!nf || !document.contains(nf)) return;
    nf.hidden = false;
    nf.innerHTML = '<b>❌ 没收到你选的图片，还没交上去</b><p>如果已经选了截图但页面没反应，是当前钱包内置浏览器拦截了相册回传：请点上面「用备用相册/文件通道」，或复制链接去 OKX 钱包 / 手机浏览器打开。</p><button type="button" class="or-say-cp" data-bncp="1">📋 复制分红页链接</button>';
  }
  function armBnPend(r) {
    clearBnPend();
    var nf = document.querySelector('#bn-claim .or-say-nf[data-r="' + r + '"]');
    if (nf) { nf.hidden = true; nf.innerHTML = ""; }
    var p = { t: Date.now(), r: r, k: null };
    bnUpPend = p;
    var check = function () {
      if (bnUpPend !== p || Date.now() - p.t < 1500) return;
      clearTimeout(p.k);
      p.k = setTimeout(function () { if (bnUpPend === p) { bnUpPend = null; showBnNf(r); } }, 3500);
    };
    window.addEventListener("focus", check, { once: true });
    document.addEventListener("visibilitychange", function onv() { if (!document.hidden) { document.removeEventListener("visibilitychange", onv); check(); } });
  }
  function onUp(inp) {
    clearBnPend();
    var r = Number(inp.getAttribute("data-r"));
    var nf = document.querySelector('#bn-claim .or-say-nf[data-r="' + r + '"]');
    if (nf) { nf.hidden = true; nf.innerHTML = ""; }
    var fs = [].slice.call(inp.files || []).filter(function (f) {
      var t = String((f && f.type) || "").toLowerCase(), nm = String((f && f.name) || "");
      if (/^image\//.test(t)) return true;
      if (/^video\//.test(t) || /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(nm)) return false;
      return !t || t === "application/octet-stream";
    });
    var clearInp = function () { try { inp.value = ""; } catch (e) {} };
    if (!fs.length) { clearInp(); sayU(r, "没选到图片，请从相册选邀请/聊天截图（也可不传图直接提交）", true); return; }
    if (upBusy || !account) { clearInp(); return; }
    var room = 5 - (bnQ[r] || []).length;
    if (room <= 0) { clearInp(); sayU(r, "最多添加 5 张截图，可先点缩略图 × 移除再选", true); return; }
    fs = fs.slice(0, room);
    upBusy = true; paintBnQ(r); sayU(r, "正在处理选中的 " + fs.length + " 张截图…");
    Promise.all(fs.map(shrink)).then(function (imgs) {
      bnQ[r] = (bnQ[r] || []).concat(imgs).slice(0, 5);
      upBusy = false; clearInp(); paintBnQ(r);
      sayU(r, "已附加 " + bnQ[r].length + " 张截图。填好上方昵称后，点下方紫色按钮提交人工审核！");
    }).catch(function (e) {
      upBusy = false; clearInp(); paintBnQ(r);
      sayU(r, /[一-龥]/.test((e && e.message) || "") ? e.message : "图片处理失败，请换一张手机截图再试", true);
    });
  }
  function submitBn(r) {
    var imgs = (bnQ[r] || []).slice();
    var dbxIn = document.querySelector('#bn-claim .bn-dbx[data-r="' + r + '"]');
    var invIn = document.querySelector('#bn-claim .bn-inv[data-r="' + r + '"]');
    var dbx = ((dbxIn && dbxIn.value) || "").trim(), inv = ((invIn && invIn.value) || "").trim();
    if (upBusy || !account) return;
    if (dbx.length < 2) { if (dbxIn) dbxIn.focus(); return sayU(r, "请填写你本人的 DeBox 昵称（至少 2 个字）", true); }
    if (inv.length < 2) { if (invIn) invIn.focus(); return sayU(r, "请填写邀请好友或邀请人的 DeBox 群昵称（至少 2 个字）", true); }
    upBusy = true; paintBnQ(r);
    sayU(r, "📨 正在提交并核验领奖资料，请稍候…");
    var slow = new Promise(function (ok, bad) { setTimeout(function () { bad(new Error("等了一会儿还没回话：申请可能已经交上了，请稍后刷新页面查看结果；没交上再点一次")); }, 60000); });
    Promise.race([fetch("/api/bonus", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "shots", r: r, a: account, dbx: dbx, inv: inv, imgs: imgs }) }).then(function (x) { return x.json(); }), slow])
      .then(function (j) {
        if (!j || j.error) throw new Error((j && j.error) || "没交上，请再试一次");
        bnQ[r] = [];
        bnDraft[r] = { dbx: dbx, inv: inv };
        if (j.me && info && info.me && info.me.wins) info.me.wins = info.me.wins.map(function (w) { return w.r === r ? j.me : w; });
        upMsg[r] = { t: j.auto ? "⚡ 资料已秒通过！机器人几分钟内自动把 AiLGNS 发到你的钱包！" : "🔎 已提交，大额复核已进入站长人工审核（一般当天处理），通过后自动发奖！" };
        upBusy = false; paintClaim(true);
      }).catch(function (e) {
        upBusy = false; paintBnQ(r);
        sayU(r, /[一-龥]/.test((e && e.message) || "") ? e.message : "没交上，网络不好，请再试一次", true);
      });
  }
  // 截图先压小再传（最长边 1400、JPEG 0.75）：oracle.js 的 sayShrink 一模一样的副本（安卓 WebView 偶尔画出白图：换路子再画；还不行交原图；都不行请他重截）
  function shrink(file) {
    var side = 1400, q = 0.75, rawMax = 1.15e6;
    function paint(src, w, h, sd) {
      var k = Math.min(1, sd / Math.max(w, h)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height);
      try {
        var t = document.createElement("canvas"); t.width = 40; t.height = 80;
        var tg = t.getContext("2d"); tg.drawImage(c, 0, 0, 40, 80);
        var d = tg.getImageData(0, 0, 40, 80).data, i = 0;
        while (i < d.length && d[i] > 249 && d[i + 1] > 249 && d[i + 2] > 249 && d[i + 3] > 249) i += 4;
        if (i >= d.length) return "";
      } catch (e) { /* 看不了就当画上了 */ }
      var u = c.toDataURL("image/jpeg", q);
      return /^data:image\/(jpeg|png|webp);base64,/.test(u) && u.length > 200 ? u : "";
    }
    function safe(f) { try { return f() || ""; } catch (e) { return ""; } }
    return new Promise(function (ok, bad) {
      var r = new FileReader();
      r.onload = function () {
        var raw = r.result, im = new Image(), broke = false;
        im.onload = function () {
          var u = safe(function () { return paint(im, im.width, im.height, side); });
          if (u) return ok(u);
          (window.createImageBitmap ? createImageBitmap(file) : Promise.reject(0))
            .then(function (b) { var v = safe(function () { return paint(b, b.width, b.height, side); }); try { b.close(); } catch (e) { /* 旧浏览器没有 close */ } return v; }, function () { return ""; })
            .then(function (v) { return v || (im.decode ? im.decode() : Promise.resolve()).then(function () { return safe(function () { return paint(im, im.naturalWidth, im.naturalHeight, Math.min(side, 1000)); }); }, function () { broke = true; return ""; }); })
            .then(function (v) {
              if (v) return ok(v);
              if (!broke && /^data:image\/(jpeg|png|webp);base64,/.test(raw) && raw.length <= rawMax) return ok(raw);
              bad(new Error("这张截图没读出来（变成了一张白图），请重新截一张图再选；还不行就换一张"));
            }, function () { bad(new Error("这张图片打不开，请换一张")); });
        };
        im.onerror = function () { bad(new Error("这张图片打不开，请换一张")); };
        im.src = raw;
      };
      r.onerror = function () { bad(new Error("这张图片读不出来，请换一张")); };
      r.readAsDataURL(file);
    });
  }
  function copyText(t, btn, label) { // 钱包内置浏览器不一定支持新接口：退回老办法；都不行就请他长按复制
    var done = function () { btn.textContent = "已复制 ✓"; setTimeout(function () { btn.textContent = label; }, 1800); };
    var old = function () { try { var x = document.createElement("textarea"); x.value = t; x.setAttribute("readonly", ""); x.style.position = "fixed"; x.style.opacity = "0"; document.body.appendChild(x); x.select(); var okc = document.execCommand("copy"); x.remove(); if (okc) done(); else btn.textContent = "请长按上面的文字复制"; } catch (e) { btn.textContent = "请长按上面的文字复制"; } };
    try { navigator.clipboard.writeText(t).then(done, old); } catch (e) { old(); }
  }
  // 🎲 开奖：进行中的一行提示 + 最近一次开奖结果（谁中了几份、领了没有）+ 怎么核对公平
  var WST = { up: "待领奖", bad: "待领奖", ai: "审核中", rv: "审核中", ok: "待发放", lock: "发放中", paid: "已发放 ✅", gone: "已过期" };
  function paintDraw() {
    var box = el("bn-draw"); if (!box) return;
    var ds = (info && info.draws) || [], d0 = ds[0], dd = null, h = "";
    for (var i = 0; i < ds.length; i++) if (ds[i].st === "drawn") { dd = ds[i]; break; }
    if (d0 && d0.st === "close") h += '<p class="bn-dr">🎲 奖池满了！第 ' + d0.r + " 轮已封榜，正在开奖，几分钟后出结果。封榜以后的签到算第 " + (d0.r + 1) + " 轮。</p>";
    if (d0 && d0.st === "commit") h += '<p class="bn-dr">🎲 第 ' + d0.r + " 轮已封榜：" + n(d0.n) + " 个钱包、共 " + tf(d0.t) + " 票。开奖用第 " + n(d0.seedBlock) + " 号区块的哈希抽签：封榜的时候这个区块还没出，谁都改不了。几分钟后出结果。</p>";
    if (dd) {
      var L = dd.list || [], show = drAll ? L.length : Math.min(10, L.length), sumS = L.reduce(function (t, x) { return t + x.nt + x.ns; }, 0);
      h += "<h2>🎲 第 " + dd.r + ' 轮开奖结果</h2><p class="bn-rk-top">' + bj(dd.at) + " 开奖 · " + n(dd.n) + " 个钱包参加、共 " + tf(dd.t) + " 票 · " + n(L.length) + " 个钱包中了 " + n(sumS) + " 份（每份 " + n(dd.share) + " DAI）</p>" +
        '<ol class="bn-rk-l">' + L.slice(0, show).map(function (x, k) {
          var me = account && x.a === account, who = me ? '<b class="bn-rk-me">我</b>' : (A.nameTag ? A.nameTag(x.a) : short(x.a));
          return '<li class="bn-rk-i' + (me ? " me" : "") + '"><div class="bn-rk-h"><i class="bn-rk-no">' + (k + 1) + '</i><span class="bn-rk-w mono">' + who + '</span><b class="bn-rk-t">' + n((x.nt + x.ns) * dd.share) + " DAI</b></div>" +
            '<p class="bn-rk-s">' + (x.nt ? "按票中 " + x.nt + " 份" : "阳光普照 1 份") + ' · <span class="bn-wst' + (x.st === "paid" ? " ok" : x.st === "gone" ? " gone" : "") + '">' + (WST[x.st] || "待领奖") + "</span>" + (x.st === "paid" && x.tx ? ' · <a href="#/scan/' + x.tx + '">看转账 ›</a>' : "") + "</p></li>";
        }).join("") + "</ol>" + (L.length > 10 ? '<button type="button" class="bn-rk-all" id="bn-dr-all">' + (drAll ? "收起" : "看全部 " + n(L.length) + " 个中奖钱包") + "</button>" : "") +
        '<details class="bn-vf"><summary>怎么核对开奖是公平的？</summary><p>① 奖池满了先封榜：这一轮每个钱包多少票拍成快照（快照指纹 <span class="mono">' + esc(dd.snapHash) + "</span>）。② 指定一个当时还没出的区块（第 " + n(dd.seedBlock) + ' 号），等它出来，用它的哈希 <span class="mono">' + esc(dd.seed) + "</span> 当种子抽签。区块哈希谁都改不了，所以谁都没法挑结果。③ 按票抽第 k 份 = sha256(种子 + \":t:\" + k) 除以还能中的钱包的票数合计取余数，按快照里的顺序数票落到谁（中满 " + WIN_CAP + ' 份的钱包退出）；阳光普照第 j 个 = sha256(种子 + ":s:" + j) 除以按票没中的人数取余数。<a href="/api/bonus?snap=' + dd.r + '" target="_blank" rel="noopener">下载这一轮的快照 ↗</a>（每个钱包的票按千分之一票记），懂技术的可以自己算一遍。</p></details>';
    }
    box.hidden = !h;
    if (box._h !== h) { box._h = h; box.innerHTML = h; if (A.fillNames) A.fillNames(box); }
  }

  function loadPool() {
    return fetch("/api/name-genesis").then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); }).then(function (j) {
      if (j && j.pool !== undefined && j.pool !== null) pool = Number(j.pool) || 0;
      paint();
    }).catch(function () {
      // 接口没答上来：自己读一次奖池钱包的链上余额（Anubis 上 DAI 就是原生币）
      return A.wallet.rpcOn("anubis", "eth_getBalance", [POOL, "latest"]).then(function (b) { pool = Number(BigInt(b) / 10n ** 14n) / 1e4; paint(); });
    }).catch(function () { if (el("bn-need") && pool === null) el("bn-need").textContent = "奖池金额暂时没读到，稍后自动重试"; });
  }
  function loadInfo() {
    return fetch("/api/bonus" + (account ? "?a=" + account + (mainOf(account) ? "&m=" + mainOf(account) : "") : "")).then(function (r) { return r.json().then(function (j) { if (!r.ok || !j || j.error) throw new Error((j && j.error) || "bad"); return j; }); })
      .then(function (j) { info = j; paint(); return j; })
      .catch(function (e) { if (account && el("bn-me")) { el("bn-me").hidden = false; el("bn-me").textContent = "钱包 " + short(account) + "：" + (e && /[一-龥]/.test(e.message || "") ? e.message : "签到数据暂时没读到，稍后再试"); } return null; });
  }
  function connect() {
    return A.wallets.choose().then(function (p) { eth = p; return A.wallets.ask(eth, { method: "eth_requestAccounts" }); })
      .then(function (a) { var got = String(a[0]).toLowerCase(); if (got !== account) { account = got; info = info ? { day: info.day, round: info.round, goal: info.goal, all: info.all } : null; } return account; });
  }
  function onSign() {
    if (busy) return;
    var me = info && info.me;
    if (account && me && me.held === 0 && me.back) { say("这个钱包里没有创世域名，不能用它签到。请在钱包 App 里切换到 " + short(me.back.s) + "（有创世域名的那个钱包）再点签到。", true); return; }
    if (account && me && me.held === 0) { location.hash = "#/names/otc"; return; }
    if (account && me && me.held > 0 && !me.signed && me.ok === false) { location.hash = "#/otc"; return; }
    busy = true; say(""); paint();
    var done = function () { busy = false; paint(); };
    (eth && account ? Promise.resolve() : connect()).then(function () { paint(); return loadInfo(); }).then(function (j) {
      if (!j || !j.me) throw new Error("签到数据暂时没读到，稍后再点一次");
      if (j.me.held < 0) throw new Error("暂时没读到你的域名，过一分钟再点");
      if (j.me.held === 0) { say("这个钱包里没有创世域名。刚买的等 1 分钟再点；挂在市场里卖的不算。", true); return null; }
      if (j.me.signed) { say("今天已经签过了，明天再来。"); return null; }
      if (j.me.ok === false) { say("签到要持有至少 " + n(j.me.ailNeed) + " 枚 AiLGNS，或者至少 " + n(j.me.lgnsNeed) + " 枚 LGNS（官方质押里的 LGNS、质押在官方流动性池里的 LP 也算）。现在算到 AiLGNS " + ailFmt(j.me.ail) + " 枚、LGNS " + n(Math.floor(Number(j.me.lgns) || 0)) + " 枚，还不够。", true); return null; }
      var mn = j.me.main || ""; // 有主钱包在作保：签名文字里带上主钱包地址
      say("请在钱包里签名（只是签名，不扣钱、不花 Gas）…");
      return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(mn ? signTextM(j.day, account, mn) : signText(j.day, account)), account] }).then(function (sig) {
        say("正在登记…");
        return fetch("/api/bonus", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mn ? { a: account, sig: sig, m: mn } : { a: account, sig: sig }) }).then(function (r) { return r.json(); });
      }).then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.error) || "没记上，稍后再点一次");
        info = info || {}; info.me = r.me; info.day = r.day; info.round = r.round;
        if (info.all && !r.already) { info.all.today = (Number(info.all.today) || 0) + 1; if (r.me.days === 1) info.all.w = (Number(info.all.w) || 0) + 1; }
        say("✅ 签到成功，今天记 " + tf(r.me.tpd) + " 票。明天再来。");
        setTimeout(function () { try { loadRank(); } catch (e) {} }, 1500); // 榜一分钟更新一次，刚签的可能要等一会儿才上榜
      });
    }).then(done, function (e) {
      var m = String((e && e.message) || "");
      say(e && (e.code === 4001 || /reject|denied|cancel/i.test(m)) ? "你取消了签名，没有签到。" : /[一-龥]/.test(m) ? m : "没签成，稍后再点一次。", true);
      done();
    });
  }
  // 🤝 主钱包作保，第一步：现在连着的钱包是主钱包，填小号地址，签一次名
  function onBind() {
    if (busy) return;
    var sb = String((el("bn-b-sub") || {}).value || "").trim().toLowerCase();
    if (!isAddr(sb)) { sayB("请先填对「有创世域名的钱包」地址。", true); return; }
    busy = true; sayB(""); paint();
    var done = function () { busy = false; paint(); };
    (eth && account ? Promise.resolve() : connect()).then(function () {
      if (sb === account) throw new Error("你填的地址和现在连的钱包是同一个。这一步要用放币的钱包打开这页，填的是有创世域名的那个钱包地址。");
      var ts = Date.now(), main = account;
      sayB("请在钱包里签名（只是签名，不扣钱、不花 Gas）…");
      return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(bindText(main, sb, ts)), main] }).then(function (sig) {
        sayB("正在登记…");
        return fetch("/api/bonus", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bind: 1, main: main, sub: sb, ts: ts, sig: sig }) }).then(function (r) { return r.json(); });
      }).then(function (r) {
        if (!r || !r.ok) throw new Error((r && r.error) || "没办成，稍后再点一次。");
        setMain(sb, main); // 同一个钱包 App 里换到小号，第二步就自动填好了
        sayB("✅ 作保成功，永久有效，以后不用再做这一步。现在在钱包里换到有创世域名的那个钱包，回到这页直接点签到。");
        return loadInfo();
      });
    }).then(done, function (e) {
      var m = String((e && e.message) || "");
      sayB(e && (e.code === 4001 || /reject|denied|cancel/i.test(m)) ? "你取消了签名，没有作保。" : /[一-龥]/.test(m) ? m : "没办成，稍后再点一次。", true);
      done();
    });
  }
  // 第二步：现在连着的是小号，记下主钱包地址（只记在这台设备上），签到时带上
  function onSaveMain() {
    var m = String((el("bn-b-main") || {}).value || "").trim().toLowerCase();
    if (!account) { sayB("请先点上面的按钮连接钱包。", true); return; }
    if (m && !isAddr(m)) { sayB("请先填对放币的钱包地址。", true); return; }
    if (m === account) { sayB("你填的地址和现在连的钱包是同一个，不用填。", true); return; }
    setMain(account, m);
    sayB(m ? "已保存，正在核对…" : "已清除。");
    loadInfo().then(function (j) {
      if (!m || !j || !j.me) return;
      // 2026-11-27：以前只要作保关系对就说「可以签到了」，连着的钱包里一枚创世域名都没有也这么说，客户照着点却签不了（两个钱包填反了）
      if (j.me.main !== m) sayB("这个放币的钱包现在没有给现在连着的钱包作保。请先用放币的钱包做第一步。", true);
      else if (j.me.held === 0) sayB("作保关系是对的，但现在连着的这个钱包里没有创世域名，签不了到。签到要用有创世域名的那个钱包：是不是两个钱包弄反了？请换到另一个钱包再试。", true);
      else sayB("✅ 放币的钱包在给这个钱包作保，可以点上面的签到了。");
    });
  }
  function render() {
    A.app.innerHTML =
      '<section class="card bn"><h1>📢 创世域名签到分红已升级合并</h1>' +
      '<p class="sub" style="line-height:1.7">为集中奖金力度并简化参与流程，原「创世域名每日签到分红」「周榜奖金」「免费空投」三项旧活动已于 2026-12-21 正式停办，未发放余额已统一归集回主账户。</p>' +
      '<p class="muted" style="line-height:1.7;margin-top:8px">✨ 全新统一奖池<b>「🎲 幸运随机空投」</b>即将上线！届时<b>无需每日重复签到</b>，持有创世域名、参与 OTC 交易、持有 VIP 会员、下载安装 App 等均可自动获得高倍随机空投权重，敬请期待！</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:16px"><a class="nm-go" href="#/oracle">🔮 前往每日预言家 ›</a><a class="ghost" href="#/names" style="display:inline-flex;align-items:center;padding:10px 16px;border-radius:12px;text-decoration:none">🏷 查看创世域名 ›</a></div></section>' +
      '<section class="card bn" id="bn-draw" hidden></section>';
    try { loadInfo(); } catch (e) {}
    return;
    A.app.innerHTML =
      '<section class="card bn"><h1>🎁 创世域名分红计划</h1><p class="sub">持有创世域名，每天免费签到。奖池每满 ' + n(GOAL) + ' DAI 自动开奖，分 ' + n(WIN) + ' 份，发 AiLGNS。</p>' +
      '<div id="bn-claim" hidden></div>' +
      '<div class="bn-cd"><p class="bn-cap">分红奖池现在有</p><div class="bn-big"><b id="bn-pool">…</b><span>DAI</span></div>' +
      '<div class="bn-bar"><i id="bn-fill"></i></div><p class="bn-meta"><span id="bn-need">读取中…</span><span id="bn-all"></span></p><p class="bn-bk" id="bn-bk" hidden></p>' +
      /* 站长 2026-12-01：「公布地址，让别人查验」——奖池就是这个钱包在链上的 DAI 余额，谁都能自己去链上核对（这是我们自己的钱包，可以完整显示、能复制） */
      '<p class="bn-addr"><span class="bn-alab">🔍 奖池钱包（公开，谁都能查）</span><span class="mono bn-pa">' + POOL + '</span><span class="bn-pacts"><button type="button" class="ghost" id="bn-cp">复制地址</button><a href="#/scan/' + POOL + '">📒 中文账本看每一笔进出 ›</a></span></p></div>' +
      '<p class="bn-me" id="bn-me" hidden></p>' +
      '<button type="button" class="bn-go bn-sign" id="bn-sign">连接钱包签到</button><p class="bn-st" id="bn-st" hidden></p>' +
      '<details class="bn-bind" id="bn-bind"><summary>创世域名和币不在同一个钱包？作保一次，永久有效</summary>' +
      '<p>让<b>放币的钱包</b>签一次名，给<b>有创世域名的钱包</b>「作保」，<b>只做一次，永久有效</b>。只是签名，不花钱。一个放币的钱包同一时间只能给一个钱包作保，要换得等 7 天。</p>' +
      '<div class="bn-bind-b"><b>第一步（只做一次）：用「放币的钱包」打开这页，填「有创世域名的钱包」地址</b><input type="text" id="bn-b-sub" class="mono" inputmode="latin" autocomplete="off" spellcheck="false" placeholder="有创世域名的钱包地址 0x…"><button type="button" class="bn-bind-go" id="bn-b-go">✍️ 放币的钱包签名作保（免费）</button></div>' +
      '<div class="bn-bind-b"><b>第二步：换到「有创世域名的钱包」，直接点上面的签到</b><small>票和奖都记在有创世域名的钱包上。</small>' +
      '<details class="bn-bind-x"><summary>没自动认出来？手动填</summary><input type="text" id="bn-b-main" class="mono" inputmode="latin" autocomplete="off" spellcheck="false" placeholder="放币的钱包地址 0x…"><button type="button" class="bn-bind-go ghost" id="bn-b-save">保存放币的钱包地址</button></details></div>' +
      '<p class="bn-st" id="bn-b-st" hidden></p></details>' +
      '<p class="note">签到只是签名，不转账、不花钱。</p></section>' +
      '<section class="card bn" id="bn-draw" hidden></section>' +
      '<section class="card bn"><h2>🏆 签到排行榜</h2><div id="bn-rk"></div><p class="note">挂在市场里卖的创世域名不算。</p></section>' +
      '<section class="card bn"><h2>规则一共五条</h2><p class="bn-warn">⚠️ 试运行中，规则可能随时调整，以本页最新显示为准。</p><ol class="bn-rules">' +
      "<li><b>谁能领：有创世域名，并持有 1 枚 AiLGNS 或 1 万枚 LGNS</b><span>官方质押里的 LGNS、质押的 LP 也算。持仓够门槛就行，多了不加票。</span></li>" +
      "<li><b>怎么参加：每天签到，票数 = 创世域名枚数开平方</b><span>1 枚 1 票，4 枚 2 票，100 枚 10 票。不签到的那天没有票。</span></li>" +
      "<li><b>怎么抽：奖池满 " + n(GOAL) + " DAI 自动开奖，分 " + n(WIN) + " 份</b><span>① 按票抽 " + n(WIN_T) + " 份，一个钱包最多中 " + WIN_CAP + " 份。② 阳光普照 " + n(WIN_W) + " 份：签到过、按票没中的钱包机会一样。用封榜后才出的区块哈希抽签，谁都改不了。抽完票从头算。</span></li>" +
      "<li><b>怎么领：7 天内设主域名 + 邀请 3 人进 DeBox 二群，人工审核通过自动发 AiLGNS</b><span>每份约 " + n(GOAL / WIN) + " DAI。7 天内：① 先确保中奖钱包已在「域名」页设置主域名（.ailgns 主名字，免费设）；② 用本页带二群二维码的海报或链接，成功邀请 3 位好友加入 DeBox「Ailgns OTC2群」（进群前提醒好友改名「志愿者+名字」）；③ 在这一页填写你和 3 位好友的 DeBox 群昵称提交人工审核（截图选传），站长核对通过后机器人自动发 AiLGNS。不用销毁创世域名。过期算放弃，钱滚到下一轮。</span></li>" +
      "<li><b>钱从哪里来</b><span>普通域名的销售收入。</span></li>" +
      '</ol></section>' +
      '<section class="card bn"><h2>常见问题</h2>' +
      "<details><summary>签到要花钱吗？</summary><p>不花钱，只是签名。让你转账才能签到的都是骗子。</p></details>" +
      "<details><summary>挂在市场上卖的创世域名算票吗？</summary><p>不算。撤单拿回钱包就算。</p></details>" +
      "<details><summary>AiLGNS / LGNS 要放在哪？不够怎么办？</summary><p>签到钱包里的余额、官方质押里的 LGNS、质押在官方流动性池里的 LP 都算；挂在 OTC 卖单里的、押在借贷里的不算。不够可以去 <a href=\"#/otc\">OTC</a> 买。</p></details>" +
      "<details><summary>创世域名在一个钱包，币在另一个钱包，怎么办？</summary><p>用签到按钮下面的「作保一次，永久有效」，照两步做。</p></details>" +
      "<details><summary>刚买的创世域名签不了？</summary><p>等 1 分钟再点。</p></details>" +
      "<details><summary>没有创世域名怎么办？</summary><p>创世域名已注册完，去 <a href=\"#/names/otc\">域名市场</a> 买。</p></details>" +
      "<details><summary>什么时候抽？</summary><p>没有固定日期。奖池攒满 " + n(GOAL) + " DAI，几分钟内自动开奖（两次开奖至少隔 2 天）。</p></details></section>";
    el("bn-sign").onclick = function () { try { onSign(); } catch (e) { busy = false; say("没签成，稍后再点一次。", true); } };
    var cp = el("bn-cp"); if (cp) cp.onclick = function () { copyText(POOL, cp, "复制地址"); }; // 复制奖池地址
    el("bn-claim").oninput = function (e) {
      var t = e.target; if (!t || !t.classList) return;
      var rr = Number(t.getAttribute("data-r")); if (!rr) return;
      bnDraft[rr] = bnDraft[rr] || {};
      if (t.classList.contains("bn-dbx")) bnDraft[rr].dbx = t.value;
      if (t.classList.contains("bn-inv")) bnDraft[rr].inv = t.value;
    };
    el("bn-claim").onchange = function (e) { var t = e.target; if (t && t.classList && t.classList.contains("bn-up")) { try { onUp(t); } catch (x) { upBusy = false; } } };
    el("bn-claim").onclick = function (e) {
      var t = e.target;
      if (t && t.classList && t.classList.contains("bn-up")) {
        var rr = Number(t.getAttribute("data-r"));
        if (upBusy) { e.preventDefault(); return; }
        if ((bnQ[rr] || []).length >= 5 && t.getAttribute("accept")) { e.preventDefault(); sayU(rr, "最多添加 5 张截图，可先点缩略图 × 移除再选", true); return; }
        armBnPend(rr); return;
      }
      var rm = t && t.closest ? t.closest("[data-bnrm]") : null;
      if (rm) {
        var ps = String(rm.getAttribute("data-bnrm") || "").split(":"), r0 = Number(ps[0]), k0 = Number(ps[1]);
        if (!upBusy && bnQ[r0]) { bnQ[r0].splice(k0, 1); paintBnQ(r0); }
        return;
      }
      var go = t && t.closest ? t.closest(".bn-upgo") : null;
      if (go) { submitBn(Number(go.getAttribute("data-r"))); return; }
      if (t && t.classList && t.classList.contains("bn-cpb")) copyText(COPY, t, "📋 复制这段话");
      if (t && t.getAttribute && t.getAttribute("data-bncp")) copyText(location.origin + "/#/bonus", t, "📋 复制分红页链接");
    };
    el("bn-draw").onclick = function (e) { if (e.target && e.target.id === "bn-dr-all") { drAll = !drAll; paintDraw(); } };
    el("bn-b-go").onclick = function () { try { onBind(); } catch (e) { busy = false; sayB("没办成，稍后再点一次。", true); } };
    el("bn-b-save").onclick = function () { try { onSaveMain(); } catch (e) { sayB("没办成，稍后再点一次。", true); } };
    info = null; busy = false;
    if (!eth || !account) { // 这次打开网站还没在这页连过钱包：先用上次认得的地址显示，点签到时再真正连
      eth = null; account = "";
      var saved = ""; try { saved = String(localStorage.getItem("ib:acct") || "").toLowerCase(); } catch (e) {}
      if (/^0x[0-9a-f]{40}$/.test(saved)) account = saved;
    }
    paint(); loadPool(); loadInfo(); loadRank();
    el("bn-rk").onclick = function (e) {
      try {
        var t = e.target, m = t.closest ? t.closest("button[data-rk]") : null;
        if (m) { var k = m.getAttribute("data-rk"); rkOpen[k] = !rkOpen[k]; paintRank(); return; }
        if (t.id === "bn-rk-all") { rkAll = !rkAll; paintRank(); }
      } catch (x) {}
    };
    // 不弹窗问一下钱包现在是哪个地址：和上次记的不一样（客户在钱包里换了号再刷新，工单 #361）就换成现在这个，重新读签到状态
    if (!eth) { try { if (A.wallets && A.wallets.silent) A.wallets.silent().then(function (a) { a = String(a || "").toLowerCase(); if (/^0x[0-9a-f]{40}$/.test(a) && !eth && a !== account) { account = a; info = null; paint(); loadInfo(); } }, function () {}); } catch (e) {} }
    clearInterval(timer);
    timer = setInterval(function () { if (!el("bn-pool")) { clearInterval(timer); return; } loadPool(); if (!busy) loadInfo(); loadRank(); }, 60000);
  }
  A.pages.bonus = function () { try { render(); } catch (e) { A.app.innerHTML = '<section class="card"><p class="muted">页面没画出来，请刷新再试。</p></section>'; } };
})();
