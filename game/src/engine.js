// Emberfall — game engine. Pure logic, no DOM: the same module the browser UI
// drives is imported by the Node test suite (tests/engine.test.mjs) and by the
// headless balance simulator, so what is tested is exactly what ships.

import { CARDS, CARD_POOL, ENEMIES, ENCOUNTERS, EVENTS, HEROES, POTIONS, RELICS } from './data.js';

// ---------- seeded RNG (mulberry32 over a string hash) ----------
export function hashSeed(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function makeRng(seed) {
  let a = hashSeed(seed) || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => {
      const a2 = arr.slice();
      for (let i = a2.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a2[i], a2[j]] = [a2[j], a2[i]];
      }
      return a2;
    },
    chance: (p) => next() < p,
  };
}
export function dailySeed(date = new Date()) {
  return `daily-${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

// ---------- cards ----------
let uidCounter = 1;
export function makeCard(id, upgraded = false) {
  return { uid: uidCounter++, id, upgraded, bonus: 0 };
}
export function cardDef(card) {
  const base = CARDS[card.id];
  if (!card.upgraded || !base.up) return base;
  return { ...base, ...base.up };
}
export function cardName(card) {
  return CARDS[card.id].name + (card.upgraded ? '+' : '');
}
export function rarityRoll(rng, elite = false) {
  const r = rng.next();
  const rare = elite ? 0.14 : 0.04;
  const uncommon = elite ? 0.42 : 0.34;
  if (r < rare) return 'rare';
  if (r < rare + uncommon) return 'uncommon';
  return 'common';
}
export function randomCardId(rng, rarity) {
  const pool = CARD_POOL.filter((id) => CARDS[id].rarity === rarity);
  return rng.pick(pool.length ? pool : CARD_POOL);
}
export function cardRewardChoices(rng, elite = false, n = 3) {
  const out = [];
  let guard = 0;
  while (out.length < n && guard++ < 60) {
    const id = randomCardId(rng, rarityRoll(rng, elite));
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

// ---------- run / map ----------
export const MAP_ROWS = 14; // rows 0..13, then the boss
export function generateMap(rng) {
  const rows = [];
  for (let r = 0; r < MAP_ROWS; r++) {
    const count = r === 0 ? 3 : rng.int(2, 4);
    const row = [];
    for (let i = 0; i < count; i++) {
      let type = 'battle';
      if (r === 0) type = 'battle';
      else if (r === MAP_ROWS - 1) type = 'rest';
      else {
        const roll = rng.next();
        if (roll < 0.10) type = 'elite';
        else if (roll < 0.24) type = 'event';
        else if (roll < 0.34) type = 'rest';
        else if (roll < 0.43) type = 'shop';
        else if (roll < 0.50) type = 'treasure';
      }
      // spread x positions with jitter, kept sorted so edges rarely cross
      const x = count === 1 ? 0.5 : 0.12 + (0.76 * i) / (count - 1) + (rng.next() - 0.5) * 0.06;
      row.push({ row: r, col: i, x: Math.min(0.92, Math.max(0.08, x)), type, next: [], done: false });
    }
    rows.push(row);
  }
  // guarantee at least one shop and one elite in the middle rows
  const mid = rows.slice(3, 11).flat();
  if (!mid.some((n) => n.type === 'shop')) rng.pick(mid).type = 'shop';
  if (!mid.some((n) => n.type === 'elite')) rng.pick(mid.filter((n) => n.type === 'battle')).type = 'elite';
  // edges: each node links to 1-2 nearest nodes in the next row; then repair orphans
  for (let r = 0; r < MAP_ROWS - 1; r++) {
    for (const node of rows[r]) {
      const sorted = rows[r + 1].slice().sort((a, b) => Math.abs(a.x - node.x) - Math.abs(b.x - node.x));
      node.next = [sorted[0].col];
      if (sorted[1] && rng.chance(0.45)) node.next.push(sorted[1].col);
      node.next.sort((a, b) => a - b);
    }
    for (const up of rows[r + 1]) {
      if (!rows[r].some((n) => n.next.includes(up.col))) {
        const nearest = rows[r].slice().sort((a, b) => Math.abs(a.x - up.x) - Math.abs(b.x - up.x))[0];
        nearest.next.push(up.col);
        nearest.next.sort((a, b) => a - b);
      }
    }
  }
  const boss = { row: MAP_ROWS, col: 0, x: 0.5, type: 'boss', next: [], done: false };
  for (const node of rows[MAP_ROWS - 1]) node.next = [0];
  return { rows, boss };
}

export function createRun(heroId, seed, ascension = 0) {
  const hero = HEROES.find((h) => h.id === heroId) || HEROES[0];
  const rng = makeRng(seed);
  const run = {
    heroId: hero.id, seed: String(seed), ascension,
    hp: hero.hp, maxHp: hero.hp, gold: hero.gold, energyMax: hero.energy,
    deck: hero.deck.map((id) => makeCard(id)),
    relics: [hero.relic], potions: [],
    map: generateMap(rng), floor: -1, at: null, // at = {row,col} of current node
    kills: 0, elites: 0, goldEarned: 0, cardsPlayed: 0, turns: 0,
    startedAt: Date.now(), over: false, victory: false,
    rngState: rng, // live rng for the whole run (not serialised)
  };
  if (ascension >= 1) run.hp = Math.round(run.maxHp * 0.9);
  if (ascension >= 3) run.gold = 50;
  return run;
}
export function reachableNodes(run) {
  if (run.floor < 0) return run.map.rows[0];
  if (run.floor >= MAP_ROWS) return [];
  const cur = run.floor === MAP_ROWS ? run.map.boss : run.map.rows[run.floor][run.at.col];
  if (run.floor === MAP_ROWS - 1) return [run.map.boss];
  return cur.next.map((c) => run.map.rows[run.floor + 1][c]);
}
export function scoreRun(run) {
  let s = run.floor * 60 + run.kills * 25 + run.elites * 120 + run.goldEarned;
  s += run.deck.filter((c) => c.upgraded).length * 15 + run.relics.length * 40;
  if (run.victory) s += 1000 + run.hp * 5;
  s += run.ascension * 150;
  return Math.max(0, Math.round(s));
}

// ---------- relics ----------
export function hasRelic(run, id) { return run.relics.includes(id); }
export function gainRelic(run, id) {
  if (!id || hasRelic(run, id)) return null;
  run.relics.push(id);
  if (id === 'strawberry') { run.maxHp += 7; run.hp += 7; }
  if (id === 'pear') { run.maxHp += 10; run.hp += 10; }
  if (id === 'warPaint' || id === 'whetstone') {
    const want = id === 'warPaint' ? 'skill' : 'attack';
    const pool = run.rngState.shuffle(run.deck.filter((c) => !c.upgraded && CARDS[c.id].type === want));
    pool.slice(0, 2).forEach((c) => { c.upgraded = true; });
  }
  return RELICS[id];
}
export function randomRelicId(run) {
  const pool = Object.keys(RELICS).filter((id) => !hasRelic(run, id));
  return pool.length ? run.rngState.pick(pool) : null;
}
export function randomPotionId(run) { return run.rngState.pick(Object.keys(POTIONS)); }

// ---------- combat ----------
export function startCombat(run, kind) {
  const rng = run.rngState;
  const encounter = rng.pick(ENCOUNTERS[kind] || ENCOUNTERS.normal);
  const scale = 1 + run.floor * 0.03 + run.ascension * 0.08;
  const enemies = encounter.map((id, i) => {
    const def = ENEMIES[id];
    const hp = Math.round(rng.int(def.hp[0], def.hp[1]) * (kind === 'boss' ? 1 + run.ascension * 0.1 : scale));
    const e = {
      key: `${id}-${i}`, id, name: def.name, icon: def.icon, tier: def.tier,
      hp, maxHp: hp, block: 0, str: 0, vuln: 0, weak: 0, poison: 0,
      intent: null, lastMove: null, alive: true,
    };
    e.intent = rollIntent(rng, e, true);
    return e;
  });
  const combat = {
    kind, enemies, turn: 0, over: false, won: false,
    player: {
      block: 0, str: 0, dex: 0, vuln: 0, weak: 0, frail: 0, poison: 0,
      thorns: 0, plating: 0, regen: 0, barricade: false, demon: 0, noxious: 0,
    },
    energy: 0, hand: [], drawPile: rng.shuffle(run.deck.map((c) => ({ ...c, bonus: 0 }))),
    discard: [], exhaustPile: [], attacksThisTurn: 0, log: [],
  };
  const p = combat.player;
  if (hasRelic(run, 'anchor')) p.block += 10;
  if (hasRelic(run, 'vajra')) p.str += 1;
  if (hasRelic(run, 'smoothStone')) p.dex += 1;
  if (hasRelic(run, 'bronzeScales')) p.thorns += 3;
  if (hasRelic(run, 'bloodVial')) run.hp = Math.min(run.maxHp, run.hp + 2);
  if (hasRelic(run, 'marbles')) enemies.forEach((e) => { e.vuln += 1; });
  startPlayerTurn(run, combat, true);
  return combat;
}

export function rollIntent(rng, enemy, first = false) {
  const def = ENEMIES[enemy.id];
  if (first) {
    const opener = def.moves.find((m) => m.first);
    if (opener) return opener;
  }
  const pool = def.moves.filter((m) => !m.first && m.weight > 0);
  // avoid the same non-attack move three times running; simple re-roll
  let move = weightedPick(rng, pool);
  if (move === enemy.lastMove && move.kind !== 'attack' && rng.chance(0.7)) move = weightedPick(rng, pool);
  return move;
}
function weightedPick(rng, pool) {
  const total = pool.reduce((s, m) => s + m.weight, 0);
  let r = rng.next() * total;
  for (const m of pool) { r -= m.weight; if (r <= 0) return m; }
  return pool[pool.length - 1];
}
export function intentText(enemy) {
  const m = enemy.intent;
  if (!m) return '';
  switch (m.kind) {
    case 'attack': case 'steal': {
      const per = Math.max(0, (m.dmg || 0) + enemy.str);
      return m.hits > 1 ? `${per}×${m.hits}` : `${per}`;
    }
    case 'block': return '🛡️';
    case 'buff': return '⬆️';
    case 'debuff': return '⬇️';
    case 'poison': return '☠️';
    case 'heal': return '💚';
    default: return '?';
  }
}

function drawCards(run, combat, n) {
  for (let i = 0; i < n; i++) {
    if (combat.hand.length >= 10) return;
    if (!combat.drawPile.length) {
      if (!combat.discard.length) return;
      combat.drawPile = run.rngState.shuffle(combat.discard);
      combat.discard = [];
    }
    combat.hand.push(combat.drawPile.pop());
  }
}

export function startPlayerTurn(run, combat, first = false) {
  const p = combat.player;
  combat.turn += 1;
  run.turns += 1;
  if (!p.barricade && !first) p.block = 0;
  // poison ticks on the player, regen heals
  if (p.poison > 0) { damagePlayer(run, combat, p.poison, true); p.poison -= 1; }
  if (p.regen > 0) run.hp = Math.min(run.maxHp, run.hp + p.regen);
  if (p.demon > 0 && !first) p.str += p.demon;
  if (p.noxious > 0) combat.enemies.forEach((e) => { if (e.alive) e.poison += p.noxious; });
  const keep = hasRelic(run, 'iceCream') ? combat.energy : 0;
  combat.energy = run.energyMax + keep;
  if (first && (hasRelic(run, 'lantern') || hasRelic(run, 'crackedOrb'))) combat.energy += 1;
  if (hasRelic(run, 'happyFlower') && combat.turn % 3 === 0) combat.energy += 1;
  if (hasRelic(run, 'hornCleat') && combat.turn === 2) p.block += 14;
  combat.attacksThisTurn = 0;
  let draw = 5 + (hasRelic(run, 'bottledFlame') ? 1 : 0);
  if (first && hasRelic(run, 'snakeRing')) draw += 2;
  drawCards(run, combat, draw);
  checkCombatEnd(run, combat);
}

export function damageEnemy(run, combat, enemy, amount, events, source = 'card') {
  if (!enemy.alive || amount <= 0) return 0;
  let dmg = amount;
  if (enemy.vuln > 0 && source === 'card') dmg = Math.floor(dmg * 1.5);
  const blocked = source === 'poison' ? 0 : Math.min(enemy.block, dmg);
  enemy.block -= blocked;
  const dealt = dmg - blocked;
  enemy.hp -= dealt;
  events.push({ type: 'enemyHit', key: enemy.key, amount: dealt, blocked });
  if (enemy.hp <= 0 && enemy.alive) {
    enemy.alive = false; enemy.hp = 0;
    run.kills += 1;
    if (enemy.tier === 'elite') run.elites += 1;
    events.push({ type: 'enemyDeath', key: enemy.key, name: enemy.name });
  }
  return dealt;
}
export function damagePlayer(run, combat, amount, ignoreBlock = false) {
  const p = combat.player;
  let dmg = amount;
  if (p.vuln > 0 && !ignoreBlock) dmg = Math.floor(dmg * 1.5);
  let blocked = 0;
  if (!ignoreBlock) { blocked = Math.min(p.block, dmg); p.block -= blocked; }
  const dealt = dmg - blocked;
  run.hp -= dealt;
  if (run.hp <= 0) { run.hp = 0; combat.over = true; combat.won = false; }
  return { dealt, blocked };
}

export function canPlay(run, combat, card) {
  return !combat.over && cardDef(card).cost <= combat.energy;
}

// Play hand[index] at enemies[targetIndex] (ignored for self/all cards).
// Returns an events array the UI animates; state is mutated in place.
export function playCard(run, combat, handIndex, targetIndex = 0) {
  const events = [];
  const card = combat.hand[handIndex];
  if (!card || combat.over) return events;
  const def = cardDef(card);
  if (def.cost > combat.energy) return events;
  combat.energy -= def.cost;
  combat.hand.splice(handIndex, 1);
  run.cardsPlayed += 1;
  const p = combat.player;
  const targets = def.target === 'all'
    ? combat.enemies.filter((e) => e.alive)
    : def.target === 'enemy'
      ? [combat.enemies[targetIndex]].filter((e) => e && e.alive)
      : [];
  if (def.type === 'attack') combat.attacksThisTurn += 1;

  if (def.block) {
    const gain = Math.max(0, def.block + p.dex - (p.frail > 0 ? Math.floor(def.block * 0.25) : 0));
    p.block += gain;
    events.push({ type: 'playerBlock', amount: gain });
  }
  if (def.special === 'entrench') { p.block *= 2; events.push({ type: 'playerBlock', amount: p.block }); }
  if (def.str) { p.str += def.str; events.push({ type: 'buff', text: `+${def.str} Strength` }); }
  if (def.dex) { p.dex += def.dex; events.push({ type: 'buff', text: `+${def.dex} Dexterity` }); }
  if (def.thorns) p.thorns += def.thorns;
  if (def.plating) p.plating += def.plating;
  if (def.regen) p.regen += def.regen;
  if (def.special === 'barricade') p.barricade = true;
  if (def.special === 'demon') p.demon += 2;
  if (def.special === 'demonUp') p.demon += 3;
  if (def.special === 'noxious') p.noxious += 2;
  if (def.special === 'noxiousUp') p.noxious += 3;
  if (def.special === 'limitbreak') { p.str *= 2; events.push({ type: 'buff', text: 'Strength doubled!' }); }
  if (def.heal) { run.hp = Math.min(run.maxHp, run.hp + def.heal); events.push({ type: 'heal', amount: def.heal }); }
  if (def.selfDmg) { const r = damagePlayer(run, combat, def.selfDmg, true); events.push({ type: 'playerHit', amount: r.dealt }); }
  if (def.energy) combat.energy += def.energy;

  for (const enemy of targets) {
    if (def.dmg) {
      let per = def.dmg + (card.bonus || 0);
      if (def.special === 'heavy') per += p.str * 2;
      else if (def.special === 'heavyUp') per += p.str * 4;
      per += p.str;
      if (p.weak > 0) per = Math.floor(per * 0.75);
      per = Math.max(0, per);
      let hits = def.hits || 1;
      if (def.special === 'finisher') hits = Math.max(1, combat.attacksThisTurn);
      let totalDealt = 0;
      for (let h = 0; h < hits && enemy.alive; h++) {
        totalDealt += damageEnemy(run, combat, enemy, per, events);
      }
      if (def.special === 'reaper' && totalDealt > 0) {
        run.hp = Math.min(run.maxHp, run.hp + totalDealt);
        events.push({ type: 'heal', amount: totalDealt });
      }
      if (def.special === 'feed' && !enemy.alive) {
        const gain = card.upgraded ? 4 : 3;
        run.maxHp += gain; run.hp += gain;
        events.push({ type: 'buff', text: `+${gain} Max HP` });
      }
    }
    if (!enemy.alive) continue;
    if (def.vuln) enemy.vuln += def.vuln;
    if (def.weak) enemy.weak += def.weak;
    if (def.poison) enemy.poison += def.poison;
    if (def.special === 'catalyst') enemy.poison *= 2;
    if (def.special === 'catalystUp') enemy.poison *= 3;
  }
  if (def.special === 'rampage') card.bonus = (card.bonus || 0) + 5;
  if (def.special === 'rampageUp') card.bonus = (card.bonus || 0) + 8;
  if (def.draw) drawCards(run, combat, def.draw);

  if (def.type === 'power' || def.exhaust) combat.exhaustPile.push(card);
  else combat.discard.push(card);
  events.push({ type: 'cardPlayed', name: cardName(card) });
  checkCombatEnd(run, combat);
  return events;
}

export function usePotion(run, combat, potionIndex, targetIndex = 0) {
  const events = [];
  const id = run.potions[potionIndex];
  if (!id || combat.over) return events;
  run.potions.splice(potionIndex, 1);
  const p = combat.player;
  const target = combat.enemies[targetIndex];
  switch (id) {
    case 'fire': if (target) damageEnemy(run, combat, target, 20, events, 'potion'); break;
    case 'explosive': combat.enemies.filter((e) => e.alive).forEach((e) => damageEnemy(run, combat, e, 10, events, 'potion')); break;
    case 'block': p.block += 12; events.push({ type: 'playerBlock', amount: 12 }); break;
    case 'strength': p.str += 2; break;
    case 'dex': p.dex += 2; break;
    case 'energy': combat.energy += 2; break;
    case 'swift': drawCards(run, combat, 3); break;
    case 'heal': { const h = Math.round(run.maxHp * 0.2); run.hp = Math.min(run.maxHp, run.hp + h); events.push({ type: 'heal', amount: h }); break; }
    case 'poison': if (target && target.alive) target.poison += 6; break;
    case 'fear': if (target && target.alive) target.weak += 3; break;
  }
  events.push({ type: 'potion', name: POTIONS[id].name });
  checkCombatEnd(run, combat);
  return events;
}

export function endTurn(run, combat) {
  const events = [];
  if (combat.over) return events;
  const p = combat.player;
  // ethereal cards exhaust, the rest discard
  for (const card of combat.hand) {
    if (cardDef(card).ethereal) combat.exhaustPile.push(card);
    else combat.discard.push(card);
  }
  combat.hand = [];
  if (p.plating > 0) p.block += p.plating;

  for (const enemy of combat.enemies) {
    if (!enemy.alive || combat.over) continue;
    // poison ticks before the enemy acts
    if (enemy.poison > 0) {
      damageEnemy(run, combat, enemy, enemy.poison, events, 'poison');
      enemy.poison -= 1;
      if (!enemy.alive) continue;
    }
    enemy.block = 0;
    const move = enemy.intent;
    enemy.lastMove = move;
    events.push({ type: 'enemyMove', key: enemy.key, name: move.name });
    if (move.block) enemy.block += move.block;
    if (move.str) enemy.str += move.str;
    if (move.heal) enemy.hp = Math.min(enemy.maxHp, enemy.hp + move.heal);
    if (move.weak) p.weak += move.weak;
    if (move.vuln) p.vuln += move.vuln;
    if (move.frail) p.frail += move.frail;
    if (move.poison) p.poison += move.poison;
    if (move.steal) {
      const stolen = Math.min(run.gold, move.steal);
      run.gold -= stolen;
      if (stolen) events.push({ type: 'steal', amount: stolen });
    }
    if (move.dmg) {
      let per = Math.max(0, move.dmg + enemy.str);
      if (enemy.weak > 0) per = Math.floor(per * 0.75);
      const hits = move.hits || 1;
      for (let h = 0; h < hits && !combat.over; h++) {
        const r = damagePlayer(run, combat, per);
        events.push({ type: 'playerHit', amount: r.dealt, blocked: r.blocked });
        if (p.thorns > 0 && enemy.alive) damageEnemy(run, combat, enemy, p.thorns, events, 'thorns');
      }
    }
    if (enemy.vuln > 0) enemy.vuln -= 1;
    if (enemy.weak > 0) enemy.weak -= 1;
    if (enemy.alive) enemy.intent = rollIntent(run.rngState, enemy);
  }
  if (p.vuln > 0) p.vuln -= 1;
  if (p.weak > 0) p.weak -= 1;
  if (p.frail > 0) p.frail -= 1;
  checkCombatEnd(run, combat);
  if (!combat.over) startPlayerTurn(run, combat);
  return events;
}

export function checkCombatEnd(run, combat) {
  if (combat.over) return;
  if (run.hp <= 0) { combat.over = true; combat.won = false; run.over = true; return; }
  if (combat.enemies.every((e) => !e.alive)) {
    combat.over = true; combat.won = true;
    if (hasRelic(run, 'emberHeart')) run.hp = Math.min(run.maxHp, run.hp + 6);
    if (hasRelic(run, 'meatBone') && run.hp <= run.maxHp / 2) run.hp = Math.min(run.maxHp, run.hp + 12);
  }
}

// ---------- rewards / shop / rest / events ----------
export function combatRewards(run, combat) {
  const rng = run.rngState;
  let gold = combat.enemies.reduce((s, e) => {
    const g = ENEMIES[e.id].gold;
    return s + rng.int(g[0], g[1]);
  }, 0);
  if (hasRelic(run, 'goldenIdol')) gold = Math.round(gold * 1.25);
  const potion = (hasRelic(run, 'beastStatue') || rng.chance(0.4)) && run.potions.length < 3
    ? randomPotionId(run) : null;
  return {
    gold,
    cards: cardRewardChoices(rng, combat.kind !== 'normal'),
    potion,
    relic: combat.kind === 'elite' || combat.kind === 'boss' ? randomRelicId(run) : null,
  };
}
export function applyGold(run, amount) {
  run.gold += amount;
  if (amount > 0) run.goldEarned += amount;
}

export function makeShop(run) {
  const rng = run.rngState;
  const discount = hasRelic(run, 'memberCard') ? 0.5 : 1;
  const price = (base) => Math.round(base * discount * (0.9 + rng.next() * 0.2));
  const cards = cardRewardChoices(rng, true, 5).map((id) => ({
    id, price: price({ common: 50, uncommon: 75, rare: 150 }[CARDS[id].rarity] || 50), sold: false,
  }));
  const relicId = randomRelicId(run);
  const potions = [0, 1].map(() => ({ id: randomPotionId(run), price: price(50), sold: false }));
  return {
    cards, potions,
    relic: relicId ? { id: relicId, price: price(160), sold: false } : null,
    removePrice: price(75), removed: false,
  };
}

export function restHeal(run) {
  const amount = Math.round(run.maxHp * 0.3);
  run.hp = Math.min(run.maxHp, run.hp + amount);
  return amount;
}

export function pickEvent(run) {
  return run.rngState.pick(EVENTS);
}
export function applyEventChoice(run, event, choiceIndex) {
  const choice = event.choices[choiceIndex];
  const rng = run.rngState;
  const out = { text: '', card: null, relic: null };
  switch (choice.effect) {
    case 'healPct': {
      const h = Math.round(run.maxHp * choice.amount);
      run.hp = Math.min(run.maxHp, run.hp + h);
      out.text = `Warmth returns to your limbs. Healed ${h} HP.`;
      break;
    }
    case 'goldHp':
      applyGold(run, choice.gold);
      run.hp = Math.max(1, run.hp + choice.hp);
      out.text = `You take ${choice.gold} Gold. It costs you ${-choice.hp} HP.`;
      break;
    case 'upgradeRandom': {
      const pool = run.deck.filter((c) => !c.upgraded);
      if (pool.length) { const c = rng.pick(pool); c.upgraded = true; out.card = c; out.text = `${cardName(c)} gleams, reforged.`; }
      else out.text = 'Every card already gleams.';
      break;
    }
    case 'removeRandomGold': {
      if (run.deck.length > 5) {
        const [gone] = run.deck.splice(rng.int(0, run.deck.length - 1), 1);
        applyGold(run, choice.gold);
        out.text = `${cardName(gone)} melts into ${choice.gold} Gold.`;
      } else out.text = 'Your deck is too thin to melt.';
      break;
    }
    case 'gamble':
      if (run.gold < choice.cost) { out.text = 'You cannot cover the bet.'; break; }
      run.gold -= choice.cost;
      if (rng.chance(0.5)) { applyGold(run, choice.win); out.text = `The cinders grin. You win ${choice.win} Gold!`; }
      else out.text = 'The cinders shrug. The house keeps your 50 Gold.';
      break;
    case 'hpRelic': {
      run.hp = Math.max(1, run.hp + choice.hp);
      const id = randomRelicId(run);
      if (id) { gainRelic(run, id); out.relic = id; out.text = `Blood for treasure: ${RELICS[id].name}.`; }
      else out.text = 'Nothing left to buy.';
      break;
    }
    case 'rareCard': {
      const id = randomCardId(rng, 'rare');
      const card = makeCard(id);
      run.deck.push(card);
      out.card = card;
      out.text = `You memorise ${cardName(card)} from your own future.`;
      break;
    }
    case 'healGold':
      run.hp = Math.min(run.maxHp, run.hp + choice.heal);
      applyGold(run, choice.gold);
      out.text = `The fire is warm. Healed ${choice.heal} HP, found ${choice.gold} Gold.`;
      break;
    case 'duplicateRandom': {
      const c = rng.pick(run.deck);
      const copy = makeCard(c.id, c.upgraded);
      run.deck.push(copy);
      out.card = copy;
      out.text = `Now there are two of ${cardName(copy)}.`;
      break;
    }
    case 'potionMaxHp': {
      run.maxHp += choice.amount; run.hp += choice.amount;
      if (run.potions.length < 3) { const id = randomPotionId(run); run.potions.push(id); out.text = `You surface with a ${POTIONS[id].name} and +${choice.amount} Max HP.`; }
      else out.text = `You surface stronger: +${choice.amount} Max HP.`;
      break;
    }
    case 'removeRandom': {
      if (run.deck.length > 5) {
        const [gone] = run.deck.splice(rng.int(0, run.deck.length - 1), 1);
        out.text = `The well swallows ${cardName(gone)}.`;
      } else out.text = 'Your deck is too thin to feed it.';
      break;
    }
    default:
      out.text = 'You walk on. The spire keeps its secrets.';
  }
  return out;
}

// A greedy auto-player used by the balance simulator and tests: plays every
// affordable card (attacks at the weakest enemy), drinks a heal potion when
// desperate, then ends the turn. Not smart — just a floor for "is it winnable".
export function autoPlayCombat(run, combat, maxTurns = 60) {
  let guard = 0;
  while (!combat.over && guard++ < maxTurns) {
    let acted = true;
    let inner = 0;
    while (acted && !combat.over && inner++ < 30) {
      acted = false;
      // heal potion when low
      const healIdx = run.potions.indexOf('heal');
      if (healIdx >= 0 && run.hp < run.maxHp * 0.3) { usePotion(run, combat, healIdx); acted = true; continue; }
      // prefer block when a big hit is coming and we have none
      const incoming = combat.enemies.filter((e) => e.alive && e.intent && e.intent.dmg)
        .reduce((s, e) => s + (e.intent.dmg + e.str) * (e.intent.hits || 1), 0);
      const order = combat.hand.map((c, i) => i).sort((a, b) => {
        const da = cardDef(combat.hand[a]); const db = cardDef(combat.hand[b]);
        const score = (d) => (d.type === 'power' ? 3 : 0)
          + (incoming > combat.player.block + 4 && d.block ? 2 : 0)
          + (d.dmg ? 1 : 0) - d.cost * 0.1;
        return score(db) - score(da);
      });
      for (const i of order) {
        const card = combat.hand[i];
        if (!card || !canPlay(run, combat, card)) continue;
        const def = cardDef(card);
        if (def.selfDmg && run.hp <= def.selfDmg + 2) continue;
        const alive = combat.enemies.map((e, idx) => ({ e, idx })).filter((x) => x.e.alive);
        if (!alive.length) break;
        const target = alive.sort((a, b) => a.e.hp - b.e.hp)[0].idx;
        playCard(run, combat, i, target);
        acted = true;
        break;
      }
    }
    if (!combat.over) endTurn(run, combat);
  }
  return combat;
}
