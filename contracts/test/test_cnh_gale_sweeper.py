#!/usr/bin/env python3
"""AilgnsCnhGaleSweeper.sol 全量正反攻防测试套件：
  Part A: 本地 py-evm (eth-tester + web3) 全分支正反用例与恶意桥合约攻防；
  Part B: Anubis 主网真实 RPC (eth_simulateV1) 对真实 DAI 与真实 GaleBridge 合约的端到端链上模拟！
"""
from __future__ import annotations

import json
import subprocess
import sys
import urllib.request
from pathlib import Path

from eth_tester import EthereumTester, PyEVMBackend
from web3 import Web3
from web3.providers.eth_tester import EthereumTesterProvider

SOLC = "/root/.solcx/solc-v0.8.26"
E18 = 10**18

FIXED_MEMO_BSC = "56,0xcf5b28fe4d4110d0600bd94ab96c2461986ec2ac,0x55d398326f99059ff775485246999027b3197955"
FIXED_MEMO_POLYGON = "137,0xcf5b28fe4d4110d0600bd94ab96c2461986ec2ac,0xc2132d05d31c914a87c6611c10748aeb04b58e8f"

REAL_ANUBIS_RPC = "https://rpc2.anubispace.org"
REAL_DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14"
REAL_TREASURY = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"
REAL_GALE = "0xd1a5c8492ed1773ca0f1a97abad71afb122a750a"

MOCKS_SOL = """// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

contract MockDAI {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 v) external {
        balanceOf[to] += v;
    }

    function approve(address sp, uint256 v) external returns (bool) {
        allowance[msg.sender][sp] = v;
        return true;
    }

    function transfer(address to, uint256 v) external returns (bool) {
        require(balanceOf[msg.sender] >= v, "BAL");
        balanceOf[msg.sender] -= v;
        balanceOf[to] += v;
        return true;
    }

    function transferFrom(address from, address to, uint256 v) external returns (bool) {
        require(balanceOf[from] >= v, "BAL");
        require(allowance[from][msg.sender] >= v, "ALLOW");
        allowance[from][msg.sender] -= v;
        balanceOf[from] -= v;
        balanceOf[to] += v;
        return true;
    }
}

contract MockGaleBridge {
    address public lastToken;
    uint256 public lastAmount;
    string public lastMemo;
    uint256 public pullShortfall;
    bool public tryReenter;
    address public reenterTarget;
    bytes32 public reenterOrderId;

    function setPullShortfall(uint256 v) external {
        pullShortfall = v;
    }

    function setReenter(bool on, address target, bytes32 oid) external {
        tryReenter = on;
        reenterTarget = target;
        reenterOrderId = oid;
    }

    fallback() external {
        require(msg.data.length >= 4 && bytes4(msg.data[:4]) == 0x5f377433, "BAD_SELECTOR");
        (address token, uint256 amount, string memory memo) = abi.decode(msg.data[4:], (address, uint256, string));
        lastToken = token;
        lastAmount = amount;
        lastMemo = memo;
        if (tryReenter) {
            (bool ok, bytes memory ret) = reenterTarget.call(
                abi.encodeWithSignature("sweepOrder(bytes32,uint256,uint8)", reenterOrderId, amount, uint8(0))
            );
            if (!ok) {
                assembly {
                    revert(add(ret, 32), mload(ret))
                }
            }
        }
        uint256 pull = amount > pullShortfall ? amount - pullShortfall : 0;
        if (pull > 0) {
            require(MockDAI(token).transferFrom(msg.sender, address(this), pull), "BRIDGE_PULL");
        }
    }
}
"""


def compile_all(sol_path: Path):
    src = sol_path.read_text(encoding="utf-8")
    std_in = {
        "language": "Solidity",
        "sources": {
            "AilgnsCnhGaleSweeper.sol": {"content": src},
            "Mocks.sol": {"content": MOCKS_SOL},
        },
        "settings": {
            "optimizer": {"enabled": True, "runs": 200},
            "evmVersion": "paris",
            "outputSelection": {"*": {"*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"]}},
        },
    }
    res = subprocess.run([SOLC, "--standard-json"], input=json.dumps(std_in), text=True, capture_output=True, check=True)
    out = json.loads(res.stdout)
    errs = [e for e in out.get("errors", []) if e.get("severity") == "error"]
    if errs:
        raise RuntimeError(json.dumps(errs, indent=2))
    sweeper = out["contracts"]["AilgnsCnhGaleSweeper.sol"]["AilgnsCnhGaleSweeper"]
    dai = out["contracts"]["Mocks.sol"]["MockDAI"]
    bridge = out["contracts"]["Mocks.sol"]["MockGaleBridge"]
    return sweeper, dai, bridge


def expect_revert(fn, needle: str):
    try:
        fn()
    except Exception as e:
        msg = str(e)
        assert needle in msg, f"Expected '{needle}' in revert, got: {msg}"
        return
    raise AssertionError(f"Expected revert containing '{needle}', but succeeded")


def run_pyevm_tests(sol_path: Path):
    sweeper_art, dai_art, bridge_art = compile_all(sol_path)

    # 0. ABI 零管理员提款面核验
    fn_names = sorted(x["name"] for x in sweeper_art["abi"] if x.get("type") == "function")
    forbidden = {"withdraw", "rescue", "sweepTo", "setKeeper", "setTreasury", "setBridge", "transferOwnership", "upgradeTo"}
    assert not (set(fn_names) & forbidden), f"Unexpected admin function in ABI: {set(fn_names) & forbidden}"
    print(f"✓ 0. ABI zero-admin-withdraw verified: {fn_names}")

    tester = EthereumTester(backend=PyEVMBackend())
    w3 = Web3(EthereumTesterProvider(tester))
    accts = w3.eth.accounts
    deployer, treasury, keeper, attacker, stranger = accts[:5]

    def deploy(art, *args):
        c = w3.eth.contract(abi=art["abi"], bytecode=art["evm"]["bytecode"]["object"])
        txh = c.constructor(*args).transact({"from": deployer, "gas": 4_000_000})
        rc = w3.eth.wait_for_transaction_receipt(txh)
        assert rc.status == 1
        return w3.eth.contract(address=rc.contractAddress, abi=art["abi"])

    dai = deploy(dai_art)
    bridge = deploy(bridge_art)

    # 1. Constructor guards
    c_cls = w3.eth.contract(abi=sweeper_art["abi"], bytecode=sweeper_art["evm"]["bytecode"]["object"])
    zero = "0x0000000000000000000000000000000000000000"
    expect_revert(lambda: c_cls.constructor(zero, treasury, bridge.address, keeper).transact({"from": deployer}), "ZERO_ADDRESS")
    expect_revert(lambda: c_cls.constructor(stranger, treasury, bridge.address, keeper).transact({"from": deployer}), "DAI_NOT_CONTRACT")
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, stranger, keeper).transact({"from": deployer}), "BRIDGE_NOT_CONTRACT")
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, bridge.address, treasury).transact({"from": deployer}), "DUP_ADDRESS")

    sweeper = deploy(sweeper_art, dai.address, treasury, bridge.address, keeper)
    assert sweeper.functions.DAI().call() == dai.address
    assert sweeper.functions.TREASURY().call() == treasury
    assert sweeper.functions.GALE_BRIDGE().call() == bridge.address
    assert sweeper.functions.KEEPER().call() == keeper
    assert sweeper.functions.FIXED_MEMO_BSC().call() == FIXED_MEMO_BSC
    assert sweeper.functions.FIXED_MEMO_POLYGON().call() == FIXED_MEMO_POLYGON
    assert sweeper.functions.MIN_SWEEP().call() == 10 * E18
    assert sweeper.functions.MAX_SINGLE().call() == 10_000 * E18
    assert sweeper.functions.DAILY_CAP().call() == 50_000 * E18
    assert sweeper.functions.TREASURY_RESERVE().call() == 10 * E18
    print("✓ 1. Constructor guards, immutables & dual memos verified")

    # 2. Native transfer & fallback rejection
    expect_revert(lambda: w3.eth.send_transaction({"from": attacker, "to": sweeper.address, "value": 10**15}), "NO_NATIVE")
    expect_revert(lambda: w3.eth.send_transaction({"from": attacker, "to": sweeper.address, "data": "0x12345678"}), "NO_FALLBACK")
    print("✓ 2. receive()/fallback() revert verified")

    # 3. Balance / allowance / auth / bounds checks
    dai.functions.mint(treasury, 100_000 * E18).transact({"from": deployer})
    oid1 = Web3.keccak(text="CNH-20261217-0001#p0")
    oid2 = Web3.keccak(text="CNH-20261217-0002#p0")

    expect_revert(lambda: sweeper.functions.sweepOrder(oid1, 100 * E18, 0).transact({"from": attacker}), "NOT_ALLOWED")
    expect_revert(lambda: sweeper.functions.sweepOrder(oid1, 100 * E18, 0).transact({"from": keeper}), "ALLOWANCE_LOW")

    dai.functions.approve(sweeper.address, 60_000 * E18).transact({"from": treasury})

    expect_revert(lambda: sweeper.functions.sweepOrder(b"\x00" * 32, 100 * E18, 0).transact({"from": keeper}), "ZERO_ORDER")
    expect_revert(lambda: sweeper.functions.sweepOrder(oid1, 9 * E18, 0).transact({"from": keeper}), "BAD_AMOUNT")
    expect_revert(lambda: sweeper.functions.sweepOrder(oid1, 10_001 * E18, 0).transact({"from": keeper}), "BAD_AMOUNT")
    expect_revert(lambda: sweeper.functions.sweepOrder(oid1, 100 * E18, 2).transact({"from": keeper}), "BAD_ROUTE")
    print("✓ 3. Auth, allowance & bounds guards verified")

    # 4. Happy path BSC (route=0) & Polygon (route=1) + dust resistance + returnToTreasury
    dai.functions.mint(sweeper.address, 7 * E18).transact({"from": deployer})  # 模拟桥退款或误转入 DAI 不卡死合约
    txh = sweeper.functions.sweepOrder(oid1, 500 * E18, 0).transact({"from": keeper})
    rc = w3.eth.wait_for_transaction_receipt(txh)
    assert rc.status == 1
    assert bridge.functions.lastMemo().call() == FIXED_MEMO_BSC
    assert bridge.functions.lastAmount().call() == 500 * E18
    assert sweeper.functions.sweptOrder(oid1).call() is True
    assert dai.functions.balanceOf(sweeper.address).call() == 7 * E18  # 守恒，未吞也未留存本次资金
    assert dai.functions.allowance(sweeper.address, bridge.address).call() == 0

    # returnToTreasury: 外部攻击者不可调；keeper/treasury 仅能原路退回不可篡改的 TREASURY，且余额清零后不可重复调
    expect_revert(lambda: sweeper.functions.returnToTreasury().transact({"from": attacker}), "NOT_ALLOWED")
    t_bal_before = dai.functions.balanceOf(treasury).call()
    txh_ret = sweeper.functions.returnToTreasury().transact({"from": keeper})
    assert w3.eth.wait_for_transaction_receipt(txh_ret).status == 1
    assert dai.functions.balanceOf(sweeper.address).call() == 0
    assert dai.functions.balanceOf(treasury).call() == t_bal_before + 7 * E18
    expect_revert(lambda: sweeper.functions.returnToTreasury().transact({"from": treasury}), "NO_BALANCE")

    # 重复单号永久拦截
    expect_revert(lambda: sweeper.functions.sweepOrder(oid1, 500 * E18, 0).transact({"from": keeper}), "ALREADY_SWEPT")

    # Polygon 备用通道 (route=1)
    txh2 = sweeper.functions.sweepOrder(oid2, 250 * E18, 1).transact({"from": treasury})
    assert w3.eth.wait_for_transaction_receipt(txh2).status == 1
    assert bridge.functions.lastMemo().call() == FIXED_MEMO_POLYGON
    assert bridge.functions.lastAmount().call() == 250 * E18
    st = sweeper.functions.status().call()
    assert st[0] is False and st[3] == 750 * E18 and st[4] == 49_250 * E18 and st[5] == 750 * E18 and st[6] == 2
    print("✓ 4. BSC & Polygon happy paths, idempotency, dust-resistance & status() verified")

    # 5. Pause control (onlyTreasury)
    expect_revert(lambda: sweeper.functions.setPaused(True).transact({"from": keeper}), "ONLY_TREASURY")
    expect_revert(lambda: sweeper.functions.setPaused(True).transact({"from": attacker}), "ONLY_TREASURY")
    sweeper.functions.setPaused(True).transact({"from": treasury})
    oid3 = Web3.keccak(text="CNH-20261217-0003#p0")
    expect_revert(lambda: sweeper.functions.sweepOrder(oid3, 100 * E18, 0).transact({"from": keeper}), "PAUSED")
    sweeper.functions.setPaused(False).transact({"from": treasury})
    print("✓ 5. Treasury-only emergency pause & resume verified")

    # 6. Malicious bridge (partial pull & reentrancy)
    bridge.functions.setPullShortfall(1 * E18).transact({"from": deployer})
    expect_revert(lambda: sweeper.functions.sweepOrder(oid3, 100 * E18, 0).transact({"from": keeper}), "RESIDUAL_BALANCE")
    bridge.functions.setPullShortfall(0).transact({"from": deployer})

    # Reentrancy test: bridge reverts on reenter -> caught cleanly as BRIDGE_DEPOSIT_FAILED
    bridge.functions.setReenter(True, sweeper.address, Web3.keccak(text="REENTER")).transact({"from": deployer})
    expect_revert(lambda: sweeper.functions.sweepOrder(oid3, 100 * E18, 0).transact({"from": keeper}), "BRIDGE_DEPOSIT_FAILED")
    bridge.functions.setReenter(False, zero, b"\x00" * 32).transact({"from": deployer})
    print("✓ 6. Partial-pull conservation & reentrant-call rejection verified")

    # 7. Daily cap (50,000 DAI) & UTC next-day reset
    for i in range(4):
        oid_k = Web3.keccak(text=f"CNH-CAP-{i}")
        sweeper.functions.sweepOrder(oid_k, 10_000 * E18, 0).transact({"from": keeper})
    # 已用 40,750 DAI，再跨 9,250 DAI 刚好触顶 50,000 DAI
    sweeper.functions.sweepOrder(Web3.keccak(text="CNH-CAP-EXACT"), 9_250 * E18, 0).transact({"from": keeper})
    expect_revert(lambda: sweeper.functions.sweepOrder(Web3.keccak(text="CNH-CAP-OVER"), 10 * E18, 0).transact({"from": keeper}), "DAILY_CAP_EXCEEDED")
    # 时间推进 86400s（次日 UTC）自动恢复额度
    cur_ts = w3.eth.get_block("latest")["timestamp"]
    tester.time_travel(cur_ts + 86401)
    tester.mine_block()
    sweeper.functions.sweepOrder(Web3.keccak(text="CNH-NEXT-DAY"), 100 * E18, 0).transact({"from": keeper})
    print("✓ 7. 50,000 DAI daily cap & UTC midnight reset verified")

    # 8. Treasury 10 DAI Gas reserve floor
    # 排空 treasury 余额至仅剩 55 DAI，则允许跨 45 DAI（留 10），不允许跨 46 DAI（留 9 < 10）
    rem_bal = dai.functions.balanceOf(treasury).call()
    dai.functions.transfer(stranger, rem_bal - 55 * E18).transact({"from": treasury})
    dai.functions.approve(sweeper.address, 1000 * E18).transact({"from": treasury})
    expect_revert(lambda: sweeper.functions.sweepOrder(Web3.keccak(text="CNH-RES-FAIL"), 46 * E18, 0).transact({"from": keeper}), "TREASURY_LOW")
    sweeper.functions.sweepOrder(Web3.keccak(text="CNH-RES-OK"), 45 * E18, 0).transact({"from": keeper})
    assert dai.functions.balanceOf(treasury).call() == 10 * E18
    print("✓ 8. Treasury 10 DAI Gas reserve floor verified")

    return sweeper_art


def run_live_anubis_simulate_v1(sweeper_art: dict):
    """在真实 Anubis 主网状态上通过 eth_simulateV1 端到端模拟部署、授权并调用真实 GaleBridge（BSC + Polygon）。"""
    w3 = Web3()
    fake_keeper = "0x3333333333333333333333333333333333333333"
    fake_deployer = "0x4444444444444444444444444444444444444444"
    c_cls = w3.eth.contract(abi=sweeper_art["abi"], bytecode=sweeper_art["evm"]["bytecode"]["object"])
    deploy_data = c_cls.constructor(
        Web3.to_checksum_address(REAL_DAI),
        Web3.to_checksum_address(REAL_TREASURY),
        Web3.to_checksum_address(REAL_GALE),
        Web3.to_checksum_address(fake_keeper),
    ).data_in_transaction

    # 确定性计算 fake_deployer nonce=0 部署后的合约地址
    import rlp
    deployed_addr = "0x" + Web3.keccak(rlp.encode([bytes.fromhex(fake_deployer[2:]), 0]))[-20:].hex()
    deployed_cs = Web3.to_checksum_address(deployed_addr)

    dai_approve_data = "0x095ea7b3" + deployed_addr[2:].rjust(64, "0") + f"{500 * E18:064x}"
    c_inst = w3.eth.contract(address=deployed_cs, abi=sweeper_art["abi"])
    oid_bsc = Web3.keccak(text="SIM-LIVE-BSC#p0")
    oid_poly = Web3.keccak(text="SIM-LIVE-POLY#p0")
    call_bsc = c_inst.encode_abi("sweepOrder", args=[oid_bsc, 20 * E18, 0])
    call_poly = c_inst.encode_abi("sweepOrder", args=[oid_poly, 20 * E18, 1])
    call_dup = c_inst.encode_abi("sweepOrder", args=[oid_bsc, 20 * E18, 0])

    payload = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "eth_simulateV1",
        "params": [
            {
                "blockStateCalls": [
                    {
                        "stateOverrides": {
                            fake_deployer: {"balance": hex(10 * E18), "nonce": "0x0"},
                            fake_keeper: {"balance": hex(10 * E18)},
                        },
                        "calls": [
                            {"from": fake_deployer, "data": deploy_data, "gas": hex(3_000_000)},
                            {"from": REAL_TREASURY, "to": REAL_DAI, "data": dai_approve_data, "gas": hex(150_000)},
                            {"from": fake_keeper, "to": deployed_addr, "data": call_bsc, "gas": hex(500_000)},
                            {"from": fake_keeper, "to": deployed_addr, "data": call_poly, "gas": hex(500_000)},
                            {"from": fake_keeper, "to": deployed_addr, "data": call_dup, "gas": hex(500_000)},
                        ],
                    }
                ],
                "validation": False,
                "traceTransfers": True,
            },
            "latest",
        ],
    }
    req = urllib.request.Request(
        REAL_ANUBIS_RPC,
        data=json.dumps(payload).encode(),
        headers={"content-type": "application/json", "user-agent": "ailgns-sim/1.0"},
    )
    with urllib.request.urlopen(req, timeout=25) as r:
        res = json.loads(r.read().decode())
    if "error" in res:
        raise RuntimeError(f"eth_simulateV1 RPC error: {res['error']}")
    calls = res["result"][0]["calls"]
    assert calls[0]["status"] == "0x1", f"Deploy failed: {calls[0]}"
    assert calls[1]["status"] == "0x1", f"Approve failed: {calls[1]}"
    assert calls[2]["status"] == "0x1", f"Live BSC sweepOrder failed: {calls[2]}"
    assert calls[3]["status"] == "0x1", f"Live Polygon sweepOrder failed: {calls[3]}"
    assert calls[4]["status"] == "0x0", f"Duplicate orderId should have reverted: {calls[4]}"

    # 校验真实 GaleBridge Deposit 日志里携带的 memo 100% 为硬锁的 BSC / Polygon memo
    t_gale_dep = "0x1cbdf89ba7d7cd8303790e1d0c0dcbc95b421c3d27f4958e058ec003073df946"
    for idx, expected_memo, label in ((2, FIXED_MEMO_BSC, "BSC"), (3, FIXED_MEMO_POLYGON, "Polygon")):
        gale_logs = [
            lg for lg in calls[idx]["logs"]
            if lg["address"].lower() == REAL_GALE and lg["topics"][0].lower() == t_gale_dep
        ]
        assert len(gale_logs) == 1, f"Expected 1 real GaleBridge Deposit log for {label}, got {len(gale_logs)}"
        d_hex = gale_logs[0]["data"][2:]
        memo_len = int(d_hex[128:192], 16)
        got_memo = bytes.fromhex(d_hex[192 : 192 + memo_len * 2]).decode("ascii")
        assert got_memo == expected_memo, f"{label} memo mismatch: {got_memo!r} != {expected_memo!r}"
        gas_used = int(calls[idx]["gasUsed"], 16)
        print(f"✓ 9.{idx-1} LIVE Anubis eth_simulateV1 → real GaleBridge ({label}) PASS! gasUsed={gas_used}, memo={got_memo}")
    print("✓ 9.3 LIVE Anubis eth_simulateV1 duplicate orderId revert PASS!")


if __name__ == "__main__":
    sol = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "AilgnsCnhGaleSweeper.sol"
    art = run_pyevm_tests(sol)
    run_live_anubis_simulate_v1(art)
    print("\n🎉 ALL AilgnsCnhGaleSweeper TESTS & LIVE ANUBIS eth_simulateV1 PASSED!")
