// ⚡ 抢算力实时额度 + 链上精准校时接口（2026-12-07）
// 每天北京时间 00:00 / 12:00 官方 PowerLedger 自动各放 100 万 DAI 额度（通常 ~1 分钟抢完）。
// 由 Cloudflare 边缘 1 秒缓存扛并发，单次 JSON-RPC 批读 PowerLedgerLens + PowerLedger + 最新块时间 + 实时 Gas。
// GET /api/power-cap[?fresh=1]
import { NODE_RPC, RPCS } from "../../lib/teamlib.js";

// 抢算力优先走本站私人节点 rpc.ailgns.dev（0 点 / 12 点官方节点拥堵时直连不排队；节点若维护返回 503 自动兜底切回官方节点）
const POWER_RPCS = [NODE_RPC].concat(RPCS.filter((u) => u !== NODE_RPC));

const LEDGER = "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b";
const LENS   = "0xa69a60b8d97d43031c00f16742eb6989553796fc";
const SLOT_MS = 12 * 3600 * 1000;
const BJ_OFF  = 8 * 3600 * 1000;

const CALLS = [
  { jsonrpc: "2.0", id: 0, method: "eth_getBlockByNumber", params: ["latest", false] },
  { jsonrpc: "2.0", id: 1, method: "eth_gasPrice", params: [] },
  { jsonrpc: "2.0", id: 2, method: "eth_call", params: [{ to: LENS,   data: "0x7e1a72f0" }, "latest"] }, // daiDepositRemainingToday()
  { jsonrpc: "2.0", id: 3, method: "eth_call", params: [{ to: LENS,   data: "0xd29b59c5" }, "latest"] }, // daiDepositCapToday()
  { jsonrpc: "2.0", id: 4, method: "eth_call", params: [{ to: LEDGER, data: "0x1732f076" }, "latest"] }, // dailyDaiDepositCap()
  { jsonrpc: "2.0", id: 5, method: "eth_call", params: [{ to: LEDGER, data: "0x549c4627" }, "latest"] }, // depositsOpen()
  { jsonrpc: "2.0", id: 6, method: "eth_call", params: [{ to: LEDGER, data: "0xbe7f8c68" }, "latest"] }, // powerRateBps()
  { jsonrpc: "2.0", id: 7, method: "eth_call", params: [{ to: LEDGER, data: "0xa2b7b1c5" }, "latest"] }, // minimumDai()
  { jsonrpc: "2.0", id: 8, method: "eth_call", params: [{ to: LEDGER, data: "0xf92c8133" }, "latest"] }, // daiDepositedToday
];
const BODY = JSON.stringify(CALLS);

function biStr(hex) {
  if (typeof hex !== "string" || !hex.startsWith("0x")) return null;
  try { return String(BigInt(hex === "0x" ? "0x0" : hex)); } catch (e) { return null; }
}

function nextWindowMs(nowMs) {
  const slot = Math.floor((nowMs + BJ_OFF) / SLOT_MS);
  const startMs = slot * SLOT_MS - BJ_OFF;
  const nextMs  = (slot + 1) * SLOT_MS - BJ_OFF;
  const nextBjH = new Date(nextMs + BJ_OFF).getUTCHours(); // 0 或 12
  return { startMs, nextMs, nextBjH };
}

export async function onRequestGet({ request }) {
  const u = new URL(request.url);
  const fresh = u.searchParams.get("fresh") === "1";
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": fresh ? "no-store" : "public, max-age=1, s-maxage=1",
  };
  let err = "rpc";
  for (let k = 0; k < POWER_RPCS.length; k++) {
    try {
      const r = await fetch(POWER_RPCS[k], {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "ailgns-power/1" },
        body: BODY,
        signal: AbortSignal.timeout(4500),
      });
      const arr = await r.json();
      if (!Array.isArray(arr)) throw new Error("bad batch");
      const m = {};
      arr.forEach((x) => { if (x && !x.error) m[x.id] = x.result; });
      const blk = m[0];
      const rem = biStr(m[2]);
      const capToday = biStr(m[3]);
      const dailyCap = biStr(m[4]);
      const open = biStr(m[5]);
      const rate = biStr(m[6]);
      const minD = biStr(m[7]);
      const used = biStr(m[8]);
      if (rem === null || capToday === null || open === null) throw new Error("incomplete");
      const nowMs = Date.now();
      const win = nextWindowMs(nowMs);
      const blockNum = blk && blk.number ? Number(BigInt(blk.number)) : 0;
      const blockTs  = blk && blk.timestamp ? Number(BigInt(blk.timestamp)) : Math.floor(nowMs / 1000);
      const gasWei   = biStr(m[1]) || "12000000000";
      return new Response(JSON.stringify({
        ok: true,
        nowMs,
        blockNum,
        blockTs,
        gasWei,
        remaining: rem,
        capToday,
        dailyCap: dailyCap || capToday,
        depositedToday: used || "0",
        depositsOpen: open !== "0",
        rateBps: Number(rate || "25000"),
        minDai: minD || "0",
        slotStartMs: win.startMs,
        nextOpenMs: win.nextMs,
        nextBjHour: win.nextBjH,
      }), { status: 200, headers });
    } catch (e) {
      err = String((e && e.message) || e);
    }
  }
  return new Response(JSON.stringify({ ok: false, error: err, nowMs: Date.now() }), {
    status: 502,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
