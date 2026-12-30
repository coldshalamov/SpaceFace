// Bumped whenever the save schema changes; migrations key off this (see src/save/migrations.js).
// v3: offscreen sector-simulation engine adds data.sectorSim (ADR-0002 / V2 §33).
// v4: SG-02 dynamic authority persists yaw-rate and rapier-dynamic backend selection.
// v5: SG-03 semantic combat state persists actions, combatants, and active attachments.
// v6: player-authored navigation intent persists route/waypoint/autoTravel across Continue.
// v7: BP-01.1 loss-ledger provenance persists across Continue.
// v8: BP-01/C11 battle-aftermath wreck markers persist across Continue.
// v9: all persisted spatial positions use galactic-global XZ (`global_v1`).
// v10: first-dock Hauler/Hunter/Prospector origin progress persists under data.careerOrigins.
// v11: durable world-entity records (convoys/NPCs/mission targets/wrecks) under world.records.
// v12: PQ-014/SF-15/W06 live NPC job runtime persists under data.npcJobs (miner/hauler/patrol jobs).
// v13: J4 screen state memory — per-screen UI bags (tab/filter/layer/zoom/selection/scroll) under
//      data.uiScreenMemory, so the map, ship and station open where the player left them.
// v14: append-only crime/standing provenance chains persist under data.provenance (Footprint).
// v15: pending material fractures/blasts and partial environmental heat survive Continue.
// v16: exact compact native attestation tables; legacy schema3 remains accepted.
// v17: permanent per-hull loss identities under world.records.hullLosses.
// v18: imported cross-run dead hulls persist under player.uniqueWrecks.
// v19: §34 world-pressure bag persists under data.worldPressure (Bloom tide,
//      Gate Audit records, Slow Gray index, colossus remains — bounded receipts).
// v20: GOLD-CREW/GOLD-LONG-BERTH — crew roster (data.crew) and the Long Berth yard
//      (data.longBerth) persist across Continue.
// v21: physical industry experiences retain original bodies, progress and settlement receipts.
// v22: loss-owned survey custody and scanner-sidecar recognition survive Continue.
// v23: Lantern Ward finite work/custody and once-only service settlement.
// v24: CARGO-BUILD-1 — the hold is a slot bag: cargo.slots/slotCount and salvageBay slots
//      persist; legacy items maps pack greedily into stacks (over-cap stays aboard).
// v25: PORT-PRO-FIVE — physical expeditions, the Towjaw encounter and fitted kinetic
//      catalyst state (towjaw/derelictExpedition/convoyRaid/stormChase/kineticCatalysts).
// v26: the Adventure Pilot Tree — player.pilot { schema, xp, level, points, nodes, banked, respecs }
//      (absent before v26; the migration normalizes any stray record and leaves it absent otherwise).
// v27: weapon levels are gone from Swarm — a legacy run blob drops its swarm_weapon_level
//      receipts and resumes at stock gun rates (fh2-feel-swarm-curve-09).
// v28: Triad Mount is retired — a saved Adventure fitting or spare swaps to the Twin Mount
//      rig, whose attackTraitRank: 2 carries the same two extra bolts (fh2-feel-swarm-curve-09b).
// v29: the Pilot Tree rebuilds against the live node table — a saved node id that no longer
//      exists is removed and its paid point is refunded (banked rises), never lost
//      (fh2-engine-boot-save-input-38).
// v30: Adventure ship fittings hold primitive ranks — player.pilot gains `fitted`
//      ({primitiveId: rank}); the four single-use duplicate Pilot Tree nodes (Ricochet,
//      Heavy Slugs, Long Reel, Wide Mind) convert onto fitted ranks at the power they
//      already carried, while the active ship's trait rigs stay hull fittings
//      (fh2-feel-swarm-curve-27, corrected by CX-fh2-fix-v29-rig-migration).
// v31: practice yard records live in player.practiceYard.
// v32: the Rope only lets go (owner ruling 2026-12-13) — the cut Line nodes Sweet Spot, Whip
//      Snap and Hurricane and the Slingshot evolution leave player.pilot and their points come
//      back to the bank (fix:rope-ruling).
// v33: next claim, attack, module and field lives plus scheduled radio continuation.
// v34: pirate outcomes persist — toll parley records/crew memory (data.pirateParley),
//      disengage/yield records and wing baselines (data.pirateDisengage), and the
//      rumour bag with counter-intel receipts (data.pirateRumor) survive Continue
//      without replaying payment or intel (FND-LIFE-64).
// v35: authored derelict-field salvage keeps its remainder — the salvage section
//      gains `points`, the campaign ledger of changed quantities and settled/lost
//      sort-core claims per authored point, so a partial pickup, a full drain, a
//      lost core and a partial delivery all survive field unload and Continue
//      without refilling to the authored roll (FND-LIFE-65).
// v36: bodies in depth boxes keep height and vertical speed across Continue.
// v37: the retired pursuit-slot assist setting leaves the save shape — a v36 save's
// settings.gameplay.pursuitSlotAssist is dropped by the migration (STRUCT-SAVE-SHAPE-MIGRATION).
// v38: player.pointerBond says whether the pilot has the living pointer yet. A pilot from before it
//      existed already has it; only a New Game goes and finds it.
// v39: player.strange says where the pilot has left each piece of strange cargo. An older save has
//      touched none of it.
// v40: player.shopGoal pins a Shipworks or Rig purchase target ({ kind, id } | null). Older saves
//      have no pinned target yet and migrate to null.
// v41: station purchases are permanent across refits and hull changes. Existing
//      fitted and stowed catalog gear is added to the pilot's collection.
// v42: cleared-episode receipts are final on both stamps — a pre-v42 clear without
//      purseClaimed/rankRewarded migrates to both claimed (one payment only: no late
//      rank grant and no second purse after Continue; fh2-inherit-cash).
// v43: how worked a belt is lives in fieldDepletion.fields alone. world.discovery[*].fieldsDepleted
//      goes; a belt only that copy knew about moves over.
export const CURRENT_VERSION = 43;
