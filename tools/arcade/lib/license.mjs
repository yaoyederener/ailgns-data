// 授权判定：硬门槛。拿不准一律「不通过」。
// 输入全是第三方文件内容（当数据读，不执行、不听里面的任何指令）。
import fs from "node:fs";
import path from "node:path";
import { cleanText } from "./util.mjs";

const norm = (s) => String(s || "").toLowerCase().replace(/[\s ]+/g, " ");

/** 从许可证全文认出是哪一种。认不出返回 null（=当作没有许可证） */
export function detectLicense(text) {
  const t = norm(text);
  if (!t.trim()) return null;
  if (/gnu affero general public license/.test(t)) return "AGPL-3.0";
  if (/gnu lesser general public license/.test(t)) return "LGPL";
  if (/gnu general public license/.test(t)) return "GPL";
  if (/mozilla public license/.test(t)) return "MPL-2.0";
  if (/creative commons/.test(t) && /(noncommercial|non-commercial)/.test(t)) return "CC-BY-NC";
  if (/creative commons/.test(t) && /sharealike|share alike/.test(t)) return "CC-BY-SA";
  if (/(non-commercial|noncommercial|not for commercial|no commercial use|personal use only|for educational purposes only|all rights reserved\.?\s*$)/.test(t) && !/permission is hereby granted, free of charge/.test(t)) return "NON-FREE";
  if (/this is free and unencumbered software released into the public domain/.test(t)) return "Unlicense";
  if (/cc0 1\.0 universal|creative commons zero|cc0-1\.0/.test(t)) return "CC0-1.0";
  if (/creative commons attribution 4\.0|cc by 4\.0|cc-by-4\.0/.test(t) && !/noncommercial|sharealike/.test(t)) return "CC-BY-4.0";
  if (/creative commons attribution 3\.0|cc by 3\.0|cc-by-3\.0/.test(t) && !/noncommercial|sharealike/.test(t)) return "CC-BY-3.0";
  if (/sil open font license/.test(t)) return "OFL-1.1";
  if (/apache license/.test(t) && /version 2\.0/.test(t)) return "Apache-2.0";
  if (/permission is hereby granted, free of charge, to any person obtaining a copy/.test(t) && /the above copyright notice and this permission notice shall be included/.test(t)) return "MIT";
  if (/permission to use, copy, modify, and\/or distribute this software for any purpose with or without fee/.test(t)) return /provided that the above copyright notice and this permission notice appear in all copies/.test(t) ? "ISC" : "0BSD";
  if (/redistribution and use in source and binary forms, with or without modification, are permitted/.test(t)) return /neither the name of/.test(t) ? "BSD-3-Clause" : "BSD-2-Clause";
  if (/this software is provided 'as-is'|this software is provided "as-is"/.test(t) && /altered source versions must be plainly marked/.test(t)) return "Zlib";
  return null;
}

/** 版权行（作者署名要用）。只取前几行，清洗后当纯文本用 */
export function copyrightLines(text) {
  const out = [];
  for (const l of String(text || "").split(/\r?\n/)) {
    if (/^\s*(copyright|\(c\)|©)\b/i.test(l.trim()) || /^\s*copyright\s*\(c\)/i.test(l.trim())) out.push(cleanText(l, 160));
    if (out.length >= 4) break;
  }
  return out;
}

const THIRD_PARTY = /(freesound|opengameart|kenney|flaticon|font ?awesome|google fonts|pixabay|unsplash|shutterstock|soundsnap|incompetech|purple-planet|zapsplat|mixkit|itch\.io\/[^\s]*assets|assets? (from|by)|sounds? (from|by)|music (from|by)|font[: ]|sprites? (from|by)|textures? (from|by))/i;
const LICENSE_EVIDENCE = /(CC0|CC[- ]?BY[- ]?(4\.0|3\.0)?(?![- ]?(NC|SA))|OFL|SIL Open Font|public domain|\bMIT\b|Apache|BSD|\bISC\b|Unlicense)/i;
const BAD_EVIDENCE = /(NC\b|non-?commercial|share ?alike|\bSA\b|GPL|all rights reserved|editorial)/i;
const IP = /\b(super mario|mario bros?|pok[eé]mon|pac-?man|tetris|flappy ?bird|angry birds|zelda|minecraft|sonic the hedgehog|candy crush|fortnite|among us|call of duty|grand theft auto|street fighter|mortal kombat|disney|nintendo|marvel|harry potter|star wars|lego|roblox|clash of clans|subway surfers|temple run|fruit ninja|geometry dash|wordle)\b/i;
const ASSET_EXT = { font: /\.(woff2?|ttf|otf|eot)$/i, audio: /\.(mp3|ogg|oga|wav|m4a|flac|aac|opus)$/i, image: /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i };

/**
 * @param {object} i
 *   apiSpdx      GitHub 接口说的许可证（可能为空）
 *   licenseText  仓库根目录许可证全文
 *   readme       README 文本
 *   docs         [{rel,text}] 工件和仓库根目录里的其它许可证 / 署名 / 致谢文件
 *   files        [{rel}] 工件里的全部文件
 *   meta         {fullName, description, topics[], title}
 *   override     人工事先核过的例外（可空）
 */
export function checkLicense(i, cfg) {
  const reasons = [], warnings = [];
  const out = { ok: false, reasons, warnings, license: null, attribution: null };

  // 1 仓库许可证：文件说了算，接口只用来交叉核对
  const fileSpdx = detectLicense(i.licenseText);
  if (!i.licenseText) reasons.push("no_license_file：仓库根目录没有许可证文件");
  else if (!fileSpdx) reasons.push("license_unrecognized：认不出许可证类型，当作没有许可证");
  else if (!cfg.licenses.allowCode.includes(fileSpdx)) reasons.push(`license_not_allowed：${fileSpdx} 不在允许名单（要求整站开源 / 非商用 / 不能自动满足）`);
  const api = i.apiSpdx && !["NOASSERTION", "OTHER"].includes(String(i.apiSpdx).toUpperCase()) ? i.apiSpdx : null;
  if (api && fileSpdx && api !== fileSpdx) reasons.push(`license_mismatch：接口说 ${api}，文件内容是 ${fileSpdx}，两边对不上`);
  if (!api && i.apiSpdx !== undefined && fileSpdx) warnings.push("接口没给出许可证，只凭文件内容判断");

  // 2 其它许可证 / 署名 / 致谢文件：任何一个出现 GPL / NC / SA / 非自由，整个候选作废
  const docs = i.docs || [];
  for (const d of docs) {
    const sp = detectLicense(d.text);
    if (sp && !cfg.licenses.allowAssets.includes(sp) && !["MPL-2.0"].includes(sp)) reasons.push(`nested_license_not_allowed：${d.rel} 是 ${sp}`);
    else if (sp === "MPL-2.0") reasons.push(`nested_license_not_allowed：${d.rel} 是 MPL-2.0（文件级 copyleft，自动流程不处理）`);
  }
  // 3 README 里的「仅限个人 / 禁止商用」声明
  const rd = norm(i.readme);
  if (/(not for commercial use|non-?commercial (use )?only|personal use only|no commercial use|do not (use|redistribute)|all rights reserved)/.test(rd) && !fileSpdx) reasons.push("readme_restricts_use：README 声明限制使用");
  else if (/(non-?commercial|no commercial use|not for commercial use)/.test(rd)) reasons.push("readme_restricts_use：README 里出现非商用字样，需要人工确认，自动流程一律跳过");

  // 4 商业游戏 IP / 商标
  const ipHay = [i.meta?.fullName, i.meta?.description, (i.meta?.topics || []).join(" "), i.meta?.title].join(" ");
  const ipHit = IP.exec(ipHay);
  if (ipHit) reasons.push(`trademark_ip：名称或简介出现商业游戏 IP「${cleanText(ipHit[0], 30)}」`);

  // 5 素材：字体 / 音频必须有「自己的」授权证据；图片在没有第三方出处线索时跟随仓库许可证
  const assets = { font: [], audio: [], image: [] };
  for (const f of i.files || []) for (const k of Object.keys(ASSET_EXT)) if (ASSET_EXT[k].test(f.rel)) assets[k].push(f.rel);
  const creditText = docs.map((d) => d.text).concat([i.readme || ""]).join("\n");
  const ov = i.override || {};
  const attributions = [];
  const hasThird = THIRD_PARTY.test(creditText);
  for (const k of ["font", "audio"]) {
    for (const rel of assets[k]) {
      if (ov.assetsApproved) continue;
      const base = path.posix.basename(rel).toLowerCase(), stem = base.replace(/\.[^.]+$/, ""), dir = path.posix.dirname(rel);
      const nearDoc = docs.find((d) => { const dd = path.posix.dirname(d.rel); return dd !== "." && (dir === dd || dir.startsWith(dd + "/")); });
      const mentioned = creditText.split(/\r?\n/).find((l) => l.toLowerCase().includes(base) || (stem.length > 3 && l.toLowerCase().includes(stem)) || (dir !== "." && l.toLowerCase().includes(dir.toLowerCase() + "/")));
      const evidence = nearDoc ? nearDoc.text : mentioned || "";
      const sp = nearDoc ? detectLicense(nearDoc.text) : null;
      if ((sp && cfg.licenses.allowAssets.includes(sp)) || (mentioned && LICENSE_EVIDENCE.test(mentioned) && !BAD_EVIDENCE.test(mentioned))) {
        attributions.push(cleanText(mentioned || `${rel}：${sp}`, 200));
      } else reasons.push(`asset_unverified：${k === "font" ? "字体" : "音频"}文件 ${rel} 没有明确的授权证据（${evidence ? "证据不合格" : "找不到出处或许可"}）`);
    }
  }
  if (assets.image.length && hasThird && !ov.assetsApproved) {
    const line = creditText.split(/\r?\n/).find((l) => THIRD_PARTY.test(l));
    if (!(line && LICENSE_EVIDENCE.test(line) && !BAD_EVIDENCE.test(line))) reasons.push(`asset_unverified：图片素材疑似第三方出处（${cleanText(line, 80)}）但没写明授权`);
    else attributions.push(cleanText(line, 200));
  }
  if (ov.attribution) attributions.push(...ov.attribution.map((x) => cleanText(x, 200)));
  if (!reasons.length && !fileSpdx) reasons.push("license_unknown");

  if (fileSpdx) out.license = { spdx: fileSpdx, file: i.licenseFile || "LICENSE", text: String(i.licenseText).slice(0, 20000), copyright: copyrightLines(i.licenseText) };
  out.attribution = { lines: [...new Set(attributions)].slice(0, 12), assetCounts: Object.fromEntries(Object.entries(assets).map(([k, v]) => [k, v.length])) };
  out.ok = reasons.length === 0;
  return out;
}

/** 读仓库里的许可证 / 署名类文件（根目录 + 工件目录），不执行、只读文本 */
export function collectDocs(repoDir, artifactDir) {
  const re = /^(licen[sc]e|copying|notice|credits?|attribution|authors|assets|third[-_ ]?party|thanks)(\..*)?$/i;
  const docs = [];
  const scan = (dir, prefix, depth) => {
    let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 4 && !/^(node_modules|\.git)$/.test(e.name)) scan(p, prefix + e.name + "/", depth + 1);
      else if (e.isFile() && re.test(e.name) && fs.statSync(p).size < 200000) docs.push({ rel: prefix + e.name, text: fs.readFileSync(p, "utf8") });
    }
  };
  scan(artifactDir, "", 0);
  const seen = new Set(docs.map((d) => d.rel));
  for (const e of fs.readdirSync(repoDir, { withFileTypes: true })) if (e.isFile() && re.test(e.name) && !seen.has(e.name) && fs.statSync(path.join(repoDir, e.name)).size < 200000) docs.push({ rel: "(repo)/" + e.name, text: fs.readFileSync(path.join(repoDir, e.name), "utf8") });
  return docs;
}
