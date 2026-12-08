// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title AilgnsDomainBeacon — 链上防失联官方入口公告牌（仅站长钱包可改，零资金、零托管、公开只读）
/// @notice 供 AiLGNS 离线 App 壳页（/app）在所有自有域名均被墙或不可达时，通过公链只读 RPC 拉取最新官方可用域名列表。
contract AilgnsDomainBeacon {
    address public owner;
    string public domains; // 逗号分隔的纯域名列表，第 1 个为主域名，例："ailgns.dev,ailgnsotc.cc,..."
    string public notice;  // 可选紧急通知（平时可为空）
    uint256 public updatedAt;

    event DomainsUpdated(string domains, string notice, uint256 updatedAt);
    event OwnershipTransferred(address indexed prevOwner, address indexed newOwner);

    modifier onlyOwner() {
        require(msg.sender == owner, "NOT_OWNER");
        _;
    }

    constructor(address initialOwner, string memory initialDomains, string memory initialNotice) {
        require(initialOwner != address(0), "ZERO_OWNER");
        require(bytes(initialDomains).length > 0 && bytes(initialDomains).length <= 1024, "BAD_DOMAINS");
        require(bytes(initialNotice).length <= 512, "BAD_NOTICE");
        owner = initialOwner;
        domains = initialDomains;
        notice = initialNotice;
        updatedAt = block.timestamp;
        emit DomainsUpdated(initialDomains, initialNotice, block.timestamp);
    }

    function setDomains(string calldata newDomains, string calldata newNotice) external onlyOwner {
        require(bytes(newDomains).length > 0 && bytes(newDomains).length <= 1024, "BAD_DOMAINS");
        require(bytes(newNotice).length <= 512, "BAD_NOTICE");
        domains = newDomains;
        notice = newNotice;
        updatedAt = block.timestamp;
        emit DomainsUpdated(newDomains, newNotice, block.timestamp);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "ZERO_OWNER");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }
}
