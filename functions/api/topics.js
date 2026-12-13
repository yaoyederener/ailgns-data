// 🔥 热点话题轻预测盘口接口（Anubis 链 6714 · AilgnsTopicMarkets · DAI / AiLGNS / LGNS 三币非托管 Pari-Mutuel）
// GET  /api/topics?a=<钱包>&cursor=<startId>&limit=<n>&id=<marketId>&myCursor=<startId>
//      → 链上实时盘口 + 赔率 + 奖池估值 + 全字段 topicHash/proofHash 哈希核验 + 可续查至 ID 1 的全历史个人持仓
// POST /api/topics
//      → 仅认 OPERATOR 或 OWNER 的 EIP-191 签名（绑定链 ID 6714 + 合约地址 + payload keccak256 + ±120s 时间窗 + 单键原子幂等写入）
import { batch } from "../../lib/fast.js";
import { keccak256, recoverAddress } from "../../lib/evmsig.js";

export const CHAIN_ID = 6714;
export const TOPIC_CONTRACT = "0xa5cadd70dca00c5a91631d4550b1ca6234019314";
export const TOPIC_OPERATOR = "0xa546b66fcb4da55274ab909c46a4256474693f43";
export const TOPIC_OWNER = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";

const DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
const AILGNS = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
const LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
const AIL_PAIR = "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0";
const LGNS_PAIR = "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0";

const SEL_MARKETS_COUNT = "0x1e8b5708";
const SEL_GET_MARKET = "0xeb44fdd3";
const SEL_GET_PAGE = "0x4cf6ad48";
const SEL_USER_POS = "0x869da9db";
const SEL_GET_RESERVES = "0x0902f1ac";

const ZERO32 = "0x" + "0".repeat(64);
const HEX_RE = /^[0-9a-f]+$/i;
const EMERGENCY_DELAY = 86400;
const PAGE_SIZE = 30;
const MY_SCAN_BATCH = 200;
const CACHE_URL = "https://topics.internal/state-v3";
const VALID_CATS = new Set(["community", "crypto", "x"]);

const TOKEN_INFO = {
  [DAI]: { sym: "DAI", dec: 18, minBet: 1, maxBet: 2000, quick: [1, 5, 10, 20, 50], icon: "icons/tokens/dai.png" },
  [AILGNS]: { sym: "AiLGNS", dec: 18, minBet: 0.001, maxBet: 5, quick: [0.001, 0.005, 0.01, 0.05, 0.1], icon: "icons/tokens/ailgns.png" },
  [LGNS]: { sym: "LGNS", dec: 9, minBet: 5, maxBet: 50000, quick: [5, 20, 50, 200, 500], icon: "icons/tokens/lgns.png" },
};

const json = (o, s, cc) =>
  Response.json(o, { status: s || 200, headers: { "cache-control": cc || "no-store" } });

const hexOf = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const pad64 = (n) => BigInt(n).toString(16).padStart(64, "0");
const padAddr = (a) => String(a || "").toLowerCase().replace(/^0x/, "").padStart(64, "0");

function safeStr(v, maxLen) {
  return String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, maxLen);
}

function safeUrl(v) {
  const s = safeStr(v, 360);
  if (!s) return "";
  if (/^https:\/\/[^\s"'<>]+$/i.test(s) || /^#\/scan\/[0-9a-zA-Z/_-]+$/.test(s)) return s;
  return "";
}

function canonicalJson(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(v).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(v[k])).join(",") + "}";
}

function keccakObj(obj) {
  return "0x" + hexOf(keccak256(new TextEncoder().encode(canonicalJson(obj))));
}

// 全语义链上承诺哈希：覆盖所有影响用户下注方向与判定规则的展示及多语字段（杜绝方向颠倒或译文不一致）
function computeTopicHash(meta) {
  if (!meta || typeof meta !== "object") return "";
  const core = {
    v: 2,
    cat: meta.cat || "",
    title: meta.title || "",
    titleEn: meta.titleEn || "",
    titleKo: meta.titleKo || "",
    rule: meta.rule || "",
    ruleEn: meta.ruleEn || "",
    ruleKo: meta.ruleKo || "",
    yesLabel: meta.yesLabel || "",
    noLabel: meta.noLabel || "",
    sourceLabel: meta.sourceLabel || "",
    sourceUrl: meta.sourceUrl || "",
    resolveTime: Number(meta.resolveTime) || 0,
    spec: meta.spec || {},
  };
  return keccakObj(core);
}

function computeProofHash(proof) {
  if (!proof || typeof proof !== "object") return "";
  const core = {
    actualValue: proof.actualValue || "",
    summary: proof.summary || "",
    sourceUrl: proof.sourceUrl || "",
    verifiedAt: Number(proof.verifiedAt) || 0,
  };
  return keccakObj(core);
}

function fromUnits(wei, dec) {
  const b = BigInt(wei || 0n);
  if (b <= 0n) return 0;
  const scale = dec === 9 ? 10n ** 3n : 10n ** 12n;
  return Number(b / scale) / 1e6;
}

function wordAt(hexStr, byteOffset) {
  if (byteOffset < 0 || byteOffset % 32 !== 0) return "";
  const start = byteOffset * 2;
  if (start + 64 > hexStr.length) return "";
  return hexStr.slice(start, start + 64);
}

function safeUint(wordHex) {
  if (!wordHex || wordHex.length !== 64 || !HEX_RE.test(wordHex)) return null;
  const v = BigInt("0x" + wordHex);
  if (v > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(v);
}

function decodeMarketStruct(hexStr, baseByteOffset) {
  if (!hexStr || !HEX_RE.test(hexStr)) return null;
  const words = [];
  for (let i = 0; i < 17; i++) {
    const w = wordAt(hexStr, baseByteOffset + i * 32);
    if (w.length !== 64) return null;
    words.push(w);
  }
  const createdAt = safeUint(words[4]);
  const betCloseTime = safeUint(words[5]);
  const resolveTime = safeUint(words[6]);
  const resolvedAt = safeUint(words[7]);
  const status = safeUint(words[8]);
  const yesBettors = safeUint(words[10]);
  const noBettors = safeUint(words[11]);
  if (
    createdAt === null || betCloseTime === null || resolveTime === null ||
    resolvedAt === null || status === null || yesBettors === null || noBettors === null
  ) {
    return null;
  }
  return {
    token: ("0x" + words[0].slice(24)).toLowerCase(),
    topicHash: "0x" + words[1].toLowerCase(),
    proofHash: "0x" + words[2].toLowerCase(),
    creator: ("0x" + words[3].slice(24)).toLowerCase(),
    createdAt,
    betCloseTime,
    resolveTime,
    resolvedAt,
    status,
    hasExternalBet: BigInt("0x" + words[9]) !== 0n,
    yesBettors,
    noBettors,
    yesPoolWei: BigInt("0x" + words[12]),
    noPoolWei: BigInt("0x" + words[13]),
    distributableWei: BigInt("0x" + words[14]),
    feeWei: BigInt("0x" + words[15]),
    claimedWei: BigInt("0x" + words[16]),
  };
}

function decodeMarketsPage(resHex) {
  if (!resHex || typeof resHex !== "string" || !resHex.startsWith("0x")) return null;
  const raw = resHex.slice(2);
  const totalBytes = raw.length / 2;
  if (raw.length < 128 || raw.length % 64 !== 0 || !HEX_RE.test(raw)) return null;

  const idsOff = safeUint(wordAt(raw, 0));
  const listOff = safeUint(wordAt(raw, 32));
  if (idsOff === null || listOff === null || idsOff < 64 || listOff < 64 || idsOff % 32 !== 0 || listOff % 32 !== 0) {
    return null;
  }
  const idsLen = safeUint(wordAt(raw, idsOff));
  const listLen = safeUint(wordAt(raw, listOff));
  if (idsLen === null || listLen === null || idsLen !== listLen || idsLen > 50) return null;

  // 严格校验动态数组区间边界与互不重叠
  const idsEnd = idsOff + 32 + idsLen * 32;
  const listEnd = listOff + 32 + listLen * 17 * 32;
  if (idsEnd > totalBytes || listEnd > totalBytes) return null;
  const overlap = idsOff < listEnd && listOff < idsEnd;
  if (overlap) return null;

  const out = [];
  for (let i = 0; i < idsLen; i++) {
    const id = safeUint(wordAt(raw, idsOff + 32 + i * 32));
    const m = decodeMarketStruct(raw, listOff + 32 + i * 17 * 32);
    if (id === null || id <= 0 || !m || !m.createdAt) return null;
    out.push({ id, m });
  }
  return out;
}

function decodeUserPosition(resHex, dec) {
  if (!resHex || typeof resHex !== "string" || !resHex.startsWith("0x") || resHex.length !== 2 + 256) {
    return { yes: 0, no: 0, claimed: false, claimable: 0, yesWei: "0", noWei: "0", claimableWei: "0", error: true };
  }
  const raw = resHex.slice(2);
  if (!HEX_RE.test(raw)) {
    return { yes: 0, no: 0, claimed: false, claimable: 0, yesWei: "0", noWei: "0", claimableWei: "0", error: true };
  }
  const yesWei = BigInt("0x" + raw.slice(0, 64));
  const noWei = BigInt("0x" + raw.slice(64, 128));
  const isClaimed = BigInt("0x" + raw.slice(128, 192)) !== 0n;
  const claimableWei = BigInt("0x" + raw.slice(192, 256));
  return {
    yes: fromUnits(yesWei, dec),
    no: fromUnits(noWei, dec),
    claimed: isClaimed,
    claimable: fromUnits(claimableWei, dec),
    yesWei: yesWei.toString(),
    noWei: noWei.toString(),
    claimableWei: claimableWei.toString(),
    error: false,
  };
}

function parsePairPrice(resHex, d0) {
  if (!resHex || resHex.length < 130) return 0;
  const w = resHex.slice(2);
  if (!HEX_RE.test(w.slice(0, 128))) return 0;
  const r0 = BigInt("0x" + w.slice(0, 64));
  const r1 = BigInt("0x" + w.slice(64, 128));
  if (r0 <= 0n || r1 <= 0n) return 0;
  if (d0 === 9) return Number((r1 * 1000000n) / (r0 * 10n ** 9n)) / 1e6;
  return Number((r1 * 1000000n) / r0) / 1e6;
}

function buildMarketView(id, m, meta, proofRec, prices, nowSec) {
  const ti = TOKEN_INFO[m.token];
  if (!ti) return null;

  const yesPool = fromUnits(m.yesPoolWei, ti.dec);
  const noPool = fromUnits(m.noPoolWei, ti.dec);
  const totalPool = yesPool + noPool;
  const distributable = fromUnits(m.distributableWei, ti.dec);
  const feeCollected = fromUnits(m.feeWei, ti.dec);
  const totalClaimed = fromUnits(m.claimedWei, ti.dec);

  const px = ti.sym === "DAI" ? 1 : ti.sym === "AiLGNS" ? (prices.ailgns || 0) : (prices.lgns || 0);
  const usdPool = Math.round(totalPool * px * 100) / 100;

  let yesPct = 50;
  let noPct = 50;
  if (totalPool > 0) {
    yesPct = Math.max(1, Math.min(99, Math.round((yesPool / totalPool) * 100)));
    noPct = 100 - yesPct;
  }

  const feeIfYes = Math.min(totalPool * 0.05, noPool);
  const feeIfNo = Math.min(totalPool * 0.05, yesPool);
  const yesMult = yesPool > 0 ? Math.max(1, Math.floor(((totalPool - feeIfYes) / yesPool) * 100) / 100) : 0;
  const noMult = noPool > 0 ? Math.max(1, Math.floor(((totalPool - feeIfNo) / noPool) * 100) / 100) : 0;

  let statusKey = "open";
  if (m.status === 1) statusKey = "yes";
  else if (m.status === 2) statusKey = "no";
  else if (m.status === 3) statusKey = "cancelled";
  else if (nowSec >= m.resolveTime + EMERGENCY_DELAY) statusKey = "expired";
  else if (nowSec >= m.betCloseTime) statusKey = "locked";

  // 严格重算并核验链上全语义 topicHash（覆盖 yesLabel/noLabel 与全部多语题面规则）
  const metaVerified = !!(
    meta &&
    meta.title &&
    Number(meta.resolveTime) === m.resolveTime &&
    computeTopicHash(meta) === m.topicHash
  );

  const cat = metaVerified && VALID_CATS.has(meta.cat) ? meta.cat : "community";
  const isPriceCat = cat === "crypto";
  const yesLabel = metaVerified ? (safeStr(meta.yesLabel, 12) || (isPriceCat ? "看涨" : "会")) : "会";
  const noLabel = metaVerified ? (safeStr(meta.noLabel, 12) || (isPriceCat ? "看跌" : "不会")) : "不会";

  const proofVerified = !!(
    m.status !== 0 &&
    m.proofHash !== ZERO32 &&
    proofRec &&
    computeProofHash(proofRec) === m.proofHash
  );

  return {
    id,
    token: m.token,
    sym: ti.sym,
    dec: ti.dec,
    icon: ti.icon,
    minBet: ti.minBet,
    maxBet: ti.maxBet,
    quick: ti.quick,
    status: m.status,
    statusKey,
    metaVerified,
    proofVerified,
    hasExternalBet: m.hasExternalBet,
    yesBettors: m.yesBettors,
    noBettors: m.noBettors,
    bettors: m.yesBettors + m.noBettors,
    yesPool,
    noPool,
    totalPool,
    yesPoolWei: m.yesPoolWei.toString(),
    noPoolWei: m.noPoolWei.toString(),
    distributable,
    feeCollected,
    totalClaimed,
    usdPool,
    yesPct,
    noPct,
    yesMult,
    noMult,
    createdAt: m.createdAt,
    betCloseTime: m.betCloseTime,
    resolveTime: m.resolveTime,
    resolvedAt: m.resolvedAt,
    topicHash: m.topicHash,
    proofHash: m.proofHash,
    cat,
    yesLabel,
    noLabel,
    title: metaVerified ? safeStr(meta.title, 140) : ("链上盘口 #" + id + "（元数据核验中）"),
    titleEn: metaVerified ? safeStr(meta.titleEn, 160) : "",
    titleKo: metaVerified ? safeStr(meta.titleKo, 160) : "",
    rule: metaVerified ? safeStr(meta.rule, 420) : "该盘口链上哈希与描述待同步核验，暂不支持新下注（已有持仓可正常领奖或退款）。",
    ruleEn: metaVerified ? safeStr(meta.ruleEn, 460) : "",
    ruleKo: metaVerified ? safeStr(meta.ruleKo, 460) : "",
    sourceLabel: (metaVerified && safeStr(meta.sourceLabel, 48)) || "Anubis 链上数据",
    sourceUrl: (metaVerified && safeUrl(meta.sourceUrl)) || ("#/scan/address/" + TOPIC_CONTRACT),
    proof: proofVerified ? {
      summary: safeStr(proofRec.summary, 280),
      actualValue: safeStr(proofRec.actualValue, 80),
      sourceUrl: safeUrl(proofRec.sourceUrl),
      verifiedAt: Number(proofRec.verifiedAt) || 0,
      txHash: /^0x[0-9a-f]{64}$/i.test(String(proofRec.txHash || "")) ? String(proofRec.txHash).toLowerCase() : "",
    } : null,
  };
}

async function fetchMarketsRange(startId, limit, kv, prices, nowSec) {
  if (startId <= 0 || limit <= 0) return { markets: [], nextCursor: 0, kvDegraded: false };
  const data = SEL_GET_PAGE + pad64(startId) + pad64(Math.min(limit, 50));
  const [pageHex] = await batch([["eth_call", [{ to: TOPIC_CONTRACT, data }, "latest"]]]);
  const rawRows = decodeMarketsPage(pageHex);
  if (!rawRows) throw new Error("ABI decode failed");

  let metas = [];
  let proofs = [];
  let kvDegraded = false;
  if (kv && rawRows.length) {
    [metas, proofs] = await Promise.all([
      Promise.all(rawRows.map((r) => kv.get("topics:m:" + r.id, "json").catch(() => { kvDegraded = true; return null; }))),
      Promise.all(rawRows.map((r) => (r.m.status !== 0 ? kv.get("topics:p:" + r.id, "json").catch(() => { kvDegraded = true; return null; }) : Promise.resolve(null)))),
    ]);
  }
  const markets = [];
  let minSeenId = startId + 1;
  for (let i = 0; i < rawRows.length; i++) {
    if (rawRows[i].id < minSeenId) minSeenId = rawRows[i].id;
    const view = buildMarketView(rawRows[i].id, rawRows[i].m, metas[i], proofs[i], prices, nowSec);
    if (view) markets.push(view);
  }
  // 严格按原始链上 rawRows 最小 ID 推进游标，不因过滤提前终止分页
  const nextCursor = rawRows.length > 0 && minSeenId > 1 ? minSeenId - 1 : 0;
  return { markets, nextCursor, kvDegraded };
}

async function loadHeadState(kv) {
  const [cntHex, ailRes, lgnsRes] = await batch([
    ["eth_call", [{ to: TOPIC_CONTRACT, data: SEL_MARKETS_COUNT }, "latest"]],
    ["eth_call", [{ to: AIL_PAIR, data: SEL_GET_RESERVES }, "latest"]],
    ["eth_call", [{ to: LGNS_PAIR, data: SEL_GET_RESERVES }, "latest"]],
  ]);
  const totalCount = cntHex && cntHex !== "0x" ? safeUint(cntHex.slice(2).padStart(64, "0")) || 0 : 0;
  const prices = {
    dai: 1,
    ailgns: parsePairPrice(ailRes, 18),
    lgns: parsePairPrice(lgnsRes, 9),
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const page = totalCount > 0 ? await fetchMarketsRange(totalCount, PAGE_SIZE, kv, prices, nowSec) : { markets: [], nextCursor: 0, kvDegraded: false };

  let openCount = 0;
  let resolvedCount = 0;
  let totalUsd = 0;
  const byToken = { DAI: 0, AiLGNS: 0, LGNS: 0 };
  for (const x of page.markets) {
    if (x.status === 0 && x.statusKey !== "expired") openCount += 1;
    else resolvedCount += 1;
    totalUsd += x.usdPool;
    if (byToken[x.sym] !== undefined) byToken[x.sym] += x.totalPool;
  }

  return {
    contract: TOPIC_CONTRACT,
    operator: TOPIC_OPERATOR,
    feeRecipient: TOPIC_OWNER,
    feeBps: 500,
    totalCount,
    nextCursor: page.nextCursor,
    kvDegraded: page.kvDegraded,
    openCount,
    resolvedCount,
    totalUsd: Math.round(totalUsd * 100) / 100,
    byToken,
    prices,
    markets: page.markets,
    at: Date.now(),
  };
}

async function scanWalletPositions(a, startId, kv, prices, headMarkets) {
  const headById = {};
  for (const m of headMarkets || []) headById[m.id] = m;
  const endId = Math.max(1, startId - MY_SCAN_BATCH + 1);
  const ids = [];
  for (let id = startId; id >= endId; id--) ids.push(id);

  const posMap = {};
  let posErrors = 0;
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    const resList = await batch(
      chunk.map((id) => ["eth_call", [{ to: TOPIC_CONTRACT, data: SEL_USER_POS + pad64(id) + padAddr(a) }, "latest"]])
    );
    for (let k = 0; k < chunk.length; k++) posMap[chunk[k]] = resList[k];
  }

  const missingHeldIds = [];
  const failedIds = [];
  let kvDegraded = false;
  for (const m of headMarkets || []) {
    if (posMap[m.id] === undefined) {
      posErrors += 1;
      failedIds.push(m.id);
      continue;
    }
    const pos = decodeUserPosition(posMap[m.id], m.dec);
    if (pos.error) {
      posErrors += 1;
      failedIds.push(m.id);
    }
    m.me = pos;
  }
  for (const id of ids) {
    if (headById[id]) continue;
    const pHex = posMap[id];
    if (!pHex || typeof pHex !== "string" || pHex.length !== 258 || !HEX_RE.test(pHex.slice(2))) {
      posErrors += 1;
      failedIds.push(id);
      continue;
    }
    const raw = pHex.slice(2);
    if (BigInt("0x" + raw.slice(0, 64)) > 0n || BigInt("0x" + raw.slice(64, 128)) > 0n) {
      missingHeldIds.push(id);
    }
  }

  const extraMarkets = [];
  if (missingHeldIds.length) {
    const nowSec = Math.floor(Date.now() / 1000);
    const mHexList = await batch(
      missingHeldIds.map((id) => ["eth_call", [{ to: TOPIC_CONTRACT, data: SEL_GET_MARKET + pad64(id) }, "latest"]])
    );
    const [metas, proofs] = kv
      ? await Promise.all([
          Promise.all(missingHeldIds.map((id) => kv.get("topics:m:" + id, "json").catch(() => { kvDegraded = true; return null; }))),
          Promise.all(missingHeldIds.map((id) => kv.get("topics:p:" + id, "json").catch(() => { kvDegraded = true; return null; }))),
        ])
      : [[], []];
    for (let i = 0; i < missingHeldIds.length; i++) {
      const id = missingHeldIds[i];
      const mHex = mHexList[i];
      if (!mHex || !mHex.startsWith("0x")) {
        posErrors += 1;
        failedIds.push(id);
        continue;
      }
      const mStruct = decodeMarketStruct(mHex.slice(2), 0);
      if (!mStruct || !mStruct.createdAt) {
        posErrors += 1;
        failedIds.push(id);
        continue;
      }
      const view = buildMarketView(id, mStruct, metas[i], proofs[i], prices, nowSec);
      if (!view) {
        posErrors += 1;
        failedIds.push(id);
        continue;
      }
      const pos = decodeUserPosition(posMap[id], view.dec);
      if (pos.error) {
        posErrors += 1;
        failedIds.push(id);
      }
      view.me = pos;
      extraMarkets.push(view);
    }
  }

  return {
    extraMarkets,
    myScanNext: endId > 1 ? endId - 1 : 0,
    myScanComplete: endId <= 1 && posErrors === 0 && !kvDegraded,
    myScanPartial: posErrors > 0 || kvDegraded,
    kvDegraded,
    failedIds,
    posErrors,
  };
}

export async function onRequestGet(ctx) {
  const u = new URL(ctx.request.url);
  const kv = ctx.env.TEAM_KV;
  if (u.searchParams.get("hb") === "1") {
    let hbObj = null;
    try { hbObj = kv ? await kv.get("topics:hb", "json") : null; } catch (e) { hbObj = null; }
    const hb = hbObj && typeof hbObj === "object" ? Number(hbObj.t || 0) : Number(hbObj || 0);
    return json({ hb, now: Date.now(), contract: TOPIC_CONTRACT, operator: TOPIC_OPERATOR });
  }

  // 按单盘口 ID 精确查询
  const singleId = Math.floor(Number(u.searchParams.get("id") || 0));
  if (Number.isSafeInteger(singleId) && singleId > 0) {
    try {
      const [mHex, ailRes, lgnsRes] = await batch([
        ["eth_call", [{ to: TOPIC_CONTRACT, data: SEL_GET_MARKET + pad64(singleId) }, "latest"]],
        ["eth_call", [{ to: AIL_PAIR, data: SEL_GET_RESERVES }, "latest"]],
        ["eth_call", [{ to: LGNS_PAIR, data: SEL_GET_RESERVES }, "latest"]],
      ]);
      if (!mHex || !mHex.startsWith("0x")) return json({ error: "链上盘口读取失败" }, 502);
      const m = decodeMarketStruct(mHex.slice(2), 0);
      if (!m || !m.createdAt) return json({ error: "未找到该盘口" }, 404);
      const prices = { dai: 1, ailgns: parsePairPrice(ailRes, 18), lgns: parsePairPrice(lgnsRes, 9) };
      const [meta, proofRec] = kv
        ? await Promise.all([kv.get("topics:m:" + singleId, "json"), kv.get("topics:p:" + singleId, "json")])
        : [null, null];
      const view = buildMarketView(singleId, m, meta, proofRec, prices, Math.floor(Date.now() / 1000));
      if (!view) return json({ error: "不支持的币种" }, 400);
      const a = (u.searchParams.get("a") || "").toLowerCase();
      if (/^0x[0-9a-f]{40}$/.test(a)) {
        const [pHex] = await batch([["eth_call", [{ to: TOPIC_CONTRACT, data: SEL_USER_POS + pad64(singleId) + padAddr(a) }, "latest"]]]);
        view.me = decodeUserPosition(pHex, view.dec);
      }
      return json({ market: view, contract: TOPIC_CONTRACT, at: Date.now() });
    } catch (e) {
      return json({ error: "读链或存储失败，稍后再试" }, 502);
    }
  }

  // 可续查历史持仓扫描（?a=0x...&myCursor=<id>）直到盘口 ID 1
  const a = (u.searchParams.get("a") || "").toLowerCase();
  const myCursor = Math.floor(Number(u.searchParams.get("myCursor") || 0));
  if (/^0x[0-9a-f]{40}$/.test(a) && Number.isSafeInteger(myCursor) && myCursor > 0) {
    try {
      const [ailRes, lgnsRes] = await batch([
        ["eth_call", [{ to: AIL_PAIR, data: SEL_GET_RESERVES }, "latest"]],
        ["eth_call", [{ to: LGNS_PAIR, data: SEL_GET_RESERVES }, "latest"]],
      ]);
      const prices = { dai: 1, ailgns: parsePairPrice(ailRes, 18), lgns: parsePairPrice(lgnsRes, 9) };
      const scan = await scanWalletPositions(a, myCursor, kv, prices, []);
      return json({
        markets: scan.extraMarkets,
        myScanNext: scan.myScanNext,
        myScanComplete: scan.myScanComplete,
        myScanPartial: scan.myScanPartial,
        kvDegraded: scan.kvDegraded,
        failedIds: scan.failedIds,
        posErrors: scan.posErrors,
        contract: TOPIC_CONTRACT,
        at: Date.now(),
      });
    } catch (e) {
      return json({ error: "历史持仓扫描失败" }, 502);
    }
  }

  // 游标分页查询
  const cursor = Math.floor(Number(u.searchParams.get("cursor") || 0));
  const limit = Math.min(50, Math.max(1, Math.floor(Number(u.searchParams.get("limit") || PAGE_SIZE))));
  if (Number.isSafeInteger(cursor) && cursor > 0) {
    try {
      const [ailRes, lgnsRes] = await batch([
        ["eth_call", [{ to: AIL_PAIR, data: SEL_GET_RESERVES }, "latest"]],
        ["eth_call", [{ to: LGNS_PAIR, data: SEL_GET_RESERVES }, "latest"]],
      ]);
      const prices = { dai: 1, ailgns: parsePairPrice(ailRes, 18), lgns: parsePairPrice(lgnsRes, 9) };
      const page = await fetchMarketsRange(cursor, limit, kv, prices, Math.floor(Date.now() / 1000));
      if (page.kvDegraded) return json({ error: "元数据服务繁忙，请稍后重试" }, 503);
      if (/^0x[0-9a-f]{40}$/.test(a) && page.markets.length) {
        const resList = await batch(
          page.markets.map((m) => ["eth_call", [{ to: TOPIC_CONTRACT, data: SEL_USER_POS + pad64(m.id) + padAddr(a) }, "latest"]])
        );
        for (let i = 0; i < page.markets.length; i++) page.markets[i].me = decodeUserPosition(resList[i], page.markets[i].dec);
      }
      return json({ markets: page.markets, nextCursor: page.nextCursor, contract: TOPIC_CONTRACT, at: Date.now() });
    } catch (e) {
      return json({ error: "分页读链失败" }, 502);
    }
  }

  const ckey = new Request(CACHE_URL);
  let state = null;
  if (u.searchParams.get("fresh") !== "1") {
    try {
      const hit = await caches.default.match(ckey);
      if (hit) state = await hit.json();
    } catch (e) { /* 缓存未命中 */ }
  }
  if (!state) {
    try {
      state = await loadHeadState(kv);
    } catch (e) {
      return json({ error: "读链失败，稍后再试" }, 502);
    }
    // KV 降级态统一返回 503，避免将未核验题面返回前端或写入缓存
    if (state.kvDegraded) {
      return json({ error: "元数据服务繁忙，请稍后重试" }, 503);
    }
    try {
      ctx.waitUntil(
        caches.default.put(
          ckey,
          new Response(JSON.stringify(state), { headers: { "cache-control": "max-age=5" } })
        )
      );
    } catch (e) { /* 忽略 */ }
  }

  const out = Object.assign({}, state, {
    markets: state.markets.map((x) => Object.assign({}, x)),
    my: { count: 0, claimableCount: 0, scanNext: 0, scanComplete: true, posErrors: 0 },
  });

  if (/^0x[0-9a-f]{40}$/.test(a) && out.totalCount > 0) {
    try {
      const scan = await scanWalletPositions(a, out.totalCount, kv, out.prices, out.markets);
      for (const xm of scan.extraMarkets) out.markets.push(xm);
      out.my.scanNext = scan.myScanNext;
      out.my.scanComplete = scan.myScanComplete;
      out.my.scanPartial = scan.myScanPartial;
      out.my.failedIds = scan.failedIds;
      out.my.posErrors = scan.posErrors;
      for (const m of out.markets) {
        if (!m.me || m.me.error) continue;
        if (m.me.yes > 0 || m.me.no > 0) out.my.count += 1;
        if (m.me.claimable > 0 && !m.me.claimed) out.my.claimableCount += 1;
      }
    } catch (e) {
      out.my.scanComplete = false;
      out.myError = "个人持仓暂时读取失败，请稍后刷新";
    }
  }

  return json(out, 200, "no-store");
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return json({ error: "no kv" }, 503);

  let rawText = "";
  try {
    rawText = await ctx.request.text();
  } catch (e) {
    return json({ error: "读取请求失败" }, 400);
  }
  if (!rawText || rawText.length > 24000) return json({ error: "请求体超限" }, 413);

  let body = null;
  try {
    body = JSON.parse(rawText);
  } catch (e) {
    return json({ error: "JSON 格式不对" }, 400);
  }
  if (!body || typeof body !== "object") return json({ error: "参数不对" }, 400);

  const action = String(body.action || "");
  if (action !== "upsert_meta" && action !== "set_proof" && action !== "hb") {
    return json({ error: "不支持的操作" }, 400);
  }

  const t = Number(body.t);
  if (!Number.isFinite(t) || Math.abs(Date.now() - t) > 120e3) {
    return json({ error: "签名已过期" }, 400);
  }
  const nonce = String(body.nonce || "");
  if (!/^[0-9a-zA-Z_-]{16,64}$/.test(nonce)) {
    return json({ error: "nonce 格式不对" }, 400);
  }
  const marketId = action === "hb" ? 0 : Math.floor(Number(body.marketId));
  if (action !== "hb" && (!Number.isSafeInteger(marketId) || marketId <= 0)) {
    return json({ error: "盘口编号不对" }, 400);
  }

  const payload = body.payload && typeof body.payload === "object" ? body.payload : {};
  const payloadHash = keccakObj(payload);
  const signMsg = `ailgns-topics:${CHAIN_ID}:${TOPIC_CONTRACT}:${action}:${marketId}:${t}:${nonce}:${payloadHash}`;
  const signerRaw = recoverAddress(signMsg, String(body.sig || ""));
  const signer = signerRaw ? signerRaw.toLowerCase() : "";
  if (!signer || (signer !== TOPIC_OPERATOR && signer !== TOPIC_OWNER)) {
    return json({ error: "无权操作" }, 403);
  }

  // 心跳：单键原子写入（将 nonce 与 payloadHash 随业务值一并落盘，杜绝多键撕裂）
  if (action === "hb") {
    let prevHb = null;
    try { prevHb = await kv.get("topics:hb", "json"); } catch (e) { return json({ error: "存储服务异常" }, 503); }
    if (prevHb && typeof prevHb === "object") {
      if (prevHb.nonce === nonce && prevHb.payloadHash === payloadHash) return json({ ok: true, idempotent: true, signer });
      if (Number(prevHb.t || 0) >= t) return json({ error: "过期心跳被拒绝" }, 409);
    }
    await kv.put("topics:hb", JSON.stringify({ t, nonce, payloadHash, signer }), { expirationTtl: 7 * 86400 });
    return json({ ok: true, signer });
  }

  // 核对链上盘口状态（链上只读核验通过才写 KV）
  let onchain = null;
  try {
    const [mHex] = await batch([
      ["eth_call", [{ to: TOPIC_CONTRACT, data: SEL_GET_MARKET + pad64(marketId) }, "latest"]],
    ]);
    if (mHex && mHex.startsWith("0x")) onchain = decodeMarketStruct(mHex.slice(2), 0);
  } catch (e) {
    return json({ error: "链上盘口核验失败" }, 502);
  }
  if (!onchain || !onchain.createdAt) {
    return json({ error: "链上未找到该盘口" }, 404);
  }

  const nowSec = Math.floor(Date.now() / 1000);

  if (action === "upsert_meta") {
    const metaKey = "topics:m:" + marketId;
    let existing = null;
    try {
      existing = await kv.get(metaKey, "json");
    } catch (e) {
      return json({ error: "元数据读取异常，已中止写入" }, 503);
    }

    // 单键内嵌幂等校验：同一请求重试直接返回成功，杜绝部分写入后卡死
    if (existing && existing.nonce === nonce && existing.payloadHash === payloadHash) {
      return json({ ok: true, idempotent: true, marketId, topicHash: existing.topicHash });
    }
    if (existing && existing.nonce === nonce) {
      return json({ error: "请勿复用 nonce 提交不同内容" }, 409);
    }

    if (signer !== TOPIC_OWNER) {
      if (onchain.status !== 0 || nowSec >= onchain.betCloseTime) {
        return json({ error: "盘口已封盘或揭晓，禁止修改元数据" }, 403);
      }
      if (existing && existing.title) {
        return json({ error: "盘口元数据已锁定（只写一次）" }, 409);
      }
    }
    if (existing && Number(existing.sigTs || 0) >= t) {
      return json({ error: "过期写入被拒绝" }, 409);
    }

    const cat = VALID_CATS.has(payload.cat) ? payload.cat : "";
    const title = safeStr(payload.title, 140);
    const rule = safeStr(payload.rule, 420);
    const yesLabel = safeStr(payload.yesLabel, 12);
    const noLabel = safeStr(payload.noLabel, 12);
    const sourceLabel = safeStr(payload.sourceLabel, 48);
    const sourceUrl = safeUrl(payload.sourceUrl);
    const resolveTime = Number(payload.resolveTime) || 0;
    const spec = payload.spec && typeof payload.spec === "object" ? payload.spec : null;
    if (!cat || !title || !rule || !yesLabel || !noLabel || !spec || resolveTime !== onchain.resolveTime) {
      return json({ error: "盘口元数据不完整或时间与链上不符" }, 400);
    }

    const record = {
      marketId,
      cat,
      title,
      titleEn: safeStr(payload.titleEn, 160),
      titleKo: safeStr(payload.titleKo, 160),
      rule,
      ruleEn: safeStr(payload.ruleEn, 460),
      ruleKo: safeStr(payload.ruleKo, 460),
      yesLabel,
      noLabel,
      sourceLabel,
      sourceUrl,
      resolveTime,
      spec,
      topicHash: onchain.topicHash,
      nonce,
      payloadHash,
      sigTs: t,
      updatedAt: Date.now(),
    };

    // 核心加密承诺校验：服务端重算全语义 topicHash，必须 100% 等于链上 topicHash
    const recomputed = computeTopicHash(record);
    if (recomputed !== onchain.topicHash) {
      return json({ error: "题面、方向标签、多语或规则哈希与链上 topicHash 不一致" }, 400);
    }

    await kv.put(metaKey, JSON.stringify(record));
    try { ctx.waitUntil(caches.default.delete(new Request(CACHE_URL))); } catch (e) { /* 忽略 */ }
    return json({ ok: true, marketId, topicHash: recomputed });
  }

  if (action === "set_proof") {
    if (onchain.status === 0) {
      return json({ error: "链上尚未揭晓，禁止写入结算依据" }, 400);
    }
    if (onchain.proofHash === ZERO32) {
      return json({ error: "链上未提交 proofHash，不接受凭空写入依据" }, 400);
    }

    const proofKey = "topics:p:" + marketId;
    let existingProof = null;
    try {
      existingProof = await kv.get(proofKey, "json");
    } catch (e) {
      return json({ error: "依据读取异常，已中止写入" }, 503);
    }
    if (existingProof && existingProof.nonce === nonce && existingProof.payloadHash === payloadHash) {
      return json({ ok: true, idempotent: true, marketId, proofHash: existingProof.proofHash });
    }
    if (existingProof && existingProof.nonce === nonce) {
      return json({ error: "请勿复用 nonce 提交不同内容" }, 409);
    }
    if (existingProof && signer !== TOPIC_OWNER) {
      return json({ error: "结算依据已链上锁定（只写一次）" }, 409);
    }
    if (existingProof && Number(existingProof.sigTs || 0) >= t) {
      return json({ error: "过期写入被拒绝" }, 409);
    }

    const proofRec = {
      actualValue: safeStr(payload.actualValue, 80),
      summary: safeStr(payload.summary, 280),
      sourceUrl: safeUrl(payload.sourceUrl),
      verifiedAt: Number(payload.verifiedAt) || 0,
      txHash: /^0x[0-9a-f]{64}$/i.test(String(payload.txHash || "")) ? String(payload.txHash).toLowerCase() : "",
      proofHash: onchain.proofHash,
      nonce,
      payloadHash,
      sigTs: t,
      updatedAt: Date.now(),
    };

    const recomputed = computeProofHash(proofRec);
    if (recomputed !== onchain.proofHash) {
      return json({ error: "结算依据内容哈希与链上 proofHash 不一致" }, 400);
    }

    await kv.put(proofKey, JSON.stringify(proofRec));
    try { ctx.waitUntil(caches.default.delete(new Request(CACHE_URL))); } catch (e) { /* 忽略 */ }
    return json({ ok: true, marketId, proofHash: recomputed });
  }

  return json({ error: "未处理" }, 400);
}
