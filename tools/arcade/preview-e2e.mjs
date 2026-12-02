#!/usr/bin/env node
// 预览演练（本机复刻「主站 + 游戏域名」两个独立来源 + 一个假的远端仓库 + 一个假的 Cloudflare Pages 部署）。
// 完整走一遍：选款 → 授权/扫描/浏览器验收 → 发布（推两条分支）→ 上线后检查 → 重跑不重复 → 次日第二款（最新在前、旧的保留）
//            → 不合格候选被拦 → 部署故障触发自动回滚 → 暂停开关 / 单款下架。
// 用法：node tools/arcade/preview-e2e.mjs <工作目录> [--real]     --real：用真实上游 Quinten/black-hole-square（需要 git 能访问 github.com）
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { RunLog, readJson, writeJson, rmrf, mkdirp } from "./lib/util.mjs";
import { makeFixtures } from "./fixtures/make-fixtures.mjs";
import { pick, publishFromDir, loadConfig } from "./run.mjs";
import { loadCatalog, loadControl, decideRun } from "./lib/state.mjs";
import { createServer } from "./lib/serve.mjs";
import { liveCheck } from "./lib/livecheck.mjs";
import { applyControl, git } from "./lib/publish.mjs";
import { playwright } from "./lib/browser.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "..", "..");
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "arcade-e2e-"))), REAL = process.argv.includes("--real");
process.env.ARCADE_ALLOW_LOCAL_REMOTE = "1";
rmrf(work); mkdirp(work);
const results = [], lines = [];
const say = (s) => { console.log(s); lines.push(s); };
const check = (name, ok, detail = "") => { results.push({ name, ok }); say(`${ok ? "✅" : "❌"} ${name}${detail ? " —— " + detail : ""}`); };

const fx = makeFixtures(path.join(work, "fx")), cands = readJson(fx.candidates), byName = (n) => cands.find((c) => c.name === n);
const bad = cands.filter((c) => !/^good-/.test(c.name));
const bhs = { id: "github:quinten/black-hole-square", source: "github", fullName: "Quinten/black-hole-square", repoUrl: "https://github.com/Quinten/black-hole-square", cloneUrl: "https://github.com/Quinten/black-hole-square.git", pinSha: "4a760a0f3d182c833e345937a0fe4b7704afd737", owner: "Quinten", name: "black-hole-square", description: "Black Hole Square - a puzzle game for js13k 2021 (theme: space)", topics: ["js13k", "puzzle", "html5-game"], defaultBranch: "master", fork: false, archived: false, metrics: { stars: null, forks: null, pushedAt: null }, velocity: { stars7d: null, note: "缺失：本机沙箱 GitHub 接口不通，未采样（真实运行由 CI 采样）" } };
const day = (name, list) => { const f = path.join(work, `cands-${name}.json`); writeJson(f, list); return "file:" + f; };

// ---------- 假远端仓库 + 假 Pages ----------
const remote = path.join(work, "remote.git");
execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
{ const seed = path.join(work, "seed"); mkdirp(seed); const g = (...a) => git(seed, ...a);
  g("init", "-q", "-b", "main"); fs.writeFileSync(path.join(seed, "README.md"), "e2e seed\n"); fs.cpSync(path.join(ROOT, "play"), path.join(seed, "play"), { recursive: true });
  g("add", "-A"); g("commit", "-q", "-m", "seed"); g("remote", "add", "origin", remote); g("push", "-q", "origin", "main"); }
const served = { main: path.join(work, "served-main"), host: path.join(work, "served-host") };
const deploy = (which, branch) => { rmrf(served[which]); execFileSync("git", ["clone", "-q", "--depth", "1", "--branch", branch, "--single-branch", remote, served[which]]); };
deploy("main", "main"); mkdirp(served.host);
let fault = null; // 故障注入：部署后让游戏域名丢掉沙箱响应头
const cfg0 = loadConfig(); cfg0.limits.verifyAtMost = 30;
const siteHeadersText = () => fs.readFileSync(path.join(ROOT, "_headers"), "utf8");
const live = { gamesOrigin: "", siteOrigin: "" };
const hits = [];
const site = await createServer({ roots: (p) => (p === "/play" || p.startsWith("/play/") ? [served.main] : [ROOT]), headersText: siteHeadersText, replace: () => [cfg0.targets.live.gamesOrigin, cfg0.targets.preview.gamesOrigin].map((o) => [o, live.gamesOrigin]), override: (req, u) => { if (u.pathname === "/api/hit") { hits.push(u.searchParams.get("e")); return { status: 204, body: "" }; } return null; } });
const host = await createServer({ roots: () => [served.host], headersText: () => (fault === "no-csp" ? "" : fs.existsSync(path.join(served.host, "_headers")) ? fs.readFileSync(path.join(served.host, "_headers"), "utf8") : "") });
live.siteOrigin = `http://main.test:${site.port}`; live.gamesOrigin = `http://games.test:${host.port}`;
const target = { contentBranch: "main", hostBranch: "arcade-host", siteOrigin: live.siteOrigin, gamesOrigin: live.gamesOrigin, frameAncestors: [live.siteOrigin] };
const cfg = { ...cfg0, targets: { ...cfg0.targets, local: target } };
const hostRules = "MAP main.test 127.0.0.1, MAP games.test 127.0.0.1, MAP * ~NOTFOUND , EXCLUDE 127.0.0.1";
const mapUrl = (u) => u.replace(`http://main.test:${site.port}`, `http://127.0.0.1:${site.port}`).replace(`http://games.test:${host.port}`, `http://127.0.0.1:${host.port}`);
const hooks = (log) => ({
  remote, afterPush: async (which) => { deploy(which === "host" ? "host" : "main", which === "host" ? target.hostBranch : target.contentBranch); if (which === "host" && fault === "no-csp") { /* 服务端按 fault 丢头 */ } },
  check: (entry, phase) => liveCheck({ target, entry, cfg, log, mapUrl, hostRules, waitMs: 6000, intervalMs: 300, expectGone: phase === "after-rollback", playbook: readJson(path.join(HERE, "playbooks", entry.upstream.fullName.replace("/", "__") + ".json"), null) }),
});
const fetchText = async (p) => (await fetch(mapUrl(live.siteOrigin + p))).text();
const catalogNow = () => { deploy("main", "main"); return loadCatalog(served.main); };
// 每次预览用 17:20Z（温哥华 09:20 或 10:20，取决于系统时区库的夏令时规则，都在 09:17 起 8 小时的窗口内）
const NOW = (d) => `2026-12-${String(d).padStart(2, "0")}T17:20:00Z`;
const args = (d, source, extra = {}) => ({ target: "local", source, "content-dir": served.main, now: NOW(d), out: path.join(work, "out-d" + d), ...extra });

try {
  say(`# 每日开源小游戏 · 预览演练记录（本机复刻：主站 ${live.siteOrigin}，游戏域名 ${live.gamesOrigin}）\n`);
  // ---- 0 时间窗口 ----
  { const d = decideRun({ now: new Date("2026-12-01T15:00:00Z"), cfg, catalog: { games: [] }, control: { paused: false, disabled: {} } }); check("温哥华早上还没到点 → 不跑", !d.run && /not_due/.test(d.reason), d.reason);
    const s = decideRun({ now: new Date("2026-07-15T16:20:00Z"), cfg, catalog: { games: [] }, control: { paused: false, disabled: {} } }); check("夏令时 09:20（16:20Z）→ 到点", s.run, s.time); }
  // ---- 1 第一天：dry-run（只选款不发布）----
  const real = REAL ? [bhs] : [byName("good-tapdots")];
  const log1 = new RunLog({ day: 1 }); say("\n## 第 1 天（2026-12-01）\n### dry-run：只选款和验收，不发布");
  const dry = await pick(args(1, day("d1", [...real, ...bad])), cfg, log1);
  check("dry-run 选出了合格候选", !!dry.chosen, dry.chosen && dry.chosen.entry.title);
  check("dry-run 没有推送任何东西", !fs.existsSync(path.join(remote, "refs", "heads", "arcade-host")));
  const rejected = dry.report.evaluated.filter((e) => !e.ok);
  say("\n不合格候选被拦截的原因：\n" + rejected.map((e) => `- ${e.fullName}：${e.reasons.join("；").slice(0, 200)}`).join("\n"));
  for (const [n, re] of [["no-license", /no_license_file/], ["nc-license", /license_not_allowed/], ["gpl-game", /license_not_allowed/], ["tracker-game", /tracker_or_ads/], ["wallet-game", /wallet_api/], ["super-mario-clone", /trademark_ip/], ["font-unknown", /asset_unverified/], ["agent-readme", /agent_instruction_text/], ["leaky-runtime", /csp_violation|outbound_request/], ["no-touch", /no_input_response|blank_screen/], ["needs-build", /needs_build/]]) {
    const e = rejected.find((x) => x.fullName.endsWith("/" + n)); check(`拦截 ${n}`, !!e && re.test(e.reasons.join(";")), e && e.reasons[0].slice(0, 70));
  }
  // ---- 2 第一天：正式发布 ----
  say("\n### 发布");
  const p1 = await pick(args(1, day("d1b", [...real, ...bad])), cfg, log1); let pub1 = await publishFromDir({ ...args(1), accepted: p1.acceptedDir }, cfg, log1, hooks(log1));
  check("第 1 天上线并通过上线后检查", pub1.ok, JSON.stringify(pub1).slice(0, 120));
  let cat = catalogNow(); const g1 = cat.games[0]; check("清单里有 1 条 active", cat.games.length === 1 && g1.status === "active", g1 && g1.slug);
  check("清单记录了来源 / 采样时间 / 原始指标 / 选中理由 / 锁定 commit", !!(g1.selection.source && g1.selection.sampledAt && g1.selection.metrics && g1.selection.reason && /^[0-9a-f]{40}$/.test(g1.upstream.commit)), g1.selection.reason.slice(0, 80));
  const listHtml = await fetchText("/play/"), pageHtml = await fetchText(`/play/${g1.slug}/`);
  check("列表页有入口，游戏页有中文玩法说明、署名、原项目链接、许可证", listHtml.includes(`/play/${g1.slug}/`) && /怎么玩/.test(pageHtml) && pageHtml.includes(g1.upstream.repoUrl) && /署名与授权/.test(pageHtml) && (await fetchText(`/play/${g1.slug}/LICENSE.txt`)).length > 50);
  check("游戏页只有本站脚本，iframe 带受限 sandbox", (pageHtml.match(/<script\b/g) || []).length === 2 && /sandbox="allow-scripts allow-pointer-lock"/.test(pageHtml));
  const hostFiles = execFileSync("git", ["--git-dir", remote, "ls-tree", "-r", "--name-only", target.hostBranch]).toString().split("\n").filter(Boolean);
  check("游戏文件只在游戏域名分支（主站分支里没有游戏代码）", hostFiles.some((f) => f.startsWith(`g/${g1.slug}/`)) && !execFileSync("git", ["--git-dir", remote, "ls-tree", "-r", "--name-only", "main"]).toString().includes("__arcade_shim.js"));
  const mainTouched = execFileSync("git", ["--git-dir", remote, "-c", "core.quotepath=off", "diff", "--name-only", "main~1", "main"]).toString().split("\n").filter(Boolean);
  check("发布提交只动了游戏区文件（play/** 和日志），没碰首页 / dist / functions / 合约", mainTouched.every((f) => /^play\//.test(f) || /^docs\/每日开源小游戏\//.test(f)), mainTouched.join(", ").slice(0, 160));
  // ---- 3 重跑不重复 ----
  const again = decideRun({ now: new Date(NOW(1)), cfg, catalog: catalogNow(), control: loadControl(served.main) }); check("同一天重跑 → 跳过，不重复发布", !again.run && /already_today/.test(again.reason), again.reason);
  const rerun = await pick(args(1, day("d1c", [...real])), cfg, new RunLog()); check("pick 命令同一天重跑也是跳过", !!rerun.skipped && /already_today/.test(rerun.skipped));
  // ---- 4 浏览器里看一眼游戏页 + 统计打点 ----
  { const { chromium } = playwright(); const b = await chromium.launch({ args: ["--no-sandbox", "--host-resolver-rules=" + hostRules] }); const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); const pg = await ctx.newPage();
    mkdirp(path.join(work, "shots")); hits.length = 0;
    await pg.goto(`${live.siteOrigin}/play/${g1.slug}/`); await pg.waitForTimeout(1500); await pg.touchscreen.tap(195, 330); await pg.waitForTimeout(800); await pg.screenshot({ path: path.join(work, "shots", "game-mobile.png"), fullPage: false });
    await pg.screenshot({ path: path.join(work, "shots", "game-mobile-full.png"), fullPage: true });
    check("统计只记 进入 / 开始游玩 / 新访客（不进游戏里）", hits.some((h) => /^g_pe/.test(h)) && hits.some((h) => /^g_pn/.test(h)) && hits.some((h) => /^g_ps/.test(h)), hits.join(","));
    await pg.goto(`${live.siteOrigin}/play/`); await pg.waitForTimeout(500); await pg.screenshot({ path: path.join(work, "shots", "list-mobile.png"), fullPage: true });
    // 回访：把「首次来过」改成昨天，再进一次
    await pg.evaluate(() => localStorage.setItem("ailgns_play_first", "2020-01-01")); hits.length = 0; await pg.goto(`${live.siteOrigin}/play/${g1.slug}/`); await pg.waitForTimeout(800);
    check("老用户回访记为 回访（g_pr），不记新访客", hits.some((h) => /^g_pr/.test(h)) && !hits.some((h) => /^g_pn/.test(h)), hits.join(","));
    await b.close(); }
  // ---- 5 第二天：第二款，最新在前、旧的保留 ----
  const log2 = new RunLog({ day: 2 }); say("\n## 第 2 天（2026-12-02）");
  const p2 = await pick(args(2, day("d2", [byName("good-pairs"), ...bad])), cfg, log2); const pub2 = await publishFromDir({ ...args(2), accepted: p2.acceptedDir }, cfg, log2, hooks(log2));
  check("第 2 天上线第二款", pub2.ok);
  cat = catalogNow(); const order = [...(await fetchText("/play/")).matchAll(/<a class="go" href="\/play\/([a-z0-9-]+)\//g)].map((m) => m[1]);
  check("列表：最新在前，旧游戏保留", order.length === 2 && order[0] === cat.games[0].slug && order[1] === g1.slug, order.join(" > "));
  // ---- 6 第三天：部署故障 → 自动回滚这一条 ----
  const log3 = new RunLog({ day: 3 }); say("\n## 第 3 天（2026-12-03）：注入故障 —— 上线后游戏域名丢掉了沙箱响应头");
  const p3 = await pick(args(3, day("d3", [byName("good-bubbles"), ...bad])), cfg, log3); fault = "no-csp";
  const pub3 = await publishFromDir({ ...args(3), accepted: p3.acceptedDir }, cfg, log3, hooks(log3)); fault = null;
  check("上线后检查发现故障 → 自动回滚", !pub3.ok && pub3.rolledBack, (pub3.reasons || []).join("；").slice(0, 120));
  cat = catalogNow(); const g3 = cat.games.find((g) => g.slug === "bubble-pop" || /bubble/.test(g.slug));
  check("清单里这一条标记为 rolled_back，原因入账", g3 && g3.status === "rolled_back" && g3.rollback.reasons.length > 0, g3 && g3.rollback.reasons[0].slice(0, 60));
  const order3 = [...(await fetchText("/play/")).matchAll(/<a class="go" href="\/play\/([a-z0-9-]+)\//g)].map((m) => m[1]);
  check("回滚后：列表里没有这一条，前两款原样保留", order3.length === 2 && !order3.includes(g3.slug), order3.join(" > "));
  check("回滚后：这一条的页面和游戏文件都撤了", (await fetch(mapUrl(`${live.siteOrigin}/play/${g3.slug}/`))).status === 404 && !execFileSync("git", ["--git-dir", remote, "ls-tree", "-r", "--name-only", target.hostBranch]).toString().includes(`g/${g3.slug}/`));
  const d3 = decideRun({ now: new Date(NOW(3)), cfg, catalog: cat, control: loadControl(served.main) }); check("回滚那天不再补发第二款（名额已用）", !d3.run && /already_today/.test(d3.reason));
  // ---- 7 开关 ----
  const g2 = cat.games.find((g) => g.status === "active" && g.slug !== g1.slug);
  say("\n## 开关");
  const cl = new RunLog();
  await applyControl({ remote, target, log: cl, workDir: path.join(work, "ctl"), action: "pause", reason: "演练暂停", afterPush: async () => deploy("main", "main") });
  const dp = decideRun({ now: new Date(NOW(4)), cfg, catalog: catalogNow(), control: loadControl(served.main) }); check("暂停全部自动发布 → 次日不再跑", !dp.run && /paused_file/.test(dp.reason), dp.reason);
  check("暂停不影响已上线的游戏", (await fetch(mapUrl(`${live.siteOrigin}/play/${g1.slug}/`))).status === 200);
  await applyControl({ remote: remote, target, log: cl, workDir: path.join(work, "ctl2"), action: "resume", afterPush: async () => deploy("main", "main") });
  await applyControl({ remote, target, log: cl, workDir: path.join(work, "ctl3"), action: "disable", slug: g1.slug, reason: "演练单款下架", purge: true, afterPush: async () => deploy("main", "main") });
  deploy("host", target.hostBranch);
  const l4 = [...(await fetchText("/play/")).matchAll(/<a class="go" href="\/play\/([a-z0-9-]+)\//g)].map((m) => m[1]);
  check("单款下架：列表里没有它，页面显示已下架，文件清除；另一款不受影响", !l4.includes(g1.slug) && l4.length === 1 && /已下架/.test(await fetchText(`/play/${g1.slug}/`)) && !fs.existsSync(path.join(served.host, "g", g1.slug)) && (await fetch(mapUrl(`${live.siteOrigin}/play/${g2.slug}/`))).status === 200, l4.join(","));
  const sm = await fetchText("/play/sitemap.xml"); check("sitemap 只含在线游戏", !sm.includes(g1.slug) && sm.includes(g2.slug));
} finally { await site.close(); await host.close(); }
const fail = results.filter((r) => !r.ok);
say(`\n## 结果：${results.length - fail.length}/${results.length} 项通过${fail.length ? "；失败：" + fail.map((f) => f.name).join("、") : ""}`);
fs.writeFileSync(path.join(work, "e2e-report.md"), lines.join("\n") + "\n");
process.exit(fail.length ? 1 : 0);
