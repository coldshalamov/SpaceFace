# AUDIT-POPUPS-1 — inventory and photograph every popup a new player meets (no source edits)

Seat: (retired seat — see CLEANUP-1). Do not change source files. You may write PNGs and a contact sheet under
`.devshots/director/polish/popups/`. Write RECEIPT.md in your run folder.

Read `docs/UI_VISUAL_ITERATION.md` (the still-based UI bench: `node scripts/ui-bench.mjs --shot=<id>`,
no game boot, seconds per shot). The owner says popups, toasts, confirm dialogs, level-up cards,
reward/receipt cards, tooltips and small overlays lag behind the main screens in quality.
1. Inventory every popup/modal/toast/dialog/card/tooltip a player can meet in the first hour of Swarm
   (front door -> run -> level-ups -> shop/bench -> run over) and Adventure (new game -> first flight ->
   first dock -> station tabs -> first jobs). For each: name, source file, trigger, and its ui-bench
   shot id if one exists.
2. Shoot every one that has a shot id at 1920x1080 (and 1366x768 for the five most common). Build one
   contact sheet PNG per mode (ImageMagick `montage` is installed).
3. List the popups with NO bench shot id (they are the ones nobody has looked at).
Do not judge taste beyond obvious breakage (clipped text, overlap, unreadable contrast) — the director
and Neon judge the look from your sheets.
