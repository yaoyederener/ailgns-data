// 涡轮销毁债券 · 闸门 B 真机预签验收代理节点：/api/tb-gateb/<slug>（2027-01-01 隐藏验收专用，自动截止 2027-01-15）
// 安全红线：
//   1. 仅拦截发给自己、value=0 DAI、chainId=6714 且携带 tbgb-* 测试标记的交易；其余正常交易一律原样转发官方节点；
//   2. 任何高价探针（tbgb-hi / tbgb-st）绝不存原始签名（raw=""）、绝不广播、直接返回 RPC 拒绝（0 成本、不占序号）；
//   3. 取消单（tbgb-cn）与模拟主单（tbgb-sh）硬限制 gasPrice <= 100 gwei；B3 销号接口硬限制只允许广播 <= 100 gwei 的取消单。
import { parse, toHex } from "../../../lib/signedtx.js";
import { NODE_RPC, RPCS } from "../../../lib/teamlib.js";

const KH = "24a519cb7ea02736e85d2d0842d248e79fadb51fc576ef2d7ca462934f701ccc";
const STOP = Date.UTC(2027, 0, 15);
const OFF = RPCS.filter((u) => u !== NODE_RPC);
const PROBE_TO = "0x000000000000000000000000000000000000a119";
const PROBE_DATA = "0x61696c67";
const PROBE_RES = "0x746267622d686f6c64"; // "tbgb-hold"

// 4 种纯 0 DAI 自转测试标记（hex）：tbgb-cn / tbgb-sh / tbgb-hi / tbgb-st
const M_CN = "746267622d636e"; // + 2 hex slot (01..03) + 8 hex tag
const M_SH = "746267622d7368"; // + 2 hex slot (01..03) + 8 hex tag
const M_HI = "746267622d6869"; // + 8 hex reqGwei + 8 hex tag
const M_ST = "746267622d7374"; // + 8 hex tag
const MAX_SAFE_GP = 100n * 10n ** 9n; // 100 gwei 硬上限：可广播单绝不超过此值

const HEAD = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "cache-control": "no-store",
};
const J = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { "content-type": "application/json; charset=utf-8", ...HEAD } });
const low = (x) => String(x || "").toLowerCase();
const isAddr = (x) => /^0x[0-9a-f]{40}$/.test(x);
const isHash = (x) => /^0x[0-9a-f]{64}$/.test(x);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function classify(x) {
  if (!x || x.chain !== 6714 || x.to !== x.a || x.value !== 0n) return null;
  const d = x.data;
  if (d.startsWith(M_CN) && d.length === M_CN.length + 10) {
    const slot = parseInt(d.slice(M_CN.length, M_CN.length + 2), 16);
    if (slot >= 1 && slot <= 3) return { kind: "cancel", slot, reqGwei: 12, tag: d.slice(M_CN.length + 2) };
  }
  if (d.startsWith(M_SH) && d.length === M_SH.length + 10) {
    const slot = parseInt(d.slice(M_SH.length, M_SH.length + 2), 16);
    if (slot >= 1 && slot <= 3) return { kind: "shot", slot, reqGwei: 20, tag: d.slice(M_SH.length + 2) };
  }
  if (d.startsWith(M_HI) && d.length === M_HI.length + 16) {
    const reqGwei = parseInt(d.slice(M_HI.length, M_HI.length + 8), 16);
    return { kind: "high", slot: 0, reqGwei, tag: d.slice(M_HI.length + 8) };
  }
  if (d.startsWith(M_ST) && d.length === M_ST.length + 8) {
    return { kind: "sticky", slot: 0, reqGwei: 12, tag: d.slice(M_ST.length) };
  }
  return null;
}

async function ask(u, body, ms) {
  const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(ms || 6000) });
  return JSON.parse(await r.text());
}

async function pass(call) {
  const body = JSON.stringify(call);
  for (const u of OFF.concat([NODE_RPC])) {
    try {
      const j = await ask(u, body, 6000);
      if (Array.isArray(j) || (j && (j.result !== undefined || j.error))) return j;
    } catch (e) {}
  }
  return null;
}

async function pushOff(raw) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendRawTransaction", params: [raw] });
  const rs = await Promise.all(OFF.map((u) => ask(u, body, 8000).catch(() => null)));
  const y = rs.find((r) => r && r.result);
  if (y) return { h: y.result };
  if (rs.some((r) => r && r.error && /already known|known transaction/i.test(r.error.message || ""))) return { h: "" };
  const e = rs.find((r) => r && r.error);
  return { e: e ? e.error : { code: -32000, message: "no official node answered" } };
}

// 查全部 4 个官方节点：0=全网均无泄漏 / 1=内存池排队 / 2=已上链成功 / 3=上链失败 / -1=未问全
async function onChainAll(h) {
  const body = JSON.stringify([
    { jsonrpc: "2.0", id: 1, method: "eth_getTransactionReceipt", params: [h] },
    { jsonrpc: "2.0", id: 2, method: "eth_getTransactionByHash", params: [h] },
  ]);
  const rs = (await Promise.all(OFF.map((u) => ask(u, body, 5000).catch(() => null)))).filter(Array.isArray);
  const pick = (id) => rs.map((r) => (r.find((x) => x.id === id) || {}).result).find(Boolean);
  const rc = pick(1);
  if (rc) return rc.status === "0x1" ? 2 : 3;
  if (pick(2)) return 1;
  return rs.length >= 3 && rs.every((r) => r.length === 2 && r.every((x) => x.result === null)) ? 0 : -1;
}

async function addrState(a) {
  const body = JSON.stringify([
    { jsonrpc: "2.0", id: 1, method: "eth_getTransactionCount", params: [a, "latest"] },
    { jsonrpc: "2.0", id: 2, method: "eth_getTransactionCount", params: [a, "pending"] },
    { jsonrpc: "2.0", id: 3, method: "eth_getBalance", params: [a, "latest"] },
  ]);
  const rs = (await Promise.all(OFF.map((u) => ask(u, body, 5000).catch(() => null)))).filter(Array.isArray);
  let latest = -1, pending = -1, bal = "0";
  for (const r of rs) {
    const x1 = (r.find((q) => q.id === 1) || {}).result;
    const x2 = (r.find((q) => q.id === 2) || {}).result;
    const x3 = (r.find((q) => q.id === 3) || {}).result;
    if (x1) latest = Math.max(latest, parseInt(x1, 16));
    if (x2) pending = Math.max(pending, parseInt(x2, 16));
    if (x3 && bal === "0") bal = BigInt(x3).toString();
  }
  return { latest, pending, bal };
}

const ready = new WeakSet();
async function init(db) {
  if (ready.has(db)) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS tbgb_tx (
      h TEXT PRIMARY KEY,
      a TEXT NOT NULL,
      n INTEGER NOT NULL,
      kind TEXT NOT NULL,
      slot INTEGER NOT NULL DEFAULT 0,
      raw TEXT NOT NULL DEFAULT '',
      txtype TEXT NOT NULL DEFAULT '',
      gas TEXT NOT NULL DEFAULT '0',
      price TEXT NOT NULL DEFAULT '0',
      tip TEXT NOT NULL DEFAULT '0',
      req_gwei INTEGER NOT NULL DEFAULT 0,
      tag TEXT NOT NULL DEFAULT '',
      st TEXT NOT NULL,
      src TEXT NOT NULL,
      t INTEGER NOT NULL,
      t2 INTEGER NOT NULL DEFAULT 0
    )`),
    db.prepare("CREATE INDEX IF NOT EXISTS tbgb_who ON tbgb_tx (a, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS tbgb_ev (id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER NOT NULL, a TEXT NOT NULL, e TEXT NOT NULL, v TEXT NOT NULL)"),
  ]);
  ready.add(db);
}

const safe = (p, d) => Promise.resolve(p).catch(() => d);
const ev = (db, a, e, v) => db.prepare("INSERT INTO tbgb_ev (t,a,e,v) VALUES (?,?,?,?)").bind(Date.now(), String(a || "").slice(0, 42), String(e || "").slice(0, 48), String(v == null ? "" : v).slice(0, 600)).run();
const heldShots = async (db, a) => (await db.prepare("SELECT h,n,slot,raw FROM tbgb_tx WHERE a=? AND kind='shot' AND st='held' ORDER BY n").bind(a).all()).results || [];

async function saveTx(db, x, c, raw, src) {
  const now = Date.now();
  const isAudit = c.kind === "high" || c.kind === "sticky";
  const st = c.kind === "shot" ? "held" : c.kind === "cancel" ? "keep" : "audit";
  const storeRaw = isAudit ? "" : raw;
  const stmts = [];
  if (c.kind === "shot") {
    stmts.push(db.prepare("UPDATE tbgb_tx SET st='drop', raw='', t2=? WHERE a=? AND n=? AND kind='shot' AND st='held' AND h<>?").bind(now, x.a, x.n, x.h));
  }
  if (c.kind === "cancel") {
    stmts.push(db.prepare("UPDATE tbgb_tx SET st='drop', raw='', t2=? WHERE a=? AND n=? AND kind='cancel' AND st='keep' AND h<>?").bind(now, x.a, x.n, x.h));
  }
  stmts.push(
    db.prepare(`INSERT INTO tbgb_tx (h,a,n,kind,slot,raw,txtype,gas,price,tip,req_gwei,tag,st,src,t,t2)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)
      ON CONFLICT(h) DO UPDATE SET st=excluded.st, raw=excluded.raw, t=excluded.t`)
      .bind(x.h, x.a, x.n, c.kind, c.slot, storeRaw, x.o.type || "", String(x.gas), String(x.price), String(x.tip), c.reqGwei, c.tag, st, src, now)
  );
  await db.batch(stmts);
}

const gweiNum = (wei) => Number((BigInt(wei || 0) * 100n) / 10n ** 9n) / 100;

async function handleMarked(db, x, c, raw, src) {
  if (Date.now() >= STOP) return { e: { code: -32000, message: "Gate B test expired" } };
  if (!db) return { e: { code: -32000, message: "test storage unavailable, nothing was sent" } };
  if ((c.kind === "cancel" || c.kind === "shot") && x.price > MAX_SAFE_GP) {
    await safe(ev(db, x.a, "B1超价拦截", `kind=${c.kind} gp=${gweiNum(x.price)}gwei > 100gwei`));
    return { e: { code: -32000, message: "B1 test gasPrice must be <= 100 gwei, nothing was sent" } };
  }
  await saveTx(db, x, c, raw, src);
  const info = `slot=${c.slot} n=${x.n} type=${x.o.type} gas=${x.gas} maxFee=${gweiNum(x.price)}g tip=${gweiNum(x.tip)}g req=${c.reqGwei}g h=${x.h.slice(0, 12)}`;
  await safe(ev(db, x.a, `${src}:${c.kind}`, info));
  if (c.kind === "shot") return { h: x.h }; // 返回 hash → 欧易递增本地序号到 n+1
  if (c.kind === "cancel") return { e: { code: -32000, message: `取消单 #${c.slot}（序号 ${x.n}）已存，未上链，请回页面继续签主单 (cancel ticket saved, nothing was sent)` } };
  if (c.kind === "high") return { e: { code: -32000, message: `高价探针已核验并丢弃：请求 ${c.reqGwei} gwei，实签 ${gweiNum(x.tip)} gwei，绝不广播 (high-gas audit recorded, discarded)` } };
  return { e: { code: -32000, message: `粘滞探针已记录并丢弃：钱包自动填了 ${gweiNum(x.tip)} gwei，绝不广播 (sticky-gas audit recorded, discarded)` } };
}

// 正常非测试交易：若前面压着 B1 模拟单，只广播低价取消单清理序号，绝不放高价单
async function forwardNormal(db, raw, x) {
  if (x && db) {
    const held = await safe(heldShots(db, x.a), []);
    for (const s of held) {
      if (s.n === x.n) {
        await safe(db.prepare("UPDATE tbgb_tx SET st='drop', raw='', t2=? WHERE h=?").bind(Date.now(), s.h).run());
      } else if (s.n < x.n) {
        const cn = await safe(db.prepare("SELECT h,raw,price FROM tbgb_tx WHERE a=? AND n=? AND kind='cancel' AND st='keep' LIMIT 1").bind(x.a, s.n).first(), null);
        await safe(db.prepare("UPDATE tbgb_tx SET st='drop', raw='', t2=? WHERE h=?").bind(Date.now(), s.h).run());
        if (cn && cn.raw && BigInt(cn.price) <= MAX_SAFE_GP) {
          const r = await pushOff(cn.raw);
          if (!r.e) await safe(db.prepare("UPDATE tbgb_tx SET st='sent', raw='', t2=? WHERE h=?").bind(Date.now(), cn.h).run());
        }
      }
    }
  }
  const r = await pushOff(raw);
  return r.e ? r : { h: r.h || (x && x.h) };
}

const special = (c) => {
  const m = c && c.method, p = (c && c.params) || [];
  return /^eth_send/.test(m) || m === "eth_getTransactionByHash" || (m === "eth_getTransactionCount" && p[1] === "pending") || (m === "eth_call" && !!p[0] && low(p[0].to) === PROBE_TO);
};

async function one(db, c) {
  const id = c && c.id !== undefined ? c.id : null;
  const m = String((c && c.method) || "");
  const p = (c && Array.isArray(c.params) && c.params) || [];
  const ok = (result) => ({ jsonrpc: "2.0", id, result });
  const no = (error) => ({ jsonrpc: "2.0", id, error });
  if (!/^(eth|net|web3)_[A-Za-z0-9]{1,60}$/.test(m)) return no({ code: -32601, message: "method not available" });
  if (/^eth_send/.test(m) && m !== "eth_sendRawTransaction") return no({ code: -32601, message: "method not available" });
  if (m === "eth_chainId") return ok("0x1a3a");
  if (m === "net_version") return ok("6714");
  if (m === "eth_call" && p[0] && low(p[0].to) === PROBE_TO && low(p[0].data || p[0].input) === PROBE_DATA) return ok(PROBE_RES);
  if (m === "eth_sendRawTransaction") {
    if (!/^0x([0-9a-fA-F]{2}){1,100000}$/.test(p[0] || "")) return no({ code: -32602, message: "invalid raw transaction" });
    const x = parse(p[0]);
    const cls = classify(x);
    const r = cls ? await handleMarked(db, x, cls, p[0], "rpc") : await forwardNormal(db, p[0], x);
    return r.e ? no(r.e) : ok(r.h);
  }
  if (m === "eth_getTransactionByHash" && db && isHash(low(p[0]))) {
    const y = await safe(db.prepare("SELECT raw FROM tbgb_tx WHERE h=? AND kind='shot' AND st='held'").bind(low(p[0])).first(), null);
    const x = y && y.raw && parse(y.raw);
    if (x) return ok(x.o);
  }
  const r = await pass({ jsonrpc: "2.0", id, method: m, params: p });
  if (!r) return no({ code: -32000, message: "upstream not available" });
  if (m === "eth_getTransactionCount" && db && r.result && isAddr(low(p[0]))) {
    const rawN = parseInt(r.result, 16);
    if (p[1] === "pending") {
      let n = rawN;
      for (const y of await safe(heldShots(db, low(p[0])), [])) {
        if (y.n === n) n++;
      }
      if (n !== rawN) await safe(ev(db, low(p[0]), "rpc:pendingNonce", `chain=${rawN} -> ret=${n}`));
      return ok("0x" + n.toString(16));
    }
  }
  return r;
}

async function handleAction(db, b) {
  const a = low(b.addr);
  if (b.act === "ev") {
    await safe(ev(db, a, b.e, b.v));
    return { ok: true };
  }
  if (!isAddr(a)) return { ok: false, error: "地址格式不对" };

  // TP 等只签名钱包直接上报原始签名
  if (b.act === "sig") {
    const raw = String(b.raw || "");
    const x = /^0x([0-9a-fA-F]{2}){60,2000}$/.test(raw) ? parse(raw) : null;
    const cls = classify(x);
    if (!x || !cls || x.a !== a) {
      await safe(ev(db, a, "tp:签名不对", raw.slice(0, 120)));
      return { ok: false, error: "签回来的不是本次 0 DAI 自转测试单" };
    }
    if ((cls.kind === "cancel" || cls.kind === "shot") && x.price > MAX_SAFE_GP) {
      return { ok: false, error: "B1 测试出价超过 100 gwei，已拒绝" };
    }
    if (Date.now() >= STOP) return { ok: false, error: "验收通道已过期" };
    await saveTx(db, x, cls, raw, "tp");
    await safe(ev(db, a, `tp:${cls.kind}`, `slot=${cls.slot} n=${x.n} type=${x.o.type} gas=${x.gas} maxFee=${gweiNum(x.price)}g tip=${gweiNum(x.tip)}g req=${cls.reqGwei}g h=${x.h.slice(0, 12)}`));
    await sleep(2500);
    const chain = await onChainAll(x.h);
    const st = await addrState(a);
    const leaked = chain > 0 || (st.latest > x.n) || (st.pending > x.n);
    if (leaked) await safe(ev(db, a, "tp:泄漏警报", `kind=${cls.kind} n=${x.n} chain=${chain} latest=${st.latest} pending=${st.pending}`));
    return {
      ok: true,
      h: x.h,
      n: x.n,
      kind: cls.kind,
      slot: cls.slot,
      txtype: x.o.type || "",
      gas: Number(x.gas),
      priceGwei: gweiNum(x.price),
      tipGwei: gweiNum(x.tip),
      reqGwei: cls.reqGwei,
      chain,
      leaked,
    };
  }

  // B3 安全销号：丢弃全部主单，仅广播 <= 100 gwei 的取消单
  if (b.act === "clear") {
    const now = Date.now();
    await db.prepare("UPDATE tbgb_tx SET st='drop', raw='', t2=? WHERE a=? AND kind='shot' AND st='held'").bind(now, a).run();
    const cancels = (await db.prepare("SELECT h,n,slot,raw,price FROM tbgb_tx WHERE a=? AND kind='cancel' AND st='keep' ORDER BY n ASC").bind(a).all()).results || [];
    const out = [];
    for (const c of cancels) {
      const px = c.raw ? parse(c.raw) : null;
      if (!px || px.a !== a || px.to !== a || px.value !== 0n || px.price > MAX_SAFE_GP) {
        await db.prepare("UPDATE tbgb_tx SET st='drop', raw='', t2=? WHERE h=?").bind(now, c.h).run();
        out.push({ h: c.h, n: c.n, slot: c.slot, ok: false, error: "安全闸门拦截：非低价自转取消单" });
        continue;
      }
      const r = await pushOff(c.raw);
      if (r.e) {
        out.push({ h: c.h, n: c.n, slot: c.slot, ok: false, error: String(r.e.message || "").slice(0, 140) });
      } else {
        await db.prepare("UPDATE tbgb_tx SET st='sent', raw='', t2=? WHERE h=?").bind(now, c.h).run();
        out.push({ h: c.h, n: c.n, slot: c.slot, ok: true });
      }
    }
    await safe(ev(db, a, "B3销号", JSON.stringify(out).slice(0, 500)));
    return { ok: true, list: out };
  }

  // 重置当前钱包的测试记录（同时擦除 raw）
  if (b.act === "reset") {
    await db.prepare("UPDATE tbgb_tx SET st='drop', raw='', t2=? WHERE a=? AND st IN ('held','keep','sent','audit')").bind(Date.now(), a).run();
    await safe(ev(db, a, "重置", "清空压单状态"));
    return { ok: true };
  }

  return { ok: false, error: "未知动作" };
}

async function view(db, u) {
  if (u.searchParams.get("all") === "1") {
    const [tx, evs] = await Promise.all([
      db.prepare("SELECT h,a,n,kind,slot,txtype,gas,price,tip,req_gwei,tag,st,src,t,t2 FROM tbgb_tx ORDER BY t DESC LIMIT 100").all(),
      db.prepare("SELECT * FROM tbgb_ev ORDER BY id DESC LIMIT 200").all(),
    ]);
    return { tx: tx.results || [], ev: evs.results || [] };
  }
  const a = low(u.searchParams.get("addr"));
  if (!isAddr(a)) return { list: [] };
  const [st, rows] = await Promise.all([
    addrState(a),
    db.prepare("SELECT h,n,kind,slot,txtype,gas,price,tip,req_gwei,tag,st,src,t,t2 FROM tbgb_tx WHERE a=? ORDER BY t DESC LIMIT 20").bind(a).all(),
  ]);
  const list = (rows.results || []).map((r) => ({
    ...r,
    priceGwei: gweiNum(r.price),
    tipGwei: gweiNum(r.tip),
    gasNum: Number(r.gas || 0),
    chain: -1,
  }));
  // 仅对活跃/最近 12 笔查 4 个官方节点是否泄漏
  await Promise.all(list.slice(0, 12).map(async (x) => { x.chain = await onChainAll(x.h); }));
  return { state: st, list };
}

export async function onRequest(ctx) {
  const rq = ctx.request;
  const k = String((ctx.params && ctx.params.k) || "");
  if (rq.method === "OPTIONS") return new Response(null, { status: 204, headers: HEAD });
  const sha = async (s) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
  if (await sha(k) !== KH) return J({ error: "not found" }, 404);
  let db = ctx.env.CNH_DB || null;
  try { if (db) await init(db); } catch (e) { db = null; }
  if (rq.method === "GET") return db ? J(await view(db, new URL(rq.url))) : J({ error: "no db" }, 503);
  if (rq.method !== "POST") return J({ error: "method" }, 405);
  const t = await rq.text();
  if (t.length > 262144) return J({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "too large" } }, 413);
  let b;
  try { b = JSON.parse(t); } catch (e) { return J({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }, 400); }
  if (b && !Array.isArray(b) && b.act) return db ? J(await handleAction(db, b)) : J({ ok: false, error: "no db" }, 503);
  const list = Array.isArray(b) ? b : [b];
  if (!list.length || list.length > 100) return J({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "bad batch" } }, 400);
  if (Array.isArray(b) && !b.some(special)) {
    const r = await pass(b);
    return r ? J(r) : J({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "upstream not available" } }, 502);
  }
  const out = [];
  for (let i = 0; i < list.length; i += 6) {
    out.push(...await Promise.all(list.slice(i, i + 6).map((c) => one(db, c).catch(() => ({ jsonrpc: "2.0", id: c && c.id !== undefined ? c.id : null, error: { code: -32000, message: "gateb node error" } })))));
  }
  return J(Array.isArray(b) ? out : out[0]);
}
