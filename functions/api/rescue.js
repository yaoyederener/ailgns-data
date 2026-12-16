// 🛡️ 被盗资产抢回后台 API（严格请求头 x-key 恒定时间鉴权；D1 SQLite 强一致原子存储；绝不接收/存储私钥或助记词；所有链上控制均由老板钱包在前端亲自弹窗签名）
//   GET  /api/rescue[?live=1|&caseId=RSQ-...]      → 案件列表 / 单案实时 V4 金库链上状态 + 服务器脱敏心跳
//   POST { action: "diagnose", victim, client? }   → 一键深度链上诊断（7702 委托 / 黑名单 / 涡轮锁仓 / 待激活 / Origin / 现货 / 估值）
//   POST { action: "create_case", ... }            → D1 原子建档（UNIQUE(active_victim) 防双开 + UNIQUE(client_req_id) 原子幂等 + 纯 EOA 强校验 + 防秘密泄露）
//   POST { action: "update_case", id, ... }        → D1 原子 CAS 更新（WHERE id=? AND version=? 防并发覆盖 + 运行中禁改关键地址 + 审计轨迹）
//   POST { action: "telemetry", caseId, ... }      → 服务器只读心跳上报（优先独立低权 RESCUE_TELE_KEY，仅更新独立 telemetry_json 列，与版本锁零冲突）
import { batch } from "../../lib/teamlib.js";
import { FLAGGED, STOLEN_VICTIMS, MALICIOUS_7702, SAFE_7702, getRefundBlockInfo } from "../../lib/flagged.js";

const BL_KEY = "lpmatch:blacklist";

const OWNER_DEFAULT = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const PINNED_EXECUTORS = new Set(["0xb987525b8940c171d0694ca1f6f670227decd2d0"]);
const PINNED_V4_VAULTS = new Set(["0xd7012593add930e395e61cc40b21c0e3496b045c"]);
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
const HELIX = {
  TURBINE: "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad",
  H_VAULT: "0x3deea5f638ca0dfb03a0873cf4c0b90ba50e1aa2",
  A_360:   "0x88ea98af226cd4402a3873400308a4d78784ece6",
  B_600:   "0x04ed22c6d1d020a9b5e032e93d79ab28293ef72f",
  F_ACT:   "0x1e5feec473f7f445fc7f5feec0beabb2270b0b4e",
};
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

const SEED_RSQ001 = {
  id: "RSQ-001",
  version: 1,
  label: "0x4Ee1…7e01 永动抢回（V4 实战）",
  status: "running",
  victim: "0x4ee1881324250dfbbe33290ea124c49ca3a97e01",
  client: "0x4cbb7f558ba77c7774fc639ce6ad9ae56cdcb05c",
  vault: "0xd7012593add930e395e61cc40b21c0e3496b045c",
  executor: "0xb987525b8940c171d0694ca1f6f670227decd2d0",
  sponsor: "0x69978061ceb9af8627ad8b7600c251eb6b77da50",
  owner: OWNER_DEFAULT,
  splitClientBps: 7000,
  splitFeeBps: 3000,
  ticketId: "758",
  safeTicketId: "770",
  serviceName: "anubis-rescue-4ee1.service",
  note: "AutoLoopVaultV4 + Rescue4ee1SplitV4 70/30 永动抢回，TWAP 3/3 已就绪，自动 OTC 变现 + 涡轮自循环 + 超额利润归集。",
  auditTrail: [],
  createdAt: 1797370000000,
  updatedAt: 1797383000000,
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
  const f = Number(v) / Math.pow(10, dec);
  if (!Number.isFinite(f)) return null;
  const m = Math.pow(10, dp);
  return Math.round(f * m) / m;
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
  return {
    ...data,
    id: row.id,
    status: row.status,
    version: Number(row.version) || 1,
    createdAt: Number(row.created_at) || Number(data.createdAt) || 0,
    updatedAt: Number(row.updated_at) || Number(data.updatedAt) || 0,
    telemetry: tele,
  };
}

async function loadCaseById(db, id) {
  await ensureSchema(db);
  const row = await db.prepare(
    "SELECT id, victim, active_victim, version, status, data_json, telemetry_json, created_at, updated_at FROM rescue_cases WHERE id = ?"
  ).bind(id).first();
  return rowToCase(row);
}

async function loadAllCases(db) {
  await ensureSchema(db);
  const res = await db.prepare(
    "SELECT id, victim, active_victim, version, status, data_json, telemetry_json, created_at, updated_at FROM rescue_cases " +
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
    { method: "eth_call", params: [{ to: TOK.DAI.addr, data: SEL.BAL + padAddr(sp || ow) }, "latest"] },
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
    if (PINNED_EXECUTORS.has(del)) return { kind: "RESCUE_V4_7702", delegate: del, label: "🛡️ 已挂载本站 V4 抢回委托合约", risk: "ok" };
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

export async function onRequestGet(ctx) {
  const db = ctx.env.CNH_DB || null;
  if (!db) return json({ error: "D1 数据库（CNH_DB）未绑定，已安全闭锁" }, 503);
  const key = ctx.request.headers.get("x-key") || "";
  if (!(await adminKeyOk(ctx.env, key))) return json({ error: "口令不对" }, 403);

  const u = new URL(ctx.request.url);
  const singleId = String(u.searchParams.get("caseId") || "").trim();
  if (singleId) {
    const c = await loadCaseById(db, singleId);
    if (!c) return json({ error: "未找到该案件" }, 404);
    const liveVault = (u.searchParams.get("live") !== "0" && isAddr(c.vault))
      ? await readVaultV4(c.vault, c.sponsor, c.owner).catch(() => ({ error: "链上读取暂超时" }))
      : null;
    return json({ ok: true, item: { ...c, liveVault }, ts: Date.now() });
  }

  const cases = await loadAllCases(db);
  const vaultMap = {};
  if (u.searchParams.get("live") !== "0") {
    const withVault = cases.filter((c) => isAddr(c.vault));
    await Promise.all(withVault.map(async (c) => {
      try {
        vaultMap[c.id] = await readVaultV4(c.vault, c.sponsor, c.owner);
      } catch (e) {
        vaultMap[c.id] = { error: "链上读取暂超时" };
      }
    }));
  }

  let prices = null;
  try {
    const pr = await readPrices();
    prices = { AILGNS: pr.AILGNS, LGNS: pr.LGNS, GLGNS: pr.GLGNS };
  } catch (e) { /* optional */ }

  return json({
    ok: true,
    owner: OWNER_DEFAULT,
    cases: cases.map((c) => ({
      ...c,
      liveVault: vaultMap[c.id] || null,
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
        "SELECT id, victim, active_victim, version, status, data_json, telemetry_json, created_at, updated_at FROM rescue_cases WHERE client_req_id = ?"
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
        await db.prepare(
          "INSERT INTO rescue_cases " +
          "(id, victim, active_victim, vault_addr, client_req_id, version, status, data_json, telemetry_json, created_at, updated_at) " +
          "VALUES (?, ?, ?, ?, ?, 1, ?, ?, NULL, ?, ?)"
        ).bind(id, victim, activeVictim, vaultCol, reqId, status, JSON.stringify(rec), now, now).run();
        return json({ ok: true, item: { ...rec, telemetry: null } });
      } catch (e) {
        const msg = String((e && e.message) || e);
        if (/UNIQUE/i.test(msg)) {
          if (reqId) {
            const dupReq = await db.prepare(
              "SELECT id, victim, active_victim, version, status, data_json, telemetry_json, created_at, updated_at FROM rescue_cases WHERE client_req_id = ?"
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
      const upd = await db.prepare(
        "UPDATE rescue_cases SET status = ?, active_victim = ?, vault_addr = ?, version = version + 1, data_json = ?, updated_at = ? " +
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
    return json({ ok: true, item: { ...cur, telemetry: cur0.telemetry || null } });
  }

  return json({ error: "未知 action" }, 400);
}
