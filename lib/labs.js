// 🧪 后台「开发中…」产品总览（内部审核台 #/labs，仅后台口令可见，前台 0 露出）
// 站长 2026-12-08 定：正在开发或刚做完的新产品先放后台「开发中…」，由站长实测审核确认后，再统一放开前台菜单 + AI 客服 + 更新日志 + 四语翻译。
// stage: "ready"（可实测 · 待审核放前台） | "building"（开发中 / 筹备排期） | "internal"（仅站长自用内部工具，不放前台）
export const LABS = {
  updated: "2026-12-08",
  items: [
    // —— 一、内测就绪 · 待你审核放前台 ——
    {
      id: "lpmatch",
      stage: "ready",
      icon: "🤝",
      name: "撮合 LP · 三币分期拼车（442 分账）",
      tag: "内测待审核",
      date: "2026-12-09",
      summary: "客户可出 AiLGNS / gLGNS / LGNS 任一单币分期拼车，满额统一发车进官方 Helix 池；独立普通 EOA 专户（零自定义托管合约），最少锁 30 天（到期不撤默认自动续期、不扣 5% POL），每 3 天统一收息 442 分红并顺手处理申请撤出的份额，撤回原单币。",
      done: [
        "支持 AiLGNS / gLGNS / LGNS 三币任选单边拼车（AiLGNS 端 40% / 对方单币端 40% / 平台 20%）",
        "分期满额统一发车：开一期 → 左右进度条满额点 1 下整期上池，全期统一 30 天锁定期",
        "满 30 天默认自动续期（0 POL 损耗），仅把主动点「我要撤出」的份额归入下次 3 天结算日统一部分拆池退原单币",
        "已支持「用专户已有余额一键计入本期」与「收款为专户本人直接核销」，后台极简 4 张卡"
      ],
      check: "① 专户 0x5b49…8389 已绑定 → ② 进工作台开「第 1 期」（可用 $100 测试档）→ ③ 双边拼入小额币，点 1 下「满额统一发车」→ ④ 实测每 3 天收息分账与部分撤出退单币 → ⑤ 审核通过后点下方「✅ 确认可上线前台」。",
      releasePlan: "确认上线后同步开放：☰ 更多 → 交易、#/earn 导流卡、AI 客服知识库、FAQ、更新日志与五语翻译",
      links: [
        { label: "🧪 打开内测页（客户端）", href: "#/lpmatch", primary: true },
        { label: "🛠 直达专户工作台", href: "#/lpmatch/admin" }
      ]
    },

    // —— 二、开发中 / 筹备排期（做完内测版即升入上方待审区） ——
    {
      id: "fiat-offramp",
      stage: "building",
      icon: "💵",
      name: "合规法币出金聚合 & AiLGNS Card",
      tag: "渠道对接中",
      date: "2026-12-05",
      summary: "帮客户把 AiLGNS / LGNS / USDT 合规变现成人民币或法币且不冻卡：一期三线聚合（银联直入 + 绑微支消费卡 + 海外出金网关），全站纯非托管零碰法币资金池，二期切自有白标联名卡。",
      check: "商务对接 SpeedPay / BiyaPay / Fiat24 / Interlace / Onramper 拿到返佣链接或测试 Key 后，1 周内出隐藏内测页放上来验收。",
      links: [
        { label: "📝 去待办看推进步骤", href: "#/todo" }
      ]
    },
    {
      id: "video-matrix",
      stage: "building",
      icon: "📹",
      name: "多账号三语短视频矩阵（英 / 韩 / 印）",
      tag: "工厂就绪待部署",
      date: "2026-12-02",
      summary: "每场社区会议自动产出 1 条完整版 + 10 条精华切片 × 英/韩/印三语配音与无乱码硬字幕，100 条/天起步并自动衔接 ?from= 渠道归因。",
      check: "云端视频工厂已通过 #116 样片实跑验收，待开独立 8C16G 海外云机并绑定首批矩阵号开跑。",
      links: [
        { label: "📝 去待办看推进步骤", href: "#/todo" }
      ]
    },
    {
      id: "poker-zjh",
      stage: "building",
      icon: "🃏",
      name: "炸金花 & 德州扑克（联机 + 体验桌）",
      tag: "待拍板启动",
      date: "2026-12-02",
      summary: "复用斗地主已跑通的 Anubis 链托管合约 + 免费模拟体验桌架构，扩充两款高频棋牌玩法。",
      check: "等你拍板先做「炸金花」还是「德州扑克」、底注币种与抽成比例，开发完成后先进本页内测。",
      links: [
        { label: "📝 去待办看推进步骤", href: "#/todo" }
      ]
    },
    {
      id: "asset-sniping",
      stage: "building",
      icon: "⚡",
      name: "链上资产代抢（热门额度 / 稀缺资产）",
      tag: "方案设计中",
      date: "2026-12-02",
      summary: "面向每日紧俏销毁名额、低价筹码与稀缺域名的自动化代抢服务，采用隔离方案不碰主钱包私钥。",
      check: "明确首批代抢目标、收费方式与风控边界后出内测版本。",
      links: [
        { label: "📝 去待办看推进步骤", href: "#/todo" }
      ]
    },

    // —— 三、站长内部隐藏工具（仅自用，不放前台） ——
    {
      id: "internal-orders",
      stage: "internal",
      icon: "📋",
      name: "全站订单实时监控",
      tag: "内部工具",
      date: "2026-11-05",
      summary: "一屏查看全站全部 OTC 币种在挂订单、域名挂单与最近成交，钱包地址自动反查显示 .ailgns 域名。",
      links: [
        { label: "📋 打开全站订单", href: "#/orders" }
      ]
    },
    {
      id: "internal-arb",
      stage: "internal",
      icon: "🤖",
      name: "EVM 套利做市商监控",
      tag: "内部工具",
      date: "2026-11-05",
      summary: "查看本站 OTC 与官方 DEX 差价套利钱包链上余额、累计净利与每笔两腿成交记录。",
      links: [
        { label: "🤖 打开套利面板", href: "#/arb" }
      ]
    }
  ]
};
