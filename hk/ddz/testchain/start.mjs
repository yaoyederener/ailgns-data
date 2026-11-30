import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { createDdzServer } from '../server.mjs';

const useAnubis = process.env.DDZ_CHAIN === 'anubis' || Boolean(process.env.DDZ_ESCROW_ADDRESS);
const stateDir = process.env.DDZ_TEST_STATE || join(homedir(), '.local', 'state', useAnubis ? 'ailgns-ddz-anubis' : 'ailgns-ddz-test');
const port = Number(process.env.DDZ_TEST_PORT || 18767);
const host = process.env.DDZ_HOST || '127.0.0.1';
const publicOrigins = process.env.DDZ_PUBLIC_ORIGINS || process.env.DDZ_PUBLIC_ORIGIN || '';
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid DDZ_TEST_PORT');
await mkdir(stateDir, { recursive: true, mode: 0o700 });
const chain = useAnubis
  ? await (await import('./anubis.mjs')).startAnubisChain({
      escrowAddress: process.env.DDZ_ESCROW_ADDRESS,
      deployBlock: Number(process.env.DDZ_ESCROW_DEPLOY_BLOCK || 0),
      refereeKey: process.env.DDZ_REFEREE_KEY,
      refereeKeyFile: process.env.DDZ_REFEREE_KEY_FILE || join(stateDir, 'referee.key'),
      rpcUrls: process.env.DDZ_RPC_URLS
    })
  : await (await import('./chain.mjs')).startChain({ dir: join(stateDir, 'devnet') });
const server = createDdzServer({ chain, stateDir: join(stateDir, 'rooms'), publicOrigins });
server.once('error', async (err) => {
  console.error(err.message);
  await chain.close();
  process.exitCode = 1;
});
server.listen(port, host, () =>
  console.log((useAnubis ? 'Anubis 斗地主 ' : '测试币斗地主 ') + (publicOrigins ? String(publicOrigins).split(',')[0] : 'http://' + host + ':' + port) + '/index.html#/ddz/room')
);
async function close() {
  server.close(async () => {
    await chain.close();
  });
}
process.once('SIGTERM', close);
process.once('SIGINT', close);
