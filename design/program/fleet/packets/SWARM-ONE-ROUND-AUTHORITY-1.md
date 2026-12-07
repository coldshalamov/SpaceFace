# SWARM-ONE-ROUND-AUTHORITY-1 — Swarm rounds 1-5: the round the player fights is the round the game describes

Seat: fusion1 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push.
Deadline: committed before 22:00 on 12-07. It moves Swarm replays on purpose; the lead re-records once at 22:00.

Changes: Swarm has THREE definitions of rounds 1-5, and they disagree on screen.
- `src/data/swarmCourseCast.js` `SWARM_COURSE_CAST` is what SPAWNS: `src/systems/survivalWavePlanner.js`
  `planSwarmWave` (~420) says "the course's cast table authors the mix on rounds 1-30".
- `src/data/survivalWaves.js` template questions (`SURVIVAL_TEMPLATE_QUESTIONS`) are what the round banner and
  teaching card print (`src/ui/swarmJuiceHud.js` ~97-152). SWARM-VERB-ROUNDS-1 (466cfbcb61e) re-authored them as the
  verb ladder, but Swarm does not spawn from them.
- `src/data/swarmCourse.js` `swarmCourseFor(4, FOUNDRY_ARENA_ID)` swaps round 4 for `FOUNDRY_PRESS_ROUND` (~148-169),
  and `src/systems/survivalAnnounce.js` (~260) speaks `swarmCourseFor(...)?.question`.
So in the default Foundry room the banner says "The fast one circles wide. Tab it" while Wasps and Detonator Darts
spawn, the announcer says something else, and round 4 hides its card (`slamAskedFor` in swarmJuiceHud.js ~139
compares `swarmCourseFor(wave, arenaId) !== swarmCourseFor(wave, null)`).

Design call (lead + advisor, 12-07 11:20). The spawner is the one authority; a player meets the spawn, not the banner.
1. **One reader.** `swarmCourseFor(wave, arenaId)` (course cast + Foundry override) is the ONLY source of cast,
   question and answer verb wherever a course round exists. The round banner, the teaching card and the announcer
   all read it. `survivalWaves` template questions serve only rounds that have no course round (other rulesets);
   do not delete the templates, delete Swarm's reading of them for course rounds.
2. **Author the verb ladder in `SWARM_COURSE_CAST` as real recipes**, existing enemy kinds only, changing a cast only
   where no core verb answers it today. Core verbs (owner 12-07): F ropes a body (the Line); RIGHT-drag lays a
   telekinesis box, LEFT-drag aims, LEFT release throws what is boxed; Tab locks an enemy and the guns lead it.
   Each round's course entry gets an answer verb from `SURVIVAL_ANSWER_VERBS` (['rope','telekinesis','lock','throw',
   'shove','well']) and a question written FROM ITS CAST (count what spawns: if ten Wasps spawn, do not say six).
   - R1 — `telekinesis`. Keep the one-gate Wasp river (3 then 7). Question names the pack and the box-and-throw.
   - R2 — `lock`. Today a Wasp pincer (answered by nothing core). Recast: a Wasp pack that closes plus two
     `lancer_sniper` holding at standoff and sniping (the strafer role, mapping from SWARM-VERB-ROUNDS-1's receipt:
     lancer_sniper is faster than wasp_swarmer, kites at range). Question: Tab a Lancer and let the guns lead it.
   - R3 — `rope`. Keep the Detonator Dart round ("Rope a Dart and throw it back into the Wasps").
   - R4 — `throw`. Recast: one `bruiser_brawler` that gunfire barely scratches plus Wasps, with the rock pile in reach.
     Use the EXISTING `target.data.weaponDamageMult` path in `src/combat/damage.js` ~296-301 (the_anvil uses it: guns
     at 8%, thrown bodies full): set it on the round-4 Bruiser through the course cast entry and forward it through the
     spawn path that materialises course casts (find it from `planSwarmWave`; SWARM-VERB-ROUNDS-1's receipt lists the
     template-path readers `clonePackage`/`expandSchedule`/`materializeWaveBatch` — the course path may differ). No new
     damage system. The Foundry override `FOUNDRY_PRESS_ROUND` must carry the same `throw` verb (e.g. throw the
     Bruiser into the press) or be deleted so round 4 is the cast round in every room.
   - R5 — keep the Iron Maw boss cast; its question combines verbs its cast actually supports (Tab the staged Dart,
     rope it before its fuse, throw it into the four).
3. **Delete in the same change:** the `slamAskedFor` course-vs-null comparison; Swarm's use of template questions for
   course rounds; the dead `SURVIVAL_THREE_ROUND_ACT` and `validateThreeRoundActSequence` in
   `src/data/survivalActs.js` ~378-435 (zero importers; check with `git grep`).
4. **Restock:** `src/systems/swarmArena.js` ~1746 `_topUpHallStockpiles` refuses to restock a drained pile while the
   pilot is within 600 WU. Add a round-start restock for rounds 4 and 5 so the pile the question names is there.

Number (one new acceptance test, `test/swarm-one-round-authority.test.mjs`): for rounds 1-5 in the default Foundry room
(`FOUNDRY_ARENA_ID`) AND one open arena: banner text === announcer text; card verb === the course entry's answer verb;
the spawn plan from `planSwarmWave` contains the enemy kind the question names; round 4's Bruiser carries
`weaponDamageMult` < 0.3; the round-4/5 pile is stocked at round start. Today 0 of 5 rounds agree → 5 of 5.

Budget: 150 minutes.

## Files
`src/data/swarmCourseCast.js`, `src/data/swarmCourse.js`, `src/ui/swarmJuiceHud.js`, `src/systems/survivalAnnounce.js`,
`src/systems/survivalWavePlanner.js` (and the one materialise step it calls, for weaponDamageMult only),
`src/systems/swarmArena.js` (restock only), `src/data/survivalActs.js` (deletion only), their tests, and the
localization catalog regen (`node scripts/extract-localization.mjs --write` or the repo's own script) +
`npm run check:m6:localization`. SWARM-ROUND-CARDS-1 (fusion2) edited `swarmCourseCast.js`, `survivalAnnounce.js` and
`swarmTeaching.js` just before you: start from `git log -3 -- <file>` and `git diff -- <file>`; if fusion2's hunks are
still uncommitted, wait (re-check every 2 minutes, up to 30 minutes) before editing those files, and keep its work
(one card in round 1, retire on use, the owner's RIGHT-drag / LEFT-drag hint).

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests>`
  (at most 8 test files per call): the new test, `git grep -l "swarmCourse\|survivalAnnounce\|swarmJuiceHud" -- test`.
- `src/systems/**` is simulation: the 47-A 2-repeat hash under the lock, base (`--own=` empty) vs your files:
  `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2`.
  47-A is Adventure and should not move; Swarm replays move on purpose — name which. Never re-record a golden.
- `node scripts/fleet/head-link-check.mjs` after you commit. No game boots, no captures.

## Do not touch
`src/data/survivalWaves.js` templates (other rulesets read them), `src/render/**`, `src/core/**`, any golden or replay.
