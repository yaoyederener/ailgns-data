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

/// @title AiLGNS 做市机器人分批卖出队列合约（Anubis 链 · 100% 非托管）
/// @notice 客户将 AiLGNS 存入队列并设最低实到手单价；机器人按每笔约 0.010309278350515463 枚（扣 3% 税后进池正好 0.01）
///         逐笔卖出，每笔换回的 DAI 由合约强制分配：1% 秒到平台收款钱包，99% 秒到卖家本人钱包。
///         安全锁死：
///           · AILGNS / DAI / ROUTER / FEE_TO / FEE_BPS(1%) 全部 immutable / constant，部署后永不可改；
///           · 管理员与机器人无任何提取客户资产权限，一分钱都转不到卖家与 FEE_TO 以外的地址；
///           · 卖家随时可 cancel() 一键撤回全部剩余 AiLGNS，即使 paused 也照常可撤。
contract AilgnsSplitSellQueue {
    address public immutable AILGNS;
    address public immutable DAI;
    address public immutable ROUTER;
    address public immutable FEE_TO;
    address public admin;

    /// 平台手续费固定 1%（不可改）
    uint256 public constant FEE_BPS = 100;
    /// 单笔最小挂单（默认 2 笔拆单量 ≈ 0.0206185567 AiLGNS ≈ 18 DAI，防极小单刷 Gas）
    uint256 public constant MIN_ORDER = 20_618_556_701_030_926;
    /// 尾数粉尘阈值（小于 0.000001 AiLGNS 直接退回卖家并结单）
    uint256 public constant DUST_TAIL = 1e12;
    /// 拆单量可调硬边界（0.001 ~ 1.0 净量对应区间）
    uint256 public constant MIN_CHUNK = 1_030_927_835_051_546;
    uint256 public constant MAX_CHUNK = 1_030_927_835_051_546_391;
    /// 全队同时在途订单条数上限（防 getOpenOrders 超 Gas）
    uint256 public constant MAX_OPEN_ORDERS = 200;
    uint256 public constant MAX_CAP_LIMIT = 10_000e18;
    uint256 public constant MAX_MIN_PRICE = 1e30;

    address public keeper;
    /// 默认单笔卖出 0.010309278350515463 枚（扣 3% 向下取整税 0.000309278350515463 后，进池正好 0.010000000000000000）
    uint256 public chunkAil = 10_309_278_350_515_463;
    /// 全队列同时在途总额上限（默认 100 枚 AiLGNS；前端剩余额度 = maxQueueAil - totalQueuedAil）
    uint256 public maxQueueAil = 100e18;
    bool public paused;

    uint256 public totalQueuedAil;
    uint256 public totalAilSold;
    uint256 public totalDaiPaid;
    uint256 public totalFeePaid;

    struct Order {
        address seller;
        bool open;
        uint64 createdAt;
        uint256 ailTotal;
        uint256 ailLeft;
        /// 卖家设定的最低净到手单价（18 位精度，即每 1 枚 AiLGNS 扣完 1% 手续费后实到卖家的 DAI）
        uint256 minPrice18;
        uint256 daiPaid;
        uint256 feePaid;
        uint32 chunksDone;
    }

    Order[] private _orders;
    uint256[] private _openIds;
    mapping(uint256 => uint256) private _openPos; // orderId => 1-based index in _openIds
    mapping(address => uint256[]) private _userIds;
    uint256 private _lock = 1;

    event OrderCreated(uint256 indexed id, address indexed seller, uint256 ailTotal, uint256 minPrice18);
    event ChunkFilled(
        uint256 indexed id,
        address indexed seller,
        uint256 ailSold,
        uint256 netDai,
        uint256 feeDai,
        uint256 ailLeft
    );
    event OrderClosed(uint256 indexed id, address indexed seller, uint256 refundedAil, bool canceled);
    event MinPriceUpdated(uint256 indexed id, address indexed seller, uint256 newMinPrice18);
    event ConfigUpdated(address keeper, uint256 chunkAil, uint256 maxQueueAil, bool paused);

    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier onlyAdmin() {
        require(msg.sender == admin, "NOT_ADMIN");
        _;
    }

    modifier onlyKeeper() {
        require(msg.sender == keeper, "NOT_KEEPER");
        _;
    }

    constructor(address ailgns_, address dai_, address router_, address feeTo_, address keeper_) {
        require(
            ailgns_ != address(0) && dai_ != address(0) && router_ != address(0) && feeTo_ != address(0) && keeper_ != address(0),
            "ZERO_ADDRESS"
        );
        require(ailgns_ != dai_, "SAME_TOKEN");
        AILGNS = ailgns_;
        DAI = dai_;
        ROUTER = router_;
        FEE_TO = feeTo_;
        admin = msg.sender;
        keeper = keeper_;
        // 预先给写死的官方路由授权 AiLGNS，每笔分批执行省 Gas
        _approve(ailgns_, router_, type(uint256).max);
    }

    // ---------------- 用户操作 ----------------

    /// @notice 存入 AiLGNS 加入自动分批卖出队列
    /// @param ailAmount  要卖出的 AiLGNS 数量（18 位）
    /// @param minPrice18 卖家最低实到手单价（18 位，扣完 1% 手续费后的净 DAI / AiLGNS；填 0 表示不设保护价）
    function createOrder(uint256 ailAmount, uint256 minPrice18) external nonReentrant returns (uint256 id) {
        require(!paused, "PAUSED");
        require(ailAmount >= MIN_ORDER, "TOO_SMALL");
        require(minPrice18 <= MAX_MIN_PRICE, "BAD_PRICE");
        require(_openIds.length < MAX_OPEN_ORDERS, "QUEUE_FULL_ORDERS");
        require(totalQueuedAil + ailAmount <= maxQueueAil, "EXCEEDS_CAP");

        _pullExact(AILGNS, msg.sender, ailAmount);

        id = _orders.length;
        _orders.push(
            Order({
                seller: msg.sender,
                open: true,
                createdAt: uint64(block.timestamp),
                ailTotal: ailAmount,
                ailLeft: ailAmount,
                minPrice18: minPrice18,
                daiPaid: 0,
                feePaid: 0,
                chunksDone: 0
            })
        );
        _openIds.push(id);
        _openPos[id] = _openIds.length;
        _userIds[msg.sender].push(id);
        totalQueuedAil += ailAmount;

        emit OrderCreated(id, msg.sender, ailAmount, minPrice18);
    }

    /// @notice 卖家随时撤回全部未成交的 AiLGNS（即使合约暂停也随时可用）
    function cancelOrder(uint256 id) external nonReentrant {
        require(id < _orders.length, "NO_ORDER");
        Order storage o = _orders[id];
        require(o.seller == msg.sender, "NOT_SELLER");
        require(o.open, "CLOSED");

        uint256 left = o.ailLeft;
        o.ailLeft = 0;
        o.open = false;
        totalQueuedAil -= left;
        _removeOpen(id);

        if (left > 0) _push(AILGNS, o.seller, left);
        emit OrderClosed(id, o.seller, left, true);
    }

    /// @notice 卖家调整自己的最低保护价（如行情下移导致暂停时，可下调保护价继续成交）
    function updateMinPrice(uint256 id, uint256 newMinPrice18) external nonReentrant {
        require(id < _orders.length, "NO_ORDER");
        require(newMinPrice18 <= MAX_MIN_PRICE, "BAD_PRICE");
        Order storage o = _orders[id];
        require(o.seller == msg.sender, "NOT_SELLER");
        require(o.open, "CLOSED");
        o.minPrice18 = newMinPrice18;
        emit MinPriceUpdated(id, msg.sender, newMinPrice18);
    }

    // ---------------- 机器人分批执行（无提款权限） ----------------

    /// @notice 机器人对指定订单执行 1 笔固定拆单卖出，卖出所得 DAI 立刻 1% 入 FEE_TO、99% 秒到卖家钱包
    /// @param id     队列订单号
    /// @param minOut 本笔路由最少换回的 DAI 总量（防三明治攻击，由机器人按池子储备实时算出）
    function executeChunk(uint256 id, uint256 minOut) external onlyKeeper nonReentrant returns (uint256 netDai, uint256 fee) {
        require(id < _orders.length, "NO_ORDER");
        Order storage o = _orders[id];
        require(o.open && o.ailLeft > 0, "CLOSED");

        // 极微小粉尘直接退回卖家并结单
        if (o.ailLeft <= DUST_TAIL) {
            uint256 dust = o.ailLeft;
            o.ailLeft = 0;
            o.open = false;
            totalQueuedAil -= dust;
            _removeOpen(id);
            _push(AILGNS, o.seller, dust);
            emit OrderClosed(id, o.seller, dust, false);
            return (0, 0);
        }

        uint256 sellAmt = o.ailLeft > chunkAil ? chunkAil : o.ailLeft;
        o.ailLeft -= sellAmt;
        totalQueuedAil -= sellAmt;

        uint256 d0 = IERC20(DAI).balanceOf(address(this));
        address[] memory path = new address[](2);
        path[0] = AILGNS;
        path[1] = DAI;
        IUniswapV2Router(ROUTER).swapExactTokensForTokensSupportingFeeOnTransferTokens(
            sellAmt,
            minOut,
            path,
            address(this),
            block.timestamp
        );
        uint256 daiOut = IERC20(DAI).balanceOf(address(this)) - d0;
        require(daiOut > 0 && daiOut >= minOut, "LOW_OUT");

        fee = (daiOut * FEE_BPS) / 10_000;
        netDai = daiOut - fee;

        // 合约级强制保护卖家最低净到手单价
        if (o.minPrice18 > 0) {
            require(netDai * 1e18 >= sellAmt * o.minPrice18, "PRICE_TOO_LOW");
        }

        o.daiPaid += netDai;
        o.feePaid += fee;
        o.chunksDone += 1;
        totalAilSold += sellAmt;
        totalDaiPaid += netDai;
        totalFeePaid += fee;

        uint256 dustRefund = 0;
        if (o.ailLeft <= DUST_TAIL) {
            dustRefund = o.ailLeft;
            o.ailLeft = 0;
            o.open = false;
            if (dustRefund > 0) totalQueuedAil -= dustRefund;
            _removeOpen(id);
        }

        // 秒到：99% DAI 直接打卖家钱包，1% 直接打平台收款钱包
        _push(DAI, o.seller, netDai);
        if (fee > 0) _push(DAI, FEE_TO, fee);
        if (dustRefund > 0) _push(AILGNS, o.seller, dustRefund);

        emit ChunkFilled(id, o.seller, sellAmt, netDai, fee, o.ailLeft);
        if (!o.open) emit OrderClosed(id, o.seller, dustRefund, false);
    }

    // ---------------- 参数管理（无资金权限） ----------------

    function setConfig(address newKeeper, uint256 newChunkAil, uint256 newMaxQueueAil, bool newPaused) external onlyAdmin {
        require(newKeeper != address(0), "ZERO_KEEPER");
        require(newChunkAil >= MIN_CHUNK && newChunkAil <= MAX_CHUNK, "BAD_CHUNK");
        require(newMaxQueueAil <= MAX_CAP_LIMIT, "BAD_CAP");
        keeper = newKeeper;
        chunkAil = newChunkAil;
        maxQueueAil = newMaxQueueAil;
        paused = newPaused;
        emit ConfigUpdated(newKeeper, newChunkAil, newMaxQueueAil, newPaused);
    }

    function transferAdmin(address newAdmin) external onlyAdmin {
        require(newAdmin != address(0), "ZERO_ADMIN");
        admin = newAdmin;
    }

    // ---------------- 只读查询（前端 & 机器人一次读取） ----------------

    function orderCount() external view returns (uint256) {
        return _orders.length;
    }

    function openOrderCount() external view returns (uint256) {
        return _openIds.length;
    }

    function availableAil() public view returns (uint256) {
        return maxQueueAil > totalQueuedAil ? maxQueueAil - totalQueuedAil : 0;
    }

    function getQueueInfo()
        external
        view
        returns (
            uint256 cap,
            uint256 queued,
            uint256 avail,
            uint256 chunk,
            uint256 openN,
            bool isPaused,
            uint256 soldTotal,
            uint256 daiTotal,
            uint256 feeTotal
        )
    {
        return (
            maxQueueAil,
            totalQueuedAil,
            availableAil(),
            chunkAil,
            _openIds.length,
            paused,
            totalAilSold,
            totalDaiPaid,
            totalFeePaid
        );
    }

    function getOpenOrders() external view returns (uint256[] memory ids, Order[] memory list) {
        uint256 n = _openIds.length;
        ids = new uint256[](n);
        list = new Order[](n);
        for (uint256 i = 0; i < n; i++) {
            uint256 id = _openIds[i];
            ids[i] = id;
            list[i] = _orders[id];
        }
    }

    function getOrder(uint256 id) external view returns (Order memory) {
        require(id < _orders.length, "NO_ORDER");
        return _orders[id];
    }

    function getUserOrders(address user, uint256 limit) external view returns (uint256[] memory ids, Order[] memory list) {
        uint256[] storage all = _userIds[user];
        uint256 total = all.length;
        uint256 n = total > limit ? limit : total;
        ids = new uint256[](n);
        list = new Order[](n);
        for (uint256 i = 0; i < n; i++) {
            uint256 id = all[total - 1 - i];
            ids[i] = id;
            list[i] = _orders[id];
        }
    }

    // ---------------- 内部工具 ----------------

    function _removeOpen(uint256 id) private {
        uint256 pos = _openPos[id];
        if (pos == 0) return;
        uint256 idx = pos - 1;
        uint256 lastIdx = _openIds.length - 1;
        if (idx != lastIdx) {
            uint256 lastId = _openIds[lastIdx];
            _openIds[idx] = lastId;
            _openPos[lastId] = pos;
        }
        _openIds.pop();
        _openPos[id] = 0;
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
