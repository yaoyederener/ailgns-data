// 🔐 AiLGNS 站长作战台零信任鉴权模块（Cloudflare Access RS256 JWT + 机器 HMAC-SHA256 Nonce 防重放 + 域名/Origin 强锁）
// 严格原则：
//   1. 绝不复用 FEEDBACK_KEY 作为作战台机器或人工主凭据；
//   2. 严禁预览域 / *.pages.dev / ailgns-data.pages.dev 访问作战台接口；
//   3. 机器 HMAC 采用「120 秒时间窗 + 32 位随机 Nonce（原子排重）」彻底消除同秒多通知碰撞；
//   4. JWKS 强制刷新带 60 秒节流防恶意随机 kid 刷回源；失败一律 fail-closed。

export const DEFAULT_ACCESS_TEAM = "ailgns-data-pages.cloudflareaccess.com";
export const DEFAULT_ACCESS_AUD = "71dba26270d899321c99147cea4ebb901cb1332fc45df97e0cec60bfd9740dad";
export const DEFAULT_OWNER_EMAIL = "juzhang666888@gmail.com";
export const ALLOWED_COCKPIT_HOSTS = new Set(["ailgns.dev", "www.ailgns.dev"]);
export const ALLOWED_COCKPIT_ORIGINS = new Set(["https://ailgns.dev", "https://www.ailgns.dev"]);

export const NO_STORE_HEADERS = {
  "cache-control": "private, no-store, no-cache, must-revalidate, max-age=0",
  pragma: "no-cache",
  vary: "Cookie, Cf-Access-Jwt-Assertion, Origin",
};

export function jsonNoStore(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: Object.assign({ "content-type": "application/json; charset=utf-8" }, NO_STORE_HEADERS, extraHeaders),
  });
}

export function isAllowedCockpitHost(request) {
  try {
    const h = new URL(request.url).hostname.toLowerCase();
    return ALLOWED_COCKPIT_HOSTS.has(h);
  } catch (e) {
    return false;
  }
}

export function isAllowedCockpitOrigin(request) {
  const origin = String(request.headers.get("origin") || "").trim().toLowerCase();
  return ALLOWED_COCKPIT_ORIGINS.has(origin);
}

export async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(str == null ? "" : str)));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function safeEqSecret(a, b) {
  const sa = String(a == null ? "" : a);
  const sb = String(b == null ? "" : b);
  if (!sa || !sb) return false;
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(sa)),
    crypto.subtle.digest("SHA-256", enc.encode(sb)),
  ]);
  const ba = new Uint8Array(ha);
  const bb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

export function randomNonceHex() {
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(message)));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signMachineHmac(secret, method, pathname, tsSec, nonce, bodyText) {
  const bodyHash = await sha256Hex(bodyText || "");
  const payload = `${String(method).toUpperCase()}\n${String(pathname)}\n${String(tsSec)}\n${String(nonce)}\n${bodyHash}`;
  return hmacSha256Hex(secret, payload);
}

/**
 * 机器间 HMAC-SHA256 校验（120 秒时间窗 + 32位随机 Nonce + 请求体哈希；允许同秒合法并发，绝不自锁！）
 * 调用方须配合 D1 ck_nonce 表原子消费 (scope, nonce) 防止窗口内重放。
 */
export async function verifyMachineHmac({ method, pathname, tsHeader, nonceHeader, sigHeader, bodyText, secret, nowSec = Math.floor(Date.now() / 1000) }) {
  if (!secret) return { ok: false, reason: "secret_unconfigured" };
  const tsRaw = String(tsHeader || "").trim();
  const nonceRaw = String(nonceHeader || "").trim().toLowerCase();
  const sigRaw = String(sigHeader || "").trim().toLowerCase();
  if (!/^\d{9,12}$/.test(tsRaw) || !/^[0-9a-f]{16,64}$/.test(nonceRaw) || !/^[0-9a-f]{64}$/.test(sigRaw)) {
    return { ok: false, reason: "malformed_headers" };
  }
  const ts = Number(tsRaw);
  if (!Number.isSafeInteger(ts) || Math.abs(nowSec - ts) > 120) {
    return { ok: false, reason: "timestamp_out_of_window" };
  }
  const expected = await signMachineHmac(secret, method, pathname, ts, nonceRaw, bodyText || "");
  const match = await safeEqSecret(sigRaw, expected);
  if (!match) return { ok: false, reason: "invalid_signature" };
  return { ok: true, ts, nonce: nonceRaw };
}

/**
 * 原子消费机器 Nonce（利用 COCKPIT_DB ck_nonce 主键唯一约束，并发与重放 100% 原子拦截）
 */
export async function consumeMachineNonce(db, scope, nonce, nowSec = Math.floor(Date.now() / 1000)) {
  if (!db) return { ok: false, reason: "db_missing" };
  const exp = nowSec + 300;
  const res = await db.prepare(
    "INSERT OR IGNORE INTO ck_nonce (scope, nonce, expires_at) VALUES (?, ?, ?)"
  ).bind(String(scope), String(nonce), exp).run();
  const inserted = !!(res && res.meta && Number(res.meta.changes || 0) === 1);
  if (!inserted) return { ok: false, reason: "nonce_replay" };
  // 顺手清理已过期旧 nonce（轻量无阻塞）
  await db.prepare("DELETE FROM ck_nonce WHERE expires_at < ?").bind(nowSec - 60).run().catch(() => {});
  return { ok: true };
}

/**
 * 仅供只读后台 GET 面板使用的独立密钥校验（严禁在任何 POST 写接口调用！）
 */
export async function readOnlyCockpitKeyOk(request, env) {
  const want = env && env.COCKPIT_READ_KEY ? String(env.COCKPIT_READ_KEY).trim() : "";
  const got = String(request.headers.get("x-cockpit-read") || "").trim();
  if (!want || !got) return false;
  return safeEqSecret(got, want);
}

// ---------- Cloudflare Access RS256 JWT 验签 ----------
function base64UrlToBytes(b64u) {
  const s = String(b64u || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function parseCookie(cookieHeader, name) {
  const raw = String(cookieHeader || "");
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return "";
}

const jwksCache = new Map(); // teamDomain -> { fetchedAt, lastForceAt, keysByKid }

async function getAccessPublicKey(teamDomain, kid, forceRefresh = false) {
  const now = Date.now();
  const cached = jwksCache.get(teamDomain);
  if (!forceRefresh && cached && now - cached.fetchedAt < 3600 * 1000 && cached.keysByKid.has(kid)) {
    return cached.keysByKid.get(kid);
  }
  // 防恶意随机 kid 刷回源：强制刷新最少间隔 60 秒
  if (forceRefresh && cached && now - (cached.lastForceAt || 0) < 60 * 1000) {
    return cached.keysByKid.get(kid) || null;
  }
  const resp = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, {
    cf: { cacheTtl: 300, cacheEverything: false },
  });
  if (!resp.ok) return null;
  const data = await resp.json();
  const keys = Array.isArray(data && data.keys) ? data.keys : [];
  const map = new Map();
  for (const jwk of keys) {
    if (!jwk || !jwk.kid || jwk.kty !== "RSA") continue;
    try {
      const cryptoKey = await crypto.subtle.importKey(
        "jwk",
        jwk,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"]
      );
      map.set(String(jwk.kid), cryptoKey);
    } catch (e) {}
  }
  jwksCache.set(teamDomain, { fetchedAt: now, lastForceAt: forceRefresh ? now : (cached ? cached.lastForceAt : 0), keysByKid: map });
  return map.get(kid) || null;
}

export async function verifyAccessJwt(request, env) {
  const teamDomain = String((env && env.COCKPIT_ACCESS_TEAM) || DEFAULT_ACCESS_TEAM).trim().toLowerCase();
  const wantAud = String((env && env.COCKPIT_ACCESS_AUD) || DEFAULT_ACCESS_AUD).trim();
  const wantEmail = String((env && env.COCKPIT_OWNER_EMAIL) || DEFAULT_OWNER_EMAIL).trim().toLowerCase();

  const token =
    String(request.headers.get("cf-access-jwt-assertion") || "").trim() ||
    parseCookie(request.headers.get("cookie") || "", "CF_Authorization");
  if (!token) return { ok: false, reason: "missing_access_jwt" };

  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed_jwt" };

  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1])));
  } catch (e) {
    return { ok: false, reason: "jwt_decode_err" };
  }

  if (!header || header.alg !== "RS256" || !header.kid) {
    return { ok: false, reason: "unsupported_alg" };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || typeof payload.exp !== "number" || nowSec >= payload.exp) {
    return { ok: false, reason: "jwt_expired" };
  }
  if (typeof payload.nbf === "number" && nowSec < payload.nbf - 30) {
    return { ok: false, reason: "jwt_not_yet_valid" };
  }
  if (String(payload.iss || "").toLowerCase() !== `https://${teamDomain}`) {
    return { ok: false, reason: "jwt_bad_iss" };
  }
  const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audList.includes(wantAud)) {
    return { ok: false, reason: "jwt_bad_aud" };
  }
  const email = String(payload.email || "").trim().toLowerCase();
  if (!email || email !== wantEmail) {
    return { ok: false, reason: "jwt_email_denied" };
  }

  let pubKey = await getAccessPublicKey(teamDomain, String(header.kid), false);
  if (!pubKey) pubKey = await getAccessPublicKey(teamDomain, String(header.kid), true);
  if (!pubKey) return { ok: false, reason: "jwks_kid_not_found" };

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const sigBytes = base64UrlToBytes(parts[2]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", pubKey, sigBytes, signingInput);
  if (!valid) return { ok: false, reason: "jwt_bad_sig" };

  return { ok: true, email, sub: String(payload.sub || ""), exp: payload.exp };
}
