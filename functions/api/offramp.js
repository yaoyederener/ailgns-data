// 💳 合规出金 & 全球消费卡配置接口（仅存公开跳转链接、Transak 公开 publishableKey 与渠道状态；绝不存私钥/Secret）
//   GET  /api/offramp           → { ok: true, cfg, isAdmin, updatedAt }
//   POST /api/offramp { key }   → 站长更新配置（TEAM_KV: offramp:cfg）
const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const keyOk = (env, k) => !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));

const DEFAULT_CFG = {
  notice: "",
  transak: {
    enabled: true,
    env: "staging",
    apiKey: "",
    defaultCrypto: "USDT",
    defaultNetwork: "polygon",
    defaultFiat: "USD",
    partnerFeePct: 1.0,
    note: "支持美/加/欧/英/澳/港等 150+ 国家/地区银行卡直出，KYC 与打款全程由持牌机构 Transak 完成。"
  },
  redotpay: {
    enabled: true,
    url: "https://www.redotpay.com/",
    refCode: "",
    note: "支持 Polygon / BSC / TRC20 USDT 直充 Visa/Mastercard 虚拟卡，可绑微信/支付宝消费（单笔 ≤ 200 元免 3% 外卡费）与 Apple Pay。"
  },
  biyapay: {
    enabled: true,
    url: "https://www.biyapay.com/",
    refCode: "",
    note: "支持 Fast Card 消费卡绑微信/支付宝，以及合规汇款至全球主流个人/企业银行账户。"
  },
  enterprise: {
    baxsStatus: "已开通 Anubis 链 DAI 合规结汇直付大陆银行卡通道（单笔 ¥1,500 起 · 不限额）",
    kunStatus: "KYB 审核中（过审后开放 USD / CAD / EUR / GBP / HKD / AUD / JPY / SGD / AED 9 币种电汇）",
    interlaceStatus: "二期白标 AiLGNS Card（CaaS 发卡 API）商务接洽中",
    thunesStatus: "远期全球 140 国直连备选（商务已提交，后续配合 FINTRAC MSB）"
  }
};

function cleanStr(v, maxLen) {
  return String(v == null ? "" : v).trim().slice(0, maxLen || 240);
}

function cleanHttpsUrl(v, fallback) {
  const s = cleanStr(v, 320);
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return fallback;
    return u.toString();
  } catch (e) {
    return fallback;
  }
}

function mergeCfg(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const tr = src.transak && typeof src.transak === "object" ? src.transak : {};
  const rp = src.redotpay && typeof src.redotpay === "object" ? src.redotpay : {};
  const bp = src.biyapay && typeof src.biyapay === "object" ? src.biyapay : {};
  const ent = src.enterprise && typeof src.enterprise === "object" ? src.enterprise : {};

  const feeRaw = Number(tr.partnerFeePct);
  const feePct = Number.isFinite(feeRaw) ? Math.max(0, Math.min(5, Math.round(feeRaw * 100) / 100)) : DEFAULT_CFG.transak.partnerFeePct;
  const netRaw = cleanStr(tr.defaultNetwork, 20).toLowerCase();
  const cryptoRaw = cleanStr(tr.defaultCrypto, 12).toUpperCase();
  const fiatRaw = cleanStr(tr.defaultFiat, 8).toUpperCase();

  return {
    notice: cleanStr(src.notice, 300),
    transak: {
      enabled: typeof tr.enabled === "boolean" ? tr.enabled : DEFAULT_CFG.transak.enabled,
      env: tr.env === "prod" ? "prod" : "staging",
      apiKey: cleanStr(tr.apiKey, 120),
      defaultCrypto: ["USDT", "USDC"].indexOf(cryptoRaw) >= 0 ? cryptoRaw : DEFAULT_CFG.transak.defaultCrypto,
      defaultNetwork: ["polygon", "bsc", "ethereum", "arbitrum"].indexOf(netRaw) >= 0 ? netRaw : DEFAULT_CFG.transak.defaultNetwork,
      defaultFiat: ["USD", "CAD", "EUR", "GBP", "AUD", "HKD"].indexOf(fiatRaw) >= 0 ? fiatRaw : DEFAULT_CFG.transak.defaultFiat,
      partnerFeePct: feePct,
      note: cleanStr(tr.note, 260) || DEFAULT_CFG.transak.note
    },
    redotpay: {
      enabled: typeof rp.enabled === "boolean" ? rp.enabled : DEFAULT_CFG.redotpay.enabled,
      url: cleanHttpsUrl(rp.url, DEFAULT_CFG.redotpay.url) || DEFAULT_CFG.redotpay.url,
      refCode: cleanStr(rp.refCode, 80),
      note: cleanStr(rp.note, 260) || DEFAULT_CFG.redotpay.note
    },
    biyapay: {
      enabled: typeof bp.enabled === "boolean" ? bp.enabled : DEFAULT_CFG.biyapay.enabled,
      url: cleanHttpsUrl(bp.url, DEFAULT_CFG.biyapay.url) || DEFAULT_CFG.biyapay.url,
      refCode: cleanStr(bp.refCode, 80),
      note: cleanStr(bp.note, 260) || DEFAULT_CFG.biyapay.note
    },
    enterprise: {
      baxsStatus: cleanStr(ent.baxsStatus, 200) || DEFAULT_CFG.enterprise.baxsStatus,
      kunStatus: cleanStr(ent.kunStatus, 200) || DEFAULT_CFG.enterprise.kunStatus,
      interlaceStatus: cleanStr(ent.interlaceStatus, 200) || DEFAULT_CFG.enterprise.interlaceStatus,
      thunesStatus: cleanStr(ent.thunesStatus, 200) || DEFAULT_CFG.enterprise.thunesStatus
    },
    updatedAt: Number(src.updatedAt) || 0
  };
}

export async function onRequestGet(ctx) {
  const env = ctx.env, kv = env.TEAM_KV;
  const u = new URL(ctx.request.url);
  const key = ctx.request.headers.get("x-key") || u.searchParams.get("key") || "";
  const stored = kv ? await kv.get("offramp:cfg", "json").catch(() => null) : null;
  const cfg = mergeCfg(stored);
  const isAdmin = keyOk(env, key);
  const outCfg = isAdmin
    ? cfg
    : Object.assign({}, cfg, {
        notice: String(cfg.notice || "").replace(/\bBAXS\b/gi, "持牌合规结汇通道"),
        enterprise: Object.assign({}, cfg.enterprise, {
          baxsStatus: String((cfg.enterprise && cfg.enterprise.baxsStatus) || "").replace(/\bBAXS\b/gi, "持牌合规结汇通道")
        })
      });
  return json({
    ok: true,
    cfg: outCfg,
    isAdmin,
    updatedAt: cfg.updatedAt
  });
}

export async function onRequestPost(ctx) {
  const env = ctx.env, kv = env.TEAM_KV;
  let body = {};
  try { body = await ctx.request.json(); } catch (e) {}
  const key = ctx.request.headers.get("x-key") || body.key || "";
  if (!keyOk(env, key)) return json({ error: "口令不对" }, 403);
  if (!kv) return json({ error: "KV 未就绪" }, 503);

  const cur = await kv.get("offramp:cfg", "json").catch(() => null);
  const next = mergeCfg({
    ...(cur || {}),
    ...(body.cfg && typeof body.cfg === "object" ? body.cfg : body),
    updatedAt: Date.now()
  });
  await kv.put("offramp:cfg", JSON.stringify(next));
  return json({ ok: true, cfg: next, updatedAt: next.updatedAt });
}
