import ganache from 'ganache';
import solc from 'solc';
import { BrowserProvider, Contract, ContractFactory, getAddress, zeroPadValue } from 'ethers';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { makeWallets, testApi } from './wallets.mjs';

const operator = '0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6';
const decimals = { LGNS: 9, DAI: 18, AiLGNS: 18 };
const roomKey = (id) => {
  if (!/^[\da-f]{24}$/.test(id)) throw Error('Invalid local room ID');
  return zeroPadValue('0x' + id, 32);
};

let artifacts;
async function compile() {
  if (artifacts) return artifacts;
  const sources = {};
  for (const name of ['DdzTestEscrow', 'TestToken']) {
    sources[name + '.sol'] = {
      content: await readFile(new URL('./contracts/' + name + '.sol', import.meta.url), 'utf8')
    };
  }
  const settings = {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'shanghai',
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } }
  };
  const out = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources, settings })));
  const failures = (out.errors || []).filter((e) => e.severity === 'error');
  if (failures.length) throw Error(failures.map((e) => e.formattedMessage).join('\n'));
  artifacts = Object.fromEntries(
    Object.keys(sources).map((file) => [file.slice(0, -4), out.contracts[file][file.slice(0, -4)]])
  );
  return artifacts;
}

async function readOrCreateSeed(dir) {
  const path = join(dir, 'seed.local');
  try {
    await writeFile(path, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  const seed = (await readFile(path, 'utf8')).trim();
  if (!/^[0-9a-f]{64}$/.test(seed)) throw Error('Invalid local testchain seed');
  return seed;
}

export async function startChain({ dir }) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const seed = await readOrCreateSeed(dir);
  const contracts = await compile();
  const evm = ganache.provider({
    wallet: { seed, totalAccounts: 1, defaultBalance: 100000 },
    chain: { chainId: 31337, networkId: 31337, hardfork: 'shanghai' },
    logging: { quiet: true },
    database: { dbPath: join(dir, 'blocks') },
    miner: { instamine: 'eager' }
  });
  try {
    const rpc = (method, params = []) => evm.request({ method, params });
    const provider = new BrowserProvider(evm, 31337, { cacheTimeout: -1, pollingInterval: 80 });
    const referee = await provider.getSigner(0);
    const deploy = async (artifact, args) => {
      const f = new ContractFactory(artifact.abi, artifact.evm.bytecode.object, referee);
      const c = await f.deploy(...args);
      await c.waitForDeployment();
      return c.target;
    };
    const manifest = join(dir, 'contracts.json');
    let addresses;
    try {
      addresses = JSON.parse(await readFile(manifest, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      addresses = { tokens: {} };
      for (const [symbol, units] of Object.entries(decimals)) {
        addresses.tokens[symbol] = await deploy(contracts.TestToken, [symbol, units]);
      }
      addresses.escrow = await deploy(contracts.DdzTestEscrow, [operator, Object.values(addresses.tokens)]);
      await writeFile(manifest + '.tmp', JSON.stringify(addresses), { mode: 0o600 });
      await rename(manifest + '.tmp', manifest);
    }
    const escrow = new Contract(addresses.escrow, contracts.DdzTestEscrow.abi, referee);
    if (
      getAddress(await escrow.referee()) !== getAddress(referee.address) ||
      getAddress(await escrow.operator()) !== getAddress(operator)
    )
      throw Error('Local escrow configuration changed');
    const tokens = {};
    const metadata = { chainId: 31337, escrow: escrow.target, operator, tokens: {}, sandboxWallet: true };
    for (const [symbol, units] of Object.entries(decimals)) {
      const asset = new Contract(addresses.tokens[symbol], contracts.TestToken.abi, referee);
      if (
        !(await escrow.allowedToken(asset.target)) ||
        Number(await asset.decimals()) !== units ||
        (await asset.symbol()) !== symbol
      )
        throw Error('Local token configuration changed');
      tokens[symbol] = asset;
      metadata.tokens[symbol] = { address: asset.target, decimals: units };
    }
    let pending = Promise.resolve();
    const queue = (task) => {
      const next = pending.then(task);
      pending = next.catch(() => {});
      return next;
    };
    const wallets = makeWallets({ seed, metadata, referee, provider, rpc, tokens, queue });
    const status = async (id) => {
      const room = roomKey(id);
      const [s, block] = await Promise.all([
        escrow.state(room),
        rpc('eth_getBlockByNumber', ['latest', false])
      ]);
      const out = {
        status: Number(s.status),
        fundedMask: Number(s.fundedMask),
        expiry: Number(s.expiry),
        now: Number(block.timestamp)
      };
      if (out.status === 2 || out.status === 3) {
        const event = out.status === 2 ? 'Settled' : 'Refunded';
        const logs = await escrow.queryFilter(escrow.filters[event](room), 0, 'latest');
        if (logs.length !== 1) throw Error('Missing unique terminal receipt');
        out.txHash = logs[0].transactionHash;
        if (out.status === 2)
          out.receipt = { payouts: Array.from(logs[0].args.payouts, String), fee: String(logs[0].args.fee) };
        else {
          const terms = await escrow.terms(room);
          out.receipt = {
            payouts: [0, 1, 2].map((i) => String(out.fundedMask & (1 << i) ? terms.deposit : 0n)),
            fee: '0'
          };
        }
      }
      return out;
    };
    const hashAfter = async (tx) => ({ hash: (await (await tx).wait()).hash });
    return {
      evm,
      provider,
      metadata,
      wallets,
      status,
      handleRequest: testApi({ wallets, metadata, rpc }),
      open: (id, symbol, seats, base, collateral, deadline) =>
        queue(async () => {
          const key = roomKey(id),
            token = metadata.tokens[symbol]?.address;
          if (!token) throw Error('Unknown local token');
          const s = await escrow.state(key);
          if (s.status === 0n) return hashAfter(escrow.open(key, token, seats, base, collateral, deadline));
          const t = await escrow.terms(key);
          if (
            t.token !== getAddress(token) ||
            t.baseUnit !== BigInt(base) ||
            t.deposit !== BigInt(collateral) ||
            s.expiry !== BigInt(deadline) ||
            t.players.some((p, i) => p !== getAddress(seats[i]))
          )
            throw Error('Conflicting room terms');
          return {};
        }),
      settle: (id, landlord, winner, multiplier) =>
        queue(async () => {
          const key = roomKey(id);
          const s = await escrow.state(key);
          if (s.status === 2n) {
            const [evt] = await escrow.queryFilter(escrow.filters.Settled(key), 0, 'latest');
            if (
              Number(evt.args.landlord) !== landlord ||
              Number(evt.args.winner) !== winner ||
              evt.args.multiplier !== BigInt(multiplier)
            )
              throw Error('Conflicting settled result');
            return { hash: evt.transactionHash };
          }
          return hashAfter(escrow.settle(key, landlord, winner, multiplier));
        }),
      refund: (id) =>
        queue(async () => {
          const key = roomKey(id),
            s = await escrow.state(key);
          if (s.status === 3n) return { hash: (await status(id)).txHash };
          // Eager mining leaves the latest block's timestamp still when the desk is idle.
          if (Number(s.expiry) <= Date.now() / 1000) await rpc('evm_mine');
          return hashAfter(escrow.refund(key));
        }),
      async close() {
        await pending;
        provider.destroy();
        await evm.disconnect();
      }
    };
  } catch (err) {
    await evm.disconnect();
    throw err;
  }
}
