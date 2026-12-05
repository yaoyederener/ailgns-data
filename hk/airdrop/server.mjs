#!/usr/bin/env node
// 🎁 局长 OTC 免费空投 · 香港机独立热钱包与秒发审核服务 (Anubis Mainnet 6714)
// 私钥仅存于香港机 DATA_DIR/payout.key (chmod 600)，绝不入库、绝不打印。
// 后台管理接口复用网站现有工单/视频/海报口令 (x-key)，实时向源站 /api/tutorial 核验。
// 2026-12-02 防刷加固（5 层防护）：
//   1. 链上硬门槛：收币钱包必须持有并绑定 .ailgns（或 .lgns）主域名（nameOf + ownerOf 双重核验，且每个域名终身限领 1 次）；
//   2. DeBox 唯一 EVM 标识终身锁死（防止单号改昵称反复薅羊毛）+ 历史实锤黑产号封禁；
//   3. 真实客户端 IP 限流（优先 CF-Connecting-IP，每小时最多 4 次提交、单 IP 每日最多成功领 2 笔）；
//   4. 全站滚动 60 分钟自动发币熔断上限（默认 30 笔/小时，超限自动转人工复核）；
//   5. 钱包 / 域名 / DeBox EVM / 昵称 / 帖子链接 / 截图哈希 6 重终身防重（提交与打款双校验）。
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { ethers } = require("ethers");

const ANUBIS_CHAIN_ID = 6714;
const LGNS_ADDR = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
const LGNS_DECIMALS = 9;
const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)"
];
const DOMAIN_REGISTRIES = [
  { tld: "ailgns", addr: "0xbc408e9d7350967e7247c917a086cb4ece0ed988" },
  { tld: "lgns", addr: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3" }
];
const DOMAIN_ABI = [
  "function nameOf(address) view returns (string)",
  "function ownerOf(uint256) view returns (address)",
  "function balanceOf(address) view returns (uint256)"
];
const RPCS = [
  "https://rpc.anubispace.org",
  "https://rpc2.anubispace.org",
  "https://rpc3.anubispace.org"
];

// 2026-12-02 实锤高频改名薅羊毛 DeBox 主页 EVM 标识永久封禁名单
const BANNED_DEBOX_EVMS = new Set([
  "0x91c8...82d57",
  "0xc8a1...67ea1e",
  "0x4201...2bcb2"
]);

function bjDay(offsetDays = 0) {
  const ms = Date.now() + 8 * 3600 * 1000 + offsetDays * 86400 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

function isAddr(a) {
  return typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);
}

function maskAddr(a) {
  return isAddr(a) ? a.slice(0, 6) + "…" + a.slice(-4) : "";
}

function normDebox(s) {
  return String(s || "").trim().replace(/^@+/, "").replace(/\s+/g, "").toLowerCase();
}

function normDeboxEvm(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/\s+/g, "").replace(/…/g, "...").replace(/\.{2,}/g, "...");
  const m = /(0x[0-9a-f]{2,8})\.\.\.([0-9a-f]{3,8})/.exec(s);
  if (m) return m[1] + "..." + m[2];
  const full = /(0x[0-9a-f]{40})/.exec(s);
  if (full) return full[1].slice(0, 6) + "..." + full[1].slice(-5);
  return "";
}

function normDeboxHandle(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/\s+/g, "");
  const m = /@([a-z0-9_.-]{3,32})/.exec(s);
  return m ? "@" + m[1] : "";
}

function normAvatarDesc(raw) {
  return String(raw || "").replace(/[^\u4e00-\u9fff0-9A-Za-z]/g, "").trim().toLowerCase().slice(0, 32);
}

function normJoinDate(raw) {
  return String(raw || "").replace(/\s+/g, "").trim().toLowerCase().slice(0, 24);
}

function normDomain(d) {
  return String(d || "").trim().toLowerCase();
}

function getClientIp(req) {
  const cf = String(req.headers["cf-connecting-ip"] || "").trim();
  if (cf) return cf;
  const xff = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  if (xff) return xff;
  return String(req.headers["x-real-ip"] || req.socket.remoteAddress || "unknown").trim();
}

function normPostUrl(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 500) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s);
    if (!/^https?:$/i.test(u.protocol)) return "";
    const host = u.hostname.toLowerCase();
    const keep = new URLSearchParams();
    for (const [k, v] of u.searchParams.entries()) {
      if (/^(id|post_?id|moment_?id|feed_?id|uid|code|p|m)$/i.test(k)) keep.set(k.toLowerCase(), v);
    }
    const qs = keep.toString();
    return host + u.pathname.replace(/\/+$/, "") + (qs ? "?" + qs : "");
  } catch (_) {
    return "";
  }
}

export function buildSignMessage(wallet, deboxId, day) {
  return [
    "局长 OTC 免费空投 · 收币钱包确认",
    "收币地址：" + String(wallet || "").toLowerCase(),
    "DeBox 账号：" + String(deboxId || "").trim(),
    "日期：" + String(day || ""),
    "仅用于确认收币钱包归属，不转账、不授权、不花 Gas。"
  ].join("\n");
}

function parseDataUrl(url) {
  const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(String(url || "").trim());
  if (!m) return null;
  const mime = m[1].toLowerCase() === "image/jpg" ? "image/jpeg" : m[1].toLowerCase();
  const buf = Buffer.from(m[2], "base64");
  if (!buf.length || buf.length > 1500 * 1024) return null;
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const sha = crypto.createHash("sha256").update(buf).digest("hex");
  return { mime, ext, buf, sha };
}

function atomicWriteJson(filePath, obj) {
  const tmp = filePath + ".tmp." + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function ensureHotWallet(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const keyFile = path.join(dataDir, "payout.key");
  let pk = "";
  if (fs.existsSync(keyFile)) {
    pk = fs.readFileSync(keyFile, "utf8").trim();
  } else {
    const w = ethers.Wallet.createRandom();
    pk = w.privateKey;
    fs.writeFileSync(keyFile, pk + "\n", { mode: 0o600 });
  }
  const wallet = new ethers.Wallet(pk);
  return { privateKey: pk, address: wallet.address.toLowerCase(), checksumAddress: wallet.address };
}

export function createAirdropServer(opts = {}) {
  const dataDir = opts.dataDir || process.env.AIRDROP_DATA_DIR || "/var/lib/ailgns-airdrop";
  const uploadDir = path.join(dataDir, "uploads");
  const storeFile = path.join(dataDir, "claims.json");
  const authVerifyUrl = opts.authVerifyUrl || process.env.AIRDROP_AUTH_URL || "https://ailgnsotc.com/api/tutorial?list=1";
  const aiReviewUrl = opts.aiReviewUrl || process.env.AIRDROP_AI_URL || "https://ailgnsotc.com/api/airdrop-ai";
  const staticAdminKey = opts.adminKey || process.env.AIRDROP_ADMIN_KEY || "";

  fs.mkdirSync(uploadDir, { recursive: true, mode: 0o700 });
  const hot = ensureHotWallet(dataDir);

  const defaultConfig = {
    enabled: true,
    autoApprove: false,
    requireDomain: true,
    hourlyAutoCap: 30,
    rewardLgns: 5,
    dailyCap: 500,
    minAgeDays: 10,
    minViews: 0,
    minLikes: 0
  };

  let db = { config: { ...defaultConfig }, claims: [] };
  if (fs.existsSync(storeFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(storeFile, "utf8"));
      if (parsed && Array.isArray(parsed.claims)) {
        db = {
          config: Object.assign({}, defaultConfig, parsed.config || {}),
          claims: parsed.claims
        };
      }
    } catch (_) {}
  }
  const saveDb = () => atomicWriteJson(storeFile, db);

  // Per-IP rate limit (max 4 submissions / hour; max 2 paid claims / Beijing day)
  const ipHits = new Map();
  function rateOk(ip) {
    const now = Date.now();
    const list = (ipHits.get(ip) || []).filter(t => now - t < 3600 * 1000);
    if (list.length >= 4) return false;
    list.push(now);
    ipHits.set(ip, list);
    return true;
  }

  function ipPaidTodayCount(ip) {
    if (!ip || ip === "unknown" || ip === "127.0.0.1" || ip === "::1") return 0;
    const today = bjDay();
    return db.claims.filter(c => c.status === "paid" && c.paidDay === today && c.ip === ip).length;
  }

  function rollingHourlyAutoPaidCount() {
    const cutoff = Date.now() - 3600 * 1000;
    return db.claims.filter(c => c.status === "paid" && c.autoPaid && Number(c.paidAt || 0) >= cutoff).length;
  }

  // Verified admin key cache (stores SHA-256 only, never plaintext)
  const validKeyCache = new Map();
  async function verifyAdminKey(rawKey) {
    const k = String(rawKey || "").trim();
    if (!k) return false;
    if (staticAdminKey && k === staticAdminKey) return true;
    const h = crypto.createHash("sha256").update(k).digest("hex");
    const cached = validKeyCache.get(h);
    if (cached && Date.now() < cached) return true;
    if (opts.verifyAdminFn) {
      const ok = await opts.verifyAdminFn(k);
      if (ok) validKeyCache.set(h, Date.now() + 5 * 60 * 1000);
      return ok;
    }
    try {
      const r = await fetch(authVerifyUrl, {
        method: "GET",
        headers: { "x-key": k, "user-agent": "ailgns-airdrop-hk/1.0" },
        signal: AbortSignal.timeout(8000)
      });
      if (!r.ok) return false;
      const j = await r.json().catch(() => null);
      const ok = Boolean(j && j.admin === true);
      if (ok) validKeyCache.set(h, Date.now() + 5 * 60 * 1000);
      return ok;
    } catch (_) {
      return false;
    }
  }

  // Chain provider & caches
  let balCache = { at: 0, lgnsRaw: "0", lgns: 0, gasRaw: "0", gas: 0, err: "" };
  const domainCache = new Map(); // wallet -> { at, res }

  async function withRpc(fn) {
    let lastErr;
    for (const url of RPCS) {
      try {
        const provider = new ethers.JsonRpcProvider(url, ANUBIS_CHAIN_ID, { staticNetwork: true });
        return await fn(provider);
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("Anubis RPC 暂不可用");
  }

  // 核心防刷校验：收币钱包必须「亲自持有」且「已设为主名字」绑定 .ailgns（或 .lgns）未过期域名
  async function verifyBoundOwnedDomain(wallet, { force = false } = {}) {
    const w = String(wallet || "").toLowerCase();
    if (!isAddr(w)) return { ok: false, domain: "", domainNorm: "", ownedButUnset: false, pointedOnly: false, reason: "钱包地址格式不正确" };

    if (!force) {
      const hit = domainCache.get(w);
      if (hit && Date.now() - hit.at < 15000) return hit.res;
    }

    if (opts.verifyDomainFn) {
      const res = await opts.verifyDomainFn(w);
      domainCache.set(w, { at: Date.now(), res });
      return res;
    }

    try {
      const res = await withRpc(async (provider) => {
        let ownedAny = false;
        let pointedOnlyName = "";
        for (const reg of DOMAIN_REGISTRIES) {
          const c = new ethers.Contract(reg.addr, DOMAIN_ABI, provider);
          const [rawName, balRaw] = await Promise.all([
            c.nameOf(w).catch(() => ""),
            c.balanceOf(w).catch(() => 0n)
          ]);
          const label = String(rawName || "").trim();
          if (BigInt(balRaw || 0n) > 0n) ownedAny = true;
          if (label) {
            const tokenId = ethers.keccak256(ethers.toUtf8Bytes(label));
            let owner = "";
            try {
              owner = String(await c.ownerOf(tokenId) || "").toLowerCase();
            } catch (_) {
              owner = "";
            }
            if (owner === w) {
              const full = label.toLowerCase() + "." + reg.tld;
              return {
                ok: true,
                domain: full,
                domainNorm: normDomain(full),
                tld: reg.tld,
                ownedButUnset: false,
                pointedOnly: false,
                reason: ""
              };
            }
            if (!pointedOnlyName) pointedOnlyName = label.toLowerCase() + "." + reg.tld;
          }
        }
        if (pointedOnlyName) {
          return {
            ok: false,
            domain: pointedOnlyName,
            domainNorm: normDomain(pointedOnlyName),
            ownedButUnset: false,
            pointedOnly: true,
            reason: `检测到主域名「${pointedOnlyName}」并非由当前钱包持有（他人指向不算），请使用实际持有并绑定该域名的钱包领取。`
          };
        }
        if (ownedAny) {
          return {
            ok: false,
            domain: "",
            domainNorm: "",
            ownedButUnset: true,
            pointedOnly: false,
            reason: "检测到你钱包已持有域名，但尚未「设为主名字」：请先前往「域名」页点击「设为主名字」绑定后再提交领取。"
          };
        }
        return {
          ok: false,
          domain: "",
          domainNorm: "",
          ownedButUnset: false,
          pointedOnly: false,
          reason: "防刷规则：收币钱包必须持有并绑定 .ailgns（或 .lgns）域名才能领取（每个域名终身限领 1 次）。请先前往「域名」页注册并设为主名字。"
        };
      });
      domainCache.set(w, { at: Date.now(), res });
      return res;
    } catch (e) {
      return {
        ok: false,
        domain: "",
        domainNorm: "",
        ownedButUnset: false,
        pointedOnly: false,
        rpcErr: true,
        reason: "暂时未能读取链上域名持有状态，请稍后再试：" + String(e && e.message || e).slice(0, 80)
      };
    }
  }

  async function readBalances(force = false) {
    if (!force && Date.now() - balCache.at < 12000 && !balCache.err) return balCache;
    if (opts.readBalancesFn) {
      balCache = Object.assign({ at: Date.now(), err: "" }, await opts.readBalancesFn(hot.address));
      return balCache;
    }
    try {
      const res = await withRpc(async (provider) => {
        const token = new ethers.Contract(LGNS_ADDR, ERC20_ABI, provider);
        const [lgnsRaw, gasRaw] = await Promise.all([
          token.balanceOf(hot.address),
          provider.getBalance(hot.address)
        ]);
        return {
          at: Date.now(),
          lgnsRaw: lgnsRaw.toString(),
          lgns: Number(ethers.formatUnits(lgnsRaw, LGNS_DECIMALS)),
          gasRaw: gasRaw.toString(),
          gas: Number(ethers.formatEther(gasRaw)),
          err: ""
        };
      });
      balCache = res;
      return res;
    } catch (e) {
      balCache = Object.assign({}, balCache, { at: Date.now(), err: String(e && e.message || e).slice(0, 120) });
      return balCache;
    }
  }

  // Serialized payout queue: impossible to double-spend or collide nonces
  let payoutChain = Promise.resolve();
  function enqueuePayout(fn) {
    const next = payoutChain.then(fn, fn);
    payoutChain = next.catch(() => {});
    return next;
  }

  async function reviewImagesWithAi(dataUrls) {
    if (opts.aiReviewFn) {
      try {
        return await opts.aiReviewFn(dataUrls);
      } catch (e) {
        return { ok: false, err: String((e && e.message) || e).slice(0, 120) };
      }
    }
    try {
      const ts = Date.now();
      const digest = crypto.createHash("sha256").update(dataUrls.join("|")).digest("hex");
      const signer = new ethers.Wallet(hot.privateKey);
      const sig = await signer.signMessage(`ailgns-airdrop-ai:${ts}:${digest}`);
      const r = await fetch(aiReviewUrl, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "ailgns-airdrop-hk/1.0" },
        body: JSON.stringify({ ts, hash: digest, sig, minAgeDays: db.config.minAgeDays, images: dataUrls }),
        signal: AbortSignal.timeout(38000)
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.ok) {
        return { ok: false, err: (j && j.err) || `AI HTTP ${r.status}` };
      }
      return {
        ok: true,
        pass: !!j.pass,
        inGroup: j.inGroup != null ? !!j.inGroup : !!j.post,
        inviteCount: Number.isFinite(Number(j.inviteCount)) ? Math.max(0, Math.floor(Number(j.inviteCount))) : (j.promo ? 3 : 0),
        post: !!j.post,
        promo: !!j.promo,
        ageOk: j.ageOk !== false,
        joinDate: String(j.joinDate || "").slice(0, 40),
        evmOk: !!j.evmOk,
        deboxEvm: normDeboxEvm(j.deboxEvm),
        deboxHandle: normDeboxHandle(j.deboxHandle),
        profileName: String(j.profileName || "").trim().slice(0, 64),
        avatarDesc: String(j.avatarDesc || "").trim().slice(0, 32),
        avatarCustom: !!j.avatarCustom,
        fake: !!j.fake,
        why: String(j.why || "").slice(0, 200)
      };
    } catch (e) {
      return { ok: false, err: String((e && e.message) || e).slice(0, 120) };
    }
  }

  function executePayoutById(id, { auto = false } = {}) {
    return enqueuePayout(async () => {
      const c = db.claims.find(x => x.id === id);
      if (!c) return { status: 404, body: { error: "未找到这条申请" } };
      if (c.status === "paid") return { status: 400, body: { error: "这条申请已经发过币了，哈希：" + c.txHash } };
      if (c.status !== "pending") return { status: 400, body: { error: "当前状态不可打款：" + c.status } };
      if (todayPaidCount() >= db.config.dailyCap) {
        return { status: 400, body: { error: `已达到今日上限（${db.config.dailyCap} 人/天），如需继续发币请先调高每日上限。` } };
      }
      // 放币前再次强制链上核验域名持有与绑定 + 6 重唯一防重（防提交后立刻把域名转给小号）
      if (db.config.requireDomain !== false) {
        const dom = await verifyBoundOwnedDomain(c.wallet, { force: true });
        if (!dom.ok) {
          return { status: 400, body: { error: dom.reason || "收币钱包未持有并绑定 .ailgns 域名，无法放币。" } };
        }
        c.domain = dom.domain;
        c.domainNorm = dom.domainNorm;
      }
      if (c.deboxEvm && BANNED_DEBOX_EVMS.has(c.deboxEvm)) {
        return { status: 400, body: { error: `风控拦截：该 DeBox 账号（${c.deboxEvm}）已被列入防刷黑名单！` } };
      }
      if (db.claims.some(x => x.id !== c.id && x.status === "paid" && (
        x.wallet === c.wallet ||
        x.deboxNorm === c.deboxNorm ||
        (c.domainNorm && x.domainNorm && x.domainNorm === c.domainNorm) ||
        (c.deboxEvm && x.deboxEvm && x.deboxEvm === c.deboxEvm) ||
        (c.deboxHandle && x.deboxHandle && x.deboxHandle === c.deboxHandle)
      ))) {
        return { status: 400, body: { error: "风控拦截：该钱包、绑定域名或 DeBox 账号已领取过空投！" } };
      }

      c.status = "sending";
      c.lastError = "";
      saveDb();
      try {
        const tx = await sendLgnsOnChain(c.wallet, c.rewardLgns);
        c.status = "paid";
        c.txHash = tx.txHash;
        c.paidAt = Date.now();
        c.paidDay = bjDay();
        if (auto) c.autoPaid = true;
        saveDb();
        return { status: 200, body: { ok: true, claim: c, txHash: tx.txHash } };
      } catch (e) {
        const msg = String(e && e.message || e).slice(0, 200);
        c.status = /哈希：0x[0-9a-f]{64}/i.test(msg) ? "confirming" : "pending";
        c.lastError = msg;
        saveDb();
        return { status: 500, body: { error: msg } };
      }
    });
  }

  async function sendLgnsOnChain(toAddr, lgnsAmount) {
    const rawAmt = BigInt(lgnsAmount) * (10n ** BigInt(LGNS_DECIMALS));
    if (opts.sendPayoutFn) {
      return await opts.sendPayoutFn(toAddr, rawAmt, lgnsAmount);
    }
    const bal = await readBalances(true);
    if (bal.err) throw new Error("链上节点读取失败：" + bal.err);
    if (BigInt(bal.lgnsRaw) < rawAmt) {
      throw new Error(`空投热钱包 LGNS 余额不足（当前 ${bal.lgns.toFixed(2)} LGNS，需要 ${lgnsAmount} LGNS），请先往 ${hot.checksumAddress} 充值！`);
    }
    if (BigInt(bal.gasRaw) < 500_000_000_000_000n) {
      throw new Error(`空投热钱包 Gas（Anubis DAI）不足（当前 ${bal.gas.toFixed(4)} DAI），请转入至少 0.05 DAI！`);
    }
    return await withRpc(async (provider) => {
      const signer = new ethers.Wallet(hot.privateKey, provider);
      const token = new ethers.Contract(LGNS_ADDR, ERC20_ABI, signer);
      const tx = await token.transfer(toAddr, rawAmt);
      const receipt = await tx.wait(1, 45000);
      if (!receipt || receipt.status !== 1) {
        throw new Error("链上转账交易失败，哈希：" + tx.hash);
      }
      return { txHash: tx.hash, blockNumber: receipt.blockNumber };
    });
  }

  function todayPaidCount() {
    const today = bjDay();
    return db.claims.filter(c => c.status === "paid" && c.paidDay === today).length;
  }
  function totalPaidCount() {
    return db.claims.filter(c => c.status === "paid").length;
  }
  function activeClaims() {
    return db.claims.filter(c => c.status !== "rejected");
  }

  function sendJson(res, status, data) {
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*"
    });
    res.end(JSON.stringify(data));
  }

  async function readBody(req, maxBytes = 8 * 1024 * 1024) {
    const chunks = [];
    let total = 0;
    for await (const ch of req) {
      total += ch.length;
      if (total > maxBytes) throw Object.assign(new Error("提交内容过大（单张截图请控制在 1MB 以内）"), { status: 413 });
      chunks.push(ch);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    try {
      return JSON.parse(raw || "{}");
    } catch (_) {
      throw Object.assign(new Error("请求格式错误"), { status: 400 });
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "content-type, x-key"
        });
        res.end();
        return;
      }

      const u = new URL(req.url, "http://127.0.0.1");
      const p = u.pathname.replace(/^\/api\/airdrop/, "") || "/";

      // 1. 公开活动状态 + 查询本人进度与域名持有/绑定状态
      if (req.method === "GET" && p === "/status") {
        const walletParam = (u.searchParams.get("wallet") || "").toLowerCase();
        const [bal, domRes] = await Promise.all([
          readBalances(false),
          isAddr(walletParam) ? verifyBoundOwnedDomain(walletParam, { force: false }) : Promise.resolve(null)
        ]);
        const todayPaid = todayPaidCount();
        const totalPaid = totalPaidCount();
        const pendingCount = db.claims.filter(c => c.status === "pending").length;
        const reward = db.config.rewardLgns;
        const hotSlots = bal.lgns > 0 ? Math.floor(bal.lgns / Math.max(1, reward)) : 0;

        let mine = null;
        if (isAddr(walletParam)) {
          const hit = db.claims.find(c => c.wallet === walletParam);
          if (hit) {
            mine = {
              id: hit.id,
              status: hit.status,
              rewardLgns: hit.rewardLgns,
              deboxId: hit.deboxId,
              invitees: hit.invitees || "",
              domain: hit.domain || "",
              postUrl: hit.postUrl,
              createdAt: hit.createdAt,
              paidAt: hit.paidAt || null,
              txHash: hit.txHash || "",
              rejectReason: hit.rejectReason || ""
            };
          }
        }

        let domainCheck = null;
        if (domRes) {
          const active = activeClaims();
          const alreadyClaimed = Boolean(
            domRes.domainNorm && active.some(c => c.domainNorm === domRes.domainNorm && c.wallet !== walletParam)
          );
          domainCheck = {
            required: db.config.requireDomain !== false,
            ok: Boolean(domRes.ok && !alreadyClaimed),
            domain: domRes.domain || "",
            ownedButUnset: !!domRes.ownedButUnset,
            pointedOnly: !!domRes.pointedOnly,
            alreadyClaimed,
            reason: alreadyClaimed
              ? `该域名「${domRes.domain}」已经领取过空投（每个域名终身限领 1 次，转给其他钱包也无法重复领）。`
              : (domRes.reason || "")
          };
        }

        const recent = db.claims
          .filter(c => c.status === "paid")
          .slice(0, 12)
          .map(c => ({
            wallet: maskAddr(c.wallet),
            walletFull: c.wallet,
            domain: c.domain || "",
            debox: String(c.deboxId || "").trim(),
            rewardLgns: c.rewardLgns,
            paidAt: c.paidAt,
            txHash: c.txHash
          }));

        return sendJson(res, 200, {
          ok: true,
          config: db.config,
          hotWallet: {
            address: hot.checksumAddress,
            lgns: Number((bal.lgns || 0).toFixed(2)),
            slots: hotSlots
          },
          stats: {
            todayPaid,
            dailyCap: db.config.dailyCap,
            todayRemaining: Math.max(0, db.config.dailyCap - todayPaid),
            totalPaid,
            totalLgnsPaid: db.claims.filter(c => c.status === "paid").reduce((s, c) => s + Number(c.rewardLgns || 0), 0),
            pendingCount,
            hotWalletReady: hotSlots > 0 && bal.gas >= 0.0005,
            hotSlots
          },
          domainCheck,
          mine,
          recent
        });
      }

      // 2. 客户自助提交空投申请（持域名+绑定主域名 + 3 位受邀好友昵称 + 个人主页截图，默认人工审核秒发）
      if (req.method === "POST" && p === "/submit") {
        if (!db.config.enabled) return sendJson(res, 400, { error: "活动暂时关闭，请稍后再来。" });
        if (todayPaidCount() >= db.config.dailyCap) {
          return sendJson(res, 400, { error: `今日全站 ${db.config.dailyCap} 个名额已发完，请明天 0 点后再来领取！` });
        }
        const ip = getClientIp(req);
        if (!rateOk(ip)) return sendJson(res, 429, { error: "提交太频繁（每小时最多提交 4 次），请稍后再试。" });
        if (ipPaidTodayCount(ip) >= 2) {
          return sendJson(res, 429, { error: "当前网络今日已达到领取上限，请勿批量重复领取。" });
        }

        const b = await readBody(req);
        const wallet = String(b.wallet || "").trim().toLowerCase();
        const deboxId = String(b.deboxId || "").trim().slice(0, 64);
        const invitees = String(b.invitees || "").trim().slice(0, 200);
        const deboxDays = Number(b.deboxDays || 0);
        const postUrl = String(b.postUrl || "").trim().slice(0, 500);
        const views = Number(b.views || 0);
        const likes = Number(b.likes || 0);
        const day = String(b.day || "").trim();
        const signature = String(b.signature || "").trim();
        const images = Array.isArray(b.images) ? b.images.slice(0, 4) : [];

        if (!isAddr(wallet)) return sendJson(res, 400, { error: "请先连接你的 Anubis 收币钱包（支持 OKX / TP / 小狐狸等，非 DeBox 钱包）。" });
        if (!deboxId || deboxId.length < 2) return sendJson(res, 400, { error: "请填写你的 DeBox 昵称或用户 ID。" });
        if (!invitees || invitees.length < 4) return sendJson(res, 400, { error: "请填写你邀请进 DeBox 二群的 3 位好友群昵称（用逗号或顿号隔开）。" });
        if (db.config.minAgeDays > 0 && (!Number.isFinite(deboxDays) || deboxDays < db.config.minAgeDays)) {
          return sendJson(res, 400, { error: `DeBox 账号需注册满 ${db.config.minAgeDays} 天以上才符合资格（新注册小号不予发放）。` });
        }
        const normUrl = postUrl ? normPostUrl(postUrl) : "";
        if (postUrl && !normUrl) return sendJson(res, 400, { error: "帖子分享链接格式不太对，留空或粘贴完整 https:// 链接即可。" });
        if (db.config.minViews > 0 && (!Number.isFinite(views) || views < db.config.minViews)) {
          return sendJson(res, 400, { error: `帖子观看数需满 ${db.config.minViews} 次以上，达标后再提交即可。` });
        }
        if (db.config.minLikes > 0 && (!Number.isFinite(likes) || likes < db.config.minLikes)) {
          return sendJson(res, 400, { error: `帖子点赞数需满 ${db.config.minLikes} 个以上，达标后再提交即可。` });
        }
        if (day !== bjDay(0) && day !== bjDay(-1)) {
          return sendJson(res, 400, { error: "签名日期已过期，请刷新页面重新签名提交。" });
        }
        if (!signature) return sendJson(res, 400, { error: "请在钱包中完成免费签名，确认收币钱包归属。" });

        let recovered = "";
        try {
          recovered = ethers.verifyMessage(buildSignMessage(wallet, deboxId, day), signature).toLowerCase();
        } catch (_) {
          return sendJson(res, 400, { error: "钱包签名格式无效，请重新签名。" });
        }
        if (recovered !== wallet) {
          return sendJson(res, 400, { error: "签名钱包与收币地址不一致，请用收币钱包亲自签名。" });
        }

        // 防刷核心第 1 关：强制链上核验「持有并绑定主域名」+ 单域名终身限领 1 次（在调 AI 前拦截）
        let boundDomain = "";
        let boundDomainNorm = "";
        if (db.config.requireDomain !== false) {
          const dom = await verifyBoundOwnedDomain(wallet, { force: true });
          if (!dom.ok) {
            return sendJson(res, 400, { error: dom.reason || "收币钱包必须持有并绑定 .ailgns 域名才能领取。" });
          }
          boundDomain = dom.domain;
          boundDomainNorm = dom.domainNorm;
        } else {
          const domOpt = await verifyBoundOwnedDomain(wallet, { force: false }).catch(() => null);
          if (domOpt && domOpt.ok) {
            boundDomain = domOpt.domain;
            boundDomainNorm = domOpt.domainNorm;
          }
        }

        if (!images.length) return sendJson(res, 400, { error: "请上传 1 张 DeBox 个人主页截图（需露出 EVM 标识与加入时间，群内/邀请截图选传，共 1~4 张）。" });
        const parsedImgs = [];
        for (const img of images) {
          const parsed = parseDataUrl(img);
          if (!parsed) return sendJson(res, 400, { error: "截图格式不支持或超过 1.5MB，请用常见 JPG / PNG 截图。" });
          parsedImgs.push(parsed);
        }

        // 防刷查重（终身 1 次：钱包 / 绑定域名 / DeBox 账号 / 帖子链接 / 截图哈希）
        const nd = normDebox(deboxId);
        const active = activeClaims();
        if (active.some(c => c.wallet === wallet)) {
          return sendJson(res, 400, { error: "这个收币钱包已经提交过或已领取过空投（每个钱包终身限领 1 次）。" });
        }
        if (boundDomainNorm && active.some(c => c.domainNorm === boundDomainNorm)) {
          return sendJson(res, 400, { error: `域名「${boundDomain}」已领取过空投（每个域名终身限领 1 次，转让换钱包也不可重复领）。` });
        }
        if (active.some(c => c.deboxNorm === nd)) {
          return sendJson(res, 400, { error: "该 DeBox 账号已提交过或已领取过空投（每个账号终身限领 1 次）。" });
        }
        if (normUrl && active.some(c => c.postNorm === normUrl)) {
          return sendJson(res, 400, { error: "这条帖子链接已被提交过，请勿重复使用同一条帖子。" });
        }
        for (const img of parsedImgs) {
          if (active.some(c => Array.isArray(c.imgHashes) && c.imgHashes.includes(img.sha))) {
            return sendJson(res, 400, { error: "检测到重复上传的截图，请上传你本人的 DeBox 个人主页新截图。" });
          }
          if (db.claims.some(c => c.wallet === wallet && c.status === "rejected" && Array.isArray(c.imgHashes) && c.imgHashes.includes(img.sha))) {
            return sendJson(res, 400, { error: "你上传了与上次退回完全相同的截图，请按要求重新截完整新图后再提交。" });
          }
        }

        const id = "ad_" + Date.now().toString(36) + "_" + crypto.randomBytes(3).toString("hex");
        const savedFiles = [];
        for (let i = 0; i < parsedImgs.length; i++) {
          const fname = `${id}_${i}.${parsedImgs[i].ext}`;
          fs.writeFileSync(path.join(uploadDir, fname), parsedImgs[i].buf, { mode: 0o600 });
          savedFiles.push(fname);
        }

        const prevAiFails = db.claims.filter(c => c.wallet === wallet && c.status === "rejected" && c.aiReview && c.aiReview.pass === false).length;
        const prevManualRejects = db.claims.filter(c => c.wallet === wallet && c.status === "rejected" && (!c.aiReview || c.aiReview.pass !== false || /风控拦截|重复|已领过|黑名单|头像/.test(String(c.rejectReason || "")))).length;

        const claim = {
          id,
          status: "pending",
          wallet,
          domain: boundDomain,
          domainNorm: boundDomainNorm,
          deboxId,
          deboxNorm: nd,
          invitees,
          deboxEvm: "",
          deboxHandle: "",
          profileName: "",
          avatarDesc: "",
          avatarCustom: false,
          deboxDays: Math.round(deboxDays),
          ip,
          postUrl,
          postNorm: normUrl,
          views: Math.round(views),
          likes: Math.round(likes),
          rewardLgns: db.config.rewardLgns,
          images: savedFiles,
          imgHashes: parsedImgs.map(x => x.sha),
          createdAt: Date.now(),
          createdDay: bjDay(),
          paidAt: null,
          paidDay: "",
          txHash: "",
          rejectReason: "",
          autoPaid: false,
          aiReview: null
        };
        db.claims.unshift(claim);
        saveDb();

        // 🤖 AI 自动看图秒发（强制校验 DeBox 唯一 EVM 标识 + 头像/主页地址防重直接拒绝 + 小时熔断保护）
        if (db.config.autoApprove) {
          const ai = await reviewImagesWithAi(images);
          if (ai.ok) {
            const aiEvm = normDeboxEvm(ai.deboxEvm);
            const aiHandle = normDeboxHandle(ai.deboxHandle);
            const aiProfile = String(ai.profileName || "").trim().slice(0, 64);
            const aiProfileNorm = normDebox(aiProfile);
            const aiAvatar = String(ai.avatarDesc || "").trim().slice(0, 32);
            const aiAvatarNorm = normAvatarDesc(aiAvatar);
            const aiAvatarCustom = !!ai.avatarCustom;
            const aiJoinNorm = normJoinDate(ai.joinDate);

            if (aiEvm) claim.deboxEvm = aiEvm;
            if (aiHandle) claim.deboxHandle = aiHandle;
            if (aiProfile) claim.profileName = aiProfile;
            if (aiAvatar) claim.avatarDesc = aiAvatar;
            claim.avatarCustom = aiAvatarCustom;

            // 防刷核心第 2 关（无论 AI pass 与否都先查重，命中重复直接自动拒绝，绝不进待审核队列！）
            const others = activeClaims().filter(x => x.id !== claim.id);
            const dupByEvm = Boolean(aiEvm && (BANNED_DEBOX_EVMS.has(aiEvm) || others.some(x => x.deboxEvm && x.deboxEvm === aiEvm)));
            const dupByHandle = Boolean(aiHandle && others.some(x => x.deboxHandle && x.deboxHandle === aiHandle));
            const dupByProfileAndJoin = Boolean(
              aiProfileNorm && aiProfileNorm.length >= 2 && aiJoinNorm &&
              others.some(x => {
                const xp = normDebox(x.profileName || (x.aiReview && x.aiReview.profileName) || x.deboxId);
                const xj = normJoinDate(x.aiReview && x.aiReview.joinDate);
                return xp && xp === aiProfileNorm && xj && xj === aiJoinNorm;
              })
            );
            const dupByAvatarAndAddr = Boolean(
              aiAvatarCustom && aiAvatarNorm && aiAvatarNorm.length >= 4 &&
              others.some(x => {
                const xa = normAvatarDesc(x.avatarDesc || (x.aiReview && x.aiReview.avatarDesc));
                if (!xa || xa !== aiAvatarNorm) return false;
                const xj = normJoinDate(x.aiReview && x.aiReview.joinDate);
                return (aiJoinNorm && xj && xj === aiJoinNorm) || (ip && ip !== "unknown" && x.ip && x.ip === ip) || (aiEvm && x.deboxEvm && x.deboxEvm === aiEvm);
              })
            );

            if (dupByEvm || dupByHandle || dupByProfileAndJoin || dupByAvatarAndAddr) {
              const dupWhy = dupByEvm
                ? `风控拦截：该 DeBox 账号（${aiEvm}）已领取过空投或存在异常刷单记录（每个 DeBox 账号终身限领 1 次，改昵称无法重复领取）。`
                : dupByHandle
                  ? `风控拦截：该 DeBox ID（${aiHandle}）已领取过空投（每个 DeBox 账号终身限领 1 次）。`
                  : "风控拦截：检测到头像与主页地址/账号信息与已领取记录一致，重复提交已自动拒绝（每人终身限领 1 次）。";
              claim.aiReview = {
                pass: false,
                joinDate: ai.joinDate || "",
                deboxEvm: aiEvm,
                deboxHandle: aiHandle,
                profileName: aiProfile,
                avatarDesc: aiAvatar,
                why: dupWhy,
                at: Date.now()
              };
              claim.status = "rejected";
              claim.rejectReason = dupWhy;
              claim.reviewedAt = Date.now();
              saveDb();
              return sendJson(res, 200, { ok: true, autoPaid: false, aiRejected: true, aiWhy: claim.rejectReason, claim: { id: claim.id, status: claim.status, rejectReason: claim.rejectReason, createdAt: claim.createdAt } });
            }

            if (ai.pass) {
              claim.aiReview = {
                pass: true,
                inGroup: ai.inGroup !== false,
                inviteCount: Number(ai.inviteCount || 3),
                joinDate: ai.joinDate || "",
                deboxEvm: aiEvm,
                deboxHandle: aiHandle,
                profileName: aiProfile,
                avatarDesc: aiAvatar,
                why: ai.why,
                at: Date.now()
              };
              if (!aiEvm) {
                claim.status = "rejected";
                claim.rejectReason = "未清晰识别到 DeBox 个人主页的「EVM 0x...」账号标识，请上传完整的个人主页截图后重试。";
                claim.reviewedAt = Date.now();
                saveDb();
                return sendJson(res, 200, { ok: true, autoPaid: false, aiRejected: true, aiWhy: claim.rejectReason, claim: { id: claim.id, status: claim.status, rejectReason: claim.rejectReason, createdAt: claim.createdAt } });
              }

              // 防刷核心第 3 关：全站每小时自动发币熔断上限（超限自动转人工复核，防止异常爆刷）
              const hourlyCap = Math.max(1, Number(db.config.hourlyAutoCap || 30));
              if (rollingHourlyAutoPaidCount() >= hourlyCap) {
                claim.aiReview.note = `已达每小时自动发币保护上限（${hourlyCap} 笔/小时），已转人工复核`;
                saveDb();
                return sendJson(res, 200, {
                  ok: true,
                  autoPaid: false,
                  aiWhy: "AI 已审核通过，当前领取人数较多，已进入快速人工复核队列。",
                  claim: { id: claim.id, status: claim.status, rewardLgns: claim.rewardLgns, createdAt: claim.createdAt }
                });
              }

              saveDb();
              const pay = await executePayoutById(claim.id, { auto: true });
              if (pay.status === 200) {
                return sendJson(res, 200, {
                  ok: true,
                  autoPaid: true,
                  txHash: pay.body.txHash,
                  aiWhy: ai.why,
                  claim: {
                    id: claim.id,
                    status: claim.status,
                    domain: claim.domain,
                    rewardLgns: claim.rewardLgns,
                    createdAt: claim.createdAt,
                    paidAt: claim.paidAt,
                    txHash: claim.txHash
                  }
                });
              }
              claim.aiReview.note = "AI 已通过，链上暂忙待人工一键补发：" + ((pay.body && pay.body.error) || "");
              saveDb();
              return sendJson(res, 200, {
                ok: true,
                autoPaid: false,
                aiWhy: "AI 审核已通过，链上正在排队发放中（稍后自动到账）",
                claim: {
                  id: claim.id,
                  status: claim.status,
                  rewardLgns: claim.rewardLgns,
                  createdAt: claim.createdAt
                }
              });
            } else {
              claim.aiReview = {
                pass: false,
                inGroup: ai.inGroup,
                inviteCount: Number(ai.inviteCount || 0),
                post: ai.post,
                promo: ai.promo,
                ageOk: ai.ageOk,
                evmOk: ai.evmOk,
                fake: ai.fake,
                deboxEvm: aiEvm,
                deboxHandle: aiHandle,
                profileName: aiProfile,
                avatarDesc: aiAvatar,
                joinDate: ai.joinDate || "",
                why: ai.why,
                at: Date.now()
              };
              // 明显造假或新号直接拒绝；若非造假且非新号，连续 3 次 AI 未通过（prevAiFails >= 2）且未被人工退回过，自动转工单/空投后台人工复核
              const hardFail = ai.fake === true || ai.ageOk === false;
              const canFallbackManual = !hardFail && prevAiFails >= 2 && prevManualRejects === 0;
              if (!canFallbackManual) {
                claim.status = "rejected";
                claim.rejectReason = "AI 核对未通过：" + (ai.why || "请上传清晰包含「邀请 3 人进 Ailgns OTC2群入群记录」及「DeBox 个人主页 EVM 标识和加入时间」的截图（1~4 张）");
                claim.reviewedAt = Date.now();
                saveDb();
                return sendJson(res, 200, {
                  ok: true,
                  autoPaid: false,
                  aiRejected: true,
                  aiWhy: claim.rejectReason,
                  claim: {
                    id: claim.id,
                    status: claim.status,
                    rewardLgns: claim.rewardLgns,
                    rejectReason: claim.rejectReason,
                    createdAt: claim.createdAt
                  }
                });
              }
              claim.aiReview.note = "第 3 次提交 AI 存疑，已自动转人工复核";
              saveDb();
            }
          } else {
            claim.aiReview = { pass: null, err: ai.err || "AI 暂忙", at: Date.now() };
            saveDb();
          }
        }

        return sendJson(res, 200, {
          ok: true,
          autoPaid: false,
          claim: {
            id: claim.id,
            status: claim.status,
            rewardLgns: claim.rewardLgns,
            createdAt: claim.createdAt
          }
        });
      }

      // ===== 以下为管理后台接口（需验证工单口令 x-key） =====
      if (p.startsWith("/admin/")) {
        const adminOk = await verifyAdminKey(req.headers["x-key"]);
        if (!adminOk) return sendJson(res, 403, { error: "口令不对或已失效" });

        if (req.method === "GET" && p === "/admin/list") {
          const bal = await readBalances(true);
          const todayPaid = todayPaidCount();
          const totalPaid = totalPaidCount();
          const pending = db.claims.filter(c => c.status === "pending");
          const others = db.claims.filter(c => c.status !== "pending");
          return sendJson(res, 200, {
            ok: true,
            admin: true,
            hotWallet: {
              address: hot.checksumAddress,
              lgns: bal.lgns,
              gas: bal.gas,
              err: bal.err,
              slots: bal.lgns > 0 ? Math.floor(bal.lgns / Math.max(1, db.config.rewardLgns)) : 0
            },
            config: db.config,
            stats: {
              todayPaid,
              dailyCap: db.config.dailyCap,
              hourlyAutoPaid: rollingHourlyAutoPaidCount(),
              hourlyAutoCap: db.config.hourlyAutoCap || 30,
              pendingCount: pending.length,
              totalPaid,
              totalLgnsPaid: db.claims.filter(c => c.status === "paid").reduce((s, c) => s + Number(c.rewardLgns || 0), 0)
            },
            claims: pending.concat(others).slice(0, 300)
          });
        }

        if (req.method === "GET" && p.startsWith("/admin/img/")) {
          const fname = path.basename(p.slice("/admin/img/".length));
          if (!/^ad_[a-z0-9_]+\.(jpg|png|webp)$/i.test(fname)) return sendJson(res, 404, { error: "图片不存在" });
          const full = path.join(uploadDir, fname);
          if (!fs.existsSync(full)) return sendJson(res, 404, { error: "图片不存在" });
          const ext = path.extname(fname).toLowerCase();
          const ct = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
          res.writeHead(200, { "content-type": ct, "cache-control": "private, max-age=3600" });
          res.end(fs.readFileSync(full));
          return;
        }

        if (req.method === "POST" && p === "/admin/config") {
          const b = await readBody(req, 64 * 1024);
          if (typeof b.enabled === "boolean") db.config.enabled = b.enabled;
          if (typeof b.autoApprove === "boolean") db.config.autoApprove = b.autoApprove;
          if (typeof b.requireDomain === "boolean") db.config.requireDomain = b.requireDomain;
          if (b.hourlyAutoCap !== undefined) {
            const v = Math.round(Number(b.hourlyAutoCap));
            if (v >= 1 && v <= 500) db.config.hourlyAutoCap = v;
          }
          if (b.rewardLgns !== undefined) {
            const v = Math.round(Number(b.rewardLgns));
            if (v >= 1 && v <= 500) db.config.rewardLgns = v;
          }
          if (b.dailyCap !== undefined) {
            const v = Math.round(Number(b.dailyCap));
            if (v >= 1 && v <= 5000) db.config.dailyCap = v;
          }
          if (b.minAgeDays !== undefined) {
            const v = Math.round(Number(b.minAgeDays));
            if (v >= 0 && v <= 365) db.config.minAgeDays = v;
          }
          saveDb();
          return sendJson(res, 200, { ok: true, config: db.config });
        }

        if (req.method === "POST" && p === "/admin/reject") {
          const b = await readBody(req, 64 * 1024);
          const id = String(b.id || "");
          const reason = String(b.reason || "未满足活动要求，请核对截图后重新提交").trim().slice(0, 140);
          const c = db.claims.find(x => x.id === id);
          if (!c) return sendJson(res, 404, { error: "未找到这条申请" });
          if (c.status === "rejected") return sendJson(res, 200, { ok: true, already: true, claim: c });
          if (c.status === "paid") return sendJson(res, 400, { error: "该申请已由其他管理员审核发币（已秒发），列表将自动刷新" });
          if (c.status !== "pending") return sendJson(res, 400, { error: "该申请当前状态不可退回：" + c.status });
          c.status = "rejected";
          c.rejectReason = reason;
          c.reviewedAt = Date.now();
          saveDb();
          return sendJson(res, 200, { ok: true, claim: c });
        }

        if (req.method === "POST" && p === "/admin/approve") {
          const b = await readBody(req, 64 * 1024);
          const id = String(b.id || "");
          const result = await executePayoutById(id, { auto: false });
          return sendJson(res, result.status, result.body);
        }
      }

      sendJson(res, 404, { error: "接口不存在" });
    } catch (e) {
      sendJson(res, e.status || 500, { error: String(e && e.message || "服务异常").slice(0, 200) });
    }
  });

  return { server, hotWallet: hot, db };
}

if (import.meta.url === "file://" + process.argv[1]) {
  const port = Number(process.env.PORT || 18768);
  const host = process.env.HOST || "127.0.0.1";
  const { server, hotWallet } = createAirdropServer();
  server.listen(port, host, () => {
    console.log(`[ailgns-airdrop] listening on http://${host}:${port} | hotWallet=${hotWallet.checksumAddress}`);
  });
}
