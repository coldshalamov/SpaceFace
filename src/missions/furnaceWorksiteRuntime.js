import { sectorMembershipAtGlobal } from '../data/sectorCoordinates.js';
import { filamentCurrent } from '../core/fields/fieldReadModel.js';
import { FURNACE_INTAKE } from '../data/furnace.js';
import { furnaceCableLabel } from '../story/campaign47a/campaignReceipts.js';
import { queuePhysicsImpulse, queuePhysicsTorqueImpulse } from '../core/physicsAuthority.js';
import { insertDressingRow, dropDressingRow, getDressingRow, markDressingRowPoseDirty } from '../world/dressingTable.js';
// A subroutine of the existing mission owner, not another registered cargo/world owner.
import { furnaceDetail, authoredFurnaceWorksite, furnaceLots, furnaceLotSpec,
  isFurnaceMite, furnaceMiteClearance, newFurnaceCasingRecord, normalizeFurnaceCasing } from './furnaceWorksite.js';
function ownedBody(e, m, slot, allowDead = false) {
  return (allowDead || e?.alive !== false) && e?.type === 'payload'
    && e.data?.persistenceOwner === 'missionFurnaceWorksite' && e.data.furnaceLotVersion === 1
    && e.data.furnaceMissionId === m.id && e.data.furnaceLotSlot === slot;
}

// The lead lot carries the dead hauler's severed bus. This is one dressing row
// riding the real pod, never another collider, towing target or salvage item.
function leadPod(state) {
  const job = state.missions?.active?.find(authoredFurnaceWorksite);
  const lot = job?.params?.furnaceLots?.[0];
  if (!lot || job.params.furnaceLedgerInvalid || lot.slot !== 0 || lot.received || lot.lost) return null;
  const body = state.entities.get(lot.entityId);
  return ownedBody(body, job, 0) && !body._furnaceTaken ? body : null;
}

export function dropFurnaceCable(owner) {
  const cable = owner._furnaceCable;
  if (!cable) return;
  if (getDressingRow(owner.state, cable.row.id) === cable.row) dropDressingRow(owner.state, cable.row.id);
  owner._furnaceCable = null;
}

export function warmFurnaceCable(owner, pod, dx, dz) {
  const { state } = owner;
  const flags = state.story?.flags;
  if (!flags || pod !== leadPod(state)) return false;
  const distance = Math.hypot(dx, dz);
  if (distance <= FURNACE_INTAKE.mouthRadius) return false; // thrown straight through
  let cable = owner._furnaceCable;
  if (cable?.pod !== pod || getDressingRow(state, cable.row.id) !== cable.row) {
    dropFurnaceCable(owner);
    const row = insertDressingRow(state, { type: 'fx', pos: pod.pos, radius: 12,
      homeSectorId: FURNACE_INTAKE.sectorId, data: { placeId: 'alien_growth_false_cable',
        moduleId: 'false_cable', scale: 1.2, strainId: 'charon_grave', siteId: 'closed_refinery', alienEcology: true } });
    cable = owner._furnaceCable = { pod, row, flinchedAt: null };
  }
  // The east bank starts 280 m from the mouth. Heat catches the cable on the
  // way in. One small kick is enough to twist the load without spoiling a throw.
  if (!flags.furnace_cable && distance <= FURNACE_INTAKE.mouthRadius + 150) {
    flags.furnace_cable = 'warm';
    cable.flinchedAt = state.simTime;
    const kick = 4 * pod.mass / distance;
    queuePhysicsImpulse(pod, { x: dx * kick, z: dz * kick, y: 0 });
    queuePhysicsTorqueImpulse(pod, { y: pod.mass * pod.radius * pod.radius * 0.7 });
    owner.bus.emit('comms:popup', { id: 'furnace_cable_flinch', sender: 'CR-FEED', category: 'story',
      ttl: 7, persist: false, text: 'Pod one just kicked. That cable pulled away from the heat. Pulse scan now or let it burn.' });
  }
  if (flags.furnace_cable === 'warm') pod.data.scanLabel = 'CR-FEED 1/3 — moving cable · pulse scan';
  if (flags.furnace_cable === 'scanned') pod.data.scanLabel = 'CR-FEED 1/3 — living filament';
  const lift = cable.flinchedAt == null ? 0 : Math.max(0, 1 - (state.simTime - cable.flinchedAt) / 0.8);
  const flow = filamentCurrent(state, pod, cable.flow ??= {}, false);
  const angle = flow ? Math.atan2(flow.z, flow.x) : (pod.rot || 0) + lift * 1.6;
  const reach = pod.radius * (0.8 + lift * 0.7);
  const x = pod.pos.x + Math.cos(angle) * reach, z = pod.pos.z + Math.sin(angle) * reach;
  const { row } = cable;
  if (row.pos.x !== x || row.pos.z !== z || row.rot !== angle) {
    row.pos.x = x; row.pos.z = z; row.rot = angle;
    markDressingRowPoseDirty(state, row.id);
  }
  return true;
}

// The scanner emits this pulse before building its contact labels. A cached
// contact, a cold cable and a burned lot cannot file a biological observation.
export function scanFurnaceCable(state, pulse) {
  if (state.story?.flags?.furnace_cable !== 'warm' || state.world?.currentSectorId !== FURNACE_INTAKE.sectorId
    || state.mode !== 'flight' || state.ui?.docked || pulse.scannerId !== state.playerId) return false;
  const player = state.entities.get(state.playerId);
  const pod = leadPod(state);
  if (!player?.alive || !pod?.pos || player.occupantGeneration !== pulse.scannerGeneration
    || !(Math.hypot(pod.pos.x - player.pos.x, pod.pos.z - player.pos.z) <= pulse.radius)) return false;
  state.story.flags.furnace_cable = 'scanned';
  pod.data.scanLabel = 'CR-FEED 1/3 — living filament';
  return true;
}
export function snapshotFurnaceWorksite(owner, m) {
  if (!Array.isArray(m?.params?.furnaceLots)) return;
  for (const lot of m.params.furnaceLots) {
    const live = owner.state.entities?.get(lot.entityId);
    if (!ownedBody(live, m, lot.slot) || lot.received || lot.lost) continue;
    lot.pos = { x: live.pos.x, z: live.pos.z };
    lot.sectorId = sectorMembershipAtGlobal(live.pos);
    lot.vel = { x: live.vel?.x || 0, z: live.vel?.z || 0 };
    lot.rot = live.rot || 0; lot.angVel = live.angVel || 0; lot.hull = live.hull;
  }
}
export function retireFurnaceWorksite(owner, m) {
  // Settling a contract releases borrowed targets, not living bodies in another owner's
  // custody. The finite material ledger is retained by the mission aftermath path.
  snapshotFurnaceWorksite(owner, m);
  m.targetEntityIds = [];
  if (m.params?.furnaceWorksiteVersion === 1 && Array.isArray(m.params.furnaceLots)) {
    owner.state.missions.furnaceWorksiteAftermath = { version: 1, missionId: m.id, lots: m.params.furnaceLots,
      ...(m.params.furnaceCasing ? { casing: m.params.furnaceCasing } : {}),
      ...(m.params.furnaceLedgerInvalid ? { invalid: true } : {}) };
  }
}
export function syncFurnaceWorksite(owner, m) {
  if (!authoredFurnaceWorksite(m) && !m._furnaceAftermath) return false;
  const previous = owner.state.missions.furnaceWorksiteAftermath;
  const adopting = authoredFurnaceWorksite(m) && previous;
  const bodiesBySlot = new Map();
  const mites = [];
  // The one entity pass for this sync: adoption rewrite, slot buckets (in entityList
  // order) and mite targets are all collected here, before any lot is handled.
  const scanEntities = () => {
    for (const e of owner.state.entityList || []) {
      if (adopting && e?.data?.persistenceOwner === 'missionFurnaceWorksite' && e.data.furnaceMissionId === previous.missionId) e.data.furnaceMissionId = m.id;
      if (ownedBody(e, m, e?.data?.furnaceLotSlot)) {
        const slot = e.data.furnaceLotSlot;
        const bucket = bodiesBySlot.get(slot);
        if (bucket) bucket.push(e);
        else bodiesBySlot.set(slot, [e]);
      }
      if (isFurnaceMite(e)) mites.push(e.id);
    }
  };
  if (adopting) {
    scanEntities();
    m.params.furnaceLots = previous.lots;
    if (previous.casing) m.params.furnaceCasing = previous.casing;
    if (previous.invalid) m.params.furnaceLedgerInvalid = true;
    let feeds = 0;
    let losses = 0;
    for (const row of previous.lots) {
      if (row.received) feeds++;
      else if (row.lost) losses++;
    }
    m.params.furnaceFeeds = feeds;
    m.params.furnaceLosses = losses;
    delete owner.state.missions.furnaceWorksiteAftermath;
  }
  if (m.params.furnaceLedgerInvalid) {
    if (!m._furnaceInvalidAnnounced) {
      m._furnaceInvalidAnnounced = true;
      owner.bus.emit('toast', { kind: 'warn', ttl: 8, text: 'The saved refinery cargo ledger is invalid. This detail is paused; no replacement cargo or payment was created.' });
    }
    return true;
  }
  if (owner.state.world?.currentSectorId !== m.destSectorId && !Array.isArray(m.params.furnaceLots)) return true;
  if (!adopting) scanEntities();
  for (const lot of furnaceLots(m)) {
    const matches = bodiesBySlot.get(lot.slot) || [];
    const live = matches.find(e => e.id === lot.entityId) || matches[0];
    for (const extra of matches) if (extra !== live) owner.helpers.removeEntity?.(extra.id);
    if (lot.received || lot.lost) {
      if (live) owner.helpers.removeEntity?.(live.id);
      continue;
    }
    if (live) lot.entityId = live.id;
    else {
      lot.sectorId = sectorMembershipAtGlobal(lot.pos);
      if (lot.sectorId !== owner.state.world?.currentSectorId) continue;
      const body = owner.helpers.spawnEntity?.(furnaceLotSpec(m, lot));
      if (body) lot.entityId = body.id;
    }
  }
  snapshotFurnaceWorksite(owner, m);
  if (!authoredFurnaceWorksite(m)) return false; // Legacy active quota/progress is not migrated.
  // These are borrowed ecology references, never mission-tagged combatants. Ecology owns
  // their drive, harvest, death ledger and rematerialization; no generic quarry is spawned.
  m.targetEntityIds = mites;
  const cleared = furnaceMiteClearance(owner.state);
  const prior = m.objectiveProgress;
  m.params.furnaceClearedKeys = cleared;
  m.objectiveProgress = Math.min(m.objectiveTarget, cleared.length);
  if (m.objectiveProgress >= m.objectiveTarget && owner._bookExtrasSatisfied(m)) {
    const index = owner.state.missions.active.indexOf(m);
    if (index >= 0) { prepareFurnaceSettlement(owner, m, 'furnace_then_mites'); owner._completeMission(m, index); }
  } else if (prior !== m.objectiveProgress) {
    owner.bus.emit('mission:updated', { missionId: m.id, objectiveProgress: m.objectiveProgress,
      source: 'refinery_clearance', playerKillCredit: false });
    owner._sayStoryLine?.(`Refinery worksite: ${cleared.length}/4 mite sites clear. Disposal lots: ${m.params.furnaceFeeds || 0}/3.`, 5);
  }
  return true;
}

// One physical worksite, not a mission-history cache. Only this owner writes these slots.
export function normalizeFurnaceAftermath(raw) {
  if (raw?.version === 1 && typeof raw.missionId === 'string' && raw.missionId && raw.invalid === true) return { version: 1, missionId: raw.missionId, invalid: true, lots: [] };
  if (raw?.version !== 1 || typeof raw.missionId !== 'string' || !raw.missionId
    || !Array.isArray(raw.lots) || raw.lots.length !== 3) return null;
  const lots = [];
  for (let slot = 0; slot < 3; slot++) {
    const row = raw.lots[slot];
    if (row?.slot !== slot || !Number.isFinite(row.pos?.x) || !Number.isFinite(row.pos?.z)
      || !Number.isFinite(row.hull) || row.hull < 0 || row.hull > 220
      || (row.received != null && typeof row.received !== 'boolean')
      || (row.lost != null && typeof row.lost !== 'boolean')
      || (row.received === true && row.lost === true)) return null;
    lots.push({ slot, sectorId: sectorMembershipAtGlobal(row.pos), received: row.received === true, lost: row.lost === true || (!row.received && row.hull === 0),
      pos: { x: row.pos.x, z: row.pos.z },
      vel: { x: Number.isFinite(row.vel?.x) ? row.vel.x : 0, z: Number.isFinite(row.vel?.z) ? row.vel.z : 0 },
      rot: Number.isFinite(row.rot) ? row.rot : 0, angVel: Number.isFinite(row.angVel) ? row.angVel : 0,
      hull: row.hull });
  }
  const record = { version: 1, missionId: raw.missionId, lots };
  const casing = normalizeFurnaceCasing(raw.casing);
  if (casing) record.casing = casing;
  return record;
}
function aftermathMission(record) {
  return { id: record.missionId, status: 'active', storyTag: 'campaign47a:b1:infested',
    _furnaceAftermath: true, destSectorId: 'sector_ceres_belt', params: { furnaceFeedsNeeded: 3, furnaceLots: record.lots, furnaceLedgerInvalid: record.invalid === true } };
}
export function snapshotFurnaceAftermath(owner) {
  const record = owner.state.missions.furnaceWorksiteAftermath;
  if (record) snapshotFurnaceWorksite(owner, aftermathMission(record));
}
export function restoreFurnaceAftermath(owner, raw) {
  const record = normalizeFurnaceAftermath(raw);
  if (record) owner.state.missions.furnaceWorksiteAftermath = record;
  else if (raw != null) owner.state.missions.furnaceWorksiteAftermath = { version: 1, missionId: typeof raw.missionId === 'string' && raw.missionId ? raw.missionId : 'invalid_refinery_record', invalid: true, lots: [] };
  else delete owner.state.missions.furnaceWorksiteAftermath;
}
export function materializeFurnaceAftermath(owner, sectorId) {
  const record = owner.state.missions.furnaceWorksiteAftermath;
  if (!record || !sectorId) return;
  // Active retry adopts this singleton first; never materialize two writers for one site.
  const active = owner.state.missions.active?.find(authoredFurnaceWorksite);
  if (active) { syncFurnaceWorksite(owner, active); return; }
  syncFurnaceWorksite(owner, aftermathMission(record));
}
export function recordFurnaceAftermathFact(owner, p, kind) {
  const record = owner.state.missions.furnaceWorksiteAftermath;
  if (!record) return false;
  const e = owner.state.entities?.get(kind === 'received' ? p.entityId : p.id);
  if (!e || (p.entity && p.entity !== e) || (kind === 'lost' && e.alive !== false)) return false;
  const lot = record.lots.find(row => ownedBody(e, { id: record.missionId }, row.slot, true)
    && row.entityId === e.id && !row.received && !row.lost);
  if (!lot || (kind === 'received' && (!e._furnaceTaken || p.missionId !== record.missionId
    || p.lotSlot !== lot.slot || p.sectorId !== 'sector_ceres_belt'))) return false;
  if (kind === 'lost' && e._furnaceTaken) return false;
  lot[kind] = true;
  // The same validated-third-receipt entitlement applies to aftermath leftovers: when the
  // worksite's finite record shows all three lots received, it owes exactly one casing.
  if (kind === 'received' && !record.casing && record.lots.every(row => row.received === true)) {
    record.casing = newFurnaceCasingRecord();
  }
  return true;
}

export function prepareFurnaceSettlement(owner, m, method = 'mites_then_furnace') {
  if (!authoredFurnaceWorksite(m)) return;
  let received = 0;
  let lost = 0;
  for (const row of furnaceLots(m)) {
    if (row.received) received++;
    else if (row.lost) lost++;
  }
  if (received + lost !== 3 || m.objectiveProgress < 4) return;
  const p = m.params;
  p.furnaceFeeds = received; p.furnaceLosses = lost;
  if (received === 3) p.completionMethod = method;
  if (!Number.isFinite(p.furnaceRewardBase)) p.furnaceRewardBase = Math.max(0, Number(m.reward_cr) || 0);
  m.reward_cr = Math.floor(p.furnaceRewardBase * received / 3);
  p.furnaceOutcome = lost === 3 ? 'clearance_only_cargo_lost' : lost ? 'partial_disposal' : 'full_disposal';
  if (lost) m.title = `Refinery cleared — ${received} pods received, ${lost} lost`;
  if (!p.furnaceSettlementAnnounced) {
    p.furnaceSettlementAnnounced = true;
    owner.bus.emit('toast', { kind: lost ? 'warn' : 'success', ttl: 7,
      text: `CR-FEED received ${received}/3 pods. ${lost} destroyed. ${m.reward_cr} cr. Kept: ${furnaceCableLabel(lost)}. Still warm.` });
  }
}
