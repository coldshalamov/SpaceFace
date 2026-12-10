// Drill helpers for the live 3D asteroid dig (src/ui/asteroid/*): cargo and tier copy,
// the input controller, particle bursts, and the gas-shake curve. The old 2D drill
// screen that used to live here is deleted; mining opens the 3D asteroid works.
import {
  drillTierReqForOre,
  drillEnergyLimitCopy,
  drillHeatLimitCopy,
} from '../../systems/drill.js';
import { BEAMS, ORES } from '../../data/mining.js';
import { commodityDisplayName } from '../commodityNames.js';
import { MODULES } from '../../data/modules.js';
import { COMMODITY_BY_ID } from '../../data/commodities.js';
import { formatBindingCode, resolveActionCodes } from '../../data/inputBindingLabels.js';

/** A full hold leaves the unpaid units in the vein. The screen must not call that waste. */
export const DRILL_CARGO_FULL_BANNER =
  'CARGO HOLDS FULL â€” the ore you could not take is still in that vein. Retract the rig to offload.';

export function drillCargoFullActivity(name) {
  const ore = name || 'That';
  return `${ore} vein held â€” cargo full, ore still in the vein`;
}

export function drillCargoFullAnnouncement(name) {
  const ore = name || 'That';
  return `Cargo holds full. ${ore} ore is still in that vein.`;
}

const DRILL_ORE_IDS = new Set(ORES.map((ore) => ore.id));

function miningHeadForTier(tier) {
  const beam = BEAMS.find((row) => row.tier === tier);
  const mod = MODULES.find((row) => row.slotType === 'mining' && row.tier === tier);
  if (!beam || !mod) return null;
  return mod;
}

/**
 * The published mining head this ore is asking for.
 * Row is ignored: depth never renames the head. A tile's own tierReq is not an input.
 * The starter head (requirement 1) and an id absent from ORES name nothing.
 */
export function drillTierBlockLabel(oreId, _row) {
  if (!DRILL_ORE_IDS.has(oreId)) return '';
  const req = drillTierReqForOre(oreId);
  if (!(req > 1)) return '';
  const head = miningHeadForTier(req);
  return head ? head.name : '';
}

/** Tier-refusal copy. Names the published head instead of the simulator warning. */
export function drillTierWarnCopy(oreId, row) {
  const label = drillTierBlockLabel(oreId, row);
  return label ? `Needs ${label}` : '';
}

/** Equipped-head readout, including the starter. An unknown tier names nothing. */
export function drillFittedHeadName(tier) {
  const head = miningHeadForTier(Number(tier));
  return head ? head.name : '';
}

/** Cargo-grant floater. Zero or a refused bite is not a successful haul. */
export function drillYieldGrantCopy(qty, name) {
  const n = Math.floor(Number(qty) || 0);
  if (!(n > 0)) return '';
  return `+${n} ${name || 'ore'} extracted`;
}

function commitmentVeinLine(prefix, vein, commitment) {
  const name = commodityName(vein.ore);
  if (vein.blocked) {
    const head = drillTierBlockLabel(vein.ore, vein.row);
    return head ? `${prefix}: ${name}. Blocked â€” needs ${head}.` : `${prefix}: ${name}. Blocked.`;
  }
  if (commitment.depleted) return `${prefix}: ${name}. Played out â€” no cargo.`;
  if (commitment.cargoBlocked) return `${prefix}: ${name}. Holds are full.`;
  const holds = Math.max(0, Math.floor(Number(vein.yieldU) || 0));
  return holds > 0 ? `${prefix}: ${name}, ${holds} units.` : `${prefix}: ${name}. The vein holds nothing.`;
}

function sameCommitmentCell(a, b) {
  return !!a && !!b && a.col === b.col && a.row === b.row;
}

/**
 * Player-facing next commitment. Names only known ore, a gas tell, a blocked head, and the
 * cleared walk home. Unscanned ore ids never reach this string.
 */
export function formatDrillCommitment(commitment) {
  if (!commitment) return '';
  const lines = [];
  if (commitment.limit === 'heat' || commitment.limit === 'both') lines.push(drillHeatLimitCopy());
  if (commitment.limit === 'energy' || commitment.limit === 'both') lines.push(drillEnergyLimitCopy());
  const facing = commitment.facing;
  if (facing) {
    if (facing.evidence === 'unrevealed') {
      lines.push('Unrevealed ahead. No yield promised.');
    } else if (facing.evidence === 'suspected-gas') {
      lines.push('Suspected gas ahead. It pays no cargo.');
    } else if (facing.evidence === 'boundary') {
      lines.push('Asteroid boundary.');
    } else if (facing.evidence === 'open') {
      lines.push('Open tunnel ahead.');
    } else if (facing.evidence === 'known' && facing.ore) {
      const name = commodityName(facing.ore);
      if (facing.blocked) {
        const head = drillTierBlockLabel(facing.ore, facing.row);
        lines.push(head ? `Known ore ${name}. Blocked â€” needs ${head}.` : `Known ore ${name}. Blocked.`);
      } else if (commitment.depleted) {
        lines.push(`Known ore ${name}. This rock is played out â€” boring grants no cargo.`);
      } else if (commitment.cargoBlocked) {
        lines.push(`Known ore ${name}. Holds are full â€” a tap takes nothing.`);
      } else if (commitment.limit) {
        lines.push(`Known ore ${name}. The bore waits on the rig.`);
      } else {
        const holds = Math.max(0, Math.floor(Number(facing.yieldU) || 0));
        lines.push(holds > 0
          ? `Known ore ${name}. Next bore can pay ${holds} units.`
          : `Known ore ${name}. The vein holds nothing.`);
      }
    } else if (facing.evidence === 'known' && facing.type === 'gas') {
      lines.push('Known gas ahead. It pays no cargo.');
    } else if (facing.evidence === 'known') {
      lines.push('Known rock ahead. It pays no cargo.');
    }
  }
  if (commitment.nearby && !sameCommitmentCell(commitment.nearby, facing)) {
    lines.push(commitmentVeinLine('Nearby known vein', commitment.nearby, commitment));
  }
  if (commitment.deeper
    && !sameCommitmentCell(commitment.deeper, facing)
    && !sameCommitmentCell(commitment.deeper, commitment.nearby)) {
    lines.push(commitmentVeinLine('Deeper known vein', commitment.deeper, commitment));
  }
  const tells = Array.isArray(commitment.suspectedGas) ? commitment.suspectedGas.length : 0;
  if (tells > 0) lines.push(`Suspected gas beside the tunnel (${tells}).`);
  const back = Array.isArray(commitment.returnPath) ? commitment.returnPath.length : 0;
  if (back > 1) lines.push(`Way back: ${back} cleared cells to the shaft.`);
  return lines.join(' ');
}

function bindingCodes(state, action) {
  return resolveActionCodes(state, action);
}

function codeLabel(code) {
  return formatBindingCode(code) || 'UNBOUND';
}

export function resolveDrillControlMap(state) {
  const unique = (...lists) => [...new Set(lists.flat().filter(Boolean))];
  const left = unique(bindingCodes(state, 'yawLeft'), bindingCodes(state, 'strafeLeft'));
  const right = unique(bindingCodes(state, 'yawRight'), bindingCodes(state, 'strafeRight'));
  const up = bindingCodes(state, 'forward');
  const down = bindingCodes(state, 'reverse');
  const movement = unique(up, left, down, right);
  const scanBindings = bindingCodes(state, 'scanPulse');
  const custom = state.settings?.controls?.bindings;
  // Flight's survey lives on the context wheel. Keep the dedicated key inside the mine,
  // while a pilot's explicit remap, unbind, or rover movement assignment takes precedence.
  const scan = scanBindings.length === 0 && !Object.hasOwn(custom || {}, 'scanPulse')
    && !movement.includes('KeyC') ? ['KeyC'] : scanBindings;
  return {
    left, right, up, down, scan,
    movementLabel: movement.map(codeLabel).join(' / ') || 'UNBOUND',
    scanLabel: scan.map(codeLabel).join(' / ') || 'UNBOUND',
  };
}

const DRILL_INPUT_STEP_S = 1 / 60;
// Catch up through ordinary 10â€“20 FPS dips, but never more than 100 ms in one render frame.
// A render frame may cross at most one cell, so a hitch cannot turn a held key into a burst.
const DRILL_INPUT_MAX_FRAME_S = 0.1;
const DIRECTION_VECTORS = Object.freeze({
  left: Object.freeze({ dc: -1, dr: 0 }),
  right: Object.freeze({ dc: 1, dr: 0 }),
  up: Object.freeze({ dc: 0, dr: -1 }),
  down: Object.freeze({ dc: 0, dr: 1 }),
});

export const DRILL_GAS_SHAKE_DURATION_S = 0.42;
export const DRILL_GAS_SHAKE_MAX_PX = 8;

// Deterministic trauma curve for gas impacts on the rig.
export function drillGasShakeOffset(remainingS, elapsedS, reducedMotion = false) {
  const trauma = Math.max(0, Math.min(1, (Number(remainingS) || 0) / DRILL_GAS_SHAKE_DURATION_S));
  const amplitude = DRILL_GAS_SHAKE_MAX_PX * trauma * trauma * (reducedMotion ? 0.25 : 1);
  const phase = Math.max(0, Number(elapsedS) || 0);
  return {
    x: Math.sin(phase * 71 + 0.8) * amplitude,
    y: Math.cos(phase * 89 + 0.35) * amplitude * 0.72,
  };
}

/**
 * Convert physical held keys into bounded, fixed-step drill commands.
 *
 * Browser key auto-repeat is NOT the movement clock â€” the drill clock is (design law Â§11.7). This
 * controller deliberately owns no cadence of its own: keydown is one tap, delivered as a single
 * impulse step that seats exactly one cell or lands one bore bite, and every beat after that is
 * paced by drill.js (MOVE_HOLD_DELAY_S on the seat, MOVE_CRUISE_INTERVAL_S on the cruise). What it
 * does own is bounded fixed-step catch-up â€” at most one cell boundary per rendered frame, so a
 * delayed frame can never race the rover several cells into a hidden hazard â€” and the one fact the
 * sim cannot know: whether an intent still waiting on the beat clock is the tap the player already
 * paid for (which must survive keyup) or a cruise step (which release must cancel).
 */
export function createDrillInputController({ drillSys, getState }) {
  const held = { left: false, right: false, up: false, down: false };
  let activeDirection = null;
  let intent = null;
  let accumulator = 0;
  let blockedUntilRelease = false;
  // A worker-lane tick is accepted before its state reply reaches this mirror. Keep the intent
  // until the relevant published drill facts change; sessionElapsed is deliberately excluded,
  // since idle UI-clock commands also advance it.
  let pendingMirrorReceipt = null;
  // True while this press still owes the player the one cell it promised. Cleared the moment that
  // cell lands â€” so it can never be confused with a cruise intent, which release must cancel.
  let seatOwed = false;

  function clearCommand() {
    held.left = held.right = held.up = held.down = false;
    intent = null;
  }

  function armIntent(direction, cruise = false) {
    const vector = DIRECTION_VECTORS[direction];
    const d = getState();
    if (!vector || !d?.active || !d.avatar || blockedUntilRelease) return false;
    clearCommand();
    const target = {
      direction,
      col: d.avatar.col + vector.dc,
      row: d.avatar.row + vector.dr,
    };
    intent = { target, options: { target, cruise } };
    held[direction] = true;
    return true;
  }

  function settleIntent() {
    const d = getState();
    if (!intent || !d?.avatar) return null;
    const { col, row } = intent.target;
    const reached = d.avatar.col === col && d.avatar.row === row;
    const targetTile = d.field?.[col]?.[row];
    const rejectedSolid = targetTile?.type !== 'empty'
      && !d.avatar.isDrilling
      && !d.avatar.drillTarget;
    if (reached) {
      clearCommand();
      return 'reached';
    }
    if (!targetTile || rejectedSolid || d.avatar.drillBlocked || !d.active) {
      clearCommand();
      blockedUntilRelease = true;
      return 'blocked';
    }
    return null;
  }

  function intentReceipt() {
    if (!intent) return null;
    const d = getState();
    const avatar = d?.avatar;
    const { col, row } = intent.target;
    const tile = d?.field?.[col]?.[row];
    return {
      active: !!d?.active,
      asteroidId: d?.asteroidId ?? null,
      asteroidGeneration: d?.asteroidGeneration ?? null,
      fieldId: d?.fieldId ?? null,
      col: avatar?.col ?? null,
      row: avatar?.row ?? null,
      isDrilling: !!avatar?.isDrilling,
      drillTargetCol: avatar?.drillTarget?.col ?? null,
      drillTargetRow: avatar?.drillTarget?.row ?? null,
      drillBlocked: !!avatar?.drillBlocked,
      tileType: tile?.type ?? null,
      tileHp: tile?.hp ?? null,
      tileHasStructure: !!tile?.structure,
    };
  }

  function sameIntentReceipt(a, b) {
    return !!a && !!b
      && a.active === b.active
      && a.asteroidId === b.asteroidId
      && a.asteroidGeneration === b.asteroidGeneration
      && a.fieldId === b.fieldId
      && a.col === b.col
      && a.row === b.row
      && a.isDrilling === b.isDrilling
      && a.drillTargetCol === b.drillTargetCol
      && a.drillTargetRow === b.drillTargetRow
      && a.drillBlocked === b.drillBlocked
      && a.tileType === b.tileType
      && a.tileHp === b.tileHp
      && a.tileHasStructure === b.tileHasStructure;
  }

  function step(dt, allowArm = true, impulse = false) {
    if (pendingMirrorReceipt) {
      const currentReceipt = intentReceipt();
      if (!sameIntentReceipt(currentReceipt, pendingMirrorReceipt)) {
        pendingMirrorReceipt = null;
        settleIntent();
      }
    }
    if (!intent && activeDirection && allowArm && !blockedUntilRelease) armIntent(activeDirection, true);
    const before = getState()?.avatar;
    const beforeCol = before?.col;
    const beforeRow = before?.row;
    const options = impulse ? { ...intent?.options, impulse: true } : intent?.options;
    const queued = drillSys.tickInput(held, dt, options);
    if (queued === true) pendingMirrorReceipt = intentReceipt();
    else settleIntent();
    const after = getState()?.avatar;
    return !!after && (after.col !== beforeCol || after.row !== beforeRow);
  }

  /** True when the cell at `at` is a hollow the rover could actually be seated into. */
  function isEmptyFace(at) {
    const d = getState();
    const column = at && d && d.field ? d.field[at.col] : null;
    const tile = column ? column[at.row] : null;
    return !!tile && tile.type === 'empty' && !tile.structure;
  }

  // A seat the player already paid for outlives the key. A tap can land while the previous beat
  // is still running down, and swallowing it is exactly what reads as an unresponsive rig â€” so the
  // tap's own uncommitted intent stays latched through keyup and lands on its own beat. Only that
  // one owed seat qualifies: releasing always stops a bore, and always stops a cruise.
  function seatPending() {
    return !!intent && seatOwed && isEmptyFace(intent.target);
  }

  return {
    held,
    press(direction) {
      const d = getState();
      if (!DIRECTION_VECTORS[direction] || !d?.active || !d.avatar) return false;
      activeDirection = direction;
      blockedUntilRelease = false;
      accumulator = 0;
      seatOwed = true;
      armIntent(direction);
      // The press IS the tap: one impulse step seats exactly one cell, or lands one bore bite on
      // the rock ahead. Nothing further happens until the hold outlasts MOVE_HOLD_DELAY_S, so a
      // keydown can never disappear between animation frames and can never chain by itself.
      if (step(DRILL_INPUT_STEP_S, false, true)) seatOwed = false;
      // The seat is only owed while an empty face is still waiting on the beat clock. A bore, a
      // refusal, or a cell that already landed settles the debt here.
      if (!intent || !isEmptyFace(intent.target)) seatOwed = false;
      return true;
    },
    release(direction) {
      if (direction !== activeDirection) return false;
      activeDirection = null;
      blockedUntilRelease = false;
      accumulator = 0;
      pendingMirrorReceipt = null;
      // Release stops the chain at the current cell. A seat still waiting on the beat clock is not
      // a chain â€” it is the tap itself â€” so it stays latched and completes.
      if (!seatPending()) clearCommand();
      // Retire drilling state immediately instead of waiting for the next animation frame.
      drillSys?.tickInput?.(held, 0, intent?.options);
      return true;
    },
    tick(frameDt) {
      const bounded = Math.max(0, Math.min(DRILL_INPUT_MAX_FRAME_S, Number(frameDt) || 0));
      accumulator += bounded;
      let crossedCell = false;
      while (accumulator >= DRILL_INPUT_STEP_S) {
        // The chain is paced entirely by the drill clock: the seat stamped MOVE_HOLD_DELAY_S, so
        // re-arming here every step still cannot produce a second cell before the delay is up, and
        // every cell after that lands on the cruise beat. One cell boundary per rendered frame.
        if (step(DRILL_INPUT_STEP_S, !crossedCell)) {
          crossedCell = true;
          seatOwed = false; // the promised cell landed; anything after it is a cruise
        }
        accumulator -= DRILL_INPUT_STEP_S;
      }
      return !!intent || (!!activeDirection && !blockedUntilRelease);
    },
    cancel() {
      accumulator = 0;
      activeDirection = null;
      blockedUntilRelease = false;
      seatOwed = false;
      pendingMirrorReceipt = null;
      clearCommand();
      // Opening guidance/drawers can cancel before the drill owner has mounted. Retire the
      // local intent even then; an absent owner has no held drilling state to release.
      drillSys?.tickInput?.(held, 0);
    },
    hasActiveIntent() { return !!intent || (!!activeDirection && !blockedUntilRelease); },
    /** True while an uncommitted intent is the tap's own promised cell (survives keyup). */
    hasOwedSeat() { return seatPending(); },
    target() { return intent ? { ...intent.target } : null; },
  };
}

/** Spawn a burst of state-driven particles (sparks / debris / steam). Pure helper for tests. */
export function spawnParticleBurst(into, opts) {
  const {
    x, y, count = 6, color = '#4fbf8f', life = 0.35, size = 2,
    speed = 40, gravity = 0, kind = 'spark', vx0 = 0, vy0 = 0, cone = Math.PI * 2, angle = 0,
  } = opts || {};
  const out = into || [];
  for (let i = 0; i < count; i++) {
    const a = angle + (Math.random() - 0.5) * cone;
    const sp = speed * (0.35 + Math.random() * 0.75);
    const maxLife = life * (0.55 + Math.random() * 0.55);
    out.push({
      x: x + (Math.random() - 0.5) * 4,
      y: y + (Math.random() - 0.5) * 4,
      vx: vx0 + Math.cos(a) * sp,
      vy: vy0 + Math.sin(a) * sp,
      color,
      size: size * (0.6 + Math.random() * 0.9),
      life: maxLife,
      maxLife,
      gravity,
      kind,
      isSteam: kind === 'steam',
      isDust: kind === 'dust',
      isRing: kind === 'ring',
      isFloater: kind === 'floater',
      text: opts?.text || null,
    });
  }
  return out;
}

/** Advance particle simulation one frame. Returns the same array, compacted in place. */
export function stepParticles(particles, dt) {
  let w = 0; // write index
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.gravity) p.vy += p.gravity * dt;
    if (p.kind === 'ring') p.size += 80 * dt;
    if (p.isFloater) p.vy -= 12 * dt;
    p.life -= dt;
    if (p.life > 0) {
      if (w !== i) particles[w] = p;
      w++;
    }
  }
  particles.length = w; // drop dead particles without allocating a new array
  return particles;
}

function commodityName(id) {
  const commodity = COMMODITY_BY_ID.get(id);
  return (commodity && commodity.name) || (id ? commodityDisplayName(id) : 'Ore');
}
