#!/usr/bin/env node
// 每日开源小游戏 · 命令行入口
//   node tools/arcade/run.mjs cron                          打印该写进工作流的 cron
//   node tools/arcade/run.mjs decide  --target live          今天要不要跑（写 GITHUB_OUTPUT）
//   node tools/arcade/run.mjs pick    --target live --out DIR [--source live|file:候选.json] [--content-dir DIR] [--force-run]
//   node tools/arcade/run.mjs publish --target live --accepted DIR
//   node tools/arcade/run.mjs control --target live --action pause|resume|disable|enable [--slug X] [--reason 文字] [--purge]
//   node tools/arcade/run.mjs daily   …（pick + publish，本机 / 预览演练用）
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RunLog, readJson, writeJson, mkdirp, rmrf, zoned } from "./lib/util.mjs";
import { loadCatalog, loadControl, decideRun, cronLines } from "./lib/state.mjs";
import { discoverGithub, discoverItch, resolveItchRepos, starVelocity, mergeCandidates } from "./lib/sources.mjs";
import { firstPass } from "./lib/score.mjs";
import { evaluateCandidate, makeDraftVerifier } from "./lib/pipeline.mjs";
import { publishAccepted, applyControl } from "./lib/publish.mjs";
import { liveCheck, hostReady } from "./lib/livecheck.mjs";
import { buildPages } from "./lib/site.mjs";
import { saveCatalog, saveControl } from "./lib/state.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "..", "..");
export const loadConfig = () => readJson(path.join(HERE, "config.json"));

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) { const x = argv[i]; if (x.startsWith("--")) { const k = x.slice(2); const n = argv[i + 1]; if (n === undefined || n.startsWith("--")) a[k] = true; else { a[k] = n; i++; } } else a._.push(x); }
  return a;
}
const ghOut = (k, v) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${String(v).replace(/\n/g, " ")}\n`); };
const summary = (md) => { if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n"); };
const remoteFor = (args) => args.remote || process.env.ARCADE_REMOTE || (process.env.GITHUB_REPOSITORY ? `https://x-access-token:${process.env.ARCADE_PUSH_TOKEN || process.env.GITHUB_TOKEN}@github.com/${process.env.GITHUB_REPOSITORY}.git` : null);

/** 找候选（要联网、要读令牌；和下面「验收」分成两个步骤，验收那一步不带任何令牌） */
export async function discover(cfg, now, log) {
  const gh = await discoverGithub(cfg, now, log), itch = await discoverItch(cfg, now, log), fromItch = await resolveItchRepos(itch, cfg, now);
  let cands = mergeCandidates(gh, fromItch);
  cands.sort((a, b) => (b.metrics.stars || 0) - (a.metrics.stars || 0));
  cands = cands.slice(0, 25);
  for (const c of cands) c.velocity = await starVelocity(c, cfg, now);
  return cands;
}

/** 选款：返回 {chosen?, report} */
export async function pick(args, cfg, log) {
  const target = cfg.targets[args.target]; if (!target) throw new Error("不认识的 target：" + args.target);
  const contentDir = path.resolve(args["content-dir"] || ROOT), catalog = loadCatalog(contentDir), control = loadControl(contentDir), now = args.now ? new Date(args.now) : new Date();
  const d = decideRun({ now, cfg, catalog, control, force: !!args["force-run"] });
  log.info("decide", d.reason, { date: d.date, time: d.time });
  if (!d.run) return { skipped: d.reason, report: { date: d.date, skipped: d.reason } };
  if (args["max-verify"]) cfg.limits.verifyAtMost = Number(args["max-verify"]);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "arcade-pick-")), published = catalog.games.filter((g) => g.status !== "rolled_back").map((g) => ({ slug: g.slug, title: g.title, summary: g.summary, genre: g.genre, upstream: g.upstream }));
  // 1 找候选
  let cands = [];
  if (args.source && args.source.startsWith("file:")) cands = readJson(args.source.slice(5)).map((c) => ({ source: "file", sampledAt: now.toISOString(), metrics: {}, topics: [], ...c }));
  else cands = await discover(cfg, now, log);
  log.info("discover", `候选 ${cands.length} 个`, { sources: [...new Set(cands.map((c) => c.source))] });
  const ranked = firstPass(cands, published, cfg);
  const verifyDraft = makeDraftVerifier({ cfg, siteRoot: ROOT, target, tmp });
  const results = [], qualified = [];
  const buildBudget = { left: cfg.allowBuild ? (cfg.build && cfg.build.maxPerRun) || 4 : 0 };
  let browserRuns = 0; // verifyAtMost 只限「真正进浏览器验收」的数量；只做静态检查就被拒的（要构建、没入口、没授权…）很便宜，上限另算（fetchAtMost）
  for (const c of ranked.slice(0, cfg.limits.fetchAtMost || cfg.limits.verifyAtMost)) {
    if (browserRuns >= cfg.limits.verifyAtMost) break;
    const work = path.join(tmp, "c-" + results.length);
    const r = await evaluateCandidate(c, { cfg, log, work, published, siteRoot: ROOT, nowIso: now.toISOString(), date: d.date, verifyDraft, buildBudget });
    if (r.ok || r.verify) browserRuns++;
    results.push({ id: c.id, fullName: c.fullName, ok: r.ok, reasons: r.reasons || [], scores: c.scores, missing: c.missing, metrics: c.metrics, velocity: c.velocity || null, sampledAt: c.sampledAt, finalScore: r.finalScore || null });
    if (r.ok) { log.info("candidate.accept", `${c.fullName} 通过全部验收，最终得分 ${r.finalScore}`); qualified.push({ ...r, work }); if (qualified.length >= 2) break; }
  }
  const report = { date: d.date, sampledAt: now.toISOString(), pool: ranked.map((c) => ({ id: c.id, firstPass: Number(c.scores.firstPass.toFixed(4)), missing: c.missing })), evaluated: results, chosen: null };
  if (!qualified.length) { log.warn("pick", "今天没有合格候选，跳过（宁可空一天，不凑数）"); return { skipped: "no_qualified_candidate", report }; }
  qualified.sort((a, b) => b.finalScore - a.finalScore);
  const best = qualified[0]; report.chosen = best.entry.slug;
  const out = path.resolve(args.out || path.join(tmp, "out")), acc = path.join(out, "accepted");
  rmrf(acc); mkdirp(acc);
  fs.cpSync(best.artifactDir, path.join(acc, "artifact"), { recursive: true });
  fs.writeFileSync(path.join(acc, "LICENSE.txt"), best.licenseText);
  writeJson(path.join(acc, "manifest.json"), { version: 1, entry: best.entry });
  writeJson(path.join(acc, "report.json"), { ...report, log: undefined });
  return { chosen: best, acceptedDir: acc, report };
}

export async function publishFromDir(args, cfg, log, hooks = {}) {
  const target = cfg.targets[args.target], acc = path.resolve(args.accepted), m = readJson(path.join(acc, "manifest.json"));
  if (m.version !== 1 || !m.entry || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(m.entry.slug)) throw new Error("manifest：清单格式不对");
  const remote = hooks.remote || remoteFor(args); if (!remote) throw new Error("没有推送地址（ARCADE_REMOTE 或 GITHUB_REPOSITORY）");
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcade-pub-"));
  const pbPath = path.join(HERE, "playbooks", m.entry.upstream.fullName.replace("/", "__") + ".json"), playbook = readJson(pbPath, null);
  const check = hooks.check || ((entry, phase) => liveCheck({ target, entry, cfg, log, playbook, expectGone: phase === "after-rollback" }));
  return publishAccepted({ entry: m.entry, artifactDir: path.join(acc, "artifact"), licenseText: fs.readFileSync(path.join(acc, "LICENSE.txt"), "utf8"), report: readJson(path.join(acc, "report.json"), {}) }, { remote, target, cfg, log, workDir, afterPush: hooks.afterPush, check, hostReady: hooks.hostReady || (hooks.remote ? null : (entry) => hostReady({ target, entry })) });
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2), args = parseArgs(rest), cfg = loadConfig(), log = new RunLog({ cmd, target: args.target });
  if (cmd === "init") { // 重新生成 play/ 下的样式 / 脚本 / 列表页（空目录时建出初始状态）
    const t = cfg.targets[args.target || "live"], dir = path.resolve(args["content-dir"] || ROOT);
    if (!fs.existsSync(path.join(dir, "play", "catalog.json"))) saveCatalog(dir, { version: 1, games: [] });
    if (!fs.existsSync(path.join(dir, "play", "control.json"))) saveControl(dir, { version: 1, paused: false, pausedReason: "", disabled: {} });
    console.log(JSON.stringify(buildPages(dir, t))); return;
  }
  if (cmd === "cron") { console.log(cronLines(cfg).join("\n")); return; }
  if (cmd === "decide") {
    const contentDir = path.resolve(args["content-dir"] || ROOT), d = decideRun({ cfg, catalog: loadCatalog(contentDir), control: loadControl(contentDir), force: !!args["force-run"] });
    console.log(JSON.stringify(d)); ghOut("run", d.run); ghOut("reason", d.reason); ghOut("date", d.date); summary(`### 小游戏每日任务\n温哥华 ${d.date} ${d.time}：${d.run ? "开跑" : "不跑"}（${d.reason}）`); return;
  }
  if (cmd === "discover") { const c = await discover(cfg, args.now ? new Date(args.now) : new Date(), log); writeJson(args.out || "candidates.json", c); console.log(`候选 ${c.length} 个 → ${args.out || "candidates.json"}`); return; }
  if (cmd === "pick" || cmd === "daily") {
    const r = await pick(args, cfg, log);
    mkdirp(args.out || "arcade-out"); writeJson(path.join(args.out || "arcade-out", "run-log.json"), { ...log.json(), report: r.report });
    ghOut("picked", !!r.chosen); ghOut("skipped", r.skipped || "");
    summary(`### 小游戏选款\n${r.chosen ? `选中 **${r.chosen.entry.title}**（${r.chosen.entry.upstream.fullName}）\n\n${r.chosen.entry.selection.reason}` : `今天不上线：${r.skipped}`}\n\n候选明细：\n${(r.report.evaluated || []).map((e) => `- ${e.ok ? "✅" : "❌"} ${e.fullName}：${e.ok ? "通过" : e.reasons.join("；")}`).join("\n")}`);
    if (cmd === "pick" || !r.chosen || args["dry-run"]) return;
    args.accepted = r.acceptedDir;
    const p = await publishFromDir(args, cfg, log); console.log(JSON.stringify(p)); if (!p.ok) process.exitCode = 3; return;
  }
  if (cmd === "publish") { const p = await publishFromDir(args, cfg, log); console.log(JSON.stringify(p)); summary(`### 小游戏发布\n${p.ok ? "✅ 已上线并通过上线后检查" : p.rolledBack ? "⚠️ 上线后检查不通过，已自动回滚这一条：" + p.reasons.join("；") : "未发布：" + p.aborted}`); if (!p.ok) process.exitCode = p.rolledBack || p.hostNotReady ? 3 : 0; return; }
  if (cmd === "control") {
    const target = cfg.targets[args.target], remote = remoteFor(args), workDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcade-ctl-"));
    const r = await applyControl({ remote, target, log, workDir, action: args.action, slug: args.slug, reason: args.reason, purge: !!args.purge });
    console.log(JSON.stringify(r)); summary(`### 小游戏开关\n${args.action} ${args.slug || ""}：${r.ok ? "已执行" : r.reason}`); if (!r.ok) process.exitCode = 2; return;
  }
  console.error("用法见文件开头注释"); process.exitCode = 2;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error("运行出错：" + (e && e.stack || e)); process.exitCode = 1; });
