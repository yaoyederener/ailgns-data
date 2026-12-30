// 前端程序错误上报：POST { p 页面, m 错误, ua, v } → 存 KV err:list（最近 200 条），站长在工单后台「程序报错」栏看。不记钱包地址
// 不算程序错的噪音，新报的不存，旧的也不显示：客户网络断了或请求被掐断、无头浏览器（爬虫、检测机器人）、
// 看不到内容的外来脚本（Script error. @:0、UC 浏览器塞的脚本）、浏览器排版提示、钱包自己回的话（拒绝、弹窗没处理、连不上、不认链参数，页面上已有中文提示）、已经停掉的排查记录（oq-empty）
import { clientIp } from "../../lib/clientip.js";
import { adminKeyOk, readAdminKey, safeJsonBody, normRateIp, looksLikeSecurityProbe } from "../../lib/sec.js";
const NOISE = /originTronWeb|okxInternalJSBridge|Cannot redefine property: ethereum|there is a pending request|^probe$|The string did not match the expected pattern|^The operation is not supported\.?$|仿冒域名：https?:\/\/140\.235\.99\.27|Load failed|Failed to fetch|NetworkError|network error|aborted|^Script error\.?( @:\d+)?$|ResizeObserver loop|ucbrowser_script|user reject|already pending|Failed to connect to MetaMask|Invalid custom network|Java bridge|failed to connect to [\w.-]+\/|gas ?limit is too low|gas\\?"? is missing|No EVM wallet|already in progress|Unexpected end of script|Unexpected EOF|Unexpected end of input|Transaction status unknown|gas price below minimum|gas tip cap|in-flight transaction limit|^\s*Transaction failed\.?\s*$|No bridge available|Network request failed|LIDNotify|err-probe|replacement transaction underpriced|transaction underpriced|nonce too low|already known|is not valid JSON|JSON Parse error|^rejected$|(Write|Read) permission denied|Atomic not supported|^i\d+ (?:probe|sqli|baseline|xss|ssti|rce)\b|^The object (does not support the operation or argument|is in an invalid state)\.?$|^oq-empty trusted=true|^Close window$|^probe-|^webkit is not defined$/i;
const noise = (m, ua) => NOISE.test(String(m || "")) || /HeadlessChrome|^probe-ua-/i.test(String(ua || "")) || looksLikeSecurityProbe(m) || looksLikeSecurityProbe(ua);
// 2026-11-15 19:15（北京时间）站长登录后台后把 22 条报错整体过了一遍：真 bug 已修（直推名单写空元素、静默连钱包、农场充值弹窗、缺 gas 重发），钱包/网络噪音已滤。这之前的旧记录不再显示；之后再犯的会重新出现
// 2026-11-19 11:17（北京时间）站长让扫一遍：6 条里 3 条真报错（OTC 撮合按钮、域名挂单下拉、钱包塞的 webkit）11-17 已修，之后两天没再报；另 3 条是噪音（接口探测 2 条、钱包扩展的 Close window），已加进噪音名单
// 2026-11-30 23:23（北京时间）站长让扫一遍：31 条里 2 条真报错已修（域名页「查我的订单」条找不到页面主体、OTC 做市表单换页后还被读取），3 条以前就修了、之后没再报（农场充值弹窗 ×2、苹果手机拖结构图）；
//   其余 26 条不是本站代码的错，已加进噪音名单：钱包 App 自己塞进页面的代码报错 20 条（TronLink / Bitget 的 originTronWeb、OKX 的 okxInternalJSBridge、钱包扩展抢 ethereum、钱包「还有请求没处理完」），
//   苹果浏览器：视频格式放不了 2 条、接口回的是网页不是数据（香港中转超时时回的错误页）1 条，测试探测 1 条，「仿冒域名」误报 2 条（ailgns.dev. 末尾多一个点 11-26 已放行；140.235.99.27 是本站香港中转机，这次放行）
// （上一次是 2026-11-19 11:17）
const SWEPT = 1796052213690;
export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV; if (!kv) return new Response("ok");
  const parsed = await safeJsonBody(ctx.request, 16384);
  if (!parsed.ok) return new Response("ok");
  const b = parsed.body;
  const m = String(b.m || "").slice(0, 300); if (!m || noise(m, b.ua)) return new Response("ok");
  const ip = normRateIp(clientIp(ctx.request)); // IPv6 按 /64 归并，防轮换后缀灌爆 err:list
  // 每个 IP 20 秒收一条。KV 过期时间最短 60 秒（原来写 20 会报错，导致报错一条都没存上，2026-11-11 修），所以存时间戳自己比
  if (Date.now() - Number(await kv.get("err:rl:" + ip) || 0) < 20000) return new Response("ok");
  await kv.put("err:rl:" + ip, String(Date.now()), { expirationTtl: 60 });
  const list = (await kv.get("err:list", "json")) || [];
  const ver = String(b.v || "").split("?v=")[1] || "";
  const p = String(b.p || "").slice(0, 60);
  const same = list.find((x) => x.m === m && x.p === p && (x.v || "") === ver); // 同一句报错换了版本要另记一条，上线后体检才数得出「新版本报了几次」
  if (same) { same.n = (same.n || 1) + 1; same.t = Date.now(); } else list.unshift({ t: Date.now(), p, m, ua: String(b.ua || "").slice(0, 120), v: ver, n: 1 });
  await kv.put("err:list", JSON.stringify(list.slice(0, 200)));
  return new Response("ok");
}
export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV, u = new URL(ctx.request.url), k = readAdminKey(ctx.request);
  // 上线后体检用（.github/workflows/after-deploy.yml）：?count=版本号 → 这个版本上客户报了几次程序错误。只回数字，不带内容，所以不用口令
  const cv = u.searchParams.get("count");
  if (cv !== null) {
    if (!/^h[0-9a-f]{6,16}$/.test(cv)) return Response.json({ error: "版本号不对" }, { status: 400 });
    const hit = ((kv && (await kv.get("err:list", "json"))) || []).filter((x) => x.v === cv && x.t >= SWEPT && !noise(x.m, x.ua));
    return Response.json({ n: hit.reduce((s, x) => s + (x.n || 1), 0), kinds: hit.length }, { headers: { "cache-control": "no-store" } });
  }
  if (!kv || !(await adminKeyOk(ctx.env, k))) return Response.json({ error: "口令不对" }, { status: 403 });
  return Response.json({ list: ((await kv.get("err:list", "json")) || []).filter((x) => x.t >= SWEPT && !noise(x.m, x.ua)) }, { headers: { "cache-control": "no-store" } });
}
