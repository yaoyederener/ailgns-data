// 🐲 创世十二生肖 · 灵曜守护神视频 NFT 空投与 8.8% 独立交易市场（世界级 3 版本对比隐藏预览台 #/zodiac-preview）
// 严格站长口令门禁（FEEDBACK_KEY / BACKUP_KEY），前端全站零公开入口，仅限站长选版验收。
(function () {
"use strict";
var A = window.AIL, D = document;
var esc = A.esc || function (s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
};
var gid = function (id) { return D.getElementById(id); };
var qsa = function (sel, root) { return [].slice.call((root || A.app).querySelectorAll(sel)); };
var hit = function (e, sel) { return e && e.target && e.target.closest ? e.target.closest(sel) : null; };
var lc = function (s) { return String(s == null ? "" : s).trim().toLowerCase(); };
var isAddr = function (s) { return /^0x[0-9a-f]{40}$/.test(lc(s)); };
var sAddr = function (a) { a = String(a || ""); return a.length === 42 ? (a.slice(0, 6) + "…" + a.slice(-4)) : a; };
var fm = function (v, d) {
  var n = Number(v);
  return isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: d == null ? 2 : d }) : "—";
};
var tm = function (t) {
  if (!t) return "—";
  var x = new Date(Number(t) + 8 * 3600e3);
  return (x.getUTCMonth() + 1) + "/" + x.getUTCDate() + " " + String(x.getUTCHours()).padStart(2, "0") + ":" + String(x.getUTCMinutes()).padStart(2, "0");
};
var ownerKey = function () { try { return localStorage.getItem("fbKey") || localStorage.getItem("ptnKey") || ""; } catch (e) { return ""; } };
var saveOwnerKey = function (v) { try { if (v) { localStorage.setItem("fbKey", v); localStorage.setItem("ptnKey", v); } else { localStorage.removeItem("fbKey"); localStorage.removeItem("ptnKey"); } } catch (e) {} };
var mkReqId = function () { return "rq_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10); };
var isTouch = function () { try { return window.matchMedia && (window.matchMedia("(pointer: coarse)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } };
var copyText = function (txt) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt);
  } catch (e) {}
  try {
    var ta = D.createElement("textarea"); ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
    D.body.appendChild(ta); ta.select(); D.execCommand("copy"); ta.remove();
  } catch (e) {}
};

var VERSIONS = [
  { key: "a", short: "A · 帝金玄曜", title: "帝金玄曜 · 苏富比黑金典藏馆", desc: "黑曜石展柜 · 24K 金丝铭框 · 4:6 剧场构图 · 3 列大画幅拍品" },
  { key: "b", short: "B · 天青瓷境", title: "天青瓷境 · 顶奢白瓷玉雕画廊", desc: "象牙紫白瓷玉 · 香槟金细边 · 居中雕塑主视觉 · 4 列悬浮画廊" },
  { key: "c", short: "C · 星轨空间", title: "星轨空间 · 空间玻璃专业交易台", desc: "浅紫磨砂空间玻璃 · 旋转全息星盘 · 5 列稀有度盘口 · 批量扫货" }
];
var DEFAULT_ARTS = [
  { key: "crystal", name: "星穹琉璃（定版）", desc: "全套 12 生肖 + 守护神 · 钻石切面光学水晶 × 五行光脉 × 星轨仪", overrides: {} },
  { key: "jade", name: "御窑玄玉", desc: "翡翠玄玉 × 24K 鎏金星轮（12 生肖全套对照）", overrides: { dragon: "media/zodiac/img/dragon.jpg", horse: "media/zodiac/img/horse.jpg", tiger: "media/zodiac/img/tiger.jpg", monkey: "media/zodiac/img/monkey.jpg", rooster: "media/zodiac/img/rooster.jpg", snake: "media/zodiac/img/snake.jpg", rat: "media/zodiac/img/rat.jpg", ox: "media/zodiac/img/ox.jpg", rabbit: "media/zodiac/img/rabbit.jpg", goat: "media/zodiac/img/goat.jpg", dog: "media/zodiac/img/dog.jpg", pig: "media/zodiac/img/pig.jpg", patronus_dragon: "media/zodiac/img/patronus_dragon.jpg", patronus_horse: "media/zodiac/img/patronus_horse.jpg" } },
  { key: "dunhuang", name: "敦煌珐琅", desc: "青金石 × 掐丝珐琅金线 × 飞天仙绸", overrides: { dragon: "media/zodiac/img/dh_dragon.jpg", horse: "media/zodiac/img/dh_horse.jpg", tiger: "media/zodiac/img/dh_tiger.jpg", patronus_dragon: "media/zodiac/img/dh_patronus_dragon.jpg" } }
];

var SYNERGY_HIGH = {
  "帝金:火象": 1, "帝金:风象": 1, "阳火:火象": 1, "阳火:风象": 1, "雷木:火象": 1, "雷木:风象": 1,
  "锐金:土象": 1, "霞金:火象": 1, "幽火:水象": 1, "玄水:水象": 1, "厚土:土象": 1, "月木:水象": 1,
  "润土:土象": 1, "星土:风象": 1, "福水:水象": 1
};

function readHashParam(name) {
  try {
    var h = String(location.hash || "");
    var qi = h.indexOf("?");
    if (qi < 0) return "";
    var p = new URLSearchParams(h.slice(qi + 1));
    return lc(p.get(name) || "");
  } catch (e) { return ""; }
}

function initialVer() {
  var q = readHashParam("ver");
  if (q === "a" || q === "b" || q === "c") return q;
  try { var s = lc(localStorage.getItem("zdVer") || ""); if (s === "a" || s === "b" || s === "c") return s; } catch (e) {}
  return "c"; // Astra 验收推荐默认 C · 星轨空间（同时可一键切换 A 帝金玄曜 / B 天青瓷境）
}

function initialArt() {
  var q = readHashParam("art");
  if (q === "jade" || q === "dunhuang" || q === "crystal") return q;
  try { var s = lc(localStorage.getItem("zdArt") || ""); if (s === "jade" || s === "dunhuang" || s === "crystal") return s; } catch (e) {}
  return "crystal";
}

function apiReq(method, path, body) {
  var opts = { method: method, cache: "no-store", headers: { "x-key": ownerKey() } };
  if (body != null) { opts.headers["content-type"] = "application/json"; opts.body = JSON.stringify(body); }
  return fetch("/api/zodiac" + (path || ""), opts).then(function (r) {
    return r.json().catch(function () { return { error: "服务响应异常（HTTP " + r.status + "）" }; }).then(function (j) {
      return { status: r.status, ok: r.ok, data: j || {} };
    });
  });
}

function previewRenameCheck(raw) {
  var s = String(raw == null ? "" : raw).trim().toLowerCase().replace(/\.ailgns$/i, "");
  if (!s) return { ok: false, empty: true, msg: "普通名免费 · 2字中文 50 DAI · 4/3/2位英文 160/640/2,000 DAI" };
  if (s.charAt(0) === "-" || s.charAt(s.length - 1) === "-") return { ok: false, msg: "不能以连字符开头或结尾" };
  var len = 0, cn = false;
  for (var i = 0; i < s.length; i++) {
    var cp = s.charCodeAt(i);
    if ((cp >= 97 && cp <= 122) || (cp >= 48 && cp <= 57) || cp === 45) {
      // ok
    } else if (cp >= 0x4e00 && cp <= 0x9fff) {
      cn = true;
    } else {
      return { ok: false, msg: "仅支持小写字母、数字、连字符和常用汉字" };
    }
    len++;
    if (len > 32) return { ok: false, msg: "名称最多 32 个字符" };
  }
  if (len < 2) return { ok: false, msg: cn ? "中文新名称至少 2 个汉字" : "英文新名称至少 2 位字符" };
  var fee = 0, tier = "普通创世名 · 凭改名卡免费（免 5 DAI）", cls = "free";
  if (cn) {
    if (len === 2) { fee = 50; tier = "2 字中文稀有短名 · 按域名规则付费 50 DAI"; cls = "rare"; }
  } else {
    if (len === 2) { fee = 2000; tier = "2 位英文超级稀有短名 · 须付费 2,000 DAI"; cls = "super"; }
    else if (len === 3) { fee = 640; tier = "3 位英文稀有短名 · 按域名规则付费 640 DAI"; cls = "rare"; }
    else if (len === 4) { fee = 160; tier = "4 位英文稀有短名 · 按域名规则付费 160 DAI"; cls = "rare"; }
  }
  return { ok: true, label: s, full: s + ".ailgns", len: len, cn: cn, fee: fee, tier: tier, cls: cls };
}

function calcFee(price) {
  var s = typeof price === "number" ? (isFinite(price) ? String(price) : "") : String(price == null ? "" : price).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return { ok: false, price: 0, fee: 0, total: 0 };
  var parts = s.split("."), cents = Number(parts[0]) * 100 + Number((parts[1] || "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 10000000000) return { ok: false, price: 0, fee: 0, total: 0 };
  var feeUnits = cents * 88, totalUnits = cents * 1088;
  return { ok: true, price: cents / 100, fee: feeUnits / 100000, total: totalUnits / 100000 };
}

function astrolabeSvg(color, sym, cls) {
  var c = /^#[0-9a-fA-F]{3,8}$/.test(String(color || "")) ? color : "#ACE2FF";
  return '<svg class="' + (cls || "zd-astro") + '" viewBox="0 0 240 240" aria-hidden="true">' +
    '<circle cx="120" cy="120" r="108" fill="none" stroke="' + c + '" stroke-width="0.9" stroke-dasharray="3 7" opacity="0.65"/>' +
    '<circle cx="120" cy="120" r="84" fill="none" stroke="' + c + '" stroke-width="0.7" opacity="0.45"/>' +
    '<polygon points="120,18 208,170 32,170" fill="none" stroke="' + c + '" stroke-width="0.7" opacity="0.35"/>' +
    '<polygon points="120,222 208,70 32,70" fill="none" stroke="#F1FBFF" stroke-width="0.6" opacity="0.3"/>' +
    '<circle cx="120" cy="18" r="2.6" fill="#F1FBFF"/><circle cx="208" cy="170" r="2.2" fill="' + c + '"/>' +
    '<circle cx="32" cy="170" r="2.2" fill="' + c + '"/><circle cx="120" cy="222" r="2.6" fill="#F1FBFF"/>' +
    (sym ? '<text x="120" y="42" text-anchor="middle" fill="#F1FBFF" font-size="16" opacity="0.88">' + esc(sym) + "</text>" : "") +
    "</svg>";
}

function renderLogin(rid, msg) {
  A.app.innerHTML = '<section class="zd-login tea-card" data-nolang="1">' +
    '<div class="zd-lock-badge">内部隐藏预览通道 · 对外零入口</div>' +
    '<h2>创世十二生肖 · 灵曜守护神</h2>' +
    '<p class="muted">本功能尚未上线，支持一键对比 3 套世界级页面版本与 3 大艺术流派，请输入站长口令进入验收。</p>' +
    (msg ? '<p class="nm-bad">' + esc(msg) + "</p>" : "") +
    '<input id="zd-k" type="password" placeholder="输入站长口令" autocomplete="current-password">' +
    '<div class="zd-login-acts"><button type="button" class="tea-cta zd-cta" id="zd-go">进入隐藏预览台</button><a class="ghost" href="#/otc">返回首页</a></div>' +
    "</section>";
  var go = gid("zd-go"), inp = gid("zd-k");
  if (go && inp) {
    go.onclick = function () { var v = inp.value.trim(); if (!v) return; saveOwnerKey(v); loadPage(rid); };
    inp.onkeydown = function (e) { if (e.key === "Enter") go.click(); };
  }
}

function loadPage(rid) {
  if (!ownerKey()) return renderLogin(rid);
  A.app.innerHTML = '<section class="card" data-nolang="1" style="padding:26px"><p class="muted">正在加载创世生肖守护神多版本隐藏预览台…</p></section>';
  apiReq("GET", "").then(function (res) {
    if (!A.isCurrent(rid)) return;
    if (res.status === 403) { saveOwnerKey(""); return renderLogin(rid, (res.data && res.data.error) || "站长口令不对"); }
    if (!res.ok || !res.data || !res.data.ok) {
      A.app.innerHTML = '<section class="card" data-nolang="1"><p class="nm-bad">' + esc((res.data && res.data.error) || "加载失败") + '</p><button type="button" class="ghost" id="zd-rt">重试</button></section>';
      var rt = gid("zd-rt"); if (rt) rt.onclick = function () { loadPage(rid); };
      return;
    }
    mount(rid, res.data);
  }, function (e) {
    if (!A.isCurrent(rid)) return;
    A.app.innerHTML = '<section class="card" data-nolang="1"><p class="nm-bad">网络读取失败：' + esc((e && e.message) || e) + '</p><button type="button" class="ghost" id="zd-rt">重试</button></section>';
    var rt = gid("zd-rt"); if (rt) rt.onclick = function () { loadPage(rid); };
  });
}

function mount(rid, init) {
  var ZLIST = init.zodiacs || [], SLIST = init.signs || [], CFG = init.config || {};
  var ARTS = (init.artStyles && init.artStyles.length) ? init.artStyles : DEFAULT_ARTS;
  var ZMAP = {}, SMAP = {}, AMAP = {};
  ZLIST.forEach(function (z) { ZMAP[z.key] = z; });
  SLIST.forEach(function (s) { SMAP[s.key] = s; });
  ARTS.forEach(function (a) { AMAP[a.key] = a; });

  function buildLocalPatronus(zk, sk) {
    var z = ZMAP[zk], s = SMAP[sk];
    if (!z || !s) return null;
    var res = !!SYNERGY_HIGH[z.element + ":" + s.el];
    var shortTitle = z.title.indexOf("·") >= 0 ? z.title.split("·")[1].trim() : z.title;
    return {
      guardianTitle: s.star + "·" + shortTitle + "守护神",
      badgeText: z.branch + z.name + " × " + s.sym + s.name,
      resonanceLabel: res ? "极曜共鸣 · 银蓝全盛体" : "星轨灵契 · 银雾守护体",
      spell: "Expecto Patronum · " + s.name + "星轨召唤",
      motto: s.motto,
      elementPair: z.element + " × " + s.el,
      auraColor: s.color,
      hasDedicatedArt: z.key === "dragon" || z.key === "horse",
      img: z.patronusImg,
      vid: z.patronusVid
    };
  }

  var st = {
    ver: initialVer(),      // a | b | c
    art: initialArt(),      // jade | dunhuang | crystal
    gen: init.gen || "",
    tab: "airdrop",         // airdrop | awaken | market
    heroZodiac: "dragon",   // dragon | horse | tiger
    heroPatronus: false,
    heroMorphing: false,
    walletInput: (init.demoWallets && init.demoWallets[0] && init.demoWallets[0].addr) || "",
    connectedWallet: "",
    checking: false,
    eligSeq: 0,
    elig: null,
    eligErr: "",
    claiming: false,
    pendingClaimKey: "",
    pendingClaimReqId: "",
    pendingSweepKey: "",
    pendingSweepReqId: "",
    pendingResetReqId: "",
    cards: (init.state && init.state.cards) || [],
    renames: (init.state && init.state.renames) || {},
    listings: (init.state && init.state.listings) || [],
    trades: (init.state && init.state.trades) || [],
    stats: (init.state && init.state.stats) || { totalClaimed: 248, totalVolumeDai: 1300, totalFeeDai: 114.4, floorDai: 145 },
    selCardId: 0,
    selSign: "leo",
    signBurst: false,
    awakening: false,
    justAwakenedId: 0,
    renameGenNo: 0,
    renameInput: "",
    renaming: false,
    fZodiac: "all",
    fSign: "all",
    fStatus: "all",
    fRarity: "all",        // C 版快速稀有度筛选：all | SSR | SR | R
    fSort: "price_asc",
    mobFilterOpen: false,
    sweepIds: {},          // C 版批量扫货勾选项
    sweeping: false,
    audioPref: (function () { try { return sessionStorage.getItem("zdAudioPref") !== "0"; } catch (e) { return true; } })(), // 默认自动开启生肖原声（手动静音跨重进保持记忆）
    soundToken: 0,
    soundOwner: null,
    toast: "",
    errMsg: ""
  };

  var vidObs = null;
  var audioUnlockArmed = false;
  function saveAudioPref(on) {
    st.audioPref = !!on;
    try { sessionStorage.setItem("zdAudioPref", st.audioPref ? "1" : "0"); } catch (e) {}
  }
  function showToast(msg) {
    st.toast = msg || ""; st.errMsg = ""; paint();
    if (msg) setTimeout(function () { if (st.toast === msg && A.isCurrent(rid)) { st.toast = ""; paint(); } }, 3600);
  }
  function showErr(msg) { st.errMsg = msg || ""; paint(); }

  function pickDefaultCard() {
    if (st.selCardId && st.cards.some(function (c) { return c.cardId === st.selCardId; })) return;
    st.selCardId = st.cards.length ? st.cards[0].cardId : 0;
  }

  function resolvePoster(zKey, isPatronus) {
    var z = ZMAP[zKey] || ZLIST[0];
    var art = AMAP[st.art] || ARTS[0];
    var ov = (art && art.overrides) || {};
    if (isPatronus) {
      if (z.key === "dragon" && ov.patronus_dragon) return { src: ov.patronus_dragon, ded: true };
      if (z.key === "horse" && ov.patronus_horse) return { src: ov.patronus_horse, ded: true };
      if (z.key === "dragon" || z.key === "horse") return { src: z.patronusImg, ded: true };
      return { src: ov[z.key] || z.img, ded: false };
    }
    return { src: ov[z.key] || z.img, ded: true };
  }

  // 纯净高级媒体容器：去除重复 VIDEO NFT 角标与遮挡主体的重度叠加层
  function mediaBlock(zKey, isPatronus, signKey, opts) {
    var o = opts || {}, z = ZMAP[zKey] || ZLIST[0], s = signKey ? SMAP[signKey] : null;
    var rp = resolvePoster(zKey, isPatronus);
    var vSrc = st.art === "crystal" ? ((isPatronus && rp.ded) ? z.patronusVid : z.vid) : "";
    var patFilter = isPatronus && !rp.ded;
    var sndLabel = isPatronus ? "守护神星穹共鸣" : (z.soundLabel || (z.name + "生肖原声"));
    var fullSnd = !!(o.large || o.showMotionTag);
    var cls = "zd-media" + (isPatronus ? " is-pat" : "") + (patFilter ? " pat-fx" : "") + (o.large ? " lg" : "") + (o.morphing ? " morphing" : "");
    return '<div class="' + cls + '" data-tilt="1">' +
      '<img class="zd-poster" src="' + esc(rp.src) + '" alt="' + esc(z.title) + '" loading="' + (o.eager ? "eager" : "lazy") + '">' +
      (vSrc ? ('<video class="zd-vid" data-src="' + esc(vSrc) + '" poster="' + esc(rp.src) + '" muted loop playsinline preload="none"' + (o.autoplay ? " autoplay" : "") + '></video>') : "") +
      (isPatronus ? '<div class="zd-pat-rim"></div>' : '<div class="zd-sheen"></div>') +
      (o.astrolabe ? astrolabeSvg(s ? s.color : "#ACE2FF", s ? s.sym : "", "zd-astro" + (o.burst ? " burst" : "")) : "") +
      '<div class="zd-holo"></div>' +
      (vSrc ? ('<button type="button" class="zd-snd-btn' + (fullSnd ? " full" : "") + '" data-snd-lbl="' + esc(sndLabel) + '" aria-pressed="false" aria-label="切换生肖原声" title="点击开启/关闭生肖原声"><span class="zd-snd-ic">🔇</span>' + (fullSnd ? ('<span class="zd-snd-txt">开启原声</span>') : "") + '</button>') : "") +
      (o.showMotionTag ? ('<div class="zd-live-chip"><i></i><span>' + (vSrc ? "1080P 有声视频 NFT" : "3D 视差动态预览") + '</span></div>') : "") +
      '</div>';
  }

  function checkEligibility(addr) {
    var a = lc(addr || st.walletInput);
    if (!isAddr(a)) { st.elig = null; st.eligErr = "请输入有效的 0x 钱包地址"; paint(); return; }
    var seq = ++st.eligSeq;
    st.walletInput = a; st.checking = true; st.elig = null; st.eligErr = ""; paint();
    apiReq("GET", "?action=check&a=" + encodeURIComponent(a)).then(function (res) {
      if (!A.isCurrent(rid) || seq !== st.eligSeq) return;
      st.checking = false;
      if (!res.ok || !res.data || !res.data.ok) { st.elig = null; st.eligErr = (res.data && res.data.error) || "查询失败"; paint(); return; }
      st.elig = res.data;
      if (st.elig.genesis && st.elig.genesis.length && !st.renameGenNo) st.renameGenNo = st.elig.genesis[0].no;
      paint();
    }, function (e) { if (A.isCurrent(rid) && seq === st.eligSeq) { st.checking = false; st.elig = null; st.eligErr = "网络异常：" + ((e && e.message) || e); paint(); } });
  }

  function doClaim(genesisIds) {
    if (st.claiming || !st.elig || !st.elig.addr || lc(st.elig.addr) !== lc(st.walletInput)) return showErr("请先核验当前输入钱包的创世资格后再领盲盒");
    var batch = (Array.isArray(genesisIds) && genesisIds.length)
      ? genesisIds.slice(0, 20)
      : (st.elig.genesis || []).filter(function (g) { return !g.claimed; }).map(function (g) { return g.id; }).slice(0, 20);
    if (!batch.length) return showErr("当前没有可领取的未领创世域名");
    var bKey = st.gen + ":" + st.elig.addr + ":" + batch.slice().sort().join(",");
    if (st.pendingClaimKey !== bKey || !st.pendingClaimReqId) {
      st.pendingClaimKey = bKey;
      st.pendingClaimReqId = mkReqId();
    }
    st.claiming = true; st.errMsg = ""; paint();
    apiReq("POST", "", { action: "claim", gen: st.gen, reqId: st.pendingClaimReqId, wallet: st.elig.addr, genesisIds: batch }).then(function (res) {
      if (!A.isCurrent(rid)) return;
      st.claiming = false;
      if (res.status === 409) { st.pendingClaimKey = ""; st.pendingClaimReqId = ""; showErr((res.data && res.data.error) || "状态已更新，正在刷新"); return loadPage(rid); }
      if (!res.ok || !res.data || !res.data.ok) { st.pendingClaimKey = ""; st.pendingClaimReqId = ""; return showErr((res.data && res.data.error) || "开启盲盒失败"); }
      st.pendingClaimKey = ""; st.pendingClaimReqId = "";
      if (res.data.gen) st.gen = res.data.gen;
      st.cards = res.data.cards || st.cards;
      if (res.data.stats) st.stats = Object.assign({}, st.stats, res.data.stats);
      var minted = res.data.minted || [];
      if (minted.length) st.selCardId = minted[0].cardId;
      showToast("已开启 " + minted.length + " 枚创世生肖视频盲盒");
      checkEligibility(st.elig.addr);
      if (minted.length) openRevealModal(minted);
    }, function (e) { if (A.isCurrent(rid)) { st.claiming = false; showErr("网络异常（已保留幂等单号，可安全重试）：" + ((e && e.message) || e)); } });
  }

  function doAwaken() {
    var card = st.cards.filter(function (c) { return c.cardId === st.selCardId; })[0];
    if (!card || st.awakening) return;
    st.awakening = true; st.errMsg = ""; paint();
    apiReq("POST", "", { action: "awaken", gen: st.gen, reqId: mkReqId(), cardId: card.cardId, sign: st.selSign, expectedOwner: card.owner, expectedCardVer: card.ver || 1 }).then(function (res) {
      if (!A.isCurrent(rid)) return;
      st.awakening = false;
      if (res.status === 409) { showErr((res.data && res.data.error) || "状态已更新，正在刷新"); return loadPage(rid); }
      if (!res.ok || !res.data || !res.data.ok) return showErr((res.data && res.data.error) || "点亮失败");
      if (res.data.gen) st.gen = res.data.gen;
      st.cards = res.data.cards || st.cards;
      st.justAwakenedId = card.cardId;
      var pat = (res.data.card && res.data.card.patronus) || buildLocalPatronus(card.zodiac, st.selSign);
      showToast("已唤醒「" + (pat ? pat.guardianTitle : "守护神") + "」，并解锁 1 次创世改名权");
      setTimeout(function () { if (st.justAwakenedId === card.cardId && A.isCurrent(rid)) { st.justAwakenedId = 0; paint(); } }, 1200);
    }, function (e) { if (A.isCurrent(rid)) { st.awakening = false; showErr("网络异常：" + ((e && e.message) || e)); } });
  }

  function doRename() {
    var card = st.cards.filter(function (c) { return c.cardId === st.selCardId; })[0];
    if (!card || st.renaming) return;
    var gen = st.elig && lc(st.elig.addr) === lc(card.owner) && st.elig.genesis ? st.elig.genesis.filter(function (g) { return g.no === Number(st.renameGenNo); })[0] : null;
    if (!gen || !(gen.no >= 1 && gen.no <= 10000)) return showErr("请先在「资格与盲盒」核验卡牌持有钱包的有效创世域名（普通域名无改名权）");
    var chk = previewRenameCheck(st.renameInput);
    if (!chk.ok) return showErr(chk.msg);
    if (chk.fee > 0 && !confirm("「" + chk.full + "」属于稀有短名，按规则需支付 " + fm(chk.fee, 0) + " DAI。\n\n确认在隐藏沙盒中预览改名效果？")) return;
    st.renaming = true; st.errMsg = ""; paint();
    apiReq("POST", "", {
      action: "rename",
      gen: st.gen,
      reqId: mkReqId(),
      cardId: card.cardId,
      expectedOwner: card.owner,
      expectedCardVer: card.ver || 1,
      genesisNo: gen.no,
      genesisId: gen.id,
      newLabel: chk.label
    }).then(function (res) {
      if (!A.isCurrent(rid)) return;
      st.renaming = false;
      if (res.status === 409) { showErr((res.data && res.data.error) || "状态已更新，正在刷新"); return loadPage(rid); }
      if (!res.ok || !res.data || !res.data.ok) return showErr((res.data && res.data.error) || "改名失败");
      if (res.data.gen) st.gen = res.data.gen;
      st.cards = res.data.cards || st.cards;
      st.renames = res.data.renames || st.renames;
      st.renameInput = "";
      showToast("创世 #" + gen.no + " 已更名为「" + chk.full + "」，全站效果已更新");
      if (st.elig && st.elig.addr) checkEligibility(st.elig.addr);
    }, function (e) { if (A.isCurrent(rid)) { st.renaming = false; showErr("网络异常：" + ((e && e.message) || e)); } });
  }

  function activeBuyerAddr() {
    if (isAddr(st.connectedWallet)) return lc(st.connectedWallet);
    if (isAddr(st.walletInput)) return lc(st.walletInput);
    return "";
  }

  function doSweep() {
    var ids = Object.keys(st.sweepIds).filter(function (k) { return st.sweepIds[k]; }).map(Number);
    if (!ids.length || st.sweeping) return;
    var buyer = activeBuyerAddr();
    if (!buyer) return showErr("请先在「资格与盲盒」页输入或连接有效的买家 0x 钱包地址");
    var sKey = st.gen + ":" + buyer + ":" + ids.slice().sort(function (a, b) { return a - b; }).join(",");
    if (st.pendingSweepKey !== sKey || !st.pendingSweepReqId) {
      st.pendingSweepKey = sKey;
      st.pendingSweepReqId = mkReqId();
    }
    st.sweeping = true; st.errMsg = ""; paint();
    apiReq("POST", "", { action: "sweep", gen: st.gen, reqId: st.pendingSweepReqId, orderIds: ids, buyer: buyer }).then(function (res) {
      if (!A.isCurrent(rid)) return;
      st.sweeping = false;
      if (res.status === 409) { st.pendingSweepKey = ""; st.pendingSweepReqId = ""; showErr((res.data && res.data.error) || "状态已更新，正在刷新"); return loadPage(rid); }
      if (!res.ok || !res.data || !res.data.ok) { st.pendingSweepKey = ""; st.pendingSweepReqId = ""; return showErr((res.data && res.data.error) || "批量扫货失败"); }
      st.pendingSweepKey = ""; st.pendingSweepReqId = "";
      if (res.data.gen) st.gen = res.data.gen;
      st.sweepIds = {};
      st.listings = res.data.listings || st.listings;
      st.cards = res.data.cards || st.cards;
      st.trades = res.data.trades || st.trades;
      if (res.data.stats) st.stats = Object.assign({}, st.stats, res.data.stats);
      showToast("批量扫货成功：" + res.data.count + " 枚入库，实付 " + fm(res.data.sumTotalDai, 2) + " DAI（含 8.8% 费 " + fm(res.data.sumFeeDai, 2) + " DAI）");
    }, function (e) { if (A.isCurrent(rid)) { st.sweeping = false; showErr("网络异常（已保留幂等单号，可安全重试）：" + ((e && e.message) || e)); } });
  }

  function mountModal(innerHtml, extraCls) {
    var old = gid("zd-modal"); if (old) old.remove();
    var host = gid("zd-root") || D.body;
    var mod = D.createElement("div");
    mod.id = "zd-modal";
    mod.className = "modal zd-mod-bg";
    mod.setAttribute("data-zd-ver", st.ver);
    mod.innerHTML = '<div class="modal-box zd-mod ' + (extraCls || "") + '">' + innerHtml + "</div>";
    var close = function () {
      [].forEach.call(mod.querySelectorAll("video.zd-vid"), function (mv) {
        if (st.soundOwner === mv) st.soundOwner = null;
        try { mv.muted = true; mv.pause(); } catch (e) {}
      });
      if (mod.parentNode) mod.remove();
    };
    mod.onclick = function (e) { if (e.target === mod) close(); };
    host.appendChild(mod);
    var mx = gid("zd-mx"); if (mx) mx.onclick = close;
    hydrateMediaAndTilt(mod);
    return { mod: mod, close: close };
  }

  function openRevealModal(minted) {
    var html = '<div class="zd-mod-hd"><h3>创世生肖盲盒已开启（' + minted.length + ' 枚）</h3><button type="button" class="zd-x" id="zd-mx" aria-label="关闭">✕</button></div>' +
      '<div class="zd-sandbox-strip">隐藏沙盒预览模式 · 不消耗真实资产，支持直接体验守护神觉醒与创世更名</div>' +
      '<div class="zd-rev-grid">' + minted.map(function (c) {
        var z = ZMAP[c.zodiac] || ZLIST[0];
        return '<div class="zd-rev-item">' + mediaBlock(c.zodiac, false, null, { eager: true, autoplay: true }) +
          '<div class="zd-rev-meta"><span class="zd-rar ' + esc(z.rarity.toLowerCase()) + '">' + esc(z.rarity) + '</span><b>' + esc(z.title) + '</b><small>创世 #' + c.genesisNo + ' · 含改名权</small></div></div>';
      }).join("") + '</div>' +
      '<div class="zd-mod-acts"><button type="button" class="ghost" id="zd-m-close">留在领卡页</button><button type="button" class="tea-cta zd-cta" id="zd-m-go-aw">去点亮星座</button></div>';
    var m = mountModal(html, "zd-rev-mod");
    gid("zd-m-close").onclick = m.close;
    gid("zd-m-go-aw").onclick = function () { m.close(); st.tab = "awaken"; st.selCardId = minted[0].cardId; paint(); };
  }

  function openMarketTheater(order) {
    if (!order) return;
    var z = ZMAP[order.zodiac] || ZLIST[0], s = order.sign ? SMAP[order.sign] : null;
    var pat = s ? buildLocalPatronus(order.zodiac, order.sign) : null;
    var bd = calcFee(order.priceDai);
    var isMine = !!order.isMine;
    var feeAddr = CFG.feeRecipient || "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
    var html = '<div class="zd-mod-hd"><h3>' + esc(pat ? pat.guardianTitle : z.title) + ' <span class="mono">#' + order.cardId + '</span></h3><button type="button" class="zd-x" id="zd-mx" aria-label="关闭">✕</button></div>' +
      '<div class="zd-sandbox-strip">隐藏沙盒演示成交 · 不消耗真实 DAI，用于核验 8.8% 计费与入库链路</div>' +
      '<div class="zd-th-grid">' +
        '<div class="zd-th-l">' + mediaBlock(order.zodiac, !!s, order.sign, { eager: true, autoplay: true, large: true, showMotionTag: true, astrolabe: !!s }) + '</div>' +
        '<div class="zd-th-r">' +
          '<div class="zd-th-badges">' +
            '<span class="zd-rar ' + esc(z.rarity.toLowerCase()) + '">' + esc(z.rarity) + ' · ' + esc(z.element) + '</span>' +
            (order.renameCredits > 0 && !order.renameUsed ? '<span class="zd-tag mint">含 1 次创世改名权</span>' : '<span class="zd-tag muted">改名权已用</span>') +
          '</div>' +
          '<p class="zd-th-lore">' + esc(pat ? (pat.spell + " — " + pat.motto) : z.lore) + '</p>' +
          '<div class="zd-th-traits">' +
            '<div><span>生肖本尊</span><b>' + esc(z.title) + '</b></div>' +
            '<div><span>守护星座</span><b>' + (s ? esc(s.sym + " " + s.name) : "未点亮（买后自选）") + '</b></div>' +
            '<div><span>源创世编号</span><b class="mono">创世 #' + order.genesisNo + '</b></div>' +
            '<div><span>卖家</span><b>' + esc(order.sellerName || sAddr(order.seller)) + '</b></div>' +
          '</div>' +
          '<div class="zd-price-box">' +
            '<div class="zd-pb-head"><span>买家实付总额</span><strong>实付 ' + fm(bd.total, 2) + ' <small>DAI</small></strong></div>' +
            '<div class="zd-pb-sub"><span>卖家标价 ' + fm(bd.price, 2) + ' DAI（实得 100%）</span><span>+ 8.8% 平台费 ' + fm(bd.fee, 2) + ' DAI</span></div>' +
          '</div>' +
          '<div class="zd-escrow-2row">' +
            '<div><span>NFT 托管合约</span><span class="zd-cp-wrap"><code class="mono">ZodiacNftMarket.sol · 8.8% (预览待部署)</code></span></div>' +
            '<div><span>官方手续费金库</span><span class="zd-cp-wrap"><code class="mono">' + sAddr(feeAddr) + '</code><button type="button" class="zd-cp-btn" data-copy="' + esc(feeAddr) + '">复制</button></span></div>' +
          '</div>' +
          '<div class="zd-th-acts">' +
            (isMine
              ? '<button type="button" class="ghost" id="zd-th-cancel">撤回挂单</button>'
              : '<button type="button" class="tea-cta zd-cta" id="zd-th-buy">买入 · 实付 ' + fm(bd.total, 2) + ' DAI</button>') +
          '</div>' +
        '</div>' +
      '</div>';
    var m = mountModal(html, "zd-theater");
    qsa("[data-copy]", m.mod).forEach(function (b) {
      b.onclick = function () { copyText(b.getAttribute("data-copy")); b.textContent = "已复制"; setTimeout(function () { b.textContent = "复制"; }, 1400); };
    });
    var buyBtn = gid("zd-th-buy"), canBtn = gid("zd-th-cancel");
    var buyReqId = mkReqId();
    if (buyBtn) buyBtn.onclick = function () {
      var buyer = activeBuyerAddr();
      if (!buyer) { alert("请先在「资格与盲盒」页输入或连接有效的买家 0x 钱包地址"); return; }
      buyBtn.disabled = true; buyBtn.textContent = "成交中…";
      apiReq("POST", "", { action: "buy", gen: st.gen, reqId: buyReqId, orderId: order.orderId, buyer: buyer }).then(function (res) {
        if (!A.isCurrent(rid)) return;
        if (res.status === 409) { m.close(); showErr((res.data && res.data.error) || "状态已更新，正在刷新"); return loadPage(rid); }
        if (!res.ok || !res.data || !res.data.ok) { buyBtn.disabled = false; buyBtn.textContent = "重试买入"; alert((res.data && res.data.error) || "买入失败"); return; }
        if (res.data.gen) st.gen = res.data.gen;
        st.listings = res.data.listings || st.listings;
        st.cards = res.data.cards || st.cards;
        st.trades = res.data.trades || st.trades;
        if (res.data.stats) st.stats = Object.assign({}, st.stats, res.data.stats);
        if (res.data.card) st.selCardId = res.data.card.cardId;
        m.close();
        showToast("买入成功：#" + order.cardId + " 已入库，含 8.8% 手续费 " + fm(bd.fee, 2) + " DAI");
      }, function (e) {
        if (!A.isCurrent(rid)) return;
        buyBtn.disabled = false; buyBtn.textContent = "重试买入";
        alert("网络异常：" + ((e && e.message) || e));
      });
    };
    if (canBtn) canBtn.onclick = function () {
      canBtn.disabled = true; canBtn.textContent = "撤单中…";
      apiReq("POST", "", { action: "cancel", gen: st.gen, reqId: mkReqId(), orderId: order.orderId, expectedSeller: order.seller }).then(function (res) {
        if (!A.isCurrent(rid)) return;
        if (res.status === 409) { m.close(); showErr((res.data && res.data.error) || "状态已更新，正在刷新"); return loadPage(rid); }
        if (!res.ok || !res.data || !res.data.ok) { canBtn.disabled = false; canBtn.textContent = "撤回挂单"; alert((res.data && res.data.error) || "撤单失败"); return; }
        if (res.data.gen) st.gen = res.data.gen;
        st.listings = res.data.listings || st.listings;
        st.cards = res.data.cards || st.cards;
        m.close(); showToast("已撤回挂单 #" + order.orderId);
      }, function (e) {
        if (!A.isCurrent(rid)) return;
        canBtn.disabled = false; canBtn.textContent = "撤回挂单";
        alert("网络异常：" + ((e && e.message) || e));
      });
    };
  }

  function openListModal(preCardId) {
    var avail = st.cards.filter(function (c) { return !c.listedOrderId; });
    if (!avail.length) return showErr("当前没有可挂单的生肖卡，请先开启盲盒或从市场买入");
    var selId = preCardId || avail[0].cardId;
    var html = '<div class="zd-mod-hd"><h3>挂单出售生肖守护神 NFT</h3><button type="button" class="zd-x" id="zd-mx" aria-label="关闭">✕</button></div>' +
      '<div class="zd-form">' +
      '<label class="zd-fld"><span>选择藏品</span><select id="zd-lm-card">' + avail.map(function (c) {
        var z = ZMAP[c.zodiac] || ZLIST[0], s = c.sign ? SMAP[c.sign] : null;
        return '<option value="' + c.cardId + '"' + (c.cardId === selId ? " selected" : "") + '>#' + c.cardId + ' ' + esc(z.title) + (s ? (" · " + s.name) : " · 未点亮") + (c.renameCredits > 0 && !c.renameUsed ? " [含改名权]" : " [已改名]") + "</option>";
      }).join("") + "</select></label>" +
      '<label class="zd-fld"><span>卖家标价（DAI · 最低 0.01 · 卖家实得 100%）</span><input id="zd-lm-px" type="number" inputmode="decimal" min="0.01" step="0.01" value="300" placeholder="例如 300"></label>' +
      '<div class="zd-price-box" id="zd-lm-bd"></div>' +
      '<div class="zd-mod-acts"><button type="button" class="ghost" id="zd-lm-c">取消</button><button type="button" class="tea-cta zd-cta" id="zd-lm-go">确认挂单</button></div>' +
      "</div>";
    var m = mountModal(html, "zd-list-mod");
    gid("zd-lm-c").onclick = m.close;
    var pxIn = gid("zd-lm-px"), bdEl = gid("zd-lm-bd"), goBtn = gid("zd-lm-go");
    var syncBd = function () {
      var b = calcFee(pxIn.value);
      bdEl.innerHTML = b.ok
        ? ('<div class="zd-pb-head"><span>买家市场实付价</span><strong>实付 ' + fm(b.total, 2) + ' <small>DAI</small></strong></div>' +
           '<div class="zd-pb-sub"><span>卖家实得 ' + fm(b.price, 2) + ' DAI</span><span>+ 8.8% 平台费 ' + fm(b.fee, 2) + ' DAI</span></div>')
        : '<div class="zd-pb-sub"><span>请输入有效挂单价格（最低 0.01 DAI，最多 2 位小数）</span></div>';
    };
    pxIn.oninput = syncBd; syncBd();
    goBtn.onclick = function () {
      var cid = Number(gid("zd-lm-card").value), b = calcFee(pxIn.value);
      var cardObj = st.cards.filter(function (c) { return c.cardId === cid; })[0];
      if (!cardObj || !b.ok) return alert("请输入有效挂单价格（最低 0.01 DAI，最多 2 位小数）");
      goBtn.disabled = true; goBtn.textContent = "上架中…";
      apiReq("POST", "", { action: "list", gen: st.gen, reqId: mkReqId(), cardId: cid, expectedOwner: cardObj.owner, expectedCardVer: cardObj.ver || 1, priceDai: pxIn.value.trim() }).then(function (res) {
        if (!A.isCurrent(rid)) return;
        if (res.status === 409) { m.close(); showErr((res.data && res.data.error) || "状态已更新，正在刷新"); return loadPage(rid); }
        if (!res.ok || !res.data || !res.data.ok) { goBtn.disabled = false; goBtn.textContent = "确认挂单"; return alert((res.data && res.data.error) || "挂单失败"); }
        if (res.data.gen) st.gen = res.data.gen;
        st.listings = res.data.listings || st.listings;
        st.cards = res.data.cards || st.cards;
        m.close(); st.tab = "market"; showToast("已上架 8.8% 独立交易市场");
      }, function (e) {
        if (!A.isCurrent(rid)) return;
        goBtn.disabled = false; goBtn.textContent = "确认挂单";
        alert("网络异常：" + ((e && e.message) || e));
      });
    };
  }

  function hydrateMediaAndTilt(root) {
    var box = root || A.app;
    var coarse = isTouch();
    var setBtnState = function (btn, state) {
      if (!btn) return;
      var on = state === "on", wait = state === "wait";
      btn.classList.toggle("on", on);
      btn.classList.toggle("wait", wait);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      var ic = btn.querySelector(".zd-snd-ic"); if (ic) ic.textContent = on ? "🔊" : (wait ? "🔊" : "🔇");
      var tx = btn.querySelector(".zd-snd-txt");
      if (tx) tx.textContent = on ? (btn.getAttribute("data-snd-lbl") || "原声播放中") : (wait ? "轻触任意处发声" : "开启原声");
    };
    var muteAllVideos = function (exceptV) {
      [].forEach.call(D.querySelectorAll("video.zd-vid"), function (ov) {
        if (ov === exceptV) return;
        if (st.soundOwner === ov) st.soundOwner = null;
        try { ov.muted = true; } catch (e) {}
        var p = ov.parentNode;
        var ob = p && p.querySelector ? p.querySelector(".zd-snd-btn") : null;
        setBtnState(ob, "off");
      });
    };
    var isElVisible = function (el) {
      if (!el || !el.isConnected || !el.getBoundingClientRect) return false;
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < (W.innerHeight || 900);
    };
    var tryPlay = function (v, sb, wantAudio, onSuccess) {
      if (!v || !v.isConnected || v.dataset.failed === "1") return;
      if (v.dataset.loaded !== "1") {
        var src = v.getAttribute("data-src");
        if (!src) return;
        v.dataset.loaded = "1";
        v.playsInline = true;
        v.onerror = function () { v.dataset.failed = "1"; v.classList.remove("ready"); };
        v.onloadeddata = function () { v.classList.add("ready"); };
        v.src = src;
        v.load();
      }
      if (wantAudio) {
        var tok = ++st.soundToken;
        muteAllVideos(v);
        st.soundOwner = v;
        v.muted = false;
        try { v.volume = 0.85; } catch (e) {}
        var pr = v.play();
        if (pr && pr.then) {
          pr.then(function () {
            if (!A.isCurrent(rid) || !v.isConnected || v.muted || !st.audioPref || tok !== st.soundToken) return;
            st.soundOwner = v;
            setBtnState(sb, "on");
            if (onSuccess) onSuccess();
          }).catch(function (err) {
            if (!A.isCurrent(rid) || !v.isConnected) return;
            if (tok !== st.soundToken) {
              // 已被更新的发声请求取代：仅当仍可见且自动播放时恢复静音流畅播放，绝不复活已被 IO 暂停的离屏视频
              if (v.hasAttribute("autoplay") && v.paused && isElVisible(v)) {
                try { v.muted = true; } catch (e) {}
                setBtnState(sb, "off");
                v.play().catch(function () {});
              }
              return;
            }
            if (st.soundOwner === v) st.soundOwner = null;
            if (!err || err.name !== "NotAllowedError") {
              setBtnState(sb, "off");
              return; // 忽略离屏/关弹窗/重渲染触发的 AbortError 及解码异常，不复活静音播放
            }
            try { v.muted = true; } catch (e) {}
            setBtnState(sb, st.audioPref ? "wait" : "off");
            v.play().catch(function () {});
            armAudioUnlock();
          });
        } else {
          setBtnState(sb, "on");
          if (onSuccess) onSuccess();
        }
      } else {
        if (st.soundOwner === v) st.soundOwner = null;
        try { v.muted = true; } catch (e) {}
        setBtnState(sb, "off");
        v.play().catch(function () {});
      }
    };
    var armAudioUnlock = function () {
      if (audioUnlockArmed || !st.audioPref) return;
      audioUnlockArmed = true;
      // 按 HTML User Activation 规范：使用 click / touchend / pointerup / keydown 确保 iOS Safari & Android WebView 一次触碰即激活原声
      var evs = ["click", "touchend", "pointerup", "keydown"];
      var cleanup = function () {
        audioUnlockArmed = false;
        evs.forEach(function (evName) { D.removeEventListener(evName, unlockHandler, true); });
      };
      var unlockHandler = function (ev) {
        if (!A.isCurrent(rid) || !st.audioPref) { cleanup(); return; }
        // 若已有视频处于主动有声播放（例如用户刚点了某个声音按钮），立即撤销全局解锁监听，绝不抢走音轨
        if (st.soundOwner && st.soundOwner.isConnected && !st.soundOwner.muted && !st.soundOwner.paused) { cleanup(); return; }
        // 若用户直接点了静音/声音按钮本身，交给按钮 onclick 自行处理
        if (ev && ev.target && ev.target.closest && ev.target.closest(".zd-snd-btn")) return;
        var mod = gid("zd-modal");
        var scope = mod || gid("zd-root") || A.app;
        var vids = scope && scope.querySelectorAll ? [].slice.call(scope.querySelectorAll("video.zd-vid[autoplay]")) : [];
        var targetV = vids.filter(function (vv) { return vv.dataset.failed !== "1" && isElVisible(vv); })[0];
        if (!targetV) return;
        var tBtn = targetV.parentNode && targetV.parentNode.querySelector ? targetV.parentNode.querySelector(".zd-snd-btn") : null;
        // 仅在有声 play() 真正成功后才移除监听，避免未授予激活的事件误撤监听
        tryPlay(targetV, tBtn, true, cleanup);
      };
      evs.forEach(function (evName) { D.addEventListener(evName, unlockHandler, { capture: true, passive: true }); });
    };
    if (!vidObs && typeof IntersectionObserver !== "undefined") {
      vidObs = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          var v = en.target;
          var ob = v.parentNode && v.parentNode.querySelector ? v.parentNode.querySelector(".zd-snd-btn") : null;
          if (!en.isIntersecting) {
            if (st.soundOwner === v) st.soundOwner = null;
            try { v.muted = true; v.pause(); } catch (e) {}
            setBtnState(ob, "off");
          } else if (v.hasAttribute("autoplay") && v.dataset.loaded === "1") {
            var mod = gid("zd-modal");
            var allowedByModal = !mod || mod.contains(v);
            var hasActiveOwner = st.soundOwner && st.soundOwner !== v && st.soundOwner.isConnected && !st.soundOwner.muted && !st.soundOwner.paused;
            var wantAud = !!st.audioPref && !audioUnlockArmed && allowedByModal && !hasActiveOwner;
            tryPlay(v, ob, wantAud);
          }
        });
      }, { rootMargin: "120px" });
    }
    var primaryAutoClaimed = false;
    [].forEach.call(box.querySelectorAll(".zd-media"), function (el) {
      var v = el.querySelector("video.zd-vid");
      var sb = el.querySelector(".zd-snd-btn");
      if (v) {
        if (vidObs) vidObs.observe(v);
        if (v.hasAttribute("autoplay")) {
          var mod = gid("zd-modal");
          var allowedByModal = !mod || mod.contains(v);
          var wantSound = !!st.audioPref && allowedByModal && !primaryAutoClaimed;
          if (wantSound) primaryAutoClaimed = true;
          tryPlay(v, sb, wantSound);
        }
        if (sb) {
          sb.onclick = function (ev) {
            ev.stopPropagation();
            ev.preventDefault();
            var wantOn = v.muted || v.paused;
            if (wantOn) {
              saveAudioPref(true);
              tryPlay(v, sb, true);
            } else {
              saveAudioPref(false);
              st.soundToken++;
              if (st.soundOwner === v) st.soundOwner = null;
              try { v.muted = true; } catch (e) {}
              setBtnState(sb, "off");
            }
          };
        }
        var hoverT = 0;
        el.onmouseenter = function () { hoverT = setTimeout(function () { if (v.paused) tryPlay(v, sb, !v.muted); }, 120); };
        el.onmouseleave = function () { clearTimeout(hoverT); if (!v.hasAttribute("autoplay") && v.muted) { try { v.pause(); } catch (e) {} } };
      }
      if (!coarse && el.getAttribute("data-tilt") === "1") {
        el.onmousemove = function (ev) {
          var r = el.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
          var rx = (0.5 - y) * 9, ry = (x - 0.5) * 9;
          el.style.setProperty("--rx", rx.toFixed(2) + "deg");
          el.style.setProperty("--ry", ry.toFixed(2) + "deg");
          el.style.setProperty("--mx", (x * 100).toFixed(1) + "%");
          el.style.setProperty("--my", (y * 100).toFixed(1) + "%");
          el.classList.add("tilting");
        };
        el.addEventListener("mouseleave", function () {
          el.classList.remove("tilting");
          el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg");
        });
      }
    });
  }

  function renderStudioBar() {
    var curV = VERSIONS.filter(function (v) { return v.key === st.ver; })[0] || VERSIONS[1];
    return '<div class="zd-studio-bar">' +
      '<div class="zd-sb-left">' +
        '<div class="zd-sb-meta"><span class="zd-sb-dot"></span><span class="zd-sb-label">隐藏多版验收台</span><span class="zd-sb-sub">' + esc(curV.title) + '</span></div>' +
        '<div class="zd-sb-acts"><a class="zd-reset-btn" href="#/admin">← 返回后台</a><a class="zd-reset-btn" href="#/labs">🧪 开发进度</a><button type="button" class="zd-reset-btn" id="zd-reset" title="重置预览沙盒">重置沙盒</button></div>' +
      '</div>' +
      '<div class="zd-sb-controls">' +
        '<div class="zd-seg" id="zd-ver-seg" role="tablist" aria-label="切换世界级页面版本">' +
          VERSIONS.map(function (v) {
            return '<button type="button" data-ver="' + v.key + '"' + (st.ver === v.key ? ' class="on"' : "") + '>' + esc(v.short) + "</button>";
          }).join("") +
        '</div>' +
        '<div class="zd-seg art" id="zd-art-seg" role="tablist" aria-label="切换 NFT 艺术流派">' +
          ARTS.map(function (a) {
            return '<button type="button" data-art="' + a.key + '"' + (st.art === a.key ? ' class="on"' : "") + '>' + esc(a.name) + "</button>";
          }).join("") +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderHero(activeGen, claimedN, claimPct, floorDai) {
    var hz = ZMAP[st.heroZodiac] || ZLIST[0];
    var heroSign = st.heroZodiac === "horse" ? "sagittarius" : (st.heroZodiac === "tiger" ? "aries" : "leo");
    var heroPat = buildLocalPatronus(st.heroZodiac, heroSign);
    var stageHtml = '<div class="zd-hero-stage' + (st.heroPatronus ? " pat" : "") + '">' +
      mediaBlock(st.heroZodiac, st.heroPatronus, st.heroPatronus ? heroSign : null, {
        eager: true, autoplay: true, large: true, morphing: st.heroMorphing,
        showMotionTag: true, astrolabe: st.heroPatronus || st.ver === "c"
      }) +
      '<div class="zd-hero-cap">' +
        '<div class="zd-hc-t"><span class="zd-rar ' + esc(hz.rarity.toLowerCase()) + '">' + esc(hz.rarity) + '</span><b>' + esc(st.heroPatronus ? heroPat.guardianTitle : hz.title) + '</b></div>' +
        '<small>' + esc(st.heroPatronus ? heroPat.spell : hz.lore) + '</small>' +
      '</div>' +
      '<div class="zd-stage-ctrl">' +
        '<div class="zd-morph-seg" id="zd-hero-morph">' +
          '<button type="button" data-hm="0"' + (!st.heroPatronus ? ' class="on"' : "") + '>生肖本尊</button>' +
          '<button type="button" data-hm="1"' + (st.heroPatronus ? ' class="on pat"' : "") + '>银蓝守护神</button>' +
        '</div>' +
        '<div class="zd-hero-pick" id="zd-hero-pick">' +
          '<button type="button" data-hz="dragon"' + (st.heroZodiac === "dragon" ? ' class="on"' : "") + '>辰龙</button>' +
          '<button type="button" data-hz="horse"' + (st.heroZodiac === "horse" ? ' class="on"' : "") + '>午马</button>' +
          '<button type="button" data-hz="tiger"' + (st.heroZodiac === "tiger" ? ' class="on"' : "") + '>寅虎</button>' +
        '</div>' +
      '</div>' +
    '</div>';

    var kpisHtml = '<div class="zd-kpis">' +
      '<div class="zd-kpi"><span>有效创世总量</span><b>' + fm(activeGen, 0) + '</b><small>已销毁 ' + fm(CFG.burnedGenesis || 1637, 0) + '</small></div>' +
      '<div class="zd-kpi"><span>沙盒已领盲盒</span><b>' + fm(claimedN, 0) + '</b><div class="zd-pbar"><i style="width:' + claimPct.toFixed(1) + '%"></i></div></div>' +
      '<div class="zd-kpi"><span>市场地板价</span><b>' + (floorDai ? fm(floorDai, 0) : "—") + ' <em>DAI</em></b><small>在售 ' + st.listings.length + ' 枚</small></div>' +
      '<div class="zd-kpi accent"><span>累计手续费</span><b>' + fm(st.stats.totalFeeDai || 0, 2) + ' <em>DAI</em></b><small>沙盒成交 ' + fm(st.stats.totalVolumeDai || 0, 0) + ' DAI</small></div>' +
    '</div>';

    var introHtml = '<div class="zd-eyebrow"><img class="zd-anubis-ic" src="icons/tokens/chain-anubis.png" alt="Anubis"><span>Anubis 创世域名专属空投 · 隐藏沙盒</span></div>' +
      '<h1>创世十二生肖<br><span>灵曜改名卡</span></h1>' +
      '<p class="zd-sub">每枚有效创世免费领一张，点亮星座唤醒银蓝守护神，<span class="zd-nw">解锁一次创世更名。</span></p>' +
      '<div class="zd-hero-acts">' +
        '<button type="button" class="tea-cta zd-cta" id="zd-go-airdrop">开启盲盒</button>' +
        '<button type="button" class="zd-sec-btn" id="zd-go-market">进入 8.8% 市场</button>' +
      '</div>';

    if (st.ver === "b") {
      // 版本 B · 天青瓷境：CTA 紧接权益简介上方露出，再呈居中白玉雕塑展台，两端首屏皆可立即行动
      return '<section class="zd-hero ver-b">' +
        '<div class="zd-hero-b-top">' +
          '<div class="zd-eyebrow"><img class="zd-anubis-ic" src="icons/tokens/chain-anubis.png" alt="Anubis"><span>Anubis 创世域名专属 · 典藏画廊版</span></div>' +
          '<h1>创世十二生肖<span class="zd-sep"> · </span><span class="zd-nw">灵曜改名卡</span></h1>' +
          '<p class="zd-sub">每枚有效创世免费领一张，点亮星座唤醒银蓝守护神，<span class="zd-nw">解锁一次创世更名。</span></p>' +
          '<div class="zd-hero-acts center"><button type="button" class="tea-cta zd-cta" id="zd-go-airdrop">开启盲盒</button><button type="button" class="zd-sec-btn" id="zd-go-market">进入 8.8% 市场</button></div>' +
        '</div>' +
        '<div class="zd-hero-b-plinth">' + stageHtml + '</div>' +
        '<div class="zd-hero-b-foot">' + kpisHtml + '</div>' +
      '</section>';
    }

    if (st.ver === "c") {
      // 版本 C · 星轨空间：左片右行情专业终端构图
      return '<section class="zd-hero ver-c">' +
        '<div class="zd-hero-c-bg">' + astrolabeSvg("#96DDF6", "", "zd-bg-astro") + '</div>' +
        '<div class="zd-hero-r">' + stageHtml + '</div>' +
        '<div class="zd-hero-copy">' + introHtml + kpisHtml + '</div>' +
      '</section>';
    }

    // 版本 A · 帝金玄曜：桌面 4:6 左文+2×2指标 / 右剧场展品；手机自动重排 标题→双列CTA→生肖展品→2×2指标
    return '<section class="zd-hero ver-a">' +
      '<i class="zd-corner tl"></i><i class="zd-corner tr"></i><i class="zd-corner bl"></i><i class="zd-corner br"></i>' +
      '<div class="zd-hero-a-head">' + introHtml + '</div>' +
      '<div class="zd-hero-r zd-hero-a-art">' + stageHtml + '</div>' +
      '<div class="zd-hero-a-kpis">' + kpisHtml + '</div>' +
    '</section>';
  }

  function renderAirdropTab() {
    var demos = init.demoWallets || [];
    var eligHtml = "";
    if (st.checking) {
      eligHtml = '<div class="zd-loading">正在直连 Anubis 链上创世快照核验持仓…</div>';
    } else if (st.eligErr) {
      eligHtml = '<div class="zd-err">' + esc(st.eligErr) + '</div>';
    } else if (st.elig) {
      var e = st.elig;
      eligHtml = '<div class="zd-elig-sum">' +
        '<div><span>有效创世持仓</span><b class="gold">' + e.genesisCount + ' 枚</b></div>' +
        '<div><span>待领生肖盲盒</span><b class="mint">' + e.unclaimedCount + ' 枚</b></div>' +
        '<div><span>已领盲盒</span><b>' + e.claimedCount + ' 枚</b></div>' +
        '<div><span>普通域名（无资格）</span><b class="muted">' + e.normalCount + ' 枚</b></div>' +
      '</div>' +
      (e.unclaimedCount > 0 ? '<div class="zd-claim-bar"><p>每枚有效创世 1:1 免费抽取随机十二生肖视频卡，按创世 tokenId 终身防重复领取。</p><button type="button" class="tea-cta zd-cta" id="zd-claim-all"' + (st.claiming ? " disabled" : "") + '>' + (st.claiming ? "正在开启…" : ("开启全部 " + e.unclaimedCount + " 枚盲盒")) + '</button></div>' : "") +
      (e.genesis.length ? '<div class="zd-gen-list">' + e.genesis.map(function (g) {
        return '<div class="zd-gen-row' + (g.claimed ? " done" : "") + '">' +
          '<div class="zd-gen-l"><span class="zd-gen-no">创世 #' + g.no + '</span><b>' + esc(g.displayLabel) + '.ailgns</b>' +
          (g.renamed ? '<span class="zd-tag pat">原 ' + esc(g.label) + '</span>' : "") + '</div>' +
          '<div class="zd-gen-r">' + (g.claimed
            ? '<span class="zd-tag muted">已领 #' + g.claimedCardId + '</span>'
            : '<button type="button" class="zd-sm-cta" data-claim-one="' + esc(g.id) + '"' + (st.claiming ? " disabled" : "") + '>开启盲盒</button>') + '</div></div>';
      }).join("") + '</div>' : '<div class="zd-empty">该钱包未持有有效创世域名。普通域名无空投资格，也不具备创世改名权。</div>') +
      (e.normal.length ? '<details class="zd-norm-box"><summary>展开该钱包名下 ' + e.normal.length + ' 枚普通域名（无空投 · 无改名权）</summary><div class="zd-norm-tags">' +
        e.normal.slice(0, 30).map(function (x) { return '<span>' + esc(x.label) + '.ailgns · <i>' + esc(x.reason) + '</i></span>'; }).join("") + '</div></details>' : "");
    }

    var myCardsHtml = st.cards.length ? ('<section class="zd-card tea-card">' +
      '<div class="zd-sec-hd"><div><h2>我的生肖藏品 <small>(' + st.cards.length + ')</small></h2><p class="muted">点亮十二星座立即唤醒银蓝守护神，并激活 1 次创世域名更名权</p></div></div>' +
      '<div class="zd-grid tea-grid">' + st.cards.map(function (c) {
        var z = ZMAP[c.zodiac] || ZLIST[0], s = c.sign ? SMAP[c.sign] : null, pat = s ? (c.patronus || buildLocalPatronus(c.zodiac, c.sign)) : null;
        return '<div class="zd-nft-card' + (s ? " awakened" : "") + '">' +
          '<div class="zd-card-top">' +
            '<span class="zd-rar ' + esc(z.rarity.toLowerCase()) + '">' + esc(z.rarity) + '</span>' +
            (c.listedOrderId ? '<span class="zd-tag gold">挂单中</span>' : (c.renameCredits > 0 && !c.renameUsed ? '<span class="zd-tag mint">含改名权</span>' : '<span class="zd-tag muted">已改名</span>')) +
          '</div>' +
          mediaBlock(c.zodiac, !!s, c.sign, {}) +
          '<div class="zd-nft-bd">' +
            '<div class="zd-nft-r1"><b>' + esc(pat ? pat.guardianTitle : z.title) + '</b><span class="mono">#' + c.cardId + '</span></div>' +
            '<div class="zd-nft-r2"><span>' + (s ? esc(s.sym + " " + s.name) : "待点亮星座") + '</span><span>创世 #' + c.genesisNo + '</span></div>' +
            '<div class="zd-nft-acts">' +
              (!c.listedOrderId ? ('<button type="button" class="zd-sm-cta" data-go-aw="' + c.cardId + '">' + (s ? (c.renameUsed ? "看守护神" : "去改名") : "点亮星座") + '</button>' +
              '<button type="button" class="zd-sm-ghost" data-open-list="' + c.cardId + '">挂单</button>') : '<button type="button" class="zd-sm-ghost" data-go-mkt="1">去市场</button>') +
            '</div></div></div>';
      }).join("") + '</div></section>') : "";

    var curArt = AMAP[st.art] || ARTS[0];
    var galleryHtml = '<section class="zd-card tea-card"><div class="zd-sec-hd"><div><h2>十二生肖典藏图鉴 · ' + esc(curArt.name) + '</h2><p class="muted">' + esc(curArt.desc) + '（悬停可预览 3D 视差与动态视频）</p></div><span class="zd-tag gold">12 生肖 × 12 星座 = 144 守护神</span></div>' +
      '<div class="zd-grid tea-grid">' + ZLIST.map(function (z) {
        return '<div class="zd-nft-card showcase">' +
          '<div class="zd-card-top"><span class="zd-rar ' + esc(z.rarity.toLowerCase()) + '">' + esc(z.rarity) + '</span><span class="zd-tag dark">' + esc(z.element) + '</span></div>' +
          mediaBlock(z.key, false, null, {}) +
          '<div class="zd-nft-bd"><div class="zd-nft-r1"><b>' + esc(z.title) + '</b><span class="muted">' + z.weight + '%</span></div>' +
          '<p class="zd-nft-lore">' + esc(z.lore) + '</p></div></div>';
      }).join("") + '</div></section>';

    return '<section class="zd-card tea-card">' +
      '<div class="zd-sec-hd"><div><h2>第 1 步 · 创世空投资格核验</h2><p class="muted">直连链上有效创世表（8,363 枚有效创世；普通域名无空投、无改名权）</p></div>' +
      '<button type="button" class="zd-sm-ghost" id="zd-conn-w">' + (st.connectedWallet ? ("已连 " + sAddr(st.connectedWallet)) : "连接钱包") + '</button></div>' +
      '<div class="zd-chk-bar">' +
        '<input id="zd-w-in" type="text" value="' + esc(st.walletInput) + '" placeholder="输入 0x 钱包地址查询有效创世数量" autocomplete="off" spellcheck="false">' +
        '<button type="button" class="tea-cta zd-cta" id="zd-chk-go"' + (st.checking ? " disabled" : "") + '>' + (st.checking ? "核验中…" : "查资格") + '</button>' +
      '</div>' +
      '<div class="zd-demos"><span>一键实测：</span>' + demos.map(function (d) {
        return '<button type="button" class="zd-demo-chip" data-demo-w="' + esc(d.addr) + '">' + esc(d.label) + '</button>';
      }).join("") + '</div>' +
      eligHtml + '</section>' + myCardsHtml + galleryHtml;
  }

  function renderAwakenTab() {
    if (!st.cards.length) {
      return '<section class="zd-card tea-card zd-empty-big"><h3>还没有可点亮的生肖卡</h3><p class="muted">先去「资格与盲盒」用创世钱包免费开盲盒，或去「8.8% 交易市场」买入一枚含改名权的生肖卡。</p>' +
        '<div class="zd-empty-acts"><button type="button" class="tea-cta zd-cta" id="zd-empty-air">开启盲盒</button><button type="button" class="zd-sec-btn" id="zd-empty-mkt">进入 8.8% 市场</button></div></section>';
    }
    var card = st.cards.filter(function (c) { return c.cardId === st.selCardId; })[0] || st.cards[0];
    var z = ZMAP[card.zodiac] || ZLIST[0];
    var litSign = card.sign ? SMAP[card.sign] : null;
    var previewSign = litSign || SMAP[st.selSign] || SLIST[0];
    var pat = buildLocalPatronus(card.zodiac, previewSign.key);
    var eligMatch = st.elig && lc(st.elig.addr) === lc(card.owner) && Array.isArray(st.elig.genesis);
    var genList = eligMatch ? st.elig.genesis : [];
    if (genList.length && !genList.some(function (g) { return g.no === Number(st.renameGenNo); })) st.renameGenNo = genList[0].no;
    if (!genList.length) st.renameGenNo = 0;
    var curGen = genList.filter(function (g) { return g.no === Number(st.renameGenNo); })[0] || null;
    var rChk = previewRenameCheck(st.renameInput);
    var showName = rChk.ok ? rChk.full : (curGen ? (curGen.displayLabel + ".ailgns") : "待选有效创世域名.ailgns");

    return '<div class="zd-aw-grid">' +
      '<section class="zd-card tea-card zd-aw-left">' +
        '<div class="zd-sec-hd"><div><h2>第 2 步 · 点亮星座 · 召唤守护神</h2><p class="muted">参照哈利波特守护神美学，自选星座立即唤醒银蓝守护神</p></div></div>' +
        '<div class="zd-card-strip">' + st.cards.map(function (c) {
          var cz = ZMAP[c.zodiac] || ZLIST[0];
          return '<button type="button" class="zd-cchip' + (c.cardId === card.cardId ? " on" : "") + (c.sign ? " lit" : "") + '" data-pick-card="' + c.cardId + '">' +
            '<b>#' + c.cardId + ' ' + esc(cz.branch + cz.name) + '</b><small>' + (c.sign ? esc(SMAP[c.sign].sym + SMAP[c.sign].name) : "待点亮") + '</small></button>';
        }).join("") + '</div>' +
        '<div class="zd-aw-stage' + (litSign ? " pat" : "") + (st.signBurst || st.justAwakenedId === card.cardId ? " burst" : "") + '">' +
          mediaBlock(card.zodiac, !!litSign, litSign ? litSign.key : previewSign.key, {
            eager: true, autoplay: true, large: true,
            morphing: st.justAwakenedId === card.cardId,
            astrolabe: !!litSign || st.ver === "c",
            burst: st.signBurst
          }) +
          '<div class="zd-aw-info">' +
            '<div class="zd-aw-title">' + (litSign ? ('<span class="zd-tag pat">已觉醒守护神</span><h3>' + esc(pat.guardianTitle) + '</h3>') : ('<span class="zd-tag gold">待点亮星座</span><h3>' + esc(z.title) + '</h3>')) + '</div>' +
            '<p class="zd-aw-spell">' + esc(litSign ? (pat.spell + " · " + pat.resonanceLabel) : ("点亮「" + previewSign.name + "」将召唤：" + pat.guardianTitle)) + '</p>' +
            '<p class="muted">' + esc(litSign ? pat.motto : "点亮后立即激活 1 次创世域名更名权，守护神印记永久随卡可交易。") + '</p>' +
          '</div>' +
        '</div>' +
        (!litSign ? ('<div class="zd-sign-grid" id="zd-sign-grid">' + SLIST.map(function (s) {
          return '<button type="button" class="zd-sign-btn' + (st.selSign === s.key ? " on" : "") + '" data-sign="' + s.key + '"><i>' + esc(s.sym) + '</i><b>' + esc(s.name) + '</b><small>' + esc(s.el) + '</small></button>';
        }).join("") + '</div>' +
        '<button type="button" class="tea-cta zd-cta zd-aw-go" id="zd-do-awaken"' + (st.awakening || card.listedOrderId ? " disabled" : "") + '>' + (card.listedOrderId ? "挂单中，请先撤单" : (st.awakening ? "正在唤醒守护神…" : ("点亮 " + previewSign.name + " · 唤醒守护神"))) + '</button>')
        : '<div class="zd-aw-done-bar"><span>已觉醒守护神（' + esc(pat.elementPair) + '）</span>' + (!card.listedOrderId ? '<button type="button" class="zd-sm-ghost" data-open-list="' + card.cardId + '">去 8.8% 市场挂单</button>' : '<span class="zd-tag gold">市场挂单中</span>') + '</div>') +
      '</section>' +

      '<section class="zd-card tea-card zd-aw-right">' +
        '<div class="zd-sec-hd"><div><h2>第 3 步 · 创世更名与全站预览</h2><p class="muted">仅创世域名可改名；2/3/4 位稀有短名严格按域名规则付费</p></div>' +
        (card.sign && !card.renameUsed ? '<span class="zd-tag mint">改名权已激活</span>' : (card.renameUsed ? '<span class="zd-tag muted">改名权已用</span>' : '<span class="zd-tag gold">先点亮星座</span>')) + '</div>' +
        '<div class="zd-pricing-table">' +
          '<div><span>普通名（中文 ≥ 3 字 / 英文 ≥ 5 位）</span><b class="mint">免费 0 DAI</b></div>' +
          '<div><span>2 字中文稀有短名</span><b class="gold">50 DAI</b></div>' +
          '<div><span>4 位英文稀有短名</span><b class="gold">160 DAI</b></div>' +
          '<div><span>3 位英文稀有短名</span><b class="warn">640 DAI</b></div>' +
          '<div><span>2 位英文超级稀有短名</span><b class="hot">2,000 DAI</b></div>' +
        '</div>' +
        '<div class="zd-form">' +
          '<label class="zd-fld"><span>选择要更名的创世域名（须归属当前卡牌钱包）</span><select id="zd-rn-gen"' + (!genList.length ? " disabled" : "") + '>' + (genList.length ? genList.map(function (g) {
            return '<option value="' + esc(g.no) + '"' + (g.no === Number(st.renameGenNo) ? " selected" : "") + '>创世 #' + esc(g.no) + ' · ' + esc(g.displayLabel) + '.ailgns</option>';
          }).join("") : '<option value="">请先在「资格与盲盒」核验卡牌持有钱包的有效创世域名</option>') + '</select></label>' +
          '<label class="zd-fld"><span>输入新的创世名称</span><div class="zd-rn-in"><input id="zd-rn-in" type="text" value="' + esc(st.renameInput) + '" placeholder="例如：九霄、金龙、dragon" autocomplete="off" spellcheck="false"><b>.ailgns</b></div></label>' +
          '<div class="zd-rn-quote ' + (rChk.ok ? rChk.cls : (rChk.empty ? "idle" : "bad")) + '"><span>' + esc(rChk.ok ? rChk.tier : rChk.msg) + '</span>' + (rChk.ok ? ('<b>' + (rChk.fee > 0 ? (fm(rChk.fee, 0) + " DAI") : "0 DAI") + '</b>') : "") + '</div>' +
          '<button type="button" class="tea-cta zd-cta" id="zd-do-rename"' + (!curGen || !card.sign || card.renameUsed || !rChk.ok || st.renaming || card.listedOrderId ? " disabled" : "") + '>' + (st.renaming ? "提交中…" : (rChk.ok && rChk.fee > 0 ? ("确认更名 · " + fm(rChk.fee, 0) + " DAI") : "确认更名")) + '</button>' +
        '</div>' +
        '<div class="zd-site-prev">' +
          '<div class="zd-sp-hd"><b>全站新名称显示效果</b><small>更名后全站 OTC / 账本 / 榜单自动同步</small></div>' +
          '<div class="zd-sp-row"><span>OTC 挂单卖家名片</span><div class="zd-sp-val"><span class="zd-gold-name">' + esc(showName) + '</span><em class="zd-pat-chip">' + esc(pat.badgeText) + '</em></div></div>' +
          '<div class="zd-sp-row"><span>Anubis 账本反解</span><div class="zd-sp-val"><span class="mono">' + sAddr(st.walletInput || "0xae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab") + '</span> → <b>' + esc(showName) + '</b></div></div>' +
          '<div class="zd-sp-row"><span>守护神荣誉称号</span><div class="zd-sp-val"><span class="zd-pat-chip">' + esc(pat.guardianTitle) + '</span></div></div>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function renderMarketTab() {
    var list = st.listings.filter(function (o) {
      var z = ZMAP[o.zodiac] || ZLIST[0];
      if (st.fZodiac !== "all" && o.zodiac !== st.fZodiac) return false;
      if (st.fSign !== "all" && o.sign !== st.fSign) return false;
      if (st.fRarity !== "all" && z.rarity !== st.fRarity) return false;
      if (st.fStatus === "has_rename" && !(o.renameCredits > 0 && !o.renameUsed)) return false;
      if (st.fStatus === "unlit" && !!o.sign) return false;
      if (st.fStatus === "patronus" && !o.sign) return false;
      return true;
    }).slice();
    if (st.fSort === "price_asc") list.sort(function (a, b) { return a.priceDai - b.priceDai; });
    else if (st.fSort === "price_desc") list.sort(function (a, b) { return b.priceDai - a.priceDai; });
    else list.sort(function (a, b) { return (b.listedAt || 0) - (a.listedAt || 0); });

    // 统计 C 版批量扫货勾选总额（精确整数单位汇总，与后端 10^-5 DAI 一致）
    var meAddr = activeBuyerAddr();
    var sweepList = list.filter(function (o) { return !!st.sweepIds[o.orderId] && !o.isMine && lc(o.seller) !== meAddr; });
    var swPriceU = 0, swFeeU = 0, swTotalU = 0;
    sweepList.forEach(function (o) {
      var b = calcFee(o.priceDai);
      if (b.ok) {
        swPriceU += Math.round(b.price * 100000);
        swFeeU += Math.round(b.fee * 100000);
        swTotalU += Math.round(b.total * 100000);
      }
    });
    var swPrice = swPriceU / 100000, swFee = swFeeU / 100000, swTotal = swTotalU / 100000;
    var feeAddr = CFG.feeRecipient || "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";

    var rarityBar = st.ver === "c" ? ('<div class="zd-rar-bar" id="zd-rar-bar">' +
      [
        { k: "all", t: "全部稀有度" },
        { k: "SSR", t: "SSR 旗舰" },
        { k: "SR", t: "SR 稀有" },
        { k: "R", t: "R 经典" }
      ].map(function (x) {
        return '<button type="button" data-rar="' + x.k + '"' + (st.fRarity === x.k ? ' class="on"' : "") + '>' + x.t + "</button>";
      }).join("") +
      '<button type="button" class="zd-rar-q' + (st.fStatus === "has_rename" ? " on" : "") + '" id="zd-q-rename">仅看含改名权</button>' +
      '<button type="button" class="zd-rar-q' + (st.fStatus === "patronus" ? " on" : "") + '" id="zd-q-pat">仅看守护神</button>' +
    '</div>') : "";

    var sweepBar = st.ver === "c" ? ('<div class="zd-sweep-bar' + (sweepList.length ? " active" : "") + '">' +
      '<div class="zd-sw-info"><b>专业批量扫货</b><span>' + (sweepList.length
        ? ("已选 " + sweepList.length + " 枚 · 实付 " + fm(swTotal, 2) + " DAI（标价 " + fm(swPrice, 2) + " + 逐笔 8.8% 费汇总 " + fm(swFee, 2) + "）")
        : "勾选卡片右上角即可一键扫货（手续费逐笔 8.8% 计算后汇总）") + '</span></div>' +
      '<div class="zd-sw-acts">' +
        (sweepList.length ? '<button type="button" class="zd-sm-ghost" id="zd-sw-clear">清空</button>' : '<button type="button" class="zd-sm-ghost" id="zd-sw-top3">快选地板 3 枚</button>') +
        '<button type="button" class="tea-cta zd-sm-cta" id="zd-sw-go"' + (!sweepList.length || st.sweeping ? " disabled" : "") + '>' + (st.sweeping ? "扫货中…" : ("批量扫货" + (sweepList.length ? (" (" + sweepList.length + ")") : ""))) + '</button>' +
      '</div></div>') : "";

    var filterControls = '<div class="zd-flt-controls">' +
      '<select id="zd-f-z" aria-label="按生肖筛选"><option value="all">全部 12 生肖</option>' + ZLIST.map(function (z) { return '<option value="' + z.key + '"' + (st.fZodiac === z.key ? " selected" : "") + '>' + esc(z.title) + "</option>"; }).join("") + "</select>" +
      '<select id="zd-f-s" aria-label="按星座筛选"><option value="all">全部 12 星座</option>' + SLIST.map(function (s) { return '<option value="' + s.key + '"' + (st.fSign === s.key ? " selected" : "") + '>' + esc(s.sym + " " + s.name) + "</option>"; }).join("") + "</select>" +
      '<select id="zd-f-st" aria-label="按状态筛选">' +
        '<option value="all"' + (st.fStatus === "all" ? " selected" : "") + '>全部状态</option>' +
        '<option value="has_rename"' + (st.fStatus === "has_rename" ? " selected" : "") + '>仅看含改名权</option>' +
        '<option value="unlit"' + (st.fStatus === "unlit" ? " selected" : "") + '>未点亮盲卡</option>' +
        '<option value="patronus"' + (st.fStatus === "patronus" ? " selected" : "") + '>已觉醒守护神</option>' +
      '</select>' +
      '<select id="zd-f-sort" aria-label="排序">' +
        '<option value="price_asc"' + (st.fSort === "price_asc" ? " selected" : "") + '>价格：低 → 高</option>' +
        '<option value="price_desc"' + (st.fSort === "price_desc" ? " selected" : "") + '>价格：高 → 低</option>' +
        '<option value="newest"' + (st.fSort === "newest" ? " selected" : "") + '>最新上架</option>' +
      '</select>' +
    '</div>';

    return '<section class="zd-card tea-card">' +
      '<div class="zd-mkt-top">' +
        '<div class="zd-mkt-tl"><h2>8.8% 独立视频 NFT 市场</h2><span class="zd-fee-tag">买家另付 8.8% 费 · 卖家实得 100% DAI</span></div>' +
        '<div class="zd-mkt-tr"><button type="button" class="zd-sm-ghost zd-mob-flt-btn" id="zd-mob-flt">筛选 (' + list.length + ') ▾</button><button type="button" class="tea-cta zd-sm-cta" id="zd-mkt-list-btn">挂单卖卡</button></div>' +
      '</div>' +
      rarityBar +
      '<div class="zd-flt-bar' + (st.mobFilterOpen ? " open" : "") + '">' + filterControls + '</div>' +
      sweepBar +
      (list.length ? '<div class="zd-grid tea-grid">' + list.map(function (o) {
        var z = ZMAP[o.zodiac] || ZLIST[0], s = o.sign ? SMAP[o.sign] : null, pat = s ? buildLocalPatronus(o.zodiac, o.sign) : null;
        var bd = calcFee(o.priceDai);
        var checked = !!st.sweepIds[o.orderId];
        return '<article class="zd-nft-card mkt' + (s ? " awakened" : "") + (checked ? " sw-on" : "") + '" data-open-ord="' + o.orderId + '">' +
          '<div class="zd-card-top">' +
            '<span class="zd-rar ' + esc(z.rarity.toLowerCase()) + '">' + esc(z.rarity) + '</span>' +
            (st.ver === "c" && !o.isMine
              ? '<button type="button" class="zd-sw-chk' + (checked ? " on" : "") + '" data-sw-id="' + o.orderId + '" aria-label="勾选扫货">' + (checked ? "✓" : "+") + '</button>'
              : (o.renameCredits > 0 && !o.renameUsed ? '<span class="zd-tag mint">含改名权</span>' : '<span class="zd-tag muted">已改名</span>')) +
          '</div>' +
          mediaBlock(o.zodiac, !!s, o.sign, {}) +
          '<div class="zd-nft-bd">' +
            '<div class="zd-nft-r1"><b title="' + esc(pat ? pat.guardianTitle : z.title) + '">' + esc(pat ? pat.guardianTitle : z.title) + '</b><span class="mono">#' + o.cardId + '</span></div>' +
            '<div class="zd-nft-r2"><span>' + (s ? esc(s.sym + " " + s.name) : "星座自选") + '</span><span>创世 #' + o.genesisNo + '</span></div>' +
            '<div class="zd-mkt-px"><div><strong>实付 ' + fm(bd.total, 2) + ' <small>DAI</small></strong><span>标价 ' + fm(bd.price, 0) + ' + 费 ' + fm(bd.fee, 2) + '</span></div>' +
              '<button type="button" class="zd-buy-pill" data-open-ord="' + o.orderId + '">' + (o.isMine ? "管理" : "买入") + '</button></div>' +
          '</div></article>';
      }).join("") + '</div>' : '<div class="zd-empty">当前筛选条件下暂无在售藏品，请调整筛选条件。</div>') +
    '</section>' +
    '<section class="zd-card tea-card zd-escrow-card">' +
      '<div class="zd-sec-hd"><div><h3>成交榜与独立托管合约</h3><p class="muted">沙盒模拟数据 · 上链后由无管理员合约自动原子分账 100% 给卖家、8.8% 进官方金库</p></div>' +
      '<span class="zd-tag gold">沙盒累计费 ' + fm(st.stats.totalFeeDai || 0, 2) + ' DAI</span></div>' +
      '<div class="zd-escrow-2row">' +
        '<div><span>独立市场托管合约</span><code class="mono">ZodiacNftMarket.sol · FEE_BPS=880 (8.8%) · 无管理员防重入</code></div>' +
        '<div><span>官方手续费金库</span><span class="zd-cp-wrap"><code class="mono">' + esc(feeAddr) + '</code><button type="button" class="zd-cp-btn" data-copy="' + esc(feeAddr) + '">复制</button></span></div>' +
      '</div>' +
      '<div class="zd-tr-list">' + (st.trades || []).slice(0, 8).map(function (t) {
        var z = ZMAP[t.zodiac] || ZLIST[0], s = t.sign ? SMAP[t.sign] : null;
        return '<div class="zd-tr-row"><span>' + tm(t.at) + '</span><b>#' + t.cardId + ' ' + esc(z.title) + (s ? (" · " + s.sym + s.name) : "") + '</b>' +
          '<span class="mono">实付 ' + fm(t.buyerTotalDai || (t.priceDai + t.feeDai), 2) + ' DAI</span><em class="gold">8.8% 费 ' + fm(t.feeDai, 2) + ' DAI</em></div>';
      }).join("") + '</div>' +
    '</section>';
  }

  function paint() {
    if (!A.isCurrent(rid)) return;
    pickDefaultCard();
    var activeEl = D.activeElement, focusId = activeEl && activeEl.id ? activeEl.id : "";
    var selStart = activeEl && typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : null;

    var activeGen = Number(CFG.activeGenesis || 8363);
    var claimedN = Number((st.stats && st.stats.totalClaimed) || 0);
    var claimPct = Math.min(100, Math.max(2, (claimedN / Math.max(1, activeGen)) * 100));
    var floorDai = st.listings.length ? Math.min.apply(null, st.listings.map(function (x) { return x.priceDai; })) : 0;

    var tabsHtml = '<div class="zd-tabs" id="zd-tabs">' +
      '<button type="button" data-t="airdrop"' + (st.tab === "airdrop" ? ' class="on"' : "") + '>资格与盲盒' + (st.elig && st.elig.unclaimedCount ? (' <em>' + st.elig.unclaimedCount + '</em>') : "") + '</button>' +
      '<button type="button" data-t="awaken"' + (st.tab === "awaken" ? ' class="on"' : "") + '>星座守护神与改名' + (st.cards.length ? (' <em>' + st.cards.length + '</em>') : "") + '</button>' +
      '<button type="button" data-t="market"' + (st.tab === "market" ? ' class="on"' : "") + '>8.8% 独立市场 <em>' + st.listings.length + '</em></button>' +
    '</div>';

    var noticeHtml = (st.toast ? '<div class="zd-toast">' + esc(st.toast) + '</div>' : "") +
      (st.errMsg ? '<div class="zd-err">' + esc(st.errMsg) + '</div>' : "");

    var bodyHtml = st.tab === "airdrop" ? renderAirdropTab() : (st.tab === "awaken" ? renderAwakenTab() : renderMarketTab());

    A.app.innerHTML = '<div class="zd-page" id="zd-root" data-nolang="1" data-zd-ver="' + esc(st.ver) + '" data-zd-art="' + esc(st.art) + '">' +
      renderStudioBar() + renderHero(activeGen, claimedN, claimPct, floorDai) + tabsHtml + noticeHtml + bodyHtml +
    '</div>';
    bindEvents();
    hydrateMediaAndTilt(A.app);
    if (focusId) {
      var el2 = gid(focusId);
      if (el2 && el2.focus) {
        el2.focus();
        if (selStart != null && el2.setSelectionRange) { try { el2.setSelectionRange(selStart, selStart); } catch (e) {} }
      }
    }
  }

  function bindEvents() {
    var on = function (id, fn) { var el = gid(id); if (el) el.onclick = fn; };
    var vSeg = gid("zd-ver-seg");
    if (vSeg) vSeg.onclick = function (e) {
      var b = hit(e, "button[data-ver]"); if (!b) return;
      var v = b.getAttribute("data-ver");
      if (v === st.ver) return;
      st.ver = v;
      try { localStorage.setItem("zdVer", v); } catch (err) {}
      var root = gid("zd-root");
      if (root) root.setAttribute("data-zd-ver", v);
      paint();
    };
    var aSeg = gid("zd-art-seg");
    if (aSeg) aSeg.onclick = function (e) {
      var b = hit(e, "button[data-art]"); if (!b) return;
      var a = b.getAttribute("data-art");
      if (a === st.art) return;
      st.art = a;
      try { localStorage.setItem("zdArt", a); } catch (err) {}
      paint();
    };
    on("zd-go-airdrop", function () { st.tab = "airdrop"; paint(); });
    on("zd-go-market", function () { st.tab = "market"; paint(); });
    on("zd-empty-air", function () { st.tab = "airdrop"; paint(); });
    on("zd-empty-mkt", function () { st.tab = "market"; paint(); });
    on("zd-reset", function () {
      if (!confirm("重置隐藏预览沙盒演示数据（恢复初始 12 枚市场挂单）？")) return;
      if (!st.pendingResetReqId) st.pendingResetReqId = mkReqId();
      apiReq("POST", "", { action: "reset_demo", gen: st.gen, reqId: st.pendingResetReqId }).then(function (r) {
        if (!A.isCurrent(rid)) return;
        if (r.ok && r.data && r.data.ok) {
          st.pendingResetReqId = "";
          var s = r.data.state;
          if (r.data.gen) st.gen = r.data.gen;
          st.cards = s.cards || []; st.renames = s.renames || {}; st.listings = s.listings || []; st.trades = s.trades || []; st.stats = s.stats || st.stats;
          st.selCardId = 0; st.sweepIds = {}; showToast("隐藏预览沙盒已重置");
          if (st.elig && st.elig.addr) checkEligibility(st.elig.addr);
        } else {
          if (r.status === 409) { st.pendingResetReqId = ""; return loadPage(rid); }
          showErr((r.data && r.data.error) || "重置失败");
        }
      }, function (e) { if (A.isCurrent(rid)) showErr("网络异常（可安全重试重置）：" + ((e && e.message) || e)); });
    });
    var hm = gid("zd-hero-morph");
    if (hm) hm.onclick = function (e) {
      var b = hit(e, "button[data-hm]"); if (!b) return;
      var want = b.getAttribute("data-hm") === "1";
      if (want === st.heroPatronus) return;
      st.heroMorphing = true; st.heroPatronus = want; paint();
      setTimeout(function () { if (A.isCurrent(rid)) { st.heroMorphing = false; paint(); } }, 780);
    };
    var hp = gid("zd-hero-pick");
    if (hp) hp.onclick = function (e) {
      var b = hit(e, "button[data-hz]"); if (!b) return;
      st.heroZodiac = b.getAttribute("data-hz"); paint();
    };
    var tabs = gid("zd-tabs");
    if (tabs) tabs.onclick = function (e) {
      var b = hit(e, "button[data-t]"); if (!b) return;
      st.tab = b.getAttribute("data-t"); st.errMsg = ""; paint();
    };
    var wIn = gid("zd-w-in");
    if (wIn) {
      wIn.oninput = function () { st.walletInput = wIn.value; };
      wIn.onkeydown = function (e) { if (e.key === "Enter") checkEligibility(wIn.value); };
    }
    on("zd-chk-go", function () { checkEligibility(st.walletInput); });
    on("zd-conn-w", function () {
      if (!A.wallets || !A.wallets.choose) return showErr("未检测到浏览器钱包，可直接输入 0x 地址核验");
      A.wallets.choose().then(function (p) { return A.wallets.ask(p, { method: "eth_requestAccounts" }); }).then(function (ac) {
        var a = lc(ac && ac[0]);
        if (isAddr(a)) { st.connectedWallet = a; st.walletInput = a; checkEligibility(a); }
      }).catch(function (e) { showErr((e && e.message) || "钱包连接已取消"); });
    });
    qsa("[data-demo-w]").forEach(function (b) { b.onclick = function () { checkEligibility(b.getAttribute("data-demo-w")); }; });
    on("zd-claim-all", function () { doClaim([]); });
    qsa("[data-claim-one]").forEach(function (b) { b.onclick = function () { doClaim([b.getAttribute("data-claim-one")]); }; });
    qsa("[data-go-aw]").forEach(function (b) { b.onclick = function () { st.selCardId = Number(b.getAttribute("data-go-aw")); st.tab = "awaken"; paint(); }; });
    qsa("[data-go-mkt]").forEach(function (b) { b.onclick = function () { st.tab = "market"; paint(); }; });
    qsa("[data-open-list]").forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); openListModal(Number(b.getAttribute("data-open-list"))); }; });
    qsa("[data-pick-card]").forEach(function (b) { b.onclick = function () { st.selCardId = Number(b.getAttribute("data-pick-card")); paint(); }; });
    var sg = gid("zd-sign-grid");
    if (sg) sg.onclick = function (e) {
      var b = hit(e, "[data-sign]"); if (!b) return;
      st.selSign = b.getAttribute("data-sign");
      st.signBurst = true; paint();
      setTimeout(function () { if (A.isCurrent(rid)) { st.signBurst = false; paint(); } }, 440);
    };
    on("zd-do-awaken", doAwaken);
    var rg = gid("zd-rn-gen"); if (rg) rg.onchange = function () { st.renameGenNo = Number(rg.value); paint(); };
    var ri = gid("zd-rn-in"); if (ri) ri.oninput = function () { st.renameInput = ri.value; paint(); };
    on("zd-do-rename", doRename);
    on("zd-mob-flt", function () { st.mobFilterOpen = !st.mobFilterOpen; paint(); });
    on("zd-mkt-list-btn", function () { openListModal(0); });
    var rb = gid("zd-rar-bar");
    if (rb) rb.onclick = function (e) {
      var b = hit(e, "button[data-rar]");
      if (b) { st.fRarity = b.getAttribute("data-rar"); paint(); }
    };
    on("zd-q-rename", function () { st.fStatus = st.fStatus === "has_rename" ? "all" : "has_rename"; paint(); });
    on("zd-q-pat", function () { st.fStatus = st.fStatus === "patronus" ? "all" : "patronus"; paint(); });
    on("zd-sw-clear", function () { st.sweepIds = {}; paint(); });
    on("zd-sw-top3", function () {
      var me = activeBuyerAddr();
      var picks = st.listings.filter(function (o) { return !o.isMine && lc(o.seller) !== me; }).slice().sort(function (a, b) { return a.priceDai - b.priceDai; }).slice(0, 3);
      st.sweepIds = {}; picks.forEach(function (o) { st.sweepIds[o.orderId] = true; }); paint();
    });
    on("zd-sw-go", doSweep);
    qsa("[data-sw-id]").forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var id = Number(b.getAttribute("data-sw-id"));
        if (st.sweepIds[id]) delete st.sweepIds[id]; else st.sweepIds[id] = true;
        paint();
      };
    });
    var fz = gid("zd-f-z"); if (fz) fz.onchange = function () { st.fZodiac = fz.value; paint(); };
    var fs = gid("zd-f-s"); if (fs) fs.onchange = function () { st.fSign = fs.value; paint(); };
    var fst = gid("zd-f-st"); if (fst) fst.onchange = function () { st.fStatus = fst.value; paint(); };
    var fso = gid("zd-f-sort"); if (fso) fso.onchange = function () { st.fSort = fso.value; paint(); };
    qsa("[data-open-ord]").forEach(function (el) {
      el.onclick = function (e) {
        e.stopPropagation();
        var oid = Number(el.getAttribute("data-open-ord"));
        var ord = st.listings.filter(function (x) { return x.orderId === oid; })[0];
        if (ord) openMarketTheater(ord);
      };
    });
    qsa("[data-copy]").forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        copyText(b.getAttribute("data-copy"));
        b.textContent = "已复制";
        setTimeout(function () { b.textContent = "复制"; }, 1400);
      };
    });
  }

  paint();
  if (st.walletInput) checkEligibility(st.walletInput);
}

A.pages["zodiac-preview"] = function (rid) { loadPage(rid); };
A.pages.zodiac = function (rid) { loadPage(rid); };
})();
