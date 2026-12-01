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

function bjDay() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

test("airdrop full lifecycle: submit, anti-dup, reject+resubmit, admin approve instant 15 LGNS payout", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "airdrop-test-"));
  const payouts = [];
  const { server, hotWallet } = createAirdropServer({
    dataDir: tmpDir,
    adminKey: "test-secret-key",
    readBalancesFn: async () => ({ lgnsRaw: "3000000000000", lgns: 3000, gasRaw: "200000000000000000", gas: 0.2 }),
    sendPayoutFn: async (to, rawAmt, lgnsAmount) => {
      payouts.push({ to, rawAmt: rawAmt.toString(), lgnsAmount });
      return { txHash: "0x" + "ab".repeat(32), blockNumber: 12345 };
    }
  });

  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api/airdrop`;

  try {
    assert.match(hotWallet.checksumAddress, /^0x[0-9a-fA-F]{40}$/);

    // 1. Public status works
    const st0 = await fetch(`${base}/status`).then(r => r.json());
    assert.equal(st0.ok, true);
    assert.equal(st0.config.rewardLgns, 15);
    assert.equal(st0.stats.todayRemaining, 200);
    assert.equal(st0.stats.hotWalletReady, true);

    // 2. Reject underage DeBox account (< 10 days)
    const user1 = ethers.Wallet.createRandom();
    const day = bjDay();
    const sig1 = await user1.signMessage(buildSignMessage(user1.address, "chengdu_vip", day));
    const badAge = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user1.address, deboxId: "chengdu_vip", deboxDays: 5,
        postUrl: "https://debox.pro/moment/1001", views: 45, likes: 5,
        day, signature: sig1, images: [IMG_A]
      })
    });
    assert.equal(badAge.status, 400);

    // 3. Valid submit succeeds
    const okSub = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user1.address, deboxId: "chengdu_vip", deboxDays: 18,
        postUrl: "https://debox.pro/moment/1001", views: 45, likes: 5,
        day, signature: sig1, images: [IMG_A]
      })
    }).then(r => r.json());
    assert.equal(okSub.ok, true);
    assert.equal(okSub.claim.status, "pending");

    // 4. Duplicate wallet / DeBox / screenshot rejected
    const user2 = ethers.Wallet.createRandom();
    const sig2 = await user2.signMessage(buildSignMessage(user2.address, "other_user", day));
    const dupImg = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user2.address, deboxId: "other_user", deboxDays: 25,
        postUrl: "https://debox.pro/moment/2002", views: 50, likes: 6,
        day, signature: sig2, images: [IMG_A]
      })
    });
    assert.equal(dupImg.status, 400);

    // 5. Admin auth blocks wrong key & allows right key
    const noAuth = await fetch(`${base}/admin/list`, { headers: { "x-key": "wrong" } });
    assert.equal(noAuth.status, 403);
    const adm = await fetch(`${base}/admin/list`, { headers: { "x-key": "test-secret-key" } }).then(r => r.json());
    assert.equal(adm.claims.length, 1);

    // 6. Reject frees user1 to resubmit with new screenshot
    const rej = await fetch(`${base}/admin/reject`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-key": "test-secret-key" },
      body: JSON.stringify({ id: okSub.claim.id, reason: "截图模糊请重传" })
    }).then(r => r.json());
    assert.equal(rej.ok, true);

    const resub = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: user1.address, deboxId: "chengdu_vip", deboxDays: 18,
        postUrl: "https://debox.pro/moment/1001", views: 60, likes: 8,
        day, signature: sig1, images: [IMG_B]
      })
    }).then(r => r.json());
    assert.equal(resub.ok, true);

    // 7. Admin 1-click approve executes serialized 15 LGNS payout (15_000_000_000 raw units)
    const app = await fetch(`${base}/admin/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-key": "test-secret-key" },
      body: JSON.stringify({ id: resub.claim.id })
    }).then(r => r.json());
    assert.equal(app.ok, true);
    assert.equal(app.txHash, "0x" + "ab".repeat(32));
    assert.equal(payouts.length, 1);
    assert.equal(payouts[0].to, user1.address.toLowerCase());
    assert.equal(payouts[0].rawAmt, "15000000000");

    // 8. Double-approve impossible
    const app2 = await fetch(`${base}/admin/approve`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-key": "test-secret-key" },
      body: JSON.stringify({ id: resub.claim.id })
    });
    assert.equal(app2.status, 400);
    assert.equal(payouts.length, 1);

    // 9. Public status reflects paid status + masked recent board
    const st1 = await fetch(`${base}/status?wallet=${user1.address}`).then(r => r.json());
    assert.equal(st1.mine.status, "paid");
    assert.equal(st1.mine.txHash, "0x" + "ab".repeat(32));
    assert.equal(st1.stats.todayPaid, 1);
    assert.equal(st1.recent.length, 1);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
