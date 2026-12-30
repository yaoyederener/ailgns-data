// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
}

interface INameNFTV2 {
    function ownerOf(uint256 tokenId) external view returns (address);
    function expires(uint256 tokenId) external view returns (uint256);
    function setAddr(uint256 tokenId, address a) external;
    function transferFrom(address from, address to, uint256 tokenId) external;
}

/// @title AiLGNS 域名托管交易合约 V2（.ailgns / .lgns 通用 · 总手续费 6% = 买家 2% + 卖家 4%）
/// @notice 1. 无管理员、不可升级、无暂停开关、拒收原生币：规则与收款地址在部署时永久写死；
///         2. 双边费率写死：买家付标价 + 2%（BUYER_FEE_BPS = 200），卖家实收标价 - 4%（SELLER_FEE_BPS = 400），
///            总计 6%（TOTAL_FEE_BPS = 600）单笔实时直达 feeRecipient，合约 0 资金滞留；
///         3. 仅开放点对点卖单（list / buy / cancel / refundExpired），禁用泛求购 bid / sellTo 防垃圾新注套利；
///         4. list() 将挂单截止时间截断至不晚于域名到期时间（expiry <= expires[tokenId]），防宽限期续费被 MEV 截胡；
///         5. 托管入库立即清空解析指向 setAddr(tokenId, address(0)) 防他人按域名误转锁死在合约，成交/撤单自动恢复指向新主人；
///         6. activeSellOrder 唯一卖单槽位确保过期重注后旧挂单自动失效，批量 refundExpired 自动跳过宽限期卖单防 DoS。
contract AilgnsNameMarketV2 {
    address public immutable NFT;
    address public immutable DAI;
    address public immutable feeRecipient;

    uint256 public constant BUYER_FEE_BPS = 200;  // 买家手续费 2%（在标价之外另付）
    uint256 public constant SELLER_FEE_BPS = 400; // 卖家手续费 4%（从成交标价内扣除）
    uint256 public constant TOTAL_FEE_BPS = 600;  // 合计手续费 6%
    uint256 public constant FEE_BPS = 200;        // 兼容旧版只读接口：返回买方额外费率 2%

    uint256 public constant MIN_PRICE = 1e15; // 最低挂单价 0.001 DAI（防粉尘 0 手续费刷单）
    uint256 public constant MAX_PRICE = type(uint256).max / 10_200;
    uint256 public constant MIN_DURATION = 10 minutes;
    uint256 public constant MAX_DURATION = 30 days;

    struct Order {
        address maker;
        bool sell;
        bool open;
        uint64 expiry;
        uint256 tokenId;
        uint256 price;
    }

    Order[] private _orders;
    mapping(uint256 => uint256) public activeSellOrder; // tokenId => orderId + 1（0 表示当前无有效托管卖单）
    uint256 private _lock = 1;

    event Created(uint256 indexed id, address indexed maker, bool sell, uint256 tokenId, uint256 price, uint64 expiry);
    event Filled(uint256 indexed id, address indexed taker, uint256 tokenId, uint256 price, uint256 fee);
    event FeeSplit(uint256 indexed id, uint256 buyerFee, uint256 sellerFee, uint256 sellerNet);
    event Closed(uint256 indexed id, address indexed maker, bool expired);

    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(address nft, address dai, address feeRecipient_) {
        require(nft != address(0) && dai != address(0) && feeRecipient_ != address(0), "ZERO_ADDRESS");
        require(nft != dai, "SAME_TOKEN");
        require(nft.code.length > 0 && dai.code.length > 0, "NOT_CONTRACT");
        NFT = nft;
        DAI = dai;
        feeRecipient = feeRecipient_;
    }

    receive() external payable {
        revert("NO_NATIVE");
    }

    fallback() external payable {
        revert("NO_NATIVE");
    }

    // ---------------- 费率计算（纯函数） ----------------

    /// @notice 兼容 V1 / 扫单路由：返回买家在标价之外需额外支付的 2% 手续费
    function feeOf(uint256 price) public pure returns (uint256) {
        return buyerFeeOf(price);
    }

    function buyerFeeOf(uint256 price) public pure returns (uint256) {
        return (price * BUYER_FEE_BPS) / 10_000;
    }

    function sellerFeeOf(uint256 price) public pure returns (uint256) {
        return (price * SELLER_FEE_BPS) / 10_000;
    }

    function sellerNetOf(uint256 price) public pure returns (uint256) {
        return price - sellerFeeOf(price);
    }

    // ---------------- 挂单 ----------------

    function list(uint256 tokenId, uint256 price, uint64 duration) external nonReentrant returns (uint256 id) {
        require(price >= MIN_PRICE && price <= MAX_PRICE, "BAD_PRICE");
        require(duration >= MIN_DURATION && duration <= MAX_DURATION, "BAD_DURATION");
        uint256 nameExp = INameNFTV2(NFT).expires(tokenId);
        require(nameExp >= block.timestamp + MIN_DURATION, "EXPIRING_SOON");
        _clearStaleSellOrder(tokenId);
        _pullNft(msg.sender, tokenId);
        // 托管期间清空解析指向，防止第三方按域名向市场合约误转账导致资金锁死
        INameNFTV2(NFT).setAddr(tokenId, address(0));
        id = _orders.length;
        uint256 rawExp = block.timestamp + duration;
        uint256 clampedExp = rawExp < nameExp ? rawExp : nameExp;
        require(clampedExp <= type(uint64).max, "EXPIRY_OVF");
        uint64 expiry = uint64(clampedExp);
        _orders.push(Order(msg.sender, true, true, expiry, tokenId, price));
        activeSellOrder[tokenId] = id + 1;
        emit Created(id, msg.sender, true, tokenId, price, expiry);
    }

    /// @notice 禁用不指定域名的全集泛求购单，防止低价垃圾新注与临过期砸盘套利
    function bid(uint256, uint64) external pure returns (uint256) {
        revert("BIDS_DISABLED");
    }

    // ---------------- 成交 ----------------

    function buy(uint256 id, uint256 maxPay) external nonReentrant {
        Order storage o = _open(id);
        require(o.sell, "NOT_SELL_ORDER");
        require(o.maker != msg.sender, "OWN_ORDER");
        require(msg.sender != feeRecipient, "FEE_RECIPIENT_BUY");
        require(activeSellOrder[o.tokenId] == id + 1, "STALE_ORDER");
        require(INameNFTV2(NFT).ownerOf(o.tokenId) == address(this), "NFT_NOT_HELD");

        uint256 price = o.price;
        uint256 buyerFee = buyerFeeOf(price);
        uint256 sellerFee = sellerFeeOf(price);
        uint256 sellerNet = price - sellerFee;
        uint256 totalFee = buyerFee + sellerFee;
        uint256 totalPay = price + buyerFee;
        require(totalPay <= maxPay, "PRICE_CHANGED");

        o.open = false;
        activeSellOrder[o.tokenId] = 0;

        if (o.maker == feeRecipient) {
            // 严守守恒：sellerNet + totalFee == price + buyerFee == totalPay
            _pullExact(msg.sender, feeRecipient, totalPay);
        } else {
            if (sellerNet > 0) _pullExact(msg.sender, o.maker, sellerNet);
            if (totalFee > 0) _pullExact(msg.sender, feeRecipient, totalFee);
        }

        INameNFTV2(NFT).transferFrom(address(this), msg.sender, o.tokenId);
        require(INameNFTV2(NFT).ownerOf(o.tokenId) == msg.sender, "NFT_NOT_DELIVERED");
        emit Filled(id, msg.sender, o.tokenId, price, totalFee);
        emit FeeSplit(id, buyerFee, sellerFee, sellerNet);
        emit Closed(id, o.maker, false);
    }

    function sellTo(uint256, uint256, uint256) external pure {
        revert("BIDS_DISABLED");
    }

    // ---------------- 撤单 / 过期退回 ----------------

    function cancel(uint256 id) external nonReentrant {
        require(id < _orders.length, "NO_ORDER");
        require(_orders[id].maker == msg.sender, "NOT_MAKER");
        require(_tryClose(id, false), "NFT_EXPIRED_RENEW_FIRST");
    }

    /// @notice 批量退回已过期挂单：遇处于 90 天宽限期的卖单自动跳过而非整批回滚，杜绝批量 DoS
    function refundExpired(uint256[] calldata ids) external nonReentrant {
        for (uint256 i = 0; i < ids.length; ) {
            uint256 id = ids[i];
            if (id < _orders.length && _orders[id].open && block.timestamp >= _orders[id].expiry) {
                _tryClose(id, true);
            }
            unchecked {
                ++i;
            }
        }
    }

    function _clearStaleSellOrder(uint256 tokenId) private {
        uint256 slot = activeSellOrder[tokenId];
        if (slot == 0) return;
        bool stillHeld = false;
        try INameNFTV2(NFT).ownerOf(tokenId) returns (address cur) {
            stillHeld = (cur == address(this));
        } catch {}
        require(!stillHeld, "ALREADY_LISTED");
        uint256 prevId = slot - 1;
        activeSellOrder[tokenId] = 0;
        if (_orders[prevId].open) {
            _orders[prevId].open = false;
            emit Closed(prevId, _orders[prevId].maker, true);
        }
    }

    /// @dev 返回 true 表示已成功关单；返回 false 仅表示域名正处过期宽限期，需原卖家先续费后再安全撤单
    function _tryClose(uint256 id, bool expired) private returns (bool) {
        Order storage o = _orders[id];
        require(o.open, "CLOSED");
        if (activeSellOrder[o.tokenId] == id + 1) {
            address cur;
            try INameNFTV2(NFT).ownerOf(o.tokenId) returns (address c) {
                cur = c;
            } catch {
                return false;
            }
            o.open = false;
            activeSellOrder[o.tokenId] = 0;
            if (cur == address(this)) {
                INameNFTV2(NFT).transferFrom(address(this), o.maker, o.tokenId);
            }
        } else {
            o.open = false;
        }
        emit Closed(id, o.maker, expired);
        return true;
    }

    // ---------------- 查询 ----------------

    function ordersCount() external view returns (uint256) {
        return _orders.length;
    }

    function getOrder(uint256 id) external view returns (Order memory) {
        return _orders[id];
    }

    function getOrders(uint256 from, uint256 count) external view returns (Order[] memory list_) {
        uint256 end = from + count;
        if (end > _orders.length) end = _orders.length;
        if (from >= end) return new Order[](0);
        list_ = new Order[](end - from);
        for (uint256 i = from; i < end; ) {
            list_[i - from] = _orders[i];
            unchecked {
                ++i;
            }
        }
    }

    // ---------------- 内部转账 ----------------

    function _open(uint256 id) private view returns (Order storage o) {
        require(id < _orders.length, "NO_ORDER");
        o = _orders[id];
        require(o.open, "CLOSED");
        require(block.timestamp < o.expiry, "EXPIRED");
    }

    function _pullNft(address from, uint256 tokenId) private {
        INameNFTV2(NFT).transferFrom(from, address(this), tokenId);
        require(INameNFTV2(NFT).ownerOf(tokenId) == address(this), "NFT_NOT_RECEIVED");
    }

    function _pullExact(address from, address to, uint256 amount) private {
        uint256 beforeBal = IERC20(DAI).balanceOf(to);
        (bool ok, bytes memory ret) = DAI.call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "TOKEN_TRANSFER_FAILED");
        require(IERC20(DAI).balanceOf(to) - beforeBal == amount, "TRANSFER_MISMATCH");
    }
}
