# ENG-AI-ROSTER-1 — Adventure's per-tick AI bookkeeping stops building strings and walking rocks

Seat: DeepSeek (OpenCode). Build it, test it, commit by exact paths. Do not push. No game boots.

Changes: the Adventure sim step is ~14 ms p50 against an 8 ms budget and tacticalAI is ~30% of it. Two per-tick costs in the Adventure brain are pure bookkeeping, verified at HEAD:
(1) `src/systems/aiPorts.js:2292-2311 liveRosterMembershipKey` concatenates a long template string for EVERY roster hull on EVERY tactical tick (id, squad, doctrine, faction, formation, spacing, bound, role, doctrine id, capability list `caps.join('+')`, faction-behaviour signature, team) and compares it to the last tick's string (`:701-708`) just to learn "nothing changed". That is dozens of string allocations and a `Map`-free O(n) compare per tick; `entity.id` and every field are already available.
(2) `src/ai/adventureSenses.js:212-250 updateAdventureSenses` walks the FULL `state.entityList` (rocks, projectiles, pickups, stations included) every tick, calls `recordsFor(state)` inside the loop (`:231`), and allocates `String(entity.id)` three times per hostile ship (`:232`, `:237`, and in `heardEngagedWingman` `:86` once per candidate per call: O(ships squared) string allocations, `:72-91`).
Design call: (1) the roster signature becomes an allocation-free comparison against a retained snapshot: keep one parallel array per field (`Float64Array` of ids and teams, plain arrays of the already-interned strings or small integer ids from a module-level `Map<string,int>` intern table) written in the same pass and compared in place; the compare short-circuits on the first changed hull and the slow path (rebuild squads) is unchanged. (2) the senses driver iterates `state.entityIndex.shipLike` when the index is ready (the exact pattern `heardEngagedWingman` already uses at `:73-77`, falling back to `entityList`), hoists `recordsFor(state)` out of the loop, and the record map is keyed by the numeric entity id (not `String(id)`); move every reader (`:86,101,195,232,237` and any in `engagementAuthority.js`, `tacticalAI.js`, `ui/hud.js`, `ui/targetCondition.js` that reads the records: `git grep -n "recs\b\|\.recs" -- src`) in the same change.

Number: `node scripts/bench-sim-fight.mjs --scene=adventure --profile` `tacticalAI` ms p50 (two runs each, alternate before/after) and its allocation count if the profile prints one: before -> after. Target: the roster path and the sense driver together drop by at least a third of their current cost. Behaviour must not move: `check:sim` digest unchanged.

Budget: 90 minutes.

## Build
1. `aiPorts.js`: replace `liveRosterMembershipKey` (and its `this._liveRosterMembershipKey` string) with the retained-snapshot comparison described above. Same inputs: every field the old key read, so a change to any of them still rebuilds the roster. Keep `profileSignature(factionBehavior)` by caching its result per `ai.factionPresenceDoctrine` object in a `WeakMap` (it is derived from that one object).
2. `adventureSenses.js`: index-lane iteration, hoisted records map, numeric keys, and `heardEngagedWingman` with no `String` allocation in the inner loop.
3. Tests: rewrite assertions that read the old string key or `String(id)` record keys with the new rule in the message (`test/ws2-adventure-senses-visible.test.mjs`, `test/sg06-squad-fire-discipline.test.mjs`, `test/pkg2-adventure-first-hour.test.mjs` pin senses behaviour: they must still pass for the same behaviour). Add one focused test: change each field the old key included (doctrine, faction, formation, spacing, role, capability list, team, a hull added, a hull removed) and assert the roster rebuilds exactly when the old key would have changed, and does not rebuild when only position changes.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <the three senses tests + your new test + tests importing aiPorts; git grep -ln aiPorts -- test; max 8 per call>`.
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- npm run -s check:sim` exit 0, digest equal to HEAD with only your edits. No game boots.

## Do not touch
`src/systems/tacticalAI.js` (a cloud lane is building a staggered think schedule there; if a reader of the senses records lives in it, say so in the receipt and keep the old numeric-or-string lookup working through a tiny `adventureSenseFor` accessor in `adventureSenses.js` instead), `src/ai/stack.js`, `src/core/simCoreFlags.js` (the simLean switch job), `src/combat/{targetSelect,aimPoint,autoTargetMode}.js`, `src/systems/{input,gamepad,telekinesis}.js`, `src/render/**`, `src/ui/**` (read-only; if `ui/hud.js` or `ui/targetCondition.js` read the record map directly, leave a compatibility accessor exported from `adventureSenses.js` and report the two call sites for the UI owner).

## Worker note
DeepSeek runs on an account with high concurrency. If the packet splits into independent pieces with disjoint files, the worker may use parallel subagents for the pieces, then integrate, test and commit. Never run tree-wide git reset/restore/stash/clean or git merge; stage exact paths and commit by path.
