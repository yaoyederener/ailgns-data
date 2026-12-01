// 拉取锁定 commit 的源码 → 找静态网页根目录 → 只挑允许的文件做成「待验收产物」→ 静态扫描。
// 这一步不执行上游任何代码（不装依赖、不跑脚本、不读 README 里的指令），可以放在没有任何凭据、不能读私有仓库的环境里跑。
// v1 只收仓库里已经有现成静态产物的项目（可复现 = 锁 commit + 产物文件哈希）；需要 npm 构建的项目一律跳过。
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { http, rmrf, walk, treeHash, safeRegex, SHA_RE } from "./lib.mjs";

export async function resolveCommit(c) {
  if (c.pinned_sha) return c.pinned_sha;
  const [o, r] = c.full_name.split("/");
  if (c.id.startsWith("codeberg:")) {
    const j = await http(`https://codeberg.org/api/v1/repos/${o}/${r}/branches/${encodeURIComponent(c.default_branch || "main")}`);
    return j.commit.id;
  }
  try {
    const j = await http(`https://api.github.com/repos/${o}/${r}/commits/${encodeURIComponent(c.default_branch || "HEAD")}`, { headers: { accept: "application/vnd.github+json" }, retries: 0 });
    return j.sha;
  } catch (e) { // 接口不可用（限流 / 网络策略）：改用 git ls-remote 读 HEAD
    const out = execFileSync("git", ["ls-remote", gitUrl(c), c.default_branch ? `refs/heads/${c.default_branch}` : "HEAD"], { encoding: "utf8", env: gitEnv(), timeout: 60000 });
    const sha = out.split(/\s+/)[0];
    if (!SHA_RE.test(sha)) throw new Error("git ls-remote 没拿到提交号：" + out.slice(0, 80));
    return sha;
  }
}
const gitUrl = (c) => c.id.startsWith("codeberg:") ? `https://codeberg.org/${c.full_name}.git` : `https://github.com/${c.full_name}.git`;
// 拉源码时不跑钩子、不跟子模块、不拉 LFS、不弹登录
const gitEnv = () => ({ ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" });
function gitFetchSource(c, sha, destDir) {
  const g = (...a) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.symlinks=false", "-c", "protocol.file.allow=never", "-c", "advice.detachedHead=false", ...a], { cwd: destDir, env: gitEnv(), stdio: "pipe", timeout: 300000 });
  g("init", "-q"); g("remote", "add", "origin", gitUrl(c)); g("fetch", "-q", "--depth", "1", "origin", sha); g("checkout", "-q", "FETCH_HEAD");
  rmrf(path.join(destDir, ".git")); // 只要文件，不留 .git
}

export function archiveUrl(c, sha) {
  const [o, r] = c.full_name.split("/");
  return c.id.startsWith("codeberg:") ? `https://codeberg.org/${o}/${r}/archive/${sha}.tar.gz` : `https://codeload.github.com/${o}/${r}/tar.gz/${sha}`;
}

// 下载并安全解压到一个全新的空目录
export async function fetchSource(c, destDir, { maxBytes = 80 * 1048576 } = {}) {
  const sha = await resolveCommit(c);
  if (!SHA_RE.test(sha)) throw new Error("拿到的 commit 不是 40 位哈希：" + sha);
  rmrf(destDir); fs.mkdirSync(destDir, { recursive: true });
  const tgz = destDir + ".tar.gz";
  let via = "tarball";
  try {
    const r = await http(archiveUrl(c, sha), { raw: true, timeout: 120000, headers: { accept: "*/*" }, retries: 1 });
    if (!r.ok) throw new Error("下载源码失败 HTTP " + r.status);
    let n = 0; const ws = fs.createWriteStream(tgz);
    for await (const chunk of r.body) { n += chunk.length; if (n > maxBytes) { ws.destroy(); throw new Error("源码包超过 " + maxBytes + " 字节上限"); } ws.write(chunk); }
    await new Promise((ok, bad) => ws.end((e) => (e ? bad(e) : ok())));
    // tar 只解压，不执行；去掉属主和权限位；之后再清掉所有符号链接 / 硬链接
    execFileSync("tar", ["-xzf", tgz, "-C", destDir, "--strip-components=1", "--no-same-owner", "--no-same-permissions"], { stdio: "pipe" });
    fs.rmSync(tgz, { force: true });
  } catch (e) { // 打包下载不可用时退回 git 浅拉取同一个 commit
    fs.rmSync(tgz, { force: true }); rmrf(destDir); fs.mkdirSync(destDir, { recursive: true }); via = "git";
    gitFetchSource(c, sha, destDir);
    let total = 0; for (const f of walk(destDir)) total += f.size || 0;
    if (total > maxBytes) throw new Error("源码超过 " + maxBytes + " 字节上限");
  }
  let removed = 0;
  for (const f of walk(destDir)) if (f.symlink) { fs.rmSync(path.join(destDir, f.rel), { force: true }); removed++; }
  return { sha, repoDir: destDir, symlinks_removed: removed, via };
}

const SRC_REF = /<script[^>]+(type=["']module["'])[^>]+src=["']\/?(src|app)\/[^"']+\.(ts|tsx|jsx)["']|src=["'][^"']+\.(ts|tsx|jsx)["']/i;
const ROOTS = [".", "docs", "dist", "build", "public", "www", "web", "game", "static", "src"];
const SKIP_DIR = /(^|\/)(node_modules|\.git|\.github|tests?|__tests__|spec|e2e|cypress|\.vscode|\.idea)(\/|$)/i;

// 找到能直接当网页打开的目录：有 index.html、且不是需要构建的源码入口
export function findWebRoot(repoDir) {
  const tried = [];
  const order = [...ROOTS];
  for (const d of order) {
    const idx = path.join(repoDir, d, "index.html");
    if (!fs.existsSync(idx)) continue;
    const html = fs.readFileSync(idx, "utf8");
    if (SRC_REF.test(html)) { tried.push(d + "（入口引用 .ts/.jsx 源码，需要构建）"); continue; }
    if (html.length < 200 && /http-equiv=["']refresh/i.test(html)) { tried.push(d + "（只是跳转页）"); continue; }
    return { root: d, tried };
  }
  return { root: null, tried };
}

export function buildArtifact(repoDir, outDir, config, meta) {
  const L = config.limits, { root, tried } = findWebRoot(repoDir);
  if (root === null) return { ok: false, reason: "找不到可直接打开的静态入口（index.html）" + (tried.length ? "：" + tried.join("；") : "；需要 npm 构建的项目 v1 不收") };
  const srcDir = path.resolve(repoDir, root), allowed = new Set(L.allowed_ext);
  rmrf(outDir); fs.mkdirSync(outDir, { recursive: true });
  let files = 0, bytes = 0; const skipped = [];
  for (const f of walk(srcDir)) {
    if (f.symlink) continue;
    const rel = f.rel;
    if (SKIP_DIR.test(rel) || /(^|\/)(package(-lock)?\.json|yarn\.lock|\.gitignore|\.DS_Store|readme[^/]*|license[^/]*|changelog[^/]*)$/i.test(rel) || /\.map$/i.test(rel) || /(^|\/)\./.test(rel)) continue;
    const ext = rel.split(".").pop().toLowerCase();
    if (!allowed.has(ext) || ["md", "txt"].includes(ext)) { skipped.push(rel); continue; }
    if (f.size > L.max_file_bytes) return { ok: false, reason: `文件 ${rel} 有 ${(f.size / 1048576).toFixed(1)} MB，超过单文件上限` };
    files++; bytes += f.size;
    if (files > L.max_files) return { ok: false, reason: `文件数超过上限 ${L.max_files}` };
    if (bytes > L.max_total_bytes) return { ok: false, reason: `总体积超过上限 ${(L.max_total_bytes / 1048576).toFixed(0)} MB` };
    const dst = path.join(outDir, rel);
    if (!path.resolve(dst).startsWith(path.resolve(outDir) + path.sep)) return { ok: false, reason: "文件路径越界：" + rel };
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(f.abs, dst);
  }
  const html = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim().slice(0, 80);
  return { ok: true, web_root: root, files, bytes, skipped: skipped.slice(0, 20), skipped_count: skipped.length, title };
}

// 静态扫描：外联脚本 / 样式、追踪、钱包、跳转、信标。任何一项命中直接不合格
export function staticScan(dir, config) {
  const S = config.scan, tr = S.tracker_domains.map((d) => d.toLowerCase());
  const wallet = safeRegex(S.wallet_patterns), nav = safeRegex(S.navigation_patterns), ads = safeRegex(S.ad_patterns || []);
  const f = { tracker: [], wallet: [], navigation: [], ads: [], external_load: [], beacon: [], other_hosts: [] };
  const hosts = new Set();
  for (const file of walk(dir)) {
    if (file.symlink || !/\.(html?|js|mjs|css|json|svg|xml)$/i.test(file.rel) || file.size > 4 * 1048576) continue;
    const t = fs.readFileSync(file.abs, "utf8"), tl = t.toLowerCase();
    for (const d of tr) if (tl.includes(d)) f.tracker.push(`${file.rel}: ${d}`);
    for (const re of wallet) { const m = t.match(re); if (m) f.wallet.push(`${file.rel}: ${m[0]}`); }
    for (const re of nav) { const m = t.match(re); if (m) f.navigation.push(`${file.rel}: ${m[0]}`); }
    for (const re of ads) { const m = t.match(re); if (m) f.ads.push(`${file.rel}: ${m[0]}`); }
    if (/\bsendBeacon\b/.test(t)) f.beacon.push(file.rel + ": sendBeacon");
    if (/\.html?$/i.test(file.rel)) {
      for (const m of t.matchAll(/<(script|link|img|iframe|source|audio|video|embed|object)\b[^>]*?\b(src|href|data)\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/gi)) {
        if (/<link\b/i.test(m[0]) && /rel=["']?(canonical|alternate|author|license|help|dns-prefetch|preconnect)/i.test(m[0]) && !/stylesheet|preload|modulepreload/i.test(m[0])) { if (/preconnect|dns-prefetch/.test(m[0])) f.external_load.push(`${file.rel}: ${m[3]}（预连接）`); continue; }
        f.external_load.push(`${file.rel}: ${m[3]}`);
      }
      if (/<iframe\b/i.test(t)) f.external_load.push(file.rel + ": 内含 iframe");
      if (/<form\b[^>]*action=["']?https?:/i.test(t)) f.external_load.push(file.rel + ": 表单提交到外部地址");
    }
    if (/\.css$/i.test(file.rel)) for (const m of t.matchAll(/(?:@import\s+(?:url\()?|url\()\s*["']?((?:https?:)?\/\/[^"')\s]+)/gi)) f.external_load.push(`${file.rel}: ${m[1]}`);
    if (/\.(js|mjs)$/i.test(file.rel) && (/\bfetch\(\s*["'`]https?:/.test(t) || /new WebSocket\(\s*["'`]wss?:/.test(t) || /importScripts\(\s*["'`]https?:/.test(t))) f.external_load.push(file.rel + ": 代码里直接请求外部地址");
    for (const m of t.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) hosts.add(m[1].toLowerCase());
  }
  f.other_hosts = [...hosts].slice(0, 30);
  const uniq = (a) => [...new Set(a)].slice(0, 12);
  for (const k of ["tracker", "wallet", "navigation", "ads", "external_load", "beacon"]) f[k] = uniq(f[k]);
  const reasons = [];
  if (f.tracker.length) reasons.push("含第三方追踪 / 广告 / 平台 SDK：" + f.tracker.slice(0, 4).join("；"));
  if (f.wallet.length) reasons.push("含钱包 / Web3 相关代码：" + f.wallet.slice(0, 4).join("；"));
  if (f.navigation.length) reasons.push("含弹窗或顶层跳转代码：" + f.navigation.slice(0, 4).join("；"));
  if (f.ads.length) reasons.push("含广告 / 网页变现 / 奖励广告代码：" + f.ads.slice(0, 4).join("；"));
  if (f.external_load.length) reasons.push("加载外部资源 / 外联：" + f.external_load.slice(0, 4).join("；"));
  if (f.beacon.length) reasons.push("使用 sendBeacon（常用于追踪）：" + f.beacon.slice(0, 2).join("；"));
  return { ok: reasons.length === 0, reasons, findings: f };
}

// 第三方组件的许可证 / 声明文件（vendor 里的 MediaPipe 之类，Apache / BSD 都要求随分发保留）：原样拷成 .txt 放进 _licenses/
const NOTICE_NAME = /(third[-_ ]?party|notice|credits?|attribution|licen[cs]e|copying|patents)/i;
export function collectNotices(repoDir, outDir, max = 30) {
  const got = [];
  for (const f of walk(repoDir)) {
    if (f.symlink || f.size > 300000 || got.length >= max) continue;
    const base = f.rel.split("/").pop();
    if (SKIP_DIR.test(f.rel) || !NOTICE_NAME.test(base) || /\.(js|mjs|css|json|html?|png|jpe?g|gif|svg|wasm|map)$/i.test(base)) continue;
    const dst = "_licenses/" + f.rel.replace(/[^A-Za-z0-9._-]+/g, "__") + (/\.(txt|md)$/i.test(base) ? "" : ".txt");
    fs.mkdirSync(path.join(outDir, "_licenses"), { recursive: true });
    fs.copyFileSync(f.abs, path.join(outDir, dst.endsWith(".md") ? dst.replace(/\.md$/i, ".txt") : dst)); got.push(dst.replace(/\.md$/i, ".txt"));
  }
  return got;
}

// 把许可证原文和署名说明放进产物（上游要求保留版权声明；同时让产物自带出处）
export function addNotices(outDir, { meta, sha, lic, noticeFiles = [] }) {
  fs.writeFileSync(path.join(outDir, "LICENSE.txt"), lic.license_text || "");
  const lines = [
    `${meta.name}`, `原作者：${meta.owner}`, `原项目：${meta.html_url}`, `锁定提交：${sha}`, `代码许可证：${lic.code_license}`,
    ...(lic.attribution.copyright.length ? ["", ...lic.attribution.copyright] : []),
    ...(lic.attribution.credits_excerpt ? ["", "素材署名 / 授权说明（摘自上游）：", lic.attribution.credits_excerpt] : []),
    ...(noticeFiles.length ? ["", "随游戏一起分发的上游许可证 / 声明文件：", ...noticeFiles.map((x) => "  " + x)] : []),
    "", "AiLGNS 在隔离环境中原样托管此游戏，未修改上游文件（仅添加本说明和 LICENSE.txt）。",
  ];
  fs.writeFileSync(path.join(outDir, "NOTICE.txt"), lines.join("\n") + "\n");
}

export const hashArtifact = (dir) => treeHash(dir);
