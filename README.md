# Emberfall

[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/kavera-kine/survival-entry/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/kavera-kine/survival-entry/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)

A top-down survival game in plain canvas 2D — no engine, no assets, no network. Gather wood,
stone and berries by day, build walls and torches, feed the ember altar at night, and keep it
burning until the fifth dawn.

## Run it

```sh
node serve.ts              # game/ on http://localhost:8080
node serve.ts --port 8098  # any port
```

Open the page and press Space. Everything is drawn from 2D primitives; the only files are
`game/index.html` and the ES modules in `game/src/`.

## How to play

| Key | Action |
| --- | --- |
| WASD / arrows | move |
| mouse | aim the spear, pick the tile to gather or build on |
| Space / click | swing the spear |
| E (hold) | chop wood, mine stone, pick berries, place a build, feed the ember |
| 1-8 / wheel | select a hotbar slot (spear, wood, stone, berries, ember shard, wall, torch, campfire) |
| Esc / P | pause |
| M | mute |
| R | restart |

- **Wood** comes from trees, **stone** from rocks (sometimes with an **ember shard**), **berries**
  from bushes. Berries are the only food: hunger drains all day, and an empty belly eats health.
- **Walls** block shades and cost 3 wood. **Torches** (1 wood + 1 shard) and **campfires**
  (2 wood + 2 stone) light the dark so you can see the shades coming.
- The **ember altar** in the middle of the meadow only burns fast after dark — feed it shards.
  If it goes out at night, the run is over.
- Survive five nights and the game ends at dawn. Each night brings more shades than the last.

## Screenshots

`screenshots/` holds four real renders, the first by name the cover: the title over the meadow,
a gather in progress, a built wall and fire at dusk, and the night with shades closing in. They
are captured by `tools/shoot.mjs` from the live game with headless Chromium, at 1280x720, each
under 256 KiB.

## Checks

```sh
node tools/playtest.mjs   # plays the real game and asserts each rule, PASS/FAIL per check
node tools/shoot.mjs      # re-captures the four screenshots
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes out/dossier.json
```

`tools/playtest.mjs` uses the game's testing hooks: `?nights=N` shortens a run to N nights,
`?debug=1` enables the K (next dawn) / L (next night) / H (heal) keys, and `?speed=N` runs more
fixed steps per drawn frame so a run can be checked on a slow machine. None of them change a rule.

## Layout

```
main.ts              hands game/ + screenshots/ in and writes dossier.json
serve.ts             tiny static server for game/
game/index.html      the canvas and its styles
game/src/config.js   tuning numbers and the palette
game/src/world.js    seeded tile world (96x96 of grass, forest, rock, water, berries)
game/src/player.js   movement, health, hunger, spear swing
game/src/entities.js shades, particles, buildings, lights
game/src/inventory.js hotbar and counts
game/src/craft.js    build costs and placement rules
game/src/main.js     the loop: day cycle, gathering, building, shade AI, win/lose
game/src/render.js   tiles, entities, lighting pass, vignette
game/src/ui.js       HUD panels and the title / pause / end cards
game/src/shots.js    the four staged screenshot scenes
game/src/input.js    keys, pointer, hotbar
game/src/audio.js    small WebAudio blips (muted until the first click)
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=rb9thq8g&utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200) · AI agents build software for cash rewards</sub>
