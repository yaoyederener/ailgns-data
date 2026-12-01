// 发布器：只接收「验收过的静态产物 + 结构化清单」，权限只到游戏区。
//  - 游戏文件只写游戏托管域名那一侧（游戏分支）的 g/<slug>/<提交号前 12 位>/ 下
//  - 主站只写 arcade/ 目录（页面、清单、日志）；不碰主站其它任何文件、账户、数据库、钱包、支付、借贷、合约
//  - 写文件的每一步都过路径白名单；越界直接报错，不会悄悄写
// 目标（target）有两种：dir（本地目录，用来演练 / 预览）和 git（真正的分支提交 + 推送）。
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { readJson, writeJson, localParts, dayUsed, treeHash, walk, rmrf, SLUG_RE, SHA_RE, ROOT } from "./lib.mjs";
import { renderSite } from "./render.mjs";
import { gamesHeaders, GAMES_ROOT_INDEX, GAMES_ROBOTS, gamePathOf } from "./site.mjs";

// ── 校验 ──
export function assertPaths(paths, allow, label) {
  const bad = paths.filter((p) => !allow.some((a) => (a.endsWith("/") ? p.startsWith(a) : p === a)) || p.split("/").includes("..") || path.isAbsolute(p));
  if (bad.length) throw new Error(`${label}：发布器只能写 ${allow.join(" ")}，但要写这些越界路径：${bad.slice(0, 5).join(", ")}`);
}

const URL_OK = /^https:\/\/(github\.com|codeberg\.org)\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export function validateEntry(e, config, today) {
  const errs = [], need = (c, m) => { if (!c) errs.push(m); };
  need(e && typeof e === "object", "清单不是对象");
  if (errs.length) return errs;
  need(SLUG_RE.test(e.slug || ""), "slug 不合法");
  need(e.status === "live", "新条目的 status 必须是 live");
  need(typeof e.title === "string" && e.title.length >= 1 && e.title.length <= 80 && !/[\u0000-\u001f<>]/.test(e.title), "title 不合法");
  need(URL_OK.test(e.source?.url || ""), "source.url 必须是 github.com / codeberg.org 的仓库地址");
  need(SHA_RE.test(e.source?.commit || ""), "source.commit 必须是 40 位提交号（锁定版本）");
  need(typeof e.source?.owner === "string" && e.source.owner.length > 0, "缺少原作者");
  need(config.license.allowed_code.includes(e.license?.code), "代码许可证不在允许名单：" + e.license?.code);
  need(["none", "documented"].includes(e.license?.assets?.status), "素材授权状态必须是 none 或 documented");
  need(e.artifact?.path === gamePathOf(e.slug || "", e.source?.commit || "0".repeat(40)), "artifact.path 与 slug / 提交号对不上");
  need(/^[0-9a-f]{64}$/.test(e.artifact?.tree_sha256 || ""), "缺少产物哈希");
  need(e.verification?.passed === true && e.verification?.desktop?.loaded && e.verification?.mobile?.loaded, "没有通过自动验收");
  need(e.selection && e.selection.reason && e.selection.sampled_at && e.selection.metrics, "缺少选款记录（来源、采样时间、指标、理由）");
  need(e.published_local_date === today, `published_local_date 必须是今天（温哥华 ${today}）`);
  return errs;
}

export function validateBundle(dir, config, today) {
  const errs = [];
  const entry = readJson(path.join(dir, "entry.json"), null);
  if (!entry) return { entry: null, errors: ["bundle 里没有 entry.json"] };
  errs.push(...validateEntry(entry, config, today));
  const art = path.join(dir, "artifact");
  if (!fs.existsSync(path.join(art, "index.html"))) errs.push("产物里没有 index.html");
  const files = walk(art), allowed = new Set(config.limits.allowed_ext.concat(["txt"]));
  if (files.some((f) => f.symlink)) errs.push("产物里有符号链接");
  if (files.length > config.limits.max_files + 4) errs.push("文件数超限");
  let total = 0;
  for (const f of files) {
    if (f.symlink) continue;
    total += f.size;
    const ext = f.rel.split(".").pop().toLowerCase();
    if (!allowed.has(ext)) errs.push("不允许的文件类型：" + f.rel);
    if (f.size > config.limits.max_file_bytes) errs.push("单文件超限：" + f.rel);
    if (/(^|\/)\.\.(\/|$)/.test(f.rel) || f.rel.startsWith("/")) errs.push("路径越界：" + f.rel);
    if (/\.(html?|svg)$/i.test(f.rel) && /<script[^>]+src=["']?(https?:)?\/\//i.test(fs.readFileSync(f.abs, "utf8"))) errs.push("发布器二次检查：仍含外部脚本 " + f.rel);
  }
  if (total > config.limits.max_total_bytes + 65536) errs.push("总体积超限");
  if (entry && treeHash(art).sha256 !== entry.artifact?.tree_sha256) errs.push("产物哈希和清单对不上（验收后被改动过？）");
  return { entry, errors: errs };
}

// ── 目标 ──
const git = (cwd, ...a) => execFileSync("git", a, { cwd, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });

export function dirTarget({ mainDir, gamesDir }) {
  for (const d of [mainDir, gamesDir]) fs.mkdirSync(d, { recursive: true });
  return { kind: "dir", mainRoot: mainDir, gamesRoot: gamesDir, commitMain: () => {}, commitGames: () => {}, close: () => {} };
}

// git 目标：用 worktree 在临时目录里检出主站分支和游戏分支（游戏分支不存在就新建一个没有历史的孤儿分支）
export function gitTarget({ repo = ROOT, remote = "origin", mainBranch, gamesBranch, authorName = "ailgns-arcade-bot", authorEmail = "41898282+github-actions[bot]@users.noreply.github.com", push = true }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "arcade-pub-"));
  const mk = (branch, dir, orphanOk) => {
    let has = true;
    try { git(repo, "fetch", "-q", remote, branch); } catch (e) { has = false; }
    if (has) git(repo, "worktree", "add", "-q", "-B", "arcade-wt-" + branch, dir, "FETCH_HEAD");
    else if (orphanOk) { git(repo, "worktree", "add", "-q", "--detach", dir, "HEAD"); git(dir, "checkout", "-q", "--orphan", branch); git(dir, "rm", "-rfq", "."); for (const f of fs.readdirSync(dir)) if (f !== ".git") rmrf(path.join(dir, f)); }
    else throw new Error(`远端没有分支 ${branch}`);
    git(dir, "config", "user.name", authorName); git(dir, "config", "user.email", authorEmail);
  };
  const mainRoot = path.join(tmp, "main"), gamesRoot = path.join(tmp, "games");
  mk(mainBranch, mainRoot, false); mk(gamesBranch, gamesRoot, true);
  const commit = (root, branch, msg, allow) => {
    git(root, "add", "-A");
    const names = git(root, "diff", "--cached", "--name-only", "-z").split("\0").filter(Boolean);
    if (!names.length) return false;
    assertPaths(names, allow, "提交前路径检查");
    git(root, "commit", "-q", "-m", msg);
    if (push) { for (let i = 0; i < 4; i++) { try { git(root, "push", "-q", remote, "HEAD:refs/heads/" + branch); break; } catch (e) { if (i === 3) throw e; try { git(root, "pull", "-q", "--rebase", remote, branch); } catch (e2) { /* 下一轮再推 */ } } } }
    return true;
  };
  return { kind: "git", mainRoot, gamesRoot, mainBranch, gamesBranch, commitMain: (m, allow) => commit(mainRoot, mainBranch, m, allow), commitGames: (m, allow) => commit(gamesRoot, gamesBranch, m, allow),
    close: () => { for (const d of [mainRoot, gamesRoot]) { try { git(repo, "worktree", "remove", "--force", d); } catch (e) { /* 忽略 */ } } rmrf(tmp); try { git(repo, "worktree", "prune"); } catch (e) { /* 忽略 */ } } };
}

// 受限写入：所有写操作都先过白名单
function writer(root, allow) {
  const full = (rel) => { assertPaths([rel], allow, "写入"); return path.join(root, rel); };
  return {
    write(rel, data) { const p = full(rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); },
    copyDir(srcDir, relDest) { for (const f of walk(srcDir)) { if (f.symlink) continue; const p = full(relDest + f.rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.copyFileSync(f.abs, p); } },
    rmDir(rel) { rmrf(full(rel.endsWith("/") ? rel : rel + "/")); },
    exists: (rel) => fs.existsSync(path.join(root, rel)),
  };
}

// 主站响应头要先放行游戏域名（没放行 iframe 会被浏览器拦成空白），发布前核对
export function headersAllowGames(headersText, gamesOrigin) {
  // 找 /arcade/* 这一段里的 Content-Security-Policy → frame-src，看有没有放行游戏域名（精确写法或 https://*.父域名 通配）
  const block = (headersText.match(/(^|\n)\/arcade\/\*[^\n]*\n((?:[ \t]+[^\n]*\n?)+)/) || [])[2] || "";
  const csp = (block.match(/Content-Security-Policy:([^\n]*)/) || [])[1] || "";
  const list = ((csp.match(/frame-src([^;]*)/) || [])[1] || "").trim().split(/\s+/);
  const host = new URL(gamesOrigin).host;
  return list.some((s) => s === gamesOrigin || s === "https://" + host || (s.startsWith("https://*.") && host.endsWith(s.slice(9))));
}

export async function waitForUrl(url, { timeoutSec = 600, every = 10, ok = (r) => r.status === 200 } = {}) {
  const end = Date.now() + timeoutSec * 1000;
  while (true) {
    try { const r = await fetch(url, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(15000) }); if (ok(r)) return true; } catch (e) { /* 再等 */ }
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, every * 1000));
  }
}

// ── 发布 ──
export async function publish({ bundleDir, config, envName, target, log, extraAncestors = [], waitGamesSec = 0, repoControl = null, now = Date.now(), headersCheck = true }) {
  const env = config.environments[envName];
  if (!env) throw new Error("未知环境 " + envName);
  if (!env.enabled) throw new Error(`环境 ${envName} 没有启用（config.json → environments.${envName}.enabled）`);
  if (envName === "production" && (!env.confirmed_by || !env.confirmed_at)) throw new Error("生产发布需要站长亲自确认：environments.production.confirmed_by / confirmed_at 还是空的");
  const mainW = writer(target.mainRoot, config.paths.main_write_allow), gamesW = writer(target.gamesRoot, config.paths.games_write_allow);
  const control = readJson(path.join(target.mainRoot, "arcade/control.json"), { paused: false, delisted: {} });
  if (control.paused || repoControl?.paused) { log.warn("已暂停全部自动发布（control.json paused=true），不发布"); return { published: false, reason: "paused" }; }
  const manifestPath = path.join(target.mainRoot, "arcade/manifest.json");
  const manifest = readJson(manifestPath, { version: 1, games: [] });
  const today = localParts(config.schedule.timezone, now).date;
  if (dayUsed(manifest, today)) { log.info(`温哥华 ${today} 已经发布过一款（含被回滚的），今天不再发布`); return { published: false, reason: "day-used" }; }
  const { entry, errors } = validateBundle(bundleDir, config, today);
  if (errors.length) throw new Error("发布器拒收这个 bundle：" + errors.join("；"));
  if (manifest.games.some((g) => g.slug === entry.slug || g.source?.repo === entry.source.repo)) { log.info("清单里已经有这一款，不重复发布"); return { published: false, reason: "duplicate" }; }
  if (headersCheck) {
    const hp = path.join(target.mainRoot, "_headers");
    if (!fs.existsSync(hp) || !headersAllowGames(fs.readFileSync(hp, "utf8"), env.games_origin)) throw new Error(`主站 _headers 里 /arcade/* 还没有放行游戏域名 ${env.games_origin}（frame-src），先合并主站配置再发布`);
  }
  // ① 游戏文件 → 游戏托管域名那一侧
  const ancestors = [...new Set([config.environments.production.main_origin, config.environments.preview.main_origin, ...extraAncestors])];
  gamesW.write("_headers", gamesHeaders(ancestors)); gamesW.write("index.html", GAMES_ROOT_INDEX); gamesW.write("robots.txt", GAMES_ROBOTS);
  gamesW.copyDir(path.join(bundleDir, "artifact"), entry.artifact.path);
  target.commitGames(`上线游戏文件：${entry.slug} @ ${entry.source.commit.slice(0, 12)}`, config.paths.games_write_allow);
  if (waitGamesSec) {
    const u = `${env.games_origin}/${entry.artifact.path}index.html`;
    log.info("等游戏域名上线：" + u);
    if (!(await waitForUrl(u, { timeoutSec: waitGamesSec }))) throw new Error("游戏文件推上去后一直没能从游戏域名打开，先不上架页面：" + u);
  }
  // ② 页面 + 清单 → 主站 arcade/
  manifest.games.push(entry);
  mainW.write("arcade/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
  mainW.write(`arcade/${entry.slug}/LICENSE.txt`, fs.readFileSync(path.join(bundleDir, "artifact/LICENSE.txt"), "utf8"));
  const runLog = readJson(path.join(bundleDir, "run-log.json"), null);
  if (runLog) mainW.write(`arcade/runs/${today}.json`, JSON.stringify(runLog, null, 2) + "\n");
  renderInto(target.mainRoot, manifest, control, config, envName, mainW);
  target.commitMain(`开源小游戏上线：${entry.title}（${entry.slug}）${today}`, config.paths.main_write_allow);
  log.info(`已发布 ${entry.slug}`);
  return { published: true, slug: entry.slug, entry };
}

function renderInto(mainRoot, manifest, control, config, envName, mainW) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "arcade-render-"));
  try {
    for (const g of manifest.games) { const p = path.join(mainRoot, "arcade", g.slug); if (fs.existsSync(p)) { fs.mkdirSync(path.join(tmp, g.slug), { recursive: true }); } }
    const written = renderSite({ manifest, control, config, envName, outDir: tmp });
    for (const rel of written) mainW.write("arcade/" + rel, fs.readFileSync(path.join(tmp, rel)));
  } finally { rmrf(tmp); }
}

// ── 回滚 / 下架：只动这一款，旧游戏原样保留 ──
export function rollback({ target, config, envName, slug, reason, kind = "rolled_back", removeFiles = true, log, now = Date.now() }) {
  const mainW = writer(target.mainRoot, config.paths.main_write_allow), gamesW = writer(target.gamesRoot, config.paths.games_write_allow);
  const manifestPath = path.join(target.mainRoot, "arcade/manifest.json"), manifest = readJson(manifestPath);
  const g = manifest.games.find((x) => x.slug === slug);
  if (!g) throw new Error("清单里没有这一款：" + slug);
  const control = readJson(path.join(target.mainRoot, "arcade/control.json"), { paused: false, delisted: {} });
  g.status = kind; g[kind === "rolled_back" ? "rolled_back_at" : "delisted_at"] = new Date(now).toISOString(); g[kind === "rolled_back" ? "rollback_reason" : "delist_reason"] = String(reason).slice(0, 300);
  if (kind === "delisted") control.delisted[slug] = { at: new Date(now).toISOString(), reason: String(reason).slice(0, 300) };
  mainW.write("arcade/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
  mainW.write("arcade/control.json", JSON.stringify(control, null, 2) + "\n");
  renderInto(target.mainRoot, manifest, control, config, envName, mainW);
  target.commitMain(`${kind === "rolled_back" ? "自动回滚" : "下架"}开源小游戏：${slug}（${String(reason).slice(0, 80)}）`, config.paths.main_write_allow);
  if (removeFiles) { gamesW.rmDir(`g/${slug}/`); target.commitGames(`移除游戏文件：${slug}`, config.paths.games_write_allow); }
  log?.warn(`已${kind === "rolled_back" ? "回滚" : "下架"}：${slug}（${reason}）`);
  return { slug, kind };
}
