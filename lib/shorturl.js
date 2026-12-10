// 🔗 统一对外短网址清洗（2026-12-10 站长定）：
// 群播报、群/私聊通知、DeBox 机器人与网页 AI 客服回答一律只输出极简短域名「ailgns.dev」，
// 不再附带 https:// 或 #/otc、#/lpmatch、#/scan/...、/play/ 等任何后缀尾巴（群聊易截断且显乱）；
// 保留：第三方官方注册邀请链接（awakehelix.io）、聚合 AI（autoask.dev）、私人节点（rpc.ailgns.dev）、邮箱及 /api/ 接口地址。

export const SHORT_SITE = "ailgns.dev";

export function shortSiteUrls(text) {
  if (typeof text !== "string" || !text) return text;
  return text
    .replace(/(^|[^a-zA-Z0-9._@-])(?:https?:\/\/)?(?:www\.)?ailgns\.dev((?:\/(?!api\/)|[?#])[^\s，。、）)；;！!？」』"'<>）】)]*)/gi, (_, pre, tail) => {
      const m = tail.match(/[.,:;!?]+$/);
      return pre + "ailgns.dev" + (m ? m[0] : "");
    })
    .replace(/(^|[^a-zA-Z0-9._@-])https?:\/\/(?:www\.)?ailgns\.dev(?=$|[\s，。、）)；;！!？?」』"'<>）】).,;!?])/gi, "$1ailgns.dev");
}
