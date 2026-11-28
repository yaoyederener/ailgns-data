/* Three authenticated seats on the local practice server. */
(function () {
  "use strict";
  const storageKey = "ddz:private-room-v1";
  const roomIdPattern = /^[0-9a-f]{24}$/;
  const sound = window.DdzSound;
  const esc = window.AIL.esc;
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
  function button(action, label, primary, disabled) {
    return '<button type="button" data-room="' + action + '" class="' +
      (primary ? 'ddz-main-action' : 'ddz-alt-action') + '"' + (disabled ? ' disabled' : '') + '>' + label + '</button>';
  }
  function player(seat) { return (seat + 1) + " 号位"; }
  function render(r) {
    if (active !== r || location.hash !== "#/ddz/room") return;
    const state = r.state, phase = state ? state.phase : 'lobby';
    const ownTurn = state && state.seat === state.turn;
    const card = (c, hand) => r.view.card(c, hand, r.selection);
    let settings = '', info = '', seats = '', center = '', dock = '', status = '';
    if (r.credentials) {
      settings = '<span>房号 <b data-room-id>' + esc(r.credentials.roomId) + '</b></span>' +
        '<button type="button" data-room="copy">复制房号</button>';
    }
    settings += '<button type="button" data-room="practice">返回单机</button>';
    if (!state && !r.credentials) {
      status = '创建房间，或输入已有的房号加入';
      dock = '<form class="ddz-controls" style="flex-wrap:wrap" data-room-form>' +
        button('create', '创建房间', true, r.busy) +
        '<input aria-label="房号" data-room-id-input maxlength="24" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="24 位房号" value="' + esc(r.draft) + '">' +
        '<button type="submit" class="ddz-alt-action" data-room="join"' + (r.busy ? ' disabled' : '') + '>加入房间</button></form>';
    } else if (!state) {
      status = '正在恢复座位…';
    } else if (phase === 'waiting') {
      status = '等待其他玩家入座 · ' + state.seats + ' / 3';
      dock = '<div class="ddz-self"><strong><i></i>你是 ' + player(state.seat) + '</strong><span>用房号邀请另外两席</span></div>';
    } else {
      const bidding = phase === 'bidding', playing = phase === 'playing', finished = phase === 'finished';
      function otherSeat(offset, side) {
        const seat = (state.seat + offset) % 3;
        const role = bidding ? '待叫地主' : seat === state.landlord ? '地主' : '农民';
        return '<div class="ddz-seat ' + side + (seat === state.turn ? ' current' : '') + '"><strong>' + player(seat) +
          '</strong><span>' + role + ' <b>' + state.counts[seat] + '</b> 张</span></div>';
      }
      const bottom = state.bottom.map(c => card(c, false)).join('');
      info = '<div class="ddz-info"><div class="ddz-kitty"><small>底牌</small><div class="ddz-bottom ' +
        (bidding ? 'hidden-cards' : '') + '">' + (bottom || '<i></i><i></i><i></i>') +
        '</div></div><div class="ddz-mult"><small>倍数</small><b>×' + esc(state.multiplier) + '</b></div></div>';
      seats = '<div class="ddz-seats">' + otherSeat(1, 'left') + otherSeat(2, 'right') + '</div>';
      const played = state.display;
      if (played && (state.last || finished)) {
        center = '<strong>' + player(played.who) + ' · ' + esc(played.move.name) +
          '</strong><div class="ddz-played" style="--count:' + played.cards.length + '">' +
          played.cards.map(c => card(c, false)).join('') + '</div>';
      }
      status = finished ? (state.winner === state.landlord ? '地主获胜' : '农民获胜') + ' · ' + player(state.winner) + ' 出完手牌'
        : (ownTurn ? '轮到你' : '等待 ' + player(state.turn)) + (bidding ? '叫地主' : state.last ? '压牌' : '领出');
      const hand = state.hand.slice().sort((a, b) => b - a);
      const role = bidding ? '' : state.seat === state.landlord ? ' · 地主' : ' · 农民';
      dock = '<div class="ddz-self"><strong><i></i>你 · ' + player(state.seat) + role + '</strong><span>' + hand.length +
        ' 张手牌</span></div><div class="ddz-hand" style="--count:' + Math.max(1, hand.length) + '">' +
        hand.map(c => card(c, true)).join('') + '</div>';
      const blocked = !ownTurn || r.busy;
      let controls;
      if (bidding) controls = button('give','不叫',false,blocked) + button('take','叫地主',true,blocked);
      else if (playing) controls = button('hint','提示',false,blocked) + button('pass','不出',false,blocked || !state.last) + button('play','出牌',true,blocked);
      else controls = button('next', (state.myReady ? '等待其他玩家' : '再来一局') + ' · ' + (state.ready || 0) + '/3',true,r.busy || state.myReady) + button('lobby','返回房间大厅',false,r.busy);
      dock += '<div class="ddz-controls">' + controls + '</div>';
    }
    const app = document.getElementById('app');
    app.innerHTML = '<section class="ddz-table" data-phase="' + phase + '" data-seat="' + (state ? state.seat : '') +
      '"><header class="ddz-top" style="flex-wrap:wrap"><div class="ddz-name"><div><small>本机三人练习房</small><h2>斗地主</h2></div></div>' +
      '<div class="ddz-settings" style="overflow-wrap:anywhere">' + settings + '</div></header><div class="ddz-stage">' + info + seats +
      '<div class="ddz-trick">' + center + '<span class="ddz-status" role="status" data-room-status>' + esc(status) + '</span></div></div>' +
      '<section class="ddz-dock">' + dock + '</section>' +
      (r.note ? '<footer class="ddz-foot" role="status">' + esc(r.note) +
        (r.credentials ? ' <button type="button" data-room="refresh">刷新</button>' : '') + '</footer>' : '') + '</section>';
    const table = app.firstElementChild;
    if (state && phase === 'playing' && ownTurn && !r.busy) r.view.bindHandDrag(table.querySelector('.ddz-hand'), r.selection);
    table.onclick = e => onClick(r, e);
    const form = table.querySelector('[data-room-form]');
    if (form) {
      form.oninput = () => { r.draft = form.querySelector('input').value; };
      form.onsubmit = e => { e.preventDefault(); enter(r, false); };
    }
  }
  async function request(r, path, body, secret) {
    const controller = new AbortController();
    r.requests.add(controller);
    const timeout = setTimeout(() => controller.abort(), 8000);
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
    if (previous && next.revision <= previous.revision) return;
    r.state = next;
    r.selection.clear();
    if (previous && next.display && (!previous.display || JSON.stringify(previous.display) !== JSON.stringify(next.display))) {
      const move = next.display, cue = move.move.name === '炸弹' ? 'bomb' : move.move.name === '王炸' ? 'rocket' : 'play';
      sound.play(cue);
      sound.say(window.DdzPlayCall(move.cards, move.move), (move.who - next.seat + 3) % 3);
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
    const id = r.draft.trim().toLowerCase();
    if (!create && !roomIdPattern.test(id)) { r.note = '请输入完整的 24 位房号。'; render(r); return; }
    sound.unlock();
    r.busy = true; r.note = ''; render(r);
    try {
      const data = await request(r, create ? '/rooms' : '/rooms/' + id + '/join', {});
      if (active !== r) return;
      r.credentials = {roomId: data.roomId, secret: data.secret};
      save(r.credentials); r.offline = false;
      applyState(r, data.state);
    } catch (e) { if (active === r) r.note = e.message; }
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
  function onClick(r, e) {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const key = b.dataset.room, state = r.state;
    if (key === 'practice') { location.hash = '#/ddz'; return; }
    if (key === 'create') { enter(r, true); return; }
    if (key === 'join') return;
    if (key === 'refresh') { poll(r); return; }
    if (key === 'copy') {
      const id = r.credentials.roomId;
      Promise.resolve().then(() => navigator.clipboard.writeText(id)).then(() => {r.note = '房号已复制。';}, () => {r.note = '请选中上方房号复制。';}).then(() => render(r));
      return;
    }
    if (!state || r.busy) return;
    sound.unlock();
    if (state.phase === 'finished') {
      if (key === 'next' && !state.myReady) submit(r, {type:'next'});
      if (key === 'lobby') { clearSeat(r); r.note = ''; render(r); }
      return;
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
    for (const controller of r.requests) controller.abort();
    sound.stop();
  }
  window.DdzRoom = {
    mount(view) {
      if (active) {
        if (!document.querySelector('.ddz-table[data-phase]')) render(active);
        return;
      }
      const r = {view, credentials: restore(), state:null, draft:'', note:'', selection:new Set(), requests:new Set(), busy:false, reading:false};
      active = r;
      render(r); if (r.credentials) poll(r);
    },
    leave
  };
})();
