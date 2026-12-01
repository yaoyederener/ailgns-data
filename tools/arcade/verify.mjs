// 自动验收：把待上线产物放进「和线上一样的隔离环境」（独立源 + 同样的响应头 + 同样的受限 iframe），
// 用真实浏览器按桌面和手机各跑一遍：能加载、无报错、无越权请求、触控能开始 / 操作 / 重开。
// 出站网络全部拦截并记录；游戏试图访问任何外部地址、弹窗、跳转顶层都算不合格。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { serve } from "./devserver.mjs";
import { gamesHeaders, IFRAME_ATTRS, gamePathOf } from "./site.mjs";
import { walk, rmrf } from "./lib.mjs";

const START_RE = /start|play|begin|go\b|tap|new game|开始|开玩|点击|玩|出发|进入/i;
const RESTART_RE = /restart|retry|again|new game|reset|replay|play again|try again|重新|再来|重玩|重开|重试|再玩/i;
const IGNORE_CONSOLE = /favicon|Failed to load resource: the server responded with a status of 404.*favicon|DevTools|Download the React DevTools|AudioContext was not allowed|autoplay|The AudioContext|play\(\) (failed|request)/i;
const VIOLATION_CONSOLE = /Refused to (connect|load|frame|execute|evaluate|apply|send|navigate|create a worker)|violates the following Content Security Policy|Blocked a frame|Ignored call to '(alert|confirm|prompt)|is not allowed to|Unsafe attempt to initiate navigation|sandboxed/i;


// 验收专用探针：记录页面注册了哪些「点按 / 触控 / 指针」处理函数，以及我们的手势有没有真的触发它们。
// 只靠截图变化不可靠（有动画 / 自动打字的页面本来就在变），所以要求：必须有指针类处理函数、并且被触发过。
const PROBE = `(() => { const W = window; if (W.__axp) return; W.__axp = { reg: {}, hit: {} };
  // 钱包探针：游戏代码只要碰到钱包对象（哪怕是动态拼出来的名字）就记下来
  W.__axp.wallet = []; for (const n of ["ethereum", "web3", "solana", "tronWeb", "tronLink", "okxwallet", "BinanceChain", "phantom", "coinbaseWalletExtension"]) { try { Object.defineProperty(W, n, { configurable: true, get() { W.__axp.wallet.push(n); return undefined; }, set() {} }); } catch (e) {} }
  const T = /^(touchstart|touchend|touchmove|pointerdown|pointerup|mousedown|mouseup|click|dblclick)$/, orig = EventTarget.prototype.addEventListener, map = new WeakMap();
  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    try { if (T.test(type) && typeof fn === "function") { W.__axp.reg[type] = (W.__axp.reg[type] || 0) + 1; let w = map.get(fn); if (!w) { w = function () { W.__axp.hit[type] = (W.__axp.hit[type] || 0) + 1; return fn.apply(this, arguments); }; map.set(fn, w); } return orig.call(this, type, w, opts); } } catch (e) {}
    return orig.apply(this, arguments); };
  const rm = EventTarget.prototype.removeEventListener; EventTarget.prototype.removeEventListener = function (type, fn, opts) { try { const w = map.get(fn); if (w) return rm.call(this, type, w, opts); } catch (e) {} return rm.apply(this, arguments); };
})();`;
async function probeState(frame) {
  return frame.evaluate(() => {
    const p = window.__axp || { reg: {}, hit: {} }, sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    const inline = document.querySelectorAll("[onclick],[ontouchstart],[ontouchend],[onpointerdown],[onmousedown],[onmouseup]").length + (window.onclick || window.ontouchstart || window.onpointerdown || window.onmousedown || document.onclick || document.ontouchstart || document.onpointerdown || document.onmousedown ? 1 : 0);
    const native = [...document.querySelectorAll("button,a[href],input,select,summary,[role=button]")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4; }).length;
    return { registered: sum(p.reg), hits: sum(p.hit), inline, native, types: Object.keys(p.reg), wallet: [...new Set(p.wallet || [])] };
  }).catch(() => null);
}

function harnessHtml(src, w, h) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:#111}iframe{border:0;width:100vw;height:100vh;display:block}</style><iframe id="g" ${IFRAME_ATTRS} src="${src}"></iframe>`;
}

// 两张截图的像素差异比例（在浏览器里用 canvas 比，不依赖图片库）
async function diffRatio(scratch, a, b) {
  if (!a || !b) return 0;
  return scratch.evaluate(async ([x, y]) => {
    const load = async (b64) => { const bl = await (await fetch("data:image/png;base64," + b64)).blob(); return createImageBitmap(bl); };
    const [A, B] = await Promise.all([load(x), load(y)]);
    const w = Math.min(A.width, B.width, 400), h = Math.min(A.height, B.height, 800);
    const c = new OffscreenCanvas(w, h), g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(A, 0, 0, w, h); const da = g.getImageData(0, 0, w, h).data;
    g.clearRect(0, 0, w, h); g.drawImage(B, 0, 0, w, h); const db = g.getImageData(0, 0, w, h).data;
    let n = 0; for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 60) n++;
    return n / (w * h);
  }, [a.toString("base64"), b.toString("base64")]);
}

async function candidatesIn(frame) {
  return frame.evaluate((RE) => {
    const re = new RegExp(RE.s, "i"), rs = new RegExp(RE.r, "i");
    const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && s.visibility !== "hidden" && s.display !== "none" && +s.opacity > 0.05; };
    const out = [];
    for (const e of document.querySelectorAll("button, a, [role=button], input[type=button], input[type=submit], [onclick], .btn, .button, [class*=start], [class*=play], [id*=start], [id*=play], [id*=restart], [class*=restart], [class*=retry]")) {
      if (!vis(e)) continue;
      const r = e.getBoundingClientRect(), t = ((e.innerText || e.value || e.getAttribute("aria-label") || e.title || e.id || e.className || "") + "").trim().slice(0, 40);
      out.push({ t, x: r.left + r.width / 2, y: r.top + r.height / 2, start: re.test(t + " " + e.id + " " + e.className), restart: rs.test(t + " " + e.id + " " + e.className) });
    }
    const cv = [...document.querySelectorAll("canvas")].filter(vis).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const cr = cv && cv.getBoundingClientRect();
    return { buttons: out.slice(0, 30), canvas: cr ? { x: cr.left, y: cr.top, w: cr.width, h: cr.height } : null, textLen: (document.body.innerText || "").replace(/\s+/g, "").length, nodes: document.querySelectorAll("*").length, title: document.title };
  }, { s: START_RE.source, r: RESTART_RE.source });
}

async function swipe(cdp, x1, y1, x2, y2) {
  const pt = (x, y) => [{ x, y, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(x1, y1) });
  for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(x1 + ((x2 - x1) * i) / 6, y1 + ((y2 - y1) * i) / 6) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function runProfile({ browser, name, A, B, entryUrl, outDir, mobile }) {
  const ctx = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "zh-CN", userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36" }
    : { viewport: { width: 1280, height: 800 }, locale: "zh-CN" });
  const errors = [], violations = [], steps = [], r = { name, loaded: false, errors, violations, steps };
  await ctx.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin === A || u.origin === B || u.protocol === "data:" || u.protocol === "blob:") return route.continue();
    violations.push("外部请求被拦截：" + route.request().method() + " " + u.href.slice(0, 160));
    return route.abort("blockedbyclient");
  });
  await ctx.addInitScript(PROBE);
  const page = await ctx.newPage();
  const scratch = await ctx.newPage(); await scratch.goto("about:blank");
  page.on("pageerror", (e) => errors.push("页面报错：" + String(e.message || e).slice(0, 200)));
  page.on("console", (m) => { if (m.type() !== "error") return; const t = m.text(); if (IGNORE_CONSOLE.test(t)) return; (VIOLATION_CONSOLE.test(t) ? violations : errors).push("控制台：" + t.slice(0, 220)); });
  page.on("dialog", async (d) => { violations.push("弹出了系统对话框：" + d.type()); await d.dismiss().catch(() => {}); });
  page.on("popup", async (p) => { violations.push("试图打开新窗口：" + p.url().slice(0, 120)); await p.close().catch(() => {}); });
  page.on("framenavigated", (f) => { if (f === page.mainFrame() && !f.url().startsWith(B)) violations.push("顶层页面被跳走：" + f.url().slice(0, 120)); });
  page.on("requestfailed", (q) => { const u = q.url(); if (u.startsWith(A) && !/favicon/.test(u) && !/blockedbyclient/.test(q.failure()?.errorText || "")) errors.push("资源加载失败：" + u.replace(A, "").slice(0, 120)); });
  page.on("response", (q) => { const u = q.url(); if (u.startsWith(A) && q.status() >= 400 && !/favicon/.test(u)) errors.push(`HTTP ${q.status()}：${u.replace(A, "").slice(0, 120)}`); });

  let cdp = null;
  if (mobile) {
    cdp = await ctx.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }
  const t0 = Date.now();
  try { await page.goto(B + "/harness.html", { waitUntil: "load", timeout: 45000 }); } catch (e) { errors.push("打不开：" + e.message.slice(0, 120)); }
  const getFrame = () => page.frames().find((f) => f.url().startsWith(A));
  let frame = getFrame();
  for (let i = 0; i < 40 && !frame; i++) { await page.waitForTimeout(250); frame = getFrame(); }
  if (!frame) { errors.push("游戏框架没有加载出来"); await ctx.close(); return r; }
  // 等页面有内容（画布 / 文字 / 节点），最长 15 秒；这段时间就是「启动时间」
  let info = null;
  for (let i = 0; i < 60; i++) { info = await candidatesIn(frame).catch(() => null); if (info && (info.canvas || info.textLen > 3 || info.buttons.length)) break; await page.waitForTimeout(250); }
  r.startup_ms = Date.now() - t0;
  // 手机适配：页面不能比屏幕宽（没写 viewport / 桌面布局会整页横向溢出，手指没法玩）
  r.fit = await frame.evaluate(() => { const d = document.documentElement; return { scrollWidth: d.scrollWidth, innerWidth: innerWidth, viewportMeta: !!document.querySelector('meta[name=viewport]') }; }).catch(() => null);
  r.loaded = !!(info && (info.canvas || info.textLen > 3 || info.buttons.length));
  r.title = info?.title || "";
  fs.mkdirSync(outDir, { recursive: true });
  const shot = async () => page.screenshot({ type: "png" }).catch(() => null);
  const s0 = await shot(); if (s0) fs.writeFileSync(path.join(outDir, `${name}-1-loaded.png`), s0);
  if (!r.loaded) { errors.push("加载后页面是空白的"); await ctx.close(); return r; }
  await page.waitForTimeout(800);
  const i1 = await shot(), i2 = await (async () => { await page.waitForTimeout(500); return shot(); })();
  const noise = await diffRatio(scratch, i1, i2), thr = Math.max(0.004, noise * 2.5);
  r.idle_noise = +noise.toFixed(4);
  const textOf = () => frame.evaluate(() => (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 3000)).catch(() => "");
  let prevShot = i2, prevText = await textOf(), changes = 0;
  const act = async (label, fn) => {
    try { await fn(); } catch (e) { steps.push({ step: label, error: String(e.message).slice(0, 100) }); return false; }
    await page.waitForTimeout(450);
    const s = await shot(), tx = await textOf(), d = await diffRatio(scratch, prevShot, s), changed = d > thr || tx !== prevText;
    steps.push({ step: label, diff: +d.toFixed(4), text_changed: tx !== prevText, changed });
    if (changed) changes++;
    prevShot = s; prevText = tx; return changed;
  };
  const tap = async (x, y) => (mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  // ① 开始：先点像「开始」的按钮，没有就点画布中心 / 页面中心
  let started = false;
  info = (await candidatesIn(frame).catch(() => null)) || info;
  const startBtn = info.buttons.find((b) => b.start && !b.restart) || (info.buttons.length === 1 ? info.buttons[0] : null);
  if (startBtn) started = await act("点「" + startBtn.t + "」开始", () => tap(startBtn.x, startBtn.y));
  if (!started) {
    const c = info.canvas ? { x: info.canvas.x + info.canvas.w / 2, y: info.canvas.y + info.canvas.h / 2 } : { x: (mobile ? 195 : 640), y: (mobile ? 420 : 400) };
    started = await act("点屏幕中央开始", () => tap(c.x, c.y));
  }
  if (!started && !mobile) started = await act("按空格开始", () => page.keyboard.press("Space"));
  r.start_tapped = started;
  // ② 关键操作：四个方向滑动 + 网格点按（触控），桌面再加方向键
  const W = mobile ? 390 : 1280, H = mobile ? 844 : 800, cx = W / 2, cy = H / 2;
  if (mobile) {
    for (const [lab, a, b, c2, d2] of [["向右滑", cx - 90, cy, cx + 90, cy], ["向下滑", cx, cy - 90, cx, cy + 90], ["向左滑", cx + 90, cy, cx - 90, cy], ["向上滑", cx, cy + 90, cx, cy - 90]]) await act(lab, () => swipe(cdp, a, b, c2, d2));
    for (const [gx, gy] of [[0.5, 0.5], [0.3, 0.4], [0.7, 0.4], [0.5, 0.7], [0.25, 0.75], [0.75, 0.75]]) await act(`点按 ${Math.round(gx * 100)}%,${Math.round(gy * 100)}%`, () => tap(W * gx, H * gy));
  } else {
    for (const k of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Space"]) await act("按 " + k, () => page.keyboard.press(k));
    for (const [gx, gy] of [[0.5, 0.5], [0.3, 0.4], [0.7, 0.6]]) await act(`点击 ${gx * 100}%,${gy * 100}%`, () => tap(W * gx, H * gy));
  }
  r.responsive_steps = changes;
  r.pointer = await probeState(frame);
  const pd = await probeState(page.mainFrame()); if (pd?.wallet?.length) r.pointer = { ...r.pointer, wallet: [...new Set([...(r.pointer?.wallet || []), ...pd.wallet])] };
  const s1 = await shot(); if (s1) fs.writeFileSync(path.join(outDir, `${name}-2-playing.png`), s1);
  // ③ 重开：有「重来」按钮就点；没有就整页重新载入，确认还能再开始
  info = (await candidatesIn(frame).catch(() => null)) || info;
  const rb = info.buttons.find((b) => b.restart);
  if (rb) { const ok = await act("点「" + rb.t + "」重开", () => tap(rb.x, rb.y)); r.restart = { via: "button", label: rb.t, ok: true, changed: ok }; }
  else {
    const errBefore = errors.length;
    await page.reload({ waitUntil: "load" }).catch((e) => errors.push("重新载入失败：" + e.message.slice(0, 100)));
    frame = getFrame(); for (let i = 0; i < 40 && !frame; i++) { await page.waitForTimeout(250); frame = getFrame(); }
    let again = null; for (let i = 0; i < 40; i++) { again = frame ? await candidatesIn(frame).catch(() => null) : null; if (again && (again.canvas || again.textLen > 3 || again.buttons.length)) break; await page.waitForTimeout(250); }
    r.restart = { via: "reload", ok: !!(again && (again.canvas || again.textLen > 3 || again.buttons.length)) && errors.length === errBefore };
    if (r.restart.ok) { const b2 = again.buttons.find((b) => b.start); if (b2) { prevShot = await shot(); prevText = await textOf(); r.restart.restarted_play = await act("重新载入后再次开始", () => tap(b2.x, b2.y)); } }
  }
  const s2 = await shot(); if (s2) fs.writeFileSync(path.join(outDir, `${name}-3-after-restart.png`), s2);
  await ctx.close();
  return r;
}

export async function verifyArtifact({ artifactDir, slug, sha, config, outDir, frameAncestorsExtra = [] }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "arcade-verify-"));
  const gamesRoot = path.join(tmp, "games"), harnessRoot = path.join(tmp, "harness");
  const rel = gamePathOf(slug, sha);
  fs.mkdirSync(path.join(gamesRoot, rel), { recursive: true }); fs.mkdirSync(harnessRoot, { recursive: true });
  for (const f of walk(artifactDir)) { if (f.symlink) continue; const d = path.join(gamesRoot, rel, f.rel); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(f.abs, d); }
  const total = walk(artifactDir).reduce((a, f) => a + (f.size || 0), 0);
  // 两个互相独立的源：游戏在 127.0.0.1:端口，宿主页在 localhost:端口
  const B0 = await serve(harnessRoot, { host: "localhost" });
  fs.writeFileSync(path.join(gamesRoot, "_headers"), gamesHeaders([B0.origin, ...frameAncestorsExtra]));
  const A0 = await serve(gamesRoot, { host: "127.0.0.1" });
  fs.writeFileSync(path.join(harnessRoot, "harness.html"), harnessHtml(`${A0.origin}/${rel}index.html`));
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const report = { passed: false, reasons: [], bytes: total, entry: `${A0.origin}/${rel}index.html` };
  try {
    // 响应头自检：游戏源上拿到的 CSP 必须真的在
    const h = await fetch(report.entry).then((r) => r.headers);
    report.headers_ok = /default-src 'none'/.test(h.get("content-security-policy") || "") && /frame-ancestors/.test(h.get("content-security-policy") || "");
    if (!report.headers_ok) report.reasons.push("隔离响应头没有生效");
    report.desktop = await runProfile({ browser, name: "desktop", A: A0.origin, B: B0.origin, entryUrl: report.entry, outDir, mobile: false });
    report.mobile = await runProfile({ browser, name: "mobile", A: A0.origin, B: B0.origin, entryUrl: report.entry, outDir, mobile: true });
  } finally { await browser.close(); await A0.close(); await B0.close(); rmrf(tmp); }
  for (const p of [report.desktop, report.mobile]) {
    const lab = p.name === "mobile" ? "手机" : "桌面";
    if (!p.loaded) report.reasons.push(`${lab}：没能加载出内容`);
    for (const v of [...new Set(p.violations)]) report.reasons.push(`${lab}：越权行为 · ${v}`);
    for (const e of [...new Set(p.errors)].slice(0, 4)) report.reasons.push(`${lab}：${e}`);
  }
  const m = report.mobile;
  for (const p of [report.desktop, report.mobile]) if (p.pointer?.wallet?.length) report.reasons.push(`${p.name === "mobile" ? "手机" : "桌面"}：越权行为 · 游戏代码访问了钱包对象（${p.pointer.wallet.join("、")}）`);
  const pt = m.pointer;
  if (m.loaded && pt && pt.registered + pt.inline + pt.native === 0) report.reasons.push("手机：页面没有任何点按 / 触控 / 指针处理（可能只支持键盘），手机上无法操作");
  else if (m.loaded && pt && pt.registered + pt.inline > 0 && pt.hits === 0 && pt.native === 0) report.reasons.push("手机：触控手势没有触发游戏里任何点按 / 触控处理函数");
  else if (m.loaded && !m.start_tapped && !(m.responsive_steps > 0)) report.reasons.push("手机：触控点按 / 滑动都没有让画面发生变化（不能开始或没有响应）");
  else if (m.loaded && !(m.responsive_steps > 0)) report.reasons.push("手机：开始后触控操作没有任何响应");
  if (m.loaded && m.restart && !m.restart.ok) report.reasons.push("手机：重开 / 重新载入后没能恢复");
  if (m.loaded && m.fit && m.fit.scrollWidth > m.fit.innerWidth * 1.06) report.reasons.push(`手机：页面比屏幕宽（内容宽 ${m.fit.scrollWidth}px > 屏幕 ${m.fit.innerWidth}px${m.fit.viewportMeta ? "" : "，且没有 viewport 声明"}），没做手机适配`);
  if (m.startup_ms > config.limits.max_startup_ms_mobile) report.reasons.push(`手机：启动太慢（${m.startup_ms} ms，模拟 1.6 Mbps + 4 倍降速 CPU，上限 ${config.limits.max_startup_ms_mobile} ms）`);
  report.passed = report.reasons.length === 0;
  return report;
}
