// 每日开源小游戏 · 共用小工具（无第三方依赖，Node 22）
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const ARCADE_DIR = path.join(ROOT, "arcade");
export const UA = "ailgns-arcade-bot/1.0 (+https://ailgns.dev/arcade/)";

export const readJson = (p, dflt) => {
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { if (dflt !== undefined) return dflt; throw e; }
};
export const writeJson = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(o, null, 2) + "\n"); };
export const loadConfig = (dir = ARCADE_DIR) => readJson(path.join(dir, "config.json"));
export const loadControl = (dir = ARCADE_DIR) => readJson(path.join(dir, "control.json"), { paused: false, delisted: {} });
export const loadManifest = (dir = ARCADE_DIR) => readJson(path.join(dir, "manifest.json"), { version: 1, games: [] });

export const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

// 温哥华当地时间（自动处理夏令时 PST/PDT）
export function localParts(tz = "America/Vancouver", ms = Date.now()) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const o = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { date: `${o.year}-${o.month}-${o.day}`, hour: +o.hour, minute: +o.minute, hm: `${o.hour}:${o.minute}` };
}
export const hmToMin = (hm) => { const [h, m] = String(hm).split(":").map(Number); return h * 60 + (m || 0); };

// 定时门：现在是不是该跑了。窗口 = 配置时间起 window_minutes 分钟内；当天已经发过（含回滚的）就不再跑
export function scheduleGate(config, manifest, now = Date.now()) {
  const tz = config.schedule.timezone, p = localParts(tz, now);
  const startMin = hmToMin(config.schedule.local_time), cur = p.hour * 60 + p.minute;
  const inWindow = cur >= startMin && cur < startMin + (config.schedule.window_minutes || 180);
  const used = dayUsed(manifest, p.date);
  return { run: inWindow && !used, inWindow, used, date: p.date, now: p.hm };
}
// 这个温哥华自然日有没有发布过（上线过的、上线后被回滚的都算用掉了名额）
export function dayUsed(manifest, date) {
  return (manifest.games || []).some((g) => g.published_local_date === date && ["live", "rolled_back", "delisted"].includes(g.status));
}

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const slugify = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "game";
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const SHA_RE = /^[0-9a-f]{40}$/;

export function makeLog(file) {
  const lines = [];
  const log = (level, msg, extra) => {
    const rec = { t: new Date().toISOString(), level, msg, ...(extra ? { extra } : {}) };
    lines.push(rec);
    console.log(`[${level}] ${msg}` + (extra ? " " + JSON.stringify(extra).slice(0, 300) : ""));
  };
  return {
    lines,
    info: (m, e) => log("info", m, e), warn: (m, e) => log("warn", m, e), error: (m, e) => log("error", m, e),
    save: () => { if (file) writeJson(file, lines); },
  };
}

// 本地演练时（ARCADE_GH_CLI=1）访问 api.github.com 改走 `gh api`：凭据由 gh 自己管，脚本不读取、不转手令牌。工作流里用标准的 GITHUB_TOKEN 环境变量，不走这条路。
function ghCli(url, extraHeaders = {}) {
  const u = new URL(url), args = ["api", "-i", "-X", "GET", u.pathname.replace(/^\//, "") + u.search];
  for (const [k, v] of Object.entries(extraHeaders)) if (/^accept$/i.test(k)) args.push("-H", `${k}: ${v}`);
  return new Promise((ok, bad) => execFile("gh", args, { maxBuffer: 64 * 1024 * 1024, timeout: 60000 }, (err, stdout, stderr) => {
    const out = String(stdout || ""), i = out.search(/\r?\n\r?\n/);
    if (i < 0) return bad(new Error("gh api 没有返回响应：" + String(stderr || err).slice(0, 200)));
    const head = out.slice(0, i).split(/\r?\n/), body = out.slice(i).replace(/^\r?\n\r?\n/, "");
    const status = +(head[0].match(/\s(\d{3})/) || [])[1] || 0, hmap = {};
    for (const l of head.slice(1)) { const j = l.indexOf(":"); if (j > 0) hmap[l.slice(0, j).toLowerCase()] = l.slice(j + 1).trim(); }
    ok({ ok: status >= 200 && status < 300, status, headers: { get: (k) => hmap[k.toLowerCase()] ?? null }, json: async () => JSON.parse(body), text: async () => body });
  }));
}

// 带超时、重试和 UA 的取网页。GITHUB_TOKEN 只发给 api.github.com
export async function http(url, { headers = {}, timeout = 20000, retries = 2, text = false, raw = false } = {}) {
  const h = { "user-agent": UA, accept: "application/json", ...headers };
  if (process.env.GITHUB_TOKEN && new URL(url).hostname === "api.github.com") h.authorization = "Bearer " + process.env.GITHUB_TOKEN;
  let last;
  for (let i = 0; i <= retries; i++) {
    try {
      const viaGh = process.env.ARCADE_GH_CLI === "1" && new URL(url).hostname === "api.github.com";
      const r = viaGh ? await ghCli(url, h) : await fetch(url, { headers: h, signal: AbortSignal.timeout(timeout), redirect: "follow" });
      if (raw) return r;
      if (r.status === 403 || r.status === 429) { const rem = r.headers.get("x-ratelimit-remaining"); if (rem === "0") throw new Error("限流：" + url); }
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} ${url}`), { status: r.status });
      return text ? await r.text() : await r.json();
    } catch (e) { last = e; if (e.status && e.status < 500 && e.status !== 429) break; await new Promise((ok) => setTimeout(ok, 800 * (i + 1))); }
  }
  throw last;
}

// 只抓 robots.txt 允许的公开页面（接口除外）
const robotsCache = {};
export async function robotsAllows(url) {
  const u = new URL(url);
  if (!robotsCache[u.origin]) {
    let txt = "";
    try { txt = await http(u.origin + "/robots.txt", { text: true, retries: 0, timeout: 10000 }); } catch (e) { txt = ""; }
    const rules = []; let applies = false;
    for (const raw of txt.split(/\r?\n/)) {
      const l = raw.split("#")[0].trim(); if (!l) continue;
      const m = l.match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === "user-agent") applies = v === "*" || /ailgns-arcade/i.test(v);
      else if (applies && k === "disallow" && v) rules.push(v);
    }
    robotsCache[u.origin] = rules;
  }
  return !robotsCache[u.origin].some((r) => (u.pathname + u.search).startsWith(r.replace(/\*$/, "")));
}

export function safeRegex(list, flags = "i") { return list.map((s) => new RegExp(s, flags)); }

// 递归列文件（相对路径，不跟随符号链接）
export function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) { out.push({ rel: path.relative(base, p), symlink: true }); continue; }
    if (e.isDirectory()) walk(p, base, out);
    else if (e.isFile()) out.push({ rel: path.relative(base, p).split(path.sep).join("/"), abs: p, size: fs.statSync(p).size });
  }
  return out;
}
// 整个目录树的哈希（文件名 + 内容），用来证明「同一个 commit 构建出来的东西没变」
export function treeHash(dir) {
  const files = walk(dir).filter((f) => !f.symlink).sort((a, b) => (a.rel < b.rel ? -1 : 1));
  const h = crypto.createHash("sha256");
  const list = files.map((f) => { const d = sha256(fs.readFileSync(f.abs)); h.update(f.rel + "\0" + d + "\n"); return { path: f.rel, size: f.size, sha256: d }; });
  return { sha256: h.digest("hex"), files: list, bytes: list.reduce((a, f) => a + f.size, 0) };
}
export function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }
export function fmtBytes(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
