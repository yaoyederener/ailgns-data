// 💸 独立结算与高频互转账户簿纯逻辑模块（仅站长后台 /api/settle 使用）
import { ADDRESSES, TOKENS } from "./addresses.js";
import { ALLOC, TRANSIT } from "./partner.js";
import { FLAGGED, STOLEN_VICTIMS } from "./flagged.js";
import { isDummyAddress, randomHex } from "./sec.js";

export const SETTLE_OWNER_SRC = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
export const SETTLE_TRANSIT = TRANSIT;
export const SETTLE_MAX_ACCOUNTS = 100;
export const SETTLE_MAX_TXLOG = 100;
export const SETTLE_GROUPS = Object.freeze(["settlement", "own", "pool", "custom"]);
export const SETTLE_TOKENS = Object.freeze(["AiLGNS", "DAI", "LGNS", "gLGNS", "USDT"]);
export const SETTLE_TOKEN_META = Object.freeze({
  AiLGNS: Object.freeze({ sym: "AiLGNS", addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", dec: 18 }),
  DAI: Object.freeze({ sym: "DAI", addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", dec: 18 }),
  LGNS: Object.freeze({ sym: "LGNS", addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", dec: 9 }),
  gLGNS: Object.freeze({ sym: "gLGNS", addr: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", dec: 18 }),
  USDT: Object.freeze({ sym: "USDT", addr: "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127", dec: 6 }),
});

const MAX_UINT256 = (1n << 256n) - 1n;
const MAX_USD_EST = 1e15;
const GROUP_SET = new Set(SETTLE_GROUPS);
const TOKEN_SET = new Set(SETTLE_TOKENS);
const ANUBIS_CORE_TOKS = (TOKENS && Array.isArray(TOKENS.anubis) ? TOKENS.anubis : []).map((x) => String(x[1] || "").toLowerCase());
export const TOKEN_CONTRACT_ADDRS = new Set(
  ANUBIS_CORE_TOKS.concat([
    "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c",
    "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e",
    "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127",
  ]).filter(Boolean)
);

const lc = (s) => String(s == null ? "" : s).trim().toLowerCase();
const IS_ADDR = (s) => /^0x[0-9a-f]{40}$/.test(lc(s));
const IS_TX_HASH = (s) => /^0x[0-9a-f]{64}$/.test(lc(s));
const pow10Big = (n) => { let r = 1n; for (let i = 0; i < n; i++) r *= 10n; return r; };

export function parseDecimalUnitsStrict(raw, dec) {
  const d = Number(dec);
  if (!Number.isInteger(d) || d < 0 || d > 36) return { ok: false, error: "币种精度配置无效" };
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return { ok: false, error: "请输入有效正数金额" };
  if (s.includes(",")) return { ok: false, error: "金额请勿包含逗号，请直接输入纯数字与小数点" };
  if (!/^\d{1,36}(?:\.\d+)?$/.test(s)) return { ok: false, error: "请输入有效正数金额（仅支持纯数字与小数点）" };
  const [intRaw = "0", fracRaw = ""] = s.split(".");
  if (fracRaw.length > d) return { ok: false, error: "小数位超过该币种精度上限（最多 " + d + " 位小数）" };
  const intNorm = intRaw.replace(/^0+(?=\d)/, "") || "0";
  const fracTrim = fracRaw.replace(/0+$/, "");
  const clean = fracTrim ? (intNorm + "." + fracTrim) : intNorm;
  const val = BigInt(intNorm) * pow10Big(d) + BigInt((fracRaw + "0".repeat(d - fracRaw.length)) || "0");
  if (val <= 0n) return { ok: false, error: "金额必须大于 0" };
  if (val > MAX_UINT256) return { ok: false, error: "金额超出链上 uint256 上限" };
  return { ok: true, value: val, clean };
}

export function sanitizeText(raw, maxLen) {
  const s = String(raw == null ? "" : raw).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
  return maxLen > 0 ? s.slice(0, maxLen) : s;
}

export function isBlockedSettleAddr(addr, dynamicBlacklist) {
  const a = lc(addr);
  if (!IS_ADDR(a)) return { blocked: true, reason: "钱包地址格式无效（须为 0x 开头的 42 位地址）" };
  if (isDummyAddress(a)) return { blocked: true, reason: "禁止添加黑洞、全零或占位测试地址" };
  if (TOKEN_CONTRACT_ADDRS.has(a)) return { blocked: true, reason: "这是代币合约地址，向其转账会永久锁死资产，已拦截" };
  if (FLAGGED[a]) return { blocked: true, reason: "该地址在全站高危黑名单中，严禁添加到结算账户簿" };
  if (STOLEN_VICTIMS[a]) return { blocked: true, reason: "该地址为已报失被盗钱包，严禁添加到结算账户簿" };
  if (dynamicBlacklist && typeof dynamicBlacklist === "object" && dynamicBlacklist[a]) {
    return { blocked: true, reason: "该地址在动态防盗黑名单中，严禁添加到结算账户簿" };
  }
  return { blocked: false, reason: "" };
}

const findOfficialAddr = (matchFn, fallback) => {
  const hit = (ADDRESSES || []).find((d) => d && d.c === "anubis" && d.k === "wallet" && matchFn(d));
  return hit ? lc(hit.a) : lc(fallback || "");
};

export function defaultSettleAccounts(nowMs) {
  const ts = Number(nowMs) || Date.now();
  const out = [];
  const seen = new Set();
  const push = (id, name, addr, group, defaultTok, ratioBps, pinned, note) => {
    const a = lc(addr);
    if (!IS_ADDR(a) || seen.has(a)) return;
    seen.add(a);
    const bps = Math.max(0, Math.min(10000, Math.round(Number(ratioBps) || 0)));
    out.push({
      id, name: sanitizeText(name, 40), addr: a,
      group: GROUP_SET.has(group) ? group : "custom",
      defaultTok: TOKEN_SET.has(defaultTok) ? defaultTok : "AiLGNS",
      ratioBps: bps, ratio: bps / 100, pinned: !!pinned,
      note: sanitizeText(note, 80), createdAt: ts, updatedAt: ts,
    });
  };
  push("seed_src", "谷歌主收款钱包", SETTLE_OWNER_SRC, "own", "DAI", 0, true, "全站主收款与资金总库");
  push("seed_transit", "分账中转钱包", SETTLE_TRANSIT, "settlement", "AiLGNS", 0, true, "AiLGNS 分账中转专用");
  (ALLOC || []).forEach((x, idx) => {
    push("seed_alloc_" + idx, sanitizeText(x.n || ("分账成员 " + (idx + 1)), 40), x.a, "settlement", "AiLGNS", Math.round(Number(x.p || 0) * 100), true, "默认运营分账接收钱包");
  });
  const seeds = [
    ["seed_lp", "LP 拼车官方专户", (d) => /撮合 LP 专户/.test(String(d.n || "")), "own", "AiLGNS", true, "三币拼车撮合与结息专户"],
    ["seed_mm", "官方做市机器人", (d) => /官方做市机器人钱包/.test(String(d.n || "")), "pool", "DAI", false, "OTC 挂单与做市周转"],
    ["seed_lucky", "幸运随机空投池", (d) => /幸运随机空投统一奖池/.test(String(d.n || "")), "pool", "DAI", false, "全站统一随机空投奖池"],
    ["seed_daily", "每日预言家奖池", (d) => String(d.n || "") === "预言家奖池", "pool", "DAI", false, "每日预言家大奖池"],
    ["seed_fast", "极速预言家资金池", (d) => String(d.n || "") === "极速预言家资金池" || String(d.n || "") === "极速预言家奖池", "pool", "DAI", false, "极速预言家资金池"],
    ["seed_cover", "互助保障池", (d) => String(d.n || "") === "互助保障池", "pool", "DAI", false, "独立互助保障金库"],
  ];
  for (const [id, name, fn, grp, tok, pin, note] of seeds) {
    const a = findOfficialAddr(fn);
    if (a) push(id, name, a, grp, tok, 0, pin, note);
  }
  return out;
}

export function createInitialBook(nowMs) {
  const ts = Number(nowMs) || Date.now();
  return { ver: 1, seeded: true, updatedAt: ts, accounts: defaultSettleAccounts(ts) };
}

export function parseRatioBps(input) {
  if (input && input.ratioBps !== undefined && input.ratioBps !== null && input.ratioBps !== "") {
    const raw = Number(input.ratioBps);
    if (!Number.isFinite(raw) || raw < 0 || raw > 10000 || Math.floor(raw) !== raw) {
      return { ok: false, error: "分账比例基点必须为 0～10000 的整数" };
    }
    return { ok: true, bps: raw };
  }
  const val = input ? input.ratio : undefined;
  if (val === undefined || val === null || String(val).trim() === "") return { ok: true, bps: 0 };
  const str = String(val).trim();
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(str)) return { ok: false, error: "分账比例须为 0～100 之间的数字（最多 2 位小数）" };
  const [w, f = ""] = str.split(".");
  const bps = Number(w) * 100 + Number(f.padEnd(2, "0"));
  if (!Number.isInteger(bps) || bps < 0 || bps > 10000) return { ok: false, error: "分账比例须在 0% ～ 100% 之间" };
  return { ok: true, bps };
}

export function validateAccountInput(input, opts) {
  const o = opts || {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "账户参数格式不对" };
  const name = sanitizeText(input.name, 40);
  if (!name) return { ok: false, error: "请输入账户名称（1～40 字）" };
  const addr = lc(input.addr);
  const blk = isBlockedSettleAddr(addr, o.dynamicBlacklist);
  if (blk.blocked) return { ok: false, error: blk.reason };
  const group = input.group == null || input.group === "" ? "custom" : String(input.group).trim();
  if (!GROUP_SET.has(group)) return { ok: false, error: "账户分组无效" };
  const defaultTok = input.defaultTok == null || input.defaultTok === "" ? "AiLGNS" : String(input.defaultTok).trim();
  if (!TOKEN_SET.has(defaultTok)) return { ok: false, error: "默认币种无效（仅支持 AiLGNS / DAI / LGNS / gLGNS / USDT）" };
  const rp = parseRatioBps(input);
  if (!rp.ok) return { ok: false, error: rp.error };
  return {
    ok: true,
    value: { name, addr, group, defaultTok, ratioBps: rp.bps, ratio: rp.bps / 100, pinned: !!input.pinned, note: sanitizeText(input.note, 80) },
  };
}

export function normalizeStoredBook(raw, nowMs, opts) {
  const ts = Number(nowMs) || Date.now();
  const strict = !!(opts && opts.strict);
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.accounts)) {
    if (strict) throw new Error("账户簿存储数据损坏或结构缺失，已拒绝自动覆写默认账户");
    return createInitialBook(ts);
  }
  const verNum = Number(raw.ver);
  if (strict && (!Number.isInteger(verNum) || verNum < 1)) throw new Error("账户簿版本号损坏，已拒绝自动覆写");
  const ver = Number.isInteger(verNum) && verNum >= 1 ? verNum : 1;
  const seenAddr = new Set();
  const seenId = new Set();
  const accounts = [];
  for (let i = 0; i < raw.accounts.length && accounts.length < SETTLE_MAX_ACCOUNTS; i++) {
    const item = raw.accounts[i];
    if (!item || typeof item !== "object") continue;
    const addr = lc(item.addr);
    if (!IS_ADDR(addr) || seenAddr.has(addr)) continue;
    let id = sanitizeText(item.id, 48).replace(/[^a-zA-Z0-9_-]/g, "");
    if (!id || seenId.has(id)) id = "acc_" + i + "_" + addr.slice(2, 8);
    seenAddr.add(addr);
    seenId.add(id);
    const bps = Number.isInteger(Number(item.ratioBps)) && Number(item.ratioBps) >= 0 && Number(item.ratioBps) <= 10000
      ? Number(item.ratioBps)
      : Math.max(0, Math.min(10000, Math.round((Number(item.ratio) || 0) * 100)));
    accounts.push({
      id, name: sanitizeText(item.name || (addr.slice(0, 6) + "…" + addr.slice(-4)), 40), addr,
      group: GROUP_SET.has(item.group) ? item.group : "custom",
      defaultTok: TOKEN_SET.has(item.defaultTok) ? item.defaultTok : "AiLGNS",
      ratioBps: bps, ratio: bps / 100, pinned: !!item.pinned, note: sanitizeText(item.note, 80),
      createdAt: Number(item.createdAt) > 0 ? Number(item.createdAt) : ts,
      updatedAt: Number(item.updatedAt) > 0 ? Number(item.updatedAt) : ts,
    });
  }
  return { ver, seeded: true, updatedAt: Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : ts, accounts };
}

export function applySettleAction(book, action, payload, opts) {
  const o = opts || {};
  const now = Number(o.nowMs) || Date.now();
  const cur = normalizeStoredBook(book, now, { strict: true });
  const accounts = cur.accounts.map((x) => Object.assign({}, x));
  const nextBook = () => ({ ver: cur.ver + 1, seeded: true, updatedAt: now, accounts });
  const genId = () => "acc_" + (typeof o.idGen === "function" ? o.idGen() : randomHex(8));

  if (action === "add") {
    if (accounts.length >= SETTLE_MAX_ACCOUNTS) return { ok: false, status: 400, error: "最多保存 " + SETTLE_MAX_ACCOUNTS + " 个账户，请先删除不用的账户" };
    const v = validateAccountInput(payload, o);
    if (!v.ok) return { ok: false, status: 400, error: v.error };
    const dup = accounts.find((x) => x.addr === v.value.addr);
    if (dup) return { ok: false, status: 409, error: "该钱包地址已在账户簿中（名称：" + dup.name + "），请直接编辑不要重复添加" };
    const item = Object.assign({ id: genId(), createdAt: now, updatedAt: now }, v.value);
    accounts.push(item);
    return { ok: true, book: nextBook(), account: item };
  }
  if (action === "update") {
    const id = sanitizeText(payload && payload.id, 48);
    const idx = accounts.findIndex((x) => x.id === id);
    if (idx < 0) return { ok: false, status: 404, error: "未找到该账户，可能已在其它设备删除，请刷新" };
    const v = validateAccountInput(payload, o);
    if (!v.ok) return { ok: false, status: 400, error: v.error };
    const dup = accounts.find((x, i) => i !== idx && x.addr === v.value.addr);
    if (dup) return { ok: false, status: 409, error: "该钱包地址已被「" + dup.name + "」占用，不能重复" };
    const prev = accounts[idx];
    const updated = Object.assign({}, prev, v.value, { id: prev.id, createdAt: prev.createdAt, updatedAt: now });
    accounts[idx] = updated;
    return { ok: true, book: nextBook(), account: updated };
  }
  if (action === "delete") {
    const id = sanitizeText(payload && payload.id, 48);
    const idx = accounts.findIndex((x) => x.id === id);
    if (idx < 0) return { ok: false, status: 404, error: "未找到要删除的账户，可能已被删除" };
    const [removed] = accounts.splice(idx, 1);
    return { ok: true, book: nextBook(), removed };
  }
  if (action === "pin") {
    const id = sanitizeText(payload && payload.id, 48);
    const idx = accounts.findIndex((x) => x.id === id);
    if (idx < 0) return { ok: false, status: 404, error: "未找到该账户" };
    const nextPin = payload && typeof payload.pinned === "boolean" ? payload.pinned : !accounts[idx].pinned;
    accounts[idx] = Object.assign({}, accounts[idx], { pinned: nextPin, updatedAt: now });
    return { ok: true, book: nextBook(), account: accounts[idx] };
  }
  if (action === "restore_defaults") {
    const have = new Set(accounts.map((x) => x.addr));
    const haveIds = new Set(accounts.map((x) => x.id));
    let added = 0;
    for (const d of defaultSettleAccounts(now)) {
      if (accounts.length >= SETTLE_MAX_ACCOUNTS) break;
      if (have.has(d.addr)) continue;
      const id = haveIds.has(d.id) ? genId() : d.id;
      have.add(d.addr); haveIds.add(id);
      accounts.push(Object.assign({}, d, { id }));
      added++;
    }
    return { ok: true, added, book: nextBook() };
  }
  return { ok: false, status: 400, error: "不支持的操作类型" };
}

export function validateTxLogInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "流水参数格式不对" };
  const tx = lc(input.tx), from = lc(input.from), to = lc(input.to);
  if (!IS_TX_HASH(tx)) return { ok: false, error: "交易哈希格式无效" };
  if (!IS_ADDR(from) || !IS_ADDR(to)) return { ok: false, error: "收付款地址格式无效" };
  if (from === to) return { ok: false, error: "付款与收款地址不能相同" };
  if (isDummyAddress(from) || isDummyAddress(to)) return { ok: false, error: "地址无效" };
  const tok = String(input.tok || "").trim();
  const tokMeta = SETTLE_TOKEN_META[tok];
  if (!tokMeta) return { ok: false, error: "币种不支持" };
  const amtParsed = parseDecimalUnitsStrict(input.amt, tokMeta.dec);
  if (!amtParsed.ok) return { ok: false, error: amtParsed.error };
  let usd = null;
  if (input.usd !== undefined && input.usd !== null && String(input.usd).trim() !== "") {
    const usdRaw = Number(input.usd);
    if (!Number.isFinite(usdRaw) || usdRaw < 0 || usdRaw > MAX_USD_EST) return { ok: false, error: "美元估值无效或超出支持范围" };
    usd = Math.round(usdRaw * 100) / 100;
  }
  const tsNum = Number(input.ts);
  const ts = Number.isFinite(tsNum) && tsNum > 1700000000000 && tsNum < 4102444800000 ? Math.floor(tsNum) : Date.now();
  return {
    ok: true,
    value: {
      tx, ts, from, fromName: sanitizeText(input.fromName, 40), to, toName: sanitizeText(input.toName, 40),
      tok, amt: amtParsed.clean, amtWei: amtParsed.value.toString(), usd, note: sanitizeText(input.note, 80),
    },
  };
}

export function calcSplitWei(totalWei, accounts, opts) {
  const tot = typeof totalWei === "bigint" && totalWei > 0n ? totalWei : 0n;
  const requireExact100 = !!(opts && opts.requireExact100);
  const fail = (error, totalRatioBps) => ({ ok: false, error, totalRatioBps, isExact100: false, rows: [], allocatedWei: 0n, remainderWei: tot });
  let totalRatioBps = 0;
  const normalized = [];
  for (const a of (Array.isArray(accounts) ? accounts : [])) {
    if (!a) continue;
    const rawBps = a.ratioBps !== undefined && a.ratioBps !== null ? Number(a.ratioBps) : Math.round((Number(a.ratio) || 0) * 100);
    if (!Number.isInteger(rawBps) || rawBps < 0 || rawBps > 10000) return fail("存在无效的分账比例基点（须为 0～10000 整数）", 0);
    if (rawBps === 0) continue;
    totalRatioBps += rawBps;
    normalized.push({ acc: a, bps: rawBps });
  }
  if (totalRatioBps > 10000) return fail("分账比例合计为 " + (totalRatioBps / 100) + "%（超过 100%），已停止生成分配额", totalRatioBps);
  if (requireExact100 && totalRatioBps !== 10000) return fail("全额分账要求比例合计恰好等于 100%（当前 " + (totalRatioBps / 100) + "%）", totalRatioBps);
  let allocatedWei = 0n;
  const rows = normalized.map(({ acc, bps }) => {
    const partWei = tot > 0n ? (tot * BigInt(bps)) / 10000n : 0n;
    allocatedWei += partWei;
    return { id: acc.id, name: acc.name, addr: acc.addr, ratioBps: bps, ratio: bps / 100, partWei, ailFloor4: Number(partWei / 100000000000000n) / 1e4 };
  });
  return { ok: true, totalRatioBps, isExact100: totalRatioBps === 10000, rows, allocatedWei, remainderWei: tot - allocatedWei };
}
