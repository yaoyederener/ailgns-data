// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

interface IBurnBond {
    function claim(uint256 depositIndex) external;
    function getClaimable(address user, uint256 depositIndex) external view returns (uint256);
    function getLgnsPrice() external view returns (uint256);
    // Verified storage-backed cap getters on implementation 0x8AF6b33632725f6E30F8266DEb0835295332B626
    // 0x440f3da3 -> slot 172 (claimCap, 9 dec LGNS; 0 = unlimited)
    // 0xb5fb0640 -> slot 171 (claimCapWindow, seconds, e.g. 3600)
    // 0xf4f9e5b6 -> slot 173 (lastClaimWindow = block.timestamp / claimCapWindow)
    // 0xa07fa7a1 -> slot 174 (windowClaimed, raw slot — does NOT auto-reset on view!)
}

interface IBondClaim7702Delegate {
    function claimDeposit(uint8 poolId, uint256 depositIndex) external returns (uint256 claimedLgns);
}

struct BondClaimIntent {
    address user;
    uint8 poolId;               // 0 = burnBondFixed, 1 = burnBond
    uint256 indexOffset;        // starting depositIndex for bitmap bit 0
    uint256 depositMask;        // bitmap of up to 256 depositIndices relative to indexOffset
    uint256 validUntil;         // unix timestamp expiry (supports multi-hour auto-retry up to 7d)
    uint256 maxGasPriceWei;     // max gasPrice willing to pay
    uint256 maxCostPerWindowWei;// max total DAI charge in a single hourly window
    uint256 maxTotalCostWei;    // cumulative DAI charge cap across entire intent lifetime
    uint256 maxAbortCostWei;    // max DAI share on early abort (0 = strictly free on abort)
    uint256 maxPriceWei;        // max LGNS/DAI price (18 dec) user accepts for 1.5% service fee
    uint256 maxFeeBps;          // max protocol fee bps on claimed LGNS value (e.g. 150 = 1.5%)
    uint256 intentNonce;
    uint8 v;
    bytes32 r;
    bytes32 s;
}

struct StageOrder {
    BondClaimIntent intent;
    uint256[] depositIndices;   // subset of intent's depositMask to attempt in this window (<= MAX_TASKS_PER_USER)
}

/// @title BondClaim7702Delegate — 极窄白名单零存储只进不出 EIP-7702 销毁债券抢领委托合约
/// @notice 安全不变量：
///   1. 零状态存储变量（0 storage slot 写入，绝不污染用户 EOA 存储）；
///   2. 仅硬编码 2 个官方销毁债券合约（burnBondFixed / burnBond）、LGNS、链 ID 6714 与不可升级 POOL_EXECUTOR；
///   3. 无任何 transfer / transferFrom / approve / burn / arbitrary call / delegatecall / selfdestruct；
///   4. claimDeposit() 只会把用户自己的销毁债券利息直接领入用户自己的 EOA，无法转出或动用用户任何已有资产。
contract BondClaim7702Delegate {
    address public constant LGNS = 0x4D1D808a081FdAc440703b3765FC61f8028C06B8;
    address public constant BURN_BOND_FIXED = 0x3f403751975e1EB06d95901f7FF246513444E71F;
    address public constant BURN_BOND = 0x11b10C9827c5B7071E96fcAa143B4e6E86b17c69;
    uint256 public constant EXPECTED_CHAIN_ID = 6714;

    address public immutable POOL_EXECUTOR;
    address public immutable SELF_ADDR;

    constructor(address poolExecutor_) {
        require(poolExecutor_ != address(0), "ZERO_POOL");
        POOL_EXECUTOR = poolExecutor_;
        SELF_ADDR = address(this);
    }

    receive() external payable {
        require(address(this) != SELF_ADDR, "NO_DIRECT_ETH");
    }

    /// @notice 仅由不可升级 POOL_EXECUTOR 调用，把官方销毁债券单笔可领利息直接领入本 EOA 并返回实增 LGNS 数量
    function claimDeposit(uint8 poolId, uint256 depositIndex) external returns (uint256 claimedLgns) {
        if (msg.sender != POOL_EXECUTOR || address(this) == SELF_ADDR || block.chainid != EXPECTED_CHAIN_ID) {
            revert("UNAUTHORIZED");
        }
        address target;
        if (poolId == 0) {
            target = BURN_BOND_FIXED;
        } else if (poolId == 1) {
            target = BURN_BOND;
        } else {
            revert("BAD_POOL");
        }

        uint256 balBefore = IERC20(LGNS).balanceOf(address(this));
        IBurnBond(target).claim(depositIndex);
        uint256 balAfter = IERC20(LGNS).balanceOf(address(this));
        if (balAfter <= balBefore) {
            revert("NO_CLAIM");
        }
        return balAfter - balBefore;
    }
}

/// @title AilgnsBondClaim7702Pool — 非托管三阶段 24h 双池销毁债券抢领拼车池（固定价 + 涡轮销毁债券）
/// @notice 核心特性（已完整吸收前置架构预审 6 项硬约束）：
///   1. 严格资金守恒：DAI.balanceOf(this) >= totalUserBalances + relayerCredit + protocolFeeCredit，
///      reserved[user] <= balances[user]，intentSpent[key] + intentReserved[key] <= maxTotalCostWei；
///   2. 全局单用户单活跃窗口（跨 Fixed/BurnBond 两池互斥）+ 双重预算预留 + 随时提取未预留余额 + 过期提现自动释放；
///   3. 12 gwei 阶段 1 预绑 7702 并固化任务列表，整点阶段 2 仅 68 字节 calldata 链上装箱（Bin-Packing）跳过超额大单零浪费，
///      成功领币当场原子写入 intentDoneMask 永不重复抢领；
///   4. 价格双源防操纵：fireWindow 当场交叉核验官方 getLgnsPrice() 与 LGNS/DAI 深池现货价，偏差超 15% 或异常时服务费自动归零，
///      并受用户签名 maxPriceWei 与 maxFeeBps 双重硬封顶；
///   5. 独立链上取消（cancelIntent / invalidateNoncesBefore）+ 紧急暂停（永不阻断提现/结算/过期释放/取消）。
contract AilgnsBondClaim7702Pool {
    address public constant DAI = 0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14;
    address public constant LGNS = 0x4D1D808a081FdAc440703b3765FC61f8028C06B8;
    address public constant BURN_BOND_FIXED = 0x3f403751975e1EB06d95901f7FF246513444E71F;
    address public constant BURN_BOND = 0x11b10C9827c5B7071E96fcAa143B4e6E86b17c69;
    address public constant LGNS_DAI_POOL = 0x32A4586797E3f561F41C0F47CA57eD08D64f3dC0;

    uint256 public constant EXPECTED_CHAIN_ID = 6714;
    uint256 public constant STAGE_BEFORE_OPEN = 45;        // :59:15 起允许 stageWindow
    uint256 public constant FIRE_WINDOW_SEC = 15;          // :00:00..:00:15 竞速发车窗
    uint256 public constant SETTLE_WINDOW_SEC = 300;       // 开闸后最晚 300 秒内结算，超时无条件零扣费释放
    uint256 public constant MAX_INTENT_LIFETIME = 7 days + 1 hours; // 链上硬限制最长 7 天自动续抢有效期

    uint256 public constant MAX_TASKS_PER_BATCH = 40;
    uint256 public constant MAX_USERS_PER_BATCH = 40;
    uint256 public constant MAX_TASKS_PER_USER = 5;
    uint256 public constant MIN_CLAIMABLE_LGNS = 50_000_000_000; // 50 LGNS (9 dec, ~$6.4) 起抢防粉尘 DoS

    uint256 public constant PER_TASK_CALL_GAS = 240_000;
    uint256 public constant MIN_LOOP_GAS_LEFT = PER_TASK_CALL_GAS + 240_000; // 480k：覆盖最坏单轮(子调用240k+getClaimable80k+失败cap重读100k+存储)
    uint256 public constant PER_WINNER_TAIL_GAS = 26_000;  // 每名赢家循环后冷写 batchUserResults 预留（实测 ~22.4k）
    uint256 public constant WINNER_RESULT_STORE_GAS = 22_100; // 每名赢家 0->非零 SSTORE 实耗归属（同步计入 totalWinGasSum 避免与 outerGas 重复计费）
    uint256 public constant FIXED_TAIL_GAS = 90_000;       // 循环后 BatchMeta 写入 + BatchFired 事件 + 40 人扫描预留
    uint256 public constant MAX_CONSECUTIVE_FAILS = 2;
    uint256 public constant MAX_BILLED_GAS_PER_CLAIM = 210_000;  // 覆盖冷槽 claim 182k + intentDoneMask 20k + 日志
    uint256 public constant TX_OVERHEAD_FIRE_GAS = 90_000;
    uint256 public constant MAX_OUTER_GAS = 160_000;
    uint256 public constant ABORT_FIXED_GAS = 75_000;
    uint256 public constant MAX_ABORT_GAS_PER_USER = 25_000;

    uint256 public constant HARD_MAX_GAS_PRICE = 1_500_000 gwei; // 150 万 gwei 硬顶
    uint256 public constant BPS_DENOM = 10_000;
    uint256 public constant DEFAULT_FEE_BPS = 150;               // 1.5% 默认成功服务费
    uint256 public constant HARD_MAX_FEE_BPS = 500;              // 5% 合约硬顶

    // 价格安全参数：深池最低深度 + 双源最大允许偏差 15%
    uint256 public constant MIN_DEX_DAI_WEI = 50_000 ether;
    uint256 public constant MIN_DEX_LGNS_9 = 50_000_000_000_000; // 50,000 LGNS (9 dec)
    uint256 public constant MAX_PRICE_DEVIATION_BPS = 1_500;     // 15%
    uint256 public constant MAX_SANE_LGNS_PRICE_WEI = 100 ether; // 100 DAI/LGNS 合理硬顶

    // Official BurnBond raw selectors verified from bytecode 0x8AF6b336...
    bytes4 private constant SEL_CLAIM_CAP = 0x440f3da3;
    bytes4 private constant SEL_CLAIM_CAP_WINDOW = 0xb5fb0640;
    bytes4 private constant SEL_LAST_CLAIM_WINDOW = 0xf4f9e5b6;
    bytes4 private constant SEL_WINDOW_CLAIMED = 0xa07fa7a1;

    // 不可逆状态机：NONE -> STAGED -> FIRED / ABORTED -> SETTLED | EXPIRED
    uint8 public constant STATE_NONE = 0;
    uint8 public constant STATE_STAGED = 1;
    uint8 public constant STATE_FIRED = 2;
    uint8 public constant STATE_ABORTED = 3;
    uint8 public constant STATE_SETTLED = 4;
    uint8 public constant STATE_EXPIRED = 5;

    bytes32 public constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant DOMAIN_NAME_HASH = keccak256("AiLGNS BondClaim7702 V1");
    bytes32 public constant DOMAIN_VERSION_HASH = keccak256("1");
    bytes32 public constant BOND_INTENT_TYPEHASH =
        keccak256(
            "BondClaimIntent(address user,address pool,address delegate,uint8 poolId,uint256 indexOffset,uint256 depositMask,uint256 validUntil,uint256 maxGasPriceWei,uint256 maxCostPerWindowWei,uint256 maxTotalCostWei,uint256 maxAbortCostWei,uint256 maxPriceWei,uint256 maxFeeBps,uint256 intentNonce)"
        );
    uint256 private constant SECP256K1N_HALF =
        0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    struct BatchMeta {
        uint8 state;
        uint8 poolId;
        uint8 userCount;
        uint8 taskCount;
        uint16 feeBpsSnap;
        uint48 windowOpenTs;
        uint48 fireDeadline;
        uint48 settleDeadline;
        uint64 targetWindow;
        uint64 windowSecSnap;
        uint128 claimCapSnap;
        uint128 minMaxGasPriceWei;
        uint128 raceGasPriceWei;
        uint128 raceLgnsPriceWei; // 0 if oracle abnormal -> 0% service fee
        uint32 outerGas;
        uint32 abortGas;
        uint8 winningUsers;
        uint8 claimedTasks;
    }

    struct StagedUser {
        address user;
        bytes32 intentKey;
        uint128 reservedWei;
        uint128 maxAbortCostWei;
        uint128 maxPriceWei;
        uint64 validUntil;
        uint64 intentNonce;
        uint128 indexOffset;
    }

    struct StagedTask {
        uint8 userSlot;
        uint8 maskBit;
        uint64 depositIndex;
    }

    struct UserFireResult {
        uint128 claimedLgns;
        uint32 winGas;
        uint8 winCount;
    }

    address public immutable DELEGATE;
    bytes32 public immutable EXPECTED_DELEGATE_CODEHASH;
    bytes32 public immutable DOMAIN_SEPARATOR;

    address public owner;
    address public pendingOwner;
    address public relayer;
    uint256 public feeBps;
    bool public paused;

    mapping(address => uint256) public balances;
    mapping(address => uint256) public reserved;
    mapping(address => bytes32) public activeBatch; // 全局跨两池单用户单活跃批次
    uint256 public totalUserBalances;
    uint256 public relayerCredit;
    uint256 public protocolFeeCredit;

    mapping(bytes32 => uint256) public intentSpent;
    mapping(bytes32 => uint256) public intentReserved;
    mapping(bytes32 => uint256) public intentDoneMask;
    mapping(address => mapping(bytes32 => bool)) public canceledIntent;
    mapping(address => uint256) public minValidNonce;

    mapping(bytes32 => BatchMeta) public batches;
    mapping(bytes32 => StagedUser[]) private _batchUsers;
    mapping(bytes32 => StagedTask[]) private _batchTasks;
    mapping(bytes32 => mapping(uint8 => UserFireResult)) public batchUserResults;

    uint256 private _lock = 1;

    event Deposited(address indexed user, uint256 amount, uint256 newBalance);
    event Withdrawn(address indexed user, address indexed to, uint256 amount, uint256 newBalance);
    event IntentCanceled(address indexed user, bytes32 indexed intentKey);
    event NoncesInvalidated(address indexed user, uint256 newMinValidNonce);
    event OrderSkipped(bytes32 indexed batchId, address indexed user, uint8 reasonCode);
    event BatchStaged(
        bytes32 indexed batchId,
        uint8 indexed poolId,
        uint256 indexed targetWindow,
        uint256 userCount,
        uint256 taskCount,
        uint256 minMaxGasPriceWei
    );
    event BatchEarlyAborted(
        bytes32 indexed batchId,
        uint8 indexed poolId,
        uint256 indexed targetWindow,
        uint8 abortReason, // 1=cap_exhausted, 2=config_changed
        uint256 abortGasUsed,
        uint256 gasPriceWei
    );
    event TaskClaimed(
        bytes32 indexed batchId,
        address indexed user,
        uint256 depositIndex,
        uint256 claimedLgns,
        uint256 taskGas
    );
    event BatchFired(
        bytes32 indexed batchId,
        uint8 indexed poolId,
        uint256 indexed targetWindow,
        uint256 winningUsers,
        uint256 claimedTasks,
        uint256 gasPriceWei,
        uint256 validatedPriceWei
    );
    event UserSettled(
        bytes32 indexed batchId,
        address indexed user,
        uint256 claimedLgns,
        uint256 totalChargedWei,
        uint256 relayerPartWei,
        uint256 feePartWei
    );
    event BatchSettled(
        bytes32 indexed batchId,
        uint256 totalRelayerCreditWei,
        uint256 totalFeeCreditWei,
        bool aborted
    );
    event BatchExpired(bytes32 indexed batchId, uint8 prevState);
    event RelayerCreditClaimed(address indexed relayer, address indexed to, uint256 amount);
    event ProtocolFeeClaimed(address indexed owner, address indexed to, uint256 amount);
    event RelayerUpdated(address indexed oldRelayer, address indexed newRelayer);
    event FeeBpsUpdated(uint256 oldFeeBps, uint256 newFeeBps);
    event PausedUpdated(bool paused);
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

        BondClaim7702Delegate d = new BondClaim7702Delegate(address(this));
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

    // =========================================================================
    // View Helpers
    // =========================================================================

    function targetBondOf(uint8 poolId) public pure returns (address) {
        if (poolId == 0) return BURN_BOND_FIXED;
        if (poolId == 1) return BURN_BOND;
        revert("BAD_POOL");
    }

    function computeBatchId(uint8 poolId, uint256 targetWindow) public pure returns (bytes32) {
        return keccak256(abi.encode(poolId, targetWindow));
    }

    function availableBalance(address user) public view returns (uint256) {
        uint256 b = balances[user];
        uint256 r = reserved[user];
        return b > r ? (b - r) : 0;
    }

    function computeIntentKey(BondClaimIntent calldata o) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                BOND_INTENT_TYPEHASH,
                o.user,
                address(this),
                DELEGATE,
                o.poolId,
                o.indexOffset,
                o.depositMask,
                o.validUntil,
                o.maxGasPriceWei,
                o.maxCostPerWindowWei,
                o.maxTotalCostWei,
                o.maxAbortCostWei,
                o.maxPriceWei,
                o.maxFeeBps,
                o.intentNonce
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
    }

    function getBatchUsers(bytes32 batchId) external view returns (StagedUser[] memory) {
        return _batchUsers[batchId];
    }

    function getBatchTasks(bytes32 batchId) external view returns (StagedTask[] memory) {
        return _batchTasks[batchId];
    }

    function readBondCapConfig(uint8 poolId)
        public
        view
        returns (uint256 cap, uint256 winSec, uint256 lastWin, uint256 winClaimed)
    {
        address target = targetBondOf(poolId);
        cap = _staticReadUint(target, SEL_CLAIM_CAP);
        winSec = _staticReadUint(target, SEL_CLAIM_CAP_WINDOW);
        lastWin = _staticReadUint(target, SEL_LAST_CLAIM_WINDOW);
        winClaimed = _staticReadUint(target, SEL_WINDOW_CLAIMED);
    }

    function liveRemainingCap(uint8 poolId) public view returns (uint256) {
        (uint256 cap, uint256 winSec, uint256 lastWin, uint256 winClaimed) = readBondCapConfig(poolId);
        if (cap == 0) return type(uint256).max;
        if (winSec == 0) return 0;
        uint256 curWin = block.timestamp / winSec;
        uint256 used = (curWin == lastWin) ? winClaimed : 0;
        return used >= cap ? 0 : (cap - used);
    }

    // =========================================================================
    // User Escrow & Self-Service Controls (NEVER blocked by pause)
    // =========================================================================

    function deposit(uint256 amount) external nonReentrant {
        require(amount > 0, "ZERO_DEPOSIT");
        uint256 beforeBal = IERC20(DAI).balanceOf(address(this));
        _safeTransferFrom(DAI, msg.sender, address(this), amount);
        uint256 afterBal = IERC20(DAI).balanceOf(address(this));
        require(afterBal > beforeBal, "NO_CREDIT");
        uint256 received = afterBal - beforeBal;
        balances[msg.sender] += received;
        totalUserBalances += received;
        _assertSolvency(afterBal);
        emit Deposited(msg.sender, received, balances[msg.sender]);
    }

    function withdraw(uint256 amount) external nonReentrant {
        _withdraw(msg.sender, msg.sender, amount);
    }

    function withdrawTo(address to, uint256 amount) external nonReentrant {
        require(to != address(0) && to != address(this), "BAD_TO");
        _withdraw(msg.sender, to, amount);
    }

    /// @notice 若用户所在活跃批次已超时未发车或超时未结算，提现时自动零扣费释放预留，彻底不依赖 Keeper 在线
    function _withdraw(address user, address to, uint256 amount) private {
        require(to != address(0) && to != address(this), "BAD_TO");
        require(amount > 0, "ZERO_AMOUNT");

        bytes32 act = activeBatch[user];
        if (act != bytes32(0)) {
            _tryReleaseExpiredBatch(act);
        }

        uint256 avail = availableBalance(user);
        require(avail >= amount, "INSUFFICIENT_AVAILABLE");
        balances[user] -= amount;
        totalUserBalances -= amount;
        _safeTransfer(DAI, to, amount);
        _assertSolvency(IERC20(DAI).balanceOf(address(this)));
        emit Withdrawn(user, to, amount, balances[user]);
    }

    /// @notice 用户链上主动永久取消本人签发的某张 EIP-712 意图（按 msg.sender 隔离，绝不允许第三方恶意取消他人订单）
    function cancelIntent(bytes32 intentKey) external {
        require(intentKey != bytes32(0), "ZERO_KEY");
        canceledIntent[msg.sender][intentKey] = true;
        emit IntentCanceled(msg.sender, intentKey);
    }

    /// @notice 用户批量作废所有 < newMinValidNonce 的历史未执行意图（防越界自锁 uint64）
    function invalidateNoncesBefore(uint256 newMinValidNonce) external {
        require(newMinValidNonce > minValidNonce[msg.sender], "NOT_INCREASING");
        require(newMinValidNonce <= type(uint64).max, "NONCE_OVERFLOW");
        minValidNonce[msg.sender] = newMinValidNonce;
        emit NoncesInvalidated(msg.sender, newMinValidNonce);
    }

    // =========================================================================
    // Stage 1: stageWindow (:59:15..:59:59 @ 12 gwei)
    // =========================================================================

    function stageWindow(
        uint8 poolId,
        uint256 targetWindow,
        uint256 minBatchGasPriceWei,
        StageOrder[] calldata orders
    ) external onlyRelayer nonReentrant returns (uint256 stagedUsersCount, uint256 stagedTasksCount) {
        require(!paused, "PAUSED");
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        require(poolId <= 1, "BAD_POOL");
        require(minBatchGasPriceWei > 0 && minBatchGasPriceWei <= HARD_MAX_GAS_PRICE, "BAD_MIN_GP");
        require(orders.length > 0 && orders.length <= MAX_USERS_PER_BATCH, "BAD_LEN");

        bytes32 batchId = computeBatchId(poolId, targetWindow);
        require(batches[batchId].state == STATE_NONE, "BATCH_EXISTS");

        (uint256 cap, uint256 winSec, , ) = readBondCapConfig(poolId);
        require(winSec > 0 && winSec <= 86_400, "BAD_WIN_SEC");
        require(targetWindow > 0 && targetWindow <= type(uint64).max, "BAD_WINDOW");
        require(cap <= type(uint128).max, "CAP_OVERFLOW");

        uint256 openTs = targetWindow * winSec;
        require(block.timestamp >= openTs - STAGE_BEFORE_OPEN && block.timestamp < openTs, "NOT_STAGE_WINDOW");

        uint256 fireDeadline = openTs + FIRE_WINDOW_SEC;
        uint256 settleDeadline = openTs + SETTLE_WINDOW_SEC;
        uint256 feeBpsSnap = feeBps;
        address targetBond = targetBondOf(poolId);

        // 最低预留门槛：至少覆盖 1 笔成功 claim 的上限 Gas 成本
        uint256 minViableGasCost = MAX_BILLED_GAS_PER_CLAIM * minBatchGasPriceWei;
        uint256 minMaxGp = type(uint256).max;

        for (uint256 i = 0; i < orders.length; ) {
            if (stagedTasksCount >= MAX_TASKS_PER_BATCH) break;

            StageOrder calldata so = orders[i];
            BondClaimIntent calldata intent = so.intent;
            address u = intent.user;

            // 若用户挂着已过期的旧批次，自动清理释放其预留
            bytes32 prevAct = activeBatch[u];
            if (prevAct != bytes32(0)) {
                _tryReleaseExpiredBatch(prevAct);
            }

            (uint8 skipReason, bytes32 intentKey, uint256 stageReserve) = _precheckOrder(
                poolId,
                intent,
                fireDeadline,
                minBatchGasPriceWei,
                minViableGasCost,
                feeBpsSnap
            );

            if (skipReason != 0) {
                emit OrderSkipped(batchId, u, skipReason);
                unchecked {
                    ++i;
                }
                continue;
            }

            // 筛选该用户本小时实际可领且未完成的 depositIndex（最多 MAX_TASKS_PER_USER 且不超总任务上限）
            uint256 taskLen = so.depositIndices.length;
            if (taskLen == 0 || taskLen > MAX_TASKS_PER_USER) {
                emit OrderSkipped(batchId, u, 16);
                unchecked {
                    ++i;
                }
                continue;
            }

            uint256 doneMask = intentDoneMask[intentKey];
            uint256 pickedMask = 0;
            uint256 addedForUser = 0;
            uint8 uSlot = uint8(stagedUsersCount);

            for (uint256 j = 0; j < taskLen; ) {
                if (stagedTasksCount >= MAX_TASKS_PER_BATCH) break;
                uint256 depIdx = so.depositIndices[j];
                if (
                    depIdx >= intent.indexOffset &&
                    depIdx < intent.indexOffset + 256 &&
                    depIdx <= type(uint64).max
                ) {
                    uint256 bitPos = depIdx - intent.indexOffset;
                    uint256 bit = uint256(1) << bitPos;
                    if (
                        (intent.depositMask & bit) != 0 &&
                        (doneMask & bit) == 0 &&
                        (pickedMask & bit) == 0
                    ) {
                        uint256 claimable = _safeGetClaimable(targetBond, u, depIdx);
                        if (claimable >= MIN_CLAIMABLE_LGNS && (cap == 0 || claimable <= cap)) {
                            pickedMask |= bit;
                            _batchTasks[batchId].push(
                                StagedTask({
                                    userSlot: uSlot,
                                    maskBit: uint8(bitPos),
                                    depositIndex: uint64(depIdx)
                                })
                            );
                            unchecked {
                                ++addedForUser;
                                ++stagedTasksCount;
                            }
                        }
                    }
                }
                unchecked {
                    ++j;
                }
            }

            if (addedForUser == 0) {
                emit OrderSkipped(batchId, u, 17);
                unchecked {
                    ++i;
                }
                continue;
            }

            // 锁定双重预留 + 全局单活跃批次
            reserved[u] += stageReserve;
            intentReserved[intentKey] += stageReserve;
            activeBatch[u] = batchId;

            _batchUsers[batchId].push(
                StagedUser({
                    user: u,
                    intentKey: intentKey,
                    reservedWei: uint128(stageReserve),
                    maxAbortCostWei: uint128(intent.maxAbortCostWei),
                    maxPriceWei: uint128(intent.maxPriceWei),
                    validUntil: uint64(intent.validUntil),
                    intentNonce: uint64(intent.intentNonce),
                    indexOffset: uint128(intent.indexOffset)
                })
            );

            if (intent.maxGasPriceWei < minMaxGp) {
                minMaxGp = intent.maxGasPriceWei;
            }

            unchecked {
                ++stagedUsersCount;
                ++i;
            }
        }

        require(stagedUsersCount > 0 && stagedTasksCount > 0, "NO_VALID_TASKS");
        require(minMaxGp <= type(uint128).max, "GP_OVERFLOW");

        batches[batchId] = BatchMeta({
            state: STATE_STAGED,
            poolId: poolId,
            userCount: uint8(stagedUsersCount),
            taskCount: uint8(stagedTasksCount),
            feeBpsSnap: uint16(feeBpsSnap),
            windowOpenTs: uint48(openTs),
            fireDeadline: uint48(fireDeadline),
            settleDeadline: uint48(settleDeadline),
            targetWindow: uint64(targetWindow),
            windowSecSnap: uint64(winSec),
            claimCapSnap: uint128(cap),
            minMaxGasPriceWei: uint128(minMaxGp),
            raceGasPriceWei: 0,
            raceLgnsPriceWei: 0,
            outerGas: 0,
            abortGas: 0,
            winningUsers: 0,
            claimedTasks: 0
        });

        emit BatchStaged(batchId, poolId, targetWindow, stagedUsersCount, stagedTasksCount, minMaxGp);
    }

    // =========================================================================
    // Stage 2: fireWindow (:00:00..:00:15 @ competitive gasPrice, 68B calldata)
    // =========================================================================

    function fireWindow(uint8 poolId, uint256 targetWindow)
        external
        onlyRelayer
        nonReentrant
        returns (uint256 winningUsers, uint256 claimedTasks)
    {
        uint256 gStart = gasleft();
        require(!paused, "PAUSED");
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");

        bytes32 batchId = computeBatchId(poolId, targetWindow);
        BatchMeta storage bm = batches[batchId];
        require(bm.state == STATE_STAGED, "NOT_STAGED");
        require(block.timestamp >= uint256(bm.windowOpenTs) && block.timestamp <= uint256(bm.fireDeadline), "OUT_OF_WINDOW");

        uint256 gp = tx.gasprice;
        require(gp <= HARD_MAX_GAS_PRICE && gp <= uint256(bm.minMaxGasPriceWei), "GAS_TOO_HIGH");

        // 核验官方窗口配置未发生突变（如被升级修改 windowSec 或 claimCap -> 零扣费安全早退）
        (uint256 liveCap, uint256 liveWinSec, uint256 lastWin, uint256 winClaimed) = readBondCapConfig(poolId);
        if (
            liveWinSec == 0 ||
            liveWinSec != uint256(bm.windowSecSnap) ||
            liveCap != uint256(bm.claimCapSnap) ||
            block.timestamp / liveWinSec != targetWindow
        ) {
            bm.state = STATE_ABORTED;
            bm.raceGasPriceWei = uint128(gp);
            bm.abortGas = 0; // 配置突变严格 0 扣费
            emit BatchEarlyAborted(batchId, poolId, targetWindow, 2, 0, gp);
            return (0, 0);
        }

        // 精确复现官方翻窗逻辑：curWin != lastWin 时已领额为 0；cap == 0 为无限额
        uint256 remainingCap;
        if (liveCap == 0) {
            remainingCap = type(uint256).max;
        } else {
            uint256 used = (targetWindow == lastWin) ? winClaimed : 0;
            remainingCap = used >= liveCap ? 0 : (liveCap - used);
        }

        if (remainingCap < MIN_CLAIMABLE_LGNS) {
            uint256 gAbort = (gStart > gasleft() ? (gStart - gasleft()) : 0) + ABORT_FIXED_GAS;
            uint256 gAbortCap = uint256(bm.userCount) * MAX_ABORT_GAS_PER_USER;
            if (gAbort > gAbortCap) gAbort = gAbortCap;
            bm.state = STATE_ABORTED;
            bm.raceGasPriceWei = uint128(gp);
            bm.abortGas = uint32(gAbort);
            emit BatchEarlyAborted(batchId, poolId, targetWindow, 1, gAbort, gp);
            return (0, 0);
        }

        address targetBond = targetBondOf(poolId);
        uint256 validatedPrice = _readValidatedLgnsPrice(targetBond);

        StagedUser[] storage users = _batchUsers[batchId];
        StagedTask[] storage tasks = _batchTasks[batchId];
        uint256 uCount = users.length;
        uint256 tCount = tasks.length;

        uint256[] memory uClaimed = new uint256[](uCount);
        uint256[] memory uWinGas = new uint256[](uCount);
        uint8[] memory uWins = new uint8[](uCount);
        uint256 totalWinGasSum = 0;
        uint256 failGasSum = 0;
        uint256 pendingWinners = 0;
        uint256 failStreak = 0;

        // 紧贴循环前检查 LOW_GAS（在价格读取与数组分配之后），确保至少够完成首笔任务 + 尾部冷写，杜绝 0 领取误入 FIRED
        require(gasleft() >= MIN_LOOP_GAS_LEFT + FIXED_TAIL_GAS + PER_WINNER_TAIL_GAS, "LOW_GAS");

        for (uint256 i = 0; i < tCount; ) {
            if (remainingCap < MIN_CLAIMABLE_LGNS) break;

            StagedTask storage tk = tasks[i];
            uint8 uSlot = tk.userSlot;

            // 动态尾部 Gas 守卫（修复 B-2-1 / B-3-2）：精确计入已产生的 pendingWinners 与本笔潜在新赢家尾部 SSTORE 成本，任意 0..40 赢家 100% 不 OOG
            uint256 neededTail = FIXED_TAIL_GAS + (pendingWinners + (uWins[uSlot] == 0 ? 1 : 0)) * PER_WINNER_TAIL_GAS;
            if (gasleft() < MIN_LOOP_GAS_LEFT + neededTail) break;

            StagedUser storage su = users[uSlot];
            address u = su.user;
            bytes32 iKey = su.intentKey;

            // Fire 前二次校验取消 / Nonce 失效 / 有效期 / 7702 委托完整 / 单用户预留额是否覆盖下一笔最高 Gas
            uint256 bit = uint256(1) << uint256(tk.maskBit);
            if (
                canceledIntent[u][iKey] ||
                uint256(su.intentNonce) < minValidNonce[u] ||
                block.timestamp > uint256(su.validUntil) ||
                (intentDoneMask[iKey] & bit) != 0 ||
                u.codehash != EXPECTED_DELEGATE_CODEHASH ||
                (uWinGas[uSlot] + MAX_BILLED_GAS_PER_CLAIM) * gp > uint256(su.reservedWei)
            ) {
                unchecked {
                    ++i;
                }
                continue;
            }

            // 链上装箱核心（Bin-Packing）：先只读 getClaimable，超额大单直接跳过零回滚浪费，继续塞入后面能装下的订单！
            uint256 claimable = _safeGetClaimable(targetBond, u, uint256(tk.depositIndex));
            if (claimable < MIN_CLAIMABLE_LGNS || claimable > remainingCap) {
                unchecked {
                    ++i;
                }
                continue;
            }

            uint256 g0 = gasleft();
            (bool callOk, bytes memory retData) = u.call{gas: PER_TASK_CALL_GAS}(
                abi.encodeWithSelector(IBondClaim7702Delegate.claimDeposit.selector, poolId, uint256(tk.depositIndex))
            );
            uint256 claimedLgns = (callOk && retData.length >= 32) ? abi.decode(retData, (uint256)) : 0;

            if (claimedLgns > 0) {
                // 原子永久固化已完成位图（即使后续结算超时，也不会再重复抢领同一笔）
                intentDoneMask[iKey] |= bit;

                if (uWins[uSlot] == 0) {
                    unchecked {
                        ++pendingWinners;
                    }
                }
                if (liveCap > 0) {
                    remainingCap = remainingCap > claimedLgns ? (remainingCap - claimedLgns) : 0;
                }

                // 在位图写入后采样 g1，使本笔任务归属的 SSTORE 精确计入 taskGas 而非流失到 outerGas
                uint256 g1 = gasleft();
                uint256 taskGas = g0 > g1 ? (g0 - g1) : 0;
                if (taskGas > MAX_BILLED_GAS_PER_CLAIM) {
                    taskGas = MAX_BILLED_GAS_PER_CLAIM;
                }
                uClaimed[uSlot] += claimedLgns;
                uWinGas[uSlot] += taskGas;
                totalWinGasSum += taskGas;
                unchecked {
                    ++uWins[uSlot];
                    ++claimedTasks;
                }
                failStreak = 0;

                emit TaskClaimed(batchId, u, uint256(tk.depositIndex), claimedLgns, taskGas);
            } else {
                // 外部调用失败：刷新剩余额度，并将失败耗气独立剔出 outerGas 绝不转嫁给诚实赢家；连续 2 次失败立即熔断止损
                if (liveCap > 0) {
                    (, , uint256 lw2, uint256 wc2) = readBondCapConfig(poolId);
                    uint256 used2 = (targetWindow == lw2) ? wc2 : 0;
                    remainingCap = used2 >= liveCap ? 0 : (liveCap - used2);
                }
                uint256 gFail = gasleft();
                failGasSum += g0 > gFail ? (g0 - gFail) : 0;
                unchecked {
                    ++failStreak;
                }
                if (failStreak >= MAX_CONSECUTIVE_FAILS) {
                    break;
                }
            }

            unchecked {
                ++i;
            }
        }

        // 仅向真正领到币的用户写入紧凑结果槽（跳过用户 0 SSTORE 写入），并将冷写 1 槽的 22.1k 精确归属该赢家而非流失到 outerGas
        for (uint256 s = 0; s < uCount; ) {
            if (uWins[s] > 0) {
                uint256 finalWinGas = uWinGas[s] + WINNER_RESULT_STORE_GAS;
                totalWinGasSum += WINNER_RESULT_STORE_GAS;
                require(uClaimed[s] <= type(uint128).max && finalWinGas <= type(uint32).max, "RES_OVERFLOW");
                batchUserResults[batchId][uint8(s)] = UserFireResult({
                    claimedLgns: uint128(uClaimed[s]),
                    winGas: uint32(finalWinGas),
                    winCount: uWins[s]
                });
                unchecked {
                    ++winningUsers;
                }
            }
            unchecked {
                ++s;
            }
        }

        uint256 gElapsed = (gStart > gasleft() ? (gStart - gasleft()) : 0) + TX_OVERHEAD_FIRE_GAS;
        uint256 accountedGas = totalWinGasSum + failGasSum;
        uint256 outerGas = gElapsed > accountedGas ? (gElapsed - accountedGas) : 0;
        if (outerGas > MAX_OUTER_GAS) outerGas = MAX_OUTER_GAS;

        bm.state = STATE_FIRED;
        bm.raceGasPriceWei = uint128(gp);
        bm.raceLgnsPriceWei = uint128(validatedPrice);
        bm.outerGas = uint32(outerGas);
        bm.winningUsers = uint8(winningUsers);
        bm.claimedTasks = uint8(claimedTasks);

        emit BatchFired(batchId, poolId, targetWindow, winningUsers, claimedTasks, gp, validatedPrice);
    }

    // =========================================================================
    // Stage 3: settleWindow (Permissionless deterministic settlement)
    // =========================================================================

    function settleWindow(uint8 poolId, uint256 targetWindow)
        external
        nonReentrant
        returns (uint256 totalRelayerWei, uint256 totalFeeWei)
    {
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        bytes32 batchId = computeBatchId(poolId, targetWindow);
        BatchMeta storage bm = batches[batchId];
        uint8 st = bm.state;
        require(st == STATE_FIRED || st == STATE_ABORTED, "NOT_SETTLABLE");
        require(block.timestamp <= uint256(bm.settleDeadline), "SETTLE_EXPIRED");

        bm.state = STATE_SETTLED;

        StagedUser[] storage users = _batchUsers[batchId];
        uint256 uCount = users.length;
        uint256 gp = uint256(bm.raceGasPriceWei);

        if (st == STATE_ABORTED) {
            uint256 baseAbortShare = (uint256(bm.abortGas) * gp) / uCount;
            for (uint256 i = 0; i < uCount; ) {
                StagedUser storage su = users[i];
                uint256 charge = 0;
                // 若用户在 stage 与 settle 间已主动链上取消或使 nonce 失效，早退分支严格 0 扣费以遵守取消语义
                if (
                    !canceledIntent[su.user][su.intentKey] &&
                    uint256(su.intentNonce) >= minValidNonce[su.user]
                ) {
                    uint256 resAmt = uint256(su.reservedWei);
                    uint256 capAbort = baseAbortShare <= uint256(su.maxAbortCostWei)
                        ? baseAbortShare
                        : uint256(su.maxAbortCostWei);
                    charge = capAbort <= resAmt ? capAbort : resAmt;
                }

                _releaseAndDebit(batchId, su, charge, charge, 0, 0);
                totalRelayerWei += charge;
                unchecked {
                    ++i;
                }
            }
            if (totalRelayerWei > 0) {
                relayerCredit += totalRelayerWei;
            }
            _assertSolvency(IERC20(DAI).balanceOf(address(this)));
            emit BatchSettled(batchId, totalRelayerWei, 0, true);
            return (totalRelayerWei, 0);
        }

        // STATE_FIRED 结算：仅赢家付实耗 Gas + 1.5% 实领 LGNS 估值（受 maxPriceWei 与 reservedWei 严格双重封顶），未领到用户严格 0 扣费！
        uint256 winUsers = uint256(bm.winningUsers);
        uint256 outerPerWinner = winUsers > 0 ? (uint256(bm.outerGas) / winUsers) : 0;
        uint256 racePrice = uint256(bm.raceLgnsPriceWei);
        uint256 feeBpsSnap = uint256(bm.feeBpsSnap);

        for (uint256 i = 0; i < uCount; ) {
            StagedUser storage su = users[i];
            UserFireResult storage ur = batchUserResults[batchId][uint8(i)];

            if (ur.winCount == 0 || ur.claimedLgns == 0) {
                // 未领到币（被装箱跳过 / 已取消 / 7702 失效）：严格 0 扣费并全额释放预留！
                _releaseAndDebit(batchId, su, 0, 0, 0, 0);
                unchecked {
                    ++i;
                }
                continue;
            }

            uint256 claimedLgns = uint256(ur.claimedLgns);
            uint256 billableGas = uint256(ur.winGas) + outerPerWinner;
            uint256 maxGasCap = uint256(ur.winCount) * MAX_BILLED_GAS_PER_CLAIM;
            if (billableGas > maxGasCap) billableGas = maxGasCap;

            uint256 gasCost = billableGas * gp;
            uint256 serviceFee = 0;
            if (racePrice > 0 && feeBpsSnap > 0 && su.maxPriceWei > 0) {
                uint256 billPrice = racePrice <= uint256(su.maxPriceWei) ? racePrice : uint256(su.maxPriceWei);
                uint256 valueWei = _mulDiv(claimedLgns, billPrice, 1e9);
                serviceFee = _mulDiv(valueWei, feeBpsSnap, BPS_DENOM);
            }

            uint256 rawTotal = gasCost + serviceFee;
            uint256 resAmt = uint256(su.reservedWei);
            uint256 charge = rawTotal <= resAmt ? rawTotal : resAmt;
            if (charge > balances[su.user]) charge = balances[su.user];

            uint256 rPart = charge >= gasCost ? gasCost : charge;
            uint256 fPart = charge - rPart;

            _releaseAndDebit(batchId, su, charge, rPart, fPart, claimedLgns);
            totalRelayerWei += rPart;
            totalFeeWei += fPart;

            unchecked {
                ++i;
            }
        }

        if (totalRelayerWei > 0) {
            relayerCredit += totalRelayerWei;
        }
        if (totalFeeWei > 0) {
            protocolFeeCredit += totalFeeWei;
        }
        _assertSolvency(IERC20(DAI).balanceOf(address(this)));
        emit BatchSettled(batchId, totalRelayerWei, totalFeeWei, false);
    }

    /// @notice 过期无条件零扣费释放（无许可・永不锁资金・已写入的 intentDoneMask 永久保留）
    function finalizeExpired(uint8 poolId, uint256 targetWindow) external nonReentrant {
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        bytes32 batchId = computeBatchId(poolId, targetWindow);
        require(_tryReleaseExpiredBatch(batchId), "NOT_EXPIRED");
    }

    function _tryReleaseExpiredBatch(bytes32 batchId) private returns (bool) {
        BatchMeta storage bm = batches[batchId];
        uint8 st = bm.state;
        if (st == STATE_STAGED) {
            if (block.timestamp <= uint256(bm.fireDeadline)) return false;
        } else if (st == STATE_FIRED || st == STATE_ABORTED) {
            if (block.timestamp <= uint256(bm.settleDeadline)) return false;
        } else {
            return false;
        }

        bm.state = STATE_EXPIRED;
        StagedUser[] storage users = _batchUsers[batchId];
        uint256 uCount = users.length;
        for (uint256 i = 0; i < uCount; ) {
            StagedUser storage su = users[i];
            // 保留已成功领取的真实 claimedLgns 到事件中（扣费仍严格为 0），避免链下按 UserSettled 对账失真
            uint256 obsClaimed = (st == STATE_FIRED)
                ? uint256(batchUserResults[batchId][uint8(i)].claimedLgns)
                : 0;
            _releaseAndDebit(batchId, su, 0, 0, 0, obsClaimed);
            unchecked {
                ++i;
            }
        }
        emit BatchExpired(batchId, st);
        return true;
    }

    function _releaseAndDebit(
        bytes32 batchId,
        StagedUser storage su,
        uint256 charge,
        uint256 rPart,
        uint256 fPart,
        uint256 claimedLgns
    ) private {
        address u = su.user;
        bytes32 iKey = su.intentKey;
        uint256 resAmt = uint256(su.reservedWei);

        reserved[u] -= resAmt;
        intentReserved[iKey] -= resAmt;
        if (activeBatch[u] == batchId) {
            activeBatch[u] = bytes32(0);
        }

        if (charge > 0) {
            balances[u] -= charge;
            totalUserBalances -= charge;
            intentSpent[iKey] += charge;
        }
        require(balances[u] >= reserved[u], "RES_EXCEEDS_BAL");

        emit UserSettled(batchId, u, claimedLgns, charge, rPart, fPart);
    }

    // =========================================================================
    // Internal Precheck, Price Validation & Math
    // =========================================================================

    function _precheckOrder(
        uint8 poolId,
        BondClaimIntent calldata o,
        uint256 fireDeadline,
        uint256 minBatchGasPriceWei,
        uint256 minViableGasCost,
        uint256 feeBpsSnap
    ) private view returns (uint8 skipReason, bytes32 intentKey, uint256 stageReserve) {
        if (o.user == address(0)) return (1, bytes32(0), 0);
        if (o.poolId != poolId) return (2, bytes32(0), 0);
        if (o.depositMask == 0 || o.indexOffset > type(uint128).max) return (3, bytes32(0), 0);
        if (o.validUntil < fireDeadline || o.validUntil > block.timestamp + MAX_INTENT_LIFETIME || o.validUntil > type(uint64).max) {
            return (4, bytes32(0), 0);
        }
        if (o.intentNonce < minValidNonce[o.user] || o.intentNonce > type(uint64).max) return (5, bytes32(0), 0);
        if (activeBatch[o.user] != bytes32(0)) return (6, bytes32(0), 0);
        if (o.maxGasPriceWei < minBatchGasPriceWei || o.maxGasPriceWei > HARD_MAX_GAS_PRICE) return (7, bytes32(0), 0);
        if (feeBpsSnap > o.maxFeeBps || o.maxFeeBps > HARD_MAX_FEE_BPS) return (8, bytes32(0), 0);
        if (
            o.maxAbortCostWei > type(uint128).max ||
            o.maxPriceWei > type(uint128).max ||
            (feeBpsSnap > 0 && o.maxPriceWei == 0)
        ) return (9, bytes32(0), 0);
        if (o.maxCostPerWindowWei == 0 || o.maxTotalCostWei == 0) return (10, bytes32(0), 0);
        if (o.user.codehash != EXPECTED_DELEGATE_CODEHASH) return (11, bytes32(0), 0);

        intentKey = computeIntentKey(o);
        if (canceledIntent[o.user][intentKey]) return (12, intentKey, 0);
        if (!_verifyDigest(o.user, intentKey, o.v, o.r, o.s)) return (13, intentKey, 0);

        uint256 usedBudget = intentSpent[intentKey] + intentReserved[intentKey];
        if (usedBudget >= o.maxTotalCostWei) return (14, intentKey, 0);
        uint256 remIntent = o.maxTotalCostWei - usedBudget;

        uint256 avail = availableBalance(o.user);
        stageReserve = remIntent;
        if (o.maxCostPerWindowWei < stageReserve) stageReserve = o.maxCostPerWindowWei;
        if (avail < stageReserve) stageReserve = avail;

        if (stageReserve < minViableGasCost || stageReserve > type(uint128).max) {
            return (15, intentKey, 0);
        }
        return (0, intentKey, stageReserve);
    }

    function _verifyDigest(address expectedSigner, bytes32 digest, uint8 v, bytes32 r, bytes32 s)
        private
        pure
        returns (bool)
    {
        if (v != 27 && v != 28) return false;
        if (r == bytes32(0) || uint256(s) == 0 || uint256(s) > SECP256K1N_HALF) return false;
        address signer = ecrecover(digest, v, r, s);
        return signer != address(0) && signer == expectedSigner;
    }

    /// @notice 双源交叉校验 LGNS 价格：官方 BurnBond.getLgnsPrice() vs LGNS/DAI 深池现货价；任一异常或偏差 >15% 时返回 0（0% 服务费）
    function _readValidatedLgnsPrice(address targetBond) private view returns (uint256) {
        (bool okP, bytes memory dataP) = targetBond.staticcall{gas: 80_000}(
            abi.encodeWithSelector(IBurnBond.getLgnsPrice.selector)
        );
        if (!okP || dataP.length < 32) return 0;
        uint256 bondPrice = abi.decode(dataP, (uint256));
        if (bondPrice == 0 || bondPrice > MAX_SANE_LGNS_PRICE_WEI) return 0;

        uint256 poolDai = IERC20(DAI).balanceOf(LGNS_DAI_POOL);
        uint256 poolLgns = IERC20(LGNS).balanceOf(LGNS_DAI_POOL);
        if (poolDai < MIN_DEX_DAI_WEI || poolLgns < MIN_DEX_LGNS_9) return 0;

        uint256 dexPrice = _mulDiv(poolDai, 1e9, poolLgns);
        if (dexPrice == 0 || dexPrice > MAX_SANE_LGNS_PRICE_WEI) return 0;

        uint256 hi = bondPrice >= dexPrice ? bondPrice : dexPrice;
        uint256 lo = bondPrice >= dexPrice ? dexPrice : bondPrice;
        if (((hi - lo) * BPS_DENOM) / hi > MAX_PRICE_DEVIATION_BPS) {
            return 0;
        }
        // 取较低价（对用户最有利）
        return lo;
    }

    function _safeGetClaimable(address targetBond, address user, uint256 depIdx) private view returns (uint256) {
        (bool ok, bytes memory data) = targetBond.staticcall{gas: 80_000}(
            abi.encodeWithSelector(IBurnBond.getClaimable.selector, user, depIdx)
        );
        if (!ok || data.length < 32) return 0;
        return abi.decode(data, (uint256));
    }

    function _staticReadUint(address target, bytes4 sel) private view returns (uint256) {
        (bool ok, bytes memory data) = target.staticcall{gas: 25_000}(abi.encodeWithSelector(sel));
        require(ok && data.length >= 32, "BOND_READ_FAIL");
        return abi.decode(data, (uint256));
    }

    function _mulDiv(uint256 x, uint256 y, uint256 denominator) private pure returns (uint256 result) {
        unchecked {
            uint256 prod0;
            uint256 prod1;
            assembly {
                let mm := mulmod(x, y, not(0))
                prod0 := mul(x, y)
                prod1 := sub(sub(mm, prod0), lt(mm, prod0))
            }
            if (prod1 == 0) {
                require(denominator > 0, "DIV_ZERO");
                return prod0 / denominator;
            }
            require(denominator > prod1, "MULDIV_OVERFLOW");
            uint256 remainder;
            assembly {
                remainder := mulmod(x, y, denominator)
                prod1 := sub(prod1, gt(remainder, prod0))
                prod0 := sub(prod0, remainder)
            }
            uint256 twos = denominator & (~denominator + 1);
            assembly {
                denominator := div(denominator, twos)
                prod0 := div(prod0, twos)
                twos := add(div(sub(0, twos), twos), 1)
            }
            prod0 |= prod1 * twos;
            uint256 inverse = (3 * denominator) ^ 2;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            result = prod0 * inverse;
        }
    }

    function _assertSolvency(uint256 poolDaiBal) private view {
        require(poolDaiBal >= totalUserBalances + relayerCredit + protocolFeeCredit, "INVARIANT");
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

    // =========================================================================
    // Relayer & Cold Owner Administration
    // =========================================================================

    function claimRelayerCredit(address to, uint256 amount) external onlyRelayer nonReentrant {
        require(to != address(0) && to != address(this), "BAD_TO");
        require(amount > 0 && relayerCredit >= amount, "INSUFFICIENT_CREDIT");
        relayerCredit -= amount;
        _safeTransfer(DAI, to, amount);
        _assertSolvency(IERC20(DAI).balanceOf(address(this)));
        emit RelayerCreditClaimed(msg.sender, to, amount);
    }

    function claimProtocolFee(address to, uint256 amount) external onlyOwner nonReentrant {
        require(to != address(0) && to != address(this), "BAD_TO");
        require(amount > 0 && protocolFeeCredit >= amount, "INSUFFICIENT_FEE");
        protocolFeeCredit -= amount;
        _safeTransfer(DAI, to, amount);
        _assertSolvency(IERC20(DAI).balanceOf(address(this)));
        emit ProtocolFeeClaimed(msg.sender, to, amount);
    }

    function setRelayer(address newRelayer) external onlyOwner {
        require(newRelayer != address(0), "ZERO_RELAYER");
        address old = relayer;
        relayer = newRelayer;
        emit RelayerUpdated(old, newRelayer);
    }

    function setFeeBps(uint256 newFeeBps) external onlyOwner {
        require(newFeeBps <= HARD_MAX_FEE_BPS, "FEE_TOO_HIGH");
        uint256 old = feeBps;
        feeBps = newFeeBps;
        emit FeeBpsUpdated(old, newFeeBps);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedUpdated(paused_);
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
