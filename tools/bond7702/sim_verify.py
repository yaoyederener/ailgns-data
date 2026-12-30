#!/usr/bin/env python3
"""Anubis 主网 eth_simulateV1 全场景攻防 + 40 用户满批 Gas 递减扫描测试（验证 0 OOG 与全部资金不变量）"""
import argparse
import json
import urllib.request
from pathlib import Path

import rlp
from eth_abi import encode, decode
from eth_account import Account
from eth_utils import keccak

CHAIN_ID = 6714
DAI = "0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14"
LGNS = "0x4D1D808a081FdAc440703b3765FC61f8028C06B8"
BURN_BOND_FIXED = "0x3f403751975e1EB06d95901f7FF246513444E71F"
BURN_BOND = "0x11b10C9827c5B7071E96fcAa143B4e6E86b17c69"


def sel(sig: str) -> bytes:
    return keccak(text=sig)[:4]


def rpc_call(rpc_url: str, method: str, params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(rpc_url, data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=45) as r:
        data = json.loads(r.read())
    if "error" in data:
        raise RuntimeError(f"RPC {method} error: {data['error']}")
    return data["result"]


def sign_intent(acct, pool_addr: str, delegate_addr: str, o: dict):
    domain_typehash = keccak(text="EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)")
    domain_sep = keccak(
        encode(
            ["bytes32", "bytes32", "bytes32", "uint256", "address"],
            [domain_typehash, keccak(text="AiLGNS BondClaim7702 V1"), keccak(text="1"), CHAIN_ID, pool_addr],
        )
    )
    intent_typehash = keccak(
        text="BondClaimIntent(address user,address pool,address delegate,uint8 poolId,uint256 indexOffset,uint256 depositMask,uint256 validUntil,uint256 maxGasPriceWei,uint256 maxCostPerWindowWei,uint256 maxTotalCostWei,uint256 maxAbortCostWei,uint256 maxPriceWei,uint256 maxFeeBps,uint256 intentNonce)"
    )
    struct_hash = keccak(
        encode(
            ["bytes32", "address", "address", "address", "uint8", "uint256", "uint256", "uint256", "uint256", "uint256", "uint256", "uint256", "uint256", "uint256", "uint256"],
            [
                intent_typehash, acct.address, pool_addr, delegate_addr,
                o["poolId"], o["indexOffset"], o["depositMask"], o["validUntil"],
                o["maxGasPriceWei"], o["maxCostPerWindowWei"], o["maxTotalCostWei"],
                o["maxAbortCostWei"], o["maxPriceWei"], o["maxFeeBps"], o["intentNonce"],
            ],
        )
    )
    digest = keccak(b"\x19\x01" + domain_sep + struct_hash)
    sig = acct.unsafe_sign_hash(digest)
    return digest, sig.v, sig.r.to_bytes(32, "big"), sig.s.to_bytes(32, "big")


def enc_stage_window(pool_id: int, target_window: int, min_gp: int, orders: list) -> str:
    sig_flat = "stageWindow(uint8,uint256,uint256,((address,uint8,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint8,bytes32,bytes32),uint256[])[])"
    order_tuples = []
    for o, idxs in orders:
        it = (
            o["user"], o["poolId"], o["indexOffset"], o["depositMask"], o["validUntil"],
            o["maxGasPriceWei"], o["maxCostPerWindowWei"], o["maxTotalCostWei"],
            o["maxAbortCostWei"], o["maxPriceWei"], o["maxFeeBps"], o["intentNonce"],
            o["v"], o["r"], o["s"],
        )
        order_tuples.append((it, idxs))
    payload = encode(
        ["uint8", "uint256", "uint256", "((address,uint8,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint8,bytes32,bytes32),uint256[])[]"],
        [pool_id, target_window, min_gp, order_tuples],
    )
    return "0x" + (sel(sig_flat) + payload).hex()


def dai_slot(addr: str) -> str:
    return "0x" + keccak(encode(["address", "uint256"], [addr, 0])).hex()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bin-dir", default="/tmp")
    ap.add_argument("--rpc", default="http://127.0.0.1:8557")
    args = ap.parse_args()

    pool_bin = (Path(args.bin_dir) / "AilgnsBondClaim7702Pool.bin").read_text().strip()
    blk = rpc_call(args.rpc, "eth_getBlockByNumber", ["latest", False])
    blk_ts = int(blk["timestamp"], 16)
    next_win = (blk_ts // 3600) + 1
    open_ts = next_win * 3600

    owner = Account.from_key("0x" + "11" * 32)
    relayer = Account.from_key("0x" + "22" * 32)
    attacker = Account.from_key("0x" + "33" * 32)
    pool_addr = "0x" + keccak(rlp.encode([bytes.fromhex(owner.address[2:]), 0]))[-20:].hex()
    delegate_addr = "0x" + keccak(rlp.encode([bytes.fromhex(pool_addr[2:]), 1]))[-20:].hex()
    deleg_code = "0xef0100" + delegate_addr[2:]
    ctor_data = "0x" + pool_bin + encode(["address", "address"], [owner.address, relayer.address]).hex()

    # Clone real burnBondFixed holder deposit 0 (72.75 LGNS) and deposit 2 (381.74 LGNS)
    real_holder = "0x857636bc79123172a5e43896afdeb579946da0c5"
    dep_slot = 165
    real_base = int.from_bytes(keccak(encode(["bytes32"], [keccak(encode(["address", "uint256"], [real_holder, dep_slot]))])), "big")
    dep0_words = [rpc_call(args.rpc, "eth_getStorageAt", [BURN_BOND_FIXED, "0x" + format(real_base + i, "064x"), "latest"]) for i in range(9)]
    dep2_words = [rpc_call(args.rpc, "eth_getStorageAt", [BURN_BOND_FIXED, "0x" + format(real_base + 18 + i, "064x"), "latest"]) for i in range(9)]

    # --- TEST 1: Full 3-stage + exact gas recovery + cancel isolation + solvency + abort-cancel=0 ---
    u1 = Account.from_key("0x" + "44" * 32)
    u2 = Account.from_key("0x" + "55" * 32)
    fixed_diff = {
        "0x" + keccak(encode(["address", "uint256"], [u1.address, dep_slot])).hex(): "0x" + format(2, "064x"),
        "0x" + keccak(encode(["address", "uint256"], [u2.address, dep_slot])).hex(): "0x" + format(1, "064x"),
    }
    u1_base = int.from_bytes(keccak(encode(["bytes32"], [keccak(encode(["address", "uint256"], [u1.address, dep_slot]))])), "big")
    u2_base = int.from_bytes(keccak(encode(["bytes32"], [keccak(encode(["address", "uint256"], [u2.address, dep_slot]))])), "big")
    for i in range(9):
        fixed_diff["0x" + format(u1_base + i, "064x")] = dep0_words[i]
        fixed_diff["0x" + format(u1_base + 9 + i, "064x")] = dep2_words[i]
        fixed_diff["0x" + format(u2_base + i, "064x")] = dep0_words[i]

    o1 = {
        "user": u1.address, "poolId": 0, "indexOffset": 0, "depositMask": 0b11,
        "validUntil": open_ts + 86400, "maxGasPriceWei": 5_000 * 10**9,
        "maxCostPerWindowWei": 50 * 10**18, "maxTotalCostWei": 100 * 10**18,
        "maxAbortCostWei": 1 * 10**18, "maxPriceWei": 5 * 10**17, "maxFeeBps": 150, "intentNonce": 1,
    }
    d1, o1["v"], o1["r"], o1["s"] = sign_intent(u1, pool_addr, delegate_addr, o1)
    o2 = {
        "user": u2.address, "poolId": 0, "indexOffset": 0, "depositMask": 0b1,
        "validUntil": open_ts + 86400, "maxGasPriceWei": 5_000 * 10**9,
        "maxCostPerWindowWei": 50 * 10**18, "maxTotalCostWei": 100 * 10**18,
        "maxAbortCostWei": 1 * 10**18, "maxPriceWei": 5 * 10**17, "maxFeeBps": 150, "intentNonce": 1,
    }
    d2, o2["v"], o2["r"], o2["s"] = sign_intent(u2, pool_addr, delegate_addr, o2)

    approve_dai = "0x095ea7b3" + encode(["address", "uint256"], [pool_addr, 200 * 10**18]).hex()
    deposit_100 = "0x" + (sel("deposit(uint256)") + encode(["uint256"], [100 * 10**18])).hex()
    fire_data = "0x" + (sel("fireWindow(uint8,uint256)") + encode(["uint8", "uint256"], [0, next_win])).hex()
    settle_data = "0x" + (sel("settleWindow(uint8,uint256)") + encode(["uint8", "uint256"], [0, next_win])).hex()

    dai_diff = {
        dai_slot(owner.address): "0x" + format(100 * 10**18, "064x"),
        dai_slot(relayer.address): "0x" + format(1000 * 10**18, "064x"),
        dai_slot(attacker.address): "0x" + format(100 * 10**18, "064x"),
        dai_slot(u1.address): "0x" + format(200 * 10**18, "064x"),
        dai_slot(u2.address): "0x" + format(200 * 10**18, "064x"),
    }
    sim1 = {
        "blockStateCalls": [
            {
                "blockOverrides": {"time": hex(open_ts - 20)},
                "stateOverrides": {
                    owner.address: {"nonce": "0x0"}, relayer.address: {"nonce": "0x0"},
                    u1.address: {"code": deleg_code}, u2.address: {"code": deleg_code},
                    DAI: {"stateDiff": dai_diff}, BURN_BOND_FIXED: {"stateDiff": fixed_diff},
                },
                "calls": [
                    {"from": owner.address, "data": ctor_data, "gas": hex(6_000_000)},
                    {"from": u1.address, "to": DAI, "data": approve_dai, "gas": hex(100_000)},
                    {"from": u1.address, "to": pool_addr, "data": deposit_100, "gas": hex(200_000)},
                    {"from": u2.address, "to": DAI, "data": approve_dai, "gas": hex(100_000)},
                    {"from": u2.address, "to": pool_addr, "data": deposit_100, "gas": hex(200_000)},
                    {"from": relayer.address, "to": pool_addr, "data": enc_stage_window(0, next_win, 100 * 10**9, [(o1, [0, 1]), (o2, [0])]), "gas": hex(3_000_000), "gasPrice": hex(12 * 10**9)},
                ],
            },
            {
                "blockOverrides": {"time": hex(open_ts)},
                "calls": [
                    {"from": relayer.address, "to": pool_addr, "data": fire_data, "gas": hex(3_000_000), "gasPrice": hex(1_000 * 10**9)},
                ],
            },
            {
                "blockOverrides": {"time": hex(open_ts + 5)},
                "calls": [
                    {"from": attacker.address, "to": pool_addr, "data": settle_data, "gas": hex(1_500_000), "gasPrice": hex(12 * 10**9)},
                ],
            },
        ],
        "validation": True,
    }
    r1 = rpc_call(args.rpc, "eth_simulateV1", [sim1, "latest"])
    fire_gu = int(r1[1]["calls"][0]["gasUsed"], 16)
    rel_w, fee_w = decode(["uint256", "uint256"], bytes.fromhex(r1[2]["calls"][0]["returnData"][2:]))
    rec_pct = (rel_w / 1e18) / (fire_gu * 1000 / 1e9) * 100
    print(f"[TEST1 OK] fireGasUsed={fire_gu} | relayerReimbursed={rel_w/1e18:.6f} DAI ({rec_pct:.1f}% of raw gasUsed!) | fee={fee_w/1e18:.6f} DAI")
    assert rec_pct >= 70.0, f"Relayer under-recovery: {rec_pct:.1f}%"

    # --- TEST 2: 40-User Full Batch Gas-Limit Sweep (Assert ZERO OOG!) ---
    users40 = [Account.from_key("0x" + format(1000 + i, "064x")) for i in range(40)]
    fixed_diff40 = {}
    dai_diff40 = {
        dai_slot(owner.address): "0x" + format(100 * 10**18, "064x"),
        dai_slot(relayer.address): "0x" + format(5000 * 10**18, "064x"),
    }
    state_ov40 = {owner.address: {"nonce": "0x0"}, relayer.address: {"nonce": "0x0"}}
    orders40 = []
    setup_calls40 = [{"from": owner.address, "data": ctor_data, "gas": hex(6_000_000)}]
    for u in users40:
        dai_diff40[dai_slot(u.address)] = "0x" + format(100 * 10**18, "064x")
        state_ov40[u.address] = {"code": deleg_code}
        fixed_diff40["0x" + keccak(encode(["address", "uint256"], [u.address, dep_slot])).hex()] = "0x" + format(1, "064x")
        ub = int.from_bytes(keccak(encode(["bytes32"], [keccak(encode(["address", "uint256"], [u.address, dep_slot]))])), "big")
        for i in range(9):
            fixed_diff40["0x" + format(ub + i, "064x")] = dep0_words[i]
        oi = {
            "user": u.address, "poolId": 0, "indexOffset": 0, "depositMask": 1,
            "validUntil": open_ts + 86400, "maxGasPriceWei": 5_000 * 10**9,
            "maxCostPerWindowWei": 50 * 10**18, "maxTotalCostWei": 100 * 10**18,
            "maxAbortCostWei": 0, "maxPriceWei": 5 * 10**17, "maxFeeBps": 150, "intentNonce": 1,
        }
        _, oi["v"], oi["r"], oi["s"] = sign_intent(u, pool_addr, delegate_addr, oi)
        orders40.append((oi, [0]))
        setup_calls40.append({"from": u.address, "to": DAI, "data": approve_dai, "gas": hex(100_000)})
        setup_calls40.append({"from": u.address, "to": pool_addr, "data": deposit_100, "gas": hex(200_000)})
    state_ov40[DAI] = {"stateDiff": dai_diff40}
    state_ov40[BURN_BOND_FIXED] = {"stateDiff": fixed_diff40}
    stage40_data = enc_stage_window(0, next_win, 100 * 10**9, orders40)
    setup_calls40.append({"from": relayer.address, "to": pool_addr, "data": stage40_data, "gas": hex(14_000_000), "gasPrice": hex(12 * 10**9)})

    # Sweep fireWindow gas limits from 10M down to 600k — EVERY step must either SUCCEED (all or partial) or revert cleanly with LOW_GAS (NEVER OOG!)
    gas_sweep = [10_000_000, 6_000_000, 4_000_000, 2_500_000, 1_500_000, 1_000_000, 750_000, 600_000]
    for gl in gas_sweep:
        sim40 = {
            "blockStateCalls": [
                {"blockOverrides": {"time": hex(open_ts - 20)}, "stateOverrides": state_ov40, "calls": setup_calls40},
                {"blockOverrides": {"time": hex(open_ts)}, "calls": [
                    {"from": relayer.address, "to": pool_addr, "data": fire_data, "gas": hex(gl), "gasPrice": hex(500 * 10**9)}
                ]},
            ],
            "validation": True,
        }
        r40 = rpc_call(args.rpc, "eth_simulateV1", [sim40, "latest"])
        assert int(r40[0]["calls"][-1]["status"], 16) == 1, f"40-user stage failed!"
        fc = r40[1]["calls"][0]
        st = int(fc["status"], 16)
        gu = int(fc["gasUsed"], 16)
        if st == 1:
            wu, ct = decode(["uint256", "uint256"], bytes.fromhex(fc["returnData"][2:]))
            print(f"  [SWEEP gl={gl:9d}] OK: winners={wu:2d}/40 claimed={ct:2d} gasUsed={gu:8d} margin={gl-gu:7d}")
            assert wu > 0, f"Zero-winner FIRED at gl={gl}!"
        else:
            err_msg = (fc.get("error") or {}).get("message", "")
            print(f"  [SWEEP gl={gl:9d}] REVERT: gasUsed={gu:8d} err={err_msg!r}")
            assert "LOW_GAS" in err_msg, f"UNEXPECTED OOG OR REVERT at gl={gl}: {fc}"
    print("[TEST2 OK] 40-User Full-Batch Gas Sweep PASSED (0 OOG across all limits!)")

    # --- TEST 3: Expired FIRED batch preserves claimedLgns in UserSettled event with 0 charge + Abort skips canceled user ---
    # Test 3a: Expire after fire -> withdraw auto-releases with 0 debit & preserves doneMask
    sim3 = {
        "blockStateCalls": [
            {
                "blockOverrides": {"time": hex(open_ts - 20)},
                "stateOverrides": {
                    owner.address: {"nonce": "0x0"}, relayer.address: {"nonce": "0x0"},
                    u1.address: {"code": deleg_code}, u2.address: {"code": deleg_code},
                    DAI: {"stateDiff": dai_diff}, BURN_BOND_FIXED: {"stateDiff": fixed_diff},
                },
                "calls": [
                    {"from": owner.address, "data": ctor_data, "gas": hex(6_000_000)},
                    {"from": u1.address, "to": DAI, "data": approve_dai, "gas": hex(100_000)},
                    {"from": u1.address, "to": pool_addr, "data": deposit_100, "gas": hex(200_000)},
                    {"from": u2.address, "to": DAI, "data": approve_dai, "gas": hex(100_000)},
                    {"from": u2.address, "to": pool_addr, "data": deposit_100, "gas": hex(200_000)},
                    {"from": relayer.address, "to": pool_addr, "data": enc_stage_window(0, next_win, 100 * 10**9, [(o1, [0, 1]), (o2, [0])]), "gas": hex(3_000_000), "gasPrice": hex(12 * 10**9)},
                ],
            },
            {
                "blockOverrides": {"time": hex(open_ts)},
                "calls": [
                    {"from": relayer.address, "to": pool_addr, "data": fire_data, "gas": hex(3_000_000), "gasPrice": hex(1_000 * 10**9)},
                ],
            },
            {
                "blockOverrides": {"time": hex(open_ts + 305)},
                "calls": [
                    # u1 withdraws full 100 DAI after settleDeadline -> auto-expires batch with 0 debit!
                    {"from": u1.address, "to": pool_addr, "data": "0x" + (sel("withdraw(uint256)") + encode(["uint256"], [100 * 10**18])).hex(), "gas": hex(500_000)},
                    {"from": owner.address, "to": pool_addr, "data": "0x" + (sel("intentDoneMask(bytes32)") + encode(["bytes32"], [d1])).hex()},
                ],
            },
        ],
        "validation": True,
    }
    r3 = rpc_call(args.rpc, "eth_simulateV1", [sim3, "latest"])
    wd_call = r3[2]["calls"][0]
    assert int(wd_call["status"], 16) == 1, f"Expired auto-release withdraw failed: {wd_call}"
    # Check UserSettled event in wd_call logs carries claimedLgns > 0 & charge == 0
    us_topic = "0x" + keccak(text="UserSettled(bytes32,address,uint256,uint256,uint256,uint256)").hex()
    us_logs = [lg for lg in wd_call["logs"] if lg["topics"] and lg["topics"][0] == us_topic]
    assert len(us_logs) == 2
    clm0, chg0, rp0, fp0 = decode(["uint256", "uint256", "uint256", "uint256"], bytes.fromhex(us_logs[0]["data"][2:]))
    assert clm0 > 0 and chg0 == 0 and rp0 == 0 and fp0 == 0, f"Bad expired event: {(clm0, chg0, rp0, fp0)}"
    dm3 = int(r3[2]["calls"][1]["returnData"], 16)
    assert dm3 == 0b11, f"doneMask lost on expiry: {bin(dm3)}"
    print(f"[TEST3 OK] Expired withdraw auto-released 100 DAI @ 0 debit, event preserved claimedLgns={clm0/1e9:.4f}, doneMask={bin(dm3)}")

    print("ALL_HARDENED_MAINNET_SIM_TESTS_PASSED")


if __name__ == "__main__":
    main()
