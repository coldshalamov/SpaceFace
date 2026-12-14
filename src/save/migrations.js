// Ordered save-schema migrations (ARCHITECTURE §4.5). Each entry: { from, to, fn(data) } where
// fn mutates the `data` envelope payload in place to move it one version forward. loadEnvelope
// runs the matching chain from the save's version up to CURRENT_VERSION. Migrations must be pure
// and re-runnable; a throw aborts the load (no partial mutation of live state — we migrate a
// candidate copy first).
//
// The chain must be contiguous: exactly one step from every version in
// [OLDEST_SUPPORTED_SAVE_VERSION, CURRENT_VERSION) to the next. assertMigrationChainContiguous
// runs at module load so a gap fails loudly in tests/dev instead of silently loading unmigrated
// data; runMigrations also refuses (returns false) if a step is ever missing at load time.
//
// CURRENT_VERSION lives in src/data/saveVersion.js (the single source of truth) and is re-exported
// here for convenience.
// When the schema changes: bump CURRENT_VERSION in saveVersion.js and append { from:N-1, to:N, fn }.
import { migrateSurveyCustody } from '../data/surveyCartography.js';
import { sectorGlobalOrigin } from '../data/sectorCoordinates.js';
import { UNIQUE_WRECK_STATE_SCHEMA_VERSION } from '../data/uniqueWrecks.js';
import { COORDINATE_SCHEMA } from '../core/coordinates.js';
import { CARGO_SLOTS, packItemsIntoSlots, slotCountForCargoCap } from '../data/cargoSlots.js';
import { COMMODITY_STACK_BY_ID } from '../data/commodities.js';
import { PERSISTENT_CARGO } from '../data/narrative.js';
import {
  createEmptyRecordsBag,
  normalizeRecordsBag,
} from '../world/worldRecords.js';
import {
  createEmptyResourceBodyBag,
  normalizeResourceBodyBag,
} from '../world/resourceBodyRecords.js';

import {
  normalizeAdventurePilot, fittedFromLegacyAdventure, ADVENTURE_FITTED_LEGACY_NODES,
} from '../data/pilotAdventure.js';
import { builderSkillsCovering } from '../data/pilotWork.js';
import { PILOT_NODES, PILOT_EVOLUTIONS, PILOT_BRANCHES } from '../data/pilotTree.js';
import { validateCinderglassJob } from '../features/cinderglassJob/persistence.js';
import { CURRENT_VERSION } from '../data/saveVersion.js';
export { CURRENT_VERSION };

function finiteXZ(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Number.isFinite(value.x) && Number.isFinite(value.z);
}

function offsetPos(value, sectorId) {
  if (!finiteXZ(value)) return;
  const origin = sectorGlobalOrigin(sectorId);
  value.x += origin.x;
  value.z += origin.z;
}

function offsetFields(value, sectorId) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || !Number.isFinite(value.x) || !Number.isFinite(value.z)) return;
  const origin = sectorGlobalOrigin(sectorId);
  value.x += origin.x;
  value.z += origin.z;
}

function migrateV8ToV9(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  if (!data.world || typeof data.world !== 'object' || Array.isArray(data.world)) data.world = {};
  // Migrations are normally version-gated, but keep this step safe to re-run in isolation too.
  if (data.world.coordinateSchema === COORDINATE_SCHEMA) {
    data.world.frameOrigin = { x: 0, z: 0 };
    data.world.frameOriginSeq = 0;
    return;
  }
  const currentSectorId = data.world.currentSectorId || 'sector_helios_prime';
  data.world.coordinateSchema = COORDINATE_SCHEMA;
  data.world.frameOrigin = { x: 0, z: 0 };
  data.world.frameOriginSeq = 0;

  if (data.entities && typeof data.entities === 'object') {
    offsetPos(data.entities.player && data.entities.player.pos, currentSectorId);
    if (Array.isArray(data.entities.persistent)) {
      for (const entity of data.entities.persistent) offsetPos(entity && entity.pos, currentSectorId);
    }
  }
  offsetPos(data.world.entryPoint, currentSectorId);

  for (const [sectorId, pings] of Object.entries(data.world.scanPings || {})) {
    if (Array.isArray(pings)) for (const ping of pings) offsetPos(ping && ping.pos, sectorId);
  }
  for (const [sectorId, pending] of Object.entries(data.world.pendingSpawns || {})) {
    if (Array.isArray(pending)) {
      for (const request of pending) offsetPos(request && request.position, request && request.sectorId || sectorId);
    }
  }

  if (data.nav && typeof data.nav === 'object') {
    const waypoint = data.nav.waypoint;
    offsetPos(waypoint && waypoint.pos, waypoint && waypoint.sectorId || currentSectorId);
    offsetPos(data.nav.autopilot && data.nav.autopilot.target, currentSectorId);
  }
  for (const [sectorId, markers] of Object.entries(data.aftermathWrecks && data.aftermathWrecks.bySector || {})) {
    if (Array.isArray(markers)) for (const marker of markers) offsetPos(marker && marker.pos, marker && marker.sectorId || sectorId);
  }
  if (Array.isArray(data.claims && data.claims.bodies)) {
    for (const body of data.claims.bodies) offsetFields(body, body && body.sectorId || currentSectorId);
  }
  if (data.automation && typeof data.automation === 'object') {
    if (Array.isArray(data.automation.drones)) {
      for (const drone of data.automation.drones) offsetPos(drone && drone.originPos, drone && drone.sectorId || currentSectorId);
    }
    if (Array.isArray(data.automation.outposts)) {
      for (const outpost of data.automation.outposts) offsetPos(outpost && outpost.pos, outpost && outpost.sectorId || currentSectorId);
    }
  }
  if (Array.isArray(data.missions && data.missions.active)) {
    for (const mission of data.missions.active) {
      if (!mission || typeof mission !== 'object') continue;
      const sectorId = mission.sectorId || mission.destSectorId || currentSectorId;
      offsetPos(mission.pos, sectorId);
      offsetPos(mission.targetPos, sectorId);
      offsetPos(mission.waypoint && mission.waypoint.pos, mission.waypoint && mission.waypoint.sectorId || sectorId);
    }
  }
}

export const MIGRATIONS = [
  {
    from: 1,
    to: 2,
    fn(data) {
      if (!data.crafting || typeof data.crafting !== 'object') {
        data.crafting = { queues: {} };
        return;
      }
      if (!data.crafting.queues || typeof data.crafting.queues !== 'object') {
        data.crafting.queues = {};
      }
    },
  },
  // v3: offscreen sector-simulation engine (ADR-0002 / V2 §33). Old saves have no data.sectorSim;
  // seed an empty subtree so sectorSim.deserialize can overlay defaults cleanly. Pure + idempotent.
  {
    from: 2,
    to: 3,
    fn(data) {
      if (!data.sectorSim || typeof data.sectorSim !== 'object') {
        data.sectorSim = { sectors: {}, meta: {} };
        return;
      }
      if (!data.sectorSim.sectors || typeof data.sectorSim.sectors !== 'object') data.sectorSim.sectors = {};
      if (!data.sectorSim.meta || typeof data.sectorSim.meta !== 'object') data.sectorSim.meta = {};
    },
  },
  // v4: SG-02 dynamic authority makes entity angVel and `rapier-dynamic` gameplay settings
  // authoritative save fields. Existing v3 saves may omit them; omission remains a valid zero/default.
  {
    from: 3,
    to: 4,
    fn(data) {
      if (data && data.entities && data.entities.player && typeof data.entities.player === 'object') {
        if (data.entities.player.angVel != null && typeof data.entities.player.angVel !== 'number') {
          data.entities.player.angVel = 0;
        }
      }
      if (data && data.entities && Array.isArray(data.entities.persistent)) {
        for (const entity of data.entities.persistent) {
          if (entity && typeof entity === 'object' && entity.angVel != null && typeof entity.angVel !== 'number') {
            entity.angVel = 0;
          }
        }
      }
    },
  },
  // v5: SG-03 semantic combat state. Old saves intentionally begin with no queued/active action
  // state or Massline attachments; the runtime rebuilds fresh combat services on load.
  {
    from: 4,
    to: 5,
    fn(data) {
      if (!data.combat || typeof data.combat !== 'object') {
        data.combat = {
          schemaVersion: 1,
          combatSchemaVersion: 1,
          statusNextPendingSeq: 1,
          entities: [],
          actions: {
            nextRequestSeq: 1,
            nextInstanceSeq: 1,
            requests: [],
            active: [],
            cooldowns: [],
          },
          attachments: { nextId: 1, byId: {} },
        };
      }
    },
  },
  // v6: player-authored navigation intent. Old saves begin with no active route/waypoint, while
  // current saves can resume a trade route or plotted course after Continue.
  {
    from: 5,
    to: 6,
    fn(data) {
      if (!data.nav || typeof data.nav !== 'object' || Array.isArray(data.nav)) {
        data.nav = { route: null, autoTravel: false, waypoint: null };
        return;
      }
      if (!('route' in data.nav)) data.nav.route = null;
      if (data.nav.autoTravel !== true) data.nav.autoTravel = false;
      if (!('waypoint' in data.nav)) data.nav.waypoint = null;
    },
  },
  // v7: BP-01.1 loss-ledger provenance. Old saves start with no recorded losses, while current
  // saves preserve the event-sourced "who died here" records across Continue.
  {
    from: 6,
    to: 7,
    fn(data) {
      if (!data.lossLedger || typeof data.lossLedger !== 'object' || Array.isArray(data.lossLedger)) {
        data.lossLedger = { entries: [], seed: 0, ghostConvoy: { fired: {} } };
        return;
      }
      if (!Array.isArray(data.lossLedger.entries)) data.lossLedger.entries = [];
      if (typeof data.lossLedger.seed !== 'number') data.lossLedger.seed = 0;
      if (!data.lossLedger.ghostConvoy || typeof data.lossLedger.ghostConvoy !== 'object') {
        data.lossLedger.ghostConvoy = { fired: {} };
      }
      if (!data.lossLedger.ghostConvoy.fired || typeof data.lossLedger.ghostConvoy.fired !== 'object') {
        data.lossLedger.ghostConvoy.fired = {};
      }
    },
  },
  // v8: BP-01/C11 battle-aftermath wreck markers. Old saves begin with no recorded live battle
  // residue; current saves preserve named-zone wreck markers across Continue.
  {
    from: 7,
    to: 8,
    fn(data) {
      if (!data.aftermathWrecks || typeof data.aftermathWrecks !== 'object' || Array.isArray(data.aftermathWrecks)) {
        data.aftermathWrecks = { schemaVersion: 1, bySector: {}, seed: 0 };
        return;
      }
      data.aftermathWrecks.schemaVersion = 1;
      if (!data.aftermathWrecks.bySector || typeof data.aftermathWrecks.bySector !== 'object' || Array.isArray(data.aftermathWrecks.bySector)) {
        data.aftermathWrecks.bySector = {};
      }
      if (typeof data.aftermathWrecks.seed !== 'number') data.aftermathWrecks.seed = 0;
    },
  },
  {
    from: 8,
    to: 9,
    fn: migrateV8ToV9,
  },
  // v10: optional, non-binding first-dock career origins. Old saves start with a clean origin
  // container; each origin system overlays its own versioned defaults during deserialize.
  // CL-00 careerLadders intentionally NOT seeded here: CURRENT_VERSION is already 11 (M2-C2
  // owns live v11). Piggybacking ladders onto historical v9→v10 is not a live migration claim.
  // Continue for missing data.careerLadders defaults via save deserialize →
  // careerLadders.deserialize(null|undefined) → migrateCareerLaddersBlob empty container.
  // This packet does NOT bump saveVersion to v12 (saveVersion.js out of allowlist; M2 C2 owns v11).
  {
    from: 9,
    to: 10,
    fn(data) {
      if (!data.careerOrigins || typeof data.careerOrigins !== 'object' || Array.isArray(data.careerOrigins)) {
        data.careerOrigins = {
          schemaId: 'spaceface.careerOrigins.v1',
          schemaVersion: 1,
          origins: {},
        };
      }
      // Do not seed careerLadders on this historical step (see comment above).
    },
  },
  // v11: durable world-entity records (M2-C2). Absent/old → empty bag (fail closed).
  // Never re-adds sector origins to global_v1 poses. Strips smuggled runtime residency bags.
  // Idempotent: re-running on an already-normalized bag is a no-op for spatial fields.
  // CL-00: still no careerLadders seed and no v12 bump in this packet.
  {
    from: 10,
    to: 11,
    fn: migrateV10ToV11,
  },
  // v12: PQ-014/SF-15/W06 live NPC job runtime. Old saves have no data.npcJobs; seed an empty bag so
  // npcJobsRuntime.deserialize overlays cleanly and Continue starts with zero jobs (fail closed).
  // Pure + idempotent: re-running on an already-shaped bag preserves byId.
  {
    from: 11,
    to: 12,
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      if (!data.npcJobs || typeof data.npcJobs !== 'object' || Array.isArray(data.npcJobs)) {
        data.npcJobs = { byId: {} };
        return;
      }
      if (!data.npcJobs.byId || typeof data.npcJobs.byId !== 'object' || Array.isArray(data.npcJobs.byId)) {
        data.npcJobs.byId = {};
      }
    },
  },
  // v13: J4 screen state memory (build map §11.12) persists per-screen UI bags under
  // data.uiScreenMemory. An old save simply has none — every screen opens at its default, which is
  // exactly today's behaviour, so this seeds an empty bag rather than inventing preferences.
  // Idempotent and pure; a malformed subtree is replaced rather than repaired, since a UI
  // preference is not worth defending and screenMemory re-screens everything on deserialize anyway.
  {
    from: 12,
    to: 13,
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const m = data.uiScreenMemory;
      if (!m || typeof m !== 'object' || Array.isArray(m) || !m.bags || typeof m.bags !== 'object' || Array.isArray(m.bags)) {
        data.uiScreenMemory = { v: 1, bags: {} };
      }
    },
  },
  // v14: J10 Footprint provenance ledger persists append-only causal chains under data.provenance.
  // Older saves have no rap-sheet history; seed an empty, normalized ledger shape.
  {
    from: 13,
    to: 14,
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const p = data.provenance;
      const valid = p && typeof p === 'object' && !Array.isArray(p)
        && Array.isArray(p.chains)
        && p.openIncidents && typeof p.openIncidents === 'object' && !Array.isArray(p.openIncidents)
        && Number.isFinite(Number(p.nextSeq));
      if (!valid) data.provenance = { v: 1, chains: [], openIncidents: {}, nextSeq: 0 };
    },
  },
  {
    from: 14,
    to: 15,
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const material = data.environmentMaterials;
      if (!material || typeof material !== 'object' || Array.isArray(material)) {
        data.environmentMaterials = { reactions: [], blasts: [] };
      } else {
        if (!Array.isArray(material.reactions)) material.reactions = [];
        if (!Array.isArray(material.blasts)) material.blasts = [];
      }
    },
  },
  {
    from: 15,
    to: 16,
    fn(data) {
      // Native schema3 remains accepted verbatim; new writers emit exact schema4 tables.
      // No saved geometry or dynamic state is rewritten during migration.
    },
  },
  {
    from: 16,
    to: 17,
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      if (!data.world || typeof data.world !== 'object' || Array.isArray(data.world)) data.world = {};
      if (!data.world.records || typeof data.world.records !== 'object' || Array.isArray(data.world.records)) {
        data.world.records = createEmptyRecordsBag();
      } else if (!Array.isArray(data.world.records.hullLosses)) {
        data.world.records.hullLosses = [];
      }
    },
  },
  {
    from: 17,
    to: 18,
    fn(data) {
      if (data?.player?.uniqueWrecks) {
        data.player.uniqueWrecks.schemaVersion = UNIQUE_WRECK_STATE_SCHEMA_VERSION;
      }
    },
  },
  {
    from: 18,
    to: 19,
    // §34 rows 520–523/549: seed the world-pressure bag for pre-v19 saves. The
    // system's deserialize() normalizes shape/caps on adopt; the migration only
    // guarantees the key exists so restore never depends on an absent-owner
    // default path. Tide starts flat (no legacy facts to convert), no audits are
    // filed retroactively, and the Slow Gray index starts at its authored value —
    // a mid-run save resumes the clock from its own simTime, never re-falls.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      // Resume the Book clock at the save's own simTime: a mid-run pilot's air
      // index has already fallen the Books that elapsed, and any audit whose Book
      // has already arrived announces on the next day step — never pre-closed.
      const simTime = Number(data.entities && data.entities.simTime) || 0;
      const book = Math.max(0, Math.min(7, Math.floor(simTime / 3000))); // 5×600 s days per Book
      const grayIndex = Math.max(9.0, 64.0 - 3.0 * book);
      if (!data.worldPressure || typeof data.worldPressure !== 'object' || Array.isArray(data.worldPressure)) {
        data.worldPressure = {
          schemaVersion: 1,
          lastDay: -1,
          lastBook: book,
          tide: {},
          clearBuffer: {},
          gates: {},
          gateEvents: [],
          tideNotices: [],
          slowGray: { index: grayIndex, lastBookIndex: book },
          colossusRemains: [],
        };
      }
    },
  },
  {
    from: 19,
    to: 20,
    // GOLD-CREW/GOLD-LONG-BERTH: the crew roster and the Long Berth yard join the
    // envelope. Pre-v20 saves simply never had either — seed fresh bags so restore
    // never leans on an absent-owner default, matching the worldPressure pattern.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      if (!data.crew || typeof data.crew !== 'object' || Array.isArray(data.crew)) {
        data.crew = { version: 1, members: [], declinedIds: [], lostIds: [], banterAt: 0, banterPick: 0 };
      }
      if (!data.longBerth || typeof data.longBerth !== 'object' || Array.isArray(data.longBerth)) {
        data.longBerth = { version: 1, claimed: false, stage: 0, trophies: [], crew: [], towedIds: [], tugWorldRecordId: null };
      }
    },
  },
  {
    from: 20,
    to: 21,
    // Missing sections are intentionally fresh, rather than inheriting the outgoing run.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      for (const key of ['shipbreakingYard', 'rigWorkshop', 'salvageTender', 'salvageOutfits', 'industrialDisasters']) {
        if (!Object.hasOwn(data, key)) data[key] = null;
      }
    },
  },
  {
    from: 21,
    to: 22,
    fn: migrateSurveyCustody,
  },
  {
    from: 22,
    to: 23,
    // The ward has no pre-v23 history. Existing finite records are never replaced
    // here; the work owner normalizes any supplied current-version state.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      if (!data.npcJobs || typeof data.npcJobs !== 'object' || Array.isArray(data.npcJobs)) {
        data.npcJobs = { byId: {}, lanternWard: null };
      } else if (!Object.hasOwn(data.npcJobs, 'lanternWard')) {
        data.npcJobs.lanternWard = null;
      }
      if (data.missions && typeof data.missions === 'object' && !Array.isArray(data.missions)
          && !Object.hasOwn(data.missions, 'lanternWardReward')) {
        data.missions.lanternWardReward = null;
      }
    },
  },
  {
    from: 23,
    to: 24,
    // CARGO-BUILD-1 (R22, 06 §5.5): the hold becomes a slot bag. Every flat {items} map packs
    // greedily into stacks, commodity by commodity in sorted-id order — ordinary 20/slot,
    // bulky (volPerU > 1.2) 10/slot, never-stack goods one slot each. Whatever does not fit the
    // derived slot count stays aboard as the over-cap tail (nothing is created or lost; new
    // adds refuse until it drains). Re-runnable: a record already carrying slots is untouched.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const upsFor = (id) => {
        if (PERSISTENT_STACK_IDS.has(id)) return 1;
        const stack = COMMODITY_STACK_BY_ID.get(id);
        return stack === 1 || stack === CARGO_SLOTS.stackBulky || stack === CARGO_SLOTS.stackOrdinary
          ? stack
          : CARGO_SLOTS.stackOrdinary;
      };
      const packHold = (hold, capVolume) => {
        if (!hold || typeof hold !== 'object' || Array.isArray(hold)) return;
        if (!Array.isArray(hold.slots)) {
          hold.slots = packItemsIntoSlots(hold.items || {}, upsFor);
        }
        if (!Number.isFinite(hold.slotCount) || hold.slotCount <= 0) {
          hold.slotCount = slotCountForCargoCap(capVolume);
        }
      };
      packHold(data.cargo, data.cargo && data.cargo.capVolume);
      const bay = data.cargo && data.cargo.salvageBay;
      if (bay && typeof bay === 'object' && !Array.isArray(bay)) {
        if (!Array.isArray(bay.slots)) bay.slots = packItemsIntoSlots(bay.items || {}, upsFor);
        // The bay bound derives from its volume cap through the same slot law
        // (5× the hold's capacity, floored — see SALVAGE_BAY in systems/cargo.js).
        bay.slotCount = slotCountForCargoCap(Math.max(600, (Number(data.cargo && data.cargo.capVolume) || 0) * 5));
      }
      // Holds parked aboard the pilot's other hulls pack the same way; they are uncapped
      // stores, so every unit stays aboard exactly where it was.
      const ownedShips = data.player && Array.isArray(data.player.ownedShips) ? data.player.ownedShips : [];
      for (const owned of ownedShips) {
        const hold = owned && owned.cargo;
        if (hold && typeof hold === 'object' && !Array.isArray(hold) && !Array.isArray(hold.slots)) {
          hold.slots = packItemsIntoSlots(hold.items || {}, upsFor);
        }
      }
    },
  },
  {
    from: 24,
    to: 25,
    // PORT-PRO-FIVE: five physical expeditions (TOWJAW, SWITCHBACK, BLACKBOX RUNS,
    // GLASSWAKE, Kinetic Catalysts) join the envelope. Pre-v25 saves never had them —
    // seed absent keys the way the pro-experience owners landed at v21.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      for (const key of ['towjaw', 'derelictExpedition', 'convoyRaid', 'stormChase', 'kineticCatalysts']) {
        if (!Object.hasOwn(data, key)) data[key] = null;
      }
    },
  },
  {
    from: 25,
    to: 26,
    // The Adventure Pilot Tree (progression lead 2026-11-20): XP, level, points and skills ride
    // player.pilot. Saves before v26 never earned any, so the key stays absent (the owner creates it
    // on the first XP); a record that is present is normalized to the v26 shape.
    // Building gates the advanced claim machines from v26: every Building skill covering a machine
    // kind the save has already built is granted free, so nobody's board shrinks on load.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const player = data.player;
      if (!player || typeof player !== 'object') return;
      if (Object.hasOwn(player, 'pilot') && player.pilot == null) delete player.pilot;
      const built = [];
      const byId = data.sites && data.sites.byId;
      if (byId && typeof byId === 'object') {
        for (const site of Object.values(byId)) {
          for (const m of (site && Array.isArray(site.machines) ? site.machines : [])) if (m && typeof m.defId === 'string') built.push(m.defId);
        }
      }
      const grant = builderSkillsCovering(built);
      if (!grant.length && !Object.hasOwn(player, 'pilot')) return;
      const pilot = normalizeAdventurePilot(player.pilot);
      for (const id of grant) {
        if (pilot.nodes.includes(id)) continue;
        pilot.nodes.push(id);
        pilot.granted.push(id);
        pilot.points.builder = (pilot.points.builder || 0) + 1;
      }
      player.pilot = normalizeAdventurePilot(pilot);
    },
  },
  {
    from: 27,
    to: 28,
    // Triad Mount is gone (fh2-feel-swarm-curve-09b): the trait rigs are Adventure-only station
    // stock now and the M triad row was deleted — Twin Mount rank 2 is the same two extra bolts,
    // so a saved Adventure fitting of the triad swaps to the twin rig (whose attackTraitRank: 2
    // carries the power), fitted or held as a spare. Current saves can no longer hold the triad
    // at all; this only guards envelopes written before the swap. Pure + idempotent.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const swapFittings = (list) => {
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i++) {
          if (list[i] === 'mod_triad_mount') list[i] = 'mod_twin_mount';
        }
      };
      const player = data.player;
      if (player && typeof player === 'object' && Array.isArray(player.ownedShips)) {
        for (const ship of player.ownedShips) {
          if (ship && typeof ship === 'object') swapFittings(ship.fittings);
        }
        if (Array.isArray(player.moduleInventory)) {
          for (const item of player.moduleInventory) {
            if (item && typeof item === 'object' && item.defId === 'mod_triad_mount') {
              item.defId = 'mod_twin_mount';
            }
          }
        }
      }
      const entity = data.entities && data.entities.player;
      if (entity && typeof entity === 'object' && entity.data && typeof entity.data === 'object') {
        swapFittings(entity.data.fittings);
      }
    },
  },
  {
    from: 26,
    to: 27,
    // Weapon levels are gone from Swarm (fh2-feel-swarm-curve-09): the Bench stopped selling
    // them and the read-back that re-applied them was deleted. A legacy envelope that still
    // carries the old serialized run drops every `swarm_weapon_level` receipt, so a resumed
    // run loads at stock gun rates. Current saves never serialize the run at all; this only
    // guards historical captures. Pure + idempotent.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const run = data.run;
      if (!run || typeof run !== 'object' || Array.isArray(run)) return;
      const strip = (list) => {
        if (!Array.isArray(list)) return false;
        const kept = list.filter((row) => !(row && typeof row === 'object' && row.kind === 'swarm_weapon_level'));
        if (kept.length === list.length) return false;
        list.length = 0;
        list.push(...kept);
        return true;
      };
      strip(run.modifiers);
      if (run.modifiers && typeof run.modifiers === 'object' && !Array.isArray(run.modifiers)) {
        strip(run.modifiers.modifiers);
      }
    },
  },
  {
    from: 28,
    to: 29,
    // The Pilot Tree refund (fh2-engine-boot-save-input-38): player.pilot.nodes is rebuilt
    // against the live node table. Diffing the table at v26 (when the record first persisted)
    // against today's shows no node id removed or renamed — the Swarm rebuild only added
    // nodes, and card renames pin their id in the table, so no literal removed/rename table
    // exists to freeze. What this step guarantees on the landed shape instead: any saved node
    // id outside the table (stray, corrupt, or removed by a later edit) leaves the record and
    // its paid point comes back.
    //
    // Landed refund arithmetic (pilotAdventure): points[branch] is points SPENT in the branch
    // and banked is derived (level-1 minus spent), so a refund DECREMENTS the branch spend;
    // normalizeAdventurePilot then recomputes banked. A paid removed node refunds one point.
    // A granted (free) removed node is neutral: the v26 grant incremented the branch spend and
    // normalize subtracts the granted count, so dropping both the node and its spend restores
    // exactly the pre-grant ledger. An unknown evolution holds no branch spend; normalize
    // counts evolution nodes in spent, so dropping it refunds its point there.
    // Only spend in excess of the surviving known nodes in a branch can be refunded — a stray
    // id the ledger never paid for refunds nothing and gains no free point.
    // Duplicated ids cap at one (Adventure takes each card once; normalize de-duplicates).
    // Pure + idempotent: re-running on the rebuilt record changes nothing.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const player = data.player;
      if (!player || typeof player !== 'object' || Array.isArray(player)) return;
      if (!Object.hasOwn(player, 'pilot') || player.pilot == null) return;
      const pilot = normalizeAdventurePilot(player.pilot);
      const branchById = new Map(PILOT_NODES.map((node) => [node.id, node.branch]));
      const known = new Set([...branchById.keys(), ...PILOT_EVOLUTIONS.map((e) => e.id)]);
      const branchIds = new Set(PILOT_BRANCHES.map((b) => b.id));
      const kept = [];
      const keptInBranch = {};
      const unknownInBranch = {};
      for (const id of pilot.nodes) {
        if (known.has(id)) {
          kept.push(id);
          const branch = branchById.get(id);
          if (branch) keptInBranch[branch] = (keptInBranch[branch] || 0) + 1;
          continue;
        }
        if (id.startsWith('evolution_')) continue; // spent drops via normalize, below
        const cut = id.indexOf('_');
        const branch = cut > 0 ? id.slice(0, cut) : '';
        if (branchIds.has(branch)) unknownInBranch[branch] = (unknownInBranch[branch] || 0) + 1;
      }
      for (const [branch, unknowns] of Object.entries(unknownInBranch)) {
        const excess = Math.max(0, (pilot.points[branch] || 0) - (keptInBranch[branch] || 0));
        const refund = Math.min(unknowns, excess);
        if (refund <= 0) continue;
        pilot.points[branch] -= refund;
        if (!pilot.points[branch]) delete pilot.points[branch];
      }
      pilot.nodes = kept;
      pilot.granted = pilot.granted.filter((id) => kept.includes(id));
      player.pilot = normalizeAdventurePilot(pilot);
    },
  },
  {
    from: 29,
    to: 30,
    // Adventure ship fittings hold primitive ranks (fh2-feel-swarm-curve-27): the pilot record
    // gains `fitted` ({primitiveId: rank} — the same ranked primitives Swarm drafts per run,
    // bought and fitted persistently). Only the four Adventure single-use Pilot Tree nodes that
    // duplicated Bounce/Knockback/Long Reel/Wide Mind move onto fitted ranks at their old
    // promises (ricochet → Bounce 1, heavy_slugs → Knockback 1, long_reel → Long Reel 2 = +50%,
    // wide_mind → Wide Mind 2 = +2 boxes) and leave the node list; their spent points stay spent.
    // The active ship's trait rigs (Twin/Triad, Bank Shot, Piercing Core, Incendiary Payload)
    // are NOT copied into the pilot-wide record: they stay hull fittings, so stripping one in
    // Shipworks or switching hulls stops it firing (CX-fh2-fix-v29-rig-migration).
    // A record with no pilot stays pilot-less (v26 law). Pure + idempotent: re-running max-folds
    // the same conversions into the same record.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const player = data.player;
      if (!player || typeof player !== 'object' || Array.isArray(player)) return;
      if (!Object.hasOwn(player, 'pilot') || player.pilot == null) return;
      let pilot = normalizeAdventurePilot(player.pilot);
      pilot = { ...pilot, fitted: fittedFromLegacyAdventure(pilot) };
      pilot.nodes = pilot.nodes.filter((id) => !Object.hasOwn(ADVENTURE_FITTED_LEGACY_NODES, id));
      player.pilot = normalizeAdventurePilot(pilot);
    },
  },
  {
    from: 30,
    to: 31,
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      if (!data.player || typeof data.player !== 'object' || Array.isArray(data.player)) data.player = {};
      if (!data.player.practiceYard || typeof data.player.practiceYard !== 'object' || Array.isArray(data.player.practiceYard)) {
        data.player.practiceYard = { best: {} };
      }
    },
  },
  {
    from: 31,
    to: 32,
    // The Rope only lets go (owner ruling 2026-12-13, fix:rope-ruling): the three Line nodes
    // that pushed a release (Sweet Spot, Whip Snap, the Hurricane capstone) and the Slingshot
    // evolution are cut. The v29 rebuild already refunds them for a save older than v29; a save
    // written at v29..v31 kept them, still paid for. Each leaves the record and gives its point
    // back: a Line node decrements the rigger spend, and a cut evolution holds no branch spend
    // (normalize counts evolution ids in spent, so dropping the id refunds it). A granted copy
    // leaves neutral, as in v29. The frozen literal below is the cut list; it never reads the
    // live table. Pure + idempotent: the second run finds no cut id and changes nothing.
    fn(data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const player = data.player;
      if (!player || typeof player !== 'object' || Array.isArray(player)) return;
      if (!Object.hasOwn(player, 'pilot') || player.pilot == null) return;
      const CUT = { rigger_sweet_spot: 'rigger', rigger_whip_snap: 'rigger', rigger_hurricane: 'rigger', evolution_slingshot: null };
      const pilot = normalizeAdventurePilot(player.pilot);
      const cut = pilot.nodes.filter((id) => Object.hasOwn(CUT, id));
      if (!cut.length) return;
      for (const id of cut) {
        const branch = CUT[id];
        if (!branch || !(pilot.points[branch] > 0)) continue;
        pilot.points[branch] -= 1;
        if (!pilot.points[branch]) delete pilot.points[branch];
      }
      pilot.nodes = pilot.nodes.filter((id) => !cut.includes(id));
      pilot.granted = pilot.granted.filter((id) => !cut.includes(id));
      player.pilot = normalizeAdventurePilot(pilot);
    },
  },
];

// The oldest envelope version this build can still load. readSaveVersion rejects anything
// below 1, and v1 saves migrate all the way up (see the fixture ladder test).
export const OLDEST_SUPPORTED_SAVE_VERSION = 1;

/**
 * First version whose outgoing step is missing, duplicated, mis-targeted or not runnable,
 * or a stray step outside the ladder; null when the chain is contiguous from
 * OLDEST_SUPPORTED_SAVE_VERSION up to currentVersion.
 */
export function migrationChainGap(migrations = MIGRATIONS, currentVersion = CURRENT_VERSION) {
  for (let v = OLDEST_SUPPORTED_SAVE_VERSION; v < currentVersion; v++) {
    const steps = migrations.filter((m) => m && m.from === v);
    if (steps.length !== 1 || steps[0].to !== v + 1 || typeof steps[0].fn !== 'function') return v;
  }
  const stray = migrations.find((m) => !m || !Number.isInteger(m.from)
    || m.from < OLDEST_SUPPORTED_SAVE_VERSION || m.from >= currentVersion);
  if (stray) return Number.isInteger(stray?.from) ? stray.from : OLDEST_SUPPORTED_SAVE_VERSION;
  return null;
}

/** Throws naming the first gap; returns true when the chain is contiguous. Runs at module load. */
export function assertMigrationChainContiguous(migrations = MIGRATIONS, currentVersion = CURRENT_VERSION) {
  const gap = migrationChainGap(migrations, currentVersion);
  if (gap != null) {
    throw new Error(
      `save migration chain gap at v${gap}->v${gap + 1}: every version `
      + `${OLDEST_SUPPORTED_SAVE_VERSION}..${currentVersion} needs exactly one migration step`,
    );
  }
  return true;
}

assertMigrationChainContiguous();

/**
 * The cinderglass feature's migrate: its saved job (inside world) must validate before the
 * chain runs, whichever version the envelope started at. Throws 'cinderglass_invalid_save'
 * on a bad record; runMigrations turns that into a refused load instead of a raw throw.
 */
export function migrateCinderglassJob(data) {
  if (!validateCinderglassJob(data?.world?.cinderglassJob)) throw new Error('cinderglass_invalid_save');
}

// Drill section v1 is additive within the same envelope version. Older captures
// already settled any planted charge and have no outstanding payment to resolve.
export function migrateDrillSection(data) {
  if (!Object.hasOwn(data, 'drill')) data.drill = null;
}

// v23→v24 lookup: authored stack size per static commodity; persistent story items stack 1.
const PERSISTENT_STACK_IDS = new Set(PERSISTENT_CARGO.map((c) => c.id));

/**
 * v10 → v11: seed world.records; strip runtime-only residency/frame smuggled keys from world overlay.
 * Does NOT offset positions (already galactic-global since v9).
 */
function migrateV10ToV11(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  if (!data.world || typeof data.world !== 'object' || Array.isArray(data.world)) data.world = {};
  // Durable records: absent → empty; present → normalize (drops corrupt entries).
  if (!data.world.records || typeof data.world.records !== 'object' || Array.isArray(data.world.records)) {
    data.world.records = createEmptyRecordsBag();
  } else {
    data.world.records = normalizeRecordsBag(data.world.records);
  }
  if (!data.world.resourceBodies || typeof data.world.resourceBodies !== 'object'
    || Array.isArray(data.world.resourceBodies)) {
    data.world.resourceBodies = createEmptyResourceBodyBag();
  } else {
    data.world.resourceBodies = normalizeResourceBodyBag(data.world.resourceBodies);
  }
  // Runtime-only — never authoritative on disk.
  if ('frameOrigin' in data.world) {
    data.world.frameOrigin = { x: 0, z: 0 };
  }
  if ('frameOriginSeq' in data.world) {
    data.world.frameOriginSeq = 0;
  }
  if ('residentSectors' in data.world) delete data.world.residentSectors;
  if ('sectorContents' in data.world) delete data.world.sectorContents;
  // Preserve peer career keys if present (origins/ladders). Missing careerLadders is OK —
  // Continue defaults via system deserialize (no v12 seed in this packet).
  if (data.world.coordinateSchema == null) data.world.coordinateSchema = COORDINATE_SCHEMA;
}
