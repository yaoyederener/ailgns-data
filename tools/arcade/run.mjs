#!/usr/bin/env node
// 每日开源小游戏 · 命令行入口。工作流里按步骤分开调用（每一步权限不同），本地演练用 `all` 一次跑完。
//   node tools/arcade/run.mjs gate      [--force] [--env preview|production|dry-run]     今天该不该跑（时间窗、开关、名额）
//   node tools/arcade/run.mjs select    --out DIR                                          选款（只读公开接口）
//   node tools/arcade/run.mjs evaluate  --out DIR                                          拉源码、授权、扫描、浏览器验收，选出当天那一款并打包
//   node tools/arcade/run.mjs publish   --out DIR --env preview|production --target git|dir
//   node tools/arcade/run.mjs postcheck --out DIR --env …                                  上线后检查；不过就自动回滚这一款
//   node tools/arcade/run.mjs rollback  --env … --slug X --reason "…"                      回滚 / 下架一款
//   node tools/arcade/run.mjs control   pause|resume|delist|relist [--slug X] [--reason …] 紧急开关
//   node tools/arcade/run.mjs all       --out DIR --mode dry-run|publish --env …           全流程
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ARCADE_DIR, ROOT, loadConfig, loadControl, loadManifest, readJson, writeJson, makeLog, localParts, scheduleGate, dayUsed, SHA_RE } from "./lib.mjs";
import { discover, finalScore, reasonText, scoreCandidates, preFilter } from "./select.mjs";
import { evaluateCandidate } from "./pipeline.mjs";
import { publish, rollback, gitTarget, dirTarget, validateBundle } from "./publish.mjs";
import { postcheck } from "./postcheck.mjs";
import { analyticsKey } from "./render.mjs";
import { gamePathOf } from "./site.mjs";

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith("--")) { const k = argv[i].slice(2); o[k] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true; } else o._.push(argv[i]); }
  return o;
}
const ghOut = (kv) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(kv).map(([k, v]) => `${k}=${v}`).join("\n") + "\n"); };

// 从远端分支读清单（工作流里主站分支和当前检出的不是同一个）
export function remoteFile(branch, rel) {
  try { execFileSync("git", ["fetch", "-q", "origin", branch], { cwd: ROOT, stdio: "pipe" }); return execFileSync("git", ["show", `FETCH_HEAD:${rel}`], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return null; }
}

export function targetEnvOf(config, mode) {
  return mode === "production" ? "production" : "preview";
}

export async function gate(a) {
  const config = loadConfig(), control = loadControl();
  const mode = a.env || config.schedule.mode, out = { run: false, mode, reason: "" };
  if (control.paused) out.reason = "已暂停全部自动发布（control.json paused）";
  else if (!["dry-run", "preview", "production"].includes(mode)) out.reason = "未知模式 " + mode;
  else if (mode === "production" && !(config.environments.production.enabled && config.environments.production.confirmed_by)) out.reason = "生产发布还没有被站长确认启用（environments.production.enabled / confirmed_by）";
  else {
    const envName = mode === "dry-run" ? "preview" : mode, env = config.environments[envName];
    let manifest = loadManifest();
    const rm = remoteFile(env.main_branch, "arcade/manifest.json");
    if (rm) { try { manifest = JSON.parse(rm); } catch (e) { /* 用本地的 */ } }
    const rc = remoteFile(env.main_branch, "arcade/control.json");
    if (rc) { try { if (JSON.parse(rc).paused) { out.reason = `${env.main_branch} 分支上的 control.json 已暂停`; return emit(out); } } catch (e) { /* 忽略 */ } }
    if (a["write-manifest"]) writeJson(path.join(ARCADE_DIR, "manifest.json"), manifest); // 把目标分支上的清单带给后面没有仓库权限的任务（去重 / 近 30 天同玩法排除要用它）
    const g = scheduleGate(config, manifest);
    out.date = g.date; out.now = g.now;
    if (a.force) { out.run = mode === "dry-run" || !g.used; out.reason = out.run ? "手动强制运行" : `温哥华 ${g.date} 已经发布过一款`; }
    else if (!g.inWindow) out.reason = `现在温哥华 ${g.now}，不在 ${config.schedule.local_time} 起 ${config.schedule.window_minutes} 分钟的窗口里`;
    else if (g.used && mode !== "dry-run") out.reason = `温哥华 ${g.date} 已经发布过一款（含回滚的），不重复`;
    else out.run = true;
  }
  return emit(out);
  function emit(o) { console.log(JSON.stringify(o)); ghOut({ run: o.run, mode: o.mode, reason: String(o.reason).replace(/\n/g, " ") }); return o; }
}

export async function selectStep(a, log) {
  const config = loadConfig(), out = a.out;
  fs.mkdirSync(out, { recursive: true });
  const manifest = a["manifest-file"] ? readJson(a["manifest-file"]) : loadManifest();
  const state = readJson(a.state || path.join(out, "state.json"), { rejected: {} });
  let res;
  if (a["candidates-file"]) {
    const all = readJson(a["candidates-file"]), rejected = [], list = [];
    for (const c of all) { const why = preFilter(c, { config, manifest, state }); if (why) rejected.push({ id: c.id, stage: "筛选", reason: why }); else list.push(c); }
    scoreCandidates(list, { weights: config.selection.weights, published: manifest.games, cooldownDays: config.selection.genre_cooldown_days });
    res = { sampled_at: new Date().toISOString(), found: all.length, candidates: list, rejected };
  } else res = await discover({ config, manifest, state, log });
  const shortlist = res.candidates.slice(0, +a.shortlist || config.selection.shortlist);
  writeJson(path.join(out, "candidates.json"), { sampled_at: res.sampled_at, found: res.found, pool: res.candidates.length, shortlist, all: res.candidates.map((c) => ({ id: c.id, source: c.source, score: c.score, confidence: c.confidence, missing: c.missing, metrics: c.metrics, genre: c.genre })), rejected: res.rejected });
  log.info(`采样 ${res.found} 个，初筛后 ${res.candidates.length} 个，取前 ${shortlist.length} 个去验收`, { rejected: res.rejected.length });
  return { shortlist, pool: res.candidates.length, rejected: res.rejected, sampled_at: res.sampled_at };
}

export function buildEntry({ cand, ev, rank, pool, sampledAt, fin, config, today, now = Date.now() }) {
  const sha = ev.sha, url = cand.html_url, lic = ev.license;
  const commitUrl = cand.id.startsWith("codeberg:") ? `${url}/commit/${sha}` : `${url}/commit/${sha}`;
  const genre_tokens = [cand.genre, ...(cand.topics || [])].filter(Boolean).slice(0, 12);
  return {
    slug: ev.slug, title: (ev.title || cand.name).replace(/[\u0000-\u001f<>]/g, "").slice(0, 80) || cand.name, status: "live",
    published_at: new Date(now).toISOString(), published_local_date: today, genre: cand.genre, genre_tokens, analytics_key: analyticsKey(ev.slug),
    source: { type: cand.id.split(":")[0], repo: cand.full_name, url, owner: cand.owner, commit: sha, commit_url: commitUrl, description: cand.description || "", via: cand.via || null, homepage: cand.homepage || null, license_url: lic.file ? `${url}/blob/${sha}/${lic.file}` : null },
    license: { code: lic.code, file: lic.file, text_file: "LICENSE.txt", notice_files: ev.notice_files || [], assets: { status: lic.assets.status, count: lic.assets.count, licenses: lic.assets.licenses, evidence: lic.assets.evidence }, attribution: lic.attribution },
    artifact: { path: gamePathOf(ev.slug, sha), tree_sha256: ev.artifact.tree_sha256, bytes: ev.artifact.bytes, files: ev.artifact.files, entry: "index.html", list: ev.artifact.list },
    selection: { sampled_at: sampledAt, source: cand.source, metrics: cand.metrics, components: fin.components, missing: fin.missing, score: fin.score, confidence: fin.confidence, rank, pool, reason: reasonText(cand, rank, pool, fin) },
    verification: { at: new Date(now).toISOString(), passed: ev.verification.passed, desktop: { loaded: ev.verification.desktop.loaded }, mobile: { loaded: ev.verification.mobile.loaded, startup_ms: ev.verification.mobile.startup_ms, responsive_steps: ev.verification.mobile.responsive_steps, restart: ev.verification.mobile.restart }, bytes: ev.verification.bytes, checks: ["授权", "静态扫描", "隔离响应头", "桌面加载", "手机加载", "触控开始/操作/重开", "无报错", "无越权请求"] },
  };
}

export async function evaluateStep(a, log) {
  const config = loadConfig(), out = a.out, manifest = a["manifest-file"] ? readJson(a["manifest-file"]) : loadManifest();
  const cj = readJson(path.join(out, "candidates.json")), today = localParts(config.schedule.timezone).date;
  const state = readJson(a.state || path.join(out, "state.json"), { rejected: {} });
  const work = path.join(out, "work"), results = [];
  for (const cand of cj.shortlist) {
    const ev = await evaluateCandidate({ cand, work, config, manifest, log, repoDir: cand._repoDir || null, sha: cand._sha || null });
    results.push({ cand, ev });
    if (!ev.accepted) state.rejected[cand.id] = { reason: `${ev.stage}：${ev.reasons.join("；")}`.slice(0, 300), at: new Date().toISOString(), pushed_at: cand.pushed_at };
  }
  const passed = results.filter((r) => r.ev.accepted).map((r) => ({ ...r, fin: finalScore(r.cand, r.ev.verification, config) })).sort((x, y) => y.fin.score - x.fin.score);
  const summary = { date: today, sampled_at: cj.sampled_at, found: cj.found, pool: cj.pool, rejected_prefilter: cj.rejected, evaluated: results.map((r) => ({ id: r.cand.id, accepted: r.ev.accepted, stage: r.ev.stage, reasons: r.ev.reasons, startup_ms: r.ev.verification?.mobile?.startup_ms ?? null })), chosen: null };
  writeJson(path.join(out, "state.json"), state);
  if (!passed.length) { log.info("当天没有合格候选，跳过，不上线凑数"); writeJson(path.join(out, "summary.json"), summary); return { chosen: null, summary }; }
  const best = passed[0];
  const rank = cj.shortlist.findIndex((c) => c.id === best.cand.id) + 1;
  const entry = buildEntry({ cand: best.cand, ev: best.ev, rank, pool: cj.pool, sampledAt: cj.sampled_at, fin: best.fin, config, today });
  const bundle = path.join(out, "bundle");
  fs.rmSync(bundle, { recursive: true, force: true }); fs.mkdirSync(bundle, { recursive: true });
  fs.cpSync(best.ev.artifact_dir, path.join(bundle, "artifact"), { recursive: true });
  writeJson(path.join(bundle, "entry.json"), entry);
  writeJson(path.join(bundle, "verification.json"), best.ev.verification);
  if (best.ev.shots && fs.existsSync(best.ev.shots)) fs.cpSync(best.ev.shots, path.join(out, "shots"), { recursive: true });
  summary.chosen = { id: best.cand.id, slug: entry.slug, score: best.fin.score, reason: entry.selection.reason };
  summary.passed = passed.map((p) => ({ id: p.cand.id, score: p.fin.score, startup_ms: p.ev.verification.mobile.startup_ms }));
  writeJson(path.join(out, "summary.json"), summary);
  writeJson(path.join(bundle, "run-log.json"), { ...summary, log: log.lines.slice(-200) });
  log.info(`选中 ${entry.slug}：${entry.selection.reason}`);
  return { chosen: entry, summary, bundle };
}

function mkTarget(a, config, envName) {
  const env = config.environments[envName];
  if (a.target === "dir") return dirTarget({ mainDir: path.resolve(a["main-dir"]), gamesDir: path.resolve(a["games-dir"]) });
  return gitTarget({ mainBranch: env.main_branch, gamesBranch: env.games_branch, push: a["no-push"] ? false : true });
}

export async function publishStep(a, log) {
  const config = a.config ? readJson(a.config) : loadConfig(), envName = a.env, bundleDir = path.join(a.out, "bundle");
  const target = mkTarget(a, config, envName);
  try {
    const res = await publish({ bundleDir, config, envName, target, log, extraAncestors: a["extra-ancestor"] ? [].concat(a["extra-ancestor"]) : [], waitGamesSec: +a["wait-games"] || 0, repoControl: loadControl(), headersCheck: !a["skip-headers-check"] });
    writeJson(path.join(a.out, "publish-result.json"), { ...res, entry: undefined, slug: res.slug || null });
    ghOut({ published: res.published, slug: res.slug || "" });
    return res;
  } finally { if (!a["keep-target"]) target.close(); }
}

export async function postcheckStep(a, log, res) {
  const config = a.config ? readJson(a.config) : loadConfig(), envName = a.env, env = config.environments[envName];
  const entry = res?.entry || readJson(path.join(a.out, "bundle/entry.json"));
  const mainOrigin = a["main-origin"] || env.main_origin, gamesOrigin = a["games-origin"] || env.games_origin;
  if (a["wait-main"]) { const { waitForUrl } = await import("./publish.mjs"); await waitForUrl(`${mainOrigin}/arcade/${entry.slug}/`, { timeoutSec: +a["wait-main"] }); }
  const r = await postcheck({ mainOrigin, gamesOrigin, entry, log });
  writeJson(path.join(a.out, "postcheck.json"), r);
  ghOut({ ok: r.ok });
  return r;
}

export function rollbackStep(a, log, extra = {}) {
  const config = a.config ? readJson(a.config) : loadConfig(), envName = a.env;
  const target = extra.target || mkTarget(a, config, envName);
  try { return rollback({ target, config, envName, slug: a.slug, reason: a.reason || "上线后检查失败", kind: a.kind || "rolled_back", removeFiles: !a["keep-files"], log }); } finally { if (!extra.target && !a["keep-target"]) target.close(); }
}

// 紧急开关：直接改 arcade/control.json（要再提交 / 推送才对线上生效；工作流「开源小游戏 · 开关」会自动提交）
export function controlStep(a, log) {
  const p = path.join(ARCADE_DIR, "control.json"), c = readJson(p, { paused: false, delisted: {} }), what = a._[1];
  if (what === "pause") { c.paused = true; c.paused_reason = a.reason || "手动暂停"; c.paused_at = new Date().toISOString(); }
  else if (what === "resume") { c.paused = false; c.paused_reason = null; delete c.paused_at; }
  else if (what === "delist") { if (!a.slug) throw new Error("需要 --slug"); c.delisted[a.slug] = { at: new Date().toISOString(), reason: a.reason || "手动下架" }; }
  else if (what === "relist") { if (!a.slug) throw new Error("需要 --slug"); delete c.delisted[a.slug]; }
  else throw new Error("用法：control pause|resume|delist|relist");
  writeJson(p, c); log.info("已更新 arcade/control.json", c); return c;
}

async function main() {
  const a = args(process.argv.slice(2)), cmd = a._[0], log = makeLog(a.out ? path.join(a.out, "run-log-lines.json") : null);
  try {
    if (cmd === "gate") { await gate(a); }
    else if (cmd === "select") { await selectStep(a, log); }
    else if (cmd === "evaluate") { const r = await evaluateStep(a, log); ghOut({ chosen: r.chosen ? r.chosen.slug : "" }); }
    else if (cmd === "publish") { await publishStep(a, log); }
    else if (cmd === "postcheck") { const r = await postcheckStep(a, log); if (!r.ok) { console.log("上线后检查不通过：" + r.fails.join(" | ")); process.exitCode = 3; } }
    else if (cmd === "rollback") { rollbackStep(a, log); }
    else if (cmd === "control") { controlStep(a, log); }
    else if (cmd === "validate") { const c = loadConfig(); const r = validateBundle(path.join(a.out, "bundle"), c, localParts(c.schedule.timezone).date); console.log(JSON.stringify(r.errors)); process.exitCode = r.errors.length ? 1 : 0; }
    else if (cmd === "all") {
      const g = a.force ? { run: true } : await gate(a);
      if (!g.run) { log.info("不需要跑：" + g.reason); return; }
      a.out = a.out || path.join(ROOT, ".arcade-out"); fs.mkdirSync(a.out, { recursive: true });
      await selectStep(a, log); const r = await evaluateStep(a, log);
      if (!r.chosen) return;
      if (a.mode === "dry-run" || !a.mode) { log.info("dry-run：不发布。选中的是 " + r.chosen.slug); return; }
      const res = await publishStep(a, log);
      if (res.published) { const pc = await postcheckStep(a, log, res); if (!pc.ok) { a.slug = res.slug; a.reason = pc.fails.join("；"); rollbackStep(a, log); process.exitCode = 3; } }
    } else { console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 12).join("\n")); }
  } catch (e) { log.error(String(e.stack || e)); process.exitCode = 1; } finally { try { log.save(); } catch (e) { /* 忽略 */ } }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main();
