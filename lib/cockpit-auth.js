// 🔐 AiLGNS 站长作战台零信任鉴权模块（专属高熵 Key + HttpOnly 签名会话 Cookie + 原子滑动窗口防爆破 + 机器 HMAC-SHA256 Nonce 防重放 + 域名/Origin 强锁）
// 严格原则：
//   1. 绝不复用 FEEDBACK_KEY 作为作战台机器或人工主凭据（仅接受独立 COCKPIT_ADMIN_KEY_SHA256 专属 Key）；
//   2. 严禁预览域 / *.pages.dev / ailgns-data.pages.dev 访问作战台接口；
//   3. 登录仅走 JSON POST + 独立 Key SHA-256 恒时校验，签发 __Host-ck_sess（HttpOnly + Secure + SameSite=Strict）30 天会话 Cookie，轮换 Key 或会话密钥立即全端失效；
//   4. 机器 HMAC 采用「120 秒时间窗 + 32 位随机 Nonce（原子排重）」彻底消除同秒多通知碰撞；失败一律 fail-closed。

export const DEFAULT_ACCESS_TEAM = "ailgns-data-pages.cloudflareaccess.com";
export const DEFAULT_ACCESS_AUD = "71dba26270d899321c99147cea4ebb901cb1332fc45df97e0cec60bfd9740dad";
export const DEFAULT_OWNER_EMAIL = "juzhang666888@gmail.com";
export const ALLOWED_COCKPIT_HOSTS = new Set(["ailgns.dev", "www.ailgns.dev"]);
export const ALLOWED_COCKPIT_ORIGINS = new Set(["https://ailgns.dev", "https://www.ailgns.dev"]);

export const COCKPIT_SESSION_COOKIE = "__Host-ck_sess";
export const COCKPIT_SESSION_TTL_SEC = 30 * 24 * 3600;
export const LOGIN_RL_WINDOW_SEC = 600;
export const LOGIN_RL_MAX_PER_IP = 8;
export const LOGIN_RL_MAX_GLOBAL = 40;
export const LOGIN_RL_GLOBAL_SCOPE = "login_fail_global";
export const SESSION_REVOKED_SCOPE = "sess_revoked";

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

  return { ok: true, email, sub: String(payload.sub || ""), exp: payload.exp, authMethod: "access_jwt" };
}

// ---------- 作战台专属 Key + HttpOnly 签名会话 Cookie + 滑动窗口防爆破 ----------
function bytesToBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function getValidAdminKeyHash(env) {
  const h = String((env && env.COCKPIT_ADMIN_KEY_SHA256) || "").trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(h) ? h : "";
}

function getSessionSigningSecret(env) {
  const keyHash = getValidAdminKeyHash(env);
  const sessSec = String((env && env.COCKPIT_SESSION_SECRET) || "").trim();
  if (!keyHash || sessSec.length < 32) return "";
  // 绑定 COCKPIT_SESSION_SECRET 与 COCKPIT_ADMIN_KEY_SHA256：任一轮换即令全部旧会话 Cookie 即刻失效
  return "ck-sess-v1:" + sessSec + ":" + keyHash;
}

export function isCockpitKeyAuthConfigured(env) {
  return Boolean(getSessionSigningSecret(env));
}

export async function verifyCockpitAdminKey(submittedKey, env) {
  const wantHash = getValidAdminKeyHash(env);
  if (!wantHash) return { ok: false, reason: "key_unconfigured" };
  if (typeof submittedKey !== "string") return { ok: false, reason: "invalid_key_type" };
  const raw = submittedKey.trim();
  if (raw.length < 16 || raw.length > 256) return { ok: false, reason: "invalid_key" };
  const gotHash = await sha256Hex(raw);
  const match = await safeEqSecret(gotHash, wantHash);
  return match ? { ok: true } : { ok: false, reason: "invalid_key" };
}

export async function issueCockpitSessionCookie(env, nowSec = Math.floor(Date.now() / 1000)) {
  const secret = getSessionSigningSecret(env);
  if (!secret) throw new Error("session_unconfigured");
  const email = String((env && env.COCKPIT_OWNER_EMAIL) || DEFAULT_OWNER_EMAIL).trim().toLowerCase();
  const exp = nowSec + COCKPIT_SESSION_TTL_SEC;
  const payloadObj = { v: 1, sub: "owner", email, iat: nowSec, exp, jti: randomNonceHex() };
  const payloadB64 = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payloadObj)));
  const sig = await hmacSha256Hex(secret, "ck-sess-v1." + payloadB64);
  const token = payloadB64 + "." + sig;
  const cookie = `${COCKPIT_SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${COCKPIT_SESSION_TTL_SEC}`;
  return { cookie, email, exp };
}

export function clearCockpitSessionCookie() {
  return `${COCKPIT_SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

export function hasCockpitSessionCookie(request) {
  return Boolean(parseCookie(request.headers.get("cookie") || "", COCKPIT_SESSION_COOKIE));
}

export async function verifyCockpitSessionCookie(request, env, nowSec = Math.floor(Date.now() / 1000), db = null) {
  const secret = getSessionSigningSecret(env);
  if (!secret) return { ok: false, reason: "session_unconfigured" };
  const token = parseCookie(request.headers.get("cookie") || "", COCKPIT_SESSION_COOKIE);
  if (!token) return { ok: false, reason: "missing_session_cookie" };

  const parts = token.split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed_session" };
  const payloadB64 = parts[0];
  const sigHex = parts[1].toLowerCase();
  if (!/^[A-Za-z0-9_-]{16,1024}$/.test(payloadB64) || !/^[0-9a-f]{64}$/.test(sigHex)) {
    return { ok: false, reason: "malformed_session" };
  }

  const expectedSig = await hmacSha256Hex(secret, "ck-sess-v1." + payloadB64);
  const valid = await safeEqSecret(sigHex, expectedSig);
  if (!valid) return { ok: false, reason: "session_bad_sig" };

  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64)));
  } catch (e) {
    return { ok: false, reason: "session_decode_err" };
  }
  const wantEmail = String((env && env.COCKPIT_OWNER_EMAIL) || DEFAULT_OWNER_EMAIL).trim().toLowerCase();
  const jti = typeof (payload && payload.jti) === "string" ? payload.jti.trim().toLowerCase() : "";
  if (
    !payload ||
    payload.v !== 1 ||
    payload.sub !== "owner" ||
    !/^[0-9a-f]{32}$/.test(jti) ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number" ||
    !Number.isSafeInteger(payload.iat) ||
    !Number.isSafeInteger(payload.exp) ||
    payload.iat > nowSec + 30 ||
    nowSec >= payload.exp ||
    payload.exp - payload.iat > COCKPIT_SESSION_TTL_SEC + 60 ||
    String(payload.email || "").trim().toLowerCase() !== wantEmail
  ) {
    return { ok: false, reason: "session_expired_or_invalid" };
  }
  const useDb = db || (env && env.COCKPIT_DB) || null;
  if (useDb) {
    const rev = await useDb.prepare(
      "SELECT 1 AS hit FROM ck_nonce WHERE scope = ? AND nonce = ? AND expires_at > ? LIMIT 1"
    ).bind(SESSION_REVOKED_SCOPE, jti, nowSec).first();
    if (rev) return { ok: false, reason: "session_revoked" };
  }
  return { ok: true, email: wantEmail, sub: "owner", jti, exp: payload.exp, authMethod: "session_cookie" };
}

export async function revokeCockpitSession(db, jti, expSec, nowSec = Math.floor(Date.now() / 1000)) {
  if (!db || !/^[0-9a-f]{32}$/.test(String(jti || ""))) return;
  const exp = Number.isSafeInteger(expSec) && expSec > nowSec ? expSec : (nowSec + COCKPIT_SESSION_TTL_SEC);
  await db.batch([
    db.prepare("DELETE FROM ck_nonce WHERE scope = ? AND expires_at <= ?").bind(SESSION_REVOKED_SCOPE, nowSec),
    db.prepare("INSERT OR IGNORE INTO ck_nonce (scope, nonce, expires_at) VALUES (?, ?, ?)").bind(SESSION_REVOKED_SCOPE, String(jti), exp),
  ]);
}

export async function verifyCockpitHumanAuth(request, env, nowSec = Math.floor(Date.now() / 1000)) {
  return verifyCockpitSessionCookie(request, env, nowSec, env && env.COCKPIT_DB ? env.COCKPIT_DB : null);
}

/**
 * 将客户端 IP 规范化为限频桶键：
 * - IPv4-mapped IPv6（::ffff:a.b.c.d）归为对应 IPv4；
 * - 标准 IPv6 展开 :: 后严格按 /64 前缀（前 4 组 16-bit）归桶，防止单机轮换 /64 内地址绕过单 IP 限频。
 */
export function normalizeClientIpBucket(rawIp) {
  const ip = String(rawIp || "").trim().toLowerCase().slice(0, 128);
  if (!ip) return "unknown";
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (mapped) return mapped[1];
  if (ip.includes(":")) {
    const noZone = ip.split("%")[0];
    const parts = noZone.split("::");
    if (parts.length <= 2) {
      const left = parts[0] ? parts[0].split(":").filter(Boolean) : [];
      const right = parts.length === 2 && parts[1] ? parts[1].split(":").filter(Boolean) : [];
      const missing = 8 - (left.length + right.length);
      if (missing >= 0 && left.length + right.length <= 8) {
        const full = left.concat(Array(parts.length === 2 ? missing : 0).fill("0"), right);
        if (full.length === 8 && full.every((g) => /^[0-9a-f]{1,4}$/.test(g))) {
          return "v6:" + full.slice(0, 4).map((g) => g.padStart(4, "0")).join(":") + "::/64";
        }
      }
    }
  }
  return ip;
}

export async function loginIpScope(request) {
  const bucket = normalizeClientIpBucket(request.headers.get("cf-connecting-ip"));
  const h = (await sha256Hex("ck-login-rl:" + bucket)).slice(0, 32);
  return { scope: "login_fail:" + h, tag: "ip:" + h.slice(0, 12) };
}

/**
 * 原子化单 IP（IPv6 按 /64）滑动窗口防爆破预占：
 * - 仅以单 IP/子网 10 分钟 8 次作为验 Key 前置硬闸，绝不让全站噪声计数在验 Key 前反锁站长本人！
 * - 全站计数（LOGIN_RL_MAX_GLOBAL=40）作为有上限审计节流阀，避免分布式探测刷爆 ck_event；
 * - 每次登录顺带全局回收所有已过期的 login_fail* 行，防止一次性 IP 堆积。
 */
export async function reserveLoginAttempt(db, ipScope, nowSec = Math.floor(Date.now() / 1000)) {
  if (!db) return { ok: false, reason: "db_missing", retryAfterSec: LOGIN_RL_WINDOW_SEC };
  const scopeStr = String(ipScope);
  const attemptNonce = randomNonceHex();
  const exp = nowSec + LOGIN_RL_WINDOW_SEC;
  const results = await db.batch([
    db.prepare("DELETE FROM ck_nonce WHERE scope LIKE 'login_fail%' AND expires_at <= ?")
      .bind(nowSec),
    db.prepare(
      "INSERT INTO ck_nonce (scope, nonce, expires_at) " +
      "SELECT ?, ?, ? " +
      "WHERE (SELECT COUNT(*) FROM ck_nonce WHERE scope = ? AND expires_at > ?) < ?"
    ).bind(scopeStr, attemptNonce, exp, scopeStr, nowSec, LOGIN_RL_MAX_PER_IP),
    db.prepare(
      "INSERT INTO ck_nonce (scope, nonce, expires_at) " +
      "SELECT ?, ?, ? " +
      "WHERE EXISTS (SELECT 1 FROM ck_nonce WHERE scope = ? AND nonce = ?) " +
      "  AND (SELECT COUNT(*) FROM ck_nonce WHERE scope = ? AND expires_at > ?) < ?"
    ).bind(
      LOGIN_RL_GLOBAL_SCOPE, attemptNonce, exp,
      scopeStr, attemptNonce,
      LOGIN_RL_GLOBAL_SCOPE, nowSec, LOGIN_RL_MAX_GLOBAL
    ),
  ]);
  const inserted = Number((results && results[1] && results[1].meta && results[1].meta.changes) || 0) === 1;
  if (!inserted) {
    return { ok: false, reason: "ip_rate_limited", retryAfterSec: LOGIN_RL_WINDOW_SEC };
  }
  const globalRecorded = Number((results && results[2] && results[2].meta && results[2].meta.changes) || 0) === 1;
  return { ok: true, attemptNonce, globalSaturated: !globalRecorded };
}

export async function recordLoginFailureAudit(db, ipTag, nowSec = Math.floor(Date.now() / 1000)) {
  if (!db) return;
  await db.prepare(
    "INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'login_failed', '', '', '', 'invalid_key', '{}')"
  ).bind(nowSec * 1000, String(ipTag || "ip:unknown")).run();
}

export async function clearLoginFailures(db, ipScope, attemptNonce, actor, ipTag = "", nowSec = Math.floor(Date.now() / 1000)) {
  if (!db) return;
  const metaJson = JSON.stringify({ ip: String(ipTag || "") });
  await db.batch([
    db.prepare("DELETE FROM ck_nonce WHERE scope = ?").bind(String(ipScope)),
    db.prepare("DELETE FROM ck_nonce WHERE scope = ? AND nonce = ?").bind(LOGIN_RL_GLOBAL_SCOPE, String(attemptNonce || "")),
    db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'login_success', '', '', '', 'admin_key', ?)").bind(nowSec * 1000, String(actor || "owner"), metaJson),
  ]);
}
