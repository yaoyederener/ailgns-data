// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title AilgnsNameBatchTransfer - 零托管、无管理员、不可升级的 .ailgns / .lgns / .anubis 域名一键批量转移合约（Anubis 链）
/// @notice 核心安全不变量：
///         1. 零托管、无管理员、无升级入口、拒收原生币，合约本身永不持有任何代币或域名 NFT；
///         2. 目标 NFT 写死白名单，仅允许官方 .ailgns（0xBc40…d988）、.lgns（0x93Af…f7F3）与 .anubis（0x34c0…357D），
///            拒绝任意第三方或恶意 NFT 合约；
///         3. from 写死为 msg.sender（禁止外部传参），即便用户长期保持 setApprovalForAll 授权，
///            也绝无任何第三方可替用户挪动哪怕 1 枚域名；
///         4. 收款地址链上硬校验：拒绝零地址、预编译地址（<= 0xff）、黑洞地址 0x000…dEaD（永久销毁请走批量销毁合约）、
///            调用者自身、本合约自身及官方域名 NFT 合约地址；
///         5. 全部转移均通过 safeTransferFrom(msg.sender, to, id) 执行，若收款地址为未实现
///            IERC721Receiver 的合约（如代币/路由/托管合约），链上直接回滚 UNSAFE_RECEIVER，杜绝域名永久锁死；
///            并附带事后 ownerOf(id) == to 断言与 nonReentrant 重入锁；
///         6. 主名字链上默认硬保护：allowPrimary == false 时自动读取 nft.nameOf(msg.sender) 并拦截主名字
///            （PRIMARY_PROTECTED）；仅在调用者显式传入 allowPrimary == true 时允许一并迁出主名字；
///         7. 支持两种批量模式（单笔上限 MAX_BATCH = 50，附带 deadline 过期保护与 DUPLICATE_ID 去重校验）：
///            - batchTransfer（1 对 1：钱包搬家 / 小号归集 / 批量转赠给同一收款地址）；
///            - batchTransferMany（1 对多：按名单分别发给多个收款地址，适合团队分发）。
interface IAilgnsNames {
    function ownerOf(uint256 id) external view returns (address);
    function nameOf(address a) external view returns (string memory);
    function safeTransferFrom(address from, address to, uint256 id) external;
}

contract AilgnsNameBatchTransfer {
    address public constant AILGNS_NFT = 0xBc408e9d7350967e7247c917a086Cb4ECE0Ed988;
    address public constant LGNS_NFT = 0x93Af23fE74e5180f54f0996FA6BB6c157775f7F3;
    address public constant ANUBIS_NFT = 0x34c0d64107c305944BE39A980f954808793d357D;
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 public constant MAX_BATCH = 50;

    uint256 private _lock = 1;

    event NamesBatchTransferred(
        address indexed sender,
        address indexed nft,
        address indexed recipient,
        uint256 count,
        uint256[] transferredIds
    );

    event NamesBatchDistributed(
        address indexed sender,
        address indexed nft,
        uint256 count,
        address[] recipients,
        uint256[] transferredIds
    );

    modifier nonReentrant() {
        require(_lock == 1, "REENTRANT");
        _lock = 2;
        _;
        _lock = 1;
    }

    function _validateNft(address nft) private pure {
        require(nft == AILGNS_NFT || nft == LGNS_NFT || nft == ANUBIS_NFT, "UNSUPPORTED_NFT");
    }

    function _validateRecipient(address to) private view {
        require(to != address(0), "ZERO_RECIPIENT");
        require(uint160(to) > 0xff, "PRECOMPILE_RECIPIENT");
        require(to != DEAD, "USE_BATCH_BURNER");
        require(to != msg.sender, "SELF_TRANSFER");
        require(to != address(this), "SELF_CONTRACT");
        require(to != AILGNS_NFT && to != LGNS_NFT && to != ANUBIS_NFT, "NFT_CONTRACT");
    }

    function _primaryIdOf(IAilgnsNames nftContract, address user) private view returns (uint256) {
        string memory prim = nftContract.nameOf(user);
        if (bytes(prim).length == 0) {
            return 0;
        }
        return uint256(keccak256(bytes(prim)));
    }

    function _validateTokenIds(
        uint256[] calldata tokenIds,
        uint256 primaryId,
        bool allowPrimary
    ) private pure {
        uint256 len = tokenIds.length;
        for (uint256 i = 0; i < len; ) {
            uint256 id = tokenIds[i];
            require(id != 0, "ZERO_ID");
            if (!allowPrimary && primaryId != 0) {
                require(id != primaryId, "PRIMARY_PROTECTED");
            }
            for (uint256 j = i + 1; j < len; ) {
                require(tokenIds[j] != id, "DUPLICATE_ID");
                unchecked {
                    ++j;
                }
            }
            unchecked {
                ++i;
            }
        }
    }

    /// @notice 1 对 1 批量转移：一笔交易将调用者名下最多 50 枚同后缀域名转给同一个目标地址
    /// @param nft          官方域名 NFT 合约地址（仅支持 AILGNS_NFT / LGNS_NFT / ANUBIS_NFT）
    /// @param to           目标接收地址（非零、非黑洞、非自身、非合约陷阱）
    /// @param tokenIds     待转移的域名 tokenId 数组（1 ~ 50 枚，不可重复）
    /// @param deadline     交易截止时间戳（超时自动回滚，防止滞留交易延后误执行）
    /// @param allowPrimary 是否允许包含调用者当前生效的主名字（默认建议 false，防止误转主名字）
    /// @return transferredCount 本笔实际成功转移的域名数量（>= 1）
    function batchTransfer(
        address nft,
        address to,
        uint256[] calldata tokenIds,
        uint256 deadline,
        bool allowPrimary
    ) external nonReentrant returns (uint256 transferredCount) {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        _validateNft(nft);
        _validateRecipient(to);

        uint256 len = tokenIds.length;
        require(len > 0 && len <= MAX_BATCH, "BAD_LEN");

        IAilgnsNames nftContract = IAilgnsNames(nft);
        uint256 primaryId = allowPrimary ? 0 : _primaryIdOf(nftContract, msg.sender);
        _validateTokenIds(tokenIds, primaryId, allowPrimary);

        uint256[] memory tmp = new uint256[](len);
        for (uint256 i = 0; i < len; ) {
            uint256 id = tokenIds[i];

            address curOwner;
            try nftContract.ownerOf(id) returns (address o) {
                curOwner = o;
            } catch {
                curOwner = address(0);
            }

            if (curOwner == msg.sender) {
                nftContract.safeTransferFrom(msg.sender, to, id);
                require(nftContract.ownerOf(id) == to, "TRANSFER_VERIFY_FAILED");
                tmp[transferredCount] = id;
                unchecked {
                    ++transferredCount;
                }
            }

            unchecked {
                ++i;
            }
        }

        require(transferredCount > 0, "NOTHING_TRANSFERRED");

        uint256[] memory transferredIds = new uint256[](transferredCount);
        for (uint256 j = 0; j < transferredCount; ) {
            transferredIds[j] = tmp[j];
            unchecked {
                ++j;
            }
        }

        emit NamesBatchTransferred(msg.sender, nft, to, transferredCount, transferredIds);
    }

    /// @notice 1 对多批量分发：一笔交易将调用者名下最多 50 枚同后缀域名分别转给对应收款地址
    /// @param nft          官方域名 NFT 合约地址（仅支持 AILGNS_NFT / LGNS_NFT / ANUBIS_NFT）
    /// @param recipients   与 tokenIds 一一对应的目标接收地址数组
    /// @param tokenIds     待分发的域名 tokenId 数组（1 ~ 50 枚，不可重复）
    /// @param deadline     交易截止时间戳
    /// @param allowPrimary 是否允许包含调用者当前生效的主名字（默认建议 false）
    /// @return transferredCount 本笔实际成功转移的域名数量（>= 1）
    function batchTransferMany(
        address nft,
        address[] calldata recipients,
        uint256[] calldata tokenIds,
        uint256 deadline,
        bool allowPrimary
    ) external nonReentrant returns (uint256 transferredCount) {
        require(block.timestamp <= deadline, "DEADLINE_EXPIRED");
        _validateNft(nft);

        uint256 len = tokenIds.length;
        require(len > 0 && len <= MAX_BATCH && recipients.length == len, "BAD_LEN");

        for (uint256 k = 0; k < len; ) {
            _validateRecipient(recipients[k]);
            unchecked {
                ++k;
            }
        }

        IAilgnsNames nftContract = IAilgnsNames(nft);
        uint256 primaryId = allowPrimary ? 0 : _primaryIdOf(nftContract, msg.sender);
        _validateTokenIds(tokenIds, primaryId, allowPrimary);

        address[] memory tmpTo = new address[](len);
        uint256[] memory tmpId = new uint256[](len);
        for (uint256 i = 0; i < len; ) {
            uint256 id = tokenIds[i];
            address to = recipients[i];

            address curOwner;
            try nftContract.ownerOf(id) returns (address o) {
                curOwner = o;
            } catch {
                curOwner = address(0);
            }

            if (curOwner == msg.sender) {
                nftContract.safeTransferFrom(msg.sender, to, id);
                require(nftContract.ownerOf(id) == to, "TRANSFER_VERIFY_FAILED");
                tmpTo[transferredCount] = to;
                tmpId[transferredCount] = id;
                unchecked {
                    ++transferredCount;
                }
            }

            unchecked {
                ++i;
            }
        }

        require(transferredCount > 0, "NOTHING_TRANSFERRED");

        address[] memory actualRecipients = new address[](transferredCount);
        uint256[] memory transferredIds = new uint256[](transferredCount);
        for (uint256 j = 0; j < transferredCount; ) {
            actualRecipients[j] = tmpTo[j];
            transferredIds[j] = tmpId[j];
            unchecked {
                ++j;
            }
        }

        emit NamesBatchDistributed(msg.sender, nft, transferredCount, actualRecipients, transferredIds);
    }
}
