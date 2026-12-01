# AiLGNS 服务站

data.juzhang.org 的源码：资金流向、钱包快查、团队与等级。

- 纯静态页面（index.html / style.css / app.js），Cloudflare Pages 自动部署
- 实时数据：浏览器直接读 Anubis RPC 和 Awake Helix 官方公开接口
- 会员（member.js）：20 美元等值，可付 Anubis LGNS / Anubis AiLGNS / Polygon DAI（按实时价折算），钱包签名验证本人；开通后可用「团队与等级」「结构图」
- 每日买卖历史：由 yaoyederener/monita 的 GitHub Actions 每小时采集到 `data/ailgns_flows.json`

## OTC 担保交易（otc.js + contracts/）

- 合约：`contracts/AilgnsOtcEscrow.sol`（Solidity 0.8.24，优化 200 runs，evm paris），编译产物 `contracts/AilgnsOtcEscrow.json`
- 挂单资金锁在合约；吃单一笔交易内完成交换；挂单人随时撤单；过期后任何人可触发退回给挂单人
- 无管理员、不可升级；成交手续费 1%（吃单方承担），部署时写死；不设单笔上限
- 测试：`contracts/test/test_escrow.py`（py-evm 本地链，36 项）
- 开源核对：`contracts/VERIFY.md`（编译参数、标准输入、链上字节码一致性）
- 已部署：Anubis 链 `0x4e730be6d46be71223ded5a32dc45799f6d4bc15`（部署页 `#/otc/deploy` 保留备用）

## 每日开源小游戏（arcade/ + tools/arcade/）

「☰ 更多 → 销毁乐园 → 🎮 每日开源小游戏」（`/arcade/`）：每个温哥华自然日最多自动上线 1 款授权清楚的开源静态小游戏。游戏托管在独立域名，用受限 iframe 嵌入；选款 → 授权 → 扫描 → 手机浏览器验收 → 发布 → 上线后检查 → 失败自动回滚，全部自动。

- 配置：`arcade/config.json`；紧急开关：`arcade/control.json`；发布清单：`arcade/manifest.json`
- 定时任务：`.github/workflows/arcade-daily.yml`；手动开关：`.github/workflows/arcade-control.yml`
- 说明书：`docs/开源小游戏/运行手册.md`、启用生产步骤：`docs/开源小游戏/启用说明.md`、预览验收：`docs/开源小游戏/预览验收报告.md`
- **生产发布默认关闭**，需要站长在 `arcade/config.json` 里亲自确认启用
