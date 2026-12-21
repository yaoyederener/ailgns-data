#!/usr/bin/env python3
"""AilgnsCnhGaleSweeperV2.sol 全量正反攻防测试套件：
  Part A: 本地 py-evm (eth-tester + web3) 全分支正反用例、V1 跨版本防重、日中调限额与恶意桥攻防；
  Part B: Anubis 主网真实 RPC (eth_simulateV1) 对真实 DAI、真实 GaleBridge 与真实 V1 合约 (0x0188...ba54) 的端到端链上模拟！
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

from eth_tester import EthereumTester, PyEVMBackend
from web3 import Web3
from web3.providers.eth_tester import EthereumTesterProvider

SOLC = os.environ.get("SOLC_BIN") or str(Path.home() / ".solcx" / "solc-v0.8.26")
E18 = 10**18

FIXED_MEMO_BSC = "56,0xcf5b28fe4d4110d0600bd94ab96c2461986ec2ac,0x55d398326f99059ff775485246999027b3197955"
FIXED_MEMO_POLYGON = "137,0xcf5b28fe4d4110d0600bd94ab96c2461986ec2ac,0xc2132d05d31c914a87c6611c10748aeb04b58e8f"

REAL_ANUBIS_RPC = "https://rpc2.anubispace.org"
REAL_DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14"
REAL_TREASURY = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"
REAL_GALE = "0xd1a5c8492ed1773ca0f1a97abad71afb122a750a"
REAL_LEGACY_V1 = "0x0188cb88025571652853c847f6db7bddf4abba54"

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

contract MockLegacySweeper {
    mapping(bytes32 => bool) public sweptOrder;

    function markSwept(bytes32 oid) external {
        sweptOrder[oid] = true;
    }
}

contract BadLegacyContract {
    function ping() external pure returns (uint256) {
        return 1;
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
            "AilgnsCnhGaleSweeperV2.sol": {"content": src},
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
    sweeper = out["contracts"]["AilgnsCnhGaleSweeperV2.sol"]["AilgnsCnhGaleSweeperV2"]
    dai = out["contracts"]["Mocks.sol"]["MockDAI"]
    bridge = out["contracts"]["Mocks.sol"]["MockGaleBridge"]
    legacy = out["contracts"]["Mocks.sol"]["MockLegacySweeper"]
    bad_legacy = out["contracts"]["Mocks.sol"]["BadLegacyContract"]
    return sweeper, dai, bridge, legacy, bad_legacy


def expect_revert(fn, needle: str = ""):
    try:
        fn()
    except Exception as e:
        msg = str(e)
        if needle:
            assert needle in msg, f"Expected '{needle}' in revert, got: {msg}"
        return
    raise AssertionError(f"Expected revert containing '{needle}', but succeeded")


def run_pyevm_tests(sol_path: Path):
    sweeper_art, dai_art, bridge_art, legacy_art, bad_legacy_art = compile_all(sol_path)

    # 0. ABI 零管理员提款面核验
    fn_names = sorted(x["name"] for x in sweeper_art["abi"] if x.get("type") == "function")
    forbidden = {"withdraw", "rescue", "sweepTo", "setKeeper", "setTreasury", "setBridge", "setLegacy", "transferOwnership", "upgradeTo"}
    assert not (set(fn_names) & forbidden), f"Unexpected admin function in ABI: {set(fn_names) & forbidden}"
    print(f"✓ 0. ABI zero-admin-withdraw verified: {fn_names}")

    tester = EthereumTester(backend=PyEVMBackend())
    # 固定测试区块起点在 UTC 当日中段，避免跨 00:00 UTC 运行时产生片刻跳日抖动
    cur0 = int(tester.get_block_by_number("latest")["timestamp"])
    mid_day = (cur0 // 86400 + 1) * 86400 + 43200
    tester.time_travel(mid_day)
    tester.mine_block()
    w3 = Web3(EthereumTesterProvider(tester))
    accts = w3.eth.accounts
    deployer, treasury, keeper, attacker, stranger = accts[:5]

    def deploy(art, *args):
        c = w3.eth.contract(abi=art["abi"], bytecode=art["evm"]["bytecode"]["object"])
        txh = c.constructor(*args).transact({"from": deployer, "gas": 4_500_000})
        rc = w3.eth.wait_for_transaction_receipt(txh)
        assert rc.status == 1
        return w3.eth.contract(address=rc.contractAddress, abi=art["abi"])

    dai = deploy(dai_art)
    bridge = deploy(bridge_art)
    legacy = deploy(legacy_art)
    bad_legacy = deploy(bad_legacy_art)

    # 1. Constructor guards (addresses, legacy probe, limits bounds)
    c_cls = w3.eth.contract(abi=sweeper_art["abi"], bytecode=sweeper_art["evm"]["bytecode"]["object"])
    zero = "0x0000000000000000000000000000000000000000"
    expect_revert(lambda: c_cls.constructor(zero, treasury, bridge.address, keeper, legacy.address, 50_000 * E18, 3_000_000 * E18).transact({"from": deployer}), "ZERO_ADDRESS")
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, bridge.address, keeper, zero, 50_000 * E18, 3_000_000 * E18).transact({"from": deployer}), "ZERO_ADDRESS")
    expect_revert(lambda: c_cls.constructor(stranger, treasury, bridge.address, keeper, legacy.address, 50_000 * E18, 3_000_000 * E18).transact({"from": deployer}), "DAI_NOT_CONTRACT")
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, stranger, keeper, legacy.address, 50_000 * E18, 3_000_000 * E18).transact({"from": deployer}), "BRIDGE_NOT_CONTRACT")
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, bridge.address, keeper, stranger, 50_000 * E18, 3_000_000 * E18).transact({"from": deployer}), "LEGACY_NOT_CONTRACT")
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, bridge.address, keeper, bad_legacy.address, 50_000 * E18, 3_000_000 * E18).transact({"from": deployer}))
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, bridge.address, keeper, bridge.address, 50_000 * E18, 3_000_000 * E18).transact({"from": deployer}), "DUP_ADDRESS")
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, bridge.address, keeper, legacy.address, 9 * E18, 3_000_000 * E18).transact({"from": deployer}), "BAD_MAX_SINGLE")
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, bridge.address, keeper, legacy.address, 100_001 * E18, 3_000_000 * E18).transact({"from": deployer}), "BAD_MAX_SINGLE")
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, bridge.address, keeper, legacy.address, 50_000 * E18, 49_999 * E18).transact({"from": deployer}), "BAD_DAILY_CAP")
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, bridge.address, keeper, legacy.address, 50_000 * E18, 10_000_001 * E18).transact({"from": deployer}), "BAD_DAILY_CAP")

    legacy_bad_zero = deploy(legacy_art)
    legacy_bad_zero.functions.markSwept(b"\x00" * 32).transact({"from": deployer})
    expect_revert(lambda: c_cls.constructor(dai.address, treasury, bridge.address, keeper, legacy_bad_zero.address, 50_000 * E18, 3_000_000 * E18).transact({"from": deployer}), "LEGACY_BAD_PROBE")

    sweeper = deploy(sweeper_art, dai.address, treasury, bridge.address, keeper, legacy.address, 50_000 * E18, 3_000_000 * E18)
    assert sweeper.functions.DAI().call() == dai.address
    assert sweeper.functions.TREASURY().call() == treasury
    assert sweeper.functions.GALE_BRIDGE().call() == bridge.address
    assert sweeper.functions.KEEPER().call() == keeper
    assert sweeper.functions.LEGACY_SWEEPER().call() == legacy.address
    assert sweeper.functions.FIXED_MEMO_BSC().call() == FIXED_MEMO_BSC
    assert sweeper.functions.FIXED_MEMO_POLYGON().call() == FIXED_MEMO_POLYGON
    assert sweeper.functions.limits().call() == [50_000 * E18, 3_000_000 * E18, 100_000 * E18, 10_000_000 * E18]
    print("✓ 1. Constructor guards, 5 immutables, legacy probe & finite limits verified")

    # 2. Native & fallback rejection
    expect_revert(lambda: w3.eth.send_transaction({"from": attacker, "to": sweeper.address, "value": 10**15}), "NO_NATIVE")
    expect_revert(lambda: w3.eth.send_transaction({"from": attacker, "to": sweeper.address, "data": "0x12345678"}), "NO_FALLBACK")
    print("✓ 2. receive()/fallback() revert verified")

    # 3. Cross-version V1 replay block!
    dai.functions.mint(treasury, 12_000_000 * E18).transact({"from": deployer})
    dai.functions.approve(sweeper.address, 12_000_000 * E18).transact({"from": treasury})
    oid_v1 = Web3.keccak(text="CNH-20261221-664G#p0")
    legacy.functions.markSwept(oid_v1).transact({"from": deployer})
    assert sweeper.functions.isOrderSwept(oid_v1).call() is True
    assert sweeper.functions.sweptOrder(oid_v1).call() is False
    expect_revert(lambda: sweeper.functions.sweepOrder(oid_v1, 250 * E18, 0).transact({"from": keeper}), "ALREADY_SWEPT_LEGACY")
    print("✓ 3. Cross-version V1 legacy sweptOrder replay hard-blocked")

    # 4. Happy paths (50,000 DAI BSC + 40,000 DAI Polygon + dust resistance + returnToTreasury)
    oid1 = Web3.keccak(text="CNH-20261221-A001#p0")
    oid2 = Web3.keccak(text="CNH-20261221-A001#p1")
    dai.functions.mint(sweeper.address, 1).transact({"from": deployer})  # 1 wei griefing dust attack!
    rc1 = w3.eth.wait_for_transaction_receipt(sweeper.functions.sweepOrder(oid1, 50_000 * E18, 0).transact({"from": keeper}))
    assert rc1.status == 1
    assert bridge.functions.lastMemo().call() == FIXED_MEMO_BSC
    assert dai.functions.balanceOf(sweeper.address).call() == 1
    assert dai.functions.allowance(sweeper.address, bridge.address).call() == 0
    assert sweeper.functions.isOrderSwept(oid1).call() is True
    expect_revert(lambda: sweeper.functions.sweepOrder(oid1, 50_000 * E18, 0).transact({"from": keeper}), "ALREADY_SWEPT")

    rc2 = w3.eth.wait_for_transaction_receipt(sweeper.functions.sweepOrder(oid2, 40_000 * E18, 1).transact({"from": keeper}))
    assert rc2.status == 1
    assert bridge.functions.lastMemo().call() == FIXED_MEMO_POLYGON

    # returnToTreasury only to TREASURY
    expect_revert(lambda: sweeper.functions.returnToTreasury().transact({"from": attacker}), "NOT_ALLOWED")
    t_before = dai.functions.balanceOf(treasury).call()
    rc_ret = w3.eth.wait_for_transaction_receipt(sweeper.functions.returnToTreasury().transact({"from": keeper}))
    assert rc_ret.status == 1
    assert dai.functions.balanceOf(sweeper.address).call() == 0
    assert dai.functions.balanceOf(treasury).call() == t_before + 1
    print("✓ 4. 50k BSC + 40k Polygon happy paths, 1-wei dust resistance & returnToTreasury verified")

    # 5. Treasury-only setLimits, mid-day cap lowering below todayUsed (no underflow & immediate stop), and raising up to 10M
    expect_revert(lambda: sweeper.functions.setLimits(100_000 * E18, 5_000_000 * E18).transact({"from": keeper}), "ONLY_TREASURY")
    expect_revert(lambda: sweeper.functions.setLimits(100_000 * E18, 5_000_000 * E18).transact({"from": attacker}), "ONLY_TREASURY")
    expect_revert(lambda: sweeper.functions.setLimits(100_001 * E18, 5_000_000 * E18).transact({"from": treasury}), "BAD_MAX_SINGLE")
    expect_revert(lambda: sweeper.functions.setLimits(50_000 * E18, 10_000_001 * E18).transact({"from": treasury}), "BAD_DAILY_CAP")
    expect_revert(lambda: sweeper.functions.setLimits(50_000 * E18, 0).transact({"from": treasury}), "BAD_DAILY_CAP")

    # Already used 90,000 DAI today -> lower dailyCap to 60,000 DAI!
    sweeper.functions.setLimits(20_000 * E18, 60_000 * E18).transact({"from": treasury})
    st = sweeper.functions.status().call()
    assert st[3] == 90_000 * E18 and st[4] == 0  # todayRemaining safely clamps to 0 (no underflow!)
    oid3 = Web3.keccak(text="CNH-20261221-A003#p0")
    expect_revert(lambda: sweeper.functions.sweepOrder(oid3, 25_000 * E18, 0).transact({"from": keeper}), "BAD_AMOUNT")
    expect_revert(lambda: sweeper.functions.sweepOrder(oid3, 10_000 * E18, 0).transact({"from": keeper}), "DAILY_CAP_EXCEEDED")

    # Raise dailyCap to 100,000 -> exactly 10,000 DAI remaining today (dailyUsed NOT reset!)
    sweeper.functions.setLimits(100_000 * E18, 100_000 * E18).transact({"from": treasury})
    st2 = sweeper.functions.status().call()
    assert st2[3] == 90_000 * E18 and st2[4] == 10_000 * E18
    expect_revert(lambda: sweeper.functions.sweepOrder(oid3, 10_001 * E18, 0).transact({"from": keeper}), "DAILY_CAP_EXCEEDED")
    rc3 = w3.eth.wait_for_transaction_receipt(sweeper.functions.sweepOrder(oid3, 10_000 * E18, 0).transact({"from": keeper}))
    assert rc3.status == 1

    # Advance to next UTC day -> full 100,000 single slice succeeds!
    cur_ts = w3.eth.get_block("latest")["timestamp"]
    tester.time_travel(cur_ts + 86401)
    tester.mine_block()
    sweeper.functions.setLimits(100_000 * E18, 10_000_000 * E18).transact({"from": treasury})
    oid4 = Web3.keccak(text="CNH-20261222-WHALE#p0")
    rc4 = w3.eth.wait_for_transaction_receipt(sweeper.functions.sweepOrder(oid4, 100_000 * E18, 0).transact({"from": keeper}))
    assert rc4.status == 1
    assert sweeper.functions.status().call()[4] == 9_900_000 * E18
    print("✓ 5. Treasury-only setLimits, mid-day lowering (no underflow), non-reset dailyUsed & UTC next-day 100k slice verified")

    # 6. Pause & malicious bridge (partial pull & reentrancy) & treasury 10 DAI reserve
    sweeper.functions.setPaused(True).transact({"from": treasury})
    oid5 = Web3.keccak(text="CNH-20261222-TEST5#p0")
    expect_revert(lambda: sweeper.functions.sweepOrder(oid5, 100 * E18, 0).transact({"from": keeper}), "PAUSED")
    sweeper.functions.setPaused(False).transact({"from": treasury})

    bridge.functions.setPullShortfall(1).transact({"from": deployer})
    expect_revert(lambda: sweeper.functions.sweepOrder(oid5, 100 * E18, 0).transact({"from": keeper}), "RESIDUAL_BALANCE")
    bridge.functions.setPullShortfall(0).transact({"from": deployer})

    bridge.functions.setReenter(True, sweeper.address, Web3.keccak(text="REENTER")).transact({"from": deployer})
    expect_revert(lambda: sweeper.functions.sweepOrder(oid5, 100 * E18, 0).transact({"from": keeper}), "BRIDGE_DEPOSIT_FAILED")
    bridge.functions.setReenter(False, zero, b"\x00" * 32).transact({"from": deployer})

    rem_bal = dai.functions.balanceOf(treasury).call()
    dai.functions.transfer(stranger, rem_bal - 55 * E18).transact({"from": treasury})
    expect_revert(lambda: sweeper.functions.sweepOrder(oid5, 46 * E18, 0).transact({"from": keeper}), "TREASURY_LOW")
    rc5 = w3.eth.wait_for_transaction_receipt(sweeper.functions.sweepOrder(oid5, 45 * E18, 0).transact({"from": keeper}))
    assert rc5.status == 1
    assert dai.functions.balanceOf(treasury).call() == 10 * E18
    print("✓ 6. Pause, partial-pull conservation, reentrancy & 10 DAI treasury reserve floor verified")

    return sweeper_art


def run_live_anubis_simulate_v1(sweeper_art: dict):
    """在真实 Anubis 主网状态上通过 eth_simulateV1 端到端模拟：
      - 部署 V2 合约绑定真实 V1 (0x0188...ba54)
      - 验证真实 V1 已扫订单 CNH-20261221-664G#p0 在 V2 被硬拒 (ALREADY_SWEPT_LEGACY)
      - 验证 BSC (route=0) 与 Polygon (route=1) 真实调用 GaleBridge 且 memo 100% 匹配
      - 验证 V2 同单重复调用被拒 + setLimits 调低限额后超限被拒
    """
    import rlp

    w3 = Web3()
    fake_keeper = "0x3333333333333333333333333333333333333333"
    fake_deployer = "0x4444444444444444444444444444444444444444"
    c_cls = w3.eth.contract(abi=sweeper_art["abi"], bytecode=sweeper_art["evm"]["bytecode"]["object"])
    deploy_data = c_cls.constructor(
        Web3.to_checksum_address(REAL_DAI),
        Web3.to_checksum_address(REAL_TREASURY),
        Web3.to_checksum_address(REAL_GALE),
        Web3.to_checksum_address(fake_keeper),
        Web3.to_checksum_address(REAL_LEGACY_V1),
        50_000 * E18,
        3_000_000 * E18,
    ).data_in_transaction

    deployed_addr = "0x" + Web3.keccak(rlp.encode([bytes.fromhex(fake_deployer[2:]), 0]))[-20:].hex()
    deployed_cs = Web3.to_checksum_address(deployed_addr)

    # 若实盘时刻 TREASURY 余额暂时低于 100 DAI，在 eth_simulateV1 沙盒首步由 Anubis 真实深池 (LGNS/DAI Pair) 模拟补足 200 DAI，
    # 确保仿真始终以真实 REAL_TREASURY / REAL_DAI / REAL_GALE / REAL_LEGACY_V1 100% 稳定可复现
    dai_donor = "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0"
    dai_fund_treasury_data = "0xa9059cbb" + REAL_TREASURY[2:].rjust(64, "0") + f"{200 * E18:064x}"
    dai_approve_data = "0x095ea7b3" + deployed_addr[2:].rjust(64, "0") + f"{500 * E18:064x}"
    c_inst = w3.eth.contract(address=deployed_cs, abi=sweeper_art["abi"])
    oid_real_v1 = Web3.keccak(text="CNH-20261221-664G#p0")
    oid_bsc = Web3.keccak(text="SIM-LIVE-V2-BSC#p0")
    oid_poly = Web3.keccak(text="SIM-LIVE-V2-POLY#p0")
    oid_after_lower = Web3.keccak(text="SIM-LIVE-V2-CAP#p0")

    call_legacy_replay = c_inst.encode_abi("sweepOrder", args=[oid_real_v1, 20 * E18, 0])
    call_bsc = c_inst.encode_abi("sweepOrder", args=[oid_bsc, 20 * E18, 0])
    call_poly = c_inst.encode_abi("sweepOrder", args=[oid_poly, 20 * E18, 1])
    call_dup = c_inst.encode_abi("sweepOrder", args=[oid_bsc, 20 * E18, 0])
    call_lower_cap = c_inst.encode_abi("setLimits", args=[15 * E18, 30 * E18])
    call_over_cap = c_inst.encode_abi("sweepOrder", args=[oid_after_lower, 15 * E18, 0])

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
                            {"from": dai_donor, "to": REAL_DAI, "data": dai_fund_treasury_data, "gas": hex(150_000)},
                            {"from": fake_deployer, "data": deploy_data, "gas": hex(3_500_000)},
                            {"from": REAL_TREASURY, "to": REAL_DAI, "data": dai_approve_data, "gas": hex(150_000)},
                            {"from": fake_keeper, "to": deployed_addr, "data": call_legacy_replay, "gas": hex(500_000)},
                            {"from": fake_keeper, "to": deployed_addr, "data": call_bsc, "gas": hex(500_000)},
                            {"from": fake_keeper, "to": deployed_addr, "data": call_poly, "gas": hex(500_000)},
                            {"from": fake_keeper, "to": deployed_addr, "data": call_dup, "gas": hex(500_000)},
                            {"from": REAL_TREASURY, "to": deployed_addr, "data": call_lower_cap, "gas": hex(150_000)},
                            {"from": fake_keeper, "to": deployed_addr, "data": call_over_cap, "gas": hex(500_000)},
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
        headers={"content-type": "application/json", "user-agent": "ailgns-sim-v2/1.0"},
    )
    with urllib.request.urlopen(req, timeout=25) as r:
        res = json.loads(r.read().decode())
    if "error" in res:
        raise RuntimeError(f"eth_simulateV1 RPC error: {res['error']}")
    calls = res["result"][0]["calls"]
    assert calls[0]["status"] == "0x1", f"Sim fund treasury failed: {calls[0]}"
    assert calls[1]["status"] == "0x1", f"Deploy V2 failed: {calls[1]}"
    assert calls[2]["status"] == "0x1", f"Approve V2 failed: {calls[2]}"
    assert calls[3]["status"] == "0x0", f"REAL V1 legacy replay MUST revert: {calls[3]}"
    assert calls[4]["status"] == "0x1", f"Live BSC sweepOrder failed: {calls[4]}"
    assert calls[5]["status"] == "0x1", f"Live Polygon sweepOrder failed: {calls[5]}"
    assert calls[6]["status"] == "0x0", f"Duplicate orderId MUST revert: {calls[6]}"
    assert calls[7]["status"] == "0x1", f"Treasury setLimits failed: {calls[7]}"
    assert calls[8]["status"] == "0x0", f"Post-lowering dailyCap MUST block: {calls[8]}"

    t_gale_dep = "0x1cbdf89ba7d7cd8303790e1d0c0dcbc95b421c3d27f4958e058ec003073df946"
    for idx, expected_memo, label in ((4, FIXED_MEMO_BSC, "BSC"), (5, FIXED_MEMO_POLYGON, "Polygon")):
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
        print(f"✓ 7.{idx-3} LIVE Anubis eth_simulateV1 → real GaleBridge ({label}) PASS! gasUsed={gas_used}")
    print("✓ 7.3 LIVE Anubis eth_simulateV1 real V1 order CNH-20261221-664G#p0 replay HARD-BLOCKED!")
    print("✓ 7.4 LIVE Anubis eth_simulateV1 setLimits mid-day lowering & enforcement PASS!")


if __name__ == "__main__":
    sol = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "AilgnsCnhGaleSweeperV2.sol"
    art = run_pyevm_tests(sol)
    run_live_anubis_simulate_v1(art)
    print("\n🎉 ALL AilgnsCnhGaleSweeperV2 TESTS & LIVE ANUBIS eth_simulateV1 PASSED!")
