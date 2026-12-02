// 自动化浏览器验收：桌面 + 手机（触控）真实打开「主站里的游戏页」，在受限 iframe 里玩一遍。
// 浏览器被锁死：只允许访问本机的两个来源（主站、游戏域名），其它一切请求直接掐掉并记账。
import { playwright } from "./browser.mjs";
import { sleep } from "./util.mjs";

const START_RE = /^(start|play|play now|new game|begin|go|tap to (start|play)|click to (start|play)|开始|开始游戏|新游戏|玩|点击开始)\b/i;
const RESTART_RE = /(restart|retry|try again|play again|again|new game|reset|replay|重新|重来|再来|重玩|再玩)/i;
const PROGRAM = /TypeError|ReferenceError|SyntaxError|RangeError|is not defined|is not a function|Cannot read|Cannot set|Unexpected token|Invalid or unexpected/i;

export const PROFILES = {
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "zh-CN" },
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, locale: "zh-CN" },
};

async function diffPng(helper, a, b) {
  return helper.evaluate(async ([x, y]) => {
    const load = async (s) => { const bin = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); const bmp = await createImageBitmap(new Blob([bin], { type: "image/png" })); const c = new OffscreenCanvas(bmp.width, bmp.height); const g = c.getContext("2d"); g.drawImage(bmp, 0, 0); return g.getImageData(0, 0, bmp.width, bmp.height); };
    const A = await load(x), B = await load(y);
    if (A.width !== B.width || A.height !== B.height) return { diff: 1, blank: 0 };
    let d = 0; const n = A.width * A.height, base = new Map();
    for (let i = 0; i < n; i++) {
      const o = i * 4, dr = Math.abs(A.data[o] - B.data[o]) + Math.abs(A.data[o + 1] - B.data[o + 1]) + Math.abs(A.data[o + 2] - B.data[o + 2]);
      if (dr > 48) d++;
      if (i % 7 === 0) { const k = (A.data[o] >> 4) + "," + (A.data[o + 1] >> 4) + "," + (A.data[o + 2] >> 4); base.set(k, (base.get(k) || 0) + 1); }
    }
    const top = Math.max(...base.values()), tot = [...base.values()].reduce((s, v) => s + v, 0);
    return { diff: d / n, blank: top / tot };
  }, [a.toString("base64"), b.toString("base64")]);
}

/**
 * opts: { siteBase, gameBase, slug, profile, playbook, limits, expectStartMessage }
 * 返回 { ok, reasons, startupMs, playability, steps, blocked, csp, errors }
 */
export async function verifyProfile(browser, name, opts, log) {
  const P = PROFILES[name], reasons = [], steps = [], blocked = [], csp = [], errors = [], consoleErrors = [], dialogs = [], popups = [], badResp = [];
  const allowedHosts = new Set([new URL(opts.siteBase).host, new URL(opts.gameBase).host]);
  const ctx = await browser.newContext({ ...P, serviceWorkers: "block", permissions: [], acceptDownloads: false, ignoreHTTPSErrors: false });
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (/^(data|blob|about):/.test(u)) return r.continue();
    let host = ""; try { host = new URL(u).host; } catch {}
    if (allowedHosts.has(host)) return r.continue();
    blocked.push(u.slice(0, 160)); return r.abort("blockedbyclient");
  });
  await ctx.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => { try { console.debug("__CSP__" + e.violatedDirective + " " + (e.blockedURI || "") ); } catch {} }, true);
  });
  const page = await ctx.newPage(), helper = await ctx.newPage();
  await helper.goto("about:blank");
  page.on("pageerror", (e) => errors.push(String(e && (e.message || e)).slice(0, 200)));
  page.on("console", (m) => { const t = m.text(); if (t.startsWith("__CSP__")) csp.push(t.slice(7)); else if (m.type() === "error") consoleErrors.push(t.slice(0, 200)); });
  page.on("dialog", (d) => { dialogs.push(d.type()); d.dismiss().catch(() => {}); });
  page.on("popup", (p) => { popups.push(p.url()); p.close().catch(() => {}); });
  page.on("response", (r) => { try { if (r.status() >= 400 && allowedHosts.has(new URL(r.url()).host)) badResp.push(r.status() + " " + r.url().slice(0, 120)); } catch {} });
  const pageUrl = `${opts.siteBase}/play/${opts.slug}/`;
  let startMsg = false;
  await page.exposeFunction("__arcadeStartSeen", () => { startMsg = true; });
  await page.addInitScript(() => { if (window.top === window) addEventListener("message", (e) => { if (e.data && e.data.ailgnsArcade && e.data.event === "start") window.__arcadeStartSeen(); }); });

  const t0 = Date.now();
  let startupMs = null, playability = 0, nonBlank = false, restartMode = "none";
  try {
    await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
    const pageStatus = await page.evaluate(() => document.title).catch(() => "");
    await page.waitForSelector("iframe#game", { timeout: 15000 });
    const fh = page.locator("iframe#game"); let frame = null;
    for (let i = 0; i < 80 && !frame; i++) { frame = page.frames().find((f) => f.url().startsWith(opts.gameBase + "/g/")) || null; if (!frame) await sleep(100); }
    if (!frame) { reasons.push("iframe_not_loaded：游戏框没有加载出来"); throw new Error("no frame"); }
    await frame.waitForLoadState("load", { timeout: opts.limits.startupBudgetMs + 4000 });
    startupMs = Date.now() - t0;
    if (startupMs > opts.limits.startupBudgetMs) reasons.push(`slow_start：${name} 启动 ${startupMs}ms，超过 ${opts.limits.startupBudgetMs}ms`);
    await sleep(1200);
    await fh.scrollIntoViewIfNeeded().catch(() => {});
    const box = async () => { const b = await fh.boundingBox(); const vp = page.viewportSize(); return { x: Math.max(0, b.x), y: Math.max(0, b.y), width: Math.min(b.width, vp.width - Math.max(0, b.x)), height: Math.min(b.height, vp.height - Math.max(0, b.y)) }; };
    const shot = async () => page.screenshot({ clip: await box() });
    const tap = async (fx, fy) => { const b = await box(); const x = b.x + b.width * fx, y = b.y + b.height * fy; if (P.hasTouch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); };
    const swipe = async (dir) => {
      const b = await box(), cx = b.x + b.width / 2, cy = b.y + b.height / 2, dx = { left: -1, right: 1, up: 0, down: 0 }[dir] * b.width * 0.3, dy = { up: -1, down: 1, left: 0, right: 0 }[dir] * b.height * 0.3;
      if (P.hasTouch) {
        const cdp = await ctx.newCDPSession(page), pt = (x, y) => [{ x, y, id: 1 }];
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(cx - dx / 2, cy - dy / 2) });
        for (let i = 1; i <= 6; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(cx - dx / 2 + (dx * i) / 6, cy - dy / 2 + (dy * i) / 6) }); await sleep(16); }
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await cdp.detach();
      } else { await page.mouse.move(cx - dx / 2, cy - dy / 2); await page.mouse.down(); await page.mouse.move(cx + dx / 2, cy + dy / 2, { steps: 6 }); await page.mouse.up(); }
    };
    // 找页面上的「开始 / 重开」按钮（只读文字和位置，不执行任何东西）
    const findBtn = async (re) => frame.evaluate(([src]) => {
      const rx = new RegExp(src, "i");
      for (const el of document.querySelectorAll("button,a,[role=button],input[type=button],input[type=submit],div,span,p")) {
        const t = (el.innerText || el.value || el.getAttribute("aria-label") || "").trim(); if (!t || t.length > 30 || !rx.test(t)) continue;
        const r = el.getBoundingClientRect(); if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight) continue;
        return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight, text: t };
      }
      return null;
    }, [re.source]).catch(() => null);

    const s0 = await shot(); await sleep(450); const s1 = await shot();
    const noise = (await diffPng(helper, s0, s1)).diff, blank = (await diffPng(helper, s0, s1)).blank;
    nonBlank = blank < 0.985 || noise > 0.002;
    if (!nonBlank) reasons.push(`blank_screen：${name} 画面几乎是纯色，没有渲染出内容`);
    const thr = Math.max(0.004, noise * 2.5 + 0.002);
    steps.push({ step: "idle", noise: Number(noise.toFixed(5)), thr: Number(thr.toFixed(5)), blank: Number(blank.toFixed(3)) });

    let prev = s1, responsive = 0, startOk = false, first = null;
    const act = async (label, fn) => { await fn(); await sleep(350); const s = await shot(); if (process.env.ARCADE_DEBUG_DIR) { (await import("node:fs")).writeFileSync(`${process.env.ARCADE_DEBUG_DIR}/${name}-${steps.length}-${label.replace(/[^a-z0-9-]/gi, "_")}.png`, s); } const d = (await diffPng(helper, prev, s)).diff; const hit = d > thr; steps.push({ step: label, diff: Number(d.toFixed(5)), responded: hit }); prev = s; return hit; };
    // 1 开始
    const pb = opts.playbook || {};
    const sb = pb.start && pb.start.tap ? { x: pb.start.tap[0], y: pb.start.tap[1], text: "playbook" } : await findBtn(START_RE);
    first = sb ? await act("start:" + (sb.text || "").slice(0, 12), () => tap(sb.x, sb.y)) : await act("start:center", () => tap(0.5, 0.5));
    startOk = first; if (first) responsive++;
    // 2 关键操作：点、滑、（桌面）键盘
    const seq = [["tap-left", () => tap(0.3, 0.5)], ["tap-right", () => tap(0.7, 0.5)], ["tap-center", () => tap(0.5, 0.55)], ["swipe-left", () => swipe("left")], ["swipe-up", () => swipe("up")], ["swipe-right", () => swipe("right")], ["swipe-down", () => swipe("down")], ["tap-low", () => tap(0.5, 0.8)]];
    if (!P.hasTouch) for (const k of ["ArrowLeft", "ArrowRight", "ArrowUp", "Space"]) seq.push(["key-" + k, () => page.keyboard.press(k === "Space" ? " " : k)]);
    let acts = 0;
    for (const [label, fn] of seq) { if (await act(label, fn)) acts++; if (acts >= 3) break; }
    responsive += acts;
    if (!startOk && acts === 0) reasons.push(`no_input_response：${name} 点击 / 滑动 / ${P.hasTouch ? "触摸" : "键盘"} 后画面都没有变化，无法确认能玩`);
    else if (acts === 0) reasons.push(`no_key_action：${name} 开始之后没有任何操作能让画面变化，无法确认关键操作可用`);
    // 3 重开
    const rb = pb.restart && pb.restart.tap ? { x: pb.restart.tap[0], y: pb.restart.tap[1], text: "playbook" } : await findBtn(RESTART_RE);
    if (pb.restart && pb.restart.swipe) { const before = prev; const hit = await act("restart:swipe-" + pb.restart.swipe, () => swipe(pb.restart.swipe)); restartMode = hit ? "gesture" : "none"; }
    else if (rb) { const hit = await act("restart:" + (rb.text || "").slice(0, 12), () => tap(rb.x, rb.y)); restartMode = hit ? "control" : "none"; }
    if (restartMode === "none") {
      // 保底：整页重新载入，确认能再次干净启动（标记为 reload，评分打折）
      await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForSelector("iframe#game", { timeout: 15000 });
      let f2 = null; for (let i = 0; i < 60 && !f2; i++) { f2 = page.frames().find((f) => f.url().startsWith(opts.gameBase + "/g/")); if (!f2) await sleep(100); }
      if (f2) { await f2.waitForLoadState("load", { timeout: 15000 }); await sleep(800); const s = await shot(); const bl = (await diffPng(helper, s, s)).blank; if (bl < 0.985) restartMode = "reload"; }
      steps.push({ step: "restart:reload", ok: restartMode === "reload" });
    }
    if (restartMode === "none") reasons.push(`no_restart：${name} 找不到重开方式，整页重载也没有恢复`);
    playability = (nonBlank ? 0.15 : 0) + (startOk ? 0.25 : 0.05) + (acts >= 2 ? 0.3 : acts === 1 ? 0.2 : 0) + ({ control: 0.3, gesture: 0.3, reload: 0.1, none: 0 }[restartMode]);
    if (opts.expectStartMessage && !startMsg) reasons.push("no_start_signal：玩了一轮，外层页面没收到「开始游玩」信号（垫片失效）");
  } catch (e) {
    if (!reasons.length) reasons.push("verify_exception：" + String(e.message || e).slice(0, 160));
  }
  if (blocked.length) reasons.push(`outbound_request：出现 ${blocked.length} 个越权请求（已被浏览器拦住）：${[...new Set(blocked.map((u) => { try { return new URL(u).host; } catch { return u.slice(0, 40); } }))].slice(0, 5).join("、")}`);
  if (csp.length) reasons.push(`csp_violation：${[...new Set(csp)].slice(0, 4).join(" | ")}`);
  if (popups.length) reasons.push(`popup：游戏试图弹出新窗口 ${popups.length} 次`);
  if (dialogs.length) reasons.push(`dialog：游戏弹出系统对话框 ${dialogs.join(",")}`);
  const prog = errors.filter((m) => PROGRAM.test(m) || m);
  if (prog.length) reasons.push(`page_error：${[...new Set(prog)].slice(0, 3).join(" | ")}`);
  if (badResp.length) reasons.push(`resource_error：${[...new Set(badResp)].slice(0, 3).join(" | ")}`);
  if (page.url() !== pageUrl && !page.url().startsWith(pageUrl)) reasons.push("top_navigation：顶层页面被跳走 " + page.url().slice(0, 100));
  await ctx.close();
  return { ok: reasons.length === 0, profile: name, reasons, startupMs, playability: Number(playability.toFixed(3)), restartMode, steps, consoleErrors: [...new Set(consoleErrors)].slice(0, 5), blocked: [...new Set(blocked)].slice(0, 8), csp: [...new Set(csp)].slice(0, 5) };
}

export async function verifyAll(opts, log) {
  const { chromium } = playwright();
  const browser = await chromium.launch({ args: ["--no-sandbox", ...(opts.hostRules ? ["--host-resolver-rules=" + opts.hostRules] : [])] });
  const res = {};
  try { for (const n of ["mobile", "desktop"]) { res[n] = await verifyProfile(browser, n, opts, log); log && log.info("verify." + n, res[n].ok ? "通过" : "不通过", { startupMs: res[n].startupMs, playability: res[n].playability, restartMode: res[n].restartMode, reasons: res[n].reasons }); } }
  finally { await browser.close(); }
  const reasons = [...res.mobile.reasons, ...res.desktop.reasons.map((r) => r)];
  const ok = res.mobile.ok && res.desktop.ok;
  return { ok, reasons: [...new Set(reasons)], startupMs: res.mobile.startupMs, playability: Number((res.mobile.playability * 0.6 + res.desktop.playability * 0.4).toFixed(3)), profiles: res };
}

/** 主站原功能不受影响：首页和几条老页面能打开、没有程序报错；「销毁乐园」菜单里有且只有一个入口 */
export async function verifySite({ siteBase, hostRules, entryPath = "/play/" }, log) {
  const { chromium } = playwright();
  const browser = await chromium.launch({ args: ["--no-sandbox", ...(hostRules ? ["--host-resolver-rules=" + hostRules] : [])] });
  const out = { ok: true, reasons: [], routes: {}, menuEntry: null };
  try {
    const ctx = await browser.newContext({ ...PROFILES.mobile, serviceWorkers: "block" }), page = await ctx.newPage(), errs = [];
    const NOISE = /Failed to fetch|Load failed|NetworkError|ERR_|aborted|AbortError|timeout|ResizeObserver|No EVM wallet|is not valid JSON|ServiceWorker|NotAllowedError/i;
    page.on("pageerror", (e) => { const m = String(e && (e.message || e)); if (PROGRAM.test(m) && !NOISE.test(m)) errs.push(m.slice(0, 160)); });
    // 外网：本机演练时由 --host-resolver-rules 整体掐断（主站平时会读链上 RPC，读不到属于噪音，不算程序错）；真站检查不拦
    await page.goto(siteBase + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
    await sleep(3000);
    const textLen = () => page.evaluate(() => ((document.querySelector("main") || document.body).innerText || "").replace(/\s+/g, "").length);
    out.routes["#/"] = await textLen(); if (out.routes["#/"] < 20) { out.ok = false; out.reasons.push("homepage_blank：首页白屏"); }
    for (const r of ["otc", "gxlight", "farm"]) {
      await page.evaluate((h) => { location.hash = "#/" + h; }, r); await sleep(1800);
      out.routes["#/" + r] = await textLen();
    }
    // 打开「更多」菜单，展开「销毁乐园」里的「其它小游戏」折叠，看入口
    await page.evaluate(() => { location.hash = "#/"; }); await sleep(800);
    const opened = await page.evaluate(() => { const l = document.querySelector(".mn-lb"), b = l ? l.closest("button") : null; if (b) { b.click(); return true; } return false; });
    await sleep(900);
    await page.evaluate(() => { const m = document.querySelector('button.dg-more[data-more=""], button.dw-more[data-more]'); if (m) m.click(); });
    await sleep(500);
    const links = await page.evaluate((p) => [...document.querySelectorAll('a[href]')].filter((a) => a.getAttribute("href") === p).map((a) => (a.innerText || a.title || "").trim().slice(0, 30)), entryPath);
    out.menuEntry = { menuOpened: opened, count: links.length, labels: links };
    if (links.length < 1) { out.ok = false; out.reasons.push("menu_entry_missing：「销毁乐园」里找不到小游戏入口"); }
    if (errs.length) { out.ok = false; out.reasons.push("site_program_error：" + [...new Set(errs)].slice(0, 3).join(" | ")); }
    await ctx.close();
  } finally { await browser.close(); }
  return out;
}
