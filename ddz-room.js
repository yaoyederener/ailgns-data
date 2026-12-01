/* Live Anubis Dou Dizhu Hall: auto-matchmaking, public tables, private friend rooms, and on-chain escrow. */
(function () {
  "use strict";
  const storageKey = "ddz:private-room-v1";
  const roomIdPattern = /^[0-9a-f]{24}$/;
  const roomCodePattern = /^[1-9][0-9]{2}$/;
  const sound = window.DdzSound;
  const esc = window.AIL.esc;
  const wallet = window.DdzRoomWallet;
  let active = null;

  function isDdzHash() {
    return location.hash.split("/")[1] === "ddz";
  }
  function save(credentials) {
    try {
      if (credentials) sessionStorage.setItem(storageKey, JSON.stringify(credentials));
      else sessionStorage.removeItem(storageKey);
    } catch (_) { /* Storage disabled fallback. */ }
  }
  function restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey));
      if (saved && roomIdPattern.test(saved.roomId) && /^[a-zA-Z0-9_-]{43}$/.test(saved.secret)) return saved;
    } catch (_) {}
    return null;
  }
  function button(action, label, style, disabled) {
    const cls = typeof style === "string" ? style : (style ? "ddz-main-action" : "ddz-alt-action");
    return '<button type="button" data-room="' + action + '" class="' + cls + '"' + (disabled ? " disabled" : "") + ">" + label + "</button>";
  }
  function player(seat, isDemo) { return (seat + 1) + " 号位" + (isDemo && seat !== 0 ? " 🤖" : ""); }
  function inviteCode(r) { return (r.state && r.state.roomCode) || (r.credentials && r.credentials.roomId) || ""; }
  function isAnubis(r) { return Boolean(r.meta && r.meta.chainId === 6714); }
  function normalizeDigits(str) {
    return String(str || "").replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/\s+/g, "");
  }
  function defaultStakeFor(sym) { return sym === "LGNS" ? "100" : "10"; }
  function stakePresets(sym) { return sym === "LGNS" ? ["10", "50", "100", "500"] : ["1", "5", "10", "50"]; }
  function shortBal(val) {
    if (!val) return "";
    const parts = String(val).split(".");
    if (parts.length === 1) return parts[0];
    let frac = parts[1].slice(0, 4).replace(/0+$/, "");
    if (!frac && parts[0] === "0" && /[1-9]/.test(parts[1])) frac = parts[1].slice(0, 6).replace(/0+$/, "");
    return frac ? parts[0] + "." + frac : parts[0];
  }
  function baseText(sym) { return sym === "LGNS" ? "10 LGNS" : "1 " + sym; }
  function explorerAddr(anubis, addr) {
    return anubis ? '<a href="https://browser.anubispace.org/address/' + esc(addr) + '" target="_blank" rel="noopener"><code>' + esc(addr) + "</code></a>"
      : "<code>" + esc(addr) + "</code>";
  }
  function explorerTx(anubis, hash) {
    return anubis ? '<a href="https://browser.anubispace.org/tx/' + esc(hash) + '" target="_blank" rel="noopener"><code>' + esc(hash) + "</code></a>"
      : "<code>" + esc(hash) + "</code>";
  }
  function hasEnoughBalance(r) {
    if (!r.walletAddress || !r.walletBalanceRaw || !r.meta || !r.meta.tokens[r.token]) return true;
    const cap = normalizeDigits(r.collateral);
    if (!/^[1-9]\d{0,53}$/.test(cap)) return true;
    try {
      const dec = r.meta.tokens[r.token].decimals;
      const need = BigInt(cap) * (10n ** BigInt(dec));
      return BigInt(r.walletBalanceRaw) >= need;
    } catch (_) { return true; }
  }
  function walletBarHtml(r) {
    const bal = shortBal(r.walletBalance);
    const selected = r.walletAddress
      ? '<span class="ddz-w-addr" title="' + esc(r.walletAddress) + '">💰 ' + esc(window.AIL.short(r.walletAddress)) +
        (bal ? ' · <b>' + esc(bal) + ' ' + esc(r.token) + '</b>' : '') + '</span>'
      : '<span class="ddz-w-addr">未连接 Anubis 钱包</span>';
    return '<div class="ddz-hall-wallet">' + selected +
      '<button type="button" data-room="wallet"' + (r.busy ? ' disabled' : '') + '>' + (r.walletAddress ? '换钱包' : '连接钱包') + '</button>' +
      (r.meta && r.meta.sandboxWallet ? '<button type="button" data-room="sandbox"' + (r.busy ? ' disabled' : '') + '>测试钱包</button>' : '') +
      '</div>';
  }
  function tokenStakeControls(r) {
    const tokens = r.meta && r.meta.tokens ? ["LGNS", "DAI", "AiLGNS"].filter(sym => r.meta.tokens[sym]) : ["LGNS", "DAI", "AiLGNS"];
    const presets = stakePresets(r.token);
    const counts = (r.lobby && r.lobby.tierCounts) || {};
    const curCap = normalizeDigits(r.collateral);
    return '<div class="ddz-l-row"><span class="ddz-l-lbl">币种</span><div class="ddz-pills">' +
      tokens.map(sym => '<button type="button" class="ddz-pill' + (r.token === sym ? ' active' : '') + '" data-room="set-token" data-val="' + sym + '"' + (r.busy ? ' disabled' : '') + '>' + sym + '</button>').join("") +
      '</div></div>' +
      '<div class="ddz-l-row"><span class="ddz-l-lbl">本金</span><div class="ddz-stake-wrap">' +
      presets.map(v => {
        const w = counts[r.token + ":" + v] || 0;
        return '<button type="button" class="ddz-chip' + (curCap === v ? ' active' : '') + '" data-room="set-cap" data-val="' + v + '"' + (r.busy ? ' disabled' : '') + '>' +
          v + (w > 0 ? '<em class="ddz-chip-q">' + w + '等</em>' : '') + '</button>';
      }).join("") +
      '<input class="ddz-stake-in" aria-label="自定义每人本金" data-room-collateral inputmode="numeric" maxlength="12" placeholder="自填" value="' + esc(r.collateral) + '">' +
      '</div></div>';
  }
  function hallCard(r) {
    if (r.serverOffline) {
      return '<div class="ddz-lobby-wrap"><div class="ddz-lobby-card ddz-offline-card">' +
        '<h3>🃏 欢乐不洗牌斗地主 · 实战与模拟体验</h3>' +
        '<p>想先熟悉规则和手感？点下方「免费模拟体验桌」免钱包秒开局；想赢真币可直达 Anubis 实战大厅。</p>' +
        '<div class="ddz-wait-actions" style="justify-content:center">' +
        button("start-demo", "🎮 免费模拟体验桌（免钱包）", "ddz-demo-action", false) +
        '<a class="ddz-main-action ddz-link-btn" href="https://ddz.ailgnsotc.cc/">⚡ 进入 Anubis 实战大厅</a>' +
        '</div></div></div>';
    }
    if (!r.meta) {
      return '<div class="ddz-lobby-wrap"><div class="ddz-lobby-card ddz-offline-card">' +
        '<p>⏳ 正在连接 Anubis 实战大厅…</p>' +
        '<div class="ddz-wait-actions" style="justify-content:center;margin-top:8px">' +
        button("start-demo", "🎮 先玩免费模拟体验桌", "ddz-demo-action", false) +
        '</div></div></div>';
    }
    const anubis = isAnubis(r);
    const cap = normalizeDigits(r.collateral) || defaultStakeFor(r.token);
    const lowBal = !hasEnoughBalance(r);
    const headHtml = '<div class="ddz-hall-head">' +
      '<div class="ddz-hall-nav">' +
      '<div class="ddz-pills ddz-hall-tabs">' +
      '<button type="button" class="ddz-pill' + (r.hallTab === 'match' ? ' active' : '') + '" data-room="set-tab" data-val="match"' + (r.busy ? ' disabled' : '') + '>⚡ 自动匹配大厅</button>' +
      '<button type="button" class="ddz-pill' + (r.hallTab === 'private' ? ' active' : '') + '" data-room="set-tab" data-val="private"' + (r.busy ? ' disabled' : '') + '>🏠 自建/房号</button>' +
      '</div>' +
      '<button type="button" class="ddz-demo-pill" data-room="start-demo"' + (r.busy ? ' disabled' : '') + '>🎮 模拟体验桌</button>' +
      '</div>' + walletBarHtml(r) + '</div>';

    let bodyHtml = "";
    if (r.hallTab === "match") {
      const tables = (r.lobby && Array.isArray(r.lobby.waitingTables)) ? r.lobby.waitingTables : [];
      const tableRows = tables.length
        ? tables.map(tb => {
            const need = tb.maxSeats - tb.seats;
            const label = esc((tb.collateralDisplay || "") + " " + (tb.token || ""));
            return '<div class="ddz-tbl-item">' +
              '<div class="ddz-tbl-info"><b>#' + esc(tb.roomCode) + '</b><span class="ddz-tbl-tok">' + label + '</span>' +
              '<span class="ddz-tbl-seats' + (need === 1 ? ' hot' : '') + '">' + tb.seats + '/3 人 · 差' + need + '人</span></div>' +
              '<button type="button" class="ddz-tbl-go" data-room="join-code" data-code="' + esc(tb.roomCode) + '"' + (r.busy ? ' disabled' : '') + '>⚡ 入座</button></div>';
          }).join("")
        : '<div class="ddz-tbl-empty">当前暂无等开牌桌<br>点左侧「一键自动匹配」立即开桌，牌友进来自动配对！</div>';
      const matchBtnText = r.busy ? "处理中…"
        : (!r.walletAddress ? "🔗 连钱包并自动匹配（" + esc(cap) + " " + esc(r.token) + "）"
          : "⚡ 一键自动匹配（" + esc(cap) + " " + esc(r.token) + " 场）");
      bodyHtml = '<div class="ddz-hall-grid">' +
        '<div class="ddz-hall-left">' +
        tokenStakeControls(r) +
        '<div class="ddz-l-meta">' + (anubis ? 'Anubis 链(6714) · 底分 ' + esc(baseText(r.token)) + ' · 托管 ' + esc(window.AIL.short(r.meta.escrow)) + ' · 赢家费 2%' : '测试链 31337') + '</div>' +
        (lowBal ? '<div class="ddz-l-warn">⚠️ 当前 ' + esc(r.token) + ' 余额不足 ' + esc(cap) + '，可切换币种或调低本金。</div>' : '') +
        '<div class="ddz-hall-cta">' + button("match", matchBtnText, "ddz-main-action", r.busy) + '</div>' +
        '</div>' +
        '<div class="ddz-hall-right">' +
        '<div class="ddz-tbl-head"><span>🔥 实时等开牌桌（' + tables.length + '）</span>' +
        '<button type="button" class="ddz-mini-btn" data-room="refresh-lobby">刷新</button></div>' +
        '<div class="ddz-tbl-list">' + tableRows + '</div>' +
        '</div></div>';
    } else {
      const createText = r.busy ? "处理中…"
        : (!r.walletAddress ? "🔗 连钱包并建私人房" : "🏠 创建私人好友房（" + esc(cap) + " " + esc(r.token) + "）");
      bodyHtml = '<div class="ddz-private-box">' +
        tokenStakeControls(r) +
        '<div class="ddz-l-meta">' + (anubis ? '私人好友房不会出现在公共大厅，生成 3 位房号发给好友即可进房 · 底分 ' + esc(baseText(r.token)) : '测试链 31337') + '</div>' +
        (lowBal ? '<div class="ddz-l-warn">⚠️ 当前 ' + esc(r.token) + ' 余额不足 ' + esc(cap) + '，请先充值或切换币种。</div>' : '') +
        '<form class="ddz-l-actions" data-room-form>' +
        button("create", createText, "ddz-main-action", r.busy) +
        '<div class="ddz-l-join"><input aria-label="房号" data-room-id-input inputmode="numeric" size="8" maxlength="24" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="输3位房号" value="' + esc(r.draft) + '">' +
        '<button type="submit" class="ddz-alt-action" data-room="join"' + (r.busy ? ' disabled' : '') + '>加入房间</button></div></form>' +
        '</div>';
    }
    const noteHtml = r.note ? '<div class="ddz-l-note" role="status">' + esc(r.note) + '</div>' : "";
    return '<div class="ddz-lobby-wrap"><div class="ddz-lobby-card">' + headHtml + bodyHtml + noteHtml + '</div></div>';
  }

  function waitingOverlay(r) {
    const state = r.state, f = state && state.funding;
    const isPub = Boolean(state && state.isPublic);
    const code = inviteCode(r);
    const seats = state ? state.seats : 1;
    const mySeat = state ? state.seat : 0;
    const amt = f ? esc(shortBal(wallet.format(f.collateral, f.decimals))) + " " + esc(f.token) : "";
    const base = f ? esc(shortBal(wallet.format(f.base, f.decimals))) + " " + esc(f.token) : "";
    const slots = [0, 1, 2].map(i => {
      const filled = i < seats;
      const isMe = i === mySeat;
      const addr = f && f.wallets && f.wallets[i] ? esc(window.AIL.short(f.wallets[i])) : "";
      return '<div class="ddz-slot' + (filled ? ' on' : '') + (isMe ? ' me' : '') + '">' +
        '<b>' + (i + 1) + '号位' + (isMe ? '（你）' : '') + '</b>' +
        '<span>' + (filled ? '✅ 已入座' : '⏳ 匹配中…') + '</span>' +
        (addr ? '<small>' + addr + '</small>' : '') + '</div>';
    }).join("");
    const noteHtml = r.note ? '<div class="ddz-l-note" role="status">' + esc(r.note) + '</div>' : "";
    return '<div class="ddz-lobby-wrap"><div class="ddz-lobby-card ddz-wait-card">' +
      '<div class="ddz-wait-head">' +
      '<h3>' + (isPub ? '🔍 正在大厅自动匹配…' : '🏠 私人好友房 #' + esc(code)) + '</h3>' +
      '<span class="ddz-wait-pill">房号 #' + esc(code) + ' · ' + seats + '/3 人</span></div>' +
      (f ? '<div class="ddz-wait-terms">本场 <b>' + amt + '</b> · 底分 ' + base + ' · 满 3 人自动进入链上充值锁资开局</div>' : '') +
      '<div class="ddz-slot-row">' + slots + '</div>' +
      '<div class="ddz-wait-actions">' +
      button("copy", "📋 复制房号 #" + esc(code) + " 邀好友", "ddz-hint-action", false) +
      button("leave", r.busy ? "退出中…" : "✖ 取消匹配 / 回大厅", "ddz-alt-action", r.busy) +
      '</div>' + noteHtml + '</div></div>';
  }

  function fundingOverlay(r) {
    const state = r.state, f = state && state.funding;
    if (!f) return "";
    const anubis = f.chainId === 6714 || isAnubis(r);
    const amt = value => esc(shortBal(wallet.format(value, f.decimals))) + " " + esc(f.token);
    const seats = f.wallets || [], seat = state.seat;
    const matched = wallet.equalAddress(r.walletAddress, seats[seat]);
    const mineLocked = (f.fundedMask & (1 << seat)) !== 0;
    const fundedCount = [0, 1, 2].filter(i => (f.fundedMask & (1 << i)) !== 0).length;
    const opening = f.status === "opening";
    const slots = [0, 1, 2].map(i => {
      const locked = (f.fundedMask & (1 << i)) !== 0;
      const isMe = i === seat;
      const addr = seats[i] ? esc(window.AIL.short(seats[i])) : "";
      return '<div class="ddz-slot' + (locked ? ' on' : '') + (isMe ? ' me' : '') + '">' +
        '<b>' + (i + 1) + '号位' + (isMe ? '（你）' : '') + '</b>' +
        '<span>' + (locked ? '🔒 已锁定' : (opening ? '⏳ 开托管中' : '💰 待充值')) + '</span>' +
        (addr ? '<small>' + addr + '</small>' : '') + '</div>';
    }).join("");
    let actHtml = "";
    if (opening) {
      actHtml = '<div class="ddz-fund-wait">⏳ 3 人配对成功，正在 Anubis 链创建本局托管合约（约 3 秒）…</div>' +
        button("sync", "🔄 核对链上状态", "ddz-alt-action", r.busy);
    } else if (!mineLocked) {
      actHtml = matched
        ? button("fund", r.busy ? "链上确认中…" : "🔒 授权并充值锁定 " + amt(f.collateral), "ddz-main-action", r.busy)
        : button("wallet", "🔗 连接入座钱包后充值", "ddz-main-action", r.busy);
      actHtml += button("sync", "🔄 核对链上", "ddz-alt-action", r.busy);
    } else {
      actHtml = '<div class="ddz-fund-wait">✅ 你已完成充值锁定（' + fundedCount + '/3），全员锁定后自动发牌！</div>' +
        button("sync", "🔄 刷新状态", "ddz-alt-action", r.busy);
    }
    const deadlineText = f.deadline ? " · 到期 " + esc(new Date(f.deadline * 1000).toLocaleTimeString()) : "";
    const details = '<details class="ddz-fund-det"><summary>查看托管合约与本席地址</summary>' +
      '本席 ' + explorerAddr(anubis, seats[seat] || "") +
      ' · 代币 ' + explorerAddr(anubis, f.tokenAddress) +
      ' · 托管 ' + explorerAddr(anubis, f.escrow) + '</details>';
    const errMsg = r.note || f.error;
    return '<div class="ddz-lobby-wrap"><div class="ddz-lobby-card ddz-wait-card" data-room-funding data-funding-status="' + esc(f.status) + '">' +
      '<div class="ddz-wait-head"><h3>' + (opening ? '⏳ 正在开启链上托管…' : '💰 3人已配对！充值锁定本金') + '</h3>' +
      '<span class="ddz-wait-pill">已锁定 ' + fundedCount + '/3</span></div>' +
      '<div class="ddz-wait-terms">每人充值锁定 <b>' + amt(f.collateral) + '</b> · 底分 ' + amt(f.base) + ' · 赢家净收益手续费 2%' + deadlineText + '<br>未满 3 人锁定超时自动原路退回，0 手续费。</div>' +
      '<div class="ddz-slot-row">' + slots + '</div>' +
      '<div class="ddz-wait-actions">' + actHtml + '</div>' +
      (errMsg ? '<div class="ddz-l-note" role="status">' + esc(errMsg) + '</div>' : '') +
      details + '</div></div>';
  }

  function demoResultOverlay(r) {
    const state = r.state, d = r.demo;
    const landlordWon = state.winner === state.landlord;
    const myWon = (0 === state.landlord) === landlordWon;
    const title = myWon ? "🏆 模拟获胜" : "💥 模拟惜败";
    const sub = (landlordWon ? "👑 地主获胜" : "🌾 农民获胜") + " · 🔥 ×" + esc(state.multiplier) +
      (state.bombsPlayed ? " · 💣 " + state.bombsPlayed + " 炸" : "");
    let extra = "";
    if (state.spring) {
      extra += '<div class="ddz-spring-pill">' + (state.spring === "spring" ? "🌸 春天触发 · 翻倍 ×2" : "⚡ 反春天触发 · 翻倍 ×2") + "</div>";
    }
    const deltas = (d && d.roundDelta) || [0, 0, 0];
    const rowsHtml = "<ul>" + deltas.map((v, i) => {
      const cls = v > 0 ? "gain" : "loss";
      const roleTag = state.landlord !== null ? (i === state.landlord ? " · 地主" : " · 农民") : "";
      const sign = v > 0 ? "+" : "";
      return "<li><span>" + player(i, true) + (i === 0 ? "（你）" : "") + roleTag + "</span>" +
        '<b class="' + cls + '">' + sign + v + " 模拟豆</b></li>";
    }).join("") + "</ul>" +
      '<div class="ddz-l-meta">当前模拟豆余额 <b>' + esc(d ? d.beans : 1000) + ' 豆</b> · 纯体验不扣真币（用完自动免费补满）</div>';
    const goReal = r.serverOffline
      ? '<a class="ddz-main-action ddz-link-btn" href="https://ddz.ailgnsotc.cc/">⚡ 去真币实战大厅</a>'
      : button("exit-demo", "⚡ 去真币大厅实战", "ddz-alt-action", false);
    return '<div class="ddz-result"><section class="ddz-receipt">' +
      '<small>🎮 免费模拟体验桌结算 · 虚拟模拟豆</small>' +
      "<h3>" + title + "</h3>" + extra + "<p>" + sub + "</p>" +
      rowsHtml +
      '<div class="ddz-wait-actions" style="margin-top:10px">' +
      button("demo-again", "🔄 再玩一局模拟", "ddz-main-action", false) + goReal + "</div>" +
      "</section></div>";
  }

  function resultOverlay(r) {
    if (r.demo) return demoResultOverlay(r);
    const state = r.state, f = state && state.funding;
    const anubis = Boolean((f && f.chainId === 6714) || isAnubis(r));
    const cancelled = state.phase === "cancelled";
    const amt = value => esc(shortBal(wallet.format(value, f.decimals))) + " " + esc(f.token);
    let title = "", sub = "", rowsHtml = "", extra = "";
    if (cancelled) {
      title = "本局已取消";
      sub = f && f.status === "refunded" ? "✅ 已锁定的本金已原路全额退回" : "正在核对退款状态…";
    } else {
      const landlordWon = state.winner === state.landlord;
      const myWon = (state.seat === state.landlord) === landlordWon;
      title = myWon ? "🏆 胜利" : "💥 惜败";
      sub = (landlordWon ? "👑 地主获胜" : "🌾 农民获胜") + " · 🔥 ×" + esc(state.multiplier) +
        (state.bombsPlayed ? " · 💣 " + state.bombsPlayed + " 炸" : "");
      if (state.spring) {
        extra += '<div class="ddz-spring-pill">' + (state.spring === "spring" ? "🌸 春天触发 · 翻倍 ×2" : "⚡ 反春天触发 · 翻倍 ×2") + "</div>";
      }
    }
    if (f && f.receipt && Array.isArray(f.receipt.payouts)) {
      const cap = BigInt(f.collateral);
      rowsHtml = "<ul>" + f.receipt.payouts.map((v, i) => {
        const val = BigInt(v);
        const diff = val - cap;
        const cls = diff > 0n ? "gain" : "loss";
        const roleTag = !cancelled && state.landlord !== null ? (i === state.landlord ? " · 地主" : " · 农民") : "";
        return "<li><span>" + player(i) + (i === state.seat ? "（你）" : "") + roleTag + "</span>" +
          '<b class="' + cls + '">到账 ' + amt(v) + "</b></li>";
      }).join("") + "</ul>" +
      '<div class="ddz-l-meta">运营手续费 ' + amt(f.receipt.fee) +
      (f.txHash && /^0x[0-9a-f]{64}$/i.test(f.txHash) ? " · 交易 " + explorerTx(anubis, f.txHash) : "") + "</div>";
    } else if (f) {
      rowsHtml = '<div class="ddz-fund-wait">⏳ 正在链上自动派彩结算中…</div>';
    }
    const settling = Boolean(f && !["settled", "refunded", "expired"].includes(f.status));
    const btns = settling
      ? button("sync", "🔄 核对链上派彩", "ddz-main-action", r.busy)
      : button("rematch", "⚡ 再匹配一局", "ddz-main-action", r.busy) + button("lobby", "🏠 返回大厅", "ddz-alt-action", r.busy);
    return '<div class="ddz-result"><section class="ddz-receipt">' +
      '<small>' + (anubis ? "Anubis 链上实时结算" : "本局结算") + "</small>" +
      "<h3>" + title + "</h3>" + extra + "<p>" + sub + "</p>" +
      rowsHtml +
      (f && f.error ? '<div class="ddz-l-note" role="status">' + esc(f.error) + "</div>" : "") +
      '<div class="ddz-wait-actions" style="margin-top:10px">' + btns + "</div>" +
      "</section></div>";
  }

  function render(r) {
    if (active !== r || !isDdzHash()) return;
    if (r.view.syncViewportMetrics) r.view.syncViewportMetrics();
    const state = r.state, phase = state ? state.phase : "lobby";
    const ownTurn = state && state.seat === state.turn;
    const card = (c, hand, bombs) => r.view.card(c, hand, r.selection, bombs);
    let settings = "", info = "", seats = "", center = "", dock = "", status = "", statusHtml = "", trickClass = "", shake = false;
    let overlay = "";

    const isDemo = Boolean(r.demo);
    if (isDemo) {
      settings = '<span class="ddz-demo-tag">🎮 模拟桌 · 🫘 ' + esc(r.demo.beans) + '豆</span>' +
        '<button type="button" class="ddz-sound ddz-exit-demo" data-room="exit-demo">⚡ 真币大厅</button>';
    } else if (r.credentials && state) {
      settings = '<span class="ddz-top-code">房号 <b data-room-id>' + esc(inviteCode(r)) + '</b></span>' +
        '<button type="button" data-room="copy">复制</button>';
    } else if (r.lobby) {
      settings = '<span class="ddz-online-pill">🟢 在线 ' + esc(r.lobby.onlinePlayers || 0) + ' 人 · ' + esc(r.lobby.activeTables || 0) + ' 桌热战</span>';
    }
    settings += (r.view.layoutButton ? r.view.layoutButton() : "") +
      (r.view.fullscreenButton ? r.view.fullscreenButton() : "") +
      '<button type="button" class="ddz-sound" data-room="bgm" aria-pressed="' + (sound.bgmEnabled && sound.bgmEnabled()) + '">' + (sound.bgmEnabled && sound.bgmEnabled() ? "🎵 音乐开" : "🎵 音乐") + "</button>";
    if (state && state.landlord !== null && phase === "playing") {
      settings += '<button type="button" class="ddz-sound" data-room="tracker" aria-pressed="' + r.showTracker + '">📊 记牌器</button>';
    }

    if (!state && !r.credentials && !isDemo) {
      overlay = hallCard(r);
    } else if (!state) {
      overlay = '<div class="ddz-lobby-wrap"><div class="ddz-lobby-card ddz-offline-card"><p>⏳ 正在恢复座位…</p>' +
        button("lobby", "返回大厅", "ddz-alt-action", false) + "</div></div>";
    } else if (phase === "waiting") {
      overlay = waitingOverlay(r);
    } else if (phase === "funding") {
      overlay = fundingOverlay(r);
    } else if (phase === "cancelled") {
      overlay = resultOverlay(r);
    } else {
      const bidding = phase === "bidding", playing = phase === "playing", finished = phase === "finished";
      function otherSeat(offset, side) {
        const seat = (state.seat + offset) % 3;
        const role = bidding ? "待叫地主" : seat === state.landlord
          ? '<span class="ddz-role landlord">👑 地主</span>' : '<span class="ddz-role farmer">🌾 农民</span>';
        const cnt = state.counts[seat];
        const alarm = !bidding && !finished && cnt > 0 && cnt <= 2;
        const alarmTag = alarm ? '<span class="ddz-alarm-badge">🚨 ' + (cnt === 1 ? "报单" : "报双") + "</span>" : "";
        const autoTag = state.autoSeats && state.autoSeats[seat] ? '<span class="ddz-dbl-badge auto">🤖 超时托管</span>' : "";
        const dblTags = (!bidding && r.view.doubleBadgesHtml ? r.view.doubleBadgesHtml(state.doubles, seat, seat === state.landlord, state.openHand) : "") +
          (autoTag ? '<div class="ddz-seat-tags">' + autoTag + "</div>" : "");
        const fan = !bidding && !finished && state.openHand && seat === state.landlord && state.landlordHand && r.view.openFanHtml
          ? r.view.openFanHtml(state.landlordHand) : "";
        return '<div class="ddz-seat ' + side + (seat === state.turn ? " current" : "") + (alarm ? " alarm" : "") + '"><strong>' + player(seat, isDemo) +
          "</strong><span>" + role + " <b>" + cnt + "</b> 张" + alarmTag + "</span>" + dblTags + fan + "</div>";
      }
      const bottom = state.bottom.map(c => card(c, false)).join("");
      const heat = r.view.multHeat ? r.view.multHeat(state.multiplier) : "";
      info = '<div class="ddz-info"><div class="ddz-kitty"><small>底牌</small><div class="ddz-bottom ' +
        (bidding ? "hidden-cards" : "") + '">' + (bottom || "<i></i><i></i><i></i>") +
        '</div></div><div class="ddz-mult" data-heat="' + heat + '"><small>倍数</small><b>×' + esc(state.multiplier) + "</b></div></div>";
      seats = '<div class="ddz-seats">' + otherSeat(1, "left") + otherSeat(2, "right") + "</div>";
      const played = state.display;
      const showPlayed = Boolean(played && (state.last || finished));
      const fresh = Boolean(r.freshPlay);
      r.freshPlay = false;
      const springVfx = finished && state.spring
        ? '<div class="ddz-vfx spring">' + (state.spring === "spring" ? "🌸 春天！翻倍 ×2" : "⚡ 反春天！翻倍 ×2") + "</div>"
        : "";
      if (showPlayed) {
        const isRocket = played.move.name === "王炸";
        const isBurst = played.move.name === "炸弹" || isRocket;
        const isCombo = ["顺子", "连对", "飞机", "飞机带单", "飞机带对", "四带二", "四带两对"].includes(played.move.name);
        trickClass = (isRocket ? " rocket" : isBurst ? " burst" : isCombo ? " combo" : "") + (fresh ? " just-played" : "");
        shake = (isBurst && fresh) || Boolean(finished && state.spring);
        const bombLabel = isRocket ? "🚀 王炸！×2" : (state.bombsPlayed >= 2 ? "🔥 " + state.bombsPlayed + "连炸！×2" : "💣 炸弹！×2");
        const vfx = springVfx || (isBurst && fresh
          ? '<img class="ddz-blast" src="/images/ddz/bomb.webp" alt=""><div class="ddz-vfx' + (isRocket ? " rocket" : "") + '">' + bombLabel + "</div>"
          : "");
        center = vfx + "<strong>" + player(played.who, isDemo) + " · " + esc(played.move.name) +
          '</strong><div class="ddz-played" style="--count:' + played.cards.length + '">' +
          played.cards.map(c => card(c, false)).join("") + "</div>";
      } else if (springVfx) {
        center = springVfx;
        shake = true;
      }
      const clockHtml = !finished && typeof state.turnLeft === "number"
        ? '<span class="ddz-clock' + (state.turnLeft <= 8 ? " urgent" : "") + '">⏱ ' + state.turnLeft + "s</span>"
        : "";
      status = finished ? (state.winner === state.landlord ? "👑 地主获胜" : "🌾 农民获胜")
        : (ownTurn ? "轮到你" : "等待 " + player(state.turn, isDemo)) + (bidding ? "叫地主" : state.last ? "压牌" : "领出");
      statusHtml = esc(status) + clockHtml;
      const hand = state.hand.slice().sort((a, b) => b - a);
      const bombs = r.view.bombInfo ? r.view.bombInfo(hand) : {set: new Set(), count: 0};
      const canBomb = playing && ownTurn && !r.busy && r.view.pickBomb && r.view.pickBomb(state.hand, state.last).length > 0;
      const role = bidding ? "" : state.seat === state.landlord
        ? ' <span class="ddz-role landlord">👑 地主</span>' : ' <span class="ddz-role farmer">🌾 农民</span>';
      const myAuto = state.autoSeats && state.autoSeats[state.seat] ? '<span class="ddz-dbl-badge auto">🤖 超时托管中</span>' : "";
      const myDbl = (!bidding && r.view.doubleBadgesHtml ? r.view.doubleBadgesHtml(state.doubles, state.seat, state.seat === state.landlord, state.openHand) : "") + myAuto;
      dock = '<div class="ddz-self"><strong><i></i>你 · ' + player(state.seat, false) + role + "</strong><span>" + hand.length +
        ' 张手牌</span><span class="ddz-bomb-pill">💣 炸弹 ' + bombs.count + " 手</span>" + myDbl + '</div><div class="ddz-hand" style="--count:' + Math.max(1, hand.length) + '">' +
        hand.map(c => card(c, true, bombs.set)).join("") + "</div>";
      const blocked = !ownTurn || r.busy;
      let controls = "";
      if (bidding) controls = button("give", "不叫", "ddz-alt-action", blocked) + button("take", "叫地主", "ddz-main-action", blocked);
      else if (playing) {
        const preLead = Array.isArray(state.played) && state.played.length === 0;
        let boost = "";
        if (state.canDouble) {
          boost += button("dbl-2", "⚡ 加倍 ×2", "ddz-hint-action", r.busy) + button("dbl-4", "🔥 超倍 ×4", "ddz-super-action", r.busy);
        }
        if (preLead && state.seat === state.landlord && !state.openHand) {
          boost += button("openhand", "👁 明牌 ×2", "ddz-open-action", r.busy);
        }
        controls = boost + button("hint", "提示", "ddz-hint-action", blocked) + button("bomb", "💣 选炸弹", "ddz-bomb-action", !canBomb) + button("pass", "不出", "ddz-alt-action", blocked || !state.last) + button("play", "出牌", "ddz-main-action", blocked);
      }
      if (controls) dock += '<div class="ddz-controls">' + controls + "</div>";
      if (finished) overlay = resultOverlay(r);
    }

    const tracker = r.showTracker && state && state.landlord !== null && phase === "playing" && r.view.trackerHtml
      ? r.view.trackerHtml(state.hand, state.played || []) : "";
    const landTip = r.view.landTipHtml ? r.view.landTipHtml() : "";
    const layoutCls = r.view.layoutClasses ? r.view.layoutClasses() : "";
    const topSub = isDemo ? "🎮 免费模拟体验桌 · 免钱包零资金 · 仅供试玩" : "Anubis 链真币实战 · 自动匹配大厅";
    const topTag = isDemo ? '<span class="ddz-bomb-tag ddz-demo-chip">🎮 模拟体验</span>' : '<span class="ddz-bomb-tag">🔥 全炸弹实战</span>';
    const app = document.getElementById("app");
    app.innerHTML = '<section class="ddz-table' + layoutCls + (shake ? " ddz-shake" : "") + '" data-phase="' + phase + '" data-seat="' + (state ? state.seat : "") +
      '"' + (isDemo ? ' data-demo="1"' : '') + '><header class="ddz-top"><div class="ddz-name"><div><small>' + topSub + '</small><div class="ddz-title-row"><h2>欢乐不洗牌斗地主</h2>' + topTag + '</div></div></div>' +
      '<div class="ddz-settings">' + settings + "</div></header>" + landTip + tracker + '<div class="ddz-stage">' + overlay + info + seats +
      (overlay ? "" : '<div class="ddz-trick' + trickClass + '">' + center + '<span class="ddz-status" role="status" data-room-status>' + (statusHtml || esc(status)) + "</span></div>") + "</div>" +
      (dock ? '<section class="ddz-dock">' + dock + "</section>" : "") +
      (r.note && !overlay ? '<footer class="ddz-foot" role="status">' + esc(r.note) +
        (r.credentials && !isDemo ? ' <button type="button" data-room="refresh">刷新</button>' : "") + "</footer>" : "") + "</section>";
    const table = app.firstElementChild;
    if (r.view.syncBodyLock) r.view.syncBodyLock();
    if (state && phase === "playing" && ownTurn && !r.busy) r.view.bindHandDrag(table.querySelector(".ddz-hand"), r.selection);
    table.onclick = e => onClick(r, e);
    table.oninput = e => {
      if (e.target.hasAttribute("data-room-collateral")) r.collateral = e.target.value;
      if (e.target.hasAttribute("data-room-id-input")) r.draft = e.target.value;
    };
    const form = table.querySelector("[data-room-form]");
    if (form) {
      form.onsubmit = e => { e.preventDefault(); enter(r, "join", r.draft); };
    }
  }

  async function request(r, path, body, secret) {
    const controller = new AbortController();
    r.requests.add(controller);
    const timeout = setTimeout(() => controller.abort(), path.endsWith("/sync") ? 30000 : 8000);
    const headers = {Accept: "application/json"};
    if (secret) headers.Authorization = "Bearer " + secret;
    if (body !== null && body !== undefined) headers["Content-Type"] = "application/json";
    try {
      const response = await fetch(path, {
        method: body !== null && body !== undefined ? "POST" : "GET",
        headers, body: body !== null && body !== undefined ? JSON.stringify(body) : undefined,
        cache: "no-store", credentials: "omit", redirect: "error", signal: controller.signal
      });
      if (!response.headers.get("content-type") || !response.headers.get("content-type").includes("application/json")) throw new Error("大厅服务未响应。");
      const data = await response.json();
      if (!response.ok) {
        const e = new Error(data.error || "请求失败。");
        e.status = response.status;
        throw e;
      }
      return data;
    } catch (e) {
      if (e.status) throw e;
      throw new Error("大厅服务连接失败，请重试。");
    } finally { clearTimeout(timeout); r.requests.delete(controller); }
  }

  function applyState(r, next) {
    const previous = r.state;
    if (previous && next.revision < previous.revision) return;
    if (previous && next.revision === previous.revision) {
      if (previous.turnLeft !== next.turnLeft) {
        r.state.turnLeft = next.turnLeft;
        const clock = document.querySelector("[data-room-status] .ddz-clock");
        if (clock && typeof next.turnLeft === "number") {
          clock.textContent = "⏱ " + next.turnLeft + "s";
          clock.classList.toggle("urgent", next.turnLeft <= 8);
        }
      }
      return;
    }
    r.state = next;
    r.selection.clear();
    if (previous && previous.phase === "waiting" && next.phase === "funding") {
      sound.play("turn");
    }
    if (previous && next.doubles) {
      for (let i = 0; i < 3; i++) {
        if (next.doubles[i] > ((previous.doubles && previous.doubles[i]) || 0)) {
          const f = next.doubles[i];
          if (f === 4) { sound.play("superdouble"); sound.say("超级加倍", (i - next.seat + 3) % 3); }
          else if (f === 2) { sound.play("double"); sound.say("加倍", (i - next.seat + 3) % 3); }
        }
      }
    }
    if (previous && next.openHand && !previous.openHand) {
      sound.play("openhand");
      sound.say("明牌", (next.landlord - next.seat + 3) % 3);
    }
    if (previous && next.display && (!previous.display || JSON.stringify(previous.display) !== JSON.stringify(next.display))) {
      r.freshPlay = true;
      const move = next.display;
      const isCombo = ["顺子", "连对", "飞机", "飞机带单", "飞机带对", "四带二", "四带两对"].includes(move.move.name);
      const cue = move.move.name === "炸弹" ? "bomb" : move.move.name === "王炸" ? "rocket" : isCombo ? "combo" : "play";
      const rel = (move.who - next.seat + 3) % 3;
      sound.play(cue);
      sound.say(window.DdzPlayCall(move.cards, move.move), rel);
      const rem = next.counts && next.counts[move.who];
      if (rem === 1 || rem === 2) {
        sound.play("alarm", 0.25);
        sound.say(rem === 1 ? "我就剩一张牌了" : "我就剩两张牌了", rel);
      }
    }
    if (previous && !previous.spring && next.spring) {
      sound.play("spring", 0.15);
      sound.say(next.spring === "spring" ? "春天" : "反春天", 0);
    }
    render(r);
  }

  // ===== 免费模拟体验桌（免钱包 · 不洗牌高炸弹 · 智能 AI 对手 · 虚拟模拟豆） =====
  const DEMO_BEANS_KEY = "ail.ddz.demo.beans";
  function loadDemoBeans() {
    try {
      const n = Number(sessionStorage.getItem(DEMO_BEANS_KEY));
      if (Number.isFinite(n) && n > 0) return Math.round(n);
    } catch (_) {}
    return 1000;
  }
  function saveDemoBeans(n) {
    try { sessionStorage.setItem(DEMO_BEANS_KEY, String(n)); } catch (_) {}
  }
  function demoToState(r) {
    const d = r.demo, g = d.game;
    const ph = g.winner !== null ? "finished" : (g.landlord === null ? "bidding" : "playing");
    return {
      revision: d.revision,
      phase: ph,
      seat: 0,
      seats: 3,
      turn: g.turn,
      landlord: g.landlord,
      winner: g.winner,
      hand: g.hands[0].slice(),
      counts: g.hands.map(h => h.length),
      bottom: g.landlord === null ? [] : g.bottom.slice(),
      last: g.last,
      display: g.display || null,
      played: g.played.slice(),
      multiplier: String(g.mult || 1n),
      bombsPlayed: g.bombsPlayed || 0,
      doubles: (g.doubles || [0, 0, 0]).slice(),
      canDouble: ph === "playing" && g.played.length === 0 && (!g.doubles || g.doubles[0] === 0),
      openHand: Boolean(g.openHand),
      landlordHand: g.openHand && g.landlord !== null ? g.hands[g.landlord].slice() : null,
      spring: g.spring || null,
      autoSeats: [false, false, false],
      isDemo: true
    };
  }
  function demoAiBidScore(r, hand) {
    const E = window.DdzEngine;
    const bi = r.view.bombInfo ? r.view.bombInfo(hand) : {count: 0};
    let s = bi.count * 5;
    for (const c of hand) {
      const rk = E.rank(c);
      if (rk >= 13) s += 3;
      else if (rk === 12) s += 2;
      else if (rk === 11) s += 1;
    }
    return s;
  }
  function demoAiDoubles(r) {
    const d = r.demo;
    if (!d || d.aiDoubled) return;
    d.aiDoubled = true;
    const g = d.game;
    for (const seat of [1, 2]) {
      const bi = r.view.bombInfo ? r.view.bombInfo(g.hands[seat]) : {count: 0};
      const factor = bi.count >= 4 ? 4 : bi.count >= 2 ? 2 : 1;
      window.DdzEngine.applyDouble(g, seat, factor);
    }
  }
  function demoSettle(r) {
    const d = r.demo, g = d.game;
    const multNum = Number(g.mult > 1000n ? 1000n : g.mult);
    const unit = Math.min(100, Math.max(10, multNum * 10));
    const landlordWon = g.winner === g.landlord;
    const delta = [0, 1, 2].map(i => {
      const isL = i === g.landlord;
      if (landlordWon) return isL ? unit * 2 : -unit;
      return isL ? -unit * 2 : unit;
    });
    d.roundDelta = delta;
    d.beans = Math.max(0, d.beans + delta[0]);
    saveDemoBeans(d.beans);
    const myWon = (0 === g.landlord) === landlordWon;
    sound.play(myWon ? "win" : "lose", 0.35);
  }
  function demoDeal(r, keepNote) {
    const d = r.demo;
    if (!d) return;
    clearTimeout(d.aiTimer);
    if (d.beans <= 0) {
      d.beans = 1000;
      saveDemoBeans(d.beans);
      keepNote = "模拟豆已免费补满 1000 豆，继续畅玩！";
    }
    const E = window.DdzEngine;
    const g = E.cutAndDeal(E.openingDeck());
    g.hands.forEach(h => h.sort((a, b) => a - b));
    g.turn = Math.floor(Math.random() * 3);
    d.game = g;
    d.bidsPassed = 0;
    d.aiDoubled = false;
    d.roundDelta = null;
    d.revision++;
    r.note = keepNote || "";
    r.state = null;
    applyState(r, demoToState(r));
    sound.play("turn");
    if (g.turn !== 0) demoScheduleAi(r);
  }
  function demoScheduleAi(r) {
    const d = r.demo;
    if (!d || active !== r) return;
    clearTimeout(d.aiTimer);
    const g = d.game;
    if (!g || g.winner !== null || g.turn === 0) return;
    const delay = g.landlord === null ? 680 : 820;
    d.aiTimer = setTimeout(() => {
      if (active !== r || !r.demo || r.demo !== d) return;
      const gNow = d.game;
      if (!gNow || gNow.winner !== null || gNow.turn === 0) return;
      const seat = gNow.turn;
      if (gNow.landlord === null) {
        const sc = demoAiBidScore(r, gNow.hands[seat]);
        const take = sc >= 11 || (d.bidsPassed === 2 && sc >= 7);
        if (take) {
          window.DdzEngine.assignLandlord(gNow, seat);
          sound.play("bid");
          sound.say("叫地主", seat);
          r.note = player(seat, true) + "：叫地主！";
          demoAiDoubles(r);
          d.revision++;
          applyState(r, demoToState(r));
          demoScheduleAi(r);
        } else {
          sound.play("pass");
          sound.say("不叫", seat);
          r.note = player(seat, true) + "：不叫";
          if (++d.bidsPassed === 3) {
            d.revision++;
            applyState(r, demoToState(r));
            d.aiTimer = setTimeout(() => {
              if (active === r && r.demo === d) demoDeal(r, "三家都不叫，已自动重新发牌！");
            }, 720);
          } else {
            gNow.turn = (seat + 1) % 3;
            d.revision++;
            applyState(r, demoToState(r));
            if (gNow.turn !== 0) demoScheduleAi(r);
          }
        }
        return;
      }
      const cards = window.DdzEngine.computerMove(gNow);
      if (!window.DdzEngine.applyMove(gNow, cards)) return;
      if (!cards.length) {
        sound.play("pass");
        sound.say("不出", seat);
        r.note = player(seat, true) + "：不出";
      } else {
        r.note = "";
      }
      if (gNow.winner !== null) demoSettle(r);
      d.revision++;
      applyState(r, demoToState(r));
      if (gNow.winner === null && gNow.turn !== 0) demoScheduleAi(r);
    }, delay);
  }
  function demoAction(r, action) {
    const d = r.demo;
    if (!d || !d.game) return;
    const g = d.game;
    if (action.type === "double") {
      if (!window.DdzEngine.applyDouble(g, 0, action.factor)) return;
      d.revision++;
      applyState(r, demoToState(r));
      return;
    }
    if (action.type === "open") {
      if (!window.DdzEngine.applyOpenHand(g, 0)) return;
      d.revision++;
      applyState(r, demoToState(r));
      return;
    }
    if (g.turn !== 0) return;
    if (action.type === "bid" && g.landlord === null) {
      if (action.take) {
        window.DdzEngine.assignLandlord(g, 0);
        sound.play("bid");
        sound.say("叫地主", 0);
        r.note = "你已成为地主，可选择加倍、明牌或直接出牌！";
        demoAiDoubles(r);
        d.revision++;
        applyState(r, demoToState(r));
      } else {
        sound.play("pass");
        sound.say("不叫", 0);
        r.note = "你选择了不叫";
        if (++d.bidsPassed === 3) {
          d.revision++;
          applyState(r, demoToState(r));
          d.aiTimer = setTimeout(() => {
            if (active === r && r.demo === d) demoDeal(r, "三家都不叫，已自动重新发牌！");
          }, 720);
        } else {
          g.turn = 1;
          d.revision++;
          applyState(r, demoToState(r));
          demoScheduleAi(r);
        }
      }
      return;
    }
    if (action.type === "play" && g.landlord !== null && g.winner === null) {
      const cards = action.cards || [];
      if (!window.DdzEngine.applyMove(g, cards)) {
        r.note = "请选可出的牌型，并压过上家。";
        render(r);
        return;
      }
      if (!cards.length) {
        sound.play("pass");
        sound.say("不出", 0);
        r.note = "你：不出";
      } else {
        r.note = "";
      }
      if (g.winner !== null) demoSettle(r);
      d.revision++;
      applyState(r, demoToState(r));
      if (g.winner === null && g.turn !== 0) demoScheduleAi(r);
    }
  }
  function demoStart(r) {
    if (r.busy || r.credentials) return;
    sound.unlock();
    clearTimeout(r.timer);
    r.demo = {
      game: null, revision: 0, bidsPassed: 0, aiDoubled: false,
      aiTimer: null, beans: loadDemoBeans(), roundDelta: null
    };
    demoDeal(r, "🎮 免费模拟体验桌已开局：免钱包不扣真币，尽情体验炸弹连发！");
  }
  function demoExit(r) {
    if (r.demo) {
      clearTimeout(r.demo.aiTimer);
      r.demo = null;
    }
    r.state = null;
    r.selection.clear();
    r.note = "";
    render(r);
    pollLobby(r);
  }

  function pollLater(r) {
    clearTimeout(r.timer);
    if (active !== r || r.demo) return;
    if (r.credentials) r.timer = setTimeout(() => poll(r), 850);
    else if (r.meta && !r.serverOffline) r.timer = setTimeout(() => pollLobby(r), 3000);
  }
  function clearSeat(r) {
    if (r.demo) { clearTimeout(r.demo.aiTimer); r.demo = null; }
    r.credentials = null; r.state = null; r.selection.clear(); save(null); clearTimeout(r.timer);
  }
  async function pollLobby(r) {
    if (active !== r || r.credentials || r.demo || r.readingLobby || r.serverOffline) return;
    r.readingLobby = true;
    try {
      const next = await request(r, "/lobby", null);
      if (active !== r || r.credentials) return;
      const changed = JSON.stringify(next) !== JSON.stringify(r.lobby);
      r.lobby = next;
      const focusedInput = document.activeElement && document.activeElement.tagName === "INPUT";
      if (changed && !focusedInput) render(r);
    } catch (_) { /* Keep existing lobby view on transient hiccup. */ }
    finally {
      r.readingLobby = false;
      pollLater(r);
    }
  }
  async function poll(r) {
    if (active !== r || !r.credentials || r.reading || r.busy) return;
    const credentials = r.credentials;
    r.reading = true;
    try {
      const state = await request(r, "/rooms/" + credentials.roomId, null, credentials.secret);
      if (active !== r || credentials !== r.credentials) return;
      if (r.offline) { r.offline = false; r.note = ""; render(r); }
      applyState(r, state);
    } catch (e) {
      if (active !== r || credentials !== r.credentials) return;
      if (e.status === 401 || e.status === 404) clearSeat(r);
      r.offline = true; r.note = e.message; render(r);
    } finally {
      r.reading = false;
      pollLater(r);
    }
  }

  // kind: "match" | "create" | "join"
  async function enter(r, kind, joinCode) {
    if (r.busy || r.credentials) return;
    let id = "";
    if (kind === "join") {
      id = normalizeDigits(joinCode !== undefined ? joinCode : r.draft).toLowerCase();
      r.draft = id;
      if (!roomCodePattern.test(id) && !roomIdPattern.test(id)) {
        r.note = "请输入 3 位数字房号。"; render(r); return;
      }
    }
    sound.unlock();
    if (!r.meta) { r.note = "大厅配置加载中，请稍候重试。"; render(r); return; }
    if (!r.walletAddress) {
      await connect(r, false);
      if (active !== r || !r.walletAddress) return;
    }
    const cap = normalizeDigits(r.collateral) || defaultStakeFor(r.token);
    if (kind !== "join") {
      r.collateral = cap;
      const min = r.token === "LGNS" ? 10n : 1n;
      if (!/^[1-9]\d{0,53}$/.test(cap) || BigInt(cap) < min) {
        r.note = "每人本金须为正整数，" + r.token + " 至少 " + min + "。"; render(r); return;
      }
      if (!hasEnoughBalance(r)) {
        r.note = "余额不足：当前 " + shortBal(r.walletBalance) + " " + r.token + "，本场需 " + cap + " " + r.token + "。请充值或切换币种。";
        render(r); return;
      }
    }
    r.busy = true; r.note = ""; render(r);
    try {
      const provider = r.provider;
      if (!provider) throw new Error(isAnubis(r) ? "请先连接 Anubis 钱包。" : "请先连接测试链钱包。");
      const who = await wallet.owner(provider, true, r.meta);
      if (active !== r) return;
      if (!wallet.equalAddress(who, r.walletAddress)) {
        r.walletAddress = who; r.walletBalance = ""; r.walletBalanceRaw = ""; refreshBalance(r);
      }
      const challengePayload = kind === "join"
        ? {roomId: id, address: who}
        : kind === "match"
          ? {match: true, token: r.token, collateral: cap, address: who}
          : {token: r.token, collateral: cap, address: who};
      const proof = await request(r, "/testchain/seat-challenge", challengePayload);
      const intent = kind === "join" ? "join " + id : kind;
      const terms = wallet.seatTerms(r.meta, proof, intent, who, kind === "join" ? null : r.token, kind === "join" ? null : cap);
      if (active !== r) return;
      r.note = "请在钱包中签名确认入座（本场 " + terms + "）…"; render(r);
      const signature = await wallet.signText(provider, proof.message, who);
      if (active !== r) return;
      const reqBody = kind === "join"
        ? {address: who, nonce: proof.nonce, signature}
        : {address: who, token: r.token, collateral: cap, nonce: proof.nonce, signature};
      const endpoint = kind === "match" ? "/rooms/match" : kind === "create" ? "/rooms" : "/rooms/" + id + "/join";
      r.note = kind === "match" ? "正在大厅自动匹配牌友…" : kind === "create" ? "正在创建私人房…" : "正在加入牌桌…";
      render(r);
      const data = await request(r, endpoint, reqBody);
      if (active !== r) return;
      r.credentials = {roomId: data.roomId, secret: data.secret};
      save(r.credentials); r.offline = false; r.note = "";
      applyState(r, data.state);
    } catch (e) {
      if (active === r) r.note = wallet.errText ? wallet.errText(e, "入座失败，请重试。") : (e.message || "操作失败，请重试。");
    } finally {
      r.busy = false; render(r); pollLater(r);
    }
  }

  async function leaveWaiting(r) {
    if (r.busy || !r.credentials) return;
    const cred = r.credentials;
    r.busy = true; r.note = ""; render(r);
    try {
      await request(r, "/rooms/" + cred.roomId + "/leave", {}, cred.secret);
      if (active !== r) return;
      clearSeat(r);
      r.note = "";
      pollLobby(r);
    } catch (e) {
      if (active !== r) return;
      if (e.status === 401 || e.status === 404) clearSeat(r);
      else r.note = e.message || "当前无法退出，请稍候。";
    } finally {
      r.busy = false; render(r); pollLater(r);
    }
  }

  async function submit(r, action) {
    if (r.demo) { demoAction(r, action); return; }
    if (r.busy || !r.state || !r.credentials) return;
    const revision = r.state.revision;
    r.busy = true; r.note = ""; render(r);
    try {
      const next = await request(r, "/rooms/" + r.credentials.roomId + "/actions", Object.assign({revision}, action), r.credentials.secret);
      if (active === r) applyState(r, next);
    } catch (e) {
      if (active !== r) return;
      if (e.status === 401 || e.status === 404) clearSeat(r);
      r.note = e.message;
    } finally {
      r.busy = false; render(r);
      if (active === r) { pollLater(r); poll(r); }
    }
  }

  function refreshBalance(r) {
    if (!r.provider || !r.walletAddress || !r.meta || !wallet.readBalanceInfo) return;
    const sym = r.token, who = r.walletAddress, eth = r.provider;
    wallet.readBalanceInfo(eth, r.meta, who, sym).then(info => {
      if (active === r && r.provider === eth && r.walletAddress === who && r.token === sym && info) {
        r.walletBalance = info.formatted;
        r.walletBalanceRaw = info.raw;
        render(r);
      }
    }).catch(() => {});
  }

  async function connect(r, sandbox) {
    if (r.busy || !r.meta) return;
    r.busy = true; r.note = ""; render(r);
    try {
      const eth = await wallet.choose(r.meta, sandbox);
      if (active !== r) return;
      const who = await wallet.owner(eth, true, r.meta);
      if (active !== r) return;
      if (r.unbind) r.unbind();
      r.provider = eth; r.walletAddress = who; r.walletBalance = ""; r.walletBalanceRaw = "";
      refreshBalance(r);
      const changed = () => {
        if (active !== r || r.provider !== eth) return;
        r.provider = null; r.walletAddress = ""; r.walletBalance = ""; r.walletBalanceRaw = "";
        if (r.unbind) r.unbind();
        r.note = isAnubis(r) ? "钱包账户或网络已切换，请重新连接钱包。" : "钱包账户或网络已切换，请重新连接测试链。";
        render(r);
      };
      if (eth.on) {
        const events = ["accountsChanged", "chainChanged", "disconnect"];
        for (const event of events) eth.on(event, changed);
        r.unbind = () => {
          const remove = eth.removeListener || eth.off;
          if (remove) for (const event of events) remove.call(eth, event, changed);
          r.unbind = null;
        };
      }
    } catch (e) {
      if (active === r) r.note = wallet.errText ? wallet.errText(e, "钱包连接失败。") : (e.message || "钱包连接失败。");
    } finally {
      r.busy = false; render(r); pollLater(r);
    }
  }

  async function trySilentConnect(r) {
    if (!r.meta || r.provider || r.busy || !window.AIL || !window.AIL.wallets) return;
    try {
      const addr = await window.AIL.wallets.silent();
      const eth = window.AIL.wallets.current();
      if (active !== r || !addr || !eth) return;
      const who = await wallet.owner(eth, false, r.meta);
      if (active !== r || r.provider) return;
      r.provider = eth; r.walletAddress = who; r.walletBalance = ""; r.walletBalanceRaw = "";
      render(r);
      refreshBalance(r);
    } catch (_) {}
  }

  async function sync(r) {
    const cred = r.credentials;
    const next = await request(r, "/rooms/" + cred.roomId + "/sync", {}, cred.secret);
    if (active === r && r.credentials === cred) applyState(r, next);
  }

  async function fundingAction(r, pay) {
    if (r.busy || !r.credentials || !r.state || !r.state.funding) return;
    r.busy = true; r.note = ""; render(r);
    const eth = r.provider, cred = r.credentials;
    try {
      if (pay) await wallet.fund(r.meta, r.state, eth,
        () => active === r && r.credentials === cred && r.provider === eth,
        note => { r.note = note; render(r); });
      if (active !== r) return;
      await sync(r);
      r.note = "";
      refreshBalance(r);
    } catch (e) {
      if (active === r) r.note = wallet.errText ? wallet.errText(e, "本局链上充值未完成。") : (e.message || "本局链上充值未完成。");
    } finally {
      r.busy = false; render(r); pollLater(r);
    }
  }

  function onClick(r, e) {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    const key = b.dataset.room, state = r.state;
    if (key === "orient" && r.view.toggleOrientation) { r.view.toggleOrientation(() => render(r)); return; }
    if (key === "dismiss-tip" && r.view.dismissLandTip) { r.view.dismissLandTip(() => render(r)); return; }
    if (key === "fullscreen" && r.view.toggleFullscreen) { r.view.toggleFullscreen(() => render(r)); return; }
    if (key === "set-tab" && ["match", "private"].includes(b.dataset.val)) {
      r.hallTab = b.dataset.val; r.note = ""; render(r); return;
    }
    if (key === "start-demo") { demoStart(r); return; }
    if (key === "demo-again") { if (r.demo) { sound.unlock(); demoDeal(r, ""); } else demoStart(r); return; }
    if (key === "exit-demo") { demoExit(r); return; }
    if (key === "set-token" && ["LGNS", "DAI", "AiLGNS"].includes(b.dataset.val)) {
      const prevDef = defaultStakeFor(r.token);
      r.token = b.dataset.val;
      try { localStorage.setItem("ail.ddz.token", r.token); } catch (_) {}
      if (normalizeDigits(r.collateral) === prevDef) r.collateral = defaultStakeFor(r.token);
      r.walletBalance = ""; r.walletBalanceRaw = ""; r.note = ""; render(r); refreshBalance(r); return;
    }
    if (key === "set-cap" && /^[1-9]\d*$/.test(b.dataset.val || "")) {
      r.collateral = b.dataset.val; r.note = ""; render(r); return;
    }
    if (key === "refresh-lobby") { pollLobby(r); return; }
    if (key === "wallet" || key === "sandbox") { connect(r, key === "sandbox"); return; }
    if (key === "fund" || key === "sync") { fundingAction(r, key === "fund"); return; }
    if (key === "bgm") {
      sound.unlock();
      if (sound.setBgm) sound.setBgm(!sound.bgmEnabled());
      render(r); return;
    }
    if (key === "tracker") { r.showTracker = !r.showTracker; render(r); return; }
    if (key === "match") { enter(r, "match"); return; }
    if (key === "create") { enter(r, "create"); return; }
    if (key === "join-code" && b.dataset.code) { enter(r, "join", b.dataset.code); return; }
    if (key === "join") return;
    if (key === "leave") { leaveWaiting(r); return; }
    if (key === "refresh") { poll(r); return; }
    if (key === "copy") {
      const id = inviteCode(r);
      Promise.resolve().then(() => navigator.clipboard.writeText(id)).then(() => { r.note = "房号 #" + id + " 已复制，快发给牌友吧！"; }, () => { r.note = "房号：#" + id + "，请手动复制。"; }).then(() => render(r));
      return;
    }
    if (key === "lobby") { clearSeat(r); r.note = ""; render(r); pollLobby(r); return; }
    if (key === "rematch") {
      const tok = state && state.funding ? state.funding.token : r.token;
      const cap = state && state.funding ? wallet.format(state.funding.collateral, state.funding.decimals) : r.collateral;
      clearSeat(r);
      r.token = tok; r.collateral = cap; r.hallTab = "match"; r.note = "";
      render(r);
      enter(r, "match");
      return;
    }
    if (!state || r.busy) return;
    sound.unlock();
    if (state.phase === "playing") {
      if (key === "dbl-2" && state.canDouble) { submit(r, {type: "double", factor: 2}); return; }
      if (key === "dbl-4" && state.canDouble) { submit(r, {type: "double", factor: 4}); return; }
      if (key === "openhand" && state.seat === state.landlord && !state.openHand) { submit(r, {type: "open"}); return; }
    }
    if (state.turn !== state.seat) return;
    if (state.phase === "bidding" && (key === "take" || key === "give")) {
      submit(r, {type: "bid", take: key === "take"}); return;
    }
    if (state.phase !== "playing") return;
    if (b.hasAttribute("data-card")) {
      r.view.selectCardButton(b, !r.selection.has(Number(b.dataset.card)), r.selection);
      sound.play("select"); return;
    }
    if (key === "hint") {
      r.selection = new Set(window.DdzEngine.suggest(state.hand, state.last));
      r.note = r.selection.size ? "" : "没有可压的牌，可点「不出」。"; render(r); return;
    }
    if (key === "bomb" && r.view.pickBomb) {
      const bCards = r.view.pickBomb(state.hand, state.last);
      r.selection = new Set(bCards);
      r.note = bCards.length ? "💣 已选中炸弹，点击出牌轰炸！" : "当前没有可压的炸弹。"; render(r); return;
    }
    if (key === "pass" && state.last) { submit(r, {type: "play", cards: []}); return; }
    if (key === "play") {
      const cards = Array.from(r.selection);
      if (!window.DdzEngine.beats(window.DdzEngine.pattern(cards), state.last)) { r.note = "请选可出的牌型，并压过上家。"; render(r); return; }
      submit(r, {type: "play", cards});
    }
  }

  function leave() {
    if (!active) return;
    const r = active;
    active = null; clearTimeout(r.timer);
    if (r.demo) clearTimeout(r.demo.aiTimer);
    if (r.unbind) r.unbind();
    for (const controller of r.requests) controller.abort();
    sound.stop();
    document.body.classList.remove("ddz-locked-view");
  }

  window.DdzRoom = {
    mount(view) {
      if (active) {
        if (!document.querySelector(".ddz-table[data-phase]")) render(active);
        return;
      }
      let savedTok = "DAI";
      try {
        const t = localStorage.getItem("ail.ddz.token");
        if (["LGNS", "DAI", "AiLGNS"].includes(t)) savedTok = t;
      } catch (_) {}
      const r = {
        view, credentials: restore(), demo: null, state: null, lobby: null, serverOffline: false,
        hallTab: "match", draft: "", note: "", selection: new Set(), requests: new Set(),
        busy: false, reading: false, readingLobby: false,
        token: savedTok, collateral: defaultStakeFor(savedTok),
        provider: null, walletAddress: "", walletBalance: "", walletBalanceRaw: "",
        meta: null, showTracker: true
      };
      active = r;
      render(r);
      if (sound && sound.bgmEnabled && sound.bgmEnabled()) sound.unlock();
      if (r.credentials) poll(r);
      request(r, "/testchain", null).then(meta => {
        if (active !== r) return;
        if (wallet.configValid(meta)) {
          r.meta = meta;
          if (!r.demo) render(r);
          if (meta.chainId === 6714) trySilentConnect(r);
          if (!r.credentials && !r.demo) pollLobby(r);
        } else {
          r.serverOffline = true; if (!r.demo) render(r);
        }
      }).catch(() => {
        if (active === r) { r.serverOffline = true; if (!r.demo) render(r); }
      });
    },
    leave
  };
})();
