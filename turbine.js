// 🌀 涡轮助手（#/turbine，站长 2026-11-25：「官方的功能太复杂，能不能一键整合，先从一键涡轮领取开始」「做成第一步、第二步、第三步，这样小白容易操作」）
//   官方要在三个页面里来回点：领排放 → 涡轮激活（付 DAI）→ 24 小时后领取。这里放到一页，按顺序一步一步点。
//   · 调的全是官方合约（地址、函数都从官方网站前端核过，手续费 / 锁定时间到链上读）：排放金库 VAULT、涡轮 TURBINE。本站没有新合约、不经手、不收费
//   · 客户自己的钱包签名。DAI 授权只批这一次要付的数，不批无限额
//   · 链上实际走法（拿真实交易核过）：激活 X 枚 → 付「市价买 X 枚的 DAI + 2.5% 手续费」→ 市场买到的 X 枚马上进钱包；排放的那 X 枚锁 24 小时后再领
//   · 只做「个人排放」（claimStatic）。社区动态排放要带官方接口给的证明，这一版不做，页面上提示去官方领
//   · 第四步「复投或囤币」（站长 2026-11-27：「第 4 步和第 5 步合并变成复投或囤币，领导说引导大家囤币不要卖」「不要太详细扣 1% 手续费」）：
//       原来的第四步「在本站 OTC 卖成 DAI」整个去掉；原来的第五步「复投算力」并进来。两条路：
//       囤币（推荐）= 领到的 AiLGNS 留在钱包里，什么都不用点；复投 = 把 DAI 投进官方算力账本 LEDGER.participate(DAI 数量)（链上核过：1 DAI 记 2.5 算力），授权只批这一次的数
//       站长 2026-11-27 又补：「复投算力那里要加入卖出的按钮，只是我们不显示，复投要用 DAI」→ 复投框里加「DAI 不够？用钱包里的 AiLGNS 复投」：
//       先按 OTC 现成的买单把 AiLGNS 换成 DAI（A.otcKit.sellQuote / sellFire，和闪兑第 1 步同一套），换到的 DAI 直接投进算力。页面不出现「卖出」字样、不单独给卖出按钮；
//       先算给客户看（用掉多少 AiLGNS、换成约多少 DAI、记多少算力）再确认；买单出价比涡轮的市场买入价低 10% 以上就不让换（买盘太浅，保护客户）
//       页面只摆数字，不说「复投更赚」
//   · 试运行：真钱包完整走一遍还没人试过。官方改规则时这里要跟着改
(function () {
  "use strict";
  var A = window.AIL, K = function () { return A.otcKit; };
  var VAULT = "0x3deea5f638ca0dfb03a0873cf4c0b90ba50e1aa2", TURBINE = "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad";
  var LEDGER = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b";
  // 站长 2026-11-26 转群里的反馈（「点不了领取到涡轮」「奖励显示了，可领取是零」）：大多数客户拿的是 LP 空投，不是个人排放，
  // 原来第一步只认个人排放，有 LP 空投的人在这一页没东西可点。官方 LP 空投金库：pendingOf(钱包) = 已经记到账、现在能领的；claim() = 全部领进涡轮（之后做第二步激活）。
  // 链上核过（2026-11-26）：官方每天给金库记一次账（最近三天是北京时间凌晨 1～4 点），claim() 把币转进涡轮并记到钱包名下。
  var AIRDROP = "0xf0e9ec153f68bfa2fc8c76165db2b80579dcb217", CLAIM_LP = "0x4e71d92d";
  // 站长 2026-12-07 反馈：现在 LP 池出来的是排放（Gauge LP Manager），不再是旧的 LP 空投；官方要从流动性→我的LFEO仓位→奖励页点 8、9 步才能领进涡轮。
  // 直接从官方前端与链上真实交易核对：GAUGE_LP_MANAGER.pendingRewardOf(pair, user) / claim(pair) 领完直接进涡轮；LFEO.lfeosOf(user) / claimableOf(id) / claim(id) 领完直达钱包。
  var GAUGE = "0x5ddc8a13eabda89593beb885ab8b2afda26a3587", GAUGE_SEL = { pending: "0xb3204c26", claim: "0x1e83409a" };
  var GAUGE_PAIRS = [
    ["AiLGNS / DAI", "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0"],
    ["AiLGNS / LGNS", "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2"],
    ["AiLGNS / gLGNS", "0xbfaae809c1803ec4ae73a506309b3036c48d65a8"],
    ["AiLGNS / USDT", "0x8a36a456e95cd55ea8cbd79ccc798fd1f716db68"],
    ["AiLGNS / A", "0x39ba6313f3c59cac5611b8cf308d084551e9d60f"]
  ];
  var LFEO = "0xa4e362201f74a9ea4f227b941026ce6c9397c196", LFEO_SEL = { list: "0x50ddc4c8", claimable: "0x513bed12", claim: "0x379607f5" }, LFEO_MAX = 60;
  // 站长 2026-11-26「社区动态排放也加上，很多团队长也需要这个功能」。官方的做法（从官方页面脚本核对，2026-11-26 用 5 个真实钱包试算过）：
  //   动态排放每天由官方算一棵树、树根记在排放金库里；领的时候带上「累计数 + 证明」调 claimDynamicWithRoot(累计, 证明, 数量)，合约自己验证。
  //   已经记到账、不用证明的那部分（usableCreditsOf）用 claimDynamic(数量)。能领多少以「用这个钱包试算一遍」的结果为准（官方还按 NFT 额度封顶）。
  //   凭证从 /api/helix-proof 取（它去官方接口拿）；拿不到凭证就只领已经记到账的那部分。领到的币进涡轮，接着做第二步。
  var DYN = { root: "0xfdab463d", credited: "0xe4472872", withRoot: "0x60c8a4ea", plain: "0xc1f55a03" }, MAXU = (1n << 256n) - 1n;
  function dynData(cum, proof, amt) { return DYN.withRoot + u(cum) + u(96) + u(amt) + u(proof.length) + proof.map(function (x) { return x.replace(/^0x/, ""); }).join(""); }
  function proofOf(a) {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null, tm = ctl && setTimeout(function () { ctl.abort(); }, 6000);
    return fetch("/api/helix-proof?a=" + a, { signal: ctl ? ctl.signal : undefined }).then(function (r) { clearTimeout(tm); return r.json(); }).then(function (j) { return j && j.proof && j.root && j.cumulativeRaw ? j : null; }, function () { return null; });
  }
  // 动态排放现在能领多少：有新凭证（累计 > 已记账，且官方接口的树根和链上的一样）就带凭证试算；否则就是已经记到账的那部分
  function dynOf(a, usable, rootHex, creditedHex, pf) {
    var plain = { amt: usable, cum: "", proof: null };
    try {
      if (!pf || !rootHex || !creditedHex) return Promise.resolve(plain);
      var chainRoot = "0x" + rootHex.slice(66, 130).toLowerCase(), cum = BigInt(pf.cumulativeRaw);
      if (pf.root !== chainRoot || cum <= big(creditedHex)) return Promise.resolve(plain);
      return A.rpc("eth_call", [{ from: a, to: VAULT, data: dynData(cum, pf.proof, MAXU) }, "latest"]).then(function (h) {
        return { amt: big(h), cum: cum.toString(), proof: pf.proof, full: usable + cum - big(creditedHex) };
      }, function () { return plain; });
    } catch (e) { return Promise.resolve(plain); }
  }
  var DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", AIL = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
  var SEL = { pendingOf: "0xf44136a1", usable: "0x8c9a2d45", claimStatic: "0x064f3406", feeBps: "0x24a9d853", lockSeconds: "0xbfa6fddb", claimed: "0x9886c2a5", locksOf: "0xc3f9ab58", lockOf: "0x632a4861",
    rateBps: "0xbe7f8c68", open: "0x549c4627", minDai: "0xa2b7b1c5", participate: "0x845c9306", active: "0x6cf2fa36", pendingPow: "0xaa81a38f",
    quote: "0xed1bd76c", activate: "0xd96c5110", claimUnlocked: "0xadaace55", approve: "0x095ea7b3" };
  var SLIP_BPS = 100n, PART_SLIP_BPS = 30n, PART_MAX_BPS = 50n, FULL_MIN_BPS = 15n, DEADLINE = 1800, LOCKS_MAX = 120, UNLOCK_BATCH = 25; // 全额激活留 0.15%~1% 滑点余量；部分激活目标留 0.3% 且上限锁死 0.5% 并 2 步收敛避免反复残留零头；读取最近 120 笔锁仓防老单漏领
  var MIN_PART_DAI = 10n ** 18n; // 部分激活剩余可用 DAI 不足 1 DAI 时不再反复提示激活零头
  var account = null, S = null, busy = false, tick = 0, pageId = 0, hooked = false, opSeq = 0;
  var daiStr = "", ailStr = "", ailQ = null, ailEdited = false, daiFold = false; // daiFold = 「直接用钱包里的 DAI 复投」是展开的（重画后保持展开：站长 2026-11-27「点全部会把对话框收起来」）
  // ailEdited = 客户自己改过 AiLGNS 数量（就不再默认填满） // 第四步「复投」两个输入框里的数（重画时不丢）；ailQ = 算好、等客户确认的「用 AiLGNS 复投」计划
  var LOW_SELL = 90n; // 换 DAI 的均价不到「涡轮市场买入价」的 90% 就不让换
  var AIL_DUST = 10n ** 12n; // 不到 0.000001 AiLGNS（页面显示成 0）当没有：复投直接走 DAI，不默认填一个 0
  var GAS_KEEP = 2n * 10n ** 17n; // 留 0.2 DAI 付 Gas
  function mem(k, v) { try { var key = "tbn:" + k + ":" + account; if (v === undefined) return localStorage.getItem(key) || ""; localStorage.setItem(key, v); } catch (e) {} return ""; }
  function plain(w, dp) { return f(w, dp).replace(/,/g, ""); }
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function u(v) { return BigInt(v).toString(16).padStart(64, "0"); }
  function big(h) { try { return h && h.length >= 3 ? BigInt(h) : 0n; } catch (e) { return 0n; } }
  function word(h, i) { return "0x" + String(h || "").slice(2 + 64 * i, 66 + 64 * i); }
  // 18 位精度的整数 → 好读的数（dp 位小数，去掉末尾的 0）
  function f(w, dp) {
    dp = dp == null ? 4 : dp; var neg = w < 0n; if (neg) w = -w;
    var base = 10n ** 18n, cut = 10n ** BigInt(18 - dp), r = (w + cut / 2n) / cut, i = r / (10n ** BigInt(dp)), d = (r % (10n ** BigInt(dp))).toString().padStart(dp, "0").replace(/0+$/, "");
    return (neg ? "-" : "") + i.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (d ? "." + d : "");
  }
  function fd(w) { return f(w, w < 10n ** 18n ? 4 : 2); } // DAI：不到 1 的显示 4 位，免得小额手续费显示成 0
  // 站长 2026-11-26「涡轮读取速度很慢，我要丝滑秒开」：
  //   ① 读链攒成一批发（A.bcall：30 毫秒内的合成一次请求）。原来 14 条各发一次，浏览器对同一个网址一次只放 6 条，光排队就 1 秒多；
  //   ② 上次读到的数据记在这台设备上，进页面先画出来，后台再读最新的（读到之前按钮先不让点，免得按旧数字发交易）；
  //   ③ 进页面自动连钱包，不用再点「连接钱包」；可以换账号。
  function read(to, data) { return A.bcall ? A.bcall(to, data) : K().read(to, data); }
  function bal(token, who) { return read(token, "0x70a08231" + u(who)).then(BigInt); }
  /* 🚧 官方每天的复投总额度（站长 2026-12-03「复投额度满了是英文提示，你修改成中文」）：拿这个数量、按这个钱包试算一遍 participate。
     额度满了官方回 "PowerLedger: daily DAI deposit cap reached"；这一条检查排在扣款前面，没授权也试得出来（2026-12-03 额度真满时链上试过）。
     用 AiLGNS 复投是「先换成 DAI、再投」：额度满了照常能换（站长 2026-12-03「满了也换币」），但页面先说明白「今天只会换成 DAI、投不进算力」，换完也不再发授权；
     直接用 DAI 复投的，满了就不发授权、直接说明。读不出来 / 别的原因不过，都当「没满」，交给后面的正常流程去报 */
  var CAP_TXT = "本场官方复投总额度已经抢满，暂时投不进去。每天北京时间 00:00、12:00 各放 100 万 DAI 新额度，可去「抢算力」专页提前授权 + 高 Gas 插队；你的币没有动。";
  function capFull(amt) {
    return A.rpc("eth_call", [{ from: account, to: LEDGER, data: SEL.participate + u(amt > 0n ? amt : 10n ** 18n) }, "latest"])
      .then(function () { return false; }, function (e) { return /daily DAI deposit cap/i.test(String((e && (e.message || e.reason)) || e || "")); });
  }
  // 记住上次读到的数据（大数存成字符串）
  function keep(st) { try { localStorage.setItem("tbn:S:" + account, JSON.stringify(st, function (k, v) { return typeof v === "bigint" ? "n:" + v.toString() : v; })); localStorage.setItem("tbn:last", account); } catch (e) {} }
  function recall(a) {
    try {
      var st = JSON.parse(localStorage.getItem("tbn:S:" + a) || "null", function (k, v) { return typeof v === "string" && /^n:-?\d+$/.test(v) ? BigInt(v.slice(2)) : v; });
      if (!st || typeof st.ail !== "bigint" || typeof st.dai !== "bigint" || !Array.isArray(st.locks) || typeof st.feeBps !== "number") return null;
      return st;
    } catch (e) { return null; }
  }
  var fresh = false; // 画面上的数据是不是刚从链上读的（false = 还是上次记下的，按钮先不让点）
  function sa(a) { return a.slice(0, 6) + "…" + a.slice(-4); }
  function left(sec) { if (sec <= 0) return T("已解锁"); var h = Math.floor(sec / 3600), m = Math.ceil((sec % 3600) / 60); if (m === 60) { h++; m = 0; } return (h ? h + " " + T("小时") + " " : "") + m + " " + T("分钟"); }

  function load() {
    var a = account;
    var baseCalls = [read(VAULT, SEL.pendingOf + u(a)), read(VAULT, SEL.usable + u(a)), read(TURBINE, SEL.claimed + u(a)), read(TURBINE, SEL.locksOf + u(a)),
      bal(DAI, a), bal(AIL, a), read(TURBINE, SEL.feeBps), read(TURBINE, SEL.lockSeconds),
      read(LEDGER, SEL.rateBps).catch(function () { return ""; }), read(LEDGER, SEL.open).catch(function () { return ""; }), read(LEDGER, SEL.minDai).catch(function () { return ""; }),
      read(LEDGER, SEL.active + u(a)).catch(function () { return ""; }), read(LEDGER, SEL.pendingPow + u(a)).catch(function () { return ""; }), read(TURBINE, SEL.quote + u(10n ** 18n)).catch(function () { return ""; }),
      read(AIRDROP, SEL.pendingOf + u(a)).catch(function () { return ""; }),
      read(VAULT, DYN.root).catch(function () { return ""; }), read(VAULT, DYN.credited + u(a)).catch(function () { return ""; }), proofOf(a),
      read(LFEO, LFEO_SEL.list + u(a)).catch(function () { return ""; })];
    var gaugeCalls = GAUGE_PAIRS.map(function (gp) { return read(GAUGE, GAUGE_SEL.pending + u(gp[1]) + u(a)).catch(function () { return ""; }); });
    return Promise.all(baseCalls.concat(gaugeCalls)).then(function (r) {
      var pending = big(r[0]), usable = big(r[1]), n = Number(big(word(r[3], 1))), ids = [];
      for (var i = Math.max(0, n - LOCKS_MAX); i < n; i++) ids.push(big(word(r[3], 2 + i)));
      var gRew = [];
      for (var gi = 0; gi < GAUGE_PAIRS.length; gi++) {
        var ga = big(r[19 + gi]);
        if (ga > 0n) gRew.push({ label: GAUGE_PAIRS[gi][0], pair: GAUGE_PAIRS[gi][1], amt: ga });
      }
      var lfeoIds = [], ln = Number(big(word(r[18], 1))), lfeoSeen = {};
      // LFEO 仓位用 BigInt 保留完整 ID（防超 2^53 精度丢失），超过 60 个时同时覆盖最早 30 个与最新 30 个仓位，避免老仓位或新仓位漏领
      var addLfeoIdx = function (idx) {
        var lid = big(word(r[18], 2 + idx)), k = lid.toString();
        if (!lfeoSeen[k]) { lfeoSeen[k] = 1; lfeoIds.push(lid); }
      };
      if (ln <= LFEO_MAX) {
        for (var li = 0; li < ln; li++) addLfeoIdx(li);
      } else {
        var headN = Math.floor(LFEO_MAX / 2);
        for (var li1 = 0; li1 < headN; li1++) addLfeoIdx(li1);
        for (var li2 = ln - (LFEO_MAX - headN); li2 < ln; li2++) addLfeoIdx(li2);
      }
      var st = { stat: pending > usable ? pending - usable : 0n, dyn: usable, wait: big(r[2]), dai: r[4], ail: r[5], feeBps: Number(big(r[6])), lockSec: Number(big(r[7])), locks: [], quote: null,
        rate: Number(big(r[8])), open: r[9] ? big(r[9]) > 0n : null, minDai: big(r[10]), pow: big(r[11]), powWait: big(r[12]), mkt: r[13] ? big(word(r[13], 0)) : 0n, lp: r[14] ? big(r[14]) : 0n, gRew: gRew, lfeoRew: [] }; // mkt = 涡轮按市价买 1 枚要多少 DAI
      var readLocks = function (list) {
        var out = [], p = Promise.resolve();
        for (var c = 0; c < list.length; c += 30) {
          (function (slice) {
            p = p.then(function () {
              return Promise.all(slice.map(function (id) {
                return read(TURBINE, SEL.lockOf + u(id)).then(function (h) { return { id: id, amt: big(word(h, 1)), at: Number(big(word(h, 2))), done: big(word(h, 3)) > 0n }; }, function () { return null; });
              })).then(function (arr) { out = out.concat(arr); });
            });
          })(list.slice(c, c + 30));
        }
        return p.then(function () { return out; });
      };
      var readLfeos = function (list) {
        var out = [], p = Promise.resolve();
        for (var c = 0; c < list.length; c += 20) {
          (function (slice) {
            p = p.then(function () {
              return Promise.all(slice.map(function (lid) {
                return read(LFEO, LFEO_SEL.claimable + u(lid)).then(function (h) { var amt = big(h); return amt > 0n ? { id: lid, amt: amt } : null; }, function () { return null; });
              })).then(function (arr) { out = out.concat(arr); });
            });
          })(list.slice(c, c + 20));
        }
        return p.then(function () { return out; });
      };
      var q = st.wait >= AIL_DUST ? read(TURBINE, SEL.quote + u(st.wait)).then(function (h) { return { buy: big(word(h, 0)), fee: big(word(h, 1)), total: big(word(h, 2)) }; }, function () { return null; }) : Promise.resolve(null);
      return Promise.all([readLocks(ids), q, dynOf(a, usable, r[15], r[16], r[17]), readLfeos(lfeoIds)]).then(function (x) { st.locks = x[0].filter(function (l) { return l && !l.done && l.amt > 0n; }).reverse(); st.quote = x[1]; st.dynC = x[2]; st.lfeoRew = x[3].filter(Boolean); return st; });
    });
  }
  // DAI 不够付全部时：用 2 步精确收敛算出几乎吃满可用 DAI 的份额，杜绝旧版双重 -2% 折扣导致激活后反复残留零头
  function fit(st) {
    if (!st.quote || st.wait < AIL_DUST) return Promise.resolve(null);
    var qTot = st.quote.total;
    if (qTot <= 0n) return Promise.resolve(null);
    var need = qTot + (qTot * SLIP_BPS + 9999n) / 10000n;
    var minFull = qTot + (qTot * FULL_MIN_BPS + 9999n) / 10000n;
    var have = st.dai > GAS_KEEP ? st.dai - GAS_KEEP : 0n; // Anubis 链的 Gas 用的就是 DAI：留 0.2 DAI，别把钱包付空了后面几步发不出去
    if (have >= minFull) {
      var maxFull = have < need ? have : need;
      return Promise.resolve({ amt: st.wait, q: st.quote, max: maxFull, part: false });
    }
    if (have < MIN_PART_DAI) return Promise.resolve(null);
    var target = have * 10000n / (10000n + PART_SLIP_BPS);
    var qRead = function (amt) {
      if (amt < AIL_DUST) return Promise.resolve(null);
      if (amt > st.wait) amt = st.wait;
      return read(TURBINE, SEL.quote + u(amt)).then(function (h) {
        var q = { buy: big(word(h, 0)), fee: big(word(h, 1)), total: big(word(h, 2)) };
        return q.total > 0n ? { amt: amt, q: q } : null;
      }, function () { return null; });
    };
    var finalize = function (res) {
      if (!res || res.amt < AIL_DUST || res.q.total < MIN_PART_DAI) return null;
      var minNeed = res.q.total + (res.q.total * FULL_MIN_BPS + 9999n) / 10000n;
      if (minNeed > have) return null;
      var capBps = res.amt < st.wait ? PART_MAX_BPS : SLIP_BPS;
      var slipMax = res.q.total + (res.q.total * capBps + 9999n) / 10000n;
      var maxPay = have < slipMax ? have : slipMax;
      return { amt: res.amt, q: res.q, max: maxPay, part: res.amt < st.wait };
    };
    var est1 = st.wait * target / qTot;
    if (est1 > st.wait) est1 = st.wait;
    if (est1 < AIL_DUST) return Promise.resolve(null);
    return qRead(est1).then(function (r1) {
      if (!r1) return null;
      var est2 = r1.amt * target / r1.q.total;
      if (est2 > st.wait) est2 = st.wait;
      if (est2 < AIL_DUST || est2 === r1.amt) {
        var ok1 = finalize(r1);
        if (ok1) return ok1;
        return qRead(r1.amt * 995n / 1000n).then(finalize);
      }
      return qRead(est2).then(function (r2) {
        var ok2 = finalize(r2);
        if (ok2) return ok2;
        var ok1 = finalize(r1);
        if (ok1) return ok1;
        var base = (r2 && r2.q.total > 0n) ? r2 : r1;
        var safeAmt = base.amt * target / base.q.total * 995n / 1000n;
        return qRead(safeAmt).then(finalize);
      });
    });
  }

  /* 版式（站长 2026-12-04 旗舰升级：去掉试运行、对齐跨链桥/闪兑皇家紫蓝视觉、步骤更清晰、文字精简）：
     顶部紫蓝 Hero 内嵌钱包与三项核心资产卡，下方重叠 4 步总览导轨 + 精简步骤卡（空闲步收紧为单/双行，可操作步高亮白卡+流光主按钮） */
  function tokBadge(k, sym) {
    return '<div class="u2d-tok tbn-tok"><span class="u2d-cw"><i class="u2d-coin swp-c"><img src="/icons/tokens/' + k + '.png?v=1" alt="" width="30" height="30"></i><em class="u2d-ch ch-an" title="Anubis 链"></em></span><span><b>' + sym + '</b><small>Anubis 链</small></span></div>';
  }
  function step(n, title, sub, body, state, badge, opt) {
    var cls = state === "on" ? " on" : state === "wait" ? " wait" : " off";
    var pill = badge ? '<em class="tbn-badge ' + state + '">' + badge + "</em>" : "";
    return '<div class="tbn-step' + cls + '" id="tbn-s' + n + '"><div class="tbn-dot">' + n + '</div><div class="tbn-card"><div class="tbn-h"><div class="tbn-ht"><b data-nobrand>' + title + "</b>" +
      (opt ? '<em class="tbn-opt">可选</em>' : "") + '</div>' + pill + '</div>' + (sub ? '<p class="tbn-sub">' + sub + "</p>" : "") + (body ? '<div class="tbn-bd">' + body + "</div>" : "") + "</div></div>";
  }
  function draw() {
    var root = document.getElementById("tbn"), deck = document.getElementById("tbn-deck"), box = document.getElementById("tbn-box");
    if (!root || !box) return;
    if (!account) {
      if (deck) deck.innerHTML = "";
      box.innerHTML = '<section class="u2d-card u2d-main tbn-conn-card">' +
        '<div class="tbn-rail tbn-rail-pre">' +
        '<span><i>1</i><b>领排放</b></span><em class="ar"></em><span><i>2</i><b>激活</b></span><em class="ar"></em><span><i>3</i><b>领取</b></span><em class="ar"></em><span><i>4</i><b>复投</b></span></div>' +
        '<p class="tbn-pre-tip">连钱包后自动读取可领排放、涡轮锁仓与算力数据</p>' +
        '<button type="button" class="u2d-go tbn-go" id="tbn-conn">连接钱包</button><p class="muted nm-st" id="tbn-cst"></p></section>';
      document.getElementById("tbn-conn").onclick = conn;
      return;
    }
    var whoBar = '<div class="tbn-wbar"><span class="tbn-wa"><i></i><b class="mono">' + sa(account) + '</b></span><div class="tbn-wact">' +
      '<button type="button" class="tbn-wbtn" data-act="reload" aria-label="刷新数据">↻ 刷新</button>' +
      '<button type="button" class="tbn-wbtn" id="tbn-sw">' + T("换账号") + '</button></div></div><p class="tbn-werr" id="tbn-who-st"></p>';
    var wire = function () {
      var sw = document.getElementById("tbn-sw"); if (sw) sw.onclick = switchAcct;
      Array.prototype.forEach.call(root.querySelectorAll("[data-act]"), function (b) { b.onclick = function () { act(b.getAttribute("data-act"), b); }; if (!fresh && b.getAttribute("data-act") !== "reload") b.disabled = true; });
    };
    if (!S) {
      if (deck) deck.innerHTML = whoBar + '<div class="tbn-sk"><i></i><i></i><i></i></div>';
      box.innerHTML = '<section class="u2d-card tbn-loading"><p class="muted">' + T("正在读取你的排放和涡轮数据…") + "</p></section>";
      wire(); return;
    }
    var now = Math.floor(Date.now() / 1000), open = S.locks.filter(function (l) { return l.at <= now; }), shut = S.locks.filter(function (l) { return l.at > now; });
    var openAmt = open.reduce(function (x, l) { return x + l.amt; }, 0n), F = S.fit, fee = (S.feeBps / 100) + "%", hrs = Math.round(S.lockSec / 3600);
    var lp = typeof S.lp === "bigint" ? S.lp : 0n;
    var gRew = Array.isArray(S.gRew) ? S.gRew : [];
    var gValid = gRew.filter(function (g) { return typeof g.amt === "bigint" && g.amt >= AIL_DUST; });
    var gTot = gValid.reduce(function (x, g) { return x + g.amt; }, 0n);
    var lfeoRew = Array.isArray(S.lfeoRew) ? S.lfeoRew : [];
    var lfValid = lfeoRew.filter(function (g) { return typeof g.amt === "bigint" && g.amt >= AIL_DUST; });
    var lfeoTot = lfValid.reduce(function (x, g) { return x + g.amt; }, 0n);
    var dc = S.dynC && typeof S.dynC.amt === "bigint" ? S.dynC : { amt: typeof S.dyn === "bigint" ? S.dyn : 0n, cum: "", proof: null };
    var s1On = gValid.length > 0 || lfValid.length > 0 || lp >= AIL_DUST || S.stat >= AIL_DUST || dc.amt >= AIL_DUST;
    var s2On = S.wait >= AIL_DUST;
    var s3State = open.length ? "on" : shut.length ? "wait" : "off";
    var s4On = (S.dai > 0n || S.ail >= AIL_DUST) && S.open !== false;

    if (deck) {
      deck.innerHTML = whoBar +
        '<div class="tbn-kpi">' +
        '<div><span>AiLGNS</span><b>' + f(S.ail, 4) + '</b></div>' +
        '<div><span>DAI</span><b>' + f(S.dai, 2) + '</b></div>' +
        '<div><span>' + T("算力") + '</span><b>' + f(S.pow + S.powWait, 0) + '</b>' + (S.powWait > 0n ? '<small>待生效 ' + f(S.powWait, 0) + '</small>' : "") + '</div></div>' +
        (fresh ? "" : '<p class="tbn-upd">' + T("先显示上次的数据，正在读最新的…") + "</p>");
    }

    // 第 1 步：领排放（LP 池排放 / LFEO 仓位奖励 / 旧 LP 空投 / 个人排放 / 社区动态排放）
    var s1 = "";
    if (gValid.length > 0) {
      var gSub = gValid.map(function (g) { return esc(g.label) + " " + f(g.amt, 6); }).join(" · ");
      var gBtn = gValid.length > 1 ? "领取全部 LP 池排放到涡轮（需 " + gValid.length + " 次确认）" : "领取 LP 池排放到涡轮";
      s1 += '<div class="tbn-item"><div class="tbn-ir"><span>LP 池排放</span><b class="tbn-n">' + f(gTot, 6) + ' <small>AiLGNS</small></b></div><p class="muted tbn-sm"><span>' + gSub + '</span> · <span>领完直接进涡轮，免去官方多步翻找</span></p><button type="button" class="u2d-go tbn-go" data-act="claimgauge">' + gBtn + '</button></div>';
    }
    if (lfValid.length > 0) {
      var lfBtn = lfValid.length > 1 ? "领取全部 LFEO 奖励（需 " + lfValid.length + " 次确认）" : "领取 LFEO 仓位奖励到钱包";
      s1 += '<div class="tbn-item"><div class="tbn-ir"><span>LFEO 仓位奖励</span><b class="tbn-n">' + f(lfeoTot, 6) + ' <small>AiLGNS</small></b></div><p class="muted tbn-sm">' + lfValid.length + ' 个仓位可领 · 领取后直接到你的钱包</p><button type="button" class="u2d-go tbn-go" data-act="claimlfeo">' + lfBtn + '</button></div>';
    }
    if (lp >= AIL_DUST) s1 += '<div class="tbn-item"><div class="tbn-ir"><span>LP 空投</span><b class="tbn-n">' + f(lp, 6) + ' <small>AiLGNS</small></b></div><button type="button" class="u2d-go tbn-go" data-act="claimlp">领取 LP 空投到涡轮</button></div>';
    if (S.stat >= AIL_DUST) s1 += '<div class="tbn-item"><div class="tbn-ir"><span>个人排放</span><b class="tbn-n">' + f(S.stat, 6) + ' <small>AiLGNS</small></b></div><button type="button" class="u2d-go tbn-go" data-act="claim">领取个人排放</button></div>';
    if (dc.amt >= AIL_DUST) s1 += '<div class="tbn-item"><div class="tbn-ir"><span>社区动态排放</span><b class="tbn-n">' + f(dc.amt, 6) + ' <small>AiLGNS</small></b></div><button type="button" class="u2d-go tbn-go" data-act="claimdyn">领取社区动态排放</button>' +
      (typeof dc.full === "bigint" && dc.full > dc.amt ? '<p class="muted tbn-sm">超出官方 NFT 额度部分暂不可领，以官方页为准。</p>' : "") + '</div>';
    if (!s1On) s1 = '<p class="tbn-idle">' + (S.wait >= AIL_DUST ? "已领入涡轮，请直接做第 2 步激活" : "LP 池排放 / LFEO / 个人与社区排放有可领时会自动显示") + "</p>";

    // 第 2 步：激活涡轮
    var s2 = "";
    if (!s2On) s2 = '<p class="tbn-idle">先完成第 1 步领排放</p>';
    else if (!S.quote) s2 = '<p class="tbn-idle">待激活 <b class="tbn-n">' + f(S.wait, 6) + '</b> AiLGNS，暂未读到官方报价</p><button type="button" class="ghost tbn-go tbn-ghost" data-act="reload">重新读取</button>';
    else if (!F) s2 = '<p class="tbn-warn">待激活 <b>' + f(S.wait, 6) + "</b> AiLGNS，约需 <b>" + f(S.quote.total, 2) + " DAI</b>（当前余额 " + f(S.dai, 2) + ' DAI 不足）。</p><button type="button" class="ghost tbn-go tbn-ghost" data-act="reload">备好 DAI 后刷新</button>';
    else s2 = (F.part ? '<p class="tbn-sm">待激活 ' + f(S.wait, 6) + " AiLGNS，当前 DAI 先激活 <b>" + f(F.amt, 6) + "</b> 枚</p>" : "") +
      '<div class="tbn-kv"><div><span>需付 DAI</span><b>' + fd(F.q.total) + ' DAI</b></div>' +
      '<div><span>含官方手续费（' + fee + '）</span><b>' + fd(F.q.fee) + ' DAI</b></div>' +
      '<div><span>立即到钱包</span><b>' + f(F.amt, 6) + ' AiLGNS</b></div>' +
      '<div><span>' + hrs + ' 小时后领取</span><b>' + f(F.amt, 6) + ' AiLGNS</b></div></div>' +
      '<button type="button" class="u2d-go tbn-go" data-act="activate">授权并激活涡轮</button>' +
      '<p class="tbn-hint">钱包确认 2 次（授权 DAI + 激活），实际以市价为准</p>';

    // 第 3 步：到点领取
    var s3 = "";
    if (open.length) s3 += '<div class="tbn-item"><div class="tbn-ir"><span>已解锁可领（' + open.length + ' 笔）</span><b class="tbn-n">' + f(openAmt, 6) + ' <small>AiLGNS</small></b></div><button type="button" class="u2d-go tbn-go" data-act="unlock">领取已解锁的</button></div>';
    if (shut.length) s3 += '<div class="tbn-locks">' + shut.map(function (l) { var pct = S.lockSec > 0 ? Math.max(4, Math.min(100, Math.round((S.lockSec - (l.at - now)) / S.lockSec * 100))) : 0; return '<div class="tbn-lock"><div class="tbn-lockr"><span>' + f(l.amt, 6) + ' AiLGNS</span><b class="tbn-left" data-at="' + l.at + '">' + T("还要") + " " + left(l.at - now) + '</b></div><div class="tbn-bar"><i style="width:' + pct + '%"></i></div></div>'; }).join("") + "</div>";
    if (!s3) s3 = '<p class="tbn-idle">第 2 步激活后锁仓 ' + hrs + " 小时，到点回来领</p>";

    // 第 4 步：复投或囤币（复投置顶标「推荐」，囤币紧随其下；页面绝不出现「卖出」）
    if (!daiStr) { var ld = mem("dai"); try { if (ld && BigInt(ld) > 0n && BigInt(ld) <= S.dai) daiStr = plain(BigInt(ld), 2); } catch (e) {} }
    var rateX = S.rate ? (S.rate / 10000) : 0;
    var pwrCta = '<a class="tbn-pwr-cta" href="#/power"><span class="tbn-pwr-ci">⚡</span><span class="tbn-pwr-cm"><b>去「抢算力」倒计时加速</b><small>每天 00:00 / 12:00 放额度 · 提前授权 + 高 Gas 极速抢入</small></span><span class="tbn-pwr-ca">进入 →</span></a>';
    var rule = (rateX ? '<p class="tbn-hint">1 DAI = ' + rateX + ' 算力 · 每天 00:00 / 12:00 放额度</p>' : "") + pwrCta;
    var daiSlot = '<div class="u2d-box tbn-slot"><div class="u2d-bh"><span class="u2d-tag from"><i></i>投入 DAI</span><span class="u2d-balr">余额 <b>' + f(S.dai, 2) + '</b><button type="button" class="u2d-max" data-act="daiall">全部</button></span></div>' +
      '<div class="u2d-bm"><input id="tbn-dai" class="u2d-num" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(daiStr) + '">' + tokBadge("dai", "DAI") + '</div></div>' +
      '<button type="button" class="u2d-go tbn-go" data-act="invest">授权并投入算力</button><p class="tbn-hint">钱包确认 2 次（授权 DAI + 投入算力）</p>';
    var s4 = '<div class="tbn-reinv">';
    if (S.open === false) s4 += '<p class="tbn-warn">官方暂停了 DAI 参与算力，开放后再试。</p>';
    else if (S.ail >= AIL_DUST) {
      if (!ailStr && !ailEdited) { ailStr = plain(S.ail, 6); try { if (BigInt(K().toWei(ailStr, 18)) > S.ail) ailStr = plain(S.ail - 10n ** 12n, 6); } catch (e) {} }
      s4 += '<div class="u2d-box tbn-slot"><div class="u2d-bh"><span class="u2d-tag from"><i></i>复投算力<em class="tbn-rec">推荐</em></span><span class="u2d-balr">余额 <b>' + f(S.ail, 6) + '</b><button type="button" class="u2d-max" data-act="ailall">全部</button></span></div>' +
        '<div class="u2d-bm"><input id="tbn-ail" class="u2d-num" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(ailStr) + '">' + tokBadge("ailgns", "AiLGNS") + '</div></div>';
      if (ailQ) {
        var pw = S.rate ? ailQ.dai * BigInt(Math.round(S.rate)) / 10000n : 0n;
        s4 += '<div class="tbn-kv"><div><span>换出 AiLGNS</span><b>' + f(ailQ.tok, 6) + ' AiLGNS</b></div><div><span>约换 DAI</span><b>' + fd(ailQ.dai) + ' DAI</b></div>' + (pw > 0n ? '<div><span>预计记算力</span><b>约 ' + f(pw, 2) + '</b></div>' : "") + '</div>' +
          (ailQ.short ? '<p class="tbn-warn">当前买单仅够换 ' + f(ailQ.tok, 6) + " AiLGNS，其余暂无法兑换。</p>" : "") +
          (ailQ.low ? '<p class="tbn-warn">当前买单价偏低（低于市价 10% 以上），暂不建议兑换；可先囤币或直接用 DAI 复投。</p>'
            : ailQ.full ? '<p class="tbn-warn">本场官方复投额度已满：可先换成 DAI 放钱包，下一场 00:00 / 12:00 去「抢算力」专页提前授权极速抢入。</p>' +
              '<button type="button" class="u2d-go tbn-go" data-act="ailswap">先换成 DAI</button><p class="tbn-hint">仅把 AiLGNS 换成 DAI 存钱包，今日不投算力</p>'
            : '<button type="button" class="u2d-go tbn-go" data-act="ailgo">确认复投</button><p class="tbn-hint">钱包按步确认：换成 DAI → 投入官方算力</p>');
      } else s4 += '<button type="button" class="u2d-go tbn-go" data-act="ailq">算一下能投多少</button>';
      s4 += rule + '<details class="u2d-fold tbn-dai2" id="tbn-dai2"' + (daiFold ? " open" : "") + '><summary><span class="u2d-fsum">直接用 DAI 复投（余额 ' + f(S.dai, 2) + ' DAI）</span><span class="u2d-fmore">展开</span></summary><div class="u2d-fbody tbn-d2b">' + daiSlot + "</div></details>";
    } else {
      s4 += '<div class="tbn-rhd"><b>复投算力<em class="tbn-rec">推荐</em></b></div>' + daiSlot + rule;
    }
    s4 += '</div><div class="tbn-hold"><span class="tbn-hico">🏦</span><p><b>囤币</b><span>不复投直接留钱包即可，当前余额 ' + f(S.ail, 6) + " AiLGNS</span></p></div>";

    var railIt = function (n, lb, st) { return '<button type="button" class="tbn-ri ' + st + '" data-jump="tbn-s' + n + '"><i>' + n + "</i><span>" + lb + "</span></button>"; };
    var rail = '<div class="u2d-card tbn-rail-card"><div class="tbn-rail">' +
      railIt(1, "领排放", s1On ? "on" : "off") + '<em class="ar"></em>' +
      railIt(2, "激活", s2On ? "on" : "off") + '<em class="ar"></em>' +
      railIt(3, "领取", s3State) + '<em class="ar"></em>' +
      railIt(4, "复投", s4On ? "on" : "off") + '</div></div>';

    box.innerHTML = rail + '<div class="tbn-steps">' +
      step(1, "领排放", s1On ? "LP 池排放 · LFEO · 个人排放 · 社区动态排放" : "", s1, s1On ? "on" : "off", s1On ? "可领取" : "暂无可领") +
      step(2, "激活涡轮", s2On ? "付 DAI 激活 · 立即到手 + 锁 " + hrs + "h" : "", s2, s2On ? "on" : "off", s2On ? "可激活" : "待第 1 步") +
      step(3, "到点领取", s3State !== "off" ? "锁满 " + hrs + " 小时领回排放份额" : "", s3, s3State, s3State === "on" ? "可领取" : s3State === "wait" ? "锁仓中" : "暂无锁仓") +
      step(4, "复投或囤币", "投进官方算力，或留钱包囤币", s4, s4On ? "on" : "off", s4On ? "可操作" : "暂无可用", 1) +
      '</div><p class="muted nm-st tbn-st" id="tbn-st"></p>';

    var i5 = document.getElementById("tbn-dai"), i6 = document.getElementById("tbn-ail"), d2 = document.getElementById("tbn-dai2");
    if (d2) d2.ontoggle = function () { daiFold = d2.open; };
    if (i5) i5.oninput = function () { daiStr = i5.value; };
    if (i6) i6.oninput = function () { ailStr = i6.value; ailEdited = true; if (ailQ) { ailQ = null; draw(); var n6 = document.getElementById("tbn-ail"); if (n6) { n6.focus(); try { n6.setSelectionRange(n6.value.length, n6.value.length); } catch (e) {} } } };
    Array.prototype.forEach.call(box.querySelectorAll("[data-jump]"), function (jb) {
      jb.onclick = function () { var t = document.getElementById(jb.getAttribute("data-jump")); if (t) try { t.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {} };
    });
    wire();
  }
  /* 📍 提示显示在刚点的那个按钮正下方（站长 2026-12-03「复投错误提示不明显…在下方提示了，手机看不到」：原来所有提示都写在整页最底下那一行）。
     按钮重画后没了（比如领完了）：放在那一步卡片的小标题下面；都找不到才留在页面最底下。出错的那种加 tbn-bad（淡红底的框），不在屏幕里就滚过去 */
  var sayAt = null; // { act: 刚点的按钮的 data-act, step: 它在第几步（从 0 数，不在步骤里是 -1）}
  function say(t, bad) {
    var e = document.getElementById("tbn-st"); if (!e) return;
    try {
      var rt = document.getElementById("tbn"), bx = document.getElementById("tbn-box"), at = null, b0 = sayAt && rt && rt.querySelector('[data-act="' + sayAt.act + '"]');
      if (b0 && bx && bx.contains(b0)) at = b0.closest(".tbn-slot,.tbn-in") || b0;
      else if (sayAt && sayAt.step >= 0 && bx) { var sp = bx.querySelectorAll(".tbn-step")[sayAt.step]; at = sp && (sp.querySelector(".tbn-sub") || sp.querySelector(".tbn-h")); }
      if (at && at.nextSibling !== e) at.parentNode.insertBefore(e, at.nextSibling);
    } catch (x) {}
    e.textContent = t || ""; e.className = (bad ? "nm-bad tbn-bad" : "muted") + " nm-st tbn-st";
    // 出错、或者一步做完的结果（✅ / ⚠️ 开头）：不在屏幕里就滚过去。做完一步页面会重画、高度变了，结果那句话常被挤到屏幕外（2026-12-03 验收时看到）；「正在…」这种过程提示不滚，免得页面乱跳
    if (t && (bad || /^(✅|⚠️)/.test(t))) try { var r = e.getBoundingClientRect(), vh = window.innerHeight || 0; if (r.top < 70 || r.bottom > vh - 16) e.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (x) {}
  }
  function refresh() {
    var who = account;
    return load().then(function (st) { return fit(st).then(function (F) {
      if (who !== account) return; // 读的过程中换了账号：这份不要了
      st.fit = F; S = st; fresh = true; keep(st); if (A.isCurrent(pageId)) draw();
    }); });
  }
  // 换账号：让钱包弹出选账号的窗口；有的钱包 App 不支持，就提示去钱包里切，页面会自动跟着换
  function switchAcct() {
    var tip = function (t) { var e = document.getElementById("tbn-who-st"); if (e) e.textContent = t; };
    var eth = A.wallets && A.wallets.current && A.wallets.current();
    if (!eth) return conn();
    Promise.resolve().then(function () { return A.wallets.ask(eth, { method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] }); })
      .then(function () { return A.wallets.ask(eth, { method: "eth_requestAccounts" }); })
      .then(function (a) { if (a && a[0]) setAcct(String(a[0]).toLowerCase()); },
        function () { tip("这个钱包不能在网页里换账号：请到钱包 App 里切换账号，这一页会自动跟着换。"); });
  }
  function setAcct(a) {
    if (a === account) return;
    account = a || null; busy = false; daiStr = ""; ailStr = ""; ailQ = null; ailEdited = false; daiFold = false; fresh = false;
    S = account ? recall(account) : null;
    if (!A.isCurrent(pageId)) return;
    draw(); if (account) refresh().catch(function () {});
  }
  function conn() {
    var st = document.getElementById("tbn-cst");
    try { K().useMarket("ailgns"); } catch (e) {}
    K().connect().then(function (a) { account = String(a || K().account() || "").toLowerCase() || null; fresh = false; S = account ? recall(account) : null; draw(); if (account) return refresh(); }, function (e) { if (st) { st.textContent = K().niceError(e); st.className = "nm-bad nm-st"; } });
  }
  // 「用 AiLGNS 复投」的报价整理成页面要的样子；want = 客户要换多少币（确认时按它重排最新买单，见 otc.js sellFire）
  function mkQ(q, want) {
    var avg = q.dai * (10n ** 18n) / q.tok;
    return { p: q.p, dai: q.dai, tok: q.tok, n: q.n, want: want, short: q.tok < want * 99n / 100n, low: S.mkt > 0n && avg * 100n < S.mkt * LOW_SELL, full: false };
  }
  function act(kind, btn) {
    try { var st0 = btn && btn.closest ? btn.closest(".tbn-step") : null; sayAt = { act: kind, step: st0 ? Array.prototype.indexOf.call(st0.parentNode.children, st0) : -1 }; } catch (x) { sayAt = null; }
    if (kind === "reload") { S = null; fresh = false; draw(); refresh().catch(function () { S = null; say("没读出来，再点一次「刷新数据」。", true); }); return; }
    if (kind === "ailall") { ailStr = plain(S.ail, 6); if (BigInt(K().toWei(ailStr, 18)) > S.ail) ailStr = plain(S.ail - 10n ** 12n, 6); ailQ = null; draw(); return; }
    if (kind === "ailq") { // 用 AiLGNS 复投：先算能换多少 DAI、记多少算力，给客户看了再确认
      if (busy || !S) return; var want; try { want = BigInt(K().toWei(ailStr, 18)); } catch (e) { want = 0n; }
      if (want <= 0n) { say("先填用多少 AiLGNS。", true); return; }
      if (want > S.ail) { say("钱包里没有这么多 AiLGNS。", true); return; }
      busy = true; say("正在算能换多少 DAI…");
      K().sellQuote(want).then(function (q) {
        busy = false; try { K().useMarket("ailgns"); } catch (e) {}
        if (!q || !q.n || q.tok <= 0n) {
          /* 站长 2026-11-27「我的机器人一直在，怎么接不了」：填 0.001 AiLGNS 只值 0.88 DAI，本站每笔成交至少 1 DAI（otc.js MIN_DAI，免得把买单切成成交不了的零头），以前却说成「没有买单」 */
          if (q && q.bids > 0 && q.min > 0n && want < q.min) { var mn = (q.min + 10n ** 12n - 1n) / 10n ** 12n * 10n ** 12n; say("数量太少：每次至少要换够 1 DAI，现在大约 " + f(mn, 6) + " AiLGNS 起。", true); return; }
          say("OTC 现在没有能接的买单。可以先囤着，或者用 DAI 复投。", true); return;
        }
        var nq = mkQ(q, want);
        return capFull(q.dai).then(function (full) { nq.full = full; ailQ = nq; draw(); say(""); }); // 官方今天额度满了：按钮换成「先换成 DAI」，上面先说明
      }, function () { busy = false; say("没读到 OTC 的买单，再点一次。", true); });
      return;
    }
    if (kind === "daiall") { daiFold = true; daiStr = plain(S.dai - (S.dai > 2n * 10n ** 18n ? 2n * 10n ** 18n : 0n), 2); if (BigInt(K().toWei(daiStr, 18)) > S.dai) daiStr = "0"; draw(); say(S.dai > 2n * 10n ** 18n ? "留了 2 DAI 当手续费（Anubis 链的 Gas 用的就是 DAI）。" : ""); return; }
    if (busy || !S) return; busy = true;
    var mySeq = ++opSeq, myAcct = account, myPid = pageId;
    Array.prototype.forEach.call(document.querySelectorAll(".tbn-go"), function (b) { b.disabled = true; });
    var done = function (msg, checkFresh) {
      var waitMs = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
      var alive = function () { return mySeq === opSeq && myAcct === account && A.isCurrent(myPid); };
      return waitMs(500).then(function () { return refresh(); }).then(function () {
        if (!alive()) return;
        busy = false;
        say(msg);
        if (typeof checkFresh === "function" && S && !checkFresh(S)) {
          waitMs(1500).then(function () {
            if (!alive() || busy) return;
            return refresh().then(function () { if (alive() && !busy) say(msg); }, function () {});
          });
        }
      }, function () {
        if (alive()) { busy = false; Array.prototype.forEach.call(document.querySelectorAll(".tbn-go"), function (b) { b.disabled = false; }); say(msg); }
      });
    };
    var fail = function (e) { busy = false; Array.prototype.forEach.call(document.querySelectorAll(".tbn-go"), function (b) { b.disabled = false; }); say("没成功：" + K().niceError(e), true); };
    try { K().useMarket("ailgns"); } catch (e) {}
    say("正在连接钱包…");
    K().ready().then(function () {
      if (String(K().account() || "").toLowerCase() !== account) throw new Error("钱包换了账户，请刷新页面再来");
      if (kind === "claimdyn") {
        var d = S.dynC && typeof S.dynC.amt === "bigint" ? S.dynC : { amt: S.dyn, cum: "", proof: null };
        if (!(d.amt > 0n)) throw new Error("现在没有可领的社区动态排放");
        var prevDyn = d.amt;
        return K().send(VAULT, d.proof ? dynData(BigInt(d.cum), d.proof, d.amt) : DYN.plain + u(d.amt), say, "领取社区动态排放").then(function () {
          return done("✅ 社区动态排放领好了，接着做第二步。", function (ns) { var nd = ns.dynC && typeof ns.dynC.amt === "bigint" ? ns.dynC.amt : ns.dyn; return nd < prevDyn; });
        });
      }
      if (kind === "claimgauge") {
        var gs = Array.isArray(S.gRew) ? S.gRew.filter(function (g) { return g.amt >= AIL_DUST; }) : [];
        if (!gs.length) throw new Error("现在没有可领的 LP 池排放");
        var gSent = false, chain = Promise.resolve();
        gs.forEach(function (g, idx) {
          chain = chain.then(function () {
            var lbl = gs.length > 1 ? "领取第 " + (idx + 1) + "/" + gs.length + " 个池子（" + g.label + "）LP 排放到涡轮" : "领取 LP 池排放（" + g.label + "）到涡轮";
            return K().send(GAUGE, GAUGE_SEL.claim + u(g.pair), say, lbl).then(function () { gSent = true; });
          });
        });
        return chain.then(function () {
          return done(gs.length > 1 ? "✅ " + gs.length + " 个 LP 池排放已全部领进涡轮，接着做第二步。" : "✅ LP 池排放领好了，已进涡轮，接着做第二步。", function (ns) { return !(ns.gRew && ns.gRew.some(function (g) { return g.amt >= AIL_DUST; })); });
        }, function (e) { if (gSent) refresh().catch(function () {}); throw e; });
      }
      if (kind === "claimlfeo") {
        var ls = Array.isArray(S.lfeoRew) ? S.lfeoRew.filter(function (g) { return g.amt >= AIL_DUST; }) : [];
        if (!ls.length) throw new Error("现在没有可领的 LFEO 仓位奖励");
        var lfSent = false, lchain = Promise.resolve();
        ls.forEach(function (g, idx) {
          lchain = lchain.then(function () {
            var lbl = ls.length > 1 ? "领取第 " + (idx + 1) + "/" + ls.length + " 笔 LFEO 仓位 #" + String(g.id) + " 奖励" : "领取 LFEO 仓位 #" + String(g.id) + " 奖励到钱包";
            return K().send(LFEO, LFEO_SEL.claim + u(g.id), say, lbl).then(function () { lfSent = true; });
          });
        });
        return lchain.then(function () {
          return done("✅ LFEO 仓位奖励已全部领到钱包。", function (ns) { return !(ns.lfeoRew && ns.lfeoRew.some(function (g) { return g.amt >= AIL_DUST; })); });
        }, function (e) { if (lfSent) refresh().catch(function () {}); throw e; });
      }
      if (kind === "claimlp") return K().send(AIRDROP, CLAIM_LP, say, "领取 LP 空投到涡轮").then(function () { return done("✅ LP 空投领好了，接着做第二步。", function (ns) { return ns.lp < AIL_DUST; }); });
      if (kind === "claim") {
        // 发起前即时重读一次链上最新个人排放；若链上已无余额绝不回退旧值发无效交易
        return Promise.all([read(VAULT, SEL.pendingOf + u(account)), read(VAULT, SEL.usable + u(account))]).then(function (rr) {
          var p0 = big(rr[0]), u0 = big(rr[1]), freshStat = p0 > u0 ? p0 - u0 : 0n;
          if (freshStat < AIL_DUST) {
            refresh().catch(function () {});
            throw new Error("现在没有可领的个人排放");
          }
          return K().send(VAULT, SEL.claimStatic + u(freshStat), say, "领取排放").then(function () { return done("✅ 排放领好了，接着做第二步。", function (ns) { return ns.stat < AIL_DUST; }); });
        });
      }
      if (kind === "unlock") {
        var now = Math.floor(Date.now() / 1000), ids = S.locks.filter(function (l) { return l.at <= now; }).map(function (l) { return l.id; });
        if (!ids.length) throw new Error("还没有解锁的");
        var chunks = [];
        for (var ui = 0; ui < ids.length; ui += UNLOCK_BATCH) chunks.push(ids.slice(ui, ui + UNLOCK_BATCH));
        var uSent = false, uChain = Promise.resolve();
        chunks.forEach(function (partIds, idx) {
          uChain = uChain.then(function () {
            var lbl = chunks.length > 1 ? "领取第 " + (idx + 1) + "/" + chunks.length + " 批已解锁的 AiLGNS" : "领取已解锁的 AiLGNS";
            return K().send(TURBINE, SEL.claimUnlocked + u(32) + u(partIds.length) + partIds.map(u).join(""), say, lbl).then(function () { uSent = true; });
          });
        });
        return uChain.then(function () {
          var idSet = {}; ids.forEach(function (x) { idSet[String(x)] = 1; });
          return done("✅ 已经全部领到钱包了。", function (ns) { return !(ns.locks && ns.locks.some(function (l) { return idSet[String(l.id)]; })); });
        }, function (e) { if (uSent) refresh().catch(function () {}); throw e; });
      }
      /* 两个按钮分开（2026-12-03 复查后改）：
         「确认复投」(ailgo) = ① 按 OTC 现成买单换成 DAI ② 换到的 DAI 投进算力（留一点 DAI 付 Gas）；
         「先换成 DAI」(ailswap，官方额度满了才出现) = 只做 ①，换完就结束——哪怕换完那一刻官方额度又放出来了，也不再弹授权、不弹「投入算力」，
         因为页面上对客户说的是「只会先换成 DAI 放在你钱包里」。想投的自己再点「直接用钱包里的 DAI 复投」 */
      if (kind === "ailgo" || kind === "ailswap") {
        if (!ailQ || ailQ.low) throw new Error("先点「算一下能投多少」");
        var plan = ailQ.p, want0 = ailQ.want, dai0 = ailQ.dai, minD = S.minDai || 0n, only = kind === "ailswap";
        /* 2026-12-03 站长「做第 1 步」：做市机器人换单勤，报价时的买单到点确认时多半已经撤换。带上 want0，otc.js 会在发之前按最新买单重排、单没了自动重来（最多 2 次）；
           到手 DAI 比报价少 0.5% 以上就不发（e.requote）：这里按最新买单重新报价，把新数字摆出来，客户看清楚再点一次 */
        return K().sellFire(plan, say, only ? "把 AiLGNS 换成 DAI" : "把 AiLGNS 换成 DAI（复投用）", want0).then(null, function (e) {
          if (!e || !e.requote) throw e;
          return K().sellQuote(want0).then(function (q) {
            try { K().useMarket("ailgns"); } catch (x) {}
            if (!q || !q.n || q.tok <= 0n) { ailQ = null; draw(); throw e; } // 现在没有买单：旧报价作废，客户重新算
            var nq = mkQ(q, want0);
            return capFull(q.dai).then(function (full) {
              nq.full = full; ailQ = nq; busy = false; draw();
              sayAt = { act: nq.full ? "ailswap" : "ailgo", step: sayAt ? sayAt.step : -1 };
              say("买单的价格刚变了，这一笔没有发，你的币没有动。已按最新的重新算好：现在能换到 " + fd(q.dai) + " DAI（刚才是 " + fd(dai0) + " DAI）。看清楚再点一次。", true);
              return null; // 没成交：下面那段「换完以后」不走
            });
          }, function () { ailQ = null; draw(); throw e; });
        }).then(function (r) {
          if (!r) return;
          ailQ = null; ailStr = ""; ailEdited = false;
          if (only) return done("✅ 已换到 " + fd(r.got) + " DAI，在你钱包里，这次没有投进算力。每天 00:00 / 12:00 放新额度，可去「抢算力」专页提前授权并加速抢入。");
          return bal(DAI, account).then(function (have) {
            var inv = r.got; if (have - inv < GAS_KEEP) inv = have > GAS_KEEP ? have - GAS_KEEP : 0n;
            if (inv <= 0n || (minD > 0n && inv < minD)) return done("✅ 已换到 " + fd(r.got) + " DAI，在你钱包里。" + (minD > 0n ? "不够官方每次最少 " + f(minD, 2) + " DAI，" : "") + "这次没投进算力。");
            return capFull(inv).then(function (full) { // 换完再看一眼官方额度：满了就不发授权了，DAI 留在钱包里（站长 2026-12-03「满了也换币」）
              if (full) return "full";
              return K().allowance(DAI, account, LEDGER);
            }).then(function (al) {
              if (al === "full") { var fe = new Error("CAP_FULL"); fe.capFull = true; throw fe; }
              if (al >= inv) return;
              return K().send(DAI, SEL.approve + u(LEDGER) + u(inv), say, "授权这一次要投的 DAI（" + fd(inv) + " DAI）");
            }).then(function () { return K().send(LEDGER, SEL.participate + u(inv), say, "DAI 投入算力"); })
              .then(function () { return done("✅ 用 " + f(r.paid, 6) + " AiLGNS 换到 " + fd(r.got) + " DAI，已投入算力 " + fd(inv) + " DAI。"); },
                function (e) {
                  if (e && e.capFull) return done("✅ 已换到 " + fd(r.got) + " DAI，在你钱包里。本场官方复投总额度已抢满，这次没投进算力；下一场 00:00 / 12:00 可去「抢算力」专页提前授权加速抢入。");
                  return done("⚠️ AiLGNS 已经换成 " + fd(r.got) + " DAI，在你钱包里；投入算力这一步没成功：" + K().niceError(e) + " 这些 DAI 之后可以展开「直接用钱包里的 DAI 复投」再投。");
                });
          });
        });
      }
      if (kind === "invest") {
        var amt; try { amt = BigInt(K().toWei(daiStr, 18)); } catch (e) { amt = 0n; }
        if (amt <= 0n) throw new Error("先填要投多少 DAI");
        if (amt > S.dai) throw new Error("钱包里没有这么多 DAI");
        if (S.minDai > 0n && amt < S.minDai) throw new Error("官方要求每次最少 " + f(S.minDai, 2) + " DAI");
        return capFull(amt).then(function (full) { // 额度满了：授权那一笔也不用发了
          if (full) throw new Error(CAP_TXT);
          return K().allowance(DAI, account, LEDGER);
        }).then(function (al) {
          if (al >= amt) return;
          return K().send(DAI, SEL.approve + u(LEDGER) + u(amt), say, "授权这一次要投的 DAI（" + fd(amt) + " DAI）");
        }).then(function () { return K().send(LEDGER, SEL.participate + u(amt), say, "DAI 投入算力"); })
          .then(function () { daiStr = ""; mem("dai", "0"); return done("✅ " + fd(amt) + " DAI 已投入算力。"); });
      }
      if (kind === "activate") {
        // 点的那一刻重新要一次报价（市价会动），按最新的算最多付多少
        return load().then(function (st) { return fit(st).then(function (F) {
          if (!F) throw new Error("DAI 不够，或者没读到官方报价");
          var prevWait = st.wait;
          return K().allowance(DAI, account, TURBINE).then(function (al) {
            if (al >= F.max) return;
            return K().send(DAI, SEL.approve + u(TURBINE) + u(F.max), say, "授权这一次要付的 DAI（" + fd(F.max) + " DAI）");
          }).then(function () {
            var dl = Math.floor(Date.now() / 1000) + DEADLINE;
            return K().send(TURBINE, SEL.activate + u(F.amt) + u(F.max) + u(dl), say, "激活涡轮");
          }).then(function () {
            return done("✅ 激活好了：买到的 AiLGNS 已经进钱包，另一份到时间后回来做第三步。", function (ns) { return ns.wait < prevWait; });
          });
        }); });
      }
    }).catch(fail);
  }

  A.pages.turbine = function (id) {
    pageId = id; clearInterval(tick); S = null; busy = false; daiStr = ""; ailStr = ""; ailQ = null; ailEdited = false; daiFold = false; fresh = false;
    try { K().useMarket("ailgns"); } catch (e) {}
    account = String((K() && K().account && K().account()) || "").toLowerCase() || null;
    var known = !!account, guess = "";
    if (!account) { try { guess = localStorage.getItem("tbn:last") || ""; } catch (e) {} if (/^0x[0-9a-f]{40}$/.test(guess)) account = guess; } // 钱包还没回话：先按上次的账号画
    if (account) S = recall(account);
    if (!hooked) { hooked = true; try { A.wallets.onAccounts(function (a) { if (location.hash.indexOf("#/turbine") === 0) setAcct(a && a[0] ? String(a[0]).toLowerCase() : null); }); } catch (e) {} }
    A.app.innerHTML = '<div class="u2d tbn" id="tbn">' +
      '<header class="u2d-hd u2d-hero tbn-top"><div class="u2d-htop"><div class="u2d-hleft">' +
      '<span class="u2d-hico"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg></span>' +
      '<div><h2>涡轮助手</h2><p class="u2d-hsub">领排放 → 激活 → 领取 → 复投</p></div></div>' +
      '<span class="u2d-live"><i></i><em>官方合约直连</em></span></div>' +
      '<div id="tbn-deck"></div></header>' +
      '<div class="tbn-body">' +
      '<a class="tbn-pwr-banner" href="#/power"><span class="tbn-pwr-ico">⚡</span><span class="tbn-pwr-txt"><b>抢算力 · 倒计时加速<em>热门</em></b><small>每天 00:00 / 12:00 放额度 · 提前授权 + 高 Gas 极速抢入</small></span><span class="tbn-pwr-go">去抢 →</span></a>' +
      '<a class="tbn-pwr-banner tbn-earn-banner" href="#/earn"><span class="tbn-pwr-ico tbn-earn-ico">💧</span><span class="tbn-pwr-txt"><b>流动性助手 · 单币一键挖矿<em>300%年化</em></b><small>手里只有 DAI / AiLGNS / LGNS 也能自动配平加 LP · 质押 · 0 税拆池</small></span><span class="tbn-pwr-go tbn-earn-go">去参与 →</span></a>' +
      '<div id="tbn-box"></div>' +
      '<section class="u2d-card u2d-faq"><details><summary><span class="u2d-fqh"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>合约与规则说明</span></summary>' +
      '<p class="note">① 全程直连官方合约，本站 0 手续费、不经手资金；DAI 授权仅按当次数量批准。</p>' +
      '<p class="note">② 手续费、锁仓时长、LP 每日凌晨记账及每日复投总额度均以官方规则为准。</p>' +
      '<p class="note">③ 本页仅简化操作流程，不构成投资建议，请自行判断是否激活或复投。</p>' +
      '</details></section></div></div>';
    draw();
    var failed = function () { if (S) return; var b = document.getElementById("tbn-box"); if (b && A.isCurrent(id)) b.innerHTML = '<section class="u2d-card"><p class="nm-bad">没读出来。</p><button type="button" class="ghost tbn-go tbn-ghost" id="tbn-again">再读一次</button></section>'; var g = document.getElementById("tbn-again"); if (g) g.onclick = function () { S = null; draw(); refresh().catch(function () {}); }; };
    if (account) refresh().catch(failed); // 数据是公开的链上数据，不用等钱包回话就能先读
    if (!known) Promise.resolve().then(function () { return K().silentAccount(); }).then(function () {
      if (!A.isCurrent(id)) return;
      var real = String(K().account() || "").toLowerCase() || null;
      if (real) { if (real !== account) setAcct(real); return; }
      // 钱包没授权过本站：页面里有钱包（钱包 App 的浏览器 / 装了插件）就自动发起连接，不用客户再点一下；连不上就留着「连接钱包」按钮
      if (guess) { account = null; S = null; draw(); }
      if (window.ethereum) K().connect().then(function (a) { if (A.isCurrent(id)) setAcct(String(a || K().account() || "").toLowerCase() || null); }, function () {});
    }, function () {});
    tick = setInterval(function () { // 倒计时每分钟走一下；到点了重画，让「领取」按钮出来
      if (!A.isCurrent(id)) { clearInterval(tick); return; }
      if (!S || busy) return; var now = Math.floor(Date.now() / 1000), due = false;
      Array.prototype.forEach.call(document.querySelectorAll(".tbn-left"), function (e) { var at = Number(e.getAttribute("data-at")); if (at <= now) due = true; else e.textContent = T("还要") + " " + left(at - now); });
      if (due) draw();
    }, 30000);
  };
})();
