// 每日选款：从公开接口 / 允许抓取的公开页面找开源小游戏原始仓库，筛选、打分、排序，并把来源、采样时间、原始指标、选中理由都记下来。
// 原则：数据拿不到就标记 missing，绝不编造；不说「全网第一」，只说「本次采样的 N 个候选里综合分最高」。
import { http, robotsAllows } from "./lib.mjs";

// ── 玩法分类（用来排除高度重复玩法、算新鲜度）──
const GENRES = [
  ["typing", /\btyping\b|\btyper\b|打字|keyboard practice/],
  ["2048", /2048/], ["tetris-like", /tetr|falling[- ]block|block[- ]puzzle/], ["snake", /\bsnake\b|贪吃蛇/], ["minesweeper", /minesweeper|扫雷/], ["sudoku", /sudoku|数独/],
  ["chess", /\bchess\b|象棋|国际象棋/], ["checkers", /checkers|draughts/], ["connect4", /connect[- ]?(4|four)|four in a row/], ["reversi", /reversi|othello|黑白棋/], ["gomoku", /gomoku|五子棋|tic[- ]?tac[- ]?toe/],
  ["match3", /match[- ]?(3|three)|bejew|candy|消消乐/], ["memory", /memory (game|match|card)|pairs|翻牌/], ["breakout", /breakout|brick|arkanoid|打砖块/], ["pong", /\bpong\b/], ["flappy", /flappy/],
  ["platformer", /\bplatform(er)?\b|jump and run|跳跃/], ["shooter", /\bshoot|shmup|space ?(invader|shooter)|bullet hell|射击/], ["runner", /endless runner|\brunner\b|跑酷/], ["tower-defense", /tower[- ]defen[cs]e|塔防/],
  ["solitaire", /solitaire|klondike|spider|freecell|纸牌|接龙/], ["card", /\bcards?\b|poker|blackjack|斗地主|掼蛋/], ["word", /\bword\b|wordle|crossword|hangman|猜词/], ["idle", /\bidle\b|\bclicker\b|\bincremental\b|放置/],
  ["racing", /\brac(ing|er)\b|driving|赛车/], ["roguelike", /roguelike|rogue-?lite|dungeon/], ["sokoban", /sokoban|推箱子/], ["maze", /\bmaze\b|迷宫/], ["pipes", /\bpipes?\b|hexapipes|connect the (dots|pipes)|水管/],
  ["slide-puzzle", /sliding (puzzle|tile)|15[- ]puzzle|华容道/], ["lights-out", /lights?[- ]?out|熄灯/], ["puzzle", /puzzle|益智/],
];
export function inferGenre(...texts) {
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  for (const [k, re] of GENRES) if (re.test(t)) return k;
  return "other";
}
const GENERIC_GENRES = new Set(["other", "puzzle"]);
const tokens = (c) => new Set([c.genre, ...(c.topics || []).filter((x) => !/^(game|games|html5|javascript|typescript|js|webgame|web-game|html5-game|browser-game|canvas|mobile-game|open-source|opensource|hacktoberfest)$/.test(x))].filter(Boolean));
const jaccard = (a, b) => { const i = [...a].filter((x) => b.has(x)).length, u = new Set([...a, ...b]).size; return u ? i / u : 0; };

// 同一来源内的百分位（中位秩），缺数据返回 null
export function percentileMap(items, getter) {
  const vals = items.map(getter).filter((v) => typeof v === "number");
  const out = new Map();
  for (const it of items) {
    const v = getter(it);
    if (typeof v !== "number") { out.set(it, null); continue; }
    const below = vals.filter((x) => x < v).length, eq = vals.filter((x) => x === v).length;
    out.set(it, vals.length ? (below + eq / 2) / vals.length : null);
  }
  return out;
}

// 打分：每个来源各自归一化；缺的分项标记 missing 并把权重分给其余项（同时记 confidence）
export function scoreCandidates(cands, { weights, published = [], now = Date.now(), cooldownDays = 30 }) {
  const bySource = {};
  for (const c of cands) (bySource[c.source] ||= []).push(c);
  for (const list of Object.values(bySource)) {
    const heat = percentileMap(list, (c) => c.metrics.stars_7d);
    for (const c of list) {
      const comp = { heat: heat.get(c), playability: playability(c), startup: null, novelty: novelty(c, published, now, cooldownDays) };
      c.components = comp;
      c.missing = Object.keys(comp).filter((k) => comp[k] === null);
      Object.assign(c, composite(comp, weights));
    }
  }
  return cands.sort((a, b) => b.score - a.score || (b.metrics.stars_total || 0) - (a.metrics.stars_total || 0));
}
export function composite(comp, weights) {
  let sum = 0, w = 0, all = 0;
  for (const k of Object.keys(weights)) { all += weights[k]; if (typeof comp[k] === "number") { sum += comp[k] * weights[k]; w += weights[k]; } }
  return { score: w ? +(sum / w).toFixed(4) : 0, confidence: +(w / all).toFixed(2) };
}
function playability(c) {
  let s = 0;
  if (c.signals.has_demo) s += 0.5;
  if (c.signals.mobile_hint) s += 0.3;
  if (c.signals.topics_hit) s += 0.2;
  return Math.min(1, s);
}
function novelty(c, published, now, cooldownDays) {
  const recent = published.filter((g) => g.status === "live" && now - Date.parse(g.published_at) < 365 * 86400e3);
  if (!recent.length) return 1;
  const me = tokens(c);
  return +(1 - Math.max(0, ...recent.map((g) => jaccard(me, new Set(g.genre_tokens || [g.genre])))) ).toFixed(3);
}

// 启动速度分：验收时实测（手机模拟节流下的加载毫秒 + 包体积），在验收后补进来重新排
export function finalScore(c, report, config) {
  const L = config.limits, comp = { ...c.components };
  const ms = report?.mobile?.startup_ms, bytes = report?.bytes;
  if (typeof ms === "number") {
    const a = 1 - Math.min(1, ms / L.max_startup_ms_mobile), b = typeof bytes === "number" ? 1 - Math.min(1, bytes / L.max_total_bytes) : a;
    comp.startup = +(0.7 * a + 0.3 * b).toFixed(3);
  }
  const r = { components: comp, missing: Object.keys(comp).filter((k) => comp[k] === null), ...composite(comp, config.selection.weights) };
  return r;
}

export function preFilter(c, { config, manifest, state = {}, now = Date.now() }) {
  const S = config.selection, L = config.license;
  const listed = (manifest.games || []).some((g) => g.source?.repo === c.full_name || (g.source?.repo || "").toLowerCase() === c.full_name.toLowerCase());
  if (listed) return "已上架项目";
  const rej = state.rejected?.[c.id];
  if (rej && now - Date.parse(rej.at) < (config.selection.rejected_ttl_days || 30) * 86400e3 && rej.pushed_at === c.pushed_at) return "近期已拒绝过（" + rej.reason + "）";
  if (c.fork) return "fork 项目（疑似换皮）";
  if (c.archived) return "仓库已归档";
  if (/\b(fork of|forked from|re-?skin|clone of|copy of)\b/i.test(c.description || "")) return "简介自称 fork / 换皮 / 复刻";
  if (c.stars < S.min_stars && c.source === "github") return `星数 ${c.stars} 低于下限 ${S.min_stars}`;
  if (c.pushed_at && now - Date.parse(c.pushed_at) > S.max_inactive_days * 86400e3) return "太久没维护";
  if (c.spdx !== undefined) {
    if (!c.spdx || c.spdx === "NOASSERTION") { if (c.source === "github") return "没有可识别的许可证"; }
    else if (!L.allowed_code.includes(c.spdx)) return `许可证 ${c.spdx} 不在允许名单`;
  }
  const recent = (manifest.games || []).filter((g) => g.status === "live" && now - Date.parse(g.published_at) < S.genre_cooldown_days * 86400e3);
  if (!GENERIC_GENRES.has(c.genre) && recent.some((g) => g.genre === c.genre)) return `玩法「${c.genre}」近 ${S.genre_cooldown_days} 天已上过（避免高度重复）`;
  const ip = (config.license.ip_denylist || []).map((x) => new RegExp("(^|[^a-z0-9])(?:" + x + ")($|[^a-z0-9])", "i"));
  const ipText = [c.name, c.description, (c.topics || []).join(" ")].join(" \n ");
  for (const re of ip) { const m = ipText.match(re); if (m) return `疑似商业游戏 IP / 商标：「${m[0].replace(/^[^a-z0-9]|[^a-z0-9]$/gi, "")}」（不冒用商业游戏 IP）`; }
  if (!c.signals.has_demo && !c.signals.topics_hit) return "看不出能在手机浏览器直接玩";
  return null;
}

// ── 来源适配器 ──
const BROWSER_TOPICS = /^(html5|html5-game|html5-games|browser-game|browser-games|web-game|webgame|canvas-game|phaser|phaser3|pixi|pixijs|js-game|javascript-game|mobile-web|pwa|mobile-game)$/;
const mkBase = (o) => {
  const topics = (o.topics || []).map((x) => String(x).toLowerCase());
  const home = o.homepage || "";
  return {
    ...o, topics,
    genre: inferGenre(o.name, o.description, topics.join(" ")),
    signals: {
      has_demo: /^https:\/\//.test(home),
      topics_hit: topics.some((t) => BROWSER_TOPICS.test(t)),
      mobile_hint: /mobile|touch|responsive|pwa|phone|swipe|手机|触屏/i.test([o.description, topics.join(" ")].join(" ")),
    },
  };
};

export async function githubDiscover(cfg, S, now, log) {
  const out = new Map(), since = new Date(now - S.max_inactive_days * 86400e3).toISOString().slice(0, 10);
  for (const q of cfg.queries) {
    try {
      const url = "https://api.github.com/search/repositories?" + new URLSearchParams({ q: `${q} pushed:>${since}`, sort: "updated", order: "desc", per_page: String(cfg.per_query) });
      const j = await http(url, { headers: { accept: "application/vnd.github+json" } });
      for (const r of j.items || []) {
        if (out.has(r.full_name)) continue;
        out.set(r.full_name, mkBase({
          id: "github:" + r.full_name, source: "github", full_name: r.full_name, name: r.name, owner: r.owner?.login, html_url: r.html_url,
          description: r.description || "", topics: r.topics, homepage: r.homepage, spdx: r.license?.spdx_id || null, stars: r.stargazers_count,
          forks: r.forks_count, pushed_at: r.pushed_at, created_at: r.created_at, default_branch: r.default_branch, fork: r.fork, archived: r.archived,
          metrics: { stars_total: r.stargazers_count, forks_total: r.forks_count, stars_7d: null, sampled_at: new Date(now).toISOString() },
        }));
      }
    } catch (e) { log.warn("GitHub 搜索失败：" + q + " → " + e.message); }
    await new Promise((ok) => setTimeout(ok, 1200)); // 搜索接口每分钟 30 次
  }
  return [...out.values()];
}

// 近 7 天新增星数：翻 stargazers 的最后几页（带 starred_at）；拿不到就返回 null（= missing）
export async function stars7d(fullName, total, days, now) {
  if (!process.env.GITHUB_TOKEN && total > 3000) return null;
  try {
    const hdr = { accept: "application/vnd.github.star+json" };
    const first = await http(`https://api.github.com/repos/${fullName}/stargazers?per_page=100`, { headers: hdr, raw: true });
    if (!first.ok) return null;
    const link = first.headers.get("link") || "", m = link.match(/[?&]page=(\d+)>; rel="last"/);
    let page = m ? +m[1] : 1, cutoff = now - days * 86400e3, n = 0, data = m ? null : await first.json();
    for (let i = 0; i < 4 && page >= 1; i++, page--) {
      if (!data) data = await http(`https://api.github.com/repos/${fullName}/stargazers?per_page=100&page=${page}`, { headers: hdr });
      const recent = data.filter((s) => Date.parse(s.starred_at) >= cutoff);
      n += recent.length; data = null;
      if (recent.length < 100) break; // 这一页里已经有早于 7 天的，不用再往前翻
    }
    return n;
  } catch (e) { return null; }
}

export async function codebergDiscover(cfg, S, now, log) {
  const out = [];
  for (const q of cfg.queries) {
    try {
      const j = await http("https://codeberg.org/api/v1/repos/search?" + new URLSearchParams({ q, topic: "true", sort: "stars", order: "desc", limit: String(cfg.per_query), archived: "false" }));
      for (const r of j.data || []) {
        if (r.fork || out.some((x) => x.full_name === r.full_name)) continue;
        out.push(mkBase({
          id: "codeberg:" + r.full_name, source: "codeberg", full_name: r.full_name, name: r.name, owner: r.owner?.login, html_url: r.html_url, description: r.description || "",
          topics: r.topics || [], homepage: r.website, spdx: undefined, stars: r.stars_count, forks: r.forks_count, pushed_at: r.updated_at, default_branch: r.default_branch, fork: r.fork, archived: r.archived,
          metrics: { stars_total: r.stars_count, forks_total: r.forks_count, stars_7d: null, sampled_at: new Date(now).toISOString() },
        }));
      }
    } catch (e) { log.warn("Codeberg 搜索失败：" + q + " → " + e.message); }
  }
  return out;
}

// itch.io 没有公开的开源标记接口：只读 robots 允许的「开源」标签浏览页，再到每个游戏页找原始仓库链接；找不到仓库的不要
export async function itchDiscover(cfg, S, now, log) {
  const out = [];
  for (const page of cfg.pages) {
    try {
      if (!(await robotsAllows(page))) { log.warn("itch.io robots 不允许抓取：" + page); continue; }
      const html = await http(page, { text: true, headers: { accept: "text/html" } });
      const links = [...html.matchAll(/class="title game_link"[^>]*href="(https:\/\/[a-z0-9-]+\.itch\.io\/[a-z0-9-_]+)"/gi)].map((m) => m[1]);
      for (const gl of [...new Set(links)].slice(0, cfg.max_games)) {
        try {
          if (!(await robotsAllows(gl))) continue;
          const g = await http(gl, { text: true, headers: { accept: "text/html" } });
          const m = g.match(/href="(https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?))(?:\.git)?\/?["#?]/);
          if (!m) continue;
          const full = m[2] + "/" + m[3];
          if (/^(itchio|github)$/i.test(m[2])) continue;
          const r = await http("https://api.github.com/repos/" + full, { headers: { accept: "application/vnd.github+json" } });
          out.push(mkBase({
            id: "github:" + r.full_name, source: "itch", via: gl, full_name: r.full_name, name: r.name, owner: r.owner?.login, html_url: r.html_url, description: r.description || "",
            topics: r.topics, homepage: r.homepage || (gl), spdx: r.license?.spdx_id || null, stars: r.stargazers_count, forks: r.forks_count, pushed_at: r.pushed_at, default_branch: r.default_branch, fork: r.fork, archived: r.archived,
            metrics: { stars_total: r.stargazers_count, forks_total: r.forks_count, stars_7d: null, itch_page: gl, sampled_at: new Date(now).toISOString() },
          }));
        } catch (e) { /* 这一款拿不到就算了 */ }
      }
    } catch (e) { log.warn("itch.io 读取失败：" + page + " → " + e.message); }
  }
  return out;
}

export async function discover({ config, manifest, state, log, now = Date.now() }) {
  const S = config.selection, sampled_at = new Date(now).toISOString();
  let all = [];
  if (S.sources.github.enabled) all.push(...(await githubDiscover(S.sources.github, S, now, log)));
  if (S.sources.codeberg.enabled) all.push(...(await codebergDiscover(S.sources.codeberg, S, now, log)));
  if (S.sources.itch.enabled) all.push(...(await itchDiscover(S.sources.itch, S, now, log)));
  const seen = new Set(), uniq = [];
  for (const c of all) { if (seen.has(c.id)) continue; seen.add(c.id); uniq.push(c); }
  const rejected = [], kept = [];
  for (const c of uniq) { const why = preFilter(c, { config, manifest, state, now }); if (why) rejected.push({ id: c.id, stage: "筛选", reason: why }); else kept.push(c); }
  // 热度增量只给通过初筛的取（省接口）
  for (const c of kept.filter((c) => c.id.startsWith("github:")).slice(0, 40)) c.metrics.stars_7d = await stars7d(c.full_name, c.stars, S.recent_days, now);
  scoreCandidates(kept, { weights: S.weights, published: manifest.games || [], now, cooldownDays: S.genre_cooldown_days });
  return { sampled_at, found: uniq.length, candidates: kept, rejected };
}

export function reasonText(c, rank, total, fin) {
  const m = c.metrics, h = typeof m.stars_7d === "number" ? `近 7 天新增 ${m.stars_7d} 星` : "近 7 天热度数据缺失";
  const miss = (fin?.missing || c.missing || []).map((k) => ({ heat: "热度", playability: "可玩性", startup: "启动速度", novelty: "玩法新鲜度" }[k])).join("、");
  return `在本次采样的 ${total} 个通过初筛的候选中综合分排第 ${rank}（来源 ${c.source}，累计 ${m.stars_total ?? "?"} 星，${h}，玩法「${c.genre}」，许可证 ${c.spdx || "待核对"}）` + (miss ? `；缺失项：${miss}（已按其余项重新折算，置信度 ${fin?.confidence ?? c.confidence}）` : "") + "。这只是候选池内的相对排序，不代表全网排名。";
}
