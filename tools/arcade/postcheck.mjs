// 上线后检查：游戏入口和页面都要真的能用；任何一项不过，调用方就自动回滚这一款。
//  ① 列表页 / 游戏页 200，游戏页里的游戏地址对得上；② 游戏域名上每个文件的哈希都和清单一致、隔离响应头在；
//  ③ 真实手机浏览器打开游戏页 → 点「开始玩」→ 游戏框架加载出来，无报错、无越权；④ 主站首页仍然正常（主站原功能不受影响）。
import { chromium } from "playwright";
import crypto from "node:crypto";

const fetchText = async (u) => { const r = await fetch(u, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(20000) }); return { r, t: await r.text().catch(() => "") }; };

export async function postcheck({ mainOrigin, gamesOrigin, entry, expectIframeSandbox = "allow-scripts allow-same-origin", log }) {
  const fails = [], R = (u) => u;
  const need = (c, m) => { if (!c) { fails.push(m); log?.warn("✗ 上线后检查：" + m); } };
  try {
    const hub = await fetchText(R(`${mainOrigin}/arcade/`));
    need(hub.r.status === 200, `列表页 /arcade/ 返回 ${hub.r.status}`);
    need(hub.t.includes(`/arcade/${entry.slug}/`), "列表页里没有这一款的入口");
    const live = await fetchText(R(`${mainOrigin}/arcade/live.json`)).then((x) => { try { return JSON.parse(x.t); } catch (e) { return null; } });
    need(live && live.n >= 1, "live.json 没有显示已上线游戏");
    const pg = await fetchText(R(`${mainOrigin}/arcade/${entry.slug}/`));
    need(pg.r.status === 200, `游戏页返回 ${pg.r.status}`);
    const want = `${gamesOrigin}/${entry.artifact.path}index.html`;
    need(pg.t.includes(`data-src="${want}"`), "游戏页里的游戏地址和清单对不上");
    need(pg.t.includes("原作者") && pg.t.includes(entry.source.url), "游戏页缺少原作者 / 原项目链接");
    need(/<h2>怎么玩<\/h2>/.test(pg.t), "游戏页缺少中文玩法说明");
    const pcsp = pg.r.headers.get("content-security-policy") || "";
    need(!pcsp || pcsp.includes("frame-src"), "游戏页的响应头没有放行游戏域名（frame-src）");
    // 游戏域名：入口 + 逐个文件核哈希
    const ge = await fetch(R(want), { signal: AbortSignal.timeout(20000) });
    need(ge.status === 200, `游戏入口返回 ${ge.status}`);
    const csp = ge.headers.get("content-security-policy") || "";
    need(/default-src 'none'/.test(csp) && /frame-ancestors/.test(csp) && /sandbox/.test(csp), "游戏域名没有带隔离响应头（CSP）");
    const base = R(`${gamesOrigin}/${entry.artifact.path}`);
    let bad = 0;
    for (let i = 0; i < entry.artifact.list.length; i += 8) {
      await Promise.all(entry.artifact.list.slice(i, i + 8).map(async (f) => {
        try { const r = await fetch(base + f.path.split("/").map(encodeURIComponent).join("/"), { signal: AbortSignal.timeout(20000) }); const b = Buffer.from(await r.arrayBuffer()); if (r.status !== 200 || crypto.createHash("sha256").update(b).digest("hex") !== f.sha256) { bad++; if (bad <= 3) fails.push(`游戏文件对不上：${f.path}（HTTP ${r.status}）`); } } catch (e) { bad++; if (bad <= 3) fails.push(`游戏文件取不到：${f.path}`); }
      }));
    }
    need(bad === 0, `${bad} 个游戏文件缺失或哈希不一致`);
    // 主站首页没被影响
    const home = await fetchText(R(`${mainOrigin}/`));
    need(home.r.status === 200 && /boot\.js\?v=h[0-9a-f]+|core\.js\?v=h[0-9a-f]+/.test(home.t), "主站首页异常（没找到启动脚本）");
  } catch (e) { fails.push("检查过程出错：" + String(e.message).slice(0, 160)); }
  if (fails.length) return { ok: false, fails };
  // 真浏览器走一遍：手机宽度打开游戏页 → 点开始玩 → 游戏框架出现
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "zh-CN" });
    const errs = [], viol = [], page = await ctx.newPage();
    page.on("pageerror", (e) => errs.push(String(e.message).slice(0, 160)));
    page.on("console", (m) => { if (m.type() === "error" && !/favicon|\/api\/|Failed to load resource.*(404|net::)/i.test(m.text())) (/Refused to|Content Security Policy|sandboxed/i.test(m.text()) ? viol : errs).push(m.text().slice(0, 200)); });
    page.on("popup", (p) => viol.push("弹出新窗口 " + p.url().slice(0, 80)));
    page.on("dialog", (d) => { viol.push("弹出对话框"); d.dismiss().catch(() => {}); });
    await page.goto(`${mainOrigin}/arcade/${entry.slug}/`, { waitUntil: "load", timeout: 45000 });
    const before = await page.locator("iframe").count();
    need(before === 0, "还没点开始就已经载入了游戏框架（应该点了才载入）");
    await page.locator("#ax-play").tap();
    const fh = await page.waitForSelector("iframe", { timeout: 15000 }).catch(() => null);
    need(!!fh, "点「开始玩」后没有出现游戏框架");
    if (fh) {
      need((await fh.getAttribute("sandbox")) === expectIframeSandbox, "iframe 的 sandbox 属性不对");
      const frame = await fh.contentFrame(); let ok = false;
      for (let i = 0; i < 40 && frame; i++) { ok = await frame.evaluate(() => !!(document.querySelector("canvas") || (document.body && document.body.innerText.trim().length > 3) || document.querySelector("button,a,svg,img"))).catch(() => false); if (ok) break; await page.waitForTimeout(250); }
      need(ok, "游戏框架里没有显示内容");
    }
    need(errs.length === 0, "页面报错：" + errs.slice(0, 2).join("；"));
    need(viol.length === 0, "越权行为：" + viol.slice(0, 2).join("；"));
    await ctx.close();
  } catch (e) { fails.push("浏览器检查出错：" + String(e.message).slice(0, 160)); } finally { await browser.close(); }
  return { ok: fails.length === 0, fails };
}
