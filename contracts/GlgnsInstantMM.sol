// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function approve(address spender, uint256 value) external returns (bool);
}

interface IUniswapV2Router {
    function swapExactTokensForTokensSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external;
}

/// @title gLGNS 官方做市机器人即时双向成交合约（Anubis 链 · 无管理员 · 100% 非托管）
/// @notice 单笔链上原子成交，无需排队、不留存任何客户资产：
///           · 卖出 gLGNS（sellGlgns）：扣除 1% 平台手续费（DAI 秒到 FEE_TO），99% DAI 同笔交易秒到卖家钱包；
///           · 买入 gLGNS（buyGlgns）：扣除 1% 平台手续费（DAI 秒到 FEE_TO），99% DAI 同笔换得 gLGNS 秒到买家钱包；
///         安全锁死：
///           · GLGNS / DAI / ROUTER / FEE_TO / FEE_BPS(1%) 全部 immutable / constant，部署后永不可改；
///           · 无管理员、无暂停开关、无提款函数、合约余额每笔结束恒归零。
contract GlgnsInstantMM {
    address public immutable GLGNS;
    address public immutable DAI;
    address public immutable ROUTER;
    address public immutable FEE_TO;

    /// 平台手续费固定 1.00%（写死不可改）
    uint256 public constant FEE_BPS = 100;

    uint256 public totalBuys;
    uint256 public totalSells;
    uint256 public totalGlgnsVol;
    uint256 public totalDaiVol;
    uint256 public totalFeeDai;

    uint256 private _lock = 1;

    /// @param trader   交易者地址
    /// @param isBuy    true=DAI 买 gLGNS；false=卖 gLGNS 得 DAI
    /// @param glgnsAmt 成交的 gLGNS 数量（18 位）
    /// @param daiGross 成交总 DAI 价值（含 1% 手续费，买方为付出的总 DAI，卖方为池子换回的总 DAI）
    /// @param feeDai   实收 1% 平台手续费（DAI，18 位，已直达 FEE_TO）
    event InstantTrade(
        address indexed trader,
        bool indexed isBuy,
        uint256 glgnsAmt,
        uint256 daiGross,
        uint256 feeDai
    );

    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(address glgns_, address dai_, address router_, address feeTo_) {
        require(
            glgns_ != address(0) && dai_ != address(0) && router_ != address(0) && feeTo_ != address(0),
            "ZERO_ADDRESS"
        );
        require(glgns_ != dai_, "SAME_TOKEN");
        GLGNS = glgns_;
        DAI = dai_;
        ROUTER = router_;
        FEE_TO = feeTo_;
        _approve(glgns_, router_, type(uint256).max);
        _approve(dai_, router_, type(uint256).max);
    }

    /// @notice 卖出 gLGNS 秒换 DAI（1% DAI 手续费直达 FEE_TO，99% DAI 同笔秒到卖家）
    function sellGlgns(
        uint256 glgnsIn,
        uint256 minNetDaiOut,
        uint256 deadline
    ) external nonReentrant returns (uint256 netDai, uint256 feeDai) {
        require(glgnsIn > 0, "ZERO_AMOUNT");
        require(block.timestamp <= deadline, "EXPIRED");

        _pullExact(GLGNS, msg.sender, glgnsIn);

        uint256 d0 = IERC20(DAI).balanceOf(address(this));
        address[] memory path = new address[](2);
        path[0] = GLGNS;
        path[1] = DAI;
        IUniswapV2Router(ROUTER).swapExactTokensForTokensSupportingFeeOnTransferTokens(
            glgnsIn,
            0,
            path,
            address(this),
            deadline
        );
        uint256 daiOut = IERC20(DAI).balanceOf(address(this)) - d0;
        require(daiOut > 0, "ZERO_OUT");

        feeDai = (daiOut * FEE_BPS) / 10_000;
        netDai = daiOut - feeDai;
        require(netDai > 0 && netDai >= minNetDaiOut, "SLIPPAGE");

        totalSells += 1;
        totalGlgnsVol += glgnsIn;
        totalDaiVol += daiOut;
        totalFeeDai += feeDai;

        _push(DAI, msg.sender, netDai);
        if (feeDai > 0) _push(DAI, FEE_TO, feeDai);

        emit InstantTrade(msg.sender, false, glgnsIn, daiOut, feeDai);
    }

    /// @notice 用 DAI 秒买 gLGNS（1% DAI 手续费直达 FEE_TO，99% DAI 同笔换得 gLGNS 秒到买家）
    function buyGlgns(
        uint256 daiIn,
        uint256 minGlgnsOut,
        uint256 deadline
    ) external nonReentrant returns (uint256 glgnsOut, uint256 feeDai) {
        require(daiIn > 0, "ZERO_AMOUNT");
        require(block.timestamp <= deadline, "EXPIRED");

        _pullExact(DAI, msg.sender, daiIn);

        feeDai = (daiIn * FEE_BPS) / 10_000;
        uint256 swapDai = daiIn - feeDai;
        require(swapDai > 0, "TOO_SMALL");

        if (feeDai > 0) _push(DAI, FEE_TO, feeDai);

        uint256 g0 = IERC20(GLGNS).balanceOf(address(this));
        address[] memory path = new address[](2);
        path[0] = DAI;
        path[1] = GLGNS;
        IUniswapV2Router(ROUTER).swapExactTokensForTokensSupportingFeeOnTransferTokens(
            swapDai,
            minGlgnsOut,
            path,
            address(this),
            deadline
        );
        glgnsOut = IERC20(GLGNS).balanceOf(address(this)) - g0;
        require(glgnsOut > 0 && glgnsOut >= minGlgnsOut, "SLIPPAGE");

        totalBuys += 1;
        totalGlgnsVol += glgnsOut;
        totalDaiVol += daiIn;
        totalFeeDai += feeDai;

        _push(GLGNS, msg.sender, glgnsOut);

        emit InstantTrade(msg.sender, true, glgnsOut, daiIn, feeDai);
    }

    /// @notice 一次读取累计成交与手续费统计
    function getStats()
        external
        view
        returns (
            uint256 buys,
            uint256 sells,
            uint256 glgnsVol,
            uint256 daiVol,
            uint256 feeDai
        )
    {
        return (totalBuys, totalSells, totalGlgnsVol, totalDaiVol, totalFeeDai);
    }

    function _pullExact(address token, address from, uint256 amount) private {
        uint256 b0 = IERC20(token).balanceOf(address(this));
        _call(token, abi.encodeWithSelector(IERC20.transferFrom.selector, from, address(this), amount));
        require(IERC20(token).balanceOf(address(this)) - b0 == amount, "TAX_TOKEN");
    }

    function _push(address token, address to, uint256 amount) private {
        if (amount == 0) return;
        _call(token, abi.encodeWithSelector(IERC20.transfer.selector, to, amount));
    }

    function _approve(address token, address spender, uint256 amount) private {
        _call(token, abi.encodeWithSelector(IERC20.approve.selector, spender, amount));
    }

    function _call(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "TOKEN_CALL_FAILED");
    }
}
