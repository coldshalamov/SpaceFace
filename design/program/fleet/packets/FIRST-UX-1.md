# FIRST-UX-1 — focus safety, honest distances, plain words (doc 25 F3, F5)

Seat: DeepSeek (OpenCode Go, max reasoning). Files: input/pause owners (src/systems/input*.js, src/ui/uiRoot.js
focus handling, src/main.js visibility handlers — find the real owners), the distance/speed formatting helpers and
their callers in src/ui/** (HUD, minimap, contact labels, objective arrows, station/chart labels), package.json
(check chain), scripts/check-plain-words.mjs, and tests. NOT: src/render/renderer.js, src/ui/screens/crucible.js,
styles/crucible.css, src/ui/swarmCabinet.js (other agents are editing those right now).

## Why
The owner plays the game in front of people tomorrow evening. Three small things a stranger notices at once:
1. **Focus loss.** Alt-Tab or clicking away must pause the game (Adventure and Swarm) and, on return, no key or
   mouse button may stay "held" (the stuck-thrust class: a held W while focus left keeps thrusting forever).
   doc 24 F2.5. One case was fixed in e7ebb0691c; make it true everywhere, including the pause menu path and
   controller.
2. **Distances lie by ten.** build_map.md chunk I item 1: "the tenfold distance mismatch is still unfixed" — the
   HUD shows ship speed in m/s and contact/objective distances in m/km that disagree by a factor of ten with how
   far things really are at that speed (e.g. a target "375 m" away takes ~20 s at "170 m/s"). Find the world-unit →
   metre conversion(s); there should be ONE helper that every displayed distance and speed uses, so speed × time =
   distance on screen. Fix the wrong side, route every caller through the one helper, delete the duplicates.
3. **Plain words in the build.** `npm run check:plain-words` exists and passes; it is not in the `check` chain that
   `check:ci` expands. Add it.

## Check (all required)
- A focused test per fix (focus-loss pause + key release; distance helper round-trip speed × time; plain-words
  wired). Run the tests of every file you touch (grep test/ for the module names); never the whole suite.
- `node scripts/ui-bench.mjs --shot=flight,flight-contacts,flight-line-target,chart-local,station-hub --walk`:
  open every PNG before and after; distances must read plausibly.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- `npm run check:sim`: top-level "sha256" equals "baselineSha256" (UI-only change must not move it).
- Commit by exact paths: `git commit -m "..." -- <your paths>`; never `git add -A`.
Receipt: what each fix changed for a player, the checks and their output.
