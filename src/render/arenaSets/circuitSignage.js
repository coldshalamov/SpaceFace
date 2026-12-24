// Gate and stencil layout shared by the Foundry hall and the open-space arenas.
import { MAX_SMILEY_TAGS, STENCIL_CELL } from './foundryStencils.js';
import { SMILEY_BONE } from '../smileyMark.js';
import { FOUNDRY_ARENA_ID } from '../../data/swarmArenaLayout.js';
import { SPACE_LEVEL_ARENA_IDS, spaceLevelFor } from '../../data/swarmSpaceLevels.js';

/** The circuit in fighting order: a room's number is its place here, from 1. */
const CIRCUIT_ORDER = Object.freeze([FOUNDRY_ARENA_ID, ...SPACE_LEVEL_ARENA_IDS]);

/**
 * The threshold sill a gate's numeral is painted on: a thin runway strip across the opening, from the
 * gate plane into the room, below the flight plane, so hulls cross it and the number reads flat from any
 * approach. The strip itself runs from the gate (`NEAR`) to `FAR` inside it.
 * Where the number sits on the strip depends on which side of the room the gate is on: at a near or side
 * gate it sits at the mouth, while at a far gate (its `dir` pointing away from the chase camera) it sits
 * deeper in, because the ring's bottom segment lies between the camera and the sill and would otherwise
 * cross the painted number — the same camera-aware placement as the Foundry's wall tag.
 */
const THRESHOLD_NEAR_WU = 0;
const THRESHOLD_FAR_WU = 132;
const THRESHOLD_WIDTH = 176;
const THRESHOLD_THICKNESS = 6;
const THRESHOLD_TOP_Y = -14;
const NUMERAL_NEAR_WU = 48;
const NUMERAL_FAR_EXTRA_WU = 52;
const NUMERAL_SIZE = 54;
const TAG_SIZE = 36;
const TAG_HEX = 0xd22f78;
/** Gap between the numeral quad and the crew tag quad beside it, along the sill. */
const TAG_GAP = 14;
/** Screen-up under the chase camera, which never yaws: a flat mark's top points along +z at every gate. */
const SIGNAGE_TOP = Object.freeze({ ux: 0, uz: 1 });
/** A mark stands this far off the face it is painted on, so it never z-fights the steel. */
const MARK_STANDOFF = 1.5;

/** A room's number on the circuit, or 0 for a room that is not on it. */
export function circuitRoomNumber(arenaId) {
  const index = CIRCUIT_ORDER.indexOf(arenaId);
  return index < 0 ? 0 : index + 1;
}

/**
 * The circuit room whose authored gates these are, matched by Jump-Ring id, or null for gates the circuit
 * does not know. The stage hands the kit gate descriptors rather than the level, so this is how a mount
 * learns which room it is dressing.
 */
export function circuitArenaForGates(gates) {
  const ids = new Set((Array.isArray(gates) ? gates : []).map((gate) => gate?.id));
  return SPACE_LEVEL_ARENA_IDS.find((arenaId) =>
    spaceLevelFor(arenaId).gates.some((authored) => ids.has(authored.id))) || null;
}

/**
 * The threshold sill at a gate: the runway strip `plate` (its long axis across the opening, the plate's
 * local +x after `yaw`) and the point on it its numeral is painted (`x`, `z`).
 * Shared by the plate mount and the rows painted on it, so the number and the sill it sits on cannot
 * disagree.
 */
function thresholdForGate(gate) {
  const length = Math.hypot(gate.dir?.x || 0, gate.dir?.z || 0) || 1;
  const dir = { x: (gate.dir?.x || 0) / length, z: (gate.dir?.z || 0) / length };
  const perp = { x: -dir.z, z: dir.x };
  const inward = NUMERAL_NEAR_WU + NUMERAL_FAR_EXTRA_WU * Math.max(0, dir.z);
  const plateMid = (THRESHOLD_NEAR_WU + THRESHOLD_FAR_WU) / 2;
  return {
    x: gate.pos.x + dir.x * inward,
    z: gate.pos.z + dir.z * inward,
    plate: {
      x: gate.pos.x + dir.x * plateMid,
      z: gate.pos.z + dir.z * plateMid,
      y: THRESHOLD_TOP_Y - THRESHOLD_THICKNESS / 2,
      yaw: Math.atan2(-perp.z, perp.x),
    },
    dir,
    perp,
  };
}

/**
 * Kiln's numbers for one room, stage-local. `level` is the room's authored level: `arenaId`, `gates` and
 * `landmarks`. A gate may name the upright face it is stencilled on (`face`, the Foundry gatehouse wall);
 * otherwise its numeral lies flat, top toward screen-up, on the centre of its threshold sill. One gate per
 * room — the first that survives the landmark check — also carries the crews' tag on the same sill beside
 * its numeral, capped by the hall's shared `MAX_SMILEY_TAGS`. Rows are flat (`flat`, with `ux`/`uz` the
 * decal's top) or upright (`wall`), shaped like the hall's own stencils. Deterministic. No row lands on a
 * landmark.
 */
export function circuitSignageRows(level) {
  const rows = [];
  const room = circuitRoomNumber(level?.arenaId);
  const gates = Array.isArray(level?.gates) ? level.gates : [];
  if (!room || gates.length === 0) return rows;
  const landmarks = Array.isArray(level.landmarks) ? level.landmarks : [];
  const onLandmark = (x, z) => landmarks.some((mark) => Math.hypot(x - mark.x, z - mark.z) < (mark.radius || 0));
  let tagsLeft = Math.min(1, MAX_SMILEY_TAGS);
  for (const gate of gates) {
    if (gate.face) {
      const face = gate.face;
      if (onLandmark(face.x, face.z)) continue;
      rows.push({
        kind: 'numeral', wall: true, gateId: gate.id, cell: room, x: face.x, y: face.y,
        z: face.z - MARK_STANDOFF, size: face.size, hex: SMILEY_BONE,
      });
      continue;
    }
    const sill = thresholdForGate(gate);
    if (onLandmark(sill.x, sill.z)) continue;
    const y = THRESHOLD_TOP_Y + MARK_STANDOFF;
    rows.push({
      kind: 'numeral', flat: true, gateId: gate.id, cell: room, x: sill.x, y, z: sill.z,
      size: NUMERAL_SIZE, hex: SMILEY_BONE, ...SIGNAGE_TOP,
    });
    if (tagsLeft > 0) {
      const along = (NUMERAL_SIZE + TAG_SIZE) / 2 + TAG_GAP;
      const tagX = sill.x + sill.perp.x * along;
      const tagZ = sill.z + sill.perp.z * along;
      if (!onLandmark(tagX, tagZ)) {
        tagsLeft--;
        rows.push({
          kind: 'tag', flat: true, gateId: gate.id, cell: STENCIL_CELL.smiley, x: tagX, y, z: tagZ,
          size: TAG_SIZE, hex: TAG_HEX, ...SIGNAGE_TOP,
        });
      }
    }
  }
  return rows;
}

export {
  THRESHOLD_NEAR_WU, THRESHOLD_FAR_WU, THRESHOLD_WIDTH, THRESHOLD_THICKNESS, THRESHOLD_TOP_Y,
  thresholdForGate,
};
