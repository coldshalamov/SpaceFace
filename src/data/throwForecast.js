// The thrown aggregate's forecast, as preview plans (packet 05). Gyre's armed release and the Pull
// collector's focused release both draw their line through here, so they cannot disagree.
//
// Faithful by construction: the initial state comes from the launch plan's own `burstPlan`, the
// collision shape is the ball's real collider radius, and every field force is the owner's kernel
// sample for THIS ball (mass-shrug and velocity gate included) — see src/matter/aggregateTrajectory.js
// for the integrator. The result is labelled conditional: moving bodies and expiring fields change it.
//
// Read-only. Body queries run readOnly (no promotion, no budget), buffers are module-level and reused,
// and candidates are filtered to a corridor along the line and capped, so holding the key costs a
// bounded amount per plan at the preview cadence.

import { GYRE_SNARE as D } from './gyreSnare.js';
import { fieldContainsPoint, sampleFieldAcceleration } from '../core/fields/fieldKernel.js';
import { activeFieldSnapshot, fieldBodyProfile, fieldVelocityTermApplies } from '../core/fields/fieldReadModel.js';
import { queryPhysicalBodies } from '../combat/physicalEffects.js';
import { launchPlan, burstPlan, springAccel } from '../matter/aggregateMass.js';
import { predictTrajectory, createTrajectoryBuffer, TRAJECTORY_BUDGET } from '../matter/aggregateTrajectory.js';
import { knotThrowDirection } from '../matter/collectorKnot.js';
import { COLLECTOR_KNOT } from './collectorKnot.js';
import { oneFeelPhaseAt } from './swarmFeelProfile.js';
import { LAGRANGE_RIDE_SPEED, lagrangeCoreField, lagrangeStarAimed, startLagrangeRide, stepLagrangeRide } from '../systems/lagrangeCrucible.js';
import { SIM_DT } from '../core/clock.js';
import { numberOr } from '../core/math.js';

export const FORECAST_NOTE = 'Forecast — moving bodies and fields change it';
const CORRIDOR_PAD_WU = 90;       // how far off the line a body is still swept
const COLLIDER_TYPES = new Set(['ship', 'drone', 'asteroid', 'prop', 'wreck', 'station', 'structure', 'payload', 'gate']);

const simNow = (state) => (Number.isFinite(state && state.simTime) ? state.simTime : ((state && state.tick) || 0) / 60);

const _buf = createTrajectoryBuffer();
const _query = [];
const _P = { x: 0, z: 0 };
const _V = { x: 0, z: 0 };
const _inside = [];
const _profile = {};
const _cands = [];

const _spring = { ax: 0, az: 0 };
const _ride = { x: 0, z: 0 };

/**
 * Run the release the way execution runs it, from the ball's CURRENT state: `coilTicks` ticks of the
 * coil spring toward the frozen aim axis (Gyre only; 0 for a knot that is thrown where it sits), then
 * the burst's per-tick impulses from `burstPlan` — the same plan, the same spring law, the same fixed
 * step. `carrier` ({pos, vel}) is the ship, assumed to hold its velocity (the forecast is conditional).
 * Returns { x, z, vx, vz }: where the ball is, and how fast, when the burst has finished.
 */
export function simulateRelease(ball, carrier, dir, plan, coil, out = { x: 0, z: 0, vx: 0, vz: 0 }) {
  const dt = 1 / 60;
  const mass = Math.max(1e-9, numberOr(ball.mass, 1));
  let px = ball.x, pz = ball.z, vx = ball.vx, vz = ball.vz;
  const cvx = carrier ? numberOr(carrier.vx) : 0, cvz = carrier ? numberOr(carrier.vz) : 0;
  const ticks = coil ? Math.max(0, coil.ticks | 0) : 0;
  for (let i = 0; i < ticks; i++) {
    const tx = carrier.x + cvx * i * dt + dir.x * coil.reach;
    const tz = carrier.z + cvz * i * dt + dir.z * coil.reach;
    springAccel(px, pz, vx, vz, tx, tz, cvx, cvz, coil.k, coil.damping, coil.maxAccel, _spring);
    vx += _spring.ax * dt; vz += _spring.az * dt;
    px += vx * dt; pz += vz * dt;
  }
  const burst = burstPlan({ mass, dir, coreVel: { x: vx, z: vz }, refVel: { x: cvx, z: cvz }, speed: plan.speed, ticks: plan.ticks });
  for (let k = 0; k < plan.ticks; k++) {
    const jx = burst.perTick.x + (k === 0 ? burst.lateral.x : 0);
    const jz = burst.perTick.z + (k === 0 ? burst.lateral.z : 0);
    vx += jx / mass; vz += jz / mass;
    px += vx * dt; pz += vz * dt;
  }
  out.x = px; out.z = pz; out.vx = vx; out.vz = vz;
  return out;
}

function liveFields(state) {
  const snap = activeFieldSnapshot(state);
  const out = [];
  for (let i = 0; i < snap.length; i++) if (snap[i] && !snap[i].thermal) out.push(snap[i]);
  return out;
}

/**
 * A deployed Pull or Shove punches, fades and ends on its own schedule. Read that schedule ahead of
 * time, so the drawn path stops bending when the field does. Fields without one keep today's values.
 */
function scheduledFields(state, live) {
  const deployed = state.fields && state.fields.deployed;
  let any = false;
  const rows = live.map((field) => {
    const dep = deployed && deployed[field.id];
    const phases = dep && dep.swarmFeelPhases;
    if (!phases && !Number.isFinite(field.expireAt)) return { field, dep: null, phases: null, endsAt: Infinity };
    any = true;
    return { field: phases ? { ...field } : field, dep, phases,
      endsAt: dep && Number.isFinite(dep.expireAt) ? dep.expireAt : numberOr(field.expireAt, Infinity) };
  });
  return any ? rows : null;
}

function readSchedule(row, at) {
  const { field, dep, phases } = row;
  const phase = oneFeelPhaseAt(phases, Math.max(0, at - numberOr(dep.deployedAt, field.createdAt)));
  field.strength = numberOr(dep.baseStrength, field.strength) * phase.strengthMult;
  field.damping = numberOr(dep.baseDamping, field.damping) * phase.dampingMult;
  field.falloff = Number.isFinite(phase.falloff) ? phase.falloff : numberOr(dep.baseFalloff, field.falloff);
}

/**
 * Forecast a thrown ball. `ball` = the live core entity (read only); `start` = { x, z } where the
 * integration begins and `exit` = { x, z } the velocity there. `opts.steer(x, z, vx, vz, t, out)` adds the
 * turn of a throw that is on its way to the body `opts.goalId` to out.ax and out.az. `opts.afterS` is
 * how long from now the flight starts (a coil and burst come first). Returns
 * `{ points: [x0,z0,…], hit: {id,t,x,z,relSpeed}|null, moves: [], endT, conditional: true }` or null.
 */
export function forecastThrow(state, ball, start, exit, opts = {}) {
  if (!state || !ball || !start || !exit) return null;
  const radius = Math.max(1, numberOr(ball.physicsBody && ball.physicsBody.radius, numberOr(ball.radius, 8)));
  const speed = Math.hypot(exit.x, exit.z);
  if (!(speed > 1e-3)) return null;
  const horizonS = TRAJECTORY_BUDGET.horizonS;

  const live = liveFields(state);
  // In the Rift a throw goes round the core, so nothing beside its first heading is out of its way.
  const core = lagrangeCoreField(state, live);

  // Candidate corridor along the straight line, widened for the ball and the pad.
  const reach = (core ? Math.max(speed, LAGRANGE_RIDE_SPEED) : speed) * horizonS;
  const ux = exit.x / speed, uz = exit.z / speed;
  // So does one that is being steered.
  const turns = !!(core || opts.steer);
  const mid = turns ? start : { x: start.x + ux * reach * 0.5, z: start.z + uz * reach * 0.5 };
  queryPhysicalBodies(state, mid, (turns ? reach : reach * 0.5) + radius + CORRIDOR_PAD_WU, null, _query, { readOnly: true });
  _cands.length = 0;
  const skip = opts.skipIds || null;
  for (let i = 0; i < _query.length; i++) {
    const e = _query[i];
    if (!e || e.alive === false || !e.pos || e.id === ball.id || e.id === state.playerId) continue;
    if (skip && skip.has(e.id)) continue;
    if (!COLLIDER_TYPES.has(e.type) || e.collides === false) continue;
    if (e.physicsBody && e.physicsBody.material === 'sensor') continue;
    if (e.data && (e.data.gyreLaunched || e.data.gyreCore || e.data.collectorCore)) continue; // another aggregate: a ghost in the forecast
    const rx = e.pos.x - start.x, rz = e.pos.z - start.z;
    // A fresh cell can already be inside the circle drawn round several
    // attached wrecks. The real seats leave gaps. This is no new impact at
    // release. A separate cell farther along the flight still gets a test.
    if (opts.aboard > 0 && e.type === 'payload' && e.data?.payloadType === 'charge_cell'
      && rx * rx + rz * rz <= (radius + numberOr(e.radius)) ** 2) continue;
    const along = e.id === opts.goalId ? 0 : turns ? Math.hypot(rx, rz) : rx * ux + rz * uz;
    const across = Math.abs(rx * uz - rz * ux);
    const er = Math.max(1, numberOr(e.physicsBody && e.physicsBody.radius, numberOr(e.radius, 8)));
    if (along < -er - radius || along > reach + er + radius) continue;
    if (!turns && across > radius + er + CORRIDOR_PAD_WU) continue;
    _cands.push({
      id: e.id, x: e.pos.x, z: e.pos.z, vx: numberOr(e.vel && e.vel.x), vz: numberOr(e.vel && e.vel.z),
      radius: er, along, type: e.type, anchored: e.type === 'station' || e.type === 'gate',
    });
  }
  _query.length = 0;
  _cands.sort((a, b) => a.along - b.along);
  if (_cands.length > TRAJECTORY_BUDGET.maxBodies) _cands.length = TRAJECTORY_BUDGET.maxBodies;

  // The same field kernel the ball feels in execution, sampled per fixed step.
  const intoStar = !!core && lagrangeStarAimed(state, core.center);
  let fieldAccel = null, ride = null, rideFrom = Infinity, rideTo = Infinity;
  if (live.length) {
    const profile = fieldBodyProfile(ball, state, _profile);
    const gated = fieldVelocityTermApplies(ball, profile);
    const now = simNow(state) + numberOr(opts.afterS);
    const timed = scheduledFields(state, live);
    fieldAccel = (x, z, vx, vz, t, out) => {
      _inside.length = 0;
      for (let j = 0; j < live.length; j++) {
        const row = timed && timed[j], field = row ? row.field : live[j];
        if ((row && now + t >= row.endsAt) || !fieldContainsPoint(field, x, z)) continue;
        if (row && row.phases) readSchedule(row, now + t);
        _inside.push(field);
      }
      if (!_inside.length) { out.ax = 0; out.az = 0; return out; }
      _P.x = x; _P.z = z; _V.x = vx; _V.z = vz;
      sampleFieldAcceleration(_P, gated ? _V : null, _inside, now + t, profile, out);
      if (core && rideTo === Infinity) {
        const dx = x - core.center.x, dz = z - core.center.z;
        if (!ride && (ride = startLagrangeRide(dx, dz, vx, vz))) rideFrom = t;
        const went = ride && stepLagrangeRide(ride, dx, dz, vx, vz, SIM_DT, _ride, intoStar);
        if (went) { out.ax += (_ride.x - vx) / SIM_DT; out.az += (_ride.z - vz) / SIM_DT; }
        if (ride && went !== 'round') rideTo = t;
      }
      return out;
    };
  }

  // A throw that is being sent somewhere turns as it flies.
  const steer = opts.steer || null, field = fieldAccel;
  if (steer) {
    fieldAccel = (x, z, vx, vz, t, out) => {
      if (field) field(x, z, vx, vz, t, out); else { out.ax = 0; out.az = 0; }
      return steer(x, z, vx, vz, t, out);
    };
  }

  predictTrajectory({ x: start.x, z: start.z, vx: exit.x, vz: exit.z, radius },
    { fieldAccel, bodies: _cands, horizonS }, _buf);
  if (!_buf.valid || _buf.count < 2) return null;
  const points = new Array(_buf.count * 2);
  for (let i = 0; i < points.length; i++) points[i] = _buf.points[i];
  const im = _buf.impact;
  return {
    points,
    hit: im.hit ? { id: im.id, t: im.t, x: im.x, z: im.z, relSpeed: im.relSpeed } : null,
    hitBody: im.hit && im.index >= 0 ? _cands[im.index] : null,
    endT: _buf.endT, fieldAware: _buf.fieldAware, conditional: true, radius,
    rideFrom, rideTo, // when it is on its way round Lagrange's core
  };
}

function throwMoves(forecast) {
  if (!forecast || !forecast.hit || !forecast.hitBody) return [];
  const b = forecast.hitBody;
  const h = forecast.hit;
  // The struck body, with an arrow along the ball's heading: where the throw would push it.
  const n = forecast.points.length;
  const dx = forecast.points[n - 2] - forecast.points[n - 4];
  const dz = forecast.points[n - 1] - forecast.points[n - 3];
  const len = Math.hypot(dx, dz) || 1;
  const reachWu = Math.min(80, 20 + h.relSpeed * 0.15);
  return [{
    id: b.id, x: b.x, z: b.z, radius: b.radius,
    path: [b.x, b.z, b.x + (dx / len) * reachWu, b.z + (dz / len) * reachWu],
    toX: b.x + (dx / len) * reachWu, toZ: b.z + (dz / len) * reachWu,
    shrug: b.anchored === true, marked: !b.anchored,
  }];
}

/** The preview plan for Gyre's armed release (HOLD): the throw leaves along the nose from the coil point. */
export function planGyreThrow(state, player) {
  const g = state && state.gyreSnare;
  if (!g || g.phase !== 'holding' || g.coreId == null) return null;
  const core = state.entities && state.entities.get(g.coreId);
  if (!core || core.alive === false || !core.pos) return null;
  const mass = numberOr(g.clumpMass, numberOr(core.physicsBody && core.physicsBody.mass, 1));
  const radius = numberOr(g.clumpRadius, numberOr(core.physicsBody && core.physicsBody.radius, 8));
  const rot = numberOr(player.rot);
  const dir = { x: Math.cos(rot), z: Math.sin(rot) };
  const plan = launchPlan(mass, D);
  const carrier = { x: numberOr(player.pos.x), z: numberOr(player.pos.z), vx: numberOr(player.vel && player.vel.x), vz: numberOr(player.vel && player.vel.z) };
  // The coil pulls the ball onto the frozen aim axis; the burst then fires — both run from the ball's
  // REAL position and velocity, with the same spring and burst plan as execution.
  const pullWu = Math.max(D.launchWindupPullWu, radius * 0.4);
  const landed = simulateRelease(
    { x: core.pos.x, z: core.pos.z, vx: numberOr(core.vel && core.vel.x), vz: numberOr(core.vel && core.vel.z), mass },
    carrier, dir, plan,
    { ticks: plan.windupTicks, reach: D.mawDist - pullWu, k: D.launchWindupSpringK, damping: D.launchWindupDamping, maxAccel: D.launchWindupMaxAccel || D.holdMaxAccel },
  );
  const coil = { x: core.pos.x, z: core.pos.z };
  const start = { x: landed.x, z: landed.z };
  const exit = { x: landed.vx, z: landed.vz };
  const forecast = forecastThrow(state, core, start, exit, { afterS: (plan.windupTicks + plan.ticks) * SIM_DT });
  if (!forecast) return null;
  const areas = [{ kind: 'route', role: 'route', points: [coil.x, coil.z, ...forecast.points] }];
  return {
    center: { x: coil.x, z: coil.z }, radius, areas, moves: throwMoves(forecast), blocked: null,
    note: forecast.hit ? `${FORECAST_NOTE} · strike in ${forecast.hit.t.toFixed(1)}s` : FORECAST_NOTE,
    forecast,
  };
}

/**
 * The preview plan for a collector knot's focused release: it leaves from where it physically is,
 * along `dir`, at the plan speed — no coil, no carrier frame.
 */
export function planKnotThrow(state, knot, dir, tuning) {
  if (!knot || !knot.pos || !dir) return null;
  const mass = numberOr(knot.physicsBody && knot.physicsBody.mass, 1);
  const plan = launchPlan(mass, tuning);
  const landed = simulateRelease(
    { x: knot.pos.x, z: knot.pos.z, vx: numberOr(knot.vel && knot.vel.x), vz: numberOr(knot.vel && knot.vel.z), mass },
    null, dir, plan, null,
  );
  const forecast = forecastThrow(state, knot, { x: landed.x, z: landed.z }, { x: landed.vx, z: landed.vz }, { afterS: plan.ticks * SIM_DT });
  if (!forecast) return null;
  const areas = [{ kind: 'route', role: 'route', points: [knot.pos.x, knot.pos.z, ...forecast.points] }];
  return {
    center: { x: knot.pos.x, z: knot.pos.z }, radius: forecast.radius, areas, moves: throwMoves(forecast), blocked: null,
    note: forecast.hit ? `${FORECAST_NOTE} · strike in ${forecast.hit.t.toFixed(1)}s` : FORECAST_NOTE,
    forecast, plan,
  };
}

const _knotDir = { x: 1, z: 0 };

/**
 * The held Pull key with a collector knot: the focused release. The forecast leaves from where the
 * knot physically is toward the aim point; the plan is dimmed with its reason when the throw would be
 * refused (out of reach, not enough charge), so the key answers before it is released.
 */
export function planCollectorRelease(state, player) {
  const c = state && state.fieldsRuntime && state.fieldsRuntime.collector;
  if (!c || !c.fitted || !c.ready || c.coreId == null) return null;
  const core = state.entities && state.entities.get(c.coreId);
  if (!core || core.alive === false || !core.pos) return null;
  const dir = knotThrowDirection(state, player, core.pos, _knotDir);
  const plan = planKnotThrow(state, core, { x: dir.x, z: dir.z }, COLLECTOR_KNOT);
  if (!plan) return null;
  const reach = Math.hypot(core.pos.x - player.pos.x, core.pos.z - player.pos.z);
  const cap = typeof player.cap === 'number' && Number.isFinite(player.cap) ? player.cap
    : (player.data && player.data.derived && player.data.derived.cap) || 0;
  let blocked = null;
  if (reach > COLLECTOR_KNOT.focusRange) blocked = 'Knot is out of reach — close in to throw it';
  else if (cap < c.cost) blocked = `Needs ${Math.ceil(c.cost)} charge to throw — you have ${Math.floor(cap)}`;
  return {
    ...plan, blocked,
    note: `KNOT ${Math.round(c.mass)} t · release to throw · ${Math.ceil(c.cost)} charge · ${plan.note}`,
  };
}
