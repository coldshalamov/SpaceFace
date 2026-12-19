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
    for (const selector of ['.sf-integrity__hull-readout', '.sf-integrity__shield-readout', '[data-meter="heat"]']) {
      assert.equal(group.querySelectorAll(selector).length, 1, selector);
    }
    assert.ok(hud.host.querySelector('.orr-ratchet__tooth'));
    assert.equal(group.querySelectorAll('.orr-visor__meter').length, 3);
  } finally {
    hud.dispose();
    dom.restore();
  }
});

test('phone flight binds heat and the active power to the actual touch controls', () => {
  const dom = installDom();
  const state = baseState({ input: { promptDevice: 'touch', actions: {} } });
  const player = state.entities.get(state.playerId);
  const config = {};
  Object.assign(window, {
    innerWidth: 750, innerHeight: 340, requestAnimationFrame, cancelAnimationFrame, performance,
    MutationObserver: class { observe() {} disconnect() {} },
  });
  document.documentElement.dataset.sfMobile = '1';
  let view, hud;
  try {
    view = mountMobileView({ state, model: new MobileGestures(), config: () => config,
      activate() {}, reset() {}, saveConfig(key, value) { config[key] = value; } });
    hud = mountOrreryCluster(dom.hudRoot, state);
    const shove = view.root.querySelector('.mf-power[data-power="shove"]');
    const update = () => hud.update(state, player, true, 1 / 60, true, true);
    update();
    assert.ok(view.root.querySelector('.mf-tether').classList.contains('is-current'));
    assert.equal(shove.getAttribute('data-readiness'), 'Ready');
    player.data.weapons[0]._heat = 92;
    state.fields.cooldowns.repulsor = state.simTime + 2;
    state.fields.coneActive = true;
    update();
    assert.equal(view.root.querySelectorAll('.is-current').length, 1);
    assert.equal(view.root.querySelector('.is-current').dataset.power, 'rig');
    assert.equal(shove.getAttribute('data-readiness'), '2s');
    assert.equal(view.root.querySelector('[data-k="heat"]').getAttribute('aria-valuenow'), '92');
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
      tether: { active: true, targetId: 9, load: .94 },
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
  assert.match(marks[0], /<circle cx="12" cy="12" r="1.9" fill="currentColor" stroke="none"\/>/, 'Pull gathers onto a solid point');
  assert.match(marks[1], /<circle cx="12" cy="12" r="2.5" stroke-width="1.7"\/>/, 'Shove leaves its origin hollow');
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

// ── FX-51: readable travel, warning priority and one reward response ─────────────────────────
test('FX-51: a cooldown advances its escapement a whole tooth at a time from the real fraction', async () => {
  const { escapementRemaining, ESCAPEMENT_TEETH } = await import('../src/ui/orrery/flightCluster.js');
  assert.equal(ESCAPEMENT_TEETH, 8);
  assert.equal(escapementRemaining(0), 1, 'a fresh cooldown shades every tooth');
  assert.equal(escapementRemaining(0.5), 0.5);
  assert.equal(escapementRemaining(0.25), 0.75);
  assert.equal(escapementRemaining(0.26), 0.75, 'a part-run tooth stays shaded until it is wholly run');
  assert.equal(escapementRemaining(0.999), 0.125, 'the last tooth stays until the power is actually back');
  assert.equal(escapementRemaining(1), 0);
});

test('FX-51: the cluster re-reads ordnance on the sim frame a cooling power becomes usable', async () => {
  const { ordnanceReadyAt } = await import('../src/ui/orrery/hudAdapter.js');
  assert.equal(ordnanceReadyAt(null), Infinity);
  assert.equal(ordnanceReadyAt({ 1: { state: 'ready' }, 2: { state: 'cooldown', readyAtS: 12.5 }, 9: { readyAtS: 11 } }), 11);
});

test('FX-51: a shield hit names the side it landed on in the nose-up instrument frame', async () => {
  const { struckSide } = await import('../src/ui/orrery/hudAdapter.js');
  // Screen y grows downward; the ship points up the screen (world +z maps to screen -y here).
  const w2s = (v, out) => { out.x = v.x; out.y = -v.z; out.onScreen = true; return out; };
  const pilot = { pos: { x: 0, z: 0 }, rot: Math.PI / 2 };
  assert.equal(struckSide(pilot, { x: 10, z: 0 }, w2s), 'right');
  assert.equal(struckSide(pilot, { x: -10, z: 2 }, w2s), 'left');
  assert.equal(struckSide(pilot, { x: 0.5, z: 20 }, w2s), '', 'a hit on the nose has no side');
  assert.equal(struckSide(pilot, null, w2s), '');
  assert.equal(struckSide(pilot, { x: 10, z: 0 }, null), '', 'no projection, no claimed side');
});

test('FX-51: attack and actionable warnings outrank the award light; reduced motion sends none', async () => {
  const { awardLightAdmitted, createAwardLight, AWARD_LIGHT_GROUP_MS } = await import('../src/ui/hudAttention.js');
  assert.equal(awardLightAdmitted({ attention: 'calm' }), true);
  assert.equal(awardLightAdmitted({ attention: 'fight' }), false, 'an engaged hostile outranks a reward');
  assert.equal(awardLightAdmitted({ attention: 'calm', hullHitAgoS: 1 }), false, 'a fresh hit outranks a reward');
  assert.equal(awardLightAdmitted({ attention: 'calm', hullHitAgoS: 9 }), true);
  assert.equal(awardLightAdmitted({ attention: 'calm', urgentWarning: true }), false);
  assert.equal(awardLightAdmitted({ attention: 'calm', motionReduced: true }), false);

  const animations = [];
  const el = { className: '', setAttribute() {}, animate(frames, opts) { animations.push({ frames, opts }); return { cancel() {} }; } };
  const host = { appendChild() {} };
  const light = createAwardLight(host, { createElement: () => el });
  const target = { x: 40, y: 300, width: 200, height: 20 };
  light.note(100, 100, 0);
  light.note(300, 140, 20);
  assert.equal(light.pending, 2);
  assert.equal(light.flush(AWARD_LIGHT_GROUP_MS - 1, target), false, 'awards accepted together wait for the group');
  assert.equal(light.flush(AWARD_LIGHT_GROUP_MS, target), true);
  assert.equal(animations.length, 1, 'two simultaneous awards send one light');
  assert.match(animations[0].frames[0].transform, /translate\(200\.0px, 120\.0px\)/, 'the light leaves from the grouped origin');
  assert.match(animations[0].frames.at(-1).transform, /translate\(50\.0px, 310\.0px\)/, 'and lands on the instrument');
  light.note(0, 0, 1000);
  assert.equal(light.flush(2000, target, { admitted: false }), false, 'a held award is dropped, not deferred');
  assert.equal(light.pending, 0);
  assert.equal(animations.length, 1);
});
