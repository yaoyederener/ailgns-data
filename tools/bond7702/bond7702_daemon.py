#!/usr/bin/env python3
"""AiLGNS 销毁债券 24h 双池自动抢领守护进程（burnBondFixed + burnBond）
安全基线：rpc_http/api_http 物理隔离 + 纯 Relayer EIP-191 鉴权 + 官方 RPC 优先 + 统一 Nonce 管理 + 可恢复窗口状态机 + 40 笔硬顶轮询装箱 + DRY_RUN 隔离。"""
import asyncio
import fcntl
import hashlib
import json
import logging
import os
import secrets
import sqlite3
import time
from typing import Any, Dict, List, Optional, Set, Tuple
import httpx
import rlp
from eth_abi import decode as abi_decode, encode as abi_encode
from eth_account import Account
from eth_account.messages import encode_defunct
from eth_utils import keccak, to_checksum_address
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
log = logging.getLogger("bond7702")
CHAIN_ID = 6714
ZERO_ADDR = "0x0000000000000000000000000000000000000000"
DAI_ADDR = "0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14"
LGNS_ADDR = "0x4D1D808a081FdAc440703b3765FC61f8028C06B8"
BURN_BOND_FIXED = "0x3f403751975e1EB06d95901f7FF246513444E71F"
BURN_BOND = "0x11b10C9827c5B7071E96fcAa143B4e6E86b17c69"
POOL_TARGETS = {0: BURN_BOND_FIXED, 1: BURN_BOND}
LOCAL_HTTP_RPC = os.getenv("ANUBIS_LOCAL_HTTP", "http://127.0.0.1:8557")
OFFICIAL_RPCS = [
  "https://rpc.anubispace.org",
  "https://rpc4.anubispace.org",
  "https://rpc2.anubispace.org",
  "https://rpc3.anubispace.org",
]
API_BASE = os.getenv("BOND7702_API_BASE", "https://ailgns.dev/api/bond-claim").rstrip("/")
RELAYER_KEY = os.getenv("BOND7702_RELAYER_KEY", "").strip()
POOL_ADDR = os.getenv("BOND7702_POOL_ADDR", "").strip().lower()
DELEGATE_ADDR = os.getenv("BOND7702_DELEGATE_ADDR", "").strip().lower()
DRY_RUN = os.getenv("BOND7702_DRY_RUN", "1").strip() != "0"
STATE_DB = os.getenv("BOND7702_STATE_DB", "/opt/bond7702/bond7702_dryrun.db" if DRY_RUN else "/opt/bond7702/bond7702_state.db")
FIXED_DEFAULT_GWEI = int(os.getenv("BOND7702_FIXED_GWEI", "1500"))
BOND_DEFAULT_GWEI = int(os.getenv("BOND7702_BOND_GWEI", "250000"))
BOND_UPLIFT_BPS = int(os.getenv("BOND7702_UPLIFT_BPS", "11000"))
HARD_MAX_GWEI = 1_500_000
MAX_MAINT_GWEI = int(os.getenv("BOND7702_MAX_MAINT_GWEI", "20000"))
SETTLE_GWEI = int(os.getenv("BOND7702_SETTLE_GWEI", "25"))
MIN_CLAIMABLE_LGNS = 50_000_000_000
MAX_TASKS_PER_USER = 5
MAX_TASKS_PER_BATCH = 40
AUTO_CLAIM_MIN_DAI = float(os.getenv("BOND7702_AUTO_CLAIM_MIN_DAI", "5.0"))
# 合约不可逆状态枚举（与 AilgnsBondClaim7702Pool.sol 100% 一致）
STATE_NONE = 0
STATE_STAGED = 1
STATE_FIRED = 2
STATE_ABORTED = 3
STATE_SETTLED = 4
STATE_EXPIRED = 5
TERMINAL_LOCAL_STATUSES = {"reported", "empty", "dry_run"}
BATCH_META_TYPES = [
  "uint8", "uint8", "uint8", "uint8", "uint16", "uint48", "uint48", "uint48", "uint64", "uint64",
  "uint128", "uint128", "uint128", "uint128", "uint32", "uint32", "uint8", "uint8",
]

def sel(sig: str) -> bytes:
  return keccak(text=sig)[:4]
SEL_CLAIM_CAP = bytes.fromhex("440f3da3")
SEL_WIN_SEC = bytes.fromhex("b5fb0640")
SEL_LAST_WIN = bytes.fromhex("f4f9e5b6")
SEL_WIN_CLAIMED = bytes.fromhex("a07fa7a1")
SEL_GET_CLAIMABLE = bytes.fromhex("6f5244b1")
SEL_GET_PRICE = bytes.fromhex("11c9f61d")
SEL_AVAIL_BAL = sel("availableBalance(address)")
SEL_ACTIVE_BATCH = sel("activeBatch(address)")
SEL_INTENT_DONE = sel("intentDoneMask(bytes32)")
SEL_INTENT_SPENT = sel("intentSpent(bytes32)")
SEL_CANCELED = sel("canceledIntent(address,bytes32)")
SEL_MIN_NONCE = sel("minValidNonce(address)")
SEL_FEE_BPS = sel("feeBps()")
SEL_PAUSED = sel("paused()")
SEL_REL_CREDIT = sel("relayerCredit()")
SEL_CLAIM_REL = sel("claimRelayerCredit(address,uint256)")
SEL_STAGE_WIN = sel("stageWindow(uint8,uint256,uint256,((address,uint8,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint8,bytes32,bytes32),uint256[])[])")
SEL_FIRE_WIN = sel("fireWindow(uint8,uint256)")
SEL_SETTLE_WIN = sel("settleWindow(uint8,uint256)")
SEL_FINALIZE_EXP = sel("finalizeExpired(uint8,uint256)")
SEL_BATCH_META = sel("batches(bytes32)")
SEL_BATCH_USERS = sel("getBatchUsers(bytes32)")
USER_SETTLED_TOPIC = "0x" + keccak(text="UserSettled(bytes32,address,uint256,uint256,uint256,uint256)").hex()

def ec(to: str, data: str) -> Tuple[str, Any]:
  return ("eth_call", [{"to": to, "data": data}, "latest"])

def compute_batch_id(pool_id: int, target_window: int) -> bytes:
  return keccak(abi_encode(["uint8", "uint256"], [pool_id, target_window]))

def rlp_uint(n: int) -> bytes:
  if n == 0:
    return b""
  h = hex(n)[2:]
  if len(h) % 2:
    h = "0" + h
  return bytes.fromhex(h)

def sign_eip7702_type4_tx(acct: Account, nonce: int, priority_fee: int, max_fee: int, gas_limit: int, to_addr: str, data: bytes, auth_list: List[Dict[str, Any]], value: int = 0) -> Tuple[str, str]:
  encoded_auths = []
  for a in auth_list:
    encoded_auths.append([
      rlp_uint(int(a["chainId"])),
      bytes.fromhex(str(a["address"]).lower().replace("0x", "")),
      rlp_uint(int(a["nonce"])),
      rlp_uint(int(a["yParity"])),
      rlp_uint(int(a["r"], 16)),
      rlp_uint(int(a["s"], 16)),
    ])
  unsigned_fields = [
    rlp_uint(CHAIN_ID),
    rlp_uint(nonce),
    rlp_uint(priority_fee),
    rlp_uint(max_fee),
    rlp_uint(gas_limit),
    bytes.fromhex(to_addr.lower().replace("0x", "")),
    rlp_uint(value),
    data,
    [],
    encoded_auths,
  ]
  unsigned_payload = b"\x04" + rlp.encode(unsigned_fields)
  sig = acct.unsafe_sign_hash(keccak(unsigned_payload))
  y_parity = sig.v - 27 if sig.v >= 27 else sig.v
  signed_payload = b"\x04" + rlp.encode(unsigned_fields + [rlp_uint(y_parity), rlp_uint(sig.r), rlp_uint(sig.s)])
  tx_hash = "0x" + keccak(signed_payload).hex()
  return "0x" + signed_payload.hex(), tx_hash

def calc_fire_gas_limit(task_count: int, user_count: int) -> int:
  # Anubis 主网区块 GasLimit = 55,000,000；为 40 户 / 40 任务留足 1.7M 动态尾部守
  return min(22_000_000, 1_700_000 + max(1, task_count) * 330_000 + max(1, user_count) * 28_000)

def calc_stage_gas_limit(task_count: int, user_count: int) -> int:
  # 40 户 / 40 任务约 12.9M，上限设 20M 绝不截断公式
  return min(20_000_000, 500_000 + max(1, user_count) * 260_000 + max(1, task_count) * 50_000)

def calc_settle_gas_limit(user_count: int) -> int:
  return min(8_000_000, 300_000 + max(1, user_count) * 120_000)

def _fanout_accepted(results: List[str]) -> bool:
  for r in results:
    rl = r.lower()
    if ":ok" in rl or "already known" in rl or "known transaction" in rl:
      return True
  return False

class RpcPool:

  def __init__(self, rpc_client: httpx.AsyncClient):
    self.client = rpc_client
    self.read_urls = OFFICIAL_RPCS + [LOCAL_HTTP_RPC]
    self.fanout_urls = [LOCAL_HTTP_RPC] + OFFICIAL_RPCS

  async def batch(self, calls: List[Tuple[str, Any]], allow_null: bool = False) -> List[Any]:
    body = [{"jsonrpc": "2.0", "id": i + 1, "method": m, "params": p} for i, (m, p) in enumerate(calls)]
    last_err = None
    for u in self.read_urls:
      try:
        r = await self.client.post(u, json=body, timeout=5.0)
        if r.status_code != 200:
          last_err = f"{u} HTTP {r.status_code}"
          continue
        arr = r.json()
        if not isinstance(arr, list) or len(arr) != len(calls):
          last_err = f"{u} bad len"
          continue
        by_id = {x["id"]: x for x in arr if isinstance(x, dict) and "id" in x}
        out = []
        ok = True
        for i in range(len(calls)):
          it = by_id.get(i + 1)
          if not it or "error" in it or ("result" not in it) or (not allow_null and it.get("result") is None):
            last_err = f"{u} item err: {str(it)[:120]}"
            ok = False
            break
          out.append(it.get("result"))
        if ok:
          return out
      except Exception as e:
        last_err = f"{u}: {e}"
    raise RuntimeError(f"RPC batch failed: {last_err}")

  async def call_one(self, method: str, params: Any, allow_null: bool = False) -> Any:
    return (await self.batch([(method, params)], allow_null=allow_null))[0]

  async def fanout_raw_tx(self, raw_hex: str) -> List[str]:
    async def _send(u: str) -> str:
      try:
        r = await self.client.post(
          u,
          json={"jsonrpc": "2.0", "id": 1, "method": "eth_sendRawTransaction", "params": [raw_hex]},
          timeout=3.5,
        )
        j = r.json()
        return f"{u}:OK" if "result" in j else f"{u}:ERR({(j.get('error') or {}).get('message', '')[:60]})"
      except Exception as e:
        return f"{u}:EXC({str(e)[:40]})"
    return list(await asyncio.gather(*[_send(u) for u in self.fanout_urls]))

  async def get_receipt(self, tx_hash: str) -> Optional[Dict[str, Any]]:
    try:
      rc = await self.call_one("eth_getTransactionReceipt", [tx_hash], allow_null=True)
      if isinstance(rc, dict) and rc.get("blockNumber"):
        return rc
    except Exception:
      pass
    return None

  async def wait_receipt(self, tx_hash: str, timeout_s: float = 25.0) -> Optional[Dict[str, Any]]:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
      rc = await self.get_receipt(tx_hash)
      if rc:
        return rc
      await asyncio.sleep(0.5)
    return None

class LocalStore:
  def __init__(self, path: str):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    self.lock_fp = open(path + ".lock", "w")
    fcntl.flock(self.lock_fp.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    self.conn = sqlite3.connect(path)
    self.conn.execute("PRAGMA journal_mode=WAL")
    self.conn.execute(
      "CREATE TABLE IF NOT EXISTS pending_revokes (user TEXT PRIMARY KEY, intent_key TEXT NOT NULL DEFAULT '', auth_bind_json TEXT NOT NULL DEFAULT '', auth_json TEXT NOT NULL, created_at REAL NOT NULL, attempts INTEGER NOT NULL DEFAULT 0)"
    )
    # 兼容平滑补列
    for ddl in (
      "ALTER TABLE pending_revokes ADD COLUMN intent_key TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE pending_revokes ADD COLUMN auth_bind_json TEXT NOT NULL DEFAULT ''",
    ):
      try:
        self.conn.execute(ddl)
      except Exception:
        pass
    self.conn.execute(
      "CREATE TABLE IF NOT EXISTS window_runs (pool_id INTEGER NOT NULL, window_id INTEGER NOT NULL, status TEXT NOT NULL, data_json TEXT NOT NULL, updated_at REAL NOT NULL, PRIMARY KEY (pool_id, window_id))"
    )
    self.conn.execute("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)")
    self.conn.commit()

  def set_meta(self, k: str, v: str):
    self.conn.execute("INSERT OR REPLACE INTO meta(k, v) VALUES (?, ?)", (k, v))
    self.conn.commit()

  def get_meta(self, k: str, default: str = "") -> str:
    row = self.conn.execute("SELECT v FROM meta WHERE k = ?", (k,)).fetchone()
    return row[0] if row else default

  def ensure_revoke(self, user: str, auth_revoke: Dict[str, Any], auth_bind: Optional[Dict[str, Any]] = None, intent_key: str = ""):
    u = user.lower()
    row = self.conn.execute("SELECT intent_key, auth_json FROM pending_revokes WHERE user = ?", (u,)).fetchone()
    aj = json.dumps(auth_revoke)
    bj = json.dumps(auth_bind) if auth_bind else ""
    if row:
      # 同一解绑授权不重置 attempts，避免每小时无限清零
      if row[1] == aj and (not intent_key or row[0] == intent_key):
        return
      self.conn.execute(
        "UPDATE pending_revokes SET intent_key = ?, auth_bind_json = ?, auth_json = ?, created_at = ?, attempts = 0 WHERE user = ?",
        (intent_key, bj, aj, time.time(), u),
      )
    else:
      self.conn.execute(
        "INSERT OR IGNORE INTO pending_revokes(user, intent_key, auth_bind_json, auth_json, created_at, attempts) VALUES (?, ?, ?, ?, ?, 0)",
        (u, intent_key, bj, aj, time.time()),
      )
    self.conn.commit()

  def list_revokes(self) -> List[Tuple[str, str, Optional[Dict[str, Any]], Dict[str, Any], int]]:
    rows = self.conn.execute(
      "SELECT user, intent_key, auth_bind_json, auth_json, attempts FROM pending_revokes WHERE attempts < 12"
    ).fetchall()
    out = []
    for r in rows:
      ab = json.loads(r[2]) if r[2] else None
      out.append((r[0], r[1], ab, json.loads(r[3]), int(r[4])))
    return out

  def bump_revoke(self, user: str):
    self.conn.execute("UPDATE pending_revokes SET attempts = attempts + 1 WHERE user = ?", (user.lower(),))
    self.conn.commit()

  def del_revoke(self, user: str):
    self.conn.execute("DELETE FROM pending_revokes WHERE user = ?", (user.lower(),))
    self.conn.commit()

  def get_window(self, pool_id: int, window_id: int) -> Optional[Tuple[str, Dict[str, Any]]]:
    row = self.conn.execute(
      "SELECT status, data_json FROM window_runs WHERE pool_id = ? AND window_id = ?", (pool_id, window_id)
    ).fetchone()
    if not row:
      return None
    try:
      return row[0], json.loads(row[1])
    except Exception:
      return row[0], {}

  def save_window(self, pool_id: int, window_id: int, status: str, data: Dict[str, Any]):
    self.conn.execute(
      "INSERT OR REPLACE INTO window_runs(pool_id, window_id, status, data_json, updated_at) VALUES (?, ?, ?, ?, ?)",
      (pool_id, window_id, status, json.dumps(data), time.time()),
    )
    self.conn.commit()

  def list_non_terminal_windows(self) -> List[Tuple[int, int, str, Dict[str, Any]]]:
    rows = self.conn.execute(
      "SELECT pool_id, window_id, status, data_json FROM window_runs WHERE status NOT IN ('reported', 'empty', 'dry_run') ORDER BY window_id ASC, pool_id ASC"
    ).fetchall()
    out = []
    for pid, wid, st, dj in rows:
      try:
        out.append((int(pid), int(wid), str(st), json.loads(dj)))
      except Exception:
        out.append((int(pid), int(wid), str(st), {}))
    return out

class Bond7702Engine:
  def __init__(self):
    if not RELAYER_KEY or not POOL_ADDR or not DELEGATE_ADDR:
      raise RuntimeError("Missing BOND7702_RELAYER_KEY / POOL_ADDR / DELEGATE_ADDR environment variables")
    self.acct = Account.from_key(RELAYER_KEY)
    self.store = LocalStore(STATE_DB)
    inst_id = self.store.get_meta("instance_id", "")
    if not inst_id:
      inst_id = secrets.token_hex(6)
      self.store.set_meta("instance_id", inst_id)
    self.instance_id = inst_id
    # 严格物理分离双 HTTP 客户端：RPC 绝不携带任何 API 鉴权头！
    self.rpc_http = httpx.AsyncClient()
    self.api_http = httpx.AsyncClient()
    self.rpc = RpcPool(self.rpc_http)
    # 惰性在运行中的事件循环内创建 asyncio.Lock，兼容 Python 3.9/3.10+
    self.nonce_lock: Optional[asyncio.Lock] = None
    self.budget_lock: Optional[asyncio.Lock] = None
    self.maint_lock: Optional[asyncio.Lock] = None
    self.in_flight: Set[Tuple[int, int]] = set()
    self.active_window_users: Dict[int, Set[str]] = {}
    self.reserved_relayer_wei: int = 0
    self.local_nonce = -1
    self.last_hb_ts = 0.0
    self.last_rev_pull_ts = 0.0
    self.last_stats_win = int(self.store.get_meta("last_stats_win", "0") or "0")
    self.fixed_gwei_hint = FIXED_DEFAULT_GWEI
    self.bond_gwei_hint = BOND_DEFAULT_GWEI

  def _ensure_locks(self):
    if self.nonce_lock is None:
      self.nonce_lock = asyncio.Lock()
      self.budget_lock = asyncio.Lock()
      self.maint_lock = asyncio.Lock()

  async def api_post(self, payload: Dict[str, Any], timeout: float = 10.0) -> Tuple[int, Dict[str, Any]]:
    raw_body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    action = str(payload.get("action") or "")
    ts_str = str(int(time.time() * 1000))
    body_hash = hashlib.sha256(raw_body.encode("utf-8")).hexdigest()
    msg = f"ailgns-bond7702-auth\n{action}\n{ts_str}\n{body_hash}"
    sig_hex = "0x" + self.acct.sign_message(encode_defunct(text=msg)).signature.hex()
    headers = {"content-type": "application/json", "x-bond-ts": ts_str, "x-bond-sig": sig_hex}
    r = await self.api_http.post(API_BASE, content=raw_body.encode("utf-8"), headers=headers, timeout=timeout)
    try:
      j = r.json()
    except Exception:
      j = {"ok": False, "error": f"non-json HTTP {r.status_code}"}
    return r.status_code, j

  async def _maint_gp(self) -> int:
    try:
      gp = int(await self.rpc.call_one("eth_gasPrice", []), 16)
    except Exception:
      gp = 12 * 10**9
    return min(MAX_MAINT_GWEI * 10**9, max(SETTLE_GWEI * 10**9, int(gp * 1.25)))

  async def _broadcast_signed(
    self,
    build_fn,
    wait_timeout: float = 28.0,
    label: str = "tx",
  ) -> Tuple[str, Optional[Dict[str, Any]], bool]:
    self._ensure_locks()
    async with self.nonce_lock:
      n_hex = await self.rpc.call_one("eth_getTransactionCount", [self.acct.address, "pending"])
      chain_n = int(n_hex, 16)
      use_n = max(chain_n, self.local_nonce) if self.local_nonce >= 0 else chain_n
      raw_hex, tx_hash = build_fn(use_n)
      fanout = await self.rpc.fanout_raw_tx(raw_hex)
      accepted = _fanout_accepted(fanout)
      log.info("Broadcast[%s] nonce=%d tx=%s accepted=%s fanout=%s", label, use_n, tx_hash[:14], accepted, fanout[:2])
      if accepted:
        self.local_nonce = use_n + 1
      else:
        # 全部节点拒绝 -> 立刻重置 local_nonce 按链上 pending 重同步，杜绝空洞
        self.local_nonce = -1
        return tx_hash, None, False
    rc = await self.rpc.wait_receipt(tx_hash, timeout_s=wait_timeout)
    if rc is None:
      async with self.nonce_lock:
        self.local_nonce = -1
    return tx_hash, rc, True

  async def _send_relayer_tx(
    self, to_addr: str, data: bytes, gas_limit: int, gas_price_wei: int, wait_timeout: float = 28.0, label: str = "tx"
  ) -> Tuple[str, Optional[Dict[str, Any]], bool]:
    def _build(nonce: int) -> Tuple[str, str]:
      signed = self.acct.sign_transaction({
        "chainId": CHAIN_ID,
        "nonce": nonce,
        "to": to_checksum_address(to_addr),
        "value": 0,
        "gas": gas_limit,
        "gasPrice": gas_price_wei,
        "data": data,
      })
      return "0x" + signed.raw_transaction.hex(), "0x" + signed.hash.hex()
    return await self._broadcast_signed(_build, wait_timeout=wait_timeout, label=label)

  async def _send_type4_auth_tx(
    self, auth_list: List[Dict[str, Any]], gas_price_wei: int, wait_timeout: float = 20.0, label: str = "type4"
  ) -> Tuple[str, Optional[Dict[str, Any]], bool]:
    gl = 120_000 + 38_000 * len(auth_list)
    def _build(nonce: int) -> Tuple[str, str]:
      return sign_eip7702_type4_tx(
        self.acct, nonce, gas_price_wei, gas_price_wei, gl, self.acct.address, b"", auth_list
      )
    return await self._broadcast_signed(_build, wait_timeout=wait_timeout, label=label)

  def _ingest_revokes(self, revokes: List[Dict[str, Any]]):
    for rv in (revokes or []):
      if not isinstance(rv, dict) or not rv.get("user") or not rv.get("authRevoke"):
        continue
      self.store.ensure_revoke(
        rv["user"],
        rv["authRevoke"],
        auth_bind=rv.get("authBind"),
        intent_key=str(rv.get("intentKey") or ""),
      )

  async def process_revokes(self):
    self._ensure_locks()
    async with self.maint_lock:
      if not DRY_RUN:
        if not self.store.list_revokes() and (time.time() - self.last_rev_pull_ts < 30):
          return
        try:
          code, j = await self.api_post({"action": "list_revokes"}, timeout=6.0)
          if code != 200 or not j.get("ok"):
            return
          live_revs = j.get("revokes") or []
          self._ingest_revokes(live_revs)
          live_users = {str(r.get("user") or "").lower() for r in live_revs if isinstance(r, dict)}
          for u, _, _, _, _ in self.store.list_revokes():
            if u not in live_users:
              self.store.del_revoke(u)
          self.last_rev_pull_ts = time.time()
        except Exception as e:
          log.warning("process_revokes sync err: %s", e)
          return
      items = self.store.list_revokes()
      if not items:
        return
      exp_code = "0xef0100" + DELEGATE_ADDR[2:]
      calls = []
      for u, _, _, _, _ in items:
        calls.append(("eth_getCode", [u, "latest"]))
        calls.append(("eth_getTransactionCount", [u, "latest"]))
      rs = await self.rpc.batch(calls)
      cleaned_notify = []
      todo: List[Tuple[str, str, List[Dict[str, Any]]]] = []
      for idx, (u, ikey, abind, arev, _att) in enumerate(items):
        code = str(rs[idx * 2] or "0x").lower()
        eoa_n = int(rs[idx * 2 + 1], 16)
        if code in ("0x", ""):
          self.store.del_revoke(u)
          cleaned_notify.append({"user": u, "intentKey": ikey})
          continue
        if code != exp_code:
          # 用户已委托至其他合约，不再强行覆写
          self.store.del_revoke(u)
          continue
        rev_n = int(arev["nonce"])
        if eoa_n == rev_n:
          todo.append((u, ikey, [arev]))
        elif abind is not None and int(abind["nonce"]) == eoa_n and rev_n == eoa_n + 1:
          # 已委托钱包续签后未发车即取消：按 EIP-7702 顺序先 bind(N) 推进至 N+1 再 revok
          todo.append((u, ikey, [abind, arev]))
        else:
          # EOA Nonce 已因用户自行发交易变化，旧授权不可再用，避免白烧 Gas
          log.info("Revoke nonce mismatch for %s (chain=%d rev=%d), bumping", u[:10], eoa_n, rev_n)
          self.store.bump_revoke(u)
      if cleaned_notify and not DRY_RUN:
        try:
          await self.api_post({"action": "mark_revoked", "users": cleaned_notify}, timeout=6.0)
        except Exception:
          pass
      if not todo:
        return
      gp = await self._maint_gp()
      if DRY_RUN:
        log.info("[DRY_RUN] Would broadcast %d EIP-7702 revokes @ %d gwei", len(todo), gp // 10**9)
        return
      # 按单笔 Type-4 最多 20 条授权分批广播
      batch_users: List[Tuple[str, str]] = []
      batch_auths: List[Dict[str, Any]] = []
      flushed: List[Tuple[List[Tuple[str, str]], List[Dict[str, Any]]]] = []
      for u, ikey, alist in todo:
        if len(batch_auths) + len(alist) > 20 and batch_auths:
          flushed.append((batch_users, batch_auths))
          batch_users, batch_auths = [], []
        batch_users.append((u, ikey))
        batch_auths.extend(alist)
      if batch_auths:
        flushed.append((batch_users, batch_auths))
      done_notify = []
      for b_users, b_auths in flushed:
        _txh, rc, accepted = await self._send_type4_auth_tx(b_auths, gp, wait_timeout=20.0, label="revoke")
        if not accepted:
          continue
        for u, _ in b_users:
          self.store.bump_revoke(u)
        if rc and int(rc.get("status", "0x0"), 16) == 1:
          c2 = await self.rpc.batch([("eth_getCode", [u, "latest"]) for u, _ in b_users])
          for (u, ikey), ch in zip(b_users, c2):
            if str(ch or "0x").lower() in ("0x", ""):
              self.store.del_revoke(u)
              done_notify.append({"user": u, "intentKey": ikey})
              log.info("Revoked clean EOA: %s", u)
      if done_notify:
        try:
          await self.api_post({"action": "mark_revoked", "users": done_notify}, timeout=6.0)
        except Exception:
          pass

  async def auto_claim_relayer_credit(self):
    if DRY_RUN:
      return
    self._ensure_locks()
    async with self.maint_lock:
      try:
        rc_hex, gp_hex = await self.rpc.batch([
          ec(POOL_ADDR, "0x" + SEL_REL_CREDIT.hex()),
          ("eth_gasPrice", []),
        ])
        credit = int(rc_hex, 16)
        gp = int(gp_hex, 16)
        if credit < int(AUTO_CLAIM_MIN_DAI * 10**18) or gp > 500 * 10**9:
          return
        data = SEL_CLAIM_REL + abi_encode(["address", "uint256"], [self.acct.address, credit])
        txh, rc, _ = await self._send_relayer_tx(POOL_ADDR, data, 150_000, max(25 * 10**9, gp), label="claim_relayer")
        if rc and int(rc.get("status", "0x0"), 16) == 1:
          log.info("Auto-claimed relayerCredit %.4f DAI tx=%s", credit / 1e18, txh)
      except Exception as e:
        log.warning("auto_claim_relayer_credit err: %s", e)

  async def collect_hourly_stats(self, window_id: int):
    if window_id <= self.last_stats_win:
      return
    try:
      target_ts = window_id * 3600
      cur_blk = int(await self.rpc.call_one("eth_blockNumber", []), 16)
      lo, hi = max(1, cur_blk - 400), cur_blk
      while lo < hi:
        mid = (lo + hi) // 2
        ts = int((await self.rpc.call_one("eth_getBlockByNumber", [hex(mid), False]))["timestamp"], 16)
        if ts < target_ts:
          lo = mid + 1
        else:
          hi = mid
      blks = await self.rpc.batch([("eth_getBlockByNumber", [hex(lo + i), True]) for i in range(6)])
      per_pool = {0: {"win_gp": [], "fail": 0, "ok": 0}, 1: {"win_gp": [], "fail": 0, "ok": 0}}
      cands = []
      for blk in blks:
        for tx in (blk.get("transactions") or []):
          to = (tx.get("to") or "").lower()
          if to == BURN_BOND_FIXED.lower():
            cands.append((0, int(tx.get("gasPrice", "0x0"), 16) // 10**9, tx["hash"]))
          elif to == BURN_BOND.lower():
            cands.append((1, int(tx.get("gasPrice", "0x0"), 16) // 10**9, tx["hash"]))
      if cands:
        rcpts = await self.rpc.batch([("eth_getTransactionReceipt", [h]) for _, _, h in cands[:60]], allow_null=True)
        for (pid, gwei, _), rc in zip(cands[:60], rcpts):
          if not isinstance(rc, dict):
            continue
          if int(rc.get("status", "0x0"), 16) == 1:
            per_pool[pid]["ok"] += 1
            per_pool[pid]["win_gp"].append(gwei)
          else:
            per_pool[pid]["fail"] += 1
      stats_out = {"pools": {}}
      for pid, key in ((0, "fixed"), (1, "bond")):
        wg = sorted(per_pool[pid]["win_gp"])
        med = wg[len(wg) // 2] if wg else (FIXED_DEFAULT_GWEI if pid == 0 else BOND_DEFAULT_GWEI)
        mx = wg[-1] if wg else med
        tot = per_pool[pid]["ok"] + per_pool[pid]["fail"]
        fail_pct = round(per_pool[pid]["fail"] / tot * 100, 1) if tot > 0 else (88.0 if pid == 0 else 91.0)
        rec_gwei = max(500 if pid == 0 else 80_000, min(HARD_MAX_GWEI, (med * BOND_UPLIFT_BPS) // 10_000))
        if pid == 0:
          self.fixed_gwei_hint = min(5000, max(500, rec_gwei))
        else:
          self.bond_gwei_hint = min(800_000, max(80_000, rec_gwei))
        stats_out["pools"][key] = {"medWinGwei": med, "maxWinGwei": mx, "retailFailPct": fail_pct, "recommendedGwei": self.fixed_gwei_hint if pid == 0 else self.bond_gwei_hint, "estGasDai": round((self.fixed_gwei_hint if pid == 0 else self.bond_gwei_hint) * 165_000 / 1e9, 3)}
      if not DRY_RUN:
        code, j = await self.api_post({"action": "report_stats", "stats": stats_out}, timeout=6.0)
        if code != 200 or not j.get("ok"):
          log.warning("report_stats non-ok: %s %s", code, j)
          return
      self.last_stats_win = window_id
      self.store.set_meta("last_stats_win", str(window_id))
      log.info("Hourly bond stats win=%d: fixedHint=%dgwei bondHint=%dgwei (DRY_RUN=%s)", window_id, self.fixed_gwei_hint, self.bond_gwei_hint, DRY_RUN)
    except Exception as e:
      log.warning("collect_hourly_stats err: %s", e)

  async def _read_batch_meta_with_ts(self, batch_id: bytes) -> Tuple[Dict[str, int], int]:
    blk, raw_hex = await self.rpc.batch([
      ("eth_getBlockByNumber", ["latest", False]),
      ec(POOL_ADDR, "0x" + (SEL_BATCH_META + batch_id).hex()),
    ])
    node_ts = int(blk["timestamp"], 16)
    vals = abi_decode(
      BATCH_META_TYPES,
      bytes.fromhex(raw_hex[2:]),
    )
    return {
      "state": int(vals[0]), "poolId": int(vals[1]), "userCount": int(vals[2]), "taskCount": int(vals[3]),
      "windowOpenTs": int(vals[5]), "fireDeadline": int(vals[6]), "settleDeadline": int(vals[7]),
      "raceGasPriceWei": int(vals[12]), "winningUsers": int(vals[16]), "claimedTasks": int(vals[17]),
    }, node_ts

  async def _read_batch_meta(self, batch_id: bytes) -> Dict[str, int]:
    bm, _ = await self._read_batch_meta_with_ts(batch_id)
    return bm

  async def _read_batch_and_staged_users(self, batch_id: bytes) -> Optional[Tuple[Dict[str, int], List[str]]]:
    meta_hex, users_hex = await self.rpc.batch([
      ec(POOL_ADDR, "0x" + (SEL_BATCH_META + batch_id).hex()),
      ec(POOL_ADDR, "0x" + (SEL_BATCH_USERS + batch_id).hex()),
    ])
    vals = abi_decode(
      BATCH_META_TYPES,
      bytes.fromhex(meta_hex[2:]),
    )
    bm = {
      "state": int(vals[0]), "poolId": int(vals[1]), "userCount": int(vals[2]), "taskCount": int(vals[3]),
      "windowOpenTs": int(vals[5]), "fireDeadline": int(vals[6]), "settleDeadline": int(vals[7]),
      "raceGasPriceWei": int(vals[12]), "winningUsers": int(vals[16]), "claimedTasks": int(vals[17]),
    }
    (users_arr,) = abi_decode(
      ["(address,bytes32,uint128,uint128,uint128,uint64,uint64,uint128)[]"],
      bytes.fromhex(users_hex[2:]),
    )
    staged = [str(x[0]).lower() for x in users_arr]
    if len(staged) != bm["userCount"]:
      log.warning("staged_users len %d != batch userCount %d, retrying later", len(staged), bm["userCount"])
      return None
    return bm, staged

  async def _find_block_at_ts(self, target_ts: int, cur_blk: int) -> int:
    lo, hi = max(1, cur_blk - 200_000), cur_blk
    while lo < hi:
      mid = (lo + hi) // 2
      blk = await self.rpc.call_one("eth_getBlockByNumber", [hex(mid), False])
      if int(blk["timestamp"], 16) < target_ts:
        lo = mid + 1
      else:
        hi = mid
    return max(1, lo - 20)

  async def _extract_user_settled(
    self, batch_id: bytes, target_window: int, settle_txs: List[str], staged_users: List[str]
  ) -> Tuple[Optional[Dict[str, Tuple[float, float]]], str]:
    batch_topic = "0x" + batch_id.hex()
    settled: Dict[str, Tuple[float, float]] = {}
    confirmed_tx = ""
    def _parse_logs(logs: List[Dict[str, Any]]):
      for lg in (logs or []):
        if str(lg.get("address", "")).lower() != POOL_ADDR:
          continue
        topics = lg.get("topics") or []
        if len(topics) >= 3 and topics[0].lower() == USER_SETTLED_TOPIC and topics[1].lower() == batch_topic:
          u_addr = "0x" + topics[2][-40:].lower()
          clm_raw, chg_wei, _, _ = abi_decode(["uint256", "uint256", "uint256", "uint256"], bytes.fromhex(lg["data"][2:]))
          settled[u_addr] = (round(clm_raw / 1e9, 4), round(chg_wei / 1e18, 4))
    for txh in settle_txs:
      if not txh:
        continue
      rc = await self.rpc.get_receipt(txh)
      if rc and int(rc.get("status", "0x0"), 16) == 1:
        _parse_logs(rc.get("logs") or [])
        if settled or not staged_users:
          confirmed_tx = txh
          break
    if not all(u in settled for u in staged_users):
      cur_blk = int(await self.rpc.call_one("eth_blockNumber", []), 16)
      open_ts = target_window * 3600
      if time.time() - open_ts > 3000:
        from_blk = await self._find_block_at_ts(open_ts, cur_blk)
      else:
        from_blk = max(1, cur_blk - 2000)
      to_blk = min(cur_blk, from_blk + 3000) if time.time() - open_ts > 3000 else cur_blk
      logs = await self.rpc.call_one(
        "eth_getLogs",
        [{"fromBlock": hex(from_blk), "toBlock": hex(to_blk), "address": POOL_ADDR, "topics": [USER_SETTLED_TOPIC, batch_topic]}],
      )
      if isinstance(logs, list) and logs:
        _parse_logs(logs)
        if not confirmed_tx:
          confirmed_tx = str(logs[0].get("transactionHash") or "")
    if not all(u in settled for u in staged_users):
      return None, confirmed_tx
    return settled, confirmed_tx

  async def _finalize_and_report_settled(self, pool_id: int, target_window: int, wdata: Dict[str, Any]) -> bool:
    batch_id = compute_batch_id(pool_id, target_window)
    pair = await self._read_batch_and_staged_users(batch_id)
    if pair is None:
      return False
    bm, staged_users = pair
    if bm["state"] not in (STATE_SETTLED, STATE_EXPIRED):
      return False
    settled_map, conf_tx = await self._extract_user_settled(batch_id, target_window, wdata.get("settleTxs") or [], staged_users)
    if settled_map is None:
      log.warning("UserSettled logs incomplete for pool=%d win=%d, keeping settle_pending", pool_id, target_window)
      return False
    ready_tickets: List[Dict[str, Any]] = wdata.get("readyTickets") or []
    report_items: List[Dict[str, Any]] = list(wdata.get("skippedItems") or [])
    done_rs = []
    if ready_tickets:
      done_rs = await self.rpc.batch(
        [ec(POOL_ADDR, "0x" + SEL_INTENT_DONE.hex() + t["intentKey"][2:]) for t in ready_tickets]
      )
    now_s = int(time.time())
    staged_set = set(staged_users)
    tot_claimed = 0.0
    tot_charged = 0.0
    for t, dm_hex in zip(ready_tickets, done_rs):
      u = t["user"].lower()
      ikey = t["intentKey"]
      offset = int(t["intent"]["indexOffset"])
      dm = int(dm_hex, 16)
      all_idxs = t.get("depositIndices") or []
      done_idxs = [d for d in all_idxs if ((dm >> (d - offset)) & 1) != 0]
      all_done = bool(all_idxs) and all(d in done_idxs for d in all_idxs)
      expired = int(t["intent"]["validUntil"]) <= now_s + 60
      if all_done or expired:
        self.store.ensure_revoke(u, t["authRevoke"], auth_bind=t.get("authBind"), intent_key=ikey)
      if u in staged_set:
        clm_u, chg_u = settled_map[u]
        note = f"第 {target_window} 窗口实领 {clm_u:.2f} LGNS / 扣 {chg_u:.2f} DAI（已完成 {len(done_idxs)}/{len(all_idxs)} 笔）"
      else:
        clm_u, chg_u = 0.0, 0.0
        note = f"第 {target_window} 窗口链上预检跳过（0 扣费，已完成 {len(done_idxs)}/{len(all_idxs)} 笔）"
      tot_claimed += clm_u
      tot_charged += chg_u
      report_items.append({"user": u, "intentKey": ikey, "claimedLgns": clm_u, "chargedDai": chg_u, "doneIndices": done_idxs, "execTx": str(wdata.get("fireTx") or ""), "note": note, "terminalState": "done" if all_done else ("expired" if expired else "active")})
    summary = {
      "stageTx": str(wdata.get("stageTx") or ""), "execTx": str(wdata.get("fireTx") or ""),
      "settleTx": conf_tx or str((wdata.get("settleTxs") or [""])[-1]), "gasPriceGwei": int(wdata.get("fireGpGwei") or 0),
      "users": len(staged_users), "tasks": int(wdata.get("totalTasks") or 0), "claimedLgns": round(tot_claimed, 2), "chargedDai": round(tot_charged, 4),
    }
    payload = {"action": "report_window", "poolId": pool_id, "windowId": target_window, "claimId": str(wdata.get("claimId") or f"bc-{pool_id}-{target_window}-{self.instance_id}"), "results": report_items, "summary": summary}
    wdata["reportPayload"] = payload
    self.store.save_window(pool_id, target_window, "report_pending", wdata)
    return await self._try_deliver_report(pool_id, target_window, wdata)

  async def _try_deliver_report(self, pool_id: int, target_window: int, wdata: Dict[str, Any]) -> bool:
    if DRY_RUN:
      self.store.save_window(pool_id, target_window, "dry_run", wdata)
      return True
    payload = wdata.get("reportPayload")
    if not isinstance(payload, dict):
      return False
    try:
      code, j = await self.api_post(payload, timeout=12.0)
      if code == 200 and j.get("ok"):
        self.store.save_window(pool_id, target_window, "reported", {"summary": payload.get("summary") or {}, "claimId": payload.get("claimId")})
        log.info("Reported window pool=%d win=%d ok (idempotent=%s)", pool_id, target_window, j.get("idempotent", False))
        return True
      log.warning("report_window pool=%d win=%d failed: HTTP %s %s", pool_id, target_window, code, j)
    except Exception as e:
      log.warning("report_window pool=%d win=%d exc: %s", pool_id, target_window, e)
    return False

  async def reconcile_windows(self):
    if DRY_RUN:
      return
    self._ensure_locks()
    async with self.maint_lock:
      pending = self.store.list_non_terminal_windows()
      if not pending:
        return
      now = time.time()
      for pool_id, wid, st, wdata in pending:
        if (pool_id, wid) in self.in_flight:
          continue
        if st in ("report_pending", "no_ready_pending"):
          await self._try_deliver_report(pool_id, wid, wdata)
          continue
        try:
          batch_id = compute_batch_id(pool_id, wid)
          bm, node_ts = await self._read_batch_meta_with_ts(batch_id)
          bst = bm["state"]
          open_ts = wid * 3600
          if bst == STATE_NONE:
            # 仅当本地处于 claimed/staging、同节点最新块时间已过 fireDeadline（杜绝落后
            st_tx = str(wdata.get("stageTx") or "")
            st_ok_onchain = False
            if st_tx:
              rc_st = await self.rpc.get_receipt(st_tx)
              st_ok_onchain = bool(rc_st and int(rc_st.get("status", "0x0"), 16) == 1)
            if st in ("claimed", "staging") and node_ts > open_ts + 20 and not st_ok_onchain:
              wdata["reportPayload"] = {
                "action": "report_window", "poolId": pool_id, "windowId": wid,
                "claimId": str(wdata.get("claimId") or f"bc-{pool_id}-{wid}-{self.instance_id}"),
                "results": list(wdata.get("skippedItems") or []),
                "summary": {"stageTx": st_tx, "users": 0, "tasks": 0, "claimedLgns": 0, "chargedDai": 0, "note": "stage未上链自动释放"},
              }
              self.store.save_window(pool_id, wid, "report_pending", wdata)
              await self._try_deliver_report(pool_id, wid, wdata)
          elif bst == STATE_STAGED:
            if open_ts <= now <= bm["fireDeadline"] - 1 and int(wdata.get("fireGpGwei") or 0) > 0:
              # 崩溃或 stage 回执超时后仍在 15 秒发车窗内：立即补发 fireWindow
              fire_data = SEL_FIRE_WIN + abi_encode(["uint8", "uint256"], [pool_id, wid])
              fire_gp = min(int(wdata["fireGpGwei"]) * 10**9, HARD_MAX_GWEI * 10**9)
              fire_gl = calc_fire_gas_limit(max(1, bm["taskCount"]), max(1, bm["userCount"]))
              ftx, _frc, facc = await self._send_relayer_tx(POOL_ADDR, fire_data, fire_gl, fire_gp, wait_timeout=20.0, label="reconcile_fire")
              if facc:
                wdata["fireTx"] = ftx
                self.store.save_window(pool_id, wid, "settle_pending", wdata)
            elif now > bm["fireDeadline"] + 2:
              # 已过发车窗：主动调用无许可 finalizeExpired 立刻释放用户 activeBatch/reserved
              data = SEL_FINALIZE_EXP + abi_encode(["uint8", "uint256"], [pool_id, wid])
              gp = await self._maint_gp()
              txh, rc, acc = await self._send_relayer_tx(POOL_ADDR, data, calc_settle_gas_limit(max(1, bm["userCount"])), gp, label="finalize_exp")
              if acc:
                wdata.setdefault("settleTxs", []).append(txh)
                self.store.save_window(pool_id, wid, "settle_pending", wdata)
          elif bst in (STATE_FIRED, STATE_ABORTED):
            if now <= bm["settleDeadline"]:
              settle_data = SEL_SETTLE_WIN + abi_encode(["uint8", "uint256"], [pool_id, wid])
              # 先 eth_call 模拟通过再发送，杜绝无谓回滚
              try:
                await self.rpc.call_one("eth_call", [{"from": self.acct.address, "to": POOL_ADDR, "data": "0x" + settle_data.hex()}, "latest"])
                gp = await self._maint_gp()
                txh, rc, acc = await self._send_relayer_tx(POOL_ADDR, settle_data, calc_settle_gas_limit(max(1, bm["userCount"])), gp, label="reconcile_settle")
                if acc:
                  wdata.setdefault("settleTxs", []).append(txh)
                  self.store.save_window(pool_id, wid, "settle_pending", wdata)
              except Exception as e:
                log.info("reconcile settle eth_call skip pool=%d win=%d: %s", pool_id, wid, e)
            else:
              data = SEL_FINALIZE_EXP + abi_encode(["uint8", "uint256"], [pool_id, wid])
              gp = await self._maint_gp()
              txh, rc, acc = await self._send_relayer_tx(POOL_ADDR, data, calc_settle_gas_limit(max(1, bm["userCount"])), gp, label="finalize_exp")
              if acc:
                wdata.setdefault("settleTxs", []).append(txh)
                self.store.save_window(pool_id, wid, "settle_pending", wdata)
          elif bst in (STATE_SETTLED, STATE_EXPIRED):
            await self._finalize_and_report_settled(pool_id, wid, wdata)
        except Exception as e:
          log.warning("reconcile pool=%d win=%d err: %s", pool_id, wid, e)

  async def _archive_no_ready(self, pool_id: int, target_window: int, claim_id: str, wdata: Dict[str, Any], results: List[Dict[str, Any]], note: str = ""):
    summ = {"users": 0, "tasks": 0, "claimedLgns": 0, "chargedDai": 0, "skipped": len(results)}
    if note:
      summ["note"] = note
    wdata["reportPayload"] = {"action": "report_window", "poolId": pool_id, "windowId": target_window, "claimId": claim_id, "results": results, "summary": summ}
    self.store.save_window(pool_id, target_window, "no_ready_pending", wdata)
    await self._try_deliver_report(pool_id, target_window, wdata)

  async def run_pool_window(self, pool_id: int, target_window: int):
    self._ensure_locks()
    key = (pool_id, target_window)
    if key in self.in_flight:
      return
    existing_w = self.store.get_window(pool_id, target_window)
    if existing_w and existing_w[0] in TERMINAL_LOCAL_STATUSES.union({"staging", "staged", "firing", "settle_pending", "report_pending", "no_ready_pending"}):
      return
    self.in_flight.add(key)
    reserved_here = 0
    claimed_users_here: Set[str] = set()
    try:
      open_ts = target_window * 3600
      # DRY_RUN 严格隔离：绝不调用线上 claim_window / report_window，仅做只读 GET 演练
      if DRY_RUN:
        try:
          r = await self.api_http.get(API_BASE, timeout=8.0)
          j = r.json() if r.status_code == 200 else {}
          q_cnt = ((j.get("queues") or {}).get("fixed" if pool_id == 0 else "bond") or {}).get("count", 0)
          log.info("[DRY_RUN] Read-only snapshot pool=%d win=%d queued=%s", pool_id, target_window, q_cnt)
          self.store.save_window(pool_id, target_window, "dry_run", {"queued": q_cnt})
        except Exception as e:
          log.warning("[DRY_RUN] read err: %s", e)
        return
      # 持久化确定性 claimId，确保超时/重试可幂等重入且拒绝异实例双发车
      claim_id = (existing_w[1].get("claimId") if existing_w else None) or f"bc-{pool_id}-{target_window}-{self.instance_id}"
      wdata: Dict[str, Any] = {"claimId": claim_id, "settleTxs": []}
      self.store.save_window(pool_id, target_window, "claimed", wdata)
      code, j = await self.api_post(
        {"action": "claim_window", "poolId": pool_id, "windowId": target_window, "claimId": claim_id},
        timeout=8.0,
      )
      if code != 200 or not j.get("ok"):
        log.info("claim_window pool=%d win=%d declined: HTTP %s %s", pool_id, target_window, code, j.get("error"))
        if j.get("alreadyReported"):
          self.store.save_window(pool_id, target_window, "reported", {"claimId": claim_id})
        return
      # 无论 tickets 是否为空，先同步下发的待解绑列表
      self._ingest_revokes(j.get("revokes") or [])
      tickets = j.get("tickets") or []
      if not tickets:
        self.store.save_window(pool_id, target_window, "empty", {"claimId": claim_id, "count": 0})
        return
      log.info("=== Preparing pool=%d win=%d tickets=%d ===", pool_id, target_window, len(tickets))
      target_bond = POOL_TARGETS[pool_id]
      exp_code = "0xef0100" + DELEGATE_ADDR[2:]
      # 1. 官方 RPC 优先批量预检全部用户（含原生币余额 eth_getBalance）
      calls = [
        ec(POOL_ADDR, "0x" + SEL_FEE_BPS.hex()),
        ec(POOL_ADDR, "0x" + SEL_PAUSED.hex()),
        ec(target_bond, "0x" + SEL_CLAIM_CAP.hex()),
        ec(target_bond, "0x" + SEL_GET_PRICE.hex()),
        ("eth_getBalance", [self.acct.address, "latest"]),
      ]
      for t in tickets:
        u = t["user"].lower()
        up = u[2:].zfill(64)
        ikey = t["intentKey"][2:]
        calls.extend([
          ("eth_getCode", [u, "latest"]),
          ("eth_getTransactionCount", [u, "latest"]),
          ec(POOL_ADDR, "0x" + SEL_AVAIL_BAL.hex() + up),
          ec(POOL_ADDR, "0x" + SEL_ACTIVE_BATCH.hex() + up),
          ec(POOL_ADDR, "0x" + SEL_CANCELED.hex() + up + ikey),
          ec(POOL_ADDR, "0x" + SEL_MIN_NONCE.hex() + up),
          ec(POOL_ADDR, "0x" + SEL_INTENT_DONE.hex() + ikey),
          ec(POOL_ADDR, "0x" + SEL_INTENT_SPENT.hex() + ikey),
        ])
      rs = await self.rpc.batch(calls)
      fee_bps = int(rs[0], 16)
      if int(rs[1], 16) != 0:
        log.warning("Pool paused on-chain, archiving no_ready for win=%d", target_window)
        await self._archive_no_ready(pool_id, target_window, claim_id, wdata, [], note="合约暂停")
        return
      cap = int(rs[2], 16)
      rel_bal_native = int(rs[4], 16)
      hint_gwei = self.fixed_gwei_hint if pool_id == 0 else self.bond_gwei_hint
      candidates: List[Dict[str, Any]] = []
      report_items: List[Dict[str, Any]] = []
      for idx, t in enumerate(tickets):
        b = 5 + idx * 8
        code = str(rs[b] or "0x").lower()
        nonce = int(rs[b + 1], 16)
        avail = int(rs[b + 2], 16)
        act_b = str(rs[b + 3])
        canceled = int(rs[b + 4], 16) != 0
        min_n = int(rs[b + 5], 16)
        done_mask = int(rs[b + 6], 16)
        spent = int(rs[b + 7], 16)
        it = t["intent"]
        u = t["user"].lower()
        ikey = t["intentKey"]
        # 本窗仍有活跃票的用户先清理旧的待解绑任务，避免解绑竞态
        self.store.del_revoke(u)
        if canceled or int(it["intentNonce"]) < min_n:
          if code == exp_code:
            self.store.ensure_revoke(u, t["authRevoke"], auth_bind=t.get("authBind"), intent_key=ikey)
          report_items.append({"user": u, "intentKey": ikey, "note": "链上已取消意图，自动清理", "terminalState": "canceled"})
          continue
        if int(act_b, 16) != 0:
          report_items.append({"user": u, "intentKey": ikey, "note": "当前仍在其他活跃批次中，等待自动释放后下小时重试"})
          continue
        if int(it["maxFeeBps"]) < fee_bps or (fee_bps > 0 and int(it["maxPriceWei"]) == 0):
          report_items.append({"user": u, "intentKey": ikey, "note": "签名费率或价格参数不满足合约要求，已跳过"})
          continue
        # 跨双池本窗进程内去重互斥
        async with self.budget_lock:
          win_set = self.active_window_users.setdefault(target_window, set())
          if u in win_set:
            report_items.append({"user": u, "intentKey": ikey, "note": "同窗口已在另一池锁定批次，本池自动 0 扣费跳过"})
            continue
          win_set.add(u)
          claimed_users_here.add(u)
        offset = int(it["indexOffset"])
        all_idxs = t.get("depositIndices") or []
        pending_idxs = [d for d in all_idxs if ((done_mask >> (d - offset)) & 1) == 0]
        if not pending_idxs:
          if code == exp_code:
            self.store.ensure_revoke(u, t["authRevoke"], auth_bind=t.get("authBind"), intent_key=ikey)
          report_items.append({"user": u, "intentKey": ikey, "doneIndices": all_idxs, "note": "所选债券已全部领完", "terminalState": "done"})
          continue
        # 单户异常隔离 + 全量扫描最多 32 笔 pending_idxs（与 submit 对齐，单户越界或异常绝不拖垮整池）
        try:
          c_rs = await self.rpc.batch([
            ec(target_bond, "0x" + SEL_GET_CLAIMABLE.hex() + u[2:].zfill(64) + format(d, "064x"))
            for d in pending_idxs[:32]
          ])
        except Exception as e:
          log.warning("getClaimable isolated error pool=%d user=%s: %s", pool_id, u[:10], e)
          report_items.append({"user": u, "intentKey": ikey, "note": "本小时链上查询债券可领额异常，自动 0 扣费跳过"})
          continue
        valid_pairs = []
        for d, ch in zip(pending_idxs[:32], c_rs):
          amt = int(ch, 16)
          if amt >= MIN_CLAIMABLE_LGNS and (cap == 0 or amt <= cap):
            valid_pairs.append((d, amt))
        if not valid_pairs:
          report_items.append({"user": u, "intentKey": ikey, "note": "当前无 50~50,000 LGNS 范围内的可领债券，下小时自动续查"})
          continue
        valid_pairs.sort(key=lambda x: x[1], reverse=True)
        picked_all = [d for d, _ in valid_pairs[:MAX_TASKS_PER_USER]]
        # 校验 EIP-7702 绑定/解绑 Nonce 合法性：
        #   - 未绑定：必须 nonce == authBind.nonce
        #   - 已绑定：允许 nonce == authRevoke.nonce（沿用旧绑）或 nonce == au
        bind_n = int(t["authBind"]["nonce"])
        rev_n = int(t["authRevoke"]["nonce"])
        need_bind = (code != exp_code) or (nonce == bind_n)
        if code != exp_code and nonce != bind_n:
          report_items.append({"user": u, "intentKey": ikey, "note": f"钱包 Nonce 已变为 {nonce}（签名时为 {bind_n}），自动 0 扣费跳过"})
          continue
        if code == exp_code and nonce not in (bind_n, rev_n):
          report_items.append({"user": u, "intentKey": ikey, "note": f"钱包 Nonce({nonce}) 与 7702 解绑 Nonce({rev_n}) 偏离，请先恢复纯净 EOA 再续签"})
          continue
        rem_budget = int(it["maxTotalCostWei"]) - spent
        stage_res = min(rem_budget, int(it["maxCostPerWindowWei"]), avail)
        candidates.append({"ticket": t, "picked_pool": picked_all, "picked": [], "done_mask": done_mask, "stage_res": stage_res, "need_bind": need_bind, "max_gp_wei": int(it["maxGasPriceWei"])})
      # 2. 低 Gas 上限过滤（防单户极低 maxGasPriceWei 拖垮全队竞价）
      if candidates:
        max_user_gp = max(x["max_gp_wei"] for x in candidates)
        batch_target_gp = min(hint_gwei * 10**9, max_user_gp, HARD_MAX_GWEI * 10**9)
        gp_floor = (batch_target_gp * 80) // 100
        kept = []
        for x in candidates:
          if x["max_gp_wei"] < gp_floor:
            report_items.append({"user": x["ticket"]["user"].lower(), "intentKey": x["ticket"]["intentKey"], "note": f"签名 Gas 上限({x['max_gp_wei']//10**9} gwei)低于本小时目标竞价 80%({gp_floor//10**9} gwei)，自动 0 扣费跳过"})
          else:
            kept.append(x)
        candidates = kept
      # 3. 二次校验可用预留能否覆盖实际 batch 竞价，再按公平轮询严格裁剪至 MAX_TASKS_PER_BATCH=40 硬顶
      ready: List[Dict[str, Any]] = []
      fire_gp_wei = 0
      if candidates:
        fire_gp_wei = min(
          hint_gwei * 10**9,
          min(x["max_gp_wei"] for x in candidates),
          HARD_MAX_GWEI * 10**9,
        )
        min_stage_gp_wei = max(12 * 10**9, (fire_gp_wei * 80) // 100)
        min_viable = 210_000 * min_stage_gp_wei
        viable = []
        for x in candidates:
          if x["stage_res"] < min_viable:
            report_items.append({"user": x["ticket"]["user"].lower(), "intentKey": x["ticket"]["intentKey"], "note": "可用押金或剩余预算不足以覆盖本小时发车最低门槛，自动 0 扣费跳过"})
          else:
            viable.append(x)
        # 公平轮询装箱：先保证每户至少分 1 笔，再按入队 FIFO 顺序补满至全批 40 笔硬顶
        total_packed = 0
        for round_idx in range(MAX_TASKS_PER_USER):
          if total_packed >= MAX_TASKS_PER_BATCH:
            break
          for x in viable:
            if total_packed >= MAX_TASKS_PER_BATCH:
              break
            if round_idx < len(x["picked_pool"]):
              x["picked"].append(x["picked_pool"][round_idx])
              total_packed += 1
        for x in viable:
          if x["picked"]:
            ready.append(x)
          else:
            report_items.append({"user": x["ticket"]["user"].lower(), "intentKey": x["ticket"]["intentKey"], "note": "本小时全批 40 笔任务席位已装满，下小时优先续排（0 扣费）"})
      # 4. 跨双池共享原生币余额预算锁：按真实任务数裁员并预留备付，绝不超支
      total_tasks = 0
      if ready:
        async with self.budget_lock:
          avail_rel = max(0, rel_bal_native - self.reserved_relayer_wei)
          while ready:
            total_tasks = sum(len(x["picked"]) for x in ready)
            assert total_tasks <= MAX_TASKS_PER_BATCH
            need_bal = (
              calc_fire_gas_limit(total_tasks, len(ready)) * fire_gp_wei
              + calc_stage_gas_limit(total_tasks, len(ready)) * (MAX_MAINT_GWEI * 10**9)
              + calc_settle_gas_limit(len(ready)) * (MAX_MAINT_GWEI * 10**9)
              + 500_000 * (MAX_MAINT_GWEI * 10**9)
              + 2 * 10**18
            )
            if avail_rel >= need_bal:
              self.reserved_relayer_wei += need_bal
              reserved_here = need_bal
              break
            dropped = ready.pop()
            report_items.append({"user": dropped["ticket"]["user"].lower(), "intentKey": dropped["ticket"]["intentKey"], "note": "中继本小时备付余额缩容，下小时自动重试（0 扣费）"})
      if not ready:
        await self._archive_no_ready(pool_id, target_window, claim_id, wdata, report_items)
        return
      # 重新按最终裁员后的名单锁定发车价与 stage 最低气价
      fire_gp_wei = min(hint_gwei * 10**9, min(x["max_gp_wei"] for x in ready), HARD_MAX_GWEI * 10**9)
      min_stage_gp_wei = max(12 * 10**9, (fire_gp_wei * 80) // 100)
      # 5. 等待至 :59:17 开始低气价 EIP-7702 绑定与 stageWindow
      while time.time() < open_ts - 43:
        await asyncio.sleep(0.25)
      # 仅基于最终定稿名单生成 bind_auths，逐批校验回执与链上 code
      bind_items = [x for x in ready if x["need_bind"]]
      if bind_items:
        mgp = await self._maint_gp()
        for off in range(0, len(bind_items), 20):
          chunk = bind_items[off:off + 20]
          _bh, brc, bacc = await self._send_type4_auth_tx([x["ticket"]["authBind"] for x in chunk], mgp, wait_timeout=18.0, label=f"bind_p{pool_id}")
          if not bacc or not brc or int(brc.get("status", "0x0"), 16) != 1:
            log.warning("bind chunk unconfirmed pool=%d win=%d", pool_id, target_window)
        # 绑定后统一链上核验 code == exp_code，剔除绑定失败用户，绝不带坏单进 stageWindow
        code_rs = await self.rpc.batch([("eth_getCode", [x["ticket"]["user"].lower(), "latest"]) for x in ready])
        verified_ready = []
        for x, c_hex in zip(ready, code_rs):
          if str(c_hex or "0x").lower() == exp_code:
            verified_ready.append(x)
          else:
            report_items.append({"user": x["ticket"]["user"].lower(), "intentKey": x["ticket"]["intentKey"], "note": "7702 预绑定未生效（可能 Nonce 变动），自动 0 扣费跳过"})
        ready = verified_ready
      if not ready:
        await self._archive_no_ready(pool_id, target_window, claim_id, wdata, report_items)
        return
      # 最终断言编码任务数与预算任务数完全一致且 <= 40
      total_tasks = sum(len(x["picked"]) for x in ready)
      assert 0 < total_tasks <= MAX_TASKS_PER_BATCH
      fire_gp_wei = min(hint_gwei * 10**9, min(x["max_gp_wei"] for x in ready), HARD_MAX_GWEI * 10**9)
      min_stage_gp_wei = max(12 * 10**9, (fire_gp_wei * 80) // 100)
      order_tuples = []
      for x in ready:
        it = x["ticket"]["intent"]
        order_tuples.append((
          (
            to_checksum_address(it["user"]), int(it["poolId"]), int(it["indexOffset"]), int(it["depositMask"]),
            int(it["validUntil"]), int(it["maxGasPriceWei"]), int(it["maxCostPerWindowWei"]),
            int(it["maxTotalCostWei"]), int(it["maxAbortCostWei"]), int(it["maxPriceWei"]),
            int(it["maxFeeBps"]), int(it["intentNonce"]), int(it["v"]),
            bytes.fromhex(it["r"][2:]), bytes.fromhex(it["s"][2:]),
          ),
          x["picked"],
        ))
      assert sum(len(t[1]) for t in order_tuples) == total_tasks
      wdata.update({"readyTickets": [x["ticket"] for x in ready], "skippedItems": report_items, "totalTasks": total_tasks, "fireGpGwei": fire_gp_wei // 10**9})
      # 广播 stageWindow 前先落非终态 staging，崩溃后 reconcile_windows 可无缝接管
      self.store.save_window(pool_id, target_window, "staging", wdata)
      stage_data = SEL_STAGE_WIN + abi_encode(
        ["uint8", "uint256", "uint256", "((address,uint8,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint8,bytes32,bytes32),uint256[])[]"],
        [pool_id, target_window, min_stage_gp_wei, order_tuples],
      )
      sgp = await self._maint_gp()
      st_hash, st_rc, st_acc = await self._send_relayer_tx(
        POOL_ADDR, stage_data, calc_stage_gas_limit(total_tasks, len(ready)), sgp, wait_timeout=26.0, label=f"stage_p{pool_id}"
      )
      wdata["stageTx"] = st_hash
      if not st_acc or not st_rc or int(st_rc.get("status", "0x0"), 16) != 1:
        # 严禁落终态！保留 staging 交由 reconcile_windows 核查链上批次状态决定补发或释放
        log.error("stageWindow unconfirmed pool=%d win=%d tx=%s (kept staging for reconcile)", pool_id, target_window, st_hash)
        self.store.save_window(pool_id, target_window, "staging", wdata)
        return
      self.store.save_window(pool_id, target_window, "staged", wdata)
      # 6. 精准卡点广播 68 字节超轻 fireWindow：涡轮池（高气价）优先于 :00:00 前 0.35s 拿
      fire_lead = 0.35 if pool_id == 1 else 0.10
      while time.time() < open_ts - fire_lead:
        await asyncio.sleep(0.05)
      self.store.save_window(pool_id, target_window, "firing", wdata)
      fire_data = SEL_FIRE_WIN + abi_encode(["uint8", "uint256"], [pool_id, target_window])
      fire_gl = calc_fire_gas_limit(total_tasks, len(ready))
      fire_tx = ""
      fire_rc = None
      try:
        fire_tx, fire_rc, _ = await self._send_relayer_tx(POOL_ADDR, fire_data, fire_gl, fire_gp_wei, wait_timeout=28.0, label=f"fire_p{pool_id}")
        wdata["fireTx"] = fire_tx
        if not fire_rc or int(fire_rc.get("status", "0x0"), 16) != 1:
          if time.time() <= open_ts + 12:
            await asyncio.sleep(0.6)
            fire_tx2, fire_rc2, acc2 = await self._send_relayer_tx(POOL_ADDR, fire_data, fire_gl, fire_gp_wei, wait_timeout=28.0, label=f"fire2_p{pool_id}")
            if acc2:
              fire_tx, fire_rc = fire_tx2, fire_rc2
              wdata["fireTx"] = fire_tx
      except Exception as e:
        log.error("fireWindow exc pool=%d win=%d: %s", pool_id, target_window, e)
      # 7. 进入 settle_pending 并立即尝试结算（最多 5 次，每次独立 try/except + 核对链上批次态）
      self.store.save_window(pool_id, target_window, "settle_pending", wdata)
      batch_id = compute_batch_id(pool_id, target_window)
      settle_data = SEL_SETTLE_WIN + abi_encode(["uint8", "uint256"], [pool_id, target_window])
      settled_onchain = False
      for attempt in range(5):
        try:
          bm = await self._read_batch_meta(batch_id)
          if bm["state"] in (STATE_SETTLED, STATE_EXPIRED):
            settled_onchain = True
            break
          if bm["state"] not in (STATE_FIRED, STATE_ABORTED):
            # 可能尚在打包中，稍等再查
            await asyncio.sleep(2.5)
            continue
          st_gp = await self._maint_gp()
          s_tx, s_rc, s_acc = await self._send_relayer_tx(
            POOL_ADDR, settle_data, calc_settle_gas_limit(len(ready)), st_gp, wait_timeout=25.0, label=f"settle_p{pool_id}"
          )
          if s_acc:
            wdata.setdefault("settleTxs", []).append(s_tx)
            self.store.save_window(pool_id, target_window, "settle_pending", wdata)
          if s_rc and int(s_rc.get("status", "0x0"), 16) == 1:
            settled_onchain = True
            break
        except Exception as e:
          log.warning("settle attempt %d pool=%d win=%d err: %s", attempt + 1, pool_id, target_window, e)
        await asyncio.sleep(3.0)
      if not settled_onchain:
        # 最后再查一次链上状态（覆盖回执超时但已打包场景）
        try:
          bm2 = await self._read_batch_meta(batch_id)
          settled_onchain = bm2["state"] in (STATE_SETTLED, STATE_EXPIRED)
        except Exception:
          pass
      if settled_onchain:
        await self._finalize_and_report_settled(pool_id, target_window, wdata)
      else:
        log.warning("Batch pool=%d win=%d not yet settled on-chain; kept settle_pending for reconcile_windows()", pool_id, target_window)
    finally:
      self.in_flight.discard(key)
      if reserved_here > 0 or claimed_users_here:
        async with self.budget_lock:
          self.reserved_relayer_wei = max(0, self.reserved_relayer_wei - reserved_here)
          wset = self.active_window_users.get(target_window)
          if wset:
            wset.difference_update(claimed_users_here)
            if not wset:
              self.active_window_users.pop(target_window, None)

  async def send_heartbeat(self):
    if DRY_RUN or (time.time() - self.last_hb_ts < 60):
      return
    try:
      bal_hex = await self.rpc.call_one("eth_getBalance", [self.acct.address, "latest"])
      hb = {"dryRun": DRY_RUN, "relayer": self.acct.address, "relayerDai": round(int(bal_hex, 16) / 1e18, 2), "fixedGweiHint": self.fixed_gwei_hint, "bondGweiHint": self.bond_gwei_hint, "pendingRevokes": len(self.store.list_revokes()), "pendingWindows": len(self.store.list_non_terminal_windows())}
      code, j = await self.api_post({"action": "report_heartbeat", "hb": hb}, timeout=6.0)
      if code == 200 and j.get("ok"):
        self.last_hb_ts = time.time()
    except Exception as e:
      log.warning("heartbeat err: %s", e)

  async def loop(self):
    self._ensure_locks()
    log.info("Bond7702Engine started | DRY_RUN=%s | relayer=%s | pool=%s | instance=%s", DRY_RUN, self.acct.address, POOL_ADDR, self.instance_id)
    # 启动立即对账恢复未终态窗口与待投递战报
    await self.reconcile_windows()
    while True:
      try:
        now = time.time()
        sec_in_hr = now % 3600
        cur_win = int(now // 3600)
        next_win = cur_win + 1
        # :59:08 .. :59:50 -> 非阻塞独立派发两池（涡轮池先启，任一池瞬时失败下一轮 2s 立即重试不被另一池阻塞）
        if 3548 <= sec_in_hr <= 3592:
          for pid, delay in ((1, 0.0), (0, 0.15)):
            if (pid, next_win) in self.in_flight:
              continue
            ex = self.store.get_window(pid, next_win)
            if ex and ex[0] in TERMINAL_LOCAL_STATUSES.union({"staging", "staged", "firing", "settle_pending", "report_pending", "no_ready_pending"}):
              continue
            if delay > 0:
              await asyncio.sleep(delay)
            task = asyncio.create_task(self.run_pool_window(pid, next_win))
            task.add_done_callback(lambda t, p=pid: t.exception() and log.error("Pool %d task failed: %s", p, t.exception()) if not t.cancelled() else None)
        # :01:15 .. :03:00 -> 采集上小时链上真实成交气价统计
        elif 75 <= sec_in_hr <= 180 and cur_win > self.last_stats_win:
          await self.collect_hourly_stats(cur_win)
        # :58:00 之前才执行空闲维护与对账，确保绝不阻塞 :59:08 发车窗口！
        elif sec_in_hr < 3480 and not self.in_flight:
          await self.reconcile_windows()
          await self.process_revokes()
          await self.auto_claim_relayer_credit()
          await self.send_heartbeat()
      except Exception as e:
        log.exception("Main loop error: %s", e)
      await asyncio.sleep(2.0)

if __name__ == "__main__":
  asyncio.run(Bond7702Engine().loop())
