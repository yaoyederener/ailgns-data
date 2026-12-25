// 🔒 全站客户隐私脱敏纯函数（工单前台/后台、出金后台、AI 分诊与站内推送共用）
// 策略：仅对「不含 >=11 位连续纯数字」的合法技术标识（真实 40/64 位含字母 0x 地址/哈希、带字母的 CNH/EN/BT/ST/OP 单号、严格日期格式的 FO/EX 参考号）做防碰撞占位保护；
// 绝不允许用 URL、伪造 0x 串或纯数字伪单号夹带卡号/身份证/手机号绕过脱敏。

function maskHanName(s) {
  const str = String(s || "").trim();
  if (str.length <= 1) return str;
  if (str.length === 2) return str[0] + "*";
  return str[0] + "*".repeat(str.length - 2) + str[str.length - 1];
}

function isValidPrcIdDate(id) {
  const y = Number(id.slice(6, 10));
  const m = Number(id.slice(10, 12));
  const d = Number(id.slice(12, 14));
  if (y < 1900 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  return true;
}

export function maskSensitivePiiText(raw) {
  if (raw === null || raw === undefined) return "";
  let text = String(raw);
  if (!text) return "";

  // 防占位符碰撞：构造文本中绝不存在的唯一哨兵前缀
  let sentinel = "\uE000PIIK";
  while (text.includes(sentinel)) sentinel += "X";

  // 1) 严格白名单占位保护（杜绝用 0x / CNH- / FO / OP- 夹带 11+ 位数字绕过脱敏！）
  const slots = [];
  const stash = (m) => {
    const idx = slots.length;
    slots.push(m);
    return sentinel + idx + "\uE001";
  };

  // 1a) 真实 40 位钱包地址或 64 位交易哈希：必须包含十六进制字母 a-f，且内部不得出现 >=11 位连续纯数字（防 0x6222... 夹带卡号/手机号）
  text = text.replace(/\b0x([0-9a-fA-F]{40}|[0-9a-fA-F]{64})\b/g, (m, hex) => {
    if (!/[a-fA-F]/.test(hex) || /\d{11,}/.test(hex)) return m;
    return stash(m);
  });
  // 1b) 合法 CNH 订单号：后缀 3–8 位且至少含 1 个英文字母（防 CNH-20260101-13812345678 伪单号夹带手机号）
  text = text.replace(/\bCNH-20\d{6}-([A-Z0-9]{3,8})\b/gi, (m, suf) => {
    if (!/[A-Za-z]/.test(suf)) return m;
    return stash(m);
  });
  // 1c) 合法通道参考号（FO/EX + 严格 24–29 年月日 YYMMDD + 8–12 位流水号，首位必为 2，绝不可能是卡号/身份证/手机号）
  text = text.replace(/\b(?:FO|EX)2[4-9](?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{8,12}\b/g, stash);
  // 1d) 合法站内单号（EN/BT/ST/OP-...，内部不得含 >=11 位连续纯数字）
  text = text.replace(/\b(?:EN|BT|ST|OP)-[A-Z0-9-]{4,36}\b/gi, (m) => {
    if (/\d{11,}/.test(m)) return m;
    return stash(m);
  });

  // 2) 18 位中国大陆身份证 / 港澳台居民居住证 / 永居证号（支持空格/横杠分段，前缀不因 ID/vx/%3D 字母漏匹配，仅排除数字与小数）
  text = text.replace(/(?<!\d)(?<!\d\.)([1-9]\d{5}[ \t\u00A0\u3000\-]?(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[ \t\u00A0\u3000\-]?\d{3}[\dXx])(?!\d)/g, (m) => {
    const clean = m.replace(/[\s\u00A0\u3000\-]/g, "");
    if (clean.length !== 18 || !isValidPrcIdDate(clean)) return m;
    return clean.slice(0, 4) + "**********" + clean.slice(-4).toUpperCase();
  });

  // 3) 15–19 位银行卡号（银联 62/60/65、旧版 955、Visa 4、Mastercard 51-55 & 2221-2720、Amex 34/37、JCB 35；兼容空格/不换行空格/全角空格/横杠/点分隔）
  text = text.replace(/(?<!\d)(?<!\d\.)((?:62|60|65|955\d?|4\d|5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d{2}|27[01]\d|2720|3[457])(?:[ \t\u00A0\u3000\-.]?\d){12,17})(?!\d)/g, (m) => {
    const digits = m.replace(/[\s\u00A0\u3000\-.]/g, "");
    const isAmex = /^3[47]/.test(digits);
    if (isAmex ? digits.length !== 15 : (digits.length < 16 || digits.length > 19)) return m;
    return digits.slice(0, 4) + " **** **** " + digits.slice(-4);
  });

  // 4) 11 位中国大陆手机号（兼容 +86 / 86 前缀与空格/不换行空格/全角空格/横杠；允许紧贴 vx/wx/phone/%3D/CCB 等字母）
  text = text.replace(/(?<!\d)(?<!\d\.)((?:\+?86[ \t\u00A0\u3000\-]?)?)(1[3-9]\d)[ \t\u00A0\u3000\-]?\d{4}[ \t\u00A0\u3000\-]?(\d{4})(?!\d)/g, (_, pfx, head, tail) => {
    return (pfx ? pfx.trim() + " " : "") + head + "****" + tail;
  });

  // 4.5) 防补零/拼接绕过（如 0x6222...000000 或银行卡号与身份证号无空格连写）：未入白名单的 20+ 位连续纯数字一律脱敏折叠
  text = text.replace(/(?<!\d)(?<!\d\.)(\d{20,})(?!\d)/g, (m) => m.slice(0, 4) + "****" + m.slice(-4));

  // 5) 显式带标签的收款人/客户实名（兼容冒号/等号与纯空格分隔如「姓名 张国」，并排除常见非人名停用词防误伤普通正文）
  const NAME_STOP = /^(?:不对|错误|填错|写错|含繁|含繁体|含繁体字|繁体|简体|用简体|修改|改名|变更|更换|核验|校验|绑定|一致|不符|为空|必须|可以|需要|无法|不能|怎么|什么|问题|如下|信息|格式|要求|中文|英文|本人|实名|银行|卡号|手机|身份|验证|通过|失败|提示|退单|打款|到账|处理|重复|相同|不同|一致的|填错了|改不了|须填|需填|请填)$/;
  text = text.replace(/((?:收款人姓名|收款姓名|收款户名|真实姓名|持卡人姓名|开户人姓名|收款人|持卡人|开户人|开户名|户名|姓名|名字)(?:\s*[:：=]\s*|[ \t\u00A0\u3000]+))([\u4e00-\u9fff·]{2,6})(?=[\s,，。；;、()（）/\n]|$)/g, (m, label, nm) => {
    if (NAME_STOP.test(nm)) return m;
    return label + maskHanName(nm);
  });

  // 6) 还原白名单保护占位符
  if (slots.length) {
    const reRestore = new RegExp(sentinel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\d+)\uE001", "g");
    text = text.replace(reRestore, (_, i) => slots[Number(i)] || "");
  }
  return text;
}

export function maskTicketRecord(t) {
  if (!t || typeof t !== "object") return t;
  const out = {
    ...t,
    txt: maskSensitivePiiText(t.txt || ""),
    note: maskSensitivePiiText(t.note || ""),
    bot: maskSensitivePiiText(t.bot || "")
  };
  delete out.rtH;
  delete out.vtH;
  delete out.vp;
  if (t.tri && typeof t.tri === "object") {
    out.tri = {
      ...t.tri,
      topic: maskSensitivePiiText(t.tri.topic || ""),
      why: maskSensitivePiiText(t.tri.why || "")
    };
  }
  return out;
}
