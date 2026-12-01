// 授权硬门槛：代码、素材、字体都要能证明允许在商业网站使用、修改、分发；证明不了一律跳过。
// 第三方 README、LICENSE、CREDITS 都只当「文字资料」读，不执行里面任何指令。
import fs from "node:fs";
import path from "node:path";
import { walk } from "./lib.mjs";

const T = (s) => String(s).replace(/\s+/g, " ").toLowerCase();

// 从许可证正文认出是哪种（只认常见的；认不出就是 null，按「没有明确许可」处理）
export function detectLicenseText(text) {
  const t = T(text).slice(0, 60000);
  if (!t.trim()) return null;
  if (/non-?commercial|noncommercial/.test(t) && /creative commons|cc[- ]by/.test(t)) return "CC-BY-NC";
  if (/no ?derivatives|noderivatives/.test(t) && /creative commons|cc[- ]by/.test(t)) return "CC-BY-ND";
  if (/gnu affero general public license/.test(t)) return "AGPL-3.0";
  if (/gnu lesser general public license/.test(t)) return "LGPL";
  if (/gnu general public license/.test(t)) return "GPL";
  if (/mozilla public license/.test(t)) return "MPL-2.0";
  if (/european union public licen/.test(t)) return "EUPL";
  if (/apache license/.test(t) && /version 2\.0/.test(t)) return "Apache-2.0";
  if (/permission is hereby granted, free of charge, to any person obtaining a copy/.test(t)) return /the software is provided "?as is"?/.test(t) || /without warranty/.test(t) ? "MIT" : "MIT";
  if (/this is free and unencumbered software released into the public domain/.test(t)) return "Unlicense";
  if (/cc0 1\.0 universal|creative commons zero|cc0-1\.0/.test(t)) return "CC0-1.0";
  if (/attribution 4\.0 international|cc[- ]by[- ]4\.0/.test(t)) return "CC-BY-4.0";
  if (/attribution 3\.0|cc[- ]by[- ]3\.0/.test(t)) return "CC-BY-3.0";
  if (/attribution 2\.0|cc[- ]by[- ]2\.0/.test(t)) return "CC-BY-2.0";
  if (/sil open font license/.test(t)) return "OFL-1.1";
  if (/permission to use, copy, modify, and\/or distribute this software for any purpose with or without fee/.test(t)) return /zero-clause|0bsd/.test(t) ? "0BSD" : "ISC";
  if (/this software is provided 'as-is', without any express or implied warranty/.test(t) && /altered source versions must be plainly marked/.test(t)) return "Zlib";
  if (/redistribution and use in source and binary forms/.test(t)) return /neither the name|names of its contributors|endorse or promote/.test(t) ? "BSD-3-Clause" : "BSD-2-Clause";
  return null;
}

export function copyrightLines(text, max = 5) {
  const out = [];
  for (const l of String(text).split(/\r?\n/)) {
    if (/^\s*(copyright\s*(\(c\)|©|:)?\s*(19|20)\d\d|copyright\s*(\(c\)|©)|\(c\)\s*(19|20)\d\d|©)/i.test(l) && !/holders? be liable|notice shall be included/i.test(l)) { out.push(l.trim().slice(0, 200)); if (out.length >= max) break; }
  }
  return out;
}

const fullLine = (t, i) => { const a = t.lastIndexOf("\n", i) + 1, b = t.indexOf("\n", i); return t.slice(a, b < 0 ? t.length : b).replace(/\s+/g, " ").trim(); };
const IMG_AUDIO_FONT = /\.(png|jpe?g|gif|webp|svg|ico|mp3|ogg|wav|m4a|woff2?|ttf|otf)$/i;
const CREDIT_NAME = /(^|\/)(licen[cs]e|copying|credits?|attribution|assets?|notice|thanks|acknowledg\w*|readme)[^/]*$/i;

function readDocs(repoDir) {
  const docs = [];
  for (const f of walk(repoDir)) {
    if (f.symlink || f.size > 300000) continue;
    if (!CREDIT_NAME.test(f.rel) || /node_modules\//.test(f.rel)) continue;
    if (!/\.(md|txt|markdown|rst|html?)$|(^|\/)[^./]+$/i.test(f.rel)) continue;
    try { docs.push({ rel: f.rel, text: fs.readFileSync(f.abs, "utf8") }); } catch (e) { /* 读不了就当没有 */ }
  }
  return docs;
}

// 主函数。meta：来源给的信息（name、description、topics、spdx）；repoDir：锁定 commit 的源码目录；artifactFiles：要发布的文件清单
export function licenseGate({ meta, repoDir, artifactFiles, config, title = "" }) {
  const L = config.license, reasons = [], notes = [];
  const docs = readDocs(repoDir);
  const lic = docs.filter((d) => /(^|\/)(licen[cs]e|copying)[^/]*$/i.test(d.rel) && !/node_modules\//.test(d.rel));
  const rootLic = lic.filter((d) => !d.rel.includes("/")).sort((a, b) => a.rel.length - b.rel.length)[0];

  // 1) 代码授权：根目录 LICENSE 正文认出来的为准；来源接口给的 SPDX 必须一致或认不出时才采信接口
  let code = rootLic ? detectLicenseText(rootLic.text) : null;
  if (!code && meta.spdx && !["NOASSERTION", "OTHER"].includes(meta.spdx) && !rootLic) code = meta.spdx;
  if (rootLic && code && meta.spdx && !["NOASSERTION", "OTHER"].includes(meta.spdx) && meta.spdx !== code && L.allowed_code.includes(meta.spdx) !== L.allowed_code.includes(code)) reasons.push(`许可证对不上：来源说 ${meta.spdx}，LICENSE 正文像 ${code}`);
  if (!code) reasons.push("没有明确的代码许可证（找不到可识别的 LICENSE 正文）");
  else if (!L.allowed_code.includes(code)) reasons.push(`代码许可证 ${code} 不在允许名单（只收允许商用、修改、再分发的宽松许可）`);

  // 2) 禁用措辞：任何授权相关文档里出现仅限非商用、保留所有权利等字样就拒
  const deny = L.deny_text.map((s) => new RegExp(s, "i"));
  for (const d of docs) {
    if (d.rel.includes("node_modules/")) continue;
    const head = d.text.slice(0, 40000);
    for (const re of deny) {
      // BSD / MIT 正文里常有「All rights reserved.」，和宽松许可并不冲突；只在非许可证文档里才算限制性措辞
      if (/all rights reserved/.test(re.source) && /(^|\/)(licen[cs]e|copying)[^/]*$/i.test(d.rel) && L.allowed_code.includes(detectLicenseText(d.text))) continue;
      const m = head.match(re);
      if (m) { // 误判兜底：Creative Commons 链接文字、「no commercial」出现在宽松许可正文里不会命中；这里宁可错杀
        const at = Math.max(0, m.index - 60);
        reasons.push(`${d.rel} 里出现限制性措辞「${m[0]}」：…${head.slice(at, at + 140).replace(/\s+/g, " ")}…`);
        break;
      }
    }
    const dl = /licen[cs]e|copying|credits?|assets?|attribution/i.test(d.rel) ? detectLicenseText(d.text) : null;
    if (dl && /NC|ND|GPL|AGPL|LGPL/.test(dl) && !/^MIT|Apache/.test(dl)) reasons.push(`${d.rel} 的许可证是 ${dl}，不允许`);
  }
  // 3) 冒用商业游戏 IP：名字、简介、标题、话题里出现知名商业游戏名
  const ip = L.ip_denylist.map((s) => new RegExp("(^|[^a-z0-9])(?:" + s + ")($|[^a-z0-9])", "i"));
  const ipText = [meta.name, meta.description, title, (meta.topics || []).join(" ")].join(" \n ");
  for (const re of ip) { const m = ipText.match(re); if (m) { reasons.push(`疑似商业游戏 IP / 商标：「${m[0].replace(/^[^a-z0-9]|[^a-z0-9]$/gi, "")}」`); break; } }
  const readme = docs.find((d) => /^readme/i.test(d.rel));
  if (readme) for (const re of ip) { const m = readme.text.slice(0, 3000).match(re); if (m && /clone|remake|inspired|based on|copy of|fan|仿|复刻|克隆/i.test(readme.text.slice(Math.max(0, m.index - 80), m.index + 120))) { reasons.push(`README 说明它是商业游戏的复刻 / 克隆：「${m[0].trim()}」`); break; } }

  // 4) 素材授权：有图片 / 音频 / 字体就必须有文字证据证明素材也允许商用并再分发；没有素材（纯代码绘制）自动通过
  const assets = artifactFiles.filter((f) => IMG_AUDIO_FONT.test(f));
  const assetInfo = { count: assets.length, status: "none", evidence: [], licenses: [] };
  if (assets.length) {
    const ev = [];
    const kw = "(assets?|sprites?|images?|graphics?|art(work)?|sounds?|sfx|music|audio|fonts?|icons?|textures?|tiles?)";
    const ok = L.allowed_assets;
    const names = { "CC0-1.0": "cc0|creative commons zero", "CC-BY-4.0": "cc[- ]by[- ]4\\.0|attribution 4\\.0", "CC-BY-3.0": "cc[- ]by[- ]3\\.0|attribution 3\\.0", "CC-BY-2.0": "cc[- ]by[- ]2\\.0", "OFL-1.1": "\\bofl\\b|open font licen[cs]e", MIT: "\\bmit\\b", "Apache-2.0": "apache(-| )?2", Unlicense: "unlicense|public domain" };
    for (const d of docs) {
      if (d.rel.includes("node_modules/")) continue;
      const t = d.text;
      for (const [id, pat] of Object.entries(names)) {
        if (!ok.includes(id)) continue;
        const re = new RegExp(`(${kw}[^\\n]{0,160}(${pat}))|((${pat})[^\\n]{0,160}${kw})`, "i");
        const m = t.match(re);
        if (m) ev.push({ doc: d.rel, license: id, line: fullLine(t, m.index).slice(0, 400) });
      }
      const m2 = t.match(/(all|every)\s+(the\s+)?(assets|art|artwork|graphics|images|sounds?|music|files)[^.\n]{0,100}(original|created by|made by|drawn by|licensed under|released under|covered by|generated|procedural)[^\n]{0,120}/i);
      if (m2) ev.push({ doc: d.rel, license: "repo-license", line: fullLine(t, m2.index).slice(0, 400) });
    }
    assetInfo.evidence = ev.slice(0, 8);
    assetInfo.licenses = [...new Set(ev.map((e) => e.license))];
    if (!ev.length) { assetInfo.status = "unverified"; reasons.push(`含 ${assets.length} 个图片 / 音频 / 字体文件，但在 README / LICENSE / CREDITS 里找不到素材授权证明（素材来源不明，一律跳过）`); }
    else { assetInfo.status = "documented"; if (assetInfo.licenses.some((x) => /^CC-BY/.test(x))) notes.push("素材含 CC-BY：必须保留署名，页面已列出原文"); }
  }

  // 署名：版权行 + 作者 + 来源；CC-BY 素材署名摘录
  const attribution = { copyright: rootLic ? copyrightLines(rootLic.text) : [], credits_excerpt: "" };
  if (!attribution.copyright.length && rootLic && !/^(Unlicense|CC0-1\.0)$/.test(code || "")) reasons.push("LICENSE 里没有版权人（Copyright 行），无法署名");
  const cr = docs.filter((d) => /credit|attribution|asset|notice|thanks|acknowledg/i.test(d.rel)).slice(0, 2).map((d) => d.text.trim().slice(0, 1200)).join("\n---\n");
  if (cr) attribution.credits_excerpt = cr.slice(0, 2400);
  else if (assetInfo.evidence.length) attribution.credits_excerpt = [...new Set(assetInfo.evidence.map((e) => `${e.doc}：${e.line}`))].join("\n").slice(0, 1600);

  return { ok: reasons.length === 0, reasons, notes, code_license: code, license_file: rootLic ? rootLic.rel : null, license_text: rootLic ? rootLic.text.slice(0, 20000) : "", assets: assetInfo, attribution };
}
