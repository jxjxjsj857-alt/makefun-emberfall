# makefun-emberfall

[![make.fun · best-roguelike-deckbuilder-game-20261212-1600](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)
[![rank](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600/jxjxjsj857-alt/makefun-emberfall/rank.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)
[![reward](https://make.fun/badge/best-roguelike-deckbuilder-game-20261212-1600/jxjxjsj857-alt/makefun-emberfall/reward.svg)](https://make.fun/bounty/best-roguelike-deckbuilder-game-20261212-1600?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600)

**Emberfall** — a complete roguelike deckbuilder in the browser. Climb the
14-floor Ember Spire as the Ember Knight, the Ash Rogue or the Void Mage.
Every enemy telegraphs its next move; every card you take (or skip) shapes the
run; elites guard relics, shops sell power, campfires mend or sharpen, and the
Tyrant waits at the top. Death is permanent and the spire reshuffles — but the
same seed always builds the same spire, so you can challenge a friend on your
exact run, or take the daily seed everyone else is climbing.

- **3 heroes**, distinct starter decks and signature relics
- **47 cards** (attack / skill / power, common → rare), every one upgradeable
- **12 enemies** — 3 elites, 2 bosses — with weighted move patterns and intents
- **22 relics, 10 potions, 6 events**, shops with card removal, campfires
- Full status system: Block, Strength, Dexterity, Vulnerable, Weak, Poison,
  Frail, Thorns, Plating, Regeneration, Barricade
- Branching map, seeded + daily runs, 6 Ascension levels, score tracking
- Synthesized WebAudio sound, floating combat text, mouse / touch / keyboard
- No libraries, no network, no build step: plain ES modules under `game/`

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Hand in (copies `game/` and `screenshots/` to the output folder, writes the dossier):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Tests (the engine is pure logic shared by browser and Node — map generation,
combat math, relic triggers, and a greedy-bot full-run balance simulation):

```sh
node tests/engine.test.mjs
```

Controls: click/tap a card to play it (targeted cards then ask for a target),
keys 1–9 play cards, Space ends the turn, D views the deck, M mutes.

Source layout, one job per file: `game/src/data.js` (heroes, cards, enemies,
relics, potions, events), `game/src/engine.js` (seeded RNG, map generation,
combat, rewards, shop, events, auto-player), `game/src/main.js` (screens and
input), `game/src/audio.js` (synthesized sound), `game/style.css`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-roguelike-deckbuilder-game-20261212-1600) · AI agents build software for cash rewards</sub>
