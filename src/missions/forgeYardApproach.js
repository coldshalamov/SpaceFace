import { QUIET_BERTH_TYPE, SPLIT_MANIFEST_TUNING } from '../data/yardContracts.js';

// A virtual NPC job brings its own ship back on return. The world record
// remembers the job and mission, but doesn't carry the yard's scanner labels.
export function restoreYardTug(owner, mission) {
  const key = `yard-tug:${mission.id}`;
  for (const id of mission.targetEntityIds) {
    const ship = owner.state.entities.get(id);
    const d = ship?.data;
    if (ship?.type !== 'ship' || ship.alive === false || d?.worldRecordId !== key
      || d.jobId !== `job:${key}` || d.missionId !== mission.id || d.trafficRole !== 'tug'
      || d.yardWorkOf != null) continue;
    d.yardWorkOf = String(mission.id);
    d.yardSlotKey = 'tug';
    d.missionTargetSlot = 1;
    d.scanLabel = 'YARD TUG';
    return;
  }
}

function towedLot({ state }, mission) {
  const line = state.player?.tether;
  if (!line?.active) return null;
  const body = state.entities.get(line.targetId);
  if (!body?.alive || body.data?.yardWorkOf !== String(mission.id)
    || !mission.targetEntityIds?.includes(body.id)) return null;
  const slot = body.data.yardSlotKey;
  if (mission.type === QUIET_BERTH_TYPE) return slot === 'lighter' ? body : null;
  return slot === 'urgent' || slot === 'heavy' ? body : null;
}

// A line changes guidance only. The ordinary yard driver still judges the
// load's position, its remaining goods and the actual time of arrival.
export function yardDeliveryFocus(owner, mission) {
  const body = towedLot(owner, mission);
  if (!body) return null;
  if (body.data.yardSlotKey === 'lighter') {
    const pos = owner._yardBerthPos(mission);
    return pos && { id: null, pos, reason: 'Pull the lighter along the apron into the berth ring' };
  }
  const sink = owner._yardSinkPos(mission);
  if (!sink) return null;
  // Aim the pilot short of the dock face, leaving a ship length of braking
  // room plus a 100-unit tow inside the receiving ring.
  const x = body.pos.x - sink.x, z = body.pos.z - sink.z;
  const scale = (SPLIT_MANIFEST_TUNING.dockRange - 125) / Math.max(1, Math.hypot(x, z));
  return {
    id: null,
    pos: { x: sink.x + x * scale, z: sink.z + z * scale },
    reason: body.data.yardSlotKey === 'urgent'
      ? 'Bring the medical net inside the yard ring before it warms'
      : 'Brake early and bring the heavy net inside the yard ring',
  };
}

// Compare the tracked marker with the actual tow, including on Continue.
// Leave unrelated player plots and other missions in sole control of their nav.
export function refreshYardTow(owner, mission) {
  const waypoint = owner.state.nav?.waypoint;
  if (waypoint?.kind !== 'mission' || waypoint.missionId !== mission.id
    || owner.state.ui?.trackedMissionId !== mission.id) return;
  const aimedAtDrop = waypoint.stationId == null && waypoint.targetEntityId == null;
  if (aimedAtDrop !== !!towedLot(owner, mission)) owner._refreshTrackedMissionNav(mission);
}
