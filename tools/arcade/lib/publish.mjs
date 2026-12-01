// 发布器：只接收「验收过的静态工件 + 结构化清单」。权限只在游戏区：
//   - 游戏域名那条分支（hostBranch）：只写 g/<slug>/<commit>/…
//   - 主站内容分支（contentBranch）：只写 play/** 和 docs/每日开源小游戏/日志/**
// 每次提交前都过 guard；推送一律非强推；上线后检查不过就只撤回这一条（其它游戏不动）。
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { mkdirp, rmrf, copyDir, dirHash, writeJson } from "./util.mjs";
import { loadCatalog, saveCatalog, loadControl, saveControl } from "./state.mjs";
import { buildPages } from "./site.mjs";
import { hostHeaders, hostIndex } from "./render.mjs";
import { checkPaths, checkGeneratedHtml, listChanged } from "./guard.mjs";
import { liveCheck } from "./livecheck.mjs";

const ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "ailgns-arcade-bot", GIT_AUTHOR_EMAIL: "arcade-bot@users.noreply.github.com", GIT_COMMITTER_NAME: "ailgns-arcade-bot", GIT_COMMITTER_EMAIL: "arcade-bot@users.noreply.github.com" };
export const git = (cwd, ...a) => { try { return execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "protocol.file.allow=always", ...a], { cwd, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 180000 }).trim(); } catch (e) { const m = String(e.stderr || e.message).replace(/x-access-token:[^@\s]+@/g, "x-access-token:***@"); throw new Error(`git ${a[0]} 失败：${m.slice(0, 300)}`); } };

function cloneBranch(remote, branch, dir, { create }) {
  rmrf(dir); mkdirp(path.dirname(dir));
  try { execFileSync("git", ["-c", "protocol.file.allow=always", "clone", "-q", "--depth", "1", "--branch", branch, "--single-branch", remote, dir], { env: ENV, stdio: ["ignore", "pipe", "pipe"] }); return { created: false }; }
  catch (e) {
    if (!create) throw new Error(`拉不到分支 ${branch}：` + String(e.stderr || e.message).replace(/x-access-token:[^@\s]+@/g, "***@").slice(0, 200));
    mkdirp(dir); git(dir, "init", "-q"); git(dir, "checkout", "-q", "--orphan", branch); git(dir, "remote", "add", "origin", remote); return { created: true };
  }
}

/** apply(dir) 改文件；返回 {abort} 就不提交。推送被拒就重新拉最新再 apply 一次（最多 3 次），永不强推 */
function commitAndPush({ remote, branch, dir, kind, message, apply, create = false }) {
  for (let i = 0; i < 3; i++) {
    if (i > 0 || !fs.existsSync(path.join(dir, ".git"))) cloneBranch(remote, branch, dir, { create });
    const a = apply(dir); if (a && a.abort) return { pushed: false, abort: a.abort };
    git(dir, "add", "-A");
    const paths = listChanged(git, dir), g = checkPaths(paths, kind);
    if (!g.ok) throw new Error("guard：改动超出游戏区，整次发布作废：" + g.bad.slice(0, 5).join("、"));
    if (!paths.length) return { pushed: false, noop: true };
    git(dir, "commit", "-q", "-m", message);
    try { git(dir, "push", "-q", "origin", `HEAD:refs/heads/${branch}`); return { pushed: true, sha: git(dir, "rev-parse", "HEAD"), paths }; }
    catch (e) { if (i === 2) throw e; }
  }
}

/**
 * ctx: { remote, target, cfg, log, workDir, afterPush(branch), check(entry, phase) }
 * accepted: { entry, artifactDir, licenseText, report }
 */
export async function publishAccepted(accepted, ctx) {
  const { remote, target, log, workDir } = ctx, { entry, artifactDir, licenseText, report } = accepted, hostDir = path.join(workDir, "host"), contentDir = path.join(workDir, "content");
  // 工件指纹复核：验收到发布之间有人动过就拒绝
  if (dirHash(artifactDir) !== entry.artifact.hash) throw new Error("artifact_hash：工件指纹和清单不一致，拒绝发布");
  for (const f of ["index.html"]) { const html = fs.readFileSync(path.join(artifactDir, f), "utf8"); if (!html.includes("__arcade_shim.js")) throw new Error("shim_missing：工件缺少安全垫片"); }
  const slug = entry.slug;
  // 1 游戏域名分支：写入 g/<slug>/<commit>/
  const h = commitAndPush({ remote, branch: target.hostBranch, dir: hostDir, kind: "host", create: true, message: `游戏上架：${slug} @ ${entry.upstream.commit.slice(0, 12)}`,
    apply: (d) => { fs.writeFileSync(path.join(d, "_headers"), hostHeaders(target)); if (!fs.existsSync(path.join(d, "index.html"))) fs.writeFileSync(path.join(d, "index.html"), hostIndex()); rmrf(path.join(d, "g", slug)); copyDir(artifactDir, path.join(d, entry.artifact.path)); } });
  log.info("publish.host", "游戏文件已推到游戏域名分支", { branch: target.hostBranch, sha: h.sha && h.sha.slice(0, 10) });
  if (ctx.afterPush) await ctx.afterPush("host", target.hostBranch);
  if (ctx.hostReady) {
    const r = await ctx.hostReady(entry);
    if (!r.ok) { log.error("publish.host", r.reason); await removeHost({ remote, target, hostDir, slug, log, msg: "游戏域名未就绪，撤回" }); return { ok: false, aborted: "host_not_ready：" + r.reason, hostNotReady: true }; }
  }
  // 2 主站内容分支：清单 + 页面
  let c;
  try { c = commitAndPush({ remote, branch: target.contentBranch, dir: contentDir, kind: "content", message: `小游戏上线：${entry.title}（${entry.date}）`,
    apply: (d) => {
      const cat = loadCatalog(d);
      if (cat.games.some((g) => g.date === entry.date)) return { abort: `already_today：${entry.date} 已有上线记录，不重复发布` };
      if (cat.games.some((g) => g.slug === slug)) return { abort: `slug_exists：${slug} 已存在` };
      cat.games.unshift({ ...entry }); saveCatalog(d, cat);
      buildPages(d, target, { licenseTexts: { [slug]: licenseText } });
      for (const f of ["index.html", `${slug}/index.html`]) { const probs = checkGeneratedHtml(fs.readFileSync(path.join(d, "play", f), "utf8"), target.siteOrigin); if (probs.length) throw new Error("generated_html：" + probs.join("；")); }
      writeJson(path.join(d, "docs", "每日开源小游戏", "日志", `${entry.date}-${slug}.json`), report);
    } }); }
  catch (e) { await removeHost({ remote, target, hostDir, slug, log, msg: "内容分支发布失败，撤回游戏文件" }); throw e; }
  if (c.abort) { await removeHost({ remote, target, hostDir, slug, log, msg: `撤回（${c.abort.split("：")[0]}）` }); return { ok: false, aborted: c.abort }; }
  log.info("publish.content", "清单与页面已推到主站内容分支", { branch: target.contentBranch, sha: c.sha && c.sha.slice(0, 10) });
  if (ctx.afterPush) await ctx.afterPush("content", target.contentBranch);
  // 3 上线后检查
  const chk = await ctx.check(entry, "after-publish");
  if (chk.ok) { log.info("publish.check", "上线后检查通过", {}); return { ok: true, commit: c.sha }; }
  log.error("publish.check", "上线后检查不通过，自动回滚这一条", { reasons: chk.reasons });
  const rb = await rollbackEntry({ ...ctx, hostDir, contentDir, entry, reasons: chk.reasons });
  return { ok: false, rolledBack: true, reasons: chk.reasons, rollback: rb };
}

async function removeHost({ remote, target, hostDir, slug, log, msg }) {
  try { commitAndPush({ remote, branch: target.hostBranch, dir: hostDir, kind: "host", message: `游戏下架：${slug} ${msg}`, apply: (d) => { rmrf(path.join(d, "g", slug)); } }); log.info("rollback.host", "已从游戏域名分支删除", { slug }); return true; }
  catch (e) { log.error("rollback.host", "删除游戏文件失败：" + e.message); return false; }
}

/** 只撤这一条：状态记为 rolled_back，页面和入口消失，其它游戏和老版本原样保留 */
export async function rollbackEntry({ remote, target, log, hostDir, contentDir, entry, reasons, afterPush, check }) {
  const slug = entry.slug;
  commitAndPush({ remote, branch: target.contentBranch, dir: contentDir, kind: "content", message: `自动回滚：${entry.title}（${(reasons[0] || "").slice(0, 60)}）`,
    apply: (d) => {
      const cat = loadCatalog(d), g = cat.games.find((x) => x.slug === slug); if (!g) return { abort: "not_found" };
      g.status = "rolled_back"; g.rollback = { at: new Date().toISOString(), reasons: reasons.slice(0, 6) }; saveCatalog(d, cat); buildPages(d, target);
    } });
  if (afterPush) await afterPush("content", target.contentBranch);
  const okHost = await removeHost({ remote, target, hostDir, slug, log, msg: "自动回滚" });
  if (afterPush) await afterPush("host", target.hostBranch);
  let confirmed = null;
  if (check) { const c = await check(entry, "after-rollback"); confirmed = c.ok; log.info("rollback.check", confirmed ? "已确认撤回，列表和页面都没有这一条" : "撤回后检查没通过：" + c.reasons.join("；")); }
  return { contentReverted: true, hostRemoved: okHost, confirmed };
}

/** 开关：暂停 / 恢复全部自动发布；单款下架 / 恢复。只改 control.json 和 catalog.json，再重新生成页面 */
export async function applyControl({ remote, target, log, workDir, action, slug, reason, purge, afterPush }) {
  const contentDir = path.join(workDir, "content"), hostDir = path.join(workDir, "host");
  const r = commitAndPush({ remote, branch: target.contentBranch, dir: contentDir, kind: "content", message: `小游戏开关：${action}${slug ? " " + slug : ""}`,
    apply: (d) => {
      const ctl = loadControl(d), cat = loadCatalog(d), now = new Date().toISOString();
      if (action === "pause") { ctl.paused = true; ctl.pausedReason = String(reason || "").slice(0, 120); ctl.pausedAt = now; }
      else if (action === "resume") { ctl.paused = false; ctl.pausedReason = ""; delete ctl.pausedAt; }
      else if (action === "disable") { const g = cat.games.find((x) => x.slug === slug); if (!g) return { abort: "找不到 " + slug }; ctl.disabled = ctl.disabled || {}; ctl.disabled[slug] = { at: now, reason: String(reason || "").slice(0, 120) }; g.status = "disabled"; saveCatalog(d, cat); }
      else if (action === "enable") { const g = cat.games.find((x) => x.slug === slug); if (!g) return { abort: "找不到 " + slug }; if (g.status === "rolled_back") return { abort: "已回滚的条目不能恢复，需要重新选款上架" }; delete (ctl.disabled || {})[slug]; g.status = "active"; saveCatalog(d, cat); }
      else return { abort: "不认识的操作 " + action };
      saveControl(d, ctl); buildPages(d, target);
    } });
  if (r.abort) return { ok: false, reason: r.abort };
  if (afterPush) await afterPush("content", target.contentBranch);
  if (action === "disable" && purge) await removeHost({ remote, target, hostDir, slug, log, msg: "单款下架并清除文件" });
  log.info("control", `已执行 ${action}${slug ? " " + slug : ""}`, { commit: r.sha && r.sha.slice(0, 10) });
  return { ok: true, noop: !!r.noop };
}
