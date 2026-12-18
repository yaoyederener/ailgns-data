// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

interface IPair {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112, uint112, uint32);
    function price0CumulativeLast() external view returns (uint256);
    function price1CumulativeLast() external view returns (uint256);
}

interface IERC721Receiver {
    function onERC721Received(address operator, address from, uint256 tokenId, bytes calldata data) external returns (bytes4);
}

/// @title .anubis 域名（遵循 .ailgns 定价与命名标准，升级防闪电贷双槽 TWAP 报价与精确到账校验）
/// @notice 任何人付 DAI（或 AiLGNS，按链上 30 分钟～24 小时 Uniswap V2 TWAP 与现货两者取高计价）即可注册 xxx.anubis：
///         英文 3 个字符 640 DAI / 年，4 个字符 160 DAI / 年，5 个及以上 5 DAI / 年；
///         带汉字的名字：2 个字 50 DAI / 年，3 个字及以上 5 DAI / 年；
///         允许小写字母 a-z、数字 0-9、连字符 -（不在首尾）、常用汉字（Unicode 4E00–9FFF），最多 32 个字符；英文最少 3 位，带汉字最少 2 字。
///         每个名字为 ERC721 NFT，可转让与交易；主人可改指向地址并设为反向主名字。
///         到期后有 90 天宽限期，宽限期内任何人都可代为续费（归属仍属原主人）；宽限期过后任何人可重新注册。
///         收费地址、价格与规则写死在合约内，无管理员、不可升级、不可修改。
contract AnubisNames {
    IERC20 public immutable DAI;
    address public immutable AILGNS;
    address public immutable AILGNS_PAIR; // AiLGNS/DAI Uniswap V2 交易对
    bool public immutable AILGNS_IS_TOKEN0;
    address public immutable PAYEE; // 注册费、续费全部直接打进回购分账合约
    address public immutable RESERVE; // 官方保留名主人（官方收款钱包）

    uint256 public constant PRICE_3 = 640e18;
    uint256 public constant PRICE_4 = 160e18;
    uint256 public constant PRICE_5 = 5e18;
    uint256 public constant PRICE_CN2 = 50e18; // 中文 2 个字
    uint256 public constant PRICE_CN = 5e18; // 中文 3 个字及以上
    uint256 public constant YEAR = 365 days;
    uint256 public constant GRACE = 90 days;
    uint256 public constant MAX_YEARS = 100; // 一次最多买 100 年（相当于永久）

    // 防闪电贷/三明治/陈旧价格参数：AiLGNS 计价要求 30 分钟 <= 窗口 <= 24 小时、流动池 >= 50,000 DAI，并取 max(TWAP, 现货)
    uint32 public constant TWAP_PERIOD = 30 minutes;
    uint32 public constant MAX_TWAP_AGE = 24 hours;
    uint256 public constant MIN_DAI_RESERVE = 50_000e18;
    uint256 private constant Q112 = 1 << 112;
    uint256 private constant Q112_MASK = Q112 - 1;

    uint256 public prevCum;
    uint32 public prevTime;
    uint256 public currCum;
    uint32 public currTime;

    string public constant name = "Anubis Names";
    string public constant symbol = "ANUBISNAME";

    mapping(uint256 => address) private _owners;
    mapping(address => uint256) private _balances; // ERC721 账面余额（含宽限期未回收名；实际有效归属以 ownerOf 为准）
    mapping(uint256 => address) private _approved;
    mapping(address => mapping(address => bool)) private _operators;

    mapping(uint256 => string) public labelOf; // 名字（不带 .anubis）
    mapping(uint256 => uint256) public expires; // 到期时间
    mapping(uint256 => address) private _addr; // 名字指向的地址
    mapping(address => uint256) private _primary; // 地址的主名字（反向解析）

    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event Approval(address indexed owner, address indexed approved, uint256 indexed tokenId);
    event ApprovalForAll(address indexed owner, address indexed operator, bool approved);
    event NameRegistered(uint256 indexed id, string label, address indexed owner, uint256 cost, uint256 expires);
    event Paid(address indexed payer, address indexed token, uint256 amount, uint256 costDai);
    event NameRenewed(uint256 indexed id, string label, uint256 cost, uint256 expires);
    event AddrChanged(uint256 indexed id, address addr);
    event PrimaryChanged(address indexed addr, uint256 indexed id);
    event TwapObserved(uint256 cumulative, uint32 timestamp);

    uint256 private _lock = 1;
    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    /// @param tokens [DAI, AiLGNS, AiLGNS/DAI 交易对]
    constructor(address[3] memory tokens, address payee, address reserve, string[] memory reserved) {
        require(tokens[0] != address(0) && tokens[1] != address(0) && tokens[2] != address(0), "ZERO_ADDRESS");
        require(tokens[0] != tokens[1] && payee != address(0) && reserve != address(0), "ZERO_ADDRESS");
        (address t0, address t1) = (IPair(tokens[2]).token0(), IPair(tokens[2]).token1());
        bool isT0 = (t0 == tokens[1] && t1 == tokens[0]);
        require(isT0 || (t0 == tokens[0] && t1 == tokens[1]), "BAD_PAIR");

        DAI = IERC20(tokens[0]);
        AILGNS = tokens[1];
        AILGNS_PAIR = tokens[2];
        AILGNS_IS_TOKEN0 = isT0;
        PAYEE = payee;
        RESERVE = reserve;

        (uint256 initCum, uint32 initTs, , uint256 rDai) = _currentCumulative();
        require(rDai >= MIN_DAI_RESERVE, "LOW_LIQUIDITY");
        prevCum = initCum;
        prevTime = initTs;
        currCum = initCum;
        currTime = initTs;
        emit TwapObserved(initCum, initTs);

        for (uint256 i = 0; i < reserved.length; i++) {
            require(valid(reserved[i]), "BAD_NAME");
            uint256 id = idOf(reserved[i]);
            require(_owners[id] == address(0), "DUPLICATE");
            labelOf[id] = reserved[i];
            expires[id] = block.timestamp + 100 * YEAR;
            _mint(reserve, id);
            _addr[id] = reserve;
            emit NameRegistered(id, reserved[i], reserve, 0, expires[id]);
            emit AddrChanged(id, reserve);
        }
    }

    // ---------- TWAP 观察 ----------

    /// @notice 免许可刷新 AiLGNS/DAI 双槽 TWAP 观察点（每隔 >=30 分钟推进一次，基准窗始终 >=30 分钟）
    function observe() external {
        (uint256 cum, uint32 ts, , ) = _currentCumulative();
        _rollTwap(cum, ts);
    }

    // ---------- 查询 ----------

    function idOf(string memory label) public pure returns (uint256) {
        return uint256(keccak256(bytes(label)));
    }

    /// @notice 名字有几个合规字符（中文一个字算 1 个）；不合规返回 0。
    function length(string memory label) public pure returns (uint256 n) {
        (uint256 c, bool cn) = _scan(label);
        if (c < (cn ? 2 : 3) || c > 32) return 0;
        return c;
    }

    /// @notice 名字里有没有汉字（有汉字就按中文价格）
    function isChinese(string memory label) public pure returns (bool cn) {
        (, cn) = _scan(label);
    }

    function _scan(string memory label) private pure returns (uint256 n, bool cn) {
        bytes memory b = bytes(label);
        if (b.length == 0 || b.length > 96 || b[0] == "-" || b[b.length - 1] == "-") return (0, false);
        uint256 i = 0;
        while (i < b.length) {
            uint8 c = uint8(b[i]);
            if ((c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39) || c == 0x2d) {
                i += 1;
            } else if (c >= 0xe4 && c <= 0xe9 && i + 2 < b.length) {
                uint8 c2 = uint8(b[i + 1]);
                uint8 c3 = uint8(b[i + 2]);
                if (c2 < 0x80 || c2 > 0xbf || c3 < 0x80 || c3 > 0xbf || (c == 0xe4 && c2 < 0xb8)) return (0, false);
                i += 3;
                cn = true;
            } else {
                return (0, false);
            }
            n += 1;
        }
    }

    /// @notice 名字是否合规：最多 32 个字符；英文最少 3 个，带汉字最少 2 个；仅允许 a-z、0-9、-、常用汉字
    function valid(string memory label) public pure returns (bool) {
        (uint256 n, bool cn) = _scan(label);
        return n >= (cn ? 2 : 3) && n <= 32;
    }

    /// @notice 一年的价格（DAI，18 位小数）；不合规名字直接回滚
    function yearPrice(string memory label) public pure returns (uint256) {
        (uint256 n, bool cn) = _scan(label);
        require(n >= (cn ? 2 : 3) && n <= 32, "BAD_NAME");
        if (cn) return n == 2 ? PRICE_CN2 : PRICE_CN;
        return n == 3 ? PRICE_3 : n == 4 ? PRICE_4 : PRICE_5;
    }

    function price(string memory label, uint256 years_) public pure returns (uint256) {
        require(years_ >= 1 && years_ <= MAX_YEARS, "BAD_YEARS");
        return yearPrice(label) * years_;
    }

    /// @notice 用 DAI 或 AiLGNS 支付 cost（DAI 计价）需要多少最小单位：
    ///         DAI 原样返回；AiLGNS 强制校验流动池深度 >= 50,000 DAI 且 30 分钟 <= TWAP 窗口 <= 24 小时，并取 max(TWAP, 现货)。
    function quote(uint256 cost, address token) public view returns (uint256) {
        if (token == address(DAI)) return cost;
        require(token == AILGNS, "BAD_TOKEN");
        (uint256 amount, , ) = _quoteAilgns(cost);
        return amount;
    }

    /// @notice 能不能注册：合规，并且从没注册过或者过了 90 天宽限期
    function available(string memory label) public view returns (bool) {
        return valid(label) && expires[idOf(label)] + GRACE < block.timestamp;
    }

    /// @notice xxx.anubis 指向哪个地址（过期返回 0）
    function resolve(string memory label) external view returns (address) {
        uint256 id = idOf(label);
        return expires[id] > block.timestamp ? _addr[id] : address(0);
    }

    function addrOf(uint256 id) external view returns (address) {
        return expires[id] > block.timestamp ? _addr[id] : address(0);
    }

    /// @notice 地址的主名字（反向解析）：名字没过期、而且还指向这个地址才算，否则返回空
    function nameOf(address a) external view returns (string memory) {
        uint256 id = _primary[a];
        if (id == 0 || expires[id] <= block.timestamp || _addr[id] != a) return "";
        return labelOf[id];
    }

    // ---------- 注册、续费 ----------

    /// @notice 注册 label.anubis 给 owner，付 years_ 年费用。token 选 DAI 或 AiLGNS（先授权本合约）；maxAmount 保护付款人滑点上限
    function register(string calldata label, address owner, uint256 years_, address token, uint256 maxAmount) external nonReentrant {
        require(owner != address(0), "ZERO_ADDRESS");
        require(years_ >= 1 && years_ <= MAX_YEARS, "BAD_YEARS");
        require(valid(label), "BAD_NAME");
        uint256 id = idOf(label);
        require(expires[id] + GRACE < block.timestamp, "TAKEN");
        uint256 cost = price(label, years_);
        _pay(cost, token, maxAmount);
        address prev = _owners[id];
        labelOf[id] = label;
        expires[id] = block.timestamp + years_ * YEAR;
        if (prev == address(0)) _mint(owner, id);
        else _move(prev, owner, id); // 过了宽限期的旧名字：从旧主人那里收回给新主人
        _addr[id] = owner;
        emit NameRegistered(id, label, owner, cost, expires[id]);
        emit AddrChanged(id, owner);
    }

    /// @notice 续费：在有效期内或 90 天宽限期内，任何人均可代付续费（归属仍属原主人）；过了宽限期只能重新注册
    function renew(string calldata label, uint256 years_, address token, uint256 maxAmount) external nonReentrant {
        require(years_ >= 1 && years_ <= MAX_YEARS, "BAD_YEARS");
        uint256 id = idOf(label);
        require(_owners[id] != address(0) && expires[id] + GRACE >= block.timestamp, "NOT_RENEWABLE");
        require(expires[id] + years_ * YEAR <= block.timestamp + (MAX_YEARS + 1) * YEAR, "TOO_LONG");
        uint256 cost = price(label, years_);
        _pay(cost, token, maxAmount);
        expires[id] += years_ * YEAR;
        emit NameRenewed(id, label, cost, expires[id]);
    }

    // ---------- 主人设置 ----------

    /// @notice 把名字指向某个地址（只有主人能改；挂单托管期间市场合约会设为 address(0) 防止误转账锁死）
    function setAddr(uint256 id, address a) external {
        require(ownerOf(id) == msg.sender, "NOT_OWNER");
        _addr[id] = a;
        emit AddrChanged(id, a);
    }

    /// @notice 把名字设成「我的主名字」：名字必须未过期且指向自己；id 填 0 表示取消
    function setPrimary(uint256 id) external {
        if (id != 0) require(expires[id] > block.timestamp && _addr[id] == msg.sender, "NOT_YOURS");
        _primary[msg.sender] = id;
        emit PrimaryChanged(msg.sender, id);
    }

    // ---------- ERC721 ----------

    function supportsInterface(bytes4 i) external pure returns (bool) {
        return i == 0x01ffc9a7 || i == 0x80ac58cd || i == 0x5b5e139f; // ERC165、ERC721、ERC721Metadata
    }

    function balanceOf(address a) external view returns (uint256) {
        require(a != address(0), "ZERO_ADDRESS");
        return _balances[a];
    }

    /// @notice 过期了就不再属于任何人（宽限期里只能续费、不能转让）
    function ownerOf(uint256 id) public view returns (address) {
        address o = _owners[id];
        require(o != address(0) && expires[id] > block.timestamp, "EXPIRED_OR_NONE");
        return o;
    }

    /// @notice 元数据与 ownerOf 一致：过期名回滚；label 仅含 [a-z0-9-\u4e00-\u9fff]，无需额外 JSON 转义
    function tokenURI(uint256 id) external view returns (string memory) {
        ownerOf(id);
        return string.concat('data:application/json;utf8,{"name":"', labelOf[id], '.anubis","description":"Anubis name service: ', labelOf[id], '.anubis"}');
    }

    function approve(address to, uint256 id) external {
        address o = ownerOf(id);
        require(msg.sender == o || _operators[o][msg.sender], "NOT_ALLOWED");
        _approved[id] = to;
        emit Approval(o, to, id);
    }

    function getApproved(uint256 id) external view returns (address) {
        ownerOf(id);
        return _approved[id];
    }

    function setApprovalForAll(address operator, bool ok) external {
        _operators[msg.sender][operator] = ok;
        emit ApprovalForAll(msg.sender, operator, ok);
    }

    function isApprovedForAll(address o, address operator) external view returns (bool) {
        return _operators[o][operator];
    }

    function transferFrom(address from, address to, uint256 id) public {
        address o = ownerOf(id);
        require(o == from, "WRONG_FROM");
        require(to != address(0), "ZERO_ADDRESS");
        require(msg.sender == o || _approved[id] == msg.sender || _operators[o][msg.sender], "NOT_ALLOWED");
        _move(from, to, id);
        _addr[id] = to; // 转让后名字自动指向新主人（买家拿到就能用）
        emit AddrChanged(id, to);
    }

    function safeTransferFrom(address from, address to, uint256 id) external {
        safeTransferFrom(from, to, id, "");
    }

    function safeTransferFrom(address from, address to, uint256 id, bytes memory data) public {
        transferFrom(from, to, id);
        if (to.code.length > 0) {
            require(IERC721Receiver(to).onERC721Received(msg.sender, from, id, data) == IERC721Receiver.onERC721Received.selector, "UNSAFE_RECEIVER");
        }
    }

    // ---------- 内部 ----------

    function _pay(uint256 cost, address token, uint256 maxAmount) private {
        require(msg.sender != PAYEE, "PAYEE_SELF");
        uint256 amount;
        if (token == address(DAI)) {
            amount = cost;
        } else {
            require(token == AILGNS, "BAD_TOKEN");
            uint256 cum;
            uint32 ts;
            (amount, cum, ts) = _quoteAilgns(cost);
            _rollTwap(cum, ts);
        }
        require(amount > 0 && amount <= maxAmount, "PRICE_CHANGED");
        uint256 balBefore = IERC20(token).balanceOf(PAYEE);
        require(IERC20(token).transferFrom(msg.sender, PAYEE, amount), "PAY_FAILED");
        require(IERC20(token).balanceOf(PAYEE) - balBefore == amount, "FEE_ON_TRANSFER");
        emit Paid(msg.sender, token, amount, cost);
    }

    function _currentCumulative() private view returns (uint256 cum, uint32 curTime, uint256 rTok, uint256 rDai) {
        (uint112 r0, uint112 r1, uint32 tsLast) = IPair(AILGNS_PAIR).getReserves();
        (rTok, rDai) = AILGNS_IS_TOKEN0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        require(rTok > 0 && rDai > 0, "NO_PRICE");
        cum = AILGNS_IS_TOKEN0
            ? IPair(AILGNS_PAIR).price1CumulativeLast()
            : IPair(AILGNS_PAIR).price0CumulativeLast();
        curTime = uint32(block.timestamp);
        if (curTime != tsLast) {
            uint32 dt;
            unchecked {
                dt = curTime - tsLast;
            }
            uint256 spotQ112 = (rTok << 112) / rDai;
            unchecked {
                cum += spotQ112 * dt;
            }
        }
    }

    function _rollTwap(uint256 cum, uint32 ts) private {
        uint32 elapsed;
        unchecked {
            elapsed = ts - currTime;
        }
        if (elapsed >= TWAP_PERIOD) {
            prevCum = currCum;
            prevTime = currTime;
            currCum = cum;
            currTime = ts;
            emit TwapObserved(cum, ts);
        }
    }

    function _quoteAilgns(uint256 cost) private view returns (uint256 amount, uint256 cum, uint32 ts) {
        uint256 rTok;
        uint256 rDai;
        (cum, ts, rTok, rDai) = _currentCumulative();
        require(rDai >= MIN_DAI_RESERVE, "LOW_LIQUIDITY");

        uint32 dtCurr;
        uint32 dtPrev;
        unchecked {
            dtCurr = ts - currTime;
            dtPrev = ts - prevTime;
        }
        uint256 baseCum;
        uint32 elapsed;
        if (dtCurr >= TWAP_PERIOD) {
            baseCum = currCum;
            elapsed = dtCurr;
        } else if (dtPrev >= TWAP_PERIOD) {
            baseCum = prevCum;
            elapsed = dtPrev;
        } else {
            revert("TWAP_NOT_READY");
        }
        require(elapsed <= MAX_TWAP_AGE, "TWAP_STALE");

        uint256 cumDiff;
        unchecked {
            cumDiff = cum - baseCum;
        }
        uint256 avgTokPerDaiQ112 = cumDiff / elapsed;
        require(avgTokPerDaiQ112 > 0, "NO_PRICE");

        uint256 twapAmt = _mulDivQ112Up(cost, avgTokPerDaiQ112);
        // rTok 为 uint112 (< 2^112)，cost <= 64,000e18 (< 2^76)，因此 cost * rTok 远小于 2^256
        require(cost <= type(uint256).max / rTok, "COST_OVERFLOW");
        uint256 prod = cost * rTok;
        uint256 spotAmt = (prod / rDai) + (prod % rDai > 0 ? 1 : 0);
        amount = twapAmt >= spotAmt ? twapAmt : spotAmt;
    }

    /// @dev 512 位精确计算 ceil(a * b / 2^112)：纯位移实现，无需牛顿迭代或除法逆元，零精度误差
    function _mulDivQ112Up(uint256 a, uint256 b) private pure returns (uint256 result) {
        uint256 prod0;
        uint256 prod1;
        assembly {
            let mm := mulmod(a, b, not(0))
            prod0 := mul(a, b)
            prod1 := sub(sub(mm, prod0), lt(mm, prod0))
        }
        require(prod1 < Q112, "MUL_DIV_OVF");
        result = (prod1 << 144) | (prod0 >> 112);
        if ((prod0 & Q112_MASK) != 0) {
            result += 1;
        }
    }

    function _mint(address to, uint256 id) private {
        _owners[id] = to;
        _balances[to] += 1;
        emit Transfer(address(0), to, id);
    }

    function _move(address from, address to, uint256 id) private {
        delete _approved[id];
        if (_primary[from] == id) {
            _primary[from] = 0;
            emit PrimaryChanged(from, 0);
        }
        _balances[from] -= 1;
        _balances[to] += 1;
        _owners[id] = to;
        emit Transfer(from, to, id);
    }
}
