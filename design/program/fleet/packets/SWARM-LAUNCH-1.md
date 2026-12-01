# SWARM-LAUNCH-1 — Swarm round 1 must start again (show-blocker)

Seat: Gemini Neon (agy, neon1). This is the most important job in the tree right now. The owner plays Swarm first,
live, this evening.

## The break
Since ~00:33 ET on 2026-12-01, every Swarm launch from the door ends on the loading veil's
"LOADING INTERRUPTED / Startup could not finish" screen, after minutes in the veil, and never reaches round-1 control.
Seen in:
- ZCode's frame review (`.devshots/director/marathon/FRAME-QA-2.REPORT.md`, six captures 00:33–01:34);
- the HAZARD-TOW-1 receipt;
- FLOOR-GRAVITY-1's `c3-look`;
- LOAD-2's `after-probe-e`.

Adventure's New Game works. The playable check (`scripts/check-game-playable.mjs`) passes 18/18, but it enters through
Adventure, so it never saw this.

Facts so far:
- **LOAD-2's diagnosis of its failing capture:** the cook ledger ends `exact.current-sector=error` with no
  `cook.rockPools` row. LOAD-2 reverted its two suspects at 01:30 (`450baad417` the hall warm via the live admission
  lane; `c2656b7d78` 64-subject touch batches) and is re-capturing.
- **The pushed master `f2fa086e15` (23:17) launches Swarm fine.** The break is in commits after it and/or uncommitted
  hunks in the shared tree. Suspects by time:
  - LOAD-2: `c4adad1944`, `6f776ce74f`, `bcd767a366`, `29181e2078` (title stock / hall warm / roster warm ordering);
  - TEXTURE-LATE-1: `dad9f69377`, `97cf777f1b`, `ab72ddaaaa` (maps must upload before draw: a waiting gate inside the
    cook could error or deadlock), plus its uncommitted `bloom.js` wiring;
  - SHIP-TRIAD-1: `c2fd2b609b`, `56b96c1379`, `9b3339b918`, `b94e13b3f5` (the trio's Swarm fit/profile);
  - HITCH-HUNT-3: uncommitted "veil up on the launch click" work in `src/ui/loadingPresenter.js` / the crucible launch
    path.
- **A lead-made page hook surfaces the failure payload as a page error:**
  `.devshots/director/marathon/startfail/hook.js` (`--page-hook=`); the lead's run is
  `.devshots/director/marathon/startfail/run1`. The payload's `error`/`code`/`stage` names the throw.

## Do
1. **Reproduce with the hook and name the exact throw.** Use one short capture:
   `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=1 --max-min=3 --page-hook=.devshots/director/marathon/startfail/hook.js --out=<run>/x`.
   Read `report.json` `errors` and the cook ledger. If you need it, bisect by reading `git diff f2fa086e15..HEAD` on the
   launch path (`src/render/renderer.js` cook/reserve, `partsLibrary.js`, `textureReadiness.js`, `residencyManager.js`,
   the crucible launch path).
2. **Fix the cause properly.** Do not revert another lane's whole feature unless it is the cause and cannot be fixed in
   minutes; if you revert, say exactly what in the receipt. Never weaken the startup checks to hide it.
3. **Prove it:**
   - a Swarm capture reaching round-1 control;
   - then a soak with Again ×3 (`scripts/soak-runloop.mjs --route=swarm --runs=3`);
   - then `npm run check:sim` and playable 18/18.
4. **Add a Swarm-door launch to the playable check** (`scripts/check-game-playable.mjs`), so this class of break
   cannot hide behind an Adventure-only route again. Keep the check's runtime reasonable.

## Rules
- Shared checkout; other lanes are live. Commit by exact paths, one commit per cause; never stash, reset, amend or
  rebase.
- Small Edit-tool hunks in `src/render/renderer.js`.
- Lock turns ≤ ~10 min. The lock queue is long tonight, so wait your turn; never exit because it is busy.
- Write `.devshots/director/marathon/SWARM-LAUNCH-1.RECEIPT.md` as you go (cause, fix, proof).
- Never write the word "demo".
