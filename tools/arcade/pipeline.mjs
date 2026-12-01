// 单个候选的完整验收：拉源码 → 找静态产物 → 授权 → 静态扫描 → 浏览器验收。每一步不过就停，并记下原因。
import fs from "node:fs";
import path from "node:path";
import { fetchSource, buildArtifact, staticScan, addNotices, hashArtifact, collectNotices } from "./fetch-build.mjs";
import { licenseGate } from "./license.mjs";
import { verifyArtifact } from "./verify.mjs";
import { slugify, rmrf } from "./lib.mjs";

export async function evaluateCandidate({ cand, work, config, manifest, log, repoDir = null, sha = null }) {
  const out = { id: cand.id, accepted: false, stage: "", reasons: [] };
  const fail = (stage, reasons) => { out.stage = stage; out.reasons = [].concat(reasons); log.warn(`✗ ${cand.id} 在「${stage}」被拦截：${out.reasons.join(" | ").slice(0, 400)}`); return out; };
  const dir = path.join(work, cand.id.replace(/[^a-z0-9]+/gi, "_"));
  rmrf(dir); fs.mkdirSync(dir, { recursive: true });
  try {
    if (!repoDir) { const f = await fetchSource(cand, path.join(dir, "src")); repoDir = f.repoDir; sha = f.sha; out.symlinks_removed = f.symlinks_removed; }
  } catch (e) { return fail("下载源码", e.message); }
  out.sha = sha;
  const art = path.join(dir, "artifact");
  const b = buildArtifact(repoDir, art, config, cand);
  if (!b.ok) return fail("找静态产物", b.reason);
  out.build = { web_root: b.web_root, files: b.files, bytes: b.bytes, title: b.title };
  const files = fs.readdirSync(art, { recursive: true }).map(String);
  const lic = licenseGate({ meta: cand, repoDir, artifactFiles: files, config, title: b.title });
  out.license = { code: lic.code_license, assets: lic.assets, attribution: lic.attribution, file: lic.license_file, notes: lic.notes };
  if (!lic.ok) return fail("授权", lic.reasons);
  const sc = staticScan(art, config);
  out.scan = sc.findings;
  if (!sc.ok) return fail("静态扫描", sc.reasons);
  const noticeFiles = collectNotices(repoDir, art);
  out.notice_files = noticeFiles;
  addNotices(art, { meta: cand, sha, lic, noticeFiles });
  const h = hashArtifact(art);
  out.artifact = { tree_sha256: h.sha256, bytes: h.bytes, files: h.files.length, list: h.files };
  let slug = slugify(cand.name), n = 2; const taken = new Set((manifest.games || []).map((g) => g.slug));
  while (taken.has(slug)) slug = slugify(cand.name) + "-" + n++;
  out.slug = slug;
  const shots = path.join(dir, "shots");
  let rep;
  try { rep = await verifyArtifact({ artifactDir: art, slug, sha, config, outDir: shots }); } catch (e) { return fail("浏览器验收", "验收程序出错：" + e.message.slice(0, 200)); }
  out.verification = rep; out.shots = shots; out.artifact_dir = art; out.license_text = lic.license_text; out.title = b.title;
  if (!rep.passed) return fail("浏览器验收", rep.reasons);
  out.accepted = true; out.stage = "通过";
  log.info(`✓ ${cand.id} 全部验收通过（手机启动 ${rep.mobile.startup_ms} ms，${(h.bytes / 1024).toFixed(0)} KB）`);
  return out;
}
