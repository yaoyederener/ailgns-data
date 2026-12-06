#!/usr/bin/env python3
"""🤖 AiLGNS 分批卖出队列常驻执行器（AilgnsSplitSellQueue Keeper）
运行在新加坡节点（离 Anubis 官方 RPC ~25ms）：
  · 监听队列合约 0xf0bbdc646977dbfef6d693227b7893283eba820d 的未完成订单；
  · 多人同时卖出时采用轮询（Round-Robin）公平执行，小单绝不被大户堵住；
  · 每次按合约 chunkAil（默认 0.010309278350515463，扣 3% 税后进池正好 0.010000）触发 executeChunk；
  · 合约强制 1% 秒到收款钱包 FEE_TO、99% DAI 秒到卖家钱包；本钱包只放 Gas，无任何提款权限。
"""
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

from eth_abi import decode, encode
from eth_account import Account
from eth_utils import keccak, to_checksum_address

RPCS = [
    "https://rpc.anubispace.org",
    "https://rpc2.anubispace.org",
    "https://rpc3.anubispace.org",
    "https://rpc4.anubispace.org",
]
CHAIN_ID = 6714
PAIR = "0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0"
QUEUE = os.environ.get("QUEUE_ADDR", "0xf0bbdc646977dbfef6d693227b7893283eba820d").strip()
REFILL_ADDR = os.environ.get("REFILL_ADDR", "0xdee883146124ab29cd36939c6daf46576e6f681b").strip()
SPLIT_KEEPER_ADDR = "0x728f7ECB50760D4655b71753B58DD478C09646C2"
MATCHER_KEEPER_ADDR = "0x89Dd06754bb239b6C4C92Bc47C8Fa72889084E27"
REGBOT_KEEPER_ADDR = "0x21425f852A1e0FB798fB9ebEB288def27bc0F2d1"
IDLE_SLEEP = float(os.environ.get("SPLIT_IDLE_SLEEP", "1.5"))
CHUNK_GAP = float(os.environ.get("SPLIT_CHUNK_GAP", "0.35"))
SLIPPAGE_BPS = int(os.environ.get("SPLIT_SLIPPAGE_BPS", "100"))  # 1% sandwich guard per chunk
GAS_WARN_DAI = float(os.environ.get("SPLIT_GAS_WARN_DAI", "2.0"))
REFILL_CHECK_SEC = float(os.environ.get("REFILL_CHECK_SEC", "60"))
DUST_TAIL = 10**12
E18 = 10**18


def sel(sig: str) -> str:
    return "0x" + keccak(text=sig)[:4].hex()


SEL_OPEN = sel("getOpenOrders()")
SEL_CHUNK = sel("chunkAil()")
SEL_EXEC = sel("executeChunk(uint256,uint256)")
SEL_RESERVES = "0x0902f1ac"
SEL_GET_STATUS = sel("getStatus()")
SEL_CAN_REFILL = sel("canRefill(address)")
SEL_REFILL = sel("refill(address)")


def rpc(method: str, params: list):
    last_err = None
    for attempt in range(len(RPCS) * 2):
        url = RPCS[attempt % len(RPCS)]
        try:
            req = urllib.request.Request(
                url,
                json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
                {"Content-Type": "application/json", "User-Agent": "ailgns-splitbot/1.0"},
            )
            with urllib.request.urlopen(req, timeout=15) as r:
                j = json.loads(r.read().decode("utf-8"))
            if "error" in j:
                raise RuntimeError(j["error"])
            return j["result"]
        except Exception as e:
            last_err = e
            time.sleep(0.5 * (attempt + 1))
    raise RuntimeError(f"RPC {method} failed: {last_err}")


def get_reserves():
    h = rpc("eth_call", [{"to": PAIR, "data": SEL_RESERVES}, "latest"])[2:]
    return int(h[0:64], 16), int(h[64:128], 16)


def get_chunk_ail() -> int:
    return int(rpc("eth_call", [{"to": QUEUE, "data": SEL_CHUNK}, "latest"]), 16)


def decode_open_orders(hex_data: str) -> list:
    h = hex_data[2:]
    if len(h) < 128:
        return []
    off_ids = int(h[0:64], 16) * 2
    off_list = int(h[64:128], 16) * 2
    n_ids = int(h[off_ids : off_ids + 64], 16)
    ids = [int(h[off_ids + 64 + i * 64 : off_ids + 128 + i * 64], 16) for i in range(n_ids)]
    n_list = int(h[off_list : off_list + 64], 16)
    orders = []
    pos = off_list + 64
    for i in range(min(n_ids, n_list)):
        w = [h[pos + j * 64 : pos + (j + 1) * 64] for j in range(9)]
        pos += 9 * 64
        orders.append(
            {
                "id": ids[i],
                "seller": "0x" + w[0][-40:],
                "open": int(w[1], 16) == 1,
                "createdAt": int(w[2], 16),
                "ailTotal": int(w[3], 16),
                "ailLeft": int(w[4], 16),
                "minPrice18": int(w[5], 16),
                "daiPaid": int(w[6], 16),
                "feePaid": int(w[7], 16),
                "chunksDone": int(w[8], 16),
            }
        )
    return orders


def quote_dai_out(sell_amt: int, r0: int, r1: int) -> int:
    if sell_amt <= DUST_TAIL or r0 <= 0 or r1 <= 0:
        return 0
    net_in = sell_amt - (sell_amt * 3 // 100)
    if net_in <= 0:
        return 0
    return (net_in * 997 * r1) // (r0 * 1000 + net_in * 997)


def send_exec(acct: Account, order_id: int, min_out: int) -> tuple:
    data = SEL_EXEC + encode(["uint256", "uint256"], [order_id, min_out]).hex()
    # Preflight estimateGas so a bad/reverted call never burns gas
    est = int(rpc("eth_estimateGas", [{"from": acct.address, "to": QUEUE, "data": data}]), 16)
    gas = min(max(int(est * 1.25), 350_000), 900_000)
    gas_price = int(rpc("eth_gasPrice", []), 16)
    nonce = int(rpc("eth_getTransactionCount", [acct.address, "pending"]), 16)
    tx = {
        "to": to_checksum_address(QUEUE),
        "data": data,
        "value": 0,
        "gas": gas,
        "gasPrice": gas_price,
        "nonce": nonce,
        "chainId": CHAIN_ID,
    }
    raw = acct.sign_transaction(tx).raw_transaction.hex()
    tx_hash = rpc("eth_sendRawTransaction", [raw if raw.startswith("0x") else "0x" + raw])
    for _ in range(90):
        rec = rpc("eth_getTransactionReceipt", [tx_hash])
        if rec:
            if rec.get("status") != "0x1":
                raise RuntimeError(f"executeChunk reverted: {tx_hash}")
            return tx_hash, int(rec.get("gasUsed", "0x0"), 16)
        time.sleep(0.6)
    raise RuntimeError(f"executeChunk timeout: {tx_hash}")


def send_refill(acct: Account, target: str) -> tuple:
    target_cs = to_checksum_address(target)
    data = SEL_REFILL + encode(["address"], [target_cs]).hex()
    est = int(rpc("eth_estimateGas", [{"from": acct.address, "to": REFILL_ADDR, "data": data}]), 16)
    gas = min(max(int(est * 1.25), 160_000), 400_000)
    gas_price = int(rpc("eth_gasPrice", []), 16)
    nonce = int(rpc("eth_getTransactionCount", [acct.address, "pending"]), 16)
    tx = {
        "to": to_checksum_address(REFILL_ADDR),
        "data": data,
        "value": 0,
        "gas": gas,
        "gasPrice": gas_price,
        "nonce": nonce,
        "chainId": CHAIN_ID,
    }
    raw = acct.sign_transaction(tx).raw_transaction.hex()
    tx_hash = rpc("eth_sendRawTransaction", [raw if raw.startswith("0x") else "0x" + raw])
    for _ in range(90):
        rec = rpc("eth_getTransactionReceipt", [tx_hash])
        if rec:
            if rec.get("status") != "0x1":
                raise RuntimeError(f"refill reverted: {tx_hash}")
            return tx_hash, int(rec.get("gasUsed", "0x0"), 16)
        time.sleep(0.6)
    raise RuntimeError(f"refill timeout: {tx_hash}")


def maybe_refill_gas(acct: Account, log_heartbeat: bool = False):
    if not REFILL_ADDR:
        return None
    raw = rpc("eth_call", [{"to": REFILL_ADDR, "data": SEL_GET_STATUS}, "latest"])
    src_bal, src_allow, today_used, daily_cap, split_bal, matcher_bal, regbot_bal, _total_all = decode(
        ["uint256"] * 8, bytes.fromhex(raw[2:])
    )
    if log_heartbeat:
        print(
            f"[splitbot] heartbeat | gas(split={split_bal/E18:.4f}, matcher={matcher_bal/E18:.2f}, regbot={regbot_bal/E18:.2f}) | allow={src_allow/E18:.2f} | today={today_used/E18:.2f}/{daily_cap/E18:.0f} DAI",
            flush=True,
        )
        if split_bal / E18 < GAS_WARN_DAI:
            print(f"[splitbot] ⚠️ LOW GAS WARNING: keeper {acct.address} only has {split_bal/E18:.4f} DAI!", flush=True)

    targets = [
        ("split", SPLIT_KEEPER_ADDR, split_bal, 10 * E18),
        ("matcher", MATCHER_KEEPER_ADDR, matcher_bal, 10 * E18),
        ("regbot", REGBOT_KEEPER_ADDR, regbot_bal, 5 * E18),
    ]
    for label, addr, cur_bal, min_bal in targets:
        if cur_bal >= min_bal:
            continue
        can_raw = rpc(
            "eth_call",
            [{"to": REFILL_ADDR, "data": SEL_CAN_REFILL + encode(["address"], [to_checksum_address(addr)]).hex()}, "latest"],
        )
        ok, amount, _, _, _ = decode(["bool", "uint256", "uint256", "uint256", "uint256"], bytes.fromhex(can_raw[2:]))
        if not ok or amount <= 0:
            continue
        try:
            txh, gu = send_refill(acct, addr)
            print(
                f"[splitbot] ⛽ auto-refilled {label} ({addr[:10]}) +{amount/E18:.4f} DAI | gas={gu} tx={txh[:14]}",
                flush=True,
            )
        except Exception as e:
            print(f"[splitbot] ⚠️ refill {label} err: {e}", flush=True)
    return split_bal / E18


def main():
    key = os.environ.get("SPLIT_KEY", "").strip()
    if not key:
        raise SystemExit("Missing SPLIT_KEY")
    acct = Account.from_key(key)
    print(f"[splitbot] started | keeper={acct.address} | queue={QUEUE} | refill={REFILL_ADDR}", flush=True)

    rr_idx = 0
    last_gas_check = 0.0
    last_refill_check = 0.0
    last_chunk_fetch = 0.0
    chunk_ail = 10_309_278_350_515_463
    skip_until = {}  # order_id -> monotonic ts (backoff for orders blocked by minPrice18)

    while True:
        try:
            now = time.monotonic()
            if now - last_refill_check > REFILL_CHECK_SEC:
                hb = (now - last_gas_check) > 300
                try:
                    maybe_refill_gas(acct, log_heartbeat=hb)
                    if hb:
                        last_gas_check = now
                except Exception as e:
                    print(f"[splitbot] ⚠️ gas refill check err: {e}", flush=True)
                last_refill_check = now

            if now - last_chunk_fetch > 60:
                chunk_ail = get_chunk_ail()
                last_chunk_fetch = now

            raw_open = rpc("eth_call", [{"to": QUEUE, "data": SEL_OPEN}, "latest"])
            orders = [o for o in decode_open_orders(raw_open) if o["open"] and o["ailLeft"] > 0]
            if not orders:
                skip_until.clear()
                time.sleep(IDLE_SLEEP)
                continue

            r0, r1 = get_reserves()
            n = len(orders)
            executed = False
            for step in range(n):
                idx = (rr_idx + step) % n
                o = orders[idx]
                oid = o["id"]
                if skip_until.get(oid, 0) > now:
                    continue

                sell_amt = chunk_ail if o["ailLeft"] > chunk_ail else o["ailLeft"]
                if o["ailLeft"] <= DUST_TAIL:
                    min_out = 0
                else:
                    exp_out = quote_dai_out(sell_amt, r0, r1)
                    exp_net = exp_out - (exp_out * 100 // 10_000)
                    if o["minPrice18"] > 0 and exp_net * E18 < sell_amt * o["minPrice18"]:
                        # Price below seller's protection floor — skip cleanly for 8s without spending gas
                        skip_until[oid] = now + 8.0
                        continue
                    min_out = exp_out * (10_000 - SLIPPAGE_BPS) // 10_000

                try:
                    txh, gu = send_exec(acct, oid, min_out)
                    rem_after = max(0, o["ailLeft"] - sell_amt)
                    print(
                        f"[splitbot] ✅ #{oid} seller={o['seller'][:10]} sold={sell_amt/E18:.6f} left={rem_after/E18:.6f} gas={gu} tx={txh[:14]}",
                        flush=True,
                    )
                    rr_idx = (idx + 1) % max(1, n)
                    executed = True
                    break
                except Exception as e:
                    print(f"[splitbot] ⚠️ #{oid} exec err: {e}", flush=True)
                    skip_until[oid] = now + 6.0

            time.sleep(CHUNK_GAP if executed else IDLE_SLEEP)
        except Exception as e:
            print(f"[splitbot] loop error: {e}", flush=True)
            time.sleep(3.0)


if __name__ == "__main__":
    main()
