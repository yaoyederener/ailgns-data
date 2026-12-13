// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title AiLGNS 域名市场一键批量扫单合约（Anubis 链）
/// @notice 域名市场托管合约（AwakeNftEscrow）一笔交易只能买 1 个域名，扫 N 个域名钱包要确认 N 次。
///         本合约在一笔交易内帮买家原子扫入多个挂单域名：
///         1. 两阶段精确扣款：先链上核对所有目标挂单（跳过已售、已撤、已过期、域名已过期、价格超出上限或本人挂单），
///            只从 msg.sender 精确划转实际可成交订单的总额（含 3% 市场手续费），不预扣多余 DAI、无需退款找零；
///         2. 逐笔调用写死的官方域名市场合约 buy()，立即将每个买到的域名 NFT 转发给 msg.sender，并核对归属；
///         3. 交易结束前清零对市场合约的 DAI 授权，并断言合约 DAI 余额与调用前完全一致（0 滞留）；
///         4. 写死白名单（仅 .ailgns 与 .lgns 官方域名市场）、无管理员、不可升级、拒收原生币、防重入。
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
    function feeOf(uint256 price) external pure returns (uint256);
    function buy(uint256 id, uint256 maxPay) external;
}

interface INameNFT {
    function expires(uint256 id) external view returns (uint256);
    function ownerOf(uint256 id) external view returns (address);
    function transferFrom(address from, address to, uint256 id) external;
}

contract AilgnsNameSweepRouter {
    address public constant DAI = 0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14;
    address public constant AILGNS_MARKET = 0xCb3670DB84ec9e9Dd8c9f341e461c29E4e789A7E;
    address public constant AILGNS_NFT = 0xBc408e9d7350967e7247c917a086Cb4ECE0Ed988;
    address public constant LGNS_MARKET = 0x2894d4fe8788140Ee7E48e6DCBAA2E8D987Ef64d;
    address public constant LGNS_NFT = 0x93Af23fE74e5180f54f0996FA6BB6c157775f7F3;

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
        uint256 needAil;
        uint256 needLgns;
        uint256 totalPaid;
    }

    /// @notice 一笔交易批量扫入最多 20 个官方域名市场挂单
    /// @param markets  每笔目标挂单对应的市场合约地址（仅允许 AILGNS_MARKET 或 LGNS_MARKET）
    /// @param ids      挂单编号数组（与 markets 一一对应）
    /// @param maxPays  每笔挂单最多愿意支付的 DAI（含 3% 手续费），超出自动跳过
    /// @param minGot   至少成交几个域名（>= 1），不够则整笔回滚、不扣钱
    /// @param deadline 交易截止时间戳（防滞留交易在未来被意外成交）
    /// @return count     实际成交的域名数量
    /// @return totalPaid 实际支付的 DAI 总额（含 3% 手续费）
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

        if (sum.needAil > 0) _approveDai(AILGNS_MARKET, sum.needAil);
        if (sum.needLgns > 0) _approveDai(LGNS_MARKET, sum.needLgns);

        _execAll(markets, ids, plans);

        if (sum.needAil > 0) _approveDai(AILGNS_MARKET, 0);
        if (sum.needLgns > 0) _approveDai(LGNS_MARKET, 0);

        require(IERC20(DAI).balanceOf(address(this)) == balBefore, "DAI_LEFT_IN_ROUTER");
        emit NameSwept(msg.sender, sum.count, sum.totalPaid);
        return (sum.count, sum.totalPaid);
    }

    struct Counts {
        uint256 ail;
        uint256 lgns;
        bool hasAil;
        bool hasLgns;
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
                if (p.ok && !_isDupToken(markets, plans, i, p.tokenId)) {
                    plans[i] = p;
                    if (m == AILGNS_MARKET) sum.needAil += p.cost;
                    else sum.needLgns += p.cost;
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
        if (m == AILGNS_MARKET) {
            if (!c.hasAil) {
                c.ail = INameMarket(m).ordersCount();
                c.hasAil = true;
            }
            return c.ail;
        }
        if (!c.hasLgns) {
            c.lgns = INameMarket(m).ordersCount();
            c.hasLgns = true;
        }
        return c.lgns;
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
            o.maker == msg.sender ||
            o.maker == address(this) ||
            o.price == 0 ||
            o.price > maxPay ||
            o.price > MAX_SAFE_PRICE
        ) {
            return p;
        }
        uint256 fee = INameMarket(m).feeOf(o.price);
        uint256 cost = o.price + fee;
        if (cost > maxPay) return p;
        if (INameNFT(nft).expires(o.tokenId) <= block.timestamp) return p;
        if (INameNFT(nft).ownerOf(o.tokenId) != m) return p;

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

    function _nftOf(address market) private pure returns (address) {
        if (market == AILGNS_MARKET) return AILGNS_NFT;
        if (market == LGNS_MARKET) return LGNS_NFT;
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
        address[] calldata markets,
        Plan[] memory plans,
        uint256 idx,
        uint256 tokenId
    ) private pure returns (bool) {
        address m = markets[idx];
        for (uint256 j = 0; j < idx; ) {
            if (plans[j].ok && markets[j] == m && plans[j].tokenId == tokenId) return true;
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
