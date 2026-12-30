// ⛽ 防抢资产 4 个独立小号实时余额监控与充值提醒（只读公链地址，0 私钥，供 #/rescue 与 #/admin 站长后台共用）
// 遵循 Anubis 官方 RPC 默认优先铁律：官方节点在前，自建 rpc.ailgns.dev 仅作最后兜底
import { RPCS } from "./teamlib.js";

export const RESCUE_GAS_WALLETS = [
  {
    id: "r4_sponsor",
    group: "0x4ee1",
    label: "0x4ee1 代付小号",
    role: "SPONSOR",
    address: "0x69978061CEb9AF8627aD8b7600C251Eb6B77da50",
    warnDai: 35,
    critDai: 15,
    targetDai: 80,
    targetText: "60–80 DAI",
    roleNote: "54% 顶格竞价与自动激活 Gas",
  },
  {
    id: "r4_guard",
    group: "0x4ee1",
    label: "0x4ee1 护盾专户",
    role: "GUARD_PAYER",
    address: "0x9b2cd010E62E60A73e685ef12d9da12Ad19922af",
    warnDai: 30,
    critDai: 15,
    targetDai: 65,
    targetText: "55–65 DAI",
    roleNote: "45% 同块 7702 护盾拦截",
  },
  {
    id: "rf3_guard",
    group: "0xf3d6",
    label: "0xf3d6 护盾专户",
    role: "GUARD_PAYER",
    address: "0x108f096d19F4f6C2B3884123c7E9E24E5B1f7c88",
    warnDai: 5,
    critDai: 2,
    targetDai: 20,
    targetText: "10–20 DAI",
    roleNote: "<15ms Mode 1 独立护盾",
  },
  {
    id: "rf3_sponsor",
    group: "0xf3d6",
    label: "0xf3d6 代付小号",
    role: "SPONSOR",
    address: "0xeBDDb5Cf06313E54E1745fD6d9E2C87a5c63f32A",
    warnDai: 5,
    critDai: 2,
    targetDai: 20,
    targetText: "10–20 DAI",
    roleNote: "54% 收益领取与解本金代付",
  },
];

const HEX_UINT_RE = /^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/;

function hexWeiToDai(hex) {
  if (typeof hex !== "string" || !HEX_UINT_RE.test(hex)) return null;
  try {
    const bi = BigInt(hex);
    const scaled = (bi * 10000n + 500000000000000000n) / 1000000000000000000n;
    const whole = scaled / 10000n;
    const frac = scaled % 10000n;
    const f = Number(whole.toString() + "." + frac.toString().padStart(4, "0"));
    return Number.isFinite(f) ? f : null;
  } catch (e) {
    return null;
  }
}

export async function readRescueGasWallets(timeoutMs = 2800) {
  const payload = JSON.stringify(
    RESCUE_GAS_WALLETS.map((w, i) => ({
      jsonrpc: "2.0",
      id: i,
      method: "eth_getBalance",
      params: [w.address, "latest"],
    }))
  );
  const totalBudgetMs = Math.max(1200, Math.min(4500, Math.floor(Number(timeoutMs) || 2800)));
  const deadline = Date.now() + totalBudgetMs;
  let rawById = null;

  for (const url of RPCS) {
    const remaining = deadline - Date.now();
    if (remaining < 250) break;
    const perRpcMs = Math.min(1200, remaining);
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: payload,
        signal: AbortSignal.timeout(perRpcMs),
      });
      if (!r.ok) continue;
      const arr = await r.json();
      if (!Array.isArray(arr)) continue;
      const m = new Map();
      for (const item of arr) {
        if (!item || typeof item !== "object" || item.error) continue;
        if (
          typeof item.id === "number" &&
          Number.isInteger(item.id) &&
          item.id >= 0 &&
          item.id < RESCUE_GAS_WALLETS.length &&
          typeof item.result === "string" &&
          HEX_UINT_RE.test(item.result)
        ) {
          m.set(item.id, item.result);
        }
      }
      if (m.size === RESCUE_GAS_WALLETS.length) {
        rawById = m;
        break;
      }
    } catch (e) {
      /* 换下一个官方节点重试 */
    }
  }

  let critCount = 0;
  let warnCount = 0;
  let unknownCount = 0;
  const wallets = RESCUE_GAS_WALLETS.map((w, i) => {
    const dai = rawById ? hexWeiToDai(rawById.get(i)) : null;
    let level = "ok";
    let shortfallDai = 0;
    let actionText = "弹药充足，暂无需操作";
    if (dai === null) {
      level = "unknown";
      shortfallDai = null;
      actionText = "余额读取超时，请稍后刷新核验";
      unknownCount++;
    } else if (dai < w.critDai) {
      level = "critical";
      shortfallDai = Math.max(1, Math.ceil(w.targetDai - dai));
      actionText = "余额告急！请立即充值约 " + shortfallDai + " DAI（补至 " + w.targetText + "）";
      critCount++;
    } else if (dai < w.warnDai) {
      level = "warn";
      shortfallDai = Math.max(1, Math.ceil(w.targetDai - dai));
      actionText = "水位偏低，建议补充约 " + shortfallDai + " DAI（补至 " + w.targetText + "）";
      warnCount++;
    }
    return {
      id: w.id,
      group: w.group,
      label: w.label,
      role: w.role,
      address: w.address,
      dai,
      warnDai: w.warnDai,
      critDai: w.critDai,
      targetDai: w.targetDai,
      targetText: w.targetText,
      roleNote: w.roleNote,
      level,
      shortfallDai,
      actionText,
    };
  });

  return {
    wallets,
    alertCount: critCount + warnCount,
    critCount,
    warnCount,
    unknownCount,
    fetchedAt: Date.now(),
  };
}
