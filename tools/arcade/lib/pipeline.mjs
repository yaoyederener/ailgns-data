// 候选 → 清洗 → 授权 → 浏览器验收 → 清单。任何一步不过：记原因、换下一款。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanText, slugify, readJson, mkdirp, rmrf, copyDir, walk, writeJson, dirHash } from "./util.mjs";
import { fetchUpstream, locateEntry, readFirst, LICENSE_NAMES, README_NAMES } from "./upstream.mjs";
import { sanitizeArtifact, scanReadme, readDeps } from "./scan.mjs";
import { checkLicense, collectDocs } from "./license.mjs";
import { firstPass, finalScore, selectionReason, novelty } from "./score.mjs";
import { verifyAll } from "./verify.mjs";
import { renderGame, controlsZh, hostHeaders, GENRE_ZH } from "./render.mjs";
import { createServer } from "./serve.mjs";
import { syncAssets } from "./site.mjs";
import { planBuild, runIsolatedBuild, bundledFromSourcemaps, bundledFromManifest, checkBundledLicenses, stripSourcemaps } from "./build.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TOOLS = path.join(HERE, "..");

const playbookFor = (c) => readJson(path.join(TOOLS, "playbooks", c.fullName.replace("/", "__") + ".json"), null);
const overrideFor = (c, sha) => { const o = readJson(path.join(TOOLS, "license-overrides.json"), {}); return o[c.fullName + "@" + sha] || null; };

/** 通用玩法说明模板（没有 playbook 时用）：只用验收里真的观察到的操作方式，不编造规则 */
function templateDoc(c, observed) {
  const g = GENRE_ZH[c.genre] || "休闲";
  const controls = [...new Set(observed)];
  const how = ["用手机或电脑浏览器打开本页，等游戏加载完（通常几秒内）。", "按画面上的提示开始；如果画面上有「开始 / Start / Play」按钮，点一下即可。"];
  if (controls.includes("tap")) how.push("大多数操作靠轻点屏幕（电脑上用鼠标点击）。");
  if (controls.includes("swipe")) how.push("部分操作需要在屏幕上滑动手指（电脑上按住鼠标拖动）。");
  if (controls.includes("key")) how.push("电脑上还可以使用键盘方向键或空格键。");
  how.push("游戏结束后，点画面上的「重新开始 / Restart / Retry」即可再来一局；也可以刷新本页重新开始。");
  return { title: c.name, summary: `「${c.name}」是一款开源的${g}网页小游戏，在手机和电脑浏览器里直接就能玩，无广告、无需登录。详细规则请以游戏画面内的提示为准。`, howto: how, controls };
}

/** 评估一个候选。返回 {ok, reasons, entry?, artifactDir?} 。work 是这个候选专属的临时目录 */
export async function evaluateCandidate(cand, ctx) {
  const { cfg, log, work, published, siteRoot, nowIso, hostRules, verifyOpts } = ctx;
  const R = (reasons, extra = {}) => { log.warn("candidate.reject", `${cand.fullName}：${reasons.join("；")}`); return { ok: false, reasons, cand, ...extra }; };
  if (cand.fork) return R(["fork：是 fork 仓库（换皮风险）"]);
  if (cand.archived) return R(["archived：仓库已归档"]);
  const nv = novelty(cand, published);
  if (nv.duplicateOf) return R([`duplicate：和已上架「${nv.duplicateOf}」玩法 / 项目重复`]);
  const repoDir = path.join(work, "repo");
  let up;
  try { up = fetchUpstream(cand, repoDir, { pin: cand.pinSha }); } catch (e) { return R(["fetch_failed：" + String(e.message || e).slice(0, 160)]); }
  log.info("candidate.fetch", `${cand.fullName} 锁定 commit ${up.sha.slice(0, 12)}`, up);
  let entry = locateEntry(repoDir), built = null;
  const readme = readFirst(repoDir, README_NAMES), lic = readFirst(repoDir, LICENSE_NAMES);
  if (!entry) {
    const d = readDeps(repoDir);
    if (!cfg.allowBuild || !d.buildScript) return R([d.buildScript ? "needs_build：没有现成的静态构建产物，需要先构建（自动流程没开构建）" : "no_static_entry：找不到可直接打开的静态 index.html"]);
    // 构建很贵，先把不用构建就能判的都判掉：README 里的代理指令、仓库许可证、非商用、商业 IP
    const rs0 = scanReadme(readme.text); if (!rs0.ok) return R([rs0.reason]);
    const pre = checkLicense({ apiSpdx: cand.apiLicense, licenseText: lic.text, licenseFile: lic.name, readme: readme.text, docs: collectDocs(repoDir, repoDir), files: [], meta: { fullName: cand.fullName, description: cand.description, topics: cand.topics, title: cand.name } , override: overrideFor(cand, up.sha) }, cfg);
    if (!pre.ok) return R(pre.reasons);
    const plan = planBuild(repoDir, cfg); if (!plan.ok) return R(plan.reasons);
    if (ctx.buildBudget && ctx.buildBudget.left <= 0) return R(["build_budget：这次运行的构建次数用完了（留给明天）"]);
    if (ctx.buildBudget) ctx.buildBudget.left--;
    built = runIsolatedBuild(repoDir, plan, cfg, log);
    if (!built.ok) return R(built.reasons, { buildLog: built.log });
    const outAbs = path.join(repoDir, built.outRel);
    const pkgDirs = plan.kind === "vite" ? bundledFromSourcemaps(outAbs, repoDir) : bundledFromManifest(repoDir);
    const viteDir = plan.kind === "vite" && fs.existsSync(path.join(repoDir, "node_modules", "vite")) ? [fs.realpathSync(path.join(repoDir, "node_modules", "vite"))] : []; // vite 会注入自己的少量运行时代码
    const tp = checkBundledLicenses(pkgDirs, cfg, viteDir);
    if (!tp.ok) return R(tp.reasons);
    stripSourcemaps(outAbs);
    built.thirdParty = tp; built.meta.bundledDetection = plan.kind === "vite" ? "sourcemap" : "dependency_closure";
    const html = fs.readFileSync(path.join(outAbs, "index.html"), "utf8");
    entry = { dir: built.outRel, title: cleanText((/<title[^>]*>([^<]*)<\/title>/i.exec(html) || [])[1], 80) };
  }
  const rs = scanReadme(readme.text); if (!rs.ok) return R([rs.reason]);
  const slug = slugify(ctx.slugHint || cand.name), artDir = path.join(work, "artifact");
  const san = sanitizeArtifact(path.join(repoDir, entry.dir), artDir, { slug, limits: cfg.limits });
  if (!san.ok) return R(san.reasons, { scan: san });
  const files = walk(artDir);
  const docs = collectDocs(repoDir, path.join(repoDir, entry.dir));
  const L = checkLicense({ apiSpdx: cand.apiLicense, licenseText: lic.text, licenseFile: lic.name, readme: readme.text, docs, files, meta: { fullName: cand.fullName, description: cand.description, topics: cand.topics, title: entry.title }, override: overrideFor(cand, up.sha) }, cfg);
  if (!L.ok) return R(L.reasons, { scan: san });
  // 许可证文本随工件一起走（署名义务）
  mkdirp(path.join(artDir, "licenses")); fs.writeFileSync(path.join(artDir, "licenses", "LICENSE.txt"), lic.text);
  if (built && built.thirdParty.text) fs.writeFileSync(path.join(artDir, "licenses", "THIRD-PARTY-LICENSES.txt"), built.thirdParty.text);
  san.artifactHash = dirHash(artDir);
  // 验收用的预发布页面（真正的页面结构：主站 /play/<slug>/ + 游戏域名 iframe）
  const pb = playbookFor(cand), tmpl = templateDoc({ ...cand, name: entry.title || cand.name }, pb ? pb.controls || [] : ["tap"]);
  const author = (L.license.copyright[0] || "").replace(/^(copyright\s*(\(c\)|©)?\s*)?[\d,\s-]*/i, "").trim() || cand.owner;
  const draft = {
    slug, title: pb && pb.titleZh || tmpl.title, titleOriginal: cleanText(entry.title || cand.name, 80), status: "active", date: ctx.date, publishedAt: nowIso, genre: cand.genre,
    summary: pb && pb.summaryZh || tmpl.summary, howto: pb && pb.howto || tmpl.howto, controlsZh: controlsZh(pb && pb.controls || tmpl.controls), author: cleanText(author, 80),
    upstream: { fullName: cand.fullName, repoUrl: cand.repoUrl, commit: up.sha, commitUrl: `${cand.repoUrl}/commit/${up.sha}`, committedAt: up.committedAt, description: cleanText(cand.description, 240), itchUrl: cand.itch ? cand.itch.url : null },
    license: { spdx: L.license.spdx, copyright: L.license.copyright }, attribution: built && built.thirdParty.packages.length ? [...L.attribution.lines, cleanText("游戏里打包的第三方开源库：" + built.thirdParty.packages.map((p) => `${p.name} ${p.version}（${p.license}）`).join("、") + "，许可证全文见游戏目录 licenses/THIRD-PARTY-LICENSES.txt", 600)] : L.attribution.lines,
    modifications: built ? [`本站在一次性隔离容器里按上游锁文件从源码构建（${built.meta.pm}${built.meta.kind === "vite" ? "，vite 改为相对路径输出" : ""}），没有改动游戏逻辑`, ...san.modifications] : san.modifications,
    artifact: { hash: san.artifactHash, files: san.stats.files, bytes: san.stats.totalBytes, path: `g/${slug}/${up.sha.slice(0, 12)}/` },
    deps: readDeps(repoDir), externalHosts: san.externalHosts,
    build: built ? { ...built.meta, outputDir: built.outRel, thirdParty: built.thirdParty.packages } : null,
  };
  const v = await ctx.verifyDraft(draft, artDir, lic.text, pb, log);
  if (!v.ok) return R(v.reasons, { verify: v, scan: san });
  const fs2 = finalScore(cand, v, cfg);
  draft.verify = { at: nowIso, startupMs: v.startupMs, playability: v.playability, restartMode: v.profiles.mobile.restartMode, mobile: { ok: v.profiles.mobile.ok, steps: v.profiles.mobile.steps }, desktop: { ok: v.profiles.desktop.ok, steps: v.profiles.desktop.steps } };
  draft.selection = { source: cand.source + (cand.itch ? "+itch" : ""), sampledAt: cand.sampledAt, metrics: { ...cand.metrics, stars7d: cand.velocity ? cand.velocity.stars7d : null, stars7dNote: cand.velocity ? cand.velocity.note : "缺失", itchRank: cand.itch ? cand.itch.rank : null, itchRatings: cand.itch ? cand.itch.ratings : null }, scores: { ...cand.scores, ...fs2 }, missing: cand.missing, reason: selectionReason(cand, { playability: v.playability, startupMs: v.startupMs }) };
  return { ok: true, cand, entry: draft, artifactDir: artDir, licenseText: lic.text, finalScore: fs2.total, warnings: [...san.warnings, ...L.warnings] };
}

/**
 * 先在本机复刻「主站 + 游戏域名」两个来源，把预发布页面放进去，再让浏览器验收。
 * siteRoot：整个网站仓库的目录（用真实的 _headers 做 CSP；真实首页做「原功能不受影响」检查）
 */
export function makeDraftVerifier({ cfg, siteRoot, target, tmp }) {
  return async (draft, artDir, licenseText, playbook, log) => {
    const stage = fs.mkdtempSync(path.join(tmp, "stage-")), mainDir = path.join(stage, "main"), hostDir = path.join(stage, "host");
    mkdirp(path.join(mainDir, "play", draft.slug)); mkdirp(path.join(hostDir, draft.artifact.path)); copyDir(artDir, path.join(hostDir, draft.artifact.path));
    const allGames = [...new Set(Object.values(cfg.targets).map((x) => x.gamesOrigin))].filter((o) => o !== target.gamesOrigin || true);
    const T = { ...target }; // siteOrigin / gamesOrigin 稍后换成本机端口
    const site = await createServer({ roots: () => [mainDir, siteRoot], headersText: () => fs.readFileSync(path.join(siteRoot, "_headers"), "utf8"), replace: () => allGames.map((o) => [o, T.gamesOrigin]), override: (req, u) => (u.pathname === "/api/hit" ? { status: 204, body: "" } : null) });
    const host = await createServer({ roots: () => [hostDir], headersText: () => hostHeaders({ ...T, frameAncestors: [T.siteOrigin] }) });
    T.siteOrigin = `http://main.test:${site.port}`; T.gamesOrigin = `http://games.test:${host.port}`;
    try {
      const v = syncAssets(mainDir); fs.writeFileSync(path.join(mainDir, "play", "control.json"), JSON.stringify({ paused: false, disabled: {} }));
      fs.writeFileSync(path.join(mainDir, "play", draft.slug, "index.html"), renderGame(draft, T, v));
      const hostRules = "MAP main.test 127.0.0.1, MAP games.test 127.0.0.1, MAP * ~NOTFOUND , EXCLUDE 127.0.0.1";
      return await verifyAll({ siteBase: T.siteOrigin, gameBase: T.gamesOrigin, slug: draft.slug, playbook, limits: cfg.limits, hostRules }, log);
    } finally { await site.close(); await host.close(); }
  };
}
