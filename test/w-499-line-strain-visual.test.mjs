import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { normalizeLineProgression } from '../src/data/lineProgression.js';
import { lineProgression } from '../src/systems/lineProgression.js';
import { createBus } from '../src/core/eventBus.js';
import { readLineVisualProfile } from '../src/render/lineVisualProfile.js';
import { vfx } from '../src/render/vfx.js';
import { resolveMasslineStress } from '../src/render/masslinePresentation.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../src/render/masslineCableSurface.js';
import { addRope, beginRopes, createRopeFleetSurface, endRopes } from '../src/render/masslineRope.js';
import { hullPull } from '../src/data/ropeSpring.js';
import { ROPE_OF } from '../src/systems/scannerReadModel.js';

function fixture() {
  const target = { id: 2, mass: 500, alive: true, pos: { x: 100, z: 0 } };
  const player = { id: 1, mass: 20, alive: true, radius: 8, pos: { x: 0, z: 0 }, view: { root: new THREE.Group() } };
  const state = { mode: 'flight', simTime: 0, ui: {}, playerId: 1, player: { tether: { active: true, targetId: 2 } },
    entities: new Map([[1, player], [2, target]]), render: {}, lineProgression: normalizeLineProgression(null) };
  const bus = createBus(), cuts = [];
  const attachments = { listForEntity: () => [{ id: 'held', state: 'active', targetId: 2 }],
    cut(...args) { cuts.push(args); bus.emit('tether:broken', { targetId: 2, ownerId: 1, reason: args[2] }); } };
  const system = Object.create(lineProgression);
  system.init({ state, bus, registry: { get: key => key === 'combat' ? { ensureKernel: () => ({ attachments }) } : null } });
  bus.emit('tether:latched', { targetId: 2 });
  return { state, player, target, bus, system, cuts };
}

test('the line reddens by the pull on the hull: blue to 600 WU/s^2, red at 1000, and red at its rating', () => {
  assert.equal(hullPull({ mass: 20, physicsBody: { mass: 35 } }, 35000), 1000, 'the weight the solver moves');
  for (const nothing of [hullPull(null, 5), hullPull({ mass: 35 }, undefined), hullPull({ mass: 35 }, -4)]) assert.equal(nothing, 0);
  for (const blue of [undefined, NaN, 0, 356, 600]) assert.equal(resolveMasslineStress(blue), 0);
  for (const red of [1000, 21000]) assert.equal(resolveMasslineStress(red), 1);
  let last = 0;
  for (let pull = 620; pull < 1000; pull += 20) {
    const stress = resolveMasslineStress(pull);
    assert.ok(stress > last && stress < 1);
    last = stress;
  }
  assert.equal(resolveMasslineStress(0, 1), 1, 'a line about to part is red however little it hauls');
  assert.equal(resolveMasslineStress(1000, 0.2), 1);
});

test("an enemy's line is barbed and the pilot's is not, whatever colour either is", () => {
  const line = writeMasslineCenterline(createMasslineCenterline(),
    { ax: 0, ay: 0, az: 0, dx: 120, by: 0, dz: 0, px: 0, pz: 1, segments: 6, slackBow: 0 });
  // A strip at its thinnest on the glass is 3.1 px to a side for the pilot, and 0.8 of that for anyone else.
  const halfPx = 3.125 * 0.8;
  const barbs = (of, load) => {
    const surface = createRopeFleetSurface();
    beginRopes(surface);
    addRope(line, { of, halfWidth: 0.3, load, fray: 0, drift: 0, travel: 0 });
    endRopes(surface);
    const reach = [];
    for (let i = 0; i < surface.vertexCount; i++) {
      if (surface.along[i] === 9) reach.push(Math.abs(surface.positions[i * 3 + 2]) / 0.3 * halfPx);
    }
    surface.geometry.dispose();
    return reach;
  };
  for (const load of [0, 0.5, 1]) {
    const enemy = barbs(ROPE_OF.ENEMY, load);
    assert.ok(enemy.length >= 6 * 4, `${enemy.length / 4} barbs on 120 units of line`);
    assert.ok(Math.min(...enemy) > 8, `each stands ${Math.min(...enemy).toFixed(1)} px off the cord`);
    assert.equal(barbs(ROPE_OF.PILOT, load).length, 0);
  }
});

const RETIRED_FIELDS = ['winchHeat', 'overClassReelFactor', 'overClassTurnFactor', 'overClassSnapTensionFactor'];

test('R12: a heavy hold carries no rope meter or heat; the line profile reads the one load envelope', () => {
  const f = fixture();
  f.state.simTime = 4; f.system.update(4, f.state);
  for (const field of RETIRED_FIELDS) assert.equal(field in f.state.lineProgression, false, `R12: no ${field}`);
  // tetherGameplay mirrors the display-smoothed envelope (attachment.loadRatio) as tensionEstimate.
  f.state.player.tether.tensionEstimate = .8;
  const before = JSON.stringify(f.state.lineProgression);
  const line = readLineVisualProfile(f.state);
  assert.equal(line.active, true);
  assert.equal(line.overClass, false, 'R12: no over-class verdict exists');
  assert.equal('heat' in line, false, 'the cable profile carries no heat');
  assert.equal(JSON.stringify(f.state.lineProgression), before, 'the visual reader leaves the sim owner untouched');
});

test('R12: a sustained heavy hold never breaks the line', () => {
  const f = fixture(), broken = [];
  f.bus.on('tether:broken', payload => broken.push(payload));
  for (let tick = 0; tick < 600 && !f.cuts.length; tick++) {
    f.state.simTime += 1 / 60; f.system.update(1 / 60, f.state);
  }
  assert.equal(f.cuts.length, 0, 'ten seconds on a 500 T anchor: no snap (R12)');
  assert.equal(broken.length, 0);
  f.state.player.tether.active = false;
  assert.equal(readLineVisualProfile(f.state).active, false, 'a released line has no load left to show');
});

test('cold within-class tow and arcade routes never borrow permanent over-class warnings', () => {
  const f = fixture(); f.target.mass = 10;
  f.bus.emit('tether:released', { targetId: 2 }); f.bus.emit('tether:latched', { targetId: 2 });
  f.system.update(5, f.state);
  const line = readLineVisualProfile(f.state);
  assert.equal(line.overClass, false); assert.equal('heat' in line, false, 'the cable profile carries no heat');
  f.state.lineProgression.classIndex = 8; f.state.lineProgression.overClass = true;
  for (const kind of ['survival', 'lab', 'sandbox']) {
    f.state.run = { kind, phase: 'running' };
    const arcade = readLineVisualProfile(f.state);
    assert.equal(arcade.classIndex, 1, `${kind} borrows no saved class`);
    assert.equal(arcade.overClass, false);
  }
  f.state.run = { kind: 'adventure', phase: 'inactive' };
  const resumed = readLineVisualProfile(f.state);
  assert.equal(resumed.classIndex, 8, 'an adventure read keeps the saved class');
});

test('the cable owner paints no colour or coverage from an old save\'s winch heat', () => {
  const f = fixture();
  Object.assign(f.player, { rot: 0, vel: { x: 0, z: 0 } });
  Object.assign(f.target, { type: 'asteroid', radius: 10, rot: 0, vel: { x: 0, z: 0 } });
  Object.assign(f.state.player.tether, { attachmentId: 'held', phase: 'loaded', load: .55, restLength: 100, strain: .0001 });
  const owner = Object.create(vfx);
  Object.assign(owner, { state: f.state, _scene: new THREE.Scene(), helpers: { player: () => f.player },
    _ctmp: new THREE.Color(), _spawnLocalXZ: {}, _entityLocalXZ: {},
    _toLocalXZ: (x, z, out = {}) => Object.assign(out, { x, z }), _ent: id => f.state.entities.get(id),
    _renderInterpolationAlpha: () => 1, _bloomRadianceScale: () => 1,
  });
  owner._initTetherCable();
  const cable = owner._tetherCable;
  Object.assign(cable, { wasActive: true, lastSourceId: 1, lastTargetId: 2, lastAttachmentId: 'held', lastRemote: false,
    fade: 1, loadSmooth: .55 });
  owner._updateTetherCable(1 / 60);
  const cold = cable.mesh.material.uniforms.uRopeColor.value[0].clone(), width = cable.profile.coreHalfWidth;
  f.state.lineProgression.winchHeat = .82; // carried by a save from an older build
  owner._updateTetherCable(1 / 60);
  assert.deepEqual(cable.mesh.material.uniforms.uRopeColor.value[0].toArray(), cold.toArray(),
    'the cable colour reads the line\'s load, never a stored heat');
  assert.equal(cable.profile.coreHalfWidth, width, 'no heat skirt widens the line');
});

test('R12: an old save\'s heat and strain factors load, are dropped, and never resume a mass snap', () => {
  for (const kind of ['owned', 'foreign', 'broken', 'stale']) {
    const player = { id: 1, alive: true }, target = { id: 2, alive: true, mass: 500 };
    const state = { simTime: 50, playerId: 1, entities: new Map([[1, player], [2, target]]),
      player: { tether: { active: true, attachmentId: 'saved-link', targetId: 2 } } };
    const bus = createBus(), cuts = [];
    const attachment = { id: kind === 'stale' ? 'another-link' : 'saved-link',
      ownerId: kind === 'foreign' ? 8 : 1, targetId: 2, state: kind === 'broken' ? 'broken' : 'active' };
    const attachments = { listForEntity: () => [attachment], cut: (...args) => cuts.push(args) };
    const system = Object.create(lineProgression);
    system.init({ state, bus, registry: { get: key => key === 'combat' ? { ensureKernel: () => ({ attachments }) } : null } });
    system.deserialize({ data: { tonnageLoggedT: 0, highestHeldMassT: 500, winchHeat: .8,
      overClass: true, overClassReelFactor: .62, overClassTurnFactor: .55, overClassSnapTensionFactor: 1.35 } });
    for (const field of RETIRED_FIELDS) assert.equal(field in state.lineProgression, false, `${kind}: ${field} dropped on load`);
    assert.equal(state.lineProgression.highestHeldMassT, 500, `${kind}: the ledger survives the load`);
    bus.emit('save:loaded');
    system.update(1, state);
    assert.equal(state.lineProgression.overClass, false, `${kind}: no over-class verdict exists (R12)`);
    for (let i = 0; i < 240; i++) { state.simTime += 1 / 60; system.update(1 / 60, state); }
    assert.equal(cuts.length, 0, `${kind}: nothing snaps`);
  }
});

