import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Wallet, Transaction, getAddress, getBytes, id, parseEther, toUtf8String } from 'ethers';

const approve = id('approve(address,uint256)').slice(0, 10);
const fund = id('fund(bytes32)').slice(0, 10);
const refund = id('refund(bytes32)').slice(0, 10);
const readMethods = new Set([
  'eth_chainId',
  'net_version',
  'eth_blockNumber',
  'eth_getBalance',
  'eth_call',
  'eth_getCode',
  'eth_getTransactionCount',
  'eth_getTransactionReceipt',
  'eth_getTransactionByHash',
  'eth_getBlockByNumber',
  'eth_getBlockByHash',
  'eth_gasPrice',
  'eth_maxPriorityFeePerGas',
  'eth_feeHistory',
  'eth_estimateGas',
  'eth_syncing',
  'net_listening',
  'web3_clientVersion'
]);

function validateTransfer(tx, meta) {
  if (!tx?.to || BigInt(tx.value || 0) !== 0n || BigInt(tx.chainId ?? 0) !== 31337n)
    throw Error('仅限测试链的代币操作');
  const to = getAddress(tx.to),
    data = String(tx.data || '').toLowerCase();
  if (
    to === getAddress(meta.escrow) &&
    (data.startsWith(fund) || data.startsWith(refund)) &&
    /^0x[\da-f]{72}$/.test(data)
  )
    return;
  if (
    Object.values(meta.tokens).some((t) => to === getAddress(t.address)) &&
    data.startsWith(approve) &&
    /^0x[\da-f]{136}$/.test(data) &&
    data.slice(10, 74) === '0'.repeat(24) + meta.escrow.slice(2).toLowerCase() &&
    BigInt('0x' + data.slice(74)) < 2n ** 248n
  )
    return;
  throw Error('仅允许测试托管合约的限额授权、入金和退款');
}

export function makeWallets({ seed, metadata, referee, provider, rpc, tokens, queue }) {
  const hmac = (prefix, text) =>
    createHmac('sha256', Buffer.from(seed, 'hex'))
      .update(prefix + '|' + text)
      .digest('hex');
  function signer(secret) {
    if (
      !/^[0-9a-f]{96}$/.test(secret || '') ||
      !timingSafeEqual(
        Buffer.from(secret.slice(32), 'hex'),
        Buffer.from(hmac('proof', secret.slice(0, 32)), 'hex')
      )
    )
      throw Error('测试钱包会话失效');
    return new Wallet('0x' + hmac('wallet', secret), provider);
  }
  return {
    async createDemo() {
      const nonce = randomBytes(16).toString('hex'),
        secret = nonce + hmac('proof', nonce);
      const wallet = signer(secret);
      await queue(async () => {
        await (await referee.sendTransaction({ to: wallet.address, value: parseEther('1') })).wait();
        for (const [symbol, asset] of Object.entries(tokens)) {
          await (
            await asset.mint(wallet.address, 10000n * 10n ** BigInt(metadata.tokens[symbol].decimals))
          ).wait();
        }
      });
      return { address: wallet.address, secret };
    },
    async request(secret, { method, params = [] }) {
      const wallet = signer(secret);
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [wallet.address];
      if (method === 'personal_sign') {
        const [bytes, account] = params;
        if (
          getAddress(account) !== wallet.address ||
          typeof bytes !== 'string' ||
          bytes.length > 8194 ||
          !toUtf8String(bytes).startsWith('AiLGNS DDZ local test seat\n')
        )
          throw Error('无效的测试座位签名请求');
        return wallet.signMessage(getBytes(bytes));
      }
      if (method === 'eth_sendTransaction') {
        const [tx] = params;
        validateTransfer(tx, metadata);
        if (getAddress(tx.from) !== wallet.address) throw Error('测试钱包账户不匹配');
        return queue(
          async () => (await wallet.sendTransaction({ to: tx.to, data: tx.data, chainId: 31337 })).hash
        );
      }
      if (readMethods.has(method)) return rpc(method, params);
      throw Error('测试钱包不支持此方法');
    }
  };
}

async function body(req) {
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 32768) throw Error('请求太大');
    chunks.push(chunk);
  }
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw Error('必须发送 JSON');
  const json = JSON.parse(Buffer.concat(chunks).toString());
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw Error('请求格式无效');
  return json;
}
const json = (res, code, data) =>
  res
    .writeHead(code, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    })
    .end(JSON.stringify(data));

export function testApi({ wallets, metadata, rpc }) {
  const creates = new Map();
  function actor(req) {
    const remote = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    const forwarded = req.headers['x-forwarded-for'];
    return /^(127\.0\.0\.1|::1)$/.test(remote) && typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim().slice(0, 64)
      : remote;
  }
  return async (req, res) => {
    if (req.url === '/testchain/sandbox-wallet.js' && req.method === 'GET') {
      const script = await readFile(new URL('./sandbox-wallet.js', import.meta.url));
      res
        .writeHead(200, {
          'Content-Type': 'text/javascript',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        })
        .end(script);
      return true;
    }
    if (req.method !== 'POST' || !['/testchain/rpc', '/testchain/demo'].includes(req.url)) return false;
    let rpcId = null;
    try {
      const msg = await body(req);
      rpcId = msg.id ?? null;
      if (req.url.endsWith('/demo')) {
        const secret = /^Bearer ([0-9a-f]{96})$/.exec(req.headers.authorization || '')?.[1];
        if (!secret && msg.method === 'create') {
          const now = Date.now(), ip = actor(req);
          let bucket = creates.get(ip);
          if (!bucket || now - bucket.start >= 600000) creates.set(ip, bucket = {start: now, count: 0});
          if (++bucket.count > 20) { json(res, 429, { error: '测试钱包创建太频繁，请稍后再试。' }); return true; }
          if (creates.size > 1000) for (const [key, value] of creates) if (now - value.start >= 600000) creates.delete(key);
          json(res, 201, await wallets.createDemo());
        } else json(res, 200, { result: await wallets.request(secret, msg) });
      } else {
        if (!Array.isArray(msg.params || []) || msg.jsonrpc !== '2.0') throw Error('无效的 JSON-RPC');
        if (msg.method === 'eth_sendRawTransaction') {
          const signed = Transaction.from(msg.params[0]);
          if (!signed.signature) throw Error('需要钱包签名');
          validateTransfer(signed, metadata);
        } else if (msg.method === 'eth_accounts') {
          json(res, 200, { jsonrpc: '2.0', id: rpcId, result: [] });
          return true;
        } else if (!readMethods.has(msg.method)) throw Error('此本地节点未开放该方法');
        json(res, 200, { jsonrpc: '2.0', id: rpcId, result: await rpc(msg.method, msg.params || []) });
      }
    } catch (e) {
      const message =
        e.shortMessage ||
        (e instanceof SyntaxError ? '无效的 JSON' : String(e.message || '请求失败')).slice(0, 250);
      if (req.url.endsWith('/rpc'))
        json(res, 200, { jsonrpc: '2.0', id: rpcId, error: { code: -32000, message } });
      else json(res, 400, { error: message });
    }
    return true;
  };
}
