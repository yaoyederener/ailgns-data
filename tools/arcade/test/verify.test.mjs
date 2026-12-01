// 浏览器验收测试（要装 playwright + chromium）：node --test tools/arcade/test/verify.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyArtifact } from "../verify.mjs";
import { loadConfig } from "../lib.mjs";

const A = path.join(path.dirname(new URL(import.meta.url).pathname), "../fixtures/artifacts");
const config = loadConfig();
const run = (name) => verifyArtifact({ artifactDir: path.join(A, name), slug: name, sha: "c".repeat(40), config, outDir: fs.mkdtempSync(path.join(os.tmpdir(), "arcade-shots-")) });

test("好游戏：桌面和手机都能加载，触控能开始 / 操作 / 重开，无报错无越权", async () => {
  const r = await run("good-tap");
  assert.equal(r.passed, true, r.reasons.join("；"));
  assert.ok(r.mobile.responsive_steps >= 3);
  assert.equal(r.headers_ok, true);
});
test("运行时才拼出外链的游戏：外部请求、弹窗、对话框全部被拦截并判不合格（静态扫描扫不到的那种）", async () => {
  const r = await run("leaky-runtime");
  assert.equal(r.passed, false);
  const txt = r.reasons.join("\n");
  assert.match(txt, /violates the following Content Security Policy|外部请求被拦截/); // 浏览器按游戏域名的 CSP 当场拒绝，比事后发现更早
  assert.match(txt, /allow-popups/);   // 弹窗被 sandbox 拒绝
  assert.match(txt, /alert/);          // 对话框被 sandbox 拒绝
  assert.match(txt, /越权行为/);
  assert.ok(r.mobile.violations.some((v) => /example\.com/.test(v)));
});
test("加载后就报错的游戏不合格", async () => {
  const r = await run("js-error");
  assert.equal(r.passed, false);
  assert.match(r.reasons.join(), /页面报错/);
});
test("桌面布局、没做手机适配（页面比屏幕宽）不合格", async () => {
  const r = await run("desktop-only");
  assert.equal(r.passed, false);
  assert.match(r.reasons.join(), /比屏幕宽/);
});
test("只能用键盘玩、触控没反应的不合格", async () => {
  const r = await run("keyboard-only");
  assert.equal(r.passed, false);
  assert.match(r.reasons.join(), /触控|没有响应/);
});
test("运行时才拼出名字去碰钱包对象的游戏不合格（钱包探针）", async () => {
  const r = await run("wallet-sniffer");
  assert.equal(r.passed, false);
  assert.match(r.reasons.join(), /钱包对象/);
});
