// OTC 挂单动态通知：定时任务每 5 分钟调用一次，读各市场托管合约新的成交 / 撤单 / 到期退回事件。
// 市场：AiLGNS（Anubis）、LGNS（Anubis）、LGNS（Polygon），合约代码相同，各链各一份
// ① 私信：按钱包地址找到在 DeBox 机器人里绑定过的用户，通知挂单人（成交时也通知吃单人）
// ② 每小时播报：累计成交 + 本小时新增 + 合约安全 + 高价求购单 + 初心，整点发到 DeBox 群（没成交也没好求购单就不发）
// ③ 好单私信：比 DEX 买得便宜的出售单，私信关注机器人的人（一小时最多一次）；营销群里的好单合进每小时播报
//    群 gid 默认是下面 GROUPS 里的两个群，也可以用 Cloudflare 环境变量 DEBOX_GROUP_ID（多个用逗号隔开）覆盖
import { RPCS } from "../../lib/teamlib.js";
import { sendDebox, sendDeboxFans } from "../../lib/debox.js";
import { pushMany } from "../../lib/inbox.js";
import { dqApply, DQ_LIM } from "../../lib/otcdigest.js";
import { addRebate, sampleLiquidity } from "../../lib/lp.js";
import { rebuildIfNeeded } from "../../lib/pixel.js";
import { bjDay } from "../../lib/stats.js";
import { GP_MAX, SEED } from "../../lib/guide.js";
import { addVol, addVolBatch } from "../../lib/rank.js";
import { addHonor, addHonorBatch, ymOf } from "../../lib/honor.js";
import { nmTop } from "../../lib/nmtop.js";
import { oracleNotify } from "../../lib/ornotify.js";
import { alertOwner, lagAlert } from "../../lib/alert.js";
import { claimLines } from "../../lib/bcclaim.js";
import { GROUP, OLD_GROUPS } from "../../lib/group.js";

// kv：进度等 KV 键的前缀（AiLGNS 沿用原来的键）；deploy：合约部署区块，第一次运行从这里开始读；otc 空着 = 还没部署，跳过
// pd：单价显示几位小数；dex：AiLGNS 才说「比官方 DEX 买更便宜」（LGNS 在 DEX 买不扣税，不这么说）
// sellTax：LGNS 在 DEX 卖出扣的手续费（Polygon 固定 5%，Anubis 动态，常见 50% 左右），求购单推送时提一句
const POLYGON_RPCS = ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"];
export const MARKETS = [
  { key: "ailgns", sym: "AiLGNS", chain: "Anubis", otc: "0x4e730be6d46be71223ded5a32dc45799f6d4bc15", dec: 18, rpcs: RPCS, tx: "https://ailgns.dev",
    pair: "0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0", pairDai: 1, pd: 2, kv: "otcw:", deploy: 17798035, backfill: true, dex: true, link: "https://ailgns.dev" },
  { key: "lgns", sym: "LGNS", chain: "Anubis", otc: "0xb6a7a3be9a17ad241665ab9bddbd9a573d488818", dec: 9, rpcs: RPCS, tx: "https://ailgns.dev",
    pair: "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0", pairDai: 1, pd: 4, kv: "otcw:lgns:", deploy: 17936478, sellTax: "约 50%（动态）", link: "https://ailgns.dev" },
  { key: "plgns", sym: "LGNS", chain: "Polygon", otc: "0x4060f38d3e837843b69014d9f85ecfb3e29fa2db", dec: 9, rpcs: POLYGON_RPCS, tx: "https://polygonscan.com/tx/",
    pair: "0x882df4b0fb50a229c3b4124eb18c759911485bfb", pairDai: 0, pd: 4, kv: "otcw:plgns:", deploy: 96510526, sellTax: "5%", link: "https://ailgns.dev" },
  // gLGNS（Anubis，18 位）：DEX 买卖不扣税
  { key: "glgns", sym: "gLGNS", chain: "Anubis", otc: "0x2b0ab121d60f823fffc4cef75af26055df388e2b", dec: 18, rpcs: RPCS, tx: "https://ailgns.dev",
    pair: "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d", pairDai: 0, pd: 2, kv: "otcw:glgns:", deploy: 18004618, link: "https://ailgns.dev" },
  // 官方 AiLGNS/LGNS 流动性凭证 LP（Anubis，18 位）：DEX 上没有报价（没有 pair）→ 不推好单、不记指导价；成交通知和最近成交照常
  { key: "lp", sym: "LP", chain: "Anubis", otc: "0xfeeaa5f8a104836d15b492399b2ea587a41c4771", dec: 18, qd: 8, rpcs: RPCS, tx: "https://ailgns.dev", pd: 0, kv: "otcw:lp:", deploy: 19978379, link: "https://ailgns.dev" },
  // RM（Rome，第三方项目的币，9 位）：DEX 上是 RM/USDT 池子（USDT 6 位小数），这里的市价换算只认 18 位的 DAI，所以不填 pair → 不推好单、不记指导价；成交通知和最近成交照常
  // fLGNS（Fun Longinus，第三方项目的币，18 位）：站长 2026-11-26「冷启动，不宣传」→ 不填 pair，所以不往群里推好单、不记指导价；成交通知和最近成交照常
  { key: "flgns", sym: "fLGNS", chain: "Anubis", otc: "0x5449ad74dd30360ee2f77e0a82a69053e3c48993", dec: 18, rpcs: RPCS, tx: "https://ailgns.dev", pd: 4, kv: "otcw:flgns:", deploy: 20064973, link: "https://ailgns.dev" },
  { key: "rm", sym: "RM", chain: "Anubis", otc: "0x0fddaa1a312699b2ae43e2b43d8f7595087e21d0", dec: 9, rpcs: RPCS, tx: "https://ailgns.dev", pd: 2, kv: "otcw:rm:", deploy: 19990935, link: "https://ailgns.dev" },
  // AWAKE NFT 卡牌（AwakeNftEscrow）：整张成交，价格就是成交 DAI；没有 DEX 市价，不推「低于市价好单」
  { key: "nft", sym: "AWAKE NFT", chain: "Anubis", nft: true, otc: "0x8c67912b3ed44f4512c2f22b7b2263f6659396ed", dec: 0, rpcs: RPCS, tx: "https://ailgns.dev", pd: 2, kv: "otcw:nft:", deploy: 18008025, link: "https://ailgns.dev" },
  // 域名市场：V1 旧单托管 + V2 新版（2% 买 + 4% 卖）共存；成交通知显示域名
  { key: "nm_ailgns", sym: ".ailgns 域名", kind: "域名", chain: "Anubis", nft: true, otc: "0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e", names: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", tld: "ailgns", dec: 0, rpcs: RPCS, tx: "https://ailgns.dev", pd: 2, kv: "otcw:nma:", deploy: 18161704, link: "https://ailgns.dev" },
  { key: "nm_ailgns_v2", sym: ".ailgns 域名", kind: "域名", chain: "Anubis", nft: true, v2: true, buyerFee: 0.02, sellerFee: 0.04, otc: "0x1d33577bcb069682968b080b235841daf58d7556", names: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", tld: "ailgns", dec: 0, rpcs: RPCS, tx: "https://ailgns.dev", pd: 2, kv: "otcw:nma2:", deploy: 22942397, link: "https://ailgns.dev" },
  { key: "nm_lgns", sym: ".lgns 域名", kind: "域名", chain: "Anubis", nft: true, otc: "0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d", names: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3", tld: "lgns", dec: 0, rpcs: RPCS, tx: "https://ailgns.dev", pd: 2, kv: "otcw:nml:", deploy: 18161717, link: "https://ailgns.dev" },
].filter((m) => m.otc);
const SITE = "https://ailgns.dev";
// 币名：LGNS 两条链都有，带上链名
const label = (m) => (m.key === "ailgns" ? m.sym : `${m.sym}（${m.chain}）`);
const FILLED = "0x69c74c6fcd53500d036d8a37cc9514fb69b660b99d36728e8aba82e7a53b055d"; // Filled(id, taker, amount, paid, fee, giveLeft)
const CLOSED = "0xec091cd14d8a8ba29bf6a14340c9c648295a414a131bd9ad694b621358842776"; // Closed(id, maker, refunded, expired)
// 卡牌托管合约的事件：Filled(id, taker, tokenId, price, fee)、Closed(id, maker, expired)
const NFT_FILLED = "0xdef4cdb91e8c5e2777b0bf9645ce2c7e0b64a3b3fb94e37c6d78cde1043f80cb", NFT_CLOSED = "0xecbcc0f69172bf54c6cc02c6b099b70f146b61086ecdbc4d1e3c44b4f689bbd6";
const filledTopic = (m) => (m.nft ? NFT_FILLED : FILLED), closedTopic = (m) => (m.nft ? NFT_CLOSED : CLOSED);
// 一笔成交的 DAI 金额（送会员、累计成交额用）：卡牌成交 = 成交价；代币成交：卖单看吃单人付的 DAI，买单看吃单人拿走的 DAI
const fillDai = (m, o, d) => (m.nft ? num(d[1]) : o.sell ? num(d[1]) : num(d[0]));
const GET_ORDERS = "0x8f72fc77", COUNT = "0x35daa731";
const GROUPS = [GROUP.gid].concat(OLD_GROUPS); // 站长 2026-12-02：换到新群「Ailgns OTC2群」（pnydd9dc）；老群 fvg4wksw 也一直播（站长 2026-12-03：「一直播，但是不要引导加新群」——播报里那行「请加新群」已去掉）。以前的说明： 站长 2026-11-08 定：只播「Ailgns OTC」这一个群（fvg4wksw）；8c62txey 机器人不在群里、oes8etcm 是旧群，都不要了
const BACKFILL_STEPS = 6; // 每次最多补查几段（每段 5000 个块），几轮就补完

// 在 OTC 成交过的地址（挂单被吃的挂单人 + 吃单人）记下来，并累计成交额（DAI）：
// otct:<地址> 记所有成交；送会员只看 otcq:<地址>：单笔成交满 50 DAI 才算（防小额刷单刷会员），满一笔送初级 VIP，累计满 1 万 DAI 送高级 VIP
// 三个市场的成交额合并累计（DAI 两条链都是 18 位）
const VIP_MIN_FILL = 49.9; // 规则是满 50 DAI；客户填 50，抹掉零头后常常成交 49.97～49.9999（2026-12-28 查过 7 天有 4 位因此没算上会员），留 0.1 的余地。下面 VIP_MIN_WEI、member.js 的 NEAR 要一致
const OLD_VIP_CUTOFF = { anubis: 17967579, polygon: 96531101 }; // 和 functions/api/member.js 的 OTC_VIP_CUTOFF 一样
async function markTraders(m, kv, logs, cache, live = false) {
  const deltas = {}; // 这批新成交给排行榜加的量
  for (const l of logs) {
    if (l.topics[0] !== filledTopic(m)) continue;
    const key = "otcf:" + l.transactionHash + ":" + parseInt(l.logIndex, 16);
    if (await kv.get(key)) continue; // 记过了（补记和正常进度会有重叠）
    const id = parseInt(l.topics[1], 16), o = cache[id] || (cache[id] = await order(m, id)), d = words(l.data);
    const vol = fillDai(m, o, d);
    for (const a of new Set([o.maker, ("0x" + l.topics[2].slice(26)).toLowerCase()])) {
      if (NAME_SWEEP_SET.has(a)) continue;
      const r = (await kv.get("otct:" + a, "json")) || { id, tx: l.transactionHash, block: parseInt(l.blockNumber, 16), chain: m.chain.toLowerCase() };
      r.vol = (r.vol || 0) + vol;
      r.n = (r.n || 0) + 1;
      await kv.put("otct:" + a, JSON.stringify(r));
      const d = deltas[a] || (deltas[a] = [0, 0]);
      d[0] += vol;
      d[1] += 1;
    }
    await kv.put(key, "1");
  }
  await addVol(kv, deltas);
  await markVip(m, kv, logs, cache, live);
}
// live：正常进度读到的新成交（补记以前的成交时不算），新送出的初级 VIP 记进 st:v:<北京日期>，内部群日报用
async function markVip(m, kv, logs, cache, live = false) {
  const hd = {}; // 荣耀榜（总榜 / 月榜）这批新加的量
  for (const l of logs) {
    if (l.topics[0] !== filledTopic(m)) continue;
    const key = "otcq:f:" + l.transactionHash + ":" + parseInt(l.logIndex, 16);
    if (await kv.get(key)) continue;
    const id = parseInt(l.topics[1], 16), o = cache[id] || (cache[id] = await order(m, id)), d = words(l.data);
    const vol = fillDai(m, o, d);
    if (vol >= VIP_MIN_FILL) {
      for (const a of new Set([o.maker, ("0x" + l.topics[2].slice(26)).toLowerCase()])) {
        if (NAME_SWEEP_SET.has(a)) continue;
        const old = await kv.get("otcq:" + a, "json"), r = old || { id, tx: l.transactionHash, block: parseInt(l.blockNumber, 16), chain: m.chain.toLowerCase() };
        const first = (await kv.get("otct:" + a, "json")) || {}; // 50 DAI 门槛之前就成交过的老用户本来就有会员，不算新送的
        if (!old && live && !(first.block < (OLD_VIP_CUTOFF[first.chain || "anubis"] || 0))) {
          const dk = "st:v:" + bjDay(), list = (await kv.get(dk, "json")) || [];
          if (!list.includes(a)) { list.push(a); await kv.put(dk, JSON.stringify(list), { expirationTtl: 90 * 86400 }); }
        }
        r.vol = (r.vol || 0) + vol;
        r.n = (r.n || 0) + 1;
        await kv.put("otcq:" + a, JSON.stringify(r));
        const h = hd[a] || (hd[a] = [0, 0]);
        h[0] += vol;
        h[1] += 1;
      }
    }
    await kv.put(key, "1");
  }
  await addHonor(kv, hd, live);
}
// 加了 50 DAI 门槛后，三个市场以前的成交从部署区块起重新补记一遍（只补 otcq，otct 已经记过）
// ---------- 按地址记成交（客户在「成交查询」里按地址查）：tr:<地址> 最多存最近 300 条 ----------
const TR_MAX = 300, tsCache = {};
async function blockTime(m, bn) {
  const k = m.chain + bn;
  if (!tsCache[k]) tsCache[k] = parseInt((await rpc(m, "eth_getBlockByNumber", ["0x" + bn.toString(16), false])).timestamp, 16);
  return tsCache[k];
}
// 预言家「贡献榜」：按北京日、按市场记每个地址付的手续费（币 OTC 吃单方付 1%，卡牌买家付 3%，都按 DAI 金额算）→ or:fee:<日>:<市场> = { 地址: DAI }
const feeDay = (ts) => new Date((ts + 8 * 3600) * 1000).toISOString().slice(0, 10);
const SWEEP_ROUTER = "0x6ec474047a6c12d0cab53855a990c1c8b3996c20", NAME_SWEEP_ROUTER = "0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e", NAME_SWEEP_ROUTER_V2 = "0x3ec3bc5683e3a3092264f543c98184832e015501", MATCHER = "0xdcc5354175d60ffc8364e71e792fcd66366f00fe";
const NAME_SWEEP_SET = new Set([NAME_SWEEP_ROUTER, NAME_SWEEP_ROUTER_V2]);
const NAME_BOUGHT = "0xe289b66243dd752e329230e70faee25e16a1a962b79df1ab216a90ccb71f8c02"; // AilgnsNameSweepRouter(V1/V2) NameBought(market, orderId, buyer, tokenId, price, fee)
// 从 AilgnsNameSweepRouter(V1/V2) 的 NameBought 事件精确还原真实买家与买方实付手续费（兼容 EIP-5792 / 7702 / AA 代付，不依赖外层 tx.from）
async function nameSweepBuyers(m, txHash, rcCache) {
  if (rcCache && rcCache[txHash]) return rcCache[txHash];
  const rc = await rpc(m, "eth_getTransactionReceipt", [txHash]);
  if (!rc || !Array.isArray(rc.logs)) return null; // 节点暂时没返回回执：交由调用方重试，绝不写死跳过
  const map = {};
  for (const lg of rc.logs) {
    if (!NAME_SWEEP_SET.has(String(lg.address || "").toLowerCase())) continue;
    if (!lg.topics || String(lg.topics[0] || "").toLowerCase() !== NAME_BOUGHT || lg.topics.length < 4) continue;
    const mk = "0x" + String(lg.topics[1]).slice(26).toLowerCase();
    const oid = parseInt(lg.topics[2], 16);
    const buyer = "0x" + String(lg.topics[3]).slice(26).toLowerCase();
    const dw = words(lg.data || "");
    const buyerFeeWei = dw.length >= 3 ? BigInt("0x" + dw[2]) : 0n;
    map[mk + ":" + oid] = { buyer, feeWei: buyerFeeWei };
  }
  if (rcCache) rcCache[txHash] = map;
  return map;
}
async function addFee(kv, rec, m) {
  const k = "or:fee:" + feeDay(rec.t) + ":" + rec.m;
  const adds = [];
  const pW = rec.priceWei != null ? BigInt(rec.priceWei) : null;
  const feeFromBps = (bps, fallbackRate) => pW !== null ? weiToNum((pW * BigInt(bps)) / 10000n, 4) : r4(rec.dai * fallbackRate);
  let payer = rec.nft ? (rec.makerSide === "卖" ? rec.taker : rec.maker) : rec.taker;
  if (payer === SWEEP_ROUTER && m && rec.tx) { // 币 OTC 批量扫单：手续费是发起这笔交易的人付的，记到他名下
    try { const t = await rpc(m, "eth_getTransactionByHash", [rec.tx]); payer = t && t.from ? String(t.from).toLowerCase() : ""; } catch (e) { payer = ""; }
  }
  const baseTag = (rec.tx || "") + ":" + (rec.li != null ? rec.li : rec.id);
  if (payer && payer !== MATCHER && !NAME_SWEEP_SET.has(payer)) {
    const fee = m && m.v2 ? feeFromBps(200, m.buyerFee || 0.02) : (rec.nft ? feeFromBps(300, 0.03) : r4(rec.dai * 0.01));
    if (fee > 0) adds.push([payer, fee, baseTag + ":b"]);
  }
  // V2 域名市场卖方成交扣 4%（BigInt 4 位小数精度，0.001 DAI 起均不丢零头）：无论买家直买或扫单，卖家都在这里一次性记账
  if (m && m.v2 && m.sellerFee > 0 && rec.makerSide === "卖" && rec.maker && rec.maker !== MATCHER && !NAME_SWEEP_SET.has(rec.maker)) {
    const sFee = feeFromBps(400, m.sellerFee);
    if (sFee > 0) adds.push([rec.maker, sFee, baseTag + ":s"]);
  }
  if (!adds.length) return;
  const f = (await kv.get(k, "json")) || {};
  const baseSeen = Array.isArray(f._seen) ? f._seen : [];
  const seen = new Set(baseSeen);
  const addedTags = [];
  let dirty = false;
  for (const [whoAddr, amt, tag] of adds) {
    if (seen.has(tag)) continue;
    f[whoAddr] = r4((Number(f[whoAddr]) || 0) + amt);
    seen.add(tag); addedTags.push(tag); dirty = true;
  }
  if (dirty) {
    f._seen = [...baseSeen, ...addedTags].slice(-500);
    await kv.put(k, JSON.stringify(f));
  }
}
async function recordTrades(m, kv, logs, cache) {
  for (const l of logs) {
    if (l.topics[0] !== filledTopic(m)) continue;
    const li = parseInt(l.logIndex, 16);
    const key = "tr:f:" + l.transactionHash + ":" + li;
    if (await kv.get(key)) continue;
    const id = parseInt(l.topics[1], 16), o = cache[id] || (cache[id] = await order(m, id)), d = words(l.data), taker = ("0x" + l.topics[2].slice(26)).toLowerCase(), bn = parseInt(l.blockNumber, 16);
    const ts = await blockTime(m, bn);
    let rec, priceWei = null;
    if (m.nft) {
      priceWei = BigInt("0x" + d[1]);
      const price = num(d[1]);
      rec = { m: m.key, id, t: ts, tx: l.transactionHash, sym: m.sym, nft: true, tokenId: BigInt("0x" + d[0]).toString(), dai: price, maker: o.maker, taker, makerSide: o.sell ? "卖" : "买" };
    } else {
      const gd = o.sell ? m.dec : 18, wd = o.sell ? 18 : m.dec, amount = num(d[0], gd), paid = num(d[1], wd);
      const qty = o.sell ? amount : paid, dai = o.sell ? paid : amount; // 挂单币数量 / DAI 金额
      rec = { m: m.key, id, t: ts, tx: l.transactionHash, sym: m.sym, qty, dai, price: qty ? dai / qty : 0, maker: o.maker, taker, makerSide: o.sell ? "卖" : "买" };
    }
    await addFee(kv, { ...rec, li, priceWei }, m).catch(() => {});
    await addRebate(kv, rec).catch(() => {}); // 💧 做市返佣记账（挂单方 70%）
    // AiLGNS/DAI 真实成交记录（全站一份，最近 300 笔）：预言家奖池用「24 小时真实成交最高价」做预言机
    // 2026-11-12 起 LGNS 也记一份（otc:fills:lgns），给 LGNS 盘口的「最近成交」用；预言家只读 ailgns 那份
    // 2026-11-19 起所有币种市场和卡牌都记（gLGNS、Polygon LGNS、AWAKE NFT）：OTC 页「全部市场」列表的最新成交价、24 小时成交额从这里来（/api/markets）；域名市场不记
    const fpx = rec.nft ? rec.dai : rec.price;
    if (["ailgns", "lgns", "glgns", "plgns", "nft", "lp", "rm", "flgns"].indexOf(m.key) >= 0 && fpx > 0 && rec.dai >= 0.5) {
      const fk = "otc:fills:" + m.key, pr = m.key === "ailgns" ? 1000 : 1e6, fl = (await kv.get(fk, "json")) || [];
      if (!fl.some((x) => x.tx === rec.tx && x.id === rec.id)) { fl.unshift({ t: rec.t, px: Math.round(fpx * pr) / pr, dai: rec.dai, tx: rec.tx, id: rec.id, mk: rec.maker }); await kv.put(fk, JSON.stringify(fl.slice(0, 300))); }
    }
    for (const a of new Set([o.maker, taker])) {
      if (NAME_SWEEP_SET.has(a)) continue;
      const list = (await kv.get("tr:" + a, "json")) || [];
      if (!list.some((x) => x.tx === rec.tx && x.id === rec.id && x.m === rec.m)) { list.unshift(rec); await kv.put("tr:" + a, JSON.stringify(list.slice(0, TR_MAX))); }
    }
    await kv.put(key, "1");
  }
}
// 🧹 一键扫单的成交补记到客户本人名下（客户 2026-11-14：扫单买卖好几次，不显示交易记录、也没送会员）
// 原因：扫单是客户 → 扫单合约 → OTC，链上「吃单的人」是扫单合约，上面三套记账（排行榜 / 会员 / 成交记录）都记到了合约头上。
// 这里单独扫一遍「吃单的人 = 扫单合约」的成交，按发起这笔交易的钱包（tx.from）记给客户：以前的一段段补，新的每轮跟上。
// 会员门槛：单市场内一次扫单合起来满 50 DAI 就算。域名市场按 otcs:<交易哈希>:<市场key> 隔离，支持 V2 混合扫单跨 V1/V2 市场各自准确记账。
const SWEEP_MK = { ailgns: 18213000, lgns: 18213000, glgns: 19118000, nm_ailgns: 21513929, nm_ailgns_v2: 22942397, nm_lgns: 21513929 }; /* 每个市场从哪个区块开始补：币扫单最早在 18213818；域名扫单 V1 于 21513929、V2 于 22942418 */
const SWEEP_MAX_RETRY = 6; // 单笔异常交易最多重试 6 轮，超过转死信 otcs:dead:* 避免永久卡死游标
async function sweepCredit(m, kv, upto, cache, budget = 8000) {
  if (!SWEEP_MK[m.key]) return null;
  const topic = m.nft ? NFT_FILLED : FILLED;
  const routerTopic = m.nft
    ? ["0x" + NAME_SWEEP_ROUTER.slice(2).padStart(64, "0"), "0x" + NAME_SWEEP_ROUTER_V2.slice(2).padStart(64, "0")]
    : "0x" + SWEEP_ROUTER.slice(2).padStart(64, "0");
  const sk = m.kv + "sw:scan", t0 = Date.now(), chain = m.chain.toLowerCase(), rcCache = {};
  let b = Math.max(parseInt((await kv.get(sk)) || "0", 10), SWEEP_MK[m.key] - 1) + 1, n = 0;
  while (b <= upto && Date.now() - t0 < budget) {
    const to = Math.min(upto, b + 4999);
    const logs = await rpc(m, "eth_getLogs", [{ address: m.otc, fromBlock: "0x" + b.toString(16), toBlock: "0x" + to.toString(16), topics: [topic, null, routerTopic] }]);
    const byTx = {};
    for (const l of logs) (byTx[l.transactionHash] = byTx[l.transactionHash] || []).push(l);
    let cut = false;
    for (const h of Object.keys(byTx)) {
      if (Date.now() - t0 > budget) { cut = true; break; } /* 时间到：这一段没记完，进度不往前挪，下一轮接着记 */
      const txKey = h + (m.nft ? ":" + m.key : ""), key = "otcs:" + txKey;
      if (await kv.get(key)) continue;
      const bn = parseInt(byTx[h][0].blockNumber, 16), ts = await blockTime(m, bn);
      const groups = {}; // 按真实买家分组（同一交易内智能钱包打包多个买家时也能各自准确记账）
      const retryOrDead = async (reason) => {
        const rk = "otcs:retry:" + txKey, tries = parseInt((await kv.get(rk)) || "0", 10) + 1;
        if (tries >= SWEEP_MAX_RETRY) {
          await kv.put("otcs:dead:" + txKey, JSON.stringify({ h, m: m.key, bn, reason, tries, at: Date.now() }));
          await kv.put(key, "dead");
          return "dead";
        }
        await kv.put(rk, String(tries), { expirationTtl: 7 * 86400 });
        return "retry";
      };
      if (m.nft) {
        let bm = null;
        try { bm = await nameSweepBuyers(m, h, rcCache); } catch (e) { bm = null; }
        if (!bm) { if ((await retryOrDead("no_receipt")) === "retry") { cut = true; break; } continue; }
        let missing = false;
        for (const l of byTx[h]) {
          const id = parseInt(l.topics[1], 16), info = bm[String(m.otc).toLowerCase() + ":" + id] || null;
          const real = info ? info.buyer : "";
          if (!real) { missing = true; break; }
          if (real === SWEEP_ROUTER || NAME_SWEEP_SET.has(real) || real === MATCHER) continue;
          const o = cache[id] || (cache[id] = await order(m, id)), d = words(l.data), dai = fillDai(m, o, d);
          // 优先取 NameBought 的精确买方手续费（V2 下 Filled.fee 为 6% 合计，NameBought.fee 为 2% 买方实付）
          const feeWei = info && info.feeWei > 0n ? info.feeWei : (m.v2 ? (BigInt("0x" + d[1]) * 200n) / 10000n : BigInt("0x" + d[2]));
          const g = groups[real] || (groups[real] = { vol: 0, feeWei: 0n, id0: id, recs: [] });
          g.vol += dai; g.feeWei += feeWei;
          g.recs.push({ m: m.key, id, t: ts, tx: h, sym: m.sym, nft: true, tokenId: BigInt("0x" + d[0]).toString(), dai, maker: o.maker, taker: real, makerSide: o.sell ? "卖" : "买", sweep: 1 });
        }
        if (missing) { if ((await retryOrDead("missing_name_bought")) === "retry") { cut = true; break; } continue; }
      } else {
        let t = null;
        try { t = await rpc(m, "eth_getTransactionByHash", [h]); } catch (e) { t = null; }
        if (!t || !t.from) { if ((await retryOrDead("no_tx")) === "retry") { cut = true; break; } continue; }
        const real = String(t.from).toLowerCase();
        if (real !== SWEEP_ROUTER && !NAME_SWEEP_SET.has(real) && real !== MATCHER) {
          const g = groups[real] || (groups[real] = { vol: 0, feeWei: 0n, id0: 0, recs: [] });
          for (const l of byTx[h]) {
            const id = parseInt(l.topics[1], 16), o = cache[id] || (cache[id] = await order(m, id)), d = words(l.data);
            const gd = o.sell ? m.dec : 18, wd = o.sell ? 18 : m.dec, amount = num(d[0], gd), paid = num(d[1], wd);
            const qty = o.sell ? amount : paid, dai = o.sell ? paid : amount;
            g.vol += fillDai(m, o, d); g.id0 = g.id0 || id;
            g.recs.push({ m: m.key, id, t: ts, tx: h, sym: m.sym, qty, dai, price: qty ? dai / qty : 0, maker: o.maker, taker: real, makerSide: o.sell ? "卖" : "买", sweep: 1 });
          }
        }
      }
      // 逐买家、逐项幂等落账：otct/otcq 在同一 JSON 内记录 _sw 去重键（单次 KV 写入原子幂等），vol/honor/fee 各带独立幂等键，中途失败重试不重复累加
      for (const real of Object.keys(groups)) {
        const g = groups[real], vol = g.vol, id0 = g.id0, recs = g.recs, step = txKey + ":" + real;
        const r = (await kv.get("otct:" + real, "json")) || { id: id0, tx: h, block: bn, chain };
        const rSeen = Array.isArray(r._sw) ? r._sw : [];
        if (!rSeen.includes(txKey)) {
          r.vol = (r.vol || 0) + vol; r.n = (r.n || 0) + recs.length;
          r._sw = [...rSeen, txKey].slice(-40);
          await kv.put("otct:" + real, JSON.stringify(r));
        }
        const kVol = "otcs:v:" + step;
        if (!(await kv.get(kVol))) {
          await addVol(kv, { [real]: [vol, recs.length] });
          await kv.put(kVol, "1");
        }
        if (vol >= VIP_MIN_FILL) {
          const q = (await kv.get("otcq:" + real, "json")) || { id: id0, tx: h, block: bn, chain };
          const qSeen = Array.isArray(q._sw) ? q._sw : [];
          if (!qSeen.includes(txKey)) {
            q.vol = (q.vol || 0) + vol; q.n = (q.n || 0) + 1;
            q._sw = [...qSeen, txKey].slice(-40);
            await kv.put("otcq:" + real, JSON.stringify(q));
          }
          const kHon = "otcs:h:" + step;
          if (!(await kv.get(kHon))) {
            await addHonor(kv, { [real]: [vol, 1] }, upto - bn < 3000); /* 刚发生的算进当月榜，补记以前的只进总榜 */
            await kv.put(kHon, "1");
          }
        }
        if (m.nft && g.feeWei > 0n) {
          const kFee = "otcs:f:" + step;
          if (!(await kv.get(kFee))) {
            const feeDai = weiToNum(g.feeWei, 4);
            if (feeDai > 0) {
              const fk = "or:fee:" + feeDay(ts) + ":" + m.key, f = (await kv.get(fk, "json")) || {};
              f[real] = r4((Number(f[real]) || 0) + feeDai);
              await kv.put(fk, JSON.stringify(f));
            }
            await kv.put(kFee, "1");
          }
        }
        const list = (await kv.get("tr:" + real, "json")) || [];
        let added = false;
        for (const rec of recs) if (!list.some((x) => x.tx === rec.tx && x.id === rec.id && x.m === rec.m)) { list.push(rec); added = true; }
        if (added) {
          list.sort((x, y) => (y.t || 0) - (x.t || 0));
          await kv.put("tr:" + real, JSON.stringify(list.slice(0, TR_MAX)));
        }
      }
      await kv.put(key, "1"); n++;
    }
    if (cut) break;
    await kv.put(sk, String(to));
    b = to + 1;
  }
  return { to: b - 1, n, behind: upto - (b - 1) };
}

// 🤖 官方做市机器人成交计入客户 OTC 交易量（2026-12-18 站长定）：
//   ① AilgnsSplitSellQueue（0xf0bb…820d，经 DEX 池拆分卖出，不走常规 OTC 托管合约、与常规扫描零重叠）：
//      按整单 orderId 以精确 BigInt wei 累计拆分成交额（gross = netDai + feeDai，18 位小数），整单累计满 50 DAI（50e18 wei）
//      即计入 otcq（免费送初级/高级 VIP）与荣耀榜，并同步计入 otct、lb:vol、周榜手续费（or:fee:*:mm_ailgns）及 tr:<地址> 合并整单记录；
//   ② GlgnsInstantMM（0x7f2b…a25b，自有库存原子闪兑，不走常规 OTC 托管合约、与常规扫描零重叠）：
//      单笔原子成交（≥ 0.1 DAI 防粉尘）按 daiGross（18 位小数）计入 otct / otcq（≥50e18 wei）/ lb:vol / 荣耀榜 / 周榜手续费（or:fee:*:mm_glgns）及 tr:<地址>。
const SPLIT_Q = "0xf0bbdc646977dbfef6d693227b7893283eba820d", SPLIT_Q_DEPLOY = 20950446;
const SPLIT_CHUNK_FILLED = "0xc1ae5d3b93b68d724336547dd119d2190f23b28f41a429335dc5fc3edbb5c774";
const GLGNS_MM = "0x7f2bcee23a684600da73b668cfaa7c0efe01a25b", GLGNS_MM_DEPLOY = 21086915;
const GLGNS_MM_TRADE = "0x4e8d2aa8b8af68eeba4424d2fd548da4c532fc401041dcf176921313ebf54db6";
const MM_SKIP = new Set([SWEEP_ROUTER, NAME_SWEEP_ROUTER, NAME_SWEEP_ROUTER_V2, MATCHER, SPLIT_Q, GLGNS_MM]);
const MM_ADDR_RE = /^0x[0-9a-f]{40}$/;
const VIP_MIN_WEI = 499n * 10n ** 17n; // 精确 BigInt 门槛 49.9 DAI = VIP_MIN_FILL（消除逐批舍入边界偏移）
const MM_MIN_DAI_WEI = 10n ** 17n; // GlgnsInstantMM 单笔最低 0.1 DAI（防极小额粉尘刷写 KV）
const MM_CONFIRMS = 6; // 6 个区块确认深度（防链顶短重组或滞后节点漏记）
const MM_SQ_MAX_ORDS = 40, MM_SQ_MAX_LOGS = 400, MM_GM_MAX_TRADES = 60, MM_GM_MAX_LOGS = 60;
const MM_BATCH_SLICES = 4; // 单次 JSON-RPC 批量并发扫 4×5000 = 20,000 个区块
const MM_LOCK_KEY = "otcw:acc:lock";
const r4 = (x) => Math.round((Number(x) || 0) * 1e4) / 1e4;
const r6 = (x) => Math.round((Number(x) || 0) * 1e6) / 1e6;
const r8 = (x) => Math.round((Number(x) || 0) * 1e8) / 1e8;
const sleepMs = (ms) => new Promise((ok) => setTimeout(ok, ms));

// 精确 18 位 wei → 十进制 Number（先在 BigInt 中按目标精度四舍五入再转 Number，避免 >2^53 wei 丢失精度）
function weiToNum(w, decs = 6) {
  const neg = w < 0n;
  const v = neg ? -w : w;
  const scale = 10n ** BigInt(18 - decs);
  const rounded = (v + scale / 2n) / scale;
  const out = Number(rounded) / Math.pow(10, decs);
  return neg ? -out : out;
}

// 共享记账互斥租约锁（串行化定时巡检与 ?mmfill=1 历史补录，防止并发修改 otct/otcq/lb:vol/lbq:vol/or:fee/tr 互相覆盖；
// 含 120ms 写后回读校验与 finally 归属核验释放，超时自动过期不死锁）
async function withAccLock(kv, ttlSec, fn) {
  const now = Date.now();
  const cur = await kv.get(MM_LOCK_KEY, "json").catch(() => null);
  if (cur && cur.owner && cur.until > now) return { locked: true, owner: cur.owner, waitMs: cur.until - now };
  const owner = (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : (now + "-" + Math.random().toString(36).slice(2));
  const until = now + ttlSec * 1000;
  await kv.put(MM_LOCK_KEY, JSON.stringify({ owner, at: now, until }), { expirationTtl: Math.max(60, ttlSec + 30) });
  await sleepMs(120);
  const check = await kv.get(MM_LOCK_KEY, "json").catch(() => null);
  if (!check || check.owner !== owner) return { locked: true, owner: check && check.owner };
  try {
    return { locked: false, value: await fn() };
  } finally {
    try {
      const cur2 = await kv.get(MM_LOCK_KEY, "json");
      if (cur2 && cur2.owner === owner) await kv.delete(MM_LOCK_KEY);
    } catch (e) {}
  }
}

// 按完整区块切分（绝不切开同一区块）：至少完整纳入第 1 个区块，之后仅当并入下一个完整区块不会超过
// maxKeys（唯一订单/交易数）且不会超过 maxLogs（总日志数）时才纳入；
// 若 cutBn !== null，调用方把本段结束高度设为 to = cutBn，下一段自动从 cutBn + 1 接续，零漏块、零丢单。
function takeFullBlocks(sorted, maxKeys, maxLogs, keyOf) {
  if (!sorted.length) return { list: sorted, cutBn: null };
  const blocks = [];
  for (const x of sorted) {
    const last = blocks.length ? blocks[blocks.length - 1] : null;
    if (!last || last.bn !== x.bn) blocks.push({ bn: x.bn, items: [x] });
    else last.items.push(x);
  }
  const seen = new Set();
  const list = [];
  let cutBn = null;
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    if (i > 0) {
      let newKeys = 0;
      const blkKeys = new Set();
      for (const x of blk.items) {
        const k = keyOf(x);
        if (!seen.has(k) && !blkKeys.has(k)) { blkKeys.add(k); newKeys++; }
      }
      if (seen.size + newKeys > maxKeys || list.length + blk.items.length > maxLogs) {
        cutBn = blocks[i - 1].bn;
        break;
      }
    }
    for (const x of blk.items) {
      seen.add(keyOf(x));
      list.push(x);
    }
  }
  return { list, cutBn };
}

// 批量并发预取缺失时间戳的区块（优先直接用 eth_getLogs 自带的 blockTimestamp，仅兜底缺失项）
async function prefetchBlockTimes(m, items, t0, budget) {
  const uniq = [];
  const seen = new Set();
  for (const it of items) {
    if (it.ts > 0) continue;
    const k = m.chain + it.bn;
    if (!tsCache[k] && !seen.has(it.bn)) { seen.add(it.bn); uniq.push(it.bn); }
  }
  for (let i = 0; i < uniq.length; i += 8) {
    if (Date.now() - t0 > budget) return false;
    await Promise.all(uniq.slice(i, i + 8).map((bn) => blockTime(m, bn)));
  }
  return true;
}

// 批量 JSON-RPC 一次查多段 5000 块 eth_getLogs（4 段 = 20,000 块只需 1 次 HTTP 往返）
async function getLogsSpan(m, address, topic0, fromB, uptoB) {
  const ranges = [];
  for (let i = 0; i < MM_BATCH_SLICES && fromB <= uptoB; i++) {
    const to = Math.min(uptoB, fromB + 4999);
    ranges.push([fromB, to]);
    fromB = to + 1;
  }
  const endTo = ranges[ranges.length - 1][1];
  if (ranges.length === 1) {
    const logs = await rpc(m, "eth_getLogs", [{ address, fromBlock: "0x" + ranges[0][0].toString(16), toBlock: "0x" + ranges[0][1].toString(16), topics: [topic0] }]);
    return { logs, to: endTo };
  }
  const body = ranges.map((rg, idx) => ({
    jsonrpc: "2.0", id: idx, method: "eth_getLogs",
    params: [{ address, fromBlock: "0x" + rg[0].toString(16), toBlock: "0x" + rg[1].toString(16), topics: [topic0] }]
  }));
  const urls = m.rpcs, start = rpcBest.get(urls) || 0;
  for (let k = 0; k < urls.length * 2; k++) {
    const idx = (start + k) % urls.length;
    try {
      const r = await fetch(urls[idx], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error("http " + r.status);
      const arr = await r.json();
      if (!Array.isArray(arr) || arr.length !== ranges.length) throw new Error("bad batch rpc");
      arr.sort((x, y) => Number(x.id) - Number(y.id));
      const logs = [];
      for (const item of arr) {
        if (!item || item.error || !Array.isArray(item.result)) throw new Error((item && item.error && item.error.message) || "batch item error");
        for (const l of item.result) logs.push(l);
      }
      rpcBest.set(urls, idx);
      return { logs, to: endTo };
    } catch (e) { if (k === urls.length * 2 - 1) throw e; }
  }
}

async function runPool(items, size, fn) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

// 批量按天原子写入 OTC 手续费周榜（独立后缀 mm_ailgns / mm_glgns，与常规挂单 or:fee 零写冲突且自动被 feeBoard 合并汇总；
// 每条 tag 写入同一 JSON 的 _mm 数组实现单次 KV 写入原子幂等，整段每天只写 1 次）
async function addFeeBatch(kv, feeSuffix, items) {
  const byDay = {};
  for (const it of items) {
    if (!it || !it.addr || !it.dayFees) continue;
    for (const day of Object.keys(it.dayFees)) {
      const feeDai = r4(it.dayFees[day]);
      if (!(feeDai > 0)) continue;
      (byDay[day] = byDay[day] || []).push({ tag: it.tag, addr: it.addr, feeDai });
    }
  }
  for (const day of Object.keys(byDay)) {
    const fk = "or:fee:" + day + ":" + feeSuffix;
    const f = (await kv.get(fk, "json")) || {};
    const baseSeen = Array.isArray(f._mm) ? f._mm : [];
    const seen = new Set(baseSeen);
    const added = [];
    let dirty = false;
    for (const e of byDay[day]) {
      if (e.tag && seen.has(e.tag)) continue;
      f[e.addr] = r4((Number(f[e.addr]) || 0) + e.feeDai);
      if (e.tag) { seen.add(e.tag); added.push(e.tag); }
      dirty = true;
    }
    if (dirty) {
      if (added.length) f._mm = [...baseSeen, ...added].slice(-500);
      await kv.put(fk, JSON.stringify(f));
    }
  }
}

// 按地址聚合落账：同一段内同一用户的 otct / otcq / tr 各自只做 1 次读 + 1 次原子写，
// 所有榜单（lb:vol / lbq:vol / lbm:<curYm> / or:fee:*:mm_*）各自只做 1 次原子写且内置 _mm 去重。
async function flushSliceSinks(kv, feeSuffix, sliceSinks, sliceTrs, curYm, upto) {
  const sinksByAddr = new Map();
  for (const s of sliceSinks) {
    let arr = sinksByAddr.get(s.addr);
    if (!arr) { arr = []; sinksByAddr.set(s.addr, arr); }
    arr.push(s);
  }
  const trsByAddr = new Map();
  for (const entry of sliceTrs) {
    let arr = trsByAddr.get(entry.addr);
    if (!arr) { arr = []; trsByAddr.set(entry.addr, arr); }
    arr.push(entry.rec);
  }
  // 1) 每位用户独立键：otct:<addr> 与 otcq:<addr>（不同地址互不干扰，并发 8 路单次原子写入）
  const newVipAddrs = [];
  await runPool(Array.from(sinksByAddr.entries()), 8, async ([addr, list]) => {
    const first = list[0];
    const r = (await kv.get("otct:" + addr, "json")) || { id: first.id, tx: first.tx, block: first.bn, chain: "anubis" };
    const rBase = Array.isArray(r._mm) ? r._mm : [];
    const rSeen = new Set(rBase);
    const rAdded = [];
    let rDirty = false;
    for (const s of list) {
      if (rSeen.has(s.tag)) continue;
      r.vol = r6((r.vol || 0) + s.vol);
      r.n = (r.n || 0) + (s.addN || 0);
      rSeen.add(s.tag);
      rAdded.push(s.tag);
      rDirty = true;
    }
    if (rDirty) {
      r._mm = [...rBase, ...rAdded].slice(-200);
      await kv.put("otct:" + addr, JSON.stringify(r));
    }
    const qList = list.filter((s) => s.qDelta > 0);
    if (qList.length) {
      const oldQ = await kv.get("otcq:" + addr, "json");
      const q0 = qList[0];
      const q = oldQ || { id: q0.id, tx: q0.tx, block: q0.bn, chain: "anubis" };
      const qBase = Array.isArray(q._mm) ? q._mm : [];
      const qSeen = new Set(qBase);
      const qAdded = [];
      let qDirty = false, notifyVip = false;
      for (const s of qList) {
        if (qSeen.has(s.tag)) continue;
        if (!oldQ && !notifyVip && (upto - s.bn < 3000) && !(r.block < (OLD_VIP_CUTOFF[r.chain || "anubis"] || 0))) notifyVip = true;
        q.vol = r6((q.vol || 0) + s.qDelta);
        q.n = (q.n || 0) + (s.qAddN || 0);
        qSeen.add(s.tag);
        qAdded.push(s.tag);
        qDirty = true;
      }
      if (notifyVip) newVipAddrs.push(addr);
      if (qDirty) {
        q._mm = [...qBase, ...qAdded].slice(-200);
        await kv.put("otcq:" + addr, JSON.stringify(q));
      }
    }
  });
  if (newVipAddrs.length) {
    const dk = "st:v:" + bjDay(), vlist = (await kv.get(dk, "json")) || [];
    let vDirty = false;
    for (const a of newVipAddrs) if (!vlist.includes(a)) { vlist.push(a); vDirty = true; }
    if (vDirty) await kv.put(dk, JSON.stringify(vlist), { expirationTtl: 90 * 86400 });
  }
  // 2) 每位用户成交记录 tr:<addr>（不同地址并发 8 路按 m + id 幂等更新/插入）
  await runPool(Array.from(trsByAddr.entries()), 8, async ([addr, recs]) => {
    const list = (await kv.get("tr:" + addr, "json")) || [];
    let changed = false;
    for (const rec of recs) {
      const idx = list.findIndex((x) => x && x.m === rec.m && x.id === rec.id);
      if (idx >= 0) {
        const cur = list[idx];
        if (cur.dai !== rec.dai || cur.qty !== rec.qty || cur.t !== rec.t || cur.chunks !== rec.chunks || cur.tx !== rec.tx || JSON.stringify(cur.ymq || null) !== JSON.stringify(rec.ymq || null)) {
          list[idx] = rec;
          changed = true;
        }
      } else {
        list.unshift(rec);
        changed = true;
      }
    }
    if (changed) {
      list.sort((x, y) => (y.t || 0) - (x.t || 0));
      await kv.put("tr:" + addr, JSON.stringify(list.slice(0, TR_MAX)));
    }
  });
  // 3) 共享总榜 / 荣耀榜 / 周榜手续费（每张表整段最多 1 次原子写，内置 _mm 按 tag 去重）
  if (sliceSinks.length) {
    await addVolBatch(kv, sliceSinks.map((s) => ({ tag: s.tag, addr: s.addr, vol: s.vol, addN: s.addN || 0 })));
    const honItems = [];
    for (const s of sliceSinks) {
      if (!(s.qDelta > 0)) continue;
      honItems.push({ tag: s.tag, addr: s.addr, vol: s.qDelta, addN: s.qAddN || 0, ymQual: s.ymQual || {} });
    }
    if (honItems.length) await addHonorBatch(kv, honItems);
    await addFeeBatch(kv, feeSuffix, sliceSinks);
  }
}

async function splitQueueCredit(m, kv, upto, budget = 15000) {
  const sk = "mm:sq:scan", t0 = Date.now(), curYm = ymOf(Date.now());
  const safeUpto = Math.max(0, upto - MM_CONFIRMS);
  const startB = Math.max(parseInt((await kv.get(sk)) || "0", 10), SPLIT_Q_DEPLOY - 1) + 1;
  let b = startB, lastSavedScan = startB - 1, pendingScanTo = startB - 1;
  let ordsDone = 0, chunksDone = 0;
  while (b <= safeUpto && Date.now() - t0 < budget) {
    const span = await getLogsSpan(m, SPLIT_Q, SPLIT_CHUNK_FILLED, b, safeUpto);
    let to = span.to;
    const rawLogs = span.logs;
    const parsed = [];
    for (const l of rawLogs) {
      if (!l || !l.topics || l.topics.length < 3) continue;
      const d = words(l.data || "");
      if (d.length < 3) continue;
      const seller = ("0x" + String(l.topics[2]).slice(26)).toLowerCase();
      if (!MM_ADDR_RE.test(seller) || MM_SKIP.has(seller)) continue;
      const idStr = BigInt(l.topics[1]).toString();
      const bn = parseInt(l.blockNumber, 16), li = parseInt(l.logIndex, 16);
      const ts = l.blockTimestamp ? parseInt(l.blockTimestamp, 16) : 0;
      const qtyW = BigInt("0x" + d[0]), netW = BigInt("0x" + d[1]), feeW = BigInt("0x" + d[2]);
      if (netW + feeW <= 0n) continue;
      parsed.push({ idStr, seller, bn, li, ts, tx: l.transactionHash, qtyW, netW, feeW });
    }
    if (!parsed.length) {
      pendingScanTo = to;
      b = to + 1;
      continue; // 空段不反复写水位键，退出前统一落盘 1 次
    }
    parsed.sort((x, y) => (x.bn - y.bn) || (x.li - y.li));
    const cut = takeFullBlocks(parsed, MM_SQ_MAX_ORDS, MM_SQ_MAX_LOGS, (x) => x.idStr);
    if (cut.cutBn !== null) to = cut.cutBn;
    const btOk = await prefetchBlockTimes(m, cut.list, t0, budget);
    if (!btOk) break;
    const byOrd = new Map();
    for (const it of cut.list) {
      let arr = byOrd.get(it.idStr);
      if (!arr) { arr = []; byOrd.set(it.idStr, arr); }
      arr.push(it);
    }
    const ordEntries = Array.from(byOrd.entries());
    const ordCache = new Map();
    await runPool(ordEntries, 12, async ([idStr]) => {
      ordCache.set(idStr, await kv.get("mm:sq:ord:" + idStr, "json"));
    });
    const sliceSinks = [], sliceTrs = [], ordFlushList = [], ordPut1 = [];
    let aborted = false;
    for (const [idStr, items] of ordEntries) {
      if (Date.now() - t0 > budget) { aborted = true; break; }
      const seller = items[0].seller;
      const ordKey = "mm:sq:ord:" + idStr;
      const ord = ordCache.get(idStr) || {
        id: idStr, seller, grossWei: "0", qtyWei: "0", feeWei: "0", qualWei: "0",
        vol: 0, qty: 0, fee: 0, chunks: 0,
        tx0: items[0].tx, txLast: items[0].tx, bn0: items[0].bn, t0: 0, tLast: 0,
        lastBn: 0, lastLi: -1, qVol: 0, qCounted: 0, trChunks: 0, pending: {}
      };
      if (!ord.pending || typeof ord.pending !== "object") ord.pending = {};
      // 仅纳入严格晚于 (ord.lastBn, ord.lastLi) 的新拆单，彻底免疫重试时的区块增长与重复累加
      const prevLi = typeof ord.lastLi === "number" ? ord.lastLi : -1;
      const fresh = items.filter((x) => x.bn > (ord.lastBn || 0) || (x.bn === (ord.lastBn || 0) && x.li > prevLi));
      if (fresh.length) {
        let runGrossW = BigInt(ord.grossWei || "0");
        let runQtyW = BigInt(ord.qtyWei || "0");
        let runFeeW = BigInt(ord.feeWei || "0");
        let runQualW = BigInt(ord.qualWei || "0");
        let runQCounted = ord.qCounted ? 1 : 0;
        const dayFeeW = {}, ymQualW = {}, ymQualN = {};
        let firstTs = 0, lastTs = 0;
        for (const it of fresh) {
          const ts = it.ts > 0 ? it.ts : await blockTime(m, it.bn);
          if (!firstTs) firstTs = ts;
          lastTs = ts;
          const gW = it.netW + it.feeW;
          runQtyW += it.qtyW;
          runGrossW += gW;
          runFeeW += it.feeW;
          const day = feeDay(ts);
          dayFeeW[day] = (dayFeeW[day] || 0n) + it.feeW;
          // 精确 BigInt 50 DAI 达标判定与逐月增量归属（实时逐笔与历史合批结果完全一致）
          if (runGrossW >= VIP_MIN_WEI && runGrossW > runQualW) {
            const addQW = runGrossW - runQualW;
            const ym = day.slice(0, 7);
            ymQualW[ym] = (ymQualW[ym] || 0n) + addQW;
            if (!runQCounted) { ymQualN[ym] = 1; runQCounted = 1; }
            runQualW = runGrossW;
          }
        }
        const prevVol = Number(ord.vol || 0), nextVol = weiToNum(runGrossW, 6);
        const volDelta = Math.max(0, r6(nextVol - prevVol));
        const prevQVol = Number(ord.qVol || 0), nextQVol = weiToNum(runQualW, 6);
        const qDelta = Math.max(0, r6(nextQVol - prevQVol));
        const qAddN = ord.qCounted ? 0 : (runQCounted ? 1 : 0);
        const dayFees = {};
        for (const day of Object.keys(dayFeeW)) dayFees[day] = weiToNum(dayFeeW[day], 4);
        const ymKeys = Object.keys(ymQualW);
        const ymQual = {};
        if (ymKeys.length === 1 && qDelta > 0) {
          ymQual[ymKeys[0]] = [qDelta, qAddN];
        } else {
          for (const ym of ymKeys) ymQual[ym] = [weiToNum(ymQualW[ym], 6), ymQualN[ym] || 0];
        }
        if (!ord.ymq || typeof ord.ymq !== "object") ord.ymq = {};
        for (const ym of Object.keys(ymQual)) {
          const prevMp = ord.ymq[ym] || [0, 0];
          ord.ymq[ym] = [r6(Number(prevMp[0] || 0) + ymQual[ym][0]), Number(prevMp[1] || 0) + ymQual[ym][1]];
        }
        const first = fresh[0], last = fresh[fresh.length - 1];
        const tag = "sq:" + idStr + ":" + first.bn + ":" + first.li + "-" + last.bn + ":" + last.li;
        const isFirst = (ord.chunks || 0) === 0 ? 1 : 0;
        ord.grossWei = runGrossW.toString();
        ord.qtyWei = runQtyW.toString();
        ord.feeWei = runFeeW.toString();
        ord.qualWei = runQualW.toString();
        ord.vol = nextVol;
        ord.qty = weiToNum(runQtyW, 8);
        ord.fee = weiToNum(runFeeW, 6);
        ord.qVol = nextQVol;
        ord.qCounted = runQCounted;
        ord.chunks = (ord.chunks || 0) + fresh.length;
        if (!ord.t0) ord.t0 = firstTs;
        ord.tLast = lastTs;
        ord.txLast = last.tx;
        ord.lastBn = last.bn;
        ord.lastLi = last.li;
        ord.pending[tag] = {
          tag, addr: seller, id: idStr, tx: first.tx, bn: first.bn, ts: lastTs,
          vol: volDelta, addN: isFirst, qDelta, qAddN, ymQual, dayFees
        };
        ordPut1.push([ordKey, JSON.stringify(ord)]);
        chunksDone += fresh.length;
      }
      const pTags = Object.keys(ord.pending);
      const needTr = ord.chunks > 0 && ord.vol > 0 && (fresh.length > 0 || pTags.length > 0 || ord.trChunks !== ord.chunks);
      if (pTags.length || needTr) {
        for (const pt of pTags) sliceSinks.push(ord.pending[pt]);
        if (needTr) {
          const rec = {
            m: "ailgns", id: "mm-" + idStr, t: ord.tLast || ord.t0, tx: ord.txLast || ord.tx0,
            sym: "AiLGNS", qty: ord.qty, dai: ord.vol, price: ord.qty > 0 ? ord.vol / ord.qty : 0,
            maker: SPLIT_Q, taker: seller, makerSide: "买", mm: 1, chunks: ord.chunks
          };
          if (ord.ymq && Object.keys(ord.ymq).length) rec.ymq = ord.ymq;
          sliceTrs.push({ addr: seller, rec });
        }
        ordFlushList.push({ ordKey, ord, pTags });
      }
    }
    if (ordPut1.length) await runPool(ordPut1, 10, ([k, v]) => kv.put(k, v)); // Put #1：并发持久化精确累计与待冲销批次
    if (ordFlushList.length) {
      await flushSliceSinks(kv, "mm_ailgns", sliceSinks, sliceTrs, curYm, safeUpto);
      await runPool(ordFlushList, 10, async (item) => {
        for (const pt of item.pTags) delete item.ord.pending[pt];
        item.ord.trChunks = item.ord.chunks;
        await kv.put(item.ordKey, JSON.stringify(item.ord)); // Put #2：合并清空 pending 与记录 trChunks
        ordsDone++;
      });
    }
    if (aborted) break;
    await kv.put(sk, String(to));
    lastSavedScan = to;
    pendingScanTo = to;
    b = to + 1;
  }
  if (pendingScanTo > lastSavedScan) {
    await kv.put(sk, String(pendingScanTo));
    lastSavedScan = pendingScanTo;
  }
  return { to: lastSavedScan, safeUpto, orders: ordsDone, chunks: chunksDone, behind: Math.max(0, safeUpto - lastSavedScan) };
}

async function glgnsMmCredit(m, kv, upto, budget = 12000) {
  const sk = "mm:gm:scan", t0 = Date.now(), curYm = ymOf(Date.now());
  const safeUpto = Math.max(0, upto - MM_CONFIRMS);
  const startB = Math.max(parseInt((await kv.get(sk)) || "0", 10), GLGNS_MM_DEPLOY - 1) + 1;
  let b = startB, lastSavedScan = startB - 1, pendingScanTo = startB - 1;
  let tradesDone = 0;
  while (b <= safeUpto && Date.now() - t0 < budget) {
    const span = await getLogsSpan(m, GLGNS_MM, GLGNS_MM_TRADE, b, safeUpto);
    let to = span.to;
    const rawLogs = span.logs;
    const parsed = [];
    for (const l of rawLogs) {
      if (!l || !l.topics || l.topics.length < 3) continue;
      const d = words(l.data || "");
      if (d.length < 3) continue;
      const trader = ("0x" + String(l.topics[1]).slice(26)).toLowerCase();
      if (!MM_ADDR_RE.test(trader) || MM_SKIP.has(trader)) continue;
      const isBuy = BigInt(l.topics[2]) === 1n;
      const bn = parseInt(l.blockNumber, 16), li = parseInt(l.logIndex, 16);
      const ts = l.blockTimestamp ? parseInt(l.blockTimestamp, 16) : 0;
      const qtyW = BigInt("0x" + d[0]), grossW = BigInt("0x" + d[1]), feeW = BigInt("0x" + d[2]);
      if (grossW < MM_MIN_DAI_WEI) continue; // 低于 0.1 DAI 的极小额粉尘不写 KV
      parsed.push({ trader, isBuy, bn, li, ts, tx: l.transactionHash, qtyW, grossW, feeW });
    }
    if (!parsed.length) {
      pendingScanTo = to;
      b = to + 1;
      continue;
    }
    parsed.sort((x, y) => (x.bn - y.bn) || (x.li - y.li));
    const cut = takeFullBlocks(parsed, MM_GM_MAX_TRADES, MM_GM_MAX_LOGS, (x) => x.tx + ":" + x.li);
    if (cut.cutBn !== null) to = cut.cutBn;
    const btOk = await prefetchBlockTimes(m, cut.list, t0, budget);
    if (!btOk) break;
    const doneMap = new Map();
    await runPool(cut.list, 16, async (it) => {
      const dk = "mm:gm:d:gm:" + it.tx + ":" + it.li;
      doneMap.set(dk, Boolean(await kv.get(dk)));
    });
    const sliceSinks = [], sliceTrs = [], doneKeys = [];
    let aborted = false;
    for (const it of cut.list) {
      if (Date.now() - t0 > budget) { aborted = true; break; }
      const tag = "gm:" + it.tx + ":" + it.li;
      const doneKey = "mm:gm:d:" + tag;
      if (doneMap.get(doneKey)) continue;
      const ts = it.ts > 0 ? it.ts : await blockTime(m, it.bn);
      const qty = weiToNum(it.qtyW, 8), vol = weiToNum(it.grossW, 6), fee = weiToNum(it.feeW, 4);
      const day = feeDay(ts), ym = day.slice(0, 7);
      const qual = it.grossW >= VIP_MIN_WEI;
      const recId = "gm-" + it.bn + "-" + it.li;
      sliceSinks.push({
        tag, addr: it.trader, id: recId, tx: it.tx, bn: it.bn, ts,
        vol, addN: 1, qDelta: qual ? vol : 0, qAddN: qual ? 1 : 0,
        ymQual: qual ? { [ym]: [vol, 1] } : {},
        dayFees: fee > 0 ? { [day]: fee } : {}
      });
      sliceTrs.push({
        addr: it.trader,
        rec: {
          m: "glgns", id: recId, t: ts, tx: it.tx, sym: "gLGNS",
          qty, dai: vol, price: qty > 0 ? vol / qty : 0,
          maker: GLGNS_MM, taker: it.trader, makerSide: it.isBuy ? "卖" : "买", mm: 1
        }
      });
      doneKeys.push(doneKey);
    }
    if (doneKeys.length) {
      await flushSliceSinks(kv, "mm_glgns", sliceSinks, sliceTrs, curYm, safeUpto);
      await runPool(doneKeys, 16, async (dk) => {
        await kv.put(dk, "1", { expirationTtl: 90 * 86400 });
        tradesDone++;
      });
    }
    if (aborted) break;
    await kv.put(sk, String(to));
    lastSavedScan = to;
    pendingScanTo = to;
    b = to + 1;
  }
  if (pendingScanTo > lastSavedScan) {
    await kv.put(sk, String(pendingScanTo));
    lastSavedScan = pendingScanTo;
  }
  return { to: lastSavedScan, safeUpto, trades: tradesDone, behind: Math.max(0, safeUpto - lastSavedScan) };
}
// 指导价素材：新成交的单价 ÷ 现在的 DEX 市价，按挂单方向记进 gp:<市场>（最近 30 笔）
async function recordGuide(m, kv, logs, cache) {
  if (m.nft || !m.pair) return;
  const fills = logs.filter((l) => l.topics[0] === filledTopic(m));
  if (!fills.length) return;
  const px = (await market(m)).px, g = (await kv.get("gp:" + m.key, "json")) || SEED[m.key] || { sell: [], buy: [] };
  for (const l of fills) {
    const id = parseInt(l.topics[1], 16), o = cache[id] || (cache[id] = await order(m, id)), d = words(l.data);
    const gd = o.sell ? m.dec : 18, wd = o.sell ? 18 : m.dec, amount = num(d[0], gd), paid = num(d[1], wd);
    const qty = o.sell ? amount : paid, dai = o.sell ? paid : amount;
    if (!qty || !dai || dai < 0.5) continue; // 零头成交不算
    const s = o.sell ? "sell" : "buy";
    g[s] = [...(g[s] || []), Math.round((dai / qty / px) * 10000) / 10000].slice(-GP_MAX);
  }
  await kv.put("gp:" + m.key, JSON.stringify(g));
}
// 以前的成交一段段补进 tr:<地址>（每次运行补几段，补到接上为止）
async function backfillTrades(m, kv, upto, cache) {
  const sk = m.kv + "tr:scan";
  let b = parseInt((await kv.get(sk)) || String(m.deploy - 1), 10) + 1;
  const span = m.chain === "Polygon" ? 2000 : 5000;
  for (let i = 0; i < 3 && b <= upto; i++) { // 每段里每笔成交要查一次区块时间，所以一次只补 3 段，免得超子请求上限
    const to = Math.min(upto, b + span - 1);
    await recordTrades(m, kv, await rpc(m, "eth_getLogs", [{ address: m.otc, fromBlock: "0x" + b.toString(16), toBlock: "0x" + to.toString(16), topics: [filledTopic(m)] }]), cache);
    await kv.put(sk, String(to));
    b = to + 1;
  }
}
async function backfillVip(m, kv, upto, cache) {
  const sk = m.kv + "otcq:scan";
  let b = parseInt((await kv.get(sk)) || String(m.deploy - 1), 10) + 1;
  const span = m.chain === "Polygon" ? 2000 : 5000;
  for (let i = 0; i < BACKFILL_STEPS && b <= upto; i++) {
    const to = Math.min(upto, b + span - 1);
    await markVip(m, kv, await rpc(m, "eth_getLogs", [{ address: m.otc, fromBlock: "0x" + b.toString(16), toBlock: "0x" + to.toString(16), topics: [filledTopic(m)] }]), cache);
    await kv.put(sk, String(to));
    b = to + 1;
  }
}
// 以前的成交一点点补记：每次 otc-watch 运行时往前补几段，补到和正常进度接上为止
// 只有 AiLGNS 需要补记（新市场从部署区块开始读，不会漏）
async function backfillTraders(m, kv, upto, cache) {
  let b = parseInt((await kv.get("otct2:scan")) || String(m.deploy - 1), 10) + 1; // otct2：加了成交额统计后从头重新补记一遍
  if (b > upto) return;
  for (let i = 0; i < BACKFILL_STEPS && b <= upto; i++) {
    const to = Math.min(upto, b + 4999);
    await markTraders(m, kv, await rpc(m, "eth_getLogs", [{ address: m.otc, fromBlock: "0x" + b.toString(16), toBlock: "0x" + to.toString(16), topics: [filledTopic(m)] }]), cache);
    await kv.put("otct2:scan", String(to));
    b = to + 1;
  }
}

const rpcBest = new WeakMap();
async function rpc(m, method, params) {
  const urls = m.rpcs;
  const start = rpcBest.get(urls) || 0;
  for (let k = 0; k < urls.length * 2; k++) {
    const idx = (start + k) % urls.length;
    try {
      const r = await fetch(urls[idx], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(10000) }); /* 节点 10 秒不回就换下一个，别把整轮拖死 */
      if (!r.ok) throw new Error("http " + r.status);
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || "rpc error");
      if (j.result === undefined) throw new Error("empty rpc result");
      rpcBest.set(urls, idx);
      return j.result;
    } catch (e) { if (k === urls.length * 2 - 1) throw e; }
  }
}
const u256 = (v) => BigInt(v).toString(16).padStart(64, "0");
const words = (h) => (h.startsWith("0x") ? h.slice(2) : h).match(/.{64}/g) || [];
const num = (h, dec = 18) => Number(BigInt("0x" + h)) / 10 ** dec;
const fmt = (v) => v.toLocaleString("en-US", { maximumFractionDigits: v !== 0 && Math.abs(v) < 0.01 ? 8 : 4 }); // 很小的数多保留几位，别显示成 0
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);

// 成交通知里怎么称呼这件东西：域名显示「xxx.ailgns」，卡牌显示「AWAKE NFT #编号」
async function itemName(m, tokenId) {
  if (!m.names) return "AWAKE NFT #" + tokenId;
  try {
    const h = (await rpc(m, "eth_call", [{ to: m.names, data: "0x36bf1f0c" + u256(tokenId) }, "latest"])).slice(2);
    const len = parseInt(h.slice(64, 128), 16), bytes = new Uint8Array(h.slice(128, 128 + len * 2).match(/.{2}/g).map((x) => parseInt(x, 16)));
    return new TextDecoder().decode(bytes) + "." + m.tld;
  } catch (e) { return m.sym + " #" + tokenId.slice(0, 8) + "…"; }
}

// 这一轮读到哪一条为止：满 maxFill 笔成交、或一共满 maxAll 条就停；不用切返回 -1
export function cutAt(logs, fillTopic, maxFill, maxAll) {
  for (let i = 0, n = 0; i < logs.length - 1; i++) { if (logs[i].topics[0] === fillTopic) n++; if (n >= maxFill || i + 1 >= maxAll) return i; }
  return -1;
}
const toOrder = (m, o) => ({ maker: "0x" + o[0].slice(24), sell: BigInt("0x" + o[1]) === 1n, tokenId: m.nft ? BigInt("0x" + o[4]).toString() : null,
  give: m.nft ? 0n : BigInt("0x" + o[4]), want: m.nft ? 0n : BigInt("0x" + o[5]) }); // 代币单：挂单总量、想换回的总量
async function order(m, id) {
  const w = words(await rpc(m, "eth_call", [{ to: m.otc, data: GET_ORDERS + u256(id) + u256(1) }, "latest"]));
  return toOrder(m, w.slice(2, 9)); // 代币 7 个字、卡牌 6 个字，前两个字（maker、sell）一样
}
// 一批代币单一起读进 cache：编号挨着的合成一段（一段最多 400 张）；读不到的不放，用到的时候再一张张读
export async function ordersInto(m, ids, cache) {
  const runs = [];
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) { const r = runs[runs.length - 1]; if (r && id - r[0] < 400) r[1] = id; else runs.push([id, id]); }
  for (let i = 0; i < runs.length; i += 6) await Promise.all(runs.slice(i, i + 6).map(async ([a, b]) => {
    try {
      const w = words(await rpc(m, "eth_call", [{ to: m.otc, data: GET_ORDERS + u256(a) + u256(b - a + 1) }, "latest"]));
      for (const id of ids) if (id >= a && id <= b && w.length >= 2 + (id - a + 1) * 7) cache[id] = toOrder(m, w.slice(2 + (id - a) * 7, 9 + (id - a) * 7));
    } catch (e) { /* 留给后面一张张读 */ }
  }));
}

// ---------- 有利润的好单：实时推送到营销群 + 关注机器人的人 ----------
// 币价一动，原来挂着的单就可能变成"买了就赚 / 卖了更赚"的好单，每 5 分钟检查一次：
//   卖单（客户买币）：按 OTC 单价买（到手扣 1% 手续费），和在 DEX 买同样多的币要花多少比，省得多就推；买下后马上在 DEX 卖掉还有钱赚的，写出约赚多少
//   买单（客户卖币）：卖给这张单拿到的 DAI（扣 1%），和在 DEX 卖同样多的币（扣卖出税、按池子深度算滑点）比，多得多就推；从 DEX 买币再卖给这张单有钱赚的，写出约赚多少
// 都按池子当前储备精确算（含 0.3% 池子手续费和滑点），不是简单比市价
// 每张单推一次；之后币价继续往有利方向走、好处又多了 3 个百分点以上（且隔了 30 分钟），再推一次
const PP_ON = false; // 2026-11-06 站长：营销群播报全部停掉，机器人只做客服。好单推送关
const GROUP_BROADCAST = false; // 2026-11-06 站长：群里不再发自我介绍等营销内容；私信通知（个人成交、到期）照发
const HOURLY_ON = true; // 2026-11-08 站长：每小时成交播报重新上线（很多人不知道）：只报累计笔数 + 0 出错 + 好单推荐，不带营销话；夜里 23–8 点不发
const PP_MIN_PCT = 0.005, PP_MIN_DAI = 1, PP_AGAIN_PCT = 0.03, PP_AGAIN_SEC = 1800;
const PP_GAP = 3600; // 站长要求：好单播报全站一小时最多发一次（各市场共用一个间隔），每次最多 3 张
const OTC_FEE = 0.01;
const SELL_TAX = { ailgns: 0.03, lgns: 0.5, plgns: 0.05, glgns: 0 }; // DEX 卖出扣的税（不含池子 0.3%）；Anubis LGNS 是动态的，下面用实测值
async function sellTax(m) {
  if (m.key !== "lgns") return SELL_TAX[m.key] || 0;
  const j = await fetch("https://ailgns.dev/api/sell-tax").then((r) => r.json()).catch(() => null);
  return j && j.lgns > 0 && j.lgns < 0.95 ? j.lgns : SELL_TAX.lgns;
}
// DEX 池子储备：{ tok, dai, px（每枚币值多少 DAI）}
async function market(m) {
  const w = words(await rpc(m, "eth_call", [{ to: m.pair, data: "0x0902f1ac" }, "latest"]));
  const dai = num(w[m.pairDai]), tok = num(w[1 - m.pairDai], m.dec);
  return { tok, dai, px: dai / tok };
}
const ammSell = (p, q) => (q * 0.997 * p.dai) / (p.tok + q * 0.997); // 往池子卖 q 个币能拿到的 DAI
const ammBuyCost = (p, q) => (q >= p.tok ? Infinity : (p.dai * q) / ((p.tok - q) * 0.997)); // 从池子买到 q 个币要花的 DAI
// 当前在挂的单子（没过期、还有剩余）
export async function book(m, now) {
  const count = Number(BigInt(await rpc(m, "eth_call", [{ to: m.otc, data: COUNT }, "latest"]))), from = Math.max(0, count - 500), out = [];
  if (!count) return out;
  const w = words(await rpc(m, "eth_call", [{ to: m.otc, data: GET_ORDERS + u256(from) + u256(count - from) }, "latest"]));
  const n = Number(BigInt("0x" + w[1]));
  for (let i = 0; i < n; i++) {
    const o = w.slice(2 + i * 7, 9 + i * 7), sell = BigInt("0x" + o[1]) === 1n, open = BigInt("0x" + o[2]) === 1n, exp = Number(BigInt("0x" + o[3]));
    const gd = sell ? m.dec : 18, wd = sell ? 18 : m.dec; // 挂单存入的币 / 想换回的币各自的小数位
    const give = num(o[4], gd), want = num(o[5], wd), gl = num(o[6], gd);
    if (!open || exp <= now || gl < 1e-4 || (sell ? gl * want / give : gl) < 1) continue; // 剩余不足 1 DAI 的自动下架
    out.push({ id: from + i, sell, price: sell ? want / give : give / want, qty: sell ? gl : gl * want / give, left: exp - now, maker: "0x" + o[0].slice(24) });
  }
  return out;
}
// 一张单对客户有多划算：gain = 比走 DEX 多赚 / 少花的 DAI，pct = 占比，arb = 一买一卖立刻能赚的 DAI（没有就是 0）
function edge(o, p, tax) {
  if (o.sell) {
    const pay = o.qty * o.price, got = o.qty * (1 - OTC_FEE); // 付 DAI，到手的币扣 1%
    const dex = ammBuyCost(p, got), back = ammSell(p, got * (1 - tax));
    return { gain: dex - pay, pct: (dex - pay) / dex, arb: Math.max(0, back - pay), dexPrice: dex / got, buy: true, pay, got, dex, back };
  }
  const get = o.qty * o.price * (1 - OTC_FEE), dex = ammSell(p, o.qty * (1 - tax)), cost = ammBuyCost(p, o.qty); // 卖给这张单拿到的 DAI 扣 1%
  return { gain: get - dex, pct: dex > 0 ? (get - dex) / dex : 1, arb: Math.max(0, get - cost), dexPrice: dex / o.qty, buy: false, get, dex, cost };
}
const dur = (sec) => { const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60); return d ? `${d}天${h}小时` : h ? `${h}小时${m}分` : `${Math.max(1, m)}分钟`; };
const d2 = (v, pd = 2) => v.toLocaleString("en-US", { minimumFractionDigits: pd, maximumFractionDigits: pd });
const qtyStr = (m, v) => v.toFixed(m.qd || (m.dec === 18 ? 4 : 2)); // LP 一个值几十万，数量要多显示几位
function dealText(m, list, p, tax) {
  const ns = list.filter((x) => x.o.sell).length, name = label(m), arb = list.some((x) => x.e.arb >= PP_MIN_DAI);
  const head = [arb ? `💰 ${name} OTC 出现买了就赚的单！` : ns === list.length ? `🔥 比 DEX 便宜的 ${name} 好单！` : ns ? `🔥 ${name} OTC 好单：比 DEX 买得便宜、卖得贵！` : `💰 手里有 ${name} 的看过来：在 OTC 卖给这张求购单，比在 DEX 卖多拿钱！`];
  const lines = [head[0], "👉 钱包打开：" + m.link];
  for (const { o, e } of list) {
    const pct = (e.pct * 100).toFixed(1);
    const q = qtyStr(m, o.qty);
    lines.push("", o.sell
      ? `📤 出售 ${q} ${m.sym} · 单价 ${d2(o.price, m.pd)} DAI\n` +
        `▶ 全部买下：付 ${d2(e.pay)} DAI，到手 ${qtyStr(m, e.got)} ${m.sym}（已扣 1% 手续费）\n` +
        `▶ 同样多的币在 DEX 买要 ${d2(e.dex)} DAI\n` +
        `✅ 你省下 ${d2(e.gain)} DAI（便宜 ${pct}%）` +
        (e.arb >= PP_MIN_DAI ? `\n💰 买下马上到 DEX 卖掉能拿回 ${d2(e.back)} DAI，净赚 ${d2(e.arb)} DAI` : "")
      : `📥 求购 ${q} ${m.sym} · 出价 ${d2(o.price, m.pd)} DAI\n` +
        `▶ 把 ${q} ${m.sym} 卖给这张单：到手 ${d2(e.get)} DAI（已扣 1% 手续费）\n` +
        `▶ 同样多的币在 DEX 卖只能拿 ${d2(e.dex)} DAI\n` +
        `✅ 你多赚 ${d2(e.gain)} DAI（多 ${pct}%）` +
        (e.arb >= PP_MIN_DAI ? `\n💰 没有币也能赚：先在 DEX 花 ${d2(e.cost)} DAI 买 ${q} ${m.sym}，再卖给这张单拿 ${d2(e.get)} DAI，净赚 ${d2(e.arb)} DAI` : ""));
    lines.push(`⏳ 还剩 ${dur(o.left)} · 订单 #${o.id}`);
  }
  const f = list[0], where = m.key === "ailgns" ? "DEX" : m.chain + " 链 DEX"; // DEX 价按第一张单的数量算上手续费和滑点，不报池子的裸价
  lines.push("", `📊 同样数量在${where}${f.o.sell ? "买入，实际每枚要付" : "卖出，实际每枚只到手"}约 ${d2(f.e.dexPrice, m.pd)} DAI（已算上 DEX 手续费和滑点，币价随时在变）`, "⚡ 先到先得，被别人吃掉就没了！", PROMO);
  return lines.join("\n");
}
// 找出该推的好单；send=false 时只返回文字（预览）
async function pushDeals(m, env, kv, send, gids = [], quiet = false) {
  if (m.nft || !m.pair) return { hits: 0, skipped: "no-dex" }; // 卡牌 / LP 没有 DEX 市价，不推好单
  const now = Math.floor(Date.now() / 1000), [orders, p, tax] = await Promise.all([book(m, now), market(m), sellTax(m)]);
  const hits = orders.filter((o) => o.sell).map((o) => ({ o, e: edge(o, p, tax) })).filter((x) => x.e.pct >= PP_MIN_PCT && x.e.gain >= PP_MIN_DAI); // 求购单不实时推，放进每小时播报（站长要求）
  const fresh = [];
  for (const x of hits) {
    const prev = send ? await kv.get(m.kv + "pp:" + x.o.id, "json") : null; // 以前推过：{ pct, at }（老数据是 1）
    if (!prev || (typeof prev === "object" && x.e.pct >= prev.pct + PP_AGAIN_PCT && now - prev.at >= PP_AGAIN_SEC)) fresh.push(x);
  }
  fresh.sort((a, b) => b.e.arb - a.e.arb || b.e.gain - a.e.gain);
  const pick = fresh.slice(0, 3), text = pick.length ? dealText(m, pick, p, tax) : null;
  if (!send || !text) return { hits: hits.length, px: p.px, tax, text };
  if (await kv.get("otcw:ppgap")) return { hits: hits.length, waiting: fresh.length };
  const out = { hits: hits.length, sent: pick.length, groups: {} };
  // 营销群不再单独发好单：合进每小时播报（站长要求一小时只发一条）；这里只私信关注机器人的人
  await sendDeboxFans(env, GROUPS[0], text).catch((e) => { out.fans = String(e.message || e).slice(0, 120); });
  await kv.put("otcw:ppgap", "1", { expirationTtl: PP_GAP });
  for (const { o, e } of pick) await kv.put(m.kv + "pp:" + o.id, JSON.stringify({ pct: e.pct, at: now }), { expirationTtl: Math.max(60, Math.ceil(o.left) + 3600) });
  return out;
}

const PROMO = "🎁 交易就送会员，累计成交满 1 万 DAI 送高级 VIP";
// 群播报（站长 2026-11-10 定稿，每 4 小时一条）：① OTC 近 1 小时成交（不报累计） ② 域名累计注册（创世 + 普通）+ 这段新增 ③ 创世域名免费预测 + 奖池 ④ 防骗提醒（2026-11-22 加）⑤ 网址
// tot：KV st:tot 全站累计（daily-stats 攒的）；fills：上次播报以来的新成交；names：/api/name-genesis；pool：/api/oracle funds 算出的奖池钱包实际余额 { ail, dai }
// 群发结果记录（最近 20 次）：/api/otc-watch?bcdry=1 的 log 里能看到每次发没发成、DeBox 报了什么错
async function bcLog(kv, row) {
  try { const l = (await kv.get("bc:log", "json")) || []; l.push(row); await kv.put("bc:log", JSON.stringify(l.slice(-20))); } catch (e) { /* 记不上不影响播报 */ }
}
// 🛡️ 防骗提醒（站长 2026-11-22：「客户总是被骗」，每条播报都带）。口径和客服知识库【防骗】【安全】两条一致
const SCAM = "⚠️ 防骗提醒：官方不会主动私聊你，不会索要助记词、私钥，也不会让你转账、授权。凡是私聊你的「客服」「管理员」都是骗子，请直接拉黑。";
const BC_HOURS = [8, 12, 16, 20]; // 北京时间这几个整点各发一条（夜里不发）
// 群播报方案 A（站长 2026-12-22 拍板）：全平台核心业务一句话全景导览 + 实时交易/域名/双奖池动态 + 催领奖与福利引导 + 防骗提醒
function bcText(fills, tot, names, newNames, pool, until, claim, lucky) {
  const hm = (t) => { const d = new Date(t + 8 * 3600e3); return d.getUTCHours() + ":" + String(d.getUTCMinutes()).padStart(2, "0"); };
  const n0 = (v) => Math.round(v || 0).toLocaleString("en-US");
  // 站长 2026-11-10：不报累计成交（不想让人知道总量），只报近 1 小时；这一小时没有就报近 4 小时的
  const sumDai = (arr) => arr.reduce((s, f) => s + (f.nm ? Number(f.price) || 0 : (Number(f.qty) || 0) * (Number(f.price) || 0)), 0);
  const h1 = fills.filter((f) => f.t && f.t >= until - 3600e3), use = h1.length ? h1 : fills, span = h1.length ? "近 1 小时" : "近 4 小时";
  const lk = lucky || {};
  const lkReg = Number(lk.registered || 0);
  const lkDai = Number(lk.availDai || 0);
  const lkSeg = lkReg > 0
    ? `｜🎲 幸运随机空投已登记 ${n0(lkReg)} 人` + (lkDai >= 1 ? `（奖池约 ${n0(lkDai)} DAI）` : "")
    : (lkDai >= 1 ? `｜🎲 幸运随机空投奖池约 ${n0(lkDai)} DAI` : "");
  return [
    `📊 AiLGNS 平台播报 · ${hm(until)}`,
    "",
    "🔥 一站式 Anubis 生态工具站，连钱包即用：",
    "· 💱 OTC 担保交易：买卖 AiLGNS / LGNS / gLGNS，0 滑点、挂单 0 费，支持交易所模式",
    "· 🤝 单币 LP 拼车：单币参与官方 LP 享 541 分账（AiLGNS 端 50%·0 抽成），另配非托管流动性助手",
    "· 💴 合规出金人民币：持牌渠道直付大陆银行卡，隔离黑资不冻卡，¥1,500 起大额不限额",
    "· 🌀 涡轮助手 & 抢算力：一键领排放/激活/复投，0 点 12 点抢算力，小白也能上手",
    "· 🌉 0 费跨链桥：Pol / BSC / ETH ⇄ Anubis 0 平台费，急用走 20 秒秒到通道（支持波场）",
    "· 🌐 .ailgns 链上域名：5 DAI 起注册专属链上名，解锁空投、预测、出金与中文账本全生态",
    "",
    "📈 实时动态：",
    `1️⃣ OTC ${span}成交 ${use.length} 笔 · ${n0(sumDai(use))} DAI` + (use.length ? "" : "，欢迎挂单"),
    `2️⃣ 域名累计注册 ${n0(names)} 个` + (newNames > 0 ? `（近 4 小时新增 ${n0(newNames)} 个）` : ""),
    `3️⃣ 🔮 预测大奖池累计 ${pool.ail.toLocaleString("en-US", { maximumFractionDigits: 2 })} AiLGNS（约 ${n0(pool.dai)} DAI）${lkSeg}`,
    "",
    ...(claim && claim.length ? claim.concat("") : []), // 🎁 福利与催领奖（lib/bcclaim.js）
    SCAM,
    "",
    "👉 官方唯一入口：" + SITE,
  ].join("\n");
}
// 现在比 DEX 划算的挂单（各市场合起来，按划算的比例各取前 3）：bids 求购单（卖给它比 DEX 多拿），asks 出售单（买它比 DEX 便宜）
async function topDeals() {
  const now = Math.floor(Date.now() / 1000), all = [];
  for (const m of MARKETS) {
    if (m.nft || !m.pair) continue;
    try {
      const [orders, p, tax] = await Promise.all([book(m, now), market(m), sellTax(m)]);
      for (const o of orders) { const e = edge(o, p, tax); if (e.pct >= PP_MIN_PCT && e.gain >= PP_MIN_DAI) all.push({ m, o, e }); }
    } catch (e) {} // 一条链读不到就跳过
  }
  all.sort((a, b) => b.e.pct - a.e.pct);
  return { bids: all.filter((x) => !x.o.sell).slice(0, 3), asks: all.filter((x) => x.o.sell).slice(0, 3) };
}
const dai2 = (v) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return new Response("no kv", { status: 503 });
  const T0 = Date.now(); /* 这一轮从什么时候开始跑的 */
  /* 每一步计时 + 超时：哪一步卡住，返回的 stage 里会写「xx_err: 超时」，这一步放弃、后面照常跑（2026-11-14：整轮不回，查不出卡在哪） */
  const stage = {};
  const timed = async (name, ms, fn) => {
    const t = Date.now(); let timer;
    try { return await Promise.race([Promise.resolve().then(fn), new Promise((_, no) => { timer = setTimeout(() => no(new Error("超时 " + ms + "ms")), ms); })]); }
    catch (e) { stage[name + "_err"] = String((e && e.message) || e).slice(0, 120); return null; }
    finally { clearTimeout(timer); stage[name] = Date.now() - t; }
  };
  const url = new URL(ctx.request.url), dry = url.searchParams.get("dry") === "1"; // dry=1&from=区块：只看消息内容，不发送、不记进度（测试用）
  // ppdry=1：预览现在有哪些低于市价的挂单、推送文字长什么样（不发送）
  if (url.searchParams.get("ppdry") === "1") return Response.json(await Promise.all(MARKETS.map((m) => pushDeals(m, ctx.env, kv, false).then((r) => ({ market: m.key, ...r }), (e) => ({ market: m.key, err: String(e.message || e) })))));
  // grouptest=1&key=BACKUP_KEY：逐个群发一条测试消息，返回 DeBox 的原始回复（排查哪个群收不到用；站长 2026-11-08）
  if (url.searchParams.get("grouptest") === "1") {
    const k = url.searchParams.get("key"); if (!k || !((ctx.env.FEEDBACK_KEY && k === ctx.env.FEEDBACK_KEY) || (ctx.env.BACKUP_KEY && k === ctx.env.BACKUP_KEY))) return Response.json({ error: "口令不对" }, { status: 403 });
    const gids = (ctx.env.DEBOX_GROUP_ID ? String(ctx.env.DEBOX_GROUP_ID).split(",") : GROUPS).map((g) => g.trim()).filter(Boolean), r = {};
    for (const g of gids) r[g] = await sendDebox(ctx.env, g, "🔧 播报线路测试 · 群 " + g + " · " + new Date(Date.now() + 8 * 3600e3).toISOString().slice(11, 16) + "（北京时间）收到请忽略", "group").then((x) => ({ ok: true, result: x }), (e) => ({ ok: false, err: String(e.message || e).slice(0, 300) }));
    const seen = (await kv.list({ prefix: "dbx:g:" })).keys.map((k) => k.name.slice(6)); // 机器人最近 90 天在哪些群里收到过消息（webhook 记的）
    return Response.json({ gids, seen, r });
  }
  // fanstest=1：发一条测试推送给机器人的关注者，看 DeBox 有没有开通权限（1 小时最多一次）
  if (url.searchParams.get("fanstest") === "1") {
    const lastTest = parseInt((await kv.get("otcw:fanstest")) || "0", 10);
    if (Date.now() - lastTest < 3600000) return Response.json({ fans: await kv.get("otcw:fans", "json"), note: "1 小时内测过了" });
    await kv.put("otcw:fanstest", String(Date.now()));
    const r = await sendDeboxFans(ctx.env, GROUPS[0], "📢 已关注 AiLGNS OTC 机器人：以后每笔 OTC 成交都会第一时间推送给你。\n🎁 交易就送会员，交易金额超过 1 万 DAI 的送高级 VIP\n🌐 https://ailgns.dev")
      .then((x) => ({ ok: true, result: x }), (e) => ({ ok: false, err: String(e.message || e).slice(0, 300) }));
    await kv.put("otcw:fans", JSON.stringify({ ...r, at: Date.now() }));
    return Response.json({ fans: r });
  }
  // mmfill=1（必须通过 x-key 请求头传口令，不走 URL query 防日志泄露；严禁缓存）：专用于快速补录历史做市商机器人成交
  if (url.searchParams.get("mmfill") === "1") {
    const noStore = { "cache-control": "no-store, no-cache, must-revalidate" };
    const k = ctx.request.headers.get("x-key");
    if (!k || !((ctx.env.FEEDBACK_KEY && k === ctx.env.FEEDBACK_KEY) || (ctx.env.BACKUP_KEY && k === ctx.env.BACKUP_KEY))) return Response.json({ error: "口令不对" }, { status: 403, headers: noStore });
    const only = url.searchParams.get("only") || "";
    const lockRes = await withAccLock(kv, 90, async () => {
      const mAn = MARKETS[0], latest = parseInt(await rpc(mAn, "eth_blockNumber", []), 16);
      const sq = only === "gm" ? { skipped: 1, behind: 0 } : await splitQueueCredit(mAn, kv, latest, only === "sq" ? 20000 : 14000).catch((e) => ({ err: String(e.message || e).slice(0, 160) }));
      const gm = only === "sq" ? { skipped: 1, behind: 0 } : await glgnsMmCredit(mAn, kv, latest, only === "gm" ? 20000 : 9000).catch((e) => ({ err: String(e.message || e).slice(0, 160) }));
      return { latest, safeUpto: Math.max(0, latest - MM_CONFIRMS), sq, gm };
    });
    if (lockRes.locked) return Response.json({ ok: false, locked: true, waitMs: lockRes.waitMs || 0, ms: Date.now() - T0 }, { status: 409, headers: noStore });
    const v = lockRes.value;
    const ok = Boolean(v && v.sq && !v.sq.err && v.gm && !v.gm.err);
    return Response.json({ ok, latest: v.latest, safeUpto: v.safeUpto, sq: v.sq, gm: v.gm, ms: Date.now() - T0 }, { status: ok ? 200 : 500, headers: noStore });
  }
  const isPreview = dry || url.searchParams.get("bcdry") === "1" || url.searchParams.get("bc") === "1";
  const runMain = async () => {
  // dry=1&from=区块&m=市场（默认 ailgns）：只预览这一个市场
  const markets = dry ? MARKETS.filter((m) => m.key === (url.searchParams.get("m") || "ailgns")) : MARKETS;
  const msgs = [], fills = [], status = {}, done = []; // msgs：[地址, 文字]；done：[市场, 日志, 订单缓存, 起点, 最新区块]
  for (const m of markets) {
    if (!dry && Date.now() - T0 > 40000) { status[m.key] = { skipped: "这一轮时间不够，下一轮再读" }; continue; }
    const tM = Date.now();
    try {
      const latest = parseInt(await rpc(m, "eth_blockNumber", []), 16);
      let from = dry ? parseInt(url.searchParams.get("from") || "0", 10) - 1 : parseInt((await kv.get(m.kv + "block")) || "0", 10);
      if (!from) from = m.deploy ? m.deploy - 1 : latest - 100; // 第一次运行：新合约从部署区块开始；否则只看最近一会儿，不补发老消息
      from += 1;
      const chainLatest = latest;
      // 一轮最多补这么多区块（站长 2026-11-14 反馈群播报、通知都不发了）：以前落后多少就一口气补多少，进度又是最后才存，
      // 一旦落后几个小时，一轮 120 秒跑不完 → 进度存不上 → 永远追不上。现在一轮只补一段，存了进度下一轮接着补。
      const maxB = m.chain === "Polygon" ? 20000 : 15000;
      let upto = dry ? chainLatest : Math.min(chainLatest, from + maxB - 1);
      const span = m.chain === "Polygon" ? 2000 : 5000, logs = [];
      for (let b = from; b <= upto; b += span) {
        const to = Math.min(upto, b + span - 1);
        logs.push(...(await rpc(m, "eth_getLogs", [{ address: m.otc, fromBlock: "0x" + b.toString(16), toBlock: "0x" + to.toString(16), topics: [[filledTopic(m), closedTopic(m)]] }])));
      }
      /* 一轮一个市场最多处理 30 笔成交：成交扎堆的时候，记账那一步 20 秒记不完。多出来的留给下一轮（按整块切，不会把同一个区块切两半）。
         撤单不记账、只发通知，单独放宽到一轮 240 条（2026-12-29：做市机器人一小时撤单 500 多次，和成交合起来算 30 条，一小时只读得完 360 条，
         LGNS 市场的成交记录、会员、通知因此晚了两个小时，还越落越多） */
      if (!dry) {
        const cut = cutAt(logs, filledTopic(m), 30, 240);
        if (cut >= 0) { const cutB = parseInt(logs[cut].blockNumber, 16), keep = logs.filter((l) => parseInt(l.blockNumber, 16) <= cutB); logs.length = 0; logs.push(...keep); upto = cutB; }
      }
      const cache = {}, rcCache = {};
      if (!m.nft && logs.length > 30) await ordersInto(m, logs.map((l) => parseInt(l.topics[1], 16)), cache); /* 撤单多的时候一批批读，不一张张问 */
      /* 🩹 工单 #404（2026-11-23）：卡牌 / 域名市场的合约在成交时会连着发两条记录——Filled 和 Closed(expired=false)。以前把后一条当成「撤单」，
         卖家卖出去以后又收到一条「已撤单，已退回到你的钱包」，以为东西没卖掉也没退回来。同一笔交易里这张单已经有成交记录的，Closed 不再发通知。 */
      const soldIn = new Set(logs.filter((l) => l.topics[0] === NFT_FILLED).map((l) => l.transactionHash + ":" + l.topics[1]));
      for (const l of logs) {
        const id = parseInt(l.topics[1], 16), d = words(l.data);
        const o = cache[id] || (cache[id] = await order(m, id));
        const giveSym = o.sell ? label(m) : "DAI", wantSym = o.sell ? "DAI" : label(m), side = (m.key === "ailgns" ? "" : label(m)) + (o.sell ? "卖单" : "买单");
        const gd = o.sell ? m.dec : 18, wd = o.sell ? 18 : m.dec; // 挂单存入的币 / 想换回的币各自的小数位
        // 统一使用极简短网址 https://ailgns.dev，不在通知里带长后缀
        const txShort = String(l.transactionHash || "").slice(0, 10) + "…" + String(l.transactionHash || "").slice(-6);
        const link = "\n🌐 网址：https://ailgns.dev（账本可查交易 " + txShort + "）", mine = () => "\n🌐 网址：https://ailgns.dev（打开「订单查询 / 账本」查全部成交 · 交易 " + txShort + "）";
        const inWallet = (sym) => (m.key === "ailgns" || m.key === "lgns") ? (sym === "DAI" ? "\n💰 钱已直接到你的钱包，不用再领（DAI 是 Anubis 链的主币：钱包切到 Anubis 链，主余额就是它）" : "\n💰 币已直接到你的钱包，不用再领") : ""; /* 站长 2026-11-13：说清钱在哪 */
        if (m.nft) { // 卡牌 / 域名：整张成交
          if (l.topics[0] === NFT_FILLED) {
            let taker = ("0x" + l.topics[2].slice(26)).toLowerCase();
            if (NAME_SWEEP_SET.has(taker)) {
              try {
                const bm = await nameSweepBuyers(m, l.transactionHash, rcCache);
                const info = bm && bm[String(m.otc).toLowerCase() + ":" + id];
                if (info && info.buyer) taker = info.buyer;
              } catch (e) {}
            }
            const tokenId = BigInt("0x" + d[0]).toString(), pW = BigInt("0x" + d[1]), price = num(d[1]), fee = num(d[2]), nm = await itemName(m, tokenId), kind = m.kind || "卡牌";
            const unit = kind === "域名" ? "个域名" : "张" + kind; // 每小时汇总里数件数用（lib/otcdigest.js）
            if (m.v2) {
              const bf = Number((pW * 200n) / 10000n) / 1e18, sf = Number((pW * 400n) / 10000n) / 1e18, sNet = Number(pW - (pW * 400n) / 10000n) / 1e18;
              msgs.push([o.maker, `🎉 你的${kind}卖单 #${id} 成交了！\n${nm} 已卖出，标价 ${fmt(price)} DAI，扣 4% 卖方手续费（${fmt(sf)}）后实收 ${fmt(sNet)} DAI` + link,
                { lb: kind + "卖单", ty: "fill", sell: true, a: [1, unit], b: [sNet, "DAI"], nm }]);
              msgs.push([taker, `✅ 买入成功 #${id}\n收到 ${nm}，付出 ${fmt(price)} DAI（另付 2% 手续费 ${fmt(bf)}）` + link,
                { lb: kind, ty: "take", a: [price + bf, "DAI"], b: [1, unit], nm }]);
            } else {
              msgs.push([o.maker, o.sell
                ? `🎉 你的${kind}卖单 #${id} 成交了！\n${nm} 已卖出，收到 ${fmt(price)} DAI` + link
                : `🎉 你的${kind}求购单 #${id} 成交了！\n收到 ${nm}，付出 ${fmt(price)} DAI（另付 3% 手续费 ${fmt(fee)}）` + link,
                { lb: kind + (o.sell ? "卖单" : "求购单"), ty: "fill", sell: o.sell, a: o.sell ? [1, unit] : [price + fee, "DAI"], b: o.sell ? [price, "DAI"] : [1, unit], nm }]);
              msgs.push([taker, o.sell
                ? `✅ 买入成功 #${id}\n收到 ${nm}，付出 ${fmt(price)} DAI（另付 3% 手续费 ${fmt(fee)}）` + link
                : `✅ 卖出成功 #${id}\n${nm} 已卖给求购方，收到 ${fmt(price)} DAI` + link,
                { lb: kind, ty: "take", a: o.sell ? [price + fee, "DAI"] : [1, unit], b: o.sell ? [1, unit] : [price, "DAI"], nm }]);
            }
            fills.push({ m, qty: 1, price, k: l.transactionHash + l.logIndex, nm: m.names ? nm : undefined });
          } else {
            if (soldIn.has(l.transactionHash + ":" + l.topics[1])) continue; // 成交带出来的收尾记录，不是撤单
            const expired = BigInt("0x" + d[0]) === 1n;
            const kind = m.kind || "卡牌", nm = o.sell ? await itemName(m, o.tokenId) : "";
            msgs.push([o.maker, (expired ? `⏰ 你的${kind}${o.sell ? "卖单" : "求购单"} #${id} 到期未成交，已自动退回` : `↩️ 你的${kind}${o.sell ? "卖单" : "求购单"} #${id} 已撤单，已退回`) + (o.sell ? " " + nm : " DAI（含预存的手续费）") + " 到你的钱包" + link,
              { lb: kind + (o.sell ? "卖单" : "求购单"), ty: expired ? "exp" : "cxl", sell: o.sell, a: o.sell ? [1, kind === "域名" ? "个域名" : "张" + kind] : null, nm: o.sell ? nm : "" }]);
          }
          continue;
        }
        if (l.topics[0] === FILLED) {
          const taker = "0x" + l.topics[2].slice(26), amount = num(d[0], gd), paid = num(d[1], wd), fee = num(d[2], gd), left = num(d[3], gd);
          const got = o.give ? Number((o.give - BigInt("0x" + d[3])) * o.want / o.give) / 10 ** wd : 0; // 这张单到现在一共收到多少
          msgs.push([o.maker, `🎉 你的${side} #${id} 成交了！\n这笔：${o.sell ? "卖出" : "付出"} ${fmt(amount)} ${giveSym}，收到 ${fmt(paid)} ${wantSym}${inWallet(wantSym)}\n` +
            (o.give ? `本单累计：已收到 ${fmt(got)} / ${fmt(Number(o.want) / 10 ** wd)} ${wantSym}\n` : "") +
            ((o.sell ? left * paid / amount : left) >= 1 ? `还剩 ${fmt(left)} ${giveSym} 在挂单中` : "✅ 已全部成交" + (left > 0 ? `（剩 ${fmt(left)} ${giveSym} 不足 1 DAI，已自动下架，可在网站「我的挂单」点取回）` : "")) + mine(o.maker),
            { lb: (m.key === "ailgns" ? "AiLGNS " : "") + side, ty: "fill", sell: o.sell, a: [amount, giveSym], b: [paid, wantSym] }]);
          fills.push({ m, qty: o.sell ? amount : paid, price: o.sell ? paid / amount : amount / paid, k: l.transactionHash + l.logIndex });
          msgs.push([taker, `✅ 吃单成功 #${id}\n付出 ${fmt(paid)} ${wantSym}，收到 ${fmt(amount - fee)} ${giveSym}（已扣 1% 手续费 ${fmt(fee)}）` + inWallet(giveSym) + mine(taker),
            { lb: label(m), ty: "take", a: [paid, wantSym], b: [amount - fee, giveSym] }]);
        } else {
          const refunded = num(d[0], gd), expired = BigInt("0x" + d[1]) === 1n;
          if (refunded <= 0) continue; // 全部成交时的关闭，上面已经通知过
          msgs.push([o.maker, (expired ? `⏰ 你的${side} #${id} 到期未成交，已自动退回 ` : `↩️ 你的${side} #${id} 已撤单，退回 `) + `${fmt(refunded)} ${giveSym} 到你的钱包` + mine(o.maker),
            { lb: (m.key === "ailgns" ? "AiLGNS " : "") + side, ty: expired ? "exp" : "cxl", sell: o.sell, a: [refunded, giveSym] }]);
        }
      }
      done.push([m, logs, cache, from, upto]);
      status[m.key] = { from, latest: upto, events: logs.length, behind: chainLatest - upto, ms: Date.now() - tM }; /* behind > 0 = 还在补以前落下的 */
    } catch (e) { status[m.key] = { err: String(e.message || e).slice(0, 160) }; } // 一条链的节点出问题，不影响别的市场，下次接着读
  }
  // 群播报：新成交先存进 otcw:hr，整点后发上一段的汇总，发完清空
  const gids = (ctx.env.DEBOX_GROUP_ID ? String(ctx.env.DEBOX_GROUP_ID).split(",") : GROUPS).map((g) => g.trim()).filter(Boolean);
  const now = Date.now();
  const hr = (await kv.get("otcw:hr", "json")) || { since: Math.floor(now / 3600e3) * 3600e3, fills: [] };
  for (const f of fills) if (!hr.fills.some((x) => x.k === f.k)) hr.fills.push({ mk: f.m.key, qty: f.qty, price: f.price, k: f.k, nm: f.nm, t: now });
  const bjH = new Date(now + 8 * 3600e3).getUTCHours();
  const due = BC_HOURS.includes(bjH) && Math.floor((now + 8 * 3600e3) / 3600e3) > Math.floor((hr.since + 8 * 3600e3) / 3600e3); // 站长 2026-11-10：每 4 小时一条（8/12/16/20 点），其余整点只攒不发
  // 北京时间夜里 23:00–8:00 不播报（站长要求）：夜里的成交先攒着，早上 8 点那条一起发
  const bjHour = new Date(now + 8 * 3600e3).getUTCHours(), quiet = bjHour >= 23 || bjHour < 8;
  const until = Math.floor(now / 3600e3) * 3600e3;
  const first = HOURLY_ON && !(await kv.get("otcw:hr1")); // 2026-11-08 重新上线：第一次先发一条汇总，之后每小时一条
  const bcSnap = (await kv.get("bc:last", "json")) || null; // 上次播报时的域名总数
  let bcNames = 0, bcPool = { ail: 0, dai: 0 }, bcOr = [], bcWk = [], bcLucky = { registered: 0, availDai: 0, draws: [] };
  const build = async (dry2) => {
    const fetchJson = (p) => fetch(url.origin + p, { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [jNm, jOr, jWk, jLk] = await Promise.all([
      fetchJson("/api/name-genesis"),
      fetchJson("/api/oracle"),
      fetchJson("/api/weekly"),
      fetchJson("/api/lucky"),
    ]);
    if (jNm) bcNames = jNm.total || jNm.n || 0; // total = 创世 + 普通域名
    if (jOr) { // 和预测页大字一致：奖池钱包实际余额（AiLGNS + DAI 按 OTC 预言机价折成 AiLGNS），不是记账数
      const f = jOr.funds || {}, px = (f.otc && f.otc.px) || f.px || 1;
      bcOr = jOr.pays || [];
      const ail = (f.ail || 0) + (f.dai || 0) / px;
      bcPool = { ail: Math.floor(ail * 100) / 100, dai: Math.floor(ail * px * 100) / 100 };
    }
    if (jWk) bcWk = jWk.pays || [];
    if (jLk) {
      const p = jLk.pool || {}, st = jLk.stats || {};
      const avail = Number(p.avail != null ? p.avail : (p.bal != null ? p.bal : 0)) || 0;
      bcLucky = {
        registered: Number(st.registered || 0) || 0,
        availDai: Math.max(0, Math.floor(avail)),
        draws: Array.isArray(jLk.draws) ? jLk.draws : [],
      };
    }
    const newNames = bcSnap && bcSnap.all && bcNames ? Math.max(0, bcNames - (bcSnap.names || 0)) : 0; // 旧快照记的是创世数（没有 all 标记），不能拿来减，否则第一条会报「新增几千个」
    return bcText(hr.fills, (await kv.get("st:tot", "json")) || {}, bcNames, newNames, bcPool, until, claimLines(bcOr, bcWk, now, bcLucky.draws), bcLucky);
  };
  // bcdry=1：只看播报文字不发送；bc=1&key=口令：立刻发一条到群里（站长看效果用），不清空这段的成交
  if (url.searchParams.get("bcdry") === "1") return Response.json({ text: await build(true), due, quiet, gids, since: hr.since, log: (await kv.get("bc:log", "json")) || [] });
  if (url.searchParams.get("bc") === "1") {
    const k = url.searchParams.get("key"); if (!k || !((ctx.env.FEEDBACK_KEY && k === ctx.env.FEEDBACK_KEY) || (ctx.env.BACKUP_KEY && k === ctx.env.BACKUP_KEY))) return Response.json({ error: "口令不对" }, { status: 403 });
    const text = await build(false), r = {};
    for (const g of gids) { try { await sendDebox(ctx.env, g, text, "group"); r[g] = "ok"; } catch (e) { r[g] = String(e.message || e).slice(0, 200); } }
    await kv.put("bc:last", JSON.stringify({ names: bcNames, all: 1, at: now }));
    await bcLog(kv, { at: now, how: "手动", n: hr.fills.length, sent: r });
    return Response.json({ sent: r, text });
  }
  if (dry) return Response.json({ status, due, quiet, group: await build(true), messages: msgs.map((m) => ({ to: m[0], text: m[1] })) });
  const groupSent = {};
  if ((due || first) && !quiet && HOURLY_ON) {
    const text = await timed("bctext", 15000, () => build(false));
    if (text) for (const g of gids) {
      try { await sendDebox(ctx.env, g, text, "group"); groupSent[g] = true; }
      catch (e) { groupSent[g] = String(e.message || e).slice(0, 160); }
    }
    // 站长 2026-11-11：以前 DeBox 没收也当发过了，不重发也不留记录，漏发了没人知道。现在每次结果记进 bc:log；一个群都没发成就不清空，5 分钟后下一轮重发
    const okAny = Object.keys(groupSent).some((g) => groupSent[g] === true);
    await bcLog(kv, { at: now, how: "定时", n: hr.fills.length, sent: groupSent });
    if (okAny || !gids.length) {
      await kv.put("otcw:hr1", "1");
      await kv.put("bc:last", JSON.stringify({ names: bcNames, all: 1, at: now }));
      await kv.put("otcw:hr", JSON.stringify({ since: until, fills: [] }));
    } else if (fills.length) await kv.put("otcw:hr", JSON.stringify(hr));
  } else if (fills.length) await kv.put("otcw:hr", JSON.stringify(hr)); // 有新成交才写，省 KV 写入次数
  // 低于市价的挂单推送给关注机器人的人（站长确认文案后把 PP_ON 改成 true 才真的发）
  let fans = null;
  if (PP_ON) {
    fans = {};
    for (const m of MARKETS) {
      fans[m.key] = await pushDeals(m, ctx.env, kv, true, gids).catch((e) => ({ err: String(e.message || e).slice(0, 200) }));
      if (fans[m.key].err) await kv.put("otcw:fans", JSON.stringify({ ok: false, market: m.key, err: fans[m.key].err, at: Date.now() }));
    }
  }
  let sent = 0, failed = 0, skipped = 0;
  const sweep = {}, mm = {};
  // 🤖 订单通知一小时汇报一次（站长 2026-12-03，lib/otcdigest.js）：机器人这类通知多的钱包，攒着整点发一条汇总；读写状态出问题就照旧逐条发
  let send = msgs.map((x) => [x[0], x[1]]), dq = null;
  await timed("dq", 8000, async () => {
    const r = dqApply(await kv.get("otcw:dq", "json"), msgs, Date.now());
    if (r.changed) await kv.put("otcw:dq", JSON.stringify(r.st));
    send = r.out; dq = { in: msgs.length, out: r.out.length };
  });
  await timed("inbox", 20000, () => pushMany(kv, send, "otc")); // 🔔 先写站内信（不依赖 DeBox）
  // 先记账、存进度，再发 DeBox 私信：后面哪一步卡了，这一轮读到的东西也不会白读
  for (const [m, logs, cache, from, latest] of done) {
    await timed("rec:" + m.key, 30000, async () => {
      await Promise.all([
        markTraders(m, kv, logs, cache, true).catch(() => {}),
        recordTrades(m, kv, logs, cache).catch(() => {}).then(() => recordGuide(m, kv, logs, cache).catch(() => {})),
      ]);
    });
    await kv.put(m.kv + "block", String(latest));
    if (SWEEP_MK[m.key] && Date.now() - T0 < 80000) sweep[m.key] = await timed("sweep:" + m.key, 45000, () => sweepCredit(m, kv, latest, cache, Math.max(3000, Math.min(35000, 85000 - (Date.now() - T0))))); /* 🧹 扫单成交记到客户本人名下 */
    if (Date.now() - T0 < 60000) await timed("fill:" + m.key, 12000, async () => { /* 补历史数据：不急，时间不够就下轮 */
      await backfillTrades(m, kv, from - 1, cache).catch(() => {});
      if (m.backfill) await backfillTraders(m, kv, from - 1, cache).catch(() => {});
      await backfillVip(m, kv, from - 1, cache).catch(() => {});
    });
  }
  const tDm = Date.now();
  const dmTo = {}, dmAddrs = [...new Set(send.map((x) => x[0]))];
  await timed("dmwho", 10000, async () => { for (let i = 0; i < dmAddrs.length; i += 10) await Promise.all(dmAddrs.slice(i, i + 10).map(async (a) => { dmTo[a] = (await kv.get("dbx:a:" + a, "json").catch(() => null)) || []; })); });
  let dmStop = false;
  for (const [addr, text] of send) {
    const users = dmTo[addr] || [];
    if (!users.length) continue;
    if (dmStop || Date.now() - T0 > 70000) { skipped++; continue; } /* 这一轮已经跑了 70 秒：剩下的 DeBox 私信不发了（站内信上面已经写了） */
    for (const u of users) {
      try { await sendDebox(ctx.env, u, text); sent++; } catch (e) { failed++; if (!stage.dm_err) stage.dm_err = String((e && e.message) || e).slice(0, 160); if (/ 429 /.test(String((e && e.message) || e))) dmStop = true; }
      await new Promise((ok) => setTimeout(ok, 350)); /* 两条私信之间歇一下，DeBox 有发送频率上限 */
    }
  }
  stage.dm = Date.now() - tDm;
  // 🤖 客服机器人自我介绍：每 8 小时在群里提醒一次「直接发消息提问，无需 @客服」（2026-12-23 更新）
  let greet = 0;
  try {
    const last = Number(await kv.get("dbx:greet")) || 0;
    if (GROUP_BROADCAST && Date.now() - last > 8 * 3600e3) {
      await kv.put("dbx:greet", String(Date.now()));
      const text = "🤖 我是 AiLGNS 客服机器人，7×24 在线。\n\nOTC 买卖、LP 拼车、合规出金、涡轮助手、跨链桥、域名注册、随机空投、预测、借贷、会员……任何问题直接在群里发消息提问，无需 @客服，秒回；需要核单的请打开 https://ailgns.dev 点顶部「工单」提交。\n\n网址：https://ailgns.dev";
      for (const g of gids) { try { await sendDebox(ctx.env, g, text, "group"); greet++; } catch (e) {} }
    }
  } catch (e) {}
  // 2026-11-17：开奖播报要给很多人发消息，20 秒不一定够。到点了不再干等，但让它在后台接着发完（waitUntil），不随这次巡检结束被掐断
  const oraP = oracleNotify(ctx.env, kv, gids).catch((e) => ({ err: String(e.message || e).slice(0, 160) }));
  try { ctx.waitUntil(oraP); } catch (e) { /* 没有 waitUntil 的环境照旧 */ }
  const oracle = await timed("oracle", 20000, () => oraP); // 🔮 预言家：开奖结果 + 每天提醒
  const pixel = await timed("pixel", 10000, () => rebuildIfNeeded(kv).catch((e) => ({ err: String(e.message || e).slice(0, 160) }))); // 像素墙：顺便检查一下有没有被同时写覆盖
  // 💧 做市返佣：每次巡检采一次 AiLGNS 盘口（缺哪边 + 每人挂着多少），定档和「只算缺的一边」都靠它
  if (!dry) { const ts0 = Math.floor(Date.now() / 1000); ctx.waitUntil(Promise.all([book(MARKETS[0], ts0), book(MARKETS[1], ts0).catch(() => [])]).then(([os, ol]) => sampleLiquidity(kv, os, { lgns: ol })).catch(() => {})); } // AiLGNS + LGNS 两个盘口
  await timed("alert", 8000, async () => { /* 🚨 站长提醒：心跳（看门狗靠它判断机器人断没断）+ 成交通知落后 */
    await kv.put("hb:watch", String(Date.now()));
    const la = lagAlert(status); if (la) await alertOwner(ctx.env, kv, la[0], la[1], la[2], la[3]);
  });
  // 🤖 官方做市机器人成交同步计入 OTC 交易量、免费 VIP、荣耀榜、手续费周榜与成交记录（放在私信与心跳之后，绝不饿死核心播报与看门狗；直接 await 避免 Promise.race 超时导致锁提前释放）
  const anubisDone = done.find((x) => x[0] && x[0].chain === "Anubis");
  if (!isPreview && anubisDone && Date.now() - T0 < 92000) {
    const anLatest = anubisDone[4];
    const tSq = Date.now();
    try { mm.sq = await splitQueueCredit(anubisDone[0], kv, anLatest, Math.max(3000, Math.min(12000, 92000 - (Date.now() - T0)))); }
    catch (e) { stage["mm:sq_err"] = String((e && e.message) || e).slice(0, 120); mm.sq = null; }
    stage["mm:sq"] = Date.now() - tSq;
    if (Date.now() - T0 < 98000) {
      const tGm = Date.now();
      try { mm.gm = await glgnsMmCredit(anubisDone[0], kv, anLatest, Math.max(3000, Math.min(8000, 98000 - (Date.now() - T0)))); }
      catch (e) { stage["mm:gm_err"] = String((e && e.message) || e).slice(0, 120); mm.gm = null; }
      stage["mm:gm"] = Date.now() - tGm;
    }
  }
  return Response.json({ status, ms: Date.now() - T0, stage, sweep, mm, messages: msgs.length, dq, sent, failed, skipped, groupSent, fans, oracle, pixel, backfilledTo: await kv.get("otct2:scan"), vipScan: Object.fromEntries(await Promise.all(MARKETS.map(async (m) => [m.key, await kv.get(m.kv + "otcq:scan")]))) });
  };
  if (isPreview) return runMain();
  const mainLock = await withAccLock(kv, 120, runMain);
  if (mainLock.locked) return Response.json({ ok: true, deferred: "locked", waitMs: mainLock.waitMs || 0, ms: Date.now() - T0 });
  return mainLock.value;
}
