// 隔离构建：只测「不执行任何东西」就能判断的规则（真正的容器构建在 preview / 真实候选演练里跑）
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { planBuild, checkLockfile, normalizeMirrors, installCommand, buildCommand, spdxAllowed, checkBundledLicenses, bundledFromSourcemaps, stripSourcemaps } from "../lib/build.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(HERE, "..", "config.json"), "utf8"));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "arcade-build-test-"));
const put = (dir, files) => { for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), typeof t === "string" ? t : JSON.stringify(t)); } return dir; };
const MIT = "MIT License\n\nCopyright (c) 2024 Someone\n\nPermission is hereby granted, free of charge";

test("构建计划：要锁文件；识别 vite；不支持 workspaces / Yarn 2+", () => {
  assert.match(planBuild(put(tmp(), { "package.json": { scripts: { build: "webpack" } } }), cfg).reasons[0], /needs_build_no_lockfile/);
  assert.match(planBuild(put(tmp(), { "package.json": { scripts: {} } }), cfg).reasons[0], /no_static_entry/);
  const v = planBuild(put(tmp(), { "package.json": { scripts: { build: "tsc && vite build" }, devDependencies: { vite: "^5" } }, "package-lock.json": { packages: {} } }), cfg);
  assert.ok(v.ok && v.kind === "vite" && v.pm === "npm" && /^[0-9a-f]{64}$/.test(v.lockHash));
  assert.equal(planBuild(put(tmp(), { "package.json": { scripts: { build: "vite" } }, "package-lock.json": {} }), cfg).kind, "generic", "只有 vite build 才算 vite");
  assert.match(planBuild(put(tmp(), { "package.json": { workspaces: ["a"], scripts: { build: "x" } }, "package-lock.json": {} }), cfg).reasons[0], /workspaces/);
  assert.match(planBuild(put(tmp(), { "package.json": { scripts: { build: "x" } }, "yarn.lock": "__metadata:\n  version: 6\n" }), cfg).reasons[0], /Yarn 2/);
  assert.equal(planBuild(put(tmp(), { "package.json": { scripts: { build: "x" } }, "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" }), cfg).pm, "pnpm");
});

test("锁文件：只许官方 npm 源；git / 本地 / 别的地址拒绝；国内官方镜像改回官方源", () => {
  const ok = { packages: { "": {}, "node_modules/a": { resolved: "https://registry.npmjs.org/a/-/a-1.0.0.tgz" } } };
  assert.deepEqual(checkLockfile(put(tmp(), { "package-lock.json": ok }), { pm: "npm", lock: "package-lock.json" }), []);
  for (const bad of ["git+ssh://git@github.com/x/y.git#abc", "https://evil.example/a.tgz", "file:../x"]) {
    const d = put(tmp(), { "package-lock.json": { packages: { "node_modules/a": { resolved: bad } } } });
    assert.match(checkLockfile(d, { pm: "npm", lock: "package-lock.json" })[0], /lockfile_untrusted_source/, bad);
  }
  assert.match(checkLockfile(put(tmp(), { "package-lock.json": { packages: { "node_modules/a": { link: true } } } }), { pm: "npm", lock: "package-lock.json" })[0], /本地链接/);
  assert.match(checkLockfile(put(tmp(), { "yarn.lock": 'a@^1:\n  version "1"\n  resolved "https://evil.example/a.tgz"\n' }), { pm: "yarn", lock: "yarn.lock" })[0], /untrusted/);
  assert.match(checkLockfile(put(tmp(), { "pnpm-lock.yaml": "packages:\n  x:\n    resolution: {type: git, repo: https://github.com/x/y}\n" }), { pm: "pnpm", lock: "pnpm-lock.yaml" })[0], /untrusted/);
  const m = put(tmp(), { "yarn.lock": 'a@^1:\n  version "1"\n  resolved "https://registry.npmmirror.com/a/-/a-1.tgz"\n' });
  assert.ok(normalizeMirrors(m, { pm: "yarn", lock: "yarn.lock" }));
  assert.deepEqual(checkLockfile(m, { pm: "yarn", lock: "yarn.lock" }), []);
  assert.match(fs.readFileSync(path.join(m, "yarn.lock"), "utf8"), /registry\.yarnpkg\.com/);
});

test("命令：装依赖一律 --ignore-scripts 且指定官方源；vite 强制相对路径输出", () => {
  for (const pm of ["npm", "pnpm", "yarn"]) { const [, a] = installCommand({ pm }); assert.ok(a.includes("--ignore-scripts"), pm); assert.ok(a.join(" ").includes("registry."), pm); }
  assert.match(buildCommand({ kind: "vite" }), /--base \.\/ .*--sourcemap/);
  assert.equal(buildCommand({ kind: "generic" }), "npm run build --silent");
});

test("第三方库许可证：表达式；GPL 拒绝；MIT 缺文件按标准文本补全；Apache 缺文件拒绝", () => {
  const allow = cfg.licenses.allowCode;
  assert.ok(spdxAllowed("MIT", allow) && spdxAllowed("(MIT OR GPL-3.0)", allow) && spdxAllowed("MIT AND ISC", allow));
  assert.ok(!spdxAllowed("GPL-3.0", allow) && !spdxAllowed("MIT AND GPL-3.0", allow) && !spdxAllowed(null, allow) && !spdxAllowed("UNLICENSED", allow));
  const root = tmp(), pk = (n, pj, lic) => put(root, { [`node_modules/${n}/package.json`]: { name: n, version: "1.0.0", ...pj }, ...(lic ? { [`node_modules/${n}/LICENSE`]: lic } : {}) }) && path.join(root, "node_modules", n);
  const good = checkBundledLicenses([pk("a", { license: "MIT" }, MIT), pk("b", { license: "MIT", author: "Bob <b@x>" })], cfg);
  assert.ok(good.ok); assert.ok(good.packages.find((p) => p.name === "b").licenseTextGenerated); assert.match(good.text, /Copyright \(c\) Bob\n/);
  assert.match(checkBundledLicenses([pk("g", { license: "GPL-3.0" }, "GPL")], cfg).reasons[0], /dep_license_not_allowed/);
  assert.match(checkBundledLicenses([pk("ap", { license: "Apache-2.0" })], cfg).reasons[0], /dep_license_text_missing/);
  assert.match(checkBundledLicenses([pk("none", {})], cfg).reasons[0], /dep_license_not_allowed/);
});

test("sourcemap：找出打包进去的库；指向候选目录外面的不算；发布前删掉 map", () => {
  const root = tmp(), out = path.join(root, "__arcade_out__");
  put(root, { "node_modules/lib1/package.json": { name: "lib1", version: "1.0.0", license: "MIT" }, "node_modules/lib1/index.js": "x", "__arcade_out__/index.html": "<html>", "__arcade_out__/assets/a.js": "console.log(1)\n//# sourceMappingURL=a.js.map", "__arcade_out__/assets/a.js.map": { version: 3, sources: ["../../node_modules/lib1/index.js", "../../src/main.ts", "../../../../etc/passwd"] } });
  const dirs = bundledFromSourcemaps(out, root);
  assert.deepEqual(dirs.map((d) => path.basename(d)), ["lib1"]);
  stripSourcemaps(out);
  assert.ok(!fs.existsSync(path.join(out, "assets", "a.js.map")));
  assert.ok(!fs.readFileSync(path.join(out, "assets", "a.js"), "utf8").includes("sourceMappingURL"));
});

test("配置：构建镜像按摘要锁死；默认要锁文件", () => {
  assert.match(cfg.build.image, /@sha256:[0-9a-f]{64}$/);
  assert.equal(cfg.build.requireLockfile, true);
  assert.ok(cfg.build.maxPerRun >= 1 && cfg.build.timeoutSec <= 900);
});

test("锁文件：老的 http:// 官方源改成 https 后通过", () => {
  const d = put(tmp(), { "package-lock.json": { packages: { "node_modules/a": { resolved: "http://registry.npmjs.org/a/-/a-1.tgz" } } } });
  assert.ok(normalizeMirrors(d, { pm: "npm", lock: "package-lock.json" }));
  assert.deepEqual(checkLockfile(d, { pm: "npm", lock: "package-lock.json" }), []);
});
