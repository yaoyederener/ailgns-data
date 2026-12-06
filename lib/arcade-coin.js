// 🎮 全站小游戏统一「乐园币」与三币（DAI / AiLGNS / LGNS）充值核验引擎（2026-12-03）
// 安全红线：
//   1. 零私钥：服务器只「核对」链上转账回执，所有付款直达官方收入钱包 PAY_TO（lib/addresses.js 已登记）；
//   2. 乐园币是全站小游戏（/play/）通用的道具/复活/皮肤/冲榜消耗积分，不提现、不转赠、非赌博；
//   3. 三币报价口径与全站麻将/掼蛋房卡一致：DAI 1:1、AiLGNS 按池价 ×1.0、LGNS 按池价 ×0.5。
import { recoverAddress } from "./evmsig.js";
import { rpc } from "./pixel.js";
import { primaryLabels } from "./oracle.js";

export const PAY_TO = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
export const TOKENS = {
  dai: { sym: "DAI", addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", dec: 18, show: 2 },
  ailgns: { sym: "AiLGNS", addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", dec: 18, show: 6, pair: "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0", daiAt: 1, k: 1 },
  lgns: { sym: "LGNS", addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", dec: 9, show: 2, pair: "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0", daiAt: 1, k: 0.5 },
};
export const PACKS = [
  { id: "p1", idx: 1, dai: 1, coins: 100 },
  { id: "p5", idx: 2, dai: 5, coins: 550 },
  { id: "p20", idx: 3, dai: 20, coins: 2400 },
  { id: "p50", idx: 4, dai: 50, coins: 6500 },
];
export const WELCOME_COINS = 50; // 首次免费签名登录赠送 50 体验币
export const FIRST_BONUS = 2; // 首充双倍
export const SIGN_DAYS = 7;
export const QUOTE_TTL = 1800; // 报价 30 分钟内有效
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const TAG_PFX = "4152"; // "AR"
const TOP_LB = 20;
const priceCache = {};

const isAddr = (a) => /^0x[0-9a-f]{40}$/.test(String(a || ""));
const isSlug = (s) => /^[a-z0-9][a-z0-9-]{1,48}$/.test(String(s || ""));
const nowSec = () => Math.floor(Date.now() / 1000);

export function signText(addr, day) {
  return "AiLGNS Arcade\nWallet: " + addr + "\nSign to save coins & scores (0 Gas, no transfer).\nDate: " + day;
}

export function authSig(b) {
  const addr = String((b && b.addr) || "").toLowerCase();
  const day = String((b && b.day) || "");
  if (!isAddr(addr)) throw new Error("钱包地址格式不对");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("请重新签名登录");
  const age = Date.now() - Date.parse(day + "T00:00:00+08:00");
  if (age < -86400e3 || age > SIGN_DAYS * 86400e3) throw new Error("签名已过期，请重新签名");
  if (recoverAddress(signText(addr, day), String((b && b.sig) || "")) !== addr) throw new Error("签名校验失败，请重试");
  return addr;
}

async function hmacHex(secret, msg) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret || "ailgns-arcade-v1-public"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const buf = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function tokenPrice(tk) {
  const T = TOKENS[tk];
  if (!T) throw new Error("不支持这个币种");
  if (tk === "dai") return 1;
  const hit = priceCache[tk];
  if (hit && Date.now() - hit.at < 15000) return hit.p;
  const r = await rpc("eth_call", [{ to: T.pair, data: "0x0902f1ac" }, "latest"], "anubis");
  if (!r || r.length < 130) throw new Error("暂时查不到 " + T.sym + " 价格，请用 DAI 付或稍后再试");
  const r0 = BigInt("0x" + r.slice(2, 66));
  const r1 = BigInt("0x" + r.slice(66, 130));
  const dai = Number(T.daiAt ? r1 : r0) / 1e18;
  const tok = Number(T.daiAt ? r0 : r1) / 10 ** T.dec;
  const p = (dai / tok) * T.k;
  if (!(p > 0) || !isFinite(p) || dai < 100) throw new Error("暂时查不到 " + T.sym + " 价格，请先用 DAI 付");
  priceCache[tk] = { at: Date.now(), p };
  return p;
}

export async function quotePack(env, packId, tk) {
  const pack = PACKS.find((x) => x.id === packId);
  const T = TOKENS[tk];
  if (!pack || !T) throw new Error("套餐或币种参数不对");
  const p = await tokenPrice(tk);
  const unit = 10 ** T.show;
  const shown = Math.ceil((pack.dai / p) * unit - 1e-9);
  const amount = (BigInt(shown) * 10n ** BigInt(T.dec - T.show)).toString();
  const ts = nowSec();
  const secret = String((env && env.FEEDBACK_KEY) || "ailgns-arcade-v1-salt");
  const mac = (await hmacHex(secret, ["arc", T.addr, amount, pack.id, ts].join("|"))).slice(0, 16);
  const tag = TAG_PFX + pack.idx.toString(16).padStart(2, "0") + ts.toString(16).padStart(8, "0") + mac;
  const showStr = (shown / unit).toFixed(T.show).replace(/\.?0+$/, "");
  return {
    pack: pack.id,
    dai: pack.dai,
    coins: pack.coins,
    tk,
    sym: T.sym,
    token: T.addr,
    payTo: PAY_TO,
    amount,
    show: showStr,
    price: Number(p.toFixed(6)),
    tag,
    expiresAt: ts + QUOTE_TTL,
  };
}

export async function loadUser(kv, addr) {
  if (!isAddr(addr)) return null;
  const u = (await kv.get("arc:u:" + addr, "json")) || null;
  return u;
}

function makeFreshUser() {
  return { coins: WELCOME_COINS, welcome: 1, recharges: 0, spentCoins: 0, paidDai: 0, updatedAt: nowSec() };
}

export async function loginUser(kv, b) {
  const addr = authSig(b);
  let u = await loadUser(kv, addr);
  let grantedWelcome = false;
  if (!u) {
    u = makeFreshUser();
    grantedWelcome = true;
    await kv.put("arc:u:" + addr, JSON.stringify(u));
    const st = (await kv.get("arc:stats", "json")) || { players: 0, recharges: 0, paidDai: 0, spentCoins: 0, buys: 0 };
    st.players = (st.players || 0) + 1;
    await kv.put("arc:stats", JSON.stringify(st));
  }
  return { ok: true, addr, coins: u.coins, welcome: grantedWelcome, firstBonus: (u.recharges || 0) === 0, recharges: u.recharges || 0 };
}

export async function verifyRecharge(kv, env, txHash) {
  const tx = String(txHash || "").toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(tx)) throw new Error("交易哈希格式不对");
  const prev = await kv.get("arc:tx:" + tx, "json");
  if (prev) {
    const u = await loadUser(kv, prev.from);
    return { ok: true, already: true, coins: u ? u.coins : prev.credited, credited: prev.credited, bonus: prev.bonus, sym: prev.sym };
  }
  const [txo, rc] = await Promise.all([
    rpc("eth_getTransactionByHash", [tx], "anubis"),
    rpc("eth_getTransactionReceipt", [tx], "anubis"),
  ]);
  if (!txo || !rc) throw new Error("链上还查不到这笔交易，请等几秒重试");
  if (rc.status !== "0x1") throw new Error("这笔链上转账执行失败了");
  const toTok = String(txo.to || "").toLowerCase();
  const tkEntry = Object.entries(TOKENS).find(([, v]) => v.addr === toTok);
  if (!tkEntry) throw new Error("不是支持的充值代币（仅支持 Anubis 链 DAI / AiLGNS / LGNS）");
  const [tk, T] = tkEntry;
  const input = String(txo.input || "").toLowerCase();
  if (input.slice(0, 10) !== "0xa9059cbb" || input.length < 138 + 28) throw new Error("这笔转账不是乐园币充值订单");
  const tail = input.slice(138);
  if (!tail.startsWith(TAG_PFX) || tail.length < 28) throw new Error("充值订单校验码无效");
  const packIdx = parseInt(tail.slice(4, 6), 16);
  const ts = parseInt(tail.slice(6, 14), 16);
  const mac = tail.slice(14, 30);
  const pack = PACKS.find((x) => x.idx === packIdx);
  if (!pack) throw new Error("充值档位不存在");
  if (Math.abs(nowSec() - ts) > 3 * 86400) throw new Error("这笔充值报价已超过 3 天有效期");

  const expectedAmt = BigInt("0x" + input.slice(74, 138)).toString();
  const secret = String((env && env.FEEDBACK_KEY) || "ailgns-arcade-v1-salt");
  const wantMac = (await hmacHex(secret, ["arc", T.addr, expectedAmt, pack.id, ts].join("|"))).slice(0, 16);
  if (mac !== wantMac) throw new Error("充值报价防伪码不匹配，请联系客服");

  const from = String(txo.from || "").toLowerCase();
  let paid = 0n;
  for (const lg of rc.logs || []) {
    if (
      String(lg.address || "").toLowerCase() === T.addr &&
      lg.topics && lg.topics[0] === TRANSFER_TOPIC &&
      "0x" + String(lg.topics[1] || "").slice(26).toLowerCase() === from &&
      "0x" + String(lg.topics[2] || "").slice(26).toLowerCase() === PAY_TO
    ) {
      paid += BigInt(lg.data || "0x0");
    }
  }
  if (paid < BigInt(expectedAmt)) throw new Error("实际到账金额不足报价金额");

  let u = await loadUser(kv, from);
  if (!u) u = makeFreshUser();
  const isFirst = (u.recharges || 0) === 0;
  const credited = pack.coins * (isFirst ? FIRST_BONUS : 1);
  u.coins = (u.coins || 0) + credited;
  u.recharges = (u.recharges || 0) + 1;
  u.paidDai = (u.paidDai || 0) + pack.dai;
  u.updatedAt = nowSec();
  await kv.put("arc:tx:" + tx, JSON.stringify({ from, tk, sym: T.sym, pack: pack.id, dai: pack.dai, credited, bonus: isFirst ? FIRST_BONUS : 1, at: nowSec() }));
  await kv.put("arc:u:" + from, JSON.stringify(u));

  const st = (await kv.get("arc:stats", "json")) || { players: 0, recharges: 0, paidDai: 0, spentCoins: 0, buys: 0 };
  st.recharges = (st.recharges || 0) + 1;
  st.paidDai = (st.paidDai || 0) + pack.dai;
  await kv.put("arc:stats", JSON.stringify(st));
  // 按北京日期同步累计每日乐园币充值人数、笔数与金额（供 #/partner 每日营收看板统计）
  try {
    const day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    const dk = "rev:arc:d:" + day;
    const dr = (await kv.get(dk, "json")) || { n: 0, dai: 0, payers: [], tok: {} };
    dr.n = (dr.n || 0) + 1;
    dr.dai = Math.round(((dr.dai || 0) + pack.dai) * 100) / 100;
    dr.payers = Array.isArray(dr.payers) ? dr.payers : [];
    if (dr.payers.indexOf(from) < 0 && dr.payers.length < 2000) dr.payers.push(from);
    dr.tok = dr.tok || {};
    const paidAmt = Number(paid) / 10 ** T.dec;
    dr.tok[T.sym] = Math.round(((dr.tok[T.sym] || 0) + paidAmt) * 1e4) / 1e4;
    await kv.put(dk, JSON.stringify(dr), { expirationTtl: 100 * 86400 });
  } catch (e) {}

  return { ok: true, already: false, coins: u.coins, credited, bonus: isFirst ? FIRST_BONUS : 1, sym: T.sym, dai: pack.dai };
}

export async function buyItem(kv, b) {
  const addr = authSig(b);
  const game = String(b.game || "");
  const item = String(b.item || "").slice(0, 40);
  const cost = Math.floor(Number(b.cost || 0));
  if (!isSlug(game)) throw new Error("游戏标识不对");
  if (!item || !/^[a-zA-Z0-9_-]{1,40}$/.test(item)) throw new Error("道具标识不对");
  if (!(cost >= 1 && cost <= 5000)) throw new Error("道具价格超出范围");

  let u = await loadUser(kv, addr);
  if (!u) u = makeFreshUser();
  if ((u.coins || 0) < cost) {
    return { ok: false, needCoins: true, balance: u.coins || 0, cost, error: "乐园币不足，请先充值" };
  }
  u.coins -= cost;
  u.spentCoins = (u.spentCoins || 0) + cost;
  u.updatedAt = nowSec();
  await kv.put("arc:u:" + addr, JSON.stringify(u));

  // 更新全局与单游戏消费统计（供 AI 游戏工厂自动优化选题）
  const [st, gs] = await Promise.all([
    kv.get("arc:stats", "json"),
    kv.get("arc:gstat:" + game, "json"),
  ]);
  const s2 = st || { players: 0, recharges: 0, paidDai: 0, spentCoins: 0, buys: 0 };
  s2.spentCoins = (s2.spentCoins || 0) + cost;
  s2.buys = (s2.buys || 0) + 1;
  const g2 = gs || { plays: 0, buys: 0, spentCoins: 0, items: {} };
  g2.buys = (g2.buys || 0) + 1;
  g2.spentCoins = (g2.spentCoins || 0) + cost;
  g2.items[item] = (g2.items[item] || 0) + 1;
  await Promise.all([
    kv.put("arc:stats", JSON.stringify(s2)),
    kv.put("arc:gstat:" + game, JSON.stringify(g2)),
  ]);

  return { ok: true, balance: u.coins, game, item, cost, receipt: "rc_" + Date.now().toString(36) };
}

export async function submitScore(kv, b) {
  const addr = authSig(b);
  const game = String(b.game || "");
  const sc = Math.floor(Number(b.score || 0));
  if (!isSlug(game)) throw new Error("游戏标识不对");
  if (!(sc >= 0 && sc <= 100000000)) throw new Error("分数范围不对");

  const lb = (await kv.get("arc:lb:" + game, "json")) || [];
  const idx = lb.findIndex((x) => x.a === addr);
  if (idx < 0) lb.push({ a: addr, s: sc, t: Date.now() });
  else if (sc > lb[idx].s) lb[idx] = { a: addr, s: sc, t: Date.now() };
  lb.sort((x, y) => y.s - x.s);
  const trimmed = lb.slice(0, TOP_LB);
  await kv.put("arc:lb:" + game, JSON.stringify(trimmed));

  const gs = (await kv.get("arc:gstat:" + game, "json")) || { plays: 0, buys: 0, spentCoins: 0, items: {} };
  gs.plays = (gs.plays || 0) + 1;
  await kv.put("arc:gstat:" + game, JSON.stringify(gs));

  const rank = trimmed.findIndex((x) => x.a === addr) + 1;
  return { ok: true, rank: rank || null, best: idx >= 0 ? Math.max((lb[idx] && lb[idx].s) || sc, sc) : sc };
}

export async function saveProgress(kv, b) {
  const addr = authSig(b);
  const game = String(b.game || "");
  if (!isSlug(game)) throw new Error("游戏标识不对");
  if (!b.data || typeof b.data !== "object") throw new Error("存档数据不对");
  const raw = JSON.stringify(b.data);
  if (raw.length > 8192) throw new Error("存档数据过大");
  await kv.put("arc:save:" + game + ":" + addr, raw);
  return { ok: true, bytes: raw.length, at: nowSec() };
}

export async function getBoard(kv, game) {
  if (!isSlug(game)) return [];
  const lb = (await kv.get("arc:lb:" + game, "json")) || [];
  let labels = {};
  try {
    if (lb.length) labels = (await primaryLabels(lb.map((x) => x.a))) || {};
  } catch (e) { /* 名字查询失败不影响榜单 */ }
  return lb.map((x) => ({ a: x.a, n: labels[x.a] || "", s: x.s, t: x.t }));
}

export async function getState(kv, addr, game) {
  const [u, st, board, gs, save] = await Promise.all([
    isAddr(addr) ? loadUser(kv, addr) : null,
    kv.get("arc:stats", "json"),
    isSlug(game) ? getBoard(kv, game) : [],
    isSlug(game) ? kv.get("arc:gstat:" + game, "json") : null,
    isAddr(addr) && isSlug(game) ? kv.get("arc:save:" + game + ":" + addr, "json") : null,
  ]);
  // 附带三币实时参考价，读取失败不阻塞页面
  let prices = { dai: 1, ailgns: null, lgns: null };
  try { prices.ailgns = Number((await tokenPrice("ailgns")).toFixed(4)); } catch (e) {}
  try { prices.lgns = Number((await tokenPrice("lgns")).toFixed(4)); } catch (e) {}
  return {
    packs: PACKS,
    welcomeCoins: WELCOME_COINS,
    firstBonus: FIRST_BONUS,
    payTo: PAY_TO,
    tokens: { dai: TOKENS.dai.addr, ailgns: TOKENS.ailgns.addr, lgns: TOKENS.lgns.addr },
    prices,
    user: u ? { coins: u.coins || 0, firstBonus: (u.recharges || 0) === 0, recharges: u.recharges || 0, spentCoins: u.spentCoins || 0 } : null,
    save: save || null,
    stats: st || { players: 0, recharges: 0, paidDai: 0, spentCoins: 0, buys: 0 },
    gameStats: gs || { plays: 0, buys: 0, spentCoins: 0 },
    board,
  };
}
