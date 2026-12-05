// Gunnery — the player-facing lead-aim façade (BP-02 combat ceiling).
//
// This module exists so the flight HUD can draw a **lead pip** (where to point your nose so a shot
// fired now intercepts a moving target) using the EXACT SAME ballistic solver the sim fire path uses.
// It is a thin, PURE, side-effect-free wrapper over `solveLeadAngle` (exported from systems/weapons.js)
// — never a second solver. A second lead solver is how a pip starts lying: the sim leads one way, the
// pip points another. One model, imported here.
//
// This file must never mutate state or draw RNG. It runs only for the local player's HUD (Tier A —
// render/UI), so it needs no determinism guard. Sim call sites keep calling weapons._leadAngle; they
// do not import this.
import { solveLeadAngle } from '../combat/leadAngle.js';
import { WEAPONS } from '../data/weapons.js';
import { combatFlag } from '../data/featureFlags.js';
import { isHostileToPlayer as defaultIsHostileToPlayer } from '../core/scannerReadModel.js';

const LEAD_PIP_MIN_SEP_PX = 7;
const LEAD_PIP_ON_SOLUTION_RAD = 0.05;

const WPN = new Map(WEAPONS.map((w) => [w.id, w]));
const DEFAULT_PROJ_SPEED = 360; // fallback matching weapons._playerProjSpeed

// The lead solver reads `pos`/`vel` synchronously and retains neither, so one module scratch
// replaces the two literals `leadSolution` used to build per call — it runs from the HUD every
// frame while a lead target is held. The RETURNED solution stays a fresh object: the HUD keeps it
// for the frame, and a shared result would let a second caller overwrite the first's pip.
const _leadTargetScratch = { pos: null, vel: { x: 0, z: 0 } };
// A target with no velocity at all still needs a zero to read — one frozen literal, not a
// per-call one.
const _zeroVel = Object.freeze({ x: 0, z: 0 });

// A pip describes straight-flight gunfire. Seekers steer toward a lock and deployed ordnance
// has its own placement, so neither can lend its speed to a gun later in the fitting order.
function ballisticMountSpeed(mount) {
  if (!mount) return null;
  const def = WPN.get(mount.defId || mount.id);
  const tracking = mount.tracking ?? def?.tracking;
  if (tracking === 'homing' || tracking === 'deploy' || tracking === 'hitscan'
    || (mount.continuous ?? def?.continuous) === true) return null;
  const speed = mount.projSpeed ?? def?.projSpeed;
  return Number.isFinite(speed) && speed > 0 ? speed : null;
}

// Representative projectile speed of a ship's primary straight-flight gun.
export function primaryProjSpeed(entity) {
  const ws = entity && entity.data && entity.data.weapons;
  if (Array.isArray(ws)) {
    for (const w of ws) {
      const sp = ballisticMountSpeed(w);
      if (sp != null) return sp;
    }
  }
  return DEFAULT_PROJ_SPEED;
}

// True if `entity` carries any projectile (non-beam) weapon worth showing a lead pip for.
export function hasBallisticWeapon(entity) {
  const ws = entity && entity.data && entity.data.weapons;
  if (!Array.isArray(ws)) return false;
  for (const w of ws) {
    if (ballisticMountSpeed(w) != null) return true;
  }
  return false;
}

// World-space lead solution for a shooter firing at a moving target.
// Returns { valid, angle, x, z, dist } where (x,z) is a point along the lead direction at the target's
// current range — the HUD places the pip there and the player aligns their nose to it. `valid` is false
// when inputs are missing or the target is effectively co-located (no meaningful lead).
export function leadSolution(shooter, target, projSpeed) {
  if (!shooter || !shooter.pos || !shooter.vel || !target || !target.pos) {
    return { valid: false, angle: 0, x: 0, z: 0, dist: 0 };
  }
  const tvel = target.vel || _zeroVel;
  const tgt = _leadTargetScratch;
  tgt.pos = target.pos;
  tgt.vel.x = tvel.x || 0;
  tgt.vel.z = tvel.z || 0;
  const speed = Number.isFinite(projSpeed) && projSpeed > 0 ? projSpeed : primaryProjSpeed(shooter);
  const angle = solveLeadAngle(shooter, tgt, speed);
  const dx = target.pos.x - shooter.pos.x;
  const dz = target.pos.z - shooter.pos.z;
  const dist = Math.hypot(dx, dz);
  if (!(dist > 1e-3)) return { valid: false, angle, x: target.pos.x, z: target.pos.z, dist: 0 };
  // Place the pip along the lead direction at the target's current range (classic offset-ahead pip).
  return {
    valid: true,
    angle,
    x: shooter.pos.x + Math.cos(angle) * dist,
    z: shooter.pos.z + Math.sin(angle) * dist,
    dist,
  };
}

// Whether the current ballistic model matches what the pip assumes. With momentum-inheritance OFF
// (this wave), bullets are aim-true lateral-compensated and solveLeadAngle is exactly correct. If the
// flag is ever enabled the pip would need a matching model; expose the state so the HUD can decide.
export function leadModelIsExact() {
  return !combatFlag('momentumInherit');
}

const HIDDEN_OVERLAY = Object.freeze({ visible: false, x: 0, y: 0, onSolution: false, sep: 0 });

// Pure lead-pip visibility gate (BP-02). HUD applies the returned screen coords to the DOM; this
// function never touches the document. Injectable deps keep the gate testable headlessly.
export function computeLeadPipOverlay(player, target, state, opts = {}) {
  const worldToScreen = opts.worldToScreen;
  if (!player || !target || !target.alive || typeof worldToScreen !== 'function') return HIDDEN_OVERLAY;
  if (target.type !== 'ship' && target.type !== 'drone') return HIDDEN_OVERLAY;

  const hostileFn = opts.isHostileToPlayer || defaultIsHostileToPlayer;
  const ballisticFn = opts.hasBallisticWeapon || hasBallisticWeapon;
  const leadFn = opts.leadSolution || leadSolution;
  const speedFn = opts.primaryProjSpeed || primaryProjSpeed;

  if (!ballisticFn(player)) return HIDDEN_OVERLAY;
  if (!hostileFn(target, player.team, state)) return HIDDEN_OVERLAY;

  const sol = leadFn(player, target, speedFn(player));
  if (!sol.valid) return HIDDEN_OVERLAY;

  const pipProj = worldToScreen({ x: sol.x, y: 0, z: sol.z });
  const tgtProj = worldToScreen({ x: target.pos.x, y: 0, z: target.pos.z });
  const sep = (pipProj.onScreen && tgtProj.onScreen)
    ? Math.hypot(pipProj.x - tgtProj.x, pipProj.y - tgtProj.y) : 0;

  if (!pipProj.onScreen || sep <= LEAD_PIP_MIN_SEP_PX) {
    return { visible: false, x: 0, y: 0, onSolution: false, sep };
  }

  const aim = (state && state.input && Number.isFinite(state.input.aimAngle))
    ? state.input.aimAngle : player.rot;
  let d = sol.angle - aim;
  d = Math.atan2(Math.sin(d), Math.cos(d));

  return {
    visible: true,
    x: pipProj.x,
    y: pipProj.y,
    onSolution: Math.abs(d) < LEAD_PIP_ON_SOLUTION_RAD,
    sep,
  };
}
