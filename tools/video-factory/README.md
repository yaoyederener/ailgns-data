# 🎬 AiLGNS 云端多语种会议视频工厂（方案 A：100 条/天起步 → 1,000 条/天扩展）

全自动拉取 `https://ailgns.dev/api/meetings` 社区会议视频，在独立海外云服务器上 24/7 无人值守完成：
- **每场会议双轨产出（方案 A）**：
  - **轨道 1**：1 条 16:9 完整外语配音+字幕长视频（YouTube 主频道 + 站内国际会议厅）
  - **轨道 2**：10 条 9:16 竖屏高能精华短片（轮换 5 套防重皮肤 + 多音色神经语音，适配 TikTok / YouTube Shorts / IG Reels / X）
- **三语同步**：英文（`en`）/ 韩文（`ko`）/ 印度语印地文（`hi`，使用 `libass` + HarfBuzz + Noto Sans Devanagari 渲染，0 乱码）
- **渠道归因**：每条视频自动拼接 `https://ailgns.dev/?from=<platform>_<lang>_<account_id>`

## 服务器推荐配置（与生产香港机物理隔离，绝不碰生产私钥）
- **100 条/天起步**：Ubuntu 24.04，**8 vCPU / 16 GB RAM / 160 GB+ NVMe**（如 Hetzner ~\$15/月 或 美西/新加坡云主机 ~\$40～\$60/月）
- **1,000 条/天扩量**：带 NVENC 显卡的云主机（RTX 3060/4060/L4）或 16 核独服

## 10 分钟一键上线
```bash
# 1. 把本目录上传到新服务器 /opt/ailgns-video-factory
# 2. 填写 .env（GROQ_API_KEY + DEEPSEEK_API_KEY + R2 + ZERNIO_API_KEY）与 accounts.json
# 3. 一键构建并后台启动
bash deploy_server.sh
```

## 手动单场试跑示例
```bash
# 查看最新会议列表
python3 meeting_factory.py --list

# 试跑第 116 场会议的 45 秒精华片段（同时出英/韩/印 3 条 9:16 竖屏样片）
python3 meeting_factory.py --meeting 116 --langs en,ko,hi --mode clips --clips 1 --start-sec 600 --duration-sec 45

# 跑完整场方案 A（1 完整版 + 10 精华段 × 英/韩/印 = 33 条成片）
python3 meeting_factory.py --meeting 116 --langs en,ko,hi --mode both --clips 10 --cleanup

# 模拟测试多账号排期分发（不实际发帖）
python3 dispatcher.py --once --dry-run
```
