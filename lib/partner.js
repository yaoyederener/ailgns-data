// 🤝 合伙人面板（#/partner，独立口令）：只回答三个问题——今天生意怎么样、现在有多少钱可以分、客户有没有在骂
// 不放历史累计、不放流水、不放分账地址。ops-watch 每 5 分钟算一次存 ptn:res2，接口只读缓存（2026-11-30 收入口径改了，换新钥匙：预览站和正式站共用 KV，免得预览时两边互相覆盖）。
// 风险 + 建议引擎：按当前运营数据自动给红 / 黄 / 绿灯和「该做什么」，顺序就是优先级。
import { bjDay } from "./stats.js";
import { reviewerOf } from "./reviewers.js";
import { RPCS } from "./teamlib.js";
import { priceMilli, poolEscrow } from "./oracle.js";
import { ADDRESSES, TOKENS, THIRD_PARTY } from "./addresses.js";
import { CNH_SWEEPER_V1, CNH_SWEEPER_V2, CNH_SWEEPERS, CNH_REV_SINCE, lookupCnhAnubisTxs, loadCnhDailyRevenue, calcUnsweptCnhPrincipal } from "./cnh-rev.js";

const SRC = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 谷歌社交账号钱包（待分配）
const POOL = "0xd69fd045e23c8a45c6b3f6b9a4ef66592d51dba4"; // 预言家奖池（负债）
const REGBOT = "0x21425f852a1e0fb798fb9ebeb288def27bc0f2d1"; // 🤖 代注册机器人钱包（只放 Gas）
const FAST = "0x8610bf581b1c10cb7d372f93b8cdcde382a7c1d1"; // ⚡ 极速资金池（批量注册收入的 90%，和每日奖池分开，也是负债）
const KEEPER = "0x89dd06754bb239b6c4c92bc47c8fa72889084e27"; // 触发钱包（付 Gas）
const BB = "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3"; // 域名费中转，机器人每轮退回谷歌社交账号钱包
const MATCHER = "0xdcc5354175d60ffc8364e71e792fcd66366f00fe"; // 撮合合约：退回的是本金，不算到账
const OTC_AIL = "0x4e730be6d46be71223ded5a32dc45799f6d4bc15";
const DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", AIL = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
const OLD_USDT = "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e", LZ_USDT = "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127";
const FL_UR = "0x8df61e2a082f8b0bce37c81577a86803495a0257"; // RocketSwap UniversalRouter（Anubis 聚合/美股闪兑 0.3% 路由）
const PRPC = ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"], PDAI = "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", PLGNS = "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01";
const BRPC = ["https://bsc-rpc.publicnode.com", "https://bsc.drpc.org"];
const ERPC = ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"];
const BARPC = ["https://base-rpc.publicnode.com", "https://base.drpc.org"];
const ARPC = ["https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org"];
const SLOW_RPC = "https://rpc3.anubispace.org";
const ANUBIS_ALL_RPCS = [...new Set(["https://rpc.anubispace.org", "https://rpc4.anubispace.org", "https://rpc2.anubispace.org", ...RPCS].filter((u) => u !== SLOW_RPC)), SLOW_RPC];
const ANUBIS_FAST_LOG_RPCS = [...new Set(["https://rpc.anubispace.org", "https://rpc4.anubispace.org", "https://rpc2.anubispace.org", ...RPCS].filter((u) => u !== SLOW_RPC))];
const ANUBIS_LOG_RPCS = [...ANUBIS_FAST_LOG_RPCS, SLOW_RPC];
const CHAIN_RPCS = { anubis: ANUBIS_ALL_RPCS, base: BARPC, bsc: BRPC, ethereum: ERPC, arbitrum: ARPC, polygon: PRPC };
const CHAIN_TOKS = {
  anubis: [["DAI", DAI, 18], ["AiLGNS", AIL, 18], ["LGNS", LGNS, 9], ["USDT", OLD_USDT, 6], ["LZ-USDT", LZ_USDT, 6]],
  base: [["USDC", "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", 6], ["USDT", "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2", 6], ["DAI", "0x50c5725949a6f0c72e6c4a641f24049a917db0cb", 18], ["cbBTC", "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", 8], ["AERO", "0x940181a94a35a4569e4529a3cdfb74e38fd98631", 18]],
  bsc: [["USDT", "0x55d398326f99059ff775485246999027b3197955", 18], ["USDC", "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", 18], ["DAI", "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", 18], ["SOL", "0x570a5d26f7765ecb712c0924e4de545b89fd43df", 18], ["BTCB", "0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c", 18], ["ETH", "0x2170ed0880ac9a755fd29b2688956bd959f933f8", 18], ["CAKE", "0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82", 18]],
  ethereum: [["USDT", "0xdac17f958d2ee523a2206206994597c13d831ec7", 6], ["USDC", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", 6], ["DAI", "0x6b175474e89094c44da98b954eedeac495271d0f", 18], ["WBTC", "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", 8], ["PAXG", "0x45804880de22913dafe09f4980848ece6ecbaf78", 18]],
  arbitrum: [["USDT", "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", 6], ["USDC", "0xaf88d065e77c8cc2239327c5edb3a432268e5831", 6], ["DAI", "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1", 18], ["WBTC", "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f", 8], ["ARB", "0x912ce59144191c1204e64559fe8253a0e49e6548", 18]],
  polygon: [["DAI", PDAI, 18], ["USDT", "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", 6], ["USDC", "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", 6], ["LGNS", PLGNS, 9], ["WETH", "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619", 18], ["WBTC", "0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6", 8]],
};
const LLAMA_IDS = {
  BNB: "bsc:0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c",
  POL: "polygon:0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270",
  ETH: "ethereum:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
  WETH: "ethereum:0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
  SOL: "bsc:0x570a5d26f7765ecb712c0924e4de545b89fd43df",
  BTCB: "bsc:0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c",
  WBTC: "ethereum:0x2260fac5e5542a773aa44fbcfedf7c193bc2c599",
  cbBTC: "base:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf",
  AERO: "base:0x940181a94a35a4569e4529a3cdfb74e38fd98631",
  ARB: "arbitrum:0x912ce59144191c1204e64559fe8253a0e49e6548",
  CAKE: "bsc:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82",
  PAXG: "ethereum:0x45804880de22913dafe09f4980848ece6ecbaf78",
};
const T = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const pad = (a) => a.slice(2).padStart(64, "0");
const r2 = (x) => Math.round(x * 100) / 100;
const GAS_MIN = 8;

const IS_HEX = (x) => typeof x === "string" && /^0x[0-9a-fA-F]+$/.test(x);
const IS_ADDR = (x) => typeof x === "string" && /^0x[0-9a-fA-F]{40}$/.test(x);
const IS_REVERT = (e) => !!(e && (e.code === 3 || /execution reverted|revert/i.test(String(e.message || ""))));
const IS_DET_EXEC = (e) => !!(e && (IS_REVERT(e) || /invalid opcode|bad instruction|stack underflow|stack overflow/i.test(String(e.message || ""))));
async function batch(url, calls, timeoutMs, keepErr) {
  try {
    const ms = Math.max(800, Math.min(timeoutMs || 4500, 12000));
    // Polygon publicnode 对没有 User-Agent 的请求回 403；所有 RPC 请求必须带严格超时防单节点假死拖垮报表
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (ailgns-partner)" },
      body: JSON.stringify(calls),
      signal: AbortSignal.timeout(ms)
    });
    if (!r.ok) return {};
    const res = await r.json();
    const by = {};
    (Array.isArray(res) ? res : []).forEach((x) => {
      if (!x) return;
      if (!x.error && x.result !== undefined) by[x.id] = x.result;
      else if (keepErr && x.error) by[x.id] = { __err: x.error };
    });
    return by;
  } catch (e) { return {}; }
}
async function batchAnubis(calls, opts) {
  const o = opts || {};
  const urls = o.logs ? ANUBIS_LOG_RPCS : ANUBIS_ALL_RPCS;
  const baseTimeout = o.timeoutMs || (o.logs ? 3200 : 2800);
  const deadline = o.deadline || 0;
  const check = typeof o.check === "function" ? o.check : ((by) => Object.keys(by).length > 0);
  for (let i = 0; i < urls.length; i++) {
    let ms = baseTimeout;
    if (deadline) {
      const rem = deadline - Date.now();
      if (rem < 1200) break;
      ms = Math.min(baseTimeout, rem);
    }
    const by = await batch(urls[i], calls, ms, !!o.keepErr);
    if (check(by)) return by;
  }
  return {};
}
// 精确解析日志所属北京日期：头尾块同日直接 O(1) 返回；跨午夜时批量按真实块高校验实际块时间戳，未读全返回 null 不推进游标
async function resolveLogDays(logs, from, to, t0, t1, deadline) {
  const d0 = bjDay(t0 * 1000), d1 = bjDay(t1 * 1000);
  if (d0 === d1) return () => d0;
  const tsByBn = { [from]: t0, [to]: t1 };
  const uniq = [];
  const seen = new Set([from, to]);
  for (const l of logs || []) {
    if (!l || !IS_HEX(l.blockNumber)) return null;
    const bn = parseInt(l.blockNumber, 16);
    if (!seen.has(bn)) { seen.add(bn); uniq.push(bn); }
  }
  for (let i = 0; i < uniq.length; i += 40) {
    const chunk = uniq.slice(i, i + 40);
    const bCalls = chunk.map((bn, j) => ({ jsonrpc: "2.0", id: j, method: "eth_getBlockByNumber", params: ["0x" + bn.toString(16), false] }));
    const okB = (g) => chunk.every((bn, j) => g[j] && IS_HEX(g[j].number) && parseInt(g[j].number, 16) === bn && IS_HEX(g[j].timestamp));
    const got = await batchAnubis(bCalls, { timeoutMs: 2800, deadline, check: okB });
    if (!okB(got)) return null;
    chunk.forEach((bn, j) => { tsByBn[bn] = parseInt(got[j].timestamp, 16); });
  }
  return (l) => {
    const bn = parseInt(l.blockNumber, 16);
    if (tsByBn[bn] == null) throw new Error("missing block timestamp " + bn);
    return bjDay(tsByBn[bn] * 1000);
  };
}
// 查询借贷 getLoan 出借人：有效 32B+ 十六进制即命中；须 >=2 个独立节点一致返回确定性 revert/invalid opcode/0x 才安全降级为空（防单节点抖动或 execution timeout 误分类）
async function resolveMakerCalls(need, deadline) {
  const out = {};
  const detHits = {};
  let pending = need.map((x, i) => ({ x, i }));
  for (let u = 0; u < ANUBIS_ALL_RPCS.length && pending.length; u++) {
    const rem = deadline - Date.now();
    if (rem < 1200) break;
    const calls = pending.map((p) => ({ jsonrpc: "2.0", id: "m" + p.i, method: "eth_call", params: [{ to: p.x.to, data: p.x.data }, "latest"] }));
    const got = await batch(ANUBIS_ALL_RPCS[u], calls, Math.min(2800, rem), true);
    const next = [];
    for (const p of pending) {
      const v = got["m" + p.i];
      if (IS_HEX(v) && v.length >= 130) {
        out[p.x.key] = "0x" + v.slice(90, 130).toLowerCase();
      } else if (v === "0x" || (v && v.__err && IS_DET_EXEC(v.__err))) {
        detHits[p.i] = (detHits[p.i] || 0) + 1;
        if (detHits[p.i] >= 2) out[p.x.key] = "";
        else next.push(p);
      } else {
        next.push(p);
      }
    }
    pending = next;
  }
  return pending.length ? null : out;
}
const num = (hex, dec) => { try { return Number(BigInt(hex || "0x0")) / 10 ** dec; } catch (e) { return 0; } };

// 💵 当天收入（站长 2026-11-12：「不要毛收入，按谷歌账户留存的真实收入算，我也不作假」；2026-11-30 对账后按站长「改吧」修正）
// 只认链上真转进谷歌社交账号钱包的钱，币种分开记、不折算。每一笔先看它所在的那笔交易里有什么：
//   otc  = OTC / 卡牌手续费：金额对得上同一笔交易里 Filled 事件的 fee
//   loan = 借贷手续费：金额对得上同一笔交易里借贷合约 Funded / Taken 事件的 fee
//   nm   = 域名费中转合约退回来的域名钱（100% 先进来；域名市场的手续费也进这个合约）
//   pool = 从钱包转给每日奖池 / 极速资金池的钱（要减掉，那是客户的奖金）
//   oth  = 像素墙合约转来的
// 手续费要看是谁出的钱（合约源码 contracts/）：OTC 吃单、卡牌直接买 = 吃单人；卡牌卖给求购单 = 求购人预存的钱（卡在同一笔交易里转给求购人，
// 所以钱包这笔里收到了卡 = 求购人是钱包自己）；借贷放款（fund）= 出借人；借贷接出借单（take）= 出借人预存的钱（要查 getLoan）。出钱的是这个钱包自己 = 自己付给自己，不算。
// 不算收入的（以前算错的，2026-11-30 站长对账查出）：
//   · 钱包自己挂的单（币或卡牌）被人吃了，吃单人直接打来的货款（11/30 买单 #16117 买进的 0.9491 AiLGNS 被算成「其它」，多算约 815 DAI）
//   · 同一笔交易里钱包自己也转出了币 = 钱包自己发起的买卖（11/25 在 DEX 卖 AiLGNS 换回的 1,692 DAI 被算成「其它」；自己吃单、扫单也是）
//   · 钱包自己付的手续费（11/30 卖 LGNS 付给自己的 2.5 DAI）、钱包放贷收回的还款（本金 + 利息，还款人直接打给出借人）、钱包借进来的本金
// 这些、以及外面钱包直接付进来的手续费，交易号记进 x（按天），「会员费 / 其它」那边（srcOf）跳过，不再重复算
// 钱包自己卖域名收到的钱照旧算「其它」（域名市场的手续费进回购合约，不在这里对；保留名卖了算不算收入，站长没定之前不改口径）
// 一把钥匙 ptn:fl3 装所有天 + 扫描进度（规则改了就换新钥匙重扫：ptn:fl → fl2 → 2026-12-05 加市场细分换 fl3；重扫没补到的日子先用旧钥匙 fl2 的数，见下面 partner()）。扫过的块是连续一段 [lo, b]：
// 第一次先从「昨天北京 0 点前一小时」往后扫到最新（约 4 轮 ≈ 20 分钟，今天、昨天先出数），再往回补到 9 天前（lo0，约 2 小时）；
// 每次最多 6 段（每段 4900 块）：先往后跟上最新的块，剩下的段数往回补。d0 = 最早扫到的那块所在的日子（不完整，不给数），dt = 往后扫到的最后一天；
// 离最新不到 1500 块（约 26 分钟）的尾巴每次都扫，但不存进度（省 KV 写入），只给这次的面板用
// Anubis 上的币市场 OTC 托管（AiLGNS / LGNS / gLGNS / LP / fLGNS / RM）+ AWAKE 卡牌托管；LP、fLGNS、RM 用自己那种币收的手续费不在下面四种币里，不记
const FL_GLGNS_MM = "0x7f2bcee23a684600da73b668cfaa7c0efe01a25b"; // gLGNS 即时双向做市合约（2026-12-07 部署，买卖均固定 1% DAI 手续费）
const FL_ESC = ["0x4e730be6d46be71223ded5a32dc45799f6d4bc15", "0xb6a7a3be9a17ad241665ab9bddbd9a573d488818", "0x2b0ab121d60f823fffc4cef75af26055df388e2b", "0x8c67912b3ed44f4512c2f22b7b2263f6659396ed",
  "0xfeeaa5f8a104836d15b492399b2ea587a41c4771", "0x5449ad74dd30360ee2f77e0a82a69053e3c48993", "0x0fddaa1a312699b2ae43e2b43d8f7595087e21d0", "0xf0bbdc646977dbfef6d693227b7893283eba820d", FL_GLGNS_MM];
const FL_NFT = "0x8c67912b3ed44f4512c2f22b7b2263f6659396ed"; // 卡牌托管
// 站长 2026-12-05：「我想知道到底哪些项目收入了哪些钱」——手续费记到是哪个市场收的（和 FL_ESC / FL_LOAN 同一个顺序），转给奖池的钱记到是哪个池子
const FL_MK = ["ail", "lgns", "glgns", "nft", "lp", "flgns", "rm", "ail", "glgns"], FL_LK = ["ail", "ail", "lgns", "glgns"];
const FL_FILLED = ["0x69c74c6fcd53500d036d8a37cc9514fb69b660b99d36728e8aba82e7a53b055d", "0xdef4cdb91e8c5e2777b0bf9645ce2c7e0b64a3b3fb94e37c6d78cde1043f80cb", "0xc1ae5d3b93b68d724336547dd119d2190f23b28f41a429335dc5fc3edbb5c774", "0x4e8d2aa8b8af68eeba4424d2fd548da4c532fc401041dcf176921313ebf54db6"]; // Filled / 卡牌 Filled / 队列 ChunkFilled / gLGNS InstantTrade：fee 都在 data 第 3 格
const FL_LOAN = ["0x242ab392571d325d814a48892ac16115a6d285dc", "0x8d84d678d195e770caad263d1c37967ec796165c", "0x439cb33e9c5d7a26dd1fa503efe6fd3033ac173b", "0x00e674bb1559557966a6c2244c36d12a63218a5f"]; // 借贷托管（AiLGNS / 旧 AiLGNS / LGNS / gLGNS）：getLoan(id) 第 1 格 = 出借人
const FL_FUNDED = "0x974968e4099686772f222ec802e4262eab7a00af4bc618c179650168f804d656", FL_TAKEN = "0x50e96118c53b6a1892a77e86f7d289841ab3e2cff2c59b8e961c282d0e0d8038"; // Funded(id, lender, …) / Taken(id, borrower, …)：fee 在 data 第 2 格
const FL_REPAID = "0xd7e0ec76b1d4528064c83f86d869783dfd06db26b2b5624bde17d4b99f80dd97"; // Repaid(id, payer, amount)：还款人直接打给出借人
const FL_DDZ = "0x531cb6e05654082757a7a32a7822ff2c6f9f57b2"; // 斗地主托管合约 DdzEscrow（2026-11-30 部署，赢家净赢 2% 抽水入收款钱包）
const FL_DDZ_SETTLED = "0xc1f0a8550ef0e166c94f54a455a376921d45d7dc09ab3ea0708f71ddb502c31b"; // Settled(bytes32,uint8,uint8,uint256,uint256[3],uint256)：fee 在 data 第 7 格 [386:450]
const FL_ROUTER = "0x6ec474047a6c12d0cab53855a990c1c8b3996c20", FL_SWEPT = "0x2dd220c0a634108812dcd2bfb91b386e16d5da52969e771d2a9bb90eb2995257"; // 一键扫单 Swept(otc, taker, …)：taker 是真正下单的人
const GLGNS = "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c";
const FL_TOK = [["dai", DAI, 18], ["ail", AIL, 18], ["lgns", LGNS, 9], ["glgns", GLGNS, 18], ["usdt", OLD_USDT, 6], ["usdt", LZ_USDT, 6]];
const FL_G = ["dai", "ail", "lgns", "glgns", "usdt"];
const PIXEL = "0xf1fb8f098979dc29a3020070ac93ef24f1b2ca4c";
// 2026-12-21：三个已停办旧发奖池（创世分红/统一奖池 0xf1a8…a6c2、周榜 0xf09b…62de、免费空投 0xd491…1ca1）余款归集退回主钱包绝不计入「实际到账」收入
const REWARD_POOLS = new Set(["0xf1a871f4f732fb2217cda4e4224d2b2d3b4aa6c2", "0xf09b0cd8bd6ed6fa528284f53fc8e9df753b62de", "0xd491da8126ad894e21060148bc97cea4ebf11ca1"]);
const addr = (topic) => "0x" + String(topic || "").slice(26).toLowerCase();
const lc = (x) => String(x || "").toLowerCase();
// 要查出借人的事件（借贷接出借单 Taken，少见）：返回 [{ key, to, data }]，getLoan(id) 第 1 格 = 出借人，查到的按 key 放进 makerOf
export function flowLookups(loans) {
  const out = [], seen = {};
  (loans || []).forEach((l) => { const key = lc(l.address) + ":" + l.topics[1]; if (l.topics[0] === FL_TAKEN && !seen[key]) { seen[key] = 1; out.push({ key, to: lc(l.address), data: "0x504006ca" + String(l.topics[1]).slice(2) }); } });
  return out;
}
// 不联网的分类（方便单测）：ins = 转进钱包的所有 Transfer（任何合约，币和卡都有）；outs = 钱包转出去的所有 Transfer；
// fills / loans / swept = 同一段里的 Filled / 借贷 Funded·Taken·Repaid / 一键扫单 Swept 日志；dayOf(日志) → 北京日期；
// own = 登记过的自家地址（srcOf 本来就不算它们转来的，不用记进跳过清单）；makerOf = flowLookups 查到的出借人。
// 返回 { rec: [{ day, grp, tok, v, sub?, payer?, tx?, viaSwap? }]（收入）, skip: { 日期: [交易号…] }（「会员费 / 其它」要跳过的） }
export function flowClassify(ins, outs, fills, loans, swept, dayOf, own, makerOf, ddzLogs) {
  const me = SRC.toLowerCase(), isEsc = {}, isLoan = {}, tokOf = {}, fee = {}, fillTx = {}, loanTx = {}, repaid = {}, outTx = {}, nftIn = {}, sweptBy = {}, byTok = {}, rec = [], skip = {};
  FL_ESC.forEach((x) => { isEsc[x] = 1; }); FL_LOAN.forEach((x) => { isLoan[x] = 1; }); FL_TOK.forEach(([k, a, dec]) => { tokOf[a] = [k, dec]; });
  const big = (hex) => { try { return BigInt(hex); } catch (e) { return -1n; } };
  const mk = (key) => (makerOf && makerOf[key]) || "";
  (outs || []).forEach((l) => {
    const t = l.topics || [];
    if (t.length !== 3) return; // 卡牌 / 域名这种一张一张的（tokenId 也在 topics 里）不算「转出了币」
    outTx[l.transactionHash] = 1;
    const tk = tokOf[lc(l.address)], to = addr(t[2]);
    if (tk && (to === POOL || to === FAST)) rec.push({ day: dayOf(l), grp: "pool", tok: tk[0], v: num(l.data, tk[1]), sub: to === POOL ? "daily" : "fast" });
  });
  (ins || []).forEach((l) => { // 币按种类分开；收到一张卡（tokenId 也在 topics 里）记下这笔交易
    const t = l.topics || [];
    if (t.length === 4) { nftIn[l.transactionHash] = 1; return; }
    const tk = t.length === 3 && tokOf[lc(l.address)];
    if (tk) (byTok[tk[0]] || (byTok[tk[0]] = [])).push(l);
  });
  (swept || []).forEach((l) => { const tk = addr(l.topics && l.topics[2]); if (tk && tk.length === 42) sweptBy[l.transactionHash] = tk; });
  (fills || []).forEach((l) => {
    const tx = l.transactionHash, esc = lc(l.address), nft = esc === FL_NFT, taker = addr(l.topics && (esc === FL_GLGNS_MM ? l.topics[1] : l.topics[2]));
    (fee[tx] || (fee[tx] = [])).push({ v: big("0x" + String(l.data).slice(130, 194)), g: "otc", esc, taker, nft });
    fillTx[tx] = 1;
  });
  (loans || []).forEach((l) => {
    const tx = l.transactionHash, t0 = l.topics && l.topics[0];
    if (t0 === FL_REPAID) { repaid[tx] = 1; return; }
    if (t0 !== FL_FUNDED && t0 !== FL_TAKEN) return;
    loanTx[tx] = 1;
    (fee[tx] || (fee[tx] = [])).push({ v: big("0x" + String(l.data).slice(66, 130)), g: "loan", funded: t0 === FL_FUNDED, who: addr(l.topics[2]), key: lc(l.address) + ":" + l.topics[1] });
  });
  (ddzLogs || []).forEach((l) => {
    const tx = l.transactionHash, rawFee = big("0x" + String(l.data).slice(386, 450));
    if (rawFee > 0n) (fee[tx] || (fee[tx] = [])).push({ v: rawFee, g: "ddz", esc: FL_DDZ });
  });
  const bearer = (x, f, tx) => { // 这笔手续费是谁出的钱
    if (x.g === "ddz") return ""; // 斗地主 2% 净赢抽水由合约直接划给收款地址
    if (x.g === "loan") return x.funded ? x.who : mk(x.key); // 放款：出借人自己付；接出借单：出借人预存的钱
    if (x.nft && f === x.esc) return nftIn[tx] ? me : ""; // 卡牌卖给求购单：求购人预存的钱，卡同一笔转给求购人
    return x.taker === FL_ROUTER ? (sweptBy[tx] || FL_ROUTER) : x.taker; // OTC 吃单 / 卡牌直接买：吃单人（一键扫单/OTC 闪兑 = 真实下单人）
  };
  const noSkip = (day, tx, f) => { if (isEsc[f] || isLoan[f] || f === FL_DDZ || f === FL_UR || (own && own[f])) return; const a = skip[day] || (skip[day] = []); if (a.indexOf(tx) < 0) a.push(tx); };
  const seenKey = {};
  FL_TOK.forEach(([k, , dec]) => {
    if (seenKey[k]) return; // usdt 对应旧桥接与 LZ-USDT 两个合约，byTok["usdt"] 已合并，只遍历一次
    seenKey[k] = 1;
    (byTok[k] || []).forEach((l) => {
      const f = addr(l.topics && l.topics[1]), tx = l.transactionHash, raw = big(l.data), v = num(l.data, dec), day = dayOf(l);
      if (f === BB) { rec.push({ day, grp: "nm", tok: k, v }); return; }
      if (f === PIXEL) { rec.push({ day, grp: "pix", tok: k, v }); return; }
      if (f === FL_UR) {
        if (!outTx[tx]) rec.push({ day, grp: "agg", sub: "anubis", tok: k, v, tx: lc(tx) });
        noSkip(day, tx, f); return;
      }
      const fs = fee[tx], at = fs ? fs.findIndex((x) => x.v === raw && (x.g !== "ddz" || f === FL_DDZ)) : -1;
      if (at >= 0) { // 金额对得上这笔交易里的手续费
        const x = fs[at]; fs.splice(at, 1);
        const who = bearer(x, f, tx);
        if (who !== me) {
          const payer = who && who.length === 42 && who !== FL_ROUTER ? who : "";
          const sub = x.g === "otc" ? FL_MK[FL_ESC.indexOf(x.esc)] || "" : x.g === "loan" ? FL_LK[FL_LOAN.indexOf(String(x.key).split(":")[0])] || "" : "";
          rec.push({ day, grp: x.g, tok: k, v, sub, payer, viaSwap: x.g === "otc" && x.taker === FL_ROUTER ? 1 : 0 });
        }
        noSkip(day, tx, f); return;
      }
      if (isEsc[f] || isLoan[f] || f === FL_DDZ || CNH_SWEEPERS.has(f) || REWARD_POOLS.has(f)) return; // 托管 / 借贷 / 斗地主 / CNH 归集合约 / 奖池余款回收退回的本金或彩金
      if (repaid[tx] || loanTx[tx] || fillTx[tx] || outTx[tx]) { noSkip(day, tx, f); return; } // 放贷收回的还款 / 借进来的本金 / 自己挂的单被吃的货款 / 自己发起的买卖
      // 剩下的：外面钱包直接转来的，交给 srcOf 分「会员费 / 游戏 / 跨链 / 其它」
    });
  });
  return { rec, skip };
}
// D1 强一致分布式租约 + 不可变版本化 KV 快照指针（单行事务互斥 + 原子指针切换，彻底消除过期 KV 异步写入覆盖与游标回退）
// 运维说明：若人工清空 KV 需强制从头重扫，执行 DELETE FROM ptn_flow_lock WHERE k = 'ptn:fl4' 即可重置水位与快照指针
const flowLockReadyByDb = new WeakMap();
async function ensureFlowLockSchema(db) {
  if (!db) return false;
  let p = flowLockReadyByDb.get(db);
  if (!p) {
    p = db.prepare(
      "CREATE TABLE IF NOT EXISTS ptn_flow_lock (" +
      "k TEXT PRIMARY KEY, owner TEXT NOT NULL DEFAULT '', exp INTEGER NOT NULL DEFAULT 0, " +
      "ver INTEGER NOT NULL DEFAULT 0, cur_b INTEGER NOT NULL DEFAULT -1, cur_lo INTEGER NOT NULL DEFAULT -1, " +
      "snap_key TEXT NOT NULL DEFAULT '', prev_snap_key TEXT NOT NULL DEFAULT '', " +
      "rpc_idx INTEGER NOT NULL DEFAULT 0, step_hint INTEGER NOT NULL DEFAULT 4900, step_at INTEGER NOT NULL DEFAULT 0)"
    ).run().then(() => true).catch((e) => { flowLockReadyByDb.delete(db); throw e; });
    flowLockReadyByDb.set(db, p);
  }
  return p;
}
// 只读获取已提交的最新权威流水快照（优先按 D1 已发布不可变快照指针读取；未迁移时兼容旧键 ptn:fl4；D1 异常时 fail-closed 不静默退回旧键）
export async function readFlowState(kv, db) {
  if (db) {
    try {
      await ensureFlowLockSchema(db);
      const row = await db.prepare("SELECT snap_key, prev_snap_key FROM ptn_flow_lock WHERE k = 'ptn:fl4'").first();
      if (row && row.snap_key) {
        const cur = await kv.get(row.snap_key, "json").catch(() => null);
        if (cur) return cur;
        if (row.prev_snap_key) {
          const prev = await kv.get(row.prev_snap_key, "json").catch(() => null);
          if (prev) return prev;
        }
        return null;
      }
      return await kv.get("ptn:fl4", "json").catch(() => null);
    } catch (e) {
      return null;
    }
  }
  return await kv.get("ptn:fl4", "json").catch(() => null);
}
async function scanFlow(kv, latest, globalDl, db) {
  if (!latest) return null;
  const safeLatest = latest > 60 ? latest - 60 : latest; // 落盘游标留 60 块确认缓冲防尖端重组，尾巴扫描照常跟到最新
  const stampLag = (s) => {
    if (!s) return s;
    s.lag = Math.max(0, latest - (s.b || 0));
    s.left = Math.max(0, (s.lo || 0) - (s.lo0 || 0));
    return s;
  };
  const deadline = Math.min(Date.now() + 11500, globalDl ? (globalDl - 4000) : (Date.now() + 11500));
  if (deadline - Date.now() < 1500 || !db) {
    return stampLag(await readFlowState(kv, db));
  }
  // 通过 D1 事务性租约原子串行化 scanFlow：未拿到锁或 D1 不可用时只读返回当前已提交快照
  const owner = (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
    ? crypto.randomUUID()
    : (Date.now() + "-" + Math.random().toString(36).slice(2));
  const fastCount = ANUBIS_FAST_LOG_RPCS.length || ANUBIS_LOG_RPCS.length;
  let hasLock = false, lockVer = 0, d1B = -1, d1Lo = -1, curSnapKey = "", prevSnapKey = "", startRpcIdx = 0, stepHint = 4900, origStepAt = 0;
  try {
    await ensureFlowLockSchema(db);
    const nowAcq = Date.now();
    const acqExp = nowAcq + 35000;
    const acqBatch = await db.batch([
      db.prepare(
        "INSERT INTO ptn_flow_lock (k, owner, exp, ver, cur_b, cur_lo, snap_key, prev_snap_key, rpc_idx, step_hint, step_at) " +
        "VALUES ('ptn:fl4', ?, ?, 0, -1, -1, '', '', 0, 4900, 0) " +
        "ON CONFLICT(k) DO UPDATE SET owner = excluded.owner, exp = excluded.exp WHERE ptn_flow_lock.exp <= ?"
      ).bind(owner, acqExp, nowAcq),
      db.prepare("SELECT owner, exp, ver, cur_b, cur_lo, snap_key, prev_snap_key, rpc_idx, step_hint, step_at FROM ptn_flow_lock WHERE k = 'ptn:fl4'")
    ]);
    const lockRow = acqBatch && acqBatch[1] && Array.isArray(acqBatch[1].results) ? acqBatch[1].results[0] : null;
    if (lockRow && lockRow.owner === owner) {
      hasLock = true;
      lockVer = Number(lockRow.ver || 0);
      d1B = Number(lockRow.cur_b);
      d1Lo = Number(lockRow.cur_lo);
      curSnapKey = String(lockRow.snap_key || "");
      prevSnapKey = String(lockRow.prev_snap_key || "");
      startRpcIdx = Math.abs(Math.floor(Number(lockRow.rpc_idx || 0))) % fastCount;
      const rawHint = Number(lockRow.step_hint || 4900);
      const hintAt = Number(lockRow.step_at || 0);
      if (Number.isFinite(rawHint) && rawHint >= 600 && rawHint < 4900 && hintAt > 0 && (nowAcq - hintAt) < 3600e3) {
        stepHint = Math.floor(rawHint);
        origStepAt = hintAt;
      }
    }
  } catch (e) {
    hasLock = false;
  }
  if (!hasLock) {
    return stampLag(await readFlowState(kv, db));
  }
  let committed = false, pubErr = false, abortedCommit = false;
  let st = null, ok = true, moved = false, n = 0, goodRpc = startRpcIdx;
  let nextStepHint = stepHint, nextStepAt = origStepAt;
  const me = "0x" + pad(SRC);
  const escSet = new Set((Array.isArray(FL_ESC) ? FL_ESC : [FL_ESC]).map(lc));
  const loanSet = new Set((Array.isArray(FL_LOAN) ? FL_LOAN : [FL_LOAN]).map(lc));
  const addU = (g, p) => { if (!p) return; if (!Array.isArray(g.u)) g.u = []; if (g.u.indexOf(p) < 0 && g.u.length < 400) g.u.push(p); };
  const normLogs = (arr) => arr.map((l) =>
    lc(l.blockHash) + ":" + lc(l.transactionHash) + ":" + parseInt(l.logIndex, 16) + ":" + lc(l.address) + ":" + (Array.isArray(l.topics) ? l.topics.map(lc).join(".") : "") + ":" + lc(l.data)
  ).sort().join("|");
  const logDigest = (by) => ["i", "o", "f", "ln", "dz", "sw"].map((k) => k + "#" + normLogs(by[k])).join(";");
  const one = async (S, from, to, subDl, persistScan) => { // 扫一段记进 S，成功返回 { ok:true, t0, t1 }（双批同哈希 + 精细可疑空日志双独立节点全日志指纹交叉确认）
    const startOne = Date.now();
    const initDl = subDl ? Math.min(deadline, subDl) : deadline;
    if (initDl - startOne < 1500) return { ok: false, reason: "budget" };
    const rg = { fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16) };
    // 两批均在首位查询 toBlock（t1a / t1b），强制校验同块高且哈希完全一致，杜绝负载均衡双副本不同步导致的截断
    const callsA = [
      { jsonrpc: "2.0", id: "t1a", method: "eth_getBlockByNumber", params: [rg.toBlock, false] },
      { jsonrpc: "2.0", id: "t0", method: "eth_getBlockByNumber", params: [rg.fromBlock, false] },
      { jsonrpc: "2.0", id: "i", method: "eth_getLogs", params: [{ ...rg, topics: [T, null, me] }] }, // 转进钱包的所有 Transfer（任何合约，币和卡）
      { jsonrpc: "2.0", id: "o", method: "eth_getLogs", params: [{ ...rg, topics: [T, me] }] }, // 钱包转出去的所有 Transfer
      { jsonrpc: "2.0", id: "dz", method: "eth_getLogs", params: [{ ...rg, address: FL_DDZ, topics: [FL_DDZ_SETTLED] }] },
    ];
    const callsB = [
      { jsonrpc: "2.0", id: "t1b", method: "eth_getBlockByNumber", params: [rg.toBlock, false] },
      { jsonrpc: "2.0", id: "f", method: "eth_getLogs", params: [{ ...rg, address: FL_ESC, topics: [FL_FILLED] }] },
      { jsonrpc: "2.0", id: "ln", method: "eth_getLogs", params: [{ ...rg, address: FL_LOAN, topics: [[FL_FUNDED, FL_TAKEN, FL_REPAID]] }] },
      { jsonrpc: "2.0", id: "sw", method: "eth_getLogs", params: [{ ...rg, address: FL_ROUTER, topics: [FL_SWEPT] }] }, // 拉全量扫单/OTC 闪兑事件以还原真实付费地址
    ];
    const okLog = (l) => !!(
      l && !l.removed && IS_HEX(l.blockNumber) && IS_HEX(l.blockHash) && IS_HEX(l.transactionHash) && IS_HEX(l.logIndex) &&
      parseInt(l.blockNumber, 16) >= from && parseInt(l.blockNumber, 16) <= to
    );
    const fullOk = (by) => {
      if (!(Array.isArray(by.i) && Array.isArray(by.o) && Array.isArray(by.f) && Array.isArray(by.ln) && Array.isArray(by.dz) && Array.isArray(by.sw))) return false;
      if (!(by.t0 && by.t1a && by.t1b && IS_HEX(by.t0.number) && IS_HEX(by.t1a.number) && IS_HEX(by.t1b.number))) return false;
      if (!(IS_HEX(by.t0.hash) && IS_HEX(by.t1a.hash) && by.t1a.hash === by.t1b.hash)) return false;
      if (parseInt(by.t0.number, 16) !== from || parseInt(by.t1a.number, 16) !== to || parseInt(by.t1b.number, 16) !== to) return false;
      if (!(IS_HEX(by.t0.timestamp) && IS_HEX(by.t1a.timestamp) && parseInt(by.t0.timestamp, 16) <= parseInt(by.t1a.timestamp, 16))) return false;
      if (!(by.i.every(okLog) && by.o.every(okLog) && by.f.every(okLog) && by.ln.every(okLog) && by.dz.every(okLog) && by.sw.every(okLog))) return false;
      return true;
    };
    // 检测疑似滞后/裂脑空日志：所有拟落盘全空区间无论跨度大小均强制双独立节点确认（杜绝折半绕过），缺失事件细分精确类别并比对全量日志集合指纹
    const isSuspiciousEmpty = (by) => {
      const totLogs = by.i.length + by.o.length + by.f.length + by.ln.length + by.dz.length + by.sw.length;
      if (totLogs === 0 && (persistScan || (to - from + 1) >= 1000)) return "all_empty";
      if (by.i.length) {
        let hasEsc = false, hasLoan = false, hasDdz = false;
        for (const l of by.i) {
          const fromA = addr(l.topics && l.topics[1]);
          if (escSet.has(fromA)) hasEsc = true;
          else if (loanSet.has(fromA)) hasLoan = true;
          else if (fromA === FL_DDZ) hasDdz = true;
        }
        const miss = [];
        if (hasEsc && !by.f.length) miss.push("esc");
        if (hasLoan && !by.ln.length) miss.push("loan");
        if (hasDdz && !by.dz.length) miss.push("ddz");
        if (miss.length) return "miss:" + miss.join("+");
      }
      return "";
    };
    // 严格保证健康节点轮询在前、慢节点 SLOW_RPC 恒排末尾，绝不被取模提到健康节点之前
    const order = [];
    for (let k = 0; k < fastCount; k++) order.push((goodRpc + k) % fastCount);
    for (let k = fastCount; k < ANUBIS_LOG_RPCS.length; k++) order.push(k);
    const subActive = !!(subDl && subDl < deadline);
    const initPerRpcCap = subActive ? Math.min(3400, Math.max(2000, Math.floor((initDl - startOne) / 2))) : 4200;
    let by = {}, sawSusp = false, lastFailedFast = -1;
    const suspMap = new Map();
    for (let idx = 0; idx < order.length; idx++) {
      const u = order[idx];
      // 一旦命中可疑空日志（绝不折半），立即释放剩余全局预算 deadline 继续向尚未尝试的节点交叉确认，防止子预算截断饿死后续健康节点
      const effDl = sawSusp ? deadline : initDl;
      const rem = effDl - Date.now();
      if (rem < 1200) break;
      const leftNodes = Math.max(1, order.length - idx);
      const ms = sawSusp
        ? Math.min(2800, Math.max(1200, Math.floor(rem / Math.min(leftNodes, 3))), rem)
        : Math.min(initPerRpcCap, rem);
      const [byA, byB] = await Promise.all([
        batch(ANUBIS_LOG_RPCS[u], callsA, ms).catch(() => ({})),
        batch(ANUBIS_LOG_RPCS[u], callsB, ms).catch(() => ({}))
      ]);
      const merged = Object.assign({}, byA, byB);
      if (!fullOk(merged)) {
        if (u < fastCount) lastFailedFast = u;
        continue;
      }
      const sk = isSuspiciousEmpty(merged);
      if (sk) {
        sawSusp = true;
        const fp = sk + "@" + lc(merged.t0.hash) + "@" + lc(merged.t1a.hash) + "@" + logDigest(merged);
        const prevU = suspMap.get(fp);
        if (prevU != null && prevU !== u) {
          by = merged;
          goodRpc = prevU < fastCount ? prevU : (u < fastCount ? u : goodRpc);
          break;
        }
        if (prevU == null) suspMap.set(fp, u);
        continue;
      }
      by = merged;
      if (u < fastCount) goodRpc = u;
      break;
    }
    if (!fullOk(by)) {
      if (fastCount > 1) {
        const nextFast = lastFailedFast >= 0 ? (lastFailedFast + 1) % fastCount : (goodRpc + 1) % fastCount;
        goodRpc = nextFast === goodRpc ? (goodRpc + 1) % fastCount : nextFast;
      }
      return { ok: false, reason: sawSusp ? "unconfirmed" : "rpc" };
    }
    const activeDl = sawSusp ? deadline : initDl;
    let t0 = 0, t1 = 0, r = null;
    try {
      const need = flowLookups(by.ln);
      let makerOf = {};
      if (need.length) {
        makerOf = await resolveMakerCalls(need, activeDl);
        if (!makerOf) return { ok: false, reason: "aux" };
      }
      t0 = Number(by.t0.timestamp);
      t1 = Number(by.t1a.timestamp);
      const dayOf = await resolveLogDays([...by.i, ...by.o, ...by.f, ...by.ln, ...by.dz, ...by.sw], from, to, t0, t1, activeDl);
      if (!dayOf) return { ok: false, reason: "aux" };
      r = flowClassify(by.i, by.o, by.f, by.ln, by.sw, dayOf, OWN, makerOf, by.dz);
    } catch (e) {
      return { ok: false, reason: "aux" };
    }
    r.rec.forEach((x) => {
      const d = S.d[x.day] || (S.d[x.day] = {});
      const keys = x.sub ? [x.grp, x.grp + ":" + x.sub] : [x.grp];
      if (x.viaSwap) keys.push("otcSwap");
      keys.forEach((key) => {
        const g = d[key] || (d[key] = { dai: 0, ail: 0, lgns: 0, glgns: 0, usdt: 0, n: 0 });
        g[x.tok] = (g[x.tok] || 0) + x.v;
        g.n++;
        addU(g, x.payer);
        if (x.grp === "agg" && x.tx) { if (!Array.isArray(g.txs)) g.txs = []; if (g.txs.indexOf(x.tx) < 0 && g.txs.length < 300) g.txs.push(x.tx); }
      });
    }); // 大类照旧；带细分的再按「otc:lgns」「pool:fast」「agg:anubis」多记一份并保留去重付费地址
    Object.keys(r.skip).forEach((day) => { const a = S.x[day] || (S.x[day] = []); r.skip[day].forEach((tx) => { if (a.indexOf(tx) < 0 && a.length < 3000) a.push(tx); }); });
    return { ok: true, t0, t1 };
  };
  try {
    st = await kv.get(curSnapKey || "ptn:fl4", "json");
    // 强一致水位围栏：若 D1 已发布不可变快照指针但本机房 KV 暂未可见该键（或快照游标落后于 D1 水位），严格 fail-closed 放弃写入
    const kvStale = (!!curSnapKey && !st) || (d1B >= 0 && (
      !st ||
      Number(st.b || 0) < d1B ||
      (d1Lo >= 0 && (st.lo == null || Number(st.lo) > d1Lo))
    ));
    if (kvStale) {
      const fb = prevSnapKey ? await kv.get(prevSnapKey, "json").catch(() => null) : null;
      return stampLag(fb || st);
    }
    if (!st) {
      const now = Date.now(), ymid = Date.parse(bjDay(now - 86400e3) + "T00:00:00+08:00"); // 昨天北京 0 点
      const start = Math.max(0, safeLatest - Math.ceil((now - ymid) / 1000) - 3600); // 按 1 秒一块往回数（实测约 1.03 秒一块，只会更早），再多留一小时
      st = { b: start, lo: start + 1, lo0: Math.max(0, safeLatest - 9 * 86400), d0: "", dt: "", d: {}, x: {} };
    }
    if (!st.x) st.x = {};
    if (st.lo == null) { st.lo = st.lo0 = 0; st.tlo = st.tlo || 1; } // 没有往回补这一步的旧进度：当作已经补齐，d0 不再改
    // 前向落盘阈值 1400（latest - st.b >= 1460）与尾巴 < 1400 严格互补，保证已落盘快照本身恒满足 lag < 1500
    const fwd = safeLatest - st.b >= 1400;
    let step = stepHint, shrinks = 0, ranFwd = false, ranLo = false, lastFailReason = "";
    while (ok && fwd && n < 6 && st.b < safeLatest && Date.now() < deadline - 1800) { // 先往后：跟上确认高度 safeLatest（首试限子预算留足折半重试空间）
      ranFwd = true;
      const from = st.b + 1, to = Math.min(safeLatest, st.b + step), span = to - from + 1;
      const canShrink = span >= 1200 && shrinks < 2 && (deadline - Date.now()) >= 7200;
      const subDl = canShrink ? Math.min(deadline - 3000, Date.now() + 7000) : deadline;
      const r = await one(st, from, to, subDl, true);
      if (!r.ok) {
        lastFailReason = r.reason;
        if ((r.reason === "rpc" || r.reason === "aux") && canShrink && Date.now() < deadline - 2200) {
          step = Math.max(600, Math.floor(span / 2));
          shrinks++;
          continue;
        }
        ok = false; break;
      }
      n++; moved = true; shrinks = 0; lastFailReason = ""; st.b = to; st.dt = bjDay(r.t1 * 1000); st.tb = r.t1;
      if (!st.tlo) { st.tlo = r.t0; st.d0 = bjDay(r.t0 * 1000); }
      if (step < 4900) step = Math.min(4900, step * 2);
    }
    let loStep = stepHint, loShrinks = 0;
    while (ok && n < 5 && st.lo > st.lo0 && Date.now() < deadline - 1800) { // 再往回：补前几天（留一段给下面的尾巴）
      ranLo = true;
      const to = st.lo - 1, from = Math.max(st.lo0, st.lo - loStep), span = to - from + 1;
      const canShrink = span >= 1200 && loShrinks < 2 && (deadline - Date.now()) >= 7200;
      const subDl = canShrink ? Math.min(deadline - 3000, Date.now() + 7000) : deadline;
      const r = await one(st, from, to, subDl, true);
      if (!r.ok) {
        lastFailReason = r.reason;
        if ((r.reason === "rpc" || r.reason === "aux") && canShrink && Date.now() < deadline - 2200) {
          loStep = Math.max(600, Math.floor(span / 2));
          loShrinks++;
          continue;
        }
        ok = false; break;
      }
      n++; moved = true; loShrinks = 0; lastFailReason = ""; st.lo = from; st.tlo = r.t0; st.d0 = bjDay(r.t0 * 1000);
      if (loStep < 4900) loStep = Math.min(4900, loStep * 2);
    }
    // 计算随本次 D1 事务一并落盘的步长提示（仅统计本轮实际执行的方向，unconfirmed 不降档，恢复 4900 自动清零）
    const effStep = Math.min(ranFwd ? step : 4900, ranLo ? loStep : 4900);
    if (!ok && !moved && lastFailReason === "rpc" && (ranFwd || ranLo)) {
      nextStepHint = Math.max(600, Math.floor(effStep / 2));
      nextStepAt = Date.now();
    } else if (moved && effStep < 4900) {
      nextStepHint = Math.max(600, effStep);
      nextStepAt = Date.now();
    } else if (moved && effStep >= 4900) {
      nextStepHint = 4900;
      nextStepAt = 0;
    }
    stampLag(st);
    if (moved) {
      st.at = Date.now();
      const keep = bjDay(Date.now() - 40 * 86400e3), keepX = bjDay(Date.now() - 12 * 86400e3); // 跳过清单只给最近几天现算的 srcOf 用，更早的日子已经缓存
      Object.keys(st.d).forEach((day) => {
        if (day < keep) { delete st.d[day]; return; }
        Object.values(st.d[day]).forEach((g) => { FL_G.forEach((t) => { if (g[t]) g[t] = Math.round(g[t] * 1e9) / 1e9; }); });
      });
      Object.keys(st.x).forEach((day) => { if (day < keepX) delete st.x[day]; });
      // Copy-on-Write：先将完整快照写入按 ver+owner 唯一命名的不可变 KV 键（即使异步写延迟也绝不覆盖任何已发布快照），再通过 D1 条件更新原子切换权威指针
      const nextVer = lockVer + 1;
      const newSnapKey = "ptn:fl4:s:" + nextVer + ":" + owner.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12);
      await kv.put(newSnapKey, JSON.stringify(st));
      let pub = null;
      try {
        pub = await db.prepare(
          "UPDATE ptn_flow_lock SET ver = ?, cur_b = ?, cur_lo = ?, snap_key = ?, prev_snap_key = ?, rpc_idx = ?, step_hint = ?, step_at = ?, exp = 0 " +
          "WHERE k = 'ptn:fl4' AND owner = ? AND ver = ? AND exp > ?"
        ).bind(nextVer, st.b || 0, st.lo == null ? -1 : st.lo, newSnapKey, curSnapKey, goodRpc, nextStepHint, nextStepAt, owner, lockVer, Date.now()).run();
      } catch (e) {
        pubErr = true;
        abortedCommit = true;
      }
      if (pub && pub.meta && Number(pub.meta.changes) === 1) {
        committed = true;
        // 保留当前与上一代双活快照，异步清理两代之前的历史不可变键（绝不删除旧键 ptn:fl4）
        if (prevSnapKey && prevSnapKey !== "ptn:fl4" && prevSnapKey !== curSnapKey && prevSnapKey !== newSnapKey) {
          await kv.delete(prevSnapKey).catch(() => {});
        }
      } else if (!pubErr) {
        // D1 明确拒绝发布（租约已过期或被接管）：清理本次未发布的孤儿不可变键并重读权威已提交快照
        abortedCommit = true;
        await kv.delete(newSnapKey).catch(() => {});
        const latestCommitted = await readFlowState(kv, db);
        if (latestCommitted) st = stampLag(latestCommitted);
      }
    }
  } finally {
    if (hasLock && !committed && !pubErr && !abortedCommit) {
      const nextRpc = (!moved && !ok && goodRpc === startRpcIdx && fastCount > 1) ? (startRpcIdx + 1) % fastCount : goodRpc;
      try {
        await db.prepare(
          "UPDATE ptn_flow_lock SET exp = 0, rpc_idx = ?, step_hint = ?, step_at = ? WHERE k = 'ptn:fl4' AND owner = ? AND ver = ?"
        ).bind(nextRpc, nextStepHint, nextStepAt, owner, lockVer).run();
      } catch (e) {}
    }
  }
  // 尾巴：离确认高度不到 1400 块时扫到最新（与 fwd 条件严格互补，无 1400–1559 盲区），不存进度，只给这次的面板用
  if (!abortedCommit && ok && n < 6 && st && st.b < latest && safeLatest - st.b < 1400 && Date.now() < deadline - 1500) {
    const v = JSON.parse(JSON.stringify(st)), r = await one(v, st.b + 1, latest, deadline, false);
    if (r.ok) { v.b = latest; v.dt = bjDay(r.t1 * 1000); v.tb = r.t1; v.lag = 0; return v; }
  }
  return stampLag(st);
}

async function fetchLlamaPrices(globalDl) {
  const keys = Object.keys(LLAMA_IDS);
  const uniq = [...new Set(keys.map((k) => LLAMA_IDS[k]))];
  const out = {};
  const rem = globalDl ? (globalDl - Date.now()) : 4500;
  if (rem < 1200) return out;
  try {
    const j = await fetch("https://coins.llama.fi/prices/current/" + uniq.join(","), { headers: { "user-agent": "Mozilla/5.0 (ailgns-partner)" }, signal: AbortSignal.timeout(Math.min(3500, rem)) }).then((r) => (r.ok ? r.json() : null));
    const coins = (j && j.coins) || {};
    keys.forEach((k) => { const c = coins[LLAMA_IDS[k]]; if (c && c.price > 0) out[k] = Number(c.price); });
  } catch (e) {}
  return out;
}

async function allBalances(price, lpx, globalDl) {
  const out = ADDRESSES.map((d) => ({ n: d.n, a: d.a, k: d.k, c: d.c, e: d.e, min: d.min || 0, note: d.note || "", gas: null, tok: {}, value: 0, ok: false, partial: false, st: "" }));
  const pxm = lpx || {};
  const balDeadline = Math.min(Date.now() + 6500, globalDl || (Date.now() + 6500));
  await Promise.all(["anubis", "base", "bsc", "ethereum", "arbitrum", "polygon"].map(async (chain) => {
    const idx = out.map((d, i) => (d.c === chain ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return;
    const baseToks = TOKENS[chain] || [], richToks = CHAIN_TOKS[chain] || baseToks;
    const calls = [], tag = [];
    idx.forEach((i) => {
      const a = out[i].a, toks = lc(a) === lc(SRC) ? richToks : baseToks;
      tag.push([i, "gas", 18]); calls.push({ jsonrpc: "2.0", id: calls.length, method: "eth_getBalance", params: [a, "latest"] });
      toks.forEach(([sym, t, dec]) => { tag.push([i, sym, dec]); calls.push({ jsonrpc: "2.0", id: calls.length, method: "eth_call", params: [{ to: t, data: "0x70a08231" + pad(a) }, "latest"] }); });
    });
    const urls = CHAIN_RPCS[chain] || ANUBIS_ALL_RPCS, by = {}, step = chain === "anubis" ? 60 : 8; // 外部公共节点单批最多 8-10 个
    const validRes = (id, v) => (tag[id] && tag[id][1] === "gas") ? IS_HEX(v) : (IS_HEX(v) && v.length >= 66);
    for (let s0 = 0; s0 < calls.length; s0 += step) {
      if (balDeadline - Date.now() < 1000) break;
      const part = calls.slice(s0, s0 + step);
      let pending = part;
      for (let pass = 0; pass < 2 && pending.length; pass++) {
        for (const u of urls) {
          const rem = balDeadline - Date.now();
          if (rem < 1000) break;
          const got = await batch(u, pending, Math.min(2800, rem));
          for (const k in got) if (validRes(Number(k), got[k])) by[k] = got[k];
          pending = pending.filter((c) => !validRes(c.id, by[c.id]));
          if (!pending.length) break;
        }
      }
    }
    const totC = {}, okC = {};
    tag.forEach(([i, sym, dec], k) => {
      totC[i] = (totC[i] || 0) + 1;
      const h = by[k]; if (!validRes(k, h)) return;
      okC[i] = (okC[i] || 0) + 1;
      const v = num(h, dec);
      if (sym === "gas") out[i].gas = Math.round(v * 1e4) / 1e4;
      else if (v > 1e-8) out[i].tok[sym] = (sym === "AiLGNS" || sym === "WBTC" || sym === "BTCB" || sym === "WETH" || sym === "ETH" || sym === "PAXG" || sym === "SOL") ? Math.round(v * 1e4) / 1e4 : r2(v);
    });
    idx.forEach((i) => {
      const tc = totC[i] || 0, oc = okC[i] || 0;
      out[i].ok = tc > 0 && oc === tc;
      out[i].partial = oc > 0 && oc < tc;
    });
  }));
  const gasSym = { anubis: "DAI", base: "ETH", bsc: "BNB", ethereum: "ETH", arbitrum: "ETH", polygon: "POL" };
  const usdOf = (d) => {
    const t = d.tok || {};
    let v = (t.DAI || 0) + (t.USDT || 0) + (t["LZ-USDT"] || 0) + (t.USDC || 0) + (t.AiLGNS || 0) * (price || 0);
    ["SOL", "BTCB", "WBTC", "cbBTC", "ETH", "WETH", "CAKE", "PAXG", "AERO", "ARB"].forEach((s) => { if (t[s] && pxm[s]) v += t[s] * pxm[s]; });
    const gs = gasSym[d.c];
    if (d.c !== "anubis" && d.gas && pxm[gs]) v += d.gas * pxm[gs];
    return r2(v);
  };
  out.forEach((d) => {
    d.value = usdOf(d);
    if (!d.ok) d.st = d.partial ? "⚠️ 部分余额未读全" : "❌ 读不到余额";
    else if (d.e === "gas" && d.gas < d.min) d.st = "⚠️ Gas 只剩 " + d.gas + "，低于 " + d.min;
    else if (d.e === "zero" && d.value >= 50) d.st = "⚠️ 压着约 " + Math.round(d.value) + " DAI 没出来";
    else d.st = "✅";
  });
  return out;
}
function buildFourChains(addrs, lpx) {
  const meta = {
    anubis: { name: "Anubis 链", gasSym: "DAI", scan: "#/scan/" + SRC },
    base: { name: "Base 链", gasSym: "ETH", scan: "https://basescan.org/address/" + SRC },
    bsc: { name: "BSC 币安链", gasSym: "BNB", scan: "https://bscscan.com/address/" + SRC },
    ethereum: { name: "以太坊主网", gasSym: "ETH", scan: "https://etherscan.io/address/" + SRC },
    arbitrum: { name: "Arbitrum 链", gasSym: "ETH", scan: "https://arbiscan.io/address/" + SRC },
    polygon: { name: "Polygon 链", gasSym: "POL", scan: "https://polygonscan.com/address/" + SRC },
  };
  const chains = {}, pxm = lpx || {};
  let totalUsd = 0;
  const order = ["anubis", "base", "bsc", "ethereum", "arbitrum", "polygon"];
  order.forEach((c) => {
    const row = (addrs || []).find((d) => d.c === c && lc(d.a) === lc(SRC));
    const m = meta[c];
    const usd = row && row.ok ? row.value : null;
    if (usd != null) totalUsd += usd;
    chains[c] = { c, name: m.name, gasSym: m.gasSym, scan: m.scan, ok: !!(row && row.ok), partial: !!(row && row.partial), gas: row ? row.gas : null, tok: (row && row.tok) || {}, usd, gasPx: pxm[m.gasSym] || 0 };
  });
  return { list: order.map((c) => chains[c]), totalUsd: r2(totalUsd) };
}
async function balances(globalDl) {
  const balDl = Math.min(Date.now() + 6500, globalDl || (Date.now() + 6500));
  // 先锚定同一确认块高 blkHex，使主钱包余额与后续 calcUnsweptCnhPrincipal 的 isOrderSwept 读取处于完全相同的链上状态快照
  let blkHex = null;
  for (let i = 0; i < ANUBIS_ALL_RPCS.length && !blkHex; i++) {
    const rem = balDl - Date.now();
    if (rem < 1200) break;
    const gotBn = await batch(ANUBIS_ALL_RPCS[i], [{ jsonrpc: "2.0", id: 0, method: "eth_blockNumber", params: [] }], Math.min(1800, rem));
    if (IS_HEX(gotBn[0]) && parseInt(gotBn[0], 16) > 0) blkHex = gotBn[0];
  }
  const tag = blkHex || "latest";
  const c = [], q = (to, who) => ({ jsonrpc: "2.0", id: c.length, method: "eth_call", params: [{ to, data: "0x70a08231" + pad(who) }, tag] });
  c.push({ jsonrpc: "2.0", id: 0, method: "eth_getBalance", params: [SRC, tag] });
  c.push(q(DAI, SRC)); c.push(q(AIL, SRC)); c.push(q(LGNS, SRC));
  c.push(q(DAI, POOL)); c.push(q(AIL, POOL));
  c.push({ jsonrpc: "2.0", id: c.length, method: "eth_getBalance", params: [KEEPER, tag] }); c.push(q(DAI, KEEPER));
  c.push(q(DAI, BB));
  c.push({ jsonrpc: "2.0", id: c.length, method: "eth_blockNumber", params: [] });
  c.push({ jsonrpc: "2.0", id: c.length, method: "eth_call", params: [{ to: DAI, data: "0xdd62ed3e" + pad(SRC) + pad(KEEPER) }, tag] }); // 谷歌社交账号钱包给触发钱包的周转额度（转 70% 进奖池用）
  c.push({ jsonrpc: "2.0", id: c.length, method: "eth_call", params: [{ to: AIL, data: "0xdd62ed3e" + pad(SRC) + pad(KEEPER) }, tag] });
  c.push(q(DAI, FAST)); c.push(q(AIL, FAST));
  c.push({ jsonrpc: "2.0", id: c.length, method: "eth_getBalance", params: [REGBOT, tag] });
  const isCallOk = (x, v) => x.method === "eth_call" ? (IS_HEX(v) && v.length >= 66) : IS_HEX(v);
  // 逐 ID 补齐全部 15 个 Anubis 核心余额/块高（单节点限时 2.5s 确保有余量切备节点，绝不用 0 冒充）
  const a = {};
  let pendingA = c.slice();
  for (let i = 0; i < ANUBIS_ALL_RPCS.length && pendingA.length; i++) {
    const rem = balDl - Date.now();
    if (rem < 1000) break;
    const got = await batch(ANUBIS_ALL_RPCS[i], pendingA, Math.min(2500, rem));
    for (const item of pendingA) if (isCallOk(item, got[item.id])) a[item.id] = got[item.id];
    pendingA = pendingA.filter((x) => !isCallOk(x, a[x.id]));
  }
  const anubisFull = c.every((x) => isCallOk(x, a[x.id]));
  const anubisOk = anubisFull;
  const srcGasOk = isCallOk(c[0], a[0]);
  const poolOk = isCallOk(c[4], a[4]) && isCallOk(c[5], a[5]);
  const keeperOk = isCallOk(c[6], a[6]) && isCallOk(c[7], a[7]);
  const bbOk = isCallOk(c[8], a[8]);
  const allowOk = isCallOk(c[10], a[10]) && isCallOk(c[11], a[11]);
  const fastOk = isCallOk(c[12], a[12]) && isCallOk(c[13], a[13]);
  const regbotOk = isCallOk(c[14], a[14]);
  const p = [];
  p.push({ jsonrpc: "2.0", id: 0, method: "eth_getBalance", params: [SRC, "latest"] });
  p.push({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: PDAI, data: "0x70a08231" + pad(SRC) }, "latest"] });
  p.push({ jsonrpc: "2.0", id: 2, method: "eth_call", params: [{ to: PLGNS, data: "0x70a08231" + pad(SRC) }, "latest"] });
  const b = {};
  let pendingP = p.slice();
  for (let i = 0; i < PRPC.length && pendingP.length; i++) {
    const rem = balDl - Date.now();
    if (rem < 1000) break;
    const got = await batch(PRPC[i], pendingP, Math.min(2500, rem));
    for (const item of pendingP) if (isCallOk(item, got[item.id])) b[item.id] = got[item.id];
    pendingP = pendingP.filter((x) => !isCallOk(x, b[x.id]));
  }
  const polyOk = isCallOk(p[0], b[0]) && isCallOk(p[1], b[1]) && isCallOk(p[2], b[2]);
  return {
    ok: anubisOk, full: anubisFull, srcGasOk, poolOk, keeperOk, bbOk, allowOk, fastOk, regbotOk,
    src: { gas: r2(num(a[0], 18)), dai: r2(num(a[1], 18)), ail: r2(num(a[2], 18) * 1e4) / 1e4, lgns: r2(num(a[3], 9)), pol: r2(num(b[0], 18)), pdai: r2(num(b[1], 18)), plgns: r2(num(b[2], 9)), polyOk, anubisOk },
    pool: { dai: r2(num(a[4], 18)), ail: r2(num(a[5], 18) * 1e4) / 1e4, ok: poolOk },
    keeper: { gas: r2(num(a[6], 18)), dai: r2(num(a[7], 18)), ok: keeperOk },
    bb: { dai: r2(num(a[8], 18)), ok: bbOk },
    block: parseInt(blkHex || a[9] || "0x0", 16),
    blockHex: blkHex,
    allow: { dai: r2(num(a[10], 18)), ail: r2(num(a[11], 18) * 1e4) / 1e4, ok: allowOk },
    fast: { dai: r2(num(a[12], 18)), ail: r2(num(a[13], 18) * 1e4) / 1e4, ok: fastOk },
    regbot: { gas: r2(num(a[14], 18) * 1e4) / 1e4, ok: regbotOk },
  };
}

// 迟到认领自愈：覆盖近 3 个北京日（>=48 小时），将扫入「实际到账」后才完成 CNH 验真的交易扣回并按币种分别转记 cnhInDai / cnhInAil
async function reconcileLateCnhIn(kv, db, nowMs) {
  if (!kv || !db) return;
  const days = [bjDay(nowMs), bjDay(nowMs - 86400e3), bjDay(nowMs - 2 * 86400e3)];
  for (const day of days) {
    try {
      const key = "ptn:in:" + day;
      const cur = await kv.get(key, "json");
      if (!cur || !Array.isArray(cur.extTx) || !cur.extTx.length) continue;
      const txs = cur.extTx.map((e) => e && e[0]).filter(Boolean);
      const res = await lookupCnhAnubisTxs(db, kv, txs).catch(() => ({ matched: new Set(), complete: false }));
      if (!res.matched || !res.matched.size) continue;
      let moved = false;
      const keep = [];
      for (const e of cur.extTx) {
        if (!Array.isArray(e) || e.length < 3) continue;
        const h = lc(e[0]), tok = e[1], v = Number(e[2]) || 0;
        if (res.matched.has(h)) {
          if (tok === "dai") { cur.dai = Math.max(0, Number(cur.dai || 0) - v); cur.cnhInDai = Number(cur.cnhInDai || cur.cnhIn || 0) + v; }
          else if (tok === "ail") { cur.ail = Math.max(0, Number(cur.ail || 0) - v); cur.cnhInAil = Number(cur.cnhInAil || 0) + v; }
          cur.n = Math.max(0, Number(cur.n || 0) - 1);
          moved = true;
        } else {
          keep.push(e);
        }
      }
      if (moved) {
        cur.dai = r2(cur.dai); cur.ail = Math.round(cur.ail * 1e4) / 1e4;
        cur.cnhInDai = r2(cur.cnhInDai || 0); cur.cnhInAil = Math.round((cur.cnhInAil || 0) * 1e4) / 1e4;
        cur.cnhIn = cur.cnhInDai;
        cur.extTx = keep.slice(-800);
        await kv.put(key, JSON.stringify(cur), { expirationTtl: 40 * 86400 });
      }
    } catch (e) {}
  }
}

// 实际到账：每 5 分钟扫新区块里转进谷歌社交账号钱包的 DAI / AiLGNS（撮合合约退回本金、CNH 合规出金客户通道本金不算），记到当天
// 预留 60 块（约 60 秒）头部确认缓冲 + fail-closed 校验 lookupCnhAnubisTxs.complete + extTx 迟到认领自愈，彻底消除先转账后验真竞态
async function scanIn(kv, latest, globalDl, db) {
  if (!latest) return;
  const scanDl = Math.min(Date.now() + 7500, globalDl || (Date.now() + 7500));
  if (scanDl - Date.now() < 1500) return;
  await reconcileLateCnhIn(kv, db, Date.now());
  const safeLatest = latest > 60 ? latest - 60 : latest;
  const stRaw = await kv.get("ptn:scan", "json");
  const origB = stRaw ? Number(stRaw.b || 0) : null;
  const st = stRaw || { b: safeLatest - 600 };
  const from = st.b + 1, to = Math.min(safeLatest, from + 4900);
  if (to < from) return;
  const me = "0x" + pad(SRC);
  const fromHex = "0x" + from.toString(16), toHex = "0x" + to.toString(16);
  const calls = [DAI, AIL].map((tok, i) => ({ jsonrpc: "2.0", id: i, method: "eth_getLogs", params: [{ fromBlock: fromHex, toBlock: toHex, address: tok, topics: [T, null, me] }] }));
  // 同批次强校验该日志节点已同步到精确 from/to 块（单节点限时 3s 给备节点留足切换预算）
  calls.push({ jsonrpc: "2.0", id: "fb", method: "eth_getBlockByNumber", params: [fromHex, false] });
  calls.push({ jsonrpc: "2.0", id: "tb", method: "eth_getBlockByNumber", params: [toHex, false] });
  const validTransferLog = (l) => {
    if (!l || !IS_HEX(l.blockNumber) || !IS_HEX(l.transactionHash) || !IS_HEX(l.logIndex) || !IS_HEX(l.data) || l.data.length < 66) return false;
    if (!Array.isArray(l.topics) || l.topics.length < 3 || !IS_HEX(l.topics[1]) || l.topics[1].length !== 66) return false;
    const bn = parseInt(l.blockNumber, 16);
    return bn >= from && bn <= to;
  };
  const okScan = (x) => Array.isArray(x[0]) && Array.isArray(x[1]) && x[0].every(validTransferLog) && x[1].every(validTransferLog) && x.fb && x.tb && IS_HEX(x.fb.number) && IS_HEX(x.tb.number) && parseInt(x.fb.number, 16) === from && parseInt(x.tb.number, 16) === to && IS_HEX(x.fb.timestamp) && IS_HEX(x.tb.timestamp);
  const by = await batchAnubis(calls, { logs: true, timeoutMs: 3600, deadline: scanDl, check: okScan });
  if (!okScan(by)) return; // RPC 没回全、字段异常或节点落后，下次再扫这段
  const rawLogs = [...by[0], ...by[1]];
  const t0 = parseInt(by.fb.timestamp, 16), t1 = parseInt(by.tb.timestamp, 16);
  const endDay = bjDay(t1 * 1000);
  const dayOf = await resolveLogDays(rawLogs, from, to, t0, t1, scanDl);
  if (!dayOf) return; // 跨午夜块时间未读全：不推进游标，下一轮重试
  const skip = { [MATCHER]: 1, [SRC]: 1, [CNH_SWEEPER_V1]: 1, [CNH_SWEEPER_V2]: 1, "0xf1a871f4f732fb2217cda4e4224d2b2d3b4aa6c2": 1, "0xf09b0cd8bd6ed6fa528284f53fc8e9df753b62de": 1, "0xd491da8126ad894e21060148bc97cea4ebf11ca1": 1 };
  const escrow = {}; ADDRESSES.forEach((x) => { if (x.c === "anubis" && x.e === "escrow") escrow[String(x.a).toLowerCase()] = 1; });
  const logs = [...by[0].map((l) => ({ l, tok: "dai" })), ...by[1].map((l) => ({ l, tok: "ail" }))].map((x) => ({ ...x, bn: parseInt(x.l.blockNumber, 16), f: "0x" + x.l.topics[1].slice(26).toLowerCase(), v: num(x.l.data, 18), day: dayOf(x.l) })).filter((x) => !skip[x.f]);
  // 批量识别 CNH 合规出金客户转入主钱包的通道本金（绝不计入「实际到账」收入；D1/KV 查询不完整时 fail-closed 中止推进游标）
  const cnhInRes = logs.length
    ? await lookupCnhAnubisTxs(db, kv, logs.map((x) => x.l.transactionHash)).catch(() => ({ matched: new Set(), complete: false }))
    : { matched: new Set(), complete: true };
  if (logs.length && !cnhInRes.complete) return;
  const cnhInSet = cnhInRes.matched || new Set();
  // 来自托管合约的钱分两种：别人成交付的手续费（交易由别人发起）= 收入；自己撤单 / 到期退回的本金（交易由谷歌社交账号钱包自己发起）= 不算
  const hs = [...new Set(logs.filter((x) => escrow[x.f]).map((x) => x.l.transactionHash))];
  const own = {};
  const txDl = Math.min(Date.now() + 5000, globalDl || (Date.now() + 5000));
  for (let i = 0; i < hs.length; i += 50) {
    const chunk = hs.slice(i, i + 50);
    const txOk = (g) => chunk.every((h, j) => g[j] && lc(g[j].hash) === lc(h) && IS_ADDR(g[j].from));
    const tx = await batchAnubis(chunk.map((h, j) => ({ jsonrpc: "2.0", id: j, method: "eth_getTransactionByHash", params: [h] })), { timeoutMs: 2500, deadline: txDl, check: txOk });
    if (!txOk(tx)) return; // 交易哈希或发起方地址未核全，不推进游标
    chunk.forEach((h, j) => { if (lc(tx[j].from) === SRC) own[h] = 1; });
  }
  const byDay = {};
  logs.forEach((x) => { (byDay[x.day] || (byDay[x.day] = [])).push(x); });
  const dayKeys = Object.keys(byDay).sort();
  // 落盘前严格校验游标未被任何并发进程改动（防止重叠区间重复累计）
  const curScan = await kv.get("ptn:scan", "json");
  const curB = curScan ? Number(curScan.b || 0) : null;
  if (curB !== origB) return;
  for (const day of dayKeys) {
    const key = "ptn:in:" + day, cur = (await kv.get(key, "json")) || { dai: 0, ail: 0, n: 0 };
    cur.back = cur.back || 0; cur.backAil = cur.backAil || 0; cur.cnhInDai = cur.cnhInDai != null ? cur.cnhInDai : (cur.cnhIn || 0); cur.cnhInAil = cur.cnhInAil || 0; // 自己撤单退回本金 + CNH 客户过账本金按币种拆分均不计入实际到账收入
    const prevHb = Number(cur.hb || 0);
    const seenSet = new Set(Array.isArray(cur.seen) ? cur.seen : []);
    const extTx = Array.isArray(cur.extTx) ? cur.extTx.slice(-800) : [];
    const dayMaxBn = byDay[day].reduce((m, x) => Math.max(m, x.bn), prevHb);
    const targetHb = day === endDay ? Math.max(to, dayMaxBn) : dayMaxBn;
    let added = false;
    byDay[day].forEach((x) => {
      if (x.bn <= prevHb) return; // 幂等水位：已写入块绝不重复累计（防日键已写而游标未写、或并发重叠重扫）
      const logKey = lc(x.l.transactionHash) + ":" + String(x.l.logIndex || "");
      if (seenSet.has(logKey)) return;
      seenSet.add(logKey);
      added = true;
      if (own[x.l.transactionHash]) { if (x.tok === "dai") cur.back += x.v; else cur.backAil += x.v; return; }
      if (cnhInSet.has(lc(x.l.transactionHash))) { if (x.tok === "dai") cur.cnhInDai += x.v; else cur.cnhInAil += x.v; return; }
      if (x.tok === "dai") cur.dai += x.v; else cur.ail += x.v;
      cur.n++;
      if (!escrow[x.f]) extTx.push([lc(x.l.transactionHash), x.tok, x.v]);
    });
    if (added || targetHb > prevHb) {
      cur.dai = r2(cur.dai); cur.ail = Math.round(cur.ail * 1e4) / 1e4; cur.back = r2(cur.back); cur.backAil = Math.round(cur.backAil * 1e4) / 1e4;
      cur.cnhInDai = r2(cur.cnhInDai); cur.cnhInAil = Math.round(cur.cnhInAil * 1e4) / 1e4; cur.cnhIn = cur.cnhInDai;
      cur.hb = Math.max(prevHb, targetHb);
      cur.seen = [...seenSet].slice(-200);
      cur.extTx = extTx.slice(-800);
      await kv.put(key, JSON.stringify(cur), { expirationTtl: 40 * 86400 });
    }
  }
  await kv.put("ptn:scan", JSON.stringify({ b: to, at: Date.now() }));
}

// 🏆 奖池需转多少钱（站长 2026-11-15：「后台面板加一个奖池需转多少钱，让我复制地址」）
// 机器人 2026-11-15 02:35（北京，区块 19146012）起不再从谷歌社交账号钱包自动转奖池，改由站长手动转。
//   应转 = 机器人账本里的 not_moved_dai / not_moved_ail：这之后按规则（DAI、AiLGNS 付的域名费 × 70%，LGNS 付的不算）本该进奖池、但留在了收款钱包的钱
//   已转 = 这之后从收款钱包（谷歌社交账号钱包）链上真转进奖池钱包的 DAI / AiLGNS；其它自家钱包转来的单列不抵扣
//   还需转 = 应转 − 已转，AiLGNS 按现价折成 DAI；只算每日预言家奖池，极速资金池不在这里
// 已转的扫描进度存 ptn:need；每次最多 12 段（每段 4900 块），没扫完的标 lag
const NEED_FROM = 19146012, NEED_BOT = "https://raw.githubusercontent.com/yaoyederener/monita/main/data/oracle_prize.json";
async function poolNeed(kv, latest, price, globalDl) {
  const st = (await kv.get("ptn:need", "json")) || { b: NEED_FROM - 1, dai: 0, ail: 0, ins: [] };
  const needDl = Math.min(Date.now() + 7500, globalDl || (Date.now() + 7500));
  if (latest && latest > st.b && needDl - Date.now() >= 1500) {
    const me = "0x" + pad(POOL), calls = [], segs = [];
    for (let i = 0, from = st.b + 1; i < 12 && from <= latest; i++) {
      const to = Math.min(latest, from + 4900), rg = { fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16) };
      calls.push({ jsonrpc: "2.0", id: 2 * i, method: "eth_getLogs", params: [{ ...rg, address: DAI, topics: [T, null, me] }] }, { jsonrpc: "2.0", id: 2 * i + 1, method: "eth_getLogs", params: [{ ...rg, address: AIL, topics: [T, null, me] }] });
      segs.push(to); from = to + 1;
    }
    // 同批次校验日志节点最新高度 >= 扫描段终点（单节点限时 3s 给备节点留足切换预算）
    calls.push({ jsonrpc: "2.0", id: "head", method: "eth_blockNumber", params: [] });
    const by = await batchAnubis(calls, { logs: true, timeoutMs: 3000, deadline: needDl, check: (x) => Array.isArray(x[0]) && Array.isArray(x[1]) && IS_HEX(x.head) && parseInt(x.head, 16) >= segs[0] }), team = {};
    const nodeHead = IS_HEX(by.head) ? parseInt(by.head, 16) : 0;
    ADDRESSES.forEach((x) => { if (x.k === "wallet" && x.c === "anubis") team[String(x.a).toLowerCase()] = x.n; });
    delete team[POOL];
    const b0 = st.b; let hit = false;
    for (let i = 0; i < segs.length; i++) {
      const d = by[2 * i], a = by[2 * i + 1];
      if (!Array.isArray(d) || !Array.isArray(a) || nodeHead < segs[i]) break; // RPC 没回或节点未同步到该段终点：停在这，绝不漏记
      for (const [logs, tok] of [[d, "dai"], [a, "ail"]]) for (const l of logs) {
        const f = "0x" + l.topics[1].slice(26), v = num(l.data, 18);
        if (!team[f] || !(v > 0)) continue;
        const mine = f === SRC;
        if (mine) st[tok] += v; else st["o" + tok] = (st["o" + tok] || 0) + v;
        hit = true;
        st.ins.push({ b: parseInt(l.blockNumber, 16), f, n: team[f], mine, tok, v: Math.round(v * 1e6) / 1e6, tx: l.transactionHash });
      }
      st.b = segs[i];
    }
    st.ins = st.ins.slice(-20);
    if (hit || st.b - b0 > 1500 || latest - st.b > 100) {
      const curNeed = await kv.get("ptn:need", "json").catch(() => null);
      if (!curNeed || (curNeed.b || 0) < st.b) await kv.put("ptn:need", JSON.stringify(st));
    }
  }
  const botRem = globalDl ? (globalDl - Date.now()) : 4000;
  const bot = botRem >= 1200 ? await fetch(NEED_BOT, { headers: { "user-agent": "ailgns-partner" }, signal: AbortSignal.timeout(Math.min(3500, botRem)) }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
  const big = (v) => { try { return Number(BigInt(v || "0")) / 1e18; } catch (e) { return 0; } };
  const out = { a: POOL, inDai: r2(st.dai), inAil: Math.round(st.ail * 1e6) / 1e6, othDai: r2(st.odai || 0), othAil: Math.round((st.oail || 0) * 1e6) / 1e6, ins: st.ins.slice(-6).reverse(), lag: latest ? Math.max(0, latest - st.b) : null, price, bot: !!bot };
  if (!bot) return out; // 机器人账本读不到：只给已转和地址，不给「还需转」（宁可不显示也不给错数）
  out.dueDai = r2(big(bot.not_moved_dai)); out.dueAil = Math.round(big(bot.not_moved_ail) * 1e6) / 1e6; out.botBlock = bot.scanned_to || 0;
  const diff = out.dueDai + out.dueAil * price - st.dai - st.ail * price;
  out.left = r2(Math.max(0, diff)); out.over = r2(Math.max(0, -diff));
  return out;
}
async function tickets(kv) {
  const ids = ((await kv.get("tk:list", "json")) || []).slice(-150); // 三天的量（今天 / 昨天 / 前天对比要用）
  const ts = (await Promise.all(ids.map((id) => kv.get("tk:" + id, "json")))).filter((t) => t && !t.vip && !reviewerOf(t.a)); // 🔒 私密工单（产品优化员的）不进合伙人面板
  const now = Date.now(), day0 = new Date(bjDay() + "T00:00:00+08:00").getTime();
  const open = ts.filter((t) => t.st !== "done" && t.st !== "skip" && !t.note);
  const oldest = open.reduce((m, t) => Math.max(m, now - t.t), 0);
  const replied = ts.filter((t) => t.up && t.t);
  const avg = replied.length ? replied.reduce((s, t) => s + (t.up - t.t), 0) / replied.length : 0;
  return { today: ts.filter((t) => t.t >= day0).length, yest: ts.filter((t) => t.t >= day0 - 86400e3 && t.t < day0).length, yest2: ts.filter((t) => t.t >= day0 - 2 * 86400e3 && t.t < day0 - 86400e3).length, open: open.length, oldestH: Math.round(oldest / 36e5 * 10) / 10, avgH: Math.round(avg / 36e5 * 10) / 10,
    latest: ts.slice(-5).reverse().map((t) => ({ t: t.t, st: t.st, txt: String(t.txt || "").slice(0, 60), done: !!t.note })) };
}

// 风险 + 建议：level red / yellow / green，按严重程度排好，就是处理优先级
function advise(x) {
  const out = [], add = (level, who, title, why, todo) => out.push({ level, who, title, why, todo });
  const d0 = x.rows[0] || {}, d1 = x.rows[1] || {}, w7 = x.rows.slice(1, 8);
  const avg = (k) => (w7.length ? w7.reduce((s, r) => s + (r[k] || 0), 0) / w7.length : 0);
  const hour = (Date.now() + 8 * 3600e3) / 36e5 % 24;
  // 🌡️ 流量 vs 容量
  if (x.traffic && x.CAP) {
    const t = x.traffic, c = x.CAP;
    if (t.now >= c.conc) add("red", "站长", "同时在线 " + t.now + "，到容量线了", "这 5 分钟打开了 " + t.now + " 次，当前架构（公共节点直连）大约 " + c.conc + " 人同时在线就会开始「读取中…」", "马上做扩容第一档：读链全部走边缘缓存接口、Workers 升付费；今晚先把客服机器人限流");
    else if (t.now >= c.conc * 0.5 || t.peak >= c.conc * 0.7) add("yellow", "站长", "流量接近容量线（现在 " + t.now + "，今天峰值 " + t.peak + "，容量约 " + c.conc + "）", "再涨一倍就会卡。扩容第一档要一两天，别等到红灯", "安排扩容第一档（读链走接口缓存 + Workers 付费 + 接口限流）");
    if (t.today >= c.daily * 0.6) add(t.today >= c.daily ? "red" : "yellow", "站长", "今天访问 " + t.today + " 次，接近每日额度", "Workers 免费额度每天 10 万次请求，一次访问要好几次请求，" + c.daily + " 次访问左右就到顶，到顶全站接口 503", "Cloudflare → Workers & Pages → Plans 升到 Paid（每月 5 美金起按量）");
  }
  // 🔴 钱和机器（仅在对应链上余额有效读到时触发低余额红黄灯，避免节点瞬时抖动误报 0 余额）
  if (x.bal.keeperOk && x.bal.keeper.dai < GAS_MIN) add("red", "站长", "触发钱包快没 Gas", "触发钱包只剩 " + x.bal.keeper.dai + " DAI，低于 " + GAS_MIN + " 时退款、发奖、撮合全部停", "给 0x89dd…4e27 转 30 DAI（Anubis 链）");
  if (x.keeperAgeMin == null) add("yellow", "站长", "机器人心跳未知", "还没收到发奖程序的心跳记录（刚上线的新功能，等 10 分钟）", "10 分钟后再看；还是没有就查 GitHub Actions");
  else if (x.keeperAgeMin > 30) add("red", "站长", "机器人停了", "发奖程序已 " + x.keeperAgeMin + " 分钟没运行（正常每 5 分钟一次）", "打开 GitHub → monita → Actions 看最近一次运行为什么失败");
  if (x.bal.bbOk && x.bal.bb.dai >= 50) add("yellow", "自动", "域名费还没退回谷歌社交账号钱包", "中转地址里压着 " + x.bal.bb.dai + " DAI，正常每轮自动退", "等下一轮（5 分钟）；超过 1 小时没动就是机器人出问题");
  if (x.bal.regbotOk && x.bal.regbot && x.bal.regbot.gas < 0.05) add(x.bal.regbot.gas < 0.01 ? "red" : "yellow", "站长", "代注册机器人钱包 Gas 快没了（剩 " + x.bal.regbot.gas + "）", "客户点「交给机器人代点」后，是这个钱包替他们发注册交易；没 Gas 委托就一直挂着", "给 0x2142…f2d1 转 0.5 个 Anubis Gas 币即可，一年够用");
  if (x.bal.allowOk && x.bal.allow && x.bal.allow.dai < 1000) add(x.bal.allow.dai < 200 ? "red" : "yellow", "站长", "奖池周转额度快用完（剩 " + x.bal.allow.dai + " DAI）", "机器人靠这笔额度把域名 70% 转进奖池、做撮合周转，用完就转不动，会一直欠着", "用谷歌社交账号钱包打开 #/otc/split → 「奖池周转授权」→ 点「设为 100,000 DAI」，一次管几年");
  (x.addrs || []).forEach((d) => {
    if (d.st === "✅" || ["0x89dd06754bb239b6c4c92bc47c8fa72889084e27", "0x21425f852a1e0fb798fb9ebeb288def27bc0f2d1", "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3"].indexOf(d.a) >= 0) return;
    // 站长 2026-11-15：「地址余额读不到」的提醒取消（Polygon 公共节点偶尔不回，一轮后自己就好，天天开工单太吵）。面板地址表里那一行照旧标「读不到」。
    if (!d.ok) return;
    if (d.e === "gas") add("red", "站长", d.n + " Gas 快没了", d.st.replace("⚠️ ", ""), "往 " + d.a.slice(0, 6) + "… 转一点 Gas 币");
    else if (d.e === "zero") add(d.value >= 500 ? "red" : "yellow", "站长", d.n + "里压着钱", "这个地址正常应该 ≈ 0，现在约 " + Math.round(d.value) + " DAI（DAI " + (d.tok.DAI || 0) + " + AiLGNS " + (d.tok.AiLGNS || 0) + "）", "看「所有部署地址」表 → 点地址进账本查最近几笔；是机器人没退就看 keeper 日志");
  });
  if (x.bal.srcGasOk && x.bal.src.gas < 1) add("yellow", "站长", "谷歌社交账号钱包 Gas 不足", "谷歌社交账号钱包 Anubis Gas 只剩 " + x.bal.src.gas + "，撤销授权、转账都要 Gas", "往 0xedb9 转 2 DAI 当 Gas");
  // 🟠 客户
  if (x.tk.open > 0 && x.tk.oldestH >= 2) add("red", "客服", x.tk.open + " 张工单没人回", "最久的已经等了 " + x.tk.oldestH + " 小时，客户等得越久越容易去群里骂", "打开工单后台，先回最久的那张");
  else if (x.tk.open > 0) add("yellow", "客服", x.tk.open + " 张新工单待回复", "都在 2 小时内，还来得及", "今天内回完");
  if (x.tk.today >= 5) add("yellow", "站长", "今天工单偏多（" + x.tk.today + " 张）", "一天超过 5 张通常是同一个问题反复出现", "看工单后台的分诊主题，同一主题的做成公告或改页面");
  // 🟡 生意
  if (d1.fillDai && avg("fillDai") && d1.fillDai < avg("fillDai") * 0.6) add("yellow", "合伙人", "昨天成交额掉了", "昨天 " + Math.round(d1.fillDai) + " DAI，只有前 7 天平均（" + Math.round(avg("fillDai")) + "）的 " + Math.round(d1.fillDai / avg("fillDai") * 100) + "%", "看盘口价差和挂单量：挂单少就是流动性问题，该推进做市商；挂单多价差大就是买卖双方价格没谈拢，不用管");
  if (hour >= 14 && d0.fillDai != null && avg("fillDai") && d0.fillDai < avg("fillDai") * 0.3) add("yellow", "合伙人", "今天成交冷清", "到下午 2 点只成交 " + Math.round(d0.fillDai) + " DAI，前 7 天全天平均 " + Math.round(avg("fillDai")), "先别推广，看看是不是价差太大没人成交");
  if (x.spread != null && x.spread > 3) add("yellow", "合伙人", "盘口价差太大（" + x.spread + "%）", "买一卖一差 " + x.spread + "%，客户一看就不想下单", "这就是做市商要解决的事：在买一卖一中间挂单，价差压到 1% 以内");
  if (hour >= 12 && !d0.nmN) add("green", "观察", "今天域名还没开张", "域名是奖池的来源，一天 0 个说明预言家吸引力在下降", "看预言家参与人数；掉了就该想新玩法，不是去推广");
  if (d1.v && avg("v") && d1.v < avg("v") * 0.6) add("yellow", "合伙人", "昨天访客少了", "昨天 " + d1.v + " 次访问，前 7 天平均 " + Math.round(avg("v")), "先确认网址能不能打开（备用网址都试一遍），再看是不是没新内容");
  // 🟢 钱（x.split.totalOk 同时要求链上余额与 CNH 在途本金核验全部通过；未核全时 fail-closed 抑制全部冷钱包催转与分红提醒）
  const cnhParts = [];
  if (x.split.cnhPendingDai > 0) cnhParts.push(Math.round(x.split.cnhPendingDai) + " DAI");
  if (x.split.cnhPendingAil > 0) cnhParts.push(Number(x.split.cnhPendingAil).toFixed(4) + " AiLGNS");
  const cnhResNote = cnhParts.length ? "（已自动扣除待归集 CNH 客户本金 " + cnhParts.join(" + ") + "，转冷钱包时切勿动用该部分客户本金）" : "";
  if (x.split.cnhPendingOk === false) {
    add("yellow", "站长", "待归集 CNH 客户本金核验暂未完成，暂勿将主钱包 DAI/AiLGNS 转冷钱包", "D1 或 Anubis 节点刚出现瞬时波动，暂时无法确认主钱包内待归集 CNH 客户本金" + cnhResNote, "等待下一轮刷新恢复核验后再操作转冷钱包或安排分红（客户出金归集不受影响）");
  } else if (x.split.totalOk) {
    if (x.split.total >= 10000) {
      add("yellow", "站长", "收款钱包超过 1 万了，该转走（谷歌社交账号钱包可分配约 " + Math.round(x.split.total) + " DAI）", "站长 2026-12-07 定：谷歌社交账号钱包到约 1 万美金再提醒（以前是每天清、500 就提醒，作废）。转到冷钱包，只留 2–3 DAI 付 Gas" + cnhResNote, "用谷歌钱包把可分配余额转到冷钱包；不影响退款、奖池和撮合" + (cnhParts.length ? "（保留待归集 CNH 客户本金 " + cnhParts.join(" + ") + "）" : ""));
    }
    if (x.split.total >= 1000) add("green", "合伙人", "待分配余额已到 " + Math.round(x.split.total) + " DAI", "当前收款钱包待分配余额约 " + Math.round(x.split.total) + " DAI" + cnhResNote + "（具体分配由站长经中转地址私密发放，不展示个人比例与金额）", "商量好就分，分之前先把奖池负债核一遍");
  }
  if (x.bal.poolOk && x.pool.value < 500) add("yellow", "合伙人", "奖池偏小（约 " + Math.round(x.pool.value) + " DAI）", "奖池小了预言家就没人玩，域名也跟着卖不动", "域名收入的 70% 在自动补；想快可以从待分配里拨一笔");
  if (x.flFwdLag == null) add("yellow", "开发", "链上营收明细扫描暂未就绪", "本轮 ptn:fl4 流水扫描未返回有效状态（节点超时或数据库锁暂不可用），当日净营收明细可能未更新", "稍后点面板「实时刷新」或核查 Anubis 日志节点与 D1 状态");
  else if (x.flFwdLag >= 6000) add("yellow", "开发", "链上营收明细扫描滞后（落后 " + Math.round(x.flFwdLag / 60) + " 分钟）", "ptn:fl4 前向流水扫描当前落后约 " + x.flFwdLag + " 块，当日净营收分类尚未追平最新区块", "点面板「实时刷新」或核查 Anubis 日志节点耗时");
  if (!out.length) add("green", "全站", "一切正常", "机器人在跑、工单回完了、生意和前 7 天持平", "什么都不用做");
  const rank = { red: 0, yellow: 1, green: 2 };
  out.sort((a, b) => rank[a.level] - rank[b.level]);
  return out;
}

// 红 / 黄灯自动开成系统工单（站长 2026-11-07：风险提醒要进工单后台，股东也看得到）。同一条 24 小时内只开一次；关于工单本身的、几分钟就会自己消失的不开
async function ticketRisks(kv, risks) {
  const skip = /工单|心跳未知|域名费还没退回/;
  for (const r of risks) {
    if (r.level === "green" || skip.test(r.title)) continue;
    const key = "ptn:tk:" + r.title.replace(/[\d,.，]+/g, "#").slice(0, 60);
    if (await kv.get(key)) continue;
    await kv.put(key, "1", { expirationTtl: r.level === "red" ? 6 * 3600 : 24 * 3600 });
    const id = Number((await kv.get("tk:seq")) || "0") + 1;
    await kv.put("tk:seq", String(id));
    const txt = (r.level === "red" ? "🔴 " : "🟡 ") + r.title + "\n\n" + r.why + "\n\n👉 " + r.todo + "\n\n（合伙人面板自动提醒 · 负责人：" + r.who + "）";
    const t = { id, a: "system", txt, n: 0, t: Date.now(), st: "new", note: "", tri: { ok: true, lv: r.level === "red" ? 0 : 1, cat: "运营", topic: r.title.slice(0, 20), why: "面板自动", dup: 0, ai: false } };
    await kv.put("tk:" + id, JSON.stringify(t), { expirationTtl: 180 * 86400 });
    await kv.put("tk:list", JSON.stringify(((await kv.get("tk:list", "json")) || []).concat(id).slice(-1000)));
  }
}

// 💼 运营分配（站长 2026-11-08 定）：谷歌社交账号钱包的钱按这个比例分到四个地址
export const ALLOC = [
  { n: "运营费用", p: 55, a: "0xd53a00bb90bb606f10d888419a14eca779f17285" },
  { n: "管理费用", p: 5, a: "0x5daf3a821b562cc4131e37ac501e6b79a8dfc4c1", old: ["0x57b515c5cc7fe248b5ab32b6ef461a914020723f"] }, // 站长 2026-11-12 换地址；old = 换之前的地址，已经转过去的照样算进这一栏的累计
  { n: "管理费用", p: 10, a: "0xe8782615e32557f257dd88d70b1eb0d7f47b91c3" },
  { n: "技术费用", p: 30, a: "0xae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab" },
];
// 运营分配统计：出款钱包实际转到每个地址的 DAI / AiLGNS（Anubis 链，区块浏览器读）；最近 10 笔转账记录带交易哈希
// 站长 2026-11-09 定：只分 AiLGNS；流程 = 谷歌社交账号钱包 → 运营中转地址 0x7018 → 从中转地址转给各收款钱包。统计只认从中转地址转出的 AiLGNS
// 站长 2026-12-18 定：人员增加后保护各方隐私，分账通知仅发「已分配」不含任何比例与金额，且合伙人只读视角服务端彻底脱敏
export const TRANSIT = "0x701876eb1b6cea82774f7041e092f7740624af81";
const LEGACY_SPLIT_ADDR = "0x5505d382bf5d705c5d3ec0cbfc17a3dde394b322";
const AIL_DEC = 18n; // AiLGNS 精度（18 位，与 lib/addresses.js TOKENS.anubis 一致）
const AIL_UNIT_SCALE = 10n ** (AIL_DEC - 6n); // 保留 6 位内部精度再四舍五入到 4 位展示
export function weiToAil4(wei) {
  const w = typeof wei === "bigint" ? wei : BigInt(wei || 0);
  if (w <= 0n) return 0;
  return Math.round(Number(w / AIL_UNIT_SCALE) / 100) / 1e4;
}
const KNOWN_ALLOC_EOA = new Set(ALLOC.map((x) => lc(x.a)));
export const PARTNER_PRIVATE_ADDRS = new Set(
  [TRANSIT, LEGACY_SPLIT_ADDR]
    .concat(ALLOC.flatMap((x) => [x.a].concat(x.old || [])))
    .concat(ADDRESSES.filter((d) => d && /合伙人|分账/.test(String(d.n || ""))).map((d) => d.a))
    .map(lc)
    .filter(IS_ADDR)
);
export function isPartnerPrivateEntry(d) {
  if (!d) return false;
  if (PARTNER_PRIVATE_ADDRS.has(lc(d.a))) return true;
  return /合伙人|分账/.test(String(d.n || ""));
}
// 排除系统自身钱包、协议合约与第三方合约，确保动态扫描中转地址转出时绝不误向合约/池子/主钱包发站内信
const THIRD_PARTY_LIST = Array.isArray(THIRD_PARTY)
  ? THIRD_PARTY.map((x) => (typeof x === "string" ? x : (x && typeof x.a === "string" ? x.a : ""))).filter(IS_ADDR)
  : [];
const NOTIFY_SYSTEM_EXCLUDE = new Set(
  [TRANSIT, SRC, LEGACY_SPLIT_ADDR].concat(THIRD_PARTY_LIST.map(lc)).concat(
    ADDRESSES
      .filter((d) => d && (d.k === "contract" || (!PARTNER_PRIVATE_ADDRS.has(lc(d.a)) && !/合伙人/.test(String(d.n || "")))))
      .map((d) => lc(d.a))
  )
);
const IS_TX_HASH = (x) => typeof x === "string" && /^0x[0-9a-f]{64}$/.test(x);
const IS_BYTECODE = (x) => typeof x === "string" && /^0x[0-9a-fA-F]*$/.test(x);
const IS_EOA_CODE = (code) => {
  if (!IS_BYTECODE(code)) return false;
  const s = code.toLowerCase();
  return s === "0x" || s === "0x0" || /^0xef0100[0-9a-f]{40}$/.test(s);
};
const parseNumOrHex = (v) => {
  const s = String(v == null ? "" : v).trim();
  if (!s) return NaN;
  if (/^0x[0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
  if (/^\d+$/.test(s)) return Number(s);
  return NaN;
};
// 扫描中转地址 TRANSIT 在 thresholdMs 之后转出的所有新 AiLGNS 个人钱包收款记录：
// 直接按 ERC-20 Transfer 日志 topic1=pad(TRANSIT) 精确过滤转出方向，彻底免疫外部任意粉尘转入污染，
// 且自带链上原生 blockNumber + logIndex（txHash:logIndex 全局唯一防重，支持单笔批量转账多收款人）。
export async function transitOutgoingSince(opts) {
  const o = opts || {};
  const thresholdMs = Math.max(0, Number(o.thresholdMs) || 0);
  const seenKeys = o.seenKeys instanceof Set ? o.seenKeys : (o.seenHashes instanceof Set ? o.seenHashes : new Set());
  const dl = o.deadline || (Date.now() + 14000);
  const topic1 = "0x" + pad(TRANSIT);

  // 1) 根据 thresholdMs 定位起始块高（回退 5 个块留足同秒边界安全余量，后续按精确 txMs > thresholdMs 过滤）
  let startBlock = 0;
  if (thresholdMs > 0) {
    const rem0 = dl - Date.now();
    if (rem0 < 1200) throw new Error("链上查询超时，请稍后重试");
    const tsSec = Math.floor(thresholdMs / 1000);
    const br = await fetch(
      "https://browser.anubispace.org/api?module=block&action=getblocknobytime&timestamp=" + tsSec + "&closest=before",
      { signal: AbortSignal.timeout(Math.min(5000, rem0)) }
    );
    if (!br.ok) throw new Error("起始区块高度查询异常（HTTP " + br.status + "）");
    const bj = await br.json();
    const rawBn = bj && bj.result && (typeof bj.result === "object" ? bj.result.blockNumber : bj.result);
    const parsedBn = parseNumOrHex(rawBn);
    if (String(bj && bj.status) === "1" && Number.isFinite(parsedBn) && parsedBn >= 0) {
      startBlock = Math.max(0, parsedBn - 5);
    } else if (/no block|before/i.test(String((bj && bj.message) || ""))) {
      startBlock = 0;
    } else {
      throw new Error("起始区块高度返回异常，请稍后重试");
    }
  }

  // 2) 按 topic0=Transfer + topic1=TRANSIT 仅拉取中转地址转出日志（外部转入零干扰）；若单窗满 1000 条则按块号推进续扫
  const MAX_ROUNDS = 5;
  const raw = [];
  let curFrom = startBlock;
  let truncated = false;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const rem = dl - Date.now();
    if (rem < 1200) throw new Error("链上日志查询超时，请稍后重试");
    const url = "https://browser.anubispace.org/api?module=logs&action=getLogs" +
      "&fromBlock=" + curFrom + "&toBlock=latest" +
      "&address=" + AIL + "&topic0=" + T + "&topic1=" + topic1 + "&topic0_1_opr=and";
    const r = await fetch(url, { signal: AbortSignal.timeout(Math.min(5500, rem)) });
    if (!r.ok) throw new Error("区块浏览器日志接口响应异常（HTTP " + r.status + "）");
    const j = await r.json();
    const okEmpty = String(j && j.status) === "0" && /no records? found|no logs? found/i.test(String((j && j.message) || ""));
    if (!okEmpty && (String(j && j.status) !== "1" || !Array.isArray(j.result))) {
      throw new Error("区块浏览器日志返回格式异常，请稍后重试");
    }
    const list = Array.isArray(j.result) ? j.result : [];
    raw.push(...list);
    if (list.length < 1000) break;
    const lastBn = parseNumOrHex(list[list.length - 1] && list[list.length - 1].blockNumber);
    if (!Number.isFinite(lastBn) || lastBn <= curFrom) {
      truncated = true;
      break;
    }
    if (round === MAX_ROUNDS - 1) {
      truncated = true;
      break;
    }
    curFrom = lastBn;
  }

  const byAddr = new Map();
  const extraAddrs = [];
  const seenInScan = new Set();
  for (const l of raw) {
    if (!l || !Array.isArray(l.topics) || l.topics.length < 3) continue;
    if (lc(l.topics[0]) !== T || lc(l.topics[1]) !== topic1) continue;
    const toTopic = lc(l.topics[2]);
    if (!/^0x[0-9a-f]{64}$/.test(toTopic)) continue;
    const to = "0x" + toTopic.slice(-40);
    if (!IS_ADDR(to) || NOTIFY_SYSTEM_EXCLUDE.has(to)) continue;
    const h = lc(l.transactionHash);
    if (!IS_TX_HASH(h)) continue;
    const logIdx = parseNumOrHex(l.logIndex);
    if (!Number.isFinite(logIdx) || logIdx < 0) continue;
    const txSec = parseNumOrHex(l.timeStamp);
    const txMs = txSec * 1000;
    if (!Number.isFinite(txMs) || txMs <= 0 || txMs <= thresholdMs) continue;
    const dataHex = String(l.data || "").trim();
    if (!IS_HEX(dataHex)) continue;
    const wei = BigInt(dataHex);
    if (wei <= 0n) continue;
    const eventKey = h + ":" + logIdx;
    // 同时兼容历史纯 txHash 与新版事件键（txHash:logIndex）
    if (seenKeys.has(eventKey) || seenKeys.has(h) || seenInScan.has(eventKey)) continue;
    seenInScan.add(eventKey);
    let rec = byAddr.get(to);
    if (!rec) {
      rec = { a: to, wei: 0n, txCount: 0, eventKeys: [], events: [], lastT: 0 };
      byAddr.set(to, rec);
      if (!KNOWN_ALLOC_EOA.has(to)) extraAddrs.push(to);
    }
    rec.wei += wei;
    rec.txCount++;
    rec.eventKeys.push(eventKey);
    rec.events.push({ k: eventKey, w: wei.toString(), t: txMs });
    if (txMs > rec.lastT) rec.lastT = txMs;
  }

  // 对新增的未知收款地址执行链上 eth_getCode 核验：仅允许普通 EOA / EIP-7702 个人钱包，剔除合约地址；校验失败 fail-closed
  let skippedContracts = 0;
  if (extraAddrs.length) {
    for (let i = 0; i < extraAddrs.length; i += 40) {
      const chunk = extraAddrs.slice(i, i + 40);
      const calls = chunk.map((a, idx) => ({ jsonrpc: "2.0", id: idx, method: "eth_getCode", params: [a, "latest"] }));
      const check = (by) => chunk.every((_, idx) => IS_BYTECODE(by[idx]));
      const got = await batchAnubis(calls, { timeoutMs: 3200, deadline: dl, check });
      if (!check(got)) throw new Error("新收款地址链上校验超时，请稍后重试");
      chunk.forEach((a, idx) => {
        if (!IS_EOA_CODE(got[idx])) {
          byAddr.delete(a);
          skippedContracts++;
        }
      });
    }
  }

  const recipients = [...byAddr.values()]
    .map((rec) => {
      rec.eventKeys.sort();
      return rec;
    })
    .sort((p, q) => q.lastT - p.lastT || p.a.localeCompare(q.a));
  const totalWei = recipients.reduce((acc, rec) => acc + rec.wei, 0n);
  const totalAil = weiToAil4(totalWei);
  const eventKeys = recipients.flatMap((rec) => rec.eventKeys);
  const maxTxT = recipients.reduce((m, rec) => Math.max(m, rec.lastT), 0);
  return { recipients, eventKeys, totalWei, totalAil, maxTxT, truncated, skippedContracts };
}
async function transitBal(globalDl) {
  const dl = Math.min(Date.now() + 5000, globalDl || (Date.now() + 5000));
  const by = await batchAnubis([{ jsonrpc: "2.0", id: 0, method: "eth_call", params: [{ to: AIL, data: "0x70a08231" + pad(TRANSIT) }, "latest"] }], { timeoutMs: 2200, deadline: dl, check: (x) => IS_HEX(x[0]) && x[0].length >= 66 });
  if (IS_HEX(by[0]) && by[0].length >= 66) {
    const raw = BigInt(by[0]);
    return { raw, ail: Math.round(Number(raw) / 1e14) / 1e4 };
  }
  const rem = dl - Date.now();
  if (rem < 1200) throw new Error("transit deadline");
  const r = await fetch("https://browser.anubispace.org/api?module=account&action=tokenbalance&contractaddress=" + AIL + "&address=" + TRANSIT, { signal: AbortSignal.timeout(Math.min(3500, rem)) });
  if (!r.ok) throw new Error("transit HTTP " + r.status);
  const j = await r.json();
  if (String(j && j.status) !== "1" || !/^\d+$/.test(String(j.result || ""))) throw new Error("transit bad payload");
  const raw = BigInt(j.result);
  return { raw, ail: Math.round(Number(raw) / 1e14) / 1e4 };
}
async function allocStats(price, globalDl) {
  return Promise.all(ALLOC.map(async (x) => {
    const o = { ail: 0, n: 0, last: 0, txs: [] };
    try {
      for (const adr of [x.a].concat(x.old || [])) {
        const rem = globalDl ? (globalDl - Date.now()) : 4000;
        if (rem < 1200) throw new Error("alloc deadline");
        const r = await fetch("https://browser.anubispace.org/api?module=account&action=tokentx&address=" + adr + "&page=1&offset=1000&sort=desc", { signal: AbortSignal.timeout(Math.min(3500, rem)) });
        if (!r.ok) throw new Error("alloc HTTP " + r.status);
        const j = await r.json();
        for (const t of j.result || []) {
          if (String(t.from).toLowerCase() !== TRANSIT || String(t.to).toLowerCase() !== adr || String(t.contractAddress).toLowerCase() !== AIL) continue;
          const v = Number(t.value) / 1e18;
          o.ail += v; o.n++; o.last = Math.max(o.last, Number(t.timeStamp) * 1000);
          o.txs.push({ t: Number(t.timeStamp) * 1000, v: Math.round(v * 1e4) / 1e4, h: t.hash });
        }
      }
      o.txs = o.txs.sort((p, q) => q.t - p.t).slice(0, 10);
    } catch (e) { o.err = 1; }
    o.ail = Math.round(o.ail * 1e4) / 1e4; o.value = r2(o.ail * price);
    return o;
  }));
}
// 💰 收入四栏里的「会员费」「其它」（站长 2026-11-12）：从 st:d 的 pays（转进谷歌社交账号钱包的每一笔）里分。
// 自家合约 / 钱包转来的不算（OTC、域名另有两栏）；会员费 = 会员页下过单并认到账的（memtx 有记录才算），按下单时锁定的美元数记；剩下外面钱包直接转来的 = 其它（游戏充值等）
const OWN = {}; ADDRESSES.forEach((x) => { OWN[String(x.a).toLowerCase()] = 1; });
export function outsidePays(d, skip) { return ((d && d.pays) || []).filter((p) => p && p.tx && !OWN[String(p.from).toLowerCase()] && !CNH_SWEEPERS.has(String(p.from).toLowerCase()) && !(skip && skip.has(String(p.tx).toLowerCase()))); }
// skip = 收入扫描（scanFlow）已经认出来的交易：手续费另算了、或者是自己挂单成交的货款 / 自己付给自己的手续费（不是收入）
// 站长 2026-12-05「是我的，剔掉」：站长自己转进来的本金不算收入。按交易号一笔一笔列（不按地址：同一个地址以后转来的可能是真收入），面板上单独写一行「不算收入」
const SRC_OWNER_TX = new Set(["0x868adb781e624208511cfce7650778e84747eb56eec3f3a77000bfc0ee730368"]); // 12-03 06:03 Polygon，0x77a8…caa2 转来 140,000 DAI
const SRC_REDO = { "2026-12-03": 1 }; // 这些天以前存的「其它」把本金算进去了：存着的那份没有 oN 就重算一次
async function srcOf(kv, day, skip, db) {
  const o = { mem: 0, memN: 0, memU: 0, memP: [], mDai: 0, mAil: 0, mLgns: 0, arcN: 0, arcU: 0, arcP: [], arcDai: 0, arcAil: 0, arcLgns: 0, cardN: 0, cardU: 0, cardP: [], cardDai: 0, cardAil: 0, cardLgns: 0, galeN: 0, galeU: 0, galeP: [], galeDai: 0, dai: 0, ail: 0, lgns: 0, n: 0, othU: 0, othP: [], oDai: 0, oAil: 0, oLgns: 0, oN: 0, cnhDai: 0, cnhAil: 0, cnhLgns: 0, cnhN: 0, cnhV: 0 };
  const addP = (arr, a) => { if (a && arr.indexOf(a) < 0 && arr.length < 400) arr.push(a); };
  const pays = outsidePays(await kv.get("st:d:" + day, "json"), skip);
  // 批量在 look<30 限额之外先行识别全部 CNH 客户本金转账（D1 强一致，支持日均 3000+ 笔绝不漏入「其它直转」）
  const anubisTxs = day >= CNH_REV_SINCE ? pays.filter((p) => p.chain === "anubis").map((p) => p.tx) : [];
  const cnhLookup = anubisTxs.length
    ? await lookupCnhAnubisTxs(db, kv, anubisTxs).catch(() => ({ matched: new Set(), complete: false }))
    : { matched: new Set(), complete: true };
  let look = 0;
  for (const p of pays) {
    const amt = Number(p.amt) || 0, tx = String(p.tx).toLowerCase(), from = lc(p.from);
    if (SRC_OWNER_TX.has(tx)) { if (p.sym === "DAI") o.oDai += amt; else if (p.sym === "AiLGNS") o.oAil += amt; else o.oLgns += amt; o.oN++; continue; } // 站长自己的本金
    if (p.chain === "anubis" && cnhLookup.matched.has(tx)) {
      if (p.sym === "DAI") o.cnhDai += amt; else if (p.sym === "AiLGNS") o.cnhAil += amt; else o.cnhLgns += amt;
      o.cnhN++;
      continue; // CNH 合规出金客户通道本金，不算收入（仅将已完结单 1.7% 平台服务费记入 rev.cnh）
    }
    if (look < 30) {
      look++;
      // 2026-12-28 起会员也能用 Anubis 的 DAI 付：订单金额一定是 20 / 980 / 1000 再加不到 0.01 的识别零头，只有长这样的才去查是不是会员费，省得每笔 DAI 都读一次
      if (!(p.chain === "anubis" && p.sym === "DAI") || [20, 980, 1000].some((q) => amt > q && amt < q + 0.0101)) {
        const owner = await kv.get("memtx:" + tx);
        if (owner) {
          const rec = ((await kv.get("mem:" + owner, "json")) || []).find((x) => x && x.tx === tx);
          o.mem += (rec && rec.usd) || (p.sym === "DAI" ? amt : 20); o.memN++; addP(o.memP, lc(owner) || from);
          if (p.sym === "DAI") o.mDai += amt; else if (p.sym === "AiLGNS") o.mAil += amt; else o.mLgns += amt;
          continue;
        }
      }
      if (p.chain === "anubis") {
        const [arcHit, cardHit, galeHit] = await Promise.all([kv.get("arc:tx:" + tx, "json"), kv.get("rev:card:tx:" + tx, "json"), kv.get("rev:gale:tx:" + tx, "json")]);
        if (arcHit) {
          o.arcN++; addP(o.arcP, from);
          if (p.sym === "DAI") o.arcDai += amt; else if (p.sym === "AiLGNS") o.arcAil += amt; else o.arcLgns += amt;
          continue;
        }
        if (cardHit) {
          o.cardN++; addP(o.cardP, from);
          if (p.sym === "DAI") o.cardDai += amt; else if (p.sym === "AiLGNS") o.cardAil += amt; else o.cardLgns += amt;
          continue;
        }
        if (galeHit) {
          o.galeN++; addP(o.galeP, from);
          o.galeDai += amt;
          continue;
        }
      }
    }
    if (p.sym === "DAI") o.dai += amt; else if (p.sym === "AiLGNS") o.ail += amt; else o.lgns += amt;
    o.n++; addP(o.othP, from);
  }
  o.memU = o.memP.length; o.arcU = o.arcP.length; o.cardU = o.cardP.length; o.galeU = o.galeP.length; o.othU = o.othP.length;
  o.mDai = r2(o.mDai); o.mAil = Math.round(o.mAil * 1e4) / 1e4; o.mLgns = r2(o.mLgns);
  o.arcDai = r2(o.arcDai); o.arcAil = Math.round(o.arcAil * 1e4) / 1e4; o.arcLgns = r2(o.arcLgns);
  o.cardDai = r2(o.cardDai); o.cardAil = Math.round(o.cardAil * 1e4) / 1e4; o.cardLgns = r2(o.cardLgns);
  o.galeDai = r2(o.galeDai);
  o.mem = r2(o.mem); o.dai = r2(o.dai); o.ail = Math.round(o.ail * 1e4) / 1e4; o.lgns = r2(o.lgns);
  o.cnhDai = r2(o.cnhDai); o.cnhAil = Math.round(o.cnhAil * 1e4) / 1e4; o.cnhLgns = r2(o.cnhLgns);
  o.cnhV = cnhLookup.complete ? 2 : 0;
  if (!cnhLookup.complete) o.cnhIncomplete = 1;
  return o;
}

// 🧾 按天汇总各业务付费人数、笔数与金额（聚合/美股闪兑四链、乐园币、麻将/掼蛋房卡、秒到跨链、域名置顶、互助保障池、LP 拼车 541 平台 10%）
const REV_SINCE = "2026-12-05";
function parseMicroNonNeg(microStr, numVal) {
  if (microStr !== undefined && microStr !== null) {
    const s = String(microStr).trim();
    if (/^\d{1,15}$/.test(s)) return BigInt(s);
  }
  const n = Number(numVal);
  if (Number.isFinite(n) && n >= 0 && n <= 1e9) return BigInt(Math.round(n * 1e6));
  return 0n;
}
async function loadRevExtras(kv, rows, db) {
  const days = rows.map((r) => r.day);
  const trackDays = days.filter((d) => d >= REV_SINCE).slice(0, 30);
  const [aggList, arcList, cardList, galeList, pins, covIdx, lpmAccts, lpmSettles, cnhRes] = await Promise.all([
    Promise.all(trackDays.map((d) => kv.get("rev:agg:d:" + d, "json").catch(() => null))),
    Promise.all(trackDays.map((d) => kv.get("rev:arc:d:" + d, "json").catch(() => null))),
    Promise.all(trackDays.map((d) => kv.get("rev:card:d:" + d, "json").catch(() => null))),
    Promise.all(trackDays.map((d) => kv.get("rev:gale:d:" + d, "json").catch(() => null))),
    kv.get("nm:pins", "json").catch(() => []),
    kv.get("cover:idx", "json").catch(() => []),
    kv.get("lpmatch:accts", "json").catch(() => null),
    kv.get("lpmatch:settles", "json").catch(() => []),
    loadCnhDailyRevenue(db, kv, trackDays).catch(() => ({ byDay: {}, live: { inFlightN: 0, inFlightDai: 0, inFlightFeeUsd: 0 }, ok: false })),
  ]);
  const byDay = (list) => { const m = {}; trackDays.forEach((d, i) => { if (list[i]) m[d] = list[i]; }); return m; };
  const aggM = byDay(aggList), arcM = byDay(arcList), cardM = byDay(cardList), galeM = byDay(galeList);
  const cnhM = (cnhRes && cnhRes.byDay) || {};
  const cnhLive = (cnhRes && cnhRes.live) || { inFlightN: 0, inFlightDai: 0, inFlightFeeUsd: 0 };

  // 🤝 LP 拼车 541 分账平台 10% 净收入按北京结算日汇总（纯 BigInt 微单位累加，以 lpmatch:accts.platform.appliedSettles 为权威口径，按 unlockTx 与结算 ID 严格去重；专户 0x5b49…8389 已在 OWN 名单中，划回主钱包绝不重复计入）
  const lpmM = {};
  const seenLpm = new Set();
  const seenLpmIds = new Set();
  let lpmActiveSettles = 0;
  try {
    const settlesArr = Array.isArray(lpmSettles) ? lpmSettles : [];
    const settleByTx = {};
    settlesArr.forEach((s) => {
      if (!s || typeof s !== "object") return;
      const tx = lc(s.unlockTx);
      if (/^0x[0-9a-f]{64}$/.test(tx) && !settleByTx[tx]) settleByTx[tx] = s;
    });
    const addLpmRound = (key, rawAt, platM, recM, subM, sr, tx, resynced) => {
      const sid = sr && sr.id ? String(sr.id).trim() : "";
      if (seenLpm.has(key) || (sid && seenLpmIds.has(sid))) return;
      // 权威账本只要记录过该笔结息（即便被冲正归零），即标记已见，绝不回落被旧 settles 复活
      seenLpm.add(key);
      if (sid) seenLpmIds.add(sid);
      const tNum = Number(rawAt) || 0;
      if (!(tNum > 0) || !Number.isFinite(tNum)) return;
      const atMs = tNum > 1e12 ? tNum : tNum * 1000;
      if (!(atMs > 0) || atMs >= 4e12) return;
      if (platM <= 0n && recM <= 0n) return;
      lpmActiveSettles++;
      const d = bjDay(atMs);
      const cur = lpmM[d] || (lpmM[d] = { n: 0, entries: 0, platM: 0n, recM: 0n, rounds: [] });
      cur.n++;
      const entN = Math.max(0, Math.round(Number(sr && sr.entryCount) || 0));
      cur.entries += entN;
      cur.platM += platM;
      cur.recM += recM;
      const pools = (sr && Array.isArray(sr.slicePools) && sr.slicePools.length)
        ? sr.slicePools.map((p) => String(p || "").slice(0, 16)).filter(Boolean)
        : (sr && sr.poolId ? [String(sr.poolId).slice(0, 16)] : []);
      cur.rounds.push({
        id: String(sid || (tx ? tx.slice(0, 10) : key)).slice(0, 32),
        poolId: String((sr && sr.poolId) || "").slice(0, 16),
        pools,
        ail: Number(platM) / 1e6,
        recoupAil: Number(recM) / 1e6,
        subsidyAil: Number(subM) / 1e6,
        entries: entN,
        at: atMs,
        tx: /^0x[0-9a-f]{64}$/.test(tx) ? tx : "",
        resynced: !!resynced,
      });
    };
    const applied = lpmAccts && lpmAccts.platform && lpmAccts.platform.appliedSettles && typeof lpmAccts.platform.appliedSettles === "object"
      ? lpmAccts.platform.appliedSettles : null;
    if (applied) {
      Object.keys(applied).forEach((k) => {
        const v = applied[k];
        if (!v || typeof v !== "object") return;
        const tx = lc(k);
        if (!/^0x[0-9a-f]{64}$/.test(tx)) return;
        const sr = settleByTx[tx] || null;
        const platM = parseMicroNonNeg(v.platMicro, v.platTotal);
        const recM = parseMicroNonNeg(v.recoupMicro, v.recoupAil);
        const subM = parseMicroNonNeg(v.subsidyMicro, sr && sr.subsidyAil);
        // 优先取原始结息时间戳 sr.at，防止后续冲正改写历史归属日
        const rawAt = Number(sr && sr.at) || Number(v.at) || 0;
        addLpmRound(tx, rawAt, platM, recM, subM, sr, tx, !!(v.resyncedAt || (sr && sr.resynced)));
      });
    }
    settlesArr.forEach((s) => {
      if (!s || typeof s !== "object") return;
      const tx = lc(s.unlockTx);
      const sid = s.id ? String(s.id).trim() : "";
      const key = /^0x[0-9a-f]{64}$/.test(tx) ? tx : (sid ? "id:" + sid : "");
      if (!key || seenLpm.has(key) || (sid && seenLpmIds.has(sid))) return;
      const platM = parseMicroNonNeg(s.platMicro, s.platTotal);
      const recM = parseMicroNonNeg(s.recoupMicro, s.recoupAil);
      const subM = parseMicroNonNeg(s.subsidyMicro, s.subsidyAil);
      addLpmRound(key, s.at, platM, recM, subM, s, tx, !!s.resynced);
    });
    Object.keys(lpmM).forEach((d) => {
      const c = lpmM[d];
      c.rounds.sort((a, b) => (b.at || 0) - (a.at || 0));
      lpmM[d] = {
        n: c.n,
        entries: c.entries,
        ail: Number(c.platM) / 1e6,
        recoupAil: Number(c.recM) / 1e6,
        rounds: c.rounds.slice(0, 12),
      };
    });
  } catch (e) {
    Object.keys(lpmM).forEach((d) => { delete lpmM[d]; });
  }

  // 域名付费置顶按天汇总
  const pinM = {};
  (Array.isArray(pins) ? pins : []).forEach((p) => {
    if (!p || !p.at || !(p.amt > 0)) return;
    const d = bjDay(p.at), cur = pinM[d] || (pinM[d] = { n: 0, dai: 0, payers: [] });
    cur.n += Array.isArray(p.txs) ? p.txs.length : 1;
    cur.dai = r2(cur.dai + Number(p.amt || 0));
    const mk = lc(p.maker);
    if (mk && cur.payers.indexOf(mk) < 0) cur.payers.push(mk);
  });

  // 互助保障池按天汇总（保费进独立保障池 0xab90…4f1，其中 10% 为运营费；单列展示不混入主钱包净营收）
  const covM = {};
  const idxArr = Array.isArray(covIdx) ? covIdx.slice(0, 150) : [];
  if (idxArr.length) {
    const pols = await Promise.all(idxArr.map((a) => kv.get("cover:p:" + a, "json").catch(() => null)));
    pols.forEach((p) => {
      if (!p || !Array.isArray(p.pays)) return;
      const who = lc(p.a);
      p.pays.forEach((pay) => {
        if (!pay || !pay.t || !(pay.amt > 0)) return;
        const d = bjDay(pay.t), cur = covM[d] || (covM[d] = { n: 0, dai: 0, opsDai: 0, payers: [] });
        cur.n++;
        cur.dai = r2(cur.dai + Number(pay.amt || 0));
        cur.opsDai = r2(cur.dai * 0.1);
        if (who && cur.payers.indexOf(who) < 0) cur.payers.push(who);
      });
    });
  }

  // 补齐近 8 天 st:d:<day> 的去重吃单人数与域名付费人数（兼容老 adm:d3 缓存）
  const stdNeed = rows.slice(0, 8).filter((r) => r.takersN == null || r.nmPayersN == null);
  const stdMap = {};
  if (stdNeed.length) {
    const list = await Promise.all(stdNeed.map((r) => kv.get("st:d:" + r.day, "json").catch(() => null)));
    stdNeed.forEach((r, i) => { if (list[i]) stdMap[r.day] = list[i]; });
  }

  const packBox = (x) => !x ? null : ({ n: x.n || 0, u: Array.isArray(x.payers) ? x.payers.length : (x.u || 0), usd: r2(x.usd || x.dai || 0), dai: r2(x.dai || 0), usdt: r2(x.usdt || 0), ail: Math.round((x.ail || 0) * 1e4) / 1e4, lgns: r2(x.lgns || 0), cards: x.cards || 0, opsDai: r2(x.opsDai || 0), tok: x.tok || {} });

  rows.forEach((r) => {
    const d = r.day, std = stdMap[d];
    if (std) {
      if (r.takersN == null && Array.isArray(std.takers)) r.takersN = std.takers.length;
      if (r.nmPayersN == null && std.nm && Array.isArray(std.nm.payers)) r.nmPayersN = std.nm.payers.length;
      if (r.fastN == null && std.nm) { r.fastN = std.nm.fastN || 0; r.fastDai = r2(std.nm.fast || 0); r.fastPayersN = Array.isArray(std.nm.fastPayers) ? std.nm.fastPayers.length : 0; }
    }
    const ag = aggM[d], ar = arcM[d], ca = cardM[d], ga = galeM[d], pi = pinM[d], co = covM[d], lm = lpmM[d] || null, cn = cnhM[d] || null;
    const aggBy = {};
    if (ag && ag.by) Object.keys(ag.by).forEach((k) => { aggBy[k] = packBox(ag.by[k]); });
    const aggTxSet = new Set((ag && Array.isArray(ag.txs) ? ag.txs : []).map((t) => lc(t.tx)));
    // 计算当天跨功能总去重付费人数（合并 OTC/借贷/聚合闪兑/域名/会员/乐园币/房卡/秒到跨链/置顶 的已知付费地址）
    const pSet = new Set();
    const putArr = (arr) => { if (Array.isArray(arr)) arr.forEach((a) => { if (a && a !== FL_ROUTER && a !== SRC) pSet.add(lc(a)); }); };
    if (r.fl) {
      ["otc", "loan", "agg"].forEach((k) => { if (r.fl[k] && Array.isArray(r.fl[k].u)) putArr(r.fl[k].u); });
    }
    if (std) {
      putArr(std.takers);
      if (std.nm) putArr(std.nm.payers);
    }
    if (r.src) {
      ["memP", "arcP", "cardP", "galeP", "othP"].forEach((k) => putArr(r.src[k]));
    }
    if (ag && ag.all) putArr(ag.all.payers);
    if (ar) putArr(ar.payers);
    if (ca) putArr(ca.payers);
    if (ga) putArr(ga.payers);
    if (pi) putArr(pi.payers);
    if (cn) putArr(cn.payers);
    // 计算 fl.agg 里是否有未被 rev:agg 记录的 Anubis 兜底收入（防用户关网页漏记，同时严格避免重复算）
    let aggFallback = null;
    if (r.fl && r.fl.agg) {
      const flTxs = Array.isArray(r.fl.agg.txs) ? r.fl.agg.txs : [];
      const flN = r.fl.agg.n || 0;
      const loggedAnubisN = ((aggBy.stocks_anubis && aggBy.stocks_anubis.n) || 0) + ((aggBy.coins_anubis && aggBy.coins_anubis.n) || 0);
      if (flN > loggedAnubisN && (!flTxs.length || flTxs.some((h) => !aggTxSet.has(lc(h))))) {
        const loggedUsd = ((aggBy.stocks_anubis && aggBy.stocks_anubis.usd) || 0) + ((aggBy.coins_anubis && aggBy.coins_anubis.usd) || 0);
        const flUsd = r2((r.fl.agg.dai || 0) + (r.fl.agg.usdt || 0));
        if (flUsd - loggedUsd > 0.005) aggFallback = { n: flN - loggedAnubisN, usd: r2(flUsd - loggedUsd) };
      }
    }
    const aggByCoin = {};
    if (ag && ag.byCoin) {
      Object.keys(ag.byCoin).forEach((k) => {
        const c = ag.byCoin[k];
        if (!c) return;
        aggByCoin[k] = { chain: c.chain, kind: c.kind, sym: c.sym, cn: c.cn || "", cat: c.cat || "", n: c.n || 0, buyN: c.buyN || 0, sellN: c.sellN || 0, volUsd: r2(c.volUsd || 0), feeUsd: r2(c.feeUsd || 0), u: Array.isArray(c.payers) ? c.payers.length : (c.u || 0) };
      });
    }
    r.rev = {
      agg: ag && ag.all ? Object.assign(packBox(ag.all), { by: aggBy, byCoin: aggByCoin, txs: (ag.txs || []).slice(-20).reverse() }) : null,
      aggFallback,
      arc: packBox(ar),
      card: ca ? Object.assign(packBox(ca), { by: ca.by ? Object.keys(ca.by).reduce((m, k) => { m[k] = { n: ca.by[k].n || 0, cards: ca.by[k].cards || 0, u: Array.isArray(ca.by[k].payers) ? ca.by[k].payers.length : 0 }; return m; }, {}) : {} }) : null,
      gale: packBox(ga),
      pin: packBox(pi),
      cover: packBox(co),
      lpm: lm,
      cnh: cn ? { n: cn.n || 0, u: cn.u || 0, feeUsd: r2(cn.feeUsd || 0), volUsd: r2(cn.volUsd || 0), cnhTotal: r2(cn.cnhTotal || 0), baxsFeeUsd: r2(cn.baxsFeeUsd || 0) } : null,
      payersN: (pSet.size + Math.max(0, ((cn && cn.u) || 0) - ((cn && Array.isArray(cn.payers) && cn.payers.length) || 0))) || Math.max(r.takersN || 0, r.nmPayersN || 0, (r.src && r.src.memU) || 0, (cn && cn.u) || 0),
    };
  });
  // 返回 LP 拼车平台累计账本概览 + CNH 合规出金实时在途概览
  const pAcc = lpmAccts && lpmAccts.platform ? lpmAccts.platform : null;
  let lpmTotal = null;
  if (pAcc) {
    const eM = parseMicroNonNeg(pAcc.earnedMicro, pAcc.earned);
    const pM = parseMicroNonNeg(pAcc.paidMicro, pAcc.paid);
    const rM = parseMicroNonNeg(pAcc.recoupedMicro, pAcc.recouped);
    lpmTotal = {
      earnedAil: Number(eM) / 1e6,
      paidAil: Number(pM) / 1e6,
      unpaidAil: Number(eM > pM ? eM - pM : 0n) / 1e6,
      recoupedAil: Number(rM) / 1e6,
      settlesN: lpmActiveSettles,
    };
  }
  return { lpmTotal, cnhLive };
}
/* 站长 2026-11-13：股东版把三种币折成 DAI 一个数。每天按 OTC 最后一笔成交价折算并存下来（KV ptn:px），过去的日子不再跟着币价变。
   fills = { ail: [...], lgns: [...], glgns: [...] }（otc:fills:<市场>，新的在前）；map 原地改，返回现价
   2026-11-30 加 gLGNS（借贷 / OTC gLGNS 市场的手续费收的是 gLGNS）：gLGNS 一个就值几千 DAI，单子都小，不按 20 DAI 起算 */
export function dayPx(map, fills, today, dex) {
  const now = { ail: 0, lgns: 0, glgns: 0 };
  for (const k of ["ail", "lgns", "glgns"]) {
    const seen = {};
    for (const f of fills[k] || []) {
      if (!(f.px > 0) || !f.t || !(f.dai >= (k === "glgns" ? 1 : 20))) continue; /* 太小的单子价不准，不拿来折算 */
      if (!now[k]) now[k] = f.px;
      const d = bjDay(f.t > 1e12 ? f.t : f.t * 1000);
      if (seen[d]) continue;
      seen[d] = 1;
      if (d === today || !(map[d] && map[d][k])) (map[d] = map[d] || {})[k] = f.px;
    }
  }
  if (!now.ail) now.ail = dex || 0;
  const t = (map[today] = map[today] || {});
  for (const k of ["ail", "lgns", "glgns"]) if (!t[k] && now[k]) t[k] = now[k];
  const keys = Object.keys(map).sort();
  while (keys.length > 45) delete map[keys.shift()];
  return now;
}
/* 💰 资金一览（站长 2026-11-17：「你要在后台提醒我，极速预言家奖池要放多少，每日预言家奖池要放多少，otc 排行榜要放多少，做市商每日余额多少」）。
   每一行：钱包里现在有多少、要不要补、补多少。只读，不动钱。
   - 每日预言家奖池：还需转 = 上面 poolNeed 算的（域名费 70% 应进 − 已转）
   - 极速预言家资金池：这一期最热的数字开出来要发多少（张数 × 1.9）；另按「没用掉的票 × 1.9 × 1/10 中奖率 × 2 倍余量」给一个建议留底（这条是我估的，不是规则）
   - OTC 手续费周榜：有多少分多少，没有「必须放多少」，只报余额和结算时间
   - 官方做市机器人钱包：DAI + 挂在买单里的 DAI + 手里的币（按 DEX 到手价）；每天记一次开盘数，报「今天 ± 多少」「昨天收盘多少」 */
const F_FAST = "0x8610bf581b1c10cb7d372f93b8cdcde382a7c1d1", F_WEEK = "0xf09b0cd8bd6ed6fa528284f53fc8e9df753b62de", F_MM = "0x06cc2a46d7ad17496c2de9c61362808e06b44437", F_DAILY = "0xd69fd045e23c8a45c6b3f6b9a4ef66592d51dba4";
/* 🎁 创世域名分红奖池（站长 2026-11-23：「后台把创世域名分红统计也加上，每日提醒我往里面转钱」）。只算、不动钱。
   bal = 奖池钱包里的 DAI（读不到是 null）；bn = /api/bonus 的返回（读不到是 null）；y = 昨天的日报行（域名卖了多少，只当参考，不是规则）。
   每天的小铃铛提醒（lib/alert.js genAlert）就是照这一行发的 */
export const F_GEN = "0xf1a871f4f732fb2217cda4e4224d2b2d3b4aa6c2";
export function genFund(bal, bn, y) {
  const goal = (bn && Number(bn.goal)) || 500, all = bn && bn.all ? bn.all : null, has = bal != null && isFinite(bal);
  const left = has ? Math.max(0, r2(goal - bal)) : null, round = (bn && Number(bn.round)) || 1;
  const w = all ? Number(all.w) || 0 : null, td = all ? Number(all.today) || 0 : null, t = all ? Number(all.t) || 0 : null;
  const yN = y ? Number(y.nmN) || 0 : null, yDai = y ? r2(Number(y.nmDai) || 0) : null;
  return { k: "gen", n: "创世域名分红奖池", a: F_GEN, bal: has ? r2(bal) : null, unit: "DAI", need: null, goal, left, round, w, td, t, yN, yDai,
    st: !has ? "余额这会儿读不到" : left > 0 ? "满 " + goal + " DAI 发放一次：现在 " + r2(bal) + "，还差 " + left + " DAI" : "✅ 已满 " + goal + " DAI，可以发放了。发放还要技术人员手动安排，请告诉技术人员",
    led: all ? "📒 签到（第 " + round + " 轮）：今天 " + td + " 个钱包 · 这一轮累计 " + w + " 个钱包、" + t + " 张票" : "签到人数这会儿读不到，过 5 分钟再看",
    tip: "钱由你手动转进来（DAI，Anubis 链）。" + (y ? "参考：昨天域名卖了 " + yN + " 个，收入 " + yDai + " DAI。" : "") + "每天上午 10 点后小铃铛提醒一次" };
}
async function fundsView(kv, ctx, addrs, need, price, rows, globalDl) {
  let origin = "https://ailgns.dev";
  try { if (ctx && ctx.request) origin = new URL(ctx.request.url).origin; } catch (e) {}
  const get = async (p) => {
    const rem = globalDl ? (globalDl - Date.now()) : 4500;
    if (rem < 1200) return null;
    try { const r = await fetch(origin + p, { signal: AbortSignal.timeout(Math.min(3500, rem)) }); return r.ok ? await r.json() : null; } catch (e) { return null; }
  };
  const [fast, lk, bk] = await Promise.all([get("/api/fast"), get("/api/lucky"), get("/api/book?m=ailgns")]);
  const row = (a) => (addrs || []).find((d) => d.a === a) || null, dai = (d) => (d && d.ok ? Number(d.tok.DAI || d.gas || 0) : null);
  const out = [];
  { // 每日预言家奖池
    const d = row(F_DAILY), left = need && need.bot ? Number(need.left || 0) : null;
    out.push({ k: "daily", n: "每日预言家奖池", a: F_DAILY, bal: d && d.ok ? r2(d.value) : null, unit: "DAI（含 AiLGNS 折算）", need: left,
      st: left == null ? "「还需转」这会儿算不出来（机器人账本读不到），过 5 分钟再看" : left > 0 ? "按规则还需转 " + r2(left) + " DAI（域名费 70% 应进奖池，减去你已转的）" : "按规则现在不用转" + (need && need.over > 0 ? "，已多转 " + r2(need.over) + " DAI 当预付" : ""),
      tip: "已取消每日 20 DAI，仅完全猜中「神算子」才派发 100% 奖池，无人猜中持续滚大" });
  }
  { // 极速预言家资金池
    const have = fast && fast.res ? Number(fast.res.dai || 0) + Number(fast.transit || 0) : dai(row(F_FAST));
    const top = fast && Array.isArray(fast.by) ? Math.max.apply(null, fast.by.map((x) => Number(x) || 0).concat([0])) : null;
    const px9 = fast && Number(fast.payx) ? Number(fast.payx) : 1.9; // 猜中每张发多少（1.9 或 9.5）
    const split = !!(fast && fast.v4), pxOld = split ? Number(fast.payOld) || 1.9 : px9; // 老票 1.9、新票 9.5 分开以后：留底按各自的赔率算
    const lNew = fast ? Number(fast.left3 || 0) : 0, lOld = fast ? Number(fast.left || 0) - lNew : 0;
    const worst = top == null ? null : r2(fast.need != null ? Number(fast.need) : top * px9), left = fast ? Number(fast.left || 0) : null, keep = left == null ? null : Math.ceil((lOld * pxOld + lNew * px9) / 10 * 2);
    const short = worst != null && have != null && have < worst ? r2(worst - have) : keep != null && have != null && have < keep ? r2(keep - have) : 0;
    out.push({ k: "fast", n: "极速预言家资金池", a: F_FAST, bal: have == null ? null : r2(have), unit: "DAI", need: have == null || (worst == null && keep == null) ? null : short,
      st: have == null ? "余额这会儿读不到" : worst != null && have < worst ? "⚠️ 这一期最热的数字押了 " + top + " 张，开出来要发 " + worst + " DAI，还差 " + r2(worst - have) + " DAI" :
        keep != null && have < keep ? "这一期够发；但还有 " + left + " 张票没用，建议留底约 " + keep + " DAI，还差 " + r2(keep - have) + " DAI" : "够用" + (keep != null ? "（还有 " + left + " 张票没用，建议留底约 " + keep + " DAI）" : ""),
      led: fast && fast.sold != null && fast.paid != null ? (() => { // 📒 总账（站长 2026-11-19：光看奖池像一直在亏，其实票款进的是收入钱包）
        const inc = Number(fast.sold), paid = Number(fast.paid), more = Math.round((lOld * pxOld + lNew * px9) / 10);
        return "📒 总账：累计卖票 " + inc + " 张，票款 " + inc + " DAI（进的是收入钱包，不在这个池里）· 已发奖 " + r2(paid) + " DAI · 没用的票预计还要发约 " + more + " DAI · 算下来净留约 " + Math.round(inc - paid - more) + " DAI";
      })() : "",
      tip: split ? "老票（" + lOld + " 张）猜中每张发 " + pxOld + " DAI，新买的票（" + lNew + " 张）每张发 " + px9 + " DAI。「建议留底」= 没用的票 × 各自的赔率 × 十分之一中奖率 × 2 倍余量，是估算不是规则"
        : "猜中每张发 " + px9 + " DAI。「建议留底」= 没用的票 × " + px9 + " × 十分之一中奖率 × 2 倍余量，是估算不是规则" });
  }
  { // 🎲 幸运随机空投统一奖池（2026-12-21 合并替代原周榜奖金 / 创世签到分红 / 免费空投）
    const p = lk && lk.pool ? lk.pool : null, bal = p && p.bal != null ? Number(p.bal) : dai(row(F_GEN));
    const avail = p && p.avail != null ? Number(p.avail) : bal == null ? null : Math.max(0, r2(bal - 2));
    const cfg = (lk && lk.cfg) || { autoDraw: false, minDraw: 100 };
    const stReg = (lk && lk.stats && lk.stats.registered) || 0;
    out.push({ k: "lucky", n: "🎲 幸运随机空投统一奖池", a: F_GEN, bal: bal == null ? null : r2(bal), unit: "DAI", need: null,
      st: bal == null ? "余额这会儿读不到" : "本期可分配 " + r2(avail) + " DAI（自动开奖：" + (cfg.autoDraw ? "已开 · 满 " + cfg.minDraw + " DAI 自动抽" : "暂关 · 满 20 DAI 可手动开") + "）",
      led: "📒 第 " + ((lk && lk.round) || 1) + " 期 · 主动登记 " + stReg + " 钱包 · 30% 锦鲤大奖 + 70% 随机普照",
      tip: "统一空投地址（打多少发多少），管理与一键开奖在后台「🎲 随机空投」(#/lucky/admin)" });
  }
  { // 官方做市机器人钱包
    const d = row(F_MM), free = dai(d), ail = d && d.ok ? Number(d.tok.AiLGNS || 0) : null;
    let locked = null, orders = 0, bid = 0;
    try {
      if (bk && bk.orders && bk.orders.length > 130) {
        const w = bk.orders.slice(2).match(/.{64}/g) || [], n = parseInt(w[1], 16), now = Date.now() / 1000; locked = 0;
        for (let i = 0; i < n; i++) {
          const o = w.slice(2 + i * 7, 9 + i * 7); if (o.length < 7) break;
          if ("0x" + o[0].slice(24) !== F_MM || parseInt(o[1], 16) === 1 || parseInt(o[2], 16) !== 1) continue;
          const give = Number(BigInt("0x" + o[4])) / 1e18, want = Number(BigInt("0x" + o[5])) / 1e18, lf = Number(BigInt("0x" + o[6])) / 1e18;
          locked += lf; if (parseInt(o[3], 16) > now && lf > 0) { orders++; if (want) bid = Math.max(bid, give / want); }
        }
      }
    } catch (e) { locked = null; }
    const eq = free == null || locked == null ? null : r2(free + locked + (ail || 0) * price * 0.967);
    let day = null;
    if (eq != null) {
      const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
      const m = (await kv.get("ptn:mm", "json")) || {};
      if (m.d !== today) { await kv.put("ptn:mm", JSON.stringify({ d: today, open: m.d ? m.last : eq, last: eq, pd: m.d || "", pc: m.d ? m.last : null })); day = { open: m.d ? m.last : eq, pd: m.d || "", pc: m.d ? m.last : null }; }
      else { day = { open: m.open, pd: m.pd, pc: m.pc }; if (Math.abs((m.last || 0) - eq) >= 1) { m.last = eq; await kv.put("ptn:mm", JSON.stringify(m)); } }
    }
    out.push({ k: "mm", n: "官方做市机器人钱包", a: F_MM, bal: eq, unit: "DAI（总资产）", need: null, free: free == null ? null : r2(free), locked: locked == null ? null : r2(locked), ail, orders, bid: bid ? r2(bid) : 0,
      delta: eq != null && day && day.open != null ? r2(eq - day.open) : null, pd: day ? day.pd : "", pc: day && day.pc != null ? r2(day.pc) : null,
      st: eq == null ? "余额这会儿读不到" : orders ? "在挂单：买单 " + orders + " 张，出价 " + r2(bid) + "，单里 " + r2(locked) + " DAI，钱包闲着 " + r2(free) + " DAI" + (ail > 0.001 ? "，手里 " + ail.toFixed(4) + " 枚还没卖" : "") :
        "⚠️ 现在没有买单挂着（钱包里 " + r2(free) + " DAI）。机器人可能停机了，或者刚好在撤单重挂；过几分钟还是这样就要去看",
      tip: "总资产 = 钱包里的 DAI + 挂在买单里的 DAI + 手里的币（按 DEX 到手价）。你转钱进出也会让「今天 ±」跟着变" });
  }
  return out;
}

// 📶 香港机本月流量：机器自己每 5 分钟写一次 /hk/usage.json（hk/traffic-setup.sh 装的）。读不到就是 null，不影响面板别的数。
// 站长提醒（lib/alert.js hkTrafficAlert）读面板里存下的这一份，到 70% / 85% 提醒
async function hkUsage(globalDl) {
  const rem = globalDl ? (globalDl - Date.now()) : 3000;
  if (rem < 1000) return null;
  try {
    const u = await fetch("https://ailgns.dev/hk/usage.json", { headers: { "user-agent": "ailgns-partner" }, signal: AbortSignal.timeout(Math.min(2500, rem)) }).then((r) => (r.ok ? r.json() : null));
    if (u && u.quota > 0 && typeof u.used === "number" && u.at > 0) return { cycle: String(u.cycle || ""), start: +u.start || 0, reset: +u.reset || 0, used: u.used, quota: u.quota, at: +u.at };
  } catch (e) {}
  return null;
}
const withBudget = (p, ms, fb) => {
  const wait = Math.max(200, ms);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fb), wait);
    Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fb); });
  });
};
export async function build(env, kv, ctx, opts) {
  const buildDl = (opts && opts.deadline) || (Date.now() + 21000);
  const prevRes = (opts && opts.prevRes) || null;
  const adm = (await kv.get("adm:res", "json")) || { rows: [] };
  const cfg = Object.assign({ tech: 30, sales: 70 }, (await kv.get("ptn:cfg", "json")) || {});
  const coreRem = Math.min(6000, Math.max(1000, buildDl - Date.now()));
  const [bal, px, esc] = await Promise.all([
    balances(buildDl),
    withBudget(priceMilli(), coreRem, { raw: 0 }),
    withBudget(poolEscrow(), coreRem, null)
  ]);
  // 核心 15 项链上余额任一未读全时抛出超时，绝不用 0 覆盖已有有效缓存 ptn:res2
  if (!bal.ok) { const err = new Error("核心链上余额读取超时，已保留上次缓存"); err.code = "CORE_BAL_TIMEOUT"; throw err; }
  // poolEscrow 读失败/超时绝不混入上次旧托管余额（防止挂单已撤回钱包又叠加旧托管被重复计入）；标 poolOk=false
  if (esc != null) {
    bal.pool.dai = r2(bal.pool.dai + esc);
    bal.pool.escrow = esc;
  } else {
    bal.poolOk = false;
    bal.pool.ok = false;
    bal.pool.escrow = null;
  }
  const db = (env && env.CNH_DB) || null;
  await scanIn(kv, bal.block, buildDl, db).catch(() => {});
  const today = bjDay(), rows = (adm.rows || []).filter((r) => !r.pending).slice(0, 30);
  const ins = await Promise.all(rows.slice(0, 8).map((r) => kv.get("ptn:in:" + r.day, "json")));
  rows.forEach((r, i) => { r.in = i < 8 ? (ins[i] || null) : null; });
  // 当天收入：扫到的日子才给数（d0 是起扫那天，不完整，不给；dt 是扫到的最后一天）
  const fl = await scanFlow(kv, bal.block, buildDl, db).catch(() => null);
  // 2026-12-05 换钥匙重扫（ptn:fl4 加四链/USDT 闪兑兜底 + 去重付费人数）：新钥匙还没补到的日子先用旧钥匙 ptn:fl3 / ptn:fl2 铺底，面板不空着
  const flHas = (s, day) => !!(s && s.dt && day > s.d0 && day <= s.dt), flFull = (s, day) => flHas(s, day) && (day < s.dt || (s.lag || 0) < 1500);
  const needOld = !fl || (fl.left || 0) > 0 || (fl.lag || 0) >= 1500 || !fl.dt || rows.length > 8;
  const [fl3, fl2] = needOld ? await Promise.all([kv.get("ptn:fl3", "json").catch(() => null), kv.get("ptn:fl2", "json").catch(() => null)]) : [null, null];
  const flOf = (day) => {
    if (flFull(fl, day)) return fl;
    if (flHas(fl3, day)) return fl3;
    if (flHas(fl2, day)) return fl2;
    return flHas(fl, day) ? fl : null;
  };
  // 压缩每条 fl 组里的 u 数组为 un 人数（减小 ptn:res2 缓存体积，先把地址用于跨功能去重后再精简）
  rows.forEach((r) => { const s = flOf(r.day); r.fl = s ? (s.d[r.day] || {}) : null; });
  const flNow = flOf(today) || fl; // 「今天」的数是从哪份里拿的：链上数到几点、还差多少跟着它走
  // 会员费 / 乐园币 / 房卡 / 秒到跨链 / 其它：前天及更早的算一次存 ptn:src4（旧日子先用 ptn:src3 铺底），今天和昨天每次现算
  try {
    const [srcAll, srcOld] = await Promise.all([kv.get("ptn:src4", "json").then((v) => v || {}), kv.get("ptn:src3", "json").catch(() => ({}))]);
    const yd = bjDay(Date.now() - 86400e3);
    const skipOf = (day) => { const s = new Set(), t = Date.parse(day + "T12:00:00+08:00"); [fl, fl3, fl2].forEach((st) => { const x = (st && st.x) || {}; [-1, 0, 1].forEach((k) => ((x[bjDay(t + k * 86400e3)]) || []).forEach((h) => s.add(String(h).toLowerCase()))); }); return s; };
    let left = 5, dirty = false;
    for (const r of rows) {
      const needCnhRedo = r.day >= CNH_REV_SINCE && !(srcAll[r.day] && srcAll[r.day].cnhV >= 2);
      if (srcAll[r.day] && !(SRC_REDO[r.day] && srcAll[r.day].oN == null) && !needCnhRedo) { r.src = srcAll[r.day]; continue; }
      if (!r.fl) continue; // 收入扫描还没补到这天：先不算（前端显示「—」）
      if (r.day < yd) {
        if (left <= 0) { if (srcAll[r.day]) r.src = srcAll[r.day]; else if (srcOld && srcOld[r.day]) r.src = srcOld[r.day]; continue; }
        left--;
      }
      r.src = await srcOf(kv, r.day, skipOf(r.day), db);
      if (r.day < yd && !r.src.cnhIncomplete && fl && fl.dt > r.day && r.day > fl.d0) { srcAll[r.day] = r.src; dirty = true; }
    }
    if (dirty) { const keep = bjDay(Date.now() - 40 * 86400e3); Object.keys(srcAll).forEach((k) => { if (k < keep) delete srcAll[k]; }); await kv.put("ptn:src4", JSON.stringify(srcAll)); }
  } catch (e) {}
  const revExtraOut = await loadRevExtras(kv, rows, db).catch(() => ({ lpmTotal: null, cnhLive: null }));
  const lpmTotal = (revExtraOut && revExtraOut.lpmTotal) || null;
  const cnhLive = (revExtraOut && revExtraOut.cnhLive) || null;
  // 精简输出 JSON：把每行 r.fl 和 r.src 里的地址数组转成人数字段，避免 ptn:res2 体积过大
  rows.forEach((r) => {
    if (r.fl) {
      const clean = {};
      Object.keys(r.fl).forEach((k) => {
        const g = r.fl[k];
        if (!g) return;
        const c = { dai: g.dai || 0, ail: g.ail || 0, lgns: g.lgns || 0, glgns: g.glgns || 0, usdt: g.usdt || 0, n: g.n || 0 };
        if (Array.isArray(g.u)) c.un = g.u.length;
        else if (g.un != null) c.un = g.un;
        clean[k] = c;
      });
      r.fl = clean;
    }
    if (r.src) {
      const s = Object.assign({}, r.src);
      ["memP", "arcP", "cardP", "galeP", "othP"].forEach((k) => { delete s[k]; });
      r.src = s;
    }
  });
  // 🌡️ 流量：今天的 5 分钟桶（m<slot>）→ 当前 5 分钟访问数、今天峰值；「同时在线」≈ 5 分钟内打开网站的次数
  let traffic = { now: 0, peak: 0, peakAt: "", today: 0, uv: 0 };
  try {
    const { counts } = await import("./stats.js");
    const c = await counts(kv, today), slot = Math.floor((Date.now() + 8 * 3600e3) % 86400e3 / 300e3);
    let peak = 0, peakAt = 0;
    for (const k of Object.keys(c)) if (k[0] === "m" && /^\d+$/.test(k.slice(1))) { const v = c[k]; if (v > peak) { peak = v; peakAt = Number(k.slice(1)); } }
    const hm = (sl) => String(Math.floor(sl * 5 / 60)).padStart(2, "0") + ":" + String((sl * 5) % 60).padStart(2, "0");
    const extraPv = today === "2026-12-10" ? 366 : 0;
    const extraUv = today === "2026-12-10" ? 107 : 0;
    const todayPv = (c.pv || 0) + extraPv;
    const todayUv = (c.uv || 0) + extraUv;
    traffic = { now: c["m" + slot] || 0, prev: c["m" + (slot - 1)] || 0, peak, peakAt: hm(peakAt), today: todayPv, uv: todayUv };
    // 实时同步今日明细行 rows[0]，消除 adm:res 缓存延迟导致「今日访客」与明细表不一致
    if (rows[0] && rows[0].day === today) {
      rows[0].v = Math.max(rows[0].v || 0, todayPv);
      rows[0].v1 = Math.max(rows[0].v1 || 0, todayUv);
      rows[0].an = Math.max(rows[0].an || 0, c.app_new || 0);
      rows[0].a1 = Math.max(rows[0].a1 || 0, c.app_uv || 0);
      if (peak > (rows[0].pk || 0)) { rows[0].pk = peak; rows[0].pkAt = hm(peakAt); }
      const prod = Object.assign({}, rows[0].prod || {});
      for (const k of Object.keys(c)) if (k.slice(0, 2) === "u_" && typeof c[k] === "number" && c[k] > (prod[k.slice(2)] || 0)) prod[k.slice(2)] = c[k];
      rows[0].prod = prod;
    }
    // 昨日对比（站长 2026-11-09）：昨天的峰值从日报行拿（adminstats 算行时顺手记的 pk/pkAt），不再单独读一遍计数
    // 11-07 之前没有 5 分钟桶，pk=0 就不显示
    if (rows[1] && rows[1].pk) { traffic.peakY = rows[1].pk; traffic.peakYAt = rows[1].pkAt; }
    if (rows[2] && rows[2].pk) { traffic.peakY2 = rows[2].pk; traffic.peakY2At = rows[2].pkAt; }
  } catch (e) {}
  // 容量线（当前架构：公共 RPC 直连 + Workers 免费额度）：5 分钟内 300 次打开约等于 300 人同时在线，公共节点会开始限流；每天 5 万次请求接近 Workers 免费额度
  const CAP = { conc: 15000, daily: 2500000 }; // 扩容第一档（2026-11-08 站长：按 50 倍扩）：Workers 付费 + 读链全走缓存接口 后的估算容量；没升级付费前实际约 300 / 5 万
  const kp = await kv.get("kp:at", "json");
  const keeperAgeMin = kp ? Math.round((Date.now() - kp) / 60e3) : null;
  const tk = await tickets(kv).catch(() => ({ today: 0, open: 0, oldestH: 0, avgH: 0, latest: [] }));
  const price = px.raw || 0;
  let pxNow = { ail: price, lgns: 0, glgns: 0 }; /* 每天的折算价（股东版用）；没存到当天价的旧日子按现价补一次并标 e=估算，之后也固定 */
  try {
    const pm = (await kv.get("ptn:px", "json")) || {}, was = JSON.stringify(pm);
    pxNow = dayPx(pm, { ail: await kv.get("otc:fills:ailgns", "json"), lgns: await kv.get("otc:fills:lgns", "json"), glgns: await kv.get("otc:fills:glgns", "json") }, today, price);
    rows.forEach((r) => { const p = (pm[r.day] = pm[r.day] || {}); for (const k of ["ail", "lgns", "glgns"]) if (!p[k] && pxNow[k]) { p[k] = pxNow[k]; if (k === "glgns") p.ge = 1; else p.e = 1; } r.px = p; }); /* ge = gLGNS 的价是按现价估的 */
    if (JSON.stringify(pm) !== was) await kv.put("ptn:px", JSON.stringify(pm));
  } catch (e) {}
  const srcOk = !!(bal.ok && bal.src && bal.src.polyOk);
  const [tbObj, got, lpx, need, cnhUnswept] = await Promise.all([
    transitBal(buildDl).catch(() => null),
    allocStats(price, buildDl).catch(() => ALLOC.map(() => ({ err: 1 }))),
    fetchLlamaPrices(buildDl).catch(() => ({})),
    poolNeed(kv, bal.block, price, buildDl).catch(() => null),
    calcUnsweptCnhPrincipal(db, kv, (calls) => batchAnubis(calls, { timeoutMs: 2500, deadline: buildDl }), { blockTag: bal.blockHex, requireBlockTag: true }).catch(() => ({ pendingDai: 0, pendingAil: 0, pendingLgns: 0, pendingN: 0, ok: false }))
  ]);
  const cnhPendingOk = !!(cnhUnswept && cnhUnswept.ok);
  const cnhPendingDai = srcOk && cnhUnswept && cnhUnswept.pendingDai > 0 ? r2(Math.min(bal.src.dai, cnhUnswept.pendingDai)) : 0;
  const cnhPendingAil = srcOk && cnhUnswept && cnhUnswept.pendingAil > 0 ? Math.round(Math.min(bal.src.ail, cnhUnswept.pendingAil) * 1e4) / 1e4 : 0;
  const cnhPendingN = (cnhPendingDai > 0 ? Number(cnhUnswept.pendingN || 0) : 0) + (cnhPendingAil > 0 ? Number(cnhUnswept.pendingAilN || 0) : 0);
  const rawSrcValue = srcOk ? r2(bal.src.dai + bal.src.pdai + bal.src.ail * price) : null;
  const totalOk = !!(srcOk && cnhPendingOk);
  const srcValue = totalOk && rawSrcValue != null ? r2(Math.max(0, rawSrcValue - cnhPendingDai - cnhPendingAil * price)) : null;
  const split = { total: srcValue != null ? srcValue : 0, rawTotal: rawSrcValue != null ? rawSrcValue : 0, cnhPendingDai, cnhPendingAil, cnhPendingN, cnhPendingOk, totalOk, tech: srcValue != null ? r2(srcValue * cfg.tech / 100) : 0, sales: srcValue != null ? r2(srcValue * cfg.sales / 100) : 0 };
  const tb = tbObj ? tbObj.ail : null;
  const tbRaw = tbObj ? tbObj.raw : null;
  split.transit = { a: TRANSIT, ail: tb, value: tb == null ? null : r2(tb * price) };
  // 严禁四舍五入误判 0 或在余额/在途本金核验未知时误导分配：用原始 BigInt 判定中转是否真为 0n，比例按基点（万分比）换算防小数抛错
  if (tbRaw != null && tbRaw > 0n) {
    split.basis = "transit";
    split.parts = ALLOC.map((y) => {
      const bps = BigInt(Math.round(Number(y.p || 0) * 100));
      const partWei = (tbRaw * bps) / 10000n;
      const ail = Number(partWei / 100000000000000n) / 1e4;
      return Object.assign({}, y, { ail, amt: r2(ail * price) });
    });
  } else if (tbRaw === 0n && totalOk && srcValue != null && price > 0) {
    const base = srcValue / price;
    split.basis = "src";
    split.parts = ALLOC.map((y) => { const ail = Math.floor(base * y.p / 100 * 1e4) / 1e4; return Object.assign({}, y, { ail, amt: r2(ail * price) }); });
  } else {
    split.basis = "unknown";
    split.parts = ALLOC.map((y) => Object.assign({}, y, { ail: null, amt: null }));
  }
  const alloc = ALLOC.map((y, i) => Object.assign({}, y, { got: got[i] }));
  const pool = { dai: bal.pool.dai, ail: bal.pool.ail, ok: !!bal.poolOk, value: r2(bal.pool.dai + bal.pool.ail * price) };
  let spread = null;
  try { const bk = await kv.get("otc:book:ailgns", "json"); if (bk && bk.ask && bk.bid) spread = r2((bk.ask - bk.bid) / bk.bid * 100); } catch (e) {}
  let budgetTrimmed = false;
  const freshAddrs = buildDl - Date.now() >= 1500 ? await allBalances(price, lpx, buildDl).catch(() => []) : null;
  if (!freshAddrs) budgetTrimmed = true;
  const addrs = (freshAddrs && freshAddrs.length) ? freshAddrs : ((prevRes && Array.isArray(prevRes.addrs) && prevRes.addrs) || []);
  bal.chains = buildFourChains(addrs, lpx);
  const freshFunds = buildDl - Date.now() >= 1500 ? await fundsView(kv, ctx, addrs, need, price, rows, buildDl).catch(() => null) : null;
  if (!freshFunds && buildDl - Date.now() < 1500) budgetTrimmed = true;
  const funds = freshFunds || (prevRes && prevRes.funds) || null;
  const hkP = hkUsage(buildDl); // 和下面读斗地主大厅同时进行，受同一 buildDl 约束
  let ddzLive = null;
  const ddzRem = buildDl - Date.now();
  if (ddzRem >= 1000) {
    try {
      const dl = await fetch("https://ddz.ailgnsotc.cc/lobby", { headers: { "user-agent": "ailgns-partner" }, signal: AbortSignal.timeout(Math.min(2500, ddzRem)) }).then((r) => (r.ok ? r.json() : null));
      if (dl && typeof dl.onlinePlayers === "number") ddzLive = { online: dl.onlinePlayers, active: dl.activeTables || 0, waiting: (dl.waitingTables || []).length };
    } catch (e) {}
  }
  const hkUse = await hkP;
  const flLag = fl ? (fl.lag || 0) + (fl.left || 0) : null;
  const flFwdLag = fl ? (fl.lag || 0) : null;
  const x = { rows, bal, keeperAgeMin, tk, split, cfg, pool, spread, traffic, CAP, addrs, flLag, flFwdLag };
  const risks = advise(x);
  try { await ticketRisks(kv, risks); } catch (e) {}
  const out = { revVer: 3, at: Date.now(), today, flLag, flT: (flNow && flNow.tb) || null, price, pxNow, cfg, split, alloc, bal, pool, keeperAgeMin, tk, rows, risks, traffic, cap: CAP, addrs, need, funds, ddzLive, hkUse, lpmTotal, cnhLive, installs: (adm.totals && adm.totals.installs) || 0,
    ...(budgetTrimmed ? { refreshTimedOut: true } : {}),
    plan: (await kv.get("ptn:plan", "json")) || [],
    note: "待分配 = 谷歌社交账号钱包两条链 DAI + AiLGNS 按现价折算（LGNS 不折算，另列）；实际到账 = 链上真实转进谷歌社交账号钱包的 DAI/AiLGNS（撮合本金、自己撤单退回的本金不算；DAI 和 AiLGNS 分开记不折算），从 2026-11-07 起记，2026-11-11 起剔除自己撤单退回；收入只看实际到账（站长 2026-11-09 定）。" };
  await kv.put("ptn:res2", JSON.stringify(out), { expirationTtl: 7 * 86400 });
  return out;
}
