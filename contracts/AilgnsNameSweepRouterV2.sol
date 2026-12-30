// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title AiLGNS 域名市场一键批量扫单路由 V2（跨 .ailgns V1 3% / .ailgns V2 2% / .lgns V1 3% 原子混合扫货）
/// @notice 在一笔交易内帮买家原子扫入最多 20 个官方域名市场挂单：
///         1. 两阶段精确扣款：先链上核对所有目标挂单（自动跳过已售、已撤、已过期、域名已过期、陈旧槽位、超价或本人挂单），
///            只从 msg.sender 精确划转实际可成交订单的买家应付总额（V1 含 3% / V2 含 2%），不预扣多余 DAI、无需找零；
///         2. 逐笔调用白名单官方市场 buy()，立即将每个买到的域名 NFT 转发给 msg.sender 并校验归属；
///         3. 交易结束前清零对全部市场合约的 DAI 授权，并断言合约 DAI 余额与调用前完全一致（0 滞留）；
///         4. 不可变白名单（三官方市场）、无管理员、不可升级、拒收原生币、防重入。
interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

interface INameMarket {
    struct Order {
        address maker;
        bool sell;
        bool open;
        uint64 expiry;
        uint256 tokenId;
        uint256 price;
    }

    function ordersCount() external view returns (uint256);
    function getOrder(uint256 id) external view returns (Order memory);
    function feeOf(uint256 price) external view returns (uint256);
    function buy(uint256 id, uint256 maxPay) external;
}

interface INameMarketV2 is INameMarket {
    function NFT() external view returns (address);
    function DAI() external view returns (address);
    function activeSellOrder(uint256 tokenId) external view returns (uint256);
}

interface INameNFT {
    function expires(uint256 id) external view returns (uint256);
    function ownerOf(uint256 id) external view returns (address);
    function transferFrom(address from, address to, uint256 id) external;
}

contract AilgnsNameSweepRouterV2 {
    address public constant DAI = 0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14;
    address public constant AILGNS_NFT = 0xBc408e9d7350967e7247c917a086Cb4ECE0Ed988;
    address public constant LGNS_NFT = 0x93Af23fE74e5180f54f0996FA6BB6c157775f7F3;

    address public constant AILGNS_MARKET_V1 = 0xCb3670DB84ec9e9Dd8c9f341e461c29E4e789A7E;
    address public constant LGNS_MARKET_V1 = 0x2894d4fe8788140Ee7E48e6DCBAA2E8D987Ef64d;

    address public immutable AILGNS_MARKET_V2;

    uint256 public constant MAX_ORDERS = 20;
    uint256 private constant MAX_SAFE_PRICE = type(uint256).max / 10_300;

    uint256 private _lock = 1;

    event NameBought(
        address indexed market,
        uint256 indexed orderId,
        address indexed buyer,
        uint256 tokenId,
        uint256 price,
        uint256 fee
    );
    event NameSwept(address indexed buyer, uint256 count, uint256 totalPaid);

    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(address ailgnsMarketV2) {
        require(ailgnsMarketV2 != address(0), "ZERO_MARKET");
        require(ailgnsMarketV2 != AILGNS_MARKET_V1 && ailgnsMarketV2 != LGNS_MARKET_V1, "DUP_MARKET");
        require(ailgnsMarketV2.code.length > 0, "NOT_CONTRACT");
        require(
            INameMarketV2(ailgnsMarketV2).NFT() == AILGNS_NFT && INameMarketV2(ailgnsMarketV2).DAI() == DAI,
            "BAD_AIL_V2"
        );
        AILGNS_MARKET_V2 = ailgnsMarketV2;
    }

    receive() external payable {
        revert("NO_NATIVE");
    }

    fallback() external payable {
        revert("NO_NATIVE");
    }

    struct Plan {
        bool ok;
        address nft;
        uint256 tokenId;
        uint256 price;
        uint256 fee;
        uint256 cost;
    }

    struct Summary {
        uint256 count;
        uint256 needAilV1;
        uint256 needLgnsV1;
        uint256 needAilV2;
        uint256 totalPaid;
    }

    struct Counts {
        uint256 ailV1;
        uint256 lgnsV1;
        uint256 ailV2;
        bool hasAilV1;
        bool hasLgnsV1;
        bool hasAilV2;
    }

    /// @notice 一笔交易批量扫入最多 20 个官方域名市场挂单（跨 V1 3% 与 V2 2% 买方手续费自动适配）
    function sweep(
        address[] calldata markets,
        uint256[] calldata ids,
        uint256[] calldata maxPays,
        uint256 minGot,
        uint256 deadline
    ) external nonReentrant returns (uint256 count, uint256 totalPaid) {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        uint256 n = ids.length;
        require(n > 0 && n <= MAX_ORDERS && markets.length == n && maxPays.length == n, "BAD_ARGS");
        require(minGot >= 1 && minGot <= n, "BAD_MIN_GOT");

        (Plan[] memory plans, Summary memory sum) = _planAll(markets, ids, maxPays);
        require(sum.count >= minGot, "TOO_FEW_FILLED");

        uint256 balBefore = IERC20(DAI).balanceOf(address(this));
        _callDai(abi.encodeWithSelector(IERC20.transferFrom.selector, msg.sender, address(this), sum.totalPaid));
        require(IERC20(DAI).balanceOf(address(this)) - balBefore == sum.totalPaid, "DAI_PULL_MISMATCH");

        if (sum.needAilV1 > 0) _approveDai(AILGNS_MARKET_V1, sum.needAilV1);
        if (sum.needLgnsV1 > 0) _approveDai(LGNS_MARKET_V1, sum.needLgnsV1);
        if (sum.needAilV2 > 0) _approveDai(AILGNS_MARKET_V2, sum.needAilV2);

        _execAll(markets, ids, plans);

        if (sum.needAilV1 > 0) _approveDai(AILGNS_MARKET_V1, 0);
        if (sum.needLgnsV1 > 0) _approveDai(LGNS_MARKET_V1, 0);
        if (sum.needAilV2 > 0) _approveDai(AILGNS_MARKET_V2, 0);

        require(IERC20(DAI).balanceOf(address(this)) == balBefore, "DAI_LEFT_IN_ROUTER");
        emit NameSwept(msg.sender, sum.count, sum.totalPaid);
        return (sum.count, sum.totalPaid);
    }

    function _planAll(
        address[] calldata markets,
        uint256[] calldata ids,
        uint256[] calldata maxPays
    ) private view returns (Plan[] memory plans, Summary memory sum) {
        plans = new Plan[](ids.length);
        Counts memory c;

        for (uint256 i = 0; i < ids.length; ) {
            address m = markets[i];
            address nft = _nftOf(m);
            uint256 mCount = _marketCount(m, c);

            if (ids[i] < mCount && !_isDupId(markets, ids, i)) {
                Plan memory p = _inspectOrder(m, nft, ids[i], maxPays[i]);
                if (p.ok && !_isDupToken(plans, i, nft, p.tokenId)) {
                    plans[i] = p;
                    if (m == AILGNS_MARKET_V1) sum.needAilV1 += p.cost;
                    else if (m == LGNS_MARKET_V1) sum.needLgnsV1 += p.cost;
                    else sum.needAilV2 += p.cost;
                    sum.totalPaid += p.cost;
                    unchecked {
                        ++sum.count;
                    }
                }
            }

            unchecked {
                ++i;
            }
        }
    }

    function _marketCount(address m, Counts memory c) private view returns (uint256) {
        if (m == AILGNS_MARKET_V1) {
            if (!c.hasAilV1) {
                c.ailV1 = INameMarket(m).ordersCount();
                c.hasAilV1 = true;
            }
            return c.ailV1;
        }
        if (m == LGNS_MARKET_V1) {
            if (!c.hasLgnsV1) {
                c.lgnsV1 = INameMarket(m).ordersCount();
                c.hasLgnsV1 = true;
            }
            return c.lgnsV1;
        }
        if (!c.hasAilV2) {
            c.ailV2 = INameMarket(m).ordersCount();
            c.hasAilV2 = true;
        }
        return c.ailV2;
    }

    function _inspectOrder(
        address m,
        address nft,
        uint256 id,
        uint256 maxPay
    ) private view returns (Plan memory p) {
        INameMarket.Order memory o = INameMarket(m).getOrder(id);
        if (
            !o.sell ||
            !o.open ||
            block.timestamp >= o.expiry ||
            o.maker == address(0) ||
            o.maker == msg.sender ||
            o.maker == address(this) ||
            o.price == 0 ||
            o.price > maxPay ||
            o.price > MAX_SAFE_PRICE
        ) {
            return p;
        }
        if (m == AILGNS_MARKET_V2 && INameMarketV2(m).activeSellOrder(o.tokenId) != id + 1) {
            return p;
        }
        uint256 fee = INameMarket(m).feeOf(o.price);
        uint256 cost = o.price + fee;
        if (cost > maxPay) return p;
        if (INameNFT(nft).expires(o.tokenId) <= block.timestamp) return p;
        try INameNFT(nft).ownerOf(o.tokenId) returns (address curOwner) {
            if (curOwner != m) return p;
        } catch {
            return p;
        }

        p.ok = true;
        p.nft = nft;
        p.tokenId = o.tokenId;
        p.price = o.price;
        p.fee = fee;
        p.cost = cost;
    }

    function _execAll(
        address[] calldata markets,
        uint256[] calldata ids,
        Plan[] memory plans
    ) private {
        uint256 n = plans.length;
        for (uint256 i = 0; i < n; ) {
            Plan memory p = plans[i];
            if (p.ok) {
                address m = markets[i];
                uint256 id = ids[i];
                INameMarket(m).buy(id, p.cost);
                INameNFT(p.nft).transferFrom(address(this), msg.sender, p.tokenId);
                require(INameNFT(p.nft).ownerOf(p.tokenId) == msg.sender, "NFT_NOT_DELIVERED");
                emit NameBought(m, id, msg.sender, p.tokenId, p.price, p.fee);
            }
            unchecked {
                ++i;
            }
        }
    }

    function _nftOf(address market) private view returns (address) {
        if (market == AILGNS_MARKET_V1 || market == AILGNS_MARKET_V2) return AILGNS_NFT;
        if (market == LGNS_MARKET_V1) return LGNS_NFT;
        revert("BAD_MARKET");
    }

    function _isDupId(
        address[] calldata markets,
        uint256[] calldata ids,
        uint256 idx
    ) private pure returns (bool) {
        address m = markets[idx];
        uint256 id = ids[idx];
        for (uint256 j = 0; j < idx; ) {
            if (markets[j] == m && ids[j] == id) return true;
            unchecked {
                ++j;
            }
        }
        return false;
    }

    function _isDupToken(
        Plan[] memory plans,
        uint256 idx,
        address nft,
        uint256 tokenId
    ) private pure returns (bool) {
        for (uint256 j = 0; j < idx; ) {
            if (plans[j].ok && plans[j].nft == nft && plans[j].tokenId == tokenId) return true;
            unchecked {
                ++j;
            }
        }
        return false;
    }

    function _approveDai(address spender, uint256 amount) private {
        _callDai(abi.encodeWithSelector(IERC20.approve.selector, spender, amount));
    }

    function _callDai(bytes memory data) private {
        (bool ok, bytes memory ret) = DAI.call(data);
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "DAI_CALL_FAILED");
    }
}
