// burn7702-local.js — 本地浏览器瞬时 EIP-7702 + EIP-712 签名模块（私钥严禁离开本机内存，算完立即清零）
(function () {
  "use strict";
  const SECP = initNobleSecp256k1();
// 2. Pure-JS SHA-256 + HMAC-SHA256 sync (works 100% on file:// air-gapped browsers without crypto.subtle)
const SHA256_K = new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
]);
function sha256(msg) {
  const len = msg.length;
  const bitLen = len * 8;
  const padLen = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(padLen);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(padLen - 4, bitLen >>> 0, false);
  let h0=0x6a09e667,h1=0xbb67ae85,h2=0x3c6ef372,h3=0xa54ff53a,h4=0x510e527f,h5=0x9b05688c,h6=0x1f83d9ab,h7=0x5be0cd19;
  const w = new Uint32Array(64);
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i-15]>>>7)|(w[i-15]<<25)) ^ ((w[i-15]>>>18)|(w[i-15]<<14)) ^ (w[i-15]>>>3);
      const s1 = ((w[i-2]>>>17)|(w[i-2]<<15)) ^ ((w[i-2]>>>19)|(w[i-2]<<13)) ^ (w[i-2]>>>10);
      w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
    }
    let a=h0,b=h1,c=h2,d=h3,e=h4,f=h5,g=h6,h=h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e>>>6)|(e<<26)) ^ ((e>>>11)|(e<<21)) ^ ((e>>>25)|(e<<7));
      const ch = (e & f) ^ ((~e) & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a>>>2)|(a<<30)) ^ ((a>>>13)|(a<<19)) ^ ((a>>>22)|(a<<10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
    }
    h0=(h0+a)>>>0; h1=(h1+b)>>>0; h2=(h2+c)>>>0; h3=(h3+d)>>>0;
    h4=(h4+e)>>>0; h5=(h5+f)>>>0; h6=(h6+g)>>>0; h7=(h7+h)>>>0;
  }
  const out = new Uint8Array(32), od = new DataView(out.buffer);
  [h0,h1,h2,h3,h4,h5,h6,h7].forEach((v,i)=>od.setUint32(i*4, v, false));
  return out;
}
function hmacSha256Sync(key, ...msgs) {
  let k = key.length > 64 ? sha256(key) : key;
  const kp = new Uint8Array(64); kp.set(k);
  const ipad = new Uint8Array(64), opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) { ipad[i] = kp[i] ^ 0x36; opad[i] = kp[i] ^ 0x5c; }
  const inner = SECP.etc.concatBytes(ipad, ...msgs);
  return sha256(SECP.etc.concatBytes(opad, sha256(inner)));
}
SECP.etc.hmacSha256Sync = hmacSha256Sync;

// 3. Keccak-256 (verified identical to ailgns-data/lib/evmsig.js)
const KRC = [1n,0x8082n,0x800000000000808an,0x8000000080008000n,0x808bn,0x80000001n,0x8000000080008081n,0x8000000000008009n,0x8an,0x88n,0x80008009n,0x8000000an,0x8000808bn,0x800000000000008bn,0x8000000000008089n,0x8000000000008003n,0x8000000000008002n,0x8000000000000080n,0x800an,0x800000008000000an,0x8000000080008081n,0x8000000000008080n,0x80000001n,0x8000000080008008n];
const KROT = [0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14];
const M64 = (1n << 64n) - 1n;
const rotl = (x, n) => n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64;
function keccak256(bytes) {
  const rate = 136, s = new Array(25).fill(0n);
  const padded = new Uint8Array(Math.ceil((bytes.length + 1) / rate) * rate);
  padded.set(bytes); padded[bytes.length] ^= 0x01; padded[padded.length - 1] ^= 0x80;
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let w = 0n;
      for (let j = 7; j >= 0; j--) w = (w << 8n) | BigInt(padded[off + i * 8 + j]);
      s[i] ^= w;
    }
    for (let r = 0; r < 24; r++) {
      const c = [0n,0n,0n,0n,0n];
      for (let x = 0; x < 5; x++) c[x] = s[x] ^ s[x+5] ^ s[x+10] ^ s[x+15] ^ s[x+20];
      for (let x = 0; x < 5; x++) { const d = c[(x+4)%5] ^ rotl(c[(x+1)%5], 1); for (let y = 0; y < 25; y += 5) s[x+y] ^= d; }
      const b = new Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) b[y + 5 * ((2*x + 3*y) % 5)] = rotl(s[x + 5*y], KROT[x + 5*y]);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5*y] = b[x + 5*y] ^ (~b[(x+1)%5 + 5*y] & M64 & b[(x+2)%5 + 5*y]);
      s[0] ^= KRC[r];
    }
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) out[i*8 + j] = Number((s[i] >> BigInt(8*j)) & 0xffn);
  return out;
}

// 4. Hex / ABI / Canonical RLP / EIP-7702 (0x05) / EIP-712 helpers
const utf8 = (s) => new TextEncoder().encode(s);
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h) => {
  const s = String(h || "").replace(/^0x/i, "");
  if (s.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(s)) throw new Error("十六进制格式非法");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i*2, i*2+2), 16);
  return out;
};
const u256Bytes = (n) => {
  const v = BigInt(n);
  if (v < 0n || v >= (1n << 256n)) throw new Error("uint256 越界");
  return fromHex(v.toString(16).padStart(64, "0"));
};
const addrWord = (a) => {
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) throw new Error("地址格式非法: " + a);
  return fromHex(a.slice(2).toLowerCase().padStart(64, "0"));
};
const minIntBytes = (n) => {
  const v = BigInt(n);
  if (v < 0n) throw new Error("负数非法");
  if (v === 0n) return new Uint8Array(0);
  let h = v.toString(16);
  if (h.length % 2) h = "0" + h;
  return fromHex(h);
};
function rlpEncodeItem(bytes) {
  if (bytes.length === 1 && bytes[0] < 0x80) return bytes;
  if (bytes.length <= 55) return SECP.etc.concatBytes(new Uint8Array([0x80 + bytes.length]), bytes);
  const lb = minIntBytes(bytes.length);
  return SECP.etc.concatBytes(new Uint8Array([0xb7 + lb.length]), lb, bytes);
}
function rlpEncodeList(items) {
  const enc = items.map(rlpEncodeItem);
  const payload = SECP.etc.concatBytes(...enc);
  if (payload.length <= 55) return SECP.etc.concatBytes(new Uint8Array([0xc0 + payload.length]), payload);
  const lb = minIntBytes(payload.length);
  return SECP.etc.concatBytes(new Uint8Array([0xf7 + lb.length]), lb, payload);
}

const CHAIN_ID = 6714n;
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
// 主网正式 V2.2 合约（区块 22801256 部署验证 · Opus 5.6 终审签章）固化白名单常量；严禁 URL hash 注入任意 Pool/Delegate 防钓鱼！
const PINNED_POOL = "0x3c199589131Fc69c34BC0b753c5267103E068Ad1";
const PINNED_DELEGATE = "0xBbB2eA5530816aa62DdA821134735eb3f016eAbB";
const MAX_BILLED_GAS = 142000n;
const EIP712_DOMAIN_TYPEHASH = keccak256(utf8("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"));
const DOMAIN_NAME_HASH = keccak256(utf8("AiLGNS BurnOnly7702 V2"));
const DOMAIN_VERSION_HASH = keccak256(utf8("2"));
const BURN_INTENT_TYPEHASH = keccak256(utf8("Burn500Intent(address user,address pool,address delegate,uint256 targetDay,uint256 deadline,uint256 maxGasPriceWei,uint256 maxTotalCostWei,uint256 maxFeeBps,uint256 intentNonce)"));

function privToAddr(privBytes) {
  const pub = SECP.getPublicKey(privBytes, false);
  return "0x" + toHex(keccak256(pub.slice(1)).slice(12));
}
function signHashLowS(digest, privBytes) {
  const sig = SECP.sign(digest, privBytes, { lowS: true });
  const rHex = "0x" + sig.r.toString(16).padStart(64, "0");
  const sHex = "0x" + sig.s.toString(16).padStart(64, "0");
  const yParity = sig.recovery;
  // Self-verify recovery!
  const recPub = sig.recoverPublicKey(digest).toRawBytes(false);
  const recAddr = "0x" + toHex(keccak256(recPub.slice(1)).slice(12));
  return { yParity, v: 27 + yParity, r: rHex, s: sHex, recovered: recAddr };
}
function sign7702Auth(privBytes, targetAddr, nonce) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(targetAddr)) throw new Error("授权地址非法");
  const payload = rlpEncodeList([minIntBytes(CHAIN_ID), fromHex(targetAddr.slice(2)), minIntBytes(nonce)]);
  const digest = keccak256(SECP.etc.concatBytes(new Uint8Array([0x05]), payload));
  const sig = signHashLowS(digest, privBytes);
  return {
    chainId: Number(CHAIN_ID),
    address: targetAddr.toLowerCase(),
    nonce: Number(nonce),
    yParity: sig.yParity,
    r: sig.r,
    s: sig.s,
    _recovered: sig.recovered
  };
}
function signBurnIntent(privBytes, p) {
  const domSep = keccak256(SECP.etc.concatBytes(
    EIP712_DOMAIN_TYPEHASH, DOMAIN_NAME_HASH, DOMAIN_VERSION_HASH, u256Bytes(CHAIN_ID), addrWord(p.pool)
  ));
  const structHash = keccak256(SECP.etc.concatBytes(
    BURN_INTENT_TYPEHASH,
    addrWord(p.user), addrWord(p.pool), addrWord(p.delegate),
    u256Bytes(p.targetDay), u256Bytes(p.deadline),
    u256Bytes(p.maxGasPriceWei), u256Bytes(p.maxTotalCostWei), u256Bytes(p.maxFeeBps), u256Bytes(p.intentNonce)
  ));
  const digest = keccak256(SECP.etc.concatBytes(new Uint8Array([0x19, 0x01]), domSep, structHash));
  const sig = signHashLowS(digest, privBytes);
  return {
    user: p.user.toLowerCase(),
    targetDay: Number(p.targetDay),
    deadline: Number(p.deadline),
    maxGasPriceWei: p.maxGasPriceWei.toString(),
    maxTotalCostWei: p.maxTotalCostWei.toString(),
    maxFeeBps: p.maxFeeBps.toString(),
    intentNonce: p.intentNonce.toString(),
    v: sig.v,
    r: sig.r,
    s: sig.s,
    _recovered: sig.recovered
  };
}


  function parseFixedDecimal(str, decimals, label) {
    const s = String(str == null ? "" : str).trim();
    const re = new RegExp("^[0-9]+(?:\\.[0-9]{1," + decimals + "})?$");
    if (!re.test(s)) throw new Error(label + " 格式非法");
    const parts = s.split(".");
    const whole = BigInt(parts[0]);
    const frac = (parts[1] || "").padEnd(decimals, "0");
    return whole * (10n ** BigInt(decimals)) + BigInt(frac || "0");
  }
  function genIntentNonce(targetDay, nonce) {
    const rnd = new Uint32Array(2);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(rnd);
      return (BigInt(targetDay) << 64n) | (BigInt(rnd[0]) << 32n) | BigInt(rnd[1]);
    }
    return BigInt(targetDay) * 1000000000000n + BigInt(nonce) * 1000000n + BigInt(Date.now() % 1000000);
  }
  function cleanPkHex(raw) {
    return String(raw || "").replace(/\s+/g, "").replace(/^0x/i, "");
  }
  function deriveAddr(rawPk) {
    let privBytes = null;
    try {
      const pkHex = cleanPkHex(rawPk);
      if (!/^[0-9a-fA-F]{64}$/.test(pkHex)) {
        throw new Error("私钥格式不对：请粘贴 64 位字母数字私钥（不要粘贴助记词，也不要带汉字）");
      }
      privBytes = fromHex(pkHex);
      return privToAddr(privBytes).toLowerCase();
    } finally {
      if (privBytes) privBytes.fill(0);
      privBytes = null;
    }
  }
  function signTicketLocal(rawPk, opts) {
    let privBytes = null;
    try {
      const o = opts || {};
      const pool = PINNED_POOL;
      const delegate = PINNED_DELEGATE;
      const targetDay = BigInt(o.targetDay);
      const deadline = BigInt(o.deadline);
      const nonce = BigInt(o.nonce);
      if (targetDay < 1n || targetDay > 1000000n) throw new Error("场次编号异常，请刷新页面重试");
      if (deadline < 1700000000n || deadline > 4102444800n) throw new Error("发车时间异常，请刷新页面重试");
      if (nonce < 0n || nonce > 9007199254740990n) throw new Error("钱包序号异常，请刷新页面重试");
      const maxGwei = parseFixedDecimal(String(o.maxGweiWan), 2, "Gas档位") * 100n;
      const maxCostCents = parseFixedDecimal(String(o.maxCostDai), 2, "封顶金额");
      const maxFeeBps = BigInt(o.maxFeeBps == null ? 1000 : o.maxFeeBps);
      if (maxGwei < 200000n || maxGwei > 1280000n) throw new Error("Gas 档位超出安全范围");
      if (maxCostCents < 5000n || maxCostCents > 20000n) throw new Error("单号最高封顶须在 50~200 DAI 之间");
      if (maxFeeBps < 0n || maxFeeBps > 2000n) throw new Error("服务费比例超出安全范围");

      const pkHex = cleanPkHex(rawPk);
      if (!/^[0-9a-fA-F]{64}$/.test(pkHex)) {
        throw new Error("私钥格式不对：请粘贴 64 位字母数字私钥（不要粘贴助记词，也不要带汉字）");
      }
      privBytes = fromHex(pkHex);
      const user = privToAddr(privBytes).toLowerCase();
      if (o.expectedAddr && user !== String(o.expectedAddr).toLowerCase()) {
        const s1 = user.slice(0, 6) + "…" + user.slice(-4);
        const s2 = String(o.expectedAddr).slice(0, 6) + "…" + String(o.expectedAddr).slice(-4);
        throw new Error("私钥贴错钱包了！该私钥属于 " + s1 + "，但当前连接的是 " + s2 + "，请核对后重新粘贴");
      }
      const intentNonce = genIntentNonce(targetDay, nonce);
      const authBind = sign7702Auth(privBytes, delegate, nonce);
      const authRevoke = sign7702Auth(privBytes, ZERO_ADDR, nonce + 1n);
      const intent = signBurnIntent(privBytes, {
        user,
        pool,
        delegate,
        targetDay,
        deadline,
        maxGasPriceWei: maxGwei * 1000000000n,
        maxTotalCostWei: maxCostCents * 10000000000000000n,
        maxFeeBps,
        intentNonce
      });
      if (authBind._recovered !== user || authRevoke._recovered !== user || intent._recovered !== user) {
        throw new Error("本地自验签名不一致，已安全中止");
      }
      delete authBind._recovered;
      delete authRevoke._recovered;
      delete intent._recovered;
      return {
        v: 2,
        chainId: 6714,
        user,
        pool: pool.toLowerCase(),
        delegate: delegate.toLowerCase(),
        authBind,
        authRevoke,
        intent
      };
    } finally {
      if (privBytes) privBytes.fill(0);
      privBytes = null;
    }
  }
  window.AIL_BURN7702_LOCAL = {
    PINNED_POOL: PINNED_POOL.toLowerCase(),
    PINNED_DELEGATE: PINNED_DELEGATE.toLowerCase(),
    deriveAddr: deriveAddr,
    signTicketLocal: signTicketLocal
  };
// Vendored verbatim @noble/secp256k1 v2.1.0 (MIT)
function initNobleSecp256k1() {
const B256 = 2n ** 256n;
const P = B256 - 0x1000003d1n;
const N = B256 - 0x14551231950b75fc4402da1732fc9bebfn;
const Gx = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n;
const Gy = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n;
const CURVE = { p: P, n: N, a: 0n, b: 7n, Gx, Gy };
const fLen = 32;
const crv = (x) => mod(mod(x * x) * x + CURVE.b);
const err = (m = '') => { throw new Error(m); };
const big = (n) => typeof n === 'bigint';
const str = (s) => typeof s === 'string';
const fe = (n) => big(n) && 0n < n && n < P;
const ge = (n) => big(n) && 0n < n && n < N;
const isu8 = (a) => (a instanceof Uint8Array ||
(a != null && typeof a === 'object' && a.constructor.name === 'Uint8Array'));
const au8 = (a, l) =>
!isu8(a) || (typeof l === 'number' && l > 0 && a.length !== l) ?
err('Uint8Array expected') : a;
const u8n = (data) => new Uint8Array(data);
const toU8 = (a, len) => au8(str(a) ? h2b(a) : u8n(au8(a)), len);
const mod = (a, b = P) => { let r = a % b; return r >= 0n ? r : b + r; };
const isPoint = (p) => (p instanceof Point ? p : err('Point expected'));
class Point {
constructor(px, py, pz) {
this.px = px;
this.py = py;
this.pz = pz;
}
static fromAffine(p) {
return ((p.x === 0n) && (p.y === 0n)) ? Point.ZERO : new Point(p.x, p.y, 1n);
}
static fromHex(hex) {
hex = toU8(hex);
let p = undefined;
const head = hex[0], tail = hex.subarray(1);
const x = slcNum(tail, 0, fLen), len = hex.length;
if (len === 33 && [0x02, 0x03].includes(head)) {
if (!fe(x))
err('Point hex invalid: x not FE');
let y = sqrt(crv(x));
const isYOdd = (y & 1n) === 1n;
const headOdd = (head & 1) === 1;
if (headOdd !== isYOdd)
y = mod(-y);
p = new Point(x, y, 1n);
}
if (len === 65 && head === 0x04)
p = new Point(x, slcNum(tail, fLen, 2 * fLen), 1n);
return p ? p.ok() : err('Point is not on curve');
}
static fromPrivateKey(k) { return G.mul(toPriv(k)); }
get x() { return this.aff().x; }
get y() { return this.aff().y; }
equals(other) {
const { px: X1, py: Y1, pz: Z1 } = this;
const { px: X2, py: Y2, pz: Z2 } = isPoint(other);
const X1Z2 = mod(X1 * Z2), X2Z1 = mod(X2 * Z1);
const Y1Z2 = mod(Y1 * Z2), Y2Z1 = mod(Y2 * Z1);
return X1Z2 === X2Z1 && Y1Z2 === Y2Z1;
}
negate() { return new Point(this.px, mod(-this.py), this.pz); }
double() { return this.add(this); }
add(other) {
const { px: X1, py: Y1, pz: Z1 } = this;
const { px: X2, py: Y2, pz: Z2 } = isPoint(other);
const { a, b } = CURVE;
let X3 = 0n, Y3 = 0n, Z3 = 0n;
const b3 = mod(b * 3n);
let t0 = mod(X1 * X2), t1 = mod(Y1 * Y2), t2 = mod(Z1 * Z2), t3 = mod(X1 + Y1);
let t4 = mod(X2 + Y2);
t3 = mod(t3 * t4);
t4 = mod(t0 + t1);
t3 = mod(t3 - t4);
t4 = mod(X1 + Z1);
let t5 = mod(X2 + Z2);
t4 = mod(t4 * t5);
t5 = mod(t0 + t2);
t4 = mod(t4 - t5);
t5 = mod(Y1 + Z1);
X3 = mod(Y2 + Z2);
t5 = mod(t5 * X3);
X3 = mod(t1 + t2);
t5 = mod(t5 - X3);
Z3 = mod(a * t4);
X3 = mod(b3 * t2);
Z3 = mod(X3 + Z3);
X3 = mod(t1 - Z3);
Z3 = mod(t1 + Z3);
Y3 = mod(X3 * Z3);
t1 = mod(t0 + t0);
t1 = mod(t1 + t0);
t2 = mod(a * t2);
t4 = mod(b3 * t4);
t1 = mod(t1 + t2);
t2 = mod(t0 - t2);
t2 = mod(a * t2);
t4 = mod(t4 + t2);
t0 = mod(t1 * t4);
Y3 = mod(Y3 + t0);
t0 = mod(t5 * t4);
X3 = mod(t3 * X3);
X3 = mod(X3 - t0);
t0 = mod(t3 * t1);
Z3 = mod(t5 * Z3);
Z3 = mod(Z3 + t0);
return new Point(X3, Y3, Z3);
}
mul(n, safe = true) {
if (!safe && n === 0n)
return I;
if (!ge(n))
err('invalid scalar');
if (this.equals(G))
return wNAF(n).p;
let p = I, f = G;
for (let d = this; n > 0n; d = d.double(), n >>= 1n) {
if (n & 1n)
p = p.add(d);
else if (safe)
f = f.add(d);
}
return p;
}
mulAddQUns(R, u1, u2) {
return this.mul(u1, false).add(R.mul(u2, false)).ok();
}
toAffine() {
const { px: x, py: y, pz: z } = this;
if (this.equals(I))
return { x: 0n, y: 0n };
if (z === 1n)
return { x, y };
const iz = inv(z);
if (mod(z * iz) !== 1n)
err('invalid inverse');
return { x: mod(x * iz), y: mod(y * iz) };
}
assertValidity() {
const { x, y } = this.aff();
if (!fe(x) || !fe(y))
err('Point invalid: x or y');
return mod(y * y) === crv(x) ?
this : err('Point invalid: not on curve');
}
multiply(n) { return this.mul(n); }
aff() { return this.toAffine(); }
ok() { return this.assertValidity(); }
toHex(isCompressed = true) {
const { x, y } = this.aff();
const head = isCompressed ? ((y & 1n) === 0n ? '02' : '03') : '04';
return head + n2h(x) + (isCompressed ? '' : n2h(y));
}
toRawBytes(isCompressed = true) {
return h2b(this.toHex(isCompressed));
}
}
Point.BASE = new Point(Gx, Gy, 1n);
Point.ZERO = new Point(0n, 1n, 0n);
const { BASE: G, ZERO: I } = Point;
const padh = (n, pad) => n.toString(16).padStart(pad, '0');
const b2h = (b) => Array.from(b).map(e => padh(e, 2)).join('');
const h2b = (hex) => {
const l = hex.length;
if (!str(hex) || l % 2)
err('hex invalid 1');
const arr = u8n(l / 2);
for (let i = 0; i < arr.length; i++) {
const j = i * 2;
const h = hex.slice(j, j + 2);
const b = Number.parseInt(h, 16);
if (Number.isNaN(b) || b < 0)
err('hex invalid 2');
arr[i] = b;
}
return arr;
};
const b2n = (b) => BigInt('0x' + (b2h(b) || '0'));
const slcNum = (b, from, to) => b2n(b.slice(from, to));
const n2b = (num) => {
return big(num) && num >= 0n && num < B256 ? h2b(padh(num, 2 * fLen)) : err('bigint expected');
};
const n2h = (num) => b2h(n2b(num));
const concatB = (...arrs) => {
const r = u8n(arrs.reduce((sum, a) => sum + au8(a).length, 0));
let pad = 0;
arrs.forEach(a => { r.set(a, pad); pad += a.length; });
return r;
};
const inv = (num, md = P) => {
if (num === 0n || md <= 0n)
err('no inverse n=' + num + ' mod=' + md);
let a = mod(num, md), b = md, x = 0n, y = 1n, u = 1n, v = 0n;
while (a !== 0n) {
const q = b / a, r = b % a;
const m = x - u * q, n = y - v * q;
b = a, a = r, x = u, y = v, u = m, v = n;
}
return b === 1n ? mod(x, md) : err('no inverse');
};
const sqrt = (n) => {
let r = 1n;
for (let num = n, e = (P + 1n) / 4n; e > 0n; e >>= 1n) {
if (e & 1n)
r = (r * num) % P;
num = (num * num) % P;
}
return mod(r * r) === n ? r : err('sqrt invalid');
};
const toPriv = (p) => {
if (!big(p))
p = b2n(toU8(p, fLen));
return ge(p) ? p : err('private key out of range');
};
const moreThanHalfN = (n) => n > (N >> 1n);
const getPublicKey = (privKey, isCompressed = true) => {
return Point.fromPrivateKey(privKey).toRawBytes(isCompressed);
};
class Signature {
constructor(r, s, recovery) {
this.r = r;
this.s = s;
this.recovery = recovery;
this.assertValidity();
}
static fromCompact(hex) {
hex = toU8(hex, 64);
return new Signature(slcNum(hex, 0, fLen), slcNum(hex, fLen, 2 * fLen));
}
assertValidity() { return ge(this.r) && ge(this.s) ? this : err(); }
addRecoveryBit(rec) {
return new Signature(this.r, this.s, rec);
}
hasHighS() { return moreThanHalfN(this.s); }
normalizeS() {
return this.hasHighS() ? new Signature(this.r, mod(this.s, N), this.recovery) : this;
}
recoverPublicKey(msgh) {
const { r, s, recovery: rec } = this;
if (![0, 1, 2, 3].includes(rec))
err('recovery id invalid');
const h = bits2int_modN(toU8(msgh, fLen));
const radj = rec === 2 || rec === 3 ? r + N : r;
if (radj >= P)
err('q.x invalid');
const head = (rec & 1) === 0 ? '02' : '03';
const R = Point.fromHex(head + n2h(radj));
const ir = inv(radj, N);
const u1 = mod(-h * ir, N);
const u2 = mod(s * ir, N);
return G.mulAddQUns(R, u1, u2);
}
toCompactRawBytes() { return h2b(this.toCompactHex()); }
toCompactHex() { return n2h(this.r) + n2h(this.s); }
}
const bits2int = (bytes) => {
const delta = bytes.length * 8 - 256;
const num = b2n(bytes);
return delta > 0 ? num >> BigInt(delta) : num;
};
const bits2int_modN = (bytes) => {
return mod(bits2int(bytes), N);
};
const i2o = (num) => n2b(num);
const cr = () =>
typeof globalThis === 'object' && 'crypto' in globalThis ? globalThis.crypto : undefined;
let _hmacSync;
const optS = { lowS: true };
const optV = { lowS: true };
const prepSig = (msgh, priv, opts = optS) => {
if (['der', 'recovered', 'canonical'].some(k => k in opts))
err('sign() legacy options not supported');
let { lowS } = opts;
if (lowS == null)
lowS = true;
const h1i = bits2int_modN(toU8(msgh));
const h1o = i2o(h1i);
const d = toPriv(priv);
const seed = [i2o(d), h1o];
let ent = opts.extraEntropy;
if (ent) {
if (ent === true)
ent = etc.randomBytes(fLen);
const e = toU8(ent);
if (e.length !== fLen)
err();
seed.push(e);
}
const m = h1i;
const k2sig = (kBytes) => {
const k = bits2int(kBytes);
if (!ge(k))
return;
const ik = inv(k, N);
const q = G.mul(k).aff();
const r = mod(q.x, N);
if (r === 0n)
return;
const s = mod(ik * mod(m + mod(d * r, N), N), N);
if (s === 0n)
return;
let normS = s;
let rec = (q.x === r ? 0 : 2) | Number(q.y & 1n);
if (lowS && moreThanHalfN(s)) {
normS = mod(-s, N);
rec ^= 1;
}
return new Signature(r, normS, rec);
};
return { seed: concatB(...seed), k2sig };
};
function hmacDrbg(asynchronous) {
let v = u8n(fLen);
let k = u8n(fLen);
let i = 0;
const reset = () => { v.fill(1); k.fill(0); i = 0; };
const _e = 'drbg: tried 1000 values';
if (asynchronous) {
const h = (...b) => etc.hmacSha256Async(k, v, ...b);
const reseed = async (seed = u8n()) => {
k = await h(u8n([0x00]), seed);
v = await h();
if (seed.length === 0)
return;
k = await h(u8n([0x01]), seed);
v = await h();
};
const gen = async () => {
if (i++ >= 1000)
err(_e);
v = await h();
return v;
};
return async (seed, pred) => {
reset();
await reseed(seed);
let res = undefined;
while (!(res = pred(await gen())))
await reseed();
reset();
return res;
};
}
else {
const h = (...b) => {
const f = _hmacSync;
if (!f)
err('etc.hmacSha256Sync not set');
return f(k, v, ...b);
};
const reseed = (seed = u8n()) => {
k = h(u8n([0x00]), seed);
v = h();
if (seed.length === 0)
return;
k = h(u8n([0x01]), seed);
v = h();
};
const gen = () => {
if (i++ >= 1000)
err(_e);
v = h();
return v;
};
return (seed, pred) => {
reset();
reseed(seed);
let res = undefined;
while (!(res = pred(gen())))
reseed();
reset();
return res;
};
}
}
const signAsync = async (msgh, priv, opts = optS) => {
const { seed, k2sig } = prepSig(msgh, priv, opts);
return hmacDrbg(true)(seed, k2sig);
};
const sign = (msgh, priv, opts = optS) => {
const { seed, k2sig } = prepSig(msgh, priv, opts);
return hmacDrbg(false)(seed, k2sig);
};
const verify = (sig, msgh, pub, opts = optV) => {
let { lowS } = opts;
if (lowS == null)
lowS = true;
if ('strict' in opts)
err('verify() legacy options not supported');
let sig_, h, P;
const rs = sig && typeof sig === 'object' && 'r' in sig;
if (!rs && (toU8(sig).length !== 2 * fLen))
err('signature must be 64 bytes');
try {
sig_ = rs ? new Signature(sig.r, sig.s).assertValidity() : Signature.fromCompact(sig);
h = bits2int_modN(toU8(msgh));
P = pub instanceof Point ? pub.ok() : Point.fromHex(pub);
}
catch (e) {
return false;
}
if (!sig_)
return false;
const { r, s } = sig_;
if (lowS && moreThanHalfN(s))
return false;
let R;
try {
const is = inv(s, N);
const u1 = mod(h * is, N);
const u2 = mod(r * is, N);
R = G.mulAddQUns(P, u1, u2).aff();
}
catch (error) {
return false;
}
if (!R)
return false;
const v = mod(R.x, N);
return v === r;
};
const getSharedSecret = (privA, pubB, isCompressed = true) => {
return Point.fromHex(pubB).mul(toPriv(privA)).toRawBytes(isCompressed);
};
const hashToPrivateKey = (hash) => {
hash = toU8(hash);
const minLen = fLen + 8;
if (hash.length < minLen || hash.length > 1024)
err('expected proper params');
const num = mod(b2n(hash), N - 1n) + 1n;
return n2b(num);
};
const etc = {
hexToBytes: h2b, bytesToHex: b2h,
concatBytes: concatB, bytesToNumberBE: b2n, numberToBytesBE: n2b,
mod, invert: inv,
hmacSha256Async: async (key, ...msgs) => {
const c = cr();
const s = c && c.subtle;
if (!s)
return err('etc.hmacSha256Async not set');
const k = await s.importKey('raw', key, { name: 'HMAC', hash: { name: 'SHA-256' } }, false, ['sign']);
return u8n(await s.sign('HMAC', k, concatB(...msgs)));
},
hmacSha256Sync: _hmacSync,
hashToPrivateKey,
randomBytes: (len = 32) => {
const crypto = cr();
if (!crypto || !crypto.getRandomValues)
err('crypto.getRandomValues must be defined');
return crypto.getRandomValues(u8n(len));
},
};
const utils = {
normPrivateKeyToScalar: toPriv,
isValidPrivateKey: (key) => { try {
return !!toPriv(key);
}
catch (e) {
return false;
} },
randomPrivateKey: () => hashToPrivateKey(etc.randomBytes(fLen + 16)),
precompute(w = 8, p = G) { p.multiply(3n); w; return p; },
};
Object.defineProperties(etc, { hmacSha256Sync: {
configurable: false, get() { return _hmacSync; }, set(f) { if (!_hmacSync)
_hmacSync = f; },
} });
const W = 8;
const precompute = () => {
const points = [];
const windows = 256 / W + 1;
let p = G, b = p;
for (let w = 0; w < windows; w++) {
b = p;
points.push(b);
for (let i = 1; i < 2 ** (W - 1); i++) {
b = b.add(p);
points.push(b);
}
p = b.double();
}
return points;
};
let Gpows = undefined;
const wNAF = (n) => {
const comp = Gpows || (Gpows = precompute());
const neg = (cnd, p) => { let n = p.negate(); return cnd ? n : p; };
let p = I, f = G;
const windows = 1 + 256 / W;
const wsize = 2 ** (W - 1);
const mask = BigInt(2 ** W - 1);
const maxNum = 2 ** W;
const shiftBy = BigInt(W);
for (let w = 0; w < windows; w++) {
const off = w * wsize;
let wbits = Number(n & mask);
n >>= shiftBy;
if (wbits > wsize) {
wbits -= maxNum;
n += 1n;
}
const off1 = off, off2 = off + Math.abs(wbits) - 1;
const cnd1 = w % 2 !== 0, cnd2 = wbits < 0;
if (wbits === 0) {
f = f.add(neg(cnd1, comp[off1]));
}
else {
p = p.add(neg(cnd2, comp[off2]));
}
}
return { p, f };
};
return { getPublicKey, sign, signAsync, verify, CURVE, etc, utils, ProjectivePoint: Point, Signature };
}

})();
