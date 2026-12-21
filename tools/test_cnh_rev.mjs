import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import {
  CNH_TREASURY,
  CNH_SWEEPER_V1,
  CNH_SWEEPER_V2,
  SEL_IS_ORDER_SWEPT,
  SEL_SWEEPER_LIMITS,
  sliceOrderKeyBytes32,
  planOrderSlices,
  calcOrderPlatformFee,
  ensureCnhRevSchema,
  upsertCnhRevOrder,
  syncMissingCnhRevRows,
  lookupCnhAnubisTxs,
  loadCnhDailyRevenue,
  loadCnhAdminSummary,
  calcUnsweptCnhPrincipal
} from "../lib/cnh-rev.js";
import { walletAlert } from "../lib/alert.js";
import { flowClassify, outsidePays } from "../lib/partner.js";

function createMockD1() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE cnh_tx_claims (
      net TEXT NOT NULL,
      tx_hash TEXT NOT NULL,
      order_id TEXT NOT NULL,
      claimed_at INTEGER NOT NULL,
      PRIMARY KEY (net, tx_hash)
    );
    CREATE TABLE cnh_locks (
      order_id TEXT PRIMARY KEY,
      state TEXT NOT NULL,
      worker_id TEXT NOT NULL DEFAULT '',
      baxs_ref TEXT NOT NULL DEFAULT '',
      actual_cnh_fen INTEGER NOT NULL DEFAULT 0,
      locked_at INTEGER NOT NULL DEFAULT 0,
      done_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
  `);
  const wrap = (sql) => {
    let args = [];
    const stmt = {
      bind(...a) { args = a; return stmt; },
      async run() {
        const s = raw.prepare(sql);
        const r = s.run(...args);
        return { success: true, meta: { changes: r.changes } };
      },
      async first() {
        const s = raw.prepare(sql);
        const r = s.get(...args);
        return r === undefined ? null : r;
      },
      async all() {
        const s = raw.prepare(sql);
        return { success: true, results: s.all(...args) };
      }
    };
    return stmt;
  };
  return {
    raw,
    prepare(sql) { return wrap(sql); },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    }
  };
}

function createMockKV(init = {}) {
  const store = new Map(Object.entries(init));
  return {
    store,
    async get(k, type) {
      if (!store.has(k)) return null;
      const v = store.get(k);
      if (type === "json") return typeof v === "string" ? JSON.parse(v) : v;
      return typeof v === "string" ? v : JSON.stringify(v);
    },
    async put(k, v) { store.set(k, v); }
  };
}

test("1. calcOrderPlatformFee 精确仅计 1.70% 平台净费（DAI 忽略异常 spreadUsd，绝不计本金或 BAXS 0.30%）", () => {
  const realOrder = {
    id: "CNH-20261221-664G",
    net: "ANUBIS",
    asset: "DAI",
    usdt: 250,
    actualAmt: 250,
    creditedAmt: 250,
    actualCnh: 1631.72,
    quote: {
      equivUsdt: 250,
      usdGross: 249.70,
      platformFeeBps: 170,
      platformFeeUsd: 4.2449,
      spreadUsd: 9.99, // DAI 订单即使存在脏 spreadUsd 也绝不计入
      baxsFeeBps: 30,
      baxsCryptoFeeUsd: 0.7491,
      cnhNet: 1631.72
    }
  };
  const r = calcOrderPlatformFee(realOrder);
  assert.equal(r.volUsd, 250);
  assert.equal(r.spreadUsd, 0);
  assert.equal(r.feeUsd, 4.2449);
  assert.equal(r.baxsFeeUsd, 0.7491);
  assert.equal(r.cnhNet, 1631.72);
  assert.ok(r.feeUsd < 5, "平台净费绝不可能等于 250 DAI 本金");

  // AiLGNS 才计入滑点差价
  const ailOrd = {
    id: "CNH-20261221-AIL1",
    net: "ANUBIS",
    asset: "AILGNS",
    usdt: 1000,
    quote: { equivUsdt: 1000, usdGross: 1000, platformFeeUsd: 17, spreadUsd: 3, baxsCryptoFeeUsd: 3 }
  };
  assert.equal(calcOrderPlatformFee(ailOrd).feeUsd, 20);

  // 历史测试单强制归零
  const legacy = calcOrderPlatformFee({ id: "CNH-20261217-CFE8", usdt: 100, quote: { platformFeeUsd: 1.7 } });
  assert.equal(legacy.feeUsd, 0);
  assert.equal(legacy.volUsd, 0);
});

test("2. sliceOrderKeyBytes32 & planOrderSlices 字节级一致 + 超 200 切片返回 null（fail-closed）", () => {
  assert.equal(SEL_IS_ORDER_SWEPT, "0xf978d778");
  assert.equal(SEL_SWEEPER_LIMITS, "0x860aefcf");
  assert.equal(
    sliceOrderKeyBytes32("CNH-20261221-664G", 0),
    "0x9fa0301352f5ccd6906c4c2861261a7574e3139e57724312984c26a1e2d62963"
  );
  const s120k = planOrderSlices("CNH-20261221-BIG1", 120000, 50000);
  assert.equal(s120k.length, 3);
  assert.equal(s120k.reduce((a, x) => a + x.amtDai, 0), 120000);

  // 超过 200 切片必须返回 null 触发保守全额预留，绝不静默返回 [] 放行
  assert.equal(planOrderSlices("CNH-20261221-HUGE", 5000, 10), null);
});

test("3. lookupCnhAnubisTxs 突破 look<30 上限（120 笔批量精准识别 + 故障 fail-closed）", async () => {
  const db = createMockD1();
  const kv = createMockKV();
  const cnhTxs = [];
  for (let i = 0; i < 120; i++) {
    const tx = "0x" + (i + 1).toString(16).padStart(64, "a");
    cnhTxs.push(tx);
    await db.prepare("INSERT INTO cnh_tx_claims (net, tx_hash, order_id, claimed_at) VALUES ('ANUBIS', ?, ?, ?)")
      .bind(tx, "CNH-20261221-T" + i, Date.now()).run();
  }
  const realOtherTx = "0x" + "f".repeat(64);
  const res = await lookupCnhAnubisTxs(db, kv, [...cnhTxs, realOtherTx]);
  assert.equal(res.complete, true);
  assert.equal(res.matched.size, 120);
  assert.equal(res.matched.has(realOtherTx), false);

  const downRes = await lookupCnhAnubisTxs(null, kv, cnhTxs.slice(0, 60));
  assert.equal(downRes.complete, false);
});

test("4. 历史补录 + 51 笔超批 complete=false 防误缓存 + missing_kv 防饥饿 + legacy_test 不进 doneAll + 状态单调防回退", async () => {
  const db = createMockD1();
  const kv = createMockKV();
  const t664Done = 1797834392103; // BJ 2026-12-21 14:26
  const t664Create = 1797828480248;
  const tx664 = "0x" + "1".repeat(64);
  const txLegacy = "0x" + "9".repeat(64);
  const txMissing = "0x" + "8".repeat(64);

  await kv.put("cnh:o:CNH-20261221-664G", JSON.stringify({
    id: "CNH-20261221-664G", net: "ANUBIS", asset: "DAI", depositAddr: CNH_TREASURY,
    wallet: "0xabc1000000000000000000000000000000000001", txHash: tx664, status: "done",
    usdt: 250, actualAmt: 250, creditedAmt: 250, actualCnh: 1631.72,
    createdAt: t664Create, doneAt: t664Done,
    quote: { equivUsdt: 250, usdGross: 249.70, platformFeeUsd: 4.2449, baxsCryptoFeeUsd: 0.7491, cnhNet: 1631.72 }
  }));
  await kv.put("cnh:o:CNH-20261217-CFE8", JSON.stringify({
    id: "CNH-20261217-CFE8", net: "ANUBIS", asset: "DAI", status: "done", usdt: 50,
    createdAt: 1797488600000, doneAt: 1797488700000, quote: { platformFeeUsd: 0.85 }
  }));

  await db.prepare("INSERT INTO cnh_tx_claims (net, tx_hash, order_id, claimed_at) VALUES ('ANUBIS', ?, ?, ?)").bind(tx664, "CNH-20261221-664G", t664Create + 3600e3).run();
  await db.prepare("INSERT INTO cnh_locks (order_id, state, baxs_ref, actual_cnh_fen, done_at, updated_at) VALUES (?, 'done', 'FO1', 163172, ?, ?)").bind("CNH-20261221-664G", t664Done, t664Done).run();
  await db.prepare("INSERT INTO cnh_tx_claims (net, tx_hash, order_id, claimed_at) VALUES ('ANUBIS', ?, ?, ?)").bind(txLegacy, "CNH-20261217-CFE8", 1797488600000).run();
  await db.prepare("INSERT INTO cnh_locks (order_id, state, done_at, updated_at) VALUES (?, 'done', 1797488700000, 1797488700000)").bind("CNH-20261217-CFE8").run();
  await db.prepare("INSERT INTO cnh_tx_claims (net, tx_hash, order_id, claimed_at) VALUES ('ANUBIS', ?, ?, ?)").bind(txMissing, "CNH-20261216-GONE", 1797400000000).run();

  const rev = await loadCnhDailyRevenue(db, kv, ["2026-12-21", "2026-12-17"]);
  assert.equal(rev.ok, true);
  assert.equal(rev.complete, true);
  assert.equal(rev.byDay["2026-12-21"].feeUsd, 4.24);
  assert.equal(rev.byDay["2026-12-21"].u, 1);
  assert.equal(rev.byDay["2026-12-17"], undefined);

  // 二次 sync 必须 0 漂移（legacy_test 与 missing_kv 绝不再重复触发）
  const s2 = await syncMissingCnhRevRows(db, kv, 50);
  assert.equal(s2.synced, 0);
  assert.equal(s2.complete, true);

  // loadCnhAdminSummary 的 doneAll 绝不能包含 legacy_test
  const sum = await loadCnhAdminSummary(db, kv, t664Done + 1000);
  assert.equal(sum.doneAll, 1);
  assert.equal(sum.doneFeeUsdAll, 4.24);

  // 迟到并发非终态写入绝不能把 done 订单回退为 baxs_processing，也不得把 claimed_at 倒退回 createdAt
  await upsertCnhRevOrder(db, {
    id: "CNH-20261221-664G", net: "ANUBIS", asset: "DAI", status: "baxs_processing",
    usdt: 250, createdAt: t664Create, quote: { platformFeeUsd: 4.2449 }
  });
  const rowAfterStale = await db.prepare("SELECT status, claimed_at, fee_usd FROM cnh_rev_ledger WHERE order_id = 'CNH-20261221-664G'").first();
  assert.equal(rowAfterStale.status, "done");
  assert.equal(rowAfterStale.claimed_at, t664Create + 3600e3);
  assert.equal(rowAfterStale.fee_usd, 4.2449);

  // 显式退款（权威 cnh_locks + 账本同步更新为 refunded）仍正确清零收入
  await db.prepare("UPDATE cnh_locks SET state = 'refunded', updated_at = ? WHERE order_id = 'CNH-20261221-664G'").bind(t664Done + 2000).run();
  await upsertCnhRevOrder(db, {
    id: "CNH-20261221-664G", net: "ANUBIS", asset: "DAI", status: "refunded",
    usdt: 250, createdAt: t664Create, quote: { platformFeeUsd: 4.2449 }
  }, { forceStatus: true });
  const revRefunded = await loadCnhDailyRevenue(db, kv, ["2026-12-21"]);
  assert.equal(revRefunded.byDay["2026-12-21"], undefined);
});

test("5. 51 笔待补录订单触发 hasMore & complete=false（防不完整历史日写进 100 天缓存）", async () => {
  const db = createMockD1();
  const kv = createMockKV();
  const baseT = Date.parse("2026-12-21T03:00:00Z");
  for (let i = 0; i < 55; i++) {
    const id = "CNH-20261221-B" + String(i).padStart(3, "0");
    const tx = "0x" + (i + 100).toString(16).padStart(64, "b");
    await kv.put("cnh:o:" + id, JSON.stringify({
      id, net: "ANUBIS", asset: "DAI", status: "done", usdt: 100,
      wallet: "0x" + (i + 1).toString(16).padStart(40, "c"),
      createdAt: baseT + i * 1000, doneAt: baseT + i * 1000 + 5000,
      quote: { equivUsdt: 100, usdGross: 100, platformFeeUsd: 1.7 }
    }));
    await db.prepare("INSERT INTO cnh_tx_claims (net, tx_hash, order_id, claimed_at) VALUES ('ANUBIS', ?, ?, ?)").bind(tx, id, baseT + i * 1000).run();
  }
  const r1 = await loadCnhDailyRevenue(db, kv, ["2026-12-21"]);
  assert.equal(r1.ok, true);
  assert.equal(r1.complete, false, "首批仅补录 50/55 笔，complete 必须为 false");

  const r2 = await loadCnhDailyRevenue(db, kv, ["2026-12-21"]);
  assert.equal(r2.ok, true);
  assert.equal(r2.complete, true, "第二批全部补齐 55/55 笔后 complete 才为 true");
  assert.equal(r2.byDay["2026-12-21"].n, 55);
  assert.equal(r2.byDay["2026-12-21"].u, 55);
  assert.equal(r2.byDay["2026-12-21"].feeUsd, 93.5);
});

test("6. calcUnsweptCnhPrincipal 抗 50 笔 done 挤占 + done_at 窗口 + RPC fail-closed + walletAlert 拦截", async () => {
  const db = createMockD1();
  const kv = createMockKV();
  await ensureCnhRevSchema(db);
  const nowMs = Date.parse("2026-12-21T08:00:00Z");

  // 1) 较早创建的 100,000 DAI 在途订单（baxs_processing，尚未归集）
  await upsertCnhRevOrder(db, {
    id: "CNH-20261221-WHALE", net: "ANUBIS", asset: "DAI", depositAddr: CNH_TREASURY,
    status: "baxs_processing", usdt: 100000, actualAmt: 100000, creditedAmt: 100000,
    createdAt: nowMs - 3600e3, quote: { equivUsdt: 100000, platformFeeUsd: 1700 }
  }, { claimedAt: nowMs - 3500e3 });

  // 2) 随后涌入 50 笔刚完结（done）且已归集的小单（绝对不能把 WHALE 挤出查询！）
  const sweptKeys = new Set();
  for (let i = 0; i < 50; i++) {
    const id = "CNH-20261221-D" + String(i).padStart(3, "0");
    await upsertCnhRevOrder(db, {
      id, net: "ANUBIS", asset: "DAI", depositAddr: CNH_TREASURY,
      status: "done", usdt: 20, actualAmt: 20, creditedAmt: 20,
      createdAt: nowMs - 1800e3 + i * 1000, doneAt: nowMs - 1200e3 + i * 1000,
      quote: { equivUsdt: 20, platformFeeUsd: 0.34 }
    }, { claimedAt: nowMs - 1800e3 + i * 1000, doneAt: nowMs - 1200e3 + i * 1000 });
    sweptKeys.add(sliceOrderKeyBytes32(id, 0));
  }

  // 3) 一笔建单 3h 前、刚刚 10 分钟前才 done 且未归集的预充池订单（按 done_at 必须在近 2h 窗口内被保护！）
  await upsertCnhRevOrder(db, {
    id: "CNH-20261221-LATEDONE", net: "ANUBIS", asset: "DAI", depositAddr: CNH_TREASURY,
    status: "done", usdt: 5000, actualAmt: 5000, creditedAmt: 5000,
    createdAt: nowMs - 3 * 3600e3, doneAt: nowMs - 600e3,
    quote: { equivUsdt: 5000, platformFeeUsd: 85 }
  }, { claimedAt: nowMs - 3 * 3600e3, doneAt: nowMs - 600e3 });

  // 4) 一笔全部 creditedAmt 切片已归集但存在 200 DAI 超付差额的订单 + 一笔在途 AiLGNS 单（必须分别保留 200 DAI 与 15 AiLGNS！）
  await upsertCnhRevOrder(db, {
    id: "CNH-20261221-EXCESS", net: "ANUBIS", asset: "DAI", depositAddr: CNH_TREASURY,
    status: "baxs_processing", usdt: 1000, actualAmt: 1200, creditedAmt: 1000,
    createdAt: nowMs - 1000e3, quote: { equivUsdt: 1000, platformFeeUsd: 17 }
  }, { claimedAt: nowMs - 900e3 });
  sweptKeys.add(sliceOrderKeyBytes32("CNH-20261221-EXCESS", 0));

  await upsertCnhRevOrder(db, {
    id: "CNH-20261221-AILIN", net: "ANUBIS", asset: "AiLGNS", depositAddr: CNH_TREASURY,
    status: "usdt_received", usdt: 150, actualAmt: 15, creditedAmt: 15,
    createdAt: nowMs - 800e3, quote: { equivUsdt: 150, platformFeeUsd: 2.55 }
  }, { claimedAt: nowMs - 700e3 });

  const mockRpc = async (calls) => {
    const out = {};
    for (const c of calls) {
      assert.equal(c.params[1], "0x15380e0", "所有 RPC 查询必须锁定同一块高快照");
      const data = c.params[0].data;
      if (data === SEL_SWEEPER_LIMITS) {
        const w0 = (50000n * 10n ** 18n).toString(16).padStart(64, "0");
        const w1 = (1500000n * 10n ** 18n).toString(16).padStart(64, "0");
        out[c.id] = "0x" + w0 + w1;
      } else if (data.startsWith(SEL_IS_ORDER_SWEPT)) {
        const key = "0x" + data.slice(10);
        out[c.id] = sweptKeys.has(key) ? ("0x" + "0".repeat(63) + "1") : ("0x" + "0".repeat(64));
      }
    }
    return out;
  };

  const res = await calcUnsweptCnhPrincipal(db, kv, mockRpc, { nowMs, blockTag: "0x15380e0", requireBlockTag: true });
  assert.equal(res.ok, true);
  assert.equal(res.pendingDai, 105200, "必须同时保护 100k 在途单 + 刚 done 未归集的 5k 单 + 切片已扫但超付的 200 DAI");
  assert.equal(res.pendingAil, 15, "必须独立保留主钱包内 15 AiLGNS 在途客户本金");
  assert.equal(res.pendingN, 3);

  // walletAlert 同时扣除 105,200 DAI + 15 AiLGNS 后不误报
  assert.equal(walletAlert(20, 107200, 100, 14, res.pendingDai, res.ok, res.pendingAil), null);
  assert.ok(walletAlert(120, 107200, 100, 14, res.pendingDai, res.ok, res.pendingAil));

  // RPC 故障时 fail-closed：保守保留全部 baxs_processing + 近 15m done（=106,200），置 ok=false，且 walletAlert 强制静默！
  const failRes = await calcUnsweptCnhPrincipal(db, kv, async () => ({}), { nowMs, blockTag: "0x15380e0", requireBlockTag: true });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.pendingDai, 106200);
  assert.equal(failRes.pendingAil, 15);
  assert.equal(walletAlert(0, 500000, 10, 14, failRes.pendingDai, failRes.ok, failRes.pendingAil), null, "核验失败时 walletAlert 必须 fail-closed 拦截催转");
});

test("7. flowClassify 与 outsidePays 彻底排除 Sweeper V1/V2 退回资金", () => {
  const padAddr = (a) => "0x" + a.slice(2).toLowerCase().padStart(64, "0");
  const transferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const daiAddr = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  const valHex = "0x" + (250n * 10n ** 18n).toString(16).padStart(64, "0");
  const ins = [
    { address: daiAddr, topics: [transferTopic, padAddr(CNH_SWEEPER_V1), padAddr(CNH_TREASURY)], data: valHex, transactionHash: "0x" + "2".repeat(64) },
    { address: daiAddr, topics: [transferTopic, padAddr(CNH_SWEEPER_V2), padAddr(CNH_TREASURY)], data: valHex, transactionHash: "0x" + "3".repeat(64) }
  ];
  const classified = flowClassify(ins, [], [], [], [], () => "2026-12-21", {}, {}, []);
  assert.equal(classified.rec.length, 0, "Sweeper V1/V2 returnToTreasury 绝不得计入 flowClassify 收入");
  const filtered = outsidePays({
    pays: [
      { from: CNH_SWEEPER_V1.toUpperCase(), chain: "anubis", amt: 250, tx: "0x" + "2".repeat(64) },
      { from: CNH_SWEEPER_V2, chain: "anubis", amt: 500, tx: "0x" + "3".repeat(64) },
      { from: "0x1111111111111111111111111111111111111111", chain: "anubis", amt: 20, tx: "0x" + "4".repeat(64) }
    ]
  }, null);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].amt, 20);
});

test("8. upsertCnhRevOrder 占位符数量必须与 bind 参数一致，forceStatus 可回写 updated_at", async () => {
  const db = createMockD1();
  const mismatches = [];
  const rawPrepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    const stmt = rawPrepare(sql);
    const rawBind = stmt.bind.bind(stmt);
    stmt.bind = (...args) => {
      const placeholders = (String(sql).match(/\?/g) || []).length;
      if (placeholders !== args.length) mismatches.push({ placeholders, binds: args.length, sql: String(sql).slice(0, 80) });
      return rawBind(...args);
    };
    return stmt;
  };

  await ensureCnhRevSchema(db);
  const t0 = Date.now();
  await upsertCnhRevOrder(db, {
    id: "CNH-20261221-BIND", net: "ANUBIS", asset: "DAI", status: "done",
    usdt: 100, actualAmt: 100, creditedAmt: 100, createdAt: t0, doneAt: t0,
    quote: { platformFeeUsd: 1.7 }
  }, { claimedAt: t0, doneAt: t0 });
  const before = await db.prepare("SELECT status, updated_at FROM cnh_rev_ledger WHERE order_id = ?")
    .bind("CNH-20261221-BIND").first();
  await new Promise((r) => setTimeout(r, 5));
  await upsertCnhRevOrder(db, {
    id: "CNH-20261221-BIND", net: "ANUBIS", asset: "DAI", status: "pending_usdt",
    usdt: 100, actualAmt: 50, creditedAmt: 50, createdAt: t0,
    quote: { platformFeeUsd: 1.7 }
  }, { forceStatus: true, claimedAt: t0 });
  const after = await db.prepare("SELECT status, updated_at, actual_amt FROM cnh_rev_ledger WHERE order_id = ?")
    .bind("CNH-20261221-BIND").first();

  assert.deepEqual(mismatches, [], "D1 要求 ? 占位符数量与 bind 参数完全一致");
  assert.equal(after.status, "pending_usdt");
  assert.equal(after.actual_amt, 50);
  assert.ok(after.updated_at > before.updated_at, "forceStatus 必须同时刷新 updated_at");
});
