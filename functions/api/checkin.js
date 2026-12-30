// 📅 每日签到送农场金币 API（GET 查今日签到态/7天阶梯/资格核验/签到动态；POST 0 Gas 签名领取金币直达开心农场）
import { getCheckinOverview, claimDailyCheckin } from "../../lib/checkin.js";

const J = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});

export async function onRequestGet({ request, env }) {
  const db = env.CNH_DB || null;
  const kv = env.TEAM_KV || null;
  if (!db) return J({ ok: false, error: "数据库暂不可用，请稍后重试" }, 503);
  const url = new URL(request.url);
  const wallet = String(url.searchParams.get("a") || "").trim();
  try {
    return J(await getCheckinOverview(db, kv, wallet));
  } catch (e) {
    return J({ ok: false, error: String((e && e.message) || "加载签到数据失败") }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  const db = env.CNH_DB || null;
  const kv = env.TEAM_KV || null;
  if (!db || !kv) return J({ ok: false, error: "服务暂不可用，请稍后重试" }, 503);
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return J({ ok: false, error: "请求格式不对" }, 400);
  }
  try {
    const res = await claimDailyCheckin(db, kv, body || {});
    return J(res, res.status || (res.ok ? 200 : 400));
  } catch (e) {
    return J({ ok: false, error: String((e && e.message) || "签到处理失败，请稍后重试") }, 500);
  }
}
