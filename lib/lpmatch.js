// 🤝 撮合 LP · 442 分账（纯规则与计算模块，供前后端共用）
// 站长 2026-12-08 拍板：
//   · 采用独立普通 EOA 专户地址（零自定义托管合约，彻底杜绝合约漏洞与官方代理升级卡死风险）
//   · 大户/提供方出 AiLGNS（不想卖币），客户出等值 gLGNS 或 LGNS，配对进官方 Helix 高息 LP 池（0% 加/拆池税）
//   · 平台自有资金垫付官方涡轮 DAI，从总产出先扣除实际涡轮及周转成本（默认 3.5%，2.5%~5.0% 透明公示），
//     剩余净收益严格按 442 分账：客户 40% / AiLGNS 提供方 40% / 平台 20%
//   · 到期后从官方 Gauge 撤出 95% LP（官方留存 5% POL），0 税拆回原币：AiLGNS 回提供方、gLGNS/LGNS 回客户

export const LPMATCH = {
  owner: "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6",
  defaultVault: "", // 站长提供独立普通 EOA 专户地址后可直接写死在这里，也可在管理工作台一键写入 KV
  tokens: {
    ailgns: { addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", sym: "AiLGNS", dec: 18 },
    dai:    { addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", sym: "DAI",    dec: 18 },
    glgns:  { addr: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", sym: "gLGNS",  dec: 18 },
    lgns:   { addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", sym: "LGNS",   dec: 9 }
  },
  pools: {
    glgns: { id: "glgns", name: "AiLGNS / gLGNS", pair: "0xbfaae809c1803ec4ae73a506309b3036c48d65a8", tokB: "glgns", tokBSym: "gLGNS", tokBDec: 18 },
    lgns:  { id: "lgns",  name: "AiLGNS / LGNS",  pair: "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2", tokB: "lgns",  tokBSym: "LGNS",  tokBDec: 9 }
  },
  contracts: {
    helixRouter: "0x0527935979d10685b8571fa02a8dedbd6f3024e3",
    gaugeMgr:    "0x5ddc8a13eabda89593beb885ab8b2afda26a3587",
    turbine:     "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad",
    lfeo:        "0xa4e362201f74a9ea4f227b941026ce6c9397c196",
    pairDai:     "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0"
  },
  custBps: 4000,
  leadBps: 4000,
  platBps: 2000,
  defaultRecoupBps: 350, // 2.5% 官方涡轮费 + 1.0% DAI 周转成本
  minRecoupBps: 250,
  maxRecoupBps: 500,
  defaultLockDays: 30,
  minLockDays: 7,
  maxLockDays: 180,
  minSideDai: 55, // 单边最低 55 DAI 等值 → 双边 ≥ 110 DAI，稳过官方 Gauge 100 DAI 门槛
  minSideDaiGrace: 48 // 链上确认瞬间价格微动容错底线
};

const low = (s) => String(s || "").toLowerCase();
const r6 = (v) => Math.floor((Number(v) || 0) * 1e6 + 1e-9) / 1e6;

// 442 分账纯计算：先按 recoupBps 扣除涡轮及周转成本，净收益严格按 40% / 40% / 20% 分配，
// 客户 40% 按各活跃仓位 lpShares（BigInt 精确比例）切分，向下取 6 位小数保证绝不超发
export function splitSettlement(grossAil, recoupBps, activePositions) {
  const gross = Math.max(0, Number(grossAil) || 0);
  const bps = Math.max(LPMATCH.minRecoupBps, Math.min(LPMATCH.maxRecoupBps, Math.round(Number(recoupBps) || LPMATCH.defaultRecoupBps)));
  const recoupAil = r6(gross * bps / 10000);
  const netAil = r6(Math.max(0, gross - recoupAil));
  const custTotal = r6(netAil * LPMATCH.custBps / 10000);
  const leadTotal = r6(netAil * LPMATCH.leadBps / 10000);
  const platTotal = r6(Math.max(0, netAil - custTotal - leadTotal));

  const list = (activePositions || []).filter((p) => {
    try { return p && BigInt(p.lpShares || "0") > 0n; } catch (e) { return false; }
  });
  let totalLp = 0n;
  for (const p of list) totalLp += BigInt(p.lpShares);

  const allocs = [];
  let sumCust = 0;
  if (totalLp > 0n && custTotal > 0) {
    for (const p of list) {
      const share = Number((BigInt(p.lpShares) * 100000000n) / totalLp) / 1e8;
      const amt = r6(custTotal * share);
      if (amt > 0) {
        sumCust = r6(sumCust + amt);
        allocs.push({ posId: p.id, customer: low(p.customer), share, amt });
      }
    }
  }
  return { grossAil: r6(gross), recoupBps: bps, recoupAil, netAil, custTotal: sumCust, leadTotal, platTotal, posCount: allocs.length, allocs };
}

// 钱包免 Gas 签名文案（前后端必须一字不差）
export function claimText(addr, amtStr, ts) {
  return "AiLGNS 撮合 LP · 申请领取收益\n钱包地址：" + low(addr) + "\n申请数量：" + String(amtStr || "") + " AiLGNS\n时间：" + ts;
}

export function exitText(addr, posId, ts) {
  return "AiLGNS 撮合 LP · 申请到期撤出\n钱包地址：" + low(addr) + "\n仓位编号：" + String(posId || "") + "\n时间：" + ts;
}

export function adminText(addr, action, ref, ts) {
  return "AiLGNS 撮合 LP · 管理确认\n操作钱包：" + low(addr) + "\n动作：" + String(action || "") + "\n单号：" + String(ref || "-") + "\n时间：" + ts;
}
