# REVIEW-PLAY-1 — look at every screen of the real game, as the owner will, and say plainly what is broken

Seat: neon1 (vision). This runs after the DeepSeek sweeps and the bisect.

Why it matters:
- Those lanes judged frames by pixel statistics, because they cannot see. You can.
- The owner found the game broken on its first screen after a day of "verified" work. This is the review that was missing.

## Do
1. Launch the player build of HEAD (it rebuilds if stale):
   `node scripts/fleet/game-lock.mjs run -- node scripts/launch.mjs --build=player --shell=browser --port=41820`.
   Drive it headless the way `scripts/check-play-route.mjs` does. If that script does not exist yet, use the helpers in `scripts/probe-first-haul.mjs`.
2. Walk this route, taking a screenshot of every screen:
   - **Swarm:** title → Swarm → rounds 1-3 → shop → die → Again.
   - **Adventure:** title → new game → first flight → the Line → first mission → dock → every station tab → map.
   - **Menus:** settings, then pause.
3. LOOK at every screenshot yourself. A working screen has:
   - the world drawn and the ship visible;
   - the HUD filled and the text legible;
   - nothing frozen, blank or overlapping.

   Compare with `.devshots/codex/golden/2026-12-01/`.
4. Check every "works" claim in these receipts against what you see:
   - `.devshots/codex/SWARM-BLANK-FIX-1.RECEIPT.md`;
   - `.devshots/codex/SWEEP-*.RECEIPT.md`;
   - `.devshots/codex/PLAY-GATE-BISECT-1.RECEIPT.md`.
5. Fix whatever is small and obviously broken: commit by exact paths, then `git push origin HEAD:master`. List anything bigger.

## Receipt
`.devshots/codex/REVIEW-PLAY-1.RECEIPT.md`:
- a table with every screen marked OK, BROKEN (with what you see) or FIXED;
- the screenshot paths;
- which lane claims were wrong.

## Rules
- Commit by exact paths only.
- Never stash, reset, rebase, clean or run a tree-wide checkout.
- Kill only your own processes, by exact PID.
- Never write the word "demo" anywhere.
