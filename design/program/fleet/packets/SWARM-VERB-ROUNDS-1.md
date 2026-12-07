# SWARM-VERB-ROUNDS-1 — Swarm rounds 1-5 each ask a question that one of the three core verbs answers

Seat: fusion1 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push.

Deadline: committed before 22:00 on 12-07 (the mechanics freeze and the one golden record). Telekinesis controls, the
owner's own grammar (HEAD 9627535fc2): RIGHT-drag lays a box (several allowed), LEFT-drag draws the arrow, LEFT release
throws what is boxed, Backspace cancels. Any question text that names the controls uses those words.

Changes: the game's core is now three verbs (owner 12-07): **F ropes a body (the Line), right mouse stops time
and throws everything in the boxes you draw (telekinesis), Tab locks an enemy and the guns lead it.** Swarm's
wave table already gives every template wave one physical question answered by one verb
(`src/data/survivalWaves.js`: `SURVIVAL_ANSWER_VERBS` ~156, `SURVIVAL_TEMPLATE_QUESTIONS` ~164, the wave plans
~883-1022, `SURVIVAL_ROLE_PROBLEMS` ~96), but its verbs predate telekinesis and Tab (`well`, `rope`, `shove`,
`throw`). The owner wants "intentionally designed and configured" enemies and "cool swarm levels".

Design call (lead; the owner and advisor set the roles: fodder for telekinesis, a heavy only thrown mass moves,
a ranged kind that rewards the lock, rock piles as ammo):
- Extend the ONE verb list (the file says "do not invent a second vocabulary"): `SURVIVAL_ANSWER_VERBS` becomes
  `['rope', 'telekinesis', 'lock', 'throw', 'shove', 'well']`. `throw` stays for "throw mass by any means".
- Rounds 1-5 (the first hour's Swarm) become a teaching ladder, one verb each, using enemy kinds that already exist
  (map roles to the existing archetypes; no new ships, no new art):
  1. `identical_mass` → answer `telekinesis`: six identical light fodder on one bearing, packed tight, with a rock
     pile between you and them. Question text: "Six lights on one bearing. Stop time, box them, throw them into
     each other."
  2. new `strafer_lead` → answer `lock`: the pack closes slowly while one or two fast ranged strafers circle wide
     and pepper you. Unlocked guns miss them; a Tab lock with lead lands. "The fast one circles wide. Tab it and let
     your guns lead it."
  3. `tether_pull` → answer `rope` (keep): "A tether on the far end is pulling your line. Rope it so the well moves
     with you."
  4. `heavy_only_mass` (re-aim `three_gate_anvil`) → answer `throw`: one heavy that gunfire barely scratches
     (high armour / damage resistance through the existing health-override fields, never a new damage system)
     plus a reachable rock pile; thrown mass (F throw or telekinesis) is what breaks it. "Bullets bounce off the
     heavy. Rope a rock and throw it, or stop time and throw the pile."
  5. `ace_in_the_noise` → answer `lock`: the ace hides in chaff; Tab picks it out of the crowd and the guns and
     the telekinesis throw both go to the lock. "The ace hides in the chaff. Tab the ace, then throw the room at it."
- Every round 1-5 room keeps throwable rocks within reach of the spawn line (the room plan from PR 1346 already
  places reachable piles; keep or move piles so rounds 1, 4 and 5 have one within ~200 WU of the player start).
- Rounds 6-30 keep their questions; only their answer verbs are re-checked against the new list
  (`catalogQuestionIssues`, `consecutiveQuestionIssues` must still pass).

Number:
- Rounds 1-5 whose question is answered by telekinesis, lock or rope: today 1 (round 3) → 5.
- `node --test` on the survival wave tests: all green with the new verbs.

Budget: 120 minutes.

## Build
1. Read `src/data/survivalWaves.js` fully, `src/data/swarmDoorRound.js`, the Swarm room plan data, and the tests that
   import them (`git grep -l "survivalWaves" -- test`). Map the existing archetypes to roles (fodder / strafer /
   heavy / ace / chaff) and say the mapping in the receipt.
2. Make the changes above as data. Validators and tests that pin the old verb list or the old round 1-5 questions
   get rewritten with the new rule in their message (the owner changed the game; the old pins are void).
3. If the round announce or teaching UI prints the question or the answer verb, check that `telekinesis` and
   `lock` render as words a player reads ("right mouse", "Tab"); if that needs a UI file, stop at the edge and
   write the exact change in the receipt (the screens lane owns `src/ui/**`).

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <the survival wave tests>` (≤8 test files per call).
- the 47-A hash compare under the machine lock, `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2` (once with `--own=` empty for the base, once with your files; compare the hashes; never the 20-repeat check:sim, which starved the machine 12-07 and is red until the golden re-record): this moves Swarm replays on
  purpose; say which moved. Do NOT re-record any golden or replay (the lead does it at a beat).
- `node scripts/fleet/head-link-check.mjs` after you commit. No game boots.

## Do not touch
`src/systems/**` beyond data reads, `src/combat/**`, `src/render/**`, `src/ui/**`, `src/core/**`, any golden or
replay file. If the design needs one of them, stop at the edge and say exactly what in the receipt.
