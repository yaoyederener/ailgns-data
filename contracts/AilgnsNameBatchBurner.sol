// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title AilgnsNameBatchBurner - 零托管、无管理员、不可升级的 .ailgns 域名一键批量销毁合约（Anubis 链）
/// @notice 核心安全不变量：
///         1. 零托管、无管理员、无升级入口、拒收原生币，合约本身永不持有任何代币或域名 NFT；
///         2. 唯一目标 NFT 写死为官方 .ailgns 合约（0xBc40…d988），唯一接收地址写死为黑洞地址
///            0x000000000000000000000000000000000000dEaD，任何路径都无法将用户域名转给第三方；
///         3. from 写死为 msg.sender（禁止外部传参），即便用户长期保持 setApprovalForAll 授权，
///            也绝无任何第三方可替用户销毁或挪动哪怕 1 枚域名；
///         4. 链上主名字无条件硬保护：每次调用自动读取 AilgnsNames.nameOf(msg.sender)，
///            若待销毁清单包含调用者当前生效的主名字，整笔交易直接回滚（PRIMARY_PROTECTED），
///            如需销毁主名字必须先在官网主动取消主名字；
///         5. 每次销毁直接调用 AilgnsNames.transferFrom(msg.sender, DEAD, id)，链上自动发出标准
///            Transfer(msg.sender, DEAD, id) 事件，100% 兼容账本、创世销毁统计与中奖核对；
///         6. 单笔上限 MAX_BATCH = 50，附带 deadline 过期保护与逐枚 ownerOf == DEAD 事后断言。
interface IAilgnsNames {
    function ownerOf(uint256 id) external view returns (address);
    function nameOf(address a) external view returns (string memory);
    function transferFrom(address from, address to, uint256 id) external;
}

contract AilgnsNameBatchBurner {
    address public constant AILGNS_NFT = 0xBc408e9d7350967e7247c917a086Cb4ECE0Ed988;
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 public constant MAX_BATCH = 50;

    uint256 private _lock = 1;

    event NamesBatchBurned(
        address indexed burner,
        uint256 count,
        uint256[] burnedIds
    );

    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    /// @notice 一笔交易批量将调用者名下最多 50 枚 .ailgns 域名永久转入黑洞地址 0x000…dEaD
    /// @param tokenIds  待销毁的域名 tokenId 数组（1 ~ 50 枚，不可包含当前生效的主名字）
    /// @param deadline  交易截止时间戳（超时自动回滚，防止滞留交易延后误执行）
    /// @return burnedCount 本笔实际成功永久销毁的域名数量（>= 1）
    function batchBurn(
        uint256[] calldata tokenIds,
        uint256 deadline
    ) external nonReentrant returns (uint256 burnedCount) {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        uint256 len = tokenIds.length;
        require(len > 0 && len <= MAX_BATCH, "BAD_LEN");

        IAilgnsNames nft = IAilgnsNames(AILGNS_NFT);

        // 无条件读取调用者当前生效的主名字 tokenId（与 AilgnsNames.idOf 一致：keccak256(bytes(label))）
        uint256 primaryId = 0;
        string memory prim = nft.nameOf(msg.sender);
        if (bytes(prim).length > 0) {
            primaryId = uint256(keccak256(bytes(prim)));
        }

        uint256[] memory tmp = new uint256[](len);
        for (uint256 i = 0; i < len; ) {
            uint256 id = tokenIds[i];
            require(id != 0, "ZERO_ID");
            if (primaryId != 0) {
                require(id != primaryId, "PRIMARY_PROTECTED");
            }

            // 容错跳过已烧掉、已转出或已过期的域名，避免重发/重试整批失败；
            // 同时自动防止重复 tokenId 被二次计入 burnedCount（第二次查询时 owner 已是 DEAD）
            address curOwner;
            try nft.ownerOf(id) returns (address o) {
                curOwner = o;
            } catch {
                curOwner = address(0);
            }

            if (curOwner == msg.sender) {
                nft.transferFrom(msg.sender, DEAD, id);
                require(nft.ownerOf(id) == DEAD, "BURN_VERIFY_FAILED");
                tmp[burnedCount] = id;
                unchecked {
                    ++burnedCount;
                }
            }

            unchecked {
                ++i;
            }
        }

        require(burnedCount > 0, "NOTHING_BURNED");

        uint256[] memory burnedIds = new uint256[](burnedCount);
        for (uint256 j = 0; j < burnedCount; ) {
            burnedIds[j] = tmp[j];
            unchecked {
                ++j;
            }
        }

        emit NamesBatchBurned(msg.sender, burnedCount, burnedIds);
    }
}
