#!/usr/bin/env node
// 本地预览演练：在本机起两个互相独立的源（主站 localhost:端口 / 游戏域名 127.0.0.1:端口），用和线上同一套 _headers 规则，
// 把一个已验收的 bundle 完整走一遍：发布 → 上线后检查 → 主站体检 → 重跑不重复 → 暂停 / 下架开关；
// 再演示：不合格候选被拦截、上线后检查失败自动回滚（旧游戏保留）。结果写成 docs/开源小游戏/预览验收报告.md。
//   （可选 --intro <md 文件>：把一段说明插在报告最前面；--shots <目录>：保存截图；--real-summaries a.json,b.json：把真实候选的验收结果也列进「被拦截」表）
//   node tools/arcade/demo-local.mjs --bundle <evaluate 产出的 out 目录> --out <工作目录> [--report docs/开源小游戏/预览验收报告.md]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { ROOT, loadConfig, readJson, writeJson, makeLog, localParts, treeHash, walk, rmrf, sha256 } from "./lib.mjs";
import { serve } from "./devserver.mjs";
import { publish, rollback, dirTarget, headersAllowGames } from "./publish.mjs";
import { postcheck } from "./postcheck.mjs";
import { evaluateCandidate } from "./pipeline.mjs";
import { buildEntry } from "./run.mjs";
import { finalScore } from "./select.mjs";

const argv = process.argv.slice(2), arg = (k, d) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : d; };
const BUNDLE_OUT = path.resolve(arg("bundle")), WORK = path.resolve(arg("out", fs.mkdtempSync(path.join(os.tmpdir(), "arcade-demo-"))));
const REPORT = arg("report") && path.resolve(arg("report")), SHOTS = arg("shots") && path.resolve(arg("shots"));
const log = makeLog(), R = { steps: [], blocked: [] };
const step = (name, ok, detail) => { R.steps.push({ name, ok, detail }); console.log(`${ok ? "✅" : "❌"} ${name}${detail ? " — " + detail : ""}`); };
rmrf(WORK); fs.mkdirSync(WORK, { recursive: true });

// ── 主站预览目录：把仓库里的站点文件拷一份（不含文档 / 工具 / 声音大文件），_headers 里给 /arcade/* 补上本地游戏域名 ──
function copySite(dest) {
  const skip = new Set([".git", "node_modules", "docs", "tools", "contracts", "functions", "snd", ".github", "node", "hk", ".arcade-out", "arcade"]);
  for (const e of fs.readdirSync(ROOT, { withFileTypes: true })) { if (skip.has(e.name) || e.name.startsWith("_") && e.name !== "_headers") continue; fs.cpSync(path.join(ROOT, e.name), path.join(dest, e.name), { recursive: true }); }
  fs.mkdirSync(path.join(dest, "arcade"), { recursive: true });
  fs.writeFileSync(path.join(dest, "arcade/manifest.json"), JSON.stringify({ version: 1, games: [] })); fs.writeFileSync(path.join(dest, "arcade/control.json"), JSON.stringify({ paused: false, delisted: {} }));
}
const hashSite = (dir) => { const h = {}; for (const f of walk(dir)) if (!f.symlink && !f.rel.startsWith("arcade/")) h[f.rel] = sha256(fs.readFileSync(f.abs)); return h; };

async function mkWorld(name) {
  const mainDir = path.join(WORK, name, "main"), gamesDir = path.join(WORK, name, "games");
  fs.mkdirSync(mainDir, { recursive: true }); fs.mkdirSync(gamesDir, { recursive: true }); copySite(mainDir);
  const main = await serve(mainDir, { host: "localhost" }), games = await serve(gamesDir, { host: "127.0.0.1" });
  const cfg = loadConfig(); cfg.environments.local = { enabled: true, main_branch: "local-main", games_branch: "local-games", main_origin: main.origin, games_origin: games.origin };
  // 主站 _headers：和线上同一份，只是把本地游戏域名加进 /arcade/* 的 frame-src（线上写的是 pages.dev 域名）
  const hp = path.join(mainDir, "_headers"); let h = fs.readFileSync(hp, "utf8");
  h = h.replace(/(\/arcade\/\*[\s\S]*?frame-src )/, `$1${games.origin} `); fs.writeFileSync(hp, h);
  return { mainDir, gamesDir, main, games, cfg, target: dirTarget({ mainDir, gamesDir }), close: async () => { await main.close(); await games.close(); } };
}

// 主站冒烟：手机宽度打开首页路由，收集程序报错；打开「更多」菜单 → 展开销毁乐园 → 看有没有「每日开源小游戏」入口
async function smoke(origin, shotFile) {
  const b = await chromium.launch({ args: ["--no-sandbox"] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "zh-CN" }), p = await ctx.newPage();
  const errors = [], PROGRAM = /TypeError|ReferenceError|SyntaxError|RangeError|is not defined|is not a function|Cannot read/i;
  p.on("pageerror", (e) => { if (PROGRAM.test(e.message)) errors.push(e.message.slice(0, 120)); });
  const routes = {};
  for (const r of ["otc", "names", "oracle", "gxlight", "farm"]) {
    await p.goto(`${origin}/#/${r}`, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    await p.waitForTimeout(2500);
    routes[r] = await p.evaluate(() => ((document.querySelector("main") || document.body).innerText || "").replace(/\s+/g, "").length).catch(() => 0);
  }
  await p.goto(`${origin}/#/otc`, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {}); await p.waitForTimeout(2500);
  await p.locator("#menu-btn").tap().catch(() => {}); await p.waitForTimeout(1000);
  await p.locator('[data-more]:not([data-more="trade"])').first().tap().catch(() => {}); await p.waitForTimeout(700);
  const entryVisible = (await p.evaluate(() => document.body.textContent)).includes("开源小游戏（每日一款）") || (await p.evaluate(() => document.body.textContent)).includes("开源小游戏");
  if (SHOTS && shotFile) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, shotFile) }); }
  await b.close();
  return { errors, routes, entryVisible };
}

async function shoot(url, file, { mobile = true, click = null } = {}) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch({ args: ["--no-sandbox"] });
  const ctx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "zh-CN" } : { viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage(); await p.goto(url, { waitUntil: "load" }).catch(() => {});
  if (click) { await p.locator(click).tap().catch(() => {}); await p.waitForTimeout(2500); }
  await p.screenshot({ path: path.join(SHOTS, file) }); await b.close();
}

// ══ A. 完整流程：授权清楚的游戏 → 发布 → 上线后检查 ══
const entry0 = readJson(path.join(BUNDLE_OUT, "bundle/entry.json"));
const W1 = await mkWorld("A-publish");
const baseline = hashSite(W1.mainDir);
const sm0 = await smoke(W1.main.origin);
const pub = { bundleDir: path.join(BUNDLE_OUT, "bundle"), config: W1.cfg, envName: "local", target: W1.target, log, extraAncestors: [W1.main.origin], headersCheck: false };
step("主站 _headers 已放行游戏域名（线上配置与 config 一致）", headersAllowGames(fs.readFileSync(path.join(ROOT, "_headers"), "utf8"), loadConfig().environments.production.games_origin) && headersAllowGames(fs.readFileSync(path.join(ROOT, "_headers"), "utf8"), loadConfig().environments.preview.games_origin), "preview + production 两个游戏域名都在 /arcade/* 的 frame-src 里");
const r1 = await publish(pub);
step("发布：游戏文件 → 游戏域名侧，页面 + 清单 → 主站 arcade/", r1.published === true, `${entry0.slug} @ ${entry0.source.commit.slice(0, 12)}`);
const pc = await postcheck({ mainOrigin: W1.main.origin, gamesOrigin: W1.games.origin, entry: r1.entry, log });
step("上线后检查：列表页 / 游戏页 / 游戏域名每个文件哈希 / 隔离响应头 / 真浏览器点「开始玩」", pc.ok, pc.fails.join("；"));
const after = hashSite(W1.mainDir);
const changed = Object.keys({ ...baseline, ...after }).filter((k) => baseline[k] !== after[k]);
step("主站原有文件一个字节都没变（arcade/ 之外）", changed.length === 0, `对比 ${Object.keys(baseline).length} 个文件` + (changed.length ? "，变了：" + changed.slice(0, 5).join(",") : ""));
const sm1 = await smoke(W1.main.origin, "5-菜单里出现入口-手机.png");
step("发布前：菜单里没有入口（live.json 不存在）", sm0.entryVisible === false, "");
step("发布后：☰ 更多 → 销毁乐园 里出现「开源小游戏」入口", sm1.entryVisible === true, "");
step("主站原有页面（otc / names / oracle / gxlight / farm）发布前后都正常，无新增程序报错", sm0.errors.length === 0 && sm1.errors.length === 0 && Object.keys(sm1.routes).every((k) => sm0.routes[k] <= 20 || sm1.routes[k] > 20), `程序报错 ${sm0.errors.length}→${sm1.errors.length}；各页文字量（发布前有内容的页，发布后仍有内容） ${JSON.stringify(sm0.routes)}→${JSON.stringify(sm1.routes)}`);
R.smoke = { before: sm0, after: sm1 };
await shoot(`${W1.main.origin}/arcade/`, "1-列表页-手机.png");
await shoot(`${W1.main.origin}/arcade/${entry0.slug}/`, "2-游戏页-手机.png");
await shoot(`${W1.main.origin}/arcade/${entry0.slug}/`, "3-点开始玩后-手机.png", { click: "#ax-play" });
// 响应头抽查
const gh = await fetch(`${W1.games.origin}/${entry0.artifact.path}index.html`); const pgh = await fetch(`${W1.main.origin}/arcade/${entry0.slug}/`);
R.headers = { games_csp: gh.headers.get("content-security-policy"), page_csp: pgh.headers.get("content-security-policy") };
// 幂等 / 当天名额
const r2 = await publish(pub); step("重跑同一天：不重复发布", r2.published === false && r2.reason === "day-used", r2.reason);
// 暂停开关
fs.writeFileSync(path.join(W1.mainDir, "arcade/control.json"), JSON.stringify({ paused: true, delisted: {} }));
const man = readJson(path.join(W1.mainDir, "arcade/manifest.json")); man.games[0].published_local_date = "2000-01-01"; fs.writeFileSync(path.join(W1.mainDir, "arcade/manifest.json"), JSON.stringify(man)); // 把名额让出来，单独验证暂停
const r3 = await publish(pub); step("暂停全部自动发布（control.json paused=true）：发布器停手", r3.published === false && r3.reason === "paused", r3.reason);
fs.writeFileSync(path.join(W1.mainDir, "arcade/control.json"), JSON.stringify({ paused: false, delisted: {} }));
man.games[0].published_local_date = localParts("America/Vancouver").date; fs.writeFileSync(path.join(W1.mainDir, "arcade/manifest.json"), JSON.stringify(man));
await W1.close();

// ══ B. 不合格候选被拦截（假候选 + 真实抓到的候选）══
const FIX = path.join(ROOT, "tools/arcade/fixtures/repos"), config = loadConfig(), manifest = { games: [] };
const fixtures = [["leaky", "含 Google 统计 + 弹窗 + 顶层跳转（静态扫描）"], ["nc-assets", "素材仅限非商用（授权）"], ["no-license", "没有许可证（授权）"], ["needs-build", "需要 npm 构建（v1 不收）"]];
for (const [n, why] of fixtures) {
  const cand = { id: "fixture:" + n, name: n, full_name: "ailgns-fixtures/" + n, owner: "ailgns-fixtures", html_url: "https://github.com/ailgns-fixtures/" + n, description: "", topics: [], spdx: null };
  const ev = await evaluateCandidate({ cand, work: path.join(WORK, "B"), config, manifest, log, repoDir: path.join(FIX, n), sha: "a".repeat(40) });
  R.blocked.push({ id: cand.id, kind: "夹具", stage: ev.stage, reasons: ev.reasons, accepted: ev.accepted }); step(`拦截：${n}`, !ev.accepted, `${ev.stage}：${ev.reasons.join("；").slice(0, 140)}`);
}
{ // 运行时才拼出外链的游戏：静态扫描扫不到，必须靠浏览器实测拦下
  const { verifyArtifact } = await import("./verify.mjs");
  const rep = await verifyArtifact({ artifactDir: path.join(ROOT, "tools/arcade/fixtures/artifacts/leaky-runtime"), slug: "leaky-runtime", sha: "b".repeat(40), config, outDir: path.join(WORK, "B/shots") });
  R.blocked.push({ id: "fixture:leaky-runtime", kind: "夹具", stage: "浏览器验收", reasons: [...new Set(rep.reasons)].slice(0, 4), accepted: rep.passed }); step("拦截：运行时偷偷外联 / 弹窗 / alert 的游戏（浏览器实测）", !rep.passed, [...new Set(rep.reasons)].slice(0, 2).join("；").slice(0, 160));
}
for (const f of (arg("real-summaries", "") || "").split(",").filter(Boolean)) { // 真实候选的验收结果（来自 evaluate 的 summary.json）
  const s = readJson(f, null); if (!s) continue;
  for (const e of s.evaluated.filter((x) => !x.accepted)) R.blocked.push({ id: e.id, kind: "真实", stage: e.stage, reasons: e.reasons, accepted: false });
  R.prefilter_rejected = (R.prefilter_rejected || 0) + (s.rejected_prefilter || []).length; // 初筛拦掉的只记个数，不逐条列
}

// ══ C. 上线后检查失败 → 自动回滚这一款，旧游戏保留 ══
const W2 = await mkWorld("C-rollback");
const today = localParts("America/Vancouver").date;
{ // 先把 A 里上线的那款放进来当「旧游戏」（日期改成昨天）
  const old = JSON.parse(JSON.stringify(entry0)); old.published_local_date = "2026-11-30"; old.published_at = "2026-11-30T17:17:00.000Z";
  const t0 = W2.target; fs.cpSync(path.join(BUNDLE_OUT, "bundle/artifact"), path.join(W2.gamesDir, old.artifact.path), { recursive: true });
  const { gamesHeaders } = await import("./site.mjs"); fs.writeFileSync(path.join(W2.gamesDir, "_headers"), gamesHeaders([W2.main.origin]));
  fs.writeFileSync(path.join(W2.mainDir, "arcade/manifest.json"), JSON.stringify({ version: 1, games: [old] }));
  const { renderSite } = await import("./render.mjs"); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "r-")); renderSite({ manifest: { games: [old] }, control: { paused: false, delisted: {} }, config: W2.cfg, envName: "local", outDir: tmp });
  fs.cpSync(tmp, path.join(W2.mainDir, "arcade"), { recursive: true }); fs.writeFileSync(path.join(W2.mainDir, `arcade/${old.slug}/LICENSE.txt`), "x");
}
// 新一款：授权清楚的小游戏夹具（我们自己的测试夹具，代码绘制、无素材）
const cand2 = { id: "fixture:good-tap", name: "Tap Dots", full_name: "ailgns-fixtures/good-tap", owner: "ailgns-fixtures", html_url: "https://github.com/ailgns-fixtures/good-tap", description: "A tiny touch game", topics: [], spdx: "MIT", genre: "other", source: "fixture", metrics: { stars_total: 0, stars_7d: null }, components: { heat: null, playability: 1, startup: null, novelty: 1 }, missing: ["heat"], score: 1, confidence: 0.6 };
const ev2 = await evaluateCandidate({ cand: cand2, work: path.join(WORK, "C"), config, manifest: { games: [] }, log, repoDir: path.join(FIX, "good-tap"), sha: "d".repeat(40) });
step("回滚演示：新游戏通过验收并发布", ev2.accepted, ev2.slug);
const entry2 = buildEntry({ cand: cand2, ev: ev2, rank: 1, pool: 1, sampledAt: new Date().toISOString(), fin: finalScore(cand2, ev2.verification, config), config, today });
const b2 = path.join(WORK, "C/bundle"); fs.mkdirSync(b2, { recursive: true }); fs.cpSync(ev2.artifact_dir, path.join(b2, "artifact"), { recursive: true }); writeJson(path.join(b2, "entry.json"), entry2);
const p2 = await publish({ bundleDir: b2, config: W2.cfg, envName: "local", target: W2.target, log, extraAncestors: [W2.main.origin], headersCheck: false });
step("发布成功（此时游戏域名正常）", p2.published === true, entry2.slug);
// 事故：游戏域名那边坏了（文件丢了一个 / 被改了）
const victim = path.join(W2.gamesDir, entry2.artifact.path, "index.html"); fs.writeFileSync(victim, fs.readFileSync(victim, "utf8") + "\n<!-- 被动过 -->");
const pc2 = await postcheck({ mainOrigin: W2.main.origin, gamesOrigin: W2.games.origin, entry: entry2, log });
step("上线后检查发现问题（游戏文件哈希与清单不一致）", pc2.ok === false, pc2.fails.join("；").slice(0, 160));
if (!pc2.ok) rollback({ target: W2.target, config: W2.cfg, envName: "local", slug: entry2.slug, reason: pc2.fails.join("；"), log });
const hubHtml = await (await fetch(`${W2.main.origin}/arcade/`)).text(), mf = readJson(path.join(W2.mainDir, "arcade/manifest.json"));
step("回滚后：列表里没有失败的这款", !hubHtml.includes(`/arcade/${entry2.slug}/`), "");
step("回滚后：旧游戏仍在列表里、仍能玩（上线后检查通过）", hubHtml.includes(`/arcade/${entry0.slug}/`) && (await postcheck({ mainOrigin: W2.main.origin, gamesOrigin: W2.games.origin, entry: mf.games.find((g) => g.slug === entry0.slug), log })).ok, entry0.slug);
step("回滚后：失败游戏的文件已从游戏域名删除；清单里记为 rolled_back", !fs.existsSync(path.join(W2.gamesDir, "g", entry2.slug)) && mf.games.find((g) => g.slug === entry2.slug).status === "rolled_back", "");
const pageStub = await (await fetch(`${W2.main.origin}/arcade/${entry2.slug}/`)).text();
step("回滚后：该游戏页变成「已下架」且 noindex", /已下架/.test(pageStub) && /noindex/.test(pageStub), "");
// 单款下架开关（对旧游戏）
rollback({ target: W2.target, config: W2.cfg, envName: "local", slug: entry0.slug, reason: "演示：单款下架", kind: "delisted", log });
const hub3 = await (await fetch(`${W2.main.origin}/arcade/`)).text(), live3 = await (await fetch(`${W2.main.origin}/arcade/live.json`)).json();
step("单款下架开关：从列表消失，live.json 计数归零（菜单入口随之隐藏）", !hub3.includes(`/arcade/${entry0.slug}/`) && live3.n === 0, JSON.stringify(live3));
await shoot(`${W2.main.origin}/arcade/`, "4-下架后列表页-手机.png");
const sm3 = await smoke(W2.main.origin);
step("单款下架后：菜单入口随之消失", sm3.entryVisible === false, "");
await W2.close();

R.entry = { slug: entry0.slug, title: entry0.title, source: entry0.source, license: entry0.license.code, assets: entry0.license.assets, selection: entry0.selection, verification: entry0.verification, artifact: { path: entry0.artifact.path, files: entry0.artifact.files, bytes: entry0.artifact.bytes } };
writeJson(path.join(WORK, "demo-result.json"), R);
const okAll = R.steps.every((s) => s.ok);
console.log(okAll ? "\n全部演练通过" : "\n有演练步骤未通过");
if (REPORT) {
  const L = [];
  L.push(`# 开源小游戏 · 本地预览验收报告`, "", `生成时间：${new Date().toISOString()}（温哥华日期 ${today}）`, "", "> 说明：本报告来自**本机预览演练**（两个互相独立的源 `localhost` 与 `127.0.0.1`，用的就是仓库里的 `_headers` 规则 + 发布器 + 上线后检查）。**没有**推送到 Cloudflare 的预览站（本次执行环境不能推送 `sig-preview`、也不能运行 GitHub Actions），所以 Cloudflare 上的真实部署联调要等你启用后跑一次，见 `启用说明.md`。", "");
  const introFile = arg("intro"); if (introFile && fs.existsSync(introFile)) L.push(fs.readFileSync(introFile, "utf8"));
  L.push("## 1. 完整流程用的真实游戏", "", `- 游戏：**${entry0.title}**（\`${entry0.slug}\`）`, `- 原项目：${entry0.source.url}`, `- 锁定提交：\`${entry0.source.commit}\``, `- 原作者：${entry0.source.owner}；版权行：${(entry0.license.attribution.copyright || []).join(" / ")}`, `- 代码许可证：${entry0.license.code}；素材：${entry0.license.assets.status}（${entry0.license.assets.count} 个文件${entry0.license.assets.licenses.length ? "，依据 " + entry0.license.assets.licenses.join("、") : ""}）`, `- 选中依据：${entry0.selection.reason}`, `- 原始指标（${entry0.selection.sampled_at}）：\`${JSON.stringify(entry0.selection.metrics)}\``, `- 验收：手机启动 ${entry0.verification.mobile.startup_ms} ms（模拟 1.6 Mbps + 4 倍降速 CPU），${entry0.artifact.files} 个文件 ${(entry0.artifact.bytes / 1024).toFixed(0)} KB`, "");
  L.push("## 2. 演练步骤结果", "", "| 步骤 | 结果 | 说明 |", "|---|---|---|", ...R.steps.map((s) => `| ${s.name} | ${s.ok ? "✅" : "❌"} | ${String(s.detail || "").replace(/\|/g, "/").slice(0, 200)} |`), "");
  L.push("## 3. 被拦截的候选", "", `（初筛阶段另外拦掉 ${R.prefilter_rejected || 0} 个，未逐条列出；下面是走完整流水线后被拦的。）`, "", "| 候选 | 类型 | 卡在 | 原因 |", "|---|---|---|---|", ...R.blocked.map((b) => `| ${b.id} | ${b.kind} | ${b.stage} | ${String(b.reasons.join("；")).replace(/\|/g, "/").slice(0, 220)} |`), "");
  L.push("## 4. 实测响应头", "", "游戏域名（隔离）：", "```", String(R.headers.games_csp), "```", "主站游戏页：", "```", String(R.headers.page_csp), "```", "", "## 5. 主站冒烟（手机宽度，发布前后对比）", "", "```", `发布前：${JSON.stringify(R.smoke.before)}`, `发布后：${JSON.stringify(R.smoke.after)}`, "```", "", "（线上 `live-check` 任务会在真实站点上跑完整的 `tools/healthcheck.mjs`；本机没有 `/api` 函数，那个脚本在本机的首页导航会超时，所以本地演练用上面这个冒烟代替。）", "");
  fs.mkdirSync(path.dirname(REPORT), { recursive: true }); fs.writeFileSync(REPORT, L.join("\n") + "\n");
}
process.exit(okAll ? 0 : 1);
