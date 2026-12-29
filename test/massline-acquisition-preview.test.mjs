import test from 'node:test';
import assert from 'node:assert/strict';

import * as scoring from '../src/combat/masslineTargetScoring.js';
const { rankMasslineIntent } = scoring;
import { isAttachable, tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineObstructed } from '../src/systems/tetherAcquisition.js';
import { createBus } from '../src/core/eventBus.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { masslineHud, masslineHudInputsUnchanged } from '../src/ui/masslineHud.js';
import { resolveMasslineBracketRead } from '../src/ui/line/model.js';
import { getPromptDevice, setPromptDevice } from '../src/ui/bindings.js';
import { publishMassSeedLatchPreview } from '../src/systems/massSeed.js';
import { createDomainDiffer, applyDomainPathUpdate, createReadModel, applySpawnInfos } from '../src/sim/runtime/simReadModel.js';

const player = () => ({
  id: 1,
  type: 'ship',
  alive: true,
  team: 0,
  pos: { x: 0, z: 0 },
  vel: { x: 70, z: 0 },
  rot: 0,
  radius: 8,
  mass: 200,
  data: { combat: {}, weapons: [] },
});

const target = (id, type, x, z, options = {}) => ({
  id,
  type,
  alive: true,
  team: options.team ?? 0,
  pos: { x, z },
  vel: { x: options.vx ?? 0, z: options.vz ?? 0 },
  radius: options.radius ?? 10,
  mass: options.mass ?? 500,
  data: options.data || {},
});

test('latch ranking: forward+right steering picks the heavy anchor over an off-intent hostile, and says why', () => {
  const p = player();
  const anchor = target('anchor-right', 'asteroid', 150, 145, { mass: 5200, radius: 34 });
  const decoy = target('decoy-left', 'ship', 105, -40, {
    mass: 80,
    team: 1,
    data: { ai: { huntPlayer: true } },
  });
  const ranked = rankMasslineIntent(p, [anchor, decoy], {
    maxRange: 390,
    aim: { active: false, heading: { x: 0.72, z: 0.69 } },
    turnIntent: 1,
    isHostile: (candidate) => candidate.id === decoy.id,
  });
  assert.equal(ranked[0].id, anchor.id,
    'forward+right steering must beat an off-intent hostile selected by the weapon layer');
  assert.equal(ranked[0].reasons.context.source, 'turn-side-anchor');
  assert.equal(ranked[0].reasons.context.id, 'massive-anchor-sling');
  assert.ok(ranked[0].reasons.context.axes.aim > ranked[1].reasons.context.axes.aim,
    'with no cursor the heading stands in on the aim axis');
});

test('latch ranking: a clear cursor paint beats the broad anchor preference immediately', () => {
  const p = player();
  const anchor = target('anchor-right', 'asteroid', 150, 145, { mass: 5200, radius: 34 });
  const decoy = target('towable-decoy', 'wreck', 105, -40, { mass: 80 });
  const ranked = rankMasslineIntent(p, [anchor, decoy], {
    maxRange: 390,
    aim: { active: true, point: { x: decoy.pos.x, z: decoy.pos.z }, heading: { x: 0.72, z: 0.69 } },
    turnIntent: 1,
  });
  assert.equal(ranked[0].id, decoy.id, 'a cursor on the wreck must win');
  assert.equal(ranked[0].reasons.context.source, 'cursor-paint');
  assert.equal(ranked[0].reasons.context.id, 'tow/salvage');
});

test('latch ranking: steering toward the turn-side heavy anchor wins at least 19/20 transformed and permuted scenes', () => {
  const deviceInputs = [
    { device: 'keyboard/mouse', turnIntent: 1 },
    { device: 'trackpad', turnIntent: 1 },
    { device: 'gamepad', turnIntent: 1 },
  ];
  let correct = 0;
  const receipts = [];
  for (let index = 0; index < 20; index++) {
    const angle = (index % 5) * Math.PI * 0.4;
    const offset = { x: (index % 4) * 37 - 55, z: Math.floor(index / 4) * 23 - 46 };
    const intentDir = { x: Math.cos(angle), z: Math.sin(angle) };
    const sideDir = { x: -intentDir.z, z: intentDir.x };
    const p = { id: 'player', pos: offset, vel: { x: 0, z: 0 }, rot: angle };
    const anchor = target(`anchor-${index}`, 'asteroid',
      offset.x + intentDir.x * 185, offset.z + intentDir.z * 185,
      { mass: 6200, radius: 34, vx: sideDir.x * 45, vz: sideDir.z * 45 });
    const decoy = target(`decoy-${index}`, 'ship',
      offset.x + intentDir.x * 108 + sideDir.x * 32,
      offset.z + intentDir.z * 108 + sideDir.z * 32,
      { mass: 85, team: 1, data: { ai: { huntPlayer: true }, combat: {} } });
    const tow = target(`tow-${index}`, 'payload',
      offset.x - sideDir.x * 94, offset.z - sideDir.z * 94,
      { mass: 320, radius: 10, data: { towable: true } });
    const candidates = index % 2 ? [decoy, tow, anchor] : [anchor, decoy, tow];
    const input = deviceInputs[index % deviceInputs.length];
    const ranked = rankMasslineIntent(p, candidates, {
      maxRange: 390,
      aim: { active: false, heading: intentDir },
      turnIntent: input.turnIntent,
      isHostile: (candidate) => candidate.id === decoy.id,
      ownershipOf: (candidate) => candidate.id === decoy.id ? 'hostile' : 'neutral',
      reachAllowanceOf: (candidate) => candidate.radius || 0,
    });
    const selected = scoring.stabilizeMasslineSelection(ranked, null, index / 10).selected;
    if (selected?.id === anchor.id) correct += 1;
    receipts.push({ device: input.device, selectedId: selected?.id, expectedId: anchor.id });
  }
  assert.ok(correct >= 19, `turn-side anchor accuracy ${correct}/20: ${JSON.stringify(receipts)}`);
});

test('latch ranking: Focus and route name their contexts, and a clear cursor outranks the transient Focus bias', () => {
  const p = player();
  const hostile = target('hostile', 'ship', 160, 40, { team: 1, vx: -90 });
  const route = target('route-rock', 'asteroid', 210, 0, { mass: 2400 });
  const wreck = target('wreck', 'wreck', 130, -20, { mass: 180 });
  const candidates = [hostile, route, wreck];
  const rank = (extra) => rankMasslineIntent(p, candidates, {
    maxRange: 390,
    aim: { active: false, heading: { x: 1, z: 0 } },
    isHostile: (candidate) => candidate.id === hostile.id,
    ...extra,
  });

  const focused = rank({ focusId: hostile.id });
  assert.equal(focused[0].id, hostile.id);
  assert.equal(focused[0].reasons.context.id, 'hostile-flyby');
  assert.equal(focused[0].reasons.context.source, 'flyby-focus');
  const routed = rank({ routeId: route.id });
  assert.equal(routed[0].id, route.id);
  assert.equal(routed[0].reasons.context.id, 'route-anchor');
  const pointerOverFocus = rankMasslineIntent(p, candidates, {
    maxRange: 390,
    aim: { active: true, point: { x: wreck.pos.x, z: wreck.pos.z } },
    isHostile: (candidate) => candidate.id === hostile.id,
    focusId: hostile.id,
  });
  assert.equal(pointerOverFocus[0].id, wreck.id,
    'a cursor on the wreck outranks the transient Focus bias');
  assert.equal(pointerOverFocus[0].reasons.context.id, 'tow/salvage');
});

test('PQ-004 hysteresis holds a marginal challenger for 200 ms but obeys precise paint and deliberate reversal immediately', () => {
  assert.equal(typeof scoring.stabilizeMasslineSelection, 'function',
    'PQ-004 must expose a pure candidate-memory contract');
  const first = [
    { id: 'a', score: 0.72, rating: 'good', reasons: {} },
    { id: 'b', score: 0.68, rating: 'good', reasons: {} },
  ];
  const initial = scoring.stabilizeMasslineSelection(first, null, 10);
  assert.equal(initial.selected.id, 'a');

  const challenged = [
    { id: 'b', score: 0.82, rating: 'clean', reasons: {} },
    { id: 'a', score: 0.70, rating: 'good', reasons: {} },
  ];
  const held = scoring.stabilizeMasslineSelection(challenged, initial.memory, 10.10);
  assert.equal(held.selected.id, 'a', 'a new challenger must not flicker the preview immediately');
  const switched = scoring.stabilizeMasslineSelection(challenged, held.memory, 10.31);
  assert.equal(switched.selected.id, 'b', 'sustained 200 ms loss switches the preview');

  const reversed = scoring.stabilizeMasslineSelection(first, switched.memory, 10.32, { forceSwitch: true });
  assert.equal(reversed.selected.id, 'a', 'deliberate reversal bypasses hysteresis');
});

test('a Massline press honors active pointer paint instead of a stale receipt or gun/UI selection', () => {
  const h = createRuntimeHarness();
  h.system.update(1 / 60, h.state);
  // Idle flight now publishes a live acquisition receipt every tick — that is the headline of this
  // chunk ("you can see what the Massline will grab before you press, and it updates as you move").
  // The old assertion demanded the receipt stay null, which held only while
  // _refreshAcquisitionPreview had no callers. The claim this test is named for survives unchanged
  // and is checked below: a press must honour the target the player has actively painted, not
  // whatever an earlier tick happened to be previewing.
  assert.ok(h.state.masslineAcquisition, 'idle flight must publish a live acquisition receipt');
  assert.equal(h.latched.length, 0, 'publishing a preview must not latch anything');
  assert.equal(h.created.length, 0, 'publishing a preview must not create an attachment');
  const idleSelection = h.state.masslineAcquisition.selected?.targetId;
  assert.equal(idleSelection, h.anchor.id,
    'with forward+right steering the idle preview leans on the heavy anchor');

  h.state.player.targetId = h.anchor.id;
  h.state.input.aimWorld = { x: h.decoy.pos.x, z: h.decoy.pos.z };
  h.state.input.pointerScreen.active = true;
  h.state.input.turnIntent = -1;
  h.state.input.moveZ = 0;
  h.state.tick += 7;
  h.state.simTime += 0.12;
  h.state.input.actions.tetherFire = true;
  h.system.update(1 / 60, h.state);

  assert.equal(h.created.length, 1);
  assert.equal(h.created[0].targetId, h.decoy.id,
    'active pointer paint must win without borrowing persistent gun/UI target authority');
  assert.equal(h.latched.length, 1);
});

test('a named pick checks station hulls without scanning dormant rock positions', () => {
  const pilot = player(), pick = target(2, 'ship', 180, 0);
  let reads = 0;
  const rock = target(3, 'asteroid', 80, 0, { radius: 16 });
  const pos = rock.pos;
  Object.defineProperty(rock, 'pos', { get() { reads++; return pos; } });
  const state = { entityList: [pilot, pick], world: { asteroidField: { rocks: [rock] } } };
  const ends = { sourceWorld: pilot.pos, targetWorld: pick.pos };
  const blocked = mode => masslineObstructed({}, state, pilot, pick, ends, null, mode);
  assert.equal(blocked('named'), false);
  assert.equal(reads, 0);
  assert.equal(blocked('ranked'), true);
  assert.ok(reads > 0);
  state.entityList.push(target(4, 'station', 100, 0, { radius: 22 }));
  assert.equal(blocked('named'), true);
});

test('stations and planets are valid physical Massline anchors when deliberately painted', () => {
  for (const type of ['station', 'planet']) {
    const h = createRuntimeHarness();
    h.anchor.type = type;
    h.state.input.aimWorld = { ...h.anchor.pos };
    h.state.input.pointerScreen.active = true;
    assert.equal(isAttachable(h.anchor, h.state.playerId), true, `${type} must be physically attachable`);
    h.state.input.actions.tetherFire = true;
    h.system.update(1 / 60, h.state);
    assert.equal(h.created.at(-1)?.targetId, h.anchor.id, `${type} paint must create the attachment`);
  }
});

test('Massline attachment is based on physical presence, not an object-type whitelist', () => {
  const physicalObject = target('physical-unknown', 'new_world_object_type', 90, 0, { mass: 900 });
  assert.equal(isAttachable(physicalObject, 1), true,
    'new physical world objects must not require a separate Massline eligibility-list edit');
});

test('a Massline press resolves current physical truth instead of consuming an idle receipt', () => {
  const dead = createRuntimeHarness();
  dead.state.player.targetId = dead.anchor.id;
  dead.anchor.alive = false;
  dead.state.input.actions.tetherFire = true;
  dead.system.update(1 / 60, dead.state);
  assert.equal(dead.created.at(-1)?.targetId, dead.decoy.id,
    'a dead selected target falls back to a nearby physical object');

  const blocked = createRuntimeHarness({ helpers: { isMasslineObstructed: () => true } });
  blocked.state.player.targetId = blocked.anchor.id;
  blocked.state.input.actions.tetherFire = true;
  blocked.system.update(1 / 60, blocked.state);
  assert.equal(blocked.created.length, 0);
  assert.equal(blocked.denied.at(-1)?.reason, 'blocked');

  const owned = createRuntimeHarness();
  owned.anchor.ownerId = owned.state.playerId;
  owned.state.player.targetId = owned.anchor.id;
  owned.state.input.actions.tetherFire = true;
  owned.system.update(1 / 60, owned.state);
  assert.equal(owned.created.at(-1)?.targetId, owned.anchor.id,
    'ownership is not a hidden Massline eligibility rule');
});

// The receipt is a per-tick read of live physical truth, so no receipt may ever SURVIVE a
// save-load or new-game boundary — a preview restored from before the boundary would highlight a
// body that may no longer exist, and the press consumes exactly what the preview published.
// (The old shape of this test asserted the receipt was permanently null, which was true only while
// nothing published one; the boundary invariant it was named for is unchanged and is what is
// asserted here.)
test('no Massline acquisition receipt survives a save-load or new-game boundary', () => {
  const h = createRuntimeHarness();
  h.system.update(1 / 60, h.state);
  const before = h.state.masslineAcquisition;
  assert.ok(before, 'a live receipt exists before the boundary');

  h.bus.emit('save:loaded', {});
  assert.equal(h.state.masslineAcquisition, null, 'save-load must drop the pre-boundary receipt');

  h.state.tick += 30;
  h.state.simTime += 0.5;
  h.system.update(1 / 60, h.state);
  const after = h.state.masslineAcquisition;
  assert.ok(after, 'the preview resumes from live state after the boundary');
  // Deliberately NOT asserting the id differs: _resetAcquisitionRuntime rewinds the receipt
  // sequence to 0 so a reloaded run mints the same ids as the run it reloaded, which is what keeps
  // save/reload determinism (check:sim:compare) intact. Freshness is proved by the clock instead —
  // the resumed receipt is stamped with the CURRENT tick, so it is a new read of live physical
  // truth rather than the pre-boundary record handed back.
  assert.equal(after.publishedTick, h.state.tick,
    'the resumed receipt is stamped with the current tick, not the pre-boundary one');
  assert.notEqual(after.publishedTick, before.publishedTick,
    'and that tick has moved on from the receipt taken before the boundary');

  h.bus.emit('game:started', {});
  assert.equal(h.state.masslineAcquisition, null, 'new game must drop the receipt too');
});

// Two claims live in this test and only one of them was ever an invariant.
//
// The invariant: the pre-latch preview must NEVER draw a player-to-target link line. A dashed line
// from the ship to a candidate reads as a second cable and claims an attachment that does not
// exist; only the real rendered Massline may connect the player to an object. That still holds —
// the link <svg> is mounted and permanently hidden.
//
// The other claim — that the bracket itself is hidden — was the bug. masslineHud hid the preview
// unconditionally, so the receipt had no visual at all, which is a state with no visual and
// therefore (grammar rule 2) a state that does not exist. Showing a world-anchored MARK on the
// candidate plus a caption beside it is the intended change; it needs no connector precisely
// because the mark sits on the target.
test('worker acquisition reaches the main HUD and clears when its owner resets', t => {
  allowConsecutiveSubmittedHudDraws(t);
  const h = createRuntimeHarness();
  h.system.update(1 / 60, h.state);
  assert.equal(h.state.masslineAcquisition.selected.targetId, h.anchor.id);
  h.state.masslineAcquisition.privateScratch = { huge: 'unused'.repeat(5000) };
  const differ = createDomainDiffer(), domains = new Map();
  const sync = (tick) => {
    const updates = differ.diff(h.state, tick).updates;
    for (const update of updates) applyDomainPathUpdate(domains, structuredClone(update), new Set());
    return updates.find(update => update.segs.join('.') === 'masslineAcquisition');
  };
  const initial = sync(1);
  assert.ok(initial && initial.bytes < 2048, 'the wire contains a bounded preview, not acquisition scratch');
  const mirrored = domains.get('masslineAcquisition');
  assert.notEqual(mirrored, h.state.masslineAcquisition);
  assert.equal(mirrored.selected.targetId, h.anchor.id);
  assert.equal(mirrored.selected.status, h.state.masslineAcquisition.selected.status);
  assert.equal(mirrored.alternatives, undefined);
  assert.equal(mirrored.privateScratch, undefined);

  const previousDocument = globalThis.document, previousWindow = globalThis.window;
  const document = fakeDocument();
  globalThis.document = document;
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  let hud;
  try {
    // A separate Tab lock must leave the actual keyboard latch preview visible.
    const main = { ...h.state, player: { ...h.state.player, targetId: h.decoy.id },
      massline2: {}, masslineAcquisition: mirrored,
      settings: { video: { motionReduce: true }, accessibility: { motionPreference: 'reduce' } } };
    hud = Object.assign({}, masslineHud);
    hud.init({ state: main, helpers: { worldToScreen: ({ x, z }) => ({ x: x + 300, y: z + 200, onScreen: true }) } });
    hud.update(1 / 60, main);
    const submitted = hud.paintSubmittedLineMark(main);
    const mark = findByClass(document.getElementById('sf-ml2'), 'ml2-preview-mark');
    assert.equal(mark.style.display, 'block', 'the projected owner receipt drives the actual HUD mark');
    h.anchor.alive = false;
    h.state.tick += 8;
    h.state.simTime += 0.2;
    h.system.update(1 / 60, h.state);
    sync(2);
    assert.notEqual(domains.get('masslineAcquisition')?.selected?.targetId, h.anchor.id,
      'target loss replaces the old candidate');
    h.bus.emit('save:loaded', {});
    sync(3);
    main.masslineAcquisition = domains.get('masslineAcquisition');
    assert.equal(main.masslineAcquisition, null, 'owner reset clears the mirrored receipt');
    hud.update(1 / 60, main);
    hud.paintSubmittedLineMark(main, submitted);
    assert.equal(mark.style.display, 'none', 'reset removes the stale mark');
    h.anchor.alive = true;
    h.system.update(1 / 60, h.state);
    sync(4);
    assert.equal(domains.get('masslineAcquisition').selected.targetId, h.anchor.id);
    h.bus.emit('game:new', {});
    sync(5);
    assert.equal(domains.get('masslineAcquisition'), null, 'new game clears the prior owner preview');
    h.system.update(1 / 60, h.state);
    sync(6);
    delete h.state.masslineAcquisition;
    sync(7);
    assert.equal(domains.get('masslineAcquisition'), null, 'a replaced owner without the root clears the old mirror');
  } finally {
    hud?.destroy();
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

function allowConsecutiveSubmittedHudDraws(t) {
  let now = 0;
  t.mock.method(performance, 'now', () => { now += 100; return now; });
}

function submittedHudDraws(hud, state) {
  let mark = null;
  return () => {
    hud.update(1 / 60, state);
    mark = hud.paintSubmittedLineMark(state, mark);
  };
}

test('a Swarm acquisition mark waits for the matching visible ship without clearing the live pick', t => {
  allowConsecutiveSubmittedHudDraws(t);
  const doc = fakeDocument();
  const previousDocument = globalThis.document, previousWindow = globalThis.window;
  globalThis.document = doc;
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  const pilot = player();
  const ship = { ...target(393, 'ship', 100, 25), occupantGeneration: 489, presentationAdmission: 'pending' };
  const selected = { targetId: ship.id, occupantGeneration: 489, status: 'ready' };
  const state = { mode: 'flight', timeScale: 1, simTime: 1, playerId: pilot.id, player: {},
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 2 },
    entities: new Map([[pilot.id, pilot], [ship.id, ship]]), render: { meshes: new Map() },
    masslineAcquisition: { id: 'ready', validUntil: 2, selected } };
  const hud = { ...masslineHud };
  t.after(() => {
    hud.destroy();
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  });
  hud.init({ state, bus: createBus(), helpers: { worldToScreen: () => ({ x: 400, y: 225, onScreen: true }) } });
  const draw = submittedHudDraws(hud, state);
  draw();
  const glyph = findByClass(doc.getElementById('sf-ml2'), 'ml2-preview-mark');
  assert.notEqual(glyph.style.display, 'block');
  state.render.meshes.set(ship.id, { visible: true, userData: { presentationOccupantGeneration: 489 },
    __sfStandInRow: { drawn: true } });
  draw();
  assert.equal(glyph.style.display, 'block');
  state.render.meshes.clear();
  draw();
  assert.notEqual(glyph.style.display, 'block');
  assert.equal(state.masslineAcquisition.selected, selected);
});

test('an admitted Line press briefly marks the exact ready glyph without painting a cable', t => {
  let now = 300;
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const doc = fakeDocument();
  globalThis.document = doc;
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  const pilot = { ...player(), occupantGeneration: 12 };
  const anchor = { ...target(20, 'asteroid', 100, 25), occupantGeneration: 13 };
  const bus = createBus();
  let mark = null;
  const acquisition = { id: 'ready', validUntil: 2, selected: { targetId: anchor.id,
    occupantGeneration: anchor.occupantGeneration, status: 'ready', reason: null } };
  const state = { mode: 'flight', timeScale: 1, simTime: 1, playerId: pilot.id,
    entities: new Map([[pilot.id, pilot], [anchor.id, anchor]]), player: {},
    world: { enterSerial: 2 }, masslineAcquisition: acquisition,
    render: { admissionRunGeneration: 3, getSubmittedLineMark: () => mark } };
  const hud = { ...masslineHud };
  hud.init({ state, bus, helpers: { worldToScreen: ({ x, z }) => ({ x: x + 300, y: z + 200, onScreen: true }) } });
  t.after(() => {
    hud.destroy();
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  });
  function draw() {
    hud.update(1 / 60, state);
    mark = hud.paintSubmittedLineMark(state, mark);
  }
  draw();
  const glyph = findByClass(doc.getElementById('sf-ml2'), 'ml2-preview-mark');
  const pressed = () => glyph.classList.contains('ml2-press-ack');
  const edge = () => flightKeyDownDescriptor(state, { code: 'KeyF', isTrusted: true, timeStamp: now });
  const announcePress = () => {
    const descriptor = edge();
    assert.equal(descriptor.tetherPreview, mark);
    assert.equal(hud.acknowledgeLinePress(descriptor), true);
    assert.equal(pressed(), true);
  };

  assert.equal(hud.acknowledgeLinePress({ ...edge(), tetherPreview: { ...mark } }), false);
  assert.equal(hud.acknowledgeLinePress({ ...edge(), blocked: true }), false);
  const label = glyph.attributes['aria-label'];
  announcePress();
  const styles = doc.getElementById('sf-ml2-css').textContent;
  assert.match(styles, /\.ml2-preview-mark\.ml2-press-ack i \{\s*outline:2px solid/,
    'the pressed class has a visible outline when animations are disabled');
  assert.match(styles, /\.ml2-reduced-flash\) \.ml2-preview-mark\.ml2-press-ack i \{\s*outline:1px solid[^}]+scale:none/,
    'reduced settings use a steady outline without compression');
  assert.equal(state.player.tether, undefined, 'input feedback creates no attachment');
  assert.equal(glyph.attributes['aria-label'], label, 'the ready glyph keeps its existing meaning');
  // The visor latch paints a short label leader on the link surface, never the cable line.
  assert.equal(findByClass(doc.getElementById('sf-ml2'), 'ml2-preview-link').style.display, 'block');
  assert.ok(!findByClass(doc.getElementById('sf-ml2'), 'ml2-preview-line')?.attributes?.d, 'no cable line is painted for a ready glyph');
  now += 151;
  t.mock.timers.tick(151);
  assert.equal(pressed(), false, 'the press expires while the world picture is being held');
  draw();

  announcePress();
  bus.emit('tether:attached', { actorId: pilot.id, ownerGeneration: pilot.occupantGeneration,
    targetId: anchor.id, targetGeneration: anchor.occupantGeneration + 1 });
  assert.equal(pressed(), true, 'another life cannot settle the press');
  bus.emit('tether:attached', { actorId: pilot.id, ownerGeneration: pilot.occupantGeneration,
    targetId: anchor.id, targetGeneration: anchor.occupantGeneration });
  assert.equal(pressed(), false, 'matching authority settles it');

  announcePress();
  state.render.admissionRunGeneration += 1;
  draw();
  assert.equal(pressed(), false, 'new presentation admission retires it');

  announcePress();
  state.masslineAcquisition = { ...acquisition, selected: { ...acquisition.selected, status: 'out-of-range' } };
  now += 75;
  draw();
  assert.equal(pressed(), false, 'a non-ready glyph cannot retain the local press');
  state.masslineAcquisition = acquisition;
  now += 75;
  draw();

  announcePress();
  bus.emit('sim:pause');
  assert.equal(pressed(), false);
  assert.equal(hud.acknowledgeLinePress(edge()), false, 'paused flight cannot arm a pulse');
  bus.emit('sim:resume');
  draw();
  announcePress();
  state.entities.set(anchor.id, { ...anchor, occupantGeneration: 14 });
  draw();
  assert.equal(pressed(), false, 'a replacement target cannot inherit the pulse');
});

test('the first Adventure lesson hides passive denials on passing bodies while keeping the press result', t => {
  allowConsecutiveSubmittedHudDraws(t);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const document = fakeDocument();
  globalThis.document = document;
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  const p = player();
  const freighter = target(20, 'ship', 150, 145);
  const rock = target(21, 'asteroid', 145, 150, { data: { rescueRole: 'rock' } });
  const selected = { targetId: freighter.id, status: 'invalid', reason: 'target_socket_unavailable' };
  const state = {
    mode: 'flight', simTime: 1, playerId: p.id,
    player: { tether: { active: false } },
    entities: new Map([[p.id, p], [freighter.id, freighter], [rock.id, rock]]),
    onboarding: { active: true, firstThrowSeen: false },
    massline2: {}, masslineAcquisition: { id: 'first-pull-preview', selected },
  };
  const hud = Object.assign({}, masslineHud);
  const bus = createBus();
  try {
    hud.init({ state, bus, helpers: { worldToScreen: ({ x, z }) => ({ x: x + 300, y: z + 200, onScreen: true }) } });
    const draw = submittedHudDraws(hud, state);
    draw();
    const root = document.getElementById('sf-ml2');
    const preview = findByClass(root, 'ml2-preview');
    const mark = findByClass(root, 'ml2-preview-mark');
    assert.equal(preview.style.display, 'none', 'a passing body has no passive denial over the lesson');
    assert.equal(mark.style.display, 'none');
    assert.equal(mark.attributes['aria-hidden'], 'true');

    state.onboarding.firstThrowSeen = true;
    draw();
    assert.equal(preview.style.display, 'none', 'aiming at a body the Rope cannot take never scolds; only a press does');

    state.onboarding.firstThrowSeen = false;
    bus.emit('tether:latchDenied', { targetId: freighter.id, reason: selected.reason });
    draw();
    assert.equal(preview.style.display, 'block', 'an actual failed press still explains itself');
    assert.equal(preview.textContent, "CAN'T ROPE THIS · PICK ANOTHER");

    state.simTime += 2;
    state.masslineAcquisition.selected = { targetId: rock.id, status: 'ready', reason: null };
    draw();
    assert.equal(mark.style.display, 'block', 'the taught rock keeps its live aim feedback');
    assert.equal(preview.attributes['data-target-id'], String(rock.id));
  } finally {
    hud.destroy();
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test('the acquisition preview marks the candidate itself and never draws a cable-like line', t => {
  allowConsecutiveSubmittedHudDraws(t);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const document = fakeDocument();
  globalThis.document = document;
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  try {
    const p = player();
    const anchor = target(20, 'asteroid', 150, 145, { mass: 5200, radius: 34 });
    const state = {
      mode: 'flight',
      playerId: p.id,
      player: { tether: { active: false, targetId: null } },
      entities: new Map([[p.id, p], [anchor.id, anchor]]),
      settings: {
        video: { motionReduce: true },
        accessibility: { motionPreference: 'reduce' },
      },
      massline2: {},
      masslineAcquisition: {
        id: 'massline-acquisition:7',
        selected: {
          targetId: anchor.id,
          targetLabel: 'Heavy Anchor',
          context: 'massive-anchor-sling',
          intentLabel: 'ORBIT',
          confidence: 0.78,
          status: 'ready',
          reason: null,
        },
        alternatives: [],
      },
    };
    const hud = Object.assign({}, masslineHud);
    hud.init({
      state,
      helpers: { worldToScreen: ({ x, y = 0, z }) => ({ x: x + 300, y: z + 200 - y, onScreen: true }) },
    });
    hud.update(1 / 60, state);

    const root = document.getElementById('sf-ml2');
    const preview = findByClass(root, 'ml2-preview');
    const mark = findByClass(root, 'ml2-preview-mark');
    const line = findByClass(root, 'ml2-preview-line');
    assert.ok(preview, 'Massline HUD must mount its pre-latch caption');
    assert.ok(mark, 'Massline HUD must mount its world-anchored acquisition mark');
    assert.equal(mark.style.display, 'none', 'a HUD update alone cannot publish a target');
    const drawn = state.masslineAcquisition;
    let submittedMark = null;
    state.render = { ...state.render, getSubmittedLineMark: () => submittedMark };
    state.masslineAcquisition = { ...drawn, selected: { ...drawn.selected, targetId: 'new-mirror-target' } };
    submittedMark = hud.paintSubmittedLineMark(state, null, drawn);
    assert.equal(mark.style.display, 'block',
      'the submitted mark must be drawn ON the candidate the Massline will grab');
    assert.equal(submittedMark?.selected.targetId, anchor.id);
    assert.ok(Object.isFrozen(submittedMark.selected));
    hud.update(1 / 60, state);
    assert.equal(flightKeyDownDescriptor(state, { code: 'KeyF' }, null).tetherPreview.selected.targetId,
      anchor.id, 'the input edge samples the last painted mark even if the worker mirror advanced');
    state.masslineAcquisition = drawn;
    // PQ: the latch state moved ONTO the mark (3a97031a8 "Show the Massline latch as a shape on
    // the target"): a valid target says CAN as the open-diamond shape, and F4 gave the mark's
    // accessible label the mass verdict — assistive tech hears what the swing will feel like,
    // not a bare CAN. The caption stays quiet; a sentence on the bracket is for denied reads.
    // X3 (c4f6627ba9) then put ordinary flight on the quiet glass; R12 (owner 2026-11-18) made the plain
    // verb name who moves instead of refusing. fh2-feel-verbs-line-aim-mass-tag puts the ratio tag
    // on that verb; FX-HUD-FIGHT-TIER made it the ruled word (`F · ANCHOR` here: 5200 over the 200 t
    // hull) — weight informs, never refuses.
    assert.equal(mark.classList.contains('ml2-shape-can'), true,
      'a valid target shows the open-diamond CAN shape on the mark');
    assert.match(mark.attributes['aria-label'], /^\S+ · ANCHOR$/,
      'the mark must still speak an honest label to assistive tech (F is the Line, right mouse is telekinesis, owner 12-07)');
    assert.equal(preview.attributes['data-bracket-state'], 'CAN',
      'the bracket state must be machine-readable before the press');
    assert.equal(preview.style.display, 'inline-flex',
      'a latchable body with mass prints the swing verdict on the caption line');
    assert.match(preview.textContent, /^\S+ · ANCHOR$/,
      'the caption is the same swing verdict the mark speaks');

    assert.ok(!line.attributes?.d, 'no cable line is painted for a ready latch');
    assert.ok(findByClass(root, 'ml2-latch-stem')?.attributes?.d,
      'the visor leader stem joins the mark to its caption');

    const writes = trackDomWriteCalls([preview, mark, line.parentNode]);
    hud.update(1 / 60, state);
    submittedMark = hud.paintSubmittedLineMark(state, submittedMark);
    assert.equal(writes.count(), 0,
      'an unchanged acquisition receipt must not rewrite stable HUD styles, classes, or attributes');

    anchor.occupantGeneration = 41;
    drawn.selected.occupantGeneration = 41;
    // The mark follows the same display sample on all three axes.
    let displayHeight = 0;
    state.render.frameRecord = { frame: 1, presented: (id, out) => {
      if (id !== anchor.id) return null;
      out.x = 60; out.y = displayHeight; out.z = 70; return out;
    } };
    submittedMark = hud.paintSubmittedLineMark(state);
    assert.equal(submittedMark?.selected.occupantGeneration, 41);
    assert.equal(mark.style.transform, 'translate3d(360px, 270px, 0)', 'the mark follows the presented pose');
    masslineHudInputsUnchanged(state, p);
    assert.equal(masslineHudInputsUnchanged(state, p), true);
    displayHeight = 26;
    assert.equal(masslineHudInputsUnchanged(state, p), false, 'a pure climb invalidates the projection');
    submittedMark = hud.paintSubmittedLineMark(state);
    assert.equal(mark.style.transform, 'translate3d(360px, 244px, 0)', 'the mark follows the drawn height');
    anchor.occupantGeneration = 42;
    submittedMark = hud.paintSubmittedLineMark(state, submittedMark);
    assert.equal(mark.style.display, 'none');
    assert.equal(flightKeyDownDescriptor(state, { code: 'KeyF' }, null).tetherPreview.selected, null);
    delete state.render.frameRecord;
    anchor.occupantGeneration = 43;
    hud.update(1 / 60, state);
    submittedMark = hud.paintSubmittedLineMark(state, submittedMark);
    assert.equal(mark.style.display, 'none', 'the facade fallback must also match the exact occupant');

    assert.equal(root.classList.contains('ml2-reduced-motion'), true);

    state.player.tether = { active: true, targetId: anchor.id, restLength: 180 };
    hud.update(1 / 60, state);
    submittedMark = hud.paintSubmittedLineMark(state, submittedMark);
    assert.match(preview.textContent, /LET GO$/, 'even a solid anchor can be let go');
    assert.equal(preview.style.display, 'block');

    const payload = target(21, 'payload', 200, 155, { mass: 20, radius: 7 });
    state.entities.set(payload.id, payload);
    state.player.tether.targetId = payload.id;
    hud.update(1 / 60, state);
    hud.paintSubmittedLineMark(state, submittedMark);
    assert.equal(preview.attributes['data-throw-cue'], '1', 'a held cargo payload shows the same release control');
    hud.destroy();
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

// ── W2-A regressions ───────────────────────────────────────────────────────────────────────────
//
// Three verified defects, each reproduced here as the behaviour rather than as a source scan.

// FINDING 1. 'precision-pick' is the FALLBACK profile — straight-line flight, nothing painted, no
// hostile — and it was the only one of the six with no mass axis at all. The scorer computed
// axes.mass and multiplied it by zero, leaving proximity as the sole live discriminator, so the
// nearest pebble beat the freighter you were flying at. That is the bug the whole chunk is named
// for; this is the case a player actually hits.
test('flying at a heavy hull past a pebble grabs the hull, not the pebble', () => {
  const p = {
    id: 'player', type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 110, z: 0 }, rot: 0, radius: 8, mass: 220,
  };
  const hull = target('freighter', 'ship', 300, 0, { mass: 4200, radius: 32, vx: 12 });
  const pebble = target('pebble', 'asteroid', 70, 18, { mass: 12, radius: 3 });
  const opts = {
    maxRange: 390,
    aim: { active: false, heading: { x: 1, z: 0 } },   // nose-forward, no turn, no strafe
    isHostile: () => false,
    ownershipOf: () => 'neutral',
    reachAllowanceOf: (candidate) => candidate.radius || 0,
  };
  const ranked = rankMasslineIntent(p, [hull, pebble], opts);
  assert.equal(ranked[0].id, hull.id,
    'the 4200-mass hull you are flying at must outrank a 12-mass pebble four times closer');

  // Closeness is still a strong signal; mass only breaks the tie it could not break before. A near
  // body that is a genuinely useful anchor still wins over a distant hull.
  const realAnchor = target('near-anchor', 'asteroid', 70, 18, { mass: 400, radius: 9 });
  const nearWins = rankMasslineIntent(p, [hull, realAnchor], opts);
  assert.equal(nearWins[0].id, realAnchor.id,
    'mass must break the pebble tie without making every close, useful anchor lose to distant bulk');
});

// FINDING 2. The press tick used to force a receipt rebuild before consuming it
// (_refreshAcquisitionPreview skips its throttle on force AND on intent.reversed, and a reversal
// sets forceSwitch:true, which bypasses hysteresis entirely). So the ordinary "swing the other way
// and grab" latched a body that had never been drawn, and previewMatched could not report it
// because it compared the rebuild against itself. Measured before the fix: rendered target 3,
// latched target 2, previewMatched reported true.
test('a press latches the candidate the previous frame published, even when the turn reverses', () => {
  const h = createSteppedHarness();
  for (let i = 0; i < 40; i++) stepRuntime(h, (state) => { state.input.turnIntent = 1; state.input.moveZ = 1; });
  const rendered = h.state.masslineAcquisition?.selected?.targetId;
  assert.equal(rendered, h.right.id, 'sustained right turn must settle the preview on the right anchor');

  stepRuntime(h, (state) => {
    state.input.turnIntent = -1;                    // deliberate reversal on the very press tick
    state.input.actions.tetherFire = true;
  });
  assert.equal(h.created.length, 1, 'the press must latch');
  assert.equal(h.created[0].targetId, rendered,
    'the latch must consume the candidate the HUD rendered, not one rebuilt on the press tick');
  assert.equal(h.latched[0]?.previewMatched, true);
});

test('F latches the marked life when another body crosses onto the captured pointer', t => {
  const h = createSteppedHarness();
  h.left.type = h.right.type = 'ship';
  h.left.occupantGeneration = 12;
  h.right.occupantGeneration = 13;
  stepRuntime(h, (state) => {
    state.input.aimIntentActive = true;
    state.input.aimWorld = { ...h.right.pos };
  });
  const receipt = h.state.masslineAcquisition;
  const mark = Object.freeze({ ...receipt, displayed: true, submittedPicture: true,
    sourceId: h.state.playerId, sourceGeneration: h.state.entities.get(h.state.playerId).occupantGeneration ?? null,
    selected: Object.freeze({ ...receipt.selected }),
  });
  h.state.render = { ...h.state.render, getSubmittedLineMark: () => mark };

  const aim = { ...h.right.pos, active: true };
  const { tetherPreview } = flightKeyDownDescriptor(h.state, { code: 'KeyF' }, aim);
  assert.equal(tetherPreview?.selected.targetId, h.right.id);
  [h.right.pos, h.left.pos] = [h.left.pos, h.right.pos];
  stepRuntime(h, (state) => {
    state.input.aimWorld = aim;
    state.input.actions.tetherFire = true;
    state.input.actions.tetherPreview = tetherPreview;
  });

  assert.equal(h.created[0]?.targetId, h.right.id);
  assert.equal(h.latched[0]?.previewMatched, true);
});

test('a marked F edge explicitly refuses an expired, recycled or obstructed life', () => {
  for (const reason of ['preview-stale', 'target-lost', 'blocked']) {
    const h = createSteppedHarness();
    h.right.occupantGeneration = 13;
    stepRuntime(h, (state) => {
      state.input.aimIntentActive = true;
      state.input.aimWorld = h.right.pos;
    });

    const { tetherPreview } = flightKeyDownDescriptor(h.state, { code: 'KeyF' });
    assert.equal(tetherPreview?.selected.occupantGeneration, 13);
    if (reason === 'target-lost') h.right.occupantGeneration = 27;
    else if (reason === 'preview-stale') h.state.simTime = tetherPreview.validUntil + 0.1;
    else {
      const obstacle = target(4, 'station', 60, 75, { radius: 25 });
      h.state.entities.set(obstacle.id, obstacle);
      h.state.entityList.push(obstacle);
    }
    stepRuntime(h, (state) => {
      state.input.actions.tetherFire = true;
      state.input.actions.tetherPreview = tetherPreview;
    });

    assert.equal(h.created.length, 0);
    assert.deepEqual(h.denied[0], { reason, targetId: h.right.id });
  }
});

test('a marked body that leaves reach before F is refused by id with no replacement', () => {
  const h = createSteppedHarness();
  stepRuntime(h, (state) => {
    state.input.aimIntentActive = true;
    state.input.aimWorld = h.right.pos;
  });
  const { tetherPreview } = flightKeyDownDescriptor(h.state, { code: 'KeyF' });
  assert.equal(tetherPreview.selected.targetId, h.right.id);
  h.right.pos = { x: 600, z: 0 };
  stepRuntime(h, (state) => {
    state.input.actions.tetherFire = true;
    state.input.actions.tetherPreview = tetherPreview;
  });
  assert.equal(h.created.length, 0);
  assert.equal(h.denied[0].reason, 'out-of-range');
  assert.equal(h.denied[0].targetId, h.right.id);
  assert.equal(h.denied[0].distance, 600);
});

test('an F press explains a lost target beside the pilot without marking its replacement', t => {
  allowConsecutiveSubmittedHudDraws(t);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  });

  for (const reason of ['blocked', 'target-lost']) {
    const doc = fakeDocument();
    globalThis.document = doc;
    const h = createSteppedHarness();
    h.right.occupantGeneration = 13;
    stepRuntime(h, state => {
      state.input.aimIntentActive = true;
      state.input.aimWorld = h.right.pos;
    });
    const hud = { ...masslineHud };
    hud.init({ state: h.state, bus: h.bus,
      helpers: { worldToScreen: ({ x, z }) => ({ x: x + 300, y: z + 200, onScreen: true }) } });
    try {
      hud.update(1 / 60, h.state);
      const mark = hud.paintSubmittedLineMark(h.state);
      h.state.render = { getSubmittedLineMark: () => mark };
      const { tetherPreview } = flightKeyDownDescriptor(h.state, { code: 'KeyF' });
      assert.equal(tetherPreview, mark);
      assert.equal(mark.selected.occupantGeneration, 13);
      if (reason === 'target-lost') {
        const replacement = { ...h.right, occupantGeneration: 27, pos: { x: 450, z: 250 } };
        h.state.entities.set(replacement.id, replacement);
        h.state.entityList[h.state.entityList.indexOf(h.right)] = replacement;
      } else {
        const obstacle = target(4, 'station', 60, 75, { radius: 25 });
        h.state.entities.set(obstacle.id, obstacle);
        h.state.entityList.push(obstacle);
      }
      stepRuntime(h, state => {
        state.input.actions.tetherFire = true;
        state.input.actions.tetherPreview = tetherPreview;
      });
      assert.deepEqual(h.denied, [{ reason, targetId: h.right.id }]);
      assert.equal(h.created.length, 0);
      hud.update(1 / 60, h.state);
      assert.equal(hud.paintSubmittedLineMark(h.state, mark), null, 'a denial submits no ready glyph');
      const root = doc.getElementById('sf-ml2');
      const glyph = findByClass(root, 'ml2-preview-mark');
      const words = findByClass(root, 'ml2-preview');
      assert.equal(words.style.display, 'block');
      assert.equal(findByClass(root, 'ml2-preview-line').parentNode.style.display, 'none');
      if (reason === 'target-lost') {
        assert.equal(glyph.style.display, 'none', 'the successor receives no denial glyph');
        assert.equal(glyph.attributes['aria-hidden'], 'true');
        assert.equal(words.textContent, 'TARGET GONE · PICK AGAIN');
        assert.equal(words.attributes['data-target-id'], '');
        assert.match(words.attributes['aria-label'], /TARGET GONE · PICK AGAIN/);
        const [, wordAnchorX] = /translate3d\((\d+)px/.exec(words.style.transform);
        assert.ok(Number(wordAnchorX) < 410, 'the words stay beside the pilot at x=300');
      } else {
        assert.equal(glyph.style.display, 'block', 'the same-life denial stays on the marked rock');
        assert.equal(glyph.style.transform, 'translate3d(420px, 350px, 0)');
        assert.equal(words.textContent, 'BLOCKED · CHANGE ANGLE');
      }
    } finally { hud.destroy(); }
  }
});

test('a runtime without a submitted Line mark ranks with the captured ray', t => {
  const h = createSteppedHarness();
  h.state.render = { ...h.state.render, getSubmittedLineMark: () => null };
  const { tetherPreview } = flightKeyDownDescriptor(h.state, { code: 'KeyF' },
    { ...h.right.pos, active: true });
  assert.equal(tetherPreview.selected, null);
  stepRuntime(h, (state) => {
    state.input.aimIntentActive = true;
    state.input.aimWorld = h.left.pos;
    state.input.actions.tetherFire = true;
    state.input.actions.tetherPreview = tetherPreview;
  });
  assert.equal(h.created[0]?.targetId, h.right.id);
});

test('F uses the submitted HOLDS seed cue and refuses a locking or replaced seed life', async t => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = fakeDocument();
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  t.after(() => {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  });

  for (const outcome of ['attached', 'no packet', 'locking', 'reused before paint', 'reused after press',
    'relocked after press', 'out-of-range', 'blocked', 'outside the pointer reach']) {
    await t.test(outcome, () => {
      const h = createSteppedHarness();
      const { state } = h;
      stepRuntime(h, () => {});
      assert.ok(state.masslineAcquisition?.selected);
      const outside = outcome === 'outside the pointer reach';
      const seed = target(17, 'massSeed', outside ? 600 : 120, 0, { mass: 100, radius: 12 });
      seed.occupantGeneration = 73;
      seed.data = { massSeedState: { phase: outcome === 'locking' ? 'locking' : 'active',
        tetherEligible: outcome !== 'locking' } };
      state.entities.set(seed.id, seed);
      state.entityList.push(seed);
      publishMassSeedLatchPreview(state, seed, true);
      if (outside) {
        h.left.alive = h.right.alive = false;
        stepRuntime(h, () => {
          state.input.aimIntentActive = true;
          state.input.aimWorld = seed.pos;
        });
        // Beyond pointer reach the seed still publishes a mark, scored out so the press
        // refuses it by name instead of the candidate vanishing into no-target.
        assert.equal(state.masslineAcquisition.selected?.status, 'out-of-range');
        assert.equal(state.masslineAcquisition.selected?.score, 0);
        assert.equal(state.masslineAcquisition.selected?.targetId, seed.id);
      }
      const packet = outcome === 'no packet' ? null : state.masslineAcquisition;
      if (outcome === 'reused before paint') seed.occupantGeneration++;
      let currentMark = null;
      state.render = { ...state.render, getSubmittedLineMark: () => currentMark };
      const hud = Object.assign({}, masslineHud);
      hud.init({ state, helpers: { worldToScreen: ({ x, z }) => ({ x: x + 300, y: z + 200, onScreen: true }) } });
      try {
        hud.update(1 / 60, state);
        currentMark = hud.paintSubmittedLineMark(state, null, packet);
        const mark = findByClass(document.getElementById('sf-ml2'), 'ml2-preview-mark');
        const hidden = outcome === 'reused before paint';
        assert.equal(mark.style.display, hidden ? 'none' : 'block', 'an out-of-reach seed still paints its mark');
        if (!hidden) assert.match(mark.attributes['aria-label'], outcome === 'locking' ? /LOCKING/ : /HOLDS/);
        const { tetherPreview } = flightKeyDownDescriptor(state, { code: 'KeyF' });
        // No painted mark never vetoes (owner 2026-12-07): the press carries no seed claim and the sim decides.
        if (hidden || outcome === 'locking') assert.notEqual(tetherPreview?.selected?.targetId, seed.id);
        else {
          assert.equal(tetherPreview.selected?.targetId, seed.id);
          assert.equal(tetherPreview.selected.occupantGeneration, 73);
        }
        if (outcome === 'reused after press') seed.occupantGeneration++;
        if (outcome === 'relocked after press') seed.data.massSeedState = { phase: 'locking', tetherEligible: false };
        if (outcome === 'out-of-range') seed.pos = { x: 600, z: 0 };
        if (outcome === 'blocked') {
          const obstacle = target(18, 'asteroid', 60, 0, { radius: 25 });
          state.entities.set(obstacle.id, obstacle);
          state.entityList.push(obstacle);
        }
        stepRuntime(h, () => {
          state.input.actions.tetherFire = true;
          state.input.actions.tetherPreview = tetherPreview;
        });
        if (outcome === 'attached' || outcome === 'no packet') assert.equal(h.created[0]?.targetId, seed.id);
        else if (outcome === 'out-of-range') {
          assert.equal(h.created.length, 0);
          assert.equal(h.denied[0].targetId, seed.id);
          assert.equal(h.denied[0].reason, 'out-of-range');
        } else if (outcome === 'locking' || hidden || outside) {
          assert.notEqual(h.created[0]?.targetId, seed.id, 'an unshown seed is never what F takes');
        } else {
          assert.equal(h.created.length, 0);
          const reason = { 'reused after press': 'target-lost', 'relocked after press': 'target-lost' }[outcome] ?? outcome;
          assert.equal(h.denied[0]?.reason, reason);
        }
      } finally {
        hud.destroy();
      }
    });
  }
});

test('no painted mark never vetoes F: the press carries no picture and the sim latches its own selection', t => {
  const h = createSteppedHarness();
  stepRuntime(h, state => {
    state.input.aimIntentActive = true;
    state.input.aimWorld = h.right.pos;
  });
  assert.equal(h.state.masslineAcquisition?.selected?.targetId, h.right.id);
  h.state.render = { ...h.state.render, getSubmittedLineMark: () => null };
  const { tetherPreview } = flightKeyDownDescriptor(h.state, { code: 'KeyF' }, () => ({ ...h.right.pos, active: true }));
  assert.notEqual(tetherPreview?.submittedPicture, true, 'an empty picture is never sent as authoritative');
  stepRuntime(h, state => {
    state.input.actions.tetherFire = true;
    state.input.actions.tetherPreview = tetherPreview;
  });
  assert.equal(h.created[0]?.targetId, h.right.id);
  assert.equal(h.denied.length, 0);
});

// …and previewMatched must be a real signal, not a tautology. When the published receipt cannot be
// consumed — it outlived ACQUISITION_VALID_S and the body it named has since left latch range — the
// rebuild is unavoidable and the flag must SAY the player got something they were not shown.
test('previewMatched reports false when the latch could not consume the published candidate', () => {
  const h = createSteppedHarness();
  for (let i = 0; i < 30; i++) stepRuntime(h, (state) => { state.input.turnIntent = 1; state.input.moveZ = 1; });
  const rendered = h.state.masslineAcquisition?.selected?.targetId;
  assert.equal(rendered, h.right.id);

  h.state.tick += 60;
  h.state.simTime += 1.0;                           // receipt outlives ACQUISITION_VALID_S
  h.right.pos.x = 900;                              // and the drawn candidate leaves latch range
  h.right.pos.z = 0;
  stepRuntime(h, (state) => { state.input.actions.tetherFire = true; });

  assert.equal(h.created.length, 1);
  assert.equal(h.created[0].targetId, h.left.id, 'the rebuild must fall back to the reachable anchor');
  assert.equal(h.latched[0]?.previewMatched, false,
    'a latch on a body the player was never shown must report the mismatch, not assert parity');
});

// FINDING 3. masslineTargetScoring forbids weapon-aim coupling BY CONTRACT, but
// combat/autoTargetMode.tickAutoTarget overwrites state.input.aimWorld with the gun lead point
// while auto-target is held, and acquisitionCursorActive treated any aimWorld as a player cursor.
// With 0.34 on the cursor axis that let the guns pick the Massline's anchor outright.
test('only genuine input-owned aim intent can steer Massline acquisition', () => {
  const steering = createSteppedHarness();
  stepRuntime(steering, (state) => { state.input.turnIntent = 1; });
  const baseline = steering.state.masslineAcquisition?.selected;
  assert.equal(baseline?.targetId, steering.right.id, 'steering intent selects the turn-side anchor');

  // The gun lead point is never written into aimWorld any more (combat/aimPoint.js owns it), so a
  // G-mode autoAim marker cannot masquerade as the physical cursor; the lock is covered in
  // line-press-takes-nearest-pebble.test.mjs.
  // A stale/default aimWorld is derived state, not evidence that the player is painting a target.
  const stale = createSteppedHarness();
  stepRuntime(stale, (state) => {
    state.input.turnIntent = 1;
    state.input.aimWorld = { x: stale.left.pos.x, z: stale.left.pos.z };
    state.input.pointerScreen.active = true;
    state.input.aimIntentActive = false;
  });
  assert.equal(stale.state.masslineAcquisition?.selected?.targetId, stale.right.id,
    'explicitly inactive intent cannot fall back to stale pointer/aim coordinates');

  for (const source of ['gamepad', 'touch']) {
    const analog = createSteppedHarness();
    stepRuntime(analog, (state) => {
      state.input.turnIntent = 1;
      state.input.aimWorld = { x: analog.left.pos.x, z: analog.left.pos.z };
      state.input.pointerScreen.active = false;
      state.input.aimIntentActive = true;
    });
    assert.equal(analog.state.masslineAcquisition?.selected?.targetId, analog.left.id,
      `${source} right-stick intent can precision-pick without a mouse pointer`);
  }

  // Provenance, not a blanket cursor mute: the SAME aim point from an active pointer is a genuine
  // player paint and must still win, or this gate would have deleted cursor targeting outright.
  const painted = createSteppedHarness();
  stepRuntime(painted, (state) => {
    state.input.turnIntent = 1;
    state.input.aimWorld = { x: painted.left.pos.x, z: painted.left.pos.z };
    state.input.pointerScreen.active = true;
  });
  assert.equal(painted.state.masslineAcquisition?.selected?.targetId, painted.left.id,
    'a legacy direct fixture without the new property keeps pointerScreen fallback');
});

test('invalid Focus and route hints fall through to physically eligible world candidates', () => {
  const missingFocus = createSteppedHarness();
  missingFocus.state.player.flybyFocus = { active: true, targetId: 9999, until: 3, latchScale: 2.6 };
  stepRuntime(missingFocus, (state) => { state.input.turnIntent = 1; });
  assert.equal(missingFocus.state.masslineAcquisition?.selected?.targetId, missingFocus.right.id,
    'a missing active Focus target cannot blank an otherwise valid acquisition pool');

  const blockedFocus = createRuntimeHarness({
    helpers: { isMasslineObstructed: ({ target: candidate }) => candidate?.id === 10 },
  });
  blockedFocus.state.player.flybyFocus = {
    active: true,
    targetId: blockedFocus.decoy.id,
    until: 3,
    latchScale: 2.6,
  };
  blockedFocus.system.update(1 / 60, blockedFocus.state);
  assert.equal(blockedFocus.state.masslineAcquisition?.selected?.targetId, blockedFocus.anchor.id,
    'a line-of-sight blocked Focus target cannot preempt a clear reachable anchor');
  assert.equal(blockedFocus.state.masslineAcquisition?.selected?.status, 'ready');

  const hinted = createSteppedHarness();
  const farFocus = target(40, 'ship', 500, 0, {
    team: 1,
    mass: 300,
    data: { ai: { huntPlayer: true }, combat: {} },
  });
  const farRoute = target(41, 'asteroid', 520, 0, { mass: 5000, radius: 20 });
  hinted.state.entities.set(farFocus.id, farFocus);
  hinted.state.entities.set(farRoute.id, farRoute);
  hinted.state.entityList.push(farFocus, farRoute);
  hinted.state.player.flybyFocus = { active: true, targetId: farFocus.id, until: 3, latchScale: 2.6 };
  hinted.state.nav.waypoint = { targetEntityId: farRoute.id };
  stepRuntime(hinted, (state) => { state.input.turnIntent = 1; });
  assert.equal(hinted.state.masslineAcquisition?.selected?.targetId, hinted.right.id,
    'out-of-range exact hints cannot force score-zero records over a reachable turn-side anchor');
  assert.equal(hinted.state.masslineAcquisition?.selected?.status, 'ready');
});

// Two symmetric heavy anchors, one on each turn side, so steering intent alone decides the pick.
// Unlike createRuntimeHarness this advances tick and simTime per update, because the press/preview
// coupling is a statement about consecutive FRAMES.
function createSteppedHarness() {
  const p = player();
  p.vel = { x: 0, z: 0 };
  const left = target(2, 'asteroid', 120, -150, { mass: 5200, radius: 30 });
  const right = target(3, 'asteroid', 120, 150, { mass: 5200, radius: 30 });
  const entities = new Map([[p.id, p], [left.id, left], [right.id, right]]);
  const state = {
    mode: 'flight',
    tick: 0,
    simTime: 0,
    playerId: p.id,
    player: {
      targetId: null,
      tether: { active: false, targetId: null },
      flybyFocus: { active: false, targetId: null },
    },
    entities,
    entityList: [...entities.values()],
    nav: { route: null, waypoint: null, autopilot: { targetEntityId: null } },
    input: {
      turnIntent: 0,
      moveX: 0,
      moveZ: 1,
      aimWorld: { x: 0, z: 0 },
      aimAngle: 0,
      mouseNdc: { x: 0, y: 0 },
      pointerScreen: { x: 0, y: 0, active: false },
      autoAim: null,
      actions: { tetherFire: false, tetherCut: false, reelDelta: 0, massline: null },
    },
  };
  const created = [];
  let active = null;
  const attachments = {
    listForEntity: () => [],
    get: (id) => (active && active.id === id ? active : null),
    create: (request) => {
      created.push(structuredClone(request));
      active = { id: 'att-stepped', targetId: request.targetId, state: 'active', restLength: 180 };
      return { ok: true, attachment: active };
    },
    cut: () => ({ ok: true }),
  };
  const kernel = {
    attachments,
    catalog: { attachments: new Map([['tether_standard', { id: 'tether_standard', maxLength: 390 }]]) },
  };
  const bus = createBus();
  const latched = [];
  const denied = [];
  bus.on('tether:latched', (payload) => latched.push(structuredClone(payload)));
  bus.on('tether:latchDenied', (payload) => denied.push(structuredClone(payload)));
  const system = Object.assign({}, tetherGameplay);
  system.init({
    state,
    bus,
    helpers: {},
    registry: { get: (name) => (name === 'actions' || name === 'combat' ? { kernel } : null) },
  });
  return { state, system, left, right, created, latched, denied, bus };
}

function stepRuntime(h, mutate) {
  if (mutate) mutate(h.state);
  h.system.update(1 / 60, h.state);
  h.state.tick += 1;
  h.state.simTime += 1 / 60;
}

function createRuntimeHarness(options = {}) {
  const p = player();
  const anchor = target(20, 'asteroid', 150, 145, { mass: 5200, radius: 34 });
  const decoy = target(10, 'ship', 105, -40, {
    mass: 80,
    team: 1,
    data: { ai: { huntPlayer: true }, combat: {} },
  });
  const entities = new Map([[p.id, p], [anchor.id, anchor], [decoy.id, decoy]]);
  const state = {
    mode: 'flight',
    tick: 120,
    simTime: 2,
    playerId: p.id,
    player: {
      targetId: decoy.id,
      tether: { active: false, targetId: null },
      flybyFocus: { active: false, targetId: null },
    },
    entities,
    entityList: [...entities.values()],
    nav: { route: null, waypoint: null, autopilot: { targetEntityId: null } },
    input: {
      turnIntent: 1,
      moveX: 0,
      moveZ: 1,
      aimWorld: { x: 390, z: -240 },
      aimAngle: -0.55,
      pointerScreen: { active: false, x: 0, y: 0 },
      actions: { tetherFire: false, tetherCut: false, reelDelta: 0, massline: null },
    },
  };
  const created = [];
  let active = null;
  const attachments = {
    listForEntity: () => [],
    get: (id) => active && active.id === id ? active : null,
    create: (request) => {
      created.push(structuredClone(request));
      active = { id: 'att-preview', targetId: request.targetId, state: 'active', restLength: 180 };
      return { ok: true, attachment: active };
    },
    cut: () => ({ ok: true }),
  };
  const kernel = {
    attachments,
    catalog: { attachments: new Map([['tether_standard', { id: 'tether_standard', maxLength: 390 }]]) },
  };
  const bus = createBus();
  const latched = [];
  const denied = [];
  bus.on('tether:latched', (payload) => latched.push(structuredClone(payload)));
  bus.on('tether:latchDenied', (payload) => denied.push(structuredClone(payload)));
  const system = Object.assign({}, tetherGameplay);
  system.init({
    state,
    bus,
    helpers: options.helpers || {},
    registry: { get: (name) => name === 'actions' || name === 'combat' ? { kernel } : null },
  });
  return { state, system, anchor, decoy, created, latched, denied, bus };
}

function trackDomWriteCalls(nodes) {
  let calls = 0;
  for (const node of nodes) {
    node.style = new Proxy(node.style, {
      set(target, name, value) {
        calls += 1;
        target[name] = value;
        return true;
      },
    });
    const setAttribute = node.setAttribute.bind(node);
    node.setAttribute = (...args) => {
      calls += 1;
      return setAttribute(...args);
    };
    const toggle = node.classList.toggle.bind(node.classList);
    node.classList.toggle = (...args) => {
      calls += 1;
      return toggle(...args);
    };
  }
  return { count: () => calls };
}

function fakeDocument() {
  const makeNode = (tagName) => {
    const node = {
      tagName,
      id: '',
      className: '',
      children: [],
      parentNode: null,
      isConnected: true,
      _text: '',
      get textContent() { return this._text + this.children.map((child) => child.textContent).join(''); },
      set textContent(v) {
        this._text = String(v ?? '');
        for (const child of this.children) child.parentNode = null;
        this.children = [];
      },
      attributes: {},
      style: {
        display: '',
        transform: '',
        setProperty(name, value) { this[name] = value; },
      },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      append(...kids) { for (const kid of kids) this.appendChild(kid); },
      replaceChildren(...kids) {
        for (const child of this.children) child.parentNode = null;
        this.children = [];
        this.textContent = '';
        for (const kid of kids) this.appendChild(kid);
      },
      querySelector(selector) {
        if (!/^[a-z][a-z0-9]*$/i.test(selector)) return null;
        const wanted = selector.toLowerCase();
        const visit = (node) => {
          for (const child of node.children) {
            if (String(child.tagName).toLowerCase() === wanted) return child;
            const found = visit(child);
            if (found) return found;
          }
          return null;
        };
        return visit(this);
      },
      removeChild(child) { this.children = this.children.filter((entry) => entry !== child); child.parentNode = null; },
      setAttribute(name, value) {
        this.attributes[name] = String(value);
        if (name === 'class') this.className = String(value);
        if (name === 'id') this.id = String(value);
      },
    };
    node.classList = {
      contains(name) { return node.className.split(/\s+/).includes(name); },
      add(name) { if (!this.contains(name)) node.className = `${node.className} ${name}`.trim(); },
      remove(name) { node.className = node.className.split(/\s+/).filter((entry) => entry && entry !== name).join(' '); },
      toggle(name, force) {
        const shouldAdd = force === undefined ? !this.contains(name) : !!force;
        if (shouldAdd) this.add(name); else this.remove(name);
        return shouldAdd;
      },
    };
    return node;
  };
  const body = makeNode('body');
  const head = makeNode('head');
  const hud = makeNode('div');
  hud.id = 'hud';
  body.appendChild(hud);
  const roots = [head, body];
  const byId = (id) => {
    const visit = (node) => {
      if (node.id === id) return node;
      for (const child of node.children) {
        const found = visit(child);
        if (found) return found;
      }
      return null;
    };
    for (const root of roots) {
      const found = visit(root);
      if (found) return found;
    }
    return null;
  };
  return {
    body,
    head,
    createElement: makeNode,
    createElementNS: (_namespace, tagName) => makeNode(tagName),
    getElementById: byId,
  };
}

function findByClass(root, className) {
  if (!root) return null;
  if (root.classList && root.classList.contains(className)) return root;
  for (const child of root.children || []) {
    const found = findByClass(child, className);
    if (found) return found;
  }
  return null;
}

test('a Ready Detonator names the live key and stays on its body beside a separate floor till', t => {
  allowConsecutiveSubmittedHudDraws(t);
  const previousDocument = globalThis.document,
    previousWindow = globalThis.window;
  const document = fakeDocument();
  globalThis.document = document;
  globalThis.window = { innerWidth: 1320, innerHeight: 720 };
  const p = player();
  const dart = { ...target(20, 'ship', 160, 80, { mass: 20, team: 1,
    data: { lootTableId: 'detonator_dart', detonator: { triggerRange: 56 } } }), occupantGeneration: 8 };
  const crate = { ...target(21, 'asteroid', 200, 68, { data: { swarmFloorPad: { label: 'THE CRATE · 950' } } }),
    occupantGeneration: 9 };
  const state = { mode: 'flight', simTime: 12, playerId: p.id, player: { tether: { active: false } },
    run: { kind: 'survival', ruleset: 'swarm', wave: 5, phase: 'active' },
    // W-2 2026-12-06: 'Rope the Detonator' is the Maw round's caption, known by the live Swarm Maw fight, not by wave 5.
    capitalBossEncounters: { fights: { 'swarm:w2': { fightId: 'swarm:w2', mode: 'swarm', wave: 2, encounterId: 'capital_boss_hulk', bossId: 99 } } },
    entities: new Map([[p.id, p], [dart.id, dart], [crate.id, crate]]), massline2: {},
    settings: { controls: { bindings: {} }, video: { motionReduce: true } },
    masslineAcquisition: { id: 'ready-dart', validUntil: 13,
      selected: { targetId: dart.id, occupantGeneration: dart.occupantGeneration, status: 'ready' } } };
  const floorRects = [];
  const hud = Object.assign({}, masslineHud);
  const submit = submittedHudDraws(hud, state);
  try {
    hud.init({ state, registry: { get: () => ({ hud: { getFloorPadLabelRects: () => floorRects } }) },
      helpers: { worldToScreen: ({ x, z }) => ({ x: x + 150, y: z + 200, onScreen: true }) } });
    submit();
    const root = document.getElementById('sf-ml2');
    const mark = findByClass(root, 'ml2-preview-mark');
    const words = findByClass(root, 'ml2-preview');
    // The aim tag names the active keyboard binding for the Line.
    // R17: the Line is right mouse and F, so the live key names both seats.
    assert.equal(words.textContent, 'F · Rope the Detonator', 'the Line ropes: the Detonator caption never says Latch');
    assert.equal(mark.attributes['aria-label'], 'F · Rope the Detonator');
    assert.equal(words.attributes['data-target-id'], '20');
    const onBody = mark.style.transform;
    assert.match(onBody, /310px,\s*280px/);
    const above = words.style.transform;
    const [x, y] = [...above.matchAll(/(-?\d+)px/g)].map(match => Number(match[1]));
    floorRects.push({ x: x + 20, y, w: 160, h: 24 });
    submit();
    assert.equal(mark.style.transform, onBody);
    assert.equal(words.style.display, 'inline-flex');
    assert.notEqual(words.style.transform, above, 'the words yield to the cached price label');
    // The body footprint reserves y 256–304 here; below it with the solver's 8 px air gap is y 312.
    assert.match(words.style.transform, /,\s*312px,/);

    state.settings.controls.bindings.tether = ['KeyY'];
    submit();
    assert.equal(words.textContent, 'Y · Rope the Detonator', 'F is the Line, right mouse is telekinesis (owner 12-07): the key follows the rebind and the verb stays ROPE');
    dart.occupantGeneration++;
    submit();
    assert.doesNotMatch(words.textContent, /Detonator/);

    state.masslineAcquisition.selected = { targetId: crate.id, occupantGeneration: crate.occupantGeneration, status: 'ready' };
    submit();
    assert.equal(words.textContent, 'Y · TUG', 'the ruled weight word (500 over 200) on the pill, never a ratio');
    assert.equal(words.attributes['data-target-id'], '21');
    document.body.dataset = { hudSkin: 'orrery' };
    words.querySelector = tag => words.children.find(child => child.tagName === tag);
    words.replaceChildren = (...children) => { words.children = children; };
    submit();
    assert.equal(words.style.display, 'inline-flex', 'the visor keeps space between the binding and the weight');
    assert.equal(words.querySelector('kbd').textContent, 'Y');
    assert.equal(findByClass(words, 'ml2-visor-verb').textContent, 'TUG');
    assert.equal(mark.attributes['aria-label'], 'Y · TUG');
    state.masslineAcquisition.selected = { targetId: dart.id, occupantGeneration: dart.occupantGeneration,
      status: 'blocked', reason: 'blocked' };
    submit();
    assert.doesNotMatch(words.textContent, /Detonator/);
  } finally {
    hud.destroy();
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test('round three leaves the Dart to the Shove lesson on every device', t => {
  allowConsecutiveSubmittedHudDraws(t);
  const previousDocument = globalThis.document, previousWindow = globalThis.window;
  const previousDevice = getPromptDevice();
  const document = fakeDocument();
  globalThis.document = document;
  globalThis.window = { innerWidth: 1320, innerHeight: 720 };
  const p = player();
  const dart = { ...target(20, 'ship', 160, 80, { mass: 20, team: 1,
    data: { lootTableId: 'detonator_dart' } }), occupantGeneration: 8 };
  const readModel = createReadModel();
  readModel.entities.set(p.id, p);
  const spawn = (generation) => applySpawnInfos(readModel, [{ entityId: dart.id, type: 'ship',
    x: 168, z: 88, occupantGeneration: generation,
    data: { lootTableId: 'detonator_dart', dartLessonUntilTick: 900 } }]);
  spawn(7);
  const state = { mode: 'flight', tick: 735, simTime: 12.25, playerId: p.id,
    player: { tether: { active: false } }, run: { kind: 'survival', ruleset: 'swarm', wave: 3, phase: 'active' },
    entities: readModel.entities, massline2: {}, settings: { controls: { bindings: {} } },
    render: { frameRecord: { frame: 1, presented: (id, out) => {
      if (id !== dart.id) return null;
      out.x = dart.pos.x; out.z = dart.pos.z; return out;
    } } },
    masslineAcquisition: { id: 'lesson-dart', validUntil: 16,
      selected: { targetId: dart.id, occupantGeneration: dart.occupantGeneration, status: 'ready' } } };
  const hud = Object.assign({}, masslineHud);
  const submit = submittedHudDraws(hud, state);
  try {
    hud.init({ state, helpers: { worldToScreen: ({ x, z }) => ({ x: x + 150, y: z + 200, onScreen: true }) } });
    setPromptDevice('kbm');
    submit();
    const root = document.getElementById('sf-ml2');
    const words = findByClass(root, 'ml2-preview');
    const mark = findByClass(root, 'ml2-preview-mark');
    assert.equal(words.classList.contains('ml2-ready-detonator'), false, 'an older occupant cannot teach');

    spawn(dart.occupantGeneration);
    submit();
    assert.match(mark.style.transform, /310px,\s*280px/, 'the accepted Dart poses the diamond');
    for (const device of ['kbm', 'gamepad', 'touch']) {
      setPromptDevice(device);
      submit();
      assert.doesNotMatch(words.textContent, /rope|detonator/i);
    }

    state.masslineAcquisition.selected.status = 'blocked';
    submit();
    assert.equal(words.classList.contains('ml2-ready-detonator'), false, 'a blocked Dart has no lesson chip');
    state.masslineAcquisition.selected.status = 'ready';
    state.tick = 900;
    state.simTime = 15;
    submit();
    assert.equal(words.classList.contains('ml2-ready-detonator'), false, 'the world prompt returns to normal at expiry');
  } finally {
    hud.destroy();
    setPromptDevice(previousDevice);
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test('the floating latch caption leaves the body it names visible', t => {
  allowConsecutiveSubmittedHudDraws(t);
  const previousDocument = globalThis.document,
    previousWindow = globalThis.window;
  const document = fakeDocument();
  globalThis.document = document;
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  const p = player(), body = target(20, 'asteroid', 150, 145, { mass: 12, radius: 34 });
  const state = { mode: 'flight', playerId: p.id, player: { tether: { active: false } },
    entities: new Map([[p.id, p], [body.id, body]]), massline2: {},
    settings: { video: { motionReduce: true } },
    masslineAcquisition: { id: 'layout-body-clear', selected: { targetId: body.id, status: 'ready' } } };
  const hud = Object.assign({}, masslineHud);
  const submit = submittedHudDraws(hud, state);
  try {
    hud.init({ state, helpers: { worldToScreen: ({ x, z }) => ({ x: x + 150, y: z + 200, onScreen: true }) } });
    submit();
    const root = document.getElementById('sf-ml2');
    const words = findByClass(root, 'ml2-preview');
    assert.equal(words.style.display, 'inline-flex', 'a ready latch still paints its caption');
    const match = words.style.transform.match(/translate3d\((-?\d+)px, (-?\d+)px/);
    assert.ok(match, 'the caption carries a screen transform');
    const x = Number(match[1]), y = Number(match[2]);
    // Projection in this fixture is x+150/z+200. The body centre is (300,345), its projected
    // radius is 34 px, and the layout adds a 14 px air gap: a 48 px half-extent.
    const body = { left: 252, top: 297, right: 348, bottom: 393 };
    const captionWidth = 160, captionHeight = 30;
    const clear = y + captionHeight <= body.top || y >= body.bottom
      || x + captionWidth <= body.left || x >= body.right;
    assert.equal(clear, true, 'the caption sits beside the body footprint rather than over the silhouette');
    const cx = x + captionWidth / 2, cy = y + captionHeight / 2;
    assert.ok(Math.hypot(cx - 300, cy - 345) < 220, 'the caption remains attached beside its mark');
  } finally {
    hud.destroy();
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test('cached HUD geometry moves the mass words without moving the world mark or sampling DOM each frame', t => {
  allowConsecutiveSubmittedHudDraws(t);
  const previousDocument = globalThis.document,
    previousWindow = globalThis.window;
  const document = fakeDocument();
  document.documentElement = { dataset: { sfMobileFlight: '1' } };
  globalThis.document = document;
  globalThis.window = { innerWidth: 390, innerHeight: 664 };
  const p = player(), body = target(20, 'asteroid', 150, 90, { mass: 12 });
  const state = { mode: 'flight', playerId: p.id, player: { tether: { active: false } },
    entities: new Map([[p.id, p], [body.id, body]]), massline2: {},
    settings: { video: { motionReduce: true } },
    masslineAcquisition: { id: 'layout', selected: { targetId: body.id, status: 'ready' } } };
  let obstacles = Object.freeze([]), measurements = 0;
  const hud = Object.assign({}, masslineHud);
  const submit = submittedHudDraws(hud, state);
  try {
    hud.init({ state, registry: { get: () => ({ hud: { getFlightTextObstacles: () => obstacles } }) },
      helpers: { worldToScreen: ({ x, z }) => ({ x: x + 150, y: z + 200, onScreen: true }) } });
    submit();
    const root = document.getElementById('sf-ml2'), mark = findByClass(root, 'ml2-preview-mark'),
      words = findByClass(root, 'ml2-preview');
    const anchored = mark.style.transform, oldPosition = words.style.transform;
    words.getBoundingClientRect = () => { measurements++; return { width: 140, height: 30 }; };
    const [x, y] = [...oldPosition.matchAll(/(-?\d+)px/g)].map(match => Number(match[1]));
    // A panel over the WORDS but clear of the latch point: the dodge moves the tag, nothing hides.
    // (dbe362bec1 / 9aff7cb828: a rect over the cue itself hides the whole preview — mark included —
    // so the fixture must not lay its obstacle across the body's cue point.)
    obstacles = Object.freeze([{ owner: 'radar', left: x - 4, top: y - 4, width: 140, height: 20 }]);
    submit();
    assert.notEqual(words.style.transform, oldPosition, 'a changed HUD snapshot repaints even in a stationary world');
    assert.equal(mark.style.transform, anchored);
    assert.equal(words.style.display, 'block');
    // X3 (c4f6627ba9) put ordinary flight on the quiet glass; R12 + the mass tag: the bracket prints
    // the ruled weight word (a 12 T rock over the 200 T hull reads TOW) instead of refusing for weight.
    assert.match(words.textContent, /TOW$/);
    const measured = measurements;
    submit();
    assert.equal(measurements, measured, 'an unchanged frame does not measure the label again');
    // A screen-covering rect swallows the latch point itself: the whole preview stands down —
    // the world mark too (576c1b986b: world marks hide under HUD rects) — not just the words.
    obstacles = Object.freeze([{ owner: 'panel', left: 0, top: 0, width: 390, height: 664 }]);
    submit();
    assert.equal(words.style.display, 'none');
    assert.equal(mark.style.display, 'none');
    assert.equal(mark.style.transform, anchored, 'the mark keeps its last world-anchored position while hidden');
  } finally {
    hud.destroy();
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test('R12: the bracket reads the player body mass the hover tag reads (mirrored bodyMassT), not the nominal mass', () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = fakeDocument();
  globalThis.window = { innerWidth: 1440, innerHeight: 900 };
  let hud;
  try {
    // Worker player row: nominal 18 t, body 24 t. A 60 t target is 3.3x nominal (ANCHOR) but 2.5x body (TUG).
    const p = { ...player(), mass: 18, bodyMassT: 24 };
    const rock = target(20, 'asteroid', 150, 145, { mass: 60, radius: 12 });
    const state = {
      mode: 'flight', playerId: p.id, player: { tether: { active: false, targetId: null } },
      entities: new Map([[p.id, p], [rock.id, rock]]),
      settings: { video: { motionReduce: true }, accessibility: { motionPreference: 'reduce' } },
      massline2: {},
      masslineAcquisition: { id: 'massline-acquisition:9', selected: {
        targetId: rock.id, targetLabel: 'Rock', context: 'massive-anchor-sling', intentLabel: 'ORBIT',
        confidence: 0.78, status: 'ready', reason: null }, alternatives: [] },
    };
    hud = Object.assign({}, masslineHud);
    hud.init({ state, helpers: { worldToScreen: ({ x, z }) => ({ x: x + 300, y: z + 200, onScreen: true }) } });
    hud.update(1 / 60, state);
    hud.paintSubmittedLineMark(state);
    const mark = findByClass(document.getElementById('sf-ml2'), 'ml2-preview-mark');
    assert.match(mark.attributes['aria-label'], /TUG/, 'bracket tag follows lineBodyMassT(player) (60/24 reads TUG, not the nominal 60/18 ANCHOR), as the hover tag does');
    assert.doesNotMatch(mark.attributes['aria-label'], /ANCHOR/);
  } finally {
    hud?.destroy();
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});

test('Twin Bridle denial copy names the endpoint rule the pair validator enforces, not the player-relative ANCHOR word', () => {
  const read = resolveMasslineBracketRead('denied', 'two_heavy_endpoints');
  assert.equal(read.state, 'DENIED');
  assert.equal(read.reason, 'ONE FIXTURE MAX');
  assert.ok(read.reason.length <= 18);
  assert.doesNotMatch(read.reason, /ANCHOR/);
});
