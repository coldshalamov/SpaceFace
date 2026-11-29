# LINE-RMB-1 — the Line is on right mouse and F, as the owner ruled

Seat: Devin SWE-2.1 (implementation). Commit each step when green (stage only your own hunks, never
`git add -A`; merge never rebase). RECEIPT.md with RAW output of every check. Do not boot the game.

## The gap
Owner ruling R17 (design/overhaul/00_RULINGS.md ~226-240): "the Line on right mouse and F. One name
each, everywhere." and "The Line's two buttons are one button with one grammar (tap to latch, tap to
throw, hold to reel)." Today right-click is a world-gesture pick that sends no Line command
(test/input-lifecycle.test.mjs pins that), and the Line's on-screen label reads "P" (a remappable
tether seat), not F. A previous worker found this and left it (see
.devshots/fleet/runs/TRUTH-FIX-1.dsx.2026-11-29T02-57-30/RECEIPT.md, "RMB and the Line").

## Build
1. Right mouse drives the Line with R17's grammar: tap (press+release under ~0.2 s) = latch the target
   the aim picks (the intent model in src/combat/masslineTargetScoring.js via tetherGameplay); tap while
   latched = throw; hold = reel. F does exactly the same. Find why the keyboard seat shows P and make the
   default F (keep it remappable; migrate saved bindings only if a saved binding is the old default).
2. The world-gesture pick that right-click does today: keep the useful part (inspecting/hailing a world
   object) reachable without stealing the Line: e.g. it happens only when the cursor is on a
   non-latchable interactive object and the Line has no valid target, or move it to another input. Say
   which you chose and why in the receipt. The context menu stays suppressed over the game.
3. Every label, prompt, help card and loading-screen controls card names the Line as "RMB / F"
   (src/data/inputContexts.js, src/data/swarmControls.js, the ORRERY label, loading controls card).
   Gamepad and touch bindings unchanged.
4. Rewrite test/input-lifecycle.test.mjs and test/ui-control-labels.test.mjs to pin the new rule (with
   R17 named in the assertion message); add tests for tap-latch / tap-throw / hold-reel on RMB and F.
Run every test importing the files you change, `npm run test:fast`, and `npm run check:sim` (the
recorded flight uses keyboard input; if it moves because of the F default, explain).
