// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
}

/// @title AiLGNS 合规出金自动跨链白名单合约（Anubis 链 · 无管理员任意提款 · 零留存 · 不可升级）
/// @notice 在绝不将谷歌主收款钱包私钥存放于任何服务器的前提下，按已验真合规出金订单通过 GaleBridge 约 16 秒直充站长 Bitget USDT 地址（BSC 主通道 / Polygon 备用通道）：
///           · 无管理员任意提款权限、不可升级；单次执行前后合约 DAI 余额严格守恒（不新增留存 1 wei）且对桥授权归零；
///           · 仅提供 returnToTreasury() 单向原路退回出口：若跨链桥发生异常退款回退至本合约或有人误转入 DAI，仅允许退回不可篡改的站长主钱包 TREASURY，绝无任何第三方提款路径；
///           · 五重永久锁死：来源谷歌钱包 TREASURY、代币 DAI、跨链桥 GALE_BRIDGE、触发钱包 KEEPER、目标双白名单（BSC 56 / Polygon 137 → 站长 Bitget 充币地址 USDT）均不可篡改；
///           · 链上订单级永久防重：mapping(bytes32 => bool) sweptOrder，同一出金单切片永久只能触发一次；
///           · 四重硬风控：单笔 10～10,000 DAI、UTC 自然日硬顶 50,000 DAI、谷歌钱包永久留存 ≥10 DAI Gas、TREASURY 可一键暂停（或直接 DAI.approve(本合约, 0) 秒撤授权）。
contract AilgnsCnhGaleSweeper {
    address public immutable DAI;
    address public immutable TREASURY;
    address public immutable GALE_BRIDGE;
    address public immutable KEEPER;

    /// GaleBridge Anubis 合约真实存款函数选择器（与主网 0xd1a5...750a 实测及站内 gale.js / perp.js 严格一致）
    bytes4 public constant GALE_DEPOSIT_SELECTOR = 0x5f377433;

    /// 永久锁死双白名单通道（仅允许发往站长 Bitget 个人充币地址 0xcf5b...c2ac 的 USDT，不可篡改）：
    ///   route = 0（默认主通道）：BSC (BEP20, chainId=56) USDT（~16s 跨链 + ~12s Bitget 入账 + ~45s 可提现）
    ///   route = 1（备用通道）：  Polygon (POL, chainId=137) USDT（BSC 池深不足时自动兜底）
    uint8 public constant ROUTE_BSC = 0;
    uint8 public constant ROUTE_POLYGON = 1;
    string public constant FIXED_MEMO_BSC =
        "56,0xcf5b28fe4d4110d0600bd94ab96c2461986ec2ac,0x55d398326f99059ff775485246999027b3197955";
    string public constant FIXED_MEMO_POLYGON =
        "137,0xcf5b28fe4d4110d0600bd94ab96c2461986ec2ac,0xc2132d05d31c914a87c6611c10748aeb04b58e8f";

    /// 单笔最低跨链量（GaleBridge 官方最低限额 10 DAI）
    uint256 public constant MIN_SWEEP = 10e18;
    /// 单笔硬顶：10,000 DAI（大额由机器人拆分为多个独立 orderId 切片串行跨链）
    uint256 public constant MAX_SINGLE = 10_000e18;
    /// 每日累计硬顶：50,000 DAI / UTC 自然日（block.timestamp / 86400 归零）
    uint256 public constant DAILY_CAP = 50_000e18;
    /// 谷歌主钱包永久保留最低 Gas 余额：10 DAI，绝不抽干
    uint256 public constant TREASURY_RESERVE = 10e18;

    bool public paused;
    mapping(bytes32 => bool) public sweptOrder;
    mapping(uint256 => uint256) public dailyUsed;
    uint256 public totalSwept;
    uint256 public sweepCount;
    uint256 private _lock = 1;

    event Swept(
        bytes32 indexed orderId,
        address indexed caller,
        uint8 indexed route,
        uint256 amount,
        uint256 day,
        uint256 dayUsedAfter
    );
    event PausedSet(bool paused, address indexed by);
    event ReturnedToTreasury(address indexed by, uint256 amount);

    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier onlyAllowed() {
        require(msg.sender == KEEPER || msg.sender == TREASURY, "NOT_ALLOWED");
        _;
    }

    modifier onlyTreasury() {
        require(msg.sender == TREASURY, "ONLY_TREASURY");
        _;
    }

    constructor(
        address dai_,
        address treasury_,
        address galeBridge_,
        address keeper_
    ) {
        require(
            dai_ != address(0) &&
                treasury_ != address(0) &&
                galeBridge_ != address(0) &&
                keeper_ != address(0),
            "ZERO_ADDRESS"
        );
        require(dai_.code.length > 0, "DAI_NOT_CONTRACT");
        require(galeBridge_.code.length > 0, "BRIDGE_NOT_CONTRACT");
        require(
            dai_ != treasury_ &&
                dai_ != galeBridge_ &&
                dai_ != keeper_ &&
                treasury_ != galeBridge_ &&
                treasury_ != keeper_ &&
                galeBridge_ != keeper_,
            "DUP_ADDRESS"
        );
        DAI = dai_;
        TREASURY = treasury_;
        GALE_BRIDGE = galeBridge_;
        KEEPER = keeper_;
    }

    receive() external payable {
        revert("NO_NATIVE");
    }

    fallback() external payable {
        revert("NO_FALLBACK");
    }

    /// @notice 仅谷歌主钱包可一键紧急暂停/恢复（随时亦可直接 DAI.approve(本合约, 0) 彻底断权）
    function setPaused(bool paused_) external onlyTreasury {
        paused = paused_;
        emit PausedSet(paused_, msg.sender);
    }

    /// @notice 若跨链桥异常退款至本合约或有人误转入 DAI，仅允许全额原路退回不可篡改的站长主钱包 TREASURY（绝不可转往任何第三方）
    function returnToTreasury() external onlyAllowed nonReentrant returns (uint256 amount) {
        amount = IERC20(DAI).balanceOf(address(this));
        require(amount > 0, "NO_BALANCE");
        _safeTransfer(DAI, TREASURY, amount);
        require(IERC20(DAI).balanceOf(address(this)) == 0, "RETURN_INCOMPLETE");
        emit ReturnedToTreasury(msg.sender, amount);
    }

    /// @notice 按已验真出金订单切片拉取精准 DAI 并原子通过 GaleBridge 直充站长 Bitget USDT 地址
    /// @param orderId 订单切片唯一哈希（链上永久防重）
    /// @param amount  拉取的 DAI 数量（18 位精度，10～10,000 DAI）
    /// @param route   0 = BSC (BEP20) USDT 主通道；1 = Polygon USDT 备用通道
    function sweepOrder(bytes32 orderId, uint256 amount, uint8 route) external onlyAllowed nonReentrant {
        require(!paused, "PAUSED");
        require(orderId != bytes32(0), "ZERO_ORDER");
        require(!sweptOrder[orderId], "ALREADY_SWEPT");
        require(amount >= MIN_SWEEP && amount <= MAX_SINGLE, "BAD_AMOUNT");
        require(route == ROUTE_BSC || route == ROUTE_POLYGON, "BAD_ROUTE");

        uint256 day = block.timestamp / 86400;
        uint256 usedAfter = dailyUsed[day] + amount;
        require(usedAfter <= DAILY_CAP, "DAILY_CAP_EXCEEDED");

        uint256 srcBal = IERC20(DAI).balanceOf(TREASURY);
        require(srcBal >= TREASURY_RESERVE && srcBal - TREASURY_RESERVE >= amount, "TREASURY_LOW");
        require(IERC20(DAI).allowance(TREASURY, address(this)) >= amount, "ALLOWANCE_LOW");

        // Checks-Effects-Interactions：先写防重与日限状态
        sweptOrder[orderId] = true;
        dailyUsed[day] = usedAfter;
        totalSwept += amount;
        sweepCount += 1;

        uint256 balBefore = IERC20(DAI).balanceOf(address(this));

        _safeTransferFrom(DAI, TREASURY, address(this), amount);
        require(IERC20(DAI).balanceOf(address(this)) == balBefore + amount, "PULL_MISMATCH");

        _safeApprove(DAI, GALE_BRIDGE, 0);
        _safeApprove(DAI, GALE_BRIDGE, amount);
        (bool bridgeOk, ) = GALE_BRIDGE.call(
            abi.encodeWithSelector(
                GALE_DEPOSIT_SELECTOR,
                DAI,
                amount,
                route == ROUTE_BSC ? FIXED_MEMO_BSC : FIXED_MEMO_POLYGON
            )
        );
        require(bridgeOk, "BRIDGE_DEPOSIT_FAILED");
        _safeApprove(DAI, GALE_BRIDGE, 0);

        // 零托管守恒断言：必须全额扣入 GaleBridge，合约不留 1 wei 且对桥授权清零
        require(IERC20(DAI).balanceOf(address(this)) == balBefore, "RESIDUAL_BALANCE");
        require(IERC20(DAI).allowance(address(this), GALE_BRIDGE) == 0, "RESIDUAL_ALLOWANCE");

        emit Swept(orderId, msg.sender, route, amount, day, usedAfter);
    }

    /// @notice 一次 RPC 查询完整状态与当日剩余额度
    function status()
        external
        view
        returns (
            bool isPaused,
            uint256 treasuryBal,
            uint256 treasuryAllowance,
            uint256 todayUsed,
            uint256 todayRemaining,
            uint256 totalAll,
            uint256 countAll
        )
    {
        uint256 day = block.timestamp / 86400;
        isPaused = paused;
        treasuryBal = IERC20(DAI).balanceOf(TREASURY);
        treasuryAllowance = IERC20(DAI).allowance(TREASURY, address(this));
        todayUsed = dailyUsed[day];
        todayRemaining = todayUsed < DAILY_CAP ? DAILY_CAP - todayUsed : 0;
        totalAll = totalSwept;
        countAll = sweepCount;
    }

    function _safeTransfer(address token, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(
            abi.encodeWithSelector(0xa9059cbb, to, value)
        );
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "TRANSFER_FAILED");
    }

    function _safeTransferFrom(address token, address from, address to, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(
            abi.encodeWithSelector(0x23b872dd, from, to, value)
        );
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "TRANSFER_FROM_FAILED");
    }

    function _safeApprove(address token, address spender, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(
            abi.encodeWithSelector(0x095ea7b3, spender, value)
        );
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "APPROVE_FAILED");
    }
}
