// 上线后体检（.github/workflows/after-deploy.yml 调用）：无头浏览器按手机宽度把主要页面走一遍，
// 抓三样：程序报错（代码写错才会有的那种）、核心页面白屏、本站脚本/样式加载失败。
// 网络慢、接口 5xx、钱包没装这些不算程序错，只记成提醒，不会触发退回。
// 用法：BASE=https://ailgns.dev WANT_CORE=h1234abcd node tools/healthcheck.mjs   退出码 0=通过 3=不通过 其它=体检自己坏了（流程看到「其它」不会退回网站）
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = (process.env.BASE || "").replace(/\/$/, "");
const TAG = process.env.TAG || BASE.replace(/^https?:\/\//, "");
const ROUTES = ["", "otc", "otc/lgns", "names", "oracle", "lend", "member", "rank", "farm", "scan", "inbox", "fast", "mj", "gd", "gxlight", "br",
  "trade", "feedback", "app", "updates", "genesis", "bonus", "aiswap", "lp", "square", "weekly", "cover", "lp2"];
const CORE_ROUTES = ["", "otc", "names", "oracle"]; // 这几页白屏直接算不通过
// 代码写错才会出现的报错
const PROGRAM = /TypeError|ReferenceError|SyntaxError|RangeError|is not defined|is not a function|is not iterable|Cannot read|Cannot set|undefined is not|null is not|Unexpected token|Invalid or unexpected/i;
// 网络、钱包、浏览器环境造成的，不算程序错
const NOISE = /Failed to fetch|Load failed|NetworkError|network error|ERR_|aborted|AbortError|timeout|timed out|ResizeObserver|No EVM wallet|is not valid JSON|JSON Parse|Unexpected end of (JSON|input|script)|Unexpected token '?<|ServiceWorker|service worker|play\(\) (failed|request)|NotAllowedError|user gesture/i;

const errs = [], warns = [], blank = [], badLoad = [];
let route = "(打开首页)";
const note = (m) => { m = String(m || "").slice(0, 300); if (!m) return; (PROGRAM.test(m) && !NOISE.test(m) ? errs : warns).push("#/" + route + " " + m); };

process.on("uncaughtException", (e) => { console.log("体检脚本自己出错：" + (e && e.stack || e)); process.exit(2); });
process.on("unhandledRejection", (e) => { console.log("体检脚本自己出错：" + (e && e.stack || e)); process.exit(2); });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "zh-CN" });
const page = await ctx.newPage();
page.on("pageerror", (e) => note((e && (e.stack || e.message)) || e));
page.on("console", (m) => { if (m.type() === "error" && /Uncaught/.test(m.text())) note(m.text()); });
// 2026-12-02 起 dist/ 下有 404.html：发版那一两分钟里，还没换新的服务器对「只在新版里才有的文件」回 404（不缓存）。
//   这种 404 先记下，走完再复查（见文件末尾）：后来拿得到 = 发版还在传播，只算提醒；一直 404 = 真缺文件，才算加载失败
const miss = new Map();
page.on("response", (r) => {
  const u = r.url();
  if (!u.startsWith(BASE) || !/\.(js|css)(\?|$)/.test(u) || r.status() < 400) return;
  const p = u.slice(BASE.length);
  if (r.status() === 404 && p.startsWith("/dist/")) { const k = p.replace(/[?&]r=\d+/, ""); if (!miss.has(k)) miss.set(k, u); return; }
  badLoad.push(r.status() + " " + p);
});
page.on("requestfailed", (r) => { const u = r.url(); if (u.startsWith(BASE) && /\/dist\/.*\.(js|css)(\?|$)/.test(u)) badLoad.push("失败 " + u.slice(BASE.length)); });

let core = "", opened = true;
try {
  const res = await page.goto(BASE + "/?hc=" + Date.now() + "#/", { waitUntil: "domcontentloaded", timeout: 45000 });
  if (!res || res.status() >= 400) { opened = false; errs.push("首页打不开：HTTP " + (res ? res.status() : "无响应")); }
} catch (e) { opened = false; errs.push("首页打不开：" + String(e.message || e).slice(0, 120)); }

if (opened) {
  await page.waitForTimeout(5000);
  core = await page.evaluate(() => { const s = document.querySelector('script[src*="boot.js"]') || document.querySelector('script[src*="core.js"]'); return s ? (s.src.split("v=")[1] || "") : ""; }).catch(() => ""); /* 2026-11-29 起这一版的版本号在 boot.js 上（core.js 不是每次都变），老版本没有 boot.js 就看 core.js */
  /* 2026-11-29：页面清单在 boot.js 里。boot.js 下不来（或拿到的不是脚本）时，域名、预言家这些页会一直「正在重试」，算体检不通过 */
  const noList = await page.evaluate(() => !!document.querySelector('script[src*="dist/boot.js"]') && !window.AIL_BUNDLES).catch(() => false);
  if (noList) errs.push("dist/boot.js 没加载成功（页面清单 AIL_BUNDLES 不在），点进域名 / 预言家等页面会一直在重试");
  for (const r of ROUTES) {
    route = r;
    try {
      await page.evaluate((h) => { location.hash = "#/" + h; }, r);
      await page.waitForTimeout(r === "" ? 1500 : 3500);
      const len = await page.evaluate(() => { const m = document.querySelector("main") || document.body; return (m.innerText || "").replace(/\s+/g, "").length; });
      if (len < 20) blank.push("#/" + r + "（只有 " + len + " 个字）");
    } catch (e) { warns.push("#/" + r + " 走不动：" + String(e.message || e).slice(0, 120)); }
  }
  route = "(收尾)";
  await page.waitForTimeout(2000);
}
await browser.close();

// 复查走查时回 404 的 dist 文件：立刻、30 秒、60 秒、90 秒各问一次（每次换个查询参数，绕开香港中转的缓存）
if (miss.size) {
  await Promise.all([...miss].map(async ([p, u]) => {
    for (let i = 0; i < 4; i++) {
      if (i) await new Promise((ok) => setTimeout(ok, 30000));
      try {
        const res = await fetch(u + (u.includes("?") ? "&" : "?") + "hc=" + Date.now(), { headers: { "user-agent": "Mozilla/5.0 (iPhone; ailgns-healthcheck)" } });
        if (res.status === 200 && /javascript|css/.test(res.headers.get("content-type") || "")) { warns.push("(复查) " + p + " 走查时回 404（发版还在传播），复查已正常"); return; }
      } catch (e) { /* 网络抖一下：下一轮再问 */ }
    }
    badLoad.push("404 " + p + "（隔 90 秒复查 4 次仍然没有）");
  }));
}

const uniq = (a) => [...new Set(a)];
const E = uniq(errs), W = uniq(warns), L = uniq(badLoad), B = uniq(blank);
const coreBlank = B.filter((b) => CORE_ROUTES.some((c) => b.startsWith("#/" + c + "（")));
const wrongVer = process.env.WANT_CORE && core && core !== process.env.WANT_CORE ? ["页面用的版本是 " + core + "，不是刚上线的 " + process.env.WANT_CORE] : [];
const fail = E.length > 0 || L.length > 0 || coreBlank.length > 0;
const lines = [
  (fail ? "❌ 不通过" : "✅ 通过") + " · " + TAG + " · 版本 " + (core || "?") + " · 走了 " + ROUTES.length + " 页",
  E.length ? "程序报错 " + E.length + " 条：\n- " + E.slice(0, 12).join("\n- ") : "程序报错：0",
  L.length ? "脚本/样式加载失败：\n- " + L.slice(0, 8).join("\n- ") : "脚本/样式加载失败：0",
  coreBlank.length ? "核心页面白屏：" + coreBlank.join("、") : "核心页面白屏：0",
  B.length > coreBlank.length ? "3.5 秒内还没出内容的页面（多半是在加载，不算不通过）：" + B.filter((b) => !coreBlank.includes(b)).join("、") : "",
  wrongVer.length ? "提醒：" + wrongVer[0] : "",
  W.length ? "提醒（不算程序错，" + W.length + " 条）：\n- " + W.slice(0, 8).join("\n- ") : "",
].filter(Boolean);
const text = lines.join("\n");
console.log(text);
// GitHub 的批注：不登录也能从公开接口读到
const enc = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
console.log("::" + (fail ? "error" : "notice") + " title=体检 " + TAG + "::" + enc(text.slice(0, 3500)));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### 体检 " + TAG + "\n\n```\n" + text + "\n```\n");
if (process.env.HC_OUT) fs.writeFileSync(process.env.HC_OUT, JSON.stringify({ fail, core, text: text.slice(0, 900) }));
process.exit(fail ? 3 : 0);
