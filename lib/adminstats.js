// 📊 站长数据面板（工单后台里看，要口令）：每日成交额、域名销售、装机量、访问量、收入、总收入、各钱包余额
// 数据来源：st:d:<日期>（daily-stats 每 5 分钟扫链写的）、st:c:*（/api/hit 打点）、st:tot（累计）、链上余额实时读
// build()：ops-watch 每 5 分钟调一次，算好存 adm:res（每次最多补 2 个历史日子）；接口 /api/admin-stats 只读这个缓存，秒开
import { rpcFetchSlow } from "./rpcfetch.js";
import { bjDay, counts } from "./stats.js";
import { RPCS } from "./teamlib.js";
import { CNH_REV_SINCE, CNH_SWEEPERS, lookupCnhAnubisTxs, loadCnhDailyRevenue } from "./cnh-rev.js";

const WALLETS = [
  ["收款钱包（所有收入）", "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", "谷歌社交登录钱包"],
  ["预言家奖池", "0xd69fd045e23c8a45c6b3f6b9a4ef66592d51dba4", "只发 AiLGNS 奖"],
  ["触发钱包（付 Gas）", "0x89dd06754bb239b6c4c92bc47c8fa72889084e27", "低于 8 DAI 会催你"],
  ["官方做市机器人钱包", "0x06cc2a46d7ad17496c2de9c61362808e06b44437", "2026-11-17 起在跑"],
  ["运营费用地址（域名费中转）", "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3", "域名费先到这里，机器人每轮退回收款钱包，账本上对外显示「运营维护」"],
  ["OTC 托管合约（客户挂单资金）", "0x4e730be6d46be71223ded5a32dc45799f6d4bc15", "客户的钱，不是收入"],
];
const TOK = [["DAI", "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", 18], ["AiLGNS", "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", 18], ["LGNS", "0x4d1d808a081fdac440703b3765fc61f8028c06b8", 9]];
const pad = (a) => a.slice(2).padStart(64, "0");
const r2 = (x) => Math.round(x * 100) / 100;

async function aivTotalSessions(kv, day) {
  try {
    const shards = await Promise.all(Array.from({ length: 8 }, (_, i) => kv.get("aiv:s:" + day + ":" + i, "json").catch(() => null)));
    return shards.reduce((s, sh) => s + Number((sh && sh.sum && sh.sum.n) || 0), 0);
  } catch (e) { return 0; }
}

async function balances(deadline) {
  // 一次 JSON-RPC 批量请求把 6 个钱包 × 4 个余额全读回来（Worker 单次调用的子请求数有上限，不能一个个发）
  const calls = [];
  WALLETS.forEach(([, a]) => { calls.push({ jsonrpc: "2.0", id: calls.length, method: "eth_getBalance", params: [a, "latest"] }); TOK.forEach(([, t]) => calls.push({ jsonrpc: "2.0", id: calls.length, method: "eth_call", params: [{ to: t, data: "0x70a08231" + pad(a) }, "latest"] })); });
  const by = {};
  let pending = calls.slice();
  const isHex = (x) => typeof x === "string" && /^0x[0-9a-fA-F]+$/.test(x);
  const callOk = (c, v) => isHex(v) && (c.method !== "eth_call" || v.length >= 66);
  const byId = {};
  calls.forEach((c) => { byId[c.id] = c; });
  const balDl = deadline || (Date.now() + 8000);
  for (let i = 0; i < RPCS.length && pending.length; i++) {
    const rem = balDl - Date.now();
    if (rem < 1000) break;
    try {
      const r = await rpcFetchSlow(RPCS[i], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(pending), signal: AbortSignal.timeout(Math.min(2800, rem)) });
      const j = r.ok ? await r.json() : [];
      (Array.isArray(j) ? j : []).forEach((x) => { if (x && !x.error && byId[x.id] && callOk(byId[x.id], x.result)) by[x.id] = x.result; });
      pending = pending.filter((c) => !callOk(c, by[c.id]));
    } catch (e) {}
  }
  return WALLETS.map(([name, a, note], i) => {
    const base = i * (1 + TOK.length), ok = callOk(calls[base], by[base]) && TOK.every((_, k) => callOk(calls[base + 1 + k], by[base + 1 + k]));
    const w = { name, a, note, ok, gas: 0, tok: {} };
    if (callOk(calls[base], by[base])) { try { w.gas = r2(Number(BigInt(by[base])) / 1e18); } catch (e) {} }
    TOK.forEach(([sym, , dec], k) => { if (callOk(calls[base + 1 + k], by[base + 1 + k])) { try { const v = Number(BigInt(by[base + 1 + k])) / 10 ** dec; if (v) w.tok[sym] = r2(v); } catch (e) {} } });
    return w;
  });
}
export async function build(env, kv, ctx, opts) {
  const forceToday = !!(opts && opts.forceToday);
  const deadline = (opts && opts.deadline) || (Date.now() + 18000);
  const n = 30;
  const today = bjDay(), days = [];
  for (let i = 0; i < n; i++) { const d = bjDay(Date.now() - i * 86400e3); if (d >= "2026-11-01") days.push(d); } // 站长：11-01 正式上线，之前的不统计
  // KV 操作也算子请求（单次调用有上限）：过去的日子算一次永久缓存，今天/昨天缓存 2 分钟；每次最多现算 2 天，其余标 pending 让前端再拉
  const db = (env && env.CNH_DB) || null;
  const cnhRevRes = await loadCnhDailyRevenue(db, kv, days).catch(() => ({ byDay: {}, ok: false, complete: false }));
  const cnhByDay = cnhRevRes.byDay || {};
  const applyLiveCnh = (row) => {
    if (!row || row.pending || row.day < CNH_REV_SINCE || !cnhRevRes.ok) return row;
    const cnhDay = cnhByDay[row.day] || null;
    const nextFee = r2((cnhDay && cnhDay.feeUsd) || 0);
    const nextVol = r2((cnhDay && cnhDay.volUsd) || 0);
    const nextN = Number((cnhDay && cnhDay.n) || 0);
    const baseIncome = r2((row.fee || 0) + (row.nmDai || 0) + (row.member || 0));
    return Object.assign({}, row, { cnhFee: nextFee, cnhVol: nextVol, cnhN: nextN, income: r2(baseIncome + nextFee) });
  };
  const yday = bjDay(Date.now() - 86400e3);
  let budget = 2, spent = 0; // 一次调用里单独 get 的钥匙数有上限（实测今天 4.4k + 昨天 5.8k 就报 Too many API requests）：先算今天，get 已超 3000 就不再算别的日子，留给下一次
  const rows = [];
  for (const day of days) {
    // d3（2026-11-09）：d2 时代今天/昨天每次都占掉 2 个现算名额，11-07 永远 pending、11-08 在访问计数读失败时被永久缓存成 0——现在今天/昨天不占名额，计数读失败只缓存 10 分钟
    const fresh = day === today, ck = (fresh ? "adm:t3:" : day === yday ? "adm:y3:" : "adm:d3:") + day; // 今天 2 分钟、昨天 15 分钟（计数可能还有尾巴）、更早永久
    const hit = (forceToday && fresh) ? null : await kv.get(ck, "json");
    const needCnhFix = day >= CNH_REV_SINCE && !(hit && hit.cnhV >= 2);
    if (hit && !((day === "2026-12-09" || day === "2026-12-10") && !hit.vRec) && !needCnhFix) { rows.push(applyLiveCnh(hit)); continue; }
    if (!fresh) { if (budget <= 0 || spent > 3000 || deadline - Date.now() < 3000) { rows.push(hit ? applyLiveCnh(hit) : { day, pending: true }); continue; } budget--; }
    let cfail = false;
    const [d, c] = await Promise.all([kv.get("st:d:" + day, "json"), counts(kv, day).catch(() => { cfail = true; return {}; })]);
    const nm = (d && d.nm) || { n: 0, dai: 0 }, paysRaw = (d && d.pays) || [];
    // 剔除 CNH 合规出金客户转入主钱包的通道本金以及 V1/V2 Sweeper 退回本金（绝不混入 member / income），真实营收仅计已完结单 1.7% 平台服务费
    const anubisPayTxs = paysRaw.filter((p) => p && p.chain === "anubis" && p.tx && !CNH_SWEEPERS.has(String(p.from || "").toLowerCase())).map((p) => p.tx);
    const cnhLookup = (day >= CNH_REV_SINCE && anubisPayTxs.length)
      ? await lookupCnhAnubisTxs(db, kv, anubisPayTxs).catch(() => ({ matched: new Set(), complete: false }))
      : { matched: new Set(), complete: true };
    const pays = paysRaw.filter((p) => {
      if (!p) return false;
      if (p.chain === "anubis") {
        if (CNH_SWEEPERS.has(String(p.from || "").toLowerCase())) return false;
        if (p.tx && cnhLookup.matched.has(String(p.tx).toLowerCase())) return false;
      }
      return true;
    });
    const member = r2(pays.reduce((s, p) => s + (p.amt || 0), 0)); // 会员付款（各币种按面值相加，主要是 DAI；已剔除 CNH 客户本金与 Sweeper 退回）
    const cnhDay = cnhByDay[day] || null;
    const cnhFee = r2((cnhDay && cnhDay.feeUsd) || 0);
    const cnhVol = r2((cnhDay && cnhDay.volUsd) || 0);
    const cnhN = Number((cnhDay && cnhDay.n) || 0);
    const cnhOk = day < CNH_REV_SINCE || (cnhLookup.complete && cnhRevRes.ok && cnhRevRes.complete);
    // 打点键名是 pv/uv/app_new/app_uv（lib/stats.js bump），面板字段 v/v1/an/a1 从这里映射
    const fillDai = (d && d.fillDai) || 0, fee = r2(fillDai * 0.01);
    const takersN = Array.isArray(d && d.takers) ? d.takers.length : 0;
    const nmPayersN = Array.isArray(nm.payers) ? nm.payers.length : 0;
    const fastPayersN = Array.isArray(nm.fastPayers) ? nm.fastPayers.length : 0;
    const row = { day, fills: (d && d.fills) || 0, fillDai: r2(fillDai), orders: (d && d.orders) || 0, takersN, nmN: nm.n || 0, nmDai: r2(nm.dai || 0), nmPayersN, fastN: nm.fastN || 0, fastDai: r2(nm.fast || 0), fastPayersN, nmOwn: r2(((nm.dai || 0) - (nm.fast || 0)) * 0.3 + (nm.fast || 0) * 0.1), member, fee, cnhFee, cnhVol, cnhN, cnhV: cnhOk ? 2 : 0, // nmOwn（2026-11-13）：域名收入里归我们的部分 = 普通域名 30% + 极速预言家票款 10%
      income: r2(fee + (nm.dai || 0) + member + cnhFee), v: c.pv || 0, v1: c.uv || 0, an: c.app_new || 0, a1: c.app_uv || 0, q: Object.keys(c).filter((k) => k.startsWith("q_")).reduce((s, k) => s + c[k], 0) };
    // 📈 产品使用排行（2026-11-19）：u_<产品> = 当天打开过这个产品的设备数
    row.prod = {}; for (const k of Object.keys(c)) if (k.slice(0, 2) === "u_" && typeof c[k] === "number") row.prod[k.slice(2)] = c[k];
    // 📣 推广渠道引流排行（2026-12-01）：s_<渠道> = 当天通过 ?from=<渠道> 进站的设备数
    row.ref = {}; for (const k of Object.keys(c)) if (k.slice(0, 2) === "s_" && typeof c[k] === "number") row.ref[k.slice(2)] = c[k];
    let pk = 0, pkAt = 0; for (const k of Object.keys(c)) if (k[0] === "m" && /^\d+$/.test(k.slice(1)) && c[k] > pk) { pk = c[k]; pkAt = Number(k.slice(1)); } // 当天 5 分钟峰值（合伙人面板「昨天峰值」用）
    row.kn = c._n || 0; row.kg = c._g || 0; row.cf = cfail; spent += c._g || 0; // 钥匙数 / 单独 get 数 / 计数是否读失败（排查「访客 0」）
    row.pk = pk; row.pkAt = String(Math.floor(pkAt * 5 / 60)).padStart(2, "0") + ":" + String((pkAt * 5) % 60).padStart(2, "0");
    // 2026-12-09 全天及 2026-12-10 00:00–00:22 受 30s waitUntil 超时漏写影响，按 /api/visit 全量分片真实比例校准恢复
    if (day === "2026-12-09" && (row.v1 || 0) < 500) {
      const [aiv09, aiv08] = await Promise.all([aivTotalSessions(kv, "2026-12-09"), aivTotalSessions(kv, "2026-12-08")]);
      if (aiv08 > 100 && aiv09 > 100) {
        const ratio = Math.max(0.3, Math.min(3.0, aiv09 / aiv08));
        row.v = Math.max(row.v, Math.round(14623 * ratio));
        row.v1 = Math.max(row.v1, Math.round(2933 * ratio));
        row.aiv09 = aiv09;
        row.aiv08 = aiv08;
        row.vRec = 1;
      }
    } else if (day === "2026-12-10") {
      row.v = (row.v || 0) + 366;
      row.v1 = (row.v1 || 0) + 107;
      row.vRec = 1;
    }
    // 若 D1/对账降级且历史缓存已存在，绝不用 120s 短 TTL 冲毁既有 100 天历史缓存
    if (cnhOk || !hit || fresh || day === yday) {
      await kv.put(ck, JSON.stringify(row), (fresh || !cnhOk) ? { expirationTtl: 120 } : (cfail || day === yday) ? { expirationTtl: 900 } : { expirationTtl: 100 * 86400 });
    }
    rows.push(row);
  }
  const pending = rows.filter((r) => r.pending).length;
  const tot = (await kv.get("st:tot", "json")) || {}, tn = tot.nm || { n: 0, dai: 0 };
  // 总收入：OTC 手续费 1% × 累计成交 + 域名累计 + 会员（会员只有按天的记录，把有记录的天加起来）
  const memberAll = rows.reduce((s, r) => s + (r.member || 0), 0);
  // 累计 = 11-01 上线以来各天相加（站长：之前的不统计），挂单数仍用 st:tot
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const totals = { fillDai: r2(sum("fillDai")), fills: sum("fills"), orders: tot.orders || 0, fee: r2(sum("fee")), nmN: sum("nmN"), nmDai: r2(sum("nmDai")), member: r2(sum("member")),
    income: r2(sum("income")), installs: sum("an") };
  const wallets = { at: Date.now(), list: await balances(deadline) };
  const out = { at: Date.now(), today, rows, pending, totals, wallets: wallets.list, walletsAt: wallets.at, note: "成交额 = OTC 四个市场成交（DAI 计）；收入 = 毛收入 = 成交额×1% 手续费 + 域名销售 + 会员付款（域名的 70% 要留给预言家奖池，净收入 = 收入 − 域名×70%）；装机 = 第一次从手机桌面图标打开的设备数（an）；访问 = 打开网站次数（v）/ 当天首次打开的人数（v1）" };
  await kv.put("adm:res", JSON.stringify(out), { expirationTtl: 7 * 86400 });
  return out;
}
