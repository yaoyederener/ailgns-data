// 🌐 生态官网知识库（2026-12-22 [kb-sync]）：Anubis 站 anubis.origindefi.io、AWAKE HELIX 站 awakehelix.io、Origin 站 origindefi.io
// 内容全部摘自三个官网 2026-12-22 的线上前端文案 / 内置文档 / 合约配置，原文保留（繁体），没有补写。
// 用法：lib/chatbot.js 在客户问到这三个项目时，把 ecoKbFor(问题) 拼到系统提示的「补充段」末尾（不改原有 KNOWLEDGE，前缀缓存不受影响）。
// 原有 AiLGNS 知识库一字未改。
import { ECO_DATA } from "./kb-ecosystem-data.js";
import { HELIX_CODE_CONTRACTS, HELIX_CODE_CHUNKS } from "./kb-helix-code.js";
import { ANUBIS_ORIGIN_CONTRACTS, ANUBIS_ORIGIN_CHUNKS } from "./kb-anubis-origin-code.js";

const SHORT_INTRO = {
  "anubis": "【Anubis 公链 anubischain.ai（Chain ID 6714）与 Awake 站 anubis.origindefi.io】官方 RPC 优先 https://rpc.anubispace.org （本站 https://rpc.ailgns.dev 仅备用），Gas 为 gasDAI（符号 DAI），浏览器 AnubisScan / Blockscout（https://anubisscan.io/ ；中文查账优先本站 https://ailgns.dev → ☰ 更多 → 📒 账本），开发者文档 https://docs.anubispace.org/ ，主要 DEX 为 RocketSwap。Anubis LGNS：0x4D1D808a081FdAc440703b3765FC61f8028C06B8（9位），Polygon LGNS：0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01（9位），注意 Bridged LGNS（0x5EC79c27323943B420F91D501ac9F627B84A36D9）非原生 LGNS。切勿引用 docs.anubispace.org 的历史 BSC 模板数字（如 2020 年上线 / PancakeSwap / Chain ID 56 / 45 验证者）。",
  "origin": "【Origin / LGNS 官网 https://origindefi.io/（Polygon 137）】Polygon 原链 LGNS：0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01（9位），Anubis 链（6714）LGNS：0x4D1D808a081FdAc440703b3765FC61f8028C06B8（9位，主要 DEX RocketSwap）。文案差异：Origin 站写「前21名用户」组成 DAO，Anubis 站写「前 36 名用户」，按所问网站原文答。",
  "helix": "【AWAKE HELIX https://awakehelix.io/（协议第 1 天 2026-09-28 SGT）】双螺旋协议：贡献换算力 Power 竞争每日 AiLGNS 排放，veAiLGNS 治理决定 DAO Gauge 分配。官网白皮书在 /docs-files/ 及 GitBook，官媒 X https://x.com/AWAKEHELIX ；官方社区邀请链接（带推荐地址）https://awakehelix.io/#/community?ref=0x5505d382bf5D705c5D3Ec0cBFc17a3DDe394B322 。",
};

const TRIGGER = {
  anubis: /anubis\.origindefi|anubischain|anubisscan|blockscout|anubis\s*(站|官网|官網|网站|網站|dapp|应用|應用|文档|文檔|开发|開發|浏览器|瀏覽器|公链|公鏈)|awake\s*dapp|anubis\s*(链|鏈|chain)|阿努比斯|anubisbridge|anubis.{0,6}(桥|跨链|浏览器|浏览|节点|rpc|gas|文档)|anubispace|docs\.anubispace|anubis-network|6714|gasdai|rocket\s*swap|paymaster|\bposa\b|验证者|驗證者|开发者文档|開發者文檔|区块浏览器|區塊瀏覽器|(?<![a-z])lgns.{0,6}(合约|合約|地址|精度|小数|小數|真假|假币|假幣|防假币|防假幣)|0x4d1d808a|0x5ec79c27|odin\s*dog|odindog|奥丁狗|奧丁狗|\bodg\b|butter\s*network|router\s*v3|后量子|後量子|post[\s-]*quantum|crypto\s*agility|量子抗性|抗量子|\bailen\b/i,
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

// budget：补充资料总字符上限（严格涵盖标题/简介/合约表/摘录，杜绝把整堆无关旧繁体原文塞进未缓存提示烧 Token；多生态查合约时自动预留足够空间确保合约表不丢失）
export function ecoKbFor(question, budget = 4800, { isGroup = false } = {}) {
  const projects = ecoProjectsFor(question);
  if (!projects.length) return "";
  const gs = grams(question);
  const needAddr = ADDR_WORDS.test(question);
  // 若同时命中 2+ 生态且在查合约/地址/防假币，按生态数预留足够配额（2 生态 6800 字，3 生态全命中 8600 字）确保 ANUBIS_ORIGIN_CONTRACTS(2352) + HELIX_CODE_CONTRACTS(2563) 完整注入绝不静默截断
  const totalBudget = needAddr
    ? (projects.length >= 3 ? Math.max(budget, 8600) : (projects.length === 2 ? Math.max(budget, 6800) : Math.max(600, budget)))
    : Math.max(600, budget);
  const unknownTip = isGroup
    ? "这几段只是顺手附上的官方原文：这里没写到的，看前面的整本资料；两边都没有的才输出 SKIP，绝不瞎编。"
    : "资料没写清楚的请如实说明未涵盖，绝不瞎编。";
  const topHeader = "\n\n【生态官方源码与文档精准摘录】严格依据以下事实作答，" + unknownTip + "若问本站 AiLGNS OTC 功能，仍以【源码实时核对】为准。";
  const out = [topHeader];
  let globalUsed = topHeader.length;
  let anubisOriginInjected = false;

  for (let idx = 0; idx < projects.length; idx++) {
    const p = projects[idx];
    const remainProjects = projects.length - idx;
    const per = Math.floor(Math.max(0, totalBudget - globalUsed) / remainProjects);
    const header = "\n\n===== " + NAMES[p] + " =====";
    const intro = SHORT_INTRO[p] || "";
    if (header.length + 2 > per) break;
    const parts = [header];
    let used = header.length;
    const tryPush = (txt, limit = per) => {
      if (!txt) return false;
      const addLen = txt.length + 2;
      if (used + addLen > limit || globalUsed + used + addLen > totalBudget) return false;
      parts.push(txt);
      used += addLen;
      return true;
    };

    tryPush(intro, per);

    if ((p === "anubis" || p === "origin") && !anubisOriginInjected) {
      let contractsAdded = false;
      let added = false;
      // 地址/合约类提问优先放合约总表，确保不被其他段落挤掉；仅当合约表确已写入（或非查合约问）时才标记已注入
      if (needAddr && tryPush(ANUBIS_ORIGIN_CONTRACTS, per)) { contractsAdded = true; added = true; }
      const aoRanked = ANUBIS_ORIGIN_CHUNKS.map((c, i) => ({ c, i, s: score(c, gs) }))
        .filter((r) => r.s >= 2)
        .sort((a, b) => b.s - a.s || a.i - b.i);
      let aoCount = 0;
      for (const r of aoRanked) {
        if (aoCount >= 2) break;
        if (tryPush(r.c.text, per)) { aoCount++; added = true; }
      }
      if (needAddr ? contractsAdded : added) anubisOriginInjected = true;
    }

    if (p === "helix") {
      if (needAddr) tryPush(HELIX_CODE_CONTRACTS, per);
      const codeRanked = HELIX_CODE_CHUNKS.map((c, i) => ({ c, i, s: score(c, gs) }))
        .filter((r) => r.s >= 2)
        .sort((a, b) => b.s - a.s || a.i - b.i);
      let hxCount = 0;
      for (const r of codeRanked) {
        if (hxCount >= 2) break;
        if (tryPush(r.c.text, per)) hxCount++;
      }
    }

    if (needAddr && ECO_DATA.addr[p]) tryPush(ECO_DATA.addr[p], per);

    // 仅在旧官网段落确实与当前问题高相关（score >= 3）且预算有余时最多追加 2 段
    const chunks = (ECO_DATA[p] || []).map((c, i) => ({ c, i, s: score(c, gs) }));
    const ranked = chunks.filter((x) => x.s >= 3).sort((a, b) => b.s - a.s || a.i - b.i);
    const picked = [];
    let simUsed = used;
    for (const r of ranked) {
      if (picked.length >= 2) break;
      const addLen = r.c.text.length + 2;
      if (simUsed + addLen > per || globalUsed + simUsed + addLen > totalBudget) continue;
      picked.push(r);
      simUsed += addLen;
    }
    picked.sort((a, b) => a.i - b.i);
    for (const r of picked) tryPush(r.c.text, per);

    const block = parts.join("\n\n");
    out.push(block);
    globalUsed += block.length;
  }
  return out.join("");
}
