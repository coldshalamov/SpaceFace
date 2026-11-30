# FIRST-PICTURE-1 — the first thirty seconds sell a space brawler

Seat: Ember (muse). Files: the boot splash and loader (find them: src/ui/bootVisualizer.js, src/ui/loading*.js,
src/ui/loadingPresenter.js ~:158, index.html boot markup, styles for those), the Swarm arena name strings in
src/data/** (arena/round naming), plus tests. NOT: src/render/renderer.js, src/ui/screens/crucible.js,
styles/crucible.css, src/ui/swarmCabinet.js (other agents' live work — if a fix needs those, list it in the receipt).

## Why
The owner plays the game in front of people tomorrow evening. A fresh-eyes capture (frames under
`.devshots/director/fresh-eyes/`, S = swarm-1796045118362, A = adventure-1796045405639) found the first thirty seconds
undersell the game:
1. Boot shows a ring-compass loader over a dark wireframe (S/001, A/003), then a SECOND splash in a thin font:
   "SPACE FLIGHT & EXPLORATION · CLICK OR PRESS ANY KEY TO BEGIN" (S/004) — off-brand, pitches exploration not a
   brawler, and adds a click. The title itself (S/008) is good: lit ship on a rock, "A space brawler where everything
   has mass", two doors.
2. The loading bar parks at 88–89 % for 25–35 s showing "Warming up — step 11 done" (S/012→022, A/016→023;
   loadingPresenter.js:158). A bar that stops reads as a hang.
3. The Swarm arena is "Madame Kiln's Foundry" on the title and loading screen but "Ricochet Foundry" on the setup page.

## Do
1. One boot sequence: from launch straight to the title with no "press any key" gate and no second splash (keep
   anything Chromium needs for audio unlock by unlocking on the first real input on the title instead). The boot
   visual before the title, if any, is the game's own look (no ring compass over wireframe — the owner bans rings).
2. Honest progress: the bar advances through the warm-up phase by real sub-steps (programs linked / total, uploads
   done / total — the counts exist in the warm-up code) so it never sits still for more than ~2 s while work is
   happening; the step text is plain words a player understands ("Preparing ships", "Lighting the arena"), no
   "step 11". The loading movie must never hitch (ruling R25) — no extra work on the main thread.
3. One name for the arena everywhere a player reads it (pick the one the title and loading use unless data says the
   setup name is the canonical arena id; then use the display name consistently).

## Check (all required)
- `node scripts/ui-bench.mjs --shot=title,loading,loading-swarm,loading-adventure,loading-boot,crucible --walk` before
  and after; open every PNG.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18 (BOOT reaches the title).
- Focused tests for every file you touch (grep test/ for the module names). `npm run check:sim` unchanged.
- Commit by exact paths. Receipt: before/after shots, what a player now sees in the first 30 s.
