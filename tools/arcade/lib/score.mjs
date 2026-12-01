// 打分：各来源内部先归一化（百分位），缺数据标「缺失」，不编造、不补零。
// 第一轮（便宜）：热度 + 玩法新鲜度；第二轮（验收后）：加上可玩性 + 启动速度。

/** 百分位：在同一来源的候选里排第几（0~1，越大越好）；值缺失返回 null */
export function percentile(values, v) {
  if (v == null) return null;
  const arr = values.filter((x) => x != null).sort((a, b) => a - b);
  if (arr.length <= 1) return 0.5;
  let below = 0, eq = 0; for (const x of arr) { if (x < v) below++; else if (x === v) eq++; }
  return (below + (eq - 1) / 2) / (arr.length - 1);
}

const GENRE_KEYS = [["puzzle", /puzzle|sokoban|match-?3|sliding|tile|2048|logic|益智/i], ["arcade", /arcade|shooter|shmup|invaders|asteroids|breakout|pong/i], ["platformer", /platform|runner|jump/i], ["strategy", /strategy|tower-?defen[cs]e|tactics|chess|board/i], ["idle", /idle|clicker|incremental/i], ["card", /card|solitaire|poker/i], ["word", /word|typing|quiz/i], ["racing", /racing|racer|driving/i], ["snake", /snake/i], ["rpg", /rpg|roguelike|dungeon/i]];
export function genreOf(c) {
  const hay = [c.name, c.description, (c.topics || []).join(" ")].join(" ");
  for (const [g, re] of GENRE_KEYS) if (re.test(hay)) return g;
  return "other";
}
const tokens = (s) => new Set(String(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
const jaccard = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; const u = a.size + b.size - i; return u ? i / u : 0; };

/** 玩法新鲜度：和已上架游戏同类型越多越低；名称 / 简介高度相似（同一玩法）直接判重复 */
export function novelty(c, published) {
  const g = genreOf(c), same = published.filter((p) => p.genre === g).length;
  const mine = tokens(c.name + " " + c.description);
  let dup = null;
  for (const p of published) {
    const sim = jaccard(mine, tokens(p.title + " " + (p.summary || "")));
    if (sim >= 0.55 || (p.upstream && p.upstream.fullName && p.upstream.fullName.toLowerCase() === c.fullName.toLowerCase())) dup = p.slug;
  }
  return { genre: g, score: 1 / (1 + same), duplicateOf: dup, sameGenre: same };
}

/** 第一轮 */
export function firstPass(cands, published, cfg) {
  const hs = cands.map((c) => (c.velocity && c.velocity.stars7d != null ? c.velocity.stars7d : null));
  const ss = cands.map((c) => c.metrics.stars);
  return cands.map((c, i) => {
    const missing = [];
    const heat7d = percentile(hs, hs[i]); if (heat7d == null) missing.push("近7天新增star");
    const heatTot = percentile(ss, ss[i]); if (heatTot == null) missing.push("star总数");
    const itchBonus = c.itch ? Math.max(0, 1 - (c.itch.rank - 1) / 12) : null; // itch 榜单名次（只有名次，没有人数，标注清楚）
    const parts = [[heat7d, 0.7], [heatTot, 0.3]].filter((x) => x[0] != null);
    const heat = parts.length ? parts.reduce((a, [v, w]) => a + v * w, 0) / parts.reduce((a, [, w]) => a + w, 0) : null;
    const nv = novelty(c, published);
    const heatFinal = heat == null ? null : itchBonus == null ? heat : heat * 0.85 + itchBonus * 0.15;
    const w = cfg.weights;
    const num = (heatFinal == null ? 0 : heatFinal * w.heat) + nv.score * w.novelty, den = (heatFinal == null ? 0 : w.heat) + w.novelty;
    return { ...c, genre: nv.genre, noveltyInfo: nv, scores: { heat: heatFinal, heat7d, heatTotal: heatTot, itchRankScore: itchBonus, novelty: nv.score, firstPass: den ? num / den : 0 }, missing };
  }).sort((a, b) => b.scores.firstPass - a.scores.firstPass);
}

/** 第二轮：加上浏览器验收得到的可玩性和启动速度 */
export function finalScore(c, verify, cfg) {
  const w = cfg.weights, s = c.scores;
  const play = verify.playability, start = Math.max(0, Math.min(1, 1 - (verify.startupMs - 800) / (cfg.limits.startupBudgetMs - 800)));
  const parts = [[s.heat, w.heat], [play, w.playability], [start, w.startup], [s.novelty, w.novelty]].filter((p) => p[0] != null);
  const total = parts.reduce((a, [v, ww]) => a + v * ww, 0) / parts.reduce((a, [, ww]) => a + ww, 0);
  return { total: Number(total.toFixed(4)), heat: s.heat, playability: play, startup: Number(start.toFixed(3)), novelty: s.novelty, missing: c.missing };
}

export function selectionReason(c, fs) {
  const m = c.metrics, bits = [];
  bits.push(c.velocity && c.velocity.stars7d != null ? `近 7 天新增 star ${c.velocity.stars7d}${c.velocity.capped ? "+（统计被截断）" : ""}` : "近 7 天新增 star：缺失");
  bits.push(`star 总数 ${m.stars ?? "缺失"}`);
  if (c.itch) bits.push(`itch.io「开源 + 网页版」榜单第 ${c.itch.rank} 位（只有名次，没有人数）`);
  bits.push(`玩法类型 ${c.genre}，已上架同类 ${c.noveltyInfo.sameGenre} 款`);
  bits.push(`可玩性验收 ${fs.playability.toFixed(2)}，启动 ${fs.startupMs ?? "?"} ms`);
  return bits.join("；") + "。热度只在本来源候选内部比较，不代表全网排名。";
}
