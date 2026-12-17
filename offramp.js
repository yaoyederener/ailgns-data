// 💳 合规出金 & 全球消费卡（#/offramp 内测预览页 + #/offramp/admin 后台配置页）
// 严守前后台分离：公开预览页 #/offramp 不显示任何后台导航，仅通过 #/labs（开发中…）或直达链接预览。
(function () {
  var A = window.AIL;
  var TAB_KEY = "ail_offramp_tab";
  var FIAT_INFO = {
    USD: { sym: "$", name: "美元 (USD)", rail: "美国 ACH / 借记卡" },
    CAD: { sym: "C$", name: "加元 (CAD)", rail: "加拿大银行转账 / 借记卡" },
    EUR: { sym: "€", name: "欧元 (EUR)", rail: "欧洲 SEPA 秒到" },
    GBP: { sym: "£", name: "英镑 (GBP)", rail: "英国 Faster Payments" },
    AUD: { sym: "A$", name: "澳元 (AUD)", rail: "澳大利亚 PayID / 银行卡" },
    HKD: { sym: "HK$", name: "港元 (HKD)", rail: "香港银行转账 / 卡通道" }
  };
  var NET_LABELS = {
    polygon: "Polygon（费率最低 · 推荐）",
    bsc: "BSC / BNB Smart Chain（BEP20）",
    arbitrum: "Arbitrum One",
    ethereum: "Ethereum（ERC20）"
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function adminKey() {
    try { return localStorage.getItem("fbKey") || localStorage.getItem("ptnKey") || ""; } catch (e) { return ""; }
  }

  function clearBadKey() {
    try { localStorage.removeItem("fbKey"); } catch (e) {}
  }

  function safeHref(url, fallback) {
    var s = String(url || "").trim();
    return /^https:\/\//i.test(s) ? s : (fallback || "https://ailgns.dev/");
  }

  function appendRef(url, refCode) {
    var base = safeHref(url, "");
    if (!base) return "";
    var ref = String(refCode || "").trim();
    if (!ref) return base;
    try {
      var u = new URL(base);
      if (!u.searchParams.has("ref") && !u.searchParams.has("inviteCode")) {
        u.searchParams.set("ref", ref);
      }
      return u.toString();
    } catch (e) {
      return base;
    }
  }

  function buildTransakUrl(tr, st) {
    var host = tr && tr.env === "prod" ? "https://global.transak.com/" : "https://global-stg.transak.com/";
    var u = new URL(host);
    u.searchParams.set("productsAvailed", "SELL");
    u.searchParams.set("cryptoCurrencyCode", st.crypto || "USDT");
    u.searchParams.set("defaultCryptoCurrency", st.crypto || "USDT");
    u.searchParams.set("network", st.network || "polygon");
    u.searchParams.set("fiatCurrency", st.fiat || "USD");
    if (Number(st.amount) > 0) u.searchParams.set("defaultCryptoAmount", String(st.amount));
    if (tr && tr.apiKey) u.searchParams.set("apiKey", tr.apiKey);
    u.searchParams.set("themeColor", "7027d9");
    return u.toString();
  }

  function fallbackCfg() {
    return {
      notice: "",
      transak: {
        enabled: true,
        env: "staging",
        apiKey: "",
        defaultCrypto: "USDT",
        defaultNetwork: "polygon",
        defaultFiat: "USD",
        partnerFeePct: 1.0,
        note: "支持美/加/欧/英/澳/港等 150+ 国家/地区银行卡直出，KYC 与打款全程由持牌机构 Transak 完成。"
      },
      redotpay: {
        enabled: true,
        url: "https://www.redotpay.com/",
        refCode: "",
        note: "支持 Polygon / BSC / TRC20 USDT 直充 Visa/Mastercard 虚拟卡，可绑微信/支付宝消费（单笔 ≤ 200 元免 3% 外卡费）与 Apple Pay。"
      },
      biyapay: {
        enabled: true,
        url: "https://www.biyapay.com/",
        refCode: "",
        note: "支持 Fast Card 消费卡绑微信/支付宝，以及合规汇款至全球主流个人/企业银行账户。"
      },
      enterprise: {
        baxsStatus: "已开通 Anubis 链 DAI 合规结汇直付大陆银行卡通道（单笔 ¥1,500 起 · 不限额）",
        kunStatus: "KYB 审核中（过审后开放 9 国主流法币电汇）",
        interlaceStatus: "二期白标 AiLGNS Card（CaaS 发卡 API）商务接洽中",
        thunesStatus: "远期全球 140 国直连备选"
      }
    };
  }

  function renderAdminLogin(rid, msg) {
    A.app.innerHTML =
      '<section class="card ptn-login">' +
        '<h2>💳 合规出金渠道配置</h2>' +
        '<p class="muted">使用工单后台口令进入配置。</p>' +
        (msg ? '<p class="nm-bad">' + esc(msg) + "</p>" : "") +
        '<input id="of-adm-k" type="password" placeholder="口令" autocomplete="current-password">' +
        '<button type="button" class="nm-go" id="of-adm-go">进入</button>' +
      "</section>";
    var btn = document.getElementById("of-adm-go"), inp = document.getElementById("of-adm-k");
    btn.onclick = function () {
      var v = inp.value.trim();
      if (!v) return;
      try { localStorage.setItem("fbKey", v); } catch (e) {}
      renderAdmin(rid);
    };
    inp.onkeydown = function (e) { if (e.key === "Enter") btn.click(); };
  }

  function renderPublic(rid) {
    A.app.innerHTML = '<section class="card of-card"><p class="muted">⏳ 正在加载合规出金渠道…</p></section>';
    fetch("/api/offramp?_t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) { return (d && d.cfg) ? d.cfg : fallbackCfg(); }, function () { return fallbackCfg(); })
      .then(function (cfg) {
        if (!A.isCurrent(rid)) return;
        var savedTab = "cn";
        try {
          var t0 = localStorage.getItem(TAB_KEY);
          if (t0 === "cn" || t0 === "global" || t0 === "ent") savedTab = t0;
        } catch (e) {}
        var tr = cfg.transak || {}, rp = cfg.redotpay || {}, bp = cfg.biyapay || {}, ent = cfg.enterprise || {};
        var state = {
          tab: savedTab,
          network: tr.defaultNetwork || "polygon",
          crypto: tr.defaultCrypto || "USDT",
          fiat: tr.defaultFiat || "USD",
          amount: "500"
        };

        var rpHref = appendRef(rp.url || "https://www.redotpay.com/", rp.refCode);
        var bpHref = appendRef(bp.url || "https://www.biyapay.com/", bp.refCode);

        A.app.innerHTML =
          '<section class="card of-hero">' +
            '<div class="of-hd">' +
              '<div>' +
                '<span class="of-badge">🧪 内测预览 · 持牌合规架构 · 平台不经手法币</span>' +
                '<h1>💳 合规出金 & 全球消费卡</h1>' +
                '<p class="muted of-sub">把链上的 AiLGNS / LGNS / DAI 换成 Polygon 或 BSC USDT 后，按所在地区选一条官方持牌通道：日常消费 0 冻卡，或直接汇入全球 150+ 国银行卡。</p>' +
              '</div>' +
            '</div>' +
            (cfg.notice ? '<div class="of-notice">📢 ' + esc(cfg.notice) + "</div>" : "") +
          '</section>' +

          '<section class="card of-prep">' +
            '<div class="of-step-hd"><span class="of-step-n">第 1 步</span><b>先把币换成 Polygon / BSC 的 USDT（零差价准备）</b></div>' +
            '<div class="of-prep-links">' +
              '<a class="of-prep-btn" href="#/otc"><b>1. AiLGNS / LGNS → DAI</b><small>去 OTC 担保 0 滑点卖出 ›</small></a>' +
              '<a class="of-prep-btn" href="#/usdt"><b>2. DAI → Polygon USDT</b><small>走跨链桥 0 手续费秒到 ›</small></a>' +
              '<a class="of-prep-btn" href="#/stocks"><b>3. 一键闪兑 USDT</b><small>六链聚合一键备好 U ›</small></a>' +
            '</div>' +
          '</section>' +

          '<section class="card of-main">' +
            '<div class="of-step-hd"><span class="of-step-n">第 2 步</span><b>按使用场景选一条出金方式</b></div>' +
            '<div class="of-tabs" role="tablist">' +
              '<button type="button" class="of-tab' + (state.tab === "cn" ? " on" : "") + '" data-of-tab="cn">🇨🇳 大陆 / 亚洲日常花（0 冻卡）</button>' +
              '<button type="button" class="of-tab' + (state.tab === "global" ? " on" : "") + '" data-of-tab="global">🌍 全球 150+ 国直出银行卡</button>' +
              '<button type="button" class="of-tab' + (state.tab === "ent" ? " on" : "") + '" data-of-tab="ent">🏦 大额银行卡结汇 & 联名卡</button>' +
            '</div>' +

            '<div class="of-panel' + (state.tab === "cn" ? "" : " of-hide") + '" data-of-panel="cn">' +
              '<div class="of-grid2">' +
                '<article class="of-chan">' +
                  '<div class="of-chan-hd">' +
                    '<div><span class="of-tag ok">对标 SpeedPay · 推荐</span><h3>RedotPay 虚拟卡</h3></div>' +
                    '<i class="of-net">Visa / Mastercard</i>' +
                  '</div>' +
                  '<p class="of-desc">' + esc(rp.note || "") + "</p>" +
                  '<ul class="of-ul">' +
                    '<li>✅ <b>零冻卡消费</b>：充 USDT 秒进外币卡，绑微信 / 支付宝日常扫码花</li>' +
                    '<li>✅ <b>单笔 ≤ 200 元免外卡费</b>：吃饭、点外卖、买东西几乎无感损耗</li>' +
                    '<li>✅ <b>全网直充</b>：直接支持 Polygon / BSC / TRC20 USDT 链上充值</li>' +
                  '</ul>' +
                  '<div class="of-acts">' +
                    (rp.enabled !== false
                      ? '<a class="btn of-cta" href="' + esc(rpHref) + '" target="_blank" rel="noopener noreferrer">前往 RedotPay 开卡 / 充值 ↗</a>' +
                        '<button type="button" class="ghost of-cp" data-cp-url="' + esc(rpHref) + '">复制链接（钱包打不开点这）</button>'
                      : '<span class="muted">该通道暂未开启</span>') +
                  '</div>' +
                '</article>' +

                '<article class="of-chan">' +
                  '<div class="of-chan-hd">' +
                    '<div><span class="of-tag">消费卡 + 跨境汇款</span><h3>BiyaPay 多币种钱包</h3></div>' +
                    '<i class="of-net">Fast Card / 汇款</i>' +
                  '</div>' +
                  '<p class="of-desc">' + esc(bp.note || "") + "</p>" +
                  '<ul class="of-ul">' +
                    '<li>✅ <b>双用途</b>：既可开虚拟卡绑微信/支付宝花，也支持 USDT 换多国法币汇海外银行卡</li>' +
                    '<li>✅ <b>亚洲客群友好</b>：支持多链 USDT 直接入金与合规身份认证</li>' +
                    '<li>✅ <b>零平台托管</b>：全部 KYC 与法币清算由持牌主体独立负责</li>' +
                  '</ul>' +
                  '<div class="of-acts">' +
                    (bp.enabled !== false
                      ? '<a class="btn of-cta" href="' + esc(bpHref) + '" target="_blank" rel="noopener noreferrer">前往 BiyaPay 开通使用 ↗</a>' +
                        '<button type="button" class="ghost of-cp" data-cp-url="' + esc(bpHref) + '">复制链接（钱包打不开点这）</button>'
                      : '<span class="muted">该通道暂未开启</span>') +
                  '</div>' +
                '</article>' +
              '</div>' +
              '<div class="of-tip">' +
                '<b>💡 为什么绑外卡消费比个人找散户换人民币更安全？</b>' +
                '<p>直接收私人转账人民币极易碰到黑灰产资金导致连环冻卡；通过境外持牌机构的 Visa/Mastercard 虚拟卡绑微信/支付宝消费，走的是国际卡组织正常跨境消费通道（单笔 200 元人民币以内免 3% 国际卡手续费），体验丝滑且不碰国内私人资金池。</p>' +
              '</div>' +
            '</div>' +

            '<div class="of-panel' + (state.tab === "global" ? "" : " of-hide") + '" data-of-panel="global">' +
              '<div class="of-tr-box">' +
                '<div class="of-tr-left">' +
                  '<div class="of-chan-hd">' +
                    '<div><span class="of-tag ok">0 牌照 · 持牌直汇</span><h3>Transak 全球 150+ 国直出银行卡</h3></div>' +
                    '<i class="of-net" id="of-tr-env">' + (tr.env === "prod" ? "正式环境" : "内测沙盒") + "</i>" +
                  '</div>' +
                  '<p class="of-desc">' + esc(tr.note || "") + "</p>" +
                  '<div class="of-form">' +
                    '<label class="of-fl"><span>出金链（推荐 Polygon）</span>' +
                      '<select id="of-net">' +
                        Object.keys(NET_LABELS).map(function (nk) {
                          return '<option value="' + nk + '"' + (state.network === nk ? " selected" : "") + ">" + esc(NET_LABELS[nk]) + "</option>";
                        }).join("") +
                      "</select>" +
                    "</label>" +
                    '<div class="of-frow2">' +
                      '<label class="of-fl"><span>卖出币种</span>' +
                        '<select id="of-coin">' +
                          '<option value="USDT"' + (state.crypto === "USDT" ? " selected" : "") + '>USDT</option>' +
                          '<option value="USDC"' + (state.crypto === "USDC" ? " selected" : "") + '>USDC</option>' +
                        "</select>" +
                      "</label>" +
                      '<label class="of-fl"><span>收款法币</span>' +
                        '<select id="of-fiat">' +
                          Object.keys(FIAT_INFO).map(function (fk) {
                            return '<option value="' + fk + '"' + (state.fiat === fk ? " selected" : "") + ">" + esc(FIAT_INFO[fk].name) + "</option>";
                          }).join("") +
                        "</select>" +
                      "</label>" +
                    "</div>" +
                    '<label class="of-fl"><span>计划卖出数量（' + esc(state.crypto) + '）</span>' +
                      '<input id="of-amt" type="number" inputmode="decimal" min="15" step="any" value="' + esc(state.amount) + '" placeholder="例如 500">' +
                    "</label>" +
                    '<div class="of-chips">' +
                      ['100', '500', '1000', '5000'].map(function (q) {
                        return '<button type="button" class="of-chip' + (state.amount === q ? " on" : "") + '" data-of-amt="' + q + '">' + q + " U</button>";
                      }).join("") +
                    "</div>" +
                  "</div>" +
                "</div>" +

                '<div class="of-tr-right">' +
                  '<div class="of-summary">' +
                    '<div class="of-sum-k">预计通道参数与到账方式</div>' +
                    '<div class="of-sum-row"><span>转出网络与币种</span><b id="of-s-src"></b></div>' +
                    '<div class="of-sum-row"><span>收款银行通道</span><b id="of-s-rail"></b></div>' +
                    '<div class="of-sum-row"><span>合作服务费率参考</span><b>' + esc(String(tr.partnerFeePct != null ? tr.partnerFeePct : 1)) + '%（以实付页实时汇率为准）</b></div>' +
                    '<div class="of-sum-row"><span>KYC 与打款责任方</span><b>Transak（全球持牌机构）</b></div>' +
                    '<p class="of-warn-sm">⚠️ 全球公开直出组件因各国金融监管规定，不支持直打中国大陆人民币（CNY）与韩国（KRW）银行卡；大陆日常消费请切回第 1 个标签页。</p>' +
                    '<div class="of-acts">' +
                      (tr.enabled !== false
                        ? '<a id="of-tr-go" class="btn of-cta" href="#" target="_blank" rel="noopener noreferrer">打开 Transak 卖出并提现到银行卡 ↗</a>' +
                          '<button type="button" class="ghost of-cp" id="of-tr-cp">复制直达链接</button>'
                        : '<span class="muted">Transak 通道暂未开启</span>') +
                    "</div>" +
                    (!tr.apiKey ? '<small class="muted of-key-note">ℹ️ 当前使用官方默认体验链接；后台填入 Transak API Key 后即自动激活站点返佣统计。</small>' : "") +
                  "</div>" +
                "</div>" +
              "</div>" +
            '</div>' +

            '<div class="of-panel' + (state.tab === "ent" ? "" : " of-hide") + '" data-of-panel="ent">' +
              '<div class="of-ent-grid">' +
                '<article class="of-ent">' +
                  '<div class="of-ent-h"><b>🏛️ 持牌合规结汇通道 · 大陆银行卡 CNH 直付</b><span>合规不冻卡 · 不限额</span></div>' +
                  '<p>正规持牌合规结汇资金直付中国大陆个人储蓄卡，不会冻结银行卡、单笔 ¥1,500 起大额不限额，后台全程代操作。</p>' +
                  '<div class="of-ent-st">📌 当前进度：' + esc(String(ent.baxsStatus || "").replace(/\bBAXS\b/gi, "持牌合规结汇通道")) + "</div>" +
                '</article>' +
                '<article class="of-ent">' +
                  '<div class="of-ent-h"><b>🌐 KUN · 全球 9 国主流法币电汇</b><span>KYB 审核中</span></div>' +
                  '<p>支持 BSC / TRC20 / ERC20 / SOL USDT → 1:1 美元及 USD / CAD / EUR / GBP / HKD 等 9 币种电汇出款。</p>' +
                  '<div class="of-ent-st">📌 当前进度：' + esc(ent.kunStatus || "") + "</div>" +
                '</article>' +
                '<article class="of-ent">' +
                  '<div class="of-ent-h"><b>💳 Interlace（万卡）· 站内直发联名卡</b><span>二期白标升级</span></div>' +
                  '<p>通过 CaaS 发卡 API 实现用户在 AiLGNS 站内不跳转直接领卡、充 U 消费（Visa/Mastercard）。</p>' +
                  '<div class="of-ent-st">📌 当前进度：' + esc(ent.interlaceStatus || "") + "</div>" +
                '</article>' +
                '<article class="of-ent">' +
                  '<div class="of-ent-h"><b>🚀 Thunes · 银联 79 银行 & 支付宝直连</b><span>远期直连备选</span></div>' +
                  '<p>覆盖 140+ 国与大陆银联国际实时到卡（最高约 $10,000/笔），待后期配合加拿大 FINTRAC MSB 牌照升级对接。</p>' +
                  '<div class="of-ent-st">📌 当前进度：' + esc(ent.thunesStatus || "") + "</div>" +
                '</article>' +
              '</div>' +
              '<div class="of-tip of-ent-cta">' +
                '<div><b>有单笔大额出金 / 对公结汇需求？</b><p class="muted">可提交工单注明币种、金额与收款地区，由专席按合规流程匹配通道。</p></div>' +
                '<a class="btn" href="#/feedback">📩 联系大额专席（提工单）</a>' +
              '</div>' +
            '</div>' +
          '</section>' +

          '<p class="muted of-foot-note">⚖️ 合规声明：AiLGNS 仅提供非托管链上工具与合规第三方通道导航，不托管法币、不触碰用户法币资金池；所有 KYC 实名认证、发卡、汇兑与法币出款均由对应持牌第三方服务商独立完成，请遵守所在地法律法规。</p>';

        function syncTransak() {
          var fi = FIAT_INFO[state.fiat] || FIAT_INFO.USD;
          var sSrc = document.getElementById("of-s-src");
          var sRail = document.getElementById("of-s-rail");
          var goEl = document.getElementById("of-tr-go");
          var cpEl = document.getElementById("of-tr-cp");
          var href = buildTransakUrl(tr, state);
          if (sSrc) sSrc.textContent = (state.amount || "0") + " " + state.crypto + "（" + (state.network || "polygon").toUpperCase() + "）";
          if (sRail) sRail.textContent = fi.name + " · " + fi.rail;
          if (goEl) goEl.setAttribute("href", href);
          if (cpEl) cpEl.setAttribute("data-cp-url", href);
        }

        function setTab(nextTab) {
          state.tab = nextTab;
          try { localStorage.setItem(TAB_KEY, nextTab); } catch (e) {}
          A.app.querySelectorAll("[data-of-tab]").forEach(function (b) {
            b.classList.toggle("on", b.getAttribute("data-of-tab") === nextTab);
          });
          A.app.querySelectorAll("[data-of-panel]").forEach(function (p) {
            p.classList.toggle("of-hide", p.getAttribute("data-of-panel") !== nextTab);
          });
        }

        A.app.querySelectorAll("[data-of-tab]").forEach(function (b) {
          b.onclick = function () { setTab(b.getAttribute("data-of-tab")); };
        });

        var netEl = document.getElementById("of-net");
        var coinEl = document.getElementById("of-coin");
        var fiatEl = document.getElementById("of-fiat");
        var amtEl = document.getElementById("of-amt");
        if (netEl) netEl.onchange = function () { state.network = netEl.value; syncTransak(); };
        if (coinEl) coinEl.onchange = function () { state.crypto = coinEl.value; syncTransak(); };
        if (fiatEl) fiatEl.onchange = function () { state.fiat = fiatEl.value; syncTransak(); };
        if (amtEl) amtEl.oninput = function () {
          state.amount = amtEl.value.trim();
          A.app.querySelectorAll("[data-of-amt]").forEach(function (c) {
            c.classList.toggle("on", c.getAttribute("data-of-amt") === state.amount);
          });
          syncTransak();
        };

        A.app.querySelectorAll("[data-of-amt]").forEach(function (b) {
          b.onclick = function () {
            state.amount = b.getAttribute("data-of-amt");
            if (amtEl) amtEl.value = state.amount;
            A.app.querySelectorAll("[data-of-amt]").forEach(function (c) {
              c.classList.toggle("on", c === b);
            });
            syncTransak();
          };
        });

        A.app.querySelectorAll("[data-cp-url]").forEach(function (b) {
          b.onclick = function () {
            var u = b.getAttribute("data-cp-url") || "";
            if (!u) return;
            var done = function () {
              var old = b.textContent;
              b.textContent = "✅ 已复制，可粘贴去系统浏览器打开";
              setTimeout(function () { if (document.body.contains(b)) b.textContent = old; }, 2200);
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(u).then(done, function () { A.errTip("钱包未开放剪贴板权限，请直接点主按钮打开或长按复制。", b); });
            } else {
              A.errTip("请直接点击主按钮打开，或长按主按钮复制链接。", b);
            }
          };
        });

        syncTransak();
      });
  }

  function renderAdmin(rid) {
    var k = adminKey();
    if (!k) return renderAdminLogin(rid);
    A.app.innerHTML =
      '<section class="card ops">' +
        '<div class="card-head"><h2>💳 合规出金渠道配置</h2><span class="muted">读取中…</span></div>' +
        (A.adNav ? A.adNav("labs") : "") +
        '<p class="muted">⏳ 正在读取渠道链接与状态配置…</p>' +
      "</section>";

    fetch("/api/offramp?key=" + encodeURIComponent(k) + "&_t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!A.isCurrent(rid)) return;
        if (!j || !j.isAdmin) {
          clearBadKey();
          return renderAdminLogin(rid, "口令不对或已失效");
        }
        var c = j.cfg || fallbackCfg(), tr = c.transak || {}, rp = c.redotpay || {}, bp = c.biyapay || {}, ent = c.enterprise || {};
        A.app.innerHTML =
          '<section class="card ops of-adm">' +
            '<div class="card-head"><h2>💳 合规出金渠道配置</h2><div class="of-adm-top"><a class="lab-btn" href="#/labs">← 回开发中…</a><a class="lab-btn pri" href="#/offramp">👁 看客户预览页</a></div></div>' +
            (A.adNav ? A.adNav("labs") : "") +
            '<p class="muted">在这里填好各平台合作链接、返佣码和 Transak 公开 Publishable API Key，客户预览页 #/offramp 会实时生效（严禁把 Secret / 私钥填进前端配置）。</p>' +

            '<div class="of-adm-grid">' +
              '<div class="of-adm-blk">' +
                '<h3>📢 顶部公告（可选）</h3>' +
                '<label class="of-fl"><span>提示条内容（留空则不显示）</span><input id="oa-notice" type="text" maxlength="300" value="' + esc(c.notice || "") + '" placeholder="例如：测试阶段优先推荐 RedotPay 绑定微信支付宝日常消费"></label>' +
              "</div>" +

              '<div class="of-adm-blk">' +
                '<h3>🌍 Transak 全球 150+ 国出金</h3>' +
                '<div class="of-frow2">' +
                  '<label class="of-fl"><span>状态</span><select id="oa-tr-on"><option value="1"' + (tr.enabled !== false ? " selected" : "") + '>开启</option><option value="0"' + (tr.enabled === false ? " selected" : "") + '>停用</option></select></label>' +
                  '<label class="of-fl"><span>环境</span><select id="oa-tr-env"><option value="staging"' + (tr.env !== "prod" ? " selected" : "") + '>Staging 内测沙盒</option><option value="prod"' + (tr.env === "prod" ? " selected" : "") + '>Production 正式上线</option></select></label>' +
                "</div>" +
                '<label class="of-fl"><span>Publishable API Key（仅公开 Key）</span><input id="oa-tr-key" type="text" maxlength="120" value="' + esc(tr.apiKey || "") + '" placeholder="从 Transak Partner Dashboard 复制 API Key"></label>' +
                '<div class="of-frow2">' +
                  '<label class="of-fl"><span>默认网络</span><select id="oa-tr-net">' + Object.keys(NET_LABELS).map(function (nk) { return '<option value="' + nk + '"' + (tr.defaultNetwork === nk ? " selected" : "") + ">" + nk.toUpperCase() + "</option>"; }).join("") + "</select></label>" +
                  '<label class="of-fl"><span>加收展示费率（0~5%）</span><input id="oa-tr-fee" type="number" step="0.1" min="0" max="5" value="' + esc(String(tr.partnerFeePct != null ? tr.partnerFeePct : 1)) + '"></label>' +
                "</div>" +
                '<label class="of-fl"><span>说明文案</span><input id="oa-tr-note" type="text" maxlength="260" value="' + esc(tr.note || "") + '"></label>' +
              "</div>" +

              '<div class="of-adm-blk">' +
                '<h3>🇨🇳 RedotPay 虚拟卡（对标 SpeedPay）</h3>' +
                '<div class="of-frow2">' +
                  '<label class="of-fl"><span>状态</span><select id="oa-rp-on"><option value="1"' + (rp.enabled !== false ? " selected" : "") + '>开启</option><option value="0"' + (rp.enabled === false ? " selected" : "") + '>停用</option></select></label>' +
                  '<label class="of-fl"><span>返佣邀请码（可选）</span><input id="oa-rp-ref" type="text" maxlength="80" value="' + esc(rp.refCode || "") + '" placeholder="例如 ailgns"></label>' +
                "</div>" +
                '<label class="of-fl"><span>合作跳转网址（必须 https://）</span><input id="oa-rp-url" type="url" maxlength="320" value="' + esc(rp.url || "") + '"></label>' +
                '<label class="of-fl"><span>说明文案</span><input id="oa-rp-note" type="text" maxlength="260" value="' + esc(rp.note || "") + '"></label>' +
              "</div>" +

              '<div class="of-adm-blk">' +
                '<h3>💎 BiyaPay 消费卡 + 跨境汇款</h3>' +
                '<div class="of-frow2">' +
                  '<label class="of-fl"><span>状态</span><select id="oa-bp-on"><option value="1"' + (bp.enabled !== false ? " selected" : "") + '>开启</option><option value="0"' + (bp.enabled === false ? " selected" : "") + '>停用</option></select></label>' +
                  '<label class="of-fl"><span>返佣邀请码（可选）</span><input id="oa-bp-ref" type="text" maxlength="80" value="' + esc(bp.refCode || "") + '" placeholder="例如 ailgns"></label>' +
                "</div>" +
                '<label class="of-fl"><span>合作跳转网址（必须 https://）</span><input id="oa-bp-url" type="url" maxlength="320" value="' + esc(bp.url || "") + '"></label>' +
                '<label class="of-fl"><span>说明文案</span><input id="oa-bp-note" type="text" maxlength="260" value="' + esc(bp.note || "") + '"></label>' +
              "</div>" +

              '<div class="of-adm-blk of-adm-wide">' +
                '<h3>🏦 企业 & 大额通道进度展示</h3>' +
                '<div class="of-frow2">' +
                  '<label class="of-fl"><span>BAXS（大陆 CNH）进度</span><input id="oa-en-baxs" type="text" maxlength="200" value="' + esc(ent.baxsStatus || "") + '"></label>' +
                  '<label class="of-fl"><span>KUN（全球 9 币种）进度</span><input id="oa-en-kun" type="text" maxlength="200" value="' + esc(ent.kunStatus || "") + '"></label>' +
                "</div>" +
                '<div class="of-frow2">' +
                  '<label class="of-fl"><span>Interlace（二期联名卡）进度</span><input id="oa-en-int" type="text" maxlength="200" value="' + esc(ent.interlaceStatus || "") + '"></label>' +
                  '<label class="of-fl"><span>Thunes（远期银联直连）进度</span><input id="oa-en-thu" type="text" maxlength="200" value="' + esc(ent.thunesStatus || "") + '"></label>' +
                "</div>" +
              "</div>" +
            "</div>" +

            '<div class="of-adm-save">' +
              '<button type="button" class="btn" id="oa-save">💾 保存并立即生效</button>' +
              '<span id="oa-msg" class="muted"></span>' +
            "</div>" +
          "</section>";

        var saveBtn = document.getElementById("oa-save");
        var msgEl = document.getElementById("oa-msg");
        saveBtn.onclick = function () {
          saveBtn.disabled = true;
          if (msgEl) msgEl.textContent = "保存中…";
          var g = function (id) { var el = document.getElementById(id); return el ? el.value : ""; };
          var payload = {
            key: k,
            cfg: {
              notice: g("oa-notice"),
              transak: {
                enabled: g("oa-tr-on") === "1",
                env: g("oa-tr-env"),
                apiKey: g("oa-tr-key"),
                defaultNetwork: g("oa-tr-net"),
                defaultCrypto: tr.defaultCrypto || "USDT",
                defaultFiat: tr.defaultFiat || "USD",
                partnerFeePct: Number(g("oa-tr-fee")) || 0,
                note: g("oa-tr-note")
              },
              redotpay: {
                enabled: g("oa-rp-on") === "1",
                refCode: g("oa-rp-ref"),
                url: g("oa-rp-url"),
                note: g("oa-rp-note")
              },
              biyapay: {
                enabled: g("oa-bp-on") === "1",
                refCode: g("oa-bp-ref"),
                url: g("oa-bp-url"),
                note: g("oa-bp-note")
              },
              enterprise: {
                baxsStatus: g("oa-en-baxs"),
                kunStatus: g("oa-en-kun"),
                interlaceStatus: g("oa-en-int"),
                thunesStatus: g("oa-en-thu")
              }
            }
          };
          fetch("/api/offramp", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-key": k },
            body: JSON.stringify(payload)
          })
            .then(function (r) { return r.json(); })
            .then(function (r2) {
              saveBtn.disabled = false;
              if (!r2 || r2.error) {
                if (msgEl) msgEl.textContent = "❌ " + ((r2 && r2.error) || "保存失败");
                return;
              }
              if (msgEl) msgEl.textContent = "✅ 已保存并生效";
            }, function () {
              saveBtn.disabled = false;
              if (msgEl) msgEl.textContent = "❌ 网络错误，请重试";
            });
        };
      }, function () {
        if (A.isCurrent(rid)) A.app.innerHTML = '<section class="card">' + (A.adNav ? A.adNav("labs") : "") + '<p class="nm-bad">读取配置失败，请刷新重试。</p></section>';
      });
  }

  A.pages.offramp = function (rid) {
    if (/^#\/offramp\/admin\b/.test(location.hash)) return renderAdmin(rid);
    return renderPublic(rid);
  };
})();
