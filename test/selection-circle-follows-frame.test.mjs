// R1-2: the selection circle sits under the hull as DRAWN this frame (state.render.frameRecord.presented)
// and drops the moment that body is not drawn, dead, removed or no longer the picked target.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createTargetReticle } from '../src/render/targetReticle.js';
import { resolveSelectionSigil, sigilLayerHeights, SIGIL_CLASS } from '../src/render/selectionSigil.js';
import { scanner } from '../src/systems/scanner.js';

globalThis.window = globalThis.window || { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 };
globalThis.document = { body: { classList: { contains: () => false } } }; // no mouse pointer: circle only
const localize = (x, z, out) => { out.x = x; out.z = z; return out; };
const STEP = 1 / 60;

function rig() {
  const enemy = { id: 9, alive: true, radius: 10, team: 'raiders', type: 'fighter', pos: { x: 100, z: 50 } };
  const drawn = { x: 103, z: 47, rot: 0, on: true };
  const state = {
    player: { id: 1, team: 'player', targetId: 9, targetKind: 'hostile' },
    entities: new Map([[9, enemy]]),
    settings: { video: {}, accessibility: {} },
    render: {
      frameRecord: {
        frame: 5, alpha: 1,
        presented: (id, out) => (id === 9 && drawn.on ? Object.assign(out, { x: drawn.x, z: drawn.z, rot: 0 }) : null),
      },
    },
  };
  const reticle = createTargetReticle({
    scene: new THREE.Scene(), eventTarget: new EventTarget(), resolve: (s) => {
      const r = resolveSelectionSigil(s);
      return r;
    },
  });
  let wallT = 0;
  const run = (n = 1) => { for (let i = 0; i < n; i++) { wallT += STEP; reticle.update(state, localize, { wallDt: STEP, wallT, reduced: false }); } };
  return { enemy, drawn, state, reticle, run };
}

test('the circle sits at the drawn pose, not the sim position', () => {
  const { reticle, run, drawn } = rig();
  run(3);
  const at = reticle.sigil.inspect();
  assert.ok(at.visible, 'circle is up');
  assert.equal(at.x, 103); assert.equal(at.z, 47);
  drawn.x = 110; drawn.z = 40; // the hull is drawn elsewhere next frame
  run(1);
  assert.equal(reticle.sigil.inspect().x, 110);
  assert.equal(reticle.sigil.inspect().z, 40);
  reticle.dispose();
});

test('the circle drops this frame when the body is no longer drawn', () => {
  const { reticle, run, drawn } = rig();
  run(3);
  assert.ok(reticle.sigil.inspect().visible);
  drawn.on = false;
  run(1);
  assert.equal(reticle.sigil.inspect().visible, false, 'no fold, no linger');
  reticle.dispose();
});

test('the circle drops this frame when the target is removed or dies', () => {
  for (const kill of [(e, s) => s.entities.delete(9), (e) => { e.alive = false; }]) {
    const { reticle, run, state, enemy } = rig();
    run(3);
    assert.ok(reticle.sigil.inspect().visible);
    kill(enemy, state);
    run(1);
    assert.equal(reticle.sigil.inspect().visible, false);
    reticle.dispose();
  }
});

test('a lock the player lets go of still folds away over a few frames', () => {
  const { reticle, run, state } = rig();
  run(3);
  state.player.targetId = null;
  state.player.targetKind = null;
  run(1);
  assert.equal(reticle.sigil.inspect().visible, true, 'folds, not a pop');
  run(40);
  assert.equal(reticle.sigil.inspect().visible, false);
  reticle.dispose();
});

// fh2-feel-frame-33: a hailed ship with NO lock held wears the same blue circle + hail glyph
// as the locked hailable (contact-hail-glyph landed that locked path). The producer here is
// the real scanner hail route (contactHail:request -> offer -> player.hailTargetId mirror, as
// in contact-hail-mirror.test.mjs); the pilot then lets the lock go while the mirror still
// names the contact, and clearing the hail (cancel) drops the circle.
function hailRig() {
  const playerEnt = { id: 1, type: 'ship', alive: true, team: 0, radius: 6, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const patrol = {
    id: 7, type: 'ship', alive: true, team: 2, radius: 12, pos: { x: 160, z: 0 }, vel: { x: 0, z: 0 },
    data: { trafficRole: 'patrol', callsign: 'CONCORD SEVEN', ai: { passive: true, lawful: true, spawnContext: 'patrol' } },
  };
  const pirate = {
    id: 9, type: 'ship', alive: true, team: 1, radius: 10, pos: { x: -160, z: 0 }, vel: { x: 0, z: 0 },
    data: { trafficRole: 'pirate', ai: { archetype: 'pirate' } },
  };
  const entities = new Map([[1, playerEnt], [7, patrol], [9, pirate]]);
  const state = {
    mode: 'flight', simTime: 10, tick: 600, meta: {}, playerId: 1,
    settings: { video: {}, accessibility: {} },
    player: {
      team: 0, pos: { x: 0, z: 0 }, targetId: 7, targetKind: 'object',
      credits: 4321, heat: 0, activeShipIndex: 0,
      ownedShips: [{ defId: 'ship_kestrel', fittings: [null, null, null, null, null, 'mod_cargo_scanner_s'] }],
      moduleInventory: [], cargo: { items: {} },
    },
    entities, entityList: [...entities.values()],
    input: { actions: {} }, ui: { docked: false },
    world: { currentSectorId: 'sector_test', scanPings: {} },
    factions: { faction_scn: { rep: 7 } }, traffic: { freighters: [] },
    pirateParley: { squads: {} }, economy: {}, missions: {}, scenario: {}, story: {},
    combat: {}, stationLife: null,
    render: {
      frameRecord: {
        frame: 5, alpha: 1,
        // Drawn 3/-2 off the sim pose, as the frame record answers in flight.
        presented: (id, out) => {
          const e = entities.get(id);
          if (!e) return null;
          out.x = e.pos.x + 3; out.z = e.pos.z - 2; out.rot = 0;
          return out;
        },
      },
    },
  };
  const listeners = new Map();
  const events = [];
  const bus = {
    events,
    on(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); },
    off(name, fn) { const rows = listeners.get(name) || []; const i = rows.indexOf(fn); if (i >= 0) rows.splice(i, 1); },
    emit(name, payload) {
      events.push({ name, payload: payload === undefined ? payload : structuredClone(payload) });
      for (const fn of [...(listeners.get(name) || [])]) fn(payload);
    },
  };
  const system = Object.create(scanner);
  system.init({ state, bus });
  return { state, bus, system, patrol, pirate };
}

// Run the real scanner retention poll past several poll cadences (and past the immediate
// target-dirty poll on unlock): the offer — and its mirror — must survive on the live route,
// not just while nobody asks the scanner again.
function runRetentionPolls(rig, steps = 40) {
  for (let i = 0; i < steps; i++) {
    rig.state.tick++;
    rig.state.simTime += 1 / 60;
    rig.system.update(1 / 60, rig.state);
  }
}

function requestHailViaScanner(rig) {
  rig.bus.emit('contactHail:request', { targetId: 7, source: 'test' });
  const offer = rig.bus.events.filter((r) => r.name === 'contactHail:offer').at(-1)?.payload;
  assert.ok(offer, 'the real request route produced an offer');
  assert.equal(rig.state.player.hailTargetId, 7, 'the scanner published the hail mirror');
  return offer;
}

test('hail unlocked: the hailed ship wears the blue circle with the hail glyph at its drawn pose', () => {
  const rig = hailRig();
  requestHailViaScanner(rig);
  // The pilot lets the lock go; the scanner retention poll keeps the live offer (and its
  // published mirror) past the immediate target-dirty poll and the 5 Hz cadence.
  rig.state.player.targetId = null;
  rig.state.player.targetKind = null;
  runRetentionPolls(rig);
  assert.equal(rig.state.player.hailTargetId, 7, 'the mirror survives unlock through the real scanner poll');

  const subject = resolveSelectionSigil(rig.state);
  assert.ok(subject, 'the hailed ship is marked with no lock held');
  assert.equal(subject.id, 7);
  assert.equal(subject.klass, SIGIL_CLASS.FRIENDLY, 'blue focus class, not cargo/hostile');
  assert.equal(subject.hailGlyph, true, 'the same glyph verdict as the locked hailable');
  assert.equal(subject.x, 163);
  assert.equal(subject.z, -2);

  // Through the live reticle route into the shader uniforms.
  const reticle = createTargetReticle({ scene: new THREE.Scene(), eventTarget: new EventTarget() });
  let wallT = 0;
  for (let i = 0; i < 4; i++) {
    rig.state.tick++;
    wallT += STEP;
    reticle.update(rig.state, localize, { wallDt: STEP, wallT, reduced: false });
  }
  assert.equal(reticle.sigil._u.uKlass.value, 1, 'friendly (blue) class code reaches the shader');
  assert.equal(reticle.sigil._u.uHail.value, 1, 'the hail glyph lights with no lock held');
  assert.equal(reticle.sigil.inspect().hailGlyph, true);
  assert.equal(reticle.sigil.inspect().x, 163);
  reticle.dispose();
});

test('hail unlocked: clearing the hail drops the circle', () => {
  const rig = hailRig();
  const offer = requestHailViaScanner(rig);
  rig.state.player.targetId = null;
  rig.state.player.targetKind = null;
  runRetentionPolls(rig);
  assert.equal(rig.state.player.hailTargetId, 7, 'retained through the poll before the circle is judged');
  assert.ok(resolveSelectionSigil(rig.state), 'circle up while the hail lives');

  const reticle = createTargetReticle({ scene: new THREE.Scene(), eventTarget: new EventTarget() });
  let wallT = 0;
  const runFrames = (n) => {
    for (let i = 0; i < n; i++) {
      rig.state.tick++;
      wallT += STEP;
      reticle.update(rig.state, localize, { wallDt: STEP, wallT, reduced: false });
    }
  };
  runFrames(3);
  assert.ok(reticle.sigil.inspect().visible, 'circle up under the live hail');

  rig.bus.emit('contactHail:cancel', { requestId: offer.requestId, targetId: 7 });
  assert.equal(rig.state.player.hailTargetId, null, 'cancel clears the mirror');
  assert.equal(resolveSelectionSigil(rig.state), null, 'no circle once the hail clears');
  runFrames(40);
  assert.equal(reticle.sigil.inspect().visible, false, 'the circle folds away');
  reticle.dispose();
});

test('hail unlocked: a real lock held at the same time keeps priority over the hailed ship', () => {
  const rig = hailRig();
  requestHailViaScanner(rig);
  rig.state.player.targetId = 9;
  rig.state.player.targetKind = 'hostile';
  const subject = resolveSelectionSigil(rig.state);
  assert.ok(subject);
  assert.equal(subject.id, 9, 'the lock is marked, not the hailed patrol');
  assert.equal(subject.klass, SIGIL_CLASS.HOSTILE, 'the hostile lock keeps its red verdict');
  assert.equal(subject.hailGlyph, false);
});

test('hail unlocked: a hostile hailed hull never wears the blue glyph', () => {
  const rig = hailRig();
  rig.state.player.targetId = null;
  rig.state.player.targetKind = null;
  rig.state.player.hailTargetId = 9; // mirror naming the pirate
  const subject = resolveSelectionSigil(rig.state);
  assert.ok(!subject || (subject.klass !== SIGIL_CLASS.FRIENDLY && subject.hailGlyph !== true),
    'no blue glyph over a hostile hull');
});

test('the circle lies under the hull: rune ring 0.4 to 1.2 WU below the hull base, deck layer lower still', () => {
  for (const body of [2, 6, 10, 44, 200]) {
    const h = sigilLayerHeights(body);
    const base = -0.24 * body;
    assert.ok(h.rune <= base - 0.4 + 1e-9 && h.rune >= base - 1.2 - 1e-9, `rune ring hangs 0.4..1.2 below the base of a ${body} hull`);
    assert.ok(h.deck < h.rune, 'the hexagram deck lies under the rune ring');
  }
  const { reticle, run } = rig();
  run(3);
  assert.ok(reticle.sigil.mesh.position.y < -0.24 * 10, 'the drawn deck layer is below a radius-10 hull base');
  reticle.dispose();
});
