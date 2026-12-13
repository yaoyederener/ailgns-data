# -*- coding: utf-8 -*-
"""AiLGNS 24x7 Automated Hot Prediction Market Factory (v5 — Account-Serialized & Crash-Recoverable)."""
import copy
import fcntl
import json
import os
import re
import secrets
import shutil
import sys
import time
import traceback
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple

from eth_abi import encode
from eth_account import Account
from eth_utils import keccak

from chain_ops import (
    AILGNS,
    CHAIN_ID,
    DAI,
    DEPLOY_BLOCK,
    LGNS,
    MAX_GAS_PRICE_WEI,
    SEL_APPROVE,
    SEL_CLAIM_FOR,
    SEL_CLAIM_MANY_FOR,
    SEL_CREATE_MARKET,
    SEL_REFUND_EXPIRED,
    SEL_RESOLVE_MARKET,
    TOPIC_CONTRACT,
    OperatorClient,
    compute_proof_hash,
    compute_topic_hash_v2,
    get_all_markets,
    get_market_quorum,
    get_quorum_head_block,
    parse_market_created_from_receipt,
)
from scout import build_candidate_topics, verify_spec_outcome

DATA_DIR = Path(os.environ.get("DATA_DIR", "/data"))
STATE_FILE = DATA_DIR / "specs.json"
KEY_FILE = Path(os.environ.get("OPERATOR_KEY_FILE", "/run/secrets/operator.key"))
MIN_OPEN_MARKETS = int(os.environ.get("MIN_OPEN_MARKETS", "3"))
MAX_DAILY_CREATES = int(os.environ.get("MAX_DAILY_CREATES", "6"))
POLL_SECONDS = int(os.environ.get("POLL_SECONDS", "60"))
STUCK_REPLACE_RESOLVE_S = int(os.environ.get("STUCK_REPLACE_RESOLVE_S", "180"))
STUCK_CANCEL_CREATE_S = int(os.environ.get("STUCK_CANCEL_CREATE_S", "300"))


class PersistenceFatalError(BaseException):
    """Un-swallowable durability fault (post-replace dir fsync failure); immediately halts all broadcasts."""


def log(msg: str) -> None:
    ts = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(time.time() + 8 * 3600))
    print(f"[{ts} BJ] {msg}", flush=True)


def acquire_process_lock(operator_addr: str) -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    lock_path = DATA_DIR / f".factory.{operator_addr.lower()}.lock"
    fd = os.open(str(lock_path), os.O_CREAT | os.O_RDWR, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(fd)
        raise RuntimeError(f"FATAL: Another ailgns-topic-factory instance holds lock {lock_path}")
    os.ftruncate(fd, 0)
    os.write(fd, f"{os.getpid()}\n".encode("ascii"))
    return fd


HEX64_RE = re.compile(r"\A0x[0-9a-fA-F]{64}\Z")
HEX_RAW_RE = re.compile(r"\A0x[0-9a-fA-F]{2,}\Z")


def _is_hex64(v: object) -> bool:
    return isinstance(v, str) and bool(HEX64_RE.fullmatch(v))


def _is_raw_tx(v: object) -> bool:
    return isinstance(v, str) and bool(HEX_RAW_RE.fullmatch(v)) and (len(v) % 2 == 0)


def _is_nonneg_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v >= 0


def _is_pos_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v > 0


def _derive_raw_tx_hash(raw_tx: str) -> str:
    return "0x" + keccak(bytes.fromhex(raw_tx[2:])).hex()


def _rlp_decode_item(buf: bytes, pos: int) -> Tuple[object, int]:
    if pos >= len(buf):
        raise ValueError("Truncated RLP payload")
    b = buf[pos]
    if b <= 0x7F:
        return buf[pos : pos + 1], pos + 1
    if b <= 0xB7:
        ln = b - 0x80
        end = pos + 1 + ln
        if end > len(buf):
            raise ValueError("Truncated RLP short string")
        return buf[pos + 1 : end], end
    if b <= 0xBF:
        ll = b - 0xB7
        if pos + 1 + ll > len(buf):
            raise ValueError("Truncated RLP long string length")
        ln = int.from_bytes(buf[pos + 1 : pos + 1 + ll], "big")
        start = pos + 1 + ll
        end = start + ln
        if end > len(buf):
            raise ValueError("Truncated RLP long string")
        return buf[start:end], end
    if b <= 0xF7:
        ln = b - 0xC0
        start = pos + 1
        end = start + ln
    else:
        ll = b - 0xF7
        if pos + 1 + ll > len(buf):
            raise ValueError("Truncated RLP long list length")
        ln = int.from_bytes(buf[pos + 1 : pos + 1 + ll], "big")
        start = pos + 1 + ll
        end = start + ln
    if end > len(buf):
        raise ValueError("Truncated RLP list")
    items: List[object] = []
    cur = start
    while cur < end:
        item, cur = _rlp_decode_item(buf, cur)
        items.append(item)
    return items, end


def _decode_legacy_signed_tx(raw_tx: str) -> Dict[str, object]:
    """Deterministically decode a signed EIP-155 legacy transaction and recover its signer address."""
    raw = bytes.fromhex(raw_tx[2:])
    decoded, end = _rlp_decode_item(raw, 0)
    if end != len(raw) or not isinstance(decoded, list) or len(decoded) != 9:
        raise ValueError("Invalid legacy signed transaction RLP structure")
    if not all(isinstance(x, (bytes, bytearray)) for x in decoded):
        raise ValueError("Nested list inside legacy signed tx fields")
    f = [bytes(x) for x in decoded]
    nonce = int.from_bytes(f[0], "big") if f[0] else 0
    gas_price = int.from_bytes(f[1], "big") if f[1] else 0
    gas_lim = int.from_bytes(f[2], "big") if f[2] else 0
    if len(f[3]) != 20:
        raise ValueError(f"Expected 20-byte tx recipient, got {len(f[3])} bytes")
    to_addr = "0x" + f[3].hex()
    value = int.from_bytes(f[4], "big") if f[4] else 0
    data_hex = "0x" + f[5].hex()
    v_val = int.from_bytes(f[6], "big") if f[6] else 0
    if v_val < 35:
        raise ValueError(f"Non-EIP155 v={v_val} in signed transaction")
    chain_id = (v_val - 35) // 2
    signer = Account.recover_transaction(raw).lower()
    return {
        "nonce": nonce,
        "gasPrice": gas_price,
        "gas": gas_lim,
        "to": to_addr.lower(),
        "value": value,
        "data": data_hex.lower(),
        "chainId": chain_id,
        "signer": signer,
    }


def _expected_resolve_calldata(mid: int, kind: str, outcome: object, proof_hash: str) -> str:
    if kind == "refund_expired":
        return (SEL_REFUND_EXPIRED + encode(["uint256"], [int(mid)]).hex()).lower()
    if not _is_nonneg_int(outcome) or int(outcome) not in (1, 2, 3) or not _is_hex64(proof_hash):
        raise ValueError(f"Invalid resolve params for market {mid}: outcome={outcome!r} proof_hash={proof_hash!r}")
    return (
        SEL_RESOLVE_MARKET
        + encode(["uint256", "uint8", "bytes32"], [int(mid), int(outcome), bytes.fromhex(proof_hash[2:])]).hex()
    ).lower()


def _check_decoded_tx_purpose(
    txd: Dict[str, object],
    rec_kind: str,
    expected_nonce: int,
    expected_operator: Optional[str],
    is_cancel: bool,
    label: str,
    expected_calldatas: Optional[set] = None,
) -> None:
    if txd["chainId"] != CHAIN_ID:
        raise ValueError(f"{label} signed tx chainId={txd['chainId']} != {CHAIN_ID}")
    if txd["nonce"] != expected_nonce:
        raise ValueError(f"{label} signed tx nonce={txd['nonce']} != record nonce={expected_nonce}")
    if txd["value"] != 0:
        raise ValueError(f"{label} signed tx has non-zero value={txd['value']}")
    if expected_operator and txd["signer"] != expected_operator.lower():
        raise ValueError(f"{label} signed tx signer={txd['signer']} != operator={expected_operator.lower()}")
    to_l = str(txd["to"])
    data_l = str(txd["data"])
    is_self_cancel = bool(expected_operator and to_l == expected_operator.lower() and data_l == "0x")
    if is_cancel:
        if not is_self_cancel:
            raise ValueError(f"{label} cancel hash is not a 0-value self-transfer to operator")
        return
    if rec_kind == "pending_create":
        if to_l != TOPIC_CONTRACT.lower() or not data_l.startswith(SEL_CREATE_MARKET):
            raise ValueError(f"{label} create tx target/selector mismatch")
    elif rec_kind == "pending_resolve":
        if to_l != TOPIC_CONTRACT.lower() or not (
            data_l.startswith(SEL_RESOLVE_MARKET) or data_l.startswith(SEL_REFUND_EXPIRED)
        ):
            raise ValueError(f"{label} resolve/refund tx target/selector mismatch")
        if expected_calldatas is not None and data_l not in expected_calldatas:
            raise ValueError(f"{label} resolve/refund calldata does not match committed marketId/outcome/proofHash")
    elif rec_kind == "pending_aux":
        if data_l.startswith(SEL_APPROVE):
            allow_tokens = {DAI.lower(), AILGNS.lower(), LGNS.lower()}
            if to_l not in allow_tokens or len(data_l) != 138:
                raise ValueError(f"{label} approve tx target/length mismatch: to={to_l}")
            spender_hex = "0x" + data_l[34:74]
            if spender_hex != TOPIC_CONTRACT.lower():
                raise ValueError(f"{label} approve spender mismatch: {spender_hex}")
        elif data_l.startswith(SEL_CLAIM_MANY_FOR) or data_l.startswith(SEL_CLAIM_FOR):
            if to_l != TOPIC_CONTRACT.lower():
                raise ValueError(f"{label} claim tx target mismatch: to={to_l}")
        else:
            raise ValueError(f"{label} aux tx selector mismatch: {data_l[:10]}")


def _has_sig_evidence(v: dict) -> bool:
    """True if ANY signing, nonce, hash, gasPrice, or replacement field is present."""
    return bool(
        v.get("txHash")
        or v.get("txHashes")
        or v.get("rawTx")
        or v.get("rawByHash")
        or v.get("cancelHashes")
        or (v.get("signedAt") is not None)
        or (v.get("lastGasPrice") is not None)
        or (v.get("nonce") is not None)
    )


def _validate_signed_tx_record(
    rec: dict,
    label: str,
    rec_kind: str,
    expected_operator: Optional[str] = None,
    allow_derive_missing_hashes: bool = False,
    expected_calldatas: Optional[set] = None,
    expected_cur_calldata: Optional[str] = None,
) -> None:
    if not isinstance(rec, dict):
        raise ValueError(f"Invalid {label}: expected dict")
    if not _is_nonneg_int(rec.get("nonce")):
        raise ValueError(f"Invalid {label}.nonce")
    if not _is_raw_tx(rec.get("rawTx")):
        raise ValueError(f"Invalid {label}.rawTx")
    if not _is_pos_int(rec.get("signedAt")):
        raise ValueError(f"Invalid {label}.signedAt")
    if not _is_pos_int(rec.get("lastGasPrice")):
        raise ValueError(f"Invalid {label}.lastGasPrice")

    derived_h = _derive_raw_tx_hash(rec["rawTx"]).lower()
    tx_hash = rec.get("txHash")
    if not tx_hash and allow_derive_missing_hashes:
        rec["txHash"] = derived_h
        tx_hash = derived_h
    if not _is_hex64(tx_hash) or tx_hash.lower() != derived_h:
        raise ValueError(f"Mismatched {label}.txHash vs keccak(rawTx): txHash={tx_hash!r} derived={derived_h}")
    rec["txHash"] = derived_h

    txh_list = rec.get("txHashes")
    if txh_list is None and allow_derive_missing_hashes:
        txh_list = [derived_h]
    if not isinstance(txh_list, list) or not txh_list or not all(_is_hex64(x) for x in txh_list):
        raise ValueError(f"Invalid {label}.txHashes")
    norm_hashes: List[str] = []
    txh_set = set()
    for x in txh_list:
        xl = x.lower()
        if xl not in txh_set:
            txh_set.add(xl)
            norm_hashes.append(xl)
    if derived_h not in txh_set:
        if allow_derive_missing_hashes:
            norm_hashes.append(derived_h)
            txh_set.add(derived_h)
        else:
            raise ValueError(f"{label}.txHash missing from txHashes")
    rec["txHashes"] = norm_hashes

    cancel_set = set()
    if "cancelHashes" in rec:
        ch = rec["cancelHashes"]
        if not isinstance(ch, list) or not all(_is_hex64(x) and x.lower() in txh_set for x in ch):
            raise ValueError(f"Invalid {label}.cancelHashes")
        rec["cancelHashes"] = [x.lower() for x in ch]
        cancel_set = set(rec["cancelHashes"])

    cur_txd = _decode_legacy_signed_tx(rec["rawTx"])
    if int(cur_txd["gasPrice"]) != int(rec["lastGasPrice"]):
        raise ValueError(f"{label} signed tx gasPrice={cur_txd['gasPrice']} != lastGasPrice={rec['lastGasPrice']}")
    cur_allowed = ({expected_cur_calldata} if expected_cur_calldata else expected_calldatas)
    _check_decoded_tx_purpose(
        cur_txd,
        rec_kind,
        int(rec["nonce"]),
        expected_operator,
        derived_h in cancel_set,
        label,
        expected_calldatas=cur_allowed,
    )

    rbh = rec.get("rawByHash")
    norm_rbh: Dict[str, str] = {}
    if rbh is None:
        norm_rbh[derived_h] = rec["rawTx"]
    else:
        if not isinstance(rbh, dict):
            raise ValueError(f"Invalid {label}.rawByHash")
        for hk, rv in rbh.items():
            if not _is_hex64(hk) or not _is_raw_tx(rv):
                raise ValueError(f"Invalid {label}.rawByHash entry {hk!r}")
            hl = hk.lower()
            if _derive_raw_tx_hash(rv).lower() != hl:
                raise ValueError(f"Mismatched {label}.rawByHash digest for {hk!r}")
            if hl not in txh_set:
                raise ValueError(f"{label}.rawByHash key {hk!r} not in txHashes")
            txd_i = _decode_legacy_signed_tx(rv)
            _check_decoded_tx_purpose(
                txd_i,
                rec_kind,
                int(rec["nonce"]),
                expected_operator,
                hl in cancel_set,
                f"{label}.rawByHash[{hl[:10]}]",
                expected_calldatas=expected_calldatas,
            )
            norm_rbh[hl] = rv
        if derived_h not in norm_rbh:
            norm_rbh[derived_h] = rec["rawTx"]
        elif norm_rbh[derived_h].lower() != rec["rawTx"].lower():
            raise ValueError(f"{label}.rawByHash[{derived_h}] disagrees with rawTx")
    if set(norm_rbh.keys()) != txh_set:
        missing = sorted(txh_set - set(norm_rbh.keys()))
        raise ValueError(f"{label}.txHashes contains hashes without verified rawTx in rawByHash: {missing[:3]}")
    rec["rawByHash"] = norm_rbh


def _validate_proof_verify_queue(pv: object, label: str) -> None:
    if not isinstance(pv, dict):
        raise ValueError(f"Invalid {label}: expected dict")
    txhs = pv.get("txHashes")
    if not isinstance(txhs, list) or not txhs or not all(_is_hex64(x) for x in txhs):
        raise ValueError(f"Invalid {label}.txHashes")
    txh_set = {x.lower() for x in txhs}
    pv["txHashes"] = [x.lower() for x in txhs]
    ch = pv.get("cancelHashes", [])
    if not isinstance(ch, list) or not all(_is_hex64(x) and x.lower() in txh_set for x in ch):
        raise ValueError(f"Invalid {label}.cancelHashes")
    pv["cancelHashes"] = [x.lower() for x in ch]
    if not _is_nonneg_int(pv.get("attempts", 0)):
        raise ValueError(f"Invalid {label}.attempts")
    if not _is_hex64(pv.get("onchainProofHash")):
        raise ValueError(f"Invalid {label}.onchainProofHash")
    if not isinstance(pv.get("proof_nonce"), str) or not pv["proof_nonce"]:
        raise ValueError(f"Invalid {label}.proof_nonce")
    cands = pv.get("proof_candidates")
    if not isinstance(cands, list):
        raise ValueError(f"Invalid {label}.proof_candidates")
    for idx, cand in enumerate(cands):
        if (
            not isinstance(cand, dict)
            or not _is_hex64(cand.get("proof_hash"))
            or not isinstance(cand.get("proof_core"), dict)
        ):
            raise ValueError(f"Invalid {label}.proof_candidates[{idx}]")


def _validate_state_schema(data: object, expected_operator: Optional[str] = None) -> dict:
    if not isinstance(data, dict):
        raise ValueError("Root state must be dict")
    if "chainId" in data and data["chainId"] != CHAIN_ID:
        raise ValueError(f"State chainId mismatch: got {data['chainId']!r} expected {CHAIN_ID}")
    if expected_operator and "operator" in data:
        if not isinstance(data["operator"], str) or data["operator"].lower() != expected_operator.lower():
            raise ValueError(f"State operator mismatch: got {data['operator']!r} expected {expected_operator}")
    markets = data.get("markets")
    pending = data.get("pending", {})
    daily = data.get("daily", {})
    claimed_done = data.get("claimed_done", [])
    quarantine = data.get("quarantine", {})
    if not isinstance(markets, dict):
        raise ValueError("markets must be dict")
    for k, v in markets.items():
        if not isinstance(k, str) or not k.isdigit() or not isinstance(v, dict):
            raise ValueError(f"Invalid market record for key={k!r}")
        if "createdBlock" in v and not _is_nonneg_int(v["createdBlock"]):
            raise ValueError(f"Invalid createdBlock on market {k}")
        if "spec" in v and v["spec"] is not None and not isinstance(v["spec"], dict):
            raise ValueError(f"Invalid spec on market {k}")
        if "api_payload" in v and v["api_payload"] is not None and not isinstance(v["api_payload"], dict):
            raise ValueError(f"Invalid api_payload on market {k}")
        if "pending_resolve" in v and v["pending_resolve"] is not None:
            pr = v["pending_resolve"]
            if not isinstance(pr, dict) or not isinstance(pr.get("proof_core"), dict) or not _is_hex64(pr.get("proof_hash")):
                raise ValueError(f"Invalid pending_resolve proof fields on market {k}")
            if ("topicHash" not in pr or pr["topicHash"] is None) and _is_hex64(v.get("topicHash")):
                pr["topicHash"] = str(v["topicHash"]).lower()
            if ("resolveTime" not in pr or pr["resolveTime"] is None) and _is_pos_int(v.get("resolveTime")):
                pr["resolveTime"] = int(v["resolveTime"])
            if not _is_hex64(pr.get("topicHash")) or not _is_pos_int(pr.get("resolveTime")):
                raise ValueError(f"Invalid pending_resolve identity (topicHash/resolveTime) on market {k}")
            pr["topicHash"] = str(pr["topicHash"]).lower()
            pr_kind = str(pr.get("kind", "resolve"))
            if pr_kind not in ("resolve", "refund_expired"):
                raise ValueError(f"Invalid pending_resolve.kind on market {k}: {pr_kind!r}")
            cur_cd = _expected_resolve_calldata(int(k), pr_kind, pr.get("outcome"), pr["proof_hash"])
            if pr.get("calldata") is not None and str(pr["calldata"]).lower() != cur_cd:
                raise ValueError(f"Mismatched pending_resolve.calldata on market {k}")
            pr["calldata"] = cur_cd
            allowed_cds = {cur_cd, _expected_resolve_calldata(int(k), "refund_expired", 3, "0x" + ("0" * 64))}
            raw_cands = pr.get("proof_candidates")
            if raw_cands is None:
                pr["proof_candidates"] = []
            elif not isinstance(raw_cands, list):
                quarantine[f"proof_cands_{k}"] = {"marketId": int(k), "reason": "proof_candidates_not_list", "raw": raw_cands}
                pr["proof_candidates"] = []
                data["_quarantined_on_load"] = True
            else:
                clean_cands = []
                for c_idx, cand in enumerate(raw_cands):
                    if (
                        isinstance(cand, dict)
                        and _is_hex64(cand.get("proof_hash"))
                        and isinstance(cand.get("proof_core"), dict)
                    ):
                        clean_cands.append(cand)
                        c_oc = cand.get("outcome")
                        ocs = (int(c_oc),) if (_is_nonneg_int(c_oc) and int(c_oc) in (1, 2, 3)) else (1, 2, 3)
                        for oc in ocs:
                            allowed_cds.add(_expected_resolve_calldata(int(k), "resolve", oc, cand["proof_hash"]))
                    else:
                        quarantine[f"proof_cand_{k}_{c_idx}"] = {"marketId": int(k), "reason": "malformed_candidate", "raw": cand}
                        data["_quarantined_on_load"] = True
                pr["proof_candidates"] = clean_cands
            _validate_signed_tx_record(
                pr,
                f"markets[{k}].pending_resolve",
                "pending_resolve",
                expected_operator,
                expected_calldatas=allowed_cds,
                expected_cur_calldata=cur_cd,
            )
        if "pending_proof_verify" in v and v["pending_proof_verify"] is not None:
            try:
                _validate_proof_verify_queue(v["pending_proof_verify"], f"markets[{k}].pending_proof_verify")
            except Exception as pv_err:
                quarantine[f"proof_verify_{k}"] = {
                    "marketId": int(k),
                    "reason": str(pv_err),
                    "raw": v.pop("pending_proof_verify", None),
                }
                data["_quarantined_on_load"] = True
                log(f"ALERT: Quarantined malformed pending_proof_verify on marketId={k} during load: {pv_err}")
    if not isinstance(pending, dict):
        raise ValueError("pending must be dict")
    for k, v in pending.items():
        if not isinstance(k, str) or not isinstance(v, dict):
            raise ValueError(f"Invalid pending record for key={k!r}")
        if (
            not isinstance(v.get("key"), str)
            or not isinstance(v.get("token"), str)
            or not _is_pos_int(v.get("resolveTime"))
            or not isinstance(v.get("spec"), dict)
            or not isinstance(v.get("api_payload"), dict)
        ):
            raise ValueError(f"Pending record {k} missing required market fields")
        if _has_sig_evidence(v):
            _validate_signed_tx_record(
                v, f"pending[{k}]", "pending_create", expected_operator, allow_derive_missing_hashes=True
            )
    if not isinstance(daily, dict):
        raise ValueError("daily must be dict")
    for k, v in daily.items():
        if not isinstance(k, str) or not _is_nonneg_int(v):
            raise ValueError(f"Invalid daily counter {k!r}={v!r}")
    if not isinstance(claimed_done, list) or not all(_is_nonneg_int(x) for x in claimed_done):
        raise ValueError("claimed_done must be list[int]")
    if not isinstance(quarantine, dict):
        raise ValueError("quarantine must be dict")
    data["chainId"] = CHAIN_ID
    if expected_operator:
        data["operator"] = expected_operator.lower()
    data["pending"] = pending
    data["daily"] = daily
    data["claimed_done"] = claimed_done
    data["quarantine"] = quarantine
    aux = data.get("pending_aux")
    if aux is not None:
        _validate_signed_tx_record(aux, "pending_aux", "pending_aux", expected_operator)
    else:
        data["pending_aux"] = None
    return data


def load_state_fail_closed(
    allow_missing_with_onchain: bool = False,
    own_onchain_count: int = 0,
    expected_operator: Optional[str] = None,
) -> dict:
    if not STATE_FILE.exists():
        if own_onchain_count > 0 and not allow_missing_with_onchain:
            raise RuntimeError(
                f"FATAL: Missing state file {STATE_FILE} while {own_onchain_count} own markets exist on-chain. "
                "Check volume mount or pass --init explicitly."
            )
        return {
            "chainId": CHAIN_ID,
            "operator": expected_operator.lower() if expected_operator else "",
            "markets": {},
            "pending": {},
            "pending_aux": None,
            "daily": {},
            "claimed_done": [],
            "quarantine": {},
        }
    try:
        raw = json.loads(STATE_FILE.read_text("utf-8"))
        validated = _validate_state_schema(raw, expected_operator=expected_operator)
        if validated.pop("_quarantined_on_load", False):
            save_state(validated)
        return validated
    except Exception as e:
        backup = STATE_FILE.with_suffix(f".corrupt.{int(time.time())}.json")
        try:
            shutil.copy2(STATE_FILE, backup)
        except Exception:
            pass
        raise RuntimeError(f"FATAL: Corrupt state file {STATE_FILE} (backed up to {backup}): {e}")


def save_state(st: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = STATE_FILE.with_suffix(f".tmp.{os.getpid()}")
    data = json.dumps(st, ensure_ascii=False, indent=2).encode("utf-8")
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, STATE_FILE)
    try:
        dir_fd = os.open(str(DATA_DIR), os.O_RDONLY)
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)
    except OSError as fe:
        raise PersistenceFatalError(
            f"FATAL: dir fsync failed after atomic replace ({fe}); halting all tx broadcasts until disk verified"
        ) from fe


def today_bj() -> str:
    return time.strftime("%Y-%m-%d", time.gmtime(time.time() + 8 * 3600))


def has_any_in_flight(st: dict) -> bool:
    """Account-level mutex: true if ANY create, resolve/refund, approve, or claim tx is in-flight."""
    if st.get("pending") or st.get("pending_aux"):
        return True
    for rec in st.get("markets", {}).values():
        if isinstance(rec, dict) and rec.get("pending_resolve"):
            return True
    return False


def _atomic_persist_mutation(st: dict, mutator: Callable[[dict], None]) -> None:
    cand = copy.deepcopy(st)
    mutator(cand)
    _validate_state_schema(cand, expected_operator=cand.get("operator") or None)
    cand.pop("_quarantined_on_load", None)
    save_state(cand)
    mutator(st)


def _assert_no_inflight_on_disk() -> None:
    if not STATE_FILE.exists():
        raise RuntimeError(f"Missing state file {STATE_FILE}; refusing new send_tx fail-closed")
    raw = json.loads(STATE_FILE.read_text("utf-8"))
    if has_any_in_flight(raw):
        raise RuntimeError("Persistent in-flight tx exists in specs.json; refusing new send_tx")


def _make_replace_guard(operator_addr: str) -> Callable[[int, str, str], None]:
    op_low = operator_addr.lower()

    def _guard(nonce: int, to_addr: str, data_hex: str) -> None:
        if not STATE_FILE.exists():
            raise RuntimeError(f"Refusing replacement for nonce={nonce}: missing state file")
        raw = json.loads(STATE_FILE.read_text("utf-8"))
        to_l = to_addr.lower()
        data_l = (data_hex or "0x").lower()
        is_self_cancel = (to_l == op_low) and (data_l == "0x")

        aux = raw.get("pending_aux")
        if isinstance(aux, dict) and aux.get("nonce") == int(nonce) and _is_raw_tx(aux.get("rawTx")):
            txd = _decode_legacy_signed_tx(aux["rawTx"])
            if (
                txd["nonce"] == int(nonce)
                and txd["signer"] == op_low
                and txd["chainId"] == CHAIN_ID
                and txd["value"] == 0
                and is_self_cancel
            ):
                return

        for prec in (raw.get("pending") or {}).values():
            if isinstance(prec, dict) and prec.get("nonce") == int(nonce) and _is_raw_tx(prec.get("rawTx")):
                txd = _decode_legacy_signed_tx(prec["rawTx"])
                if (
                    txd["nonce"] == int(nonce)
                    and txd["signer"] == op_low
                    and txd["chainId"] == CHAIN_ID
                    and txd["value"] == 0
                    and is_self_cancel
                ):
                    return

        for mid_s, mrec in (raw.get("markets") or {}).items():
            pr = mrec.get("pending_resolve") if isinstance(mrec, dict) else None
            if isinstance(pr, dict) and pr.get("nonce") == int(nonce) and _is_raw_tx(pr.get("rawTx")):
                txd = _decode_legacy_signed_tx(pr["rawTx"])
                if (
                    txd["nonce"] != int(nonce)
                    or txd["signer"] != op_low
                    or txd["chainId"] != CHAIN_ID
                    or txd["value"] != 0
                ):
                    continue
                if is_self_cancel:
                    return
                if to_l == TOPIC_CONTRACT.lower():
                    exp_data = (SEL_REFUND_EXPIRED + encode(["uint256"], [int(mid_s)]).hex()).lower()
                    if data_l == exp_data:
                        q_blk, q_ts = get_quorum_head_block()
                        chain_m = get_market_quorum(int(mid_s), block_tag=hex(q_blk))
                        chain_rt = int(chain_m["resolveTime"])
                        if chain_rt <= 0:
                            raise RuntimeError(f"Refusing refundExpired replacement: invalid on-chain resolveTime on market {mid_s}")
                        if q_ts < chain_rt + 86400:
                            raise RuntimeError(f"Refusing premature refundExpired replacement on market {mid_s} (q_ts={q_ts} < {chain_rt + 86400})")
                        return
                    if to_l == str(txd["to"]) and data_l == str(txd["data"]):
                        return

        raise RuntimeError(
            f"Refusing unauthorized/stale replacement for nonce={nonce} (to={to_addr}, data={data_l[:10]})"
        )

    return _guard


def _rebroadcast_tracked(op: OperatorClient, rec: dict, cancel_only: bool = False) -> Optional[str]:
    """Rebroadcast persisted rawTx (strictly latest rawTx, or cancelHashes-only when cancel_only=True)."""
    raws: List[str] = []
    seen = set()
    rbh = rec.get("rawByHash")
    rbh_low = {str(k).lower(): v for k, v in rbh.items()} if isinstance(rbh, dict) else {}
    if cancel_only:
        for ch in reversed(list(rec.get("cancelHashes") or [])):
            rv = rbh_low.get(str(ch).lower())
            if isinstance(rv, str) and rv.startswith("0x") and rv.lower() not in seen:
                raws.append(rv)
                seen.add(rv.lower())
    else:
        cur = rec.get("rawTx")
        if isinstance(cur, str) and cur.startswith("0x"):
            raws.append(cur)
    for rv in raws:
        res = op.rebroadcast_raw_tx(rv)
        if res is not None:
            return res
    return None


def _make_aux_hooks(st: dict):
    def _on_signed(kind: str, to_addr: str, calldata: str, nonce: int, raw_hex: str, gp: int, txh: str) -> None:
        hl = txh.lower()
        signed_now = int(time.time())

        def _mut(s: dict) -> None:
            s["pending_aux"] = {
                "kind": kind,
                "to": to_addr,
                "calldata": calldata,
                "nonce": int(nonce),
                "txHash": hl,
                "txHashes": [hl],
                "rawTx": raw_hex,
                "rawByHash": {hl: raw_hex},
                "lastGasPrice": int(gp),
                "signedAt": signed_now,
                "rebroadcastCount": 0,
            }

        _atomic_persist_mutation(st, _mut)

    def _on_finalized(txh: str, _ok: bool) -> None:
        hl = txh.lower()
        aux = st.get("pending_aux")
        if isinstance(aux, dict) and hl in {str(x).lower() for x in (aux.get("txHashes") or [])}:
            _atomic_persist_mutation(st, lambda s: s.__setitem__("pending_aux", None))

    return _on_signed, _on_finalized


def _clamped_bump_gp(op: OperatorClient, last_gp: int, is_cancel: bool = False) -> int:
    """Compute a fee-bumped gasPrice strictly clamped to cap; reserves 20% headroom below MAX_GAS_PRICE_WEI for cancel replacements."""
    try:
        qgp = op.get_quorum_gas_price()
    except Exception:
        qgp = last_gp
    cap = MAX_GAS_PRICE_WEI if is_cancel else max(1, (MAX_GAS_PRICE_WEI * 80) // 100)
    return min(cap, max(qgp, (int(last_gp) * 125) // 100, int(last_gp) + 1_000_000_000))


def reconcile_pending_aux(op: OperatorClient, st: dict) -> None:
    """Reconcile any in-flight approve / claimManyFor / claimFor transaction before allowing new writes."""
    aux = st.get("pending_aux")
    if not isinstance(aux, dict):
        return
    tx_hashes = list(aux.get("txHashes") or ([] if not aux.get("txHash") else [aux["txHash"]]))
    nonce = aux.get("nonce")
    raw_tx = aux.get("rawTx")
    wall_now = int(time.time())
    try:
        mh, rc = _find_mined_receipt(op, tx_hashes)
        if rc is not None:
            _atomic_persist_mutation(st, lambda s: s.__setitem__("pending_aux", None))
            log(f"Reconciled pending_aux ({aux.get('kind')}) tx={mh[:12]}… status={rc['status']}")
            return
        chk_blk, _ = get_quorum_head_block()
        confirmed_nonce, _ = op.get_confirmed_nonce(pinned_block=chk_blk)
        if confirmed_nonce > int(nonce):
            _, rc2 = _find_mined_receipt(op, tx_hashes)
            _atomic_persist_mutation(st, lambda s: s.__setitem__("pending_aux", None))
            log(f"Cleared {'confirmed' if rc2 is not None else 'nonce-consumed'} pending_aux ({aux.get('kind')}) at blk={chk_blk}")
            return
        signed_at = int(aux["signedAt"])
        last_gp = int(aux["lastGasPrice"])
        bump_gp = _clamped_bump_gp(op, last_gp, is_cancel=True)
        has_cancel = bool(aux.get("cancelHashes"))
        allow_cap_first_cancel = (not has_cancel) and (last_gp >= MAX_GAS_PRICE_WEI) and (bump_gp == MAX_GAS_PRICE_WEI)
        if wall_now - signed_at >= STUCK_REPLACE_RESOLVE_S and (bump_gp > last_gp or allow_cap_first_cancel):
            persist_ok = {"ok": False}

            def _on_aux_bump(nh: str, _n: int, n_raw: str, n_gp: int) -> None:
                _atomic_persist_mutation(
                    st, lambda s: _apply_replacement_tx(s["pending_aux"], nh.lower(), n_raw, n_gp, wall_now, tx_hashes, is_cancel=True)
                )
                persist_ok["ok"] = True

            try:
                nh = op.build_and_broadcast_replacement(op.address, "0x", int(nonce), bump_gp, on_signed=_on_aux_bump)
                log(f"Self-cancelled stuck pending_aux ({aux.get('kind')}) nonce={nonce} tx={nh[:12]}…")
                return
            except Exception as be:
                if not persist_ok["ok"]:
                    log(f"ALERT: pending_aux fee-bump aborted before/during persistence ({be}); skipping rebroadcast")
                    return
                log(f"ALERT: pending_aux fee-bump broadcast failed ({be}); falling back to rebroadcasting persisted rawTxs")
        aux_cur = st.get("pending_aux")
        if isinstance(aux_cur, dict):
            _atomic_persist_mutation(
                st, lambda s: s["pending_aux"].__setitem__("rebroadcastCount", int(s["pending_aux"].get("rebroadcastCount", 0)) + 1)
            )
            rb = _rebroadcast_tracked(op, st["pending_aux"])
            log(f"Rebroadcast pending_aux ({st['pending_aux'].get('kind')}) nonce={nonce} -> {rb}")
    except Exception as e:
        log(f"Deferring pending_aux reconciliation: {e}")


def _record_is_claimed_done(st: dict, mid: int, onchain_topic_hash: Optional[str] = None) -> bool:
    rec = st.get("markets", {}).get(str(mid))
    if onchain_topic_hash is not None:
        if not _is_hex64(onchain_topic_hash) or not isinstance(rec, dict) or rec.get("claimed_done") is not True:
            return False
        ch = str(rec.get("claimed_done_hash") or "").lower()
        return _is_hex64(ch) and ch == onchain_topic_hash.lower()
    if isinstance(rec, dict) and rec.get("claimed_done") is True:
        return True
    return mid in st.get("claimed_done", [])


def _mark_claimed_done(st: dict, mid: int, onchain_topic_hash: Optional[str] = None) -> None:
    rec = st.setdefault("markets", {}).setdefault(str(mid), {"createdBlock": DEPLOY_BLOCK})
    rec["claimed_done"] = True
    if onchain_topic_hash:
        rec["claimed_done_hash"] = onchain_topic_hash.lower()
    cd = st.setdefault("claimed_done", [])
    if mid not in cd:
        cd.append(mid)


def _find_mined_receipt(op: OperatorClient, hashes: List[str]) -> Tuple[Optional[str], Optional[Dict[str, object]]]:
    for h in hashes:
        if not h:
            continue
        rc = op.get_tx_receipt_quorum(h)
        if rc is not None:
            return h, rc
    return None, None


def _market_rec_from_pending(prec: dict, th: str, created_blk: int, create_tx: str) -> dict:
    return {
        "key": prec["key"],
        "token": prec["token"],
        "resolveTime": prec["resolveTime"],
        "spec": prec["spec"],
        "topicHash": th,
        "api_payload": prec["api_payload"],
        "meta_nonce": prec.get("meta_nonce") or secrets.token_hex(16),
        "meta_synced": False,
        "createdBlock": int(created_blk),
        "createTx": create_tx,
        "seedEach": str(prec.get("seedEach", "0")),
    }


def _make_pending_resolve(
    kind: str, outcome: int, fresh_m: dict, proof_core: dict, ph: str, proof_nonce: str,
    txh: str, nonce: int, raw_hex: str, calldata: str, gp: int, signed_now: int,
) -> dict:
    hl = txh.lower()
    return {
        "kind": kind,
        "outcome": int(outcome),
        "topicHash": str(fresh_m["topicHash"]).lower(),
        "resolveTime": int(fresh_m["resolveTime"]),
        "proof_core": proof_core,
        "proof_hash": ph,
        "proof_nonce": proof_nonce,
        "txHash": hl,
        "txHashes": [hl],
        "nonce": int(nonce),
        "rawTx": raw_hex,
        "rawByHash": {hl: raw_hex},
        "calldata": calldata,
        "lastGasPrice": int(gp),
        "signedAt": signed_now,
        "rebroadcastCount": 0,
    }


def _overdue_proof_core(resolve_ts: int) -> dict:
    return {
        "actualValue": "超过 24 小时未揭晓",
        "summary": "盘口已超过约定揭晓时间 24 小时，守护进程自动调用合约免许可逾期退款接口，执行 0% 手续费 100% 原币退还。",
        "sourceUrl": "",
        "verifiedAt": int(resolve_ts) * 1000,
    }


def _apply_replacement_tx(
    p: dict, hl: str, raw_hex: str, gp: int, wall_now: int, base_hashes: List[str], is_cancel: bool = False
) -> None:
    p.setdefault("txHashes", list(base_hashes))
    if hl not in {str(x).lower() for x in p["txHashes"]}:
        p["txHashes"].append(hl)
    if is_cancel:
        if not isinstance(p.get("cancelHashes"), list):
            p["cancelHashes"] = []
        if hl not in p["cancelHashes"]:
            p["cancelHashes"].append(hl)
    p.setdefault("rawByHash", {})[hl] = raw_hex
    p["txHash"] = hl
    p["rawTx"] = raw_hex
    p["lastGasPrice"] = int(gp)
    p["signedAt"] = wall_now


def _commit_created_market(s: dict, mid: int, prec: dict, th: str, created_blk: int, create_tx: str, now_s: int) -> bool:
    """Safely insert/merge created market (backfilling stubs, preserving min createdBlock, quarantining conflicts)."""
    mkts = s.setdefault("markets", {})
    ms = str(mid)
    new_rec = _market_rec_from_pending(prec, th, created_blk, create_tx)
    existing = mkts.get(ms)
    if existing is None:
        mkts[ms] = new_rec
        s.get("pending", {}).pop(th, None)
        return True
    ex_th = str(existing.get("topicHash") or "").lower()
    if ex_th and ex_th != th.lower():
        qkey = f"conflict_{th[:14]}_{ms}_{now_s}"
        s.setdefault("quarantine", {})[qkey] = dict(
            prec,
            quarantineReason="marketId_topicHash_conflict",
            marketId=int(mid),
            existingTopicHash=ex_th,
            priorMarketSnapshot=copy.deepcopy(existing),
        )
        existing.pop("claimed_done", None)
        existing.pop("claimed_done_hash", None)
        existing.pop("bettors_cache", None)
        existing["createdBlock"] = DEPLOY_BLOCK
        existing["sync_paused"] = True
        cd = s.get("claimed_done")
        if isinstance(cd, list) and int(mid) in cd:
            cd.remove(int(mid))
        s.get("pending", {}).pop(th, None)
        return False
    for fld in ("key", "token", "resolveTime", "spec", "topicHash", "api_payload", "meta_nonce", "seedEach"):
        if not existing.get(fld) and new_rec.get(fld) is not None:
            existing[fld] = new_rec[fld]
    if "meta_synced" not in existing:
        existing["meta_synced"] = False
    if create_tx and not existing.get("createTx"):
        existing["createTx"] = create_tx
    ex_blk = existing.get("createdBlock")
    if not _is_pos_int(ex_blk) or int(ex_blk) < DEPLOY_BLOCK:
        existing["createdBlock"] = int(created_blk)
    else:
        existing["createdBlock"] = min(int(ex_blk), int(created_blk))
    s.get("pending", {}).pop(th, None)
    return True


def reconcile_pending(op: OperatorClient, st: dict, onchain: List[Tuple[int, dict]]) -> None:
    """Reconcile write-ahead pending creations: receipt & MarketCreated first, then pinned-block nonce verification."""
    if not st.get("pending"):
        return
    changed = False
    wall_now = int(time.time())
    for th in list(st.get("pending", {}).keys()):
        prec = st.get("pending", {}).get(th)
        if not isinstance(prec, dict):
            continue
        tx_hashes = list(prec.get("txHashes") or ([] if not prec.get("txHash") else [prec["txHash"]]))
        cancel_set = {str(x).lower() for x in (prec.get("cancelHashes") or [])}

        if not tx_hashes:
            if _has_sig_evidence(prec):
                if _is_raw_tx(prec.get("rawTx")) and _is_nonneg_int(prec.get("nonce")):
                    derived_h = _derive_raw_tx_hash(prec["rawTx"])
                    tx_hashes = [derived_h]
                    prec["txHashes"] = [derived_h]
                    prec["txHash"] = derived_h
                    if not isinstance(prec.get("rawByHash"), dict):
                        prec["rawByHash"] = {}
                    prec["rawByHash"][derived_h] = prec["rawTx"]
                    changed = True
                else:
                    log(f"ALERT: Signed pending record {th[:12]}… has signature evidence without valid rawTx/nonce; holding mutex fail-closed")
                    continue
            else:
                st.get("pending", {}).pop(th, None)
                changed = True
                log(f"Cleared purely unsigned pending intent topicHash={th[:12]}…")
                continue

        nonce = prec.get("nonce")
        try:
            mined_h, rc = _find_mined_receipt(op, tx_hashes)
        except Exception as e:
            log(f"Pending tx receipt check deferred ({tx_hashes[0][:12]}…): {e}")
            continue

        if rc is not None:
            if rc["status"] == 1:
                if mined_h and mined_h.lower() in cancel_set:
                    day = prec.get("day")
                    if day and day in st.get("daily", {}) and st["daily"][day] > 0:
                        st["daily"][day] -= 1
                    st.get("pending", {}).pop(th, None)
                    changed = True
                    log(f"Confirmed self-cancel replacement {mined_h[:12]}… for stuck create {th[:12]}…")
                    continue
                try:
                    mid = parse_market_created_from_receipt(rc, th)
                except Exception as pe:
                    log(f"ALERT: parse_market_created_from_receipt failed on {mined_h}: {pe}")
                    continue
                if mid > 0:
                    ok_m = _commit_created_market(st, mid, prec, th, int(rc["blockNumber"]), mined_h or tx_hashes[0], wall_now)
                    changed = True
                    log(f"{'Recovered' if ok_m else 'ALERT: Conflict quarantined for'} marketId={mid} from receipt {mined_h[:12]}…")
                    continue
                try:
                    _, blk_markets = get_all_markets(pinned_block=int(rc["blockNumber"]))
                    blk_hit = next(
                        (
                            mid_b for mid_b, mb in blk_markets
                            if mb["creator"].lower() == op.address.lower()
                            and mb["topicHash"].lower() == th.lower()
                            and (
                                str(mid_b) not in st["markets"]
                                or not st["markets"][str(mid_b)].get("spec")
                                or not st["markets"][str(mid_b)].get("api_payload")
                            )
                        ),
                        0,
                    )
                    if blk_hit > 0:
                        _commit_created_market(st, blk_hit, prec, th, int(rc["blockNumber"]), mined_h or tx_hashes[0], wall_now)
                        changed = True
                        log(f"Recovered marketId={blk_hit} via pinned-block check for {mined_h[:12]}…")
                        continue
                    st.setdefault("quarantine", {})[th] = dict(
                        prec,
                        quarantineReason="confirmed_tx_missing_MarketCreated",
                        minedTx=mined_h,
                        minedBlock=int(rc["blockNumber"]),
                    )
                    st.get("pending", {}).pop(th, None)
                    changed = True
                    log(f"ALERT: Quarantined confirmed tx {mined_h} missing expected MarketCreated({th[:12]}…) to avoid mutex wedge")
                except Exception as qe:
                    log(f"ALERT: Confirmed tx {mined_h} missing expected MarketCreated({th[:12]}…); quarantine check deferred: {qe}")
            else:
                day = prec.get("day")
                if day and day in st.get("daily", {}) and st["daily"][day] > 0:
                    st["daily"][day] -= 1
                st.get("pending", {}).pop(th, None)
                changed = True
                log(f"Dropped confirmed reverted pending tx {mined_h[:12]}…")
            continue

        if nonce is not None:
            try:
                chk_blk, _ = get_quorum_head_block()
                confirmed_nonce, _ = op.get_confirmed_nonce(pinned_block=chk_blk)
                if confirmed_nonce <= int(nonce):
                    signed_at = int(prec.get("signedAt", prec.get("createdAt", wall_now)))
                    last_gp = int(prec.get("lastGasPrice", 1_000_000_000))
                    bump_gp = _clamped_bump_gp(op, last_gp, is_cancel=True)
                    has_cancel = bool(prec.get("cancelHashes"))
                    allow_cap_first_cancel = (not has_cancel) and (last_gp >= MAX_GAS_PRICE_WEI) and (bump_gp == MAX_GAS_PRICE_WEI)
                    if wall_now - signed_at >= STUCK_CANCEL_CREATE_S and (bump_gp > last_gp or allow_cap_first_cancel):
                        persist_ok = {"ok": False}

                        def _on_cancel_signed(ch: str, _n: int, c_raw: str, c_gp: int, _th: str = th) -> None:
                            _atomic_persist_mutation(
                                st, lambda s: _apply_replacement_tx(s["pending"][_th], ch.lower(), c_raw, c_gp, wall_now, tx_hashes, is_cancel=True)
                            )
                            persist_ok["ok"] = True

                        try:
                            ch = op.build_and_broadcast_replacement(
                                op.address, "0x", int(nonce), bump_gp, on_signed=_on_cancel_signed
                            )
                            log(f"Submitted same-nonce self-cancel replacement {ch[:12]}… for stuck create nonce={nonce}")
                            continue
                        except Exception as ce:
                            if not persist_ok["ok"]:
                                log(f"ALERT: stuck create replacement aborted before/during persistence ({ce}); skipping rebroadcast")
                                continue
                            log(f"ALERT: stuck create replacement broadcast failed ({ce}); falling back to persisted rawTxs")
                    _atomic_persist_mutation(
                        st, lambda s, _th=th: s["pending"][_th].__setitem__("rebroadcastCount", int(s["pending"][_th].get("rebroadcastCount", 0)) + 1)
                    )
                    rb = _rebroadcast_tracked(op, st["pending"][th])
                    log(f"Rebroadcast pending create tx {tx_hashes[-1][:12]}… (nonce={nonce}, gp={last_gp}) -> {rb}")
                    continue

                mh2, rc2 = _find_mined_receipt(op, tx_hashes)
                _, same_blk_markets = get_all_markets(pinned_block=chk_blk)
                new_hit = next(
                    (
                        mid_b for mid_b, mb in same_blk_markets
                        if mb["creator"].lower() == op.address.lower()
                        and mb["topicHash"].lower() == th.lower()
                        and (
                            str(mid_b) not in st["markets"]
                            or not st["markets"][str(mid_b)].get("spec")
                            or not st["markets"][str(mid_b)].get("api_payload")
                        )
                    ),
                    0,
                )
                if rc2 is not None:
                    continue
                if new_hit > 0:
                    safe_from_blk = (
                        int(prec["createdBlock"])
                        if (_is_pos_int(prec.get("createdBlock")) and int(prec["createdBlock"]) >= DEPLOY_BLOCK)
                        else DEPLOY_BLOCK
                    )
                    _commit_created_market(st, new_hit, prec, th, safe_from_blk, "", wall_now)
                    changed = True
                    log(f"Recovered marketId={new_hit} after nonce consumption (safe fromBlock={safe_from_blk}, chk={chk_blk})")
                else:
                    conflict_hit = next(
                        (
                            mid_b for mid_b, mb in same_blk_markets
                            if mb["creator"].lower() == op.address.lower()
                            and mb["topicHash"].lower() == th.lower()
                            and str(mid_b) in st["markets"]
                        ),
                        0,
                    )
                    if conflict_hit > 0:
                        st.setdefault("quarantine", {})[th] = dict(
                            prec, quarantineReason="existing_market_topicHash_conflict", existingMarketId=conflict_hit
                        )
                        st.get("pending", {}).pop(th, None)
                        changed = True
                        log(f"ALERT: Pending create {th[:12]}… matched existing marketId={conflict_hit} after nonce consumption; quarantined without quota refund")
                    else:
                        day = prec.get("day")
                        if day and day in st.get("daily", {}) and st["daily"][day] > 0:
                            st["daily"][day] -= 1
                        st.get("pending", {}).pop(th, None)
                        changed = True
                        log(f"Dropped nonce-replaced pending create {th[:12]}… at blk={chk_blk} (nonce={nonce} < {confirmed_nonce})")
            except Exception as e:
                log(f"Pending same-block verification deferred ({tx_hashes[0][:12]}…): {e}")

    if changed:
        save_state(st)


def reconcile_all_pending_resolves(op: OperatorClient, st: dict, head_block: int) -> None:
    """Reconcile all persisted pending_resolve records BEFORE status==0 checks, isolating per-market errors."""
    wall_now = int(time.time())
    for mid_str in list(st.setdefault("markets", {}).keys()):
        try:
            _reconcile_one_pending_resolve(op, st, mid_str, head_block, wall_now)
        except Exception as e:
            log(f"Isolated pending_resolve error on marketId={mid_str}: {e}")


def _reconcile_one_pending_resolve(op: OperatorClient, st: dict, mid_str: str, head_block: int, wall_now: int) -> None:
    rec = st["markets"].get(mid_str)
    if not isinstance(rec, dict) or not isinstance(rec.get("pending_resolve"), dict):
        return
    mid = int(mid_str)
    pr = rec["pending_resolve"]
    tx_hashes = list(pr.get("txHashes") or ([] if not pr.get("txHash") else [pr["txHash"]]))
    nonce = pr.get("nonce")
    raw_tx = pr.get("rawTx")

    try:
        fresh_blk, fresh_ts = get_quorum_head_block(min_block=head_block)
        fresh_m = get_market_quorum(mid, block_tag=hex(fresh_blk))
    except Exception as e:
        log(f"Deferring pending_resolve read marketId={mid}: {e}")
        return

    if fresh_m["status"] != 0:
        cancel_set = {str(x).lower() for x in (pr.get("cancelHashes") or [])}
        candidates = [
            c for c in (pr.get("proof_candidates") or [])
            if isinstance(c, dict) and _is_hex64(c.get("proof_hash")) and isinstance(c.get("proof_core"), dict)
        ]
        if _is_hex64(pr.get("proof_hash")) and isinstance(pr.get("proof_core"), dict):
            candidates.append({"proof_hash": pr["proof_hash"], "proof_core": pr["proof_core"], "outcome": pr.get("outcome")})
        on_ph = str(fresh_m.get("proofHash", "")).lower()
        zero_ph = "0x" + ("0" * 64)

        try:
            mh, rc = _find_mined_receipt(op, tx_hashes)
        except Exception as e:
            log(f"Deferring resolved-market receipt check marketId={mid}: {e}")
            return

        if rc is not None and rc["status"] == 1:
            if mh and mh.lower() in cancel_set:
                rec["resolvedBlock"] = int(rec.get("resolvedBlock") or fresh_blk)
                rec.pop("pending_resolve", None)
                save_state(st)
                log(f"Confirmed self-cancel {mh[:12]}… on externally resolved marketId={mid}; mutex released")
                return
            rec["resolvedBlock"] = int(rc["blockNumber"])
            for cand in candidates:
                if str(cand.get("proof_hash", "")).lower() == on_ph:
                    if not rec.get("proof_payload"):
                        rec["proof_payload"] = dict(
                            cand["proof_core"],
                            txHash=mh or "",
                            proofHash=cand["proof_hash"],
                        )
                        rec["proof_nonce"] = pr.get("proof_nonce") or secrets.token_hex(16)
                        rec["proof_synced"] = False
                    break
            rec.pop("pending_resolve", None)
            save_state(st)
            log(f"Verified receipt {mh[:12]}… & recovered resolved marketId={mid} (blk={rec['resolvedBlock']})")
            return

        try:
            confirmed_nonce, _ = op.get_confirmed_nonce(pinned_block=fresh_blk)
        except Exception as e:
            log(f"Deferring nonce check for externally-resolved marketId={mid}: {e}")
            return
        if nonce is not None and confirmed_nonce <= int(nonce):
            last_gp = int(pr["lastGasPrice"])
            signed_at = int(pr["signedAt"])
            bump_gp = _clamped_bump_gp(op, last_gp, is_cancel=True)
            has_cancel = bool(pr.get("cancelHashes"))
            can_cancel_now = (not has_cancel) or (wall_now - signed_at >= STUCK_REPLACE_RESOLVE_S)
            # Allow equal-cap cancel once if no cancel tx exists yet (recovers dropped/unbroadcast tx already at MAX_GAS_PRICE_WEI)
            allow_cap_first_cancel = (not has_cancel) and (last_gp >= MAX_GAS_PRICE_WEI) and (bump_gp == MAX_GAS_PRICE_WEI)
            if can_cancel_now and (bump_gp > last_gp or allow_cap_first_cancel):
                persist_ok = {"ok": False}

                def _on_ext_cancel(ch: str, _n: int, c_raw: str, c_gp: int, _ms: str = mid_str) -> None:
                    _atomic_persist_mutation(
                        st, lambda s: _apply_replacement_tx(s["markets"][_ms]["pending_resolve"], ch.lower(), c_raw, c_gp, wall_now, tx_hashes, is_cancel=True)
                    )
                    persist_ok["ok"] = True

                try:
                    ch = op.build_and_broadcast_replacement(op.address, "0x", int(nonce), bump_gp, on_signed=_on_ext_cancel)
                    log(f"Externally resolved marketId={mid}; self-cancelling obsolete operator nonce={nonce} tx={ch[:12]}…")
                    return
                except Exception as ce:
                    if not persist_ok["ok"]:
                        log(f"ALERT: self-cancel aborted before/during persistence on marketId={mid} ({ce}); skipping rebroadcast")
                        return
                    log(f"ALERT: self-cancel broadcast failed on marketId={mid} ({ce}); rebroadcasting persisted rawTxs")
            try:
                cur_pr = st["markets"][mid_str]["pending_resolve"]
                if cur_pr.get("cancelHashes"):
                    rb_c = _rebroadcast_tracked(op, cur_pr, cancel_only=True)
                    log(f"Rebroadcast persisted self-cancel on terminal marketId={mid} -> {rb_c}")
                else:
                    log(f"CRITICAL ALERT: terminal marketId={mid} nonce={nonce} at gas cap without cancel tx; holding mutex for manual recovery")
            except Exception as rbe:
                log(f"Deferring cancel rebroadcast on externally-resolved marketId={mid}: {rbe}")
            return

        try:
            mh2, rc2 = _find_mined_receipt(op, tx_hashes)
        except Exception as e:
            log(f"Deferring terminal-market receipt verification marketId={mid} (preserving pending_resolve): {e}")
            return
        if rc2 is not None and rc2["status"] == 1:
            if mh2 and mh2.lower() in cancel_set:
                rec["resolvedBlock"] = int(rec.get("resolvedBlock") or fresh_blk)
                rec.pop("pending_resolve", None)
                save_state(st)
                log(f"Confirmed self-cancel {mh2[:12]}… on terminal marketId={mid}; mutex released")
                return
            rec["resolvedBlock"] = int(rc2["blockNumber"])
            for cand in candidates:
                if str(cand.get("proof_hash", "")).lower() == on_ph and not rec.get("proof_payload"):
                    rec["proof_payload"] = dict(cand["proof_core"], txHash=mh2 or "", proofHash=cand["proof_hash"])
                    rec["proof_nonce"] = pr.get("proof_nonce") or secrets.token_hex(16)
                    rec["proof_synced"] = False
                    break
            rec.pop("pending_resolve", None)
            save_state(st)
            log(f"Recovered terminal receipt {mh2[:12]}… for marketId={mid} (blk={rec['resolvedBlock']})")
            return
        if rc2 is not None and rc2["status"] == 0:
            rec["resolvedBlock"] = int(rec.get("resolvedBlock") or fresh_blk)
            rec.pop("pending_resolve", None)
            save_state(st)
            log(f"Confirmed reverted obsolete resolve {mh2[:12]}… on terminal marketId={mid}; mutex released")
            return

        norm_on_ph = on_ph if _is_hex64(on_ph) else zero_ph
        rec["resolvedBlock"] = int(rec.get("resolvedBlock") or fresh_blk)
        rec["pending_proof_verify"] = {
            "txHashes": [str(x).lower() for x in tx_hashes],
            "cancelHashes": [str(x).lower() for x in (pr.get("cancelHashes") or [])],
            "proof_candidates": candidates,
            "proof_nonce": pr.get("proof_nonce") or secrets.token_hex(16),
            "onchainProofHash": norm_on_ph,
            "attempts": 0,
        }
        rec.pop("pending_resolve", None)
        save_state(st)
        log(f"Migrated terminal marketId={mid} proof verification to non-blocking queue (nonce consumed, mutex released)")
        return

    if not tx_hashes:
        rec.pop("pending_resolve", None)
        save_state(st)
        return

    try:
        mined_h, rc = _find_mined_receipt(op, tx_hashes)
    except Exception as e:
        log(f"Deferring pending_resolve receipt check marketId={mid}: {e}")
        return

    if rc is not None:
        if rc["status"] == 1:
            try:
                m_at_rc = get_market_quorum(mid, block_tag=hex(int(rc["blockNumber"])))
            except Exception as ge:
                log(f"Deferring market read at receipt block for marketId={mid}: {ge}")
                return
            if m_at_rc["status"] != 0:
                rec["resolvedBlock"] = int(rc["blockNumber"])
                save_state(st)
                return
            rec.pop("pending_resolve", None)
            save_state(st)
            log(f"Cleared non-resolving confirmed tx {mined_h[:12]}… on open marketId={mid}")
            return
        rec.pop("pending_resolve", None)
        save_state(st)
        log(f"Cleared confirmed reverted pending_resolve tx {mined_h[:12]}… on marketId={mid}")
        return

    if nonce is not None:
        try:
            chk_blk, chk_ts = get_quorum_head_block(min_block=fresh_blk)
            if chk_blk != fresh_blk:
                fresh_m = get_market_quorum(mid, block_tag=hex(chk_blk))
                if fresh_m["status"] != 0:
                    return
            confirmed_nonce, _ = op.get_confirmed_nonce(pinned_block=chk_blk)
            if confirmed_nonce <= int(nonce):
                signed_at = int(pr.get("signedAt", wall_now))
                last_gp = int(pr.get("lastGasPrice", 1_000_000_000))
                bump_gp = _clamped_bump_gp(op, last_gp)

                exp_th = str(pr.get("topicHash") or "").lower()
                exp_rt = pr.get("resolveTime")
                cur_is_cancel = str(pr.get("txHash") or "").lower() in {str(x).lower() for x in (pr.get("cancelHashes") or [])}
                id_mismatch = (
                    str(fresh_m["creator"]).lower() != op.address.lower()
                    or not _is_hex64(exp_th)
                    or str(fresh_m["topicHash"]).lower() != exp_th
                    or not _is_pos_int(exp_rt)
                    or int(fresh_m["resolveTime"]) != int(exp_rt)
                )
                if id_mismatch or cur_is_cancel:
                    reason = "identity-mismatch" if id_mismatch else "active-cancel"
                    log(f"ALERT: {reason} on open pending_resolve marketId={mid}; restricting nonce={nonce} strictly to self-cancel")
                    can_cancel = (not pr.get("cancelHashes")) or (wall_now - signed_at >= STUCK_REPLACE_RESOLVE_S)
                    if can_cancel and bump_gp > last_gp:
                        persist_ok = {"ok": False}

                        def _on_id_cancel(ch: str, _n: int, c_raw: str, c_gp: int, _ms: str = mid_str) -> None:
                            _atomic_persist_mutation(
                                st, lambda s: _apply_replacement_tx(s["markets"][_ms]["pending_resolve"], ch.lower(), c_raw, c_gp, wall_now, tx_hashes, is_cancel=True)
                            )
                            persist_ok["ok"] = True

                        try:
                            ch = op.build_and_broadcast_replacement(op.address, "0x", int(nonce), bump_gp, on_signed=_on_id_cancel)
                            log(f"Submitted {reason} self-cancel {ch[:12]}… for marketId={mid} nonce={nonce}")
                            return
                        except Exception as ce:
                            if not persist_ok["ok"]:
                                log(f"ALERT: {reason} self-cancel aborted before persistence marketId={mid}: {ce}")
                                return
                            log(f"ALERT: {reason} self-cancel broadcast failed marketId={mid}: {ce}")
                    cur_pr = st["markets"][mid_str]["pending_resolve"]
                    if cur_pr.get("cancelHashes"):
                        rb_c = _rebroadcast_tracked(op, cur_pr, cancel_only=True)
                        log(f"Rebroadcast persisted self-cancel for {reason} marketId={mid} -> {rb_c}")
                    else:
                        log(f"CRITICAL ALERT: {reason} marketId={mid} nonce={nonce} at gas cap without cancel tx; holding mutex for manual recovery")
                    return

                if chk_ts >= int(fresh_m["resolveTime"]) + 86400 and pr.get("kind") != "refund_expired" and bump_gp > last_gp:
                    exp_core = _overdue_proof_core(int(fresh_m["resolveTime"]))
                    exp_ph = "0x" + ("0" * 64)
                    exp_data = SEL_REFUND_EXPIRED + encode(["uint256"], [mid]).hex()
                    persist_ok = {"ok": False}

                    def _on_switch_signed(nh: str, _n: int, n_raw: str, n_gp: int, _ms: str = mid_str) -> None:
                        hl = nh.lower()

                        def _mut(s: dict) -> None:
                            p = s["markets"][_ms]["pending_resolve"]
                            if not isinstance(p.get("proof_candidates"), list):
                                p["proof_candidates"] = []
                            p["proof_candidates"].append(
                                {"proof_hash": p["proof_hash"], "proof_core": p["proof_core"], "outcome": p.get("outcome")}
                            )
                            _apply_replacement_tx(p, hl, n_raw, n_gp, wall_now, tx_hashes, is_cancel=False)
                            p["kind"] = "refund_expired"
                            p["outcome"] = 3
                            p["resolveTime"] = int(fresh_m["resolveTime"])
                            p["calldata"] = exp_data
                            p["proof_hash"] = exp_ph
                            p["proof_core"] = exp_core

                        _atomic_persist_mutation(st, _mut)
                        persist_ok["ok"] = True

                    try:
                        nh = op.build_and_broadcast_replacement(
                            TOPIC_CONTRACT, exp_data, int(nonce), bump_gp, on_signed=_on_switch_signed
                        )
                        log(f"Switched stuck resolve to same-nonce refundExpired marketId={mid} tx={nh[:12]}…")
                        return
                    except Exception as se:
                        if not persist_ok["ok"]:
                            log(f"ALERT: refundExpired replacement aborted before/during persistence ({se}); skipping rebroadcast")
                            return
                        log(f"ALERT: refundExpired replacement broadcast failed ({se}); falling back to persisted rawTxs")

                elif wall_now - signed_at >= STUCK_REPLACE_RESOLVE_S and pr.get("calldata") and bump_gp > last_gp:
                    persist_ok = {"ok": False}

                    def _on_bump_signed(nh: str, _n: int, n_raw: str, n_gp: int, _ms: str = mid_str) -> None:
                        _atomic_persist_mutation(
                            st, lambda s: _apply_replacement_tx(s["markets"][_ms]["pending_resolve"], nh.lower(), n_raw, n_gp, wall_now, tx_hashes, is_cancel=False)
                        )
                        persist_ok["ok"] = True

                    try:
                        nh = op.build_and_broadcast_replacement(
                            TOPIC_CONTRACT, pr["calldata"], int(nonce), bump_gp, on_signed=_on_bump_signed
                        )
                        log(f"Fee-bumped stuck pending_resolve marketId={mid} nonce={nonce} tx={nh[:12]}…")
                        return
                    except Exception as be:
                        if not persist_ok["ok"]:
                            log(f"ALERT: resolve fee-bump aborted before/during persistence ({be}); skipping rebroadcast")
                            return
                        log(f"ALERT: resolve fee-bump broadcast failed ({be}); falling back to persisted rawTxs")

                _atomic_persist_mutation(
                    st,
                    lambda s, _ms=mid_str: s["markets"][_ms]["pending_resolve"].__setitem__(
                        "rebroadcastCount", int(s["markets"][_ms]["pending_resolve"].get("rebroadcastCount", 0)) + 1
                    ),
                )
                rb = _rebroadcast_tracked(op, st["markets"][mid_str]["pending_resolve"])
                log(f"Rebroadcast pending_resolve marketId={mid} tx={tx_hashes[-1][:12]}… (gp={last_gp}) -> {rb}")
                return

            _, rc2 = _find_mined_receipt(op, tx_hashes)
            m_chk = get_market_quorum(mid, block_tag=hex(chk_blk))
            if rc2 is None and m_chk["status"] == 0:
                rec.pop("pending_resolve", None)
                save_state(st)
                log(f"Cleared nonce-replaced pending_resolve marketId={mid} at blk={chk_blk}")
        except Exception as e:
            log(f"Pending_resolve recovery deferred marketId={mid}: {e}")


def reconcile_pending_proof_verifications(op: OperatorClient, st: dict) -> None:
    """Non-blocking recovery queue for terminal-market proofs with per-market exception & quarantine isolation."""
    zero_ph = "0x" + ("0" * 64)
    changed = False
    for mid_str, rec in list(st.get("markets", {}).items()):
        if not isinstance(rec, dict) or not isinstance(rec.get("pending_proof_verify"), dict):
            continue
        mid = int(mid_str)
        try:
            pv = rec["pending_proof_verify"]
            _validate_proof_verify_queue(pv, f"markets[{mid_str}].pending_proof_verify")
            tx_hashes = list(pv["txHashes"])
            cancel_set = {str(x).lower() for x in pv["cancelHashes"]}
            on_ph = str(pv["onchainProofHash"]).lower()
            candidates = list(pv["proof_candidates"])
        except Exception as schema_err:
            st.setdefault("quarantine", {})[f"proof_verify_{mid_str}"] = {
                "marketId": mid,
                "reason": str(schema_err),
                "raw": rec.get("pending_proof_verify"),
            }
            rec.pop("pending_proof_verify", None)
            changed = True
            log(f"ALERT: Quarantined malformed pending_proof_verify on marketId={mid}: {schema_err}")
            continue
        try:
            mh, rc = _find_mined_receipt(op, tx_hashes)
            if rc is not None:
                if rc["status"] == 1 and (not mh or mh.lower() not in cancel_set):
                    rec["resolvedBlock"] = int(rc["blockNumber"])
                    for cand in candidates:
                        if str(cand["proof_hash"]).lower() == on_ph and not rec.get("proof_payload"):
                            rec["proof_payload"] = dict(cand["proof_core"], txHash=mh or "", proofHash=cand["proof_hash"])
                            rec["proof_nonce"] = pv["proof_nonce"]
                            rec["proof_synced"] = False
                            break
                    log(f"Recovered delayed receipt {mh[:12]}… & proof for marketId={mid}")
                else:
                    log(f"Confirmed non-settlement receipt {mh[:12]}… (status={rc['status']}) on marketId={mid}")
                rec.pop("pending_proof_verify", None)
                changed = True
                continue
            attempts = int(pv.get("attempts", 0)) + 1
            pv["attempts"] = attempts
            if attempts >= 10:
                if on_ph != zero_ph and not rec.get("proof_payload"):
                    for cand in candidates:
                        if str(cand["proof_hash"]).lower() == on_ph:
                            rec["proof_payload"] = dict(cand["proof_core"], txHash="", proofHash=cand["proof_hash"])
                            rec["proof_nonce"] = pv["proof_nonce"]
                            rec["proof_synced"] = False
                            break
                rec["proof_verify_archive"] = copy.deepcopy(pv)
                rec.pop("pending_proof_verify", None)
                log(f"Archived pending_proof_verify after {attempts} clean quorum checks on marketId={mid}")
            changed = True
        except Exception as e:
            log(f"Deferring pending_proof_verify marketId={mid}: {e}")
            continue
    if changed:
        save_state(st)


def sync_unsynced_api(op: OperatorClient, st: dict) -> None:
    changed = False
    for mid_str, rec in list(st.get("markets", {}).items()):
        if not isinstance(rec, dict) or rec.get("sync_paused"):
            continue
        mid = int(mid_str)
        if not rec.get("meta_synced") and rec.get("api_payload"):
            try:
                nonce = rec.get("meta_nonce") or secrets.token_hex(16)
                rec["meta_nonce"] = nonce
                res = op.post_api("upsert_meta", mid, rec["api_payload"], nonce=nonce)
                if res.get("ok"):
                    rec["meta_synced"] = True
                    changed = True
                    log(f"Synced upsert_meta marketId={mid} -> {res}")
            except Exception as e:
                log(f"Retry upsert_meta failed marketId={mid}: {e}")

        if rec.get("proof_payload") and not rec.get("proof_synced"):
            try:
                nonce = rec.get("proof_nonce") or secrets.token_hex(16)
                rec["proof_nonce"] = nonce
                res = op.post_api("set_proof", mid, rec["proof_payload"], nonce=nonce)
                if res.get("ok"):
                    rec["proof_synced"] = True
                    changed = True
                    log(f"Synced set_proof marketId={mid} -> {res}")
            except Exception as e:
                log(f"Retry set_proof failed marketId={mid}: {e}")
    if changed:
        save_state(st)


def ensure_markets(op: OperatorClient, st: dict, onchain: List[Tuple[int, dict]]) -> None:
    if has_any_in_flight(st):
        return
    now = int(time.time())
    own_open = [
        (mid, m) for mid, m in onchain
        if m["creator"].lower() == op.address.lower() and m["status"] == 0 and now < m["betCloseTime"]
    ]
    if len(own_open) >= MIN_OPEN_MARKETS:
        return

    day = today_bj()
    created_today = int(st.setdefault("daily", {}).get(day, 0))
    if created_today >= MAX_DAILY_CREATES:
        return

    existing_keys = {v.get("key") for v in st.get("markets", {}).values() if isinstance(v, dict)}
    existing_keys.update(v.get("key") for v in st.get("pending", {}).values() if isinstance(v, dict))
    existing_keys.update(v.get("key") for v in st.get("quarantine", {}).values() if isinstance(v, dict))
    cands = build_candidate_topics(existing_keys)
    need = min(MIN_OPEN_MARKETS - len(own_open), MAX_DAILY_CREATES - created_today)
    if not cands or need <= 0:
        return

    cur_block, _ = get_quorum_head_block()
    for c in cands[:need]:
        if has_any_in_flight(st):
            break
        api_payload = {
            "cat": c["cat"],
            "title": c["title"],
            "titleEn": c.get("titleEn", ""),
            "titleKo": c.get("titleKo", ""),
            "rule": c["rule"],
            "ruleEn": c.get("ruleEn", ""),
            "ruleKo": c.get("ruleKo", ""),
            "yesLabel": c["yesLabel"],
            "noLabel": c["noLabel"],
            "sourceLabel": c["sourceLabel"],
            "sourceUrl": c["sourceUrl"],
            "resolveTime": c["resolveTime"],
            "spec": c["spec"],
        }
        topic_hash = compute_topic_hash_v2(api_payload)
        api_payload["topicHash"] = topic_hash
        meta_nonce = secrets.token_hex(16)
        signed_flag = {"done": False}

        def _on_signed(txh: str, nonce: int, raw_hex: str, gp: int, seed_each: int) -> None:
            now_s = int(time.time())
            hl = txh.lower()

            def _mut(s: dict) -> None:
                s.setdefault("pending", {})[topic_hash] = {
                    "key": c["key"],
                    "token": c["token"],
                    "resolveTime": c["resolveTime"],
                    "spec": c["spec"],
                    "api_payload": api_payload,
                    "meta_nonce": meta_nonce,
                    "createdBlock": cur_block,
                    "createdAt": now_s,
                    "signedAt": now_s,
                    "day": day,
                    "txHash": hl,
                    "txHashes": [hl],
                    "nonce": int(nonce),
                    "rawTx": raw_hex,
                    "rawByHash": {hl: raw_hex},
                    "lastGasPrice": int(gp),
                    "rebroadcastCount": 0,
                    "seedEach": str(seed_each),
                }
                s.setdefault("daily", {})[day] = int(s.get("daily", {}).get(day, 0)) + 1

            _atomic_persist_mutation(st, _mut)
            signed_flag["done"] = True

        aux_signed, aux_done = _make_aux_hooks(st)
        try:
            log(f"Creating market [{c['key']}] token={c['token']} resolve={c['resolveTime']}")
            mid, txh, seed_each, blk_num = op.create_market(
                token=c["token"],
                topic_hash=topic_hash,
                bet_close=c["betCloseTime"],
                resolve_time=c["resolveTime"],
                allow_seed=True,
                on_signed=_on_signed,
                aux_on_signed=aux_signed,
                aux_on_finalized=aux_done,
            )
            log(f"Created on-chain marketId={mid} blk={blk_num} tx={txh} seedEach={seed_each}")
            commit_ok = {"ok": False}
            commit_ts = int(time.time())
            prec_snap = {
                "key": c["key"],
                "token": c["token"],
                "resolveTime": c["resolveTime"],
                "spec": c["spec"],
                "api_payload": api_payload,
                "meta_nonce": meta_nonce,
                "seedEach": str(seed_each),
            }

            def _mut_created(s: dict) -> None:
                commit_ok["ok"] = _commit_created_market(s, mid, prec_snap, topic_hash, blk_num, txh, commit_ts)

            _atomic_persist_mutation(st, _mut_created)
            if not commit_ok["ok"]:
                log(f"ALERT: Created marketId={mid} conflicted with existing topicHash; quarantined without syncing meta")
                break
        except Exception as e:
            if not signed_flag["done"]:
                log(f"Create market [{c['key']}] aborted before signing (quota preserved): {e}")
            else:
                log(f"Create market [{c['key']}] broadcast uncertain (rawTx persisted in pending): {e}")
            break

        try:
            res = op.post_api("upsert_meta", mid, api_payload, nonce=meta_nonce)
            if res.get("ok"):
                st["markets"][str(mid)]["meta_synced"] = True
                save_state(st)
                log(f"Synced meta marketId={mid} -> {res}")
        except Exception as e:
            log(f"Initial upsert_meta failed for marketId={mid} (queued for retry): {e}")
        time.sleep(2)


def _spec_matches_onchain(srec: Optional[dict], m: dict) -> bool:
    if not isinstance(srec, dict):
        return False
    spec = srec.get("spec")
    payload = srec.get("api_payload")
    if not isinstance(spec, dict) or not isinstance(payload, dict):
        return False
    if payload.get("spec") != spec:
        return False
    if int(payload.get("resolveTime", 0)) != int(m["resolveTime"]):
        return False
    if int(srec.get("resolveTime", 0)) != int(m["resolveTime"]):
        return False
    if str(srec.get("token", "")).lower() != str(m["token"]).lower():
        return False
    recomputed = compute_topic_hash_v2(payload)
    return recomputed.lower() == str(m["topicHash"]).lower()


def settle_and_payout(op: OperatorClient, st: dict, onchain: List[Tuple[int, dict]], head_block: int) -> None:
    for mid, m in onchain:
        if m["creator"].lower() != op.address.lower():
            continue
        if has_any_in_flight(st):
            log(f"Account write tx in-flight; pausing further settlements/payouts until reconciled")
            return

        mid_s = str(mid)
        srec = st.setdefault("markets", {}).get(mid_s)
        from_blk = int(srec.get("createdBlock", DEPLOY_BLOCK)) if isinstance(srec, dict) else DEPLOY_BLOCK

        try:
            wall_now = int(time.time())
            if m["status"] == 0 and wall_now >= m["resolveTime"]:
                fresh_blk, fresh_ts = get_quorum_head_block(min_block=head_block)
                fresh_m = get_market_quorum(mid, block_tag=hex(fresh_blk))
                rec = st.setdefault("markets", {}).setdefault(mid_s, {"createdBlock": from_blk})
                m = fresh_m

                if fresh_m["status"] == 0 and fresh_ts >= int(fresh_m["resolveTime"]):
                    if fresh_ts >= int(fresh_m["resolveTime"]) + 86400:
                        proof_core = _overdue_proof_core(int(fresh_m["resolveTime"]))
                        ph = "0x" + ("0" * 64)
                        proof_nonce = secrets.token_hex(16)
                        calldata = (SEL_REFUND_EXPIRED + encode(["uint256"], [mid]).hex()).lower()

                        def _on_refund_signed(txh: str, nonce: int, raw_hex: str, gp: int, _ms: str = mid_s, _fb: int = from_blk) -> None:
                            signed_now = int(time.time())

                            def _mut(s: dict) -> None:
                                r = s.setdefault("markets", {}).setdefault(_ms, {"createdBlock": _fb})
                                r["resolveTime"] = int(fresh_m["resolveTime"])
                                r["pending_resolve"] = _make_pending_resolve(
                                    "refund_expired", 3, fresh_m, proof_core, ph, proof_nonce, txh, nonce, raw_hex, calldata, gp, signed_now
                                )

                            _atomic_persist_mutation(st, _mut)

                        txh, res_blk = op.refund_expired(mid, on_signed=_on_refund_signed)

                        def _mut_refund_done(s: dict, _ms: str = mid_s, _fb: int = from_blk) -> None:
                            r = s.setdefault("markets", {}).setdefault(_ms, {"createdBlock": _fb})
                            r["resolvedBlock"] = res_blk
                            r["proof_payload"] = dict(proof_core, txHash=txh, proofHash=ph)
                            r["proof_nonce"] = proof_nonce
                            r["proof_synced"] = False
                            r.pop("pending_resolve", None)

                        _atomic_persist_mutation(st, _mut_refund_done)
                        m = get_market_quorum(mid, block_tag=hex(res_blk))
                        log(f"Overdue recovery refundExpired marketId={mid} tx={txh} blk={res_blk}")

                    elif fresh_ts < int(fresh_m["resolveTime"]) + 86100:
                        rec = st.setdefault("markets", {}).setdefault(mid_s, {"createdBlock": from_blk})
                        if fresh_m["yesPool"] == 0 or fresh_m["noPool"] == 0 or not fresh_m["hasExternalBet"]:
                            outcome: Optional[int] = 3
                            proof_core = {
                                "actualValue": "单边 / 零外部玩家",
                                "summary": "截止时未形成双边对赌，合约自动执行 0% 手续费流局取消并 100% 退还全部本金与种子。",
                                "sourceUrl": "",
                                "verifiedAt": int(fresh_m["resolveTime"]) * 1000,
                            }
                        elif not _spec_matches_onchain(rec, fresh_m):
                            if rec.get("anomaly") != "spec_mismatch":
                                rec["anomaly"] = "spec_mismatch"
                                save_state(st)
                            log(
                                f"CRITICAL ALERT: marketId={mid} has external two-sided bets but failed full v2 topicHash/spec verification! "
                                "Holding off settlement (contract 24h refundExpired protects funds if unresolved)."
                            )
                            continue
                        else:
                            if fresh_ts < int(fresh_m["resolveTime"]) + 90:
                                continue
                            outcome, proof_core = verify_spec_outcome(rec["spec"], int(fresh_m["resolveTime"]))
                            if outcome is None:
                                if not rec.get("verify_first_fail_ts"):
                                    rec["verify_first_fail_ts"] = fresh_ts
                                rec["verify_fail_count"] = int(rec.get("verify_fail_count", 0)) + 1
                                save_state(st)
                                elapsed_fail = fresh_ts - int(rec["verify_first_fail_ts"])
                                log(
                                    f"Deferring settlement marketId={mid} (fails={rec['verify_fail_count']}, "
                                    f"elapsed={elapsed_fail}s): {proof_core}"
                                )
                                continue
                            else:
                                p_ts = rec.pop("verify_first_fail_ts", None)
                                p_cnt = rec.pop("verify_fail_count", None)
                                if p_ts is not None or p_cnt is not None:
                                    save_state(st)

                        ph = compute_proof_hash(proof_core)
                        proof_nonce = secrets.token_hex(16)
                        calldata = (
                            SEL_RESOLVE_MARKET
                            + encode(["uint256", "uint8", "bytes32"], [mid, int(outcome), bytes.fromhex(ph[2:])]).hex()
                        ).lower()

                        def _on_resolve_signed(txh: str, nonce: int, raw_hex: str, gp: int, _ms: str = mid_s, _fb: int = from_blk) -> None:
                            signed_now = int(time.time())

                            def _mut(s: dict) -> None:
                                r = s.setdefault("markets", {}).setdefault(_ms, {"createdBlock": _fb})
                                r["pending_resolve"] = _make_pending_resolve(
                                    "resolve", int(outcome), fresh_m, proof_core, ph, proof_nonce, txh, nonce, raw_hex, calldata, gp, signed_now
                                )

                            _atomic_persist_mutation(st, _mut)

                        txh, res_blk = op.resolve_market(mid, int(outcome), ph, on_signed=_on_resolve_signed)

                        def _mut_res_done(s: dict, _ms: str = mid_s, _fb: int = from_blk) -> None:
                            r = s.setdefault("markets", {}).setdefault(_ms, {"createdBlock": _fb})
                            r["resolvedBlock"] = res_blk
                            r["proof_payload"] = dict(proof_core, txHash=txh, proofHash=ph)
                            r["proof_nonce"] = proof_nonce
                            r["proof_synced"] = False
                            r.pop("pending_resolve", None)

                        _atomic_persist_mutation(st, _mut_res_done)
                        m = get_market_quorum(mid, block_tag=hex(res_blk))
                        log(f"Resolved marketId={mid} outcome={outcome} tx={txh} blk={res_blk} actual={proof_core.get('actualValue')}")

                        try:
                            cur_rec = st["markets"][mid_s]
                            res = op.post_api("set_proof", mid, cur_rec["proof_payload"], nonce=proof_nonce)
                            if res.get("ok"):
                                _atomic_persist_mutation(st, lambda s, _ms=mid_s: s["markets"][_ms].__setitem__("proof_synced", True))
                        except Exception as pe:
                            log(f"set_proof retry queued marketId={mid}: {pe}")
        except Exception as e:
            log(f"Resolve error isolated on marketId={mid}: {e}")
            if has_any_in_flight(st):
                return

        try:
            if not has_any_in_flight(st) and m["status"] != 0 and not _record_is_claimed_done(st, mid, m["topicHash"]):
                rec = st.setdefault("markets", {}).setdefault(mid_s, {"createdBlock": from_blk})
                scan_from_blk = from_blk if (rec.get("createTx") and not rec.get("sync_paused")) else DEPLOY_BLOCK
                min_blk = max(head_block, int(rec.get("resolvedBlock", 0)))
                to_blk = max(int(rec.get("betCloseBlock") or rec.get("resolvedBlock") or min_blk), min_blk)

                cached_bettors = rec.get("bettors_cache") if isinstance(rec.get("bettors_cache"), dict) else None
                aux_signed, aux_done = _make_aux_hooks(st)
                paid_cnt, txs, failed, bcache, complete, remaining = op.claim_winners_for(
                    mid,
                    scan_from_blk,
                    int(to_blk),
                    min_block=min_blk,
                    expected_status=int(m["status"]),
                    cached_bettors=cached_bettors,
                    aux_on_signed=aux_signed,
                    aux_on_finalized=aux_done,
                )
                rec = st.setdefault("markets", {}).setdefault(mid_s, {"createdBlock": from_blk})
                if isinstance(bcache, dict) and bcache:
                    rec["bettors_cache"] = bcache
                    save_state(st)
                elif rec.pop("bettors_cache", None) is not None:
                    save_state(st)
                if paid_cnt > 0:
                    log(f"Auto-pushed payouts marketId={mid}: paid={paid_cnt} txs={txs} remWei={remaining}")
                if complete:
                    _mark_claimed_done(st, mid, m["topicHash"])
                    save_state(st)
                    log(f"Verified 100% payout completeness marketId={mid} (remWei={remaining})")
                else:
                    if not failed and remaining > 0:
                        rec.pop("bettors_cache", None)
                        rec["createdBlock"] = DEPLOY_BLOCK
                        rec["betCloseBlock"] = min_blk
                        save_state(st)
                    log(f"Payout retry pending marketId={mid}: failed={len(failed)} remWei={remaining}")
        except Exception as e:
            log(f"Payout error isolated on marketId={mid}: {e}")


def main() -> None:
    if not KEY_FILE.exists():
        raise SystemExit(f"Missing operator key file: {KEY_FILE}")
    priv_raw = KEY_FILE.read_text("utf-8").strip()
    op_addr = Account.from_key(priv_raw if priv_raw.startswith("0x") else ("0x" + priv_raw)).address
    op = OperatorClient(
        priv_raw,
        lock_dir=str(DATA_DIR),
        tx_guard=_assert_no_inflight_on_disk,
        replace_guard=_make_replace_guard(op_addr),
    )
    lock_fd = acquire_process_lock(op.address)
    allow_init = "--init" in sys.argv
    once = "--once" in sys.argv
    log(f"Started ailgns-topic-factory v5 | operator={op.address} | min_open={MIN_OPEN_MARKETS} | lock=ok")

    last_hb = 0.0
    try:
        while True:
            try:
                head_blk, onchain = get_all_markets()
                own_cnt = sum(1 for _, m in onchain if m["creator"].lower() == op.address.lower())
                st = load_state_fail_closed(
                    allow_missing_with_onchain=allow_init,
                    own_onchain_count=own_cnt,
                    expected_operator=op.address,
                )
                if not STATE_FILE.exists():
                    save_state(st)
                reconcile_pending_aux(op, st)
                reconcile_pending(op, st, onchain)
                reconcile_all_pending_resolves(op, st, head_blk)
                reconcile_pending_proof_verifications(op, st)
                sync_unsynced_api(op, st)
                settle_and_payout(op, st, onchain, head_blk)
                try:
                    ensure_markets(op, st, onchain)
                except Exception as ce:
                    log(f"ensure_markets isolated error: {ce}")
                if time.time() - last_hb > 300 or once:
                    try:
                        op.post_api("hb", 0, {"ver": "5.0", "open": sum(1 for _, m in onchain if m["status"] == 0)})
                        last_hb = time.time()
                    except Exception as he:
                        log(f"Heartbeat error: {he}")
            except PersistenceFatalError as pfe:
                log(str(pfe))
                raise SystemExit(2)
            except RuntimeError as fe:
                if str(fe).startswith("FATAL:"):
                    log(str(fe))
                    raise SystemExit(2)
                log(f"Loop runtime error: {fe}")
            except Exception as e:
                log(f"Loop error: {e}\n{traceback.format_exc()[-600:]}")
            if once:
                break
            time.sleep(POLL_SECONDS)
    finally:
        try:
            fcntl.flock(lock_fd, fcntl.LOCK_UN)
            os.close(lock_fd)
        except Exception:
            pass


if __name__ == "__main__":
    main()
