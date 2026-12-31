// 🛡️ 被盗钱包免费链上诊断 & 批量资产抢回申请 API（/api/rescue-check · 隐藏预览）
// 安全红线：零私钥/零助记词、D1 原子限流（apply 异常闭锁）、防黑客独占占坑（允许竞争申请 + 后台冲突标红）、严格媒体类型与同源校验、脱敏诊断
import {
  low,
  isAddr,
  hasSecretMaterial,
  cleanText,
  loadDynamicBlacklist,
  validateSafeClient,
  diagnoseAddress,
  evalBatchEligibility,
  ensureLeadsSchema,
  genLeadId,
  PROTOCOL_ADDR_SET,
  MIN_BATCH_RESCUE_DAI,
  BATCH_SPLIT_CLIENT_PCT,
  BATCH_SPLIT_PLATFORM_PCT,
} from "../../lib/rescue-diag.js";

const MAX_BODY_BYTES = 8192;
const PUB_STATS_CACHE_KEY = "rck:pubstats:v2";
const PUB_STATS_TTL_SEC = 180;

const json = (o, s) =>
  Response.json(o, {
    status: s || 200,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });

function isExactJsonContentType(request) {
  const raw = String(request.headers.get("content-type") || "").trim();
  if (!raw) return false;
  const media = raw.split(";")[0].trim().toLowerCase();
  return media === "application/json";
}

const ALLOWED_ORIGINS = new Set([
  "https://ailgns.dev",
  "https://www.ailgns.dev",
  "https://ailgnsotc.com",
  "https://www.ailgnsotc.com",
  "https://ailgnsotc.net",
  "https://www.ailgnsotc.net",
  "https://ailgnsotc.org",
  "https://www.ailgnsotc.org",
  "https://ailgnsotc.cc",
  "https://www.ailgnsotc.cc",
  "https://ailgnsotc.xyz",
  "https://www.ailgnsotc.xyz",
  "https://ailgns-data.pages.dev",
]);

function isSameOriginOrDirect(request) {
  const origin = String(request.headers.get("origin") || "").trim();
  if (!origin) return true;
  try {
    const o = new URL(origin).origin.toLowerCase();
    if (ALLOWED_ORIGINS.has(o)) return true;
    const reqUrl = new URL(request.url);
    return o === reqUrl.origin.toLowerCase();
  } catch (e) {
    return false;
  }
}

async function readBoundedBody(request) {
  const clRaw = String(request.headers.get("content-length") || "").trim();
  if (clRaw) {
    if (!/^\d+$/.test(clRaw)) return { ok: false, status: 400, error: "请求头长度非法" };
    if (Number(clRaw) > MAX_BODY_BYTES) return { ok: false, status: 413, error: "请求内容过大" };
  }
  if (request.body && typeof request.body.getReader === "function") {
    const reader = request.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        const val = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value);
        total += val.byteLength;
        if (total > MAX_BODY_BYTES) {
          try { await reader.cancel(); } catch (e) {}
          return { ok: false, status: 413, error: "请求内容过大" };
        }
        chunks.push(val);
      }
    } catch (e) {
      return { ok: false, status: 400, error: "请求体读取失败" };
    }
    const merged = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
    try {
      return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(merged) };
    } catch (e) {
      return { ok: false, status: 400, error: "请求编码无效" };
    }
  }
  try {
    const ab = await request.arrayBuffer();
    if (ab.byteLength > MAX_BODY_BYTES) return { ok: false, status: 413, error: "请求内容过大" };
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(ab)) };
  } catch (e) {
    return { ok: false, status: 400, error: "请求体读取失败" };
  }
}

async function hashIp(request, env) {
  const ip =
    String(request.headers.get("cf-connecting-ip") || "").trim() ||
    String(request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown";
  const secretSalt = String((env && (env.RESCUE_TELE_KEY || env.FEEDBACK_KEY || env.BACKUP_KEY)) || "rck-local-salt");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secretSalt + ":rck-ip-v2:" + ip));
  return Array.from(new Uint8Array(digest)).slice(0, 14).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// D1 单语句强一致原子限流：failClosed=true 时存储异常即拒绝（用于 apply 写接口）
async function checkAtomicRateLimit(db, scope, ipHash, maxCount, windowSec, failClosed) {
  if (!db) return failClosed ? { ok: false, status: 503, error: "限流存储暂未就绪，请稍后重试" } : { ok: true };
  try {
    await ensureLeadsSchema(db);
    const nowSec = Math.floor(Date.now() / 1000);
    const bucket = Math.floor(nowSec / windowSec);
    const key = scope + ":" + ipHash + ":" + bucket;
    const exp = (bucket + 1) * windowSec + 30;
    const row = await db.prepare(
      "INSERT INTO rescue_rl (k, cnt, exp) VALUES (?, 1, ?) " +
      "ON CONFLICT(k) DO UPDATE SET cnt = CASE WHEN exp <= ? THEN 1 ELSE cnt + 1 END, exp = CASE WHEN exp <= ? THEN excluded.exp ELSE exp END " +
      "RETURNING cnt"
    ).bind(key, exp, nowSec, nowSec).first();
    if (Math.random() < 0.04) {
      db.prepare("DELETE FROM rescue_rl WHERE exp <= ?").bind(nowSec).run().catch(() => {});
    }
    const cnt = Number((row && row.cnt) || 0);
    if (cnt > maxCount) {
      return { ok: false, status: 429, error: scope === "apply" ? "当前提交次数过多，请 1 小时后再试" : "诊断请求过于频繁，请稍候几分钟再试" };
    }
    return { ok: true };
  } catch (e) {
    if (failClosed) return { ok: false, status: 503, error: "限流校验暂不可用，请稍后重试" };
    return { ok: true };
  }
}

// 脱敏公开信任摘要：仅聚合运行状态与独立受害户数，查库失败返回 null 绝不伪造 0 或假绿灯
async function readPublicTrustSummary(db, kv) {
  if (kv) {
    try {
      const cached = await kv.get(PUB_STATS_CACHE_KEY, "json");
      if (cached && typeof cached === "object" && Number(cached.fetchedAt || 0) > Date.now() - PUB_STATS_TTL_SEC * 1000) {
        return cached;
      }
    } catch (e) {}
  }

  let activeCases = null;
  let guardOnline = null;
  let pendingLeads = null;
  let anyDbError = false;
  const now = Date.now();
  if (db) {
    try {
      const rowsRes = await db.prepare(
        "SELECT status, telemetry_json FROM rescue_cases WHERE status IN ('running', 'deployed')"
      ).all();
      const rows = (rowsRes && rowsRes.results) || [];
      activeCases = rows.filter((r) => r && r.status === "running").length;
      let anyFresh = false;
      let anyTele = false;
      for (const r of rows) {
        if (!r || !r.telemetry_json) continue;
        try {
          const t = JSON.parse(r.telemetry_json);
          if (t && t.reportedAt) {
            anyTele = true;
            const ageSec = Math.max(0, Math.floor((now - Number(t.reportedAt)) / 1000));
            if (t.serviceActive && ageSec <= 300 && !t.haltReason) anyFresh = true;
          }
        } catch (e) {}
      }
      if (anyTele) guardOnline = anyFresh;
    } catch (e) {
      anyDbError = true;
    }
    try {
      await ensureLeadsSchema(db);
      const cntRow = await db.prepare("SELECT COUNT(DISTINCT victim) AS n FROM rescue_leads_v2 WHERE status = 'pending'").first();
      pendingLeads = cntRow && cntRow.n !== null && cntRow.n !== undefined ? Number(cntRow.n) : null;
    } catch (e) {
      anyDbError = true;
    }
  }

  const summary = {
    activeCases,
    guardOnline,
    pendingLeads,
    fetchedAt: now,
  };
  if (kv && !anyDbError) {
    try { await kv.put(PUB_STATS_CACHE_KEY, JSON.stringify(summary), { expirationTtl: PUB_STATS_TTL_SEC }); } catch (e) {}
  }
  return summary;
}

// 脱敏诊断载荷：移除内部工单号、黑名单原因与已登记安全地址
function sanitizePublicDiag(diag) {
  return {
    victim: diag.victim,
    code: {
      kind: diag.code.kind,
      delegate: diag.code.delegate || "",
      label: diag.code.label,
      risk: diag.code.risk,
    },
    flagged: Boolean(diag.blacklist && diag.blacklist.flagged),
    spot: diag.spot,
    turbine: diag.turbine,
    origin: diag.origin,
    prices: diag.prices,
    valuation: {
      spotDai: diag.valuation.spotDai,
      locksDai: diag.valuation.locksDai,
      pendingNetDai: diag.valuation.pendingNetDai,
      estTotalDai: diag.valuation.estTotalDai,
      confirmedFloorDai: diag.valuation.confirmedFloorDai,
      partial: Boolean(diag.valuation.partial),
    },
    diagnosedAt: diag.diagnosedAt,
  };
}

export async function onRequestGet(ctx) {
  const db = ctx.env.CNH_DB || null;
  const kv = ctx.env.TEAM_KV || null;
  const trust = await readPublicTrustSummary(db, kv);
  return json({
    ok: true,
    rules: {
      minDai: MIN_BATCH_RESCUE_DAI,
      splitClientPct: BATCH_SPLIT_CLIENT_PCT,
      splitPlatformPct: BATCH_SPLIT_PLATFORM_PCT,
      gasFirst: true,
      zeroPrivateKey: true,
    },
    trust,
    ts: Date.now(),
  });
}

export async function onRequestPost(ctx) {
  const db = ctx.env.CNH_DB || null;
  const kv = ctx.env.TEAM_KV || null;

  if (!isSameOriginOrDirect(ctx.request)) {
    return json({ ok: false, error: "非法跨站请求来源" }, 403);
  }
  if (!isExactJsonContentType(ctx.request)) {
    return json({ ok: false, error: "仅支持 application/json 请求" }, 415);
  }
  const bodyRes = await readBoundedBody(ctx.request);
  if (!bodyRes.ok) return json({ ok: false, error: bodyRes.error }, bodyRes.status);
  let b;
  try { b = JSON.parse(bodyRes.text); } catch (e) { return json({ ok: false, error: "请求参数格式错误" }, 400); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return json({ ok: false, error: "请求参数为空" }, 400);

  const act = String(b.action || "").trim();
  const ipHash = await hashIp(ctx.request, ctx.env);

  if (act === "diagnose") {
    const rawVictim = String(b.victim || "").trim();
    if (hasSecretMaterial(rawVictim)) {
      return json({
        ok: false,
        secretBlocked: true,
        error: "⛔ 检测到疑似私钥或助记词内容，已自动拦截！本页绝不索要私钥，请仅粘贴 0x 开头的 42 位公开钱包地址。",
      }, 400);
    }
    const victim = low(rawVictim);
    if (!isAddr(victim)) {
      return json({ ok: false, error: "请输入合法的 0x 开头 42 位 Anubis 钱包地址" }, 400);
    }
    const rl = await checkAtomicRateLimit(db, "diag", ipHash, 25, 600, false);
    if (!rl.ok) return json({ ok: false, error: rl.error }, rl.status);

    try {
      const diag = await diagnoseAddress(kv, victim, "", []);
      const elig = evalBatchEligibility(diag);
      // 公开 diagnose 不再暴露他人是否提交过待审线索，彻底防止黑客抢坑锁死原主或探测原主是否求助；仅提示已在正式抢回中
      let queueState = "none";
      if (db) {
        try {
          const inCase = await db.prepare("SELECT 1 AS hit FROM rescue_cases WHERE active_victim = ? LIMIT 1").bind(victim).first();
          if (inCase && inCase.hit) queueState = "in_service";
        } catch (e) {}
      }
      return json({
        ok: true,
        diag: sanitizePublicDiag(diag),
        eligibility: {
          eligible: elig.eligible,
          status: elig.status,
          minDai: elig.minDai,
          queueState,
        },
        rules: {
          minDai: MIN_BATCH_RESCUE_DAI,
          splitClientPct: BATCH_SPLIT_CLIENT_PCT,
          splitPlatformPct: BATCH_SPLIT_PLATFORM_PCT,
          gasFirst: true,
        },
      });
    } catch (e) {
      return json({ ok: false, error: "链上节点繁忙，诊断暂未完成，请稍后重试" }, 502);
    }
  }

  if (act === "apply") {
    if (!db) return json({ ok: false, error: "服务暂不可用（存储未就绪），请稍后再试" }, 503);

    for (const [fieldName, rawVal] of [
      ["被盗钱包地址", b.victim],
      ["安全收款地址", b.safeClient],
      ["联系方式", b.contact],
      ["补充说明", b.note],
    ]) {
      if (hasSecretMaterial(rawVal)) {
        return json({
          ok: false,
          secretBlocked: true,
          error: "⛔ 「" + fieldName + "」检测到疑似私钥、助记词或 Keystore，已就地拦截拒绝提交！任何网页向您索要私钥均为诈骗。",
        }, 400);
      }
    }

    const victim = low(b.victim);
    const safeClient = low(b.safeClient);
    const contact = cleanText(b.contact, 64);
    const note = cleanText(b.note, 240);
    const reqIdRaw = typeof b.clientReqId === "string" ? b.clientReqId.trim() : "";
    if (reqIdRaw && !/^[A-Za-z0-9_-]{8,48}$/.test(reqIdRaw)) {
      return json({ ok: false, error: "请求幂等凭证格式无效，请刷新页面后重试" }, 400);
    }
    const clientReqId = reqIdRaw || null;

    if (!isAddr(victim)) return json({ ok: false, error: "被盗钱包地址格式不对（须为 0x 开头 42 位地址）" }, 400);
    if (PROTOCOL_ADDR_SET.has(victim)) return json({ ok: false, error: "该地址为公共协议或池子合约地址，不支持作为个人被盗钱包提交" }, 400);
    if (!isAddr(safeClient)) return json({ ok: false, error: "全新安全收款地址格式不对（须为 0x 开头 42 位地址）" }, 400);
    if (victim === safeClient) return json({ ok: false, error: "安全收款地址不能和被盗钱包地址相同，请填写全新的安全钱包地址" }, 400);
    if (contact.length < 2) return json({ ok: false, error: "请填写有效的 DeBox / 微信 / Telegram 联系方式（至少 2 个字符）" }, 400);

    // 写接口必须通过 D1 原子限流（异常时 fail-closed 返回 503）
    const rl = await checkAtomicRateLimit(db, "apply", ipHash, 5, 3600, true);
    if (!rl.ok) return json({ ok: false, error: rl.error }, rl.status);

    await ensureLeadsSchema(db);

    const checkReplay = async () => {
      if (!clientReqId) return null;
      const prev = await db.prepare(
        "SELECT id, victim, safe_client, contact, note, est_dai, status, created_at FROM rescue_leads_v2 WHERE client_req_id = ? LIMIT 1"
      ).bind(clientReqId).first();
      if (!prev) return null;
      const samePayload =
        low(prev.victim) === victim &&
        low(prev.safe_client) === safeClient &&
        String(prev.contact || "") === contact &&
        String(prev.note || "") === note;
      if (!samePayload) {
        return json({ ok: false, reqConflict: true, error: "该次提交信息已变更，请重新点击提交生成新回执" }, 409);
      }
      return json({
        ok: true,
        dedup: true,
        leadId: prev.id,
        status: prev.status,
        estTotalDai: prev.est_dai !== null && prev.est_dai !== undefined ? Number(prev.est_dai) : null,
        createdAt: Number(prev.created_at) || Date.now(),
      });
    };

    const replayResp = await checkReplay();
    if (replayResp) return replayResp;

    // 正式案件前置校验：查询异常返回 503 绝不吞错
    try {
      const inCase = await db.prepare("SELECT 1 AS hit FROM rescue_cases WHERE active_victim = ? LIMIT 1").bind(victim).first();
      if (inCase && inCase.hit) {
        return json({ ok: false, alreadyInService: true, error: "该被盗地址已在正式抢回服务队列中，无需重复申请，请联系对接管理员查看进度。" }, 409);
      }
    } catch (e) {
      return json({ ok: false, error: "服务状态校验暂不可用，请稍后重试" }, 503);
    }

    // 严格核验动态防盗黑名单：读取失败时返回 503 绝不静默降级放行
    let dynamicBl;
    try {
      dynamicBl = await loadDynamicBlacklist(kv, true);
    } catch (e) {
      return json({ ok: false, error: "防盗名单校验服务暂不可用，请稍后重试" }, 503);
    }

    let diag;
    try {
      diag = await diagnoseAddress(kv, victim, safeClient, [], { dynamicBl, publicMode: true });
    } catch (e) {
      return json({ ok: false, error: "链上资产复核超时，请稍后重试提交" }, 502);
    }

    const elig = evalBatchEligibility(diag);
    if (elig.status === "contract_not_supported") {
      return json({ ok: false, error: "仅支持个人 EOA 或 EIP-7702 委托钱包，不支持提交合约或流动池地址" }, 400);
    }
    if (elig.status === "uncertain_retry") {
      return json({ ok: false, retryable: true, error: "链上节点偶发数据缺失，暂无法确认资产估值，请重新点击诊断并提交" }, 503);
    }
    if (!elig.eligible) {
      return json({
        ok: false,
        belowThreshold: true,
        minDai: elig.minDai,
        estTotalDai: diag.valuation.estTotalDai,
        error: "该地址当前预计可追回净估值未达 " + elig.minDai + " DAI 批量抢回门槛，暂不支持提交排队。",
      }, 400);
    }

    // 安全地址核验放在估值门槛之后，并由 publicMode 屏蔽内部黑名单明文 reason
    const safeCheck = diag.clientCheck || (await validateSafeClient(safeClient, victim, dynamicBl, undefined, { publicMode: true }));
    if (!safeCheck.ok) {
      return json({ ok: false, error: safeCheck.error || "安全收款地址核验未通过，请更换全新的普通钱包地址" }, 400);
    }

    const leadId = genLeadId();
    const now = Date.now();
    const pubDiag = sanitizePublicDiag(diag);
    const estDai = diag.valuation.estTotalDai !== null && diag.valuation.estTotalDai !== undefined
      ? Number(diag.valuation.estTotalDai)
      : null;

    // 跨表原子写入：在 INSERT SELECT 中实时校验 NOT EXISTS rescue_cases(active_victim)，杜绝并发建档期脏写
    try {
      const ins = await db.prepare(
        "INSERT INTO rescue_leads_v2 " +
        "(id, victim, active_victim, safe_client, contact, note, est_dai, valuation_partial, code_kind, diag_json, status, client_req_id, ip_hash, created_at, updated_at, reviewed_at) " +
        "SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, NULL " +
        "WHERE NOT EXISTS (SELECT 1 FROM rescue_cases WHERE active_victim = ?)"
      ).bind(
        leadId,
        victim,
        victim,
        safeClient,
        contact,
        note,
        estDai,
        diag.valuation.partial ? 1 : 0,
        diag.code.kind || "",
        JSON.stringify(pubDiag),
        clientReqId,
        ipHash,
        now,
        now,
        victim
      ).run();
      if (!ins || !ins.meta || ins.meta.changes !== 1) {
        return json({ ok: false, alreadyInService: true, error: "该被盗地址已进入正式抢回服务，无需重复申请。" }, 409);
      }
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/UNIQUE/i.test(msg)) {
        // 并发幂等回查：若是同一笔 clientReqId 重试，恢复原回执单号
        const postReplay = await checkReplay();
        if (postReplay) return postReplay;
        // 若是同 victim + 同 safe_client + 同 contact 重复提交，友好提示已提交过（绝不阻挡不同安全地址的真原主！）
        const dupSelf = await db.prepare(
          "SELECT id, status, est_dai, created_at FROM rescue_leads_v2 WHERE active_victim = ? AND safe_client = ? AND contact = ? LIMIT 1"
        ).bind(victim, safeClient, contact).first();
        if (dupSelf && dupSelf.id) {
          return json({
            ok: true,
            dedup: true,
            leadId: dupSelf.id,
            status: dupSelf.status,
            estTotalDai: dupSelf.est_dai !== null && dupSelf.est_dai !== undefined ? Number(dupSelf.est_dai) : null,
            createdAt: Number(dupSelf.created_at) || now,
          });
        }
        return json({ ok: false, error: "提交并发冲突，请稍后重试" }, 409);
      }
      return json({ ok: false, error: "提交保存失败，请稍后重试" }, 500);
    }

    if (kv) { try { await kv.delete(PUB_STATS_CACHE_KEY); } catch (e) {} }

    return json({
      ok: true,
      leadId,
      status: "pending",
      estTotalDai: estDai,
      valuationPartial: Boolean(diag.valuation.partial),
      createdAt: now,
    });
  }

  return json({ ok: false, error: "不支持的操作类型" }, 400);
}
