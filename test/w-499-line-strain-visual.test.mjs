import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { normalizeLineProgression } from '../src/data/lineProgression.js';
import { lineProgression } from '../src/systems/lineProgression.js';
import { createBus } from '../src/core/eventBus.js';
import { readLineVisualProfile } from '../src/render/lineVisualProfile.js';
import { createLineStrainReadout, lineStrainWords } from '../src/ui/lineStrainReadout.js';
import { vfx } from '../src/render/vfx.js';

function docFixture() {
  const doc = { documentElement: { clientWidth: 960, clientHeight: 540 }, getElementById() { return null; } };
  doc.createElement = () => ({ ownerDocument: doc, style: {}, dataset: {}, children: [], attrs: {},
    appendChild(node) { this.children.push(node); node.parentNode = this; },
    setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.parentNode?.children.splice(this.parentNode.children.indexOf(this), 1); },
  });
  doc.head = doc.createElement();
  return { doc, host: doc.createElement() };
}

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

const RETIRED_FIELDS = ['winchHeat', 'overClassReelFactor', 'overClassTurnFactor', 'overClassSnapTensionFactor'];
const PROJECT = p => ({ x: 480 + p.x * 4, y: 270, onScreen: true });

test('R12: a heavy hold carries no rope meter; the ship instrument shows the line\'s one load envelope', () => {
  const f = fixture(), { host } = docFixture(), view = createLineStrainReadout(host);
  try {
    f.state.simTime = 4; f.system.update(4, f.state);
    for (const field of RETIRED_FIELDS) assert.equal(field in f.state.lineProgression, false, `R12: no ${field}`);
    // tetherGameplay mirrors the display-smoothed envelope (attachment.loadRatio) as tensionEstimate.
    f.state.player.tether.tensionEstimate = .64;
    const before = JSON.stringify(f.state.lineProgression);
    view.update(f.state, f.player, PROJECT);
    assert.equal(view.root.hidden, false);
    assert.equal(view.root.dataset.over, 'false', 'a line under its warning band is not near break');
    assert.equal(view.root.children[0].textContent, 'LINE I · RATED 20 T');
    assert.equal(view.root.children[1].textContent, 'ROPE 64%');
    assert.doesNotMatch(view.root.attrs['aria-label'], /OVER CLASS|WINCH/, 'R12: no over-class or winch warning exists');
    assert.equal(view.root.attrs['aria-valuenow'], '64');
    assert.equal(view.root.children[2].children[0].style.transform, 'scaleX(0.64)');
    assert.match(view.root.style.transform, /530px,290px/);
    // The line sings where the break authority warns (LINE_ENVELOPE.warnRatio) …
    f.state.player.tether.tensionEstimate = .8;
    view.update(f.state, f.player, PROJECT);
    assert.equal(view.root.dataset.over, 'true');
    assert.equal(view.root.children[1].textContent, 'ROPE 80%');
    // … and an over-rating line reads full and warned rather than overflowing the meter.
    f.state.player.tether.tensionEstimate = 1.3;
    view.update(f.state, f.player, PROJECT);
    assert.equal(view.root.children[1].textContent, 'ROPE 100%');
    assert.equal(view.root.attrs['aria-valuenow'], '100');
    assert.equal(view.root.children[2].children[0].style.transform, 'scaleX(1)');
    assert.equal(JSON.stringify(f.state.lineProgression), before, 'all visual readers leave the sim owner untouched');
  } finally { view.destroy(); }
});

test('R12: a sustained heavy hold never breaks the line; the readout retires with the line and on dock', () => {
  const f = fixture(), broken = [];
  f.bus.on('tether:broken', payload => broken.push(payload));
  for (let tick = 0; tick < 600 && !f.cuts.length; tick++) {
    f.state.simTime += 1 / 60; f.system.update(1 / 60, f.state);
  }
  assert.equal(f.cuts.length, 0, 'ten seconds on a 500 T anchor: no snap (R12)');
  assert.equal(broken.length, 0);
  const { host } = docFixture(), view = createLineStrainReadout(host);
  view.update(f.state, f.player, () => ({ x: 940, y: 520 }));
  assert.equal(view.root.hidden, false);
  assert.equal(view.root.children[1].textContent, 'ROPE 0%');
  assert.match(view.root.style.transform, /724px,470px/);
  f.state.player.tether.active = false;
  view.update(f.state, f.player, () => ({ x: 940, y: 520 }));
  assert.equal(view.root.hidden, true, 'a released line has no load to show and no meter left to cool');
  f.state.player.tether.active = true;
  f.state.ui.docked = true; view.update(f.state, f.player, () => ({ x: 480, y: 270 }));
  assert.equal(view.root.hidden, true);
  view.destroy(); assert.equal(host.children.length, 0);
});

test('cold within-class tow and arcade routes never borrow permanent over-class warnings', () => {
  const f = fixture(); f.target.mass = 10;
  f.bus.emit('tether:released', { targetId: 2 }); f.bus.emit('tether:latched', { targetId: 2 });
  f.system.update(5, f.state);
  const line = readLineVisualProfile(f.state);
  assert.equal(line.overClass, false); assert.equal('heat' in line, false, 'the cable profile carries no heat');
  assert.equal(lineStrainWords(f.state, line, f.target).detail, 'ROPE 0%');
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
    fade: 1, latchAge: 999, snapAge: 999, loadSmooth: .55 });
  owner._updateTetherCable(1 / 60);
  const cold = cable.glow.material.uniforms.uColor.value.clone(), width = cable.profile.sheathHalfWidth;
  f.state.lineProgression.winchHeat = .82; // carried by a save from an older build
  owner._updateTetherCable(1 / 60);
  assert.deepEqual(cable.glow.material.uniforms.uColor.value.toArray(), cold.toArray(),
    'the cable colour reads the line\'s load, never a stored heat');
  assert.equal(cable.profile.sheathHalfWidth, width, 'no heat skirt widens the sheath');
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


test('a heavy attached body with no owner verdict never claims it is within class', () => {
  const f=fixture();
  f.target.mass=960; f.state.lineProgression.overClass=false;
  const profile=readLineVisualProfile(f.state);
  const words=lineStrainWords(f.state, profile, f.target);
  assert.equal(words.title,'LINE I · RATED 20 T');
  assert.equal(words.detail,'ROPE 0%');
  assert.doesNotMatch(`${words.title} ${words.detail}`,/WITHIN CLASS|960|\//);
  f.state.lineProgression.overClass=true;
  assert.match(lineStrainWords(f.state,readLineVisualProfile(f.state),f.target).detail,/OVER CLASS/);
});
