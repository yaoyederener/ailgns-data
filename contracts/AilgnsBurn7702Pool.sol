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
    uint256 maxSuccessFeeWei;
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
            "Burn500Intent(address user,address pool,address delegate,uint256 targetDay,uint256 deadline,uint256 maxGasPriceWei,uint256 maxTotalCostWei,uint256 maxSuccessFeeWei,uint256 intentNonce)"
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
                intent.maxSuccessFeeWei,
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

/// @title AilgnsBurn7702Pool — 非托管 11:59 LGNS 销毁散户反垄断拼车池（ERC-20 DAI 押金 · 成功实耗扣费 · 失败 / 满额 / 未执行严格 0 扣费）
/// @notice 十大资金与状态机硬不变量：
///   I-01: IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit 在任意操作后恒成立；
///   I-02: 每批用户扣款总和严格等于 relayerCredit 增量，中继仅通过 pull 模式领取；
///   I-03: 每个 (user, targetDay) 仅允许一次有效执行尝试（UNUSED -> PROCESSING -> SUCCESS / FAILED）且 intentNonce 永久防重；
///   I-04: Pool 独立校验与 Delegate 完全一致的 EIP-712 Burn500Intent 签名，绑定费用上限与 Gas 上限；
///   I-05: 仅允许在 [openTs, min(deadline, openTs + 15)] 严格窗口执行；
///   I-06: 预检强制要求 balances[user] >= maxTotalCostWei >= MAX_BILLED_GAS_PER_WIN * tx.gasprice + feeSnap，既保证用户实扣永不超签名封顶，又杜绝低押金套取中继器 Gas 垫资；
///   I-07: 满额早退、单户失败、无效签名、错误委托、低 Gas 早停、未执行订单一律 0 扣费；
///   I-08: 不轻信子调用返回值，Pool 与 Delegate 双重独立核验 PowerLedger.queuedPowerOf 实增 >= expectedPowerGain 且 burnEpochOf == currentEpoch；
///   I-09: 提现仅在由 Clock 自动判定的 [openTs - 45, openTs + 30) 75 秒发车锁窗内暂停，无管理员冻结开关，提供 withdrawTo 并禁止转回本池地址；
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
    uint256 public constant OVERHEAD_GAS_PER_WIN = 32_000;
    uint256 public constant MAX_BILLED_GAS_PER_WIN = 280_000;
    uint256 public constant MIN_LOOP_GAS_LEFT = PER_USER_CALL_GAS + 110_000;
    uint256 public constant HARD_MAX_GAS_PRICE = 3_000_000 gwei;
    uint256 public constant HARD_MAX_SUCCESS_FEE = 10 ether;

    uint8 public constant STATUS_UNUSED = 0;
    uint8 public constant STATUS_PROCESSING = 1;
    uint8 public constant STATUS_SUCCESS = 2;
    uint8 public constant STATUS_FAILED = 3;

    bytes32 public constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant DOMAIN_NAME_HASH = keccak256("AiLGNS BurnOnly7702");
    bytes32 public constant DOMAIN_VERSION_HASH = keccak256("1");
    bytes32 public constant BURN_INTENT_TYPEHASH =
        keccak256(
            "Burn500Intent(address user,address pool,address delegate,uint256 targetDay,uint256 deadline,uint256 maxGasPriceWei,uint256 maxTotalCostWei,uint256 maxSuccessFeeWei,uint256 intentNonce)"
        );
    uint256 private constant SECP256K1N_HALF =
        0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    address public immutable DELEGATE;
    bytes32 public immutable EXPECTED_DELEGATE_CODEHASH;
    bytes32 public immutable DELEGATE_DOMAIN_SEPARATOR;

    address public owner;
    address public pendingOwner;
    address public relayer;
    uint256 public successFeeWei;

    mapping(address => uint256) public balances;
    uint256 public totalUserBalances;
    uint256 public relayerCredit;

    mapping(uint256 => mapping(address => uint8)) public dayStatus;
    mapping(address => mapping(uint256 => bool)) public usedIntentNonce;

    uint256 private _lock = 1;

    event Deposited(address indexed user, uint256 amount, uint256 newBalance);
    event Withdrawn(address indexed user, address indexed to, uint256 amount, uint256 newBalance);
    event BatchEarlyAborted(uint256 indexed targetDay, uint256 burnedToday, uint256 dailyMax, uint256 orderCount);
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
    event RelayerUpdated(address indexed oldRelayer, address indexed newRelayer);
    event SuccessFeeUpdated(uint256 oldFeeWei, uint256 newFeeWei);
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
        successFeeWei = 0;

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

    /// @notice 存入 ERC-20 DAI 押金（Anubis 链 DAI 同时充当 Gas 余额；非发车 60 秒锁窗外随时可全额提现）
    function deposit(uint256 amount) external nonReentrant {
        require(amount > 0, "ZERO_DEPOSIT");
        uint256 beforeBal = IERC20(DAI).balanceOf(address(this));
        _safeTransferFrom(DAI, msg.sender, address(this), amount);
        uint256 afterBal = IERC20(DAI).balanceOf(address(this));
        require(afterBal > beforeBal, "NO_CREDIT");
        uint256 received = afterBal - beforeBal;
        balances[msg.sender] += received;
        totalUserBalances += received;
        require(afterBal >= totalUserBalances + relayerCredit, "INVARIANT");
        emit Deposited(msg.sender, received, balances[msg.sender]);
    }

    /// @notice 返回当前是否处于每日 11:58:15–11:59:30 的 75 秒自动发车锁窗（完全由官方 Clock 决定，管理员不可延长）
    function isLockWindow() public view returns (bool) {
        uint256 day = IClock(CLOCK).currentDay();
        uint256 openTs = IClock(CLOCK).dayStart(day) + ILgnsBurnGate(BURN_GATE).DAILY_OPENS_AFTER();
        return block.timestamp >= openTs - LOCK_BEFORE_OPEN && block.timestamp < openTs + LOCK_AFTER_OPEN;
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
        require(IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit, "INVARIANT");
        emit Withdrawn(user, to, amount, balances[user]);
    }

    /// @notice 11:59:00 批量发车入口：仅成功实增算力且经池内独立验签的用户按实耗扣费；满额/失败/未执行严格 0 扣费
    function executeBatch(uint256 targetDay, BurnIntent[] calldata orders)
        external
        onlyRelayer
        nonReentrant
        returns (uint256 wonCount)
    {
        require(block.chainid == EXPECTED_CHAIN_ID, "BAD_CHAIN");
        uint256 n = orders.length;
        require(n > 0 && n <= MAX_BATCH_SIZE, "BAD_LEN");
        require(tx.gasprice <= HARD_MAX_GAS_PRICE, "GAS_HARD_CAP");
        require(IClock(CLOCK).currentDay() == targetDay, "WRONG_DAY");

        uint256 openTs = IClock(CLOCK).dayStart(targetDay) + ILgnsBurnGate(BURN_GATE).DAILY_OPENS_AFTER();
        require(block.timestamp >= openTs && block.timestamp <= openTs + MAX_WINDOW_SECONDS, "OUT_OF_WINDOW");

        // 第 1 行满额秒退保护：今日 400 名额已抢光则立即返回，0 用户扣费、极低 Gas 退场
        uint256 dailyMax = ILgnsBurnGate(BURN_GATE).dailyMaximumLgns();
        uint256 burnedToday = ILgnsBurnGate(BURN_GATE).burnedLgnsToday();
        if (burnedToday + FIXED_LGNS > dailyMax) {
            emit BatchEarlyAborted(targetDay, burnedToday, dailyMax, n);
            return 0;
        }

        uint256 remainingLgns = dailyMax - burnedToday;
        uint256 currentEpoch = IClock(CLOCK).currentEpoch();
        uint256 expectedPowerGain = (FIXED_LGNS * IPowerLedger(POWER_LEDGER).lgnsPowerRate()) / 1e9;
        require(expectedPowerGain > 0, "BAD_RATE");

        uint256 feeSnap = successFeeWei;
        uint256 batchNewCredit = 0;

        for (uint256 i = 0; i < n; ) {
            if (remainingLgns < FIXED_LGNS) {
                break; // 剩余名额耗尽，立即止损，排后用户保持 UNUSED 且 0 扣费
            }
            if (gasleft() < MIN_LOOP_GAS_LEFT) {
                emit BatchLowGasStop(targetDay, i, n, gasleft());
                break; // 剩余 Gas 不足完整执行单户，安全早停，尾单保持 UNUSED 且 0 扣费
            }

            (bool won, uint256 charge) = _processOne(
                targetDay,
                orders[i],
                currentEpoch,
                expectedPowerGain,
                feeSnap
            );
            if (won) {
                remainingLgns -= FIXED_LGNS;
                batchNewCredit += charge;
                unchecked {
                    ++wonCount;
                }
            }

            unchecked {
                ++i;
            }
        }

        if (batchNewCredit > 0) {
            relayerCredit += batchNewCredit;
        }
        require(IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit, "INVARIANT");
        emit BatchFinished(targetDay, n, wonCount, batchNewCredit, tx.gasprice);
    }

    function _processOne(
        uint256 targetDay,
        BurnIntent calldata o,
        uint256 currentEpoch,
        uint256 expectedPowerGain,
        uint256 feeSnap
    ) private returns (bool won, uint256 charge) {
        // 将 g0 置于 _processOne 入口：完整计入预检、ecrecover、burnEpochOf 与 dayStatus 首次 SSTORE
        uint256 g0 = gasleft();

        uint8 skipReason = _precheckOrder(targetDay, o, feeSnap);
        if (skipReason != 0) {
            emit OrderSkipped(targetDay, o.user, skipReason);
            return (false, 0);
        }

        // 先检查本周期是否已烧过（只读预检，不改变 UNUSED，0 扣费）
        if (ILgnsBurnGate(BURN_GATE).burnEpochOf(o.user) == currentEpoch) {
            emit OrderSkipped(targetDay, o.user, 11);
            return (false, 0);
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
            uint256 rawCost = billedGas * tx.gasprice + feeSnap;
            uint256 capCost = rawCost <= o.maxTotalCostWei ? rawCost : o.maxTotalCostWei;
            charge = capCost <= balances[o.user] ? capCost : balances[o.user];

            balances[o.user] -= charge;
            totalUserBalances -= charge;
            emit OrderExecuted(targetDay, o.user, true, charge, billedGas);
            return (true, charge);
        }

        // I-07: 任何失败均严格 0 扣费
        uint256 gFail = gasleft();
        uint256 gUsedFail = g0 > gFail ? (g0 - gFail) : 0;
        dayStatus[targetDay][o.user] = STATUS_FAILED;
        emit OrderExecuted(targetDay, o.user, false, 0, gUsedFail);
        return (false, 0);
    }

    function _precheckOrder(uint256 targetDay, BurnIntent calldata o, uint256 feeSnap) private view returns (uint8) {
        if (o.user == address(0)) return 1;
        if (o.targetDay != targetDay) return 12;
        if (dayStatus[targetDay][o.user] != STATUS_UNUSED) return 2;
        if (usedIntentNonce[o.user][o.intentNonce]) return 3;
        if (block.timestamp > o.deadline) return 4;
        if (tx.gasprice > o.maxGasPriceWei) return 5;
        if (feeSnap > o.maxSuccessFeeWei || o.maxTotalCostWei < feeSnap) return 6;
        if (balances[o.user] == 0) return 7;
        // 强制校验该地址已准确委托至本池部署的极窄白名单 DELEGATE（已实测 Anubis 链 EXTCODEHASH == keccak256(0xef0100 || DELEGATE)）
        if (o.user.codehash != EXPECTED_DELEGATE_CODEHASH) return 8;
        if (!_verifyIntentSig(targetDay, o)) return 9;
        // I-06 & 偿付守恒：用户签名封顶与池内真实押金余额均须足额覆盖本档最坏实耗，彻底杜绝低押金套取中继器 Gas 垫资
        uint256 worstCost = MAX_BILLED_GAS_PER_WIN * tx.gasprice + feeSnap;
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
                o.maxSuccessFeeWei,
                o.intentNonce
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", DELEGATE_DOMAIN_SEPARATOR, structHash));
        address signer = ecrecover(digest, o.v, o.r, o.s);
        return signer != address(0) && signer == o.user;
    }

    /// @notice 中继器通过 pull 模式提取实结 DAI Gas 报销（严禁触碰任何用户押金 balances，禁止转回本池）
    function claimRelayerCredit(address to, uint256 amount) external onlyRelayer nonReentrant {
        require(to != address(0) && to != address(this), "BAD_TO");
        require(amount > 0 && relayerCredit >= amount, "INSUFFICIENT_CREDIT");
        relayerCredit -= amount;
        _safeTransfer(DAI, to, amount);
        require(IERC20(DAI).balanceOf(address(this)) >= totalUserBalances + relayerCredit, "INVARIANT");
        emit RelayerCreditClaimed(msg.sender, to, amount);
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

    /// @notice 仅允许 owner 在 <= 10 DAI 硬顶内调整成功服务费（失败永远 0 收费，且受用户签名 maxSuccessFeeWei 约束）
    function setSuccessFee(uint256 newFeeWei) external onlyOwner {
        require(newFeeWei <= HARD_MAX_SUCCESS_FEE, "FEE_TOO_HIGH");
        uint256 old = successFeeWei;
        successFeeWei = newFeeWei;
        emit SuccessFeeUpdated(old, newFeeWei);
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
