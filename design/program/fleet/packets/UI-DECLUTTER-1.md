# UI-DECLUTTER-1 — one readable message at a time: toasts, world labels and broken text

Seat: DeepSeek (OpenCode Go, max reasoning). Frontend: follow `docs/UI_VISUAL_ITERATION.md`.
1. Shoot the real screen: `node scripts/ui-bench.mjs --shot=<id>`. It needs no game boot and no lock.
2. OPEN the PNG yourself and fix what you see.
3. `--walk` every control you change.

Source: ZCode's vision pass over 54 of tonight's frames, `.devshots/director/marathon/FRAME-QA-1.REPORT.md`. UI text
overlapping or unreadable was the biggest family: 21 of its 52 rows.

## The defects (report row numbers)
1. **Toast pile-ups**, systemic in Swarm and Adventure (rows 31, 32, 41, 43–45, 47; top-10 #3, severity 3). Up to four
   cards collide into one unreadable jumble top-right, and the same line is printed twice ("You smashed the Hull Debris
   into the wall").
   - One toast owner: stacked with real spacing (never overlapping), at most ~2–3 visible, identical lines coalesced
     into one with a count ("×2"), and priority (Kiln/host line > kill receipt > info).
   - Swarm kill receipts can come in bursts, so rate-limit and merge them.
   - ADV-SMOOTH-1 (devin3, running) was asked to look at Adventure's opening toast pile. Read `git log --grep=ADV-SMOOTH`
     first and build on anything it changed; you own the toast system as a whole.
2. **The job-accept headline turns into garbled glyph junk** (row 11; #2, severity 3). Tofu boxes and backslashes appear
   mid-click on the station jobs board (adv-harbour-verify 018). A "type-in"/scramble reveal is drawing characters the
   font lacks.
   - The scramble uses only glyphs the font has, or the reveal types the real title.
   - Also: the accepted job's panel showed no headline and payout "0" for a 760 cr job, with an empty route map
     (row 12). Check whether that is a mid-animation frame or a real blank.
3. **World labels stacked on one spot** (row 14; #5): two "+1 Salvage Electronics" cards over the station nameplate and
   its status line. Pickup cards must coalesce, and labels should declutter: offset or fade the lower-priority one.
   Also row 26: two THROW prompts for one rock, one drawn behind geometry.
4. **The dock dim stays on after undocking** (rows 13, 19; #8). The scene and HUD go near-black while already flying.
   Find the dim's release.
5. **The news ticker is unreadable**: dark grey on dark sky, in three runs (rows 17, 23). Give it a backing plate or
   contrast, meeting the contrast rule in the UI docs.
6. **Latch prompts point at 1–2 px specks or empty air** (rows 24, 34, 35). The prompt's target needs a visible marker
   at the body's drawn position.
7. **Below the cut, only if cheap:**
   - loading text "11 of 11" while the bar shows 90 % (row 1);
   - two loading stage labels at once (row 49);
   - the stray "Heavy" label floating in space (row 3);
   - an off-screen target chevron colliding with the bottom HUD (rows 22, 42);
   - the in-world LATCH label drawn on the bright boss hull with no backdrop (row 40).

## Do
For each defect:
1. Reproduce it on current HEAD (ui-bench where possible; the lock only for in-flight frames, short turns).
2. Name the cause and fix it in the owning component.
3. Open the after-shot.

Mark any that no longer reproduce as "already fixed".

## Do not touch
- TRAITS-UI-1's screens (the Swarm door ship ring and refit stat panel — another deepseek lane, running);
- sim/physics;
- hazard files.

In `src/render/renderer.js`, small Edit-tool hunks only.

## Check (all required)
- **Receipt table:** defect, status, cause, commit, and the before/after shots or frames.
- **`--walk`** on changed screens: keyboard, controller and touch reach every control; text ≥ 12 px.
- **Focused tests:** toast coalescing, the stack never overlapping, the scramble glyph set.
- **Sim and playable.** `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`
  18/18 (the lock is shared; WAIT when queued).
- **Commits** by exact paths, one per cause. Never stash, reset, amend or rebase.
