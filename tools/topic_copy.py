"""Public help text for the bridge, Anubis network and DeBox posting campaign."""

SITE = "https://ailgns.dev"
BRIDGE = SITE + "/#/usdt"
BRIDGE_APP = "https://app.anubisbridge.com/"
BRIDGE_PROGRESS = "https://github.com/yaoyederener/ailgns-data/blob/eba3c3d106cc39bcd7093f2a906859aaee3b4974/usdt.js#L330-L339"
NODES = SITE + "/#/rpc"
AIRDROP = SITE + "/#/airdrop"
LEDGER = SITE + "/#/scan"
CODE = "https://github.com/yaoyederener/ailgns-data/blob/b445dbd3165b4ef084f69a256b3d866279f18d00/"
NETWORK_DOC = "https://docs.anubispace.org/anubis-chain/developers/wallet-configuration/"

COPY = {
    "zh": {
        "bridge": {
            "title": "怎样把 Polygon 上的 USDT 换成 Anubis 上的 DAI？",
            "answer": "「本站通道」当前标示的 0 手续费指桥费为 0，本站兑换服务费也为 0。链上操作仍需 Gas，USDT 与 DAI 的汇率和滑点会影响到手数量。第三方快速通道另行收费，费用和预计到手数量以确认页报价为准。这条路线先在 Polygon 把 USDT 换成 DAI，再把 DAI 跨到同一钱包的 Anubis 地址。若已持有 Polygon DAI，可直接从 DAI 开始。",
            "steps": [
                ("核对出发链和方向", "在付款栏选 Polygon USDT，到账栏选 Anubis DAI。本站通道也支持从 BSC 进入 Anubis，反向从 Anubis 提出只能选 Polygon。"),
                ("看兑换报价和 Gas", "页面要求过桥的数量至少为 10 DAI。用 USDT 兑换时要看预计换出的 DAI 和「最少到手」。另留 Gas，Polygon 用 POL，BSC 用 BNB，Anubis 用原生 DAI。"),
                ("逐笔核对钱包请求", "兑换和跨链分步执行。若钱包要求授权，请核对网络、获授权合约和额度。保存跨链交易哈希，到桥的 History 核对进度，再到目标链查看余额。源链交易成功时，目标链可能仍在确认。"),
                ("从 Anubis 换回 Polygon USDT", "选择用 Anubis DAI 支付、到账为 Polygon USDT。第一步到 Polygon 的是 DAI。等 DAI 到账，再回页面确认兑换 USDT。页面显示的是预计到账时间。"),
            ],
            "faq": [
                ("从 Polygon 跨到 Anubis 后，怎样确认这笔 DAI 已到账？",
                 "在 Anubis Bridge 的 History 中查看自己钱包的订单，用 Polygon 跨链交易回执核对方向、金额和时间。若该行的 Tx 栏已有目标链哈希，用它查看 Anubis 上的转入记录，核对收款地址和 DAI 数量。本站进度条在目标钱包余额增加时也会显示到账，另一笔入账就可能触发这个提示。"),
            ],
            "sources": [("USDT 跨链桥", BRIDGE), ("Anubis Bridge 与交易历史", BRIDGE_APP), ("本站通道的路由代码", CODE + "usdt.js"), ("进度条如何判断到账", BRIDGE_PROGRESS)],
        },
        "anubis-network": {
            "title": "Anubis 链 ID 是多少？钱包连不上时怎样检查 RPC？",
            "answer": "Anubis 链 ID 是 6714（十六进制 0x1a3a），原生币符号 DAI。Anubis 官方 RPC 是 https://rpc.anubispace.org，AiLGNS 自建的备用 RPC 是 https://rpc.ailgns.dev。钱包连不上时，先在 ailgns.dev 的「备用节点」页从自己的设备检测节点，再决定要不要换 RPC。",
            "steps": [
                ("先看检测结果", "打开「备用节点」页（https://ailgns.dev/#/rpc）。页面从你这台设备向 3 个 Anubis 官方节点和 AiLGNS 备用节点各问一次最新区块，并显示响应秒数。8 秒没回应记为「连不上」，比本次检测的最高区块落后超过 30 块会标「落后」。页面每 30 秒自动重测，也可以点「重新检测」。4 个都连不上，多半是自己的网络问题，换 Wi-Fi 或移动网络再试。"),
                ("核对钱包里的网络参数", "钱包里的 Anubis 网络应该是：链 ID 6714、货币符号 DAI，RPC 是 3 个官方节点（rpc、rpc2、rpc3.anubispace.org）或备用节点 rpc.ailgns.dev 之一。Anubis 配网文档的主网一栏写的是链 ID 56，但 2026-12-11 实测，3 个官方节点和 AiLGNS 备用节点的 eth_chainId 都返回 0x1a3a（即 6714）。钱包显示的链 ID 不是 6714 时，先查清当前选的是哪条网络，再做别的操作。"),
                ("需要时再换备用节点", "官方节点是通的就不用换。要换时，在钱包内打开节点页，点「一键添加到钱包」，页面会实测钱包是否真的连上了 https://rpc.ailgns.dev；没切过去时会自动复制地址，并给出对应钱包的 3 步手动填法。也可以自己到钱包的网络设置里找到 Anubis，把 RPC 地址改成备用节点并选中。换节点不需要私钥、助记词，也不需要转账。"),
            ],
            "faq": [
                ("Anubis 有哪几个 RPC 地址？",
                 "AiLGNS「备用节点」页检测的有 4 个：Anubis 官方节点 https://rpc.anubispace.org、https://rpc2.anubispace.org、https://rpc3.anubispace.org，以及 AiLGNS 自建的备用节点 https://rpc.ailgns.dev。2026-12-11 实测，4 个节点返回的链 ID 都是 0x1a3a（6714）。备用节点由 AiLGNS 社区自己运行，不是 Anubis 官方节点，偶尔也会维护。"),
                ("检测页上的「落后」和「连不上」是什么意思？",
                 "「连不上」是这个节点 8 秒内没有回应最新区块的查询。「落后 N 块」是它的区块高度比本次检测里最高的节点低了 30 块以上，它返回的余额和交易状态可能不是最新的。两种结果都只代表从你这台设备、这一刻测到的情况，换个网络再测可能不同。"),
                ("有人私聊让我改 RPC 或添加别的节点地址，能照做吗？",
                 "不要照做。AiLGNS 的备用节点只有 https://rpc.ailgns.dev 这一个地址，以「备用节点」页显示的为准。页面上的防骗提示写明：客服和技术人员不会私聊让你改节点、「同步」或「升级」钱包，更不会要助记词或私钥。"),
            ],
            "sources": [("备用节点与实时检测", NODES), ("节点列表与钱包配置代码", CODE + "rpcpage.js"), ("Anubis 配网文档（链 ID 有冲突）", NETWORK_DOC)],
        },
        "post-airdrop": {
            "title": "怎样核对 DeBox 发帖空投资格和申请状态？",
            "answer": "先打开 AiLGNS OTC 的发帖空投页，核对当天的活动状态、DeBox 账号年龄、主名字要求、奖励与名额。发帖后还需提交证明并通过审核，到账以 Anubis 交易记录为准。",
            "steps": [
                ("先查资格", "连接用于收币的 Anubis 钱包，查看页面的资格检查。如果活动要求主名字，钱包须持有 .ailgns 或 .lgns 域名并设为主名字。按页面的一人一次规则参与。"),
                ("准备自己的动态和截图", "在自己的 DeBox 动态发一条符合活动说明的内容，附上 https://ailgns.dev/ 。准备一至两张截图，显示已发布的动态、主页上的 EVM 标识和加入时间。避免把无关聊天或通知截进去。"),
                ("核对后提交", "填写 DeBox 昵称或 ID、账号天数，再上传截图。帖子链接可选。提交时核对钱包里的签名文字，包括收币地址、DeBox 账号和日期。活动申请只需要消息签名，遇到代币授权或转账请求请取消。"),
                ("查审核和到账", "用同一钱包查看进度。退回时先看原因，修正材料后再提交。若已发放，用交易详情链接核对收币地址和转账记录。活动公示可能同时显示 DeBox 昵称、域名和交易信息。"),
            ],
            "sources": [("发帖活动与我的申请", AIRDROP), ("Anubis 交易账本", LEDGER), ("活动提交与状态显示代码", CODE + "airdrop.js")],
        },
    },
    "en": {
        "bridge": {
            "title": "How do I move Polygon USDT to Anubis and receive DAI?",
            "answer": "The standard route currently shows a zero bridge fee and a zero site swap service fee. Transactions still cost gas, and the USDT–DAI exchange rate and slippage affect the amount received. The third-party fast route charges separately. Check the fees and expected amount in the quote on the confirmation screen. On the standard route, USDT is swapped for DAI on Polygon and the DAI is bridged to the same wallet address on Anubis. If you already hold DAI on Polygon, select it as the starting asset.",
            "steps": [
                ("Choose the source and destination", "Select Polygon USDT as the asset you pay and Anubis DAI as the asset you receive. The standard route also supports deposits from BSC. Withdrawals from Anubis go to Polygon only."),
                ("Check the quote and gas", "The page requires at least 10 DAI for the bridge step. When starting with USDT, check the DAI quote and minimum received. Keep POL for gas on Polygon, BNB on BSC and native DAI on Anubis."),
                ("Review each wallet request", "The swap and bridge are separate transactions. Check the network, spender and amount for each token approval. Save the bridge transaction hash, check History in Anubis Bridge and verify the balance on the destination chain. Destination confirmation can take longer than the source transaction."),
                ("Convert back to USDT on Polygon", "For the reverse route, choose Anubis DAI as the input and Polygon USDT as the output. DAI arrives on Polygon first. Return to the page after it arrives and confirm the swap to USDT. Arrival times are estimates."),
            ],
            "faq": [
                ("How can I confirm my DAI arrived on Anubis after bridging from Polygon?",
                 "Open History in Anubis Bridge for your own wallet. Match the route, amount and time to your Polygon bridge receipt. If the Tx column shows a destination hash, use it to check the recipient and DAI amount on Anubis. This site’s progress bar can also mark a transfer as received when your destination balance rises, even from another deposit."),
            ],
            "sources": [("USDT bridge", BRIDGE), ("Anubis Bridge and History", BRIDGE_APP), ("Standard route implementation", CODE + "usdt.js"), ("How the progress bar detects arrival", BRIDGE_PROGRESS)],
        },
        "anubis-network": {
            "title": "What is the Anubis chain ID, and how can I check my wallet’s RPC?",
            "answer": "The Anubis chain ID is 6714 (0x1a3a in hex) and the native currency symbol is DAI. The official Anubis RPC is https://rpc.anubispace.org, and AiLGNS runs a backup RPC at https://rpc.ailgns.dev. If your wallet cannot connect, test the nodes from your own device on the ailgns.dev backup node page before changing your wallet’s RPC.",
            "steps": [
                ("Read the test results", "Open the backup node page (https://ailgns.dev/#/rpc). From your own device it asks the 3 official Anubis nodes and the AiLGNS backup node for the latest block and shows each response time. A node that does not reply within 8 seconds is marked unreachable, and one more than 30 blocks behind the highest block in that test is marked as behind. The page re-tests every 30 seconds, or you can tap the re-check button. If all 4 fail, the cause is most likely your own connection, so try another Wi-Fi or mobile network."),
                ("Check the network details in your wallet", "The Anubis network in your wallet should show chain ID 6714, currency symbol DAI, and an RPC that is one of the 3 official nodes (rpc, rpc2 or rpc3.anubispace.org) or the backup node rpc.ailgns.dev. The Anubis wallet configuration guide lists chain ID 56 in its mainnet row, but when checked on 2026-12-11 the 3 official nodes and the AiLGNS backup node all returned 0x1a3a (6714) for eth_chainId. If your wallet shows a different chain ID, work out which network is selected before doing anything else."),
                ("Switch to the backup node only if needed", "If the official nodes respond, there is no need to switch. To switch, open the node page inside your wallet and tap the add-to-wallet button; the page then tests whether the wallet is really using https://rpc.ailgns.dev. If it has not switched, the page copies the address and shows 3 manual steps for your wallet. You can also open your wallet’s network settings, find Anubis, change the RPC URL to the backup node and select it. Changing an RPC needs no private key, recovery phrase or transfer."),
            ],
            "faq": [
                ("What are the Anubis RPC URLs?",
                 "The AiLGNS backup node page tests 4: the official Anubis nodes https://rpc.anubispace.org, https://rpc2.anubispace.org and https://rpc3.anubispace.org, plus the AiLGNS-run backup node https://rpc.ailgns.dev. When checked on 2026-12-11, all 4 returned chain ID 0x1a3a (6714). The backup node is run by the AiLGNS community, not by Anubis, and is occasionally down for maintenance."),
                ("What does it mean when the test page marks a node as behind or unreachable?",
                 "Unreachable means the node did not answer a latest-block request within 8 seconds. Behind means its block height is more than 30 blocks below the highest node in that test, so the balances and transaction status it returns may be out of date. Both describe only what your device measured at that moment; another network may give a different result."),
                ("Someone messaged me privately to change my RPC or add another node. Should I?",
                 "No. The AiLGNS backup node has one address only, https://rpc.ailgns.dev, as shown on the backup node page. The anti-scam notice on that page says support and technical staff never message you privately to change nodes or to “sync” or “upgrade” your wallet, and never ask for a recovery phrase or private key."),
            ],
            "sources": [("Backup nodes and live checks", NODES), ("Node list and wallet configuration code", CODE + "rpcpage.js"), ("Anubis wallet guide (conflicting chain ID)", NETWORK_DOC)],
        },
        "post-airdrop": {
            "title": "How do I check eligibility and status for the DeBox post airdrop?",
            "answer": "Check the AiLGNS OTC campaign page for its current status, minimum DeBox account age, primary-name requirement, reward and remaining quota. After publishing a post, submit evidence for review. The Anubis transfer record confirms payment.",
            "steps": [
                ("Check your wallet’s eligibility", "Connect the Anubis wallet that would receive the reward. If a primary name is required, the wallet must own a .ailgns or .lgns name and have it set as primary. Follow the campaign’s one-claim-per-person rule."),
                ("Prepare the post and evidence", "Publish one qualifying post on your own DeBox feed with https://ailgns.dev/ in the post. Prepare one or two screenshots showing the published post, your profile’s EVM identifier and the date you joined. Keep unrelated chats and notifications out of the screenshots."),
                ("Read the message before signing", "Enter your DeBox nickname or ID and account age in days, then upload the screenshots. The post link is optional. Check the receiving address, DeBox account and date in the wallet message. The claim requires a message signature. Decline any token approval or transfer request."),
                ("Check review and payment", "Reopen the page with the same wallet for the status. If the application is returned, read the reason before correcting it. Once marked paid, open the transaction details and verify the transfer and recipient. The public payout list may link your nickname, domain and transaction."),
            ],
            "sources": [("Campaign and claim status", AIRDROP), ("Anubis transaction ledger", LEDGER), ("Claim and status implementation", CODE + "airdrop.js")],
        },
    },
    "ko": {
        "bridge": {
            "title": "Polygon의 USDT를 Anubis에서 DAI로 받으려면 어떻게 하나요?",
            "answer": "기본 경로에서 현재 표시하는 수수료 0은 브리지 수수료와 사이트의 교환 서비스 수수료에 적용됩니다. 네트워크 가스비는 별도이며 USDT와 DAI의 환율 및 슬리피지에 따라 수령량이 달라집니다. 제3자 고속 경로에는 별도 수수료가 있습니다. 확인 화면의 견적에서 수수료와 예상 수령량을 확인하세요. 먼저 Polygon에서 USDT를 DAI로 교환한 다음, 그 DAI를 Anubis의 동일한 지갑 주소로 보냅니다. Polygon에 이미 DAI가 있다면 첫 자산으로 DAI를 선택할 수 있습니다.",
            "steps": [
                ("출발 자산과 도착 자산 선택", "보낼 자산은 Polygon USDT, 받을 자산은 Anubis DAI로 설정하세요. 기본 경로에서는 BSC에서도 Anubis로 보낼 수 있습니다. 반대로 Anubis에서 출금할 때는 Polygon만 선택할 수 있습니다."),
                ("견적과 가스비 확인", "이 페이지에서 브리지로 보낼 수 있는 최소 수량은 10 DAI입니다. USDT로 시작한다면 교환 견적과 최소 수령량을 확인하세요. 네트워크 수수료로 Polygon에서는 POL, BSC에서는 BNB, Anubis에서는 네이티브 DAI가 필요합니다."),
                ("단계별로 지갑 요청 확인", "교환과 브리지 전송은 별도 거래입니다. 토큰 사용 승인을 요청하면 네트워크, 권한을 받을 컨트랙트, 허용 수량을 확인하세요. 브리지 거래 해시를 보관하고 Anubis Bridge의 History와 도착 체인의 잔액을 확인하세요. 출발 체인에서 거래가 성공한 뒤에도 도착 확인에는 시간이 걸릴 수 있습니다."),
                ("Polygon에서 다시 USDT로 받기", "반대 방향은 보낼 자산을 Anubis DAI, 받을 자산을 Polygon USDT로 선택합니다. Polygon에 먼저 DAI가 도착합니다. 도착한 뒤 페이지로 돌아와 USDT 교환을 확인하세요. 화면에 표시된 도착 시간은 예상치입니다."),
            ],
            "faq": [
                ("Polygon에서 보낸 DAI가 Anubis에 입금됐는지 어떻게 확인하나요?",
                 "Anubis Bridge의 History에서 내 지갑의 주문을 열고 전송 방향, 수량, 시각을 Polygon 브리지 거래 영수증과 대조하세요. 해당 행의 Tx 열에 도착 체인의 거래 해시가 있으면 그 해시로 Anubis에서 수령 주소와 DAI 수량을 확인하세요. 이 사이트의 진행 표시줄은 도착 지갑의 잔액이 늘어도 입금 완료로 표시하므로 다른 입금으로도 표시가 바뀔 수 있습니다."),
            ],
            "sources": [("USDT 브리지", BRIDGE), ("Anubis Bridge 거래 내역", BRIDGE_APP), ("기본 경로 소스 코드", CODE + "usdt.js"), ("진행 표시줄의 입금 판단 기준", BRIDGE_PROGRESS)],
        },
        "anubis-network": {
            "title": "Anubis의 체인 ID는 무엇이며 지갑의 RPC는 어떻게 확인하나요?",
            "answer": "Anubis 체인 ID는 6714(16진수 0x1a3a)이고 기본 통화 기호는 DAI입니다. Anubis 공식 RPC는 https://rpc.anubispace.org 이고, AiLGNS가 직접 운영하는 예비 RPC는 https://rpc.ailgns.dev 입니다. 지갑이 연결되지 않으면 ailgns.dev의 예비 노드 페이지에서 내 기기로 노드를 먼저 검사한 뒤 RPC를 바꿀지 결정하세요.",
            "steps": [
                ("검사 결과부터 확인", "예비 노드 페이지(https://ailgns.dev/#/rpc)를 엽니다. 페이지는 내 기기에서 Anubis 공식 노드 3개와 AiLGNS 예비 노드에 최신 블록을 한 번씩 요청하고 응답 시간을 보여 줍니다. 8초 안에 응답이 없으면 연결되지 않는 노드로, 이번 검사에서 가장 높은 블록보다 30블록 넘게 뒤처지면 뒤처진 노드로 표시됩니다. 30초마다 자동으로 다시 검사하며 다시 검사 버튼을 눌러도 됩니다. 4개 모두 연결되지 않으면 내 네트워크 문제일 가능성이 크니 Wi-Fi와 모바일 데이터를 바꿔 보세요."),
                ("지갑의 네트워크 정보 대조", "지갑의 Anubis 네트워크는 체인 ID 6714, 통화 기호 DAI여야 하고, RPC는 공식 노드 3개(rpc, rpc2, rpc3.anubispace.org)나 예비 노드 rpc.ailgns.dev 중 하나여야 합니다. Anubis 지갑 설정 문서의 메인넷 항목에는 체인 ID가 56으로 적혀 있지만, 2026-12-11에 확인했을 때 공식 노드 3개와 AiLGNS 예비 노드의 eth_chainId 값은 모두 0x1a3a(6714)였습니다. 지갑에 다른 체인 ID가 보이면 어떤 네트워크가 선택되어 있는지부터 확인하세요."),
                ("필요할 때만 예비 노드로 변경", "공식 노드가 응답하면 바꿀 필요가 없습니다. 바꾸려면 지갑 안에서 노드 페이지를 열고 지갑에 추가 버튼을 누르세요. 페이지가 지갑이 실제로 https://rpc.ailgns.dev 에 연결됐는지 검사하고, 바뀌지 않았으면 주소를 복사해 주고 해당 지갑의 수동 설정 3단계를 보여 줍니다. 지갑의 네트워크 설정에서 Anubis를 찾아 RPC 주소를 직접 바꾸고 선택해도 됩니다. RPC를 바꿀 때 개인 키, 복구 문구, 송금은 필요하지 않습니다."),
            ],
            "faq": [
                ("Anubis RPC 주소는 무엇인가요?",
                 "AiLGNS 예비 노드 페이지가 검사하는 주소는 4개입니다. Anubis 공식 노드 https://rpc.anubispace.org , https://rpc2.anubispace.org , https://rpc3.anubispace.org 와 AiLGNS가 직접 운영하는 예비 노드 https://rpc.ailgns.dev 입니다. 2026-12-11 확인 기준으로 4개 모두 체인 ID 0x1a3a(6714)를 반환했습니다. 예비 노드는 Anubis 공식 노드가 아니라 AiLGNS 커뮤니티가 운영하며, 가끔 점검으로 중단될 수 있습니다."),
                ("검사 페이지에서 노드가 뒤처졌다거나 연결되지 않는다고 나오면 무슨 뜻인가요?",
                 "연결되지 않는다는 것은 노드가 최신 블록 요청에 8초 안에 응답하지 않았다는 뜻입니다. 뒤처졌다는 것은 블록 높이가 이번 검사에서 가장 높은 노드보다 30블록 넘게 낮다는 뜻으로, 이 노드가 돌려주는 잔액이나 거래 상태가 최신이 아닐 수 있습니다. 둘 다 그 순간 내 기기에서 측정한 결과일 뿐이며 다른 네트워크에서는 달라질 수 있습니다."),
                ("누군가 개인 메시지로 RPC를 바꾸거나 다른 노드를 추가하라고 합니다. 따라도 되나요?",
                 "따르지 마세요. AiLGNS 예비 노드 주소는 예비 노드 페이지에 표시된 https://rpc.ailgns.dev 하나뿐입니다. 해당 페이지의 사기 주의 안내에는 고객 지원이나 기술 담당자가 개인 메시지로 노드 변경이나 지갑 ‘동기화’, ‘업그레이드’를 요구하지 않으며 복구 문구나 개인 키도 묻지 않는다고 적혀 있습니다."),
            ],
            "sources": [("예비 노드 연결 검사", NODES), ("노드 목록과 지갑 설정 코드", CODE + "rpcpage.js"), ("Anubis 지갑 설정 문서(체인 ID 표기 차이)", NETWORK_DOC)],
        },
        "post-airdrop": {
            "title": "DeBox 게시물 에어드롭의 참여 자격과 신청 상태는 어떻게 확인하나요?",
            "answer": "AiLGNS OTC 이벤트 페이지에서 진행 여부, DeBox 가입 기간, 기본 이름 조건, 보상과 남은 인원을 확인하세요. 게시물을 올린 뒤 증빙 자료를 제출하면 심사를 받습니다. 지급 여부는 Anubis 전송 기록에서 확인할 수 있습니다.",
            "steps": [
                ("수령 지갑의 참여 조건 확인", "보상을 받을 Anubis 지갑을 연결하세요. 기본 이름이 필요한 경우 해당 지갑이 .ailgns 또는 .lgns 도메인을 소유하고 그 이름을 기본 이름으로 설정해야 합니다. 이벤트는 1인 1회 신청 기준입니다."),
                ("게시물과 증빙 준비", "본인의 DeBox 피드에 이벤트 조건에 맞는 게시물 한 건을 올리고 https://ailgns.dev/ 를 포함하세요. 게시된 글, 프로필의 EVM 식별 정보와 가입 시점이 보이도록 화면을 한두 장 캡처하세요. 무관한 대화와 알림은 화면에 포함하지 마세요."),
                ("서명할 메시지 확인", "DeBox 닉네임 또는 ID, 가입 후 경과 일수를 입력하고 캡처 이미지를 올리세요. 게시물 링크는 선택 사항입니다. 지갑 메시지에서 수령 주소, DeBox 계정과 날짜를 대조하세요. 신청에는 메시지 서명이 필요합니다. 토큰 사용 승인이나 송금 요청이 뜨면 취소하세요."),
                ("심사와 지급 기록 조회", "같은 지갑을 연결해 진행 상태를 확인하세요. 반려된 경우 사유를 확인한 뒤 자료를 수정하세요. 지급 완료로 표시되면 거래 상세에서 수령 주소와 전송 내역을 확인하세요. 공개 지급 내역에는 닉네임, 도메인과 거래 정보가 함께 표시될 수 있습니다."),
            ],
            "sources": [("이벤트와 신청 상태", AIRDROP), ("Anubis 거래 장부", LEDGER), ("신청 및 상태 표시 코드", CODE + "airdrop.js")],
        },
    },
    "hi": {
        "bridge": {
            "title": "Polygon पर रखे USDT को Anubis पर DAI के रूप में कैसे प्राप्त करें?",
            "answer": "सामान्य मार्ग पर अभी ब्रिज शुल्क और साइट का टोकन बदलने का सेवा शुल्क 0 दिखाया जाता है। लेनदेन पर नेटवर्क की गैस लगती है। USDT और DAI की विनिमय दर तथा लेनदेन पूरा होने तक दर में बदलाव से मिलने वाली राशि बदल सकती है। तीसरे पक्ष का तेज़ मार्ग अलग शुल्क लेता है। पुष्टि स्क्रीन पर दिए गए शुल्क और अनुमानित प्राप्त राशि को देखें। पहले Polygon पर USDT को DAI में बदला जाता है। फिर ब्रिज उस DAI को Anubis पर उसी वॉलेट पते पर भेजता है। अगर आपके पास Polygon पर पहले से DAI है, तो शुरुआत में DAI चुन सकते हैं।",
            "steps": [
                ("भेजने और पाने वाला नेटवर्क चुनें", "भुगतान के लिए Polygon USDT और प्राप्त करने के लिए Anubis DAI चुनें। सामान्य मार्ग से BSC से भी Anubis पर DAI भेज सकते हैं। Anubis से वापस भेजने के लिए केवल Polygon उपलब्ध है।"),
                ("विनिमय दर और गैस की जाँच करें", "इस पेज पर ब्रिज के लिए कम से कम 10 DAI चाहिए। USDT से शुरू करते समय देखें कि बदले में कितना DAI मिलने का अनुमान है और न्यूनतम प्राप्त राशि कितनी है। गैस के लिए Polygon पर POL, BSC पर BNB और Anubis पर मूल मुद्रा DAI रखें।"),
                ("वॉलेट के हर अनुरोध को पढ़ें", "टोकन बदलना और ब्रिज से भेजना दो अलग लेनदेन हैं। टोकन खर्च करने की अनुमति मांगी जाए तो नेटवर्क, अनुमति पाने वाला कॉन्ट्रैक्ट और राशि जाँचें। ब्रिज लेनदेन का हैश सहेजें। Anubis Bridge के History भाग में प्रगति देखें और गंतव्य नेटवर्क पर बैलेंस जाँचें। स्रोत नेटवर्क पर पुष्टि के बाद भी गंतव्य पर समय लग सकता है।"),
                ("Polygon पर वापस USDT पाना", "वापसी के लिए भुगतान में Anubis DAI और प्राप्ति में Polygon USDT चुनें। पहले Polygon पर DAI आता है। उसके बाद पेज पर लौटकर DAI को USDT में बदलने की पुष्टि करें। दिखाया गया समय अनुमान है।"),
            ],
            "faq": [
                ("कैसे जाँचें कि Polygon से ब्रिज करके भेजा गया DAI Anubis पर पहुँच गया है?",
                 "Anubis Bridge की History में अपने वॉलेट का ऑर्डर देखें। नेटवर्क की दिशा, राशि और समय को Polygon के ब्रिज लेनदेन की रसीद से मिलाएँ। अगर उस पंक्ति के Tx कॉलम में गंतव्य नेटवर्क का हैश दिखे, तो उससे Anubis पर प्राप्तकर्ता का पता और DAI की राशि जाँचें। इस साइट का प्रगति संकेतक गंतव्य वॉलेट का बैलेंस बढ़ने पर भी भुगतान पूरा दिखा सकता है, भले ही वह राशि किसी और लेनदेन से आई हो।"),
            ],
            "sources": [("USDT ब्रिज", BRIDGE), ("Anubis Bridge और लेनदेन का इतिहास", BRIDGE_APP), ("सामान्य मार्ग का सोर्स कोड", CODE + "usdt.js"), ("प्रगति संकेतक भुगतान की स्थिति कैसे तय करता है", BRIDGE_PROGRESS)],
        },
        "anubis-network": {
            "title": "Anubis की चेन आईडी क्या है और वॉलेट का RPC कैसे जाँचें?",
            "answer": "Anubis की चेन आईडी 6714 (हेक्साडेसिमल में 0x1a3a) है और मूल मुद्रा का चिह्न DAI है। Anubis का आधिकारिक RPC https://rpc.anubispace.org है और AiLGNS का अपना बैकअप RPC https://rpc.ailgns.dev है। वॉलेट न जुड़े तो RPC बदलने से पहले ailgns.dev के बैकअप नोड पेज पर अपने डिवाइस से नोड जाँचें।",
            "steps": [
                ("पहले जाँच का नतीजा देखें", "बैकअप नोड पेज (https://ailgns.dev/#/rpc) खोलें। पेज आपके डिवाइस से Anubis के 3 आधिकारिक नोड और AiLGNS के बैकअप नोड से नवीनतम ब्लॉक पूछता है और हर एक का जवाब देने का समय दिखाता है। 8 सेकंड में जवाब न आए तो नोड को न जुड़ने वाला माना जाता है, और जो नोड उस जाँच के सबसे ऊँचे ब्लॉक से 30 से ज़्यादा ब्लॉक पीछे हो उसे पीछे चल रहा दिखाया जाता है। पेज हर 30 सेकंड में अपने आप दोबारा जाँचता है; आप दोबारा जाँच का बटन भी दबा सकते हैं। चारों न जुड़ें तो ज़्यादातर दिक़्क़त आपके अपने नेटवर्क की होती है, इसलिए वाई-फ़ाई या मोबाइल डेटा बदलकर देखें।"),
                ("वॉलेट में नेटवर्क के विवरण मिलाएँ", "वॉलेट में Anubis नेटवर्क की चेन आईडी 6714, मुद्रा का चिह्न DAI होना चाहिए, और RPC 3 आधिकारिक नोड (rpc, rpc2, rpc3.anubispace.org) या बैकअप नोड rpc.ailgns.dev में से एक होना चाहिए। Anubis के वॉलेट सेटअप दस्तावेज़ में मेननेट की चेन आईडी 56 लिखी है, लेकिन 2026-12-11 की जाँच में 3 आधिकारिक नोड और AiLGNS के बैकअप नोड, सभी ने eth_chainId का मान 0x1a3a (6714) लौटाया। वॉलेट में कोई और चेन आईडी दिखे तो पहले देखें कि कौन-सा नेटवर्क चुना हुआ है।"),
                ("ज़रूरत हो तभी बैकअप नोड चुनें", "आधिकारिक नोड जवाब दे रहे हों तो बदलने की ज़रूरत नहीं है। बदलना हो तो वॉलेट के ब्राउज़र में नोड पेज खोलकर वॉलेट में जोड़ने का बटन दबाएँ; पेज जाँचता है कि वॉलेट सच में https://rpc.ailgns.dev से जुड़ा या नहीं। न जुड़ा हो तो पेज पता कॉपी कर देता है और आपके वॉलेट के लिए हाथ से भरने के 3 चरण दिखाता है। आप वॉलेट की नेटवर्क सेटिंग में Anubis चुनकर RPC पता ख़ुद भी बदल सकते हैं। RPC बदलने के लिए निजी कुंजी, रिकवरी फ़्रेज़ या पैसे भेजने की ज़रूरत नहीं है।"),
            ],
            "faq": [
                ("Anubis के RPC पते कौन-से हैं?",
                 "AiLGNS का बैकअप नोड पेज 4 पते जाँचता है: Anubis के आधिकारिक नोड https://rpc.anubispace.org , https://rpc2.anubispace.org और https://rpc3.anubispace.org , तथा AiLGNS का अपना बैकअप नोड https://rpc.ailgns.dev । 2026-12-11 की जाँच में चारों ने चेन आईडी 0x1a3a (6714) लौटाई। बैकअप नोड Anubis का आधिकारिक नोड नहीं है; इसे AiLGNS समुदाय चलाता है और यह कभी-कभी रखरखाव के लिए बंद हो सकता है।"),
                ("जाँच पेज पर नोड पीछे चल रहा या न जुड़ने वाला दिखे तो इसका क्या मतलब है?",
                 "न जुड़ने का मतलब है कि नोड ने नवीनतम ब्लॉक के अनुरोध का 8 सेकंड में जवाब नहीं दिया। पीछे चलने का मतलब है कि उसकी ब्लॉक संख्या उस जाँच के सबसे आगे वाले नोड से 30 से ज़्यादा ब्लॉक कम है, इसलिए उससे मिला बैलेंस या लेनदेन की स्थिति पुरानी हो सकती है। दोनों नतीजे सिर्फ़ उस पल आपके डिवाइस से हुई जाँच बताते हैं; दूसरे नेटवर्क पर नतीजा अलग हो सकता है।"),
                ("कोई निजी संदेश भेजकर RPC बदलने या दूसरा नोड जोड़ने को कहे तो क्या करूँ?",
                 "ऐसा न करें। AiLGNS के बैकअप नोड का एक ही पता है, https://rpc.ailgns.dev , जो बैकअप नोड पेज पर दिखता है। उस पेज की धोखाधड़ी चेतावनी में लिखा है कि सपोर्ट या तकनीकी टीम निजी संदेश भेजकर नोड बदलने, वॉलेट को ‘सिंक’ या ‘अपग्रेड’ करने को नहीं कहती, और रिकवरी फ़्रेज़ या निजी कुंजी कभी नहीं माँगती।"),
            ],
            "sources": [("बैकअप नोड और कनेक्शन जाँच", NODES), ("नोड सूची और वॉलेट कॉन्फ़िगरेशन का कोड", CODE + "rpcpage.js"), ("Anubis वॉलेट दस्तावेज़ में अलग चेन आईडी", NETWORK_DOC)],
        },
        "post-airdrop": {
            "title": "DeBox पोस्ट वाले एयरड्रॉप की पात्रता और आवेदन की स्थिति कैसे जाँचें?",
            "answer": "AiLGNS OTC के अभियान पेज पर देखें कि आवेदन खुले हैं या नहीं, DeBox खाता कितना पुराना होना चाहिए, प्राथमिक नाम की क्या शर्त है और कितना पुरस्कार तथा कोटा उपलब्ध है। पोस्ट प्रकाशित करने के बाद प्रमाण जमा करना और समीक्षा पूरी होना ज़रूरी है। भुगतान की पुष्टि Anubis के लेनदेन रिकॉर्ड से करें।",
            "steps": [
                ("वॉलेट की पात्रता जाँचें", "जिस Anubis वॉलेट में पुरस्कार लेना है, उसे जोड़ें। अगर प्राथमिक नाम अनिवार्य है, तो उसी वॉलेट के पास .ailgns या .lgns डोमेन होना चाहिए और वह उसके प्राथमिक नाम के रूप में सेट होना चाहिए। अभियान के अनुसार एक व्यक्ति एक बार दावा कर सकता है।"),
                ("अपनी पोस्ट का प्रमाण तैयार करें", "अपने DeBox फ़ीड पर अभियान की शर्तों के अनुरूप एक पोस्ट प्रकाशित करें और उसमें https://ailgns.dev/ जोड़ें। एक या दो स्क्रीनशॉट में प्रकाशित पोस्ट, प्रोफ़ाइल की EVM पहचान और खाता बनाने की तारीख दिखाएँ। निजी चैट और असंबंधित सूचनाएँ स्क्रीनशॉट से बाहर रखें।"),
                ("संदेश पढ़कर हस्ताक्षर करें", "अपना DeBox उपनाम या आईडी और खाता बने कितने दिन हुए हैं, यह भरें। स्क्रीनशॉट अपलोड करें। पोस्ट का लिंक देना वैकल्पिक है। वॉलेट में संदेश पर हस्ताक्षर करने से पहले उसमें प्राप्तकर्ता का पता, DeBox खाता और तारीख जाँचें। टोकन खर्च करने की अनुमति या धन भेजने का अनुरोध आए तो उसे रद्द करें।"),
                ("समीक्षा और भुगतान की स्थिति देखें", "उसी वॉलेट से पेज खोलकर प्रगति देखें। आवेदन लौटाया जाए तो कारण पढ़कर प्रमाण सुधारें। भुगतान हो चुका दिखे तो लेनदेन के विवरण में राशि और प्राप्तकर्ता का पता जाँचें। सार्वजनिक भुगतान सूची में आपका उपनाम, डोमेन और लेनदेन एक साथ दिख सकते हैं।"),
            ],
            "sources": [("अभियान और आवेदन की स्थिति", AIRDROP), ("Anubis लेनदेन रिकॉर्ड", LEDGER), ("आवेदन और स्थिति दिखाने का सोर्स कोड", CODE + "airdrop.js")],
        },
    },
}
