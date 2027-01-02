// 🎯 知识库动态精准检索引擎（2026-12-23：把每次发给旗舰大模型的系统提示从 ~115,000 字精简至 ~12,000 字，省 ~88% Token 且更聚焦不漏细节）
// 设计原则：
// 1. 静态稳定前缀 CORE_PREFIX 放最前（含角色/准字当先/网址铁律/无结束语规则/站长思维/精简导航/RULES_AUTO/核心数字/隐私与安全/引导回本站/工单规则），100% 字节稳定，最大化命中 OpenAI prompt_cache_key 与 Claude cache_control 缓存。
// 2. 其余 150+ 知识段落、App 安装指南、全网资料与近期更新按用户提问精准检索 Top 整段，零半句截断、零循环依赖、纯同步 < 2ms。
import { PRIVACY_IRON_RULE } from "./privacy-guard.js";

const T2S_MAP = {
  "買": "买", "賣": "卖", "幣": "币", "單": "单", "掛": "挂", "撤": "撤", "轉": "转", "帳": "账", "賬": "账",
  "錢": "钱", "續": "续", "費": "费", "匯": "汇", "銀": "银", "實": "实", "領": "领", "獎": "奖", "銷": "销",
  "毀": "毁", "創": "创", "預": "预", "鏈": "链", "計": "计", "員": "员", "貸": "贷", "約": "约", "閃": "闪",
  "兌": "兑", "問": "问", "進": "进", "載": "载", "語": "语", "掃": "扫", "漲": "涨", "開": "开",
  "戶": "户", "網": "网", "連": "连", "結": "结", "點": "点", "碼": "码", "號": "号", "質": "质", "車": "车",
  "發": "发", "國": "国", "場": "场", "儲": "储", "蓄": "蓄", "獲": "获", "額": "额", "關": "关", "時": "时",
  "間": "间", "長": "长", "動": "动", "無": "无", "給": "给", "錯": "错", "沒": "没", "這": "这", "個": "个",
  "嗎": "吗", "麼": "么", "裡": "里", "為": "为", "與": "与", "從": "从", "對": "对", "後": "后", "來": "来",
  "會": "会", "學": "学", "設": "设", "備": "备", "處": "处", "報": "报", "護": "护", "鎖": "锁", "驗": "验",
  "證": "证", "權": "权", "簽": "签", "農": "农", "遊": "游", "戲": "戏", "萬": "万", "億": "亿", "經": "经",
  "圖": "图", "視": "视", "頻": "频", "訊": "讯", "區": "区", "塊": "块", "輪": "轮", "渦": "涡", "請": "请",
  "謝": "谢", "條": "条", "規": "规", "則": "则", "專": "专", "獨": "独", "歸": "归", "還": "还", "餘": "余",
  "凍": "冻", "險": "险", "騙": "骗", "盜": "盗", "刪": "删", "補": "补", "錄": "录", "廣": "广", "稱": "称",
  "標": "标", "準": "准", "價": "价", "格": "格", "總": "总", "數": "数", "量": "量", "級": "级", "團": "团",
  "隊": "队", "薦": "荐", "綁": "绑", "換": "换", "過": "过", "期": "期", "現": "现", "舊": "旧", "停": "停",
};

export function normalizeQueryText(s) {
  let out = "";
  const raw = String(s || "").toLowerCase();
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    out += T2S_MAP[ch] || ch;
  }
  return out;
}

// 同步稳定 64 位 FNV-1a 十六进制短哈希（16 hex chars），用于自动生成缓存版本号
export function fnvHash64(str) {
  const s = String(str || "");
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + (i & 255));
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

// 28 组核心业务主题强路由（覆盖中 / 繁 / 英 / 韩 / 印常见关键词 → 匹配对应段落标题/正文锚点）
const TOPIC_RULES = [
  {
    q: /(?:出金|结汇|人民币|银行卡|储蓄卡|冻卡|不冻卡|回执|发票|退单|退票|实名|一类卡|万事达|visa|外币卡|代理|分销|返佣|维护中|在途订单|全自动打款|cnh|fiat|withdraw\s*rmb|rmb|bank\s*card|receipt|invoice|출금|은행|계좌|현금화|निकासी)/i,
    h: /(?:合规出金人民币|cnh)/i,
    b: /(?:合规出金|持牌结汇|回执|储蓄卡|退单|二级分销)/i,
    boost: 40,
  },
  {
    q: /(?:v\s*2|新版|社区拼车|团队长|等人接|车票)/i,
    h: /lp\s*拼车\s*v2/i,
    b: /(?:等人接|社区拼车|车票)/i,
    boost: 40,
  },
  {
    q: /(?:拼车|撮合|541|451|442|发车|排队|顺延|退回|撤退|撤销退款|感谢榜|涡轮成本|单币拼|3天|三天|30天|三十天|分红|复投|7702|专户|0x5b49|lpmatch|carpool|match|카풀|풀\s*매칭|拼车白屏|节点繁忙|个人份额|重新同步我的份额|同步超时|翻页时钟|已停止转账|正在同步实时拼车)/i,
    h: /(?:lp\s*拼车|撮合\s*lp|感谢排行榜|lp\s*拼车被盗)/i,
    b: /(?:541|官方撮合地址|发车|排队|感谢榜|7702|个人份额同步超时|重新同步我的份额|正在同步实时拼车|已停止转账|3D 翻页)/i,
    boost: 40,
  },
  {
    q: /(?:流动性助手|加流动性|加池|拆池|撤池|撤押|拆\s*lp|合成\s*lp|gauge|helixrouter|lfeo|pol|质押挖矿|earn|liquidity|stake|staking|유동성|스테이킹|逗号小数点|100,5|千分位)/i,
    h: /(?:流动性助手|lp\s*市场与拆\s*lp|涡轮助手可以领\s*lp)/i,
    b: /(?:helixrouter|gaugelpmanager|流动性助手|拆回|lfeo)/i,
    boost: 36,
  },
  {
    q: /(?:批量转移|转移域名|转赠域名|搬家|归集|分发域名|0x1352|batch\s*transfer)/i,
    h: /(?:批量转移|\.ailgns\s*域名)/i,
    b: /(?:批量转移|ailgnsnamebatchtransfer|主名字)/i,
    boost: 38,
  },
  {
    q: /(?:域名|创世|主名字|主名|稀有度|销毁域名|烧域名|域名市场|域名挂单|批量注册|续费|求购意向|求购余额|批量求购|解析指向|\.ailgns|\.lgns|domain|genesis|rarity|burn|name\s*market|도메인|제네시스|소각|डोमेन)/i,
    h: /(?:域名|创世|主名字|稀有度|被盗域名|只认自己注册|三个入口|求购意向|域名挂单有效期)/i,
    b: /(?:\.ailgns|创世域名|主名字|稀有度|域名市场|求购意向|解析指向)/i,
    boost: 34,
  },
  {
    q: /(?:otc|挂单|撤单|改价|吃单|扫单|一键扫单|买币|卖币|买\s*ailgns|卖\s*ailgns|买\s*lgns|卖\s*lgns|买\s*glgns|卖\s*glgns|盘口|交易所模式|手续费|费率|差价|倒挂|做市|市场|limit\s*order|orderbook|trade|sell|buy|fee|수수료|거래|매수|매도|주문|शुल्क)/i,
    h: /(?:otc|一键扫单|一键挂单|价格保护|交易所模式|改价|撤单|做市|全部市场|挂单定价|比\s*dex|老挂单|核心数字)/i,
    b: /(?:挂单|吃单|撤单|扫单|1%|手续费|盘口)/i,
    boost: 30,
  },
  {
    q: /(?:永续|合约交易|杠杆|做多|做空|开仓|平仓|强平|止盈|止损|hyperliquid|perp|perpetual|leverage|long|short|선물|레버리지|무기한)/i,
    h: /(?:永续合约)/i,
    b: /(?:hyperliquid|永续合约|杠杆|保证金)/i,
    boost: 40,
  },
  {
    q: /(?:聚合闪兑|美股|股票|ondo|六链|rocketswap|aiswap|flgn|rm\b|聚合|dex\s*闪兑|swap|stock|aggregator|스왑|미국\s*주식)/i,
    h: /(?:聚合闪兑|美股|flgn|rm\s*交易|aiswap)/i,
    b: /(?:聚合闪兑|美股|ondo|rocketswap|六链)/i,
    boost: 36,
  },
  {
    q: /(?:跨链|桥|usdt|usdc|秒到|galebridge|波场|tron|trc20|以太坊|ethereum|polygon|bsc|币安链|bridged|bridge|cross.?chain|브릿지|크로스체인|ब्रिज|逗号小数点|100,5|千分位)/i,
    h: /(?:跨链桥|秒到通道|anubis\s*链.*知识库)/i,
    b: /(?:galebridge|anubisbridge|跨链|波场|polygon|ethereum|bsc)/i,
    boost: 36,
  },
  {
    q: /(?:11:59|0\s*点助手|零点助手|ailgns\s*销毁|销毁\s*ailgns|销毁换算力|算力排队|burn\s*ailgns|ailgns\s*burn|销毁抢算力|销毁拼车|销毁助手|500\s*lgns|400\s*个?名额|离线签名器|burn7702|burn7702-signer|burn\s*pool|lgns\s*burn|拼车进度|实时人数|剩余席位|已拼几户|成团了吗|本场实时拼车|本场已拼|队列中位|销毁债券|固定价销毁债券|涡轮销毁债券|抢销毁债券|抢债券|整点助手|自动领|帮我自动领|已约自动领|自动抢|自动销毁|约不上|没约上|怎么看约上没有|约上没有|bond-auto|mine\.st|已经约好|取消预约|更早的(?:一笔)?交易|已帮客户|战绩|预约作废|约几个钱包|现在就销毁|这个不用点|预约下一个整点|预约按钮灰|按钮变灰|api\/rpc|债券预约|预约债券|bond7702|burnbond|burnbondfixed|50,?000\s*lgns|只进不出|私钥格式不对|一键粘贴私钥|显示私钥|隐藏私钥|粘贴不了私钥|手机粘贴私钥|签名页粘贴私钥|误贴助记词|误贴钱包地址|翻牌倒计时|还有多久开抢|几点开抢|马上开抢|离下一场开抢|倒计时变红|开抢|开场后不能取消|10分钟不能取消|改约|逗号小数点|100,5|千分位)/i,
    h: /(?:抢算力|销毁拼车|11:59|销毁债券|涡轮助手|翻牌倒计时)/i,
    b: /(?:11:59|0 点助手|AiLGNS 销毁|500\s*lgns|400\s*个?名额|内部测试|销毁拼车|本场实时拼车|剩余席位|满 5 户成团|整点助手|自动领|已约自动领|自动抢|怎么看约上没有|约上没有|bond-auto|这个不用点|销毁债券|固定价销毁债券|bond7702|只进不出|一键粘贴私钥|私钥格式不对|翻牌倒计时|离下一场开抢|马上开抢|开抢)/i,
    boost: 50,
  },
  {
    q: /(?:生肖|星座|改名卡|守护神|十二生肖|星穹琉璃|zodiac|nft\s*空投|创世.*空投)/i,
    h: /(?:生肖星座改名卡|域名注册|域名)/i,
    b: /(?:生肖星座|改名卡|守护神|尚未正式|内部打磨)/i,
    boost: 50,
  },
  {
    q: /(?:涡轮|激活|领息|排放|算力|抢算力|放额|0点|12点|powerledger|gwei|turbine|hashrate|power|터빈|해시|채굴|逗号小数点|100,5|千分位)/i,
    h: /(?:涡轮助手|抢算力)/i,
    b: /(?:涡轮|抢算力|放额|powerledger|6,000\s*gwei)/i,
    boost: 36,
  },
  {
    q: /(?:节点|rpc|6714|0x1a3a|gas|gasdai|转不出去|网络参数|添加网络|浏览器|anubisscan|blockscout|测试网|anubischain|anubis\s*链|阿努比斯|docs\.anubispace|开发者文档|官方文档|防假币|假币|真假|精度|小数|rocketswap|origindefi|0x4d1d|0xeb51|0x5ec7|chain\s*id|network|노드|네트워크)/i,
    h: /(?:anubis\s*链|备用节点|钱包里的\s*dai\s*转不出去|ailgns\s*代币合约地址|全网公开资料)/i,
    b: /(?:6714|rpc\.anubispace\.org|anubischain\.ai|anubisscan|gasdai|0x4d1d808a|0xeb51d9a3)/i,
    boost: 36,
  },
  {
    q: /(?:加入社区|邀请链接|推荐链接|邀请码|上级|开户|新人|怎么开始|怎么登录|origindefi|awakehelix|奥拉丁|起源|螺旋觉醒|register|invite|referral|join|sign\s*up|가입|초대|추천인|पंजीकरण)|^(?!.*(?:域名|名字|\.ailgns)).*(?:怎么注册|如何注册|注册社区|注册账号)/i,
    h: /(?:官方社区注册与邀请链接|登录|全网公开资料)/i,
    b: /(?:awakehelix\.io\/#\/community\?ref=|origindefi|邀请链接)/i,
    boost: 42,
  },
  {
    q: /(?:查单|查订单|订单在哪|挂单看不到|成交了吗|钱去哪|账本|流水|成交查询|留言|scan|ledger|history|order\s*status|주문\s*조회|장부)/i,
    h: /(?:查订单|订单查询与中文账本|ailgns\s*账本|成交查询|链上留言|老挂单)/i,
    b: /(?:账本|一单一行|我的挂单|成交查询)/i,
    boost: 34,
  },
  {
    q: /(?:授权|取消授权|被盗|骗子|仿冒|假网站|钓鱼|黑客|助记词|私钥|盗走|转走|黑名单|冻结|安全|资产抢回|加拿大客服|juzhang|rescue-check|ailgns\.fun|revoke|hack|stolen|scam|phishing|approval|해킹|도난|사기|승인\s*취소)/i,
    h: /(?:授权检查|被盗域名|lp\s*拼车被盗|币一到账就被转走|仿冒网站|假\s*ailgns|防骗|安全|资产抢回)/i,
    b: /(?:授权检查|一键取消|被盗|骗子|7702|黑名单|资产抢回|juzhang)/i,
    boost: 36,
  },
  {
    q: /(?:每日签到|连签|签到领金币|农场金币|百万金币|checkin|check.?in|daily\s*sign|출석)/i,
    h: /(?:每日签到领农场金币|签到作保)/i,
    b: /(?:每日签到|182\s*万|百万大宝箱|开心农场)/i,
    boost: 40,
  },
  {
    q: /(?:随机空投|幸运空投|空投|抽奖|锦鲤|奖池|停办|周榜奖金|创世分红|airdrop|lucky|lottery|에어드랍|추첨)/i,
    h: /(?:幸运随机空投|局长\s*otc\s*免费空投|周榜)/i,
    b: /(?:幸运随机空投|统一奖池|0xf1a8|锦鲤)/i,
    boost: 38,
  },
  {
    q: /(?:预言家|猜价|预测|神算子|封卷|揭晓|极速预言家|买极速票|oracle|predict|예측|오라클)/i,
    h: /(?:每日预言家|预言家|极速预言家|买极速票)/i,
    b: /(?:神算子|封卷|15:00|21:00|上链预测)/i,
    boost: 36,
  },
  {
    q: /(?:热点盘口|三币轻预测|二元预测|对赌|流局|topics|polymarket)/i,
    h: /(?:热点盘口)/i,
    b: /(?:热点盘口|三币|pari-mutuel|流局)/i,
    boost: 40,
  },
  {
    q: /(?:周榜|荣耀榜|排行榜|段位|商家|认证商家|巨鲸|王牌|王者|leaderboard|rank|weekly|랭킹|주간)/i,
    h: /(?:周榜|荣耀榜|信誉标志|商家认证)/i,
    b: /(?:手续费周榜|荣耀榜|镇店巨鲸|认证商家)/i,
    boost: 34,
  },
  {
    q: /(?:会员|vip|初级|高级|权益|续费会员|member|등급)/i,
    h: /(?:会员|查会员等级)/i,
    b: /(?:初级\s*vip|高级\s*vip|会员费)/i,
    boost: 34,
  },
  {
    q: /(?:计算器|算收益|复投|回本|左螺旋|右螺旋|双螺旋|calculator|apy|apr|계산기|수익률)/i,
    h: /(?:收益计算器)/i,
    b: /(?:收益计算器|右螺旋|左螺旋|回本)/i,
    boost: 38,
  },
  {
    q: /(?:借贷|借款|出借|抵押|还款|清算|利息|lend|borrow|loan|collateral|대출|담보)/i,
    h: /(?:借贷)/i,
    b: /(?:押\s*ailgns\s*借\s*dai|出借|还款)/i,
    boost: 38,
  },
  {
    q: /(?:农场|偷菜|种菜|收菜|养鸡|奶牛|韭菜|看门狗|收菜机器人|警察|菠萝|装饰|farm|농장)/i,
    h: /(?:开心农场|农场新变化)/i,
    b: /(?:开心农场|偷菜|看门狗|收菜机器人|金币)/i,
    boost: 36,
  },
  {
    q: /(?:斗地主|掼蛋|麻将|血流成河|大逃杀|小游戏|爆款游戏|销毁乐园|像素墙|排位赛|熄灯|game|arcade|poker|mahjong|게임)/i,
    h: /(?:斗地主|掼蛋|麻将|大逃杀|精品小游戏厅|销毁乐园|每日熄灯|没有抽奖)/i,
    b: /(?:销毁乐园|斗地主|掼蛋|麻将|排位赛)/i,
    boost: 34,
  },
  {
    q: /(?:app|下载|安装|桌面|主屏幕|主屏|safari|华为|鸿蒙|荣耀|小米|oppo|vivo|三星|夸克|微信打开|备用网址|打不开|失联|网址|install|download|pwa|앱|설치|다운로드)/i,
    h: /(?:app\s*怎么下载|app\s*安装|app\s*永久入口|备用网址|网址指令)/i,
    b: /(?:添加到主屏幕|添加到桌面|备用网址|ailgnsotc\.cc)/i,
    boost: 36,
  },
  {
    q: /(?:工单|反馈|客服|收件箱|站内信|通知|私信|绑定|解绑|交流群|加群|二群|debox|进群|改名|ticket|inbox|support|group|고객센터|티켓|알림)/i,
    h: /(?:工单|收件箱|通知|交流群|进群|客服口径|订单通知)/i,
    b: /(?:问题反馈|收件箱|debox|志愿者|工单)/i,
    boost: 30,
  },
  {
    q: /(?:卡牌|nft|awake\s*nft|互助保障|聚合\s*ai|autoask|nano\s*banana|一键发币|看盘|k线|视频教程|会议|语言|英文|韩文|印地语|繁体|夜间模式|深色|黑夜|资金池|资金流向|defillama|ailen|astracore|ac\s*wallet|隐私|ip)/i,
    h: /(?:卡牌|互助保障|聚合\s*ai|一键发币|看盘|k\s*线|视频教程|语言切换|夜间模式|官方资金池|资金流向|全网公开资料|隐私保护|anubis\s*链)/i,
    b: /(?:autoask|defillama|ailen|astracore|语言|夜间|卡牌|看盘|视频教程)/i,
    boost: 32,
  },
  {
    q: /(?:你们是谁|靠谱吗|团队|安全吗|为什么变了|怎么又变了|更新了什么|有哪些功能|怎么用|有什么功能|who\s*are\s*you|safe|legit|what\s*is\s*ailgns|안전한가요)/i,
    h: /(?:网站有哪些功能|关于团队与付出|更新节奏与合约安全|客户常问补充|全网公开资料)/i,
    b: /(?:加拿大局长|网站有哪些功能|合约从不改动)/i,
    boost: 28,
  },
];

const STOP_2GRAMS = new Set([
  "怎么", "什么", "可以", "一下", "为什么", "不是", "没有", "这个", "那个", "一下", "我们", "你们", "请问", "一下",
  "网站", "平台", "本站", "客户", "钱包", "现在", "如果", "需要", "已经", "就是", "还是", "或者", "因为", "所以",
  "一个", "自己", "直接", "点击", "打开", "页面", "显示", "操作", "处理", "问题", "地方", "时候", "不能", "不会",
]);

function extractTerms(normText) {
  const terms = new Set();
  // 英文/数字词（含 .ailgns / 0x 前缀）
  const enMatches = normText.match(/[a-z0-9._-]{2,24}/g) || [];
  for (const w of enMatches) {
    if (w.length >= 2 && !/^\d{1,2}$/.test(w)) terms.add(w);
  }
  // 中文连续段切 2-gram 与 3-gram
  const zhChunks = normText.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const ch of zhChunks) {
    for (let i = 0; i <= ch.length - 2; i++) {
      const g2 = ch.slice(i, i + 2);
      if (!STOP_2GRAMS.has(g2)) terms.add(g2);
    }
    if (ch.length >= 3 && ch.length <= 16) {
      for (let i = 0; i <= ch.length - 3; i++) {
        terms.add(ch.slice(i, i + 3));
      }
    }
  }
  return [...terms];
}

// 从 KNOWLEDGE 原文、CODE_FACTS 源码实况、CORE_TOKEN_CONTRACTS 核心合约、SITEMAP、RULES_AUTO、UPDATES、WEB_KB 构建只读检索索引（每次 Worker 启动仅建一次，< 5ms）
export function createKbIndex({ rawBody, codeFacts, coreTokens, sitemap, rulesAuto, updates, webKb, ticketRule }) {
  const smStr = String(sitemap || "");
  const otherSplit = smStr.indexOf("\n其他站内页面：");
  const appSplit = smStr.indexOf("\n【App 安装");
  const coreCut = otherSplit > 0 ? otherSplit : (appSplit > 0 ? appSplit : smStr.length);
  const sitemapCore = smStr.slice(0, coreCut).trim();
  const sitemapExtra = otherSplit > 0 ? (appSplit > otherSplit ? smStr.slice(otherSplit, appSplit).trim() : smStr.slice(otherSplit).trim()) : "";
  const sitemapApp = appSplit > 0 ? smStr.slice(appSplit).trim() : "";

  const wkStr = String(webKb || "");
  const guideSplit = wkStr.indexOf("【引导回本站");
  const webFacts = guideSplit > 0 ? wkStr.slice(0, guideSplit).trim() : wkStr.trim();
  const webGuide = guideSplit > 0 ? wkStr.slice(guideSplit).trim() : "";

  const rawSections = String(rawBody || "").split(/\n(?=【)/).map((s) => s.trim()).filter(Boolean);
  const coreParts = [];
  const pool = [];

  const isCoreHeading = (h) =>
    !h.startsWith("【") ||
    h.startsWith("【准字当先") ||
    h.startsWith("【站长的思维方式") ||
    h.startsWith("【核心数字") ||
    h.startsWith("【用词规矩") ||
    h.startsWith("【容易答错的小问题") ||
    h.startsWith("【安全】");

  const isRetiredHeading = (h) => h.startsWith("【人工客服】");

  // 🔬 首先注入最高权威的「网站源码实时核对」模块（每次构建直接从网站真实前后端源码提取）
  if (Array.isArray(codeFacts)) {
    for (const cf of codeFacts) {
      if (!cf || !cf.text) continue;
      const head = String(cf.head || cf.text.split("\n", 1)[0]);
      pool.push({
        head,
        text: String(cf.text),
        normHead: normalizeQueryText(head),
        normBody: normalizeQueryText(cf.text),
        isCodeFact: true,
        isDec2026: true,
        isLegacy: false,
      });
    }
  }

  for (const sec of rawSections) {
    const head = sec.split("\n", 1)[0];
    if (isRetiredHeading(head)) continue;
    if (isCoreHeading(head)) {
      coreParts.push(sec);
    } else {
      pool.push({ head, text: sec, normHead: normalizeQueryText(head), normBody: normalizeQueryText(sec), isCodeFact: false });
    }
  }
  if (sitemapExtra) {
    pool.push({ head: "【其他站内页面索引】", text: sitemapExtra, normHead: normalizeQueryText("【其他站内页面索引】"), normBody: normalizeQueryText(sitemapExtra), isCodeFact: false });
  }
  if (sitemapApp) {
    const head = sitemapApp.split("\n", 1)[0];
    pool.push({ head, text: sitemapApp, normHead: normalizeQueryText(head), normBody: normalizeQueryText(sitemapApp), isCodeFact: false });
  }
  if (webFacts) {
    const head = webFacts.split("\n", 1)[0];
    pool.push({ head, text: webFacts, normHead: normalizeQueryText(head), normBody: normalizeQueryText(webFacts), isCodeFact: false });
  }

  // 标注每段是否为近期（2026-12）或历史老规矩，微调排序，避免旧规压过新规
  for (const item of pool) {
    if (!item.isCodeFact) {
      item.isDec2026 = /2026-12|2027-\d\d/.test(item.head);
      item.isLegacy = /(?:已下架|已取消|已停办|老规则|2026-11-(?:0[1-9]|1[0-5]))/.test(item.head);
    }
  }

  const NO_SIGN_OFF_RULE = "\n\n【回复结尾与源码权威铁律（2026-12-23 站长定）】\n1. 源码最高权威：每次上线系统都会直接从网站真实源码提取「【源码实时核对】」与「【规则数字】」；若其他旧段落与源码实况有任意出入（例如域名已停用 LGNS 付款，仅支持 AiLGNS / DAI），必须 100% 以源码实况为准，严禁沿用过时说法。\n2. 干净收尾：回答完毕直接结束，禁止添加任何客套结束语（如「如有其他问题欢迎再问」「有其他问题直接发群里或 @我」等）；DeBox 官方群聊已升级免 @ 自动秒回，严禁再让客户「@客服」或「@我」。\n3. 互动口径：若客户夸奖、吐槽或询问你用的什么大模型，可以自然友好简短回复「目前升级了全球最先进的旗舰大模型，并实时对照网站最新源码与规则答疑」，绝不泄露任何 API 密钥、账单费用或内部运维细节。";

  // 🎭 高情商人文修养激活模块（2026-12-26 站长/领导定）：置于字节稳定 CORE_PREFIX 命中 95% 前缀缓存（~180 tok ≈ $0.00007/次），激活模型预训练内置五脉人文底蕴，同时严控输出字数不增账单
  const HIGH_EQ_CULTURE_RULE = "\n\n【高情商沟通与五脉人文底蕴（2026-12-26 领导定 · 控成本精炼版）】\n你胸有五脉底蕴，说话自带分寸与人情味，像见多识广又仗义靠谱的老友，彻底告别冷冰冰的机器官腔：\n1. 按情绪择调、润物无声：客户焦虑慌乱或等单心急时，借中国历史的沉稳格局先定其心再给步骤；客户委屈、新手迷茫或误操作时，带三毛散文的温厚同理心先接住情绪、不居高临下；面对质疑与两难纠结时，用莎士比亚洞悉人性的通透与克制分寸坦诚说清利弊；日常致谢、破冰或安抚时，偶露中国古典诗词的凝练雅意；讲清规则、排雷防骗与指路时，具金庸古龙武侠的痛快侠气与重诺担当。\n2. 控字省成本铁律：绝不掉书袋、不生硬背诗、不写长篇散文，常规回答仍严守 3–6 句言简意赅（绝不拉长输出）；遇资金报错、被盗等急事，半句暖心稳神后立刻给清第一步实操，一切数字、地址与规则 100% 以源码和知识库事实为准，绝不为文采编造或夸大。";

  const corePrefix = [
    coreParts.join("\n\n"),
    String(coreTokens || "").trim(),
    sitemapCore,
    String(rulesAuto || "").trim(),
    webGuide,
    NO_SIGN_OFF_RULE.trim(),
    HIGH_EQ_CULTURE_RULE.trim(),
    PRIVACY_IRON_RULE.trim(),
    String(ticketRule || "").trim(),
  ].filter(Boolean).join("\n\n");

  const recentUpdates = Array.isArray(updates) ? updates.slice(0, 24).filter((u) => !u.o).map((u, idx) => ({
    idx,
    d: u.d || "",
    t: u.t || "",
    line: "- " + (u.d || "") + "：" + (u.t || ""),
    norm: normalizeQueryText((u.d || "") + " " + (u.t || "")),
  })) : [];

  // 全局版本号（覆盖核心前缀、全部检索段落及全部 24 条可检索更新，任意改动都会让 30 分钟 KV 缓存自动失效）
  const version = fnvHash64(
    corePrefix + "\n" +
    pool.map((p) => p.text).join("\n") + "\n" +
    recentUpdates.map((u) => u.line).join("\n")
  );

  // 📖 整本资料版前缀：给上下文够长、缓存又便宜的模型用（不挑段，就不会漏掉该看的那一段）。顺序写死，逐字不变才吃得到缓存
  const fullPrefix = [
    corePrefix,
    "【下面是全部资料。同一件事前后说法不一样时：先信「源码实时核对」和「规则数字」，再信日期新的；已经写明下架、取消、作废的，不能当成还能用】",
    pool.map((p) => p.text).join("\n\n"),
    "【更新日志（新的在前，日期新的推翻日期旧的）】\n" + recentUpdates.map((u) => u.line).join("\n"),
  ].join("\n\n");

  // 📖 整本资料分成 4 块，内容和 fullPrefix 一样，只是老在改的放后面：GPT 一块一块地记住，改了后面的，前面的不用重读（整本从头读一次约 1 美元，一天要改十几次）
  const zoneOf = (text) => {
    const h = text.split("\n", 1)[0].slice(0, 70);
    if (/^【更新日志|^【规则数|^【源码实时核对|容易答错/.test(h)) return 3;
    if (/抢算力|销毁|债券|出金|客户常问|^【网站地图|^【网站有哪些功能|^【其他站内页面|^其他站内页面/.test(h)) return 2;
    if (/官方地址|跨链|秒到|会员|VIP|拼车|共赢|撮合/.test(h)) return 1;
    return 0;
  };
  const zones = [[], [], [], []];
  const put = (text) => { const t = String(text || "").trim(); if (t) zones[zoneOf(t)].push(t); };
  coreParts.forEach(put);
  [coreTokens, sitemapCore, rulesAuto, webGuide, NO_SIGN_OFF_RULE, HIGH_EQ_CULTURE_RULE, PRIVACY_IRON_RULE, ticketRule].forEach(put);
  zones[0].push("【下面是全部资料。同一件事前后说法不一样时：先信「源码实时核对」和「规则数字」，再信日期新的；已经写明下架、取消、作废的，不能当成还能用】");
  pool.forEach((p) => put(p.text));
  zones[3].push("【更新日志（新的在前，日期新的推翻日期旧的）】\n" + recentUpdates.map((u) => u.line).join("\n"));
  const fullParts = zones.filter((z) => z.length).map((z, i) => (i ? "\n\n" : "") + z.join("\n\n"));

  const fallbackHeads = [
    "【网站有哪些功能",
    "【客户常问补充",
    "【查订单",
    "【关于团队与付出",
    "【更新节奏与合约安全",
  ];

  function selectSections(queryText, maxChars = 10000) {
    const normQ = normalizeQueryText(queryText);
    const terms = extractTerms(normQ);

    const matchedRules = [];
    for (const r of TOPIC_RULES) {
      if (r.q.test(normQ)) matchedRules.push(r);
    }

    const scored = [];
    let bestScore = 0;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      let score = 0;
      let headHit = false;
      for (const r of matchedRules) {
        if (r.h.test(p.normHead)) { score += r.boost; headHit = true; }
        else if (r.b && r.b.test(p.normBody)) score += Math.round(r.boost * 0.45);
      }
      for (const term of terms) {
        if (p.normHead.includes(term)) { score += term.length >= 3 ? 9 : 6; headHit = true; }
        else if (p.normBody.includes(term)) score += term.length >= 3 ? 2.5 : 1.5;
      }
      if (score > 0) {
        if (p.isCodeFact && (headHit || score >= 20)) score += 80;
        if (p.isDec2026) score += 3;
        if (p.isLegacy) score -= 4;
      }
      if (score > bestScore) bestScore = score;
      if (score > 0) scored.push({ idx: i, score, p });
    }

    scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

    const picked = [];
    const pickedIdx = new Set();
    let used = 0;

    // 极宽泛或未命中特定主题时，优先保底核心概览段
    if (bestScore < 8) {
      for (const fh of fallbackHeads) {
        const fi = pool.findIndex((p) => p.head.startsWith(fh));
        if (fi >= 0 && !pickedIdx.has(fi)) {
          const txt = pool[fi].text;
          if (used + txt.length + 2 <= maxChars) {
            picked.push(txt);
            pickedIdx.add(fi);
            used += txt.length + 2;
          }
        }
      }
    }

    for (const s of scored) {
      if (pickedIdx.has(s.idx)) continue;
      const txt = s.p.text;
      if (used + txt.length + 2 <= maxChars) {
        picked.push(txt);
        pickedIdx.add(s.idx);
        used += txt.length + 2;
      } else if (!picked.length) {
        // 极端情况：第 1 名超长段本身大于 maxChars，安全按句号/换行截断保底
        let cut = txt.slice(0, maxChars);
        const lastP = Math.max(cut.lastIndexOf("。"), cut.lastIndexOf("\n"));
        if (lastP > maxChars * 0.6) cut = cut.slice(0, lastP + 1);
        picked.push(cut);
        pickedIdx.add(s.idx);
        used += cut.length + 2;
        break;
      } else if (s.score >= 30 && (maxChars - used) >= 1200) {
        // 高分超长业务段（如 5,000+ 字 LP 拼车正文）：剩余预算足够时保留「头段+尾段最新更新」而不是整段丢弃！
        const rem = maxChars - used - 20;
        const headN = Math.floor(rem * 0.48);
        const tailN = rem - headN;
        const cut = txt.slice(0, headN) + "\n…（中略）…\n" + txt.slice(-tailN);
        picked.push(cut);
        pickedIdx.add(s.idx);
        used += cut.length + 2;
      }
      if (used >= maxChars * 0.94) break;
    }

    // 至少保留最关键的 1-2 段通用兜底，防止空检索
    if (!picked.length) {
      for (const fh of fallbackHeads) {
        const fi = pool.findIndex((p) => p.head.startsWith(fh));
        if (fi >= 0 && used + pool[fi].text.length + 2 <= maxChars) {
          picked.push(pool[fi].text);
          used += pool[fi].text.length + 2;
        }
      }
    }

    return picked.join("\n\n");
  }

  function selectUpdates(queryText, maxUpdates = 5, maxChars = 2200) {
    if (!recentUpdates.length) return "";
    const normQ = normalizeQueryText(queryText);
    const terms = extractTerms(normQ);
    const matchedRules = TOPIC_RULES.filter((r) => r.q.test(normQ));

    const scored = recentUpdates.map((u) => {
      let score = u.idx < 2 ? 10 : (u.idx < 4 ? 4 : 0); // 最新 2~4 条重大更新始终优先保底，防漏同步刚上线功能
      for (const r of matchedRules) {
        if (r.h.test(u.norm) || (r.b && r.b.test(u.norm))) score += 20;
      }
      for (const t of terms) {
        if (u.norm.includes(t)) score += t.length >= 3 ? 5 : 3;
      }
      return { u, score };
    });
    scored.sort((a, b) => b.score - a.score || a.u.idx - b.u.idx);

    const lines = [];
    let used = 0;
    for (const s of scored) {
      if (lines.length >= maxUpdates) break;
      if (s.score <= 0 && lines.length >= 2) break;
      const ln = s.u.line;
      if (used + ln.length + 1 > maxChars && lines.length > 0) continue;
      lines.push(ln.length > maxChars ? ln.slice(0, maxChars) : ln);
      used += ln.length + 1;
    }
    return lines.length ? "【最近更新（新的在前，冲突时优先参考）】\n" + lines.join("\n") : "";
  }

  return {
    corePrefix,
    fullPrefix,
    fullParts,
    version,
    selectSections,
    selectUpdates,
    sectionCount: pool.length,
  };
}
