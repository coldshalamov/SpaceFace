// Fast pure-Node audit for a zero-g Swarm space level.
//
// Cloud sessions cannot iterate on a headless GPU browser: this validator answers the layout
// questions in milliseconds. It is deliberately geometric (no Three.js, no DOM, no boot):
//
//   * open space: isSpaceLevel, floorGravity false, omitDeck true;
//   * the start pocket is clear of every static hull and safe (no pull / insulated);
//   * every calm debris pocket has zero ambient pull and the room caps loose debris at 14;
//   * every floor shop has 64 WU of collider clearance;
//   * every Jump-Ring gate has a 260 x 120 WU inward runway;
//   * primary landmark lanes are 420 WU clear, or an authored corridor routes them;
//   * every idle install fits two field slots, twelve toys, four lights, and no rings.
//
// Usage in a test:
//   const report = auditSpaceLevel({ levelPlan, planInstall, floorPlan, createStage });
//   assert.equal(report.ok, true, report.issues.join('\n'));

import { validateArenaModule } from './contentFactory.js';
import { spaceFieldPullAt, spaceLevelRoute } from '../data/swarmSpaceLevels.js';

const START_CLEARANCE_WU = 140;
const SHOP_CLEARANCE_WU = 64;
const GATE_RUNWAY_WU = 260;
const GATE_HALF_WIDTH_WU = 60;
const LANE_CLEARANCE_WU = 420;
const FIELD_MAX_ACTIVE = 6;
const ARENA_TOY_MAX = 12;
const MAX_NOCTURNE_LIGHTS = 4;
const MAX_LOOSE_DEBRIS = 14;

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function solidBox(toy) {
  const box = toy && toy.levelBox;
  if (box && Number.isFinite(box.hx) && Number.isFinite(box.hz)) {
    return { x: toy.pos.x, z: toy.pos.z, hx: box.hx, hz: box.hz };
  }
  const radius = Math.max(0, finite(toy && toy.radius, 8));
  return { x: toy.pos.x, z: toy.pos.z, hx: radius, hz: radius };
}

function pointBoxDistance(px, pz, box) {
  const dx = Math.max(0, Math.abs(px - box.x) - box.hx);
  const dz = Math.max(0, Math.abs(pz - box.z) - box.hz);
  return Math.hypot(dx, dz);
}

function segmentBoxDistance(ax, az, bx, bz, box) {
  let best = Infinity;
  const samples = 32;
  // Exclude a quarter at each end: a landmark is allowed to BE a hull, and its own footprint
  // must not count as an obstruction of the lane that reaches it.
  for (let i = 0; i <= samples; i++) {
    const t = 0.25 + (i / samples) * 0.5;
    best = Math.min(best, pointBoxDistance(ax + (bx - ax) * t, az + (bz - az) * t, box));
  }
  return best;
}

function circularFields(install) {
  return (install && Array.isArray(install.fields) ? install.fields : [])
    .filter((field) => field && field.center && Number.isFinite(field.strength));
}

function floorShops(floorPlan) {
  const shops = [];
  for (const gun of floorPlan?.wallGuns || []) shops.push({ id: gun.id, x: gun.dx, z: gun.dz, kind: 'wall_gun' });
  for (const spot of floorPlan?.crateSpots || []) shops.push({ id: 'crate', x: spot.dx, z: spot.dz, kind: 'crate' });
  if (floorPlan?.forge) shops.push({ id: floorPlan.forge.id, x: floorPlan.forge.dx, z: floorPlan.forge.dz, kind: 'forge' });
  for (const tap of floorPlan?.taps || []) shops.push({ id: tap.id, x: tap.dx, z: tap.dz, kind: 'tap' });
  return shops;
}

/**
 * @param {object} input
 * @param {object} input.levelPlan  materialized level (spaceLevelFor)
 * @param {Function} input.planInstall  the arena's pure install planner
 * @param {object} input.floorPlan  the arena's authored shop plan
 * @param {Function} [input.createStage]  optional pure stage descriptor factory
 */
export function auditSpaceLevel({ levelPlan, planInstall, floorPlan, createStage } = {}) {
  const issues = [];
  const metrics = {
    solids: 0, gates: 0, debrisPockets: 0, looseDebris: 0, shops: 0,
    lanes: 0, routedLanes: 0, fieldSlots: 0, toys: 0, lights: 0,
  };
  if (!levelPlan || typeof levelPlan !== 'object') {
    return { ok: false, issues: ['levelPlan is required'], metrics };
  }
  const level = levelPlan;
  const at = level.at || { x: 0, z: 0 };
  const start = level.start || { x: at.x, z: at.z };
  const solids = Array.isArray(level.solids) ? level.solids : [];
  const gates = Array.isArray(level.gates) ? level.gates : [];
  const pockets = Array.isArray(level.debrisPockets) ? level.debrisPockets : [];
  const boxes = solids.map(solidBox);
  metrics.solids = solids.length;
  metrics.gates = gates.length;
  metrics.debrisPockets = pockets.length;
  metrics.shops = floorShops(floorPlan).length;
  metrics.lights = Array.isArray(level.lights) ? level.lights.length : 0;

  // 1. Open space, never a floor.
  if (level.isSpaceLevel !== true) issues.push('isSpaceLevel must be true');
  if (level.floorGravity !== false) issues.push('floorGravity must be false for an open-space level');
  if (level.omitDeck !== true) issues.push('omitDeck must be true (no deck bay plates in space)');

  // 2. The start pocket is clear and safe.
  for (const box of boxes) {
    if (pointBoxDistance(start.x, start.z, box) < START_CLEARANCE_WU) {
      issues.push(`start pocket is closer than ${START_CLEARANCE_WU} WU to a static hull at (${box.x}, ${box.z})`);
    }
  }
  let install = null;
  const installPlanner = typeof planInstall === 'function' ? planInstall : null;
  if (installPlanner) {
    try {
      install = installPlanner({
        arenaPhase: 'idle',
        arenaId: level.arenaId || level.id,
        ruleset: 'swarm',
        wave: 1,
        seed: 1,
        at,
        anchor: at,
        laneGate: 'front',
      });
    } catch (error) {
      issues.push(`planInstall threw: ${String(error && error.message || error)}`);
    }
  }
  if (install) {
    const fieldSpecs = circularFields(install);
    if (level.startFieldFree === true) {
      const pull = spaceFieldPullAt(fieldSpecs, start);
      if (pull.magnitude > 1e-6) {
        issues.push(`start pocket has ambient pull ${pull.magnitude.toFixed(3)} (expected 0)`);
      }
    }
    if (level.startZone === 'insulated' && typeof level.zoneAt === 'function'
      && level.zoneAt(start.x, start.z) !== 'insulated') {
      issues.push('start pocket is not the authored 100%-grip insulated zone');
    }

    // 3. Calm debris pockets: zero ambient pull at rest (R11), capped loose debris.
    for (const pocket of pockets) {
      const pull = spaceFieldPullAt(fieldSpecs, pocket);
      if (pull.magnitude > 1e-6) {
        issues.push(`debris pocket ${pocket.id || '?'} has ambient pull ${pull.magnitude.toFixed(3)}`);
      }
      if (pocket.pull && Number.isFinite(pocket.pull) && Math.abs(pocket.pull) > 1e-6) {
        issues.push(`debris pocket ${pocket.id || '?'} declares nonzero pull`);
      }
    }
    const declaredCap = Number.isFinite(level.maxDebris) ? level.maxDebris : pockets.length * 6;
    metrics.looseDebris = Math.min(MAX_LOOSE_DEBRIS, declaredCap);
    if (declaredCap > MAX_LOOSE_DEBRIS) {
      issues.push(`loose debris cap ${declaredCap} exceeds ${MAX_LOOSE_DEBRIS}`);
    }

    // 4. Shop aprons.
    for (const shop of floorShops(floorPlan)) {
      const x = at.x + finite(shop.x);
      const z = at.z + finite(shop.z);
      for (const box of boxes) {
        if (pointBoxDistance(x, z, box) < SHOP_CLEARANCE_WU) {
          issues.push(`shop ${shop.id} has less than ${SHOP_CLEARANCE_WU} WU clearance`);
          break;
        }
      }
    }

    // 5. Gate runways: 260 long x 120 wide, inside the room and clear of every static hull.
    for (const gate of gates) {
      const dir = gate.dir || { x: 0, z: 1 };
      const perp = { x: -dir.z, z: dir.x };
      const samples = [
        [0, 0], [0.32, 0], [0.66, 0], [1, 0],
        [0.5, -GATE_HALF_WIDTH_WU], [0.5, GATE_HALF_WIDTH_WU],
      ];
      for (const [t, lateral] of samples) {
        const px = gate.pos.x + dir.x * GATE_RUNWAY_WU * t + perp.x * lateral;
        const pz = gate.pos.z + dir.z * GATE_RUNWAY_WU * t + perp.z * lateral;
        if (Math.abs(px - at.x) > level.halfX || Math.abs(pz - at.z) > level.halfZ) {
          issues.push(`gate ${gate.id || '?'} runway leaves the room`);
          break;
        }
        let blocked = false;
        for (const box of boxes) {
          if (pointBoxDistance(px, pz, box) <= 0) { blocked = true; break; }
        }
        if (blocked) {
          issues.push(`gate ${gate.id || '?'} runway is blocked by a static hull`);
          break;
        }
      }
    }

    // 6. Primary lanes: authored `lanePairs` (or every landmark pair) must be clear, or a
    // ship must be able to fly round what stands there. A channel lane may declare its own narrower
    // clear width; open-space lanes use the 420 WU standard.
    const landmarks = Array.isArray(level.landmarks) ? level.landmarks : [];
    const routeOut = { x: 0, z: 0 };
    const lanePairs = Array.isArray(level.lanePairs) && level.lanePairs.length > 0
      ? level.lanePairs
      : (() => {
        const pairs = [];
        for (let i = 0; i < landmarks.length; i++) {
          for (let j = i + 1; j < landmarks.length; j++) pairs.push({ a: landmarks[i], b: landmarks[j] });
        }
        return pairs;
      })();
    for (const pair of lanePairs) {
      const a = pair.a;
      const b = pair.b;
      const required = Number.isFinite(pair.clearanceWu) ? pair.clearanceWu : LANE_CLEARANCE_WU;
      metrics.lanes++;
      let minClear = Infinity;
      for (const box of boxes) {
        minClear = Math.min(minClear, segmentBoxDistance(a.x, a.z, b.x, b.z, box));
      }
      const routed = spaceLevelRoute(level, a.x, a.z, b.x, b.z, routeOut);
      if (routed) metrics.routedLanes++;
      if (minClear < required && !routed) {
        issues.push(`lane ${a.id || pair.id || '?'}->${b.id || '?'} is ${Math.round(minClear)} WU clear and has no way round`);
      }
    }

    // 7. Install caps and the stock arena-module contract.
    const installedFields = install.fields || [];
    const toys = install.toys || [];
    metrics.fieldSlots = installedFields.length;
    metrics.toys = toys.length;
    if (installedFields.length > 2) issues.push(`install uses ${installedFields.length} field slots (max 2)`);
    if (installedFields.length > FIELD_MAX_ACTIVE) issues.push('install exceeds the global field cap');
    if (toys.length > ARENA_TOY_MAX) issues.push(`install uses ${toys.length} toys (max ${ARENA_TOY_MAX})`);
    const bossRole = level.bossRole || { id: 'space_warden', hullId: 'dreadnought_boss', role: 'elite', law: level.id };
    const module = {
      id: level.id || level.arenaId,
      law: level.law || (level.arenaId === 'cryo_drift' ? 'freeze' : 'pull'),
      planInstall: installPlanner,
      bossRole,
      fieldBudget: 2,
    };
    const verdict = validateArenaModule(module);
    if (!verdict.ok) {
      for (const issue of verdict.issues) issues.push(`validateArenaModule: ${issue.path || ''} ${issue.message || issue.code || ''}`.trim());
    }
  } else if (installPlanner) {
    issues.push('idle install could not be planned');
  }

  // 8. Lights and the ring ban.
  if (metrics.lights > MAX_NOCTURNE_LIGHTS) {
    issues.push(`level requests ${metrics.lights} stationary lights (max ${MAX_NOCTURNE_LIGHTS})`);
  }
  const geometryKinds = [
    ...(Array.isArray(level.geometryKinds) ? level.geometryKinds : []),
    ...(createStage && typeof createStage === 'function'
      ? (() => {
        try {
          const stage = createStage({ arenaId: level.arenaId || level.id, level, omitDeck: true });
          return Array.isArray(stage?.geometryKinds) ? stage.geometryKinds : [];
        } catch (error) {
          issues.push(`createStage threw: ${String(error && error.message || error)}`);
          return [];
        }
      })()
      : []),
  ];
  for (const kind of geometryKinds) {
    if (/ringgeometry|torusgeometry/i.test(String(kind))) {
      issues.push(`stage emits ${kind}; open-space arenas never draw rings`);
    }
  }
  for (const toy of install?.toys || []) {
    if (/ring|torus/i.test(String(toy.kind || toy.id || ''))) {
      issues.push(`install emits a ring-shaped toy: ${toy.id || toy.kind}`);
    }
  }

  return { ok: issues.length === 0, issues, metrics };
}
