// 发布器护栏：发布提交只允许碰「游戏区」。碰了别的文件（主站、合约、函数、首页、构建产物……）整次发布作废。
import fs from "node:fs";
import path from "node:path";

const CONTENT_OK = [/^play\/(index\.html|catalog\.json|control\.json|sitemap\.xml|play\.css|play\.js)$/, /^play\/[a-z0-9][a-z0-9-]{0,47}\/(index\.html|LICENSE\.txt)$/, /^docs\/每日开源小游戏\/日志\/[^/]+$/];
const HOST_OK = [/^g\/[a-z0-9][a-z0-9-]{0,47}\/[0-9a-f]{12}\/.+$/, /^_headers$/, /^index\.html$/];

export function checkPaths(paths, kind) {
  const ok = kind === "host" ? HOST_OK : CONTENT_OK, bad = [];
  for (const p of paths) if (!ok.some((re) => re.test(p)) || p.includes("..")) bad.push(p);
  return { ok: bad.length === 0, bad };
}
/** 生成的页面里只允许两种脚本：本站 play.js 和 JSON-LD 数据；不许出现内联脚本、事件属性、外部资源 */
export function checkGeneratedHtml(html, siteOrigin) {
  const probs = [];
  for (const m of html.matchAll(/<script\b([^>]*)>/gi)) if (!/src="\/play\/play\.js\?v=[0-9a-f]+"/.test(m[1]) && !/type="application\/ld\+json"/.test(m[1])) probs.push("多余的 script：" + m[0].slice(0, 60));
  if (/<[a-z][^<>]*\son[a-z]+\s*=/i.test(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "").replace(/="[^"]*"/g, '=""'))) probs.push("出现内联事件属性");
  for (const m of html.matchAll(/<(link|img|iframe|script)\b[^>]*\b(src|href)="(https?:)?\/\/[^"]+"/gi)) if (!/rel="canonical"/.test(m[0]) && !/data-src/.test(m[0])) probs.push("引用外部资源：" + m[0].slice(0, 80));
  if (/<iframe\b/i.test(html) && !/sandbox="allow-scripts allow-pointer-lock"/.test(html)) probs.push("iframe 缺少受限 sandbox");
  return probs;
}
export function listChanged(git, dir) {
  return git(dir, "-c", "core.quotepath=off", "status", "--porcelain", "--untracked-files=all").split("\n").filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ""));
}
