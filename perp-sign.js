// ⚡ Hyperliquid 浏览器端零依赖加密签名库（供 perp.js 懒加载包使用）
// 包含：Keccak-256 + SHA-256/HMAC-SHA256(RFC 6979) + secp256k1 ECDSA + MessagePack + EIP-712 结构体 + 盘口价格/数量精度规范
// 所有 Agent 临时交易密钥仅在客户本地浏览器生成与签名，永不上传服务器，且 Hyperliquid 协议硬锁 Agent 无法提现或转币
(function () {
  "use strict";

  // ---------- 字节工具 ----------
  function utf8(s) { return new TextEncoder().encode(String(s)); }
  function hex(b) {
    var s = "";
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }
  function unhex(h) {
    h = String(h || "").replace(/^0x/i, "");
    if (h.length % 2) h = "0" + h;
    var out = new Uint8Array(h.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  function concat() {
    var total = 0, i;
    for (i = 0; i < arguments.length; i++) total += arguments[i].length;
    var out = new Uint8Array(total), off = 0;
    for (i = 0; i < arguments.length; i++) { out.set(arguments[i], off); off += arguments[i].length; }
    return out;
  }
  function u256Bytes(n) {
    var b = new Uint8Array(32), v = BigInt(n);
    for (var i = 31; i >= 0; i--) { b[i] = Number(v & 0xffn); v >>= 8n; }
    return b;
  }
  function bytesToBigInt(b) {
    var v = 0n;
    for (var i = 0; i < b.length; i++) v = (v << 8n) | BigInt(b[i]);
    return v;
  }

  // ---------- Keccak-256 ----------
  var RC = [1n, 0x8082n, 0x800000000000808an, 0x8000000080008000n, 0x808bn, 0x80000001n, 0x8000000080008081n, 0x8000000000008009n,
    0x8an, 0x88n, 0x80008009n, 0x8000000an, 0x8000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
    0x8000000000008002n, 0x8000000000000080n, 0x800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n, 0x80000001n, 0x8000000080008008n];
  var ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
  var M64 = (1n << 64n) - 1n;
  function rotl64(x, n) { return n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64; }
  function keccakF(s) {
    for (var r = 0; r < 24; r++) {
      var c = [0n, 0n, 0n, 0n, 0n], x, y;
      for (x = 0; x < 5; x++) c[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
      for (x = 0; x < 5; x++) {
        var d = c[(x + 4) % 5] ^ rotl64(c[(x + 1) % 5], 1);
        for (y = 0; y < 25; y += 5) s[x + y] ^= d;
      }
      var b = new Array(25);
      for (x = 0; x < 5; x++) for (y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl64(s[x + 5 * y], ROT[x + 5 * y]);
      for (x = 0; x < 5; x++) for (y = 0; y < 5; y++) s[x + 5 * y] = b[x + 5 * y] ^ (~b[(x + 1) % 5 + 5 * y] & M64 & b[(x + 2) % 5 + 5 * y]);
      s[0] ^= RC[r];
    }
  }
  function keccak256(bytes) {
    var rate = 136, s = new Array(25);
    for (var k = 0; k < 25; k++) s[k] = 0n;
    var padded = new Uint8Array(Math.ceil((bytes.length + 1) / rate) * rate);
    padded.set(bytes); padded[bytes.length] ^= 0x01; padded[padded.length - 1] ^= 0x80;
    for (var off = 0; off < padded.length; off += rate) {
      for (var i = 0; i < 17; i++) {
        var w = 0n;
        for (var j = 7; j >= 0; j--) w = (w << 8n) | BigInt(padded[off + i * 8 + j]);
        s[i] ^= w;
      }
      keccakF(s);
    }
    var out = new Uint8Array(32);
    for (var m = 0; m < 4; m++) for (var q = 0; q < 8; q++) out[m * 8 + q] = Number((s[m] >> BigInt(8 * q)) & 0xffn);
    return out;
  }

  // ---------- 纯 JS SHA-256 + HMAC-SHA256（用于确定性 RFC 6979，兼容所有手机钱包 WebView）----------
  var K256 = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);
  function ror32(x, n) { return (x >>> n) | (x << (32 - n)); }
  function sha256(msg) {
    var l = msg.length, bitHi = Math.floor(l / 0x20000000), bitLo = (l << 3) >>> 0;
    var padLen = ((l + 9 + 63) & ~63), buf = new Uint8Array(padLen);
    buf.set(msg); buf[l] = 0x80;
    var dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 8, bitHi, false); dv.setUint32(padLen - 4, bitLo, false);
    var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a,
        h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    var w = new Uint32Array(64);
    for (var off = 0; off < padLen; off += 64) {
      var i;
      for (i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (i = 16; i < 64; i++) {
        var s0 = ror32(w[i - 15], 7) ^ ror32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        var s1 = ror32(w[i - 2], 17) ^ ror32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (i = 0; i < 64; i++) {
        var S1 = ror32(e, 6) ^ ror32(e, 11) ^ ror32(e, 25);
        var ch = (e & f) ^ ((~e) & g);
        var t1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
        var S0 = ror32(a, 2) ^ ror32(a, 13) ^ ror32(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    var out = new Uint8Array(32), ov = new DataView(out.buffer);
    ov.setUint32(0, h0, false); ov.setUint32(4, h1, false); ov.setUint32(8, h2, false); ov.setUint32(12, h3, false);
    ov.setUint32(16, h4, false); ov.setUint32(20, h5, false); ov.setUint32(24, h6, false); ov.setUint32(28, h7, false);
    return out;
  }
  function hmacSha256(key, data) {
    if (key.length > 64) key = sha256(key);
    var ik = new Uint8Array(64), ok = new Uint8Array(64);
    for (var i = 0; i < 64; i++) {
      var kv = i < key.length ? key[i] : 0;
      ik[i] = kv ^ 0x36; ok[i] = kv ^ 0x5c;
    }
    return sha256(concat(ok, sha256(concat(ik, data))));
  }

  // ---------- 纯 BigInt secp256k1 + RFC 6979 ECDSA ----------
  var P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
  var N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  var N_HALF = N >> 1n;
  var GX = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n;
  var GY = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n;

  function mod(a, m) { var r = a % m; return r >= 0n ? r : r + m; }
  function inv(a, m) {
    var t = 0n, newT = 1n, r = m, newR = mod(a, m);
    while (newR !== 0n) {
      var q = r / newR, tmpT = t - q * newT, tmpR = r - q * newR;
      t = newT; newT = tmpT; r = newR; newR = tmpR;
    }
    if (r !== 1n) throw new Error("not invertible");
    return t < 0n ? t + m : t;
  }
  // 雅可比坐标点加 / 倍点（防逆元开销）
  function ptDouble(pt) {
    var X1 = pt[0], Y1 = pt[1], Z1 = pt[2];
    if (Z1 === 0n || Y1 === 0n) return [0n, 1n, 0n];
    var A = mod(X1 * X1, P), B = mod(Y1 * Y1, P), C = mod(B * B, P);
    var D = mod(2n * (mod((X1 + B) * (X1 + B), P) - A - C), P);
    var E = mod(3n * A, P), F = mod(E * E, P);
    var X3 = mod(F - 2n * D, P);
    var Y3 = mod(E * (D - X3) - 8n * C, P);
    var Z3 = mod(2n * Y1 * Z1, P);
    return [X3, Y3, Z3];
  }
  function ptAdd(p1, p2) {
    if (p1[2] === 0n) return p2;
    if (p2[2] === 0n) return p1;
    var X1 = p1[0], Y1 = p1[1], Z1 = p1[2], X2 = p2[0], Y2 = p2[1], Z2 = p2[2];
    var Z1Z1 = mod(Z1 * Z1, P), Z2Z2 = mod(Z2 * Z2, P);
    var U1 = mod(X1 * Z2Z2, P), U2 = mod(X2 * Z1Z1, P);
    var S1 = mod(Y1 * Z2 * Z2Z2, P), S2 = mod(Y2 * Z1 * Z1Z1, P);
    if (U1 === U2) return S1 === S2 ? ptDouble(p1) : [0n, 1n, 0n];
    var H = mod(U2 - U1, P), I = mod(4n * H * H, P), J = mod(H * I, P);
    var r = mod(2n * (S2 - S1), P), V = mod(U1 * I, P);
    var X3 = mod(r * r - J - 2n * V, P);
    var Y3 = mod(r * (V - X3) - 2n * S1 * J, P);
    var Z3 = mod(((Z1 + Z2) * (Z1 + Z2) - Z1Z1 - Z2Z2) * H, P);
    return [X3, Y3, Z3];
  }
  function ptMul(k) {
    var q = [0n, 1n, 0n], p = [GX, GY, 1n], d = mod(k, N);
    while (d > 0n) {
      if (d & 1n) q = ptAdd(q, p);
      p = ptDouble(p);
      d >>= 1n;
    }
    var zInv = inv(q[2], P), zInv2 = mod(zInv * zInv, P);
    return [mod(q[0] * zInv2, P), mod(q[1] * zInv2 * zInv, P)];
  }
  function privToAddr(privBytes) {
    var pt = ptMul(bytesToBigInt(privBytes));
    var pub64 = concat(u256Bytes(pt[0]), u256Bytes(pt[1]));
    return "0x" + hex(keccak256(pub64).slice(12));
  }
  function signDigest(digest32, privBytes) {
    var d = bytesToBigInt(privBytes), z = bytesToBigInt(digest32);
    if (z >= N) z -= N;
    var xBytes = u256Bytes(d), hBytes = u256Bytes(z);
    // RFC 6979 确定性 k 生成
    var V = new Uint8Array(32), K = new Uint8Array(32);
    V.fill(1);
    K = hmacSha256(K, concat(V, new Uint8Array([0]), xBytes, hBytes));
    V = hmacSha256(K, V);
    K = hmacSha256(K, concat(V, new Uint8Array([1]), xBytes, hBytes));
    V = hmacSha256(K, V);
    for (var iter = 0; iter < 64; iter++) {
      V = hmacSha256(K, V);
      var k = bytesToBigInt(V);
      if (k > 0n && k < N) {
        var R = ptMul(k), rx = R[0], ry = R[1];
        var r = mod(rx, N);
        if (r !== 0n) {
          var s = mod(inv(k, N) * (z + r * d), N);
          if (s !== 0n) {
            var rec = Number(ry & 1n) | (rx >= N ? 2 : 0);
            if (s > N_HALF) { s = N - s; rec ^= 1; }
            return {
              r: "0x" + r.toString(16).padStart(64, "0"),
              s: "0x" + s.toString(16).padStart(64, "0"),
              v: 27 + (rec & 1)
            };
          }
        }
      }
      K = hmacSha256(K, concat(V, new Uint8Array([0])));
      V = hmacSha256(K, V);
    }
    throw new Error("ECDSA signing failed");
  }

  // ---------- 确定性 MessagePack 编码器（严格保持 Hyperliquid 字段顺序）----------
  function mpEnc(v) {
    var out = [];
    function pushU16(n) { out.push((n >> 8) & 255, n & 255); }
    function pushU32(n) { out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255); }
    function w(x) {
      if (x === null || x === undefined) { out.push(0xc0); return; }
      if (typeof x === "boolean") { out.push(x ? 0xc3 : 0xc2); return; }
      if (typeof x === "number") {
        if (x <= 0x7f) out.push(x);
        else if (x <= 0xff) out.push(0xcc, x);
        else if (x <= 0xffff) { out.push(0xcd); pushU16(x); }
        else if (x <= 0xffffffff) { out.push(0xce); pushU32(x); }
        else {
          out.push(0xcf);
          var bi = BigInt(x);
          for (var i = 7; i >= 0; i--) out.push(Number((bi >> BigInt(i * 8)) & 0xffn));
        }
        return;
      }
      if (typeof x === "string") {
        var b = utf8(x), n = b.length;
        if (n <= 31) out.push(0xa0 | n);
        else if (n <= 0xff) out.push(0xd9, n);
        else if (n <= 0xffff) { out.push(0xda); pushU16(n); }
        else { out.push(0xdb); pushU32(n); }
        for (var j = 0; j < n; j++) out.push(b[j]);
        return;
      }
      if (Array.isArray(x)) {
        var al = x.length;
        if (al <= 15) out.push(0x90 | al);
        else if (al <= 0xffff) { out.push(0xdc); pushU16(al); }
        else { out.push(0xdd); pushU32(al); }
        for (var m = 0; m < al; m++) w(x[m]);
        return;
      }
      if (typeof x === "object") {
        var ks = Object.keys(x).filter(function (k) { return x[k] !== undefined; }), kl = ks.length;
        if (kl <= 15) out.push(0x80 | kl);
        else if (kl <= 0xffff) { out.push(0xde); pushU16(kl); }
        else { out.push(0xdf); pushU32(kl); }
        for (var t = 0; t < kl; t++) { w(ks[t]); w(x[ks[t]]); }
      }
    }
    w(v);
    return new Uint8Array(out);
  }

  // ---------- Hyperliquid EIP-712 签名与结构体 ----------
  var DOMAIN_TYPEHASH = keccak256(utf8("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"));
  var AGENT_TYPEHASH = keccak256(utf8("Agent(string source,bytes32 connectionId)"));
  var L1_DOMAIN_SEP = keccak256(concat(
    DOMAIN_TYPEHASH,
    keccak256(utf8("Exchange")),
    keccak256(utf8("1")),
    u256Bytes(1337),
    new Uint8Array(32)
  ));
  var SOURCE_MAINNET_HASH = keccak256(utf8("a"));

  function signL1Action(privHex, action, nonce) {
    var mp = mpEnc(action);
    var nb = new Uint8Array(8), v = BigInt(nonce);
    for (var i = 7; i >= 0; i--) { nb[i] = Number(v & 0xffn); v >>= 8n; }
    var connId = keccak256(concat(mp, nb, new Uint8Array([0])));
    var structHash = keccak256(concat(AGENT_TYPEHASH, SOURCE_MAINNET_HASH, connId));
    var digest = keccak256(concat(new Uint8Array([0x19, 0x01]), L1_DOMAIN_SEP, structHash));
    return signDigest(digest, unhex(privHex));
  }

  function generateAgent() {
    var priv = new Uint8Array(32);
    crypto.getRandomValues(priv);
    // 确保私钥落入合法范围 [1, N-1]
    while (bytesToBigInt(priv) === 0n || bytesToBigInt(priv) >= N) crypto.getRandomValues(priv);
    return { priv: "0x" + hex(priv), addr: privToAddr(priv) };
  }

  var EIP712_DOMAIN_TYPES = [
    { name: "name", type: "string" },
    { name: "version", type: "string" },
    { name: "chainId", type: "uint256" },
    { name: "verifyingContract", type: "address" }
  ];

  function userDomain(chainIdNum) {
    return {
      name: "HyperliquidSignTransaction",
      version: "1",
      chainId: Number(chainIdNum),
      verifyingContract: "0x0000000000000000000000000000000000000000"
    };
  }

  function buildApproveAgentTypedData(chainIdNum, agentAddr, agentName, nonce) {
    return {
      domain: userDomain(chainIdNum),
      types: {
        EIP712Domain: EIP712_DOMAIN_TYPES,
        "HyperliquidTransaction:ApproveAgent": [
          { name: "hyperliquidChain", type: "string" },
          { name: "agentAddress", type: "address" },
          { name: "agentName", type: "string" },
          { name: "nonce", type: "uint64" }
        ]
      },
      primaryType: "HyperliquidTransaction:ApproveAgent",
      message: {
        hyperliquidChain: "Mainnet",
        agentAddress: String(agentAddr).toLowerCase(),
        agentName: String(agentName || "AiLGNS"),
        nonce: Number(nonce)
      }
    };
  }

  function buildApproveBuilderTypedData(chainIdNum, builderAddr, maxFeeRate, nonce) {
    return {
      domain: userDomain(chainIdNum),
      types: {
        EIP712Domain: EIP712_DOMAIN_TYPES,
        "HyperliquidTransaction:ApproveBuilderFee": [
          { name: "hyperliquidChain", type: "string" },
          { name: "maxFeeRate", type: "string" },
          { name: "builder", type: "address" },
          { name: "nonce", type: "uint64" }
        ]
      },
      primaryType: "HyperliquidTransaction:ApproveBuilderFee",
      message: {
        hyperliquidChain: "Mainnet",
        maxFeeRate: String(maxFeeRate),
        builder: String(builderAddr).toLowerCase(),
        nonce: Number(nonce)
      }
    };
  }

  function buildWithdrawTypedData(chainIdNum, destAddr, amountStr, time) {
    return {
      domain: userDomain(chainIdNum),
      types: {
        EIP712Domain: EIP712_DOMAIN_TYPES,
        "HyperliquidTransaction:Withdraw": [
          { name: "hyperliquidChain", type: "string" },
          { name: "destination", type: "string" },
          { name: "amount", type: "string" },
          { name: "time", type: "uint64" }
        ]
      },
      primaryType: "HyperliquidTransaction:Withdraw",
      message: {
        hyperliquidChain: "Mainnet",
        destination: String(destAddr).toLowerCase(),
        amount: String(amountStr),
        time: Number(time)
      }
    };
  }

  function buildSendAssetTypedData(chainIdNum, params, typesObj, primaryType) {
    var pt = String(primaryType || "HyperliquidTransaction:SendAsset");
    var fields = (typesObj && typesObj[pt]) || [
      { name: "hyperliquidChain", type: "string" },
      { name: "destination", type: "string" },
      { name: "sourceDex", type: "string" },
      { name: "destinationDex", type: "string" },
      { name: "token", type: "string" },
      { name: "amount", type: "string" },
      { name: "fromSubAccount", type: "string" },
      { name: "nonce", type: "uint64" }
    ];
    var t = { EIP712Domain: EIP712_DOMAIN_TYPES };
    t[pt] = fields;
    return {
      domain: userDomain(chainIdNum),
      types: t,
      primaryType: pt,
      message: {
        hyperliquidChain: String(params.hyperliquidChain || "Mainnet"),
        destination: String(params.destination || ""),
        sourceDex: String(params.sourceDex || ""),
        destinationDex: String(params.destinationDex || ""),
        token: String(params.token || ""),
        amount: String(params.amount || ""),
        fromSubAccount: String(params.fromSubAccount || ""),
        nonce: Number(params.nonce)
      }
    };
  }

  function splitSig(sigHex) {
    var h = String(sigHex || "").replace(/^0x/i, "");
    if (h.length !== 130) throw new Error("钱包签名格式异常");
    var r = "0x" + h.slice(0, 64);
    var s = "0x" + h.slice(64, 128);
    var v = parseInt(h.slice(128, 130), 16);
    if (v < 27) v += 27;
    return { r: r, s: s, v: v };
  }

  // ---------- Hyperliquid 价格 / 数量严格精度格式化（5 位有效数字 + 6-szDecimals 小数位 + 整数豁免）----------
  function trimZero(s) {
    return String(s).indexOf(".") >= 0 ? String(s).replace(/0+$/, "").replace(/\.$/, "") : String(s);
  }
  function fmtPx(px, szDec) {
    var v = Number(px);
    if (!(v > 0)) return "0";
    var maxDec = Math.max(0, 6 - (Number(szDec) || 0));
    if (v >= 100000 || maxDec === 0) return String(Math.round(v));
    var s5 = Number(v.toPrecision(5));
    var fixed = s5.toFixed(maxDec);
    return trimZero(fixed);
  }
  function fmtSz(sz, szDec) {
    var v = Number(sz), d = Math.max(0, Number(szDec) || 0);
    if (!(v > 0)) return "0";
    var f = Math.pow(10, d);
    var floored = Math.floor(v * f + 1e-9) / f;
    return trimZero(floored.toFixed(d));
  }

  window.AIL_HL = {
    generateAgent: generateAgent,
    privToAddr: function (h) { return privToAddr(unhex(h)); },
    signL1Action: signL1Action,
    buildApproveAgentTypedData: buildApproveAgentTypedData,
    buildApproveBuilderTypedData: buildApproveBuilderTypedData,
    buildWithdrawTypedData: buildWithdrawTypedData,
    buildSendAssetTypedData: buildSendAssetTypedData,
    splitSig: splitSig,
    fmtPx: fmtPx,
    fmtSz: fmtSz
  };
})();
