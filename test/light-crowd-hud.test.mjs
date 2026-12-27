import test from 'node:test';
import assert from 'node:assert/strict';

import { createLightCrowd, readLightCrowd, CROWD_SECTORS, CROWD_DANGER_MOST,
  CROWD_LEFT, CROWD_RIGHT, CROWD_TOP, CROWD_BOTTOM } from '../src/render/lightCrowd.js';
import { createCameraFramingState, stepCameraFraming } from '../src/render/cameraFraming.js';
import { createThreatHalo } from '../src/ui/threatHalo.js';
import { drawCrowdDensity } from '../src/ui/chart/chartMinimap.js';
import { swarmNearFloor, SWARM_ZOOM } from '../src/render/tabletopPolicy.js';
import { createFloatingText, LIGHT_NUMBERS_ON_SCREEN } from '../src/ui/floatingText.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { crowdFixtureSlot, lightSlot, lightState } from '../tools/lightCrowdFixture.js';

const PILOT = { id: 1, type: 'ship', team: 0, alive: true, radius: 12, pos: { x: 5000, z: -3000 }, vel: { x: 0, z: 0 }, data: {} };
const at = (dx, dz, more = {}) => ({ x: PILOT.pos.x + dx, z: PILOT.pos.z + dz, ...more });
const read = (rows, origin, crowd = createLightCrowd()) => readLightCrowd(crowd, lightSlot(rows, origin), PILOT);

test('counts enemies by direction from the pilot, whatever the table origin', () => {
  const rows = [at(100, 0), at(100, 5), at(0, 400), at(-700, 0), at(0, -90),
    at(50, 50, { state: lightState(2) }), at(60, 60, { state: lightState(5) })];
  const a = read(rows, { x: 0, z: 0 });
  const b = read(rows, { x: 4096, z: -4096 });
  assert.equal(a.total, 5, 'wreck pieces and rocks are not enemies');
  assert.deepEqual([...a.count], [...b.count]);
  assert.equal(a.count[0], 2);
  assert.equal(a.count[CROWD_SECTORS / 4], 1);
  assert.equal(a.count[CROWD_SECTORS / 2], 1);
  assert.equal(a.count[CROWD_SECTORS * 3 / 4], 1);
  assert.ok(Math.abs(a.nearest - 90) < 0.5);
  assert.ok(a.strength[0] > a.strength[CROWD_SECTORS / 2], 'near and many press harder than far and one');
  // Screen right is world -X.
  assert.deepEqual([a.sideCount[CROWD_TOP], a.sideCount[CROWD_RIGHT], a.sideCount[CROWD_BOTTOM], a.sideCount[CROWD_LEFT]], [1, 1, 1, 2]);
  assert.equal(a.grid.reduce((n, v) => n + v, 0), 5);
});

test('bodies past the view are counted by screen side', () => {
  const crowd = createLightCrowd();
  Object.assign(crowd.view, { left: 500, right: 500, up: 300, down: 300 });
  read([at(900, 0), at(950, 20), at(-800, 0), at(0, 700), at(100, 100)], undefined, crowd);
  assert.deepEqual([...crowd.off], [1, 1, 0, 2]);
  assert.ok(crowd.offX[CROWD_LEFT] > 900);
});

test('only attacks nearly landed and aimed at the hull are dangers, for every pattern', () => {
  const wind = (pattern, more) => ({ state: lightState(1, 1, pattern), warn: 0.9, ...more });
  const hit = (row) => read([row]).dangerCount === 1;
  const p = PILOT.pos;
  // Reach 0: a gun and a sniper are judged by their line, from however far.
  assert.ok(hit(at(900, 0, wind(5, { tx: p.x, tz: p.z }))), 'sniper aimed at the pilot');
  assert.ok(hit(at(400, 0, wind(2, { tx: p.x + 40, tz: p.z }))), 'gun whose line runs through the pilot');
  assert.ok(!hit(at(400, 0, wind(2, { tx: p.x, tz: p.z + 200 }))), 'gun aimed wide');
  // A ram is judged by its lane, not only by where it ends.
  assert.ok(hit(at(200, 0, wind(1, { tx: p.x - 300, tz: p.z, reach: 20 }))));
  assert.ok(!hit(at(200, 100, wind(1, { tx: p.x - 300, tz: p.z + 100, reach: 20 }))));
  assert.ok(hit({ ...at(200, 0, { tx: p.x - 100, tz: p.z, reach: 20 }), state: lightState(1, 2, 1) }), 'a dash under way');
  // Lob, blast and mine: the reach already holds the pilot's radius.
  assert.ok(hit(at(500, 0, wind(3, { tx: p.x + 60, tz: p.z, reach: 80 }))));
  assert.ok(!hit(at(500, 0, wind(3, { tx: p.x + 300, tz: p.z, reach: 80 }))));
  assert.ok(hit(at(70, 0, wind(7, { reach: 90 }))));
  assert.ok(hit(at(40, 0, { state: lightState(3, 1, 0), warn: 0.9, reach: 50 })), 'mine');
  assert.ok(hit(at(100, 0, wind(4, { tx: p.x, tz: p.z }))), 'clamp close by');
  assert.ok(!hit(at(700, 0, wind(4, { tx: p.x, tz: p.z }))));
  assert.ok(!hit(at(900, 0, { ...wind(5, { tx: p.x, tz: p.z }), warn: 0.3 })), 'a warning just begun');

  const many = read(Array.from({ length: 30 }, (_, i) => at(900, 0, { ...wind(5, { tx: p.x, tz: p.z }), warn: 0.6 + i / 100 })));
  assert.equal(many.dangerCount, CROWD_DANGER_MOST);
  assert.deepEqual(many.dangers.map((d) => Math.round(d.warn * 100)), [89, 88, 87, 86]);
  assert.equal(new Set(many.dangers).size, CROWD_DANGER_MOST, 'records are reused, never aliased');
});

test('no rows leaves nothing behind', () => {
  const crowd = createLightCrowd();
  readLightCrowd(crowd, crowdFixtureSlot(100, PILOT.pos), PILOT);
  readLightCrowd(crowd, { light: new Float32Array(0), lightCount: 0 }, PILOT);
  const empty = createLightCrowd();
  assert.equal(crowd.total, 0);
  assert.equal(crowd.dangerCount, 0);
  assert.deepEqual([...crowd.strength, ...crowd.sideCount, ...crowd.off], [...empty.strength, ...empty.sideCount, ...empty.off]);
});

// ---- camera ---------------------------------------------------------------------------------------------

const VIEW = { baseZoom: 560, fov: 42, aspect: 16 / 9, tiltDeg: 74 };
const flightState = () => ({ mode: 'flight', playerId: 1, entities: new Map([[1, PILOT]]), settings: {}, render: {}, player: {}, simTime: 0 });
const local = { x: 0, z: 0 };
const step = (framing, state) => stepCameraFraming(framing, state, PILOT, local.x, local.z,
  { ...VIEW, frameOriginX: PILOT.pos.x, frameOriginZ: PILOT.pos.z }, 1 / 60);
const snapshot = (out) => JSON.stringify(out);

test('camera: an empty crowd changes nothing, and a gone crowd fades to exactly that', () => {
  const plain = createCameraFramingState(0, 0, VIEW.baseZoom), empty = createCameraFramingState(0, 0, VIEW.baseZoom);
  const a = flightState(), b = flightState();
  b.render.lightCrowd = createLightCrowd();
  for (let i = 0; i < 60; i++) assert.equal(snapshot(step(empty, b)), snapshot(step(plain, a)));
  assert.equal(empty.crowd, null);

  readLightCrowd(b.render.lightCrowd, crowdFixtureSlot(500, PILOT.pos), PILOT);
  for (let i = 0; i < 300; i++) step(empty, b);
  readLightCrowd(b.render.lightCrowd, null, PILOT);
  for (let i = 0; i < 1200; i++) { step(empty, b); step(plain, a); }
  assert.equal(empty.crowd, null);
  assert.ok(Math.abs(empty.output.zoom - plain.output.zoom) < 0.01);
  assert.ok(Math.abs(empty.output.focusX - plain.output.focusX) < 0.01);
});

test('camera: leans to the crowd, opens for it within the band, and keeps the pilot central', () => {
  const framing = createCameraFramingState(0, 0, VIEW.baseZoom);
  const state = flightState();
  const rows = Array.from({ length: 300 }, (_, i) => at(350 + (i % 20) * 15, (i % 15) * 14 - 100));
  state.render.lightCrowd = read(rows);
  let out;
  for (let i = 0; i < 600; i++) out = step(framing, state);
  assert.ok(out.threatBiasX > 0, 'leans toward the mass');
  assert.ok(out.zoom > VIEW.baseZoom && out.zoom <= VIEW.baseZoom * 1.15 + 0.01, `zoom ${out.zoom}`);
  assert.equal(out.clampedToSafeZone, false);
});

test('camera: bodies dying, arriving and crossing never pump the frame', () => {
  const framing = createCameraFramingState(0, 0, VIEW.baseZoom);
  const state = flightState();
  const crowd = state.render.lightCrowd = createLightCrowd();
  let s = 11;
  const random = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const born = () => { const a = random() * 6.283, d = 200 + random() * 700; return at(Math.cos(a) * d, Math.sin(a) * d); };
  const rows = Array.from({ length: 500 }, born);
  let previous = null, direction = 0, reversals = 0, travel = 0, worst = 0;
  for (let i = 0; i < 900; i++) {
    for (let k = 0; k < 8; k++) rows[(random() * rows.length) | 0] = born();
    read(rows, undefined, crowd);
    const out = step(framing, state);
    if (i > 300) {
      const change = out.zoom - previous;
      travel += Math.abs(change);
      worst = Math.max(worst, Math.abs(change));
      if (Math.abs(change) > 0.02) {
        const now = Math.sign(change);
        if (direction && now !== direction) reversals++;
        direction = now;
      }
    }
    previous = out.zoom;
  }
  assert.ok(reversals <= 4, `zoom reversals ${reversals}`);
  assert.ok(worst < 0.5, `largest step ${worst} wu`);
  assert.ok(travel < 30, `zoom travel ${travel} wu over 10 s`);
});

test('camera: at combat speed inside a churning ring, with ships, nothing swings and the pilot stays central', () => {
  const mover = { ...PILOT, pos: { ...PILOT.pos }, vel: { x: 180, z: 60 } };
  const ship = (id, dx, dz) => ({ id, type: 'ship', team: 2, alive: true, radius: 16, hull: 50,
    pos: { x: PILOT.pos.x + dx, z: PILOT.pos.z + dz }, vel: { x: 0, z: 0 }, data: {} });
  const run = (withCrowd) => {
    const framing = createCameraFramingState(0, 0, VIEW.baseZoom);
    const state = flightState();
    state.entities = new Map([[1, mover], [7, ship(7, 300, 100)], [8, ship(8, -260, -140)]]);
    const crowd = createLightCrowd();
    if (withCrowd) state.render.lightCrowd = crowd;
    let s = 23;
    const random = () => (s = (s * 48271) % 2147483647) / 2147483647;
    const born = () => { const a = random() * 6.283, d = 250 + random() * 500; return at(Math.cos(a) * d, Math.sin(a) * d); };
    const rows = Array.from({ length: 500 }, born);
    const last = {}, turn = {}, reversals = { focusX: 0, focusZ: 0, leadX: 0, leadZ: 0 };
    for (let i = 0; i < 900; i++) {
      for (let k = 0; k < 8; k++) rows[(random() * rows.length) | 0] = born();
      readLightCrowd(crowd, lightSlot(rows), mover);
      const out = stepCameraFraming(framing, state, mover, 0, 0,
        { ...VIEW, frameOriginX: mover.pos.x, frameOriginZ: mover.pos.z }, 1 / 60);
      assert.equal(out.clampedToSafeZone && i > 120, false, `frame ${i}`);
      for (const key of Object.keys(reversals)) {
        const change = out[key] - (last[key] ?? out[key]);
        last[key] = out[key];
        if (i < 300 || Math.abs(change) < 0.05) continue;
        const now = Math.sign(change);
        if (turn[key] && now !== turn[key]) reversals[key]++;
        turn[key] = now;
      }
    }
    return { reversals, out: framing.output };
  };
  const bare = run(false), crowded = run(true);
  for (const key of Object.keys(bare.reversals)) {
    assert.ok(crowded.reversals[key] <= bare.reversals[key] + 4, `${key} reversals ${crowded.reversals[key]}`);
  }
  assert.ok(Math.abs(crowded.out.leadX - bare.out.leadX) < 1 && Math.abs(crowded.out.leadZ - bare.out.leadZ) < 1,
    'a surrounding crowd leaves the velocity lead alone');
});

test('near floor: a row holds it like a ship, with the wider leave range and never over a turned wheel', () => {
  const state = { ...flightState(), run: { kind: 'survival', ruleset: 'swarm', phase: 'active' }, mode: 'flight' };
  const floor = (dx, range, wheel = SWARM_ZOOM.rest) => {
    state.render.lightCrowd = read([at(dx, 0)]);
    return swarmNearFloor(state, PILOT, wheel, range);
  };
  assert.ok(floor(SWARM_ZOOM.nearRangeWU - 10, SWARM_ZOOM.nearRangeWU) > 0);
  const between = (SWARM_ZOOM.nearRangeWU + SWARM_ZOOM.nearLeaveWU) / 2;
  assert.equal(floor(between, SWARM_ZOOM.nearRangeWU), 0, 'not yet on');
  assert.ok(floor(between, SWARM_ZOOM.nearLeaveWU) > 0, 'still on');
  assert.equal(floor(SWARM_ZOOM.nearLeaveWU + 10, SWARM_ZOOM.nearLeaveWU), 0);
  assert.equal(floor(100, SWARM_ZOOM.nearRangeWU, SWARM_ZOOM.rest * 1.2), 0);
});

// ---- halo and scope -------------------------------------------------------------------------------------

function fakeElement() {
  const el = { style: {}, attributes: {}, children: [], setAttribute(k, v) { this.attributes[k] = v; },
    getAttribute(k) { return this.attributes[k] ?? null; }, removeAttribute(k) { delete this.attributes[k]; },
    appendChild(c) { this.children.push(c); c.parentNode = this; }, removeChild(c) { this.children.splice(this.children.indexOf(c), 1); } };
  return el;
}

// The chase camera's handedness: world +X is screen left, +Z is up. 0.5 px a wu, pilot mid-screen.
const toScreen = (w, out = {}) => {
  out.x = 640 - (w.x - PILOT.pos.x) * 0.5;
  out.y = 360 - (w.z - PILOT.pos.z) * 0.5;
  out.onScreen = out.x >= 0 && out.x <= 1280 && out.y >= 0 && out.y <= 720;
  return out;
};

function runHalo(rows, { swarm = true } = {}) {
  globalThis.document = { createElement: fakeElement };
  try {
    const halo = createThreatHalo(fakeElement());
    const state = { mode: 'flight', playerId: 1, tick: 10, simTime: 1, entities: new Map([[1, PILOT]]), entityList: [PILOT],
      render: {}, player: {}, run: swarm ? { kind: 'survival', ruleset: 'swarm', phase: 'active' } : null };
    if (rows) state.render.lightCrowd = read(rows);
    for (let i = 0; i < 2; i++) {
      halo.update(PILOT, state, toScreen, null, true);
      if (rows) read(rows, undefined, state.render.lightCrowd);
    }
    halo.update(PILOT, state, toScreen, null, true);
    return halo.records;
  } finally { delete globalThis.document; }
}

test('halo: a crowd with no full ship shows a band, a counted arrow and no body marks', () => {
  // All of it to the screen's left, out of frame.
  const rows = Array.from({ length: 200 }, (_, i) => at(1500 + (i % 10) * 20, (i % 20) * 10 - 100));
  const records = runHalo(rows);
  assert.equal(records.visible, true);
  const band = records.band.filter((r) => r.show);
  assert.ok(band.length >= 1 && band.every((r) => r.edge === 'left'), 'band on the side the crowd is');
  const groups = records.groups.filter((r) => r.show);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].edge, 'left');
  assert.equal(groups[0].tagKind, '×200');
  assert.equal(records.hostiles.filter((r) => r.show).length, 0);
  assert.equal(records.imminent.filter((r) => r.show).length, 0);
});

test('halo: an off-screen attack about to land gets its own mark; an on-screen one does not', () => {
  const aimed = (dx) => at(dx, 0, { state: lightState(1, 1, 5), warn: 0.9, tx: PILOT.pos.x, tz: PILOT.pos.z });
  assert.equal(runHalo([aimed(-1900)]).imminent.filter((r) => r.show && r.edge === 'right').length, 1);
  assert.equal(runHalo([aimed(-300)]).imminent.filter((r) => r.show).length, 0);
});

test('halo: with no rows the records say nothing new', () => {
  const none = runHalo(null), empty = runHalo([]);
  for (const records of [none, empty]) {
    assert.equal(records.visible, false);
    assert.ok([...records.band, ...records.groups, ...records.imminent, ...records.hostiles, ...records.missiles].every((r) => !r.show));
  }
});

test('scope: the crowd is drawn as cells, and nothing without one', () => {
  const calls = { rect: 0, fill: 0 };
  const ctx = { save() {}, restore() {}, beginPath() {}, rect() { calls.rect++; }, fill() { calls.fill++; } };
  const project = (x, z, out) => { out.x = x; out.y = z; return out; };
  assert.equal(drawCrowdDensity(ctx, createLightCrowd(), project, 0.2, '#f00'), 0);
  assert.equal(calls.fill, 0);
  const drawn = drawCrowdDensity(ctx, readLightCrowd(createLightCrowd(), crowdFixtureSlot(500, PILOT.pos), PILOT), project, 0.2, '#f00');
  assert.ok(drawn > 0 && drawn === calls.rect && calls.fill === 3);
});

// ---- damage totals --------------------------------------------------------------------------------------

test('damage totals: a handful at most, the sum is kept, and none sits on the pilot', (t) => {
  const made = [];
  const element = () => {
    const el = { id: '', className: '', children: [], style: { setProperty() {} }, offsetWidth: 30, offsetHeight: 20,
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, removeAttribute() {}, remove() {},
      get textContent() { return this._text ?? this.children.map((c) => c.textContent).join(''); },
      set textContent(v) { this.children.length = 0; this._text = String(v); },
      appendChild(c) { this.children.push(c); return c; } };
    made.push(el);
    return el;
  };
  const doc = { createElement: element, getElementById: (id) => made.find((el) => el.id === id) || null, querySelectorAll: () => [], querySelector: () => null };
  doc.head = element();
  doc.body = element();
  globalThis.document = doc;
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  const bus = createBus();
  const state = createGameState(4242);
  state.mode = 'flight';
  state.playerId = 1;
  state.entities.set(1, { ...PILOT, occupantGeneration: 1 });
  const text = createFloatingText({ state, bus, helpers: { worldToScreen: toScreen } });
  t.after(() => text.destroy());
  const groups = [at(0, 0), at(20, 10), at(-400, 0), at(0, 300)].map((p) => ({ ...p, amount: 10 }));
  for (let i = 0; i < 5; i++) bus.emit('light:hurt', { groups });
  const words = doc.getElementById('sf-floattext').children.filter((el) => el.style.display === 'block');
  assert.equal(words.length, LIGHT_NUMBERS_ON_SCREEN);
  assert.equal(words.reduce((sum, el) => sum + Number(el.textContent), 0), 200);
  text.update(1 / 60);
  for (const el of words) {
    if (el.style.opacity === '0') continue;
    const [, x, y] = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px/.exec(el.style.transform);
    assert.ok(Math.abs(x - 640) >= 55 || Math.abs(y - 360) >= 55, `a total at ${x},${y} covers the pilot`);
  }
});
