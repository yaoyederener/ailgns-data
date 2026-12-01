// 状态：play/catalog.json（发布清单）和 play/control.json（开关）。都是公开的小 JSON，机器人只写这两个文件和生成的页面。
import path from "node:path";
import { readJson, writeJson, zoned, hhmm } from "./util.mjs";

export const catalogPath = (dir) => path.join(dir, "play", "catalog.json");
export const controlPath = (dir) => path.join(dir, "play", "control.json");
export const loadCatalog = (dir) => readJson(catalogPath(dir), { version: 1, games: [] });
export const loadControl = (dir) => readJson(controlPath(dir), { version: 1, paused: false, pausedReason: "", disabled: {} });
export const saveCatalog = (dir, c) => writeJson(catalogPath(dir), c);
export const saveControl = (dir, c) => writeJson(controlPath(dir), c);

/** 今天要不要跑。
 *  规则：没暂停 → 到了设定时间（且在时间窗口内；手动触发可以跳过时间窗口）→ 温哥华今天还没有任何上线记录（成功或回滚都算用掉今天的名额）。 */
export function decideRun({ now = new Date(), cfg, catalog, control, env = process.env, force = false }) {
  const z = zoned(now, cfg.schedule.timezone);
  const base = { date: z.date, time: z.time };
  if (env.ARCADE_PAUSED === "true") return { ...base, run: false, reason: "paused_env：仓库变量 ARCADE_PAUSED=true，已暂停全部自动发布" };
  if (control.paused) return { ...base, run: false, reason: "paused_file：control.json 已暂停全部自动发布" + (control.pausedReason ? "（" + control.pausedReason + "）" : "") };
  const t = hhmm(cfg.schedule.time), win = cfg.schedule.windowHours * 60;
  if (!force && (z.minutes < t || z.minutes >= t + win)) return { ...base, run: false, reason: `not_due：温哥华现在 ${z.time}，设定 ${cfg.schedule.time} 起 ${cfg.schedule.windowHours} 小时内才跑` };
  const today = (catalog.games || []).find((g) => g.date === z.date);
  if (today) return { ...base, run: false, reason: `already_today：温哥华 ${z.date} 已经处理过「${today.slug}」（${today.status}），每个自然日最多一款` };
  return { ...base, run: true, reason: "due" };
}

/** 两条 cron（UTC）：冬令时 / 夏令时各一条，到点的那条才会真跑（decideRun 看温哥华时间） */
export function cronLines(cfg, now = new Date()) {
  const target = hhmm(cfg.schedule.time), out = [], yr = now.getUTCFullYear() + 1;
  for (const mo of [0, 6]) { // 下一年的 1 月 / 7 月各取一天：夏令时 / 冬令时（BC 省的时区规则可能变，所以每次从系统时区库现算，不写死偏移）
    for (let u = 0; u < 1440; u++) {
      const t = new Date(Date.UTC(yr, mo, 15, 0, 0) + u * 60000);
      if (zoned(t, cfg.schedule.timezone).minutes === target) { out.push(`${u % 60} ${Math.floor(u / 60)} * * *`); break; }
    }
  }
  return [...new Set(out)];
}
