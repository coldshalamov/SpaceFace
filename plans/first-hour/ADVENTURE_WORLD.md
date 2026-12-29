# Muse — Adventure world continuity and mission lifecycle

Keep the same people, promises and consequences as the pilot moves between sectors, saves, returns and starts another campaign. Fix repeated event effects and prevent inactive places from costing as much as active ones.

## Start here

Work in the main SpaceFace checkout on shared local `master`. The economy assignment is complete. Keep [the queue and Claude handoff](BLOOD_FOUNDATION.md#github-checks-and-optional-tuning) and check recent `.devshots/blood-foundation/{muse,claude}.md` entries. Source files below are in `src/systems/` unless a different path is given. Test names omit `test/` and `.test.mjs`.

1. Run `node plans/first-hour/world-bindings.mjs factions world`. Start L1 now. The lead owns L, then M. One available authorized helper can start R1–R4 in disjoint files then W. A reviewer can test lifecycle changes, inspect CI and check save compatibility. One lander commits verified owned paths. If alone, do L1, R1–R4, remaining L, W, M and J. The only additional reviewer authorized here is GLM through the existing zcode seat.
2. For one job read `rg -A 5 '^### L1 ' plans/first-hour/ADVENTURE_WORLD.md` with its ID. The recorded failures are leads from master `a2ae0f34f8`. Reproduce on current code. If a case already passes, verify the actual outcome, reuse evidence and move on. Preserve unrelated work and challenge a suggested solution when the evidence disagrees.
3. Scope is **headless Adventure**. Keep the economy work. Leave frontend, graphics, audio, native physics, steering, combat rules, Swarm, workers, Blood and the combined checkout to their owners. Change only lifecycle code in shared files. **Claude adds a `light:killed` listener in factions.js**. Share the binding pattern and combined test at L1, keep its reward logic intact. Do not transfer existing Blood code into master.
4. Check the corresponding event owner and its small test first. Use temporary saves, `state.simTime` and `state.rng`. Retain old-save support, version any necessary format change, preserve reference replays and avoid new global state. No full local suite, broad checkout operations or extra paperwork. Keep using the main game lock for any game launch.

## How to run 50 jobs without losing the thread

Use `node plans/first-hour/world-work.mjs` for the list. `show L1` prints one assignment, `tests R1,R2` prints space-separated test paths. Read this opening once, then use one job at a time. Keep the same goal through restarts. Short notes in main's `.devshots/blood-foundation/world-progress.md` are enough. Record IDs, result, owned SHAs, one-line evidence, unresolved case and next owner at each batch. Mark review and GitHub status separately. If absent start L1. Never reset an earlier builder's work.

**Parallel work.** Start with a lead/lander, a rescue builder, a test author and an independent adversary if available. Reuse Muse's native Ember helpers. Add read-only investigators on disjoint questions while memory allows. No extra game boots or nested swarms. Give helpers only their card, nearby source, one input and observable output. Only the lead commits. For shared files, give the second worker a test or isolated proposed diff. Keep one active writer per file. No worker switches branches or stages another person's work.

| When | Work ready together | Do not overlap |
| --- | --- | --- |
| Start | L1, R1, R2, R3, R4, a direct listener census | Only R1 edits survivorPod. L1 coordinates factions with Claude. |
| Repair | L2 after R1, L3, L4, L5, W1, M1 | Sequence work on shared mission, world and traffic files. L6 verifies L1–L5 together. |
| Build | W2–W5, M2–M5, T1–T5, P1–P5, H1–H5, K1–K5 | P follows L1. H follows affected L/M owners. K follows L3. Read first, patch by owner. |
| Challenge | D1–D5 as soon as their owners land, then J1–J5 | Do not wait for an entire phase to test a shared edge. |

**Attack recipe for a fresh helper.** Send the output of `node plans/first-hour/world-work.mjs attack L1` (replace ID) before the builder explains a solution. First vary event order or duplicate a command. Then save one action earlier. Then reuse an ID, saturate the relevant cap or replace the campaign. Try the highest-risk pair together. Return the shortest failing action list, expected and actual facts, first wrong writer and a runnable regression. If none, name exactly what was explored. Have the tester prove a sensitive assertion fails on the old revision or a test-only injected fault. Never check in a planted fault.

**GLM review and help.** The owner authorizes the executing Muse lead to use the installed zcode GLM-5.4 Max seat for this assignment. No other paid launches. Use a fresh read-only plan-mode review roughly every 4–6 related jobs. Review earlier at a risky change to save compatibility, payment, actor identity or session isolation. Combine fixes under one follow-up. Keep working independently during a review. Never count a timeout, quota message or partial answer as approval.

```powershell
# Replace example IDs and variables with actual completed jobs and ONLY your commits.
$tool = 'plans/first-hour/world-work.mjs'
node $tool review L1,R1,R2,R3,R4 $sha1 $sha2
# Add --send to actually run the printed zcode request.
node $tool review L1,R1,R2,R3,R4 $sha1 $sha2 --send
# When stuck, give one concise problem with input, result and two things already tried.
node $tool assist T2 HEAD "Promotion succeeds twice after restore. Repro in test/far-actors.test.mjs. Stable ID and lease checks alone did not fix it. Which owner is first wrong?" --send
```

After two failed approaches, conflicting rules or uncertainty over a cross-system change, ask GLM before a third rewrite. Verify findings locally. Fix confirmed issues and rerun focused tests. A reviewer advises, the lead owns the patch. If unavailable, leave the exact pending review, narrow the fixture, use independent Ember adversaries and continue unrelated work. No silent model substitution, busy retries, review of mixed history or unreviewed promotion.

**Fast feedback.** Test the first counterexample, then its opposite and the closest control. For a green existing case, try the adversarial variation specified on the card before closing it. No gratuitous edits or invented targets. Retain structural improvements and bounded work even when noisy timing is inconclusive. Prefer one reusable fixture per domain. Keep a small permanent test for each real fault. A new defect found in scope becomes a child case of the originating ID until fixed and checked.

- Commit by owned paths on local master after a coherent checked fix. Keep reviewed and integrated distinct. Use `node scripts/ci/integration.mjs --status` and existing Actions first. If coverage is missing on a published commit use `$paths = node $tool tests R1,R2` then `gh workflow run all-tests.yml --ref foundation/integration -f "tests=$paths"`. Inspect actual `headSha`, check ancestry and the named tests ran. Split a failing group to the first differing test. Report a blocked queue, keep implementing locally and never bypass it.
- Run bulk checks on GitHub. For disposable probes use `node scripts/fleet/housekeeping.mjs run node probe.mjs` and `process.env.SF_SCRATCH`. Keepers leave scratch before exit. Keep files and sessions isolated. Avoid repeated full logs and whole-tree diffs. Use only temporary saves.
- Finish when all 50 have evidence, all independent defects are repaired and the final mixed cases have been tested. A pre-existing failure in your scope is still yours. Unresolved external dependencies, unavailable review, missing combined proof or unverified CI stay explicitly open. No percentage or job count overrides a failing test.

## L. Stop duplicate effects and cross-session writes

[Run the probe](world-bindings.mjs) with `node plans/first-hour/world-bindings.mjs` or append one or more exact system names. It uses real systems and event buses with small synthetic states. It exits 1 on a leak by design. Its columns show first initialization, third initialization, after destroy, old bus after a switch and new bus after destroy. Aim for the same event set on each init and zero residual bindings, preserving unrelated subscribers. Initial figures are observations, never constants to game. This tests reinitialization and teardown. A normal Continue may follow a different path.

### L1 — A single standing award must stay single

- `factions` measured **21 / 63 / 63 / 84 / 21**. One +2 on `faction:repDelta` produced +2, then +6 after three inits, +6 after destroy, +8 in the new state from an event on the old bus and +2 after final destroy. Verified in-memory fix gives **21 / 21 / 0 / 0 / 0**, deltas **2,2,0,0,0**.
- In `factions.js` release previous subscriptions before replacing state or bus. Inside init use a small local `listen(event, fn)` which stores the unsubscribe returned by `ctx.bus.on(event, fn)`. Route the 21 registrations through it, preserving order. Drain only those callbacks in an idempotent destroy. Clear module `_state` only if this owner still owns that pointer. Preserve defaults for other active sessions. Never reset standing on rebind.
- Add the +2, teardown and stale-bus proof to `reinit-listener-drain`. Check `faction-wiring` and `faction-ledgers-save-roundtrip`. Tell Claude to register Blood's extra listener with the same local helper on the combined copy. One extra initial binding there is expected.

### L2 — Survivor and recovery choices

- `survivorPod` measured 16 → 48 → 33. The anonymous wrapper on `sector:enter` differs from the method passed to `off`. Capture the original disposer, stop previous bindings before assigning the next context and protect both New Game event names. Preserve the rescue helper and restore-error path. Same file as R1, coordinate one writer.
- `recoveryEncounter` measured 13 → 39 → 26. Its init overwrites `_unsubs`. Drain that list before reassigning the bus. Keep actual campaign data intact. Prove one investigation and one choice after rebind, no scan from the old bus. Run `survivor-pod-rescue-commit`, `recovery-encounter` and `sker-bounty-wrecks-recovery`.

### L3 — Salvage and station contacts

- `salvage` measured 8 → 24 → 24. Track the actual unsubscribe functions including `sector:demoted`, `scan:completed` and restore. Check one scan invokes one action. A resident return must retain partial salvage. Full demotion forgets only that sector's point ledger. Use `salvage-point-wreck-single`.
- `stationContacts` measured 35 → 93 → 58. Reuse its existing `_subs` pairs and old bus before resetting the list. Keep manifest table disposal and listener order. Do not clear saved contact progression just to rebind. Exercise one counter delta and one station news receipt after rebinding with `station-contact-counters` and `batch3-rescue-continuity`.

### L4 — Finish mission and contract teardown

- `missions` measured 153 → 153 → 13. In `src/missions/blackFlagMissions.js`, `installBlackFlagMissions` owns a separate `_blackFlagMissionOffs` array. Reuse a single cleanup routine from replacement and `missions.destroy`. Prove no late dock, shipjack or save callback touches old state. Check `black-flag-missions` and `black-flag-rendezvous-save`.
- `economyContracts` measured 11 → 33 → 22. Its manual off list is already present. Detach before handler references or bus change. Retain freight acceptance, boarded offers and mass slip semantics. Run `economy-contract-risk` and `m15-shortage-at-the-gate`. Replaying a receipt may notify an observer again but cannot pay twice.

### L5 — Nested traffic owners

- `traffic` measured 130 → 176 → 90 and left 12 on a freshly destroyed bus. Start at `traffic.init` and `destroy`. Compare direct registrations with `installCaptainMemory`, `installColdburnRey` and any other child installers. Dispose the old children before overwriting handles. Unregister machinery on its original state. Trace residual events by name. Avoid touching job planning or steering.
- Verify first init → destroy separately, three inits on one bus, then another context. Use `traffic-restore-roster`, `traffic-sector-causal-chain` and `npc-job-freight-arrival`. One unload, one captain consequence, no stale settlement. Do not suppress legitimate multiple subscribers to the same event.

### L6 — Make the repair last

- Preserve the world control (73 → 73 → 0). Run all nine owners. Add lasting assertions to `reinit-listener-drain`, including a foreign subscriber and a second dispose. Exercise normal Save/Continue and New Game separately. Show a real effect on each path where the defect was observable. If the lifecycle fixture differs from production, say which path is proven.
- Prefer the local disposer pattern already used in `world.js`. If multiple new copies are identical, share only that helper. Never clear the bus, change dispatch order or add global dedupe. Keep the probe until the permanent tests cover its checks. Avoid maintaining two copies of identical tests.

## R. Repair four reproduced failures

The following [full-suite failures](https://github.com/coldshalamov/SpaceFace/actions/runs/52365070593) also failed locally. Six targeted cases including two rescue controls passed with the proposed changes in temporary memory. No changes have been made to game code or the tests by the planner.

```powershell
node --import ./scripts/test-kit/register.mjs --test --test-concurrency=1 --test-name-pattern="terminal retirement|refused physical|synchronous rescue|Bounty Wrecks POI|public Save envelope|live Helios board" test/batch3-rescue-continuity.test.mjs test/sker-bounty-wrecks-recovery.test.mjs test/tethys-finite-shipment.test.mjs test/first-board.test.mjs
```

### R1 — Drain both dead rescue pods without removing a replacement

- In `survivorPod._tickCausal`, `payloadScanList` uses a live-only query. The second loop deletes a dead pod's tracking entry while its body stays registered. In the existing `byEntityId` loop, after resolving the current entity and **before** the invalid/dead discard, handle a dead causal payload with a resolved stamp. Check type, causal payload subtype, no `data.playerWreck`, nonempty matching `memoryId` and any available generation. The live-only player-wreck helper alone is insufficient on a dead body.
- Call existing `disposeEntity` with the original entity. If removal was refused and the exact body and stamp still match, retain tracking to retry next tick without another payment. If a callback replaced the record, do not delete that replacement. Verify two adjacent dead pods, refusal then success, recycled ID with different identity, living neighbor and player wreck. No all-entity scan. Use `batch3-rescue-continuity` and `survivor-pod-lifecycle`.

### R2 — Tethys saves in the middle of a handoff

- In `tethys-finite-shipment` the partial arm compares a Promise to true. Adding await alone yielded `no_save`. Give that async test a `t` argument, import `campaignStore` from `./helpers/campaignStore.mjs` and replace only the partial arm's localStorage imitation with the following. Keep the other three raw-envelope arms.
- `saver.helpers.saveFileStore = (await campaignStore(t)).store;` then `assert.equal(await saver.saveAsync('quick'), true, JSON.stringify(errors));` then `loaded = await saver.load('quick');`. Keep the assertion on loaded, the 6-unit sum, 12 actors, original crew identity and both continuous and gate returns. Always dispose the sim.

### R3 — Sker recovery uses a real world context

- In `sker-bounty-wrecks-recovery` the isolated `Object.create(world)` has no state. `racingCorridorSceneryShift` reads `state.world`. In that fixture set `system.state = { world: { sectors: {} } }` before calling `_spawnPOIs`. The no-circuit case then passes. Leave the shared corridor and placement logic intact.
- Keep the scan and actor assertions. Run the existing repeated investigation, reload and re-entry cases. Expect one recovery body per stable site and one settlement. If the real simulation also faults, isolate a simulation case before editing an owner.

### R4 — The first Helios board and the story exception

- `first-board` treats the B1 alloy story as an ordinary faction offer. Verify the existing explicit exception in `missionBoardOps._pruneFirstHourFactionRows` against `contract-47a-b1-followup`. The observed exception was exactly `campaign47a:b1:alloy_run`, source `campaign47a.embodied`, faction `faction_mts`.
- Keep the four-faction count on the **whole** board, ordinary allowlist, required ticket sequence, rewards and pinned starter. In this test recognize only that exact story triple. Prove an ordinary MTS row still cannot slip through by injecting one into a retained board and refreshing. No broad story bypass, faction recast or cap increase.

## W. Sector ownership and durable identity

### W1 — Preserve an actor across three levels of detail

- Start from `m2-world-records` and `world-residency`. Track one mission NPC, one unclaimed ship and one unrelated neighbor. Visit Helios → Tethys → Helios first inside resident capacity, then force genuine eviction with the existing tight-cap fixture. Repeat with one hull damaged. Assert one living body per durable identity, preserved vitals and original ownership. An inactive record backing a live body is legal.
- Follow `world._commitSectorDurableRecords` → `_demoteSectorToRecordOnly` → `_rematerializeSectorRecordsChunks`. Capture before culling. Match by stable record ID using the existing live index. Test that a reused numeric ID with a different record is untouched. Never resurrect ambient scenery by promoting it to permanent.

### W2 — Separate removal, loss and transfer

- Use `sfq-b080-mission-record-retirement` and `rescued-worker-world-record`. Compare eviction, kill and vessel handover for the same actor. Record-only removal is not death. Kill before and after demotion must agree. A claimed hull may change carrier without becoming a new ship on return.
- In `world.js` inspect `markWorldRecordDestroyed`, `transferRecordToVesselCustody` and `clearWorldRecordJobAnchor`. Delay an old capture until after the terminal fact. `src/world/worldRecords.js` must preserve the tombstone when merging. Release job anchors only when no remaining mission still needs them.

### W3 — Full record budget and stale data

- In `world-retention-resource-compaction` and `pq-033-02-convoy-cap-job-release` exercise capacity minus one, exact capacity and one over. Include a mission target, a named actor, a player-caused loss, recent anonymous traffic and an older reclaimable row. Repeat insertion in reverse order and round-trip the bag twice.
- Compare survivors at the same timestamps against the documented age and stable-ID ties. Inspect `enforceSectorBound`, `gcExpiredRecentMemory` and `upsertRecord`. If every row is protected, a refused insert must leave no phantom job, leaked slot or partial replacement. Do not raise caps or discard unknown save fields.

### W4 — Interrupted promotion and stale continuation

- Use `adventure-sector-residency`. Start a record-dense return and stop at a real yield in `_rematerializeSectorRecordsChunks`. Supersede it with another destination, a restored world or New Game. Resume the old work. Compare with a clean flight to the winner. An abandoned attempt may not remove a newer owner's body or announce another arrival.
- Check `_ensureSectorMaterialized`, `_abandonSectorMaterialize` and deferred enter drains. Check ownership after each asynchronous boundary. Undo only the losing attempt's allocations. Verify one accepted arrival, one discovery, no old deferred job and intact prior completed sector on preparation failure.

### W5 — Restore order and duplicate carriers

- With `persistent-respawn-idempotent` and `save-projected-record-restore`, vary regenerated shell first, stored carrier first, duplicated row and missing optional legacy ID. Load the same envelope twice, save again and reload. Compare record bindings, ownership and the next actual destruction outcome.
- Preserve Muse's prior projected-record fixes. Inspect live index, stored pre-projection value and restored carrier together. Reject ambiguous duplicates by existing authority rules. Do not strip the live identity needed by kill handling or make a useful actor transient. Coordinate any serializer change with Claude.

## M. Mission state machines

### M1 — Accept stale offers safely

- Extend `infer-mission-offer-expiry`. Read an offer, advance one board epoch to exact expiry, replace the slot, try the old ID twice. Test a still-valid offer and a timeless authored control. Exercise the active cap with the existing disposition exception.
- Recheck the current offer, epoch, slots, cargo fit and collateral before mutating. Compare board, wallet, held goods, active IDs, acceptance events and RNG state on refusal. One accepted offer cannot be reissued in the same visit after a refresh.

### M2 — Expiry and completion meet on a boundary

- Use `w2b-mission-settle` and `mission-economy-state-machine-regressions`. Put two ordinary jobs at the same deadline, with one replacement due at full capacity. Advance just before, at, and past it. Repeat with a dock-frozen update and with an observer abandoning a sibling during settlement.
- Follow `_updateStep`, `_expireMission`, `_dropSettledRow` and `_removeActive`. Check status and ID again if an index shifted during emission. Honor existing event order, frozen modes and mutation-instead-of-failure rules. No lingering closed row, skipped neighbor or loss of the new replacement. Compare actual events and balances.

### M3 — Retire the right target

- In `sfq-b080-mission-record-retirement`, combine two jobs referencing one actor with an unrelated occupant of a recycled entity ID. Abandon A while the target is far, complete B after return. Compare with the opposite order and a case where the target genuinely fled.
- Start with `_adoptLiveMissionTargets`, `missionObjectiveOps._onEntityDestroyed` and the world anchor logic. Release the departing job's reference, preserve the other job and the ordinary life of a surviving civilian. Keep the 47-A spine protected from abandonment. Never infer a kill from an entity missing during eviction.

### M4 — Route ownership after a reset

- Use `mission-local-course-continue`, `mission-plotted-course-ownership` and `navigation-stale-route`. Let the pilot plot a route while mission A is tracked. Move the mission to another sector, fail A, reload with B selected and retry the old route command.
- Check actual guidance state, not rendered markers. Preserve a pilot-owned course. Clear only a departed mission's own destination. Resolve IDs and sector before coordinates in `_refreshTrackedMissionNav`, `_clearMissionNav` and `_missionWaypoint`. A stale local position cannot stand in for a different sector.

### M5 — Publication and reentrant observers

- Use `mission-updated-step-coalescing`. Send A, B, A updates in a single step, add a listener that publishes during flush, then repeat with an exception and a docked early return. A new step must not inherit pending messages. Check actual count, order and payload fields.
- Keep `mission:updated` coalescing scoped to the existing arm/flush window. Board messages and terminal facts stay immediate. A failing optional observer must not leave a paid contract active. Verify the next ordinary acceptance succeeds after the fault.

## T. Distant simulation and CPU work

### T1 — Cheap, deterministic time away

- In `world-persistence-foundation` compare `advanceWorldRecord` and `advanceWorldRecordInto` over 0, 1, 60 and 3,600 simulation seconds. For simple ballistic motion compare one interval against two adjacent intervals. Test a held itinerary, zero velocity, destroyed actor, backwards time and unresolved player combat.
- Use `src/world/worldCatchup.js`. Check the copy form leaves its input untouched and the in-place form matches it. Keep signed angle behavior from `world-catchup-bounded-angle`. No simulation loop per missed tick, invented offscreen victories or second clock.

### T2 — Promote a moving actor exactly once

- Extend `far-actors` or `far-shelf-promotion` around `insertFarActor`, `promoteFarActor` and `removeFarRecord`. Shelve a moving hauler, save, saturate the promotion budget, request twice, release one slot, retry. Repeat with a stale expected identity and the same numeric ID now used elsewhere.
- The original row and job remain recoverable on refusal. Transfer the body and job together. Consume the row only on successful admission. Check one movement catch-up and one position update at the same time after another request.

### T3 — Ownership of dormant jobs under pressure

- Use `pq-033-02-far-row-budget`, `morrow-far-custody` and `morrow-anonymous-far-migration`. Create a sequence longer than the real budget. Mix spent orphans, a returning mission worker, an authored site owner and a live assignment. Advance to either side of the grace deadline and restore from an older row.
- In `enforceFarRowBudget` separate durable ownership from stale leases. Check record count, lease count, claimant identity, no lost live job and no reacquisition from a dead reference. Verify sector removal clears just that sector's entries.

### T4 — Remove repeated scans on sparse frames

- Use `far-empty-quiet-latch` and `far-query-row-scan`. Measure candidate visits for an empty world, one relevant far actor and 1,000 unrelated actors over 60 fixed ticks. Add one candidate after a long quiet spell, move it across a cell boundary, remove it and reuse its numeric ID. Compare ordered results to a brute-force test oracle.
- Inspect `farActorCandidateCount`, `resetFarActorCandidates` and the current indexed lane. Prefer a state-local candidate list or existing revision stamp over a global quiet flag. Count scanned entries before and after. No fixed delay on waking up or dropping a candidate. Preserve tie order and cell tangencies.

### T5 — Scale return cost with relevant records

- Measure `recordsForSector` and its callers with 1, 8 and 32 sectors, holding the current sector fixed. Count keys examined, sorts, live-index builds and calls per transition. A record with current sector A and home sector B participates in either lookup, once when both match. Keep lexical order.
- First eliminate redundant reads within one immutable projection, or pass existing per-sector loads through a batch. If measuring a temporary grouping, invalidate on mutation and at a resumed yield. Do not persist a second source of membership. Keep a change only with fewer visits or allocations, identical actors and unchanged RNG. Compare `m2-world-records` and `world-residency`.

## P. Faction standing, law and witnesses

### P1 — Continue older factions without losing history

- Use `factions-continue-field-backfill` and `faction-ledgers-save-roundtrip`. Restore a prior faction row with absent daily fields alongside one with real zeroes and a negative rating. Run exactly one day boundary, serialize and reload again. Compare against a fresh normalized control.
- Prefer the existing `backfillFactionRecord` and `ensureFaction`. Defaults apply to missing fields. Preserve legitimate zero, treaties, losses and pending transitions. Do not invoke a fresh campaign initializer over loaded progress.

### P2 — Standing must belong to this campaign

- In `factions-restore-dedupe` alternate slots A → B → A, using the same numeric ID and different durable causes. Repeat one discovery twice, then a legitimately new one. Compare with each slot loaded alone. Exercise both successful and failed restoration.
- Separate per-session caches in `factions.deserialize` from persistent credited receipts. Reset only the outgoing caches at the correct restore boundary. Check the original earned change stays earned and the new one applies once. Keep L1's listener proof green.

### P3 — One incident belongs to the right front

- Use `faction-war-fronts` and `faction-kill-feeds-one-front`. Replay an existing adjudicated incident in a contested sector and a neighboring quiet sector. Duplicate the first event, then advance a day and revisit. Compare standing, local momentum and unrelated fronts.
- Follow the originating sector and recorded cause through the faction owner. A later player position cannot move an earlier incident. Test with existing receipts only. Leave combat production and Claude's light-row calculation untouched.

### P4 — Late law verdicts attach to the right act

- Pair `law-08-unwitnessed-footprint` and `law-kill-witness`. Feed observed, unobserved and lawful defensive cases. Reverse arrival order of act and verdict, save between them where supported, and repeat the same verdict. Add a distinct second victim with a reused runtime slot.
- Match the existing cause identity in `provenanceLedger.js` and `lawSecurity.js`. Keep an unwitnessed act distinct from a proven charge. Verify one charged incident, correct evidence class, no fabricated witness and no extra reputation or bounty on replay.

### P5 — Settlement and return to lawful status

- Trace one recorded obligation from the existing law and faction tests through `settleRestitutionStanding`, payment, repeat notification, reload and another obligation. Use `custody-settles-debt`, `law-security-return-clearance` and the existing faction tests. Count standing changes separately from the cash or debt release.
- Verify a closed cause cannot clear an unrelated live one. Keep safe return eligibility under its existing rules. Do not change policing balance, navigation geometry or global debt forgiveness.

## H. Ownership under interrupted missions

### H1 — A captain must remain the same person

- Use `captain-rescue-production-continue`, `captain-memory` and `captain-standing-offer-reconciliation`. Follow a known captain through pod, carrier, station return and a later offer. Swap carrier runtime IDs after re-entry. Compare one continuous route with a save at each transfer.
- Inspect `captainMemory.js`, passenger bindings and the pod's durable memory ID. Preserve one identity and employer. Replay an old boarding event after arrival. It cannot issue a second fee, invitation or standing award.

### H2 — A worker's workplace survives travel and loss

- Extend `rescued-worker-continue` and `rescued-worker-world-record`. Compare save while adrift, pending return, first hail, acknowledged return and later loss. A delayed return event after death cannot revive the worker. A pre-return save cannot fabricate an epoch-zero return.
- Follow the existing return schedule and tombstone. Keep exactly one workplace across repeated loads. Use an unrelated living worker as a control. Preserve original memory and distinguish a new body from a newly created person.

### H3 — A vessel changes hands without duplication

- In `black-flag-save-loop`, `black-flag-rendezvous-save` and `black-flag-missions` preserve the original vessel, cargo and ownership while switching pilot control. Exercise save before handoff, after receipt and after settlement. Repeat a stale handoff then settle a different vessel.
- Check `src/missions/blackFlagMissions.js`, the existing vessel registry and world custody transfer. One active title, one employer payment, no orphan job and no duplicate hull. Keep separate bodies when the contract actually requires two. No ship-control or rendering edits.

### H4 — One terminal heist fact

- Use `pq019-heist-arbiter` and `pq019c-heist-save-reload`. Feed loss, possession and abandonment in both orders, with an earlier causal tick and a same-tick tie. Compare the selected outcome with the authored arbiter precedence. Repeat the terminal receipt after reload.
- Keep `src/missions/heistArbiter.js` as sole decision maker. `abandonMission` supplies a candidate for a live heist. A prepared receiver or prepared terminal step has not yet paid. Assert one terminal result, no second transfer and no lock left on a released capsule.

### H5 — Failed tow, fallback mission and retry

- Use `gap-mission-fail-retry`, `mission-economy-state-machine-regressions` and `w2b-mission-settle`. Break the tow, wait just under and then through the authored 120 seconds. Compare recovery versus explicit abandonment and the max-active replacement case. Repeat after a sector return.
- The old ticket may be recoverable without being settled. Preserve a replacement in a vacated slot, release the old marker once and keep the chosen mission intact. Work on contract state and timestamps only.

## K. World memory and narrative consequences

### K1 — A fact remembered once

- Use `world-remembers-record` and `world-remembers-gossip`. Deliver the same explicit deed receipt twice around a save, then a genuinely distinct deed of the same kind. Compare player, foreign actor and unattended-pod controls. No deed should be minted on read.
- Keep `deedRecord.js` as writer. Prefer the existing receipt ID to time-window suppression. Verify displayed-data consumers can query in either order without changing the next simulation draw. No dialogue or visual edits.

### K2 — Archive limits without losing the latest meaning

- In `chronicler-fact-cap` and `chronicler-news-headline-save` cross the archive ceiling by one and a full batch. Save, restore and append. Check required retained facts, causal references, next ID and newest headline. Compare a below-limit archive byte-for-byte where deterministic.
- Inspect `src/chronicler/ledger.js` and `chronicler.js`. Compact related references together. Count retained rows and work per append. If repeatedly shifting or sorting large arrays dominates, maintain the existing ordering with one trim per batch. No larger cap or silent truncation of unresolved facts.

### K3 — Rumor evidence and discovery

- Use `frontier-rumor-corroboration` and the state assertions in `pq048-discovery-to-codex-return`. Compare one rumor replayed three times with three independent sources. Advance past expiry, reload and visit the actual destination. A purchased hint and a confirmed discovery are different facts.
- Inspect `src/data/frontierRumors.js` and the existing discovery owner. Deduplicate by the durable source and destination. Preserve legitimate different clues. Never edit chart presentation, prompts or navigation controls.

### K4 — Station contacts remember the right pilot

- Pair `station-contact-counters` and `batch3-rescue-continuity`. Save during pending aftermath news, claim a rescue and load an earlier independent slot. Compare stale or mismatched station IDs with genuine local news. Verify no news from B appears in A.
- Follow `stationContactLoadBoundary.js`, then `stationContacts.js`. Separate durable counters and acknowledged facts from temporary conversations. Keep a pending valid item through recovery, expire stale entries by simulation time and refuse a second claim.

### K5 — One regional clock across long absences

- Use `world-events-clock`, `world-events-runner` and `world-pressure-new-game-reset`. Check before, on and after a regional transition, a long absence, a load into the same interval and a new campaign with the same seed. Check each region's own opening exemptions and concurrency rules.
- Preserve the seeded schedule and one-time consequences separately. Do not replay every missed tick. Keep unresolved battles unresolved. A New Game must reset prior closures and transient latches. Compare the next scheduled event, not just the visible current one.

## D. Adversarial passes on the repaired systems

These are fresh attacks on integrated behavior. Give the adversary the contract and expected outcome before showing it the implementation. Reuse existing fixtures. A builder may repair code while a separate tester shrinks a counterexample. Keep only useful, fast regression cases.

### D1 — Interleaved campaign isolation

- Create two isolated states A and B with the same seed and overlapping numeric IDs but different cargo, active mission, reputation and rescued captain. Compare A alone with A → B → A on a reused host. Emit one stale notification from B after restoring A. Try a failed restore between the last two.
- Compare against independently captured A after the next step. Look first for module globals, retained callbacks, cached indexes, pending work and closures over the old state. Add the smallest failing test to `reinit-listener-drain` or `save-restore-atomicity`. Do not require simultaneous singleton games in production.

### D2 — Actor lifecycle permutation test

- Use `m2-world-records` and `far-actors`. Generate legal sequences of mark, shelve, revisit, transfer, unload, kill and Continue for two named actors. Start with seeds 47, 205, 4242 and 73311. Keep a tiny independent model with current owner, live/terminal and last accepted transfer. Compare after every action.
- Assert at most one live carrier per identity, no unsolicited owner change, no resurrection and no terminal payment twice. Print the seed and shortest failing prefix. Delete independent actions until the same invariant fails and commit the minimal case. No production feature flags or new runtime model.

### D3 — Observer fault injection

- In `w2b-mission-settle` and `batch3-rescue-continuity`, attach one test-only observer that throws, reenters, unsubscribes itself or retires a body. Run each variant separately and add a control with a normal unrelated observer. Follow the error semantics of the real event bus.
- Compare completed receipts, standing, wallet, passenger, entity indexes and the next successful action. Emit after commitment where retry is unsafe. Preserve explicitly vetoable preflight hooks. Check a refused action remains retryable. Never fix this by swallowing all errors.

### D4 — Save-boundary sweep

- Start in `rescued-worker-continue`, `first-trade-decant-custody` and `save-restore-atomicity`. Use each fixture only at stages it can actually reach.
- In the small mission and rescue fixtures place a save before accepting, after accepting, while in transit, at handover, after receipt and after cleanup. Use the public envelope for supported cuts, actual temporary disk once per high-risk boundary. A blocked save must leave the previous valid slot readable and byte-identical.
- Compare each resumed result with uninterrupted play and a second independent restore. Use explicit durable keys, counts, clock values, cargo, credits, reputation and IDs. Preserve meaningful missing versus null fields. For a difference, print first action, field, expected and actual. No blanket hash masking.

### D5 — Seeded journeys on GitHub

- Use `world-residency`, `pq-033-02-convoy-cap-job-release`, `sfq-b080-mission-record-retirement` and `tethys-finite-shipment`. Split by case if diagnosing a failure.
- Select four distinct cheap headless workloads using existing helpers. Include sparse sectors, full capacity, a mission with a shared actor and a save during interrupted work. On published code run the related groups in parallel through focused Actions. For a new reproducible defect vary one dimension, such as capacity, event order or save point. Avoid the same full suite four times.
- Each job must prove the intended stage occurred. Record zero-event runs as invalid. Repeat any surprising result against its nearest passing control. Promote small deterministic cases to existing tests. Use the measurement board only when its actual workload exercises the decision.

## J. Whole journeys and performance

### J1 — Pilot rescues someone who remembers

- Build on `captain-rescue-production-continue` or `rescued-worker-continue`. Meet → rescue → change sector → return → collect once → talk again. Compare uninterrupted, saved before boarding, saved during transit and saved after arrival. Include one delayed stale rescue notice.
- Check durable person, carrier and workplace, one acknowledged consequence and one reward. Then start a fresh same-seed campaign. The person may exist again but cannot remember a rescue in another save. Preserve authored per-campaign starting data.

### J2 — A contract across eviction and route changes

- Combine the smallest matching fixtures in `mission-local-course-continue`, `sfq-b080-mission-record-retirement` and `first-trade-decant-custody`. Take work, chart an independent course, leave the sector, force real record-only demotion, save, revisit and settle. In a second arm abandon before return. Preserve the unrelated course where intended.
- Require one job owner, correct actor retirement, one payment or legitimate penalty, unchanged sibling seals and identical final control over the ship. One real public save should cross the joined boundary. No giant fixture combining every system if two existing routes cover the same facts.

### J3 — Campaign length and retained work

- Repeat a quick shuttle in `world-residency` for 2, 8 and 32 returns with a fixed number of durable actors. Count live IDs, indexed rows, pending jobs, listener sets, temporary leases, event receipts and serialized bytes by section. Separate intended narrative memory and bounded warm-up from residues that grow every trip.
- Compare the last two equal windows. Follow any unexplained growth to one stale owner. Release its entry at the terminal transition. Verify a later valid visit still works. Maintain existing retention limits. No arbitrary deletion of old player history or forced new full-game soak.

### J4 — Quiet-state workload and wake-up

- Use `far-empty-quiet-latch`, `mission-updated-step-coalescing` and `encounter-save-loaded-replan`. Compare idle mission and distant-world work before and after the repairs. Insert new activity at tick 31, clear it at 45, restore at 59. Track candidate visits, message counts and real updates. Check an active timed job still expires and an owed encounter wakes on schedule.
- Remove redundant iteration or notification only with a measured cause. Check that dormant logic did not suppress authored time, contacts, discovery or incoming events. Verify same causal outcomes under three different step batch sizes for systems that promise them.

### J5 — Combined-build contract

- Shared smoke set on both inputs and the rehearsal: `reinit-listener-drain`, `factions-restore-dedupe`, `captain-rescue-production-continue`, `sfq-b080-mission-record-retirement`, `world-residency`. Include `node plans/first-hour/world-bindings.mjs` on the combined candidate containing these tools.
- Give the [current integrator](BLOOD_FOUNDATION.md#land-blood) actual commit IDs, affected shared paths, focused test commands and exact expected observations in `muse.md`. In particular check Blood's faction listener, ordinary Adventure standing, an earned rescue, active mission, sector return and legal Continue with a live raid. Claude owns the rehearsal until handoff, then Codex integrates. After adoption continue from local master. Reuse the combined checks on matching inputs.
- Verify which commits the tested snapshot contains. Separate a passing master check from combined proof. Classify changed failures by first differing event against each parent and fix every remaining in-scope regression. Supply a concise final result with tests, measured work removed, unverified joins and outstanding risks. No Blood adoption, direct pushes, baseline changes, Play or releases.
