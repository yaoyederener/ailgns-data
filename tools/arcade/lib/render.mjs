// 页面生成：只吃「清洗过的结构化清单」，所有第三方文字一律转义后才进 HTML。不执行、不拼接任何第三方代码。
import crypto from "node:crypto";
import { esc, cleanText } from "./util.mjs";

export const GENRE_ZH = { puzzle: "益智", arcade: "街机", platformer: "平台跳跃", strategy: "策略", idle: "放置", card: "卡牌", word: "文字", racing: "竞速", snake: "贪吃蛇", rpg: "角色冒险", other: "休闲" };
const short = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 6);
export const tokenOf = (slug) => short(slug);

const THEME = "AiLGNS 销毁乐园 · 每日开源小游戏";
const head = (o) => `<!doctype html>
<html lang="zh-CN" data-page="${o.page}" data-slug="${esc(o.slug || "")}" data-tok="${o.slug ? tokenOf(o.slug) : ""}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.desc)}">
<link rel="canonical" href="${esc(o.canonical)}">
${o.noindex ? '<meta name="robots" content="noindex,follow">' : '<meta name="robots" content="index,follow,max-image-preview:large">'}
<meta property="og:type" content="website"><meta property="og:site_name" content="AiLGNS">
<meta property="og:title" content="${esc(o.title)}"><meta property="og:description" content="${esc(o.desc)}"><meta property="og:url" content="${esc(o.canonical)}">
<meta name="theme-color" content="#6c47ff">
<link rel="icon" href="/favicon.png">
<link rel="stylesheet" href="/play/play.css?v=${o.cssV}">
${o.ld ? `<script type="application/ld+json">${JSON.stringify(o.ld).replace(/</g, "\\u003c")}</script>` : ""}
</head>
<body><div class="wrap">
<nav class="top"><a href="/play/">🎮 每日开源小游戏</a><span class="sp"></span><a href="/">返回网站首页</a></nav>`;
const foot = (o) => `
<footer>${THEME}。每款游戏都是开源项目，原样保留作者署名与许可证，运行在与本站隔离的独立域名里；游戏不能联网、弹窗，也碰不到钱包。</footer>
</div><script src="/play/play.js?v=${o.jsV}" defer></script></body></html>
`;

export function controlsZh(c) { const m = { tap: "点击 / 轻触", swipe: "滑动手势", key: "键盘方向键 / 空格", mouse: "鼠标点击" }; return (c || []).map((x) => m[x]).filter(Boolean); }

export function renderGame(e, t, v) {
  const gameUrl = `${t.gamesOrigin}/${e.artifact.path}index.html`, canonical = `${t.siteOrigin}/play/${e.slug}/`, up = e.upstream, lic = e.license;
  const title = `${e.title}（${e.titleOriginal}）在线玩 · 开源${GENRE_ZH[e.genre] || "休闲"}小游戏 | AiLGNS`;
  const desc = cleanText(e.summary, 150);
  const ld = { "@context": "https://schema.org", "@type": "VideoGame", name: e.title, alternateName: e.titleOriginal, description: desc, url: canonical, inLanguage: "zh-CN", genre: GENRE_ZH[e.genre] || "休闲", gamePlatform: "Web browser", operatingSystem: "Any", applicationCategory: "Game", isAccessibleForFree: true, license: lic.spdx, author: { "@type": "Person", name: e.author }, isBasedOn: up.repoUrl, datePublished: e.date };
  const li = (a) => `<li>${esc(a)}</li>`;
  return head({ page: "game", slug: e.slug, title, desc, canonical, ld, cssV: v.css }) + `
<h1>${esc(e.title)}</h1>
<p class="sub">${esc(e.titleOriginal)} · 温哥华时间 ${esc(e.date)} 上线 · ${esc(GENRE_ZH[e.genre] || "休闲")}</p>
<div><span class="tag lic">${esc(lic.spdx)} 开源许可</span><span class="tag">手机 / 电脑都能玩</span><span class="tag">无广告 · 无登录 · 不联网</span></div>
<div class="stage" id="stage"><iframe id="game" title="${esc(e.title)}" data-src="${esc(gameUrl)}" data-origin="${esc(t.gamesOrigin)}" sandbox="allow-scripts allow-pointer-lock" allow="" referrerpolicy="no-referrer" loading="eager"></iframe></div>
<noscript><p class="note">需要开启 JavaScript 才能在本页玩游戏。</p></noscript>
<p class="note">游戏运行在独立域名 ${esc(new URL(t.gamesOrigin).host)} 的沙箱里：不能联网、不能弹窗、不能跳转本站、碰不到钱包。成绩不会上传，刷新后重新开始。</p>
<h2>怎么玩</h2>
<p>${esc(e.summary)}</p>
<ol class="how">${e.howto.map(li).join("")}</ol>
${e.controlsZh && e.controlsZh.length ? `<p class="sub">支持的操作：${esc(e.controlsZh.join("、"))}</p>` : ""}
<h2>署名与授权</h2>
<div class="card attr"><dl>
<dt>作者</dt><dd>${esc(e.author)}</dd>
<dt>原项目</dt><dd><a href="${esc(up.repoUrl)}" rel="noopener" target="_blank">${esc(up.fullName)}</a></dd>
<dt>收录版本</dt><dd><a href="${esc(up.commitUrl)}" rel="noopener" target="_blank">${esc(up.commit.slice(0, 12))}</a>（锁定这一版，不自动跟随上游更新）</dd>
${up.itchUrl ? `<dt>itch.io</dt><dd><a href="${esc(up.itchUrl)}" rel="noopener" target="_blank">${esc(up.itchUrl.replace(/^https:\/\//, ""))}</a></dd>` : ""}
<dt>许可证</dt><dd>${esc(lic.spdx)} · <a href="/play/${esc(e.slug)}/LICENSE.txt">查看原许可证全文</a>${lic.copyright && lic.copyright.length ? "<br>" + lic.copyright.map(esc).join("<br>") : ""}</dd>
${e.attribution && e.attribution.length ? `<dt>素材署名</dt><dd>${e.attribution.map(esc).join("<br>")}</dd>` : ""}
${e.modifications && e.modifications.length ? `<dt>本站改动</dt><dd>${e.modifications.map(esc).join("；")}；另在页面头部加入一个小垫片（存储兜底、禁用 Service Worker 与钱包对象、上报「开始游玩」消息）。游戏逻辑一行未改。</dd>` : `<dt>本站改动</dt><dd>仅在页面头部加入一个小垫片（存储兜底、禁用 Service Worker 与钱包对象、上报「开始游玩」消息）。游戏逻辑一行未改。</dd>`}
</dl></div>
${up.description ? `<p class="note">原项目简介（英文原文，未经修改）：${esc(up.description)}</p>` : ""}
<p><a href="/play/">← 看看其他小游戏</a></p>` + foot({ jsV: v.js });
}

export function renderGone(e, t, v) {
  const canonical = `${t.siteOrigin}/play/${e.slug}/`;
  return head({ page: "gone", slug: e.slug, title: `${e.title} 已下架 | AiLGNS 每日开源小游戏`, desc: "这款游戏已下架。", canonical, noindex: true, cssV: v.css }) + `<div class="gone"><h1>${esc(e.title)}</h1><p>这款游戏已下架。</p><p><a href="/play/">回到小游戏列表</a></p></div>` + foot({ jsV: v.js });
}

export function renderList(games, t, v) {
  const canonical = `${t.siteOrigin}/play/`;
  const items = games.map((e) => `<div class="card"><h3><a href="/play/${esc(e.slug)}/">${esc(e.title)}</a></h3><p>${esc(e.summary)}</p><p><span class="tag">${esc(GENRE_ZH[e.genre] || "休闲")}</span><span class="tag lic">${esc(e.license.spdx)}</span><span class="tag">${esc(e.date)}</span><span class="tag">作者 ${esc(e.author)}</span></p><a class="go" href="/play/${esc(e.slug)}/">开始玩</a></div>`).join("\n");
  const ld = { "@context": "https://schema.org", "@type": "ItemList", name: "每日开源小游戏", itemListElement: games.map((e, i) => ({ "@type": "ListItem", position: i + 1, url: `${t.siteOrigin}/play/${e.slug}/`, name: e.title })) };
  return head({ page: "list", title: "每日开源小游戏 · 手机浏览器直接玩 | AiLGNS 销毁乐园", desc: "每天精选一款授权清楚的开源网页小游戏，手机、电脑浏览器直接玩，保留作者署名与原项目链接，无广告、无登录。", canonical, ld, cssV: v.css }) + `
<h1>每日开源小游戏</h1>
<p class="sub">每天最多上线一款，最新的在最前面，旧游戏都保留。全部来自授权清楚的开源项目，无广告、无登录。</p>
${games.length ? items : '<div class="gone">还没有上线的游戏，明天再来看看。</div>'}` + foot({ jsV: v.js });
}

export function renderSitemap(games, t) {
  const u = (loc, last) => `<url><loc>${esc(loc)}</loc>${last ? `<lastmod>${esc(last)}</lastmod>` : ""}</url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[u(`${t.siteOrigin}/play/`, games[0] && games[0].date), ...games.map((e) => u(`${t.siteOrigin}/play/${e.slug}/`, e.date))].join("\n")}\n</urlset>\n`;
}

/** 游戏域名那边的 _headers：整站先套沙箱 CSP，再放开游戏自己的目录（路径里带 commit，内容永不变，所以可以长缓存） */
export function hostHeaders(t) {
  const fa = t.frameAncestors.join(" ");
  return `# 自动生成（tools/arcade）。游戏域名：只放静态游戏，没有 cookie、没有账号、没有接口。
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-read=(), clipboard-write=(), publickey-credentials-get=()
  Cross-Origin-Resource-Policy: cross-origin
  Access-Control-Allow-Origin: *
  Content-Security-Policy: sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; child-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${fa}
/g/*
  Cache-Control: public, max-age=31536000, immutable
`;
}
export const hostIndex = () => `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>arcade host</title><p>This origin only serves sandboxed static game files. / 这里只存放沙箱里的静态游戏文件。</p>\n`;
