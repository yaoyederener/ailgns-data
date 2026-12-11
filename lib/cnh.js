// 💴 USDT 直转人民币（BAXS 通道内测）核心纯函数：报价计算、HKT 换汇窗口、大陆银行卡与链上格式校验、脱敏
// 严格对齐实测 https://biz.baxs.ca/ 真实通道规则：
//   · 实测已开通充币链仅 3 条：TRC20（USDT，最低 Gas 推荐）、ERC20（USDT）、Solana（USDT）；最小充币 > 1 USDT，0–3 分钟到账
//   · 换汇路径（2 步）：USDT → USD（24h，BAXS 0.3% 手续费）→ USD → CNH（0 USD 费，09:00–次日 07:59 HKT 开放，08:00–09:00 HKT 休市）
//   · 大陆个人银行卡 RMB Settlement：0 CNH 手续费
//   · BAXS 大陆收款人 5 项必填：中文姓名、大陆手机号、身份证号、银行名称、银行卡号（+ 选填备注）

export const CNH_NETS = [
  {
    id: "TRC20",
    label: "Tron (TRC20)",
    short: "TRC20",
    badge: "推荐 · 费最低",
    token: "USDT",
    eta: "0–3 分钟",
    minDeposit: 1.01,
    explorerTx: "https://tronscan.org/#/transaction/"
  },
  {
    id: "ERC20",
    label: "Ethereum (ERC20)",
    short: "ERC20",
    badge: "主网直充",
    token: "USDT",
    eta: "1–3 分钟",
    minDeposit: 1.01,
    explorerTx: "https://etherscan.io/tx/"
  },
  {
    id: "SOL",
    label: "Solana (SOL)",
    short: "Solana",
    badge: "极速秒到",
    token: "USDT",
    eta: "0–2 分钟",
    minDeposit: 1.01,
    explorerTx: "https://solscan.io/tx/"
  }
];

export const CNH_BANKS = [
  "中国工商银行",
  "中国建设银行",
  "中国农业银行",
  "中国银行",
  "招商银行",
  "交通银行",
  "中国邮政储蓄银行",
  "平安银行",
  "浦发银行",
  "中信银行",
  "兴业银行",
  "民生银行",
  "光大银行",
  "广发银行"
];

export const DEFAULT_CNH_CFG = {
  // 2026-12-10 实测 biz.baxs.ca 实时参考参数（可在 #/cnh/admin 随时更新）
  usdtToUsd: 0.99881,
  cryptoFeeBps: 30,      // BAXS USDT→USD 0.30%
  usdToCnh: 6.668,       // BAXS USD→CNH 参考汇率
  rmbTransferFee: 0,     // BAXS RMB Settlement 大陆个人卡 0 CNH
  platformFeeBps: 0,     // 平台测试期默认 0%
  minUsdt: 10,           // 测试默认起兑 10 USDT（BAXS 链上最低入账 > 1 USDT）
  maxUsdt: 50000,
  addrs: { TRC20: "", ERC20: "", SOL: "" },
  paused: false,
  notice: "",
  updatedAt: 0
};

export const CNH_STATUS_META = {
  pending_usdt: { label: "待转入 USDT", step: 1, tone: "wait" },
  paid_usdt: { label: "已提交哈希 · 待核验到账", step: 2, tone: "info" },
  usdt_received: { label: "USDT 已到 BAXS · 待换汇", step: 2, tone: "info" },
  baxs_processing: { label: "BAXS 换汇打款中", step: 3, tone: "proc" },
  done: { label: "人民币已到账", step: 4, tone: "ok" },
  refunded: { label: "已退回 USDT", step: 0, tone: "warn" },
  cancelled: { label: "已取消", step: 0, tone: "muted" }
};

export const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
export const round4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
export const round6 = (v) => Math.round((Number(v) || 0) * 1e6) / 1e6;

export function normalizeCfg(saved) {
  const s = saved && typeof saved === "object" ? saved : {};
  const addrs = s.addrs && typeof s.addrs === "object" ? s.addrs : {};
  const numOr = (v, fb, lo, hi) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    return Math.min(hi, Math.max(lo, n));
  };
  return {
    usdtToUsd: round6(numOr(s.usdtToUsd, DEFAULT_CNH_CFG.usdtToUsd, 0.8, 1.2)),
    cryptoFeeBps: Math.round(numOr(s.cryptoFeeBps, DEFAULT_CNH_CFG.cryptoFeeBps, 0, 500)),
    usdToCnh: round6(numOr(s.usdToCnh, DEFAULT_CNH_CFG.usdToCnh, 4, 12)),
    rmbTransferFee: round2(numOr(s.rmbTransferFee, DEFAULT_CNH_CFG.rmbTransferFee, 0, 500)),
    platformFeeBps: Math.round(numOr(s.platformFeeBps, DEFAULT_CNH_CFG.platformFeeBps, 0, 1000)),
    minUsdt: round2(numOr(s.minUsdt, DEFAULT_CNH_CFG.minUsdt, 2, 10000)),
    maxUsdt: round2(numOr(s.maxUsdt, DEFAULT_CNH_CFG.maxUsdt, 10, 5000000)),
    addrs: {
      TRC20: String(addrs.TRC20 || "").trim(),
      ERC20: String(addrs.ERC20 || "").trim(),
      SOL: String(addrs.SOL || "").trim()
    },
    paused: !!s.paused,
    notice: String(s.notice || "").trim().slice(0, 240),
    updatedAt: Number(s.updatedAt || 0)
  };
}

// 精确复刻 BAXS 两步路径：USDT → USD (-0.3% BAXS 费) → CNH (0 费) → 大陆银行卡 (0 CNH)
export function calcCnhQuote(usdtAmt, rawCfg) {
  const cfg = normalizeCfg(rawCfg);
  const usdt = round2(Number(usdtAmt) || 0);
  if (!(usdt > 0)) {
    return {
      usdt: 0,
      usdGross: 0,
      baxsCryptoFeeUsd: 0,
      platformFeeUsd: 0,
      usdNet: 0,
      cnhGross: 0,
      rmbTransferFee: cfg.rmbTransferFee,
      cnhNet: 0,
      effRate: 0
    };
  }
  const usdGross = round4(usdt * cfg.usdtToUsd);
  const baxsCryptoFeeUsd = round4(usdGross * (cfg.cryptoFeeBps / 10000));
  const platformFeeUsd = round4(usdGross * (cfg.platformFeeBps / 10000));
  const usdNet = Math.max(0, round4(usdGross - baxsCryptoFeeUsd - platformFeeUsd));
  const cnhGross = round2(usdNet * cfg.usdToCnh);
  const cnhNet = Math.max(0, round2(cnhGross - cfg.rmbTransferFee));
  const effRate = usdt > 0 ? round4(cnhNet / usdt) : 0;
  return {
    usdt,
    usdGross,
    baxsCryptoFeeUsd,
    platformFeeUsd,
    usdNet,
    cnhGross,
    rmbTransferFee: cfg.rmbTransferFee,
    cnhNet,
    effRate
  };
}

// BAXS USD/CNH 换汇窗口：09:00–次日 07:59 HKT 开放，每日 08:00–08:59 HKT 休市 1 小时
export function getCnhFxWindow(nowMs) {
  const t = Number(nowMs || Date.now());
  const d = new Date(t + 8 * 3600e3); // UTC+8 = HKT / 北京时间
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const hhmm = String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  const open = h !== 8;
  return {
    open,
    hktTime: hhmm,
    windowText: "09:00–次日 07:59 HKT",
    closedText: "每日 08:00–09:00 HKT 例行休市（期间 USDT 可先充入，09:00 后换汇打款）"
  };
}

export function isValidNet(net) {
  return net === "TRC20" || net === "ERC20" || net === "SOL";
}

export function isValidDepositAddr(net, addr) {
  const s = String(addr || "").trim();
  if (!s) return true; // 允许留空表示该链暂未开放
  if (net === "TRC20") return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s);
  if (net === "ERC20") return /^0x[0-9a-fA-F]{40}$/.test(s);
  if (net === "SOL") return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
  return false;
}

export function isValidChainTx(net, tx) {
  const s = String(tx || "").trim();
  if (!s) return false;
  if (net === "TRC20") return /^(0x)?[0-9a-fA-F]{64}$/.test(s);
  if (net === "ERC20") return /^0x[0-9a-fA-F]{64}$/.test(s);
  if (net === "SOL") return /^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(s);
  return false;
}

export function normalizeChainTx(net, tx) {
  const s = String(tx || "").trim();
  if (net === "TRC20") return s.replace(/^0x/i, "").toLowerCase();
  if (net === "ERC20") return s.toLowerCase();
  return s; // Solana Base58 区分大小写
}

// 1:1 校验 BAXS「添加中国大陆收款人」5 项必填字段
export function validateRecipient(r) {
  const x = r && typeof r === "object" ? r : {};
  const name = String(x.name || "").trim();
  const mobile = String(x.mobile || "").replace(/[\s-]/g, "");
  const idCard = String(x.idCard || "").replace(/\s+/g, "").toUpperCase();
  const bankName = String(x.bankName || "").trim();
  const cardNo = String(x.cardNo || "").replace(/[\s-]/g, "");
  const remarks = String(x.remarks || "").trim().slice(0, 80);

  if (!/^[\u4e00-\u9fa5·]{2,20}$/.test(name)) {
    return { ok: false, error: "请填写真实中文收款人姓名（2–20 个汉字，需与银行卡开户名一致）" };
  }
  if (!/^1[3-9]\d{9}$/.test(mobile)) {
    return { ok: false, error: "请填写有效的 11 位中国大陆手机号" };
  }
  if (!/^\d{17}[\dX]$/.test(idCard)) {
    return { ok: false, error: "请填写有效的 18 位中国大陆身份证号（末位 X 自动大写）" };
  }
  if (bankName.length < 2 || bankName.length > 40) {
    return { ok: false, error: "请填写收款银行名称（例如：中国工商银行、招商银行）" };
  }
  if (!/^\d{12,22}$/.test(cardNo)) {
    return { ok: false, error: "请填写有效的收款银行卡号（12–22 位纯数字）" };
  }
  return {
    ok: true,
    recipient: { name, mobile, idCard, bankName, cardNo, remarks }
  };
}

export function maskName(s) {
  s = String(s || "");
  if (s.length <= 1) return s;
  if (s.length === 2) return s[0] + "*";
  return s[0] + "*".repeat(s.length - 2) + s[s.length - 1];
}

export function maskMobile(s) {
  s = String(s || "");
  return s.length >= 7 ? (s.slice(0, 3) + "****" + s.slice(-4)) : "****";
}

export function maskIdCard(s) {
  s = String(s || "");
  return s.length >= 10 ? (s.slice(0, 4) + "**********" + s.slice(-4)) : "****";
}

export function maskCardNo(s) {
  s = String(s || "");
  return s.length >= 8 ? (s.slice(0, 4) + " **** **** " + s.slice(-4)) : "****";
}

// 公开接口强制脱敏：绝不向非站长返回完整身份证号/银行卡号/手机号
export function maskOrderPublic(o) {
  if (!o) return null;
  const r = o.recipient || {};
  return {
    id: o.id,
    status: o.status,
    net: o.net,
    usdt: o.usdt,
    depositAddr: o.depositAddr || "",
    quote: o.quote || null,
    txHash: o.txHash || "",
    wallet: o.wallet || "",
    recipient: {
      name: maskName(r.name),
      mobile: maskMobile(r.mobile),
      idCard: maskIdCard(r.idCard),
      bankName: r.bankName || "",
      cardNo: maskCardNo(r.cardNo),
      remarks: r.remarks || ""
    },
    baxsRef: o.baxsRef || "",
    actualCnh: Number(o.actualCnh || 0),
    adminNote: o.adminNote || "",
    createdAt: o.createdAt || 0,
    txSubmittedAt: o.txSubmittedAt || 0,
    updatedAt: o.updatedAt || 0,
    doneAt: o.doneAt || 0
  };
}

export function makeOrderId(nowMs) {
  const d = new Date(Number(nowMs || Date.now()) + 8 * 3600e3);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
  return "CNH-" + y + mo + da + "-" + rnd;
}
