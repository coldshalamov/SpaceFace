# PLAY-GATE-BISECT-1 — find what broke the game by evidence, and build the play check whose absence let it land

Seat: deepseek. URGENT. The owner found the game broken on its first screen: starting Swarm showed an empty world.

In his words: "it being broken is not just an indication of itself, but of shoddy workmanship and lack of proper review… systemically what you were doing produced a failure".

You have two jobs:
- find the cause by evidence, not guesses;
- build the play check the workflow lacked.

Other lanes running now:
- SWARM-BLANK-FIX-1;
- SWEEP-ADVENTURE-1, SWEEP-SCREENS-1 and SWEEP-SWARM-1, which fix screens.

Read `.devshots/codex/*.RECEIPT.md` as they appear. Your ports are 41810-41819.

## 1. The play check (build it first; it is also your bisect test)
Build `scripts/check-play-route.mjs --root=<dir> --port=<n>`. Reuse the launch helpers from `scripts/probe-first-haul.mjs`. In headless Chromium, in under 5 minutes, it must:
1. Load the title with no page errors.
2. Start Swarm the way a player does: click the menu entry, then complete the setup screen. After 20 s, check:
   - the player ship exists;
   - the world has bodies (the arena and hostiles);
   - simulation time advanced by at least 15 s;
   - the ship moved while thrust was held;
   - the frame is not mostly empty.
3. Quit to the title, start a new Adventure game, and run the same checks on the first flight.
4. Write the frames and a JSON verdict to `.devshots/play-route/<label>/`.
5. Exit 0 only if everything passed.

Where the build has no dev hooks (lean player builds), fall back to clicks, pixels and no errors.

Then:
- Add `npm run check:play-route`.
- Make it mandatory before any change to `src/`, `styles/`, `index.html` or `electron/` lands. Add it to `design/program/codex/DEFINITION-OF-DONE.md` and to review step 2 in `design/program/codex/FLEET-FOR-CODEX.md`.

## 2. The machine or the code? (decisive; do this before bisecting)
Run the check against each frozen build: `build/show-a64baf7a`, `build/show-87ab25d` and `build/show-873a4e4`. Serve each with `SPACEFACE_WEB_ROOT=<dir> node server.js <port>`.
- **All fail:** the cause is the machine, not the code. Suspects: the GPU or driver after sleep, Electron or Chrome, saved data, ports, antivirus, the game lock. Find it and fix it.
- **Older ones pass and newer ones fail:** bisect.

## 3. Bisect, without touching the shared checkout
1. For a candidate commit C: `git archive C | tar -x -C build/bisect-C`. Serve that folder as a dev build (`node_modules` resolves up to the repo) and run the check.
2. Binary-search `git rev-list --first-parent` between the last passing and the first failing commit.
3. The moment you have the first bad commit, write it and a summary of its diff to `.devshots/codex/BISECT-FINDING.md`. Other lanes read it.
4. Fix forward on master: revert only the breaking change, or write a real fix.
5. Commit, push, and prove it with the check on HEAD.

## 4. Audit the work since 2026-11-30
List every commit since 2026-11-30 00:00 that touched `src/`, `styles/`, `index.html` or `electron/`. For each, give:
- its lane;
- whether anyone ever proved it on the real route;
- the check's result at the points you exported, which shows what landed broken.

## Receipt
`.devshots/codex/PLAY-GATE-BISECT-1.RECEIPT.md`, in plain words:
- the machine or the code;
- the breaking commit or commits, and the fix;
- how to run the check, and proof that it passes on HEAD;
- the audit table.

## Rules
- Commit by exact paths (`git add -- <paths>`, then `git commit -m ... -- <paths>`), then `git push origin HEAD:master`.
- Never use `git add -A`, stash, reset, rebase, clean or a tree-wide checkout.
- Before staging a file, check `git diff` for hunks that are not yours. If there are any, wait and check again.
- Kill only your own processes, by exact PID.
- Run one game at a time.
- Never write the word "demo" anywhere.
