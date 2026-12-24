import { HudDocument } from './helpers/hud-fake-dom.mjs';
// W2-CRIME-LINE: a crime names itself on the glass the moment heat first moves.
// Sim side: the heat packet carries ids (victimId, rammed, factionId) that survive structuredClone.
// Screen side: suspicionLineText builds the words; the HUD raises one amber 'suspicion' line, even
// in the opening, dedupes a held trigger, and hands over to the red WANTED line at the threshold.
//
// Run: node --test test/heat-suspicion-line.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import * as hud from '../src/ui/hud.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { heat, THRESHOLD } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { factions } from '../src/systems/factions.js';
import { suspicionLineText } from '../src/ui/wantedReason.js';
import { openingQuiet } from '../src/onboarding/openingQuiet.js';

function makeBus() {
  const handlers = {};
  return {
    on(name, fn) { (handlers[name] || (handlers[name] = [])).push(fn); },
    emit(name, payload) { for (const fn of handlers[name] || []) fn(payload); },
  };
}

function bootHeat() {
  const hauler = { id: 5, type: 'ship', alive: true, team: 2, pos: { x: 80, z: 0 }, factionId: 'faction_civ', data: { shipClass: 'hauler' } };
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 } };
  const entities = new Map([player, hauler].map((e) => [e.id, e]));
  const state = {
    playerId: 1, simTime: 12, mode: 'flight', tick: 720, player: { heat: 0 },
    entities, entityList: [...entities.values()], factions: {}, world: { currentSectorId: 'sector_test' }, run: null,
  };
  const bus = makeBus();
  const sys = Object.create(heat);
  sys.init({ state, bus, registry: { get: () => null } });
  const packets = [];
  bus.on('heat:changed', (p) => packets.push(p));
  return { state, bus, packets };
}

const liveHit = (targetId, extra = {}) => ({
  targetId, attackerId: 1, amount: 8, applied: 8, type: 'kinetic', factionId: 'faction_civ',
  factionLawful: false, targetHostileToPlayer: false, ...extra,
});

test('an unprovoked hit on a hauler carries victimId and rammed, and they survive structuredClone', () => {
  const { bus, packets } = bootHeat();
  bus.emit('combat:damage', liveHit(5));
  assert.equal(packets.length, 1);
  const p = packets[0];
  assert.equal(p.reason, 'unprovoked hit');
  assert.equal(p.victimId, 5);
  assert.equal(p.rammed, false);
  const cloned = structuredClone(p);
  assert.equal(cloned.victimId, 5);
  assert.equal(cloned.rammed, false);
  assert.equal(cloned.reason, 'unprovoked hit');
});

test('a ram carries rammed true; causes without facts carry no extra fields', () => {
  const a = bootHeat();
  a.bus.emit('combat:damage', liveHit(5, { origin: { kind: 'collision' } }));
  assert.equal(a.packets[0].rammed, true);
  const b = bootHeat();
  b.bus.emit('customs:weirBolt', { kind: 'read_bolt' });
  assert.equal(b.packets[0].reason, 'customs weir bolt');
  for (const k of ['victimId', 'rammed', 'factionId']) assert.equal(k in b.packets[0], false, `${k} omitted`);
  const c = bootHeat();
  c.bus.emit('faction:aggro', { factionId: 'faction_scn', isAggro: true });
  assert.equal(c.packets[0].factionId, 'faction_scn');
  assert.equal('victimId' in c.packets[0], false);
});

test('suspicionLineText gives the five lines', () => {
  const state = { entities: new Map([[5, { id: 5, type: 'ship', data: { shipClass: 'hauler' } }]]) };
  assert.equal(suspicionLineText({ reason: 'unprovoked hit', victimId: 5, rammed: false }, state),
    'Fired on a hauler · Security is watching · Hold fire');
  assert.equal(suspicionLineText({ reason: 'unprovoked hit', victimId: 5, rammed: true }, state),
    'Rammed a hauler · Security is watching');
  assert.equal(suspicionLineText({ reason: 'unprovoked hit', victimId: 99, rammed: false }, state),
    'Fired on a ship · Security is watching · Hold fire');
  assert.equal(suspicionLineText({ reason: 'smuggling bust' }, state), 'Contraband found · Security is watching');
  assert.equal(suspicionLineText({ reason: 'customs weir bolt' }, state), 'Ran the customs weir · Security is watching');
  const hostile = suspicionLineText({ reason: 'faction hostile', factionId: 'faction_scn' }, state);
  assert.match(hostile, /^.+ turned hostile · Security is watching$/);
  assert.notEqual(hostile.startsWith('faction_'), true);
  assert.equal(suspicionLineText({ reason: 'evidence expired' }, state), null);
  assert.equal(suspicionLineText({ reason: 'law incident (unlawful_kill)' }, state), null);
});

function mountHudFixture({
  worldToScreen = () => ({ x: 960, y: 540, onScreen: true }),
  targetId = 'selected',
} = {}) {
  const globals = {
    document: globalThis.document,
    window: globalThis.window,
    performance: globalThis.performance,
    getComputedStyle: globalThis.getComputedStyle,
  };
  const document = new HudDocument();
  const root = document.createElement('div');
  root.id = 'hud';
  document.body.appendChild(root);
  globalThis.document = document;
  globalThis.window = {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  globalThis.performance = { now: () => 1000 };
  globalThis.getComputedStyle = (element) => ({
    display: element?.style?.display === 'none'
      ? 'none'
      : (element?.classList?.contains('sf-overview') ? 'flex' : (element?.style?.display || 'block')),
    getPropertyValue: () => '',
  });

  const player = ship('player', 1, 0, 'Player');
  player.hull = player.hullMax = 140;
  player.shield = player.shieldMax = 55;
  player.armorHp = player.armorMax = 30;
  player.energy = player.energyMax = 80;
  player.fuel = player.fuelMax = 100;
  player.maxSpeed = 140;
  player.data.defId = 'hitch';
  player.data.weapons = [];
  const selected = wreck('selected', 3000, 'Selected Wreck');
  const threat1 = ship('threat-1', 3, 3100, 'Threat One', { forcePlayerTarget: true });
  const threat2 = ship('threat-2', 3, 3200, 'Threat Two', { forcePlayerTarget: true });
  const ally = ship('ally', 1, 3300, 'Wing Ally');
  const otherWreck = wreck('wreck', 3400, 'Other Wreck');
  const ambient1 = ship('ambient-1', 0, 3500, 'Ambient One');
  const ambient2 = ship('ambient-2', 0, 3600, 'Ambient Two');
  const contacts = [selected, threat1, threat2, ally, otherWreck, ambient1, ambient2];
  const entityList = [player, ...contacts];
  const state = {
    mode: 'flight', playerId: player.id, entities: new Map(entityList.map((e) => [e.id, e])), entityList,
    player: {
      targetId: targetId === 'selected' ? selected.id : targetId,
      credits: 0,
      cargo: { items: {}, usedVolume: 0, capVolume: 40 },
      weaponRange: 900,
      heat: 0,
    },
    settings: {
      ui: { overviewOpen: false },
      accessibility: { colorblindMode: 'none', reducedMotion: true, reducedFlash: true },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: {}, autoFire: false },
    missions: { active: [] },
    story: { beatIndex: -1 },
    nav: {}, world: { currentSectorId: 'helios', scanPings: {} },
    simTime: 0, tick: 0,
    onboarding: { active: true, finished: false, currentBeat: 1, beatDoneAt: { rope: 1 } },
  };
  const bus = createBus();
  const raised = [];
  const cleared = [];
  const alerts = { raise: (r) => { raised.push(r); return r; }, clear: (k) => { cleared.push(k); } };
  const mounted = hud.createHud({
    state,
    bus,
    helpers: { worldToScreen },
  }, alerts);
  return {
    state, player, bus, hud: mounted, document, contacts, raised, cleared,
    restore() {
      mounted.destroy();
      globalThis.document = globals.document;
      globalThis.window = globals.window;
      globalThis.performance = globals.performance;
      globalThis.getComputedStyle = globals.getComputedStyle;
    },
  };
}

function ship(id, team, x, callsign, ai = {}) {
  return {
    id, type: 'ship', alive: true, team, factionId: team === 3 ? 'faction_vael' : null,
    pos: { x, y: 0, z: 0 }, vel: { x: 20, z: 0 }, radius: 12,
    hull: 100, hullMax: 100, shield: 30, shieldMax: 30, armorHp: 20, armorMax: 20,
    data: { callsign, ai: { lawful: false, ...ai }, weapons: [] },
  };
}

function wreck(id, x, callsign) {
  return {
    id, type: 'wreck', alive: true, team: 0,
    pos: { x, y: 0, z: 0 }, vel: { x: 20, z: 0 }, radius: 10,
    data: { callsign, scanned: false },
  };
}


function packet(over = {}) {
  return {
    value: 0.05, previousValue: 0, threshold: THRESHOLD, wanted: false, reason: 'unprovoked hit',
    victimId: 'ally', rammed: false, ...over,
  };
}
const suspicion = (f) => f.raised.filter((r) => r.key === 'suspicion');

test('the line reaches the alert lane while the opening is quiet', () => {
  const f = mountHudFixture();
  try {
    assert.equal(openingQuiet(f.state), true, 'the fixture is inside the opening');
    f.bus.emit('heat:changed', packet());
    const lines = suspicion(f);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].sev, 'warn');
    assert.equal(lines[0].ttl, 5);
    assert.match(lines[0].text, /^Fired on .+ · Security is watching · Hold fire$/);
  } finally { f.restore(); }
});

test('ten chips inside six seconds are one line; a new victim or a later chip speaks again', () => {
  const f = mountHudFixture();
  try {
    for (let i = 0; i < 10; i += 1) {
      f.state.simTime = 10 + i * 0.5;
      f.bus.emit('heat:changed', packet({ previousValue: i * 0.01, value: (i + 1) * 0.01 }));
    }
    assert.equal(suspicion(f).length, 1, 'one held trigger is one line');
    f.state.simTime = 12;
    f.bus.emit('heat:changed', packet({ victimId: 'threat-1', previousValue: 0.1, value: 0.11 }));
    assert.equal(suspicion(f).length, 2, 'another victim speaks');
    f.state.simTime = 30;
    f.bus.emit('heat:changed', packet({ victimId: 'threat-1', previousValue: 0.11, value: 0.12 }));
    assert.equal(suspicion(f).length, 3, 'after six seconds it may speak again');
  } finally { f.restore(); }
});

test('cooling heat and causes without a line stay quiet', () => {
  const f = mountHudFixture();
  try {
    f.bus.emit('heat:changed', packet({ previousValue: 0.1, value: 0.05 }));
    f.bus.emit('heat:changed', packet({ reason: 'evidence expired' }));
    assert.equal(suspicion(f).length, 0);
  } finally { f.restore(); }
});

test('crossing WANTED clears the suspicion line and raises the WANTED line', () => {
  const f = mountHudFixture();
  try {
    f.bus.emit('heat:changed', packet());
    f.state.player.heat = 0.2;
    f.bus.emit('heat:changed', packet({ value: 0.2, previousValue: 0.14, wanted: true, reason: 'smuggling bust', incident: null }));
    assert.ok(f.cleared.includes('suspicion'));
    assert.equal(suspicion(f).length, 1, 'no new amber line at WANTED');
    assert.ok(f.raised.some((r) => r.key === 'wanted' && r.sev === 'danger'));
  } finally { f.restore(); }
});

// ── grace guard: the opening's ram is an accident by every path ──────────────────────────────
function bootOpening(opening) {
  const sim = createSimulation({ seed: 43117, systems: [lawSecurity, heat, factions] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.simTime = 30;
  state.world.currentSectorId = 'sector_tethys_junction';
  state.world.sectors = { sector_tethys_junction: { id: 'sector_tethys_junction', factionId: 'faction_scn', security: 0.9, tier: 0 } };
  state.onboarding = opening
    ? { active: true, finished: false, currentBeat: 1, beatDoneAt: { rope: 28 } }
    : { active: false, finished: true, currentBeat: 5, beatDoneAt: { rope: 28, raider: 29, dock: 50 } };
  state.player.heat = 0;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 250, z: 10 }, hull: 200, hullMax: 200, radius: 8 });
  state.playerId = player.id;
  sim.spawn({ type: 'ship', team: 2, factionId: 'faction_scn', pos: { x: 140, z: 0 }, hull: 80, hullMax: 80, radius: 8, data: { ai: { lawful: true } } });
  const victim = sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_free', pos: { x: 80, z: 0 }, hull: 40, hullMax: 40, radius: 8,
    data: { shipClass: 'hauler', ai: { archetype: 'fleeing_trader' } },
  });
  const packets = [];
  bus.on('heat:changed', (p) => packets.push(p));
  return { sim, state, bus, victim, packets };
}

test('grace guard: in the opening a ram and a ram kill add no heat and speak no line; after the dock beat they do', () => {
  for (const opening of [true, false]) {
    const run = bootOpening(opening);
    run.bus.emit('game:started', {});
    run.bus.emit('combat:damage', {
      attackerId: run.state.playerId, targetId: run.victim.id, factionId: 'faction_free', factionLawful: false,
      targetHostileToPlayer: false, applied: 5, origin: { kind: 'collision' }, impactorId: run.state.playerId,
    });
    run.state.simTime += 1;
    run.bus.emit('entity:killed', {
      id: run.victim.id, killerId: run.state.playerId, type: 'ship', pos: { x: 80, z: 0 }, victimClass: 'hauler',
      factionId: 'faction_free', factionLawful: false, targetHostileToPlayer: false, cause: 'ship_collision',
    });
    const lines = run.packets.map((p) => suspicionLineText(p, run.state)).filter(Boolean);
    if (opening) {
      assert.equal(run.state.player.heat, 0, 'no heat in the opening');
      assert.equal(lines.length, 0, 'no suspicion line in the opening');
    } else {
      assert.ok(run.state.player.heat > 0, 'heat after the dock beat');
    }
    run.sim.dispose();
  }
});
