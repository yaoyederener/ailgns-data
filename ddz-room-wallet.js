// On-chain chips for the three-seat room (Anubis 6714 production & 31337 local testchain).
(function () {
  "use strict";
  const localHosts = ["127.0.0.1", "localhost", "[::1]"];
  const symbols = {LGNS: 9, DAI: 18, AiLGNS: 18};
  const anubisTokens = {
    LGNS: {address: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", decimals: 9},
    DAI: {address: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", decimals: 18},
    AiLGNS: {address: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", decimals: 18}
  };
  const anubisOperator = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
  const anubisEscrow = "0x531cb6e05654082757a7a32a7822ff2c6f9f57b2";
  const address = value => typeof value === "string" && /^0x[\da-f]{40}$/i.test(value);
  const hash = value => typeof value === "string" && /^0x[\da-f]{64}$/i.test(value);
  const word = value => value.replace(/^0x/, "").padStart(64, "0");
  const equalAddress = (a, b) => address(a) && address(b) && a.toLowerCase() === b.toLowerCase();
  const isAnubis = meta => Boolean(meta && meta.chainId === 6714);
  let loading;

  function configValid(meta) {
    if (!meta || (meta.chainId !== 6714 && meta.chainId !== 31337) || !address(meta.escrow) || !address(meta.operator)) return false;
    const origins = Array.isArray(meta.publicOrigins) ? meta.publicOrigins :
      typeof meta.publicOrigin === "string" ? [meta.publicOrigin] : [];
    const originOk = localHosts.includes(location.hostname) || origins.includes(location.origin);
    if (!originOk) return false;
    if (meta.chainId === 6714) {
      if (!equalAddress(meta.operator, anubisOperator) || !equalAddress(meta.escrow, anubisEscrow)) return false;
      return Object.keys(anubisTokens).every(sym => meta.tokens && meta.tokens[sym] &&
        equalAddress(meta.tokens[sym].address, anubisTokens[sym].address) &&
        meta.tokens[sym].decimals === anubisTokens[sym].decimals);
    }
    return Object.keys(symbols).every(sym => meta.tokens && meta.tokens[sym] &&
      address(meta.tokens[sym].address) && meta.tokens[sym].decimals === symbols[sym]);
  }
  function format(raw, decimals) {
    if (typeof raw !== "string" || !/^\d+$/.test(raw) || !Number.isInteger(decimals) || decimals < 1 || decimals > 18) return "—";
    const text = raw.padStart(decimals + 1, "0");
    const fraction = text.slice(-decimals).replace(/0+$/, "");
    return text.slice(0, -decimals) + (fraction ? "." + fraction : "");
  }
  async function choose(meta, sandbox) {
    if (!configValid(meta)) throw new Error("链上房间配置未就绪。");
    if (!sandbox) return window.AIL.wallets.choose();
    if (!meta.sandboxWallet || isAnubis(meta)) throw new Error("本房间未启用测试钱包。");
    if (!window.DdzSandboxWallet && !loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "/testchain/sandbox-wallet.js";
        s.onload = () => resolve();
        s.onerror = () => reject(new Error("测试钱包加载失败，请重试。"));
        document.head.appendChild(s);
      }).finally(() => { loading = null; });
    }
    if (loading) await loading;
    if (!window.DdzSandboxWallet) throw new Error("测试钱包未就绪。");
    return window.DdzSandboxWallet;
  }
  function parseChain(id) {
    if (typeof id === "number" && Number.isInteger(id) && id > 0) return BigInt(id);
    if (typeof id === "string" && /^(0x[\da-f]+|\d+)$/i.test(id.trim())) return BigInt(id.trim());
    return null;
  }
  function errText(e, fallback) {
    if (!e) return fallback || "操作失败，请重试。";
    if (Number(e.code) === 4001) return "已取消钱包确认。";
    return (typeof e === "string" ? e : e.message || e.reason || (e.data && e.data.message) || (e.error && e.error.message)) || fallback || "操作失败，请重试。";
  }
  async function switchToAnubis(eth) {
    const anubis = window.AIL && window.AIL.wallet && window.AIL.wallet.CHAINS && window.AIL.wallet.CHAINS.anubis
      ? window.AIL.wallet.CHAINS.anubis.params
      : {
          chainId: "0x1a3a",
          chainName: "Anubis",
          nativeCurrency: {name: "DAI", symbol: "DAI", decimals: 18},
          rpcUrls: ["https://rpc.anubispace.org"],
          blockExplorerUrls: ["https://ailgns.dev"]
        };
    const errCode = (e) => !e || typeof e !== "object" ? NaN : Number(e.code !== undefined ? e.code : (e.error ? e.error.code : (e.data && e.data.originalError ? e.data.originalError.code : NaN)));
    const isRej = (e) => !!e && (errCode(e) === 4001 || /user reject|user denied|rejected the request|\bcancell?ed\b|\bcancel\b|用户拒绝|已拒绝|已取消|拒绝了/i.test(errText(e, "")));
    const isPend = (e) => !!e && (errCode(e) === -32002 || /already pending|already in progress/i.test(errText(e, "")));
    try {
      await eth.request({method: "wallet_switchEthereumChain", params: [{chainId: "0x1a3a"}]});
    } catch (e) {
      if (isRej(e) || isPend(e)) throw e;
      const params = Object.assign({}, anubis, {blockExplorerUrls: ["https://ailgns.dev"]});
      const pMin = {chainId: "0x1a3a", chainName: "Anubis", nativeCurrency: {name: "DAI", symbol: "DAI", decimals: 18}, rpcUrls: anubis.rpcUrls};
      try {
        await eth.request({method: "wallet_addEthereumChain", params: [params]});
      } catch (e2) {
        if (isRej(e2) || isPend(e2)) throw e2;
        await eth.request({method: "wallet_addEthereumChain", params: [pMin]});
      }
      await new Promise((r) => setTimeout(r, 350));
      const after = parseChain(await eth.request({method: "eth_chainId"}).catch(() => null));
      if (after !== 6714n) {
        await eth.request({method: "wallet_switchEthereumChain", params: [{chainId: "0x1a3a"}]});
      }
    }
  }
  async function owner(eth, request, meta) {
    const targetChain = BigInt(meta && meta.chainId ? meta.chainId : 31337);
    let accounts = await eth.request({method: request ? "eth_requestAccounts" : "eth_accounts"});
    if ((!Array.isArray(accounts) || !address(accounts[0])) && !request) {
      try { accounts = await eth.request({method: "eth_requestAccounts"}); } catch (_) {}
    }
    let chain = parseChain(await eth.request({method: "eth_chainId"}));
    if (targetChain === 6714n && chain !== 6714n && request) {
      try {
        await switchToAnubis(eth);
        chain = parseChain(await eth.request({method: "eth_chainId"}));
      } catch (e) {
        if (e && Number(e.code) === 4001) throw new Error("已取消切换，请在钱包中切换到 Anubis 链（6714）后再连接。");
        throw new Error("请先在钱包中切换到 Anubis 链（6714），再连接。");
      }
    }
    if (chain !== targetChain) {
      throw new Error(targetChain === 6714n ? "请先在钱包中切换到 Anubis 链（6714），再连接。" : "请先在钱包中切换到测试链（31337），再连接。");
    }
    if (!Array.isArray(accounts) || !address(accounts[0])) throw new Error("请解锁钱包并选择账户。");
    return accounts[0].toLowerCase();
  }
  // 欧易的「请确认使用的网络是否正确」提示：签名 / 发交易前先说明本站用 Anubis（wallets.js 的公共办法，出错不挡）
  async function sayNet(eth) { try { const w = window.AIL && window.AIL.wallets; if (w && w.sayNet) await w.sayNet(eth); } catch (_) {} }
  async function signText(eth, message, who) {
    const payload = "0x" + Array.from(new TextEncoder().encode(message), b => b.toString(16).padStart(2, "0")).join("");
    await sayNet(eth);
    try {
      return await eth.request({method: "personal_sign", params: [payload, who]});
    } catch (e) {
      if (e && Number(e.code) === 4001) throw new Error("已取消入座签名。");
      // Some mobile wallets expect UTF-8 string instead of hex payload.
      try {
        return await eth.request({method: "personal_sign", params: [message, who]});
      } catch (e2) {
        throw new Error(errText(e2, "钱包签名失败，请重试。"));
      }
    }
  }
  async function readBalanceInfo(eth, meta, account, symbol) {
    if (!eth || !configValid(meta) || !address(account) || !meta.tokens[symbol]) return null;
    const asset = meta.tokens[symbol];
    const hex = await eth.request({method: "eth_call", params: [{to: asset.address, data: "0x70a08231" + word(account)}, "latest"]});
    if (typeof hex !== "string" || !/^0x[\da-f]{64}$/i.test(hex)) return null;
    const raw = BigInt(hex).toString();
    return {raw, formatted: format(raw, asset.decimals), decimals: asset.decimals};
  }
  async function readBalance(eth, meta, account, symbol) {
    const info = await readBalanceInfo(eth, meta, account, symbol);
    return info ? info.formatted : "";
  }
  function seatTerms(meta, proof, intent, who, symbol, collateral) {
    if (!configValid(meta) || !proof || typeof proof.message !== "string" || !/^[0-9a-f]{32}$/.test(proof.nonce) ||
        !Number.isSafeInteger(proof.expires) || proof.expires <= Date.now()) throw new Error("座位验证已过期。");
    const lines = proof.message.split("\n");
    const tokenLine = /^Token: (LGNS|DAI|AiLGNS) (0x[0-9a-fA-F]{40})$/.exec(lines[6]);
    const amountLine = /^Maximum loss \(base units\): ([1-9]\d{0,77})$/.exec(lines[7]);
    const asset = tokenLine && meta.tokens[tokenLine[1]];
    const expectedTitle = isAnubis(meta) ? "AiLGNS DDZ Anubis seat" : "AiLGNS DDZ local test seat";
    const expectedChain = "Chain: " + meta.chainId;
    if (lines.length !== 10 || lines[0] !== expectedTitle || lines[1] !== "Origin: " + location.origin ||
        lines[2] !== expectedChain || lines[3].toLowerCase() !== "escrow: " + meta.escrow.toLowerCase() ||
        lines[4] !== "Intent: " + intent || lines[5].toLowerCase() !== "wallet: " + who.toLowerCase() ||
        !asset || !equalAddress(tokenLine[2], asset.address) || !amountLine || lines[8] !== "Nonce: " + proof.nonce ||
        lines[9] !== "Expires: " + new Date(proof.expires).toISOString()) throw new Error("座位验证内容与当前房间不一致。");
    const amount = format(amountLine[1], asset.decimals);
    if (symbol && (symbol !== tokenLine[1] || amount !== collateral)) throw new Error("座位验证的币种或本金与开房设置不一致。");
    return amount + " " + tokenLine[1];
  }
  function checkedAmount(hex) {
    if (typeof hex !== "string" || !/^0x[\da-f]{64}$/i.test(hex)) throw new Error("钱包返回的代币数据无效，请检查网络。");
    return BigInt(hex);
  }
  function loadPending(key) {
    try { const v = JSON.parse(sessionStorage.getItem(key)); if (v && hash(v.hash) && ["approve", "fund"].includes(v.kind)) return v; } catch (_) {}
    return null;
  }
  function storePending(key, data) {
    try {
      if (data) sessionStorage.setItem(key, JSON.stringify(data));
      else sessionStorage.removeItem(key);
    } catch (_) {}
  }
  async function fund(meta, state, eth, current, notify) {
    const f = state && state.funding;
    const asset = f && meta && meta.tokens && meta.tokens[f.token];
    const prod = isAnubis(meta);
    const label = prod ? "" : "测试";
    if (!configValid(meta) || !asset || !equalAddress(f.tokenAddress, asset.address) ||
        !equalAddress(f.escrow, meta.escrow) || f.chainId !== meta.chainId || f.decimals !== asset.decimals ||
        !/^[1-9]\d{0,77}$/.test(f.collateral) || !/^[1-9]\d{0,77}$/.test(f.base) ||
        !Array.isArray(f.wallets) || f.wallets.length !== 3 || !f.wallets.every(address) ||
        !Number.isInteger(state.seat) || state.seat < 0 || state.seat > 2 || !/^[\da-f]{24}$/.test(state.roomId)) {
      throw new Error("合约信息不匹配，请刷新房间。");
    }
    const seat = state.seat, account = f.wallets[seat];
    const amount = BigInt(f.collateral), room = word(state.roomId);
    const chainHex = "0x" + Number(meta.chainId).toString(16);
    if (amount >= 2n ** 256n) throw new Error("本金金额超出范围。");
    const key = ["ddz:pending", meta.escrow, state.roomId, account].join(":");
    async function checkWallet() {
      if (!current() || !eth) throw new Error("请重新连接入座的钱包。");
      const selected = await owner(eth, false, meta);
      if (!current() || !equalAddress(selected, account)) throw new Error("请切回入座时使用的钱包账户。");
    }
    const call = (to, data) => eth.request({method: "eth_call", params: [{to, data}, "latest"]});
    async function checkLock() {
      await checkWallet();
      const values = await call(f.escrow, "0x61d585da" + room);
      if (typeof values !== "string" || !/^0x[\da-f]{192}$/i.test(values)) throw new Error("当前网络没有匹配的托管合约。");
      const [status, mask, expiry] = values.slice(2).match(/.{64}/g).map(hex => BigInt("0x" + hex));
      if (status !== 1n || expiry !== BigInt(f.deadline) || Number(expiry) <= Date.now() / 1000) throw new Error("本局托管已关闭或到期，请刷新房间。");
      return (mask & (1n << BigInt(seat))) !== 0n;
    }
    async function waitReceipt(pending) {
      let tries = 0;
      const maxTries = prod ? 90 : 60;
      const waitMs = prod ? 1500 : 1000;
      while (tries++ < maxTries && current()) {
        await checkWallet();
        const receipt = await eth.request({method: "eth_getTransactionReceipt", params: [pending.hash]});
        if (receipt) {
          if (!hash(receipt.transactionHash) || receipt.transactionHash.toLowerCase() !== pending.hash.toLowerCase()) throw new Error("交易回执不匹配，请刷新重试。");
          if (receipt.status !== "0x0" && receipt.status !== "0x1") throw new Error("钱包未返回交易状态，请刷新重试。");
          storePending(key, null);
          if (receipt.status === "0x0") throw new Error(label + "交易执行失败，请刷新后重试。");
          return;
        }
        await new Promise(resolve => setTimeout(resolve, waitMs));
      }
      throw new Error("交易等待确认。再次点击锁定将先检查已有交易。");
    }
    async function send(kind, to, data) {
      await checkWallet(); await sayNet(eth);
      const h = await eth.request({method: "eth_sendTransaction", params: [{from: account, to, data, chainId: chainHex}]});
      if (!hash(h)) throw new Error("钱包没有返回有效交易哈希，请刷新核对。");
      const pending = {kind, hash: h};
      storePending(key, pending);
      notify(kind === "approve" ? "正在确认" + label + "代币授权…" : "正在确认本金锁定…");
      await waitReceipt(pending);
    }
    const pending = loadPending(key);
    if (pending) { notify("正在核对上次" + label + "交易…"); await waitReceipt(pending); }
    if (await checkLock()) return;
    // The contract fixes the token, ordered seats, base and deposit when the room opens.
    const terms = await call(f.escrow, "0x904c4329" + room);
    const expected = [asset.address].concat(f.wallets, BigInt(f.base).toString(16), amount.toString(16)).map(word).join("");
    if (typeof terms !== "string" || terms.toLowerCase() !== "0x" + expected.toLowerCase()) throw new Error("链上座位或本金与牌桌不符，请刷新房间。");
    const balance = checkedAmount(await call(asset.address, "0x70a08231" + word(account)));
    if (balance < amount) throw new Error(f.token + " 余额不足，无法锁定本局本金。");
    const allowanceData = "0xdd62ed3e" + word(account) + word(f.escrow);
    if (checkedAmount(await call(asset.address, allowanceData)) !== amount) {
      notify("请确认授权本局显示的" + label + "本金。");
      await send("approve", asset.address, "0x095ea7b3" + word(f.escrow) + word(amount.toString(16)));
    }
    if (await checkLock()) return;
    if (checkedAmount(await call(asset.address, allowanceData)) !== amount) throw new Error("授权额度与本局本金不一致，请重新确认。");
    notify("请确认锁定本局" + label + "本金。");
    await send("fund", f.escrow, "0xbf14c119" + room);
  }
  window.DdzRoomWallet = {configValid, equalAddress, format, choose, owner, readBalance, readBalanceInfo, signText, errText, seatTerms, fund};
})();
