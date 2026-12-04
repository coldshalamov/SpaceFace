/**
 * CX-086 — Per-hull thruster layout table & non-negative least-squares allocator.
 *
 * Presentation-only, THREE-free, allocation-free on the hot path.
 *
 * Coordinate convention (matches src/render/ships/AGENTS.md, flightTelemetry.js, rcsJets.js):
 *   +X = forward (nose), +Y = up, +Z = starboard
 *   yaw > 0 = nose swings toward starboard (+Z)
 *   exhaust = -push (Newton's third law)
 *
 * Every thruster i has:
 *   - hull-local position (x, y, z) in fractions of hull radius (or from GLB SOCKET_* empties)
 *   - unit push direction (px, py, pz) and exhaust direction (ex, ey, ez) = (-px, -py, -pz)
 *   - effective torque contribution tau = (x * pz - z * px) / yawLeverRef (0 for CoM-aligned drives)
 *   - authority weight and role ('main', 'retro-port', 'retro-starboard',
 *     'rcs-bow-port', 'rcs-bow-starboard', 'rcs-stern-port', 'rcs-stern-starboard')
 */

import { resolveActuatorScale } from '../rcsJets.js';

export const THRUSTER_ROLES = Object.freeze({
  MAIN: 'main',
  RETRO_PORT: 'retro-port',
  RETRO_STARBOARD: 'retro-starboard',
  RCS_BOW_PORT: 'rcs-bow-port',
  RCS_BOW_STARBOARD: 'rcs-bow-starboard',
  RCS_STERN_PORT: 'rcs-stern-port',
  RCS_STERN_STARBOARD: 'rcs-stern-starboard',
});

/** Below this activation a thruster stays dark (no thruster light without force). */
export const THRUSTER_DEADBAND = 0.04;

/** Maximum allowed boost trail length as a multiple of hull length (CX-086 / GOLDEN-FRAMES). */
export const MAX_BOOST_TRAIL_HULL_MULT = 1.5;

/** Default normalized hull length (in units of entity.radius), matching WHOLE_SHIP_HULL_TARGET_LENGTH. */
export const DEFAULT_HULL_LENGTH_PER_RADIUS = 1.72;

const NNLS_ITERS = 24;
const NNLS_LAMBDA = 0.004;
const WEIGHT_FX = 1.0;
const WEIGHT_FZ = 1.0;
const WEIGHT_TAU = 0.85;

// Build a standard 7-thruster (or twin-main 8-thruster) normalized hull layout.
// Bow retro splay is aligned so the thrust line passes through CoM (zero parasitic yaw torque)
// while visually clearing the bow flanks outward (~19–22 deg).
function buildHullLayout(id, spec) {
  const mainX = spec.mainX ?? -0.84;
  const mainZ = spec.mainZ ?? 0; // 0 = single centerline bell; >0 = twin bells at +/-mainZ
  const bowX = spec.bowX ?? 0.56;
  const bowRetroZ = spec.bowRetroZ ?? 0.21;
  const bowRcsX = spec.bowRcsX ?? 0.50;
  const bowRcsZ = spec.bowRcsZ ?? 0.28;
  const sternRcsX = spec.sternRcsX ?? -0.46;
  const sternRcsZ = spec.sternRcsZ ?? 0.30;
  const retroSplay = spec.retroSplay ?? Math.atan2(bowRetroZ, Math.max(0.25, bowX));
  const cosS = Math.cos(retroSplay);
  const sinS = Math.sin(retroSplay);
  const retroAuth = 0.5 / Math.max(0.35, cosS);
  const thrusters = [];

  if (mainZ > 0.01) {
    thrusters.push(
      makeThruster('main-port', THRUSTER_ROLES.MAIN, 'stern', -1, mainX, 0, -mainZ, 1, 0, 0, 0.5, 0, 'SOCKET_Engine_Port'),
      makeThruster('main-starboard', THRUSTER_ROLES.MAIN, 'stern', 1, mainX, 0, mainZ, 1, 0, 0, 0.5, 0, 'SOCKET_Engine_Starboard'),
    );
  } else {
    thrusters.push(
      makeThruster('main', THRUSTER_ROLES.MAIN, 'stern', 0, mainX, 0, 0, 1, 0, 0, 1.0, 0, 'SOCKET_Engine_Main'),
    );
  }

  // Bow retros: push aft & slightly inward along CoM line; exhaust forward & splayed outward.
  thrusters.push(
    makeThruster('retro-port', THRUSTER_ROLES.RETRO_PORT, 'bow', -1, bowX, 0, -bowRetroZ, -cosS, 0, sinS, retroAuth, 0, 'SOCKET_Retro_Port'),
    makeThruster('retro-starboard', THRUSTER_ROLES.RETRO_STARBOARD, 'bow', 1, bowX, 0, bowRetroZ, -cosS, 0, -sinS, retroAuth, 0, 'SOCKET_Retro_Starboard'),
  );

  // Corner RCS quads: pure lateral push at bow/stern corners.
  // yaw > 0 swings nose toward starboard (+Z) => bow-port (+Z push) & stern-starboard (-Z push).
  const leverRef = Math.max(0.2, (Math.abs(bowRcsX) + Math.abs(sternRcsX)) * 0.5);
  thrusters.push(
    makeThruster('rcs-bow-port', THRUSTER_ROLES.RCS_BOW_PORT, 'bow', -1, bowRcsX, 0, -bowRcsZ, 0, 0, 1, 0.5, (bowRcsX * 1) / leverRef * 0.5, 'SOCKET_RCS_Bow_Port'),
    makeThruster('rcs-bow-starboard', THRUSTER_ROLES.RCS_BOW_STARBOARD, 'bow', 1, bowRcsX, 0, bowRcsZ, 0, 0, -1, 0.5, (bowRcsX * -1) / leverRef * 0.5, 'SOCKET_RCS_Bow_Starboard'),
    makeThruster('rcs-stern-port', THRUSTER_ROLES.RCS_STERN_PORT, 'stern', -1, sternRcsX, 0, -sternRcsZ, 0, 0, 1, 0.5, (sternRcsX * 1) / leverRef * 0.5, 'SOCKET_RCS_Stern_Port'),
    makeThruster('rcs-stern-starboard', THRUSTER_ROLES.RCS_STERN_STARBOARD, 'stern', 1, sternRcsX, 0, sternRcsZ, 0, 0, -1, 0.5, (sternRcsX * -1) / leverRef * 0.5, 'SOCKET_RCS_Stern_Starboard'),
  );

  return compileLayout(id, thrusters, spec.lengthPerRadius ?? DEFAULT_HULL_LENGTH_PER_RADIUS);
}

function buildSaucerLayout() {
  // Symmetric perimeter thruster ring for the exotic saucer chassis.
  const r = 0.72;
  const s = Math.SQRT1_2;
  const thrusters = [
    makeThruster('main', THRUSTER_ROLES.MAIN, 'stern', 0, -r, 0, 0, 1, 0, 0, 1.0, 0, 'SOCKET_Engine_Main'),
    makeThruster('retro-port', THRUSTER_ROLES.RETRO_PORT, 'bow', -1, r * s, 0, -r * s * 0.45, -0.94, 0, 0.34, 0.532, 0, 'SOCKET_Retro_Port'),
    makeThruster('retro-starboard', THRUSTER_ROLES.RETRO_STARBOARD, 'bow', 1, r * s, 0, r * s * 0.45, -0.94, 0, -0.34, 0.532, 0, 'SOCKET_Retro_Starboard'),
    makeThruster('rcs-bow-port', THRUSTER_ROLES.RCS_BOW_PORT, 'bow', -1, r * 0.55, 0, -r * 0.55, 0, 0, 1, 0.5, 0.5, 'SOCKET_RCS_Bow_Port'),
    makeThruster('rcs-bow-starboard', THRUSTER_ROLES.RCS_BOW_STARBOARD, 'bow', 1, r * 0.55, 0, r * 0.55, 0, 0, -1, 0.5, -0.5, 'SOCKET_RCS_Bow_Starboard'),
    makeThruster('rcs-stern-port', THRUSTER_ROLES.RCS_STERN_PORT, 'stern', -1, -r * 0.55, 0, -r * 0.55, 0, 0, 1, 0.5, -0.5, 'SOCKET_RCS_Stern_Port'),
    makeThruster('rcs-stern-starboard', THRUSTER_ROLES.RCS_STERN_STARBOARD, 'stern', 1, -r * 0.55, 0, r * 0.55, 0, 0, -1, 0.5, 0.5, 'SOCKET_RCS_Stern_Starboard'),
  ];
  return compileLayout('ship_saucer', thrusters, 1.0);
}

function makeThruster(name, role, station, side, x, y, z, px, py, pz, authority, tauEff, socketName) {
  const len = Math.hypot(px, py, pz) || 1;
  const upx = px / len;
  const upy = py / len;
  const upz = pz / len;
  return Object.freeze({
    name,
    role,
    station,
    side,
    socketName,
    x,
    y,
    z,
    // Push unit vector (force applied to ship)
    px: upx,
    py: upy,
    pz: upz,
    // Exhaust unit vector (Newton's 3rd law: opposite push)
    ex: -upx,
    ey: -upy,
    ez: -upz,
    authority,
    // Effectiveness row values: [B_fx, B_fz, B_tau]
    bfx: upx * authority,
    bfz: upz * authority,
    btau: tauEff,
  });
}

function compileLayout(id, thrusters, lengthPerRadius) {
  const n = thrusters.length;
  // Precompute Gram matrix G = B^T W^2 B + lambda I and diagonal inverse for fast zero-alloc NNLS.
  const gram = new Float64Array(n * n);
  const invDiag = new Float64Array(n);
  const wfx = WEIGHT_FX * WEIGHT_FX;
  const wfz = WEIGHT_FZ * WEIGHT_FZ;
  const wtau = WEIGHT_TAU * WEIGHT_TAU;
  for (let i = 0; i < n; i++) {
    const ti = thrusters[i];
    for (let j = 0; j < n; j++) {
      const tj = thrusters[j];
      let g = wfx * ti.bfx * tj.bfx + wfz * ti.bfz * tj.bfz + wtau * ti.btau * tj.btau;
      if (i === j) g += NNLS_LAMBDA;
      gram[i * n + j] = g;
    }
    const d = gram[i * n + i];
    invDiag[i] = d > 1e-9 ? 1 / d : 0;
  }
  return Object.freeze({
    id,
    lengthPerRadius,
    thrusters: Object.freeze(thrusters),
    count: n,
    gram,
    invDiag,
  });
}

/**
 * Per-hull thruster layout table covering all player ships and enemy archetypes.
 * Positions are in normalized hull-radius coordinates (+X nose, +Z starboard).
 */
export const HULL_THRUSTER_LAYOUTS = Object.freeze({
  // Starter & light craft
  ship_kestrel: buildHullLayout('ship_kestrel', {
    mainX: -0.84, mainZ: 0, bowX: 0.56, bowRetroZ: 0.22, bowRcsX: 0.50, bowRcsZ: 0.30, sternRcsX: -0.46, sternRcsZ: 0.32,
  }),
  ship_wasp: buildHullLayout('ship_wasp', {
    mainX: -0.86, mainZ: 0, bowX: 0.64, bowRetroZ: 0.24, bowRcsX: 0.56, bowRcsZ: 0.36, sternRcsX: -0.48, sternRcsZ: 0.44,
  }),
  ship_hornet: buildHullLayout('ship_hornet', {
    mainX: -0.86, mainZ: 0.14, bowX: 0.62, bowRetroZ: 0.24, bowRcsX: 0.54, bowRcsZ: 0.40, sternRcsX: -0.46, sternRcsZ: 0.50,
  }),
  ship_drifter: buildHullLayout('ship_drifter', {
    mainX: -0.84, mainZ: 0, bowX: 0.58, bowRetroZ: 0.20, bowRcsX: 0.52, bowRcsZ: 0.26, sternRcsX: -0.48, sternRcsZ: 0.28,
  }),
  ship_ranger: buildHullLayout('ship_ranger', {
    mainX: -0.85, mainZ: 0.12, bowX: 0.60, bowRetroZ: 0.22, bowRcsX: 0.52, bowRcsZ: 0.30, sternRcsX: -0.48, sternRcsZ: 0.32,
  }),
  // Industrial / mining / utility
  ship_pelican: buildHullLayout('ship_pelican', {
    mainX: -0.84, mainZ: 0.15, bowX: 0.60, bowRetroZ: 0.24, bowRcsX: 0.54, bowRcsZ: 0.30, sternRcsX: -0.50, sternRcsZ: 0.32,
  }),
  ship_mule: buildHullLayout('ship_mule', {
    mainX: -0.82, mainZ: 0.20, bowX: 0.62, bowRetroZ: 0.28, bowRcsX: 0.54, bowRcsZ: 0.38, sternRcsX: -0.50, sternRcsZ: 0.40,
  }),
  ship_ironback: buildHullLayout('ship_ironback', {
    mainX: -0.84, mainZ: 0.14, bowX: 0.64, bowRetroZ: 0.22, bowRcsX: 0.56, bowRcsZ: 0.26, sternRcsX: -0.52, sternRcsZ: 0.28,
  }),
  ship_hawser: buildHullLayout('ship_hawser', {
    mainX: -0.82, mainZ: 0.14, bowX: 0.58, bowRetroZ: 0.22, bowRcsX: 0.50, bowRcsZ: 0.26, sternRcsX: -0.48, sternRcsZ: 0.28,
  }),
  // Heavy combat / capital
  ship_bastion: buildHullLayout('ship_bastion', {
    mainX: -0.84, mainZ: 0.18, bowX: 0.62, bowRetroZ: 0.24, bowRcsX: 0.54, bowRcsZ: 0.30, sternRcsX: -0.50, sternRcsZ: 0.32,
  }),
  ship_atlas: buildHullLayout('ship_atlas', {
    mainX: -0.85, mainZ: 0.18, bowX: 0.66, bowRetroZ: 0.24, bowRcsX: 0.58, bowRcsZ: 0.28, sternRcsX: -0.54, sternRcsZ: 0.28,
  }),
  ship_warden: buildHullLayout('ship_warden', {
    mainX: -0.86, mainZ: 0.16, bowX: 0.66, bowRetroZ: 0.22, bowRcsX: 0.58, bowRcsZ: 0.26, sternRcsX: -0.54, sternRcsZ: 0.26,
  }),
  ship_colossus: buildHullLayout('ship_colossus', {
    mainX: -0.86, mainZ: 0.22, bowX: 0.68, bowRetroZ: 0.28, bowRcsX: 0.60, bowRcsZ: 0.36, sternRcsX: -0.56, sternRcsZ: 0.38,
  }),
  ship_leviathan: buildHullLayout('ship_leviathan', {
    mainX: -0.88, mainZ: 0.24, bowX: 0.70, bowRetroZ: 0.30, bowRcsX: 0.62, bowRcsZ: 0.40, sternRcsX: -0.58, sternRcsZ: 0.42,
  }),
  ship_saucer: buildSaucerLayout(),
});

// Enemy archetype IDs mapped onto their hull layout (matches src/data/enemies.js).
const ENEMY_LAYOUT_ALIASES = Object.freeze({
  lancer_sniper: 'ship_wasp',
  quiet_ghost: 'ship_wasp',
  corsair_raider: 'ship_kestrel',
  reaver_pirate: 'ship_hornet',
  zealot_rammer: 'ship_hornet',
  bruiser_brawler: 'ship_bastion',
  warden_escort: 'ship_warden',
  anchor_heavy: 'ship_atlas',
  concord_patrol: 'ship_bastion',
  vael_sniper: 'ship_wasp',
  meridian_trader: 'ship_pelican',
  drift_barge: 'ship_ironback',
});

/**
 * Resolve the thruster layout for a ship entity or hull/archetype id.
 */
export function resolveHullThrusterLayout(entityOrId) {
  if (!entityOrId) return HULL_THRUSTER_LAYOUTS.ship_kestrel;
  if (typeof entityOrId === 'string') {
    const direct = HULL_THRUSTER_LAYOUTS[entityOrId];
    if (direct) return direct;
    const alias = ENEMY_LAYOUT_ALIASES[entityOrId];
    if (alias && HULL_THRUSTER_LAYOUTS[alias]) return HULL_THRUSTER_LAYOUTS[alias];
    return HULL_THRUSTER_LAYOUTS.ship_kestrel;
  }
  const data = entityOrId.data || null;
  const defId = (data && (data.shipId || data.defId || data.hullId)) || entityOrId.defId || entityOrId.shipId || null;
  if (defId && HULL_THRUSTER_LAYOUTS[defId]) return HULL_THRUSTER_LAYOUTS[defId];
  const enemyId = data && (data.enemyId || data.archetype || data.role);
  if (enemyId) {
    const alias = ENEMY_LAYOUT_ALIASES[enemyId];
    if (alias && HULL_THRUSTER_LAYOUTS[alias]) return HULL_THRUSTER_LAYOUTS[alias];
  }
  return HULL_THRUSTER_LAYOUTS.ship_kestrel;
}

/**
 * Compute hull length in world units for trail/plume capping (CX-086: ≤ 1.5× hull length).
 */
export function resolveShipHullLengthWU(entity) {
  if (!entity) return 14 * DEFAULT_HULL_LENGTH_PER_RADIUS;
  const radius = Number.isFinite(entity.radius) && entity.radius > 0
    ? entity.radius
    : (Number.isFinite(entity.collisionRadius) && entity.collisionRadius > 0 ? entity.collisionRadius : 14);
  const propLen = entity.visuals && entity.visuals.proportions && Number.isFinite(entity.visuals.proportions.length)
    ? entity.visuals.proportions.length
    : resolveHullThrusterLayout(entity).lengthPerRadius;
  return radius * (propLen > 0 ? propLen : DEFAULT_HULL_LENGTH_PER_RADIUS);
}

/**
 * Maximum permitted boost trail/plume length in world units for an entity (≤ 1.5× hull length).
 */
export function maxBoostTrailLengthWU(entity) {
  return resolveShipHullLengthWU(entity) * MAX_BOOST_TRAIL_HULL_MULT;
}

/**
 * Extract authored GLB thruster empty overrides from a presented hull root (optional, cached on root).
 * Returns null if no authored root is present; otherwise a map of role -> { lx, ly, lz, ex, ey, ez }.
 */
export function extractAuthoredThrusterEmpties(viewRoot) {
  if (!viewRoot || typeof viewRoot.getObjectByName !== 'function') return null;
  const ud = viewRoot.userData || null;
  const assetState = ud && ud.authoredAssetState;
  const childCount = viewRoot.children ? viewRoot.children.length : 0;
  const cached = ud && ud.__cx086ThrusterEmpties;
  if (cached && cached.assetState === assetState && cached.childCount === childCount) {
    return cached.sockets;
  }
  const sockets = {
    main: viewRoot.getObjectByName('SOCKET_Engine_Main') || viewRoot.getObjectByName('SOCKET_Trail_Main') || null,
    mainPort: viewRoot.getObjectByName('SOCKET_Engine_Port') || viewRoot.getObjectByName('SOCKET_Trail_Port') || null,
    mainStarboard: viewRoot.getObjectByName('SOCKET_Engine_Starboard') || viewRoot.getObjectByName('SOCKET_Trail_Starboard') || null,
    retroPort: viewRoot.getObjectByName('SOCKET_Retro_Port') || viewRoot.getObjectByName('SOCKET_Retro_Left') || null,
    retroStarboard: viewRoot.getObjectByName('SOCKET_Retro_Starboard') || viewRoot.getObjectByName('SOCKET_Retro_Right') || null,
    rcsBowPort: viewRoot.getObjectByName('SOCKET_RCS_Bow_Port') || null,
    rcsBowStarboard: viewRoot.getObjectByName('SOCKET_RCS_Bow_Starboard') || null,
    rcsSternPort: viewRoot.getObjectByName('SOCKET_RCS_Stern_Port') || null,
    rcsSternStarboard: viewRoot.getObjectByName('SOCKET_RCS_Stern_Starboard') || null,
    rcsPort: viewRoot.getObjectByName('SOCKET_RCS_Port') || null,
    rcsStarboard: viewRoot.getObjectByName('SOCKET_RCS_Starboard') || null,
  };
  if (ud) ud.__cx086ThrusterEmpties = { assetState, childCount, sockets };
  return sockets;
}

/**
 * Inspect presentation-readable external pull sources acting on `entity` (read-only; never mutates sim).
 * Detects:
 *   1. Gravity / pull / singularity wells (`state.fields.active`)
 *   2. Taut tow / tether loads (`state.player.tether`)
 *   3. Pin stakes (`state.massSeedStakes.list` or `activeStakes`)
 *
 * Writes world-space pull direction & intensity into `out`:
 *   { active, pullX, pullZ, strength, source }
 * where (pullX, pullZ) points in the direction the external hazard is PULLING the ship,
 * so the ship's engines fight along (-pullX, -pullZ).
 */
export function detectExternalPull(state, entity, activeStakes = null, out = null) {
  const res = out || { active: false, pullX: 0, pullZ: 0, strength: 0, source: 'none' };
  res.active = false;
  res.pullX = 0;
  res.pullZ = 0;
  res.strength = 0;
  res.source = 'none';
  if (!state || !entity || !entity.pos || entity.alive === false) return res;
  if (entity.flags && entity.flags.docked) return res;

  const ex = finite(entity.pos.x);
  const ez = finite(entity.pos.z);
  let sumX = 0;
  let sumZ = 0;
  let maxStrength = 0;
  let source = 'none';

  // 1. Gravity / pull / singularity wells in state.fields.active
  const fields = state.fields && state.fields.active;
  if (Array.isArray(fields)) {
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      if (!f || f.expired || f.active === false) continue;
      const kind = String(f.kind || f.family || f.type || '');
      const isPullWell = kind === 'well' || kind === 'pull' || kind === 'singularity'
        || kind === 'gravity' || kind === 'gravity_well' || kind === 'vortex'
        || kind === 'snare' || kind === 'annular'
        || f.pullStrength > 0 || f.radialDir < 0;
      if (!isPullWell) continue;
      // Owner immunity for friendly pull wells only when explicitly marked
      if (f.ownerId != null && f.ownerId === entity.id && f.affectsOwner === false) continue;
      const fx = finite(f.x ?? (f.pos && f.pos.x));
      const fz = finite(f.z ?? (f.pos && f.pos.z));
      const rad = positive(f.radius, positive(f.outerRadius, 0));
      if (!(rad > 0)) continue;
      const dx = fx - ex;
      const dz = fz - ez;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.5 || dist > rad * 1.15) continue;
      const prox = clamp(1 - dist / (rad * 1.15), 0.15, 1);
      const s = clamp(0.55 + prox * 0.65, 0, 1.2);
      sumX += (dx / dist) * s;
      sumZ += (dz / dist) * s;
      if (s > maxStrength) { maxStrength = s; source = 'well'; }
    }
  }

  // 2. Taut tow / massline tether
  const tether = state.player && state.player.tether;
  if (tether && tether.active && tether.targetId != null && state.entities) {
    const isPlayer = entity.id === state.playerId;
    const isTarget = entity.id === tether.targetId;
    if (isPlayer || isTarget) {
      const phase = String(tether.phase || '');
      const load = finite(tether.load, finite(tether.tension, 0));
      const taut = phase === 'loaded' || phase === 'overload' || phase === 'taut' || load > 0.25;
      if (taut) {
        const otherId = isPlayer ? tether.targetId : state.playerId;
        const other = typeof state.entities.get === 'function' ? state.entities.get(otherId) : null;
        if (other && other.pos) {
          const dx = finite(other.pos.x) - ex;
          const dz = finite(other.pos.z) - ez;
          const dist = Math.hypot(dx, dz);
          if (dist > 1) {
            const s = clamp(Math.max(load, phase === 'overload' ? 1.0 : 0.65), 0.35, 1.1);
            sumX += (dx / dist) * s;
            sumZ += (dz / dist) * s;
            if (s > maxStrength) { maxStrength = s; source = 'tow'; }
          }
        }
      }
    }
  }

  // 3. Pin stakes (massSeedStakes) — #1138's universal straining-engine read
  const stakes = state.massSeedStakes && state.massSeedStakes.list;
  const now = finite(state.simTime, 0); // one-clock: expiry gate against the sim-stamped stake endAt, integrates no motion
  if (Array.isArray(stakes)) {
    for (let i = 0; i < stakes.length; i++) {
      const stake = stakes[i];
      if (!stake || stake.targetId !== entity.id || stake.started === false) continue;
      if (Number.isFinite(stake.endAt) && stake.endAt <= now) continue;
      const sx = finite(stake.x ?? (stake.pos && stake.pos.x) ?? (stake.anchor && stake.anchor.x), NaN);
      const sz = finite(stake.z ?? (stake.pos && stake.pos.z) ?? (stake.anchor && stake.anchor.z), NaN);
      let dx = Number.isFinite(sx) ? sx - ex : -Math.cos(finite(entity.rot));
      let dz = Number.isFinite(sz) ? sz - ez : -Math.sin(finite(entity.rot));
      const dist = Math.hypot(dx, dz);
      if (dist > 1e-4) { dx /= dist; dz /= dist; }
      else { dx = -Math.cos(finite(entity.rot)); dz = -Math.sin(finite(entity.rot)); }
      const s = 1.15;
      sumX += dx * s;
      sumZ += dz * s;
      if (s > maxStrength) { maxStrength = s; source = 'pin'; }
    }
  }
  const retained = activeStakes && typeof activeStakes.get === 'function' ? activeStakes.get(entity.id) : null;
  if (source !== 'pin' && retained && (!Number.isFinite(retained.endAt) || now < retained.endAt)) {
    const rot = finite(entity.rot);
    sumX += -Math.cos(rot) * 1.1;
    sumZ += -Math.sin(rot) * 1.1;
    maxStrength = Math.max(maxStrength, 1.1);
    source = 'pin';
  }

  // 4. Optional explicit presentation pull override (used by scripted look-dev / filmstrips)
  const extPull = entity.presentation && entity.presentation.externalPull;
  if (extPull && extPull.active) {
    const px = finite(extPull.x);
    const pz = finite(extPull.z);
    const len = Math.hypot(px, pz);
    if (len > 1e-4) {
      const s = clamp(finite(extPull.strength, len), 0.2, 1.4);
      sumX += (px / len) * s;
      sumZ += (pz / len) * s;
      if (s > maxStrength) { maxStrength = s; source = extPull.source || 'well'; }
    }
  }

  const totalMag = Math.hypot(sumX, sumZ);
  if (totalMag > 0.08 && maxStrength > 0.08) {
    res.active = true;
    res.pullX = sumX / totalMag;
    res.pullZ = sumZ / totalMag;
    res.strength = clamp(maxStrength, 0, 1.35);
    res.source = source;
  }
  return res;
}

/**
 * Convert signed flight-model actuators + external pull into a normalized ship-local wrench:
 *   { fx, fz, tau, boosting, boostFraction, fightingPull, pullSource, pullEffort, hasForce }
 *
 * All values are normalized to the hull's actuator authority (~[-1..1], boost/fight up to 1.45).
 */
export function buildCommandedWrench(actuators, scale, opts = null, out = null) {
  const w = out || {
    fx: 0,
    fz: 0,
    tau: 0,
    boosting: false,
    boostFraction: 0,
    fightingPull: false,
    pullSource: 'none',
    pullEffort: 0,
    hasForce: false,
  };
  w.fx = 0;
  w.fz = 0;
  w.tau = 0;
  w.boosting = false;
  w.boostFraction = 0;
  w.fightingPull = false;
  w.pullSource = 'none';
  w.pullEffort = 0;
  w.hasForce = false;

  const sc = scale || resolveActuatorScale(null);
  const boosting = !!(opts && opts.boosting) || !!(actuators && actuators.boosting);
  const boostFrac = clamp(
    finite(opts && opts.boostFraction, finite(actuators && actuators.boostFraction, boosting ? 1 : 0)),
    0,
    1,
  );

  if (actuators) {
    const main = Math.max(0, finite(actuators.main));
    const rev = Math.max(0, finite(actuators.reverse));
    const fwdRaw = Number.isFinite(actuators.forward) ? actuators.forward : (main - rev);
    const latRaw = finite(actuators.lateral);
    const yawRaw = finite(actuators.yaw);

    let fx = fwdRaw >= 0
      ? clamp(fwdRaw / positive(sc.main, 40), 0, boosting ? 1.45 : 1.15)
      : -clamp(-fwdRaw / positive(sc.reverse, 22), 0, 1.15);
    if (boosting && fx > 0.05) {
      fx = Math.max(fx, 1.0 + boostFrac * 0.42);
    }
    const fz = clamp(latRaw / positive(sc.strafe, 18), -1.15, 1.15);
    const tau = clamp(yawRaw / positive(sc.yaw, 12), -1.15, 1.15);

    w.fx = fx;
    w.fz = fz;
    w.tau = tau;
    w.boosting = boosting && fx > 0.05;
    w.boostFraction = w.boosting ? boostFrac : 0;
  }

  // Blend external pull resistance: a ship caught in a gravity well, taut tow, or Pin
  // fights visibly against the pull vector with all aligned engines at high/maximum effort.
  const pull = opts && opts.externalPull;
  if (pull && pull.active && pull.strength > 0.08) {
    const rot = finite(opts.rot);
    const cf = Math.cos(rot);
    const sf = Math.sin(rot);
    // Counter-pull force in world space is opposite pull direction: (-pullX, -pullZ)
    const fightWX = -pull.pullX;
    const fightWZ = -pull.pullZ;
    // Project into ship-local axes (+X forward, +Z starboard)
    const fightFx = fightWX * cf + fightWZ * sf;
    const fightFz = fightWX * -sf + fightWZ * cf;
    const effort = clamp(0.75 + pull.strength * 0.55, 0.75, 1.35);
    w.fx = clamp(w.fx * 0.35 + fightFx * effort, -1.35, 1.45);
    w.fz = clamp(w.fz * 0.35 + fightFz * effort, -1.35, 1.35);
    w.fightingPull = true;
    w.pullSource = pull.source || 'well';
    w.pullEffort = effort;
  }

  const magF = Math.hypot(w.fx, w.fz);
  w.hasForce = magF > THRUSTER_DEADBAND || Math.abs(w.tau) > THRUSTER_DEADBAND;
  return w;
}

/**
 * Create a reusable allocation scratch/output object (allocate once per owner, reuse every frame).
 */
export function createAllocationOutput(maxThrusters = 8) {
  const firings = new Array(maxThrusters);
  for (let i = 0; i < maxThrusters; i++) {
    firings[i] = {
      name: '',
      role: '',
      station: '',
      side: 0,
      socketName: '',
      activation: 0,
      // Local hull-normalized position & directions
      lx: 0,
      ly: 0,
      lz: 0,
      px: 0,
      pz: 0,
      ex: 0,
      ez: 0,
      // World-space pose (filled when pose is passed)
      x: 0,
      y: 0,
      z: 0,
      pushX: 0,
      pushZ: 0,
      dirX: 0,
      dirZ: 0,
      intensity: 0,
      authority: 0,
      btau: 0,
    };
  }
  return {
    layout: null,
    thrusterCount: 0,
    litCount: 0,
    activations: new Float64Array(maxThrusters),
    rhs: new Float64Array(maxThrusters),
    firings,
    // Summary channels for fast consumption by PlasmaStream, RetroVolume, RcsImpulse, EventLights
    mainActivation: 0,
    retroPortActivation: 0,
    retroStarboardActivation: 0,
    retroPeak: 0,
    rcsPeak: 0,
    totalEffort: 0,
    boosting: false,
    fightingPull: false,
    // Achieved wrench of the lit thrusters (in ship-local normalized units)
    netFx: 0,
    netFz: 0,
    netTau: 0,
    commandedFx: 0,
    commandedFz: 0,
    commandedTau: 0,
  };
}

/**
 * Non-negative bounded least-squares thruster allocation.
 *
 * Solves:
 *   min_{0 <= a_i <= cap_i}  0.5 * || W (B a - u) ||^2 + 0.5 * lambda * ||a||^2
 *
 * Zero allocations when `out` (from `createAllocationOutput`) is provided.
 *
 * @param {object} layout  from resolveHullThrusterLayout
 * @param {object} wrench  { fx, fz, tau, boosting?, fightingPull? }
 * @param {object|null} [pose] optional { x, y, z, rot, radius } to populate world positions & vectors
 * @param {object|null} [out]  optional reusable output from createAllocationOutput
 */
export function allocateThrusters(layout, wrench, pose = null, out = null) {
  const lay = layout || HULL_THRUSTER_LAYOUTS.ship_kestrel;
  const n = lay.count;
  const res = out && out.activations.length >= n ? out : createAllocationOutput(Math.max(8, n));
  res.layout = lay;
  res.thrusterCount = n;

  const fx = wrench ? finite(wrench.fx) : 0;
  const fz = wrench ? finite(wrench.fz) : 0;
  const tau = wrench ? finite(wrench.tau) : 0;
  const boosting = !!(wrench && wrench.boosting);
  const fightingPull = !!(wrench && wrench.fightingPull);

  res.commandedFx = fx;
  res.commandedFz = fz;
  res.commandedTau = tau;
  res.boosting = boosting;
  res.fightingPull = fightingPull;

  const acts = res.activations;
  const rhs = res.rhs;
  const thrusters = lay.thrusters;
  const gram = lay.gram;
  const invDiag = lay.invDiag;

  // Hard zero-force gate: no thruster light without force or torque!
  const cmdMag = Math.hypot(fx, fz);
  if (cmdMag <= THRUSTER_DEADBAND && Math.abs(tau) <= THRUSTER_DEADBAND) {
    for (let i = 0; i < n; i++) acts[i] = 0;
    res.litCount = 0;
    res.mainActivation = 0;
    res.retroPortActivation = 0;
    res.retroStarboardActivation = 0;
    res.retroPeak = 0;
    res.rcsPeak = 0;
    res.totalEffort = 0;
    res.netFx = 0;
    res.netFz = 0;
    res.netTau = 0;
    return res;
  }

  const wfx = WEIGHT_FX * WEIGHT_FX;
  const wfz = WEIGHT_FZ * WEIGHT_FZ;
  const wtau = WEIGHT_TAU * WEIGHT_TAU;

  // Precompute RHS = B^T W^2 u
  for (let i = 0; i < n; i++) {
    const t = thrusters[i];
    rhs[i] = wfx * t.bfx * fx + wfz * t.bfz * fz + wtau * t.btau * tau;
    acts[i] = 0;
  }

  // Axial non-opposition: main drive covers forward thrust (fx >= 0) and bow retros cover
  // braking/reverse (fx <= 0), so opposing axial thrusters never fire against each other.
  const mainCap = fx < -THRUSTER_DEADBAND ? 0 : (boosting ? 1.45 : (fightingPull ? 1.35 : 1.15));
  const retroCap = fx > THRUSTER_DEADBAND ? 0 : (fightingPull ? 1.30 : 1.15);
  const rcsCap = fightingPull ? 1.30 : 1.15;

  // Projected Gauss-Seidel coordinate descent for convex box-constrained NNLS.
  for (let iter = 0; iter < NNLS_ITERS; iter++) {
    for (let i = 0; i < n; i++) {
      const rowOff = i * n;
      let dot = 0;
      for (let j = 0; j < n; j++) {
        if (j !== i) dot += gram[rowOff + j] * acts[j];
      }
      let next = (rhs[i] - dot) * invDiag[i];
      if (next < 0) next = 0;
      else {
        const role = thrusters[i].role;
        const cap = role === THRUSTER_ROLES.MAIN
          ? mainCap
          : (role === THRUSTER_ROLES.RETRO_PORT || role === THRUSTER_ROLES.RETRO_STARBOARD ? retroCap : rcsCap);
        if (next > cap) next = cap;
      }
      acts[i] = next;
    }
  }

  // Publish lit firings, summary channels, and net achieved wrench.
  const hasPose = !!pose;
  const px0 = hasPose ? finite(pose.x) : 0;
  const py0 = hasPose ? finite(pose.y) : 0;
  const pz0 = hasPose ? finite(pose.z) : 0;
  const rot = hasPose ? finite(pose.rot) : 0;
  const rad = hasPose ? positive(pose.radius, 6) : 1;
  const cf = Math.cos(rot);
  const sf = Math.sin(rot);
  const rx = -sf;
  const rz = cf;

  let litCount = 0;
  let mainAct = 0;
  let mainWeightSum = 0;
  let retroPortAct = 0;
  let retroStbdAct = 0;
  let rcsPeak = 0;
  let totalEffort = 0;
  let netFx = 0;
  let netFz = 0;
  let netTau = 0;

  for (let i = 0; i < n; i++) {
    const a = acts[i];
    if (a <= THRUSTER_DEADBAND) {
      acts[i] = 0;
      continue;
    }
    const t = thrusters[i];
    netFx += a * t.bfx;
    netFz += a * t.bfz;
    netTau += a * t.btau;
    totalEffort = Math.max(totalEffort, a);

    if (t.role === THRUSTER_ROLES.MAIN) {
      mainAct += a * t.authority;
      mainWeightSum += t.authority;
    } else if (t.role === THRUSTER_ROLES.RETRO_PORT) {
      retroPortAct = Math.max(retroPortAct, a);
    } else if (t.role === THRUSTER_ROLES.RETRO_STARBOARD) {
      retroStbdAct = Math.max(retroStbdAct, a);
    } else {
      if (a > rcsPeak) rcsPeak = a;
    }

    const f = res.firings[litCount++];
    f.name = t.name;
    f.role = t.role;
    f.station = t.station;
    f.side = t.side;
    f.socketName = t.socketName;
    f.activation = a;
    f.intensity = clamp(a, 0, 1);
    f.lx = t.x;
    f.ly = t.y;
    f.lz = t.z;
    f.px = t.px;
    f.pz = t.pz;
    f.ex = t.ex;
    f.ez = t.ez;
    f.authority = t.authority;
    f.btau = t.btau;

    if (hasPose) {
      f.x = px0 + cf * (t.x * rad) + rx * (t.z * rad);
      f.y = py0 + t.y * rad;
      f.z = pz0 + sf * (t.x * rad) + rz * (t.z * rad);
      f.pushX = cf * t.px + rx * t.pz;
      f.pushZ = sf * t.px + rz * t.pz;
      f.dirX = -f.pushX;
      f.dirZ = -f.pushZ;
    } else {
      f.x = t.x;
      f.y = t.y;
      f.z = t.z;
      f.pushX = t.px;
      f.pushZ = t.pz;
      f.dirX = t.ex;
      f.dirZ = t.ez;
    }
  }

  res.litCount = litCount;
  res.mainActivation = mainWeightSum > 0 ? mainAct / mainWeightSum : 0;
  res.retroPortActivation = retroPortAct;
  res.retroStarboardActivation = retroStbdAct;
  res.retroPeak = Math.max(retroPortAct, retroStbdAct);
  res.rcsPeak = rcsPeak;
  res.totalEffort = totalEffort;
  res.netFx = netFx;
  res.netFz = netFz;
  res.netTau = netTau;
  return res;
}

/**
 * Compute the angular error (in degrees) between the commanded force vector and the
 * net force vector produced by all lit thrusters. Returns 0 when commanded force is negligible.
 */
export function netForceDirectionErrorDeg(allocation) {
  if (!allocation) return 0;
  const cMag = Math.hypot(allocation.commandedFx, allocation.commandedFz);
  if (cMag <= THRUSTER_DEADBAND) return 0;
  const nMag = Math.hypot(allocation.netFx, allocation.netFz);
  if (nMag <= 1e-6) return 180;
  const cosA = clamp(
    (allocation.commandedFx * allocation.netFx + allocation.commandedFz * allocation.netFz) / (cMag * nMag),
    -1,
    1,
  );
  return (Math.acos(cosA) * 180) / Math.PI;
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function finite(v, fallback = 0) { return Number.isFinite(v) ? v : fallback; }
function positive(v, fallback) { return Number.isFinite(v) && v > 0 ? v : fallback; }
