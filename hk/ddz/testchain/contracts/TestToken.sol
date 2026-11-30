// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Disposable, issuer-minted ERC-20 for the private development chain.
contract TestToken {
    string public name;
    string public symbol;
    uint8 public immutable decimals;
    address public immutable issuer;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    modifier localOnly() {
        require(block.chainid == 31337, "LOCAL_ONLY");
        _;
    }

    constructor(string memory symbol_, uint8 decimals_) localOnly {
        symbol = symbol_;
        name = string.concat("Test ", symbol_);
        decimals = decimals_;
        issuer = msg.sender;
    }

    function mint(address to, uint256 value) external localOnly {
        require(msg.sender == issuer && to != address(0), "MINT");
        balanceOf[to] += value;
        totalSupply += value;
        emit Transfer(address(0), to, value);
    }

    function approve(address spender, uint256 value) external localOnly returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external localOnly returns (bool) {
        _transfer(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external localOnly returns (bool) {
        uint256 remaining = allowance[from][msg.sender];
        if (remaining != type(uint256).max) allowance[from][msg.sender] = remaining - value;
        _transfer(from, to, value);
        return true;
    }

    function _transfer(address from, address to, uint256 value) private {
        require(to != address(0), "ZERO_RECIPIENT");
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}
