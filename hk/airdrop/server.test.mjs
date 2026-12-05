import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createAirdropServer, buildSignMessage } from "./server.mjs";

const require = createRequire(import.meta.url);
const { ethers } = require("ethers");

// Minimal valid 1x1 PNG data URLs with distinct pixels
const IMG_A = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const IMG_B = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/58HAAMBAQAYW2X8AAAAAElFTkSuQmCC";
const IMG_C = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=";
const IMG_D = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function bjDay() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

test("manual-review lifecycle: default autoApprove=false + required invitees + admin approve/reject + optional AI toggle", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "airdrop-test-"));
  const payouts = [];
  let aiCalls = 0;
  let aiNext = { ok: true, pass: true, deboxEvm: "0x1111111111111111111111111111111111111111", joinDate: "2025年3月加入", why: "测试通过" };

  const { server, hotWallet } = createAirdropServer({
    dataDir: tmpDir,
    adminKey: "test-secret-key",
    readBalancesFn: async () => ({ lgnsRaw: "7635000000000", lgns: 7635, gasRaw: "200000000000000000", gas: 0.2 }),
    sendPayoutFn: async (to, rawAmt, lgnsAmount) => {
      payouts.push({ to, rawAmt: rawAmt.toString(), lgnsAmount });
      return { txHash: "0x" + (payouts.length.toString(16).padStart(2, "0")).repeat(32), blockNumber: 12345 + payouts.length };
    },
    aiReviewFn: async () => { aiCalls++; return aiNext; },
    verifyDomainFn: async (w) => ({ ok: true, domain: `u${w.slice(2, 6)}.ailgns`, domainNorm: `u${w.slice(2, 6)}.ailgns` })
  });

  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api/airdrop`;

  try {
    assert.match(hotWallet.checksumAddress, /^0x[0-9a-fA-F]{40}$/);

    // 1. Public status defaults to manual review (autoApprove=false)
    const st0 = await fetch(`${base}/status`).then(r => r.json());
    assert.equal(st0.ok, true);
    assert.equal(st0.config.rewardLgns, 5);
    assert.equal(st0.config.dailyCap, 500);
    assert.equal(st0.config.minAgeDays, 10);
    assert.equal(st0.config.autoApprove, false);
    assert.equal(st0.stats.todayRemaining, 500);

    // 1b. Missing invitees is rejected immediately
    const user1 = ethers.Wallet.createRandom();
    const day = bjDay();
    const sig1 = await user1.signMessage(buildSignMessage(user1.address, "chengdu_vip", day));
    const noInv = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user1.address, deboxId: "chengdu_vip", deboxDays: 45,
        day, signature: sig1, images: [IMG_A]
      })
    });
    assert.equal(noInv.status, 400);

    // 1c. New DeBox account (< 10 days) is rejected immediately
    const tooNew = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user1.address, deboxId: "chengdu_vip", invitees: "志愿者+张三、志愿者+李四、志愿者+王五", deboxDays: 5,
        day, signature: sig1, images: [IMG_A]
      })
    });
    assert.equal(tooNew.status, 400);

    // 2. Valid submit goes straight to manual pending queue (0 AI calls, 0 auto-payouts)
    const sub1 = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user1.address, deboxId: "chengdu_vip", invitees: "志愿者+张三、志愿者+李四、志愿者+王五", deboxDays: 45,
        day, signature: sig1, images: [IMG_A]
      })
    }).then(r => r.json());
    assert.equal(sub1.ok, true);
    assert.equal(sub1.autoPaid, false);
    assert.equal(sub1.claim.status, "pending");
    assert.equal(aiCalls, 0);
    assert.equal(payouts.length, 0);

    // 2b. Status & admin list expose invitees
    const stMine = await fetch(`${base}/status?wallet=${user1.address}`).then(r => r.json());
    assert.equal(stMine.mine.invitees, "志愿者+张三、志愿者+李四、志愿者+王五");
    const admList = await fetch(`${base}/admin/list`, { headers: { "x-key": "test-secret-key" } }).then(r => r.json());
    assert.equal(admList.claims[0].invitees, "志愿者+张三、志愿者+李四、志愿者+王五");

    // 2c. Admin approves manually -> instant on-chain 5 LGNS payout!
    const admApp1 = await fetch(`${base}/admin/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-key": "test-secret-key" },
      body: JSON.stringify({ id: sub1.claim.id })
    }).then(r => r.json());
    assert.equal(admApp1.ok, true);
    assert.equal(payouts.length, 1);
    assert.equal(payouts[0].to, user1.address.toLowerCase());
    assert.equal(payouts[0].rawAmt, "5000000000");

    // 2d. Public status shows unmasked DeBox nickname + full wallet
    const st1 = await fetch(`${base}/status`).then(r => r.json());
    assert.equal(st1.recent.length, 1);
    assert.equal(st1.recent[0].debox, "chengdu_vip");
    assert.equal(st1.recent[0].walletFull, user1.address.toLowerCase());

    // 3. Duplicate screenshot strictly rejected
    const user2 = ethers.Wallet.createRandom();
    const sig2 = await user2.signMessage(buildSignMessage(user2.address, "other_user", day));
    const dupImg = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user2.address, deboxId: "other_user", invitees: "志愿者+甲、志愿者+乙、志愿者+丙", deboxDays: 30,
        day, signature: sig2, images: [IMG_A]
      })
    });
    assert.equal(dupImg.status, 400);

    // 4. User2 submits -> admin rejects -> user2 can resubmit with fresh screenshot -> admin approves!
    const sub2First = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user2.address, deboxId: "other_user", invitees: "志愿者+甲、志愿者+乙", deboxDays: 30,
        day, signature: sig2, images: [IMG_B]
      })
    }).then(r => r.json());
    assert.equal(sub2First.ok, true);
    assert.equal(sub2First.claim.status, "pending");

    const rej2 = await fetch(`${base}/admin/reject`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-key": "test-secret-key" },
      body: JSON.stringify({ id: sub2First.claim.id, reason: "只查到 2 人进群，请补齐第 3 位好友" })
    }).then(r => r.json());
    assert.equal(rej2.ok, true);
    assert.equal(rej2.claim.status, "rejected");

    const sub2Second = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user2.address, deboxId: "other_user", invitees: "志愿者+甲、志愿者+乙、志愿者+丙", deboxDays: 30,
        day, signature: sig2, images: [IMG_C]
      })
    }).then(r => r.json());
    assert.equal(sub2Second.ok, true);
    assert.equal(sub2Second.claim.status, "pending");

    const admApp2 = await fetch(`${base}/admin/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-key": "test-secret-key" },
      body: JSON.stringify({ id: sub2Second.claim.id })
    }).then(r => r.json());
    assert.equal(admApp2.ok, true);
    assert.equal(payouts.length, 2);
    assert.equal(aiCalls, 0);

    // 5. Admin can still toggle autoApprove via config endpoint
    const cfgOn = await fetch(`${base}/admin/config`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-key": "test-secret-key" },
      body: JSON.stringify({ autoApprove: true })
    }).then(r => r.json());
    assert.equal(cfgOn.config.autoApprove, true);

    const user3 = ethers.Wallet.createRandom();
    const sig3 = await user3.signMessage(buildSignMessage(user3.address, "auto_user", day));
    const sub3 = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user3.address, deboxId: "auto_user", invitees: "志愿者+赵、志愿者+钱、志愿者+孙", deboxDays: 20,
        day, signature: sig3, images: [IMG_D]
      })
    }).then(r => r.json());
    assert.equal(sub3.ok, true);
    assert.equal(sub3.autoPaid, true);
    assert.equal(payouts.length, 3);
    assert.equal(aiCalls, 1);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
