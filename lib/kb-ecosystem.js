// 🌐 生态官网知识库（2026-12-22 [kb-sync]）：Anubis 站 anubis.origindefi.io、AWAKE HELIX 站 awakehelix.io、Origin 站 origindefi.io
// 内容全部摘自三个官网 2026-12-22 的线上前端文案 / 内置文档 / 合约配置，原文保留（繁体），没有补写。
// 用法：lib/chatbot.js 在客户问到这三个项目时，把 ecoKbFor(问题) 拼到系统提示的「补充段」末尾（不改原有 KNOWLEDGE，前缀缓存不受影响）。
// 原有 AiLGNS 知识库一字未改。
import { ECO_DATA } from "./kb-ecosystem-data.js";
import { HELIX_CODE_CONTRACTS, HELIX_CODE_CHUNKS } from "./kb-helix-code.js";
import { ANUBIS_ORIGIN_CONTRACTS, ANUBIS_ORIGIN_CHUNKS } from "./kb-anubis-origin-code.js";

const INTRO = {
 "anubis": "【Anubis 公链（https://anubischain.ai/）与 Awake dApp（https://anubis.origindefi.io/）资料说明】\n来源：Anubis 公链官网 anubischain.ai、开发者文档 https://docs.anubispace.org/ 、技术文档 GitBook https://anubis-network.gitbook.io/anubis-network 、Anubis 官方 RPC（https://rpc.anubispace.org）实测，以及 Awake dApp（anubis.origindefi.io）线上前端文案与 prod 合约配置。\n核心网络信息：Chain ID 6714（0x1a3a），公共 RPC 优先 https://rpc.anubispace.org （另有 rpc4/rpc2/rpc3/rpc1.anubispace.org，本站 https://rpc.ailgns.dev 仅作备用），原生 Gas 为 gasDAI（符号 DAI），官方区块浏览器为 AnubisScan / Blockscout（https://anubisscan.io/ ；中文查账优先推荐本站中文账本 https://ailgns.dev → ☰ 更多 → 📒 账本），主要 DEX 为 RocketSwap（https://rocketswap.org/ ）。\nLGNS 防假币核对：Anubis 链官方 LGNS 合约 0x4D1D808a081FdAc440703b3765FC61f8028C06B8（精度 9 位），Polygon 原链 LGNS 合约 0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01（精度 9 位）；注意官方桥映射 Bridged LGNS（0x5EC79c27323943B420F91D501ac9F627B84A36D9）非日常原生 LGNS。\nAwake 站社媒：X https://twitter.com/SaluteOrigin ，Telegram https://t.me/SaluteOriginChat ；Anubis 公链官媒：X https://x.com/ANUBISCHAIN_ ，Telegram https://t.me/AnubisGlobal 。\n注意：docs.anubispace.org 部分历史介绍页套用其他链模板（如 2020 年上线 / PancakeSwap / TVL 200 亿美元 / FAQ 一处误写 Chain ID 56），切勿引用；界面示例数值不是实时数据，资料里没有的数字不要补。",
 "origin": "【Origin / LGNS 官网（https://origindefi.io/）资料说明】\n来源：https://origindefi.io/ 线上前端代码、多语言文案包及 Polygon（Chain ID 137）与 Anubis（Chain ID 6714）官方 RPC 链上实测。站点标题「Origin」。Polygon 原链 LGNS 官方合约为 0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01（链上名称 Longinus，精度 9 位）；Anubis 链（Chain ID 6714）官方 LGNS 合约为 0x4D1D808a081FdAc440703b3765FC61f8028C06B8（精度 9 位，主要 DEX 为 RocketSwap）。支持在 Polygon 销毁/锁定 LGNS 或跨链质押到 Anubis 生态（anubis.origindefi.io）。\n页面路由：#/home、#/dashboard、#/stake、#/bonds、#/stakelpbonds、#/stakestablebonds、#/long-term-stake、#/mint、#/turbine、#/reward、#/community、#/invite、#/vote、#/webkey、#/ecosystem。\n官方社媒（站点前端链接）：X/Twitter https://twitter.com/SaluteOrigin ，Telegram https://t.me/SaluteOriginChat ，Medium https://medium.com/@saluteorigin ，YouTube https://www.youtube.com/@SaluteOrigin 。\n站点文案差异提醒：Origin 站文案写「前21名用户」组成 DAO，而 Anubis 站（anubis.origindefi.io）同一段文案写「前 36 名用户」；如客户问到，按客户所问的网站原文回答，并说明两个站点文案不一致，不要自行合并。",
 "helix": "【AWAKE HELIX 站（https://awakehelix.io/）资料说明】\n来源：该站 2026-12-22 线上前端内置的官方协议文档（第 01—17 章及附录 A、B，繁体中文原文）、官方 FAQ（58 问）和前端合约配置。站点描述：AWAKE HELIX is a double-helix protocol economy: real contribution becomes Power, Power competes for a limited daily emission of AiLGNS, and veAiLGNS governance directs the DAO incentive.\n页面路由：#/、#/overview、#/power、#/emission、#/turbine、#/lsp、#/liquidity、#/gauge、#/ve、#/ve/permanent、#/pol-lfeo、#/dao-incentives、#/rewards、#/community、#/community-hub、#/nft、#/swap、#/assets、#/docs、#/docs/faq、#/terms。\n官方文档下载（站点 /docs-files/）：白皮书 https://awakehelix.io/docs-files/awake-helix-whitepaper-zh-Hant.pdf 、项目背景介绍 https://awakehelix.io/docs-files/awake-helix-overview-zh-Hant.pdf 、经济模型介绍 https://awakehelix.io/docs-files/awake-helix-economics-zh-Hant.pdf （另有英文版，文件名末尾为 -en.pdf）。GitBook：白皮书 https://awake-helix.gitbook.io/whitepaper-cn/ 、项目背景 https://awake-helix-1.gitbook.io/awake_helix-docs/ 、经济模型 https://helix-11.gitbook.io/awake-helix-economic-model-cn/ 。\n官方社媒（站点前端链接）：X https://x.com/AWAKEHELIX ，YouTube https://www.youtube.com/@HELIX_AWAKE ，Telegram 中文 https://t.me/HELIX_ch ，英文 https://t.me/AWAKE_HELIX 。\n文档第 16 章登记的官方 DApp 域名写作 https://awakehelix.org ；用户提供的站点是 https://awakehelix.io/ 。协议第 1 天为 2026-09-28 00:00 SGT。"
};

const TRIGGER = {
  anubis: /anubis\.origindefi|anubischain|anubisscan|blockscout|anubis\s*(站|官网|官網|网站|網站|dapp|应用|應用|文档|文檔|开发|開發|浏览器|瀏覽器|公链|公鏈)|awake\s*dapp|anubis\s*(链|鏈|chain)|阿努比斯|anubisbridge|anubis.{0,6}(桥|跨链|浏览器|浏览|节点|rpc|gas|文档)|anubispace|docs\.anubispace|anubis-network|6714|gasdai|rocket\s*swap|paymaster|\bposa\b|验证者|驗證者|开发者文档|開發者文檔|区块浏览器|區塊瀏覽器|(?<![a-z])lgns.{0,6}(合约|合約|地址|精度|小数|小數|真假|假币|假幣|防假币|防假幣)|0x4d1d808a|0x5ec79c27|\bailen\b/i,
  helix: /awake\s*helix|awakehelix|螺旋觉醒|螺旋覺醒|觉醒螺旋|覺醒螺旋|双螺旋|雙螺旋|ve\s*ailgns|永久锁仓|永久鎖倉|生产权|生產權|production\s*nft|生产\s*nft|产能\s*nft|产能倍率|销毁\s*nft|burn\s*nft|burn\s*gate|lgns\s*burn|算力|涡轮|渦輪|排放|epoch|gauge|lsp\b|lfeo|\bpol\b|投票激励|健康度|风险控制|卖税|賣稅|动态卖税|白皮书|社区绑定|长期质押|360天|600天|twap|power\s*ledger|helix\s*router|daily\s*settlement|fee\s*collector|risk\s*controller|左螺旋|右螺旋/i,
  origin: /(?<!anubis\.)origin[\s-]*defi|origin\s*(站|官网|官網|网站|網站|dapp|生态|生態)|origin\s*lgns|\borigin\b|奥拉丁|奧拉丁|起源协议|起源協議|polygon.{0,8}(?<![a-z])lgns|马蹄.{0,8}(?<![a-z])lgns|馬蹄.{0,8}(?<![a-z])lgns|原链.{0,8}(?<![a-z])lgns|原鏈.{0,8}(?<![a-z])lgns|(?<![a-z])lgns.{0,8}(polygon|马蹄|馬蹄|原链|原鏈|官网|官網|防假币|防假幣|合约|合約|精度|小数|小數)|0xeb51d9a3/i,
};
const NAMES = { anubis: "Anubis 公链 anubischain.ai 与 Awake 站 anubis.origindefi.io", helix: "AWAKE HELIX 站 awakehelix.io", origin: "Origin / LGNS 站 origindefi.io" };
const ADDR_WORDS = /地址|合约|合約|contract|address|精度|小数|小數|decimals?|假币|假幣|真假|核对|核對|官网|官網|网址|網址|文档|文檔|浏览器|瀏覽器|rpc|gas|rocketswap|chain\s*id|6714/i;

const norm = (s) => String(s || "").toLowerCase();
function grams(q) {
  const s = norm(q).replace(/[\s!?.,;:'"()\[\]{}<>\/\\|@#$%^&*_+=~`，。！？；：、“”‘’（）【】《》、·…—-]+/g, " ");
  const set = new Set();
  for (const w of s.split(" ")) {
    if (!w) continue;
    if (/^[a-z0-9]+$/.test(w)) { if (w.length >= 2) set.add(w); continue; }
    const chars = [...w];
    if (chars.length === 1) set.add(chars[0]);
    for (let i = 0; i < chars.length - 1; i++) set.add(chars[i] + chars[i + 1]);
  }
  return [...set];
}
function score(chunk, gs) {
  const t = norm(chunk.title + "\n" + chunk.text);
  let sc = 0;
  for (const g of gs) if (t.includes(g)) sc += g.length >= 2 && /^[a-z0-9]+$/.test(g) ? 3 : 1;
  return sc;
}

export function ecoProjectsFor(question) {
  const q = String(question || "");
  return Object.keys(TRIGGER).filter((k) => TRIGGER[k].test(q));
}

// budget：补充资料最多多少字符（所有命中项目合计）
export function ecoKbFor(question, budget = 64000, { isGroup = false } = {}) {
  const projects = ecoProjectsFor(question);
  if (!projects.length) return "";
  const gs = grams(question);
  const per = Math.floor(budget / projects.length);
  const unknownTip = isGroup
    ? "这里没有写清楚的绝不瞎编——不懂或资料未涵盖请直接输出 SKIP 保持沉默，不要刷屏引导工单。"
    : "这里没有写清楚的绝不瞎编，拿不准时请如实说明资料未涵盖。";
  const out = ["\n\n【生态官网源码与文档补充资料（2026-12-23 从官方网站源码与公开链上合约同步）】客户这次的问题提到了下面的项目。回答该项目的问题时，严格依据这里的源码参数与官方原文回答；" + unknownTip + "资料部分保留官网繁体原文，回答仍按客户使用的语言。若问题其实是问本站 AiLGNS OTC 自己的功能，仍以本站【源码实时核对】与知识库为准。"];
  let anubisOriginInjected = false;
  for (const p of projects) {
    let used = 0;
    const parts = ["\n\n===== " + NAMES[p] + " =====", INTRO[p]];
    used += INTRO[p].length;
    if ((p === "anubis" || p === "origin") && !anubisOriginInjected) {
      // 优先置入 Origin / Anubis 官方地址、防假币合约核对表与官方文档深度摘要（命中双项目时仅注入一次，避免挤占预算）
      anubisOriginInjected = true;
      if (ADDR_WORDS.test(question) && used + ANUBIS_ORIGIN_CONTRACTS.length + 2 <= per) {
        parts.push(ANUBIS_ORIGIN_CONTRACTS);
        used += ANUBIS_ORIGIN_CONTRACTS.length + 2;
      }
      const aoRanked = ANUBIS_ORIGIN_CHUNKS.map((c, i) => ({ c, i, s: score(c, gs) + 4 }))
        .sort((a, b) => b.s - a.s || a.i - b.i);
      for (const r of aoRanked) {
        if (used + r.c.text.length + 2 > Math.floor(per * 0.56)) continue;
        parts.push(r.c.text);
        used += r.c.text.length + 2;
      }
    }
    if (p === "helix") {
      // 优先置入从 awakehelix.io 生产代码与官方 RPC 核验的合约总表与代码逻辑段
      if (ADDR_WORDS.test(question)) {
        parts.push(HELIX_CODE_CONTRACTS);
        used += HELIX_CODE_CONTRACTS.length + 2;
      }
      const codeRanked = HELIX_CODE_CHUNKS.map((c, i) => ({ c, i, s: score(c, gs) + 4 }))
        .sort((a, b) => b.s - a.s || a.i - b.i);
      for (const r of codeRanked) {
        if (used + r.c.text.length + 2 > Math.floor(per * 0.52)) continue;
        parts.push(r.c.text);
        used += r.c.text.length + 2;
      }
    }
    if (ADDR_WORDS.test(question) && ECO_DATA.addr[p]) { parts.push(ECO_DATA.addr[p]); used += ECO_DATA.addr[p].length; }
    const chunks = ECO_DATA[p].map((c, i) => ({ c, i, s: score(c, gs) }));
    const ranked = chunks.slice().sort((a, b) => b.s - a.s || a.i - b.i);
    const picked = [];
    for (const r of ranked) {
      if (used + r.c.text.length > per) continue;
      picked.push(r); used += r.c.text.length + 2;
    }
    picked.sort((a, b) => a.i - b.i);
    for (const r of picked) parts.push(r.c.text);
    out.push(parts.join("\n\n"));
  }
  return out.join("");
}
