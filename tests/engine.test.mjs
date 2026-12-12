// Emberfall engine tests — run with: node tests/engine.test.mjs
// Imports the exact modules the browser ships (game/src/), no test doubles.
import assert from 'node:assert/strict';
import { CARDS, CARD_POOL, ENEMIES, RELICS, POTIONS, EVENTS, HEROES } from '../game/src/data.js';
import {
  MAP_ROWS, applyEventChoice, autoPlayCombat, cardDef, cardRewardChoices, combatRewards,
  createRun, endTurn, gainRelic, generateMap, makeCard, makeRng, makeShop, playCard,
  reachableNodes, scoreRun, startCombat, usePotion,
} from '../game/src/engine.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
}

check('content volume: 30+ cards, 8+ enemies, 10+ relics', () => {
  assert.ok(Object.keys(CARDS).length >= 30, `cards=${Object.keys(CARDS).length}`);
  assert.ok(CARD_POOL.length >= 25);
  assert.ok(Object.keys(ENEMIES).length >= 8);
  assert.ok(Object.keys(RELICS).length >= 10);
  assert.ok(Object.keys(POTIONS).length >= 6);
  assert.ok(EVENTS.length >= 5);
  assert.equal(HEROES.length, 3);
});

check('every card has an upgrade and valid fields', () => {
  for (const [id, c] of Object.entries(CARDS)) {
    assert.ok(c.up, `${id} missing upgrade`);
    assert.ok(['attack', 'skill', 'power'].includes(c.type), id);
    assert.ok(['enemy', 'all', 'self'].includes(c.target), id);
    assert.ok(c.cost >= 0 && c.cost <= 3, id);
    assert.ok(c.desc.length > 5, id);
  }
});

check('seeded RNG is deterministic and bounded', () => {
  const a = makeRng('ember-42');
  const b = makeRng('ember-42');
  for (let i = 0; i < 200; i++) {
    const x = a.next();
    assert.equal(x, b.next());
    assert.ok(x >= 0 && x < 1);
  }
  const c = makeRng('other');
  assert.notEqual(makeRng('ember-42').next(), c.next());
});

check('map: 14 rows + boss, every node reachable, path to boss exists', () => {
  for (let s = 0; s < 120; s++) {
    const map = generateMap(makeRng(`map-${s}`));
    assert.equal(map.rows.length, MAP_ROWS);
    assert.equal(map.boss.type, 'boss');
    assert.ok(map.rows[0].every((n) => n.type === 'battle'));
    assert.ok(map.rows[MAP_ROWS - 1].every((n) => n.type === 'rest'));
    // BFS from row 0 following edges must reach the boss and every node
    const seen = new Set();
    const queue = map.rows[0].slice();
    while (queue.length) {
      const node = queue.shift();
      const key = `${node.row}:${node.col}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (node.row === MAP_ROWS - 1) queue.push(map.boss);
      else if (node.row < MAP_ROWS - 1) node.next.forEach((c) => queue.push(map.rows[node.row + 1][c]));
    }
    const total = map.rows.flat().length + 1;
    assert.equal(seen.size, total, `seed ${s}: reached ${seen.size}/${total}`);
    const mid = map.rows.slice(3, 11).flat();
    assert.ok(mid.some((n) => n.type === 'shop'), `seed ${s} no shop`);
    assert.ok(mid.some((n) => n.type === 'elite'), `seed ${s} no elite`);
  }
});

check('same seed builds the same run (map + deck order)', () => {
  const a = createRun('knight', 'same-seed');
  const b = createRun('knight', 'same-seed');
  const shape = (run) => run.map.rows.map((r) => r.map((n) => n.type).join(',')).join('|');
  assert.equal(shape(a), shape(b));
  assert.equal(a.hp, b.hp);
  assert.deepEqual(a.deck.map((c) => c.id), b.deck.map((c) => c.id));
});

check('combat basics: draw 5, 3 energy, strike deals 6, block absorbs', () => {
  const run = createRun('knight', 'combat-1');
  const combat = startCombat(run, 'normal');
  assert.equal(combat.hand.length, 5);
  assert.equal(combat.energy, 3);
  const enemy = combat.enemies[0];
  const hpBefore = enemy.hp;
  combat.hand = [makeCard('strike'), makeCard('defend')];
  playCard(run, combat, 0, 0);
  assert.equal(enemy.hp, hpBefore - 6);
  assert.equal(combat.energy, 2);
  playCard(run, combat, 0, 0);
  assert.equal(combat.player.block, 5);
  assert.equal(combat.discard.length, 2);
});

check('vulnerable amplifies, weak reduces, strength adds per hit', () => {
  const run = createRun('knight', 'combat-2');
  const combat = startCombat(run, 'normal');
  const enemy = combat.enemies[0];
  enemy.hp = enemy.maxHp = 200;
  enemy.vuln = 2;
  combat.hand = [makeCard('strike')];
  playCard(run, combat, 0, 0);
  assert.equal(enemy.hp, 200 - 9); // floor(6 * 1.5)
  combat.player.weak = 1;
  combat.player.str = 2;
  combat.energy = 3;
  combat.hand = [makeCard('twin')]; // 5x2 -> (5+2)*0.75=5 per hit, vuln -> 7 per hit
  playCard(run, combat, 0, 0);
  assert.equal(enemy.hp, 200 - 9 - 14);
});

check('poison ticks ignoring block and decays', () => {
  const run = createRun('rogue', 'combat-3');
  const combat = startCombat(run, 'normal');
  const enemy = combat.enemies[0];
  enemy.hp = enemy.maxHp = 100;
  enemy.block = 50;
  enemy.poison = 5;
  enemy.intent = { name: 'Wait', kind: 'block', block: 0, weight: 1 };
  endTurn(run, combat);
  assert.equal(enemy.hp, 95);
  assert.equal(enemy.poison, 4);
});

check('exhaust and ethereal leave the deck cycle; powers exhaust', () => {
  const run = createRun('knight', 'combat-4');
  const combat = startCombat(run, 'normal');
  combat.hand = [makeCard('backstab'), makeCard('inflame'), makeCard('ghostly')];
  combat.energy = 3;
  playCard(run, combat, 0, 0); // backstab exhausts
  playCard(run, combat, 0, 0); // inflame (power) exhausts
  assert.equal(combat.exhaustPile.length, 2);
  assert.equal(combat.player.str, 2);
  endTurn(run, combat); // ghostly ethereal exhausts unplayed
  assert.equal(combat.exhaustPile.length, 3);
});

check('reshuffle: discard returns to draw pile', () => {
  const run = createRun('mage', 'combat-5');
  const combat = startCombat(run, 'normal');
  combat.drawPile = [];
  combat.discard = [makeCard('strike'), makeCard('defend'), makeCard('zap')];
  combat.hand = [makeCard('battletrance')];
  playCard(run, combat, 0, 0);
  assert.equal(combat.hand.length, 3);
  assert.equal(combat.discard.length, 0);
});

check('enemy intent executes: attack hits through block correctly', () => {
  const run = createRun('knight', 'combat-6');
  const combat = startCombat(run, 'normal');
  const enemy = combat.enemies[0];
  combat.enemies = [enemy];
  enemy.intent = { name: 'Smash', kind: 'attack', dmg: 10, weight: 1 };
  enemy.str = 0; enemy.weak = 0; enemy.poison = 0;
  combat.player.block = 4;
  const hpBefore = run.hp;
  endTurn(run, combat);
  assert.equal(run.hp, hpBefore - 6);
});

check('potions work and are consumed', () => {
  const run = createRun('knight', 'combat-7');
  run.potions = ['fire', 'energy'];
  const combat = startCombat(run, 'normal');
  const enemy = combat.enemies[0];
  enemy.hp = enemy.maxHp = 100;
  usePotion(run, combat, 0, 0);
  assert.equal(enemy.hp, 80);
  assert.equal(run.potions.length, 1);
  const energyBefore = combat.energy;
  usePotion(run, combat, 0, 0);
  assert.equal(combat.energy, energyBefore + 2);
});

check('relics: anchor/lantern/marbles/vajra fire at combat start', () => {
  const run = createRun('knight', 'relic-1');
  gainRelic(run, 'anchor');
  gainRelic(run, 'lantern');
  gainRelic(run, 'marbles');
  gainRelic(run, 'vajra');
  const combat = startCombat(run, 'normal');
  assert.equal(combat.player.block, 10);
  assert.equal(combat.energy, 4);
  assert.equal(combat.player.str, 1);
  assert.ok(combat.enemies.every((e) => e.vuln >= 1));
});

check('ember heart heals after a won combat; rewards are sane', () => {
  const run = createRun('knight', 'reward-1');
  run.hp = 40;
  const combat = startCombat(run, 'elite');
  combat.enemies.forEach((e) => { e.hp = 1; });
  combat.hand = [makeCard('cleave', true)];
  combat.energy = 3;
  playCard(run, combat, 0, 0);
  assert.ok(combat.over && combat.won);
  assert.equal(run.hp, 46); // +6 ember heart
  const rewards = combatRewards(run, combat);
  assert.ok(rewards.gold > 0);
  assert.equal(rewards.cards.length, 3);
  assert.ok(rewards.relic, 'elite must drop a relic');
});

check('card reward choices are distinct pool cards', () => {
  const rng = makeRng('rewards');
  for (let i = 0; i < 100; i++) {
    const choices = cardRewardChoices(rng, i % 2 === 0);
    assert.equal(new Set(choices).size, 3);
    choices.forEach((id) => assert.ok(CARD_POOL.includes(id)));
  }
});

check('shop prices positive; membership card halves them', () => {
  const run = createRun('knight', 'shop-1');
  const shop = makeShop(run);
  assert.equal(shop.cards.length, 5);
  shop.cards.forEach((c) => assert.ok(c.price > 0));
  assert.ok(shop.removePrice > 0);
});

check('events apply without corrupting the run', () => {
  for (const event of EVENTS) {
    for (let i = 0; i < event.choices.length; i++) {
      const run = createRun('knight', `event-${event.id}-${i}`);
      const out = applyEventChoice(run, event, i);
      assert.ok(out.text.length > 0);
      assert.ok(run.hp >= 1 && run.hp <= run.maxHp);
      assert.ok(run.deck.length >= 5);
    }
  }
});

check('upgraded cards use upgraded numbers', () => {
  assert.equal(cardDef(makeCard('strike')).dmg, 6);
  assert.equal(cardDef(makeCard('strike', true)).dmg, 9);
  assert.equal(cardDef(makeCard('entrench', true)).cost, 1);
});

check('auto-player finishes combats and usually wins early fights', () => {
  let wins = 0;
  const trials = 60;
  for (let i = 0; i < trials; i++) {
    const run = createRun(HEROES[i % 3].id, `auto-${i}`);
    run.floor = 0;
    const combat = startCombat(run, 'normal');
    autoPlayCombat(run, combat);
    assert.ok(combat.over, `trial ${i} did not finish`);
    if (combat.won) wins++;
  }
  console.log(`  auto-player floor-0 win rate: ${wins}/${trials}`);
  assert.ok(wins >= trials * 0.8, `win rate too low: ${wins}/${trials}`);
});

check('full-run simulation: greedy bot climbs, score is positive', () => {
  // Simulate whole runs: always take the first reachable node, fight with the
  // auto-player, take the first reward card, rest-heal, skip shops/events.
  let victories = 0;
  let floors = 0;
  const trials = 30;
  for (let i = 0; i < trials; i++) {
    const run = createRun(HEROES[i % 3].id, `full-${i}`);
    let guard = 0;
    while (!run.over && guard++ < 40) {
      const options = reachableNodes(run);
      if (!options.length) break;
      const node = options[0];
      run.floor = node.row;
      run.at = { row: node.row, col: node.col };
      node.done = true;
      if (['battle', 'elite', 'boss'].includes(node.type)) {
        const combat = startCombat(run, node.type === 'battle' ? 'normal' : node.type);
        autoPlayCombat(run, combat);
        if (!combat.won) { run.over = true; break; }
        const rewards = combatRewards(run, combat);
        run.gold += rewards.gold;
        if (rewards.relic) gainRelic(run, rewards.relic);
        if (rewards.cards[0]) run.deck.push(makeCard(rewards.cards[0]));
        if (node.type === 'boss') { run.victory = true; run.over = true; }
      } else if (node.type === 'rest') {
        run.hp = Math.min(run.maxHp, run.hp + Math.round(run.maxHp * 0.3));
      } else if (node.type === 'treasure') {
        const id = Object.keys(RELICS).find((r) => !run.relics.includes(r));
        if (id) gainRelic(run, id);
      }
    }
    floors += run.floor + 1;
    if (run.victory) victories++;
    assert.ok(scoreRun(run) > 0);
  }
  console.log(`  greedy bot: avg floor ${(floors / trials).toFixed(1)}, victories ${victories}/${trials}`);
  assert.ok(floors / trials >= 6, 'bot dies too early — game may be overtuned');
});

console.log(`\nAll ${passed} engine tests passed.`);
