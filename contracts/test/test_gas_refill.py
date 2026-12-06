#!/usr/bin/env python3
"""Unit tests for AilgnsGasRefill.sol using py-evm (eth-tester + web3)."""
import json
import subprocess
from pathlib import Path
from web3 import Web3
from web3.providers.eth_tester import EthereumTesterProvider
from eth_tester import EthereumTester, PyEVMBackend

SOLC = "/root/.solcx/solc-v0.8.26"
E18 = 10**18

MOCK_ERC20 = """// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

contract MockDAI {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 v) external {
        balanceOf[to] += v;
    }

    function burn(address from, uint256 v) external {
        require(balanceOf[from] >= v, "BAL");
        balanceOf[from] -= v;
    }

    function approve(address sp, uint256 v) external returns (bool) {
        allowance[msg.sender][sp] = v;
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
"""


def compile_src(sol_path: Path):
    src = sol_path.read_text(encoding="utf-8")
    std_in = {
        "language": "Solidity",
        "sources": {
            "AilgnsGasRefill.sol": {"content": src},
            "MockDAI.sol": {"content": MOCK_ERC20},
        },
        "settings": {
            "optimizer": {"enabled": True, "runs": 200},
            "evmVersion": "paris",
            "outputSelection": {"*": {"*": ["abi", "evm.bytecode.object"]}},
        },
    }
    res = subprocess.run([SOLC, "--standard-json"], input=json.dumps(std_in), text=True, capture_output=True, check=True)
    out = json.loads(res.stdout)
    errs = [e for e in out.get("errors", []) if e.get("severity") == "error"]
    if errs:
        raise RuntimeError(json.dumps(errs, indent=2))
    refill = out["contracts"]["AilgnsGasRefill.sol"]["AilgnsGasRefill"]
    dai = out["contracts"]["MockDAI.sol"]["MockDAI"]
    return refill, dai


def expect_revert(fn, needle: str):
    try:
        fn()
    except Exception as e:
        msg = str(e)
        assert needle in msg, f"Expected '{needle}' in revert, got: {msg}"
        return
    raise AssertionError(f"Expected revert containing '{needle}', but succeeded")


def run_tests(sol_path: Path):
    refill_art, dai_art = compile_src(sol_path)
    tester = EthereumTester(backend=PyEVMBackend())
    w3 = Web3(EthereumTesterProvider(tester))
    accts = w3.eth.accounts
    deployer, source, split_k, matcher_k, regbot_k, attacker = accts[:6]

    def deploy(art, *args):
        c = w3.eth.contract(abi=art["abi"], bytecode=art["evm"]["bytecode"]["object"])
        txh = c.constructor(*args).transact({"from": deployer, "gas": 4_000_000})
        rc = w3.eth.wait_for_transaction_receipt(txh)
        assert rc.status == 1
        return w3.eth.contract(address=rc.contractAddress, abi=art["abi"])

    dai = deploy(dai_art)
    refill = deploy(refill_art, dai.address, source, split_k, matcher_k, regbot_k)

    # 1. Verify immutables
    assert refill.functions.DAI().call() == dai.address
    assert refill.functions.SOURCE().call() == source
    assert refill.functions.SPLIT_KEEPER().call() == split_k
    assert refill.functions.MATCHER_KEEPER().call() == matcher_k
    assert refill.functions.REGBOT_KEEPER().call() == regbot_k
    assert refill.functions.DAILY_CAP().call() == 150 * E18
    print("✓ 1. Immutables & constants verified")

    # 2. Mint 500 DAI to source, NO allowance yet -> revert NO_ALLOWANCE
    dai.functions.mint(source, 500 * E18).transact({"from": deployer})
    dai.functions.mint(split_k, 9 * E18).transact({"from": deployer})
    expect_revert(lambda: refill.functions.refill(split_k).transact({"from": split_k}), "NO_ALLOWANCE")
    assert refill.functions.canRefill(split_k).call()[0] is False
    print("✓ 2. Reverts cleanly with NO_ALLOWANCE when unapproved")

    # 3. Approve 1000 DAI from source
    dai.functions.approve(refill.address, 1000 * E18).transact({"from": source})

    # 4. Attacker cannot call refill even for a whitelisted target
    expect_revert(lambda: refill.functions.refill(split_k).transact({"from": attacker}), "NOT_ALLOWED")
    # Keeper cannot refill a non-whitelisted target (attacker)
    expect_revert(lambda: refill.functions.refill(attacker).transact({"from": split_k}), "NOT_WHITELISTED")
    # Source itself cannot refill non-whitelisted target either!
    expect_revert(lambda: refill.functions.refill(attacker).transact({"from": source}), "NOT_WHITELISTED")
    print("✓ 3. Whitelist & caller restrictions enforced (attacker blocked both ways)")

    # 5. Split keeper has 9 DAI (< 10) -> refills exact 21 DAI to reach 30 DAI
    ok, amt, cur, mn, tgt = refill.functions.canRefill(split_k).call()
    assert (ok, amt, cur, mn, tgt) == (True, 21 * E18, 9 * E18, 10 * E18, 30 * E18)
    txh = refill.functions.refill(split_k).transact({"from": split_k})
    rc = w3.eth.wait_for_transaction_receipt(txh)
    assert rc.status == 1
    assert dai.functions.balanceOf(split_k).call() == 30 * E18
    assert dai.functions.balanceOf(source).call() == 479 * E18
    assert dai.functions.allowance(source, refill.address).call() == 979 * E18
    # Calling again while at 30 DAI must revert BAL_SUFFICIENT
    expect_revert(lambda: refill.functions.refill(split_k).transact({"from": split_k}), "BAL_SUFFICIENT")
    print("✓ 4. SPLIT_KEEPER exact top-up (9 -> 30 DAI) & BAL_SUFFICIENT guard verified")

    # 6. Cross-refill: SPLIT_KEEPER refills MATCHER_KEEPER (0 -> 30) & REGBOT_KEEPER (4 -> 20)
    dai.functions.mint(regbot_k, 4 * E18).transact({"from": deployer})
    refill.functions.refill(matcher_k).transact({"from": split_k})
    assert dai.functions.balanceOf(matcher_k).call() == 30 * E18
    refill.functions.refill(regbot_k).transact({"from": source})
    assert dai.functions.balanceOf(regbot_k).call() == 20 * E18
    # getStatus single-call check: todayUsed = 21 + 30 + 16 = 67 DAI
    st = tuple(refill.functions.getStatus().call())
    assert st == (433 * E18, 933 * E18, 67 * E18, 150 * E18, 30 * E18, 30 * E18, 20 * E18, 67 * E18), f"got {st}"
    print("✓ 5. Cross-refill for MATCHER & REGBOT + getStatus() verified")

    # 7. Daily cap enforcement (150 DAI/day): todayUsed = 67, remaining = 83
    # Drain split_k 3 times (30 + 30 + 23 = 83) -> 3rd refill should cap at 23 DAI, 4th reverts DAILY_CAP_EXCEEDED
    for expected_gain in (30 * E18, 30 * E18, 23 * E18):
        b = dai.functions.balanceOf(split_k).call()
        dai.functions.burn(split_k, b).transact({"from": deployer})
        refill.functions.refill(split_k).transact({"from": split_k})
        assert dai.functions.balanceOf(split_k).call() == expected_gain
    # Now todayUsed == 150 DAI -> burn split_k and verify revert
    dai.functions.burn(split_k, 23 * E18).transact({"from": deployer})
    expect_revert(lambda: refill.functions.refill(split_k).transact({"from": split_k}), "DAILY_CAP_EXCEEDED")
    assert refill.functions.canRefill(split_k).call()[0] is False
    print("✓ 6. 150 DAI/day global hard cap enforced cleanly")

    # 8. Next UTC day resets daily cap
    tester.time_travel(w3.eth.get_block("latest")["timestamp"] + 86401)
    tester.mine_block()
    refill.functions.refill(split_k).transact({"from": split_k})
    assert dai.functions.balanceOf(split_k).call() == 30 * E18
    print("✓ 7. Daily cap resets cleanly on next day")

    # 9. SOURCE_RESERVE (10 DAI) protection: drain source down to 18 DAI -> only 8 DAI can be pulled, leaving 10 DAI
    src_b = dai.functions.balanceOf(source).call()
    dai.functions.burn(source, src_b - 18 * E18).transact({"from": deployer})
    dai.functions.burn(matcher_k, 30 * E18).transact({"from": deployer})
    ok, amt, _, _, _ = refill.functions.canRefill(matcher_k).call()
    assert (ok, amt) == (True, 8 * E18)
    refill.functions.refill(matcher_k).transact({"from": matcher_k})
    assert dai.functions.balanceOf(matcher_k).call() == 8 * E18
    assert dai.functions.balanceOf(source).call() == 10 * E18
    # Now source is at exactly 10 DAI -> further refill reverts SOURCE_LOW
    expect_revert(lambda: refill.functions.refill(matcher_k).transact({"from": matcher_k}), "SOURCE_LOW")
    print("✓ 8. SOURCE_RESERVE (10 DAI) always preserved in Google wallet")

    # 10. Revoking allowance (approve 0) immediately stops all refills
    dai.functions.mint(source, 200 * E18).transact({"from": deployer})
    dai.functions.approve(refill.address, 0).transact({"from": source})
    expect_revert(lambda: refill.functions.refill(matcher_k).transact({"from": matcher_k}), "NO_ALLOWANCE")
    print("✓ 9. Instant revoke (approve 0) blocks refills immediately")

    # 11. Partial finite allowance capping (e.g., 12 DAI allowance left -> pulls 12 DAI cleanly)
    dai.functions.approve(refill.address, 12 * E18).transact({"from": source})
    refill.functions.refill(matcher_k).transact({"from": matcher_k})
    assert dai.functions.balanceOf(matcher_k).call() == 20 * E18
    assert dai.functions.allowance(source, refill.address).call() == 0
    print("✓ 10. Finite allowance exact cap verified")

    print("\nALL 10 AilgnsGasRefill TESTS PASSED ✅")


if __name__ == "__main__":
    run_tests(Path(__file__).resolve().parent.parent / "AilgnsGasRefill.sol")
