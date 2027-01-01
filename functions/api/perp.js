// ⚡ 非托管永续合约数据与直充路由接口（/api/perp）
// 1. 只读行情与账户状态代理自 Hyperliquid 官方公开 /info 接口（边缘缓存加速，减轻客户端请求）
// 2. 自动检测平台 Builder 收款钱包（0xedb9...b1e6）在 Hyperliquid 的净值：≥ 100 USDC 自动启用 0.1% Builder 分润（协议上限，双边 0.2%）
// 3. 一键直充（BSC / Polygon USDT、Arbitrum / Base USDC → Hyperliquid 保证金）原经 Relay 报价；2027-01-01 因 Relay 被盗事件已全局硬熔断
// 4. 绝不触碰用户私钥；所有下单/撤单/杠杆/提现签名均在客户浏览器本地完成并直连 Hyperliquid

const RELAY_PAUSED = true;
const RELAY_PAUSE_MSG = "第三方跨链协议 Relay 发生安全事件，为保护资金安全已紧急暂停 Relay 相关充值与快提通道。请改用「Arbitrum 官方桥」充提；已有仓位与开平仓交易 100% 不受影响。";

const HL_INFO = "https://api.hyperliquid.xyz/info";
const RELAY_QUOTE_V3 = "https://api.relay.link/quote/v3";
const RELAY_AUTH = "https://api.relay.link/authorize";
const RELAY_STATUS = "https://api.relay.link/intents/status/v3";
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const DEAD_ADDR = "0x000000000000000000000000000000000000dead";
const HL_PERP_USDC_CUR = "0x00000000000000000000000000000000";

const BUILDER_ADDR = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
const GALE_DEST_CONTRACT = "0xc615f91a31791f1bf4ac7f7fdc60525bf1804186";
const ANUBIS_DAI_ADDR = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
const HL_USDC_TOKEN = "USDC:0x6d1e7cde53ba9467b783cb7c530ce054";
const RELAY_APP_FEE_BPS = "30"; // 30 bps = 0.3%（全站永续充提统一服务费，与全网聚合闪兑 0.3% 一致，由 Relay 原生结算至收款钱包，客户免多签）
const BUILDER_FEE_TENTHS_BPS = 100; // 100 = 10 bps = 0.1%（Hyperliquid 协议最高上限，开平仓双边 0.2%）
const BUILDER_FEE_RATE = "0.1%";
const RELAY_AUTH_CHAINS = new Set([1, 137, 56, 42161, 8453]); // Relay /authorize 实测支持的签名链 ID
const BUILDER_MIN_EQUITY = 100; // Hyperliquid 协议要求 Builder 合约账户 ≥ 100 USDC

const HOT_ORDER = [
  "BTC", "ETH", "SOL", "HYPE", "BNB", "XRP", "DOGE", "SUI", "PAXG",
  "AVAX", "LINK", "AAVE", "ADA", "ARB", "OP", "UNI", "LTC", "TRX",
  "kPEPE", "WIF", "TRUMP", "ENA", "NEAR", "APT", "TON", "ONDO"
];
const HOT_RANK = {};
for (let i = 0; i < HOT_ORDER.length; i++) HOT_RANK[HOT_ORDER[i]] = i;

const DEPOSIT_TOKENS = {
  bsc: {
    chainId: 56,
    tokens: {
      USDT: { addr: "0x55d398326f99059ff775485246999027b3197955", dec: 18 },
      USDC: { addr: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", dec: 18 },
    },
  },
  polygon: {
    chainId: 137,
    tokens: {
      USDT: { addr: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", dec: 6 },
      USDC: { addr: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", dec: 6 },
      LGNS: { addr: "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01", dec: 9, minAmt: 25, maxAmt: 5000000 },
    },
  },
  arbitrum: {
    chainId: 42161,
    tokens: {
      USDC: { addr: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", dec: 6 },
      USDT: { addr: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", dec: 6 },
    },
  },
  base: {
    chainId: 8453,
    tokens: {
      USDC: { addr: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", dec: 6 },
    },
  },
};

// 2027-01-01：RelayDepository (0x4cd00e387622c35bddb9b4c962c136462338bc31) 发生安全被盗事件，
// 停用期间清空全部 Relay 路由与 Hyperliquid 金库白名单（双保险拦截，绝不向任何 Relay 合约发起新资金交互）
const RELAY_ROUTERS = new Set([]);

const RELAY_HL_DEPOSITORIES = new Set([]);

const IV_MS = {
  "1m": 60e3,
  "5m": 300e3,
  "15m": 900e3,
  "1h": 3600e3,
  "4h": 14400e3,
  "1d": 86400e3,
};

let mktCache = null;
let mktCacheAt = 0;
let builderEq = 0;
let builderEqAt = 0;

function jsonResp(data, status, cache) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cache || "no-store",
    },
  });
}

async function fetchJSON(url, opts, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs || 10000);
  try {
    const reqOpts = Object.assign({}, opts || {}, { signal: ctl.signal });
    const r = await fetch(url, reqOpts);
    const txt = await r.text();
    let data = null;
    try { data = JSON.parse(txt); } catch (e) { data = { raw: txt.slice(0, 300) }; }
    return { ok: r.ok, status: r.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function hlInfo(body) {
  const r = await fetchJSON(HL_INFO, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "ailgns-perp/1.0" },
    body: JSON.stringify(body),
  }, 9000);
  if (!r.ok) throw new Error("HL HTTP " + r.status);
  return r.data;
}

async function getBuilderEquity() {
  const now = Date.now();
  if (now - builderEqAt < 60000) return builderEq;
  try {
    const st = await hlInfo({ type: "clearinghouseState", user: BUILDER_ADDR });
    const ms = (st && (st.marginSummary || st.crossMarginSummary)) || {};
    const v = parseFloat(ms.accountValue || "0");
    if (Number.isFinite(v)) {
      builderEq = v;
      builderEqAt = now;
    }
  } catch (e) { /* 读不到先沿用上次缓存 */ }
  return builderEq;
}

async function getMarkets() {
  const now = Date.now();
  if (mktCache && now - mktCacheAt < 4000) return mktCache;
  const pair = await Promise.all([
    hlInfo({ type: "metaAndAssetCtxs" }),
    getBuilderEquity(),
  ]);
  const raw = pair[0], eq = pair[1];
  const uni = (Array.isArray(raw) && raw[0] && raw[0].universe) || [];
  const ctxs = (Array.isArray(raw) && raw[1]) || [];
  const markets = [];
  for (let i = 0; i < uni.length; i++) {
    const u = uni[i], c = ctxs[i] || {};
    if (!u || !u.name || u.isDelisted) continue;
    const mark = parseFloat(c.markPx || c.midPx || "0");
    const mid = parseFloat(c.midPx || c.markPx || "0");
    const prev = parseFloat(c.prevDayPx || "0");
    const vol = parseFloat(c.dayNtlVlm || "0");
    const oi = parseFloat(c.openInterest || "0") * (mark || 0);
    const fund = parseFloat(c.funding || "0");
    const chg = prev > 0 && mark > 0 ? ((mark - prev) / prev) * 100 : 0;
    if (!(mark > 0)) continue;
    markets.push({
      i,
      n: u.name,
      sz: Number(u.szDecimals) || 0,
      lev: Number(u.maxLeverage) || 20,
      px: mark,
      mid: mid || mark,
      prev,
      chg: Math.round(chg * 100) / 100,
      vol: Math.round(vol),
      oi: Math.round(oi),
      fund,
    });
  }
  markets.sort((a, b) => {
    const ha = a.n in HOT_RANK ? HOT_RANK[a.n] : 9999;
    const hb = b.n in HOT_RANK ? HOT_RANK[b.n] : 9999;
    if (ha !== hb) return ha - hb;
    return b.vol - a.vol;
  });
  mktCache = {
    ok: true,
    ts: now,
    relayPaused: RELAY_PAUSED,
    builder: {
      addr: BUILDER_ADDR,
      feeTenthsBps: BUILDER_FEE_TENTHS_BPS,
      feeRate: BUILDER_FEE_RATE,
      equity: Math.round(eq * 100) / 100,
      active: eq >= BUILDER_MIN_EQUITY,
    },
    markets,
  };
  mktCacheAt = now;
  return mktCache;
}

function isAddr(a) {
  return /^0x[0-9a-f]{40}$/i.test(String(a || ""));
}

function isHexData(s) {
  const str = String(s || "");
  return /^0x([0-9a-f]{2})*$/i.test(str);
}

function parseNonNegBigInt(v) {
  const s = String(v === undefined || v === null ? "0" : v).trim();
  if (!/^\d+$/.test(s)) return null;
  try { return BigInt(s); } catch (e) { return null; }
}

function getRelayKey(env) {
  return String((env && env.RELAY_API_KEY) || "").trim();
}

function relayHeaders(env, hasJsonBody) {
  const h = { "User-Agent": "ailgns-perp/1.0" };
  if (hasJsonBody) h["Content-Type"] = "application/json";
  const key = getRelayKey(env);
  if (key) h["x-api-key"] = key;
  return h;
}

function relayErrMsg(rq, fallback) {
  if (rq && rq.status === 429) return "当前通道请求繁忙，请 10 秒后重试";
  if (rq && (rq.status === 401 || rq.status === 403)) return "通道鉴权暂时异常，请稍后再试";
  const d = (rq && rq.data) || {};
  const raw = String(d.message || d.error || "").trim();
  if (!raw || /api.?key|x-api-key|unauthorized|forbidden/i.test(raw)) return fallback;
  return raw.slice(0, 180);
}

function extractDepositAddress(step) {
  const raw = step && step.depositAddress;
  if (typeof raw === "string") return raw.trim().toLowerCase();
  if (raw && typeof raw === "object" && typeof raw.address === "string") {
    return raw.address.trim().toLowerCase();
  }
  return "";
}

function parseRelayFeeEntry(entry, signedOnly) {
  if (entry === undefined || entry === null) return { present: false, valid: true, value: 0 };
  if (typeof entry !== "object" || Array.isArray(entry)) return { present: true, valid: false, value: 0 };
  const hasUsd = entry.usd !== undefined && entry.usd !== null && String(entry.usd).trim() !== "";
  const hasAmtUsd = entry.amountUsd !== undefined && entry.amountUsd !== null && String(entry.amountUsd).trim() !== "";
  if (!hasUsd && !hasAmtUsd) return { present: true, valid: false, value: 0 };
  const rawStr = String(hasUsd ? entry.usd : entry.amountUsd).trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(rawStr)) return { present: true, valid: false, value: 0 };
  const n = Number(rawStr);
  if (!Number.isFinite(n)) return { present: true, valid: false, value: 0 };
  // Relay /quote/v3 fees.*.usd 为带符号损益：swap 正值代表正滑点（非费用），仅负值计入费用；
  // execution/platform/app 始终为费用项，取绝对值兼容带符号或正数格式
  return { present: true, valid: true, value: signedOnly ? (n < 0 ? -n : 0) : Math.abs(n) };
}

function parseRelayV3Fees(rqd) {
  const fees = rqd && rqd.fees;
  if (!fees || typeof fees !== "object" || Array.isArray(fees)) {
    return { valid: false, relayerUsd: 0, appUsd: 0, gasUsd: 0, totalUsd: 0 };
  }
  const swap = parseRelayFeeEntry(fees.swap, true);
  const exec = parseRelayFeeEntry(fees.execution, false);
  const platform = parseRelayFeeEntry(fees.platform, false);
  const app = parseRelayFeeEntry(fees.app, false);
  const anyPresent = swap.present || exec.present || platform.present || app.present;
  if (!anyPresent || !swap.valid || !exec.valid || !platform.valid || !app.valid) {
    return { valid: false, relayerUsd: 0, appUsd: 0, gasUsd: 0, totalUsd: 0 };
  }
  const relayerUsd = swap.value + exec.value + platform.value;
  const appUsd = app.value;
  const og = rqd && rqd.originGas;
  let gasUsd = 0;
  if (og !== undefined && og !== null) {
    const gas = parseRelayFeeEntry(og, false);
    if (!gas.valid) return { valid: false, relayerUsd: 0, appUsd: 0, gasUsd: 0, totalUsd: 0 };
    gasUsd = gas.value;
  }
  return {
    valid: true,
    relayerUsd,
    appUsd,
    gasUsd,
    totalUsd: relayerUsd + appUsd + gasUsd,
  };
}

function parseUsdAmount(curObj, allowStableFmtFallback) {
  if (!curObj || typeof curObj !== "object") return null;
  if (curObj.amountUsd !== undefined && curObj.amountUsd !== null && String(curObj.amountUsd).trim() !== "") {
    const s = String(curObj.amountUsd).trim();
    if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  if (allowStableFmtFallback && curObj.amountFormatted !== undefined && curObj.amountFormatted !== null) {
    const s = String(curObj.amountFormatted).trim();
    if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  return null;
}

function decimalToUnits(str, dec) {
  const s = String(str || "").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const parts = s.split(".");
  const frac = (parts[1] || "").slice(0, dec).padEnd(dec, "0");
  const v = BigInt(parts[0]) * 10n ** BigInt(dec) + BigInt(frac);
  return v > 0n ? v : null;
}

export async function onRequest(context) {
  const request = context.request;
  const env = context.env || {};
  const url = new URL(request.url);
  const act = (url.searchParams.get("a") || "markets").toLowerCase();

  try {
    if (request.method === "GET") {
      if (act === "markets" || act === "meta") {
        const d = await getMarkets();
        return jsonResp(d, 200, "public, max-age=3");
      }

      if (act === "candles") {
        const coin = String(url.searchParams.get("coin") || "BTC").trim();
        const iv = String(url.searchParams.get("iv") || "15m").trim();
        const count = Math.min(250, Math.max(30, parseInt(url.searchParams.get("n") || "150", 10) || 150));
        if (!/^[A-Za-z0-9_-]{1,20}$/.test(coin) || !IV_MS[iv]) {
          return jsonResp({ ok: false, error: "参数不合法" }, 400);
        }
        const end = Date.now();
        const start = end - IV_MS[iv] * (count + 5);
        const list = await hlInfo({
          type: "candleSnapshot",
          req: { coin, interval: iv, startTime: start, endTime: end },
        });
        const c = (Array.isArray(list) ? list : []).slice(-count).map((x) => [
          Math.floor(Number(x.t) / 1000),
          parseFloat(x.o),
          parseFloat(x.h),
          parseFloat(x.l),
          parseFloat(x.c),
          parseFloat(x.v) * parseFloat(x.c),
        ]);
        return jsonResp({ ok: true, coin, iv, c }, 200, "public, max-age=5");
      }

      if (act === "book") {
        const coin = String(url.searchParams.get("coin") || "BTC").trim();
        if (!/^[A-Za-z0-9_-]{1,20}$/.test(coin)) {
          return jsonResp({ ok: false, error: "币种不合法" }, 400);
        }
        const b = await hlInfo({ type: "l2Book", coin });
        const lv = (b && b.levels) || [[], []];
        const bids = (lv[0] || []).slice(0, 8).map((x) => [parseFloat(x.px), parseFloat(x.sz)]);
        const asks = (lv[1] || []).slice(0, 8).map((x) => [parseFloat(x.px), parseFloat(x.sz)]);
        return jsonResp({ ok: true, coin, bids, asks, ts: (b && b.time) || Date.now() }, 200, "public, max-age=2");
      }

      if (act === "user") {
        const u = String(url.searchParams.get("u") || "").trim().toLowerCase();
        if (!isAddr(u)) return jsonResp({ ok: false, error: "地址无效" }, 400);
        const all = await Promise.all([
          hlInfo({ type: "clearinghouseState", user: u }).catch(() => null),
          hlInfo({ type: "frontendOpenOrders", user: u }).catch(() => []),
          hlInfo({ type: "userFills", user: u }).catch(() => []),
          hlInfo({ type: "maxBuilderFee", user: u, builder: BUILDER_ADDR }).catch(() => 0),
          hlInfo({ type: "extraAgents", user: u }).catch(() => []),
          getBuilderEquity(),
        ]);
        const state = all[0], orders = all[1], fills = all[2], maxBf = all[3], agents = all[4], eq = all[5];
        const ms = (state && (state.marginSummary || state.crossMarginSummary)) || {};
        const equity = parseFloat(ms.accountValue || "0") || 0;
        const marginUsed = parseFloat(ms.totalMarginUsed || "0") || 0;
        const withdrawable = parseFloat((state && state.withdrawable) || "0") || 0;
        const positions = ((state && state.assetPositions) || [])
          .map((ap) => ap && ap.position)
          .filter((p) => p && Math.abs(parseFloat(p.szi || "0")) > 0)
          .map((p) => ({
            coin: p.coin,
            szi: parseFloat(p.szi || "0"),
            entryPx: parseFloat(p.entryPx || "0"),
            posVal: parseFloat(p.positionValue || "0"),
            upnl: parseFloat(p.unrealizedPnl || "0"),
            roe: parseFloat(p.returnOnEquity || "0") * 100,
            liqPx: p.liquidationPx ? parseFloat(p.liquidationPx) : 0,
            margin: parseFloat(p.marginUsed || "0"),
            lev: Number((p.leverage && p.leverage.value) || 0),
            levType: (p.leverage && p.leverage.type) || "cross",
          }));
        const openOrders = (Array.isArray(orders) ? orders : []).slice(0, 40).map((o) => ({
          oid: o.oid,
          coin: o.coin,
          side: o.side,
          px: parseFloat(o.limitPx || "0"),
          sz: parseFloat(o.sz || o.origSz || "0"),
          reduceOnly: !!o.reduceOnly,
          isTrigger: !!o.isTrigger,
          triggerPx: o.triggerPx ? parseFloat(o.triggerPx) : 0,
          orderType: o.orderType || "",
          ts: o.timestamp || 0,
        }));
        const recentFills = (Array.isArray(fills) ? fills : []).slice(0, 25).map((f) => ({
          coin: f.coin,
          side: f.side,
          dir: f.dir || "",
          px: parseFloat(f.px || "0"),
          sz: parseFloat(f.sz || "0"),
          pnl: parseFloat(f.closedPnl || "0"),
          fee: parseFloat(f.fee || "0"),
          ts: f.time || 0,
        }));
        return jsonResp({
          ok: true,
          user: u,
          equity,
          withdrawable,
          marginUsed,
          positions,
          openOrders,
          fills: recentFills,
          maxBuilderFee: Number(maxBf) || 0,
          agents: Array.isArray(agents) ? agents : [],
          builderActive: eq >= BUILDER_MIN_EQUITY,
        });
      }

      if (act === "relay-status") {
        const id = String(url.searchParams.get("id") || "").trim();
        if (!/^0x[0-9a-fA-F]{16,128}$/.test(id)) {
          return jsonResp({ ok: false, error: "请求编号无效" }, 400);
        }
        const r = await fetchJSON(RELAY_STATUS + "?requestId=" + encodeURIComponent(id), {
          headers: relayHeaders(env, false),
        }, 9000);
        if (!r.ok) return jsonResp({ ok: false, error: relayErrMsg(r, "暂无法读取到账状态") }, 400);
        const rd = r.data || {};
        return jsonResp({
          ok: true,
          status: rd.status || "waiting",
          inTxHashes: rd.inTxHashes || [],
          txHashes: rd.txHashes || [],
        });
      }

      return jsonResp({ ok: false, error: "未知动作" }, 400);
    }

    if (request.method === "POST" && act === "relay-quote") {
      if (RELAY_PAUSED) {
        return jsonResp({ ok: false, error: RELAY_PAUSE_MSG, relayPaused: true }, 503);
      }
      if (!getRelayKey(env)) {
        return jsonResp({ ok: false, error: "直充通道配置初始化中，请稍后再试" }, 503);
      }
      let body = null;
      try { body = await request.json(); } catch (e) { return jsonResp({ ok: false, error: "请求格式错误" }, 400); }
      const user = String((body && body.user) || "").trim().toLowerCase();
      const chainKey = String((body && body.chain) || "bsc").trim().toLowerCase();
      const tokenSym = String((body && body.token) || "USDT").trim().toUpperCase();
      const cfg = DEPOSIT_TOKENS[chainKey];
      const tok = cfg && cfg.tokens[tokenSym];
      if (!isAddr(user) || !cfg || !tok) {
        return jsonResp({ ok: false, error: "充值网络、币种或钱包地址不支持" }, 400);
      }
      const amtNum = parseFloat((body && body.amount) || "0");
      const minA = tok.minAmt || 5;
      const maxA = tok.maxAmt || 200000;
      if (!(amtNum >= minA && amtNum <= maxA)) {
        return jsonResp({ ok: false, error: "单笔直充数量需在 " + minA + " ～ " + maxA.toLocaleString("en-US") + " " + tokenSym + " 之间" }, 400);
      }
      const units = decimalToUnits(String(body.amount), tok.dec);
      if (!units) return jsonResp({ ok: false, error: "请输入有效数字" }, 400);

      const rq = await fetchJSON(RELAY_QUOTE_V3, {
        method: "POST",
        headers: relayHeaders(env, true),
        body: JSON.stringify({
          user,
          recipient: user,
          originChainId: cfg.chainId,
          destinationChainId: 1337,
          originCurrency: tok.addr,
          destinationCurrency: "0x00000000000000000000000000000000",
          amount: units.toString(),
          tradeType: "EXACT_INPUT",
          appFees: [{ recipient: BUILDER_ADDR, fee: RELAY_APP_FEE_BPS }],
        }),
      }, 12000);
      const rqd = rq.data || {};
      if (!rq.ok || !Array.isArray(rqd.steps) || !rqd.steps.length) {
        return jsonResp({ ok: false, error: relayErrMsg(rq, "当前路线暂不可用，请换个金额或链再试") }, 400);
      }
      if (rqd.steps.length > 2) {
        return jsonResp({ ok: false, error: "直充路线步骤数量异常，已自动拦截" }, 400);
      }

      const det = rqd.details || {};
      const detInCur = (det.currencyIn && det.currencyIn.currency) || {};
      const detOutCur = (det.currencyOut && det.currencyOut.currency) || {};
      if (
        String(det.sender || "").toLowerCase() !== user ||
        String(det.recipient || "").toLowerCase() !== user ||
        Number(detInCur.chainId) !== cfg.chainId ||
        String(detInCur.address || "").toLowerCase() !== tok.addr.toLowerCase() ||
        String((det.currencyIn && det.currencyIn.amount) || "") !== units.toString() ||
        Number(detOutCur.chainId) !== 1337 ||
        String(detOutCur.address || "").toLowerCase() !== HL_PERP_USDC_CUR
      ) {
        return jsonResp({ ok: false, error: "安全校验未通过（目标链或收款方不匹配），已拦截" }, 400);
      }

      // 严格交易安全校验（适配 Relay /quote/v3 扁平 step.data 结构）：核对每一步链 ID、发起人、授权合约、授权额度、路由合约与原生币价值，防钓鱼替换
      const steps = [];
      let depositTo = "";
      let approveCount = 0;
      let depositCount = 0;
      for (let i = 0; i < rqd.steps.length; i++) {
        const s = rqd.steps[i];
        if (!s || s.kind !== "transaction" || !s.data || typeof s.data !== "object" || Array.isArray(s.data)) {
          return jsonResp({ ok: false, error: "直充路线含不支持的交互步骤，已自动拦截" }, 400);
        }
        const d = s.data;
        const to = String(d.to || "").toLowerCase();
        const from = String(d.from || "").toLowerCase();
        const dataHex = String(d.data || "0x");
        const valBig = parseNonNegBigInt(d.value === undefined ? "0" : d.value);
        if (!isAddr(to) || from !== user || Number(d.chainId) !== cfg.chainId || !isHexData(dataHex) || valBig === null || valBig !== 0n) {
          return jsonResp({ ok: false, error: "安全校验未通过（链、发起人或金额异常），已拦截" }, 400);
        }
        if (s.id === "approve") {
          if (approveCount > 0 || depositCount > 0 || to !== tok.addr.toLowerCase() || !/^0x095ea7b3[0-9a-f]{128}$/i.test(dataHex)) {
            return jsonResp({ ok: false, error: "授权合约校验未通过，已拦截" }, 400);
          }
          const approvedUnits = BigInt("0x" + dataHex.slice(74, 138));
          if (approvedUnits !== units) {
            return jsonResp({ ok: false, error: "授权额度与充值数量不一致，已拦截" }, 400);
          }
          approveCount++;
        } else if (s.id === "deposit") {
          if (depositCount > 0 || !RELAY_ROUTERS.has(to) || dataHex.length < 10) {
            return jsonResp({ ok: false, error: "直充路由不在白名单内，已拦截" }, 400);
          }
          depositTo = to;
          depositCount++;
        } else {
          return jsonResp({ ok: false, error: "直充路线含未知交互步骤，已自动拦截" }, 400);
        }
        steps.push({
          id: s.id,
          to,
          data: dataHex,
          value: valBig.toString(),
          chainId: cfg.chainId,
        });
      }
      if (depositCount !== 1 || !depositTo) {
        return jsonResp({ ok: false, error: "直充路线缺少有效充值步骤，已自动拦截" }, 400);
      }
      // 若包含 approve 步骤，额外确认 approve 的 spender 就是后续 deposit 的路由地址
      for (let i = 0; i < steps.length; i++) {
        if (steps[i].id === "approve") {
          const spender = "0x" + steps[i].data.slice(34, 74).toLowerCase();
          if (spender !== depositTo) {
            return jsonResp({ ok: false, error: "授权对象与直充路由不一致，已拦截" }, 400);
          }
        }
      }

      const feeInfo = parseRelayV3Fees(rqd);
      if (!feeInfo.valid) {
        return jsonResp({ ok: false, error: "报价费用明细异常，已自动拦截" }, 400);
      }
      const inUsd = parseUsdAmount(det.currencyIn, false);
      if (inUsd === null || !(inUsd > 0)) {
        return jsonResp({ ok: false, error: "报价输入估值异常，已自动拦截" }, 400);
      }
      const outFmt = String((det.currencyOut && det.currencyOut.amountFormatted) || "").trim();
      const outUsd = parseUsdAmount(det.currencyOut, true);
      if (!/^\d+(?:\.\d+)?$/.test(outFmt) || !(Number(outFmt) > 0) || outUsd === null || !(outUsd >= 3)) {
        return jsonResp({ ok: false, error: "折合金额过小（扣除跨链费后不足 3 USDC），请调高数量" }, 400);
      }
      if (outUsd < inUsd * 0.85 - 1.5) {
        return jsonResp({ ok: false, error: "当前路线滑点或费率过高，已自动拦截保护资金" }, 400);
      }
      const timeEst = Number(det.timeEstimate);
      return jsonResp({
        ok: true,
        requestId: rqd.requestId || "",
        inUsd: Math.round(inUsd * 100) / 100,
        outFormatted: outFmt,
        outUsd,
        feeUsd: Math.round(feeInfo.totalUsd * 100) / 100,
        appFeeUsd: Math.round(feeInfo.appUsd * 1000) / 1000,
        timeSec: Number.isFinite(timeEst) && timeEst > 0 ? timeEst : 15,
        steps,
      });
    }

    // Anubis 链直充（DAI / AiLGNS / LGNS → GaleBridge → Relay 专属中转地址 → Hyperliquid 永续账户）
    // 由 Relay /quote/v3 生成绑定客户地址的专属 Polygon/BSC 中转收款地址，客户全程留在 Anubis 链、无需 POL/BNB Gas
    // 异常自动按 refundTo 原路退回客户同地址 Polygon/BSC 钱包；统一收 0.3% 本站服务费（appFees=30）
    if (request.method === "POST" && act === "relay-dep-addr") {
      if (RELAY_PAUSED) {
        return jsonResp({ ok: false, error: RELAY_PAUSE_MSG, relayPaused: true }, 503);
      }
      if (!getRelayKey(env)) {
        return jsonResp({ ok: false, error: "中转通道配置初始化中，请稍后再试" }, 503);
      }
      let body = null;
      try { body = await request.json(); } catch (e) { return jsonResp({ ok: false, error: "请求格式错误" }, 400); }
      const recipient = String((body && body.recipient) || "").trim().toLowerCase();
      const chainKey = String((body && body.bridgeChain) || "polygon").trim().toLowerCase();
      const tokenSym = String((body && body.bridgeToken) || (chainKey === "bsc" ? "USDT" : "USDC")).trim().toUpperCase();
      if (!isAddr(recipient) || (chainKey !== "polygon" && chainKey !== "bsc") || (tokenSym !== "USDC" && tokenSym !== "USDT")) {
        return jsonResp({ ok: false, error: "中转网络、币种或收款地址不合法" }, 400);
      }
      const cfg = DEPOSIT_TOKENS[chainKey];
      const tok = cfg && cfg.tokens[tokenSym];
      if (!cfg || !tok) return jsonResp({ ok: false, error: "中转币种暂不支持" }, 400);
      const amtNum = parseFloat((body && body.amount) || "0");
      if (!(amtNum >= 10 && amtNum <= 50000)) {
        return jsonResp({ ok: false, error: "Anubis 链直充折合需在 10 ～ 50,000 DAI 之间" }, 400);
      }
      const units = decimalToUnits(amtNum.toFixed(Math.min(6, tok.dec)), tok.dec);
      if (!units) return jsonResp({ ok: false, error: "请输入有效数量" }, 400);

      const rq = await fetchJSON(RELAY_QUOTE_V3, {
        method: "POST",
        headers: relayHeaders(env, true),
        body: JSON.stringify({
          user: GALE_DEST_CONTRACT,
          recipient,
          refundTo: recipient,
          originChainId: cfg.chainId,
          destinationChainId: 1337,
          originCurrency: tok.addr,
          destinationCurrency: "0x00000000000000000000000000000000",
          amount: units.toString(),
          tradeType: "EXACT_INPUT",
          useDepositAddress: true,
          appFees: [{ recipient: BUILDER_ADDR, fee: RELAY_APP_FEE_BPS }],
        }),
      }, 12000);
      const rqd = rq.data || {};
      if (!rq.ok || !Array.isArray(rqd.steps) || rqd.steps.length !== 1) {
        return jsonResp({ ok: false, error: relayErrMsg(rq, "中转通道暂不可用，请稍后再试") }, 400);
      }

      // 多重防钓鱼严格校验（适配 Relay /quote/v3 扁平 step.data 与 depositAddress.address 对象）：确保中转地址是 Relay 为当前客户生成的原生 ERC-20 收款地址且目标链=Hyperliquid
      const step0 = rqd.steps[0];
      const itemData = step0 && step0.data && typeof step0.data === "object" && !Array.isArray(step0.data) ? step0.data : null;
      const depAddr = extractDepositAddress(step0);
      const det = rqd.details || {};
      const detInCur = (det.currencyIn && det.currencyIn.currency) || {};
      const detOutCur = (det.currencyOut && det.currencyOut.currency) || {};
      const transferHex = String((itemData && itemData.data) || "").toLowerCase();
      const transferVal = itemData ? parseNonNegBigInt(itemData.value === undefined ? "0" : itemData.value) : null;
      const expectedPrefix = isAddr(depAddr) ? ("0xa9059cbb" + depAddr.slice(2).padStart(64, "0")) : "";
      const transferUnits = /^0xa9059cbb[0-9a-f]{128}$/.test(transferHex) ? BigInt("0x" + transferHex.slice(74, 138)) : null;
      if (
        !step0 || step0.id !== "deposit" || step0.kind !== "transaction" || !itemData ||
        !isAddr(depAddr) ||
        depAddr === ZERO_ADDR ||
        depAddr === DEAD_ADDR ||
        depAddr === tok.addr.toLowerCase() ||
        depAddr === GALE_DEST_CONTRACT ||
        depAddr === BUILDER_ADDR ||
        String(det.sender || "").toLowerCase() !== GALE_DEST_CONTRACT ||
        String(det.recipient || "").toLowerCase() !== recipient ||
        Number(detInCur.chainId) !== cfg.chainId ||
        String(detInCur.address || "").toLowerCase() !== tok.addr.toLowerCase() ||
        String((det.currencyIn && det.currencyIn.amount) || "") !== units.toString() ||
        Number(detOutCur.chainId) !== 1337 ||
        String(detOutCur.address || "").toLowerCase() !== HL_PERP_USDC_CUR ||
        String(itemData.from || "").toLowerCase() !== GALE_DEST_CONTRACT ||
        String(itemData.to || "").toLowerCase() !== tok.addr.toLowerCase() ||
        Number(itemData.chainId) !== cfg.chainId ||
        transferVal !== 0n ||
        transferUnits !== units ||
        transferHex.indexOf(expectedPrefix) !== 0
      ) {
        return jsonResp({ ok: false, error: "中转地址安全校验未通过，已自动拦截" }, 400);
      }

      const feeInfo = parseRelayV3Fees(rqd);
      if (!feeInfo.valid) {
        return jsonResp({ ok: false, error: "中转报价费用明细异常，已自动拦截" }, 400);
      }
      const inUsd = parseUsdAmount(det.currencyIn, true);
      if (inUsd === null || !(inUsd > 0)) {
        return jsonResp({ ok: false, error: "报价输入估值异常，已自动拦截" }, 400);
      }
      const outFmt = String((det.currencyOut && det.currencyOut.amountFormatted) || "").trim();
      const outUsd = parseUsdAmount(det.currencyOut, true);
      if (!/^\d+(?:\.\d+)?$/.test(outFmt) || !(Number(outFmt) > 0) || outUsd === null || !(outUsd >= 5)) {
        return jsonResp({ ok: false, error: "扣除跨链与激活费后不足 5 USDC，建议单笔至少充 15～20 DAI" }, 400);
      }
      if (outUsd < inUsd * 0.85 - 1.5) {
        return jsonResp({ ok: false, error: "当前路线滑点或费率过高，已自动拦截保护资金" }, 400);
      }
      const timeEst = Number(det.timeEstimate);
      // 注：Anubis 中转路径源链 Polygon/BSC Gas 由 GaleBridge 支付，feeUsd 仅计用户承担的 relayer + app 费用
      return jsonResp({
        ok: true,
        requestId: rqd.requestId || step0.requestId || "",
        depositAddress: depAddr,
        bridgeChain: chainKey,
        bridgeChainId: cfg.chainId,
        bridgeToken: tokenSym,
        bridgeTokenAddr: tok.addr,
        outFormatted: outFmt,
        outUsd,
        relayerFeeUsd: Math.round(feeInfo.relayerUsd * 100) / 100,
        appFeeUsd: Math.round(feeInfo.appUsd * 1000) / 1000,
        feeUsd: Math.round((feeInfo.relayerUsd + feeInfo.appUsd) * 100) / 100,
        timeSec: Number.isFinite(timeEst) && timeEst > 0 ? timeEst : 15,
      });
    }

    // 📤 提现快通道报价（Hyperliquid 永续 USDC → Anubis DAI 约 25 秒 / Polygon·BSC USDT 约 5 秒，全程 0 Gas）
    // Anubis DAI 路线在服务端写死构造 Polygon txs（USDC.approve + GaleBridge.deposit("6714,<user>,<Anubis DAI>")），绝不信任客户端传参
    if (request.method === "POST" && act === "relay-wd-quote") {
      if (RELAY_PAUSED) {
        return jsonResp({ ok: false, error: RELAY_PAUSE_MSG, relayPaused: true }, 503);
      }
      if (!getRelayKey(env)) {
        return jsonResp({ ok: false, error: "快提通道配置初始化中，请稍后再试" }, 503);
      }
      let body = null;
      try { body = await request.json(); } catch (e) { return jsonResp({ ok: false, error: "请求格式错误" }, 400); }
      const user = String((body && body.user) || "").trim().toLowerCase();
      const target = String((body && body.target) || "anubis_dai").trim().toLowerCase();
      const amtNum = parseFloat((body && body.amount) || "0");
      if (!isAddr(user)) return jsonResp({ ok: false, error: "钱包地址无效" }, 400);
      if (target !== "anubis_dai" && target !== "poly_usdt" && target !== "bsc_usdt") {
        return jsonResp({ ok: false, error: "暂不支持该提现目标" }, 400);
      }

      const isAnubis = target === "anubis_dai";
      const isBsc = target === "bsc_usdt";
      const expectedDestChainId = isBsc ? 56 : 137;
      const expectedDestToken = (isAnubis
        ? DEPOSIT_TOKENS.polygon.tokens.USDC.addr
        : (isBsc ? DEPOSIT_TOKENS.bsc.tokens.USDT.addr : DEPOSIT_TOKENS.polygon.tokens.USDT.addr)
      ).toLowerCase();
      const minA = isAnubis ? 10.5 : 2;
      const maxA = isAnubis ? 50000 : 200000;
      if (!(amtNum >= minA && amtNum <= maxA)) {
        return jsonResp({ ok: false, error: "单笔提现需在 " + minA + " ～ " + maxA.toLocaleString("en-US") + " USDC 之间" }, 400);
      }
      const amtUsdcUnits = decimalToUnits(String(body.amount), 6);
      const amtHlUnits = decimalToUnits(String(body.amount), 8);
      if (!amtUsdcUnits || !amtHlUnits) {
        return jsonResp({ ok: false, error: "请输入有效金额" }, 400);
      }

      function buildGaleTxs(usdcUnits) {
        const pusdc = DEPOSIT_TOKENS.polygon.tokens.USDC.addr;
        const padAddr64 = (a) => a.toLowerCase().replace(/^0x/, "").padStart(64, "0");
        const padU64 = (v) => BigInt(v).toString(16).padStart(64, "0");
        const appData = "0x095ea7b3" + padAddr64(GALE_DEST_CONTRACT) + padU64(usdcUnits);
        const memo = "6714," + user + "," + ANUBIS_DAI_ADDR;
        let mhex = "";
        for (let i = 0; i < memo.length; i++) mhex += ("0" + memo.charCodeAt(i).toString(16)).slice(-2);
        const padZero = "0".repeat((64 - (mhex.length % 64)) % 64);
        const depData = "0x5f377433" + padAddr64(pusdc) + padU64(usdcUnits) + padU64(96) + padU64(memo.length) + mhex + padZero;
        return [
          { to: pusdc, value: "0", data: appData },
          { to: GALE_DEST_CONTRACT, value: "0", data: depData },
        ];
      }

      async function askRelayWd(bridgeUsdcUnits) {
        let reqBody;
        let expectedOutUnits = null;
        if (isAnubis) {
          if (bridgeUsdcUnits < 10000000n) throw new Error("扣除通道费后不足 GaleBridge 最低限额 10 DAI，请至少提 10.5 USDC");
          expectedOutUnits = bridgeUsdcUnits;
          reqBody = {
            user,
            recipient: user,
            originChainId: 1337,
            destinationChainId: 137,
            originCurrency: "0x00000000000000000000000000000000",
            destinationCurrency: DEPOSIT_TOKENS.polygon.tokens.USDC.addr,
            amount: bridgeUsdcUnits.toString(),
            tradeType: "EXACT_OUTPUT",
            appFees: [{ recipient: BUILDER_ADDR, fee: RELAY_APP_FEE_BPS }],
            txs: buildGaleTxs(bridgeUsdcUnits),
          };
        } else {
          reqBody = {
            user,
            recipient: user,
            originChainId: 1337,
            destinationChainId: expectedDestChainId,
            originCurrency: "0x00000000000000000000000000000000",
            destinationCurrency: expectedDestToken,
            amount: amtHlUnits.toString(),
            tradeType: "EXACT_INPUT",
            appFees: [{ recipient: BUILDER_ADDR, fee: RELAY_APP_FEE_BPS }],
          };
        }
        let rq = await fetchJSON(RELAY_QUOTE_V3, {
          method: "POST",
          headers: relayHeaders(env, true),
          body: JSON.stringify(reqBody),
        }, 12000);
        if (!rq.ok && rq.status >= 500) {
          rq = await fetchJSON(RELAY_QUOTE_V3, {
            method: "POST",
            headers: relayHeaders(env, true),
            body: JSON.stringify(reqBody),
          }, 12000);
        }
        return { rq, expectedOutUnits };
      }

      // 全程使用 BigInt 精确整数（1e6）计算 Polygon USDC 过桥净额，避免浮点舍入误差
      let bridgeUsdcUnits = isAnubis ? (amtUsdcUnits * 9955n) / 10000n - 120000n : 0n;
      if (isAnubis && bridgeUsdcUnits < 10000000n) bridgeUsdcUnits = 10000000n;
      let res = await askRelayWd(bridgeUsdcUnits);
      let rqd = (res.rq && res.rq.data) || {};
      // 若 EXACT_OUTPUT 实扣略超出用户输入上限（例如点「最大」），自动用 BigInt 下调一次保证不超余额
      if (isAnubis && res.rq.ok && rqd.details && rqd.details.currencyIn) {
        const curIn = rqd.details.currencyIn;
        const rawInStr = curIn.amount !== undefined && curIn.amount !== null ? String(curIn.amount).trim() : "";
        const inDec = Number(curIn.currency && curIn.currency.decimals);
        let inTryUnits = null;
        if (rawInStr !== "" && (inDec === 8 || inDec === 6)) {
          const rawInBig = parseNonNegBigInt(rawInStr);
          if (rawInBig !== null && rawInBig > 0n) {
            inTryUnits = inDec === 8 ? (rawInBig + 99n) / 100n : rawInBig;
          }
        }
        if (inTryUnits === null && curIn.amountFormatted !== undefined && curIn.amountFormatted !== null) {
          inTryUnits = decimalToUnits(String(curIn.amountFormatted), 6);
        }
        if (inTryUnits && inTryUnits > amtUsdcUnits && (inTryUnits - amtUsdcUnits) < 5000000n) {
          const adjUnits = bridgeUsdcUnits - (inTryUnits - amtUsdcUnits) - 30000n;
          if (adjUnits >= 10000000n) {
            bridgeUsdcUnits = adjUnits;
            res = await askRelayWd(bridgeUsdcUnits);
            rqd = (res.rq && res.rq.data) || {};
          }
        }
      }
      if (!res.rq.ok || !Array.isArray(rqd.steps) || rqd.steps.length !== 2) {
        return jsonResp({ ok: false, error: relayErrMsg(res.rq, "快提通道暂不可用，请稍后再试或选 Arbitrum 官方提现") }, 400);
      }

      // 严格校验两步签名数据（适配 Relay /quote/v3 扁平 step.data，防篡改、防超扣、防钓鱼接收方、防 nonce 错配）
      // 关键资金路径：sendP.destination 必须是 Relay 官方 Hyperliquid depository 白名单（RELAY_HL_DEPOSITORIES），绝不允许任意地址；
      // 目标链实际收款人由 details.recipient === user 及服务端写死的 buildGaleTxs(user) 共同锁定为用户本人
      const authStep = rqd.steps.find((s) => s && s.id === "authorize" && s.kind === "signature");
      const depStep = rqd.steps.find((s) => s && s.id === "deposit" && s.kind === "transaction");
      const authData = authStep && authStep.data && typeof authStep.data === "object" && !Array.isArray(authStep.data) ? authStep.data : null;
      const depData = depStep && depStep.data && typeof depStep.data === "object" && !Array.isArray(depStep.data) ? depStep.data : null;
      const authSign = authData && authData.sign;
      const authPost = authData && authData.post;
      const authBody = authPost && authPost.body;
      const sendAct = depData && depData.action;
      const sendP = sendAct && sendAct.parameters;
      const det = rqd.details || {};
      const detOutCur = (det.currencyOut && det.currencyOut.currency) || {};
      const authId = String((authSign && authSign.value && authSign.value.id) || "").toLowerCase();
      const authNonce = Number(authSign && authSign.value && authSign.value.nonce);
      const sendNonce = Number(depData && depData.nonce);
      const destAddr = String((sendP && sendP.destination) || "").toLowerCase();
      const outUnitsOk = !isAnubis || (res.expectedOutUnits && String((det.currencyOut && det.currencyOut.amount) || "") === res.expectedOutUnits.toString());
      const eip712TypesOk = depData && depData.eip712Types !== null && typeof depData.eip712Types === "object" && !Array.isArray(depData.eip712Types);
      const emptyDexOk = sendP &&
        (sendP.sourceDex === undefined || sendP.sourceDex === null || sendP.sourceDex === "") &&
        (sendP.destinationDex === undefined || sendP.destinationDex === null || sendP.destinationDex === "") &&
        (sendP.fromSubAccount === undefined || sendP.fromSubAccount === null || sendP.fromSubAccount === "");
      if (
        !authSign || authSign.signatureKind !== "eip712" ||
        !authSign.domain || authSign.domain.name !== "RelayNonceMapping" ||
        authSign.primaryType !== "NonceMapping" ||
        !authSign.value || String(authSign.value.wallet || "").toLowerCase() !== user ||
        String(authSign.value.depositor || "").toLowerCase() !== user ||
        !/^0x[0-9a-f]{64}$/.test(authId) ||
        !Number.isSafeInteger(authNonce) || authNonce <= 0 ||
        !authPost || authPost.endpoint !== "/authorize" || !authBody || typeof authBody !== "object" ||
        authBody.type !== "nonce-mapping" || Number(authBody.walletChainId) !== 1337 ||
        String(authBody.wallet || "").toLowerCase() !== user ||
        String(authBody.depositor || "").toLowerCase() !== user ||
        String(authBody.id || "").toLowerCase() !== authId ||
        Number(authBody.nonce) !== authNonce ||
        !sendAct || sendAct.type !== "sendAsset" || !sendP ||
        sendP.hyperliquidChain !== "Mainnet" ||
        sendP.token !== HL_USDC_TOKEN ||
        !isAddr(destAddr) || !RELAY_HL_DEPOSITORIES.has(destAddr) ||
        !emptyDexOk ||
        !Number.isSafeInteger(sendNonce) || sendNonce !== authNonce || Number(sendP.nonce) !== sendNonce ||
        !eip712TypesOk ||
        depData.eip712PrimaryType !== "HyperliquidTransaction:SendAsset" ||
        String(det.sender || "").toLowerCase() !== user ||
        String(det.recipient || "").toLowerCase() !== user ||
        Number(detOutCur.chainId) !== expectedDestChainId ||
        String(detOutCur.address || "").toLowerCase() !== expectedDestToken ||
        !outUnitsOk
      ) {
        return jsonResp({ ok: false, error: "快提安全校验未通过，已自动拦截" }, 400);
      }

      // Hyperliquid EIP-712 sendAsset 的 parameters.amount 协议规范为人类可读十进制字符串（如 "20.000000"），
      // 使用 decimalToUnits 严格校验十进制格式并转为 8 位 BigInt 原子单位，与 amtHlUnits 及 details.currencyIn.amount 双向核对
      const debitStr = String(sendP.amount || "").trim();
      const debitHlUnits = decimalToUnits(debitStr, 8);
      const maxAllowedDebitUnits = amtHlUnits + (isAnubis ? 5000000n : 10000n); // Anubis EXACT_OUTPUT 容差 ≤ 0.05 USDC，非 Anubis ≤ 0.0001 USDC
      const detInAmtRaw = parseNonNegBigInt(det.currencyIn && det.currencyIn.amount);
      if (
        !debitHlUnits ||
        debitHlUnits > maxAllowedDebitUnits ||
        (detInAmtRaw !== null && detInAmtRaw > 0n && detInAmtRaw !== debitHlUnits)
      ) {
        const showAmt = debitHlUnits ? (Number(debitHlUnits) / 1e8).toFixed(2) : "0.00";
        return jsonResp({ ok: false, error: "快提扣款金额超出用户输入（" + showAmt + " USDC），已拦截" }, 400);
      }

      const feeInfo = parseRelayV3Fees(rqd);
      if (!feeInfo.valid) {
        return jsonResp({ ok: false, error: "快提报价费用明细异常，已自动拦截" }, 400);
      }
      const outFmt = String((det.currencyOut && det.currencyOut.amountFormatted) || "").trim();
      if (!/^\d+(?:\.\d+)?$/.test(outFmt)) {
        return jsonResp({ ok: false, error: "快提到账金额异常，已自动拦截" }, 400);
      }
      const outNum = Number(outFmt);
      if (!(Number.isFinite(outNum) && outNum > 0)) {
        return jsonResp({ ok: false, error: "快提到账金额异常，已自动拦截" }, 400);
      }
      // 稳定币快提防极端滑点保护（同时按目标代币精度核验原始 BigInt currencyOut.amount 与展示值一致，且不低于扣款 90% 及最低 1 USDT）
      if (!isAnubis) {
        const destDec = isBsc ? DEPOSIT_TOKENS.bsc.tokens.USDT.dec : DEPOSIT_TOKENS.polygon.tokens.USDT.dec;
        const outUnitsRaw = parseNonNegBigInt(det.currencyOut && det.currencyOut.amount);
        const outFmtUnits = decimalToUnits(outFmt, destDec);
        const minRatioUnits = destDec >= 8
          ? ((debitHlUnits * 9n) / 10n) * (10n ** BigInt(destDec - 8))
          : ((debitHlUnits * 9n) / 10n) / (10n ** BigInt(8 - destDec));
        const oneUsdtUnits = 10n ** BigInt(destDec);
        const minOutUnits = minRatioUnits > oneUsdtUnits ? minRatioUnits : oneUsdtUnits;
        if (!outUnitsRaw || !outFmtUnits || outUnitsRaw !== outFmtUnits || outUnitsRaw < minOutUnits) {
          return jsonResp({ ok: false, error: "当前路线滑点或费率过高，已自动拦截保护资金" }, 400);
        }
      }
      const timeEst = Number(det.timeEstimate);
      // 注：Hyperliquid 源链提现 0 Gas（originGas=null），feeUsd 为用户承担的 relayer + app 费用
      return jsonResp({
        ok: true,
        target,
        requestId: rqd.requestId || depStep.requestId || "",
        inFormatted: sendP.amount,
        outFormatted: outFmt,
        bridgeUsdc: isAnubis ? Number(bridgeUsdcUnits) / 1e6 : 0,
        relayerFeeUsd: Math.round(feeInfo.relayerUsd * 1000) / 1000,
        appFeeUsd: Math.round(feeInfo.appUsd * 1000) / 1000,
        feeUsd: Math.round((feeInfo.relayerUsd + feeInfo.appUsd) * 100) / 100,
        timeSec: Number.isFinite(timeEst) && timeEst > 0 ? timeEst : 3,
        authSign,
        authBody,
        sendParams: sendP,
        sendNonce,
        sendTypes: depData.eip712Types,
        sendPrimary: depData.eip712PrimaryType,
      });
    }

    // 📤 提交 Relay NonceMapping 授权签名（服务端转发避免跨域/墙内直连抖动；绝不返回 502 避免 Cloudflare/nginx 替换成 HTML）
    if (request.method === "POST" && act === "relay-auth") {
      if (RELAY_PAUSED) {
        return jsonResp({ ok: false, error: RELAY_PAUSE_MSG, relayPaused: true }, 503);
      }
      if (!getRelayKey(env)) {
        return jsonResp({ ok: false, error: "授权通道配置初始化中，请稍后再试" }, 503);
      }
      let body = null;
      try { body = await request.json(); } catch (e) { return jsonResp({ ok: false, error: "请求格式错误" }, 400); }
      const rawSig = String((body && body.signature) || "").trim().replace(/^0x/i, "");
      const payload = body && body.body;
      const authId = String((payload && payload.id) || "").trim().toLowerCase();
      const authNonce = Number(payload && payload.nonce);
      if (
        !/^[0-9a-f]{130}$/i.test(rawSig) || !payload ||
        payload.type !== "nonce-mapping" || Number(payload.walletChainId) !== 1337 ||
        !isAddr(payload.wallet) || !isAddr(payload.depositor) ||
        String(payload.wallet).toLowerCase() !== String(payload.depositor).toLowerCase() ||
        !/^0x[0-9a-f]{64}$/.test(authId) ||
        !Number.isSafeInteger(authNonce) || authNonce <= 0
      ) {
        return jsonResp({ ok: false, error: "授权签名参数不合法" }, 400);
      }
      if (payload.signatureChainId === undefined || payload.signatureChainId === null || String(payload.signatureChainId).trim() === "") {
        return jsonResp({ ok: false, error: "授权签名链参数缺失，请重新发起" }, 400);
      }
      const sigCid = Number(payload.signatureChainId);
      if (!RELAY_AUTH_CHAINS.has(sigCid)) {
        return jsonResp({ ok: false, error: "请先将钱包切换到 Polygon / 以太坊 / BSC / Arbitrum 主网后再签名（0 Gas）" }, 400);
      }
      // 兼容部分硬件/手机钱包返回 v=00/01，统一归一化为 1b/1c
      let vNum = parseInt(rawSig.slice(128, 130), 16);
      if (vNum < 27) vNum += 27;
      const sig = "0x" + rawSig.slice(0, 128).toLowerCase() + vNum.toString(16).padStart(2, "0");
      const cleanPayload = {
        type: "nonce-mapping",
        walletChainId: 1337,
        wallet: String(payload.wallet).toLowerCase(),
        depositor: String(payload.depositor).toLowerCase(),
        id: authId,
        nonce: authNonce,
        signatureChainId: sigCid,
      };
      const ra = await fetchJSON(RELAY_AUTH + "?signature=" + encodeURIComponent(sig), {
        method: "POST",
        headers: relayHeaders(env, true),
        body: JSON.stringify(cleanPayload),
      }, 10000);
      if (!ra.ok) {
        const rawMsg = String((ra.data && (ra.data.message || ra.data.error)) || "");
        const msg = /invalid signature/i.test(rawMsg)
          ? "钱包授权签名校验未通过，请确认钱包当前在 Polygon / 以太坊 / BSC / Arbitrum 主网后重试"
          : relayErrMsg(ra, "Relay 授权未通过，请重试");
        return jsonResp({ ok: false, error: msg }, 400);
      }
      return jsonResp({ ok: true });
    }

    return jsonResp({ ok: false, error: "请求方法不支持" }, 405);
  } catch (e) {
    return jsonResp({ ok: false, error: (e && e.message) || "服务繁忙，请稍后再试" }, 400);
  }
}
