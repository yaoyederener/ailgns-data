"""Plain-text copy for the paired Anubis guides."""

ERC20 = "https://eips.ethereum.org/EIPS/eip-20"
CONFIG = "https://docs.anubispace.org/anubis-chain/developers/wallet-configuration/"
TOKEN_API = "https://browser.anubispace.org/api/v2/tokens/"
CODE = "https://github.com/yaoyederener/ailgns-data/blob/fa7e65082b0698dd5957db4ed5f5a07d76ca305b/"

COPY = {
    "zh": {
        "balance": {
            "title": "怎样用公开地址查 Anubis 钱包余额？",
            "answer": "把钱包的公开 0x 地址粘贴到「钱包快查」，点「查询」，可看 Anubis 上的 DAI 和 AiLGNS。要看 LGNS 或 gLGNS，在「AiLGNS 账本」搜索同一地址。两个工具都支持只读查询，无需连接钱包、签名或支付 Gas。",
            "steps": [
                ("复制钱包的公开地址", "从钱包的收款页面复制完整地址。它以 0x 开头，后接 40 个十六进制字符。确认资产在 Anubis 上，同一地址在 Polygon 上的余额单独计算。"),
                ("查 DAI 和 AiLGNS", "打开「钱包快查」，粘贴地址并点「查询」。在「钱包余额」卡片里，上面是 DAI 代币余额，下面是 AiLGNS，显示值可能经过取整。如果之前连过钱包，页面可能自动查询旧地址，请核对当前查询的账户。"),
                ("在账本查 LGNS 或 gLGNS", "在「AiLGNS 账本」顶部搜索同一地址，看对应币种旁的数量。≈ 后面的 DAI 是估值。账本优先通过 eth_getBalance 查询该地址的原生 DAI。快查显示的是 DAI 合约返回的余额。"),
            ],
            "faq": [
                ("快查显示「—」，或账本显示 0，该怎样判断？", "快查的「—」表示该币种读取失败。账本直接读取原生 DAI 和三个指定合约的 AiLGNS、LGNS、gLGNS。四项中有一项读取失败，这四种币便改用区块浏览器的索引数据。少于 0.000001 枚的余额会被隐藏。若也取不到索引，页面可能显示 0。请核对网络和地址，再复查对应币种。"),
                ("怎样核实 LGNS 的准确数量？", "在 Anubis（链 ID 6714）核对 LGNS 的完整代币合约地址，用该合约的只读方法 balanceOf 查询钱包公开地址，再把整数结果除以 10 的 9 次方。例如，1250000000 表示 1.25 LGNS。这样可以避开同名代币和显示时的舍入。"),
                ("查余额会暴露什么？", "查询服务会收到公开地址，结果页网址也含有地址。分享链接前请检查。不要输入私钥或助记词。如果只想查余额，遇到签名或授权请求就取消。"),
            ],
            "sources": [
                ("钱包快查", "/#/wallet"),
                ("AiLGNS 账本", "/#/scan"),
                ("ERC-20 余额与小数位规范", ERC20),
                ("钱包快查读取的币种与显示逻辑", CODE + "app.js#L391-L420"),
                ("账本的链上读取、索引回退与显示门槛", CODE + "scan.js#L1927-L1949"),
                ("Anubis 上的 LGNS 合约与小数位（JSON）", TOKEN_API + "{LGNS}"),
            ],
        },
        "contracts": {
            "title": "如何核对 LGNS 和 AiLGNS 的合约与网络？",
            "answer": "本站使用的 Anubis 链 ID 是 6714。LGNS 和 AiLGNS 各有独立的代币合约，小数位分别为 9 和 18。核对钱包或 OTC 订单中的资产时，先确认链 ID，再逐位比对完整的代币合约地址。",
            "steps": [
                ("查网络的链 ID", "在钱包的网络详情里查看链 ID。本站使用的 Anubis 节点返回 0x1a3a，换成十进制是 6714。Polygon 上的 LGNS 使用另一份合约。"),
                ("比对完整的代币地址", "打开钱包的代币详情，找到「合约地址」。与本页对应币种的地址比对 0x 后的全部 40 位。若只显示首尾，展开完整地址后再核对。"),
                ("分清 OTC 订单里的地址", "代币合约用于识别资产，OTC 托管合约用于处理订单。交易记录里的「交互合约」可能是托管合约。请查看代币转移明细里的资产地址，不要向本页列出的代币合约转账。"),
            ],
            "faq": [
                ("为什么有的 Anubis 文档写着 56？", "Anubis 钱包配置页列出的主网 ID 是 56，但它列出的 rpc.anubispace.org 节点在核对时通过 eth_chainId 返回 6714，与本站配置一致。若钱包显示其他 ID，请暂停操作并核实网络来源。"),
                ("名称和小数位相同就能确认是同一种币吗？", "其他合约也能使用相同的符号和小数位。本页列的是本站登记的代币地址，符号和小数位已通过 Anubis 节点读取。识别资产需要同时匹配网络和完整地址。"),
                ("合约匹配就能确认 LGNS OTC 订单安全吗？", "匹配只能确认查到的是本站登记的代币，无法证明交易对手的身份、托管条件或订单是否成交。核对资产无需授权代币或签署交易。"),
            ],
            "sources": [
                ("LGNS 链上资料（JSON）", TOKEN_API + "{LGNS}"),
                ("AiLGNS 链上资料（JSON）", TOKEN_API + "{AiLGNS}"),
                ("Anubis 配网文档（链 ID 有冲突）", CONFIG),
            ],
        },
    },
    "en": {
        "balance": {
            "title": "How do I check an Anubis wallet balance by address?",
            "answer": "Paste your public 0x address into Wallet lookup and select Search to see DAI and AiLGNS on Anubis. For LGNS or gLGNS, search the same address in the AiLGNS ledger. Checking a balance requires no wallet connection, signature or gas payment.",
            "steps": [
                ("Copy the public address", "Copy the full address from your wallet’s Receive screen. It starts with 0x followed by 40 hexadecimal characters. Check that the assets are on Anubis. The same address has separate balances on Polygon."),
                ("Find DAI and AiLGNS", "Open Wallet lookup (钱包快查), paste the address and select Search (查询). The Wallet balance card shows the DAI token balance above AiLGNS. Values may be rounded. A previously connected account may load automatically, so check which address you’re viewing."),
                ("Find LGNS or gLGNS in the ledger", "Search the same address in the AiLGNS ledger (账本) and read the quantity beside the token. A DAI figure marked ≈ is an estimated value. For DAI, the ledger first asks the node for the native balance with eth_getBalance. Wallet lookup reads the balance returned by the DAI contract."),
            ],
            "faq": [
                ("Why does Wallet lookup show a dash, or the ledger show zero?", "A dash means Wallet lookup could not read that asset. The ledger reads native DAI and checks the contracts for AiLGNS, LGNS and gLGNS. If any one of those four reads fails, it uses the block explorer’s indexed balances for all four. It hides amounts below 0.000001 tokens and can show zero if the index is also unavailable. Check the network and address, then verify the individual asset."),
                ("How do I verify my exact LGNS balance?", "On Anubis (chain ID 6714), check the full LGNS token contract address. Use its read-only balanceOf method with your public wallet address and divide the integer result by 10 to the power of 9. For example, 1250000000 means 1.25 LGNS. This avoids lookalike token symbols and display rounding."),
                ("What does a lookup reveal?", "The lookup services receive the public address. It also appears in the results URL, so check before sharing the link. Never enter a private key or recovery phrase. Decline any signature or approval request when checking a balance."),
            ],
            "sources": [
                ("Wallet lookup", "/#/wallet"),
                ("AiLGNS ledger", "/#/scan"),
                ("ERC-20 balance and decimals specification", ERC20),
                ("Wallet lookup balance requests and display", CODE + "app.js#L391-L420"),
                ("Ledger on-chain reads, index fallback and display threshold", CODE + "scan.js#L1927-L1949"),
                ("LGNS contract and decimals on Anubis (JSON)", TOKEN_API + "{LGNS}"),
            ],
        },
        "contracts": {
            "title": "How do I verify the network and contracts for LGNS and AiLGNS?",
            "answer": "This site uses Anubis chain ID 6714. LGNS and AiLGNS have separate token contracts with 9 and 18 decimals, respectively. To identify an asset in a wallet or OTC order, check the chain ID first, then compare the full token contract address.",
            "steps": [
                ("Check the chain ID", "Open your wallet’s network details. The Anubis node used by this site reports 0x1a3a, or 6714 in decimal. LGNS on Polygon has a different contract."),
                ("Compare the full token address", "Find the contract address in your wallet’s token details. Compare all 40 characters after 0x with the entry for that token on this page. Expand any shortened address first."),
                ("Identify the contract in an OTC order", "A token contract identifies the asset. An OTC escrow contract handles orders and may appear as the contract a transaction called. Look for the asset address in the token transfer details. Never send funds to the token contracts listed here."),
            ],
            "faq": [
                ("Why does one Anubis guide show chain ID 56?", "The Anubis wallet configuration page lists 56 for mainnet. At the time of verification, its rpc.anubispace.org node returned 6714 via eth_chainId, matching this site’s configuration. If your wallet shows another ID, stop and verify the network source."),
                ("Are the symbol and decimals enough to identify a token?", "Other contracts can use the same symbol and decimals. The addresses here come from this site’s token registry. The symbols and decimals were read from the Anubis node. Check both the network and the full address."),
                ("Does a match mean an LGNS OTC order is safe?", "A match identifies the token listed by this site. It cannot verify the counterparty’s identity, escrow terms or whether the order settled. Checking an asset requires no token approval or transaction signature."),
            ],
            "sources": [
                ("LGNS token data (JSON)", TOKEN_API + "{LGNS}"),
                ("AiLGNS token data (JSON)", TOKEN_API + "{AiLGNS}"),
                ("Anubis wallet guide (conflicting chain ID)", CONFIG),
            ],
        },
    },
}
