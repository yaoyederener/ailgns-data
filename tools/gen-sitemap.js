#!/usr/bin/env node
// 🗺️ 客服知识「网站地图」生成器：从网站自己的代码里抽出每个页面是干嘛的、在哪、有哪些步骤、菜单里有什么，
// 写成 lib/sitemap.js 喂给客服机器人。每次上线前跑一次（开发提交前手动跑），网站改了客服就同步。
//   node tools/gen-sitemap.js
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
function literal(src, startMark, endMark) {
  const i = src.indexOf(startMark); if (i < 0) throw new Error("找不到 " + startMark);
  const j = src.indexOf(endMark, i); if (j < 0) throw new Error("找不到结尾 " + endMark);
  const close = Math.max(endMark.lastIndexOf("}"), endMark.lastIndexOf("]")); const body = src.slice(i + startMark.length, j + close + 1); // 截到结尾标记里的 } 或 ] 为止
  return new Function("return (" + body + ")")(); // 只有字符串和数组，没有代码
}
const app = read("app.js"), menu = read("menu.js");
const GUIDES = literal(app, "var GUIDES = ", "\n  };");
const TITLES = literal(app, "var PAGE_TITLES = ", "};\n");
const GROUPS = literal(menu, "var GROUPS = ", "\n  ];");
const strip = (s) => String(s).replace(/<[^>]+>/g, "").trim();
const stepName = (s) => strip(s[0]);
const TOP = { otc: "OTC", lpmatch: "LP拼车", power: "抢算力", names: "域名", turbine: "涡轮助手", usdt: "跨链桥" };
const HIDDEN_TITLES = new Set(["ddz", "gd", "mj", "br", "gxlight", "play", "pixel", "g2048", "snake", "tetris", "flappy", "mines", "brick", "merge", "pet", "party", "teahouse", "offramp", "zodiac", "zodiac-preview"]);
let out = "【网站地图（从网站代码自动生成，每次上线同步）】\n";
out += "统一官网短网址：https://ailgns.dev（发给客户一律写 https://ailgns.dev，必须带 https:// 方便 DeBox 直接点击跳转，不要带 #/xxx 后缀，用栏目或菜单名指引）。\n";
out += "顶部 6 个栏目：" + Object.keys(TOP).map((k) => "「" + TOP[k] + "」").join("、") + "（其中「LP拼车」下方分为两栏：「LP 拼车（541 分账）」与「AiLGNS 共赢专车（含专属社区）」）。左上角 ☰「更多」菜单里是其余功能。\n";
out += "每个页面最上面都有一张引导卡，写着这页是干嘛的和编号步骤，客户点步骤名就跳到对应位置：\n";
// 已经不显示的引导卡，步骤名和现在的页面对不上，客服会照着教错：这里写现在页面上真有的栏目名（2027-01-01 从 names.js 核对）
const REAL = { _namesOff: [["注册（搜索框输入名字）"], ["市场（我要买域名、我要卖域名、求购意向、我的挂单）"], ["排行榜"], ["我的域名（设为主名字、转赠、续费）"], ["销毁（自愿把自己的域名转进黑洞，没有奖励）"]] };
for (const [k, g0] of Object.entries(GUIDES)) {
  const g = REAL[k] ? [g0[0], g0[1], g0[2], REAL[k]] : g0;
  out += "- " + strip(g[1]) + (TOP[k] ? "（入口：https://ailgns.dev 顶部「" + TOP[k] + "」）" : "（入口：https://ailgns.dev）") + "：" + strip(g[2]) + "。步骤：" + (g[3] || []).map(stepName).join(" → ") + "\n";
}
out += "☰ 更多菜单（打开 https://ailgns.dev 点左上角 ☰ 更多 → 分组 → 功能）：\n";
for (const [name, , items] of GROUPS) {
  out += "- " + name + "：" + items.map((x) => strip(x[1]) + (/^https?:\/\//.test(x[0]) ? "（" + x[0] + "）" : x[0] === "#group" ? "（弹出新群「Ailgns OTC2群」的二维码；群链接 https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp）" : "")).join("；") + "\n";
}
out += "其他站内页面：" + Object.entries(TITLES).filter(([k]) => !GUIDES[k] && !HIDDEN_TITLES.has(k)).map(([, v]) => strip(v)).join("、") + "\n";
// App 安装向导：wallets.js 里每种手机 / 浏览器一条（name + note）
const wal = read("wallets.js"), guides = [];
for (const m of wal.matchAll(/name: "([^"]+)", dev: "([^"]+)", note: "([^"]*)"/g)) guides.push("  · " + m[1] + "：" + strip(m[3].replace(/<br>/g, " ")));
out += "【App 安装（打开 https://ailgns.dev 点右上角「App」按钮，页面会自动认出手机和浏览器并一步步带着点）】不是应用商店的 App，是把网站加到桌面：不下载安装包、不要权限、自动更新。各手机的按钮名：\n" + guides.join("\n") + "\n  · 电脑 Chrome / Edge：地址栏右边有「安装」图标，点一下。\n";
out += "回答「在哪 / 怎么进」类问题时：先给统一可点击短网址 https://ailgns.dev（带 https://，不带 #/xxx 后缀），再给顶部栏目或 ☰ 更多菜单路径和步骤名；网站地图里有的功能一律不能说「不知道」。";
const file = "// 自动生成，别手改：node tools/gen-sitemap.js（开发提交前跑）\nexport const SITEMAP = " + JSON.stringify(out) + ";\n";
fs.writeFileSync(path.join(root, "lib/sitemap.js"), file);
console.log("lib/sitemap.js 已生成：" + out.length + " 字，" + Object.keys(GUIDES).length + " 个引导页，" + GROUPS.reduce((n, g) => n + g[2].length, 0) + " 个菜单项");
