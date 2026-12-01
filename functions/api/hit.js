// 访问统计打点（网页用 sendBeacon 发过来）：POST ?e=v（打开网站）/ v1（今天第一次打开）/ q_<页面>（查了一个地址）
// a1（今天第一次从手机桌面图标打开）/ an（这台手机第一次从桌面图标打开 = 新装）/ gd（安装教程点了「加好了」）
import { bump } from "../../lib/stats.js";

const EVENTS = new Set(["v", "v1", "q_member", "q_wallet", "q_team", "q_growth", "q_tree", "q_upline", "q_trades", "a1", "an", "gd", "swp", "swp1", "swp2"]);

export async function onRequestPost(ctx) {
  const e = new URL(ctx.request.url).searchParams.get("e") || "";
  if (/^g_[a-z0-9]{1,12}$/.test(e)) bump(ctx, e); // 🎮 游戏打开次数
  if (/^ax[onrp]_[a-z0-9]{3,12}$/.test(e)) bump(ctx, e); // 🎮 每日开源小游戏（/arcade/）：axo 入口 / axp 点了开始玩 / axn 新访客 / axr 回访；_ 后面是页面代号（hub 或游戏的 10 位代号），只记次数
  if (/^u_[a-z0-9]{1,12}$/.test(e)) bump(ctx, e); // 📈 产品使用人数：一台设备一天打开某个产品记 1 次（app.js prodHit；后台「产品使用排行」）
  if (EVENTS.has(e)) {
    if (e === "v" || e === "v1") { bump(ctx, "pv"); bump(ctx, "m" + Math.floor((Date.now() + 8 * 3600e3) % 86400e3 / 300e3)); } // 每 5 分钟一个桶（北京时间当天第几个 5 分钟），算「同时在线」
    if (e === "v1") bump(ctx, "uv");
    if (e.startsWith("q_")) bump(ctx, e);
    if (e === "a1") bump(ctx, "app_uv");
    if (e === "an") bump(ctx, "app_new");
    if (e === "gd") bump(ctx, "app_guide");
    if (e.startsWith("swp")) bump(ctx, e); // ⚡ 闪兑：swp 打开页面 / swp1 走完第 1 步 / swp2 换成功
  }
  return new Response(null, { status: 204 });
}
