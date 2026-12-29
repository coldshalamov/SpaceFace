// Read-only traffic identity and authored warm planning shared with presentation.
import { TRAFFIC_ROLES, factionTrafficHulls } from './trafficRoles.js';
export { TRAFFIC_ROLES, FLEET_BY_FACTION } from './trafficRoles.js';
import { isRunSealed } from '../core/runSeal.js';
import { PRIORITY_COURIER_SERVICE, NAMED_LANE_CONTACTS } from './laneContacts.js';
import { CERES_SLOTS } from './openingTrafficSlots.js';
import { CERES_ACTIVITY_POCKETS, CERES_ACTIVITY_SERVICE_SLOTS, CERES_ACTIVITY_SECTOR_ID, activityPocketsForSector } from './sectorActivityPockets.js';
import { regionalTrafficDensityMultiplier, regionalTrafficRoleWeights } from '../systems/regionalEcology.js';
import { RECORD_KIND, stableRecordId } from '../world/worldRecordIdentity.js';

export const MAX_PER_SECTOR = 8;
export const CORE_MIN_TRAFFIC = 4;    // high-sec cores keep a legible floor; Helios' authored cast is 4
export const DEFAULT_TRAFFIC = 3;     // sectors without explicit trafficPerMin get a small ambient count

export function priorityCourierServiceForSector(sectorId) {
  return sectorId === PRIORITY_COURIER_SERVICE.sectorId ? PRIORITY_COURIER_SERVICE : null;
}

/** A hull with a harbour trade. When it runs into something that is an accident, not an attack; a raider's ram is. */
export function isWorkingHull(entity) {
  const data = entity?.type === 'ship' ? entity.data : null;
  if (!data || data.trafficRole === 'pirate' || data.predationRole === 'raider') return false;
  if (data.trafficRole != null) return true;
  // Encounter crews such as the Fleet tenders work without a traffic roster slot.
  const ai = data.ai;
  return entity.team === 2 && !entity.isPlayer && ai?.spawnContext === 'convoy_civilian'
    && ai.passive === true && ai.roe === 'hold_fire' && ai.retaliationTargetId == null;
}

export const CERES_TENDER_SLOT_ID = CERES_SLOTS.refineryTender.id;
export const CERES_ACTIVITY_CAST = Object.freeze([
  ...CERES_ACTIVITY_POCKETS.flatMap((pocket) => pocket.actorSlots
    .filter((slot) => slot.id !== CERES_TENDER_SLOT_ID)
    .map((slot) => Object.freeze({ pocket, slot, service: false }))),
  ...CERES_ACTIVITY_SERVICE_SLOTS.map((slot) => Object.freeze({ pocket: null, slot, service: true })),
]);
export const CERES_ACTIVITY_CAST_BY_SLOT_ID = new Map(CERES_ACTIVITY_CAST.map((entry) => [entry.slot.id, entry]));

function embodimentDensityPayload(state, sectorId) {
  const bySector = state && state.world && state.world.embodiment
    && state.world.embodiment.bySector;
  const rec = bySector && sectorId ? bySector[sectorId] : null;
  const intents = rec && Array.isArray(rec.intents) ? rec.intents : null;
  if (!intents) return null;
  for (const it of intents) {
    if (it && it.kind === 'traffic_density' && it.payload && typeof it.payload === 'object') {
      return it.payload;
    }
  }
  return null;
}

/**
 * FB-029 / FB-133 — flags the mixer already knows how to read, plus the service gates
 * that field the volatiles tanker and the inspection cutter. Synthetic pockets that
 * set none of these flags keep the prior weights. Ambient count is not touched.
 */
function applySectorPopulationFlags(weights, sector) {
  const sec = sector || {};
  const out = weights;
  const ind = sec.industries && typeof sec.industries === 'object' ? sec.industries : null;
  const mining = !!(ind && ind.mining);
  const refinery = !!(ind && ind.refinery);
  const research = !!(ind && ind.research);
  if (research && !mining && !refinery) {
    out.surveyor *= 2.2;
    out.courier *= 1.25;
  } else if (research) {
    out.surveyor *= 1.45;
  }
  if (refinery && !mining) {
    out.hauler *= 1.35;
    out.ore_carrier *= 1.2;
  }
  if (mining && !refinery) out.prospector *= 1.35;
  if (sec.threat === 'vael') {
    out.surveyor *= 1.55;
    out.escort *= 1.18;
  } else if (sec.threat === 'quiet') {
    out.smuggler *= 1.9;
    out.courier *= 0.75;
  }
  // Each hazard contributes once, even when the sector has multiple fields of the same type.
  let nebula = false, radiation = false, debris = false, dense = false;
  if (Array.isArray(sec.hazards)) for (const hazard of sec.hazards) {
    switch (hazard?.type) {
      case 'nebula': nebula = true; break;
      case 'radiation': radiation = true; break;
      case 'debris': debris = true; break;
      case 'dense_asteroid': dense = true; break;
    }
  }
  if (nebula) out.surveyor *= 1.12;
  if (radiation) out.tender *= 1.18;
  if (debris) out.sweeper *= 1.22;
  if (dense) out.prospector *= 1.08;
  const numericSecurity = Number.isFinite(sec.security) ? sec.security : null;
  const tier = Number.isFinite(sec.tier) ? sec.tier : 0;
  const threat = sec.threat || sec.danger;
  const lowBand = threat === 'high' || sec.security === 'lawless'
    || (numericSecurity != null && numericSecurity <= 0.35) || tier >= 3;
  if (lowBand && numericSecurity != null) out.patrol *= (0.85 + numericSecurity);
  if (numericSecurity != null && numericSecurity >= 0.9) return out;
  const escorted = (out.escort || 0) > 0 || (out.patrol || 0) > 0;
  if (Array.isArray(sec.stations)) for (const station of sec.stations) {
    const services = station?.services;
    if (!Array.isArray(services)) continue;
    if (services.includes('refuel') && ((out.pirate || 0) <= 0 || escorted)) out.tanker = 6;
    if (services.includes('scan') || services.includes('toll')) out.customs = 6;
  }
  return out;
}

// A sector with authored rock is a sector somebody cuts. Field records exist in three shapes: the
// authored def (`count`), the embodied runtime record (`asteroidIds`), and the live view (`rocks`).
export function sectorHasAuthoredRock(sec) {
  return Array.isArray(sec && sec.fields) && sec.fields.some((f) => f && (
    (f.count | 0) > 0
    || (Array.isArray(f.asteroidIds) && f.asteroidIds.length > 0)
    || (Array.isArray(f.rocks) && f.rocks.length > 0)
  ));
}

export function trafficRoleMixForSector(sector, state = null) {
  const sec = sector || {};
  const out = {};
  for (const id of Object.keys(TRAFFIC_ROLES)) out[id] = TRAFFIC_ROLES[id].weight;
  const numericSecurity = Number.isFinite(sec.security) ? sec.security : null;
  const tier = Number.isFinite(sec.tier) ? sec.tier : 0;
  // Industrial (mining/refinery) sectors: more miners + haulers. The ore barge plies the same
  // declared extraction economy (it is the heavy logistics end of the miner's trade, not a
  // contents-derived read — a sector that merely HAS rocks does not attract bulk carriers).
  if (sec.industries && (sec.industries.mining || sec.industries.refinery)) {
    out.miner *= 2.5; out.hauler *= 1.5; out.ore_carrier *= 2.5;
    out.prospector *= 2.5; out.sweeper *= 1.7;
  }
  // Authored rocks still draw miners in a sector without an explicit industrial flag.
  else if (sectorHasAuthoredRock(sec)) {
    out.miner *= 1.7;
  }
  // Hostile/danger sectors: more suspicious raiders, fewer civilians.
  const threat = sec.threat || sec.danger;
  if (threat === 'high' || sec.security === 'lawless' || (numericSecurity != null && numericSecurity <= 0.35) || tier >= 3) {
    out.pirate *= 4; out.courier *= 0.4; out.escort *= 2;
  }
  // Secure faction sectors: more patrols + escorts, no suspicious raider traffic in the safe lanes.
  if (sec.security === 'secure' || sec.factionControl === 'strong' || (numericSecurity != null && numericSecurity >= 0.6)) {
    out.patrol *= 2.5; out.escort *= 1.8; out.pirate = 0;
  }
  // Professional core pocket (Helios-class): licensed traders + one lawful presence — no smuggler
  // scenery in the first-hour safe lane (smugglers still exist elsewhere via lower security).
  if (numericSecurity != null && numericSecurity >= 0.9) {
    out.smuggler = 0;
    out.pirate = 0;
    out.hauler *= 1.4;
    out.courier *= 1.2;
    out.patrol *= 1.6;
  }
  // General salvors are demand-driven from live wrecks/payloads (see _dispatchGeneralSalvors).
  // Zero ambient weight so golden scenarios and ordinary pockets never roll a cutter from the
  // role mix alone — the cleanup profession only appears when there is something to clean.
  out.salvor = 0;
  // The yard tug follows the same doctrine, and for a stronger reason: a tug whose whole job is to
  // drag a body somewhere is a decorative hull if it rolls into a pocket with nothing to drag. It is
  // dispatched against a real towable body by `_dispatchYardTugs`, so ambient weight is zero here.
  // This also keeps the weighted draw byte-identical to the pre-tug distribution, which is why the
  // sim/massline goldens are untouched by fielding the role.
  out.tug = 0;
  // PQ-193.07: the Arclight is a dedicated Helios fixture, not a mix roll. Zero here keeps
  // every seeded hauler as Span and leaves goldens byte-identical.
  out.arclight = 0;
  // PQ-193.08: tanker and inspection cutter are the same fixture doctrine.
  out.tanker = 0;
  out.customs = 0;
  out.tourist = (sec.scenic || sec.tourism) ? 4 : 0;
  const weights = state ? regionalTrafficRoleWeights(state, sec.id, out) : out;
  // Live field read: the retained traffic_density recipe's roleMixBias tilts the mix toward what
  // the sector's danger/scarcity/influence actually projects (more miners under mining industry,
  // more raiders under Reach pressure). Deterministic per epoch; absent cache → authored mix.
  const bias = state && sec && sec.id ? embodimentDensityPayload(state, sec.id) : null;
  const mix = bias && bias.roleMixBias;
  if (mix && typeof mix === 'object') {
    for (const role of Object.keys(weights)) {
      const factor = Number(mix[role]);
      if (Number.isFinite(factor)) weights[role] = Math.max(0, weights[role] * factor);
    }
  }
  return applySectorPopulationFlags(weights, sec);
}

export function sectorEnterTrafficShipStubs(sector, state) {
  const out = [];
  const seen = new Set();
  const sectorId = sector && sector.id;
  const factionId = (sector && sector.factionId) || 'faction_free';
  // Rows carry the mount's trafficRole: wholeShipVisualForEntity resolves role before defId
  // and the role/defId whole-ship maps are near-disjoint, so a stub without the role warms
  // the wrong GLB. Dedupe on defId|role — two roles mapping to one hull still need both
  // role files warmed.
  const push = (defId, role) => {
    if (typeof defId !== 'string' || !defId) return;
    const key = defId + '|' + (role || '');
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ defId, factionId, trafficRole: role || null });
  };
  const pushWithFactionGroup = (anchorDefId, role) => {
    push(anchorDefId, role);
    const hulls = factionTrafficHulls(factionId, anchorDefId);
    if (hulls && hulls.length > 1) for (const hullId of hulls) push(hullId, role);
  };
  if (!sector) return out;
  if (ambientCountForSector(sector, state) > 0) {
    const mix = trafficRoleMixForSector(sector, state);
    for (const [roleId, w] of Object.entries(mix)) {
      if (!Number.isFinite(w) || w <= 0) continue;
      const def = TRAFFIC_ROLES[roleId];
      if (def && def.ship) pushWithFactionGroup(def.ship, roleId);
    }
  }
  for (const pocket of activityPocketsForSector(sectorId) || []) {
    for (const slot of (pocket && pocket.actorSlots) || []) {
      const def = TRAFFIC_ROLES[slot && slot.presentationRole];
      if (def && def.ship) push(def.ship, slot.presentationRole);
    }
  }
  if (sectorId === CERES_ACTIVITY_SECTOR_ID) {
    for (const slot of CERES_ACTIVITY_SERVICE_SLOTS) {
      const def = TRAFFIC_ROLES[slot && slot.presentationRole];
      if (def && def.ship) push(def.ship, slot.presentationRole);
    }
  }
  for (const contact of NAMED_LANE_CONTACTS) {
    if (!contact || !Array.isArray(contact.sectorIds)
        || contact.sectorIds.indexOf(sectorId) < 0) continue;
    // The spawn stamps trafficRole = contact.role || 'hauler' whether the hull is the
    // contact's own or a role-default faction pick — the stub mirrors that role so the
    // warm resolves the same whole-ship file the mount reads. A named contact's own hull
    // outranks the faction fleet: the spawn does not run factionHullFor for it, so neither
    // does the stub.
    const contactRole = contact.role || 'hauler';
    if (contact.ship) {
      push(contact.ship, contactRole);
    } else {
      const def = TRAFFIC_ROLES[contactRole];
      if (def && def.ship) pushWithFactionGroup(def.ship, contactRole);
    }
  }
  return out;
}

/** Ambient count from trafficPerMin — core pockets floor at CORE_MIN_TRAFFIC. Exported for tests. */
export function ambientCountForSector(sector, state = null) {
  // NO AMBIENT FREIGHT IN A CRUCIBLE RUN (PQ-135). Helios carries eighteen haulers a minute, and a
  // live arena walk had nineteen of them on the board: they filled the contact list with things the
  // player must not shoot, held spawn slots the wave needed, and turned a match into rush hour.
  // The run is a sealed box; the only ships in it should be the ones it put there.
  if (isRunSealed(state)) return 0;
  const tpm = sector && sector.trafficPerMin;
  let count;
  if (typeof tpm === 'number') {
    // denser reading for high-tpm cores: tpm/3 instead of /4 so Helios (18) → 6
    count = Math.min(MAX_PER_SECTOR, Math.round(tpm / 3));
  } else {
    count = DEFAULT_TRAFFIC;
  }
  const sec = Number.isFinite(sector && sector.security) ? sector.security : null;
  if (sec != null && sec >= 0.85 && count > 0) {
    count = Math.min(MAX_PER_SECTOR, Math.max(CORE_MIN_TRAFFIC, count));
  }
  // Explicit zero remains authored silence. Otherwise ecology changes embodied freight density
  // within the existing cap; the corresponding role mix also changes actual market manifests.
  if (count > 0 && state) {
    count = Math.min(MAX_PER_SECTOR, Math.max(1, Math.round(
      count * regionalTrafficDensityMultiplier(state, sector && sector.id),
    )));
    // Live field read: the retained sectorSim traffic_density recipe scales the pocket with the
    // field's projected density (danger surges thin the lanes; scarcity draws hulls). Same cap
    // and floor as the ecology multiplier; absent cache → authored density unchanged.
    const density = embodimentDensityPayload(state, sector && sector.id);
    if (density && Number.isFinite(density.densityMultiplier)) {
      count = Math.min(MAX_PER_SECTOR, Math.max(1, Math.round(
        count * Math.max(0.35, Math.min(2.75, density.densityMultiplier)),
      )));
    }
  }
  return count;
}

export function ceresActivityActorWorldRecordId(state, slotId) {
  if (typeof slotId !== 'string' || !slotId) return null;
  const entry = CERES_ACTIVITY_CAST_BY_SLOT_ID.get(slotId);
  const worldRecordSlotId = entry && entry.slot && entry.slot.worldRecordSlotId
    ? entry.slot.worldRecordSlotId
    : `ceres:activity:${slotId}`;
  const seed = (state && state.meta && state.meta.seed) || 1;
  return stableRecordId(
    seed,
    CERES_ACTIVITY_SECTOR_ID,
    RECORD_KIND.CONVOY,
    worldRecordSlotId,
  );
}
