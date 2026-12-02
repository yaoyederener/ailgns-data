// 选款来源。只用公开接口 / robots.txt 允许抓取的公开页面。
// 每条候选都带：来源、采样时间、原始指标（缺什么就标缺失，绝不估算）。
import { httpGet, robotsAllows, cleanText, sleep } from "./util.mjs";

const gh = () => process.env.ARCADE_GITHUB_API || "https://api.github.com";
const ghHeaders = () => (process.env.GH_TOKEN ? { authorization: "Bearer " + process.env.GH_TOKEN, "x-github-api-version": "2022-11-28" } : { "x-github-api-version": "2022-11-28" });

function ghItem(r, now) {
  return {
    id: "github:" + r.full_name.toLowerCase(), source: "github", fullName: r.full_name, repoUrl: r.html_url, cloneUrl: r.clone_url || r.html_url + ".git",
    owner: r.owner && r.owner.login, name: r.name, description: cleanText(r.description, 240), topics: (r.topics || []).slice(0, 20).map((x) => cleanText(x, 40)),
    homepage: cleanText(r.homepage, 200), defaultBranch: r.default_branch, apiLicense: r.license ? r.license.spdx_id : null, fork: !!r.fork, archived: !!r.archived,
    metrics: { stars: r.stargazers_count ?? null, forks: r.forks_count ?? null, pushedAt: r.pushed_at || null, createdAt: r.created_at || null, sizeKb: r.size ?? null },
    sampledAt: now.toISOString(),
  };
}

/** GitHub 搜索：多条查询合并去重；排除 fork / 归档 / 过旧 / 星太少 */
export async function discoverGithub(cfg, now = new Date(), log) {
  const g = cfg.sources.github, lim = cfg.limits, since = new Date(now - lim.pushedWithinDays * 864e5).toISOString().slice(0, 10), seen = new Map();
  for (const q of g.queries) {
    const url = `${gh()}/search/repositories?q=${encodeURIComponent(`${q} fork:false archived:false stars:>=${lim.minStars} pushed:>=${since}`)}&sort=updated&order=desc&per_page=${g.perQuery}`;
    const r = await httpGet(url, { ua: cfg.userAgent, json: true, headers: ghHeaders(), minGapMs: 2200 });
    if (r.status !== 200 || !r.body || !Array.isArray(r.body.items)) { log && log.warn("discover.github", `查询失败 ${q}`, { status: r.status, error: r.error }); continue; }
    for (const it of r.body.items) if (!it.fork && !it.archived && !seen.has(it.full_name.toLowerCase())) seen.set(it.full_name.toLowerCase(), ghItem(it, now));
  }
  return [...seen.values()];
}

/** 近 7 天新增 star 数：读 stargazers 的时间戳（星太多就最多翻几页，标记「被截断」，不外推） */
export async function starVelocity(cand, cfg, now = new Date()) {
  const stars = cand.metrics.stars; if (stars == null) return { stars7d: null, note: "缺失：没有 star 总数" };
  const base = `${gh()}/repos/${cand.fullName}/stargazers?per_page=100`, H = { ...ghHeaders(), accept: "application/vnd.github.star+json" };
  const first = await httpGet(base + "&page=1", { ua: cfg.userAgent, json: true, headers: H, minGapMs: 800 });
  if (first.status !== 200 || !Array.isArray(first.body)) return { stars7d: null, note: "缺失：stargazers 读不到 HTTP " + first.status };
  const link = first.headers && first.headers.get("link") || "", m = /[?&]page=(\d+)>; rel="last"/.exec(link), last = m ? Number(m[1]) : 1, cutoff = now - 7 * 864e5;
  let count = 0, capped = false, pages = 0;
  for (let p = last; p >= 1 && pages < cfg.sources.github.starPagesCap; p--) {
    const r = p === 1 ? first : await httpGet(base + "&page=" + p, { ua: cfg.userAgent, json: true, headers: H, minGapMs: 800 });
    if (!Array.isArray(r.body)) break; pages++;
    const recent = r.body.filter((s) => Date.parse(s.starred_at) >= cutoff).length; count += recent;
    if (recent < r.body.length) return { stars7d: count, note: pages > 1 ? `翻了 ${pages} 页` : "" };
    if (p === 1) return { stars7d: count, note: "" };
  }
  capped = true; return { stars7d: count, capped, note: `最近 7 天星数很多，只数到前 ${pages} 页，实际不少于这个数` };
}

/** itch.io：先看 robots.txt 允不允许，再用 1 个请求读「开源 + 网页版」榜单页，再读各游戏页找 GitHub 原始仓库 */
export async function discoverItch(cfg, now = new Date(), log) {
  const c = cfg.sources.itch; if (!c.enabled) return [];
  const u = new URL(c.listUrl);
  if (!(await robotsAllows(u.origin, u.pathname, { ua: cfg.userAgent }))) { log && log.warn("discover.itch", "robots.txt 不允许抓取榜单页，跳过 itch", { path: u.pathname }); return []; }
  const page = await httpGet(c.listUrl, { ua: cfg.userAgent, minGapMs: c.delayMs });
  if (page.status !== 200 || typeof page.body !== "string") { log && log.warn("discover.itch", "榜单页读不到", { status: page.status }); return []; }
  const cells = page.body.split('class="game_cell').slice(1, 13), out = [];
  let rank = 0;
  for (const cell of cells) {
    rank++;
    const link = /href="(https:\/\/[a-z0-9-]+\.itch\.io\/[a-z0-9-]+)"[^>]*class="title game_link"|class="title game_link"[^>]*href="(https:\/\/[^"]+)"/i.exec(cell) || /href="(https:\/\/[a-z0-9-]+\.itch\.io\/[a-z0-9-]+)"[^>]*data-label="game:\d+:title"/i.exec(cell);
    const gameUrl = link && (link[1] || link[2]); if (!gameUrl) continue;
    if (!/web_flag/.test(cell)) continue; // 不是「网页里直接玩」的不要
    const title = cleanText((/class="title game_link"[^>]*>([^<]+)</.exec(cell) || [])[1], 80);
    const gp = new URL(gameUrl);
    if (!(await robotsAllows(gp.origin, gp.pathname, { ua: cfg.userAgent }))) continue;
    const gpage = await httpGet(gameUrl, { ua: cfg.userAgent, minGapMs: c.delayMs });
    if (gpage.status !== 200 || typeof gpage.body !== "string") continue;
    const repo = /href="https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?(?:["#?])/i.exec(gpage.body);
    if (!repo) { log && log.info("discover.itch", `${title} 页面上没有 GitHub 原始仓库链接，跳过`); continue; }
    const rc = /"ratingCount"\s*:\s*"?(\d+)/.exec(gpage.body);
    out.push({ itchUrl: gameUrl, itchTitle: title, itchRank: rank, itchRatings: rc ? Number(rc[1]) : null, repoFull: `${repo[1]}/${repo[2]}`, sampledAt: now.toISOString() });
  }
  return out;
}

/** 把 itch 线索补成 GitHub 候选（读一次仓库信息） */
export async function resolveItchRepos(clues, cfg, now = new Date()) {
  const out = [];
  for (const c of clues) {
    const r = await httpGet(`${gh()}/repos/${c.repoFull}`, { ua: cfg.userAgent, json: true, headers: ghHeaders(), minGapMs: 800 });
    if (r.status !== 200 || !r.body || r.body.fork || r.body.archived) continue;
    const it = ghItem(r.body, now);
    it.itch = { url: c.itchUrl, title: c.itchTitle, rank: c.itchRank, ratings: c.itchRatings, sampledAt: c.sampledAt };
    out.push(it);
  }
  return out;
}

export function mergeCandidates(...lists) {
  const m = new Map();
  for (const l of lists) for (const c of l) { const k = c.id; if (!m.has(k)) m.set(k, c); else Object.assign(m.get(k), { itch: m.get(k).itch || c.itch }); }
  return [...m.values()];
}
