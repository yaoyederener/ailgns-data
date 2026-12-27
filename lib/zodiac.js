// 🐲 AiLGNS 创世十二生肖 · 灵曜守护神视频 NFT & 8.8% 独立交易市场核心纯逻辑模块
// 严格口径（站长 2026-12-26 拍板）：
//   1) 仅有效创世域名（#1～#10000，未销毁且非被盗）按持有量 1:1 空投随机十二生肖视频卡（每枚创世 tokenId 终身仅领 1 次防转手白嫖）；
//   2) 普通域名无空投资格、无改名权；
//   3) 点亮十二星座立即觉醒哈利波特风格银蓝守护神（144 种组合）并获得 1 次创世域名更名权；
//   4) 创世更名普通长度免费（中文≥3字/英文≥5位），稀有短名严格付费：中文2字 50 DAI / 英文4位 160 DAI / 英文3位 640 DAI / 英文2位 2,000 DAI；
//   5) 独立视频 NFT 交易市场每笔成交收取 8.8%（880 bps）手续费，由买家在标价外另付，卖家拿到 100% 标价，DAI 结算；
//   6) 全链路价格与累计手续费均采用 10^-5 DAI 精确整数单位（1 分 = 1,000 单位；8.8% 费 = priceCents * 88 单位），零浮点舍入漂移。
import { banned } from "./ban.js";

export const ZODIAC_FEE_BPS = 880n; // 8.8%
export const ZODIAC_FEE_PCT = 8.8;
export const ZODIAC_UNIT_SCALE = 100000; // 1 DAI = 100,000 micro-dec units (1e-5 DAI)
export const ZODIAC_FEE_RECIPIENT = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
export const ZODIAC_NAMES_CONTRACT = "0xbc408e9d7350967e7247c917a086cb4ece0ed988";
export const ZODIAC_DAI_CONTRACT = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";

export const RENAME_PRICE_DAI = Object.freeze({
  normal: 0,
  rare_cn2: 50,
  rare_en4: 160,
  rare_en3: 640,
  rare_en2: 2000,
});

export const ART_STYLES = Object.freeze([
  {
    key: "crystal",
    name: "星穹琉璃（定版）",
    en: "Astral Holographic Crystal",
    desc: "站长拍板定版 · 全套 12 生肖 + 守护神 · 钻石切面光学水晶 × 五行光脉 × 星轨仪",
    overrides: {},
  },
  {
    key: "jade",
    name: "御窑玄玉",
    en: "Imperial Obsidian Jade",
    desc: "黑曜石博物馆打光 × 翡翠玄玉 × 24K 鎏金星轮（12 生肖全套对照）",
    overrides: {
      dragon: "media/zodiac/img/dragon.jpg",
      horse: "media/zodiac/img/horse.jpg",
      tiger: "media/zodiac/img/tiger.jpg",
      monkey: "media/zodiac/img/monkey.jpg",
      rooster: "media/zodiac/img/rooster.jpg",
      snake: "media/zodiac/img/snake.jpg",
      rat: "media/zodiac/img/rat.jpg",
      ox: "media/zodiac/img/ox.jpg",
      rabbit: "media/zodiac/img/rabbit.jpg",
      goat: "media/zodiac/img/goat.jpg",
      dog: "media/zodiac/img/dog.jpg",
      pig: "media/zodiac/img/pig.jpg",
      patronus_dragon: "media/zodiac/img/patronus_dragon.jpg",
      patronus_horse: "media/zodiac/img/patronus_horse.jpg",
    },
  },
  {
    key: "dunhuang",
    name: "敦煌珐琅",
    en: "Dunhuang Cloisonné",
    desc: "青金石矿物彩 × 24K 掐丝珐琅金线 × 盛唐飞天仙绸",
    overrides: {
      dragon: "media/zodiac/img/dh_dragon.jpg",
      horse: "media/zodiac/img/dh_horse.jpg",
      tiger: "media/zodiac/img/dh_tiger.jpg",
      patronus_dragon: "media/zodiac/img/dh_patronus_dragon.jpg",
    },
  },
]);

// 注意：vid/patronusVid 在可灵 1080p 视频生成并落盘 media/zodiac/vid/*.mp4 后再开启路径，避免预览阶段浏览器请求未生成视频产生 404。
export const ZODIACS = Object.freeze([
  { key: "dragon",  idx: 5,  branch: "辰", name: "龙", title: "辰龙 · 九霄金龙", element: "帝金", rarity: "SSR", weight: 5,  color: "#F5D184", accent: "#8B5CF6", img: "media/zodiac/img/cr_dragon.jpg",  vid: "media/zodiac/vid/cr_dragon.mp4?v=4",  patronusImg: "media/zodiac/img/cr_patronus_dragon.jpg", patronusVid: "media/zodiac/vid/cr_patronus_dragon.mp4?v=4", soundLabel: "东方龙吟 · 星轨晶鸣", lore: "九霄腾云，星穹凝鳞，执掌紫金星轨" },
  { key: "horse",   idx: 7,  branch: "午", name: "马", title: "午马 · 烈焰天马", element: "阳火", rarity: "SSR", weight: 6,  color: "#F97316", accent: "#F5D184", img: "media/zodiac/img/cr_horse.jpg",   vid: "media/zodiac/vid/cr_horse.mp4?v=4",   patronusImg: "media/zodiac/img/cr_patronus_horse.jpg",  patronusVid: "media/zodiac/vid/cr_patronus_horse.mp4?v=4",  soundLabel: "骏马长嘶 · 雷翼振风", lore: "2026 本命旗舰，熔金踏云，琉璃玉翼凌空" },
  { key: "tiger",   idx: 3,  branch: "寅", name: "虎", title: "寅虎 · 苍雷白虎", element: "雷木", rarity: "SR",  weight: 7,  color: "#34D399", accent: "#F5D184", img: "media/zodiac/img/cr_tiger.jpg",   vid: "media/zodiac/vid/cr_tiger.mp4?v=4",   patronusImg: "media/zodiac/img/cr_tiger.jpg",           patronusVid: "", soundLabel: "霸气虎啸 · 苍雷震响", lore: "晶魄生雷，威镇八方，百兽俯首" },
  { key: "monkey",  idx: 9,  branch: "申", name: "猴", title: "申猴 · 齐天灵猴", element: "锐金", rarity: "SR",  weight: 8,  color: "#A78BFA", accent: "#F5D184", img: "media/zodiac/img/cr_monkey.jpg",  vid: "media/zodiac/vid/cr_monkey.mp4?v=4",  patronusImg: "media/zodiac/img/cr_monkey.jpg",          patronusVid: "", soundLabel: "灵猿长啸 · 晶棍破风", lore: "金箍映紫电，晶棍破云烟，灵变无双" },
  { key: "rooster", idx: 10, branch: "酉", name: "鸡", title: "酉鸡 · 霓裳金凤", element: "霞金", rarity: "SR",  weight: 8,  color: "#FB7185", accent: "#F5D184", img: "media/zodiac/img/cr_rooster.jpg", vid: "media/zodiac/vid/cr_rooster.mp4?v=4", patronusImg: "media/zodiac/img/cr_rooster.jpg",         patronusVid: "", soundLabel: "金凤破晓 · 霞羽流鸣", lore: "丹羽流火，晶翼朝霞，一鸣天下白" },
  { key: "snake",   idx: 6,  branch: "巳", name: "蛇", title: "巳蛇 · 幽冥玄蛇", element: "幽火", rarity: "SR",  weight: 8,  color: "#2DD4BF", accent: "#A855F7", img: "media/zodiac/img/cr_snake.jpg",   vid: "media/zodiac/vid/cr_snake.mp4?v=4",   patronusImg: "media/zodiac/img/cr_snake.jpg",           patronusVid: "", soundLabel: "灵蛇幽嘶 · 晶鳞微振", lore: "青碧紫电盘绕星环，静悟天机" },
  { key: "rat",     idx: 1,  branch: "子", name: "鼠", title: "子鼠 · 玄水灵鼠", element: "玄水", rarity: "R",   weight: 10, color: "#38BDF8", accent: "#F5D184", img: "media/zodiac/img/cr_rat.jpg",     vid: "media/zodiac/vid/cr_rat.mp4?v=4",     patronusImg: "media/zodiac/img/cr_rat.jpg",             patronusVid: "", soundLabel: "灵鼠轻鸣 · 玄水清铃", lore: "子时开天，手捧蓝宝灵珠，机敏聚财" },
  { key: "ox",      idx: 2,  branch: "丑", name: "牛", title: "丑牛 · 厚土玄牛", element: "厚土", rarity: "R",   weight: 10, color: "#FBBF24", accent: "#D97706", img: "media/zodiac/img/cr_ox.jpg",      vid: "media/zodiac/vid/cr_ox.mp4?v=4",      patronusImg: "media/zodiac/img/cr_ox.jpg",              patronusVid: "", soundLabel: "玄牛低哞 · 厚土雷鸣", lore: "晶角擎天，琥珀金雷贯体，稳如泰山" },
  { key: "rabbit",  idx: 4,  branch: "卯", name: "兔", title: "卯兔 · 月华玉兔", element: "月木", rarity: "R",   weight: 10, color: "#C084FC", accent: "#E9D5FF", img: "media/zodiac/img/cr_rabbit.jpg",  vid: "media/zodiac/vid/cr_rabbit.mp4?v=4",  patronusImg: "media/zodiac/img/cr_rabbit.jpg",          patronusVid: "", soundLabel: "玉兔跃影 · 月华风铃", lore: "广寒星影，紫月银光跃环，温润呈祥" },
  { key: "goat",    idx: 8,  branch: "未", name: "羊", title: "未羊 · 祥云瑞羊", element: "润土", rarity: "R",   weight: 10, color: "#FDE68A", accent: "#F472B6", img: "media/zodiac/img/cr_goat.jpg",    vid: "media/zodiac/vid/cr_goat.mp4?v=4",    patronusImg: "media/zodiac/img/cr_goat.jpg",            patronusVid: "", soundLabel: "瑞羊温鸣 · 暖金星铃", lore: "钻切弯角映暖金极光，和气致福" },
  { key: "dog",     idx: 11, branch: "戌", name: "狗", title: "戌狗 · 天狼御犬", element: "星土", rarity: "R",   weight: 9,  color: "#60A5FA", accent: "#F5D184", img: "media/zodiac/img/cr_dog.jpg",     vid: "media/zodiac/vid/cr_dog.mp4?v=4",     patronusImg: "media/zodiac/img/cr_dog.jpg",             patronusVid: "", soundLabel: "天狼长嚎 · 冰钻星芒", lore: "冰钻忠魂，天狼蓝金星芒护主，万邪不侵" },
  { key: "pig",     idx: 12, branch: "亥", name: "猪", title: "亥猪 · 福禄玉豕", element: "福水", rarity: "R",   weight: 9,  color: "#4ADE80", accent: "#F5D184", img: "media/zodiac/img/cr_pig.jpg",     vid: "media/zodiac/vid/cr_pig.mp4?v=4",     patronusImg: "media/zodiac/img/cr_pig.jpg",             patronusVid: "", soundLabel: "瑞豕欢鸣 · 翠玉福铃", lore: "翠芒聚福，金环环绕星穹，福厚绵长" },
]);

export const SIGNS = Object.freeze([
  { key: "aries",       name: "白羊座", sym: "♈", date: "3.21–4.19",  el: "火象", star: "星焰", color: "#FB7185", motto: "燃起第一缕破晓星光，护持无畏前行" },
  { key: "taurus",      name: "金牛座", sym: "♉", date: "4.20–5.20",  el: "土象", star: "金曜", color: "#FBBF24", motto: "厚土载物星辉恒久，守望丰盈安稳" },
  { key: "gemini",      name: "双子座", sym: "♊", date: "5.21–6.21",  el: "风象", star: "双星", color: "#38BDF8", motto: "星风穿梭双轨交辉，洞见万千机缘" },
  { key: "cancer",      name: "巨蟹座", sym: "♋", date: "6.22–7.22",  el: "水象", star: "银月", color: "#93C5FD", motto: "月潮星雾温柔筑盾，抵御一切暗涌" },
  { key: "leo",         name: "狮子座", sym: "♌", date: "7.23–8.22",  el: "火象", star: "日冕", color: "#F5D184", motto: "王者日冕照彻夜空，荣耀常伴其身" },
  { key: "virgo",       name: "处女座", sym: "♍", date: "8.23–9.22",  el: "土象", star: "净辉", color: "#6EE7B7", motto: "秩序星纹纤毫毕现，澄明稳致远方" },
  { key: "libra",       name: "天秤座", sym: "♎", date: "9.23–10.23", el: "风象", star: "天衡", color: "#C4B5FD", motto: "星河天平自有公度，从容化解风波" },
  { key: "scorpio",     name: "天蝎座", sym: "♏", date: "10.24–11.22",el: "水象", star: "冥渊", color: "#A78BFA", motto: "深渊幽蓝化作利刃，洞察隐秘破局" },
  { key: "sagittarius", name: "射手座", sym: "♐", date: "11.23–12.21",el: "火象", star: "星矢", color: "#FDBA74", motto: "流星长矢划破天际，自由奔赴星海" },
  { key: "capricorn",   name: "摩羯座", sym: "♑", date: "12.22–1.19", el: "土象", star: "玄岳", color: "#94A3B8", motto: "登峰绝顶星辰为冠，沉潜终成大器" },
  { key: "aquarius",    name: "水瓶座", sym: "♒", date: "1.20–2.18",  el: "风象", star: "天穹", color: "#67E8F9", motto: "星云倒悬独辟新纪，先见未来之光" },
  { key: "pisces",      name: "双鱼座", sym: "♓", date: "2.19–3.20",  el: "水象", star: "梦汐", color: "#A5B4FC", motto: "银蓝星海如梦流转，灵犀感应万象" },
]);

// 无原型查找表（彻底杜绝 constructor / __proto__ / toString 原型链绕过）
const _zMap = Object.create(null);
for (const z of ZODIACS) _zMap[z.key] = z;
export const ZODIAC_MAP = Object.freeze(_zMap);

const _sMap = Object.create(null);
for (const s of SIGNS) _sMap[s.key] = s;
export const SIGN_MAP = Object.freeze(_sMap);

export function isValidZodiacKey(k) {
  return typeof k === "string" && /^[a-z]+$/.test(k) && Object.prototype.hasOwnProperty.call(ZODIAC_MAP, k);
}
export function isValidSignKey(k) {
  return typeof k === "string" && /^[a-z]+$/.test(k) && Object.prototype.hasOwnProperty.call(SIGN_MAP, k);
}

// 五行 × 星座四象共鸣矩阵（参照哈利波特守护神光辉强度）
const SYNERGY_HIGH = new Set([
  "帝金:火象", "帝金:风象", "阳火:火象", "阳火:风象", "雷木:火象", "雷木:风象",
  "锐金:土象", "霞金:火象", "幽火:水象", "玄水:水象", "厚土:土象", "月木:水象",
  "润土:土象", "星土:风象", "福水:水象",
]);

export function buildPatronus(zodiacKey, signKey) {
  if (!isValidZodiacKey(zodiacKey) || !isValidSignKey(signKey)) return null;
  const z = ZODIAC_MAP[zodiacKey];
  const s = SIGN_MAP[signKey];
  const resonant = SYNERGY_HIGH.has(z.element + ":" + s.el);
  const guardianTitle = s.star + "·" + z.title.split("·")[1].trim() + "守护神";
  const badgeText = z.branch + z.name + " × " + s.sym + s.name;
  const resonanceLabel = resonant ? "极曜共鸣 · 银蓝全盛体" : "星轨灵契 · 银雾守护体";
  const spell = "Expecto Patronum · " + s.name + "星轨召唤「" + guardianTitle + "」";
  return {
    zodiacKey: z.key,
    signKey: s.key,
    guardianTitle,
    badgeText,
    resonanceLabel,
    resonant,
    spell,
    motto: s.motto,
    elementPair: z.element + " × " + s.el,
    auraColor: s.color,
    hasDedicatedArt: z.key === "dragon" || z.key === "horse",
    img: z.patronusImg,
    vid: z.patronusVid,
  };
}

// 密码学随机抽取十二生肖（加权权重）
export function pickRandomZodiac(seedBytes) {
  const totalW = ZODIACS.reduce((s, z) => s + z.weight, 0);
  let rnd = 0;
  if (seedBytes && seedBytes.length >= 4) {
    rnd = ((seedBytes[0] << 24) >>> 0) + (seedBytes[1] << 16) + (seedBytes[2] << 8) + seedBytes[3];
  } else {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    rnd = arr[0];
  }
  let target = rnd % totalW;
  for (const z of ZODIACS) {
    if (target < z.weight) return z;
    target -= z.weight;
  }
  return ZODIACS[0];
}

// 扫描标签字符长度与是否含汉字（严格对齐 AilgnsNames.sol _scan 规则）
export function scanDomainLabel(raw) {
  const s = String(raw == null ? "" : raw).trim().toLowerCase().replace(/\.ailgns$/i, "");
  if (!s || s.startsWith("-") || s.endsWith("-")) return { ok: false, len: 0, cn: false, clean: s, error: "名称不能为空，且不能以连字符开头或结尾" };
  let len = 0;
  let cn = false;
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if ((cp >= 0x61 && cp <= 0x7a) || (cp >= 0x30 && cp <= 0x39) || cp === 0x2d) {
      // a-z 0-9 -
    } else if (cp >= 0x4e00 && cp <= 0x9fff) {
      cn = true;
    } else {
      return { ok: false, len: 0, cn: false, clean: s, error: "仅支持小写英文字母、数字、连字符和常用汉字" };
    }
    len += 1;
    if (len > 32) return { ok: false, len, cn, clean: s, error: "名称最多 32 个字符" };
  }
  return { ok: true, len, cn, clean: s, error: "" };
}

// 创世域名更名校验与计价（必须显式传入 isGenesis === true 且有效整数 genesisNo 1..10000）
export function validateGenesisRename(rawLabel, opts) {
  const o = opts && typeof opts === "object" ? opts : null;
  if (!o || o.isGenesis !== true || !Number.isInteger(o.genesisNo) || o.genesisNo < 1 || o.genesisNo > 10000) {
    return { ok: false, error: "普通域名没有改名权，仅限持有有效创世域名（#1～#10000）并点亮星座后更名" };
  }
  const sc = scanDomainLabel(rawLabel);
  if (!sc.ok) return { ok: false, error: sc.error };
  if (banned(sc.clean)) return { ok: false, error: "该名称属于官方保留词或敏感词，不可使用" };
  if (sc.len < 2) {
    return { ok: false, error: sc.cn ? "中文创世新名称至少 2 个汉字" : "英文创世新名称至少 2 位字符" };
  }
  let tier = "normal";
  let feeDai = RENAME_PRICE_DAI.normal;
  let tierLabel = "普通创世名 · 凭改名卡免费（免 5 DAI）";
  if (sc.cn) {
    if (sc.len === 2) {
      tier = "rare_cn2";
      feeDai = RENAME_PRICE_DAI.rare_cn2;
      tierLabel = "2 字中文稀有短名 · 按域名规则付费 50 DAI";
    }
  } else {
    if (sc.len === 2) {
      tier = "rare_en2";
      feeDai = RENAME_PRICE_DAI.rare_en2;
      tierLabel = "2 位英文超级稀有短名 · 须付费 2,000 DAI";
    } else if (sc.len === 3) {
      tier = "rare_en3";
      feeDai = RENAME_PRICE_DAI.rare_en3;
      tierLabel = "3 位英文稀有短名 · 按域名规则付费 640 DAI";
    } else if (sc.len === 4) {
      tier = "rare_en4";
      feeDai = RENAME_PRICE_DAI.rare_en4;
      tierLabel = "4 位英文稀有短名 · 按域名规则付费 160 DAI";
    }
  }
  return {
    ok: true,
    label: sc.clean,
    fullName: sc.clean + ".ailgns",
    len: sc.len,
    cn: sc.cn,
    tier,
    isRare: feeDai > 0,
    feeDai,
    tierLabel,
  };
}

// 精确解析挂单价格为整数美分（最低 0.01 DAI，最高 100,000,000 DAI，拒绝次分精度如 0.001）
export function parsePriceCents(raw) {
  let s = "";
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0 || raw > 1e8) return 0;
    s = raw.toString();
    if (s.includes("e") || s.includes("E")) return 0;
  } else if (typeof raw === "string") {
    s = raw.trim();
  } else {
    return 0;
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return 0;
  const parts = s.split(".");
  const whole = Number(parts[0]);
  const frac = Number((parts[1] || "").padEnd(2, "0"));
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) return 0;
  const cents = whole * 100 + frac;
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 10000000000) return 0;
  return cents;
}

// 8.8% 独立视频 NFT 交易市场 BigInt Wei 精算（仅接受非负 bigint、非负安全整数或纯十进制整数字符串）
export function calcMarketFeeWei(priceWei) {
  let p = 0n;
  if (typeof priceWei === "bigint") {
    if (priceWei < 0n) throw new RangeError("priceWei 不能为负数");
    p = priceWei;
  } else if (typeof priceWei === "string" && /^\d+$/.test(priceWei.trim())) {
    p = BigInt(priceWei.trim());
  } else if (typeof priceWei === "number" && Number.isSafeInteger(priceWei) && priceWei >= 0) {
    p = BigInt(priceWei);
  } else {
    throw new TypeError("priceWei 必须为非负 bigint、非负安全整数或十进制整数字符串");
  }
  if (p === 0n) return { priceWei: 0n, feeWei: 0n, buyerTotalWei: 0n, sellerGetWei: 0n };
  const feeWei = (p * ZODIAC_FEE_BPS) / 10000n;
  return { priceWei: p, feeWei, buyerTotalWei: p + feeWei, sellerGetWei: p };
}

// 精确整数单位（10^-5 DAI）市场计费明细：1 cent = 1,000 units；8.8% 费 = priceCents * 88 units（零舍入漂移）
export function calcMarketBreakdown(priceDai) {
  const priceCents = parsePriceCents(priceDai);
  if (!priceCents) return null;
  const priceUnits = priceCents * 1000;
  const feeUnits = priceCents * 88;
  const buyerTotalUnits = priceUnits + feeUnits;
  return {
    priceCents,
    priceUnits,
    feeUnits,
    buyerTotalUnits,
    priceDai: priceCents / 100,
    feeDai: feeUnits / ZODIAC_UNIT_SCALE,
    buyerTotalDai: buyerTotalUnits / ZODIAC_UNIT_SCALE,
    sellerGetDai: priceCents / 100,
    feeBps: Number(ZODIAC_FEE_BPS),
    feePct: ZODIAC_FEE_PCT,
  };
}

// 预置 12 枚全生肖展示挂单（合成演示单，有意与真实链上创世 tokenId 领卡账本隔离，不占真实创世 1:1 领卡名额）
export function seedPreviewMarket(nowMs) {
  const ts = Number(nowMs) || Date.now();
  const presets = [
    { cardId: 1001, genesisNo: 88,   zodiac: "dragon",  sign: "leo",         renameUsed: false, price: 888, seller: "0xd53a00bb90bb606f10d888419a14eca779f17285", sellerName: "九霄龙主.ailgns", renamedTo: "" },
    { cardId: 1002, genesisNo: 2026, zodiac: "horse",   sign: "sagittarius", renameUsed: false, price: 660, seller: "0xae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab", sellerName: "阿努比斯觉醒.ailgns", renamedTo: "" },
    { cardId: 1003, genesisNo: 168,  zodiac: "tiger",   sign: null,          renameUsed: false, price: 320, seller: "0x5daf3a821b562cc4131e37ac501e6b79a8dfc4c1", sellerName: "苍雷白虎.ailgns", renamedTo: "" },
    { cardId: 1004, genesisNo: 520,  zodiac: "rabbit",  sign: "pisces",      renameUsed: true,  price: 168, seller: "0xe8782615e32557f257dd88d70b1eb0d7f47b91c3", sellerName: "月华星海.ailgns", renamedTo: "月华星海" },
    { cardId: 1005, genesisNo: 666,  zodiac: "monkey",  sign: "aquarius",    renameUsed: false, price: 388, seller: "0x701876eb1b6cea82774f7041e092f7740624af81", sellerName: "齐天大圣.ailgns", renamedTo: "" },
    { cardId: 1006, genesisNo: 999,  zodiac: "rooster", sign: null,          renameUsed: false, price: 290, seller: "0xd53a00bb90bb606f10d888419a14eca779f17285", sellerName: "金凤朝霞.ailgns", renamedTo: "" },
    { cardId: 1007, genesisNo: 318,  zodiac: "snake",   sign: "scorpio",     renameUsed: false, price: 350, seller: "0xae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab", sellerName: "冥渊玄蛇.ailgns", renamedTo: "" },
    { cardId: 1008, genesisNo: 108,  zodiac: "rat",     sign: null,          renameUsed: false, price: 198, seller: "0x5daf3a821b562cc4131e37ac501e6b79a8dfc4c1", sellerName: "玄水聚宝.ailgns", renamedTo: "" },
    { cardId: 1009, genesisNo: 777,  zodiac: "ox",      sign: "taurus",      renameUsed: true,  price: 145, seller: "0xe8782615e32557f257dd88d70b1eb0d7f47b91c3", sellerName: "厚土金牛.ailgns", renamedTo: "厚土金牛" },
    { cardId: 1010, genesisNo: 1314, zodiac: "goat",    sign: "libra",       renameUsed: false, price: 228, seller: "0x701876eb1b6cea82774f7041e092f7740624af81", sellerName: "祥云天衡.ailgns", renamedTo: "" },
    { cardId: 1011, genesisNo: 808,  zodiac: "dog",     sign: null,          renameUsed: false, price: 210, seller: "0xd53a00bb90bb606f10d888419a14eca779f17285", sellerName: "天狼护主.ailgns", renamedTo: "" },
    { cardId: 1012, genesisNo: 1688, zodiac: "pig",     sign: "cancer",      renameUsed: false, price: 268, seller: "0xae5a079ad9b76703d5e3950f3375b4d5fdd5f2ab", sellerName: "福禄满堂.ailgns", renamedTo: "" },
  ];
  return presets.map((p, i) => ({
    orderId: 5001 + i,
    cardId: p.cardId,
    genesisNo: p.genesisNo,
    zodiac: p.zodiac,
    sign: p.sign,
    renameCredits: p.sign ? (p.renameUsed ? 0 : 1) : 1,
    renameUsed: p.renameUsed,
    renamedTo: p.renamedTo,
    priceDai: p.price,
    seller: p.seller,
    sellerName: p.sellerName,
    listedAt: ts - (12 - i) * 1800e3,
    open: true,
    isMine: false,
  }));
}
