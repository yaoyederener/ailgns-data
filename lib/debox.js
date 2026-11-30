// DeBox 机器人发消息（服务器端）。密钥放在 Cloudflare 环境变量：DEBOX_API_KEY（必填）、DEBOX_API_SECRET（可选，用于签名）
const API = "https://open.debox.pro/openapi/";

async function sha1Hex(s) {
  const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function deboxCall(env, path, body, method = "POST") {
  if (!env.DEBOX_API_KEY) throw new Error("no DEBOX_API_KEY");
  const nonce = String(Math.floor(Math.random() * 2 ** 31)), ts = String(Math.floor(Date.now() / 1000));
  const headers = { "content-type": "application/json", "X-API-KEY": env.DEBOX_API_KEY, nonce, timestamp: ts, "X-Request-Id": crypto.randomUUID() };
  if (env.DEBOX_API_SECRET) headers.signature = await sha1Hex(env.DEBOX_API_SECRET + nonce + ts);
  const r = await fetch(API + path, { method, headers, body: method === "POST" ? JSON.stringify(body || {}) : undefined, signal: AbortSignal.timeout(8000) }); /* DeBox 8 秒不回就算这条没发成，别把调用的人拖死（2026-11-14 OTC 监听就是这么卡住的） */
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !(j.ok || j.success)) throw new Error("debox " + path + " " + r.status + " " + JSON.stringify(j).slice(0, 200));
  return j.result;
}

// DeBox 公开 OpenAPI（用户 / 动态）：文档要求 13 位毫秒 timestamp、8 位 nonce、signature=SHA1(appsecret+nonce+timestamp)；
// 返回结构是 {data}（bot 接口是 {result}）。没权限 / 查不到就抛错，调用方转人工。
export async function deboxGet(env, path) {
  if (!env.DEBOX_API_KEY) throw new Error("no DEBOX_API_KEY");
  const nonce = String(Math.floor(10000000 + Math.random() * 90000000));
  const ts = String(Date.now());
  const headers = { "content-type": "application/json", "accept": "application/json", "X-API-KEY": env.DEBOX_API_KEY, nonce, timestamp: ts, "X-Request-Id": crypto.randomUUID() };
  if (env.DEBOX_APP_ID) headers.app_id = env.DEBOX_APP_ID;
  if (env.DEBOX_API_SECRET) headers.signature = await sha1Hex(env.DEBOX_API_SECRET + nonce + ts);
  const r = await fetch(API + path, { method: "GET", headers, signal: AbortSignal.timeout(8000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !(j.success || j.code === 1 || j.ok)) throw new Error("debox " + path + " " + r.status + " " + JSON.stringify(j).slice(0, 200));
  return j.data !== undefined ? j.data : j.result;
}

// 推送给关注机器人的所有人（要 DeBox 给机器人开通订阅号权限）
export function sendDeboxFans(env, chatId, text, chatType = "group") {
  return deboxCall(env, "bot/sendMessageToFans", { chat_id: String(chatId), chat_type: chatType, content: text, parse_mode: "text" });
}

export function sendDebox(env, chatId, text, chatType = "private", extra) {
  return deboxCall(env, "bot/sendMessage", Object.assign({ chat_id: String(chatId), chat_type: chatType, content: text, parse_mode: "text" }, extra || {}));
}
