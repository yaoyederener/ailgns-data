// 隔离构建：第三方仓库的「npm 安装 + 构建脚本」只在一次性 Docker 容器里跑。
//
// 分两步，第三方代码只在第二步执行：
//   1 宿主机装依赖：npm ci / pnpm / yarn1 加 --ignore-scripts，只下载、不执行任何包的脚本；必须有锁文件且依赖全部来自官方 npm 源；
//     仓库里的 .npmrc / .yarnrc / .pnpmfile.cjs 先删掉；只给最少的环境变量（没有任何令牌）。
//   2 一次性 Docker 容器里构建：断网（--network none），只挂载这一个候选的临时代码目录（/w），没有本仓库、没有凭据、没有 docker.sock；
//     非 root、丢掉全部 capability、no-new-privileges、限内存 / CPU / 进程数 / 时长，跑完即删。
// 构建产物出来以后，和「仓库里现成的静态页」走完全相同的扫描 → 授权 → 浏览器验收，一项不过就丢。
// 打包进游戏的第三方库也要过许可证名单，许可证全文随游戏一起发布（licenses/THIRD-PARTY-LICENSES.txt）。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { cleanText, rmrf, sha256, walk } from "./util.mjs";

export const OUT_REL = "__arcade_out__";
const OUT_DIRS = ["dist", "build", "out", "public", "www", "docs", "release", "site", "web"];
// 只在构建时用、不会打包进游戏的工具（通用构建时判断「打包了哪些库」用；vite 构建用 sourcemap 精确判断，不靠这张表）
const TOOLING = /^(@types\/|@typescript-eslint\/|@vitejs\/|@babel\/|@rollup\/|@swc\/|@esbuild\/|@parcel\/|@webpack-cli\/|eslint|prettier|typescript$|ts-node$|tsx$|vite|rollup|webpack|parcel|esbuild|terser|uglify|babel|postcss|autoprefixer|tailwindcss$|sass$|less$|stylus$|gh-pages$|serve$|http-server$|live-server$|jest|vitest|mocha|chai$|nodemon$|concurrently$|cross-env$|rimraf$|npm-run-all|copy-webpack-plugin$|html-webpack-plugin$|mini-css-extract-plugin$|.*-loader$|.*-plugin$|husky$|lint-staged$|playwright|@playwright\/|puppeteer)/;

const readJsonSafe = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

/** 看这个仓库能不能（以及怎么）在隔离环境里构建。只读文件，不执行任何东西 */
export function planBuild(repoDir, cfg) {
  const b = cfg.build || {}, reasons = [];
  const pkg = readJsonSafe(path.join(repoDir, "package.json"));
  if (!pkg) return { ok: false, reasons: ["needs_build：没有 package.json，不知道怎么构建"] };
  const script = pkg.scripts && typeof pkg.scripts.build === "string" ? pkg.scripts.build : "";
  if (!script) return { ok: false, reasons: ["no_static_entry：没有现成的静态页，也没有 build 脚本"] };
  if (pkg.workspaces) reasons.push("build_unsupported：多包工作区（workspaces），自动流程不处理");
  let pm = null, lock = null;
  if (fs.existsSync(path.join(repoDir, "package-lock.json"))) { pm = "npm"; lock = "package-lock.json"; }
  else if (fs.existsSync(path.join(repoDir, "pnpm-lock.yaml"))) { pm = "pnpm"; lock = "pnpm-lock.yaml"; }
  else if (fs.existsSync(path.join(repoDir, "yarn.lock"))) {
    lock = "yarn.lock"; const head = fs.readFileSync(path.join(repoDir, lock), "utf8").slice(0, 400);
    if (/__metadata:/.test(head) || /^yarn@[2-9]/.test(String(pkg.packageManager || ""))) reasons.push("build_unsupported：Yarn 2+（PnP）锁文件，自动流程只支持 npm / pnpm / yarn 1");
    else pm = "yarn";
  }
  if (!lock && b.requireLockfile !== false) reasons.push("needs_build_no_lockfile：要构建但没有锁文件（package-lock / pnpm-lock / yarn.lock），构建不可复现，跳过");
  if (!lock && b.requireLockfile === false) pm = "npm";
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const kind = deps.vite && /\bvite\s+build\b/.test(script) ? "vite" : "generic";
  if (reasons.length) return { ok: false, reasons };
  const lockHash = sha256(fs.readFileSync(path.join(repoDir, lock)));
  return { ok: true, pm, lock, lockHash, kind, script: cleanText(script, 200), packageManager: cleanText(pkg.packageManager || "", 60) };
}

const REGISTRY_OK = /^https:\/\/registry\.(npmjs\.org|yarnpkg\.com)\//;
// 国内常用的 npm 官方镜像：内容和官方源逐字节相同；以及老锁文件里 http:// 的官方源。装之前把锁文件里的地址改回官方源，实际下载只走官方源（锁文件里的校验和照样核对）
const MIRRORS = /https?:\/\/registry\.(npmmirror\.com|npm\.taobao\.org)\/|http:\/\/registry\.(npmjs\.org|yarnpkg\.com)\//g; // 旧锁文件里的 http:// 官方源也改成 https
export function normalizeMirrors(repoDir, plan) {
  const p = path.join(repoDir, plan.lock), t = fs.readFileSync(p, "utf8"), u = t.replace(MIRRORS, plan.pm === "yarn" ? "https://registry.yarnpkg.com/" : "https://registry.npmjs.org/");
  if (u !== t) { fs.writeFileSync(p, u); return true; }
  return false;
}
/** 锁文件里每个包都必须来自官方 npm 源：不许 git / 本地路径 / 链接 / 别的下载地址（防供应链投毒，也保证可复现） */
export function checkLockfile(repoDir, plan) {
  const t = fs.readFileSync(path.join(repoDir, plan.lock), "utf8"), bad = [];
  if (plan.pm === "npm") {
    const j = (() => { try { return JSON.parse(t); } catch { return null; } })();
    if (!j) return ["lockfile_invalid：package-lock.json 解析不了"];
    for (const [k, v] of Object.entries(j.packages || j.dependencies || {})) {
      if (!k) continue;
      if (v.link) bad.push(`${k} 是本地链接`);
      else if (v.resolved && !REGISTRY_OK.test(v.resolved)) bad.push(`${k} 来自 ${String(v.resolved).slice(0, 60)}`);
      if (bad.length > 3) break;
    }
  } else if (plan.pm === "pnpm") {
    for (const m of t.matchAll(/(tarball:\s*(\S+)|type:\s*git\b|\b(link|file|git\+[a-z]+|github):[^\s'"]*)/g)) { if (m[2] && REGISTRY_OK.test(m[2])) continue; bad.push(m[0].slice(0, 80)); if (bad.length > 3) break; }
  } else {
    for (const m of t.matchAll(/^\s+resolved\s+"([^"]+)"/gm)) { if (!REGISTRY_OK.test(m[1])) bad.push(m[1].slice(0, 80)); if (bad.length > 3) break; }
  }
  return bad.length ? [`lockfile_untrusted_source：依赖不全来自官方 npm 源（${cleanText(bad.join("；"), 200)}）`] : [];
}

/** 第一步（宿主机，只下载不执行）：按锁文件装依赖，--ignore-scripts，任何依赖包的安装脚本都不跑 */
export function installCommand(plan) {
  const pnpmV = /^pnpm@(\d+\.\d+\.\d+)$/.exec(plan.packageManager || "");
  return {
    npm: ["npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=error", "--registry=https://registry.npmjs.org/"]],
    pnpm: ["npx", ["--yes", `pnpm@${pnpmV ? pnpmV[1] : "9.15.9"}`, "install", "--frozen-lockfile", "--ignore-scripts", "--config.registry=https://registry.npmjs.org/", "--reporter=append-only"]],
    yarn: ["npx", ["--yes", "yarn@1.22.22", "install", "--frozen-lockfile", "--ignore-scripts", "--non-interactive", "--silent", "--registry", "https://registry.yarnpkg.com"]],
  }[plan.pm];
}
/** 第二步（容器里，断网）：真正执行第三方代码的只有这一步 */
export function buildCommand(plan) {
  // vite：直接调 vite 本体，强制相对路径（游戏放在 g/<slug>/<commit>/ 子目录里）、输出到固定目录、带 sourcemap（用来精确判断打包了哪些库，之后删掉）
  return plan.kind === "vite" ? `node node_modules/vite/bin/vite.js build --base ./ --outDir ${OUT_REL} --emptyOutDir --sourcemap --logLevel warn` : "npm run build --silent";
}

function findOutDir(repoDir, rel = "", depth = 0) {
  if (fs.existsSync(path.join(repoDir, rel, OUT_REL, "index.html"))) return path.posix.join(rel, OUT_REL);
  if (depth >= 2) return null;
  for (const e of fs.readdirSync(path.join(repoDir, rel), { withFileTypes: true })) {
    if (!e.isDirectory() || e.isSymbolicLink() || /^(node_modules|\.git)$/.test(e.name) || e.name.startsWith(".")) continue;
    const r = findOutDir(repoDir, path.posix.join(rel, e.name), depth + 1); if (r) return r;
  }
  return null;
}

export function dockerAvailable() {
  const r = spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], { encoding: "utf8", timeout: 20000 });
  return r.status === 0 && /\d/.test(r.stdout || "");
}
const tailOf = (r) => cleanText(String((r.stderr || "") + "\n" + (r.stdout || "")).split("\n").filter(Boolean).slice(-12).join(" | "), 600);
// 宿主机装依赖时只给最少的环境变量：路径、语言、出网代理和 CA（这台机器出网本来就要走它们）。任何令牌都不给
const HOST_ENV_KEYS = /^(PATH|LANG|LC_ALL|TZ|HTTPS?_PROXY|https?_proxy|NO_PROXY|no_proxy|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|npm_config_(https_)?proxy|npm_config_noproxy)$/;

/**
 * 装依赖（宿主机、不执行任何包代码）→ 构建（一次性容器、断网、无任何环境变量）。返回 {ok, reasons, outRel, meta, log}
 */
export function runIsolatedBuild(repoDir, plan, cfg, log) {
  const b = cfg.build || {}, started = Date.now(), budgetMs = (b.timeoutSec || 480) * 1000;
  if (!dockerAvailable()) return { ok: false, reasons: ["build_unavailable：本机没有可用的 Docker，不在宿主机上跑第三方构建（拦下）"] };
  const mirrored = normalizeMirrors(repoDir, plan);
  const lockBad = checkLockfile(repoDir, plan); if (lockBad.length) return { ok: false, reasons: lockBad };
  rmrf(path.join(repoDir, ".git")); rmrf(path.join(repoDir, OUT_REL));
  // 仓库自带的包管理器配置可能改下载源、指定要执行的文件（.pnpmfile.cjs / .yarnrc 的 yarn-path），一律删掉
  for (const f of [".npmrc", ".yarnrc", ".yarnrc.yml", ".pnpmfile.cjs", ".pnpmfile.js", ".yarn"]) rmrf(path.join(repoDir, f));
  // 1 装依赖
  const home = fs.mkdtempSync(path.join(path.dirname(path.resolve(repoDir)), "home-"));
  const env = { HOME: home, npm_config_cache: path.join(home, ".npm"), npm_config_update_notifier: "false", CI: "1", ADBLOCK: "1", DISABLE_OPENCOLLECTIVE: "1" };
  for (const [k, v] of Object.entries(process.env)) if (HOST_ENV_KEYS.test(k)) env[k] = v;
  const [bin, iargs] = installCommand(plan);
  log && log.info("build.install", `装依赖（${plan.pm}，--ignore-scripts，锁文件 ${plan.lock}）`);
  const ri = spawnSync(bin, iargs, { cwd: repoDir, env, encoding: "utf8", timeout: budgetMs, maxBuffer: 32 << 20 });
  rmrf(home);
  if (ri.error && ri.error.code === "ETIMEDOUT") return { ok: false, reasons: [`build_timeout：装依赖超过 ${b.timeoutSec || 480} 秒`], log: tailOf(ri) };
  if (ri.status !== 0) return { ok: false, reasons: [`build_install_failed：按锁文件装依赖失败（退出码 ${ri.status}）`], log: tailOf(ri) };
  // 2 构建：一次性容器，断网
  const name = "arcade-build-" + crypto.randomBytes(6).toString("hex");
  const uid = typeof process.getuid === "function" ? `${process.getuid()}:${process.getgid()}` : "1000:1000";
  const cenv = { HOME: "/tmp", CI: "1", NODE_OPTIONS: "--max-old-space-size=2560", npm_config_update_notifier: "false", NO_UPDATE_NOTIFIER: "1" };
  const args = ["run", "--rm", "--name", name, "--user", uid, "--network", "none",
    "--memory", b.memory || "3g", "--cpus", String(b.cpus || 2), "--pids-limit", "1024", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--tmpfs", "/tmp:rw,exec,size=1g", "-v", `${path.resolve(repoDir)}:/w`, "-w", "/w"];
  for (const [k, v] of Object.entries(cenv)) args.push("-e", `${k}=${v}`);
  args.push(b.image, "sh", "-c", buildCommand(plan));
  log && log.info("build.start", `隔离容器里构建（断网，${plan.kind}）`, { image: b.image });
  const left = Math.max(30000, budgetMs - (Date.now() - started));
  const r = spawnSync("docker", args, { encoding: "utf8", timeout: left, maxBuffer: 32 << 20 });
  spawnSync("docker", ["rm", "-f", name], { timeout: 30000 }); // 超时被杀时容器还在，这里一定清掉
  const tail = tailOf(r), durationMs = Date.now() - started;
  if (r.error && r.error.code === "ETIMEDOUT") return { ok: false, reasons: [`build_timeout：构建超过 ${b.timeoutSec || 480} 秒`], log: tail };
  if (r.status !== 0) return { ok: false, reasons: [`build_failed：构建失败（退出码 ${r.status}${/ENOTFOUND|EAI_AGAIN|getaddrinfo|fetch failed/i.test(tail) ? "，构建过程要联网，容器是断网的" : ""}）`], log: tail };
  // 找产物
  let outRel = null;
  if (plan.kind === "vite") outRel = findOutDir(repoDir); // vite 的 outDir 相对于配置里的 root（可能是 src/ 之类的子目录）
  else for (const d of OUT_DIRS) { const p = path.join(repoDir, d, "index.html"); if (fs.existsSync(p) && fs.statSync(p).mtimeMs >= started - 5000) { outRel = d; break; } }
  if (!outRel) return { ok: false, reasons: ["build_no_output：构建成功但没找到新生成的 index.html"], log: tail };
  const nodeV = spawnSync("docker", ["run", "--rm", "--network", "none", b.image, "node", "-v"], { encoding: "utf8", timeout: 60000 }).stdout?.trim() || null;
  log && log.info("build.done", `构建完成，产物目录 ${outRel}，用时 ${Math.round(durationMs / 1000)} 秒`);
  return { ok: true, outRel, log: tail, meta: { pm: plan.pm, kind: plan.kind, lockfile: plan.lock, lockSha256: plan.lockHash, image: b.image, node: nodeV, durationMs, install: [installCommand(plan)[0], ...installCommand(plan)[1]].join(" "), command: buildCommand(plan), network: "none", mirrorRewritten: mirrored } };
}

// ---------- 打包进游戏的第三方库：查许可证、收集许可证全文 ----------

/** SPDX 表达式能不能满足允许名单：「A OR B」任一可行即可，「A AND B」都要允许 */
export function spdxAllowed(expr, allow) {
  if (!expr || typeof expr !== "string") return false;
  const s = expr.replace(/[()]/g, " ").trim();
  return s.split(/\s+OR\s+/i).some((alt) => alt.split(/\s+AND\s+/i).every((x) => allow.includes(x.trim().replace(/\+$/, ""))));
}
const pkgLicense = (pj) => typeof pj.license === "string" ? pj.license : pj.license && pj.license.type ? pj.license.type : Array.isArray(pj.licenses) ? pj.licenses.map((l) => l.type || l).join(" OR ") : null;
const NOTICE_FREE = ["0BSD", "Unlicense", "CC0-1.0"];
// 原包没附许可证文件、但 package.json 声明了 MIT / ISC：按标准文本补全（这两种许可证只要求保留版权声明和许可声明）
const MIT_TEXT = (who) => `MIT License\n\nCopyright (c) ${who}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const ISC_TEXT = (who) => `ISC License\n\nCopyright (c) ${who}\n\nPermission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;
const authorOf = (pj) => cleanText(typeof pj.author === "string" ? pj.author.replace(/\s*[<(].*$/, "") : pj.author && pj.author.name ? pj.author.name : `${pj.name} contributors`, 120);

function findPkgDirFrom(absFile) {
  let d = path.dirname(absFile);
  for (let i = 0; i < 12 && d.includes("node_modules"); i++) { if (fs.existsSync(path.join(d, "package.json"))) { const pj = readJsonSafe(path.join(d, "package.json")); if (pj && pj.name && d.endsWith(pj.name.replace("/", path.sep))) return d; } d = path.dirname(d); }
  return null;
}
function resolvePkg(fromDir, name) {
  let d = fromDir;
  for (let i = 0; i < 30; i++) { const p = path.join(d, "node_modules", name); if (fs.existsSync(path.join(p, "package.json"))) return fs.realpathSync(p); const up = path.dirname(d); if (up === d) break; d = up; }
  return null;
}

/** 用 vite 产出的 sourcemap 精确找出被打包进去的 npm 包目录 */
export function bundledFromSourcemaps(outDir, repoDir) {
  const root = fs.realpathSync(repoDir) + path.sep;
  const dirs = new Set();
  for (const f of walk(outDir)) {
    if (!/\.map$/.test(f.rel)) continue;
    const m = readJsonSafe(f.abs); if (!m || !Array.isArray(m.sources)) continue;
    const base = path.resolve(path.dirname(f.abs), m.sourceRoot || "");
    for (const s of m.sources) { if (!/node_modules/.test(s)) continue; const abs = path.resolve(base, s.replace(/^[a-z]+:\/\//i, "")); const d = findPkgDirFrom(abs); if (!d) continue; const real = fs.realpathSync(d); if (real.startsWith(root)) dirs.add(real); }
  }
  return [...dirs];
}
/** 通用构建（没有 sourcemap）：dependencies 的完整闭包 + 不是构建工具的 devDependencies 及其闭包（宁可多查） */
export function bundledFromManifest(repoDir) {
  const pkg = readJsonSafe(path.join(repoDir, "package.json")) || {}, seen = new Set(), out = [];
  const roots = [...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {}).filter((n) => !TOOLING.test(n))];
  const root = fs.realpathSync(repoDir) + path.sep;
  const visit = (from, name) => { const d = resolvePkg(from, name); if (!d || seen.has(d) || !d.startsWith(root)) return; seen.add(d); out.push(d); const pj = readJsonSafe(path.join(d, "package.json")) || {}; for (const n of Object.keys(pj.dependencies || {})) visit(d, n); };
  for (const n of roots) visit(repoDir, n);
  return out;
}

/** 检查第三方库许可证，返回 {ok, reasons, packages:[{name,version,license}], text} */
export function checkBundledLicenses(pkgDirs, cfg, extraDirs = []) {
  const allow = cfg.licenses.allowCode, reasons = [], packages = [], parts = [], seen = new Set();
  for (const d of [...pkgDirs, ...extraDirs]) {
    const pj = readJsonSafe(path.join(d, "package.json")); if (!pj || !pj.name) continue;
    const key = pj.name + "@" + pj.version; if (seen.has(key)) continue; seen.add(key);
    const lic = pkgLicense(pj);
    if (!spdxAllowed(lic, allow)) { reasons.push(`dep_license_not_allowed：打包进游戏的库 ${cleanText(pj.name, 60)}@${cleanText(pj.version, 20)} 许可证是「${cleanText(lic || "缺失", 40)}」，不在允许名单`); continue; }
    const lf = (fs.readdirSync(d).find((n) => /^(licen[sc]e|copying)(\..*)?$/i.test(n) && fs.statSync(path.join(d, n)).isFile()));
    let text = lf ? fs.readFileSync(path.join(d, lf), "utf8").slice(0, 20000) : null, generated = false;
    if (!text && NOTICE_FREE.some((x) => spdxAllowed(lic, [x]))) text = `${lic}（该许可证不要求附带声明）`;
    if (!text && spdxAllowed(lic, ["MIT"])) { text = MIT_TEXT(authorOf(pj)); generated = true; }
    if (!text && spdxAllowed(lic, ["ISC"])) { text = ISC_TEXT(authorOf(pj)); generated = true; }
    if (!text) { reasons.push(`dep_license_text_missing：库 ${cleanText(pj.name, 60)}@${cleanText(pj.version, 20)} 没附许可证全文（${cleanText(lic, 30)}），无法满足署名义务`); continue; }
    packages.push({ name: cleanText(pj.name, 80), version: cleanText(pj.version, 30), license: cleanText(lic, 60), ...(generated ? { licenseTextGenerated: true } : {}) });
    parts.push(`==== ${pj.name}@${pj.version}（${lic}）====\n` + (generated ? `（原包未附许可证文件，以下按其 package.json 声明的 ${lic} 标准文本补全）\n` : "") + text);
  }
  packages.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: !reasons.length, reasons: reasons.slice(0, 8), packages, text: parts.join("\n\n") };
}

/** 构建产物里删掉 sourcemap 文件和指向它们的注释（不发布源码映射） */
export function stripSourcemaps(outDir) {
  for (const f of walk(outDir)) {
    if (/\.map$/.test(f.rel)) { fs.rmSync(f.abs, { force: true }); continue; }
    if (/\.(m?js|css)$/.test(f.rel)) { const t = fs.readFileSync(f.abs, "utf8"), u = t.replace(/\n?\/[/*][#@] sourceMappingURL=[^\n*]*(\*\/)?/g, ""); if (u !== t) fs.writeFileSync(f.abs, u); }
  }
}
