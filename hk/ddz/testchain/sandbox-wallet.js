// Per-tab disposable account on the loopback test chain.
(function () {
  'use strict';
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return;
  const key = 'ddz:devnet-wallet:' + location.origin;
  let account, pending;
  try {
    account = JSON.parse(sessionStorage.getItem(key));
  } catch (_) {}
  async function call(msg, authorized) {
    const headers = { 'Content-Type': 'application/json' };
    if (authorized) headers.Authorization = 'Bearer ' + account.secret;
    const r = await fetch('/testchain/demo', {
      method: 'POST',
      headers,
      body: JSON.stringify(msg),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error'
    });
    const j = await r.json();
    if (!r.ok || j.error) throw Error(j.error || '本机钱包暂不可用');
    return j;
  }
  window.DdzSandboxWallet = {
    async request(msg) {
      if (msg.method === 'eth_chainId') return '0x7a69';
      if (msg.method === 'eth_accounts' && !account) return [];
      if (msg.method === 'eth_requestAccounts' && !account) {
        if (!pending)
          pending = call({ method: 'create' }, false)
            .then((wallet) => {
              account = wallet;
              try {
                sessionStorage.setItem(key, JSON.stringify(wallet));
              } catch (_) {}
            })
            .finally(() => {
              pending = null;
            });
        await pending;
      }
      if (!account) throw Error('请先连接本机测试钱包');
      return (await call(msg, true)).result;
    }
  };
})();
