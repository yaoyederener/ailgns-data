import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
export function playwright() {
  try { return require("playwright"); } catch (e) { /* 本机装在全局的情况 */ }
  return require("/opt/node-tools/node_modules/playwright");
}
