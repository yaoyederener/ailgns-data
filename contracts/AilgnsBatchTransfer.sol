// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title AilgnsBatchTransfer - 零托管、无管理员、零存储的 ERC20 一键批量发送合约
/// @notice 直接执行 token.transferFrom(msg.sender, recipients[i], amounts[i])：
///         1. 合约不留存任何代币余额，无 owner、无升级入口、无存储状态、拒收原生币；
///         2. from 写死为 msg.sender，任何第三方都无法动用他人的授权额度；
///         3. 每笔链上 ERC20 Transfer 事件均显示为「msg.sender（官方专户）→ 客户地址」，
///            账本清晰透明，且前端仅按当批精确总额 approve，发完后授权额度自动归零。
contract AilgnsBatchTransfer {
    bytes4 private constant TRANSFER_FROM_SEL = 0x23b872dd;

    event BatchTransferred(
        address indexed token,
        address indexed sender,
        uint256 count,
        uint256 totalAmount
    );

    function batchTransferFrom(
        address token,
        address[] calldata recipients,
        uint256[] calldata amounts
    ) external {
        uint256 n = recipients.length;
        require(token != address(0), "ZERO_TOKEN");
        require(n > 0 && n <= 100 && n == amounts.length, "BAD_LEN");

        uint256 total = 0;
        for (uint256 i = 0; i < n; ) {
            address to = recipients[i];
            uint256 amt = amounts[i];
            require(to != address(0) && amt > 0, "BAD_ITEM");

            (bool ok, bytes memory ret) = token.call(
                abi.encodeWithSelector(TRANSFER_FROM_SEL, msg.sender, to, amt)
            );
            require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "XFER_FAIL");

            total += amt;
            unchecked {
                ++i;
            }
        }

        emit BatchTransferred(token, msg.sender, n, total);
    }
}
