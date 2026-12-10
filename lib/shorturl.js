// 🔗 统一对外短网址清洗（2026-12-10 站长定）：
// 群播报、群/私聊通知、DeBox 机器人与网页 AI 客服回答一律输出带协议头的极简短网址「https://ailgns.dev」
// （必须带 https://，否则 DeBox 群聊/私聊不会识别 .dev 为可点击跳转链接），
// 同时彻底去掉 #/otc、#/lpmatch、#/scan/...、/play/ 等任何后缀尾巴；
// 保留：第三方官方注册邀请链接（awakehelix.io）、聚合 AI（autoask.dev）、私人节点（rpc.ailgns.dev）、邮箱及 /api/ 接口地址。

export const SHORT_SITE = "https://ailgns.dev";

export function shortSiteUrls(text) {
  if (typeof text !== "string" || !text) return text;
  return text
    .replace(
      /(^|[^a-zA-Z0-9._@/-])(?:https?:\/\/)?(?:www\.)?ailgns\.dev((?:\/(?!api\/)|[?#])[^\s，。、）)；;！!？」』"'<>）】)]*)/gi,
      (_, pre, tail) => {
        const punc = tail.match(/[.,:;!?]+$/);
        return pre + SHORT_SITE + (punc ? punc[0] : "");
      }
    )
    .replace(
      /(^|[^a-zA-Z0-9._@/-])(?:https?:\/\/)?(?:www\.)?ailgns\.dev(?![a-zA-Z0-9_-]|\.[a-zA-Z0-9]|\/api\/)/gi,
      "$1" + SHORT_SITE
    );
}
