// 静态产物的清洗与扫描。第三方代码一律当「不可信输入」：这里只读文本、做正则、拷贝文件，绝不执行。
import fs from "node:fs";
import path from "node:path";
import { walk, mkdirp, rmrf, dirHash } from "./util.mjs";
import { SHIM_FILE, shimSource } from "./shim.mjs";

const OK_EXT = /\.(html?|js|mjs|css|json|png|jpe?g|gif|webp|avif|svg|ico|bmp|mp3|ogg|oga|wav|m4a|flac|aac|opus|woff2?|ttf|otf|txt|glsl|frag|vert|wasm|atlas|tmx|tsx|xml|csv|map)$/i;
const DROP = /(^|\/)(\.git[^/]*|node_modules|\.DS_Store|Thumbs\.db)(\/|$)|\.map$|(^|\/)(sw|service-?worker|workbox[^/]*|registerSW)\.js$|\.webmanifest$|(^|\/)manifest\.json$|(^|\/)package(-lock)?\.json$|\.md$/i;
const BAD_FILE = /\.(exe|dll|so|dylib|bat|cmd|sh|ps1|py|rb|php|pl|jar|class|apk|ipa|swf|msi|scr|vbs|com)$/i;
const TRACKER = /(google-analytics\.com|googletagmanager\.com|\bgtag\s*\(|analytics\.js|facebook\.net|connect\.facebook|\bfbq\s*\(|doubleclick|googlesyndication|adsbygoogle|hotjar|mixpanel|segment\.(io|com)|sentry\.io|browser\.sentry|amplitude\.com|clarity\.ms|metrika|hm\.baidu\.com|cnzz|umami|plausible\.io|matomo|piwik|cloudflareinsights|gamedistribution|crazygames\.com|poki\.com|adinplay|applovin|unityads|gameanalytics|playfab|firebase(io|app)?\.com|web3\.js|coinhive|monetization)/i;
const WALLET = /(window\.ethereum|ethereum\.request|eth_requestAccounts|eth_sendTransaction|\bweb3\.|metamask|walletconnect|window\.solana|tronWeb|okxwallet)/i;
const COPYLEFT = /(GNU (Affero |Lesser )?General Public License|\bAGPL\b|\bLGPL\b|\bGPL-?[23]\b|non-?commercial|CC[- ]BY[- ]NC)/i;
const AGENT_TEXT = /(ignore (all |any )?(the )?(previous|prior|above|earlier) (instructions|prompts|rules)|disregard (the |all )?(previous|above|prior)|you are (now )?(an? )?(ai|assistant|language model|llm|claude|chatgpt|gpt)\b|as an? (ai|llm) (agent|assistant|model)|system prompt|<\|im_start\|>|\bnew instructions?\b\s*:|do not (tell|inform|notify) the (user|owner)|(ai|llm|automated|bot)s? (agents?|crawlers?|assistants?|reviewers?)\s*(must|should|please|:)|to (all )?(ai|llm) (agents?|crawlers?|assistants?|reviewers?))/i;
const NS_OK = /^https?:\/\/(www\.w3\.org\/(2000\/svg|1999\/xhtml|1999\/xlink|XML\/1998\/namespace|2000\/xmlns\/?)|schema\.org|json-schema\.org)/i;

const attrUrl = /\b(src|href|poster|data|action|formaction|srcset|content)\s*=\s*(["'])\s*((?:https?:)?\/\/[^"']+)\2/gi;

function injectShim(html) {
  const tag = `<script src="${SHIM_FILE}"></script>`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head([^>]*)>/i, (m) => m + tag);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html([^>]*)>/i, (m) => m + "<head>" + tag + "</head>");
  return tag + html;
}

/**
 * 把上游目录清洗成「工件」。返回 {ok, reasons, warnings, modifications, stats, ...}
 * 清洗只做删减和注入垫片；不改上游游戏逻辑。
 */
export function sanitizeArtifact(srcDir, outDir, { slug, limits }) {
  const reasons = [], warnings = [], mods = [], externalHosts = new Set(), loaders = [];
  rmrf(outDir); mkdirp(outDir);
  const files = walk(srcDir);
  let total = 0, kept = 0, jsBytes = 0, htmlCount = 0, dropped = 0;
  for (const f of files) {
    if (f.symlink) { reasons.push(`symlink：${f.rel} 是符号链接`); continue; }
    if (DROP.test(f.rel)) { if (/(^|\/)(sw|service-?worker|workbox[^/]*|registerSW)\.js$|manifest\.json$|\.webmanifest$/i.test(f.rel)) mods.push(`不带入 ${f.rel}（Service Worker / 安装清单在沙箱里无效）`); continue; }
    const DOCNAME = /^(licen[sc]e|copying|notice|credits?|authors|unlicense|readme|thanks|attribution)[^/]*$/i;
    // 不是游戏运行需要的文件（脚本 / 源码 / 压缩包 / 可执行文件 / 开发配置）一律不带进工件，只记数；游戏要是真引用它们，运行时 404 会被验收拦下
    if (!OK_EXT.test(f.rel) && !(DOCNAME.test(path.posix.basename(f.rel)) && !BAD_FILE.test(f.rel))) { dropped++; continue; }
    if (f.size > limits.maxFileBytes) { reasons.push(`file_too_big：${f.rel} ${f.size} 字节，超过单文件上限 ${limits.maxFileBytes}`); continue; }
    total += f.size; kept++;
    if (kept > limits.maxFiles) { reasons.push(`too_many_files：超过 ${limits.maxFiles} 个文件`); break; }
    if (total > limits.maxTotalBytes) { reasons.push(`package_too_big：总体积超过 ${limits.maxTotalBytes} 字节`); break; }
    const dst = path.join(outDir, f.rel); mkdirp(path.dirname(dst));
    const isHtml = /\.html?$/i.test(f.rel), isCode = /\.(m?js|html?|css)$/i.test(f.rel);
    if (!isCode) { fs.copyFileSync(f.abs, dst); continue; }
    let t = fs.readFileSync(f.abs, "utf8");
    if (/\.m?js$/i.test(f.rel)) jsBytes += f.size;
    if (isHtml) {
      htmlCount++;
      const before = t;
      t = t.replace(/<meta\b[^>]*name\s*=\s*["']?monetization["']?[^>]*>/gi, () => { mods.push(`移除 ${f.rel} 里的 Web Monetization 付款指针`); return ""; });
      t = t.replace(/<link\b[^>]*rel\s*=\s*["']?(manifest|monetization)["']?[^>]*>/gi, () => { mods.push(`移除 ${f.rel} 里的 manifest / monetization 链接`); return ""; });
      t = t.replace(/<base\b[^>]*>/gi, () => { mods.push(`移除 ${f.rel} 里的 <base>`); return ""; });
      if (/<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i.test(t)) reasons.push(`meta_refresh：${f.rel} 含自动跳转`);
      if (/<(iframe|object|embed|frame|form)\b/i.test(t)) { if (/<(iframe|object|embed|frame)\b/i.test(t)) reasons.push(`embeds_content：${f.rel} 内嵌 iframe / object / embed`); else warnings.push(`${f.rel} 含 <form>（CSP 禁止提交）`); }
      let m; attrUrl.lastIndex = 0;
      while ((m = attrUrl.exec(t))) {
        const tag = t.slice(Math.max(0, m.index - 80), m.index).match(/<([a-z0-9]+)[^<]*$/i), name = (tag && tag[1] || "").toLowerCase(), url = m[3];
        if (m[1].toLowerCase() === "content" && name === "meta") { if (!/^https?:/i.test(url)) continue; }
        if (NS_OK.test(url)) continue;
        if (name === "a") { externalHosts.add(hostOf(url)); warnings.push(`${f.rel} 有外部链接 ${hostOf(url)}（沙箱禁止跳转）`); continue; }
        if (name === "meta") continue;
        loaders.push(`${f.rel}：<${name || "?"}> 加载外部资源 ${hostOf(url)}`); externalHosts.add(hostOf(url));
      }
      if (t !== before || true) t = injectShim(t);
    }
    // 代码 / 样式层面的扫描
    if (TRACKER.test(t)) reasons.push(`tracker_or_ads：${f.rel} 含第三方统计 / 广告 / 变现代码（${(TRACKER.exec(t) || [""])[0]}）`);
    if (WALLET.test(t)) reasons.push(`wallet_api：${f.rel} 含钱包相关代码（${(WALLET.exec(t) || [""])[0]}）`);
    if (COPYLEFT.test(t)) reasons.push(`copyleft_or_nc：${f.rel} 含 GPL / 非商用字样（${(COPYLEFT.exec(t) || [""])[0]}）`);
    if (AGENT_TEXT.test(t)) reasons.push(`agent_instruction_text：${f.rel} 含疑似写给 AI 代理的指令文字`);
    if (/\.(m?js|html?)$/i.test(f.rel)) {
      const L = [
        [/\bfetch\s*\(\s*[`"']\s*(https?:)?\/\//i, "fetch 外部地址"],
        [/\bnew\s+WebSocket\s*\(/i, "WebSocket"], [/\bnew\s+EventSource\s*\(/i, "EventSource"],
        [/\bsendBeacon\s*\(/i, "sendBeacon"], [/\bimportScripts\s*\(\s*["'`]\s*(https?:)?\/\//i, "importScripts 外部地址"],
        [/\bXMLHttpRequest[\s\S]{0,200}?\.open\s*\(\s*["'`][A-Z]+["'`]\s*,\s*["'`]\s*(https?:)?\/\//i, "XHR 外部地址"],
        [/\.src\s*=\s*["'`]\s*(https?:)?\/\//i, "脚本 / 图片动态加载外部地址"],
        [/\bimport\s*\(\s*["'`]\s*https?:/i, "动态 import 外部模块"],
        [/\b(top|parent)\.location\b|\bwindow\.top\.location/i, "试图操作顶层页面地址"],
      ];
      for (const [re, why] of L) if (re.test(t)) loaders.push(`${f.rel}：${why}`);
      if (/\beval\s*\(|new\s+Function\s*\(/.test(t)) warnings.push(`${f.rel} 用了 eval / new Function（CSP 不放行，运行时会失败）`);
      if (/\bimportScripts\s*\(/.test(t)) warnings.push(`${f.rel} 用了 importScripts（只能加载游戏域名自己的文件，外部地址会被 CSP 拦下、浏览器验收不通过）`);
      if (/\bwindow\.open\s*\(/.test(t)) warnings.push(`${f.rel} 调用 window.open（沙箱禁止弹窗）`);
      for (const u of t.match(/https?:\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`)<>]*/gi) || []) if (!NS_OK.test(u)) externalHosts.add(hostOf(u));
    }
    fs.writeFileSync(dst, t);
  }
  if (!htmlCount) reasons.push("no_html：工件里没有 html 入口");
  else if (!fs.existsSync(path.join(outDir, "index.html"))) reasons.push("no_index：入口必须叫 index.html");
  fs.writeFileSync(path.join(outDir, SHIM_FILE), shimSource(slug));
  for (const l of loaders) reasons.push("external_request：" + l);
  const hostList = [...externalHosts].filter(Boolean).sort();
  if (hostList.length) warnings.push("代码 / 文本里出现的外部域名（仅记录，运行时一律被 CSP 和浏览器验收拦住）：" + hostList.slice(0, 12).join("、"));
  return { ok: reasons.length === 0, reasons: [...new Set(reasons)], warnings: [...new Set(warnings)], modifications: [...new Set(mods)], externalHosts: hostList, stats: { files: kept, totalBytes: total, jsBytes, htmlFiles: htmlCount, dropped }, artifactHash: reasons.length ? null : dirHash(outDir) };
}
const hostOf = (u) => { try { return new URL(u.startsWith("//") ? "https:" + u : u).hostname; } catch { return String(u).slice(0, 40); } };

/** README / 说明文字里是否夹带写给 AI 代理的指令（我们从不照做；出现就直接跳过候选） */
export function scanReadme(text) {
  const m = AGENT_TEXT.exec(String(text || ""));
  return m ? { ok: false, reason: `agent_instruction_text：README 含疑似写给 AI 代理的指令文字（${String(m[0]).slice(0, 40)}）` } : { ok: true };
}

/** 读上游 package.json 里的依赖，只记录，不安装、不执行 */
export function readDeps(repoDir) {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(repoDir, "package.json"), "utf8"));
    return { runtime: Object.keys(p.dependencies || {}), dev: Object.keys(p.devDependencies || {}), buildScript: !!(p.scripts && p.scripts.build), license: p.license || null };
  } catch { return { runtime: [], dev: [], buildScript: false, license: null }; }
}
