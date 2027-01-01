// ORRERY Phase 1: the live flight HUD feeds the Cluster through one pure adapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildOrdnanceGroups, createCooldownTracker, readOrdnanceModel, readClusterModel, mountOrreryCluster, publishPowerTiles,
} from '../src/ui/orrery/hudAdapter.js';
import { lineRatchetRead, lineRatchetValueText, LINE_RATCHET } from '../src/ui/orrery/lineRatchet.js';
import { lineProgression } from '../src/systems/lineProgression.js';
import { createBus } from '../src/core/eventBus.js';
import { chaseBounds } from '../src/core/flight/chaseFlight.js';
import { staticVerbSentence } from '../src/data/arsenalWords.js';
import { LEAD_SLOTS, RAIL_SLOTS } from '../src/ui/powerRail.js';
import { setPromptDeck } from '../src/ui/promptDeck.js';
import { resolveImpulseChargeCapacity } from '../src/systems/impulseCharges.js';
import { DEFAULTS } from '../src/data/inputBindingLabels.js';
import { findAll } from './helpers/fake-dom.mjs';
import { installDom } from './helpers/mini-dom.mjs';
import { installDom as installHudDom } from './helpers/hud-fake-dom.mjs';
import {
  AWARD_TRAVEL_S, awardOutranked, createAwardLight, noteAward, stepAwardLight, struckSide,
} from '../src/ui/hudAttention.js';
import { successfulPickupAmount } from '../src/core/pickupAcceptance.js';
import { createFloatingText } from '../src/ui/floatingText.js';
import { createFloatLedger } from '../src/ui/floatingTextRules.js';
import {
  installSwarmTeaching, releaseSwarmTeaching, resetSwarmTeachingSession, visibleTeachingCardId,
} from '../src/ui/swarmTeaching.js';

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

test('chase uses the visor for deck clearance and one key reminder, keeping clear in overhead', () => {
  const { document: doc, restore } = installDom();
  const { state, player } = fakeState({ mode: 'flight', camera: { zoomView: 'racing' } });
  player.pos = { x: 0, y: 0, z: 0 };
  // The visor scales each side independently. Open sky is asymmetric.
  const { floorY, ceilingY } = chaseBounds(state, player);
  player.pos.y = ceilingY * .95;
  player.vel = { x: 0, y: 30, z: 40 };
  const root = doc.createElement('div');
  let mounted;
  try {
    mounted = mountOrreryCluster(root, state);
    mounted.update(state, player, false);
    const meter = root.querySelector('.orr-visor__altimeter');
    const hint = root.querySelector('.orr-visor__caption');
    assert.equal(meter.hidden, false);
    assert.equal(meter.getAttribute('data-limit'), 'ceiling');
    assert.match(root.querySelector('.orr-visor__caption-text').textContent, /A\/D bank to turn.*W dive.*S climb.*X brake.*Mouse aims/);
    assert.equal(root.querySelector('.orr-visor__velocity').textContent, '50 m/s');
    state.camera.zoomView = 'overhead';
    mounted.update(state, player, false);
    assert.equal(meter.hidden, true);
    assert.equal(hint.hidden, true);
    state.camera.zoomView = 'racing';
    player.pos.y = floorY * .95;
    mounted.update(state, player, false);
    assert.equal(meter.getAttribute('data-limit'), 'floor');
    assert.equal(hint.hidden, true, 'the live hint does not repeat on every switch');
    player.pos.y = 0;
    mounted.update(state, player, false);
    assert.equal(meter.hidden, false);
    assert.equal(meter.getAttribute('data-limit'), null, 'returning to mid-flight clears the warning');
  } finally { mounted?.dispose(); restore(); }
});

test('the first Chase reminder follows remaps, the active device and the flying thumb', () => {
  const bindings = { yawLeft: ['KeyJ'], yawRight: ['KeyL'], forward: ['KeyI'], reverse: ['KeyK'], brake: ['KeyZ'] };
  for (const [promptDevice, layout, expected] of [
    ['kbm', null, /J\/L bank to turn.*I dive.*K climb.*Z brake/],
    ['gamepad', null, /Left stick turns.*Push to dive, pull to climb.*→ brakes.*Right stick aims/],
    ['touch', 'lefty', /Drag right side to turn.*Push to dive, pull to climb.*Back brakes.*Aim on the left/],
    ['touch', 'standard', /Drag left side to turn.*Push to dive, pull to climb.*Back brakes.*Aim on the right/],
  ]) {
    const { document: doc, restore } = installDom();
    const { state, player } = fakeState({
      mode: 'flight', camera: { zoomView: 'racing' }, input: { promptDevice },
      settings: { controls: { bindings, touch: { layout } } },
    });
    player.pos = { x: 0, y: 0, z: 0 };
    const root = doc.createElement('div');
    let mounted;
    try {
      mounted = mountOrreryCluster(root, state);
      mounted.update(state, player, false);
      assert.match(root.querySelector('.orr-visor__caption-text').textContent, expected);
    } finally { mounted?.dispose(); restore(); }
  }
});

test('the mounted cluster shows actual speed under the hull, including coasting and rest', () => {
  const { document: doc, restore } = installDom();
  const { state, player } = fakeState();
  const root = doc.createElement('div');
  let mounted;
  try {
    mounted = mountOrreryCluster(root, state, { bindings: DEFAULTS.BINDINGS });
    for (const [x, z, expected] of [[-30, 40, '50 m/s'], [0, 0, '0 m/s']]) {
      player.vel = { x, z };
      mounted.update(state, player, false);
      assert.equal(root.querySelector('.orr-visor__velocity').textContent, expected);
    }
  } finally { mounted?.dispose(); restore(); }
});

test('in a fight the mounted cluster shows no speed under the hull, and calm brings it back', () => {
  const { document: doc, restore } = installDom();
  const { state, player } = fakeState();
  const root = doc.createElement('div');
  root.setAttribute('data-hud-attention', 'fight');
  let mounted;
  try {
    mounted = mountOrreryCluster(root, state, { bindings: DEFAULTS.BINDINGS });
    player.vel = { x: -30, z: 40 };
    mounted.update(state, player, false);
    assert.equal(root.querySelector('.orr-visor__velocity').textContent, '',
      'no "50 m/s" under the hull while the glass is in a fight');
    root.setAttribute('data-hud-attention', 'calm');
    mounted.update(state, player, false);
    assert.equal(root.querySelector('.orr-visor__velocity').textContent, '50 m/s',
      'calm Adventure travel keeps its speed reading');
  } finally { mounted?.dispose(); restore(); }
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
  assert.equal(m.speed, 100);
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
  assert.match(lineRatchetValueText(r), /^Rope class I, Thread; 1,000 tonnes held to class II$/);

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

test('the swarm is told what the bar shows, so its arms and the tiles never disagree', () => {
  const state = { render: {} };
  const ready = () => ({ state: 'ready' });
  publishPowerTiles(state, { 1: ready(), 2: { state: 'cooldown', readyAt: 12.5 }, 3: { ...ready(), hidden: true }, 4: { state: 'empty', count: 0 }, 5: { ...ready(), running: true } });
  const t = state.render.powerTiles;
  assert.deepEqual([...t.shown], [1, 1, 0, 0, 1], 'nothing for a power not met, or a rack with no charge');
  assert.deepEqual([...t.out], [0, 0, 0, 0, 1]);
  assert.deepEqual([...t.readyAt], [0, 12.5, 0, 0, 0]);
  publishPowerTiles(state, { 1: ready(), 2: ready(), 3: ready(), 4: { state: 'armed' }, 5: ready() });
  assert.equal(state.render.powerTiles, t, 'one record, filled in place');
  assert.deepEqual([...t.shown], [1, 1, 1, 1, 1]);
  assert.deepEqual([...t.out], [0, 0, 0, 1, 0], 'a charge laid and waiting is still a job');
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
    assert.match(socket().getAttribute('data-why'), /Press P again to let go · ROLL THE WHEEL TO REEL · I REEL IN · K PAY OUT/);
    assert.match(socket().getAttribute('aria-label'), /Press P again to let go/);
    assert.equal(socket().getAttribute('tabindex'), '0', 'the contextual controls remain focusable');
    state.settings.controls.bindings.tether = ['KeyU'];
    state.settings.controls.bindings.reelIn = [];
    mounted.update(state, player, true);
    assert.equal(key(), 'U', 'a rebind after mount updates the visible key as well as its tip');
    assert.match(socket().getAttribute('data-why'), /Press U again to let go · ROLL THE WHEEL TO REEL · K PAY OUT/);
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
  assert.match(src, /k\.setAttribute\('data-slot', id\)/, 'a socket names its verb');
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

test('the measured camera band leaves the flight instruments lit, with no frame-time projection or layout read', () => {
  const { document: doc, restore } = installDom();
  const { state, player } = fakeState({ mode: 'flight' });
  const rightDock = doc.createElement('div');
  let mounted;
  try {
    mounted = mountOrreryCluster(doc.createElement('div'), state, { rightDock,
      helpers: { worldToScreen: () => assert.fail('HUD projected a ship for a fade') },
    });
    const cluster = mounted.host.querySelector('.orr-cluster');
    cluster.getBoundingClientRect = rightDock.getBoundingClientRect = () => assert.fail('frame-time layout read');
    mounted.update(state, player, true, 1 / 60, false, false);
    assert.equal(cluster.classList.contains('is-ship-under'), false);
    assert.equal(rightDock.classList.contains('is-ship-under'), false);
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
  assert.match(src, /const plates = objectiveEdgeObstacles\(\);\s*if \(plates\.left\) reserved\.push\(plates\.left\);\s*if \(plates\.rail\) reserved\.push\(plates\.rail\);\s*if \(plates\.right\) reserved\.push\(plates\.right\);/,
    'doctrine tells yield to the strip, the power rail and the radar');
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

test('flight optics follow the displayed camera and wait for the Adventure encounter', () => {
  const dom = installHudDom();
  const { state, player } = fakeState();
  state.run = { kind: 'adventure' };
  state.player.pointerBond = { awake: false };
  state.camera = { viewKind: 'racing', viewMix: 0 };
  const hud = mountOrreryCluster(dom.hudRoot, state);
  const read = () => {
    hud.update(state, player, false, 1 / 60, false, false);
    return hud.host.getAttribute('data-optic');
  };
  try {
    assert.equal(read(), 'pilot');
    state.player.pointerBond.awake = true;
    assert.equal(read(), 'companion');
    state.camera.viewMix = 0.49;
    assert.equal(read(), 'companion');
    state.camera.viewMix = 0.5;
    assert.equal(read(), 'pilot');
  } finally { hud.dispose(); dom.restore(); }
});

test('the cable gauge keeps its working load and marks the true limit by place, width and word', () => {
  const dom = installHudDom();
  const { state, player } = fakeState();
  state.entities.set(8, { id: 8, mass: 40 });
  state.player.tether = { active: true, targetId: 8, load: .2, tensionEstimate: .5 };
  const hud = mountOrreryCluster(dom.hudRoot, state);
  const at = (selector) => hud.host.querySelector(selector);
  try {
    hud.update(state, player, true, 1 / 60, false, false);
    assert.equal(at('.orr-cluster__notch').hidden, false);
    assert.equal(at('.orr-cluster__notch').style.transform, 'translateX(50%)');
    assert.equal(at('.orr-cluster__payload').classList.contains('is-near-limit'), false);
    state.player.tether.load = 0.95;
    hud.update(state, player, false, 1 / 60, false, false);
    assert.equal(at('.orr-cluster__payload').classList.contains('is-strained'), false,
      'a strong swing at half the rated load does not warn of a break');
    state.player.tether.load = 0.2;

    state.player.tether.tensionEstimate = .9;
    hud.update(state, player, false, 1 / 60, false, false);
    assert.equal(at('.orr-cluster__pulse').style.transform, 'scaleX(0.20)', 'the working load is not restated as danger');
    assert.equal(at('.orr-cluster__notch').style.transform, 'translateX(90%)');
    assert.equal(at('.orr-cluster__pulse').style['--cable'], '0.46', 'the cable thins');
    assert.ok(at('.orr-cluster__payload').classList.contains('is-near-limit'));
    assert.equal(at('.orr-cluster__weight').textContent, 'Strain');

    state.player.tether.active = false;
    hud.update(state, player, false, 1 / 60, false, false);
    assert.equal(at('.orr-cluster__payload').hidden, true, 'letting go takes the gauge away at once');
  } finally { hud.dispose(); dom.restore(); }
});

test('a hit has a side only when it lands across the ship', () => {
  const ship = { pos: { x: 100, z: 50 }, rot: 0 }; // nose along +X
  assert.equal(struckSide(ship, { x: 100, z: 90 }), 1);
  assert.equal(struckSide(ship, { x: 100, z: 10 }), -1);
  assert.equal(struckSide(ship, { x: 140, z: 50 }), 0, 'a hit on the nose has no side');
  assert.equal(struckSide(ship, ship.pos), 0, 'a contact at the centre has no side');
  assert.equal(struckSide(ship, null), 0);
  assert.equal(struckSide({ ...ship, rot: Math.PI }, { x: 100, z: 90 }), -1, 'the side turns with the ship');
});

test('shield loss shows its real value at once while the lost band leaves from the struck side in game time', () => {
  for (const [side, name] of [[1, 'starboard'], [-1, 'port']]) {
    const dom = installHudDom();
    const { state, player } = fakeState();
    player.shield = 60;
    const hud = mountOrreryCluster(dom.hudRoot, state);
    const frame = (dt) => { state.simTime += dt; hud.update(state, player, false, dt || 1 / 60, false, false); };
    const condition = hud.host.querySelector('.orr-visor__integrity');
    const fill = hud.host.querySelector('.sf-integrity__bar-fill--shield');
    const ghost = hud.host.querySelectorAll('.orr-visor__meter-ghost')[1];
    const band = () => {
      const [, from, width] = /translateX\(([\d.]+)%\) scaleX\(([\d.]+)\)/.exec(ghost.style.transform);
      return { from: Number(from), to: Number(from) + Number(width) * 100 };
    };
    try {
      frame(0);
      hud.noteShieldHit(side);
      player.shield = 30;
      frame(1 / 64);
      assert.equal(fill.style.transform, 'translateX(-50%)', 'the value is the value on the same frame');
      assert.deepEqual(band(), { from: 50, to: 100 });
      assert.equal(condition.getAttribute('data-struck'), name);

      frame(.2);
      const moving = band();
      if (side > 0) {
        assert.equal(moving.from, 50);
        assert.ok(moving.to < 95, 'a starboard hit draws the band to port');
      } else {
        assert.ok(Math.abs(moving.to - 100) < .2);
        assert.ok(moving.from > 55, 'a port hit draws the band to starboard');
      }
      for (let i = 0; i < 30; i++) frame(0);
      assert.deepEqual(band(), moving, 'a pause holds the band where it is');

      for (let i = 0; i < 5; i++) frame(.2);
      assert.equal(ghost.style.opacity, '0.00');
      assert.equal(condition.getAttribute('data-struck'), null);

      player.shield = 45;
      frame(1 / 64);
      const seam = hud.host.querySelectorAll('.orr-visor__meter-seam')[1];
      assert.equal(fill.style.transform, 'translateX(-25%)');
      assert.equal(seam.style.opacity, '0.80', 'an actual restoration opens the closing seam');
      for (let i = 0; i < 5; i++) frame(.2);
      assert.equal(seam.style.opacity, '0.00');
    } finally { hud.dispose(); dom.restore(); }
  }
});

test('reduced motion snaps the lost band to the value', () => {
  const dom = installHudDom();
  const { state, player } = fakeState();
  const hud = mountOrreryCluster(dom.hudRoot, state);
  try {
    hud.update(state, player, false, 1 / 60, true, false);
    hud.noteShieldHit(1);
    player.shield = 15;
    state.simTime += 1 / 64;
    hud.update(state, player, false, 1 / 64, true, false);
    assert.equal(hud.host.querySelector('.sf-integrity__bar-fill--shield').style.transform, 'translateX(-75%)');
    assert.equal(hud.host.querySelectorAll('.orr-visor__meter-ghost')[1].style.opacity, '0.00');
    assert.equal(hud.host.querySelector('.orr-visor__integrity').getAttribute('data-struck'), null);
  } finally { hud.dispose(); dom.restore(); }
});

test('awards landing together share one light with their exact sum; a refused pickup and a live warning light nothing', () => {
  const light = createAwardLight();
  const pickup = (receipt, now) => noteAward(light, successfulPickupAmount(receipt), now);
  assert.equal(pickup({ amount: 5, acceptedAmount: 0, rejectedAmount: 5 }, 10), false);
  assert.equal(stepAwardLight(light, 11), -1, 'a full hold accepted nothing');

  pickup({ amount: 5 }, 10);
  pickup({ amount: 9, acceptedAmount: 3 }, 10.0625);
  assert.equal(light.amount, 8);
  assert.equal(stepAwardLight(light, 10.0625), -1, 'the light waits for its neighbours');
  assert.equal(stepAwardLight(light, 10.25), 0);
  const half = stepAwardLight(light, 10.25 + AWARD_TRAVEL_S / 2);
  assert.ok(Math.abs(half - .5) < 1e-6);
  assert.equal(stepAwardLight(light, 10.25 + AWARD_TRAVEL_S / 2), half, 'a pause holds it');
  assert.equal(stepAwardLight(light, 10.25 + AWARD_TRAVEL_S * 1.01), -1);
  assert.equal(light.openedAt, null, 'one light, once');

  for (const warning of [{ tell: true }, { lowHull: true }, { lineNearLimit: true }, { seat: 'danger' },
    { lastHitAt: 19.5, now: 20 }]) {
    pickup({ amount: 5 }, 20);
    assert.equal(stepAwardLight(light, 20.25, { outranked: awardOutranked(warning) }), -1);
    assert.equal(stepAwardLight(light, 20.5), -1, 'it is dropped, not queued for later');
  }
  assert.equal(awardOutranked({ seat: 'feed', lastHitAt: 10, now: 20 }), false);
});

// The live floating layer on the real bus. The ship sits at screen (740, 410); the chip below at (580, 400).
const CHIP_SEAT = { x: -60, z: 40 };
function pickupFloats({ video = {}, accessibility = {}, gameplay = {}, run = { kind: 'adventure' } } = {}) {
  const dom = installHudDom();
  const { state, player } = fakeState({ mode: 'flight', run, settings: { video, accessibility, gameplay } });
  player.pos = { x: 100, z: 50 };
  const bus = createBus();
  const cluster = mountOrreryCluster(dom.hudRoot, state, { bus });
  const floats = createFloatingText({
    state, bus, floatLedger: createFloatLedger(), avoidRects: { get: () => [] },
    helpers: { worldToScreen: (p, out) => Object.assign(out, { x: 640 + p.x, y: 360 + p.z, onScreen: true }) },
  });
  const live = (cls) => dom.doc.getElementById('sf-floattext').children
    .filter((el) => el.style.display === 'block' && el.classList.contains(cls));
  return {
    floats, live,
    lights: () => live('sf-ft--credit-light'),
    words: () => live('sf-ft--credits'),
    scoop(extra = {}) {
      bus.emit('pickup:collected', { pickupId: 51, collectorId: 7, kind: 'credit_chip', amount: 5, pos: CHIP_SEAT, ...extra });
    },
    close() { floats.destroy(); cluster.dispose(); dom.restore(); },
  };
}

// The light's place, size and brightness over its whole life.
function lightFrames(options) {
  const view = pickupFloats(options);
  try {
    view.scoop();
    assert.equal(view.lights().length, 1, 'one pickup, one light');
    const frames = [];
    for (let i = 0; i < 60; i++) {
      view.floats.update(1 / 50);
      const [light] = view.lights();
      if (!light) break;
      const [, x, y, scale] = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\).*scale\(([\d.]+)\)/.exec(light.style.transform);
      frames.push({ x: Number(x), y: Number(y), scale: Number(scale), opacity: Number(light.style.opacity) });
    }
    assert.equal(view.lights().length, 0, 'the light goes out by itself');
    return frames;
  } finally { view.close(); }
}

test('a credit pickup lights its own seat at every quality; reduced motion keeps it still and reduced flash keeps it dim', () => {
  const normal = lightFrames();
  assert.ok(normal.length > 0);
  for (const frame of normal) assert.deepEqual([frame.x, frame.y], [580, 400], 'the light stays where the chip was, not on the ship');
  assert.ok(normal[0].opacity > .9, 'it opens bright');
  assert.ok(normal[0].scale > 1, 'and lands with the shared pop');
  assert.deepEqual(lightFrames({ video: { qualityPreset: 'low', particleQuality: 'low' } }), normal, 'Low shows the same light');

  const still = lightFrames({ video: { motionReduce: true } });
  assert.ok(still[0].opacity > .9, 'reduced motion still lights the seat');
  for (const frame of still) assert.deepEqual([frame.x, frame.y, frame.scale], [580, 400, 1], 'nothing travels or pops');

  const calm = lightFrames({ accessibility: { flashReduce: true } });
  assert.ok(calm.length > normal.length, 'the calm light holds longer instead of peaking');
  assert.ok(calm.every((frame) => frame.opacity <= .5 && frame.scale === 1));
  assert.ok(calm.slice(0, 20).every((frame) => frame.opacity === .5), 'one even level, no sweep');
  for (let i = 1; i < calm.length; i++) assert.ok(calm[i].opacity <= calm[i - 1].opacity, 'it only ever fades');
});

test('reduced motion holds the desktop world receipt beside its pickup', () => {
  const view = pickupFloats({ video: { motionReduce: true } });
  try {
    view.scoop();
    view.floats.update(.02);
    const [word] = view.words();
    assert.equal(word.querySelector('.sf-ft-text').textContent, '+5 cr');
    const seat = word.style.transform;
    assert.ok(word.classList.contains('sf-ft--world-receipt'));
    assert.match(seat, /^translate3d\(630\.5px,355px,0\)/);
    for (let i = 0; i < 10; i++) view.floats.update(.05);
    assert.equal(word.style.transform, seat);
  } finally { view.close(); }
});

test('only credits this pilot really banked light a seat, and a scooped pile shares one light', () => {
  for (const [why, options, payload] of [
    ['a refused pickup', {}, { acceptedAmount: 0, rejectedAmount: 5 }],
    ['another ship collecting', {}, { collectorId: 8 }],
    ['a Swarm scrap chip, whose receipt is the confirmed award', { run: { kind: 'survival', ruleset: 'swarm', phase: 'active' } }, {}],
  ]) {
    const view = pickupFloats(options);
    try {
      view.scoop(payload);
      view.floats.update(.02);
      assert.equal(view.lights().length, 0, `${why} adds no light`);
      assert.equal(view.words().length, 0, `${why} claims no money`);
    } finally { view.close(); }
  }

  const pile = pickupFloats();
  try {
    pile.scoop();
    pile.scoop({ pickupId: 52, amount: 7 });
    assert.equal(pile.lights().length, 1, 'one spot, one light');
    assert.equal(pile.words().length, 1, 'and one total');
    assert.match(pile.words()[0].querySelector('.sf-ft-text').textContent, /12/);
    pile.scoop({ pickupId: 53, pos: { x: 260, z: -120 } });
    assert.equal(pile.lights().length, 2, 'a chip elsewhere lights its own seat');
  } finally { pile.close(); }

  const quiet = pickupFloats({ gameplay: { damageNumbers: false } });
  try {
    quiet.scoop();
    assert.equal(quiet.lights().length, 1, 'the light does not depend on the floating-number setting');
    assert.equal(quiet.words().length, 1, 'earned desktop receipts survive damage numbers off');
  } finally { quiet.close(); }
});

test('a shield trail, a credit light and the telekinesis lesson never rewrite or move the flight counters', () => {
  resetSwarmTeachingSession();
  const dom = installHudDom({ countWrites: true });
  const { state, player } = fakeState({ mode: 'flight', run: { kind: 'adventure' },
    settings: { video: {}, accessibility: {}, gameplay: {}, controls: { bindings: null } } });
  player.pos = { x: 0, z: 0 };
  player.shield = 48;
  const bus = createBus();
  const hud = mountOrreryCluster(dom.hudRoot, state, { bus });
  const floats = createFloatingText({
    state, bus, floatLedger: createFloatLedger(), avoidRects: { get: () => [] },
    helpers: { worldToScreen: (p, out) => Object.assign(out, { x: 640 + p.x, y: 360 + p.z, onScreen: true }) },
  });
  installSwarmTeaching({ bus, state, ttlMs: 60_000 });
  const frame = (dt) => { state.simTime += dt; hud.update(state, player, false, dt, false, false); floats.update(dt); };
  const inCluster = () => dom.writes.filter((write) => hud.host.contains(write.el));
  try {
    frame(1 / 64);
    frame(1 / 64);
    dom.resetWrites();
    bus.emit('pickup:collected', { pickupId: 51, collectorId: 7, kind: 'credit_chip', amount: 5, pos: CHIP_SEAT });
    bus.emit('hud:firstUse', { verbId: 'firstHostileBox', text: 'Hold to box targets.', entityId: 9 });
    assert.equal(visibleTeachingCardId(), 'firstuse:firstHostileBox');
    for (let i = 0; i < 4; i++) frame(.05);
    assert.ok(dom.writes.length > 0, 'the light and the lesson did draw');
    assert.deepEqual(inCluster().map((write) => `${write.kind}:${write.detail}`), [], 'neither touches the instrument');

    player.shield = 30;
    frame(1 / 64); // the real value lands here; only its trail moves from now on
    dom.resetWrites();
    for (let i = 0; i < 10; i++) frame(.05);
    const trail = inCluster();
    assert.ok(trail.some((write) => write.el.classList?.contains('orr-visor__meter-ghost')), 'the lost band is moving');
    assert.deepEqual(trail.filter((write) => /text|innerHTML|structure|hidden/i.test(write.kind)).map((write) => write.kind), [],
      'no counter is rewritten by its own trail');
    assert.deepEqual(trail.filter((write) => /style|class/i.test(write.kind) && write.el.textContent !== '')
      .map((write) => `${write.kind}:${write.detail}`), [], 'no element that carries text is restyled');
  } finally {
    releaseSwarmTeaching();
    resetSwarmTeachingSession();
    floats.destroy();
    hud.dispose();
    dom.restore();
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
