// 📅 每日签到领金币（开心农场专属 · #/checkin · 入口：☰ 更多 → 发奖活动 第一位）
// 视觉遵循 GPT-6.3 Astra 商业设计规范：浅紫水晶玻璃态 × 香槟金 × 克制的奖励感（保留顶部六色导航栏）
// 规则：须持有本人亲手自注册的 .ailgns 域名且设为钱包主名字（买来或转赠不算）；0 Gas 签名签到，7 天连签共 182 万金币（第 7 天直领 100 万）实时入账开心农场；附自愿不强制 DeBox 朋友圈一键晒单
(function () {
  "use strict";
  var A = window.AIL;
  var REWARDS = [20000, 50000, 100000, 150000, 200000, 300000, 1000000];
  var accCb = null;
  try {
    if (A.wallets && A.wallets.onAccounts) {
      A.wallets.onAccounts(function (accs) {
        try { if (accCb) accCb(accs); } catch (e) {}
      });
    }
  } catch (e) {}

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function isAddr(x) { return /^0x[0-9a-f]{40}$/i.test(String(x || "")); }
  function lc(x) { return String(x || "").toLowerCase(); }
  function shortAddr(a) { return a && a.length >= 12 ? a.slice(0, 6) + "…" + a.slice(-4) : String(a || ""); }
  function n0(v) { return Number(v || 0).toLocaleString("en-US"); }
  function fmtShortCoins(v) {
    var num = Number(v || 0);
    if (num >= 10000) {
      var w = num / 10000;
      return (w === Math.floor(w) ? String(w) : w.toFixed(1)) + "万";
    }
    return n0(num);
  }
  function midEllipsis(s, maxLen) {
    var arr = Array.from(String(s || ""));
    if (arr.length <= maxLen) return arr.join("");
    var head = Math.max(4, Math.floor((maxLen - 1) / 2));
    var tail = Math.max(4, maxLen - 1 - head);
    return arr.slice(0, head).join("") + "…" + arr.slice(arr.length - tail).join("");
  }
  function utf8hex(str) {
    var b = unescape(encodeURIComponent(str)), h = "0x";
    for (var i = 0; i < b.length; i++) h += b.charCodeAt(i).toString(16).padStart(2, "0");
    return h;
  }
  function fmtCountdown(ms) {
    var sec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
  function fmtAgo(ms) {
    if (!ms) return "刚刚";
    var diff = Math.max(0, Math.floor((Date.now() - Number(ms)) / 1000));
    if (diff < 60) return "刚刚";
    if (diff < 3600) return Math.floor(diff / 60) + " 分钟前";
    if (diff < 86400) return Math.floor(diff / 3600) + " 小时前";
    return Math.floor(diff / 86400) + " 天前";
  }
  function buildSignText(wallet, day) {
    return (
      "AiLGNS 每日签到领金币\n" +
      "钱包：" + lc(wallet) + "\n" +
      "日期：" + String(day || "") + "（北京时间）\n" +
      "签一次管 30 天，仅用于本人每日签到领取农场金币，不转账、不授权、0 Gas。"
    );
  }
  // 签一次管 30 天：每个钱包各记各的（会员多半有好几个账户）。到期、服务器不认才再请客户签；存不进去就当天签当天用
  var SIG_KEY = "chk:sig";
  function sigs() {
    var m = {}, o = {};
    try { m = JSON.parse(localStorage.getItem(SIG_KEY) || "{}") || {}; } catch (e) {}
    Object.keys(m).forEach(function (w) {
      var s = m[w], age = s && Date.now() - Date.parse(s.d + "T00:00:00+08:00");
      if (isAddr(w) && s && /^0x[0-9a-f]{130}$/i.test(s.s || "") && age > -3600e3 && age < 29.5 * 86400e3) o[w] = s; // 比服务器早半天到期，免得刚好卡在边上
    });
    return o;
  }
  function keepSig(w, s) {
    var m = sigs(); delete m[w]; if (s) m[w] = s;
    var ks = Object.keys(m); while (ks.length > 12) delete m[ks.shift()];
    try { localStorage.setItem(SIG_KEY, JSON.stringify(m)); } catch (e) {}
  }
  function buildShareLines(me, todayAmt, checked) {
    if (checked && me) {
      var dom = me.primary ? ("（主域名 " + me.primary + "）") : "";
      var st = Number(me.streak || 1);
      return [
        "📅 我刚在 AiLGNS 每日签到" + dom + "完成连签第 " + st + " 天，0 Gas 免费领了 " + n0(todayAmt) + " 开心农场金币（满 7 天直接送 100 万）！",
        "种摇钱树、养金鸡奶牛、偷菜超解压，有本人自注册 .ailgns 主域名的朋友每天都能免费白领 👉 https://ailgns.dev"
      ];
    }
    return [
      "📅 AiLGNS 每日签到领百万开心农场金币来啦！只要有本人亲手自注册的 .ailgns 主域名，每天 0 Gas 免费领 2 万～100 万金币（满 7 天共 182 万）！",
      "种摇钱树、养金鸡奶牛、偷菜超解压，一起来免费领金币玩农场 👉 https://ailgns.dev"
    ];
  }
  function buildShareText(me, todayAmt, checked) {
    return buildShareLines(me, todayAmt, checked).join("\n");
  }
  function copyText(txt, btn) {
    var done = function () {
      if (!btn) return;
      var old = btn.getAttribute("data-orig") || btn.textContent;
      btn.setAttribute("data-orig", old);
      btn.textContent = "✅ 已复制，去 DeBox 朋友圈粘贴发送即可！";
      setTimeout(function () { if (btn && btn.isConnected) btn.textContent = old; }, 2600);
    };
    var fallback = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = txt;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;left:-999px;top:0;opacity:0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        done();
      } catch (e) {
        if (btn) btn.textContent = "请长按上方文案复制";
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, fallback);
    } else {
      fallback();
    }
  }

  function renderCheckin(rid) {
    var state = {
      eth: null,
      wallet: "",
      data: null,
      loading: true,
      busy: false,
      justClaimed: false,
      msg: "",
      msgType: "",
      resetAt: 0,
      timer: 0
    };

    A.app.innerHTML = '<div class="chk-wrap" id="chk-root"><section class="chk-card"><p class="chk-loading">⏳ 正在读取今日签到数据…</p></section></div>';

    function alive() { return A.isCurrent(rid) && !!document.getElementById("chk-root"); }
    function stopTimer() { if (state.timer) { clearInterval(state.timer); state.timer = 0; } }

    function startTimer() {
      stopTimer();
      if (!state.resetAt) return;
      state.timer = setInterval(function () {
        if (!alive()) { stopTimer(); return; }
        var el = document.getElementById("chk-cd");
        if (!el) return;
        var left = state.resetAt - Date.now();
        if (left <= 0) {
          stopTimer();
          loadData(state.wallet, false);
          return;
        }
        el.textContent = fmtCountdown(left);
      }, 1000);
    }

    function loadData(wallet, keepMsg) {
      state.loading = true;
      if (!keepMsg) { state.msg = ""; state.msgType = ""; }
      draw();
      var url = "/api/checkin" + (isAddr(wallet) ? "?a=" + encodeURIComponent(lc(wallet)) : "");
      return fetch(url, { cache: "no-store" })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!alive()) return;
          state.loading = false;
          if (!j || !j.ok) {
            state.msg = (j && j.error) || "签到数据加载失败，请稍后重试";
            state.msgType = "bad";
          } else {
            state.data = j;
            state.resetAt = Date.now() + Number(j.nextResetMs || 0);
            startTimer();
          }
          draw();
        })
        .catch(function () {
          if (!alive()) return;
          state.loading = false;
          state.msg = "网络连接较慢，请点刷新重试";
          state.msgType = "bad";
          draw();
        });
    }

    function connectWallet() {
      if (state.busy) return;
      state.busy = true;
      state.msg = "正在连接钱包…";
      state.msgType = "info";
      draw();
      A.wallets.choose()
        .then(function (p) {
          state.eth = p;
          return A.wallets.ask(p, { method: "eth_requestAccounts" });
        })
        .then(function (accs) {
          var a = lc(accs && accs[0]);
          if (!isAddr(a)) throw new Error("未获取到钱包地址，请在钱包内授权连接");
          state.wallet = a;
          state.busy = false;
          state.msg = "";
          state.msgType = "";
          return loadData(a, false);
        })
        .catch(function (e) {
          if (!alive()) return;
          state.busy = false;
          state.msg = (e && e.message) || "钱包连接已取消";
          state.msgType = "bad";
          draw();
        });
    }

    function doClaim(again) {
      if (state.busy || !state.data) return;
      if (!isAddr(state.wallet)) { connectWallet(); return; }
      var me = state.data.me;
      if (!me || !me.eligible || me.checkedToday) return;
      var day = state.data.day;
      var text = me.signText || buildSignText(state.wallet, day);
      var who = state.wallet, old = sigs()[who], sd = old ? old.d : day; // 30 天内签过：直接签到，不再弹钱包

      state.busy = true;
      state.msg = old ? "正在链上核验主域名并发放农场金币…" : "请在钱包确认 0 Gas 免费签名…";
      state.msgType = "info";
      draw();

      (old ? Promise.resolve(old.s) : (state.eth ? Promise.resolve(state.eth) : A.wallets.choose())
        .then(function (p) {
          state.eth = p;
          return A.wallets.ask(p, { method: "eth_requestAccounts" }).then(function (accs) {
            var cur = lc(accs && accs[0]);
            if (isAddr(cur) && cur !== state.wallet) {
              state.wallet = cur;
              throw new Error("检测到钱包已切换为 " + shortAddr(cur) + "，正在重新核验该钱包资格");
            }
            return p;
          });
        })
        .then(function (p) {
          return A.wallets.ask(p, { method: "personal_sign", params: [utf8hex(text), who] });
        }))
        .then(function (sig) {
          if (!old) keepSig(who, { d: day, s: sig });
          if (!alive()) return null;
          state.msg = "签名已确认，正在链上核验主域名并发放农场金币…";
          state.msgType = "info";
          draw();
          return fetch("/api/checkin", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ wallet: who, day: day, sd: sd, sig: sig })
          }).then(function (r) { return r.json(); });
        })
        .then(function (j) {
          if (!alive() || !j) return;
          state.busy = false;
          if (state.wallet !== who) return loadData(state.wallet, false); // 等结果时换了账户：读新账户的，别把结果显示到别人名下
          if (j.resign) { keepSig(who, null); if (old && again !== 1) return doClaim(1); } // 存着的签名不认了：删掉，马上请客户重签一次
          if (!j.ok) {
            state.msg = j.error || "签到未完成，请稍后重试";
            state.msgType = "bad";
            if (j.reason) loadData(state.wallet, true);
            else draw();
            return;
          }
          if (j.overview) {
            state.data = j.overview;
            state.resetAt = Date.now() + Number(j.overview.nextResetMs || 0);
            startTimer();
          }
          state.justClaimed = !j.already;
          state.msg = j.msg || ("🎉 签到成功！+" + n0(j.reward) + " 金币已实时到账开心农场");
          state.msgType = "ok";
          draw();
          if (state.justClaimed) {
            setTimeout(function () {
              state.justClaimed = false;
              var el = document.getElementById("chk-rew");
              if (el) el.classList.remove("pop");
            }, 900);
          }
        })
        .catch(function (e) {
          if (!alive()) return;
          state.busy = false;
          var em = String((e && e.message) || "");
          if (/已切换/.test(em)) {
            state.msg = em;
            state.msgType = "info";
            loadData(state.wallet, true);
            return;
          }
          state.msg = /reject|denied|cancel/i.test(em) ? "已取消签名，随时可以再点签到" : (em || "签到失败，请重试");
          state.msgType = "bad";
          draw();
        });
    }

    function renderWeek(rewards, me) {
      var checked = !!(me && me.checkedToday);
      var todayCycle = me ? Number(me.todayCycleDay || 1) : 1;
      var doneCount = 0;
      if (me) {
        doneCount = checked ? todayCycle : Math.max(0, todayCycle - 1);
      }
      var cells = rewards.map(function (amt, idx) {
        var d = idx + 1;
        var isDone = d <= doneCount;
        var isToday = !checked && d === todayCycle && !!me;
        var isJustDone = checked && d === todayCycle;
        var isDay7 = d === 7;
        var cls = "chk-day" +
          (isDone ? " done" : "") +
          (isToday ? " today" : "") +
          (isJustDone ? " just" : "") +
          (isDay7 ? " chest" : "");
        var tag = isDone ? "✓ 已领" : (isToday ? "今日" : (isDay7 ? "百万箱" : "待领"));
        return (
          '<div class="' + cls + '">' +
            '<span class="chk-d-lbl">' + (isDay7 ? "🎁第7天" : ("第" + d + "天")) + '</span>' +
            '<strong class="chk-d-amt">+' + fmtShortCoins(amt) + "</strong>" +
            '<em class="chk-d-st">' + tag + "</em>" +
          "</div>"
        );
      }).join("");
      var subText = me
        ? (checked
            ? "已完成第 " + todayCycle + "/7 天 · 明天可领 +" + fmtShortCoins(me.nextReward) + " 金币"
            : "当前进度第 " + todayCycle + "/7 天 · 满 7 天共领 182 万金币循环")
        : "满 7 天累计领 182 万金币自动开新一轮 · 第 7 天直领 100 万";
      return (
        '<section class="chk-card chk-week-card">' +
          '<div class="chk-sec-hd">' +
            '<h2>7 天连签百万金币阶梯</h2>' +
            '<span class="chk-sub-pill">' + esc(subText) + "</span>" +
          "</div>" +
          '<div class="chk-week" role="list">' + cells + "</div>" +
        "</section>"
      );
    }

    function renderShare(me, todayAmt, checked) {
      var lines = buildShareLines(me, todayAmt, checked);
      return (
        '<section class="chk-card chk-share">' +
          '<div class="chk-sec-hd">' +
            '<h2>📣 顺手发条 DeBox 朋友圈晒一晒</h2>' +
            '<span class="chk-sub-pill opt">自愿分享 · 不强制</span>' +
          "</div>" +
          '<p class="chk-share-txt" id="chk-share-txt" data-nobrand><span>' + esc(lines[0]) + "</span>\n<span>" + esc(lines[1]) + "</span></p>" +
          '<div class="chk-share-acts">' +
            '<button type="button" class="chk-share-btn" id="chk-btn-share">📋 一键复制文案去发 DeBox 朋友圈</button>' +
            '<span class="chk-share-note">不晒单照样秒领金币，欢迎顺手拉好友一起玩农场偷菜</span>' +
          "</div>" +
        "</section>"
      );
    }

    function renderGate(me) {
      var connected = isAddr(state.wallet);
      var s1 = connected ? "ok" : "idle";
      var t1 = connected ? shortAddr(state.wallet) : "未连接 —";

      var s2 = "idle", t2 = "—";
      var s3 = "idle", t3 = "—";
      if (connected && me) {
        if (!me.verifyOk) {
          s2 = "warn"; t2 = "节点核验中";
          s3 = "warn"; t3 = "请稍后重试";
        } else {
          s2 = me.hasPrimary ? "ok" : "bad";
          t2 = me.hasPrimary ? midEllipsis(me.primary, 18) : "未设主名字";
          s3 = me.selfRegistered ? "ok" : (me.hasPrimary ? "bad" : "idle");
          t3 = me.selfRegistered ? "本人自注册通过" : (me.hasPrimary ? "买来/转赠不算" : "待注册");
        }
      }

      var item = function (st, title, val) {
        return (
          '<div class="chk-g-item ' + st + '">' +
            '<i class="chk-dot" aria-hidden="true"></i>' +
            '<div class="chk-g-txt"><span>' + esc(title) + "</span><b>" + esc(val) + "</b></div>" +
          "</div>"
        );
      };

      var guideHtml = "";
      if (connected && me && !me.eligible) {
        var guideBtn = me.reason === "no_primary"
          ? '<a class="chk-link-btn" href="#/names">🌐 去注册 / 设置主名字 →</a>'
          : '<a class="chk-link-btn" href="#/names">🌐 去亲手注册 .ailgns 域名 →</a>';
        guideHtml =
          '<div class="chk-alert' + (me.verifyOk ? "" : " warn") + '">' +
            '<p>' + esc(me.reasonText) + "</p>" +
            '<div class="chk-alert-acts">' +
              (me.verifyOk ? guideBtn : "") +
              '<button type="button" class="chk-ghost-btn" id="chk-recheck">🔄 重新核验资格</button>' +
            "</div>" +
          "</div>";
      }

      return (
        '<section class="chk-card chk-gate-card">' +
          '<div class="chk-sec-hd">' +
            '<h2>参与资格核验</h2>' +
            '<span class="chk-sub-pill">仅限本人自注册 .ailgns 主名字</span>' +
          "</div>" +
          '<div class="chk-gate-grid">' +
            item(s1, "1. 连接钱包", t1) +
            item(s2, "2. .ailgns 主名字", t2) +
            item(s3, "3. 本人亲手自注册", t3) +
          "</div>" +
          guideHtml +
        "</section>"
      );
    }

    function renderFeed(d) {
      var g = (d && d.global) || { todayCount: 0, todayCoins: 0, totalClaims: 0, totalCoins: 0 };
      var rows = (d && d.recent) || [];
      var listHtml = rows.length
        ? '<div class="chk-feed-head"><span>主域名</span><span>连签天数</span><span>领取金币</span></div>' +
          '<ul class="chk-feed-list">' +
          rows.map(function (r) {
            return (
              '<li class="chk-feed-row">' +
                '<b class="chk-f-dom" title="' + esc(r.domain) + '">' + esc(midEllipsis(r.domain, 20)) + "</b>" +
                '<span class="chk-f-st"><span>连签 ' + Number(r.streak || 1) + " 天</span> · <span>" + esc(fmtAgo(r.at)) + "</span></span>" +
                '<em class="chk-f-amt">+' + fmtShortCoins(r.reward) + " 金币</em>" +
              "</li>"
            );
          }).join("") +
          "</ul>"
        : '<p class="chk-empty">今日虚位以待，成为第一位签到领百万农场金币的主域名玩家吧！</p>';

      return (
        '<section class="chk-card chk-feed-card">' +
          '<div class="chk-sec-hd">' +
            '<h2>今日签到动态</h2>' +
            '<span class="chk-sub-pill">北京时间 ' + esc((d && d.day) || "") + "</span>" +
          "</div>" +
          '<div class="chk-stats">' +
            '<div class="chk-stat"><span>今日已签到</span><b>' + n0(g.todayCount) + " 人</b></div>" +
            '<div class="chk-stat"><span>今日已发金币</span><b>' + fmtShortCoins(g.todayCoins) + "</b></div>" +
            '<div class="chk-stat"><span>累计发放金币</span><b>' + fmtShortCoins(g.totalCoins) + "</b></div>" +
          "</div>" +
          listHtml +
        "</section>"
      );
    }

    function draw() {
      var root = document.getElementById("chk-root");
      if (!root) return;
      var d = state.data;
      var rewards = (d && d.rewards) || REWARDS;
      var me = (d && d.me) || null;
      var connected = isAddr(state.wallet);
      var checked = !!(me && me.checkedToday);
      var todayAmt = me ? Number(me.todayReward || rewards[0]) : rewards[0];
      var farmBal = me ? Number(me.farmCoins || 0) : null;

      var domBadge = connected
        ? (me && me.primary
            ? '<span class="chk-pill dom' + (me.eligible ? " ok" : " bad") + '" title="' + esc(me.primary) + '">🏷 ' + esc(midEllipsis(me.primary, 18)) + "</span>"
            : '<span class="chk-pill dom warn">👛 ' + esc(shortAddr(state.wallet)) + " · 待设主名字</span>")
        : '<span class="chk-pill dom idle">👛 未连接钱包</span>';

      var balBadge = connected && me
        ? '<a class="chk-pill bal" href="#/farm">🪙 农场金币 <b>' + n0(farmBal) + "</b></a>"
        : '<a class="chk-pill bal" href="#/farm">🏡 开心农场专用金币 →</a>';

      var ctaHtml = "";
      if (!connected) {
        ctaHtml =
          '<button type="button" class="chk-cta" id="chk-btn-conn"' + (state.busy ? " disabled" : "") + ">" +
            (state.busy ? "⏳ 连接中…" : "🔗 连接钱包 · 每日领金币") +
          "</button>" +
          '<p class="chk-cta-sub">0 Gas 免费签名 · 金币秒入开心农场</p>';
      } else if (state.loading && !me) {
        ctaHtml = '<button type="button" class="chk-cta" disabled>⏳ 正在核验主域名资格…</button>';
      } else if (me && checked) {
        ctaHtml =
          '<div class="chk-done-tag">✓ 今日已签到（+' + fmtShortCoins(todayAmt) + " 金币已入账）</div>" +
          '<a class="chk-cta farm" href="#/farm">🌾 去开心农场花金币 →</a>' +
          '<p class="chk-cta-sub">明日可领 +' + fmtShortCoins(me.nextReward) + ' 金币 · 距重置 <b id="chk-cd">' + fmtCountdown(Math.max(0, state.resetAt - Date.now())) + "</b></p>";
      } else if (me && me.eligible) {
        ctaHtml =
          '<button type="button" class="chk-cta" id="chk-btn-claim"' + (state.busy ? " disabled" : "") + ">" +
            (state.busy ? "⏳ 签到入账中…" : sigs()[state.wallet] ? "✅ 一键签到（+" + fmtShortCoins(todayAmt) + " 金币）" : "✍️ 0 Gas 签名签到（+" + fmtShortCoins(todayAmt) + " 金币）") +
          "</button>" +
          (sigs()[state.wallet] ? '<p class="chk-cta-sub">已签过名，点一下就领，不用再签</p>' : '<p class="chk-cta-sub">免费签名，签一次管 30 天 · 秒入「🏡 开心农场」账户</p>');
      } else if (me && !me.verifyOk) {
        ctaHtml =
          '<button type="button" class="chk-cta" id="chk-btn-retry">🔄 重新核验链上资格</button>' +
          '<p class="chk-cta-sub">链上节点暂时繁忙，点按钮再试一次</p>';
      } else {
        ctaHtml =
          '<a class="chk-cta alt" href="#/names">🌐 去注册 .ailgns 主域名 →</a>' +
          '<p class="chk-cta-sub">需本人亲手自注册并设为主名字（买赠不算）</p>';
      }

      var subDesc = checked && me
        ? "已连续签到 " + Number(me.streak || 1) + " 天 · 累计签到领取 " + n0(me.totalCoins) + " 金币"
        : (connected && me && me.streak > 0
            ? "已连签 " + Number(me.streak) + " 天，今天签完就是第 " + Number(me.todayCycleDay) + " 天"
            : "首日即送 2 万金币，满 7 天直接送 100 万（7 天共 182 万农场金币）");

      var msgHtml = state.msg
        ? '<div class="chk-msg ' + esc(state.msgType || "info") + '" role="status">' + esc(state.msg) + "</div>"
        : "";

      root.innerHTML =
        '<div class="chk-page-hd">' +
          '<div class="chk-page-t"><h1>每日签到领金币</h1><span>开心农场专属</span></div>' +
          '<button type="button" class="chk-help-btn" id="chk-btn-help">💬 问客服</button>' +
        "</div>" +
        '<section class="chk-card chk-hero">' +
          '<div class="chk-hero-l">' +
            '<div class="chk-meta">' + domBadge + balBadge + "</div>" +
            '<div class="chk-kicker">' + (checked ? "今日已领开心农场金币" : "今日可领开心农场金币") + "</div>" +
            '<div class="chk-rew-line">' +
              '<strong class="chk-reward' + (state.justClaimed ? " pop" : "") + '" id="chk-rew">+' + n0(todayAmt) + "</strong>" +
              '<span class="chk-unit">金币</span>' +
            "</div>" +
            '<p class="chk-hero-sub">' + esc(subDesc) + "</p>" +
          "</div>" +
          '<div class="chk-hero-r">' + ctaHtml + "</div>" +
          msgHtml +
        "</section>" +
        renderWeek(rewards, me) +
        renderShare(me, todayAmt, checked) +
        renderGate(me) +
        renderFeed(d) +
        '<details class="chk-card chk-rules">' +
          '<summary>📋 活动规则说明（点击展开）</summary>' +
          '<ul>' +
            '<li><b>严格资格要求</b>：当前签到钱包须持有至少 1 枚<b>本人亲手自注册</b>的 <code>.ailgns</code> 域名，并已将其设为钱包<b>主名字</b>；二级市场买来或别人转赠的域名（含买赠创世域名）均不计入资格。</li>' +
            '<li><b>7 天连签百万阶梯</b>：按北京时间每日 00:00 重置，每日免费 0 Gas 签名签到 1 次，奖励依次为 <b>2 万 → 5 万 → 10 万 → 15 万 → 20 万 → 30 万 → 100 万金币</b>（7 天累计 182 万金币），满 7 天自动开启新一轮；中途断签回到第 1 天。</li>' +
            '<li><b>金币实时入账开心农场</b>：签到成功后金币立即计入你的「🏡 开心农场」（<code>#/farm</code>）账户，可用于买种子、开新地、养鸡养牛、种摇钱树、请看门狗与警察。</li>' +
            '<li><b>自愿晒单不强制</b>：欢迎一键复制文案发一条 DeBox 朋友圈晒晒今天领的金币，完全自愿、不强制、不卡签到。</li>' +
            '<li><b>防刷与使用边界</b>：同一钱包、同一枚域名每天仅可签到 1 次；农场金币仅限游戏内娱乐消费，不可提现、不可转赠、不上链，无任何变现承诺。</li>' +
          "</ul>" +
        "</details>";

      var bConn = document.getElementById("chk-btn-conn");
      if (bConn) bConn.addEventListener("click", connectWallet);
      var bClaim = document.getElementById("chk-btn-claim");
      if (bClaim) bClaim.addEventListener("click", doClaim);
      var bRetry = document.getElementById("chk-btn-retry");
      if (bRetry) bRetry.addEventListener("click", function () { loadData(state.wallet, false); });
      var bRechk = document.getElementById("chk-recheck");
      if (bRechk) bRechk.addEventListener("click", function () { loadData(state.wallet, false); });
      var bShare = document.getElementById("chk-btn-share");
      if (bShare) bShare.addEventListener("click", function () {
        var t = document.getElementById("chk-share-txt");
        copyText(t ? t.textContent : buildShareText(me, todayAmt, checked), bShare);
      });
      var bHelp = document.getElementById("chk-btn-help");
      if (bHelp) bHelp.addEventListener("click", function () {
        var fab = document.querySelector(".cb-fab") || document.querySelector(".cb-tab");
        if (fab) fab.click();
      });
    }

    accCb = function (accs) {
      if (!alive()) return;
      var a = lc(accs && accs[0]);
      if (isAddr(a) && a !== state.wallet) {
        state.wallet = a;
        loadData(a, false);
      }
    };

    if (A.wallets && A.wallets.silent) {
      A.wallets.silent()
        .then(function (a) {
          if (!alive()) return;
          if (isAddr(a)) state.wallet = lc(a);
          return loadData(state.wallet, false);
        })
        .catch(function () {
          if (alive()) loadData("", false);
        });
    } else {
      loadData("", false);
    }
  }

  A.pages.checkin = renderCheckin;
})();
