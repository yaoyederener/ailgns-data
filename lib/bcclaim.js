// 群播报里的「福利与催领奖」一段（2026-12-22 升级方案 A：同步接入幸运随机空投、修正预测入口、过滤官方内部专户）
// 只列还要中奖人自己动手的：预言家/历史周榜 wait/say，幸运随机空投 up/bad（且未过期）；等审核、等机器人转账的不催。
import { ADDRESSES } from "./addresses.js";

const bare = (n) => String(n || "").replace(/\.(ailgns|lgns)$/i, "").trim();
const sh = (a) => { const s = String(a || ""); return /^0x[0-9a-f]{40}$/i.test(s) ? s.slice(0, 6) + "…" + s.slice(-4) : s; };
const bjMD = (t) => { const d = new Date(t + 8 * 3600e3); return (d.getUTCMonth() + 1) + "-" + d.getUTCDate() + " " + d.getUTCHours() + ":" + String(d.getUTCMinutes()).padStart(2, "0"); };
const SHOW = 6; // 一种奖最多点 6 个名字，多的写「等 N 人」
const OWN_SET = new Set(ADDRESSES.filter((x) => x && x.a).map((x) => String(x.a).toLowerCase()));
const isOwnRec = (x) => {
  const addr = String((x && (x.a || x.addr || x.wallet)) || "").toLowerCase();
  if (addr && OWN_SET.has(addr)) return true;
  const nm = bare(x && x.name);
  return /^(官方撮合|官方做市|官方专户|平台钱包|奖池钱包)/.test(nm);
};

function line(title, link, pays, now) {
  const todo = (Array.isArray(pays) ? pays : []).filter((x) => {
    if (!x || !(x.st === "wait" || x.st === "say") || !x.name) return false;
    if (isOwnRec(x)) return false;
    const due = Number(x.due) || 0;
    if (due > 0 && due <= now) return false; // 已过期的不再催领
    return true;
  });
  const names = [...new Set(todo.map((x) => bare(x.name)).filter(Boolean))];
  if (!names.length) return "";
  const dues = todo.map((x) => Number(x.due) || 0).filter((t) => t > now).sort((a, b) => a - b);
  return "· " + title + "：" + names.slice(0, SHOW).join("、") + (names.length > SHOW ? " 等 " + names.length + " 人" : "") +
    (dues.length ? "（" + bjMD(dues[0]) + " 截止）" : "") + " 👉 " + link;
}

function luckyLine(draws, now) {
  const todo = [];
  for (const d of (Array.isArray(draws) ? draws : [])) {
    if (!d || d.st !== "drawn" || !Array.isArray(d.list)) continue;
    const due = Number(d.due) || 0;
    if (due > 0 && due <= now) continue;
    for (const x of d.list) {
      if (!x || !(x.st === "up" || x.st === "bad")) continue;
      if (isOwnRec(x)) continue;
      const label = bare(x.name || x.primary) || sh(x.a);
      if (label) todo.push({ label, due });
    }
  }
  const names = [...new Set(todo.map((x) => x.label))];
  if (!names.length) return "";
  const dues = todo.map((x) => x.due).filter((t) => t > now).sort((a, b) => a - b);
  return "· 幸运随机空投：" + names.slice(0, SHOW).join("、") + (names.length > SHOW ? " 等 " + names.length + " 人" : "") +
    (dues.length ? "（" + bjMD(dues[0]) + " 截止）" : "") + " 👉 ☰ 更多 → 发奖活动 → 随机空投";
}

export function claimLines(orPays, wkPays, now = Date.now(), luckyDraws = []) {
  const ls = [
    line("每日预测", "☰ 更多 → 发奖活动 → 预测", orPays, now),
    luckyLine(luckyDraws, now),
    line("历史周榜尾单", "☰ 更多 → 荣耀榜（或站内信中奖提醒）", wkPays, now),
  ].filter(Boolean);
  if (ls.length) {
    return ["🎁 福利与催领奖（中奖请在截止前自助领，过期算放弃）："]
      .concat(ls)
      .concat(["✨ 还没参与的朋友：点「☰ 更多 → 发奖活动」免费 0 Gas 登记随机空投 / 持创世域名免费猜预测！"]);
  }
  return [
    "🎁 福利与领奖指南：点「☰ 更多 → 发奖活动」免费 0 Gas 登记幸运随机空投（满 100 DAI 自动抽锦鲤）/ 持创世域名免费猜预测赢大奖池！",
  ];
}
