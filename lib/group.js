// 💬 交流群（全站只认这一个）。站长 2026-12-02：「更新了新的群，全站更新所有加群方式，采用二群，其它去掉」
// 前台的链接和二维码在 app.js（GROUP_LINK、icons/otc-group2-qr.png）和 app.html；以后再换群，这里和前台一起改
export const GROUP = { name: "Ailgns OTC2群", gid: "pnydd9dc", link: "https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp" };
export const OLD_GROUPS = ["fvg4wksw"]; // 老群「Ailgns OTC」：过渡期照常播报，好让老群的人看到「请加新群」；哪天停由站长定
export const RENAME = "进群前先改资料：在 DeBox 把自己的名字改成「志愿者+名字」（例如：志愿者+小张）再申请，否则申请不会通过。";

// 📣「新群」通知：站内信、DeBox 私信、群公告共用一段文字
export function groupText() {
  return "📢 AiLGNS OTC 新群通知\n\n我们开了新的交流群「" + GROUP.name + "」，请大家加入新群（已经在老群的朋友也请加入）：\n" + GROUP.link +
    "\n\n⚠️ " + RENAME +
    "\n\n也可以打开网站 https://ailgns.dev/ ，点右上角「加群」扫二维码。" +
    "\n🛡 只认这条链接和网站上的二维码。官方不会私聊你要私钥、助记词，也不会让你转账。";
}
// 每天 8 / 12 / 16 / 20 点播报里带的一行
export const groupLine = () => "📢 新群「" + GROUP.name + "」已开，请加入：" + GROUP.link + " （进群前把 DeBox 名字改成「志愿者+名字」）";

// 📣 群发「新群」通知：机器人在的群 + 所有收件箱（站内信）+ 绑定过机器人的 DeBox 用户私信。和「推送网址」（lib/domains.js）是同一批人。
<<<<<<< HEAD
// 人多，一次请求发不完：每次调用只发一段（默认 30 个），发到哪了记在 KV，同一个目标只发一次；调到 done 为止。
=======
// 人多，一次请求发不完：每次调用只发一段（默认 30 个，最多 150 个或 20 秒），发到哪了记在 KV，同一个目标只发一次；调到 done 为止。
>>>>>>> aiseo
//   dry：只看要发给多少人、文字长什么样，不发。
//   DeBox 说发太快（429）就停在原地，等一会儿再调；别的失败（对方没开私信、机器人不在那个群）记一笔往下走。
export async function pushGroup(env, kv, sendDebox, pushInbox, opt) {
  const o = opt || {}, txt = groupText(), ibTxt = txt.replace(/^📢 /, ""); // 站内信自己带 📣 图标，开头不重复
  const listAll = async (prefix) => { let ks = [], cur; do { const r = await kv.list({ prefix, cursor: cur, limit: 1000 }); ks = ks.concat(r.keys.map((k) => k.name)); cur = r.list_complete ? null : r.cursor; } while (cur); return ks; };
  const users = (await listAll("dbx:u:")).map((k) => k.slice(6));
  const groups = [...new Set((await listAll("dbx:g:")).map((k) => k.slice(6)).concat(o.gids || [], OLD_GROUPS))].filter((g) => g && g !== GROUP.gid); // 新群自己不用发
  const addrs = (await listAll("ib:")).filter((k) => /^ib:0x[0-9a-f]{40}$/.test(k)).map((k) => k.slice(3));
  const all = groups.map((g) => "g:" + g).concat(addrs.map((a) => "i:" + a), users.map((u) => "u:" + u)).sort(); // 顺序固定：先群，再站内信，最后私信
  const total = { g: groups.length, i: addrs.length, u: users.length };
  const KEY = "grp:push:" + GROUP.gid;
  const st = (await kv.get(KEY, "json")) || { cur: "", ok: { g: 0, i: 0, u: 0 }, fail: { g: 0, i: 0, u: 0 }, gres: {}, t0: 0, t: 0 };
  const left = all.filter((k) => k > st.cur);
  if (o.dry) return { dry: true, text: txt, total, groups, left: left.length, st };
  if (!left.length) return { done: true, total, left: 0, st };
  const lock = Number(await kv.get(KEY + ":lock")) || 0;
  if (lock && Date.now() - lock < 60e3) return { busy: true, total, left: left.length, st }; // 上一段还在发，别两边一起发成两遍
  await kv.put(KEY + ":lock", String(Date.now()), { expirationTtl: 60 });
<<<<<<< HEAD
  const n = Math.max(1, Math.min(60, Number(o.n) || 30)), T0 = Date.now(), nap = () => new Promise((r) => setTimeout(r, 150)); // DeBox 有频率限制，每条之间歇一下
  if (!st.t0) st.t0 = T0;
  let wait = false, did = 0;
  const save = () => { st.t = Date.now(); return kv.put(KEY, JSON.stringify(st)); };
  try {
    for (const k of left.slice(0, n)) {
      if (Date.now() - T0 > 20000) break; // 一次请求别跑太久
      const t = k[0], id = k.slice(2);
      try {
        if (t === "g") { await sendDebox(env, id, txt, "group"); st.gres[id] = "ok"; await nap(); }
        else if (t === "u") { await sendDebox(env, id, txt, "private"); await nap(); }
        else await pushInbox(kv, id, "sys", ibTxt, "");
        st.ok[t]++;
      } catch (e) {
        const m = String((e && e.message) || e);
        if (/ 429 |too many|subrequest/i.test(m)) { wait = true; break; } // 太快了 / 这次请求的额度用完：停在原地，下次接着发这一个
        st.fail[t]++; if (t === "g") st.gres[id] = m.slice(0, 160);
      }
      st.cur = k; did++;
      if (did % 10 === 0) await save(); // 中途断了也最多重发 10 个
=======
  const n = Math.max(1, Math.min(150, Number(o.n) || 30)), T0 = Date.now(), nap = () => new Promise((r) => setTimeout(r, 150)); // DeBox 有频率限制，每条之间歇一下
  if (!st.t0) st.t0 = T0;
  let wait = false, did = 0, since = 0;
  const save = () => { st.t = Date.now(); return kv.put(KEY, JSON.stringify(st)); };
  const slow = (m) => / 429 |too many|subrequest/i.test(m); // 太快了 / 这次请求的额度用完：停在原地，下次接着发
  try {
    const todo = left.slice(0, n);
    let p = 0;
    while (p < todo.length) {
      if (Date.now() - T0 > 20000) break; // 一次请求别跑太久
      const k = todo[p], t = k[0], id = k.slice(2);
      if (t === "i") {
        // 站内信不走 DeBox，没有频率限制：6 个一起写（一个一个写每个要近 1 秒，六千多个收件箱要两个多小时；2026-12-02 第一次群发时发现）
        const batch = [];
        while (p + batch.length < todo.length && batch.length < 6 && todo[p + batch.length][0] === "i") batch.push(todo[p + batch.length]);
        const rs = await Promise.all(batch.map((kk) => pushInbox(kv, kk.slice(2), "sys", ibTxt, "").then(() => "", (e) => String((e && e.message) || e) || "err")));
        let stop = false;
        for (let x = 0; x < batch.length; x++) {
          if (slow(rs[x])) { stop = true; break; } // 游标只走到这之前，没写成的下次再写
          if (rs[x]) st.fail.i++; else st.ok.i++;
          st.cur = batch[x]; did++; since++;
        }
        if (stop) { wait = true; break; }
        p += batch.length;
      } else {
        try {
          if (t === "g") { await sendDebox(env, id, txt, "group"); st.gres[id] = "ok"; }
          else await sendDebox(env, id, txt, "private");
          await nap();
          st.ok[t]++;
        } catch (e) {
          const m = String((e && e.message) || e);
          if (slow(m)) { wait = true; break; }
          st.fail[t]++; if (t === "g") st.gres[id] = m.slice(0, 160);
        }
        st.cur = k; did++; since++; p++;
      }
      if (since >= 30) { await save(); since = 0; } // 中途断了也最多重发 30 个
>>>>>>> aiseo
    }
  } finally {
    await save().catch(() => {});
    await kv.delete(KEY + ":lock").catch(() => {});
  }
  const rest = all.filter((k) => k > st.cur).length;
  return { done: !rest, wait, did, total, left: rest, st };
}
