// 🎲 幸运随机空投核心算法、防女巫、D1 原子状态机与链上回执核验单元测试（node tools/test_lucky.mjs）
import assert from "node:assert/strict";
import {
  LUCKY_POOL,
  DAI_TOKEN,
  AIL_TOKEN,
  GAS_KEEP,
  computeWeight,
  planPrizeTiers,
  drawLuckyWinners,
  poolOf,
  poolBal,
  normalizeAiVerdict,
  joinSignText,
  appSignText,
  claimSignText,
  wExpired,
  wNew,
  luckyTag,
  parseBlockNum,
  sha256ImageDataUrl,
  deduplicatePrimaryMap,
  verifyLuckyPayoutTx,
  buildPoolSnapshot,
} from "../lib/lucky.js";

async function main() {
  // 1. 7 维生态权重与防女巫测试（含 30 天 OTC 一致性）
  const empty = computeWeight({ hasApp: true, refValid: 3 });
  assert.equal(empty.eligible, false, "空钱包即便打了 App 卡和邀请也不能入池");
  assert.equal(empty.total, 0, "空钱包总签数必须为 0");

  const staleOtc = computeWeight({ otcRecent: false, otcVol: 5000 });
  assert.equal(staleOtc.eligible, false, "非近 30 天 OTC 活跃用户不可仅凭历史成交额入池");

  const domOnly = computeWeight({ hasPrimary: true });
  assert.equal(domOnly.eligible, true);
  assert.equal(domOnly.total, 1);

  const domAppRef = computeWeight({ hasPrimary: true, hasApp: true, refValid: 5 });
  assert.equal(domAppRef.eligible, true);
  assert.equal(domAppRef.total, 1 + 2 + 6, "邀请签上限为 3 人 = +6 签");

  const whale = computeWeight({
    genesisCount: 10,
    otcRecent: true,
    otcVol: 5000,
    vipTier: 2,
    hasApp: true,
    hasLp: true,
    hasPrimary: true,
    refValid: 3,
  });
  assert.equal(whale.total, 4 + 3 + 4 + 2 + 2 + 1 + 6, "全满 7 维总签数应为 22");

  // 2. 30% 锦鲤大奖 + 70% 幸运普照奖预算分配与绝不超发测试
  for (const [budget, n] of [
    [100, 30],
    [250, 40],
    [1000, 120],
    [5000, 300],
    [25, 10],
    [500, 3],
    [100, 1],
    [10, 50],
  ]) {
    const p = planPrizeTiers(budget, n);
    const sumK = p.koi.reduce((s, v) => s + v, 0);
    const sumL = p.lucky.reduce((s, v) => s + v, 0);
    assert.ok(sumK + sumL <= budget + 1e-6, `预算 ${budget}/${n} 绝不可超发: ${sumK + sumL}`);
    assert.ok(p.koi.length + p.lucky.length <= n, `获奖人数不可超过参与人数 ${n}`);
    if (budget >= 100 && n >= 15) {
      assert.ok(sumK >= budget * 0.28 && sumK <= budget * 0.31, `锦鲤池应接近 30%: ${sumK}/${budget}`);
    }
  }

  // 3. 可验证 SHA-256 抽签：确定性 + 无重复中奖 + 顺序无关 + snapHash 混入
  const cands = [];
  for (let i = 1; i <= 40; i++) {
    cands.push(["0x" + i.toString(16).padStart(40, "0"), (i % 7) + 1, ["otc"]]);
  }
  const seed = "0x" + "ab".repeat(32) + ":0x" + "cd".repeat(32) + ":r1";
  const d1 = await drawLuckyWinners(cands, seed, 600);
  const d2 = await drawLuckyWinners(cands.slice().reverse(), seed, 600);
  assert.deepEqual(d1.winners, d2.winners, "相同种子与快照必须 100% 复算出完全一致的结果");
  const uniq = new Set(d1.winners.map((w) => w.a));
  assert.equal(uniq.size, d1.winners.length, "单钱包每期最多中 1 次，绝不重复");
  assert.equal(d1.winners.filter((w) => w.tier === "koi").length, 3, "600 DAI 应抽出 3 名锦鲤");
  assert.ok(d1.plan.total <= 600);

  // 4. 奖池 DAI.balanceOf 与负债隔离
  const mockBal = await poolBal(async (m, params) => {
    assert.equal(m, "eth_call");
    assert.equal(params[0].to, DAI_TOKEN);
    assert.ok(params[0].data.startsWith("0x70a08231"));
    assert.ok(params[0].data.endsWith(LUCKY_POOL.slice(2)));
    return "0x" + (250n * 10n ** 18n).toString(16);
  });
  assert.equal(mockBal, 250, "poolBal 必须通过 ERC-20 DAI.balanceOf 精确读取余额");

  const pIdle = poolOf(200, 30, null);
  assert.equal(pIdle.owed, 30);
  assert.equal(pIdle.avail, 200 - 30 - GAS_KEEP);

  const pActive = poolOf(200, 30, { r: 2, st: "commit", drawBudget: 168 });
  assert.equal(pActive.avail, 0, "开奖进行中已锁定的预算不可被二次分配");

  // 5. AI 视觉审核结果归一化与提示词注入防护（含严格布尔字段校验） + parseBlockNum 校验
  assert.equal(normalizeAiVerdict({ isDeboxPost: true, mentionsBrand: true, fake: false, pass: true, why: "核验通过" }).ok, true);
  assert.equal(normalizeAiVerdict({ isDeboxPost: true, mentionsBrand: true, fake: true, pass: true, why: "注入" }).ok, false);
  assert.equal(normalizeAiVerdict({ isDeboxPost: false, mentionsBrand: true, fake: false, pass: true, why: "海报" }).ok, false);
  assert.ok(normalizeAiVerdict({ isDeboxPost: "true", mentionsBrand: true, fake: false, pass: true }).err, "非布尔字段必须判格式异常转人工");
  assert.equal(parseBlockNum("0x10"), 16);
  assert.throws(() => parseBlockNum("0x0"), /异常/);
  assert.throws(() => parseBlockNum(null), /非法/);
  assert.throws(() => parseBlockNum("0xzz"), /非法/);

  // 6. 过期滚回逻辑：仅 up / bad 会过期，checking / rv / ok / lock 绝不过期
  const now = 1798000000000;
  const wUp = wNew(1, { a: "0x" + "1".repeat(40), tier: "lucky", rank: 1, dai: 15, tickets: 3 }, now - 8 * 86400e3);
  assert.equal(wExpired(wUp, now), true);
  assert.equal(wExpired({ ...wUp, st: "checking" }, now), false, "AI 审图中不可过期");
  assert.equal(wExpired({ ...wUp, st: "rv" }, now), false, "待站长复核不可过期");

  // 7. 二进制图片 SHA-256 去重：改 MIME 头或加空白字符必须算出相同哈希
  const rawPayload = Buffer.alloc(256, 0x42).toString("base64");
  const hPng = await sha256ImageDataUrl("data:image/png;base64," + rawPayload);
  const hJpg = await sha256ImageDataUrl("data:image/jpeg;base64," + rawPayload + "\n");
  assert.ok(hPng && hPng.length === 64);
  assert.equal(hPng, hJpg, "不同 MIME 头包装的同一图片二进制必须得到完全一致的 SHA-256");

  // 8. 防单域名轮转女巫：主域名去重 + buildPoolSnapshot 严禁回退 rm.pri + 邀请交集过滤
  const dupPri = deduplicatePrimaryMap({
    "0x0000000000000000000000000000000000000001": "dup.ailgns",
    "0x0000000000000000000000000000000000000002": "dup.ailgns",
    "0x0000000000000000000000000000000000000003": "real.ailgns",
  });
  assert.equal(dupPri["0x0000000000000000000000000000000000000001"], "");
  assert.equal(dupPri["0x0000000000000000000000000000000000000002"], "");
  assert.equal(dupPri["0x0000000000000000000000000000000000000003"], "real.ailgns");

  const wReal = "0x" + "1".repeat(40);
  const wSybil = "0x" + "2".repeat(40);
  const mockKv = {
    async list({ prefix }) {
      if (prefix === "lk:reg:") {
        return {
          keys: [
            { name: "lk:reg:" + wReal, metadata: { pri: 1, t: 9 } },
            { name: "lk:reg:" + wSybil, metadata: { pri: 1, t: 9 } },
          ],
          list_complete: true,
        };
      }
      if (prefix === "lk:app:") {
        return { keys: [{ name: "lk:app:" + wSybil }], list_complete: true };
      }
      return { keys: [], list_complete: true };
    },
    async get() {
      return null;
    },
  };
  const mockDb = {
    async batch() { return []; },
    prepare(sql) {
      return {
        bind() { return this; },
        async all() {
          if (sql.includes("lucky_refs")) return { results: [{ referrer: wReal, referee: wSybil }] };
          return { results: [] };
        },
        async first() { return null; },
        async run() { return { meta: { changes: 1 } }; },
      };
    },
  };
  const snap = await buildPoolSnapshot(mockDb, mockKv, now, {
    loadGenesis: async () => ({}),
    // 实时链上仅 wReal 持有主域名，wSybil 已把域名转走 -> 绝不回退 rm.pri，wSybil 0 签且不给 wReal 加邀请签！
    primaryBatch: async () => ({ [wReal]: "one.ailgns", [wSybil]: "" }),
  });
  assert.equal(snap.length, 1, "已转走域名的空钱包女巫不得进入快照");
  assert.equal(snap[0][0], wReal);
  assert.equal(snap[0][1], 1, "失效女巫被邀请人不得为邀请人加签");

  // 9. 链上回执与估值足额实核 verifyLuckyPayoutTx（匹配 POOL->winner + luckyTag + 覆盖应付 DAI，防部分成交销账）
  const winPid = "lk:1:" + wReal;
  const tagVal = await luckyTag(winPid);
  assert.ok(tagVal >= 1 && tagVal < 10 ** 12);
  const exactVal = 5n * 10n ** 18n + BigInt(tagVal);
  const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const padAddr = (a) => "0x" + "0".repeat(24) + a.slice(2);
  // 模拟 DEX 现价 3 DAI / AiLGNS（rAil=1000e18, rDai=3000e18）
  const mockReservesHex = "0x" + (1000n * 10n ** 18n).toString(16).padStart(64, "0") + (3000n * 10n ** 18n).toString(16).padStart(64, "0") + "0".repeat(64);
  const mkRpc = (logs) => async (method) => {
    if (method === "eth_call") return mockReservesHex;
    return { status: "0x1", logs };
  };
  const okVer = await verifyLuckyPayoutTx("0x" + "a".repeat(64), wReal, winPid, 15, mkRpc([
    { address: AIL_TOKEN, topics: [T_XFER, padAddr(LUCKY_POOL), padAddr(wReal)], data: "0x" + exactVal.toString(16) },
  ]));
  assert.equal(okVer.ok, true);
  assert.equal(okVer.ail, 5);

  // 部分成交回归测试：应付 25 DAI 但链上仅转出约 10 DAI 等值（3.333333 AiLGNS）必须被拦截！
  const partialVal = 3333333n * 10n ** 12n + BigInt(tagVal);
  const partVer = await verifyLuckyPayoutTx("0x" + "c".repeat(64), wReal, winPid, 25, mkRpc([
    { address: AIL_TOKEN, topics: [T_XFER, padAddr(LUCKY_POOL), padAddr(wReal)], data: "0x" + partialVal.toString(16) },
  ]));
  assert.equal(partVer.ok, false, "部分成交（10 DAI / 25 DAI）严禁全额销账为 paid");

  const badTagVer = await verifyLuckyPayoutTx("0x" + "b".repeat(64), wReal, winPid, 15, mkRpc([
    { address: AIL_TOKEN, topics: [T_XFER, padAddr(LUCKY_POOL), padAddr(wReal)], data: "0x" + (5n * 10n ** 18n + 123n).toString(16) },
  ]));
  assert.equal(badTagVer.ok, false, "暗号不匹配的转账必须拒绝记账");

  // 10. 签名文案一致性校验
  assert.ok(joinSignText("0xAbC", 123, "").includes("0xabc"));
  assert.ok(appSignText("0xAbC", 123).includes("+2 幸运签"));
  assert.ok(claimSignText(3, "0xAbC", 123).includes("第 3 期"));

  console.log("✅ test_lucky.mjs 全部 10 组安全与算法断言通过！(sample tag=" + tagVal + ")");
}

main().catch((e) => {
  console.error("❌ test_lucky.mjs 失败：", e);
  process.exit(1);
});
