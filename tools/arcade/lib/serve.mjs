// 本地静态服务器 + Cloudflare Pages「_headers」解释器。
// 用来在本机复刻「主站 / 游戏域名」两个独立来源，让真实的 _headers（CSP 等）在 Chromium 里真的生效。
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const MIME = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", ico: "image/x-icon", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", m4a: "audio/mp4", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", wasm: "application/wasm", txt: "text/plain; charset=utf-8", xml: "application/xml", webmanifest: "application/manifest+json" };

export function parseHeadersFile(text) {
  const rules = []; let cur = null;
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    if (!/^\s/.test(raw)) { cur = { pattern: raw.trim(), ops: [] }; rules.push(cur); continue; }
    if (!cur) continue;
    const l = raw.trim();
    if (l.startsWith("!")) cur.ops.push({ detach: l.slice(1).trim().toLowerCase() });
    else { const i = l.indexOf(":"); if (i > 0) cur.ops.push({ name: l.slice(0, i).trim().toLowerCase(), value: l.slice(i + 1).trim() }); }
  }
  return rules;
}
const toRe = (p) => new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "(.*)").replace(/:([a-z_]+)/gi, "([^/]+)") + "$");
export function headersFor(rules, pathname) {
  const h = {};
  for (const r of rules) {
    if (!toRe(r.pattern).test(pathname)) continue;
    for (const op of r.ops) {
      if (op.detach) delete h[op.detach];
      else h[op.name] = h[op.name] ? h[op.name] + ", " + op.value : op.value;
    }
  }
  return h;
}

/** roots：按顺序找文件（前面的优先，用来把「预发布的 play/ 页面」盖在主站目录上）。opts.override(req,url)→ {status,body,headers} 可注入故障 */
export function createServer({ roots, headersText, replace = [], override, host }) {
  const val = (x) => (typeof x === "function" ? x() : x);
  const rep = (s) => val(replace).reduce((a, [x, y]) => a.split(x).join(y), s);
  const srv = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, "http://x"); let p = decodeURIComponent(u.pathname);
      const o = override && override(req, u); if (o) { res.writeHead(o.status || 200, o.headers || {}); return res.end(o.body || ""); }
      if (p.includes("\0") || p.split("/").includes("..")) { res.writeHead(400); return res.end("bad"); }
      let file = null;
      for (const root of roots(p)) {
        let f = path.join(root, p);
        if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
          if (!p.endsWith("/")) { res.writeHead(308, { location: p + "/" + u.search }); return res.end(); }
          f = path.join(f, "index.html");
        }
        if (fs.existsSync(f) && fs.statSync(f).isFile()) { file = f; break; }
      }
      const hp = p.endsWith("/") ? p : p; const h = {};
      for (const [k, v] of Object.entries(headersFor(parseHeadersFile(val(headersText) || ""), hp))) h[k] = rep(v);
      if (!file) { res.writeHead(404, { ...h, "content-type": "text/plain" }); return res.end("404"); }
      h["content-type"] = MIME[path.extname(file).slice(1).toLowerCase()] || "application/octet-stream";
      res.writeHead(200, h);
      if (req.method === "HEAD") return res.end();
      fs.createReadStream(file).pipe(res);
    } catch (e) { res.writeHead(500); res.end(String(e.message)); }
  });
  return new Promise((resolve) => srv.listen(0, "127.0.0.1", () => resolve({ port: srv.address().port, close: () => new Promise((r) => srv.close(r)), server: srv })));
}
