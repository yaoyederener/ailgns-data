/* Three authenticated seats on the local practice server. */
(function () {
  "use strict";
  const storageKey = "ddz:private-room-v1";
  const roomIdPattern = /^[0-9a-f]{24}$/;
  const roomCodePattern = /^[1-9][0-9]{2}$/;
  const sound = window.DdzSound;
  const esc = window.AIL.esc;
  const wallet = window.DdzRoomWallet;
  let active = null;

  function save(credentials) {
    try {
      if (credentials) sessionStorage.setItem(storageKey, JSON.stringify(credentials));
      else sessionStorage.removeItem(storageKey);
    } catch (_) { /* A tab with storage disabled can still play until it closes. */ }
  }
  function restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey));
      if (saved && roomIdPattern.test(saved.roomId) && /^[a-zA-Z0-9_-]{43}$/.test(saved.secret)) return saved;
    } catch (_) {}
    return null;
  }
  function button(action, label, style, disabled) {
    const cls = typeof style === 'string' ? style : (style ? 'ddz-main-action' : 'ddz-alt-action');
    return '<button type="button" data-room="' + action + '" class="' + cls + '"' + (disabled ? ' disabled' : '') + '>' + label + '</button>';
  }
  function player(seat) { return (seat + 1) + " 号位"; }
  function inviteCode(r) { return r.state.roomCode || r.credentials.roomId; }
  function isAnubis(r) { return Boolean(r.meta && r.meta.chainId === 6714); }
  function normalizeDigits(str) {
    return String(str || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/\s+/g, '');
  }
  function defaultStakeFor(sym) { return sym === 'LGNS' ? '100' : '10'; }
  function stakePresets(sym) { return sym === 'LGNS' ? ['10', '50', '100', '500'] : ['1', '5', '10', '50']; }
  function walletButtons(r) {
    const selected = r.walletAddress ? '<span class="ddz-w-addr" title="' + esc(r.walletAddress) + '">钱包 ' + esc(window.AIL.short(r.walletAddress)) +
      (r.walletBalance ? ' · 余额 <b>' + esc(r.walletBalance) + ' ' + esc(r.token) + '</b>' : '') + '</span>' : '<span class="ddz-w-addr">未连接钱包</span>';
    return selected + '<button type="button" data-room="wallet"' + (r.busy ? ' disabled' : '') + '>' + (r.walletAddress ? '更换钱包' : '连接钱包') + '</button>' +
      (r.meta && r.meta.sandboxWallet ? '<button type="button" data-room="sandbox"' + (r.busy ? ' disabled' : '') + '>使用测试钱包</button>' : '');
  }
  function lobbyCard(r) {
    const anubis = isAnubis(r);
    const tokens = r.meta && r.meta.tokens ? ['LGNS', 'DAI', 'AiLGNS'].filter(sym => r.meta.tokens[sym]) : ['LGNS', 'DAI', 'AiLGNS'];
    const modeHtml = r.meta ? '<div class="ddz-l-row"><span class="ddz-l-lbl">牌桌</span><div class="ddz-pills">' +
      '<button type="button" class="ddz-pill' + (r.mode === 'token' ? ' active' : '') + '" data-room="set-mode" data-val="token"' + (r.busy ? ' disabled' : '') + '>' + (anubis ? 'Anubis 代币桌' : '测试代币桌') + '</button>' +
      '<button type="button" class="ddz-pill' + (r.mode === 'practice' ? ' active' : '') + '" data-room="set-mode" data-val="practice"' + (r.busy ? ' disabled' : '') + '>普通练习</button></div></div>' : '';
    let tokenCfg = '';
    if (r.meta && r.mode === 'token') {
      const presets = stakePresets(r.token);
      tokenCfg = '<div class="ddz-l-row"><span class="ddz-l-lbl">币种</span><div class="ddz-pills">' +
        tokens.map(sym => '<button type="button" class="ddz-pill' + (r.token === sym ? ' active' : '') + '" data-room="set-token" data-val="' + sym + '"' + (r.busy ? ' disabled' : '') + '>' + sym + '</button>').join('') +
        '</div></div>' +
        '<div class="ddz-l-row"><span class="ddz-l-lbl">本金</span><div class="ddz-stake-wrap">' +
        '<input class="ddz-stake-in" aria-label="每人本金" data-room-collateral inputmode="numeric" maxlength="18" value="' + esc(r.collateral) + '">' +
        presets.map(v => '<button type="button" class="ddz-chip' + (normalizeDigits(r.collateral) === v ? ' active' : '') + '" data-room="set-cap" data-val="' + v + '"' + (r.busy ? ' disabled' : '') + '>' + v + '</button>').join('') +
        '</div></div>' +
        '<div class="ddz-l-row ddz-l-wallet">' + walletButtons(r) + '</div>' +
        '<div class="ddz-l-meta">' + (anubis ? 'Anubis 链（6714）· 托管合约 ' + esc(window.AIL.short(r.meta.escrow)) + ' · 底分 ' + (r.token === 'LGNS' ? '10 LGNS' : '1 ' + r.token) : '测试链 31337') + '</div>';
    }
    const actionsHtml = '<form class="ddz-l-actions" data-room-form>' +
      button('create', r.busy ? '处理中…' : (r.mode === 'token' && !r.walletAddress ? '连钱包并创建房间' : '创建房间'), 'ddz-main-action', r.busy) +
      '<div class="ddz-l-join"><input aria-label="房号" data-room-id-input inputmode="numeric" size="8" maxlength="24" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="3位房号" value="' + esc(r.draft) + '">' +
      '<button type="submit" class="ddz-alt-action" data-room="join"' + (r.busy ? ' disabled' : '') + '>加入房间</button></div></form>';
    const noteHtml = r.note ? '<div class="ddz-l-note" role="status">' + esc(r.note) + '</div>' : '';
    return '<div class="ddz-lobby-wrap"><div class="ddz-lobby-card">' + modeHtml + tokenCfg + actionsHtml + noteHtml + '</div></div>';
  }
  function explorerAddr(anubis, addr) {
    return anubis ? '<a href="https://browser.anubispace.org/address/' + esc(addr) + '" target="_blank" rel="noopener"><code>' + esc(addr) + '</code></a>'
      : '<code>' + esc(addr) + '</code>';
  }
  function explorerTx(anubis, hash) {
    return anubis ? '<a href="https://browser.anubispace.org/tx/' + esc(hash) + '" target="_blank" rel="noopener"><code>' + esc(hash) + '</code></a>'
      : '<code>' + esc(hash) + '</code>';
  }
  function fundingPanel(r) {
    const f = r.state && r.state.funding;
    const anubis = (f && f.chainId === 6714) || isAnubis(r);
    if (f) {
      const statusText = {waiting:'等待三人入座',opening:'正在创建托管',funding:'等待锁定本金',locked:'三席本金已锁定',
        settling:'正在派彩',settled:'已派彩',refunding:'正在退款',refunded:'已退款',expired:'房间已到期'};
      const status = statusText[f.status] || '正在核对托管状态';
      const amt = value => esc(wallet.format(value, f.decimals)) + ' ' + esc(f.token);
      const seats = f.wallets || [], seat = r.state.seat;
      const matched = wallet.equalAddress(r.walletAddress, seats[seat]);
      const mineLocked = (f.fundedMask & (1 << seat)) !== 0;
      const parts = ['底分 ' + amt(f.base), '每人最多亏损 ' + amt(f.collateral), '赢家净收益手续费 2%'];
      if (f.deadline) parts.push('到期 ' + esc(new Date(f.deadline * 1000).toLocaleTimeString()));
      let actions = '', receipt = '';
      if (f.status === 'funding' && !mineLocked && r.meta) {
        actions = matched ? '<button type="button" data-room="fund"' + (r.busy ? ' disabled' : '') + '>授权并锁定 ' + amt(f.collateral) + '</button>' : walletButtons(r);
      }
      if (f.error || f.status === 'funding' || f.status === 'settling' || f.status === 'refunding') {
        actions += '<button type="button" data-room="sync"' + (r.busy ? ' disabled' : '') + '>核对链上状态</button>';
      }
      if (f.receipt && Array.isArray(f.receipt.payouts)) {
        receipt = '<div class="ddz-room-payment">各座位到账（含返还的本金） ' +
          f.receipt.payouts.map((value,i) => player(i) + ' ' + amt(value)).join(' · ') +
          '。运营手续费 ' + amt(f.receipt.fee) + '。</div>';
      }
      if (f.txHash && /^0x[0-9a-f]{64}$/i.test(f.txHash)) receipt += '<details><summary>交易哈希</summary>' + explorerTx(anubis, f.txHash) + '</details>';
      const funded = [0,1,2].filter(i => (f.fundedMask & (1 << i)) !== 0).length;
      const details = '<details><summary>座位和合约地址</summary>本席 ' + explorerAddr(anubis, seats[seat] || '') +
        '<br>' + (anubis ? '代币合约 ' : '测试代币 ') + explorerAddr(anubis, f.tokenAddress) +
        '<br>托管合约 ' + explorerAddr(anubis, f.escrow) +
        '<br>收款地址 ' + explorerAddr(anubis, f.operator) + '</details>';
      return '<section class="ddz-wallet ddz-room-payment" data-room-funding data-funding-status="' + esc(f.status) + '">' +
        '<b>' + (anubis ? 'Anubis 托管' : '测试代币') + ' · ' + esc(status) + '</b><div>' + parts.join(' · ') + '</div><div>已锁定 ' + funded + '/3</div>' +
        details + receipt + '<div class="ddz-wallet-actions">' + actions + '</div>' +
        (f.error ? '<div role="status">' + esc(f.error) + '</div>' : '') + '</section>';
    }
    if (!r.meta || r.credentials) return '';
    return '';
  }
  function render(r) {
    if (active !== r || location.hash !== "#/ddz/room") return;
    const state = r.state, phase = state ? state.phase : 'lobby';
    const ownTurn = state && state.seat === state.turn;
    const card = (c, hand, bombs) => r.view.card(c, hand, r.selection, bombs);
    let settings = '', info = '', seats = '', center = '', dock = '', status = '', statusHtml = '', trickClass = '', shake = false;
    if (r.credentials && state) {
      settings = '<span>房号 <b data-room-id>' + esc(inviteCode(r)) + '</b></span>' +
        '<button type="button" data-room="copy">复制房号</button>';
    }
    settings += (r.view.layoutButton ? r.view.layoutButton() : '') +
      '<button type="button" class="ddz-sound" data-room="bgm" aria-pressed="' + (sound.bgmEnabled && sound.bgmEnabled()) + '">' + (sound.bgmEnabled && sound.bgmEnabled() ? '🎵 音乐开' : '🎵 音乐') + '</button>' +
      '<button type="button" class="ddz-sound" data-room="tracker" aria-pressed="' + r.showTracker + '">📊 记牌器</button>' +
      '<button type="button" data-room="practice">返回单机</button>';
    let lobbyOverlay = '';
    if (!state && !r.credentials) {
      lobbyOverlay = lobbyCard(r);
      status = '';
      dock = '';
    } else if (!state) {
      status = '正在恢复座位…';
    } else if (phase === 'waiting') {
      status = '等待其他玩家入座 · ' + state.seats + ' / 3';
      dock = '<div class="ddz-self"><strong><i></i>你是 ' + player(state.seat) + '</strong><span>用房号邀请另外两席</span></div>';
    } else if (phase === 'funding' || phase === 'cancelled') {
      status = phase === 'funding' ? '三席本金锁定后发牌' : '本局已取消';
      if (phase === 'cancelled') dock = '<div class="ddz-controls">' + button('lobby','返回房间大厅',true,r.busy || state.funding.status === 'refunding') + '</div>';
    } else {
      const bidding = phase === 'bidding', playing = phase === 'playing', finished = phase === 'finished';
      function otherSeat(offset, side) {
        const seat = (state.seat + offset) % 3;
        const role = bidding ? '待叫地主' : seat === state.landlord
          ? '<span class="ddz-role landlord">👑 地主</span>' : '<span class="ddz-role farmer">🌾 农民</span>';
        const cnt = state.counts[seat];
        const alarm = !bidding && !finished && cnt > 0 && cnt <= 2;
        const alarmTag = alarm ? '<span class="ddz-alarm-badge">🚨 ' + (cnt === 1 ? '报单' : '报双') + '</span>' : '';
        const autoTag = state.autoSeats && state.autoSeats[seat] ? '<span class="ddz-dbl-badge auto">🤖 超时托管</span>' : '';
        const dblTags = (!bidding && r.view.doubleBadgesHtml ? r.view.doubleBadgesHtml(state.doubles, seat, seat === state.landlord, state.openHand) : '') +
          (autoTag ? '<div class="ddz-seat-tags">' + autoTag + '</div>' : '');
        const fan = !bidding && !finished && state.openHand && seat === state.landlord && state.landlordHand && r.view.openFanHtml
          ? r.view.openFanHtml(state.landlordHand) : '';
        return '<div class="ddz-seat ' + side + (seat === state.turn ? ' current' : '') + (alarm ? ' alarm' : '') + '"><strong>' + player(seat) +
          '</strong><span>' + role + ' <b>' + cnt + '</b> 张' + alarmTag + '</span>' + dblTags + fan + '</div>';
      }
      const bottom = state.bottom.map(c => card(c, false)).join('');
      const heat = r.view.multHeat ? r.view.multHeat(state.multiplier) : '';
      info = '<div class="ddz-info"><div class="ddz-kitty"><small>底牌</small><div class="ddz-bottom ' +
        (bidding ? 'hidden-cards' : '') + '">' + (bottom || '<i></i><i></i><i></i>') +
        '</div></div><div class="ddz-mult" data-heat="' + heat + '"><small>倍数</small><b>×' + esc(state.multiplier) + '</b></div></div>';
      seats = '<div class="ddz-seats">' + otherSeat(1, 'left') + otherSeat(2, 'right') + '</div>';
      const played = state.display;
      const showPlayed = Boolean(played && (state.last || finished));
      const fresh = Boolean(r.freshPlay);
      r.freshPlay = false;
      const springVfx = finished && state.spring
        ? '<div class="ddz-vfx spring">' + (state.spring === 'spring' ? '🌸 春天！翻倍 ×2' : '⚡ 反春天！翻倍 ×2') + '</div>'
        : '';
      if (showPlayed) {
        const isRocket = played.move.name === '王炸';
        const isBurst = played.move.name === '炸弹' || isRocket;
        const isCombo = ['顺子','连对','飞机','飞机带单','飞机带对','四带二','四带两对'].includes(played.move.name);
        trickClass = (isRocket ? ' rocket' : isBurst ? ' burst' : isCombo ? ' combo' : '') + (fresh ? ' just-played' : '');
        shake = (isBurst && fresh) || Boolean(finished && state.spring);
        const bombLabel = isRocket ? '🚀 王炸！×2' : (state.bombsPlayed >= 2 ? '🔥 ' + state.bombsPlayed + '连炸！×2' : '💣 炸弹！×2');
        const vfx = springVfx || (isBurst && fresh
          ? '<img class="ddz-blast" src="/images/ddz/bomb.webp" alt=""><div class="ddz-vfx' + (isRocket ? ' rocket' : '') + '">' + bombLabel + '</div>'
          : '');
        center = vfx + '<strong>' + player(played.who) + ' · ' + esc(played.move.name) +
          '</strong><div class="ddz-played" style="--count:' + played.cards.length + '">' +
          played.cards.map(c => card(c, false)).join('') + '</div>';
      } else if (springVfx) {
        center = springVfx;
        shake = true;
      }
      const springNote = finished && state.spring ? (state.spring === 'spring' ? ' · 🌸 春天 ×2' : ' · ⚡ 反春天 ×2') : '';
      const clockHtml = !finished && typeof state.turnLeft === 'number'
        ? '<span class="ddz-clock' + (state.turnLeft <= 8 ? ' urgent' : '') + '">⏱ ' + state.turnLeft + 's</span>'
        : '';
      status = finished ? (state.winner === state.landlord ? '👑 地主获胜' : '🌾 农民获胜') + ' · ' + player(state.winner) + ' 出完手牌' + springNote
        : (ownTurn ? '轮到你' : '等待 ' + player(state.turn)) + (bidding ? '叫地主' : state.last ? '压牌' : '领出');
      statusHtml = esc(status) + clockHtml;
      const hand = state.hand.slice().sort((a, b) => b - a);
      const bombs = r.view.bombInfo ? r.view.bombInfo(hand) : {set: new Set(), count: 0};
      const canBomb = playing && ownTurn && !r.busy && r.view.pickBomb && r.view.pickBomb(state.hand, state.last).length > 0;
      const role = bidding ? '' : state.seat === state.landlord
        ? ' <span class="ddz-role landlord">👑 地主</span>' : ' <span class="ddz-role farmer">🌾 农民</span>';
      const myAuto = state.autoSeats && state.autoSeats[state.seat] ? '<span class="ddz-dbl-badge auto">🤖 超时托管中</span>' : '';
      const myDbl = (!bidding && r.view.doubleBadgesHtml ? r.view.doubleBadgesHtml(state.doubles, state.seat, state.seat === state.landlord, state.openHand) : '') + myAuto;
      dock = '<div class="ddz-self"><strong><i></i>你 · ' + player(state.seat) + role + '</strong><span>' + hand.length +
        ' 张手牌</span><span class="ddz-bomb-pill">💣 炸弹 ' + bombs.count + ' 手</span>' + myDbl + '</div><div class="ddz-hand" style="--count:' + Math.max(1, hand.length) + '">' +
        hand.map(c => card(c, true, bombs.set)).join('') + '</div>';
      const blocked = !ownTurn || r.busy;
      let controls;
      if (bidding) controls = button('give','不叫','ddz-alt-action',blocked) + button('take','叫地主','ddz-main-action',blocked);
      else if (playing) {
        const preLead = Array.isArray(state.played) && state.played.length === 0;
        let boost = '';
        if (state.canDouble) {
          boost += button('dbl-2', '⚡ 加倍 ×2', 'ddz-hint-action', r.busy) + button('dbl-4', '🔥 超级加倍 ×4', 'ddz-super-action', r.busy);
        }
        if (preLead && state.seat === state.landlord && !state.openHand) {
          boost += button('openhand', '👁 明牌 ×2', 'ddz-open-action', r.busy);
        }
        controls = boost + button('hint','提示','ddz-hint-action',blocked) + button('bomb','💣 选炸弹','ddz-bomb-action',!canBomb) + button('pass','不出','ddz-alt-action',blocked || !state.last) + button('play','出牌','ddz-main-action',blocked);
      }
      else if (state.funding) controls = button('lobby', '返回房间大厅', 'ddz-main-action', r.busy || !['settled','refunded','expired'].includes(state.funding.status));
      else controls = button('next', (state.myReady ? '等待其他玩家' : '再来一局') + ' · ' + (state.ready || 0) + '/3','ddz-main-action',r.busy || state.myReady) + button('lobby','返回房间大厅','ddz-alt-action',r.busy);
      dock += '<div class="ddz-controls">' + controls + '</div>';
    }
    const tracker = r.showTracker && state && state.landlord !== null && r.view.trackerHtml
      ? r.view.trackerHtml(state.hand, state.played || []) : '';
    const layoutCls = r.view.layoutClasses ? r.view.layoutClasses() : '';
    const app = document.getElementById('app');
    app.innerHTML = '<section class="ddz-table' + layoutCls + (shake ? ' ddz-shake' : '') + '" data-phase="' + phase + '" data-seat="' + (state ? state.seat : '') +
      '"><header class="ddz-top" style="flex-wrap:wrap"><div class="ddz-name"><div><small>' + (isAnubis(r) ? '三人联机 · Anubis 链结算' : '三人联机练习房') + '</small><div class="ddz-title-row"><h2>欢乐不洗牌斗地主</h2><span class="ddz-bomb-tag">🔥 全炸弹狂欢</span></div></div></div>' +
      '<div class="ddz-settings" style="overflow-wrap:anywhere">' + settings + '</div></header>' + fundingPanel(r) + tracker + '<div class="ddz-stage">' + lobbyOverlay + info + seats +
      (lobbyOverlay ? '' : '<div class="ddz-trick' + trickClass + '">' + center + '<span class="ddz-status" role="status" data-room-status>' + (statusHtml || esc(status)) + '</span></div>') + '</div>' +
      (dock ? '<section class="ddz-dock">' + dock + '</section>' : '') +
      (r.note && !lobbyOverlay ? '<footer class="ddz-foot" role="status">' + esc(r.note) +
        (r.credentials ? ' <button type="button" data-room="refresh">刷新</button>' : '') + '</footer>' : '') + '</section>';
    const table = app.firstElementChild;
    if (r.view.syncBodyLock) r.view.syncBodyLock();
    if (state && phase === 'playing' && ownTurn && !r.busy) r.view.bindHandDrag(table.querySelector('.ddz-hand'), r.selection);
    table.onclick = e => onClick(r, e);
    table.oninput = e => {
      if (e.target.hasAttribute('data-room-collateral')) r.collateral = e.target.value;
      if (e.target.hasAttribute('data-room-id-input')) r.draft = e.target.value;
    };
    const form = table.querySelector('[data-room-form]');
    if (form) {
      form.onsubmit = e => { e.preventDefault(); enter(r, false); };
    }
  }
  async function request(r, path, body, secret) {
    const controller = new AbortController();
    r.requests.add(controller);
    const timeout = setTimeout(() => controller.abort(), path.endsWith('/sync') ? 30000 : 8000);
    const headers = {'Accept': 'application/json'};
    if (secret) headers.Authorization = 'Bearer ' + secret;
    if (body) headers['Content-Type'] = 'application/json';
    try {
      const response = await fetch(path, {method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal});
      if (!response.headers.get('content-type') || !response.headers.get('content-type').includes('application/json')) throw new Error('房间服务未响应。');
      const data = await response.json();
      if (!response.ok) {
        const e = new Error(data.error || '房间请求失败。');
        e.status = response.status;
        throw e;
      }
      return data;
    } catch (e) {
      if (e.status) throw e;
      throw new Error('房间服务连接失败，请重试。');
    } finally { clearTimeout(timeout); r.requests.delete(controller); }
  }
  function applyState(r, next) {
    const previous = r.state;
    if (previous && next.revision < previous.revision) return;
    if (previous && next.revision === previous.revision) {
      if (previous.turnLeft !== next.turnLeft) {
        r.state.turnLeft = next.turnLeft;
        const clock = document.querySelector('[data-room-status] .ddz-clock');
        if (clock && typeof next.turnLeft === 'number') {
          clock.textContent = '⏱ ' + next.turnLeft + 's';
          clock.classList.toggle('urgent', next.turnLeft <= 8);
        }
      }
      return;
    }
    r.state = next;
    r.selection.clear();
    if (previous && next.doubles && previous.doubles) {
      for (let i = 0; i < 3; i++) {
        if (next.doubles[i] > (previous.doubles[i] || 0)) {
          const f = next.doubles[i];
          if (f === 4) { sound.play('superdouble'); sound.say('超级加倍', (i - next.seat + 3) % 3); }
          else if (f === 2) { sound.play('double'); sound.say('加倍', (i - next.seat + 3) % 3); }
        }
      }
    }
    if (previous && next.openHand && !previous.openHand) {
      sound.play('openhand');
      sound.say('明牌', (next.landlord - next.seat + 3) % 3);
    }
    if (previous && next.display && (!previous.display || JSON.stringify(previous.display) !== JSON.stringify(next.display))) {
      r.freshPlay = true;
      const move = next.display;
      const isCombo = ['顺子','连对','飞机','飞机带单','飞机带对','四带二','四带两对'].includes(move.move.name);
      const cue = move.move.name === '炸弹' ? 'bomb' : move.move.name === '王炸' ? 'rocket' : isCombo ? 'combo' : 'play';
      const rel = (move.who - next.seat + 3) % 3;
      sound.play(cue);
      sound.say(window.DdzPlayCall(move.cards, move.move), rel);
      const rem = next.counts && next.counts[move.who];
      if (rem === 1 || rem === 2) {
        sound.play('alarm', 0.25);
        sound.say(rem === 1 ? '我就剩一张牌了' : '我就剩两张牌了', rel);
      }
    }
    if (previous && !previous.spring && next.spring) {
      sound.play('spring', 0.15);
      sound.say(next.spring === 'spring' ? '春天' : '反春天', 0);
    }
    render(r);
  }
  function pollLater(r) {
    clearTimeout(r.timer);
    if (active === r && r.credentials) r.timer = setTimeout(() => poll(r), 850);
  }
  function clearSeat(r) {
    r.credentials = null; r.state = null; r.selection.clear(); save(null); clearTimeout(r.timer);
  }
  async function poll(r) {
    if (active !== r || !r.credentials || r.reading || r.busy) return;
    const credentials = r.credentials;
    r.reading = true;
    try {
      const state = await request(r, '/rooms/' + credentials.roomId, null, credentials.secret);
      if (active !== r || credentials !== r.credentials) return;
      if (r.offline) { r.offline = false; r.note = ''; render(r); }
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
  async function enter(r, create) {
    if (r.busy || r.credentials) return;
    const id = normalizeDigits(r.draft).toLowerCase();
    r.draft = id;
    if (!create && !roomCodePattern.test(id) && !roomIdPattern.test(id)) {
      r.note = '请输入 3 位数字房号。'; render(r); return;
    }
    sound.unlock();
    if (r.mode === 'token' && !r.walletAddress) {
      await connect(r, false);
      if (active !== r || !r.walletAddress) return;
    }
    r.busy = true; r.note = ''; render(r);
    try {
      let body = {};
      if (r.mode === 'token') {
        const cap = normalizeDigits(r.collateral);
        r.collateral = cap;
        const min = r.token === 'LGNS' ? 10n : 1n;
        if (create && (!/^[1-9]\d{0,53}$/.test(cap) || BigInt(cap) < min)) {
          throw new Error('每人本金须为整数，' + r.token + ' 至少 ' + min + '。');
        }
        const provider = r.provider;
        if (!provider || !r.meta) throw new Error(isAnubis(r) ? '请先连接 Anubis 钱包。' : '请连接测试链钱包。');
        const who = await wallet.owner(provider, true, r.meta);
        if (active !== r) return;
        if (!wallet.equalAddress(who, r.walletAddress)) {
          r.walletAddress = who; r.walletBalance = ''; refreshBalance(r);
        }
        body = create ? {address: who, token: r.token, collateral: cap} : {address: who};
        const proof = await request(r, '/testchain/seat-challenge', create ? body : Object.assign({roomId: id}, body));
        const terms = wallet.seatTerms(r.meta, proof, create ? 'create' : 'join ' + id, who, create ? r.token : null, cap);
        if (active !== r) return;
        r.note = '请在钱包中签名确认入座（每席本金 ' + terms + '）…'; render(r);
        const signature = await wallet.signText(provider, proof.message, who);
        if (active !== r) return;
        Object.assign(body, {nonce: proof.nonce, signature});
        r.note = '正在创建房间…'; render(r);
      }
      if (active !== r) return;
      const data = await request(r, create ? '/rooms' : '/rooms/' + id + '/join', body);
      if (active !== r) return;
      r.credentials = {roomId: data.roomId, secret: data.secret};
      save(r.credentials); r.offline = false; r.note = '';
      applyState(r, data.state);
    } catch (e) { if (active === r) r.note = wallet.errText ? wallet.errText(e, '创建或加入房间失败，请重试。') : (e.message || '操作失败，请重试。'); }
    finally { r.busy = false; render(r); pollLater(r); }
  }
  async function submit(r, action) {
    if (r.busy || !r.state || !r.credentials) return;
    const revision = r.state.revision;
    r.busy = true; r.note = ''; render(r);
    try {
      const next = await request(r, '/rooms/' + r.credentials.roomId + '/actions', Object.assign({revision}, action), r.credentials.secret);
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
    if (!r.provider || !r.walletAddress || !r.meta || !wallet.readBalance) return;
    const sym = r.token, who = r.walletAddress, eth = r.provider;
    wallet.readBalance(eth, r.meta, who, sym).then(bal => {
      if (active === r && r.provider === eth && r.walletAddress === who && r.token === sym) {
        r.walletBalance = bal;
        render(r);
      }
    }).catch(() => {});
  }
  async function connect(r, sandbox) {
    if (r.busy || !r.meta) return;
    r.busy = true; r.note = ''; render(r);
    try {
      const eth = await wallet.choose(r.meta, sandbox);
      if (active !== r) return;
      const who = await wallet.owner(eth, true, r.meta);
      if (active !== r) return;
      if (r.unbind) r.unbind();
      r.provider = eth; r.walletAddress = who; r.walletBalance = '';
      refreshBalance(r);
      const changed = () => {
        if (active !== r || r.provider !== eth) return;
        r.provider = null; r.walletAddress = ''; r.walletBalance = '';
        if (r.unbind) r.unbind();
        r.note = isAnubis(r) ? '钱包账户或网络已切换，请重新连接钱包。' : '钱包账户或网络已切换，请重新连接测试链。'; render(r);
      };
      if (eth.on) {
        const events = ['accountsChanged','chainChanged','disconnect'];
        for (const event of events) eth.on(event, changed);
        r.unbind = () => {
          const remove = eth.removeListener || eth.off;
          if (remove) for (const event of events) remove.call(eth,event,changed);
          r.unbind = null;
        };
      }
    } catch (e) { if (active === r) r.note = wallet.errText ? wallet.errText(e, '钱包连接失败。') : (e.message || '钱包连接失败。'); }
    finally { r.busy = false; render(r); pollLater(r); }
  }
  async function trySilentConnect(r) {
    if (!r.meta || r.provider || r.busy || !window.AIL || !window.AIL.wallets) return;
    try {
      const addr = await window.AIL.wallets.silent();
      const eth = window.AIL.wallets.current();
      if (active !== r || !addr || !eth) return;
      const who = await wallet.owner(eth, false, r.meta);
      if (active !== r || r.provider) return;
      r.provider = eth; r.walletAddress = who; r.walletBalance = '';
      render(r);
      refreshBalance(r);
    } catch (_) { /* Silent check only; user can tap 连接钱包 */ }
  }
  async function sync(r) {
    const cred = r.credentials;
    const next = await request(r, '/rooms/' + cred.roomId + '/sync', {}, cred.secret);
    if (active === r && r.credentials === cred) applyState(r, next);
  }
  async function fundingAction(r, pay) {
    if (r.busy || !r.credentials || !r.state || !r.state.funding) return;
    r.busy = true; r.note = ''; render(r);
    const eth = r.provider, cred = r.credentials;
    try {
      if (pay) await wallet.fund(r.meta, r.state, eth,
        () => active === r && r.credentials === cred && r.provider === eth,
        note => { r.note = note; render(r); });
      if (active !== r) return;
      await sync(r);
      r.note = '';
    } catch (e) { if (active === r) r.note = e.message || (isAnubis(r) ? '本局链上交易未完成。' : '本局测试交易未完成。'); }
    finally { r.busy = false; render(r); pollLater(r); }
  }
  function onClick(r, e) {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const key = b.dataset.room, state = r.state;
    if (key === 'orient' && r.view.toggleOrientation) { r.view.toggleOrientation(() => render(r)); return; }
    if (key === 'set-mode' && ['token', 'practice'].includes(b.dataset.val)) {
      r.mode = b.dataset.val; r.note = ''; render(r); return;
    }
    if (key === 'set-token' && ['LGNS', 'DAI', 'AiLGNS'].includes(b.dataset.val)) {
      const prevDef = defaultStakeFor(r.token);
      r.token = b.dataset.val;
      if (normalizeDigits(r.collateral) === prevDef) r.collateral = defaultStakeFor(r.token);
      r.walletBalance = ''; r.note = ''; render(r); refreshBalance(r); return;
    }
    if (key === 'set-cap' && /^[1-9]\d*$/.test(b.dataset.val || '')) {
      r.collateral = b.dataset.val; r.note = ''; render(r); return;
    }
    if (key === 'wallet' || key === 'sandbox') { connect(r, key === 'sandbox'); return; }
    if (key === 'fund' || key === 'sync') { fundingAction(r, key === 'fund'); return; }
    if (key === 'bgm') {
      sound.unlock();
      if (sound.setBgm) sound.setBgm(!sound.bgmEnabled());
      render(r); return;
    }
    if (key === 'tracker') { r.showTracker = !r.showTracker; render(r); return; }
    if (key === 'practice') { location.hash = '#/ddz'; return; }
    if (key === 'create') { enter(r, true); return; }
    if (key === 'join') return;
    if (key === 'refresh') { poll(r); return; }
    if (key === 'copy') {
      const id = inviteCode(r);
      Promise.resolve().then(() => navigator.clipboard.writeText(id)).then(() => {r.note = '房号已复制。';}, () => {r.note = '请选中上方房号复制。';}).then(() => render(r));
      return;
    }
    if (!state || r.busy) return;
    sound.unlock();
    if (state.phase === 'finished' || state.phase === 'cancelled') {
      if (key === 'next' && !state.myReady) submit(r, {type:'next'});
      if (key === 'lobby') { clearSeat(r); r.note = ''; render(r); }
      return;
    }
    if (state.phase === 'playing') {
      if (key === 'dbl-2' && state.canDouble) { submit(r, {type:'double', factor: 2}); return; }
      if (key === 'dbl-4' && state.canDouble) { submit(r, {type:'double', factor: 4}); return; }
      if (key === 'openhand' && state.seat === state.landlord && !state.openHand) { submit(r, {type:'open'}); return; }
    }
    if (state.turn !== state.seat) return;
    if (state.phase === 'bidding' && (key === 'take' || key === 'give')) {
      submit(r, {type:'bid', take:key === 'take'}); return;
    }
    if (state.phase !== 'playing') return;
    if (b.hasAttribute('data-card')) {
      r.view.selectCardButton(b, !r.selection.has(Number(b.dataset.card)), r.selection);
      sound.play('select'); return;
    }
    if (key === 'hint') {
      r.selection = new Set(window.DdzEngine.suggest(state.hand, state.last));
      r.note = r.selection.size ? '' : '没有可压的牌，可点「不出」。'; render(r); return;
    }
    if (key === 'bomb' && r.view.pickBomb) {
      const bCards = r.view.pickBomb(state.hand, state.last);
      r.selection = new Set(bCards);
      r.note = bCards.length ? '💣 已选中炸弹，点击出牌轰炸！' : '当前没有可压的炸弹。'; render(r); return;
    }
    if (key === 'pass' && state.last) { submit(r, {type:'play',cards:[]}); return; }
    if (key === 'play') {
      const cards = Array.from(r.selection);
      if (!window.DdzEngine.beats(window.DdzEngine.pattern(cards), state.last)) { r.note = '请选可出的牌型，并压过上家。'; render(r); return; }
      submit(r, {type:'play',cards});
    }
  }
  function leave() {
    if (!active) return;
    const r = active;
    active = null; clearTimeout(r.timer);
    if (r.unbind) r.unbind();
    for (const controller of r.requests) controller.abort();
    sound.stop();
    document.body.classList.remove('ddz-locked-view');
  }
  window.DdzRoom = {
    mount(view) {
      if (active) {
        if (!document.querySelector('.ddz-table[data-phase]')) render(active);
        return;
      }
      const r = {view, credentials: restore(), state:null, draft:'', note:'', selection:new Set(), requests:new Set(), busy:false, reading:false, mode:'practice', token:'LGNS', collateral:'100', provider:null, walletAddress:'', walletBalance:'', meta:null, showTracker:true};
      active = r;
      render(r); if (r.credentials) poll(r);
      request(r, '/testchain', null).then(meta => {
        if (active === r && wallet.configValid(meta)) {
          r.meta = meta;
          if (meta.chainId === 6714) r.mode = 'token';
          render(r);
          if (meta.chainId === 6714) trySilentConnect(r);
        }
      }).catch(() => { /* Ordinary practice servers do not have a chain network. */ });
    },
    leave
  };
})();
