// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

interface IClock {
    function currentDay() external view returns (uint256);
    function currentEpoch() external view returns (uint256);
    function dayStart(uint256 day) external view returns (uint256);
}

interface ILgnsBurnGate {
    function DAILY_OPENS_AFTER() external view returns (uint256);
    function dailyMaximumLgns() external view returns (uint256);
    function burnedLgnsToday() external view returns (uint256);
    function burnEpochOf(address user) external view returns (uint256);
    function stakeOf(address user) external view returns (uint256);
    function minimumStake() external view returns (uint256);
}

interface IPowerLedger {
    function burnForPower(uint256 lgnsAmount) external;
    function queuedPowerOf(address user) external view returns (uint256);
    function lgnsPowerRate() external view returns (uint256);
}

struct BurnIntent {
    address user;
    uint256 targetDay;
    uint256 deadline;
    uint256 maxGasPriceWei;
    uint256 maxTotalCostWei;
    uint256 maxFeeBps;
    uint256 intentNonce;
    uint8 v;
    bytes32 r;
    bytes32 s;
}

interface IBurnOnly7702DelegateV2 {
    function prepApprove500() external;
    function burn500Fast(uint256 minPowerGain) external returns (bool);
}

/// @title BurnOnly7702DelegateV2 — 极窄白名单零存储 EIP-7702 临时委托合约（v2.1 三阶段超低气耗加固版）
/// @notice 安全不变量：
///   1. 零状态存储变量（0 storage slot 写入，绝不污染 EOA 存储）；
///   2. 全部目标合约（LGNS / POWER_LEDGER）、链 ID（6714）、固定销毁量（500 LGNS）与唯一调用方（不可升级 POOL_EXECUTOR）写死为编译期常量 / immutable；
///   3. 保留极简 receive() 仅允许挂委托后的 EOA 正常接收原生 Gas 补给（阻断直接转入实现合约地址，无任何转出/fallback/任意 call/delegatecall/自毁/管理员）；
///   4. 仅暴露两个极窄入口：
///      - prepApprove500()：仅由 POOL_EXECUTOR 在 11:58 12 gwei 预检验签通过后调用，精准授权 500 LGNS 给官方 POWER_LEDGER（绝不无限授权）；
///      - burn500Fast(minPowerGain)：仅由 POOL_EXECUTOR 在 11:59 竞速窗口调用，并在同一原子调用内验证 queuedPowerOf 实增 >= minPowerGain，彻底消除跨交易/跨 12:00 翻周期算力回落导致的误判漏洞。
contract BurnOnly7702DelegateV2 {
    address public constant LGNS = 0x4D1D808a081FdAc440703b3765FC61f8028C06B8;
    address public constant POWER_LEDGER = 0x9E68F61E2615cc1D2C4a2D0026bFc1EBFdf68C1b;

    uint256 public constant FIXED_LGNS = 500_000_000_000; // 500 LGNS (9 decimals)
    uint256 public constant EXPECTED_CHAIN_ID = 6714;

    address public immutable POOL_EXECUTOR;
    address public immutable SELF_ADDR;

    constructor(address poolExecutor_) {
        require(poolExecutor_ != address(0), "ZERO_POOL");
        POOL_EXECUTOR = poolExecutor_;
        SELF_ADDR = address(this);
    }

    /// @notice 允许挂 7702 委托的 EOA 正常接收原生币转账（如主钱包/补气机器人补 Gas），严禁向实现合约本体直转原生币
    receive() external payable {
        require(address(this) != SELF_ADDR, "NO_DIRECT_ETH");
    }

    /// @notice 阶段 1（11:58 · 12 gwei）：仅由不可升级 POOL_EXECUTOR 在验签通过后确保至少授权 500 LGNS 给官方 POWER_LEDGER（不足 500 时精准授 500，已有 >=500 时保留省气）
    function prepApprove500() external {
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        require(address(this) != SELF_ADDR, "NO_DIRECT_CALL");
        require(msg.sender == POOL_EXECUTOR, "ONLY_POOL");

        uint256 curAllow = IERC20(LGNS).allowance(address(this), POWER_LEDGER);
        if (curAllow < FIXED_LGNS) {
            if (curAllow > 0) {
                _safeApprove(LGNS, POWER_LEDGER, 0);
            }
            _safeApprove(LGNS, POWER_LEDGER, FIXED_LGNS);
        }
    }

    /// @notice 阶段 2（11:59 · 高价竞速）：仅由不可升级 POOL_EXECUTOR 调用，在同一原子调用内完成烧 500 LGNS + queuedPowerOf 实增校验
    function burn500Fast(uint256 minPowerGain) external returns (bool) {
        if (msg.sender != POOL_EXECUTOR || address(this) == SELF_ADDR || block.chainid != EXPECTED_CHAIN_ID) {
            revert("UNAUTHORIZED");
        }
        uint256 qBefore = IPowerLedger(POWER_LEDGER).queuedPowerOf(address(this));
        IPowerLedger(POWER_LEDGER).burnForPower(FIXED_LGNS);
        uint256 qAfter = IPowerLedger(POWER_LEDGER).queuedPowerOf(address(this));
        if (minPowerGain == 0 || qAfter < qBefore + minPowerGain) {
            revert("NO_POWER_GAIN");
        }
        return true;
    }

    function _safeApprove(address token, address spender, uint256 value) private {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(IERC20.approve.selector, spender, value));
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "APPROVE_FAIL");
    }
}

/// @title AilgnsBurn7702PoolV2 — 非托管三阶段超低气耗 11:59 LGNS 销毁拼车池（v2.1 · L2 六核红蓝阻断全闭环加固版）
/// @notice 三阶段设计（单户 11:59 气耗压至 ~12.5–13.0 万 gas，200 DAI 封顶可稳压 125–128 万 gwei）：
///   阶段 1 · stageBatch（11:58:20–11:58:59 · 12 gwei）：传入本场最低可行发车气价 minBatchGasPriceWei，严格跳过低封顶/短 deadline/不合格订单（杜绝单笔低上限砖掉整批），验签后预授精准 500 LGNS 并固化名单；
///   阶段 2 · fireStaged（11:59:00–11:59:15 · 高价竞速）：
///     - 仅 36 字节 calldata，O(1) 全队偿付校验，满额 1 行早退（50 户人均 ~2.8 DAI、0% 服务费）；
///     - 逐户调用前强制核验 u.codehash == EXPECTED_DELEGATE_CODEHASH + 低级 static/call 解码（彻底阻断撤委托 EOA 导致的 ABI 解码整批回滚与假 7702 伪造 true 攻击）；
///     - 原子校验 burn500Fast 内 queuedPowerOf 实增（不再跨交易比对 qBefore，免疫跨 12:00 翻日与用户中途领算力）；
///     - 竞速当场固化 4 个不可篡改 64 位位图：wonMask / failMask / breachMask（当场判定违约，免疫事后转币/复原套利）/ clearedAllowMask（当场热查授权归零，免疫事后 approve(0) 刷返气）；
///   阶段 3 · settleStaged（11:59:05 · 12 gwei）：严格依据竞速当场固化的位图与 raceEpoch 完成结账分账；跨 12:00 翻日无缝衔接锁窗并在 openTs + 120s 无条件自动解锁永不锁死资金。
contract AilgnsBurn7702PoolV2 {
    address public constant DAI = 0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14;
    address public constant LGNS = 0x4D1D808a081FdAc440703b3765FC61f8028C06B8;
    address public constant POWER_LEDGER = 0x9E68F61E2615cc1D2C4a2D0026bFc1EBFdf68C1b;
    address public constant BURN_GATE = 0xb975Fd9B03fF440d6a43a52A7F072154CB520a4B;
    address public constant CLOCK = 0x6C5352E15A8327C3F44898FE220100Edc2989C58;

    uint256 public constant FIXED_LGNS = 500_000_000_000;
    uint256 public constant EXPECTED_CHAIN_ID = 6714;
    uint256 public constant MAX_WINDOW_SECONDS = 15;
    uint256 public constant LOCK_BEFORE_OPEN = 45;         // 11:58:15 静态锁窗开启
    uint256 public constant STAGE_BEFORE_OPEN = 40;        // 11:58:20 起允许 stageBatch（严格落入锁窗内，零提现竞态）
    uint256 public constant LOCK_AFTER_OPEN = 30;          // 静态锁窗至 11:59:30（提现与否始终以 isLockWindow() 为准）
    uint256 public constant SETTLE_WINDOW = 120;           // 发车后最晚 120 秒内完成结算，超时无条件自动解锁

    uint256 public constant MAX_BATCH_SIZE = 55;           // <= 64 以适配 uint64 位图
    uint256 public constant PER_USER_PREP_GAS = 95_000;
    uint256 public constant PER_USER_CALL_GAS = 240_000;   // 子调用气限（未用完自动退回，兼容首单冷槽与复烧热槽）
    uint256 public constant MIN_LOOP_GAS_LEFT = PER_USER_CALL_GAS + 160_000; // 预留 >=160k 覆盖末户失败诊断 + RaceResult 3 槽写与事件
    uint256 public constant MAX_CONSECUTIVE_NON_BREACH = 2; // 连续 2 次非违约系统失败立即熔断止损，防 55 户全烧 Gas
    uint256 public constant MAX_BILLED_GAS_PER_WIN = 142_000; // 单赢家最高计费气耗硬顶（200 DAI 含 10% 费稳压 128 万 gwei）
    uint256 public constant REFUND_CREDIT_PER_CLEARED_ALLOW = 4_800; // 仅当 fire 当场观测到 500 授权归零时抵扣 EIP-3529 返气
    uint256 public constant MAX_BREACH_GAS_PER_USER = 55_000;
    uint256 public constant TX_OVERHEAD_FIRE_GAS = 84_000; // 21k 固有 + 36B calldata + 3 槽 RaceResult SSTORE + 1 Event
    uint256 public constant MAX_OUTER_GAS = 140_000;
    uint256 public constant ABORT_FIXED_GAS = 75_000;
    uint256 public constant MAX_ABORT_GAS_PER_USER = 25_000;
    uint256 public constant HARD_MAX_GAS_PRICE = 3_000_000 gwei;
    uint256 public constant BPS_DENOM = 10_000;
    uint256 public constant DEFAULT_FEE_BPS = 1_000;
    uint256 public constant HARD_MAX_FEE_BPS = 2_000;

    uint8 public constant STATUS_UNUSED = 0;
    uint8 public constant STATUS_STAGED = 1;
    uint8 public constant STATUS_SUCCESS = 2;
    uint8 public constant STATUS_FAILED = 3;
    uint8 public constant STATUS_ABORTED = 4;
    uint8 public constant STATUS_TAIL_SKIPPED = 5;

    struct StageMeta {
        uint48 openTs;
        uint48 fireDeadline;
        uint16 feeBpsSnap;
        uint8 userCount;
        uint128 minMaxGasPriceWei;
        uint128 minMaxTotalCostWei;
        uint128 minStakeSnap;
    }

    // 独立于 StageMeta，fireStaged 仅写此 3 个紧凑槽（全 4 张 64 位位图合并在槽 0）
    struct RaceResult {
        uint64 wonMask;
        uint64 failMask;
        uint64 breachMask;
        uint64 clearedAllowMask;
        uint128 raceGasPriceWei;
        uint32 winGasSum;
        uint32 breachGasSum;
        uint32 outerGas;
        uint8 wonCount;
        uint8 breachCount;
        uint8 attemptedCount;
        bool fired;
        uint64 raceEpoch;
        bool aborted;
    }

    bytes32 public constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant DOMAIN_NAME_HASH = keccak256("AiLGNS BurnOnly7702 V2");
    bytes32 public constant DOMAIN_VERSION_HASH = keccak256("2");
    bytes32 public constant BURN_INTENT_TYPEHASH =
        keccak256(
            "Burn500Intent(address user,address pool,address delegate,uint256 targetDay,uint256 deadline,uint256 maxGasPriceWei,uint256 maxTotalCostWei,uint256 maxFeeBps,uint256 intentNonce)"
        );
    uint256 private constant SECP256K1N_HALF =
        0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    address public immutable DELEGATE;
    bytes32 public immutable EXPECTED_DELEGATE_CODEHASH;
    bytes32 public immutable DOMAIN_SEPARATOR;

    address public owner;
    address public pendingOwner;
    address public relayer;
    uint256 public feeBps;

    mapping(address => uint256) public balances;
    uint256 public totalUserBalances;
    uint256 public relayerCredit;
    uint256 public protocolFeeCredit;

    mapping(uint256 => mapping(address => uint8)) public dayStatus;
    mapping(address => mapping(uint256 => bool)) public usedIntentNonce;

    mapping(uint256 => StageMeta) public stages;
    mapping(uint256 => address[]) public stagedUsers;
    mapping(uint256 => uint256[]) public stagedMaxCosts;
    mapping(uint256 => RaceResult) public raceResults;
    mapping(uint256 => bool) public daySettled;
    uint256 public lastExecutedDay;

    uint256 private _lock = 1;

    event Deposited(address indexed user, uint256 amount, uint256 newBalance);
    event Withdrawn(address indexed user, address indexed to, uint256 amount, uint256 newBalance);
    event OrderSkipped(uint256 indexed targetDay, address indexed user, uint8 reasonCode);
    event BatchStaged(
        uint256 indexed targetDay,
        uint256 stagedCount,
        uint256 minMaxGasPriceWei,
        uint256 minMaxTotalCostWei
    );
    event BatchEarlyAborted(
        uint256 indexed targetDay,
        uint256 burnedToday,
        uint256 dailyMax,
        uint256 stagedCount,
        uint256 abortGasUsed,
        uint256 gasPriceWei
    );
    event BatchFired(
        uint256 indexed targetDay,
        uint256 stagedCount,
        uint256 attemptedCount,
        uint256 wonCount,
        uint256 breachCount,
        uint256 gasPriceWei,
        uint256 totalElapsedGas
    );
    event OrderExecuted(
        uint256 indexed targetDay,
        address indexed user,
        bool success,
        uint256 chargedWei,
        uint256 billedGas
    );
    event AbortShareSettled(uint256 indexed targetDay, address indexed user, uint256 chargedWei);
    event BatchSettled(
        uint256 indexed targetDay,
        uint256 settledWins,
        uint256 settledBreaches,
        uint256 relayerPartWei,
        uint256 feePartWei
    );
    event BatchSettlementExpired(
        uint256 indexed targetDay,
        uint256 wonCount,
        uint256 breachCount,
        bool aborted
    );
    event BatchUnfiredExpired(uint256 indexed targetDay, uint256 stagedCount);
    event RelayerCreditClaimed(address indexed relayer, address indexed to, uint256 amount);
    event ProtocolFeeClaimed(address indexed owner, address indexed to, uint256 amount);
    event ProtocolFeeAccrued(uint256 indexed targetDay, uint256 feeWei);
    event RelayerUpdated(address indexed oldRelayer, address indexed newRelayer);
    event FeeBpsUpdated(uint256 oldFeeBps, uint256 newFeeBps);
    event OwnershipTransferStarted(address indexed currentOwner, address indexed pendingOwner);
    event OwnershipTransferred(address indexed oldOwner, address indexed newOwner);

    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "ONLY_OWNER");
        _;
    }

    modifier onlyRelayer() {
        require(msg.sender == relayer, "ONLY_RELAYER");
        _;
    }

    modifier onlyRelayerOrOwner() {
        require(msg.sender == relayer || msg.sender == owner, "ONLY_RELAYER_OR_OWNER");
        _;
    }

    constructor(address owner_, address relayer_) {
        require(owner_ != address(0) && relayer_ != address(0), "ZERO_ADDR");
        owner = owner_;
        relayer = relayer_;
        feeBps = DEFAULT_FEE_BPS;

        BurnOnly7702DelegateV2 d = new BurnOnly7702DelegateV2(address(this));
        DELEGATE = address(d);
        EXPECTED_DELEGATE_CODEHASH = keccak256(abi.encodePacked(hex"ef0100", address(d)));
        DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                EIP712_DOMAIN_TYPEHASH,
                DOMAIN_NAME_HASH,
                DOMAIN_VERSION_HASH,
                EXPECTED_CHAIN_ID,
                address(this)
            )
        );
    }

    function _isPendingSettlement(uint256 day) private view returns (bool) {
        RaceResult storage rr = raceResults[day];
        if (!rr.fired || daySettled[day]) return false;
        return block.timestamp <= uint256(stages[day].openTs) + SETTLE_WINDOW;
    }

    function _hasAnyPendingSettlement(uint256 curDay) private view returns (bool) {
        if (_isPendingSettlement(curDay)) return true;
        return curDay > 0 && _isPendingSettlement(curDay - 1);
    }

    /// @notice 每日 11:58:15–11:59:30 自动静态锁窗（已发车待结算时无缝跨 12:00 翻日延至结算完成或开闸后最长 120 秒自动释放，无管理员冻结开关）
    function isLockWindow() public view returns (bool) {
        uint256 day = IClock(CLOCK).currentDay();
        uint256 opensAfter = ILgnsBurnGate(BURN_GATE).DAILY_OPENS_AFTER();
        uint256 openTs = stages[day].openTs != 0 ? uint256(stages[day].openTs) : (IClock(CLOCK).dayStart(day) + opensAfter);
        if (block.timestamp >= openTs - LOCK_BEFORE_OPEN && block.timestamp < openTs + LOCK_AFTER_OPEN) {
            return true;
        }
        if (day > 0) {
            uint256 prevOpenTs = stages[day - 1].openTs != 0
                ? uint256(stages[day - 1].openTs)
                : (IClock(CLOCK).dayStart(day - 1) + opensAfter);
            if (block.timestamp >= prevOpenTs - LOCK_BEFORE_OPEN && block.timestamp < prevOpenTs + LOCK_AFTER_OPEN) {
                return true;
            }
        }
        return _hasAnyPendingSettlement(day);
    }

    function deposit(uint256 amount) external nonReentrant {
        require(amount > 0, "ZERO_DEPOSIT");
        uint256 curDay = IClock(CLOCK).currentDay();
        require(!_hasAnyPendingSettlement(curDay), "SETTLING");
        uint256 beforeBal = IERC20(DAI).balanceOf(address(this));
        _safeTransferFrom(DAI, msg.sender, address(this), amount);
        uint256 afterBal = IERC20(DAI).balanceOf(address(this));
        require(afterBal > beforeBal, "NO_CREDIT");
        uint256 received = afterBal - beforeBal;
        balances[msg.sender] += received;
        totalUserBalances += received;
        require(afterBal >= totalUserBalances + relayerCredit + protocolFeeCredit, "INVARIANT");
        emit Deposited(msg.sender, received, balances[msg.sender]);
    }

    function withdraw(uint256 amount) external nonReentrant {
        _withdraw(msg.sender, msg.sender, amount);
    }

    function withdrawTo(address to, uint256 amount) external nonReentrant {
        require(to != address(0) && to != address(this), "BAD_TO");
        _withdraw(msg.sender, to, amount);
    }

    function _withdraw(address user, address to, uint256 amount) private {
        require(to != address(0) && to != address(this), "BAD_TO");
        require(!isLockWindow(), "LOCK_WINDOW");
        require(amount > 0 && balances[user] >= amount, "INSUFFICIENT");
        balances[user] -= amount;
        totalUserBalances -= amount;
        _safeTransfer(DAI, to, amount);
        require(
            IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit + protocolFeeCredit,
            "INVARIANT"
        );
        emit Withdrawn(user, to, amount, balances[user]);
    }

    /// @notice 阶段 1（11:58:20–11:58:59 · 12 gwei）：按 minBatchGasPriceWei 过滤低封顶/短有效期订单，全量验签、预授精准 500 LGNS 并固化发车名单
    function stageBatch(
        uint256 targetDay,
        uint256 minBatchGasPriceWei,
        BurnIntent[] calldata orders
    ) external onlyRelayer nonReentrant returns (uint256 stagedCount) {
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        uint256 n = orders.length;
        require(n > 0 && n <= MAX_BATCH_SIZE, "BAD_LEN");
        require(minBatchGasPriceWei > 0 && minBatchGasPriceWei <= HARD_MAX_GAS_PRICE, "BAD_MIN_GP");
        require(IClock(CLOCK).currentDay() == targetDay, "WRONG_DAY");
        require(stages[targetDay].userCount == 0, "ALREADY_STAGED");

        uint256 openTs = IClock(CLOCK).dayStart(targetDay) + ILgnsBurnGate(BURN_GATE).DAILY_OPENS_AFTER();
        require(block.timestamp >= openTs - STAGE_BEFORE_OPEN && block.timestamp < openTs, "NOT_STAGE_WINDOW");

        uint256 currentEpoch = IClock(CLOCK).currentEpoch();
        uint256 minStake = ILgnsBurnGate(BURN_GATE).minimumStake();
        uint256 feeBpsSnap = feeBps;
        // 最低可行总费门槛：确保每笔入列订单均可独立撑过 fireStaged 在 minBatchGasPriceWei 下的 O(1) 偿付校验，杜绝单笔低封顶砖掉当日发车
        uint256 minWorstGas = MAX_BILLED_GAS_PER_WIN * minBatchGasPriceWei;
        uint256 minViableCost = minWorstGas + (minWorstGas * feeBpsSnap) / BPS_DENOM;

        uint256 minMaxGp = type(uint256).max;
        uint256 minMaxCost = type(uint256).max;
        uint256 reqDeadline = openTs + MAX_WINDOW_SECONDS;

        for (uint256 i = 0; i < n; ) {
            BurnIntent calldata o = orders[i];
            uint8 skipReason = _stagePrecheck(
                targetDay,
                o,
                reqDeadline,
                minBatchGasPriceWei,
                minViableCost,
                currentEpoch,
                minStake,
                feeBpsSnap
            );
            if (skipReason != 0) {
                emit OrderSkipped(targetDay, o.user, skipReason);
                unchecked {
                    ++i;
                }
                continue;
            }

            // 在 12 gwei 下预授精准 500 LGNS 给官方 POWER_LEDGER，把 46,000 gas 彻底移出 11:59 竞速交易
            if (IERC20(LGNS).allowance(o.user, POWER_LEDGER) < FIXED_LGNS) {
                (bool prepOk, ) = o.user.call{gas: PER_USER_PREP_GAS}(
                    abi.encodeWithSelector(IBurnOnly7702DelegateV2.prepApprove500.selector)
                );
                if (!prepOk || IERC20(LGNS).allowance(o.user, POWER_LEDGER) < FIXED_LGNS) {
                    emit OrderSkipped(targetDay, o.user, 16);
                    unchecked {
                        ++i;
                    }
                    continue;
                }
            }

            dayStatus[targetDay][o.user] = STATUS_STAGED;
            usedIntentNonce[o.user][o.intentNonce] = true;

            stagedUsers[targetDay].push(o.user);
            stagedMaxCosts[targetDay].push(o.maxTotalCostWei);

            if (o.maxGasPriceWei < minMaxGp) minMaxGp = o.maxGasPriceWei;
            if (o.maxTotalCostWei < minMaxCost) minMaxCost = o.maxTotalCostWei;

            unchecked {
                ++stagedCount;
                ++i;
            }
        }

        require(stagedCount > 0, "NO_VALID_ORDERS");
        require(
            minMaxGp <= type(uint128).max && minMaxCost <= type(uint128).max && minStake <= type(uint128).max,
            "CAP_OVERFLOW"
        );

        stages[targetDay] = StageMeta({
            openTs: uint48(openTs),
            fireDeadline: uint48(reqDeadline),
            feeBpsSnap: uint16(feeBpsSnap),
            userCount: uint8(stagedCount),
            minMaxGasPriceWei: uint128(minMaxGp),
            minMaxTotalCostWei: uint128(minMaxCost),
            minStakeSnap: uint128(minStake)
        });

        emit BatchStaged(targetDay, stagedCount, minMaxGp, minMaxCost);
    }

    /// @notice 阶段 2（11:59:00–11:59:15 · 高价极速裸烧）：仅 36 字节 calldata，调用前强校 codehash + 原子算力验证 + 当场固化 4 张不可篡改位图
    function fireStaged(uint256 targetDay) external onlyRelayer nonReentrant returns (uint256 wonCount) {
        uint256 gStart = gasleft();
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        require(IClock(CLOCK).currentDay() == targetDay, "WRONG_DAY");

        StageMeta storage st = stages[targetDay];
        uint256 n = uint256(st.userCount);
        require(n > 0, "NOT_STAGED");

        RaceResult storage rr = raceResults[targetDay];
        require(!rr.fired, "ALREADY_FIRED");
        require(block.timestamp >= uint256(st.openTs) && block.timestamp <= uint256(st.fireDeadline), "OUT_OF_WINDOW");

        uint256 gp = tx.gasprice;
        require(gp <= HARD_MAX_GAS_PRICE && gp <= uint256(st.minMaxGasPriceWei), "GAS_TOO_HIGH");

        // O(1) 全队偿付硬核对
        uint256 worstGas = MAX_BILLED_GAS_PER_WIN * gp;
        uint256 worstCost = worstGas + (worstGas * uint256(st.feeBpsSnap)) / BPS_DENOM;
        require(uint256(st.minMaxTotalCostWei) >= worstCost, "COST_CAP_TOO_LOW");

        uint256 dailyMax = ILgnsBurnGate(BURN_GATE).dailyMaximumLgns();
        uint256 burnedToday = ILgnsBurnGate(BURN_GATE).burnedLgnsToday();
        if (burnedToday >= dailyMax || dailyMax - burnedToday < FIXED_LGNS) {
            uint256 gAbort = (gStart > gasleft() ? (gStart - gasleft()) : 0) + ABORT_FIXED_GAS;
            uint256 gAbortCap = n * MAX_ABORT_GAS_PER_USER;
            if (gAbort > gAbortCap) gAbort = gAbortCap;
            rr.raceGasPriceWei = uint128(gp);
            rr.outerGas = uint32(gAbort);
            rr.fired = true;
            rr.aborted = true;
            emit BatchEarlyAborted(targetDay, burnedToday, dailyMax, n, gAbort, gp);
            return 0;
        }

        uint256 remainingLgns = dailyMax - burnedToday;
        uint256 raceEpoch = IClock(CLOCK).currentEpoch();
        uint256 minStake = uint256(st.minStakeSnap);
        uint256 expectedPowerGain = (FIXED_LGNS * IPowerLedger(POWER_LEDGER).lgnsPowerRate()) / 1e9;
        require(expectedPowerGain > 0, "BAD_RATE");
        require(gasleft() >= MIN_LOOP_GAS_LEFT, "LOW_GAS");

        FireLoopAcc memory acc;
        bytes memory burnCalldata = abi.encodeWithSelector(IBurnOnly7702DelegateV2.burn500Fast.selector, expectedPowerGain);
        address[] storage users = stagedUsers[targetDay];

        for (uint256 i = 0; i < n; ) {
            if (remainingLgns < FIXED_LGNS) break;
            if (gasleft() < MIN_LOOP_GAS_LEFT) break;

            uint256 g0 = gasleft();
            address u = users[i];
            uint256 bit = uint256(1) << i;
            unchecked {
                ++acc.attempted;
            }

            // CRITICAL 防御（B-3-2 / R1-2 / R2-2）：调用前必核验精确 7702 白名单代码哈希，彻底阻断撤委托 EOA ABI 解码崩溃与恶意假委托返回 true
            if (u.codehash != EXPECTED_DELEGATE_CODEHASH) {
                uint256 g1 = gasleft();
                acc.failMask |= bit;
                acc.breachMask |= bit;
                acc.breachGasSum += g0 > g1 ? (g0 - g1) : 0;
                acc.nonBreachStreak = 0;
                unchecked {
                    ++acc.breachCount;
                    ++i;
                }
                continue;
            }

            (bool callOk, bytes memory retData) = u.call{gas: PER_USER_CALL_GAS}(burnCalldata);
            bool ok = callOk && retData.length >= 32 && abi.decode(retData, (bool));

            if (ok) {
                // R1-4 防御：在 LGNS 热态下当场校验授权是否恰归零（严格等价于本次烧毁触发 500->0 EIP-3529 返气），免疫事后 approve(0) 刷抵扣
                if (IERC20(LGNS).allowance(u, POWER_LEDGER) == 0) {
                    acc.clearedAllowMask |= bit;
                }
                uint256 g1 = gasleft();
                acc.wonMask |= bit;
                acc.winGasSum += g0 > g1 ? (g0 - g1) : 0;
                acc.nonBreachStreak = 0;
                remainingLgns -= FIXED_LGNS;
                unchecked {
                    ++acc.wonCount;
                }
            } else {
                // R1-1 防御：仅在失败分支当场核验 4 项用户违约状态并固化 breachMask（判定耗气计入违约者本身，绝不摊给诚实赢家）
                bool isBreach = (ILgnsBurnGate(BURN_GATE).burnEpochOf(u) == raceEpoch) ||
                    (IERC20(LGNS).balanceOf(u) < FIXED_LGNS) ||
                    (IERC20(LGNS).allowance(u, POWER_LEDGER) < FIXED_LGNS) ||
                    (ILgnsBurnGate(BURN_GATE).stakeOf(u) < minStake);
                acc.failMask |= bit;
                if (isBreach) {
                    uint256 g1 = gasleft();
                    acc.breachMask |= bit;
                    acc.breachGasSum += g0 > g1 ? (g0 - g1) : 0;
                    acc.nonBreachStreak = 0;
                    unchecked {
                        ++acc.breachCount;
                    }
                } else {
                    // 非用户违约失败（如名额恰满或官方合约临时异常）：复查剩余名额，并将本次全部尝试+诊断耗气独立剔出 outerGas（绝不摊给诚实赢家），连续 2 次立即熔断止损
                    uint256 liveBurned = ILgnsBurnGate(BURN_GATE).burnedLgnsToday();
                    bool quotaExhausted = (liveBurned >= dailyMax || dailyMax - liveBurned < FIXED_LGNS);
                    if (!quotaExhausted) {
                        remainingLgns = dailyMax - liveBurned;
                    }
                    uint256 g2 = gasleft();
                    acc.nonBreachFailGasSum += g0 > g2 ? (g0 - g2) : 0;
                    unchecked {
                        ++acc.nonBreachStreak;
                    }
                    if (quotaExhausted || acc.nonBreachStreak >= MAX_CONSECUTIVE_NON_BREACH) {
                        break;
                    }
                }
            }
            unchecked {
                ++i;
            }
        }

        // 二轮 R1-2 防御：正常路径绝不允许 0 尝试交易消耗当日唯一发车机会
        require(acc.attempted > 0, "NO_ATTEMPT");

        uint256 gElapsed = (gStart > gasleft() ? (gStart - gasleft()) : 0) + TX_OVERHEAD_FIRE_GAS;
        // 二轮 R1-1 防御：itemSum 完整覆盖赢家、违约与非违约失败三类耗气，确保非违约失败耗气 100% 剔出 outerGas 绝不转嫁诚实赢家
        uint256 itemSum = acc.winGasSum + acc.breachGasSum + acc.nonBreachFailGasSum;
        uint256 outerGas = gElapsed > itemSum ? (gElapsed - itemSum) : 0;
        if (outerGas > MAX_OUTER_GAS) outerGas = MAX_OUTER_GAS;
        if (acc.winGasSum > type(uint32).max) acc.winGasSum = type(uint32).max;
        if (acc.breachGasSum > type(uint32).max) acc.breachGasSum = type(uint32).max;

        rr.wonMask = uint64(acc.wonMask);
        rr.failMask = uint64(acc.failMask);
        rr.breachMask = uint64(acc.breachMask);
        rr.clearedAllowMask = uint64(acc.clearedAllowMask);
        rr.raceGasPriceWei = uint128(gp);
        rr.winGasSum = uint32(acc.winGasSum);
        rr.breachGasSum = uint32(acc.breachGasSum);
        rr.outerGas = uint32(outerGas);
        rr.wonCount = uint8(acc.wonCount);
        rr.breachCount = uint8(acc.breachCount);
        rr.attemptedCount = uint8(acc.attempted);
        rr.fired = true;
        rr.raceEpoch = uint64(raceEpoch);

        wonCount = acc.wonCount;
        emit BatchFired(targetDay, n, acc.attempted, acc.wonCount, acc.breachCount, gp, gElapsed);
    }

    struct FireLoopAcc {
        uint256 wonMask;
        uint256 failMask;
        uint256 breachMask;
        uint256 clearedAllowMask;
        uint256 winGasSum;
        uint256 breachGasSum;
        uint256 nonBreachFailGasSum;
        uint256 nonBreachStreak;
        uint256 wonCount;
        uint256 breachCount;
        uint256 attempted;
    }

    struct SettleParams {
        uint256 targetDay;
        uint256 n;
        uint256 gp;
        uint256 feeBpsSnap;
        uint256 avgWinGas;
        uint256 avgBreachGas;
        uint64 wMask;
        uint64 fMask;
        uint64 bMask;
        uint64 cMask;
    }

    /// @notice 阶段 3（11:59:05 · 12 gwei · 无许可确定性结算）：结果完全由 fireStaged 固化的 4 张位图决定，任何地址均可触发结算并立即释放余款锁窗
    function settleStaged(uint256 targetDay)
        external
        nonReentrant
        returns (uint256 settledWins, uint256 settledBreaches)
    {
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        StageMeta storage st = stages[targetDay];
        RaceResult storage rr = raceResults[targetDay];
        require(st.userCount > 0 && rr.fired, "NOT_FIRED");
        require(!daySettled[targetDay], "ALREADY_SETTLED");
        require(block.timestamp <= uint256(st.openTs) + SETTLE_WINDOW, "SETTLE_EXPIRED");

        daySettled[targetDay] = true;
        if (targetDay > lastExecutedDay) {
            lastExecutedDay = targetDay;
        }

        uint256 n = uint256(st.userCount);
        uint256 gp = uint256(rr.raceGasPriceWei);

        if (rr.aborted) {
            uint256 abortCredit = _settleAbortLoop(targetDay, n, uint256(rr.outerGas), gp);
            if (abortCredit > 0) {
                relayerCredit += abortCredit;
            }
            require(
                IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit + protocolFeeCredit,
                "INVARIANT"
            );
            emit BatchSettled(targetDay, 0, 0, abortCredit, 0);
            return (0, 0);
        }

        uint256 wonCount = uint256(rr.wonCount);
        uint256 breachCount = uint256(rr.breachCount);
        uint256 billedCount = wonCount + breachCount;
        uint256 winOuter = billedCount > 0 ? (uint256(rr.outerGas) * wonCount) / billedCount : 0;
        uint256 breachOuter = billedCount > 0 ? uint256(rr.outerGas) - winOuter : 0;

        uint256 avgWinGas = 0;
        if (wonCount > 0) {
            avgWinGas = (uint256(rr.winGasSum) + winOuter) / wonCount;
            if (avgWinGas > MAX_BILLED_GAS_PER_WIN) avgWinGas = MAX_BILLED_GAS_PER_WIN;
        }
        uint256 avgBreachGas = 0;
        if (breachCount > 0) {
            avgBreachGas = (uint256(rr.breachGasSum) + breachOuter) / breachCount;
            if (avgBreachGas > MAX_BREACH_GAS_PER_USER) avgBreachGas = MAX_BREACH_GAS_PER_USER;
        }

        SettleParams memory sp = SettleParams({
            targetDay: targetDay,
            n: n,
            gp: gp,
            feeBpsSnap: uint256(st.feeBpsSnap),
            avgWinGas: avgWinGas,
            avgBreachGas: avgBreachGas,
            wMask: rr.wonMask,
            fMask: rr.failMask,
            bMask: rr.breachMask,
            cMask: rr.clearedAllowMask
        });

        uint256 batchRelayerCredit;
        uint256 batchFeeCredit;
        (settledWins, settledBreaches, batchRelayerCredit, batchFeeCredit) = _settleRaceLoop(sp);

        if (batchRelayerCredit > 0) {
            relayerCredit += batchRelayerCredit;
        }
        if (batchFeeCredit > 0) {
            protocolFeeCredit += batchFeeCredit;
            emit ProtocolFeeAccrued(targetDay, batchFeeCredit);
        }
        require(
            IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit + protocolFeeCredit,
            "INVARIANT"
        );
        emit BatchSettled(targetDay, settledWins, settledBreaches, batchRelayerCredit, batchFeeCredit);
    }

    function _settleAbortLoop(uint256 targetDay, uint256 n, uint256 outerGas, uint256 gp)
        private
        returns (uint256 batchRelayerCredit)
    {
        address[] storage users = stagedUsers[targetDay];
        uint256[] storage maxCosts = stagedMaxCosts[targetDay];
        uint256 baseShare = (outerGas * gp) / n;
        for (uint256 i = 0; i < n; ) {
            address u = users[i];
            dayStatus[targetDay][u] = STATUS_ABORTED;
            uint256 cap = baseShare <= maxCosts[i] ? baseShare : maxCosts[i];
            uint256 deduct = cap <= balances[u] ? cap : balances[u];
            if (deduct > 0) {
                balances[u] -= deduct;
                totalUserBalances -= deduct;
                batchRelayerCredit += deduct;
            }
            emit AbortShareSettled(targetDay, u, deduct);
            unchecked {
                ++i;
            }
        }
    }

    function _settleRaceLoop(SettleParams memory sp)
        private
        returns (
            uint256 settledWins,
            uint256 settledBreaches,
            uint256 batchRelayerCredit,
            uint256 batchFeeCredit
        )
    {
        address[] storage users = stagedUsers[sp.targetDay];
        uint256[] storage maxCosts = stagedMaxCosts[sp.targetDay];
        for (uint256 i = 0; i < sp.n; ) {
            address u = users[i];
            uint256 userMaxCost = maxCosts[i];
            uint64 bit = uint64(1) << uint64(i);

            if ((sp.wMask & bit) != 0) {
                // 胜出与 queuedPowerOf 实增已在 fireStaged 的不可篡改 DelegateV2 原子调用内证明并固化至 wMask，结算严禁依赖实时外部 burnEpochOf（彻底杜绝跨 12:00 翻周期复烧逃单）
                dayStatus[sp.targetDay][u] = STATUS_SUCCESS;
                uint256 userWinGas = sp.avgWinGas;
                // 严格按 fireStaged 当场固化的 clearedAllowMask 抵扣 4,800 返气，绝不读结算时刻实时授权
                if ((sp.cMask & bit) != 0 && userWinGas > REFUND_CREDIT_PER_CLEARED_ALLOW) {
                    userWinGas -= REFUND_CREDIT_PER_CLEARED_ALLOW;
                }
                uint256 gasCost = userWinGas * sp.gp;
                uint256 feeWei = (gasCost * sp.feeBpsSnap) / BPS_DENOM;
                uint256 rawCost = gasCost + feeWei;
                uint256 capCost = rawCost <= userMaxCost ? rawCost : userMaxCost;
                uint256 charge = capCost <= balances[u] ? capCost : balances[u];

                uint256 rPart = charge >= gasCost ? gasCost : charge;
                uint256 fPart = charge - rPart;
                if (charge > 0) {
                    balances[u] -= charge;
                    totalUserBalances -= charge;
                    batchRelayerCredit += rPart;
                    batchFeeCredit += fPart;
                }
                unchecked {
                    ++settledWins;
                }
                emit OrderExecuted(sp.targetDay, u, true, charge, userWinGas);
            } else if ((sp.fMask & bit) != 0) {
                dayStatus[sp.targetDay][u] = STATUS_FAILED;
                // 严格按 fireStaged 当场固化的 breachMask 判定违约（0% 服务费），绝不受结算前用户转币或复原干扰
                if ((sp.bMask & bit) != 0 && sp.avgBreachGas > 0) {
                    uint256 rawFail = sp.avgBreachGas * sp.gp;
                    uint256 capFail = rawFail <= userMaxCost ? rawFail : userMaxCost;
                    uint256 chargeFail = capFail <= balances[u] ? capFail : balances[u];
                    if (chargeFail > 0) {
                        balances[u] -= chargeFail;
                        totalUserBalances -= chargeFail;
                        batchRelayerCredit += chargeFail;
                    }
                    unchecked {
                        ++settledBreaches;
                    }
                    emit OrderExecuted(sp.targetDay, u, false, chargeFail, sp.avgBreachGas);
                } else {
                    emit OrderExecuted(sp.targetDay, u, false, 0, 0);
                }
            } else {
                dayStatus[sp.targetDay][u] = STATUS_TAIL_SKIPPED;
                emit OrderSkipped(sp.targetDay, u, 20);
            }

            unchecked {
                ++i;
            }
        }
    }

    /// @notice 过期零扣费终态归档（无许可・永不锁仓・永不追扣）：区分「未发车超时」与「已发车超 120s 未结算核销」，补齐 daySettled 与 dayStatus 终态闭环
    function finalizeExpired(uint256 targetDay) external nonReentrant {
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        StageMeta storage st = stages[targetDay];
        uint256 n = uint256(st.userCount);
        require(n > 0, "NOT_STAGED");
        require(!daySettled[targetDay], "ALREADY_SETTLED");

        RaceResult storage rr = raceResults[targetDay];
        address[] storage users = stagedUsers[targetDay];

        if (!rr.fired) {
            require(block.timestamp > uint256(st.fireDeadline), "FIRE_NOT_EXPIRED");
            daySettled[targetDay] = true;
            for (uint256 i = 0; i < n; ) {
                dayStatus[targetDay][users[i]] = STATUS_TAIL_SKIPPED;
                emit OrderSkipped(targetDay, users[i], 21);
                unchecked {
                    ++i;
                }
            }
            emit BatchUnfiredExpired(targetDay, n);
            return;
        }

        require(block.timestamp > uint256(st.openTs) + SETTLE_WINDOW, "SETTLE_NOT_EXPIRED");
        daySettled[targetDay] = true;
        if (targetDay > lastExecutedDay) {
            lastExecutedDay = targetDay;
        }

        if (rr.aborted) {
            for (uint256 i = 0; i < n; ) {
                dayStatus[targetDay][users[i]] = STATUS_ABORTED;
                emit AbortShareSettled(targetDay, users[i], 0);
                unchecked {
                    ++i;
                }
            }
        } else {
            uint64 wMask = rr.wonMask;
            uint64 fMask = rr.failMask;
            for (uint256 i = 0; i < n; ) {
                address u = users[i];
                uint64 bit = uint64(1) << uint64(i);
                if ((wMask & bit) != 0) {
                    dayStatus[targetDay][u] = STATUS_SUCCESS;
                    emit OrderExecuted(targetDay, u, true, 0, 0);
                } else if ((fMask & bit) != 0) {
                    dayStatus[targetDay][u] = STATUS_FAILED;
                    emit OrderExecuted(targetDay, u, false, 0, 0);
                } else {
                    dayStatus[targetDay][u] = STATUS_TAIL_SKIPPED;
                    emit OrderSkipped(targetDay, u, 20);
                }
                unchecked {
                    ++i;
                }
            }
        }
        emit BatchSettlementExpired(targetDay, rr.wonCount, rr.breachCount, rr.aborted);
    }

    function _stagePrecheck(
        uint256 targetDay,
        BurnIntent calldata o,
        uint256 reqDeadline,
        uint256 minBatchGasPriceWei,
        uint256 minViableCost,
        uint256 currentEpoch,
        uint256 minStake,
        uint256 feeBpsSnap
    ) private view returns (uint8) {
        if (o.user == address(0)) return 1;
        if (o.targetDay != targetDay) return 12;
        if (dayStatus[targetDay][o.user] != STATUS_UNUSED) return 2;
        if (usedIntentNonce[o.user][o.intentNonce]) return 3;
        if (o.deadline != reqDeadline) return 4;
        if (o.maxGasPriceWei < minBatchGasPriceWei || o.maxGasPriceWei > HARD_MAX_GAS_PRICE) return 5;
        if (feeBpsSnap > o.maxFeeBps) return 6;
        if (o.maxTotalCostWei < minViableCost || o.maxTotalCostWei > type(uint128).max) return 13;
        if (balances[o.user] < o.maxTotalCostWei) return 10;
        if (o.user.codehash != EXPECTED_DELEGATE_CODEHASH) return 8;
        if (!_verifyIntentSig(targetDay, o)) return 9;
        if (ILgnsBurnGate(BURN_GATE).burnEpochOf(o.user) == currentEpoch) return 11;
        if (IERC20(LGNS).balanceOf(o.user) < FIXED_LGNS) return 14;
        if (ILgnsBurnGate(BURN_GATE).stakeOf(o.user) < minStake) return 15;
        return 0;
    }

    function _verifyIntentSig(uint256 targetDay, BurnIntent calldata o) private view returns (bool) {
        if (o.v != 27 && o.v != 28) return false;
        if (o.r == bytes32(0) || uint256(o.s) == 0 || uint256(o.s) > SECP256K1N_HALF) return false;
        bytes32 structHash = keccak256(
            abi.encode(
                BURN_INTENT_TYPEHASH,
                o.user,
                address(this),
                DELEGATE,
                targetDay,
                o.deadline,
                o.maxGasPriceWei,
                o.maxTotalCostWei,
                o.maxFeeBps,
                o.intentNonce
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
        address signer = ecrecover(digest, o.v, o.r, o.s);
        return signer != address(0) && signer == o.user;
    }

    function getStagedUsers(uint256 targetDay) external view returns (address[] memory) {
        return stagedUsers[targetDay];
    }

    function claimRelayerCredit(address to, uint256 amount) external onlyRelayer nonReentrant {
        require(to != address(0) && to != address(this), "BAD_TO");
        require(amount > 0 && relayerCredit >= amount, "INSUFFICIENT_CREDIT");
        relayerCredit -= amount;
        _safeTransfer(DAI, to, amount);
        require(
            IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit + protocolFeeCredit,
            "INVARIANT"
        );
        emit RelayerCreditClaimed(msg.sender, to, amount);
    }

    function claimProtocolFee(address to, uint256 amount) external onlyOwner nonReentrant {
        require(to != address(0) && to != address(this), "BAD_TO");
        require(amount > 0 && protocolFeeCredit >= amount, "INSUFFICIENT_FEE");
        protocolFeeCredit -= amount;
        _safeTransfer(DAI, to, amount);
        require(
            IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit + protocolFeeCredit,
            "INVARIANT"
        );
        emit ProtocolFeeClaimed(msg.sender, to, amount);
    }

    function _safeTransfer(address token, address to, uint256 value) private {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(IERC20.transfer.selector, to, value));
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "TRANSFER_FAIL");
    }

    function _safeTransferFrom(address token, address from, address to, uint256 value) private {
        (bool ok, bytes memory data) = token.call(
            abi.encodeWithSelector(IERC20.transferFrom.selector, from, to, value)
        );
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "TRANSFER_FROM_FAIL");
    }

    function setRelayer(address newRelayer) external onlyOwner {
        require(newRelayer != address(0), "ZERO_RELAYER");
        require(!isLockWindow(), "LOCK_WINDOW");
        address old = relayer;
        relayer = newRelayer;
        emit RelayerUpdated(old, newRelayer);
    }

    function setFeeBps(uint256 newFeeBps) external onlyOwner {
        require(newFeeBps <= HARD_MAX_FEE_BPS, "FEE_TOO_HIGH");
        require(!isLockWindow(), "LOCK_WINDOW");
        uint256 old = feeBps;
        feeBps = newFeeBps;
        emit FeeBpsUpdated(old, newFeeBps);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "ZERO_OWNER");
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        require(msg.sender == pendingOwner, "ONLY_PENDING");
        address old = owner;
        owner = pendingOwner;
        pendingOwner = address(0);
        emit OwnershipTransferred(old, owner);
    }
}
