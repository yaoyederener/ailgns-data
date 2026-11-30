/* Shared Dou Dizhu card rules. Each caller owns its game state and randomness. */
(function () {
  "use strict";
  const faces = "3 4 5 6 7 8 9 10 J Q K A 2 小王 大王".split(" ");
  const rank = card => Math.floor(card / 4);

  function pattern(cards) {
    if (!Array.isArray(cards) || !cards.length || new Set(cards).size !== cards.length) return null;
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
    if (!last) return true;
    if (move.name===last.name) return move.size===last.size && move.high>last.high;
    return move.name==="王炸" || (move.name==="炸弹" && last.name!=="王炸");
  }
  function suggest(hand, last, strategy = {}) {
    // Play out immediately if possible, including when a teammate currently leads.
    if (beats(pattern(hand), last)) return hand.slice();
    if (strategy.partnerLeads) return [];
    const groups = faces.map((_, r) => hand.filter(c => rank(c) === r));
    const hasRocket = groups[13].length && groups[14].length;
    const heldBombs = groups.slice(0, 13).filter(g => g.length === 4).length + (hasRocket ? 1 : 0);
    let best = [], bestCost = Infinity;
    function consider(cards) {
      const move = pattern(cards);
      if (!beats(move, last)) return;
      let cost = move.high - 4 * cards.length;
      const isBomb = move.name === "炸弹" || move.name === "王炸";
      if (isBomb) {
        // Taking the lead is worth the bomb when the remainder can go out in one play,
        // or in bomb-rich no-shuffle hands when countering big plays / bombs.
        const remainder = hand.filter(c => !cards.includes(c));
        if (pattern(remainder)) cost += -90;
        else if (heldBombs >= 2 && last && (last.name === "炸弹" || last.size >= 4 || strategy.opponentNearFinish)) cost += 10;
        else if (heldBombs >= 3 && last) cost += 22;
        else cost += 72;
      } else {
        if (hasRocket && cards.some(c => rank(c) >= 13)) cost += 90;
        // Don't casually spend an intact bomb on four-with-wings or airplane wings.
        if (groups.some(g => g.length === 4 && g.every(c => cards.includes(c)))) cost += 60;
      }
      for (const group of groups) {
        const used = group.filter(c => cards.includes(c)).length;
        if (used && used < group.length) cost += group.length === 4 ? 100 : 10;
      }
      if (strategy.opponentNearFinish && last && !isBomb && move.high < 12 &&
          (move.name === "单张" || move.name === "对子")) {
        // Against an opponent reporting one or two cards, prefer a high block to a cheap overcall.
        cost += 32 - 2 * move.high;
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
      nextOpponentHasOne: opposing && g.hands[next].length === 1,
      opponentNearFinish: g.last && (g.lead === g.landlord) !== (g.turn === g.landlord) &&
        g.hands[g.lead].length <= 2
    });
  }
  function practiceRandomIndex(limit) {
    return Math.floor(Math.random() * limit);
  }
  function cutAndDeal(deck, randomIndex = practiceRandomIndex) {
    const cut = randomIndex(deck.length);
    const cards = deck.slice(cut).concat(deck.slice(0, cut));
    const hands = [cards.slice(0,17), cards.slice(17,34), cards.slice(34,51)];
    return {hands, bottom:cards.slice(51), turn:0, lead:0, last:null, passes:0,
      mult:1n, landlord:null, played:[], log:[], winner:null,
      plays:[0,0,0], doubles:[0,0,0], openHand:false, spring:null, bombsPlayed:0};
  }

  function collectDeck(g) {
    return g.played.concat(...g.hands);
  }

  function assignLandlord(g, seat) {
    if (!g || g.landlord !== null || !Number.isInteger(seat) || seat < 0 || seat >= g.hands.length) return false;
    g.landlord = g.turn = seat;
    g.hands[seat].push(...g.bottom);
    g.hands.forEach(hand => hand.sort((a,b)=>a-b));
    return true;
  }

  function applyDouble(g, seat, factor) {
    if (!g || g.landlord === null || g.winner !== null || g.played.length > 0) return false;
    if (!Number.isInteger(seat) || seat < 0 || seat > 2) return false;
    if (!g.doubles) g.doubles = [0, 0, 0];
    if (g.doubles[seat] !== 0) return false;
    if (factor !== 1 && factor !== 2 && factor !== 4) return false;
    g.doubles[seat] = factor;
    if (factor === 2) g.mult *= 2n;
    else if (factor === 4) g.mult *= 4n;
    return true;
  }

  function applyOpenHand(g, seat) {
    if (!g || g.landlord !== seat || g.winner !== null || g.played.length > 0 || g.openHand) return false;
    g.openHand = true;
    g.mult *= 2n;
    return true;
  }

  function applyMove(g, cards) {
    if (!g || g.landlord===null || g.winner!==null || !Array.isArray(cards)) return false;
    if (!g.plays) g.plays = [0, 0, 0];
    const who = g.turn, hand = g.hands[who];
    if (cards.length) {
      const move = pattern(cards);
      if (!beats(move,g.last) || !cards.every(c=>hand.includes(c))) return false;
      g.hands[who] = hand.filter(c=>!cards.includes(c));
      g.played.push(...cards);
      g.plays[who]++;
      g.display = {who,move,cards:cards.slice().sort((a,b)=>a-b)};
      g.last=move; g.lead=who; g.passes=0;
      if (move.name==="炸弹" || move.name==="王炸") {
        g.mult *= 2n;
        g.bombsPlayed = (g.bombsPlayed || 0) + 1;
      }
      if (!g.hands[who].length) {
        g.winner = who;
        if (who === g.landlord) {
          const farmerPlays = g.plays.reduce((s, n, i) => s + (i === g.landlord ? 0 : n), 0);
          if (farmerPlays === 0) { g.spring = "spring"; g.mult *= 2n; }
        } else if (g.plays[g.landlord] <= 1) {
          g.spring = "antispring"; g.mult *= 2n;
        }
        return true;
      }
    } else {
      if (!g.last) return false;
      if (++g.passes===2) g.last=null;
    }
    g.turn=(who+1)%3;
    return true;
  }

  function shuffleInPlace(list, randomIndex) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = randomIndex(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  function shuffledDeck(randomIndex = practiceRandomIndex) {
    const deck = Array.from({length:54}, (_,i) => i===53 ? 56 : i);
    return shuffleInPlace(deck, randomIndex);
  }

  // Tencent-style high-bomb no-shuffle deck: symmetric across all 3 seats after random cut,
  // yielding ~9-10 bombs per table (~3 bombs per seat, 0% zero-bomb hands).
  function noShuffleDeck(randomIndex = practiceRandomIndex) {
    const ranks = shuffleInPlace(Array.from({length:13}, (_, r) => r), randomIndex);
    const bombCount = 9 + randomIndex(3); // 9, 10, or 11 intact 4-card bombs
    const blocks = [];
    for (let i = 0; i < 13; i++) {
      const r = ranks[i];
      const suitCards = shuffleInPlace([r * 4, r * 4 + 1, r * 4 + 2, r * 4 + 3], randomIndex);
      if (i < bombCount) {
        blocks.push(suitCards);
      } else {
        blocks.push(suitCards.slice(0, 2), suitCards.slice(2, 4));
      }
    }
    blocks.push(shuffleInPlace([52, 56], randomIndex));
    shuffleInPlace(blocks, randomIndex);
    return blocks.flat();
  }

  function openingDeck(randomIndex = practiceRandomIndex) {
    return noShuffleDeck(randomIndex);
  }

  const engine = {faces, rank, pattern, beats, suggest, computerMove, assignLandlord, applyDouble, applyOpenHand, applyMove,
    cutAndDeal, collectDeck, shuffledDeck, noShuffleDeck, openingDeck};
  if (typeof module !== "undefined" && module.exports) module.exports = engine;
  if (typeof window !== "undefined") window.DdzEngine = engine;
})();
