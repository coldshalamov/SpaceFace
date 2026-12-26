// The pointer, the selection circle and the telekinesis overlay are UI: a loading-boundary VFX hold
// (holds.vfxFrozen) or perf isolation must not stop them. Drives the real vfx frame update.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../src/render/masslineCableSurface.js';
import { createTargetReticle } from '../src/render/targetReticle.js';

globalThis.window = globalThis.window || { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 };
globalThis.document = { body: { classList: { contains: (c) => c === 'sf-flight-pointer' } } };

function rig(hold) {
  const enemy = { id: 9, alive: true, radius: 10, team: 'raiders', type: 'fighter', pos: { x: 40, z: 10 } };
  const state = {
    playerId: 1,
    player: { id: 1, team: 'player', targetId: 9, targetKind: 'hostile' },
    entities: new Map([[9, enemy]]),
    settings: { video: {}, accessibility: {} },
    render: { loadSession: { holds: { vfxFrozen: hold.vfxFrozen === true } } },
  };
  const reticle = createTargetReticle({ scene: new THREE.Scene(), eventTarget: new EventTarget() });
  const fake = {
    _scene: {}, state, _targetReticle: reticle, _telekinesisVfx: null,
    _telekinesisLocalize: (x, z, out) => { out.x = x; out.z = z; return out; },
    _telekinesisOpts: { reduced: false },
    _syncFrameMembrane() {}, _isReduced: () => false,
    _updateVerbMarks: vfx._updateVerbMarks,
    _reassertPerfVfxRoots() {}, _perfVfxIsolationRestore: hold.perf === true,
    _worldStep: () => 0, _tetherCableActive: () => false, _npcCableFx: null, _wakeRegistry: null,
  };
  return { fake, reticle };
}

for (const hold of [{ vfxFrozen: true }, { perf: true }, {}]) {
  test(`a Tab lock reaches the reticle while ${JSON.stringify(hold)}`, () => {
    const { fake, reticle } = rig(hold);
    for (let i = 0; i < 24; i++) {
      try { vfx._updateFrame.call(fake, 1 / 60); } catch (e) { if (!/is not a function|undefined/.test(String(e))) throw e; }
    }
    assert.ok(reticle._debug.updates > 0, 'the reticle was updated');
    assert.equal(reticle._debug.lockId, 9);
    assert.ok(['sweep', 'locked'].includes(reticle._debug.mode), 'the core is flying to the lock');
    reticle.dispose();
  });
}

// The hard lead glyph (job fh2-feel-frame-14): drawn at the sim's lead, hit ticks live on it.
function lockedRig(lead) {
  const r = rig({});
  r.fake.state.player.aimLead = lead;
  const step = (n) => { for (let i = 0; i < n; i++) { try { vfx._updateFrame.call(r.fake, 1 / 60); } catch (e) { if (!/is not a function|undefined/.test(String(e))) throw e; } } };
  return { ...r, step };
}
function drive(reticle, state, n, dt = 1 / 60) {
  const loc = (x, z, o) => { o.x = x; o.z = z; return o; };
  for (let i = 0; i < n; i++) reticle.update(state, loc, { wallDt: dt, wallT: i * dt, reduced: false });
}

test('the glyph sits at the target plus the sim lead; no lead rides the target centre', () => {
  const { fake, reticle } = lockedRig({ targetId: 9, dx: 12, dz: -7, valid: true });
  drive(reticle, fake.state, 30);
  const g = reticle._debug.glyph;
  assert.ok(g.on && g.alpha > 0.9, 'glyph shows once locked');
  assert.ok(Math.abs(g.x - 52) < 0.5 && Math.abs(g.z - 3) < 0.5, `glyph at lead point, got ${g.x},${g.z}`);
  // Dragging the leash pulls a strand, never the aim: the guns do not move with it.
  fake.state.render.pointerLeash = { x: 80, y: 0 };
  drive(reticle, fake.state, 20);
  assert.ok(reticle._debug.lean.x > 5, 'the strand is pulled');
  assert.equal(reticle._debug.glyph.x, 52, 'the glyph stays on the sim aim');
  fake.state.render.pointerLeash = { x: 0, y: 0 };
  // The target moves: the lead point moves with it.
  fake.state.entities.get(9).pos.x = 100;
  drive(reticle, fake.state, 2);
  assert.ok(Math.abs(reticle._debug.glyph.x - 112) < 0.5);
  fake.state.player.aimLead = { targetId: 9, dx: 0, dz: 0, valid: false };
  drive(reticle, fake.state, 2);
  assert.ok(Math.abs(reticle._debug.glyph.x - 100) < 0.5 && Math.abs(reticle._debug.glyph.z - 10) < 0.5, 'no lead: target centre');
  reticle.dispose();
});

test('hit ticks flash 130 ms, kill 240 ms, and a landed hit by the player lights the glyph', () => {
  const { fake, reticle } = lockedRig({ targetId: 9, dx: 0, dz: 0, valid: false });
  drive(reticle, fake.state, 30);
  reticle.noteDamage({ attackerId: 2, targetId: 9, shieldHit: true, shieldDamage: 4 });
  drive(reticle, fake.state, 1);
  assert.equal(reticle._debug.tick.kind, null, 'a hit by someone else does nothing');
  reticle.noteDamage({ attackerId: 1, targetId: 9, applied: 0, shieldHit: false });
  drive(reticle, fake.state, 1);
  assert.equal(reticle._debug.tick.kind, null, 'zero damage does not flash a hull hit');
  reticle.noteDamage({ attackerId: 1, targetId: 9, shieldHit: true, shieldDamage: 4 });
  drive(reticle, fake.state, 1);
  assert.equal(reticle._debug.tick.kind, 'shield');
  assert.ok(reticle._debug.tick.alpha > 0, 'tick is drawn');
  drive(reticle, fake.state, 6);   // ~117 ms
  assert.ok(reticle._debug.tick.alpha > 0, 'still lit at ~120 ms');
  drive(reticle, fake.state, 3);   // ~167 ms
  assert.equal(reticle._debug.tick.alpha, 0, 'gone after 130 ms');
  reticle.noteKilled({ killerId: 1, id: 9 });
  drive(reticle, fake.state, 12);  // 200 ms
  assert.equal(reticle._debug.tick.kind, 'kill');
  assert.ok(reticle._debug.tick.alpha > 0, 'kill tick still lit at 200 ms');
  drive(reticle, fake.state, 5);   // 283 ms
  assert.equal(reticle._debug.tick.alpha, 0, 'kill tick gone after 240 ms');
  reticle.dispose();
});

// Pad, touch and combat-stick play (no mouse pointer): the lock still owns one lead glyph and the
// hit tick, since the DOM #aim-reticle ticks and the canvas lead pip are gone (fh2 gate25c fix-soon).
test('without the mouse pointer a lock still draws the lead glyph and flashes landed hits', () => {
  const saved = globalThis.document;
  globalThis.document = { body: { classList: { contains: () => false } } };
  try {
    const { fake, reticle } = lockedRig({ targetId: 9, dx: 12, dz: -7, valid: true });
    drive(reticle, fake.state, 20);
    const g = reticle._debug.glyph;
    assert.ok(g.on && g.alpha > 0.9, 'glyph shows for a pad lock');
    assert.ok(Math.abs(g.x - 52) < 0.5 && Math.abs(g.z - 3) < 0.5, `at the lead point, got ${g.x},${g.z}`);
    assert.equal(reticle.mesh.visible, true);
    reticle.noteDamage({ attackerId: 1, targetId: 9, shieldHit: false });
    drive(reticle, fake.state, 1);
    assert.ok(reticle._debug.tick.alpha > 0, 'tick flashes on the glyph');
    drive(reticle, fake.state, 30);
    assert.equal(reticle._debug.tick.kind, null, 'the tick ages out');
    fake.state.player.targetId = null;
    drive(reticle, fake.state, 3);
    assert.equal(reticle.mesh.visible, false, 'no lock, nothing drawn');
    reticle.dispose();
  } finally { globalThis.document = saved; }
});

// Pad play with no lock (assist off, or the last kill of a round): a landed hit still confirms at the gunsight.
test('with no lock and no mouse a landed hit still flashes at the aim point', () => {
  const saved = globalThis.document;
  globalThis.document = { body: { classList: { contains: () => false } } };
  try {
    const { fake, reticle } = lockedRig({ targetId: 9, dx: 0, dz: 0, valid: false });
    fake.state.player.targetId = null;
    fake.state.input = { aimWorld: { x: 30, z: 5 } };
    drive(reticle, fake.state, 3);
    assert.equal(reticle.mesh.visible, false, 'quiet until a hit lands');
    reticle.noteKilled({ killerId: 1, id: 9 });
    drive(reticle, fake.state, 2);
    assert.ok(reticle._debug.tick.alpha > 0, 'kill tick at the gunsight');
    assert.equal(reticle.mesh.visible, true);
    drive(reticle, fake.state, 30);
    assert.equal(reticle.mesh.visible, false, 'gone after the flash');
    reticle.dispose();
  } finally { globalThis.document = saved; }
});

// The leash strand is pulled off the glyph (target + sim lead), not off the target's middle.
test('the leash strand hangs from the lead glyph when the lead is nonzero', () => {
  const { fake, reticle } = lockedRig({ targetId: 9, dx: 12, dz: -7, valid: true });
  fake.state.render.pointerLeash = { x: 40, y: 0 };
  drive(reticle, fake.state, 40);
  const { frame, glyph } = reticle._debug;
  assert.ok(frame.strand.on && frame.strand.dx > 1);
  assert.equal(frame.strand.x, glyph.x);
  assert.equal(frame.strand.z, glyph.z);
  reticle.dispose();
});

test('the grip follows this picture’s bowed, rebased cable on a held world step', () => {
  const { fake, reticle } = rig({});
  const line = createMasslineCenterline();
  const e = fake.state.entities.get(9);
  e.pos = { x: 1070, z: 0 };
  const local = fake._telekinesisLocalize = (x, z, out) => { out.x = x - 1000; out.z = z; return out; };
  fake._tetherCable = { wasActive: true, lastTargetId: 9, mesh: { visible: true },
    sourcePose: { x: 1000, z: 0 }, centerline: line };
  fake._tetherCableActive = () => true;
  let bow = 12;
  fake._updateTetherCable = () => writeMasslineCenterline(line,
    { ax: 0, az: 0, ay: -6, dx: 60, dz: 0, by: 1, px: 0, pz: 1, slackBow: bow, segments: 2 });
  try {
    for (bow of [12, -18]) {
      vfx._updateFrame.call(fake, 0);
      const g = reticle._debug.frame.grip;
      assert.equal(g.on, true);
      assert.ok(g.x < 60 && g.x > 30);
      assert.ok(Math.abs(g.z - (60 - g.x) * bow / 30) < 1e-5);
      assert.ok(Math.abs(g.y - (-6 + 7 * g.x / 60)) < 1e-5);
      assert.ok(g.dx < 0 && Math.sign(g.dz) === Math.sign(bow), 'points back along the strand');
    }
    fake._tetherCable.mesh.visible = false;
    reticle.update(fake.state, local, { wallDt: 0, cable: fake._tetherCable });
    assert.equal(reticle._debug.frame.grip.on, false);
  } finally { reticle.dispose(); }
});
