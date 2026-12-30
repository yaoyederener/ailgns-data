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

interface IBurnOnly7702Delegate {
    function burn500(BurnIntent calldata intent) external returns (bool);
}

/// @title BurnOnly7702Delegate — 极窄白名单 EIP-7702 临时委托合约（零存储、不可升级、仅限每日 11:59 限时 15 秒窗口内销毁 500 LGNS 换算力）
/// @notice 安全不变量：
///   1. 零状态存储变量（0 storage slot 写入，彻底避免与 EOA 任何潜在存储槽冲突）；
///   2. 全部目标合约地址、链 ID（6714）、固定销毁量（500 LGNS）与唯一调用方（POOL_EXECUTOR）写死为编译期常量 / immutable，不可升级、不可篡改；
///   3. 无 receive、无 fallback、无转账、无任意 call/delegatecall、无自毁（Anubis 链 DAI 为 ERC-20 预编译资产，不经 EOA receive 回调）；
///   4. 独立校验 EIP-712 签名（绑定 user、pool、delegate、targetDay、deadline、费用上限与 intentNonce）以及 [openTs, min(deadline, openTs + 15)] 15 秒严格窗口；
///   5. 仅在当前 LGNS 授权不足 500 时做精准 500 LGNS 授权（消费完归零，不留多余授权），且复核算力实增后方返回 true。
contract BurnOnly7702Delegate {
    address public constant LGNS = 0x4D1D808a081FdAc440703b3765FC61f8028C06B8;
    address public constant POWER_LEDGER = 0x9E68F61E2615cc1D2C4a2D0026bFc1EBFdf68C1b;
    address public constant BURN_GATE = 0xb975Fd9B03fF440d6a43a52A7F072154CB520a4B;
    address public constant CLOCK = 0x6C5352E15A8327C3F44898FE220100Edc2989C58;

    uint256 public constant FIXED_LGNS = 500_000_000_000; // 500 LGNS (9 decimals)
    uint256 public constant EXPECTED_CHAIN_ID = 6714;
    uint256 public constant MAX_WINDOW_SECONDS = 15;

    bytes32 public constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant DOMAIN_NAME_HASH = keccak256("AiLGNS BurnOnly7702");
    bytes32 public constant DOMAIN_VERSION_HASH = keccak256("1");
    bytes32 public constant BURN_INTENT_TYPEHASH =
        keccak256(
            "Burn500Intent(address user,address pool,address delegate,uint256 targetDay,uint256 deadline,uint256 maxGasPriceWei,uint256 maxTotalCostWei,uint256 maxFeeBps,uint256 intentNonce)"
        );
    uint256 private constant SECP256K1N_HALF =
        0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    address public immutable POOL_EXECUTOR;
    address public immutable SELF_ADDR;
    bytes32 public immutable DOMAIN_SEPARATOR;

    constructor(address poolExecutor_) {
        require(poolExecutor_ != address(0), "ZERO_POOL");
        POOL_EXECUTOR = poolExecutor_;
        SELF_ADDR = address(this);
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

    /// @notice 唯一执行入口：仅允许 POOL_EXECUTOR 在严格 15 秒窗口内凭用户亲笔 EIP-712 签名调用
    function burn500(BurnIntent calldata intent) external returns (bool) {
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        require(address(this) != SELF_ADDR, "NO_DIRECT_CALL");
        require(msg.sender == POOL_EXECUTOR, "ONLY_POOL");
        require(intent.user == address(this), "USER_MISMATCH");
        require(IClock(CLOCK).currentDay() == intent.targetDay, "WRONG_DAY");

        uint256 openTs = IClock(CLOCK).dayStart(intent.targetDay) + ILgnsBurnGate(BURN_GATE).DAILY_OPENS_AFTER();
        require(
            block.timestamp >= openTs &&
                block.timestamp <= intent.deadline &&
                block.timestamp <= openTs + MAX_WINDOW_SECONDS,
            "OUT_OF_WINDOW"
        );
        require(tx.gasprice <= intent.maxGasPriceWei, "GAS_TOO_HIGH");

        require(intent.v == 27 || intent.v == 28, "BAD_V");
        require(intent.r != bytes32(0) && uint256(intent.s) != 0 && uint256(intent.s) <= SECP256K1N_HALF, "BAD_RS");

        bytes32 structHash = keccak256(
            abi.encode(
                BURN_INTENT_TYPEHASH,
                address(this),
                POOL_EXECUTOR,
                SELF_ADDR,
                intent.targetDay,
                intent.deadline,
                intent.maxGasPriceWei,
                intent.maxTotalCostWei,
                intent.maxFeeBps,
                intent.intentNonce
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
        address signer = ecrecover(digest, intent.v, intent.r, intent.s);
        require(signer != address(0) && signer == address(this), "BAD_SIG");

        uint256 curAllow = IERC20(LGNS).allowance(address(this), POWER_LEDGER);
        if (curAllow < FIXED_LGNS) {
            if (curAllow > 0) {
                _safeApprove(LGNS, POWER_LEDGER, 0);
            }
            _safeApprove(LGNS, POWER_LEDGER, FIXED_LGNS);
        }

        uint256 expectedPowerGain = (FIXED_LGNS * IPowerLedger(POWER_LEDGER).lgnsPowerRate()) / 1e9;
        require(expectedPowerGain > 0, "BAD_RATE");
        uint256 qBefore = IPowerLedger(POWER_LEDGER).queuedPowerOf(address(this));
        IPowerLedger(POWER_LEDGER).burnForPower(FIXED_LGNS);
        uint256 qAfter = IPowerLedger(POWER_LEDGER).queuedPowerOf(address(this));
        require(qAfter >= qBefore + expectedPowerGain, "NO_POWER_GAIN");

        return true;
    }

    function _safeApprove(address token, address spender, uint256 value) private {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(IERC20.approve.selector, spender, value));
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "APPROVE_FAIL");
    }
}

/// @title AilgnsBurn7702Pool — 非托管 11:59 LGNS 销毁散户反垄断拼车池（方案 B：成功实耗 Gas + 10% 服务费 · 满额早退 12 gwei 两阶段极低人头均摊 · 恶意临阵撤币自负废气 · 未执行严格 0 扣费）
/// @notice 十大资金与状态机硬不变量：
///   I-01: IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit + protocolFeeCredit 在任意操作后恒成立；
///   I-02: 每批用户扣款总和严格等于 relayerCredit 增量（实耗 Gas 报销）+ protocolFeeCredit 增量（成功 10% 服务费），热中继与冷管理员分账 pull 提取；
///   I-03: 每个 (user, targetDay) 仅允许一次有效结算（UNUSED -> PROCESSING -> SUCCESS / FAILED / ABORTED）且 intentNonce 永久防重；
///   I-04: Pool 独立校验与 Delegate 完全一致的 EIP-712 Burn500Intent 签名，绑定费用上限、服务费比例上限（maxFeeBps）与 Gas 上限；
///   I-05: 仅允许在 [openTs, min(deadline, openTs + 15)] 严格窗口执行；
///   I-06: 预检强制要求 balances[user] >= maxTotalCostWei >= worstGas + worstGas * feeBps / 10_000，既保证用户实扣永不超签名封顶，又杜绝低押金套取中继器 Gas 垫资；
///   I-07: 满额早退采用两阶段极低分摊（高价仅存 1 个 calldata 哈希、早退时间偏移、费率快照与实际早退气耗，3 秒后 12 gwei 严按正常预检资格验签并按全队人数均摊、0% 服务费、50 户约 8–9 DAI；满额早退未结算期间短窗隔离存取防止套利或误扣新入金，最长 90 秒自动解锁）；部分成交尾单与预检未入场订单严格 0 扣费（lastExecutedDay 防重放转早退）；已亲笔签名却临阵转走 500 LGNS 或撤质押的违约号自负极低废气报销中继（0% 服务费），彻底杜绝零成本刷干中继钱包攻击；
///   I-08: 不轻信子调用返回值，Pool 与 Delegate 双重独立核验 PowerLedger.queuedPowerOf 实增 >= expectedPowerGain 且 burnEpochOf == currentEpoch；
///   I-09: 提现仅在由 Clock 自动判定的 [openTs - 45, openTs + 30) 75 秒发车锁窗（或发生未结算满额早退时最长至 openTs + 90 秒、结算完成立即解锁）内暂停，无管理员冻结开关，提供 withdrawTo 并禁止转回本池地址；
///   I-10: 构造函数直接部署不可升级 DELEGATE 并固化 EXPECTED_DELEGATE_CODEHASH，严禁任何可触碰 DAI 押金的管理员救援函数。
contract AilgnsBurn7702Pool {
    address public constant DAI = 0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14;
    address public constant LGNS = 0x4D1D808a081FdAc440703b3765FC61f8028C06B8;
    address public constant POWER_LEDGER = 0x9E68F61E2615cc1D2C4a2D0026bFc1EBFdf68C1b;
    address public constant BURN_GATE = 0xb975Fd9B03fF440d6a43a52A7F072154CB520a4B;
    address public constant CLOCK = 0x6C5352E15A8327C3F44898FE220100Edc2989C58;

    uint256 public constant FIXED_LGNS = 500_000_000_000;
    uint256 public constant EXPECTED_CHAIN_ID = 6714;
    uint256 public constant MAX_WINDOW_SECONDS = 15;
    uint256 public constant LOCK_BEFORE_OPEN = 45;
    uint256 public constant LOCK_AFTER_OPEN = 30;

    uint256 public constant MAX_BATCH_SIZE = 55;
    uint256 public constant PER_USER_CALL_GAS = 280_000;
    uint256 public constant OVERHEAD_GAS_PER_WIN = 46_000;
    uint256 public constant OVERHEAD_GAS_PER_BREACH = 30_000;
    uint256 public constant MAX_BILLED_GAS_PER_WIN = 295_000;
    uint256 public constant MIN_LOOP_GAS_LEFT = PER_USER_CALL_GAS + 110_000;
    uint256 public constant HARD_MAX_GAS_PRICE = 3_000_000 gwei;
    uint256 public constant BPS_DENOM = 10_000;
    uint256 public constant DEFAULT_FEE_BPS = 1_000;        // 默认成功加收实耗 Gas 的 10%（早退/失败 0%）
    uint256 public constant HARD_MAX_FEE_BPS = 2_000;       // 合约硬顶 20%，不可超越且受用户签名 maxFeeBps 约束
    uint256 public constant ABORT_SETTLE_WINDOW = 90;       // 满额早退延迟分摊最迟须在开闸后 90 秒内完成（正常 2–3 秒内完成即刻解锁，超时自动释放）
    uint256 public constant ABORT_CALLDATA_GAS_PER_ORDER = 4_850;
    uint256 public constant ABORT_STORAGE_OVERHEAD_GAS = 56_000;
    uint256 public constant MAX_ABORT_GAS_PER_USER = 115_000;

    uint8 public constant STATUS_UNUSED = 0;
    uint8 public constant STATUS_PROCESSING = 1;
    uint8 public constant STATUS_SUCCESS = 2;
    uint8 public constant STATUS_FAILED = 3;
    uint8 public constant STATUS_ABORTED = 4;

    struct AbortedBatch {
        bytes32 ordersHash;
        uint48 openTs;
        uint32 gasUsed;
        uint128 gasPriceWei;
        uint16 orderCount;
        bool settled;
        uint8 abortOffset;
        uint16 feeBpsSnap;
    }

    bytes32 public constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant DOMAIN_NAME_HASH = keccak256("AiLGNS BurnOnly7702");
    bytes32 public constant DOMAIN_VERSION_HASH = keccak256("1");
    bytes32 public constant BURN_INTENT_TYPEHASH =
        keccak256(
            "Burn500Intent(address user,address pool,address delegate,uint256 targetDay,uint256 deadline,uint256 maxGasPriceWei,uint256 maxTotalCostWei,uint256 maxFeeBps,uint256 intentNonce)"
        );
    uint256 private constant SECP256K1N_HALF =
        0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    address public immutable DELEGATE;
    bytes32 public immutable EXPECTED_DELEGATE_CODEHASH;
    bytes32 public immutable DELEGATE_DOMAIN_SEPARATOR;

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
    mapping(uint256 => AbortedBatch) public abortedBatches;
    uint256 public lastExecutedDay;

    uint256 private _lock = 1;

    event Deposited(address indexed user, uint256 amount, uint256 newBalance);
    event Withdrawn(address indexed user, address indexed to, uint256 amount, uint256 newBalance);
    event BatchEarlyAborted(
        uint256 indexed targetDay,
        uint256 burnedToday,
        uint256 dailyMax,
        uint256 orderCount,
        bytes32 ordersHash,
        uint256 abortGasUsed,
        uint256 gasPriceWei
    );
    event AbortShareSettled(uint256 indexed targetDay, address indexed user, uint256 chargedWei);
    event AbortedBatchSettled(
        uint256 indexed targetDay,
        uint256 settledCount,
        uint256 totalRecoveredWei,
        uint256 perUserShareWei
    );
    event BatchLowGasStop(uint256 indexed targetDay, uint256 processedCount, uint256 totalCount, uint256 gasRemaining);
    event OrderSkipped(uint256 indexed targetDay, address indexed user, uint8 reasonCode);
    event OrderExecuted(
        uint256 indexed targetDay,
        address indexed user,
        bool success,
        uint256 chargedWei,
        uint256 billedGas
    );
    event BatchFinished(
        uint256 indexed targetDay,
        uint256 submittedCount,
        uint256 wonCount,
        uint256 totalChargedWei,
        uint256 gasPriceWei
    );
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

    constructor(address owner_, address relayer_) {
        require(owner_ != address(0) && relayer_ != address(0), "ZERO_ADDR");
        owner = owner_;
        relayer = relayer_;
        feeBps = DEFAULT_FEE_BPS;

        BurnOnly7702Delegate d = new BurnOnly7702Delegate(address(this));
        DELEGATE = address(d);
        EXPECTED_DELEGATE_CODEHASH = keccak256(abi.encodePacked(hex"ef0100", address(d)));
        DELEGATE_DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                EIP712_DOMAIN_TYPEHASH,
                DOMAIN_NAME_HASH,
                DOMAIN_VERSION_HASH,
                EXPECTED_CHAIN_ID,
                address(d)
            )
        );
    }

    /// @notice 存入 ERC-20 DAI 押金（Anubis 链 DAI 同时充当 Gas 余额；非发车锁窗外随时可全额提现；仅在满额早退待 12 gwei 结算的 2–3 秒短窗内暂缓新入金，防隔离新资金被上一场误扣）
    function deposit(uint256 amount) external nonReentrant {
        require(amount > 0, "ZERO_DEPOSIT");
        uint256 curDay = IClock(CLOCK).currentDay();
        require(!_isPendingAbort(curDay), "ABORT_SETTLING");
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

    function _isPendingAbort(uint256 day) private view returns (bool) {
        AbortedBatch storage ab = abortedBatches[day];
        return ab.ordersHash != bytes32(0) && !ab.settled && block.timestamp <= uint256(ab.openTs) + ABORT_SETTLE_WINDOW;
    }

    /// @notice 返回当前是否处于每日 11:58:15–11:59:30 的 75 秒自动发车锁窗（若当日发生满额早退且尚未完成 12 gwei 结算，延长至结算完成或开闸后 90 秒自动解锁，管理员不可手动冻结）
    function isLockWindow() public view returns (bool) {
        uint256 day = IClock(CLOCK).currentDay();
        uint256 openTs = IClock(CLOCK).dayStart(day) + ILgnsBurnGate(BURN_GATE).DAILY_OPENS_AFTER();
        if (block.timestamp >= openTs - LOCK_BEFORE_OPEN && block.timestamp < openTs + LOCK_AFTER_OPEN) {
            return true;
        }
        return _isPendingAbort(day);
    }

    /// @notice 提现个人 DAI 押金回本地址
    function withdraw(uint256 amount) external nonReentrant {
        _withdraw(msg.sender, msg.sender, amount);
    }

    /// @notice 提现个人 DAI 押金至指定安全地址（禁止转回本池地址，任何时刻锁窗外 100% 可提）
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
        require(IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit + protocolFeeCredit, "INVARIANT");
        emit Withdrawn(user, to, amount, balances[user]);
    }

    /// @notice 11:59:00 批量发车入口：成功按实耗 Gas + 10% 服务费结账；满额早退只存 1 笔 calldata 哈希，3 秒后 12 gwei 延迟均摊（50 户每人仅约 5–6 DAI、0% 服务费）
    function executeBatch(uint256 targetDay, BurnIntent[] calldata orders)
        external
        onlyRelayer
        nonReentrant
        returns (uint256 wonCount)
    {
        uint256 gStart = gasleft();
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        uint256 n = orders.length;
        require(n > 0 && n <= MAX_BATCH_SIZE, "BAD_LEN");
        require(tx.gasprice <= HARD_MAX_GAS_PRICE, "GAS_HARD_CAP");
        require(IClock(CLOCK).currentDay() == targetDay, "WRONG_DAY");

        uint256 openTs = IClock(CLOCK).dayStart(targetDay) + ILgnsBurnGate(BURN_GATE).DAILY_OPENS_AFTER();
        require(block.timestamp >= openTs && block.timestamp <= openTs + MAX_WINDOW_SECONDS, "OUT_OF_WINDOW");

        // 第 1 行满额早退保护：仅当当日尚未走过正常执行路径（防部分成交尾单重试误转早退）且未登记过早退时，存 1 份 calldata 哈希 + 早退时刻偏移 + 费率快照 + 实测气耗即秒退，随后由 settleAbortedBatch 在 12 gwei 下严验入场资格均摊
        uint256 dailyMax = ILgnsBurnGate(BURN_GATE).dailyMaximumLgns();
        uint256 burnedToday = ILgnsBurnGate(BURN_GATE).burnedLgnsToday();
        if (burnedToday + FIXED_LGNS > dailyMax) {
            if (abortedBatches[targetDay].ordersHash == bytes32(0) && lastExecutedDay != targetDay) {
                bytes32 batchHash = keccak256(msg.data[4:]);
                uint256 gMeasured = gStart > gasleft() ? (gStart - gasleft()) : 0;
                uint256 gAbortUsed = gMeasured + 21_000 + (n * ABORT_CALLDATA_GAS_PER_ORDER) + ABORT_STORAGE_OVERHEAD_GAS;
                uint256 gAbortCap = n * MAX_ABORT_GAS_PER_USER;
                if (gAbortUsed > gAbortCap) {
                    gAbortUsed = gAbortCap;
                }
                abortedBatches[targetDay] = AbortedBatch({
                    ordersHash: batchHash,
                    openTs: uint48(openTs),
                    gasUsed: uint32(gAbortUsed),
                    gasPriceWei: uint128(tx.gasprice),
                    orderCount: uint16(n),
                    settled: false,
                    abortOffset: uint8(block.timestamp - openTs),
                    feeBpsSnap: uint16(feeBps)
                });
                emit BatchEarlyAborted(targetDay, burnedToday, dailyMax, n, batchHash, gAbortUsed, tx.gasprice);
            } else {
                emit BatchEarlyAborted(targetDay, burnedToday, dailyMax, n, bytes32(0), 0, tx.gasprice);
            }
            return 0;
        }

        // 标记当日已进入正常发车执行路径，禁止后续重试把部分成交耗尽名额后的尾单重新登记为满额早退扣费
        if (lastExecutedDay != targetDay) {
            lastExecutedDay = targetDay;
        }

        uint256 remainingLgns = dailyMax - burnedToday;
        uint256 currentEpoch = IClock(CLOCK).currentEpoch();
        uint256 minStake = ILgnsBurnGate(BURN_GATE).minimumStake();
        uint256 expectedPowerGain = (FIXED_LGNS * IPowerLedger(POWER_LEDGER).lgnsPowerRate()) / 1e9;
        require(expectedPowerGain > 0, "BAD_RATE");

        uint256 feeBpsSnap = feeBps;
        uint256 batchRelayerCredit = 0;
        uint256 batchFeeCredit = 0;

        for (uint256 i = 0; i < n; ) {
            if (remainingLgns < FIXED_LGNS) {
                break; // 剩余名额耗尽，立即止损，排后未执行用户保持 UNUSED 且严格 0 扣费
            }
            if (gasleft() < MIN_LOOP_GAS_LEFT) {
                emit BatchLowGasStop(targetDay, i, n, gasleft());
                break; // 剩余 Gas 不足完整执行单户，安全早停，尾单保持 UNUSED 且严格 0 扣费
            }

            (bool won, uint256 relayerPart, uint256 feePart) = _processOne(
                targetDay,
                orders[i],
                currentEpoch,
                minStake,
                expectedPowerGain,
                feeBpsSnap
            );
            if (won) {
                remainingLgns -= FIXED_LGNS;
                unchecked {
                    ++wonCount;
                }
            }
            if (relayerPart > 0) {
                batchRelayerCredit += relayerPart;
            }
            if (feePart > 0) {
                batchFeeCredit += feePart;
            }

            unchecked {
                ++i;
            }
        }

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
        emit BatchFinished(targetDay, n, wonCount, batchRelayerCredit + batchFeeCredit, tx.gasprice);
    }

    /// @notice 两阶段满额早退延迟分摊（在 11:59 后 12 gwei 正常气价下执行，严校验 calldata 哈希、早退时刻有效期、偿付与费率上限、白名单 7702 委托与 EIP-712 签名，按原始全队人数均摊、0% 服务费；未通过正常入场预检者严格 0 扣费且保持 UNUSED）
    function settleAbortedBatch(uint256 targetDay, BurnIntent[] calldata orders)
        external
        onlyRelayer
        nonReentrant
        returns (uint256 settledCount, uint256 totalRecovered)
    {
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        AbortedBatch storage ab = abortedBatches[targetDay];
        require(ab.ordersHash != bytes32(0), "NO_ABORT");
        require(!ab.settled, "ALREADY_SETTLED");
        require(block.timestamp <= uint256(ab.openTs) + ABORT_SETTLE_WINDOW, "SETTLE_EXPIRED");
        require(keccak256(msg.data[4:]) == ab.ordersHash, "HASH_MISMATCH");

        ab.settled = true;

        uint256 n = orders.length;
        require(n == uint256(ab.orderCount) && n > 0, "BAD_COUNT");

        uint256 abortGp = uint256(ab.gasPriceWei);
        uint256 abortExecTs = uint256(ab.openTs) + uint256(ab.abortOffset);
        uint256 abortFeeBps = uint256(ab.feeBpsSnap);
        uint256 baseShare = (uint256(ab.gasUsed) * abortGp) / n;
        uint256 worstGas = MAX_BILLED_GAS_PER_WIN * abortGp;
        uint256 worstCost = worstGas + (worstGas * abortFeeBps) / BPS_DENOM;

        for (uint256 i = 0; i < n; ) {
            BurnIntent calldata o = orders[i];
            if (_abortEligible(targetDay, o, abortExecTs, abortGp, abortFeeBps, worstCost)) {
                dayStatus[targetDay][o.user] = STATUS_ABORTED;
                usedIntentNonce[o.user][o.intentNonce] = true;

                uint256 userCap = baseShare <= o.maxTotalCostWei ? baseShare : o.maxTotalCostWei;
                uint256 deduct = userCap <= balances[o.user] ? userCap : balances[o.user];
                if (deduct > 0) {
                    balances[o.user] -= deduct;
                    totalUserBalances -= deduct;
                    totalRecovered += deduct;
                }
                unchecked {
                    ++settledCount;
                }
                emit AbortShareSettled(targetDay, o.user, deduct);
            }
            unchecked {
                ++i;
            }
        }

        if (totalRecovered > 0) {
            relayerCredit += totalRecovered;
        }
        require(
            IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit + protocolFeeCredit,
            "INVARIANT"
        );
        emit AbortedBatchSettled(targetDay, settledCount, totalRecovered, baseShare);
    }

    function _abortEligible(
        uint256 targetDay,
        BurnIntent calldata o,
        uint256 abortExecTs,
        uint256 abortGp,
        uint256 abortFeeBps,
        uint256 worstCost
    ) private view returns (bool) {
        if (o.user == address(0)) return false;
        if (o.targetDay != targetDay) return false;
        if (dayStatus[targetDay][o.user] != STATUS_UNUSED) return false;
        if (usedIntentNonce[o.user][o.intentNonce]) return false;
        if (abortExecTs > o.deadline) return false;
        if (abortGp > o.maxGasPriceWei) return false;
        if (abortFeeBps > o.maxFeeBps) return false;
        if (o.user.codehash != EXPECTED_DELEGATE_CODEHASH) return false;
        if (o.maxTotalCostWei == 0 || o.maxTotalCostWei < worstCost) return false;
        if (balances[o.user] < o.maxTotalCostWei) return false;
        return _verifyIntentSig(targetDay, o);
    }

    function _processOne(
        uint256 targetDay,
        BurnIntent calldata o,
        uint256 currentEpoch,
        uint256 minStake,
        uint256 expectedPowerGain,
        uint256 feeBpsSnap
    ) private returns (bool won, uint256 relayerPart, uint256 feePart) {
        // 将 g0 置于 _processOne 入口：完整计入预检、ecrecover、余额/质押检查与 SSTORE
        uint256 g0 = gasleft();

        uint8 skipReason = _precheckOrder(targetDay, o, feeBpsSnap);
        if (skipReason != 0) {
            emit OrderSkipped(targetDay, o.user, skipReason);
            return (false, 0, 0);
        }

        // 以下检查均发生在 EIP-712 验签与押金检查通过之后：若用户临阵转走 500 LGNS / 撤老质押 / 本周期已烧，只扣取极低实际耗气报销中继（0% 服务费），杜绝恶意刷干中继钱包
        if (ILgnsBurnGate(BURN_GATE).burnEpochOf(o.user) == currentEpoch) {
            return _settleSelfBreach(targetDay, o, g0, 11);
        }
        if (IERC20(LGNS).balanceOf(o.user) < FIXED_LGNS) {
            return _settleSelfBreach(targetDay, o, g0, 14);
        }
        if (ILgnsBurnGate(BURN_GATE).stakeOf(o.user) < minStake) {
            return _settleSelfBreach(targetDay, o, g0, 15);
        }

        // 状态机先落 PROCESSING（I-03），防止同日重入或跨批重复执行
        dayStatus[targetDay][o.user] = STATUS_PROCESSING;

        uint256 qBefore = IPowerLedger(POWER_LEDGER).queuedPowerOf(o.user);
        bool subOk = false;
        try IBurnOnly7702Delegate(o.user).burn500{gas: PER_USER_CALL_GAS}(o) returns (bool ret) {
            subOk = ret;
        } catch {}

        uint256 qAfter = IPowerLedger(POWER_LEDGER).queuedPowerOf(o.user);
        uint256 epAfter = ILgnsBurnGate(BURN_GATE).burnEpochOf(o.user);

        // I-08: 独立链上结果复核，绝不轻信返回值
        if (subOk && qAfter >= qBefore + expectedPowerGain && epAfter == currentEpoch) {
            dayStatus[targetDay][o.user] = STATUS_SUCCESS;
            usedIntentNonce[o.user][o.intentNonce] = true;

            // 在完成 usedIntentNonce 首次 SSTORE 后再采样 g1，使两次 20k SSTORE 均准确落入实测区间
            uint256 g1 = gasleft();
            uint256 gUsed = g0 > g1 ? (g0 - g1) : 0;
            uint256 billedGas = gUsed + OVERHEAD_GAS_PER_WIN;
            if (billedGas > MAX_BILLED_GAS_PER_WIN) {
                billedGas = MAX_BILLED_GAS_PER_WIN;
            }
            uint256 gasCost = billedGas * tx.gasprice;
            uint256 feeWei = (gasCost * feeBpsSnap) / BPS_DENOM;
            uint256 rawCost = gasCost + feeWei;
            uint256 capCost = rawCost <= o.maxTotalCostWei ? rawCost : o.maxTotalCostWei;
            uint256 charge = capCost <= balances[o.user] ? capCost : balances[o.user];

            // 优先足额结清中继器实耗 Gas 报销，余下部分记入冷管理员可提的平台 10% 服务费
            relayerPart = charge >= gasCost ? gasCost : charge;
            feePart = charge - relayerPart;

            balances[o.user] -= charge;
            totalUserBalances -= charge;
            emit OrderExecuted(targetDay, o.user, true, charge, billedGas);
            return (true, relayerPart, feePart);
        }

        // 单户执行期内自身原因回滚：仅按实耗废气报销中继（0% 平台服务费），防止恶意构造失败单耗干中继器
        return _settleSelfBreach(targetDay, o, g0, 0);
    }

    function _settleSelfBreach(
        uint256 targetDay,
        BurnIntent calldata o,
        uint256 g0,
        uint8 reasonCode
    ) private returns (bool won, uint256 relayerPart, uint256 feePart) {
        dayStatus[targetDay][o.user] = STATUS_FAILED;
        usedIntentNonce[o.user][o.intentNonce] = true;
        uint256 gFail = gasleft();
        uint256 gUsed = g0 > gFail ? (g0 - gFail) : 0;
        uint256 billedGas = gUsed + OVERHEAD_GAS_PER_BREACH;
        if (billedGas > MAX_BILLED_GAS_PER_WIN) {
            billedGas = MAX_BILLED_GAS_PER_WIN;
        }
        uint256 rawCost = billedGas * tx.gasprice;
        uint256 capCost = rawCost <= o.maxTotalCostWei ? rawCost : o.maxTotalCostWei;
        relayerPart = capCost <= balances[o.user] ? capCost : balances[o.user];
        if (relayerPart > 0) {
            balances[o.user] -= relayerPart;
            totalUserBalances -= relayerPart;
        }
        if (reasonCode != 0) {
            emit OrderSkipped(targetDay, o.user, reasonCode);
        }
        emit OrderExecuted(targetDay, o.user, false, relayerPart, billedGas);
        return (false, relayerPart, 0);
    }

    function _precheckOrder(uint256 targetDay, BurnIntent calldata o, uint256 feeBpsSnap) private view returns (uint8) {
        if (o.user == address(0)) return 1;
        if (o.targetDay != targetDay) return 12;
        if (dayStatus[targetDay][o.user] != STATUS_UNUSED) return 2;
        if (usedIntentNonce[o.user][o.intentNonce]) return 3;
        if (block.timestamp > o.deadline) return 4;
        if (tx.gasprice > o.maxGasPriceWei) return 5;
        if (feeBpsSnap > o.maxFeeBps) return 6;
        if (balances[o.user] == 0) return 7;
        // 强制校验该地址已准确委托至本池部署的极窄白名单 DELEGATE（已实测 Anubis 链 EXTCODEHASH == keccak256(0xef0100 || DELEGATE)）
        if (o.user.codehash != EXPECTED_DELEGATE_CODEHASH) return 8;
        if (!_verifyIntentSig(targetDay, o)) return 9;
        // I-06 & 偿付守恒：用户签名封顶与池内真实押金余额均须足额覆盖本档最坏实耗（含成功服务费），彻底杜绝低押金套取中继器 Gas 垫资
        uint256 worstGas = MAX_BILLED_GAS_PER_WIN * tx.gasprice;
        uint256 worstCost = worstGas + (worstGas * feeBpsSnap) / BPS_DENOM;
        if (o.maxTotalCostWei == 0 || o.maxTotalCostWei < worstCost) return 13;
        if (balances[o.user] < o.maxTotalCostWei) return 10;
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
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", DELEGATE_DOMAIN_SEPARATOR, structHash));
        address signer = ecrecover(digest, o.v, o.r, o.s);
        return signer != address(0) && signer == o.user;
    }

    /// @notice 热中继通过 pull 模式提取实耗 DAI Gas 报销（严禁触碰任何用户押金或平台 10% 服务费，禁止转回本池）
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

    /// @notice 仅冷管理员 owner 通过 pull 模式提取成功 10% 平台服务费收益（严禁触碰任何用户押金或中继 Gas 报销）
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

    /// @notice 仅允许 owner 更换发车中继地址（无权提取任何用户押金）
    function setRelayer(address newRelayer) external onlyOwner {
        require(newRelayer != address(0), "ZERO_RELAYER");
        address old = relayer;
        relayer = newRelayer;
        emit RelayerUpdated(old, newRelayer);
    }

    /// @notice 仅允许 owner 在 <= 20%（2000 bps）硬顶内调整成功 Gas 服务费比例（失败永远 0%，且受用户签名 maxFeeBps 约束）
    function setFeeBps(uint256 newFeeBps) external onlyOwner {
        require(newFeeBps <= HARD_MAX_FEE_BPS, "FEE_TOO_HIGH");
        uint256 old = feeBps;
        feeBps = newFeeBps;
        emit FeeBpsUpdated(old, newFeeBps);
    }

    /// @notice 两步所有权转移，防误操作丢权限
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
