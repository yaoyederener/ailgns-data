// 💴 币种直转人民币（Anubis 链 DAI / AiLGNS / LGNS 一键直兑 + BAXS 外部 USDT 充币）
// 核心纯函数：多资产报价计算、HKT 换汇窗口、大陆银行卡与链上格式校验、严格脱敏
// 严格对齐实测 https://biz.baxs.ca/ 真实通道规则：
//   · Anubis 链直兑：支持 DAI (18位) / AiLGNS (18位) / LGNS (9位)，钱包一键转入后后端直连 Anubis RPC 自动核验到账
//   · 外部 USDT 充币：仅开放 BAXS 实测激活的 TRC20 / ERC20 / Solana 3 条链（最小 > 1 USDT，0–3 分钟到账）
//   · BAXS 换汇路径：USDT → USD（24h，0.3% 费）→ USD → CNH（0 USD 费，09:00–次日 07:59 HKT 开放，08:00–09:00 休市）
//   · 大陆个人银行卡 RMB Settlement：0 CNH 手续费；必填 5 项：中文姓名、手机号、身份证号、银行名称、银行卡号

import { detectTradName, checkMainlandDebitCard } from "./cnh-guard.js";
import { maskSensitivePiiText } from "./pii.js";

export const DEFAULT_ANUBIS_RECV = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
export const DOMAIN_RENAME_MAX = 3;

export const ANUBIS_TOKENS = {
  DAI: {
    id: "DAI",
    sym: "DAI",
    name: "Anubis DAI 稳定币",
    tag: "0 滑点 · 首推",
    addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14",
    dec: 18,
    ico: "icons/tokens/dai.png?v=1",
    fixedUsd: 1,
    pool: "",
    quick: [250, 500, 1000, 5000, 10000]
  },
  AiLGNS: {
    id: "AiLGNS",
    sym: "AiLGNS",
    name: "Anubis AiLGNS",
    tag: "实时盘口折算",
    addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb",
    dec: 18,
    ico: "icons/tokens/ailgns.png?v=1",
    fixedUsd: 0,
    pool: "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0",
    quick: [0.3, 0.5, 1, 2, 5]
  },
  LGNS: {
    id: "LGNS",
    sym: "LGNS",
    name: "Anubis LGNS",
    tag: "免 DEX 高卖税",
    addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8",
    dec: 9,
    ico: "icons/tokens/lgns.png?v=1",
    fixedUsd: 0,
    pool: "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0",
    quick: [2500, 5000, 10000, 20000, 50000]
  }
};

export const ANUBIS_TOKEN_LIST = [ANUBIS_TOKENS.DAI, ANUBIS_TOKENS.AiLGNS, ANUBIS_TOKENS.LGNS];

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
  // 2026-12-10 实测 biz.baxs.ca 实时参考参数 + Anubis 链直收配置（均可在 #/cnh/admin 随时修改）
  // 站长定价铁律（2026-12-10 定）：
  //   · DAI / USDT 默认总损耗 2.00% 封顶（BAXS 0.30% + 平台服务费 1.70% = 2.00% 硬封顶）
  //   · AiLGNS / LGNS 多 1.00% 平台 OTC 手续费，平台总收费也严格 2.00% 封顶（1.00% OTC + 1.00% 出金 = 2.00%，另加 BAXS 0.30% = 2.30%）
  anubisEnabled: true,
  anubisAddr: DEFAULT_ANUBIS_RECV,
  daiSpreadBps: 0,       // Anubis DAI 额外折算加点（默认 0%）
  tokenSpreadBps: 100,   // AiLGNS / LGNS 平台 OTC 卖币手续费（默认 1.00%）
  usdtToUsd: 0.99881,
  cryptoFeeBps: 30,      // BAXS USDT→USD 0.30%
  usdToCnh: 6.668,       // BAXS USD→CNH 参考汇率
  rmbTransferFee: 0,     // BAXS RMB Settlement 大陆个人卡 0 CNH
  platformFeeBps: 170,   // 平台出金服务费（默认 1.70%，叠加 BAXS 0.30% = DAI 2.00% 封顶；最高上限 200 bps）
  daiCapBps: 200,        // DAI / USDT 总损耗硬封顶 2.00%
  platformCapBps: 200,   // 平台侧总收费硬封顶 2.00%（含 AiLGNS / LGNS 的 1% OTC 手续费）
  minUsdt: 10,           // 底层最小折合美元兜底（实盘由 minCnh=1500 人民币控制起兑线）
  minCnh: 1500,          // 单笔最低实到人民币起兑门槛（默认 ¥1,500 CNH）
  maxUsdt: 5000000,      // 大额不限额（支持百万美元级单笔合规直出）
  addrs: { TRC20: "", ERC20: "", SOL: "" },
  paused: false,
  notice: "",
  issuerName: "",
  updatedAt: 0
};

export const CNH_STATUS_META = {
  pending_usdt: { label: "待转入资产", step: 1, tone: "wait" },
  paid_usdt: { label: "已提交哈希 · 待核验", step: 2, tone: "info" },
  usdt_received: { label: "资产已到账 · 待换汇打款", step: 2, tone: "info" },
  baxs_processing: { label: "持牌通道结汇打款中", step: 3, tone: "proc" },
  done: { label: "人民币已到账", step: 4, tone: "ok" },
  refunded: { label: "已退回资产", step: 0, tone: "warn" },
  cancelled: { label: "已取消", step: 0, tone: "muted" }
};

// 官方合规结汇通道节假日安排（北京时间 UTC+8，随公告实时更新；严禁透出任何上游通道商名称）
export const CNH_HOLIDAY_SCHEDULE = [
  {
    date: "2026-12-24",
    shortDate: "12月24日",
    weekday: "周四",
    label: "平安夜",
    type: "early_cutoff",
    closeMins: 16 * 60,
    closeText: "16:00",
    summary: "北京时间 16:00 提前截单"
  },
  {
    date: "2026-12-25",
    shortDate: "12月25日",
    weekday: "周五",
    label: "圣诞节",
    type: "suspended",
    closeMins: 0,
    closeText: "",
    summary: "全天暂停换汇与打款"
  },
  {
    date: "2026-12-31",
    shortDate: "12月31日",
    weekday: "周四",
    label: "年终结算日",
    type: "early_cutoff",
    closeMins: 16 * 60,
    closeText: "16:00",
    summary: "北京时间 16:00 提前截单"
  },
  {
    date: "2027-01-01",
    shortDate: "01月01日",
    weekday: "周五",
    label: "元旦",
    type: "suspended",
    closeMins: 0,
    closeText: "",
    summary: "全天暂停换汇与打款"
  }
];

// 白标脱敏：确保面向客户的公告、备注与消息绝不透出上游通道品牌名
export function sanitizePublicCnhText(s) {
  return String(s == null ? "" : s)
    .replace(/https?:\/\/(?:biz\.)?baxs\.ca[^\s]*/gi, "")
    .replace(/\bbiz\.baxs\.ca\b/gi, "")
    .replace(/LIQI\s+TRADING(?:\s+CO\.?,?\s*LTD\.?)?/gi, "持牌合规结汇通道")
    .replace(/\bBAXS\b/gi, "持牌合规结汇通道")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// 英文结算回执抬头净化：允许站长自配英文合法结算主体名称，仅拦截上游品牌、平台名/多级域名及控制字符
export function sanitizeIssuerName(s) {
  return String(s == null ? "" : s)
    .replace(/https?:\/\/[^\s]*/gi, "")
    .replace(/(?:[a-z0-9-]+\.)+(?:ca|dev|com|org|net|io|ailgns)\b/gi, "")
    .replace(/(?:BAXS|AiLGNS|Anubis)/gi, "")
    .replace(/[\r\n<>`"]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 100);
}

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
  const rawAnubis = s.anubisAddr !== undefined ? String(s.anubisAddr || "").trim().toLowerCase() : DEFAULT_CNH_CFG.anubisAddr;
  return {
    anubisEnabled: s.anubisEnabled !== undefined ? !!s.anubisEnabled : DEFAULT_CNH_CFG.anubisEnabled,
    anubisAddr: /^0x[0-9a-f]{40}$/.test(rawAnubis) ? rawAnubis : (s.anubisAddr === "" ? "" : DEFAULT_CNH_CFG.anubisAddr),
    daiSpreadBps: Math.round(numOr(s.daiSpreadBps, DEFAULT_CNH_CFG.daiSpreadBps, 0, 200)),
    tokenSpreadBps: Math.round(numOr(s.tokenSpreadBps, DEFAULT_CNH_CFG.tokenSpreadBps, 0, 200)),
    usdtToUsd: round6(numOr(s.usdtToUsd, DEFAULT_CNH_CFG.usdtToUsd, 0.8, 1.2)),
    cryptoFeeBps: Math.round(numOr(s.cryptoFeeBps, DEFAULT_CNH_CFG.cryptoFeeBps, 0, 200)),
    usdToCnh: round6(numOr(s.usdToCnh, DEFAULT_CNH_CFG.usdToCnh, 4, 12)),
    rmbTransferFee: round2(numOr(s.rmbTransferFee, DEFAULT_CNH_CFG.rmbTransferFee, 0, 500)),
    platformFeeBps: Math.round(numOr(s.platformFeeBps, DEFAULT_CNH_CFG.platformFeeBps, 0, 200)),
    daiCapBps: Math.round(numOr(s.daiCapBps, DEFAULT_CNH_CFG.daiCapBps, 30, 200)),
    platformCapBps: Math.round(numOr(s.platformCapBps, DEFAULT_CNH_CFG.platformCapBps, 0, 200)),
    minUsdt: round2(numOr(s.minUsdt, DEFAULT_CNH_CFG.minUsdt, 2, 10000)),
    minCnh: round2(numOr(s.minCnh, DEFAULT_CNH_CFG.minCnh, 0, 50000)),
    maxUsdt: round2(numOr(s.maxUsdt, DEFAULT_CNH_CFG.maxUsdt, 10, 5000000)),
    addrs: {
      TRC20: String(addrs.TRC20 || "").trim(),
      ERC20: String(addrs.ERC20 || "").trim(),
      SOL: String(addrs.SOL || "").trim()
    },
    paused: !!s.paused,
    notice: String(s.notice || "").trim().slice(0, 240),
    issuerName: sanitizeIssuerName(s.issuerName || ""),
    updatedAt: Number(s.updatedAt || 0)
  };
}

// 通用多资产报价：
//   · DAI / USDT：总损耗严格 ≤ daiCapBps（默认 200 bps = 2.00% 封顶：BAXS 0.30% + 平台服务费 1.70%）
//   · AiLGNS / LGNS：多 1.00% 平台 OTC 手续费，平台总收费严格 ≤ platformCapBps（默认 200 bps = 2.00% 封顶：1.00% OTC + 1.00% 平台出金），外加 BAXS 0.30%
export function calcAssetQuote(assetRaw, tokenAmtRaw, prices, rawCfg) {
  const cfg = normalizeCfg(rawCfg);
  const asset = normalizeAsset(assetRaw);
  const amount = round6(Number(tokenAmtRaw) || 0);
  const pxMap = prices && typeof prices === "object" ? prices : {};
  const tokenPriceUsd = (asset === "USDT" || asset === "DAI")
    ? 1
    : round6(Number(pxMap[asset]) || 0);

  if (!(amount > 0) || !(tokenPriceUsd > 0)) {
    return {
      asset,
      amount: 0,
      tokenPriceUsd,
      equivUsdt: 0,
      usdt: 0,
      usdGross: 0,
      spreadBps: 0,
      spreadUsd: 0,
      platformFeeBps: 0,
      platformFeeUsd: 0,
      baxsFeeBps: 0,
      baxsCryptoFeeUsd: 0,
      platformTotalBps: 0,
      totalFeeBps: 0,
      usdNet: 0,
      cnhGross: 0,
      rmbTransferFee: cfg.rmbTransferFee,
      cnhNet: 0,
      effRate: 0,
      effCnhPerToken: 0
    };
  }

  const equivUsdt = round2(amount * tokenPriceUsd);
  const usdGross = round4(amount * tokenPriceUsd * cfg.usdtToUsd);
  const baxsFeeBps = cfg.cryptoFeeBps;
  let spreadBps = 0;       // AiLGNS / LGNS 平台 OTC 手续费（bps）
  let platformFeeBps = 0;  // 平台出金服务费（bps）

  if (asset === "USDT" || asset === "DAI") {
    const rawPlat = Math.min(cfg.platformCapBps, cfg.platformFeeBps + (asset === "DAI" ? cfg.daiSpreadBps : 0));
    const maxPlatForCap = Math.max(0, cfg.daiCapBps - baxsFeeBps);
    platformFeeBps = Math.max(0, Math.min(rawPlat, maxPlatForCap));
  } else {
    spreadBps = Math.min(cfg.platformCapBps, cfg.tokenSpreadBps);
    platformFeeBps = Math.max(0, Math.min(cfg.platformFeeBps, cfg.platformCapBps - spreadBps));
  }

  const platformTotalBps = spreadBps + platformFeeBps;
  const totalFeeBps = platformTotalBps + baxsFeeBps;
  const spreadUsd = round4(usdGross * (spreadBps / 10000));
  const platformFeeUsd = round4(usdGross * (platformFeeBps / 10000));
  const baxsCryptoFeeUsd = round4(usdGross * (baxsFeeBps / 10000));
  const usdNet = Math.max(0, round4(usdGross - spreadUsd - platformFeeUsd - baxsCryptoFeeUsd));
  const cnhGross = round2(usdNet * cfg.usdToCnh);
  const cnhNet = Math.max(0, round2(cnhGross - cfg.rmbTransferFee));
  const effRate = equivUsdt > 0 ? round4(cnhNet / equivUsdt) : 0;
  const effCnhPerToken = amount > 0 ? round4(cnhNet / amount) : 0;

  return {
    asset,
    amount,
    tokenPriceUsd,
    equivUsdt,
    usdt: equivUsdt,
    usdGross,
    spreadBps,
    spreadUsd,
    platformFeeBps,
    platformFeeUsd,
    baxsFeeBps,
    baxsCryptoFeeUsd,
    platformTotalBps,
    totalFeeBps,
    usdNet,
    cnhGross,
    rmbTransferFee: cfg.rmbTransferFee,
    cnhNet,
    effRate,
    effCnhPerToken
  };
}

// 兼容旧签名：USDT 直算报价
export function calcCnhQuote(usdtAmt, rawCfg) {
  return calcAssetQuote("USDT", usdtAmt, { USDT: 1 }, rawCfg);
}

// 合规出金窗口（北京时间 UTC+8，内置官方节假日提前截单与停付日历）：
//   · 常规工作日（周一至周五）北京时间 09:30–18:30 实时出金
//   · 节假日提前截单日（如 12/24 平安夜、12/31 年终结算日）：北京时间 09:30–16:00 实时出金，16:00 后转入排队
//   · 节假日暂停出款日（如 12/25 圣诞节、01/01 元旦）及周末/夜间：全天照常锁价收单验真，顺延至下个工作日 09:30 按顺序批量出金
function fmtDateKeyUtc(d) {
  return (
    d.getUTCFullYear() +
    "-" +
    String(d.getUTCMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getUTCDate()).padStart(2, "0")
  );
}

function parseDateKeyUtcMs(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ""));
  if (!m) return 0;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function getCnhFxWindow(nowMs) {
  const t = Number(nowMs || Date.now());
  const d = new Date(t + 8 * 3600e3); // UTC+8 = 北京时间
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const mins = h * 60 + m;
  const dow = d.getUTCDay(); // 0=周日, 1=周一 ... 6=周六
  const days = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const hhmm = String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  const todayKey = fmtDateKeyUtc(d);
  const todayDayMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

  const holMap = Object.create(null);
  for (const item of CNH_HOLIDAY_SCHEDULE) {
    holMap[item.date] = item;
  }
  const todayHoliday = holMap[todayKey] || null;
  const isWeekend = dow === 0 || dow === 6;
  const isSuspendedHoliday = !!(todayHoliday && todayHoliday.type === "suspended");
  const isEarlyCutoffHoliday = !!(todayHoliday && todayHoliday.type === "early_cutoff");
  const isWorkday = !isWeekend && !isSuspendedHoliday;

  const openMins = 9 * 60 + 30;
  const closeMins = isEarlyCutoffHoliday && Number(todayHoliday.closeMins) > openMins
    ? Number(todayHoliday.closeMins)
    : (18 * 60 + 30);
  const closeTimeText = String(Math.floor(closeMins / 60)).padStart(2, "0") + ":" + String(closeMins % 60).padStart(2, "0");
  const inWorkHours = mins >= openMins && mins < closeMins;
  const open = isWorkday && inWorkHours;

  let nextOpenText = isEarlyCutoffHoliday
    ? ("今日 " + todayHoliday.label + " 实时出金至 " + closeTimeText + "（北京时间）截单，之后订单顺延至下个工作日批量出金")
    : "当前正值工作日出金时段，后台实时自动处理打款";
  if (!open) {
    if (isWorkday && mins < openMins) {
      nextOpenText = isEarlyCutoffHoliday
        ? ("今日 09:30–" + closeTimeText + "（北京时间）开市后按排队顺序批量出金")
        : "今日 09:30（北京时间）开市后按排队顺序批量出金";
    } else {
      let foundText = "下个工作日 09:30（北京时间）开市后按排队顺序批量出金";
      for (let off = 1; off <= 14; off++) {
        const cand = new Date(todayDayMs + off * 86400e3);
        const cDow = cand.getUTCDay();
        const cKey = fmtDateKeyUtc(cand);
        const cHol = holMap[cKey] || null;
        if (cDow >= 1 && cDow <= 5 && !(cHol && cHol.type === "suspended")) {
          if (off === 1) {
            foundText = "明日 09:30（北京时间）开市后按排队顺序批量出金";
          } else {
            foundText = (cand.getUTCMonth() + 1) + "月" + cand.getUTCDate() + "日（" + days[cDow] + "）09:30（北京时间）开市后按排队顺序批量出金";
          }
          break;
        }
      }
      nextOpenText = foundText;
    }
  }

  const queueReason = open
    ? ""
    : (isSuspendedHoliday
      ? ("今日为" + todayHoliday.label + "，官方银行结汇通道全天暂停换汇与打款")
      : (isWeekend
        ? "当前为周末/非工作日"
        : (mins < openMins
          ? "当前未到上午 09:30 出金时间"
          : (isEarlyCutoffHoliday
            ? ("今日" + todayHoliday.label + "已于 " + closeTimeText + "（北京时间）提前截单")
            : "今日 18:30 实时出金已截单"))));

  // 计算每条官方节假日公告的实时相对状态（past / today_open / today_closed / soon_48h / upcoming）
  const holidays = CNH_HOLIDAY_SCHEDULE.map((item) => {
    const itemDayMs = parseDateKeyUtcMs(item.date);
    const daysUntil = Math.round((itemDayMs - todayDayMs) / 86400e3);
    let state = "upcoming";
    if (daysUntil < 0) {
      state = "past";
    } else if (daysUntil === 0) {
      if (item.type === "suspended") {
        state = "today_closed";
      } else if (mins < openMins) {
        state = "today_preopen";
      } else {
        state = mins >= Number(item.closeMins || 16 * 60) ? "today_closed" : "today_open";
      }
    } else if (daysUntil <= 2) {
      state = "soon_48h";
    }
    return Object.assign({}, item, { daysUntil, state });
  });

  const activeHoliday = holidays.find((x) => x.daysUntil === 0) || null;
  const nextHoliday = holidays.find((x) => x.daysUntil >= 0) || null;
  let holidayAlert = "none";
  if (activeHoliday) {
    holidayAlert = activeHoliday.type === "suspended"
      ? "suspended"
      : (activeHoliday.state === "today_closed"
        ? "early_cutoff_closed"
        : (activeHoliday.state === "today_preopen" ? "early_cutoff_preopen" : "early_cutoff_open"));
  } else if (nextHoliday) {
    holidayAlert = nextHoliday.daysUntil <= 2 ? "soon_48h" : "upcoming";
  }

  const windowText = isEarlyCutoffHoliday
    ? ("今日 " + todayHoliday.label + " 提前截单：北京时间 09:30–" + closeTimeText)
    : "工作日（周一至周五）北京时间 09:30–18:30";

  return {
    open,
    isWorkday,
    isWeekend,
    todayDate: todayKey,
    weekdayLabel: days[dow] || "",
    hktTime: hhmm,
    closeTimeText,
    nextOpenText,
    queueReason,
    windowText,
    holidayAlert,
    activeHoliday,
    nextHoliday,
    holidays,
    holidayQueueNote: "节假日期间 24 小时照常接单锁价排队，下个工作日 09:30（北京时间）按顺序批量出款",
    closedText: open
      ? ""
      : (queueReason + "：您现在仍可正常锁价转入 DAI，系统 2 秒链上验真后自动进入【优先排队队列】，将于" + nextOpenText + "，全程后台帮您操作，无需重复提交。")
  };
}

export function normalizeAsset(a) {
  const s = String(a || "").trim();
  const up = s.toUpperCase();
  if (up === "AILGNS") return "AiLGNS";
  if (up === "DAI" || up === "LGNS" || up === "USDT") return up;
  return "USDT";
}

export function isValidAnubisAsset(a) {
  const n = normalizeAsset(a);
  return n === "DAI" || n === "AiLGNS" || n === "LGNS";
}

export function isValidNet(net) {
  return net === "ANUBIS" || net === "TRC20" || net === "ERC20" || net === "SOL";
}

export function isValidDepositAddr(net, addr) {
  const s = String(addr || "").trim();
  if (!s) return true; // 允许留空表示该链暂未开放
  if (net === "ANUBIS" || net === "ERC20") return /^0x[0-9a-fA-F]{40}$/.test(s);
  if (net === "TRC20") return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s);
  if (net === "SOL") return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
  return false;
}

export function isValidChainTx(net, tx) {
  const s = String(tx || "").trim();
  if (!s) return false;
  if (net === "ANUBIS" || net === "ERC20") return /^0x[0-9a-fA-F]{64}$/.test(s);
  if (net === "TRC20") return /^(0x)?[0-9a-fA-F]{64}$/.test(s);
  if (net === "SOL") return /^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(s);
  return false;
}

export function normalizeChainTx(net, tx) {
  const s = String(tx || "").trim();
  if (net === "TRC20") return s.replace(/^0x/i, "").toLowerCase();
  if (net === "ANUBIS" || net === "ERC20") return s.toLowerCase();
  return s; // Solana Base58 区分大小写
}

function toHalfWidthClean(s) {
  return String(s || "")
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, " ")
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, " ");
}

// 校验中国大陆实名简体中文收款人姓名（下单与域名修改绑定姓名共用同一口径）
export function validateRecipientName(rawName) {
  const name = toHalfWidthClean(rawName).replace(/^(?:收款人姓名|收款人|开户名|持卡人|户名|姓名)\s*[:：]\s*/, "").replace(/\s+/g, "").trim();
  if (!/^[\u4e00-\u9fa5·]{2,20}$/.test(name)) {
    return { ok: false, error: "请填写真实中文收款人姓名（2–20 个汉字，需与银行卡开户名一致）" };
  }
  const trad = detectTradName(name);
  if (trad.hasTrad) {
    return {
      ok: false,
      error: "收款人姓名包含繁体字（" + trad.tradChars.join("、") + "），请改为与大陆身份证完全一致的简体中文姓名（建议：" + trad.simplified + "）"
    };
  }
  return { ok: true, name };
}

// 1:1 校验 BAXS「添加中国大陆收款人」5 项必填字段（兼容银行 App 复制粘贴的空格/横杠/全角/+86）
export function validateRecipient(r) {
  const x = r && typeof r === "object" ? r : {};
  const vn = validateRecipientName(x.name);
  if (!vn.ok) return vn;
  const name = vn.name;
  const mobile = toHalfWidthClean(x.mobile).replace(/^(?:手机号|手机|电话|联系电话)\s*[:：]\s*/, "").replace(/[\s\-()（）]/g, "").replace(/^\+?86(?=1[3-9]\d{9}$)/, "");
  const idCard = toHalfWidthClean(x.idCard).replace(/^(?:身份证号|身份证|证件号)\s*[:：]\s*/, "").replace(/[\s\-]/g, "").toUpperCase();
  const bankName = toHalfWidthClean(x.bankName).replace(/^(?:收款银行|开户银行|开户行|所属银行|银行名称|银行)\s*[:：]\s*/, "").trim();
  const cardNo = toHalfWidthClean(x.cardNo).replace(/^(?:银行卡号|收款账号|收款卡号|借记卡号|卡号|账号)\s*[:：]\s*/, "").replace(/[\s\-]/g, "");
  const remarks = toHalfWidthClean(x.remarks).trim().slice(0, 80);

  if (!/^1[3-9]\d{9}$/.test(mobile)) {
    return { ok: false, error: "请填写有效的 11 位中国大陆手机号" };
  }
  if (!/^\d{17}[\dX]$/.test(idCard)) {
    return { ok: false, error: "请填写有效的 18 位中国大陆身份证号（末位 X 自动大写）" };
  }
  if (bankName.length < 2 || bankName.length > 40) {
    return { ok: false, error: "请填写收款银行名称（例如：中国工商银行、招商银行）" };
  }
  const cardChk = checkMainlandDebitCard(cardNo);
  if (!cardChk.ok) {
    return { ok: false, error: cardChk.error };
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
    asset: o.asset || "USDT",
    tokenAmt: Number(o.tokenAmt || o.usdt || 0),
    tokenPriceUsd: Number(o.tokenPriceUsd || 1),
    usdt: Number(o.usdt || 0),
    depositAddr: o.depositAddr || "",
    quote: o.quote || null,
    txHash: o.txHash || "",
    chainVerified: !!o.chainVerified,
    chainBlock: Number(o.chainBlock || 0),
    fromAddr: o.fromAddr || "",
    wallet: o.wallet || "",
    domainVerified: !!o.domainVerified,
    selfRegDomain: o.selfRegDomain || "",
    recipient: {
      name: maskName(r.name),
      mobile: maskMobile(r.mobile),
      idCard: maskIdCard(r.idCard),
      bankName: r.bankName || "",
      cardNo: maskCardNo(r.cardNo),
      remarks: maskSensitivePiiText(r.remarks || "")
    },
    baxsRef: o.baxsRef || "",
    bankRejected: o.status === "baxs_processing" && /^(?:rejected|transfer\s*rejected|bank\s*rejected|failed|cancelled|canceled|returned)$/i.test(String(o.baxsStatus || "").trim()),
    actualCnh: Number(o.actualCnh || 0),
    adminNote: maskSensitivePiiText(sanitizePublicCnhText(o.adminNote || "")),
    createdAt: o.createdAt || 0,
    txSubmittedAt: o.txSubmittedAt || 0,
    updatedAt: o.updatedAt || 0,
    doneAt: o.doneAt || 0
  };
}

// 后台网页接口强制脱敏（严格字段白名单）：保留运营审核/结单必需字段，绝不透传未知潜在明文字段
// （仅 macmini 自动化出款 bot=1 独立通道按 X-CNH-Bot-Key 读取执行打款，人眼与网页端全程零接触明文）
export function maskOrderAdmin(o) {
  if (!o) return null;
  const r = o.recipient || {};
  return {
    id: o.id,
    status: o.status,
    net: o.net,
    asset: o.asset || (o.net === "ANUBIS" ? "DAI" : "USDT"),
    tokenAmt: Number(o.tokenAmt || o.usdt || 0),
    tokenPriceUsd: Number(o.tokenPriceUsd || 1),
    usdt: Number(o.usdt || 0),
    depositAddr: o.depositAddr || "",
    quote: o.quote || null,
    txHash: o.txHash || "",
    chainVerified: !!o.chainVerified,
    chainBlock: Number(o.chainBlock || 0),
    fromAddr: o.fromAddr || "",
    wallet: o.wallet || "",
    walletVerified: !!o.walletVerified,
    domainVerified: !!o.domainVerified,
    selfRegDomain: o.selfRegDomain || "",
    selfRegTokenId: o.selfRegTokenId || "",
    recipient: {
      name: maskName(r.name),
      mobile: maskMobile(r.mobile),
      idCard: maskIdCard(r.idCard),
      bankName: r.bankName || "",
      cardNo: maskCardNo(r.cardNo),
      remarks: maskSensitivePiiText(r.remarks || "")
    },
    baxsRef: o.baxsRef || "",
    baxsStatus: o.baxsStatus || "",
    bankRejected: !!o.bankRejected || (o.status === "baxs_processing" && /^(?:rejected|transfer\s*rejected|bank\s*rejected|failed|cancelled|canceled|returned)$/i.test(String(o.baxsStatus || "").trim())),
    actualCnh: Number(o.actualCnh || 0),
    adminNote: maskSensitivePiiText(o.adminNote || ""),
    visionCheck: o.visionCheck || null,
    refLabel: o.refLabel || "",
    createdAt: o.createdAt || 0,
    txSubmittedAt: o.txSubmittedAt || 0,
    updatedAt: o.updatedAt || 0,
    doneAt: o.doneAt || 0,
    archived: !!o.archived,
    archivedAt: o.archivedAt || 0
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

// 一期合规出金 EIP-191 钱包归属签名文案（绑定站点 + 收款专户 + 付款钱包 + 转出数量 + 完整 5 项实名银行卡 + 时间戳 [+ 可选首次推荐人]）
export function buildCnhOrderSignText(wallet, tokenAmt, recipient, tsSec, depositAddr, refDomain) {
  const r = recipient && typeof recipient === "object" ? recipient : {};
  const card = String(r.cardNo || "");
  const ref = String(refDomain || "").trim().toLowerCase();
  return (
    "AiLGNS 合规出金下单确认 (ailgns.dev · Anubis)\n" +
    "官方专户: " + String(depositAddr || "").toLowerCase() + "\n" +
    "付款钱包: " + String(wallet || "").toLowerCase() + "\n" +
    "转出数量: " + round6(Number(tokenAmt) || 0) + " DAI\n" +
    "收款人: " + String(r.name || "") + " / " + String(r.mobile || "") + "\n" +
    "身份证: " + String(r.idCard || "") + "\n" +
    "收款银行: " + String(r.bankName || "") + "\n" +
    "收款卡号: " + card + "\n" +
    "时间戳: " + Math.floor(Number(tsSec) || 0) +
    (ref ? ("\n推荐人: " + ref) : "")
  );
}

// 自注册 .ailgns 域名修改绑定姓名 EIP-191 签名文案（免费 0 Gas；单调绑定修改序号 1..3，彻底杜绝旧签名重放）
export function buildCnhDomainRenameSignText(wallet, tokenId, newName, renameNo, tsSec) {
  return (
    "AiLGNS 合规出金 · 修改域名绑定姓名（免费无 Gas）\n" +
    "站点: ailgns.dev\n" +
    "付款钱包: " + String(wallet || "").toLowerCase() + "\n" +
    "域名ID: " + String(tokenId || "").toLowerCase() + "\n" +
    "新绑定姓名: " + String(newName || "").trim() + "\n" +
    "修改次数: 第 " + Math.floor(Number(renameNo) || 0) + " / " + DOMAIN_RENAME_MAX + " 次\n" +
    "时间戳: " + Math.floor(Number(tsSec) || 0)
  );
}

// 客户自助作废未付款草稿单 EIP-191 签名文案（免费 0 Gas；仅限未链上付款的 pending_usdt 草稿单）
export function buildCnhCancelPendingSignText(wallet, orderId, tsSec) {
  return (
    "AiLGNS 合规出金 · 作废未付款草稿单（免费无 Gas）\n" +
    "站点: ailgns.dev\n" +
    "付款钱包: " + String(wallet || "").toLowerCase() + "\n" +
    "订单号: " + String(orderId || "").trim().toUpperCase() + "\n" +
    "声明: 确认尚未向本单转入任何 DAI，自愿作废该未付款订单\n" +
    "时间戳: " + Math.floor(Number(tsSec) || 0)
  );
}
