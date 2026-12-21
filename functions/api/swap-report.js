// ⚡ 闪兑后台深度报表接口：GET /api/swap-report?key=<PARTNER_KEY 或 FEEDBACK_KEY>&days=30
// 聚合三大通道真实链上成交明细：
//   1) 🚀 多链聚合闪兑（Anubis / Base / BSC / 以太坊 / Arbitrum / Polygon 0.3%）
//   2) 📈 美股闪兑（Anubis 15 只 Ondo 美股 0.3%）
//   3) ⚡ OTC 闪兑 / 一键扫单（Anubis FL_ROUTER AiLGNS ⇄ DAI / LGNS 等 1%）
// 自带链上回执自动补扫与 KV 增量缓存：历史未记币种的老单与关网页漏报的 Anubis 闪兑单都会自动从链上回执还原出完整交易对、方向、成交额与实收手续费！

import {
  FEE_TO, ANUBIS_UR, FL_ROUTER, FL_SWEPT, TRANSFER_TOPIC,
  swapRpc, decodeLegsFromReceipt, decodeOtcSwapFromReceipt,
} from "../../lib/swap-tokens.js";

const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const canRead = (env, k) => !!k && ((env.PARTNER_KEY && k === env.PARTNER_KEY) || (env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));
const low = (s) => String(s || "").toLowerCase();
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const r4 = (x) => Math.round((Number(x) || 0) * 1e4) / 1e4;
const bjDay = (ms) => new Date((ms || Date.now()) + 8 * 3600e3).toISOString().slice(0, 10);
const padAddr = (a) => "0x" + low(a).replace(/^0x/, "").padStart(64, "0");

async function anubisBatch(calls) {
  const urls = ["https://rpc.anubispace.org", "https://rpc4.anubispace.org", "https://rpc2.anubispace.org", "https://rpc.ailgns.dev"];
  let err;
  for (const url of urls) {
    try {
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 9000);
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (ailgns-swap-report)" },
        body: JSON.stringify(calls),
        signal: ac.signal,
      });
      clearTimeout(tm);
      const arr = await res.json();
      if (!Array.isArray(arr)) throw new Error("bad batch");
      const out = {};
      arr.forEach((x) => { if (x && x.id != null) out[x.id] = x.result; });
      return out;
    } catch (e) { err = e; }
  }
  throw err || new Error("rpc batch unavailable");
}

// 增量扫描 Anubis 链上的 UniversalRouter → FEE_TO（聚合/美股闪兑）与 FL_ROUTER Swept（OTC 闪兑/一键扫单）
// 进度与解码结果持久化到 KV（swap:idx:v1），每次请求最多追新/回溯 12 万块、最多解码 24 笔新交易，确保响应始终 < 3 秒
async function syncAnubisSwaps(kv, pxAll, fresh) {
  let idx = (await kv.get("swap:idx:v1", "json").catch(() => null)) || null;
  const now = Date.now();
  if (idx && !fresh && now - (idx.at || 0) < 90e3 && !(idx.lo > idx.lo0) && !(idx.pendAgg && idx.pendAgg.length) && !(idx.pendOtc && idx.pendOtc.length)) {
    return idx;
  }
  const latestHex = await swapRpc("anubis", "eth_blockNumber", []).catch(() => null);
  const latest = latestHex ? parseInt(latestHex, 16) : 0;
  if (!latest) return idx || { hi: 0, lo: 0, lo0: 0, at: 0, agg: {}, otc: {} };

  if (!idx) {
    // 首次建索引：覆盖近 7 天（约 60 万块，Anubis ~1 秒/块），从最新块开始往前扫
    idx = { hi: latest, lo: latest + 1, lo0: Math.max(1, latest - 600000), at: 0, agg: {}, otc: {}, pendAgg: [], pendOtc: [] };
  }
  if (!idx.agg) idx.agg = {};
  if (!idx.otc) idx.otc = {};
  if (!Array.isArray(idx.pendAgg)) idx.pendAgg = [];
  if (!Array.isArray(idx.pendOtc)) idx.pendOtc = [];

  const urPad = padAddr(ANUBIS_UR), feePad = padAddr(FEE_TO);
  const seenAgg = new Set([...Object.keys(idx.agg), ...idx.pendAgg.map((x) => x.tx)]);
  const seenOtc = new Set([...Object.keys(idx.otc), ...idx.pendOtc.map((x) => x.tx)]);

  const scanRanges = async (ranges) => {
    if (!ranges.length) return true;
    // 每批 6 段（×2 个 getLogs = 12 RPC 调用/批）
    for (let i = 0; i < ranges.length; i += 6) {
      const slice = ranges.slice(i, i + 6);
      const calls = [];
      slice.forEach(([fr, to], k) => {
        const fb = "0x" + fr.toString(16), tb = "0x" + to.toString(16);
        calls.push({ jsonrpc: "2.0", id: "u" + k, method: "eth_getLogs", params: [{ fromBlock: fb, toBlock: tb, topics: [TRANSFER_TOPIC, urPad, feePad] }] });
        calls.push({ jsonrpc: "2.0", id: "s" + k, method: "eth_getLogs", params: [{ fromBlock: fb, toBlock: tb, address: FL_ROUTER, topics: [FL_SWEPT] }] });
      });
      const res = await anubisBatch(calls).catch(() => null);
      if (!res) return false;
      for (let k = 0; k < slice.length; k++) {
        const ul = res["u" + k], sl = res["s" + k];
        if (!Array.isArray(ul) || !Array.isArray(sl)) return false;
        ul.forEach((l) => {
          const h = low(l.transactionHash);
          if (h && !seenAgg.has(h)) { seenAgg.add(h); idx.pendAgg.push({ tx: h, blk: parseInt(l.blockNumber, 16) }); }
        });
        sl.forEach((l) => {
          const h = low(l.transactionHash);
          if (h && !seenOtc.has(h)) { seenOtc.add(h); idx.pendOtc.push({ tx: h, blk: parseInt(l.blockNumber, 16) }); }
        });
      }
    }
    return true;
  };

  let moved = false;
  // 1) 向前追最新块（最多 10 万块）
  if (latest > idx.hi) {
    const fwdRanges = [];
    const capTo = Math.min(latest, idx.hi + 100000);
    for (let b = idx.hi + 1; b <= capTo; b += 5000) fwdRanges.push([b, Math.min(capTo, b + 4999)]);
    if (await scanRanges(fwdRanges)) { idx.hi = capTo; moved = true; }
  }
  // 2) 向后回溯近 7 天（每次最多回溯 12 万块 ≈ 33 小时，全部日志无损入队列）
  if (idx.lo > idx.lo0 && idx.pendOtc.length < 150) {
    const backRanges = [];
    const capFrom = Math.max(idx.lo0, idx.lo - 120000);
    for (let b = idx.lo - 1; b >= capFrom; b -= 5000) backRanges.push([Math.max(capFrom, b - 4999), b]);
    if (await scanRanges(backRanges)) { idx.lo = capFrom; moved = true; }
  }

  // 把待解码队列按区块倒序（最新的优先解！），每轮最多解码 20 笔聚合 + 30 笔 OTC，其余留队下轮无损续解
  idx.pendAgg.sort((a, b) => b.blk - a.blk);
  idx.pendOtc.sort((a, b) => b.blk - a.blk);
  const takeAgg = idx.pendAgg.splice(0, 20);
  const takeOtc = idx.pendOtc.splice(0, 30);
  const queue = [
    ...takeAgg.map((x) => ({ ...x, mode: "agg" })),
    ...takeOtc.map((x) => ({ ...x, mode: "otc" })),
  ];
  const latestBlk = queue.length ? await swapRpc("anubis", "eth_getBlockByNumber", ["latest", false]).catch(() => null) : null;
  const latestTs = latestBlk && latestBlk.timestamp ? parseInt(latestBlk.timestamp, 16) : Math.floor(now / 1000);
  const estTsMs = (blkNum) => Math.max(0, latestTs - Math.round((latest - blkNum) * 1.02)) * 1000;

  const pxKeys = Object.keys(pxAll || {}).sort();
  const latestPx = pxKeys.length ? pxAll[pxKeys[pxKeys.length - 1]] : {};
  const memTok = {};

  if (queue.length) {
    // 批量查 receipt + tx（每批 10 笔 = 20 RPC）
    for (let i = 0; i < queue.length; i += 10) {
      const part = queue.slice(i, i + 10);
      const calls = [];
      part.forEach((q, k) => {
        calls.push({ jsonrpc: "2.0", id: "r" + k, method: "eth_getTransactionReceipt", params: [q.tx] });
        calls.push({ jsonrpc: "2.0", id: "t" + k, method: "eth_getTransactionByHash", params: [q.tx] });
      });
      const res = await anubisBatch(calls).catch(() => null);
      if (!res) {
        // 批次失败时把未处理的放回队列
        part.forEach((q) => { if (q.mode === "agg") idx.pendAgg.push({ tx: q.tx, blk: q.blk }); else idx.pendOtc.push({ tx: q.tx, blk: q.blk }); });
        break;
      }
      for (let k = 0; k < part.length; k++) {
        const q = part[k], rc = res["r" + k], txObj = res["t" + k];
        if (!rc || rc.status !== "0x1") continue;
        const tsMs = estTsMs(q.blk), day = bjDay(tsMs);
        const px = (pxAll && pxAll[day]) || latestPx || {};
        if (q.mode === "agg") {
          if (low(rc.from) === FEE_TO) { idx.agg[q.tx] = { skip: 1 }; moved = true; continue; }
          const legs = await decodeLegsFromReceipt("anubis", rc, txObj, kv, memTok, { feeBps: 30 }).catch(() => null);
          if (!legs || !legs.feeLeg) { idx.agg[q.tx] = { skip: 1 }; moved = true; continue; }
          const feeUsd = legs.feeLeg.stable ? legs.feeLeg.amt : 0;
          const rec = {
            t: tsMs, day, chain: "anubis", kind: legs.kind, via: "anubis", payer: legs.payer,
            side: legs.side, inSym: legs.inSym, inAddr: legs.inAddr, inAmt: legs.inAmt,
            outSym: legs.outSym, outAddr: legs.outAddr, outAmt: legs.outAmt,
            assetSym: legs.assetSym, assetCn: legs.assetCn, assetAddr: legs.assetAddr, assetCat: legs.assetCat,
            volUsd: legs.volUsd > 0 ? legs.volUsd : (feeUsd > 0 ? r2(feeUsd / 0.003) : 0),
            sym: legs.feeLeg.sym, amt: r4(legs.feeLeg.amt), usd: r4(feeUsd), tx: q.tx,
          };
          idx.agg[q.tx] = rec;
          moved = true;
        } else {
          const rec = await decodeOtcSwapFromReceipt(q.tx, rc, txObj, tsMs, px, kv, memTok).catch(() => null);
          if (!rec) { idx.otc[q.tx] = { skip: 1 }; moved = true; continue; }
          idx.otc[q.tx] = rec;
          moved = true;
        }
      }
    }
  }

  // 控制 KV 体积：保留最近 35 天内的记录（最多 agg 400 + otc 600）
  const keepDay = bjDay(now - 35 * 86400e3);
  const trimMap = (mp, cap) => {
    const arr = Object.entries(mp).filter(([, v]) => v && (v.skip || !v.day || v.day >= keepDay));
    if (arr.length > cap) {
      arr.sort((a, b) => (b[1].t || 0) - (a[1].t || 0));
      arr.length = cap;
    }
    return Object.fromEntries(arr);
  };
  idx.agg = trimMap(idx.agg, 400);
  idx.otc = trimMap(idx.otc, 600);
  idx.at = now;
  if (moved || !idx.saved) {
    idx.saved = 1;
    try { await kv.put("swap:idx:v1", JSON.stringify(idx)); } catch (e) {}
  }
  return idx;
}

// 补全旧 rev:agg:d:* 里没有币种字段的历史交易（解码一次永久缓存在 swap:tx:<chain>:<tx>）
async function enrichLegacyTxs(kv, list) {
  const need = list.filter((t) => t && t.tx && !t.assetSym && t.chain && t.chain !== "otc").slice(0, 12);
  if (!need.length) return;
  const cached = await Promise.all(need.map((t) => kv.get("swap:tx:" + t.chain + ":" + low(t.tx), "json").catch(() => null)));
  const memTok = {};
  await Promise.all(need.map(async (t, i) => {
    if (cached[i] && cached[i].assetSym) {
      Object.assign(t, cached[i]);
      return;
    }
    try {
      const [rc, txObj] = await Promise.all([
        swapRpc(t.chain, "eth_getTransactionReceipt", [t.tx]),
        swapRpc(t.chain, "eth_getTransactionByHash", [t.tx]).catch(() => null),
      ]);
      if (!rc || rc.status !== "0x1") return;
      const legs = await decodeLegsFromReceipt(t.chain, rc, txObj, kv, memTok, { kind: t.kind, feeUsd: t.usd, feeBps: 30 });
      if (!legs) return;
      const patch = {
        side: legs.side, kind: legs.kind,
        inSym: legs.inSym, inAddr: legs.inAddr, inAmt: legs.inAmt,
        outSym: legs.outSym, outAddr: legs.outAddr, outAmt: legs.outAmt,
        assetSym: legs.assetSym, assetCn: legs.assetCn, assetAddr: legs.assetAddr, assetCat: legs.assetCat,
        volUsd: legs.volUsd > 0 ? legs.volUsd : (t.usd > 0 ? r2(t.usd / 0.003) : 0),
      };
      Object.assign(t, patch);
      await kv.put("swap:tx:" + t.chain + ":" + low(t.tx), JSON.stringify({ ...t, ...patch }), { expirationTtl: 100 * 86400 }).catch(() => {});
    } catch (e) {}
  }));
}

export async function onRequestGet(ctx) {
  const env = ctx.env, kv = env && env.TEAM_KV;
  const u = new URL(ctx.request.url);
  if (!canRead(env, u.searchParams.get("key"))) return json({ error: "口令不对" }, 403);
  if (!kv) return json({ error: "no kv" }, 503);

  const daysN = Math.max(1, Math.min(30, Number(u.searchParams.get("days")) || 30));
  const fresh = u.searchParams.get("fresh") === "1";
  const now = Date.now(), today = bjDay(now);
  const days = [];
  for (let i = 0; i < daysN; i++) days.push(bjDay(now - i * 86400e3));

  const [aggList, otcList, pxAll, stdList] = await Promise.all([
    Promise.all(days.map((d) => kv.get("rev:agg:d:" + d, "json").catch(() => null))),
    Promise.all(days.map((d) => kv.get("rev:otcswap:d:" + d, "json").catch(() => null))),
    kv.get("ptn:px", "json").catch(() => ({})),
    Promise.all(days.slice(0, 14).map((d) => kv.get("st:d:" + d, "json").catch(() => null))),
  ]);

  // 同步 Anubis 链上 UR（聚合/美股）+ FL_ROUTER（OTC 闪兑）真实回执
  const anubisIdx = await syncAnubisSwaps(kv, pxAll || {}, fresh).catch(() => ({ hi: 0, lo: 0, lo0: 0, at: 0, agg: {}, otc: {} }));

  // 合并去重所有来源交易
  const txMap = new Map();
  const minDay = days[days.length - 1];
  const putTx = (rec, channelFallback) => {
    if (!rec || rec.skip || !rec.tx) return;
    const tx = low(rec.tx);
    if (low(rec.payer) === FEE_TO) return;
    const chain = low(rec.chain || "anubis");
    const day = rec.day || (rec.t ? bjDay(rec.t) : today);
    if (day < minDay) return;
    const key = chain + ":" + tx;
    const prev = txMap.get(key);
    // 优先保留字段更完整的（有 assetSym / inSym 的优先覆盖老数据）
    if (prev && prev.assetSym && !rec.assetSym) return;
    const kind = rec.kind || channelFallback || "coins";
    const channel = kind === "otc" ? "otc" : kind === "stocks" ? "stocks" : "agg";
    txMap.set(key, {
      t: Number(rec.t) || Date.parse(day + "T12:00:00+08:00"),
      day,
      chain,
      channel,
      kind,
      via: rec.via || (channel === "otc" ? "otc" : chain),
      payer: low(rec.payer || ""),
      side: rec.side || "swap",
      inSym: rec.inSym || "",
      inAmt: Number(rec.inAmt) || 0,
      outSym: rec.outSym || "",
      outAmt: Number(rec.outAmt) || 0,
      assetSym: rec.assetSym || "",
      assetCn: rec.assetCn || "",
      assetAddr: low(rec.assetAddr || ""),
      assetCat: rec.assetCat || (channel === "stocks" ? "stock" : channel === "otc" ? "otc" : "custom"),
      volUsd: r2(Number(rec.volUsd) || (Number(rec.usd) > 0 ? Number(rec.usd) / (channel === "otc" ? 0.01 : 0.003) : 0)),
      feeSym: rec.sym || rec.feeSym || "DAI",
      feeAmt: r4(Number(rec.amt != null ? rec.amt : rec.feeAmt) || 0),
      feeUsd: r4(Number(rec.usd != null ? rec.usd : rec.feeUsd) || 0),
      otcDir: rec.otcDir || "",
      tx,
    });
  };

  // 先写入 KV 记录，再合并链上完整解码记录
  aggList.forEach((d, i) => {
    if (!d || !Array.isArray(d.txs)) return;
    d.txs.forEach((t) => putTx({ ...t, day: t.day || days[i] }, t.kind || "coins"));
  });
  otcList.forEach((d, i) => {
    if (!d || !Array.isArray(d.txs)) return;
    d.txs.forEach((t) => putTx({ ...t, day: t.day || days[i], kind: "otc" }, "otc"));
  });
  Object.values(anubisIdx.agg || {}).forEach((t) => putTx(t, t && t.kind));
  Object.values(anubisIdx.otc || {}).forEach((t) => putTx(t, "otc"));

  const txs = Array.from(txMap.values()).sort((a, b) => b.t - a.t);
  await enrichLegacyTxs(kv, txs);

  // 确保每笔至少有可展示币种标签
  txs.forEach((t) => {
    if (!t.assetSym) t.assetSym = t.feeSym || "UNKNOWN";
  });

  // 每日访问/漏斗摘要（近 14 天）
  const dailyFunnel = days.slice(0, 14).map((day, i) => {
    const s = stdList[i] || {};
    const pr = (s && s.prod) || {};
    return {
      day,
      pvStocks: pr.stocks || 0,
      pvOtcSwap: pr.otcswap || 0,
      swpOpen: s.swp || 0,
      swpStep1: s.swp1 || 0,
      swpDone: s.swp2 || 0,
    };
  });

  return json({
    ok: true,
    at: now,
    today,
    days: daysN,
    txs: txs.slice(0, 800),
    dailyFunnel,
    meta: {
      totalTxs: txs.length,
      anubisHi: anubisIdx.hi || 0,
      anubisLo: anubisIdx.lo || 0,
      anubisBackfillLeft: Math.max(0, (anubisIdx.lo || 0) - (anubisIdx.lo0 || 0)),
      pendingCount: ((anubisIdx.pendAgg && anubisIdx.pendAgg.length) || 0) + ((anubisIdx.pendOtc && anubisIdx.pendOtc.length) || 0),
      syncedAt: anubisIdx.at || now,
    },
  });
}
