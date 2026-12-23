// 🤝 合规出金二级分销 API（GET 查资格/账本/预览/管理总览 · POST 签名绑定/自助提现/后台审核打款）
//   GET  /api/cnh-ref?ref=<label>&a=<0x...>  → 校验推荐人域名预览 + 查询钱包 .ailgns 代理资格与分销账本
//   GET  /api/cnh-ref?admin=1 (Header x-key) → 站长后台分销总览（待打款提现单、佣金流水、代理排行、冻结名单）
//   POST /api/cnh-ref
//        action: "bind"              → 0 Gas EIP-191 签名免费绑定推荐上级（首次永久锁定，防自推/防成环）
//        action: "withdraw"          → 0 Gas EIP-191 签名申请佣金提现（最低 20 DAI，D1 单 SQL 原子防双花）
//        action: "admin_payout"      → 站长核验 Anubis DAI 发放 TxHash 并原子结清，或驳回退回可提余额
//        action: "admin_agent_flag"  → 站长手动冻结 / 解冻代理分销与提现资格
//        action: "admin_sync"        → 站长一键补算已完结但漏记的合规出金分销订单

import { alertOwner } from "../../lib/alert.js";
import { recoverAddress } from "../../lib/evmsig.js";
import {
  L1_RATE_BPS,
  L2_RATE_BPS,
  MIN_WITHDRAW_MICRO,
  REF_LAUNCH_MS,
  microToDai,
  normalizeRefLabel,
  buildCnhRefBindSignText,
  resolveAilgnsRef,
  verifyWalletAilgnsAgent,
  bindCnhReferrer,
  getAgentRefSummary,
  requestCnhRefWithdraw,
  adminProcessRefPayout,
  adminSetAgentFlag,
  getAdminRefOverview,
  syncUnsettledDoneRefOrders
} from "../../lib/cnh-ref.js";

const ALLOWED_CNH_HOSTS = new Set([
  "ailgns.dev",
  "www.ailgns.dev",
  "ailgnsotc.com",
  "www.ailgnsotc.com",
  "ailgnsotc.net",
  "www.ailgnsotc.net",
  "ailgnsotc.org",
  "www.ailgnsotc.org",
  "ailgnsotc.xyz",
  "www.ailgnsotc.xyz",
  "data.juzhang.org"
]);

const low = (s) => String(s || "").trim().toLowerCase();
const isAddr = (s) => /^0x[0-9a-f]{40}$/.test(low(s));

const J = (o, s) => new Response(JSON.stringify(o), {
  status: s || 200,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});

function isAllowedCnhHost(request) {
  try {
    const u = new URL(request.url);
    return ALLOWED_CNH_HOSTS.has(low(u.hostname));
  } catch (e) {
    return false;
  }
}

// 固定长度 SHA-256 常数时间密钥比对
async function safeEq(a, b) {
  const s1 = String(a || ""), s2 = String(b || "");
  if (!s1 || !s2) return false;
  const enc = new TextEncoder();
  const [h1, h2] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(s1)),
    crypto.subtle.digest("SHA-256", enc.encode(s2))
  ]);
  const b1 = new Uint8Array(h1), b2 = new Uint8Array(h2);
  let diff = 0;
  for (let i = 0; i < b1.length; i++) diff |= b1[i] ^ b2[i];
  return diff === 0;
}

async function keyOk(env, k) {
  if (!k) return false;
  const [a, b] = await Promise.all([
    env.FEEDBACK_KEY ? safeEq(env.FEEDBACK_KEY, k) : Promise.resolve(false),
    env.BACKUP_KEY ? safeEq(env.BACKUP_KEY, k) : Promise.resolve(false)
  ]);
  return a || b;
}

export async function onRequestGet({ request, env }) {
  const kv = env.TEAM_KV;
  const db = env.CNH_DB || null;
  if (!kv) return J({ ok: false, error: "KV 未配置" }, 500);

  const url = new URL(request.url);
  const hdrKey = request.headers.get("x-key") || "";
  const wantAdmin = url.searchParams.get("admin") === "1";
  const rawWallet = url.searchParams.get("a") || "";
  const rawRef = url.searchParams.get("ref") || "";
  const hostAllowed = isAllowedCnhHost(request);

  if (wantAdmin) {
    if (!hostAllowed) return J({ ok: false, error: "禁止通过预览或非官方域名访问管理接口" }, 403);
    if (!(await keyOk(env, hdrKey))) return J({ ok: false, error: "管理口令不对（仅限 x-key 请求头）" }, 403);
    if (!db) return J({ ok: false, error: "CNH_DB 未绑定" }, 503);
    try {
      const overview = await getAdminRefOverview(db, kv);
      return J({ ok: true, ...overview });
    } catch (e) {
      return J({ ok: false, error: "分销后台数据读取失败，请稍后重试" }, 503);
    }
  }

  if (rawWallet && !hostAllowed) {
    return J({ ok: false, error: "禁止通过预览或非官方域名查询个人分销账本" }, 403);
  }

  const acct = isAddr(rawWallet) ? low(rawWallet) : "";
  if (rawWallet && !acct) {
    return J({ ok: false, error: "钱包地址格式无效" }, 400);
  }

  let refPreview = null;
  let agent = null;
  let summary = null;

  const tasks = [];

  if (rawRef) {
    const cleanRef = normalizeRefLabel(rawRef);
    if (!cleanRef) {
      refPreview = { ok: false, error: "推荐人 .ailgns 域名格式无效" };
    } else {
      tasks.push(
        resolveAilgnsRef(cleanRef, kv, db, { strictRisk: false }).then((r) => {
          if (!r || !r.ok) {
            refPreview = { ok: false, code: (r && r.code) || "", error: (r && r.error) || "推荐人创世域名当前无效或已过期" };
          } else {
            refPreview = {
              ok: true,
              label: r.label,
              domain: r.domain,
              genesisNo: r.genesisNo || 0,
              isSelf: !!(acct && r.wallet && r.wallet === acct)
            };
          }
        }).catch(() => {
          refPreview = { ok: false, error: "推荐人域名链上核验繁忙，请稍后刷新" };
        })
      );
    }
  }

  if (acct) {
    tasks.push(
      verifyWalletAilgnsAgent(kv, acct, { db, strictRisk: false }).then((ag) => {
        agent = ag;
      }).catch(() => {
        agent = { ok: false, qualified: false, error: "链上域名资格核验繁忙，请稍后点击重新核验" };
      })
    );
    if (db) {
      tasks.push(
        getAgentRefSummary(db, acct).then((s) => {
          summary = s;
        }).catch(() => {
          summary = null;
        })
      );
    }
  }

  if (tasks.length) await Promise.all(tasks);

  return J({
    ok: true,
    rules: {
      l1Bps: L1_RATE_BPS,
      l2Bps: L2_RATE_BPS,
      totalBps: L1_RATE_BPS + L2_RATE_BPS,
      minWithdrawDai: microToDai(MIN_WITHDRAW_MICRO),
      launchAt: REF_LAUNCH_MS
    },
    refPreview,
    agent,
    summary
  });
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedCnhHost(request)) {
    return J({ ok: false, error: "禁止通过预览或非官方域名调用分销写接口" }, 403);
  }
  const kv = env.TEAM_KV;
  const db = env.CNH_DB || null;
  if (!kv) return J({ ok: false, error: "KV 未配置" }, 500);
  if (!db) return J({ ok: false, error: "CNH_DB 未绑定（fail-closed）" }, 503);

  let b = null;
  try { b = await request.json(); } catch (e) { return J({ ok: false, error: "请求体不是有效 JSON" }, 400); }
  if (!b || typeof b !== "object" || Array.isArray(b)) {
    return J({ ok: false, error: "请求体必须是 JSON 对象" }, 400);
  }

  const action = String(b.action || "").trim();
  const hdrKey = request.headers.get("x-key") || "";

  // 1) 免费 0 Gas EIP-191 签名绑定推荐上级
  if (action === "bind") {
    const wallet = isAddr(b.wallet) ? low(b.wallet) : "";
    if (!wallet) return J({ ok: false, error: "请先连接钱包后再绑定上级" }, 400);
    const label = normalizeRefLabel(b.ref);
    if (!label) return J({ ok: false, error: "推荐人 .ailgns 域名格式无效" }, 400);

    const nowSec = Math.floor(Date.now() / 1000);
    const sigTs = Math.floor(Number(b.sigTs));
    const sig = String(b.sig || "").trim();
    if (!Number.isFinite(sigTs) || Math.abs(nowSec - sigTs) > 300) {
      return J({ ok: false, error: "绑定签名已过期，请重新点击免费签名" }, 400);
    }
    const expectedText = buildCnhRefBindSignText(wallet, label + ".ailgns", sigTs);
    let rec = null;
    try { rec = recoverAddress(expectedText, sig); } catch (e) { rec = null; }
    if (!rec || low(rec) !== wallet) {
      return J({ ok: false, error: "钱包归属签名校验失败，请使用本人钱包签名" }, 403);
    }

    let res;
    try {
      res = await bindCnhReferrer(db, kv, wallet, label, { source: "link" });
    } catch (e) {
      return J({ ok: false, error: "绑定服务临时繁忙，请稍后重试" }, 503);
    }
    if (!res.ok) return J({ ok: false, error: res.error, code: res.code }, res.status || 400);
    let summary = null;
    try { summary = await getAgentRefSummary(db, wallet); } catch (e) {}
    return J({ ok: true, alreadyBound: !!res.alreadyBound, binding: res.binding, summary });
  }

  // 2) 代理自助 EIP-191 签名申请佣金提现（最低 20 DAI，先验签后查域名，D1 单 SQL 原子扣减）
  if (action === "withdraw") {
    const wallet = isAddr(b.wallet) ? low(b.wallet) : "";
    if (!wallet) return J({ ok: false, error: "收款钱包地址无效" }, 400);

    let res;
    try {
      res = await requestCnhRefWithdraw(db, kv, {
        wallet,
        amountDai: b.amountDai,
        sigTs: b.sigTs,
        sig: b.sig
      });
    } catch (e) {
      return J({ ok: false, error: "提现服务临时繁忙，请稍后重试" }, 503);
    }
    if (!res.ok) return J({ ok: false, error: res.error }, res.status || 400);

    try {
      const p = res.payout;
      const msg =
        "🤝 收到合规出金代理佣金提现申请：" + p.id + "\n" +
        "申请金额：" + Number(p.amountDai || 0).toFixed(2) + " DAI（Anubis 链）\n" +
        "代理钱包：" + p.agentWallet + (p.agentDomain ? ("（" + p.agentDomain + "）") : "") + "\n" +
        "请打开后台核对并一键直发 DAI 结清：https://ailgns.dev/#/cnh/admin";
      await alertOwner(env, kv, "cnh:ref:wd:" + p.id, 300, msg, "#/cnh/admin", true);
    } catch (e) {}

    let summary = null;
    try { summary = await getAgentRefSummary(db, wallet); } catch (e) {}
    return J({ ok: true, payout: res.payout, summary });
  }

  // 以下全部为站长后台操作（严格 x-key 常数时间鉴权）
  if (action === "admin_payout" || action === "admin_agent_flag" || action === "admin_sync") {
    if (!(await keyOk(env, hdrKey))) {
      return J({ ok: false, error: "管理口令不对（仅限 x-key 请求头）" }, 403);
    }

    try {
      if (action === "admin_payout") {
        const res = await adminProcessRefPayout(db, kv, {
          id: b.id,
          op: b.op,
          txHash: b.txHash,
          adminNote: b.adminNote
        });
        return J(res, res.ok ? 200 : (res.status || 400));
      }

      if (action === "admin_agent_flag") {
        const targetWal = isAddr(b.wallet) ? low(b.wallet) : "";
        if (!targetWal) return J({ ok: false, error: "代理钱包地址格式无效" }, 400);
        const res = await adminSetAgentFlag(db, targetWal, b.frozen, b.reason, b.verified);
        return J(res, res.ok ? 200 : (res.status || 400));
      }

      if (action === "admin_sync") {
        const lim = Math.min(60, Math.max(10, Math.floor(Number(b.limit) || 60)));
        const settled = await syncUnsettledDoneRefOrders(db, env, kv, lim);
        return J({ ok: true, settled });
      }
    } catch (e) {
      return J({ ok: false, error: "后台分销操作临时异常，请稍后重试" }, 503);
    }
  }

  return J({ ok: false, error: "未知的分销接口操作" }, 400);
}
