// 💴 币种直转人民币 API（Anubis 链 DAI / AiLGNS / LGNS 一键直兑 + BAXS 外部 USDT 充币）
//   GET  /api/cnh[?order=CNH-...&orders=id1,id2&a=0x...]
//        → 公开返回：实时 Anubis 链币价（DAI / AiLGNS / LGNS）、通道配置、HKT 换汇窗口 + 客户本人脱敏单据
//        → 携带管理口令（x-key / key，admin=1）：返回完整未脱敏订单列表，支持一键复制给 BAXS 及导出批量 CSV
//   POST /api/cnh
//        action: "create"        → 创建直转人民币订单（Anubis 链 DAI/AiLGNS/LGNS 或 外部 TRC20/ERC20/SOL USDT），拦截被盗/黑客黑名单
//        action: "verify_anubis" → 直连 Anubis RPC 核验 ERC-20 Transfer 真实到账金额并自动推进状态至「资产已到账 · 待换汇打款」（防重放）
//        action: "submit_tx"     → 外部链 USDT 提交/更新转账哈希（防重放；若为 ANUBIS 订单自动走链上核验）
//        action: "admin_cfg"     → 站长配置 Anubis 直收钱包、BAXS 充币地址、币种加点、汇率与上下限
//        action: "admin_status"  → 站长推进订单状态并向客户钱包发送小铃铛站内信

import { rpcFetch } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";
import { pushInbox } from "../../lib/inbox.js";
import { alertOwner } from "../../lib/alert.js";
import { getRefundBlockInfo } from "../../lib/flagged.js";
import {
  ANUBIS_TOKENS,
  ANUBIS_TOKEN_LIST,
  CNH_NETS,
  CNH_BANKS,
  CNH_STATUS_META,
  normalizeCfg,
  normalizeAsset,
  isValidAnubisAsset,
  calcAssetQuote,
  getCnhFxWindow,
  isValidNet,
  isValidDepositAddr,
  isValidChainTx,
  normalizeChainTx,
  validateRecipient,
  maskOrderPublic,
  makeOrderId,
  round2,
  round6
} from "../../lib/cnh.js";

const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const K_CFG = "cnh:cfg:v1";
const K_IDX = "cnh:idx:v1";
const K_ORD = (id) => "cnh:o:" + id;
const K_TX = (net, tx) => "cnh:tx:" + net + ":" + tx;

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const padTopic = (a) => "0x" + low(a).replace(/^0x/, "").padStart(64, "0");
const padCall = (a) => low(a).replace(/^0x/, "").padStart(64, "0");
const keyOk = (env, k) => !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));
const J = (o, s) => new Response(JSON.stringify(o), {
  status: s || 200,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});

async function rpc(method, params) {
  let err;
  for (let k = 0; k < RPCS.length * 2; k++) {
    try {
      const r = await rpcFetch(RPCS[k % RPCS.length], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
      });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || "rpc error");
      return j.result;
    } catch (e) { err = e; }
  }
  throw err;
}

// 实时读取 Anubis 链 DAI / AiLGNS / LGNS 价格（优先 KV 秒读，缺失直读链上 RocketSwap 主池）
async function getAnubisPrices(kv) {
  let ailPx = 0;
  let lgnsPx = 0;

  try {
    if (kv) {
      const [kc, mkt] = await Promise.all([
        kv.get("kc:1m:v2", "json").catch(() => null),
        kv.get("ave:mkt:v3", "json").catch(() => null)
      ]);
      if (kc && Number(kc.cur) > 10 && Number(kc.cur) < 1e6) ailPx = round6(Number(kc.cur));
      const toks = mkt && Array.isArray(mkt.tokens) ? mkt.tokens : [];
      for (const t of toks) {
        const sym = String((t && t.sym) || "").toUpperCase();
        const px = Number((t && t.px) || 0);
        if (!ailPx && sym === "AILGNS" && px > 10 && px < 1e6) ailPx = round6(px);
        if (!lgnsPx && sym === "LGNS" && px > 0.001 && px < 1000) lgnsPx = round6(px);
      }
    }
  } catch (e) {}

  // 直连 Anubis 链上池子兜底（保证任何时候都有 100% 真实链上价格）
  if (!ailPx) {
    try {
      const [bDai, bAil] = await Promise.all([
        rpc("eth_call", [{ to: ANUBIS_TOKENS.DAI.addr, data: "0x70a08231" + padCall(ANUBIS_TOKENS.AiLGNS.pool) }, "latest"]),
        rpc("eth_call", [{ to: ANUBIS_TOKENS.AiLGNS.addr, data: "0x70a08231" + padCall(ANUBIS_TOKENS.AiLGNS.pool) }, "latest"])
      ]);
      const u = Number(BigInt(bDai || "0x0")) / 1e18;
      const a = Number(BigInt(bAil || "0x0")) / 1e18;
      if (u > 0 && a > 0) ailPx = round6(u / a);
    } catch (e) {}
  }
  if (!lgnsPx) {
    try {
      const [bDai, bLg] = await Promise.all([
        rpc("eth_call", [{ to: ANUBIS_TOKENS.DAI.addr, data: "0x70a08231" + padCall(ANUBIS_TOKENS.LGNS.pool) }, "latest"]),
        rpc("eth_call", [{ to: ANUBIS_TOKENS.LGNS.addr, data: "0x70a08231" + padCall(ANUBIS_TOKENS.LGNS.pool) }, "latest"])
      ]);
      const u = Number(BigInt(bDai || "0x0")) / 1e18;
      const l = Number(BigInt(bLg || "0x0")) / 1e9; // LGNS 为 9 位精度！
      if (u > 0 && l > 0) lgnsPx = round6(u / l);
    } catch (e) {}
  }

  return { DAI: 1, AiLGNS: ailPx, LGNS: lgnsPx, USDT: 1, updatedAt: Date.now() };
}

async function loadBlacklist(kv) {
  if (!kv) return {};
  const m = await kv.get("lpmatch:blacklist", "json").catch(() => null);
  return m && typeof m === "object" ? m : {};
}

async function loadCfg(kv) {
  const saved = kv ? await kv.get(K_CFG, "json").catch(() => null) : null;
  return normalizeCfg(saved);
}

async function loadIndex(kv) {
  if (!kv) return [];
  const idx = await kv.get(K_IDX, "json").catch(() => null);
  return Array.isArray(idx) ? idx : [];
}

async function saveOrder(kv, order, prependIdx) {
  await kv.put(K_ORD(order.id), JSON.stringify(order));
  if (prependIdx) {
    const idx = await loadIndex(kv);
    const next = [order.id].concat(idx.filter((x) => x !== order.id)).slice(0, 300);
    await kv.put(K_IDX, JSON.stringify(next));
  }
}

async function loadOrdersByIds(kv, ids) {
  if (!kv || !ids.length) return [];
  const res = await Promise.all(ids.map((id) => kv.get(K_ORD(id), "json").catch(() => null)));
  return res.filter((x) => x && x.id);
}

function buildPublicCfg(cfg, prices) {
  const nets = CNH_NETS.map((n) => ({
    id: n.id,
    label: n.label,
    short: n.short,
    badge: n.badge,
    token: n.token,
    eta: n.eta,
    minDeposit: n.minDeposit,
    explorerTx: n.explorerTx,
    depositAddr: cfg.addrs[n.id] || "",
    ready: !!(cfg.addrs[n.id])
  }));
  const anubisReady = !!(cfg.anubisEnabled && isAddr(cfg.anubisAddr));
  const anubisTokens = ANUBIS_TOKEN_LIST.map((t) => ({
    id: t.id,
    sym: t.sym,
    name: t.name,
    tag: t.tag,
    addr: t.addr,
    dec: t.dec,
    ico: t.ico,
    quick: t.quick,
    priceUsd: Number((prices && prices[t.id]) || t.fixedUsd || 0),
    spreadBps: t.id === "DAI" ? cfg.daiSpreadBps : cfg.tokenSpreadBps,
    ready: anubisReady && (t.id === "DAI" || Number((prices && prices[t.id]) || 0) > 0)
  }));
  return {
    anubisEnabled: cfg.anubisEnabled,
    anubisAddr: cfg.anubisAddr,
    anubisReady,
    anubisTokens,
    daiSpreadBps: cfg.daiSpreadBps,
    tokenSpreadBps: cfg.tokenSpreadBps,
    usdtToUsd: cfg.usdtToUsd,
    cryptoFeeBps: cfg.cryptoFeeBps,
    usdToCnh: cfg.usdToCnh,
    rmbTransferFee: cfg.rmbTransferFee,
    platformFeeBps: cfg.platformFeeBps,
    daiCapBps: cfg.daiCapBps,
    platformCapBps: cfg.platformCapBps,
    minUsdt: cfg.minUsdt,
    maxUsdt: cfg.maxUsdt,
    addrs: cfg.addrs,
    nets,
    anyUsdtReady: nets.some((x) => x.ready),
    anyNetReady: anubisReady || nets.some((x) => x.ready),
    paused: cfg.paused,
    notice: cfg.notice,
    updatedAt: cfg.updatedAt
  };
}

// Anubis 链上 ERC-20 Transfer 回执核验（防假哈希 / 防少转 / 防黑客洗钱 / 防重放）
async function verifyAnubisOrderTx(kv, env, cfg, order, rawTx, prices) {
  if (!isValidChainTx("ANUBIS", rawTx)) {
    return { ok: false, status: 400, error: "请输入有效的 Anubis 链交易哈希（0x 开头 66 位）" };
  }
  const txHash = normalizeChainTx("ANUBIS", rawTx);
  const dup = await kv.get(K_TX("ANUBIS", txHash));
  if (dup && dup !== order.id) {
    return { ok: false, status: 409, error: "该笔 Anubis 交易已绑定过订单 " + dup + "，不能重复使用" };
  }

  const tok = ANUBIS_TOKENS[normalizeAsset(order.asset)];
  if (!tok) return { ok: false, status: 400, error: "订单币种不支持链上核验" };

  let rc = null;
  for (let i = 0; i < 4; i++) {
    rc = await rpc("eth_getTransactionReceipt", [txHash]).catch(() => null);
    if (rc && rc.blockNumber) break;
    await new Promise((r) => setTimeout(r, 900));
  }
  if (!rc || !rc.blockNumber) {
    return { ok: false, status: 409, error: "交易尚未上链确认，请等待 2–3 秒后点「立即核验到账」重试" };
  }
  if (rc.status !== "0x1") {
    return { ok: false, status: 400, error: "该笔链上交易执行失败（status != 1），未扣款" };
  }

  const toTopic = padTopic(order.depositAddr);
  let rawSum = 0n;
  let actualFrom = "";
  for (const lg of rc.logs || []) {
    if (low(lg.address) === tok.addr && lg.topics && lg.topics[0] === T_XFER && low(lg.topics[2]) === toTopic) {
      rawSum += BigInt(lg.data || "0x0");
      if (!actualFrom && lg.topics[1] && lg.topics[1].length === 66) {
        actualFrom = "0x" + low(lg.topics[1]).slice(26);
      }
    }
  }
  if (rawSum <= 0n) {
    return { ok: false, status: 400, error: "未在该笔交易中查到转入官方专户的 " + tok.sym + " 转账记录，请核对地址与币种" };
  }

  // 防盗/黑客地址二次兜底拦截（核验真实链上转出钱包）
  const bl = await loadBlacklist(kv);
  const blkFrom = getRefundBlockInfo(actualFrom || rc.from || "", bl);
  if (blkFrom) {
    return { ok: false, status: 403, error: "该转出钱包已列入安全冻结/黑客黑名单，禁止通过法币通道兑付，请联系客服核实。" };
  }

  const scale = tok.dec === 9 ? 1e9 : 1e18;
  const actualAmt = tok.dec === 9
    ? round6(Number(rawSum) / scale)
    : round6(Number(rawSum / 10n ** 12n) / 1e6);

  // 防止少转套利：实收数量不得低于下单数量 95%，且折合金额不得低于最低限额
  if (order.tokenAmt > 0 && actualAmt < order.tokenAmt * 0.95) {
    return { ok: false, status: 400, error: "链上实收 " + actualAmt + " " + tok.sym + " 少于下单数量 " + order.tokenAmt + " " + tok.sym + "，请核对后联系客服处理" };
  }

  // 30 分钟内沿用下单锁价，超时按实时最新链上价重算
  const usePx = (Date.now() - Number(order.createdAt || 0) <= 30 * 60e3 && Number(order.tokenPriceUsd) > 0)
    ? { [tok.id]: Number(order.tokenPriceUsd) }
    : prices;
  const finalQuote = calcAssetQuote(tok.id, actualAmt, usePx, cfg);
  if (finalQuote.equivUsdt < cfg.minUsdt * 0.95) {
    return { ok: false, status: 400, error: "实收折合 $" + finalQuote.equivUsdt + " 低于最低起兑 $" + cfg.minUsdt };
  }

  const now = Date.now();
  order.txHash = txHash;
  order.fromAddr = low(actualFrom || rc.from || "");
  if (!order.wallet && isAddr(order.fromAddr)) order.wallet = order.fromAddr;
  order.tokenAmt = actualAmt;
  order.tokenPriceUsd = finalQuote.tokenPriceUsd;
  order.usdt = finalQuote.equivUsdt;
  order.quote = finalQuote;
  order.chainVerified = true;
  order.chainBlock = parseInt(rc.blockNumber, 16);
  order.status = "usdt_received";
  order.txSubmittedAt = now;
  order.updatedAt = now;

  await saveOrder(kv, order, false);
  await kv.put(K_TX("ANUBIS", txHash), order.id);

  try {
    const msg = "✅ Anubis 链上已自动核验到账 · " + order.id + "\n" +
      "实收：" + actualAmt + " " + tok.sym + "（折合 $" + finalQuote.equivUsdt.toFixed(2) + "）→ 预计打款 ¥" + finalQuote.cnhNet.toFixed(2) + " CNH\n" +
      "银行：" + (order.recipient ? order.recipient.bankName : "—") + " · 区块 #" + order.chainBlock + "\n" +
      "资产已进 Anubis 专户，请到 #/cnh/admin 安排 BAXS 人民币打款。";
    await alertOwner(env, kv, "cnh:anubis:" + order.id, 300, msg, "#/cnh/admin", true);
  } catch (e) {}

  return { ok: true, order };
}

export async function onRequestGet({ request, env }) {
  const kv = env.TEAM_KV;
  if (!kv) return J({ ok: false, error: "KV 未配置" }, 500);

  const url = new URL(request.url);
  const hdrKey = request.headers.get("x-key") || "";
  const reqKey = hdrKey || url.searchParams.get("key") || "";
  const wantAdmin = url.searchParams.get("admin") === "1";
  const isAdmin = keyOk(env, reqKey);
  if (wantAdmin && !isAdmin) return J({ ok: false, error: "管理口令不对" }, 403);

  const [cfg, prices] = await Promise.all([loadCfg(kv), getAnubisPrices(kv)]);
  const fxWindow = getCnhFxWindow(Date.now());
  const pubCfg = buildPublicCfg(cfg, prices);

  // 站长后台：返回完整未脱敏订单，支持一键复制给 BAXS 及导出批量打款 CSV
  if (wantAdmin && isAdmin) {
    const idx = await loadIndex(kv);
    const orders = await loadOrdersByIds(kv, idx.slice(0, 120));
    const stats = {
      total: orders.length,
      pending: orders.filter((x) => x.status === "pending_usdt" || x.status === "paid_usdt" || x.status === "usdt_received" || x.status === "baxs_processing").length,
      done: orders.filter((x) => x.status === "done").length,
      doneUsdt: round2(orders.filter((x) => x.status === "done").reduce((s, x) => s + Number(x.usdt || 0), 0)),
      doneCnh: round2(orders.filter((x) => x.status === "done").reduce((s, x) => s + Number(x.actualCnh || (x.quote && x.quote.cnhNet) || 0), 0))
    };
    return J({
      ok: true,
      now: Date.now(),
      cfg: pubCfg,
      prices,
      fxWindow,
      banks: CNH_BANKS,
      statusMeta: CNH_STATUS_META,
      stats,
      orders
    });
  }

  // 客户测试页：仅返回查询的本人脱敏单据（绝不泄露未脱敏身份与卡号）
  const qIds = [];
  const one = String(url.searchParams.get("order") || "").trim().toUpperCase();
  if (/^CNH-\d{8}-[A-Z0-9]{4,8}$/.test(one)) qIds.push(one);
  const many = String(url.searchParams.get("orders") || "").trim();
  if (many) {
    for (const raw of many.split(",").slice(0, 20)) {
      const id = raw.trim().toUpperCase();
      if (/^CNH-\d{8}-[A-Z0-9]{4,8}$/.test(id) && qIds.indexOf(id) < 0) qIds.push(id);
    }
  }

  let myOrders = [];
  if (qIds.length) {
    myOrders = await loadOrdersByIds(kv, qIds);
  }
  const wallet = low(url.searchParams.get("a") || "");
  if (isAddr(wallet)) {
    const idx = await loadIndex(kv);
    const recent = await loadOrdersByIds(kv, idx.slice(0, 60));
    for (const o of recent) {
      if ((low(o.wallet) === wallet || low(o.fromAddr) === wallet) && !myOrders.some((x) => x.id === o.id)) {
        myOrders.push(o);
      }
    }
  }
  myOrders.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  return J({
    ok: true,
    now: Date.now(),
    cfg: pubCfg,
    prices,
    fxWindow,
    banks: CNH_BANKS,
    statusMeta: CNH_STATUS_META,
    orders: myOrders.slice(0, 20).map(maskOrderPublic)
  });
}

export async function onRequestPost({ request, env }) {
  const kv = env.TEAM_KV;
  if (!kv) return J({ ok: false, error: "KV 未配置" }, 500);
  let b = {};
  try { b = await request.json(); } catch (e) { return J({ ok: false, error: "请求体不是有效 JSON" }, 400); }

  const action = String(b.action || "");
  const hdrKey = request.headers.get("x-key") || "";
  const cfg = await loadCfg(kv);

  // 1) 创建直转人民币订单（Anubis 链 DAI / AiLGNS / LGNS 或 外部 USDT TRC20 / ERC20 / SOL）
  if (action === "create") {
    if (cfg.paused) return J({ ok: false, error: "通道当前已暂停接单，请稍后再试" }, 403);
    const net = String(b.net || "").toUpperCase();
    if (!isValidNet(net)) return J({ ok: false, error: "不支持的网络类型" }, 400);

    const wallet = isAddr(b.wallet) ? low(b.wallet) : "";
    if (wallet) {
      const bl = await loadBlacklist(kv);
      const blk = getRefundBlockInfo(wallet, bl);
      if (blk) return J({ ok: false, error: "该钱包已列入安全冻结/黑客黑名单，禁止使用法币兑付通道。" }, 403);
    }

    const vr = validateRecipient(b.recipient || b);
    if (!vr.ok) return J({ ok: false, error: vr.error }, 400);

    let asset = "USDT";
    let tokenAmt = 0;
    let depositAddr = "";
    let quote = null;

    if (net === "ANUBIS") {
      if (!cfg.anubisEnabled || !isAddr(cfg.anubisAddr)) {
        return J({ ok: false, error: "Anubis 链直兑暂未开启，请先在后台 #/cnh/admin 配置 Anubis 收款钱包" }, 400);
      }
      asset = normalizeAsset(b.asset || "DAI");
      if (!isValidAnubisAsset(asset)) return J({ ok: false, error: "Anubis 链仅支持 DAI / AiLGNS / LGNS" }, 400);
      tokenAmt = round6(Number(b.tokenAmt != null ? b.tokenAmt : b.amount));
      if (!(tokenAmt > 0)) return J({ ok: false, error: "请输入大于 0 的 " + asset + " 数量" }, 400);
      const prices = await getAnubisPrices(kv);
      if (asset !== "DAI" && !(Number(prices[asset]) > 0)) {
        return J({ ok: false, error: "暂时读不到 " + asset + " 链上实时价格，请稍后重试" }, 503);
      }
      quote = calcAssetQuote(asset, tokenAmt, prices, cfg);
      if (quote.equivUsdt < cfg.minUsdt) {
        return J({ ok: false, error: "折合金额 $" + quote.equivUsdt.toFixed(2) + " 低于最低起兑金额 $" + cfg.minUsdt }, 400);
      }
      if (quote.equivUsdt > cfg.maxUsdt) {
        return J({ ok: false, error: "折合金额 $" + quote.equivUsdt.toFixed(2) + " 超过单笔上限 $" + cfg.maxUsdt }, 400);
      }
      depositAddr = cfg.anubisAddr;
    } else {
      depositAddr = cfg.addrs[net] || "";
      if (!depositAddr) {
        return J({ ok: false, error: net + " 充币地址尚未在后台配置，请先到 #/cnh/admin 填入 BAXS 充币地址" }, 400);
      }
      const usdt = round2(Number(b.usdt != null ? b.usdt : b.tokenAmt));
      if (!(usdt >= cfg.minUsdt)) return J({ ok: false, error: "最低测试金额为 " + cfg.minUsdt + " USDT" }, 400);
      if (usdt > cfg.maxUsdt) return J({ ok: false, error: "单笔上限为 " + cfg.maxUsdt + " USDT" }, 400);
      asset = "USDT";
      tokenAmt = usdt;
      quote = calcAssetQuote("USDT", usdt, { USDT: 1 }, cfg);
    }

    let txHash = "";
    if (net !== "ANUBIS" && b.txHash && String(b.txHash).trim()) {
      if (!isValidChainTx(net, b.txHash)) {
        return J({ ok: false, error: net + " 交易哈希格式不对，请留空先下单，转出后再提交" }, 400);
      }
      txHash = normalizeChainTx(net, b.txHash);
      const dup = await kv.get(K_TX(net, txHash));
      if (dup) return J({ ok: false, error: "该笔转账哈希已绑定过测试单 " + dup + "，不能重复使用" }, 409);
    }

    const now = Date.now();
    let id = makeOrderId(now);
    if (await kv.get(K_ORD(id))) id = makeOrderId(now + 1000);

    const order = {
      id,
      status: txHash ? "paid_usdt" : "pending_usdt",
      net,
      asset,
      tokenAmt,
      tokenPriceUsd: quote.tokenPriceUsd,
      usdt: quote.equivUsdt,
      depositAddr,
      quote,
      rateSnap: {
        daiSpreadBps: cfg.daiSpreadBps,
        tokenSpreadBps: cfg.tokenSpreadBps,
        usdtToUsd: cfg.usdtToUsd,
        cryptoFeeBps: cfg.cryptoFeeBps,
        usdToCnh: cfg.usdToCnh,
        rmbTransferFee: cfg.rmbTransferFee,
        platformFeeBps: cfg.platformFeeBps
      },
      txHash,
      chainVerified: false,
      chainBlock: 0,
      fromAddr: "",
      wallet,
      recipient: vr.recipient,
      baxsRef: "",
      actualCnh: 0,
      adminNote: "",
      createdAt: now,
      txSubmittedAt: txHash ? now : 0,
      updatedAt: now,
      doneAt: 0
    };

    await saveOrder(kv, order, true);
    if (txHash) await kv.put(K_TX(net, txHash), id);

    // 外部链下单立刻提醒站长；Anubis 一键直兑由 verify_anubis 到账后立即提醒（手动模式也发提醒）
    if (net !== "ANUBIS" || b.manual) {
      try {
        const fx = getCnhFxWindow(now);
        const msg = "💴 新直转人民币单 " + id + "\n" +
          "资产：" + tokenAmt + " " + asset + "（" + net + "，折合 $" + quote.equivUsdt.toFixed(2) + "）→ 预计 ¥" + quote.cnhNet.toFixed(2) + " CNH\n" +
          "银行：" + vr.recipient.bankName + " · 窗口：" + (fx.open ? "开放中" : "08:00-09:00 HKT 休市") + "\n" +
          "请到 #/cnh/admin 核验入账并在 BAXS 打款。";
        await alertOwner(env, kv, "cnh:new:" + id, 600, msg, "#/cnh/admin", true);
      } catch (e) {}
    }

    return J({ ok: true, order: maskOrderPublic(order) });
  }

  // 2) Anubis 链上自动核验 ERC-20 到账回执（DAI / AiLGNS / LGNS）
  if (action === "verify_anubis") {
    const id = String(b.orderId || "").trim().toUpperCase();
    if (!/^CNH-\d{8}-[A-Z0-9]{4,8}$/.test(id)) return J({ ok: false, error: "订单号格式不对" }, 400);
    const order = await kv.get(K_ORD(id), "json").catch(() => null);
    if (!order || !order.id) return J({ ok: false, error: "找不到该订单" }, 404);
    if (order.net !== "ANUBIS") return J({ ok: false, error: "非 Anubis 链订单，请使用普通哈希提交" }, 400);
    if (order.chainVerified && order.status !== "pending_usdt") {
      return J({ ok: true, order: maskOrderPublic(order) });
    }
    const prices = await getAnubisPrices(kv);
    const res = await verifyAnubisOrderTx(kv, env, cfg, order, b.txHash, prices);
    if (!res.ok) return J({ ok: false, error: res.error }, res.status || 400);
    return J({ ok: true, order: maskOrderPublic(res.order) });
  }

  // 3) 提交 / 补填转账哈希（Anubis 单自动走链上核验，外部 USDT 走防重放登记）
  if (action === "submit_tx") {
    const id = String(b.orderId || "").trim().toUpperCase();
    if (!/^CNH-\d{8}-[A-Z0-9]{4,8}$/.test(id)) return J({ ok: false, error: "订单号格式不对" }, 400);
    const order = await kv.get(K_ORD(id), "json").catch(() => null);
    if (!order || !order.id) return J({ ok: false, error: "找不到该测试订单" }, 404);
    if (order.status === "done" || order.status === "refunded" || order.status === "cancelled") {
      return J({ ok: false, error: "该订单已结束，无法再修改交易哈希" }, 409);
    }

    if (order.net === "ANUBIS") {
      const prices = await getAnubisPrices(kv);
      const res = await verifyAnubisOrderTx(kv, env, cfg, order, b.txHash, prices);
      if (!res.ok) return J({ ok: false, error: res.error }, res.status || 400);
      return J({ ok: true, order: maskOrderPublic(res.order) });
    }

    const rawTx = String(b.txHash || "").trim();
    if (!isValidChainTx(order.net, rawTx)) {
      return J({ ok: false, error: "请输入有效的 " + order.net + " 转账交易哈希（TxHash）" }, 400);
    }
    const txHash = normalizeChainTx(order.net, rawTx);
    const dup = await kv.get(K_TX(order.net, txHash));
    if (dup && dup !== order.id) {
      return J({ ok: false, error: "该转账哈希已绑定过测试单 " + dup + "，请核对后再提交" }, 409);
    }

    order.txHash = txHash;
    if (order.status === "pending_usdt") order.status = "paid_usdt";
    order.txSubmittedAt = Date.now();
    order.updatedAt = Date.now();
    await saveOrder(kv, order, false);
    await kv.put(K_TX(order.net, txHash), order.id);

    try {
      const msg = "✅ 测试单 " + order.id + " 已提交 " + order.net + " 转账哈希\n" +
        "金额：" + order.usdt + " USDT → 预计 ¥" + (order.quote ? order.quote.cnhNet.toFixed(2) : "—") + "\n" +
        "哈希：" + txHash.slice(0, 18) + "…\n请核对 BAXS 到账后安排 RMB Settlement 打款。";
      await alertOwner(env, kv, "cnh:tx:" + order.id, 300, msg, "#/cnh/admin", true);
    } catch (e) {}

    return J({ ok: true, order: maskOrderPublic(order) });
  }

  // ── 以下仅限站长管理口令（FEEDBACK_KEY / BACKUP_KEY） ──
  if (!keyOk(env, b.key || hdrKey)) return J({ ok: false, error: "管理口令不对" }, 403);

  // 4) 站长保存 Anubis 直收钱包 + BAXS 充币地址与汇率费率配置
  if (action === "admin_cfg") {
    const anubisAddr = String(b.anubisAddr !== undefined ? b.anubisAddr : cfg.anubisAddr).trim().toLowerCase();
    if (anubisAddr && !isAddr(anubisAddr)) {
      return J({ ok: false, error: "Anubis 收款钱包格式不对（需 0x 开头 42 位地址，或留空停用）" }, 400);
    }
    const addrs = {
      TRC20: String((b.addrs && b.addrs.TRC20) || b.trc20 || "").trim(),
      ERC20: String((b.addrs && b.addrs.ERC20) || b.erc20 || "").trim(),
      SOL: String((b.addrs && b.addrs.SOL) || b.sol || "").trim()
    };
    for (const net of ["TRC20", "ERC20", "SOL"]) {
      if (!isValidDepositAddr(net, addrs[net])) {
        return J({ ok: false, error: net + " 充币地址格式不对，请直接从 biz.baxs.ca 复制完整地址" }, 400);
      }
    }
    const nextCfg = normalizeCfg({
      anubisEnabled: b.anubisEnabled !== undefined ? !!b.anubisEnabled : cfg.anubisEnabled,
      anubisAddr,
      daiSpreadBps: b.daiSpreadBps !== undefined ? b.daiSpreadBps : cfg.daiSpreadBps,
      tokenSpreadBps: b.tokenSpreadBps !== undefined ? b.tokenSpreadBps : cfg.tokenSpreadBps,
      usdtToUsd: b.usdtToUsd,
      cryptoFeeBps: b.cryptoFeeBps,
      usdToCnh: b.usdToCnh,
      rmbTransferFee: b.rmbTransferFee,
      platformFeeBps: b.platformFeeBps,
      daiCapBps: b.daiCapBps !== undefined ? b.daiCapBps : cfg.daiCapBps,
      platformCapBps: b.platformCapBps !== undefined ? b.platformCapBps : cfg.platformCapBps,
      minUsdt: b.minUsdt,
      maxUsdt: b.maxUsdt,
      addrs,
      paused: !!b.paused,
      notice: b.notice,
      updatedAt: Date.now()
    });
    if (nextCfg.minUsdt > nextCfg.maxUsdt) {
      return J({ ok: false, error: "最低起兑金额不能大于单笔上限" }, 400);
    }
    await kv.put(K_CFG, JSON.stringify(nextCfg));
    const prices = await getAnubisPrices(kv);
    return J({ ok: true, cfg: buildPublicCfg(nextCfg, prices), prices });
  }

  // 5) 站长更新订单履约状态（已到账 / BAXS 打款中 / 人民币已到账 / 退回 / 取消）
  if (action === "admin_status") {
    const id = String(b.orderId || "").trim().toUpperCase();
    const nextStatus = String(b.status || "");
    if (!CNH_STATUS_META[nextStatus]) return J({ ok: false, error: "无效状态" }, 400);
    const order = await kv.get(K_ORD(id), "json").catch(() => null);
    if (!order || !order.id) return J({ ok: false, error: "找不到该测试订单" }, 404);

    order.status = nextStatus;
    if (b.baxsRef !== undefined) order.baxsRef = String(b.baxsRef || "").trim().slice(0, 80);
    if (b.actualCnh !== undefined && b.actualCnh !== "") {
      const n = round2(Number(b.actualCnh));
      if (n >= 0) order.actualCnh = n;
    }
    if (b.adminNote !== undefined) order.adminNote = String(b.adminNote || "").trim().slice(0, 200);
    order.updatedAt = Date.now();
    if (nextStatus === "done") {
      if (!(order.actualCnh > 0) && order.quote && order.quote.cnhNet > 0) order.actualCnh = order.quote.cnhNet;
      order.doneAt = Date.now();
    }
    await saveOrder(kv, order, false);

    // 若客户绑定/支付了钱包，自动发小铃铛站内信
    const notifyWal = isAddr(order.wallet) ? order.wallet : (isAddr(order.fromAddr) ? order.fromAddr : "");
    if (notifyWal && (nextStatus === "done" || nextStatus === "refunded" || nextStatus === "usdt_received")) {
      const assetLabel = (order.tokenAmt || order.usdt) + " " + (order.asset || "USDT");
      let msg = "";
      if (nextStatus === "usdt_received") {
        msg = "💴 订单 " + order.id + " 的 " + assetLabel + " 已确认到账，正在通过 BAXS 安排人民币打款至你的银行卡。";
      } else if (nextStatus === "done") {
        msg = "✅ 订单 " + order.id + " 人民币 ¥" + Number(order.actualCnh || 0).toFixed(2) + " 已汇出至你的 " + (order.recipient ? order.recipient.bankName : "银行卡") + (order.baxsRef ? ("（BAXS 参考号：" + order.baxsRef + "）") : "") + "，请查收！";
      } else if (nextStatus === "refunded") {
        msg = "↩️ 订单 " + order.id + " 已处理退回 " + assetLabel + (order.adminNote ? ("：" + order.adminNote) : "") + "。";
      }
      if (msg) {
        try { await pushInbox(kv, notifyWal, "sys", msg, "#/cnh"); } catch (e) {}
      }
    }

    return J({ ok: true, order });
  }

  return J({ ok: false, error: "未知操作" }, 400);
}
