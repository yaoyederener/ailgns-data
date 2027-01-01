// 🚨 站长实时提醒（站长 2026-11-14 回「做」）：大奖开出、机器人断线、奖池不够发、收款钱包该清了 → 站长收件箱（小铃铛，开了通知的手机 / 电脑会弹）+ 后台工单
// 站长 2026-11-14 晚：「通过后台工单或者小铃铛站内信通知我，减少对第三方软件的依赖」→ 不发 DeBox，只走本站自己的两条路
// 只读、只发提醒：不转账、不改任何数据。同一类提醒在一段时间内只发一次（al:<类别>），情况没解决到点再催。
import { pushInbox, OWNER, OWNER_ALSO } from "./inbox.js";

// WALLET_MAX：站长 2026-12-07「以后钱包超过 1 万美金再提醒」（2026-11-16 就定过 1 万，这里一直没跟着改，还按 2,000 一天催两三次）
export const BOT_LATE_MIN = 25, WALLET_MAX = 10000, LAG_BLOCKS = 3000;

// key：哪一类；ttl：多少秒内不重复发
// quiet = true：只发小铃铛，不开工单（每天例行的提醒用，免得工单里天天多一张）
export async function alertOwner(env, kv, key, ttl, txt, link, quiet) {
  const k = "al:" + key;
  if (await kv.get(k)) return false;
  await kv.put(k, String(Date.now()), { expirationTtl: Math.max(60, Math.round(ttl)) });
  const msg = "🚨 站长提醒\n" + txt;
  await pushInbox(kv, OWNER, "sys", msg, link || "#/inbox").catch(() => {});
  for (const x of OWNER_ALSO) await pushInbox(kv, x, "sys", msg, link || "#/inbox").catch(() => {}); // 抄送站长手机上的钱包
  if (!quiet) await sysTicket(kv, msg, key).catch(() => {});
  return true;
}
// 后台工单里开一张「系统」单（和 Gas 看门狗同一套）：断线、奖池不够是 0 级（最急），其余 1 级
const KIND = { gpt: [1, "客服", "GPT 账户用不了"], jackpot: [1, "预言家", "大奖开出"], pool: [0, "资金", "奖池不够发"], wallet: [1, "资金", "收款钱包该清"], bot: [0, "系统", "机器人断线"], lag: [1, "系统", "成交通知落后"], mm: [1, "系统", "做市机器人没挂单"], node: [1, "系统", "自建节点落后"], hk: [1, "系统", "香港机流量"], hk85: [0, "系统", "香港机流量快用完"], lpmatch: [1, "LP拼车", "LP拼车到点提醒"] };
async function sysTicket(kv, txt, key) {
  const k = KIND[String(key).split(":")[0]] || [1, "系统", "站长提醒"];
  const id = Number((await kv.get("tk:seq")) || "0") + 1;
  await kv.put("tk:seq", String(id));
  await kv.put("tk:" + id, JSON.stringify({ id, a: "system", txt, n: 0, t: Date.now(), st: "new", note: "", tri: { ok: true, lv: k[0], cat: k[1], topic: k[2], why: "系统自动", dup: 0, ai: false } }), { expirationTtl: 180 * 86400 });
  await kv.put("tk:list", JSON.stringify(((await kv.get("tk:list", "json")) || []).concat(id).slice(-1000)));
  return id;
}

// ---- 各类提醒的判断：只算，不发（方便测试）；返回 [类别, 多久不重复(秒), 文字, 链接] 或 null ----
const n0 = (v) => Math.round(v).toLocaleString("en-US");
/* ⑥ 官方做市机器人没挂单（站长 2026-11-17「加提醒」：那天链变慢，机器人停了 80 分钟，站长自己来问才知道）。
   x = { mins 连续多少分钟盘口上没有它的买单, slow 链是不是变慢了, per 最近每个块几秒, dai 做市钱包里的 DAI }
   钱包里不到 MM_MIN_DAI：本来就挂不了单（站长把钱转走了），不提醒。链慢：机器人在自动等，只告知、不用处理，1 小时提一次；链正常却没单：多半停机了，半小时催一次 */
export const MM_IDLE_MIN = 10, MM_MIN_DAI = 25;
export function mmAlert(x) {
  if (!x || !(x.mins >= MM_IDLE_MIN) || !(x.dai >= MM_MIN_DAI)) return null;
  const m = Math.round(x.mins), money = "钱都在做市钱包里（约 " + n0(x.dai) + " DAI），没有丢。";
  if (x.slow) return ["mm:slow", 3600, "🤖 官方做市机器人已经 " + m + " 分钟没有挂买单。\n原因：链变慢了（最近每个块约 " + Math.round(x.per) + " 秒，平时 1 秒）。机器人在自动等，链恢复后会自己继续挂单，现在不用处理。\n" + money, "#/partner"];
  return ["mm:down", 1800, "🤖 官方做市机器人已经 " + m + " 分钟没有挂买单，而链是正常的 → 多半是机器人停机了。\n" + money + "\n请告诉技术人员去看一下。", "#/partner"];
}
/* ⑦ 自建备用节点落后 / 降级 / 连不上 / 版本落后 / 磁盘告急（2026-12-22 升级直读 /healthz 真实本地 geth 状态，绝不被公网代理兜底蒙蔽）
   全站默认均走官方节点，本站节点仅作备份；连续 NODE_BAD_MIN 分钟异常则发站内小铃铛 + 工单提醒站长 */
export const NODE_BAD_MIN = 15, NODE_LAG_BLOCKS = 120, NODE_DISK_WARN = 85;
export function nodeAlert(x) {
  if (!x || !(x.mins >= NODE_BAD_MIN)) return null;
  const m = Math.round(x.mins);
  const why = x.reason || (x.behind == null ? "连不上" : "比官方节点落后约 " + n0(x.behind) + " 个块");
  return ["node", 6 * 3600, "🖥 本站自建备用节点已经 " + m + " 分钟异常（" + why + "）。\n全站默认已走官方节点，客户与核心业务不受影响；只是少了一条备用线路。\n请及时排查服务器上的自建节点。", "#/partner"];
}
export function nodeExtraAlerts(x) {
  const out = [];
  if (!x) return out;
  if (x.verMismatch && x.pubTag && x.localTag) {
    out.push(["node:ver:" + x.pubTag, 12 * 3600, "🆕 Anubis 官方节点已升级至 " + x.pubTag + "，本站自建备用节点仍为 " + x.localTag + "。\n全站默认已走官方节点，客户不受影响；请尽快升级自建备用节点，避免后续硬分叉停更。", "#/partner"]);
  }
  if (x.diskPct != null && x.diskPct >= NODE_DISK_WARN) {
    out.push(["node:disk", 12 * 3600, "💾 本站自建备用节点数据盘已用 " + x.diskPct + "%（仅剩约 " + (x.diskAvailGb != null ? x.diskAvailGb : "?") + " GB）。\n全站默认已走官方节点，客户不受影响；请尽快清理旧数据或扩容，防止自建节点爆盘停机。", "#/partner"]);
  }
  return out;
}
/* ⑨ 香港机本月流量（2026-12-06 搬到大机器后加，站长「现在做」）：用到 70%、85% 各提醒一次，一个计费月里每条线只提一次（85% 那条在工单里是 0 级，最急）。
   u = 香港机每 5 分钟写的 https://ailgns.dev/hk/usage.json（后台面板顺手读进 ptn:res2 的 hkUse）：
       { cycle 这一期 "2026-12", start 这一期从哪一秒算起, reset 哪一秒清零, used 已用字节（进 + 出）, quota 每月额度字节, at 机器写它的时间（秒） }
   读不到（还没装 / 一时连不上）：不提。数据超过 HK_STALE_H 小时没更新：提一次「记录停了」，7 天内不重复。
   用满 100% DMIT 会停网（Suspend when Exceeded），大陆客户就打不开了，所以宁可早提 */
export const HK_WARN = 0.7, HK_HIGH = 0.85, HK_STALE_H = 24;
export function hkTrafficAlert(u, now) {
  if (!u || !(u.quota > 0) || !(u.used >= 0) || !(u.at > 0)) return null;
  const t = now / 1000, gb = (b) => n0(b / 1e9), pct = u.used / u.quota;
  if (t - u.at > HK_STALE_H * 3600) return ["hk:rec", 7 * 86400, "📶 香港机的流量记录已经 " + Math.round((t - u.at) / 3600) + " 小时没更新，「流量快用完」的提醒现在看不到数。\n网站本身不受影响。请告诉技术人员去看一下服务器上的记录小程序。", "#/partner"];
  if (!(pct >= HK_WARN)) return null;
  const days = u.reset > t ? Math.ceil((u.reset - t) / 86400) : 0, span = u.reset - u.start, gone = t - u.start;
  let line = "离每月清零还有 " + days + " 天。", over = false;
  if (span > 0 && gone >= 86400 && gone < span) { // 这一期过了不到一天：算不准，不估
    const end = (u.used / gone) * span; over = end >= u.quota;
    line += "照这个月的平均速度，到清零那天大约用到 " + gb(end) + " GB（" + Math.round((end / u.quota) * 100) + "%）" + (over ? "，撑不到清零。" : "，撑得到清零。");
  }
  const head = "（" + gb(u.used) + " / " + gb(u.quota) + " GB）。\n" + line + "\n用满 100% 机器会被停网，大陆客户就打不开网站了。\n";
  if (pct >= HK_HIGH) return ["hk85:" + u.cycle, 35 * 86400, "📶 香港机本月流量已经用到 " + Math.floor(pct * 100) + "%" + head + "请现在就告诉技术人员处理：到 DMIT 后台加流量，或者先把视频、图片这类大流量挪走。", "#/partner"];
  return ["hk:70:" + u.cycle, 35 * 86400, "📶 香港机本月流量用到 " + Math.floor(pct * 100) + "%" + head + (over ? "请告诉技术人员提前安排（加流量，或者减少走香港的大文件）。" : "现在还不用动，到 85% 会再提醒一次。"), "#/partner"];
}
/* ⑧ 创世域名分红奖池：每天提醒站长往里转钱（站长 2026-11-23：「每日提醒我往里面转钱」）。
   g = 后台「资金一览」里创世那一行（lib/partner.js genFund）；bjHour = 北京时间几点；day = 北京日期。
   每天一次（类别里带日期），上午 GEN_HOUR 点以后才发、夜里不发；余额读不到那一轮不发 */
export const GEN_HOUR = 10;
export function genAlert(g, bjHour, day) {
  if (!g || g.bal == null || !(bjHour >= GEN_HOUR && bjHour < 23)) return null;
  const sign = g.w == null ? "" : "\n签到：今天 " + g.td + " 个钱包，这一轮累计 " + g.w + " 个钱包、" + n0(g.t) + " 张票。";
  if (!(g.left > 0)) return ["gen:" + day, 30 * 3600, "🎁 创世域名分红奖池已经满 " + n0(g.goal) + " DAI（现在 " + n0(g.bal) + " DAI），可以发放了。" + sign + "\n发放还要技术人员手动安排，请告诉技术人员。", "#/partner"];
  return ["gen:" + day, 30 * 3600, "🎁 创世域名分红奖池 · 今天记得转钱\n奖池现在 " + n0(g.bal) + " DAI，满 " + n0(g.goal) + " 发放一次，还差 " + n0(g.left) + " DAI。" + sign +
    (g.yDai != null ? "\n参考：昨天域名卖了 " + n0(g.yN) + " 个，收入 " + n0(g.yDai) + " DAI。" : "") +
    "\n做法：后台「资金一览」→ 创世域名分红奖池 → 复制地址 → 钱包里转 DAI（Anubis 链）。", "#/partner"];
}
// ① 大奖开出：o = /api/oracle 的返回
export function jackpotAlert(o) {
  const r = (o && o.drawing && o.drawing.res) || null;
  const w = r && r.jackpot && r.jackpot.winners;
  if (!w || !w.length) return null;
  return ["jackpot:" + r.day, 4 * 86400, "🎉 大奖开出了：" + r.day + " 神算子被 " + w.map((x) => x.name).join("、") + " 猜中，每人 " + (r.jackpot.eachAil ? r.jackpot.eachAil.toFixed(4) + " AiLGNS（≈ " + n0(r.jackpot.each) + " DAI）" : n0(r.jackpot.each) + " DAI") +
    "。\n接下来：中奖人烧名字 + 到 DeBox 宣告 → 你在工单后台「🏆 预言家中奖待认证」点「通过」→ 机器人自动发。先看一眼奖池钱包够不够。", "#/oracle"];
}
// ② 每日预言家奖池不够发：还没发的奖（按 AiLGNS 算）比奖池钱包里的多
export function dailyPoolAlert(o) {
  const f = o && o.funds, pays = (o && o.pays) || [];
  if (!f) return null;
  const due = pays.filter((x) => x && !x.tx && x.st !== "paid" && x.st !== "forfeit" && !x.forfeit);
  const need = due.reduce((t, x) => t + Number(x.ail || 0), 0);
  if (!(need > 0)) return null;
  const px = (f.otc && f.otc.px) || f.px || 0, wAil = Number(f.wAil !== undefined ? f.wAil : f.ail || 0), wDai = Number(f.wDai !== undefined ? f.wDai : f.dai || 0), have = wAil + (px ? wDai / px : 0); /* 用钱包实际余额比（funds.ail / dai 已经扣掉了欠的） */
  if (have >= need) return null;
  return ["pool:daily", 6 * 3600, "💰 每日预言家奖池不够发：还有 " + due.length + " 笔奖没发，共要 " + need.toFixed(4) + " AiLGNS，奖池钱包折合只有 " + have.toFixed(4) + " AiLGNS（" + wAil.toFixed(4) + " AiLGNS + " + n0(wDai) + " DAI），差 " + (need - have).toFixed(4) + " AiLGNS。\n补法：往奖池钱包 " + (f.wallet || "0xd69f…dba4") + " 转 AiLGNS 或 DAI（Anubis 链）。", "#/scan/" + (f.wallet || "")];
}
// ③ 极速预言家奖池不够发：这一期押得最多的那个数字如果开出来，要发的钱比奖池钱包（加上在路上的）多
export function fastPoolAlert(f) {
  if (!f || !f.v2 || !f.res || !Array.isArray(f.by)) return null;
  const top = Math.max.apply(null, f.by.map((x) => Number(x) || 0)), need = f.need != null ? Number(f.need) : top * (Number(f.payx) || 1.9), /* 猜中每张发多少跟着规则走（1.9 或 9.5） */ have = Number(f.res.dai || 0) + Number(f.transit || 0);
  if (!(need > 0) || have >= need) return null;
  return ["pool:fast", 3600, "⚡ 极速预言家奖池可能不够发：这一期最热的数字押了 " + top + " 张，开出来要发 " + n0(need) + " DAI，奖池钱包只有 " + n0(have) + " DAI（含在路上的），差 " + n0(need - have) + " DAI。\n补法：往极速奖池钱包 " + (f.pool || "") + " 转 DAI（Anubis 链），随时可以手动加。", "#/fast"];
}
// ④ 收款钱包该清了：ail / dai = 钱包余额，px = AiLGNS 现价；bjHour = 北京时间几点（夜里不催）；cnhReservedDai / cnhReservedAil = 主钱包内待归集 CNH 客户本金；cnhCheckOk = 在途核验是否成功（false 时 fail-closed 暂停催转）
export function walletAlert(ail, dai, px, bjHour, cnhReservedDai, cnhCheckOk = false, cnhReservedAil = 0) {
  if (cnhCheckOk !== true) return null; // 未明确通过 CNH 在途核验时一律 fail-closed 暂停催转，严防误把客户本金当作可清利润转冷钱包
  const cnhResDai = Math.max(0, Number(cnhReservedDai || 0));
  const cnhResAil = Math.max(0, Number(cnhReservedAil || 0));
  const freeDai = Math.max(0, Number(dai || 0) - cnhResDai);
  const freeAil = Math.max(0, Number(ail || 0) - cnhResAil);
  const total = freeAil * Number(px || 0) + freeDai;
  if (!(total > WALLET_MAX) || bjHour < 8 || bjHour >= 23) return null;
  const cnhParts = [];
  if (cnhResDai > 0) cnhParts.push(n0(cnhResDai) + " DAI");
  if (cnhResAil > 0) cnhParts.push(cnhResAil.toFixed(4) + " AiLGNS");
  const cnhTip = cnhParts.length ? "（已自动扣除待归集 CNH 客户本金 " + cnhParts.join(" + ") + "，转冷钱包时千万不要动用这部分客户本金）" : "";
  return ["wallet", 12 * 3600, "👛 收款钱包该清了：谷歌社交账号钱包可清余额现在约合 " + n0(total) + " DAI（可清 " + freeAil.toFixed(4) + " AiLGNS + 可清 " + n0(freeDai) + " DAI），超过 " + n0(WALLET_MAX) + "。" + cnhTip + "\n做法：钱包 → 转账 → 选 AiLGNS → 转到冷钱包；DAI 留够「正在转进极速奖池」与待归集 CNH 本金部分，再留 2 DAI 当 Gas。", "#/funds"];
}
// ⑤ 机器人断线：hb = 上一次跑完一轮的时间（毫秒）
export function botAlert(hb, now) {
  if (!hb) return null;
  const min = Math.floor((now - hb) / 60000);
  if (min < BOT_LATE_MIN) return null;
  return ["bot", 3600, "🤖 机器人断线了：已经 " + min + " 分钟没跑完一轮（平时每 5 分钟一轮）。这期间成交通知、群播报、退款、发奖都会停。\n先看 GitHub 上 monita 仓库的 Actions 有没有在跑；看不懂就把这条截图发给 Claude。", "#/inbox"];
}
// ⑥ 成交通知落后：status = otc-watch 每个市场的进度
export function lagAlert(status) {
  const bad = Object.keys(status || {}).filter((k) => status[k] && status[k].behind > LAG_BLOCKS);
  if (!bad.length) return null;
  const worst = Math.max.apply(null, bad.map((k) => status[k].behind));
  return ["lag", 2 * 3600, "📨 成交通知落后了：" + bad.join("、") + " 市场落后约 " + Math.round(worst / 60) + " 分钟（" + worst + " 个区块），客户的成交提醒会迟到。系统在自己一段段补，持续一小时以上不见好再找 Claude。", "#/inbox"];
}

// 🐕 看门狗：机器人自己死了就没人调巡检接口，所以挂在访客最常打的价格接口上（缓存没命中时才跑，再加每个实例 2 分钟一次）
let wdAt = 0;
export async function watchdog(env) {
  const now = Date.now();
  if (now - wdAt < 120000) return;
  wdAt = now;
  const kv = env && env.TEAM_KV; if (!kv) return;
  const a = botAlert(Number(await kv.get("hb:watch")) || 0, now);
  if (a) await alertOwner(env, kv, a[0], a[1], a[2], a[3]);
}

// ⑩ LP 拼车全自动到点叫醒哨兵（2026-12-14）：纯只读计算，按「第 1 / 2 / 3 / 4 步」数字编号提醒站长该点哪一步
//    返回 Array<[key, ttlSec, text, link, quiet]>
export function lpmatchAlerts(snap, nowMs) {
  if (!snap || !snap.vault) return [];
  const out = [];
  const now = Number(nowMs) || Date.now();
  const bjHr = new Date(now + 8 * 3600e3).getUTCHours();
  const daytime = bjHr >= 8 && bjHr < 23;
  const f4 = (v) => (Number(v) || 0).toFixed(4).replace(/\.?0+$/, "") || "0";

  if ((snap.pendRefundCount || 0) > 0 && (snap.anyProcessingOrExpired || daytime)) {
    out.push([
      "lpmatch:step1",
      6 * 3600,
      "🤝 LP 拼车【第 1 步 · 待核验退款】：当前有 " + snap.pendRefundCount + " 笔待退单等待安全核验。\n👉 打开 #/lpmatch/admin 点亮灯的「第 1 步」，通过链上核验后一键批量退回。",
      "#/lpmatch/admin",
      true
    ]);
  }

  if (Array.isArray(snap.launchReadyBatches) && snap.launchReadyBatches.length > 0) {
    const names = snap.launchReadyBatches.map((b) => b.title || b.id).join("、");
    out.push([
      "lpmatch:step2:" + snap.launchReadyBatches.map((b) => b.id).join(","),
      6 * 3600,
      "🚀 LP 拼车【第 2 步 · 待确认发车】：期次 " + names + " 已到发车时间且退款队列已清。\n👉 打开 #/lpmatch/admin 核对配平额度后点「第 2 步：一键发车上池」。",
      "#/lpmatch/admin",
      false
    ]);
  }

  if (snap.chainOk !== false) {
    if ((snap.readyLockAmt || 0) > 0.0001) {
      out.push([
        "lpmatch:step3:unlock",
        4 * 3600,
        "🎉 LP 拼车【第 3 步 · 涡轮已到期】：24 小时涡轮可解锁约 " + f4(snap.readyLockAmt) + " AiLGNS。\n👉 打开 #/lpmatch/admin 点亮灯的「第 3 步：一键解锁并 541 分账」。",
        "#/lpmatch/admin",
        false
      ]);
    } else if ((snap.turbClaimed || 0) > 0.0001) {
      out.push([
        "lpmatch:step3:activate",
        4 * 3600,
        "🌀 LP 拼车【第 3 步 · 待激活涡轮】：专户有约 " + f4(snap.turbClaimed) + " AiLGNS 排放待激活。\n👉 打开 #/lpmatch/admin 点亮灯的「第 3 步：一键垫 DAI 激活涡轮」（激活 24h 后再通知分账）。",
        "#/lpmatch/admin",
        true
      ]);
    } else if ((snap.settleDueCount || 0) > 0 && ((snap.pendGlgns || 0) + (snap.pendLgns || 0)) > 0.0001 && daytime) {
      const totP = (snap.pendGlgns || 0) + (snap.pendLgns || 0);
      out.push([
        "lpmatch:step3:claim",
        6 * 3600,
        "🌾 LP 拼车【第 3 步 · 3 天结息日到了】：官方池子待领约 " + f4(totP) + " AiLGNS。\n👉 打开 #/lpmatch/admin 点亮灯的「第 3 步：一键领取双池排放」。",
        "#/lpmatch/admin",
        false
      ]);
    }
  }

  if ((snap.stuckBroadcastCount || 0) > 0 || (snap.stuckPreparedReinvCount || 0) > 0 || (snap.stuckExitOpCount || 0) > 0 || (snap.stuckPreparedJoinCount || 0) > 0) {
    const parts = [];
    if ((snap.stuckBroadcastCount || 0) > 0) parts.push(snap.stuckBroadcastCount + " 笔已广播待核销退币/打款单");
    if ((snap.stuckPreparedReinvCount || 0) > 0) parts.push(snap.stuckPreparedReinvCount + " 笔中断的准备态复投单");
    if ((snap.stuckExitOpCount || 0) > 0) parts.push(snap.stuckExitOpCount + " 笔超时未完成的拆池退出操作");
    if ((snap.stuckPreparedJoinCount || 0) > 0) parts.push(snap.stuckPreparedJoinCount + " 笔超时未封口的入账暂存单");
    out.push([
      "lpmatch:stuck",
      2 * 3600,
      "🚨 LP 拼车【优先恢复提醒】：检测到 " + parts.join(" + ") + " 尚未完成最终落账。\n👉 打开 #/lpmatch/admin 顶部红色提示框，点「一键核销 / 查核解锁 / 修复复投 / 扫描补录」即可处理（绝不要重发！）。",
      "#/lpmatch/admin",
      false
    ]);
  }

  if ((snap.pendPayoutCount || 0) > 0 && daytime) {
    out.push([
      "lpmatch:step4",
      6 * 3600,
      "💸 LP 拼车【第 4 步 · 待核验打款】：有 " + snap.pendPayoutCount + " 笔客户分红/到期本金待发放。\n👉 打开 #/lpmatch/admin 点亮灯的「第 4 步」，经防盗与链上校验后一键批量发放。",
      "#/lpmatch/admin",
      true
    ]);
  }

  return out;
}
