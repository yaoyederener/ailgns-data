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

test("plan A lifecycle: simplified submit + AI instant 5 LGNS payout + AI reject/fallback + anti-dup + admin toggle", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "airdrop-test-"));
  const payouts = [];
  let aiNext = { ok: true, pass: true, why: "截图为已发布的 DeBox 动态并含 ailgns.dev 海报" };

  const { server, hotWallet } = createAirdropServer({
    dataDir: tmpDir,
    adminKey: "test-secret-key",
    readBalancesFn: async () => ({ lgnsRaw: "7635000000000", lgns: 7635, gasRaw: "200000000000000000", gas: 0.2 }),
    sendPayoutFn: async (to, rawAmt, lgnsAmount) => {
      payouts.push({ to, rawAmt: rawAmt.toString(), lgnsAmount });
      return { txHash: "0x" + (payouts.length.toString(16).padStart(2, "0")).repeat(32), blockNumber: 12345 + payouts.length };
    },
    aiReviewFn: async () => aiNext
  });

  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api/airdrop`;

  try {
    assert.match(hotWallet.checksumAddress, /^0x[0-9a-fA-F]{40}$/);

    // 1. Public status reflects Plan A defaults (5 LGNS, 500/day, minAgeDays=10, autoApprove=true)
    const st0 = await fetch(`${base}/status`).then(r => r.json());
    assert.equal(st0.ok, true);
    assert.equal(st0.config.rewardLgns, 5);
    assert.equal(st0.config.dailyCap, 500);
    assert.equal(st0.config.minAgeDays, 10);
    assert.equal(st0.config.autoApprove, true);
    assert.equal(st0.stats.todayRemaining, 500);

    // 1b. New DeBox account (< 10 days) is rejected immediately
    const user1 = ethers.Wallet.createRandom();
    const day = bjDay();
    const sig1 = await user1.signMessage(buildSignMessage(user1.address, "chengdu_vip", day));
    const tooNew = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user1.address, deboxId: "chengdu_vip", deboxDays: 5,
        day, signature: sig1, images: [IMG_A]
      })
    });
    assert.equal(tooNew.status, 400);

    // 2. Old account (>= 10 days, NO views/likes/postUrl required!) + AI PASS -> instant on-chain 5 LGNS!
    const sub1 = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user1.address, deboxId: "chengdu_vip", deboxDays: 45,
        day, signature: sig1, images: [IMG_A]
      })
    }).then(r => r.json());
    assert.equal(sub1.ok, true);
    assert.equal(sub1.autoPaid, true);
    assert.equal(sub1.claim.status, "paid");
    assert.equal(payouts.length, 1);
    assert.equal(payouts[0].to, user1.address.toLowerCase());
    assert.equal(payouts[0].rawAmt, "5000000000");

    // 2b. Public status shows unmasked DeBox nickname + full wallet for .ailgns domain lookup
    const st1 = await fetch(`${base}/status`).then(r => r.json());
    assert.equal(st1.recent.length, 1);
    assert.equal(st1.recent[0].debox, "chengdu_vip");
    assert.equal(st1.recent[0].walletFull, user1.address.toLowerCase());

    // 3. Duplicate wallet / screenshot still strictly rejected
    const user2 = ethers.Wallet.createRandom();
    const sig2 = await user2.signMessage(buildSignMessage(user2.address, "other_user", day));
    const dupImg = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user2.address, deboxId: "other_user", deboxDays: 30,
        day, signature: sig2, images: [IMG_A]
      })
    });
    assert.equal(dupImg.status, 400);

    // 4. AI rejects 1st upload (e.g. missing join date) -> friendly aiRejected & user can resubmit immediately
    aiNext = { ok: true, pass: false, ageOk: false, joinDate: "", why: "未看到 DeBox 个人主页加入时间，请补传主页截图" };
    const sub2First = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user2.address, deboxId: "other_user", deboxDays: 30,
        day, signature: sig2, images: [IMG_B]
      })
    }).then(r => r.json());
    assert.equal(sub2First.ok, true);
    assert.equal(sub2First.autoPaid, false);
    assert.equal(sub2First.aiRejected, true);
    assert.equal(sub2First.claim.status, "rejected");

    // 5. User2 resubmits a 2nd time and AI is still unsure -> falls back to pending human review!
    const sub2Second = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user2.address, deboxId: "other_user", deboxDays: 30,
        day, signature: sig2, images: [IMG_C]
      })
    }).then(r => r.json());
    assert.equal(sub2Second.ok, true);
    assert.equal(sub2Second.autoPaid, false);
    assert.equal(sub2Second.claim.status, "pending");

    // 6. Admin approves the fallback claim manually
    const admApp = await fetch(`${base}/admin/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-key": "test-secret-key" },
      body: JSON.stringify({ id: sub2Second.claim.id })
    }).then(r => r.json());
    assert.equal(admApp.ok, true);
    assert.equal(payouts.length, 2);

    // 7. Admin toggles autoApprove=false -> submissions go straight to manual pending queue
    const cfgOff = await fetch(`${base}/admin/config`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-key": "test-secret-key" },
      body: JSON.stringify({ autoApprove: false })
    }).then(r => r.json());
    assert.equal(cfgOff.config.autoApprove, false);

    aiNext = { ok: true, pass: true, why: "should not be called" };
    const user3 = ethers.Wallet.createRandom();
    const sig3 = await user3.signMessage(buildSignMessage(user3.address, "manual_user", day));
    const sub3 = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user3.address, deboxId: "manual_user", deboxDays: 20,
        day, signature: sig3, images: [IMG_D]
      })
    }).then(r => r.json());
    assert.equal(sub3.ok, true);
    assert.equal(sub3.autoPaid, false);
    assert.equal(sub3.claim.status, "pending");
    assert.equal(payouts.length, 2);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
