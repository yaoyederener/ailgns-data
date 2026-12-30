// 🔔 整点闹钟（站长 2026-12-30：「你怎么还要让我装闹钟呢」）。不另装程序，借现成的动静，到点顺手敲一下 bondauto.js 的 tick：
//   主力：代注册 / 代烧机器人就在我们自己的服务器上，每几秒来网站看一次待办（functions/api/reg-order.js、burn-order.js）
//   替补（spare）：有客户开着盘口，每几秒来读一次（functions/api/book.js）——机器人正忙、服务器断了，也有人敲
// 谁主谁替、一场最多敲几下、放哪几笔，都由 tick 自己定；这里只管「什么时候该敲」。出错不影响借用的那个接口。
import { open, tick } from "./bondauto.js";
const HOUR = 3600e3;
let last = 0, hour = 0;
export function bell(ctx, spare) {
  try {
    // 回了话以后，后台最多还能再干 30 秒：整点前 14 秒才开始敲，干到整点后 10 秒也够
    const now = Date.now(), H = Math.round(now / HOUR) * HOUR, d = now - H, near = d > -14e3 && d < 3e3;
    if (spare ? !near || hour === H : !near && now - last < 55e3 && !(d > 9e3 && last < H + 9e3)) return; // 平时一分钟看一次；整点后 9 秒马上看结果
    if (spare) hour = H; else last = now;
    ctx.waitUntil(open(ctx.env).then((db) => db && tick(ctx, db)).catch(() => {}));
  } catch (e) {}
}
