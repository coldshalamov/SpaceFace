# VANISH-1 — a ship that is on screen never disappears again

Seat: DeepSeek. The owner, watching tonight's test runs (2026-12-01): "the ship I'm attacking keeps disappearing,
especially when it uses some kind of vfx", and "it will be loaded and then disappear and reappear — it seems like a
separate bug" from late loading. Owner priority #2 is: nothing invisible, nothing late. The show is tonight.

## The likely mechanism (the lead read the code; prove or disprove it first)
`src/render/residencyManager.js` refuses draws whose geometry, texture or pipeline is not resident (`noteRefusedDraw`).
It can also HOLD a whole root (`root.visible = false`, around line 910). Its own comment names the case: "It had already
been on screen and is now unready again: the blink/pop class". The counter for that case is `visibleUnready`.

A ship root that plays an effect may gain a NEW child drawable that is not yet resident. Candidates:
- a muzzle flash;
- a status matter effect (burn, goo, vent);
- a shield shell;
- a telegraph cone;
- a hit-flash material variant.

If that happens, the whole ship is held: it vanishes until the child is ready, then reappears. That matches the owner's
description exactly.

## Do
1. **Name every episode.** Extend the residency ledger so that each `visibleUnready` / presented-refusal episode records:
   - the entity id and kind;
   - the refusal reason (`REFUSAL_REASON_KEY`);
   - the exact unready drawable: its name, material name, geometry id, and whether it was added after first
     presentation;
   - the duration in frames.

   Run, through the lock:
   `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=3 --max-min=6 --out=.devshots/director/marathon/vanish-1/before`
   (read the probe for how the gate's texturesLate/unmapped lines are reported, and add `visibleUnready` the same way).
   Write a table into the receipt: culprit → episodes → mean and max frames. If the data points somewhere other than
   the hypothesis, follow the data and say so.
2. **Fix it at the cause, the way a shipped engine does: a body that has been presented is never hidden again because
   something new on it is not ready.**
   - Hold only the unready child (that child stays invisible until ready); the parent keeps drawing.
   - Warm every effect the roster can attach (muzzle flashes, status VFX, shields, telegraphs, hit variants) through
     the existing warm path, so the child is resident before its first use.
   - If an effect does not belong in the ship's subtree at all, parent it to the effects layer instead.
   - A body that is not yet presented keeps today's rule. Do not make late-loading bodies pop in half-built.
3. **Test:** a focused test with a mock residency.
   - A presented root gains an unready child: the root stays visible, the child is held, and the child shows once
     ready.
   - A never-presented root is still held as today.
4. **Gate:** add a line to `design/overhaul/backend-budgets.json` and `scripts/check-backend.mjs` for presented bodies
   hidden again, with an exact budget of 0, like the `texturesLate` line. Include a test in
   `test/check-backend.test.mjs`.
5. **Verify:** run the same capture again, into `.devshots/director/marathon/vanish-1/after`.
   - `visibleUnready` must be 0.
   - Frame 0 of each fight burst to its last must show the attacked ship continuously.
   - List the frame paths. You cannot see them; the lead looks.

## Checks
- `npm run check:sim`: the sha256 must be unchanged, since this is presentation only.
- `npm run check:src-syntax`.
- Your tests, plus `node --test test/*residency*.test.mjs test/texture-readiness.test.mjs`.
- Playable through the lock at the end: `SF_LOCK_URGENT=1 node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`.
- Receipt: `.devshots/director/marathon/VANISH-1.RECEIPT.md`, containing the before/after episode tables and frames.

## Rules
- Shared checkout: commit by exact paths. Never stash, reset, amend or rebase.
- LOAD-3 (DeepSeek) and BOSS-RESERVE-1 are working in the warm path (`partsLibrary.js`, `renderer.js`,
  `openingGpuAdmission.js`). Keep your hunks separate, and read their receipts first.
- Never trade gameplay smoothness for this (R27).
- Never write the word "demo".
