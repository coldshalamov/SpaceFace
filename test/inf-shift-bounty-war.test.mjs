// SHIFT-18 / SHIFT-19 evidence tests, through the live producers.
//
// SHIFT-18 (Bounty): a completed bounty_hunt that carries its mark settles through
// missions._completeMission -> _grantCareerContractResearch; the emitted
// `research:pointsChanged` payload names the quarry (additive `quarryName`, read off the
// mission's storyTarget — the mark stamped on the hull at spawn), and the alerts lead
// names that person. An unnamed writ emits no quarryName and keeps the old wording.
// SHIFT-19 (Responsibility): BLOCKED on purpose. factions conflict state carries no
// initiator fact (tension/state/playerLean/momentum/front counts only; tension is fed by
// player kills and by symmetric offscreen sector pressure), so the warDeclared payload
// has no initiator/aggressor field to put before the verb and the headline must stay
// symmetric. This test pins that evidence through the real producer so a future
// initiator fact has to supersede it deliberately.
import test from 'node:test';
import assert from 'node:assert/strict';

import { hash32, mulberry32 } from '../src/core/rng.js';
import { createBus } from '../src/core/eventBus.js';
import { MISSION_TUNING } from '../src/data/missions.js';
import { RESEARCH_GRANTS } from '../src/data/researchGrants.js';
import { missions } from '../src/systems/missions.js';
import { factions } from '../src/systems/factions.js';
import { createAlerts } from '../src/ui/alerts.js';
import { declaredWarHeadline } from '../src/ui/worldNewsBeats.js';

const BOUNTY = RESEARCH_GRANTS['research:bounty'];
const MINING = RESEARCH_GRANTS['research:mining'];

// ── missions harness (shape of test/research-career-faucet.test.mjs) ─────────
class Bus {
  constructor() {
    this.handlers = new Map();
    this.log = [];
  }
  on(name, fn) {
    const rows = this.handlers.get(name) || [];
    rows.push(fn);
    this.handlers.set(name, rows);
    return () => {};
  }
  off() {}
  emit(name, payload) {
    this.log.push({ name, payload });
    for (const fn of [...(this.handlers.get(name) || [])]) fn(payload);
  }
}

function makeState() {
  return {
    meta: { seed: 4242, playtimeS: 0 },
    seed: 4242,
    tick: 0,
    simTime: 100,
    mode: 'flight',
    playerId: 1,
    player: {
      credits: 5000,
      researchPoints: 0,
      researchedNodes: [],
      cargo: { items: {}, capVolume: 20, capMass: 20, usedVolume: 0, usedMass: 0 },
      stats: {},
    },
    missions: {
      boards: {},
      active: [],
      completedLog: [],
      receipts: [],
      nextId: 1,
      config: JSON.parse(JSON.stringify(MISSION_TUNING)),
    },
    story: { beatIndex: 0, branch: null, flags: {}, chainProgress: 0 },
    factions: {},
    world: { currentSectorId: 'sector_helios_prime', activeSector: { stations: [] } },
    entities: new Map(),
    entityList: [],
    ui: { docked: false, dockedStationId: null, trackedMissionId: null },
    nav: {},
    settings: { gameplay: { tutorialHints: false } },
  };
}

function boot() {
  const state = makeState();
  const bus = new Bus();
  const missionSystem = { ...missions };
  missionSystem.init({ state, bus, helpers: { hash32, mulberry32, voice: { say: () => true } } });
  return { state, bus, missionSystem };
}

function complete(harness, type, { riskTier = 0, storyTarget = null } = {}) {
  const mission = {
    id: `m-${harness.state.missions.nextId++}`,
    status: 'active',
    type,
    riskTier,
    reward_cr: 100,
    collateral_cr: 0,
    title: 'Hold the line',
    summary: 'x',
    ...(storyTarget ? { storyTarget } : {}),
  };
  harness.state.missions.active.push(mission);
  harness.missionSystem._completeMission(mission, harness.state.missions.active.length - 1);
  return mission;
}

function grantEvents(bus, source) {
  return bus.log.filter((entry) => entry.name === 'research:pointsChanged'
    && entry.payload && entry.payload.source === source);
}

// ── alerts harness (shape of test/story-02-research-grant-announced.test.mjs) ─
function installDom() {
  function makeEl(tag = 'div') {
    const el = {
      tagName: String(tag).toUpperCase(),
      children: [],
      parentNode: null,
      style: {},
      dataset: {},
      hidden: false,
      _text: '',
      classList: { add() {}, remove() {}, contains() { return false; } },
      setAttribute() {}, getAttribute() { return null; },
      appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
      append(...ns) { ns.forEach((n) => el.appendChild(n)); },
      prepend(c) { c.parentNode = el; el.children.unshift(c); return c; },
      removeChild(c) { const i = el.children.indexOf(c); if (i >= 0) el.children.splice(i, 1); c.parentNode = null; return c; },
      remove() { if (el.parentNode) el.parentNode.removeChild(el); },
      addEventListener() {}, querySelector() { return null; },
      get textContent() { return el._text; },
      set textContent(v) { el._text = String(v == null ? '' : v); },
    };
    return el;
  }
  const alertsEl = makeEl('div');
  globalThis.document = {
    getElementById(id) { return id === 'alerts' ? alertsEl : null; },
    createElement: (t) => makeEl(t),
    createElementNS: (ns, t) => makeEl(t),
    body: makeEl('body'),
    addEventListener() {},
    hidden: false,
  };
  return alertsEl;
}

function alertLinesFor(payload) {
  installDom();
  const bus = createBus();
  const said = [];
  bus.on('voice:say', (p) => said.push(p));
  createAlerts({ bus, state: {} });
  bus.emit('research:pointsChanged', payload);
  return said.filter((p) => p.channel === 'alert');
}

// ── SHIFT-18 ──────────────────────────────────────────────────────────────────
test('SHIFT-18: a settled named bounty emits its quarry and the alert lead names them', () => {
  const harness = boot();
  const { state, bus } = harness;
  state.player.researchedNodes = ['tech_combat_basics'];

  complete(harness, 'bounty_hunt', {
    riskTier: 2,
    storyTarget: { id: 'mark:mo_x_0_0', name: 'Vess Arando', label: 'VESS ARANDO — WARRANT', role: 'board_writ' },
  });

  const expectedRp = BOUNTY.rp + BOUNTY.perRiskTier * 2;
  assert.equal(state.player.researchPoints, expectedRp, 'grant size is unchanged by the additive field');
  const events = grantEvents(bus, 'research:bounty');
  assert.equal(events.length, 1);
  assert.equal(events[0].payload.granted, expectedRp);
  assert.equal(events[0].payload.quarryName, 'Vess Arando', 'payload carries the settled mission\'s quarry');

  const lines = alertLinesFor(events[0].payload);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, `+${expectedRp} research — bounty on Vess Arando`);
});

test('SHIFT-18: an unnamed bounty emits no quarryName and keeps the fieldwork wording', () => {
  const harness = boot();
  const { state, bus } = harness;
  state.player.researchedNodes = ['tech_combat_basics'];

  complete(harness, 'bounty_hunt', { riskTier: 1 });
  const events = grantEvents(bus, 'research:bounty');
  assert.equal(events.length, 1);
  assert.equal('quarryName' in events[0].payload, false, 'no invented identity on an unnamed writ');

  const lines = alertLinesFor(events[0].payload);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, `+${events[0].payload.granted} research — bounty fieldwork`);
  assert.equal(state.player.researchPoints, events[0].payload.granted);
});

test('SHIFT-18: the mining row never carries a quarry name', () => {
  const harness = boot();
  const { state, bus } = harness;
  state.player.researchedNodes = ['tech_industrial_mining'];

  complete(harness, 'mining_quota', {
    riskTier: 0,
    storyTarget: { id: 'not-a-quarry', name: 'Should Not Leak', role: 'board_writ' },
  });
  const events = grantEvents(bus, 'research:mining');
  assert.equal(events.length, 1);
  assert.equal(events[0].payload.granted, MINING.rp);
  assert.equal('quarryName' in events[0].payload, false);
});

// ── SHIFT-19 (blocked evidence) ───────────────────────────────────────────────
test('SHIFT-19: the live warDeclared payload carries no initiator fact, so the headline stays symmetric', () => {
  const bus = createBus();
  const declared = [];
  bus.on('conflict:warDeclared', (p) => declared.push(p));
  const priorBus = factions.bus;
  factions.bus = bus;
  const conflict = { tension: 90, state: 'cold' };
  try {
    factions._refreshConflictState('faction_scn:faction_dmc', conflict);
  } finally {
    factions.bus = priorBus;
  }
  assert.equal(declared.length, 1);
  assert.deepEqual(
    Object.keys(declared[0]).sort(),
    ['pairKey', 'sectorId', 'sectorName', 'sideNames', 'sides'],
    'no initiator/aggressor/declaredBy field exists on the live payload to order the headline by',
  );
  assert.deepEqual(Object.keys(conflict).sort(), ['state', 'tension'], 'the conflict record gained no initiator fact');
  assert.equal(declaredWarHeadline(declared[0]).text, 'Concord and Drift are at war.');
});
