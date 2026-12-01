// 每日开源小游戏 · 通用小工具（零依赖）
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 某个时刻在指定时区的日期（YYYY-MM-DD）和钟点（HH:MM）。温哥华夏令时 / 冬令时由 Intl 自己处理 */
export function zoned(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
export const hhmm = (s) => { const m = /^(\d{2}):(\d{2})$/.exec(s); if (!m) throw new Error("时间格式要 HH:MM：" + s); return Number(m[1]) * 60 + Number(m[2]); };

/** 来自第三方的文字一律当「数据」：去控制字符、折叠空白、限长。渲染时另外再转义 */
export function cleanText(s, max = 300) {
  return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}
export const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "game";

export function walk(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) { out.push({ rel: path.relative(base, p), symlink: true, size: 0, abs: p }); continue; }
    if (e.isDirectory()) out.push(...walk(p, base));
    else out.push({ rel: path.relative(base, p).split(path.sep).join("/"), size: fs.statSync(p).size, abs: p });
  }
  return out.sort((a, b) => (a.rel < b.rel ? -1 : 1));
}
/** 整个目录的指纹：按路径排序，把「路径 + 内容哈希」再哈希一遍。同一份内容永远得到同一个值（可复现） */
export function dirHash(dir) {
  const h = crypto.createHash("sha256");
  for (const f of walk(dir)) h.update(f.rel + "\0" + sha256(fs.readFileSync(f.abs)) + "\n");
  return h.digest("hex");
}
export function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }
export function mkdirp(p) { fs.mkdirSync(p, { recursive: true }); }
export function copyDir(src, dst) { mkdirp(dst); fs.cpSync(src, dst, { recursive: true, dereference: false }); }
export function readJson(p, dflt) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { if (dflt !== undefined) return dflt; throw e; } }
export function writeJson(p, o) { mkdirp(path.dirname(p)); fs.writeFileSync(p, JSON.stringify(o, null, 2) + "\n"); }

/** 运行日志：同时打印、同时留一份结构化记录，运行结束写成 json / md */
export class RunLog {
  constructor(meta = {}) { this.meta = meta; this.events = []; this.t0 = Date.now(); }
  add(level, step, msg, data) {
    const e = { t: new Date().toISOString(), level, step, msg, ...(data !== undefined ? { data } : {}) };
    this.events.push(e);
    console.log(`[${level}] ${step}: ${msg}` + (data !== undefined && level !== "debug" ? " " + JSON.stringify(data).slice(0, 400) : ""));
    return e;
  }
  info(s, m, d) { return this.add("info", s, m, d); }
  warn(s, m, d) { return this.add("warn", s, m, d); }
  error(s, m, d) { return this.add("error", s, m, d); }
  json() { return { ...this.meta, durationMs: Date.now() - this.t0, events: this.events }; }
}

let lastReq = 0;
/** 带自我介绍的 GET；礼貌限速；网络或 5xx 重试 */
export async function httpGet(url, { ua, headers = {}, retries = 2, minGapMs = 0, json = false, text = true } = {}) {
  for (let i = 0; i <= retries; i++) {
    const wait = lastReq + minGapMs - Date.now(); if (wait > 0) await sleep(wait); lastReq = Date.now();
    try {
      const r = await fetch(url, { headers: { "user-agent": ua || "ailgns-arcade-bot/1.0", accept: json ? "application/vnd.github+json, application/json" : "text/html,*/*", ...headers }, redirect: "follow", signal: AbortSignal.timeout(25000) });
      if (r.status >= 500 && i < retries) { await sleep(1500 * (i + 1)); continue; }
      const body = json ? await r.json().catch(() => null) : text ? await r.text() : Buffer.from(await r.arrayBuffer());
      return { status: r.status, headers: r.headers, body, url: r.url };
    } catch (e) { if (i === retries) return { status: 0, error: String(e.message || e), body: null }; await sleep(1500 * (i + 1)); }
  }
}
/** robots.txt：只实现 User-agent: * 的 Disallow 前缀匹配，够用即可；读不到就当「不允许」（保守） */
export async function robotsAllows(origin, pathname, opts) {
  const r = await httpGet(origin + "/robots.txt", opts);
  if (r.status !== 200 || typeof r.body !== "string") return false;
  return robotsAllowsText(r.body, pathname);
}
export function robotsAllowsText(txt, pathname) {
  let applies = false, disallow = [], allow = [];
  for (const raw of txt.split(/\r?\n/)) {
    const l = raw.replace(/#.*/, "").trim(); if (!l) continue;
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(l); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") applies = v === "*";
    else if (applies && k === "disallow" && v) disallow.push(v);
    else if (applies && k === "allow" && v) allow.push(v);
  }
  const longest = (arr) => arr.filter((p) => pathname.startsWith(p)).sort((a, b) => b.length - a.length)[0];
  const d = longest(disallow), a = longest(allow);
  return !d || (a && a.length >= d.length);
}
