# SWARM-ROUND-CARDS-1 — Swarm rounds 1-5: one card that teaches, retires on use, and names the owner's controls

Seat: fusion2 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push.
Deadline: committed before 22:00 on 12-07.

Changes: Swarm's opening rounds talk too much and in the wrong words. Round 1 shows a first-sighting card AND a
"Shoot the Wasps" card AND the verb card; two telekinesis hints still say "Drag a box ... drag a direction", which is
not the owner's grammar. The owner's telekinesis grammar (HEAD 9627535fc2): RIGHT-drag lays a box (several
allowed), LEFT-drag draws the arrow, LEFT release throws what is boxed, Backspace cancels. Design call (lead):
- Round 1 shows exactly ONE card: the round's verb card with the live key glyph for the device in use (keyboard
  and mouse: "RIGHT-drag" / "LEFT-drag"; pad and touch: the existing glyph helpers), and it retires on the first
  real use of that verb (a real throw or a real hit), not on a timer.
- Delete the "Shoot the Wasps" card (`src/data/swarmCourseCast.js` ~123) and the round-1 first-sighting card.
  Delete their code paths and their tests' pins (rewrite a pin with the new rule in its message; never leave a
  dead branch).
- Rounds 2-5: each round's card retires when its verb is used (Tab lock lands, F rope latches, a throw hits).
- The rock-strike tracker (in `src/systems/swarmArena.js` or `src/ui/swarmTeaching.js`, whichever owns it) accepts
  ANY `swarmArenaDebris` rock as "a rock was thrown into an enemy", not one named rock.
- The two stale hints, `src/ui/powerRail.js:124` and `src/ui/swarmTeaching.js:476`, become:
  "Time almost stops. RIGHT-drag a box over what you want to throw. LEFT-drag the way it goes, and let go."
  Their localization catalog keys hash the text: regenerate the catalogs with the repo's own catalog/localization
  script (find it: `git grep -n "catalog" -- package.json scripts/*.mjs | grep -i local`), and run
  `npm run check:m6:localization`.

Number:
- Cards on screen during round 1 before the first throw: today 3 → 1.
- Hint strings that name the owner's grammar: today 0 of 2 → 2 of 2.
- `node --test` on the swarm teaching and localization tests: all green.

Budget: 120 minutes.

## Files
`src/ui/swarmTeaching.js`, `src/systems/survivalAnnounce.js`, `src/systems/swarmArena.js` (tracker only),
`src/data/swarmCourseCast.js` (the Shoot-the-Wasps card only), `src/ui/powerRail.js` (line 124 only), the
localization catalog files the regen writes, and their tests. `src/data/survivalWaves.js` and the round questions
belong to SWARM-VERB-ROUNDS-1 (fusion1), running at the same time: do not edit it.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests>`
  (at most 8 test files per call). Start with `git grep -l "swarmTeaching\|survivalAnnounce\|powerRail" -- test`.
- `npm run check:m6:localization`.
- If you touched `src/systems/swarmArena.js`: the 47-A hash compare under the machine lock,
  `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2`
  once with `--own=` empty and once with your files; the hashes must match.
- `node scripts/fleet/head-link-check.mjs` after you commit. No game boots, no captures.

## Do not touch
`src/data/survivalWaves.js`, `src/render/**`, `src/core/**`, any golden or replay file, anything not listed above.
