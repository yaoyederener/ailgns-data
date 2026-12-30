// 🛡️ 被盗资产抢回后台 API（严格请求头 x-key 恒定时间鉴权；D1 SQLite 强一致原子存储；绝不接收/存储私钥或助记词；所有链上控制均由老板钱包在前端亲自弹窗签名）
//   GET  /api/rescue[?live=1|&caseId=RSQ-...]      → 案件列表 / 单案实时 V4 金库链上状态 + 服务器脱敏心跳
//   POST { action: "diagnose", victim, client? }   → 一键深度链上诊断（7702 委托 / 黑名单 / 涡轮锁仓 / 待激活 / Origin / 现货 / 估值）
//   POST { action: "create_case", ... }            → D1 原子建档（UNIQUE(active_victim) 防双开 + UNIQUE(client_req_id) 原子幂等 + 纯 EOA 强校验 + 防秘密泄露）
//   POST { action: "update_case", id, ... }        → D1 原子 CAS 更新（WHERE id=? AND version=? 防并发覆盖 + 运行中禁改关键地址 + 审计轨迹）
//   POST { action: "telemetry", caseId, ... }      → 服务器只读心跳上报（优先独立低权 RESCUE_TELE_KEY，仅更新独立 telemetry_json 列，与版本锁零冲突）
import { batch } from "../../lib/teamlib.js";
import { FLAGGED, STOLEN_VICTIMS, MALICIOUS_7702, SAFE_7702, getRefundBlockInfo } from "../../lib/flagged.js";
import { readRescueGasWallets } from "../../lib/rescue-wallets.js";
import { ensureLeadsSchema, loadLeads } from "../../lib/rescue-diag.js";

const BL_KEY = "lpmatch:blacklist";

const OWNER_DEFAULT = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const PINNED_EXECUTORS = new Set([
  "0x3f5406334b764595b0c64a68534eb394d2397e3d",
  "0xb987525b8940c171d0694ca1f6f670227decd2d0",
]);
const PINNED_V4_VAULTS = new Set([
  "0xd6e4e6f7ef0a8e95ac20158f8cb3988e9b0b340a",
  "0xd7012593add930e395e61cc40b21c0e3496b045c",
]);
const VALID_STATUSES = new Set(["pending_audit", "deployed", "running", "paused", "completed"]);
const ADDR_RE = /^0x[0-9a-f]{40}$/;
const HEX_RES_RE = /^0x[0-9a-fA-F]+$/;

const TOK = {
  DAI:    { addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", dec: 18 },
  AILGNS: { addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", dec: 18 },
  LGNS:   { addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", dec: 9 },
  GLGNS:  { addr: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", dec: 18 },
  SWEETS: { addr: "0x2654d71e897d769dab854d9dc00b3165716f3fa7", dec: 18 },
  SLGNS:  { addr: "0x2243ae29f73137d678197b61b0621ae942845b8c", dec: 9 },
};
const TOK_BY_ADDR = Object.fromEntries(
  Object.entries(TOK).map(([sym, info]) => [info.addr.toLowerCase(), { sym, dec: info.dec }])
);
const HELIX = {
  TURBINE: "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad",
  H_VAULT: "0x3deea5f638ca0dfb03a0873cf4c0b90ba50e1aa2",
  A_360:   "0x88ea98af226cd4402a3873400308a4d78784ece6",
  B_600:   "0x04ed22c6d1d020a9b5e032e93d79ab28293ef72f",
  F_ACT:   "0x1e5feec473f7f445fc7f5feec0beabb2270b0b4e",
};
const HELIX_SET = new Set(Object.values(HELIX).map((a) => a.toLowerCase()));
const EXPLORER_API_BASE = "https://browser.anubispace.org/api/v2";
const DEC_DIGITS_RE = /^\d+$/;
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const NEXT_PAGE_ALLOW = new Set(["block_number", "index", "items_count", "transaction_hash", "token"]);
const PAIRS = {
  AILGNS: { addr: "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0", dai0: false, dec: 18 },
  LGNS:   { addr: "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0", dai0: false, dec: 9 },
  GLGNS:  { addr: "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d", dai0: true,  dec: 18 },
};
const SEL = {
  BAL:         "0x70a08231",
  GET_RES:     "0x0902f1ac",
  LOCKS_OF:    "0xc3f9ab58",
  LOCK_OF:     "0x632a4861",
  TURB_CLAIM:  "0x9886c2a5",
  PENDING_OF:  "0xf44136a1",
  TURB_QUOTE:  "0xed1bd76c",
  COUNT_POS:   "0x98dc8dea",
  V4_OWNER:    "0x117803e3",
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

const SEED_RSQ001 = {
  id: "RSQ-001",
  version: 1,
  label: "0x4Ee1…7e01 永动抢回（V5 先扣气再 70/30）",
  status: "running",
  victim: "0x4ee1881324250dfbbe33290ea124c49ca3a97e01",
  client: "0x4cbb7f558ba77c7774fc639ce6ad9ae56cdcb05c",
  vault: "0xd6e4e6f7ef0a8e95ac20158f8cb3988e9b0b340a",
  executor: "0x3f5406334b764595b0c64a68534eb394d2397e3d",
  sponsor: "0x69978061ceb9af8627ad8b7600c251eb6b77da50",
  owner: OWNER_DEFAULT,
  splitClientBps: 7000,
  splitFeeBps: 3000,
  ticketId: "758",
  safeTicketId: "770",
  serviceName: "anubis-rescue-4ee1.service",
  note: "AutoLoopVaultV5 + Rescue4ee1SplitV5 先扣实测主攻/护盾 Gas 再 70/30 净分账，双钱包自动补气（SPONSOR 35→80 / GUARD 30→65 DAI）+ TWAP 3/3 + 自动 OTC + 涡轮自循环 + 超额利润归集。",
  auditTrail: [],
  createdAt: 1797370000000,
  updatedAt: 1798671627000,
};

const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const low = (s) => String(s || "").trim().toLowerCase();
const isAddr = (a) => ADDR_RE.test(low(a)) && low(a) !== ZERO_ADDR;
const isHexRes = (h) => typeof h === "string" && HEX_RES_RE.test(h);
const padAddr = (a) => low(a).slice(2).padStart(64, "0");
const padU256 = (n) => BigInt(n).toString(16).padStart(64, "0");

async function safeEq(a, b) {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(a || ""))),
    crypto.subtle.digest("SHA-256", enc.encode(String(b || ""))),
  ]);
  const ua = new Uint8Array(da), ub = new Uint8Array(db);
  if (typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(ua, ub);
  }
  let diff = 0;
  for (let i = 0; i < ua.length; i++) diff |= ua[i] ^ ub[i];
  return diff === 0;
}

async function adminKeyOk(env, k) {
  if (!k || typeof k !== "string") return false;
  const [m1, m2] = await Promise.all([
    env.FEEDBACK_KEY ? safeEq(k, env.FEEDBACK_KEY) : Promise.resolve(false),
    env.BACKUP_KEY ? safeEq(k, env.BACKUP_KEY) : Promise.resolve(false),
  ]);
  return Boolean(m1 | m2);
}

async function teleKeyOk(env, k) {
  if (!k || typeof k !== "string") return false;
  if (env.RESCUE_TELE_KEY) return await safeEq(k, env.RESCUE_TELE_KEY);
  return await adminKeyOk(env, k);
}

function biStrict(hex) {
  if (!isHexRes(hex)) return null;
  try { return BigInt(hex); } catch (e) { return null; }
}

function wordBiStrict(hex, idx) {
  if (!isHexRes(hex)) return null;
  const s = 2 + idx * 64, e = s + 64;
  if (hex.length < e) return null;
  try { return BigInt("0x" + hex.slice(s, e)); } catch (x) { return null; }
}

function numDec(v, dec, dp = 6) {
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

// Strict zero-secret persistence detector evaluated BEFORE truncation
const RAW_HEX64_RE = /(?<![0-9a-fA-F])(?:0x)?[0-9a-fA-F]{64}(?![0-9a-fA-F])/;
const KEYSTORE_RE = /"crypto"|"ciphertext"|"cipherparams"|"kdfparams"/i;
const SECRET_HINT_RE = /(私钥|助记词|恢复短语|mnemonic|private\s*key|seed\s*phrase|keystore)/i;
const EN_WORD_RUN_RE = /\b(?:[a-z]{3,10}\s+){11,}[a-z]{3,10}\b/i;

function hasSecretMaterial(raw) {
  const s = String(raw || "");
  if (!s) return false;
  if (RAW_HEX64_RE.test(s)) return true;
  if ((s.match(KEYSTORE_RE) || []).length >= 1 && s.includes("{")) return true;
  if (EN_WORD_RUN_RE.test(s)) return true;
  if (SECRET_HINT_RE.test(s) && (/[0-9a-f]{32,}/i.test(s) || /(?:[\u4e00-\u9fff]\s+){8,}/.test(s))) return true;
  return false;
}

function cleanText(s, maxLen = 280) {
  return String(s || "").replace(/[\r\t]+/g, " ").trim().slice(0, maxLen);
}

// Scrub BEFORE truncation: reject any line containing raw keys/mnemonics/keystores
function scrubLogLine(raw) {
  const full = String(raw || "");
  if (!full.trim()) return "";
  // Allow abbreviated tx hashes (0x12345678…abcd); reject raw 64-hex or secret material in full line BEFORE truncation!
  if (hasSecretMaterial(full)) return "";
  return full.replace(/[\r\t]+/g, " ").trim().slice(0, 200);
}

let schemaReadyPromise = null;
async function ensureSchema(db) {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await db.prepare(
        "CREATE TABLE IF NOT EXISTS rescue_cases (" +
        "id TEXT PRIMARY KEY, " +
        "victim TEXT NOT NULL, " +
        "active_victim TEXT UNIQUE, " +
        "vault_addr TEXT UNIQUE, " +
        "client_req_id TEXT UNIQUE, " +
        "version INTEGER NOT NULL DEFAULT 1, " +
        "status TEXT NOT NULL, " +
        "data_json TEXT NOT NULL, " +
        "telemetry_json TEXT, " +
        "created_at INTEGER NOT NULL, " +
        "updated_at INTEGER NOT NULL)"
      ).run();
      try {
        await db.prepare("ALTER TABLE rescue_cases ADD COLUMN vault_addr TEXT").run();
      } catch (e) {
        if (!/duplicate column/i.test(String((e && e.message) || e))) throw e;
      }
      try {
        await db.prepare("ALTER TABLE rescue_cases ADD COLUMN ai_diag_json TEXT").run();
      } catch (e) {
        if (!/duplicate column/i.test(String((e && e.message) || e))) throw e;
      }
      for (const colDef of [
        "ai_diag_ver INTEGER NOT NULL DEFAULT 0",
        "ai_diag_seq INTEGER NOT NULL DEFAULT 0",
        "ai_diag_req_seq INTEGER NOT NULL DEFAULT 0",
      ]) {
        try {
          await db.prepare("ALTER TABLE rescue_cases ADD COLUMN " + colDef).run();
        } catch (e) {
          if (!/duplicate column/i.test(String((e && e.message) || e))) throw e;
        }
      }
      // Backfill vault_addr permanently for all existing rows BEFORE enforcing uniqueness (V4 vault immutable EXECUTOR is forever 1:1 with one victim)
      await db.prepare(
        "UPDATE rescue_cases SET vault_addr = lower(json_extract(data_json, '$.vault')) " +
        "WHERE vault_addr IS NULL AND json_extract(data_json, '$.vault') LIKE '0x%'"
      ).run();
      await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_rescue_vault_addr ON rescue_cases(vault_addr)").run();
      await db.prepare(
        "INSERT OR IGNORE INTO rescue_cases " +
        "(id, victim, active_victim, vault_addr, client_req_id, version, status, data_json, telemetry_json, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, NULL, ?, ?, ?, NULL, ?, ?)"
      ).bind(
        SEED_RSQ001.id,
        low(SEED_RSQ001.victim),
        low(SEED_RSQ001.victim),
        low(SEED_RSQ001.vault),
        SEED_RSQ001.version,
        SEED_RSQ001.status,
        JSON.stringify(SEED_RSQ001),
        SEED_RSQ001.createdAt,
        SEED_RSQ001.updatedAt
      ).run();
    })().catch((e) => {
      schemaReadyPromise = null;
      throw e;
    });
  }
  return schemaReadyPromise;
}

function rowToCase(row) {
  if (!row || !row.data_json) return null;
  let data = null;
  try { data = JSON.parse(row.data_json); } catch (e) { return null; }
  let tele = null;
  if (row.telemetry_json) {
    try { tele = JSON.parse(row.telemetry_json); } catch (e) { tele = null; }
  }
  let aiDiag = null;
  const caseVer = Number(row.version) || 1;
  if (row.ai_diag_json) {
    try {
      const parsedAi = JSON.parse(row.ai_diag_json);
      // 仅挂载与当前案件版本号严格匹配的深度诊断，杜绝旧版地址/状态分析回显到新版案件
      if (parsedAi && typeof parsedAi === "object" && Number(parsedAi.sourceVersion || 0) === caseVer) {
        aiDiag = parsedAi;
      }
    } catch (e) { aiDiag = null; }
  }
  return {
    ...data,
    id: row.id,
    status: row.status,
    version: caseVer,
    createdAt: Number(row.created_at) || Number(data.createdAt) || 0,
    updatedAt: Number(row.updated_at) || Number(data.updatedAt) || 0,
    telemetry: tele,
    aiDiag,
  };
}

async function loadCaseById(db, id) {
  await ensureSchema(db);
  const row = await db.prepare(
    "SELECT id, victim, active_victim, version, status, data_json, telemetry_json, ai_diag_json, created_at, updated_at FROM rescue_cases WHERE id = ?"
  ).bind(id).first();
  return rowToCase(row);
}

async function loadAllCases(db) {
  await ensureSchema(db);
  const res = await db.prepare(
    "SELECT id, victim, active_victim, version, status, data_json, telemetry_json, ai_diag_json, created_at, updated_at FROM rescue_cases " +
    "ORDER BY CASE WHEN id = 'RSQ-001' THEN 0 ELSE 1 END, created_at DESC"
  ).all();
  const rows = (res && res.results) || [];
  return rows.map(rowToCase).filter(Boolean);
}

async function loadDynamicBlacklist(kv, strict) {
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

async function readPrices() {
  const calls = [
    { method: "eth_call", params: [{ to: PAIRS.AILGNS.addr, data: SEL.GET_RES }, "latest"] },
    { method: "eth_call", params: [{ to: PAIRS.LGNS.addr, data: SEL.GET_RES }, "latest"] },
    { method: "eth_call", params: [{ to: PAIRS.GLGNS.addr, data: SEL.GET_RES }, "latest"] },
  ];
  const res = await batch(calls, 10);
  const priceOf = (hex, p) => {
    const r0 = wordBiStrict(hex, 0), r1 = wordBiStrict(hex, 1);
    if (r0 === null || r1 === null || r0 <= 0n || r1 <= 0n) return null;
    const daiR = Number(p.dai0 ? r0 : r1) / 1e18;
    const tokR = Number(p.dai0 ? r1 : r0) / Math.pow(10, p.dec);
    return tokR > 0 ? Math.round((daiR / tokR) * 1e6) / 1e6 : null;
  };
  const AILGNS = priceOf(res[0], PAIRS.AILGNS);
  const LGNS = priceOf(res[1], PAIRS.LGNS);
  const GLGNS = priceOf(res[2], PAIRS.GLGNS);
  return { AILGNS, LGNS, GLGNS, partial: AILGNS === null || LGNS === null || GLGNS === null };
}

async function readVaultV4(vault, sponsor, owner) {
  if (!isAddr(vault)) return null;
  const v = low(vault), sp = isAddr(sponsor) ? low(sponsor) : "", ow = isAddr(owner) ? low(owner) : OWNER_DEFAULT;
  const day = Math.floor(Date.now() / 1000 / 86400);
  const calls = [
    { method: "eth_call", params: [{ to: TOK.DAI.addr, data: SEL.BAL + padAddr(v) }, "latest"] },
    { method: "eth_call", params: [{ to: TOK.AILGNS.addr, data: SEL.BAL + padAddr(v) }, "latest"] },
    { method: "eth_call", params: [{ to: TOK.LGNS.addr, data: SEL.BAL + padAddr(v) }, "latest"] },
    { method: "eth_call", params: [{ to: TOK.GLGNS.addr, data: SEL.BAL + padAddr(v) }, "latest"] },
    { method: "eth_getBalance", params: [sp || ow, "latest"] },
    { method: "eth_call", params: [{ to: TOK.DAI.addr, data: SEL.BAL + padAddr(ow) }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.TARGET_RES }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.ACT_PAUSED }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.OTC_PAUSED }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.DAILY_ACT + padU256(day) }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.DAILY_OTC + padU256(day) }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.ORACLE_OBS + padU256(0) }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.ORACLE_OBS + padU256(1) }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.ORACLE_OBS + padU256(2) }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.ACTIVE_OID + padU256(0) }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.ACTIVE_OID + padU256(1) }, "latest"] },
    { method: "eth_call", params: [{ to: v, data: SEL.ACTIVE_OID + padU256(2) }, "latest"] },
  ];
  const r = await batch(calls, 30);
  const b0 = biStrict(r[0]), b1 = biStrict(r[1]), b2 = biStrict(r[2]), b3 = biStrict(r[3]);
  const b4 = biStrict(r[4]), b5 = biStrict(r[5]), b6 = biStrict(r[6]), b7 = biStrict(r[7]), b8 = biStrict(r[8]);
  const b9 = biStrict(r[9]), b10 = biStrict(r[10]);
  const obs = [wordBiStrict(r[11], 2), wordBiStrict(r[12], 2), wordBiStrict(r[13], 2)];
  const twapReady = obs.some((x) => x === null) ? null : obs.filter((x) => x > 0n).length;
  const o0 = biStrict(r[14]), o1 = biStrict(r[15]), o2 = biStrict(r[16]);
  return {
    dai: numDec(b0, 18, 4),
    ailgns: numDec(b1, 18, 6),
    lgns: numDec(b2, 9, 4),
    glgns: numDec(b3, 18, 6),
    sponsorDai: sp ? numDec(b4, 18, 4) : 0,
    ownerDai: numDec(b5, 18, 4),
    targetReserveDai: numDec(b6, 18, 2),
    activatePaused: b7 === null ? null : b7 !== 0n,
    otcPaused: b8 === null ? null : b8 !== 0n,
    dailyActDai: numDec(b9, 18, 2),
    dailyOtcDai: numDec(b10, 18, 2),
    twapReady,
    activeOrders: {
      AILGNS: o0 === null ? null : Number(o0),
      LGNS: o1 === null ? null : Number(o1),
      GLGNS: o2 === null ? null : Number(o2),
    },
    partial: [b0, b6, b7, b8].some((x) => x === null),
    fetchedAt: Date.now(),
  };
}

function classifyCode(code) {
  if (typeof code !== "string" || !code.startsWith("0x")) {
    return { kind: "RPC_UNKNOWN", delegate: "", label: "⚠️ 链上代码读取失败（不可放行）", risk: "critical" };
  }
  const c = low(code);
  if (c === "0x") return { kind: "EOA", delegate: "", label: "纯 EOA 钱包（无合约代码）", risk: "low" };
  if (c.startsWith("0xef0100") && c.length === 48) {
    const del = "0x" + c.slice(8, 48);
    if (MALICIOUS_7702[del]) return { kind: "MALICIOUS_7702", delegate: del, label: "☠️ 已知恶意 7702 自动扫币委托", risk: "critical" };
    if (PINNED_EXECUTORS.has(del)) return { kind: "RESCUE_V4_7702", delegate: del, label: "🛡️ 已挂载本站官方抢回委托合约", risk: "ok" };
    if (SAFE_7702[del]) return { kind: "SAFE_7702", delegate: del, label: "✅ 已审计良性 7702 智能钱包委托", risk: "low" };
    return { kind: "UNKNOWN_7702", delegate: del, label: "⚠️ 未知 EIP-7702 委托合约（需人工代码审计）", risk: "warn" };
  }
  return { kind: "CONTRACT", delegate: "", label: "普通合约地址（非 EOA）", risk: "warn" };
}

async function validateSafeClient(clientRaw, victimRaw, dynamicBl, preloadedCode) {
  const client = low(clientRaw), victim = low(victimRaw);
  if (!isAddr(client)) return { ok: false, addr: client, error: "安全收款地址必填且须为合法非零 42 位 0x 地址", codeKind: "INVALID" };
  if (client === victim) return { ok: false, addr: client, error: "安全收款地址严禁与受害地址相同！", sameAsVictim: true, codeKind: "SAME" };
  const cBlock = getRefundBlockInfo(client, dynamicBl);
  if (cBlock || FLAGGED[client] || STOLEN_VICTIMS[client]) {
    const reason = (cBlock && cBlock.reason) || FLAGGED[client] || "命中防盗黑名单";
    return { ok: false, addr: client, blocked: true, blockReason: reason, error: "安全收款地址命中防盗黑名单，禁止登记：" + reason, codeKind: "BLACKLISTED" };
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
    return { ok: false, addr: client, codeKind: cc.kind, codeLabel: cc.label, error: "安全收款地址必须为纯 EOA 钱包（当前检测为：" + cc.label + "）" };
  }
  return { ok: true, addr: client, codeKind: "EOA", codeLabel: cc.label };
}

async function diagnoseAddress(kv, victimRaw, clientRaw, cases) {
  const victim = low(victimRaw);
  const client = clientRaw ? low(clientRaw) : "";
  const dynamicBl = await loadDynamicBlacklist(kv, false);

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

  const bNat = biStrict(baseRes[1]), bDai = biStrict(baseRes[2]), bAil = biStrict(baseRes[3]);
  const bLgns = biStrict(baseRes[4]), bGlgns = biStrict(baseRes[5]), bSw = biStrict(baseRes[6]), bSl = biStrict(baseRes[7]);
  const spotPartial = [bNat, bDai, bAil, bLgns, bGlgns].some((x) => x === null);
  const spot = {
    nativeDai: numDec(bNat !== null ? bNat : 0n, 18, 4),
    DAI: numDec(bDai !== null ? bDai : 0n, 18, 4),
    AILGNS: numDec(bAil !== null ? bAil : 0n, 18, 6),
    LGNS: numDec(bLgns !== null ? bLgns : 0n, 9, 4),
    GLGNS: numDec(bGlgns !== null ? bGlgns : 0n, 18, 6),
    SWEETS: numDec(bSw !== null ? bSw : 0n, 18, 4),
    SLGNS: numDec(bSl !== null ? bSl : 0n, 9, 4),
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
  let activateCostDai = 0;
  let activateCostUnknown = actReadPartial;
  if (!actReadPartial && totalActAilWei > 0n) {
    const capWei = 10n * 10n ** 18n;
    const probeWei = totalActAilWei > capWei ? 10n ** 18n : totalActAilWei;
    try {
      const qRes = await batch([{ method: "eth_call", params: [{ to: HELIX.TURBINE, data: SEL.TURB_QUOTE + padU256(probeWei) }, "latest"] }], 5);
      const qTotalWei = wordBiStrict(qRes[0], 2);
      if (qTotalWei !== null && qTotalWei > 0n) {
        const scaled = totalActAilWei > capWei ? (qTotalWei * totalActAilWei) / probeWei : qTotalWei;
        activateCostDai = numDec(scaled, 18, 2);
      } else {
        activateCostUnknown = true;
      }
    } catch (e) {
      activateCostUnknown = true;
    }
  }

  const oA = biStrict(baseRes[11]), oB = biStrict(baseRes[12]), oF = biStrict(baseRes[13]);
  const origin = {
    a360: oA !== null ? Number(oA) : null,
    b600: oB !== null ? Number(oB) : null,
    fAct: oF !== null ? Number(oF) : null,
  };

  const unlockedAil = numDec(unlockedAilWei, 18, 6);
  const lockedAil = numDec(lockedAilWei, 18, 6);
  const pendingActAil = numDec(totalActAilWei, 18, 6);

  const valuationPartial = spotPartial || locksReadPartial || locksTruncated || activateCostUnknown || prices.partial;
  let spotDaiVal = null, turbineLockDaiVal = null, pendingActNetDai = null, estTotalDai = null, recReserveDai = null;
  if (!prices.partial) {
    spotDaiVal = spot.DAI + spot.AILGNS * prices.AILGNS + spot.LGNS * prices.LGNS + spot.GLGNS * prices.GLGNS;
    turbineLockDaiVal = (unlockedAil + lockedAil) * prices.AILGNS;
    if (!activateCostUnknown) {
      const pendingActGrossDai = pendingActAil * prices.AILGNS;
      pendingActNetDai = Math.max(0, pendingActGrossDai - activateCostDai);
      estTotalDai = Math.round((spotDaiVal + turbineLockDaiVal + pendingActNetDai) * 100) / 100;
      recReserveDai = Math.min(2000, Math.max(50, Math.ceil((activateCostDai > 0 ? Math.min(activateCostDai * 1.15, 500) : 100) / 50) * 50));
    }
  }

  const clientCheck = client ? await validateSafeClient(client, victim, dynamicBl, isAddr(client) ? baseRes[14] : undefined) : null;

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
      activateCostDai: activateCostUnknown ? null : activateCostDai,
      activateCostUnknown,
    },
    origin,
    prices: { AILGNS: prices.AILGNS, LGNS: prices.LGNS, GLGNS: prices.GLGNS },
    valuation: {
      spotDai: spotDaiVal === null ? null : Math.round(spotDaiVal * 100) / 100,
      locksDai: turbineLockDaiVal === null ? null : Math.round(turbineLockDaiVal * 100) / 100,
      pendingNetDai: pendingActNetDai === null ? null : Math.round(pendingActNetDai * 100) / 100,
      estTotalDai,
      recommendedReserveDai: recReserveDai,
      partial: valuationPartial,
    },
    clientCheck,
    existingCaseId: (cases.find((c) => low(c.victim) === victim && c.status !== "completed") || {}).id || "",
    diagnosedAt: Date.now(),
  };
}

function genCaseId() {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  const randHex = Array.from(bytes).map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
  return "RSQ-" + Date.now().toString(36).slice(-4).toUpperCase() + randHex.slice(0, 4);
}

function valTokMapDai(tokMap, prices) {
  if (!tokMap || !prices || prices.partial) return null;
  const pA = Number(prices.AILGNS), pL = Number(prices.LGNS), pG = Number(prices.GLGNS);
  if (!Number.isFinite(pA) || !Number.isFinite(pL) || !Number.isFinite(pG)) return null;
  const total =
    (Number(tokMap.DAI) || 0) +
    (Number(tokMap.AILGNS) || 0) * pA +
    (Number(tokMap.LGNS) || 0) * pL +
    (Number(tokMap.GLGNS) || 0) * pG;
  return Math.round(total * 100) / 100;
}

function roundTokMap(m) {
  const out = {};
  for (const [k, v] of Object.entries(m || {})) {
    const dp = (k === "AILGNS" || k === "GLGNS") ? 6 : 4;
    const f = Math.pow(10, dp);
    const r = Math.round((Number(v) || 0) * f) / f;
    if (r > 0) out[k] = r;
  }
  return out;
}

function fmtTokMapInline(m) {
  const order = ["AILGNS", "LGNS", "GLGNS", "DAI", "SWEETS", "SLGNS"];
  const parts = [];
  for (const sym of order) {
    const v = Number((m || {})[sym] || 0);
    if (v <= 0) continue;
    const dp = (sym === "AILGNS" || sym === "GLGNS") ? 4 : 2;
    const label = sym === "AILGNS" ? "AiLGNS" : sym === "GLGNS" ? "gLGNS" : sym;
    parts.push(v.toFixed(dp).replace(/\.?0+$/, "") + " " + label);
  }
  return parts.join(" + ") || "0";
}

// 实时统计案件在链上的真实抢回胜负战绩（按官方白名单逐代币过滤查询，彻底防垃圾 ERC-20 刷页挤出；截断时严禁伪报已抢回或无损失）
async function readCaseOutcome(c, prices, maxPagesPerTok = 6) {
  const victim = low(c && c.victim);
  if (!isAddr(victim)) return { verdict: "unavailable", verdictLabel: "链上战绩暂未同步", error: "无效受害地址", fetchedAt: Date.now() };
  const client = isAddr(c.client) ? low(c.client) : "";
  const vault = isAddr(c.vault) ? low(c.vault) : "";
  const executor = isAddr(c.executor) ? low(c.executor) : "";
  const owner = isAddr(c.owner) ? low(c.owner) : OWNER_DEFAULT;
  // 同案升级金库/执行器（如 V4 → V5）时合并历史平台通道，防止历史 30% 分账被误报为黑客漏抢
  const platformDests = new Set([vault, executor, owner].filter(Boolean));
  if (victim === "0x4ee1881324250dfbbe33290ea124c49ca3a97e01") {
    for (const a of PINNED_V4_VAULTS) platformDests.add(a);
    for (const a of PINNED_EXECUTORS) platformDests.add(a);
  }
  if (Array.isArray(c.legacyVaults)) {
    for (const a of c.legacyVaults) { if (isAddr(a)) platformDests.add(low(a)); }
  }
  if (Array.isArray(c.legacyExecutors)) {
    for (const a of c.legacyExecutors) { if (isAddr(a)) platformDests.add(low(a)); }
  }
  const ourDests = new Set([client, ...platformDests].filter(Boolean));
  const now = Date.now();
  const sinceMs = Math.max(0, (Number(c.createdAt) || now) - 86400e3);
  const cutoff24h = now - 86400e3;
  const cutoff7d = now - 7 * 86400e3;
  const pageCap = Math.max(1, Math.min(6, Number(maxPagesPerTok) || 6));

  let victimCode = null;
  try {
    const codeRes = await batch([{ method: "eth_getCode", params: [victim, "latest"] }], 6);
    victimCode = classifyCode(codeRes && codeRes[0]);
  } catch (e) {
    victimCode = { kind: "RPC_UNKNOWN", delegate: "", label: "链上代码暂未读出", risk: "warn" };
  }

  // 逐白名单官方代币拉取（免疫攻击者刷垃圾空投币挤出分页窗口）
  const tokenEntries = Object.entries(TOK);
  const perTokenResults = await Promise.all(tokenEntries.map(async ([sym, info]) => {
    const tokAddr = info.addr.toLowerCase();
    const items = [];
    let tokTrunc = false;
    let tokErr = "";
    let nextQs = "";
    for (let page = 0; page < pageCap; page++) {
      const url = EXPLORER_API_BASE + "/addresses/" + victim + "/token-transfers?type=ERC-20&token=" + tokAddr + (nextQs ? "&" + nextQs : "");
      try {
        const r = await fetch(url, {
          headers: { accept: "application/json", "user-agent": "AiLGNS-RescueAudit/1.0" },
          signal: AbortSignal.timeout(6000),
        });
        if (!r.ok) {
          if (page === 0) tokErr = sym + ":HTTP" + r.status;
          tokTrunc = true;
          break;
        }
        const d = await r.json();
        // 响应结构异常（items 缺失或非数组）严格记为截断/失败，绝不静默当成“空记录”
        if (!d || typeof d !== "object" || !Array.isArray(d.items)) {
          if (page === 0) tokErr = sym + ":bad_shape";
          tokTrunc = true;
          break;
        }
        const list = d.items;
        if (!list.length) break;
        items.push(...list);
        const lastTs = Date.parse((list[list.length - 1] && list[list.length - 1].timestamp) || "");
        const np = d.next_page_params;
        if (!np || typeof np !== "object") break;
        if (Number.isFinite(lastTs) && lastTs < sinceMs) break;
        if (page === pageCap - 1) { tokTrunc = true; break; }
        const parts = [];
        for (const [k, v] of Object.entries(np)) {
          if (!NEXT_PAGE_ALLOW.has(k) || k === "token") continue;
          const sv = String(v === null || v === undefined ? "" : v).trim();
          if (!sv || sv.length > 80) continue;
          parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(sv));
        }
        if (!parts.length) { tokTrunc = true; break; }
        nextQs = parts.join("&");
      } catch (e) {
        if (page === 0) tokErr = sym + ":timeout";
        tokTrunc = true;
        break;
      }
    }
    return { sym, items, tokTrunc, tokErr };
  }));

  const failedStreams = perTokenResults.filter((x) => !!x.tokErr);
  if (failedStreams.length === tokenEntries.length) {
    return {
      verdict: "unavailable",
      verdictLabel: "链上战绩暂未同步",
      error: "区块数据接口暂不可用（" + failedStreams[0].tokErr + "）",
      victimCode,
      truncated: true,
      fetchedAt: Date.now(),
    };
  }

  const rawItems = [];
  let truncated = failedStreams.length > 0;
  for (const res of perTokenResults) {
    if (res.tokTrunc) truncated = true;
    rawItems.push(...res.items);
  }

  const byTx = new Map();
  const seenTransferKeys = new Set();
  for (const it of rawItems) {
    const fr = low(it && it.from && it.from.hash);
    const to = low(it && it.to && it.to.hash);
    // 排除非受害地址转出、受害地址自转账、以及 Helix 协议合约交互
    if (fr !== victim || !to || to === victim || HELIX_SET.has(to)) continue;
    const tokAddr = low((it && it.token && it.token.address_hash) || (it && it.token && it.token.address));
    const tokInfo = TOK_BY_ADDR[tokAddr];
    if (!tokInfo) continue;
    const rawVal = String((it && it.total && it.total.value) || "").trim();
    if (!DEC_DIGITS_RE.test(rawVal)) continue;
    let biVal = 0n;
    try { biVal = BigInt(rawVal); } catch (e) { continue; }
    if (biVal <= 0n) continue;
    const amt = numDec(biVal, tokInfo.dec, 6);
    if (!amt || amt <= 0) continue;
    const tsMs = Date.parse(String((it && it.timestamp) || ""));
    if (Number.isFinite(tsMs) && tsMs < sinceMs) continue;
    const txh = low(it && it.transaction_hash);
    if (!TX_HASH_RE.test(txh)) continue;
    const hasLogIdx = it && it.log_index !== undefined && it.log_index !== null && String(it.log_index).trim() !== "";
    const dedupKey = hasLogIdx
      ? (txh + ":" + String(it.log_index).trim())
      : (txh + ":" + to + ":" + tokAddr + ":" + rawVal);
    if (seenTransferKeys.has(dedupKey)) continue;
    seenTransferKeys.add(dedupKey);
    if (!byTx.has(txh)) byTx.set(txh, { tx: txh, at: Number.isFinite(tsMs) ? tsMs : 0, rows: [] });
    byTx.get(txh).rows.push({ to, sym: tokInfo.sym, amt });
  }

  const txList = Array.from(byTx.values()).sort((a, b) => b.at - a.at);
  let winCount = 0, lossCount = 0, mixedLeakCount = 0;
  let recentLoss24hCount = 0, recentWin24hCount = 0;
  let recentLoss7dCount = 0, recentWin7dCount = 0;
  let lastWinAt = 0, lastWinTx = "", lastLossAt = 0, lastLossTx = "";
  let maxWinDai = null, maxLossDai = null;
  const clientSum = {}, platformSum = {}, hackerSum = {}, hacker24hSum = {}, hacker7dSum = {};
  const win24hSum = {}, win7dSum = {};
  const hackerAddrs = new Set();
  const recentEvents = [];
  const lossEvents = [];

  for (const item of txList) {
    const hasOurs = item.rows.some((r) => ourDests.has(r.to));
    const hasUnknown = item.rows.some((r) => !ourDests.has(r.to));
    if (hasOurs) {
      winCount++;
      if (item.at >= cutoff24h) recentWin24hCount++;
      if (item.at >= cutoff7d) recentWin7dCount++;
      if (!lastWinAt) { lastWinAt = item.at; lastWinTx = item.tx; }
      const cliEv = {}, pltEv = {}, leakEv = {}, allEv = {};
      let leakTo = "";
      for (const r of item.rows) {
        if (r.to === client) {
          clientSum[r.sym] = (clientSum[r.sym] || 0) + r.amt;
          cliEv[r.sym] = (cliEv[r.sym] || 0) + r.amt;
          allEv[r.sym] = (allEv[r.sym] || 0) + r.amt;
          if (item.at >= cutoff24h) win24hSum[r.sym] = (win24hSum[r.sym] || 0) + r.amt;
          if (item.at >= cutoff7d) win7dSum[r.sym] = (win7dSum[r.sym] || 0) + r.amt;
        } else if (platformDests.has(r.to)) {
          // from===victim 的 ERC-20 日志互相独立，executor 归为平台控制通道，确保流出守恒不低估
          platformSum[r.sym] = (platformSum[r.sym] || 0) + r.amt;
          pltEv[r.sym] = (pltEv[r.sym] || 0) + r.amt;
          allEv[r.sym] = (allEv[r.sym] || 0) + r.amt;
          if (item.at >= cutoff24h) win24hSum[r.sym] = (win24hSum[r.sym] || 0) + r.amt;
          if (item.at >= cutoff7d) win7dSum[r.sym] = (win7dSum[r.sym] || 0) + r.amt;
        } else {
          hackerSum[r.sym] = (hackerSum[r.sym] || 0) + r.amt;
          if (item.at >= cutoff24h) hacker24hSum[r.sym] = (hacker24hSum[r.sym] || 0) + r.amt;
          if (item.at >= cutoff7d) hacker7dSum[r.sym] = (hacker7dSum[r.sym] || 0) + r.amt;
          leakEv[r.sym] = (leakEv[r.sym] || 0) + r.amt;
          hackerAddrs.add(r.to);
          if (!leakTo) leakTo = r.to;
        }
      }
      const winDai = valTokMapDai(allEv, prices);
      if (winDai !== null && (maxWinDai === null || winDai > maxWinDai)) maxWinDai = winDai;
      let leakDai = null;
      if (hasUnknown) {
        lossCount++;
        mixedLeakCount++;
        if (item.at >= cutoff24h) recentLoss24hCount++;
        if (item.at >= cutoff7d) recentLoss7dCount++;
        if (!lastLossAt) { lastLossAt = item.at; lastLossTx = item.tx; }
        leakDai = valTokMapDai(leakEv, prices);
        if (leakDai !== null && (maxLossDai === null || leakDai > maxLossDai)) maxLossDai = leakDai;
      }
      const evObj = {
        at: item.at,
        tx: item.tx,
        outcome: "win",
        mixedLeak: hasUnknown,
        tokens: roundTokMap(allEv),
        clientTokens: roundTokMap(cliEv),
        platformTokens: roundTokMap(pltEv),
        leakedTokens: hasUnknown ? roundTokMap(leakEv) : undefined,
        leakedDai: hasUnknown ? leakDai : undefined,
        estDai: winDai,
        counterparty: client && Object.keys(cliEv).length ? client : (vault || owner || executor),
        leakCounterparty: hasUnknown ? leakTo : undefined,
      };
      if (hasUnknown && lossEvents.length < 40) lossEvents.push(evObj);
      if (recentEvents.length < 50) recentEvents.push(evObj);
    } else {
      const evMap = {};
      let primaryTo = "";
      for (const r of item.rows) {
        hackerSum[r.sym] = (hackerSum[r.sym] || 0) + r.amt;
        if (item.at >= cutoff24h) hacker24hSum[r.sym] = (hacker24hSum[r.sym] || 0) + r.amt;
        if (item.at >= cutoff7d) hacker7dSum[r.sym] = (hacker7dSum[r.sym] || 0) + r.amt;
        evMap[r.sym] = (evMap[r.sym] || 0) + r.amt;
        hackerAddrs.add(r.to);
        if (!primaryTo) primaryTo = r.to;
      }
      const lossDai = valTokMapDai(evMap, prices);
      if (lossDai !== null && (maxLossDai === null || lossDai > maxLossDai)) maxLossDai = lossDai;
      lossCount++;
      if (item.at >= cutoff24h) recentLoss24hCount++;
      if (item.at >= cutoff7d) recentLoss7dCount++;
      if (!lastLossAt) { lastLossAt = item.at; lastLossTx = item.tx; }
      const evObj = {
        at: item.at,
        tx: item.tx,
        outcome: "loss",
        tokens: roundTokMap(evMap),
        estDai: lossDai,
        counterparty: primaryTo,
      };
      if (lossEvents.length < 40) lossEvents.push(evObj);
      if (recentEvents.length < 50) recentEvents.push(evObj);
    }
  }

  const tele = c.telemetry || null;
  const teleAgeSec = tele && tele.reportedAt ? Math.max(0, Math.floor((now - Number(tele.reportedAt)) / 1000)) : null;
  // 与 buildRuleDiagnosis 及前端保持严格一致：仅对已接入心跳的案件判定“守护失联”，未接入心跳由规则诊断单独提示
  const svcDown = c.status === "running" && !!(tele && tele.reportedAt) && (!tele.serviceActive || (teleAgeSec !== null && teleAgeSec > 600) || !!tele.haltReason);

  const totalContests = winCount + lossCount;
  const winRatePct = totalContests > 0 ? Math.round((winCount / totalContests) * 100) : null;
  const total24h = recentWin24hCount + recentLoss24hCount;
  const winRate24hPct = total24h > 0 ? Math.round((recentWin24hCount / total24h) * 100) : null;
  const total7d = recentWin7dCount + recentLoss7dCount;
  const winRate7dPct = total7d > 0 ? Math.round((recentWin7dCount / total7d) * 100) : null;
  const clientReceived = roundTokMap(clientSum);
  const platformReceived = roundTokMap(platformSum);
  const hackerTaken = roundTokMap(hackerSum);
  const hacker24hTaken = roundTokMap(hacker24hSum);
  const hacker7dTaken = roundTokMap(hacker7dSum);

  let verdict = "pending";
  let verdictLabel = "等待首次抢回";
  if (winCount > 0) {
    if (recentLoss24hCount > 0) {
      verdict = "won_with_leak";
      verdictLabel = "部分抢回 · 近24小时漏抢 " + recentLoss24hCount + " 笔" + (truncated ? "（部分记录截断）" : "");
    } else if (svcDown) {
      verdict = "won_with_leak";
      verdictLabel = "曾抢回成功 · 守护已失联" + (truncated ? "（部分记录截断）" : "");
    } else if (truncated) {
      verdict = "partial";
      verdictLabel = "部分已抢回 · 历史扫描不完整";
    } else {
      verdict = "won_active";
      verdictLabel = "已抢回成功";
    }
  } else if (lossCount > 0) {
    verdict = "lost";
    verdictLabel = "未抢成功（被黑客抢走）" + (truncated ? " · 样本未扫全" : "");
  } else if (truncated) {
    verdict = "partial";
    verdictLabel = "战绩不完整（历史扫描截断）";
  }

  return {
    verdict,
    verdictLabel,
    winCount,
    lossCount,
    winRatePct,
    recentWin24hCount,
    recentLoss24hCount,
    lastWinAt,
    lastWinTx,
    lastLossAt,
    lastLossTx,
    clientReceived,
    clientDaiVal: valTokMapDai(clientReceived, prices),
    platformReceived,
    platformDaiVal: valTokMapDai(platformReceived, prices),
    hackerTaken,
    hackerDaiVal: valTokMapDai(hackerTaken, prices),
    hacker24hTaken,
    hacker24hDaiVal: valTokMapDai(hacker24hTaken, prices),
    hacker7dTaken,
    hacker7dDaiVal: valTokMapDai(hacker7dTaken, prices),
    recentWin7dCount,
    recentLoss7dCount,
    mixedLeakCount,
    stats: {
      recent24h: {
        winCount: recentWin24hCount,
        lossCount: recentLoss24hCount,
        winRatePct: winRate24hPct,
        winDaiVal: valTokMapDai(roundTokMap(win24hSum), prices),
        lossDaiVal: valTokMapDai(hacker24hTaken, prices),
      },
      recent7d: {
        winCount: recentWin7dCount,
        lossCount: recentLoss7dCount,
        winRatePct: winRate7dPct,
        winDaiVal: valTokMapDai(roundTokMap(win7dSum), prices),
        lossDaiVal: valTokMapDai(hacker7dTaken, prices),
      },
      allTime: {
        winCount,
        lossCount,
        mixedLeakCount,
        winRatePct,
        maxWinDai,
        maxLossDai,
        scannedTxCount: txList.length,
        scannedTransfers: rawItems.length,
      },
    },
    hackerAddrs: Array.from(hackerAddrs).slice(0, 5),
    lossEvents,
    recentEvents,
    victimCode,
    truncated,
    scannedTransfers: rawItems.length,
    fetchedAt: Date.now(),
  };
}

// 0ms 即时规则诊断引擎：把真实链上胜负、守护心跳、金库水位、4 小号弹药、待卖库存与黑客行为转成可执行优化项（全程脱敏，数据缺失与健康状态严格分离）
function buildRuleDiagnosis(c, lv, outcome, prices, rescueWallets) {
  const items = [];
  const now = Date.now();
  const tele = c && c.telemetry ? c.telemetry : null;
  const teleAgeSec = tele && tele.reportedAt ? Math.max(0, Math.floor((now - Number(tele.reportedAt)) / 1000)) : null;
  const o = outcome && outcome.verdict !== "unavailable" ? outcome : null;
  const svcNameSafe = scrubLogLine((c && c.serviceName) || "") || "独立守护进程";
  const haltSafe = scrubLogLine((tele && tele.haltReason) || "");

  if (c.status === "running") {
    if (!tele || !tele.reportedAt) {
      items.push({
        level: "warn",
        title: "尚未接入服务器守护心跳",
        evidence: "当前案件处于运行中，但未收到 " + svcNameSafe + " 的状态上报。",
        action: "在抢回脚本配置 RESCUE_TELE_KEY 定时上报 /api/rescue，便于自动捕捉停机与 Nonce 卡单。",
      });
    } else if (!tele.serviceActive || (teleAgeSec !== null && teleAgeSec > 600) || haltSafe) {
      const hrs = teleAgeSec !== null ? (teleAgeSec >= 3600 ? (teleAgeSec / 3600).toFixed(1) + " 小时" : Math.floor(teleAgeSec / 60) + " 分钟") : "未知";
      const leakNote = o && o.recentLoss24hCount > 0
        ? "；近 24 小时已被黑客抢走 " + o.recentLoss24hCount + " 笔（" + fmtTokMapInline(o.hacker24hTaken) + (o.hacker24hDaiVal !== null ? "，约 " + o.hacker24hDaiVal + " DAI" : "") + "）"
        : "";
      items.push({
        level: "critical",
        title: "守护进程停机失联",
        evidence: svcNameSafe + " 已失联 " + hrs + (haltSafe ? "，停机原因：" + haltSafe : "") + leakNote + "。",
        action: "立即登录抢回主机排查日志并重启进程，排查 RPC 限流/Nonce 阻塞，补充 systemd 自动拉起与 5 分钟失联电报强告警。",
      });
    }
  }

  if (o && (o.recentLoss24hCount > 0 || o.lossCount > 0)) {
    const isUrgent = o.recentLoss24hCount > 0;
    const hList = (o.hackerAddrs || []).map((a) => String(a || "").slice(0, 6) + "…" + String(a || "").slice(-4)).join(" / ");
    const delStr = String((o.victimCode && o.victimCode.delegate) || "");
    const codeTxt = o.victimCode && o.victimCode.kind === "MALICIOUS_7702" && delStr.length >= 10
      ? "当前受害地址 7702 委托已被对手覆盖（" + delStr.slice(0, 6) + "…" + delStr.slice(-4) + "）"
      : (o.victimCode && o.victimCode.label ? o.victimCode.label : "");
    items.push({
      level: isUrgent ? "critical" : "warn",
      title: isUrgent ? "近 24 小时黑客抢跑得手，需加固对抗策略" : "历史存在黑客抢走记录，需优化抢跑胜率",
      evidence: "累计被黑客抢走 " + o.lossCount + " 笔（" + fmtTokMapInline(o.hackerTaken) + (o.hackerDaiVal !== null ? "，约 " + o.hackerDaiVal + " DAI" : "") + "）" + (hList ? "，对手收款 " + hList : "") + (codeTxt ? "；" + codeTxt : "") + "。",
      action: "监听对手向受害地址补 Gas 的前置交易，缩短 Origin 收益与涡轮解锁轮询间隔，提高抢跑 Gas 上限并多 RPC 节点并发广播 Type-4 7702 交易。",
    });
  } else if (o && o.victimCode && o.victimCode.kind === "MALICIOUS_7702") {
    const delStr = String(o.victimCode.delegate || "");
    items.push({
      level: "warn",
      title: "受害地址仍挂载恶意 7702 委托",
      evidence: "链上当前委托指向恶意扫币合约" + (delStr.length >= 10 ? " " + delStr.slice(0, 6) + "…" + delStr.slice(-4) : "") + "。",
      action: "确认抢回脚本在每笔执行交易中附带 EIP-7702 授权列表，原子切回本站 V4 执行器并避免提前泄露明文交易。",
    });
  }

  if (lv && !lv.error && c.status !== "completed") {
    if (lv.sponsorDai !== null && lv.sponsorDai < 0.5) {
      items.push({
        level: "critical",
        title: "代付 Sponsor Gas 余额告急",
        evidence: "当前代付钱包仅余 " + lv.sponsorDai + " DAI，随时可能因 Gas 不足导致抢回交易广播失败。",
        action: "立即确认 V4 金库自动补气逻辑是否开启，或向代付钱包补充至少 3 DAI 作为 Gas 缓冲。",
      });
    }
    if (lv.activatePaused || lv.otcPaused) {
      items.push({
        level: "warn",
        title: "链上自动化开关处于暂停态",
        evidence: "当前自动激活：" + (lv.activatePaused ? "已暂停" : "开启") + " · 自动 OTC：" + (lv.otcPaused ? "已暂停" : "开启") + "。",
        action: "确认排查无误后，用老板钱包在下方控制区一键恢复对应链上开关，避免错过解锁激活或变现窗口。",
      });
    }
    if (lv.twapReady !== null && lv.twapReady < 3) {
      items.push({
        level: "warn",
        title: "TWAP 预言机观测点未就绪（" + lv.twapReady + "/3）",
        evidence: "V4 金库防滑点预言机需满 3/3 观测点才能自动挂 OTC 变现。",
        action: "保持守护进程按周期推送 oracle 观测交易，待 3/3 齐备后自动开启卖币回笼 DAI。",
      });
    }
    if (lv.dai !== null && lv.targetReserveDai > 0 && lv.dai < lv.targetReserveDai * 0.5) {
      items.push({
        level: "warn",
        title: "V4 金库周转 DAI 水位偏低",
        evidence: "当前仅余 " + lv.dai + " / " + lv.targetReserveDai + " DAI（不足 50%），若遇大额涡轮待激活可能本金不足。",
        action: "加速卖出手头库存代币回笼 DAI，或在下方「存入周转 DAI」手动补足储备线。",
      });
    }
    const noActiveOtc = lv.activeOrders && !lv.activeOrders.AILGNS && !lv.activeOrders.LGNS && !lv.activeOrders.GLGNS;
    if (noActiveOtc && ((lv.lgns || 0) >= 5 || (lv.ailgns || 0) >= 0.05)) {
      const invVal = valTokMapDai({ AILGNS: lv.ailgns || 0, LGNS: lv.lgns || 0, GLGNS: lv.glgns || 0 }, prices);
      items.push({
        level: "warn",
        title: "V4 金库存在待卖代币积压",
        evidence: "金库当前囤有 " + fmtTokMapInline({ AILGNS: lv.ailgns || 0, LGNS: lv.lgns || 0, GLGNS: lv.glgns || 0 }) + (invVal !== null ? "（约 " + invVal + " DAI）" : "") + "，当前 OTC 活跃挂单为空。",
        action: "确认守护进程在线且自动 OTC 阈值合理，及时将 30% 平台分成变现回笼周转 DAI 或归集利润。",
      });
    }
  }

  // 数据不完整/缺失与健康态严格分离，绝不误报“无需介入”
  const vcCode = o && o.victimCode ? String(o.victimCode) : "";
  const vcUncertain = vcCode === "UNKNOWN_7702" || vcCode === "RPC_UNKNOWN";
  if (!outcome || outcome.verdict === "unavailable" || outcome.truncated || (lv && (lv.error || lv.partial)) || vcUncertain) {
    const missParts = [];
    if (!outcome) missParts.push("尚未扫描单案战绩（点展开触发）");
    else if (outcome.verdict === "unavailable") missParts.push("链上战绩暂未同步（" + cleanText(outcome.error || "接口超时", 60) + "）");
    else if (outcome.truncated) missParts.push("部分代币历史分页截断或超时，样本未覆盖建档至今全部记录");
    if (lv && lv.error) missParts.push("V4 金库链上读数超时");
    else if (lv && lv.partial) missParts.push("V4 金库部分只读字段（开关/余额）暂未完整返回");
    if (vcUncertain) missParts.push("受害钱包 EIP-7702 委托码状态未知（" + vcCode + "）");
    items.push({
      level: "warn",
      title: "链上战绩、委托或金库数据未完整同步",
      evidence: missParts.join("；") + "。",
      action: "请点击「刷新」或展开单案复核完整链上转账记录，并在站内账本确认无遗漏外流。",
    });
  }

  if (rescueWallets && Array.isArray(rescueWallets.wallets)) {
    const lowW = rescueWallets.wallets.filter((w) => w.level === "critical" || w.level === "warn");
    const unkW = rescueWallets.wallets.filter((w) => w.level === "unknown" || (w.level !== "critical" && w.level !== "warn" && w.level !== "ok"));
    if (lowW.length) {
      const hasCritW = lowW.some((w) => w.level === "critical");
      items.push({
        level: hasCritW ? "critical" : "warn",
        title: "防抢小号 Gas 弹药需要充值（" + lowW.length + " 个低于警戒线）",
        evidence: lowW.map((w) => w.label + "仅余 " + (typeof w.dai === "number" ? w.dai.toFixed(2) : "—") + " DAI（" + w.address.slice(0, 6) + "…" + w.address.slice(-4) + "）").join("；") + "。",
        action: "请立即在上方「防抢 4 小号实时弹药与充值面板」一键复制地址并补足至建议水位，避免竞价时弹药不足漏抢。",
      });
    } else if (unkW.length) {
      items.push({
        level: "warn",
        title: "防抢小号实时余额未完整读取（" + unkW.length + " 个待刷新）",
        evidence: unkW.map((w) => w.label).join("、") + " 余额读取超时，暂无法确认 Gas 弹药是否充足。",
        action: "请点击页面右上角「刷新」重新核验 4 个防抢小号实时余额。",
      });
    }
  } else {
    items.push({
      level: "warn",
      title: "防抢 4 小号余额快照暂未获取",
      evidence: "本次请求未能拉取 4 个独立防抢小号的实时原生 DAI 余额。",
      action: "请点击页面右上角「刷新」复核 4 个小号弹药水位。",
    });
  }

  if (!items.length) {
    items.push({
      level: "ok",
      title: "抢回链路、金库水位与风控状态健康",
      evidence: (o && o.winCount > 0 ? "累计已成功抢回 " + o.winCount + " 笔、近 24 小时 0 漏抢" : "等待下一笔锁仓/收益解锁") + (lv && lv.dai !== null ? "，金库周转 " + lv.dai + " DAI、代付 Gas " + lv.sponsorDai + " DAI 充裕" : "") + "。",
      action: "保持守护进程常驻监控即可，无需人工介入。",
    });
  }

  const maxItems = items.slice(0, 6);
  const hasCrit = maxItems.some((x) => x.level === "critical");
  const hasWarn = maxItems.some((x) => x.level === "warn");
  return {
    health: hasCrit ? "critical" : (hasWarn ? "warn" : "ok"),
    headline: hasCrit ? "存在紧急止损项，建议立即处理" : (hasWarn ? "发现 " + maxItems.filter((x) => x.level !== "ok").length + " 项可优化点" : "当前运行健康，无明显短板"),
    items: maxItems,
    generatedAt: now,
  };
}

function parseAiJsonLoose(raw) {
  const s = String(raw || "").trim();
  const m = s.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch (e) { return null; }
}

async function runDeepAiDiagnosis(env, c, lv, outcome, ruleDiag, prices) {
  const tele = c.telemetry || null;
  const safeLogs = (tele && Array.isArray(tele.recentLogs) ? tele.recentLogs : []).slice(-10).map(scrubLogLine).filter(Boolean);
  const snap = {
    caseId: c.id,
    status: c.status,
    splitClientPct: Math.round((c.splitClientBps || 7000) / 100),
    serviceName: scrubLogLine(c.serviceName || ""),
    prices: prices ? { AILGNS: prices.AILGNS, LGNS: prices.LGNS, GLGNS: prices.GLGNS } : null,
    outcome: outcome ? {
      verdict: outcome.verdict,
      verdictLabel: outcome.verdictLabel,
      winCount: outcome.winCount,
      lossCount: outcome.lossCount,
      winRatePct: outcome.winRatePct,
      recentLoss24hCount: outcome.recentLoss24hCount,
      clientReceived: outcome.clientReceived,
      clientDaiVal: outcome.clientDaiVal,
      platformReceived: outcome.platformReceived,
      hackerTaken: outcome.hackerTaken,
      hackerDaiVal: outcome.hackerDaiVal,
      hacker24hTaken: outcome.hacker24hTaken,
      hacker24hDaiVal: outcome.hacker24hDaiVal,
      victimCodeKind: outcome.victimCode ? outcome.victimCode.kind : "",
      truncated: !!outcome.truncated,
      recentEvents: (outcome.recentEvents || []).slice(0, 6).map((ev) => ({
        at: ev.at ? new Date(ev.at).toISOString().slice(0, 19) : "",
        outcome: ev.outcome,
        tokens: ev.tokens,
        estDai: ev.estDai,
      })),
    } : null,
    vault: lv && !lv.error ? {
      dai: lv.dai,
      targetReserveDai: lv.targetReserveDai,
      ailgns: lv.ailgns,
      lgns: lv.lgns,
      glgns: lv.glgns,
      sponsorDai: lv.sponsorDai,
      twapReady: lv.twapReady,
      activatePaused: lv.activatePaused,
      otcPaused: lv.otcPaused,
      activeOrders: lv.activeOrders,
    } : null,
    telemetry: tele ? {
      serviceActive: tele.serviceActive,
      version: tele.version,
      nextNonce: tele.nextNonce,
      pendingCount: tele.pendingCount,
      fundedLocksCount: tele.fundedLocksCount,
      haltReason: scrubLogLine(tele.haltReason || ""),
      ageMinutes: tele.reportedAt ? Math.round((Date.now() - Number(tele.reportedAt)) / 60000) : null,
      recentLogs: safeLogs,
    } : null,
    ruleFindings: ((ruleDiag && ruleDiag.items) || []).map((x) => ({
      level: x.level,
      title: scrubLogLine(x.title || ""),
      evidence: scrubLogLine(x.evidence || ""),
      action: scrubLogLine(x.action || ""),
    })),
  };

  const snapJson = JSON.stringify(snap);
  if (hasSecretMaterial(snapJson)) {
    return { ok: false, error: "快照检测到疑似敏感文本，已安全拦截外发大模型" };
  }

  const sys =
    "你是 AiLGNS 首席链上安全与被盗资产 EIP-7702 抢回对抗架构师。" +
    "请严格基于给定实时链上战绩、V4 金库状态与守护日志，用简洁直接的简体中文输出严格 JSON（不要 markdown 代码块，不要多余解释）：\n" +
    '{"summary":"一句话实战总评（是否抢成功 + 最大短板，<=60字）","rootCauses":["根因1（<=70字）","根因2"],"optimizations":[{"priority":"P0","title":"优化项标题（<=18字）","detail":"具体可落地的脚本/参数/风控改法（<=90字）"}]}\n' +
    "要求：rootCauses 最多 3 条，optimizations 最多 3 条（按 P0/P1/P2 排序），严禁编造数据，严禁输出任何私钥或敏感信息。";
  const user = "请深度诊断以下抢回案件运行数据：\n" + snapJson;

  const providers = [];
  if (env.GEMINI_API_KEY) providers.push("gemini");
  if (env.ANTHROPIC_API_KEY) providers.push("claude");
  if (env.DEEPSEEK_API_KEY) providers.push("deepseek");
  if (!providers.length) return { ok: false, error: "云端未配置 AI 模型密钥（GEMINI / CLAUDE / DEEPSEEK）" };

  const errs = [];
  for (const eng of providers) {
    try {
      let text = "";
      let engineName = eng;
      if (eng === "gemini") {
        const model = env.GEMINI_MODEL || "gemini-4-carbon";
        engineName = "gemini:" + model;
        const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sys }] },
            contents: [{ role: "user", parts: [{ text: user }] }],
            generationConfig: { maxOutputTokens: 1200, temperature: 0.2 },
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (!r.ok) { errs.push("gemini:" + r.status); continue; }
        const j = await r.json();
        const c0 = (j.candidates || [])[0];
        text = ((c0 && c0.content && c0.content.parts) || []).map((p) => p.text || "").join("").trim();
      } else if (eng === "claude") {
        const model = env.CLAUDE_MODEL || "claude-sonnet-5-5";
        engineName = "claude:" + model;
        const r = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({ model, max_tokens: 1200, system: sys, messages: [{ role: "user", content: user }] }),
          signal: AbortSignal.timeout(25000),
        });
        if (!r.ok) { errs.push("claude:" + r.status); continue; }
        const j = await r.json();
        text = (j.content || []).map((x) => x.text || "").join("").trim();
      } else if (eng === "deepseek") {
        const model = env.DEEPSEEK_MODEL || "deepseek-flash";
        engineName = "deepseek:" + model;
        const r = await fetch("https://api.deepseek.com/chat/completions", {
          method: "POST",
          headers: { authorization: "Bearer " + env.DEEPSEEK_API_KEY, "content-type": "application/json" },
          body: JSON.stringify({
            model, max_tokens: 1200, temperature: 0.2, stream: false,
            thinking: { type: "disabled" },
            messages: [{ role: "system", content: sys }, { role: "user", content: user }],
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (!r.ok) { errs.push("deepseek:" + r.status); continue; }
        const j = await r.json();
        text = String((((j.choices || [])[0] || {}).message || {}).content || "").trim();
      }

      if (!text || hasSecretMaterial(text)) { errs.push(eng + ":invalid"); continue; }
      const parsed = parseAiJsonLoose(text);
      if (!parsed || typeof parsed !== "object" || !parsed.summary) { errs.push(eng + ":bad_json"); continue; }
      const summary = cleanText(parsed.summary, 140);
      const rootCauses = Array.isArray(parsed.rootCauses)
        ? parsed.rootCauses.slice(0, 3).map((x) => cleanText(x, 140)).filter((x) => x && !hasSecretMaterial(x))
        : [];
      const optimizations = Array.isArray(parsed.optimizations)
        ? parsed.optimizations.slice(0, 3).map((x) => {
            if (!x || typeof x !== "object") return null;
            const pr = /^(P0|P1|P2)$/i.test(String(x.priority || "")) ? String(x.priority).toUpperCase() : "P1";
            const title = cleanText(x.title || "", 40);
            const detail = cleanText(x.detail || "", 180);
            if (!title || hasSecretMaterial(title) || hasSecretMaterial(detail)) return null;
            return { priority: pr, title, detail };
          }).filter(Boolean)
        : [];
      if (!summary || (!rootCauses.length && !optimizations.length)) { errs.push(eng + ":empty_fields"); continue; }
      return {
        ok: true,
        aiDiag: {
          summary,
          rootCauses,
          optimizations,
          engine: engineName,
          generatedAt: Date.now(),
        },
      };
    } catch (e) {
      errs.push(eng + ":" + String((e && e.name) || e).slice(0, 40));
    }
  }
  return { ok: false, error: "AI 深度诊断暂不可用：" + (errs.join("; ") || "调用超时") };
}

export async function onRequestGet(ctx) {
  const db = ctx.env.CNH_DB || null;
  if (!db) return json({ error: "D1 数据库（CNH_DB）未绑定，已安全闭锁" }, 503);
  const key = ctx.request.headers.get("x-key") || "";
  if (!(await adminKeyOk(ctx.env, key))) return json({ error: "口令不对" }, 403);

  const u = new URL(ctx.request.url);
  const wantLive = u.searchParams.get("live") !== "0";
  let pricesFull = null;
  if (wantLive) {
    try { pricesFull = await readPrices(); } catch (e) { pricesFull = null; }
  }
  const prices = pricesFull ? { AILGNS: pricesFull.AILGNS, LGNS: pricesFull.LGNS, GLGNS: pricesFull.GLGNS } : null;

  const singleId = String(u.searchParams.get("caseId") || "").trim();
  if (singleId) {
    const c = await loadCaseById(db, singleId);
    if (!c) return json({ error: "未找到该案件" }, 404);
    const [liveVault, outcome, rescueWallets] = wantLive
      ? await Promise.all([
          isAddr(c.vault) ? readVaultV4(c.vault, c.sponsor, c.owner).catch(() => ({ error: "链上读取暂超时" })) : Promise.resolve(null),
          readCaseOutcome(c, pricesFull, 6).catch(() => ({ verdict: "unavailable", verdictLabel: "链上战绩暂未同步", fetchedAt: Date.now() })),
          readRescueGasWallets(2800).catch(() => null),
        ])
      : [null, null, null];
    const ruleDiag = wantLive ? buildRuleDiagnosis(c, liveVault, outcome, pricesFull, rescueWallets) : null;
    return json({ ok: true, item: { ...c, liveVault, outcome, ruleDiag }, rescueWallets, prices, ts: Date.now() });
  }

  const leadsOffset = Math.max(0, Math.floor(Number(u.searchParams.get("leadsOffset") || 0)));
  const leadsSort = u.searchParams.get("leadsSort") === "newest" ? "newest" : "est";
  const [cases, leadsPage] = await Promise.all([
    loadAllCases(db),
    loadLeads(db, { limit: 50, offset: leadsOffset, sort: leadsSort }).catch(() => ({
      items: [], totalAll: 0, totalPending: 0, pendingVictims: 0, hasMore: false, nextOffset: null, sort: leadsSort,
    })),
  ]);
  const vaultMap = {};
  const outcomeMap = {};
  const ruleDiagMap = {};
  let rescueWallets = null;
  if (wantLive) {
    // 列表模式最多并发扫描 2 个活跃案件（每代币最多 3 页，严控 Worker 子请求预算）；其余案件展开时由 ?caseId= 全量 6 页刷新
    const scanIds = new Set(
      cases
        .filter((c) => c.status !== "completed")
        .slice(0, 2)
        .map((c) => c.id)
    );
    const [rw] = await Promise.all([
      readRescueGasWallets(2800).catch(() => null),
      Promise.all(cases.map(async (c) => {
        const doOutcome = scanIds.has(c.id);
        const [lv, oc] = await Promise.all([
          isAddr(c.vault) ? readVaultV4(c.vault, c.sponsor, c.owner).catch(() => ({ error: "链上读取暂超时" })) : Promise.resolve(null),
          doOutcome
            ? readCaseOutcome(c, pricesFull, 3).catch(() => ({ verdict: "unavailable", verdictLabel: "链上战绩暂未同步", fetchedAt: Date.now() }))
            : Promise.resolve(null),
        ]);
        vaultMap[c.id] = lv;
        outcomeMap[c.id] = oc;
      })),
    ]);
    rescueWallets = rw;
    for (const c of cases) {
      ruleDiagMap[c.id] = buildRuleDiagnosis(c, vaultMap[c.id] || null, outcomeMap[c.id] || null, pricesFull, rescueWallets);
    }
  }

  return json({
    ok: true,
    owner: OWNER_DEFAULT,
    rescueWallets,
    leads: leadsPage.items,
    leadsPage,
    cases: cases.map((c) => ({
      ...c,
      liveVault: vaultMap[c.id] || null,
      outcome: outcomeMap[c.id] || null,
      ruleDiag: ruleDiagMap[c.id] || null,
    })),
    prices,
    ts: Date.now(),
  });
}

export async function onRequestPost(ctx) {
  const db = ctx.env.CNH_DB || null;
  const kv = ctx.env.TEAM_KV || null;
  if (!db) return json({ error: "D1 数据库（CNH_DB）未绑定，已安全闭锁" }, 503);
  let b = null;
  try { b = await ctx.request.json(); } catch (e) { return json({ error: "JSON 格式不对" }, 400); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return json({ error: "请求体须为 JSON 对象" }, 400);
  const key = ctx.request.headers.get("x-key") || "";
  const act = String(b.action || "").trim();

  if (act === "telemetry") {
    if (!(await teleKeyOk(ctx.env, key))) return json({ error: "口令不对" }, 403);
    await ensureSchema(db);
    const caseId = String(b.caseId || "").trim();
    if (!caseId) return json({ error: "缺少案件编号" }, 400);
    if (hasSecretMaterial(b.haltReason) || hasSecretMaterial(b.version)) {
      return json({ error: "检测到疑似敏感密钥文本，已拒绝写入" }, 400);
    }
    const logs = Array.isArray(b.recentLogs)
      ? b.recentLogs.slice(-20).map(scrubLogLine).filter(Boolean)
      : [];
    const lastTxRaw = String(b.lastTx || "").trim();
    const lastTx = /^0x[0-9a-fA-F]{64}$/.test(lastTxRaw) ? low(lastTxRaw) : "";
    const snap = {
      caseId,
      serviceActive: !!b.serviceActive,
      version: cleanText(b.version || "", 32),
      nextNonce: Number.isFinite(Number(b.nextNonce)) ? Math.max(0, Math.floor(Number(b.nextNonce))) : null,
      pendingCount: Number.isFinite(Number(b.pendingCount)) ? Math.max(0, Math.floor(Number(b.pendingCount))) : 0,
      fundedLocksCount: Number.isFinite(Number(b.fundedLocksCount)) ? Math.max(0, Math.floor(Number(b.fundedLocksCount))) : 0,
      haltReason: cleanText(b.haltReason || "", 160),
      lastTx,
      recentLogs: logs,
      reportedAt: Date.now(),
    };
    const upd = await db.prepare("UPDATE rescue_cases SET telemetry_json = ? WHERE id = ?")
      .bind(JSON.stringify(snap), caseId).run();
    if (!upd || !upd.meta || upd.meta.changes !== 1) return json({ error: "未知案件编号" }, 404);
    return json({ ok: true, caseId, reportedAt: snap.reportedAt });
  }

  if (!(await adminKeyOk(ctx.env, key))) return json({ error: "口令不对" }, 403);
  await ensureSchema(db);

  if (act === "ai_diagnose") {
    const caseId = String(b.caseId || "").trim();
    if (!caseId || !/^[A-Za-z0-9_-]{1,48}$/.test(caseId)) return json({ error: "案件编号格式不对" }, 400);
    const c = await loadCaseById(db, caseId);
    if (!c) return json({ error: "未找到该抢回案件" }, 404);
    const sourceVersion = Number(c.version) || 1;
    if (b.expectedVersion !== undefined && Number(b.expectedVersion) !== sourceVersion) {
      return json({
        ok: false,
        stale: true,
        error: "案件版本已变更（当前 v" + sourceVersion + "），请刷新后再诊断",
        caseVersion: sourceVersion,
        aiDiag: c.aiDiag || null,
      }, 409);
    }
    // 原子领取单调递增诊断序号，防止并发慢请求回写覆盖新快照结果
    const seqRow = await db.prepare(
      "UPDATE rescue_cases SET ai_diag_req_seq = COALESCE(ai_diag_req_seq, 0) + 1 WHERE id = ? AND version = ? RETURNING ai_diag_req_seq"
    ).bind(caseId, sourceVersion).first();
    if (!seqRow || !Number.isFinite(Number(seqRow.ai_diag_req_seq))) {
      const latest = await loadCaseById(db, caseId);
      return json({
        ok: false,
        stale: true,
        error: "案件已被并发修改，请刷新后重试",
        caseVersion: latest ? latest.version : sourceVersion,
        aiDiag: latest ? latest.aiDiag : null,
      }, 409);
    }
    const reqSeq = Number(seqRow.ai_diag_req_seq);
    const snapshotAt = Date.now();
    let pricesFull = null;
    try { pricesFull = await readPrices(); } catch (e) { pricesFull = null; }
    const [liveVault, outcome, rescueWallets] = await Promise.all([
      isAddr(c.vault) ? readVaultV4(c.vault, c.sponsor, c.owner).catch(() => ({ error: "链上读取暂超时" })) : Promise.resolve(null),
      readCaseOutcome(c, pricesFull).catch(() => ({ verdict: "unavailable", verdictLabel: "链上战绩暂未同步", fetchedAt: Date.now() })),
      readRescueGasWallets(2800).catch(() => null),
    ]);
    const ruleDiag = buildRuleDiagnosis(c, liveVault, outcome, pricesFull, rescueWallets);
    const aiRes = await runDeepAiDiagnosis(ctx.env, c, liveVault, outcome, ruleDiag, pricesFull);
    if (!aiRes.ok) return json({ error: aiRes.error, outcome, ruleDiag, rescueWallets, caseVersion: sourceVersion }, 502);
    const stampedDiag = {
      ...aiRes.aiDiag,
      sourceVersion,
      reqSeq,
      snapshotAt,
    };
    // 带版本 + 序号的原子 CAS 落库：只允许同版本且更新序号的结果写入，彻底杜绝旧快照覆盖
    const upd = await db.prepare(
      "UPDATE rescue_cases SET ai_diag_json = ?, ai_diag_ver = ?, ai_diag_seq = ? " +
      "WHERE id = ? AND version = ? AND (COALESCE(ai_diag_ver, 0) < ? OR (COALESCE(ai_diag_ver, 0) = ? AND COALESCE(ai_diag_seq, 0) < ?))"
    ).bind(JSON.stringify(stampedDiag), sourceVersion, reqSeq, caseId, sourceVersion, sourceVersion, sourceVersion, reqSeq).run();
    if (!upd || !upd.meta || upd.meta.changes !== 1) {
      const latest = await loadCaseById(db, caseId);
      return json({
        ok: false,
        stale: true,
        error: "案件已有更新的诊断或版本变更，本次旧快照结果已自动丢弃",
        caseVersion: latest ? latest.version : sourceVersion,
        aiDiag: latest ? latest.aiDiag : null,
      }, 409);
    }
    return json({ ok: true, caseId, caseVersion: sourceVersion, aiDiag: stampedDiag, outcome, ruleDiag, liveVault, rescueWallets });
  }

  if (act === "diagnose") {
    const victim = low(b.victim);
    if (!isAddr(victim)) return json({ error: "请输入合法的非零 42 位 0x 受害钱包地址" }, 400);
    const client = b.client ? low(b.client) : "";
    if (client && !isAddr(client)) return json({ error: "安全收款地址格式不对（须为非零 42 位 0x 地址）" }, 400);
    try {
      const cases = await loadAllCases(db);
      const diag = await diagnoseAddress(kv, victim, client, cases);
      return json({ ok: true, diag });
    } catch (e) {
      return json({ error: "链上诊断失败，请稍后重试：" + String((e && e.message) || e).slice(0, 120) }, 502);
    }
  }

  if (act === "create_case") {
    const victim = low(b.victim);
    if (!isAddr(victim)) return json({ error: "受害地址格式不对" }, 400);
    for (const field of [b.label, b.note, b.ticketId, b.safeTicketId, b.serviceName]) {
      if (hasSecretMaterial(field)) return json({ error: "禁止在任何字段中提交私钥、助记词或密钥内容！" }, 400);
    }
    const reqIdRaw = String(b.clientReqId || "").trim().slice(0, 48);
    const reqId = (reqIdRaw && /^[A-Za-z0-9_-]{8,48}$/.test(reqIdRaw)) ? reqIdRaw : null;
    if (reqId) {
      const prevRow = await db.prepare(
        "SELECT id, victim, active_victim, version, status, data_json, telemetry_json, ai_diag_json, created_at, updated_at FROM rescue_cases WHERE client_req_id = ?"
      ).bind(reqId).first();
      const prevCase = rowToCase(prevRow);
      if (prevCase) {
        if (low(prevCase.victim) !== victim || low(prevCase.client) !== low(b.client)) {
          return json({ error: "幂等请求号已关联其他案件参数，禁止复用" }, 409);
        }
        return json({ ok: true, item: prevCase, dedup: true });
      }
    }
    if (b.vault && !PINNED_V4_VAULTS.has(low(b.vault))) {
      return json({ error: "金库地址不在已审计 V4 白名单中" }, 400);
    }
    if (b.executor && !PINNED_EXECUTORS.has(low(b.executor))) {
      return json({ error: "执行器地址不在已审计 V4 白名单中" }, 400);
    }
    let dynamicBl;
    try { dynamicBl = await loadDynamicBlacklist(kv, true); } catch (e) { return json({ error: String((e && e.message) || e) }, 503); }
    const cCheck = await validateSafeClient(b.client, victim, dynamicBl);
    if (!cCheck.ok) return json({ error: cCheck.error }, 400);

    const splitClientBps = Math.min(9500, Math.max(5000, Math.round(Number(b.splitClientBps) || 7000)));
    const status = (b.status === "deployed" || b.status === "pending_audit") ? b.status : "pending_audit";
    const vaultNorm = isAddr(b.vault) ? low(b.vault) : "";
    const activeVictim = victim;
    const vaultCol = vaultNorm || null;
    const now = Date.now();

    for (let attempt = 0; attempt < 2; attempt++) {
      const id = genCaseId();
      const rec = {
        id,
        version: 1,
        label: cleanText(b.label || (victim.slice(0, 6) + "…" + victim.slice(-4) + " 抢回案件"), 60),
        status,
        victim,
        client: cCheck.addr,
        vault: vaultNorm,
        executor: isAddr(b.executor) ? low(b.executor) : "",
        sponsor: isAddr(b.sponsor) ? low(b.sponsor) : "",
        owner: isAddr(b.owner) ? low(b.owner) : OWNER_DEFAULT,
        splitClientBps,
        splitFeeBps: 10000 - splitClientBps,
        ticketId: cleanText(b.ticketId || "", 20),
        safeTicketId: cleanText(b.safeTicketId || "", 20),
        serviceName: cleanText(b.serviceName || "", 60),
        note: cleanText(b.note || "", 400),
        estTotalDai: (b.estTotalDai !== null && b.estTotalDai !== undefined && Number.isFinite(Number(b.estTotalDai)))
          ? Math.max(0, Math.round(Number(b.estTotalDai) * 100) / 100) : null,
        auditTrail: [{ at: now, field: "created", from: "", to: status }],
        createdAt: now,
        updatedAt: now,
      };
      try {
        await ensureLeadsSchema(db);
        // 同一数据库事务原子完成正式建档与归档该受害地址的全部待审线索，杜绝跨表状态分裂
        await db.batch([
          db.prepare(
            "INSERT INTO rescue_cases " +
            "(id, victim, active_victim, vault_addr, client_req_id, version, status, data_json, telemetry_json, created_at, updated_at) " +
            "VALUES (?, ?, ?, ?, ?, 1, ?, ?, NULL, ?, ?)"
          ).bind(id, victim, activeVictim, vaultCol, reqId, status, JSON.stringify(rec), now, now),
          db.prepare(
            "UPDATE rescue_leads_v2 SET status = 'converted', active_victim = NULL, reviewed_at = ?, updated_at = ? WHERE active_victim = ?"
          ).bind(now, now, victim),
        ]);
        if (kv) { try { await kv.delete("rck:pubstats:v2"); } catch (e) {} }
        return json({ ok: true, item: { ...rec, telemetry: null, aiDiag: null } });
      } catch (e) {
        const msg = String((e && e.message) || e);
        if (/UNIQUE/i.test(msg)) {
          if (reqId) {
            const dupReq = await db.prepare(
              "SELECT id, victim, active_victim, version, status, data_json, telemetry_json, ai_diag_json, created_at, updated_at FROM rescue_cases WHERE client_req_id = ?"
            ).bind(reqId).first();
            const dupCase = rowToCase(dupReq);
            if (dupCase) {
              if (low(dupCase.victim) !== victim || low(dupCase.client) !== cCheck.addr) {
                return json({ error: "幂等请求号已关联其他案件参数，禁止复用" }, 409);
              }
              return json({ ok: true, item: dupCase, dedup: true });
            }
          }
          const dupAct = await db.prepare("SELECT id FROM rescue_cases WHERE active_victim = ?").bind(activeVictim).first();
          if (dupAct && dupAct.id) {
            return json({ error: "该受害地址已有进行中的抢回案件（" + dupAct.id + "），请直接在列表中更新" }, 409);
          }
          if (vaultCol) {
            const dupVault = await db.prepare("SELECT id FROM rescue_cases WHERE vault_addr = ?").bind(vaultCol).first();
            if (dupVault && dupVault.id) {
              return json({ error: "该 V4 金库已永久独占绑定至案件 " + dupVault.id + "，禁止多案共用或转绑！" }, 409);
            }
          }
          continue;
        }
        throw e;
      }
    }
    return json({ error: "建档冲突，请重试" }, 409);
  }

  if (act === "update_case") {
    const id = String(b.id || "").trim();
    const cur0 = await loadCaseById(db, id);
    if (!cur0) return json({ error: "未找到该抢回案件" }, 404);
    const curVer = Number(cur0.version) || 1;
    if (b.expectedVersion === undefined || !Number.isInteger(Number(b.expectedVersion))) {
      return json({ error: "缺少必填乐观锁版本号 expectedVersion，请刷新页面后重试" }, 400);
    }
    if (Number(b.expectedVersion) !== curVer) {
      return json({ error: "案件版本已变更（当前 v" + curVer + "），请刷新后再提交", conflict: 1, currentVersion: curVer }, 409);
    }
    for (const field of [b.label, b.note, b.ticketId]) {
      if (hasSecretMaterial(field)) return json({ error: "禁止在任何字段中提交私钥、助记词或密钥内容！" }, 400);
    }

    const cur = { ...cur0, version: curVer, auditTrail: Array.isArray(cur0.auditTrail) ? cur0.auditTrail.slice(-19) : [] };
    delete cur.telemetry;
    delete cur.aiDiag;
    const now = Date.now();
    const touchingAddr = b.vault !== undefined || b.executor !== undefined || b.sponsor !== undefined || b.client !== undefined;
    if (touchingAddr && (cur.status === "running" || b.status === "running")) {
      return json({ error: "运行中或切往运行中时，禁止同时修改金库/执行器/代付/收款地址，请先暂停再分步修改！" }, 400);
    }

    if (b.status !== undefined) {
      if (!VALID_STATUSES.has(b.status)) return json({ error: "非法案件状态" }, 400);
      if (b.status !== cur.status) cur.auditTrail.push({ at: now, field: "status", from: cur.status, to: b.status });
      cur.status = b.status;
    }
    if (b.label !== undefined) cur.label = cleanText(b.label, 60) || cur.label;
    if (b.note !== undefined) cur.note = cleanText(b.note, 400);
    if (b.ticketId !== undefined) cur.ticketId = cleanText(b.ticketId, 20);
    if (b.vault !== undefined) {
      const nv = b.vault ? low(b.vault) : "";
      if (cur.vault && nv !== cur.vault) return json({ error: "V4 金库链上与受害执行器永久 1:1 绑定，已绑定后禁止解绑或换绑" }, 400);
      if (nv && !PINNED_V4_VAULTS.has(nv)) return json({ error: "金库地址不在已审计 V4 白名单中" }, 400);
      if (nv !== cur.vault) cur.auditTrail.push({ at: now, field: "vault", from: cur.vault, to: nv });
      cur.vault = nv;
    }
    if (b.executor !== undefined) {
      if (b.executor && !PINNED_EXECUTORS.has(low(b.executor))) return json({ error: "执行合约地址不在已审计白名单中" }, 400);
      const ne = b.executor ? low(b.executor) : "";
      if (ne !== cur.executor) cur.auditTrail.push({ at: now, field: "executor", from: cur.executor, to: ne });
      cur.executor = ne;
    }
    if (b.sponsor !== undefined) {
      if (b.sponsor && !isAddr(b.sponsor)) return json({ error: "代付地址格式不对" }, 400);
      const ns = b.sponsor ? low(b.sponsor) : "";
      if (ns !== cur.sponsor) cur.auditTrail.push({ at: now, field: "sponsor", from: cur.sponsor, to: ns });
      cur.sponsor = ns;
    }
    if (b.client !== undefined) {
      let dynamicBl;
      try { dynamicBl = await loadDynamicBlacklist(kv, true); } catch (e) { return json({ error: String((e && e.message) || e) }, 503); }
      const cCheck = await validateSafeClient(b.client, cur.victim, dynamicBl);
      if (!cCheck.ok) return json({ error: cCheck.error }, 400);
      if (cCheck.addr !== cur.client) cur.auditTrail.push({ at: now, field: "client", from: cur.client, to: cCheck.addr });
      cur.client = cCheck.addr;
    }

    const nextVer = curVer + 1;
    const nextActiveVictim = cur.status === "completed" ? null : low(cur.victim);
    const nextVaultCol = isAddr(cur.vault) ? low(cur.vault) : null;
    cur.version = nextVer;
    cur.updatedAt = now;
    try {
      // 案件版本递增（地址/状态变更）时同步清空旧版 AI 诊断缓存，杜绝旧上下文分析残留至新版本
      const upd = await db.prepare(
        "UPDATE rescue_cases SET status = ?, active_victim = ?, vault_addr = ?, version = version + 1, data_json = ?, ai_diag_json = NULL, ai_diag_ver = 0, ai_diag_seq = 0, updated_at = ? " +
        "WHERE id = ? AND version = ?"
      ).bind(cur.status, nextActiveVictim, nextVaultCol, JSON.stringify(cur), now, id, curVer).run();
      if (!upd || !upd.meta || upd.meta.changes !== 1) {
        return json({ error: "案件已被并发修改，请刷新后再提交", conflict: 1 }, 409);
      }
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/UNIQUE/i.test(msg)) {
        if (nextVaultCol) {
          const dv = await db.prepare("SELECT id FROM rescue_cases WHERE vault_addr = ?").bind(nextVaultCol).first();
          if (dv && dv.id && dv.id !== id) {
            return json({ error: "该 V4 金库已永久独占绑定至案件 " + dv.id + "，禁止多案共用或转绑！" }, 409);
          }
        }
        return json({ error: "该受害地址已有其他进行中的案件，禁止重开已结案记录" }, 409);
      }
      throw e;
    }
    return json({ ok: true, item: { ...cur, telemetry: cur0.telemetry || null, aiDiag: null } });
  }

  if (act === "update_lead") {
    const leadId = String(b.leadId || "").trim();
    const st = String(b.status || "").trim();
    if (!leadId || !["reviewed", "rejected", "converted"].includes(st)) {
      return json({ error: "申请单号或目标状态无效" }, 400);
    }
    await ensureLeadsSchema(db);
    const now = Date.now();
    const clearActive = st === "rejected" || st === "converted";
    const upd = clearActive
      ? await db.prepare(
          "UPDATE rescue_leads_v2 SET status = ?, active_victim = NULL, reviewed_at = ?, updated_at = ? WHERE id = ?"
        ).bind(st, now, now, leadId).run()
      : await db.prepare(
          "UPDATE rescue_leads_v2 SET status = ?, reviewed_at = ?, updated_at = ? WHERE id = ?"
        ).bind(st, now, now, leadId).run();
    if (!upd || !upd.meta || upd.meta.changes !== 1) {
      return json({ error: "未找到该待审申请记录" }, 404);
    }
    if (kv) { try { await kv.delete("rck:pubstats:v2"); } catch (e) {} }
    return json({ ok: true, leadId, status: st });
  }

  return json({ error: "未知 action" }, 400);
}
