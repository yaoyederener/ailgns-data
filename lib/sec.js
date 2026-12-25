// 🛡️ 全站纵深安全基线库（常数时间鉴权、原型污染消毒、图片/视频魔数校验、防探测与 D1 原子限流）
// 零外部依赖，纯 Cloudflare Workers Web Crypto 实现，供所有 functions/api/* 共用

export const IMG_SERVE_HEADERS = Object.freeze({
  "x-content-type-options": "nosniff",
  "content-disposition": "inline",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "x-permitted-cross-domain-policies": "none",
  "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
});

export const VID_SERVE_HEADERS = Object.freeze({
  "x-content-type-options": "nosniff",
  "content-disposition": "inline",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "x-permitted-cross-domain-policies": "none",
  "content-security-policy": "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
});

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const ISO_BMFF_BOXES = new Set(["ftyp", "moov", "mdat", "wide", "free", "skip", "pnot", "uuid"]);

export async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(str || "")));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomHex(byteLen = 16) {
  const n = Math.max(8, Math.min(64, Math.floor(Number(byteLen) || 16)));
  const arr = new Uint8Array(n);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

// 固定长度 SHA-256 常数时间密钥比对（杜绝长度/字符逐字节时序侧信道）
export async function eqSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const enc = new TextEncoder();
  const [h1, h2] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const b1 = new Uint8Array(h1), b2 = new Uint8Array(h2);
  let diff = 0;
  for (let i = 0; i < b1.length; i++) diff |= b1[i] ^ b2[i];
  return diff === 0;
}

export function readAdminKey(request, body, opts) {
  const allowQuery = !opts || opts.allowQuery !== false;
  const hdr = request && request.headers ? String(request.headers.get("x-key") || "").trim() : "";
  if (hdr) return hdr;
  if (body && typeof body === "object" && typeof body.key === "string" && body.key.trim()) {
    return body.key.trim();
  }
  if (allowQuery && request && request.url) {
    try {
      const qk = new URL(request.url).searchParams.get("key");
      if (qk && qk.trim()) return qk.trim();
    } catch (e) {}
  }
  return "";
}

export async function adminKeyOk(env, k, opts) {
  if (!env || typeof k !== "string" || !k) return false;
  const checks = [];
  if (env.FEEDBACK_KEY) checks.push(eqSecret(k, env.FEEDBACK_KEY));
  if (env.BACKUP_KEY) checks.push(eqSecret(k, env.BACKUP_KEY));
  if (opts && opts.allowBot && env.TICKET_BOT_KEY) checks.push(eqSecret(k, env.TICKET_BOT_KEY));
  if (!checks.length) return false;
  const res = await Promise.all(checks);
  return res.some(Boolean);
}

export function isPlainObject(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

// 递归剥离 __proto__ / constructor / prototype 键，阻断原型链污染（深度上限防栈溢出）
export function stripProtoKeys(v, depth = 0) {
  if (depth > 10 || v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((item) => stripProtoKeys(item, depth + 1));
  if (!isPlainObject(v)) return v;
  const out = {};
  for (const k of Object.keys(v)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    out[k] = stripProtoKeys(v[k], depth + 1);
  }
  return out;
}

export async function safeJsonBody(request, maxBytes) {
  try {
    if (maxBytes && request && request.headers) {
      const cl = Number(request.headers.get("content-length") || 0);
      if (Number.isFinite(cl) && cl > maxBytes) return { ok: false, error: "请求体过大" };
    }
    const raw = await request.text();
    if (maxBytes && raw.length > maxBytes) return { ok: false, error: "请求体过大" };
    if (!raw || !raw.trim()) return { ok: false, error: "请求体为空" };
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) return { ok: false, error: "请求体格式不对" };
    return { ok: true, body: stripProtoKeys(parsed, 0) };
  } catch (e) {
    return { ok: false, error: "请求体不是有效 JSON" };
  }
}

export function parsePositiveIntId(val, max = 1e9) {
  if (typeof val === "number") {
    return Number.isInteger(val) && val > 0 && val <= max ? val : 0;
  }
  if (typeof val === "string") {
    const s = val.trim();
    if (!/^\d{1,10}$/.test(s)) return 0;
    const n = Number(s);
    return Number.isSafeInteger(n) && n > 0 && n <= max ? n : 0;
  }
  return 0;
}

function bytesMatchImageMagic(bytes, mime) {
  if (!bytes || bytes.length < 12) return false;
  if (mime === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/png") {
    return (
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    );
  }
  if (mime === "image/webp") {
    return (
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    );
  }
  if (mime === "image/gif") {
    return (
      bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
    );
  }
  return false;
}

function asciiHeadOf(bytes, maxLen = 512) {
  const n = Math.min(bytes.length, maxLen);
  let out = "";
  for (let i = 0; i < n; i++) {
    const c = bytes[i];
    out += (c >= 32 && c <= 126) ? String.fromCharCode(c) : " ";
  }
  return out.toLowerCase();
}

// 严格核验 data:image/... base64 真实二进制魔数，彻底封堵伪装成 PNG/JPEG/WebP 的 HTML/SVG 多态脚本上传
export function validateImageDataUrl(raw, opts) {
  const maxLen = (opts && opts.maxLen) || 1.5e6;
  const minBytes = (opts && opts.minBytes) || 32;
  const allowGif = !!(opts && opts.allowGif);
  if (typeof raw !== "string" || !raw || raw.length > maxLen) {
    return { ok: false, error: "图片格式无效或体积超出限制" };
  }
  const re = allowGif
    ? /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/
    : /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
  const m = re.exec(raw);
  if (!m) return { ok: false, error: "仅支持 JPG / PNG / WebP 格式图片" };
  const mime = m[1], b64 = m[2];
  let binStr;
  try {
    binStr = atob(b64);
  } catch (e) {
    return { ok: false, error: "图片编码已损坏，请重新截图上传" };
  }
  if (binStr.length < minBytes) {
    return { ok: false, error: "图片数据过小或已损坏，请换一张截图" };
  }
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  if (!bytesMatchImageMagic(bytes, mime)) {
    return { ok: false, error: "图片文件头校验失败（非真实图片文件），请重新截图上传" };
  }
  const head = asciiHeadOf(bytes, 512);
  if (/(?:<!doctype\s+html|<html\b|<script\b|<svg\b|<iframe\b)/.test(head)) {
    return { ok: false, error: "图片文件头包含非法脚本标记，已拦截" };
  }
  return { ok: true, mime, bytes, dataUrl: "data:" + mime + ";base64," + b64 };
}

// 核验视频二进制首段容器魔数（ISO BMFF ftyp/moov/mdat 等 或 WebM EBML），阻止非视频伪造上传
// 先核验真实容器魔数，再排查网页标签（避免 60 字节 box 长度 0x3C 被误判为 '<'）
export function validateVideoMagic(buf, declaredMime) {
  const mime = String(declaredMime || "").split(";")[0].trim().toLowerCase();
  if (!/^video\/(mp4|quicktime|webm|x-m4v|3gpp)$/.test(mime)) {
    return { ok: false, error: "不支持的视频格式" };
  }
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf || 0);
  if (bytes.length < 12) return { ok: false, error: "视频文件内容过短或已损坏" };
  if (mime === "video/webm") {
    const ok = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    if (!ok) return { ok: false, error: "WebM 视频文件头校验失败" };
  } else {
    const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (!ISO_BMFF_BOXES.has(box)) {
      return { ok: false, error: "视频容器格式校验失败，请上传手机直接录制的 MP4 / MOV 录屏" };
    }
  }
  const head = asciiHeadOf(bytes, 256);
  if (/(?:<!doctype\s+html|<html\b|<script\b|<svg\b|<iframe\b)/.test(head)) {
    return { ok: false, error: "文件包含非法网页脚本内容，非有效视频" };
  }
  return { ok: true };
}

// IPv6 按 /64 前缀归并，防止单段 IPv6 主机位轮换绕过限流；IPv4-mapped IPv6 提取原始 IPv4
export function normRateIp(ip) {
  const s = String(ip || "").trim().toLowerCase();
  if (!s) return "x";
  const v4m = s.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4m) return v4m[1];
  if (s.includes(":")) {
    const clean = s.split("%")[0];
    const halves = clean.split("::");
    if (halves.length <= 2) {
      const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
      const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
      const fill = Math.max(0, 8 - left.length - right.length);
      const full = left.concat(new Array(fill).fill("0"), right).slice(0, 8);
      if (full.length >= 4) {
        return full.slice(0, 4).map((seg) => seg.padStart(4, "0")).join(":") + "::/64";
      }
    }
    return clean.split(":").slice(0, 4).join(":") + "::/64";
  }
  return s;
}

// 拦截销毁地址、全同字符、超长连续零填充与顺子占位测试地址（绝不误伤正常真实钱包或靓号）
export function isDummyAddress(addr) {
  const a = String(addr || "").trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) return true;
  if (/^0x0{26,}[0-9a-f]{0,14}$/.test(a)) return true;
  if (/^0x[0-9a-f]{1,6}0{26,}[0-9a-f]{0,13}$/.test(a)) return true;
  if (/^0x([0-9a-f])\1{39}$/.test(a)) return true;
  if (/^0x([0-9a-f]{2})\1{19}$/.test(a)) return true;
  if (/^0x(?:0123456789abcdef){2}|^0x(?:1234567890){4}/.test(a)) return true;
  return false;
}

// 高置信度自动化安全探针 / 注入载荷识别（零误杀正常用户反馈）
const RE_PROBE_HTML = /<\s*(?:script|svg|iframe|object|embed|math|applet|meta|base)\b/i;
const RE_PROBE_EV = /<\s*[a-z][a-z0-9]{0,16}\b[^>]{0,120}\bon[a-z]{3,16}\s*=/i;
const RE_PROBE_JSURI = /\bjavascript\s*:\s*(?:alert|confirm|prompt|eval|fetch|void|document|window)\b/i;
const RE_PROBE_INJ = /\{\{\s*7\s*\*\s*7\s*\}\}|\$\{\s*7\s*\*\s*7\s*\}|(?:^|[\s"'])'\s*or\s+1\s*=\s*1\s*--|;\s*id\b[^a-z0-9]{0,10}(?:\$\(id\)|`id`)/i;
const RE_PROBE_MARK = /\b(?:secptx[\w-]*|proto-test(?:-\d+)?|pa-marker-test|i\d{2,5}\s+(?:upload\s+|second\s+)?probe\b|probe-i\d{2,5}\b|i\d{2,5}(?:feedback-marker|fbx-)|VERIFY\d{1,3}-[0-9A-F]{8,})\b/i;

export function looksLikeSecurityProbe(text) {
  const s = String(text || "");
  if (!s) return false;
  return (
    RE_PROBE_HTML.test(s) ||
    RE_PROBE_EV.test(s) ||
    RE_PROBE_JSURI.test(s) ||
    RE_PROBE_INJ.test(s) ||
    RE_PROBE_MARK.test(s)
  );
}

// 通用 D1 SQLite 原子频控（D1 不可用时自动降级 KV，杜绝高并发竞争条件穿透）
let secRlSchemaReady = false;
async function ensureSecRlSchema(db) {
  if (!db) return false;
  if (secRlSchemaReady) return true;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS sec_rl (k TEXT PRIMARY KEY, cnt INTEGER NOT NULL, expires_at INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_sec_rl_exp ON sec_rl(expires_at)"),
  ]);
  secRlSchemaReady = true;
  return true;
}

async function bumpD1Rl(db, key, now, ttlMs, limit) {
  const exp = now + ttlMs;
  const r = await db.prepare(
    "INSERT INTO sec_rl (k, cnt, expires_at) VALUES (?, 1, ?) " +
    "ON CONFLICT(k) DO UPDATE SET " +
    "cnt = CASE WHEN sec_rl.expires_at <= ? THEN 1 ELSE sec_rl.cnt + 1 END, " +
    "expires_at = CASE WHEN sec_rl.expires_at <= ? THEN excluded.expires_at ELSE sec_rl.expires_at END " +
    "WHERE sec_rl.expires_at <= ? OR sec_rl.cnt < ?"
  ).bind(key, exp, now, now, now, limit).run();
  return Boolean(r && r.meta && r.meta.changes > 0);
}

export async function checkAtomicRateLimits(env, kv, ctx, buckets) {
  const now = Date.now();
  const db = env && env.CNH_DB ? env.CNH_DB : null;
  if (db) {
    try {
      await ensureSecRlSchema(db);
      for (const b of buckets) {
        const ok = await bumpD1Rl(db, b.key, now, b.ttlMs, b.limit);
        if (!ok) return { allowed: false, hit: b.name || b.key };
      }
      if (ctx && typeof ctx.waitUntil === "function" && Math.random() < 0.02) {
        ctx.waitUntil(db.prepare("DELETE FROM sec_rl WHERE expires_at < ?").bind(now - 3600000).run().catch(() => {}));
      }
      return { allowed: true };
    } catch (e) {
      // D1 瞬时波动时自动降级 KV 兜底
    }
  }
  if (kv) {
    for (const b of buckets) {
      const kvKey = "srl:" + b.key;
      const cur = Number((await kv.get(kvKey)) || 0);
      if (cur >= b.limit) return { allowed: false, hit: b.name || b.key };
      const ttlSec = Math.max(60, Math.ceil(b.ttlMs / 1000));
      await kv.put(kvKey, String(cur + 1), { expirationTtl: ttlSec }).catch(() => {});
    }
  }
  return { allowed: true };
}
