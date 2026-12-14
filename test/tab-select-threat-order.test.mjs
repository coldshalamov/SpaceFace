// fix-tab-select (owner 12-13 "Tab select doesn't work often weirdly"): Tab is the pilot's one-key
// "give me the thing that is shooting at me". Driven the way a pilot's press travels: a keydown
// descriptor into the REAL input system (src/systems/input.js publishes the select edge and stamps
// what was on the glass through the lane's own projector, tableWorldToScreen, the helper the sim
// worker wires), then the REAL autoTargetAssist system runs the selection step and carries a miss to
// the HUD on the bus.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { input } from '../src/systems/input.js';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { applyLaneCameraFrame, laneCameraFramePayload } from '../src/core/simLaneCommands.js';
import { getFrameInsets, setFrameInsets } from '../src/core/frameInsets.js';
import { tableWorldToScreen } from '../src/render/tabletopPolicy.js';
import { SCANNER_CONTACT_RANGE } from '../src/systems/scannerReadModel.js';

const VIEW = { width: 1920, height: 1080 };

function hostile(id, x, z, extra = {}) {
  return { id, type: 'ship', team: 1, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius: 12, mass: 500,
    data: { ai: { archetype: 'pirate' }, combat: {}, intent: {} }, ...extra };
}
function rock(id, x, z) {
  return { id, type: 'asteroid', team: null, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius: 12, mass: 12,
    collides: true, data: {} };
}
/** A pirate whose AI holds the ship as its target and has the trigger down. */
function shooting(e, playerId = 1) {
  e.data.combat.targetId = playerId;
  e.data.intent.fire = true;
  return e;
}

function rig(contacts) {
  const state = createGameState(1213);
  state.mode = 'flight';
  state.playerId = 1;
  state.simTime = 30;
  state.tick = 1800;
  state.ui = { screenStack: [] };
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 16, data: {} };
  state.player = { id: 1, targetId: null, targetKind: null, heat: 0,
    tether: { active: false, targetId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' } };
  const list = [player, ...contacts];
  state.entities = new Map(list.map((e) => [e.id, e]));
  state.entityList = list;
  const bus = createBus();
  const misses = [];
  bus.on('target:noneInReach', (p) => misses.push(p && p.kind));
  const inputHost = Object.create(input);
  // The sim worker's own projector (laneSimulationService wires exactly this as helpers.worldToScreen).
  inputHost.init({ state, bus, helpers: { worldToScreen: (pos, out) => tableWorldToScreen(state, VIEW, pos, out) } });
  inputHost.ingestLaneDomEvent({ type: 'viewport', width: VIEW.width, height: VIEW.height });
  const assist = Object.create(autoTargetAssist);
  assist.init({ state, bus });
  let lastEdges = [];
  const step = () => {
    state.tick += 1; state.simTime += 1 / 60;
    inputHost.update(1 / 60, state);
    if (state.input.selectEdges && state.input.selectEdges.length) {
      lastEdges = state.input.selectEdges.map((e) => ({ ...e, seen: Array.isArray(e.seen) ? [...e.seen] : e.seen }));
    }
    assist.update(1 / 60, state);
  };
  const press = (code = 'Tab', extra = {}) => {
    inputHost.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code, key: code, timeStamp: 1000, ...extra }));
    step();
    inputHost.ingestLaneDomEvent(flightKeyUpDescriptor({ code }));
    step();
  };
  const pointAt = (x, z) => inputHost.ingestLaneDomEvent({ type: 'cursorProjection', x, z });
  const onGlass = (e) => tableWorldToScreen(state, VIEW, { x: e.pos.x, y: 0, z: e.pos.z }, {}).onScreen === true;
  return {
    state, bus, misses, press, pointAt, onGlass, step, get lastEdges() { return lastEdges; },
    dispose() { inputHost.destroy(); assist.destroy(); },
  };
}

test('Tab locks the visible hostile shooting at the ship, not an off-frame hull nearer the pointer', () => {
  const far = hostile(30, 2400, 0);          // off the frame, but the pointer sits right on it
  const gunner = shooting(hostile(20, 60, -30));
  const idle = hostile(21, -80, 0);
  const r = rig([far, gunner, idle]);
  try {
    assert.equal(r.onGlass(gunner), true, 'precondition: the gunner is in the picture');
    assert.equal(r.onGlass(idle), true, 'precondition: the idle pirate is in the picture');
    assert.equal(r.onGlass(far), false, 'precondition: the far pirate is off the frame');
    r.pointAt(2390, 0);
    r.press();
    assert.equal(r.state.player.targetId, 20, 'first Tab: the hull firing at the ship');
    assert.equal(r.state.player.targetKind, 'hostile');
    r.press();
    assert.equal(r.state.player.targetId, 21, 'second Tab: the other hostile in the picture');
    r.press();
    assert.equal(r.state.player.targetId, 20, 'wraps inside the picture while hostiles are visible');
    idle.pos.x = -2000;
    r.press();
    assert.equal(r.state.player.targetId, 20, 'a departing hostile leaves the cycle immediately');
    assert.deepEqual(r.misses, []);
  } finally { r.dispose(); }
});

test('Tab follows the displayed camera through a change of view during a cycle', () => {
  const left = shooting(hostile(31, -230, 0));
  const right = hostile(32, 174, 0);
  const r = rig([left, right]);
  // A straight-down camera sees 177.8 units on either side. The right hull is inside the
  // last 3% of the real viewport. Its world x is relative to the displayed frame origin.
  const lookAt = (x) => applyLaneCameraFrame(r.state, laneCameraFramePayload({
    frameOriginX: 12000, frameOriginZ: -7000, eyeX: x - 12000, eyeY: 100, eyeZ: 7000,
    quatX: -Math.SQRT1_2, quatY: 0, quatZ: 0, quatW: Math.SQRT1_2,
    displayFov: 90, displayNear: 1, displayFar: 2000,
  }, VIEW.width / VIEW.height));
  try {
    lookAt(-120);
    r.press();
    assert.deepEqual(r.lastEdges[0].seen, [31]);
    assert.equal(r.state.player.targetId, left.id);
    lookAt(0);
    r.press();
    assert.deepEqual(r.lastEdges[0].seen, [32]);
    assert.equal(r.state.player.targetId, right.id);
    lookAt(600);
    r.press();
    assert.deepEqual(r.lastEdges[0].seen, []);
    assert.equal(r.state.player.targetId, right.id, 'nearest sensor contact, even with the distant gunner firing');
  } finally { r.dispose(); }
});

test('tracking without firing yields to the aim line and the nearer of two aligned hulls', () => {
  const tracking = hostile(35, 50, -40);
  tracking.data.combat.targetId = 1;
  const r = rig([tracking, hostile(36, 55, 0), hostile(37, 85, 0)]);
  try {
    r.pointAt(85, 0);
    r.press();
    assert.equal(r.state.player.targetId, 36);
    r.press();
    assert.equal(r.state.player.targetId, 37);
  } finally { r.dispose(); }
});

test('a clear target outranks a shooter under the HUD, which stays selectable when alone', () => {
  const underPanel = shooting(hostile(38, 140, 0));
  const clear = hostile(39, 45, 0);
  const r = rig([underPanel, clear]);
  const prior = { ...getFrameInsets() };
  try {
    setFrameInsets({ right: 0.25 });
    applyLaneCameraFrame(r.state, laneCameraFramePayload({
      frameOriginX: 0, frameOriginZ: 0, eyeX: 0, eyeY: 100, eyeZ: 0,
      quatX: -Math.SQRT1_2, quatY: 0, quatZ: 0, quatW: Math.SQRT1_2, displayFov: 90,
    }, VIEW.width / VIEW.height));
    assert.ok(r.onGlass(underPanel) && r.onGlass(clear));
    r.press();
    assert.equal(r.state.player.targetId, clear.id);
    clear.pos.x = 600;
    r.press();
    assert.equal(r.state.player.targetId, underPanel.id);
  } finally { setFrameInsets(prior); r.dispose(); }
});

test('among hostiles in the picture that are not shooting, Tab takes the one on the aim line', () => {
  const beside = hostile(40, 40, 35);    // right by the pointer, but off the aim line
  const ahead = hostile(41, 95, 3);      // farther from the pointer, on the line
  const r = rig([beside, ahead]);
  try {
    assert.equal(r.onGlass(beside) && r.onGlass(ahead), true, 'precondition: both in the picture');
    r.pointAt(40, 0);
    r.press();
    assert.equal(r.state.player.targetId, 41);
    r.press();
    assert.equal(r.state.player.targetId, 40);
  } finally { r.dispose(); }
});

test('a hostile only off the frame is still locked (its edge arrow), never a silent miss', () => {
  const far = hostile(50, 0, 3000);
  const r = rig([far]);
  try {
    assert.equal(r.onGlass(far), false, 'precondition: off the frame');
    assert.ok(3000 < SCANNER_CONTACT_RANGE, 'precondition: inside sensor range');
    r.pointAt(200, 0);
    r.press();
    assert.equal(r.state.player.targetId, 50);
    assert.deepEqual(r.misses, []);
  } finally { r.dispose(); }
});

test('a WANTED pilot can lock the lawful patrol that has the ship as its target', () => {
  const patrol = shooting(hostile(60, 40, -30, { team: 1 }));
  patrol.data.ai = { lawful: true, archetype: 'patrol', securityTargetId: null };
  const r = rig([patrol, hostile(61, -50, 0)]);
  try {
    r.state.player.heat = 1;
    r.pointAt(-300, 0);
    r.press();
    assert.equal(r.state.player.targetId, 60);
  } finally { r.dispose(); }
});

test('Tab with no hostile in sensor range keeps the lock as it is and tells the HUD; Shift-Tab says so for objects', () => {
  const outOfRange = hostile(70, SCANNER_CONTACT_RANGE + 400, 0);
  const r = rig([outOfRange]);
  try {
    r.pointAt(100, 0);
    r.press();
    assert.equal(r.state.player.targetId, null);
    assert.deepEqual(r.misses, ['hostile']);
    r.press('Tab', { shiftKey: true });
    assert.deepEqual(r.misses, ['hostile', 'object']);
  } finally { r.dispose(); }
  // A rock locked by Shift-Tab stays locked when a Tab finds no hostile.
  const r2 = rig([rock(80, 90, 0)]);
  try {
    r2.pointAt(90, 0);
    r2.press('Tab', { shiftKey: true });
    assert.equal(r2.state.player.targetId, 80);
    r2.press();
    assert.equal(r2.state.player.targetId, 80, 'the object lock stays');
    assert.deepEqual(r2.misses, ['hostile']);
  } finally { r2.dispose(); }
});

test('the Tab edge carries what was on the glass; before any pointer it carries no point', () => {
  const near = hostile(90, 60, 0);
  const far = hostile(91, 0, -3200);
  const r = rig([near, far]);
  try {
    r.state.input.selectEdges = [];
    // No cursor projection yet: the edge must not invent a pointer at the world origin, so the
    // pick runs along the nose (+x) and takes the hull in the picture.
    r.press();
    const edge = r.lastEdges.find((e) => e.kind === 'tab');
    assert.ok(edge, 'the press published a tab edge');
    assert.equal(edge.x, null);
    assert.equal(edge.z, null);
    assert.deepEqual(edge.seen, [90], 'only the hull in the picture is stamped as seen');
    assert.equal(r.state.player.targetId, 90);
  } finally { r.dispose(); }
});
