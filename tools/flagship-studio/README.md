# AiLGNS Flagship Studio v3 · 电影积木旗舰制片引擎（¥0.15–¥1.5 / 1080p）

## 架构总览（2026-12-10 站长验收定型）

1. **第一幕（5.05s · 方案 C 每日四语一换新女神）**：`persona_cast.py` 默认为中 / 英 / 韩 / 印各自实时生成 **1 位全新、永不重复的本土高奢女神**（`fal-ai/nano-banana-pro` 2K 写实定妆图 + `Hailuo 2.3 Fast` 6 秒闭口推镜，用完一次次日永久淘汰，同时自动同步至当日第二幕手机背景光学散景与 ¥0 杂志封面）；亦支持 `--reuse-vault` 切回 `assets/vault/intro_*.mp4` 零成本轮换库。
2. **第二幕（动态对齐 · ¥0 真实界面）**：`modular_engine.py` 自研 Apple-Keynote 级 **3D 银色钛金属 iPhone 16 Pro** 渲染引擎，直接驱动 `assets/ui_cache/<topic>/<lang>_full.png`（2× Retina 真实多语官网页面），自带匹配开场落地窗色调的光学散景、蓝宝石玻璃反光扫光、平滑滚动与真实按钮中心紫金点击波纹 + 苹果玻璃音效，**中文/英文/韩文小字 100% 锐利零乱码**。
3. **第三+四幕（10.3s+ · ¥0 母版积木）**：复用已买断 1080p 连续镜头 `assets/vault/outro_3d_helix_gallery_1080p.mp4`（紫金液态双螺旋 → 白光无缝过渡 → Apple 白底展厅蓝紫双螺旋），引擎按 Whisper 真实时间戳自动校准转场点，保证读到 `ailgns.dev` 时精准落版 `https://ailgns.dev` 矢量 CTA 胶囊。
4. **声音与字幕零误差闸门**：
   - 中文：`MiniMax Speech 2.8 HD (Calm_Woman)` + 自动静音无缝拼接播音级官宣尾声积木 `assets/vault/sig_outro_zh_calm_woman.mp3`（彻底杜绝「点」字滑音）；
   - 英/韩/印：`ElevenLabs Eleven v3 (Rachel)` + 强制字母拼读 `A-I-L-G-N-S dot dev`；
   - 全部 4 语均经 Groq Whisper 词级时间戳对齐字幕（印地语在 Linux Docker 走 HarfBuzz `raqm` + 混排切分，零方框豆腐块）。
5. **¥0 杂志级多语竖屏封面**：同步合成 `1080×1920` 高点击竖屏海报（美女母图 + 右下倾斜 3D 钛金属实机屏幕 + 本地化大标题 + `https://ailgns.dev` 胶囊）。
6. **云端日更全自动秒发模式（2026-12-10 站长确认启用）**：
   - `run_daily_cron.sh`：每天北京时间 10:00（`0 2 * * *` UTC）在 `5.222.0.5` 自动生产 1 个新业务 × 4 语（每日四语各换 1 位全新女神）；
   - **做完质检通过即秒发**（内置 ≥2MB & ≥15s 成品防坏片校验）：自动上传 R2 存档 → 立即分发至 Telegram 四语官方频道 + 3 个中文交流大群 + X（`@wakuangdashen`）+ 官方中文 YouTube Shorts + Instagram Reels + TikTok，全部附带 `https://ailgns.dev/?from=<channel>` 归因，并向站长 Telegram 发送简洁的「已秒发回执」（免人工点审批）。如需临时改回人工审核，可加 `--require-approval`。

## 常用命令

```bash
# 单条生成（自动轮换 6 段开场积木 + 渲染 1080p 视频与 ¥0 封面）
python3 modular_engine.py --topic otc_escrow --lang zh --out /data/flagship/test_otc_zh

# 手动跑一轮 4 语日更并推送站长 Telegram 审批
/opt/ailgns-video-factory/flagship_studio/run_daily_cron.sh --topic agg_swap

# 站长已在对话中明确批准时一键多平台发布
python3 approval_bot.py --publish-now /path/to/video.mp4 --topic perp_anubis --lang en --cover /path/to/cover.jpg
```
