// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20Asset {
    function balanceOf(address owner) external view returns (uint256);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/// @title AiLGNS 斗地主 Anubis 链托管结算合约
/// @notice 支持 LGNS / DAI / AiLGNS 三种代币三席本金锁定、裁判按牌局结果结算、赢家净赢额 2% 划入收款地址；
///         超过房间截止时间未结算的房间，任何人都可触发原路全额退回已锁定本金，资金不会滞留。
contract DdzEscrow {
    enum Status { Unknown, Open, Settled, Refunded }

    struct Room {
        Status status;
        uint8 fundedMask;
        uint64 expiry;
        IERC20Asset token;
        address[3] players;
        uint256 baseUnit;
        uint256 deposit;
    }

    uint256 public constant ANUBIS_CHAIN_ID = 6714;

    address public immutable referee;
    address public immutable operator;
    mapping(address => bool) public allowedToken;
    mapping(bytes32 => Room) private rooms;
    bool private entering;

    event Opened(bytes32 indexed room, address indexed token, address[3] players, uint256 baseUnit, uint256 deposit, uint64 expiry);
    event Funded(bytes32 indexed room, uint8 seat, address indexed player, uint256 deposit);
    event Settled(bytes32 indexed room, uint8 landlord, uint8 winner, uint256 multiplier, uint256[3] payouts, uint256 fee);
    event Refunded(bytes32 indexed room, uint8 fundedMask);

    modifier anubisOnly() {
        require(block.chainid == ANUBIS_CHAIN_ID, "ANUBIS_ONLY");
        _;
    }

    modifier onlyReferee() {
        require(msg.sender == referee, "REFEREE");
        _;
    }

    modifier nonReentrant() {
        require(!entering, "BUSY");
        entering = true;
        _;
        entering = false;
    }

    constructor(address operator_, address[3] memory tokens) anubisOnly {
        require(operator_ != address(0) && operator_ != address(this), "OPERATOR");
        operator = operator_;
        referee = msg.sender;
        for (uint8 i = 0; i < 3; i++) {
            address token = tokens[i];
            require(token != address(0) && token.code.length != 0 && !allowedToken[token], "TOKEN");
            allowedToken[token] = true;
        }
    }

    function open(
        bytes32 room,
        address token,
        address[3] calldata players,
        uint256 baseUnit,
        uint256 deposit,
        uint64 expiry
    ) external anubisOnly onlyReferee {
        Room storage r = rooms[room];
        require(room != bytes32(0) && r.status == Status.Unknown, "ROOM");
        require(allowedToken[token] && expiry > block.timestamp, "TERMS");
        require(baseUnit > 0 && deposit >= baseUnit && deposit <= type(uint256).max / 3, "AMOUNT");
        for (uint8 i = 0; i < 3; i++) {
            require(players[i] != address(0) && players[i] != address(this), "PLAYER");
            for (uint8 j = 0; j < i; j++) require(players[j] != players[i], "DUPLICATE_PLAYER");
        }
        r.status = Status.Open;
        r.token = IERC20Asset(token);
        r.players = players;
        r.baseUnit = baseUnit;
        r.deposit = deposit;
        r.expiry = expiry;
        emit Opened(room, token, players, baseUnit, deposit, expiry);
    }

    function state(bytes32 room) external view returns (uint8 status, uint8 fundedMask, uint64 expiry) {
        Room storage r = rooms[room];
        return (uint8(r.status), r.fundedMask, r.expiry);
    }

    function terms(bytes32 room) external view returns (address token, address[3] memory players, uint256 baseUnit, uint256 deposit) {
        Room storage r = rooms[room];
        return (address(r.token), r.players, r.baseUnit, r.deposit);
    }

    function fund(bytes32 room) external anubisOnly nonReentrant {
        Room storage r = rooms[room];
        require(r.status == Status.Open && block.timestamp < r.expiry, "CLOSED");
        for (uint8 i = 0; i < 3; i++) {
            if (r.players[i] != msg.sender) continue;
            uint8 bit = uint8(1) << i;
            require((r.fundedMask & bit) == 0, "FUNDED");
            r.fundedMask |= bit;
            _moveExact(r.token, msg.sender, address(this), r.deposit);
            emit Funded(room, i, msg.sender, r.deposit);
            return;
        }
        revert("SEAT");
    }

    function settle(bytes32 room, uint8 landlord, uint8 winner, uint256 multiplier)
        external
        anubisOnly
        onlyReferee
        nonReentrant
    {
        Room storage r = rooms[room];
        require(r.status == Status.Open && block.timestamp < r.expiry && r.fundedMask == 7, "NOT_ACTIVE");
        require(landlord < 3 && winner < 3 && multiplier != 0 && (multiplier & (multiplier - 1)) == 0, "RESULT");
        r.status = Status.Settled;
        (uint256[3] memory payouts, uint256 fee) = _payouts(r, landlord, winner, multiplier);
        for (uint8 i = 0; i < 3; i++) _moveExact(r.token, address(this), r.players[i], payouts[i]);
        _moveExact(r.token, address(this), operator, fee);
        emit Settled(room, landlord, winner, multiplier, payouts, fee);
    }

    function _payouts(Room storage r, uint8 landlord, uint8 winner, uint256 multiplier)
        private
        view
        returns (uint256[3] memory payouts, uint256 fee)
    {
        uint256 deposit = r.deposit;
        uint256 pairLoss = multiplier > deposit / r.baseUnit ? deposit : multiplier * r.baseUnit;
        if (winner == landlord) {
            uint256 gain = 2 * pairLoss;
            fee = gain / 50;
            for (uint8 i = 0; i < 3; i++) {
                payouts[i] = i == landlord ? deposit + gain - fee : deposit - pairLoss;
            }
        } else {
            uint256 totalLoss = 2 * pairLoss;
            if (totalLoss > deposit) totalLoss = deposit;
            payouts[landlord] = deposit - totalLoss;
            uint256 extra = totalLoss % 2;
            for (uint8 i = 0; i < 3; i++) {
                if (i == landlord) continue;
                uint256 gain = totalLoss / 2 + extra;
                extra = 0;
                fee += gain / 50;
                payouts[i] = deposit + gain - gain / 50;
            }
        }
    }

    function refund(bytes32 room) external anubisOnly nonReentrant {
        Room storage r = rooms[room];
        require(r.status == Status.Open && block.timestamp >= r.expiry, "NOT_EXPIRED");
        r.status = Status.Refunded;
        for (uint8 i = 0; i < 3; i++) {
            if ((r.fundedMask & (uint8(1) << i)) != 0) {
                _moveExact(r.token, address(this), r.players[i], r.deposit);
            }
        }
        emit Refunded(room, r.fundedMask);
    }

    function _moveExact(IERC20Asset token, address from, address to, uint256 value) private {
        if (value == 0) return;
        uint256 fromBefore = token.balanceOf(from);
        uint256 toBefore = token.balanceOf(to);
        bytes memory callData = from == address(this)
            ? abi.encodeCall(token.transfer, (to, value))
            : abi.encodeCall(token.transferFrom, (from, to, value));
        (bool ok, bytes memory result) = address(token).call(callData);
        require(ok && (result.length == 0 || abi.decode(result, (bool))), "TOKEN_CALL");
        require(token.balanceOf(from) == fromBefore - value && token.balanceOf(to) == toBefore + value, "INEXACT_TRANSFER");
    }
}
