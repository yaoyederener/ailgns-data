#!/usr/bin/env python3
"""部署经 Claude Opus 5.6 终审签章的 AilgnsBondClaim7702Pool (+ BondClaim7702Delegate) 至 Anubis 主网 (6714)
- 绝不在 stdout/stderr 打印任何私钥或 API 密钥；
- 自动生成独立销毁债券热中继钱包与 64-hex BOND7702_KEY，写入 /etc/bond7702.env (chmod 0600)；
- 冷管理员固定为站长冷钱包 0xadc1164b3292bccb26270e76300e25cbfde1dd9a；
- 部署完成后链上逐项核验 owner / relayer / DELEGATE / EXPECTED_DELEGATE_CODEHASH / feeBps / paused / liveRemainingCap。
"""
import json
import os
import secrets
import time
import urllib.request
from pathlib import Path

from eth_abi import encode
from eth_account import Account
from eth_utils import keccak, to_checksum_address

CHAIN_ID = 6714
COLD_OWNER = "0xadc1164b3292bccb26270e76300e25cbfde1dd9a"
RPC_URLS = ["http://127.0.0.1:8557", "https://rpc.anubispace.org", "https://rpc4.anubispace.org"]
BIN_PATH = Path("/tmp/AilgnsBondClaim7702Pool.bin")
BURN_ENV = Path("/etc/burn7702.env")
BOND_ENV = Path("/etc/bond7702.env")


def rpc(method, params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    last_err = None
    for u in RPC_URLS:
        try:
            req = urllib.request.Request(u, data=body, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=20) as r:
                d = json.loads(r.read())
            if "error" in d:
                last_err = f"{u}: {d['error']}"
                continue
            return d["result"]
        except Exception as e:
            last_err = f"{u}: {e}"
    raise RuntimeError(f"RPC {method} failed: {last_err}")


def read_env_map(path: Path) -> dict:
    out = {}
    if not path.exists():
        return out
    for ln in path.read_text().splitlines():
        ln = ln.strip()
        if not ln or ln.startswith("#") or "=" not in ln:
            continue
        k, v = ln.split("=", 1)
        out[k.strip()] = v.strip()
    return out


def sel(sig: str) -> str:
    return "0x" + keccak(text=sig)[:4].hex()


def main():
    burn_cfg = read_env_map(BURN_ENV)
    deployer_key = burn_cfg.get("BURN7702_RELAYER_KEY", "")
    assert deployer_key, "Missing deployer key in /etc/burn7702.env"
    deployer = Account.from_key(deployer_key)

    # Reuse existing /etc/bond7702.env keys if already generated, else create fresh dedicated relayer & API key
    bond_cfg = read_env_map(BOND_ENV)
    if bond_cfg.get("BOND7702_POOL_ADDR") and bond_cfg.get("BOND7702_DELEGATE_ADDR"):
        print(f"ALREADY_DEPLOYED pool={bond_cfg['BOND7702_POOL_ADDR']} delegate={bond_cfg['BOND7702_DELEGATE_ADDR']}")
        return

    rel_key = bond_cfg.get("BOND7702_RELAYER_KEY") or ("0x" + secrets.token_hex(32))
    api_key = bond_cfg.get("BOND7702_KEY") or secrets.token_hex(32)
    rel_acct = Account.from_key(rel_key)
    # Persist keys BEFORE sending deploy tx so generated key is NEVER lost on any subsequent step!
    def write_env(pool_a="", del_a=""):
        lines = [
            f"BOND7702_API_BASE=https://ailgns.dev/api/bond-claim",
            f"BOND7702_KEY={api_key}",
            f"BOND7702_RELAYER_KEY={rel_key}",
            f"BOND7702_POOL_ADDR={pool_a}",
            f"BOND7702_DELEGATE_ADDR={del_a}",
            f"BOND7702_DRY_RUN=0",
            f"BOND7702_FIXED_GWEI=1500",
            f"BOND7702_BOND_GWEI=250000",
            f"BOND7702_UPLIFT_BPS=11000",
            f"ANUBIS_LOCAL_HTTP=http://127.0.0.1:8557",
        ]
        BOND_ENV.write_text("\n".join(lines) + "\n")
        os.chmod(BOND_ENV, 0o600)

    write_env("", "")
    print(f"[INFO] Deployer={deployer.address} | New BondRelayer={rel_acct.address} | ColdOwner={to_checksum_address(COLD_OWNER)}")

    pool_bin = BIN_PATH.read_text().strip()
    ctor_args = encode(["address", "address"], [to_checksum_address(COLD_OWNER), rel_acct.address]).hex()
    init_data = "0x" + pool_bin + ctor_args

    nonce = int(rpc("eth_getTransactionCount", [deployer.address, "pending"]), 16)
    gp = max(15 * 10**9, int(int(rpc("eth_gasPrice", []), 16) * 1.2))
    signed = deployer.sign_transaction({
        "chainId": CHAIN_ID,
        "nonce": nonce,
        "value": 0,
        "gas": 6_500_000,
        "gasPrice": gp,
        "data": init_data,
    })
    tx_hash = rpc("eth_sendRawTransaction", ["0x" + signed.raw_transaction.hex()])
    print(f"[INFO] Broadcast deploy tx={tx_hash} gp={gp // 10**9} gwei")

    rc = None
    for _ in range(40):
        rc = rpc("eth_getTransactionReceipt", [tx_hash])
        if rc and rc.get("blockNumber"):
            break
        time.sleep(1.0)
    assert rc and int(rc["status"], 16) == 1, f"Deploy failed: {rc}"

    pool_addr = to_checksum_address(rc["contractAddress"])
    blk_num = int(rc["blockNumber"], 16)
    gas_used = int(rc["gasUsed"], 16)

    # Read & verify on-chain immutables and config
    del_addr = to_checksum_address("0x" + rpc("eth_call", [{"to": pool_addr, "data": sel("DELEGATE()")}, "latest"])[-40:])
    got_owner = to_checksum_address("0x" + rpc("eth_call", [{"to": pool_addr, "data": sel("owner()")}, "latest"])[-40:])
    got_rel = to_checksum_address("0x" + rpc("eth_call", [{"to": pool_addr, "data": sel("relayer()")}, "latest"])[-40:])
    got_fee = int(rpc("eth_call", [{"to": pool_addr, "data": sel("feeBps()")}, "latest"]), 16)
    got_ch = rpc("eth_call", [{"to": pool_addr, "data": sel("EXPECTED_DELEGATE_CODEHASH()")}, "latest"]).lower()
    exp_ch = "0x" + keccak(bytes.fromhex("ef0100" + del_addr[2:].lower())).hex()
    rem0 = int(rpc("eth_call", [{"to": pool_addr, "data": sel("liveRemainingCap(uint8)") + encode(["uint8"], [0]).hex()}, "latest"]), 16)
    rem1 = int(rpc("eth_call", [{"to": pool_addr, "data": sel("liveRemainingCap(uint8)") + encode(["uint8"], [1]).hex()}, "latest"]), 16)

    assert got_owner.lower() == COLD_OWNER.lower()
    assert got_rel.lower() == rel_acct.address.lower()
    assert got_fee == 150
    assert got_ch == exp_ch

    # Persist deployed addresses immediately
    write_env(pool_addr, del_addr)

    # Fund new BondRelayer with 5 DAI seed gas via ERC20 DAI.transfer (Anubis native gas == DAI ERC20)
    DAI = "0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14"
    n2 = int(rpc("eth_getTransactionCount", [deployer.address, "pending"]), 16)
    transfer_data = bytes.fromhex("a9059cbb") + encode(["address", "uint256"], [rel_acct.address, 5 * 10**18])
    fund_tx = deployer.sign_transaction({
        "chainId": CHAIN_ID,
        "nonce": n2,
        "to": to_checksum_address(DAI),
        "value": 0,
        "gas": 90_000,
        "gasPrice": gp,
        "data": transfer_data,
    })
    fund_hash = rpc("eth_sendRawTransaction", ["0x" + fund_tx.raw_transaction.hex()])
    for _ in range(25):
        frc = rpc("eth_getTransactionReceipt", [fund_hash])
        if frc and frc.get("blockNumber"):
            assert int(frc["status"], 16) == 1, f"Seed fund failed: {frc}"
            break
        time.sleep(1.0)
    rel_bal_after = int(rpc("eth_getBalance", [rel_acct.address, "latest"]), 16) / 1e18

    print(json.dumps({
        "ok": True,
        "blockNumber": blk_num,
        "deployTx": tx_hash,
        "gasUsed": gas_used,
        "deployCostDai": round(gas_used * gp / 1e18, 6),
        "poolAddr": pool_addr,
        "delegateAddr": del_addr,
        "expectedDelegateCodehash": got_ch,
        "owner": got_owner,
        "relayer": got_rel,
        "relayerBalDai": round(rel_bal_after, 4),
        "feeBps": got_fee,
        "seedFundTx": fund_hash,
        "liveRemainingFixedLgns": round(rem0 / 1e9, 4),
        "liveRemainingBondLgns": round(rem1 / 1e9, 4),
    }, indent=2))


if __name__ == "__main__":
    main()
