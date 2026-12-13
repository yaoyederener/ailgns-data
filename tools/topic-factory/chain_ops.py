# -*- coding: utf-8 -*-
"""
Anubis Chain (6714) multi-RPC quorum client, pinned archive block lookup,
write-ahead signed transaction sender (with rawTx persistence & rebroadcast),
strict ABI decoder, and /api/topics sync for AilgnsTopicMarkets.
"""
import contextlib
import fcntl
import functools
import inspect
import json
import os
from pathlib import Path
import re
import secrets
import time
import urllib.request
from typing import Any, Callable, Dict, List, Optional, Tuple

from eth_abi import encode
from eth_account import Account
from eth_account.messages import encode_defunct
from eth_utils import keccak, to_checksum_address

CHAIN_ID = 6714
TOPIC_CONTRACT = to_checksum_address("0xa5cadd70dca00c5a91631d4550b1ca6234019314")
DAI = to_checksum_address("0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14")
AILGNS = to_checksum_address("0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB")
LGNS = to_checksum_address("0x4D1D808a081FdAc440703b3765FC61f8028C06B8")
AIL_PAIR = to_checksum_address("0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0")
LGNS_PAIR = to_checksum_address("0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0")


class RpcRevertError(Exception):
    """Raised for EVM execution reverts reported by RPC."""


class PreflightRevertError(RpcRevertError):
    """Raised ONLY when quorum preflight simulation (eth_call) reverts BEFORE signing."""


class PreflightFeeCapError(Exception):
    """Raised ONLY BEFORE signing when estimated gas limit or tx fee exceeds configured safety caps."""


def _build_rpcs() -> List[str]:
    raw = [
        os.environ.get("ANUBIS_RPC", "").strip() or "https://rpc.ailgns.dev",
        "https://rpc.anubispace.org",
        "https://rpc2.anubispace.org",
        "https://rpc3.anubispace.org",
    ]
    out: List[str] = []
    for u in raw:
        if u and u not in out:
            out.append(u)
    return out


RPCS = _build_rpcs()
QUORUM_MIN = int(os.environ.get("RPC_QUORUM_MIN", "2"))
MAX_GAS_PRICE_WEI = int(os.environ.get("MAX_GAS_PRICE_WEI", str(50 * 10**9)))  # 50 gwei hard cap
MAX_GAS_LIMIT = int(os.environ.get("MAX_GAS_LIMIT", "1500000"))
MAX_TX_FEE_WEI = int(os.environ.get("MAX_TX_FEE_WEI", str(5 * 10**16)))  # 0.05 DAI max per tx
FINALITY_CONFIRMATIONS = max(2, int(os.environ.get("FINALITY_CONFIRMATIONS", "2")))
API_URL = os.environ.get("TOPICS_API_URL", "https://ailgns.dev/api/topics").strip()
DEPLOY_BLOCK = 21519307

SEL_MARKETS_COUNT = "0x1e8b5708"
SEL_GET_MARKET = "0xeb44fdd3"
SEL_GET_PAGE = "0x4cf6ad48"
SEL_CLAIMABLE_OF = "0x9e71d4d0"
SEL_CREATE_MARKET = "0x3e615a8e"
SEL_RESOLVE_MARKET = "0xd5220b62"
SEL_REFUND_EXPIRED = "0x1402b17a"
SEL_CLAIM_FOR = "0x10ee3f00"
SEL_CLAIM_MANY_FOR = "0xbe1987f8"
SEL_GET_RESERVES = "0x0902f1ac"
SEL_BALANCE_OF = "0x70a08231"
SEL_ALLOWANCE = "0xdd62ed3e"
SEL_APPROVE = "0x095ea7b3"
TOPIC_MARKET_CREATED = "0x958b35c279312bfb47ed0a15704b3ecef459a48b58a4cc91cd23a4caa2b104fb"
TOPIC_BET_PLACED = "0x1faf624c13819091a75aa5abee6c43a2226da9b9475e62bdfc87bef2889b5096"

# Micro-seed config per token: (symbol, decimals, seed_each_wei, min_balance_to_seed_wei)
TOKEN_META = {
    DAI.lower(): ("DAI", 18, 2 * 10**18, 6 * 10**18),
    AILGNS.lower(): ("AiLGNS", 18, 2 * 10**15, 5 * 10**15),
    LGNS.lower(): ("LGNS", 9, 15 * 10**9, 40 * 10**9),
}


def canonical_json(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def keccak_hex(text: str) -> str:
    return "0x" + keccak(text=text).hex()


def compute_topic_hash_v2(meta: Dict[str, Any]) -> str:
    core = {
        "v": 2,
        "cat": meta.get("cat", ""),
        "title": meta.get("title", ""),
        "titleEn": meta.get("titleEn", ""),
        "titleKo": meta.get("titleKo", ""),
        "rule": meta.get("rule", ""),
        "ruleEn": meta.get("ruleEn", ""),
        "ruleKo": meta.get("ruleKo", ""),
        "yesLabel": meta.get("yesLabel", ""),
        "noLabel": meta.get("noLabel", ""),
        "sourceLabel": meta.get("sourceLabel", ""),
        "sourceUrl": meta.get("sourceUrl", ""),
        "resolveTime": int(meta.get("resolveTime", 0)),
        "spec": meta.get("spec", {}),
    }
    return keccak_hex(canonical_json(core))


def compute_proof_hash(proof_core: Dict[str, Any]) -> str:
    core = {
        "actualValue": str(proof_core.get("actualValue", "")),
        "summary": str(proof_core.get("summary", "")),
        "sourceUrl": str(proof_core.get("sourceUrl", "")),
        "verifiedAt": int(proof_core.get("verifiedAt", 0)),
    }
    return keccak_hex(canonical_json(core))


HEX64_RE = re.compile(r"\A0x[0-9a-fA-F]{64}\Z")


def _normalize_bytes32(h: Any, label: str) -> str:
    if not isinstance(h, str) or not HEX64_RE.fullmatch(h):
        raise ValueError(f"Invalid {label}: expected 0x + 64 hex chars, got {h!r}")
    return h.lower()


def _require_sync_callback(cb: Any, name: str, arity: Optional[int] = None) -> None:
    if not callable(cb):
        raise ValueError(f"{name} must be callable")
    cur = cb
    seen_ids = set()
    while cur is not None and id(cur) not in seen_ids:
        seen_ids.add(id(cur))
        targets = [cur]
        call_attr = getattr(cur, "__call__", None)
        if call_attr is not None and call_attr is not cur:
            targets.append(call_attr)
        for fn in targets:
            if (
                inspect.iscoroutinefunction(fn)
                or inspect.isgeneratorfunction(fn)
                or inspect.isasyncgenfunction(fn)
            ):
                raise ValueError(f"{name} must be a synchronous non-generator callable")
        if isinstance(cur, functools.partial):
            cur = cur.func
        else:
            break
    if arity is not None:
        try:
            inspect.signature(cb).bind(*([None] * int(arity)))
        except (TypeError, ValueError) as e:
            raise ValueError(f"{name} does not accept {arity} positional args: {e}") from e


def _invoke_sync_void(cb: Any, name: str, *args: Any) -> None:
    """Invoke a mandatory synchronous void callback; rejects generators, async functions/callables, and any non-None return."""
    _require_sync_callback(cb, name, arity=len(args))
    res = cb(*args)
    if res is not None:
        if hasattr(res, "close") and callable(res.close):
            try:
                res.close()
            except Exception:
                pass
        raise ValueError(f"{name} must return None synchronously (got {type(res).__name__})")


def _quorum_threshold(min_agree: int = QUORUM_MIN) -> int:
    """Strict majority threshold over all configured RPC endpoints (e.g. 3-of-4 for 4 RPCs)."""
    return max(2, int(min_agree), (len(RPCS) // 2) + 1)


def _is_revert_rpc_err(err: Any) -> bool:
    if not isinstance(err, dict):
        return False
    if err.get("code") == 3:
        return True
    msg = str(err.get("message", "")).lower()
    if "execution reverted" in msg or "vm execution error" in msg or msg.startswith("revert"):
        return True
    return False


def _rpc_single(url: str, method: str, params: list, timeout: int = 18) -> Any:
    payload = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json", "User-Agent": "ailgns-topic-factory/4.0"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        res = json.loads(r.read().decode("utf-8"))
    if not isinstance(res, dict):
        raise RuntimeError(f"Malformed JSON-RPC object ({url})")
    if "error" in res:
        err = res["error"]
        if _is_revert_rpc_err(err):
            raise RpcRevertError(f"RPC revert ({url}): {err}")
        raise RuntimeError(f"RPC error ({url}): {err}")
    if "result" not in res:
        raise RuntimeError(f"RPC missing result ({url})")
    return res["result"]


def rpc_call(method: str, params: list, timeout: int = 18) -> Any:
    """Single-endpoint fallback call (used for gas estimation / broadcast / scouting)."""
    last_err = None
    for url in RPCS:
        try:
            return _rpc_single(url, method, params, timeout=timeout)
        except Exception as e:
            last_err = e
            continue
    raise RuntimeError(f"All RPCs failed for {method}: {last_err}")


def rpc_call_quorum(
    method: str,
    params: list,
    min_agree: int = QUORUM_MIN,
    timeout: int = 18,
    normalize: Optional[Callable[[Any], Any]] = None,
) -> Any:
    """
    Fail-closed strict-majority quorum read across ALL configured independent RPC endpoints.
    - Queries every configured RPC; accepts a result ONLY when its canonical bucket holds
      at least max(2, min_agree, len(RPCS)//2 + 1) votes AND strictly exceeds every other bucket.
    - Single-endpoint reverts NEVER poison the quorum; RpcRevertError is raised ONLY when
      a strict majority of independent endpoints agree the call reverted.
    """
    req_agree = _quorum_threshold(min_agree)
    if len(RPCS) < req_agree:
        raise RuntimeError(f"Insufficient RPC endpoints ({len(RPCS)}) for strict-majority quorum {req_agree}")

    buckets: Dict[str, List[Any]] = {}
    reverts: List[str] = []
    errors: List[str] = []
    for url in RPCS:
        try:
            raw = _rpc_single(url, method, params, timeout=timeout)
            val = normalize(raw) if normalize else raw
            key = canonical_json(val)
            buckets.setdefault(key, []).append(val)
        except RpcRevertError as exc:
            reverts.append(f"{url}: {exc}")
        except Exception as e:
            errors.append(f"{url}: {e}")

    ranked = sorted(buckets.values(), key=len, reverse=True)
    if ranked:
        top = ranked[0]
        second_len = len(ranked[1]) if len(ranked) > 1 else 0
        if len(top) >= req_agree and len(top) > second_len and len(top) > len(reverts):
            return top[0]
    if len(reverts) >= req_agree and (not ranked or len(reverts) > len(ranked[0])):
        raise RpcRevertError(f"Quorum revert ({len(reverts)}/{len(RPCS)}) for {method}: {reverts[:2]}")
    raise RuntimeError(
        f"RPC strict-majority quorum ({req_agree}/{len(RPCS)}) failed for {method}: "
        f"buckets={[len(b) for b in ranked]} reverts={len(reverts)} errors={errors[:3]}"
    )


def _norm_block_header(blk: Any) -> Optional[Dict[str, Any]]:
    if blk is None:
        return None
    if not isinstance(blk, dict) or not blk.get("number") or not blk.get("hash") or not blk.get("timestamp"):
        raise RuntimeError("Malformed block header")
    return {
        "number": int(blk["number"], 16),
        "hash": str(blk["hash"]).lower(),
        "timestamp": int(blk["timestamp"], 16),
    }


def _norm_receipt(rc: Any) -> Optional[Dict[str, Any]]:
    if rc is None:
        return None
    if not isinstance(rc, dict) or not rc.get("transactionHash") or not rc.get("blockNumber"):
        raise RuntimeError("Malformed receipt")
    raw_st = rc.get("status")
    if not isinstance(raw_st, str) or raw_st.lower() not in ("0x1", "0x01", "0x0", "0x00"):
        raise RuntimeError(f"Malformed or missing receipt status: {raw_st!r}")
    logs_norm = []
    for lg in rc.get("logs") or []:
        logs_norm.append({
            "address": str(lg.get("address", "")).lower(),
            "topics": [str(t).lower() for t in (lg.get("topics") or [])],
            "data": str(lg.get("data", "0x")).lower(),
        })
    return {
        "transactionHash": str(rc["transactionHash"]).lower(),
        "blockNumber": int(rc["blockNumber"], 16),
        "blockHash": str(rc.get("blockHash", "")).lower(),
        "status": 1 if raw_st.lower() in ("0x1", "0x01") else 0,
        "logs": logs_norm,
    }


def _norm_bet_logs(logs: Any) -> List[Dict[str, Any]]:
    if not isinstance(logs, list):
        raise RuntimeError(f"Invalid eth_getLogs payload: {type(logs)}")
    out = []
    for lg in logs:
        if not isinstance(lg, dict):
            raise RuntimeError("Malformed log item")
        out.append({
            "blockNumber": int(lg["blockNumber"], 16) if lg.get("blockNumber") else 0,
            "logIndex": int(lg["logIndex"], 16) if lg.get("logIndex") else 0,
            "topics": [str(t).lower() for t in (lg.get("topics") or [])],
            "data": str(lg.get("data", "0x")).lower(),
        })
    out.sort(key=lambda x: (x["blockNumber"], x["logIndex"]))
    return out


def _parse_uint256_strict(res: Any, label: str) -> int:
    if not isinstance(res, str) or not HEX64_RE.fullmatch(res):
        raise RuntimeError(f"Invalid uint256 ABI response for {label}: {res!r}")
    return int(res, 16)


def get_block_header_quorum(block_num: int) -> Dict[str, Any]:
    hdr = rpc_call_quorum("eth_getBlockByNumber", [hex(int(block_num)), False], normalize=_norm_block_header)
    if not hdr:
        raise RuntimeError(f"Block {block_num} not found on strict-majority quorum")
    return hdr


def get_quorum_head_block(min_block: int = 0) -> Tuple[int, int]:
    """
    Determine a recent pinned block number that a strict majority of independent RPCs agree on
    (identical number, hash, and timestamp), optionally enforcing block >= min_block.
    """
    req_agree = _quorum_threshold()
    heads: List[int] = []
    for url in RPCS:
        try:
            h = _rpc_single(url, "eth_blockNumber", [], timeout=12)
            if isinstance(h, str) and h.startswith("0x"):
                heads.append(int(h, 16))
        except Exception:
            continue
    if len(heads) < req_agree:
        raise RuntimeError(f"Insufficient RPC heads for strict-majority quorum ({req_agree}): {heads}")
    heads.sort()
    cand = heads[-req_agree]
    for back in (0, 2, 5):
        bnum = max(DEPLOY_BLOCK, cand - back)
        if min_block > 0 and bnum < min_block:
            continue
        try:
            hdr = get_block_header_quorum(bnum)
            if hdr and (min_block <= 0 or hdr["number"] >= min_block):
                return hdr["number"], hdr["timestamp"]
        except Exception:
            continue
    raise RuntimeError(f"Could not establish strict-majority quorum head >= {min_block} around block {cand}")


def eth_call(
    to_addr: str,
    data_hex: str,
    from_addr: Optional[str] = None,
    block_tag: str = "latest",
    quorum: bool = False,
) -> str:
    obj: Dict[str, Any] = {"to": to_checksum_address(to_addr), "data": data_hex}
    if from_addr:
        obj["from"] = to_checksum_address(from_addr)
    if quorum:
        if block_tag == "latest":
            hnum, _ = get_quorum_head_block()
            block_tag = hex(hnum)
        res = rpc_call_quorum("eth_call", [obj, block_tag], normalize=lambda r: str(r).lower())
    else:
        res = rpc_call("eth_call", [obj, block_tag])
    if not isinstance(res, str) or not res.startswith("0x"):
        raise RuntimeError(f"Invalid eth_call return: {res!r}")
    return res


def get_block_ts_quorum(block_num: int) -> int:
    return get_block_header_quorum(block_num)["timestamp"]


def find_block_at_or_before_with_hash(target_ts: int, max_staleness_s: int = 180) -> Tuple[int, int, str, int, str]:
    """
    Fail-closed strict-majority quorum binary search returning:
    (block_num, block_ts, block_hash, next_block_ts, next_block_hash)
    so callers can pin both the sampled block and its successor block hashes against reorgs.
    """
    hi, hi_ts = get_quorum_head_block()
    if hi_ts <= target_ts:
        raise RuntimeError(f"Quorum head ts={hi_ts} has not passed target_ts={target_ts}")

    delta_s = hi_ts - target_ts
    lo = max(DEPLOY_BLOCK, hi - max(200, int(delta_s * 2)))
    lo_hdr = get_block_header_quorum(lo)
    while lo_hdr["timestamp"] > target_ts and lo > 1:
        lo = max(1, lo - max(500, delta_s))
        lo_hdr = get_block_header_quorum(lo)
    if lo_hdr["timestamp"] > target_ts:
        raise RuntimeError(f"Cannot locate block <= {target_ts}")

    while lo < hi:
        mid = (lo + hi + 1) // 2
        mhdr = get_block_header_quorum(mid)
        if mhdr["timestamp"] <= target_ts:
            lo = mid
            lo_hdr = mhdr
        else:
            hi = mid - 1

    # Re-read lo and lo+1 headers to lock exact hashes + timestamps at the boundary
    lo_hdr = get_block_header_quorum(lo)
    nxt_hdr = get_block_header_quorum(lo + 1)
    lo_ts = int(lo_hdr["timestamp"])
    next_ts = int(nxt_hdr["timestamp"])
    if not (lo_ts <= target_ts < next_ts):
        raise RuntimeError(f"Boundary check failed at block {lo}: {lo_ts} <= {target_ts} < {next_ts}")
    if target_ts - lo_ts > max_staleness_s:
        raise RuntimeError(f"Block {lo} timestamp {lo_ts} too stale for target {target_ts}")
    return lo, lo_ts, str(lo_hdr["hash"]), next_ts, str(nxt_hdr["hash"])


def find_block_at_or_before(target_ts: int, max_staleness_s: int = 180) -> Tuple[int, int]:
    lo, lo_ts, _, _, _ = find_block_at_or_before_with_hash(target_ts, max_staleness_s=max_staleness_s)
    return lo, lo_ts


def get_pair_reserves_at_block(pair_addr: str, block_tag: str = "latest", quorum: bool = False) -> Tuple[int, int]:
    res = eth_call(pair_addr, SEL_GET_RESERVES, block_tag=block_tag, quorum=quorum)
    if not res.startswith("0x") or len(res) < 194:
        raise RuntimeError(f"Invalid reserves at {block_tag}: {res!r}")
    w = res[2:]
    r0 = int(w[:64], 16)
    r1 = int(w[64:128], 16)
    if r0 <= 0 or r1 <= 0:
        raise RuntimeError(f"Zero reserves at {block_tag}")
    return r0, r1


def get_anubis_spot_for_scouting() -> Dict[str, float]:
    """Spot prices used ONLY for choosing rounded candidate market targets (NOT settlement)."""
    a0, a1 = get_pair_reserves_at_block(AIL_PAIR, "latest", quorum=False)
    l0, l1 = get_pair_reserves_at_block(LGNS_PAIR, "latest", quorum=False)
    return {
        "DAI": 1.0,
        "AiLGNS": a1 / a0,
        "LGNS": l1 / (l0 * 10**9),
    }


def decode_market(raw_hex: str, offset_bytes: int = 0) -> Optional[Dict[str, Any]]:
    raw = raw_hex[2:] if raw_hex.startswith("0x") else raw_hex
    start = offset_bytes * 2
    if len(raw) < start + 17 * 64:
        return None
    w = [raw[start + i * 64 : start + (i + 1) * 64] for i in range(17)]
    created_at = int(w[4], 16)
    if created_at == 0:
        return None
    return {
        "token": to_checksum_address("0x" + w[0][24:]),
        "topicHash": "0x" + w[1].lower(),
        "proofHash": "0x" + w[2].lower(),
        "creator": to_checksum_address("0x" + w[3][24:]),
        "createdAt": created_at,
        "betCloseTime": int(w[5], 16),
        "resolveTime": int(w[6], 16),
        "resolvedAt": int(w[7], 16),
        "status": int(w[8], 16),
        "hasExternalBet": int(w[9], 16) != 0,
        "yesBettors": int(w[10], 16),
        "noBettors": int(w[11], 16),
        "yesPool": int(w[12], 16),
        "noPool": int(w[13], 16),
        "distributablePool": int(w[14], 16),
        "feeCollected": int(w[15], 16),
        "totalClaimed": int(w[16], 16),
    }


def get_markets_count(block_tag: str) -> int:
    res = eth_call(TOPIC_CONTRACT, SEL_MARKETS_COUNT, block_tag=block_tag, quorum=True)
    return _parse_uint256_strict(res, "marketsCount")


def get_market_quorum(market_id: int, block_tag: Optional[str] = None) -> Dict[str, Any]:
    if not block_tag:
        hnum, _ = get_quorum_head_block()
        block_tag = hex(hnum)
    data = SEL_GET_MARKET + encode(["uint256"], [int(market_id)]).hex()
    res = eth_call(TOPIC_CONTRACT, data, block_tag=block_tag, quorum=True)
    m = decode_market(res, 0)
    if not m:
        raise RuntimeError(f"Failed to decode market {market_id}")
    return m


def get_all_markets(pinned_block: Optional[int] = None) -> Tuple[int, List[Tuple[int, Dict[str, Any]]]]:
    """
    Quorum-verified snapshot of ALL markets from marketsCount down to 1 at a single pinned block.
    Returns (pinned_block_number, [(market_id, market_dict), ...]).
    """
    if pinned_block is None:
        head_num, _ = get_quorum_head_block()
    else:
        head_num = int(pinned_block)
    btag = hex(head_num)
    cnt = get_markets_count(btag)
    if cnt == 0:
        return head_num, []
    out: List[Tuple[int, Dict[str, Any]]] = []
    seen_ids = set()
    cursor = cnt
    while cursor > 0:
        data = SEL_GET_PAGE + encode(["uint256", "uint256"], [cursor, 50]).hex()
        res = eth_call(TOPIC_CONTRACT, data, block_tag=btag, quorum=True)
        raw = res[2:]
        if len(raw) < 128:
            raise RuntimeError(f"Malformed getMarketsPage at cursor={cursor}")
        ids_off = int(raw[0:64], 16)
        list_off = int(raw[64:128], 16)
        ids_len = int(raw[ids_off * 2 : ids_off * 2 + 64], 16)
        list_len = int(raw[list_off * 2 : list_off * 2 + 64], 16)
        n = min(ids_len, list_len, 50)
        if n == 0:
            break
        min_id = cursor + 1
        for i in range(n):
            mid = int(raw[(ids_off + 32 + i * 32) * 2 : (ids_off + 64 + i * 32) * 2], 16)
            if mid <= 0 or mid > cursor or mid in seen_ids:
                raise RuntimeError(f"Non-progressing or duplicate market id={mid} at cursor={cursor}")
            seen_ids.add(mid)
            if mid < min_id:
                min_id = mid
            m = decode_market(raw, list_off + 32 + i * 17 * 32)
            if not m:
                raise RuntimeError(f"Failed to decode market id={mid} in page")
            out.append((mid, m))
        if min_id > cursor:
            raise RuntimeError(f"Pagination failed to advance cursor={cursor}")
        if min_id <= 1:
            break
        cursor = min_id - 1
    if len(out) != cnt:
        raise RuntimeError(f"Incomplete market pagination: got {len(out)} expected {cnt}")
    return head_num, out


def parse_market_created_from_receipt(rc: Dict[str, Any], topic_hash: str) -> int:
    for lg in rc.get("logs") or []:
        topics = lg.get("topics") or []
        if (
            str(lg.get("address", "")).lower() == TOPIC_CONTRACT.lower()
            and len(topics) >= 4
            and str(topics[0]).lower() == TOPIC_MARKET_CREATED
            and str(topics[3]).lower() == topic_hash.lower()
        ):
            return int(topics[1], 16)
    return 0


class OperatorClient:
    def __init__(
        self,
        priv_key: str,
        lock_dir: Optional[str] = None,
        tx_guard: Optional[Callable[[], None]] = None,
        replace_guard: Optional[Callable[[int, str, str], None]] = None,
    ):
        self._priv = priv_key.strip()
        if not self._priv.startswith("0x"):
            self._priv = "0x" + self._priv
        self.acct = Account.from_key(self._priv)
        self.address = self.acct.address
        base_dir = Path(lock_dir or os.environ.get("DATA_DIR", "/tmp"))
        self._lock_path = base_dir / f"tx_mutex_{CHAIN_ID}_{self.address.lower()}.lock"
        if tx_guard is not None:
            _require_sync_callback(tx_guard, "tx_guard", arity=0)
        if replace_guard is not None:
            _require_sync_callback(replace_guard, "replace_guard", arity=3)
        self._tx_guard = tx_guard
        self._replace_guard = replace_guard

    @contextlib.contextmanager
    def _account_tx_lock(self):
        """Cross-process exclusive mutex scoped to (CHAIN_ID, operator address) around nonce check + sign + persist + broadcast."""
        self._lock_path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(str(self._lock_path), os.O_CREAT | os.O_RDWR, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX)
            yield
        finally:
            try:
                fcntl.flock(fd, fcntl.LOCK_UN)
            finally:
                os.close(fd)

    def get_confirmed_nonce(self, pinned_block: Optional[int] = None) -> Tuple[int, int]:
        """Returns (confirmed_nonce, pinned_block_number) from a quorum-verified block."""
        if pinned_block is None:
            head_num, _ = get_quorum_head_block()
        else:
            head_num = int(pinned_block)
        res = rpc_call_quorum(
            "eth_getTransactionCount",
            [self.address, hex(head_num)],
            normalize=lambda r: int(r, 16),
        )
        return int(res), head_num

    def get_tx_receipt_quorum(self, tx_hash: str) -> Optional[Dict[str, Any]]:
        rc = rpc_call_quorum("eth_getTransactionReceipt", [tx_hash], normalize=_norm_receipt)
        if rc is not None and rc["transactionHash"].lower() != str(tx_hash).lower():
            raise RuntimeError(f"Receipt hash mismatch: expected={tx_hash} got={rc['transactionHash']}")
        return rc

    def wait_receipt_finalized_quorum(
        self, tx_hash: str, confirmations: int = FINALITY_CONFIRMATIONS, max_polls: int = 50
    ) -> Optional[Dict[str, Any]]:
        """
        Wait until strict-majority quorum sees receipt AND canonical head reaches
        rc.blockNumber + max(FINALITY_CONFIRMATIONS, confirmations) AND a re-queried receipt
        + canonical block header both match the exact same blockNumber and blockHash.
        """
        req_conf = max(FINALITY_CONFIRMATIONS, int(confirmations))
        for _ in range(max_polls):
            try:
                rc = self.get_tx_receipt_quorum(tx_hash)
                if rc is not None and rc.get("blockHash"):
                    rc_blk = int(rc["blockNumber"])
                    rc_bh = str(rc["blockHash"]).lower()
                    head_num, _ = get_quorum_head_block()
                    if head_num >= rc_blk + req_conf:
                        rc2 = self.get_tx_receipt_quorum(tx_hash)
                        hdr = get_block_header_quorum(rc_blk)
                        if (
                            rc2 is not None
                            and int(rc2["blockNumber"]) == rc_blk
                            and str(rc2.get("blockHash", "")).lower() == rc_bh
                            and str(hdr["hash"]).lower() == rc_bh
                        ):
                            return rc2
            except Exception:
                pass
            time.sleep(2)
        return None

    def get_quorum_gas_price(self) -> int:
        quotes: List[int] = []
        for url in RPCS:
            try:
                q = _rpc_single(url, "eth_gasPrice", [], timeout=10)
                if isinstance(q, str) and q.startswith("0x"):
                    v = int(q, 16)
                    if v > 0:
                        quotes.append(v)
            except Exception:
                continue
        if len(quotes) < _quorum_threshold():
            raise RuntimeError(f"Insufficient RPC gasPrice quotes: {quotes}")
        quotes.sort()
        med = max(quotes[len(quotes) // 2], 1_000_000_000)
        if med > MAX_GAS_PRICE_WEI:
            raise RuntimeError(f"Gas price {med} exceeds safety cap {MAX_GAS_PRICE_WEI}")
        return med

    def get_quorum_gas_estimate(self, to_addr: str, data_hex: str) -> int:
        quotes: List[int] = []
        tx_obj = {"from": self.address, "to": to_checksum_address(to_addr), "data": data_hex}
        for url in RPCS:
            try:
                q = _rpc_single(url, "eth_estimateGas", [tx_obj], timeout=12)
                if isinstance(q, str) and q.startswith("0x"):
                    v = int(q, 16)
                    if v > 0:
                        quotes.append(v)
            except Exception:
                continue
        if len(quotes) < _quorum_threshold():
            raise RuntimeError(f"Insufficient RPC eth_estimateGas quotes: {quotes}")
        quotes.sort()
        return quotes[len(quotes) // 2]

    def _broadcast_raw_tx(self, raw_hex: str, expected_txh: str) -> str:
        """Broadcast signed rawTx across all RPCs (avoiding single-node 'already known' spoofing), verifying local keccak digest."""
        accepted = 0
        already_known = 0
        last_err = None
        for url in RPCS:
            try:
                res = _rpc_single(url, "eth_sendRawTransaction", [raw_hex], timeout=18)
                if isinstance(res, str):
                    if res.lower() != expected_txh.lower():
                        raise RuntimeError(f"Broadcast hash mismatch ({url}): local={expected_txh} rpc={res}")
                    accepted += 1
            except Exception as e:
                msg = str(e).lower()
                is_known = (
                    "already known" in msg
                    or "already imported" in msg
                    or ("known transaction" in msg and "unknown transaction" not in msg)
                )
                if is_known:
                    already_known += 1
                    continue
                last_err = e
                continue
        if accepted > 0 or already_known >= _quorum_threshold():
            return expected_txh
        raise RuntimeError(
            f"Broadcast failed for {expected_txh} (accepted={accepted}, known={already_known}): {last_err}"
        )

    def rebroadcast_raw_tx(self, raw_hex: str) -> Optional[str]:
        """Idempotently rebroadcast an already-signed raw transaction across endpoints, verifying local keccak digest."""
        if not isinstance(raw_hex, str) or not raw_hex.startswith("0x"):
            return None
        try:
            expected_txh = "0x" + keccak(bytes.fromhex(raw_hex[2:])).hex()
            return self._broadcast_raw_tx(raw_hex, expected_txh)
        except Exception:
            return None

    def token_balance(self, token: str) -> int:
        data = SEL_BALANCE_OF + encode(["address"], [self.address]).hex()
        res = eth_call(token, data, quorum=True)
        return _parse_uint256_strict(res, "balanceOf")

    def token_allowance(self, token: str) -> int:
        data = SEL_ALLOWANCE + encode(["address", "address"], [self.address, TOPIC_CONTRACT]).hex()
        res = eth_call(token, data, quorum=True)
        return _parse_uint256_strict(res, "allowance")

    def choose_seed(self, token: str) -> int:
        meta = TOKEN_META.get(token.lower())
        if not meta:
            return 0
        _, _, seed_each, min_bal = meta
        bal = self.token_balance(token)
        return seed_each if bal >= min_bal else 0

    def build_and_broadcast_replacement(
        self,
        to_addr: str,
        data_hex: str,
        nonce: int,
        min_gas_price: int,
        on_signed: Callable[[str, int, str, int], None],
    ) -> str:
        """
        Controlled same-nonce fee-bumped replacement (strictly bounded by MAX_GAS_PRICE_WEI / MAX_TX_FEE_WEI).
        Serialized under the per-account cross-process tx mutex.
        REQUIRES a non-None `on_signed` write-ahead persistence callback BEFORE wire broadcast.
        """
        _require_sync_callback(on_signed, "on_signed", arity=4)
        to_cs = to_checksum_address(to_addr)
        with self._account_tx_lock():
            if self._replace_guard is None:
                raise RuntimeError("replace_guard is required for safe same-nonce replacement")
            _invoke_sync_void(self._replace_guard, "replace_guard", int(nonce), to_cs, data_hex or "0x")
            confirmed_nonce, _ = self.get_confirmed_nonce()
            if int(nonce) != confirmed_nonce:
                raise RuntimeError(f"Replacement nonce mismatch: requested={nonce} confirmed={confirmed_nonce}")
            if data_hex and data_hex != "0x":
                try:
                    eth_call(to_cs, data_hex, from_addr=self.address, quorum=True)
                except RpcRevertError as exc:
                    raise PreflightRevertError(str(exc)) from exc
                gas_est = self.get_quorum_gas_estimate(to_cs, data_hex)
                gas_lim = max(60000, int(gas_est * 1.25))
            else:
                gas_lim = 21000
            gp = max(self.get_quorum_gas_price(), int(min_gas_price))
            if gp > MAX_GAS_PRICE_WEI:
                raise RuntimeError(f"Replacement gasPrice {gp} exceeds cap {MAX_GAS_PRICE_WEI}")
            if gas_lim > MAX_GAS_LIMIT or (gas_lim * gp) > MAX_TX_FEE_WEI:
                raise RuntimeError(f"Replacement fee budget exceeded: gas={gas_lim} gp={gp}")
            tx = {
                "chainId": CHAIN_ID,
                "nonce": int(nonce),
                "to": to_cs,
                "data": data_hex or "0x",
                "value": 0,
                "gas": gas_lim,
                "gasPrice": gp,
            }
            signed = Account.sign_transaction(tx, self._priv)
            raw = bytes(signed.raw_transaction if hasattr(signed, "raw_transaction") else signed.rawTransaction)
            raw_hex = "0x" + raw.hex()
            txh = "0x" + keccak(raw).hex()
            _invoke_sync_void(on_signed, "on_signed", txh, int(nonce), raw_hex, gp)
            return self._broadcast_raw_tx(raw_hex, txh)

    def send_tx(
        self,
        to_addr: str,
        data_hex: str,
        gas_mult: float = 1.25,
        on_signed: Optional[Callable[[str, int, str, int], None]] = None,
        on_finalized: Optional[Callable[[str, bool], None]] = None,
    ) -> Dict[str, Any]:
        """
        Account-serialized sender guarded by cross-process flock on (CHAIN_ID, address):
        - REQUIRES `tx_guard` and a non-None `on_signed` write-ahead persistence callback BEFORE wire broadcast.
        - Preflight simulates on strict-majority quorum head (raises PreflightRevertError ONLY before signing).
        - Enforces pend_nonce == confirmed_nonce across strict-majority RPCs.
        - Enforces multi-RPC median gasPrice & hard per-tx gas/fee caps.
        - Always treats locally computed keccak(rawTx) as the SOLE authoritative txHash.
        - Invokes `on_finalized(tx_hash, succeeded)` ONLY upon verified confirmation-depth finality.
        """
        _require_sync_callback(on_signed, "on_signed", arity=4)
        if on_finalized is not None:
            _require_sync_callback(on_finalized, "on_finalized", arity=2)
        to_cs = to_checksum_address(to_addr)
        req_agree = _quorum_threshold()
        with self._account_tx_lock():
            if self._tx_guard is None:
                raise RuntimeError("tx_guard is required to enforce persistent account-level serialization")
            _invoke_sync_void(self._tx_guard, "tx_guard")
            try:
                eth_call(to_cs, data_hex, from_addr=self.address, quorum=True)
            except RpcRevertError as exc:
                raise PreflightRevertError(str(exc)) from exc
            confirmed_nonce, _ = self.get_confirmed_nonce()
            pend_nonces: List[int] = []
            for url in RPCS:
                try:
                    pn = _rpc_single(url, "eth_getTransactionCount", [self.address, "pending"], timeout=10)
                    if isinstance(pn, str) and pn.startswith("0x"):
                        pend_nonces.append(int(pn, 16))
                except Exception:
                    continue
            if len(pend_nonces) < req_agree:
                raise RuntimeError(f"Insufficient RPC pending-nonce quotes ({len(pend_nonces)}/{req_agree}): {pend_nonces}")
            eq_votes = sum(1 for n in pend_nonces if n == confirmed_nonce)
            if max(pend_nonces) != confirmed_nonce or eq_votes < req_agree:
                raise RuntimeError(
                    f"Account nonce busy or unconfirmed (confirmed={confirmed_nonce}, pending={pend_nonces}, eq={eq_votes}/{req_agree}); refusing new tx"
                )
            gp = self.get_quorum_gas_price()
            gas_est = self.get_quorum_gas_estimate(to_cs, data_hex)
            gas_lim = max(60000, int(gas_est * gas_mult))
            if gas_lim > MAX_GAS_LIMIT:
                raise PreflightFeeCapError(f"Gas limit {gas_lim} exceeds safety cap {MAX_GAS_LIMIT}")
            if gas_lim * gp > MAX_TX_FEE_WEI:
                raise PreflightFeeCapError(f"Estimated tx fee {gas_lim * gp} exceeds safety cap {MAX_TX_FEE_WEI}")
            tx = {
                "chainId": CHAIN_ID,
                "nonce": confirmed_nonce,
                "to": to_cs,
                "data": data_hex,
                "value": 0,
                "gas": gas_lim,
                "gasPrice": gp,
            }
            signed = Account.sign_transaction(tx, self._priv)
            raw = bytes(signed.raw_transaction if hasattr(signed, "raw_transaction") else signed.rawTransaction)
            raw_hex = "0x" + raw.hex()
            txh = "0x" + keccak(raw).hex()
            _invoke_sync_void(on_signed, "on_signed", txh, confirmed_nonce, raw_hex, gp)
            self._broadcast_raw_tx(raw_hex, txh)

        rc = self.wait_receipt_finalized_quorum(txh, confirmations=FINALITY_CONFIRMATIONS, max_polls=50)
        if rc is None:
            raise RuntimeError(f"Tx finality timeout: {txh}")
        ok = rc["status"] == 1
        if on_finalized is not None:
            _invoke_sync_void(on_finalized, "on_finalized", txh, ok)
        if not ok:
            raise RuntimeError(f"Tx reverted (finalized): {txh}")
        return rc

    def ensure_allowance(
        self,
        token: str,
        needed: int,
        aux_on_signed: Callable[[str, str, str, int, str, int, str], None],
        aux_on_finalized: Callable[[str, bool], None],
    ) -> None:
        _require_sync_callback(aux_on_signed, "aux_on_signed", arity=7)
        _require_sync_callback(aux_on_finalized, "aux_on_finalized", arity=2)
        if needed <= 0 or self.token_allowance(token) >= needed:
            return
        data = SEL_APPROVE + encode(["address", "uint256"], [TOPIC_CONTRACT, needed]).hex()
        self.send_tx(
            token,
            data,
            on_signed=lambda txh, n, raw, gp: _invoke_sync_void(aux_on_signed, "aux_on_signed", "approve", token, data, n, raw, gp, txh),
            on_finalized=aux_on_finalized,
        )

    def create_market(
        self,
        token: str,
        topic_hash: str,
        bet_close: int,
        resolve_time: int,
        allow_seed: bool = True,
        on_signed: Optional[Callable[[str, int, str, int, int], None]] = None,
        aux_on_signed: Optional[Callable[[str, str, str, int, str, int, str], None]] = None,
        aux_on_finalized: Optional[Callable[[str, bool], None]] = None,
    ) -> Tuple[int, str, int, int]:
        _require_sync_callback(on_signed, "on_signed", arity=5)
        norm_th = _normalize_bytes32(topic_hash, "topic_hash")
        if norm_th == "0x" + ("0" * 64):
            raise ValueError("topic_hash must be non-zero")
        if (
            type(bet_close) is not int
            or type(resolve_time) is not int
            or not (0 < bet_close < resolve_time < 2**64)
        ):
            raise ValueError(f"Invalid market times: bet_close={bet_close!r} resolve_time={resolve_time!r}")
        token_cs = to_checksum_address(token)
        if token_cs.lower() not in TOKEN_META:
            raise ValueError(f"Token not allowlisted: {token_cs}")
        seed_each = self.choose_seed(token_cs) if allow_seed else 0
        th_bytes = bytes.fromhex(norm_th[2:])
        data = SEL_CREATE_MARKET + encode(
            ["address", "bytes32", "uint64", "uint64", "uint256"],
            [token_cs, th_bytes, bet_close, resolve_time, seed_each],
        ).hex()
        if seed_each > 0:
            _require_sync_callback(aux_on_signed, "aux_on_signed", arity=7)
            _require_sync_callback(aux_on_finalized, "aux_on_finalized", arity=2)
            self.ensure_allowance(token_cs, seed_each * 2, aux_on_signed=aux_on_signed, aux_on_finalized=aux_on_finalized)
        rc = self.send_tx(
            TOPIC_CONTRACT,
            data,
            on_signed=lambda txh, nonce, raw_hex, gp: _invoke_sync_void(on_signed, "on_signed", txh, nonce, raw_hex, gp, seed_each),
        )
        mid = parse_market_created_from_receipt(rc, norm_th)
        if mid <= 0:
            raise RuntimeError(f"MarketCreated event missing in receipt {rc.get('transactionHash')}")
        return mid, rc["transactionHash"], seed_each, int(rc["blockNumber"])

    def resolve_market(
        self,
        market_id: int,
        outcome: int,
        proof_hash: str,
        on_signed: Callable[[str, int, str, int], None],
    ) -> Tuple[str, int]:
        _require_sync_callback(on_signed, "on_signed", arity=4)
        if type(market_id) is not int or not (0 < market_id < 2**256):
            raise ValueError(f"Invalid market_id: {market_id!r} (expected strict positive int)")
        if type(outcome) is not int or outcome not in (1, 2, 3):
            raise ValueError(f"Invalid market outcome: {outcome!r} (expected strict int 1, 2, or 3)")
        norm_ph = _normalize_bytes32(proof_hash, "proof_hash")
        if outcome in (1, 2) and norm_ph == "0x" + ("0" * 64):
            raise ValueError("Non-zero proof_hash is required for YES/NO settlement outcomes")
        ph_bytes = bytes.fromhex(norm_ph[2:])
        data = SEL_RESOLVE_MARKET + encode(["uint256", "uint8", "bytes32"], [market_id, outcome, ph_bytes]).hex()
        rc = self.send_tx(TOPIC_CONTRACT, data, on_signed=on_signed)
        return rc["transactionHash"], int(rc["blockNumber"])

    def refund_expired(
        self,
        market_id: int,
        on_signed: Callable[[str, int, str, int], None],
    ) -> Tuple[str, int]:
        _require_sync_callback(on_signed, "on_signed", arity=4)
        if type(market_id) is not int or not (0 < market_id < 2**256):
            raise ValueError(f"Invalid market_id: {market_id!r} (expected strict positive int)")
        data = SEL_REFUND_EXPIRED + encode(["uint256"], [market_id]).hex()
        rc = self.send_tx(TOPIC_CONTRACT, data, on_signed=on_signed)
        return rc["transactionHash"], int(rc["blockNumber"])

    def scan_bettors_by_side(self, market_id: int, from_block: int, to_block: int) -> Dict[str, Any]:
        """
        Bounded strict-majority quorum eth_getLogs scan recording separate YES and NO bettor sets
        (every seed & external bet emits BetPlaced(indexed marketId, indexed bettor, bool isYes, ...))
        pinned to the canonical blockHash of `to_block`.
        """
        start = max(DEPLOY_BLOCK, int(from_block))
        end_cap = max(start, int(to_block))
        end_hdr = get_block_header_quorum(end_cap)
        mid_topic = "0x" + encode(["uint256"], [int(market_id)]).hex()
        yes_list: List[str] = []
        no_list: List[str] = []
        all_list: List[str] = []
        yes_set = set()
        no_set = set()
        all_set = set()
        cur = start
        step = 2000
        while cur <= end_cap:
            end = min(end_cap, cur + step - 1)
            logs = rpc_call_quorum(
                "eth_getLogs",
                [{
                    "address": TOPIC_CONTRACT,
                    "fromBlock": hex(cur),
                    "toBlock": hex(end),
                    "topics": [TOPIC_BET_PLACED, mid_topic],
                }],
                normalize=_norm_bet_logs,
            )
            for lg in logs:
                tps = lg.get("topics", [])
                data_hex = str(lg.get("data", "0x"))
                if len(tps) < 3 or not data_hex.startswith("0x") or len(data_hex) < 66:
                    raise RuntimeError(f"Malformed BetPlaced log on marketId={market_id}")
                u = to_checksum_address("0x" + tps[2][-40:])
                ul = u.lower()
                is_yes = int(data_hex[2:66], 16) != 0
                if is_yes:
                    if ul not in yes_set:
                        yes_set.add(ul)
                        yes_list.append(u)
                else:
                    if ul not in no_set:
                        no_set.add(ul)
                        no_list.append(u)
                if ul not in all_set:
                    all_set.add(ul)
                    all_list.append(u)
            cur = end + 1
        # Re-verify end block hash after scanning to fail closed on any reorg
        if get_block_header_quorum(end_cap)["hash"] != end_hdr["hash"]:
            raise RuntimeError(f"Reorg detected while scanning BetPlaced logs for marketId={market_id}")
        return {
            "marketId": int(market_id),
            "yes": yes_list,
            "no": no_list,
            "all": all_list,
            "fromBlock": start,
            "toBlock": end_cap,
            "toBlockHash": end_hdr["hash"],
        }

    def scan_bettors(self, market_id: int, from_block: int, to_block: int) -> List[str]:
        return self.scan_bettors_by_side(market_id, from_block, to_block)["all"]

    def claimable_of(self, market_id: int, user: str, block_tag: Optional[str] = None) -> int:
        data = SEL_CLAIMABLE_OF + encode(["uint256", "address"], [int(market_id), to_checksum_address(user)]).hex()
        res = eth_call(TOPIC_CONTRACT, data, block_tag=block_tag or "latest", quorum=True)
        return _parse_uint256_strict(res, f"claimableOf({market_id},{user})")

    def _normalize_addr_list(self, items: Any) -> Optional[List[str]]:
        if not isinstance(items, list):
            return None
        out: List[str] = []
        seen = set()
        for raw in items:
            if not isinstance(raw, str):
                return None
            try:
                cs = to_checksum_address(raw)
            except Exception:
                return None
            low = cs.lower()
            if low not in seen:
                seen.add(low)
                out.append(cs)
        return out

    def _validate_and_normalize_cache(
        self, cache: Any, market_id: int, from_block: int, to_block: int, m: Dict[str, Any]
    ) -> Optional[Dict[str, Any]]:
        """
        Strictly validate cached bettor sets (`yes`, `no`, block range, canonical blockHash) and
        ALWAYS re-derive `all` deterministically as the deduplicated union of canonical `yes` + `no`.
        """
        if not isinstance(cache, dict):
            return None
        if cache.get("marketId") != int(market_id):
            return None
        c_from = cache.get("fromBlock")
        c_to = cache.get("toBlock")
        c_hash = cache.get("toBlockHash")
        if (
            not isinstance(c_from, int)
            or isinstance(c_from, bool)
            or not isinstance(c_to, int)
            or isinstance(c_to, bool)
            or not isinstance(c_hash, str)
        ):
            return None
        if c_from > max(DEPLOY_BLOCK, int(from_block)) or c_to < int(to_block):
            return None
        yes_norm = self._normalize_addr_list(cache.get("yes"))
        no_norm = self._normalize_addr_list(cache.get("no"))
        if yes_norm is None or no_norm is None:
            return None
        if len(yes_norm) != int(m["yesBettors"]) or len(no_norm) != int(m["noBettors"]):
            return None
        try:
            if get_block_header_quorum(c_to)["hash"] != c_hash.lower():
                return None
        except Exception:
            return None
        all_union: List[str] = []
        seen_all = set()
        for u in yes_norm + no_norm:
            if u.lower() not in seen_all:
                seen_all.add(u.lower())
                all_union.append(u)
        return {
            "marketId": int(market_id),
            "yes": yes_norm,
            "no": no_norm,
            "all": all_union,
            "fromBlock": c_from,
            "toBlock": c_to,
            "toBlockHash": c_hash.lower(),
        }

    def claim_winners_for(
        self,
        market_id: int,
        from_block: int,
        to_block: int,
        min_block: int = 0,
        expected_status: Optional[int] = None,
        cached_bettors: Optional[Dict[str, Any]] = None,
        aux_on_signed: Optional[Callable[[str, str, str, int, str, int, str], None]] = None,
        aux_on_finalized: Optional[Callable[[str, bool], None]] = None,
    ) -> Tuple[int, List[str], List[str], Dict[str, Any], bool, int]:
        """
        Push payouts to all eligible bettors with mandatory write-ahead aux tx persistence:
        - REQUIRES callable `aux_on_signed` and `aux_on_finalized` before issuing any payout tx.
        - Validates structured bettor cache against canonical blockHash & exact per-side counts and
          ALWAYS derives `bettors` from the canonical union of `yes` + `no`.
        - Splits batches dynamically on pre-sign PreflightFeeCapError; never splits or retries after signing.
        - Verifies post-claim ledger strictly at finalized depth (head_now - FINALITY_CONFIRMATIONS)
          with before/after blockHash check; returns verified `remaining` or `-1` on any unverified exit.
        """
        _require_sync_callback(aux_on_signed, "aux_on_signed", arity=7)
        _require_sync_callback(aux_on_finalized, "aux_on_finalized", arity=2)
        pre_head, _ = get_quorum_head_block(min_block=min_block)
        pre_tag = hex(pre_head)
        pre_m = get_market_quorum(market_id, block_tag=pre_tag)
        scan_end = max(int(to_block), pre_head)
        norm_cache = self._validate_and_normalize_cache(cached_bettors, market_id, from_block, int(to_block), pre_m)
        used_cache = norm_cache is not None
        if norm_cache is not None:
            bcache = norm_cache
        else:
            bcache = self.scan_bettors_by_side(market_id, from_block, scan_end)

        if pre_m["status"] == 0 or (expected_status is not None and pre_m["status"] != expected_status):
            return 0, [], [], bcache, False, -1

        # Always derive bettors from canonical yes + no union
        bettors: List[str] = []
        seen_b = set()
        for u in list(bcache["yes"]) + list(bcache["no"]):
            cs = to_checksum_address(u)
            if cs.lower() not in seen_b:
                seen_b.add(cs.lower())
                bettors.append(cs)
        bcache["all"] = bettors

        due = [u for u in bettors if self.claimable_of(market_id, u, block_tag=pre_tag) > 0]

        txs: List[str] = []
        paid = 0
        failed: List[str] = []
        max_claim_blk = pre_head
        queue: List[List[str]] = [due[i : i + 25] for i in range(0, len(due), 25)]
        while queue:
            chunk = queue.pop(0)
            if not chunk:
                continue
            data = SEL_CLAIM_MANY_FOR + encode(["uint256", "address[]"], [int(market_id), chunk]).hex()
            signed_batch = {"done": False}

            def _batch_signed(txh: str, n: int, raw: str, gp: int) -> None:
                # Mark signed BEFORE persistence so even a partial persistence failure aborts payout safely!
                signed_batch["done"] = True
                _invoke_sync_void(aux_on_signed, "aux_on_signed", "claim_many", TOPIC_CONTRACT, data, n, raw, gp, txh)

            try:
                rc = self.send_tx(TOPIC_CONTRACT, data, on_signed=_batch_signed, on_finalized=aux_on_finalized)
                txs.append(rc["transactionHash"])
                max_claim_blk = max(max_claim_blk, int(rc["blockNumber"]))
                paid += len(chunk)
            except PreflightFeeCapError:
                if signed_batch["done"]:
                    failed.extend(chunk)
                    return paid, txs, failed, bcache, False, -1
                if len(chunk) > 1:
                    mid_idx = len(chunk) // 2
                    queue.insert(0, chunk[mid_idx:])
                    queue.insert(0, chunk[:mid_idx])
                else:
                    failed.append(chunk[0])
            except PreflightRevertError:
                if signed_batch["done"]:
                    failed.extend(chunk)
                    return paid, txs, failed, bcache, False, -1
                # Deterministic quorum preflight revert BEFORE signing -> safe to try per-address claimFor
                for u in chunk:
                    try:
                        if self.claimable_of(market_id, u) == 0:
                            continue
                    except Exception:
                        failed.append(u)
                        continue
                    d1 = SEL_CLAIM_FOR + encode(["uint256", "address"], [int(market_id), u]).hex()
                    signed_one = {"done": False}

                    def _one_signed(txh: str, n: int, raw: str, gp: int, _d: str = d1) -> None:
                        # Mark signed BEFORE persistence so even a partial persistence failure aborts payout safely!
                        signed_one["done"] = True
                        _invoke_sync_void(aux_on_signed, "aux_on_signed", "claim_one", TOPIC_CONTRACT, _d, n, raw, gp, txh)

                    try:
                        rc1 = self.send_tx(TOPIC_CONTRACT, d1, on_signed=_one_signed, on_finalized=aux_on_finalized)
                        txs.append(rc1["transactionHash"])
                        max_claim_blk = max(max_claim_blk, int(rc1["blockNumber"]))
                        paid += 1
                    except Exception:
                        failed.append(u)
                        if signed_one["done"]:
                            return paid, txs, failed, bcache, False, -1
            except Exception:
                failed.extend(chunk)
                if signed_batch["done"]:
                    return paid, txs, failed, bcache, False, -1

        # Always wait for canonical confirmation depth >= FINALITY_CONFIRMATIONS above max(pre_head, max_claim_blk, min_block),
        # then audit ledger strictly at the finalized block (head_now - FINALITY_CONFIRMATIONS) and verify its blockHash before & after!
        req_head = max(pre_head, max_claim_blk, int(min_block)) + FINALITY_CONFIRMATIONS
        head_now = None
        for _ in range(12):
            try:
                head_now, _ = get_quorum_head_block(min_block=req_head)
                break
            except Exception:
                time.sleep(2)
        if head_now is None or head_now < req_head:
            return paid, txs, failed, bcache, False, -1

        audit_blk = head_now - FINALITY_CONFIRMATIONS
        audit_tag = hex(audit_blk)
        try:
            audit_hdr_before = get_block_header_quorum(audit_blk)
            fresh_m = get_market_quorum(market_id, block_tag=audit_tag)
        except Exception:
            return paid, txs, failed, bcache, False, -1
        if fresh_m["status"] == 0 or (expected_status is not None and fresh_m["status"] != expected_status):
            return paid, txs, failed, bcache, False, -1

        still_due = []
        for u in bettors:
            try:
                if self.claimable_of(market_id, u, block_tag=audit_tag) > 0:
                    still_due.append(u)
            except Exception:
                still_due.append(u)
        try:
            audit_hdr_after = get_block_header_quorum(audit_blk)
            if audit_hdr_after["hash"] != audit_hdr_before["hash"]:
                return paid, txs, failed, {}, False, -1
            if bcache.get("toBlock") and bcache.get("toBlockHash"):
                if get_block_header_quorum(int(bcache["toBlock"]))["hash"] != str(bcache["toBlockHash"]).lower():
                    return paid, txs, failed, {}, False, -1
        except Exception:
            return paid, txs, failed, bcache, False, -1
        for u in still_due:
            if u not in failed:
                failed.append(u)

        dist_pool = int(fresh_m["distributablePool"])
        tot_claimed = int(fresh_m["totalClaimed"])
        if tot_claimed > dist_pool:
            return paid, txs, failed, bcache, False, -1
        remaining = dist_pool - tot_claimed
        st_code = int(fresh_m["status"])
        yes_cnt = len({str(u).lower() for u in bcache["yes"]})
        no_cnt = len({str(u).lower() for u in bcache["no"]})
        if st_code == 1:
            max_dust = int(fresh_m["yesBettors"])
            side_cov = yes_cnt == int(fresh_m["yesBettors"])
        elif st_code == 2:
            max_dust = int(fresh_m["noBettors"])
            side_cov = no_cnt == int(fresh_m["noBettors"])
        else:
            max_dust = 0
            side_cov = (yes_cnt == int(fresh_m["yesBettors"])) and (no_cnt == int(fresh_m["noBettors"]))

        # If any non-zero remaining balance exists while using cached bettors (even within dust bound),
        # invalidate cache and force a fresh log scan next cycle rather than trusting cached addresses!
        if not side_cov or remaining > max_dust or (used_cache and remaining > 0):
            bcache = {}
        fully_complete = (len(failed) == 0) and side_cov and (remaining <= max_dust) and (not (used_cache and remaining > 0))
        return paid, txs, failed, bcache, fully_complete, remaining

    def post_api(
        self, action: str, market_id: int, payload: Dict[str, Any], nonce: Optional[str] = None
    ) -> Dict[str, Any]:
        t = int(time.time() * 1000)
        n = nonce or secrets.token_hex(16)
        p_hash = keccak_hex(canonical_json(payload))
        msg = f"ailgns-topics:{CHAIN_ID}:{TOPIC_CONTRACT.lower()}:{action}:{int(market_id)}:{t}:{n}:{p_hash}"
        sig = Account.sign_message(encode_defunct(text=msg), self._priv).signature.hex()
        if not sig.startswith("0x"):
            sig = "0x" + sig
        body = json.dumps(
            {"action": action, "marketId": int(market_id), "t": t, "nonce": n, "payload": payload, "sig": sig},
            ensure_ascii=False,
        ).encode("utf-8")
        last_err = None
        for attempt in range(3):
            try:
                req = urllib.request.Request(
                    API_URL,
                    data=body,
                    method="POST",
                    headers={"Content-Type": "application/json", "User-Agent": "ailgns-topic-factory/4.0"},
                )
                with urllib.request.urlopen(req, timeout=20) as r:
                    return json.loads(r.read().decode("utf-8"))
            except Exception as e:
                last_err = e
                time.sleep(2 * (attempt + 1))
        raise RuntimeError(f"POST /api/topics ({action}) failed: {last_err}")
