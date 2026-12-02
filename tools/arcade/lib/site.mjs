// 生成 play/ 目录下的全部页面（唯一会写进主站仓库的东西）。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { mkdirp } from "./util.mjs";
import { renderGame, renderGone, renderList, renderSitemap } from "./render.mjs";
import { loadCatalog, loadControl } from "./state.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE_SRC = path.join(HERE, "..", "site");
const h8 = (b) => crypto.createHash("sha1").update(b).digest("hex").slice(0, 10);

/** 把样式 / 脚本同步到 play/，返回带内容哈希的版本号（_headers 给 *.js / *.css 一年缓存，所以必须靠 ?v= 换版本） */
export function syncAssets(contentDir) {
  const out = {}; mkdirp(path.join(contentDir, "play"));
  for (const [k, f] of [["css", "play.css"], ["js", "play.js"]]) {
    const src = fs.readFileSync(path.join(SITE_SRC, f)); fs.writeFileSync(path.join(contentDir, "play", f), src); out[k] = h8(src);
  }
  return out;
}

/** 按 catalog + control 重新生成全部页面。active 的上榜；disabled 的页面换成「已下架」；rolled_back 的整页删除 */
export function buildPages(contentDir, target, { licenseTexts = {} } = {}) {
  const catalog = loadCatalog(contentDir), control = loadControl(contentDir), v = syncAssets(contentDir), P = (...a) => path.join(contentDir, "play", ...a);
  const games = catalog.games.filter((g) => g.status === "active" && !(control.disabled || {})[g.slug]).sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1));
  fs.writeFileSync(P("index.html"), renderList(games, target, v));
  for (const g of catalog.games) {
    const dir = P(g.slug);
    if (g.status === "rolled_back") { fs.rmSync(dir, { recursive: true, force: true }); continue; }
    mkdirp(dir);
    if (g.status === "disabled" || (control.disabled || {})[g.slug]) { fs.writeFileSync(path.join(dir, "index.html"), renderGone(g, target, v)); continue; }
    fs.writeFileSync(path.join(dir, "index.html"), renderGame(g, target, v));
    if (licenseTexts[g.slug] !== undefined) fs.writeFileSync(path.join(dir, "LICENSE.txt"), licenseTexts[g.slug]);
  }
  fs.writeFileSync(P("sitemap.xml"), renderSitemap(games, target));
  return { active: games.map((g) => g.slug), v };
}
