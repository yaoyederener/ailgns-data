// 两个站点的响应头：游戏域名（隔离）和主站 /arcade/ 页面（嵌入游戏）。验收、本地预览、发布共用同一份，保证测的就是上线的。

// 游戏域名上的每个文件都带这套头：
//  - default-src 'none'：默认什么都不许；只放行同源脚本 / 样式 / 图片 / 音频 / 字体 / 同源请求（connect-src 'self'）→ 外部网络请求一律被浏览器拦下
//  - 不加 unsafe-eval；form-action 'none'；frame-src 'none'（游戏里不能再嵌别的页面）
//  - frame-ancestors：只有我们自己的主站（正式 + 预览）能把它嵌进去
//  - sandbox（CSP 版）：游戏页面被直接打开时也没有弹窗、跳转顶层、表单提交的权限
//  - noindex：游戏域名本身不收录，收录的是主站上的游戏页
export function gamesHeaders(frameAncestors) {
  const fa = frameAncestors.length ? frameAncestors.join(" ") : "'none'";
  return `/*
  Content-Security-Policy: default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; manifest-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'self'; frame-ancestors ${fa}; sandbox allow-scripts allow-same-origin
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
  Cross-Origin-Opener-Policy: same-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), clipboard-read=(), clipboard-write=(), publickey-credentials-get=(), identity-credentials-get=(), fullscreen=(self)
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Cache-Control: public, max-age=300

# 提交号目录里的内容永远不变，可以长期缓存
/g/*/*/*
  ! Cache-Control
  Cache-Control: public, max-age=31536000, immutable
`;
}

// 游戏域名根目录的两个小文件
export const GAMES_ROOT_INDEX = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>AiLGNS 游戏托管</title><p>这里只托管 <a href="https://ailgns.dev/arcade/">AiLGNS 每日开源小游戏</a> 的静态文件，请从那里进入。</p>\n`;
export const GAMES_ROBOTS = "User-agent: *\nDisallow: /\n";

// 嵌入游戏的 iframe 限制（页面生成器和验收用同一份）
export const IFRAME_SANDBOX = "allow-scripts allow-same-origin"; // 没有 allow-popups / allow-top-navigation / allow-forms / allow-modals / allow-downloads
export const IFRAME_ATTRS = `sandbox="${IFRAME_SANDBOX}" referrerpolicy="no-referrer" allow="" loading="lazy"`;

export const gamePathOf = (slug, sha) => `g/${slug}/${sha.slice(0, 12)}/`;
