import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor, flightMouseDownDescriptor, flightMouseUpDescriptor } from '../src/core/inputCapture.js';
import { resolveSelectionSigil } from '../src/render/selectionSigil.js';
import { actions } from '../src/systems/actions.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { combat } from '../src/systems/combat.js';
import { input } from '../src/systems/input.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { physics } from '../src/core/physics.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { weapons } from '../src/systems/weapons.js';
import { masslineHud } from '../src/ui/masslineHud.js';
import { lineAcquisition } from '../src/ui/line/model.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { applyFeatureConfigToMaps, PRODUCTION_FEATURES } from '../src/data/featureFlags.js';

applyFeatureConfigToMaps(PRODUCTION_FEATURES);

async function latchFixture(t, { far = false, blocked = false, touch = false, outside = false,
  nearPos = { x: outside ? 450 : 75, z: 0 }, hostilePos = { x: outside ? 1200 : 245, z: -10 } } = {}) {
  const sim = createSimulation({ seed: 47, helpers: touch ? { mobileSeams: { lane: 'worker' } } : {},
    systems: [input, autoTargetAssist, actions, physics, weapons, combat, tetherGameplay, masslineThrow] });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const p = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    team: 0, factionId: 'faction_free', isPlayer: true, player: state.player, pos: { x: 0, z: 0 },
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules || []),
  }));
  state.playerId = p.id;
  const body = (x, z) => sim.spawn({ type: 'asteroid', team: 0, hull: 500, hullMax: 500, radius: 8, mass: 165,
    pos: { x, z }, collides: true, physicsBody: { schemaVersion: 1, radius: 8, mass: 165,
      inertiaY: 300, dynamic: true, material: 'asteroid', revision: 0 } });
  const near = body(nearPos.x, nearPos.z);
  const pointed = body(95, far || outside ? 1200 : 108);
  if (blocked) sim.helpers.isMasslineObstructed = ({ target }) => target.id === pointed.id;
  const hostile = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    team: 1, factionId: 'faction_pirates', pos: hostilePos,
  }));
  hostile.data.ai = { hostileTeams: [0] };
  const shots = [];
  const denials = [];
  const throws = [];
  bus.on('massline:throw', (release) => throws.push(release));
  bus.on('combat:fire', (shot) => { if (shot.ownerId === p.id) shots.push({ ...shot }); });
  bus.on('tether:latchDenied', (verdict) => denials.push({ ...verdict }));
  const physicsSystem = registry.get('physics');
  t.after(() => { physicsSystem._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await physicsSystem.prepareBackend(state, {}), true);

  const host = registry.get('input');
  const send = (event) => host.ingestLaneDomEvent(event);
  const step = () => sim.step(SIM_DT);
  let point;
  function aimAt(pos, px = 990, gunPoint = pos) {
    point = { ...pos, active: true, screenX: px, screenY: 320 };
    send({ type: 'pointermove', clientX: px, clientY: 320 });
    send({ type: 'cursorProjection', ...gunPoint, tetherPointer: point });
  }
  function press(code, { shiftKey = false, paint = true } = {}) {
    send(flightKeyDownDescriptor(state, { code, shiftKey }, () => paint ? point : { active: false }));
    step();
  }
  function lift(code) {
    send(flightKeyUpDescriptor({ code }));
    step();
  }
  function publishLineMark() {
    const mark = masslineHud._displayedAcquisition(state, p, lineAcquisition(state));
    state.render.getSubmittedLineMark = () => mark;
    return mark;
  }
  const attach = (target) => registry.get('actions').kernel.attachments.create({
    defId: 'tether_standard', ownerId: p.id, targetId: target.id,
    sourceWorld: { ...p.pos, y: 0 }, targetWorld: { ...target.pos, y: 0 },
  });
  return { state, p, near, pointed, hostile, shots, denials, throws, aimAt, press, lift, step, send, publishLineMark, attach };
}

test('F latches the painted body while the nearer Shift-Tab target keeps its selection circle', async (t) => {
  const h = await latchFixture(t);
  h.aimAt(h.near.pos);
  h.press('Tab', { shiftKey: true });
  h.lift('Tab');
  assert.equal(h.state.player.targetId, h.near.id);
  h.aimAt(h.pointed.pos, 1010);
  for (let i = 0; i < 6; i++) h.step();
  const mark = h.publishLineMark();
  assert.equal(mark.selected.targetId, h.pointed.id);
  assert.equal(mark.selected.pointerPick, true);
  const sigil = resolveSelectionSigil(h.state);
  assert.equal(sigil.id, h.near.id);
  assert.equal(sigil.fKey, false, 'the Tab ring does not advertise F on a different body');
  h.press('KeyF');
  h.step(); // The Line mirror adopts the new attachment on its next tick.
  assert.equal(h.state.player.tether.targetId, h.pointed.id, JSON.stringify(h.denials));
  assert.equal(h.state.player.targetId, h.near.id);
  assert.equal(resolveSelectionSigil(h.state).id, h.near.id);
});

test('Tab and gun fire keep their existing aim and releasing F still throws toward the lock', async (t) => {
  const h = await latchFixture(t);
  h.aimAt(h.pointed.pos);
  h.press('Tab');
  h.lift('Tab');
  assert.equal(h.state.player.targetId, h.hostile.id);
  h.send(flightMouseDownDescriptor({ button: 0 }, null, { clientX: 990, clientY: 320 }, h.state));
  h.step();
  assert.ok(h.shots.length > 0, 'normal trigger fires an equipped gun');
  const shot = h.shots[0];
  const lockAngle = Math.atan2(h.hostile.pos.z - shot.origin.z, h.hostile.pos.x - shot.origin.x);
  assert.ok(Math.abs(shot.dir - lockAngle) < 0.12, 'the equipped gun still fires toward the Tab lock');
  h.send(flightMouseUpDescriptor({ button: 0 }));
  while (h.state.tick < 65) h.step();
  assert.equal(resolveSelectionSigil(h.state).id, h.hostile.id);
  const shotCount = h.shots.length;
  h.send(flightMouseDownDescriptor({ button: 0 }, null, { clientX: 990, clientY: 320 }, h.state));
  h.press('KeyF');
  assert.equal(h.shots.length, shotCount, 'the latch press still suppresses fire that tick');
  h.step();
  assert.equal(h.state.player.tether.targetId, h.pointed.id, JSON.stringify(h.denials));
  assert.equal(h.state.player.targetId, h.hostile.id);
  h.send(flightMouseUpDescriptor({ button: 0 }));
  for (let i = 0; i < 20; i++) h.step();
  assert.equal(h.state.massline2.throw.aimTargetId, h.hostile.id, 'throw aim still uses the lock');
  h.lift('KeyF');
  assert.equal(h.state.input.actions.throwTap, true);
  assert.equal(h.throws[0]?.aimTargetId, h.hostile.id, JSON.stringify(h.throws));
  assert.equal(h.state.player.targetId, h.hostile.id);
});

for (const [name, x] of [['mouse movement', 1010], ['camera motion under the same pixel', 990]]) {
  test(`${name} after the last frame picks at the F press world point`, async (t) => {
    const h = await latchFixture(t);
    h.aimAt(h.near.pos);
    h.step();
    assert.equal(h.publishLineMark().selected.targetId, h.near.id);
    h.aimAt(h.pointed.pos, x);
    h.press('KeyF');
    h.step();
    assert.equal(h.state.player.tether.targetId, h.pointed.id, JSON.stringify(h.denials));
  });
}

for (const [name, options, point] of [
  ['empty space still ranks all bodies in reach', {}, { x: 95, z: 550 }],
  ['a body past reach yields to the closest body within reach', { far: true }, { x: 95, z: 1200 }],
]) {
  test(name, async (t) => {
    const h = await latchFixture(t, options);
    const target = options.far ? h.near : h.pointed;
    h.aimAt(point, 990, h.hostile.pos);
    h.step();
    const { selected } = h.publishLineMark();
    assert.equal(selected.targetId, target.id);
    assert.equal(selected.pointerPick, true);
    h.press('KeyF');
    h.step();
    assert.equal(h.state.player.tether.targetId, target.id, JSON.stringify(h.denials));
  });
}

for (const [option, reason] of [['outside', 'out-of-range'], ['blocked', 'blocked']]) {
  test(`the Line reports ${reason} for the chosen body`, async (t) => {
    const h = await latchFixture(t, { [option]: true });
    const target = option === 'outside' ? h.near : h.pointed;
    h.aimAt(target.pos);
    h.step();
    assert.equal(h.publishLineMark()?.selected?.reason, reason);
    h.press('KeyF');
    assert.equal(h.state.player.tether.active, false);
    assert.deepEqual(h.denials.map(({ targetId, reason }) => ({ targetId, reason })),
      [{ targetId: target.id, reason }]);
  });
}

for (const type of ['tetherPointerLeave', 'blur']) {
  test(`${type} invalidates Line aim independently of the last weapon projection`, async (t) => {
    const h = await latchFixture(t);
    h.aimAt(h.near.pos);
    h.press('Tab', { shiftKey: true });
    h.lift('Tab');
    h.aimAt(h.pointed.pos);
    h.step();
    assert.equal(h.publishLineMark().selected.targetId, h.pointed.id);
    h.send({ type });
    h.step();
    assert.equal(h.state.input.tetherPointer, null);
    h.press('KeyF', { paint: false });
    h.step();
    assert.equal(h.state.player.tether.targetId, h.near.id, JSON.stringify(h.denials));
  });
}

test('a hostile on the Line takes over gun targeting regardless of how it was latched', async (t) => {
  for (const pointer of [false, true]) {
    const h = await latchFixture(t, { hostilePos: { x: 160, z: -100 } });
    h.aimAt(h.near.pos);
    h.press('Tab', { shiftKey: true });
    h.lift('Tab');
    assert.equal(h.state.player.gunTargetId, h.near.id);
    if (pointer) {
      h.aimAt(h.hostile.pos);
      h.press('KeyF');
    } else {
      // Existing attachment authority, independent of the F acquisition and its pointer.
      assert.equal(h.attach(h.hostile).ok, true);
    }
    h.step();
    h.step();
    assert.equal(h.state.player.tether.targetId, h.hostile.id);
    assert.equal(h.state.player.gunTargetId, h.hostile.id);
    assert.equal(h.state.player.targetId, h.near.id);
  }
});

test('Shift-Tab and the release cursor choose the same throw aim when F swaps which rock is carried', async (t) => {
  for (const pointer of [false, true]) {
    const h = await latchFixture(t);
    h.aimAt(h.near.pos);
    h.press('Tab', { shiftKey: true });
    h.lift('Tab');
    h.aimAt(h.pointed.pos);
    h.press('KeyF', { paint: pointer });
    h.step();
    assert.equal(h.state.player.tether.targetId, pointer ? h.pointed.id : h.near.id, JSON.stringify(h.denials));
    for (let i = 0; i < 20; i++) h.step();
    assert.equal(h.state.massline2.throw.aimTargetId, h.pointed.id);
    h.lift('KeyF');
    assert.equal(h.throws[0]?.aimTargetId, h.pointed.id, JSON.stringify(h.throws));
    assert.equal(h.state.player.targetId, h.near.id);
  }
});

test('the touch latch edge uses the world tap carried by the mobile input frame', async (t) => {
  const h = await latchFixture(t, { touch: true });
  const linePointer = { ...h.pointed.pos, active: true };
  const touchFrame = (actions) => h.send({ type: 'touchFrame', frame: {
    active: true, axes: { leftX: 0, leftY: 0, rightX: 1, rightY: 0 }, actions,
    linePointer, activityPending: true,
  } });
  touchFrame({});
  h.step();
  assert.equal(lineAcquisition(h.state).selected.targetId, h.pointed.id);
  touchFrame({ tether: true });
  h.step();
  h.step();
  assert.equal(h.state.player.tether.targetId, h.pointed.id, JSON.stringify(h.denials));
});

test('the controller latch uses the sampled aim stick before gun magnetism', async (t) => {
  const h = await latchFixture(t, { nearPos: { x: 162, z: 184 }, hostilePos: { x: 257, z: 306 } });
  const pad = {
    connected: true, id: 'Tether pointer test pad', index: 0, mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
  const sample = () => h.send({ type: 'gamepadFrame', promptDevice: 'gamepad', tetherAttachment: null,
    frame: { pads: [structuredClone(pad)], captureMode: false } });
  h.state.settings.controls.gamepad.curve = 'linear';
  sample();
  h.step();
  const angle = Math.atan2(h.pointed.pos.z - h.p.pos.z, h.pointed.pos.x - h.p.pos.x);
  pad.axes[2] = Math.cos(angle) * 0.26;
  pad.axes[3] = -Math.sin(angle) * 0.26;
  sample();
  h.step();
  assert.equal(h.state.input.aimAssistTargetId, h.hostile.id);
  const gunAim = h.state.input.aimWorld;
  const gunDistance = (body) => Math.hypot(gunAim.x - body.pos.x, gunAim.z - body.pos.z);
  assert.ok(gunDistance(h.near) < gunDistance(h.pointed), 'the gun reticle moved closer to the other rock');
  assert.equal(lineAcquisition(h.state).selected.targetId, h.pointed.id);
  assert.equal(lineAcquisition(h.state).selected.pointerPick, true);
  pad.buttons[6] = { pressed: true, value: 1 };
  sample();
  h.step();
  h.step();
  assert.equal(h.state.player.tether.targetId, h.pointed.id, JSON.stringify(h.denials));
});
