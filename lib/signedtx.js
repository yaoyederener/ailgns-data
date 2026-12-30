// 拆开一笔签好的以太坊交易：谁签的、第几号、发给谁、带什么数据。纯计算，不联网。
// 认得老式 / 1 / 2 / 4 这四种；别的、格式不对的返回 null（调用方当普通交易照常转发）。
import { keccak256 } from "./evmsig.js";
import * as secp from "./vendor/secp256k1.js";

export const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const toB = (h) => Uint8Array.from((h.length % 2 ? "0" + h : h).match(/../g) || [], (x) => parseInt(x, 16));
function cat(a) { let n = 0; for (const x of a) n += x.length; const o = new Uint8Array(n); n = 0; for (const x of a) { o.set(x, n); n += x.length; } return o; }
function rd(b, i) { // RLP 读一项 → [值, 下一个位置]；列表给数组，其余给字节
  const c = b[i], len = (k) => { let n = 0; for (let j = 0; j < k; j++) n = n * 256 + b[i + 1 + j]; return n; };
  if (c === undefined) throw new Error("rlp");
  if (c < 0x80) return [b.slice(i, i + 1), i + 1];
  const list = c >= 0xc0, off = list ? 0xc0 : 0x80, k = c - off > 55 ? c - off - 55 : 0, n = k ? len(k) : c - off, s = i + 1 + k, e = s + n;
  if (!(e <= b.length)) throw new Error("rlp");
  if (!list) return [b.slice(s, e), e];
  const out = []; let p = s;
  while (p < e) { const r = rd(b, p); out.push(r[0]); p = r[1]; }
  if (p !== e) throw new Error("rlp");
  return [out, e];
}
function wr(x) { // RLP 写回去（算签名用的哈希）
  const list = Array.isArray(x), body = list ? cat(x.map(wr)) : x, off = list ? 0xc0 : 0x80;
  if (!list && x.length === 1 && x[0] < 0x80) return x;
  if (body.length < 56) return cat([Uint8Array.of(off + body.length), body]);
  const l = toB(body.length.toString(16)); return cat([Uint8Array.of(off + 55 + l.length), l, body]);
}
const num = (b) => b.length ? BigInt("0x" + toHex(b)) : 0n, q = (b) => "0x" + num(b).toString(16);
const FEE = { 1: 11, 2: 12, 4: 13 }; // 类型 → 一共几项

/// { h 哈希, a 谁签的, n 第几号, to, value, data（不带 0x）, chain, gas, price 出价上限, tip 真正付给打包的单价（这条链基础费是 0，节点看的是它）, o 给钱包看的样子；签名那几项写成 0，免得别人照着拼出原样、提前发出去 }
export function parse(raw) {
  try {
    const b = toB(raw.slice(2)), ty = b[0]; let f, o, un, rec;
    if (ty >= 0xc0) {
      f = rd(b, 0); if (f[1] !== b.length || f[0].length !== 9) return null; f = f[0];
      const v = num(f[6]), cid = v >= 35n ? (v - 35n) >> 1n : 0n;
      rec = Number(v >= 35n ? (v - 35n) & 1n : v - 27n);
      un = wr(f.slice(0, 6).concat(cid ? [toB(cid.toString(16)), new Uint8Array(0), new Uint8Array(0)] : []));
      o = { type: "0x0", nonce: q(f[0]), gasPrice: q(f[1]), gas: q(f[2]), to: f[3], value: f[4], input: f[5], chainId: "0x" + cid.toString(16), v: q(f[6]), r: f[7], s: f[8] };
    } else {
      f = rd(b, 1); if (f[1] !== b.length || !Array.isArray(f[0]) || f[0].length !== FEE[ty]) return null; f = f[0];
      const y = f[f.length - 3], tail = { accessList: [], v: q(y), yParity: q(y), r: f[f.length - 2], s: f[f.length - 1] };
      o = ty === 1 ? { type: "0x1", chainId: q(f[0]), nonce: q(f[1]), gasPrice: q(f[2]), gas: q(f[3]), to: f[4], value: f[5], input: f[6], ...tail }
        : { type: "0x" + ty, chainId: q(f[0]), nonce: q(f[1]), maxPriorityFeePerGas: q(f[2]), maxFeePerGas: q(f[3]), gasPrice: q(f[3]), gas: q(f[4]), to: f[5], value: f[6], input: f[7], ...tail };
      rec = Number(num(y)); un = cat([b.slice(0, 1), wr(f.slice(0, -3))]);
    }
    if (rec !== 0 && rec !== 1) return null;
    const pub = secp.Signature.fromCompact(toHex(o.r).padStart(64, "0") + toHex(o.s).padStart(64, "0")).addRecoveryBit(rec).recoverPublicKey(keccak256(un)).toRawBytes(false);
    const a = "0x" + toHex(keccak256(pub.slice(1)).slice(12)), to = o.to.length === 20 ? "0x" + toHex(o.to) : null, h = "0x" + toHex(keccak256(b)), data = toHex(o.input), value = num(o.value);
    return { h, a, n: Number(BigInt(o.nonce)), to, value, data, chain: Number(BigInt(o.chainId)), gas: BigInt(o.gas), price: BigInt(o.gasPrice), tip: BigInt(o.maxPriorityFeePerGas || o.gasPrice), o: { ...o, hash: h, from: a, to, value: q(o.value), input: "0x" + data, v: "0x0", yParity: "0x0", r: "0x0", s: "0x0", blockHash: null, blockNumber: null, transactionIndex: null } };
  } catch (e) { return null; }
}
