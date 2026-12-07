"""GlgnsInstantMM 本地全链路单元测试（py-evm 内存链）。
验证：
  1. 卖出 gLGNS：精准扣 1.00% DAI 手续费直达 FEE_TO，99.00% DAI 秒到卖家，合约零余额留存；
  2. 买入 gLGNS：精准扣 1.00% DAI 手续费直达 FEE_TO，99.00% DAI 换得 gLGNS 秒到买家，合约零余额留存；
  3. 滑点保护（minNetDaiOut / minGlgnsOut）触发时原子回滚，用户资产 0 损失；
  4. 过期 deadline 拦截、0 金额拦截、构造零地址/同币拦截；
  5. 累计统计（getStats）与 InstantTrade 事件完全精确。
"""
import json
import subprocess
import sys
from pathlib import Path

from eth_tester import EthereumTester, PyEVMBackend
from eth_tester.exceptions import TransactionFailed
from web3 import Web3
from web3.exceptions import ContractLogicError

MOCK_SOL = r"""
// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

contract MockERC20 {
    string public symbol;
    uint8 public decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    constructor(string memory sym) { symbol = sym; }
    function mint(address to, uint256 amt) external { balanceOf[to] += amt; }
    function approve(address spender, uint256 amt) external returns (bool) {
        allowance[msg.sender][spender] = amt;
        return true;
    }
    function transfer(address to, uint256 amt) external returns (bool) {
        return _move(msg.sender, to, amt);
    }
    function transferFrom(address from, address to, uint256 amt) external returns (bool) {
        uint256 a = allowance[from][msg.sender];
        require(a >= amt, "ALLOW");
        if (a != type(uint256).max) allowance[from][msg.sender] = a - amt;
        return _move(from, to, amt);
    }
    function _move(address from, address to, uint256 amt) internal returns (bool) {
        require(balanceOf[from] >= amt, "BAL");
        balanceOf[from] -= amt;
        balanceOf[to] += amt;
        return true;
    }
}

contract MockV2Router {
    MockERC20 public immutable GLGNS;
    MockERC20 public immutable DAI;
    uint256 public rDai;
    uint256 public rGlgns;

    constructor(address glgns_, address dai_, uint256 rDai_, uint256 rGlgns_) {
        GLGNS = MockERC20(glgns_);
        DAI = MockERC20(dai_);
        rDai = rDai_;
        rGlgns = rGlgns_;
    }

    function swapExactTokensForTokensSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external {
        require(block.timestamp <= deadline, "ROUTER_EXPIRED");
        require(path.length == 2, "PATH");
        if (path[0] == address(GLGNS) && path[1] == address(DAI)) {
            require(GLGNS.transferFrom(msg.sender, address(this), amountIn), "TF_G");
            uint256 inWithFee = amountIn * 997;
            uint256 out = (inWithFee * rDai) / (rGlgns * 1000 + inWithFee);
            require(out >= amountOutMin, "INSUFF_DAI");
            rGlgns += amountIn;
            rDai -= out;
            DAI.mint(to, out);
        } else if (path[0] == address(DAI) && path[1] == address(GLGNS)) {
            require(DAI.transferFrom(msg.sender, address(this), amountIn), "TF_D");
            uint256 inWithFee = amountIn * 997;
            uint256 out = (inWithFee * rGlgns) / (rDai * 1000 + inWithFee);
            require(out >= amountOutMin, "INSUFF_G");
            rDai += amountIn;
            rGlgns -= out;
            GLGNS.mint(to, out);
        } else {
            revert("BAD_PATH");
        }
    }
}
"""


def compile_sol(solc_bin: str, sources: dict):
    std = {
        "language": "Solidity",
        "sources": {k: {"content": v} for k, v in sources.items()},
        "settings": {
            "optimizer": {"enabled": True, "runs": 200},
            "evmVersion": "paris",
            "outputSelection": {"*": {"*": ["abi", "evm.bytecode.object"]}},
        },
    }
    p = subprocess.run([solc_bin, "--standard-json"], input=json.dumps(std), text=True, capture_output=True, check=True)
    out = json.loads(p.stdout)
    for e in out.get("errors") or []:
        if e.get("severity") == "error":
            raise RuntimeError(e.get("formattedMessage"))
    res = {}
    for fname, mp in out["contracts"].items():
        for cname, data in mp.items():
            res[cname] = {"abi": data["abi"], "bytecode": "0x" + data["evm"]["bytecode"]["object"]}
    return res


def main():
    solc_bin = sys.argv[1] if len(sys.argv) > 1 else "/root/.solcx/solc-v0.8.26"
    src_path = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parents[1] / "GlgnsInstantMM.sol"
    art = compile_sol(solc_bin, {"Mock.sol": MOCK_SOL, "GlgnsInstantMM.sol": src_path.read_text(encoding="utf-8")})

    w3 = Web3(Web3.EthereumTesterProvider(EthereumTester(PyEVMBackend())))
    DEPLOYER, SELLER, BUYER, FEE_TO = w3.eth.accounts[:4]
    REVERT = (ContractLogicError, TransactionFailed)
    E = 10**18

    def deploy(name, *args):
        c = w3.eth.contract(abi=art[name]["abi"], bytecode=art[name]["bytecode"])
        tx = c.constructor(*args).transact({"from": DEPLOYER})
        rec = w3.eth.wait_for_transaction_receipt(tx)
        return w3.eth.contract(address=rec.contractAddress, abi=art[name]["abi"])

    glgns = deploy("MockERC20", "gLGNS")
    dai = deploy("MockERC20", "DAI")
    # Pool reserves mirroring live mainnet: 16,800,000 DAI / 200 gLGNS (~84,000 DAI/gLGNS)
    router = deploy("MockV2Router", glgns.address, dai.address, 16_800_000 * E, 200 * E)

    # 1. Constructor guards
    for bad in [
        ("0x" + "0" * 40, dai.address, router.address, FEE_TO),
        (glgns.address, glgns.address, router.address, FEE_TO),
    ]:
        try:
            deploy("GlgnsInstantMM", *bad)
            raise AssertionError("Constructor should have reverted")
        except REVERT:
            pass
    print("[PASS 1] constructor guards")

    mm = deploy("GlgnsInstantMM", glgns.address, dai.address, router.address, FEE_TO)
    assert mm.functions.FEE_BPS().call() == 100
    assert mm.functions.FEE_TO().call() == FEE_TO

    now_ts = w3.eth.get_block("latest")["timestamp"]
    dl = now_ts + 3600

    # 2. Sell 1 gLGNS -> exact 1% DAI fee to FEE_TO, 99% DAI to SELLER, 0 left in contract
    sell_amt = 1 * E
    glgns.functions.mint(SELLER, sell_amt).transact({"from": DEPLOYER})
    glgns.functions.approve(mm.address, sell_amt).transact({"from": SELLER})
    exp_out = (sell_amt * 997 * (16_800_000 * E)) // (200 * E * 1000 + sell_amt * 997)
    exp_fee = (exp_out * 100) // 10_000
    exp_net = exp_out - exp_fee

    rec = w3.eth.wait_for_transaction_receipt(
        mm.functions.sellGlgns(sell_amt, exp_net, dl).transact({"from": SELLER})
    )
    assert dai.functions.balanceOf(FEE_TO).call() == exp_fee
    assert dai.functions.balanceOf(SELLER).call() == exp_net
    assert dai.functions.balanceOf(mm.address).call() == 0
    assert glgns.functions.balanceOf(mm.address).call() == 0
    ev = mm.events.InstantTrade().process_receipt(rec)[0]["args"]
    assert ev["trader"] == SELLER and ev["isBuy"] is False and ev["glgnsAmt"] == sell_amt and ev["feeDai"] == exp_fee
    print(f"[PASS 2] sell 1 gLGNS: net={exp_net/E:,.2f} DAI, fee(1%)={exp_fee/E:,.2f} DAI")

    # 3. Sell slippage guard reverts cleanly
    glgns.functions.mint(SELLER, E // 10).transact({"from": DEPLOYER})
    glgns.functions.approve(mm.address, E // 10).transact({"from": SELLER})
    try:
        mm.functions.sellGlgns(E // 10, 999_999 * E, dl).transact({"from": SELLER})
        raise AssertionError("Should revert SLIPPAGE")
    except REVERT:
        pass
    assert glgns.functions.balanceOf(SELLER).call() == E // 10
    print("[PASS 3] sell slippage revert preserves funds")

    # 4. Buy with 100,000 DAI -> exact 1,000 DAI (1%) fee to FEE_TO, 99,000 DAI swapped to gLGNS -> BUYER
    buy_dai = 100_000 * E
    dai.functions.mint(BUYER, buy_dai).transact({"from": DEPLOYER})
    dai.functions.approve(mm.address, buy_dai).transact({"from": BUYER})
    fee_before = dai.functions.balanceOf(FEE_TO).call()
    r_d0 = router.functions.rDai().call()
    r_g0 = router.functions.rGlgns().call()
    exp_buy_fee = (buy_dai * 100) // 10_000
    assert exp_buy_fee == 1_000 * E
    swap_dai = buy_dai - exp_buy_fee
    exp_g_out = (swap_dai * 997 * r_g0) // (r_d0 * 1000 + swap_dai * 997)

    rec2 = w3.eth.wait_for_transaction_receipt(
        mm.functions.buyGlgns(buy_dai, exp_g_out, dl).transact({"from": BUYER})
    )
    assert dai.functions.balanceOf(FEE_TO).call() - fee_before == exp_buy_fee
    assert glgns.functions.balanceOf(BUYER).call() == exp_g_out
    assert dai.functions.balanceOf(BUYER).call() == 0
    assert dai.functions.balanceOf(mm.address).call() == 0
    assert glgns.functions.balanceOf(mm.address).call() == 0
    ev2 = mm.events.InstantTrade().process_receipt(rec2)[0]["args"]
    assert ev2["trader"] == BUYER and ev2["isBuy"] is True and ev2["glgnsAmt"] == exp_g_out and ev2["feeDai"] == exp_buy_fee
    print(f"[PASS 4] buy 100,000 DAI: got={exp_g_out/E:.6f} gLGNS, fee(1%)={exp_buy_fee/E:,.2f} DAI")

    # 5. Buy slippage guard reverts cleanly
    dai.functions.mint(BUYER, 1000 * E).transact({"from": DEPLOYER})
    dai.functions.approve(mm.address, 1000 * E).transact({"from": BUYER})
    try:
        mm.functions.buyGlgns(1000 * E, 100 * E, dl).transact({"from": BUYER})
        raise AssertionError("Should revert SLIPPAGE")
    except REVERT:
        pass
    assert dai.functions.balanceOf(BUYER).call() == 1000 * E
    print("[PASS 5] buy slippage revert preserves funds")

    # 6. Zero amount & expired deadline guards
    for fn in [
        lambda: mm.functions.sellGlgns(0, 0, dl).transact({"from": SELLER}),
        lambda: mm.functions.buyGlgns(0, 0, dl).transact({"from": BUYER}),
        lambda: mm.functions.sellGlgns(10**14, 0, 1).transact({"from": SELLER}),
        lambda: mm.functions.buyGlgns(10**18, 0, 1).transact({"from": BUYER}),
    ]:
        try:
            fn()
            raise AssertionError("Should revert")
        except REVERT:
            pass
    print("[PASS 6] zero amount & expired deadline guards")

    # 7. Stats accuracy
    buys, sells, g_vol, d_vol, f_tot = mm.functions.getStats().call()
    assert buys == 1 and sells == 1
    assert g_vol == sell_amt + exp_g_out
    assert d_vol == exp_out + buy_dai
    assert f_tot == exp_fee + exp_buy_fee
    print(f"[PASS 7] getStats: buys={buys} sells={sells} gVol={g_vol/E:.4f} dVol={d_vol/E:,.2f} feeTotal={f_tot/E:,.2f}")
    print("✅ ALL 7 GlgnsInstantMM UNIT TEST SUITES PASSED!")


if __name__ == "__main__":
    main()
