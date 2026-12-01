// 取上游代码：只做「浅拉取指定 commit 到临时目录」。不装依赖、不跑脚本、不开子模块、不开 LFS、不开 hooks。
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { mkdirp, rmrf, cleanText } from "./util.mjs";

const SAFE_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1", GIT_CONFIG_NOSYSTEM: "1", GIT_ASKPASS: "echo", GH_TOKEN: "", GITHUB_TOKEN: "" };
const gitq = (cwd, args) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.symlinks=false", "-c", "protocol.file.allow=" + (process.env.ARCADE_ALLOW_LOCAL_REMOTE ? "always" : "never"), "-c", "submodule.recurse=false", ...args], { cwd, env: SAFE_ENV, encoding: "utf8", timeout: 240000, stdio: ["ignore", "pipe", "pipe"] }).trim();

export function fetchUpstream(cand, dir, { pin } = {}) {
  const url = cand.cloneUrl;
  const local = process.env.ARCADE_ALLOW_LOCAL_REMOTE && url.startsWith("file://");
  if (!local && !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?$/.test(url)) throw new Error("上游地址不是 github.com 的 https 仓库：" + url);
  rmrf(dir); mkdirp(dir);
  gitq(dir, ["init", "-q"]); gitq(dir, ["remote", "add", "origin", url]);
  gitq(dir, ["fetch", "-q", "--depth", "1", "--no-tags", "origin", pin || cand.defaultBranch || "HEAD"]);
  gitq(dir, ["checkout", "-q", "--detach", "FETCH_HEAD"]);
  return { sha: gitq(dir, ["rev-parse", "HEAD"]), committedAt: gitq(dir, ["log", "-1", "--format=%cI"]) };
}

const ENTRY_DIRS = ["", "docs", "public", "dist", "build", "www", "web", "static", "site", "game", "play", "release", "out", "bin"];
/** 找「已经构建好的静态入口」。入口 index.html 引用的本地文件都必须存在，否则不算 */
export function locateEntry(repoDir) {
  for (const d of ENTRY_DIRS) {
    const idx = path.join(repoDir, d, "index.html");
    if (!fs.existsSync(idx) || !fs.statSync(idx).isFile()) continue;
    const html = fs.readFileSync(idx, "utf8");
    const refs = [...html.matchAll(/<(?:script|link|img|audio|video|source|iframe)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"'#?]+)["']/gi)].map((m) => m[1]).filter((u) => !/^(https?:|\/\/|data:|mailto:|javascript:)/i.test(u));
    const missing = refs.filter((r) => !fs.existsSync(path.join(repoDir, d, r.replace(/^\//, ""))) && !/\.(ico|webmanifest)$/.test(r) && !/manifest\.json$/.test(r));
    if (missing.length) continue;
    if (/<script[^>]+src\s*=\s*["'][^"']*(\/src\/|\.ts["']|\.jsx["']|\.tsx["'])/i.test(html)) continue; // 开发模板，不是构建产物
    return { dir: d, title: cleanText((/<title[^>]*>([^<]*)<\/title>/i.exec(html) || [])[1], 80) };
  }
  return null;
}
export function readFirst(repoDir, names) {
  for (const n of names) { const p = path.join(repoDir, n); if (fs.existsSync(p) && fs.statSync(p).isFile()) return { name: n, text: fs.readFileSync(p, "utf8").slice(0, 60000) }; }
  return { name: null, text: "" };
}
export const LICENSE_NAMES = ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENCE", "LICENCE.md", "COPYING", "UNLICENSE", "LICENSE-MIT", "license", "License"];
export const README_NAMES = ["README.md", "README", "README.txt", "readme.md", "Readme.md"];
