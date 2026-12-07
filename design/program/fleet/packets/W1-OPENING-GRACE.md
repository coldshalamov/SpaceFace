# W1-OPENING-GRACE — a bump in the flying lesson is an accident, not a crime

Seat: Claude builder (grunt). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: until the opening is over (the dock beat, the same span `openingQuiet` already covers), a collision kill or collision hit by the player on harbour traffic is recorded as an accident. It files no charge, adds no heat, costs no standing and dispatches no hunter. Gunfire, and a collision that ends a sustained assault, are still priced by the ordinary law. The one-rock exemption is deleted, because the grace belongs to the opening phase, not to one body.
Number: WANTED after ramming two berth haulers during "Latch the loose rock": yes today (2 × 0.084 reckless_kill heat crosses the 0.15 gate) → no (0 heat, outcome `accident`); opening-exemption predicates: 1 per-body (`isOpeningRockCollisionCollateral`, 3 call sites) → 1 phase predicate.
Budget: 2.5 hours.

## Why (playtest 1325, finding 11; read `.devshots/codex/deep-review/research/playtest-roots-1325.md` Finding 11 and Group C2 first)
- Law prices any witnessed collision kill as `reckless_kill` (`src/systems/lawSecurity.js:3213-3215`) with no opening check. Heat prices it at `0.28 × class × 0.5` (`src/systems/heat.js:513`): two rams cross WANTED (`heat.js:52`), and lawful hunters then chase a pilot who is still in the flying lesson.
- The only opening exemption is per-body: `isOpeningRockCollisionCollateral` (`heat.js:987`), read at `heat.js:579`, `lawSecurity.js:1226` and `lawSecurity.js:3141`. Its own comment says rams "are priced by the ordinary law". The lead overturns that rule (W-1, 2026-12-06). The harbour is authored quiet (`src/data/sectorZones.js:93`, "NO hostile spawns"), and a new pilot learning to fly through dense traffic must not be made a criminal for clumsiness. Every major game that teaches flight in a populated space does the same.

## Build (the design call)
1. **One phase predicate.** In `src/onboarding/openingQuiet.js` add `export function openingCollisionGrace(state)`. It is true exactly while `openingQuiet(state)` is true. Header comment: collisions during the opening are accidents; gunfire is never graced. It is a pure read: no RNG, no mutation.
2. **Law (kills).** In `src/systems/lawSecurity.js`, kill adjudication (around 3141-3215):
   - When `collisionKill && !sustainedAssault && openingCollisionGrace(state)`, publish the one witness truth with a new outcome, `'accident'`. File no report, charge nothing and dispatch nothing. Keep `chargeKind` for every other case.
   - Replace the `isOpeningRockCollisionCollateral` read at ~3141 with this rule.
   - At ~1226 (the harm/aggro path), skip collision-origin harm (`payload.origin && payload.origin.kind === 'collision'`) by the player while `openingCollisionGrace(state)` is true.
   - Make every consumer of the truth receipt treat `'accident'` as no charge and no standing change. That means `src/systems/factions.js` and anything else `git grep -n "outcome === 'unwitnessed'\|outcome === 'lawful'" -- src` lists. Edit only the lines needed.
3. **Heat (hits).** In `src/systems/heat.js` `_onDamage` (~579): while `openingCollisionGrace(this.state)` is true, collision-origin harm by the player mints no heat. Delete `isOpeningRockCollisionCollateral` and its export. `git grep` must show no reader left.
4. **Not changed:** gunfire in the opening; the sustained-assault rule (SF-159: repeated harm in the window still makes the ending collision an unlawful kill, grace or not); anything after the dock beat; NPC tow keep-out; Vael/Verge opening gates; all presentation (another builder owns `src/ui/sectorLawPresenter.js` and `src/ui/wantedReason.js` right now; an accident shows nothing new).
Files: `src/onboarding/openingQuiet.js`, `src/systems/lawSecurity.js`, `src/systems/heat.js`, `src/systems/factions.js` (only the receipt-outcome lines), and the tests below.

## Checks
- New `node --test` file `test/w1-opening-grace.test.mjs`, with payloads shaped exactly like the real emitters (find the `entity:destroyed`/kill and damage emitters with `git grep`):
  - In the opening, a player ship-collision kill of a neutral hauler gives outcome `accident`, player heat 0 and no standing change. Two such kills still leave the player un-WANTED.
  - The same kill by gunfire in the opening still charges.
  - A collision kill after three or more recent harm events (sustained assault) in the opening still charges `unlawful_kill`.
  - After the dock beat, the same collision kill charges `reckless_kill` as before.
- Rewrite any test that pinned the per-rock rule, with the new rule in its message: `git grep -ln "isOpeningRockCollisionCollateral\|OpeningRock\|opening rock" -- test`. Run every test that imports the four changed source files.
- `node --check` on changed files.
- `npm run -s check:sim`: sha256 must stay `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. If it moves, stop and write in the receipt which collision in the 47a tape changed verdict; do not re-record.
- Known red before you started (not yours): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Replays
This may move Adventure behaviour-lock replays that ram traffic in the opening. Do not re-record anything; the lead runs behaviour-lock after landing.

## Rules
Edit only the files named. No game boots, browsers, stills or captures. Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
