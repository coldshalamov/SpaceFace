import { occupantGenerationOf } from '../core/entity.js';
import { activeOwnedShip, FIRST_BOARD_BUOY, isFirstBoardBuoy, OUTER_YARD_ORDER, shipCarriesModule, STARTER_WORKDAY_VERSION, starterPhysicalOrder } from '../data/starterJobs.js';
import { HITCH_HOPPER_LOCAL, HITCH_HOPPER_RADIUS_WU } from '../data/claimableBodies.js';
import { forEachFieldRock } from '../world/livingWorldViews.js';
import { ActivityKind, normalizeActivity, RulesOfEngagement } from '../ai/doctrine.js';

// The escort shares the real merchant steering, damage and berth check. Only the
// rendezvous and the raider's crossing order belong to this particular ticket.
export function isGlassFreight(m) {
  return m?.type === 'escort' && m.source === 'starterJob' && m.params?.starterJobId === 'starter_mule'
    && m.params.starterStep === 2 && m.params.starterEncounter === 'glass_freight';
}

export function glassFreightLead(m, state) {
  const lead = state.entities.get(m._escorteeId);
  return lead?.alive && lead.data?.escortee === 'lead' && lead.data.missionTag === m.id
    && (m._escorteeGeneration == null || m._escorteeGeneration === occupantGenerationOf(lead)) ? lead : null;
}

export function glassFreightPay(lead, m) {
  const intact = lead?.hullMax > 0 ? Math.max(0, Math.min(1, lead.hull / lead.hullMax)) : 0;
  const loaded = m.params.glassLoaded;
  const delivered = lead?.data?.cargoManifest?.totalQty ?? loaded;
  const share = loaded > 0 ? Math.max(0, Math.min(1, delivered / loaded)) : 1;
  return Math.round(m.reward_cr * intact * share);
}

// Transient bindings never store recycled numeric actor ids in a save.
const glassRaids = new WeakMap();

export function stageGlassRaider(m, raider) {
  const ai = raider.data.ai;
  glassRaids.set(m, { raider, generation: occupantGenerationOf(raider), activity: ai.activity, roe: ai.roe });
  ai.passive = true;
  ai.allowPassiveManeuver = false;
  raider.data.scanLabel = 'Glass cutter — port intercept';
  if (m.params.glassUnderway) launchGlassRaider(raider, m._escorteeId);
}

function launchGlassRaider(raider, targetId) {
  const ai = raider.data.ai;
  ai.passive = false;
  delete ai.allowPassiveManeuver;
  ai.roe = RulesOfEngagement.WEAPONS_FREE;
  ai.activity = normalizeActivity({ kind: ActivityKind.ATTACK_RUN, reason: 'ambush_snare:glass_freight', targetId });
}

function boundRaider(m, state) {
  const row = glassRaids.get(m);
  const ship = row?.raider;
  return ship?.alive && state.entities.get(ship.id) === ship && occupantGenerationOf(ship) === row.generation
    && ship.data?.escortAmbushOf === String(m.id) ? row : null;
}

export function releaseGlassRaider(m, state) {
  const row = boundRaider(m, state);
  glassRaids.delete(m);
  if (!row) return;
  const ai = row.raider.data.ai;
  ai.passive = false;
  delete ai.allowPassiveManeuver;
  if (ai.activity?.reason === 'ambush_snare:glass_freight') {
    ai.activity = row.activity;
    ai.roe = row.roe;
  }
}

export function holdGlassFreight(owner, m, lead, state) {
  if (m.params.glassUnderway) return false;
  const player = state.entities.get(state.playerId);
  const raider = boundRaider(m, state)?.raider;
  // Let the Mule make the rendezvous before anyone starts shooting. A preemptive
  // attack or a missing cutter still lets the shipment depart.
  if (raider && raider.hull === raider.hullMax && raider.shield === raider.shieldMax
    && player?.pos && Math.hypot(player.pos.x - lead.pos.x, player.pos.z - lead.pos.z) > 480) return true;
  m.params.glassUnderway = true;
  if (raider) {
    launchGlassRaider(raider, lead.id);
    owner.bus.emit('comms:popup', { sender: lead.data.name, category: 'personal', ttl: 6,
      text: 'Cutter to port. Get between us, Mule. I can hear the glass moving.' });
  }
  owner._refreshTrackedMissionNav(m);
  return false;
}

// Authored places, not another mission owner. Existing mission targets own custody,
// destruction, delivery, payment and durable reattachment.
export { STARTER_WORKDAY_VERSION };
export const STARTER_WORK_SITES = Object.freeze({
  // Rows follow the step order; `type` finds the row for a job taken under an older order.
  starter_hitch: Object.freeze([
    { type: 'tow_recovery', label: 'Claim hopper — heavy boulder', line: 'Rope the claim boulder into the hopper', pos: { ...HITCH_HOPPER_LOCAL }, radius: HITCH_HOPPER_RADIUS_WU,
      brief: 'Rope the boulder into the Helios hopper. Swing wide of the iron tooth or cut it loose.' },
    { type: 'mining_quota', label: 'Inner claim — first iron', line: 'Cut and collect 2 iron at the Inner claim', pos: { x: 600, z: -300 }, radius: 260,
      brief: 'Kessler needs dock plates. Cut 2 iron at Helios. Scoop your own chips. If the rock runs dry, hail the seam cutter and pick Mark first iron.' },
    { type: 'demolition', label: 'Toll tower', line: 'Throw a rock through the toll tower', pos: { x: -1500, z: -300 }, radius: 350,
      brief: 'Two raiders guard the toll tower off Helios. Knock it down. A solid hit with a rock or a raider pays 40% extra.' },
    { type: 'rescue_under_fire', label: 'Outer Yard — life pods', line: OUTER_YARD_ORDER.objective, pos: { x: -1760, z: -1260 }, radius: 300,
      brief: 'Wren is out in the open. Tern is behind the Outer Yard hulk. Tow either pod to Helios or drop both raiders and reel one in.',
      rescue: {
        poiId: 'poi_helios_yard',
        // Local to the live frame, broadside to the raiders. The dockside
        // pod has a straight exit. The far one has cover to turn behind.
        pods: [{ x: 154, z: 18, name: 'Wren' }, { x: -3, z: -130, name: 'Tern' }],
        escorts: [{ x: -77, z: 205 }, { x: 89, z: 268 }],
      },
    },
  ]),
  starter_pelican: Object.freeze([
    // All three introductory contracts are available to a fresh Class I Line (20 t ceiling).
    { label: '44-C loose lane buoy', line: 'Rope the lit buoy and bring it to Helios', pos: { x: 310, z: -35 }, mass: 18, drift: { x: 0, z: 0 },
      brief: 'First pin’s gone dark. Winch the loose buoy back to Helios.' },
    { label: 'Claim-rim loose lane buoy', line: 'Rope the claim-rim buoy and bring it to Helios', pos: { x: 1000, z: 30 }, mass: 19, drift: { x: 0, z: 2 },
      brief: 'Second buoy’s drifting off the claim rim. Heavier than the first. Winch it back to Helios.' },
    { label: 'Outer-yard loose lane buoy', line: 'Rope the heavy buoy and bring it to Helios', pos: { x: -1560, z: -1100 }, mass: 20, drift: { x: 1, z: -1 },
      brief: 'Outer yard’s lost its light. Tow the heavy buoy to Helios. Mind the hulk.' },
  ]),
});
export function starterWorkSite(jobId, step, type = null) {
  const rows = STARTER_WORK_SITES[jobId];
  let row = rows?.[Number(step) - 1];
  if (type && row?.type && row.type !== type) row = rows.find((other) => other.type === type);
  return row ? JSON.parse(JSON.stringify(row)) : null;
}
export function authoredStarterSite(m) {
  if (m?.params?.starterWorkdayVersion !== STARTER_WORKDAY_VERSION
    || m.destSectorId !== 'sector_helios_prime') return null;
  return starterWorkSite(m.params.starterJobId, m.params.starterStep, m.type);
}
export function starterMiningReceiptMatches(m, receipt, state) {
  if (!authoredStarterSite(m)) return true; // old saves and ordinary work keep their contract
  return receipt?.minerId === state.playerId
    && state.world?.currentSectorId === m.destSectorId
    && Number.isFinite(receipt.qty)
    && (receipt.qty > 0 || (receipt.qty === 0 && receipt.cutTicket === m.id && receipt.acceptedAmount > 0));
}
export function starterMiningFocus(m, entities, toGlobal, asteroidDefs = []) {
  const site = authoredStarterSite(m);
  if (!site || m.type !== 'mining_quota') return null;
  const center = toGlobal(site.pos, m.destSectorId);
  let best = null, distance = Infinity;
  for (const e of entities || []) {
    if (e?.alive === false || e?.type !== 'asteroid' || !e.pos || e.data?.missionTag) continue;
    if (e.data?.oreHP != null && e.data.oreHP <= 0) continue;
    // Use the same type definition as mining; never label ice or crystal as an iron face.
    const def = asteroidDefs.find((row) => row.id === e.data?.typeId)
      || asteroidDefs.find((row) => row.id === 'ast_common_rock');
    if (!(def?.oreTable?.[m.params?.cmdtyId || 'cmdty_ore_iron'] > 0)) continue;
    const d = Math.hypot(e.pos.x - center.x, e.pos.z - center.z);
    if (d <= site.radius && d < distance) { best = e; distance = d; }
  }
  // A worked-out face is not a lock: the ordinary nearest-rock fallback remains available.
  return best ? { label: site.label, pos: { x: best.pos.x, z: best.pos.z }, targetEntityId: best.id,
    reason: site.line || site.brief } : null;
}

// A depleted first face must not send the iron ticket to the nearest ice rock.
// This is a navigation readout only: receipts and settlement keep their existing owners.
export function starterMiningRouteFocus(m, state, toGlobal, asteroidDefs = []) {
  const site = authoredStarterSite(m);
  if (!site || m.type !== 'mining_quota' || m.params.starterJobId !== 'starter_hitch') return null;
  const base = { stationId: null, sectorId: m.destSectorId, label: 'Helios iron fields' };
  if (state?.world?.currentSectorId !== m.destSectorId) {
    return { ...base, reason: 'Return to Helios Prime. Only iron you cut there counts.' };
  }
  const center = toGlobal(site.pos, m.destSectorId);
  const { face, distance } = nearestMiningResourceFace(state, { sectorId: m.destSectorId,
    center, commodityId: m.params.cmdtyId }, asteroidDefs);
  if (face) return { ...base,
    label: distance <= site.radius ? site.label : 'Helios — alternate iron face',
    // Dormant field presentation IDs are not live control targets. Fly to the actual
    // position; ordinary approach/mining owns promotion and generation-safe selection.
    ...(!face.fieldResident ? { targetEntityId: face.id } : {}),
    pos: { x: face.pos.x, z: face.pos.z },
    reason: distance <= site.radius ? (site.line || site.brief)
      : 'That face is spent. Cut here and scoop the chips.' };
  return { ...base, pos: center,
    reason: 'No iron here. Try another rock in the Helios fields.' };
}

/** True for a live or dormant rock in this sector that can still give up this ore. */
export function isMiningResourceFace(state, e, sectorId, commodityId, asteroidDefs) {
  const data = e?.data || {};
  if (e?.alive !== true || e.type !== 'asteroid' || !Number.isFinite(e.pos?.x)
    || !Number.isFinite(e.pos?.z) || data.missionTag || data.respawnAt != null
    || !Number.isFinite(data.oreHP) || data.oreHP <= 0) return false;
  if (e.fieldResident && (state.world?.asteroidField?.schema !== 'spaceface.asteroidField.v1'
    || e.liveEntityId != null || state.entities?.get(e.id))) return false;
  if (!e.fieldResident && state.entities?.get(e.id) !== e) return false;
  if (data.siteAnchored || (typeof data.opticStructureId === 'string' && data.opticStructureId)) return false;
  const chunkMass = Math.max(0, Number(data.bulkMassU ?? data.yieldU ?? e.mass) || 0);
  if (data.isChunk && chunkMass > 20) return false;
  if ([e.sectorId, e.homeSectorId, data.sectorId, data.homeSectorId]
    .some((id) => id && id !== sectorId)) return false;
  const def = asteroidDefs.find((row) => row.id === data.typeId);
  return Number.isFinite(def?.oreTable?.[commodityId]) && def.oreTable[commodityId] > 0;
}

/** Existing field-owner view: nearest eligible live or dormant resource face, without materializing it. */
export function nearestMiningResourceFace(state, { sectorId, center, commodityId }, asteroidDefs, accept = null) {
  let face = null, distance = Infinity;
  if (!Number.isFinite(center?.x) || !Number.isFinite(center?.z)) return { face, distance };
  forEachFieldRock(state, (e) => {
    if (!isMiningResourceFace(state, e, sectorId, commodityId, asteroidDefs)) return;
    const d = Math.hypot(e.pos.x - center.x, e.pos.z - center.z);
    if (!(d < distance) || (accept && !accept(e))) return;
    face = e;
    distance = d;
  });
  return { face, distance };
}

export function starterBuoySpec(m, toGlobal) {
  if (isFirstBoardBuoy(m)) {
    return buoyBody(m.id, FIRST_BOARD_BUOY, toGlobal(FIRST_BOARD_BUOY.pos, m.destSectorId), {
      firstBoardId: FIRST_BOARD_BUOY.id, claimBuoyVersion: FIRST_BOARD_BUOY.version,
    });
  }
  const site = authoredStarterSite(m);
  if (!site || m.type !== 'tow_recovery' || m.params.starterJobId !== 'starter_pelican') return null;
  return buoyBody(m.id, site, toGlobal(site.pos, m.destSectorId), {
    starterJobId: m.params.starterJobId, starterStep: m.params.starterStep, starterWorkdayVersion: STARTER_WORKDAY_VERSION,
  });
}
function buoyBody(missionId, site, pos, identity) {
  return {
    type: 'payload', team: 2, pos, vel: { ...site.drift },
    rot: 0, radius: 10, mass: site.mass, hull: 220, hullMax: 220, collides: true,
    physicsBody: { radius: 10, mass: site.mass, dynamic: true, ccd: true },
    data: { missionTag: missionId, name: site.label, scanLabel: site.label.toUpperCase(),
      tetherable: true, tetherPayload: true, placeId: 'place_lane_beacon',
      packagedPropFile: 'places/place_lane_beacon.glb', packagedPropSlot: 'place',
      packagedPropRadius: 10, worldSiteTargetable: true,
      ...identity },
  };
}

// Only this known authored body may cross the durable-record seam. Never deserialize a spec.
export function starterBuoyRecordMarker(entity) {
  const d = entity?.data;
  if (entity?.type !== 'payload' || d?.physicalRole !== 'slag_core') return null;
  if (d.firstBoardId === FIRST_BOARD_BUOY.id && d.claimBuoyVersion === FIRST_BOARD_BUOY.version && !d.starterJobId) {
    return { version: FIRST_BOARD_BUOY.version, jobId: FIRST_BOARD_BUOY.id, step: 1, role: 'slag_core' };
  }
  if (d.starterWorkdayVersion !== STARTER_WORKDAY_VERSION
    || d.starterJobId !== 'starter_pelican' || !Number.isInteger(d.starterStep)
    || d.starterStep < 1 || d.starterStep > 3) return null;
  return { version: STARTER_WORKDAY_VERSION, jobId: d.starterJobId, step: d.starterStep, role: 'slag_core' };
}
export function isStarterBuoyRecord(rec) {
  const marker = rec?.extra?.starterWorkdayBuoy;
  return rec?.kind === 'mission_target' && rec.type === 'payload'
    && rec.sectorId === 'sector_helios_prime' && !!rec.missionId
    && rec.identityKey === `mission:${rec.missionId}:0`
    && marker?.role === 'slag_core'
    && ((marker.version === STARTER_WORKDAY_VERSION && marker.jobId === 'starter_pelican'
      && Number.isInteger(marker.step) && marker.step >= 1 && marker.step <= 3)
      || (marker.version === FIRST_BOARD_BUOY.version && marker.jobId === FIRST_BOARD_BUOY.id && marker.step === 1));
}

// Persistent attached bodies may be restored directly from a save instead of the world-record
// spawn path. Only reapply the current authored mass when both saved identities describe the
// same versioned starter buoy; the saved pose, health and all other body fields remain intact.
export function starterBuoySavedMass(spec, rec) {
  if (!isStarterBuoyRecord(rec)) return null;
  const marker = starterBuoyRecordMarker(spec), d = spec?.data, recorded = rec.extra.starterWorkdayBuoy;
  if (!marker || marker.jobId !== recorded.jobId || marker.step !== recorded.step || d?.worldRecordId !== rec.recordId
    || d.identityKey !== rec.identityKey || d.missionId !== rec.missionId || d.missionTag !== rec.missionId
    || d.missionTargetSlot !== 0 || !spec.physicsBody || typeof spec.physicsBody !== 'object') return null;
  return marker.jobId === FIRST_BOARD_BUOY.id ? FIRST_BOARD_BUOY.mass : starterWorkSite(marker.jobId, marker.step)?.mass ?? null;
}
export function starterBuoyFromRecord(rec) {
  if (!isStarterBuoyRecord(rec)) return null;
  const marker = rec.extra.starterWorkdayBuoy;
  const spec = marker.jobId === FIRST_BOARD_BUOY.id
    ? buoyBody(rec.missionId, FIRST_BOARD_BUOY, { ...rec.pos }, { firstBoardId: marker.jobId, claimBuoyVersion: marker.version })
    : starterBuoySpec({ id: rec.missionId, type: 'tow_recovery', destSectorId: rec.sectorId,
      params: { starterWorkdayVersion: marker.version, starterJobId: marker.jobId, starterStep: marker.step } }, () => ({ ...rec.pos }));
  spec.vel = { ...rec.vel }; spec.rot = rec.rot; spec.angVel = rec.angVel;
  if (Number.isFinite(rec.hull)) spec.hull = rec.hull;
  if (Number.isFinite(rec.hullMax)) spec.hullMax = rec.hullMax;
  spec.flags = { missionPinned: true };
  Object.assign(spec.data, { physicalRole: marker.role, worldRecordId: rec.recordId,
    identityKey: rec.identityKey, missionId: rec.missionId, missionPinned: true,
    homeSectorId: rec.homeSectorId, sectorId: rec.sectorId, durable: true });
  return spec;
}


// Mission-owned, transient admission of this exact living occupant. A saved marker is
// reconstructed through the normal record owner, then reacquired/stamped by missions.
// It grants no privilege to a recycled id or to a lookalike carrying copied data.
const starterTowLeases = new WeakMap();
function activeStarterBuoyMission(state, entity) {
  if (!entity || entity.alive !== true || !(entity.hull > 0)
    || state?.entities?.get(entity.id) !== entity
    || state.world?.currentSectorId !== 'sector_helios_prime') return null;
  const marker=starterBuoyRecordMarker(entity),data=entity.data;
  if (!marker || (entity.homeSectorId || data.homeSectorId) !== 'sector_helios_prime'
    || data.missionTargetSlot !== 0 || !data.worldRecordId) return null;
  const claim = marker.jobId === FIRST_BOARD_BUOY.id;
  const mission=state.missions?.active?.find(m=>m.status==='active'&&m.type==='tow_recovery'
    &&m.id===data.missionId&&m.id===data.missionTag&&m.destSectorId==='sector_helios_prime'
    && (claim ? isFirstBoardBuoy(m) : (m.params?.starterWorkdayVersion===marker.version&&m.params.starterJobId===marker.jobId
    &&m.params.starterStep===marker.step&&m.params.requiredModule==='mod_winch_hd')));
  if (!mission || data.identityKey!==`mission:${mission.id}:0`) return null;
  const site=claim ? FIRST_BOARD_BUOY : authoredStarterSite(mission);
  return site && entity.radius===10 && entity.mass===site.mass
    && data.packagedPropFile==='places/place_lane_beacon.glb' ? mission : null;
}
export function registerStarterBuoyTow(state, entity, mission) {
  const generation=occupantGenerationOf(entity);
  if (generation == null || activeStarterBuoyMission(state,entity)!==mission) return false;
  starterTowLeases.set(entity,{state,generation,missionId:mission.id,recordId:entity.data.worldRecordId,identity:entity.data.identityKey});
  return true;
}
export function isOriginalStarterBuoyTow(state, entity) {
  const lease=entity&&starterTowLeases.get(entity),mission=activeStarterBuoyMission(state,entity);
  const ship=activeOwnedShip(state);
  return !!(lease&&mission&&lease.state===state&&lease.generation===occupantGenerationOf(entity)
    &&lease.missionId===mission.id&&lease.recordId===entity.data.worldRecordId
    &&lease.identity===entity.data.identityKey&&mission.targetEntityIds?.includes(entity.id)
    &&(isFirstBoardBuoy(mission) || (ship?.defId==='ship_pelican'&&shipCarriesModule(ship,'mod_winch_hd'))));
}

// Navigation and dock settlement use the same current physical custody. A saved
// target ID is a direction, not evidence that a line still holds either occupant.
export function playerHoldsStarterBuoy(state, buoy) {
  return playerHoldsLoad(state, buoy);
}

// Paying out more Rope and a stale reel from a prior occupant cannot bring
// a crew aboard. The attachment owner emits the accepted length change.
export function reeledYardPod(state, pod, event) {
  return event.actorId === state.playerId && event.after < event.before
    && event.attachmentId === state.player?.tether?.attachmentId && playerHoldsLoad(state, pod);
}

function playerHoldsLoad(state, buoy) {
  const tether = state.player?.tether;
  const attachment = tether?.attachmentId != null
    ? state.combat?.attachments?.byId?.[String(tether.attachmentId)] : null;
  const player = state.entities?.get(state.playerId);
  const playerGeneration = occupantGenerationOf(player), buoyGeneration = occupantGenerationOf(buoy);
  return !!(tether?.active === true && tether.targetId === buoy?.id
    && attachment?.id === tether.attachmentId && attachment.state === 'active'
    && attachment.ownerId === state.playerId && attachment.targetId === buoy.id
    && player?.alive === true && playerGeneration != null && buoyGeneration != null
    && attachment.ownerGeneration === playerGeneration && attachment.targetGeneration === buoyGeneration);
}

// A rated cut arrives after the attachment is gone. Remember the two current
// occupants while it is live, including a line the save owner just reattached.
const claimGrips = new WeakMap();
export function rememberClaimBuoyGrip(state, buoy) {
  if (!isOriginalStarterBuoyTow(state, buoy) || !playerHoldsStarterBuoy(state, buoy)) return;
  claimGrips.set(buoy, { player: state.entities.get(state.playerId),
    ownerGeneration: occupantGenerationOf(state.entities.get(state.playerId)),
    targetGeneration: occupantGenerationOf(buoy) });
}

export function playerReleasedClaimBuoy(state, buoy, receipt) {
  const grip = claimGrips.get(buoy);
  if (!grip || receipt?.sourceId !== state.playerId || receipt.targetId !== buoy.id
    || receipt.targetGeneration !== grip.targetGeneration || grip.targetGeneration !== occupantGenerationOf(buoy)
    || grip.player !== state.entities.get(state.playerId) || grip.ownerGeneration !== occupantGenerationOf(grip.player)
    || !isOriginalStarterBuoyTow(state, buoy) || playerHoldsStarterBuoy(state, buoy)) return false;
  claimGrips.delete(buoy);
  return receipt.deliberate === true;
}

// Presentation only. Read the mission's admitted original, never a copied marker or
// an old latchedTargetId saved in mission params. The tether owner clears its mirror
// on release; the attachment record proves the current player still holds this body.
export function starterBuoyRouteFocus(m, state) {
  if (m?.status !== 'active' || m.type !== 'tow_recovery') return null;
  const claim = isFirstBoardBuoy(m);
  const order = starterPhysicalOrder(m);
  if (!order || (!claim && m.params.starterJobId !== 'starter_pelican')) return null;
  const site = claim ? FIRST_BOARD_BUOY : authoredStarterSite(m);
  if (!site) return null;
  const base = { label: site.label, stationId: null, sectorId: m.destSectorId };
  if (state?.world?.currentSectorId !== m.destSectorId) {
    return { ...base, reason: 'Return to Helios Prime to recover the buoy.' };
  }
  let buoy = null;
  for (const id of m.targetEntityIds || []) {
    const e = state.entities?.get(id), lease = e && starterTowLeases.get(e);
    if (!lease || activeStarterBuoyMission(state, e) !== m || lease.state !== state
      || lease.generation !== occupantGenerationOf(e) || lease.missionId !== m.id
      || lease.recordId !== e.data.worldRecordId || lease.identity !== e.data.identityKey
      || !Number.isFinite(e.pos?.x) || !Number.isFinite(e.pos?.z)
      || [e.sectorId, e.homeSectorId, e.data.sectorId, e.data.homeSectorId]
        .some(id => id && id !== m.destSectorId)) continue;
    buoy = e; break;
  }
  if (!buoy) return { ...base,
    reason: `Lost sight of ${site.label}. Keep tracking it.` };
  const ship = activeOwnedShip(state);
  const ready = ship?.defId === 'ship_pelican' && shipCarriesModule(ship, 'mod_winch_hd');
  const held = playerHoldsStarterBuoy(state, buoy);
  if (claim) return held
    ? { label: 'Helios — buoy receiving berth', stationId: m.destStationId, sectorId: m.destSectorId,
      reason: 'Boost between the wrecks or swing wide. Dock with the buoy or sling it into the Helios yard.' }
    : { ...base, targetEntityId: buoy.id, pos: { x: buoy.pos.x, z: buoy.pos.z },
      reason: m.params.claimBuoyReleased === buoy.data.worldRecordId
        ? 'Buoy loose. Rope it again or dock once it reaches the Helios yard.'
        : state.world.adventureArenaSites?.activeSiteId === 'lagrange_crucible'
          ? 'Gravity is pulling the buoy away. Cut across its path and Rope it.'
          : 'Rope the lit buoy beyond the tanker at Checkpoint Niner.' };
  if (held) return { label: 'Helios — buoy receiving berth', stationId: 'station_helios',
    sectorId: m.destSectorId,
    reason: ready ? 'Dock at Helios with buoy in berth and line attached.'
      : 'This ticket requires a Pelican with Heavy-Duty Winch.' };
  return { ...base, targetEntityId: buoy.id, pos: { x: buoy.pos.x, z: buoy.pos.z },
    reason: ready ? order.objective : 'Use a Pelican with Heavy-Duty Winch to recover the buoy.' };
}
