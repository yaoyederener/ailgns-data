// 💴 USDT 直转人民币（BAXS 通道内测）API（隐藏内测接口，前台导航与客服不露出）
//   GET  /api/cnh[?order=CNH-...&orders=id1,id2&a=0x...]
//        → 公开返回：通道配置（已配置地址的网络、实时两步参考汇率/费率、HKT 换汇窗口状态）+ 客户本人的脱敏测试单
//        → 携带合法管理口令（x-key / key）：返回完整未脱敏测试单列表，便于站长一键复制或在 BAXS 批量打款
//   POST /api/cnh
//        action: "create"        → 创建 USDT → 人民币测试单，校验 5 项 BAXS 大陆个人收款信息并提醒站长
//        action: "submit_tx"     → 提交/更新该笔订单的 USDT 转账哈希（带防重放校验）
//        action: "admin_cfg"     → 站长配置 BAXS 充币地址（TRC20/ERC20/SOL）、实时汇率、费率、上下限与暂停开关
//        action: "admin_status"  → 站长推进订单状态（确认到账 / BAXS 打款中 / 人民币已到账 / 退回 / 取消）并发送站内信

import { pushInbox } from "../../lib/inbox.js";
import { alertOwner } from "../../lib/alert.js";
import {
  CNH_NETS,
  CNH_BANKS,
  CNH_STATUS_META,
  normalizeCfg,
  calcCnhQuote,
  getCnhFxWindow,
  isValidNet,
  isValidDepositAddr,
  isValidChainTx,
  normalizeChainTx,
  validateRecipient,
  maskOrderPublic,
  makeOrderId,
  round2
} from "../../lib/cnh.js";

const K_CFG = "cnh:cfg:v1";
const K_IDX = "cnh:idx:v1";
const K_ORD = (id) => "cnh:o:" + id;
const K_TX = (net, tx) => "cnh:tx:" + net + ":" + tx;

const low = (s) => String(s || "").toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));
const keyOk = (env, k) => !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));
const J = (o, s) => new Response(JSON.stringify(o), {
  status: s || 200,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});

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

function buildPublicCfg(cfg) {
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
  return {
    usdtToUsd: cfg.usdtToUsd,
    cryptoFeeBps: cfg.cryptoFeeBps,
    usdToCnh: cfg.usdToCnh,
    rmbTransferFee: cfg.rmbTransferFee,
    platformFeeBps: cfg.platformFeeBps,
    minUsdt: cfg.minUsdt,
    maxUsdt: cfg.maxUsdt,
    addrs: cfg.addrs,
    nets,
    anyNetReady: nets.some((x) => x.ready),
    paused: cfg.paused,
    notice: cfg.notice,
    updatedAt: cfg.updatedAt
  };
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

  const cfg = await loadCfg(kv);
  const fxWindow = getCnhFxWindow(Date.now());
  const pubCfg = buildPublicCfg(cfg);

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
      if (low(o.wallet) === wallet && !myOrders.some((x) => x.id === o.id)) {
        myOrders.push(o);
      }
    }
  }
  myOrders.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  return J({
    ok: true,
    now: Date.now(),
    cfg: pubCfg,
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

  // 1) 创建 USDT → 人民币测试订单
  if (action === "create") {
    if (cfg.paused) return J({ ok: false, error: "通道当前已暂停接单，请稍后再试" }, 403);
    const net = String(b.net || "").toUpperCase();
    if (!isValidNet(net)) return J({ ok: false, error: "仅支持 TRC20 / ERC20 / SOL 充币网络" }, 400);
    const depositAddr = cfg.addrs[net] || "";
    if (!depositAddr) {
      return J({ ok: false, error: net + " 充币地址尚未在后台配置，请先到 #/cnh/admin 填入 BAXS 充币地址" }, 400);
    }

    const usdt = round2(Number(b.usdt));
    if (!(usdt >= cfg.minUsdt)) return J({ ok: false, error: "最低测试金额为 " + cfg.minUsdt + " USDT" }, 400);
    if (usdt > cfg.maxUsdt) return J({ ok: false, error: "单笔上限为 " + cfg.maxUsdt + " USDT" }, 400);

    const vr = validateRecipient(b.recipient || b);
    if (!vr.ok) return J({ ok: false, error: vr.error }, 400);

    const wallet = isAddr(b.wallet) ? low(b.wallet) : "";
    let txHash = "";
    if (b.txHash && String(b.txHash).trim()) {
      if (!isValidChainTx(net, b.txHash)) {
        return J({ ok: false, error: net + " 交易哈希格式不对，请留空先下单，转出后再提交" }, 400);
      }
      txHash = normalizeChainTx(net, b.txHash);
      const dup = await kv.get(K_TX(net, txHash));
      if (dup) return J({ ok: false, error: "该笔转账哈希已绑定过测试单 " + dup + "，不能重复使用" }, 409);
    }

    const now = Date.now();
    const quote = calcCnhQuote(usdt, cfg);
    let id = makeOrderId(now);
    if (await kv.get(K_ORD(id))) id = makeOrderId(now + 1000);

    const order = {
      id,
      status: txHash ? "paid_usdt" : "pending_usdt",
      net,
      usdt,
      depositAddr,
      quote,
      rateSnap: {
        usdtToUsd: cfg.usdtToUsd,
        cryptoFeeBps: cfg.cryptoFeeBps,
        usdToCnh: cfg.usdToCnh,
        rmbTransferFee: cfg.rmbTransferFee,
        platformFeeBps: cfg.platformFeeBps
      },
      txHash,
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

    // 实时通知站长小铃铛（quiet=true 避免刷爆工单列表，直接带跳后台链接）
    try {
      const fx = getCnhFxWindow(now);
      const msg = "💴 新 USDT→人民币测试单 " + id + "\n" +
        "金额：" + usdt + " USDT（" + net + "）→ 预计 ¥" + quote.cnhNet.toFixed(2) + " CNH\n" +
        "银行：" + vr.recipient.bankName + " · 窗口：" + (fx.open ? "开放中" : "08:00-09:00 HKT 休市") + "\n" +
        "请到 #/cnh/admin 核验入账并在 BAXS 打款。";
      await alertOwner(env, kv, "cnh:new:" + id, 600, msg, "#/cnh/admin", true);
    } catch (e) {}

    return J({ ok: true, order: maskOrderPublic(order) });
  }

  // 2) 提交 / 补填 USDT 转账哈希（防重放）
  if (action === "submit_tx") {
    const id = String(b.orderId || "").trim().toUpperCase();
    if (!/^CNH-\d{8}-[A-Z0-9]{4,8}$/.test(id)) return J({ ok: false, error: "订单号格式不对" }, 400);
    const order = await kv.get(K_ORD(id), "json").catch(() => null);
    if (!order || !order.id) return J({ ok: false, error: "找不到该测试订单" }, 404);
    if (order.status === "done" || order.status === "refunded" || order.status === "cancelled") {
      return J({ ok: false, error: "该订单已结束，无法再修改交易哈希" }, 409);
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

  // 3) 站长保存 BAXS 充币地址与汇率费率配置
  if (action === "admin_cfg") {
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
      usdtToUsd: b.usdtToUsd,
      cryptoFeeBps: b.cryptoFeeBps,
      usdToCnh: b.usdToCnh,
      rmbTransferFee: b.rmbTransferFee,
      platformFeeBps: b.platformFeeBps,
      minUsdt: b.minUsdt,
      maxUsdt: b.maxUsdt,
      addrs,
      paused: !!b.paused,
      notice: b.notice,
      updatedAt: Date.now()
    });
    if (nextCfg.minUsdt > nextCfg.maxUsdt) {
      return J({ ok: false, error: "最低测试金额不能大于单笔上限" }, 400);
    }
    await kv.put(K_CFG, JSON.stringify(nextCfg));
    return J({ ok: true, cfg: buildPublicCfg(nextCfg) });
  }

  // 4) 站长更新订单履约状态（BAXS 到账 / 打款中 / 已到账 / 退回 / 取消）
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

    // 若客户绑定了钱包，到账/退回自动发站内信
    if (isAddr(order.wallet) && (nextStatus === "done" || nextStatus === "refunded" || nextStatus === "usdt_received")) {
      let msg = "";
      if (nextStatus === "usdt_received") {
        msg = "💴 测试单 " + order.id + " 的 " + order.usdt + " USDT 已核验到账 BAXS，正在安排换汇并汇入你的银行卡。";
      } else if (nextStatus === "done") {
        msg = "✅ 测试单 " + order.id + " 人民币 ¥" + Number(order.actualCnh || 0).toFixed(2) + " 已通过 BAXS 汇出至你的 " + (order.recipient ? order.recipient.bankName : "银行卡") + (order.baxsRef ? ("（BAXS 参考号：" + order.baxsRef + "）") : "") + "，请查收！";
      } else if (nextStatus === "refunded") {
        msg = "↩️ 测试单 " + order.id + " 已处理退回 USDT" + (order.adminNote ? ("：" + order.adminNote) : "") + "。";
      }
      if (msg) {
        try { await pushInbox(kv, order.wallet, "sys", msg, "#/cnh"); } catch (e) {}
      }
    }

    return J({ ok: true, order });
  }

  return J({ ok: false, error: "未知操作" }, 400);
}
