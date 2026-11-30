// Serve the built card table on the same loopback origin as the private room API.
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { pipeline } from "node:stream/promises";

const root = new URL("../../", import.meta.url);
const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".webmanifest": "application/manifest+json",
  ".wav": "audio/wav", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".md": "text/plain; charset=utf-8"
};

function allowedFile(name) {
  if (/^\/(index\.html|favicon\.(png|ico)|manifest\.webmanifest)$/.test(name)) return true;
  if (/^\/dist\/[A-Za-z0-9_-]+\.js$/.test(name)) return true;
  if (/^\/dist\/[A-Za-z0-9_-]+\.css$/.test(name)) return true;
  if (/^\/images\/ddz\/[\w-]+\.(?:webp|jpg|jpeg|png)$/.test(name)) return true;
  if (/^\/icons\/(?:[\w-]+\/)*[\w-]+\.(?:svg|png|webp)$/.test(name)) return true;
  if (/^\/snd\/ddz\/(?:[\w-]+\/)*[\p{L}\p{N}_-]+\.wav$/u.test(name)) return true;
  return name === "/snd/ddz/table-voices/CREDITS.md";
}

async function serveFile(req, res, name) {
  const url = new URL("." + name, root);
  try {
    const file = await stat(url);
    if (!file.isFile()) throw new Error("File not found");
    res.writeHead(200, {
      "Content-Type": types[extname(name)],
      "Content-Length": file.size,
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'self'; connect-src 'self' https://rpc.anubispace.org https://rpc2.anubispace.org https://rpc3.anubispace.org https://browser.anubispace.org https://ailgnsotc.cc; img-src 'self' data:; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    });
    if (req.method === "HEAD") res.end();
    else await pipeline(createReadStream(url), res);
  } catch {
    if (res.headersSent) { res.destroy(); return; }
    res.writeHead(404).end();
  }
}

export function servePreview(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const path = req.url.split("?")[0];
  if (path === "/") {
    res.writeHead(302, { Location: "/index.html#/ddz/room", "Cache-Control": "no-store" }).end();
    return true;
  }
  let name;
  try { name = decodeURIComponent(path); } catch { return false; }
  if (!allowedFile(name)) return false;
  void serveFile(req, res, name);
  return true;
}
