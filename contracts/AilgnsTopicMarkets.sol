// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title AiLGNS 热点话题轻预测盘口合约（Anubis 链 · DAI / AiLGNS / LGNS 三币种 Pari-Mutuel 双边奖池）
/// @notice 100% 链上非托管二元预测奖池（YES 看涨/会 vs NO 看跌/不会）：
///         1. 写死白名单支持三币种单币专场（同币下注、同币结算，杜绝跨币汇率套利）：
///            - DAI    (18 decimals): 1 ~ 2,000 DAI / 笔
///            - AiLGNS (18 decimals): 0.001 ~ 5 AiLGNS / 笔
///            - LGNS   ( 9 decimals): 5 ~ 50,000 LGNS / 笔
///         2. 仅当双边均有资金且存在外部玩家参与、并在揭晓窗口 [resolveTime, resolveTime + 24h) 内正常揭晓时，收取 5%（500 bps）平台手续费直达 FEE_RECIPIENT，且手续费严格封顶不超过输家池（fee <= losingPool），数学保证任何极端一边倒盘口的赢家永远至少拿回 100% 本金、绝不因抽水倒亏；
///         3. 单边无人对赌、零外部玩家、流局取消或超过 resolveTime + 24h 未揭晓时，自动 0% 手续费、100% 原额退还本金（超时后正常胜负结算永久关闭，杜绝与 refundExpired 竞态）；
///         4. 严禁提前结算（必须 >= resolveTime）、严禁超时再判胜负（必须 < resolveTime + 24h）、严禁截止后下注（必须 < betCloseTime）；超时后任何人可免许可触发 refundExpired 开放 100% 退款；
///         5. 无管理员提款/挪用用户资金后门（不存在任何 withdraw/rescue 函数），支持玩家自助 claim、机器人代发 claimFor / claimManyFor（资金严格直达玩家地址），防重入、拒收原生币（向下取整产生的至多每位赢家 1 wei 舍入尘埃永久留在合约内，严格防止超发）。
interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

contract AilgnsTopicMarkets {
    address public constant DAI = 0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14;
    address public constant AILGNS = 0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB;
    address public constant LGNS = 0x4D1D808a081FdAc440703b3765FC61f8028C06B8;
    address public constant FEE_RECIPIENT = 0xEdb9C6900A11d2dd37Da6B59f3604C35A39DB1e6;

    uint256 public constant FEE_BPS = 500; // 5.00% 固定抽水直达收入钱包（不可调高）
    uint256 public constant BPS_DENOM = 10_000;
    uint256 public constant MAX_BATCH_CLAIM = 50;

    // 各币种单笔最小/最大下注额与单边奖池上限（按真实链上精度与估值校准）
    uint256 public constant DAI_MIN_BET = 1e18;             // 1 DAI
    uint256 public constant DAI_MAX_BET = 2_000e18;         // 2,000 DAI
    uint256 public constant DAI_MAX_POOL = 10_000_000e18;   // 10,000,000 DAI

    uint256 public constant AIL_MIN_BET = 1e15;             // 0.001 AiLGNS
    uint256 public constant AIL_MAX_BET = 5e18;             // 5 AiLGNS
    uint256 public constant AIL_MAX_POOL = 50_000e18;       // 50,000 AiLGNS

    uint256 public constant LGNS_MIN_BET = 5e9;             // 5 LGNS (9 decimals)
    uint256 public constant LGNS_MAX_BET = 50_000e9;        // 50,000 LGNS
    uint256 public constant LGNS_MAX_POOL = 500_000_000e9;  // 500,000,000 LGNS

    uint64 public constant MIN_BET_DURATION = 15 minutes;
    uint64 public constant MIN_RESOLVE_GAP = 5 minutes;
    uint64 public constant MAX_MARKET_SPAN = 30 days;
    uint64 public constant EMERGENCY_REFUND_DELAY = 24 hours;

    uint8 public constant STATUS_OPEN = 0;
    uint8 public constant STATUS_YES_WON = 1;
    uint8 public constant STATUS_NO_WON = 2;
    uint8 public constant STATUS_CANCELLED = 3;

    struct Market {
        address token;            // 下注与结算币种（仅限 DAI / AILGNS / LGNS）
        bytes32 topicHash;        // keccak256(规范化盘口元数据 JSON：标题、规则、客观数据源)
        bytes32 proofHash;        // 结算客观证据哈希（价格快照/链上区块/公开数据源 JSON 哈希）
        address creator;          // 开盘人地址（用于区分微型冷启动种子与外部玩家）
        uint64 createdAt;
        uint64 betCloseTime;      // 下注截止时间（必须早于揭晓时间至少 5 分钟防抢跑）
        uint64 resolveTime;       // 最早可揭晓结算时间
        uint64 resolvedAt;
        uint8 status;             // 0=OPEN, 1=YES_WON, 2=NO_WON, 3=CANCELLED
        bool hasExternalBet;      // 是否有非 creator 的真实外部玩家下注
        uint32 yesBettors;
        uint32 noBettors;
        uint256 yesPool;
        uint256 noPool;
        uint256 distributablePool;
        uint256 feeCollected;
        uint256 totalClaimed;
    }

    address public owner;
    address public pendingOwner;
    address public operator;
    bool public paused;

    uint256 private _lock = 1;
    uint256 public marketsCount;

    mapping(uint256 => Market) private _markets;
    mapping(uint256 => mapping(address => uint256)) public yesStake;
    mapping(uint256 => mapping(address => uint256)) public noStake;
    mapping(uint256 => mapping(address => bool)) public claimed;

    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event OperatorUpdated(address indexed previousOperator, address indexed newOperator);
    event PausedUpdated(bool paused);

    event MarketCreated(
        uint256 indexed marketId,
        address indexed token,
        bytes32 indexed topicHash,
        address creator,
        uint64 betCloseTime,
        uint64 resolveTime,
        uint256 seedEach
    );
    event BetPlaced(
        uint256 indexed marketId,
        address indexed bettor,
        bool isYes,
        uint256 amount,
        uint256 yesPool,
        uint256 noPool
    );
    event MarketResolved(
        uint256 indexed marketId,
        uint8 status,
        uint256 feeCollected,
        uint256 distributablePool,
        bytes32 proofHash
    );
    event Claimed(uint256 indexed marketId, address indexed user, address token, uint256 payout);

    modifier onlyOwner() {
        require(msg.sender == owner, "NOT_OWNER");
        _;
    }

    modifier onlyOperatorOrOwner() {
        require(msg.sender == operator || msg.sender == owner, "NOT_OPERATOR");
        _;
    }

    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(address initialOwner, address initialOperator) {
        require(initialOwner != address(0), "ZERO_OWNER");
        require(initialOperator != address(0), "ZERO_OPERATOR");
        owner = initialOwner;
        operator = initialOperator;
        emit OwnershipTransferred(address(0), initialOwner);
        emit OperatorUpdated(address(0), initialOperator);
    }

    receive() external payable {
        revert("NO_NATIVE");
    }

    fallback() external payable {
        revert("NO_NATIVE");
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "ZERO_OWNER");
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        require(msg.sender == pendingOwner, "NOT_PENDING_OWNER");
        address prev = owner;
        owner = msg.sender;
        pendingOwner = address(0);
        emit OwnershipTransferred(prev, msg.sender);
    }

    function setOperator(address newOperator) external onlyOwner {
        require(newOperator != address(0), "ZERO_OPERATOR");
        address prev = operator;
        operator = newOperator;
        emit OperatorUpdated(prev, newOperator);
    }

    /// @notice 仅暂停新开盘与新下注；绝不阻止已开盘口的结算、超时退款与玩家领奖
    function setPaused(bool p) external onlyOwner {
        paused = p;
        emit PausedUpdated(p);
    }

    /// @notice 查询白名单币种的单笔最小/最大下注额与单边资金上限
    function tokenLimits(address token)
        public
        pure
        returns (uint256 minBet, uint256 maxBet, uint256 maxPoolSide)
    {
        if (token == DAI) return (DAI_MIN_BET, DAI_MAX_BET, DAI_MAX_POOL);
        if (token == AILGNS) return (AIL_MIN_BET, AIL_MAX_BET, AIL_MAX_POOL);
        if (token == LGNS) return (LGNS_MIN_BET, LGNS_MAX_BET, LGNS_MAX_POOL);
        revert("BAD_TOKEN");
    }

    /// @notice 开设新话题盘口（指定 DAI / AILGNS / LGNS；可选同步注入等额双边微型启动金 seedEach）
    function createMarket(
        address token,
        bytes32 topicHash,
        uint64 betCloseTime,
        uint64 resolveTime,
        uint256 seedEach
    ) external onlyOperatorOrOwner nonReentrant returns (uint256 marketId) {
        require(!paused, "PAUSED");
        (uint256 minBet, uint256 maxBet, ) = tokenLimits(token);
        require(topicHash != bytes32(0), "ZERO_TOPIC");
        require(betCloseTime >= uint64(block.timestamp) + MIN_BET_DURATION, "CLOSE_TOO_SOON");
        require(resolveTime >= betCloseTime + MIN_RESOLVE_GAP, "GAP_TOO_SHORT");
        require(resolveTime <= uint64(block.timestamp) + MAX_MARKET_SPAN, "SPAN_TOO_LONG");

        if (seedEach > 0) {
            require(seedEach >= minBet && seedEach <= maxBet, "BAD_SEED");
        }

        marketId = ++marketsCount;
        Market storage m = _markets[marketId];
        m.token = token;
        m.topicHash = topicHash;
        m.creator = msg.sender;
        m.createdAt = uint64(block.timestamp);
        m.betCloseTime = betCloseTime;
        m.resolveTime = resolveTime;
        m.status = STATUS_OPEN;

        if (seedEach > 0) {
            _pullExactToken(token, msg.sender, seedEach * 2);
            yesStake[marketId][msg.sender] = seedEach;
            noStake[marketId][msg.sender] = seedEach;
            m.yesPool = seedEach;
            m.noPool = seedEach;
            m.yesBettors = 1;
            m.noBettors = 1;
            emit BetPlaced(marketId, msg.sender, true, seedEach, seedEach, seedEach);
            emit BetPlaced(marketId, msg.sender, false, seedEach, seedEach, seedEach);
        }

        emit MarketCreated(marketId, token, topicHash, msg.sender, betCloseTime, resolveTime, seedEach);
    }

    /// @notice 玩家用该盘口指定币种（DAI / AiLGNS / LGNS）下注（isYes=true 看涨/会；isYes=false 看跌/不会）
    function bet(uint256 marketId, bool isYes, uint256 amount) external nonReentrant {
        require(!paused, "PAUSED");
        Market storage m = _markets[marketId];
        require(m.createdAt != 0, "NO_MARKET");
        require(m.status == STATUS_OPEN, "NOT_OPEN");
        require(block.timestamp < m.betCloseTime, "BETTING_CLOSED");

        (uint256 minBet, uint256 maxBet, uint256 maxPool) = tokenLimits(m.token);
        require(amount >= minBet && amount <= maxBet, "BAD_AMOUNT");

        if (isYes) {
            require(m.yesPool + amount <= maxPool, "POOL_CAP");
        } else {
            require(m.noPool + amount <= maxPool, "POOL_CAP");
        }

        _pullExactToken(m.token, msg.sender, amount);

        if (msg.sender != m.creator) {
            m.hasExternalBet = true;
        }

        if (isYes) {
            if (yesStake[marketId][msg.sender] == 0) m.yesBettors += 1;
            yesStake[marketId][msg.sender] += amount;
            m.yesPool += amount;
        } else {
            if (noStake[marketId][msg.sender] == 0) m.noBettors += 1;
            noStake[marketId][msg.sender] += amount;
            m.noPool += amount;
        }

        emit BetPlaced(marketId, msg.sender, isYes, amount, m.yesPool, m.noPool);
    }

    /// @notice 揭晓盘口结果：
    ///         - outcome=3 (CANCELLED): 随时可流局取消（0% 抽水，100% 退本金）
    ///         - outcome=1 (YES_WON) 或 2 (NO_WON): 必须到达 resolveTime 且带非零 proofHash；
    ///           若单边为 0 或无外部玩家参与，合约自动强制转为 CANCELLED（0% 抽水全额退回）
    function resolveMarket(
        uint256 marketId,
        uint8 outcome,
        bytes32 proofHash
    ) external onlyOperatorOrOwner nonReentrant {
        Market storage m = _markets[marketId];
        require(m.createdAt != 0, "NO_MARKET");
        require(m.status == STATUS_OPEN, "NOT_OPEN");
        require(
            outcome == STATUS_YES_WON || outcome == STATUS_NO_WON || outcome == STATUS_CANCELLED,
            "BAD_OUTCOME"
        );

        uint256 total = m.yesPool + m.noPool;

        if (outcome == STATUS_CANCELLED) {
            m.status = STATUS_CANCELLED;
            m.proofHash = proofHash;
            m.resolvedAt = uint64(block.timestamp);
            m.feeCollected = 0;
            m.distributablePool = total;
            emit MarketResolved(marketId, STATUS_CANCELLED, 0, total, proofHash);
            return;
        }

        require(block.timestamp >= m.resolveTime, "TOO_EARLY");
        require(block.timestamp < uint256(m.resolveTime) + EMERGENCY_REFUND_DELAY, "MARKET_EXPIRED");
        require(proofHash != bytes32(0), "ZERO_PROOF");

        // 单边无人对赌或仅有开盘种子（无外部真实玩家）：强制 0 抽水全额退款
        if (m.yesPool == 0 || m.noPool == 0 || !m.hasExternalBet) {
            m.status = STATUS_CANCELLED;
            m.proofHash = proofHash;
            m.resolvedAt = uint64(block.timestamp);
            m.feeCollected = 0;
            m.distributablePool = total;
            emit MarketResolved(marketId, STATUS_CANCELLED, 0, total, proofHash);
            return;
        }

        // 手续费封顶不超过输家池（fee <= losingPool），保证 distributablePool >= winningPool，赢家永不因抽水倒亏本金
        uint256 losingPool = outcome == STATUS_YES_WON ? m.noPool : m.yesPool;
        uint256 fee = (total * FEE_BPS) / BPS_DENOM;
        if (fee > losingPool) fee = losingPool;
        uint256 dist = total - fee;

        m.status = outcome;
        m.proofHash = proofHash;
        m.resolvedAt = uint64(block.timestamp);
        m.feeCollected = fee;
        m.distributablePool = dist;

        if (fee > 0) {
            _safeTransferToken(m.token, FEE_RECIPIENT, fee);
        }

        emit MarketResolved(marketId, outcome, fee, dist, proofHash);
    }

    /// @notice 免许可兜底退款阀：若超过 resolveTime + 24 小时仍未揭晓，任何人可触发流局开放 100% 退款
    function refundExpired(uint256 marketId) external nonReentrant {
        Market storage m = _markets[marketId];
        require(m.createdAt != 0, "NO_MARKET");
        require(m.status == STATUS_OPEN, "NOT_OPEN");
        require(block.timestamp >= uint256(m.resolveTime) + EMERGENCY_REFUND_DELAY, "NOT_EXPIRED");

        uint256 total = m.yesPool + m.noPool;
        m.status = STATUS_CANCELLED;
        m.resolvedAt = uint64(block.timestamp);
        m.feeCollected = 0;
        m.distributablePool = total;

        emit MarketResolved(marketId, STATUS_CANCELLED, 0, total, bytes32(0));
    }

    /// @notice 玩家自助领取奖金或流局退款（同盘口币种原币结算）
    function claim(uint256 marketId) external nonReentrant returns (uint256 payout) {
        payout = _claim(marketId, msg.sender);
    }

    /// @notice 单笔代发领取（机器人结算后自动推送奖金直达玩家钱包，资金绝不经过调用者）
    function claimFor(uint256 marketId, address user) external nonReentrant returns (uint256 payout) {
        require(user != address(0), "ZERO_USER");
        payout = _claim(marketId, user);
    }

    /// @notice 批量代发领取（一次最多 50 位中奖者/退款者，跳过已领或无余额地址，不因单人已领而回滚）
    function claimManyFor(uint256 marketId, address[] calldata users)
        external
        nonReentrant
        returns (uint256 paidCount, uint256 totalPaid)
    {
        Market storage m = _markets[marketId];
        require(m.createdAt != 0, "NO_MARKET");
        require(m.status != STATUS_OPEN, "NOT_RESOLVED");
        require(users.length > 0 && users.length <= MAX_BATCH_CLAIM, "BAD_BATCH");

        for (uint256 i = 0; i < users.length; i++) {
            address u = users[i];
            if (u == address(0) || claimed[marketId][u]) continue;
            uint256 p = claimableOf(marketId, u);
            if (p == 0) continue;
            claimed[marketId][u] = true;
            m.totalClaimed += p;
            require(m.totalClaimed <= m.distributablePool, "POOL_OVERDRAW");
            _safeTransferToken(m.token, u, p);
            emit Claimed(marketId, u, m.token, p);
            paidCount += 1;
            totalPaid += p;
        }
    }

    function _claim(uint256 marketId, address user) internal returns (uint256 payout) {
        Market storage m = _markets[marketId];
        require(m.createdAt != 0, "NO_MARKET");
        require(m.status != STATUS_OPEN, "NOT_RESOLVED");
        require(!claimed[marketId][user], "ALREADY_CLAIMED");

        payout = claimableOf(marketId, user);
        require(payout > 0, "NOTHING_TO_CLAIM");

        claimed[marketId][user] = true;
        m.totalClaimed += payout;
        require(m.totalClaimed <= m.distributablePool, "POOL_OVERDRAW");

        _safeTransferToken(m.token, user, payout);
        emit Claimed(marketId, user, m.token, payout);
    }

    /// @notice 计算某地址在指定盘口当前可领取金额（0 表示未开奖、未中奖或已领）
    function claimableOf(uint256 marketId, address user) public view returns (uint256) {
        Market storage m = _markets[marketId];
        if (m.createdAt == 0 || m.status == STATUS_OPEN || claimed[marketId][user]) return 0;

        if (m.status == STATUS_CANCELLED) {
            return yesStake[marketId][user] + noStake[marketId][user];
        }
        if (m.status == STATUS_YES_WON) {
            uint256 s = yesStake[marketId][user];
            if (s == 0 || m.yesPool == 0) return 0;
            return _mulDiv(s, m.distributablePool, m.yesPool);
        }
        if (m.status == STATUS_NO_WON) {
            uint256 s = noStake[marketId][user];
            if (s == 0 || m.noPool == 0) return 0;
            return _mulDiv(s, m.distributablePool, m.noPool);
        }
        return 0;
    }

    function getMarket(uint256 marketId) external view returns (Market memory) {
        return _markets[marketId];
    }

    function getUserPosition(uint256 marketId, address user)
        external
        view
        returns (uint256 yesAmt, uint256 noAmt, bool isClaimed, uint256 claimable)
    {
        yesAmt = yesStake[marketId][user];
        noAmt = noStake[marketId][user];
        isClaimed = claimed[marketId][user];
        claimable = claimableOf(marketId, user);
    }

    /// @notice 一次 RPC 读取最新一页盘口（供前端与后端极速同步）
    function getMarketsPage(uint256 startId, uint256 limit)
        external
        view
        returns (uint256[] memory ids, Market[] memory list)
    {
        uint256 total = marketsCount;
        if (total == 0 || limit == 0 || startId == 0) {
            return (new uint256[](0), new Market[](0));
        }
        if (startId > total) startId = total;
        if (limit > 50) limit = 50;
        uint256 n = startId < limit ? startId : limit;
        ids = new uint256[](n);
        list = new Market[](n);
        for (uint256 i = 0; i < n; i++) {
            uint256 id = startId - i;
            ids[i] = id;
            list[i] = _markets[id];
        }
    }

    function _pullExactToken(address token, address from, uint256 amount) internal {
        require(token.code.length > 0, "NO_CODE");
        uint256 beforeBal = IERC20(token).balanceOf(address(this));
        (bool ok, bytes memory ret) = token.call(
            abi.encodeWithSelector(IERC20.transferFrom.selector, from, address(this), amount)
        );
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "TOKEN_PULL_FAIL");
        uint256 afterBal = IERC20(token).balanceOf(address(this));
        require(afterBal >= beforeBal && afterBal - beforeBal == amount, "TOKEN_DELTA_MISMATCH");
    }

    function _safeTransferToken(address token, address to, uint256 amount) internal {
        require(token.code.length > 0, "NO_CODE");
        require(to != address(0) && to != address(this), "BAD_TO");
        uint256 beforeBal = IERC20(token).balanceOf(address(this));
        (bool ok, bytes memory ret) = token.call(
            abi.encodeWithSelector(IERC20.transfer.selector, to, amount)
        );
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "TOKEN_SEND_FAIL");
        uint256 afterBal = IERC20(token).balanceOf(address(this));
        require(beforeBal >= afterBal && beforeBal - afterBal == amount, "TOKEN_SEND_DELTA_MISMATCH");
    }

    /// @dev 512-bit floor(x * y / denominator) overflow-safe multiplication-division
    function _mulDiv(uint256 x, uint256 y, uint256 denominator) internal pure returns (uint256 result) {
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
}
