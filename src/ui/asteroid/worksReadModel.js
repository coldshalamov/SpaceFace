// Read the published Works board without owning the simulation, input or drawing.
import { DRILL_CONST } from '../../systems/drill.js';
import { contactKind } from '../../systems/siteProduction.js';

const { COLS, ROWS } = DRILL_CONST;

// The worker's begin intent can precede the field. Keep the live reference once
// complete, since both the local drill and the worker mirror update it in place.
export function readWorksDrillSession(drill) {
  if (!drill || drill.active !== true || !Array.isArray(drill.field)
    || drill.field.length !== COLS
    || !drill.field.every(column => Array.isArray(column) && column.length === ROWS)
    || !Number.isInteger(drill.avatar?.col) || !Number.isInteger(drill.avatar?.row)
    || drill.avatar.col < 0 || drill.avatar.col >= COLS
    || drill.avatar.row < 0 || drill.avatar.row >= ROWS) return null;
  return drill;
}

// Reading order matches siteProduction.contactProfile and the renderer's clamp arms.
export const CONTACT_RING = Object.freeze([
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
]);

function seatBlock(tile, avatar, col, row, occupied) {
  if (tile?.type !== 'empty') return 'not-hollow';
  if (tile.structure || occupied) return 'occupied';
  if (avatar?.col === col && avatar.row === row) return 'rover-here';
  return null;
}

// The screen passes the session accepted by its publication gate. Read the cursor
// once after input, including expensive previews only for inspection or a click.
export function readWorksBoard({ drill, site, mode, cursor, selected, siteSys, preview = false, guidedRun = null }) {
  const buildKind = mode === 'build' ? selected?.kind ?? null : null;
  const buildDefId = buildKind === 'machine' ? selected.id : null;
  const tile = cursor && drill.field[cursor.col]?.[cursor.row];
  const machine = cursor && site?.machines?.find(m => m.col === cursor.col && m.row === cursor.row);
  let placement = null;
  if (cursor && (buildDefId || buildKind === 'fill')) {
    const { col, row } = cursor;
    const request = { asteroidId: drill.asteroidId, col, row, preview };
    if (buildDefId) {
      const reason = seatBlock(tile, drill.avatar, col, row, machine);
      placement = reason ? { ok: false, reason } : siteSys?.canInstall({ ...request, defId: buildDefId });
    } else {
      placement = siteSys?.canPackFill?.(request);
    }
  }
  return {
    drill, site, mode, cursor, tile, machine, buildKind, buildDefId, placement, guidedRun,
    canOk: !!placement?.ok,
    showMachineGhost: placement?.reason !== 'occupied' && placement?.reason !== 'rover-here',
  };
}

// Without a selection show geology, including diagonal contacts. A selected
// processor can also sit in an empty hall. The site owner decides eligibility.
export function classifyWorksBuildSeats({ field, avatar, machines = [], defId = null,
  cursor = null, placement, canInstall, cols = COLS, rows = ROWS, byCell = null } = {}) {
  const seats = [];
  const blocked = [];
  const taken = new Set();
  for (const m of machines) taken.add(m.row * cols + m.col);
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const reason = seatBlock(field?.[c]?.[r], avatar, c, r, taken.has(r * cols + c));
      if (reason) {
        if (defId && reason !== 'not-hollow') blocked.push({ c, r, reason });
        continue;
      }
      if (!defId) {
        if (CONTACT_RING.some(([dc, dr]) => contactKind(field?.[c + dc]?.[r + dr]) !== 'empty')) {
          seats.push({ c, r });
        }
        continue;
      }
      const check = placement && cursor?.col === c && cursor.row === r
        ? placement : canInstall?.({ defId, col: c, row: r });
      if (check?.ok) seats.push({ c, r });
      else blocked.push({ c, r, reason: check?.reason || 'blocked' });
    }
  }
  // The renderer retains this table between surveys. Keep the public row
  // lists in scan order for other readers.
  if (byCell) {
    byCell.fill(null);
    for (const seat of seats) byCell[seat.r * cols + seat.c] = seat;
    for (const refusal of blocked) byCell[refusal.r * cols + refusal.c] = refusal;
  }
  return { seats, blocked };
}

// The renderer can keep a recent survey of the surrounding cells only while its
// mark at the cursor still agrees with the current placement.
export function worksSeatsMatchCursor({ buildDefId, cursor, placement }, { seats, blocked, byCell }) {
  if (!buildDefId || !cursor) return true;
  const here = cell => cell.c === cursor.col && cell.r === cursor.row;
  const match = byCell && cursor.col >= 0 && cursor.col < COLS && cursor.row >= 0 && cursor.row < ROWS
    ? byCell[cursor.row * COLS + cursor.col]
    : seats.find(here) || blocked.find(here);
  if (placement?.ok) return !!match && !match.reason;
  if (placement?.reason === 'not-hollow') return !match;
  return match?.reason === (placement?.reason || 'blocked');
}

// Reducing flashes keeps machinery moving while suppressing large-area flashes.
export function worksFlashPresentation({ motionReduce = false, flashReduce = false } = {}) {
  return {
    flashPeak: flashReduce ? 0 : (motionReduce ? 9 : 17),
    vignetteScale: flashReduce ? 0 : (motionReduce ? 0.6 : 1),
    steadyLamps: !!(motionReduce || flashReduce),
  };
}
