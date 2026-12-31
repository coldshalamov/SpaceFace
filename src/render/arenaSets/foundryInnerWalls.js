// Shows and hides the staged Foundry's inner walls (their rows: foundryInnerWallRows.js). The simulation owns every
// state. This only draws what it was told, on the tick the frame's bodies are drawn at.
import { foundryInnerWalls } from '../../data/foundryHall.js';
import { FOUNDRY_WALLS } from '../../data/foundryStages.js';
import { createStaticWorldCells } from '../staticWorldCells.js';
import { FOUNDRY_DOOR_STRAPS, foundryInnerWallRows } from './foundryInnerWallRows.js';

const DOOR_Z = FOUNDRY_WALLS.find(wall => wall.id === 'west_freight').z;
const BREAKABLE = new Set(FOUNDRY_WALLS.filter(wall => wall.key).map(wall => wall.id));

/**
 * Drive the three meshes from the simulation's word. `root` carries them all as identity children. `openings`
 * (foundryOpenings.js) is told on the same frame what has gone, and draws it going. `shutter` (foundryShutter.js) draws
 * the Weighbridge's, which has no rows here.
 */
export function createFoundryInnerWalls(root, { steel, lights, spill, openings = null, shutter = null }) {
  const { steelTags, lightTags, glow: { tags: glowTags, lit } } = foundryInnerWallRows();
  const lamps = lights.instanceColor.array;
  lightTags.forEach(({ gain }, i) => { if (gain) for (let k = i * 3; k < i * 3 + 3; k++) lamps[k] *= gain; });
  const cells = createStaticWorldCells(root, [steel, lights]);
  const steelHidden = new Uint8Array(steelTags.length);
  const lightHidden = new Uint8Array(lightTags.length);
  const pieces = foundryInnerWalls();
  const standing = new Uint8Array(pieces.length);
  const spillColor = spill.geometry.attributes.color;
  const snapped = FOUNDRY_DOOR_STRAPS.map(() => false);
  /** Changes the simulation has made that the drawn picture has not reached. */
  const waiting = [];
  let walls = null;
  let warming = false;
  let occupancy = null;

  function shows({ wall, show, strap }) {
    if (!walls) return false;
    if (wall === null) return true;
    const state = walls[wall] ?? 'open';
    if (state === 'open') return false;
    const live = state === 'live';
    switch (show) {
      case 'locked': return !live || !BREAKABLE.has(wall);
      case 'lit': return live;
      case 'held': return !snapped[strap];
      case 'snapped': return snapped[strap];
      case 'snappedLit': return live && snapped[strap];
      default: return true;
    }
  }

  function show() {
    warming = false;
    for (let i = 0; i < steelTags.length; i++) steelHidden[i] = shows(steelTags[i]) ? 0 : 1;
    for (let i = 0; i < lightTags.length; i++) lightHidden[i] = shows(lightTags[i]) ? 0 : 1;
    cells.setHiddenRows(steel, steelHidden);
    cells.setHiddenRows(lights, lightHidden);
    for (const tag of glowTags) {
      const on = shows(tag);
      // Clear is black over the whole deck, not nothing: colour + deck x 1.
      for (let i = tag.first * 4; i < tag.end * 4; i++) spillColor.array[i] = on ? lit[i] : i % 4 === 3 ? 1 : 0;
    }
    spillColor.needsUpdate = true;
    // With every light out it stays mounted and clear, so a gate that wakes in a fight uploads no new buffer.
    spill.visible = walls !== null;
    for (let i = 0; i < pieces.length; i++) {
      const stands = walls !== null && (pieces[i].wallId === null || (walls[pieces[i].wallId] ?? 'open') !== 'open') ? 1 : 0;
      if (stands === standing[i]) continue;
      standing[i] = stands;
      occupancy?.panelChanged(pieces[i], stands === 1);
    }
    if (occupancy?.dirty) occupancy.flush();
  }

  /** The hall has the level's inner walls while any of the level's own walls stands. */
  const staged = states => FOUNDRY_WALLS.some(wall => (states[wall.id] ?? 'open') !== 'open');

  function apply(change) {
    if (!walls) return;
    if (change.left != null) {
      // `left` counts the straps that hold. Where the blow landed says which one went.
      while (snapped.filter(gone => !gone).length > change.left) {
        let best = -1;
        for (let k = 0; k < snapped.length; k++) {
          if (!snapped[k] && (best < 0 || Math.abs(FOUNDRY_DOOR_STRAPS[k] - change.at) < Math.abs(FOUNDRY_DOOR_STRAPS[best] - change.at))) best = k;
        }
        if (best < 0) return;
        snapped[best] = true;
        openings?.snapStrap(best, change.t);
      }
    } else {
      walls[change.wallId] = change.to;
      shutter?.change(change.wallId, change.to, change.t);
      // The stage's own table takes a wall away without a blow: it lies there as if it always had.
      if (change.to === 'open') openings?.openWall(change.wallId, change.how === 'stage' ? null : change.t, change.z);
      if (staged(walls)) return;
      walls = null;
      openings?.set(null);
      shutter?.set(null);
    }
  }

  show();
  return {
    /** The hall as it stands now, from `survivalArena:hallBuilt`: null for a hall with no inner walls. */
    set(states) {
      waiting.length = 0;
      snapped.fill(false);
      walls = states && staged(states) ? { ...states } : null;
      openings?.set(walls);
      shutter?.set(walls);
      show();
    },
    /** A `foundry:wall`. It is drawn when the picture reaches its tick. `hallZ` is the hall's own centre. */
    changeWall(p, hallZ = 0) {
      waiting.push({ t: p.t, wallId: p.wallId, to: p.to, how: p.how, z: p.hitZ == null ? null : p.hitZ - hallZ });
    },
    /** A `foundry:strap`, the same way. */
    snapStrap(p, hallZ) {
      const at = p.hitZ == null ? 0 : p.hitZ - hallZ - DOOR_Z;
      waiting.push({ t: p.t, left: p.left, at });
    },
    /** `drawnNow` is the sim time this frame's bodies are drawn at. True when a wall or strap changed. */
    frame(drawnNow) {
      if (!waiting.length || (Number.isFinite(drawnNow) && waiting[0].t > drawnNow + 1e-6)) return false;
      do apply(waiting.shift());
      while (waiting.length && !(Number.isFinite(drawnNow) && waiting[0].t > drawnNow + 1e-6));
      show();
      return true;
    },
    /** The stored light's grid lands after the hall. Tell it what already stands. */
    bindOccupancy(grid) {
      occupancy = grid;
      for (let i = 0; i < pieces.length; i++) if (standing[i]) occupancy.panelChanged(pieces[i], true);
      if (occupancy.dirty) occupancy.flush();
    },
    /** A null camera is the covered draw behind the loading veil: it takes every buffer once, before a wall is known. */
    publish(camera) {
      if (walls) return cells.publish(camera);
      if (!camera && !warming) {
        cells.setHiddenRows(steel, null);
        cells.setHiddenRows(lights, null);
        return warming = spill.visible = true;
      }
      if (!camera || !warming) return false;
      show();
      return true;
    },
    get walls() { return walls; },
    get strapsHeld() { return snapped.filter(gone => !gone).length; },
  };
}
