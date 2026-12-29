/* 🎮 AiLGNS 爆款小游戏大厅 · 宿主安全外壳（五语防VPN + 钱包三币充值 + 乐园币收银台 + 全球榜）
   本脚本只运行在主站 /play/ 页面，绝不暴露给沙箱 iframe 内的 AI 游戏代码。 */
(function () {
  "use strict";
  var d = document, root = d.documentElement;
  var PAGE = root.getAttribute("data-page") || "list";
  var SLUG = root.getAttribute("data-slug") || "";
  var TOK_ID = root.getAttribute("data-tok") || "";
  var PAGE_LANG = root.getAttribute("data-lang") || "zh";

  // 官方收款与三币合约地址写死校对（防任何篡改，与 lib/addresses.js 完全一致）
  var PAY_TO = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
  var TOK_ADDR = {
    dai: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14",
    ailgns: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb",
    lgns: "0x4d1d808a081fdac440703b3765fc61f8028c06b8"
  };
  var ANUBIS_HEX = "0x1a3a"; // 6714
  var ANUBIS_PARAMS = {
    chainId: ANUBIS_HEX,
    chainName: "Anubis Chain",
    nativeCurrency: { name: "DAI", symbol: "DAI", decimals: 18 },
    rpcUrls: ["https://rpc.anubispace.org", "https://rpc2.anubispace.org", "https://rpc3.anubispace.org"],
    blockExplorerUrls: ["https://ailgns.dev"]
  };

  // ---------- 1. 五语文案表 + 五地区防 VPN 自动识别（与全站 lang.js 完全一致） ----------
  var I18N = {
    zh: {
      brand: "AiLGNS 爆款游戏厅", home: "返回 OTC", hub: "游戏大厅",
      connect: "连接钱包", coins: "乐园币", recharge: "充值", freeGift: "连钱包送 50 体验币",
      first2x: "首充双倍", payTitle: "充值乐园币（全站游戏通用）",
      paySub: "支持 Anubis 链 DAI / AiLGNS / LGNS 任选支付，到账直充本账号，全站所有 AI 小游戏通用。仅限游戏内道具消费，不提现、不转赠。",
      chooseTok: "1. 选择支付币种（Anubis 链）", choosePack: "2. 选择充值档位",
      payBtn: "立即支付", paying: "正在呼起钱包…", checking: "交易已发出，正在核对链上到账…",
      paidOk: "充值成功！已到账 {n} 乐园币", buyTitle: "使用游戏道具",
      buyCost: "本次消耗", buyBal: "当前余额", buyNow: "确认使用", cancel: "取消",
      needWallet: "连钱包即送 50 免费体验币", needTopup: "余额不足，去充值（首充双倍）",
      noWallet: "未检测到浏览器钱包，请用 OKX / Bitget / TokenPocket / MetaMask 钱包打开本页",
      lbTitle: "🏆 本游戏全球榜", lbEmpty: "还没有上榜记录，连钱包玩一局抢占榜一！",
      fullscreen: "全屏", exitFs: "退出全屏", mute: "静音", unmute: "开声", share: "分享", copied: "链接已复制！",
      lgnsNote: "LGNS 按官方池价 5 折折算（与全站规则一致）", daiNote: "1 DAI 等值标价，0 滑点", ailNote: "按 AiLGNS/DAI 官方池实时价折算",
      signTip: "免费签名确认身份（0 Gas、不转账），首次即送 50 乐园币", welcomeToast: "🎉 欢迎！已免费赠送 50 乐园币体验金",
      scoreSaved: "🏆 新纪录已上传全球榜（第 {r} 名）", allCat: "全部", disabledMsg: "游戏板块正在全面重构升级中，原有小游戏已暂时隐藏，敬请期待全新战斗游戏！"
    },
    hant: {
      brand: "AiLGNS 爆款遊戲廳", home: "返回 OTC", hub: "遊戲大廳",
      connect: "連接錢包", coins: "樂園幣", recharge: "儲值", freeGift: "連錢包送 50 體驗幣",
      first2x: "首充雙倍", payTitle: "儲值樂園幣（全站遊戲通用）",
      paySub: "支援 Anubis 鏈 DAI / AiLGNS / LGNS 任選支付，到帳直充本帳號，全站所有 AI 小遊戲通用。僅限遊戲內道具消費，不提現、不轉贈。",
      chooseTok: "1. 選擇支付幣種（Anubis 鏈）", choosePack: "2. 選擇儲值檔位",
      payBtn: "立即支付", paying: "正在喚起錢包…", checking: "交易已發出，正在核對鏈上到帳…",
      paidOk: "儲值成功！已到帳 {n} 樂園幣", buyTitle: "使用遊戲道具",
      buyCost: "本次消耗", buyBal: "目前餘額", buyNow: "確認使用", cancel: "取消",
      needWallet: "連錢包即送 50 免費體驗幣", needTopup: "餘額不足，去儲值（首充雙倍）",
      noWallet: "未偵測到瀏覽器錢包，請用 OKX / Bitget / TokenPocket / MetaMask 錢包開啟本頁",
      lbTitle: "🏆 本遊戲全球榜", lbEmpty: "還沒有上榜紀錄，連錢包玩一局搶佔榜一！",
      fullscreen: "全螢幕", exitFs: "退出全螢幕", mute: "靜音", unmute: "開聲", share: "分享", copied: "連結已複製！",
      lgnsNote: "LGNS 按官方池價 5 折折算（與全站規則一致）", daiNote: "1 DAI 等值標價，0 滑點", ailNote: "按 AiLGNS/DAI 官方池即時價折算",
      signTip: "免費簽名確認身份（0 Gas、不轉帳），首次即送 50 樂園幣", welcomeToast: "🎉 歡迎！已免費贈送 50 樂園幣體驗金",
      scoreSaved: "🏆 新紀錄已上傳全球榜（第 {r} 名）", allCat: "全部", disabledMsg: "遊戲板塊正在全面重構升級中，原有小遊戲已暫時隱藏，敬請期待全新戰鬥遊戲！"
    },
    en: {
      brand: "AiLGNS AI Arcade", home: "Back to OTC", hub: "All Games",
      connect: "Connect Wallet", coins: "Coins", recharge: "Top Up", freeGift: "Connect for 50 Free Coins",
      first2x: "2× First Top-Up", payTitle: "Top Up Arcade Coins (Works in All Games)",
      paySub: "Pay with DAI, AiLGNS, or LGNS on Anubis Chain. Instant on-chain credit for power-ups, revives & leaderboards across every game. Non-withdrawable entertainment points.",
      chooseTok: "1. Select Token (Anubis Chain)", choosePack: "2. Select Coin Pack",
      payBtn: "Pay Now", paying: "Opening wallet…", checking: "Sent! Verifying on-chain receipt…",
      paidOk: "Success! +{n} Arcade Coins credited", buyTitle: "Use Power-Up",
      buyCost: "Cost", buyBal: "Balance", buyNow: "Use Now", cancel: "Cancel",
      needWallet: "Connect wallet for 50 free coins", needTopup: "Not enough coins — Top Up (2× Bonus)",
      noWallet: "No Web3 wallet detected. Open in OKX, Bitget, TokenPocket, or MetaMask.",
      lbTitle: "🏆 Global Leaderboard", lbEmpty: "No scores yet — connect wallet & claim #1!",
      fullscreen: "Fullscreen", exitFs: "Exit", mute: "Mute", unmute: "Sound", share: "Share", copied: "Link copied!",
      lgnsNote: "LGNS priced at 50% of DEX pool (standard site rate)", daiNote: "1:1 DAI pricing, 0 slippage", ailNote: "Live AiLGNS/DAI pool price",
      signTip: "Free 0-Gas signature to sign in & claim 50 free coins", welcomeToast: "🎉 Welcome! 50 free Arcade Coins added",
      scoreSaved: "🏆 New High Score! Rank #{r}", allCat: "All", disabledMsg: "The game hub is undergoing a full rebuild. Legacy mini-games are temporarily hidden while our new battle arena is in development."
    },
    ko: {
      brand: "AiLGNS AI 아케이드", home: "OTC 홈", hub: "전체 게임",
      connect: "지갑 연결", coins: "코인", recharge: "충전", freeGift: "지갑 연결 시 50코인 무료",
      first2x: "첫 충전 2배", payTitle: "아케이드 코인 충전 (모든 게임 공용)",
      paySub: "Anubis 체인 DAI / AiLGNS / LGNS로 즉시 충전하여 부활·아이템·랭킹에 사용하세요. 게임 전용 포인트이며 출금·양도는 불가합니다.",
      chooseTok: "1. 결제 토큰 선택 (Anubis 체인)", choosePack: "2. 충전 패키지 선택",
      payBtn: "지금 결제", paying: "지갑 여는 중…", checking: "전송 완료! 온체인 확인 중…",
      paidOk: "충전 완료! +{n} 코인 지급됨", buyTitle: "아이템 사용",
      buyCost: "비용", buyBal: "보유 잔액", buyNow: "바로 사용", cancel: "취소",
      needWallet: "지갑 연결하고 50 무료 코인 받기", needTopup: "잔액 부족 — 충전하기 (첫 충전 2배)",
      noWallet: "지갑이 감지되지 않았습니다. OKX / Bitget / TokenPocket / MetaMask에서 열어주세요.",
      lbTitle: "🏆 글로벌 랭킹", lbEmpty: "아직 기록이 없습니다. 첫 1위에 도전하세요!",
      fullscreen: "전체화면", exitFs: "닫기", mute: "음소거", unmute: "소리켜기", share: "공유", copied: "링크 복사됨!",
      lgnsNote: "LGNS는 공식 풀 시세의 50% 기준 적용", daiNote: "1:1 DAI 기준, 슬리피지 없음", ailNote: "AiLGNS/DAI 공식 풀 실시간 시세",
      signTip: "무료 서명(0 Gas)으로 로그인하고 50코인 받기", welcomeToast: "🎉 환영합니다! 50 무료 코인이 지급되었습니다",
      scoreSaved: "🏆 최고 기록 갱신! 글로벌 {r}위", allCat: "전체", disabledMsg: "게임 섹션이 전면 리뉴얼 중입니다. 기존 미니게임은 일시 숨김 처리되었으며 새로운 배틀 아레나로 곧 돌아옵니다."
    },
    hi: {
      brand: "AiLGNS AI आर्केड", home: "OTC होम", hub: "सभी गेम",
      connect: "वॉलेट कनेक्ट करें", coins: "कॉइन", recharge: "रिचार्ज", freeGift: "वॉलेट जोड़ें और 50 मुफ्त कॉइन पाएं",
      first2x: "पहला रिचार्ज 2×", payTitle: "आर्केड कॉइन रिचार्ज (सभी गेम में चलें)",
      paySub: "Anubis चेन पर DAI / AiLGNS / LGNS से तुरंत रिचार्ज करें। सभी AI गेम में रिवाइव और पावर-अप के लिए उपयोग करें। (निकासी योग्य नहीं)",
      chooseTok: "1. टोकन चुनें (Anubis चेन)", choosePack: "2. पैक चुनें",
      payBtn: "अभी भुगतान करें", paying: "वॉलेट खुल रहा है…", checking: "लेन-देन भेजा गया, ऑन-चेन सत्यापन जारी…",
      paidOk: "सफल! +{n} आर्केड कॉइन जोड़े गए", buyTitle: "पावर-अप उपयोग करें",
      buyCost: "लागत", buyBal: "बैलेंस", buyNow: "उपयोग करें", cancel: "रद्द करें",
      needWallet: "50 मुफ्त कॉइन के लिए वॉलेट जोड़ें", needTopup: "कॉइन कम हैं — रिचार्ज करें (2× बोनस)",
      noWallet: "कोई Web3 वॉलेट नहीं मिला। OKX / Bitget / TokenPocket / MetaMask में खोलें।",
      lbTitle: "🏆 ग्लोबल लीडरबोर्ड", lbEmpty: "अभी कोई स्कोर नहीं — वॉलेट जोड़ें और #1 बनें!",
      fullscreen: "फुलस्क्रीन", exitFs: "बाहर", mute: "म्यूट", unmute: "आवाज़", share: "शेयर", copied: "लिंक कॉपी हुआ!",
      lgnsNote: "LGNS की गणना आधिकारिक पूल कीमत के 50% पर होती है", daiNote: "1:1 DAI कीमत, 0 स्लिपेज", ailNote: "लाइव AiLGNS/DAI पूल कीमत",
      signTip: "मुफ्त 0-Gas साइन-इन और 50 मुफ्त कॉइन पाएं", welcomeToast: "🎉 स्वागत है! 50 मुफ्त आर्केड कॉइन मिले",
      scoreSaved: "🏆 नया उच्च स्कोर! रैंक #{r}", allCat: "सभी", disabledMsg: "गेम सेक्शन का पूरा रीबिल्ड चल रहा है। पुराने मिनी-गेम्स अस्थायी रूप से छिपा दिए गए हैं; नया बैटल एरीना जल्द आ रहा है।"
    }
  };

  function guessLang() {
    try {
      var ls = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""], i, s, tz = "", ua = "", off = null;
      try { tz = String(Intl.DateTimeFormat().resolvedOptions().timeZone || ""); } catch (e1) {}
      try { ua = String(navigator.userAgent || ""); } catch (e2) {}
      try { off = new Date().getTimezoneOffset(); } catch (e3) {}
      var tzCN = /^(?:Asia\/(?:Shanghai|Chongqing|Chungking|Harbin|Urumqi|Kashgar)|PRC)$/i.test(tz);
      var tzHant = /^Asia\/(?:Taipei|Hong_Kong|Macau|Macao)$/i.test(tz);
      var tzKR = /^Asia\/Seoul$/i.test(tz);
      var tzIN = /^Asia\/(?:Kolkata|Calcutta)$/i.test(tz);
      var cnApp = /MicroMessenger|MQQBrowser|\bQQ\/|DeBox|MiuiBrowser|HuaweiBrowser|HonorBrowser|HeyTapBrowser|VivoBrowser|OPPOBrowser|UCBrowser|Quark|baiduboxapp|DingTalk|WeCom|Alipay/i.test(ua);
      for (i = 0; i < ls.length; i++) {
        s = String(ls[i] || "").trim();
        if (!s) continue;
        if (/^zh-(?:hans|cn|sg)\b/i.test(s)) return "zh";
        if (/^zh-(?:hant|tw|hk|mo)\b/i.test(s)) return "hant";
        if (/^zh$/i.test(s)) return tzHant ? "hant" : "zh";
      }
      if (tzCN) return "zh";
      if (cnApp && off === -480 && !tzHant) return "zh";
      if (tzHant) return "hant";
      for (i = 0; i < ls.length; i++) if (/^ko\b/i.test(String(ls[i] || ""))) return "ko";
      if (tzKR) return "ko";
      for (i = 0; i < ls.length; i++) {
        s = String(ls[i] || "").trim();
        if (/^hi\b/i.test(s) || /^[a-z]{2,3}-in\b/i.test(s)) return "hi";
      }
      if (tzIN) return "hi";
      if (tz || /[a-z]/i.test(ls.join(""))) return "en";
    } catch (e) {}
    return "zh";
  }

  var LANG = PAGE_LANG;
  try {
    // 严格遵守 Google 多语种 SEO 规范：不基于 navigator.language/地区对已有 hreflang 的独立语种 URL 做自动 location.replace 重定向，
    // 避免英文爬虫访问 /play/<slug>/ 中文页时被强跳至 /play/en/<slug>/ 触发「站点地图网页会自动重定向」；
    // 仅在中文页原地支持已选繁体显示，其余语种由页面右上角语言切换栏与 <link rel="alternate" hreflang=...> 正常承接。
    var savedL = localStorage.getItem("ail:lang");
    if (PAGE_LANG === "zh" && savedL === "hant") LANG = "hant";
  } catch (e) {}

  function T(k, rep) {
    var s = (I18N[LANG] && I18N[LANG][k]) || I18N.zh[k] || k;
    if (rep) for (var rk in rep) s = s.replace("{" + rk + "}", String(rep[rk]));
    return s;
  }

  function esc(s) { return String(s || "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function shortAddr(a) { return a && a.length > 12 ? a.slice(0, 6) + "…" + a.slice(-4) : String(a || ""); }
  function todayBJ() { return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); }
  function pad64(hex) { return String(hex || "").replace(/^0x/i, "").toLowerCase().padStart(64, "0"); }
  function u256(v) { return BigInt(v).toString(16).padStart(64, "0"); }
  function utf8hex(str) {
    var b = unescape(encodeURIComponent(str)), h = "0x", i;
    for (i = 0; i < b.length; i++) h += b.charCodeAt(i).toString(16).padStart(2, "0");
    return h;
  }
  function beacon(e) { try { if (navigator.doNotTrack !== "1") navigator.sendBeacon("/api/hit?e=" + e); } catch (x) {} }

  // 统计
  try {
    var td = new Date().toISOString().slice(0, 10), first = localStorage.getItem("ailgns_play_first"), isRet = !!first && first < td;
    if (!first) localStorage.setItem("ailgns_play_first", td);
    if (PAGE === "list") beacon("g_pl");
    else if (PAGE === "game" && TOK_ID) { beacon("g_pe" + TOK_ID); beacon((isRet ? "g_pr" : "g_pn") + TOK_ID); }
  } catch (e) {}

  // ---------- 2. 钱包状态与 API 通信 ----------
  var state = {
    auth: null, // { addr, day, sig }
    coins: 0,
    firstBonus: true,
    packs: [{ id: "p1", dai: 1, coins: 100 }, { id: "p5", dai: 5, coins: 550 }, { id: "p20", dai: 20, coins: 2400 }, { id: "p50", dai: 50, coins: 6500 }],
    prices: { dai: 1, ailgns: null, lgns: null },
    board: [],
    selTok: "dai",
    selPack: "p5",
    pendingBuy: null,
    muted: false,
    eip6963: []
  };

  window.addEventListener("eip6963:announceProvider", function (ev) {
    if (ev && ev.detail && ev.detail.provider) state.eip6963.push(ev.detail);
  });
  try { window.dispatchEvent(new Event("eip6963:requestProvider")); } catch (e) {}

  try {
    var rawA = JSON.parse(localStorage.getItem("arc:auth") || "null");
    if (rawA && rawA.addr && rawA.sig && rawA.day) {
      var age = Date.now() - Date.parse(rawA.day + "T00:00:00+08:00");
      if (age >= -86400e3 && age < 6.5 * 86400e3) state.auth = rawA;
    }
  } catch (e) {}

  function getProvider() {
    if (state.eip6963.length) return state.eip6963[0].provider;
    if (window.ethereum) return window.ethereum;
    if (window.okxwallet) return window.okxwallet;
    if (window.bitkeep && window.bitkeep.ethereum) return window.bitkeep.ethereum;
    return null;
  }

  function toast(msg, kind) {
    var el = d.getElementById("arc-toast");
    if (!el) { el = d.createElement("div"); el.id = "arc-toast"; el.className = "arc-toast"; d.body.appendChild(el); }
    el.textContent = msg;
    el.className = "arc-toast show" + (kind ? " " + kind : "");
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove("show"); }, 3200);
  }

  function apiGet(url) { return fetch(url, { cache: "no-store" }).then(function (r) { return r.json(); }); }
  function apiPost(body) {
    return fetch("/api/arcade", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok && (!j || !j.needCoins)) throw new Error((j && j.error) || "请求失败"); return j; }); });
  }

  function readLocalSave() {
    if (!SLUG) return null;
    try { return JSON.parse(localStorage.getItem("ail_arc_save_" + SLUG) || "null"); } catch (e) { return null; }
  }
  function writeLocalSave(obj) {
    if (!SLUG || !obj) return;
    try { localStorage.setItem("ail_arc_save_" + SLUG, JSON.stringify(obj)); } catch (e) {}
  }
  function pushSaveToFrame() {
    var fr = d.getElementById("game");
    if (!fr || !fr.contentWindow || !state.save) return;
    try { fr.contentWindow.postMessage({ ailArcade: 1, type: "saveData", data: state.save }, "*"); } catch (x) {}
  }
  state.save = readLocalSave();

  function refreshState() {
    var u = state.auth ? state.auth.addr : "";
    var url = "/api/arcade?" + (u ? "u=" + encodeURIComponent(u) + "&" : "") + (SLUG ? "g=" + encodeURIComponent(SLUG) : "");
    return apiGet(url).then(function (j) {
      if (!j || j.error) return;
      if (j.packs && j.packs.length) state.packs = j.packs;
      if (j.prices) state.prices = j.prices;
      if (j.user) {
        state.coins = j.user.coins || 0;
        state.firstBonus = !!j.user.firstBonus;
      }
      if (j.save && typeof j.save === "object") {
        var loc = state.save;
        var cloudTs = Number(j.save._ts || 0), locTs = Number((loc && loc._ts) || 0);
        if (!loc || cloudTs >= locTs) {
          state.save = j.save;
          writeLocalSave(j.save);
          pushSaveToFrame();
        }
      }
      if (Array.isArray(j.board)) state.board = j.board;
      paintTopWallet();
      paintBoard();
    }).catch(function () {});
  }

  function ensureAnubis(eth) {
    function errStr(e) { return !e ? "" : typeof e === "string" ? e : String(e.message || e.reason || (e.data && e.data.message) || (e.error && e.error.message) || ""); }
    function errCode(e) { return !e || typeof e !== "object" ? NaN : Number(e.code !== undefined ? e.code : (e.error ? e.error.code : (e.data && e.data.originalError ? e.data.originalError.code : NaN))); }
    function isRej(e) { return !!e && (errCode(e) === 4001 || /user reject|user denied|rejected the request|\bcancell?ed\b|\bcancel\b|用户拒绝|已拒绝|已取消|拒绝了/i.test(errStr(e))); }
    function isPend(e) { return !!e && (errCode(e) === -32002 || /already pending|already in progress/i.test(errStr(e))); }
    function isAnubis(cid) {
      if (cid === null || cid === undefined || cid === "") return false;
      var n = typeof cid === "string" && /^0x/i.test(cid.trim()) ? parseInt(cid.trim(), 16) : Number(cid);
      return n === 6714;
    }
    return eth.request({ method: "eth_chainId" }).catch(function () { return null; }).then(function (cid) {
      if (isAnubis(cid)) return;
      return eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: ANUBIS_HEX }] }).catch(function (err) {
        if (isRej(err) || isPend(err)) throw err;
        var pMin = { chainId: ANUBIS_HEX, chainName: "Anubis", nativeCurrency: { name: "DAI", symbol: "DAI", decimals: 18 }, rpcUrls: ["https://rpc.anubispace.org"] };
        return eth.request({ method: "wallet_addEthereumChain", params: [ANUBIS_PARAMS] }).catch(function (e2) {
          if (isRej(e2) || isPend(e2)) throw e2;
          return eth.request({ method: "wallet_addEthereumChain", params: [pMin] });
        }).then(function () {
          return new Promise(function (ok) { setTimeout(ok, 350); });
        }).then(function () {
          return eth.request({ method: "eth_chainId" }).catch(function () { return null; });
        }).then(function (afterCid) {
          if (isAnubis(afterCid)) return;
          return eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: ANUBIS_HEX }] });
        });
      });
    });
  }

  // 欧易（OKX）在 Anubis 上签名 / 付款前会弹「请确认使用的网络是否正确」：先明确要一次 Anubis 再签（和主站 wallets.js 的 sayNet 同一个办法，2026-12-27）。
  // 只对欧易、只在钱包已经停在 Anubis 时做；拒绝、报错、4 秒不回话都照样往下走
  function sayNet(eth) {
    var okx = false; try { okx = !!(eth && (eth.isOkxWallet || eth.isOKExWallet || eth === window.okxwallet)) || /OKApp|OKEx/i.test(navigator.userAgent || ""); } catch (e) {}
    if (!okx) return Promise.resolve();
    var quiet = function (m, ms) { return Promise.race([Promise.resolve().then(function () { return eth.request(m); }), new Promise(function (ok) { setTimeout(ok, ms); })]).catch(function () { return null; }); };
    return quiet({ method: "eth_chainId" }, 2500).then(function (id) { return Number(id) === 6714 ? quiet({ method: "wallet_switchEthereumChain", params: [{ chainId: ANUBIS_HEX }] }, 4000) : null; });
  }

  function connectAndSign() {
    var eth = getProvider();
    if (!eth) { toast(T("noWallet"), "err"); return Promise.reject(new Error("no_wallet")); }
    return eth.request({ method: "eth_requestAccounts" }).then(function (accs) {
      var addr = String((accs && accs[0]) || "").toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(addr)) throw new Error("未拿到钱包地址");
      var day = todayBJ();
      var msg = "AiLGNS Arcade\nWallet: " + addr + "\nSign to save coins & scores (0 Gas, no transfer).\nDate: " + day;
      toast(T("signTip"));
      return sayNet(eth).then(function () { return eth.request({ method: "personal_sign", params: [utf8hex(msg), addr] }); }).catch(function () {
        return eth.request({ method: "personal_sign", params: [msg, addr] });
      }).then(function (sig) {
        return apiPost({ act: "login", addr: addr, day: day, sig: sig }).then(function (res) {
          state.auth = { addr: addr, day: day, sig: sig };
          try { localStorage.setItem("arc:auth", JSON.stringify(state.auth)); } catch (e) {}
          state.coins = res.coins || 0;
          state.firstBonus = !!res.firstBonus;
          if (res.welcome) toast(T("welcomeToast"), "ok");
          paintTopWallet();
          refreshState();
          return state.auth;
        });
      });
    }).catch(function (err) {
      if (err && err.message !== "no_wallet") toast(String((err && err.message) || err), "err");
      throw err;
    });
  }

  // ---------- 3. 顶部工具栏（钱包余额 + 充值入口 + 五语切换） ----------
  function paintTopWallet() {
    var box = d.getElementById("arc-wal-bar");
    if (!box) return;
    if (state.auth) {
      box.innerHTML =
        '<span class="arc-bal" id="arc-bal-pill">🪙 <b>' + state.coins + '</b> <small>' + esc(T("coins")) + '</small></span>' +
        '<button type="button" class="arc-btn arc-btn-p" id="arc-topup-btn">' + esc(T("recharge")) + (state.firstBonus ? ' <em>×2</em>' : '') + '</button>' +
        '<span class="arc-addr">' + esc(shortAddr(state.auth.addr)) + '</span>';
      d.getElementById("arc-topup-btn").onclick = openRechargeModal;
      d.getElementById("arc-bal-pill").onclick = openRechargeModal;
    } else {
      box.innerHTML =
        '<button type="button" class="arc-btn arc-btn-p" id="arc-conn-btn">🎁 ' + esc(T("freeGift")) + '</button>';
      d.getElementById("arc-conn-btn").onclick = function () { connectAndSign().catch(function () {}); };
    }
  }

  function mountLangBar() {
    var sw = d.getElementById("arc-lang-sw");
    if (!sw) return;
    var langs = [["zh", "简体"], ["hant", "繁體"], ["en", "EN"], ["ko", "한국어"], ["hi", "हिन्दी"]];
    sw.innerHTML = langs.map(function (x) {
      return '<button type="button" data-l="' + x[0] + '"' + (x[0] === LANG ? ' class="on"' : '') + '>' + x[1] + '</button>';
    }).join("");
    sw.onclick = function (e) {
      var b = e.target && e.target.closest("button[data-l]");
      if (!b) return;
      var nl = b.getAttribute("data-l");
      try { localStorage.setItem("ail:lang", nl); } catch (err) {}
      if (nl === "zh" || nl === "hant") {
        var dest = PAGE === "game" && SLUG ? "/play/" + SLUG + "/" : "/play/";
        location.href = dest;
      } else {
        var dest2 = PAGE === "game" && SLUG ? "/play/" + nl + "/" + SLUG + "/" : "/play/" + nl + "/";
        location.href = dest2;
      }
    };
  }

  // ---------- 4. 三币充值收银台弹窗（DAI / AiLGNS / LGNS） ----------
  function openRechargeModal() {
    var ov = d.getElementById("arc-modal");
    if (!ov) { ov = d.createElement("div"); ov.id = "arc-modal"; ov.className = "arc-ov"; d.body.appendChild(ov); }
    ov.hidden = false;

    function render() {
      var tokNote = state.selTok === "lgns" ? T("lgnsNote") : state.selTok === "ailgns" ? T("ailNote") : T("daiNote");
      var pxStr = function (tk) {
        if (tk === "dai") return "1:1";
        var p = state.prices && state.prices[tk];
        return p ? ("≈ $" + p) : "";
      };
      var pack = state.packs.find(function (x) { return x.id === state.selPack; }) || state.packs[1];
      var estTok = "";
      if (state.selTok === "dai") estTok = pack.dai + " DAI";
      else if (state.prices[state.selTok]) {
        var num = pack.dai / state.prices[state.selTok];
        estTok = "≈ " + (state.selTok === "ailgns" ? num.toFixed(4) : num.toFixed(2)) + " " + (state.selTok === "ailgns" ? "AiLGNS" : "LGNS");
      }

      ov.innerHTML =
        '<div class="arc-dlg" role="dialog" aria-modal="true">' +
          '<div class="arc-dlg-hd"><h3>🪙 ' + esc(T("payTitle")) + '</h3><button type="button" class="arc-x" id="arc-mx">✕</button></div>' +
          '<p class="arc-dlg-sub">' + esc(T("paySub")) + '</p>' +
          '<div class="arc-sec-lbl">' + esc(T("chooseTok")) + '</div>' +
          '<div class="arc-toks">' +
            [["dai", "DAI"], ["ailgns", "AiLGNS"], ["lgns", "LGNS"]].map(function (t) {
              return '<button type="button" data-tk="' + t[0] + '"' + (state.selTok === t[0] ? ' class="on"' : '') + '><b>' + t[1] + '</b><small>' + esc(pxStr(t[0])) + '</small></button>';
            }).join("") +
          '</div>' +
          '<div class="arc-note">' + esc(tokNote) + '</div>' +
          '<div class="arc-sec-lbl">' + esc(T("choosePack")) + '</div>' +
          '<div class="arc-packs">' +
            state.packs.map(function (p) {
              var bonusC = state.firstBonus ? p.coins * 2 : p.coins;
              return '<button type="button" data-pk="' + p.id + '"' + (state.selPack === p.id ? ' class="on"' : '') + '>' +
                (state.firstBonus ? '<span class="arc-tag">' + esc(T("first2x")) + '</span>' : '') +
                '<b>🪙 ' + bonusC + '</b>' +
                '<small>' + p.dai + ' DAI' + (state.firstBonus ? ' (<s>' + p.coins + '</s>)' : '') + '</small>' +
              '</button>';
            }).join("") +
          '</div>' +
          '<div class="arc-dlg-st" id="arc-pay-st"></div>' +
          '<button type="button" class="arc-pay-go" id="arc-pay-go">' + esc(T("payBtn")) + (estTok ? ' · ' + esc(estTok) : '') + '</button>' +
        '</div>';

      ov.onclick = function (e) { if (e.target === ov) ov.hidden = true; };
      d.getElementById("arc-mx").onclick = function () { ov.hidden = true; };
      Array.prototype.forEach.call(ov.querySelectorAll("[data-tk]"), function (b) {
        b.onclick = function () { state.selTok = b.getAttribute("data-tk"); render(); };
      });
      Array.prototype.forEach.call(ov.querySelectorAll("[data-pk]"), function (b) {
        b.onclick = function () { state.selPack = b.getAttribute("data-pk"); render(); };
      });
      d.getElementById("arc-pay-go").onclick = doRecharge;
    }

    function doRecharge() {
      var btn = d.getElementById("arc-pay-go"), stEl = d.getElementById("arc-pay-st");
      var eth = getProvider();
      if (!eth) { stEl.textContent = T("noWallet"); return; }
      btn.disabled = true;
      stEl.textContent = T("paying");
      var me = "", q = null;
      (state.auth ? Promise.resolve(state.auth) : connectAndSign())
        .then(function (a) { me = a.addr; return ensureAnubis(eth); })
        .then(function () { return apiPost({ act: "quote", pack: state.selPack, tk: state.selTok }); })
        .then(function (quote) {
          q = quote;
          // 严格前端防篡改校验：收款地址与合约地址必须与代码硬编码一致
          if (String(q.payTo).toLowerCase() !== PAY_TO || String(q.token).toLowerCase() !== TOK_ADDR[state.selTok] || !/^[0-9a-f]{28,32}$/.test(q.tag)) {
            throw new Error("报价安全核对未通过，已拦截付款");
          }
          var data = "0xa9059cbb" + pad64(q.payTo) + u256(q.amount) + q.tag;
          stEl.textContent = T("paying") + " (" + q.show + " " + q.sym + ")";
          return eth.request({ method: "eth_call", params: [{ from: me, to: q.token, data: data }, "latest"] })
            .catch(function () { throw new Error(q.sym + " 余额不足（需 " + q.show + "），或缺少少量 DAI 付 Gas"); })
            .then(function () { return sayNet(eth); })
            .then(function () { return eth.request({ method: "eth_sendTransaction", params: [{ from: me, to: q.token, data: data }] }); });
        })
        .then(function (txHash) {
          stEl.textContent = T("checking");
          var tries = 0;
          return new Promise(function (resolve, reject) {
            function poll() {
              tries++;
              apiPost({ act: "recharge", tx: txHash }).then(function (res) {
                if (res && res.ok) return resolve(res);
                if (tries < 20) setTimeout(poll, 2200);
                else reject(new Error("链上确认较慢，请稍后刷新查看余额"));
              }).catch(function (err) {
                if (tries < 20 && /查不到|稍等|确认/.test(String(err.message || ""))) setTimeout(poll, 2200);
                else reject(err);
              });
            }
            setTimeout(poll, 2000);
          });
        })
        .then(function (res) {
          state.coins = res.coins;
          state.firstBonus = false;
          paintTopWallet();
          toast(T("paidOk", { n: res.credited }), "ok");
          ov.hidden = true;
          if (state.pendingBuy) openBuyModal(state.pendingBuy);
        })
        .catch(function (err) {
          stEl.textContent = String((err && err.message) || err);
          btn.disabled = false;
        });
    }
    render();
  }

  // ---------- 5. 游戏内道具消费确认弹窗（拦截沙箱 postMessage） ----------
  function openBuyModal(req) {
    state.pendingBuy = req;
    var ov = d.getElementById("arc-buy-modal");
    if (!ov) { ov = d.createElement("div"); ov.id = "arc-buy-modal"; ov.className = "arc-ov"; d.body.appendChild(ov); }
    ov.hidden = false;

    function resolveGame(ok) {
      ov.hidden = true;
      state.pendingBuy = null;
      var fr = d.getElementById("game");
      try { if (fr && fr.contentWindow) fr.contentWindow.postMessage({ ailArcade: 1, type: "buyResult", reqId: req.reqId, ok: !!ok, balance: state.coins }, "*"); } catch (e) {}
    }

    function render() {
      var hasWallet = !!state.auth;
      var enough = hasWallet && state.coins >= req.cost;
      ov.innerHTML =
        '<div class="arc-dlg arc-dlg-sm" role="dialog" aria-modal="true">' +
          '<div class="arc-dlg-hd"><h3>⚡ ' + esc(T("buyTitle")) + '</h3><button type="button" class="arc-x" id="arc-bx">✕</button></div>' +
          '<div class="arc-buy-card">' +
            '<div class="arc-buy-name">' + esc(req.label) + '</div>' +
            '<div class="arc-buy-row"><span>' + esc(T("buyCost")) + '</span><b>🪙 ' + req.cost + '</b></div>' +
            (hasWallet ? '<div class="arc-buy-row"><span>' + esc(T("buyBal")) + '</span><b>🪙 ' + state.coins + '</b></div>' : '') +
          '</div>' +
          '<div class="arc-dlg-st" id="arc-buy-st"></div>' +
          '<div class="arc-buy-acts">' +
            '<button type="button" class="arc-btn" id="arc-buy-no">' + esc(T("cancel")) + '</button>' +
            (enough
              ? '<button type="button" class="arc-btn arc-btn-p" id="arc-buy-yes">' + esc(T("buyNow")) + ' (-' + req.cost + ' 🪙)</button>'
              : hasWallet
                ? '<button type="button" class="arc-btn arc-btn-p" id="arc-buy-topup">' + esc(T("needTopup")) + '</button>'
                : '<button type="button" class="arc-btn arc-btn-p" id="arc-buy-conn">🎁 ' + esc(T("needWallet")) + '</button>') +
          '</div>' +
        '</div>';

      d.getElementById("arc-bx").onclick = function () { resolveGame(false); };
      d.getElementById("arc-buy-no").onclick = function () { resolveGame(false); };
      ov.onclick = function (e) { if (e.target === ov) resolveGame(false); };

      var btnConn = d.getElementById("arc-buy-conn");
      if (btnConn) btnConn.onclick = function () { connectAndSign().then(render).catch(function () {}); };
      var btnTopup = d.getElementById("arc-buy-topup");
      if (btnTopup) btnTopup.onclick = function () { ov.hidden = true; openRechargeModal(); };
      var btnYes = d.getElementById("arc-buy-yes");
      if (btnYes) btnYes.onclick = function () {
        btnYes.disabled = true;
        apiPost({ act: "buy", addr: state.auth.addr, day: state.auth.day, sig: state.auth.sig, game: SLUG, item: req.item, cost: req.cost, label: req.label })
          .then(function (res) {
            if (res && res.ok) {
              state.coins = res.balance;
              paintTopWallet();
              resolveGame(true);
            } else if (res && res.needCoins) {
              state.coins = res.balance || 0;
              paintTopWallet();
              render();
            } else {
              throw new Error((res && res.error) || "扣币失败");
            }
          }).catch(function (err) {
            var st = d.getElementById("arc-buy-st");
            if (st) st.textContent = String((err && err.message) || err);
            btnYes.disabled = false;
          });
      };
    }
    render();
  }

  // ---------- 6. 全球排行榜 ----------
  function paintBoard() {
    var box = d.getElementById("arc-lb");
    if (!box) return;
    var rows = state.board || [];
    if (!rows.length) {
      box.innerHTML = '<h3>' + esc(T("lbTitle")) + '</h3><div class="arc-lb-empty">' + esc(T("lbEmpty")) + '</div>';
      return;
    }
    var medals = ["🥇", "🥈", "🥉"];
    box.innerHTML = '<h3>' + esc(T("lbTitle")) + '</h3><ol class="arc-lb-list">' +
      rows.slice(0, 15).map(function (r, i) {
        var name = r.n || shortAddr(r.a);
        return '<li><span class="rk">' + (medals[i] || (i + 1)) + '</span><span class="nm">' + esc(name) + '</span><b class="sc">' + Number(r.s).toLocaleString() + '</b></li>';
      }).join("") + '</ol>';
  }

  // ---------- 7. 游戏页沙箱绑定 + 全屏 / 静音 / 分享 + 大厅分类筛选 ----------
  function bootGamePage() {
    var frame = d.getElementById("game"), stage = d.getElementById("stage");
    if (!frame || !stage) return;

    // 查控制开关
    fetch("/play/control.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (c) {
      if (c && (c.hideAll || (c.disabled && c.disabled[SLUG]))) {
        stage.innerHTML = '<div class="gone" style="padding:48px 20px;text-align:center"><p style="font-size:18px;font-weight:800;margin:0 0 12px">⚔️ ' + esc(T("disabledMsg")) + '</p><a href="/" style="display:inline-block;padding:10px 22px;border-radius:12px;background:#7c3aed;color:#fff;font-weight:700;text-decoration:none">' + esc(T("home")) + '</a></div>';
        return;
      }
      var src = frame.getAttribute("data-src") || "";
      frame.src = src + (src.indexOf("?") >= 0 ? "&" : "?") + "lang=" + encodeURIComponent(LANG);
    });

    var started = false, bestSent = 0, saveTimer = null;
    window.addEventListener("message", function (e) {
      if (!frame.contentWindow || e.source !== frame.contentWindow) return;
      var m = e.data;
      if (!m || m.ailArcade !== 1) return;
      if (m.type === "ready") {
        try { frame.contentWindow.postMessage({ ailArcade: 1, type: "lang", lang: LANG }, "*"); } catch (x) {}
        if (state.save) pushSaveToFrame();
      } else if (m.type === "save" && m.data && typeof m.data === "object") {
        var payload = Object.assign({}, m.data, { _ts: Date.now() });
        state.save = payload;
        writeLocalSave(payload);
        if (state.auth) {
          clearTimeout(saveTimer);
          saveTimer = setTimeout(function () {
            apiPost({ act: "save", addr: state.auth.addr, day: state.auth.day, sig: state.auth.sig, game: SLUG, data: state.save }).catch(function () {});
          }, 900);
        }
      } else if (m.type === "start" && !started) {
        started = true;
        if (TOK_ID) beacon("g_ps" + TOK_ID);
      } else if (m.type === "buy") {
        openBuyModal({ reqId: m.reqId, item: m.item, cost: Math.max(1, Math.floor(Number(m.cost) || 10)), label: m.label || m.item });
      } else if (m.type === "score") {
        var sc = Math.floor(Number(m.score) || 0);
        if (state.auth && sc > 0 && (m.final || sc > bestSent + 200)) {
          bestSent = Math.max(bestSent, sc);
          apiPost({ act: "score", addr: state.auth.addr, day: state.auth.day, sig: state.auth.sig, game: SLUG, score: sc })
            .then(function (res) {
              if (res && res.ok && res.rank && m.final) toast(T("scoreSaved", { r: res.rank }), "ok");
              refreshState();
            }).catch(function () {});
        }
      }
    });

    var fsBtn = d.getElementById("arc-fs-btn");
    if (fsBtn) {
      fsBtn.onclick = function () {
        var on = stage.classList.toggle("fs");
        fsBtn.textContent = on ? ("✕ " + T("exitFs")) : ("⛶ " + T("fullscreen"));
        d.body.classList.toggle("arc-fs-lock", on);
      };
    }
    var muBtn = d.getElementById("arc-mute-btn");
    if (muBtn) {
      muBtn.onclick = function () {
        state.muted = !state.muted;
        muBtn.textContent = state.muted ? ("🔇 " + T("unmute")) : ("🔊 " + T("mute"));
        try { if (frame.contentWindow) frame.contentWindow.postMessage({ ailArcade: 1, type: "mute", muted: state.muted }, "*"); } catch (x) {}
      };
    }
    var shBtn = d.getElementById("arc-share-btn");
    if (shBtn) {
      shBtn.onclick = function () {
        var u = location.href;
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(function () { toast(T("copied"), "ok"); }).catch(function () {});
        else toast(T("copied"), "ok");
      };
    }
  }

  function bootHubFilters() {
    var bar = d.getElementById("arc-cats");
    // 检查全局隐藏开关：全面重构期隐藏全部旧游戏卡片（不删源码）
    fetch("/play/control.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (c) {
      if (!c) return;
      if (c.hideAll) {
        if (bar) { bar.hidden = true; bar.style.display = "none"; }
        Array.prototype.forEach.call(d.querySelectorAll(".hero, .cats, .grid, .gcard, .ggrid, .hero-stat, .arc-featured"), function (el) {
          el.hidden = true;
          el.style.display = "none";
        });
        var wrap = d.querySelector(".wrap") || d.querySelector("main") || d.body;
        var nav = wrap.querySelector(".top");
        var box = d.createElement("section");
        box.className = "gone";
        box.style.cssText = "max-width:560px;margin:48px auto;padding:34px 24px;border-radius:20px;text-align:center;background:rgba(255,255,255,0.94);border:1px solid rgba(124,58,237,0.18);box-shadow:0 12px 36px rgba(45,25,95,0.08)";
        box.innerHTML = '<div style="font-size:40px;margin-bottom:10px">⚔️</div><h2 style="margin:0 0 10px;font-size:20px;color:#1e1b4b">' + esc(T("brand")) + '</h2><p style="margin:0 0 20px;font-size:14.5px;line-height:1.65;color:#475569">' + esc(T("disabledMsg")) + '</p><a href="/" style="display:inline-block;padding:11px 24px;border-radius:12px;background:linear-gradient(135deg,#7c3aed,#4f46e5);color:#fff;font-weight:800;text-decoration:none">' + esc(T("home")) + ' →</a>';
        if (nav && nav.nextSibling) wrap.insertBefore(box, nav.nextSibling);
        else wrap.appendChild(box);
        return;
      }
      if (c.disabled) {
        Array.prototype.forEach.call(d.querySelectorAll(".gcard"), function (card) {
          var a = card.querySelector("a[href]");
          if (!a) return;
          var m = /\/play\/(?:(?:en|ko|hi)\/)?([^\/?#]+)/.exec(a.getAttribute("href") || "");
          if (m && c.disabled[m[1]]) card.hidden = true;
        });
      }
    });
    if (!bar) return;
    bar.onclick = function (e) {
      var b = e.target && e.target.closest("button[data-cat]");
      if (!b) return;
      var cat = b.getAttribute("data-cat");
      Array.prototype.forEach.call(bar.querySelectorAll("button"), function (x) { x.classList.toggle("on", x === b); });
      Array.prototype.forEach.call(d.querySelectorAll(".gcard"), function (c) {
        c.hidden = cat !== "all" && c.getAttribute("data-cat") !== cat;
      });
    };
  }

  mountLangBar();
  paintTopWallet();
  refreshState();
  if (PAGE === "game") bootGamePage();
  else bootHubFilters();
})();
