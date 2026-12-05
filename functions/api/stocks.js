// 📈 Anubis 链全币种 + 美股实时行情与池子深度（15 只 Ondo 美股 + 6 只主流/黄金 + 14 只 RocketSwap 生态币 = 35 只，不含 AiLGNS / LGNS）
// 只读公开链上 RocketSwap V2 Router / V3 QuoterV2 与池子余额，边缘缓存 30 秒，避免访客手机端发起上百次 RPC
const RPCS = ["https://rpc.anubispace.org"];
const DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
const OLD_USDT = "0xdfb6a28bc6dc51fed17c27c880f2c66cdd040a3e";
const LZ_USDT = "0xa0bd8b3d33718f623c5c1f1551b5b069f6a4f127";
const V2_ROUTER = "0x3e412e02b6157fbe80b6c6697f3ce1142e629019";
const V3_QUOTER = "0xf6e8378bac869885c6dc9d233ddc4e46392e44de";

// [id, addr, dec, kind, pool, fee, base]  base: "lz" (LZ_USDT) | "dai" (DAI) | "old" (OldUSDT)
const ASSETS = [
  // —— 15 只 Ondo 映射美股 ——
  ["nvda",   "0xcc1b7bc3ddec73986c63e878c7c81e614d030a5d", 18, "v2", "0xbf8d0e1fae298696fa4f1b9be6e9dfb1c9edd4d7", 0,    "lz"],
  ["tsla",   "0x2700fdffbbc8be673e80b7faf8a302f5b5196c90", 18, "v3", "0x6f9eee6e7e7d8ea579f5fcbef013cd35e3f326c3", 3000, "lz"],
  ["aapl",   "0xc6d0778718d40f31422e60f25299a04878e8d9c2", 18, "v3", "0x7cfc00299a3234b04a4ea869c8d082370b5c01b3", 3000, "lz"],
  ["spcx",   "0x4ab3dab17a8607f874cd9987ee57fc972bee8d04", 18, "v2", "0x903eb7db5bb81d3f7d48f0e766fdfff71f46b8a8", 0,    "lz"],
  ["googl",  "0xa37e25c021851f49a14f3490be2c410b8a2226f8", 18, "v3", "0x1f53510ecc2b657d4901ab21d76577633611e09b", 3000, "lz"],
  ["msft",   "0xc8fa84483eebf11f2a7f61acc0417e84e7043845", 18, "v3", "0x643b73ba42447eb94aabfb67d0b5a6e5176d8a6a", 3000, "lz"],
  ["amd",    "0x7c2ff3733683817b66834b29562a6af4a70ef7f9", 18, "v3", "0x9a31218eb4825da2f57f4cbf71b9521b421537bc", 3000, "lz"],
  ["intc",   "0x7c29ce7aaa51c3cc671805449a79078d926babc3", 18, "v3", "0x764d957d1b090d7cdbc811aec2243fc1f39dec90", 3000, "lz"],
  ["crcl",   "0xd578d5f983da24f27f5506fa5285ee54778ac8ff", 18, "v3", "0x6b042ce125f6028526898a617d59082c43c3ff66", 3000, "lz"],
  ["mrna",   "0x551f93186cc1a123481b7bbc11d056a899d7b9e1", 18, "v3", "0x3c34d81402221f7e24732b9659593a1695b2cd60", 3000, "lz"],
  ["mu",     "0x567c7f4587532ff4645d46c2546e80ade6782b12", 18, "v3", "0xb61dc1ecdc03d7e403a1ccda9815f9229a37bb9c", 3000, "lz"],
  ["gme",    "0x033815b275eda321bccfa5487728cbc7f87beb20", 18, "v3", "0x734697b518208800d16c2ff98f3b39871ff33f70", 3000, "lz"],
  ["nflx",   "0xa77609896bb3d6d4db05d06c957cb0c611f58f31", 18, "v3", "0xf2c1ea59577176d3fccc19ea99da7dd07dd37159", 3000, "lz"],
  ["sndk",   "0x51dbea18a37b503c1207b6b6ceb678182f72a91e", 18, "v3", "0xb5b8d609cf6efbd69e351f0ab627b8174563e221", 3000, "lz"],
  ["mstr",   "0x0dfd1c436ddcafe468eea8d67e47a5bb315f389c", 18, "v3", "0x60d0f4394c8e7d0f72016779885311bb36398a1d", 3000, "lz"],
  // —— 6 只主流币与黄金 ——
  ["wbtc",   "0x287a0e98fec5c41fbaf53b63882a602a24d21640",  8, "v2", "0x32f8fc097059dfb864abaedccf14685a342090e4", 0,    "lz"],
  ["eth",    "0xca326ae4fe47d07e7d20421170dadacd92ed694c", 18, "v2", "0xb300517edddc428ca9da0816310beb423c61371b", 0,    "dai"],
  ["bnb",    "0x699d13487ed6b78953da2750887b58ef738f9636", 18, "v2", "0x32a56994c3c26281a3e10f3a5bfd217acb5e901e", 0,    "dai"],
  ["pol",    "0x72cf15f74657bb00dd1d8dd475248dee644f689a", 18, "v2", "0xf8fb91118b49c05e43ad2b6d1ba91ce19ac0818f", 0,    "dai"],
  ["usdc",   "0x7dd9c7cbc32df500fa3c06fd60cd62c4e97b2eef",  6, "v2", "0x02fece8875b5f00561d883289794b46dc94dfe92", 0,    "dai"],
  ["paxg",   "0x7a0b1fa85d1e89116256d5250d4c368d752c3e79", 18, "v2", "0x306c616022a76c72772b2cb5fe9293d26d62a7e5", 0,    "lz"],
  // —— 14 只 RocketSwap 高流动性生态币（已排除 AiLGNS / LGNS 与不可转币种）——
  ["rm",     "0x2e045e1380f5f5b6e7550328910a7377c9fce59d",  9, "v2", "0x8cbabf4e076baaad295fd32b3249e7f9d812b9c5", 0,    "old"],
  ["adao2",  "0x7a242e5815c9b406dab597388f33c83bb0caa79e",  9, "v2", "0xb49e0c3685d9c0a4e4fdf1f56cf567de77b73a0f", 0,    "old"],
  ["glgns",  "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", 18, "v2", "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d", 0,    "dai"],
  ["got",    "0x90bc71d80923f85c1d73f60bd462fbf512a3558f",  9, "v2", "0x813a08e26c33e72268968e4550c28990faa2d823", 0,    "old"],
  ["a",      "0xa921267c56b3a57696d6fd7949c9fad0a8e0c177", 18, "v2", "0xda24d74aa53c68911648b90a23517f8a92d3e730", 0,    "dai"],
  ["gd",     "0x21b6b0b3fab224921d3054d187e324a673411b4c", 18, "v2", "0x5c4e917a8877a752bdf54b81a6cbd2c6e61da2aa", 0,    "old"],
  ["ves",    "0xde25bcbf9717e4551801312b04b1a9f3c508ef75",  9, "v2", "0x7e634f7fa12658a80f609cf206634b05a257808f", 0,    "old"],
  ["gwkey",  "0xcb1f55dc842f22e5f1ffcfde83c24b068c887eca", 18, "v2", "0x5ee094d77791956a975c9a64a73ce104d5efb5f1", 0,    "old"],
  ["aug",    "0x5df8fd82020d7e128f4006bf91465987b1dea57f", 18, "v2", "0x1c208b7b3b9cc435b490ca07c51a80e10dbb68a5", 0,    "old"],
  ["oft",    "0x90ba17416946622b37a833580aaebb2512558858", 18, "v2", "0x5d064ebe2d7f46a11f4e238b75cb9588eb8120b1", 0,    "dai"],
  ["flgns",  "0xffffbe730e2cde54d8928d36f547e41deb66aaaa", 18, "v2", "0xb4d6674f47a93b17588908aa2e7c6cb3dceb046a", 0,    "dai"],
  ["sweets", "0x2654d71e897d769dab854d9dc00b3165716f3fa7", 18, "v2", "0x9f831816b32fe71971b00634bdd75e1071eac653", 0,    "old"],
  ["muse",   "0x4a70b520451fb4fdb507cee569642c1b5a1a78a0", 18, "v2", "0x3a6e4181133b6100458b1ff0f8b574719380c789", 0,    "dai"],
  ["vst",    "0x2241691acf995f0fd64a014ca0abf6027c116992", 18, "v2", "0xf4ffaecbe3c436c9bf2f28b6cfbbbbacc9dbef42", 0,    "old"],
];

const pad = (h) => String(h).replace(/^0x/i, "").toLowerCase().padStart(64, "0");
const u256 = (n) => BigInt(n).toString(16).padStart(64, "0");
const v2OutCall = (amt, path) => "0xd06ca61f" + u256(amt) + u256(64) + u256(path.length) + path.map(pad).join("");
const v3SingleCall = (tIn, tOut, amt, fee) => "0xc6a5026a" + pad(tIn) + pad(tOut) + u256(amt) + u256(fee) + u256(0);

function baseInfo(b) {
  if (b === "dai") return { addr: DAI, dec: 18, amt: 100n * 10n ** 18n };
  if (b === "old") return { addr: OLD_USDT, dec: 6, amt: 100n * 10n ** 6n };
  return { addr: LZ_USDT, dec: 6, amt: 100n * 10n ** 6n };
}
function roundPx(raw) {
  if (!raw || !isFinite(raw) || raw <= 0) return 0;
  if (raw >= 100) return Math.round(raw * 100) / 100;
  if (raw >= 1) return Math.round(raw * 1000) / 1000;
  return Math.round(raw * 1e6) / 1e6;
}

async function fetchQuotes() {
  const calls = [];
  // id 0: 100 DAI -> OldUSDT -> LZ_USDT (rate of DAI in LZ_USDT)
  calls.push({ jsonrpc: "2.0", id: 0, method: "eth_call", params: [{ to: V2_ROUTER, data: v2OutCall(100n * 10n ** 18n, [DAI, OLD_USDT, LZ_USDT]) }, "latest"] });
  ASSETS.forEach((a, i) => {
    const base = 1 + i * 3;
    const bi = baseInfo(a[6]);
    calls.push({ jsonrpc: "2.0", id: base, method: "eth_call", params: [{ to: bi.addr, data: "0x70a08231" + pad(a[4]) }, "latest"] });
    calls.push({ jsonrpc: "2.0", id: base + 1, method: "eth_call", params: [{ to: a[1], data: "0x70a08231" + pad(a[4]) }, "latest"] });
    const qData = a[3] === "v2"
      ? v2OutCall(bi.amt, [bi.addr, a[1]])
      : v3SingleCall(bi.addr, a[1], bi.amt, a[5]);
    calls.push({ jsonrpc: "2.0", id: base + 2, method: "eth_call", params: [{ to: a[3] === "v2" ? V2_ROUTER : V3_QUOTER, data: qData }, "latest"] });
  });
  const res = await fetch(RPCS[0], {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(calls),
  });
  const arr = await res.json();
  const byId = {};
  if (Array.isArray(arr)) arr.forEach((x) => { if (x && typeof x.id === "number") byId[x.id] = x.result || ""; });
  let daiRate = 1;
  const r0 = byId[0] || "";
  if (r0.length >= 322) {
    const lzOut = Number(BigInt("0x" + r0.slice(258, 322))) / 1e6;
    if (lzOut > 90 && lzOut < 110) daiRate = lzOut / (100 * 0.997 * 0.997);
  }
  const items = {};
  ASSETS.forEach((a, i) => {
    const base = 1 + i * 3;
    const bi = baseInfo(a[6]);
    const hU = byId[base] || "0x0", hT = byId[base + 1] || "0x0", hQ = byId[base + 2] || "";
    const u = hU.length > 2 ? Number(BigInt(hU)) / Math.pow(10, bi.dec) : 0;
    const t = hT.length > 2 ? Number(BigInt(hT)) / Math.pow(10, a[2]) : 0;
    let qTok = 0;
    if (a[3] === "v2" && hQ.length >= 258) qTok = Number(BigInt("0x" + hQ.slice(194, 258))) / Math.pow(10, a[2]);
    else if (a[3] === "v3" && hQ.length >= 66) qTok = Number(BigInt("0x" + hQ.slice(2, 66))) / Math.pow(10, a[2]);
    const px = qTok > 0 ? roundPx((100 * 0.997) / qTok) : 0;
    const tvl = px > 0 ? Math.round(u + t * px) : Math.round(u * 2);
    items[a[0]] = { px, tvl, u: Math.round(u) };
  });
  return { ok: true, daiRate: Math.round(daiRate * 10000) / 10000, items, at: Date.now() };
}

export async function onRequestGet(ctx) {
  const cache = caches.default;
  const ck = new Request("https://ailgns.dev/api/stocks?v=3");
  try { const hit = await cache.match(ck); if (hit) return hit; } catch (e) { /* ignore cache miss */ }
  let body;
  try {
    body = await fetchQuotes();
  } catch (e) {
    body = { ok: false, items: {}, at: Date.now() };
  }
  const res = Response.json(body, { headers: { "cache-control": "public, max-age=" + (body.ok ? 30 : 10) } });
  try { ctx.waitUntil(cache.put(ck, res.clone())); } catch (e) { /* ignore */ }
  return res;
}
