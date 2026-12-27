import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { FLIGHT_POWER_COPY, readRailModel } from '../src/ui/powerRail.js';
import { bootRealPath, writeRealPathInput } from '../scripts/lib/bench/realPath.mjs';
import { installDom } from './helpers/hud-fake-dom.mjs';
import { MobileGestures } from '../src/systems/mobile/model.js';
import { mountMobileView } from '../src/systems/mobile/view.js';
import { fields } from '../src/systems/fields.js';
import {
  consumePowerCaption,
  createCooldownTracker,
  isFirstSwarmRunOnProfile,
  POWER_CAPTION_LIMIT,
  readOrdnanceModel,
  mountOrreryCluster,
} from '../src/ui/orrery/hudAdapter.js';
import { arsenalIcon } from '../src/ui/orrery/arsenalGlyphs.js';
import { LINE } from '../src/ui/orrery/insignia.js';
import { resolveHudAttention } from '../src/ui/hudAttention.js';
import { hasNearbyClaimableOrOwnedBody } from '../src/ui/fieldBuild/fieldBuildMode.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createPilotProgress, createRunState } from '../src/core/runState.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { addCargo } from '../src/systems/cargo.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { loadCrucibleMeta, saveCrucibleMeta, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';
import { core } from '../src/core/coreSystem.js';
import { bombs } from '../src/systems/bombs.js';
import { economy } from '../src/systems/economy.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { onboarding } from '../src/systems/onboarding.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { tickSelection } from '../src/combat/targetSelect.js';
import { setPromptDevice } from '../src/ui/bindings.js';
import {
  installSwarmTeaching, liveTeachingCardIds, releaseSwarmTeaching, resetSwarmTeachingSession, visibleTeachingCardId,
} from '../src/ui/swarmTeaching.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { MAIN_TO_SIM_BUS_EVENTS, KNOWN_UNFORWARDED_BUS_EVENTS as KNOWN_UNFORWARDED } from '../src/core/mainToSimEventSurface.js';

const FORBIDDEN_FLIGHT_WORDS = /\b(Well|Repulsor|Seed|Field|Cone|Rig|Gyre|Massline|Mass Seed)\b/i;

function baseState(extra = {}) {
  const player = {
    id: 1, type: 'ship', team: 1, alive: true,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
    hull: 100, hullMax: 100, shield: 100, shieldMax: 100,
    cap: 80, capMax: 100,
    data: { defId: 'ship_kestrel', weapons: [{ range: 900 }] },
  };
  return {
    mode: 'flight',
    simTime: 240,
    playerId: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    fields: { active: [], cooldowns: {} },
    massSeed: { phase: 'idle' },
    player: {
      cargo: { items: { cmdty_impulse_charge: 4 } },
      massSeed: { cooldownUntil: 0 },
      hints: {},
    },
    bombs: { selectedId: 'bomb_frag', rack: { sockets: 2, cells: [{ id: 'bomb_frag', count: 4 }] }, cooldowns: {} },
    onboarding: { startedAt: 0 },
    ...extra,
  };
}

test('HUD-POWER-BAR: six tiles share one plain-word grammar with no forbidden jargon', () => {
  const bindings = { pull: ['Digit1'], shove: ['Digit2'], pin: ['Digit3'], bomb: ['Digit4'], rig: ['Digit5'], tether: ['KeyF'] };
  const state = baseState();
  const ord = readOrdnanceModel(state, createCooldownTracker(), bindings);
  assert.deepEqual(
    ['1', '2', '3', '4', '5', '6'].map((id) => [ord[id].key, ord[id].label]),
    // The Rope is F alone: right mouse is telekinesis (owner verb list: rope, telekinesis, target).
    [['1', 'Pull'], ['2', 'Shove'], ['3', 'Pin'], ['4', 'Bomb'], ['5', 'Plow'], ['F', 'Rope']],
  );
  for (const id of ['1', '2', '3', '4', '5', '6']) {
    const copy = FLIGHT_POWER_COPY[Number(id)];
    assert.ok(ord[id].briefTip.includes(copy.caption), `slot ${id} briefTip carries canonical one-line caption`);
    assert.doesNotMatch(ord[id].label, FORBIDDEN_FLIGHT_WORDS, `slot ${id} label avoids forbidden jargon`);
    assert.doesNotMatch(ord[id].briefTip, FORBIDDEN_FLIGHT_WORDS, `slot ${id} briefTip avoids forbidden jargon`);
    assert.doesNotMatch(ord[id].tip, FORBIDDEN_FLIGHT_WORDS, `slot ${id} tip avoids forbidden jargon`);
  }
  assert.equal(ord['4'].count, 4, 'Bomb carries numeric stock count for ×4 badge');
});

test('the live cluster groups three readings beside the ratchet and marks only the ready Rope at rest', () => {
  const dom = installDom();
  const st = baseState();
  const hud = mountOrreryCluster(dom.hudRoot, st);
  try {
    const player = st.entities.get(st.playerId);
    const current = () => Array.from(hud.host.querySelectorAll('.is-current'), el => el.getAttribute('data-slot'));
    hud.update(st, player, true, 1 / 60, true, true);
    assert.deepEqual(current(), ['6'], 'one ready Rope is marked at rest');
    const group = hud.host.querySelector('.sf-integrity__compact-readouts');
    // Wave B + heat-display follow-up: the heat reading is retired (player heat deleted) —
    // hull and shield are the two compact readings now, no heat meter beside them.
    for (const selector of ['.sf-integrity__hull-readout', '.sf-integrity__shield-readout']) {
      assert.equal(group.querySelectorAll(selector).length, 1, selector);
    }
    assert.equal(group.querySelectorAll('[data-meter="heat"]').length, 0, 'no heat meter remains');
    assert.ok(hud.host.querySelector('.orr-ratchet__tooth'));
    assert.equal(group.querySelectorAll('.orr-visor__meter').length, 2);
  } finally {
    hud.dispose();
    dom.restore();
  }
});

function freshSwarm(t) {
  const data = new Map();
  useCrucibleMetaStorage({ getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) });
  t.after(() => useCrucibleMetaStorage(null));
  assert.ok(saveCrucibleMeta(loadCrucibleMeta()));
  return { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 47 }),
    phase: 'active', wave: 1, pilot: createPilotProgress() };
}

function swarmBar(t) {
  const dom = installDom();
  t.after(() => dom.restore());
  const state = createGameState(47);
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: { get: () => null }, timeEffects: createTimeEffects(state) };
  state.mode = 'flight';
  state.run = freshSwarm(t);
  state.input.actions = {};
  Object.create(core).init(ctx);
  const player = helpers.spawnEntity({ type: 'ship', team: 0, mass: 32, radius: 6,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 1000, hullMax: 1000, data: { defId: 'ship_kestrel' } });
  state.playerId = player.id;
  Object.create(economy).init(ctx);
  assert.equal(addCargo(state, 'cmdty_impulse_charge', 4), 4);
  const [session, rounds, charges, tk] = [runSession, survivalRun, impulseCharges, telekinesis].map(proto => {
    const sys = Object.create(proto);
    sys.init(ctx);
    return sys;
  });
  const hud = mountOrreryCluster(dom.hudRoot, state, { bus });
  t.after(() => {
    hud.dispose();
    for (const sys of [session, rounds, charges, tk]) sys.destroy();
  });
  const slots = () => {
    hud.update(state, player, false, 1 / 60, true, true);
    return [1, 2, 3, 4, 5, 6, 9].filter(id => hud.host.querySelector(`[data-slot="${id}"]`));
  };
  return { state, bus, player, session, rounds, charges, tk, hud, slots };
}

test('the first Bomb works before its slot exists and returns on the next run', t => {
  const { state, bus, charges, slots } = swarmBar(t);
  assert.deepEqual(slots(), [6]);
  state.input.actions.chargeThrow = true;
  charges.update(1 / 60, state);
  assert.equal(state.player.cargo.items.cmdty_impulse_charge, 3);
  assert.deepEqual(slots(), [4, 6]);
  assert.deepEqual(loadCrucibleMeta().toolsSeen, { bomb: 1 });
  bus.emit('run:started', { kind: 'survival', phase: 'loadout' });
  assert.deepEqual(slots(), [4, 6]);
});

test('entering a box early reveals Telekinesis without waiting for a cast', t => {
  const { state, tk, slots } = swarmBar(t);
  assert.deepEqual(slots(), [6]);
  state.input.telekinesisEdges = [{ kind: 'right', pressed: true, x: 80, z: -40 }];
  primeCoreRows(state);
  tk.update(1 / 60, state);
  assert.deepEqual(slots(), [6, 9]);
  assert.deepEqual(loadCrucibleMeta().toolsSeen, { tk: 1 });
});

test('the actual round start reveals the next slot, not the incoming round number', t => {
  const { state, rounds, player, hud, slots } = swarmBar(t);
  assert.deepEqual(slots(), [6]);
  for (const [wave, expected] of [[2, [6, 9]], [3, [2, 6, 9]], [4, [1, 2, 6, 9]],
    [5, [1, 2, 6, 9]], [6, [1, 2, 4, 6, 9]], [7, [1, 2, 3, 4, 6, 9]], [8, [1, 2, 3, 4, 5, 6, 9]]]) {
    const before = slots();
    state.run.phase = 'wave_intro';
    state.run.wave = wave;
    hud.updateSlow(state, player);
    assert.deepEqual(slots(), before);
    rounds._requestTransition('wave_intro', 'active', 'wave_start');
    assert.equal(state.run.phase, 'active');
    assert.deepEqual(slots(), expected);
  }
  assert.deepEqual(loadCrucibleMeta().toolsSeen, { tk: 1, shove: 1, pull: 1, bomb: 1, pin: 1, plow: 1 });
});

test('taking Implode brings Pull to the bar immediately', t => {
  const { state, session, slots } = swarmBar(t);
  const pilot = state.run.pilot;
  pilot.points.conjurer = 1;
  pilot.banked = 1;
  pilot.offer = { cards: ['conjurer_implode'], rerolls: 0 };
  assert.deepEqual(slots(), [6]);
  assert.ok(session.choosePilotCard(state, 0));
  assert.deepEqual(slots(), [1, 6]);
  assert.deepEqual(loadCrucibleMeta().toolsSeen, { pull: 1 });
});

test('practice, daily, ghost and weekly runs show the full bar without teaching it', t => {
  const { state, slots } = swarmBar(t);
  const ordinary = state.run;
  for (const extra of [{ practice: true }, { telemetry: { dailyDateKey: '20261221' } },
    { telemetry: { ghostHash: 0 } }, { arenaMutators: ['weekly'] }]) {
    state.run = { ...ordinary, ...extra };
    assert.deepEqual(slots(), [1, 2, 3, 4, 5, 6, 9]);
    state.run = ordinary;
    assert.deepEqual(slots(), [6]);
  }
});

test('phone flight binds the active power to the actual touch controls (touch heat row retired with player heat)', t => {
  const dom = installDom();
  const state = baseState({ input: { promptDevice: 'touch', actions: {} } });
  const player = state.entities.get(state.playerId);
  const config = {};
  Object.assign(window, {
    innerWidth: 750, innerHeight: 340, requestAnimationFrame, cancelAnimationFrame, performance,
    MutationObserver: class { observe() {} disconnect() {} },
  });
  document.documentElement.dataset.sfMobile = '1';
  const taps = [];
  let view, hud;
  try {
    view = mountMobileView({ state, model: new MobileGestures(), config: () => config,
      activate(power) { taps.push(power.id); }, reset() {}, saveConfig(key, value) { config[key] = value; } });
    hud = mountOrreryCluster(dom.hudRoot, state);
    const shove = view.root.querySelector('.mf-power[data-power="shove"]');
    const tk = view.root.querySelector('.mf-power[data-power="telekinesis"]');
    const update = () => hud.update(state, player, true, 1 / 60, true, true);
    update();
    assert.ok(view.root.querySelector('.mf-tether').classList.contains('is-current'));
    assert.equal(shove.getAttribute('data-readiness'), 'Ready');
    assert.equal(view.root.querySelector('[data-k="heat"]'), null, 'no touch heat row: player heat is deleted (Wave B)');
    state.fields.cooldowns.repulsor = state.simTime + 2;
    state.fields.coneActive = true;
    update();
    assert.equal(view.root.querySelectorAll('.is-current').length, 1);
    assert.equal(view.root.querySelector('.is-current').dataset.power, 'rig');
    assert.equal(shove.getAttribute('data-readiness'), '2s');
    state.run = freshSwarm(t);
    update();
    assert.equal(shove.hidden, true);
    assert.equal(tk.hidden, true);
    state.run.wave = 2;
    update();
    assert.equal(tk.hidden, false);
    assert.equal(tk.getAttribute('data-readiness'), 'Ready');
    assert.equal(shove.hidden, true);
    for (const click of tk._listeners.get('click')) click();
    assert.deepEqual(taps, ['telekinesis']);
    state.player.telekinesis = { readyAt: state.simTime + 2 };
    state.run.wave = 3;
    update();
    assert.equal(tk.getAttribute('data-readiness'), '2s');
    assert.equal(shove.hidden, false);
    hud.dispose();
    hud = null;
    assert.equal(view.root.querySelector('[data-k="heat"]'), null);
    assert.equal(shove.getAttribute('data-readiness'), null);
  } finally {
    hud?.dispose();
    view?.destroy();
    dom.restore();
  }
});

test('a loaded Plow takes the active mark and counts the rocks it actually gathered', { timeout: 180_000 }, async () => {
  const bindings = { pull: ['Digit1'], shove: ['Digit2'], pin: ['Digit3'], bomb: ['Digit4'], rig: ['Digit5'], tether: ['KeyF'] };

  // Loaded Plow: the tile must count the rocks the REAL Plow is holding. Switch the Plow on
  // through the fields system and fly through a seeded rock field (setup from
  // test/plow-capture.test.mjs); writing a held array or a count by hand proves nothing.
  const host = await bootRealPath({
    seed: 4242,
    systems: ['actions', 'flightV3', 'collisionConsequences', fields, 'physics'],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: 0, z: 0 }, isPlayer: true }],
  });
  let dom, hud;
  try {
    const st = host.state;
    const player = st.entities.get(st.playerId);
    let s = 4242;
    const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 40; i++) {
      host.spawnObstacle({ pos: { x: 160 + rnd() * 700, z: (rnd() - 0.5) * 260 }, radius: 9 + rnd() * 9, mass: 20 + rnd() * 60, dynamic: true });
    }
    host.step(2);
    st.input.actions.toggleClearingCone = true;
    host.step(240, { before: () => writeRealPathInput(st, { moveZ: 1 }) });
    const plowHeld = st.fields?.plow?.held?.length || 0;
    assert.ok(plowHeld > 0, `the real Plow gathered rocks (held ${plowHeld})`);
    const loaded = readOrdnanceModel(st, createCooldownTracker(), bindings);
    assert.equal(loaded['5'].label, 'Launch', 'Loaded Plow reads Launch');
    assert.equal(loaded['5'].plowCount, plowHeld, 'Loaded Plow carries the rocks the sim is holding');
    assert.equal(loaded['5'].running, true, 'Active Plow carries active ring');
    dom = installDom();
    hud = mountOrreryCluster(dom.hudRoot, st);
    const current = () => Array.from(hud.host.querySelectorAll('.is-current'), el => el.getAttribute('data-slot'));
    hud.updateSlow(st, player);
    hud.update(st, player, false, 1 / 60, true, true);
    assert.deepEqual(current(), ['5']);
    const plow = hud.host.querySelector('[data-slot="5"]');
    assert.equal(plow.getAttribute('aria-pressed'), 'true');
    assert.equal(plow.querySelector('.orr-cluster__keyword').textContent, 'Launch');
    assert.match(plow.querySelector('.orr-cluster__count').textContent, new RegExp(String(plowHeld)));
  } finally {
    hud?.dispose();
    dom?.restore();
    host.dispose();
  }
});

test('a held Line wins over simultaneous effects until release and cooldown expires in place', () => {
  const bindings = { pull: ['Digit1'], shove: ['Digit2'], pin: ['Digit3'], bomb: ['Digit4'], rig: ['Digit5'], tether: ['KeyF'] };
  const state = baseState({
    simTime: 100,
    fields: {
      active: [{ kind: 'well', tag: 'player', expireAt: 105 }],
      cooldowns: { repulsor: 104.2 },
    },
    massSeed: { phase: 'active', expireAt: 112 },
    player: {
      cargo: { items: { cmdty_impulse_charge: 4 } },
      massSeed: { cooldownUntil: 0 },
      armedChargeCount: 1,
      tether: { active: true, targetId: 9, load: .94, tensionEstimate: .94 },
    },
  });
  const ord = readOrdnanceModel(state, createCooldownTracker(), bindings);
  assert.equal(ord['1'].running, true, 'Pull running ring lights while well is active');
  assert.equal(ord['2'].state, 'cooldown', 'Shove enters cooldown');
  assert.equal(ord['2'].cooldownSec, 5, 'Shove cooldown displays whole seconds ceiling');
  assert.equal(ord['3'].running, true, 'Pin running ring lights while Pin is active');
  assert.equal(ord['4'].label, 'Detonate', 'Armed charge flips Bomb tile label to Detonate');
  assert.equal(ord['4'].detonate, true, 'Armed charge sets pulsing detonate state');
  assert.equal(ord['4'].count, 4, 'Armed charge keeps stock count visible');
  assert.equal(ord['6'].running, true, 'Active Line carries active ring');

  const deck = installDom();
  const mounted = mountOrreryCluster(deck.hudRoot, state);
  try {
    const player = state.entities.get(state.playerId);
    state.input = { promptDevice: 'kbm', actions: { massline: { held: true } } };
    mounted.update(state, player, true, 1 / 60, true, true);
    const root = mounted.host;
    const shove = root.querySelector('[data-slot="2"]');
    assert.equal(shove.querySelector('.orr-cluster__cdnum').textContent, '5s');
    assert.equal(root.querySelector('.orr-cluster__weight').textContent, 'Strain');
    assert.equal(root.querySelectorAll('.is-current').length, 1);
    assert.equal(root.querySelector('.is-current').getAttribute('data-slot'), '6');
    assert.match(root.querySelector('.is-current').getAttribute('aria-label'), /^Held/);
    state.input.actions.massline.held = false;
    mounted.update(state, player, false, 1 / 60, true, true);
    assert.equal(root.querySelector('.is-current').getAttribute('data-slot'), '4', 'detonate takes priority on release');
    state.simTime += 5;
    mounted.updateSlow(state, player);
    mounted.update(state, player, false, 1 / 60, true, true);
    assert.equal(shove.querySelector('.orr-cluster__cdnum').textContent, '');
    assert.ok(shove.classList.contains('is-ready'));
  } finally {
    mounted.dispose();
    deck.restore();
  }
});

// The mounted bar on the real bus, with the Shove socket's accent animations recorded.
function shoveBar({ motionReduced = false, flashReduced = false } = {}) {
  const dom = installDom();
  const state = baseState();
  const player = state.entities.get(state.playerId);
  const bus = createBus();
  const hud = mountOrreryCluster(dom.hudRoot, state, { bus });
  const frame = (dt = 0) => {
    state.simTime += dt;
    hud.update(state, player, false, dt, motionReduced, flashReduced);
  };
  frame();
  const shove = hud.host.querySelector('[data-slot="2"]');
  const accents = [];
  shove.querySelector('.orr-cluster__shine').animate = (_frames, { pseudoElement }) => {
    const accent = { pseudoElement, cancelled: false, cancel() { this.cancelled = true; } };
    accents.push(accent);
    return accent;
  };
  const answer = (result, accepted) => bus.emit('presentation:powerOutcome',
    { ownerId: state.playerId, power: 'shove', result, accepted });
  return {
    state, player, hud, shove, accents, frame, answer,
    spend(seconds) {
      state.fields.cooldowns.repulsor = state.simTime + seconds;
      answer('hit', true);
      frame();
    },
    slow() { hud.updateSlow(state, player); },
    close() { hud.dispose(); dom.restore(); },
  };
}

test('a spent power counts its teeth from the real cooldown, reads ready on the frame it ends and seats the last tooth once', () => {
  const bar = shoveBar();
  try {
    assert.ok(bar.shove.classList.contains('is-ready'));
    bar.spend(.5);
    assert.ok(bar.shove.classList.contains('is-cooldown'), 'the spend shows on its own frame');
    const wipe = bar.shove.querySelector('.orr-cluster__cdwipe');
    assert.equal(wipe.style['--cd-tooth'], '0.0000');
    bar.frame(.25);
    bar.slow();
    bar.frame();
    assert.equal(wipe.style['--cd-tooth'], '0.5000', 'half the cooldown has earned six of twelve teeth');
    assert.equal(bar.accents.length, 0);

    bar.frame(.25);
    assert.ok(bar.shove.classList.contains('is-ready'), 'no slow pass is needed to show the power is back');
    assert.deepEqual(bar.accents.map(a => a.pseudoElement), ['::after', '::before']);
    for (let i = 0; i < 8; i++) { bar.frame(.1); bar.slow(); }
    assert.equal(bar.accents.length, 2, 'a ready power stays still');

    bar.spend(.5);
    assert.ok(bar.accents.every(a => a.cancelled), 'spending it again takes the accent off at once');
  } finally { bar.close(); }
});

test('a restored save finds a ready power ready, without an accent', () => {
  const bar = shoveBar();
  try {
    bar.spend(4);
    bar.frame(100);
    assert.ok(bar.shove.classList.contains('is-ready'));
    bar.frame(.1);
    assert.equal(bar.accents.length, 0);
  } finally { bar.close(); }
});

test('reduced motion drops the ready accent and reduced flash drops only its sweep', () => {
  for (const [options, expected] of [
    [{ motionReduced: true }, []],
    [{ flashReduced: true }, ['::after']],
  ]) {
    const bar = shoveBar(options);
    try {
      bar.spend(.2);
      bar.frame(.2);
      bar.frame(.1);
      assert.ok(bar.shove.classList.contains('is-ready'), 'the actual state changes either way');
      assert.deepEqual(bar.accents.map(a => a.pseudoElement), expected);
    } finally { bar.close(); }
  }
});

test('a refused power opens its notch for a moment of game time; a miss does not', () => {
  const bar = shoveBar();
  try {
    bar.answer('miss', false);
    bar.frame();
    assert.equal(bar.shove.classList.contains('is-refused'), false, 'a miss was a real attempt');
    bar.answer('immune', false);
    bar.frame();
    assert.ok(bar.shove.classList.contains('is-refused'));
    assert.match(bar.hud.host.querySelector('.orr-visor__caption').textContent, /Immune/, 'the reason is in words');
    for (let i = 0; i < 20; i++) bar.frame(0);
    assert.ok(bar.shove.classList.contains('is-refused'), 'a pause holds it');
    for (let i = 0; i < 4; i++) bar.frame(.25);
    assert.equal(bar.shove.classList.contains('is-refused'), false);
    assert.equal(bar.accents.length, 0, 'a refusal never plays the ready accent');
  } finally { bar.close(); }
});

// A fresh Adventure flight: a pilot who owns Telekinesis, one hostile in reach, no hint taught yet.
function telekinesisFlight(seed = 1) {
  const state = baseState({
    meta: { seed },
    tick: 0,
    run: { kind: 'adventure' },
    onboarding: undefined,
    player: {
      cargo: { items: {} }, massSeed: { cooldownUntil: 0 }, hints: {},
      targetId: null, targetKind: null, pilot: { nodes: ['conjurer_telekinesis'] },
    },
    input: { actions: {}, selectEdges: [], aimWorld: { x: 120, z: 0 } },
    settings: { controls: { bindings: null }, gameplay: {} },
    ui: { screenStack: [] },
  });
  const enemy = { id: 9, type: 'ship', team: 3, alive: true, pos: { x: 120, y: 0, z: 0 }, data: { ai: { huntPlayer: true } } };
  state.entities.set(9, enemy);
  state.entityList.push(enemy);
  state.entityIndex = { shipLike: state.entityList, ships: state.entityList, projectiles: [], wrecks: [] };
  for (const e of state.entityList) {
    Object.assign(e, {
      occupantGeneration: e.id, collides: true, mass: 16, hull: 100, radius: 12, vel: { x: 0, y: 0, z: 0 },
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 40, shape: 'ball', material: 'ship' },
    });
  }
  return state;
}

// One box around the hostile and one throw, through the real telekinesis system.
function throwHostile(state, bus, afterEdge = () => {}) {
  const system = Object.create(telekinesis);
  system.init({ state, bus, helpers: {}, registry: null, timeEffects: createTimeEffects(state) });
  for (const [kind, pressed, x, z] of [
    ['right', true, 80, -40], ['right', false, 160, 40], ['left', true, 0, 0], ['left', false, 100, 0],
  ]) {
    state.tick += 1;
    state.simTime += 1 / 60;
    state.input.telekinesisEdges = [{ kind, pressed, x, z }];
    primeCoreRows(state);
    system.update(1 / 60, state);
    afterEdge();
  }
  state.input.telekinesisEdges = [];
  assert.deepEqual(state.player.telekinesis.lastCast.ids, [9], 'the real cast threw the hostile');
  return system;
}

// One page session on one bus. Every new game gets a fresh document, state and hint bag, as uiRoot gives it.
function lessonSession() {
  resetSwarmTeachingSession();
  setPromptDevice('kbm');
  const bus = createBus();
  const taught = [];
  bus.on('hud:firstUse', (p) => taught.push(p.verbId));
  const offers = [];
  bus.on('hud:firstUse', (p) => { if (p.verbId === 'firstHostileBox') offers.push(p); });
  const shownEvents = [];
  bus.on('swarm:teachShown', (p) => shownEvents.push(p));
  let dom = null;
  let saves = 0;
  let returning = null;
  const mount = (state) => {
    dom?.restore();
    dom = installDom();
    installSwarmTeaching({ bus, state, ttlMs: 60_000 });
  };
  return {
    bus,
    taught,
    offers,
    shownEvents,
    mount,
    cards: () => Array.from(dom.doc.getElementById('sf-teach-lane')?.querySelectorAll('.sf-teach') || []),
    /** Fly a new game up to the moment onboarding teaches the first hostile box. */
    newGame({ seed = ++saves, tick = 0 } = {}) {
      const state = telekinesisFlight(seed);
      state.tick = tick;
      taught.length = 0;
      mount(state);
      returning?.destroy();
      // The real init, as the sim host runs it: the lesson-shown stamp subscription must be live
      // when the card seats, or the persisted shown flag would never be proved by this harness.
      returning = Object.create(onboarding);
      returning.init({ state, bus, helpers: {}, registry: null });
      returning.update(0.2, state);
      state.input.selectEdges = [{ kind: 'tab', x: 120, z: 0 }];
      tickSelection(state);
      returning.update(0.2, state);
      returning.update(0.2, state);
      assert.equal(taught.filter((id) => id === 'firstHostileBox').length, 1, 'onboarding offered the lesson once');
      return state;
    },
    /** Continue a save: its seed and hints (with any token onboarding minted) in a rebuilt world, the load receipt, then a hostile locked. */
    continueSave(saved) {
      const state = telekinesisFlight(saved.meta.seed);
      state.player.hints = JSON.parse(JSON.stringify(saved.player.hints));
      mount(state);
      returning?.destroy();
      returning = Object.create(onboarding);
      returning.init({ state, bus, helpers: {}, registry: null });
      bus.emit('save:loaded', { slot: 'auto' });
      returning.update(0.2, state);
      assert.deepEqual(liveTeachingCardIds(), [], 'nothing is taught before a hostile is locked again');
      state.input.selectEdges = [{ kind: 'tab', x: 120, z: 0 }];
      tickSelection(state);
      for (let i = 0; i < 3; i++) returning.update(0.2, state);
      return state;
    },
    close() {
      returning?.destroy();
      releaseSwarmTeaching();
      resetSwarmTeachingSession();
      dom?.restore();
      setPromptDevice('kbm');
    },
  };
}

test('the first telekinesis lesson shows once, survives a HUD remount as one card, clears on the real throw and never returns', () => {
  const session = lessonSession();
  let system;
  try {
    const state = session.newGame();
    assert.equal(visibleTeachingCardId(), 'firstuse:firstHostileBox');
    session.mount(state);
    const [card, ...extra] = session.cards();
    assert.equal(extra.length, 0, 'a remount carries the one card and adds none');
    assert.equal(card.querySelector('.sf-teach__kicker').textContent, 'TELEKINESIS');
    assert.equal(card.querySelector('.sf-teach__line').textContent, 'Right-drag around enemies');

    system = throwHostile(state, session.bus);
    assert.deepEqual(liveTeachingCardIds(), [], 'the throw it taught takes it off');

    session.newGame();
    assert.deepEqual(liveTeachingCardIds(), [], 'a second new game does not teach it again');
  } finally { system?.destroy(); session.close(); }
});

test('a telekinesis lesson that was read but never used stays taught; one that never reached the glass is still owed', () => {
  const session = lessonSession();
  try {
    session.newGame();
    assert.equal(visibleTeachingCardId(), 'firstuse:firstHostileBox');
    session.bus.emit('game:exitToMenu');
    session.newGame();
    assert.deepEqual(liveTeachingCardIds(), [], 'it was on the glass once');
  } finally { session.close(); }

  const queued = lessonSession();
  try {
    const state = telekinesisFlight();
    queued.mount(state);
    queued.bus.emit('hud:firstUse', { verbId: 'cargo', text: 'Your hold is on the left.' });
    queued.newGame();
    assert.equal(visibleTeachingCardId(), 'firstuse:cargo', 'the earlier card keeps the seat');
    assert.ok(liveTeachingCardIds().includes('firstuse:firstHostileBox'), 'the lesson waits its turn');
    queued.bus.emit('game:exitToMenu');
    assert.deepEqual(liveTeachingCardIds(), []);
    queued.newGame();
    assert.equal(visibleTeachingCardId(), 'firstuse:firstHostileBox', 'an unseen lesson is taught in the next game');
  } finally { queued.close(); }
});

test('a telekinesis lesson still queued when the run ends is taught on Continue of that save, then never again', () => {
  const session = lessonSession();
  const lesson = 'firstuse:firstHostileBox';
  try {
    session.mount(telekinesisFlight());
    session.bus.emit('hud:firstUse', { verbId: 'cargo', text: 'An earlier card.' });
    const saved = session.newGame();
    assert.equal(visibleTeachingCardId(), 'firstuse:cargo');
    assert.ok(liveTeachingCardIds().includes(lesson), 'the lesson is waiting behind it');
    session.bus.emit('game:exitToMenu');
    assert.deepEqual(liveTeachingCardIds(), []);
    assert.equal(saved.player.hints.firstHostileBox, true, 'the save already counts the lesson as offered');
    assert.equal(saved.player.hints.firstHostileBoxShown, undefined, 'queued is not shown');

    const state = session.continueSave(saved);
    assert.equal(visibleTeachingCardId(), lesson);
    assert.equal(session.cards().length, 1);
    assert.equal(state.player.hints.firstHostileBoxShown, true, 'the seat stamped the save');
    session.bus.emit('game:exitToMenu');
    const offersBefore = session.offers.length;
    session.continueSave(state);
    assert.equal(session.offers.length, offersBefore, 'onboarding does not offer a shown lesson again');
    assert.deepEqual(liveTeachingCardIds(), [], 'once seen it stays taught');
  } finally { session.close(); }
});

test('Continue never repeats a telekinesis lesson the pilot saw, even after a relaunch or while another save is owed one', () => {
  const session = lessonSession();
  try {
    const shown = session.newGame();
    assert.equal(visibleTeachingCardId(), 'firstuse:firstHostileBox');
    session.bus.emit('game:exitToMenu');
    session.continueSave(shown);
    assert.deepEqual(liveTeachingCardIds(), []);

    resetSwarmTeachingSession(); // a relaunch forgets the page session
    session.continueSave(shown);
    assert.deepEqual(liveTeachingCardIds(), [], 'a relaunch does not bring it back');

    session.bus.emit('hud:firstUse', { verbId: 'cargo', text: 'An earlier card.' });
    const owed = session.newGame();
    assert.equal(visibleTeachingCardId(), 'firstuse:cargo');
    session.bus.emit('game:exitToMenu');
    session.continueSave(shown);
    assert.deepEqual(liveTeachingCardIds(), [], 'the debt belongs to the other save');
    session.bus.emit('game:exitToMenu');
    session.continueSave(owed);
    assert.equal(visibleTeachingCardId(), 'firstuse:firstHostileBox');
  } finally { session.close(); }
});

test('two saves typed with the same universe seed keep their own telekinesis lesson', () => {
  const session = lessonSession();
  const lesson = 'firstuse:firstHostileBox';
  try {
    // The same universe, but the two pilots reach their first hostile at different moments.
    const seenSave = session.newGame({ seed: 777, tick: 600 });
    assert.equal(visibleTeachingCardId(), lesson);
    session.bus.emit('game:exitToMenu');
    resetSwarmTeachingSession(); // that was an earlier page session

    session.mount(telekinesisFlight());
    session.bus.emit('hud:firstUse', { verbId: 'cargo', text: 'An earlier card.' });
    const owed = session.newGame({ seed: 777, tick: 660 });
    assert.equal(visibleTeachingCardId(), 'firstuse:cargo');
    assert.ok(liveTeachingCardIds().includes(lesson), 'the lesson is waiting behind it');
    session.bus.emit('game:exitToMenu');
    assert.equal(seenSave.meta.seed, owed.meta.seed);
    const [seenToken, owedToken] = session.offers.map((p) => p.saveToken);
    assert.ok(Number.isInteger(seenToken) && Number.isInteger(owedToken));
    assert.notEqual(seenToken, owedToken, 'onboarding told the two saves apart');

    const offersBefore = session.offers.length;
    const seenState = session.continueSave(seenSave);
    assert.equal(session.offers.length, offersBefore, 'onboarding does not offer a shown lesson again');
    assert.equal(seenState.player.hints.boxLessonToken, seenToken, 'a load keeps the token');
    assert.deepEqual(liveTeachingCardIds(), [], 'the pilot of that save already saw it');
    session.bus.emit('game:exitToMenu');
    session.continueSave(owed);
    assert.equal(session.offers.at(-1).saveToken, owedToken);
    assert.equal(session.offers.at(-1).shown, false, 'the owed save was never shown');
    assert.equal(visibleTeachingCardId(), lesson);
  } finally { session.close(); }
});

test('a second save that also loses its queued telekinesis lesson does not erase what the first is owed', () => {
  const session = lessonSession();
  const lesson = 'firstuse:firstHostileBox';
  const loseQueuedLesson = (earlier) => {
    session.bus.emit('hud:firstUse', { verbId: earlier, text: 'An earlier card.' });
    const save = session.newGame();
    assert.equal(visibleTeachingCardId(), `firstuse:${earlier}`);
    assert.ok(liveTeachingCardIds().includes(lesson), 'the lesson is waiting behind it');
    session.bus.emit('game:exitToMenu');
    return save;
  };
  try {
    session.mount(telekinesisFlight());
    const first = loseQueuedLesson('cargo');
    loseQueuedLesson('firstGate');
    session.continueSave(first);
    assert.equal(visibleTeachingCardId(), lesson);
  } finally { session.close(); }
});

test('a save from before lesson tokens is not taught again on Continue, even while another save is owed', () => {
  const session = lessonSession();
  try {
    session.mount(telekinesisFlight());
    session.bus.emit('hud:firstUse', { verbId: 'cargo', text: 'An earlier card.' });
    const owed = session.newGame();
    session.bus.emit('game:exitToMenu');
    const older = telekinesisFlight(owed.meta.seed);
    older.player.hints = { firstHostileLock: true, firstHostileLocked: true, firstHostileBox: true };
    const state = session.continueSave(older);
    assert.equal(session.offers.at(-1).reoffer, true);
    assert.equal(session.offers.at(-1).saveToken, null);
    assert.equal(state.player.hints.boxLessonToken, undefined, 'a load never mints a token');
    assert.deepEqual(liveTeachingCardIds(), []);
  } finally { session.close(); }
});

test('a telekinesis lesson still queued at relaunch is taught after Continue, once, and the seat stamps the save', () => {
  const session = lessonSession();
  const lesson = 'firstuse:firstHostileBox';
  try {
    assert.ok(MAIN_TO_SIM_BUS_EVENTS.has('swarm:teachShown'), 'the shown report crosses the worker lane');
    assert.equal(KNOWN_UNFORWARDED.has('swarm:teachShown'), false, 'and is not filed as unforwarded');
    session.mount(telekinesisFlight());
    session.bus.emit('hud:firstUse', { verbId: 'cargo', text: 'An earlier card.' });
    const saved = session.newGame();
    assert.equal(visibleTeachingCardId(), 'firstuse:cargo');
    assert.ok(liveTeachingCardIds().includes(lesson), 'the lesson is waiting behind it');
    assert.equal(session.shownEvents.length, 0, 'a queued lesson reports nothing');
    session.bus.emit('game:exitToMenu');
    assert.equal(saved.player.hints.firstHostileBoxShown, undefined, 'the save knows it was offered, not shown');

    resetSwarmTeachingSession(); // the page reload: lane debts and session memory are gone
    const relaunched = session.continueSave(saved);
    assert.equal(session.offers.at(-1).reoffer, true);
    assert.equal(session.offers.at(-1).shown, false, 'onboarding knows the seat never happened');
    assert.equal(visibleTeachingCardId(), lesson, 'the lesson teaches after relaunch');
    assert.equal(session.shownEvents.length, 1, 'the seat reported exactly once');
    assert.equal(session.shownEvents[0].verbId, 'firstHostileBox');
    assert.equal(session.shownEvents[0].saveToken, saved.player.hints.boxLessonToken);
    assert.equal(relaunched.player.hints.firstHostileBoxShown, true, 'the seat stamped the persisted save');

    session.bus.emit('game:exitToMenu');
    resetSwarmTeachingSession(); // another relaunch
    const offersBefore = session.offers.length;
    session.continueSave(relaunched);
    assert.equal(session.offers.length, offersBefore, 'a shown lesson is never offered again');
    assert.equal(session.shownEvents.length, 1, 'nor seated again');
    assert.deepEqual(liveTeachingCardIds(), []);
  } finally { session.close(); }
});

test('a save from before the shown flag re-offers once until the card seats, then never again', () => {
  const session = lessonSession();
  const lesson = 'firstuse:firstHostileBox';
  try {
    const seenSave = session.newGame();
    assert.equal(visibleTeachingCardId(), lesson);
    assert.equal(seenSave.player.hints.firstHostileBoxShown, true, 'today the seat stamps the flag');
    // A save written before the flag existed: offered and (in truth) seen, but no flag on disk.
    // Migration ruling: pre-flag saves read as emitted-but-unshown, so this save gets one repeat
    // card — the bounded cost of never losing a queued lesson we cannot tell apart on disk.
    delete seenSave.player.hints.firstHostileBoxShown;
    session.bus.emit('game:exitToMenu');
    resetSwarmTeachingSession();
    const relaunched = session.continueSave(seenSave);
    assert.equal(visibleTeachingCardId(), lesson, 'pre-flag saves read as emitted-but-unshown');
    assert.equal(relaunched.player.hints.firstHostileBoxShown, true, 'the repeat seat stamps the flag');
    session.bus.emit('game:exitToMenu');
    resetSwarmTeachingSession();
    const offersBefore = session.offers.length;
    session.continueSave(relaunched);
    assert.equal(session.offers.length, offersBefore, 'and never again');
    assert.deepEqual(liveTeachingCardIds(), []);
  } finally { session.close(); }
});

// The mounted bar over the real bomb rack and the real economy, with the Bomb socket's accents recorded.
function bombBar({ motionReduced = false, flashReduced = false } = {}) {
  const dom = installDom();
  const state = createGameState(47);
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: { get: () => null } };
  state.mode = 'flight';
  Object.create(core).init(ctx);
  const money = Object.create(economy);
  money.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship', team: 0, mass: 32, radius: 6, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 1000, hullMax: 1000, data: { defId: 'ship_kestrel', weapons: [{ range: 900 }] },
  });
  state.playerId = player.id;
  state.player.credits = 10000;
  const rack = Object.create(bombs);
  rack.init(ctx);
  const hud = mountOrreryCluster(dom.hudRoot, state, { bus });
  const frame = (dt = .1) => { state.simTime += dt; hud.update(state, player, true, dt, motionReduced, flashReduced); };
  frame(0);
  const socket = hud.host.querySelector('[data-slot="4"]');
  const accents = [];
  socket.querySelector('.orr-cluster__shine').animate = (_frames, { pseudoElement }) => {
    accents.push(pseudoElement);
    return { cancel() {} };
  };
  const cool = () => {
    const until = Math.max(state.bombs.cooldownUntil, ...Object.values(state.bombs.cooldowns));
    while (state.simTime <= until) frame();
  };
  return {
    socket, accents, frame,
    /** Drop every loaded bomb through the real bay; a sector exit sweeps each one away. */
    empty() {
      while (state.bombs.selectedId) {
        assert.ok(rack.drop(player, state.bombs.selectedId, state), 'the bay dropped a bomb');
        bus.emit('sector:exit', {});
        cool();
      }
      frame();
      assert.ok(socket.classList.contains('is-empty'));
      accents.length = 0; // the bombs before the last one came back off their own cooldowns
    },
    /** Dock, buy and reload at the yard, undock. */
    rearm(units) {
      player.flags = { ...player.flags, docked: true };
      Object.assign(state.ui, { docked: true, dockedStationId: 'station_helios' });
      frame();
      bus.emit('ui:buyPayload', { payloadId: 'bomb_frag', units });
      const socketIndex = state.bombs.rack.cells.findIndex((cell) => cell?.id === 'bomb_frag');
      bus.emit('ui:fitPayload', { socketIndex, payloadId: 'bomb_frag' });
      frame();
      assert.ok(socket.classList.contains('is-locked'), 'a docked bay is not usable yet');
      player.flags.docked = false;
      Object.assign(state.ui, { docked: false, dockedStationId: null });
    },
    close() { hud.dispose(); rack.destroy(); money.destroy?.(); bus.clear(); dom.restore(); },
  };
}

test('a bomb rack rearmed from empty accents once when it is usable again, then stays still', () => {
  for (const [options, expected] of [
    [{}, ['::after', '::before']],
    [{ motionReduced: true }, []],
    [{ flashReduced: true }, ['::after']],
  ]) {
    const bar = bombBar(options);
    try {
      bar.empty();
      for (let i = 0; i < 5; i++) bar.frame();
      assert.deepEqual(bar.accents, [], 'an empty rack celebrates nothing');
      bar.rearm(2);
      assert.deepEqual(bar.accents, [], 'nor does a docked one');
      bar.frame();
      assert.ok(bar.socket.classList.contains('is-ready'));
      assert.deepEqual(bar.accents, expected);
      for (let i = 0; i < 5; i++) bar.frame();
      bar.rearm(1); // topping up a rack that never ran dry
      for (let i = 0; i < 5; i++) bar.frame();
      assert.ok(bar.socket.classList.contains('is-ready'));
      assert.deepEqual(bar.accents, expected, 'a stocked power stays still');
    } finally { bar.close(); }
  }
});

test('a restored save finds a rearmed bomb rack ready, without an accent', () => {
  const bar = bombBar();
  try {
    bar.empty();
    bar.rearm(2);
    bar.frame(100);
    assert.ok(bar.socket.classList.contains('is-ready'));
    bar.frame();
    assert.deepEqual(bar.accents, []);
  } finally { bar.close(); }
});

test('a real telekinesis cast reads spent until the exact frame its charge is back, then accents once', () => {
  const dom = installDom();
  const bus = createBus();
  const state = telekinesisFlight();
  const player = state.entities.get(state.playerId);
  const hud = mountOrreryCluster(dom.hudRoot, state, { bus });
  const frame = (dt = 0) => { state.simTime += dt; hud.update(state, player, false, dt, false, false); };
  let system;
  try {
    frame();
    const socket = hud.host.querySelector('[data-slot="9"]');
    assert.ok(socket.classList.contains('is-ready'));
    const accents = [];
    socket.querySelector('.orr-cluster__shine').animate = (_frames, { pseudoElement }) => {
      accents.push(pseudoElement);
      return { cancel() {} };
    };
    const spent = () => {
      assert.ok(socket.classList.contains('is-cooldown'));
      assert.equal(socket.classList.contains('is-ready'), false);
      assert.deepEqual(accents, [], 'nothing celebrates a spent power');
    };
    system = throwHostile(state, bus, () => frame());
    spent();
    const { readyAt } = state.player.telekinesis;
    assert.ok(readyAt > state.simTime, 'the cast spent the charge');
    while (state.simTime + .2 < readyAt - .01) { frame(.2); spent(); }
    frame((readyAt - state.simTime) / 2);
    spent();
    frame(readyAt - state.simTime + 1e-6);
    assert.ok(socket.classList.contains('is-ready'), 'ready on the refill frame, with no slow pass');
    assert.deepEqual(accents, ['::after', '::before']);
    for (let i = 0; i < 5; i++) frame(.1);
    assert.equal(accents.length, 2, 'a ready power stays still');
  } finally { system?.destroy(); hud.dispose(); dom.restore(); }
});

test('HUD-POWER-BAR: planetary scoop never claims the independent Plow socket', () => {
  const state = baseState({ planet: { active: true, player: { collectorOn: true } } });
  const bindings = { rig: ['Digit5'] };
  assert.equal(readRailModel(state, state.simTime)[5].state, 'ready');
  assert.equal(readRailModel(state, state.simTime)[5].running, false);
  assert.notEqual(readOrdnanceModel(state, createCooldownTracker(), bindings)['5'].running, true);
  state.fields.coneActive = true;
  assert.equal(readRailModel(state, state.simTime)[5].running, true);
  assert.equal(readOrdnanceModel(state, createCooldownTracker(), bindings)['5'].running, true);
});

test('HUD-POWER-BAR: every power verb draws a distinct mark in the instrument hand', () => {
  // The hand (src/ui/orrery/insignia.js): square caps and mitred joins at the root, and a part may
  // thicken only to one of the hand's three declared weights — structure, form, hairline. One flat
  // stroke for everything was the rule this replaced: it left no primary shape and dissolved at 24 px.
  const ids = [
    'field_well_standard', 'field_repulsor_standard', 'field_seed_standard',
    'power_charge', 'field_cone_standard', 'power_massline',
    'power_travel_burn', 'field_skim_standard', 'power_gyre', 'mod_cloak_mk1',
  ];
  // Strip the outer SVG: data-arsenal alone must not make duplicate drawings pass.
  const geometry = svg => svg.slice(svg.indexOf('>') + 1, -6);
  const weights = Object.values(LINE).map(Number);
  const marks = ids.map(id => {
    const svg = arsenalIcon(id, 32);
    assert.match(svg, /viewBox="0 0 24 24" width="32" height="32"/, id);
    assert.match(svg, /stroke="currentColor" stroke-width="1.25" stroke-linecap="butt" stroke-linejoin="miter"/, id);
    assert.match(svg, /aria-hidden="true" focusable="false"/, id);
    const inner = geometry(svg);
    assert.ok(inner.length > 0, id);
    // A stroked point may soften its own joins to bevel (a mitred needle tip would overshoot); nothing else.
    assert.doesNotMatch(inner, /stroke-linecap=|stroke-linejoin="(?!bevel")|<image|<text|<filter|<animate/, id);
    for (const [, width] of inner.matchAll(/stroke-width="([\d.]+)"/g)) {
      assert.ok(weights.includes(Number(width)), `${id}: stroke ${width} is not one of the hand's weights`);
    }
    return inner;
  });
  assert.equal(new Set(marks).size, ids.length, 'different verbs have different drawings, not just different IDs');

  // Pull and Shove must remain distinguishable even without their HUD state colors.
  assert.match(marks[0], /<circle cx="12" cy="12" r="2\.9" fill="currentColor" stroke="none" class="arsenal-core"\/>/, 'Pull gathers onto a solid point');
  for (const angle of [0, 120, 240]) assert.ok(marks[0].includes(`rotate(${angle} 12 12)`), 'three vanes converge on the Pull core');
  assert.match(marks[1], /M1 10Q12 -5 23 10Q12 2 1 10Z/, 'Shove has a broad leading wave');
  assert.match(marks[1], /M2 16Q12 1 22 16L15 12L12 13L9 12Z/, 'Shove has a second bow wave');
  assert.doesNotMatch(marks[1], /<circle/, 'Shove has no Pull core');
  // The hand is generated from a centre: every ring of a mark shares it, and nothing leaves the grid.
  for (const [i, id] of ids.entries()) {
    const axes = [...marks[i].matchAll(/<[a-z]+ cx="([\d.]+)" cy="([\d.]+)"/g)].flatMap((m) => [Number(m[1]), Number(m[2])]);
    if (axes.length) assert.ok(axes.every((v) => v > 0 && v < 24), `${id}: every centre sits inside the 24 grid`);
  }

  const bomb = arsenalIcon('power_charge', 44, '', true);
  assert.match(bomb, /arsenal-fuse-lamp/);
  assert.match(bomb, /arsenal-fuse-rays/);
  for (const id of ['bomb_frag', 'bomb_emp', 'bomb_thermite']) {
    assert.equal(geometry(arsenalIcon(id, 44, '', true)), geometry(bomb), id + ' keeps the Bomb socket and fuse');
    assert.notEqual(geometry(arsenalIcon(id, 44)), geometry(bomb), `${id} keeps its own payload drawing in the armory`);
  }
  for (const id of ['mod_cloak_mk2', 'unique_quietcloak']) {
    // A tier keeps its verb's drawing and adds only the rank mark after it.
    assert.ok(geometry(arsenalIcon(id, 32, '', true)).startsWith(marks[9]), id + ' keeps the Cloak verb');
  }
  const labeled = arsenalIcon('field_well_standard', 44, 'Pull & gather', true);
  assert.match(labeled, /role="img" aria-label="Pull &amp; gather"/);
  assert.match(labeled, /width="44" height="44"/);
  assert.equal(arsenalIcon('not_a_real_power', 32, '', true), '');
  assert.equal(arsenalIcon('bomb_not_in_catalog', 32, '', true), '');
  assert.equal(arsenalIcon({ defId: 'field_well_standard' }, 32, '', true), arsenalIcon('field_well_standard', 32, '', true));
  assert.equal(arsenalIcon({ id: 'bomb_emp' }, 44, '', true), arsenalIcon('bomb_emp', 44, '', true));

  // One verb, one mark: the flight socket draws what the armory draws.
  for (const id of ids) {
    assert.equal(arsenalIcon(id, 32, '', true), arsenalIcon(id, 32), `${id} wears the same mark on the flight socket`);
  }
  assert.match(arsenalIcon('field_well_standard', 24), /stroke-width="1.25" stroke-linecap="butt" stroke-linejoin="miter"/);
  assert.equal(arsenalIcon('wpn_railgun_m', 24, '', true), arsenalIcon('wpn_railgun_m', 24));
});

test('HUD-POWER-BAR: first-use caption shows 3 times per key in a save, and every time in first Swarm run', () => {
  const adv = baseState();
  for (let i = 0; i < POWER_CAPTION_LIMIT; i++) {
    const cap = consumePowerCaption(adv, 1);
    assert.equal(cap?.text, FLIGHT_POWER_COPY[1].caption);
  }
  assert.equal(consumePowerCaption(adv, 1), null, 'fourth press in Adventure stays quiet');
  assert.equal(consumePowerCaption(adv, 2)?.text, FLIGHT_POWER_COPY[2].caption, 'each key counts independently');

  const swarm = baseState({ run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } });
  const freshProfile = { history: [] };
  assert.equal(isFirstSwarmRunOnProfile(swarm, freshProfile), true);
  for (let i = 0; i < 6; i++) {
    assert.equal(consumePowerCaption(swarm, 3, { profile: freshProfile })?.text, FLIGHT_POWER_COPY[3].caption);
  }
  const veteranProfile = { history: [{ wave: 5 }] };
  assert.equal(isFirstSwarmRunOnProfile(swarm, veteranProfile), false);
});

test('HUD-POWER-BAR: resolveHudAttention yields one state — fight, teach, or calm', () => {
  // Teach: first two minutes of new Adventure save with no fight.
  assert.equal(resolveHudAttention(baseState({ simTime: 45 })), 'teach');
  // Calm: past two minutes with no hostile near and no recent hull hit.
  assert.equal(resolveHudAttention(baseState({ simTime: 240 })), 'calm');
  // Fight: hull hit in the last 8 s beats teach and calm.
  assert.equal(resolveHudAttention(baseState({ simTime: 45 }), { lastPlayerHullHitAt: 40 }), 'fight');
  assert.equal(resolveHudAttention(baseState({ simTime: 240 }), { lastPlayerHullHitAt: 233 }), 'fight');
  assert.equal(resolveHudAttention(baseState({ simTime: 240 }), { lastPlayerHullHitAt: 230 }), 'calm');
  // Fight: Swarm round active.
  assert.equal(resolveHudAttention(baseState({ simTime: 240, run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } })), 'fight');
  // Fight: hostile inside weapons range.
  const hostileNear = baseState({ simTime: 240 });
  const raider = { id: 9, type: 'ship', team: 3, alive: true, pos: { x: 400, y: 0, z: 0 }, data: { ai: { huntPlayer: true } } };
  hostileNear.entities.set(9, raider);
  hostileNear.entityList.push(raider);
  assert.equal(resolveHudAttention(hostileNear), 'fight');
  // Calm: distant unengaged hostile outside weapons range.
  raider.pos.x = 2600;
  assert.equal(resolveHudAttention(hostileNear), 'calm');
  // Fight: distant hostile actively engaged with the player.
  raider.data.ai.targetId = 1;
  assert.equal(resolveHudAttention(hostileNear), 'fight');
});

test('HUD-POWER-BAR: readRailModel marks unowned bomb rack absent so no empty socket renders', () => {
  const s = baseState({
    player: { cargo: { items: {} }, massSeed: {} },
    bombs: { selectedId: null, rack: { sockets: 2, cells: [null, null] }, cooldowns: {} },
  });
  const m = readRailModel(s, 240);
  assert.equal(m[4].unowned, true);
  const ord = readOrdnanceModel(s, createCooldownTracker(), { bomb: ['Digit4'] });
  assert.equal(ord['4'].hidden, true, 'unowned power has no tile on the bar');
});

test('HUD-POWER-BAR: Field Build calm proximity holds and no DOM gunsight or lead pip remains in the flight CSS', () => {
  const emptyCalm = baseState({ simTime: 240 });
  assert.equal(hasNearbyClaimableOrOwnedBody(emptyCalm), false);
  const rock = { id: 77, type: 'asteroid', alive: true, radius: 32, pos: { x: 240, y: 0, z: 0 }, data: {} };
  emptyCalm.entities.set(77, rock);
  emptyCalm.entityList.push(rock);
  assert.equal(hasNearbyClaimableOrOwnedBody(emptyCalm), true);
  rock.pos.x = 2400;
  assert.equal(hasNearbyClaimableOrOwnedBody(emptyCalm), false);

  const hudCss = fs.readFileSync(new URL('../styles/hud-flight.generated.css', import.meta.url), 'utf8');
  // fh2-feel-frame-16: the DOM gunsight and lead pip are deleted — neither selector may return.
  assert.doesNotMatch(hudCss, /#aim-reticle/, 'no DOM gunsight CSS remains');
  assert.doesNotMatch(hudCss, /\.sf-leadpip/, 'no DOM lead-pip CSS remains');
  assert.match(hudCss, /#hud\s+\.sf-lockdiamond,\s*#hud\s+\.sf-aimtag\s*\{\s*z-index:\s*5;/);
  assert.match(hudCss, /#hud\s*>\s*\.sf-leftcontext,\s*#hud\s+\.sf-rightdock,\s*#hud\s+\.orr-hud-cluster\s*\{\s*z-index:\s*14;/);
});
