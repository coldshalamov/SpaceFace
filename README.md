# SpaceFace

A semi‑3D, top‑down space game for desktop — fly a ship, **mine** asteroids, **trade** on a living supply/demand economy, **fight** pirates, **upgrade** your ship and modules, **jump** between sectors, take **missions**, and build **passive income** (drones, hired traders, outposts) that grows while you play. Inspired by *Freelancer*, *Endless Sky*, *Star Valor*, *Rebel Galaxy*, and the *X* series.

Built with **Three.js** (true 3D meshes under a tilted top‑down camera), release-authored GLB ship parts, procedural world dressing/VFX, a DOM/CSS overlay UI, and a Web Audio mix that supports both synthesis and licensed authored sources.

---

## Quick start

Use **Node.js** and install the project dependencies for the development server.

```bash
npm ci
node server.js
```

Then open **http://localhost:8123/** in a normal browser tab.

> Tip: keep the tab focused. Browsers pause the animation loop in fully hidden/background tabs.

### Play

Double-click one of the four launchers in the repo root:

- `Play SpaceFace.bat` — the player version in the desktop app.
- `Play SpaceFace in Browser.bat` — the player version in your default browser.
- `SpaceFace Dev.bat` — the working source tree in the desktop app, every dev tool on.
- `SpaceFace Dev in Browser.bat` — the working source tree in your default browser.

The player version rebuilds itself from the source tree when it is missing or older than the source.
`node server.js` above is the same dev browser route without a launcher.

### Launch policy

Browser (`http://localhost:8123/`), Electron dev (`npm run electron`), and packaged desktop builds must boot the same player-facing game: same `src/main.js` entry, same `createGameState()` defaults, same systems, same default settings, and the same release-authored ship assets. Query-string entries such as debug probes and capture tools are tooling only; they cannot be required to see normal assets or features.

Source GLBs under `assets/ships/parts/` are authoring/build inputs. Normal play uses the release-authored runtime assets under `assets/ships/release/parts/` in both browser and desktop.

### Controls
| Action | Key |
|---|---|
| Thrust / reverse | **W / S** |
| Turn | **A / D** or **← / →** |
| Strafe | **, / .** |
| Aim / fire | **Mouse / left click** |
| Telekinesis | **Right mouse** |
| Rope | **F** to latch, **F** again to let go |
| Reel in / pay out | **[ / ]** or scroll the wheel while attached |
| Brake | **X** |
| Roll | **Space** |
| Mining beam | **G** to select, hold to mine |
| Boost | **Shift** |
| Context wheel | Hold **Q** for more actions, including countermeasures |
| Dock | **E** when the dock prompt shows; **Enter** is a secondary key |
| Local map | **M** |
| Star map | **N** |
| Tech tree | **T** |
| Missions / journal | **J** |
| Codex | **K** |
| Pause / back | **Esc** |
| Quick save / load | **F5 / F9** |
| Zoom | **Mouse wheel** while the Rope is free |

Asteroids live out in the **belt sectors** (e.g. Ceres Belt) — the starting hub is a populated station system, so jump out to a belt to mine.

---

## What's implemented

- **Flight & combat** — semi‑Newtonian thrust/drag flight, mouse‑aim, boost; lasers/autocannons/missiles with energy + heat; enemy AI archetypes (swarmer/sniper/brawler/pirate/trader/capital); 4‑layer health (hull/armor/shield/cap); loot, bounties, death + respawn.
- **Mining & cargo** — beam mining of 6 asteroid types into a volume‑capped hold; ore pickups + magnet; salvage.
- **Living economy** — 66 commodities across a real supply/demand market per station (price‑from‑stock, spreads, price impact, drift, economic events, contraband + fines). Profitable trade routes actually exist.
- **Progression** — 15 ships (T0–T5), 48 weapons and 164 modules across a 6‑type slot grid, a 35-node tech tree, shipyard + drag‑fit outfitting with live stat deltas.
- **World** — a sector jump graph, fuel + jump drive, interdiction, fog‑of‑war, route planning (Dijkstra), hazards.
- **Factions** — 14 factions, −1000..+1000 / 9‑tier reputation, hostility/aggro, price modifiers, spillover, conflict.
- **Missions** — deterministic station boards, 22 mission types (delivery, bounty, mining quota, escort, smuggling, …), objective tracking, and an 8-beat story spine arranged into four acts that teaches the systems.
- **Automation (anti‑idle)** — mining drones, hired traders on routes, outposts, fleet orders — passive income that is **capped** below active earnings, with upkeep, loss risk, and offline catch‑up.
- **Full UI** — flight HUD (vitals, throttle, radar, target panel, cargo/credits, alerts), station hub (market/shipyard/outfitting/missions/services/factions/bar), star map, tech tree, automation panel, pause/settings/save‑load/help/main menu.
- **Save/load** — versioned campaign files (IndexedDB on the hosted web build) + JSON export/import, autosave, migrations.
- **Audio system** — synthesized state-driven SFX and adaptive music today, with shared buses and an authored-source path for cues that benefit from recorded material.

---

## Project layout

```
index.html            DOM shell + Three.js importmap
server.js             zero‑dep static server
styles/ui.css         theme + layout
vendor/three.module.js
src/
  main.js             boot + bootstrap
  core/               state, event bus, registry, fixed‑timestep loop, entity, physics, rng/math
  systems/            input, flight, ai, weapons, combat, mining, cargo, economy,
                      factions, missions, world, ships, automation
  render/             renderer, camera, starfield, visualFactory, vfx
  audio/              audioSystem, synth
  save/               saveSystem, migrations, checksum
  ui/                 uiRoot, screenManager, hud, radar, … + screens/*
  data/               pure‑data catalogs (ships, weapons, modules, commodities, sectors,
                      factions, missions, tech, enemies, automation, palettes, …)
ARCHITECTURE.md       the canonical contract (state schema, event table, file manifest)
design/               current GDD/build plan plus historical design material
```

**Architecture in one breath:** a single flat `GameState`, an event bus, and registry-selected systems
(each `init(ctx)` + `update(dt, state)`) wired in a fixed order and driven by a 60 Hz fixed-timestep
loop decoupled from rendering. Content is data-driven. See [`ARCHITECTURE.md`](ARCHITECTURE.md) for
the full contract and [`docs/README.md`](docs/README.md) for task-oriented documentation routing.

Start with [AGENTS.md](AGENTS.md), the [repo map](docs/ORIENTATION.md) and the [fast checks](docs/TASK_ROUTER.md). The [build map](build_map.md) describes the [production plan](plans/first-hour/README.md) for both modes.

### Dev helpers
- `node scripts/check-data.mjs` — verify every data module's exports.
- `node scripts/check-data-refs.mjs` — verify every cross‑file ID (`ship_/wpn_/cmdty_/…`) resolves.
- In the browser console, `window.SF = { state, bus, registry, ctx }` is exposed for inspection.

---

## Optional Desktop Packaging

SpaceFace is a PC/browser game first. The browser route (`node server.js` → `http://localhost:8123/`) is the primary player-facing path. An optional **Electron** shell is included (`electron/main.cjs`) for desktop distribution; it serves the same game route on a private localhost port and opens a game window.

- **Dev** (`npm run electron`): serves the raw ES modules + importmap from the project root at the same root URL as the browser path — no build step, hot-editable source.
- **Release** (`npm run dist`): first runs `build:bundle` (esbuild) to produce a tree-shaken, minified bundle in `build/web/` (~45% smaller JS than the raw `src/`+`vendor/` tree, with three/rapier/loaders code-split into on-demand chunks), then electron-builder packages that into an installer. The Electron shell auto-detects the bundle and serves it when present.

```bash
npm install            # downloads Electron + electron-builder + esbuild (~250 MB, one time)
npm run electron       # run the desktop app (dev: raw modules)
npm run build:bundle   # build the minified bundle to build/web/ (without packaging)
npm run dist           # bundle + package a distributable (Win installer / mac dmg / linux AppImage) into dist/
```

Desktop packaging is a shell concern only. It must not change gameplay, assets, settings defaults, scenarios, renderer features, or UI reachability from the browser route.

---
