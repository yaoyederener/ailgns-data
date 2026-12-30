// 🛡️ 被盗钱包只读链上诊断、纯 EOA 安全地址校验、零私钥拦截与群体竞争申请队列（供 /api/rescue 与 /api/rescue-check 共用）
import { batch } from "./teamlib.js";
import { FLAGGED, STOLEN_VICTIMS, MALICIOUS_7702, SAFE_7702, getRefundBlockInfo } from "./flagged.js";

export const BL_KEY = "lpmatch:blacklist";
export const OWNER_DEFAULT = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
export const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
export const PINNED_EXECUTORS = new Set([
  "0x3f5406334b764595b0c64a68534eb394d2397e3d",
  "0xb987525b8940c171d0694ca1f6f670227decd2d0",
]);
export const PINNED_V4_VAULTS = new Set([
  "0xd6e4e6f7ef0a8e95ac20158f8cb3988e9b0b340a",
  "0xd7012593add930e395e61cc40b21c0e3496b045c",
]);
export const ADDR_RE = /^0x[0-9a-f]{40}$/;
export const HEX_RES_RE = /^0x[0-9a-fA-F]+$/;

export const MIN_BATCH_RESCUE_DAI = 500;
export const BATCH_SPLIT_CLIENT_PCT = 70;
export const BATCH_SPLIT_PLATFORM_PCT = 30;

export const TOK = {
  DAI:    { addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", dec: 18 },
  AILGNS: { addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", dec: 18 },
  LGNS:   { addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", dec: 9 },
  GLGNS:  { addr: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", dec: 18 },
  SWEETS: { addr: "0x2654d71e897d769dab854d9dc00b3165716f3fa7", dec: 18 },
  SLGNS:  { addr: "0x2243ae29f73137d678197b61b0621ae942845b8c", dec: 9 },
};
export const TOK_BY_ADDR = Object.fromEntries(
  Object.entries(TOK).map(([sym, info]) => [info.addr.toLowerCase(), { sym, dec: info.dec }])
);
export const HELIX = {
  TURBINE: "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad",
  H_VAULT: "0x3deea5f638ca0dfb03a0873cf4c0b90ba50e1aa2",
  A_360:   "0x88ea98af226cd4402a3873400308a4d78784ece6",
  B_600:   "0x04ed22c6d1d020a9b5e032e93d79ab28293ef72f",
  F_ACT:   "0x1e5feec473f7f445fc7f5feec0beabb2270b0b4e",
};
export const HELIX_SET = new Set(Object.values(HELIX).map((a) => a.toLowerCase()));
export const PAIRS = {
  AILGNS: { addr: "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0", dai0: false, dec: 18 },
  LGNS:   { addr: "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0", dai0: false, dec: 9 },
  GLGNS:  { addr: "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d", dai0: true,  dec: 18 },
};
export const PROTOCOL_ADDR_SET = new Set([
  ...Object.values(TOK).map((x) => x.addr.toLowerCase()),
  ...Object.values(HELIX).map((a) => a.toLowerCase()),
  ...Object.values(PAIRS).map((x) => x.addr.toLowerCase()),
  ...PINNED_EXECUTORS,
  ...PINNED_V4_VAULTS,
]);
export const SEL = {
  BAL:         "0x70a08231",
  GET_RES:     "0x0902f1ac",
  LOCKS_OF:    "0xc3f9ab58",
  LOCK_OF:     "0x632a4861",
  TURB_CLAIM:  "0x9886c2a5",
  PENDING_OF:  "0xf44136a1",
  TURB_QUOTE:  "0xed1bd76c",
  COUNT_POS:   "0x98dc8dea",
  V4_OWNER:    "0xb4a99a4e",
  TARGET_RES:  "0x606cc8af",
  ACT_PAUSED:  "0x827a3dd4",
  OTC_PAUSED:  "0xe03b8bea",
  LAST_ACT_AT: "0x7fb2b1da",
  ORACLE_OBS:  "0x15927667",
  ACTIVE_OID:  "0xfb8fe6c4",
  DAILY_ACT:   "0x4d61b277",
  DAILY_OTC:   "0xbc0faa6a",
  DAILY_GAS:   "0xfc394400",
};

export const low = (s) => String(s || "").trim().toLowerCase();
export const isAddr = (a) => ADDR_RE.test(low(a)) && low(a) !== ZERO_ADDR;
export const isHexRes = (h) => typeof h === "string" && HEX_RES_RE.test(h);
export const padAddr = (a) => low(a).slice(2).padStart(64, "0");
export const padU256 = (n) => BigInt(n).toString(16).padStart(64, "0");

export function biStrict(hex) {
  if (!isHexRes(hex)) return null;
  try { return BigInt(hex); } catch (e) { return null; }
}

export function wordBiStrict(hex, idx) {
  if (!isHexRes(hex)) return null;
  const s = 2 + idx * 64, e = s + 64;
  if (hex.length < e) return null;
  try { return BigInt("0x" + hex.slice(s, e)); } catch (x) { return null; }
}

export function numDec(v, dec, dp = 6) {
  if (v === null || v === undefined) return null;
  try {
    const bi = typeof v === "bigint" ? v : BigInt(v);
    const neg = bi < 0n;
    const abs = neg ? -bi : bi;
    const scale = 10n ** BigInt(dp);
    const denom = 10n ** BigInt(dec);
    const scaled = (abs * scale + denom / 2n) / denom;
    const whole = scaled / scale;
    const frac = scaled % scale;
    const str = (neg ? "-" : "") + whole.toString() + (dp > 0 ? "." + frac.toString().padStart(dp, "0") : "");
    const f = Number(str);
    return Number.isFinite(f) ? f : null;
  } catch (e) {
    return null;
  }
}

// 严格在任何截断前执行零私钥/助记词拦截（兼容空格、逗号、分号与编号分隔格式）
const RAW_HEX64_RE = /(?<![0-9a-fA-F])(?:0x)?[0-9a-fA-F]{64}(?![0-9a-fA-F])/;
const KEYSTORE_RE = /"crypto"|"ciphertext"|"cipherparams"|"kdfparams"/i;
const SECRET_HINT_RE = /(私钥|助记词|恢复短语|mnemonic|private\s*key|seed\s*phrase|keystore)/i;
const EN_WORD_RUN_RE = /\b(?:(?:\d{1,2}[.)]\s*)?[a-z]{3,10}(?:[\s,;|/]+|$)){12,}/i;
const WIF_KEY_RE = /\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/;

export function hasSecretMaterial(raw) {
  const s = String(raw || "");
  if (!s) return false;
  if (RAW_HEX64_RE.test(s)) return true;
  if (WIF_KEY_RE.test(s)) return true;
  if ((s.match(KEYSTORE_RE) || []).length >= 1 && s.includes("{")) return true;
  if (EN_WORD_RUN_RE.test(s)) return true;
  if (SECRET_HINT_RE.test(s) && (/[0-9a-f]{32,}/i.test(s) || /(?:[\u4e00-\u9fff][\s,，]+){8,}/.test(s))) return true;
  return false;
}

export function cleanText(s, maxLen = 280) {
  // 剥离控制字符与尖括号，与前端 HTML 转义共同形成双层 XSS 防线
  return String(s || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]+/g, " ")
    .replace(/[\r\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLen);
}

export async function loadDynamicBlacklist(kv, strict) {
  if (!kv) {
    if (strict) throw new Error("TEAM_KV 未绑定，无法核验动态防盗黑名单");
    return {};
  }
  try {
    return (await kv.get(BL_KEY, "json")) || {};
  } catch (e) {
    if (strict) throw new Error("动态防盗黑名单读取失败，请稍后重试");
    return {};
  }
}

// 保留 BigInt 原始储备量用于精确估值，彻底避免先舍入单价再乘持仓带来的累计误差
export async function readPrices() {
  const calls = [
    { method: "eth_call", params: [{ to: PAIRS.AILGNS.addr, data: SEL.GET_RES }, "latest"] },
    { method: "eth_call", params: [{ to: PAIRS.LGNS.addr, data: SEL.GET_RES }, "latest"] },
    { method: "eth_call", params: [{ to: PAIRS.GLGNS.addr, data: SEL.GET_RES }, "latest"] },
  ];
  const res = await batch(calls, 10);
  const parsePair = (hex, p) => {
    const r0 = wordBiStrict(hex, 0), r1 = wordBiStrict(hex, 1);
    if (r0 === null || r1 === null || r0 <= 0n || r1 <= 0n) return { price: null, raw: null };
    const daiWei = p.dai0 ? r0 : r1;
    const tokRaw = p.dai0 ? r1 : r0;
    if (daiWei <= 0n || tokRaw <= 0n) return { price: null, raw: null };
    const unitScale = 10n ** BigInt(p.dec);
    // 展示用 6 位小数单价：daiWei * 10^dec / tokRaw / 10^18
    const price = numDec((daiWei * unitScale) / tokRaw, 18, 6);
    return { price, raw: { daiWei, tokRaw, dec: p.dec } };
  };
  const a = parsePair(res[0], PAIRS.AILGNS);
  const l = parsePair(res[1], PAIRS.LGNS);
  const g = parsePair(res[2], PAIRS.GLGNS);
  return {
    AILGNS: a.price,
    LGNS: l.price,
    GLGNS: g.price,
    raw: { AILGNS: a.raw, LGNS: l.raw, GLGNS: g.raw },
    partial: a.price === null || l.price === null || g.price === null,
  };
}

function tokWeiToDaiWei(balRaw, pairRaw) {
  if (balRaw === null || balRaw === undefined) return null;
  if (balRaw === 0n) return 0n;
  if (!pairRaw || !pairRaw.tokRaw || pairRaw.tokRaw <= 0n) return null;
  return (balRaw * pairRaw.daiWei) / pairRaw.tokRaw;
}

export function classifyCode(code) {
  if (typeof code !== "string" || !/^0x[0-9a-fA-F]*$/.test(code)) {
    return { kind: "RPC_UNKNOWN", delegate: "", label: "⚠️ 链上代码读取失败（请重试）", risk: "warn" };
  }
  const c = low(code);
  if (c === "0x") return { kind: "EOA", delegate: "", label: "纯 EOA 钱包（无合约代码）", risk: "low" };
  if (c.startsWith("0xef0100") && c.length === 48) {
    const del = "0x" + c.slice(8, 48);
    if (MALICIOUS_7702[del]) return { kind: "MALICIOUS_7702", delegate: del, label: "☠️ 已知恶意 7702 自动扫币委托", risk: "critical" };
    if (PINNED_EXECUTORS.has(del)) return { kind: "RESCUE_V4_7702", delegate: del, label: "🛡️ 已挂载本站 V4 抢回委托合约", risk: "ok" };
    if (SAFE_7702[del]) return { kind: "SAFE_7702", delegate: del, label: "✅ 已审计良性 7702 智能钱包委托", risk: "low" };
    return { kind: "UNKNOWN_7702", delegate: del, label: "⚠️ 未知 EIP-7702 委托合约（需人工代码审计）", risk: "warn" };
  }
  return { kind: "CONTRACT", delegate: "", label: "普通合约地址（非 EOA）", risk: "warn" };
}

export async function validateSafeClient(clientRaw, victimRaw, dynamicBl, preloadedCode, opts) {
  const pubMode = Boolean(opts && opts.publicMode);
  const client = low(clientRaw), victim = low(victimRaw);
  if (!isAddr(client)) return { ok: false, addr: client, error: "安全收款地址必填且须为合法非零 42 位 0x 地址", codeKind: "INVALID" };
  if (client === victim) return { ok: false, addr: client, error: "安全收款地址严禁与受害地址相同！", sameAsVictim: true, codeKind: "SAME" };
  const cBlock = getRefundBlockInfo(client, dynamicBl);
  if (cBlock || FLAGGED[client] || STOLEN_VICTIMS[client]) {
    const reason = (cBlock && cBlock.reason) || FLAGGED[client] || "命中防盗黑名单";
    return {
      ok: false,
      addr: client,
      blocked: true,
      blockReason: pubMode ? "" : reason,
      error: pubMode ? "该安全收款地址存在安全风险记录，请更换全新的普通钱包地址" : ("安全收款地址命中防盗黑名单，禁止登记：" + reason),
      codeKind: "BLACKLISTED",
    };
  }
  let code = preloadedCode;
  if (code === undefined) {
    try {
      const res = await batch([{ method: "eth_getCode", params: [client, "latest"] }], 5);
      code = res[0];
    } catch (e) {
      return { ok: false, addr: client, error: "安全地址链上代码核验 RPC 超时，拒绝放行（请稍后重试）", codeKind: "RPC_UNKNOWN" };
    }
  }
  const cc = classifyCode(code);
  if (cc.kind !== "EOA") {
    return {
      ok: false,
      addr: client,
      codeKind: cc.kind,
      codeLabel: cc.label,
      error: "安全收款地址必须为纯 EOA 普通钱包（当前检测为：" + cc.label + "）",
    };
  }
  return { ok: true, addr: client, codeKind: "EOA", codeLabel: cc.label };
}

export async function diagnoseAddress(kv, victimRaw, clientRaw, cases, opts) {
  const victim = low(victimRaw);
  const client = clientRaw ? low(clientRaw) : "";
  const dynamicBl = opts && opts.dynamicBl ? opts.dynamicBl : await loadDynamicBlacklist(kv, false);

  const baseCalls = [
    { method: "eth_getCode", params: [victim, "latest"] },
    { method: "eth_getBalance", params: [victim, "latest"] },
    { method: "eth_call", params: [{ to: TOK.DAI.addr, data: SEL.BAL + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: TOK.AILGNS.addr, data: SEL.BAL + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: TOK.LGNS.addr, data: SEL.BAL + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: TOK.GLGNS.addr, data: SEL.BAL + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: TOK.SWEETS.addr, data: SEL.BAL + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: TOK.SLGNS.addr, data: SEL.BAL + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: HELIX.TURBINE, data: SEL.LOCKS_OF + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: HELIX.TURBINE, data: SEL.TURB_CLAIM + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: HELIX.H_VAULT, data: SEL.PENDING_OF + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: HELIX.A_360, data: SEL.COUNT_POS + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: HELIX.B_600, data: SEL.COUNT_POS + padAddr(victim) }, "latest"] },
    { method: "eth_call", params: [{ to: HELIX.F_ACT, data: SEL.COUNT_POS + padAddr(victim) }, "latest"] },
    ...(isAddr(client) ? [{ method: "eth_getCode", params: [client, "latest"] }] : []),
  ];

  const [baseRes, prices] = await Promise.all([batch(baseCalls, 30), readPrices()]);
  const codeInfo = classifyCode(baseRes[0]);
  const blockInfo = getRefundBlockInfo(victim, dynamicBl);

  // 保留未知余额为 null，绝不把读取失败伪装成 0
  const bNat = biStrict(baseRes[1]), bDai = biStrict(baseRes[2]), bAil = biStrict(baseRes[3]);
  const bLgns = biStrict(baseRes[4]), bGlgns = biStrict(baseRes[5]), bSw = biStrict(baseRes[6]), bSl = biStrict(baseRes[7]);
  const spotPartial = [bNat, bDai, bAil, bLgns, bGlgns, bSw, bSl].some((x) => x === null);
  const spot = {
    nativeDai: bNat !== null ? numDec(bNat, 18, 4) : null,
    DAI: bDai !== null ? numDec(bDai, 18, 4) : null,
    AILGNS: bAil !== null ? numDec(bAil, 18, 6) : null,
    LGNS: bLgns !== null ? numDec(bLgns, 9, 4) : null,
    GLGNS: bGlgns !== null ? numDec(bGlgns, 18, 6) : null,
    SWEETS: bSw !== null ? numDec(bSw, 18, 4) : null,
    SLGNS: bSl !== null ? numDec(bSl, 9, 4) : null,
  };

  const locksHex = baseRes[8];
  const lockIds = [];
  let totalLocksOnChain = 0, locksReadPartial = !isHexRes(locksHex);
  if (isHexRes(locksHex)) {
    if (locksHex.length < 2 + 128) {
      locksReadPartial = true;
    } else {
      const offBi = wordBiStrict(locksHex, 0);
      if (offBi === null || offBi % 32n !== 0n || offBi >= 4096n) {
        locksReadPartial = true;
      } else {
        const cntIdx = Number(offBi / 32n);
        const rawCntBi = wordBiStrict(locksHex, cntIdx);
        if (rawCntBi === null) {
          locksReadPartial = true;
        } else {
          const rawCnt = Number(rawCntBi);
          totalLocksOnChain = rawCnt;
          const cap = Math.min(200, rawCnt);
          for (let i = 0; i < cap; i++) {
            const lid = wordBiStrict(locksHex, cntIdx + 1 + i);
            if (lid !== null) lockIds.push(lid);
            else locksReadPartial = true;
          }
        }
      }
    }
  }
  const locksTruncated = totalLocksOnChain > lockIds.length;

  let unlockedAilWei = 0n, lockedAilWei = 0n, unlockedCnt = 0, lockedCnt = 0;
  let nextUnlockAt = 0, nextUnlockAmtWei = 0n;
  const nowSec = Math.floor(Date.now() / 1000);
  if (lockIds.length) {
    const lockRes = await batch(
      lockIds.map((lid) => ({ method: "eth_call", params: [{ to: HELIX.TURBINE, data: SEL.LOCK_OF + padU256(lid) }, "latest"] })),
      100
    );
    for (const lk of lockRes) {
      const amt = wordBiStrict(lk, 1), uAtBi = wordBiStrict(lk, 2), clm = wordBiStrict(lk, 3);
      if (amt === null || uAtBi === null || clm === null) { locksReadPartial = true; continue; }
      if (clm !== 0n || amt <= 0n) continue;
      const unlockAt = Number(uAtBi);
      if (nowSec >= unlockAt) {
        unlockedAilWei += amt; unlockedCnt++;
      } else {
        lockedAilWei += amt; lockedCnt++;
        if (!nextUnlockAt || unlockAt < nextUnlockAt) {
          nextUnlockAt = unlockAt; nextUnlockAmtWei = amt;
        } else if (unlockAt === nextUnlockAt) {
          nextUnlockAmtWei += amt;
        }
      }
    }
  }

  const claimedBi = biStrict(baseRes[9]), pendingBi = biStrict(baseRes[10]);
  const actReadPartial = claimedBi === null || pendingBi === null;
  const claimedWei = claimedBi !== null ? claimedBi : 0n;
  const pendingWei = pendingBi !== null ? pendingBi : 0n;
  const totalActAilWei = claimedWei + pendingWei;
  let activateCostWei = 0n;
  let activateCostUnknown = actReadPartial;
  if (!actReadPartial && totalActAilWei > 0n) {
    const capWei = 10n * 10n ** 18n;
    const minProbeWei = 10n ** 15n; // 粉尘保护：极小余额也按 1 AiLGNS 探测单价再缩放，避免向下取整为 0 误标 unknown
    const useUnitProbe = totalActAilWei > capWei || totalActAilWei < minProbeWei;
    const probeWei = useUnitProbe ? 10n ** 18n : totalActAilWei;
    try {
      const qRes = await batch([{ method: "eth_call", params: [{ to: HELIX.TURBINE, data: SEL.TURB_QUOTE + padU256(probeWei) }, "latest"] }], 5);
      const qTotalWei = wordBiStrict(qRes[0], 2);
      if (qTotalWei !== null && qTotalWei > 0n) {
        activateCostWei = useUnitProbe ? (qTotalWei * totalActAilWei) / probeWei : qTotalWei;
      } else {
        activateCostUnknown = true;
      }
    } catch (e) {
      activateCostUnknown = true;
    }
  }
  const activateCostDai = activateCostUnknown ? null : numDec(activateCostWei, 18, 2);

  const oA = biStrict(baseRes[11]), oB = biStrict(baseRes[12]), oF = biStrict(baseRes[13]);
  const originPartial = oA === null || oB === null || oF === null;
  const origin = {
    a360: oA !== null ? Number(oA) : null,
    b600: oB !== null ? Number(oB) : null,
    fAct: oF !== null ? Number(oF) : null,
  };

  const unlockedAil = numDec(unlockedAilWei, 18, 6);
  const lockedAil = numDec(lockedAilWei, 18, 6);
  const pendingActAil = numDec(totalActAilWei, 18, 6);

  // 按资产逐项使用 BigInt 精确折算已确认下限，绝不因某个无关零持仓池子报价缺失而丢弃已确认的 DAI/主力资产估值
  let missingNonZeroQuote = false;
  let spotConfirmedWei = 0n;
  let anySpotConfirmed = false;
  if (bNat !== null) { spotConfirmedWei += bNat; anySpotConfirmed = true; }
  if (bDai !== null) { spotConfirmedWei += bDai; anySpotConfirmed = true; }
  const ailSpotDaiWei = tokWeiToDaiWei(bAil, prices.raw.AILGNS);
  if (ailSpotDaiWei !== null) { spotConfirmedWei += ailSpotDaiWei; anySpotConfirmed = true; }
  else if (bAil !== null && bAil > 0n) { missingNonZeroQuote = true; }
  const lgnsSpotDaiWei = tokWeiToDaiWei(bLgns, prices.raw.LGNS);
  if (lgnsSpotDaiWei !== null) { spotConfirmedWei += lgnsSpotDaiWei; anySpotConfirmed = true; }
  else if (bLgns !== null && bLgns > 0n) { missingNonZeroQuote = true; }
  const glgnsSpotDaiWei = tokWeiToDaiWei(bGlgns, prices.raw.GLGNS);
  if (glgnsSpotDaiWei !== null) { spotConfirmedWei += glgnsSpotDaiWei; anySpotConfirmed = true; }
  else if (bGlgns !== null && bGlgns > 0n) { missingNonZeroQuote = true; }

  const lockAilTotalWei = unlockedAilWei + lockedAilWei;
  const locksDaiWei = tokWeiToDaiWei(lockAilTotalWei, prices.raw.AILGNS);
  if (locksDaiWei === null && lockAilTotalWei > 0n) missingNonZeroQuote = true;

  let pendingNetDaiWei = null;
  if (!activateCostUnknown) {
    const pendGrossWei = tokWeiToDaiWei(totalActAilWei, prices.raw.AILGNS);
    if (pendGrossWei !== null) {
      pendingNetDaiWei = pendGrossWei > activateCostWei ? (pendGrossWei - activateCostWei) : 0n;
    } else if (totalActAilWei > 0n) {
      missingNonZeroQuote = true;
    }
  }

  const confirmedTotalWei =
    spotConfirmedWei +
    (locksDaiWei !== null ? locksDaiWei : 0n) +
    (pendingNetDaiWei !== null ? pendingNetDaiWei : 0n);

  const valuationPartial =
    spotPartial || locksReadPartial || locksTruncated || activateCostUnknown || originPartial || missingNonZeroQuote;
  const confirmedFloorDai = anySpotConfirmed || locksDaiWei !== null || pendingNetDaiWei !== null
    ? numDec(confirmedTotalWei, 18, 2)
    : null;
  // 若数据完整或已确认金额本身已达标，给出明确估算值；若数据缺失且下限未达标，保留 confirmedFloorDai 同时标 partial=true
  const estTotalDai = (!valuationPartial || (confirmedFloorDai !== null && confirmedFloorDai >= MIN_BATCH_RESCUE_DAI))
    ? confirmedFloorDai
    : (confirmedFloorDai !== null ? confirmedFloorDai : null);

  const recReserveDai = (!activateCostUnknown && estTotalDai !== null)
    ? Math.min(2000, Math.max(50, Math.ceil((activateCostDai > 0 ? Math.min(activateCostDai * 1.15, 500) : 100) / 50) * 50))
    : null;

  const clientCheck = client
    ? await validateSafeClient(client, victim, dynamicBl, isAddr(client) ? baseRes[14] : undefined, opts)
    : null;

  return {
    victim,
    code: codeInfo,
    blacklist: blockInfo ? {
      flagged: true,
      kind: blockInfo.kind,
      reason: blockInfo.reason,
      ticketId: blockInfo.ticketId,
      safeRefundTo: blockInfo.safeRefundTo,
    } : { flagged: false },
    spot,
    turbine: {
      totalLocksOnChain,
      totalLocksScanned: lockIds.length,
      locksTruncated,
      unlockedCount: unlockedCnt,
      unlockedAil,
      lockedCount: lockedCnt,
      lockedAil,
      nextUnlockAt,
      nextUnlockLeftSec: nextUnlockAt > nowSec ? nextUnlockAt - nowSec : 0,
      nextUnlockAmt: numDec(nextUnlockAmtWei, 18, 6),
      claimedAil: numDec(claimedWei, 18, 6),
      pendingVaultAil: numDec(pendingWei, 18, 6),
      totalPendingActAil: pendingActAil,
      activateCostDai,
      activateCostUnknown,
    },
    origin,
    prices: { AILGNS: prices.AILGNS, LGNS: prices.LGNS, GLGNS: prices.GLGNS },
    valuation: {
      spotDai: anySpotConfirmed ? numDec(spotConfirmedWei, 18, 2) : null,
      locksDai: locksDaiWei !== null ? numDec(locksDaiWei, 18, 2) : null,
      pendingNetDai: pendingNetDaiWei !== null ? numDec(pendingNetDaiWei, 18, 2) : null,
      estTotalDai,
      confirmedFloorDai,
      recommendedReserveDai: recReserveDai,
      partial: valuationPartial,
    },
    clientCheck,
    existingCaseId: Array.isArray(cases) ? ((cases.find((c) => low(c.victim) === victim && c.status !== "completed") || {}).id || "") : "",
    diagnosedAt: Date.now(),
  };
}

// 明确区分 4 种资格状态：eligible（确认达标）/ below（确认不足）/ uncertain_retry（读链残缺暂不能下结论）/ invalid_victim（合约或未知代码）
export function evalBatchEligibility(diag) {
  if (!diag || typeof diag !== "object") {
    return { eligible: false, status: "uncertain_retry", minDai: MIN_BATCH_RESCUE_DAI };
  }
  const kind = String((diag.code && diag.code.kind) || "");
  if (kind === "CONTRACT" || PROTOCOL_ADDR_SET.has(low(diag.victim))) {
    return { eligible: false, status: "contract_not_supported", minDai: MIN_BATCH_RESCUE_DAI };
  }
  if (kind === "RPC_UNKNOWN") {
    return { eligible: false, status: "uncertain_retry", minDai: MIN_BATCH_RESCUE_DAI };
  }
  const val = diag.valuation || {};
  const floor = val.confirmedFloorDai !== null && val.confirmedFloorDai !== undefined && Number.isFinite(Number(val.confirmedFloorDai))
    ? Number(val.confirmedFloorDai)
    : null;
  if (floor !== null && floor >= MIN_BATCH_RESCUE_DAI) {
    return { eligible: true, status: "eligible", minDai: MIN_BATCH_RESCUE_DAI };
  }
  if (val.partial || floor === null) {
    // 关键余额/锁仓/报价读取残缺且已确认下限不足 500 DAI：绝不误判为余额不足，要求用户重试核验
    return { eligible: false, status: "uncertain_retry", minDai: MIN_BATCH_RESCUE_DAI };
  }
  return { eligible: false, status: "below", minDai: MIN_BATCH_RESCUE_DAI };
}

let leadsSchemaPromise = null;
export async function ensureLeadsSchema(db) {
  if (!leadsSchemaPromise) {
    leadsSchemaPromise = (async () => {
      // v2 取消 active_victim 单列独占，改为 (active_victim, safe_client, contact) 联合去重，彻底防黑客抢坑锁死原主
      await db.prepare(
        "CREATE TABLE IF NOT EXISTS rescue_leads_v2 (" +
        "id TEXT PRIMARY KEY, " +
        "victim TEXT NOT NULL, " +
        "active_victim TEXT, " +
        "safe_client TEXT NOT NULL, " +
        "contact TEXT NOT NULL, " +
        "note TEXT NOT NULL DEFAULT '', " +
        "est_dai REAL, " +
        "valuation_partial INTEGER NOT NULL DEFAULT 0, " +
        "code_kind TEXT NOT NULL DEFAULT '', " +
        "diag_json TEXT NOT NULL, " +
        "status TEXT NOT NULL DEFAULT 'pending', " +
        "client_req_id TEXT UNIQUE, " +
        "ip_hash TEXT NOT NULL DEFAULT '', " +
        "created_at INTEGER NOT NULL, " +
        "updated_at INTEGER NOT NULL, " +
        "reviewed_at INTEGER)"
      ).run();
      await db.prepare(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_rleads_v2_dedup ON rescue_leads_v2(active_victim, safe_client, contact) WHERE active_victim IS NOT NULL"
      ).run();
      await db.prepare(
        "CREATE INDEX IF NOT EXISTS idx_rleads_v2_sort_est ON rescue_leads_v2(status, est_dai DESC, created_at DESC)"
      ).run();
      await db.prepare(
        "CREATE INDEX IF NOT EXISTS idx_rleads_v2_sort_new ON rescue_leads_v2(status, created_at DESC)"
      ).run();
      await db.prepare(
        "CREATE INDEX IF NOT EXISTS idx_rleads_v2_active_v ON rescue_leads_v2(active_victim)"
      ).run();
      // 原子限流表（D1 强一致单语句自增，替代非原子 KV get->put）
      await db.prepare(
        "CREATE TABLE IF NOT EXISTS rescue_rl (" +
        "k TEXT PRIMARY KEY, " +
        "cnt INTEGER NOT NULL, " +
        "exp INTEGER NOT NULL)"
      ).run();
    })().catch((e) => {
      leadsSchemaPromise = null;
      throw e;
    });
  }
  return leadsSchemaPromise;
}

export function rowToLead(row) {
  if (!row) return null;
  let diag = null;
  try { diag = row.diag_json ? JSON.parse(row.diag_json) : null; } catch (e) { diag = null; }
  return {
    id: row.id,
    victim: row.victim,
    safeClient: row.safe_client,
    contact: row.contact,
    note: row.note || "",
    estDai: row.est_dai !== null && row.est_dai !== undefined ? Number(row.est_dai) : null,
    valuationPartial: Boolean(row.valuation_partial),
    codeKind: row.code_kind || "",
    diag,
    status: row.status || "pending",
    createdAt: Number(row.created_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
    reviewedAt: row.reviewed_at ? Number(row.reviewed_at) : null,
  };
}

// 支持分页、按估值/最新排序、返回待审总数与竞争认领标记（按 victim 统计不同 safe_client 数量）
export async function loadLeads(db, opts = {}) {
  await ensureLeadsSchema(db);
  const limit = Math.max(1, Math.min(100, Math.floor(Number(opts.limit) || 50)));
  const offset = Math.max(0, Math.floor(Number(opts.offset) || 0));
  const sort = opts.sort === "newest" ? "newest" : "est";
  const orderSql = sort === "newest"
    ? "ORDER BY CASE WHEN status = 'pending' THEN 0 WHEN status = 'reviewed' THEN 1 ELSE 2 END, created_at DESC"
    : "ORDER BY CASE WHEN status = 'pending' THEN 0 WHEN status = 'reviewed' THEN 1 ELSE 2 END, CASE WHEN est_dai IS NULL THEN -1 ELSE est_dai END DESC, created_at DESC";

  const [rowsRes, cntRes, contestRes] = await Promise.all([
    db.prepare(
      "SELECT id, victim, safe_client, contact, note, est_dai, valuation_partial, code_kind, diag_json, status, created_at, updated_at, reviewed_at " +
      "FROM rescue_leads_v2 " + orderSql + " LIMIT ? OFFSET ?"
    ).bind(limit + 1, offset).all(),
    db.prepare(
      "SELECT COUNT(*) AS totalAll, SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS totalPending, COUNT(DISTINCT CASE WHEN status = 'pending' THEN victim END) AS pendingVictims FROM rescue_leads_v2"
    ).first(),
    db.prepare(
      "SELECT active_victim AS victim, COUNT(*) AS leadCnt, COUNT(DISTINCT safe_client) AS safeCnt " +
      "FROM rescue_leads_v2 WHERE active_victim IS NOT NULL GROUP BY active_victim"
    ).all(),
  ]);

  const rawRows = (rowsRes && rowsRes.results) || [];
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const contestMap = new Map();
  for (const cr of (contestRes && contestRes.results) || []) {
    if (cr && cr.victim) {
      contestMap.set(low(cr.victim), { leadCnt: Number(cr.leadCnt) || 0, safeCnt: Number(cr.safeCnt) || 0 });
    }
  }

  const items = pageRows.map((r) => {
    const it = rowToLead(r);
    if (!it) return null;
    const cm = contestMap.get(low(it.victim)) || { leadCnt: 0, safeCnt: 0 };
    it.pendingCountForVictim = cm.leadCnt;
    it.distinctSafeForVictim = cm.safeCnt;
    it.contested = it.status === "pending" && cm.safeCnt > 1;
    return it;
  }).filter(Boolean);

  return {
    items,
    totalAll: Number((cntRes && cntRes.totalAll) || 0),
    totalPending: Number((cntRes && cntRes.totalPending) || 0),
    pendingVictims: Number((cntRes && cntRes.pendingVictims) || 0),
    hasMore,
    nextOffset: hasMore ? offset + limit : null,
    sort,
  };
}

export function genLeadId() {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  const randHex = Array.from(bytes).map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
  return "LEAD-" + Date.now().toString(36).slice(-4).toUpperCase() + randHex.slice(0, 8);
}
