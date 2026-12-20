// 🔮 预言家 DeBox 通知（otc-watch 每 5 分钟顺手调一次）：
// ① 揭晓结果：22:00 揭晓窗口结束后，算出结果，推送给关注机器人的人 + 营销群；获奖的人（绑定过钱包的）再单独私信
// ② 每天提醒：北京时间 12 点、20 点各一次，提醒免费参与（只在当天有揭晓时发）
import { reviewerOf } from "./reviewers.js";
import { sendDebox, sendDeboxFans } from "./debox.js";
import { pushInbox, pushMany } from "./inbox.js";
import { guessesOf, fmtP, DEC4_FROM, otcHi } from "./oracle.js";
import { openRound, prevDay, drawStart, settle, heldNow, bjDay, FIRST_DAY, CLOSEST, SECOND, BURN_FROM, BURN_DAYS, jpNewOnly, needCount, NAME_PRICE, DAILY_FROM, DAILY_OFF_FROM, dailyOn, jackpotOnly, DAILY_PRIZE, DAILY_TOP, DAILY_COOL_DAYS, decOf } from "./oracle.js";
import { ensureWeek } from "./cred.js";

const URL_OR = "https://ailgns.dev";
const p3 = (m, r) => { const s = (r && r.sc) || 1000; return (m / s).toFixed(s === 10000 ? 4 : 3); }; // r = 开奖结果：老结果 3 位，11-16 起 4 位
const dayCn = (d) => Number(d.slice(5, 7)) + "月" + Number(d.slice(8, 10)) + "日";
const n0 = (v) => String(Math.floor(v));

function resultText(r, pot) {
  const L = ["🔮 AiLGNS 每日预言家 · " + dayCn(r.day) + " 揭晓结果", "", "📈 揭晓价：" + p3(r.px, r) + " DAI（链上随机一刻，区块 #" + r.block + "）"];
  const jw = r.jackpot.winners, A = (amt, ail) => (ail ? ail.toFixed(4) + " AiLGNS（≈ " + amt + " DAI）" : amt + " DAI"); // 奖金只发 AiLGNS
  const jpOnlyDay = !!(r.jackpotOnly || jackpotOnly(r.day));
  L.push(jw.length ? "🔮 神算子：" + jw.map((w) => w.name).join("、") + " 猜中 " + decOf(r.day) + " 位小数！每人 " + A(r.jackpot.each, r.jackpot.eachAil) + " 🎉" : jpOnlyDay ? "🔮 神算子：没人完全猜中，奖金 100% 留在奖池继续滚大！" : "🔮 神算子：没人猜中，奖池继续滚！");
  if (r.closest) L.push("👁 天眼通（最接近）：" + r.closest.name + "，预测 " + p3(r.closest.p, r) + "（差 " + p3(r.closest.diff, r) + "）→ " + A(r.closest.amt, r.closest.ail));
  if (r.second) L.push("🌿 地灵通（次接近）：" + r.second.name + "，预测 " + p3(r.second.p, r) + "（差 " + p3(r.second.diff, r) + "）→ " + A(r.second.amt, r.second.ail));
  if (r.daily && r.daily.length) L.push("🎯 每日前三（离揭晓价最近）：" + r.daily.map((w) => w.name + "（差 " + p3(w.diff, r) + "）" + A(w.amt, w.ail)).join("、"));
  if (r.kings && r.kings.length) L.push("💰 贡献王：" + r.kings.map((k) => k.name + " " + A(k.amt, k.ail)).join("、"));
  const hasWinner = !!(jw.length || r.closest || r.second || (r.daily && r.daily.length) || (r.kings && r.kings.length));
  if (!r.n) L.push("这一期没人参加。");
  else if (!hasWinner) L.push("", "👥 本期 " + r.n + " 人参加，共 " + r.guesses + " 个预测", jpOnlyDay ? "💰 本期无人完全猜中，已取消每日 20 DAI 安慰奖，100% 奖金留在奖池持续滚大！" : "💰 本期无人中奖，奖金留在奖池滚入下一期！");
  else L.push("", "👥 本期 " + r.n + " 人参加，共 " + r.guesses + " 个预测", r.day >= BURN_FROM ? (jpOnlyDay ? "🔥 获奖人 " + BURN_DAYS + " 天内打开 https://ailgns.dev（顶部「预测 → 领奖卡」）用中奖钱包新注册并销毁价值不低于奖金 30% 的 .ailgns 名字并完成领奖审核，机器人核对后奖金以 AiLGNS 自动发到钱包；" + BURN_DAYS + " 天未完成视为放弃" : "🔥 获奖人 " + BURN_DAYS + " 天内打开 https://ailgns.dev（顶部「预测 → 领奖卡」）销毁 1 枚创世名，机器人核对后奖金以 AiLGNS 自动发到钱包；" + BURN_DAYS + " 天不烧视为放弃") : "💸 奖金以 AiLGNS 从奖池钱包自动发到获奖钱包（几分钟内），链上可查");
  L.push("", "🎯 下一期奖池 ≈ " + n0(pot) + " DAI（以 AiLGNS 发放），免费参与，只花约 0.001 DAI 的 Gas 👉 " + URL_OR);
  return L.join("\n");
}
function remindText(day, pot, h) {
  if (jackpotOnly(day)) return ["🔮 AiLGNS 每日预言家 · " + dayCn(day) + " 今晚揭晓", "",
    "🎯 超级大奖池 ≈ " + n0(pot) + " DAI（奖金全部以 AiLGNS 发放）", "🔮 唯一大奖 · 神算子（" + decOf(day) + " 位小数全猜中）100% 平分整个大奖池", "🔥 已取消每日 20 DAI 安慰奖，无人完全猜中则 100% 留在奖池持续滚大", "",
    "✅ 免费参与，只花约 0.001 DAI 的 Gas", "⏰ 下午 3 点封卷，晚上 9–10 点随机一刻揭晓", "👉 " + URL_OR].join("\n");
  if (dailyOn(day)) return ["🔮 AiLGNS 每日预言家 · " + dayCn(day) + " 今晚揭晓", "",
    "🎯 奖池 ≈ " + n0(pot) + " DAI（奖金全部以 AiLGNS 发放）", "🔮 神算子（" + decOf(day) + " 位小数全猜中）平分整个大奖池", "🎯 每日前三：离揭晓价最近的 " + DAILY_TOP + " 个人各 " + DAILY_PRIZE + " DAI，天天发（从奖池里出）", "",
    "✅ 免费参与，只花约 0.001 DAI 的 Gas", "⏰ 下午 3 点封卷，晚上 9–10 点随机一刻揭晓", "👉 " + URL_OR].join("\n");
  return ["🔮 AiLGNS 每日预言家 · " + dayCn(day) + (h >= 20 ? " 今晚揭晓，马上截止！" : " 今晚揭晓"), "",
    "🎯 奖池 ≈ " + n0(pot) + " DAI（奖金全部以 AiLGNS 发放）", "🔮 神算子（" + decOf(day) + " 位小数全猜中）≈ " + n0(pot * 0.85) + " DAI", "👁 天眼通（最接近）≈ " + n0(pot * CLOSEST) + " DAI", "🌿 地灵通（次接近）≈ " + n0(pot * SECOND) + " DAI", "⚡ 有人完全猜中那天才发奖，没人猜中奖池继续滚大", "",
    "✅ 免费参与，不花钱、不花 Gas，只需钱包签名", "⏰ 晚上 9 点截止，9–10 点随机一刻揭晓", "👉 " + URL_OR].join("\n");
}
async function dmWinner(env, kv, w, text, link) {
  await pushInbox(kv, w.a, "oracle", text, link || "#/oracle").catch(() => {}); // 🔔 站内信
  const users = (await kv.get("dbx:a:" + w.a, "json")) || [];
  for (const u of users) await sendDebox(env, u, text, "private").catch(() => {});
}

const ANN2_FROM = "2026-11-17"; // 这一天起用分段记号（见下面「① 揭晓结果」）
export async function oracleNotify(env, kv, gids) {
  const now = Date.now(), out = {}, round = openRound(now), drawing = prevDay(round);
  const blast = async (text) => {
    await sendDeboxFans(env, gids[0], text).catch((e) => { out.fansErr = String(e.message || e).slice(0, 100); });
    let ok = 0;
    for (const g of gids) { try { await sendDebox(env, g, text, "group"); ok++; } catch (e) { out.groupErr = String((e && e.message) || e).slice(0, 100); } }
    return ok; // 发成了几个群（0 = 一个都没发出去）
  };
  // 📣 11-15 这一轮开放到一半改成 4 位小数（站长 2026-11-14 晚）：改之前已经交了 3 位预测的人，站内信告诉他「照常有效，末位补 0」。只发一次
  try {
    if (round === DEC4_FROM && !(await kv.get("or:dec4note"))) {
      await kv.put("or:dec4note", "1", { expirationTtl: 30 * 86400 });
      const old = (await guessesOf(kv, round)).filter((g) => g.was3 && g.a);
      await pushMany(kv, old.map((g) => [g.a, "🔮 预言家规则更新\n3 位小数连续两晚被猜中，大奖池攒不起来。从 " + dayCn(round) + " 这一轮起改猜 4 位小数（例如 854.6863）。\n你在改之前提交的预测照常有效，按末位补 0 计入：" + g.ps.map((x) => fmtP(x[0], round)).join("、") + "。\n规则对所有人一样：4 位全中才算神算子；离揭晓价最近的奖不受影响。"]), "oracle", "#/oracle");
      out.dec4note = old.length;
    }
  } catch (e) { out.dec4noteErr = String(e.message || e).slice(0, 100); }
  // ① 揭晓结果
  /* 2026-11-17 晚站长问「今天为什么没有中奖播报」：那天链停了两个多小时，恢复后巡检在补积压，这一步被 20 秒的时限掐断了；
     而当时是「先记已发、再发」，掐断以后就再也不补。现在分两段、各自发完才记：g = 群播报，d = 给中奖人的私信 / 站内信。
     正在发的时候占一个 10 分钟的位（:try），免得两轮巡检同时发；被掐断的，10 分钟后下一轮自动补上。
     老的记号 or:ann:<日期> 只对 ANN2_FROM 之前的日子算数（那些天早发过了） */
  const annG = "or:ann:" + drawing + ":g", annD = "or:ann:" + drawing + ":d", annT = "or:ann:" + drawing + ":try";
  const oldDone = drawing < ANN2_FROM && (await kv.get("or:ann:" + drawing));
  const gDone = oldDone || (await kv.get(annG)), dDone = oldDone || (await kv.get(annD));
  if (drawing >= FIRST_DAY && now >= drawStart(drawing) + 3600e3 + 60e3 && !(gDone && dDone) && !(await kv.get(annT))) {
    const r = await settle(kv, drawing, now).catch(() => null);
    if (r) {
      await kv.put(annT, String(now), { expirationTtl: 600 });
      if (!gDone) {
        const pot = await otcHi(kv).then((o) => heldNow(o.px), () => heldNow()).catch(() => 0); /* 和开奖同一个口径：按 OTC 预言机价估 */
        const sent = await blast(resultText(r, pot));
        if (sent > 0) { await kv.put(annG, "1", { expirationTtl: 30 * 86400 }); out.resultGroup = r.day; } // 群里一个都没发出去：不记，10 分钟后下一轮再试
      }
      if (!dDone) {
      const burn = r.day >= BURN_FROM;
      const tail = burn
        ? "\n\n🔥 领奖必须完成以下硬条件（缺一不发奖）：① 保持中奖钱包已设置主域名（.ailgns 主名字）并先销毁 1 枚创世名（" + BURN_DAYS + " 天内）：打开 https://ailgns.dev → 点顶部「预测」领奖卡 → 点红色按钮「中奖的人点这里销毁领奖」→ 连这个钱包 → 选一枚 → 钱包确认（烧自己手里的或去域名市场买一枚都行，逾期未烧视为放弃）；② 烧完还有关键一步：必须成功邀请 3 位好友加入 DeBox「Ailgns OTC2群」（领奖卡里可保存带二群二维码的新海报发给好友引流，进群前提醒好友改名「志愿者+名字」），再到 https://ailgns.dev 顶部「预测」填写你和 3 位好友的 DeBox 群昵称提交人工审核（不用签名、不花钱，截图选传）。未设主域名或未邀请满 3 人进二群不发奖。站长人工核对通过后，机器人自动把 AiLGNS 发到这个钱包。注意：大奖每个名字、每个钱包只能中一次。"
        : "\n\n奖金以 AiLGNS 发放，几分钟内从奖池钱包自动转到你的钱包 🎉 注意：每个名字、每个钱包只能中一次奖，想继续玩，用新钱包买一个新的创世 .ailgns 域名就行。";
      // 🆕 2026-12-02 起的大奖：通知里写清楚要「新注册」多少个、旧名字别烧
      const jpX = { kind: "jackpot", day: r.day, amt: r.jackpot.each }, cut = tail.indexOf("② 烧完还有关键一步");
      const jpTail = burn && jpNewOnly(jpX) && cut > 0
        ? "\n\n🔥 领奖必须完成两步：① 先注册并销毁 " + needCount(jpX) + " 个 .ailgns 名字（奖金 30% ÷ " + NAME_PRICE + " DAI，" + BURN_DAYS + " 天内）：打开 https://ailgns.dev → 点顶部「预测」领奖卡 → 点红色按钮「中奖的人点这里销毁领奖」→ 连这个钱包 → 点「一键注册并销毁」。⚠️ 只认这一期开奖之后、用这个中奖钱包新注册的名字；以前注册的、别人转给你的名字不算，烧了也不抵数，请不要烧；" + tail.slice(cut)
        : tail;
      const warn = "\n\n🚨 警惕骗子：领奖全程在 https://ailgns.dev 网页上自助完成，不需要任何「客服」帮忙。官方不会私聊你、不会要助记词或私钥、不会让你先转账或交任何费用。私聊你说能帮你领奖的，都是骗子。";
      const lk = burn ? "#/genesis" : "#/oracle";
      const A2 = (amt, ail) => (ail ? ail.toFixed(4) + " AiLGNS（≈ " + amt + " DAI）" : amt + " DAI");
      if (r.closest) await dmWinner(env, kv, r.closest, "👁 恭喜！你在 " + dayCn(r.day) + " 预言家荣获「天眼通」：最接近揭晓价，奖金 " + A2(r.closest.amt, r.closest.ail) + tail + warn, lk);
      if (r.second) await dmWinner(env, kv, r.second, "🌿 恭喜！你在 " + dayCn(r.day) + " 预言家荣获「地灵通」：次接近揭晓价，奖金 " + A2(r.second.amt, r.second.ail) + tail + warn, lk);
      for (const w of r.jackpot.winners) await dmWinner(env, kv, w, "🔮 太神了！你在 " + dayCn(r.day) + " 猜中 " + decOf(r.day) + " 位小数，荣获「神算子」：奖金 " + A2(r.jackpot.each, r.jackpot.eachAil) + jpTail + warn, lk);
      for (const w of r.daily || []) await dmWinner(env, kv, w, "🎯 恭喜！你在 " + dayCn(r.day) + " 预言家拿到「每日前三」：离揭晓价只差 " + p3(w.diff, r) + "，奖金 " + A2(w.amt, w.ail) + tail + warn + "\n\n每日奖中一次休息 " + DAILY_COOL_DAYS + " 天（这几天照样能猜大奖）。", lk);
      for (const k of r.kings || []) await dmWinner(env, kv, k, "💰 恭喜！你是 " + dayCn(r.day) + " 预言家「贡献王」（OTC 手续费前 3），奖金 " + A2(k.amt, k.ail) + tail + warn, lk);
      await kv.put(annD, "1", { expirationTtl: 30 * 86400 });
      }
      await kv.delete(annT).catch(() => {});
      out.result = r.day;
    }
  }
  // ③ 发奖完成 → 站内信通知全部 OTC 商户（站长 2026-11-08 定：自动发，不要手动）
  //    某天的奖全部转账成功（or:pay 里每笔都有 tx、笔数够）才发，每天只发一次
  try { out.mnotify = await merchantNotify(kv, now); } catch (e) { out.mnotifyErr = String(e.message || e).slice(0, 100); }
  // ② 每天 12 点、20 点提醒（当天有揭晓才发）
  const today = bjDay(now), h = new Date(now + 8 * 3600e3).getUTCHours();
  if ((h === 12 || h === 20) && round === today && now < drawStart(today) && !(await kv.get("or:rem:" + today + ":" + h))) {
    await kv.put("or:rem:" + today + ":" + h, "1", { expirationTtl: 3 * 86400 });
    // 2026-11-06 站长：每日提醒属于营销播报，停掉；只保留揭晓结果
    // await blast(remindText(today, await heldNow().catch(() => 0), h));
    out.remind = today + " " + h;
  }
  return out;
}

const KN = { king: "🏆 贡献王", closest: "👁 天眼通", second: "🌿 地灵通", jackpot: "🔮 神算子", daily: "🎯 每日前三" };
async function merchantNotify(kv, now) {
  const pays = (await kv.get("or:pay", "json")) || [], sent = [];
  for (let i = 0; i < 3; i++) {
    const day = bjDay(now - i * 86400e3);
    if (day < "2026-11-08" || day >= DAILY_FROM || (await kv.get("or:mnot:" + day))) continue; /* 这条是贡献王发奖通报，贡献王取消后不再发 */
    const r = await kv.get("or:res:" + day, "json"); if (!r) continue;
    const need = (r.kings || []).length + (r.closest ? 1 : 0) + (r.second ? 1 : 0) + ((r.jackpot && r.jackpot.winners) || []).length;
    const l = pays.filter((x) => x.day === day);
    if (!need || l.length < need || l.some((x) => !x.tx && !x.forfeit)) continue; // 放弃的（3 天没烧）也算结清
    await kv.put("or:mnot:" + day, "1", { expirationTtl: 60 * 86400 }); // 先记，避免重复发
    const tot = l.reduce((t, x) => t + Number(x.amt || 0), 0);
    const txt = "🏆 " + dayCn(day) + " 预言家已发奖！\n" + l.map((x) => (KN[x.kind] || x.kind) + " " + x.name + " " + (x.forfeit ? "（3 天内没销毁创世名，放弃，奖金留池）" : (x.ail ? Number(x.ail).toFixed(4) + " AiLGNS" : x.amt + " DAI"))).join("\n") +
      "\n合计约 " + n0(tot) + " DAI，已直接转到获奖人钱包，链上可查。\n贡献王 = 每周本站 OTC 手续费前 3 名（须绑定 .ailgns 域名），周日晚揭晓；和所有奖一样，领奖要先打开 https://ailgns.dev 销毁 1 枚创世名（3 天内），机器人核对后才发。下周就是你 💜";
    const w = await ensureWeek(kv), to = Object.keys(w.lv || {}).filter((a) => w.lv[a] >= 2);
    await pushMany(kv, to.map((a) => [a, txt]), "oracle", "#/oracle").catch(() => {});
    const log = ((await kv.get("ib:adminlog", "json")) || []).filter((x) => !(x && Array.isArray(x.to) && x.to.length > 0 && x.to.every((a) => !!reviewerOf(a)))); // 🔒 私密聊天不留在发送记录里（和 functions/api/inbox.js pubLog 同一条）
    log.unshift({ t: Date.now(), to, msg: "【自动】" + txt.slice(0, 280), link: "#/oracle" });
    await kv.put("ib:adminlog", JSON.stringify(log.slice(0, 50)));
    sent.push(day + ":" + to.length);
  }
  return sent;
}
