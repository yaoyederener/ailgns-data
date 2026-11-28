/* Local three-seat preview. All balances are simulated. */
(function () {
  "use strict";
  const sound = window.DdzSound;
  const faces = "3 4 5 6 7 8 9 10 J Q K A 2 小王 大王".split(" ");
  const suits = ["♠","♥","♣","♦"];
  const seats = ["你", "左家", "右家"];
  const tokens = ["LGNS","DAI","AiLGNS"];
  const operator = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
  const rank = card => Math.floor(card / 4);
  const face = card => (card < 52 ? suits[card % 4] : "") + faces[rank(card)];
  let game, previousDeck, token = tokens[0];
  let selected = new Set();
  let lastAnnouncement = Promise.resolve();
  const auditions = [["对十", 0], ["三个九", 2], ["炸弹", 1]];
  let auditionIndex = 0;
  function announce(text, seat) {
    lastAnnouncement = sound.say(text, seat);
    return lastAnnouncement;
  }

  function pattern(cards) {
    if (!cards.length || new Set(cards).size !== cards.length) return null;
    const counts = Array(15).fill(0);
    for (const card of cards) {
      if (!Number.isInteger(card) || card < 0 || (card > 52 && card !== 56)) return null;
      counts[rank(card)]++;
    }
    const groups = counts.map((n,r) => ({n,r})).filter(g => g.n);
    const size = cards.length;
    const type = (name, high) => ({name, high, size});
    if (size === 2 && counts[13] && counts[14]) return type("王炸",14);
    if (groups.length === 1) return type(["","单张","对子","三张","炸弹"][size],groups[0].r);
    const four = groups.find(g => g.n === 4);
    if (four && (size === 6 || (size === 8 && groups.filter(g=>g.n===2).length===2)))
      return type(size===6?"四带二":"四带两对",four.r);

    // Recognize a complete consecutive run before treating any of its triples as wings.
    const first=groups[0], top=groups[groups.length-1];
    const width=first.n;
    if (width<=3 && top.r<12 && top.r-first.r+1===groups.length &&
        groups.every(g=>g.n===width) && groups.length>=[0,5,3,2][width])
      return type(["","顺子","连对","飞机"][width],top.r);
    for (const unit of [1,2]) {
      const len=size/(3+unit);
      if (!Number.isInteger(len)) continue;
      // If several runs could be the body, use the highest legal one.
      for (let end=len===1?12:11; end>=len-1; end--) {
        const start=end-len+1;
        if (!counts.slice(start,end+1).every(n=>n===3)) continue;
        const spare=groups.filter(g=>g.r<start || g.r>end);
        if (unit===1) return type(len===1?"三带一":"飞机带单",end);
        if (spare.length===len && spare.every(g=>g.n===2))
          return type(len===1?"三带对":"飞机带对",end);
      }
    }
    return null;
  }

  function beats(move, last) {
    if (!move) return false;
    if (!last || move.name === "加炸") return true;
    if (last.name === "加炸") return false;
    if (move.name===last.name) return move.size===last.size && move.high>last.high;
    return move.name==="王炸" || (move.name==="炸弹" && last.name!=="王炸");
  }
  function suggest(hand, last, strategy = {}) {
    // Play out immediately if possible, including when a teammate currently leads.
    if (beats(pattern(hand), last)) return hand.slice();
    if (strategy.partnerLeads) return [];
    const groups = faces.map((_, r) => hand.filter(c => rank(c) === r));
    let best = [], bestCost = Infinity;
    function consider(cards) {
      const move = pattern(cards);
      if (!beats(move, last)) return;
      let cost = move.high - 4 * cards.length;
      const isBomb = move.name === "炸弹" || move.name === "王炸";
      if (isBomb) cost += 80;
      for (const group of groups) {
        const used = group.filter(c => cards.includes(c)).length;
        if (used && used < group.length) cost += group.length === 4 ? 100 : 10;
      }
      if (strategy.nextOpponentHasOne && move.name === "单张") {
        // Avoid handing the opponent an easy single. If a single is necessary, lead high.
        cost += 65 - 2 * move.high;
      }
      if (cost < bestCost) { bestCost = cost; best = cards; }
    }
    function addWings(core, count) {
      // Choose the cheapest legal wings, favoring small singletons/intact pairs.
      const spare = groups.filter(g => g.length && !core.includes(g[0]));
      for (const unit of [1, 2]) {
        const wings = [];
        const eligible = spare.filter(g => g.length >= unit)
          .sort((a,b) => (a.length - b.length) || (rank(a[0]) - rank(b[0])));
        for (const group of eligible) {
          const take = unit === 2 ? 2 : Math.min(group.length, count - wings.length);
          wings.push(...group.slice(0, take));
          if (wings.length === count * unit) {
            consider(core.concat(wings)); break;
          }
        }
      }
    }
    for (const group of groups) {
      for (let n = 1; n <= group.length; n++) consider(group.slice(0,n));
      if (group.length >= 3) addWings(group.slice(0,3), 1);
      if (group.length === 4) addWings(group, 2);
    }
    for (const width of [1,2,3]) {
      const minimum = width === 1 ? 5 : width === 2 ? 3 : 2;
      for (let start = 0; start < 12; start++) {
        const run = [];
        for (let r = start; r < 12 && groups[r].length >= width; r++) {
          run.push(...groups[r].slice(0,width));
          const length = r-start+1;
          if (length < minimum) continue;
          consider(run.slice());
          if (width === 3) addWings(run, length);
        }
      }
    }
    if (groups[13].length && groups[14].length) consider(groups[13].concat(groups[14]));
    return best;
  }
  function computerMove(g) {
    const next = (g.turn + 1) % 3;
    const opposing = (next === g.landlord) !== (g.turn === g.landlord);
    return suggest(g.hands[g.turn], g.last, {
      partnerLeads: g.last && g.turn !== g.landlord && g.lead !== g.landlord,
      nextOpponentHasOne: opposing && g.hands[next].length === 1
    });
  }
  function deal() {
    let deck=previousDeck && previousDeck.slice();
    if(!deck) {
      deck=Array.from({length:54},(_,i)=>i===53?56:i);
      for(let i=deck.length-1;i>0;i--) {
        const j=Math.floor(Math.random()*(i+1));
        [deck[i],deck[j]]=[deck[j],deck[i]];
      }
    }
    const cut=1+Math.floor(Math.random()*53);
    deck=deck.slice(cut).concat(deck.slice(0,cut));
    const hands=[deck.slice(0,17),deck.slice(17,34),deck.slice(34,51)];
    const bottom=deck.slice(51);
    game={hands,bottom,turn:0,lead:0,last:null,passes:0,mult:1n,landlord:null,played:[],log:[],winner:null};
    selected.clear();
  }
  function chooseLandlord(take) {
    game.landlord=take?0:1+Math.floor(Math.random()*2);
    game.turn=game.landlord;
    game.hands[game.turn].push(...game.bottom);
    game.hands.forEach(h=>h.sort((a,b)=>a-b));
    sound.play("bid");
    announce(take ? "叫地主" : "不叫", 0);
  }
  function play(cards, bonusBomb = false) {
    const g=game;
    if (!g || g.landlord === null || g.winner !== null || (bonusBomb && cards.length)) return false;
    const who=g.turn, hand=g.hands[who];
    const move=bonusBomb ? {name:"加炸", size:0} : pattern(cards);
    if(cards.length || bonusBomb) {
      if(!beats(move,g.last) || !cards.every(c=>hand.includes(c))) return false;
      if (!bonusBomb) {
        g.hands[who]=hand.filter(c=>!cards.includes(c));
        g.played.push(...cards);
      }
      g.log.unshift(seats[who]+" · "+move.name+(cards.length ? "　"+cards.map(face).join(" ") : ""));
      g.display={who,move,cards:cards.slice().sort((a,b)=>a-b)};
      g.last=move; g.lead=who; g.passes=0;
      if (bonusBomb || ["炸弹","王炸"].includes(move.name)) g.mult *= 2n;
      const cue = move.name === "王炸" ? "rocket" : (bonusBomb || move.name === "炸弹") ? "bomb" : "play";
      sound.play(cue);
      announce(bonusBomb ? "炸弹" : window.DdzPlayCall(cards, move), who);
      if(!g.hands[who].length) {
        g.winner=who;
        previousDeck=g.played.concat(...g.hands);
        const playerWon = (who === g.landlord) === (g.landlord === 0);
        sound.play(playerWon ? "win" : "lose", cue === "play" ? 0.12 : 0.45);
        return true;
      }
    } else {
      if(!g.last) return false;
      sound.play("pass");
      announce(window.DdzPlayCall([], null), who);
      g.log.unshift(seats[who]+" · 不出");
      if(++g.passes===2) g.last=null;
    }
    g.turn=(who+1)%3;
    if (g.turn === 0) sound.play("turn", 0.2);
    return true;
  }
  let timer;
  function scheduleBot() {
    clearTimeout(timer);
    if(game.landlord===null || game.winner!==null || game.turn===0) return;
    const scheduled = timer = setTimeout(async () => {
      await lastAnnouncement;
      if(timer !== scheduled || !document.querySelector(".ddz-table") || location.hash.split("/")[1]!=="ddz") return;
      const cards = computerMove(game);
      // Counter a nearly empty opponent. Bots can counter the player's table
      // bomb but pass on each other's table bombs so the trick can finish.
      const opponentLeads = (game.lead === game.landlord) !== (game.turn === game.landlord);
      const canCounter = game.last && (game.last.name !== "加炸" || game.lead === 0);
      const rescue = !cards.length && canCounter && opponentLeads && game.hands[game.lead].length <= 2;
      play(cards, Boolean(rescue));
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
      const gross = (i === g.landlord ? 2n : -1n) * (landlordWins ? 1n : -1n) * g.mult * 100n;
      const charge = gross > 0n ? gross * 2n / 100n : 0n;
      fee += charge;
      const net = gross - charge;
      return '<li><span>'+name+' · '+(i===g.landlord?'地主':'农民')+'</span><b class="'+(net>0n?'gain':'loss')+'">'+(net>0n?'+':'')+formatCents(net)+'</b></li>';
    });
    return '<section class="ddz-receipt"><small>本局结算 · 模拟 '+token+'</small><h3>'+(won?'胜利':'惜败')+'</h3><p>'+(landlordWins?'地主':'农民')+'获胜 · '+g.mult+' 倍</p><ul>'+rows.join('')+'</ul><details><summary>运营手续费 '+formatCents(fee)+' '+token+'</summary><code>'+operator+'</code></details><button type="button" data-action="next" class="ddz-main-action">再来一局</button></section>';
  }

  function card(c, hand) {
    const joker = c >= 52;
    const red = c === 56 || (!joker && [1,3].includes(c%4));
    const suit = joker ? '★' : suits[c%4];
    const value = joker ? (c===56?'大':'小') : faces[rank(c)];
    const attrs = 'class="ddz-paper'+(red?' red':'')+(joker?' joker':'')+'"';
    const corner = '<span class="ddz-corner"><b>'+value+'</b><i>'+suit+'</i></span>';
    const faceArt = '<span class="ddz-pip" aria-hidden="true">'+(joker?'王':suit)+'</span>';
    return hand ? '<button type="button" '+attrs+' data-card="'+c+'" aria-label="'+face(c)+'" aria-pressed="'+selected.has(c)+'">'+corner+faceArt+'</button>' : '<span '+attrs+' aria-label="'+face(c)+'">'+corner+faceArt+'</span>';
  }

  let lastShownMove;
  function selectCardButton(button, down) {
    const card = Number(button.dataset.card);
    if (down) selected.add(card);
    else selected.delete(card);
    button.setAttribute("aria-pressed", String(down));
  }
  function bindHandDrag(hand) {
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
        down:!selected.has(Number(button.dataset.card)),
        tiles:Array.from(hand.querySelectorAll("[data-card]"), b=>({b, rect:b.getBoundingClientRect()})).reverse()};
    };
    hand.onpointermove = e => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      const distance = Math.hypot(dx,dy);
      if (!drag.moved && distance < 6) return;
      if (!drag.moved) {
        hand.setPointerCapture(e.pointerId);
        selectCardButton(drag.first, drag.down);
        drag.moved = true;
        sound.unlock();
        sound.play("select");
      }
      // Sample the traveled path, so a fast swipe still picks the intervening cards.
      const steps = Math.max(1, Math.ceil(distance / 6));
      for (let i=1; i<=steps; i++) {
        const x=drag.x+dx*i/steps, y=drag.y+dy*i/steps;
        const hit=drag.tiles.find(({rect})=>x>=rect.left && x<=rect.right && y>=rect.top && y<=rect.bottom);
        if (hit) selectCardButton(hit.b,drag.down);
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
      const role = bidding?'待叫地主':g.landlord===i?'地主':'农民';
      return '<div class="ddz-seat '+(i===1?'left':'right')+(!bidding&&!done&&g.turn===i?' current':'')+'"><strong>'+seats[i]+' <small>电脑</small></strong><span>'+role+' <b>'+g.hands[i].length+'</b> 张</span></div>';
    }
    const action=(key,label,main,disabled)=>'<button type="button" data-action="'+key+'" class="'+(main?'ddz-main-action':'ddz-alt-action')+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
    const controls=bidding?action('give','不叫')+action('take','叫地主',true):action('hint','提示',false,!active)+action('pass','不出',false,!active||!g.last)+action('bonus-bomb','加炸 ×2',false,!active)+action('play','出牌',true,!active);
    const show=g.display && (g.last || done);
    const fresh=show && g.display!==lastShownMove;
    lastShownMove=g.display;
    const burst=show && ["炸弹","王炸","加炸"].includes(g.display.move.name);
    const multiplier = g.mult < 100000000n ? String(g.mult) : '2<sup>'+(g.mult.toString(2).length-1)+'</sup>';
    const soundButton='<button type="button" class="ddz-sound" data-action="sound" aria-label="牌桌音效" aria-pressed="'+sound.enabled()+'">'+(sound.enabled()?'音效开':'音效关')+'</button>';
    const bottomCards=bidding ? '<i></i><i></i><i></i>' : g.bottom.map(c=>card(c,false)).join('');
    const sortedHand=g.hands[0].slice().sort((a,b)=>b-a);
    const status='<span class="ddz-status" role="status">'+(note||title)+'</span>';
    app.innerHTML='<section class="ddz-table"><header class="ddz-top"><div class="ddz-name"><button class="ddz-menu" type="button" data-action="menu" aria-label="打开更多菜单" title="更多菜单">☰</button><div><small>无限炸弹场 · 单机试玩</small><h2>不洗牌斗地主</h2></div></div>'+
      '<div class="ddz-settings">'+soundButton+'<button type="button" class="ddz-sound" data-action="test-sound">试听报牌</button>'+
      '<label><span>模拟桌</span><select aria-label="模拟桌币种" '+(!bidding?'disabled':'')+'>'+tokens.map(t=>'<option '+(t===token?'selected':'')+'>'+t+'</option>').join("")+'</select></label></div></header>'+
      '<div class="ddz-stage"><div class="ddz-info"><div class="ddz-kitty"><small>底牌</small><div class="ddz-bottom '+(bidding?'hidden-cards':'')+'">'+bottomCards+'</div></div><div class="ddz-mult"><small>倍数</small><b>×'+multiplier+'</b></div></div>'+
      '<div class="ddz-seats">'+seat(1)+seat(2)+'</div>'+
      '<div class="ddz-trick '+(burst?'burst ':'')+(fresh?'just-played':'')+'">'+
      (burst && fresh?'<img class="ddz-blast" src="/images/ddz/bomb.webp" alt="">':'')+
      (show?'<strong>'+seats[g.display.who]+' · '+g.display.move.name+'</strong>'+(g.display.cards.length?'<div class="ddz-played" style="--count:'+g.display.cards.length+'">'+g.display.cards.map(c=>card(c,false)).join('')+'</div>':''):'')+
      status+'</div></div>'+
      '<section class="ddz-dock"><div class="ddz-self"><strong><i></i>你'+(bidding?'':g.landlord===0?' · 地主':' · 农民')+'</strong><span>'+g.hands[0].length+' 张手牌</span></div>'+
      '<div class="ddz-hand" style="--count:'+Math.max(1,sortedHand.length)+'">'+sortedHand.map(c=>card(c,true)).join('')+'</div>'+
      (!done?'<div class="ddz-controls">'+controls+'</div>':'')+'</section>'+
      (done?'<div class="ddz-result">'+receipt()+'</div>':'')+
      '<footer class="ddz-foot"><span>底分 <b>1 '+token+'</b></span><details class="ddz-bomb-rules"><summary>无限炸弹 · 规则</summary><p>每次炸弹、王炸或加炸都翻倍，无上限。轮到你时点「加炸」可以压过任何一手牌。三家都能反复加炸；加炸不消耗手牌，先出完手牌的一方获胜。</p></details><span>赢家净赢额收取 <b>2%</b></span><a href="/snd/ddz/table-voices/CREDITS.md" target="_blank" rel="noopener" style="color:inherit">配音说明</a></footer>'+
      (g.log.length?'<details class="ddz-history"><summary>本局牌谱</summary><ol>'+g.log.map(line=>'<li>'+line+'</li>').join('')+'</ol></details>':'')+'</section>';
    const table=app.firstElementChild;
    if (active) bindHandDrag(table.querySelector(".ddz-hand"));
    table.onchange=e=>{if(tokens.includes(e.target.value)){token=e.target.value;render();}};
    table.onclick=e=>{
      const b=e.target.closest("button"); if(!b)return;
      if (b.dataset.action === "menu") {
        document.getElementById("menu-btn").click();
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
              table.querySelector('[role="status"]').innerHTML =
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
        case "bonus-bomb":
          if (!active || g.turn !== 0 || !play([], true)) return;
          selected.clear();
          break;
        case "hint": selected=new Set(suggest(g.hands[0],g.last));return render(selected.size?"已选好，可点出牌":"手牌压不住，可加炸或不出");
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
  window.addEventListener("hashchange", function () {
    if (location.hash.split("/")[1] !== "ddz") {
      clearTimeout(timer);
      timer = null;
      sound.stop();
    }
  });
  window.addEventListener("pagehide", sound.stop);
  window.AIL.pages.ddz=function(){if(!game)deal();render();};
})();
