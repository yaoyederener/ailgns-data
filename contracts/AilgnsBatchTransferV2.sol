// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title AilgnsBatchTransferV2 - 零托管、无管理员、链上订单级永久防重的 ERC20 批量/单笔发送合约
/// @notice 核心安全不变量：
///         1. 零托管、无管理员、无升级入口、拒收原生币，合约执行过程中不留存任何代转代币，且禁止将合约自身设为收款人；
///         2. from 写死为 msg.sender，且防重表按 executedOrder[msg.sender][orderId] 隔离，
///            第三方既无法动用专户授权，也无法抢注或污染专户的 orderId；
///         3. 每笔业务单（分红/本金打款单或退款份额单）携带唯一不可变 bytes32 orderId：
///            采用 CEI（先置位 executedOrder[msg.sender][oid] = true，再 transferFrom）+ 重入锁，
///            即使钱包忽略 nonce、卡弹窗迟到、断网重连、重新授权或更换批次组合，
///            同一 orderId 在链上 EVM 共识层 100% 最多只能成功执行一次，数学级杜绝双付！
///         4. 每次 transferFrom 直接产生「msg.sender（专户）→ 收款人」标准 ERC20 Transfer 日志
///            与 OrderTransferred 审计日志，并通过 isExecutedBatch 提供无延迟同块链上只读核验。
contract AilgnsBatchTransferV2 {
    bytes4 private constant TRANSFER_FROM_SEL = 0x23b872dd;

    uint256 private _locked = 1;

    /// @notice sender => orderId => 是否已成功链上执行（永久不可逆，按 sender 隔离）
    mapping(address => mapping(bytes32 => bool)) public executedOrder;

    event OrderTransferred(
        address indexed sender,
        address indexed token,
        bytes32 indexed orderId,
        address to,
        uint256 amount
    );

    event BatchTransferredV2(
        address indexed token,
        address indexed sender,
        uint256 count,
        uint256 totalAmount
    );

    modifier nonReentrant() {
        require(_locked == 1, "REENTRANT");
        _locked = 2;
        _;
        _locked = 1;
    }

    function batchTransferWithIds(
        address token,
        bytes32[] calldata orderIds,
        address[] calldata recipients,
        uint256[] calldata amounts
    ) external nonReentrant {
        uint256 n = orderIds.length;
        require(token != address(0) && token.code.length > 0, "NO_TOKEN_CODE");
        require(n > 0 && n <= 100 && n == recipients.length && n == amounts.length, "BAD_LEN");

        uint256 total = 0;
        for (uint256 i = 0; i < n; ) {
            bytes32 oid = orderIds[i];
            address to = recipients[i];
            uint256 amt = amounts[i];
            require(oid != bytes32(0) && to != address(0) && to != address(this) && amt > 0, "BAD_ITEM");
            require(!executedOrder[msg.sender][oid], "ORDER_ALREADY_PAID");

            // CEI：先永久标记本 orderId 已执行，再调用外部代币 transferFrom
            executedOrder[msg.sender][oid] = true;

            (bool ok, bytes memory ret) = token.call(
                abi.encodeWithSelector(TRANSFER_FROM_SEL, msg.sender, to, amt)
            );
            require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "XFER_FAIL");

            emit OrderTransferred(msg.sender, token, oid, to, amt);

            total += amt;
            unchecked {
                ++i;
            }
        }

        emit BatchTransferredV2(token, msg.sender, n, total);
    }

    function isExecutedBatch(
        address sender,
        bytes32[] calldata orderIds
    ) external view returns (bool[] memory paid) {
        uint256 n = orderIds.length;
        paid = new bool[](n);
        for (uint256 i = 0; i < n; ) {
            paid[i] = executedOrder[sender][orderIds[i]];
            unchecked {
                ++i;
            }
        }
    }
}
