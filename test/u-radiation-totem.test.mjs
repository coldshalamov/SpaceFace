// fh2-u-radiation-totem — a towable Radiation Source on the ordinary route: the space totem director
// places it in Lagrange, the Line latches it, and its field doses every hull inside the reach —
// the carrier included while it is carried. Driven through the real producers: the real
// survivalArena host (which runs the hazard director), the real 'run:wavePlanned' install, the real
// attachment authority for the Line and combat's single damage route for every dose.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { runSession } from '../src/systems/runSession.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import { spaceFieldPullAt } from '../src/data/swarmSpaceLevels.js';
import { RADIATION_SOURCE } from '../src/data/hazardTotems.js';
import { HAZARD_DOSE_EVENT, HAZARD_MODE_EVENT } from '../src/systems/hazardTotems.js';
import { installHazardTotemVisuals, updateHazardTotemVisuals } from '../src/render/vfx/hazardArcVfx.js';

const ARENA = 'lagrange_crucible';
const PILOT_HULL = 300;
const EVENTS = ['combat:damage', HAZARD_DOSE_EVENT, HAZARD_MODE_EVENT, 'swarm:teach'];

const fields = { name: 'fields', init() { this.rows = new Map(); },
  registerEnvironmental(s) { this.rows.set(s.id, { ...s }); return this.rows.get(s.id); },
  registerExternal(s) { return this.registerEnvironmental(s); },
  updateExternal(id, patch) { const row = this.rows.get(id); if (row) Object.assign(row, patch); return row; },
  unregisterExternal(id) { return this.rows.delete(id); }, hasExternal(id) { return this.rows.has(id); } };

/** A Lagrange Swarm round on the real survivalArena + combat kernel, with the round installed. */
function fixture(t) {
  const sim = createSimulation({ seed: 11, systems: [fields, runSession, survivalArena] });
  t.after(() => sim.dispose());
  const { state, bus, helpers } = sim;
  helpers.combatPhysics = { createAttachment: () => ({ id: 'joint' }), cutAttachment: () => true };
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, radius: 14, mass: 36, hull: PILOT_HULL, hullMax: PILOT_HULL });
  state.playerId = pilot.id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 11 }),
    arenaId: ARENA, phase: 'wave_intro', wave: 1 };
  const arena = sim.registry.get('survivalArena');
  const events = [];
  for (const name of EVENTS) bus.on(name, (payload) => events.push({ name, payload: structuredClone(payload) }));
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: 11, arenaId: ARENA, wave: 1 }), tick: state.tick });
  state.run.phase = 'active';
  noteSwarmPilotAction(state);
  const source = state.entityList.find((e) => e.data?.hazardTotem === 'radiation');
  const kernel = getCombatKernel(sim.registry.ctx);
  const step = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) { state.tick++; state.simTime += SIM_DT; arena.update(SIM_DT, state); }
  };
  const body = (team, offsetX, extra = {}) => sim.spawn({ type: 'drone', team,
    pos: { x: source.pos.x + offsetX, z: source.pos.z }, vel: { x: 0, z: 0 }, radius: 8, mass: 25,
    hull: extra.hull ?? 5000, hullMax: extra.hull ?? 5000, shield: 0, shieldMax: 0,
    data: { ai: { huntPlayer: true }, ...(extra.data || {}) } });
  const stand = (offsetX) => { pilot.pos.x = source.pos.x + offsetX; pilot.pos.z = source.pos.z; };
  const hitsOn = (id) => events.filter((e) => e.name === 'combat:damage' && e.payload.targetId === id);
  const ticksOf = () => events.filter((e) => e.name === HAZARD_DOSE_EVENT);
  const latch = () => {
    const line = kernel.attachments.create({ defId: 'tether_standard', ownerId: pilot.id, targetId: source.id });
    assert.equal(line.ok, true, line.reason);
    return line;
  };
  return { state, pilot, source, kernel, step, body, stand, hitsOn, ticksOf, latch, events };
}

/** The dose the row's falloff names for a body `offsetX` from the source in `tune`. */
function doseAt(tune, offsetX) {
  return tune.damage * (1 - (1 - tune.edgeShare) * (offsetX / tune.reachWu));
}

test('the space totem director places a latchable Radiation Source on a field-free stand in Lagrange', (t) => {
  const h = fixture(t);
  assert.ok(h.source, 'the source spawns with the round, no switch touched');
  const level = activeSwarmSpaceLevel(h.state);
  assert.deepEqual({ x: h.source.pos.x - level.at.x, z: h.source.pos.z - level.at.z }, { x: 10, z: -220 });
  assert.ok(level.fieldSpot(h.source.pos.x, h.source.pos.z, RADIATION_SOURCE.radius), 'loose matter rests at zero pull');
  assert.equal(spaceFieldPullAt([level.ambient.core, level.ambient.planet], h.source.pos).magnitude, 0);
  assert.equal(h.source.mass, RADIATION_SOURCE.mass);
  assert.equal(h.source.data.hazardTotemSpot, 'radiation_north');
  assert.equal(h.source.data.displayName, 'Radiation Source');
  assert.equal(h.source.data.masslineTetherable, true);
  h.latch();
  h.step(3);
  const mode = h.events.find((e) => e.name === HAZARD_MODE_EVENT && e.payload.kind === 'radiation');
  assert.deepEqual([mode.payload.mode, mode.payload.latched, mode.payload.reachWu],
    ['charged', true, RADIATION_SOURCE.charged.reachWu], 'the mode row the picture reads carries the charged reach');
});

test('dormant: the field ticks on its heartbeat and doses only hostiles inside the reach', (t) => {
  const h = fixture(t);
  const near = h.body(1, 40);
  const edge = h.body(1, 110);
  const far = h.body(1, 900);
  const ally = h.body(0, 60);
  h.stand(60);                       // the pilot stands inside the dormant field
  const hull = { pilot: h.pilot.hull, far: far.hull, ally: ally.hull };
  h.step(95);                        // one dormant period (1.5 s) and a little more
  const ticks = h.ticksOf();
  assert.equal(ticks.length, 1, 'one tick per period');
  assert.deepEqual([ticks[0].payload.charged, ticks[0].payload.reachWu], [false, RADIATION_SOURCE.dormant.reachWu]);
  const hit = h.hitsOn(near.id);
  assert.equal(hit.length, 1, 'the hostile in reach is dosed once');
  assert.equal(hit[0].payload.attackerId, h.source.id, 'a source standing alone is its own hit');
  assert.equal(hit[0].payload.origin?.kind, 'hazard_dose');
  // The dose is the row's falloff; the hull loss is that dose through combat's ordinary channel routing.
  assert.ok(Math.abs(ticks[0].payload.hits.find((row) => row.id === near.id).dose - doseAt(RADIATION_SOURCE.dormant, 40)) < 1e-9, 'the dose at 40 WU');
  assert.ok(Math.abs(ticks[0].payload.hits.find((row) => row.id === edge.id).dose - doseAt(RADIATION_SOURCE.dormant, 110)) < 1e-9, 'the dose falls off toward the edge');
  const nearLoss = 5000 - near.hull;
  const edgeLoss = 5000 - edge.hull;
  assert.ok(nearLoss > 0 && edgeLoss > 0, 'both doses reach the hull');
  assert.ok(Math.abs(nearLoss / edgeLoss - doseAt(RADIATION_SOURCE.dormant, 40) / doseAt(RADIATION_SOURCE.dormant, 110)) < 1e-6,
    `nearer bodies take more (${nearLoss.toFixed(3)} vs ${edgeLoss.toFixed(3)})`);
  assert.equal(h.hitsOn(far.id).length, 0, 'a far body takes none');
  assert.equal(far.hull, hull.far);
  assert.equal(h.hitsOn(h.pilot.id).length, 0, 'nobody is carrying it: the pilot is not dosed');
  assert.equal(h.pilot.hull, hull.pilot);
  assert.equal(ally.hull, hull.ally, 'an ally inside the dormant field is untouched');
});

test('on the Line: the carrier and a nearby hostile both take ticks, credited to the carrier; a far body takes none', (t) => {
  const h = fixture(t);
  h.stand(-100);                     // the source trails about 100 WU behind its carrier
  const near = h.body(1, 50);
  const far = h.body(1, 900);
  const farHull = far.hull;
  h.step(30);
  assert.equal(h.hitsOn(h.pilot.id).length, 0, 'alone, the source never doses the pilot');
  const line = h.latch();
  h.step(12);                        // the latch pulls the first tick in (0.15 s)
  const carrier = h.hitsOn(h.pilot.id);
  const hostile = h.hitsOn(near.id);
  assert.equal(carrier.length, 1, 'the carrier takes the tick');
  assert.equal(hostile.length, 1, 'the hostile takes the tick');
  assert.equal(carrier[0].payload.attackerId, h.pilot.id, 'the carrier is credited as the source');
  assert.equal(hostile[0].payload.attackerId, h.pilot.id, 'the kill is the pilot\'s');
  assert.equal(carrier[0].payload.origin?.kind, 'hazard_dose');
  assert.ok(h.pilot.hull < PILOT_HULL, 'the honest price lands on the pilot\'s hull');
  assert.ok(near.hull < 5000, 'and the crowd pays too');
  const tick = h.ticksOf().pop().payload;
  assert.deepEqual([tick.charged, tick.reachWu], [true, RADIATION_SOURCE.charged.reachWu]);
  assert.deepEqual(tick.hits.map((hit) => [hit.id, hit.carrier]), [[near.id, false], [h.pilot.id, true]], 'hostiles first, the carrier last');
  assert.ok(Math.abs(tick.hits[0].dose - doseAt(RADIATION_SOURCE.charged, 50)) < 1e-9);
  assert.ok(Math.abs(tick.hits[1].dose - doseAt(RADIATION_SOURCE.charged, 100)) < 1e-9, 'the carrier takes the same falloff as anyone');
  // Charged is a fast clock: about one tick every half second.
  const before = h.ticksOf().length;
  h.step(61);
  assert.equal(h.ticksOf().length - before, 2);
  assert.equal(h.hitsOn(far.id).length, 0, 'a far body takes none');
  assert.equal(far.hull, farHull);
  h.kernel.attachments.cut(line.attachment.id, h.pilot.id, 'pilot');
  h.step(Math.round(2.2 / SIM_DT));  // through the 2 s afterglow, back to dormant
  const last = h.ticksOf().pop().payload;
  assert.equal(last.charged, false);
  assert.deepEqual(last.hits.map((hit) => hit.id), [near.id], 'released, the source doses hostiles only');
  assert.equal(h.hitsOn(near.id).pop().payload.attackerId, h.source.id, 'credited to itself again');
});

test('identical director runs dose identically', (t) => {
  const run = () => {
    const h = fixture(t);
    h.stand(-100);
    const near = h.body(1, 50);
    const edge = h.body(1, 200);
    h.latch();
    const digest = [];
    for (let i = 0; i < 150; i++) {
      h.step();
      digest.push([h.pilot.hull, near.hull, edge.hull].map((v) => v.toFixed(6)).join('|'));
    }
    assert.ok(digest.some((row, i) => i > 0 && row !== digest[i - 1]), 'the field is ticking');
    return digest;
  };
  assert.deepEqual(run(), run());
});

test('the field reads through the real totem visual factory on the events the director really sends', (t) => {
  const h = fixture(t);
  h.stand(-100);
  h.body(1, 50);
  const vf = installHazardTotemVisuals({ build: () => { throw new Error('the factory must not build a hazard'); } });
  const root = vf.build(h.source);
  assert.equal(root.name, 'HazardRadiationSource');
  assert.ok(root.getObjectByName('source-mark') && root.getObjectByName('source-rods'), 'the cask, its rods and its mark');
  const scene = new THREE.Scene();
  scene.add(root);
  const handlers = new Map();
  const bus = { on(e, f) { (handlers.get(e) || handlers.set(e, []).get(e)).push(f); return () => {}; },
    emit(e, p) { for (const f of handlers.get(e) || []) f(p); } };
  const host = { scene, bus, state: h.state };
  let now = 100;
  const run = (seconds) => { for (let i = 0; i < seconds * 60; i++) { now += 1 / 60; updateHazardTotemVisuals(host, now, 1 / 60, null); } };
  const field = root.getObjectByName('hazard-radiation-field');
  const pulse = root.getObjectByName('hazard-radiation-pulse');
  assert.ok(field && pulse);
  const forward = (name) => { for (const e of h.events.filter((row) => row.name === name)) bus.emit(name, e.payload); };
  root.rotation.set(0.4, 0.9, 0.2);  // a tumbling body must not tilt the field
  run(1);
  assert.ok(Math.abs(field.scale.x / 2 - RADIATION_SOURCE.dormant.reachWu) < 0.5, 'dormant haze spans the dormant reach');
  assert.equal(pulse.scale.x, RADIATION_SOURCE.dormant.reachWu);
  assert.equal(pulse.material.opacity, .46, 'warning bands are steady before a dose');
  h.step(95);                        // one real dormant tick
  assert.equal(h.ticksOf().length, 1);
  forward(HAZARD_DOSE_EVENT);
  run(0.3);
  assert.equal(pulse.scale.x, RADIATION_SOURCE.dormant.reachWu, 'a dose never moves the danger boundary');
  assert.equal(pulse.material.opacity, h.ticksOf()[0].payload.hits.some(hit => hit.applied > 0) ? .52 : .26);
  run(1.2);
  assert.equal(pulse.material.opacity, .46, 'the dose fades back to the steady warning');
  assert.equal(pulse.scale.x, RADIATION_SOURCE.dormant.reachWu);
  // The real latch edge: the sim's own mode row widens the haze.
  const mark = h.events.length;
  h.latch();
  h.step(3);
  forward(HAZARD_MODE_EVENT);
  assert.ok(h.events.slice(mark).some((e) => e.name === HAZARD_MODE_EVENT && e.payload.mode === 'charged'));
  run(2);
  assert.ok(Math.abs(field.scale.x / 2 - RADIATION_SOURCE.charged.reachWu) < 2, 'charged haze eases out to the charged reach');
  assert.ok(field.material.opacity > 0.065, 'and burns brighter on the line');
  const worldQ = new THREE.Quaternion();
  root.getObjectByName('hazard-radiation-fx').getWorldQuaternion(worldQ);
  assert.ok(Math.abs(worldQ.x) < 1e-6 && Math.abs(worldQ.z) < 1e-6, 'the field stays flat while the cask tumbles');
});


test('refused doses stay dim; applied doses light the hit pulse, and rebuilt visuals dispose their materials', (t) => {
  const h = fixture(t);
  const target = h.body(1, 40);
  target.flags = { ...(target.flags || {}), invuln: true };
  const vf = installHazardTotemVisuals({ build: () => null });
  const root = vf.build(h.source);
  const scene = new THREE.Scene(); scene.add(root);
  const handlers = new Map();
  const bus = { on(e, f) { (handlers.get(e) || handlers.set(e, []).get(e)).push(f); return () => {}; },
    emit(e, p) { for (const f of handlers.get(e) || []) f(p); } };
  const host = { scene, bus, state: h.state };
  updateHazardTotemVisuals(host, 100, 1 / 60, null);
  h.step(95);
  const refused = h.ticksOf().at(-1).payload;
  assert.ok(refused.hits.length && refused.hits.every((hit) => hit.applied === 0));
  bus.emit(HAZARD_DOSE_EVENT, refused);
  updateHazardTotemVisuals(host, 101, 1 / 60, null);
  const pulse = root.getObjectByName('hazard-radiation-pulse');
  assert.equal(pulse.material.opacity, 0.26);
  target.flags.invuln = false;
  h.step(95);
  const applied = h.ticksOf().at(-1).payload;
  assert.ok(applied.hits.some((hit) => hit.applied > 0));
  bus.emit(HAZARD_DOSE_EVENT, applied);
  updateHazardTotemVisuals(host, 102, 1 / 60, null);
  assert.equal(pulse.material.opacity, 0.52);
  const materials = [root.getObjectByName('source-rods').material, root.getObjectByName('hazard-radiation-field').material, pulse.material];
  // The rod tips carry the per-source glow, not the shared rod material.
  materials[0] = root.getObjectByName('source-rod-tips').material;
  let disposed = 0;
  for (const material of materials) material.addEventListener('dispose', () => disposed++);
  const replacement = vf.build(h.source);
  assert.equal(disposed, 3);
  const replacementMaterials = [replacement.getObjectByName('source-rod-tips').material,
    replacement.getObjectByName('hazard-radiation-field').material, replacement.getObjectByName('hazard-radiation-pulse').material];
  let removed = 0;
  for (const material of replacementMaterials) material.addEventListener('dispose', () => removed++);
  // Off the scene but still alive it is only suspended; once the body is gone its look is released.
  scene.add(replacement); scene.remove(replacement);
  updateHazardTotemVisuals(host, 103, 1 / 60, null);
  assert.equal(removed, 0);
  h.source.alive = false;
  updateHazardTotemVisuals(host, 103, 1 / 60, null);
  assert.equal(removed, 3);
});
