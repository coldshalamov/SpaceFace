# Build recipes

How to add or change each kind of thing in SpaceFace, step by step, with the file that owns each step. A job row in
[the work list](../plans/first-hour/fh2-jobs.json) says *what* to build and makes the design call. This page says *how*
that kind of thing is wired, so a builder does not have to rediscover it by searching. The design direction, the voice and
the glossary are in [the build map](../build_map.md#the-whole-game-area-by-area).

Line numbers were read on 20 December 2026. Code moves: trust the symbol name over the number, and correct the number here
when you find it stale.

A row that says "recipe 4" means the fight recipes below. "World recipe 4" means the second list.

| Fight recipes | World recipes |
|---|---|
| 1 Swarm level-up card | 1 Adventure job |
| 2 Ranked pair or named combo | 2 Story beat |
| 3 Legendary and evolution | 3 Named character with portrait and radio |
| 4 Named Swarm round | 4 Place or landmark |
| 5 Enemy type | 5 Station service screen |
| 6 Boss | 6 Flight HUD element |
| 7 Player gun | 7 Prompt, callout or lesson |
| 8 Power and a bend | 8 Full screen on the house kit |
| 9 Arena law or room machine | 9 Sound cue for a verb |
| 10 Kiln line or combo word | 10 Music |
| 11 Account unlock between runs | 11 Look mood for a place |
| 12 Hit or kill feedback event | 12 Saved field |
| | 13 Settings row |
| | 14 Player-facing string |

## How any job goes

1. **Read the row.** Its `design` is the decision. Its `files` say where the work is; edit another if finishing needs it. If it names a brief, read the
   brief first. If the brief and the row disagree, the row wins; if the row and the build map's glossary or rules disagree,
   the build map wins.
2. **Find the live route.** Open the first file the recipe names and follow the chain to the place a player meets the
   thing. If your change never reaches that place, it is not done.
3. **Build it switched on.** No off-by-default flag, no second path beside the old one. Move every caller and delete what
   you replaced in the same change.
4. **Check with the fastest thing that can see it.**
   - Logic: `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test <the row's tests>`. Test through the live
     producer; a test that sets the field by hand proves nothing.
   - Simulation: the row's focused tests. If the change is meant to alter behaviour, say so in the commit message; the batch
     verifier runs the replay checks.
   - Anything visible: one still (`node scripts/ui-bench.mjs --shot=<id>` for screens, `scripts/engine/world-stills.mjs`
     for the world), opened and looked at. Consider `--walk` if you changed controls.
   - Sound: the recipe and caption tests, then listen once.
   - Words: `npm run -s check:player-facing-labels`, then read each new line aloud.
5. **Don't boot the game** or run the whole test suite. The batch verifier boots once for everyone. Commit by path and move on.
6. **Report** in this order: what a player now gets; what you checked and what it showed; what is still wrong or unverified.

## Checklists by skill

**Anything a player reads** (design, ember, ui). Uses the glossary names. Eight words or fewer in a fight. No units, ids or
internal names. No thanks, no advice, no "successfully". Shows the live key glyph, never a typed key name. Reads in the
right voice: Kiln in the Pit, a clerk at any counter, a person on the radio.

**Anything a player sees** (art, ui). Reads at fight distance on a 1280x720 screen and on a phone. No ring markers, no
routine screen shake, no forced camera move, no full-screen blur. Depth is in the asset, because ships cast no real shadow
on the default preset. Motion has dwell: wind up, act, settle. Reduced motion keeps the information and shrinks the
movement. Frame cost is recorded in a crowd, and nothing is made sparser to pay for it. House style: gear teeth, riveted
plate, stencil and spray, lit by neon; never fantasy, steam or dark rounded cards.

**Anything a player hears** (sound). Every cue has a caption, because the game must read muted. A cue names its voice
class (hero, player, hits, ambience) so a fight always wins the budget. Positional when the thing has a position. Nothing
cuts mid-note; beds fade over a second.

**Anything the simulation does** (engine, design). `state.rng` and `state.simTime`, never `Math.random()` or wall time. No
three.js and no DOM in simulation folders. One owner writes each piece of state; everyone else sends it an event. A saved
field needs a migration and an old-save fixture (world recipe 12). Input stays reachable by keyboard, mouse, pad and touch.

**Both doors.** A system or interface module says which door it belongs to (Adventure, Swarm or both) in the manifest. It is
never mounted for the wrong door and hidden.

## Splitting a giant file

For the STRUCT-SPLIT jobs. Two builders may never write one file, so a giant file makes every job that touches it wait.

1. Zero behaviour change. No replay hash, test expectation or public import may move. If one does, the cut was wrong.
2. Move, do not rewrite. Lift whole methods with their private helpers into the new module as plain functions that take
   the owner, or the state they read, as an argument. The host keeps a one-line call.
3. One family per commit, so a bad cut reverts alone.
4. The host keeps init, the per-frame or per-tick order, dispose and the public surface, in that order, readable top to
   bottom. Where order is behaviour (ticks, save sections), keep it as one visible list.
5. No barrel files and no re-exports left behind. Callers import the new module directly.
6. Shared scratch objects move with the family that owns them.
7. Lower the file's shrink-only line count in the architecture check in the same commit.
8. Stop at the budget with what is cut and green.

## Finishing a follow-up job

For the `-R-` jobs: something shipped once, and a review of the built game found work left.

1. Read the row's "Left to do". That is the whole job.
2. Open the anchor file and confirm what the review says is already there. If the review was wrong and the work is done,
   say so in the receipt and change nothing.
3. Build only what is left. Do not rebuild or restyle what works.
4. Where the brief uses an old name (Line, wave, Well) or breaks a rule (rings, gun heat, a forced camera), the glossary
   and rules in the build map win.

## Working a director job

For the `director` board only: the largest creative models (Fable, Opus, GPT Astra, Gemini Neon). The
rules are in [the build map](../build_map.md#director-board). The mechanics:

1. See what is waiting: `node scripts/fleet/fnd-next.mjs 5 --board=director --briefs`.
2. Write the design where the job says. A canon sheet goes under `docs/worldbuilding`. A design brief is
   one file under `plans/first-hour/briefs`, named `dir.<topic>.md`, opening with a title, one line of
   what the player gets, the files it touches and what to check in play, then the design.
3. Write the builder jobs as a spec file outside the repo (your scratch folder):

```js
export const NOTE = "Designed by DIRECT-ROUND-SHEETS: plans/first-hour/briefs/dir.rounds-foundry.md.";
export const rows = [{
  id: 'CONTENT-ROUND-RUSH-HOUR', board: 'design', priority: 22, budgetMin: 75, movesReplays: true,
  dependsOn: [], files: ['src/data/swarmCourse.js', 'src/data/swarmCourseCast.js'], tests: ['test/swarm-course.test.mjs'], deletes: [],
  title: 'Rush Hour: Wasps hide behind the freight',
  player: 'In round 7 freight crosses the room and the pack shelters behind it.',
  design: 'The call, the numbers, the exact lines, the recipe number.',
  check: 'own-tree: node --test on the tests above; npm run -s check:sim:quick; name the moved replay.',
  brief: 'plans/first-hour/briefs/dir.rounds-foundry.md',
}];
export const groups = [{ id: 'rounds-foundry', direction: 'The Foundry, round by round.', parts: ['CONTENT-ROUND-RUSH-HOUR'] }];
```

4. `node scripts/fleet/fnd-add.mjs <spec> --dry` lists problems and writes nothing. Fix them, then run it
   without `--dry`. It appends the rows and proves every existing row unchanged. A job's `tests` count as
   files it writes, so two jobs that name the same test file run one after the other: name only tests
   the job will really edit.
5. `node plans/first-hour/fh2-status.mjs --lint` must add no finding on your rows, and
   `node scripts/fleet/fnd-next.mjs 6 --explain` must still report a valid graph.
6. The id's first word is the domain: PLAY, SIM, CONTENT, FX, STRUCT. Priority is the milestone: 1 to 9 the
   first swing, 10 to 19 five strangers, 20 to 39 the free ten rounds, 40 to 59 Swarm on sale, 60 to 89 Adventure, 90 up
   tidying. Change a row that already exists with `scripts/fleet/fnd-edit.mjs`, never by hand.

## Fight recipes

### Recipe 1 · Swarm level-up card (example: Bounce, id gunner_bounce)

1. src/data/swarmRanks.js:32 — add the id constant. Then add rows to SWARM_RANK_TRAITS (:76, card to attack trait), SWARM_RANK_STEPS (:95, one text line per rank, 5 lines) and SWARM_RANK_META (:242, family and branch).
2. src/data/attackTraits.js:181 — the trait row (mod_bank_shot, maxRank 5, `trajectory.bounces` +1 per rank).
3. src/data/pilotTree.js:94 — a GUNNER row `[1,'Bounce',STEPS[id][0],rankedExtra(id)]`.
4. src/data/pilotLive.js:19 — add the id to PILOT_LIVE_NODE_IDS (without it the card is never dealt).
5. Give it its picture: a subject in `SUBJECTS` in src/ui/pilotCardPosters.js. The press there draws the poster in the card's own ink from a dozen lines (tools/art/house-prints/README.md, first row); a painted sheet is the other press. test/card-posters-hang.test.mjs fails on a dealt card without one.
6. src/ui/pilotCards.js:319 — HELD_RANK_LABELS.
7. src/audio/combatVerbCues.js:94 — the cue for 'projectile:bounced'.

Applied to the shot: src/combat/adventureAttackReaders.js:114, then attackSpec.js:488, then weapons.js:2780 emits the bounce.

**Easy to miss.** swarmRankCapFor (:67) if the cap is not 5. Thrown bodies read rank at src/systems/collisionConsequences.js:152. Survival result witness at survivalResults.js:615. Ids also in runSession.js:62-82.

**Tests.** test/swarm-ranks-compile.test.mjs, swarm-ranked-cards.test.mjs, swarm-rank-table.test.mjs, held-ranks-strip.test.mjs.

**Fastest check.** `node scripts/test-kit/own-tree.mjs --own=<files> -- node --test test/swarm-ranks-compile.test.mjs`

**Trap.** Adventure's Ricochet is a separate id, `gunner_ricochet`. Reuse that id and Swarm and Adventure collide (swarmRanks.js:46-52).

### Recipe 2 · Ranked pair / named combo (example: Shot+Bounce, RICOCHET)

1. src/data/swarmRanks.js:274 — add a `pair(id, name, a, b, line)` row to SWARM_PAIRS: the two card ids, the stencilled name and the line the card face prints. partnersOf (:298) reads it both ways round; swarmPairLive (:311) says whether a run holds both cards.
2. The pair's name and line show on the card through pilotCards.js (partnersOf).
3. What the pair does: src/systems/swarmCardTricks.js — CARD_TRICKS (:41) holds its numbers and createSwarmCardTricks (:72) its hands. A trick listens for receipts the game already publishes, queues, and acts once a tick from survivalArena's slot, before fields and physics. Four pairs live elsewhere and only announce from there: RICOCHET and PINBALL in weapons, STRIKE in collisionConsequences, FLAIL in telekinesis.
4. The system that does it announces `swarm:pair { id, x, z }`; the name is stencilled from swarmCardTricks.

**Easy to miss.** a new pair needs a hand somewhere: the table row alone prints a name and does nothing.

**Tests.** test/swarm-combo-word.test.mjs, test/swarm-card-tricks.test.mjs.

**Fastest check.** `node --test test/swarm-combo-word.test.mjs test/swarm-card-tricks.test.mjs` (through own-tree).

### Recipe 3 · Legendary and evolution

STEPS (legendary, example Domino):
1. src/data/swarmDraft.js:214 — add a row to SWARM_ROOM_LEGENDARIES (id, offerId `legendary_x`, fromWave, blurb).
2. The level-up hand deals it as a rare card from round 6 (swarmDraft.js:369).
3. src/systems/runSession.js:901 — choosePilotCard turns the pick into a `swarm_legendary` modifier record (:912).
4. src/systems/swarmLegendaries.js:75 and :242 — the effect reads ownedSwarmLegendaryIds(run) (:57).

STEPS (evolution):
1. src/data/pilotTree.js:216 — a PILOT_EVOLUTIONS row.
2. src/data/pilotLive.js:105 — add the id to the live set.
3. Effect reads `pilotHas(state,'evolution_x')`, e.g. collisionConsequences.js:1163.
4. Give it its picture: a subject in `SUBJECTS` in src/ui/pilotCardPosters.js (tools/art/house-prints/README.md). A room legendary is keyed by its offer id, `legendary_<id>`, which is the id its card face wears. Write the blurb in src/data/swarmDraft.js.

**Easy to miss.** the Circuit's Treasure node also draws from the legendary list (survivalCircuit.js:506). Evolutions open only at 4 points in each of the two branches plus 8 points total.

**Tests.** test/swarm-270-room-legendaries-4242.test.mjs, zc-seed-sw-081112-legendaries.test.mjs, crucible-evolutions.test.mjs.

**Fastest check.** those files through own-tree.

**Trap.** a legendary takes no hardpoint and is not a module. Do not add it to the scored pool.

### Recipe 4 · Named Swarm round (example: round 16 Rush Hour)

1. src/data/swarmCourseCast.js:161 — add a cast row with `recipeRound(n, stream, recipe, answer, lesson)` (lesson holds question and answerVerb). Budget goes in SWARM_ROUND_BUDGET (:70).
2. src/data/swarmCourse.js:102 — `courseRound(n, 'Name', 'brief line, 8 words or fewer', twistId, question, roomSpec(phase, machines))`.
3. twistId points at src/data/swarmTwists.js:47 (SWARM_TWIST_BY_ID) and a module in src/systems/swarmCourseTwists.js:865. Or use a card id from swarmEvents.js. Use null for no twist.
4. The planner reads it at src/systems/survivalWavePlanner.js:440. Announce: survivalAnnounce.js:268.

**Easy to miss.** round 1-10 casts need a `groups` recipe. The roster debut must match swarmCastFirstWaveFor, or swarmCourseCastIssues (:589) fails. A band round (2 or 8 mod 10) may only name a `minor`-tagged event card.

**Tests.** test/swarm-course.test.mjs, swarm-course-cast.test.mjs, swarm-course-twists.test.mjs.

**Fastest check.** `node --test test/swarm-course-cast.test.mjs` (through own-tree).

**Trap.** the course ends at round 30, and swarmCourseFor answers null past it. Any change moves the check:sim hash.

### Recipe 5 · Enemy type (example: Detonator Dart)

1. src/data/enemies.js:73 — the ENEMY_TYPES row: stats, `detonator`, aiDoctrine, `telegraph {cue}`.
2. src/data/swarmCharacter.js:65 — the character sheet row (tier, silhouette, hue, abilityId, tellId, counter).
3. src/data/swarmMode.js:396 — the SWARM_ROSTER row (role, weight).
4. src/data/enemyJobs.js — the job row, and an `ENEMY_TELLS` row: the wind-up's shape (drawn in powerFx.js `emitHullTell`), its sound (a recipe in audioRecipes.js) and its three-word answer. See them all: `node scripts/engine/world-stills.mjs show enemy-tells`.
5. Behaviour: the doctrine in src/data/aiBehaviours.js:90 (`detonator_run`), run by src/ai/combatDoctrine.js:766. Choreography: src/presentation/combatChoreography.js:41.
6. Look: src/render/visualFactory.js:2161 and :2270 (builder map), plus :2293.
7. Fuse sound: src/audio/bombAudio.js:647.
8. Put it in a round cast: swarmCourseCast.js.

**Easy to miss.** palettes.js:497 (telegraph colour). A silhouette key can only be shared if the hue differs. makeEnemySpawnSpec falls back to the first roster row on an unknown id.

**Tests.** test/detonator-dart.test.mjs, detonator-fuse-halo.test.mjs, swarm-character.test.mjs, swarm-character-drawn.test.mjs.

**Fastest check.** `node --test test/swarm-character.test.mjs` (through own-tree).

**Trap.** `armorFlat` at or above 8 makes a hull unkillable.

### Recipe 6 · Boss (example: Iron Maw)

1. src/data/encounters/capital-boss/iron-maw.js:15 — the definition: actors, plates, score() with acts and wings.
2. src/data/encounters/capital-boss.js:6 and :69 — register it in CAPITAL_BOSS_ENCOUNTERS.
3. src/data/swarmMode.js:465 — a SWARM_BOSS_ROTATION row (enemyId, scoreId). Round to boss map at :740. The enemy hull row is in enemies.js (dreadnought_boss).
4. Stamping: src/systems/waveMaterialization.js calls stampBoss. The score runs in capitalBossEncounters.js.
5. Name plate and bar: capitalBossRecord.js:72 feeds ui/survivalHud.js:1703, presentation/capitalBossPresentation.js:144 and swarmJuice.js:1284 (`swarm:bossHp`). Identity file: ironMawIdentity.js.

**Easy to miss.** the legacy boss marks (enemies.md §5). Arena-specific names live in arenaBossIdentities.js. Round-30 and wrap logic sits in swarmBossFor.

**Tests.** test/rc-02-iron-maw-boss-score.test.mjs, swarm-boss-round.test.mjs, fix05-swarm-leaks-boss-bar.test.mjs, swarm-boss-tricks.test.mjs.

**Fastest check.** `node --test test/swarm-boss-round.test.mjs` (through own-tree).

**Trap.** an act needs a tell of at least 90 locked ticks and at most 60 active ticks (`npm run content:check`, the build-time boss check in `scripts/content/check.mjs`).

### Recipe 7 · Player gun (example: Concussion Cannon S)

1. src/data/weapons.js:116 — the row (damage, rate, impulsePerHit, attackTraits).
2. src/data/vfxProfiles.js:587 — a WEAPON_IDENTITIES row (gunFamily, delivery, icon, stateBeats). The gun family is derived from it through gunFamilies.js:99.
3. src/data/arsenalIdentity.js:13 — the one-line HUD and shop text.
4. src/data/vfxProfiles.js:368 and src/data/audioRecipes.js:291 — the fire sound `sfx_wpn_concussion`. Fallback by id substring: src/audio/audioSystem.js:1904.
5. Fire: src/systems/weapons.js (`_serviceProjectileWeapon`).
6. Muzzle and impact: src/render/weapons/presenter.js and recipes.js.

**Easy to miss.** the copies of weapon rows in other files (weapons.md §5). Swarm hero-gun Forge forms: SWARM_FORGE_HERO_FORMS in swarmMods.js. A sound id with no audioRecipes row is silent.

**Tests.** test/ovh-08a-gun-families.test.mjs, weapon-vfx-techniques.test.mjs, player-guns-kill-enemies.test.mjs.

**Fastest check.** `node --test test/ovh-08a-gun-families.test.mjs` (through own-tree).

**Trap.** a new row field must reach every local copy (e.g. ai/tumbleRake.js). Rate, spread or flight changes move the sim hash.

### Recipe 8 · Power on keys 1-5 and a bend (example: Shove, Heavy Shove)

1. src/data/fields.js (FIELD_DEFS) and src/data/swarmFeelProfile.js — numbers and cooldown.
2. src/systems/fields.js `_deployRadial` — the effect. Math is in core/fields/fieldKernel.js.
3. Bend: src/data/pilotTree.js:255 (`bend_shove` bends list), the card row (:142-144) and pilotLive.js:48.
4. Bend effect: src/core/fields/fieldReadModel.js:113 (`pilotHas(state,'conjurer_heavy_shove')`) and powerVerbs.js:302.
5. Picture: src/render/vfx/kit/powerShove.js. Rail: src/ui/powerRail.js:88, :107, :138 (FLIGHT_POWER_COPY). Give the card its picture: a subject in `SUBJECTS` in src/ui/pilotCardPosters.js.
6. Sound: audioSystem.js:2294 (`fields:deployed:repulsor` to `sfx_field_deploy_repulsor`).

**Easy to miss.** a new power material must join createPowerFxPrecompileGroup. The cooldown scale is called without the power name (powers.md §5). Key aliases cannot be renamed without a save migration.

**Tests.** test/pro-powers-shove.test.mjs, power-rail.test.mjs, feel-shove-bars.test.mjs, vfx-kit-shove.test.mjs.

**Fastest check.** `node --test test/pro-powers-shove.test.mjs`. For the rail, `node scripts/ui-bench.mjs --shot=<id>` (I did not look up the shot id).

**Trap.** `FIELD_FLAGS.enabled` must be set in tests, or the fields system does nothing.

### Recipe 9 · Arena law / room machine (example: Foundry crusher)

1. src/data/survivalArenas.js:52 — ARENA_LAWS row (law, verb, line, signatureTrick).
2. src/data/foundryArenaPlan.js — the machine toys. A round enables them in swarmCourse.js roomSpec(phase, ['crusher']).
3. src/systems/survivalArena.js:2557-2596 — `_crushBody` routes damage with origin `crusher_jaws` and emits combat:crushed (:2581).
4. combat.js:330 maps the cause; :1059 tags the kill `crusher`.
5. Pay: survivalRewards.js:274-282 — a room kill pays x2.5 (SWARM_ROOM_KILL_PAY).
6. Word: swarmJuice.js SWARM_MACHINE_KILL_WORDS (data/swarmJuice.js:202).

**Easy to miss.** a whole new law room needs 9 registrations (swarm-arenas.md §6). Only the Foundry has a floor law. The crusher wakes every 10th round (FOUNDRY_CRUSHER_WAVE_PERIOD).

**Tests.** test/foundry-machine-kills.test.mjs, machine-kill-word.test.mjs, inf-crusher-bite.test.mjs.

**Fastest check.** `node --test test/foundry-machine-kills.test.mjs` (through own-tree).

**Trap.** a kill not owned by the player pays nothing. A machine hit must carry the player's assist or trap provenance (survivalArena.js:2540).

### Recipe 10 · Kiln line / combo word

No single announcer module. The owners:
1. Boss-card line: swarmBossTricks.js:110 (`kilnLine`).
2. Round brief and question: swarmCourse.js.
3. Run voice: src/systems/survivalAnnounce.js, capped at MAX_LINES_PER_WAVE (5).
4. Floor and plant lines (`comms:popup`): plants/pl15BoxSeat.js:99, pl69KilnsTip.js:91, survivalArena.js:2420.
5. Silence gate: data/swarmJuice.js:384-389 (kilnHostsArena, kilnSilentFor).
6. Display: `voice:say` goes to src/ui/voiceArbiter.js (the one-voice authority). The comms feed is ui/comms.js:774.
7. Combo and kill words: systems/swarmJuice.js emits `swarm:word`, drawn by ui/swarmJuiceHud.js.

**Easy to miss.** a new line must pass kilnSilentFor, or it speaks outside the Foundry. A line must also fit the per-wave budget, because alerts turn into voice lines.

**Tests.** grep test/ for swarm-announce (I did not locate it).

**Fastest check.** `node --check` on the file you changed.

**Trap.** a line over 8 words breaks the voice rule (swarmBossTricks.js:97).

### Recipe 11 · Account unlock between runs

1. src/data/survivalUnlocks.js:118 — an `entry({id, kind, label, blurb, grants, earn})` row. `earn` kinds include waves_cleared and pick_and_waves (:183-215).
2. src/systems/survivalUnlocks.js:41 and :118 — meetsUnlockCondition and evaluateUnlocks. A new `earn` kind needs a branch in meetsUnlockCondition.
3. src/systems/survivalRecords.js:2298 — settle calls evaluateUnlocks and returns `unlocksEarned`. It is saved in profile.unlocks inside the `sf.save.crucible_meta` bag.
4. Run Over: src/ui/screens/crucible.js:5363 prints "Unlocked — label". Setup screen: crucible.js:428 (`unlockLadderRows`).

**Easy to miss.** a practice run earns nothing (survivalRecords.js:2296). A duplicate settle returns an empty list. Unlocks add options only, never power (data header).

**Tests.** test/crucible-meta.test.mjs, crucible-swarm-screens.test.mjs, practice-settle-rewards.test.mjs.

**Fastest check.** `node --test test/crucible-meta.test.mjs` (through own-tree).

**Trap.** the catalog validator (survivalUnlocks.js:68) rejects a non-zero power vector.

### Recipe 12 · Hit/kill feedback event (example: combat:crushed)

1. Emit: src/systems/survivalArena.js:2581 `this._emit('combat:crushed', {entityId, toyId, machineId, lethal, pos, damage, speed, attackerId})`. A second emit is at :2961 for the player.
2. Visual subscriber: src/render/vfx.js:3204 `add('combat:crushed', p => this._onCrushed(p))`, handler at :11230; see render/vfx/crushRead.js. Floor marks: render/floorMarks.js:3104.
3. Audio subscriber: src/audio/audioSystem.js:3509 `bus.on('combat:crushed', ...)`, handler `_onMachineCrushed` at :6905, keyed by toy id at :286. Recipes: data/audioRecipes.js:4769.
4. Third subscriber: swarmJuice.js:238 and :480 (the word and finisher).

**Easy to miss.** a new event also needs a presentation subscriber of its own. Check docs/EVENT_ROUTING.md (regenerate with `npm run build:indexes`).

**Tests.** test/break-crush.test.mjs, inf-crush-read.test.mjs, b3c-crush-label.test.mjs.

**Fastest check.** `node --test test/inf-crush-read.test.mjs`.

**Trap.** `lethal` is read after routing, so a kernel-held hit has `deferred:true`. Do not treat it as a kill.

## World recipes

### World recipe 1 · Adventure mission (example: Book 1 "alloy_run", embodiedMissions.js:133-162)

1. src/story/campaign47a/embodiedMissions.js:119 — add a row to EMBODIED_MISSIONS (physicalContact steps, or bookContracts[] like :145 with type, storyTag 'campaign47a:…', reward_cr, params).
2. src/data/missionsData.js:2833 STORY_BEATS — objective, pay, next. Add the matching CAMPAIGN_BEATS row at campaignData.js:78.
3. src/systems/missionBoardOps.js:1030 _syncEmbodiedStoryOffer posts it. A new non-spine job needs its own _sync*Offer, called from ensureBoard.
4. Objectives, accept and pay: missionObjectiveOps.js, missions.js (acceptMission), missionStoryOps.js:2657 _advanceStory.
5. Tracker: ui:trackMission → state.ui.trackedMissionId → hud.js:764.
6. Save: missionStoryOps.js:3376 serialize.

**Easy to miss.** the 12-word cap on comms; an authored type needs proceduralWeight 0 and no _rollParams case; src/ui/missionPreflight.js must mirror _acceptPreflight.

**Tests.** test/story-campaign47a-live.test.mjs, story-spine-route.test.mjs, mission-preflight-mirrors-accept.test.mjs

**Fastest check.** node --test test/story-campaign47a-live.test.mjs

**Trap.** condition-free missions must write no condition state, or the sim hash moves.

### World recipe 2 · Story beat (example: Act II, journeyActs.js:23)

For a local encounter with its own cast and choices, edit the story in
[`scripts/build-lived-vignettes.mjs`](../scripts/build-lived-vignettes.mjs).
Orders 372–566 share [one runtime](../src/data/livedVignette.js).
For the 24 ambient scenes, edit [the cast, dialogue and outcomes](../src/data/ambientScenes.js).
Orders 913, 916, 922 and 925 also have dedicated mechanics in their numbered modules under `src/data/encounters/`.
Keep existing orders, actor slots and phase IDs stable for saves.
Run `node scripts/build-lived-vignettes.mjs --write`, then `node scripts/build-encounter-index.mjs`.
Check the path from hail to settlement with `npm test -- test/encounter-lazy-vignette.test.mjs`.

1. src/data/journeyActs.js:12 — JOURNEY_ACTS only groups beats into acts (title, goal, graffiti line). It triggers nothing.
2. Beats fire in missionStoryOps.js:2657 _advanceStory. It pays, sets flags, sets beatIndex and emits story:beatAdvanced.
3. src/systems/story.js:165 listens. It plays src/data/narrative.js:365 BEAT_CONTENT: hint, graffiti, comms, hudLie.
4. A beat can change: pay, unlock flags, board rows, branch, comms, graffiti.

**Easy to miss.** BEAT_HINT in missionStoryOps, the act's `beats` array, hud.js:992 tracker label, codex gating in src/data/codexPages.js.

**Tests.** test/u-journey-acts.test.mjs, w1-journey-framing.test.mjs, story-final-beat-pays-once.test.mjs

**Fastest check.** node --test test/u-journey-acts.test.mjs

**Trap.** story must run after missions in schedule.js, or the beat devices are lost.

### World recipe 3 · Named character with portrait and radio (example: Kessler, a dock contact)

1. src/data/stationResidents.js:17 CANONICAL_CONTACTS — add key, stationIds, name, role, line.
2. src/data/portraits.js:12 — add the portrait image key. Only listed keys get a face.
3. src/data/barks.js:1589 CONTACT_VOICE_REGISTERS for dock voice; BARKS :77 for faction flight barks.
4. Story lines: BEAT_COMMS/CONTACT_CARDS in embodiedDialogue.js:61 and :80.
5. Who decides when a line plays: src/systems/barkDirector.js, which calls voice.say → src/ui/voiceArbiter.js. The faction voice is picked in src/audio/barkVoice.js.
6. A flight character (Morrow pattern) also needs a data file, a src/characters rules file, a system, a src/sim/schedule.js entry, save keys and a model.

**Easy to miss.** stamp data.authoredCharacter; add normalize*Memory fields.

**Tests.** test/portrait-registry.test.mjs, local-portraits.test.mjs, bark-fill-reachability.test.mjs

**Fastest check.** node --test test/portrait-registry.test.mjs

**Trap.** never let one role photo stand in for several named people.

### World recipe 4 · Place or landmark (example: poi_memorial, Candle Fleet)

1. src/data/sectorAnchors.js:42 — add the poi (pos in sector-local coordinates, landmarkGlb, visualRadius). A zone goes in src/data/authoredPlaces.js; use appendAuthoredZones.
2. A glb is optional. Author it with scripts/author-place-archetype.mjs and register it in assets/ships/parts/parts_manifest.json. Without art the map draws a glyph.
3. Collision: src/data/collisionProxyManifests.js.
4. Chart and pointing: atlasIndex derives the chart marks; src/ui/navigationWaypoint.js and mission destinations point the player there.

**Easy to miss.** places need no art or presence; presence moves the sim golden. Run npm run check:atlas-integrity and check:map-frames.

**Tests.** atlas gate (docExampleValidates); sector-identity.test.mjs

**Fastest check.** npm run check:atlas-integrity

**Trap.** test in a nonzero-origin sector, not Helios.

### World recipe 5 · Station service screen (example: shipworks)

1. src/ui/station/screens/shipworks.js — create the screen. The factory is createShipworksScreen.
2. src/ui/station/stationApp.js:198 DESTINATIONS — add { id, label, icon, create, rail }. rail:true puts it on the rail and hub.
3. Add the label and key in STATION_CONTROLS (stationBindingMap.js) and STATION_HELP.
4. The station's services list comes from the sector chart (STATION_BY_ID, src/data/sectors.js).
5. Layout: src/ui/orrery/station-shipworksLayouts.js (the station-standard kit, stationStandard.js).
6. Shot ids: scripts/lib/uiBenchCatalog.mjs:208, which holds 'station-shipworks'. Add one per state.

**Easy to miss.** the rail is deliberately four places (Jobs, Market, Shipyard, People); don't add a fifth rail door. Phone layout: isPhoneLayout.

**Tests.** test/ui-bench-catalog.test.mjs; scripts/check-command-deck-ui.mjs

**Fastest check.** node scripts/ui-bench.mjs --shot=station-shipworks --walk

**Trap.** shoot the PNG, open it, and run --walk.

### World recipe 6 · Flight HUD element (example: Swarm Scrap counter)

1. src/ui/survivalHud.js:1843 — create the SCRAP word and figure in the round panel DOM.
2. The same file, update(dt,state) at :789, builds a view each frame. Scrap is v.scrapVal at :1299.
3. Wrong-mode hiding: isSwarmHudActive in src/ui/swarmGlass.js:15 toggles the body class sf-swarm-hud (survivalHud.js:798).
4. Adventure-side elements live in hud.js, or the Orrery cluster (src/ui/orrery/hudAdapter.js:565).
5. Phone: put the CSS @media in the same file (survivalHud.js:1959, max-width 900px). Orrery uses (pointer:coarse).

**Easy to miss.** Swarm callouts pass swarmGlassAdmits(state,{source}); the allowed sources are in swarmGlass.js:7. Callouts are three words or fewer, with no jargon.

**Tests.** test/swarm-glass.test.mjs, survival-hud-card-gauntlet.test.mjs, power-rail.test.mjs

**Fastest check.** node --test test/swarm-glass.test.mjs

**Trap.** no backdrop-filter in flight.

### World recipe 7 · Prompt, callout or lesson (examples per file)

STEPS (who asks / who decides):
- promptDeck: any system calls deck.offerDecision({id,kind,sender,…}), e.g. salvageTender/prompts.js:41. The deck owns the ladder, digit keys and gamepad.
- voiceArbiter: callers use helpers.voice.say({channel,text,id,priority}), e.g. barkDirector.js:1062. The arbiter owns the floor (CHANNEL_PRIORITY at :45).
- calloutVoice: firstBeatCentre.js:69 calls claimCalloutVoice(key,priority,ttl) before drawing a centre line.
- swarmTeaching: the Swarm round lessons (src/data/swarmTeaching.js) and first-sighting cards, queued with offerTeachingCard. It claims the voice under danger and over Kiln. Swarm-only.
A NEW prompt should use: a timed decision with verbs → promptDeck; a spoken or notified line → voiceArbiter; a fact → src/ui/toasts.js receipt; an alarm → src/ui/alerts.js.

**Easy to miss.** it must pass check:player-facing-labels.

**Tests.** test/prompt-deck.test.mjs, swarm-teaching-lock-adventure.test.mjs, bark-queue-ttl.test.mjs

**Fastest check.** node --test test/prompt-deck.test.mjs

**Trap.** before the deck existed, hand-styled cards overlapped and raced for digit keys.

### World recipe 8 · Full screen on the house kit (example: settings)

1. Create src/ui/screens/<name>.js exporting a def { id, mount, onShow, … }.
2. src/ui/uiRoot.js:322 SCREEN_MODULES — add { path, load: () => import(...), name }. A station screen goes in the DESTINATIONS table instead (recipe 5).
3. Push it: screenManager.pushScreen('<id>') (uiRoot.js:1561).
4. Kit: new screens use src/ui/orrery (tokens.js, <name>Layouts.js, instruments.js) plus the kit/ helpers. src/ui/deckplate is legacy.
5. Shot id: add an entry to UI_BENCH_SHOTS in scripts/lib/uiBenchCatalog.mjs:22, e.g. { id:'settings', screen:'settings', backdrop:'title' } at :38.

**Easy to miss.** the 12px type floor (npm run check:type-floor) and a phone sheet.

**Tests.** test/ui-bench-catalog.test.mjs, ui-bench-control-reachability.test.mjs

**Fastest check.** node scripts/ui-bench.mjs --shot=<id> --walk

**Trap.** "NOT MOUNTABLE" means use node scripts/ui-look.mjs --only=<id>.

### World recipe 9 · Sound cue for a verb (example: tether latch)

1. src/data/audioRecipes.js:2150 — add the recipe to RECIPES (id, category, type, wave, envelope). Optionally add SAMPLE_BINDINGS (:5161).
2. src/audio/combatVerbCues.js:68 COMBAT_VERB_CUES (or PLAYER_ACTION_CUES :88) — map the verb or event to the recipe id. Playback is installCombatVerbCueDispatch (:770), called from src/audio/audioSystem.js:3887.
3. Turn a SILENT row on: replace SILENT('reason') with the recipe string.
4. Name the cue in AUDIO_CUE_TO_RECIPE if it is emitted by name.

**Easy to miss.** the file is src/audio/audioSystem.js (docs say src/systems/). Add a caption in recipeCaptions.js. Add a VERB_CUE_OWNED_BY row (:437) if another subscriber already plays it.

**Tests.** test/combat-verb-cues.test.mjs, audio-recipe-integrity.test.mjs, fb-every-cue-captioned.test.mjs, feel-verb-cues-silent-fill.test.mjs

**Fastest check.** node --test test/audio-recipe-integrity.test.mjs

**Trap.** a second subscriber to a verb event double-plays. Never use Math.random in tick code.

### World recipe 10 · Music (example: sector bed and score identity)

1. src/audio/scoreDirector.js SECTOR_SCORE_IDENTITY — add the tonic/mode/colour row. Each sector gets a unique tonic+mode pair, and the band plays the Helios tune in it at once.
2. src/audio/themeMatrix.js SECTOR_BEDS — add a bed() row. Only 10 sectors have one; others get DEFAULT_SECTOR_BED.
3. A place with a tune of its own gets a row in src/data/scoreSheet.js PLACE_SCORES (key, scale, tempo, hall) and its patterns in src/audio/placePatterns.js. Instruments are drawn once, in bandKit.js.
4. Who plays when is one function: arrange() in src/audio/band.js. What the game tells the band is src/audio/bandScore.js.

**Easy to miss.** other sounds that should land in time ask audio._stuntGridTime; ones that should be in tune use audio._noteFreq.

**Tests.** test/ear-score-director.test.mjs, al-ear-2-sector-beds-4242.test.mjs, band.test.mjs

**Fastest check.** node --test test/band.test.mjs, then node scripts/sound-bench.mjs --only=music_<place>

**Trap.** a real AudioContext refuses things a test double allows (stopping an unstarted note, a hall at another sample rate); only the bench render shows it.

### World recipe 11 · Look mood for a place (example: vesta_forge)

1. src/data/sectorVisualProfiles.js:438 — add the sector profile { base, id, lighting{ambient,key,rim,fill,colours}, composition }. A profile may carry look:'<mood>'.
2. src/data/lookMoods.js:467 LOOK_MOOD_BY_PROFILE — map the profile id to a mood. Moods are in LOOK_MOODS :151 (surface, post, rig fields). A new mood is a new key there.
3. Resolution: resolveLookMoodId at :502, then src/render/look.js.
4. Quality gates: src/core/videoSettingsDefaults.js:88 ADAPTIVE_QUALITY_TIERS. shadows:true and the render graph with GTAO are on the `high` tier only. low and medium have shadows:false.

**Easy to miss.** the sector needs a row in SECTOR_COMPOSITIONS (`src/data/sectorCompositions.js`). Do not retune v1 in a shipped campaign: add a version and bump ARRANGEMENT_VERSION.

**Tests.** test/nocturne-settings.test.mjs, renderer-settings-runtime-truth.test.mjs (lookMoods tests: none found)

**Fastest check.** node --check src/data/lookMoods.js

**Trap.** authored values must hold at Balanced without shadows or AO.

### World recipe 12 · Saved field (example: version 35)

1. Bump CURRENT_VERSION in src/data/saveVersion.js.
2. Add src/save/migrations/vNToVN+1.js (pure) and register it in MIGRATIONS (src/save/migrations.js:35).
3. Add a fixture test/fixtures/save-migrations/vN+1.json.
4. Capture and restore through the section in src/save/sectionTable.js, or the owner's serialize/deserialize.
5. Add the field to fresh*/normalize* whitelists.

**Easy to miss.** the supported window in saveVersionWindow.js. The fixtures README is stale (still says 26..33; v34 and v35 exist).

**Tests.** test/save-migration-chain.test.mjs, save-migration-window.test.mjs

**Fastest check.** node --test test/save-migration-chain.test.mjs

**Trap.** a missing optional ledger must stay absent; an empty key moves the sim hash.

### World recipe 13 · Settings row (example: Night mode)

1. src/core/defaultSettings.js:24 — add the default (not gameState.js).
2. src/ui/screens/settings.js:1082 — add the row with rowToggle(label, getter, v => this._set(ctx,section,key,v)). Tabs are at :142.
3. _set (:894) writes state, laneWriteSetting and emits settings:changed. Persistence comes from the profile merge in src/core/graphicsProfileBootstrap.js:182.
4. Read it where it acts, e.g. src/audio/outputMix.js:7.

**Easy to miss.** the sim lane copy (laneWriteSetting) and settings:changed in mainToSimEventSurface.js:164.

**Tests.** test/settings-shape-lock.test.mjs, w2a-profile-settings-roundtrip.test.mjs, pro-15-settings-row-ownership.test.mjs

**Fastest check.** node --test test/settings-shape-lock.test.mjs

**Trap.** shape-lock fails if you add a key without updating it.

### World recipe 14 · Player-facing string

1. Strings have no single home: inline in the UI file, data tables (barks.js, narrative.js, embodiedDialogue.js), and src/localization (copy and layout).
2. Localization catalog en-US.generated.json is written only by scripts/extract-localization.mjs --write; no hand edits.
3. Key and button glyphs: src/ui/controlPrompts.js:249 controlPrompt(key, modality, state). CONTROL_PROMPTS (:164) has kbm, gamepad and touch tables. verbChip(:273) builds a chip.
4. Use {name} placeholders.

**Easy to miss.** add the touch wording to TOUCH_ACTION.

**Tests.** test/settings-first-hour-copy.test.mjs

**Fastest check.** npm run check:player-facing-labels

**Trap.** do not hard-code "Press F"; read the live binding.

## Kinds with no clean chain yet

These kinds are spread over several owners. Until the structure jobs fold them together, expect more edits than the recipe
suggests, and say in your receipt which extra file you had to touch.

**Fight.**

1. Kiln lines (10): at least 7 owners (swarmBossTricks, swarmCourse, survivalAnnounce, plants, survivalArena, swarmJuice, voiceArbiter), with no single table of lines.
2. Enemy type (5): 8 registration points across enemies, swarmCharacter, swarmMode, enemyJobs, aiBehaviours, visualFactory, palettes and bombAudio. The wind-up's shape, sound and caption are one `ENEMY_TELLS` row.
3. Player gun (7): the muzzle and impact look is spread over render/weapons and vfxProfiles. I did not trace the projectile mesh itself.
4. Arena law (9): a whole new room needs 9 edits. A single machine is cleaner.
5. Boss (6): the legacy marks, `swarmBossTricks` and the capital score are being folded together. Expect that to change.

**World.**

1. Player-facing strings (14): spread across inline code, data files and the generated localization catalog, with no single owner.
2. Prompts and callouts (7): four systems (deck, arbiter, callout claim, Swarm teaching), and no single entry point.
3. Looks (11): moods, sector profiles, compositions and quality tiers live in four files, and nothing tests a mood on its own.
4. Characters (3): two patterns (dock contact data versus flight systems), and the portrait, bark and voice owners are separate.
5. Flight HUD (6): Adventure HUD, the Swarm panel and the Orrery cluster are three separate owners.
