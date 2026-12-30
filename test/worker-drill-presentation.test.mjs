import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { drill, drillFacingCell, drillReadView, avatarDrawPos, DRILL_CONST } from '../src/systems/drill.js';
import { canInstallAsteroidSiteFromState } from '../src/systems/asteroidSiteReadModel.js';
import { PerspectiveCamera } from 'three';
import { createWorksBoardViewport } from '../src/ui/asteroid/asteroidRenderer3d.js';
import { worksCellRect } from '../src/ui/asteroid/asteroidScreen.js';
import { createPublishedDrillBoardGate } from '../src/ui/asteroid/drillBoardGate.js';
import { readWorksBoard, readWorksDrillSession, classifyWorksBuildSeats } from '../src/ui/asteroid/worksReadModel.js';
import { ghostLensModel } from '../src/ui/asteroid/inspector.js';
import { createDomainDiffer, applyDomainPathUpdate, configureDomainMirroring } from '../src/sim/runtime/simReadModel.js';

function fixture() {
  const state = createGameState(47), bus = createBus();
  const asteroid = { id: 545, type: 'asteroid', alive: true, occupantGeneration: 8,
    pos: { x: 0, z: 0 }, radius: 30, data: { fieldId: 'ordinary-rock', yieldU: 100 } };
  state.entities.set(asteroid.id, asteroid);
  const producer = Object.create(drill);
  producer.init({ state, bus, helpers: {}, registry: { get: () => null } });
  const differ = createDomainDiffer(), domains = new Map();
  const main = { ...state, entities: new Map([[asteroid.id, structuredClone(asteroid)]]), drill: null };
  return { state, main, producer, asteroid,
    publish() {
      const updates = differ.diff(state, state.tick).updates;
      for (const update of updates) applyDomainPathUpdate(domains, structuredClone(update), new Set());
      main.drill = domains.get('drill');
      return updates.filter(update => update.segs[0] === 'drill');
    },
    destroy() { producer.end(); },
  };
}

test('published drill begins the board once after the actual producer field/avatar arrive', () => {
  const f = fixture();let starts = 0, open = true;
  const gate = createPublishedDrillBoardGate({ readDrill: () => f.main.drill,
    readEntity: id => f.main.entities.get(id), isOpen: () => open,
    begin(session) { assert.equal(readWorksDrillSession(session), session);starts++; } });
  try {
    f.publish();gate.request(f.asteroid.id);
    assert.equal(gate.poll(), false);assert.equal(starts, 0);
    assert.equal(f.producer.begin(f.asteroid.id), true);
    assert.equal(gate.poll(), false, 'an accepted intent is not its later publication');
    const updates = f.publish();
    assert.equal(updates.length, 1);assert.deepEqual(updates[0].segs, ['drill']);
    assert.equal(gate.poll(), true);assert.equal(gate.poll(), true);assert.equal(starts, 1);
    assert.equal(gate.ready(), true);
    const view = readWorksDrillSession(f.main.drill);
    assert.deepEqual(avatarDrawPos(view.avatar, DRILL_CONST.TILE), avatarDrawPos(f.state.drill.avatar, DRILL_CONST.TILE));
    const seats = classifyWorksBuildSeats({ field: view.field, avatar: view.avatar, defId: 'fixture', canInstall: () => ({ ok: true }) });
    assert.ok(seats.blocked.some(cell => cell.reason === 'rover-here' && cell.c === view.avatar.col && cell.r === view.avatar.row));
    open = false;assert.equal(gate.ready(), false);gate.invalidate();
    open = true;assert.equal(gate.poll(), false);assert.equal(starts, 1);
  } finally { f.destroy(); }
});

test('a published cut changes the same seat for the ghost, inspection and Faces', () => {
  const f = fixture();
  let started;
  const gate = createPublishedDrillBoardGate({
    readDrill: () => f.main.drill, readEntity: id => f.main.entities.get(id),
    isOpen: () => true, begin(drill) { started = drill; },
  });
  try {
    gate.request(f.asteroid.id);
    f.producer.begin(f.asteroid.id);
    f.publish();
    const cursor = drillFacingCell(gate.read().avatar);
    const selected = { kind: 'machine', id: 'sm_massline_core' };
    const requests = [];
    const siteSys = {
      canInstall(request) {
        requests.push(request);
        return canInstallAsteroidSiteFromState(f.main, request);
      },
    };
    const read = () => readWorksBoard({ drill: gate.read(), cursor, mode: 'build', selected, siteSys, preview: true });
    const solid = read();
    assert.equal(solid.drill, started);
    assert.equal(solid.placement.reason, 'not-hollow');
    assert.notEqual(solid.tile.type, 'empty');

    for (let i = 0; i < 120 && f.state.drill.avatar.row !== cursor.row; i++) {
      f.producer.tickInput({ down: true }, 1 / 60);
    }
    f.state.tick++;
    f.publish();
    const parked = read();
    assert.equal(parked.drill, started, 'the worker updated the live session in place');
    assert.equal(parked.tile, started.field[cursor.col][cursor.row]);
    assert.equal(parked.tile.type, 'empty');
    assert.equal(parked.placement.reason, 'rover-here');
    assert.equal(parked.showMachineGhost, false);
    assert.equal(requests.length, 0, 'solid and rover cells are never offered for installation');

    for (let i = 0; i < 60 && f.state.drill.avatar.row === cursor.row; i++) {
      f.producer.tickInput({ up: true }, 1 / 60);
    }
    f.state.tick++;
    f.publish();
    const board = read();
    assert.equal(board.showMachineGhost, true);
    assert.equal(board.canOk, false);
    assert.equal(board.placement.reason, 'materials');
    assert.equal(ghostLensModel(board.buildDefId, board.placement).lamp, 'coral');
    const faces = classifyWorksBuildSeats({
      field: board.drill.field, avatar: board.drill.avatar, defId: board.buildDefId,
      cursor: board.cursor, placement: board.placement, canInstall: siteSys.canInstall,
    });
    assert.ok(faces.blocked.some(cell => cell.c === cursor.col && cell.r === cursor.row && cell.reason === 'materials'));
    assert.deepEqual(requests, [{ asteroidId: f.asteroid.id, ...cursor, defId: selected.id, preview: true }],
      'the inspected seat gets just one placement query, including its preview');
  } finally { f.destroy(); }
});

test('drill publication feeds renderer and tool readers with current movement, charge, energy and field facts', () => {
  const f = fixture();
  try {
    f.producer.begin(f.asteroid.id);f.publish();
    const original = f.main.drill;
    for (let i = 0; i < 90; i++) f.producer.tickInput({ down: true }, 1 / 60);
    assert.equal(f.producer.armCharge(), true);
    const expectedPreview = f.producer.chargePreview();
    f.state.tick++;f.publish();
    assert.equal(f.main.drill, original, 'normal domain application preserves the board root');
    const view = readWorksDrillSession(f.main.drill);
    assert.ok(view.avatar.row > 0 || view.avatar.isDrilling);
    assert.deepEqual(avatarDrawPos(view.avatar, DRILL_CONST.TILE), avatarDrawPos(f.state.drill.avatar, DRILL_CONST.TILE));
    assert.deepEqual(view.field, JSON.parse(JSON.stringify(f.state.drill.field)), 'wire omission of undefined flags preserves every displayed cell value');
    assert.equal(view.drillEnergy, f.state.drill.drillEnergy);
    assert.equal(view.drillTemp, f.state.drill.drillTemp);
    assert.equal(view.chargeArmed, true);
    assert.deepEqual(drillReadView(f.main).chargePreview(), expectedPreview);
    view.avatar.col = 0;assert.notEqual(f.state.drill.avatar.col, 0, 'transport never exposes the authoritative avatar');
    f.producer.end();f.state.tick++;f.publish();
    assert.equal(f.main.drill, null);assert.equal(readWorksDrillSession(f.main.drill), null);
  } finally { f.destroy(); }
});

test('pending board rejects wrong asteroid, stale lives, replacement and exit-before-publication', () => {
  const f = fixture();let current = null, starts = 0, open = true;
  const gate = createPublishedDrillBoardGate({ readDrill: () => current,
    readEntity: id => f.main.entities.get(id), isOpen: () => open, begin() { starts++; } });
  try {
    f.producer.begin(f.asteroid.id);f.publish();
    gate.request(f.asteroid.id);
    current = { ...f.main.drill, asteroidId: 999 };assert.equal(gate.poll(), false);
    current = { ...f.main.drill, asteroidGeneration: 7 };assert.equal(gate.poll(), false);
    current = { ...f.main.drill };delete current.asteroidGeneration;
    assert.equal(gate.poll(), false, 'legacy data cannot borrow a modern entity generation');
    current = f.main.drill;
    const original = f.main.entities.get(f.asteroid.id);
    f.main.entities.set(f.asteroid.id, { ...original });assert.equal(gate.poll(), false);
    f.main.entities.set(f.asteroid.id, original);original.occupantGeneration++;
    assert.equal(gate.poll(), false);original.occupantGeneration--;
    gate.invalidate();assert.equal(gate.poll(), false);assert.equal(starts, 0);
    gate.request(f.asteroid.id);open = false;assert.equal(gate.poll(), false);assert.equal(starts, 0);
    // Explicit legacy fixture: both the real entity and its owner-produced session lack a generation.
    delete original.occupantGeneration;delete current.asteroidGeneration;
    open = true;gate.request(f.asteroid.id);assert.equal(gate.poll(), true);assert.equal(starts, 1);
  } finally { f.destroy(); }
});

test('drill view is bounded and excludes private references even under expanded diagnostic mirroring', () => {
  const f = fixture();
  try {
    configureDomainMirroring({ expandPaths: [{ segs: [], depth: 8 }] });
    f.producer.begin(f.asteroid.id);
    const d = f.state.drill;
    d.privateOwner = f.state;d.avatar.privateEntity = f.asteroid;
    d.field[0][0].privateOwner = f.state;d.field[0][0].privateCallback = () => {};
    d.cableTrail = Array.from({ length: 2000 }, (_, col) => ({ col, row: 0, entity: f.asteroid }));
    d.field.push(...Array.from({ length: 100 }, () => []));
    f.publish();
    assert.equal(f.main.drill.field.length, DRILL_CONST.COLS);
    assert.equal(f.main.drill.field[0].length, DRILL_CONST.ROWS);
    assert.equal(f.main.drill.cableTrail.length, DRILL_CONST.COLS * DRILL_CONST.ROWS);
    assert.equal(f.main.drill.privateOwner, undefined);
    assert.equal(f.main.drill.avatar.privateEntity, undefined);
    assert.equal(f.main.drill.field[0][0].privateOwner, undefined);
    assert.equal(f.main.drill.cableTrail[0].entity, undefined);
    assert.doesNotThrow(() => structuredClone(f.main.drill));
  } finally { configureDomainMirroring();f.destroy(); }
});

test('Works corner overlay and raycast stay aligned across resize, ancestor scroll and reopen', () => {
  let rect = { left: 0, top: 0, width: 0, height: 0 };
  let reads = 0;
  const canvas = { getBoundingClientRect() { reads++; return rect; } };
  const wrapEl = {};
  const listeners = new Map();
  const host = {
    devicePixelRatio: 1,
    addEventListener(type, fn, capture) {
      if (type === 'scroll') assert.equal(capture, true);
      assert.equal(listeners.has(type), false);
      listeners.set(type, fn);
    },
    removeEventListener(type, fn, capture) {
      if (type === 'scroll') assert.equal(capture, true);
      assert.equal(listeners.get(type), fn);
      listeners.delete(type);
    },
    ResizeObserver: class {
      constructor(fn) { this.fn = fn; }
      observe(el) { assert.equal(el, wrapEl); host.addEventListener('stage', this.fn); }
      disconnect() { host.removeEventListener('stage', this.fn); }
    },
    matchMedia() { return host; },
  };
  function open() {
    const camera = new PerspectiveCamera(50, 1, 1, 2000);
    camera.position.z = 300;
    camera.updateMatrixWorld();
    const board = createWorksBoardViewport({
      canvas, wrapEl, camera, host,
      onResize() {
        camera.aspect = board.canvasAspect();
        camera.updateProjectionMatrix();
      },
    });
    board.mount();
    return board;
  }
  function aligned(board) {
    const before = reads;
    assert.deepEqual(board.boardBounds, rect);
    assert.equal(board.canvasAspect(), rect.width / rect.height);
    const seat = worksCellRect(board.boardBounds, board.projectCell(0, 0));
    const x = (seat.left + seat.right) / 2;
    const y = (seat.top + seat.bottom) / 2;
    assert.ok(x > rect.left && x < rect.left + rect.width / 2);
    assert.ok(y > rect.top && y < rect.top + rect.height / 2);
    assert.deepEqual(board.pickCell(x, y), { col: 0, row: 0 });
    assert.equal(reads, before, 'projection and picking must not measure layout');
    return { x, y };
  }

  const board = open();
  assert.equal(board.canvasAspect(), 1);
  assert.equal(board.pickCell(0, 0), null);
  rect = { left: 20, top: 40, width: 900, height: 600 };
  board.resize(); // begin
  aligned(board);
  rect = { left: 35.5, top: 75, width: 720.5, height: 640 };
  listeners.get('stage')();
  const old = aligned(board);
  rect = { ...rect, left: 5.5, top: -25 };
  listeners.get('scroll')({ type: 'scroll' });
  const moved = aligned(board);
  assert.ok(Math.abs(moved.x - old.x + 30) < 1e-8);
  assert.ok(Math.abs(moved.y - old.y + 100) < 1e-8);
  const good = board.boardBounds;
  rect = { left: 0, top: 0, width: 0, height: 0 };
  listeners.get('resize')();
  assert.equal(board.boardBounds, good);
  board.dispose();
  assert.equal(listeners.size, 0);

  rect = { left: 100, top: 80, width: 1080, height: 720 };
  const reopened = open();
  aligned(reopened);
  host.devicePixelRatio = 2;
  const before = reads;
  listeners.get('change')();
  assert.equal(reads, before + 1);
  aligned(reopened);
  reopened.dispose();
  assert.equal(listeners.size, 0);
});
