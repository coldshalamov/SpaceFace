import { SHIPPED_WEAPONS } from '../data/weapons.js';
import { COMBAT_DRAW_BEAM as BEAM } from './combatDrawPacket.js';
import { RENDER_GROUP_OVERFLOW } from '../core/renderTable.js';

// Twin-ray thermal batteries publish per-ray post-combat receipts with independent contact
// classes and local seats; keep them out of the single-mount combat beam frame table.
const weaponIds = SHIPPED_WEAPONS.filter((def) => def.id !== 'wpn_incinerator_m').map((def) => def.id);
const weaponKeys = new Map(weaponIds.map((id, index) => [id, index + 1]));
export const ACTIVE_COMBAT_BEAM_CAPACITY = 64;

export function canRepresentCombatBeam(payload) {
  return payload?.continuous === true && weaponKeys.has(payload.weaponId)
    && Number.isSafeInteger(payload.ownerGeneration) && payload.ownerGeneration > 0
    && Number.isSafeInteger(payload.beamBurst) && payload.beamBurst > 0;
}

export function fillCombatBeamRows(state, { beams, beamCapacity }) {
  let count = 0;
  let requested = 0;
  for (const beam of state.combat?.beams ?? []) {
    const key = weaponKeys.get(beam.weaponId);
    if (!key || !Number.isSafeInteger(beam.sourceLife) || beam.sourceLife < 1
        || !Number.isSafeInteger(beam.beamBurst) || beam.beamBurst < 1) continue;
    // Count every representable beam (the projectile writer's precedent): the return
    // value is the true requested total, so saved maxima can size a candidate past
    // the cap instead of stalling at cap + 1 forever.
    requested++;
    if (count >= beamCapacity) continue;
    const offset = count++ * BEAM.STRIDE;
    beams[offset + BEAM.OWNER_ID] = beam.ownerId;
    beams[offset + BEAM.OWNER_GENERATION] = beam.sourceLife;
    const mount = typeof beam.beamKey === 'string' ? beam.beamKey.slice(beam.beamKey.lastIndexOf(':') + 1) : '';
    beams[offset + BEAM.MOUNT_SLOT] = mount ? Number(mount) : 0;
    beams[offset + BEAM.WEAPON_KEY] = key;
    beams[offset + BEAM.FROM_X] = beam.from.x;
    beams[offset + BEAM.FROM_Y] = beam.from.y ?? 0.35;
    beams[offset + BEAM.FROM_Z] = beam.from.z;
    beams[offset + BEAM.TO_X] = beam.to.x;
    beams[offset + BEAM.TO_Y] = beam.to.y ?? 0.35;
    beams[offset + BEAM.TO_Z] = beam.to.z;
    beams[offset + BEAM.DIR] = Math.atan2(beam.to.z - beam.from.z, beam.to.x - beam.from.x);
    beams[offset + BEAM.BURST] = beam.beamBurst;
  }
  return requested;
}

export function createCombatBeamDrawView() {
  const byKey = new Map();
  const active = [];
  const spare = [];
  let epoch = 0;
  let sequence = 0;
  let tick = -1;

  function clear() {
    for (const beam of active) spare.push(beam);
    active.length = 0;
    byKey.clear();
    epoch = sequence = 0;
    tick = -1;
  }

  function validate(frame) {
    for (let at = 0; at < frame.beamCount * BEAM.STRIDE; at += BEAM.STRIDE) {
      if (!weaponIds[frame.beams[at + BEAM.WEAPON_KEY] - 1]) return false;
    }
    return true;
  }

  function apply(frame) {
    if (frame.epoch < epoch || (frame.epoch === epoch && frame.sequence <= sequence)) return false;
    if (frame.epoch !== epoch) clear();
    active.length = 0;
    for (let at = 0; at < frame.beamCount * BEAM.STRIDE; at += BEAM.STRIDE) {
      const rows = frame.beams;
      const ownerId = rows[at + BEAM.OWNER_ID];
      const hardpointIdx = rows[at + BEAM.MOUNT_SLOT];
      const beamKey = `${ownerId}:${hardpointIdx}`;
      let beam = byKey.get(beamKey);
      if (!beam) {
        beam = spare.pop() ?? { from: {}, to: {}, continuous: true, presentationCommitted: true };
        byKey.set(beamKey, beam);
      }
      beam.beamKey = beamKey;
      beam.ownerId = ownerId;
      beam.ownerGeneration = rows[at + BEAM.OWNER_GENERATION];
      beam.beamBurst = rows[at + BEAM.BURST];
      beam.weaponId = weaponIds[rows[at + BEAM.WEAPON_KEY] - 1];
      beam.hardpointIdx = hardpointIdx;
      beam.dir = rows[at + BEAM.DIR];
      beam.from.x = rows[at + BEAM.FROM_X];
      beam.from.y = rows[at + BEAM.FROM_Y];
      beam.from.z = rows[at + BEAM.FROM_Z];
      beam.to.x = rows[at + BEAM.TO_X];
      beam.to.y = rows[at + BEAM.TO_Y];
      beam.to.z = rows[at + BEAM.TO_Z];
      beam.origin = beam.from;
      beam.sequence = frame.sequence;
      beam.tick = frame.coverageTick;
      active.push(beam);
    }
    for (const [key, beam] of byKey) {
      if (beam.sequence === frame.sequence) continue;
      byKey.delete(key);
      spare.push(beam);
    }
    epoch = frame.epoch;
    sequence = frame.sequence;
    tick = frame.coverageTick;
    return true;
  }

  const tableFrame = { epoch: 0, sequence: 0, coverageTick: 0, beamCount: 0, beams: null };

  /** Take one render-table slot's beam group (the poses' own tick). A dropped group is held, not emptied. */
  function applyTable(slot) {
    if (!slot || slot.valid !== true || (slot.groupOverflow & RENDER_GROUP_OVERFLOW.BEAMS)) return false;
    if (slot.epoch < epoch || (slot.epoch === epoch && slot.publish <= sequence)) return false;
    tableFrame.epoch = slot.epoch;
    tableFrame.sequence = slot.publish;
    tableFrame.coverageTick = slot.tick;
    tableFrame.beamCount = slot.beamCount;
    tableFrame.beams = slot.beams;
    return validate(tableFrame) && apply(tableFrame);
  }

  return {
    beams: active, validate, apply, applyTable, clear,
    get epoch() { return epoch; },
    get sequence() { return sequence; },
    get tick() { return tick; },
  };
}
