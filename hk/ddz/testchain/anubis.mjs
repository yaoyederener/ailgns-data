import { Contract, Interface, JsonRpcProvider, Wallet, getAddress, zeroPadValue } from 'ethers';
import { readFile } from 'node:fs/promises';

const ANUBIS_CHAIN_ID = 6714;
const OPERATOR = '0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6';
const DEFAULT_RPCS = [
  'https://rpc.anubispace.org',
  'https://rpc2.anubispace.org',
  'https://rpc3.anubispace.org'
];
const ANUBIS_TOKENS = {
  LGNS: { address: '0x4d1d808a081fdac440703b3765fc61f8028c06b8', decimals: 9 },
  DAI: { address: '0x83fd06f0846d9d90b3016bf670efe2e0b11cde14', decimals: 18 },
  AiLGNS: { address: '0x256edb652db43e721ec6a12b6b51b6967d3bb8cb', decimals: 18 }
};

const ESCROW_ABI = [
  'function referee() view returns (address)',
  'function operator() view returns (address)',
  'function allowedToken(address) view returns (bool)',
  'function state(bytes32 room) view returns (uint8 status, uint8 fundedMask, uint64 expiry)',
  'function terms(bytes32 room) view returns (address token, address[3] players, uint256 baseUnit, uint256 deposit)',
  'function open(bytes32 room, address token, address[3] players, uint256 baseUnit, uint256 deposit, uint64 expiry)',
  'function settle(bytes32 room, uint8 landlord, uint8 winner, uint256 multiplier)',
  'function refund(bytes32 room)',
  'event Opened(bytes32 indexed room, address indexed token, address[3] players, uint256 baseUnit, uint256 deposit, uint64 expiry)',
  'event Funded(bytes32 indexed room, uint8 seat, address indexed player, uint256 deposit)',
  'event Settled(bytes32 indexed room, uint8 landlord, uint8 winner, uint256 multiplier, uint256[3] payouts, uint256 fee)',
  'event Refunded(bytes32 indexed room, uint8 fundedMask)'
];
const ERC20_ABI = [
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)'
];

const escrowIface = new Interface(ESCROW_ABI);
const roomKey = (id) => {
  if (!/^[\da-f]{24}$/.test(id)) throw Error('Invalid room ID');
  return zeroPadValue('0x' + id, 32);
};

async function loadPrivateKey({ refereeKey, refereeKeyFile }) {
  let raw = refereeKey;
  if (!raw && refereeKeyFile) raw = (await readFile(refereeKeyFile, 'utf8')).trim();
  if (!raw) throw Error('Missing DDZ_REFEREE_KEY or DDZ_REFEREE_KEY_FILE');
  if (!raw.startsWith('0x')) raw = '0x' + raw;
  if (!/^0x[0-9a-fA-F]{64}$/.test(raw)) throw Error('Invalid DDZ referee private key');
  return raw;
}

export async function startAnubisChain({
  escrowAddress,
  deployBlock = 0,
  refereeKey = process.env.DDZ_REFEREE_KEY,
  refereeKeyFile = process.env.DDZ_REFEREE_KEY_FILE,
  rpcUrls = process.env.DDZ_RPC_URLS
} = {}) {
  if (!escrowAddress || !/^0x[0-9a-fA-F]{40}$/.test(escrowAddress)) {
    throw Error('Missing or invalid DDZ_ESCROW_ADDRESS');
  }
  const escrowAddr = getAddress(escrowAddress);
  const minBlock = Number.isInteger(Number(deployBlock)) && Number(deployBlock) > 0 ? Number(deployBlock) : 0;
  const urls = (rpcUrls ? String(rpcUrls).split(',') : DEFAULT_RPCS).map((u) => u.trim()).filter(Boolean);
  if (!urls.length) throw Error('No Anubis RPC URLs configured');

  const privKey = await loadPrivateKey({ refereeKey, refereeKeyFile });
  const providers = urls.map((url) => new JsonRpcProvider(url, ANUBIS_CHAIN_ID, { staticNetwork: true }));
  let rpcIndex = 0;

  async function withProvider(fn) {
    let lastErr;
    for (let attempt = 0; attempt < providers.length; attempt++) {
      const idx = (rpcIndex + attempt) % providers.length;
      try {
        const res = await fn(providers[idx]);
        rpcIndex = idx;
        return res;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  const signerFor = (provider) => new Wallet(privKey, provider);
  const escrowFor = (provider, signed = false) =>
    new Contract(escrowAddr, ESCROW_ABI, signed ? signerFor(provider) : provider);

  const refereeAddress = new Wallet(privKey).address;

  // Startup on-chain verification: fail fast on any mismatch.
  await withProvider(async (provider) => {
    const net = await provider.getNetwork();
    if (Number(net.chainId) !== ANUBIS_CHAIN_ID) throw Error('RPC chainId mismatch: ' + net.chainId);
    const escrow = escrowFor(provider, false);
    const [onchainReferee, onchainOperator] = await Promise.all([escrow.referee(), escrow.operator()]);
    if (getAddress(onchainReferee) !== getAddress(refereeAddress)) {
      throw Error('Escrow referee mismatch: expected ' + refereeAddress + ', got ' + onchainReferee);
    }
    if (getAddress(onchainOperator) !== getAddress(OPERATOR)) {
      throw Error('Escrow operator mismatch: expected ' + OPERATOR + ', got ' + onchainOperator);
    }
    for (const [symbol, info] of Object.entries(ANUBIS_TOKENS)) {
      const addr = getAddress(info.address);
      const token = new Contract(addr, ERC20_ABI, provider);
      const [allowed, dec] = await Promise.all([escrow.allowedToken(addr), token.decimals()]);
      if (!allowed) throw Error('Token not allowed in escrow: ' + symbol);
      if (Number(dec) !== info.decimals) throw Error('Token decimals mismatch for ' + symbol);
    }
  });

  const metadata = {
    chainId: ANUBIS_CHAIN_ID,
    chainName: 'Anubis',
    escrow: escrowAddr.toLowerCase(),
    operator: OPERATOR,
    tokens: {
      LGNS: { address: ANUBIS_TOKENS.LGNS.address, decimals: ANUBIS_TOKENS.LGNS.decimals },
      DAI: { address: ANUBIS_TOKENS.DAI.address, decimals: ANUBIS_TOKENS.DAI.decimals },
      AiLGNS: { address: ANUBIS_TOKENS.AiLGNS.address, decimals: ANUBIS_TOKENS.AiLGNS.decimals }
    },
    sandboxWallet: false
  };

  let pending = Promise.resolve();
  const queue = (task) => {
    const next = pending.then(task);
    pending = next.catch(() => {});
    return next;
  };

  // Cache confirmed terminal receipts in memory to avoid redundant eth_getLogs scans.
  const receiptCache = new Map();

  function parseReceiptEvent(receipt, eventName, key) {
    for (const log of receipt.logs || []) {
      if (getAddress(log.address) !== escrowAddr) continue;
      let parsed;
      try { parsed = escrowIface.parseLog(log); } catch { continue; }
      if (!parsed || parsed.name !== eventName) continue;
      if (parsed.args.room.toLowerCase() !== key.toLowerCase()) continue;
      if (eventName === 'Settled') {
        return {
          txHash: receipt.hash,
          receipt: { payouts: Array.from(parsed.args.payouts, String), fee: String(parsed.args.fee) }
        };
      }
      if (eventName === 'Refunded') {
        return { txHash: receipt.hash, fundedMask: Number(parsed.args.fundedMask) };
      }
    }
    return null;
  }

  async function findTerminalLog(provider, eventName, key, latestBlock) {
    const escrow = escrowFor(provider, false);
    const filter = escrow.filters[eventName](key);
    const floor = minBlock > 0 ? minBlock : Math.max(0, latestBlock - 50000);
    const step = 4000;
    for (let to = latestBlock; to >= floor; to -= step + 1) {
      const from = Math.max(floor, to - step);
      const logs = await escrow.queryFilter(filter, from, to);
      if (logs.length) return logs[logs.length - 1];
    }
    return null;
  }

  async function sendTx(methodName, args, key, eventName) {
    return withProvider(async (provider) => {
      const signer = signerFor(provider);
      const escrow = new Contract(escrowAddr, ESCROW_ABI, signer);
      const [nonce, feeData] = await Promise.all([
        provider.getTransactionCount(refereeAddress, 'pending'),
        provider.getFeeData()
      ]);
      const baseGasPrice = feeData.gasPrice ?? 12_000_000_000n;
      const gasPrice = (baseGasPrice * 115n) / 100n;
      const estimated = await escrow[methodName].estimateGas(...args);
      const gasLimit = (estimated * 130n) / 100n + 20_000n;
      const tx = await escrow[methodName](...args, { nonce, gasPrice, gasLimit, type: 0 });
      const receipt = await tx.wait(1, 90_000);
      if (!receipt || receipt.status !== 1) throw Error('Anubis tx failed: ' + tx.hash);
      if (eventName) {
        const parsed = parseReceiptEvent(receipt, eventName, key);
        if (parsed && eventName === 'Settled') {
          receiptCache.set(key, parsed);
        } else if (parsed && eventName === 'Refunded') {
          const t = await escrow.terms(key);
          receiptCache.set(key, {
            txHash: parsed.txHash,
            receipt: {
              payouts: [0, 1, 2].map((i) => String(parsed.fundedMask & (1 << i) ? t.deposit : 0n)),
              fee: '0'
            }
          });
        }
      }
      return { hash: receipt.hash };
    });
  }

  const status = async (id) => {
    const key = roomKey(id);
    return withProvider(async (provider) => {
      const escrow = escrowFor(provider, false);
      const [s, block] = await Promise.all([escrow.state(key), provider.getBlock('latest')]);
      const out = {
        status: Number(s.status),
        fundedMask: Number(s.fundedMask),
        expiry: Number(s.expiry),
        now: Number(block.timestamp)
      };
      if (out.status === 2 || out.status === 3) {
        const cached = receiptCache.get(key);
        if (cached) {
          out.txHash = cached.txHash;
          out.receipt = cached.receipt;
        } else {
          const eventName = out.status === 2 ? 'Settled' : 'Refunded';
          const log = await findTerminalLog(provider, eventName, key, block.number);
          if (log) {
            out.txHash = log.transactionHash;
            if (out.status === 2) {
              out.receipt = { payouts: Array.from(log.args.payouts, String), fee: String(log.args.fee) };
            } else {
              const t = await escrow.terms(key);
              out.receipt = {
                payouts: [0, 1, 2].map((i) => String(out.fundedMask & (1 << i) ? t.deposit : 0n)),
                fee: '0'
              };
            }
            receiptCache.set(key, { txHash: out.txHash, receipt: out.receipt });
          } else {
            const t = await escrow.terms(key);
            if (out.status === 3) {
              out.receipt = {
                payouts: [0, 1, 2].map((i) => String(out.fundedMask & (1 << i) ? t.deposit : 0n)),
                fee: '0'
              };
            }
          }
        }
      }
      return out;
    });
  };

  return {
    metadata,
    status,
    open: (id, symbol, seats, base, collateral, deadline) =>
      queue(async () => {
        const key = roomKey(id);
        const token = metadata.tokens[symbol]?.address;
        if (!token) throw Error('Unknown token: ' + symbol);
        const current = await withProvider(async (provider) => {
          const escrow = escrowFor(provider, false);
          const s = await escrow.state(key);
          if (s.status === 0n) return null;
          const t = await escrow.terms(key);
          return { s, t };
        });
        if (current) {
          const { s, t } = current;
          if (
            getAddress(t.token) !== getAddress(token) ||
            t.baseUnit !== BigInt(base) ||
            t.deposit !== BigInt(collateral) ||
            s.expiry !== BigInt(deadline) ||
            t.players.some((p, i) => getAddress(p) !== getAddress(seats[i]))
          ) {
            throw Error('Conflicting room terms on Anubis');
          }
          return {};
        }
        return sendTx('open', [key, getAddress(token), seats.map(getAddress), BigInt(base), BigInt(collateral), BigInt(deadline)], key, null);
      }),
    settle: (id, landlord, winner, multiplier) =>
      queue(async () => {
        const key = roomKey(id);
        const st = await status(id);
        if (st.status === 2) return { hash: st.txHash || null };
        return sendTx('settle', [key, landlord, winner, BigInt(multiplier)], key, 'Settled');
      }),
    refund: (id) =>
      queue(async () => {
        const key = roomKey(id);
        const st = await status(id);
        if (st.status === 3) return { hash: st.txHash || null };
        return sendTx('refund', [key], key, 'Refunded');
      }),
    async close() {
      await pending;
      for (const p of providers) p.destroy();
    }
  };
}
