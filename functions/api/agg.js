// 🚀 多链超级 DEX 聚合引擎（BSC / Polygon / Ethereum，并行比价 KyberSwap + ParaSwap v6.2，聚合全网 100+ DEX）
// - 给 #/stocks/coins「聚合闪兑」使用：大陆/海外用户均通过本站边缘节点请求，免跨域、防屏蔽、自带 5 层交易安全校检
// - 平台路由服务费固定 0.3%（30 bps），使用两大聚合器原生分润直达收入钱包（FEE_TO），零新合约、纯非托管
// - 严格拦截 AiLGNS / LGNS（必须走本站 OTC 市场 #/otc & #/otc/swap）
// - GET  ?prices=1&chain=bsc|polygon|ethereum       → 边缘缓存 45 秒返回常用主流币 USD 实时参考价
// - GET  ?chain=...&src=0x..&dst=0x..&amt=..&sd=..&dd=.. → 并行询价 KyberSwap + ParaSwap，返回最优渠道与全渠道比价清单
// - POST { chain, src, dst, sd, dd, amt, sender, slip, via, sum, minOut } → 严格按用户确认的路线与最低到手构建交易（禁止静默换路线或降价放行，必须前端刷新报价让用户重新确认）
const KYBER = "0x6131b5fae19ea4f9d964eac0408e4408b66337b5"; // KyberSwap MetaAggregationRouterV2
const PARA = "0x6a000f20005980200259b80c5102003040001068"; // ParaSwap Augustus v6.2
const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const FEE_BPS = 30; // 0.3% 平台路由服务费
const FEE_TO = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 本站收入钱包（多链同地址）
const KBASE = "https://aggregator-api.kyberswap.com/";
const PAPI = "https://api.paraswap.io";
const H = { "x-client-id": "ailgns", "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", accept: "application/json" };

// 严格排除 AiLGNS / LGNS（含 Anubis 与 Polygon 合约）
const BLOCKED = {
  "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb": "AiLGNS",
  "0x4d1d808a081fdac440703b3765fc61f8028c06b8": "LGNS",
  "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01": "LGNS",
};

const CHAINS = {
  bsc: {
    id: 56, k: "bsc",
    priceKeys: {
      bnb: "bsc:0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c",
      sol: "bsc:0x570a5d26f7765ecb712c0924e4de545b89fd43df",
      btcb: "bsc:0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c",
      eth: "bsc:0x2170ed0880ac9a755fd29b2688956bd959f933f8",
      cake: "bsc:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82",
      xrp: "bsc:0x1d2f0da169ceb9fc7b3144628db156f3f6c60dbe",
      doge: "bsc:0xba2ae424d960c26247dd6c32edc70b295c744c43",
      ada: "bsc:0x3ee2200efb3400fabb9aacf31297cbdd1d435d47",
      link: "bsc:0xf8a0bf9cf54bb92f17374d9e9a321e6a111a51bd",
      uni: "bsc:0xbf5140a22578168fd562dccf235e5d43a02ce9b1",
      usdc: "bsc:0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d",
      dai: "bsc:0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3",
    },
  },
  polygon: {
    id: 137, k: "polygon",
    priceKeys: {
      pol: "polygon:0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270",
      weth: "polygon:0x7ceb23fd6bc0add59e62ac25578270cff1b9f619",
      wbtc: "polygon:0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6",
      usdc: "polygon:0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
      dai: "polygon:0x8f3cf7ad23cd3cadbd9735aff958023239c6a063",
      link: "polygon:0x53e0bca35ec356bd5dddfebbd1fc0fd03fabad39",
      aave: "polygon:0xd6df932a45c0f255f85145f286ea0b292b21c90b",
      uni: "polygon:0xb33eaad8d922b1083446dc23f610c2567fb5180f",
      quick: "polygon:0xb5c064f955d8e7f38fe0460c556a72987494ee17",
    },
  },
  ethereum: {
    id: 1, k: "ethereum",
    priceKeys: {
      eth: "ethereum:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
      wbtc: "ethereum:0x2260fac5e5542a773aa44fbcfedf7c193bc2c599",
      paxg: "ethereum:0x45804880de22913dafe09f4980848ece6ecbaf78",
      usdc: "ethereum:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
      dai: "ethereum:0x6b175474e89094c44da98b954eedeac495271d0f",
      link: "ethereum:0x514910771af9ca656af840dff83e8264ecf986ca",
      uni: "ethereum:0x1f9840a85d5af5bf1d1762f925bdaddc4201f984",
      aave: "ethereum:0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9",
      pepe: "ethereum:0x6982508145454ce325ddbe47a25d4ec3d2311933",
      shib: "ethereum:0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce",
      ondo: "ethereum:0xfaba6f8e4a5e8ab82f62fe7c39859fa577269be3",
    },
  },
};

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const numOk = (a) => /^\d{1,36}$/.test(String(a || "")) && BigInt(a) > 0n;
const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const short = (e) => String((e && e.message) || e || "").slice(0, 60);
const feeOf = (net) => String(BigInt(net) * BigInt(FEE_BPS) / BigInt(10000 - FEE_BPS));

async function reqJson(url, init, ms) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 9000);
  try {
    const r = await fetch(url, Object.assign({ signal: ctl.signal }, init));
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw new Error((j && (j.message || j.error)) || "HTTP " + r.status);
    return j;
  } finally { clearTimeout(t); }
}

function niceDex(name) {
  const s = String(name || "").trim();
  if (!s) return "";
  return s.replace(/^pmm-\d+\//i, "").replace(/pancakeswap|pancake/gi, "PancakeSwap")
    .replace(/uniswap/gi, "Uniswap").replace(/quickswap/gi, "QuickSwap").replace(/sushiswap/gi, "SushiSwap")
    .replace(/curve/gi, "Curve").replace(/balancer/gi, "Balancer").replace(/dodo/gi, "DODO")
    .replace(/[-_\s]*v(\d)/gi, " V$1").replace(/\s+/g, " ").trim().slice(0, 24);
}

// ---- KyberSwap ----
const kFeeOk = (s) => {
  const f = (s && s.extraFee) || {};
  return String(f.feeAmount) === String(FEE_BPS) && f.chargeFeeBy === "currency_out" && f.isInBps === true && low(f.feeReceiver) === FEE_TO;
};
const kSumOk = (s, P) => s && low(s.tokenIn) === P.src && low(s.tokenOut) === P.dst && String(s.amountIn) === P.amt && numOk(s.amountOut) && kFeeOk(s);

async function kQuote(P) {
  const q = "tokenIn=" + P.src + "&tokenOut=" + P.dst + "&amountIn=" + P.amt +
    "&feeAmount=" + FEE_BPS + "&chargeFeeBy=currency_out&isInBps=true&feeReceiver=" + FEE_TO;
  const j = await reqJson(KBASE + P.N.k + "/api/v1/routes?" + q, { headers: H }, 8000);
  const d = j.data || {}, s = d.routeSummary;
  if (j.code !== 0 || low(d.routerAddress) !== KYBER || !kSumOk(s, P)) throw new Error("Kyber 报价校验未通过");
  const dexSet = new Set();
  if (Array.isArray(s.route)) {
    s.route.forEach((branch) => {
      if (Array.isArray(branch)) branch.forEach((step) => { if (step && step.exchange) dexSet.add(niceDex(step.exchange)); });
    });
  }
  const rawOut = BigInt(s.amountOut);
  // KyberSwap /route/build 在 currency_out 分润模式下固定扣减 2 wei 舍入保护；
  // 询价阶段即按可构建净值输出，确保 POST /api/agg 严格 minPos >= wantMin 零误拦且零放水
  const out = String(rawOut > 2n ? rawOut - 2n : rawOut);
  return {
    via: "kyber", name: "KyberSwap 聚合", router: KYBER,
    out, fee: feeOf(out),
    outUsd: Number(s.amountOutUsd) || 0,
    gasUsd: Number(s.gasUsd) || 0,
    dexes: Array.from(dexSet).filter(Boolean).slice(0, 4),
    sum: s,
  };
}

async function kBuild(s, sender, slip, P) {
  const j = await reqJson(KBASE + P.N.k + "/api/v1/route/build", {
    method: "POST",
    headers: Object.assign({ "content-type": "application/json" }, H),
    body: JSON.stringify({ routeSummary: s, sender, recipient: sender, slippageTolerance: slip, source: "ailgns" }),
  }, 11000);
  const d = j.data || {};
  if (j.code !== 0) throw new Error(j.message || "Kyber 构建失败");
  return { to: low(d.routerAddress), data: low(d.data), value: String(d.transactionValue || "0"), out: String(d.amountOut || s.amountOut || ""), want: KYBER };
}

// ---- ParaSwap v6.2 ----
const pNet = (p) => String(p.destAmountAfterFee || "");
const pSumOk = (p, P) => p && low(p.srcToken) === P.src && low(p.destToken) === P.dst &&
  Number(p.network) === P.N.id && String(p.srcAmount) === P.amt &&
  numOk(p.destAmount) && numOk(p.destAmountAfterFee) &&
  Math.abs(Number(p.partnerFee || 0) - FEE_BPS / 100) < 0.001 &&
  low(p.contractAddress) === PARA;

async function pQuote(P) {
  const q = "srcToken=" + P.src + "&destToken=" + P.dst + "&amount=" + P.amt +
    "&srcDecimals=" + P.sd + "&destDecimals=" + P.dd + "&side=SELL&network=" + P.N.id +
    "&version=6.2&partner=ailgns&partnerAddress=" + FEE_TO + "&partnerFeeBps=" + FEE_BPS;
  const j = await reqJson(PAPI + "/prices?" + q, { headers: H }, 8000);
  const p = j.priceRoute;
  if (!pSumOk(p, P)) throw new Error("ParaSwap 报价校验未通过");
  const dexSet = new Set();
  if (Array.isArray(p.bestRoute)) {
    p.bestRoute.forEach((br) => {
      if (br && Array.isArray(br.swaps)) br.swaps.forEach((sw) => {
        if (sw && Array.isArray(sw.swapExchanges)) sw.swapExchanges.forEach((ex) => {
          if (ex && ex.exchange) dexSet.add(niceDex(ex.exchange));
        });
      });
    });
  }
  const out = pNet(p);
  return {
    via: "para", name: "ParaSwap 聚合", router: PARA,
    out, fee: String(BigInt(p.destAmount) - BigInt(out)),
    outUsd: Number(p.destUSD) || 0,
    gasUsd: Number(p.gasCostUSD) || 0,
    dexes: Array.from(dexSet).filter(Boolean).slice(0, 4),
    sum: p,
  };
}

async function pBuild(p, sender, slip, P) {
  const j = await reqJson(PAPI + "/transactions/" + P.N.id + "?ignoreChecks=true", {
    method: "POST",
    headers: Object.assign({ "content-type": "application/json" }, H),
    body: JSON.stringify({
      srcToken: P.src, destToken: P.dst, srcAmount: String(p.srcAmount),
      slippage: slip, priceRoute: p, userAddress: sender, receiver: sender,
      srcDecimals: P.sd, destDecimals: P.dd,
      partner: "ailgns", partnerAddress: FEE_TO, partnerFeeBps: FEE_BPS, isDirectFeeTransfer: true,
    }),
  }, 11000);
  return { to: low(j.to), data: low(j.data), value: String(j.value || "0"), out: pNet(p), want: PARA };
}

// ---- 主流币实时参考价（DeFiLlama Coins，边缘缓存 45 秒）----
async function getPrices(ctx, chainKey) {
  const N = CHAINS[chainKey];
  if (!N) return json({ error: "不支持该网络" }, 400);
  const cache = caches.default;
  const ck = new Request("https://ailgns.dev/api/agg?prices=1&v=1&chain=" + chainKey);
  try { const hit = await cache.match(ck); if (hit) return hit; } catch (e) { /* ignore */ }
  const keys = Object.keys(N.priceKeys);
  const ids = keys.map((k) => N.priceKeys[k]).join(",");
  let items = {}, ok = false;
  try {
    const j = await reqJson("https://coins.llama.fi/prices/current/" + ids, { headers: { "user-agent": "Mozilla/5.0" } }, 7000);
    const coins = (j && j.coins) || {};
    keys.forEach((k) => {
      const c = coins[N.priceKeys[k]];
      if (c && c.price > 0) items[k] = { px: c.price };
    });
    ok = Object.keys(items).length > 0;
  } catch (e) { /* ignore */ }
  const res = Response.json({ ok, chain: chainKey, items, at: Date.now() }, { headers: { "cache-control": "public, max-age=" + (ok ? 45 : 10) } });
  try { ctx.waitUntil(cache.put(ck, res.clone())); } catch (e) { /* ignore */ }
  return res;
}

function parseParams(o) {
  const chain = low(o.chain);
  const N = CHAINS[chain];
  if (!N) return { err: "暂不支持该网络（支持 BSC / Polygon / 以太坊）" };
  const src = low(o.src), dst = low(o.dst), amt = String(o.amt || "");
  const sd = Number(o.sd), dd = Number(o.dd);
  if (!isAddr(src) || !isAddr(dst) || src === dst) return { err: "币种合约地址不对" };
  if (BLOCKED[src] || BLOCKED[dst]) return { err: (BLOCKED[src] || BLOCKED[dst]) + " 请使用本站「OTC 闪兑」或 OTC 盘口交易（0 滑点免 DEX 卖税）" };
  if (!numOk(amt)) return { err: "兑换数量格式不对" };
  if (!Number.isInteger(sd) || sd < 0 || sd > 36 || !Number.isInteger(dd) || dd < 0 || dd > 36) return { err: "代币精度不对" };
  return { N, chain, src, dst, amt, sd, dd };
}

export async function onRequestGet(ctx) {
  const sp = new URL(ctx.request.url).searchParams;
  if (sp.get("prices") !== null) return getPrices(ctx, low(sp.get("chain") || "bsc"));
  const P = parseParams({
    chain: sp.get("chain"), src: sp.get("src"), dst: sp.get("dst"),
    amt: sp.get("amt"), sd: sp.get("sd"), dd: sp.get("dd"),
  });
  if (P.err) return json({ error: P.err }, 400);

  // 并行向 KyberSwap + ParaSwap 询价，自动选到手最高的渠道！
  const [rk, rp] = await Promise.allSettled([kQuote(P), pQuote(P)]);
  const okList = [];
  if (rk.status === "fulfilled") okList.push(rk.value);
  if (rp.status === "fulfilled") okList.push(rp.value);
  if (!okList.length) {
    const e1 = rk.status === "rejected" ? short(rk.reason) : "";
    const e2 = rp.status === "rejected" ? short(rp.reason) : "";
    return json({ error: "当前币种或数量暂未匹配到可用聚合路线（" + [e1, e2].filter(Boolean).join(" / ") + "）" }, 502);
  }
  okList.sort((a, b) => (BigInt(b.out) > BigInt(a.out) ? 1 : BigInt(b.out) < BigInt(a.out) ? -1 : 0));
  const best = okList[0];
  const quotes = okList.map((q) => ({ via: q.via, name: q.name, router: q.router, out: q.out, fee: q.fee, outUsd: q.outUsd, gasUsd: q.gasUsd, dexes: q.dexes }));
  return json({ ok: true, chain: P.chain, feeBps: FEE_BPS, best, quotes });
}

export async function onRequestPost(ctx) {
  let b;
  try { b = await ctx.request.json(); } catch (e) { return json({ error: "请求格式不对" }, 400); }
  const sender = low(b && b.sender);
  if (!isAddr(sender)) return json({ error: "钱包地址不对" }, 400);
  const P = parseParams(b || {});
  if (P.err) return json({ error: P.err }, 400);
  const via = b && b.via === "para" ? "para" : b && b.via === "kyber" ? "kyber" : "";
  if (!via) return json({ error: "缺少已确认的聚合路线参数" }, 400);
  const slip = Math.min(4900, Math.max(10, Math.round(Number(b && b.slip) || 100)));
  const wantMin = numOk(b && b.minOut) ? BigInt(b.minOut) : 0n;
  const s = b && b.sum;

  // 严格禁止静默切换备用路由或静默重新询价出低价交易：
  // 仅允许按用户页面已确认的 via + routeSummary 构建；主路由失效/过期一律拦截并要求前端重新报价让用户确认。
  if (!s || !(via === "para" ? pSumOk(s, P) : kSumOk(s, P))) {
    return json({ ok: false, needConfirm: true, code: "ROUTE_EXPIRED", error: "当前报价已失效，已自动拦下未生成交易，请核对最新报价后重新确认。" }, 409);
  }
  let t = null, err = null;
  const buildSame = () => (via === "para" ? pBuild(s, sender, slip, P) : kBuild(s, sender, slip, P));
  for (let attempt = 0; attempt < 2 && !t; attempt++) {
    try {
      t = await buildSame();
    } catch (e) {
      err = e;
      const msg = String((e && e.message) || e || "");
      // 仅对同一已确认 (via, sum) 的瞬时网络/上游限流错误重试 1 次，绝不切换路线或重新询低价
      if (attempt === 0 && /403|Forbidden|429|5\d\d|abort|timeout/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      break;
    }
  }
  if (!t) {
    return json({
      ok: false, needConfirm: true, code: "ROUTE_FAILED",
      error: "主路由构建失败或报价已过期（" + short(err) + "），已自动拦下未切换低价路线，请核对最新报价与最少到手后重新确认。",
    }, 409);
  }

  // 五道安全红线：白名单路由、原生币金额精准匹配、收币人与分润地址必须存在于 calldata、构建后的最少到手绝不低于用户确认值
  const wantVal = P.src === NATIVE ? P.amt : "0";
  if (
    t.to !== t.want ||
    String(t.value) !== wantVal ||
    !/^0x[0-9a-f]{100,80000}$/.test(t.data) ||
    t.data.indexOf(sender.slice(2)) < 0 ||
    t.data.indexOf(FEE_TO.slice(2)) < 0 ||
    !numOk(t.out)
  ) {
    return json({ error: "聚合交易未通过安全校检，已自动拦截，你的币没有动。" }, 502);
  }
  const out = BigInt(t.out);
  const minRaw = out * BigInt(10000 - slip) / 10000n;
  const minPos = minRaw > 0n ? minRaw : 1n;
  if (wantMin > 0n && minPos < wantMin) {
    return json({
      ok: false, needConfirm: true, code: "MIN_OUT_DROP",
      out: String(out), min: String(minPos),
      error: "最新最少到手金额低于页面原确认值，已自动拦下未发起签名，请核对最新报价后重新确认。",
    }, 409);
  }
  return json({ ok: true, chain: P.chain, to: t.to, router: t.to, data: t.data, value: wantVal, out: String(out), min: String(minPos), slip, via, feeBps: FEE_BPS });
}
