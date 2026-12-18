// OTC 成交额排行榜：lb:vol = { 地址: [累计成交 DAI, 成交笔数] }（三个币市场合并，和 otct:<地址> 同一口径）
// otc-watch 每读到新成交就加上；还没有这个 key 时，第一次查询从所有 otct:<地址> 汇总出来
export const LB_KEY = "lb:vol";
// 平台自己的合约不上榜（回购合约会在 OTC 里买 AiLGNS）
export const LB_SKIP = new Set(["0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3"]);

const ADDR_RE = /^0x[0-9a-f]{40}$/;

export async function addVol(kv, deltas, dedupTag) {
  const keys = Object.keys(deltas);
  if (!keys.length) return;
  const lb = await kv.get(LB_KEY, "json");
  if (!lb) return; // 还没建：等第一次查询时从 otct 汇总（那时已经包含这些成交）
  if (dedupTag) {
    const seen = Array.isArray(lb._mm) ? lb._mm : [];
    if (seen.includes(dedupTag)) return;
    lb._mm = [...seen, dedupTag].slice(-500);
  }
  for (const a of keys) {
    const r = lb[a] || [0, 0];
    lb[a] = [r[0] + deltas[a][0], r[1] + deltas[a][1]];
  }
  await kv.put(LB_KEY, JSON.stringify(lb));
}

// 批量按 tag 原子写入 lb:vol（整段只做 1 次 KV 写入，避免同键高频写触发 429，且每条 tag 与汇总同一次原子落盘防重）
export async function addVolBatch(kv, items) {
  if (!Array.isArray(items) || !items.length) return;
  const lb = await kv.get(LB_KEY, "json");
  if (!lb) return; // 还没建：等第一次查询时从 otct 汇总（那时已经包含这些成交）
  const baseSeen = Array.isArray(lb._mm) ? lb._mm : [];
  const seen = new Set(baseSeen);
  const added = [];
  let dirty = false;
  for (const it of items) {
    if (!it || !it.addr || !(it.vol > 0)) continue;
    if (it.tag && seen.has(it.tag)) continue;
    const r = lb[it.addr] || [0, 0];
    lb[it.addr] = [r[0] + it.vol, r[1] + (it.addN || 0)];
    if (it.tag) { seen.add(it.tag); added.push(it.tag); }
    dirty = true;
  }
  if (!dirty) return;
  if (added.length) lb._mm = [...baseSeen, ...added].slice(-500);
  await kv.put(LB_KEY, JSON.stringify(lb));
}

export async function loadRank(kv) {
  let lb = await kv.get(LB_KEY, "json");
  if (!lb) {
    lb = {};
    const seen = new Set();
    let cursor;
    do {
      const page = await kv.list({ prefix: "otct:", cursor });
      const vals = await Promise.all(page.keys.map((k) => kv.get(k.name, "json")));
      page.keys.forEach((k, i) => {
        const v = vals[i];
        if (v && v.vol) lb[k.name.slice(5)] = [v.vol, v.n || 0];
        if (v && Array.isArray(v._mm)) for (const t of v._mm) seen.add(t);
      });
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
    if (seen.size) lb._mm = Array.from(seen).slice(-500);
    await kv.put(LB_KEY, JSON.stringify(lb));
  }
  const clean = {};
  for (const k in lb) if (ADDR_RE.test(k)) clean[k] = lb[k];
  return clean;
}
