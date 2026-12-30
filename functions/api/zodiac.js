// 🐲 AiLGNS 创世十二生肖 · 灵曜守护神视频 NFT 隐藏预览接口（/api/zodiac）
import {
  ZODIACS, SIGNS, SIGN_MAP, ART_STYLES, ZODIAC_FEE_PCT, ZODIAC_FEE_BPS, ZODIAC_UNIT_SCALE,
  ZODIAC_FEE_RECIPIENT, ZODIAC_NAMES_CONTRACT, ZODIAC_DAI_CONTRACT, RENAME_PRICE_DAI,
  isValidZodiacKey, isValidSignKey, buildPatronus, pickRandomZodiac, scanDomainLabel, validateGenesisRename, calcMarketBreakdown, seedPreviewMarket,
} from "../../lib/zodiac.js";
import { adminKeyOk, readAdminKey, safeJsonBody, normRateIp, checkAtomicRateLimits, sha256Hex } from "../../lib/sec.js";
import { rpcFetch } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";

const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const MAX_STATE_BYTES = 512 * 1024;
const MAX_ID = 1000000000;
const MAX_CARD_VER = 2 * MAX_ID + 3; // 容许全部 MAX_ID 笔挂单的上下架 + 铸造/觉醒/更名，永不冻结卡牌
const REQ_ID_RE = /^[A-Za-z0-9_.:-]{4,80}$/;
const UTF8_ENC = new TextEncoder();
const SEL_IDOF = "0x5fd846f2";
const SEL_EXPIRES = "0xcb52c823";
const NAME_GRACE_SEC = 90 * 86400;
const UNIT_SCALE_BIG = 100000n;

function assertUnitScale() {
  if (ZODIAC_UNIT_SCALE !== 100000) throw new StorageError("ZODIAC_UNIT_SCALE 配置异常（必须为 100000）", 500);
}

function isValidRenamePair(obj) {
  if (!obj || typeof obj !== "object" || typeof obj.renameUsed !== "boolean") return false;
  return obj.renameUsed ? obj.renameCredits === 0 : obj.renameCredits === 1;
}

function escrowMetadataMatches(l, c) {
  return (
    l.genesisNo === c.genesisNo && l.zodiac === c.zodiac && l.sign === c.sign &&
    l.renameCredits === c.renameCredits && l.renameUsed === c.renameUsed &&
    normLabel(l.renamedTo || "") === normLabel(c.renamedTo || "")
  );
}

function strictBreakdown(priceDai) {
  const bd = calcMarketBreakdown(priceDai);
  if (!bd || !Number.isSafeInteger(bd.priceCents) || bd.priceCents < 1) return null;
  if (!Number.isSafeInteger(bd.priceUnits) || !Number.isSafeInteger(bd.feeUnits) || !Number.isSafeInteger(bd.buyerTotalUnits)) return null;
  if (bd.priceUnits + bd.feeUnits !== bd.buyerTotalUnits) return null;
  return bd;
}

function materializeSyntheticCard(lst, buyer, nowMs) {
  if (!isValidRenamePair(lst) || !isValidZodiacKey(lst.zodiac) || (lst.sign !== null && !isValidSignKey(lst.sign))) return null;
  const baseVer = lst.cardVer == null ? 1 : lst.cardVer;
  if (!Number.isSafeInteger(baseVer) || baseVer < 1 || baseVer >= MAX_CARD_VER || baseVer >= Number.MAX_SAFE_INTEGER) return null;
  return {
    cardId: lst.cardId, ver: baseVer + 1, synthetic: true, owner: buyer, genesisId: "", genesisNo: lst.genesisNo,
    genesisLabel: lst.renamedTo || ("创世#" + lst.genesisNo), zodiac: lst.zodiac, sign: lst.sign,
    patronus: lst.sign ? buildPatronus(lst.zodiac, lst.sign) : null,
    renameCredits: lst.renameCredits, renameUsed: lst.renameUsed, renamedTo: lst.renamedTo || "",
    claimedAt: nowMs, listedOrderId: 0,
  };
}

function prepareOrderSettlement(st, orderId, buyer, nowMs, missingStatus) {
  const lst = st.listings.find((x) => x.orderId === orderId && x.open);
  if (!lst) return { ok: false, status: missingStatus, conflict: missingStatus === 409, error: "挂单 #" + orderId + " 已成交或撤单" };
  if (lst.seller === buyer) return { ok: false, status: 400, error: "不能买入自己挂出的订单 #" + orderId };
  const bd = strictBreakdown(lst.priceDai);
  if (!bd) return { ok: false, status: 400, error: "挂单 #" + orderId + " 价格无效" };
  if (!isValidRenamePair(lst)) return { ok: false, status: 409, conflict: true, error: "挂单 #" + orderId + " 改名权异常" };
  const existing = st.cards.find((c) => c.cardId === lst.cardId);
  if (lst.isMine && (!existing || existing.listedOrderId !== lst.orderId || existing.owner !== lst.seller || !escrowMetadataMatches(lst, existing))) {
    return { ok: false, status: 409, conflict: true, error: "挂单 #" + orderId + " 托管卡牌状态或权益不一致" };
  }
  if (!lst.isMine && existing) return { ok: false, status: 409, conflict: true, error: "挂单 #" + orderId + " 卡牌归属冲突" };
  if (existing && (existing.ver || 1) + 1 > MAX_CARD_VER) return { ok: false, status: 507, error: "卡牌版本已达上限" };
  let newSynth = null;
  if (!existing) {
    newSynth = materializeSyntheticCard(lst, buyer, nowMs);
    if (!newSynth) return { ok: false, status: 409, conflict: true, error: "挂单 #" + orderId + " 元数据不完整" };
  }
  return { ok: true, lst, bd, existing, newSynth };
}

function requireOwnedCard(st, cardId, expectedOwner, expectedCardVer, verReserve) {
  const card = st.cards.find((c) => c.cardId === cardId);
  if (!card) return { ok: false, res: json({ error: "未找到该生肖卡" }, 404) };
  if (card.owner !== expectedOwner || (card.ver || 1) !== expectedCardVer) return { ok: false, res: json({ error: "卡牌归属或状态已变更，请刷新后重试", conflict: true }, 409) };
  if ((card.ver || 1) + (verReserve || 1) > MAX_CARD_VER) return { ok: false, res: json({ error: "卡牌版本已达上限" }, 507) };
  if (card.listedOrderId) return { ok: false, res: json({ error: "该卡正在市场挂单中，请先撤单后再操作" }, 400) };
  return { ok: true, card };
}

function applyOrderSettlement(st, planItem, buyer, nowMs) {
  const { lst, bd, existing, newSynth } = planItem;
  const buyerNorm = strictAddr(buyer);
  const sellerNorm = strictAddr(lst && lst.seller);
  if (!lst || lst.open !== true || !strictPosInt(lst.orderId, MAX_ID) || !strictPosInt(lst.cardId, MAX_ID) || !buyerNorm || !sellerNorm || sellerNorm === buyerNorm) {
    throw new StorageError("挂单状态或买卖双方无效", 409);
  }
  const canonBd = strictBreakdown(lst.priceDai);
  if (!canonBd || !bd || bd.priceUnits !== canonBd.priceUnits || bd.feeUnits !== canonBd.feeUnits || bd.buyerTotalUnits !== canonBd.buyerTotalUnits) {
    throw new StorageError("挂单结算金额与挂单价格不一致", 409);
  }
  const lstVer = lst.cardVer == null ? 1 : lst.cardVer;
  if (!Number.isSafeInteger(lstVer) || lstVer < 1 || lstVer > MAX_CARD_VER) {
    throw new StorageError("挂单卡牌版本无效", 409);
  }
  let nextVer = 1;
  if (existing) {
    const curVer = existing.ver == null ? 1 : existing.ver;
    if (!Number.isSafeInteger(curVer) || curVer < 1 || curVer >= MAX_CARD_VER || curVer >= Number.MAX_SAFE_INTEGER) {
      throw new StorageError("卡牌版本已达安全上限", 507);
    }
    if (existing.cardId !== lst.cardId || existing.listedOrderId !== lst.orderId || strictAddr(existing.owner) !== sellerNorm || curVer !== lstVer || !escrowMetadataMatches(lst, existing)) {
      throw new StorageError("托管卡牌状态或权益不一致", 409);
    }
    nextVer = curVer + 1;
  } else {
    if (!newSynth || st.cards.some((c) => c.cardId === lst.cardId)) {
      throw new StorageError("合成卡牌归属或编号冲突", 409);
    }
    const sVer = newSynth.ver;
    if (newSynth.cardId !== lst.cardId || strictAddr(newSynth.owner) !== buyerNorm || newSynth.listedOrderId !== 0 ||
      !Number.isSafeInteger(sVer) || sVer !== lstVer + 1 || sVer > MAX_CARD_VER || !escrowMetadataMatches(lst, newSynth)) {
      throw new StorageError("合成卡牌元数据或版本校验失败", 409);
    }
  }
  const srcCard = existing || newSynth;
  const trade = {
    id: "tr_" + crypto.randomUUID(), orderId: lst.orderId, cardId: lst.cardId, zodiac: srcCard.zodiac, sign: srcCard.sign,
    priceDai: canonBd.priceDai, feeDai: canonBd.feeDai, buyerTotalDai: canonBd.buyerTotalDai, seller: sellerNorm, buyer: buyerNorm, at: nowMs,
  };
  lst.open = false;
  let owned = existing;
  if (owned) {
    owned.listedOrderId = 0;
    owned.owner = buyerNorm;
    owned.ver = nextVer;
  } else {
    owned = newSynth;
    owned.owner = buyerNorm;
    owned.listedOrderId = 0;
    st.cards.unshift(owned);
  }
  st.trades.unshift(trade);
  return { owned, trade };
}

function formatSweepTotals(sumPriceUnits, sumFeeUnits, sumTotalUnits) {
  return {
    sumPriceUnits, sumFeeUnits, sumTotalUnits,
    sumPriceDaiStr: unitsBigToDecimalStr(sumPriceUnits),
    sumFeeDaiStr: unitsBigToDecimalStr(sumFeeUnits),
    sumTotalDaiStr: unitsBigToDecimalStr(sumTotalUnits),
    sumPriceDai: unitsBigToNumber(sumPriceUnits),
    sumFeeDai: unitsBigToNumber(sumFeeUnits),
    sumTotalDai: unitsBigToNumber(sumTotalUnits),
  };
}

const strictStr = (v) => (typeof v === "string" ? v.trim() : null);
const strictAddr = (v) => (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v.trim()) ? v.trim().toLowerCase() : null);
const strictPosInt = (v, max) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= (max || MAX_ID) ? v : 0);
const normLabel = (s) => String(s || "").trim().toLowerCase().replace(/\.ailgns$/i, "");

function canonTokenIdHex(raw) {
  if (typeof raw !== "string") return "";
  const s = raw.trim().toLowerCase();
  let hex = "";
  if (/^0x[0-9a-f]{1,64}$/.test(s)) hex = s.slice(2);
  else if (/^[0-9a-f]{64}$/.test(s)) hex = s;
  else return "";
  const bi = BigInt("0x" + hex);
  if (bi <= 0n) return "";
  return bi.toString(16).padStart(64, "0");
}

function parseStrictScalarGenNo(raw) {
  if (raw === 0 || raw === "0" || raw === undefined || raw === null) return { ok: true, no: 0 };
  if (typeof raw === "number") {
    if (Number.isInteger(raw) && raw >= 1 && raw <= 10000) return { ok: true, no: raw };
    return { ok: false, no: 0 };
  }
  if (typeof raw === "string" && /^[1-9]\d{0,4}$/.test(raw)) {
    const n = Number(raw);
    if (n >= 1 && n <= 10000) return { ok: true, no: n };
  }
  return { ok: false, no: 0 };
}

function canonicalJson(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(v).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(v[k])).join(",") + "}";
}

function unitsBigToDecimalStr(biStr) {
  const bi = BigInt(biStr);
  const whole = bi / UNIT_SCALE_BIG;
  const frac = (bi % UNIT_SCALE_BIG).toString().padStart(5, "0").replace(/0+$/, "");
  return frac ? (whole.toString() + "." + frac) : whole.toString();
}

function unitsBigToNumber(biStr) {
  const bi = BigInt(biStr);
  return Number(bi / UNIT_SCALE_BIG) + Number(bi % UNIT_SCALE_BIG) / ZODIAC_UNIT_SCALE;
}

function abiEncodeStringArg(label) {
  const bytes = UTF8_ENC.encode(label);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const off = (32).toString(16).padStart(64, "0");
  const len = bytes.length.toString(16).padStart(64, "0");
  const padded = hex.padEnd(Math.ceil(hex.length / 64) * 64, "0");
  return off + len + padded;
}

async function callNamesWord(rpcUrl, id, data) {
  const r = await rpcFetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method: "eth_call", params: [{ to: ZODIAC_NAMES_CONTRACT, data }, "latest"] }),
  });
  if (!r || !r.ok) throw new Error("rpc http");
  const j = await r.json();
  if (!j || typeof j.result !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(j.result)) throw new Error("bad word");
  return j.result.slice(2).toLowerCase();
}

async function checkGlobalOnChainAvailability(label, targetGenIdCanon) {
  const idCallData = SEL_IDOF + abiEncodeStringArg(label);
  const targetCanon = canonTokenIdHex(targetGenIdCanon || "");
  let lastErr = null;
  for (let i = 0; i < RPCS.length; i++) {
    try {
      const idHex = await callNamesWord(RPCS[i], 1, idCallData);
      if (BigInt("0x" + idHex) === 0n) return { ok: true, available: true, sameAsTarget: false, idHex };
      if (targetCanon && idHex === targetCanon) return { ok: true, available: true, sameAsTarget: true, idHex };
      const expSec = BigInt("0x" + (await callNamesWord(RPCS[i], 2, SEL_EXPIRES + idHex)));
      const nowSec = BigInt(Math.floor(Date.now() / 1000));
      return { ok: true, available: expSec === 0n || (expSec + BigInt(NAME_GRACE_SEC) < nowSec), sameAsTarget: false, idHex };
    } catch (e) { lastErr = e; }
  }
  return { ok: false, error: (lastErr && lastErr.message) || "链上查重 RPC 不可用" };
}

class StorageError extends Error {
  constructor(msg, status) { super(msg); this.status = status || 500; }
}

const schemaReady = new WeakMap();
async function ensurePreviewSchema(db) {
  if (!db) throw new StorageError("预览存储服务未就绪（缺少 CNH_DB）", 503);
  let p = schemaReady.get(db);
  if (!p) {
    p = db.batch([
      db.prepare("CREATE TABLE IF NOT EXISTS zodiac_preview_state (k TEXT PRIMARY KEY, rev INTEGER NOT NULL DEFAULT 0, last_tx TEXT NOT NULL DEFAULT '', data TEXT NOT NULL, updated_at INTEGER NOT NULL)"),
      db.prepare("CREATE TABLE IF NOT EXISTS zodiac_preview_receipts (gen TEXT NOT NULL, req_id TEXT NOT NULL, action TEXT NOT NULL, params_hash TEXT NOT NULL, outcome TEXT NOT NULL, rev INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (gen, req_id))"),
    ])
      .then(() => true)
      .catch((e) => { schemaReady.delete(db); throw e; });
    schemaReady.set(db, p);
  }
  return p;
}

const maxOf = (arr, k) => (Array.isArray(arr) ? arr.reduce((m, x) => Math.max(m, Number(x && x[k]) || 0), 0) : 0);

function defaultPreviewState(nowMs, prev) {
  const ts = Number(nowMs) || Date.now();
  const seedListings = seedPreviewMarket(ts);
  const minCardStart = Math.max(2001, maxOf(seedListings, "cardId") + 1);
  const minOrderStart = Math.max(6001, maxOf(seedListings, "orderId") + 1);
  let nextCardId = Math.max(prev && Number.isSafeInteger(prev.nextCardId) ? prev.nextCardId : minCardStart, maxOf(prev && prev.cards, "cardId") + 1, maxOf(prev && prev.listings, "cardId") + 1, minCardStart);
  let nextOrderId = Math.max(prev && Number.isSafeInteger(prev.nextOrderId) ? prev.nextOrderId : minOrderStart, maxOf(prev && prev.listings, "orderId") + 1, minOrderStart);
  if (nextCardId > MAX_ID - 1000) nextCardId = minCardStart;
  if (nextOrderId > MAX_ID - 1000) nextOrderId = minOrderStart;
  return {
    ver: 3,
    gen: "gen_" + crypto.randomUUID(),
    nextCardId,
    nextOrderId,
    claimedGenesis: {},
    cards: [],
    renames: {},
    listings: seedListings,
    trades: [
      { id: "tr_seed_1", cardId: 998, zodiac: "dragon", sign: "scorpio", priceDai: 780, feeDai: 68.64, buyerTotalDai: 848.64, seller: "0xd53a00bb90bb606f10d888419a14eca779f17285", buyer: "0xae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab", at: ts - 7200e3 },
      { id: "tr_seed_2", cardId: 999, zodiac: "horse",  sign: "leo",     priceDai: 520, feeDai: 45.76, buyerTotalDai: 565.76, seller: "0x701876eb1b6cea82774f7041e092f7740624af81", buyer: "0x5daf3a821b562cc4131e37ac501e6b79a8dfc4c1", at: ts - 3600e3 },
    ],
    stats: {
      totalClaimed: 248,
      totalVolumeUnits: "130000000",
      totalFeeUnits: "11440000",
    },
    updatedAt: ts,
  };
}

function normalizeUnitsField(raw) {
  if (typeof raw === "string" && /^\d+$/.test(raw)) return raw;
  if (typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0) return String(raw);
  return null;
}

function validateStateShape(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
  if (typeof obj.gen !== "string" || !obj.gen) return false;
  if (!Array.isArray(obj.listings) || !Array.isArray(obj.cards) || !Array.isArray(obj.trades)) return false;
  if (!obj.claimedGenesis || typeof obj.claimedGenesis !== "object" || Array.isArray(obj.claimedGenesis)) return false;
  if (!obj.renames || typeof obj.renames !== "object" || Array.isArray(obj.renames)) return false;
  if (!obj.stats || typeof obj.stats !== "object" || Array.isArray(obj.stats)) return false;
  if (!Number.isSafeInteger(obj.nextCardId) || obj.nextCardId < 2001 || obj.nextCardId > MAX_ID + 1) return false;
  if (!Number.isSafeInteger(obj.nextOrderId) || obj.nextOrderId < 6001 || obj.nextOrderId > MAX_ID + 1) return false;

  const volStr = normalizeUnitsField(obj.stats.totalVolumeUnits);
  const feeStr = normalizeUnitsField(obj.stats.totalFeeUnits);
  if (volStr === null || feeStr === null) return false;
  if (typeof obj.stats.totalClaimed !== "number" || !Number.isSafeInteger(obj.stats.totalClaimed) || obj.stats.totalClaimed < 0) return false;
  obj.stats.totalVolumeUnits = volStr;
  obj.stats.totalFeeUnits = feeStr;

  const normClaimed = {};
  for (const [rawGid, cid] of Object.entries(obj.claimedGenesis)) {
    const gid = canonTokenIdHex(rawGid);
    if (!gid || !strictPosInt(cid, MAX_ID) || Object.prototype.hasOwnProperty.call(normClaimed, gid)) return false;
    normClaimed[gid] = cid;
  }
  obj.claimedGenesis = normClaimed;

  const normRenames = {};
  const seenRenTokenIds = new Set();
  for (const [rawNo, r] of Object.entries(obj.renames)) {
    const pv = parseStrictScalarGenNo(rawNo);
    if (!pv.ok || pv.no < 1 || String(pv.no) !== rawNo || !r || typeof r !== "object" || Array.isArray(r)) return false;
    if (r.genesisNo !== pv.no || typeof r.newLabel !== "string" || normLabel(r.newLabel).length === 0) return false;
    const cg = canonTokenIdHex(r.genesisId);
    if (!cg || seenRenTokenIds.has(cg)) return false;
    seenRenTokenIds.add(cg);
    r.genesisId = cg;
    normRenames[rawNo] = r;
  }
  obj.renames = normRenames;

  const cardById = new Map();
  for (const c of obj.cards) {
    if (!c || typeof c !== "object" || Array.isArray(c) || !strictPosInt(c.cardId, MAX_ID) || cardById.has(c.cardId)) return false;
    cardById.set(c.cardId, c);
    if (c.cardId >= obj.nextCardId) return false;
    if (c.ver === undefined) c.ver = 1;
    if (!strictPosInt(c.ver, MAX_CARD_VER)) return false;
    const normOwner = strictAddr(c.owner);
    if (!normOwner) return false;
    c.owner = normOwner;
    if (c.listedOrderId !== 0 && !strictPosInt(c.listedOrderId, MAX_ID)) return false;
    if (c.listedOrderId > 0 && c.ver >= MAX_CARD_VER) return false;
    if (!isValidZodiacKey(c.zodiac) || (c.sign !== null && !isValidSignKey(c.sign)) || !strictPosInt(c.genesisNo, 10000) || !isValidRenamePair(c)) return false;
    if (c.genesisId !== undefined && c.genesisId !== null && typeof c.genesisId !== "string") return false;
    if (c.synthetic === undefined) c.synthetic = c.genesisId === undefined || c.genesisId === null || c.genesisId.trim() === "";
    if (typeof c.synthetic !== "boolean") return false;
    if (c.synthetic) {
      if (typeof c.genesisId === "string" && c.genesisId.trim() !== "") return false;
      c.genesisId = "";
    } else {
      const cg = typeof c.genesisId === "string" ? canonTokenIdHex(c.genesisId) : "";
      if (!cg || obj.claimedGenesis[cg] !== c.cardId) return false;
      c.genesisId = cg;
    }
  }
  for (const [gid, cid] of Object.entries(obj.claimedGenesis)) {
    const c = cardById.get(cid);
    if (!c || c.synthetic || c.genesisId !== gid) return false;
  }

  const seenOrd = new Set();
  const openByCardId = new Map();
  for (const l of obj.listings) {
    if (!l || typeof l !== "object" || Array.isArray(l) || !strictPosInt(l.orderId, MAX_ID) || seenOrd.has(l.orderId)) return false;
    if (!strictPosInt(l.cardId, MAX_ID) || typeof l.open !== "boolean" || typeof l.isMine !== "boolean") return false;
    seenOrd.add(l.orderId);
    if (l.orderId >= obj.nextOrderId || l.cardId >= obj.nextCardId) return false;
    const normSeller = strictAddr(l.seller);
    if (!normSeller) return false;
    l.seller = normSeller;
    if (l.open) {
      if (openByCardId.has(l.cardId)) return false;
      openByCardId.set(l.cardId, l);
      if (!isValidRenamePair(l) || !isValidZodiacKey(l.zodiac) || (l.sign !== null && !isValidSignKey(l.sign)) || !strictPosInt(l.genesisNo, 10000) || !strictBreakdown(l.priceDai)) return false;
      const owned = cardById.get(l.cardId);
      if (l.isMine ? (!owned || owned.listedOrderId !== l.orderId || owned.owner !== l.seller || !escrowMetadataMatches(l, owned)) : Boolean(owned)) return false;
    }
  }

  for (const c of obj.cards) {
    const ol = openByCardId.get(c.cardId);
    if (c.listedOrderId === 0 ? Boolean(ol) : (!ol || !ol.isMine || ol.orderId !== c.listedOrderId || ol.seller !== c.owner || !escrowMetadataMatches(ol, c))) return false;
  }
  return true;
}

function publicStats(st, openListings) {
  const floorDai = openListings.length ? Math.min(...openListings.map((x) => x.priceDai)) : 0;
  return {
    totalClaimed: Number(st.stats.totalClaimed || 0),
    totalVolumeUnits: st.stats.totalVolumeUnits,
    totalFeeUnits: st.stats.totalFeeUnits,
    totalVolumeDaiStr: unitsBigToDecimalStr(st.stats.totalVolumeUnits),
    totalFeeDaiStr: unitsBigToDecimalStr(st.stats.totalFeeUnits),
    totalVolumeDai: unitsBigToNumber(st.stats.totalVolumeUnits),
    totalFeeDai: unitsBigToNumber(st.stats.totalFeeUnits),
    floorDai,
    openCount: openListings.length,
  };
}

function pruneAndSerialize(st) {
  const openL = st.listings.filter((x) => x.open);
  const closedL = st.listings.filter((x) => !x.open).slice(0, 30);
  if (st.trades.length > 30) st.trades = st.trades.slice(0, 30);
  st.listings = openL.concat(closedL);
  if (!validateStateShape(st)) {
    throw new StorageError("内部状态校验未通过，已中止写入以保护原数据", 500);
  }
  let encoded = JSON.stringify(st);
  if (UTF8_ENC.encode(encoded).byteLength > MAX_STATE_BYTES && closedL.length > 0) {
    st.listings = openL;
    encoded = JSON.stringify(st);
  }
  if (UTF8_ENC.encode(encoded).byteLength > MAX_STATE_BYTES) {
    throw new StorageError("预览沙盒数据超过 UTF-8 字节安全预算（512 KiB），请先重置预览沙盒", 507);
  }
  return encoded;
}

async function loadState(env) {
  const db = env && env.CNH_DB;
  if (!db) throw new StorageError("预览存储服务未就绪（缺少 CNH_DB）", 503);
  await ensurePreviewSchema(db);
  let row = await db.prepare("SELECT rev, data FROM zodiac_preview_state WHERE k = 'main'").first();
  if (!row) {
    const now = Date.now();
    const serializedInit = pruneAndSerialize(defaultPreviewState(now, null));
    await db.prepare("INSERT OR IGNORE INTO zodiac_preview_state (k, rev, last_tx, data, updated_at) VALUES ('main', 1, 'init', ?, ?)").bind(serializedInit, now).run();
    row = await db.prepare("SELECT rev, data FROM zodiac_preview_state WHERE k = 'main'").first();
    if (!row) throw new StorageError("初始化预览状态失败", 500);
  }
  let parsed = null;
  try {
    parsed = JSON.parse(String(row.data || ""));
  } catch (e) {
    throw new StorageError("预览状态存储已损坏（保留原数据，禁止覆盖）", 500);
  }
  if (!validateStateShape(parsed)) {
    throw new StorageError("预览状态结构异常（保留原数据，禁止覆盖）", 500);
  }
  const rev = Number(row.rev);
  if (!Number.isSafeInteger(rev) || rev < 0) {
    throw new StorageError("预览状态 CAS 版本号异常", 500);
  }
  return { st: parsed, rev };
}

async function findReceipt(db, gen, reqId) {
  if (!db || !gen || !reqId) return null;
  return await db.prepare("SELECT action, params_hash, outcome, rev FROM zodiac_preview_receipts WHERE gen = ? AND req_id = ?").bind(gen, reqId).first();
}

async function saveStateCasWithReceipt(env, st, expectedRev, receiptSpec) {
  const db = env && env.CNH_DB;
  if (!db) throw new StorageError("预览存储服务未就绪（缺少 CNH_DB）", 503);
  if (!Number.isSafeInteger(expectedRev) || expectedRev < 0 || expectedRev >= Number.MAX_SAFE_INTEGER) {
    throw new StorageError("预览状态 CAS 版本号超出安全整数上限", 507);
  }
  if (!receiptSpec || !receiptSpec.reqId || !receiptSpec.paramsHash || !receiptSpec.gen || !receiptSpec.action) {
    throw new StorageError("内部回执参数缺失，已拒绝写入", 500);
  }
  await ensurePreviewSchema(db);
  st.updatedAt = Date.now();
  const serialized = pruneAndSerialize(st);
  const nextRev = expectedRev + 1;
  const txId = crypto.randomUUID();
  const stmts = [
    db.prepare("UPDATE zodiac_preview_state SET rev = ?, last_tx = ?, data = ?, updated_at = ? WHERE k = 'main' AND rev = ? AND NOT EXISTS (SELECT 1 FROM zodiac_preview_receipts WHERE gen = ? AND req_id = ?)")
      .bind(nextRev, txId, serialized, st.updatedAt, expectedRev, receiptSpec.gen, receiptSpec.reqId),
    db.prepare("INSERT INTO zodiac_preview_receipts (gen, req_id, action, params_hash, outcome, rev, created_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM zodiac_preview_state WHERE k = 'main' AND rev = ? AND last_tx = ?)")
      .bind(receiptSpec.gen, receiptSpec.reqId, receiptSpec.action, receiptSpec.paramsHash, JSON.stringify(receiptSpec.outcome), nextRev, st.updatedAt, nextRev, txId),
  ];
  const results = await db.batch(stmts);
  const changed = Number(results && results[0] && results[0].meta && results[0].meta.changes);
  if (changed !== 1) return { ok: false, conflict: true };
  return { ok: true, rev: nextRev };
}

function clientIp(req) {
  const h = req && req.headers;
  return normRateIp(String((h && (h.get("cf-connecting-ip") || h.get("x-forwarded-for"))) || "").split(",")[0]);
}

async function requireOwner(env, ctx, request) {
  if (!env || (!env.CNH_DB && !env.TEAM_KV)) {
    return { ok: false, res: json({ error: "安全限流存储未就绪，拒绝访问" }, 503) };
  }
  const ip = clientIp(request);
  const rlKey = "zodiac:auth:" + ip;
  let rl = null;
  try {
    rl = await checkAtomicRateLimits(env, env.TEAM_KV, ctx, [{ name: "zodiac_auth", key: rlKey, ttlMs: 10 * 60e3, limit: 20 }]);
  } catch (e) {
    return { ok: false, res: json({ error: "安全限流服务暂不可用，请稍后重试" }, 503) };
  }
  if (!rl || rl.allowed === false) {
    return { ok: false, res: json({ error: "口令尝试过于频繁，请 10 分钟后再试" }, 429) };
  }
  const k = readAdminKey(request, null, { allowQuery: false });
  if (!(await adminKeyOk(env, k))) {
    return { ok: false, res: json({ error: "此页面为隐藏内测预览页，仅限站长口令访问" }, 403) };
  }
  if (env.CNH_DB) {
    try {
      await env.CNH_DB.prepare("UPDATE sec_rl SET cnt = CASE WHEN cnt > 0 THEN cnt - 1 ELSE 0 END WHERE k = ?").bind(rlKey).run();
    } catch (e) {}
  }
  return { ok: true };
}

async function fetchJsonSafe(url, timeoutMs) {
  const ms = timeoutMs || 8000;
  try {
    const opts = { headers: { accept: "application/json" } };
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      opts.signal = AbortSignal.timeout(ms);
    }
    const r = await fetch(url, opts);
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

async function checkWalletEligibility(origin, addr, st, opts) {
  const requireGen = !!(opts && opts.requireGenesisSnap);
  const fail503 = (error) => ({ ok: false, status: 503, error });
  const a = strictAddr(addr);
  if (!a) return { ok: false, status: 400, error: "请输入有效的 0x 钱包地址" };
  const [owned, genSnap] = await Promise.all([
    fetchJsonSafe(origin + "/api/name-owned?a=" + a),
    fetchJsonSafe(origin + "/api/name-genesis"),
  ]);
  if (!owned || !Array.isArray(owned.list) || (owned.gk !== 1 && owned.gk !== true)) return fail503("读取链上创世域名持仓失败，请稍后重试");
  const genValid = !!(genSnap && genSnap.g && typeof genSnap.g === "object" && !Array.isArray(genSnap.g) && Object.keys(genSnap.g).length > 0);
  if (requireGen && !genValid) return fail503("独立创世快照校验服务暂不可用，请稍后重试");
  let genMap = null, noToTokenMap = null;
  if (genValid) {
    genMap = new Map();
    noToTokenMap = new Map();
    const conflictNos = new Set();
    for (const [rawKey, rawVal] of Object.entries(genSnap.g)) {
      const ck = canonTokenIdHex(rawKey), pv = parseStrictScalarGenNo(rawVal);
      if (!ck || !pv.ok || pv.no < 1) { if (requireGen) return fail503("创世快照包含非法 tokenId 或编号"); continue; }
      if (genMap.has(ck)) { if (requireGen) return fail503("创世快照存在重复规范 tokenId 碰撞"); conflictNos.add(genMap.get(ck)); conflictNos.add(pv.no); continue; }
      if (noToTokenMap.has(pv.no)) { if (requireGen) return fail503("创世快照存在同一创世编号对应多个 tokenId 冲突"); conflictNos.add(pv.no); continue; }
      genMap.set(ck, pv.no);
      noToTokenMap.set(pv.no, ck);
    }
    for (const badNo of conflictNos) {
      const tid = noToTokenMap.get(badNo);
      if (tid) genMap.delete(tid);
      noToTokenMap.delete(badNo);
    }
    if (requireGen && genMap.size === 0) return fail503("独立创世快照为空");
  }
  const genesis = [], normal = [], seenIds = new Set(), seenGenNos = new Set();
  for (const item of owned.list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) { if (requireGen) return fail503("链上持仓数据格式异常"); continue; }
    const id = canonTokenIdHex(item.id);
    if (!id) { if (requireGen) return fail503("链上持仓包含非法或空 tokenId"); continue; }
    if (seenIds.has(id)) { if (requireGen) return fail503("链上持仓包含重复规范 tokenId 歧义"); continue; }
    seenIds.add(id);
    let isStolen = false;
    if (item.stolen === undefined || item.stolen === 0 || item.stolen === false) isStolen = false;
    else if (item.stolen === 1 || item.stolen === true) isStolen = true;
    else { if (requireGen) return fail503("链上持仓被盗标记字段类型异常"); isStolen = true; }
    const parsedNo = parseStrictScalarGenNo(item.no);
    if (!parsedNo.ok) { if (requireGen) return fail503("持仓创世编号字段异常（非标量整数）"); continue; }
    const no = parsedNo.no;
    const rawLabelOk = typeof item.label === "string" && normLabel(item.label).length > 0;
    const label = rawLabelOk ? normLabel(item.label) : "";
    const hasGenEntry = no >= 1 && !isStolen && (genMap && noToTokenMap ? (genMap.get(id) === no && noToTokenMap.get(no) === id) : !requireGen);
    if (hasGenEntry) {
      if (seenGenNos.has(no)) { if (requireGen) return fail503("持仓快照存在重复创世编号冲突"); continue; }
      seenGenNos.add(no);
      if (requireGen && !rawLabelOk) return fail503("创世 #" + no + " 缺少有效域名标签");
      const claimedCardId = st.claimedGenesis[id] || 0;
      const rawRen = st.renames[String(no)] || null;
      const renamed = rawRen && canonTokenIdHex(rawRen.genesisId) === id ? rawRen : null;
      genesis.push({
        id, no, label, displayLabel: renamed ? renamed.newLabel : label,
        exp: typeof item.exp === "number" && Number.isSafeInteger(item.exp) ? item.exp : 0,
        claimed: !!claimedCardId, claimedCardId, renamed,
      });
    } else {
      normal.push({
        id, label,
        stolen: isStolen,
        reason: isStolen ? "被盗标记域名不享创世权益" : "普通域名无空投、无改名权",
      });
    }
  }
  const unclaimedCount = genesis.filter((x) => !x.claimed).length;
  return {
    ok: true, status: 200, addr: a,
    genesisCount: genesis.length, unclaimedCount, claimedCount: genesis.length - unclaimedCount,
    normalCount: normal.length, genesis, normal,
  };
}

function parseStrictIntFee(raw) {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw >= 0 && raw <= 100000000 ? raw : null;
  }
  if (typeof raw === "string") {
    const s = raw.trim();
    if (/^\d{1,9}$/.test(s)) {
      const n = Number(s);
      if (Number.isSafeInteger(n) && n >= 0 && n <= 100000000) return n;
    }
  }
  return null;
}

function parseStrictTotalUnits(raw) {
  if (typeof raw !== "number" && typeof raw !== "string") return null;
  const s = typeof raw === "number" ? (Number.isFinite(raw) ? String(raw) : "") : raw.trim();
  if (!/^\d+(?:\.\d{1,5})?$/.test(s)) return null;
  const parts = s.split(".");
  const whole = parts[0];
  const frac = (parts[1] || "").padEnd(5, "0");
  if (whole.length > 12) return null;
  const units = BigInt(whole) * UNIT_SCALE_BIG + BigInt(frac);
  return units > 0n ? units : null;
}

function withCardVer(st, list) {
  return list.map((l) => {
    const owned = st.cards.find((c) => c.cardId === l.cardId);
    return Object.assign({}, l, { cardVer: owned ? (owned.ver == null ? 1 : owned.ver) : 1 });
  });
}

function buildReplayResponse(action, outcome, st, rev) {
  const openL = withCardVer(st, st.listings.filter((x) => x.open));
  const base = { ok: true, replayed: true, rev, gen: st.gen };
  if (action === "reset_demo") {
    return Object.assign(base, {
      resetToGen: outcome.nextGen || st.gen,
      currentGen: st.gen,
      state: Object.assign({}, st, { listings: openL, stats: publicStats(st, openL) }),
    });
  }
  if (action === "claim") return Object.assign(base, { minted: outcome.minted || [], cards: st.cards, stats: publicStats(st, openL) });
  if (action === "awaken") return Object.assign(base, { card: outcome.card || null, cards: st.cards });
  if (action === "rename") return Object.assign(base, { rename: outcome.rename || null, card: outcome.card || null, cards: st.cards, renames: st.renames });
  if (action === "list") return Object.assign(base, { listing: outcome.listing || null, listings: openL, cards: st.cards, stats: publicStats(st, openL) });
  if (action === "cancel") return Object.assign(base, { orderId: outcome.orderId, cardId: outcome.cardId, listings: openL, cards: st.cards, stats: publicStats(st, openL) });
  if (action === "buy") return Object.assign(base, { trade: outcome.trade || null, card: outcome.card || null, listings: openL, cards: st.cards, trades: st.trades.slice(0, 20), stats: publicStats(st, openL) });
  if (action === "sweep") {
    return Object.assign(
      base,
      { count: outcome.count, tradesExecuted: outcome.trades || [] },
      formatSweepTotals(outcome.sumPriceUnits, outcome.sumFeeUnits, outcome.sumTotalUnits),
      { cards: st.cards, listings: openL, trades: st.trades.slice(0, 20), stats: publicStats(st, openL) }
    );
  }
  return Object.assign(base, { cards: st.cards, listings: openL, renames: st.renames, stats: publicStats(st, openL) });
}

export async function onRequestGet(ctx) {
  try {
    assertUnitScale();
    const env = ctx.env;
    const auth = await requireOwner(env, ctx, ctx.request);
    if (!auth.ok) return auth.res;

    const u = new URL(ctx.request.url);
    const action = (u.searchParams.get("action") || "").trim();
    const { st, rev } = await loadState(env);

    if (action === "check") {
      const a = u.searchParams.get("a") || "";
      const res = await checkWalletEligibility(u.origin, a, st, { requireGenesisSnap: false });
      return json(res, res.status || (res.ok ? 200 : 400));
    }

    const gen = await fetchJsonSafe(u.origin + "/api/name-genesis");
    const activeGenesis = gen && gen.g && !Array.isArray(gen.g) ? Object.keys(gen.g).length : 8363;
    const burnedGenesis = gen && typeof gen.burned === "number" && Number.isInteger(gen.burned) && gen.burned >= 0 ? gen.burned : 1637;
    const openListings = st.listings.filter((x) => x.open).map((l) => {
      const owned = st.cards.find((c) => c.cardId === l.cardId);
      return Object.assign({}, l, { cardVer: owned ? (owned.ver == null ? 1 : owned.ver) : 1 });
    });

    return json({
      ok: true, previewMode: true, rev, gen: st.gen,
      config: {
        feePct: ZODIAC_FEE_PCT, feeBps: Number(ZODIAC_FEE_BPS),
        feeRecipient: ZODIAC_FEE_RECIPIENT, namesContract: ZODIAC_NAMES_CONTRACT, daiContract: ZODIAC_DAI_CONTRACT,
        renamePrices: RENAME_PRICE_DAI, activeGenesis, burnedGenesis, totalGenesisMinted: 10000,
      },
      zodiacs: ZODIACS, signs: SIGNS, artStyles: ART_STYLES,
      state: { cards: st.cards, renames: st.renames, listings: openListings, trades: st.trades.slice(0, 20), stats: publicStats(st, openListings) },
      demoWallets: [
        { label: "创世持仓样本 A（含多枚创世）", addr: "0xae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab" },
        { label: "官方主收款钱包（核验样例）", addr: "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6" },
      ],
    });
  } catch (e) {
    const status = e instanceof StorageError ? e.status : 500;
    return json({ error: (e && e.message) || "服务内部错误" }, status);
  }
}

export async function onRequestPost(ctx) {
  try {
    assertUnitScale();
    const env = ctx.env;
    const auth = await requireOwner(env, ctx, ctx.request);
    if (!auth.ok) return auth.res;

    const parsed = await safeJsonBody(ctx.request, 65536);
    if (!parsed.ok) return json({ error: parsed.error }, 400);
    const body = parsed.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "请求体格式无效" }, 400);

    const action = strictStr(body.action);
    if (!action) return json({ error: "缺少有效操作类型 action" }, 400);

    // 所有写操作强制要求非空合法 reqId（杜绝无回执写入丢失不可恢复）
    if (typeof body.reqId !== "string" || !REQ_ID_RE.test(body.reqId)) {
      return json({ error: "缺少或无效的幂等单号 reqId（须为 4～80 位字母/数字/下划线/点/冒号/短横线）" }, 400);
    }
    const reqId = body.reqId;

    const reqGen = strictStr(body.gen);
    if (!reqGen) return json({ error: "缺少预览纪元令牌 gen，请刷新页面后重试" }, 400);

    const u = new URL(ctx.request.url);
    const { st, rev } = await loadState(env);

    const replayFromRecord = async (rec, pHash) => {
      if (rec.action !== action || rec.params_hash !== pHash) {
        return json({ error: "幂等请求号 reqId 复用但参数不一致，已拒绝", conflict: true }, 409);
      }
      const latest = await loadState(env);
      if (action !== "reset_demo" && latest.st.gen !== reqGen) {
        return json({ error: "预览沙盒已被重置，旧纪元操作已失效，请刷新页面", conflict: true }, 409);
      }
      return json(buildReplayResponse(action, JSON.parse(rec.outcome), latest.st, latest.rev), 200);
    };

    const tryReplay = async (canonicalParams) => {
      const pHash = await sha256Hex(action + ":" + canonicalJson(canonicalParams));
      const rec = await findReceipt(env.CNH_DB, reqGen, reqId);
      if (rec) return { res: await replayFromRecord(rec, pHash), paramsHash: pHash };
      return { paramsHash: pHash };
    };

    const commit = async (payload, compactOutcome, paramsHash) => {
      const saved = await saveStateCasWithReceipt(env, st, rev, {
        gen: reqGen, reqId, action, paramsHash, outcome: compactOutcome,
      });
      if (!saved.ok) {
        const rec = await findReceipt(env.CNH_DB, reqGen, reqId);
        if (rec) return await replayFromRecord(rec, paramsHash);
        return json({ error: "并发写入冲突，请刷新状态后重试", conflict: true }, 409);
      }
      return json(Object.assign({}, payload, { rev: saved.rev, gen: st.gen }), 200);
    };

    if (action === "reset_demo") {
      const rp = await tryReplay({ action: "reset_demo", gen: reqGen });
      if (rp.res) return rp.res;
      if (reqGen !== st.gen) return json({ error: "预览沙盒已被重置，请刷新页面后再试", conflict: true }, 409);
      const fresh = defaultPreviewState(Date.now(), st);
      const saved = await saveStateCasWithReceipt(env, fresh, rev, {
        gen: reqGen, reqId, action: "reset_demo", paramsHash: rp.paramsHash, outcome: { nextGen: fresh.gen },
      });
      if (!saved.ok) {
        const rec = await findReceipt(env.CNH_DB, reqGen, reqId);
        if (rec) return await replayFromRecord(rec, rp.paramsHash);
        return json({ error: "并发冲突，请刷新后重试重置", conflict: true }, 409);
      }
      const openL = withCardVer(fresh, fresh.listings.filter((x) => x.open));
      return json({
        ok: true, rev: saved.rev, gen: fresh.gen, resetToGen: fresh.gen, currentGen: fresh.gen,
        state: Object.assign({}, fresh, { listings: openL, stats: publicStats(fresh, openL) }),
      });
    }

    if (reqGen !== st.gen) {
      return json({ error: "预览沙盒已被重置，请刷新页面后继续操作", conflict: true }, 409);
    }

    if (action === "claim") {
      const wallet = strictAddr(body.wallet);
      if (!wallet) return json({ error: "请先输入或连接有效的 0x 钱包地址" }, 400);
      if (!Array.isArray(body.genesisIds) || body.genesisIds.length === 0 || body.genesisIds.length > 20) {
        return json({ error: "请显式传入 1～20 枚待领创世域名 tokenId 批次" }, 400);
      }
      const reqIds = [];
      const seenReq = new Set();
      for (const raw of body.genesisIds) {
        const id = canonTokenIdHex(raw);
        if (!id || seenReq.has(id)) return json({ error: "genesisIds 必须为不重复的有效 64 位十六进制 uint256 tokenId 字符串数组" }, 400);
        seenReq.add(id);
        reqIds.push(id);
      }
      const sortedIds = reqIds.slice().sort();
      const rp = await tryReplay({ wallet, genesisIds: sortedIds });
      if (rp.res) return rp.res;

      if (st.nextCardId + sortedIds.length - 1 > MAX_ID || st.stats.totalClaimed + sortedIds.length > Number.MAX_SAFE_INTEGER) {
        return json({ error: "卡牌 ID 或领取计数器已达安全上限，请重置预览沙盒" }, 507);
      }
      const chk = await checkWalletEligibility(u.origin, wallet, st, { requireGenesisSnap: true });
      if (!chk.ok) return json({ error: chk.error }, chk.status || 400);
      if (chk.genesisCount === 0) return json({ error: "该钱包未持有有效创世域名（普通域名不可领取空投）" }, 400);

      const byId = new Map(chk.genesis.map((g) => [g.id, g]));
      const targets = [];
      for (const id of sortedIds) {
        const g = byId.get(id);
        if (!g) return json({ error: "所选创世域名不属于该钱包或未通过创世快照核验" }, 403);
        if (g.claimed || st.claimedGenesis[g.id]) return json({ error: "创世 #" + g.no + " 已领取过空投（每枚创世终身限领 1 次）" }, 400);
        targets.push(g);
      }

      const minted = [];
      for (const g of targets) {
        if (st.claimedGenesis[g.id]) return json({ error: "创世 #" + g.no + " 重复领取拦截" }, 409);
        const z = pickRandomZodiac();
        const cardId = st.nextCardId++;
        const card = {
          cardId, ver: 1, synthetic: false, owner: wallet, genesisId: g.id, genesisNo: g.no, genesisLabel: g.label,
          zodiac: z.key, sign: null, patronus: null, renameCredits: 1, renameUsed: false, renamedTo: "",
          claimedAt: Date.now(), listedOrderId: 0,
        };
        st.claimedGenesis[g.id] = cardId;
        st.cards.unshift(card);
        st.stats.totalClaimed = Number(st.stats.totalClaimed || 0) + 1;
        minted.push(Object.assign({}, card));
      }
      const openL = st.listings.filter((x) => x.open);
      return await commit({ ok: true, minted, cards: st.cards, stats: publicStats(st, openL) }, { minted }, rp.paramsHash);
    }

    if (action === "awaken") {
      const cardId = strictPosInt(body.cardId, MAX_ID);
      const signKey = strictStr(body.sign);
      const expectedOwner = strictAddr(body.expectedOwner);
      const expectedCardVer = strictPosInt(body.expectedCardVer, MAX_CARD_VER);
      if (!cardId || !signKey || !isValidSignKey(signKey.toLowerCase())) return json({ error: "请选择有效的卡牌与十二星座" }, 400);
      if (!expectedOwner || !expectedCardVer) return json({ error: "缺少卡牌持有者或版本前置校验参数" }, 400);
      const sKey = signKey.toLowerCase();

      const rp = await tryReplay({ cardId, sign: sKey, expectedOwner, expectedCardVer });
      if (rp.res) return rp.res;

      const ownedChk = requireOwnedCard(st, cardId, expectedOwner, expectedCardVer, 1);
      if (!ownedChk.ok) return ownedChk.res;
      const card = ownedChk.card;
      if (card.sign && isValidSignKey(card.sign)) return json({ error: "该生肖卡已点亮「" + SIGN_MAP[card.sign].name + "」，不可重复点亮" }, 400);
      const patronus = buildPatronus(card.zodiac, sKey);
      if (!patronus) return json({ error: "生肖与星座组合无效" }, 400);
      card.sign = sKey;
      card.patronus = patronus;
      card.awakenedAt = Date.now();
      card.ver = (card.ver || 1) + 1;
      const snap = Object.assign({}, card);
      return await commit({ ok: true, card: snap, cards: st.cards }, { card: snap }, rp.paramsHash);
    }

    if (action === "rename") {
      const cardId = strictPosInt(body.cardId, MAX_ID);
      const genesisNo = strictPosInt(body.genesisNo, 10000);
      const expectedOwner = strictAddr(body.expectedOwner);
      const expectedCardVer = strictPosInt(body.expectedCardVer, MAX_CARD_VER);
      const newLabelRaw = strictStr(body.newLabel);
      const reqGenesisId = body.genesisId === undefined || body.genesisId === "" ? "" : canonTokenIdHex(body.genesisId);
      const expFeeDai = parseStrictIntFee(body.expectedFeeDai);
      if (!cardId || !genesisNo || !newLabelRaw || !expectedOwner || !expectedCardVer || expFeeDai === null || (body.genesisId !== undefined && body.genesisId !== "" && !reqGenesisId)) {
        return json({ error: "改名参数或预期费用格式无效" }, 400);
      }
      const sc = scanDomainLabel(newLabelRaw);
      if (!sc.ok) return json({ error: sc.error }, 400);
      const rp = await tryReplay({ cardId, genesisNo, genesisId: reqGenesisId, newLabel: sc.clean, expectedOwner, expectedCardVer, expectedFeeDai: expFeeDai });
      if (rp.res) return rp.res;

      const chk = validateGenesisRename(sc.clean, { isGenesis: true, genesisNo });
      if (!chk.ok) return json({ error: chk.error }, 400);
      const actualFeeDai = Number(chk.feeDai == null ? 0 : chk.feeDai);
      if (!Number.isSafeInteger(actualFeeDai) || actualFeeDai < 0) {
        return json({ error: "服务端改名费用规则计算异常" }, 500);
      }
      if (expFeeDai !== actualFeeDai) {
        return json({ error: "改名费用报价与当前规则不一致（需 " + actualFeeDai + " DAI），请刷新确认后再试", conflict: true, feeDai: actualFeeDai }, 409);
      }
      const ownedChk = requireOwnedCard(st, cardId, expectedOwner, expectedCardVer, 1);
      if (!ownedChk.ok) return ownedChk.res;
      const card = ownedChk.card;
      if (!card.sign || !isValidSignKey(card.sign)) return json({ error: "请先点亮十二星座唤醒守护神后再改名" }, 400);
      if (card.renameCredits !== 1 || card.renameUsed !== false) return json({ error: "该生肖卡改名权已使用或额度无效" }, 400);

      const elig = await checkWalletEligibility(u.origin, card.owner, st, { requireGenesisSnap: true });
      if (!elig.ok) return json({ error: elig.error }, elig.status || 400);
      const targetGen = elig.genesis.find((g) => g.no === genesisNo && (!reqGenesisId || g.id === reqGenesisId));
      if (!targetGen) return json({ error: "该创世域名无效、已销毁、被盗或不属于当前卡牌持有钱包" }, 403);
      if (!targetGen.label || !normLabel(targetGen.displayLabel)) {
        return json({ error: "目标创世域名缺少有效标签数据，无法执行改名" }, 503);
      }

      if (chk.label === normLabel(targetGen.displayLabel)) {
        return json({ error: "新名称与当前有效名称相同，无需消耗改名权" }, 400);
      }
      const existingRen = st.renames[String(targetGen.no)];
      if (existingRen && canonTokenIdHex(existingRen.genesisId) !== targetGen.id) {
        return json({ error: "该创世编号已绑定其他链上 tokenId 的改名记录，已拒绝覆盖", conflict: true }, 409);
      }
      // 沙盒内重名校验 + 全链 AilgnsNames 合约权威全局唯一性查重（fail-closed 503）
      const dupRename = Object.values(st.renames || {}).find((r) => r && !(r.genesisNo === targetGen.no && canonTokenIdHex(r.genesisId) === targetGen.id) && normLabel(r.newLabel) === chk.label);
      if (dupRename) return json({ error: "「" + chk.fullName + "」已被创世 #" + dupRename.genesisNo + " 抢先占用，请换一个名称" }, 400);
      const dupOtherGen = elig.genesis.find((g) => g.no !== targetGen.no && (normLabel(g.displayLabel) === chk.label || normLabel(g.label) === chk.label));
      if (dupOtherGen) return json({ error: "「" + chk.fullName + "」与当前持有的创世 #" + dupOtherGen.no + " 重名，请换一个名称" }, 400);
      const dupNorm = elig.normal.find((n) => normLabel(n.label) === chk.label);
      if (dupNorm) return json({ error: "「" + chk.fullName + "」已被已有普通域名占用，请换一个名称" }, 400);

      const globalAvail = await checkGlobalOnChainAvailability(chk.label, targetGen.id);
      if (!globalAvail.ok) return json({ error: "链上全局域名唯一性核验服务暂不可用，请稍后重试" }, 503);
      if (!globalAvail.available) return json({ error: "「" + chk.fullName + "」已在 Anubis 链上被其他钱包注册占用，请换一个名称" }, 400);
      if (!targetGen.renamed && globalAvail.sameAsTarget) {
        return json({ error: "「" + chk.fullName + "」即该创世域名当前链上原名，无需消耗改名权" }, 400);
      }

      card.renameCredits = 0;
      card.renameUsed = true;
      card.renamedTo = chk.label;
      card.renamedGenesisNo = targetGen.no;
      card.ver = (card.ver || 1) + 1;
      const rec = {
        genesisNo: targetGen.no, genesisId: targetGen.id,
        oldLabel: targetGen.displayLabel, origChainLabel: targetGen.label,
        newLabel: chk.label, fullName: chk.fullName, feeDai: chk.feeDai, tier: chk.tier, tierLabel: chk.tierLabel,
        cardId: card.cardId, zodiac: card.zodiac, sign: card.sign,
        patronus: card.patronus || buildPatronus(card.zodiac, card.sign), at: Date.now(),
      };
      st.renames[String(targetGen.no)] = rec;
      const cardSnap = Object.assign({}, card);
      return await commit({ ok: true, rename: rec, card: cardSnap, cards: st.cards, renames: st.renames }, { rename: rec, card: cardSnap }, rp.paramsHash);
    }

    if (action === "list") {
      const cardId = strictPosInt(body.cardId, MAX_ID);
      const expectedOwner = strictAddr(body.expectedOwner);
      const expectedCardVer = strictPosInt(body.expectedCardVer, MAX_CARD_VER);
      const bd = strictBreakdown(body.priceDai);
      if (!cardId || !expectedOwner || !expectedCardVer || !bd) {
        return json({ error: "挂单参数或价格无效（最低 0.01 DAI，最多 2 位小数）" }, 400);
      }
      const rp = await tryReplay({ cardId, expectedOwner, expectedCardVer, priceUnits: String(bd.priceUnits) });
      if (rp.res) return rp.res;

      if (st.nextOrderId > MAX_ID) return json({ error: "挂单 ID 计数器已达安全上限，请重置预览沙盒" }, 507);
      const ownedChk = requireOwnedCard(st, cardId, expectedOwner, expectedCardVer, 2);
      if (!ownedChk.ok) return ownedChk.res;
      const card = ownedChk.card;
      const orderId = st.nextOrderId++;
      card.listedOrderId = orderId;
      card.ver = (card.ver || 1) + 1;
      const listing = {
        orderId, cardId: card.cardId, cardVer: card.ver, genesisNo: card.genesisNo, zodiac: card.zodiac, sign: card.sign,
        renameCredits: card.renameCredits, renameUsed: card.renameUsed, renamedTo: card.renamedTo || "",
        priceDai: bd.priceDai, seller: card.owner, sellerName: "站长测试钱包", listedAt: Date.now(), open: true, isMine: true,
      };
      st.listings.unshift(listing);
      const openL = withCardVer(st, st.listings.filter((x) => x.open));
      const lstSnap = Object.assign({}, listing);
      return await commit({ ok: true, listing: lstSnap, listings: openL, cards: st.cards, stats: publicStats(st, openL) }, { listing: lstSnap }, rp.paramsHash);
    }

    if (action === "cancel") {
      const orderId = strictPosInt(body.orderId, MAX_ID);
      const expectedSeller = strictAddr(body.expectedSeller);
      if (!orderId || !expectedSeller) return json({ error: "撤单参数无效" }, 400);

      const rp = await tryReplay({ orderId, expectedSeller });
      if (rp.res) return rp.res;

      const lst = st.listings.find((x) => x.orderId === orderId && x.open);
      if (!lst) return json({ error: "该挂单已成交或不存在" }, 404);
      if (!lst.isMine || lst.seller !== expectedSeller) return json({ error: "只能撤回当前卖家自己挂出的订单" }, 403);
      const card = st.cards.find((c) => c.cardId === lst.cardId);
      if (!card || card.listedOrderId !== lst.orderId || card.owner !== expectedSeller) {
        return json({ error: "挂单与卡牌托管状态不一致，请刷新重试", conflict: true }, 409);
      }
      if ((card.ver || 1) + 1 > MAX_CARD_VER) return json({ error: "卡牌版本已达上限" }, 507);
      lst.open = false;
      card.listedOrderId = 0;
      card.ver = (card.ver || 1) + 1;
      const openL = withCardVer(st, st.listings.filter((x) => x.open));
      return await commit(
        { ok: true, orderId, cardId: card.cardId, listings: openL, cards: st.cards, stats: publicStats(st, openL) },
        { orderId, cardId: card.cardId },
        rp.paramsHash
      );
    }

    if (action === "buy") {
      const orderId = strictPosInt(body.orderId, MAX_ID);
      const buyer = strictAddr(body.buyer);
      if (!orderId || !buyer) return json({ error: "请提供有效的挂单号与买家 0x 钱包地址" }, 400);
      const expBd = (typeof body.expectedPriceDai === "number" || typeof body.expectedPriceDai === "string") ? strictBreakdown(body.expectedPriceDai) : null;
      const expTotalUnits = parseStrictTotalUnits(body.expectedTotalDai);
      const expSeller = strictAddr(body.expectedSeller);
      const expCardId = strictPosInt(body.expectedCardId, MAX_ID);
      const expCardVer = strictPosInt(body.expectedCardVer, MAX_CARD_VER);
      if (!expBd || expTotalUnits === null || !expSeller || !expCardId || !expCardVer) {
        return json({ error: "缺少或无效的买家确认报价/卖家/卡牌编号与版本前置参数" }, 400);
      }

      const rp = await tryReplay({
        orderId, buyer,
        expectedPriceUnits: String(expBd.priceUnits),
        expectedTotalUnits: expTotalUnits.toString(),
        expectedSeller: expSeller,
        expectedCardId: expCardId,
        expectedCardVer: expCardVer,
      });
      if (rp.res) return rp.res;

      const now = Date.now();
      const prep = prepareOrderSettlement(st, orderId, buyer, now, 404);
      if (!prep.ok) return json(prep.conflict ? { error: prep.error, conflict: true } : { error: prep.error }, prep.status);
      const curCard = st.cards.find((c) => c.cardId === prep.lst.cardId);
      const curCardVer = curCard ? (curCard.ver == null ? 1 : curCard.ver) : 1;
      const lstCardVerMismatch = !!(curCard && prep.lst.cardVer != null && curCardVer !== prep.lst.cardVer);
      if (
        prep.lst.cardId !== expCardId ||
        prep.bd.priceUnits !== expBd.priceUnits ||
        BigInt(prep.bd.buyerTotalUnits) !== expTotalUnits ||
        String(prep.lst.seller || "").toLowerCase() !== expSeller ||
        curCardVer !== expCardVer ||
        lstCardVerMismatch
      ) {
        return json({ error: "订单报价或卡牌权益状态已变更，请刷新确认后再买", conflict: true }, 409);
      }

      const { owned, trade } = applyOrderSettlement(st, prep, buyer, now);
      st.stats.totalVolumeUnits = (BigInt(st.stats.totalVolumeUnits) + BigInt(prep.bd.priceUnits)).toString();
      st.stats.totalFeeUnits = (BigInt(st.stats.totalFeeUnits) + BigInt(prep.bd.feeUnits)).toString();
      const openL = withCardVer(st, st.listings.filter((x) => x.open));
      const cardSnap = Object.assign({}, owned);
      return await commit(
        { ok: true, trade, card: cardSnap, listings: openL, cards: st.cards, trades: st.trades.slice(0, 20), stats: publicStats(st, openL) },
        { trade, card: cardSnap },
        rp.paramsHash
      );
    }

    if (action === "sweep") {
      if (!Array.isArray(body.orderIds) || body.orderIds.length < 1 || body.orderIds.length > 10) {
        return json({ error: "批量扫货须显式传入 1～10 笔不重复挂单号" }, 400);
      }
      const buyer = strictAddr(body.buyer);
      if (!buyer) return json({ error: "请提供有效的买家 0x 钱包地址" }, 400);
      const ids = [];
      const seen = new Set();
      for (const raw of body.orderIds) {
        const n = strictPosInt(raw, MAX_ID);
        if (!n || seen.has(n)) return json({ error: "orderIds 必须为不重复的正整数数组" }, 400);
        seen.add(n);
        ids.push(n);
      }
      const sortedIds = ids.slice().sort((a, b) => a - b);
      const rp = await tryReplay({ orderIds: sortedIds, buyer });
      if (rp.res) return rp.res;

      const now = Date.now();
      const plan = [];
      for (const id of sortedIds) {
        const prep = prepareOrderSettlement(st, id, buyer, now, 409);
        if (!prep.ok) return json(prep.conflict ? { error: prep.error, conflict: true } : { error: prep.error }, prep.status);
        plan.push(prep);
      }

      let sumPriceU = 0n, sumFeeU = 0n, sumTotalU = 0n;
      const batchTrades = [];
      for (const item of plan) {
        const { trade } = applyOrderSettlement(st, item, buyer, now);
        batchTrades.push(trade);
        sumPriceU += BigInt(item.bd.priceUnits);
        sumFeeU += BigInt(item.bd.feeUnits);
        sumTotalU += BigInt(item.bd.buyerTotalUnits);
      }
      st.stats.totalVolumeUnits = (BigInt(st.stats.totalVolumeUnits) + sumPriceU).toString();
      st.stats.totalFeeUnits = (BigInt(st.stats.totalFeeUnits) + sumFeeU).toString();
      const openL = withCardVer(st, st.listings.filter((x) => x.open));
      const pStr = sumPriceU.toString(), fStr = sumFeeU.toString(), tStr = sumTotalU.toString();
      return await commit(
        Object.assign({ ok: true, count: plan.length, tradesExecuted: batchTrades }, formatSweepTotals(pStr, fStr, tStr), {
          cards: st.cards, listings: openL, trades: st.trades.slice(0, 20), stats: publicStats(st, openL),
        }),
        { count: plan.length, trades: batchTrades, sumPriceUnits: pStr, sumFeeUnits: fStr, sumTotalUnits: tStr },
        rp.paramsHash
      );
    }

    return json({ error: "不支持的操作类型" }, 400);
  } catch (e) {
    const status = e instanceof StorageError ? e.status : 500;
    return json({ error: (e && e.message) || "服务内部错误" }, status);
  }
}
