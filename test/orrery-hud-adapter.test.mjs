// ORRERY Phase 1: the live flight HUD feeds the Cluster through one pure adapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildOrdnanceGroups, createCooldownTracker, readOrdnanceModel, readClusterModel, mountOrreryCluster,
  shipUnderInstrumentBox,
} from '../src/ui/orrery/hudAdapter.js';
import { lineRatchetRead, lineRatchetValueText, LINE_RATCHET } from '../src/ui/orrery/lineRatchet.js';
import { lineProgression } from '../src/systems/lineProgression.js';
import { createBus } from '../src/core/eventBus.js';
import { presentedEntityAnchorPos } from '../src/ui/hud.js';
import { staticVerbSentence } from '../src/data/arsenalWords.js';
import { LEAD_SLOTS, RAIL_SLOTS } from '../src/ui/powerRail.js';
import { setPromptDeck } from '../src/ui/promptDeck.js';
import { resolveImpulseChargeCapacity } from '../src/systems/impulseCharges.js';
import { DEFAULTS } from '../src/data/inputBindingLabels.js';
import { findAll } from './helpers/fake-dom.mjs';
import { installDom } from './helpers/mini-dom.mjs';

function fakeState(extra = {}) {
  const entities = new Map();
  const player = {
    id: 7, alive: true, type: 'ship',
    hull: 60, hullMax: 120, shield: 30, shieldMax: 60, armorHp: 12, armorMax: 40,
    cap: 45, capMax: 90, maxSpeed: 150, rot: 0, vel: { x: 0, z: 100 },
    boost: { energy: 25, max: 100 },
    data: { weapons: [], impulseCharges: { throwCdT: 0 } },
  };
  entities.set(7, player);
  return {
    state: { playerId: 7, entities, entityList: [...entities.values()], simTime: 10, player: { cargo: { items: {} } }, fields: {}, ...extra },
    player,
  };
}

test('every rail slot lands in exactly one group, keyed by its rail index', () => {
  const groups = buildOrdnanceGroups(null);
  const ids = groups.flatMap((g) => g.slots.map((s) => s.id));
  assert.deepEqual(ids.sort(), [...LEAD_SLOTS, ...RAIL_SLOTS].map((s) => String(s.index)).sort(),
    'the lead Telekinesis, the rank, then the rank');
  for (const g of groups) {
    assert.ok(g.name && g.icon, 'each group carries a name and an icon');
    for (const s of g.slots) assert.ok(s.name && s.icon && s.key, `slot ${s.id} carries a name, icon and key`);
  }
});

test('the cluster model reads the same sources as the old instruments', () => {
  const { state, player } = fakeState();
  const m = readClusterModel(state, player, { ordnance: {} });
  assert.equal(m.hull, 60);
  assert.equal(m.hullMax, 120);
  assert.equal(m.shield, 30);
  assert.equal(m.armor, 12);
  assert.equal(m.energy, 45, 'energy is the capacitor, as the live HUD reads it');
  assert.equal(m.energyMax, 90);
  for (const field of ['speed', 'speedRef', 'speedMax']) assert.equal(field in m, false, `no ${field}: the HUD reads no m/s`);
  assert.equal(m.boost, 0.25);
  assert.equal(m.tether, null, 'no line, no tether instrument');
  // velocity along +z with the nose at rot 0 (+x): the ship is sliding 90° off its nose
  assert.equal(Math.round(m.drift), 90);
});

test('no drift is reported at a crawl, and missing numbers never become NaN', () => {
  const { state, player } = fakeState();
  player.vel = { x: 3, z: 2 };
  player.shieldMax = undefined;
  const m = readClusterModel(state, player, { ordnance: {} });
  assert.equal(m.drift, 0);
  for (const [k, v] of Object.entries(m)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} is finite`);
});

test('the rail states map onto the Cluster vocabulary', () => {
  const { state } = fakeState();
  state.player.tether = { active: true };
  state.fields.cooldowns = { well: 12 };
  state.player.cargo.items.cmdty_impulse_charge = 3;
  const ord = readOrdnanceModel(state, createCooldownTracker());
  // The five powers (owner 2026-10-22): 1 PULL · 2 SHOVE · 3 PIN · 4 BOMB · 5 RIG, the Line at 6.
  assert.equal(ord['6'].state, 'armed', 'an active line is the armed slot');
  assert.equal(ord['1'].state, 'cooldown', 'PULL (the well) on cooldown reads as cooling');
  assert.equal(typeof ord['1'].cooldown, 'number');
  assert.equal(ord['4'].count, 3, 'with a dry rack BOMB throws the charge, and the count rides along');
  assert.equal(ord['4'].arsenalId, 'power_charge', 'the bomb key shows the charge it will throw');
});

test('the cooldown tracker turns time-left into a rising fraction', () => {
  const frac = createCooldownTracker();
  assert.equal(frac(5, { state: 'cooling', cooldownMs: 4000 }), 0);
  assert.equal(frac(5, { state: 'cooling', cooldownMs: 1000 }), 0.75);
  assert.equal(frac(5, { state: 'ready' }), null);
  assert.equal(frac(5, { state: 'cooling', cooldownMs: 2000 }), 0, 'a fresh cooldown restarts the sweep');
});

test('the Line Ratchet winds from the progression owner: a released hold clicks teeth, a class-up starts a new wheel', () => {
  const { state, player } = fakeState();
  const rock = { id: 40, alive: true, type: 'asteroid', mass: 1_000 };
  state.entities.set(rock.id, rock);
  const bus = createBus();
  const owner = Object.create(lineProgression);
  owner.init({ state, bus });
  const reading = () => lineRatchetRead(readClusterModel(state, player, { ordnance: {} }).line);

  let r = reading();
  assert.deepEqual([r.label, r.teeth, r.nextLabel], ['I', 0, 'II'], 'a fresh line is class I with a bare wheel');
  // A hold counts when the line lets go: the owner logs the tonnage on release, never mid-hold.
  bus.emit('tether:latched', { targetId: rock.id });
  assert.equal(reading().teeth, 0, 'nothing winds while the rock is still on the line');
  bus.emit('tether:released', { targetId: rock.id });
  r = reading();
  assert.equal(state.lineProgression.tonnageLoggedT, 1_000);
  assert.equal(r.teeth, Math.floor(1_000 / 2_000 * LINE_RATCHET.teeth), 'half the tonnage to II is half the teeth');
  assert.equal(r.color, '#7bd7ff', 'the teeth light in class I cable colour');
  assert.match(lineRatchetValueText(r), /^Line class I, Thread; 1,000 tonnes held to class II$/);

  // a second hold carries the line over the class II mark: the wheel starts again in II's colour
  bus.emit('tether:latched', { targetId: rock.id });
  bus.emit('tether:released', { targetId: rock.id });
  bus.emit('tether:latched', { targetId: rock.id });
  bus.emit('tether:broke', { targetId: rock.id });
  r = reading();
  assert.equal(state.lineProgression.classIndex, 2);
  assert.deepEqual([r.label, r.name, r.nextLabel, r.color], ['II', 'Cord', 'III', '#78d8c8']);
  assert.equal(r.teeth, Math.floor((3_000 - 2_000) / (15_000 - 2_000) * LINE_RATCHET.teeth));

  // the last class is a full wheel with nothing left to wind
  const top = lineRatchetRead({ classIndex: 8, tonnageLoggedT: 12_000_000 });
  assert.deepEqual([top.teeth, top.nextLabel, top.progress], [LINE_RATCHET.teeth, '', 1]);
  assert.match(lineRatchetValueText(top), /the last class$/);
  // no bag (a menu, a pre-init frame) reads as class I, never NaN
  const none = lineRatchetRead(null);
  assert.deepEqual([none.label, none.teeth], ['I', 0]);
});

test('every ordnance key explains itself: one plain name, one-line caption, live keys and state', () => {
  const bindings = {
    pull: ['Digit1'], shove: ['KeyR', 'Digit2'], bomb: ['KeyY', 'Digit4'], tether: ['Space', 'KeyF'],
  };
  const { state } = fakeState();
  state.player.cargo.items.cmdty_impulse_charge = 2;
  const ord = readOrdnanceModel(state, createCooldownTracker(), bindings);
  // One canonical name and one-line caption per flight power — no jargon leaks.
  assert.equal(ord['4'].label, 'Bomb');
  assert.equal(ord['4'].count, 2);
  assert.equal(ord['4'].tip, 'Bomb — Sticks a charge. Press again to detonate (4 · Y)');
  assert.equal(ord['4'].briefTip, 'Bomb · 4\nSticks a charge. Press again to detonate');
  assert.equal(ord['6'].key, 'Space');
  assert.equal(ord['6'].tip, 'Rope — Hook anything: swing on heavy things, swing light ones and let go (Space)');
  assert.equal(ord['2'].tip, 'Shove — Blasts everything ahead of you away (2 · R)');
  const groups = buildOrdnanceGroups(bindings);
  const shove = groups.find((g) => g.name === 'Shove');
  assert.equal(shove.tip, 'Shove — Blasts everything ahead of you away (2)');
  assert.equal(groups.find((g) => g.name === 'Pull').slots[0].key, '1', 'the shelf reads as the number-row hotbar the player reaches for');
  assert.deepEqual(groups.map((g) => g.name), ['Telekinesis', 'DRIVE', 'Pull', 'Shove', 'Pin', 'Bomb', 'Plow', 'Rope']);
  const drive = groups.find((g) => g.name === 'DRIVE');
  assert.ok(drive && drive.slots.length === 1, 'the travel-drive lamp is its own group');
});

test('the mounted Cluster follows live rebinds, prompt key ownership, and an intentionally unbound Line', () => {
  const { document: doc, restore } = installDom();
  const { state, player } = fakeState({ settings: { gameplay: { controlScheme: 'pilot' }, controls: { bindings: {
    tether: ['KeyP'], reelIn: ['KeyI'], reelOut: ['KeyK'],
    pull: ['Digit3'], shove: ['Digit2', 'KeyR'],
  } } } });
  state.player.tether = { active: true, targetId: 8, load: 0.2 };
  state.entities.set(8, { mass: 40 });
  const root = doc.createElement('div');
  let mounted;
  const socket = (id = '6') => findAll(root, node => node.getAttribute('data-slot') === id)[0];
  const key = (id) => socket(id)?.querySelector('b')?.textContent;
  try {
    // hud.js still passes the legacy default table; the live state is authoritative.
    mounted = mountOrreryCluster(root, state, { bindings: DEFAULTS.BINDINGS });
    mounted.update(state, player, true);
    assert.equal(key(), 'P');
    // Owner ruling 2026-12-13: the Rope key only latches and lets go; reeling is the bound reel keys.
    assert.match(socket().getAttribute('data-why'), /Press P again to let go · I REEL IN · K PAY OUT/);
    assert.match(socket().getAttribute('aria-label'), /Press P again to let go/);
    assert.equal(socket().getAttribute('tabindex'), '0', 'the contextual controls remain focusable');
    state.settings.controls.bindings.tether = ['KeyU'];
    state.settings.controls.bindings.reelIn = [];
    mounted.update(state, player, true);
    assert.equal(key(), 'U', 'a rebind after mount updates the visible key as well as its tip');
    assert.match(socket().getAttribute('data-why'), /Press U again to let go · K PAY OUT/);
    assert.doesNotMatch(socket().getAttribute('data-why'), /I REEL|\(Space · F\)/, 'an unbound reel key is never named');
    const settled = socket();
    mounted.update(state, player, false);
    assert.equal(socket(), settled, 'an unchanged frame does not rebuild the sockets');
    assert.equal(key('1'), '3');
    assert.equal(key('2'), '2');
    setPromptDeck({ claimedDigits: [2, 3] });
    mounted.update(state, player, false);
    // R17 (2026-11-20): "Nothing may steal keys 1–5 in flight." Decisions answer on 6–9 and 0, so a
    // live decision never takes a power's key away from its socket.
    assert.equal(key('1'), '3', 'R17: a decision never borrows a power key');
    assert.equal(key('2'), '2', 'R17: a decision never borrows a power key');
    assert.equal(key(), 'U', 'Line does not change while a decision is up');
    setPromptDeck(null);
    mounted.update(state, player, false);
    assert.equal(key('1'), '3');
    assert.equal(key('2'), '2');
    state.settings.controls.bindings.tether = [];
    mounted.update(state, player, true);
    assert.equal(key(), '', 'clearing the Line key leaves an empty socket: right mouse is telekinesis, not the Line');
    assert.doesNotMatch(socket().getAttribute('data-why') || '', /RMB/, 'the Line hint never names right mouse');
    state.settings.controls.bindings.tether = ['KeyU'];
    state.player.tether.active = false;
    mounted.update(state, player, true);
    assert.doesNotMatch(socket().getAttribute('data-why'), /again to let go|REEL|PAY OUT/,
      'the active-line context disappears when the line is cut');
  } finally { setPromptDeck(null); mounted?.dispose(); restore(); }
});

test('the Cluster writes each tip to a hoverable, focusable socket (the tier-2 seat)', () => {
  const src = readFileSync(new URL('../src/ui/orrery/flightCluster.js', import.meta.url), 'utf8');
  assert.match(src, /k\.setAttribute\('tabindex', '0'\)/, 'a verb key answers keyboard focus');
  assert.match(src, /k\.setAttribute\(node \? 'data-group' : 'data-slot', id\)/, 'a socket names its verb');
  assert.match(src, /if \(tip\) k\.setAttribute\('data-why', tip\)/, 'the bank phrase rides the socket');
  assert.match(src, /if \(tip\) setAttr\(sk\.el, 'data-why', tip\);\s*else clearAttr\(sk\.el, 'data-why'\)/,
    'the socket updates its live state line through the HUD binder and clears it when the tip goes away');
  assert.match(src, /nextEl\.setAttribute\('data-why-reserve', ''\)/, 'the next-decision warning reserves its lane from power tips');
  assert.match(src, /pointer-events:auto/, 'a verb key answers the cursor so the reveal can fire');
});

test('hud.js mounts the Cluster once and feeds it once per frame', () => {
  const src = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  assert.equal((src.match(/mountOrreryCluster\(/g) || []).length, 1);
  assert.equal((src.match(/orreryCluster\.update\(/g) || []).length, 1);
  // with ORRERY on, the old left column is not an obstacle and the edge arrow avoids the instrument
  assert.match(src, /objectiveEdgeBoxes\.orrery = orreryCluster/);
});

test('D240: the under-ship dim zone is the measured cluster box plus the sprite pad', () => {
  const box = { left: 8, top: 372, right: 464, bottom: 696, width: 456, height: 324 };
  const pad = 26;
  assert.equal(shipUnderInstrumentBox({ x: 300, y: 500, onScreen: true }, box, pad), true, 'over the instrument');
  assert.equal(shipUnderInstrumentBox({ x: 490, y: 500, onScreen: true }, box, pad), true, 'just inside the pad');
  assert.equal(shipUnderInstrumentBox({ x: 500, y: 500, onScreen: true }, box, pad), false, 'past the pad stays lit');
  assert.equal(shipUnderInstrumentBox({ x: 300, y: 200, onScreen: true }, box, pad), false, 'above it stays lit');
  assert.equal(shipUnderInstrumentBox({ x: 300, y: 500, onScreen: false }, box, pad), false, 'off-screen projects never dim');
  assert.equal(shipUnderInstrumentBox(null, box, pad), false);
  assert.equal(shipUnderInstrumentBox({ x: 300, y: 500, onScreen: true }, null, pad), false, 'unmeasured box dims nothing');
});

test('each instrument fades for the drawn pilot or exact held body using supplied geometry', () => {
  const { document: doc, restore } = installDom();
  const { state, player } = fakeState({ mode: 'flight' });
  player.pos = { x: 550, z: 180 };
  player.occupantGeneration = 2;
  const cargo = { id: 8, alive: true, mass: 40, occupantGeneration: 3, pos: { x: 50, z: 180 } };
  state.entities.set(cargo.id, cargo);
  const source = { visible: true, position: { x: 50, y: 7, z: 180 }, userData: { presentationOccupantGeneration: 2 } };
  const payload = { visible: true, position: { x: 550, y: 3, z: 180 }, userData: { presentationOccupantGeneration: 3 } };
  const tether = { sourceId: player.id, sourceGeneration: 2, targetId: cargo.id, targetGeneration: 3 };
  state.render = { meshes: new Map([[player.id, source], [cargo.id, payload]]), combatLine: { managed: true, tether } };
  const boxes = { orrery: { left: 5, top: 150, right: 100, bottom: 220 },
    right: { left: 500, top: 150, right: 600, bottom: 220 } };
  const rightDock = doc.createElement('div');
  const root = doc.createElement('div');
  const projected = [];
  let mounted;
  const refuseLayoutRead = () => assert.fail('instrument fade reads only the HUD’s cached boxes');
  try {
    mounted = mountOrreryCluster(root, state, { rightDock,
      presentedAnchor: (live, entity, out) => presentedEntityAnchorPos(live, entity, out, true),
      helpers: { worldToScreen: ({ x, y, z }, out) => {
        projected.push([x, y, z]);
        return Object.assign(out, { x, y: z, onScreen: true });
      } },
    });
    const cluster = mounted.host.querySelector('.orr-cluster');
    cluster.getBoundingClientRect = rightDock.getBoundingClientRect = refuseLayoutRead;
    const update = () => mounted.update(state, player, false, 1 / 60, false, false, boxes);
    update();
    assert.deepEqual(projected, [[50, 7, 180], [550, 3, 180]], 'each displayed body is projected once');
    assert.equal(cluster.classList.contains('is-ship-under'), true);
    assert.equal(rightDock.classList.contains('is-ship-under'), true);

    payload.userData.presentationOccupantGeneration = 4;
    update();
    assert.equal(rightDock.classList.contains('is-ship-under'), false, 'a stale root cannot fade the map');
    assert.equal(cluster.classList.contains('is-ship-under'), true);

    payload.userData.presentationOccupantGeneration = 3;
    source.position.x = 250;
    payload.position.x = 50;
    update();
    assert.equal(cluster.classList.contains('is-ship-under'), true, 'held cargo also fades the visor');
    state.render.combatLine.tether = null;
    state.player.tether = { active: true, targetId: cargo.id };
    update();
    assert.equal(cluster.classList.contains('is-ship-under'), false, 'a newer authority tether cannot preempt the displayed Line');
  } finally { mounted?.dispose(); restore(); }
});

test('D240: the live context strip is a measured obstacle again, for arrows and tells', () => {
  const src = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  assert.match(src, /objectiveEdgeBoxes\.left = plateBox\(leftContext\)/,
    'the mission strip is an edge-arrow obstacle (the retired leftStack was not)');
  assert.match(src, /geometry\.rect\(leftContext\)/,
    'the shared geometry observer tracks growth of the live context strip');
  assert.match(src, /function applyMeasuredHudGeometry\(\)\s*\{\s*invalidateObjectiveEdgeBoxes\(\)/s,
    'an observed change refreshes arrow and tell obstacles from the measured boxes');
  assert.match(src, /const measuredLeft = objectiveEdgeObstacles\(\)\.left;[\s\S]{0,400}?reserved\.push\(measuredLeft\)/,
    'doctrine tells yield to the same measured strip');
  // ...and the tells resolve their seat from that reserved pool (74e6020171 replaced the per-frame
  // obstacle array with a reused blocker pool, so the call takes `reserved`, not a spread literal).
  // dbe362bec1 / HUD-2 item 9: on desktop only the most urgent threat gets a chip, anchored at
  // the edge it comes from (slot 0, edgeAnchor) and still solved against the reserved pool.
  assert.match(src, /resolveDoctrineTellPlacement\(\s*w, h, proj, 0, reserved, null, dims,\s*\{ edgeAnchor: true, origin: playerOrigin, subjectRect \}/,
    'the desktop threat chip is edge-anchored and solved against the reserved strip and touch controls');
  assert.match(src, /resolveDoctrineTellPlacement\(w, h, proj, slotIndex, blockers,/,
    'the phone seat solves against the reserved strip plus the deck avoid rects');
});

test('a settled Cluster frame writes nothing: springs at rest ignore a repeat target', async () => {
  const { createSpring } = await import('../src/ui/orrery/motion.js');
  let paints = 0;
  const saved = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    const sp = createSpring({ value: 0, onUpdate: () => { paints += 1; } });
    sp.set(0);
    sp.set(0);
    assert.equal(paints, 0);
    sp.set(0.5, { instant: true });
    assert.equal(paints, 1);
    sp.set(0.5);
    assert.equal(paints, 1);
  } finally {
    globalThis.requestAnimationFrame = saved;
  }
});

test('every flight power group carries its tint: GROUP_NAME keys and GROUP_POWER keys cannot drift (the Rope lost its tint once)', () => {
  const groups = buildOrdnanceGroups({ pull: ['Digit1'], shove: ['Digit2'], bomb: ['Digit4'], tether: ['KeyF'] });
  for (const name of ['Pull', 'Shove', 'Pin', 'Bomb', 'Plow', 'Rope']) {
    const g = groups.find((x) => x.name === name);
    assert.ok(g, `${name} group exists`);
    assert.notEqual(g.power, '', `${name} keeps its data-power tint`);
  }
  assert.equal(groups.find((x) => x.name === 'Rope').power, 'line');
});
