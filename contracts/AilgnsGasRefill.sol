// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/// @title AiLGNS 机器人自动补 Gas 合约（Anubis 链 · 无管理员 · 不可升级）
/// @notice 在绝不把谷歌收款钱包私钥放到任何服务器的前提下，按写死白名单与硬上限自动为官方只放 Gas 的机器人钱包补充 DAI（Anubis 链 Gas 币）：
///           · 零管理员、不可升级、无任何提款函数，部署后规则永久锁死；
///           · 仅允许从 SOURCE（谷歌收款钱包）按其主动 approve 的有限额度划出 DAI，且永远给 SOURCE 保留至少 10 DAI 做 Gas；
///           · 仅允许转给写死的 3 个官方 Gas 钱包（拆单执行钱包 / 撮合触发钱包 / 代注册钱包），绝不可能转给任何第四方地址；
///           · 三重硬上限：余额低于阈值才允许补、单次最多补到目标余额（20~30 DAI）、全天 3 个钱包合计硬顶 150 DAI；
///           · 谷歌收款钱包随时可调用 DAI.approve(本合约, 0) 一键撤销授权。
contract AilgnsGasRefill {
    address public immutable DAI;
    address public immutable SOURCE;
    address public immutable SPLIT_KEEPER;
    address public immutable MATCHER_KEEPER;
    address public immutable REGBOT_KEEPER;

    /// 拆单执行钱包：低于 10 DAI 触发，补到 30 DAI
    uint256 public constant SPLIT_MIN = 10e18;
    uint256 public constant SPLIT_TARGET = 30e18;

    /// 撮合触发钱包：低于 10 DAI 触发，补到 30 DAI
    uint256 public constant MATCHER_MIN = 10e18;
    uint256 public constant MATCHER_TARGET = 30e18;

    /// 代注册机器人钱包：低于 5 DAI 触发，补到 20 DAI
    uint256 public constant REGBOT_MIN = 5e18;
    uint256 public constant REGBOT_TARGET = 20e18;

    /// 全天 3 个钱包累计硬顶：150 DAI / 天（按 UTC 自然日 block.timestamp / 86400 归零）
    uint256 public constant DAILY_CAP = 150e18;
    /// 收款钱包永远至少留 10 DAI 付 Gas，绝不抽干
    uint256 public constant SOURCE_RESERVE = 10e18;
    /// 单次最低补气量（防 0.001 DAI 粉尘空刷）
    uint256 public constant MIN_REFILL = 1e18;

    mapping(uint256 => uint256) public dailyUsed;
    mapping(address => uint256) public totalRefilled;
    uint256 public totalRefilledAll;
    uint256 private _lock = 1;

    event Refilled(
        address indexed target,
        address indexed caller,
        uint256 amount,
        uint256 newBalance,
        uint256 indexed day,
        uint256 dayUsedAfter
    );

    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier onlyAllowed() {
        require(
            msg.sender == SOURCE ||
                msg.sender == SPLIT_KEEPER ||
                msg.sender == MATCHER_KEEPER ||
                msg.sender == REGBOT_KEEPER,
            "NOT_ALLOWED"
        );
        _;
    }

    constructor(
        address dai_,
        address source_,
        address splitKeeper_,
        address matcherKeeper_,
        address regbotKeeper_
    ) {
        require(
            dai_ != address(0) &&
                source_ != address(0) &&
                splitKeeper_ != address(0) &&
                matcherKeeper_ != address(0) &&
                regbotKeeper_ != address(0),
            "ZERO_ADDRESS"
        );
        require(
            splitKeeper_ != source_ && matcherKeeper_ != source_ && regbotKeeper_ != source_,
            "BAD_TARGET"
        );
        require(
            splitKeeper_ != dai_ && matcherKeeper_ != dai_ && regbotKeeper_ != dai_ && source_ != dai_,
            "BAD_TOKEN"
        );
        require(
            splitKeeper_ != matcherKeeper_ && splitKeeper_ != regbotKeeper_ && matcherKeeper_ != regbotKeeper_,
            "DUP_KEEPER"
        );
        DAI = dai_;
        SOURCE = source_;
        SPLIT_KEEPER = splitKeeper_;
        MATCHER_KEEPER = matcherKeeper_;
        REGBOT_KEEPER = regbotKeeper_;
    }

    /// @notice 为指定的白名单官方 Gas 钱包补气（从 SOURCE 按授权额度精准补足至目标余额）
    function refill(address target) external onlyAllowed nonReentrant returns (uint256 amount) {
        (uint256 minBal, uint256 targetBal) = _limits(target);
        uint256 curBal = IERC20(DAI).balanceOf(target);
        require(curBal < minBal, "BAL_SUFFICIENT");

        uint256 need = targetBal - curBal;
        uint256 day = block.timestamp / 86400;
        uint256 used = dailyUsed[day];
        require(used < DAILY_CAP, "DAILY_CAP_EXCEEDED");
        uint256 capLeft = DAILY_CAP - used;

        uint256 srcBal = IERC20(DAI).balanceOf(SOURCE);
        require(srcBal > SOURCE_RESERVE, "SOURCE_LOW");
        uint256 avail = srcBal - SOURCE_RESERVE;

        uint256 allow = IERC20(DAI).allowance(SOURCE, address(this));
        require(allow > 0, "NO_ALLOWANCE");

        amount = need;
        if (amount > capLeft) amount = capLeft;
        if (amount > avail) amount = avail;
        if (amount > allow) amount = allow;
        require(amount >= MIN_REFILL, "AMOUNT_TOO_SMALL");

        dailyUsed[day] = used + amount;
        totalRefilled[target] += amount;
        totalRefilledAll += amount;

        _pullExactTo(target, amount);

        uint256 newBal = IERC20(DAI).balanceOf(target);
        emit Refilled(target, msg.sender, amount, newBal, day, dailyUsed[day]);
    }

    /// @notice 一次 eth_call 读全站自动补 Gas 面板所需全部状态
    function getStatus()
        external
        view
        returns (
            uint256 sourceBal,
            uint256 sourceAllowance,
            uint256 todayUsed,
            uint256 dailyCap,
            uint256 splitBal,
            uint256 matcherBal,
            uint256 regbotBal,
            uint256 totalAll
        )
    {
        IERC20 dai = IERC20(DAI);
        sourceBal = dai.balanceOf(SOURCE);
        sourceAllowance = dai.allowance(SOURCE, address(this));
        todayUsed = dailyUsed[block.timestamp / 86400];
        dailyCap = DAILY_CAP;
        splitBal = dai.balanceOf(SPLIT_KEEPER);
        matcherBal = dai.balanceOf(MATCHER_KEEPER);
        regbotBal = dai.balanceOf(REGBOT_KEEPER);
        totalAll = totalRefilledAll;
    }

    /// @notice 查询某白名单钱包当前是否满足补气条件以及本次可补多少 DAI
    function canRefill(address target)
        external
        view
        returns (bool ok, uint256 amount, uint256 curBal, uint256 minBal, uint256 targetBal)
    {
        if (target == SPLIT_KEEPER) {
            minBal = SPLIT_MIN;
            targetBal = SPLIT_TARGET;
        } else if (target == MATCHER_KEEPER) {
            minBal = MATCHER_MIN;
            targetBal = MATCHER_TARGET;
        } else if (target == REGBOT_KEEPER) {
            minBal = REGBOT_MIN;
            targetBal = REGBOT_TARGET;
        } else {
            return (false, 0, 0, 0, 0);
        }

        IERC20 dai = IERC20(DAI);
        curBal = dai.balanceOf(target);
        if (curBal >= minBal) return (false, 0, curBal, minBal, targetBal);

        uint256 used = dailyUsed[block.timestamp / 86400];
        if (used >= DAILY_CAP) return (false, 0, curBal, minBal, targetBal);
        uint256 srcBal = dai.balanceOf(SOURCE);
        if (srcBal <= SOURCE_RESERVE) return (false, 0, curBal, minBal, targetBal);
        uint256 allow = dai.allowance(SOURCE, address(this));
        if (allow == 0) return (false, 0, curBal, minBal, targetBal);

        amount = targetBal - curBal;
        uint256 capLeft = DAILY_CAP - used;
        uint256 avail = srcBal - SOURCE_RESERVE;
        if (amount > capLeft) amount = capLeft;
        if (amount > avail) amount = avail;
        if (amount > allow) amount = allow;
        ok = amount >= MIN_REFILL;
        if (!ok) amount = 0;
    }

    function _limits(address target) private view returns (uint256 minBal, uint256 targetBal) {
        if (target == SPLIT_KEEPER) return (SPLIT_MIN, SPLIT_TARGET);
        if (target == MATCHER_KEEPER) return (MATCHER_MIN, MATCHER_TARGET);
        if (target == REGBOT_KEEPER) return (REGBOT_MIN, REGBOT_TARGET);
        revert("NOT_WHITELISTED");
    }

    function _pullExactTo(address to, uint256 amount) private {
        uint256 b0 = IERC20(DAI).balanceOf(to);
        (bool ok, bytes memory ret) = DAI.call(
            abi.encodeWithSelector(IERC20.transferFrom.selector, SOURCE, to, amount)
        );
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "TRANSFER_FROM_FAILED");
        require(IERC20(DAI).balanceOf(to) - b0 == amount, "TRANSFER_MISMATCH");
    }
}
