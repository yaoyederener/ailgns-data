// 🛡️ 全链授权安全中心 · 统一合约分类、高危黑名单与按链隔离官方协议库（7 链：Anubis + 6 EVM 外链）
// 优先级铁律：critical（高危/黑名单/漏洞/假币/恶意7702）> ours（AiLGNS 本站合约，限 Anubis）> official（按链隔离官方/公认大协议）> unknown（其它外部授权，支持一键取消）
import { ADDRESSES } from "./addresses.js";
import { FLAGGED, MALICIOUS_7702, SAFE_7702 } from "./flagged.js";

const low = (s) => String(s || "").trim().toLowerCase();

function normalizeMap(obj) {
  const out = {};
  if (!obj || typeof obj !== "object") return out;
  for (const [k, v] of Object.entries(obj)) {
    const lk = low(k);
    if (lk) out[lk] = v;
  }
  return out;
}

// 🚨 1. 必查跨链高危/已遭利用/废弃漏洞合约（哪怕第三方索引宕机，后端 Multicall3 / Anubis 仍强制独立分片直查）
export const WATCHLIST_CRITICAL_SPENDERS = [
  {
    id: "relay_depository_hacked",
    name: "Relay Depository（2027-01-01 被盗合约）",
    addr: "0x4cd00e387622c35bddb9b4c962c136462338bc31",
    reason: "2027-01-01 Relay 跨链协议安全事件被盗合约（官方已全链暂停）；若曾给过代币授权建议立即撤销",
  },
  {
    id: "butter_v30",
    name: "Butter Network Router V3.0",
    addr: "0xee030ec6f4307411607e55acd08e628ae6655b86",
    reason: "2026-12-24 漏洞主合约，已被黑客利用旧代币授权盗币 · 必须立即撤销",
  },
  {
    id: "butter_v31",
    name: "Butter Network Router V3.1",
    addr: "0xee0319cf0bca5d09333f9f6277743e8de31bd69a",
    reason: "Butter Network 同系旧版高危路由合约 · 建议立即撤销",
  },
  {
    id: "socket_gateway",
    name: "Socket / Bungee 旧漏洞网关",
    addr: "0x3a23f943181408eac424116af7b7790c94cb97a5",
    reason: "曾发生重大授权盗币漏洞，官方已公告要求撤销历史授权",
  },
  {
    id: "sushi_rp2",
    name: "SushiSwap RouteProcessor2（旧漏洞）",
    addr: "0x044b75f554b886a065b9567891e45c79542d7357",
    reason: "历史授权漏洞合约，官方已弃用并要求立即撤销",
  },
  {
    id: "multichain_v4",
    name: "Multichain / Anyswap 旧跨链桥",
    addr: "0x6b7a87899490ece95443e979ca9485cbe7e71522",
    reason: "Multichain 已停运且存在控制权风险，必须立即撤销",
  },
  {
    id: "multichain_v5",
    name: "Multichain Router V4（已停运）",
    addr: "0xba8da9dcf11b50b03fd5284f164ef5cdef910705",
    reason: "Multichain 已停运高危旧桥，必须立即撤销",
  },
  {
    id: "multichain_v6",
    name: "Multichain Router V6（已停运）",
    addr: "0xd1c5966f9f5ee6881ff6b261bbeda45972b1b5f3",
    reason: "Multichain 已停运高危旧桥，必须立即撤销",
  },
  {
    id: "transitswap_old",
    name: "TransitSwap 旧漏洞路由",
    addr: "0xed1afc8c4604958c2f38a3408fa63b32e737c428",
    reason: "历史授权漏洞合约，存在盗币风险",
  },
  {
    id: "phishing_approval_proxy",
    name: "恶意钓鱼 ApprovalProxy",
    addr: "0xbbbfd134e9b44bfb5123898ba36b01de7ab93d98",
    reason: "已被安全引擎标记为钓鱼盗币合约（phishing / stealing_attack），请立即撤销",
  },
];

// 🚨 2. 全量高危/假币/钓鱼黑名单索引（含跨链漏洞 + 站内实名核实黑客/假币合约）
export const CRITICAL_MAP = {};
for (const sp of WATCHLIST_CRITICAL_SPENDERS) {
  CRITICAL_MAP[low(sp.addr)] = { name: sp.name, reason: sp.reason };
}
const PHISHING_PROXY = "0xbbbfd134e9b44bfb5123898ba36b01de7ab93d98";
// 站内实名核实的假 AILGNS 仿冒交易合约与收款地址（与 scan.js FAKE 同步）
export const FAKE_CONTRACTS = [
  "0xdf14564c8a4a6a55a1dc5ed0e966c414c1e22092",
  "0x94ad9d377ce48ee83487cdd3f78f3e07a2b4d8f5",
  "0x78e126b836e40b9fb6d937629fa9ef7d78a59d48",
  "0xdd5e47faa3c5e54e46dbd2c2d5c4930c4f4d0a1d",
  "0x93f3b88539076bb8a71eb4fabdf9bdc87c01aa71",
  "0xdc786545eabd4dd569b69f25f0d41d3bb9eda142",
  "0x592546753d8dcb268ffcfd6b7bcb602ebc1224cf",
  "0xf99a3cd817a6f9e0372ed6c42bf2b3bc2e724bfc",
  "0x79ee8e9420e9af490a7195633c95b3913a852867",
  "0x8da1aad78fdc8348b43d64dad1b612a1f957caff",
  "0xb18f0a4d5911fc78cd6151ca014f15653ac285f1",
];
for (const a of FAKE_CONTRACTS) {
  CRITICAL_MAP[low(a)] = {
    name: "假 AiLGNS / 仿冒划币合约",
    reason: "已被站内核实的假币 / 仿冒划币合约，请立刻撤销授权",
  };
}
// 站内报案黑客地址（lib/flagged.js）
for (const [a, why] of Object.entries(FLAGGED)) {
  const la = low(a);
  if (!CRITICAL_MAP[la]) {
    CRITICAL_MAP[la] = { name: "已报案黑客风险地址", reason: why };
  }
}

// Anubis 强制必查高危 spender 完整并集（11 个假币/仿冒合约 + 全部 FLAGGED 黑客 + 钓鱼代理 + 8 大跨链漏洞合约）
export const ANUBIS_CRITICAL_SPENDERS = Array.from(new Set([
  ...FAKE_CONTRACTS.map(low),
  ...Object.keys(FLAGGED).map(low),
  PHISHING_PROXY,
  ...WATCHLIST_CRITICAL_SPENDERS.map((s) => low(s.addr)),
]));

// ☠️ 3. EIP-7702 委托黑/白名单（全部键名强制小写归一化 + 按链隔离）
export const EIP7702_MALICIOUS = normalizeMap(MALICIOUS_7702);
export const EIP7702_SAFE_ANUBIS = normalizeMap(SAFE_7702); // 实链 SHA-256 哈希钉死
export const EIP7702_KNOWN_OFFICIAL = normalizeMap({
  // 本站 V5 被盗资产抢回执行器（严格限 Anubis 链）
  "0x3f5406334b764595b0c64a68534eb394d2397e3d": {
    name: "AiLGNS 官方 V5 资产抢回执行器",
    chains: ["anubis"],
  },
  // 本站 V4 被盗资产抢回执行器（历史版本，严格限 Anubis 链）
  "0xb987525b8940c171d0694ca1f6f670227decd2d0": {
    name: "AiLGNS 官方 V4 资产抢回执行器",
    chains: ["anubis"],
  },
  // MetaMask 官方 EIP-7702 Smart Account Delegator（多链主流 EVM）
  "0x63c0c19a282a1b52b07dd5a65b58948a07dae32b": {
    name: "MetaMask 官方智能账户（7702 Delegator）",
    chains: ["ethereum", "polygon", "bsc", "arbitrum", "base", "optimism"],
  },
});

// ✅ 4. AiLGNS 本站合约表（自动同步 lib/addresses.js 全部 k === "contract"，严格仅限 Anubis 主链）
export const AILGNS_CONTRACTS = {};
for (const item of ADDRESSES) {
  if (item && item.k === "contract" && item.a) {
    const la = low(item.a);
    if (!AILGNS_CONTRACTS[la]) AILGNS_CONTRACTS[la] = item.n;
  }
}

// 🏛 5. Anubis / Origin / Helix / RocketSwap 官方合约清单（与 scan.js OFFICIAL 严格对齐，仅限 Anubis 链）
export const ANUBIS_OFFICIAL = normalizeMap({
  "0xf7e78f731dcdaa18a9a1cbeac6e73590e1128cc4": "官方账户 Accountant",
  "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb": "AiLGNS 官方代币",
  "0x39ba6313f3c59cac5611b8cf308d084551e9d60f": "AiLGNS/A 官方池",
  "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0": "AiLGNS/DAI 官方池",
  "0xbfaae809c1803ec4ae73a506309b3036c48d65a8": "AiLGNS/gLGNS 官方池",
  "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2": "AiLGNS/LGNS 官方池",
  "0x8a36a456e95cd55ea8cbd79ccc798fd1f716db68": "AiLGNS/USDT 官方池",
  "0xa921267c56b3a57696d6fd7949c9fad0a8e0c177": "A 官方代币",
  "0xda24d74aa53c68911648b90a23517f8a92d3e730": "A/DAI 官方池",
  "0xb39d8759d59592363395e4c66a3d4e4acc9bc09d": "销毁 NFT 工厂",
  "0x70a7e5e20b4f416e802c2297be7ac229467ef788": "官方账户 Burn Queue",
  "0x616799578b7a9fcff46b6519c2460d07fba8cfd3": "社区基金",
  "0x3deea5f638ca0dfb03a0873cf4c0b90ba50e1aa2": "社区金库",
  "0x2e0d9d461a1b567112a9b824d939fb583853daa7": "每日结算",
  "0x621e693a002f13fc0d87fdcd00de2c8bafceed04": "DAI/USD 预言机",
  "0x0645460f6f485153775154451fe1322fdbb2233c": "生态储备",
  "0x6aab661e1a99b20d1dae581ab0e1250e6f753a19": "排放计划",
  "0x6c5352e15a8327c3f44898fe220100edc2989c58": "纪元时钟",
  "0xaf6f4e641c86a25518509bc840051a8652af598a": "官方池子工厂",
  "0x7088e192b9b7f41a07bb3f79378e13454d8a80d5": "手续费归集",
  "0x6ee8344ae4785af3099b3dc5e603d88babce0ecb": "官方账户 Fundraise Importer",
  "0xb8bc3c6b90aadd9aff393ecb4297b7fd6876f510": "Gauge 健康度",
  "0x5ddc8a13eabda89593beb885ab8b2afda26a3587": "流动性池 LP 质押",
  "0x8b52b9e85f7ce788c2c141cc2eb98965c705abb0": "Gauge 登记",
  "0xdb752f219a79c8d9d6f6674e5ea295c2c5431d1f": "Gauge 金库",
  "0x81a42a20f754dbecf7aee69685d844a880dea618": "Gauge 投票",
  "0x1a5007a65610b1b55c0d78626b0b7fe1c590feec": "治理激励金库",
  "0x2628aad0b92e319d444b40201a96487fc6f6555d": "官方账户 Health Feeder",
  "0x0527935979d10685b8571fa02a8dedbd6f3024e3": "Helix 路由（添加流动性）",
  "0x22841307af7e663f8ce784230c8f8e10a46888cf": "保险金库",
  "0x9fafb6998eac3bc221da7b26d70373533b312914": "官方账户 Keeper",
  "0xa4e362201f74a9ea4f227b941026ce6c9397c196": "Helix LFEO",
  "0xa4e3622098723a9b9f1fa61b3033c20cc98f3274": "Helix LFEO 返还合约",
  "0xf61c45b0e63623231a874f2a2df03bf9f6abad9f": "官方账户 Lfeo Syncer",
  "0xb975fd9b03ff440d6a43a52a7f072154cb520a4b": "LGNS 销毁入口",
  "0xf73d1c309ea87a0bf8b6896d49349321242061ab": "LP 空投分发",
  "0xf0e9ec153f68bfa2fc8c76165db2b80579dcb217": "LP 空投金库",
  "0x732e959fed889626686f9fbe57233fe32b771963": "价格预言机",
  "0x8da328455407aba25e46b4bc270672e208b4eda1": "官方账户 Oracle Updater",
  "0x825d1b92d9cb744c9583999b6f57893e96d9b9c7": "POL 金库",
  "0x9e68f61e2615cc1d2c4a2d0026bfc1ebfdf68c1b": "Power 账本",
  "0xa69a60b8d97d43031c00f16742eb6989553796fc": "Power 账本查询",
  "0x9120720b1bfd3e06fd5295fa2b4182859d178e30": "官方账户 Pp Admin",
  "0x18f46e10cc82fd4dc8fcd7844170f871cc87ce78": "官方账户 Pp Keeper",
  "0x2c36beff699ba473d7bb0eb829d1fe723eeed963": "价格平衡执行",
  "0x915527db1ac1444c454346f6076381a0b75c5a2c": "价格保护金库",
  "0x77e6ab1c5557fd456b0656304e0e5c02a6d7dcca": "生产 NFT",
  "0x27cb55ee75e777ff972b74b6e68782d12bd4ec46": "协议储备",
  "0xb16325f0565a2d83031735a7ac6495b5bc72e422": "风控合约",
  "0x99d9bd14dbd760785acfd8f816c0348f0e88fe60": "官方账户 Risk Feeder",
  "0x156befcce20fa219caa5bc31b67909337ba41efd": "机器人参数时间锁",
  "0xf7cdc210aea57ebdb6cb3e53e1526bea31c0c3a6": "官方账户 Robot Treasury",
  "0xd56603bbe579ebf742cebdbca3af2c69f8152233": "机器人升级时间锁",
  "0xf55f487df255c41a5d40c14faa917ffda8d7defd": "官方账户 Root Finalizer",
  "0xefcba560a18210a2c7103a09ddcd24a5fde5afda": "卖出手续费转换",
  "0xe925d91d226f2c2a8cf357f421582b25738d9e97": "官方账户 Token Initial Fee",
  "0xe98f3366ac45a799531e5e779079b364fabccc00": "官方账户 Token Operator",
  "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad": "Helix 涡轮",
  "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e": "Anubis USDT 代币",
  "0xf14c0e3da42fc36a416e6036dc4c7ca0375b734f": "USDT/DAI 官方池",
  "0x52d7f7745d4ba3de6c3a0b503815878aee7edf14": "veAiLGNS 投票权",
  "0x853aa8e3a3c55d7124c0f8bc2cca826645fb0f15": "记账合约",
  "0x31fe4354218e387a236c531c5ccee8149474e773": "活跃积分销毁",
  "0x1e5feec473f7f445fc7f5feec0beabb2270b0b4e": "活跃积分质押",
  "0xebd08fa8768c366fcccd8130aa3c0b35dc50f9a6": "官方聚合器",
  "0x58839f46bd0e3f4494e2beb8ca93da9352208615": "AWAKE NFT 卡牌",
  "0xf190ab12b73bfe1b626379af96e8f1859ec91f20": "债券质押",
  "0x4d47845750185bc654da1a6a571e5a13e6506929": "Anubis 官方跨链桥",
  "0x11b10c9827c5b7071e96fcaa143b4e6e86b17c69": "销毁债券",
  "0x3f403751975e1eb06d95901f7ff246513444e71f": "销毁债券（固定）",
  "0x6170743b440696e17c9c0dbc551e0b8c010694d8": "销毁债券奖励发放",
  "0xf7a0cacdf0810609ee5618247c4121b799e41664": "蛛网奖励发放",
  "0xc9f9a8a2dbf8188ad6610e0239105cabe67c4993": "Origin 社区合约",
  "0x943c6462d9a5a3ccadc12ef6ad34b9518e6128f6": "贡献积分",
  "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14": "Anubis DAI",
  "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d": "gLGNS/DAI 官方池",
  "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0": "LGNS/DAI 官方池",
  "0x579a71890ae0e99806f75cd2e006bb07559c3b49": "DAO 发放",
  "0xcaf7a121ae9a36606caee1e177797143a2a5c777": "DAO 投票",
  "0x5584cdeb1369673c91c6ad7ebea0ce7cb630ce60": "折扣质押",
  "0x030590921e9841e1d2104642ed285c83b5f0ddb5": "募集合约",
  "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c": "gLGNS 官方代币",
  "0xac9e27714266766ab0a6908c6ccd899e7f90108f": "gLGNS 线性释放",
  "0xa3007b26b64f0f43b56c8c67a12917faab02fc42": "治理 NFT 铸造",
  "0x5e6d77f8071642561c999e97c1022108b8d5de57": "IDO 账本",
  "0xb4e5b7665186229d8a5b0ba3706c5c119dd1b47b": "指数预言机",
  "0xf7788f5a5cbbafac4120c63c79dcd9f1931c7824": "即时质押",
  "0x8c6c69d640a392645ebcd021d3bfd8dd177ccefb": "Kopek",
  "0x4d1d808a081fdac440703b3765fc61f8028c06b8": "LGNS 官方代币",
  "0x4ff8e905ab40ed18355b0b2c0dfae8213d5d8d90": "LGNS ILO",
  "0x88ea98af226cd4402a3873400308a4d78784ece6": "LGNS 长期质押 360 天",
  "0x04ed22c6d1d020a9b5e032e93d79ab28293ef72f": "LGNS 长期质押 600 天",
  "0x6d59827207b1e9ca32ea9b6247270a0e7023d9a9": "官方抽奖",
  "0x0664f1369209677fecb279f5ec3df1e53a22212e": "新涡轮",
  "0x229e0aa54ebcfd887a1c06bc649ad1afca87486a": "新涡轮 4x",
  "0x8250f8eeaae5b6e21043fbd8c61c70e1b0906109": "新涡轮（社区）",
  "0x71b514b8d08f61e39e24442c2fc83297584c1dd6": "新涡轮社区发放",
  "0xbe1eca1b4cb8aef5055feb146e1f9285167fb0e2": "推广 Kedi",
  "0x2243ae29f73137d678197b61b0621ae942845b8c": "sLGNS（质押凭证）",
  "0x7a2e3fa6ea60437f0441b8eb5e60674b80339228": "LGNS 官方质押",
  "0x3e412e02b6157fbe80b6c6697f3ce1142e629019": "官方兑换路由（DEX）",
  "0x92b53785090f6fe0717ca3cf5db8f8040d3b070b": "Origin 涡轮",
  // RocketSwap & GaleBridge on Anubis
  "0x8df61e2a082f8b0bce37c81577a86803495a0257": "RocketSwap 通用路由",
  "0x6efe5f61af18fde03d0058f98d4f2bea060748a4": "RocketSwap Permit2",
  "0xd1a5c8492ed1773ca0f1a97abad71afb122a750a": "GaleBridge 跨链桥（Anubis）",
  "0x6c18c9226c30bd3057b9606ba5b506efd4c2506a": "GaleBridge 跨链桥（Anubis V2）",
});

const ALL_EXT = ["ethereum", "polygon", "bsc", "arbitrum", "base", "optimism"];

// 🏛 6. 外链（Polygon / BSC / ETH / Arbitrum / Base / Optimism）按链隔离公认官方协议
// 严格禁止在 Anubis 链匹配外链地址；单链协议明确限定 chains，防跨链同址冒充！
export const EXTERNAL_OFFICIAL = normalizeMap({
  // Anubis / Gale / 本站直连跨链与聚合官方协议
  "0x8932fe7726c1ee743f662f485c3e5a5d1d595f71": { name: "Anubis 官方跨链桥", chains: ["polygon", "bsc", "ethereum"] },
  "0xc615f91a31791f1bf4ac7f7fdc60525bf1804186": { name: "GaleBridge 官方跨链桥", chains: ["polygon", "bsc", "ethereum", "arbitrum", "base"] },
  "0xa2c1ec79872d2c961cbd33ef750659e3b2439647": { name: "GaleBridge 官方跨链桥（V2）", chains: ["polygon", "bsc", "ethereum", "arbitrum", "base"] },
  "0x6131b5fae19ea4f9d964eac0408e4408b66337b5": { name: "KyberSwap 官方路由", chains: ALL_EXT },
  "0x6a000f20005980200259b80c5102003040001068": { name: "ParaSwap Augustus V6.2", chains: ALL_EXT },
  "0x6352a56caadc4f1e25cd6c75970fa768a3304e64": { name: "OpenOcean 官方聚合路由", chains: ALL_EXT },
  // 2027-01-01：Relay 发生安全事件，已暂时移出安全白名单（被盗合约 0x4cd0…bc31 已进 WATCHLIST_CRITICAL_SPENDERS 高危必查名单）
  "0x2df1c51e09aecf9cacb7bc98cb1742757f163df7": { name: "Hyperliquid 官方 Arbitrum 桥", chains: ["arbitrum"] },
  // Origin Polygon 生态官方质押/债券合约
  "0x1964ca90474b11ffd08af387b110ba6c96251bfc": { name: "Origin LGNS 官方质押（Polygon）", chains: ["polygon"] },
  // OKX DEX 官方 TokenApprove（严格按链绑定）
  "0x40aa958dd87fc8305b97f2ba922cddca374bcd7f": { name: "OKX DEX 官方授权合约（ETH）", chains: ["ethereum"] },
  "0x2c34a2fb1d0b4f55de51e1d0bdefaddce6b7cdd6": { name: "OKX DEX 官方授权合约（BSC）", chains: ["bsc"] },
  "0x3b86917369b83a6892f553609f3c2f439c184e31": { name: "OKX DEX 官方授权合约（Polygon）", chains: ["polygon"] },
  "0x70cbb871e8f30fc8ce23609e9e0ea87b6b222f58": { name: "OKX DEX 官方授权合约（Arbitrum）", chains: ["arbitrum"] },
  "0x57df6092665eb6058de53939612413ff4b09114e": { name: "OKX DEX 官方授权合约（Base）", chains: ["base"] },
  "0x68d6b739d2020067d1e2f713b999da97e4d54812": { name: "OKX DEX 官方授权合约（Optimism）", chains: ["optimism"] },
  "0x3b3ae790df4f312e745d270119c6052904fb6790": { name: "OKX DEX 官方聚合路由", chains: ALL_EXT },
  // Uniswap & Permit2（确定性 CREATE2 多链部署）
  "0x000000000022d473030f116ddee9f6b43ac78ba3": { name: "Uniswap Permit2 官方合约", chains: ALL_EXT },
  "0x7a250d5630b4cf539739df2c5dacb4c659f2488d": { name: "Uniswap V2 官方路由", chains: ["ethereum"] },
  "0xe592427a0aece92de3edee1f18e0157c05861564": { name: "Uniswap V3 官方路由", chains: ["ethereum", "polygon", "arbitrum", "optimism"] },
  "0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45": { name: "Uniswap SwapRouter02", chains: ["ethereum", "polygon", "arbitrum", "optimism"] },
  "0x2626664c2603336e57b271c5c0b26f421741e481": { name: "Uniswap SwapRouter02（Base）", chains: ["base"] },
  "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad": { name: "Uniswap Universal Router", chains: ["ethereum", "base", "arbitrum", "optimism"] },
  "0x66a9893cc07d91d95644aedd05d03f95e1dba8af": { name: "Uniswap Universal Router V2", chains: ALL_EXT },
  "0xec7be89e9d109e7e3fec59c222cf297125fefda2": { name: "Uniswap Universal Router（Polygon）", chains: ["polygon"] },
  "0xef1c6e67703c7bd7107eed8303fbe6ec2554bf6b": { name: "Uniswap Universal Router（旧版）", chains: ["ethereum", "polygon", "arbitrum", "optimism"] },
  "0xc36442b4a4522e871399cd717abdd847ab11fe88": { name: "Uniswap V3 LP 管理合约", chains: ["ethereum", "polygon", "arbitrum", "optimism"] },
  // PancakeSwap & QuickSwap
  "0x10ed43c718714eb63d5aa57b78b54704e256024e": { name: "PancakeSwap V2 官方路由", chains: ["bsc"] },
  "0x13f4ea83d0bd40e75c8222255bc855a974568dd4": { name: "PancakeSwap V3 SmartRouter", chains: ["bsc", "ethereum", "arbitrum", "base"] },
  "0xd9c500dff816a1da21a48a732d3498bf09dc9aeb": { name: "PancakeSwap Universal Router", chains: ["bsc", "ethereum", "arbitrum", "base"] },
  "0xa5e0829caced8ffdd4de3c43696c57f7d7a678ff": { name: "QuickSwap V2 官方路由（Polygon）", chains: ["polygon"] },
  "0xf5b509bb0909a69b1c207e495f687a596c168e12": { name: "QuickSwap V3 官方路由（Polygon）", chains: ["polygon"] },
  "0x8ef88e4c7cfbbac1c163f7eddd4b578792201de6": { name: "QuickSwap V3 LP 管理合约", chains: ["polygon"] },
  // 1inch / 0x / MetaMask / Aave / EigenLayer / Seaport / 知名正规桥
  "0x1111111254fb6c44bac0bed2854e76f90643097d": { name: "1inch 官方路由 V4", chains: ALL_EXT },
  "0x1111111254eeb25477b68fb85ed929f73a960582": { name: "1inch 官方路由 V5", chains: ALL_EXT },
  "0x111111125421ca6dc452d289314280a0f8842a65": { name: "1inch 官方路由 V6", chains: ALL_EXT },
  "0xdef1c0ded9bec7f1a1670819833240f027b25eff": { name: "0x Exchange Proxy 官方路由", chains: ALL_EXT },
  "0x0000000000001ff3684f28c67538d4d072c22734": { name: "0x AllowanceHolder 官方合约", chains: ALL_EXT },
  "0x881d40237659c251811cec9c364ef91dc08d300c": { name: "MetaMask 官方 Swap 路由", chains: ALL_EXT },
  "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2": { name: "Aave V3 官方池（ETH）", chains: ["ethereum"] },
  "0x794a61358d6845594f94dc1db02a252b5b4814ad": { name: "Aave V3 官方池（Polygon/Arb/OP）", chains: ["polygon", "arbitrum", "optimism"] },
  "0xa238dd80c259a72e81d7e4664a9801593f98d1c5": { name: "Aave V3 官方池（Base）", chains: ["base"] },
  "0x858646372cc42e1a627fce94aa7a7033e7cf075a": { name: "EigenLayer 官方 StrategyManager", chains: ["ethereum"] },
  "0x0000000000000068f116a894984e2db1123eb395": { name: "OpenSea Seaport 1.6", chains: ALL_EXT },
  "0x00000000000001ad428e4906ae43d8f9852d0dd6": { name: "OpenSea Seaport 1.4", chains: ALL_EXT },
  "0x337685fdab40d39bd02028545a4ffa7d287cc3e2": { name: "Mayan 官方跨链协议", chains: ALL_EXT },
  "0x7e7a0e201fd38d3adaa9523da6c109a07118c96a": { name: "Synapse 官方跨链桥", chains: ALL_EXT },
});

const cleanText = (s, maxLen = 40) => String(s || "").replace(/[\x00-\x1f<>"'`]/g, "").trim().slice(0, maxLen);

/**
 * 判断 GoPlus address_info 是否带有恶意/钓鱼/可疑标记
 */
export function isGoPlusMalicious(goplusInfo) {
  if (!goplusInfo || typeof goplusInfo !== "object") return false;
  if (Array.isArray(goplusInfo.malicious_behavior) && goplusInfo.malicious_behavior.filter(Boolean).length > 0) return true;
  if (Number(goplusInfo.doubt_list) === 1) return true;
  if (Number(goplusInfo.is_malicious_address) === 1) return true;
  if (String(goplusInfo.phishing_activities) === "1" || String(goplusInfo.stealing_attack) === "1") return true;
  if (String(goplusInfo.cybercrime) === "1" || String(goplusInfo.blacklist_doubt) === "1") return true;
  return false;
}

/**
 * 统一对任意 spender 合约分级标注（严格按链隔离）：
 *   tier: "critical"（🚨高危） | "unknown"（⚠️其它外部授权） | "official"（🏛官方/知名协议） | "ours"（✅AiLGNS本站合约）
 */
export function classifySpender(chainKey, spenderAddr, goplusInfo) {
  const a = low(spenderAddr);
  const ck = low(chainKey);
  // 1) 最高优先级：本地黑名单 / 漏洞 / 假币 / 报案地址
  if (CRITICAL_MAP[a]) {
    return {
      tier: "critical",
      badge: "高危漏洞/黑名单",
      name: CRITICAL_MAP[a].name,
      reason: CRITICAL_MAP[a].reason,
    };
  }
  // 2) GoPlus 实时恶意/钓鱼/可疑标记（优先级高于一切白名单）
  if (isGoPlusMalicious(goplusInfo)) {
    const malBeh = Array.isArray(goplusInfo && goplusInfo.malicious_behavior)
      ? goplusInfo.malicious_behavior.map((x) => cleanText(x, 28)).filter(Boolean)
      : [];
    const cname = cleanText(goplusInfo && (goplusInfo.tag || goplusInfo.contract_name), 36);
    return {
      tier: "critical",
      badge: "恶意/钓鱼风险",
      name: cname ? (cname + "（高危）") : "恶意/可疑风险合约",
      reason: malBeh.length
        ? ("安全引擎检出风险行为：" + malBeh.slice(0, 3).join(", ") + "，建议立即撤销")
        : "被安全引擎标记为可疑风险合约（doubt_list），建议立即撤销",
    };
  }
  // 3) AiLGNS 本站部署合约（严格仅限 Anubis 链）
  if (ck === "anubis" && AILGNS_CONTRACTS[a]) {
    return {
      tier: "ours",
      badge: "AiLGNS 本站合约",
      name: AILGNS_CONTRACTS[a],
      reason: "本站已公开登记合约，正常交易/质押/域名功能所需",
    };
  }
  // 4) Anubis 官方 / Origin / Helix / RocketSwap / GaleBridge（严格仅限 Anubis 链）
  if (ck === "anubis" && ANUBIS_OFFICIAL[a]) {
    return {
      tier: "official",
      badge: "官方合约",
      name: ANUBIS_OFFICIAL[a],
      reason: "Anubis / Origin / Helix 官方公开合约",
    };
  }
  // 5) 外链按链隔离的公认官方协议（严禁在 Anubis 链或非目标链匹配！）
  const extEntry = ck !== "anubis" ? EXTERNAL_OFFICIAL[a] : null;
  if (extEntry && Array.isArray(extEntry.chains) && extEntry.chains.includes(ck)) {
    return {
      tier: "official",
      badge: "官方协议",
      name: extEntry.name,
      reason: "主流公认官方协议合约，如仍在用可保留，不用也可按需取消",
    };
  }
  // 6) GoPlus 明确标记 trust_list===1 的知名正规协议
  if (ck !== "anubis" && Number(goplusInfo && goplusInfo.trust_list) === 1) {
    const tname = cleanText(goplusInfo && (goplusInfo.tag || goplusInfo.contract_name), 36);
    return {
      tier: "official",
      badge: "已知正规协议",
      name: tname || "已知正规协议合约",
      reason: "已通过安全引擎信任名单核验的协议合约",
    };
  }
  // 7) 其余一律归为「其它外部/未知授权」（橙色标注，支持一键取消全部其它授权）
  const rawName = cleanText(goplusInfo && (goplusInfo.tag || goplusInfo.contract_name), 36);
  const isContract = goplusInfo && goplusInfo.is_contract !== undefined ? Number(goplusInfo.is_contract) : 1;
  const displayName = isContract === 0
    ? "外部个人钱包地址（EOA）"
    : (rawName && !/^(ERC1967Proxy|TransparentUpgradeableProxy|Proxy|BeaconProxy|AdminUpgradeabilityProxy)$/i.test(rawName)
      ? ("未知合约 · " + rawName.slice(0, 28))
      : "未知外部合约");
  return {
    tier: "unknown",
    badge: isContract === 0 ? "外部地址" : "未知合约",
    name: displayName,
    reason: isContract === 0
      ? "授权给了普通个人钱包地址而非官方协议，强烈建议撤销"
      : "不在本站及官方白名单中，如不认识或不再使用建议一键取消",
  };
}
