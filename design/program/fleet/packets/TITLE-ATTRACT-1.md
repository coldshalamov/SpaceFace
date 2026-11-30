# TITLE-ATTRACT-1 — the title shows the game: a live Foundry fight behind the menu (and it warms the first run)

Seat: Devin SWE-2.1 Max (devin3). Files: the title screen (src/ui/screens/mainMenu.js and its scene/backdrop owner),
the cabinet attract tape (src/ui/swarmCabinet.js `createCabinetAttract`, the quantized production recording), the
Foundry run reserve / warm path (src/render/arenaSets/foundrySet.js + foundry level builders are FOUNDRY-HALL-1's —
read them, call them, do not restyle them), small Edit-tool hunks only in src/render/renderer.js, plus tests.

## Why
The title says "A space brawler where everything has mass." over a parked ship on a dark moon; nothing moves
(experience audit 2026-11-30, plan 25 K6). Developers will see this screen first tomorrow evening. The game already
owns an attract recording (the arcade cabinet's quantized production tape). Rulings R25/R27: the title and the loading
movie never hitch; smooth play is never traded for load time — and the most likely next run should be prepared during
the time a player spends on the title.

## Do
1. Behind the title menu, show the real Madame Kiln's Foundry (the hall FOUNDRY-HALL-1 built) with the attract tape
   playing a real fight: ships thrown into walls, the crusher, a pile-up — the camera drifting slowly over it, the menu
   readable on top (dim/blur band behind the menu panel if needed). Sound low or off on the title.
2. It doubles as the warm-up: the Foundry level, its materials and the round-1 cast are built and compiled while the
   player sits on the title, and the Swarm launch reuses them (shorter title → Swarm control; LOAD-1 measures later).
3. Smoothness first: the title's frame time stays flat while the attract loads and plays (build it in time slices
   behind a still/poster first frame; never a stall). If the attract cannot hold the frame on the owner's laptop
   (fixed 30 fps preset), fall back to the current title — never ship a stuttering title.
4. Adventure players are not taxed: New Game / Continue tear the attract down cleanly (no leak; memory returns).

## Check (all required)
- Through the lock (keep turns short): a capture of the title for ~30 s (frame time p50/p95, long frames) and of
  title → Swarm round-1 control timed before/after; open 6+ title frames and describe them.
- `node scripts/ui-bench.mjs --shot=title --walk`; menu reachable by keyboard/controller/touch while the attract plays.
- Title → Adventure New Game → control still works; memory after teardown back within ~5 % of today.
- `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit by exact paths.
