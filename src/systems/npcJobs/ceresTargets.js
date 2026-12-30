// PQ-045 place-specific tables: the six materialized Ceres activity relationships a
// working ship can physically reach. Moved out of npcJobsRuntime.js (STRUCT-SPLIT-NPCJOBS,
// brief family 2; under systems/npcJobs/ rather than src/data because the specs read
// NPC_JOB_KIND and RECORD_KIND). Bodies verbatim.
import { NPC_JOB_KIND } from '../npcJobs.js';
import { RECORD_KIND } from '../../world/worldRecords.js';

// PQ-045: only these six already-materialized relationships gain a physical target. This is still
// deliberately not a generic targetRef interpreter — the seven remaining `activity:*` marks and every
// `actor:*` mark stay abstract authored choreography and keep their authored-route fallback.
//
// Two ownership families are admitted, because the Ceres cast has two spawn owners. `traffic_cast`
// hulls are stamped by traffic's activity cast and carry its `ceresActivityCast`/`ceresActivityJobOwned`
// pair. The refinery tender is deliberately excluded from that cast (traffic.js filters its slot id
// out) and is instead a durable factionPresence world record, so it proves ownership through its own
// `durable` + `factionPresence.yardTender` marker pair. Neither family borrows the other's flags:
// stamping traffic's cast markers onto a factionPresence hull would hand it to traffic's release,
// capture and law-responder scans as well, which is a second owner, not a target relationship.
export const EMPTY_CERES_STOPS = Object.freeze([]);
export const CERES_TARGET_OWNERSHIP = Object.freeze({
  TRAFFIC_CAST: 'traffic_cast',
  FACTION_PRESENCE: 'faction_presence',
});
export const CERES_REAL_TARGET_SPECS = Object.freeze([
  Object.freeze({
    actorSlotId: 'ceres_refinery_hauler',
    worldRecordSlotId: 'ceres:activity:ceres_refinery_hauler',
    routeId: 'ceres_refinery_freight_loop',
    jobKind: NPC_JOB_KIND.HAULER,
    waypointId: 'refinery_cargo_approach',
    targetRef: 'object:ceres_refinery_cargo_pod',
    entityType: 'fx',
    identityField: 'activityObjectSlotId',
    identityValue: 'ceres_refinery_cargo_pod',
    standoffKind: 'fixed',
    standoffWU: 24,
    recordKind: RECORD_KIND.CONVOY,
    ownership: CERES_TARGET_OWNERSHIP.TRAFFIC_CAST,
  }),
  Object.freeze({
    actorSlotId: 'ceres_refinery_hauler',
    worldRecordSlotId: 'ceres:activity:ceres_refinery_hauler',
    routeId: 'ceres_refinery_freight_loop',
    jobKind: NPC_JOB_KIND.HAULER,
    waypointId: 'refinery_station_approach',
    targetRef: 'dest:station_ceres',
    entityType: 'station',
    identityField: 'stationId',
    identityValue: 'station_ceres',
    standoffKind: 'dock',
    standoffWU: 72,
    recordKind: RECORD_KIND.CONVOY,
    ownership: CERES_TARGET_OWNERSHIP.TRAFFIC_CAST,
  }),
  Object.freeze({
    actorSlotId: 'ceres_seam_miner',
    worldRecordSlotId: 'ceres:activity:ceres_seam_miner',
    routeId: 'ceres_seam_extraction_loop',
    jobKind: NPC_JOB_KIND.MINER,
    waypointId: 'seam_miner_ore_face',
    targetRef: 'field:slot:ceres_seam_ore_clast',
    entityType: 'asteroid',
    identityField: 'activityObjectSlotId',
    identityValue: 'ceres_seam_ore_clast',
    standoffKind: 'collision',
    standoffWU: 30,
    recordKind: RECORD_KIND.CONVOY,
    ownership: CERES_TARGET_OWNERSHIP.TRAFFIC_CAST,
  }),
  Object.freeze({
    actorSlotId: 'ceres_cathedral_salvor',
    worldRecordSlotId: 'ceres:activity:ceres_cathedral_salvor',
    routeId: 'ceres_cathedral_salvage_loop',
    jobKind: NPC_JOB_KIND.SALVOR,
    waypointId: 'cathedral_salvor_shard',
    targetRef: 'object:ceres_cathedral_grave_shard',
    entityType: 'fx',
    identityField: 'activityObjectSlotId',
    identityValue: 'ceres_cathedral_grave_shard',
    standoffKind: 'fixed',
    standoffWU: 32,
    recordKind: RECORD_KIND.CONVOY,
    ownership: CERES_TARGET_OWNERSHIP.TRAFFIC_CAST,
  }),
  Object.freeze({
    actorSlotId: 'ceres_cathedral_salvor',
    worldRecordSlotId: 'ceres:activity:ceres_cathedral_salvor',
    routeId: 'ceres_cathedral_salvage_loop',
    jobKind: NPC_JOB_KIND.SALVOR,
    waypointId: 'cathedral_salvor_hulk',
    targetRef: 'world-site:world_site_wreck_cathedral',
    entityType: 'fx',
    identityField: 'worldRecordId',
    identityValue: 'world_site_wreck_cathedral/root',
    standoffKind: 'fixed',
    standoffWU: 48,
    recordKind: RECORD_KIND.CONVOY,
    ownership: CERES_TARGET_OWNERSHIP.TRAFFIC_CAST,
  }),
  // The tender's second mark. Its first mark (`station:station_ceres:service-berth`) stays authored:
  // the berth is a named face of a station this route never needs to physically resolve, whereas the
  // client is the whole point of the call-out.
  //
  // This is the one relationship whose berth is DERIVED rather than authored flat. The other fixed
  // standoffs are hand-tuned against props whose visual radius is either meaningless (the Cathedral
  // root is 360 WU) or deliberately nosed into (the hauler tucks inside the cargo barge). Here both
  // bodies are real hulls of comparable size, and a tender that intersects the casualty it is welding
  // reads as a bug rather than as service. `collision` takes max(standoffWU, actorR + targetR + 12),
  // so the clearance tracks the live geometry and cannot silently rot if either hull is re-authored.
  Object.freeze({
    actorSlotId: 'ceres_refinery_tender',
    worldRecordSlotId: 'ceres:activity:ceres_refinery_tender',
    routeId: 'ceres_refinery_tender_service',
    jobKind: NPC_JOB_KIND.TENDER,
    waypointId: 'refinery_tender_client',
    targetRef: 'object:ceres_refinery_disabled_hull',
    entityType: 'fx',
    identityField: 'activityObjectSlotId',
    identityValue: 'ceres_refinery_disabled_hull',
    standoffKind: 'collision',
    standoffWU: 56,
    recordKind: RECORD_KIND.NPC,
    ownership: CERES_TARGET_OWNERSHIP.FACTION_PRESENCE,
  }),
]);
