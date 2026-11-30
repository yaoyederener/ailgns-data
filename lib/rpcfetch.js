// 🚑 读链统一限时（2026-11-30 晚，站长「扫一遍所有代码，拖慢 / 卡死 / 报错的都优化」）
// 以前服务器读链（fetch 链上节点）都没有时间上限：某个节点偶尔不回话，整个请求就一直挂着，经香港转发要等满 60 秒才断。
// 主站 11-29 改走香港后，所有客户的请求都落在香港一个机房，实测各个接口时不时卡 20～45 秒，都是卡在读链这一步上（接口本身平时不到 1 秒）。
// rpcFetch = fetch + 每次最多等 RPC_WAIT 毫秒。超时会抛错，各处原有的「换下一个节点再试」循环照常接手。
// 两档：rpcFetch（客户等着的查询，RPC_WAIT）；rpcFetchSlow（一次读很多的：团队树批量读算力、定时任务翻日志，RPC_WAIT_SLOW，免得本来慢但能成的被误杀）
// 站长 2026-11-30：「先保证不要报错，再加速，稳定当先」→ 上限放得很宽（15 秒 / 30 秒）：正常读链不到 1 秒，等这么久还没回话的，本来就已经没救了
export const RPC_WAIT = 15000, RPC_WAIT_SLOW = 30000;
function withWait(url, init, ms) {
  let signal;
  try { signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined; } catch (e) { signal = undefined; }
  return fetch(url, signal ? Object.assign({}, init, { signal }) : init);
}
export const rpcFetch = (url, init) => withWait(url, init, RPC_WAIT);
export const rpcFetchSlow = (url, init) => withWait(url, init, RPC_WAIT_SLOW);
