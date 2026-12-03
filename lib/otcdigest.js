// 🤖 订单通知「一小时汇报一次」（站长 2026-12-03：「机器人订单通知频繁了，修复下」「一小时汇报一次」）
// 起因：做市 / 套利机器人跟着 DEX 价格不停撤单换价，每撤一次就给那个钱包发一条站内信 + 手机推送 + DeBox 私信
//   （12-03 查最近 3 小时：官方做市机器人钱包 86 条「已撤单」，几个第三方做市钱包各 20～40 条）。
// 规则：
//   ① 本站自己的钱包（地址登记表里 k: "wallet" 的）：订单通知一律攒着，整点后发一条汇总。
//   ② 其他钱包：每个整点小时里前 DQ_LIM 条照常立刻发；从第 DQ_LIM+1 条起改成整点汇总，
//      之后只要每个小时都还有新通知就一直按小时汇总；中间安静满一个整点小时，才恢复逐条立刻发。
//      机器人一直在换单，所以会一直按小时汇总；普通客户偶尔一阵子多，安静一小时就恢复逐条通知。
//   ③ 本站自己的合约（如批量扫单路由，k: "contract"）：没有人能收它的通知，直接不发。
// 状态整个存在 KV 一个键里（otcw:dq），一轮只读一次、有变化才写一次。
import { ADDRESSES } from "./addresses.js";

export const DQ_LIM = 3;
const HOUR = 3600e3, MAX_LINES = 12;
const OWN_WALLETS = new Set(ADDRESSES.filter((x) => x.k === "wallet").map((x) => x.a.toLowerCase()));
const OWN_CONTRACTS = new Set(ADDRESSES.filter((x) => x.k === "contract").map((x) => x.a.toLowerCase()));

const fmt = (v) => v.toLocaleString("en-US", { maximumFractionDigits: v !== 0 && Math.abs(v) < 0.01 ? 8 : 4 });
const sums = (o) => Object.keys(o).map((s) => fmt(o[s]) + " " + s).join(" + ") || "—";
const hhmm = (t) => String(new Date(t + 8 * HOUR).getUTCHours()).padStart(2, "0") + ":00";

// info：{ lb: 显示名（如「AiLGNS 买单」），ty: fill 我的单成交 / take 我吃别人的单 / cxl 撤单退回 / exp 到期退回，
//         a: [数量, 币]（付出 / 卖出 / 退回），b: [数量, 币]（收到），sell: 是不是卖单，nm: 卡牌 / 域名名字 }
function addTo(q, x, now) {
  q = q || { t0: now, g: {} };
  const k = x.lb + "|" + x.ty, g = q.g[k] || (q.g[k] = { lb: x.lb, ty: x.ty, sell: !!x.sell, n: 0, a: {}, b: {}, nm: [] });
  g.n++;
  if (x.a && x.a[0] > 0) g.a[x.a[1]] = (g.a[x.a[1]] || 0) + x.a[0];
  if (x.b && x.b[0] > 0) g.b[x.b[1]] = (g.b[x.b[1]] || 0) + x.b[0];
  if (x.nm && g.nm.length < 3 && !g.nm.includes(x.nm)) g.nm.push(x.nm);
  return q;
}

const ORDER = { fill: 0, take: 1, exp: 2, cxl: 3 };
export function dqText(addr, q, now) {
  const gs = Object.values(q.g).sort((x, y) => (ORDER[x.ty] - ORDER[y.ty]) || (y.n - x.n));
  const names = (g) => (g.nm.length ? "（" + g.nm.join("、") + (g.n > g.nm.length ? " 等" : "") + "）" : "");
  const lines = gs.slice(0, MAX_LINES).map((g) => {
    if (g.ty === "fill") return `🎉 ${g.lb}成交 ${g.n} 笔${names(g)}：${g.sell ? "卖出" : "付出"} ${sums(g.a)}，收到 ${sums(g.b)}`;
    if (g.ty === "take") return `✅ 吃单 ${g.n} 笔（${g.lb}）${names(g)}：付出 ${sums(g.a)}，收到 ${sums(g.b)}（已扣手续费）`;
    if (g.ty === "exp") return `⏰ ${g.lb}到期未成交 ${g.n} 张，共退回 ${sums(g.a)} 到你的钱包`;
    return `↩️ ${g.lb}撤单 ${g.n} 次，每次都已退回你的钱包`;
  });
  if (gs.length > MAX_LINES) lines.push(`……还有 ${gs.length - MAX_LINES} 类，详见下面的成交记录`);
  const end = Math.floor(now / HOUR) * HOUR, start = Math.floor(q.t0 / HOUR) * HOUR;
  return [`🤖 订单动态 · 每小时汇总（北京时间 ${hhmm(start)}–${hhmm(end)}）`,
    "这个钱包订单通知比较多，改成每小时汇总一条：", ...lines, "",
    "📋 我的全部成交记录：https://ailgns.dev/#/trades/" + addr].join("\n");
}

// st：上一轮存下的状态（没有就传 null）；msgs：[[地址, 文字, info], …]；返回 { out: [[地址, 文字], …]（这一轮该发的）, st, changed }
export function dqApply(st, msgs, now) {
  st = st && st.a ? st : { a: {} };
  const A = st.a, H = Math.floor(now / HOUR), out = [];
  let changed = false;
  // 1) 以前的整点小时攒下的：整点一过就发汇总
  for (const a of Object.keys(A)) {
    const e = A[a];
    if (e.q && Math.floor(e.q.t0 / HOUR) < H) { out.push([a, dqText(a, e.q, now)]); e.q = null; changed = true; }
  }
  // 2) 这一轮的新通知
  for (const [addr, text, info] of msgs) {
    const a = String(addr || "").toLowerCase();
    if (OWN_CONTRACTS.has(a)) continue; // 本站合约：没人收得到
    // h 这条记的是哪个整点小时；n 这小时几条；m 这小时是否已经在汇总；p / pm 上一个小时的 n / m
    const e = A[a] || (A[a] = { h: H, n: 0, m: 0, p: 0, pm: 0, q: null });
    if (e.h !== H) { const prev = e.h === H - 1; e.p = prev ? e.n : 0; e.pm = prev ? e.m : 0; e.n = 0; e.m = 0; e.h = H; }
    e.n++; changed = true;
    if (info && (OWN_WALLETS.has(a) || e.n > DQ_LIM || e.p > DQ_LIM || (e.pm && e.p > 0))) { e.q = addTo(e.q, info, now); e.m = 1; }
    else out.push([a, text]);
  }
  // 3) 清理：上一小时以前就没动静、也没有攒着没发的
  for (const a of Object.keys(A)) { const e = A[a]; if (!e.q && e.h < H - 1) { delete A[a]; changed = true; } }
  return { out, st, changed };
}
