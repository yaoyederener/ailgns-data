// 本地静态服务器：按 Cloudflare Pages 的 _headers 规则给响应加头，用来在本机还原「主站」和「游戏域名」两个互相独立的源。
// 验收和本地预览都用它，所以浏览器里实际生效的 CSP / sandbox 就是上线后的那一套。
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const MIME = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json; charset=utf-8", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", ico: "image/x-icon", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", m4a: "audio/mp4", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", txt: "text/plain; charset=utf-8", xml: "application/xml; charset=utf-8", webmanifest: "application/manifest+json" };

// 解析 _headers（只支持本站用到的：路径规则 + 缩进的「头: 值」+ 「! 头名」表示先去掉继承来的同名头）
export function parseHeaders(text) {
  const rules = []; let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    if (!/^\s/.test(raw)) { cur = { pat: raw.trim(), h: [] }; rules.push(cur); continue; }
    if (!cur) continue;
    const l = raw.trim();
    if (l.startsWith("!")) cur.h.push({ del: l.slice(1).trim().toLowerCase() });
    else { const i = l.indexOf(":"); cur.h.push({ k: l.slice(0, i).trim().toLowerCase(), v: l.slice(i + 1).trim() }); }
  }
  return rules;
}
const patRe = (p) => new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
export function headersFor(rules, pathname) {
  const out = {};
  for (const r of rules) {
    if (!patRe(r.pat).test(pathname)) continue;
    for (const x of r.h) { if (x.del) delete out[x.del]; else out[x.k] = out[x.k] ? out[x.k] + ", " + x.v : x.v; }
  }
  return out;
}

export function serve(root, { port = 0, host = "127.0.0.1", headersFile = "_headers", log = null, onRequest = null } = {}) {
  const hf = path.join(root, headersFile);
  const loadRules = () => (fs.existsSync(hf) ? parseHeaders(fs.readFileSync(hf, "utf8")) : []); // 每次请求现读：发布器会在服务运行中写入 _headers
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (onRequest) onRequest(req);
    let file = path.join(root, p);
    if (!path.resolve(file).startsWith(path.resolve(root))) { res.writeHead(403); return res.end("forbidden"); }
    try { if (fs.statSync(file).isDirectory()) { if (!p.endsWith("/")) { res.writeHead(301, { location: p + "/" }); return res.end(); } file = path.join(file, "index.html"); } } catch (e) { /* 下面按 404 处理 */ }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }); return res.end("not found"); }
    const ext = file.split(".").pop().toLowerCase();
    res.writeHead(200, { "content-type": MIME[ext] || "application/octet-stream", ...headersFor(loadRules(), p) });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => srv.listen(port, host, () => ok({ srv, port: srv.address().port, origin: `http://${host}:${srv.address().port}`, close: () => new Promise((r) => srv.close(r)) })));
}
