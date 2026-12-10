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
  },
  "0x965c34c0071d7b3071cc60cb5a9be63c19e9c6a2": {
    reason: "2026-12-09 钱包被植入恶意 EIP-7702 自动扫币合约，12 秒内被盗走 25,000 LGNS，防盗冻结严禁原路退款（工单 #712）",
    ticketId: "712",
    kind: "stolen",
    at: 1796807500000,
  },
};

// ☠️ 已确认的恶意 EIP-7702 自动扫币委托合约（仅拦截已核实的恶意合约，不误伤 OKX/MetaMask 等正常 7702 智能钱包）
export const MALICIOUS_7702 = {
  "0xdd849b61783dec0c669c4448b5ae23546f7763c3": "2026-12-09 恶意 EIP-7702 自动扫币合约（工单 #712 盗刷 25,000 LGNS）",
};

export const isFlagged = (a) => !!FLAGGED[String(a || "").toLowerCase()];

export function getRefundBlockInfo(addr, dynamicMap) {
  const a = String(addr || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) return null;
  if (dynamicMap && dynamicMap[a]) {
    const d = dynamicMap[a];
    return {
      addr: a,
      kind: d.kind === "hacker" ? "hacker" : "stolen",
      reason: String(d.reason || "已列入防盗冻结黑名单，严禁原路退款给黑客"),
      ticketId: String(d.ticketId || ""),
      source: "dynamic",
      at: Number(d.at) || 0,
      by: String(d.by || ""),
    };
  }
  if (STOLEN_VICTIMS[a]) {
    const s = STOLEN_VICTIMS[a];
    return {
      addr: a,
      kind: s.kind || "stolen",
      reason: s.reason,
      ticketId: s.ticketId || "",
      source: "static",
      at: Number(s.at) || 0,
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
    };
  }
  return null;
}

export function listStaticBlacklist() {
  const out = [];
  for (const [addr, s] of Object.entries(STOLEN_VICTIMS)) {
    out.push({ addr, kind: s.kind || "stolen", reason: s.reason, ticketId: s.ticketId || "", source: "static", at: Number(s.at) || 0 });
  }
  for (const [addr, why] of Object.entries(FLAGGED)) {
    out.push({ addr, kind: "hacker", reason: "涉嫌盗号黑客地址：" + why, ticketId: "", source: "static", at: 0 });
  }
  return out;
}
