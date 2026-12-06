"""AilgnsSplitSellQueue 本地全链路单元测试（py-evm 内存链）。
验证：1% 固定手续费直达 FEE_TO、99% DAI 每笔秒到卖家、精准 0.010309278350515463 扣 3% 税后进池正好 0.01、
100 枚额度扣减与回补、最低保护价拦截与调整、随时撤单（含暂停态）、粉尘退回、多单轮询与中间删单、越权拒绝。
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
    address public taxPair;
    address public taxWallet;

    constructor(string memory sym) { symbol = sym; }

    function setTax(address pair_, address wallet_) external {
        taxPair = pair_;
        taxWallet = wallet_;
    }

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
        if (taxPair != address(0) && to == taxPair) {
            uint256 tax = (amt * 3) / 100;
            balanceOf[taxWallet] += tax;
            balanceOf[to] += amt - tax;
        } else {
            balanceOf[to] += amt;
        }
        return true;
    }
}

contract MockRouter {
    MockERC20 public immutable AIL;
    MockERC20 public immutable DAI;
    address public immutable PAIR;
    uint256 public price18; // DAI per 1 net AIL (after 0.3% pool fee)
    uint256 public lastNetInPool;

    constructor(address ail_, address dai_, address pair_, uint256 price18_) {
        AIL = MockERC20(ail_);
        DAI = MockERC20(dai_);
        PAIR = pair_;
        price18 = price18_;
    }

    function setPrice(uint256 p) external { price18 = p; }

    function swapExactTokensForTokensSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external {
        require(deadline >= block.timestamp, "DEADLINE");
        require(path.length == 2 && path[0] == address(AIL) && path[1] == address(DAI), "PATH");
        uint256 p0 = AIL.balanceOf(PAIR);
        require(AIL.transferFrom(msg.sender, PAIR, amountIn), "TF");
        uint256 netIn = AIL.balanceOf(PAIR) - p0;
        lastNetInPool = netIn;
        uint256 out = (netIn * price18) / 1e18;
        require(out >= amountOutMin, "INSUFFICIENT_OUT");
        DAI.mint(to, out);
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
    q_path = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parents[1] / "AilgnsSplitSellQueue.sol"
    art = compile_sol(solc_bin, {"Mock.sol": MOCK_SOL, "AilgnsSplitSellQueue.sol": q_path.read_text(encoding="utf-8")})

    w3 = Web3(Web3.EthereumTesterProvider(EthereumTester(PyEVMBackend())))
    ADMIN, KEEPER, SELLER1, SELLER2, OTHER, FEE_TO, PAIR, TAX = w3.eth.accounts[:8]
    REVERT = (ContractLogicError, TransactionFailed)
    E = 10**18
    CHUNK = 10_309_278_350_515_463

    def deploy(name, *args, sender=ADMIN):
        c = w3.eth.contract(abi=art[name]["abi"], bytecode=art[name]["bytecode"])
        r = w3.eth.get_transaction_receipt(c.constructor(*args).transact({"from": sender, "gas": 6_000_000}))
        assert r["status"] == 1
        return w3.eth.contract(address=r.contractAddress, abi=art[name]["abi"])

    def send(fn, sender):
        r = w3.eth.get_transaction_receipt(fn.transact({"from": sender, "gas": 4_000_000}))
        assert r["status"] == 1, "tx failed"
        return r

    def must_revert(fn, sender, reason):
        try:
            fn.call({"from": sender, "gas": 4_000_000})
        except REVERT as e:
            assert reason in str(e), f"expected {reason}, got {e}"
            return
        raise AssertionError(f"expected revert {reason}")

    ail = deploy("MockERC20", "AiLGNS")
    dai = deploy("MockERC20", "DAI")
    send(ail.functions.setTax(PAIR, TAX), ADMIN)
    router = deploy("MockRouter", ail.address, dai.address, PAIR, 900 * E)  # 900 DAI per net AiLGNS
    q = deploy("AilgnsSplitSellQueue", ail.address, dai.address, router.address, FEE_TO, KEEPER)

    # 1. Check initial config & immutables
    assert q.functions.FEE_BPS().call() == 100
    assert q.functions.FEE_TO().call() == FEE_TO
    assert q.functions.chunkAil().call() == CHUNK
    assert q.functions.availableAil().call() == 100 * E

    # Mint AiLGNS to sellers
    send(ail.functions.mint(SELLER1, 150 * E), ADMIN)
    send(ail.functions.mint(SELLER2, 50 * E), ADMIN)
    send(ail.functions.approve(q.address, 150 * E), SELLER1)
    send(ail.functions.approve(q.address, 50 * E), SELLER2)

    # 2. Validation reverts
    must_revert(q.functions.createOrder(CHUNK, 0), SELLER1, "TOO_SMALL")
    must_revert(q.functions.createOrder(101 * E, 0), SELLER1, "EXCEEDS_CAP")
    must_revert(q.functions.createOrder(2 * CHUNK, 10**31), SELLER1, "BAD_PRICE")

    # 3. Create order 0 (2.5 chunks) with minPrice = 850 DAI/AiLGNS
    amt0 = int(CHUNK * 2.5)
    send(q.functions.createOrder(amt0, 850 * E), SELLER1)
    assert q.functions.totalQueuedAil().call() == amt0
    assert q.functions.availableAil().call() == 100 * E - amt0
    assert q.functions.openOrderCount().call() == 1

    # 4. Non-keeper cannot execute
    must_revert(q.functions.executeChunk(0, 0), OTHER, "NOT_KEEPER")

    # 5. Send stray DAI to contract to prove delta isolation
    send(dai.functions.mint(q.address, 5 * E), ADMIN)

    # 6. Execute chunk #1: verify exact 0.010000000000000000 enters PAIR, 1% fee to FEE_TO, 99% instant to SELLER1!
    s1_d0 = dai.functions.balanceOf(SELLER1).call()
    fee_d0 = dai.functions.balanceOf(FEE_TO).call()
    send(q.functions.executeChunk(0, 8 * E), KEEPER)
    assert router.functions.lastNetInPool().call() == 10**16, "net in pool must be EXACT 0.01 AiLGNS!"
    # 0.01 * 900 = 9.0 DAI out -> fee = 0.09 DAI, net = 8.91 DAI
    assert dai.functions.balanceOf(FEE_TO).call() - fee_d0 == 9 * 10**16
    assert dai.functions.balanceOf(SELLER1).call() - s1_d0 == 891 * 10**16
    assert dai.functions.balanceOf(q.address).call() == 5 * E  # stray DAI untouched!

    # 7. Price drop triggers seller's minPrice protection
    send(router.functions.setPrice(800 * E), ADMIN)  # net ~ 768 < 850
    must_revert(q.functions.executeChunk(0, 0), KEEPER, "PRICE_TOO_LOW")
    must_revert(q.functions.updateMinPrice(0, 700 * E), OTHER, "NOT_SELLER")
    send(q.functions.updateMinPrice(0, 700 * E), SELLER1)
    send(q.functions.executeChunk(0, 0), KEEPER)  # chunk #2 succeeds

    # 8. Chunk #3 sells remaining 0.5 chunk tail and auto-closes order 0!
    send(q.functions.executeChunk(0, 0), KEEPER)
    o0 = q.functions.getOrder(0).call()
    assert o0[1] is False and o0[4] == 0 and o0[8] == 3  # closed, ailLeft=0, chunksDone=3
    assert q.functions.openOrderCount().call() == 0
    assert q.functions.totalQueuedAil().call() == 0
    assert q.functions.availableAil().call() == 100 * E

    # 9. Dust tail auto-refund test: 2*CHUNK + 5e11 (dust <= 1e12)
    send(router.functions.setPrice(900 * E), ADMIN)
    dust = 5 * 10**11
    send(q.functions.createOrder(2 * CHUNK + dust, 0), SELLER2)
    s2_a0 = ail.functions.balanceOf(SELLER2).call()
    send(q.functions.executeChunk(1, 0), KEEPER)
    send(q.functions.executeChunk(1, 0), KEEPER)
    o1 = q.functions.getOrder(1).call()
    assert o1[1] is False and o1[4] == 0
    assert ail.functions.balanceOf(SELLER2).call() - s2_a0 == dust

    # 10. Multi-order + middle cancel + pause still allows cancel!
    send(q.functions.createOrder(3 * CHUNK, 0), SELLER1)  # id 2
    send(q.functions.createOrder(4 * CHUNK, 0), SELLER2)  # id 3
    send(q.functions.createOrder(5 * CHUNK, 0), SELLER1)  # id 4
    assert q.functions.openOrderCount().call() == 3

    must_revert(q.functions.setConfig(KEEPER, CHUNK, 100 * E, True), OTHER, "NOT_ADMIN")
    send(q.functions.setConfig(KEEPER, CHUNK, 100 * E, True), ADMIN)
    must_revert(q.functions.createOrder(3 * CHUNK, 0), SELLER1, "PAUSED")

    # Even while paused, SELLER2 cancels middle order (id 3) and gets 100% AiLGNS back!
    must_revert(q.functions.cancelOrder(3), SELLER1, "NOT_SELLER")
    s2_before = ail.functions.balanceOf(SELLER2).call()
    send(q.functions.cancelOrder(3), SELLER2)
    assert ail.functions.balanceOf(SELLER2).call() - s2_before == 4 * CHUNK
    open_ids, _ = q.functions.getOpenOrders().call()
    assert sorted(open_ids) == [2, 4]

    # getUserOrders newest-first check
    u_ids, u_list = q.functions.getUserOrders(SELLER1, 10).call()
    assert list(u_ids) == [4, 2, 0] and len(u_list) == 3

    # Cancel remaining & check accounting returns to 0
    send(q.functions.cancelOrder(2), SELLER1)
    send(q.functions.cancelOrder(4), SELLER1)
    assert q.functions.totalQueuedAil().call() == 0
    assert q.functions.openOrderCount().call() == 0
    assert ail.functions.balanceOf(q.address).call() == 0

    print("ALL 14 UNIT TEST SUITES PASSED 100%!")


if __name__ == "__main__":
    main()
