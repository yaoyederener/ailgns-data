// 上线后检查：等部署生效 → 检查列表页 / 游戏页 / 游戏域名响应头 → 浏览器再走一遍（手机 + 桌面）+ 主站菜单入口。
import { sleep } from "./util.mjs";
import { verifyAll, verifySite } from "./verify.mjs";

async function get(url, mapUrl) {
  try { const r = await fetch(mapUrl ? mapUrl(url) : url, { redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "cache-control": "no-cache" } }); return { status: r.status, headers: r.headers, text: await r.text() }; }
  catch (e) { return { status: 0, error: String(e.message || e), headers: new Headers(), text: "" }; }
}

export async function liveCheck({ target, entry, cfg, log, mapUrl, hostRules, waitMs = 12 * 60e3, intervalMs = 10000, expectGone = false, skipBrowser = false, playbook }) {
  const reasons = [], page = `${target.siteOrigin}/play/${entry.slug}/`, list = `${target.siteOrigin}/play/`, art = `${target.gamesOrigin}/${entry.artifact.path}index.html`;
  const deadline = Date.now() + waitMs; let r1;
  // 1 等部署生效
  for (;;) {
    r1 = await get(page, mapUrl);
    const live = r1.status === 200 && r1.text.includes(`data-slug="${entry.slug}"`);
    if (expectGone ? r1.status !== 200 || !r1.text.includes("data-src=") : live) break;
    if (Date.now() > deadline) { reasons.push(expectGone ? "rollback_not_effective：撤回后页面仍在线" : `not_live：等了 ${Math.round(waitMs / 60000)} 分钟，游戏页还没上线（HTTP ${r1.status}）`); return { ok: false, reasons }; }
    await sleep(intervalMs);
  }
  if (expectGone) { const l = await get(list, mapUrl); if (l.text.includes(`href="/play/${entry.slug}/"`)) reasons.push("rollback_not_effective：列表页仍有入口"); return { ok: reasons.length === 0, reasons }; }
  // 2 列表页：入口存在，而且最新的排最前面
  const l = await get(list, mapUrl);
  if (l.status !== 200) reasons.push(`list_page：列表页 HTTP ${l.status}`);
  else { const hrefs = [...l.text.matchAll(/<a class="go" href="\/play\/([a-z0-9-]+)\/"/g)].map((m) => m[1]); if (hrefs[0] !== entry.slug) reasons.push(`list_order：列表第一位是 ${hrefs[0] || "（空）"}，不是刚上线的 ${entry.slug}`); }
  // 3 游戏页：iframe 受限、有署名和原项目链接、有中文说明
  const g = r1.text;
  if (!/sandbox="allow-scripts allow-pointer-lock"/.test(g)) reasons.push("page_iframe：游戏页缺少受限 sandbox");
  if (!g.includes(entry.upstream.repoUrl)) reasons.push("page_attribution：游戏页缺少原项目链接");
  if (!/怎么玩/.test(g) || !/署名与授权/.test(g)) reasons.push("page_content：缺少「怎么玩」或「署名与授权」");
  if (!/content-security-policy/i.test([...r1.headers.keys()].join(","))) reasons.push("page_csp：游戏页没有 CSP 响应头");
  else if (!(r1.headers.get("content-security-policy") || "").includes(new URL(target.gamesOrigin).host)) reasons.push("page_csp：主站 CSP 没有放行游戏域名 frame-src");
  // 4 游戏域名：文件在、响应头对（沙箱 CSP、nosniff）
  let a;
  for (;;) { a = await get(art, mapUrl); if (a.status === 200 || Date.now() > deadline) break; await sleep(intervalMs); }
  if (a.status !== 200) reasons.push(`artifact：游戏文件 HTTP ${a.status}`);
  else {
    const csp = a.headers.get("content-security-policy") || "";
    if (!/sandbox allow-scripts/.test(csp) || !/connect-src 'self'/.test(csp) || !/frame-ancestors/.test(csp)) reasons.push("artifact_csp：游戏域名没有带上沙箱 CSP");
    if ((a.headers.get("x-content-type-options") || "").toLowerCase() !== "nosniff") reasons.push("artifact_nosniff：缺少 nosniff");
    if (a.headers.get("set-cookie")) reasons.push("artifact_cookie：游戏域名下发了 cookie");
  }
  const c = await get(`${target.siteOrigin}/play/control.json`, mapUrl);
  try { if (JSON.parse(c.text).disabled[entry.slug]) reasons.push("control：这款已被开关下架"); } catch { reasons.push("control_json：control.json 读不到"); }
  if (reasons.length) return { ok: false, reasons };
  // 5 浏览器：游戏页（手机 + 桌面）+ 主站菜单入口
  if (!skipBrowser) {
    const v = await verifyAll({ siteBase: target.siteOrigin, gameBase: target.gamesOrigin, slug: entry.slug, playbook, limits: cfg.limits, hostRules, expectStartMessage: true }, log);
    if (!v.ok) reasons.push(...v.reasons.map((x) => "browser：" + x));
    const s = await verifySite({ siteBase: target.siteOrigin, hostRules }, log);
    if (!s.ok) reasons.push(...s.reasons.map((x) => "site：" + x));
  }
  return { ok: reasons.length === 0, reasons };
}

/** 游戏域名「接得住」吗：游戏文件 + 沙箱响应头能读到。读不到（Cloudflare 项目还没建、域名没绑、部署慢）就别往主站发布，免得上线一个打不开的入口 */
export async function hostReady({ target, entry, waitMs = 10 * 60e3, intervalMs = 15000, mapUrl }) {
  const art = `${target.gamesOrigin}/${entry.artifact.path}index.html`, deadline = Date.now() + waitMs; let last = "";
  for (;;) {
    const a = await get(art, mapUrl);
    if (a.status === 200 && /sandbox allow-scripts/.test(a.headers.get("content-security-policy") || "")) return { ok: true };
    last = a.status === 200 ? "游戏域名在线但没有沙箱响应头" : `HTTP ${a.status}${a.error ? " " + a.error : ""}`;
    if (Date.now() > deadline) return { ok: false, reason: `游戏域名 ${new URL(target.gamesOrigin).host} 还接不住游戏文件（${last}）。多半是 Cloudflare 的游戏 Pages 项目还没建 / 域名没绑 / 生产分支不是 ${target.hostBranch}` };
    await sleep(intervalMs);
  }
}
