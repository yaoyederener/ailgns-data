// ⚡ 秒到通道（第三方 GaleBridge）的体检与波场链只读代理：
// 1) GET /api/gale：核对 GaleBridge 公开清单里的合约地址、币、限额、每笔固定费（边缘缓存 5 分钟）。
//    Anubis / Polygon / BSC 为核心链（必须全部匹配，否则 ok: false 全线停发）；Ethereum（1）与 TRON（728126428）独立验真（写入 chains 表，异常时仅拦对应链，不影响 Polygon / BSC 与 #/perp）。
// 2) GET /api/gale?tron=liq：边缘缓存 60 秒，经波场公共 JSON-RPC 读取 GaleBridge 波场金库（TLF8Tz…）TRC20-USDT 实时流动性与近 90 分钟打款列表（防浏览器直连 TronGrid 遇 CORS/429）。
// 3) GET /api/gale?tron=top：无缓存读取波场最新块高（发交易前定起点块）。
// 4) GET /api/gale?tron=track&to=<T地址>&from=<块高>&since=<毫秒>：无缓存，严格 Base58Check 校验收款地址后查 GaleBridge 波场打款到账。
const CORE_GALE = {
  "6714": "0xd1a5c8492ed1773ca0f1a97abad71afb122a750a",
  "137": "0xc615f91a31791f1bf4ac7f7fdc60525bf1804186",
  "56": "0xc615f91a31791f1bf4ac7f7fdc60525bf1804186"
};
const OPT_GALE = {
  "1": "0xc615f91a31791f1bf4ac7f7fdc60525bf1804186",
  "728126428": "TLF8TzMnFnk8qXhRa8kgaByfML1AWx3gV6"
};
const SRC = {
  DAI: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14",
  USDT: "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e"
};
const CORE_DST = { // PC / BC 供 #/perp 永续合约 Anubis 直充通道核对固定费
  PD: ["137", "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063"],
  PU: ["137", "0xc2132d05d31c914a87c6611c10748aeb04b58e8f"],
  PC: ["137", "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359"],
  BU: ["56", "0x55d398326f99059ff775485246999027b3197955"],
  BD: ["56", "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3"],
  BC: ["56", "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d"]
};
const OPT_DST = {
  ED: ["1", "0x6b175474e89094c44da98b954eedeac495271d0f"],
  EU: ["1", "0xdac17f958d2ee523a2206206994597c13d831ec7"],
  TU: ["728126428", "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"]
};

const TRON_GALE_B58 = "TLF8TzMnFnk8qXhRa8kgaByfML1AWx3gV6";
const TRON_USDT_B58 = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const TRON_GALE_HEX = "0x70b420855012158662c9084e69593d8ab2068094";
const TRON_USDT_HEX = "0xa614f803b6fd780986a42c78ec9c7f77e6ded13c";
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const TRON_RPCS = ["https://tron-rpc.publicnode.com/jsonrpc", "https://api.trongrid.io/jsonrpc"];
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const B58_MAP = (() => { const m = new Int8Array(128).fill(-1); for (let i = 0; i < B58.length; i++) m[B58.charCodeAt(i)] = i; return m; })();

function sameAddr(chainId, got, want) {
  if (chainId === "728126428") return String(got || "") === want; // TRON Base58 严格区分大小写
  return String(got || "").toLowerCase() === want;
}

// 纯计算（方便单独测）：拿 GaleBridge 清单核对，返回 { ok, why, lim, fix, chains }
export function verify(nets) {
  const out = { ok: false, why: "", lim: {}, fix: {}, chains: {} };
  if (!Array.isArray(nets)) { out.why = "list"; return out; }
  const net = (c) => nets.find((n) => n && String(n.chainId) === c);
  const tok = (c, a) => ((net(c) || {}).tokens || []).find((t) => t && sameAddr(c, t.address, a));
  for (const c of Object.keys(CORE_GALE)) {
    const n = net(c);
    if (!n || !sameAddr(c, n.contractAddress, CORE_GALE[c])) { out.why = "contract"; return out; }
  }
  for (const s of Object.keys(SRC)) {
    const t = tok("6714", SRC[s]);
    if (!t) { out.why = "token"; return out; }
    const mn = Number(t.minAmount), mx = Number(t.maxAmount);
    out.lim[s] = [Number.isFinite(mn) && mn > 0 ? mn : 10, Number.isFinite(mx) && mx > 0 ? mx : 50000];
  }
  for (const k of Object.keys(CORE_DST)) {
    const [c, a] = CORE_DST[k], t = tok(c, a);
    if (!t) { out.why = "token"; return out; }
    const f = Number(t.fixedCost);
    if (!Number.isFinite(f) || f < 0 || f > 50) { out.why = "fee"; return out; }
    out.fix[k] = f;
  }
  out.chains["137"] = true;
  out.chains["56"] = true;

  // 扩展链（Ethereum / TRON）各自独立核验：单链异常只禁用该链，不误伤 Polygon / BSC / #/perp
  for (const c of Object.keys(OPT_GALE)) {
    const n = net(c);
    if (!n || !sameAddr(c, n.contractAddress, OPT_GALE[c])) { out.chains[c] = false; continue; }
    const ks = Object.keys(OPT_DST).filter((k) => OPT_DST[k][0] === c);
    let good = ks.length > 0;
    const tmpFix = {};
    for (const k of ks) {
      const t = tok(c, OPT_DST[k][1]);
      const f = t ? Number(t.fixedCost) : NaN;
      if (!t || !Number.isFinite(f) || f < 0 || f > 50) { good = false; break; }
      tmpFix[k] = f;
    }
    out.chains[c] = good;
    if (good) Object.assign(out.fix, tmpFix);
  }
  out.ok = true;
  return out;
}

export async function tronAddrToHex(addr) {
  const s = String(addr || "").trim();
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return null;
  const out = new Uint8Array(25);
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const val = code < 128 ? B58_MAP[code] : -1;
    if (val < 0) return null;
    let carry = val;
    for (let j = 24; j >= 0; j--) {
      carry += out[j] * 58;
      out[j] = carry & 0xff;
      carry >>>= 8;
    }
    if (carry !== 0) return null;
  }
  if (out[0] !== 0x41) return null;
  const h1 = new Uint8Array(await crypto.subtle.digest("SHA-256", out.subarray(0, 21)));
  const h2 = new Uint8Array(await crypto.subtle.digest("SHA-256", h1));
  for (let i = 0; i < 4; i++) if (h2[i] !== out[21 + i]) return null;
  let hex = "0x";
  for (let i = 1; i < 21; i++) hex += out[i].toString(16).padStart(2, "0");
  return hex;
}

async function tronRpc(method, params, ms) {
  let err;
  for (const url of TRON_RPCS) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 7000);
    try {
      const r = await fetch(url, {
        method: "POST",
        signal: ctl.signal,
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
      });
      const j = await r.json().catch(() => null);
      if (r.ok && j && !j.error && j.result !== undefined) return j.result;
      err = new Error((j && j.error && j.error.message) || "HTTP " + r.status);
    } catch (e) { err = e; } finally { clearTimeout(t); }
  }
  throw err || new Error("tron rpc failed");
}

function pad32(hex) { return "0x" + String(hex).replace(/^0x/, "").toLowerCase().padStart(64, "0"); }

async function handleTronLiq(ctx) {
  const cache = caches.default, ck = new Request("https://ailgns.dev/api/gale?tron=liq&v=1");
  try { const hit = await cache.match(ck); if (hit) return hit; } catch (e) {}
  try {
    const [balHex, topHex] = await Promise.all([
      tronRpc("eth_call", [{ to: TRON_USDT_HEX, data: "0x70a08231" + TRON_GALE_HEX.slice(2).padStart(64, "0") }, "latest"], 7000),
      tronRpc("eth_blockNumber", [], 7000)
    ]);
    const usdt = Number(BigInt(balHex && balHex !== "0x" ? balHex : "0x0")) / 1e6;
    const top = parseInt(topHex, 16) || 0;
    let pays = [], paysOk = false, truncated = false;
    if (top > 1800) {
      try {
        const logs = await tronRpc("eth_getLogs", [{
          address: TRON_USDT_HEX,
          topics: [TRANSFER_TOPIC, pad32(TRON_GALE_HEX)],
          fromBlock: "0x" + (top - 1800).toString(16),
          toBlock: "0x" + top.toString(16)
        }], 7000);
        if (Array.isArray(logs)) {
          paysOk = true;
          truncated = logs.length > 200;
          pays = logs.slice(-200).map((l) => ({
            to: "0x" + String((l && l.topics && l.topics[2]) || "").slice(-40).toLowerCase(),
            amt: Number(BigInt((l && l.data && l.data !== "0x") ? l.data : "0x0")) / 1e6
          })).filter((p) => /^0x[0-9a-f]{40}$/.test(p.to) && p.amt > 0);
        }
      } catch (e) { /* 读不到最近付款不影响流动性校验，前端降级用历史费率且不误判付款慢 */ }
    }
    const res = Response.json({ ok: true, usdt, top, pays, paysOk, truncated, at: Date.now() }, { headers: { "cache-control": "public, max-age=60" } });
    try { ctx.waitUntil(cache.put(ck, res.clone())); } catch (e) {}
    return res;
  } catch (e) {
    return Response.json({ ok: false, error: "读不到波场链流动性" }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}

async function handleTronTop() {
  try {
    const topHex = await tronRpc("eth_blockNumber", [], 5000);
    return Response.json({ ok: true, top: parseInt(topHex, 16) || 0 }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ ok: false, top: 0 }, { headers: { "cache-control": "no-store" } });
  }
}

async function handleTronTrack(sp) {
  const to = String(sp.get("to") || "").trim();
  const toHex = await tronAddrToHex(to);
  if (!toHex) return Response.json({ ok: false, error: "波场收款地址格式或校验码不对" }, { status: 400, headers: { "cache-control": "no-store" } });
  const reqFrom = parseInt(sp.get("from") || "0", 10) || 0;
  const sinceMs = parseInt(sp.get("since") || "0", 10) || 0;
  const minRawStr = String(sp.get("min") || "0").trim();
  const minRaw = /^\d{1,24}$/.test(minRawStr) ? BigInt(minRawStr) : 0n;
  try {
    const top = parseInt(await tronRpc("eth_blockNumber", [], 6000), 16) || 0;
    const minFrom = Math.max(0, top - 2000);
    let fromBlk = minFrom;
    if (reqFrom > 0) fromBlk = Math.max(minFrom, Math.min(reqFrom, top));
    else if (sinceMs > 0) {
      const estBlocks = Math.min(2000, Math.max(20, Math.ceil(Math.max(0, Date.now() - sinceMs + 20000) / 3000)));
      fromBlk = Math.max(minFrom, top - estBlocks);
    }
    const logs = await tronRpc("eth_getLogs", [{
      address: TRON_USDT_HEX,
      topics: [TRANSFER_TOPIC, pad32(TRON_GALE_HEX), pad32(toHex)],
      fromBlock: "0x" + fromBlk.toString(16),
      toBlock: "0x" + top.toString(16)
    }], 7000);
    if (Array.isArray(logs) && logs.length) {
      for (let i = logs.length - 1; i >= 0; i--) {
        const l = logs[i];
        const tx = String(l.transactionHash || "").replace(/^0x/i, "");
        const rawBig = BigInt((l.data && l.data !== "0x") ? l.data : "0x0");
        if (!/^[0-9a-f]{64}$/i.test(tx) || !(rawBig > 0n) || (minRaw > 0n && rawBig < minRaw)) continue;
        if (sinceMs > 0 && l.blockNumber) {
          const blk = await tronRpc("eth_getBlockByNumber", [l.blockNumber, false], 5000).catch(() => null);
          const blkMs = blk && blk.timestamp ? parseInt(blk.timestamp, 16) * 1000 : 0;
          if (blkMs > 0 && blkMs < sinceMs - 15000) continue; // 严防误匹配下单前的历史转账
        }
        return Response.json({ ok: true, found: true, tx, raw: rawBig.toString() }, { headers: { "cache-control": "no-store" } });
      }
    }
    return Response.json({ ok: true, found: false }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    // 公共 JSON-RPC 异常时兜底走 TronGrid 只读 TRC20 列表
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 7000);
    try {
      const u = "https://api.trongrid.io/v1/accounts/" + encodeURIComponent(to) + "/transactions/trc20?only_to=true&limit=10&contract_address=" + TRON_USDT_B58;
      const r = await fetch(u, { signal: ctl.signal, headers: { accept: "application/json" } });
      const j = await r.json().catch(() => null);
      const list = (j && Array.isArray(j.data)) ? j.data : [];
      const hit = list.find((it) => {
        if (!it || it.from !== TRON_GALE_B58 || it.to !== to) return false;
        if (Number(it.block_timestamp || 0) < Math.max(0, sinceMs - 15000)) return false;
        const vs = String(it.value || "");
        if (!/^\d{1,24}$/.test(vs)) return false;
        const vb = BigInt(vs);
        return vb > 0n && (minRaw === 0n || vb >= minRaw);
      });
      if (hit && /^[0-9a-f]{64}$/i.test(String(hit.transaction_id || ""))) {
        return Response.json({ ok: true, found: true, tx: String(hit.transaction_id), raw: String(hit.value) }, { headers: { "cache-control": "no-store" } });
      }
      return Response.json({ ok: true, found: false }, { headers: { "cache-control": "no-store" } });
    } catch (e2) {
      return Response.json({ ok: false, error: "暂查不到波场到账记录" }, { status: 502, headers: { "cache-control": "no-store" } });
    } finally { clearTimeout(t); }
  }
}

export async function onRequestGet(ctx) {
  const sp = new URL(ctx.request.url).searchParams;
  const tron = sp.get("tron");
  if (tron === "liq") return handleTronLiq(ctx);
  if (tron === "top") return handleTronTop();
  if (tron === "track") return handleTronTrack(sp);

  const cache = caches.default, ck = new Request("https://ailgns.dev/api/gale?v=4");
  try { const hit = await cache.match(ck); if (hit) return hit; } catch (e) { /* 没缓存就现查 */ }
  let body;
  try {
    const r = await fetch("https://galebridge.net/api/v1/integration/networks", { headers: { accept: "application/json" } });
    body = verify(await r.json());
  } catch (e) { body = { ok: false, why: "list", lim: {}, fix: {}, chains: {} }; }
  body.at = Date.now();
  const res = Response.json(body, { headers: { "cache-control": "public, max-age=" + (body.ok ? 300 : 20) } });
  try { ctx.waitUntil(cache.put(ck, res.clone())); } catch (e) { /* 存不了缓存不影响返回 */ }
  return res;
}
