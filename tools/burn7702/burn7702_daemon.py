#!/usr/bin/env python3
"""AiLGNS 11:59 LGNS 销毁拼车发车引擎（官方 RPC 优先读 + 私人节点并发扇出 + 自动解绑 + 自动报销 + 心跳）"""
import asyncio
from decimal import Decimal, InvalidOperation
import fcntl
import json
import logging
import os
import re
import sqlite3
import time
import urllib.parse
from typing import Any, Dict, List, Optional, Tuple

import httpx
import rlp
import websockets
from eth_abi import decode as abi_decode, encode as abi_encode
from eth_account import Account
from eth_utils import keccak, to_checksum_address

# ---------- Logging（静默 httpx/httpcore INFO，严防任何 URL/Header 敏感日志） ----------
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
log = logging.getLogger("burn7702")

# ---------- Chain & Contract Constants ----------
CHAIN_ID = 6714
ZERO_ADDR = "0x0000000000000000000000000000000000000000"
DAI_ADDR = "0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14"
LGNS_ADDR = "0x4D1D808a081FdAc440703b3765FC61f8028C06B8"
LEDGER_ADDR = "0x9E68F61E2615cc1D2C4a2D0026bFc1EBFdf68C1b"
GATE_ADDR = "0xb975Fd9B03fF440d6a43a52A7F072154CB520a4B"
CLOCK_ADDR = "0x6C5352E15A8327C3F44898FE220100Edc2989C58"
LGNS_DAI_POOL_ADDR = "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0"
FIXED_LGNS = 500_000_000_000
MIN_LAUNCH_USERS = max(1, int(os.getenv("BURN7702_MIN_LAUNCH_USERS", "5")))  # 满 5 户成团发车（5 × 25,000 gas = 125k > 111k 早退实耗，早退 100% 全额报销不倒贴）
MAX_BATCH_SIZE = 55
MAX_BILLED_GAS = 142_000
EST_ACTUAL_WIN_GAS = 135_000  # V2 三阶段主网实测保守估气（50 户满车 12.97 万/户，1000 LGNS 复烧户 13.45 万/户）
HARD_MAX_GAS_PRICE_WEI = 3_000_000 * 10**9
MAX_SUBMIT_GAS_PRICE_WEI = 1_280_000 * 10**9  # V2 200 DAI 封顶（10% 费率）最高稳压 128 万 gwei（142k * 1.28M * 1.1 = 199.94 DAI）
HARD_MAX_DEPOSIT_DAI = 200
HARD_MAX_DEPOSIT_CENTS = HARD_MAX_DEPOSIT_DAI * 100
HARD_MAX_TOTAL_COST_WEI = HARD_MAX_DEPOSIT_DAI * 10**18
DEFAULT_MIN_PROFIT_CENTS = 5_000
MIN_PROFIT_FLOOR_CENTS = 4_000  # 硬下限 40.00 DAI（严禁穿透 40–60 DAI 红线）
MAX_PROFIT_CEIL_CENTS = 35_000
HARD_MAX_FEE_BPS = 2_000
MIN_DAI_RATE_BPS = 10_000
MAX_DAI_RATE_BPS = 100_000
MIN_LGNS_POWER_RATE_WEI = 10**17
MAX_LGNS_POWER_RATE_WEI = 100 * 10**18
MIN_DEX_DAI_WEI = 50_000 * 10**18
MIN_DEX_LGNS_9 = 50_000 * 10**9
HARD_MAX_BATCH_GAS_LIMIT = 17_500_000
REPORT_CHUNK_SIZE = 12  # 单次上报最多 12 户，体积远低于 32KB API 限制
_STRICT_DAI_RE = re.compile(r"^(\d{1,3})(?:\.(\d{1,2}))?$")
_U256_WORD_RE = re.compile(r"^0x[0-9a-fA-F]{64}$")
_QTY_HEX_RE = re.compile(r"^0x[0-9a-fA-F]+$")

# ---------- Runtime Config ----------
LOCAL_HTTP_RPC = os.getenv("ANUBIS_LOCAL_HTTP", "http://127.0.0.1:8557")
LOCAL_WS_RPC = os.getenv("ANUBIS_LOCAL_WS", "ws://127.0.0.1:8558")
OFFICIAL_RPCS = [
    "https://rpc.anubispace.org",
    "https://rpc4.anubispace.org",
    "https://rpc2.anubispace.org",
    "https://rpc3.anubispace.org",
]
API_BASE = os.getenv("BURN7702_API_BASE", "https://ailgns.dev/api/burn-pool").rstrip("/")
API_KEY = os.getenv("BURN7702_KEY", "").strip()
RELAYER_KEY = os.getenv("BURN7702_RELAYER_KEY", "").strip()
POOL_ADDR = os.getenv("BURN7702_POOL_ADDR", "").strip().lower()
DELEGATE_ADDR = os.getenv("BURN7702_DELEGATE_ADDR", "").strip().lower()
DRY_RUN = os.getenv("BURN7702_DRY_RUN", "1").strip() != "0"

# DRY_RUN 与实盘完全隔离数据库文件，杜绝演练污染实盘或导致实盘跳过发车
_DEFAULT_DB = "/opt/burn7702/burn7702_dryrun.db" if DRY_RUN else "/opt/burn7702/burn7702_state.db"
STATE_DB = os.getenv("BURN7702_STATE_DB", _DEFAULT_DB)

GAS_BUFFER_BPS = int(os.getenv("BURN7702_GAS_BUFFER_BPS", "10500"))        # 相对昨日中位上浮 5%
FLOOR_BPS = int(os.getenv("BURN7702_FLOOR_BPS", "9500"))                   # 低于昨日中位 95% 的低价票剔除，防拖垮全车出价
MIN_COMPETITIVE_GWEI = int(os.getenv("BURN7702_MIN_COMPETITIVE_GWEI", "200000"))  # 方案 A：最低 20 万 gwei 捡漏底线
MAX_MAINT_GWEI = int(os.getenv("BURN7702_MAX_MAINT_GWEI", "50000"))        # bind/revoke 维护交易动态出价上限（5 万 gwei）
STAGE_MAX_GWEI = min(MAX_MAINT_GWEI, int(os.getenv("BURN7702_STAGE_MAX_GWEI", "10000")))    # stageBatch 硬签名上限（1 万 gwei，与 API 预留 100% 对齐）
SETTLE_MAX_GWEI = min(MAX_MAINT_GWEI, int(os.getenv("BURN7702_SETTLE_MAX_GWEI", "25000")))  # settleStaged/finalizeExpired 硬签名上限（2.5 万 gwei，与 API 预留 100% 对齐）
SETTLE_GWEI = int(os.getenv("BURN7702_SETTLE_GWEI", "12"))
SETTLE_GAS_PRICE_WEI = SETTLE_GWEI * 10**9


def _parse_dai_value_cents(raw_val: Any, min_cents: int, max_cents: int) -> Optional[int]:
    """与 API 完全一致的严格十进制整数美分解析器（拒绝科学计数、超 2 位小数与越界值）。"""
    if raw_val is None or isinstance(raw_val, bool):
        return None
    raw = str(raw_val).strip()
    m = _STRICT_DAI_RE.fullmatch(raw)
    if not m:
        return None
    whole = int(m.group(1))
    frac = int((m.group(2) or "").ljust(2, "0"))
    cents = whole * 100 + frac
    if cents < min_cents or cents > max_cents:
        return None
    return cents


def _parse_strict_dai_cents(env_name: str, default_cents: int, min_cents: int, max_cents: int) -> Tuple[int, float, int]:
    raw = os.getenv(env_name, "").strip()
    if raw == "":
        cents = default_cents
    else:
        parsed = _parse_dai_value_cents(raw, min_cents, max_cents)
        if parsed is None:
            log.warning("Invalid %s=%r; falling back to %.2f DAI", env_name, raw, default_cents / 100.0)
            cents = default_cents
        else:
            cents = parsed
    return cents, cents / 100.0, cents * 10**16


def _parse_u256_word(val: Any, label: str) -> int:
    if not isinstance(val, str) or not _U256_WORD_RE.fullmatch(val):
        raise ValueError(f"{label} invalid 32-byte ABI uint256 word: {str(val)[:32]!r}")
    return int(val, 16)


def _parse_qty_hex(val: Any, label: str) -> int:
    if not isinstance(val, str) or not _QTY_HEX_RE.fullmatch(val):
        raise ValueError(f"{label} invalid hex quantity: {str(val)[:32]!r}")
    return int(val, 16)


_MAX_DEP_CENTS_RAW, _MAX_DEP_DAI_RAW, _MAX_COST_WEI_RAW = _parse_strict_dai_cents(
    "BURN7702_MAX_DEPOSIT_DAI", HARD_MAX_DEPOSIT_CENTS, 5_000, HARD_MAX_DEPOSIT_CENTS
)
MAX_DEPOSIT_CENTS = min(_MAX_DEP_CENTS_RAW, HARD_MAX_DEPOSIT_CENTS)
MAX_DEPOSIT_DAI = min(_MAX_DEP_DAI_RAW, float(HARD_MAX_DEPOSIT_DAI))
MAX_TOTAL_COST_WEI = min(_MAX_COST_WEI_RAW, HARD_MAX_TOTAL_COST_WEI)

MIN_PROFIT_CENTS, MIN_PROFIT_DAI, MIN_PROFIT_WEI = _parse_strict_dai_cents(
    "BURN7702_MIN_PROFIT_DAI", DEFAULT_MIN_PROFIT_CENTS, MIN_PROFIT_FLOOR_CENTS, MAX_PROFIT_CEIL_CENTS
)


def _parse_auto_claim_min() -> Tuple[bool, float, int]:
    """用 Decimal 严格解析自动报销阈值；<=0 或亚 wei 显式禁用，非法/NaN/Inf 告警并安全回退 5 DAI。"""
    raw = os.getenv("BURN7702_AUTO_CLAIM_MIN_DAI", "5").strip()
    try:
        dec = Decimal(raw)
        if not dec.is_finite():
            raise InvalidOperation("non-finite")
    except (InvalidOperation, ValueError):
        log.warning("Invalid BURN7702_AUTO_CLAIM_MIN_DAI=%r; falling back to 5 DAI", raw)
        dec = Decimal("5")
    if dec <= 0:
        return False, 0.0, 0
    wei = int(dec * Decimal(10**18))
    if wei <= 0:
        return False, 0.0, 0
    return True, float(dec), wei


AUTO_CLAIM_ENABLED, AUTO_CLAIM_MIN_DAI, AUTO_CLAIM_MIN_WEI = _parse_auto_claim_min()
HEARTBEAT_INTERVAL_SEC = max(30, int(os.getenv("BURN7702_HEARTBEAT_SEC", "180")))
CLAIM_LAUNCH_GUARD_BEFORE_SEC = 600   # 开闸前 10 分钟禁止发起低价自动报销，防与发车抢占顺序 nonce
CLAIM_LAUNCH_GUARD_AFTER_SEC = 120    # 开闸后 2 分钟内由解绑与结算优先，防干扰解绑
CLAIM_BACKOFF_STEPS_SEC = (300, 900, 3600)  # 连续模拟/回滚失败退避：5m -> 15m -> 60m
MAX_REVOKE_ATTEMPTS = int(os.getenv("BURN7702_MAX_REVOKE_ATTEMPTS", "20"))
MAX_LATE_LAUNCH_SEC = float(os.getenv("BURN7702_MAX_LATE_LAUNCH_SEC", "2.5"))
FALLBACK_MED_GWEI = int(os.getenv("BURN7702_FALLBACK_MED_GWEI", "1202099"))

SECP256K1_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141
SECP256K1_HALF_N = SECP256K1_N // 2
EIP712_DOMAIN_TH = keccak(b"EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)")
DOMAIN_NAME_H = keccak(b"AiLGNS BurnOnly7702 V2")
DOMAIN_VER_H = keccak(b"2")
BURN_INTENT_TH = keccak(
    b"Burn500Intent(address user,address pool,address delegate,uint256 targetDay,uint256 deadline,uint256 maxGasPriceWei,uint256 maxTotalCostWei,uint256 maxFeeBps,uint256 intentNonce)"
)


def _calc_batch_gas_limit(order_count: int) -> int:
    """统一计算 V2 fireStaged 交易 gasLimit（340k 固定覆盖入场与末户 400k 保护线 + 单户 165k 裕量，实测 130-135k/户）。"""
    return min(HARD_MAX_BATCH_GAS_LIMIT, 340_000 + 165_000 * max(1, int(order_count)))


def _calc_stage_gas_limit(order_count: int) -> int:
    """计算 V2 stageBatch（12 gwei 预授锁单）gasLimit。"""
    return min(8_000_000, 250_000 + 120_000 * max(1, int(order_count)))


def _calc_settle_gas_limit(order_count: int) -> int:
    """计算 V2 settleStaged / finalizeExpired（12 gwei 确定性结算）gasLimit。"""
    return min(6_000_000, 250_000 + 80_000 * max(1, int(order_count)))


# Precomputed V2 selectors & event topics
SEL_STAGE_BATCH = keccak(
    b"stageBatch(uint256,uint256,(address,uint256,uint256,uint256,uint256,uint256,uint256,uint8,bytes32,bytes32)[])"
)[:4]
SEL_FIRE_STAGED = keccak(b"fireStaged(uint256)")[:4]
SEL_SETTLE_STAGED = keccak(b"settleStaged(uint256)")[:4]
SEL_FINALIZE_EXPIRED = keccak(b"finalizeExpired(uint256)")[:4]
SEL_STAGES = keccak(b"stages(uint256)")[:4]
SEL_GET_STAGED_USERS = keccak(b"getStagedUsers(uint256)")[:4]
SEL_DOMAIN_SEPARATOR = keccak(b"DOMAIN_SEPARATOR()")[:4]
SEL_RACE_RESULTS = keccak(b"raceResults(uint256)")[:4]
SEL_DAY_SETTLED = keccak(b"daySettled(uint256)")[:4]
SEL_DAY_STATUS = keccak(b"dayStatus(uint256,address)")[:4]
SEL_CLAIM_RELAYER_CREDIT = keccak(b"claimRelayerCredit(address,uint256)")[:4]
SEL_RELAYER_CREDIT = keccak(b"relayerCredit()")[:4]
SEL_RELAYER = keccak(b"relayer()")[:4]
SEL_IS_LOCK_WINDOW = keccak(b"isLockWindow()")[:4]
SEL_POOL_BAL = keccak(b"balances(address)")[:4]
SEL_FEE_BPS = keccak(b"feeBps()")[:4]
SEL_DAI_BAL = keccak(b"balanceOf(address)")[:4]
SEL_STAKE_OF = keccak(b"stakeOf(address)")[:4]
SEL_BURN_EPOCH = keccak(b"burnEpochOf(address)")[:4]
SEL_BURN_INTERVAL_EPOCHS = keccak(b"BURN_INTERVAL_EPOCHS()")[:4]
SEL_CUR_DAY = keccak(b"currentDay()")[:4]
SEL_CUR_EPOCH = keccak(b"currentEpoch()")[:4]
SEL_EPOCH_OF_DAY = keccak(b"epochOfDay(uint256)")[:4]
SEL_DAY_START = keccak(b"dayStart(uint256)")[:4]
SEL_OPENS_AFTER = keccak(b"DAILY_OPENS_AFTER()")[:4]
SEL_DAI_RATE_BPS = bytes.fromhex("be7f8c68")
SEL_LGNS_POWER_RATE = keccak(b"lgnsPowerRate()")[:4]
MAX_BURN_INTERVAL_EPOCHS = 520  # 官方 LgnsBurnGate 冷却周期安全上界（520 Epoch ≈ 10 年）
PRECHECK_HDR_LEN = 8            # 预检批量快照头：feeBps/daiRate/lgnsRate/dexDai/dexLgns/burnInterval/epochOfDay/currentEpoch

TOPIC_BATCH_STAGED = "0x" + keccak(b"BatchStaged(uint256,uint256,uint256,uint256)").hex()
TOPIC_ORDER_EXECUTED = "0x" + keccak(b"OrderExecuted(uint256,address,bool,uint256,uint256)").hex()
TOPIC_ORDER_SKIPPED = "0x" + keccak(b"OrderSkipped(uint256,address,uint8)").hex()
TOPIC_EARLY_ABORT = "0x" + keccak(b"BatchEarlyAborted(uint256,uint256,uint256,uint256,uint256,uint256)").hex()
TOPIC_BATCH_FIRED = "0x" + keccak(b"BatchFired(uint256,uint256,uint256,uint256,uint256,uint256,uint256)").hex()
TOPIC_ABORT_SHARE = "0x" + keccak(b"AbortShareSettled(uint256,address,uint256)").hex()
TOPIC_BATCH_SETTLED = "0x" + keccak(b"BatchSettled(uint256,uint256,uint256,uint256,uint256)").hex()
TOPIC_BATCH_SETTLEMENT_EXPIRED = "0x" + keccak(b"BatchSettlementExpired(uint256,uint256,uint256,bool)").hex()
TOPIC_BATCH_UNFIRED_EXPIRED = "0x" + keccak(b"BatchUnfiredExpired(uint256,uint256)").hex()
TOPIC_LGNS_BURNED = "0x" + keccak(b"Transfer(address,address,uint256)").hex()

SKIP_REASON_MAP = {
    1: "无效地址",
    2: "当日已处理过",
    3: "票据号已使用",
    4: "已过 15 秒有效期",
    5: "发车 Gas 超过个人上限",
    6: "服务费比例超过个人上限",
    7: "池内押金为 0",
    8: "未完成白名单 7702 委托",
    9: "EIP-712 签名校验未通过",
    10: "池内押金不足封顶额",
    11: "冷却期未满（当前周期不可重复销毁）",
    12: "交易日不匹配",
    13: "签名封顶不足以覆盖本档最坏实耗",
    14: "临阵可用 LGNS 不足 500 枚",
    15: "临阵老质押不足 2 万 LGNS",
    16: "deadline 未精确等于开闸+15秒",
    17: "封顶金额超合约 uint128 上限",
    18: "超出单批容量上限",
    19: "单批重复地址",
    20: "名额抢空未执行尾单",
    21: "未发车超时归档",
}


def rlp_uint(n: int) -> bytes:
    if n < 0:
        raise ValueError("negative int")
    if n == 0:
        return b""
    return n.to_bytes((n.bit_length() + 7) // 8, "big")


def rlp_bytes(h: str) -> bytes:
    return bytes.fromhex(h[2:] if h.startswith("0x") else h)


def _strict_int(val: Any, label: str) -> int:
    if isinstance(val, bool) or val is None:
        raise ValueError(f"{label} must be integer, got {type(val).__name__}")
    if isinstance(val, int):
        return val
    if isinstance(val, str) and val.strip().isdigit():
        return int(val.strip())
    raise ValueError(f"{label} invalid integer: {val!r}")


def _encode_auth_rlp_fields(a: Dict[str, Any]) -> list:
    """严格校验并编码单条 EIP-7702 授权元组，parse_ticket_strict 与 sign_eip7702_type4_tx 共用同一实现。"""
    cid = _strict_int(a["chainId"], "auth.chainId")
    if cid != CHAIN_ID:
        raise ValueError(f"auth chainId {cid} != {CHAIN_ID}")
    addr = str(a["address"])
    if len(addr) != 42 or not addr.startswith("0x"):
        raise ValueError("bad auth address")
    addr_b = bytes.fromhex(addr[2:])
    n = _strict_int(a["nonce"], "auth.nonce")
    if n < 0 or n >= (1 << 64):
        raise ValueError("auth nonce out of uint64 range")
    yp = _strict_int(a["yParity"], "auth.yParity")
    if yp not in (0, 1):
        raise ValueError("auth yParity must be 0 or 1")
    r_str = a["r"]
    s_str = a["s"]
    if not isinstance(r_str, str) or not isinstance(s_str, str) or not r_str.startswith("0x") or not s_str.startswith("0x") or len(r_str) != 66 or len(s_str) != 66:
        raise ValueError("auth r/s must be 0x-prefixed 32-byte hex")
    r_int = int(r_str, 16)
    s_int = int(s_str, 16)
    if r_int <= 0 or r_int >= SECP256K1_N or s_int <= 0 or s_int > SECP256K1_HALF_N:
        raise ValueError("auth r/s out of secp256k1 low-S range")
    return [
        rlp_uint(cid),
        addr_b,
        rlp_uint(n),
        rlp_uint(yp),
        rlp_uint(r_int),
        rlp_uint(s_int),
    ]


def _recover_7702_auth_signer(a: Dict[str, Any]) -> str:
    """按 EIP-7702 (0x05 || rlp([chainId, address, nonce])) 规范本地验签恢复 EOA 地址。"""
    fields = _encode_auth_rlp_fields(a)
    payload = rlp.encode([fields[0], fields[1], fields[2]])
    digest = keccak(b"\x05" + payload)
    r_b = bytes.fromhex(a["r"][2:])
    s_b = bytes.fromhex(a["s"][2:])
    v = 27 + int(a["yParity"])
    return Account._recover_hash(digest, signature=r_b + s_b + bytes([v])).lower()


def sign_eip7702_type4_tx(
    acct: Account,
    nonce: int,
    max_priority_fee: int,
    max_fee: int,
    gas_limit: int,
    to_addr: str,
    data: bytes,
    auth_list: List[Dict[str, Any]],
    value: int = 0,
) -> Tuple[str, str]:
    """按 EIP-7702 规范构造并签名 Type-4 (0x04) 原始交易，返回 (raw_hex, tx_hash_hex)。"""
    encoded_auths = [_encode_auth_rlp_fields(a) for a in auth_list]
    unsigned_fields = [
        rlp_uint(CHAIN_ID),
        rlp_uint(nonce),
        rlp_uint(max_priority_fee),
        rlp_uint(max_fee),
        rlp_uint(gas_limit),
        rlp_bytes(to_addr),
        rlp_uint(value),
        data,
        [],  # accessList
        encoded_auths,
    ]
    unsigned_payload = b"\x04" + rlp.encode(unsigned_fields)
    sig = acct.unsafe_sign_hash(keccak(unsigned_payload))
    y_parity = sig.v - 27 if sig.v in (27, 28) else (sig.v & 1)
    signed_fields = unsigned_fields + [
        rlp_uint(y_parity),
        rlp_uint(sig.r),
        rlp_uint(sig.s),
    ]
    raw = b"\x04" + rlp.encode(signed_fields)
    return "0x" + raw.hex(), "0x" + keccak(raw).hex()


def _mk_skip(day: int, user: str, rc: int, note: str, clean: bool = False) -> Dict[str, Any]:
    return {"day": day, "user": user, "won": False, "aborted": False, "skipped": True, "chargedWei": "0", "chargedDai": 0.0, "reasonCode": rc, "execTx": "", "settleTx": "", "revokedClean": clean, "note": note}


def _mk_empty_run(day: int, note: str, gp_gwei: int = 0, submitted: int = 0, exec_tx: str = "") -> Dict[str, Any]:
    return {"day": day, "submitted": submitted, "won": 0, "gasPriceGwei": gp_gwei, "totalChargedWei": "0", "totalChargedDai": 0.0, "execTx": exec_tx, "note": note}


class StateStore:
    """持久化状态机：day_runs + 复合主键 revoke_queue + 事务化 report_outbox + relayer_tx_ledger。"""

    def __init__(self, path: str):
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.conn = sqlite3.connect(path, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(
            "PRAGMA journal_mode=WAL;\n"
            "CREATE TABLE IF NOT EXISTS revoke_queue("
            "user TEXT NOT NULL,revoke_nonce INTEGER NOT NULL,day INTEGER NOT NULL,delegate TEXT NOT NULL,"
            "auth_revoke_json TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'queued_wait',attempts INTEGER NOT NULL DEFAULT 0,"
            "next_retry_at INTEGER NOT NULL DEFAULT 0,last_tx TEXT DEFAULT '',last_nonce INTEGER DEFAULT -1,"
            "last_raw_tx TEXT DEFAULT '',last_err TEXT DEFAULT '',updated_at INTEGER NOT NULL,PRIMARY KEY(user,revoke_nonce));\n"
            "CREATE TABLE IF NOT EXISTS day_runs("
            "day INTEGER PRIMARY KEY,status TEXT NOT NULL,target_open_ts INTEGER NOT NULL DEFAULT 0,"
            "batch_gp_wei TEXT DEFAULT '0',bind_nonce INTEGER DEFAULT -1,bind_tx TEXT DEFAULT '',"
            "exec_nonce INTEGER DEFAULT -1,exec_tx TEXT DEFAULT '',snapshot_json TEXT DEFAULT '{}',updated_at INTEGER NOT NULL);\n"
            "CREATE TABLE IF NOT EXISTS report_outbox("
            "id INTEGER PRIMARY KEY AUTOINCREMENT,day INTEGER NOT NULL,chunk_idx INTEGER NOT NULL DEFAULT 0,"
            "payload_json TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_retry_at INTEGER NOT NULL DEFAULT 0,"
            "status TEXT NOT NULL DEFAULT 'pending',last_err TEXT DEFAULT '',updated_at INTEGER NOT NULL);\n"
            "CREATE TABLE IF NOT EXISTS relayer_nonces(addr TEXT PRIMARY KEY,next_nonce INTEGER NOT NULL,updated_at INTEGER NOT NULL);\n"
            "CREATE TABLE IF NOT EXISTS relayer_tx_ledger("
            "addr TEXT NOT NULL,nonce INTEGER NOT NULL,purpose TEXT NOT NULL,tx_hash TEXT DEFAULT '',"
            "raw_tx TEXT DEFAULT '',status TEXT NOT NULL DEFAULT 'reserved',updated_at INTEGER NOT NULL,PRIMARY KEY(addr,nonce));\n"
            "CREATE TABLE IF NOT EXISTS daemon_meta(k TEXT PRIMARY KEY,v TEXT NOT NULL,updated_at INTEGER NOT NULL);\n"
        )
        # 1) 先为旧库平滑补列（仅忽略 duplicate column name，其它 SQL 错误立刻上抛）
        for ddl in (
            "ALTER TABLE revoke_queue ADD COLUMN last_nonce INTEGER DEFAULT -1",
            "ALTER TABLE revoke_queue ADD COLUMN last_raw_tx TEXT DEFAULT ''",
            "ALTER TABLE report_outbox ADD COLUMN chunk_idx INTEGER NOT NULL DEFAULT 0",
        ):
            try:
                self.conn.execute(ddl)
            except sqlite3.OperationalError as e:
                if "duplicate column name" not in str(e).lower():
                    raise
        # 2) 旧库 report_outbox 若存在同日多行 chunk_idx=0，先按 id 升序回填唯一 chunk_idx 再建唯一索引
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            dup_days = self.conn.execute("SELECT day FROM report_outbox GROUP BY day, chunk_idx HAVING COUNT(*) > 1").fetchall()
            for r_day in {int(x["day"]) for x in dup_days}:
                rows = self.conn.execute("SELECT id FROM report_outbox WHERE day=? ORDER BY id ASC", (r_day,)).fetchall()
                for seq_idx, row in enumerate(rows):
                    self.conn.execute("UPDATE report_outbox SET chunk_idx=? WHERE id=?", (seq_idx, int(row["id"])))
            self.conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_day_chunk ON report_outbox(day, chunk_idx)")
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise

    def reserve_relayer_nonce(self, addr: str, chain_pending: int, min_nonce: int = 0, purpose: str = "generic") -> int:
        """持久化单调中继 Nonce 分配器并同步写入 relayer_tx_ledger(reserved)，杜绝重复 nonce 与无主空洞。"""
        a, now = addr.lower(), int(time.time())
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            row = self.conn.execute("SELECT next_nonce FROM relayer_nonces WHERE addr=?", (a,)).fetchone()
            alloc = max(int(row["next_nonce"]) if row else 0, int(chain_pending), int(min_nonce))
            self.conn.execute(
                "INSERT INTO relayer_nonces(addr,next_nonce,updated_at) VALUES(?,?,?) "
                "ON CONFLICT(addr) DO UPDATE SET next_nonce=excluded.next_nonce,updated_at=excluded.updated_at",
                (a, alloc + 1, now),
            )
            self.conn.execute(
                "INSERT INTO relayer_tx_ledger(addr,nonce,purpose,tx_hash,raw_tx,status,updated_at) VALUES(?,?,?,'','','reserved',?) "
                "ON CONFLICT(addr,nonce) DO UPDATE SET purpose=excluded.purpose,tx_hash='',raw_tx='',status='reserved',updated_at=excluded.updated_at",
                (a, alloc, purpose, now),
            )
            self.conn.execute("COMMIT")
            return alloc
        except Exception:
            self.conn.execute("ROLLBACK")
            raise

    def record_relayer_tx(self, addr: str, nonce: int, purpose: str, tx_hash: str, raw_tx: str, status: str = "broadcast"):
        self.conn.execute(
            "INSERT INTO relayer_tx_ledger(addr,nonce,purpose,tx_hash,raw_tx,status,updated_at) VALUES(?,?,?,?,?,?,?) "
            "ON CONFLICT(addr,nonce) DO UPDATE SET purpose=excluded.purpose,tx_hash=excluded.tx_hash,raw_tx=excluded.raw_tx,status=excluded.status,updated_at=excluded.updated_at",
            (addr.lower(), int(nonce), purpose, tx_hash, raw_tx, status, int(time.time())),
        )

    def mark_relayer_tx_status(self, addr: str, nonce: int, status: str):
        self.conn.execute("UPDATE relayer_tx_ledger SET status=?,updated_at=? WHERE addr=? AND nonce=?", (status, int(time.time()), addr.lower(), int(nonce)))

    def get_relayer_tx(self, addr: str, nonce: int) -> Optional[Dict[str, Any]]:
        row = self.conn.execute("SELECT * FROM relayer_tx_ledger WHERE addr=? AND nonce=?", (addr.lower(), int(nonce))).fetchone()
        return dict(row) if row else None

    def reclaim_unbroadcast_nonce(self, addr: str, nonce: int) -> bool:
        """仅当该 nonce 从未广播（status=='reserved'）且位于分配器顶端（next_nonce==nonce+1）时，事务回退避免空洞。"""
        a, now = addr.lower(), int(time.time())
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            nrow = self.conn.execute("SELECT next_nonce FROM relayer_nonces WHERE addr=?", (a,)).fetchone()
            lrow = self.conn.execute("SELECT status FROM relayer_tx_ledger WHERE addr=? AND nonce=?", (a, int(nonce))).fetchone()
            if nrow and int(nrow["next_nonce"]) == int(nonce) + 1 and lrow and lrow["status"] == "reserved":
                self.conn.execute("UPDATE relayer_nonces SET next_nonce=?,updated_at=? WHERE addr=?", (int(nonce), now, a))
                self.conn.execute("UPDATE relayer_tx_ledger SET status='reclaimed',updated_at=? WHERE addr=? AND nonce=?", (now, a, int(nonce)))
                self.conn.execute("COMMIT")
                return True
            self.conn.execute("ROLLBACK")
            return False
        except Exception:
            self.conn.execute("ROLLBACK")
            raise

    def get_relayer_nonce_state(self, addr: str) -> Tuple[int, List[Dict[str, Any]]]:
        a = addr.lower()
        nrow = self.conn.execute("SELECT next_nonce FROM relayer_nonces WHERE addr=?", (a,)).fetchone()
        rows = self.conn.execute("SELECT * FROM relayer_tx_ledger WHERE addr=? AND status NOT IN ('confirmed','reclaimed') ORDER BY nonce ASC", (a,)).fetchall()
        return (int(nrow["next_nonce"]) if nrow else 0), [dict(r) for r in rows]

    def get_meta(self, key: str, default: str = "") -> str:
        row = self.conn.execute("SELECT v FROM daemon_meta WHERE k=?", (key,)).fetchone()
        return str(row["v"]) if row else default

    def set_meta(self, key: str, value: str):
        self.conn.execute(
            "INSERT INTO daemon_meta(k,v,updated_at) VALUES(?,?,?) "
            "ON CONFLICT(k) DO UPDATE SET v=excluded.v,updated_at=excluded.updated_at",
            (key, str(value), int(time.time())),
        )

    def has_inflight_purpose(self, addr: str, purpose: str) -> bool:
        row = self.conn.execute("SELECT 1 FROM relayer_tx_ledger WHERE addr=? AND purpose=? AND status NOT IN ('confirmed','reclaimed') LIMIT 1", (addr.lower(), purpose)).fetchone()
        return row is not None

    def health_counts(self) -> Tuple[int, int, int, int, int]:
        ar = self.conn.execute("SELECT COUNT(*) FROM day_runs WHERE status NOT IN ('done','needs_reconcile')").fetchone()[0]
        nr = self.conn.execute("SELECT COUNT(*) FROM day_runs WHERE status='needs_reconcile'").fetchone()[0]
        pr = self.conn.execute("SELECT COUNT(*) FROM revoke_queue WHERE status IN ('queued_wait','pending','submitted','retry')").fetchone()[0]
        mr = self.conn.execute("SELECT COUNT(*) FROM revoke_queue WHERE status='needs_manual_revoke'").fetchone()[0]
        po = self.conn.execute("SELECT COUNT(*) FROM report_outbox WHERE status='pending'").fetchone()[0]
        return int(ar), int(pr), int(mr), int(po), int(nr)

    def sync_relayer_nonce_floor(self, addr: str, floor_next: int):
        a, now = addr.lower(), int(time.time())
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            row = self.conn.execute("SELECT next_nonce FROM relayer_nonces WHERE addr=?", (a,)).fetchone()
            nxt = max(int(row["next_nonce"]) if row else 0, int(floor_next))
            self.conn.execute(
                "INSERT INTO relayer_nonces(addr,next_nonce,updated_at) VALUES(?,?,?) "
                "ON CONFLICT(addr) DO UPDATE SET next_nonce=excluded.next_nonce,updated_at=excluded.updated_at",
                (a, nxt, now),
            )
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise

    def get_run(self, day: int) -> Optional[Dict[str, Any]]:
        row = self.conn.execute("SELECT * FROM day_runs WHERE day=?", (day,)).fetchone()
        return dict(row) if row else None

    def active_incomplete_runs(self) -> List[Dict[str, Any]]:
        rows = self.conn.execute(
            "SELECT * FROM day_runs WHERE status IN ('claiming','claimed','binding','bound','staging','staged','executing','pending_receipt','settling','abort_settling','revoking') ORDER BY day ASC"
        ).fetchall()
        return [dict(r) for r in rows]

    def has_active_revoke_conflict(self, user: str, revoke_nonce: int) -> bool:
        row = self.conn.execute("SELECT status FROM revoke_queue WHERE user=? AND revoke_nonce=?", (user.lower(), int(revoke_nonce))).fetchone()
        return bool(row is not None and row["status"] not in ("clean", "queued_wait"))

    def orphan_queued_wait_days(self) -> List[int]:
        rows = self.conn.execute(
            "SELECT DISTINCT rq.day FROM revoke_queue rq LEFT JOIN day_runs dr ON dr.day=rq.day "
            "WHERE rq.status='queued_wait' AND (dr.day IS NULL OR dr.status IN ('done','needs_reconcile'))"
        ).fetchall()
        return [int(r["day"]) for r in rows]

    def reserve_batch_and_claim(self, day: int, open_ts: int, batch_gp_wei: int, selected: List[Dict[str, Any]], delegate: str, snapshot: Dict[str, Any]):
        """在单一 SQLite 事务内原子写入全部 queued_wait 解绑记录并推进 day_runs -> claimed，任一冲突立刻回滚。"""
        now, snap_str = int(time.time()), json.dumps(snapshot, separators=(",", ":"))
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            for pt in selected:
                cur = self.conn.execute(
                    "INSERT INTO revoke_queue(user,revoke_nonce,day,delegate,auth_revoke_json,status,attempts,next_retry_at,last_tx,last_nonce,last_raw_tx,last_err,updated_at) "
                    "VALUES(?,?,?,?,?,'queued_wait',0,0,'',-1,'','',?) "
                    "ON CONFLICT(user,revoke_nonce) DO UPDATE SET day=excluded.day,delegate=excluded.delegate,auth_revoke_json=excluded.auth_revoke_json,"
                    "status='queued_wait',attempts=0,next_retry_at=0,last_tx='',last_nonce=-1,last_raw_tx='',last_err='',updated_at=excluded.updated_at "
                    "WHERE revoke_queue.status IN ('clean','queued_wait')",
                    (pt["user"].lower(), int(pt["authRevoke"]["nonce"]), int(day), delegate.lower(), json.dumps(pt["authRevoke"]), now),
                )
                if cur.rowcount != 1:
                    raise RuntimeError(f"Active revoke conflict for {pt['user']} nonce={pt['authRevoke']['nonce']}")
            self.conn.execute(
                "INSERT INTO day_runs(day,status,target_open_ts,batch_gp_wei,bind_nonce,bind_tx,exec_nonce,exec_tx,snapshot_json,updated_at) "
                "VALUES(?,'claimed',?,?,-1,'',-1,'',?,?) "
                "ON CONFLICT(day) DO UPDATE SET status='claimed',target_open_ts=excluded.target_open_ts,batch_gp_wei=excluded.batch_gp_wei,"
                "snapshot_json=excluded.snapshot_json,updated_at=excluded.updated_at",
                (int(day), int(open_ts), str(batch_gp_wei), snap_str, now),
            )
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise

    def save_run(self, day: int, status: str, target_open_ts: int, batch_gp_wei: int = 0, bind_nonce: int = -1, bind_tx: str = "", exec_nonce: int = -1, exec_tx: str = "", snapshot: Optional[Dict[str, Any]] = None):
        snap_str = json.dumps(snapshot, separators=(",", ":")) if snapshot is not None else "{}"
        self.conn.execute(
            "INSERT INTO day_runs(day,status,target_open_ts,batch_gp_wei,bind_nonce,bind_tx,exec_nonce,exec_tx,snapshot_json,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?) "
            "ON CONFLICT(day) DO UPDATE SET status=excluded.status,"
            "target_open_ts=CASE WHEN excluded.target_open_ts>0 THEN excluded.target_open_ts ELSE day_runs.target_open_ts END,"
            "batch_gp_wei=CASE WHEN excluded.batch_gp_wei!='0' THEN excluded.batch_gp_wei ELSE day_runs.batch_gp_wei END,"
            "bind_nonce=CASE WHEN excluded.bind_nonce>=0 THEN excluded.bind_nonce ELSE day_runs.bind_nonce END,"
            "bind_tx=CASE WHEN excluded.bind_tx!='' THEN excluded.bind_tx ELSE day_runs.bind_tx END,"
            "exec_nonce=CASE WHEN excluded.exec_nonce>=0 THEN excluded.exec_nonce ELSE day_runs.exec_nonce END,"
            "exec_tx=CASE WHEN excluded.exec_tx!='' THEN excluded.exec_tx ELSE day_runs.exec_tx END,"
            "snapshot_json=CASE WHEN excluded.snapshot_json!='{}' THEN excluded.snapshot_json ELSE day_runs.snapshot_json END,updated_at=excluded.updated_at",
            (day, status, target_open_ts, str(batch_gp_wei), bind_nonce, bind_tx, exec_nonce, exec_tx, snap_str, int(time.time())),
        )

    def release_day_revokes(self, day: int):
        self.conn.execute("UPDATE revoke_queue SET status='pending',next_retry_at=0,updated_at=? WHERE day=? AND status='queued_wait'", (int(time.time()), int(day)))

    def runnable_revokes(self) -> List[Dict[str, Any]]:
        rows = self.conn.execute("SELECT * FROM revoke_queue WHERE status IN ('pending','submitted','retry') AND next_retry_at<=? ORDER BY day ASC,updated_at ASC", (int(time.time()),)).fetchall()
        return [dict(r) for r in rows]

    def update_revoke(self, user: str, revoke_nonce: int, status: str, last_tx: str = "", last_err: str = "", inc_attempts: bool = False, backoff_sec: int = 0, last_nonce: int = -1, last_raw_tx: str = ""):
        now = int(time.time())
        nxt = now + backoff_sec if backoff_sec > 0 else 0
        self.conn.execute(
            "UPDATE revoke_queue SET status=?,attempts=attempts+?,next_retry_at=?,"
            "last_tx=CASE WHEN ?!='' THEN ? ELSE last_tx END,last_nonce=CASE WHEN ?>=0 THEN ? ELSE last_nonce END,"
            "last_raw_tx=CASE WHEN ?!='' THEN ? ELSE last_raw_tx END,last_err=?,updated_at=? WHERE user=? AND revoke_nonce=?",
            (status, 1 if inc_attempts else 0, nxt, last_tx, last_tx, int(last_nonce), int(last_nonce), last_raw_tx, last_raw_tx, last_err[:240], now, user.lower(), int(revoke_nonce)),
        )

    def commit_settlement_and_outbox(self, day: int, run_summary: Dict[str, Any], user_results: List[Dict[str, Any]], target_open_ts: int = 0, terminal_status: str = "done"):
        """在同一 SQLite 事务内原子 UPSERT 当日终态并按唯一键 (day, chunk_idx) 写入 Outbox，彻底防崩溃断链与重复上报。"""
        now = int(time.time())
        chunks = [user_results[i:i + REPORT_CHUNK_SIZE] for i in range(0, len(user_results), REPORT_CHUNK_SIZE)] or [[]]
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            cur = self.conn.execute(
                "INSERT INTO day_runs(day,status,target_open_ts,batch_gp_wei,bind_nonce,bind_tx,exec_nonce,exec_tx,snapshot_json,updated_at) VALUES(?,?,?,'0',-1,'',-1,'','{}',?) "
                "ON CONFLICT(day) DO UPDATE SET status=excluded.status,"
                "target_open_ts=CASE WHEN excluded.target_open_ts>0 THEN excluded.target_open_ts ELSE day_runs.target_open_ts END,updated_at=excluded.updated_at "
                "WHERE day_runs.status NOT IN ('done','needs_reconcile')",
                (int(day), terminal_status, int(target_open_ts), now),
            )
            if cur.rowcount > 0:
                for idx, chunk in enumerate(chunks):
                    payload: Dict[str, Any] = {"action": "report_run", "results": chunk}
                    if idx == 0:
                        payload["run"] = run_summary
                    self.conn.execute(
                        "INSERT OR IGNORE INTO report_outbox(day,chunk_idx,payload_json,attempts,next_retry_at,status,last_err,updated_at) VALUES(?,?,?,0,0,'pending','',?)",
                        (int(day), idx, json.dumps(payload, separators=(",", ":")), now),
                    )
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise

    def pending_outbox(self) -> List[Dict[str, Any]]:
        rows = self.conn.execute("SELECT * FROM report_outbox WHERE status='pending' AND next_retry_at<=? ORDER BY id ASC LIMIT 20", (int(time.time()),)).fetchall()
        return [dict(r) for r in rows]

    def mark_outbox(self, oid: int, done: bool, err: str = "", backoff_sec: int = 0):
        now = int(time.time())
        if done:
            self.conn.execute("UPDATE report_outbox SET status='sent',last_err='',updated_at=? WHERE id=?", (now, oid))
        else:
            self.conn.execute("UPDATE report_outbox SET attempts=attempts+1,next_retry_at=?,last_err=?,updated_at=? WHERE id=?", (now + max(5, backoff_sec), err[:240], now, oid))


class MultiRpc:
    """官方 Anubis RPC 默认优先读取 + 私人节点兜底 + 交易并发全路扇出。"""

    def __init__(self):
        self.client = httpx.AsyncClient(timeout=httpx.Timeout(6.0, connect=3.0))

    async def close(self):
        await self.client.aclose()

    def _read_urls(self, prefer_local: bool = False) -> List[str]:
        # 全局铁律 #2：常规读取默认优先官方 4 节点，本地私人节点排末尾兜底
        return ([LOCAL_HTTP_RPC] + OFFICIAL_RPCS) if prefer_local else (OFFICIAL_RPCS + [LOCAL_HTTP_RPC])

    @staticmethod
    def _parse_batch_resp(arr: Any, n: int) -> Optional[List[Any]]:
        if not isinstance(arr, list) or len(arr) != n:
            return None
        by_id: Dict[int, Any] = {}
        for item in arr:
            if not isinstance(item, dict) or "error" in item or "result" not in item or item["result"] is None:
                return None
            by_id[int(item["id"])] = item["result"]
        return [by_id[i + 1] for i in range(n)] if len(by_id) == n else None

    async def read_batch(self, calls: List[Tuple[str, list]], prefer_local: bool = False) -> List[Any]:
        """严格校验批量响应长度、ID 对应与零单项错误，任何残缺立刻切换下一个 RPC 节点。"""
        if not calls:
            return []
        payload = [{"jsonrpc": "2.0", "id": i + 1, "method": m, "params": p} for i, (m, p) in enumerate(calls)]
        last_err = "no rpc"
        for url in self._read_urls(prefer_local=prefer_local):
            try:
                r = await self.client.post(url, json=payload)
                if r.status_code != 200:
                    last_err = f"{url} HTTP {r.status_code}"
                    continue
                parsed = self._parse_batch_resp(r.json(), len(calls))
                if parsed is not None:
                    return parsed
                last_err = f"{url} bad batch response"
            except Exception as e:
                last_err = f"{url}: {e}"
        raise RuntimeError(f"All RPC batch calls failed: {last_err}")

    async def call_one(self, method: str, params: list, prefer_local: bool = False, allow_null: bool = False) -> Any:
        payload = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
        last_err = "no rpc"
        for url in self._read_urls(prefer_local=prefer_local):
            try:
                r = await self.client.post(url, json=payload)
                if r.status_code != 200:
                    last_err = f"{url} HTTP {r.status_code}"
                    continue
                j = r.json()
                if "error" in j:
                    last_err = f"{url} {j['error']}"
                    continue
                res = j.get("result")
                if res is None and not allow_null:
                    last_err = f"{url} null result"
                    continue
                return res
            except Exception as e:
                last_err = f"{url}: {e}"
        raise RuntimeError(f"RPC {method} failed: {last_err}")

    async def read_batch_fast(self, calls: List[Tuple[str, list]], timeout_sec: float = 2.0) -> List[Any]:
        """关键路径并发竞速批量读：同时请求官方主/二节点与本地节点，首个完整无错结果立即返回。"""
        if not calls:
            return []
        payload = [{"jsonrpc": "2.0", "id": i + 1, "method": m, "params": p} for i, (m, p) in enumerate(calls)]

        async def _req(url: str) -> Optional[List[Any]]:
            try:
                r = await self.client.post(url, json=payload, timeout=timeout_sec)
                return self._parse_batch_resp(r.json(), len(calls)) if r.status_code == 200 else None
            except Exception:
                return None

        tasks = [asyncio.create_task(_req(u)) for u in (OFFICIAL_RPCS[0], OFFICIAL_RPCS[1], LOCAL_HTTP_RPC)]
        try:
            for fut in asyncio.as_completed(tasks):
                res = await fut
                if res is not None:
                    return res
            return await self.read_batch(calls, prefer_local=False)
        finally:
            for t in tasks:
                if not t.done():
                    t.cancel()

    async def get_receipt_checked(self, tx_hash: str) -> Tuple[Optional[Dict[str, Any]], bool]:
        """并发竞速查询全部 5 个节点（本地 + 官方 4 路），严格校验 result 存在性、txHash/blockNumber/status/logs 完整性。"""
        want_h = tx_hash.lower()

        async def _probe(url: str) -> Tuple[Optional[Dict[str, Any]], bool]:
            try:
                r = await self.client.post(url, json={"jsonrpc": "2.0", "id": 1, "method": "eth_getTransactionReceipt", "params": [tx_hash]}, timeout=2.5)
                if r.status_code == 200:
                    j = r.json()
                    if isinstance(j, dict) and j.get("id") == 1 and "error" not in j and "result" in j:
                        res = j["result"]
                        if res is None:
                            return None, True
                        if isinstance(res, dict) and str(res.get("transactionHash") or "").lower() == want_h and isinstance(res.get("blockNumber"), str) and res["blockNumber"].startswith("0x") and res.get("status") in ("0x0", "0x1") and isinstance(res.get("logs"), list):
                            return res, True
            except Exception:
                pass
            return None, False

        tasks = [asyncio.create_task(_probe(u)) for u in [LOCAL_HTTP_RPC] + OFFICIAL_RPCS]
        any_ok = False
        try:
            for fut in asyncio.as_completed(tasks):
                rec, ok = await fut
                any_ok = any_ok or ok
                if rec is not None:
                    return rec, True
            return None, any_ok
        finally:
            for t in tasks:
                if not t.done():
                    t.cancel()

    async def get_tx_missing_quorum(self, tx_hash: str, min_block_ts: int) -> Tuple[bool, int]:
        """至少 2 个同步新鲜节点（最新块时间 > min_block_ts）一致确认交易既无回执也不在池中，方判定丢失，防单落后节点误判。"""
        want_h = tx_hash.lower()
        missing_fresh = 0
        payload = [
            {"jsonrpc": "2.0", "id": 1, "method": "eth_getTransactionByHash", "params": [tx_hash]},
            {"jsonrpc": "2.0", "id": 2, "method": "eth_getTransactionReceipt", "params": [tx_hash]},
            {"jsonrpc": "2.0", "id": 3, "method": "eth_getBlockByNumber", "params": ["latest", False]},
        ]
        for url in OFFICIAL_RPCS + [LOCAL_HTTP_RPC]:
            try:
                r = await self.client.post(url, json=payload, timeout=3.0)
                if r.status_code != 200:
                    continue
                arr = r.json()
                if not isinstance(arr, list) or len(arr) != 3:
                    continue
                by_id = {int(it["id"]): it for it in arr if isinstance(it, dict) and "id" in it}
                if len(by_id) != 3:
                    continue
                if any("error" in by_id[i] or "result" not in by_id[i] for i in (1, 2, 3)):
                    continue
                tx_r = by_id[1]["result"]
                rc_r = by_id[2]["result"]
                bk_r = by_id[3]["result"]
                if isinstance(tx_r, dict) and str(tx_r.get("hash") or "").lower() == want_h:
                    return False, missing_fresh
                if isinstance(rc_r, dict) and str(rc_r.get("transactionHash") or "").lower() == want_h:
                    return False, missing_fresh
                if tx_r is None and rc_r is None and isinstance(bk_r, dict) and isinstance(bk_r.get("timestamp"), str):
                    if int(bk_r["timestamp"], 16) > min_block_ts:
                        missing_fresh += 1
            except Exception:
                pass
        return missing_fresh >= 2, missing_fresh

    async def get_logs_checked(self, address: str, from_block: str, topics: List[Optional[str]]) -> List[Dict[str, Any]]:
        """官方节点优先查询事件日志（用于两阶段早退结算已上链但丢失回执时的链上明细回补）。"""
        last_err = "no rpc"
        flt = {"address": address, "fromBlock": from_block, "toBlock": "latest", "topics": topics}
        for url in self._read_urls(prefer_local=False):
            try:
                r = await self.client.post(
                    url,
                    json={"jsonrpc": "2.0", "id": 1, "method": "eth_getLogs", "params": [flt]},
                    timeout=6.0,
                )
                if r.status_code == 200:
                    j = r.json()
                    if isinstance(j, dict) and "error" not in j and isinstance(j.get("result"), list):
                        return j["result"]
                    last_err = f"{url} bad logs: {j.get('error') if isinstance(j, dict) else 'non-dict'}"
            except Exception as e:
                last_err = f"{url} {e}"
        raise RuntimeError(f"eth_getLogs failed on all RPCs: {last_err}")

    async def get_receipt_anywhere(self, tx_hash: str) -> Optional[Dict[str, Any]]:
        rec, _ = await self.get_receipt_checked(tx_hash)
        return rec

    async def fanout_raw_tx(self, raw_hex: str) -> Tuple[Optional[str], List[str]]:
        """并发扇出至新加坡本地全节点(GETH_RPC_TXFEECAP=0)与 4 官方节点：首个成功即快速返回（最多再等 0.5s 收集其余成功，绝不被单挂起节点卡住 6 秒）。"""
        targets = [LOCAL_HTTP_RPC] + OFFICIAL_RPCS
        payload = {"jsonrpc": "2.0", "id": 1, "method": "eth_sendRawTransaction", "params": [raw_hex]}

        async def _send(url: str):
            try:
                r = await self.client.post(url, json=payload, timeout=3.0)
                j = r.json()
                if "result" in j and isinstance(j["result"], str) and j["result"].startswith("0x"):
                    log.info("fanout OK via %s -> %s", url, j["result"])
                    return url, j["result"], None
                return url, None, str(j.get("error"))
            except Exception as e:
                return url, None, str(e)

        tasks = [asyncio.create_task(_send(u)) for u in targets]
        tx_hash: Optional[str] = None
        errs: List[str] = []
        pending = set(tasks)
        first_ok_at: Optional[float] = None

        while pending:
            timeout = 0.5 if first_ok_at is not None else 3.2
            if first_ok_at is not None:
                rem = 0.5 - (time.monotonic() - first_ok_at)
                if rem <= 0:
                    break
                timeout = rem
            done, pending = await asyncio.wait(pending, timeout=timeout, return_when=asyncio.FIRST_COMPLETED)
            if not done:
                break
            for t in done:
                try:
                    url, h, err = t.result()
                    if h:
                        if tx_hash is None:
                            tx_hash = h
                            first_ok_at = time.monotonic()
                    elif err:
                        errs.append(f"{url}: {err}")
                except Exception as e:
                    errs.append(str(e))
        # 其余未完成的扇出任务放后台自然完成（不取消，以便多节点广播尽量触达）
        return tx_hash, errs


def parse_ticket_strict(
    t: Any,
    exp_day: int,
    exp_pool: str,
    exp_delegate: str,
    open_ts: int,
) -> Dict[str, Any]:
    """发车绑定前严格解析单张票据全部整数字段、时间窗、RLP 预编码与三重本地密码学验签，坏单隔离不影响同批其他用户。"""
    if not isinstance(t, dict):
        raise ValueError("ticket is not a JSON object")
    if type(t.get("v")) is not int or t["v"] != 2:
        raise ValueError(f"unsupported ticket version {t.get('v')!r} (V2 requires integer v=2)")
    if "chainId" in t and _strict_int(t["chainId"], "chainId") != CHAIN_ID:
        raise ValueError(f"ticket chainId {t['chainId']} != {CHAIN_ID}")
    if "pool" in t and str(t["pool"]).lower() != exp_pool.lower():
        raise ValueError("ticket pool mismatch")
    if "delegate" in t and str(t["delegate"]).lower() != exp_delegate.lower():
        raise ValueError("ticket delegate mismatch")

    user = to_checksum_address(str(t["user"]))
    user_low = user.lower()
    ab = t.get("authBind")
    ar = t.get("authRevoke")
    it = t.get("intent")
    if not isinstance(ab, dict) or not isinstance(ar, dict) or not isinstance(it, dict):
        raise ValueError("missing authBind/authRevoke/intent object")
    if str(ab.get("address", "")).lower() != exp_delegate.lower():
        raise ValueError("authBind delegate mismatch")
    if str(ar.get("address", "")).lower() != ZERO_ADDR:
        raise ValueError("authRevoke target not zero")
    if str(it.get("user", "")).lower() != user_low:
        raise ValueError("intent.user != ticket.user")

    # 严格 RLP 字段与曲线范围校验 + 本地 EIP-7702 签名恢复核验
    bind_clean = {
        "chainId": _strict_int(ab["chainId"], "authBind.chainId"),
        "address": exp_delegate.lower(),
        "nonce": _strict_int(ab["nonce"], "authBind.nonce"),
        "yParity": _strict_int(ab["yParity"], "authBind.yParity"),
        "r": str(ab["r"]).lower(),
        "s": str(ab["s"]).lower(),
    }
    rev_clean = {
        "chainId": _strict_int(ar["chainId"], "authRevoke.chainId"),
        "address": ZERO_ADDR,
        "nonce": _strict_int(ar["nonce"], "authRevoke.nonce"),
        "yParity": _strict_int(ar["yParity"], "authRevoke.yParity"),
        "r": str(ar["r"]).lower(),
        "s": str(ar["s"]).lower(),
    }
    _encode_auth_rlp_fields(bind_clean)
    _encode_auth_rlp_fields(rev_clean)
    bind_nonce = bind_clean["nonce"]
    rev_nonce = rev_clean["nonce"]
    if rev_nonce != bind_nonce + 1 or bind_nonce < 0:
        raise ValueError("auth revoke nonce != bind nonce + 1")
    if _recover_7702_auth_signer(bind_clean) != user_low:
        raise ValueError("authBind local ecrecover mismatch")
    if _recover_7702_auth_signer(rev_clean) != user_low:
        raise ValueError("authRevoke local ecrecover mismatch")

    t_day = _strict_int(it["targetDay"], "intent.targetDay")
    if t_day != exp_day:
        raise ValueError(f"ticket targetDay {t_day} != {exp_day}")
    deadline = _strict_int(it["deadline"], "intent.deadline")
    if open_ts > 0 and deadline != open_ts + 15:
        raise ValueError(f"V2 requires ticket deadline {deadline} == open_ts+15 ({open_ts + 15})")

    max_gp = _strict_int(it["maxGasPriceWei"], "intent.maxGasPriceWei")
    max_cost = _strict_int(it["maxTotalCostWei"], "intent.maxTotalCostWei")
    max_fee_bps = _strict_int(it["maxFeeBps"], "intent.maxFeeBps")
    i_nonce = _strict_int(it["intentNonce"], "intent.intentNonce")
    v = _strict_int(it["v"], "intent.v")
    ir_str = it.get("r")
    is_str = it.get("s")
    if not isinstance(ir_str, str) or not isinstance(is_str, str) or not ir_str.startswith("0x") or not is_str.startswith("0x") or len(ir_str) != 66 or len(is_str) != 66:
        raise ValueError("intent r/s must be 0x-prefixed 32-byte hex")
    r_int = int(ir_str, 16)
    s_int = int(is_str, 16)
    if v not in (27, 28) or r_int <= 0 or r_int >= SECP256K1_N or s_int <= 0 or s_int > SECP256K1_HALF_N:
        raise ValueError("bad intent v/r/s or high-S")
    effective_hard_cost_cap = min(MAX_TOTAL_COST_WEI, HARD_MAX_TOTAL_COST_WEI)
    if max_gp <= 0 or max_gp > MAX_SUBMIT_GAS_PRICE_WEI or max_cost <= 0 or max_cost > effective_hard_cost_cap or max_fee_bps < 0 or max_fee_bps > HARD_MAX_FEE_BPS or i_nonce < 0 or i_nonce >= (1 << 256):
        raise ValueError("intent uint out of Option A range")

    r_bytes = r_int.to_bytes(32, "big")
    s_bytes = s_int.to_bytes(32, "big")

    # 本地 EIP-712 V2 销毁意图验签（verifyingContract = POOL_V2）
    dom_sep = keccak(abi_encode(["bytes32", "bytes32", "bytes32", "uint256", "address"], [
        EIP712_DOMAIN_TH, DOMAIN_NAME_H, DOMAIN_VER_H, CHAIN_ID, to_checksum_address(exp_pool)
    ]))
    struct_hash = keccak(abi_encode(
        ["bytes32", "address", "address", "address", "uint256", "uint256", "uint256", "uint256", "uint256", "uint256"],
        [BURN_INTENT_TH, user, to_checksum_address(exp_pool), to_checksum_address(exp_delegate), t_day, deadline, max_gp, max_cost, max_fee_bps, i_nonce],
    ))
    digest = keccak(b"\x19\x01" + dom_sep + struct_hash)
    if Account._recover_hash(digest, signature=r_bytes + s_bytes + bytes([v])).lower() != user_low:
        raise ValueError("intent EIP-712 local ecrecover mismatch")

    order_tuple = (user, t_day, deadline, max_gp, max_cost, max_fee_bps, i_nonce, v, r_bytes, s_bytes)
    abi_encode(["(address,uint256,uint256,uint256,uint256,uint256,uint256,uint8,bytes32,bytes32)"], [order_tuple])

    return {
        "user": user_low,
        "user_cs": user,
        "queuedAt": int(t.get("queuedAt") or 0),
        "authBind": bind_clean,
        "authRevoke": rev_clean,
        "maxGasPriceWei": max_gp,
        "maxTotalCostWei": max_cost,
        "maxFeeBps": max_fee_bps,
        "order_tuple": order_tuple,
    }


class Burn7702Engine:
    def __init__(self, acquire_lock: bool = True):
        if not DRY_RUN:
            if not RELAYER_KEY:
                raise RuntimeError("Live mode (BURN7702_DRY_RUN=0) requires BURN7702_RELAYER_KEY")
            if not POOL_ADDR or not DELEGATE_ADDR:
                raise RuntimeError("Live mode requires pinned BURN7702_POOL_ADDR and BURN7702_DELEGATE_ADDR")
        self._lock_fp = None
        if acquire_lock:
            lock_path = STATE_DB + ".lock"
            os.makedirs(os.path.dirname(os.path.abspath(lock_path)), exist_ok=True)
            self._lock_fp = open(lock_path, "w")
            try:
                fcntl.flock(self._lock_fp.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                self._lock_fp.close()
                self._lock_fp = None
                raise RuntimeError(f"Another Burn7702Engine instance already holds lock {lock_path}")
        self.rpc = MultiRpc()
        self.api = httpx.AsyncClient(timeout=httpx.Timeout(12.0, connect=4.0))
        self.store = StateStore(STATE_DB)
        self.acct = Account.from_key(RELAYER_KEY) if RELAYER_KEY else None
        self.last_stats_day = 0
        self.last_open_ts = 0
        self.last_hb_ts = -1e9
        self.last_claim_check_ts = -1e9
        self.last_claim_tx = self.store.get_meta("last_claim_tx", "")
        try:
            self.last_claim_dai = float(self.store.get_meta("last_claim_dai", "0") or "0")
        except ValueError:
            self.last_claim_dai = 0.0
        try:
            self.last_claim_at = int(self.store.get_meta("last_claim_at", "0") or "0")
        except ValueError:
            self.last_claim_at = 0
        try:
            self.claim_fail_streak = int(self.store.get_meta("claim_fail_streak", "0") or "0")
        except ValueError:
            self.claim_fail_streak = 0
        try:
            self.claim_backoff_until = int(self.store.get_meta("claim_backoff_until", "0") or "0")
        except ValueError:
            self.claim_backoff_until = 0
        self._pending_claim_dai = 0.0
        try:
            self._pending_claim_dai = float(self.store.get_meta("pending_claim_dai", "0") or "0")
        except ValueError:
            self._pending_claim_dai = 0.0

    async def close(self):
        await self.rpc.close()
        await self.api.aclose()
        if self._lock_fp is not None:
            try:
                fcntl.flock(self._lock_fp.fileno(), fcntl.LOCK_UN)
            except OSError:
                pass
            self._lock_fp.close()
            self._lock_fp = None

    def _api_headers(self) -> Dict[str, str]:
        return {"x-burn-key": API_KEY, "content-type": "application/json"}

    async def fetch_day_probe(self, day: Optional[int] = None) -> Dict[str, Any]:
        params = {} if not day else {"day": str(day)}
        r = await self.api.get(API_BASE, params=params, headers=self._api_headers())
        r.raise_for_status()
        j = r.json()
        if not j.get("ok"):
            raise RuntimeError(f"API probe failed: {j}")
        return j

    async def claim_day_batch(self, day: int, claim_id: str) -> Dict[str, Any]:
        r = await self.api.post(
            API_BASE,
            headers=self._api_headers(),
            json={"action": "claim_day", "day": day, "claimId": claim_id},
        )
        r.raise_for_status()
        j = r.json()
        if not j.get("ok"):
            raise RuntimeError(f"claim_day failed: {j}")
        return j

    async def flush_outbox(self):
        if DRY_RUN:
            return
        items = self.store.pending_outbox()
        for row in items:
            oid = int(row["id"])
            attempts = int(row["attempts"])
            try:
                payload = json.loads(row["payload_json"])
                r = await self.api.post(API_BASE, headers=self._api_headers(), json=payload)
                if r.status_code == 200:
                    j = r.json()
                    if j.get("ok") is True:
                        self.store.mark_outbox(oid, done=True)
                        log.info("outbox #%d reported OK (day=%s)", oid, row["day"])
                        continue
                    err = f"api ok!=true: {j}"
                else:
                    err = f"HTTP {r.status_code}: {r.text[:120]}"
            except Exception as e:
                err = str(e)
            backoff = min(300, 5 * (2 ** min(attempts, 6)))
            self.store.mark_outbox(oid, done=False, err=err, backoff_sec=backoff)
            log.warning("outbox #%d retry in %ds: %s", oid, backoff, err)

    async def _next_relayer_nonce(self, min_nonce: int = 0, fast: bool = False, purpose: str = "generic") -> int:
        assert self.acct is not None
        if fast:
            res = (await self.rpc.read_batch_fast([("eth_getTransactionCount", [self.acct.address, "pending"])]))[0]
        else:
            res = await self.rpc.call_one("eth_getTransactionCount", [self.acct.address, "pending"], prefer_local=False)
        return self.store.reserve_relayer_nonce(self.acct.address, int(res, 16), min_nonce=min_nonce, purpose=purpose)

    async def _ensure_nonce_closed(self, nonce: int, allow_reclaim: bool = False) -> bool:
        """
        彻底消除任何中止/失败分支造成的中继 Nonce 空洞：
          1) 若该 nonce 从未广播（status=='reserved'）且位于分配器顶端，直接事务回退（0 损耗）；
          2) 若链上 latest > nonce，标 confirmed 返回 True；
          3) 否则持久化并广播 0 值自转占位交易（同 nonce 幂等重播），等待确认或复读 latest > nonce 后方返回 True！
        """
        if nonce < 0 or self.acct is None or DRY_RUN:
            return True
        if allow_reclaim and self.store.reclaim_unbroadcast_nonce(self.acct.address, nonce):
            log.info("Cleanly reclaimed unbroadcast relayer nonce=%d (zero gap)", nonce)
            return True
        try:
            lat_n = int(await self.rpc.call_one("eth_getTransactionCount", [self.acct.address, "latest"], prefer_local=False), 16)
            if lat_n > nonce:
                self.store.mark_relayer_tx_status(self.acct.address, nonce, "confirmed")
                return True
            existing = self.store.get_relayer_tx(self.acct.address, nonce)
            if existing and existing.get("purpose") == "cancel_gap" and existing.get("raw_tx") and existing.get("tx_hash"):
                raw_c = str(existing["raw_tx"])
                tx_c = str(existing["tx_hash"])
            else:
                gp_c = max(SETTLE_GAS_PRICE_WEI, await self._dynamic_maint_gas_price())
                signed_c = self.acct.sign_transaction({
                    "chainId": CHAIN_ID,
                    "nonce": nonce,
                    "to": self.acct.address,
                    "value": 0,
                    "gas": 21_000,
                    "gasPrice": gp_c,
                })
                raw_c = "0x" + signed_c.raw_transaction.hex()
                tx_c = "0x" + signed_c.hash.hex()
                self.store.record_relayer_tx(self.acct.address, nonce, "cancel_gap", tx_c, raw_c, status="broadcast")
            sent_c, errs_c = await self.rpc.fanout_raw_tx(raw_c)
            if not sent_c:
                log.warning("Cancel-noop at nonce=%d fanout failed: %s", nonce, errs_c)
                return False
            rec_c = await self._wait_receipt(sent_c, timeout_sec=8.0)
            if rec_c is not None:
                self.store.mark_relayer_tx_status(self.acct.address, nonce, "confirmed")
                log.info("Closed relayer nonce=%d via cancel-noop %s (status=%s)", nonce, sent_c, rec_c.get("status"))
                return True
            lat_n2 = int(await self.rpc.call_one("eth_getTransactionCount", [self.acct.address, "latest"], prefer_local=False), 16)
            if lat_n2 > nonce:
                self.store.mark_relayer_tx_status(self.acct.address, nonce, "confirmed")
                return True
            return False
        except Exception as e:
            log.warning("_ensure_nonce_closed(%d) err: %s", nonce, e)
            return False

    async def reconcile_relayer_nonce_gaps(self):
        """启动与每轮对账自愈：扫描 [chain_latest, next_nonce-1] 内所有已留洞且不在 mempool 中的孤儿 nonce，自动回退或发占位交易补洞。"""
        if DRY_RUN or self.acct is None:
            return
        try:
            lat_hex, pend_hex = await self.rpc.read_batch([
                ("eth_getTransactionCount", [self.acct.address, "latest"]),
                ("eth_getTransactionCount", [self.acct.address, "pending"]),
            ], prefer_local=False)
            chain_latest = int(lat_hex, 16)
            chain_pending = int(pend_hex, 16)
        except Exception as e:
            log.warning("reconcile_relayer_nonce_gaps RPC err: %s", e)
            return
        self.store.sync_relayer_nonce_floor(self.acct.address, chain_pending)
        next_n, open_rows = self.store.get_relayer_nonce_state(self.acct.address)
        by_nonce = {int(r["nonce"]): r for r in open_rows}
        now = int(time.time())
        for r in open_rows:
            rn = int(r["nonce"])
            if rn < chain_latest:
                self.store.mark_relayer_tx_status(self.acct.address, rn, "confirmed")
        # 收集正在窗内等待中的活跃 run nonce，避免误取消正常在途的发车/预授/结算/归档交易
        protected_nonces = set()
        for run in self.store.active_incomplete_runs():
            ots = int(run.get("target_open_ts") or 0)
            if ots > 0 and now <= ots + 180:
                if int(run.get("bind_nonce", -1)) >= 0:
                    protected_nonces.add(int(run["bind_nonce"]))
                if int(run.get("exec_nonce", -1)) >= 0:
                    protected_nonces.add(int(run["exec_nonce"]))
                try:
                    sn_obj = json.loads(run.get("snapshot_json") or "{}")
                    for nk in ("stageNonce", "settleNonce", "finalizeNonce"):
                        if sn_obj.get(nk) is not None and int(sn_obj[nk]) >= 0:
                            protected_nonces.add(int(sn_obj[nk]))
                except Exception:
                    pass
        for n in range(chain_latest, next_n):
            if n in protected_nonces:
                continue
            row = by_nonce.get(n)
            if row and row["status"] == "reserved":
                if n == next_n - 1 and now - int(row["updated_at"]) >= 15:
                    if self.store.reclaim_unbroadcast_nonce(self.acct.address, n):
                        log.info("Reclaimed stale reserved nonce=%d on startup/reconcile", n)
                        continue
                if now - int(row["updated_at"]) >= 25:
                    await self._ensure_nonce_closed(n, allow_reclaim=False)
                continue
            if n >= chain_pending:
                if row and row["purpose"] in ("revoke", "settle", "claim_credit") and row.get("tx_hash"):
                    rc_x, _ = await self.rpc.get_receipt_checked(str(row["tx_hash"]))
                    if rc_x is not None:
                        self.store.mark_relayer_tx_status(self.acct.address, n, "confirmed")
                        if row["purpose"] == "claim_credit":
                            self._record_claim_outcome(str(row["tx_hash"]), rc_x.get("status") == "0x1", self._pending_claim_dai)
                        continue
                # 注意：claim_credit 无原文重播器，不享受 60 秒免补洞豁免，统一按 25 秒超时即刻补洞防阻塞发车 nonce！
                if row and row["purpose"] in ("revoke", "settle", "stage", "finalize_expired") and row.get("raw_tx") and now - int(row["updated_at"]) < 60:
                    continue
                if row is None or now - int(row["updated_at"]) >= 25:
                    log.warning("Detected relayer nonce gap at %d (latest=%d, pending=%d, next=%d); healing via cancel-noop", n, chain_latest, chain_pending, next_n)
                    await self._ensure_nonce_closed(n, allow_reclaim=False)

    def _record_claim_outcome(self, tx_hash: str, ok: bool, dai_amt: float):
        """统一持久化自动报销成功结果或回滚退避状态（即时确认与异步对账共用）。"""
        now_i = int(time.time())
        if ok:
            self.claim_fail_streak = 0
            self.claim_backoff_until = 0
            self.last_claim_tx = tx_hash
            if dai_amt > 0:
                self.last_claim_dai = round(dai_amt, 4)
            self.last_claim_at = now_i
            self._pending_claim_dai = 0.0
            self.store.set_meta("last_claim_tx", self.last_claim_tx)
            self.store.set_meta("last_claim_dai", f"{self.last_claim_dai:.4f}")
            self.store.set_meta("last_claim_at", str(self.last_claim_at))
            self.store.set_meta("claim_fail_streak", "0")
            self.store.set_meta("claim_backoff_until", "0")
            self.store.set_meta("pending_claim_dai", "0")
        else:
            self._note_claim_failure("on-chain revert " + tx_hash)

    def _note_claim_failure(self, reason: str, force_sec: int = 0):
        """持久化自动报销连续失败计数与指数退避冷却（5m -> 15m -> 60m），彻底阻断循环烧 Gas。"""
        self.claim_fail_streak = getattr(self, "claim_fail_streak", 0) + 1
        idx = min(len(CLAIM_BACKOFF_STEPS_SEC) - 1, max(0, self.claim_fail_streak - 1))
        wait_s = max(force_sec, CLAIM_BACKOFF_STEPS_SEC[idx])
        self.claim_backoff_until = int(time.time()) + wait_s
        self.store.set_meta("claim_fail_streak", str(self.claim_fail_streak))
        self.store.set_meta("claim_backoff_until", str(self.claim_backoff_until))
        log.warning("auto_claim_relayer_credit paused %ds (streak=%d): %s", wait_s, self.claim_fail_streak, reason)

    async def auto_claim_relayer_credit(self, force: bool = False) -> bool:
        """发车完结且解绑清空后、以及非发车窗平静期低 Gas 自动把合约 relayerCredit 提回热中继钱包。"""
        if DRY_RUN or not AUTO_CLAIM_ENABLED or self.acct is None or not POOL_ADDR:
            return False
        now_i = int(time.time())
        if now_i < getattr(self, "claim_backoff_until", 0):
            return False
        # 1) 发车临界窗口与在途任务硬隔离：存在活跃场次、待解绑队列或处于开闸前 10 分钟~后 2 分钟一律跳过，绝不阻塞发车/解绑 nonce！
        ar, pr, _mr, _po, _nr = self.store.health_counts()
        if ar > 0 or pr > 0:
            return False
        if not force and getattr(self, "last_open_ts", 0) > 0:
            sec_to_open = self.last_open_ts - now_i
            if -CLAIM_LAUNCH_GUARD_AFTER_SEC <= sec_to_open <= CLAIM_LAUNCH_GUARD_BEFORE_SEC:
                return False
        now_m = time.monotonic()
        if not force and now_m - self.last_claim_check_ts < 60.0:
            return False
        self.last_claim_check_ts = now_m
        if self.store.has_inflight_purpose(self.acct.address, "claim_credit"):
            return False
        try:
            r_hex, b_hex, rel_hex, lock_hex = await self.rpc.read_batch([
                ("eth_call", [{"to": POOL_ADDR, "data": "0x" + SEL_RELAYER_CREDIT.hex()}, "latest"]),
                ("eth_call", [{"to": DAI_ADDR, "data": "0x" + SEL_DAI_BAL.hex() + self.acct.address[2:].lower().rjust(64, "0")}, "latest"]),
                ("eth_call", [{"to": POOL_ADDR, "data": "0x" + SEL_RELAYER.hex()}, "latest"]),
                ("eth_call", [{"to": POOL_ADDR, "data": "0x" + SEL_IS_LOCK_WINDOW.hex()}, "latest"]),
            ], prefer_local=False)
            credit, rel_dai = int(r_hex, 16), int(b_hex, 16)
            onchain_relayer = "0x" + str(rel_hex)[2:].rjust(64, "0")[-40:].lower()
            is_lock = int(lock_hex, 16) != 0
        except Exception as e:
            log.warning("auto_claim_relayer_credit read err: %s", e)
            return False
        if credit <= 0 or credit < AUTO_CLAIM_MIN_WEI or is_lock:
            return False
        if onchain_relayer != self.acct.address.lower():
            self._note_claim_failure(f"relayer mismatch (on-chain {onchain_relayer} != local {self.acct.address.lower()})", force_sec=3600)
            return False
        # 2) 市场动态气价守卫：当前链上气价高于 500 gwei 时严禁发低价报销，避免占住 nonce 队头！
        maint_gp = await self._dynamic_maint_gas_price()
        if maint_gp > 500 * 10**9:
            log.info("auto_claim_relayer_credit deferred: market maint gas %d gwei > 500 gwei cap", maint_gp // 10**9)
            return False
        gp = max(SETTLE_GAS_PRICE_WEI, maint_gp)
        min_bal_needed = max(10**17, 120_000 * gp + 2 * 10**16)
        if rel_dai < min_bal_needed:
            log.info("auto_claim_relayer_credit skipped: relayer balance %.4f < min reserve %.4f DAI", rel_dai / 1e18, min_bal_needed / 1e18)
            return False
        # 3) 分配 nonce 前先做 eth_call 模拟预演，任何合约拒绝直接退避且 0 Gas 损耗！
        calldata = SEL_CLAIM_RELAYER_CREDIT + abi_encode(["address", "uint256"], [to_checksum_address(self.acct.address), credit])
        try:
            await self.rpc.call_one("eth_call", [{"from": to_checksum_address(self.acct.address), "to": to_checksum_address(POOL_ADDR), "data": "0x" + calldata.hex()}, "latest"], prefer_local=False)
        except Exception as e:
            self._note_claim_failure(f"eth_call simulation failed: {e}")
            return False
        c_nonce = -1
        broadcasted = False
        sent_c = None
        claim_dai_f = round(credit / 1e18, 4)
        try:
            c_nonce = await self._next_relayer_nonce(purpose="claim_credit")
            signed_c = self.acct.sign_transaction({"chainId": CHAIN_ID, "nonce": c_nonce, "to": to_checksum_address(POOL_ADDR), "value": 0, "gas": 120_000, "gasPrice": gp, "data": calldata})
            raw_c, c_hash = "0x" + signed_c.raw_transaction.hex(), "0x" + signed_c.hash.hex()
            self._pending_claim_dai = claim_dai_f
            self.store.set_meta("pending_claim_dai", f"{claim_dai_f:.4f}")
            self.store.record_relayer_tx(self.acct.address, c_nonce, "claim_credit", c_hash, raw_c, status="broadcast")
            broadcasted = True
            sent_c, c_errs = await self.rpc.fanout_raw_tx(raw_c)
            if not sent_c:
                log.warning("auto_claim_relayer_credit fanout failed (nonce=%d): %s; closing nonce", c_nonce, c_errs)
                await self._ensure_nonce_closed(c_nonce, allow_reclaim=False)
                return False
            rec_c = await self._wait_receipt(sent_c, timeout_sec=10.0)
            if rec_c is not None:
                self.store.mark_relayer_tx_status(self.acct.address, c_nonce, "confirmed")
                if rec_c.get("status") == "0x1":
                    self._record_claim_outcome(sent_c, True, claim_dai_f)
                    log.info("Auto-claimed relayerCredit %.4f DAI -> %s (gp=%d gwei)", self.last_claim_dai, sent_c, gp // 10**9)
                    return True
                self._record_claim_outcome(sent_c, False, claim_dai_f)
                return False
            log.info("auto_claim_relayer_credit tx %s pending; will reconcile next loop", sent_c)
            return False
        except Exception as e:
            if c_nonce >= 0 and not sent_c:
                await self._ensure_nonce_closed(c_nonce, allow_reclaim=(not broadcasted))
            log.warning("auto_claim_relayer_credit err: %s", e)
            return False

    async def send_daemon_heartbeat(self, force: bool = False):
        """定期向 /api/burn-pool 汇报脱敏健康心跳供站长后台实时监控（默认 180 秒，远低于 KV 写配额）。"""
        now_m = time.monotonic()
        if not force and now_m - self.last_hb_ts < HEARTBEAT_INTERVAL_SEC:
            return
        self.last_hb_ts = now_m
        rel_dai: Optional[float] = None
        rel_credit: Optional[float] = None
        if self.acct is not None:
            try:
                calls = [("eth_call", [{"to": DAI_ADDR, "data": "0x" + SEL_DAI_BAL.hex() + self.acct.address[2:].lower().rjust(64, "0")}, "latest"])]
                if POOL_ADDR:
                    calls.append(("eth_call", [{"to": POOL_ADDR, "data": "0x" + SEL_RELAYER_CREDIT.hex()}, "latest"]))
                rs = await self.rpc.read_batch(calls, prefer_local=False)
                rel_dai = round(int(rs[0], 16) / 1e18, 4)
                if len(rs) > 1:
                    rel_credit = round(int(rs[1], 16) / 1e18, 4)
            except Exception:
                pass
        ar, pr, mr, po, nr = self.store.health_counts()
        payload = {
            "action": "heartbeat",
            "relayer": self.acct.address.lower() if self.acct else "",
            "relayerDai": rel_dai,
            "relayerCreditDai": rel_credit,
            "dryRun": DRY_RUN,
            "activeRuns": ar,
            "pendingRevokes": pr,
            "manualRevokes": mr,
            "pendingOutbox": po,
            "needsReconcile": nr,
            "settleGwei": SETTLE_GWEI,
            "autoClaimMinDai": AUTO_CLAIM_MIN_DAI,
            "autoClaimEnabled": AUTO_CLAIM_ENABLED,
            "claimFailStreak": getattr(self, "claim_fail_streak", 0),
            "lastClaimTx": self.last_claim_tx,
            "lastClaimDai": self.last_claim_dai,
            "lastClaimAt": self.last_claim_at,
            "maxDepositDai": int(MAX_DEPOSIT_DAI),
            "minProfitDai": MIN_PROFIT_DAI,
        }
        try:
            r = await self.api.post(API_BASE, headers=self._api_headers(), json=payload, timeout=5.0)
            if r.status_code != 200:
                log.warning("heartbeat HTTP %s", r.status_code)
        except Exception as e:
            log.warning("heartbeat err: %s", e)

    async def _dynamic_maint_gas_price(self, fast: bool = False) -> int:
        """动态读取市场 Gas，确保 bind/revoke 稳定打包且受硬顶保护（默认封顶 5 万 gwei 避免瞬间高气价天价解绑）。"""
        cap = MAX_MAINT_GWEI * 10**9
        floor = 50 * 10**9
        try:
            if fast:
                gp_hex = (await self.rpc.read_batch_fast([("eth_gasPrice", [])]))[0]
            else:
                gp_hex = await self.rpc.call_one("eth_gasPrice", [], prefer_local=False)
            live_gp = int(gp_hex, 16)
            return max(floor, min(cap, int(live_gp * 15 // 10)))
        except Exception:
            return max(floor, min(cap, 100 * 10**9))

    async def _wait_receipt(self, tx_hash: str, timeout_sec: float = 18.0) -> Optional[Dict[str, Any]]:
        deadline = time.monotonic() + timeout_sec
        while time.monotonic() < deadline:
            rec = await self.rpc.get_receipt_anywhere(tx_hash)
            if rec is not None:
                return rec
            await asyncio.sleep(0.5)
        return None

    async def collect_and_report_daily_stats(self, day: int) -> bool:
        """每日 11:59:25 后自动抓链上真实区块时间戳、中标数与 Gas 分布上报 /api/burn-pool。"""
        try:
            b_hex, opens_hex = await self.rpc.read_batch([
                ("eth_call", [{"to": CLOCK_ADDR, "data": "0x" + (SEL_DAY_START + abi_encode(["uint256"], [day])).hex()}, "latest"]),
                ("eth_call", [{"to": GATE_ADDR, "data": "0x" + SEL_OPENS_AFTER.hex()}, "latest"]),
            ])
            open_ts = int(b_hex, 16) + int(opens_hex, 16)
            latest_blk = await self.rpc.call_one("eth_getBlockByNumber", ["latest", False])
            cur_num, cur_ts = int(latest_blk["number"], 16), int(latest_blk["timestamp"], 16)
            if cur_ts < open_ts + 20:
                return False
            est_block = max(1, cur_num - max(0, cur_ts - open_ts))
            logs = await self.rpc.call_one("eth_getLogs", [{"fromBlock": hex(max(1, est_block - 15)), "toBlock": hex(min(cur_num, est_block + 30)), "address": LGNS_ADDR, "topics": [TOPIC_LGNS_BURNED, None, "0x" + "0" * 64]}])
            if not isinstance(logs, list) or not logs:
                return False
            tx_burns: Dict[str, int] = {}
            blocks = set()
            for lg in logs:
                if int(lg["data"], 16) == FIXED_LGNS:
                    txh = lg["transactionHash"]
                    tx_burns[txh] = tx_burns.get(txh, 0) + 1
                    blocks.add(int(lg["blockNumber"], 16))
            if not tx_burns:
                return False
            open_block, last_block = min(blocks), max(blocks)
            blk_objs = await self.rpc.read_batch([("eth_getBlockByNumber", [hex(open_block), False]), ("eth_getBlockByNumber", [hex(last_block), False])])
            span_sec = max(1, int(blk_objs[1]["timestamp"], 16) - int(blk_objs[0]["timestamp"], 16))
            tx_hashes = list(tx_burns.keys())
            tx_objs = await self.rpc.read_batch([("eth_getTransactionByHash", [h]) for h in tx_hashes])
            batch_won, solo_won, win_gweis = 0, 0, []
            for h, tx in zip(tx_hashes, tx_objs):
                cnt = tx_burns[h]
                if cnt >= 2:
                    batch_won += cnt
                else:
                    solo_won += cnt
                gp = int(tx.get("gasPrice") or tx.get("maxFeePerGas") or "0x0", 16) // 10**9
                if gp > 0:
                    win_gweis.extend([gp] * cnt)
            win_gweis.sort()
            blk_list = list(range(open_block, min(last_block + 4, cur_num + 1)))
            full_blks = await self.rpc.read_batch([("eth_getBlockByNumber", [hex(b), True]) for b in blk_list])
            solo_fail, max_fail_gwei = 0, 0
            cand_txs = [tx for blk in full_blks for tx in (blk.get("transactions") or []) if str(tx.get("to") or "").lower() == LEDGER_ADDR.lower() and str(tx.get("input") or "").startswith("0xffa6b88a")]
            if cand_txs:
                recs = await self.rpc.read_batch([("eth_getTransactionReceipt", [tx["hash"]]) for tx in cand_txs])
                for tx, rec in zip(cand_txs, recs):
                    if rec.get("status") == "0x0":
                        solo_fail += 1
                        max_fail_gwei = max(max_fail_gwei, int(tx.get("gasPrice") or tx.get("maxFeePerGas") or "0x0", 16) // 10**9)
            stat = {
                "day": day, "date": time.strftime("%Y-%m-%d", time.gmtime(open_ts + 8 * 3600)), "openBlock": open_block, "spanSec": span_sec,
                "totalSlots": batch_won + solo_won, "batchWon": batch_won, "soloWon": solo_won, "soloFail": solo_fail, "maxSoloFailGwei": max_fail_gwei,
                "minWinGwei": win_gweis[0] if win_gweis else 0, "medWinGwei": win_gweis[len(win_gweis) // 2] if win_gweis else 0, "maxWinGwei": win_gweis[-1] if win_gweis else 0,
            }
            if DRY_RUN:
                log.info("[DRY_RUN] Collected day %d stat: %s", day, stat)
                return True
            r = await self.api.post(API_BASE, headers=self._api_headers(), json={"action": "report_stats", "dayStat": stat})
            if r.status_code == 200 and r.json().get("ok") is True:
                log.info("Reported live daily stats for day %d: %s", day, stat)
                return True
            log.warning("report_stats HTTP %s: %s", r.status_code, r.text[:160])
            return False
        except Exception as e:
            log.warning("collect_and_report_daily_stats day %d error: %s", day, e)
            return False

    async def _bind_tx_state(self, day: int) -> Tuple[str, Optional[int]]:
        """
        核验当日 bind_tx 三态，彻底消除旧块误标 clean：
          - ("dropped", None): 无 bind_tx，或中继 latest Nonce > bind_nonce 且确认无回执（永不可能再上链）
          - ("mined", block_num): bind_tx 已在 block_num 确认上链（调用方必须按 >= block_num 重读 code/nonce！）
          - ("pending", None): 仍在途或 RPC 报错不确定，禁止标 clean
        """
        run = self.store.get_run(day)
        if not run or not run.get("bind_tx"):
            return "dropped", None
        bind_tx = str(run["bind_tx"])
        bind_nonce = int(run.get("bind_nonce", -1))
        rec, any_ok = await self.rpc.get_receipt_checked(bind_tx)
        if rec is not None and rec.get("blockNumber"):
            return "mined", int(rec["blockNumber"], 16)
        if not any_ok:
            return "pending", None
        if self.acct is not None and bind_nonce >= 0:
            try:
                lat_hex = await self.rpc.call_one("eth_getTransactionCount", [self.acct.address, "latest"], prefer_local=False)
                if int(lat_hex, 16) > bind_nonce:
                    rec2, ok2 = await self.rpc.get_receipt_checked(bind_tx)
                    if rec2 is not None and rec2.get("blockNumber"):
                        return "mined", int(rec2["blockNumber"], 16)
                    if ok2 and rec2 is None:
                        return "dropped", None
            except Exception:
                return "pending", None
        return "pending", None

    async def process_revoke_queue(self):
        """只处理已释放且到期的 pending/submitted/retry 解绑任务：防 bind_tx 未决或旧块误标 clean、按回执固定块高核验 code+nonce、同 nonce 原文重播、超限转告警。"""
        if DRY_RUN:
            return
        rows = self.store.runnable_revokes()
        if not rows or not self.acct:
            return

        # 尝试读一次中继 latest Nonce（用于在途解绑同 nonce 原文重播判断）
        relayer_latest_nonce: Optional[int] = None
        try:
            relayer_latest_nonce = int(
                await self.rpc.call_one("eth_getTransactionCount", [self.acct.address, "latest"], prefer_local=False),
                16,
            )
        except Exception:
            pass

        still_need: List[Dict[str, Any]] = []
        rebroadcasted_raw: set = set()
        for r in rows:
            u = r["user"]
            rn = int(r["revoke_nonce"])
            if int(r["attempts"]) >= MAX_REVOKE_ATTEMPTS:
                self.store.update_revoke(u, rn, "needs_manual_revoke", last_err=f"exceeded max attempts ({MAX_REVOKE_ATTEMPTS})")
                log.error("ALERT: EOA %s (revoke_nonce=%d) exceeded %d revoke attempts; marked needs_manual_revoke!", u, rn, MAX_REVOKE_ATTEMPTS)
                continue
            if r["status"] == "submitted" and r["last_tx"]:
                rec, any_ok = await self.rpc.get_receipt_checked(r["last_tx"])
                if rec is not None:
                    rec_blk = rec["blockNumber"]
                    log.info("In-flight revoke tx %s confirmed at %s (status=%s), verifying at pinned block...", r["last_tx"], rec_blk, rec.get("status"))
                    try:
                        pc, pn = await self.rpc.read_batch([
                            ("eth_getCode", [u, rec_blk]),
                            ("eth_getTransactionCount", [u, rec_blk]),
                        ], prefer_local=False)
                        if isinstance(pc, str) and pc.lower() == "0x" and isinstance(pn, str) and int(pn, 16) >= rn:
                            self.store.update_revoke(u, rn, "clean", last_tx=r["last_tx"], last_err="")
                            log.info("EOA %s verified CLEAN at revoke block %s (nonce=%d >= %d)", u, rec_blk, int(pn, 16), rn)
                            continue
                    except Exception as e:
                        log.warning("Pinned-block revoke verify err for %s: %s", u, e)
                        continue
                else:
                    if not any_ok or int(time.time()) - int(r["updated_at"]) < 20:
                        continue
                    # 原交易未确认且其 nonce 尚未被中继消耗：直接重播同一笔已签原文，绝不新分配 nonce 叠加付费！
                    last_n = int(r.get("last_nonce") if r.get("last_nonce") is not None else -1)
                    last_raw = str(r.get("last_raw_tx") or "")
                    if last_raw and last_n >= 0 and (relayer_latest_nonce is None or relayer_latest_nonce <= last_n):
                        if last_raw not in rebroadcasted_raw:
                            rebroadcasted_raw.add(last_raw)
                            await self.rpc.fanout_raw_tx(last_raw)
                            log.info("Rebroadcasted in-flight revoke tx %s (same nonce=%d)", r["last_tx"], last_n)
                        self.store.update_revoke(u, rn, "submitted", last_tx=r["last_tx"], last_err="rebroadcasted same nonce", inc_attempts=True, backoff_sec=20)
                        continue
            still_need.append(r)

        if not still_need:
            return

        try:
            calls: List[Tuple[str, list]] = []
            for r in still_need:
                calls.append(("eth_getCode", [r["user"], "latest"]))
                calls.append(("eth_getTransactionCount", [r["user"], "latest"]))
            res = await self.rpc.read_batch(calls, prefer_local=False)
        except Exception as e:
            log.warning("Revoke queue RPC read failed (keeping pending): %s", e)
            return

        bind_state_cache: Dict[int, Tuple[str, Optional[int]]] = {}
        to_broadcast: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
        for idx, r in enumerate(still_need):
            u = r["user"]
            rn = int(r["revoke_nonce"])
            r_day = int(r["day"])
            attempts = int(r["attempts"])
            exp_del_code = "0xef0100" + str(r.get("delegate") or "").lower().replace("0x", "")
            code_val = res[2 * idx]
            nonce_val = res[2 * idx + 1]
            if not isinstance(code_val, str) or not isinstance(nonce_val, str):
                continue
            code = code_val.lower()
            cur_n = int(nonce_val, 16)
            try:
                auth = json.loads(r["auth_revoke_json"])
                _encode_auth_rlp_fields(auth)
            except Exception as e:
                self.store.update_revoke(u, rn, "needs_manual_revoke", last_err=f"invalid stored authRevoke: {e}")
                log.error("ALERT: EOA %s stored authRevoke invalid (%s); marked needs_manual_revoke", u, e)
                continue

            if code == "0x":
                if cur_n >= rn:
                    # 仍核验是否晚于 bind 块，防极慢节点返回旧块 0x
                    if r_day not in bind_state_cache:
                        bind_state_cache[r_day] = await self._bind_tx_state(r_day)
                    bstate, bind_blk = bind_state_cache[r_day]
                    if bstate == "mined" and bind_blk is not None:
                        try:
                            rc_v, rn_v = await self.rpc.read_batch([
                                ("eth_getCode", [u, hex(bind_blk)]),
                                ("eth_getTransactionCount", [u, hex(bind_blk)]),
                            ], prefer_local=False)
                            if str(rc_v).lower() == "0x":
                                self.store.update_revoke(u, rn, "clean", last_err="")
                                log.info("EOA %s (revoke_nonce=%d) verified CLEAN at >= bind_blk #%d", u, rn, bind_blk)
                                continue
                            # bind_blk 上确实有委托，仅当最新块确实严格大于 bind_blk 且 nonce > rn 时才接受
                            if cur_n > rn:
                                self.store.update_revoke(u, rn, "clean", last_err="")
                                log.info("EOA %s (revoke_nonce=%d) verified CLEAN (nonce=%d > %d)", u, rn, cur_n, rn)
                                continue
                            code = str(rc_v).lower()
                            cur_n = int(str(rn_v), 16)
                        except Exception as e:
                            backoff = min(60, 5 * (2 ** min(attempts, 4)))
                            self.store.update_revoke(u, rn, "retry", last_err=f"bind_blk recheck err: {e}", inc_attempts=True, backoff_sec=backoff)
                            continue
                    elif bstate == "pending" and cur_n == rn:
                        backoff = min(60, 5 * (2 ** min(attempts, 4)))
                        self.store.update_revoke(u, rn, "retry", last_err="bind_tx still pending at cur_n==rn", inc_attempts=True, backoff_sec=backoff)
                        continue
                    else:
                        self.store.update_revoke(u, rn, "clean", last_err="")
                        log.info("EOA %s (revoke_nonce=%d) verified CLEAN (0x)", u, rn)
                        continue
                else:
                    if r_day not in bind_state_cache:
                        bind_state_cache[r_day] = await self._bind_tx_state(r_day)
                    bstate, bind_blk = bind_state_cache[r_day]
                    if bstate == "dropped":
                        self.store.update_revoke(u, rn, "clean", last_err="")
                        log.info("EOA %s bind_tx dropped & code=0x -> CLEAN", u)
                        continue
                    if bstate == "pending" or bind_blk is None:
                        backoff = min(60, 5 * (2 ** min(attempts, 4)))
                        self.store.update_revoke(u, rn, "retry", last_err=f"bind_tx pending (nonce {cur_n} < {rn})", inc_attempts=True, backoff_sec=backoff)
                        continue
                    try:
                        blk_tag = hex(bind_blk)
                        re_code_v, re_nonce_v = await self.rpc.read_batch([
                            ("eth_getCode", [u, blk_tag]),
                            ("eth_getTransactionCount", [u, blk_tag]),
                        ], prefer_local=False)
                        code = str(re_code_v).lower()
                        cur_n = int(str(re_nonce_v), 16)
                    except Exception as e:
                        backoff = min(60, 5 * (2 ** min(attempts, 4)))
                        self.store.update_revoke(u, rn, "retry", last_err=f"re-read at bind_blk {bind_blk} err: {e}", inc_attempts=True, backoff_sec=backoff)
                        continue
                    if code == "0x":
                        self.store.update_revoke(u, rn, "clean", last_err="")
                        log.info("EOA %s verified CLEAN at bind_blk #%d (0x)", u, bind_blk)
                        continue

            if cur_n == rn:
                if exp_del_code != "0xef0100" and code != exp_del_code:
                    self.store.update_revoke(u, rn, "needs_manual_revoke", last_err=f"unexpected delegation code {code[:20]} != {exp_del_code[:20]}")
                    log.error("ALERT: EOA %s has unexpected delegation code %s (expected %s); marked needs_manual_revoke", u, code[:24], exp_del_code[:24])
                    continue
                to_broadcast.append((r, auth))
            elif cur_n > rn:
                self.store.update_revoke(u, rn, "needs_manual_revoke", last_err=f"nonce moved {cur_n} > {rn}")
                log.error("ALERT: EOA %s nonce=%d > revoke_nonce=%d; marked needs_manual_revoke!", u, cur_n, rn)
            else:
                backoff = min(60, 5 * (2 ** min(attempts, 4)))
                self.store.update_revoke(u, rn, "retry", last_err=f"waiting bind nonce {cur_n} < {rn}", inc_attempts=True, backoff_sec=backoff)

        if not to_broadcast:
            return

        gp = await self._dynamic_maint_gas_price()
        for i in range(0, len(to_broadcast), 25):
            chunk = to_broadcast[i:i + 25]
            auths = [a for _, a in chunk]
            try:
                r_nonce = await self._next_relayer_nonce(purpose="revoke")
                raw_hex, tx_hash = sign_eip7702_type4_tx(
                    self.acct,
                    nonce=r_nonce,
                    max_priority_fee=gp,
                    max_fee=gp,
                    gas_limit=80_000 + 35_000 * len(auths),
                    to_addr=self.acct.address,
                    data=b"",
                    auth_list=auths,
                )
                self.store.record_relayer_tx(self.acct.address, r_nonce, "revoke", tx_hash, raw_hex, status="broadcast")
                # 广播前先持久化 submitted、tx_hash、last_nonce 与 last_raw_tx（支持同 nonce 零加费重播）
                for r_row, _ in chunk:
                    self.store.update_revoke(
                        r_row["user"], int(r_row["revoke_nonce"]), "submitted",
                        last_tx=tx_hash, last_nonce=r_nonce, last_raw_tx=raw_hex, inc_attempts=True,
                    )
                sent_hash, errs = await self.rpc.fanout_raw_tx(raw_hex)
                if not sent_hash:
                    # 保持 submitted 与原 last_nonce/last_raw_tx，下次退避后同 nonce 原文重播（杜绝跳过 nonce 制造空洞！）
                    for r_row, _ in chunk:
                        backoff = min(60, 5 * (2 ** min(int(r_row["attempts"]) + 1, 4)))
                        self.store.update_revoke(r_row["user"], int(r_row["revoke_nonce"]), "submitted", last_err="; ".join(errs)[:200], backoff_sec=backoff)
                    continue
                rec = await self._wait_receipt(sent_hash, timeout_sec=12.0)
                if rec is not None and rec.get("blockNumber"):
                    rec_blk = rec["blockNumber"]
                    # 在回执固定块高同时复读 eth_getCode 与 eth_getTransactionCount，绝不因落后节点误标 clean！
                    verify_calls: List[Tuple[str, list]] = []
                    for r_row, _ in chunk:
                        verify_calls.append(("eth_getCode", [r_row["user"], rec_blk]))
                        verify_calls.append(("eth_getTransactionCount", [r_row["user"], rec_blk]))
                    post_res = await self.rpc.read_batch(verify_calls, prefer_local=False)
                    for k_idx, (r_row, _) in enumerate(chunk):
                        pc = post_res[2 * k_idx]
                        pn = post_res[2 * k_idx + 1]
                        rn_k = int(r_row["revoke_nonce"])
                        if isinstance(pc, str) and pc.lower() == "0x" and isinstance(pn, str) and int(pn, 16) >= rn_k:
                            self.store.update_revoke(r_row["user"], rn_k, "clean", last_tx=sent_hash, last_err="")
                        else:
                            backoff = min(60, 5 * (2 ** min(int(r_row["attempts"]) + 1, 4)))
                            self.store.update_revoke(r_row["user"], rn_k, "retry", last_tx=sent_hash, last_err=f"not clean at {rec_blk} (code={str(pc)[:14]})", backoff_sec=backoff)
                else:
                    log.info("Revoke tx %s pending confirmation; will reconcile next loop", sent_hash)
            except Exception as e:
                log.error("Revoke broadcast error: %s", e)

    async def reconcile_incomplete_runs(self):
        """崩溃恢复 / 待确认回执对账：先自愈中继 Nonce 空洞；每单独立异常隔离；过窗独立释放解绑；abort_settling 严禁传空回执进终结流程。"""
        if DRY_RUN or not self.acct:
            return
        await self.reconcile_relayer_nonce_gaps()
        # 清理历史崩溃遗留的孤立 queued_wait 记录
        for oday in self.store.orphan_queued_wait_days():
            log.warning("Releasing orphan queued_wait revokes for day %d", oday)
            self.store.release_day_revokes(oday)

        for run in self.store.active_incomplete_runs():
            day = int(run["day"])
            status = run["status"]
            open_ts = int(run["target_open_ts"])
            now = int(time.time())
            snap = json.loads(run["snapshot_json"] or "{}")
            try:
                if status == "claiming":
                    if open_ts > 0 and now > open_ts + 25:
                        log.warning("Day %d stuck in claiming past open window; closing empty.", day)
                        claim_skips = list(snap.get("skippedResults", []))
                        seen_sk = {str(x.get("user") or "").lower() for x in claim_skips if isinstance(x, dict)}
                        for cu in snap.get("claimedUsers", []):
                            cu_l = str(cu or "").lower()
                            if cu_l and cu_l not in seen_sk:
                                seen_sk.add(cu_l)
                                claim_skips.append(_mk_skip(day, cu_l, 95, "认领阶段中断未发车（0 扣费）", False))
                        self.store.release_day_revokes(day)
                        self.store.commit_settlement_and_outbox(
                            day,
                            {"day": day, "submitted": 0, "won": 0, "gasPriceGwei": 0, "totalChargedWei": "0", "totalChargedDai": 0.0, "execTx": "", "note": "认领阶段中断未发车（0 扣费）"},
                            claim_skips,
                            target_open_ts=open_ts,
                        )
                    continue

                if status == "pending_receipt" and run["exec_tx"]:
                    # 过 122 秒 V2 结算锁窗后，先独立释放当日解绑队列（绝不因终结异常挟持用户 EOA）
                    if open_ts > 0 and now > open_ts + 122:
                        self.store.release_day_revokes(day)
                    rec, any_ok = await self.rpc.get_receipt_checked(run["exec_tx"])
                    if rec is not None:
                        await self._finalize_with_receipt(day, open_ts, run["exec_tx"], int(run["batch_gp_wei"]), snap, rec)
                        continue
                    if now <= open_ts + 45 or not any_ok:
                        continue
                    lat_n = int(await self.rpc.call_one("eth_getTransactionCount", [self.acct.address, "latest"], prefer_local=False), 16)
                    rec2, ok2 = await self.rpc.get_receipt_checked(run["exec_tx"])
                    if rec2 is not None:
                        await self._finalize_with_receipt(day, open_ts, run["exec_tx"], int(run["batch_gp_wei"]), snap, rec2)
                        continue
                    if ok2 and lat_n <= int(run["exec_nonce"]) and now > open_ts + 60:
                        quorum_missing, ok_cnt = await self.rpc.get_tx_missing_quorum(run["exec_tx"], open_ts + 45)
                        if quorum_missing:
                            dropped_n = int(run["exec_nonce"])
                            # 必须先确认 dropped_n 已被占位交易消耗关闭（latest > dropped_n），才允许标记 done，严防永久空洞！
                            closed = await self._ensure_nonce_closed(dropped_n, allow_reclaim=False)
                            if not closed:
                                log.warning("Day %d exec_tx %s missing on %d nodes but cancel-noop at nonce=%d not yet confirmed; retrying next loop", day, run["exec_tx"], ok_cnt, dropped_n)
                                continue
                            log.warning("Day %d exec_tx %s confirmed DROPPED on %d fresh nodes & nonce=%d closed", day, run["exec_tx"], ok_cnt, dropped_n)
                            await self._finalize_with_receipt(day, open_ts, run["exec_tx"], int(run["batch_gp_wei"]), snap, None)
                        else:
                            log.info("Day %d exec_tx %s not confirmed missing by 2 fresh nodes (ok=%d); keeping pending_receipt", day, run["exec_tx"], ok_cnt)
                    elif lat_n > int(run["exec_nonce"]):
                        if now > open_ts + 120:
                            quorum_missing, ok_cnt = await self.rpc.get_tx_missing_quorum(run["exec_tx"], open_ts + 60)
                            if quorum_missing:
                                log.error("ALERT: Day %d exec_nonce %d consumed by another tx and %s missing on %d fresh nodes; marking needs_reconcile!", day, int(run["exec_nonce"]), run["exec_tx"], ok_cnt)
                                self.store.release_day_revokes(day)
                                self.store.commit_settlement_and_outbox(
                                    day,
                                    {"day": day, "submitted": len(snap.get("validUsers", [])), "won": 0, "gasPriceGwei": int(run["batch_gp_wei"]) // 10**9, "totalChargedWei": "0", "totalChargedDai": 0.0, "execTx": run["exec_tx"], "note": "Nonce 已被占用且原哈希缺失，转人工对账"},
                                    snap.get("skippedResults", []),
                                    target_open_ts=open_ts,
                                    terminal_status="needs_reconcile",
                                )
                                continue
                        log.warning("Day %d exec_nonce %d already consumed (latest=%d) but receipt temporarily invisible; keeping pending_receipt!", day, int(run["exec_nonce"]), lat_n)

                elif status in ("settling", "abort_settling"):
                    # V2 确定性结算重试：过 122 秒先独立释放解绑队列；已持久化发车确认元数据时不阻塞于重拉 exec_tx 回执
                    if open_ts > 0 and now > open_ts + 122:
                        self.store.release_day_revokes(day)
                    if not run.get("exec_tx") and not snap.get("execConfirmed"):
                        log.error("ALERT: Day %d %s missing exec_tx; marking needs_reconcile", day, status)
                        self.store.release_day_revokes(day)
                        self.store.save_run(day, "needs_reconcile", open_ts, snapshot=snap)
                        continue
                    exec_rec: Optional[Dict[str, Any]] = None
                    if snap.get("execConfirmed") and snap.get("execBlockHex"):
                        exec_rec = {
                            "status": "0x1",
                            "blockNumber": str(snap["execBlockHex"]),
                            "blockHash": str(snap.get("execBlockHash") or ""),
                            "logs": [],
                        }
                    else:
                        exec_rec, _ = await self.rpc.get_receipt_checked(str(run.get("exec_tx") or ""))
                        if exec_rec is None:
                            log.warning("Day %d %s exec_tx %s receipt temporarily unavailable; retrying next loop", day, status, run.get("exec_tx"))
                            continue
                    await self._finalize_with_receipt(day, open_ts, str(run.get("exec_tx") or ""), int(run["batch_gp_wei"]), snap, exec_rec)

                elif status in ("claimed", "binding", "bound", "staging", "staged", "executing"):
                    if run["exec_tx"] and not snap.get("fireReverted") and not snap.get("unfiredFinalizePending"):
                        rec, _ = await self.rpc.get_receipt_checked(run["exec_tx"])
                        if rec is not None:
                            await self._finalize_with_receipt(day, open_ts, run["exec_tx"], int(run["batch_gp_wei"]), snap, rec)
                        else:
                            self.store.save_run(day, "pending_receipt", open_ts, batch_gp_wei=int(run["batch_gp_wei"]), exec_nonce=int(run["exec_nonce"]), exec_tx=run["exec_tx"], snapshot=snap)
                            log.info("Recovered day %d (%s) with exec_tx %s -> pending_receipt", day, status, run["exec_tx"])
                    elif open_ts > 0 and (now > open_ts + 20 or (snap.get("unfiredFinalizePending") and now > open_ts + 16)):
                        # 超出未发车 15 秒窗口即独立释放解绑，绝不因归档等待拖延用户 EOA 归零
                        self.store.release_day_revokes(day)
                        b_nonce = int(run.get("bind_nonce", -1))
                        if b_nonce >= 0:
                            if not await self._ensure_nonce_closed(b_nonce, allow_reclaim=False):
                                log.warning("Day %d waiting to close bind_nonce=%d before finalizing crashed %s run", day, b_nonce, status)
                                continue
                        st_nonce = int(snap.get("stageNonce") if snap.get("stageNonce") is not None else -1)
                        if st_nonce >= 0:
                            if not await self._ensure_nonce_closed(st_nonce, allow_reclaim=False):
                                log.warning("Day %d waiting to close stage_nonce=%d before finalizing crashed %s run", day, st_nonce, status)
                                continue
                        ex_nonce = int(run.get("exec_nonce", -1))
                        if ex_nonce >= 0 and not snap.get("fireReverted"):
                            if not await self._ensure_nonce_closed(ex_nonce, allow_reclaim=(status == "staged")):
                                log.warning("Day %d waiting to close exec_nonce=%d before finalizing crashed %s run", day, ex_nonce, status)
                                continue
                        # 统一收敛到 _finalize_with_receipt 单点核验 finalizeExpired，严禁在此重复广播第二笔 Nonce
                        log.warning("Day %d crashed/unfired before fireStaged (status=%s); entering single-point finalization", day, status)
                        await self._finalize_with_receipt(day, open_ts, str(run.get("exec_tx") or "") if snap.get("fireReverted") else "", int(run["batch_gp_wei"]), snap, None)
            except Exception as e:
                log.error("Reconcile day %d (status=%s) isolated error: %s", day, status, e)

    async def _maybe_finalize_expired(
        self,
        day: int,
        pool_addr: str,
        snap: Dict[str, Any],
        open_ts: int,
        is_fired: bool,
        run_status: str = "settling",
        exec_tx: str = "",
        batch_gp_wei: int = 0,
    ) -> Tuple[str, str]:
        """单点持久化无许可 finalizeExpired(day) 状态机：
        返回 (state, tx_hash)：
          - 'settled_already': 链上 daySettled 已经为 True
          - 'fired_onchain': 未发车分支发现链上其实已 fired（必须切入结算对账，禁止 0 扣费关闭）
          - 'not_needed': 链上 stages(day).userCount == 0
          - 'not_expired': 链上最新块时间戳尚未越过合约到期线
          - 'confirmed': finalizeExpired 已核验 0x1 落链
          - 'pending' / 'failed': 仍在途或短暂失败，应保留重试并复用 snap['finalizeNonce']"""
        try:
            d_hex = hex(day)[2:].rjust(64, "0")
            blk_obj, raw_st, raw_rr, raw_ds = await self.rpc.read_batch([
                ("eth_getBlockByNumber", ["latest", False]),
                ("eth_call", [{"to": pool_addr, "data": "0x" + SEL_STAGES.hex() + d_hex}, "latest"]),
                ("eth_call", [{"to": pool_addr, "data": "0x" + SEL_RACE_RESULTS.hex() + d_hex}, "latest"]),
                ("eth_call", [{"to": pool_addr, "data": "0x" + SEL_DAY_SETTLED.hex() + d_hex}, "latest"]),
            ], prefer_local=False)
            rr_dec = abi_decode(
                ["uint64", "uint64", "uint64", "uint64", "uint128", "uint32", "uint32", "uint32", "uint8", "uint8", "uint8", "bool", "uint64", "bool"],
                bytes.fromhex(raw_rr[2:]),
            )
            rr_fired = bool(rr_dec[11])
            if not is_fired and rr_fired:
                log.warning("Day %d _maybe_finalize_expired(unfired) detected rr.fired=True on-chain (settled=%s); refusing zero-cost close!", day, int(raw_ds, 16) != 0)
                return "fired_onchain", ""
            settled = int(raw_ds, 16) != 0
            if settled:
                return "settled_already", str(snap.get("finalizeTx") or "")
            st_dec = abi_decode(["uint48", "uint48", "uint16", "uint8", "uint128", "uint128", "uint128"], bytes.fromhex(raw_st[2:]))
            st_open_ts = int(st_dec[0])
            st_fire_dl = int(st_dec[1])
            user_cnt = int(st_dec[3])
            if user_cnt == 0:
                return "not_needed", ""
            blk_ts = int((blk_obj or {}).get("timestamp") or "0x0", 16) if isinstance(blk_obj, dict) else 0
            req_after = (st_open_ts + 120) if rr_fired else st_fire_dl
            if blk_ts <= req_after:
                log.info("Day %d finalizeExpired not yet expired on-chain (blk_ts=%d <= req=%d)", day, blk_ts, req_after)
                return "not_expired", ""

            # 先查全部历史 finalize 候选回执（覆盖同 Nonce 替换竞态）
            fin_cands = list(snap.get("finalizeCandidates") or [])
            cur_fin_tx = str(snap.get("finalizeTx") or "")
            if cur_fin_tx and cur_fin_tx not in fin_cands:
                fin_cands.append(cur_fin_tx)
            for cand_h in fin_cands:
                f_rec_c, _ = await self.rpc.get_receipt_checked(cand_h)
                if f_rec_c is not None:
                    if f_rec_c.get("status") == "0x1":
                        snap["finalizeTx"] = str(f_rec_c.get("transactionHash") or cand_h)
                        return "confirmed", snap["finalizeTx"]
                    if cand_h == cur_fin_tx:
                        log.warning("Day %d prior finalizeTx %s reverted (0x0); clearing for retry", day, cand_h)
                        for k_rm in ("finalizeTx", "finalizeRaw", "finalizeNonce", "finalizeGpWei", "finalizeSentAt"):
                            snap.pop(k_rm, None)
                        cur_fin_tx = ""

            now_f = time.time()
            prev_fn = int(snap.get("finalizeNonce") if snap.get("finalizeNonce") is not None else -1)
            prev_fgp = int(snap.get("finalizeGpWei") or 0)
            prev_fsent = float(snap.get("finalizeSentAt") or 0.0)
            settle_cap_wei = SETTLE_MAX_GWEI * 10**9
            dyn_gp = min(settle_cap_wei, max(SETTLE_GAS_PRICE_WEI, await self._dynamic_maint_gas_price(fast=True)))

            use_nonce = -1
            use_gp = dyn_gp
            lat_n = int(await self.rpc.call_one("eth_getTransactionCount", [self.acct.address, "latest"], prefer_local=False), 16)
            if prev_fn >= 0 and snap.get("finalizeTx"):
                if lat_n <= prev_fn:
                    use_nonce = prev_fn
                    if now_f - prev_fsent >= 10.0:
                        use_gp = min(settle_cap_wei, max(dyn_gp, int(prev_fgp * 1.5) + 10**9))
                        log.info("Day %d bumping in-flight finalizeExpired nonce=%d: %d -> %d gwei", day, prev_fn, prev_fgp // 10**9, use_gp // 10**9)
                    else:
                        raw_prev_f = str(snap.get("finalizeRaw") or "")
                        if raw_prev_f:
                            await self.rpc.fanout_raw_tx(raw_prev_f)
                            f_rec_p = await self._wait_receipt(str(snap["finalizeTx"]), timeout_sec=8.0)
                            if f_rec_p is not None and f_rec_p.get("status") == "0x1":
                                return "confirmed", str(f_rec_p.get("transactionHash") or snap["finalizeTx"])
                            return "pending", str(snap["finalizeTx"])
                else:
                    for k_rm in ("finalizeTx", "finalizeRaw", "finalizeNonce", "finalizeGpWei", "finalizeSentAt"):
                        snap.pop(k_rm, None)

            # 若 settleStaged 仍在途未确认，优先复用其 Nonce 替换（避免新 Nonce 排在卡死 settle 之后阻塞解绑）
            if use_nonce < 0 and snap.get("settleNonce") is not None:
                sn_old = int(snap["settleNonce"])
                if sn_old >= 0 and lat_n <= sn_old:
                    use_nonce = sn_old
                    prev_sgp = int(snap.get("settleGpWei") or 0)
                    use_gp = min(settle_cap_wei, max(dyn_gp, int(prev_sgp * 1.2) + 10**9))
                    log.info("Day %d reusing unconfirmed settleNonce=%d for finalizeExpired at %d gwei", day, use_nonce, use_gp // 10**9)

            if use_nonce < 0:
                use_nonce = await self._next_relayer_nonce(fast=True, purpose="finalize_expired")

            fin_data = SEL_FINALIZE_EXPIRED + abi_encode(["uint256"], [day])
            signed_f = self.acct.sign_transaction({
                "chainId": CHAIN_ID,
                "nonce": use_nonce,
                "to": to_checksum_address(pool_addr),
                "value": 0,
                "gas": _calc_settle_gas_limit(user_cnt),
                "gasPrice": use_gp,
                "data": fin_data,
            })
            raw_f, f_hash = "0x" + signed_f.raw_transaction.hex(), "0x" + signed_f.hash.hex()
            if f_hash not in fin_cands:
                fin_cands.append(f_hash)
            snap["finalizeCandidates"] = fin_cands[-8:]
            snap["finalizeTx"], snap["finalizeRaw"], snap["finalizeNonce"] = f_hash, raw_f, use_nonce
            snap["finalizeGpWei"], snap["finalizeSentAt"] = use_gp, time.time()
            self.store.record_relayer_tx(self.acct.address, use_nonce, "finalize_expired", f_hash, raw_f, status="broadcast")
            self.store.save_run(day, run_status, open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
            await self.rpc.fanout_raw_tx(raw_f)
            f_rec = await self._wait_receipt(f_hash, timeout_sec=10.0)
            if f_rec is not None and f_rec.get("status") == "0x1":
                log.info("Day %d finalizeExpired CONFIRMED -> %s", day, f_hash)
                return "confirmed", str(f_rec.get("transactionHash") or f_hash)
            # 回执超时或回滚时复查一次 daySettled，可能已被同 nonce 旧单或第三方抢先完成
            raw_ds2 = await self.rpc.call_one("eth_call", [{"to": pool_addr, "data": "0x" + SEL_DAY_SETTLED.hex() + d_hex}, "latest"], prefer_local=False)
            if int(raw_ds2, 16) != 0:
                return "settled_already", f_hash
            log.warning("Day %d finalizeExpired %s status=%s; staying retryable", day, f_hash, f_rec.get("status") if f_rec else "pending")
            return ("failed" if f_rec is not None else "pending"), f_hash
        except Exception as e:
            log.warning("Day %d _maybe_finalize_expired err: %s", day, e)
            return "failed", str(snap.get("finalizeTx") or "")

    async def _read_synced_race_state(
        self,
        day: int,
        pool_for_settle: str,
        exec_blk_num: int,
    ) -> Tuple[int, bool, bool, bool]:
        """同一 RPC 批读 (eth_blockNumber, raceResults(day), daySettled(day))，返回 (node_blk, rr_fired, rr_aborted, already_settled)。"""
        d_hex = hex(day)[2:].rjust(64, "0")
        raw_blk, raw_rr, raw_ds = await self.rpc.read_batch([
            ("eth_blockNumber", []),
            ("eth_call", [{"to": pool_for_settle, "data": "0x" + SEL_RACE_RESULTS.hex() + d_hex}, "latest"]),
            ("eth_call", [{"to": pool_for_settle, "data": "0x" + SEL_DAY_SETTLED.hex() + d_hex}, "latest"]),
        ], prefer_local=False)
        node_blk = int(raw_blk, 16)
        rr_dec = abi_decode(
            ["uint64", "uint64", "uint64", "uint64", "uint128", "uint32", "uint32", "uint32", "uint8", "uint8", "uint8", "bool", "uint64", "bool"],
            bytes.fromhex(raw_rr[2:]),
        )
        return node_blk, bool(rr_dec[11]), bool(rr_dec[13]), (int(raw_ds, 16) != 0)

    async def _settle_staged_day(
        self,
        day: int,
        open_ts: int,
        exec_tx: str,
        batch_gp_wei: int,
        exec_blk_hex: str,
        pool_for_settle: str,
        day_topic: str,
        snap: Dict[str, Any],
        res_map: Dict[str, Dict[str, Any]],
    ) -> Tuple[bool, bool, str, str, str]:
        """V2 阶段 3 确定性结算（11:59:05 · 动态加价替换保证 openTs+120s 内必上链 · 全路径 fail-closed 账务完整性校验）：
        返回 (ready_to_finish, is_aborted, final_settle_tx, terminal_status, settle_note)。
        成功后原地填充 res_map 每一户的 won/aborted/skipped/chargedWei/settleTx/note。"""
        final_settle_tx = str(snap.get("settleTx") or "")
        terminal_status, settle_note = "done", ""
        exec_blk_num = int(exec_blk_hex, 16) if isinstance(exec_blk_hex, str) and exec_blk_hex.startswith("0x") else 0
        from_blk_hex = hex(max(0, exec_blk_num - 2)) if exec_blk_num > 0 else "0x0"

        node_blk, rr_fired, rr_aborted, already_settled = 0, False, False, False
        try:
            for rd_try in range(3):
                node_blk, rr_fired, rr_aborted, already_settled = await self._read_synced_race_state(day, pool_for_settle, exec_blk_num)
                if node_blk >= exec_blk_num and (rr_fired or already_settled):
                    break
                if rd_try < 2 and time.time() <= open_ts + 114:
                    await asyncio.sleep(1.0)
        except Exception as e:
            log.warning("Day %d raceResults/daySettled read failed (staying settling): %s", day, e)
            self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
            return False, False, final_settle_tx, terminal_status, settle_note

        # 关键防线（R1-3 / R2-1 / B-2-2）：严禁在读节点滞后于发车区块或 120s 结算窗内仅凭瞬态 fired=False 放弃结算！
        if node_blk < exec_blk_num:
            log.warning("Day %d RPC behind exec block (node=%d < exec=%d); staying settling!", day, node_blk, exec_blk_num)
            self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
            return False, False, final_settle_tx, terminal_status, settle_note

        if not rr_fired and not already_settled:
            now_nf = time.time()
            if now_nf <= open_ts + 122 or snap.get("execHasFireEvent"):
                if now_nf <= open_ts + 122:
                    log.warning("Day %d fireStaged 0x1 but raceResults.fired=False at blk %d; staying settling to retry!", day, node_blk)
                    self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                    return False, False, final_settle_tx, terminal_status, settle_note
            # 超 122 秒仍确认为未发车（node_blk >= exec_blk_num）：安全核验 finalizeExpired 后才允许标记 needs_reconcile
            fin_st, fin_tx = await self._maybe_finalize_expired(day, pool_for_settle, snap, open_ts, is_fired=False, run_status="settling", exec_tx=exec_tx, batch_gp_wei=batch_gp_wei)
            if fin_st == "fired_onchain" or fin_st == "settled_already":
                self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                return False, False, final_settle_tx, terminal_status, settle_note
            if fin_st in ("confirmed", "not_needed"):
                if fin_tx:
                    final_settle_tx = fin_tx
                    snap["settleTx"] = fin_tx
                return True, False, final_settle_tx, "needs_reconcile", "超窗仍未见已发车标记，已完成归档并转人工对账"
            if now_nf <= open_ts + 600:
                self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                return False, False, final_settle_tx, terminal_status, settle_note
            return True, False, final_settle_tx, "needs_reconcile", "超 10 分钟仍未见已发车标记且归档未确认，请立即人工对账"

        # 核查全部已广播的 settleStaged 候选哈希（覆盖 1.5x 同 Nonce 替换时旧交易先上链的情况；仅采纳含本交易日 BatchSettled/Expired 事件的 0x1 回执）
        settle_rec = None
        settle_cands = list(snap.get("settleCandidates") or [])
        if final_settle_tx and final_settle_tx not in settle_cands:
            settle_cands.append(final_settle_tx)
        for cand_h in settle_cands:
            s_rec, _ = await self.rpc.get_receipt_checked(cand_h)
            if s_rec is not None:
                if s_rec.get("status") == "0x1":
                    has_day_ev = any(
                        str(lg.get("address") or "").lower() == pool_for_settle
                        and len(lg.get("topics") or []) >= 2
                        and str(lg["topics"][1]).lower() == day_topic
                        and str(lg["topics"][0]).lower() in (TOPIC_BATCH_SETTLED, TOPIC_BATCH_SETTLEMENT_EXPIRED, TOPIC_BATCH_UNFIRED_EXPIRED)
                        for lg in (s_rec.get("logs") or [])
                    )
                    if has_day_ev:
                        settle_rec = s_rec
                        final_settle_tx = str(s_rec.get("transactionHash") or cand_h)
                        snap["settleTx"] = final_settle_tx
                        break
                elif cand_h == final_settle_tx:
                    log.warning("Day %d prior settleTx %s reverted (0x0); clearing in-flight settle fields for retry", day, cand_h)
                    for k_rm in ("settleTx", "settleRaw", "settleNonce", "settleGpWei", "settleSentAt"):
                        snap.pop(k_rm, None)
                    final_settle_tx = ""

        settle_cap_wei = SETTLE_MAX_GWEI * 10**9
        if not already_settled and settle_rec is None:
            now_f = time.time()
            if now_f <= open_ts + 114:
                try:
                    prev_sn = int(snap.get("settleNonce") if snap.get("settleNonce") is not None else -1)
                    prev_gp = int(snap.get("settleGpWei") or 0)
                    prev_sent = float(snap.get("settleSentAt") or 0.0)
                    settle_data = SEL_SETTLE_STAGED + abi_encode(["uint256"], [day])
                    s_gas = _calc_settle_gas_limit(len(res_map))
                    dyn_gp = min(settle_cap_wei, max(SETTLE_GAS_PRICE_WEI, await self._dynamic_maint_gas_price(fast=True)))

                    use_nonce = -1
                    use_gp = dyn_gp
                    if prev_sn >= 0 and snap.get("settleTx"):
                        lat_n = int(await self.rpc.call_one("eth_getTransactionCount", [self.acct.address, "latest"], prefer_local=False), 16)
                        if lat_n <= prev_sn:
                            # 等待 >10s 仍未打包则同 Nonce 1.5x 阶梯加价替换（硬封顶 SETTLE_MAX_GWEI，与垫资预留 100% 一致）
                            use_nonce = prev_sn
                            if now_f - prev_sent >= 10.0:
                                use_gp = min(settle_cap_wei, max(dyn_gp, int(prev_gp * 1.5) + 10**9))
                                log.info("Day %d bumping in-flight settleStaged nonce=%d: %d -> %d gwei", day, prev_sn, prev_gp // 10**9, use_gp // 10**9)
                            else:
                                raw_prev = str(snap.get("settleRaw") or "")
                                if raw_prev:
                                    await self.rpc.fanout_raw_tx(raw_prev)
                                    settle_rec = await self._wait_receipt(str(snap["settleTx"]), timeout_sec=10.0)
                                    if settle_rec is None or settle_rec.get("status") != "0x1":
                                        self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                                        return False, rr_aborted, final_settle_tx, terminal_status, settle_note
                                    final_settle_tx = str(settle_rec.get("transactionHash") or snap["settleTx"])
                                    snap["settleTx"] = final_settle_tx
                        else:
                            for k_rm in ("settleTx", "settleRaw", "settleNonce", "settleGpWei", "settleSentAt"):
                                snap.pop(k_rm, None)

                    if settle_rec is None:
                        if use_nonce < 0:
                            use_nonce = await self._next_relayer_nonce(fast=True, purpose="settle")
                        signed_s = self.acct.sign_transaction({
                            "chainId": CHAIN_ID,
                            "nonce": use_nonce,
                            "to": to_checksum_address(pool_for_settle),
                            "value": 0,
                            "gas": s_gas,
                            "gasPrice": use_gp,
                            "data": settle_data,
                        })
                        raw_s, s_hash = "0x" + signed_s.raw_transaction.hex(), "0x" + signed_s.hash.hex()
                        if s_hash not in settle_cands:
                            settle_cands.append(s_hash)
                        snap["settleCandidates"] = settle_cands[-10:]
                        self.store.record_relayer_tx(self.acct.address, use_nonce, "settle", s_hash, raw_s, status="broadcast")
                        snap["settleTx"], snap["settleRaw"], snap["settleNonce"] = s_hash, raw_s, use_nonce
                        snap["settleGpWei"], snap["settleSentAt"] = use_gp, time.time()
                        final_settle_tx = s_hash
                        self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                        log.info("Day %d launching settleStaged (%d users, %d gwei, nonce=%d) -> %s", day, len(res_map), use_gp // 10**9, use_nonce, s_hash)
                        await self.rpc.fanout_raw_tx(raw_s)
                        settle_rec = await self._wait_receipt(s_hash, timeout_sec=14.0)
                        if settle_rec is None or settle_rec.get("status") != "0x1":
                            log.warning("Day %d settleStaged %s pending/reverted; staying in settling!", day, s_hash)
                            return False, rr_aborted, final_settle_tx, terminal_status, settle_note
                        final_settle_tx = str(settle_rec.get("transactionHash") or s_hash)
                        snap["settleTx"] = final_settle_tx
                except Exception as e:
                    log.error("Day %d settleStaged err: %s", day, e)
                    self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                    return False, rr_aborted, final_settle_tx, terminal_status, settle_note
            elif now_f <= open_ts + 122:
                self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                return False, rr_aborted, final_settle_tx, terminal_status, settle_note
            else:
                # 关键防线（B-1-1）：超 122 秒前先复查全部候选回执与同步后的 daySettled，严禁对实际已结算的场次误报 0 扣费！
                for cand_h in settle_cands:
                    s_rec2, _ = await self.rpc.get_receipt_checked(cand_h)
                    if s_rec2 is not None and s_rec2.get("status") == "0x1":
                        settle_rec = s_rec2
                        final_settle_tx = str(s_rec2.get("transactionHash") or cand_h)
                        snap["settleTx"] = final_settle_tx
                        break
                if settle_rec is None:
                    try:
                        nb2, _, rr_ab2, ds2 = await self._read_synced_race_state(day, pool_for_settle, exec_blk_num)
                        if nb2 < exec_blk_num:
                            self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                            return False, rr_aborted, final_settle_tx, terminal_status, settle_note
                        rr_aborted = rr_ab2
                        already_settled = ds2
                    except Exception as e:
                        log.warning("Day %d timeout recheck read err: %s; staying settling", day, e)
                        self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                        return False, rr_aborted, final_settle_tx, terminal_status, settle_note
                if not already_settled and settle_rec is None:
                    fin_st, fin_tx = await self._maybe_finalize_expired(
                        day, pool_for_settle, snap, open_ts, is_fired=True, run_status="settling", exec_tx=exec_tx, batch_gp_wei=batch_gp_wei
                    )
                    if fin_st == "settled_already":
                        # 可能正好压线完成 settleStaged 或已被第三方归档：留待下一轮通过链上日志区分 BatchSettled vs BatchSettlementExpired
                        self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                        return False, rr_aborted, final_settle_tx, terminal_status, settle_note
                    if fin_st in ("confirmed", "not_needed"):
                        if fin_tx:
                            final_settle_tx = fin_tx
                            snap["settleTx"] = fin_tx
                        terminal_status = "needs_reconcile"
                        settle_note = "超 120 秒结算窗口未完成 settleStaged，已链上核验零扣费终态归档并转人工对账"
                        log.error("ALERT: Day %d settleStaged expired (> open_ts+122); finalizeExpired confirmed (%s) & marking needs_reconcile!", day, fin_tx)
                        return True, rr_aborted, final_settle_tx, terminal_status, settle_note
                    if now_f <= open_ts + 600:
                        self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                        return False, rr_aborted, final_settle_tx, terminal_status, settle_note
                    return True, rr_aborted, final_settle_tx, "needs_reconcile", "超 10 分钟仍未确认归档，请立即人工核查链上账务"

        # 关键防线（R1-1 / R1-2 / B-2-3）：若通过 already_settled 恢复，必须查到终态事件并无条件以真实成交哈希覆盖候选哈希，再拉单笔原子回执！
        if settle_rec is None and already_settled:
            try:
                logs_settled = await self.rpc.get_logs_checked(pool_for_settle, from_blk_hex, [TOPIC_BATCH_SETTLED, day_topic])
                logs_expired = await self.rpc.get_logs_checked(pool_for_settle, from_blk_hex, [TOPIC_BATCH_SETTLEMENT_EXPIRED, day_topic])
                logs_unfired = await self.rpc.get_logs_checked(pool_for_settle, from_blk_hex, [TOPIC_BATCH_UNFIRED_EXPIRED, day_topic])
            except Exception as e:
                log.warning("Day %d settle eth_getLogs recovery failed (%s); staying settling!", day, e)
                self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                return False, rr_aborted, final_settle_tx, terminal_status, settle_note

            if logs_settled:
                win_hash = str(logs_settled[-1].get("transactionHash") or "")
                if not win_hash:
                    self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                    return False, rr_aborted, final_settle_tx, terminal_status, settle_note
                final_settle_tx = win_hash
                snap["settleTx"] = win_hash
                rec_win, _ = await self.rpc.get_receipt_checked(win_hash)
                if rec_win is None or rec_win.get("status") != "0x1":
                    if time.time() <= open_ts + 600:
                        log.warning("Day %d found BatchSettled tx %s but receipt unavailable; staying settling!", day, win_hash)
                        self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                        return False, rr_aborted, final_settle_tx, terminal_status, settle_note
                    return True, rr_aborted, final_settle_tx, "needs_reconcile", "已查到 BatchSettled 但回执 10 分钟不可读，禁止按 0 扣费落账，已转人工对账"
                settle_rec = rec_win
            elif logs_expired or logs_unfired:
                ev_exp = (logs_expired or logs_unfired)[-1]
                exp_hash = str(ev_exp.get("transactionHash") or "")
                if exp_hash:
                    final_settle_tx = exp_hash
                    snap["settleTx"] = exp_hash
                log.error("ALERT: Day %d on-chain settled via Expired archive tx %s; marking needs_reconcile!", day, final_settle_tx)
                return True, rr_aborted, final_settle_tx, "needs_reconcile", "链上已通过超窗零扣费归档事件落链（BatchSettlementExpired），请人工核对中继账务"
            else:
                if time.time() <= open_ts + 600:
                    log.warning("Day %d daySettled=True but no BatchSettled/Expired logs indexed yet; staying settling (fail-closed)!", day)
                    self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                    return False, rr_aborted, final_settle_tx, terminal_status, settle_note
                return True, rr_aborted, final_settle_tx, "needs_reconcile", "链上已标记结算但 10 分钟未查到终态事件，禁止按 0 扣费落账，已转人工对账"

        if settle_rec is None or settle_rec.get("status") != "0x1":
            self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
            return False, rr_aborted, final_settle_tx, terminal_status, settle_note

        # 从单笔原子成交回执解析 BatchSettled 汇总 + 全部逐户事件，并做人数与总金额严格对账
        final_settle_tx = str(settle_rec.get("transactionHash") or final_settle_tx)
        snap["settleTx"] = final_settle_tx
        logs_to_parse = list(settle_rec.get("logs") or [])
        found_summary = False
        ev_wins, ev_breaches, ev_rel_cred, ev_fee_cred = 0, 0, 0, 0
        seen_users = set()
        parsed_wins, parsed_charged_sum = 0, 0

        for lg in logs_to_parse:
            if str(lg.get("address") or "").lower() != pool_for_settle:
                continue
            tps = lg.get("topics") or []
            if len(tps) < 2 or str(tps[1]).lower() != day_topic:
                continue
            t0 = str(tps[0]).lower()
            if t0 == TOPIC_BATCH_SETTLED:
                ev_wins, ev_breaches, ev_rel_cred, ev_fee_cred = abi_decode(
                    ["uint256", "uint256", "uint256", "uint256"], bytes.fromhex(lg["data"][2:])
                )
                found_summary = True
                continue
            if t0 in (TOPIC_BATCH_SETTLEMENT_EXPIRED, TOPIC_BATCH_UNFIRED_EXPIRED):
                return True, rr_aborted, final_settle_tx, "needs_reconcile", "链上成交回执为超窗零扣费归档事件，已转人工对账"
            if len(tps) < 3:
                continue
            u_s = ("0x" + tps[2][-40:]).lower()
            if u_s not in res_map:
                continue
            seen_users.add(u_s)
            item = res_map[u_s]
            item["settleTx"] = final_settle_tx
            if t0 == TOPIC_ORDER_EXECUTED:
                suc, chg, _ = abi_decode(["bool", "uint256", "uint256"], bytes.fromhex(lg["data"][2:]))
                item["won"], item["chargedWei"], item["chargedDai"] = bool(suc), str(chg), round(chg / 1e18, 4)
                if suc:
                    parsed_wins += 1
                    item["note"] = "成功抢中 +1,000 DAI 算力（V2 超低气耗 · 含 10% 服务费）"
                else:
                    item["note"] = f"本户临阵违约失败，实扣废气 {int(chg)/1e18:.2f} DAI 报销中继（0% 服务费）" if int(chg) > 0 else "链上执行未中标（0 扣费）"
                parsed_charged_sum += int(chg)
            elif t0 == TOPIC_ABORT_SHARE:
                (chg_s,) = abi_decode(["uint256"], bytes.fromhex(lg["data"][2:]))
                item["aborted"] = True
                item["chargedWei"], item["chargedDai"] = str(chg_s), round(chg_s / 1e18, 4)
                item["note"] = f"当日 400 名额已被首块抢光，V2 满额早退均摊 {chg_s/1e18:.2f} DAI（0% 服务费）"
                parsed_charged_sum += int(chg_s)
            elif t0 == TOPIC_ORDER_SKIPPED:
                (rc,) = abi_decode(["uint8"], bytes.fromhex(lg["data"][2:]))
                if not item["won"] and not item["aborted"] and int(item.get("chargedWei") or "0") == 0:
                    item["skipped"], item["reasonCode"] = True, int(rc)
                    item["note"] = f"{SKIP_REASON_MAP.get(int(rc), f'代码 {rc}')}（0 扣费）"

        expected_total_wei = int(ev_rel_cred) + int(ev_fee_cred)
        integrity_ok = (
            found_summary
            and seen_users == set(res_map.keys())
            and parsed_wins == int(ev_wins)
            and parsed_charged_sum == expected_total_wei
        )
        if not integrity_ok:
            log.error(
                "ALERT: Day %d settle integrity mismatch! summary=%s users=%d/%d wins=%d/%d sumWei=%d/%d tx=%s",
                day, found_summary, len(seen_users), len(res_map), parsed_wins, ev_wins, parsed_charged_sum, expected_total_wei, final_settle_tx,
            )
            if time.time() <= open_ts + 600:
                self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                return False, rr_aborted, final_settle_tx, terminal_status, settle_note
            return True, rr_aborted, final_settle_tx, "needs_reconcile", "结算回执汇总与逐户明细核对不一致，已转人工对账"

        return True, rr_aborted, final_settle_tx, terminal_status, settle_note

    async def _finalize_with_receipt(self, day: int, open_ts: int, exec_tx: str, batch_gp_wei: int, snap: Dict[str, Any], rec: Optional[Dict[str, Any]]):
        """V2 终结流程：fireStaged 上链后立刻以动态加价执行无许可 settleStaged(day)，账务核验闭环后全员 7702 解绑归零并上报 Outbox。"""
        valid_users: List[str] = snap.get("validUsers", [])
        skipped_entries: List[Dict[str, Any]] = snap.get("skippedResults", [])
        pool_for_settle = (snap.get("poolAddr") or POOL_ADDR or "").lower()
        day_topic = "0x" + hex(day)[2:].rjust(64, "0")
        res_map: Dict[str, Dict[str, Any]] = {
            u: {"day": day, "user": u, "won": False, "aborted": False, "skipped": False, "chargedWei": "0", "chargedDai": 0.0, "reasonCode": 0, "execTx": exec_tx, "settleTx": "", "revokedClean": False, "note": "发车交易未在 15 秒窗口内上链（0 扣费）" if rec is None else "本轮未成交（0 扣费）"}
            for u in valid_users
        }
        won_count, total_charged_wei = 0, 0
        early_aborted = False
        terminal_status, settle_note = "done", ""

        if rec is not None and rec.get("status") == "0x1":
            exec_blk_hex = str(rec.get("blockNumber") or snap.get("execBlockHex") or "0x0")
            snap["execConfirmed"] = True
            snap["execBlockHex"] = exec_blk_hex
            if rec.get("blockHash"):
                snap["execBlockHash"] = str(rec["blockHash"])
            for lg in rec.get("logs") or []:
                if str(lg.get("address") or "").lower() != pool_for_settle:
                    continue
                tps = lg.get("topics") or []
                if len(tps) >= 2 and str(tps[1]).lower() == day_topic:
                    t0 = str(tps[0]).lower()
                    if t0 in (TOPIC_BATCH_FIRED, TOPIC_EARLY_ABORT):
                        snap["execHasFireEvent"] = True
                        if t0 == TOPIC_EARLY_ABORT:
                            snap["execAbortedHint"] = True
            if pool_for_settle and self.acct and not DRY_RUN:
                ready, early_aborted, _final_stx, terminal_status, settle_note = await self._settle_staged_day(
                    day, open_ts, exec_tx, batch_gp_wei, exec_blk_hex, pool_for_settle, day_topic, snap, res_map
                )
                if not ready:
                    return
            for item in res_map.values():
                if item["won"]:
                    won_count += 1
                total_charged_wei += int(item.get("chargedWei") or "0")
        else:
            if rec is not None:
                snap["fireReverted"] = True
            if snap.get("fireReverted"):
                for item in res_map.values():
                    item["note"] = "发车交易链上回滚（0 扣费）"
            if pool_for_settle and self.acct and not DRY_RUN and snap.get("stageTx"):
                wait_rem = (open_ts + 17.5) - time.time()
                if 0 < wait_rem <= 19.0:
                    await asyncio.sleep(wait_rem)
                if time.time() > open_ts + 16.0:
                    # 未发车超窗后先独立释放解绑队列，绝不让归档重试拖延用户解绑
                    self.store.release_day_revokes(day)
                fin_st, fin_tx = await self._maybe_finalize_expired(
                    day, pool_for_settle, snap, open_ts, is_fired=False, run_status="staged", exec_tx="", batch_gp_wei=batch_gp_wei
                )
                if fin_st == "fired_onchain":
                    # 罕见兜底：链上实际已发车则切入 settling 走真实结算，严禁按 0 扣费关闭！
                    snap["execConfirmed"] = True
                    snap["execBlockHex"] = snap.get("execBlockHex") or "0x0"
                    self.store.save_run(day, "settling", open_ts, batch_gp_wei=batch_gp_wei, exec_tx=exec_tx, snapshot=snap)
                    return
                if fin_st in ("not_expired", "pending", "failed"):
                    if time.time() <= open_ts + 300:
                        snap["unfiredFinalizePending"] = True
                        self.store.save_run(day, "staged", open_ts, batch_gp_wei=batch_gp_wei, exec_tx="", snapshot=snap)
                        log.warning("Day %d unfired finalizeExpired state=%s (%s); keeping staged for single-point retry", day, fin_st, fin_tx)
                        return
                    terminal_status = "needs_reconcile"
                    settle_note = "未发车超 5 分钟仍未确认 finalizeExpired 归档，已转人工核查"
                elif fin_tx:
                    snap["finalizeTx"] = fin_tx
                    for item in res_map.values():
                        item["settleTx"] = fin_tx

        # 关键时序：完成 V2 settleStaged（或回滚/超时确认）后，立即释放并执行全员 7702 解绑归零！
        self.store.release_day_revokes(day)
        await self.process_revoke_queue()

        if valid_users:
            try:
                post_codes = await self.rpc.read_batch([("eth_getCode", [u, "latest"]) for u in valid_users], prefer_local=False)
                for u, pc in zip(valid_users, post_codes):
                    res_map[u]["revokedClean"] = isinstance(pc, str) and pc.lower() == "0x"
            except Exception as e:
                log.warning("Post-revoke code check RPC err: %s", e)

        all_results = list(res_map.values()) + skipped_entries
        run_summary = {
            "day": day, "submitted": len(valid_users), "won": won_count, "gasPriceGwei": batch_gp_wei // 10**9,
            "totalChargedWei": str(total_charged_wei), "totalChargedDai": round(total_charged_wei / 1e18, 4), "execTx": exec_tx,
            "note": settle_note or (f"V2 满额早退均摊（总计 {total_charged_wei/1e18:.2f} DAI · 0% 服务费）" if early_aborted else ("V2 已确定性结算" if rec is not None else "未上链（0 扣费）")),
        }
        self.store.commit_settlement_and_outbox(day, run_summary, all_results, target_open_ts=open_ts, terminal_status=terminal_status)
        log.info("Day %d %s & queued for outbox: won=%d/%d charged=%.2f DAI", day, terminal_status, won_count, len(valid_users), total_charged_wei / 1e18)
        await self.flush_outbox()
        try:
            await self.auto_claim_relayer_credit(force=True)
        except Exception as e:
            log.warning("post-finalize auto_claim err: %s", e)
        try:
            await self.send_daemon_heartbeat(force=True)
        except Exception:
            pass

    async def _fetch_public_guard_context(self) -> Tuple[Optional[int], int]:
        """重试拉取公开战报中位气价与 API 利润红线（3 次短重试 + 24h 本地缓存兜底；彻底不可用时返回 None 触发 fail-closed，绝不误报对手超价）。"""
        api_min_profit_cents = MIN_PROFIT_CENTS
        for attempt in range(3):
            try:
                pub = await self.api.get(API_BASE, timeout=4.0)
                if pub.status_code == 200:
                    pj = pub.json()
                    m_raw = (pj.get("battle") or {}).get("latest", {}).get("medWinGwei")
                    m = int(float(m_raw or 0))
                    api_mp = _parse_dai_value_cents(pj.get("minProfitDai"), MIN_PROFIT_FLOOR_CENTS, MAX_PROFIT_CEIL_CENTS)
                    if api_mp is not None:
                        api_min_profit_cents = max(MIN_PROFIT_CENTS, api_mp)
                    if m > 0:
                        self.store.set_meta("last_med_win_gwei", str(m))
                        self.store.set_meta("last_med_win_ts", str(int(time.time())))
                        self.store.set_meta("last_api_min_profit_cents", str(api_min_profit_cents))
                        return m, api_min_profit_cents
            except Exception as e:
                log.warning("Public battle fetch attempt %d/3 failed: %s", attempt + 1, e)
            if attempt < 2:
                await asyncio.sleep(0.5)
        try:
            cached_m = int(self.store.get_meta("last_med_win_gwei", "0") or "0")
            cached_ts = int(self.store.get_meta("last_med_win_ts", "0") or "0")
            cached_mp = int(self.store.get_meta("last_api_min_profit_cents", str(MIN_PROFIT_CENTS)) or str(MIN_PROFIT_CENTS))
            if cached_m > 0 and cached_ts > 0 and (int(time.time()) - cached_ts) <= 86400:
                log.warning("Using cached med_win_gwei=%d (age=%ds) after API retries failed", cached_m, int(time.time()) - cached_ts)
                return cached_m, max(MIN_PROFIT_CENTS, min(MAX_PROFIT_CEIL_CENTS, cached_mp))
        except Exception:
            pass
        return None, api_min_profit_cents

    async def _read_pinned_market_snapshot(self, pool_addr: str, fast: bool = False) -> Tuple[int, int, int, int, int, str]:
        """在同一确定性区块高度原子读取 live_fee_bps、PowerLedger 倍率与 LGNS/DAI 深池双储备，严格校验 32 字节 ABI 与合理区间。"""
        if fast:
            blk_raw = (await self.rpc.read_batch_fast([("eth_blockNumber", [])], timeout_sec=1.5))[0]
        else:
            blk_raw = await self.rpc.call_one("eth_blockNumber", [], prefer_local=False)
        blk_num = _parse_qty_hex(blk_raw, "eth_blockNumber")
        if blk_num <= 0:
            raise ValueError("invalid blockNumber <= 0")
        blk_tag = hex(blk_num)
        p_dex = LGNS_DAI_POOL_ADDR[2:].lower().rjust(64, "0")
        m_calls: List[Tuple[str, list]] = [
            ("eth_call", [{"to": pool_addr, "data": "0x" + SEL_FEE_BPS.hex()}, blk_tag]),
            ("eth_call", [{"to": LEDGER_ADDR, "data": "0x" + SEL_DAI_RATE_BPS.hex()}, blk_tag]),
            ("eth_call", [{"to": LEDGER_ADDR, "data": "0x" + SEL_LGNS_POWER_RATE.hex()}, blk_tag]),
            ("eth_call", [{"to": DAI_ADDR, "data": "0x" + SEL_DAI_BAL.hex() + p_dex}, blk_tag]),
            ("eth_call", [{"to": LGNS_ADDR, "data": "0x" + SEL_DAI_BAL.hex() + p_dex}, blk_tag]),
        ]
        res = await (self.rpc.read_batch_fast(m_calls, timeout_sec=1.8) if fast else self.rpc.read_batch(m_calls, prefer_local=False))
        if len(res) != 5:
            raise ValueError(f"market batch len mismatch: {len(res)} != 5")
        fee_bps = _parse_u256_word(res[0], "feeBps")
        dai_rate_bps = _parse_u256_word(res[1], "daiRateBps")
        lgns_power_rate_wei = _parse_u256_word(res[2], "lgnsPowerRate")
        dex_dai_wei = _parse_u256_word(res[3], "dexDai")
        dex_lgns_9 = _parse_u256_word(res[4], "dexLgns")
        if fee_bps > HARD_MAX_FEE_BPS:
            raise ValueError(f"feeBps out of range: {fee_bps}")
        if dai_rate_bps < MIN_DAI_RATE_BPS or dai_rate_bps > MAX_DAI_RATE_BPS:
            raise ValueError(f"daiRateBps out of range: {dai_rate_bps}")
        if lgns_power_rate_wei < MIN_LGNS_POWER_RATE_WEI or lgns_power_rate_wei > MAX_LGNS_POWER_RATE_WEI:
            raise ValueError(f"lgnsPowerRate out of range: {lgns_power_rate_wei}")
        if dex_dai_wei < MIN_DEX_DAI_WEI or dex_lgns_9 < MIN_DEX_LGNS_9:
            raise ValueError(f"DEX pool depth below floor: dai={dex_dai_wei} lgns={dex_lgns_9}")
        return fee_bps, dai_rate_bps, lgns_power_rate_wei, dex_dai_wei, dex_lgns_9, blk_tag

    async def execute_round(self, probe: Dict[str, Any]):
        """单日发车完整流水线（严格一致日核验 -> 认领 -> 锁块行情与防毒化熔断 -> 绑前复核 -> 精准开闸发车 -> 对账解绑）。"""
        sched = probe["schedule"]
        day = int(sched["targetDay"])
        open_ts = int(sched["targetOpenTs"])
        if int(probe.get("day", -1)) != day:
            log.warning("Probe day mismatch (%s vs %s); aborting round to re-fetch", probe.get("day"), day)
            return

        # 强锁定：API 返回的合约地址必须与本机 env 固化地址严格一致（防旁路配置篡改）
        api_pool = str(probe.get("poolAddr") or "").lower()
        api_del = str(probe.get("delegateAddr") or "").lower()
        if not DRY_RUN and (api_pool != POOL_ADDR or api_del != DELEGATE_ADDR):
            log.error("SECURITY STOP: API pool/delegate (%s/%s) != local pinned env (%s/%s)!", api_pool, api_del, POOL_ADDR, DELEGATE_ADDR)
            return
        pool_addr = POOL_ADDR or api_pool
        del_addr = DELEGATE_ADDR or api_del
        if not pool_addr or not del_addr:
            log.info("Day %d pool not deployed yet; skipping.", day)
            return

        # 1) 实盘先持久化 claiming + 稳定 claimId 再调 POST claim_day 原子锁定发车快照；DRY_RUN 只用探针数据
        claim_id = f"c-{day}"
        if DRY_RUN:
            raw_tickets = probe.get("tickets")
            if not isinstance(raw_tickets, list):
                log.warning("Day %d probe missing tickets list; retrying later", day)
                return
        else:
            self.store.save_run(day, "claiming", open_ts, snapshot={"claimId": claim_id, "poolAddr": pool_addr})
            claimed = await self.claim_day_batch(day, claim_id)
            if int(claimed.get("day", -1)) != day or int((claimed.get("schedule") or {}).get("targetDay", -1)) != day:
                log.warning("claim_day schedule shifted; skipping round")
                return
            if not isinstance(claimed.get("tickets"), list):
                log.error("claim_day returned non-list tickets (%s); staying claiming for retry", type(claimed.get("tickets")))
                return
            sched = claimed["schedule"]
            open_ts = int(sched["targetOpenTs"])
            raw_tickets = claimed["tickets"]
            # 收到响应立即落盘原始票据用户名单，避免后续链上预检抛错或崩溃导致远端认领失联卡死在 claimed
            claimed_users = [str(x.get("user") or "").lower() for x in raw_tickets if isinstance(x, dict) and x.get("user")]
            self.store.save_run(day, "claiming", open_ts, snapshot={"claimId": claim_id, "poolAddr": pool_addr, "rawTicketCount": len(raw_tickets), "claimedUsers": claimed_users})

        if not raw_tickets:
            log.info("Day %d has 0 claimed tickets.", day)
            if not DRY_RUN:
                self.store.release_day_revokes(day)
                self.store.commit_settlement_and_outbox(
                    day,
                    {"day": day, "submitted": 0, "won": 0, "gasPriceGwei": 0, "totalChargedWei": "0", "totalChargedDai": 0.0, "execTx": "", "note": "当日 0 户入队未发车"},
                    [],
                    target_open_ts=open_ts,
                )
                await self.flush_outbox()
            return

        # 2) 广播前先逐票严格解析、三重本地验签、RLP 预编码与 15 秒窗口校验，并按用户地址去重
        parsed_by_user: Dict[str, Dict[str, Any]] = {}
        skipped_results: List[Dict[str, Any]] = []
        for t in raw_tickets:
            try:
                pt = parse_ticket_strict(t, day, pool_addr, del_addr, open_ts)
                prev_pt = parsed_by_user.get(pt["user"])
                if prev_pt is None or pt["queuedAt"] >= prev_pt["queuedAt"]:
                    parsed_by_user[pt["user"]] = pt
            except Exception as e:
                u = str(t.get("user") or "").lower() if isinstance(t, dict) else ""
                log.warning("Isolating malformed ticket %s: %s", u or "<non-dict>", e)
                if u:
                    skipped_results.append(_mk_skip(day, u, 98, f"票据校验未通过已隔离（0 扣费）：{e}"))
        parsed = list(parsed_by_user.values())

        if not parsed:
            if not DRY_RUN:
                self.store.release_day_revokes(day)
                self.store.commit_settlement_and_outbox(day, _mk_empty_run(day, "无合法有效票据"), skipped_results, target_open_ts=open_ts)
                await self.flush_outbox()
            return

        # 提前定义零扣费停枪落库函数：任何行情/预检/熔断异常统一进入可恢复的 0 扣费 skipped(95) 终态，绝不让 KV 票据卡死在 claimed！
        async def _abort_round_zero_cost(stop_note: str, targets: Optional[List[Dict[str, Any]]] = None):
            log.info("Day %d Option-A circuit-breaker STOP (0 cost): %s", day, stop_note)
            if DRY_RUN:
                return
            stop_list = parsed if targets is None else targets
            seen_u = {str(x.get("user") or "").lower() for x in skipped_results}
            for pt_s in stop_list:
                if pt_s["user"] not in seen_u:
                    seen_u.add(pt_s["user"])
                    skipped_results.append(_mk_skip(day, pt_s["user"], 95, stop_note, bool(pt_s.get("obs_clean", False))))
            self.store.release_day_revokes(day)
            self.store.commit_settlement_and_outbox(day, _mk_empty_run(day, stop_note), skipped_results, target_open_ts=open_ts)
            await self.flush_outbox()

        # 2.5) 先拉取战报中位气价与网站端利润红线（置于 RPC 批读前缩短预检至 bind 窗口，并取两端更严格的红线）
        med_win_gwei, eff_min_profit_cents = await self._fetch_public_guard_context()
        eff_min_profit_dai = eff_min_profit_cents / 100.0
        eff_min_profit_wei = eff_min_profit_cents * 10**16
        if med_win_gwei is None:
            await _abort_round_zero_cost("战报中位气价接口不可用，触发安全停枪（0 扣费）")
            return

        # 3) 同一确定性区块快照原子预检（先固定 eth_blockNumber，全部 PRECHECK_HDR_LEN + 6*N 项共享同一区块号，严校验长度与 32 字节 ABI）
        p_dex = LGNS_DAI_POOL_ADDR[2:].lower().rjust(64, "0")
        exp_batch_len = PRECHECK_HDR_LEN + 6 * len(parsed)
        onchain: Optional[List[Any]] = None
        live_fee_bps = dai_rate_bps = lgns_power_rate_wei = dex_dai_wei = dex_lgns_9 = 0
        live_burn_interval_epochs = live_day_epoch = live_cur_epoch = 0
        precheck_err = ""
        for pre_try in range(3):
            try:
                day_int = int(day)
                if day_int <= 0:
                    raise ValueError(f"invalid target day: {day_int}")
                p_day_u256 = f"{day_int:064x}"
                blk_raw = await self.rpc.call_one("eth_blockNumber", [], prefer_local=False)
                blk_num = _parse_qty_hex(blk_raw, "eth_blockNumber")
                if blk_num <= 0:
                    raise ValueError("eth_blockNumber <= 0")
                blk_tag = hex(blk_num)
                calls: List[Tuple[str, list]] = [
                    ("eth_call", [{"to": pool_addr, "data": "0x" + SEL_FEE_BPS.hex()}, blk_tag]),
                    ("eth_call", [{"to": LEDGER_ADDR, "data": "0x" + SEL_DAI_RATE_BPS.hex()}, blk_tag]),
                    ("eth_call", [{"to": LEDGER_ADDR, "data": "0x" + SEL_LGNS_POWER_RATE.hex()}, blk_tag]),
                    ("eth_call", [{"to": DAI_ADDR, "data": "0x" + SEL_DAI_BAL.hex() + p_dex}, blk_tag]),
                    ("eth_call", [{"to": LGNS_ADDR, "data": "0x" + SEL_DAI_BAL.hex() + p_dex}, blk_tag]),
                    ("eth_call", [{"to": GATE_ADDR, "data": "0x" + SEL_BURN_INTERVAL_EPOCHS.hex()}, blk_tag]),
                    ("eth_call", [{"to": CLOCK_ADDR, "data": "0x" + SEL_EPOCH_OF_DAY.hex() + p_day_u256}, blk_tag]),
                    ("eth_call", [{"to": CLOCK_ADDR, "data": "0x" + SEL_CUR_EPOCH.hex()}, blk_tag]),
                ]
                for pt in parsed:
                    p_u = pt["user"][2:].rjust(64, "0")
                    calls.extend([
                        ("eth_call", [{"to": GATE_ADDR, "data": "0x" + SEL_STAKE_OF.hex() + p_u}, blk_tag]),
                        ("eth_call", [{"to": LGNS_ADDR, "data": "0x" + SEL_DAI_BAL.hex() + p_u}, blk_tag]),
                        ("eth_call", [{"to": GATE_ADDR, "data": "0x" + SEL_BURN_EPOCH.hex() + p_u}, blk_tag]),
                        ("eth_call", [{"to": pool_addr, "data": "0x" + SEL_POOL_BAL.hex() + p_u}, blk_tag]),
                        ("eth_getTransactionCount", [pt["user"], blk_tag]),
                        ("eth_getCode", [pt["user"], blk_tag]),
                    ])
                cand = await self.rpc.read_batch(calls, prefer_local=False)
                if len(cand) != exp_batch_len:
                    raise ValueError(f"precheck batch len {len(cand)} != {exp_batch_len}")
                c_fee = _parse_u256_word(cand[0], "feeBps")
                c_drb = _parse_u256_word(cand[1], "daiRateBps")
                c_lpr = _parse_u256_word(cand[2], "lgnsPowerRate")
                c_dai = _parse_u256_word(cand[3], "dexDai")
                c_lgn = _parse_u256_word(cand[4], "dexLgns")
                c_int_ep = _parse_u256_word(cand[5], "burnIntervalEpochs")
                c_day_ep = _parse_u256_word(cand[6], "epochOfDay")
                c_cur_ep = _parse_u256_word(cand[7], "currentEpoch")
                if c_int_ep < 1 or c_int_ep > MAX_BURN_INTERVAL_EPOCHS:
                    raise ValueError(f"burnIntervalEpochs out of range: {c_int_ep}")
                if c_cur_ep < 1 or c_day_ep != c_cur_ep:
                    raise ValueError(f"epochOfDay({day})={c_day_ep} != currentEpoch={c_cur_ep}")
                # 校验全部用户 6 元组返回格式完好
                for idx in range(len(parsed)):
                    b0 = PRECHECK_HDR_LEN + idx * 6
                    _parse_u256_word(cand[b0 + 0], "stakeOf")
                    _parse_u256_word(cand[b0 + 1], "lgnsBal")
                    _parse_u256_word(cand[b0 + 2], "burnEpoch")
                    _parse_u256_word(cand[b0 + 3], "poolBal")
                    _parse_qty_hex(cand[b0 + 4], "userNonce")
                    if not isinstance(cand[b0 + 5], str) or not cand[b0 + 5].startswith("0x"):
                        raise ValueError("userCode invalid hex")
                onchain = cand
                live_fee_bps, dai_rate_bps, lgns_power_rate_wei, dex_dai_wei, dex_lgns_9 = c_fee, c_drb, c_lpr, c_dai, c_lgn
                live_burn_interval_epochs, live_day_epoch, live_cur_epoch = c_int_ep, c_day_ep, c_cur_ep
                break
            except Exception as e:
                precheck_err = str(e)
                log.warning("Day %d pinned precheck attempt %d/3 failed: %s", day, pre_try + 1, precheck_err)
                if pre_try < 2 and (open_ts <= 0 or time.time() < open_ts - 16.0):
                    await asyncio.sleep(0.6)
                else:
                    break

        if onchain is None:
            for pt in parsed:
                pt["obs_clean"] = False
            await _abort_round_zero_cost("链上行情或预检快照读取异常，触发安全停枪（0 扣费）")
            return

        min_stake = int(sched["minimumStakeLgns"])
        exp_deleg_code = "0xef0100" + del_addr[2:].lower()

        # 记录各户链上 EOA 纯净度供熔断报告使用
        for idx, pt in enumerate(parsed):
            base_pre = PRECHECK_HDR_LEN + idx * 6
            pt["obs_clean"] = (str(onchain[base_pre + 5]).lower() == "0x")

        if (
            live_fee_bps > HARD_MAX_FEE_BPS
            or dai_rate_bps < MIN_DAI_RATE_BPS
            or dai_rate_bps > MAX_DAI_RATE_BPS
            or lgns_power_rate_wei < MIN_LGNS_POWER_RATE_WEI
            or lgns_power_rate_wei > MAX_LGNS_POWER_RATE_WEI
            or dex_dai_wei < MIN_DEX_DAI_WEI
            or dex_lgns_9 < MIN_DEX_LGNS_9
        ):
            await _abort_round_zero_cost("链上实时 LGNS 币价、池深或算力倍率越界，触发安全停枪（0 扣费）")
            return

        effective_hard_cost_cap = min(MAX_TOTAL_COST_WEI, HARD_MAX_TOTAL_COST_WEI)
        expected_power_wei = (FIXED_LGNS * lgns_power_rate_wei) // 10**9
        dai_channel_cost_wei = (expected_power_wei * 10_000) // dai_rate_bps
        lgns_500_cost_wei = (FIXED_LGNS * dex_dai_wei) // dex_lgns_9
        max_pool_gas_wei = (effective_hard_cost_cap * 10_000) // (MAX_BILLED_GAS * (10_000 + live_fee_bps))
        cap_bid_limit_wei = min(max_pool_gas_wei, MAX_SUBMIT_GAS_PRICE_WEI)
        profit_gas_budget_wei = max(0, dai_channel_cost_wei - lgns_500_cost_wei - eff_min_profit_wei)
        profit_max_gas_wei = (profit_gas_budget_wei * 10_000) // (EST_ACTUAL_WIN_GAS * (10_000 + live_fee_bps))
        effective_max_bid_wei = min(cap_bid_limit_wei, profit_max_gas_wei)
        competitive_floor_wei = max(MIN_COMPETITIVE_GWEI * 10**9, (med_win_gwei * 10**9 * FLOOR_BPS) // 10_000)

        est_gas_at_min_wei = (EST_ACTUAL_WIN_GAS * (MIN_COMPETITIVE_GWEI * 10**9) * (10_000 + live_fee_bps)) // 10_000
        est_profit_at_min_wei = dai_channel_cost_wei - lgns_500_cost_wei - est_gas_at_min_wei
        if profit_max_gas_wei < MIN_COMPETITIVE_GWEI * 10**9:
            await _abort_round_zero_cost(
                f"触发低利润熔断停枪（即便按 {MIN_COMPETITIVE_GWEI // 10000} 万 gwei 底价预估净省仅 {est_profit_at_min_wei / 1e18:.1f} DAI < {eff_min_profit_dai:.2f} DAI 红线 · 0 扣费）"
            )
            return
        if competitive_floor_wei > cap_bid_limit_wei:
            await _abort_round_zero_cost(
                f"对手中标中位 {med_win_gwei / 10000:.1f} 万 gwei 超出 200 DAI 封顶极限（{cap_bid_limit_wei / 1e13:.1f} 万 gwei），无法真抢中，自动休眠停枪（0 扣费）"
            )
            return
        if competitive_floor_wei > profit_max_gas_wei:
            est_profit_floor_dai = (dai_channel_cost_wei - lgns_500_cost_wei - (EST_ACTUAL_WIN_GAS * competitive_floor_wei * (10_000 + live_fee_bps)) // 10_000) / 1e18
            await _abort_round_zero_cost(
                f"触发低利润熔断停枪（按竞价底线预估净省仅 {est_profit_floor_dai:.1f} DAI < {eff_min_profit_dai:.2f} DAI 红线 · 0 扣费）"
            )
            return

        target_gp_wei = max(competitive_floor_wei, min((med_win_gwei * 10**9 * GAS_BUFFER_BPS) // 10_000, effective_max_bid_wei, HARD_MAX_GAS_PRICE_WEI))

        eligible: List[Dict[str, Any]] = []
        for idx, pt in enumerate(parsed):
            base = PRECHECK_HDR_LEN + idx * 6
            stake = _parse_u256_word(onchain[base + 0], "stakeOf")
            lgns_b = _parse_u256_word(onchain[base + 1], "lgnsBal")
            b_ep = _parse_u256_word(onchain[base + 2], "burnEpoch")
            p_bal = _parse_u256_word(onchain[base + 3], "poolBal")
            cur_n = _parse_qty_hex(onchain[base + 4], "userNonce")
            code = str(onchain[base + 5]).lower()
            bind_n = pt["authBind"]["nonce"]
            rev_n = pt["authRevoke"]["nonce"]
            pt["obs_clean"] = (code == "0x")

            skip_note = ""
            need_bind = True
            if self.store.has_active_revoke_conflict(pt["user"], rev_n):
                skip_note = "该钱包尚有在途解绑任务未清零，本轮安全跳过"
            elif stake < min_stake:
                skip_note = "老质押不足 2 万 LGNS"
            elif lgns_b < FIXED_LGNS:
                skip_note = "可用 LGNS 不足 500 枚"
            elif b_ep > 0 and live_day_epoch < b_ep + live_burn_interval_epochs:
                next_ep = b_ep + live_burn_interval_epochs
                days = live_burn_interval_epochs * 7
                approx_lbl = "（约 1 个月）" if live_burn_interval_epochs == 4 else ""
                skip_note = (
                    f"冷却期未满（上次销毁于 Epoch {b_ep}，官方当前每 {live_burn_interval_epochs} 个 Epoch/{days} 天"
                    f"{approx_lbl}限 1 次，下次于 Epoch {next_ep} 开放）"
                )
            elif pt["maxFeeBps"] < live_fee_bps:
                skip_note = f"签名服务费比例上限({pt['maxFeeBps'] / 100:.1f}%)低于合约当前费率({live_fee_bps / 100:.1f}%)"
            elif p_bal < pt["maxTotalCostWei"]:
                skip_note = "池内押金不足签名封顶额（防垫资跳过）"
            else:
                if code == "0x":
                    if cur_n != bind_n:
                        skip_note = f"EOA Nonce 已变动（链上 {cur_n} != 签发 {bind_n}）"
                    need_bind = True
                elif code == exp_deleg_code:
                    if cur_n == bind_n:
                        need_bind = True
                    elif cur_n == rev_n:
                        need_bind = False
                    else:
                        skip_note = f"已委托地址 Nonce 失配（链上 {cur_n}），无法保证自动解绑"
                else:
                    skip_note = "地址存在第三方未知 7702 委托"

            if not skip_note:
                budget = min(pt["maxTotalCostWei"], p_bal, effective_hard_cost_cap)
                # 严格满足 worstGas + floor(worstGas * live_fee_bps / 10000) <= budget，绝不触发合约跳过码 13
                max_gp_by_budget = (budget * 10_000) // (MAX_BILLED_GAS * (10_000 + live_fee_bps))
                eff_cap_wei = min(pt["maxGasPriceWei"], max_gp_by_budget, effective_max_bid_wei)
                if eff_cap_wei < competitive_floor_wei:
                    skip_note = f"可承受 Gas 上限({eff_cap_wei // 10**9:,} gwei)低于今日竞价底线({competitive_floor_wei // 10**9:,} gwei)"
                else:
                    pt["eff_cap_wei"] = eff_cap_wei
                    pt["need_bind"] = need_bind

            if skip_note:
                skipped_results.append(_mk_skip(day, pt["user"], 97, f"发车前预检跳过（0 扣费）：{skip_note}", pt["obs_clean"]))
            else:
                eligible.append(pt)

        # 4) 按可承受出价降序、入队时间升序择优切片严格 <= 55 户（杜绝 BAD_LEN 整批回滚！）
        eligible.sort(key=lambda x: (-x["eff_cap_wei"], x["queuedAt"]))
        selected = eligible[:MAX_BATCH_SIZE]
        for ov in eligible[MAX_BATCH_SIZE:]:
            skipped_results.append(_mk_skip(day, ov["user"], 99, "超出单批 55 户容量上限（0 扣费）", ov.get("obs_clean", False)))

        if not selected:
            log.info("Day %d 0 eligible orders after solvency & anti-poisoning filter.", day)
            if not DRY_RUN:
                self.store.release_day_revokes(day)
                self.store.commit_settlement_and_outbox(day, _mk_empty_run(day, "无达标可发车订单"), skipped_results, target_open_ts=open_ts)
                await self.flush_outbox()
            return

        # 批出价 = min(目标竞争价, 选中全员最低可承受单价)，绝不抬价超过任一选中用户签名上限
        batch_gp_wei = min(target_gp_wei, min(x["eff_cap_wei"] for x in selected))
        if batch_gp_wei <= 0:
            await _abort_round_zero_cost("批出价计算异常为 0，触发安全停枪（0 扣费）", targets=selected)
            return

        if DRY_RUN:
            log.info(
                "[DRY_RUN] Day %d would launch %d users (skipped=%d) at %d gwei (floor=%d, target=%d, minProfit=%.2f DAI)",
                day, len(selected), len(skipped_results), batch_gp_wei // 10**9, competitive_floor_wei // 10**9, target_gp_wei // 10**9, eff_min_profit_dai,
            )
            return

        # 5) 核查合约 V2 EIP-712 DOMAIN_SEPARATOR 一致性 + 中继器 DAI Gas 余额充足（与 API calcLaunchNeedWei 100% 一致）
        assert self.acct is not None
        try:
            exp_dom_sep = "0x" + keccak(
                abi_encode(
                    ["bytes32", "bytes32", "bytes32", "uint256", "address"],
                    [EIP712_DOMAIN_TH, DOMAIN_NAME_H, DOMAIN_VER_H, CHAIN_ID, to_checksum_address(pool_addr)],
                )
            ).hex()
            raw_dom = await self.rpc.call_one("eth_call", [{"to": pool_addr, "data": "0x" + SEL_DOMAIN_SEPARATOR.hex()}, "latest"], prefer_local=False)
            if not isinstance(raw_dom, str) or raw_dom.lower() != exp_dom_sep.lower():
                log.error("ALERT: Pool %s DOMAIN_SEPARATOR mismatch! chain=%s expected=%s", pool_addr, raw_dom, exp_dom_sep)
                await _abort_round_zero_cost("合约 EIP-712 域分隔符核验不匹配（防错打旧合约），已安全停枪（0 扣费）", targets=selected)
                return
        except Exception as e:
            log.error("ALERT: Failed to verify Pool DOMAIN_SEPARATOR: %s", e)
            await _abort_round_zero_cost("合约 EIP-712 域分隔符链上读取失败，已安全停枪（0 扣费）", targets=selected)
            return

        rel_bal_hex = await self.rpc.call_one("eth_call", [{"to": DAI_ADDR, "data": "0x" + SEL_DAI_BAL.hex() + self.acct.address[2:].lower().rjust(64, "0")}, "latest"])
        rel_bal = _parse_u256_word(rel_bal_hex, "relayerDaiBal")
        maint_cap_wei = MAX_MAINT_GWEI * 10**9
        stage_cap_wei = STAGE_MAX_GWEI * 10**9
        settle_cap_wei = SETTLE_MAX_GWEI * 10**9
        while selected:
            gas_lim = _calc_batch_gas_limit(len(selected))
            stage_settle_res = (
                _calc_stage_gas_limit(len(selected)) * stage_cap_wei
                + _calc_settle_gas_limit(len(selected)) * settle_cap_wei
            )
            maint_reserve = (200_000 + 70_000 * len(selected)) * maint_cap_wei + stage_settle_res + (20 * 10**18)
            if rel_bal >= gas_lim * batch_gp_wei + maint_reserve:
                break
            dropped = selected.pop()
            skipped_results.append(_mk_skip(day, dropped["user"], 96, "中继器本轮 Gas 备付余额上限缩容（0 扣费）", dropped.get("obs_clean", False)))
        if not selected:
            log.error("ALERT: Relayer DAI balance %.2f insufficient even for 1 user at %d gwei!", rel_bal / 1e18, batch_gp_wei // 10**9)
            self.store.release_day_revokes(day)
            self.store.commit_settlement_and_outbox(day, _mk_empty_run(day, "中继器 Gas 余额不足未发车", batch_gp_wei // 10**9), skipped_results, target_open_ts=open_ts)
            await self.flush_outbox()
            return
        if len(selected) < MIN_LAUNCH_USERS:
            log.info("Day %d valid users %d < MIN_LAUNCH_USERS=%d; auto-pausing at 0 cost", day, len(selected), MIN_LAUNCH_USERS)
            await _abort_round_zero_cost(
                f"本场有效成团人数不足 {MIN_LAUNCH_USERS} 户（当前 {len(selected)} 户），自动 0 扣费休眠（押金原地保留随时秒提）",
                targets=selected,
            )
            return

        # V2 三阶段时序：T-32s（11:58:28，已落入 11:58:15 锁窗与 11:58:20 stage 窗）完成最终锁块行情复核 -> 7702 bind -> 12 gwei stageBatch 预授锁单
        while time.time() < open_ts - 32.0:
            await asyncio.sleep(0.25)

        try:
            f_fee_bps, f_drb, f_lpr, f_dai, f_lgn, f_blk = await self._read_pinned_market_snapshot(pool_addr, fast=True)
            f_pow_wei = (FIXED_LGNS * f_lpr) // 10**9
            f_dai_ch_wei = (f_pow_wei * 10_000) // f_drb
            f_lgns_500_wei = (FIXED_LGNS * f_dai) // f_lgn
            f_gas_fee_wei = (EST_ACTUAL_WIN_GAS * batch_gp_wei * (10_000 + f_fee_bps)) // 10_000
            f_profit_wei = f_dai_ch_wei - f_lgns_500_wei - f_gas_fee_wei
            f_max_pool_gp = (effective_hard_cost_cap * 10_000) // (MAX_BILLED_GAS * (10_000 + f_fee_bps))
            if f_fee_bps > live_fee_bps or any(pt["maxFeeBps"] < f_fee_bps for pt in selected):
                await _abort_round_zero_cost(
                    f"绑前实时费率上调（{f_fee_bps / 100:.1f}%），触发安全停枪（0 扣费）", targets=selected
                )
                return
            if batch_gp_wei > min(f_max_pool_gp, MAX_SUBMIT_GAS_PRICE_WEI):
                await _abort_round_zero_cost(
                    "绑前复核批出价超出 200 DAI 封顶极限，触发安全停枪（0 扣费）", targets=selected
                )
                return
            if f_profit_wei < eff_min_profit_wei:
                await _abort_round_zero_cost(
                    f"绑前最新行情复核触发低利润熔断（块 {f_blk} 预估净省 {f_profit_wei / 1e18:.1f} DAI < {eff_min_profit_dai:.2f} DAI 红线 · 0 扣费）",
                    targets=selected,
                )
                return
        except Exception as e:
            log.warning("Day %d pre-bind fresh market recheck failed: %s", day, e)
            await _abort_round_zero_cost("绑前最新行情快照读取异常，触发安全停枪（0 扣费）", targets=selected)
            return

        # 6) 绑前行情复核通过后，单一 SQLite 事务内原子写入全部 queued_wait 解绑记录并推进 day_runs -> claimed（窗口结束或执行确认前绝不提前解绑！）
        snap = {"validUsers": [x["user"] for x in selected], "skippedResults": skipped_results, "poolAddr": pool_addr}
        self.store.reserve_batch_and_claim(day, open_ts, batch_gp_wei, selected, del_addr, snap)

        bind_auths = [pt["authBind"] for pt in selected if pt["need_bind"]]
        bind_nonce = -1
        bind_tx_hash = ""
        brec: Optional[Dict[str, Any]] = None
        if bind_auths:
            bind_gp = await self._dynamic_maint_gas_price(fast=True)
            bind_nonce = await self._next_relayer_nonce(fast=True, purpose="bind")
            raw_bind, bind_tx_hash = sign_eip7702_type4_tx(
                self.acct,
                nonce=bind_nonce,
                max_priority_fee=bind_gp,
                max_fee=bind_gp,
                gas_limit=120_000 + 35_000 * len(bind_auths),
                to_addr=self.acct.address,
                data=b"",
                auth_list=bind_auths,
            )
            self.store.record_relayer_tx(self.acct.address, bind_nonce, "bind", bind_tx_hash, raw_bind, status="broadcast")
            self.store.save_run(day, "binding", open_ts, batch_gp_wei=batch_gp_wei, bind_nonce=bind_nonce, bind_tx=bind_tx_hash, snapshot=snap)
            sent_b, b_errs = await self.rpc.fanout_raw_tx(raw_bind)
            if not sent_b:
                log.error("Day %d bind fanout failed: %s; closing bind_nonce=%d before aborting!", day, b_errs, bind_nonce)
                # 必须先用同 nonce 占位交易关闭 bind_nonce（既消除空洞又防止超时节点事后打包旧 bind），确认后再结算释放解绑
                closed_b = await self._ensure_nonce_closed(bind_nonce, allow_reclaim=False)
                if closed_b:
                    await self._finalize_with_receipt(day, open_ts, "", batch_gp_wei, snap, None)
                return
            brec = await self._wait_receipt(sent_b, timeout_sec=10.5)
            log.info("Day %d bind receipt: %s (block=%s)", day, brec.get("status") if brec else "timeout", brec.get("blockNumber") if brec else "none")

        # 关键复核：在同一 bind_blk_tag 批量同读 eth_getCode 与 eth_getTransactionCount，必须同时满足 code == exp_deleg_code 且 cur_n == authRevoke.nonce！
        bind_blk_tag = brec["blockNumber"] if (brec and brec.get("blockNumber")) else "latest"
        post_bind_res: List[Any] = []
        ready_orders: List[Dict[str, Any]] = []
        while True:
            try:
                p_calls: List[Tuple[str, list]] = []
                for pt in selected:
                    p_calls.append(("eth_getCode", [pt["user"], bind_blk_tag]))
                    p_calls.append(("eth_getTransactionCount", [pt["user"], bind_blk_tag]))
                post_bind_res = await self.rpc.read_batch_fast(p_calls, timeout_sec=2.0)
            except Exception as e:
                log.warning("post_bind_res read retry err: %s", e)
                post_bind_res = []
            ready_orders = []
            if len(post_bind_res) == 2 * len(selected):
                for p_idx, pt in enumerate(selected):
                    c = post_bind_res[2 * p_idx]
                    n_hex = post_bind_res[2 * p_idx + 1]
                    if (
                        isinstance(c, str)
                        and c.lower() == exp_deleg_code
                        and isinstance(n_hex, str)
                        and int(n_hex, 16) == int(pt["authRevoke"]["nonce"])
                    ):
                        ready_orders.append(pt)
            if len(ready_orders) == len(selected) or time.time() >= open_ts - 14.0:
                break
            await asyncio.sleep(0.35)

        ready_set = {x["user"] for x in ready_orders}
        for p_idx, pt in enumerate(selected):
            if pt["user"] not in ready_set:
                c_obs = post_bind_res[2 * p_idx] if len(post_bind_res) == 2 * len(selected) else None
                skipped_results.append(_mk_skip(day, pt["user"], 8, "7702 绑定或 Nonce 对齐未确认，已安全跳过（0 扣费）", isinstance(c_obs, str) and c_obs.lower() == "0x"))
        snap = {"validUsers": [x["user"] for x in ready_orders], "skippedResults": skipped_results, "poolAddr": pool_addr}
        self.store.save_run(day, "bound", open_ts, batch_gp_wei=batch_gp_wei, snapshot=snap)
        if len(ready_orders) < MIN_LAUNCH_USERS:
            log.warning("Day %d only %d users confirmed delegated (< MIN_LAUNCH_USERS=%d) before stageBatch; aborting at 0 cost", day, len(ready_orders), MIN_LAUNCH_USERS)
            for pt_rem in ready_orders:
                skipped_results.append(_mk_skip(day, pt_rem["user"], 97, f"绑后成团不足 {MIN_LAUNCH_USERS} 户，自动 0 扣费停枪", False))
            snap["validUsers"] = []
            snap["skippedResults"] = skipped_results
            self.store.save_run(day, "bound", open_ts, batch_gp_wei=batch_gp_wei, snapshot=snap)
            await self._finalize_with_receipt(day, open_ts, "", batch_gp_wei, snap, None)
            return

        # 7A) V2 阶段 1：stageBatch(day, batch_gp_wei, orders)（硬顶 STAGE_MAX_GWEI 验签 + 预授精准 500 LGNS + 固化名单）
        stage_gp = min(stage_cap_wei, max(SETTLE_GAS_PRICE_WEI, await self._dynamic_maint_gas_price(fast=True)))
        # 绑后 / stage 前按最终批次与真实余额二次核验，确保 stage + fire + settle_max + revoke_max 100% 充足
        pre_stage_underfunded = False
        try:
            rel_bal_pre_stage = _parse_u256_word(
                await self.rpc.call_one("eth_call", [{"to": DAI_ADDR, "data": "0x" + SEL_DAI_BAL.hex() + self.acct.address[2:].lower().rjust(64, "0")}, "latest"]),
                "relayerDaiBalPreStage",
            )
            while ready_orders:
                n_r = len(ready_orders)
                need_pre_stage = (
                    _calc_stage_gas_limit(n_r) * stage_gp
                    + _calc_batch_gas_limit(n_r) * batch_gp_wei
                    + _calc_settle_gas_limit(n_r) * settle_cap_wei
                    + (120_000 + 35_000 * n_r) * maint_cap_wei
                    + (10 * 10**18)
                )
                if rel_bal_pre_stage >= need_pre_stage:
                    break
                dropped_r = ready_orders.pop()
                skipped_results.append(_mk_skip(day, dropped_r["user"], 96, "预授锁单前中继器余额复核缩容（0 扣费）", False))
            if len(ready_orders) < MIN_LAUNCH_USERS:
                pre_stage_underfunded = True
                log.error("ALERT: Pre-stage ready_orders %d < MIN_LAUNCH_USERS=%d (bal=%.2f DAI); aborting cleanly!", len(ready_orders), MIN_LAUNCH_USERS, rel_bal_pre_stage / 1e18)
        except Exception as e:
            log.warning("Pre-stage relayer balance recheck err (continuing with bound reserve): %s", e)
        if pre_stage_underfunded:
            for pt_rem in ready_orders:
                skipped_results.append(_mk_skip(day, pt_rem["user"], 97, f"缩容后成团不足 {MIN_LAUNCH_USERS} 户，自动 0 扣费停枪", False))
            snap["validUsers"] = []
            snap["skippedResults"] = skipped_results
            await self._finalize_with_receipt(day, open_ts, "", batch_gp_wei, snap, None)
            return
        snap["validUsers"] = [x["user"] for x in ready_orders]
        snap["skippedResults"] = skipped_results

        stage_data = SEL_STAGE_BATCH + abi_encode(
            ["uint256", "uint256", "(address,uint256,uint256,uint256,uint256,uint256,uint256,uint8,bytes32,bytes32)[]"],
            [day, batch_gp_wei, [x["order_tuple"] for x in ready_orders]],
        )
        if brec is not None and bind_nonce >= 0:
            stage_nonce = self.store.reserve_relayer_nonce(self.acct.address, bind_nonce + 1, min_nonce=bind_nonce + 1, purpose="stage")
        else:
            stage_nonce = await self._next_relayer_nonce(min_nonce=(bind_nonce + 1 if bind_nonce >= 0 else 0), fast=True, purpose="stage")
        signed_stage = self.acct.sign_transaction({
            "chainId": CHAIN_ID,
            "nonce": stage_nonce,
            "to": to_checksum_address(pool_addr),
            "value": 0,
            "gas": _calc_stage_gas_limit(len(ready_orders)),
            "gasPrice": stage_gp,
            "data": stage_data,
        })
        raw_stage = "0x" + signed_stage.raw_transaction.hex()
        stage_tx_hash = "0x" + signed_stage.hash.hex()
        snap["stageTx"] = stage_tx_hash
        snap["stageNonce"] = stage_nonce
        self.store.record_relayer_tx(self.acct.address, stage_nonce, "stage", stage_tx_hash, raw_stage, status="broadcast")
        self.store.save_run(day, "staging", open_ts, batch_gp_wei=batch_gp_wei, snapshot=snap)
        log.info("Day %d broadcasting stageBatch (%d users, minGp=%d gwei, txGp=%d gwei, nonce=%d) -> %s", day, len(ready_orders), batch_gp_wei // 10**9, stage_gp // 10**9, stage_nonce, stage_tx_hash)
        sent_st, st_errs = await self.rpc.fanout_raw_tx(raw_stage)
        if not sent_st:
            log.error("Day %d stageBatch fanout failed: %s; closing stage_nonce=%d before aborting!", day, st_errs, stage_nonce)
            if await self._ensure_nonce_closed(stage_nonce, allow_reclaim=False):
                await self._finalize_with_receipt(day, open_ts, "", batch_gp_wei, snap, None)
            return
        # 始终使用本地确定的 stage_tx_hash 等待回执，充分利用到 T-3s 的确认时间并在 10s 时重扇出
        srec = None
        first_wait = max(3.0, min(10.0, (open_ts - 3.0) - time.time()))
        srec = await self._wait_receipt(stage_tx_hash, timeout_sec=first_wait)
        if srec is None and time.time() < open_ts - 5.0:
            log.warning("Day %d stageBatch %s still pending after %.1fs; re-broadcasting raw tx", day, stage_tx_hash, first_wait)
            await self.rpc.fanout_raw_tx(raw_stage)
            rem_wait = max(2.0, min(12.0, (open_ts - 3.0) - time.time()))
            srec = await self._wait_receipt(stage_tx_hash, timeout_sec=rem_wait)
        if srec is None or srec.get("status") != "0x1":
            log.error("Day %d stageBatch %s failed/timed out (status=%s); aborting fireStaged!", day, stage_tx_hash, srec.get("status") if srec else "timeout")
            if srec is not None:
                await self._finalize_with_receipt(day, open_ts, "", batch_gp_wei, snap, None)
            return

        # 关键防线（R1-7 + pool_addr.lower()）：区分事件缺失(None)与显式0户，并强校 BatchStaged 人数与链上 stages/getStagedUsers 完全一致！
        pool_low = pool_addr.lower()
        day_topic = "0x" + hex(day)[2:].rjust(64, "0")
        stage_skipped_map: Dict[str, int] = {}
        staged_count_ev: Optional[int] = None
        for lg in srec.get("logs") or []:
            if str(lg.get("address") or "").lower() != pool_low:
                continue
            tps = lg.get("topics") or []
            if len(tps) < 2 or str(tps[1]).lower() != day_topic:
                continue
            t0 = str(tps[0]).lower()
            if t0 == TOPIC_ORDER_SKIPPED and len(tps) >= 3:
                u_sk = ("0x" + tps[2][-40:]).lower()
                (rc_sk,) = abi_decode(["uint8"], bytes.fromhex(lg["data"][2:]))
                stage_skipped_map[u_sk] = int(rc_sk)
            elif t0 == TOPIC_BATCH_STAGED:
                sc_raw, _, _ = abi_decode(["uint256", "uint256", "uint256"], bytes.fromhex(lg["data"][2:]))
                staged_count_ev = int(sc_raw)

        staged_users: List[str] = []
        seen_staged = set()
        for pt in ready_orders:
            u = pt["user"].lower()
            if u in seen_staged:
                continue
            if u in stage_skipped_map:
                rc_sk = stage_skipped_map[u]
                skipped_results.append(_mk_skip(day, u, rc_sk, f"stageBatch 链上预检跳过：{SKIP_REASON_MAP.get(rc_sk, f'代码 {rc_sk}')}（0 扣费）", False))
            else:
                seen_staged.add(u)
                staged_users.append(u)

        if staged_count_ev == 0:
            log.warning("Day %d BatchStaged explicitly reported 0 users; aborting fireStaged cleanly", day)
            snap["validUsers"] = []
            snap["skippedResults"] = skipped_results
            self.store.save_run(day, "staged", open_ts, batch_gp_wei=batch_gp_wei, snapshot=snap)
            await self._finalize_with_receipt(day, open_ts, "", batch_gp_wei, snap, None)
            return

        if staged_count_ev is None or staged_count_ev != len(staged_users):
            log.warning("Day %d stageBatch count mismatch (ev=%s vs local=%d); cross-checking on-chain stages + getStagedUsers!", day, staged_count_ev, len(staged_users))
            try:
                d_hex_s = hex(day)[2:].rjust(64, "0")
                st_blk_tag = str(srec.get("blockNumber") or "latest")
                raw_st_chk, raw_su_chk = await self.rpc.read_batch([
                    ("eth_call", [{"to": pool_low, "data": "0x" + SEL_STAGES.hex() + d_hex_s}, st_blk_tag]),
                    ("eth_call", [{"to": pool_low, "data": "0x" + SEL_GET_STAGED_USERS.hex() + d_hex_s}, st_blk_tag]),
                ], prefer_local=False)
                st_dec_chk = abi_decode(["uint48", "uint48", "uint16", "uint8", "uint128", "uint128", "uint128"], bytes.fromhex(raw_st_chk[2:]))
                onchain_cnt = int(st_dec_chk[3])
                (onchain_addrs,) = abi_decode(["address[]"], bytes.fromhex(raw_su_chk[2:]))
                onchain_users = [str(a).lower() for a in onchain_addrs]
                if onchain_cnt <= 0 or len(onchain_users) != onchain_cnt:
                    raise RuntimeError(f"onchain staged mismatch cnt={onchain_cnt} addrs={len(onchain_users)}")
                onchain_set = set(onchain_users)
                for u_miss in staged_users:
                    if u_miss not in onchain_set:
                        skipped_results.append(_mk_skip(day, u_miss, 98, "链上锁单核验未入列，已安全跳过（0 扣费）", False))
                staged_users = onchain_users
                staged_count_ev = onchain_cnt
            except Exception as e:
                log.error("ALERT: Day %d failed to reconcile on-chain staged users (%s); refusing to fireStaged!", day, e)
                snap["validUsers"] = staged_users
                snap["skippedResults"] = skipped_results
                self.store.save_run(day, "staged", open_ts, batch_gp_wei=batch_gp_wei, snapshot=snap)
                await self._finalize_with_receipt(day, open_ts, "", batch_gp_wei, snap, None)
                return

        staged_count = int(staged_count_ev)
        snap["validUsers"] = staged_users
        snap["skippedResults"] = skipped_results
        self.store.save_run(day, "staged", open_ts, batch_gp_wei=batch_gp_wei, snapshot=snap)
        log.info("Day %d stageBatch CONFIRMED (block=%s, staged=%d, skipped_in_stage=%d)", day, srec.get("blockNumber"), staged_count, len(stage_skipped_map))
        if staged_count < MIN_LAUNCH_USERS or len(staged_users) < MIN_LAUNCH_USERS:
            log.warning("Day %d staged users %d < MIN_LAUNCH_USERS=%d; aborting fireStaged cleanly at 0 cost", day, staged_count, MIN_LAUNCH_USERS)
            await self._finalize_with_receipt(day, open_ts, "", batch_gp_wei, snap, None)
            return

        # 7B) V2 阶段 2：发车前复核中继余额覆盖 fire + settle_max + revoke_max，预签名 36 字节超轻 fireStaged(day) 并立即持久化 exec_nonce 纳入补洞保护集！
        gas_lim = _calc_batch_gas_limit(staged_count)
        try:
            rel_bal_pre_fire = _parse_u256_word(
                await self.rpc.call_one("eth_call", [{"to": DAI_ADDR, "data": "0x" + SEL_DAI_BAL.hex() + self.acct.address[2:].lower().rjust(64, "0")}, "latest"]),
                "relayerDaiBalPreFire",
            )
            need_pre_fire = (
                gas_lim * batch_gp_wei
                + _calc_settle_gas_limit(staged_count) * settle_cap_wei
                + (120_000 + 35_000 * staged_count) * maint_cap_wei
            )
            if rel_bal_pre_fire < need_pre_fire:
                log.error("ALERT: Relayer DAI balance %.2f < fire+settle+revoke need %.2f; aborting fireStaged cleanly!", rel_bal_pre_fire / 1e18, need_pre_fire / 1e18)
                await self._finalize_with_receipt(day, open_ts, "", batch_gp_wei, snap, None)
                return
        except Exception as e:
            log.warning("Pre-fire relayer balance recheck err (proceeding with verified pre-stage balance): %s", e)

        fire_calldata = SEL_FIRE_STAGED + abi_encode(["uint256"], [day])
        exec_nonce = self.store.reserve_relayer_nonce(self.acct.address, stage_nonce + 1, min_nonce=stage_nonce + 1, purpose="fire_staged")
        # 立即把预留的 exec_nonce 落盘到 day_runs(status='staged')，确保等待 T-0.35s 期间 100% 受 protected_nonces 保护！
        self.store.save_run(day, "staged", open_ts, batch_gp_wei=batch_gp_wei, exec_nonce=exec_nonce, snapshot=snap)
        tx_dict = {
            "chainId": CHAIN_ID,
            "nonce": exec_nonce,
            "to": to_checksum_address(pool_addr),
            "value": 0,
            "gas": gas_lim,
            "gasPrice": batch_gp_wei,
            "data": fire_calldata,
        }
        signed_exec = self.acct.sign_transaction(tx_dict)
        raw_exec = "0x" + signed_exec.raw_transaction.hex()
        exec_tx_hash = "0x" + signed_exec.hash.hex()

        # 8) 监听新加坡本地 WS newHeads 精准卡开闸前 ~0.35s；越过硬截止未广播则安全回收 exec_nonce 并调用 finalizeExpired 归档
        await self._wait_until_trigger(open_ts - 0.35)
        if time.time() > open_ts + MAX_LATE_LAUNCH_SEC:
            log.error(
                "Day %d missed hard launch cutoff (now=%.2f > open_ts+%.1fs); reclaiming unbroadcast exec_nonce=%d!",
                day, time.time(), MAX_LATE_LAUNCH_SEC, exec_nonce,
            )
            closed_e = await self._ensure_nonce_closed(exec_nonce, allow_reclaim=True)
            if closed_e:
                await self._finalize_with_receipt(day, open_ts, "", batch_gp_wei, snap, None)
            return

        self.store.record_relayer_tx(self.acct.address, exec_nonce, "fire_staged", exec_tx_hash, raw_exec, status="broadcast")
        self.store.save_run(
            day, "executing", open_ts,
            batch_gp_wei=batch_gp_wei,
            exec_nonce=exec_nonce,
            exec_tx=exec_tx_hash,
            snapshot=snap,
        )
        log.info("LAUNCHING Day %d V2 fireStaged (%d staged users, %d gwei, gas=%d, 36B calldata) -> %s", day, staged_count, batch_gp_wei // 10**9, gas_lim, exec_tx_hash)
        sent_e, e_errs = await self.rpc.fanout_raw_tx(raw_exec)
        self.store.save_run(day, "pending_receipt", open_ts, batch_gp_wei=batch_gp_wei, exec_nonce=exec_nonce, exec_tx=exec_tx_hash, snapshot=snap)
        if not sent_e:
            log.error("Day %d fireStaged fanout errors: %s", day, e_errs)

        # 9) 等待回执（覆盖 15 秒窗口）；确认后立即进阶段 3 settleStaged(day) + 全员 7702 解绑！
        rec = await self._wait_receipt(exec_tx_hash, timeout_sec=19.0)
        if rec is not None:
            await self._finalize_with_receipt(day, open_ts, exec_tx_hash, batch_gp_wei, snap, rec)
        else:
            log.warning("Day %d fireStaged %s receipt still pending after 19s; staying in pending_receipt for safe reconciliation!", day, exec_tx_hash)

    async def _wait_until_trigger(self, target_unix: float):
        if time.time() >= target_unix:
            return
        try:
            async with websockets.connect(LOCAL_WS_RPC, open_timeout=3, close_timeout=2) as ws:
                await ws.send(json.dumps({"jsonrpc": "2.0", "id": 1, "method": "eth_subscribe", "params": ["newHeads"]}))
                while time.time() < target_unix:
                    rem = target_unix - time.time()
                    try:
                        raw = await asyncio.wait_for(ws.recv(), timeout=min(0.4, max(0.05, rem)))
                        j = json.loads(raw)
                        ts_hex = ((j.get("params") or {}).get("result") or {}).get("timestamp")
                        if ts_hex and int(ts_hex, 16) >= int(target_unix):
                            break
                    except asyncio.TimeoutError:
                        pass
        except Exception:
            while time.time() < target_unix:
                await asyncio.sleep(min(0.15, max(0.01, target_unix - time.time())))

    async def run_forever(self):
        log.info(
            "Burn7702Engine started | DRY_RUN=%s | db=%s | relayer=%s | pool=%s | settle=%d gwei",
            DRY_RUN, STATE_DB, self.acct.address if self.acct else "NONE", POOL_ADDR or "UNSET", SETTLE_GWEI,
        )
        while True:
            # 1) 优先对账未完成的发车回执、早退结算与孤立解绑（独立异常隔离，绝不因 API 抖动中断）
            try:
                await self.reconcile_incomplete_runs()
            except Exception as e:
                log.error("reconcile_incomplete_runs error: %s", e)

            probe = None
            sched = None
            try:
                probe = await self.fetch_day_probe()
                sched = probe["schedule"]
                self.last_open_ts = int(sched["targetOpenTs"])
            except Exception as e:
                log.error("fetch_day_probe error (local revoke/outbox will still run): %s", e)

            now = time.time()
            sec_to_open = (self.last_open_ts - now) if self.last_open_ts > 0 else 9999.0
            in_launch_guard = (-30 <= sec_to_open <= 180)

            # 2) 本地解绑与 Outbox 投递与网站 API 解耦：非开闸保护窗内始终独立推进！
            if not in_launch_guard:
                try:
                    await self.process_revoke_queue()
                except Exception as e:
                    log.error("process_revoke_queue error: %s", e)
                try:
                    await self.flush_outbox()
                except Exception as e:
                    log.error("flush_outbox error: %s", e)
                try:
                    await self.auto_claim_relayer_credit()
                except Exception as e:
                    log.error("auto_claim_relayer_credit error: %s", e)
                try:
                    await self.send_daemon_heartbeat()
                except Exception as e:
                    log.error("send_daemon_heartbeat error: %s", e)
                if sched and sched.get("todayClosed"):
                    cur_day = int(sched["currentDay"])
                    if self.last_stats_day < cur_day:
                        try:
                            ok_stat = await self.collect_and_report_daily_stats(cur_day)
                            if ok_stat:
                                self.last_stats_day = cur_day
                        except Exception as e:
                            log.error("collect_and_report_daily_stats error: %s", e)

            # 3) 仅在 12 <= sec_to_open <= 32 且当日尚未建单（或上次在 claiming 阶段重试）时启动发车
            if probe is not None and sched is not None:
                try:
                    target_day = int(sched["targetDay"])
                    run_row = self.store.get_run(target_day)
                    can_start = (run_row is None) or (run_row["status"] == "claiming")
                    if can_start and 12 <= sec_to_open <= 32:
                        await self.execute_round(probe)
                except Exception as e:
                    log.error("execute_round error: %s", e)
            await asyncio.sleep(5)


async def main():
    eng = Burn7702Engine()
    try:
        await eng.run_forever()
    finally:
        await eng.close()


if __name__ == "__main__":
    asyncio.run(main())
