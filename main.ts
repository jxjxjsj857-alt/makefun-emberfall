// Emberfall — entrypoint for the make.fun roguelike deckbuilder bounty
// (Node 22, standard library only, no dependencies, no network).
//
// The game lives in game/: a complete roguelike deckbuilder in the browser.
// Three heroes climb a 14-floor branching spire to a boss, fighting turn-based
// card battles against enemies whose next move is always telegraphed. Decks
// grow one reward card at a time; elites drop relics, shops sell power,
// campfires heal or upgrade, events gamble, and death ends the run. Every run
// is seeded (shareable, plus a daily seed) with optional Ascension difficulty.
//
// This program hands the entry in: it copies game/ and screenshots/ beside
// this file into the output folder and writes dossier.json there describing
// the game for the judge. Output is deterministic: same repo, same dossier.
//
// Play locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain JS content tables, shared with the browser game
import { CARDS, ENEMIES, EVENTS, HEROES, POTIONS, RELICS } from './game/src/data.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

console.log(`Emberfall: packing game/ and screenshots/ into ${out}`);
mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

function listFiles(dir: string, base: string): { path: string; bytes: number }[] {
  const found: { path: string; bytes: number }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...listFiles(full, base));
    else if (entry.isFile()) found.push({ path: relative(base, full), bytes: statSync(full).size });
  }
  return found;
}

const screenshots = existsSync(join(here, 'screenshots'))
  ? readdirSync(join(here, 'screenshots')).filter((n) => /\.(png|jpe?g)$/i.test(n)).sort()
  : [];

const dossier = {
  title: 'Emberfall — a roguelike deckbuilder',
  summary:
    'Climb the 14-floor Ember Spire as one of three heroes. Turn-based card battles against ' +
    'enemies whose intents are always telegraphed; build your deck one reward at a time, ' +
    'collect relics and potions, choose your path through battles, elites, shops, campfires, ' +
    'events and treasure, and face the boss at the top. Seeded runs, a daily seed, Ascension ' +
    'difficulty, synthesized sound, mouse/touch/keyboard — one static page, no network.',
  how_to_play: [
    'Pick a hero (Ember Knight, Ash Rogue or Void Mage), optionally set a seed and Ascension level, and begin the climb.',
    'On the map, click a glowing node to travel: battle, elite, event, shop, campfire, treasure, then the boss.',
    'In combat you draw 5 cards and gain 3 Energy each turn. Click a card to play it; targeted cards then ask for a target.',
    'The badge above each enemy shows its intent — exactly what it will do after your turn. Block, Weak and Vulnerable are how you survive it.',
    'After each fight choose 1 of 3 reward cards (or skip). Elites always drop a relic; the boss ends the run in victory.',
    'HP, deck, gold, relics and potions persist between fights. Death is permanent; the spire reshuffles every run.',
    'Keys: 1-9 play cards, Space ends the turn, D views the deck, M mutes.',
  ],
  features: [
    '3 heroes with distinct starter decks and signature relics',
    `${Object.keys(CARDS).length} cards, every one upgradeable, across attack/skill/power and common/uncommon/rare`,
    `${Object.keys(ENEMIES).length} enemy types including 3 elites and 2 bosses, each with weighted move patterns and telegraphed intents`,
    `${Object.keys(RELICS).length} relics with real triggers (combat start, turn timers, gold, shop prices, potion drops)`,
    `${Object.keys(POTIONS).length} potions, ${EVENTS.length} branching events, shops with card removal, campfires that heal or smith`,
    'Status system: Block, Strength, Dexterity, Vulnerable, Weak, Poison, Frail, Thorns, Plating, Regeneration, Barricade',
    'Branching 14-floor map with guaranteed shop/elite placement and a boss at the top',
    'Seeded runs (same seed = same spire), daily seed, 6 Ascension difficulty levels, score and best-run tracking',
    'Synthesized WebAudio sound effects, floating combat text, card fan hand with hover raise',
    'Pure-logic engine shared between browser and Node test suite: 20 tests incl. full-run balance simulation',
  ],
  content_counts: {
    heroes: HEROES.length,
    cards: Object.keys(CARDS).length,
    enemies: Object.keys(ENEMIES).length,
    relics: Object.keys(RELICS).length,
    potions: Object.keys(POTIONS).length,
    events: EVENTS.length,
  },
  run: 'node serve.ts   # then open http://localhost:8080',
  tests: 'node tests/engine.test.mjs',
  screenshots,
  files: listFiles(join(here, 'game'), here),
};

writeFileSync(join(out, 'dossier.json'), JSON.stringify(dossier, null, 2) + '\n');
console.log(`Emberfall: dossier.json written (${screenshots.length} screenshots, ${dossier.files.length} game files)`);
