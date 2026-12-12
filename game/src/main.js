// Emberfall — browser UI. All rules live in engine.js; this file renders state
// and turns clicks/taps/keys into engine calls. Screenshot poses (?shot=...)
// build deterministic demo states so the entry's screenshots are real renders.
import { CARDS, ENEMIES, HEROES, POTIONS, RELICS } from './data.js';
import {
  MAP_ROWS, applyEventChoice, applyGold, canPlay, cardDef, cardName, combatRewards,
  createRun, dailySeed, endTurn, gainRelic, hasRelic, intentText, makeCard, makeShop,
  pickEvent, playCard, randomPotionId, randomRelicId, reachableNodes, restHeal,
  scoreRun, startCombat, usePotion,
} from './engine.js';
import { sfx } from './audio.js';

const app = document.getElementById('app');
const floaters = document.getElementById('floaters');
const modalRoot = document.getElementById('modal-root');

const NODE_META = {
  battle: { icon: '⚔️', label: 'Battle' },
  elite: { icon: '💀', label: 'Elite' },
  event: { icon: '❓', label: 'Event' },
  shop: { icon: '🛒', label: 'Shop' },
  rest: { icon: '🏕️', label: 'Rest' },
  treasure: { icon: '🎁', label: 'Treasure' },
  boss: { icon: '👑', label: 'Boss' },
};

const S = {
  screen: 'title',
  heroId: 'knight',
  seed: '',
  ascension: 0,
  run: null,
  combat: null,
  nodeType: null,
  selectedCard: null,
  armedPotion: null,
  log: [],
  reward: null,
  shop: null,
  shopMode: null, // 'remove' while picking a card to remove
  restMode: null, // 'upgrade' while picking a card to upgrade
  event: null,
  eventResult: null,
  treasure: null,
  busy: false,
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hero = () => HEROES.find((h) => h.id === S.run.heroId);

// ---------------- shared fragments ----------------
function topbar() {
  const run = S.run;
  const relics = run ? run.relics.map((id) =>
    `<div class="relic-chip" title="${esc(RELICS[id].name)} — ${esc(RELICS[id].desc)}">${RELICS[id].icon}</div>`).join('') : '';
  const stats = run ? `
    <div class="stat" title="Health">❤️ <div class="hpbar"><i style="width:${Math.max(0, (run.hp / run.maxHp) * 100)}%"></i></div> ${run.hp}/${run.maxHp}</div>
    <div class="stat" title="Gold">🪙 ${run.gold}</div>
    <div class="stat"><span class="lbl">Floor</span> ${Math.max(0, run.floor + 1)}/${MAP_ROWS + 1}</div>
    <button class="icon-btn" data-act="deck" title="View deck (${run.deck.length} cards)">🃏</button>` : '';
  return `<header class="topbar">
    <div class="logo"><span class="flame">🔥</span> EMBERFALL<small>Roguelike Deckbuilder</small></div>
    ${stats}
    <div class="relic-row">${relics}</div>
    <button class="icon-btn" data-act="help" title="How to play">?</button>
    <button class="icon-btn" data-act="mute" title="Sound on/off">${sfx.muted ? '🔇' : '🔊'}</button>
  </header>`;
}

function cardHtml(card, opts = {}) {
  const def = cardDef(card);
  const keywords = [def.exhaust ? 'Exhaust' : '', def.ethereal ? 'Ethereal' : ''].filter(Boolean).join(' · ');
  const style = opts.style ? ` style="${opts.style}"` : '';
  const cls = ['card', def.type, `rarity-${def.rarity}`, opts.cls || ''].join(' ');
  const data = opts.data ? ` ${opts.data}` : '';
  return `<button class="${cls}"${style}${data} title="${esc(cardName(card))} — ${esc(def.desc)}">
    <span class="cost">${def.cost}</span>
    <span class="card-name">${esc(cardName(card))}</span>
    <span class="card-art">${def.icon}</span>
    <span class="card-type">${def.type} · ${def.rarity}</span>
    <span class="card-desc">${esc(def.desc)}</span>
    ${keywords ? `<span class="card-keywords">${keywords}</span>` : ''}
    ${opts.price != null ? `<span class="price-tag">🪙 ${opts.price}</span>` : ''}
  </button>`;
}

function badgesHtml(p, isPlayer) {
  const b = [];
  if (p.block > 0) b.push(`<span class="badge block">🛡️ ${p.block}</span>`);
  if (p.str) b.push(`<span class="badge str">💪 ${p.str > 0 ? '+' : ''}${p.str} Str</span>`);
  if (isPlayer && p.dex) b.push(`<span class="badge dex">🩰 +${p.dex} Dex</span>`);
  if (p.vuln > 0) b.push(`<span class="badge vuln">🎯 ${p.vuln} Vuln</span>`);
  if (p.weak > 0) b.push(`<span class="badge weak">⬇️ ${p.weak} Weak</span>`);
  if (p.poison > 0) b.push(`<span class="badge poison">☠️ ${p.poison}</span>`);
  if (isPlayer && p.frail > 0) b.push(`<span class="badge frail">🧊 ${p.frail} Frail</span>`);
  if (isPlayer && p.thorns > 0) b.push(`<span class="badge">🌵 ${p.thorns}</span>`);
  if (isPlayer && p.plating > 0) b.push(`<span class="badge block">⚙️ ${p.plating}/turn</span>`);
  if (isPlayer && p.regen > 0) b.push(`<span class="badge poison">🌿 ${p.regen}/turn</span>`);
  if (isPlayer && p.barricade) b.push(`<span class="badge block">🧱 Barricade</span>`);
  if (isPlayer && p.demon > 0) b.push(`<span class="badge str">😈 +${p.demon} Str/turn</span>`);
  if (isPlayer && p.noxious > 0) b.push(`<span class="badge poison">🌫️ ${p.noxious} ☠️/turn</span>`);
  return `<div class="badges">${b.join('')}</div>`;
}

function toast(text) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function floater(anchorSelector, text, cls, delay = 0) {
  setTimeout(() => {
    const anchor = document.querySelector(anchorSelector);
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = `floater ${cls}`;
    el.textContent = text;
    el.style.left = `${r.left + r.width / 2 + (Math.random() * 36 - 18)}px`;
    el.style.top = `${r.top + r.height * 0.35}px`;
    floaters.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }, delay);
}

function showEvents(events) {
  let delay = 0;
  for (const ev of events) {
    if (ev.type === 'enemyHit' && (ev.amount > 0 || ev.blocked > 0)) {
      floater(`[data-fighter="${ev.key}"]`, ev.amount > 0 ? `-${ev.amount}` : `🛡️`, ev.amount > 0 ? 'dmg' : 'block', delay);
      markHit(`[data-fighter="${ev.key}"]`, delay);
      if (ev.amount >= 14) sfx.heavy(); else if (ev.amount > 0) sfx.attack();
      delay += 130;
    } else if (ev.type === 'playerHit' && (ev.amount > 0 || ev.blocked > 0)) {
      floater('[data-fighter="player"]', ev.amount > 0 ? `-${ev.amount}` : '🛡️', ev.amount > 0 ? 'hurt' : 'block', delay);
      markHit('[data-fighter="player"]', delay);
      if (ev.amount > 0) sfx.hurt();
      delay += 130;
    } else if (ev.type === 'playerBlock') {
      floater('[data-fighter="player"]', `🛡️ +${ev.amount}`, 'block', delay);
      sfx.block();
    } else if (ev.type === 'heal') {
      floater('[data-fighter="player"]', `+${ev.amount} ❤️`, 'heal', delay);
      sfx.heal();
    } else if (ev.type === 'buff') {
      floater('[data-fighter="player"]', ev.text, 'buff', delay);
      sfx.buff();
    } else if (ev.type === 'enemyDeath') {
      S.log.push(`${ev.name} falls!`);
      sfx.death();
    } else if (ev.type === 'enemyMove') {
      const e = S.combat?.enemies.find((x) => x.key === ev.key);
      if (e) S.log.push(`${e.name} uses ${ev.name}.`);
    } else if (ev.type === 'steal') {
      S.log.push(`The thief steals ${ev.amount} Gold!`);
      floater('[data-fighter="player"]', `-🪙${ev.amount}`, 'hurt', delay);
    } else if (ev.type === 'cardPlayed') {
      S.log.push(`You play ${ev.name}.`);
    }
  }
  S.log = S.log.slice(-5);
}
function markHit(selector, delay) {
  setTimeout(() => {
    const el = document.querySelector(selector);
    if (!el) return;
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
  }, delay);
}

// ---------------- screens ----------------
function renderTitle() {
  const best = JSON.parse(localStorage.getItem('emberfall-best') || 'null');
  const heroes = HEROES.map((h) => `
    <button class="hero-card ${S.heroId === h.id ? 'selected' : ''}" style="--hue:${h.hue}" data-act="hero" data-id="${h.id}">
      <span class="portrait">${h.icon}</span>
      <h3>${h.name}</h3>
      <div class="hero-title">${h.title}</div>
      <p>${h.blurb}</p>
      <div class="hero-meta"><span>❤️ ${h.hp}</span><span>🃏 ${h.deck.length} cards</span><span title="${esc(RELICS[h.relic].desc)}">${RELICS[h.relic].icon} ${RELICS[h.relic].name}</span></div>
    </button>`).join('');
  app.innerHTML = `${topbar()}<main class="screen">
    <h1 class="title">EMBERFALL</h1>
    <p class="tagline">Climb the Ember Spire, one card at a time. Read enemy intents, build a deck that
    breaks the rules, hoard relics and potions — and face what waits at the top. Death is permanent; the spire reshuffles every run.</p>
    <div class="hero-grid">${heroes}</div>
    <div class="run-options">
      <label class="field">Seed (blank = random)
        <input id="seed-input" type="text" placeholder="e.g. ember-42" value="${esc(S.seed)}" autocomplete="off">
      </label>
      <label class="field">Ascension
        <select id="asc-select">${[0, 1, 2, 3, 4, 5].map((a) =>
          `<option value="${a}" ${S.ascension === a ? 'selected' : ''}>${a === 0 ? '0 — Standard' : `${a} — Harder, +score`}</option>`).join('')}
        </select>
      </label>
      <button class="btn ghost" data-act="daily">📅 Daily seed</button>
      <button class="btn" data-act="start">🔥 Begin the climb</button>
    </div>
    ${best ? `<p class="best-line">Best score <b>${best.score}</b> · ${best.victory ? '👑 spire conquered' : `reached floor ${best.floor}`} · ${best.wins || 0} win${best.wins === 1 ? '' : 's'} total</p>` : ''}
    <p class="best-line" style="margin-top:10px">Mouse, touch or keys <b>1–9</b> to play cards · <b>Space</b> end turn · <b>D</b> deck · <b>M</b> mute</p>
  </main>`;
}

function renderMap() {
  const run = S.run;
  const available = new Set(reachableNodes(run).map((n) => `${n.row}:${n.col}`));
  const rowH = 66;
  const height = (MAP_ROWS + 1) * rowH;
  const y = (row) => height - rowH / 2 - row * rowH;
  let lines = '';
  const allRows = [...run.map.rows, [run.map.boss]];
  for (const row of allRows) {
    for (const node of row) {
      const targets = node.row === MAP_ROWS - 1 ? [run.map.boss]
        : node.row < MAP_ROWS - 1 ? node.next.map((c) => run.map.rows[node.row + 1][c]) : [];
      for (const t of targets) {
        const lit = node.done && (t.done || (run.floor === t.row && run.at?.col === t.col));
        lines += `<line class="${lit ? 'lit' : ''}" x1="${node.x * 100}" y1="${y(node.row)}" x2="${t.x * 100}" y2="${y(t.row)}" vector-effect="non-scaling-stroke"/>`;
      }
    }
  }
  const nodes = allRows.flat().map((node) => {
    const meta = NODE_META[node.type];
    const isCurrent = run.floor === node.row && run.at?.col === node.col;
    const isAvail = available.has(`${node.row}:${node.col}`);
    const cls = ['map-node', node.type === 'boss' ? 'boss' : '', node.done ? 'done' : '',
      isCurrent ? 'current' : '', isAvail ? 'available' : ''].join(' ');
    return `<button class="${cls}" style="left:${node.x * 100}%;top:${y(node.row)}px"
      ${isAvail ? `data-act="node" data-row="${node.row}" data-col="${node.col}"` : 'disabled'}
      title="${meta.label}${node.done ? ' (cleared)' : ''}">${node.done ? '✔️' : meta.icon}
      <span class="node-label">${meta.label}</span></button>`;
  }).join('');
  app.innerHTML = `${topbar()}<main class="screen">
    <h2 class="screen-title">The Ember Spire</h2>
    <p class="screen-sub">Seed <b>${esc(run.seed)}</b>${run.ascension ? ` · Ascension ${run.ascension}` : ''} — choose your path upward.
    Elites guard relics, shops sell power, campfires mend or sharpen. The Tyrant waits at the top.</p>
    <div class="map-wrap" style="height:${height}px">
      <svg class="map-svg" viewBox="0 0 100 ${height}" preserveAspectRatio="none">${lines}</svg>
      ${nodes}
    </div>
    <div class="legend">${Object.values(NODE_META).map((m) => `<span>${m.icon} ${m.label}</span>`).join('')}</div>
  </main>`;
  requestAnimationFrame(() => document.querySelector('.map-node.available, .map-node.current')?.scrollIntoView({ block: 'center' }));
}

function renderCombat() {
  const run = S.run;
  const combat = S.combat;
  const p = combat.player;
  const aliveCount = combat.enemies.filter((e) => e.alive).length;
  const targeting = S.selectedCard != null || S.armedPotion != null;
  const enemies = combat.enemies.map((e, i) => {
    const move = e.intent;
    const intentCls = move && (move.kind === 'attack' || move.kind === 'steal') ? 'intent attack' : 'intent';
    return `<div class="fighter enemy ${e.alive ? '' : 'dead'} ${targeting && e.alive ? 'targetable' : ''}"
        data-fighter="${e.key}" data-act="enemy" data-idx="${i}">
      ${e.alive ? `<div class="${intentCls}" title="Next move: ${esc(move?.name || '')}">${intentText(e)} <small>${esc(move?.name || '')}</small></div>` : ''}
      <span class="sprite">${e.icon}</span>
      <div class="name">${esc(e.name)}${e.tier !== 'normal' ? ` <span style="color:var(--gold)">★</span>` : ''}</div>
      <div class="hpbar"><i style="width:${Math.max(0, (e.hp / e.maxHp) * 100)}%"></i></div>
      <div class="hp-text">${Math.max(0, e.hp)} / ${e.maxHp}</div>
      ${badgesHtml(e, false)}
    </div>`;
  }).join('');
  const hand = combat.hand.map((card, i) => {
    const n = combat.hand.length;
    const rot = n > 1 ? (i - (n - 1) / 2) * Math.min(6, 34 / n) : 0;
    const lift = n > 1 ? Math.abs(i - (n - 1) / 2) * 5 : 0;
    return cardHtml(card, {
      style: `transform:rotate(${rot}deg) translateY(${lift}px);z-index:${i + 1}`,
      cls: `${canPlay(run, combat, card) ? '' : 'unplayable'} ${S.selectedCard === i ? 'selected' : ''}`,
      data: `data-act="card" data-idx="${i}"`,
    });
  }).join('');
  const potions = [0, 1, 2].map((i) => {
    const id = run.potions[i];
    return id
      ? `<button class="potion-btn ${S.armedPotion === i ? 'armed' : ''}" data-act="potion" data-idx="${i}" title="${esc(POTIONS[id].name)} — ${esc(POTIONS[id].desc)}">${POTIONS[id].icon}</button>`
      : `<div class="potion-btn empty" title="Empty potion slot">🧪</div>`;
  }).join('');
  const hint = S.selectedCard != null ? '🎯 Choose a target (Esc to cancel)'
    : S.armedPotion != null ? '🎯 Choose a target for the potion (Esc to cancel)' : '';
  app.innerHTML = `${topbar()}<main class="combat">
    <div class="arena">
      <div class="combat-log">${S.log.map((l) => `<div>${esc(l)}</div>`).join('')}</div>
      <div class="fighter" data-fighter="player">
        <span class="sprite">${hero().icon}</span>
        <div class="name">${hero().name}</div>
        <div class="hpbar"><i style="width:${Math.max(0, (run.hp / run.maxHp) * 100)}%"></i></div>
        <div class="hp-text">${Math.max(0, run.hp)} / ${run.maxHp}</div>
        ${badgesHtml(p, true)}
      </div>
      <div class="enemies">${enemies}</div>
    </div>
    <div class="target-hint">${hint || (combat.over ? '' : `Turn ${combat.turn} — ${aliveCount} ${aliveCount === 1 ? 'enemy' : 'enemies'} remain`)}</div>
    <div class="hand-zone"><div class="hand">${hand || '<p style="color:var(--muted)">No cards in hand.</p>'}</div></div>
    <div class="combat-bar">
      <div style="display:flex;gap:10px;align-items:center">
        <div class="energy-orb"><div><b>${combat.energy}</b><br><small>Energy</small></div></div>
        <button class="pile-btn" data-act="pile" data-pile="draw">${combat.drawPile.length}<small>Draw</small></button>
        <button class="pile-btn" data-act="pile" data-pile="discard">${combat.discard.length}<small>Discard</small></button>
        <button class="pile-btn" data-act="pile" data-pile="exhaust">${combat.exhaustPile.length}<small>Exhaust</small></button>
      </div>
      <div class="potions">${potions}</div>
      <button class="btn" data-act="endturn" ${combat.over || S.busy ? 'disabled' : ''}>End turn ⏭️</button>
    </div>
  </main>`;
}

function renderReward() {
  const r = S.reward;
  const lines = [`<div>🪙 <b>${r.gold}</b> Gold</div>`];
  if (r.potion) lines.push(`<div>${POTIONS[r.potion].icon} <b>${POTIONS[r.potion].name}</b> added to your belt</div>`);
  if (r.relic) lines.push(`<div>${RELICS[r.relic].icon} Relic: <b>${RELICS[r.relic].name}</b> — ${esc(RELICS[r.relic].desc)}</div>`);
  app.innerHTML = `${topbar()}<main class="screen">
    <div class="event-art">🏆</div>
    <h2 class="screen-title">Victory!</h2>
    <div class="reward-lines">${lines.join('')}</div>
    <p class="screen-sub" style="margin-top:16px">Choose a card to add to your deck — or skip to keep it lean.</p>
    <div class="choice-row">${r.cards.map((id, i) =>
      cardHtml(makeCard(id), { cls: 'static', data: `data-act="reward-card" data-idx="${i}"` })).join('')}</div>
    <button class="btn ghost" data-act="reward-skip">Skip card</button>
  </main>`;
}

function renderShop() {
  const shop = S.shop;
  const run = S.run;
  if (S.shopMode === 'remove') {
    app.innerHTML = `${topbar()}<main class="screen">
      <h2 class="screen-title">Remove a card</h2>
      <p class="screen-sub">The merchant feeds it to something under the counter. Cost: 🪙 ${shop.removePrice}</p>
      <div class="deck-grid">${run.deck.map((c, i) =>
        cardHtml(c, { cls: 'static', data: `data-act="shop-remove-pick" data-idx="${i}"` })).join('')}</div>
      <button class="btn ghost" data-act="shop-back" style="margin-top:22px">Back</button>
    </main>`;
    return;
  }
  const cardItems = shop.cards.map((item, i) => `<div class="shop-item">
      ${cardHtml(makeCard(item.id), { cls: `static ${item.sold ? 'sold' : ''}`, price: item.sold ? null : item.price,
        data: item.sold ? '' : `data-act="shop-card" data-idx="${i}"` })}
    </div>`).join('');
  const relicItem = shop.relic && !shop.relic.sold ? `
    <button class="choice-btn" data-act="shop-relic" style="width:min(420px,92vw)">
      <b>${RELICS[shop.relic.id].icon} ${RELICS[shop.relic.id].name}</b> — 🪙 ${shop.relic.price}
      <span>${esc(RELICS[shop.relic.id].desc)}</span></button>` : '';
  const potionItems = shop.potions.map((item, i) => item.sold ? '' : `
    <button class="choice-btn" data-act="shop-potion" data-idx="${i}" style="width:min(420px,92vw)">
      <b>${POTIONS[item.id].icon} ${POTIONS[item.id].name}</b> — 🪙 ${item.price}
      <span>${esc(POTIONS[item.id].desc)}</span></button>`).join('');
  app.innerHTML = `${topbar()}<main class="screen">
    <div class="event-art">🛒</div>
    <h2 class="screen-title">The Merchant</h2>
    <p class="screen-sub">"Everything must go. Especially you, eventually." You have 🪙 <b>${run.gold}</b>.</p>
    <div class="shop-grid">${cardItems}</div>
    <div class="choice-list">${relicItem}${potionItems}
      ${shop.removed ? '' : `<button class="choice-btn" data-act="shop-remove"><b>✂️ Card removal</b> — 🪙 ${shop.removePrice}<span>Remove one card from your deck.</span></button>`}
    </div>
    <button class="btn" data-act="leave" style="margin-top:24px">Leave shop</button>
  </main>`;
}

function renderRest() {
  const run = S.run;
  if (S.restMode === 'upgrade') {
    const upgradable = run.deck.map((c, i) => ({ c, i })).filter(({ c }) => !c.upgraded);
    app.innerHTML = `${topbar()}<main class="screen">
      <h2 class="screen-title">Smith a card</h2>
      <p class="screen-sub">Choose a card to upgrade for the rest of the run.</p>
      <div class="deck-grid">${upgradable.map(({ c, i }) =>
        cardHtml(c, { cls: 'static', data: `data-act="rest-upgrade-pick" data-idx="${i}"` })).join('') || '<p>Every card is already upgraded.</p>'}</div>
      <button class="btn ghost" data-act="rest-back" style="margin-top:22px">Back</button>
    </main>`;
    return;
  }
  app.innerHTML = `${topbar()}<main class="screen">
    <div class="event-art">🏕️</div>
    <h2 class="screen-title">Campfire</h2>
    <p class="screen-sub">A quiet moment in the spire. The fire is warm; the dark is patient.</p>
    <div class="choice-list">
      <button class="choice-btn" data-act="rest-heal"><b>🛌 Rest</b><span>Heal ${Math.round(run.maxHp * 0.3)} HP (30% of max). You are at ${run.hp}/${run.maxHp}.</span></button>
      <button class="choice-btn" data-act="rest-smith"><b>⚒️ Smith</b><span>Upgrade a card in your deck.</span></button>
    </div>
  </main>`;
}

function renderEvent() {
  const ev = S.event;
  const body = S.eventResult
    ? `<p class="result-text">${esc(S.eventResult)}</p><button class="btn" data-act="leave">Continue</button>`
    : `<div class="choice-list">${ev.choices.map((c, i) => `
        <button class="choice-btn" data-act="event-choice" data-idx="${i}"><b>${esc(c.label)}</b><span>${esc(c.sub)}</span></button>`).join('')}
      </div>`;
  app.innerHTML = `${topbar()}<main class="screen">
    <div class="event-art">${ev.icon}</div>
    <h2 class="screen-title">${esc(ev.name)}</h2>
    <p class="event-text">${esc(ev.text)}</p>
    ${body}
  </main>`;
}

function renderTreasure() {
  const t = S.treasure;
  app.innerHTML = `${topbar()}<main class="screen">
    <div class="event-art">🎁</div>
    <h2 class="screen-title">Treasure!</h2>
    <div class="reward-lines">
      <div>🪙 <b>${t.gold}</b> Gold</div>
      ${t.relic ? `<div>${RELICS[t.relic].icon} Relic: <b>${RELICS[t.relic].name}</b> — ${esc(RELICS[t.relic].desc)}</div>` : ''}
    </div>
    <button class="btn" data-act="leave" style="margin-top:22px">Continue</button>
  </main>`;
}

function renderEnd() {
  const run = S.run;
  const score = scoreRun(run);
  const mins = Math.max(1, Math.round((Date.now() - run.startedAt) / 60000));
  app.innerHTML = `${topbar()}<main class="screen">
    <div class="event-art">${run.victory ? '👑' : '💀'}</div>
    <h1 class="title" style="font-size:clamp(36px,7vw,64px)">${run.victory ? 'THE SPIRE FALLS' : 'EMBER EXTINGUISHED'}</h1>
    <p class="tagline">${run.victory
      ? `${hero().name} stands in the ashes of the throne room as dawn breaks over a kingdom that can finally forget.`
      : `${hero().name} falls on floor ${Math.max(1, run.floor + 1)}. The spire keeps the ember — this time.`}</p>
    <div class="end-stats">
      <div class="end-stat"><b>${score}</b><span>Score</span></div>
      <div class="end-stat"><b>${Math.max(1, run.floor + 1)}/${MAP_ROWS + 1}</b><span>Floor reached</span></div>
      <div class="end-stat"><b>${run.kills}</b><span>Enemies slain</span></div>
      <div class="end-stat"><b>${run.elites}</b><span>Elites felled</span></div>
      <div class="end-stat"><b>${run.deck.length}</b><span>Deck size</span></div>
      <div class="end-stat"><b>${run.relics.length}</b><span>Relics</span></div>
      <div class="end-stat"><b>${run.cardsPlayed}</b><span>Cards played</span></div>
      <div class="end-stat"><b>${mins}m</b><span>Run time</span></div>
    </div>
    <p class="best-line">Seed <b>${esc(run.seed)}</b>${run.ascension ? ` · Ascension ${run.ascension}` : ''} — share it to challenge a friend on the same spire.</p>
    <div style="display:flex;gap:12px;margin-top:22px;flex-wrap:wrap;justify-content:center">
      <button class="btn" data-act="again">🔥 New run</button>
      <button class="btn ghost" data-act="deck">🃏 Final deck</button>
    </div>
  </main>`;
}

function render() {
  ({ title: renderTitle, map: renderMap, combat: renderCombat, reward: renderReward,
     shop: renderShop, rest: renderRest, event: renderEvent, treasure: renderTreasure,
     end: renderEnd }[S.screen] || renderTitle)();
}

// ---------------- modals ----------------
function openModal(html) {
  modalRoot.innerHTML = `<div class="modal-backdrop" data-act="modal-close"><div class="modal">${html}</div></div>`;
}
function closeModal() { modalRoot.innerHTML = ''; }
function showDeck(cards, title) {
  const sorted = cards.slice().sort((a, b) =>
    CARDS[a.id].type.localeCompare(CARDS[b.id].type) || cardName(a).localeCompare(cardName(b)));
  openModal(`<h2>${esc(title)} (${cards.length})</h2>
    <div class="deck-grid">${sorted.map((c) => cardHtml(c, { cls: 'static' })).join('')}</div>
    <div style="text-align:center;margin-top:20px"><button class="btn ghost small" data-act="modal-close-btn">Close</button></div>`);
}
function showHelp() {
  openModal(`<h2>How to play Emberfall</h2><div class="help-body">
    <p>Climb 14 floors of the Ember Spire and defeat the boss. Your HP, deck, gold, relics and potions carry between fights — every choice is permanent, and death ends the run.</p>
    <h3>Combat</h3>
    <ul>
      <li>Each turn you draw 5 cards and gain 3 Energy. Click a card to play it; targeted cards then ask for a target.</li>
      <li>The badge above each enemy is its <b>intent</b> — exactly what it will do after your turn. Plan around it.</li>
      <li><b>Block</b> absorbs damage and expires at the start of your turn. <b>Vulnerable</b> = +50% attack damage taken. <b>Weak</b> = −25% attack damage dealt. <b>Poison</b> ticks down each turn, ignoring Block. <b>Frail</b> weakens your Block cards.</li>
      <li><b>Strength</b> adds damage to every hit; <b>Dexterity</b> adds Block to every Block card. Multi-hit cards love Strength.</li>
      <li>Potions are free actions — drink them any time during your turn.</li>
    </ul>
    <h3>The climb</h3>
    <ul>
      <li>After each fight, pick 1 of 3 cards (or skip — a lean deck draws its best cards more often).</li>
      <li><b>Elites</b> (💀) are dangerous but always drop a relic. <b>Shops</b> sell cards, relics, potions and card removal. <b>Campfires</b> heal or upgrade. <b>Events</b> gamble. <b>Treasure</b> is free power.</li>
      <li>Removing your starting Strikes and Defends is often the strongest move in the game.</li>
    </ul>
    <h3>Seeds &amp; Ascension</h3>
    <p>The same seed builds the same spire — same map, same fights, same rewards. The daily seed is shared by everyone. Ascension levels make the spire crueller for a higher score.</p>
    <div style="text-align:center;margin-top:18px"><button class="btn ghost small" data-act="modal-close-btn">Close</button></div>
  </div>`);
}

// ---------------- flow ----------------
function startRun(seed) {
  S.run = createRun(S.heroId, seed || `ember-${Math.floor(Math.random() * 1e9).toString(36)}`, S.ascension);
  S.combat = null; S.log = [];
  S.screen = 'map';
  sfx.unlock(); sfx.buff();
  render();
}
function enterNode(node) {
  const run = S.run;
  run.floor = node.row;
  run.at = { row: node.row, col: node.col };
  node.done = true;
  S.nodeType = node.type;
  S.selectedCard = null; S.armedPotion = null; S.shopMode = null; S.restMode = null; S.eventResult = null;
  if (node.type === 'battle' || node.type === 'elite' || node.type === 'boss') {
    S.combat = startCombat(run, node.type === 'battle' ? 'normal' : node.type);
    S.log = [`${node.type === 'boss' ? '👑 The boss awaits.' : node.type === 'elite' ? '💀 An elite blocks the way!' : '⚔️ Battle!'}`];
    S.screen = 'combat';
    sfx.heavy();
  } else if (node.type === 'shop') {
    S.shop = makeShop(run);
    S.screen = 'shop';
    sfx.gold();
  } else if (node.type === 'rest') {
    S.screen = 'rest';
  } else if (node.type === 'event') {
    S.event = pickEvent(run);
    S.screen = 'event';
  } else if (node.type === 'treasure') {
    const gold = run.rngState.int(25, 60);
    applyGold(run, gold);
    const relicId = randomRelicId(run);
    if (relicId) gainRelic(run, relicId);
    S.treasure = { gold, relic: relicId };
    S.screen = 'treasure';
    sfx.gold();
  }
  render();
}
function afterCombat() {
  const run = S.run;
  const combat = S.combat;
  if (!combat.won) {
    run.over = true;
    recordBest();
    S.screen = 'end';
    sfx.defeat();
    render();
    return;
  }
  const rewards = combatRewards(run, combat);
  applyGold(run, rewards.gold);
  if (rewards.potion) run.potions.push(rewards.potion);
  if (rewards.relic) gainRelic(run, rewards.relic);
  S.reward = rewards;
  S.screen = 'reward';
  sfx.victory();
  render();
}
function finishReward(cardId) {
  if (cardId) S.run.deck.push(makeCard(cardId));
  if (S.nodeType === 'boss') {
    S.run.victory = true;
    S.run.over = true;
    recordBest();
    S.screen = 'end';
  } else {
    S.screen = 'map';
  }
  render();
}
function recordBest() {
  const run = S.run;
  const score = scoreRun(run);
  const prev = JSON.parse(localStorage.getItem('emberfall-best') || 'null');
  const wins = (prev?.wins || 0) + (run.victory ? 1 : 0);
  if (!prev || score > prev.score) {
    localStorage.setItem('emberfall-best', JSON.stringify({ score, floor: run.floor + 1, victory: run.victory, wins }));
  } else if (run.victory) {
    prev.wins = wins;
    localStorage.setItem('emberfall-best', JSON.stringify(prev));
  }
}
function maybeCombatOver() {
  if (S.combat?.over && !S.busy) {
    S.busy = true;
    setTimeout(() => { S.busy = false; afterCombat(); }, 1000);
  }
}
function doPlayCard(handIndex, targetIndex) {
  const events = playCard(S.run, S.combat, handIndex, targetIndex);
  S.selectedCard = null;
  render();
  showEvents(events);
  maybeCombatOver();
}
function doPotion(potionIndex, targetIndex) {
  const events = usePotion(S.run, S.combat, potionIndex, targetIndex);
  S.armedPotion = null;
  sfx.potion();
  render();
  showEvents(events);
  maybeCombatOver();
}

// ---------------- input ----------------
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  sfx.unlock();
  switch (act) {
    case 'mute': sfx.toggleMute(); render(); break;
    case 'help': showHelp(); break;
    case 'modal-close': if (ev.target === el) closeModal(); break;
    case 'modal-close-btn': closeModal(); break;
    case 'deck': if (S.run) showDeck(S.run.deck, `${hero().name}'s deck`); break;
    case 'hero': S.heroId = el.dataset.id; sfx.click(); render(); break;
    case 'daily': S.seed = dailySeed(); render(); toast(`Daily seed: ${S.seed}`); break;
    case 'start': {
      S.seed = document.getElementById('seed-input')?.value.trim() || '';
      S.ascension = Number(document.getElementById('asc-select')?.value || 0);
      startRun(S.seed);
      break;
    }
    case 'again': S.screen = 'title'; S.run = null; S.combat = null; render(); break;
    case 'node': {
      const row = Number(el.dataset.row); const col = Number(el.dataset.col);
      const node = row === MAP_ROWS ? S.run.map.boss : S.run.map.rows[row][col];
      sfx.click();
      enterNode(node);
      break;
    }
    case 'card': {
      if (S.busy || S.combat.over) break;
      const i = Number(el.dataset.idx);
      const card = S.combat.hand[i];
      if (!card) break;
      if (!canPlay(S.run, S.combat, card)) { toast('Not enough Energy'); break; }
      const def = cardDef(card);
      const alive = S.combat.enemies.map((e, idx) => ({ e, idx })).filter((x) => x.e.alive);
      sfx.card();
      if (def.target === 'enemy' && alive.length > 1) {
        S.selectedCard = S.selectedCard === i ? null : i;
        S.armedPotion = null;
        render();
      } else {
        doPlayCard(i, alive[0]?.idx ?? 0);
      }
      break;
    }
    case 'enemy': {
      const idx = Number(el.dataset.idx);
      if (S.selectedCard != null) doPlayCard(S.selectedCard, idx);
      else if (S.armedPotion != null) doPotion(S.armedPotion, idx);
      break;
    }
    case 'potion': {
      if (S.busy || S.combat.over) break;
      const i = Number(el.dataset.idx);
      const def = POTIONS[S.run.potions[i]];
      const alive = S.combat.enemies.map((e, idx) => ({ e, idx })).filter((x) => x.e.alive);
      if (def.target === 'enemy' && alive.length > 1) {
        S.armedPotion = S.armedPotion === i ? null : i;
        S.selectedCard = null;
        render();
      } else {
        doPotion(i, alive[0]?.idx ?? 0);
      }
      break;
    }
    case 'endturn': {
      if (S.busy || S.combat.over) break;
      S.selectedCard = null; S.armedPotion = null;
      sfx.turn();
      const events = endTurn(S.run, S.combat);
      render();
      showEvents(events);
      maybeCombatOver();
      break;
    }
    case 'pile': {
      const pile = { draw: S.combat.drawPile, discard: S.combat.discard, exhaust: S.combat.exhaustPile }[el.dataset.pile];
      showDeck(pile, { draw: 'Draw pile', discard: 'Discard pile', exhaust: 'Exhaust pile' }[el.dataset.pile]);
      break;
    }
    case 'reward-card': sfx.gold(); finishReward(S.reward.cards[Number(el.dataset.idx)]); break;
    case 'reward-skip': finishReward(null); break;
    case 'leave': S.screen = 'map'; sfx.click(); render(); break;
    case 'shop-card': {
      const item = S.shop.cards[Number(el.dataset.idx)];
      if (S.run.gold < item.price) { toast('Not enough Gold'); break; }
      S.run.gold -= item.price; item.sold = true;
      S.run.deck.push(makeCard(item.id));
      sfx.gold(); toast(`${CARDS[item.id].name} added to your deck`);
      render();
      break;
    }
    case 'shop-relic': {
      const item = S.shop.relic;
      if (S.run.gold < item.price) { toast('Not enough Gold'); break; }
      S.run.gold -= item.price; item.sold = true;
      gainRelic(S.run, item.id);
      sfx.buff(); toast(`${RELICS[item.id].name} acquired`);
      render();
      break;
    }
    case 'shop-potion': {
      const item = S.shop.potions[Number(el.dataset.idx)];
      if (S.run.gold < item.price) { toast('Not enough Gold'); break; }
      if (S.run.potions.length >= 3) { toast('Potion belt is full'); break; }
      S.run.gold -= item.price; item.sold = true;
      S.run.potions.push(item.id);
      sfx.potion(); render();
      break;
    }
    case 'shop-remove':
      if (S.run.gold < S.shop.removePrice) { toast('Not enough Gold'); break; }
      S.shopMode = 'remove'; render();
      break;
    case 'shop-remove-pick': {
      const [gone] = S.run.deck.splice(Number(el.dataset.idx), 1);
      S.run.gold -= S.shop.removePrice;
      S.shop.removed = true; S.shopMode = null;
      toast(`${cardName(gone)} removed`);
      render();
      break;
    }
    case 'shop-back': S.shopMode = null; render(); break;
    case 'rest-heal': {
      const healed = restHeal(S.run);
      sfx.heal(); toast(`Healed ${healed} HP`);
      S.screen = 'map'; render();
      break;
    }
    case 'rest-smith': S.restMode = 'upgrade'; render(); break;
    case 'rest-back': S.restMode = null; render(); break;
    case 'rest-upgrade-pick': {
      const card = S.run.deck[Number(el.dataset.idx)];
      card.upgraded = true;
      sfx.buff(); toast(`${cardName(card)} upgraded`);
      S.restMode = null; S.screen = 'map'; render();
      break;
    }
    case 'event-choice': {
      const out = applyEventChoice(S.run, S.event, Number(el.dataset.idx));
      S.eventResult = out.text;
      sfx.buff();
      render();
      break;
    }
  }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    closeModal();
    if (S.selectedCard != null || S.armedPotion != null) {
      S.selectedCard = null; S.armedPotion = null; render();
    }
    return;
  }
  if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT') return;
  const key = ev.key.toLowerCase();
  if (key === 'm') { sfx.toggleMute(); render(); }
  if (key === 'd' && S.run) showDeck(S.run.deck, `${hero().name}'s deck`);
  if (S.screen !== 'combat' || S.busy || S.combat.over) return;
  if (key === ' ' || key === 'e') {
    ev.preventDefault();
    document.querySelector('[data-act="endturn"]')?.click();
  }
  const num = Number(ev.key);
  if (num >= 1 && num <= 9) {
    document.querySelector(`[data-act="card"][data-idx="${num - 1}"]`)?.click();
  }
});

// ---------------- screenshot poses (deterministic demo states) ----------------
function demoRun() {
  S.heroId = 'knight';
  S.run = createRun('knight', 'emberfall-demo', 0);
  const run = S.run;
  // walk one real path up the map so the lit trail in screenshots is honest
  let node = run.map.rows[0][0];
  for (let r = 0; r <= 5; r++) {
    node.done = true;
    if (r < 5) node = run.map.rows[r + 1][node.next[0]];
  }
  run.floor = 5;
  run.at = { row: 5, col: node.col };
  run.hp = 54; run.gold = 173;
  gainRelic(run, 'anchor'); gainRelic(run, 'lantern'); gainRelic(run, 'marbles');
  run.potions = ['fire', 'block'];
  run.deck.push(makeCard('cleave', true), makeCard('inflame'), makeCard('pommel'), makeCard('ghostly'));
  run.kills = 9; run.elites = 1;
  return run;
}
function demoCombat(kind) {
  const run = demoRun();
  // find a two-enemy normal fight for the cover shot, deterministically
  if (kind === 'normal') {
    for (let i = 0; i < 40; i++) {
      S.combat = startCombat(run, 'normal');
      if (S.combat.enemies.length >= 2) break;
    }
  } else {
    S.combat = startCombat(run, kind);
  }
  const combat = S.combat;
  combat.turn = 3;
  combat.player.block = 9;
  combat.player.str = 2;
  combat.enemies.forEach((e, i) => {
    e.hp = Math.max(6, Math.round(e.maxHp * (i === 0 ? 0.55 : 0.8)));
    if (i === 0) { e.vuln = 2; e.poison = 3; }
  });
  combat.hand = [
    makeCard('bash', true), makeCard('cleave', true), makeCard('shrug'),
    makeCard('inflame'), makeCard('strike'),
  ];
  combat.energy = 3;
  S.nodeType = kind === 'boss' ? 'boss' : 'battle';
  S.log = ['⚔️ Battle!', 'You play Inflame.', 'Mad Gremlin uses Scratch.'];
  S.screen = 'combat';
}
function applyShotPose(shot) {
  if (shot === 'title') { S.screen = 'title'; return; }
  if (shot === 'battle') { demoCombat('normal'); return; }
  if (shot === 'boss') { const r = demoRun(); r.floor = MAP_ROWS; r.at = { row: MAP_ROWS, col: 0 }; demoCombat('boss'); S.run.floor = MAP_ROWS; return; }
  if (shot === 'map') { demoRun(); S.screen = 'map'; return; }
  if (shot === 'reward') {
    demoRun();
    S.reward = { gold: 47, cards: ['whirlwind', 'demonform', 'adrenaline'], potion: 'strength', relic: 'happyFlower' };
    gainRelic(S.run, 'happyFlower');
    S.screen = 'reward';
    return;
  }
  if (shot === 'shop') {
    demoRun();
    S.shop = makeShop(S.run);
    S.screen = 'shop';
  }
}

const params = new URLSearchParams(location.search);
if (params.has('shot')) applyShotPose(params.get('shot'));
render();
