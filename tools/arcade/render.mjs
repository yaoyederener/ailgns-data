// 页面生成器：从发布清单（manifest.json）+ 开关（control.json）生成站内静态页面。
// 主站 /arcade/ 下全是纯静态文件，不执行任何第三方内容；第三方 README / 简介一律转义后当纯文字显示。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esc, sha256, writeJson } from "./lib.mjs";
import { describeGame, genreZh } from "./describe.mjs";
import { gamePathOf } from "./site.mjs";

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), "web");
const SITE = "每日开源小游戏";

export const isLive = (g, control) => g.status === "live" && !control.delisted?.[g.slug];
export const liveGames = (m, control) => (m.games || []).filter((g) => isLive(g, control)).sort((a, b) => (a.published_at < b.published_at ? 1 : -1));
export const analyticsKey = (slug) => sha256(slug).slice(0, 10);

function shell({ title, desc, canonical, robots, key, body, src, ld, origin }) {
  const css = "arcade.css?v=" + sha256(fs.readFileSync(path.join(WEB, "arcade.css"))).slice(0, 8);
  const js = "arcade.js?v=" + sha256(fs.readFileSync(path.join(WEB, "arcade.js"))).slice(0, 8);
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${robots}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="AiLGNS"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(canonical)}"><meta property="og:image" content="${esc(origin)}/favicon.png?v=hx2">
<meta name="theme-color" content="#f2f4ff">
<link rel="icon" href="/favicon.png?v=hx2"><link rel="stylesheet" href="/arcade/${css}">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>` : ""}
</head>
<body data-key="${esc(key)}" data-src="${esc(src || "")}">
<div class="top"><a class="brand" href="/">AiLGNS</a><a href="/arcade/">${SITE}</a></div>
<main class="wrap">
${body}
<footer>每天最多上线一款，来自公开的开源项目；原作者保留各自的版权，详见每款游戏页底部的署名与授权。<a href="/">回到 AiLGNS 首页</a></footer>
</main>
<script src="/arcade/${js}" defer></script>
</body>
</html>
`;
}

function gamePage(g, { origin, gamesOrigin, noindex }) {
  const d = describeGame({ genre: g.genre, title: g.title, upstreamDescription: g.source.description });
  const url = `${origin}/arcade/${g.slug}/`, play = `${gamesOrigin}/${g.artifact.path}index.html`;
  const lic = g.license, att = lic.attribution || {};
  const ld = { "@context": "https://schema.org", "@type": "VideoGame", name: g.title, url, description: d.intro, inLanguage: "zh-CN", genre: d.genre_zh, author: { "@type": "Person", name: g.source.owner }, license: g.source.license_url || undefined, isBasedOn: g.source.url, datePublished: g.published_at.slice(0, 10), playMode: "SinglePlayer", applicationCategory: "Game", operatingSystem: "Web browser" };
  const body = `
<p class="crumb"><a href="/arcade/">${SITE}</a> › ${esc(g.title)}</p>
<h1>${esc(g.title)}</h1>
<p class="lead">${esc(d.intro)}</p>
<div class="stage" id="ax-stage"><div class="poster"><b>${esc(g.title)}</b><small>${esc(d.genre_zh)} · 点下面按钮才会载入游戏</small><button id="ax-play" type="button">开始玩</button><noscript><small>需要开启 JavaScript 才能玩</small></noscript></div></div>
<div class="row"><button id="ax-reload" type="button">重新载入</button><button id="ax-full" type="button">全屏</button><a class="btn" href="/arcade/">更多小游戏</a></div>
<h2>怎么玩</h2>
<ol>${d.howto.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
<p class="lead">${esc(d.note)}</p>
${d.upstream ? `<blockquote>原项目简介（原文，未翻译）：${esc(d.upstream)}</blockquote>` : ""}
<h2>关于这款游戏</h2>
<div class="card"><dl>
<dt>原作者</dt><dd>${esc(g.source.owner)}</dd>
<dt>原项目</dt><dd><a href="${esc(g.source.url)}" rel="noopener nofollow ugc" target="_blank">${esc(g.source.url)}</a></dd>
<dt>锁定版本</dt><dd><a href="${esc(g.source.commit_url)}" rel="noopener nofollow" target="_blank">${esc(g.source.commit.slice(0, 12))}</a>（我们托管的就是这一版，不会自动跟随上游更新）</dd>
<dt>代码许可证</dt><dd>${esc(lic.code)}</dd>
<dt>类型</dt><dd>${esc(d.genre_zh)}</dd>
<dt>上线日期</dt><dd>${esc(g.published_local_date)}（温哥华）</dd>
</dl></div>
<h2>署名与授权</h2>
<div class="card">
${(att.copyright || []).map((l) => `<p>${esc(l)}</p>`).join("") || "<p>原项目采用公有领域 / 免署名许可。</p>"}
<p>许可证全文：<a href="/arcade/${esc(g.slug)}/LICENSE.txt">LICENSE.txt</a>。素材（图片 / 音频 / 字体）：${lic.assets?.count ? `共 ${lic.assets.count} 个，授权依据 ${esc((lic.assets.licenses || []).join("、") || "见下")}` : "没有外部素材文件，画面和声音由代码生成"}。</p>
${att.credits_excerpt ? `<p>上游署名说明（原文）：</p><pre>${esc(att.credits_excerpt)}</pre>` : ""}
${(lic.notice_files || []).length ? `<p>随游戏分发的上游许可证 / 声明文件（原样保留）：<a href="${esc(gamesOrigin)}/${esc(g.artifact.path)}NOTICE.txt" rel="noopener">NOTICE.txt</a>，另有 ${lic.notice_files.length} 个第三方组件声明文件，列在 NOTICE.txt 里。</p>` : ""}
<p>AiLGNS 原样托管这款游戏，未修改上游文件。如果你是原作者并希望下架或修改署名，请通过页面底部的反馈入口联系我们，我们会立即处理。</p>
</div>
<h2>安全说明</h2>
<p class="notice">这是第三方开源游戏。它运行在和 AiLGNS 主站完全隔离的独立域名里：不能联网、不能弹窗、不能跳转页面，也读不到你的钱包。游戏里没有任何充值、抽奖或奖励活动，请不要在游戏里输入钱包助记词或私钥。</p>
<details><summary>今日入选依据（公开记录）</summary><p>${esc(g.selection.reason)}</p><p>采样时间：${esc(g.selection.sampled_at)}；数据来源：${esc(g.selection.source)}。</p></details>
`;
  return shell({ title: `${g.title} · ${SITE} · AiLGNS`, desc: d.intro + " 手机浏览器直接玩，开源免费，原作者署名。", canonical: url, robots: noindex ? "noindex,nofollow" : "index,follow", key: analyticsKey(g.slug), body, src: play, ld, origin });
}

function delistedPage(g, { origin }) {
  return shell({ title: `${g.title} 已下架 · ${SITE}`, desc: "这款游戏已下架。", canonical: `${origin}/arcade/${g.slug}/`, robots: "noindex,nofollow", key: "", origin, body: `<h1>${esc(g.title)}</h1><p class="notice">这款游戏已下架，不再提供游玩。</p><p><a class="btn" href="/arcade/">看看其它小游戏</a></p>` });
}

function hubPage(games, { origin, noindex }) {
  const cards = games.map((g) => { const d = describeGame({ genre: g.genre, title: g.title }); return `<article class="card"><span class="tag">${esc(g.published_local_date)}</span><span class="tag">${esc(d.genre_zh)}</span><h3><a href="/arcade/${esc(g.slug)}/">${esc(g.title)}</a></h3><p>${esc(d.intro)}</p><a class="go" href="/arcade/${esc(g.slug)}/">开始玩 →</a></article>`; }).join("");
  const ld = { "@context": "https://schema.org", "@type": "ItemList", name: SITE, itemListElement: games.map((g, i) => ({ "@type": "ListItem", position: i + 1, url: `${origin}/arcade/${g.slug}/`, name: g.title })) };
  const body = `<h1>${SITE}</h1><p class="lead">每天从公开的开源项目里挑一款授权清楚、手机上能直接玩的小游戏，自动检查后上线。最新的排在最前面，旧游戏一直保留。纯娱乐，没有广告，也没有任何奖励活动。</p>
${games.length ? `<div class="grid">${cards}</div>` : `<p class="card">还没有上线的游戏。</p>`}`;
  return shell({ title: `${SITE} · AiLGNS`, desc: "每天一款开源小游戏：手机浏览器直接玩，授权清楚，原作者署名，无广告、无需钱包。", canonical: `${origin}/arcade/`, robots: noindex ? "noindex,nofollow" : "index,follow", key: "hub", body, ld, origin });
}

// 把整套页面写进 outDir（通常是仓库里的 arcade/）。只写自己的文件，别的一概不碰。
export function renderSite({ manifest, control, config, envName, outDir }) {
  const env = config.environments[envName], origin = env.main_origin, gamesOrigin = env.games_origin, noindex = envName !== "production";
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of ["arcade.css", "arcade.js"]) fs.copyFileSync(path.join(WEB, f), path.join(outDir, f));
  const live = liveGames(manifest, control), written = ["arcade.css", "arcade.js"];
  const put = (rel, txt) => { const p = path.join(outDir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); written.push(rel); };
  put("index.html", hubPage(live, { origin, noindex }));
  for (const g of manifest.games) {
    if (g.status === "rolled_back" && !fs.existsSync(path.join(outDir, g.slug))) continue; // 回滚的条目从没真正上线过页面就不留
    put(`${g.slug}/index.html`, isLive(g, control) ? gamePage(g, { origin, gamesOrigin, noindex }) : delistedPage(g, { origin }));
  }
  writeJson(path.join(outDir, "live.json"), { n: live.length, latest: live[0]?.slug || null, updated: new Date().toISOString() }); written.push("live.json");
  put("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[`${origin}/arcade/`, ...live.map((g) => `${origin}/arcade/${g.slug}/`)].map((u) => `<url><loc>${esc(u)}</loc></url>`).join("\n")}\n</urlset>\n`);
  return written;
}
