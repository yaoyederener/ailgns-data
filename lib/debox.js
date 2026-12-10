// DeBox 机器人发消息（服务器端）。密钥放在 Cloudflare 环境变量：DEBOX_API_KEY（必填）、DEBOX_API_SECRET（可选，用于签名）
import { shortSiteUrls } from "./shorturl.js";
import { SUPPORT_USER } from "./support.js";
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

// 推送给关注机器人的所有人（要 DeBox 给机器人开通订阅号权限）
export function sendDeboxFans(env, chatId, text, chatType = "group") {
  return deboxCall(env, "bot/sendMessageToFans", { chat_id: String(chatId), chat_type: chatType, content: shortSiteUrls(text), parse_mode: "text" });
}

export function sendDebox(env, chatId, text, chatType = "private", extra) {
  // 群播报与面向客户的私信一律自动归一化为可点击短网址 https://ailgns.dev（不带后缀）；仅站长本人私聊保留后台直达链接
  const out = (chatType === "group" || String(chatId) !== String(SUPPORT_USER)) ? shortSiteUrls(text) : text;
  return deboxCall(env, "bot/sendMessage", Object.assign({ chat_id: String(chatId), chat_type: chatType, content: out, parse_mode: "text" }, extra || {}));
}
