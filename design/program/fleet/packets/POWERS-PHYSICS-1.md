# POWERS-PHYSICS-1 — Pull pulls, Shove shoves, and the cooldowns are what the HUD says

Seat: DeepSeek. The owner uses the five powers from Swarm round 1, live tonight. While building PR #1138 (merged
locally as `52b34cc22f`), an external agent measured master and found:
1. **A cooldown bug:** "field retirement overwrites the cooldown set when you press the key. Pull currently recharges at
   roughly 10.2 seconds and Shove at 9.85 seconds, despite initially showing six and five."
2. **Pull barely pulls:** "Pull gets 0 of 10 Wasps within 40 WU in 1.2 seconds." Its own correction brought all 10
   within 40 WU in 1.2 s, with real collision contacts. That correction was then withdrawn, together with the rest of
   its physics pass (P3), because a separate Plow energy test failed twice.
3. **Shove's falloff:** "Shove's old falloff barely moved light bodies near its edge"; "the new pressure impulse now
   clears the tested light bodies through the existing hitstun law."
4. **Pin:** "its current hold is a 4.5-second spring, so it does not yet provide the required four-second immovable
   anchor."

## Do, in this order (each its own commit, with a focused test)
1. **The cooldown bug.**
   - Find where field retirement writes the cooldown: `src/systems/fields.js`, `src/core/fields/fieldKernel.js`,
     `src/data/fields.js`.
   - The cooldown starts when the key is pressed and lasts the data's number (Pull 6 s, Shove 5 s). Retirement must
     never overwrite it.
   - The test measures cast-to-ready for Pull and Shove.
2. **Recover Pro's Pull and Shove corrections from the branch history.**
   - Look at `git log --oneline 52b34cc22f^2` and the commits before "Reverted and abandoned P3 changes"
     (`git log -p` on `src/systems/fields.js`, `src/data/fields.js` and `src/data/swarmFeelProfile.js` along that
     branch).
   - Re-apply ONLY the Pull and Shove changes. Not Plow: its energy integration is the part that failed.
   - Targets, each as a test in a deterministic scenario:
     - **Pull:** at least 8 of 10 Wasps within 40 WU of the well within 1.2 s;
     - **Shove:** the tested light bodies near its edge clear the radius through the existing hitstun law.
   - If the recovered change misses a target, tune its constants by measurement. Never by making enemies dumber.
3. **Pin's anchor:** a pinned body holds still (within 2 WU) for 4 s.
   - It stays usable as a Line anchor: the external agent's test "using the pinned body as a real Line anchor" must
     pass.
   - Skip this one if it needs more than about 60 lines, and say so.
4. **Swarm sanity.** Run a short headless Swarm sim of rounds 1-5 with the existing sim CLI (`scripts/sf-sim*.mjs`, or
   whatever the Swarm tests use). Pull and Shove must not trivialise a round. Report the fight length per round, before
   and after.

## Lead ruling before you start (2026-12-01 10:20): ship the bug fix, flag the feel
Pull, Shove and Pin change how the show's first fights feel, and nobody has watched your changes yet. The external agent
already withdrew one physics pass today. So:
- **Item 1 (the cooldown bug) ships ON.** It is a bug fix: the cooldown the HUD shows becomes the real cooldown.
- **Items 2 and 3 (the Pull, Shove and Pin tuning) ship behind one flag, `powersPhysicsV2`, which defaults to OFF**
  (find how the game's other feature flags are declared, e.g. the fire brazier flag from #1136).
  - With the flag off, the sim is exactly today's apart from item 1.
  - With the flag on, your targets hold.
  - Your tests run both ways.
  - Your one lock capture runs with the flag ON, so the lead can see the feel and decide.
- **Do not re-record the golden yourself.** If item 1 moves `npm run check:sim`, stop, write the new sha256 and the
  reason into your receipt, and the lead re-records it.

## Checks
- `npm run check:sim`: with the flag off it must match today, apart from item 1. See the ruling above: the lead re-records.
- `npm run check:src-syntax`, plus `node --test test/pro-powers-*.test.mjs` and the fields tests.
- One lock turn at the end, a Swarm capture of rounds 1-3:
  `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=3 --max-min=6 --out=.devshots/director/marathon/powers-physics-1/after`.
  List the frames where Pull and Shove fire. You cannot see them; the lead looks.
- Receipt: `.devshots/director/marathon/POWERS-PHYSICS-1.RECEIPT.md`, holding the measured before/after table per item.

## Rules
- Shared checkout: commit by exact paths. Never stash, reset, amend or rebase.
- Do not touch the powers' presentation files (`src/render/vfx/**`, `src/render/forceLanguage/**`).
  PRO-POWERS-LOOK-1 (Neon) owns them.
- Never write the word "demo".

## Continue (lead, 2026-12-01 10:18)
A first run (10:07-10:17) started before the ruling above was written. The lead stopped it so this run follows the
ruling. Its uncommitted edits may be in the tree: `git diff -- src/systems/fields.js src/core/fields src/data/fields.js src/data/swarmFeelProfile.js`.
Keep what fits the ruling (the cooldown fix on; the tuning behind `powersPhysicsV2`, default off). Rework or drop the
rest.
