# FH1-LOOK-REAL — the first hour judged by eye on real game-camera frames

Seat: zcode.

Changes: no code. Your last pass judged frames from the world-stills tool, whose camera is not the game camera: two of its rows ("fight never on screen", "player ship not in frame") were false at the real camera. This pass judges only real frames, taken by the player-build door check at the camera a player sees.

Frames (open every PNG with your image tool; judge what is in the picture, nothing else):
- `.devshots/play-route/route-electron-0107/` (title, Swarm flight a/b, Swarm pause, Run Over, Adventure flight a/b, Adventure pause). This run used software rendering; colours and lighting are the same as the graphics card path.
- The newest real-GPU run folders under `.devshots/play-route/` named `r1-hull*` and `lead-pace-hw` (same route, graphics card path). Compare an older and a newer `r1-hull*` run: the render builder is recolouring the Foundry right now.
- `.devshots/screens-0107/w8-*/` (desktop screens after this morning's screens wave).
- `.devshots/phone-0107/` if it exists (phone after-shots, landing during your run).
- NOTE: flight frames hide the HUD on purpose (the door check sets the HUD to opacity 0 for its flight pictures). Never report a missing flight HUD from those frames. The `*-pause.png` and `w8-hud`, `w8-swhud` frames do show HUD.

For each frame, as an art director shipping this game this week: can a player read their ship, the enemies, rocks, the rope and hits at a glance; does the place look finished and like a game released today; is any text clipped, overlapping or unreadable. Write one row per real problem: `{ frame, playerSees, cls, why, fix, owner }`.
- cls: A breaks the session; B weak in the first ten minutes of either door; C the rest of the first hour.
- fix: one exact direction a builder can act on (which object, which colour/value/size, which side of the screen). Never a new screen, panel or redesign.
- owner: `render` (world, ships, lights, camera, effects), `screens` (desktop menus, HUD), or `phone` (anything under 520 px tall).
Also write one `{ frame, good }` line per frame that already looks right, so the lead knows what not to touch.

Write `.devshots/codex/deep-review/sweep-0107/rows/look-real.json` as you go, so a cut session keeps its work.

Number: frames judged; rows by class and owner.
Budget: 40 minutes.

Files: only the one JSON file above. Do not edit code.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds, screenshots or game boots: only open the existing PNGs. Search with `git grep` (never `grep -r` from the repo root; never `git log -S`, `-G` or `--all`).

## Rules
- Read-only in the repo: never edit, checkout, restore, reset, stash, add or commit anything.

## Report
Lead with done or not done. Then the class-A and class-B rows in one line each (worst first) and the file path.
