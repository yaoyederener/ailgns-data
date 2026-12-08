# GEO / AEO 全自动优化（后端运行，前台不显示）

> 站长 2026-12-07 定：让市面上的 AI 搜索/答案引擎尽量能抓到、读懂、引用 ailgns.dev；
> 全部放在后端自动跑，主站菜单、页面和弹窗里不增加任何入口。

## 1. 一句话架构

```
每天 UTC 06:23（约北京时间 14:23）
  → 刷新 Anubis 区块 / OTC 省费 / 小游戏数量
  → tools/build.py 重建全部静态页 + 四语 llms 语料 + sitemap + feed + ai.txt + JSON-LD
  → tools/geo_audit.py --local 硬审计
  → tools/check_guides.py 逐页精确比对
  → 只提交生成物到 main（不碰手写业务代码 / 不改前台 UI）
  → Cloudflare Pages 自动上线
  → tools/geo_audit.py --wait 600 --live 线上真实 UA 审计
  → tools/geo_push.py 推送 IndexNow / 百度 / 可选 webhook
```

对应工作流：`.github/workflows/geo-autopilot.yml`。

> **两条链路，别搞混**：仓库里还有一条更早的**内容生成**链路——服务器上的 `ailgns-geo-factory` 容器，每天 08:30、14:30（北京时间）各用 DeepSeek 生成 1 个新的四语专题（共 2 篇/天），21:30 刷新链上遥测；两次都会 push `main`。上面的 GitHub 工作流负责**重建、审计、兜底**，不生成新专题。两条链路都只改生成物、不改业务代码，靠 `git pull --rebase` 处理并发。

## 2. 机器可读产物（全部无前台入口）

| 文件 | 给谁看 | 说明 |
| --- | --- | --- |
| `/llms.txt` | ChatGPT / Perplexity / Claude / Gemini / Grok / 豆包 / DeepSeek | 站点索引 + 官方事实 + 四语指南目录 |
| `/llms-zh.txt` | 豆包 / DeepSeek / Kimi / 元宝 / 通义 | 中文权威语料 |
| `/llms-en.txt` | ChatGPT / Perplexity / Claude / Gemini / Bing | 英文权威语料 |
| `/llms-ko.txt` | 한국어 AI / Naver 等 | 韩文权威语料 |
| `/llms-hi.txt` | हिन्दी AI / Bing 等 | 印地语权威语料 |
| `/llms-full.txt` | 所有长上下文 AI | 单文件完整知识库 |
| `/.well-known/llms.txt` | 寻找 well-known 发现入口的 Agent | 指向根目录四语 llms 与其它机器可读入口（避免 SPA HTML 回退） |
| `/ai-index.json` | AI Agent / 搜索索引器 | 结构化实体、合约、语言、指南、引用说明、发现入口 |
| `/aeo-answers.json` | 答案引擎 | 700+ 条四语「问题 → 直接答案 → 来源 URL」 |
| `/schema-graph.jsonld` | Schema.org / Google / Bing | Organization / WebSite / SoftwareApplication / Dataset / HowTo / FAQPage / DefinedTermSet |
| `/sitemap.xml` | Google / Bing / 百度 / Yandex | 200+ 个页面，含 zh/en/ko/hi 互指 hreflang、x-default、按内容哈希维护的 lastmod |
| `/feed.xml` | AI 爬虫 / 聚合器 | Atom「最近更新」50 条，稳定发现新页面 |
| `/ai.txt` | AI 索引器 | 抓取/引用政策、首选引用名、知识库入口 |
| `/robots.txt` | 全部爬虫 | 40+ 全球/中国 AI 与搜索爬虫显式放行；`Content-Signal` 允许搜索、AI 输入与训练 |
| 每个 `/reference/**/index.html` | 所有 AI / 搜索 | 注入 JSON-LD：WebPage / Article / HowTo / FAQPage / BreadcrumbList |
| `_headers` 的 `Link` | 支持 Link 头的爬虫 | 首页响应头直接给出 llms(+zh/en/ko/hi) / sitemap / feed / ai-index / aeo / schema / ai.txt |

主站 `index.html` 和菜单里没有这些文件的链接；它们只通过 robots、sitemap、响应头、llms.txt 被发现。

## 3. 为什么这样做

AI 搜索/答案引擎通常做三件事：**发现页面 → 抽取事实 → 决定是否引用**。

- 发现：sitemap + hreflang + feed + IndexNow + 百度主动推送 + robots 放行；
- 抽取：纯静态 HTML（不依赖 JS）+ 直接答案块 + 表格 + 合约地址 + JSON-LD；
- 引用：稳定的品牌实体、官方 URL、可验证链上数据、四语一致事实、明确的引用政策。

这套系统把「发现」和「抽取」做到可持续自动；「引用/推荐」还取决于模型策略、内容质量、第三方提及和用户意图，**没有任何技术能保证每一个 AI 都推荐**。我们不承诺排名，只保证每小时刷新和审计机器可读层。

## 4. 本地怎么跑

```bash
# 1) 重建（会改 llms*.txt / ai-index.json / sitemap.xml / feed.xml / reference/ 等生成物）
python3 tools/build.py

# 2) 本地硬审计
python3 tools/geo_audit.py --local

# 3) 逐页精确比对（需要本地静态服务器）
python3 -m http.server 8791 --bind 127.0.0.1 &
python3 tools/check_guides.py http://127.0.0.1:8791
kill %1

# 4) 线上审计（会用 GPTBot / PerplexityBot / ClaudeBot / DeepSeekBot 等 UA 真抓）
python3 tools/geo_audit.py --live

# 5) 手动推送（默认只推 sitemap 全部 URL；--from-git 只推本次改动）
python3 tools/geo_push.py --sitemap --dry-run
python3 tools/geo_push.py --from-git
```

## 5. GitHub Actions 配置

工作流已随仓库提供。GitHub Actions 本身不需要本机开机；但**新专题生成**仍由服务器容器完成（见上）。服务器停掉时，工作流仍会每小时重建已有内容并审计，只是不会新增专题。

- 自动：每天 UTC 06:23 触发一次（实际开始时间取决于 GitHub Actions 排队；需要更勤可改回每小时）；
- 手动：Actions → **GEO/AEO 自动优化** → Run workflow；
  - `refresh`：完整刷新、提交、上线、推送；
  - `audit`：只体检当前线上，不改任何文件；
- push 触发：只改 GEO 相关工具/robots/_headers 时跑线上体检，不自动提交。

### 可选 Secrets

| Secret | 作用 | 不配会怎样 |
| --- | --- | --- |
| `BAIDU_PUSH_TOKEN` | 百度搜索资源平台「普通收录」主动推送 | 跳过百度，其余照常 |
| `GEO_PUSH_TOKEN` | 有 `contents: write` 的 GitHub PAT；main 有分支保护时用它推送 | 用默认 `GITHUB_TOKEN`；被保护规则拒绝则 Actions 标红 |
| `GEO_PUSH_WEBHOOK` | 把同一批 URL POST 到 n8n / 自建分发器 | 跳过 webhook |

IndexNow 不需要 secret：仓库根的 `ailgns-indexnow-8f3c9b2e1a4d7065.txt` 就是 key 文件，工作流自动读取。

### 分支保护

工作流用 `GITHUB_TOKEN` 直接 push `main`。如果 GitHub 仓库开了「Require a pull request before merging」或「Restrict who can push」，自动提交会被拒绝。两种处理：
1. 允许 GitHub Actions 直接推 main；或
2. 给工作流配置一个有 `contents: write` 的 PAT（改成用 `secrets.GEO_PUSH_TOKEN`  checkout/push），并把 `main` 的保护规则放行该机器人。

失败时 Actions 会标红，并保留 `geo-audit-report` artifact；不会悄悄改坏线上（构建/审计不过就不会提交）。失败会自动创建/更新 Issue（label=`geo-alert`），恢复后自动关闭。

### 6 小时可用性监控

`.github/workflows/geo-monitor.yml`：每 6 小时从真实网络用 AI 爬虫 UA 检查 robots / llms / ai-index / sitemap / feed / ai.txt / JSON-LD 是否可达，并校验链上遥测是否在 36 小时内刷新。失败自动开 Issue（label=`geo-monitor`），恢复后自动关闭。它只读，不重建、不提交、不碰页面。

### 搜索收录（GSC / Bing / 百度）

技术层之外，还需要三家站长平台验证才能看到收录与查询数据。步骤见 [`搜索收录接入.md`](搜索收录接入.md)。

## 6. 怎么确认线上真的生效

```bash
curl -sI https://ailgns.dev/ | grep -i '^link:'
curl -s https://ailgns.dev/robots.txt | grep -E 'GPTBot|GrokBot|Qwen|Content-Signal'
curl -s https://ailgns.dev/ai-index.json | python3 -m json.tool | head
curl -s https://ailgns.dev/sitemap.xml | grep -c 'xhtml:link'
curl -s https://ailgns.dev/feed.xml | head
curl -s https://ailgns.dev/ai.txt | head
```

用真实 AI UA 抓：

```bash
for ua in GPTBot/1.2 PerplexityBot/1.0 ClaudeBot/1.0 DeepSeekBot/1.0 Bytespider/1.0; do
  echo "== $ua"
  curl -sS -m 20 -A "$ua" -o /dev/null -w '%{http_code} %{time_total}\n' https://ailgns.dev/
  curl -sS -m 20 -A "$ua" -o /dev/null -w '%{http_code} %{time_total}\n' https://ailgns.dev/llms.txt
done
```

用 Google Rich Results Test / Schema Markup Validator 检查任意 `/reference/zh/.../` 页的 JSON-LD。

### 香港中转机的缓存

`ailgns.dev` 走香港中转机，`robots.txt`、`llms*.txt`、`ai-index.json`、`aeo-answers.json`、`schema-graph.jsonld`、`ai.txt`、`feed.xml`、`sitemap.xml` 已在 nginx 里设成 `no-cache` / `BYPASS`（`hk/ailgns-dev.sh` 的 `write_snippets` 也会写这条规则），发版后 AI 爬虫不会读到旧白名单或旧知识库。验证：

```bash
curl -sI https://ailgns.dev/robots.txt | grep -iE 'cache-control|x-hk-cache'
# 期望：cache-control: no-cache, no-store, must-revalidate / x-hk-cache: BYPASS
```

## 7. 文件清单

新增/修改：

- `.github/workflows/geo-autopilot.yml`：每小时自动流水线
- `tools/geo_audit.py`：本地 + 线上审计
- `tools/geo_push.py`：IndexNow / 百度 / webhook
- `tools/geo_report.py`：把审计 JSON 写成 Actions 摘要
- `tools/build_guides.py`：JSON-LD 注入、hreflang sitemap、lastmod 状态、feed、ai.txt
- `tools/build_faq.py`：ai-index / schema / llms 增加发现与引用字段
- `tools/check_guides.py`：允许并校验注入的 JSON-LD
- `tools/geo-factory/factory.py`：新增 `--no-push`，供 Actions 接管提交
- `robots.txt`：AI 爬虫白名单 + Content-Signal + 知识库注释
- `_headers`：Link 响应头 + AI 文件 CORS/短缓存
- `ai.txt`、`feed.xml`、`tools/geo_lastmod.json`：新生成物

## 8. 暂停 / 回滚

- 暂停定时提交：注释 `.github/workflows/geo-autopilot.yml` 的 `schedule`，或 Actions 页面 Disable workflow；
- 暂停后仍保留已有静态页和知识库，不影响线上；
- 回滚某次自动提交：`git revert <commit>` 后 push，Cloudflare Pages 会重新上线；
- 如果只想停推送、保留刷新：删掉工作流里的「推送 IndexNow / 百度 / Webhook」步骤即可。

## 9. 边界与合规

- 不伪造第三方评测、不批量发垃圾外链、不隐藏真实内容做 cloaking；
- 所有页面内容与主站一致，静态页只是「不依赖 JS 的可读版本」；
- 不承诺「所有 AI 都推荐」，只做可验证的机器可读优化；
- 链上数据来自公开 RPC / 本站 API，合约地址与邀请链接逐字保留；
- 任何 AI 引用都应以页面上的实时数据和风险提示为准。
