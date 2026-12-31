// The gate lamp of the staged Foundry's first stage: a loose lamp post beside the gatehouse door. The pilot who
// ropes it, shoots it, bumps it or throws something at it has rung it, and every ship still owed comes at once
// (survivalWave answers). What the pack itself does to it does not count.
//
// foundryLevel stands it up with the stage, and it is a piece of the round's room like the spilled crate: when
// the round is over it stays only until he cannot see it go (foundryLevel.leave), and is just a post. It rings
// once, and only while the round is being fought:
//   foundry:gateRung { stageId, wave, t }

import { pilotJustThrew } from '../combat/haulState.js';
import { readRecentImpulseProvenance } from '../combat/impulseKernel.js';
import { isTumbling } from '../combat/tumbleStatus.js';
import { FOUNDRY_GATEHOUSE, FOUNDRY_GATE_FACE_X } from '../data/foundryHall.js';

/**
 * Drawn as the lane buoy with its amber lamp. Off the doorway's edge, clear of the way out. Hall-local.
 * Loose bodies lie on the floor, and a shot flies over anything much smaller than this.
 */
export const FOUNDRY_GATE_LAMP = Object.freeze({
  id: 'foundry_gate_lamp', kind: 'lamp', propRole: 'gate_lamp', entityType: 'prop', material: 'crate',
  solid: true, dynamic: true, mass: 8, radius: 18,
  x: FOUNDRY_GATE_FACE_X + 24, z: FOUNDRY_GATEHOUSE.z + FOUNDRY_GATEHOUSE.doorHalfWidth + 28,
});
const NAME = 'Gate lamp';
const CUE = 'sfx_core_bell';

/**
 * Has this body been sent off by his shot, his blast or his kick? A ship that carries his mark does not hand it to
 * the lamp when it bumps it: only ships take one over (collisionConsequences).
 */
const marked = (state, body) => readRecentImpulseProvenance(body, state.tick, undefined, true)?.actorId === state.playerId;

/** Did the pilot send this body: is it he, or on his Rope, or thrown or knocked loose by him? */
function his(state, body) {
  if (body.id === state.playerId || pilotJustThrew(state, body)) return true;
  const rope = state.player?.tether;
  if (rope?.active && rope.targetId === body.id) return true;
  // A ship that he has hit and that still flies itself is only passing.
  return (body.type !== 'ship' && body.type !== 'drone' || isTumbling(state, body)) && marked(state, body);
}

/** `room` is survivalArena. */
export function createFoundryGateLamp(room) {
  let lamp = null;
  let life = null;
  let stage = null;
  let touched = false;

  function forget() {
    lamp = stage = null;
    touched = false;
  }

  return {
    forget,

    /** Stand it up for a stage that has one, and let go of the last one. */
    start(next, hall) {
      forget();
      if (!hall || !next?.room.includes('gate_lamp')) return;
      const { x, z } = FOUNDRY_GATE_LAMP;
      const body = room._spawnRoomSolid({ ...FOUNDRY_GATE_LAMP, pos: { x: hall.at.x + x, z: hall.at.z + z } }, `${FOUNDRY_GATE_LAMP.id}:${next.round}`, { clearPilot: false });
      if (body?.id == null) return;
      room._roomIds.push(body.id);
      Object.assign(body.data, { label: NAME, scanLabel: NAME });
      lamp = body;
      life = body.occupantGeneration;
      stage = next;
    },

    /** One contact of this tick (`physics:impact`). */
    noteImpact(aId, bId) {
      if (!lamp || touched || (aId !== lamp.id && bId !== lamp.id)) return;
      const other = room.state.entities.get(aId === lamp.id ? bId : aId);
      if (other && his(room.state, other)) touched = true;
    },

    /** Every tick, before the physics. */
    update(state) {
      if (!lamp) return;
      if (lamp.alive === false || lamp.occupantGeneration !== life) return forget();
      // Before the round is on nobody is owed yet, so a touch then is no ring.
      if (state.run.phase !== 'active') { touched = false; return; }
      const rope = state.player?.tether;
      if (!touched && !(rope?.active && rope.targetId === lamp.id) && !marked(state, lamp)) return;
      const { pos } = lamp, { id: stageId } = stage;
      forget();
      room.bus?.emit?.('audio:cue', { id: CUE, position: { x: pos.x, z: pos.z }, gain: 0.9, rate: 1 });
      room.bus?.emit?.('foundry:gateRung', { stageId, wave: state.run.wave, t: state.simTime });
    },
  };
}
