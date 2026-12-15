/* Wallet identity and read-only Anubis balances for the local practice table. */
(function () {
  "use strict";
  const A = window.AIL;
  // ERC-20 addresses/decimals from TOKENS.anubis in lib/addresses.js. DAI gas is separate.
  const assets = {
    LGNS: {address: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", decimals: 9},
    DAI: {address: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", decimals: 18},
    AiLGNS: {address: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", decimals: 18}
  };
  const anubis = A.wallet.CHAINS.anubis.params;
  const networkId = BigInt(anubis.chainId);
  const optOut = "ddz:wallet-disconnected";
  let active = false, token = "LGNS", provider = null, unbind = null;
  let account = "", chain = null, balance = "", message = "", busy = "";
  let session = 0, revision = 0;

  function disconnectedHere() {
    try { return localStorage.getItem(optOut) === "1"; } catch (e) { return false; }
  }
  function rememberDisconnected(value) {
    try {
      if (value) localStorage.setItem(optOut, "1");
      else localStorage.removeItem(optOut);
    } catch (e) { /* Wallet use also works with storage disabled. */ }
  }
  function deadline(request, ms) {
    let timer;
    const timeout = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        const te = new Error("钱包响应超时，请打开钱包后重试。");
        te._ailTimeout = 1;
        reject(te);
      }, ms);
    });
    return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
  }
  function firstAccount(accounts) {
    return Array.isArray(accounts) && typeof accounts[0] === "string" && A.isAddr(accounts[0]) ? accounts[0].toLowerCase() : "";
  }
  function chainNumber(id) {
    if (!/^(0x[0-9a-f]+|[0-9]+)$/i.test(String(id))) throw new Error("钱包返回的网络编号无效。");
    return BigInt(id);
  }
  function amountText(hex, decimals) {
    if (!/^0x[0-9a-f]{64}$/i.test(hex)) throw new Error("钱包返回的代币余额无效。");
    const digits = BigInt(hex).toString().padStart(decimals + 1, "0");
    const fraction = digits.slice(-decimals).replace(/0+$/, "");
    return digits.slice(0, -decimals) + (fraction ? "." + fraction : "");
  }
  function action(name, label, disabled) {
    return '<button type="button" data-wallet="' + name + '"' + (disabled ? " disabled" : "") + ">" + label + "</button>";
  }
  function networkName() {
    if (chain === null) return "正在识别网络";
    for (const net of Object.values(A.wallet.CHAINS)) {
      if (BigInt(net.params.chainId) === chain) return net.name;
    }
    return "网络 " + chain;
  }
  function draw() {
    const el = document.querySelector(".ddz-wallet");
    if (!el || !active) return;
    let info = "", buttons = "";
    if (account) {
      const address = chain === networkId
        ? '<a class="ddz-wallet-account" href="#/scan/address/' + account + '" title="' + account + '">' + A.short(account) + '</a>'
        : '<span class="ddz-wallet-account" title="' + account + '">' + A.short(account) + '</span>';
      info = '<div class="ddz-wallet-info"><span class="ddz-wallet-chain">' + A.esc(networkName()) + '</span>' + address + '</div>';
      if (chain === networkId) {
        info += '<div class="ddz-wallet-balance">钱包余额 <b>' + (balance || "—") + '</b> <a title="查看代币合约" href="#/scan/token/' + assets[token].address + '">' + token + '</a></div>';
      }
      if (chain !== null && chain !== networkId) buttons += action("switch", busy === "switch" ? "切换中…" : "切换到 Anubis", !!busy);
      buttons += action("refresh", "刷新", !!busy) + action("disconnect", "断开牌桌");
    } else {
      buttons = action("connect", busy === "connect" ? "等待钱包确认…" : "连接钱包", busy === "connect");
    }
    el.innerHTML = '<div class="ddz-wallet-main"><div class="ddz-wallet-data">' +
      (info || '<span>连接钱包可查看 Anubis 代币余额</span>') +
      '</div><div class="ddz-wallet-actions">' + buttons + '</div></div>' +
      '<div class="ddz-wallet-message" aria-live="polite">' + A.esc(message) + '</div>';
  }
  function reset() {
    session++; revision++;
    if (unbind) unbind();
    unbind = null; provider = null;
    account = ""; chain = null; balance = ""; message = ""; busy = "";
    draw();
  }
  async function read() {
    if (!provider || !active) return;
    const id = ++revision, eth = provider, asset = assets[token];
    balance = ""; message = account ? "正在读取钱包…" : "";
    draw();
    try {
      const [accounts, network] = await deadline(Promise.all([
        eth.request({method: "eth_accounts"}), eth.request({method: "eth_chainId"})
      ]), 15000);
      if (id !== revision) return;
      account = firstAccount(accounts);
      if (!account) { reset(); return; }
      chain = chainNumber(network);
      if (chain !== networkId) { message = "切换到 Anubis 后可查看余额。"; draw(); return; }
      draw();
      const data = "0x70a08231" + A.pad(account);
      const hex = await deadline(eth.request({method: "eth_call", params: [{to: asset.address, data: data}, "latest"]}), 15000);
      if (id !== revision) return;
      balance = amountText(hex, asset.decimals);
      message = "";
    } catch (e) {
      if (id !== revision) return;
      message = "钱包数据读取失败，请刷新重试。";
    }
    draw();
  }
  function bind(eth) {
    provider = eth;
    if (typeof eth.on !== "function") return;
    function accountsChanged(accounts) {
      if (provider !== eth) return;
      account = firstAccount(accounts);
      if (!account) { reset(); return; }
      read();
    }
    function chainChanged(network) {
      if (provider !== eth) return;
      try { chain = chainNumber(network); } catch (e) { chain = null; }
      read();
    }
    function disconnected() { if (provider === eth) reset(); }
    const handlers = {accountsChanged, chainChanged, disconnect: disconnected};
    Object.entries(handlers).forEach(([event, fn]) => eth.on(event, fn));
    unbind = () => {
      const remove = eth.removeListener || eth.off;
      if (remove) Object.entries(handlers).forEach(([event, fn]) => remove.call(eth, event, fn));
    };
  }
  async function connect(interactive) {
    if (busy === "connect" || provider) return;
    const id = ++session;
    busy = interactive ? "connect" : "";
    message = "";
    draw();
    try {
      let eth, address;
      if (interactive) {
        eth = await A.wallets.choose();
        if (id !== session) return;
        address = firstAccount(await deadline(A.wallets.ask(eth, {method: "eth_requestAccounts"}), 90000));
      } else {
        address = await deadline(A.wallets.silent(), 15000);
        eth = A.wallets.current();
      }
      if (id !== session) return;
      if (address && A.isAddr(address) && eth) {
        rememberDisconnected(false);
        account = address.toLowerCase();
        bind(eth);
        read();
      } else if (interactive) {
        message = "请在钱包中解锁并选择账户。";
      }
    } catch (e) {
      if (id !== session) return;
      if (interactive) message = e && e.code === 4001 ? "已取消连接，可继续试玩。" : A.wallet.error(e);
    }
    if (id === session) { busy = ""; draw(); }
  }
  async function switchNetwork() {
    if (!provider || busy || chain === networkId) return;
    const id = session, eth = provider;
    const errStr = (e) => !e ? "" : typeof e === "string" ? e : String(e.message || e.reason || (e.data && e.data.message) || (e.error && e.error.message) || "");
    const errCode = (e) => !e || typeof e !== "object" ? NaN : Number(e.code !== undefined ? e.code : (e.error ? e.error.code : (e.data && e.data.originalError ? e.data.originalError.code : NaN)));
    const isRej = (e) => !!e && (errCode(e) === 4001 || /user reject|user denied|rejected the request|\bcancell?ed\b|\bcancel\b|用户拒绝|已拒绝|已取消|拒绝了/i.test(errStr(e)));
    const isPend = (e) => !!e && (errCode(e) === -32002 || /already pending|already in progress/i.test(errStr(e)));
    const isStop = (e) => isRej(e) || isPend(e) || !!(e && e._ailTimeout);
    const switchRequest = () => eth.request({method: "wallet_switchEthereumChain", params: [{chainId: anubis.chainId}]});
    busy = "switch"; message = "请在钱包中确认切换网络。"; draw();
    try {
      try {
        await deadline(switchRequest(), 60000);
      } catch (e) {
        if (id !== session || isStop(e)) throw e;
        // Some mobile/OKX wallets return localized "不支持该网络" or non-4902 codes when Anubis is not yet added.
        const params = Object.assign({}, anubis, {blockExplorerUrls: ["https://ailgns.dev"]});
        const pMin = {chainId: anubis.chainId, chainName: "Anubis", nativeCurrency: {name: "DAI", symbol: "DAI", decimals: 18}, rpcUrls: anubis.rpcUrls};
        try {
          await deadline(eth.request({method: "wallet_addEthereumChain", params: [params]}), 60000);
        } catch (e2) {
          if (id !== session || isStop(e2)) throw e2;
          await deadline(eth.request({method: "wallet_addEthereumChain", params: [pMin]}), 60000);
        }
        if (id !== session) return;
        await new Promise((r) => setTimeout(r, 350));
        if (id !== session) return;
        const current = await deadline(eth.request({method: "eth_chainId"}), 15000).catch(() => null);
        if (id !== session) return;
        let onTarget = false;
        try { onTarget = current !== null && chainNumber(current) === networkId; } catch (_) {}
        if (!onTarget) await deadline(switchRequest(), 60000);
      }
      if (id === session) await read();
    } catch (e) {
      if (id !== session) return;
      message = isRej(e) ? "已取消切换，可在钱包中手动选择 Anubis。" : (e && e._ailTimeout) ? e.message : "切换失败，请在普通助记词/私钥钱包手动添加并切换 Anubis（链 ID 6714，RPC https://rpc.anubispace.org，符号 DAI）后刷新。";
    }
    if (id === session) { busy = ""; draw(); }
  }
  // Mobile wallets can change networks/accounts while the DApp is backgrounded.
  document.addEventListener("visibilitychange", function () {
    if (active && provider && !document.hidden) read();
  });
  window.DdzWallet = {
    mount: function (symbol) {
      const changed = token !== symbol;
      token = symbol;
      if (!active) {
        active = true;
        if (!disconnectedHere()) connect(false);
      } else if (changed && provider) {
        read();
      }
      draw();
    },
    leave: function () { active = false; reset(); },
    act: function (name) {
      if (name === "connect") connect(true);
      if (name === "switch") switchNetwork();
      if (name === "refresh") read();
      if (name === "disconnect") { rememberDisconnected(true); reset(); }
    }
  };
})();
