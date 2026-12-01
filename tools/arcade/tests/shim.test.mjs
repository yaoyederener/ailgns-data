import test from "node:test";
import assert from "node:assert/strict";
import { shimSource } from "../lib/shim.mjs";
test("垫片：能解析；不含网络调用、不含任何标识", () => {
  const s = shimSource("demo"); new Function(s);
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|sendBeacon|cookie|0x[0-9a-f]{40}/i.test(s));
  assert.ok(/postMessage\(\{ailgnsArcade:1,event:"start",slug:SLUG\}/.test(s) && s.includes('var SLUG="demo"'));
});
