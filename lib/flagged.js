// ⚠️ 涉嫌盗号的钱包（站长 2026-11-24：「全站将他的钱包标记下」）
// 2026-11-22 晚有客户被冒充客服的骗子骗走助记词，两个钱包里约 300 个创世域名被一笔一笔转到下面两个钱包，到手就在域名市场 2～3 DAI 抛售（工单 #429，链上逐笔核过）。
// 合约拦不了（合约不设管理权限），只能在网站这头做：域名市场接口不再给出它们的挂单（列表、一键扫单、AI 推荐都读这个接口），页面上地址旁边挂警告（scan.js 的 A.FLAG，要和这里保持一致）。
// 加人之前先在链上核实，名单只放有受害人报案、链上对得上的地址。
export const FLAGGED = {
  "0x63bd82a6b92baaf35aa21ab9aebbc22d56656069": "2026-11-22 接收被盗创世域名 281 个",
  "0xc5e29a77f8c5d800f9ef43df137fcb54b1503b2e": "2026-11-22 接收被盗创世域名 27 个；2026-12-10 持续秒转被盗钱包 0x4ee1…7e01 资产",
  // 站长 2026-12-05「加进名单」：假 AILGNS 的收款地址，也是划币合约 0x93f3…aa71 的操作人；12-05 11:10 用客户 11-27 给过的授权划走 1.18 个 AiLGNS（客户报案，链上核过）
  "0x8da1aad78fdc8348b43d64dad1b612a1f957caff": "2026-12-05 用客户给过的授权划走 AiLGNS（假 AILGNS 收款地址）",
  // 站长 2026-12-10：工单 #712/#719，2026-12-09 通过恶意 EIP-7702 扫币合约在 12 秒内盗走 25,000 LGNS 的黑客收款地址
  "0x68d1e337ab00b27593349129cdaf61232d43672f": "2026-12-09 通过恶意 EIP-7702 扫币合约盗走受害人 25,000 LGNS（工单 #712）",
  // 站长 2026-12-11：冒充被盗受害人提交假工单 #779 企图骗退 15,500 LGNS 的黑客空钱包，及同案 04:57 盗刷 0x4ee1…7e01 的关联黑客地址
  "0x4c53c44961422fedfc6ee6ef7f893b3e02cc312e": "2026-12-11 冒充被盗钱包 0x4ee1…7e01 提交假工单 #779 企图骗退 15,500 LGNS 的黑客空钱包",
  "0xc80615456610ed7ddcfcaef6b8137d4f2cbc2841": "2026-12-11 盗刷被盗钱包 0x4ee1…7e01（划走 LGNS / gLGNS）的关联黑客地址",
};

// 🚨 已核实被盗的受害人钱包（防盗冻结名单 · 严禁原路退款/打款给黑客，站长 2026-12-10）
// 名单中地址的私钥/助记词已泄露或被植入恶意自动扫币合约，一旦原路退币或打款分红，资产会被黑客在几秒内自动转走。
// 后台同时支持在 #/lpmatch/admin 动态拉黑新发现的被盗钱包（存入 KV lpmatch:blacklist），与此处代码级名单合并生效。
export const STOLEN_VICTIMS = {
  "0x4ee1881324250dfbbe33290ea124c49ca3a97e01": {
    reason: "2026-12-10 钱包被盗（链上核实资产在 13~47 秒内被黑客 0xc5e2…3b2e 自动扫走），防盗冻结严禁原路退款（工单 #758）",
    ticketId: "758",
    kind: "stolen",
    at: 1796939000000,
    // 站长 2026-12-11 已核对失主身份并登记安全新退款地址（工单 #770；链上核验为纯 EOA 钱包，无 EIP-7702 扫币代码）
    safeRefundTo: "0x4cbb7f558ba77c7774fc639ce6ad9ae56cdcb05c",
    safeRefundTicket: "770",
    safeRefundNote: "站长已核实失主身份（工单 #770），仅允许向此核实新地址退款，严禁退回原被盗地址",
    safeRefundAt: 1796964400000,
  },
  "0x965c34c0071d7b3071cc60cb5a9be63c19e9c6a2": {
    reason: "2026-12-09 钱包被植入恶意 EIP-7702 自动扫币合约，12 秒内被盗走 25,000 LGNS，防盗冻结严禁原路退款（工单 #712）",
    ticketId: "712",
    kind: "stolen",
    at: 1796807500000,
  },
};

// ☠️ 已确认的恶意 EIP-7702 自动扫币委托合约（永久最高优先级硬拦截，任何白名单或客户自签均不可绕过）
export const MALICIOUS_7702 = {
  "0xdd849b61783dec0c669c4448b5ae23546f7763c3": "2026-12-09 恶意 EIP-7702 自动扫币合约（工单 #712 盗刷 25,000 LGNS）",
};

// ✅ 已逐字节代码审计确认安全的良性 EIP-7702 钱包委托合约（无管理员后门、不可升级、严格要求 EOA 本人签名）
// 优先级低于静态 MALICIOUS_7702 与后台动态黑名单（如未来发现漏洞，后台一键拉黑可立即覆盖生效），且资金路径强制核对链上实时字节码 SHA-256 哈希钉死！
export const SAFE_7702 = {
  // 2026-12-15 逐字节审计 0xd313...852a (2,725B) 及其不可升级验证器 0x5a5d4df55f3f744886ad216672ec0ebadfaac623 (6,369B)：
  // 0 DELEGATECALL / 0 SELFDESTRUCT / 无代理升级；唯一生效执行入口 (0x9265bb9d / 0x6b47a02c) 强制校验暂停位 + Nonce 位图防重放 + EIP-712 + 协签 + 用户 EOA 自身签名 (ecrecover == CALLER, 否则 revert InvalidSignature)；无管理员绕过能力，风险等同普通 EOA。
  "0xd3135d98a7036605c1dd0117524f22d689b6852a": {
    label: "已代码审计的 Anubis 无 Gas 智能钱包 7702 委托（严格校验 EOA 本人签名，无后门）",
    // SHA-256 of lowercase "0x..." hex string returned by eth_getCode (matches sha256Hex(low(rawImpl)) in functions/api/lpmatch.js)
    codeHash: "388dc2827addb17bf3a38b99f182d75086391605cb72b2c440f2f6857e4961d0",
    codeLen: 2725,
  },
};

export const isFlagged = (a) => !!FLAGGED[String(a || "").toLowerCase()];

function cleanSafeRefund(origAddr, rawAddr, dynamicMap) {
  const s = String(rawAddr || "").toLowerCase().trim();
  if (!/^0x[0-9a-f]{40}$/.test(s)) return "";
  if (s === origAddr) return "";
  if (FLAGGED[s] || STOLEN_VICTIMS[s]) return "";
  if (dynamicMap && dynamicMap[s]) return "";
  return s;
}

export function getRefundBlockInfo(addr, dynamicMap) {
  const a = String(addr || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) return null;
  const st = STOLEN_VICTIMS[a] || null;
  if (dynamicMap && dynamicMap[a]) {
    const d = dynamicMap[a];
    const kind = d.kind === "hacker" ? "hacker" : "stolen";
    const safeRaw = d.safeRefundTo !== undefined ? d.safeRefundTo : (st && st.safeRefundTo);
    const safeTo = kind === "stolen" ? cleanSafeRefund(a, safeRaw, dynamicMap) : "";
    return {
      addr: a,
      kind,
      reason: String(d.reason || (st && st.reason) || "已列入防盗冻结黑名单，严禁原路退款给黑客"),
      ticketId: String(d.ticketId || (st && st.ticketId) || ""),
      source: st ? "both" : "dynamic",
      at: Number(d.at) || (st ? Number(st.at) || 0 : 0),
      by: String(d.by || ""),
      safeRefundTo: safeTo,
      safeRefundTicket: safeTo ? String(d.safeRefundTicket || (st && st.safeRefundTicket) || d.ticketId || "") : "",
      safeRefundNote: safeTo ? String(d.safeRefundNote || (st && st.safeRefundNote) || "") : "",
      safeRefundAt: safeTo ? (Number(d.safeRefundAt) || (st ? Number(st.safeRefundAt) || 0 : 0)) : 0,
    };
  }
  if (st) {
    const safeTo = (st.kind || "stolen") === "stolen" ? cleanSafeRefund(a, st.safeRefundTo, dynamicMap) : "";
    return {
      addr: a,
      kind: st.kind || "stolen",
      reason: st.reason,
      ticketId: st.ticketId || "",
      source: "static",
      at: Number(st.at) || 0,
      safeRefundTo: safeTo,
      safeRefundTicket: safeTo ? String(st.safeRefundTicket || "") : "",
      safeRefundNote: safeTo ? String(st.safeRefundNote || "") : "",
      safeRefundAt: safeTo ? (Number(st.safeRefundAt) || 0) : 0,
    };
  }
  if (FLAGGED[a]) {
    return {
      addr: a,
      kind: "hacker",
      reason: "涉嫌盗号黑客地址：" + FLAGGED[a],
      ticketId: "",
      source: "static",
      at: 0,
      safeRefundTo: "",
      safeRefundTicket: "",
      safeRefundNote: "",
      safeRefundAt: 0,
    };
  }
  return null;
}

export function listStaticBlacklist(dynamicMap) {
  const out = [];
  for (const [addr, s] of Object.entries(STOLEN_VICTIMS)) {
    const safeTo = (s.kind || "stolen") === "stolen" ? cleanSafeRefund(addr, s.safeRefundTo, dynamicMap) : "";
    out.push({
      addr,
      kind: s.kind || "stolen",
      reason: s.reason,
      ticketId: s.ticketId || "",
      source: "static",
      at: Number(s.at) || 0,
      safeRefundTo: safeTo,
      safeRefundTicket: safeTo ? String(s.safeRefundTicket || "") : "",
      safeRefundNote: safeTo ? String(s.safeRefundNote || "") : "",
      safeRefundAt: safeTo ? (Number(s.safeRefundAt) || 0) : 0,
    });
  }
  for (const [addr, why] of Object.entries(FLAGGED)) {
    out.push({ addr, kind: "hacker", reason: "涉嫌盗号黑客地址：" + why, ticketId: "", source: "static", at: 0, safeRefundTo: "", safeRefundTicket: "", safeRefundNote: "", safeRefundAt: 0 });
  }
  return out;
}
