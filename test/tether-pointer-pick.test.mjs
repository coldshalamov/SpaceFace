import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor, flightMouseDownDescriptor, flightMouseUpDescriptor } from '../src/core/inputCapture.js';
import { resolveSelectionSigil } from '../src/render/selectionSigil.js';
import { tableWorldToScreen } from '../src/render/tabletopPolicy.js';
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
import { lineAcquisition, lineMarkSuppressed } from '../src/ui/line/model.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';

async function latchFixture(t, { far = false, blocked = false, touch = false, outside = false,
  hostileVelocity = null, nearPos = { x: outside ? 450 : 75, z: 0 }, hostilePos = { x: outside ? 1200 : 245, z: -10 } } = {}) {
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
  if (hostileVelocity) Object.assign(hostile.vel, hostileVelocity);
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
  return { state, p, near, pointed, hostile, shots, denials, throws, aimAt, press, lift, step, send, publishLineMark, attach,
    bus, helpers: sim.helpers };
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
  assert.equal(lineMarkSuppressed(h.state), false, 'the other Tab selection leaves the actual F mark visible');
  const sigil = resolveSelectionSigil(h.state);
  assert.equal(sigil.id, h.near.id);
  assert.equal(sigil.fKey, false, 'the Tab ring does not advertise F on a different body');
  h.press('KeyF');
  h.step(); // The Line mirror adopts the new attachment on its next tick.
  assert.equal(h.state.player.tether.targetId, h.pointed.id, JSON.stringify(h.denials));
  assert.equal(h.state.player.targetId, h.near.id);
  assert.equal(resolveSelectionSigil(h.state).id, h.near.id);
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

for (const [name, options, point, reason] of [
  ['F over empty space catches the reachable rock closest to the cursor', {}, { x: 95, z: 550 }, 'no-target'],
  ['F on a distant rock falls back to a reachable rock', { far: true }, { x: 95, z: 1200 }, 'out-of-range'],
  ['F skips a blocked body and catches a clear rock', { blocked: true }, { x: 95, z: 108 }, 'blocked'],
]) {
  test(name, async (t) => {
    const h = await latchFixture(t, options);
    h.aimAt(point, 990, h.hostile.pos);
    h.step();
    const targetId = reason === 'no-target' ? undefined : h.pointed.id;
    const { selected } = lineAcquisition(h.state);
    assert.equal(selected?.targetId, targetId);
    if (selected) {
      assert.equal(selected.reason, reason);
      h.publishLineMark();
    }
    h.press('KeyF');
    h.step();
    assert.equal(h.state.player.tether.targetId, reason === 'no-target' ? h.pointed.id : h.near.id,
      JSON.stringify(h.denials));
    assert.deepEqual(h.denials, []);
  });
}

test('a canvas miss tags the rock near the pointer ahead of a nearer Shift-Tab lock', async t => {
  const h = await latchFixture(t);
  h.aimAt(h.near.pos);
  h.press('Tab', { shiftKey: true });
  h.lift('Tab');
  assert.equal(h.state.player.targetId, h.near.id);
  const aim = { active: true, screenX: 990, screenY: 320, pickId: null, pickGeneration: null };
  h.aimAt({ ...aim, x: 95, z: 330 });
  h.step();
  h.state.render.linePointerAcquisition = { aim, selected: null, presentedPointer: true };
  const hud = Object.create(masslineHud);
  hud.init({ state: h.state, bus: h.bus,
    helpers: { worldToScreen: p => ({ x: p.x + 400, y: p.z + 200, onScreen: true }) },
    registry: { get: () => ({ worldObject: { presentLinePointer: () => h.state.render.linePointerAcquisition } }) },
  });
  const el = () => ({ style: {}, setAttribute() {}, getAttribute() {}, classList: { toggle() {} } });
  hud._dom = { previewEl: el(), previewMark: el(), previewSourceMark: el(), previewSvg: el() };
  const mark = hud.paintSubmittedLineMark(h.state, null, h.state.masslineAcquisition);
  assert.equal(mark?.selected.targetId, h.pointed.id);
  assert.equal(hud._dom.previewMark.style.display, 'block', 'the HUD marks it');
  h.state.render.friendFinger = h.pointed.id;
  assert.equal(hud.paintSubmittedLineMark(h.state, null, h.state.masslineAcquisition)?.selected.targetId, h.pointed.id, 'the receipt stays');
  assert.equal(hud._dom.previewMark.style.display, 'none', 'until the swarm has a finger on it');
  h.state.render.friendFinger = h.near.id;
  hud.paintSubmittedLineMark(h.state, null, h.state.masslineAcquisition);
  assert.equal(hud._dom.previewMark.style.display, 'block', 'on that body and no other');
  h.state.render.getSubmittedLineMark = () => mark;
  h.state.render.linePointerAcquisition.aim = { ...aim, screenX: 700 };
  assert.equal(lineAcquisition(h.state).selected, null, 'a moved cursor discards the old tag');
  h.press('KeyF');
  h.step();
  assert.equal(h.state.player.tether.targetId, h.pointed.id);
  assert.equal(h.state.player.targetId, h.near.id);
});

test('F on a submitted canvas miss keeps the press point when the pointer moves before simulation', async t => {
  const h = await latchFixture(t);
  const aim = { active: true, screenX: 990, screenY: 320, pickId: null, pickGeneration: null };
  h.state.render.getSubmittedLineMark = () => ({ aim, selected: null, displayed: true });
  h.send(flightKeyDownDescriptor(h.state, { code: 'KeyF' }, () => ({ ...aim, x: 95, z: 900 })));
  h.aimAt(h.near.pos);
  h.step();
  h.step();
  assert.equal(h.state.player.tether.targetId, h.pointed.id, JSON.stringify(h.denials));
});

for (const [name, options, point, expected] of [
  ['a far hostile exactly on the ray cannot steal a rock under the pointer',
    { hostilePos: { x: 792, z: 864 } }, { x: 99, z: 108 }, 'pointed'],
  ['equal cursor distances prefer the closer body to the ship, even at higher id',
    { nearPos: { x: 205, z: 108 } }, { x: 150, z: 108 }, 'pointed'],
  ['screen distance resolves a tilted view where world distance would disagree',
    { nearPos: { x: 125, z: 38 }, tilted: true }, { x: 95, z: 38 }, 'pointed'],
]) {
  test(name, async t => {
    const h = await latchFixture(t, options);
    if (options.tilted) h.helpers.worldToScreen = ({ x, z }) => ({ x, y: z / 4, onScreen: true });
    h.aimAt(point, 990, h.hostile.pos);
    h.step();
    assert.equal(h.publishLineMark().selected.targetId, h[expected].id);
    h.press('KeyF');
    h.step();
    assert.equal(h.state.player.tether.targetId, h[expected].id, JSON.stringify(h.denials));
    assert.equal(h.denials.length, 0);
  });
}

test('before the worker receives a viewport a world tap still marks and catches the pointed body', async t => {
  const h = await latchFixture(t);
  h.helpers.worldToScreen = (point, out) => tableWorldToScreen(h.state, null, point, out);
  for (const body of [h.near, h.pointed]) {
    const pixel = h.helpers.worldToScreen(body.pos);
    assert.ok(pixel.x === 0 && pixel.y === 0, JSON.stringify(pixel));
  }
  h.aimAt(h.pointed.pos);
  h.step();
  assert.equal(h.publishLineMark()?.selected.targetId, h.pointed.id);
  h.press('KeyF');
  assert.equal(h.state.player.tether.targetId, h.pointed.id);
});

test('the top left pixel of a real tilted view still uses screen distance', async t => {
  const h = await latchFixture(t, { nearPos: { x: 125, z: 38 } });
  h.helpers.worldToScreen = ({ x, z }, out) => Object.assign(out, { x: x - 95, y: (z - 38) / 4, onScreen: true });
  h.aimAt({ x: 95, z: 38 });
  h.step();
  assert.equal(h.publishLineMark()?.selected.targetId, h.pointed.id);
  h.press('KeyF');
  assert.equal(h.state.player.tether.targetId, h.pointed.id);
});

test('a small motion across the midpoint moves the mark on the next frame', async t => {
  const h = await latchFixture(t, { nearPos: { x: 125, z: 108 } });
  h.aimAt({ x: 111, z: 108 });
  h.step();
  assert.equal(h.publishLineMark().selected.targetId, h.near.id);
  h.aimAt({ x: 109, z: 108 }, 988);
  h.step();
  assert.equal(h.publishLineMark().selected.targetId, h.pointed.id);
  h.press('KeyF');
  h.step();
  assert.equal(h.state.player.tether.targetId, h.pointed.id);
});

test('F with only distant bodies leaves the line empty and briefly answers at the press pixel', async t => {
  const h = await latchFixture(t, { outside: true });
  const hud = Object.create(masslineHud);
  // Subscribe the presentation owner to the real denial from this simulation.
  globalThis.document = {};
  try { hud.init({ state: h.state, bus: h.bus, helpers: {} }); }
  finally { delete globalThis.document; }
  h.aimAt(h.near.pos);
  h.step();
  assert.equal(lineAcquisition(h.state).selected.targetId, h.near.id);
  h.press('KeyF');
  h.step();
  assert.equal(h.state.player.tether.active, false);
  assert.equal(h.denials.length, 1);
  assert.equal(h.denials[0].reason, 'out-of-range');
  assert.equal(h.denials[0].targetId, h.near.id);
  assert.equal(h.denials[0].lineActionReceipt.phase, 'latch');
  const el = () => ({ style: {}, attrs: {}, textContent: '',
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; },
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    getBoundingClientRect() { return { left: 0, top: 0, width: 140, height: 20 }; } });
  const dom = { previewEl: el(), previewMark: el(), previewSourceMark: el(), previewSvg: el() };
  const draw = () => hud._updateAcquisitionPreview(dom, h.state, h.p, () => ({ x: 200, y: 400, onScreen: true }));
  draw();
  assert.match(dom.previewEl.textContent, /^Out of reach · .+ 450 m · rope 390 m$/);
  globalThis.document = { body: { getAttribute: (name) => (name === 'data-hud-attention' ? 'fight' : null) }, createElement: () => el() };
  try { draw(); } finally { delete globalThis.document; }
  assert.match(dom.previewEl.textContent, /^Out of reach · .+$/, 'the denial still names its target in a fight');
  assert.doesNotMatch(dom.previewEl.textContent, /450 m|rope 390 m/, 'no denial distances in a fight');
  draw();
  assert.ok(Math.abs(h.state.masslineDenial.untilSimTime - h.state.simTime + SIM_DT - 1.2) < 1e-6);
  assert.equal(dom.previewEl.style.display, 'block');
  assert.equal(dom.previewMark.style.display, 'none');
  const [x, y] = dom.previewEl.style.transform.match(/-?\d+(?=px)/g).map(Number);
  assert.ok(Math.abs(x - 990) < 180 && Math.abs(y - 320) < 80, dom.previewEl.style.transform);
  for (let tick = 0; tick < 90; tick++) h.step();
  hud.retireLineReadouts(h.state);
  assert.equal(h.state.masslineDenial, null, 'an expired press cannot reappear when the save clock rewinds');
  draw();
  assert.equal(dom.previewEl.style.display, 'none');
  h.lift('KeyF');
  h.press('KeyF');
  h.step();
  draw();
  assert.equal(dom.previewEl.style.display, 'block');
  h.bus.emit('save:restoring', {});
  assert.equal(h.state.masslineDenial, null, 'a live press belongs only to the flight it came from');
  draw();
  assert.equal(dom.previewEl.style.display, 'none');
});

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

test('a hostile on the Line leaves a deliberate gun lock intact for both kinds of catch', async (t) => {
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
    if (pointer) {
      // The pointer is still on the hull it caught, and that is aiming at it (db332e6fc4). Off it, the guns
      // must be back on the lock the pilot set: the catch itself gave them no order.
      assert.equal(h.state.player.gunTargetId, h.hostile.id);
      h.aimAt({ x: 160, z: 260 });
      h.step();
      h.step();
    }
    assert.equal(h.state.player.gunTargetId, h.near.id, 'F does not give an order to the guns');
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

for (const clears of [true, false]) test('first F follows a crossing enemy through brief cover, clears=' + clears, async t => {
  const h = await latchFixture(t, { hostileVelocity: { z: 100 } });
  h.helpers.isMasslineObstructed = ({ target }) => target === h.hostile && (!clears || target.pos.z < 0);
  h.aimAt({ ...h.hostile.pos, pickId: h.hostile.id });
  h.step();
  h.press('KeyF');
  h.lift('KeyF');
  assert.equal(h.state.player.tether.active, false);
  h.aimAt(h.near.pos);
  for (let i = 0; i < 14; i++) h.step();
  if (clears) {
    assert.equal(h.state.player.tether.targetId, h.hostile.id);
    assert.equal(h.denials.length, 0);
  } else {
    assert.equal(h.state.player.tether.active, false);
    assert.deepEqual(h.denials.map(d => d.reason), ['blocked']);
  }
});

test('one F catches an approaching enemy only when its surface comes into reach', async t => {
  const h = await latchFixture(t, { hostilePos: { x: 462, z: 0 }, hostileVelocity: { x: -180 } });
  h.aimAt({ ...h.hostile.pos, pickId: h.hostile.id });
  h.step();
  h.press('KeyF');
  assert.equal(h.state.player.tether.active, false);
  h.lift('KeyF');
  for (let i = 0; i < 12; i++) h.step();
  assert.equal(h.state.player.tether.targetId, h.hostile.id);
  assert.equal(h.denials.length, 0);
});
