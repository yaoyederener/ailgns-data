/* Local three-seat practice. Results use simulation points. */
(function () {
  "use strict";
  const sound = window.DdzSound;
  const {faces, rank, suggest, computerMove, assignLandlord, applyMove,
    cutAndDeal, collectDeck, noShuffleDeck, beats, pattern} = window.DdzEngine;
  const suits = ["♠","♥","♣","♦"];
  const seats = ["你", "左家", "右家"];
  const baseStake = {LGNS: 10n, DAI: 1n, AiLGNS: 1n};
  const tokens = Object.keys(baseStake);
  const operator = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
  const face = card => (card < 52 ? suits[card % 4] : "") + faces[rank(card)];
  let game, token = tokens[0];
  let selected = new Set();
  let roomReady = false;
  let lastAnnouncement = Promise.resolve();
  const auditions = [["对十", 0], ["三个九", 2], ["炸弹", 1]];
  let auditionIndex = 0;
  function announce(text, seat) {
    lastAnnouncement = sound.say(text, seat);
    return lastAnnouncement;
  }

  function bombInfo(hand) {
    const byRank = Array.from({length: 15}, () => []);
    for (const c of hand) byRank[rank(c)].push(c);
    const groups = [];
    const set = new Set();
    for (let r = 0; r < 13; r++) {
      if (byRank[r].length === 4) {
        groups.push(byRank[r]);
        for (const c of byRank[r]) set.add(c);
      }
    }
    if (byRank[13].length && byRank[14].length) {
      const rocket = [byRank[13][0], byRank[14][0]];
      groups.push(rocket);
      set.add(rocket[0]); set.add(rocket[1]);
    }
    return {set, count: groups.length, groups};
  }
  function pickBomb(hand, last) {
    const {groups} = bombInfo(hand);
    for (const grp of groups) {
      if (beats(pattern(grp), last)) return grp;
    }
    return [];
  }
  function multHeat(mult) {
    const m = BigInt(mult || 1);
    return m >= 64n ? "god" : m >= 16n ? "hot" : m >= 4n ? "warm" : "";
  }

  function deal() {
    game = cutAndDeal(noShuffleDeck());
    selected.clear();
  }

  function chooseLandlord(take) {
    assignLandlord(game, take ? 0 : 1+Math.floor(Math.random()*2));
    sound.play("bid");
    announce(take ? "叫地主" : "不叫", 0);
  }

  function play(cards) {
    const g=game, who=g && g.turn;
    if (!applyMove(g,cards)) return false;
    const move = cards.length ? g.display.move : null;
    const name = move ? move.name : "不出";
    g.log.unshift(seats[who]+" · "+name+(cards.length?"　"+cards.map(face).join(" "):""));
    const cue = name==="王炸" ? "rocket" : name==="炸弹" ? "bomb" : move ? "play" : "pass";
    sound.play(cue);
    announce(window.DdzPlayCall(cards, move), who);
    if (g.winner!==null) {
      collectDeck(g);
      const playerWon = (who===g.landlord)===(g.landlord===0);
      sound.play(playerWon ? "win" : "lose", cue==="play" ? 0.12 : 0.45);
    } else if (g.turn===0) {
      sound.play("turn", 0.2);
    }
    return true;
  }
  let timer;
  function scheduleBot() {
    clearTimeout(timer);
    if(game.landlord===null || game.winner!==null || game.turn===0) return;
    const scheduled = timer = setTimeout(async () => {
      await lastAnnouncement;
      if(timer !== scheduled || !document.querySelector(".ddz-table") || location.hash.split("/")[1]!=="ddz" || roomRoute()) return;
      play(computerMove(game));
      render();
    },950);
  }
  function formatCents(cents) {
    const sign = cents < 0n ? "-" : "";
    const amount = cents < 0n ? -cents : cents;
    return sign + (amount / 100n) + "." + String(amount % 100n).padStart(2, "0");
  }
  function receipt() {
    const g = game;
    const landlordWins = g.landlord === g.winner;
    const won = (g.landlord === 0) === landlordWins;
    let fee = 0n;
    const rows = seats.map((name, i) => {
      const gross = (i === g.landlord ? 2n : -1n) * (landlordWins ? 1n : -1n) * baseStake[token] * g.mult * 100n;
      const charge = gross > 0n ? gross * 2n / 100n : 0n;
      fee += charge;
      const net = gross - charge;
      return '<li><span>'+name+' · '+(i===g.landlord?'地主':'农民')+'</span><b class="'+(net>0n?'gain':'loss')+'">'+(net>0n?'+':'')+formatCents(net)+'</b></li>';
    });
    return '<section class="ddz-receipt"><small>单机试玩结算 · 模拟 '+token+'</small><h3>'+(won?'🏆 胜利':'💥 惜败')+'</h3><p>'+(landlordWins?'👑 地主':'🌾 农民')+'获胜 · 🔥 '+g.mult+' 倍</p><ul>'+rows.join('')+'</ul><details><summary>模拟运营手续费 '+formatCents(fee)+' '+token+'</summary><code>'+operator+'</code></details><button type="button" data-action="next" class="ddz-main-action">再来一局</button></section>';
  }

  function card(c, hand, selection = selected, bombs = null) {
    const joker = c >= 52;
    const red = c === 56 || (!joker && [1,3].includes(c%4));
    const suit = joker ? '★' : suits[c%4];
    const value = joker ? (c===56?'大':'小') : faces[rank(c)];
    const isBomb = Boolean(hand && bombs && bombs.has(c));
    const attrs = 'class="ddz-paper'+(red?' red':'')+(joker?' joker':'')+'"'+(isBomb?' data-bomb="1"':'');
    const corner = '<span class="ddz-corner"><b>'+value+'</b><i>'+suit+'</i></span>';
    const mark = isBomb ? '<span class="ddz-bomb-mark" aria-hidden="true">炸</span>' : '';
    const faceArt = '<span class="ddz-pip" aria-hidden="true">'+(joker?'王':suit)+'</span>';
    return hand ? '<button type="button" '+attrs+' data-card="'+c+'" aria-label="'+face(c)+'" aria-pressed="'+selection.has(c)+'">'+corner+mark+faceArt+'</button>' : '<span '+attrs+' aria-label="'+face(c)+'">'+corner+faceArt+'</span>';
  }

  let lastShownMove;
  function selectCardButton(button, down, selection = selected) {
    const card = Number(button.dataset.card);
    if (down) selection.add(card);
    else selection.delete(card);
    button.setAttribute("aria-pressed", String(down));
  }
  function bindHandDrag(hand, selection = selected) {
    if (!hand || !window.PointerEvent) return;
    // Only the hand captures touches; players can still scroll the rest of the table.
    hand.style.touchAction = "none";
    hand.style.userSelect = "none";
    let drag = null, completed = false;
    hand.onpointerdown = e => {
      const button = e.target.closest("[data-card]");
      if (!button || !e.isPrimary || e.button !== 0) return;
      completed = false;
      drag = {id:e.pointerId, x:e.clientX, y:e.clientY, moved:false, first:button,
        down:!selection.has(Number(button.dataset.card)),
        tiles:Array.from(hand.querySelectorAll("[data-card]"), b=>({b, rect:b.getBoundingClientRect()})).reverse()};
    };
    hand.onpointermove = e => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      const distance = Math.hypot(dx,dy);
      if (!drag.moved && distance < 6) return;
      if (!drag.moved) {
        hand.setPointerCapture(e.pointerId);
        selectCardButton(drag.first, drag.down, selection);
        drag.moved = true;
        sound.unlock();
        sound.play("select");
      }
      // Sample the traveled path, so a fast swipe still picks the intervening cards.
      const steps = Math.max(1, Math.ceil(distance / 6));
      for (let i=1; i<=steps; i++) {
        const x=drag.x+dx*i/steps, y=drag.y+dy*i/steps;
        const hit=drag.tiles.find(({rect})=>x>=rect.left && x<=rect.right && y>=rect.top && y<=rect.bottom);
        if (hit) selectCardButton(hit.b,drag.down,selection);
      }
      drag.x=e.clientX; drag.y=e.clientY;
    };
    function finishDrag(e) {
      if (drag && e.pointerId === drag.id) {
        completed = drag.moved;
        drag=null;
      }
    }
    hand.onpointerup = hand.onpointercancel = finishDrag;
    hand.onlostpointercapture = e => {
      // Touch implicitly captures on the first card; moving capture to the hand
      // dispatches a bubbling lostpointercapture from that card.
      if (e.target === hand) finishDrag(e);
    };
    hand.addEventListener("click", e => {
      if (completed && e.detail !== 0) {
        completed=false;
        e.preventDefault(); e.stopPropagation();
      }
    }, true);
  }
  function render(note) {
    const app=document.getElementById("app"), g=game;
    const bidding=g.landlord===null, done=g.winner!==null;
    const active=!bidding && !done && g.turn===0;
    const title=bidding?'轮到你叫地主':done?'本局结束':active?(g.last?'轮到你压牌':'轮到你领出'):(seats[g.turn]+'正在出牌…');
    function seat(i) {
      const role = bidding ? '待叫地主' : g.landlord===i ? '<span class="ddz-role landlord">👑 地主</span>' : '<span class="ddz-role farmer">🌾 农民</span>';
      const cnt = g.hands[i].length;
      const alarm = !bidding && !done && cnt > 0 && cnt <= 2;
      const alarmTag = alarm ? '<span class="ddz-alarm-badge">🚨 '+(cnt===1?'报单':'报双')+'</span>' : '';
      return '<div class="ddz-seat '+(i===1?'left':'right')+(!bidding&&!done&&g.turn===i?' current':'')+(alarm?' alarm':'')+'"><strong>'+seats[i]+' <small>电脑</small></strong><span>'+role+' <b>'+cnt+'</b> 张'+alarmTag+'</span></div>';
    }
    const action=(key,label,cls,disabled)=>'<button type="button" data-action="'+key+'" class="'+cls+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
    const sortedHand=g.hands[0].slice().sort((a,b)=>b-a);
    const bombs = bombInfo(sortedHand);
    const canBomb = active && pickBomb(g.hands[0], g.last).length > 0;
    const controls=bidding
      ? action('give','不叫','ddz-alt-action')+action('take','叫地主','ddz-main-action')
      : action('hint','提示','ddz-hint-action',!active)+action('bomb','💣 选炸弹','ddz-bomb-action',!canBomb)+action('pass','不出','ddz-alt-action',!active||!g.last)+action('play','出牌','ddz-main-action',!active);
    const show=g.display && (g.last || done);
    const fresh=show && g.display!==lastShownMove;
    lastShownMove=g.display;
    const isRocket = show && g.display.move.name === "王炸";
    const burst = show && (g.display.move.name === "炸弹" || isRocket);
    const combo = show && ["顺子","连对","飞机","飞机带单","飞机带对","四带二","四带两对"].includes(g.display.move.name);
    const soundButton='<button type="button" class="ddz-sound" data-action="sound" aria-label="牌桌音效" aria-pressed="'+sound.enabled()+'">'+(sound.enabled()?'音效开':'音效关')+'</button>';
    const bottomCards=bidding ? '<i></i><i></i><i></i>' : g.bottom.map(c=>card(c,false)).join('');
    const status='<span class="ddz-status" role="status">'+(note||title)+'</span>';
    const vfx = burst && fresh
      ? '<img class="ddz-blast" src="/images/ddz/bomb.webp" alt=""><div class="ddz-vfx'+(isRocket?' rocket':'')+'">'+(isRocket?'🚀 王炸！×2':'💣 炸弹！×2')+'</div>'
      : '';
    app.innerHTML='<section class="ddz-table'+(burst && fresh ? ' ddz-shake' : '')+'"><header class="ddz-top"><div class="ddz-name"><button class="ddz-menu" type="button" data-action="menu" aria-label="打开更多菜单" title="更多菜单">☰</button><div><small>销毁乐园 · 单机试玩 · 模拟结算</small><div class="ddz-title-row"><h2>欢乐不洗牌斗地主</h2><span class="ddz-bomb-tag">🔥 全炸弹狂欢</span></div></div></div>'+
      '<div class="ddz-settings">'+(roomReady?'<button type="button" class="ddz-room-cta" data-action="room">⚡ 三人联机</button>':'')+soundButton+'<button type="button" class="ddz-sound" data-action="test-sound">试听报牌</button>'+
      '<label><span>模拟桌</span><select aria-label="模拟桌币种" '+(!bidding?'disabled':'')+'>'+tokens.map(t=>'<option '+(t===token?'selected':'')+'>'+t+'</option>').join("")+'</select></label></div></header>'+
      '<section class="ddz-wallet" aria-label="牌桌钱包"></section>'+
      '<div class="ddz-stage"><div class="ddz-info"><div class="ddz-kitty"><small>底牌</small><div class="ddz-bottom '+(bidding?'hidden-cards':'')+'">'+bottomCards+'</div></div><div class="ddz-mult" data-heat="'+multHeat(g.mult)+'"><small>倍数</small><b>×'+g.mult+'</b></div></div>'+
      '<div class="ddz-seats">'+seat(1)+seat(2)+'</div>'+
      '<div class="ddz-trick '+(isRocket?'rocket ':burst?'burst ':combo?'combo ':'')+(fresh?'just-played':'')+'">'+
      vfx+
      (show?'<strong>'+seats[g.display.who]+' · '+g.display.move.name+'</strong><div class="ddz-played" style="--count:'+g.display.cards.length+'">'+g.display.cards.map(c=>card(c,false)).join('')+'</div>':'')+
      status+'</div></div>'+
      '<section class="ddz-dock"><div class="ddz-self"><strong><i></i>你'+(bidding?'':g.landlord===0?' <span class="ddz-role landlord">👑 地主</span>':' <span class="ddz-role farmer">🌾 农民</span>')+'</strong><span>'+g.hands[0].length+' 张手牌</span><span class="ddz-bomb-pill">💣 炸弹 '+bombs.count+' 手</span></div>'+
      '<div class="ddz-hand" style="--count:'+Math.max(1,sortedHand.length)+'">'+sortedHand.map(c=>card(c,true,selected,bombs.set)).join('')+'</div>'+
      (!done?'<div class="ddz-controls">'+controls+'</div>':'')+'</section>'+
      (done?'<div class="ddz-result">'+receipt()+'</div>':'')+
      '<footer class="ddz-foot"><span>底分 <b>'+baseStake[token]+' '+token+'</b></span><details><summary>不洗牌全炸弹说明</summary><p>采用对称块状不洗牌发牌，每局三家合计 7–10 手炸弹/王炸，三席完全公平对称，倍数不封顶。</p></details><span>炸弹、王炸 <b>×2</b> · 倍数不封顶</span><span>赢家净赢额收取 <b>2%</b></span><a href="/snd/ddz/table-voices/CREDITS.md" target="_blank" rel="noopener" style="color:inherit">配音说明</a></footer>'+
      (g.log.length?'<details class="ddz-history"><summary>本局牌谱</summary><ol>'+g.log.map(line=>'<li>'+line+'</li>').join('')+'</ol></details>':'')+'</section>';
    const table=app.firstElementChild;
    if (window.DdzWallet) window.DdzWallet.mount(token);
    else table.querySelector(".ddz-wallet").textContent = "钱包暂时不可用，可继续单机试玩。";
    if (active) bindHandDrag(table.querySelector(".ddz-hand"));
    table.onchange=e=>{if(tokens.includes(e.target.value)){token=e.target.value;render();}};
    table.onclick=e=>{
      const b=e.target.closest("button"); if(!b)return;
      if (b.dataset.wallet) { window.DdzWallet.act(b.dataset.wallet); return; }
      if (b.dataset.action === "menu") {
        document.getElementById("menu-btn").click();
        return;
      }
      if (b.dataset.action === "room") {
        location.hash = "#/ddz/room";
        return;
      }
      if (b.dataset.action === "sound" || b.dataset.action === "test-sound") {
        const testing = b.dataset.action === "test-sound";
        const enabled = testing || !sound.enabled();
        sound.setEnabled(enabled);
        const toggle = table.querySelector('[data-action="sound"]');
        toggle.setAttribute("aria-pressed", String(enabled));
        toggle.textContent = enabled ? "音效开" : "音效关";
        if (enabled) {
          sound.unlock();
          const [line, seat] = auditions[auditionIndex++ % auditions.length];
          sound.say(line, seat).then(started => {
            if (!started && table.isConnected && sound.enabled()) {
              table.querySelector(".ddz-status").innerHTML =
                '浏览器未能播放音效。<a href="' + sound.callUrl(line, seat) + '" target="_blank" rel="noopener">打开报牌录音</a>';
            }
          });
        }
        return;
      }
      sound.unlock();
      if(b.hasAttribute("data-card") && active){
        sound.play("select");
        const c=Number(b.dataset.card);
        selectCardButton(b, !selected.has(c)); return;
      }
      switch(b.dataset.action){
        case "take": case "give": chooseLandlord(b.dataset.action==="take");break;
        case "hint": selected=new Set(suggest(g.hands[0],g.last));return render(selected.size?"已选好，可点出牌":"没有推荐牌，可点不出");
        case "bomb": {
          const bCards = pickBomb(g.hands[0], g.last);
          selected = new Set(bCards);
          return render(bCards.length ? "💣 已选中炸弹，点击出牌轰炸！" : "当前没有可压的炸弹");
        }
        case "play": case "pass":{
          const cards=b.dataset.action==="pass"?[]:Array.from(selected);
          if((!cards.length && b.dataset.action==="play") || !play(cards))return render("请选可出的牌型，并压过上家。");
          selected.clear();break;
        }
        case "next":sound.stop();deal();sound.play("select");break;
        default:return;
      }
      render();
    };
    scheduleBot();
  }
  function roomRoute() {
    return location.hash === "#/ddz/room" && roomReady;
  }
  function probeRoom() {
    fetch("/testchain", {headers: {Accept: "application/json"}, cache: "no-store", credentials: "omit"})
      .then(response => response.ok ? response.json() : null)
      .then(meta => {
        if (!meta || (meta.chainId !== 6714 && meta.chainId !== 31337)) return;
        roomReady = true;
        if (location.hash === "#/ddz/room" && window.AIL.pages.ddz) window.AIL.pages.ddz();
        else if (location.hash === "#/ddz" && document.querySelector(".ddz-table")) render();
      })
      .catch(() => { /* 普通静态站没有联机链，保持单机试玩。 */ });
  }
  function stopPractice() {
    clearTimeout(timer);
    timer = null;
    if (window.DdzWallet) window.DdzWallet.leave();
    sound.stop();
  }
  window.addEventListener("hashchange", function () {
    if (!roomRoute() && window.DdzRoom) window.DdzRoom.leave();
    if (location.hash.split("/")[1] !== "ddz") stopPractice();
  });
  window.addEventListener("pagehide", function () {
    sound.stop();
    if (window.DdzRoom) window.DdzRoom.leave();
  });
  window.addEventListener("pageshow", function (event) {
    if (event.persisted && roomRoute()) window.AIL.pages.ddz();
  });
  window.AIL.pages.ddz = function () {
    if (roomRoute()) {
      stopPractice();
      window.DdzRoom.mount({card, bindHandDrag, selectCardButton, bombInfo, pickBomb, multHeat});
      return;
    }
    if (window.DdzRoom) window.DdzRoom.leave();
    if (!game) deal();
    render();
  };
  probeRoom();
})();
