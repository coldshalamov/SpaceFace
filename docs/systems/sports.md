# Sports: stunt scoring

Read this before changing the stunt recognition and scoring code that rewards sport-like flying.

## 1. What the player meets

Tricks done with rope, rocks, fields and rebounds are recognised from physical evidence, named,
scored as style and credited to the encounter's threat.

## 2. How it works

### Stunts (`src/combat/stunt*.js`, `src/systems/stuntGrammar.js`)

- `stuntGrammar` (registered in `core/registry.js`) is the one live owner: it feeds the detector,
  banks style and emits `stunt:bridge`, `stunt:styleBanked`, `stunt:arenaLawBounty`,
  `stunt:salvageRights`, `stunt:salvageRightsClaimed`, `stunt:lineContractCompleted`. It is saved as
  `data.stunts` (`STUNT_SYSTEM_SCHEMA_VERSION`, payload bounded by `STUNT_SAVE_PAYLOAD_LIMIT`).
- `stuntEvidence.js` is the physical journal (`bindStuntEvidence`, `observeAppliedImpulse`,
  `observeConstraint`, `observeContact`, `observeRelease`, `serializeStuntEvidence`);
  `stuntProjectileEvidence.js` and `stuntFlightEvidence.js` add shots and flight intercepts.
- `stuntRecognition.js` is the vocabulary and classifier: `TRICK_DEFINITIONS`, `KNOWN_TRICK_IDS`,
  `STUNT_CONSTANTS`, `classifyStuntEvidence`, `createStuntDetector`, `stuntVariantFor`.
- `stuntScoring.js` is pure accounting: `THREAT_REWARDS`, `admitStuntThreat`, `PRIMARY_SCORING`,
  `executionFactor`, `candidateStyle`, `allocateStyle`.
- `stuntWitnesses.js` decides who saw it (`observeStuntWitnesses`, `sampledStuntWitnesses`), titles
  and reports; `stuntRunRules.js` stamps rule revisions and the assist profile; `stuntSaveReferences.js`
  remaps ids on load.

## 3. Rules and numbers in force

Stunts:
- `THREAT_REWARDS` base score and style budget: none 0, fodder 100, skirmisher 200, heavy 400,
  elite 600, boss 2000; credits are score / 10.
- `PRIMARY_SCORING` base style by trick: 50 (rock_discovery), 90 (bolas, wrecking_ball, tow_kill,
  bank_job, ore_shotgun), 140 (clothesline, well_golf, dead_mans_mass, return_to_sender, kickstart,
  needle_thread, one_two), 200 (slingshot_golf). Rarity follows base score (200 legendary, 140 rare,
  90 uncommon, else common). `collateral`, `near_miss`, `razor_release` never pay alone.
- `candidateStyle` = repetition * (base * `executionFactor` + razor 20 or clean 5 + 15 per extra
  collateral up to 4 + 10 close-shave bridge), capped at 300. `executionFactor` is
  1 + 0.15*clamp(log2(payload/hull mass), 0, 2) + 0.20*clamp((k-0.30)/0.70, 0, 1), floored to 3 places.
- `STUNT_CONSTANTS`: impulse window 480 ticks, sling window 480, chain window 180.
  `EVIDENCE_LIMITS`: 32 episodes, 32 nodes, 8 terminals, 4 edges, horizon 480, gap 180.
- Witnesses: `MAX_WITNESS_RANGE = 450`, `MAX_LOS_CHECKS_PER_PASS = 16`.
- Only threats admitted as `runCohort === 'survival'` and reward-eligible earn; admission is fixed at
  materialisation (`admitStuntThreat`), so later level, mass or loadout changes cannot promote a life.
- Rule stamp: `STUNT_RULE_REVISIONS` (`scoringRevision '2'`). `stuntAssistProfile` is `cinematic` or
  `flow` from `settings.gameplay.stuntMoments`.

## 4. Decided, not yet built

Nothing recorded. The owner rulings and the game description do not mention sports.

## 5. Traps

- Witness reports, titles and barks are Adventure-shaped: `adventureStunts` is true only with no run or an adventure run, and those paths return early otherwise.
- Evidence is bounded and pruned (`pruneEvidence`); a trick that needs older evidence than the
  horizon is lost, not extended.

## 6. Where to change X

- Change trick names, families or base scores: `rows` in `stuntRecognition.js` and `PRIMARY_SCORING`
  in `stuntScoring.js` (keep both in step).
- Change threat payouts: `THREAT_REWARDS` and `admitStuntThreat` in `stuntScoring.js`.
- Change who witnesses a trick: `stuntWitnesses.js`.
