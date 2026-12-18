// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
}

interface IAnubisNames {
    function ownerOf(uint256 tokenId) external view returns (address);
    function expires(uint256 tokenId) external view returns (uint256);
    function setAddr(uint256 tokenId, address a) external;
    function transferFrom(address from, address to, uint256 tokenId) external;
}

/// @title .anubis 域名托管交易合约（与 .ailgns 域名市场同读取/卖单 ABI，全面修复四项域名特有安全边界）
/// @notice 1. 仅开放点对点卖单（list / buy / cancel / refundExpired），禁用不指定名字的全集 bid/sellTo，
///            彻底杜绝 5 DAI 垃圾新注套利与临过期 1 秒砸盘；
///         2. list() 强制将挂单截止时间截断至不晚于域名当前到期时间（expiry <= expires[tokenId]），
///            保证域名进入宽限期瞬间卖单自动过期不可 buy()，彻底杜绝卖家续费后被 MEV 抢购截胡；
///         3. list() 托管入库后立即调用 setAddr(tokenId, address(0))，托管期间 resolve() 返回零地址，
///            杜绝他人按域名误转账锁死在市场合约；成交/撤单 transferFrom 时自动恢复指向新主人/原卖家；
///         4. activeSellOrder 唯一卖单槽位确保过期重注后旧卖单自动失效不可窃取新主人域名，
///            且批量 refundExpired 优雅跳过宽限期卖单、绝不整批 DoS。
///         手续费 3%（FEE_BPS = 300）由买家另付，卖家拿完整标价；无管理员、不可升级、无暂停开关。
contract AnubisNameMarket {
    address public immutable NFT;
    address public immutable DAI;
    address public immutable feeRecipient;

    uint256 public constant FEE_BPS = 300;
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
        NFT = nft;
        DAI = dai;
        feeRecipient = feeRecipient_;
    }

    function feeOf(uint256 price) public pure returns (uint256) {
        return (price * FEE_BPS) / 10_000;
    }

    // ---------------- 挂单 ----------------

    function list(uint256 tokenId, uint256 price, uint64 duration) external nonReentrant returns (uint256 id) {
        require(price > 0, "ZERO_PRICE");
        require(duration >= MIN_DURATION && duration <= MAX_DURATION, "BAD_DURATION");
        uint256 nameExp = IAnubisNames(NFT).expires(tokenId);
        require(nameExp >= block.timestamp + MIN_DURATION, "EXPIRING_SOON");
        _clearStaleSellOrder(tokenId);
        _pullNft(msg.sender, tokenId);
        // 托管期间清空解析指向，防止第三方按域名向市场合约误转账导致资金锁死
        IAnubisNames(NFT).setAddr(tokenId, address(0));
        id = _orders.length;
        uint256 rawExp = block.timestamp + duration;
        uint256 clampedExp = rawExp < nameExp ? rawExp : nameExp;
        require(clampedExp <= type(uint64).max, "EXPIRY_OVF");
        uint64 expiry = uint64(clampedExp);
        _orders.push(Order(msg.sender, true, true, expiry, tokenId, price));
        activeSellOrder[tokenId] = id + 1;
        emit Created(id, msg.sender, true, tokenId, price, expiry);
    }

    /// @notice 开放铸造域名市场禁用全集泛求购单，防止垃圾新注与临过期砸盘套利（求购请走链下定向求购意向）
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
        require(IAnubisNames(NFT).ownerOf(o.tokenId) == address(this), "NFT_NOT_HELD");
        uint256 fee = feeOf(o.price);
        require(o.price + fee <= maxPay, "PRICE_CHANGED");
        o.open = false;
        activeSellOrder[o.tokenId] = 0;
        _pullExact(msg.sender, o.maker, o.price);
        if (fee > 0) _pullExact(msg.sender, feeRecipient, fee);
        IAnubisNames(NFT).transferFrom(address(this), msg.sender, o.tokenId);
        emit Filled(id, msg.sender, o.tokenId, o.price, fee);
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
        for (uint256 i = 0; i < ids.length; i++) {
            uint256 id = ids[i];
            if (id < _orders.length && _orders[id].open && block.timestamp >= _orders[id].expiry) {
                _tryClose(id, true);
            }
        }
    }

    function _clearStaleSellOrder(uint256 tokenId) private {
        uint256 slot = activeSellOrder[tokenId];
        if (slot == 0) return;
        bool stillHeld = false;
        try IAnubisNames(NFT).ownerOf(tokenId) returns (address cur) {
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

    /// @dev 返回 true 表示已成功关单；返回 false 仅表示域名正处过期宽限期，需原卖家先续费后再安全撤单（此时卖单已过期，无法被 buy() 截胡）
    function _tryClose(uint256 id, bool expired) private returns (bool) {
        Order storage o = _orders[id];
        require(o.open, "CLOSED");
        if (activeSellOrder[o.tokenId] == id + 1) {
            address cur;
            try IAnubisNames(NFT).ownerOf(o.tokenId) returns (address c) {
                cur = c;
            } catch {
                return false;
            }
            o.open = false;
            activeSellOrder[o.tokenId] = 0;
            if (cur == address(this)) {
                IAnubisNames(NFT).transferFrom(address(this), o.maker, o.tokenId);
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

    function getOrders(uint256 from, uint256 count) external view returns (Order[] memory result) {
        uint256 end = from + count;
        if (end > _orders.length) end = _orders.length;
        if (from >= end) return new Order[](0);
        result = new Order[](end - from);
        for (uint256 i = from; i < end; i++) result[i - from] = _orders[i];
    }

    // ---------------- 转账工具 ----------------

    function _open(uint256 id) private view returns (Order storage o) {
        require(id < _orders.length, "NO_ORDER");
        o = _orders[id];
        require(o.open, "CLOSED");
        require(block.timestamp < o.expiry, "EXPIRED");
    }

    function _pullNft(address from, uint256 tokenId) private {
        require(IAnubisNames(NFT).ownerOf(tokenId) == from, "NOT_OWNER");
        IAnubisNames(NFT).transferFrom(from, address(this), tokenId);
        require(IAnubisNames(NFT).ownerOf(tokenId) == address(this), "NFT_NOT_RECEIVED");
    }

    function _pullExact(address from, address to, uint256 amount) private {
        uint256 before = IERC20(DAI).balanceOf(to);
        _call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        require(IERC20(DAI).balanceOf(to) - before == amount, "TRANSFER_MISMATCH");
    }

    function _call(bytes memory data) private {
        (bool ok, bytes memory ret) = DAI.call(data);
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "TOKEN_TRANSFER_FAILED");
    }
}
