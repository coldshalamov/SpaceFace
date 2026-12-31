// SWARM-FIRST-RUN-1 — the first Swarm run keeps its promises: real rooms on the door, picks
// in the breath, one word for a cleared round, briefs true to the room, Kiln keeping the
// moments only where she hosts the room.
// Headless, fake DOM; no wall clock.

import assert from 'node:assert/strict';
import { test } from 'node:test';

// ---------------------------------------------------------------- item 1: the door ----

import {
  ARENA_DESCRIPTIONS,
  CRUCIBLE_MODE_CARDS,
  DAILY_CARD,
  GHOST_CARD,
  SWARM_FRONT_PITCH,
  crucibleDoorArenaIds,
} from '../src/ui/screens/crucible.js';
import { TITLE_DOORS } from '../src/ui/screens/mainMenu.js';
import { createSwarmPlayFront } from '../src/ui/orrery/cruciblePreparation.js';
import { CRUCIBLE_DOOR_LAYOUT_CSS } from '../src/ui/orrery/crucible-doorLayouts.js';
import { installDom } from './helpers/mini-dom.mjs';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { SPACE_LEVEL_ARENA_IDS } from '../src/data/swarmSpaceLevels.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import {
  CRUCIBLE_ARENA_ID,
  CRUCIBLE_RULESETS,
  crucibleSetupFor,
  normalizeCrucibleRuleset,
  practiceLaunchFor,
} from '../src/ui/crucibleLaunch.js';

test('the Swarm door offers exactly three rooms', () => {
  const ids = crucibleDoorArenaIds(COMBAT_LAB_ARENAS);
  assert.deepEqual(ids, [CRUCIBLE_ARENA_ID, ...SPACE_LEVEL_ARENA_IDS],
    'three rooms replace the room row');
  assert.deepEqual(ids, ['helios_core', 'lagrange_crucible', 'cryo_drift'],
    'three rooms replace the room row');
  // Every offered room is carded, and no card is offered that the door does not list.
  assert.deepEqual(Object.keys(ARENA_DESCRIPTIONS).sort(), [...ids].sort(),
    'the door cards and the door list are the same three rooms');
  for (const gone of ['ceres_belt', 'tethys_hub', 'cinder_sluice', 'storm_lattice', 'asteroid_mill', 'the_hive']) {
    assert.ok(!ids.includes(gone), `${gone} is not on the door`);
    assert.equal(ARENA_DESCRIPTIONS[gone], undefined, `${gone} has no door card`);
  }
});

test('the Swarm door lists Swarm, Daily and Ghost and no Gauntlet', () => {
  const labels = [...CRUCIBLE_MODE_CARDS.map((c) => c.label), DAILY_CARD.label, GHOST_CARD.label];
  assert.deepEqual(labels, ['Swarm', 'Daily', 'Ghost'], 'one course replaces two');
  assert.deepEqual(CRUCIBLE_MODE_CARDS.map((c) => c.ruleset), [SWARM_RULESET], 'one course replaces two');
  assert.ok(!CRUCIBLE_RULESETS.includes('scored'), 'one course replaces two: no scored launch mapping remains');
  // A saved scored ruleset loads as Swarm at the reader, and a scored launch folds with it.
  assert.equal(normalizeCrucibleRuleset('scored'), SWARM_RULESET, 'a saved scored ruleset loads as Swarm');
  const setup = crucibleSetupFor({ starterId: 'ricochet_runner', seed: 4242, ruleset: 'scored' });
  assert.equal(setup.ok, true, JSON.stringify(setup.issues || []));
  assert.equal(setup.ruleset, SWARM_RULESET, 'a scored launch folds to Swarm');
  const line = {
    points: 10, seed: 4242,
    recordRules: { mode: 'scored', arenaId: 'helios_core' },
    acts: [{ episodeId: 1, trickId: 'bank', name: 'bank', points: 10, evidence: [{ kind: 'contact' }] }],
  };
  assert.equal(practiceLaunchFor(line)?.ruleset, SWARM_RULESET, 'a stored scored best line folds to Swarm');
});

test('the Swarm door card speaks in Kiln billing, not genre', () => {
  const swarm = CRUCIBLE_MODE_CARDS.find((c) => c.ruleset === SWARM_RULESET);
  assert.ok(swarm, 'the Swarm card is on the door');
  assert.equal(swarm.blurb, 'Madame Kiln presents: thirty rounds, no refunds.',
    'the Swarm card blurb is Kiln billing');
  assert.equal(swarm.sub, 'Kills pay Scrap. Every level, a card.',
    'the Swarm card sub states the house rule');
  for (const card of CRUCIBLE_MODE_CARDS) {
    for (const value of Object.values(card)) {
      if (typeof value !== 'string') continue;
      assert.ok(!/wave/i.test(value), `no door-card string says wave: ${value}`);
    }
  }
});

test('the title and visible Swarm front use Kiln’s billing before More opens', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const front = createSwarmPlayFront({ root: dom.document.body, pitch: SWARM_FRONT_PITCH });
  const panel = front.el.querySelector('.sf-play__panel');
  const pitch = panel.querySelector('.sf-play__pitch');
  assert.ok(!pitch.closest('[hidden]'), 'the pitch is visible on arrival');
  assert.equal(panel.querySelector('.sf-play__kicker').textContent, 'Madame Kiln presents');
  assert.equal(pitch.textContent, 'Every wreck sticks to your wrecking ball.');
  assert.doesNotMatch(Object.values(TITLE_DOORS.swarm).join(' '), /wave/i);
  assert.doesNotMatch(front.el.textContent, /wave/i);
});

test('touch and short windows give every open hull its own picture beside the launch panel', async t => {
  const { swarmDoorStarterCards, SWARM_DOOR_HULLS } = await import('../src/ui/swarmDoorTraits.js');
  const dom = installDom();
  t.after(() => dom.restore());
  dom.document.documentElement.dataset.sfMobile = '1';
  for (const count of [3, 4, 7, 10, 11]) {
    const starters = swarmDoorStarterCards([...SWARM_DOOR_HULLS.map(s => s.shipId), 'ship_saucer']).slice(0, count);
    let chosen;
    const front = createSwarmPlayFront({
      root: dom.document.body, pitch: SWARM_FRONT_PITCH,
      ship: { starters, chosen: () => chosen, choose: id => { chosen = id; } },
    });
    const stage = front.el.querySelector('.sf-play-ship');
    assert.ok(stage.parentNode === front.el);
    assert.equal(front.el.querySelector('.sf-play__pitch').textContent, SWARM_FRONT_PITCH);
    const buttons = stage.querySelectorAll('.k-word');
    assert.equal(buttons.length, count);
    for (const [i, button] of [...buttons].entries()) {
      button.click();
      assert.equal(chosen, starters[i].starterId);
      assert.equal(button.getAttribute('aria-pressed'), 'true');
      const picture = button.querySelector('img').src;
      assert.ok(picture.includes(starters[i].shipId));
      assert.equal(stage.querySelector('.sf-play-ship__hero img').src, picture);
    }
    front.dispose();
  }
  assert.doesNotMatch(CRUCIBLE_DOOR_LAYOUT_CSS, /sf-play__go\s*\{[^}]*position:\s*fixed/);
});

// ------------------------------------------------------------------- item 2: purse ----

import { createPilotCardsView } from '../src/ui/pilotCards.js';
import { createGameState } from '../src/core/gameState.js';
import { runXpForLevel } from '../src/core/runState.js'; // fh2-feel-swarm-curve-19 table (was RUN_XP_LEVEL_BASE)
import { runSession } from '../src/systems/runSession.js';

class FakeEl {
  constructor(tag, doc) {
    this.tagName = tag; this.doc = doc || null; this.children = [];
    this.className = ''; this.dataset = {}; this.style = { setProperty: () => {}, width: '' };
    this.styleProps = {}; this.hidden = false; this.textContent = '';
    this.attrs = {}; this.focused = false; this.parentNode = null;
  }
  set className(v) { this._className = v; }
  get className() { return this._className || ''; }
  // The card screen builds its layout through the kit primitives, which add classes
  // with classList, so the fake element has to speak it (synced with className).
  get classList() {
    const el = this;
    const set = () => new Set((el._className || '').split(/\s+/).filter(Boolean));
    const save = (s) => { el._className = [...s].join(' '); };
    return {
      add: (...cs) => { const s = set(); cs.forEach((c) => s.add(c)); save(s); },
      remove: (...cs) => { const s = set(); cs.forEach((c) => s.delete(c)); save(s); },
      contains: (c) => set().has(c),
      toggle: (c, force) => {
        const s = set();
        const on = force === undefined ? !s.has(c) : !!force;
        if (on) s.add(c); else s.delete(c);
        save(s);
        return on;
      },
    };
  }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  append(...nodes) { for (const n of nodes) if (typeof n !== 'string') this.appendChild(n); }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; }
  replaceChildren(...nodes) { this.children = nodes; for (const n of nodes) n.parentNode = this; }
  prepend(n) { this.children.unshift(n); n.parentNode = this; }
  remove() {}
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener() {}
  removeEventListener() {}
  focus() {}
  querySelectorAll(sel) {
    const out = [];
    const walk = (el) => { for (const c of el.children) { if (sel === 'button' && c.tagName === 'button') out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  all(fn) {
    const out = [];
    const walk = (el) => { for (const c of el.children) { if (fn(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}

function fakeDoc() {
  const doc = {
    createElement: (t) => new FakeEl(t, doc),
    getElementById: () => null,
    activeElement: null,
    addEventListener() {}, removeEventListener() {},
    head: null, body: null, documentElement: null,
  };
  doc.head = new FakeEl('head', doc);
  doc.body = new FakeEl('body', doc);
  doc.documentElement = new FakeEl('html', doc);
  return doc;
}

function cardsState({ credits = 32, price = 150 } = {}) {
  const state = createGameState(47);
  state.mode = 'flight';
  state.ui.screenStack = [];
  void price;
  state.run = {
    kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 2, seed: 47, level: 2, credits,
    pilot: {
      nodes: [], points: { gunner: 0, bruiser: 0, rigger: 0 }, banked: 1,
      offer: { cards: ['gunner_hollow_point', 'bruiser_billiards', 'evolution_orbital_saw'], rerolls: 0 },
    },
  };
  return state;
}

test('a reward screen never leads with a shortfall line', () => {
  const state = cardsState({ credits: 32 });
  const doc = fakeDoc();
  const host = doc.createElement('div');
  const view = createPilotCardsView({
    state, bus: { on: () => () => {}, emit() {} }, host, doc,
    mode: 'screen', now: () => 1000, onClose: () => {},
  });
  assert.equal(view.hand.canReroll, false, 'the purse really is short of the re-roll');
  assert.equal(view.elements.purse.textContent, '32 Scrap',
    'the purse reads the balance, never the shortfall');
  assert.equal(view.elements.purse.className, 'pc__purse', 'no shortfall styling leads the screen');
  // The price still lives on the re-roll word itself.
  assert.equal(view.elements.rerollPrice.textContent, '150 Scrap');
  view.destroy();
});

test('a Swarm level-up banks mid-flight and the hand is dealt in the breath', () => {
  const state = createGameState(99);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  runSession.init({ state, bus });
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 99 });
  for (const [expectedPhase, nextPhase] of [['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'], ['wave_intro', 'active']]) {
    bus.emit('run:transitionRequested', { expectedPhase, nextPhase, reason: 'test', tick: 0 });
  }

  bus.emit('run:awardRequested', { xp: runXpForLevel(2), reason: 'kill', wave: 1 });
  assert.equal(state.run.level, 2, 'the level really rises');
  assert.equal(state.run.pilot.banked, 1, 'the pick is banked at once');
  assert.equal(state.run.pilot.offer, null, 'mid-flight: no hand is dealt or shown');
  assert.equal(emitted.filter((e) => e.event === 'run:pilotOffered').length, 0,
    'the offer event waits for the round boundary');

  bus.emit('run:transitionRequested', { expectedPhase: 'active', nextPhase: 'cleanup', reason: 'wave_clear', tick: 1 });
  assert.equal(state.run.pilot.offer, null, 'cleanup is still the clear beat, not the pick');
  bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'draft', reason: 'draft_open', tick: 2 });
  assert.ok(Array.isArray(state.run.pilot.offer?.cards), 'the breath deals the waiting hand');
  assert.ok(state.run.pilot.offer.cards.length > 0, 'the dealt hand has a real card');
  assert.equal(emitted.filter((e) => e.event === 'run:pilotOffered').length, 1,
    'the first offer lands in the breath');
  runSession.destroy();
});

// ------------------------------------------------------------- item 3: Round, not Wave ----

import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalAnnounce } from '../src/systems/survivalAnnounce.js';

const LINE_EVENTS = new Set(['voice:say', 'alert']);

function announceBoot({ ruleset = null } = {}) {
  const state = createGameState(7);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const run = createRunState({ kind: 'survival', seed: 7 });
  run.arenaId = 'helios_core';
  run.phase = 'active';
  run.wave = 1;
  if (ruleset) run.ruleset = ruleset;
  state.run = run;
  survivalAnnounce.init({ state, bus, helpers: {} });
  const plan = planWave({ seed: 7, arenaId: 'helios_core', wave: 1, act: 0, difficulty: 1, mutators: [], buildSummary: null });
  emitted.length = 0;
  bus.emit('run:wavePlanned', { wave: 1, plan });
  bus.emit('run:waveStarted', { wave: 1, tick: 1 });
  emitted.length = 0;
  return {
    state, bus,
    texts: () => emitted.filter((e) => LINE_EVENTS.has(e.event)).map((e) => e.payload.text),
  };
}

test('the round-one tally is the only clear surface in Swarm', () => {
  const h = announceBoot({ ruleset: 'swarm' });
  h.bus.emit('run:waveCleared', { wave: 1, killed: 10, admitted: 10, completionKind: 'cohort' });
  const texts = h.texts();
  assert.deepEqual(texts, [], 'the neutral announcer leaves the clear to Kiln');
});

// ------------------------------------------------------- item 4: briefs true to the room ----

import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { swarmCastFor } from '../src/data/swarmCourseCast.js';
import { FOUNDRY_START_PRESS_ID } from '../src/data/foundryHall.js';
import { planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { SWARM_MIN_ARRIVAL_WU } from '../src/data/swarmMode.js';
import { foundryPressApproachPoint, prepareFoundryPressApproach } from '../src/systems/foundryGate.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { SURVIVAL_ARENAS } from '../src/data/survivalArenas.js';

test('round 4 asks for a haul of eight in every room; only the Foundry cast carries the press route', () => {
  // SWARM-ONE-ROUND-AUTHORITY-1 — rounds 1-5 are unified: same question, same twist, same
  // answer verb in every arena. The Foundry's only difference is the cast's press approaches.
  const foundry = swarmCourseFor(4, 'helios_core');
  assert.equal(foundry.twist, 'One Bruiser. Bring eight.');
  assert.equal(foundry.question, 'Eight aboard, then let go.');
  assert.equal(foundry.answerVerb, 'throw');
  const foundryCast = swarmCastFor(4, 'helios_core');
  const tethysCast = swarmCastFor(4, 'tethys_hub');
  assert.equal(foundryCast.answer, 'Let go of a big haul at the Bruiser, or throw it into the press');
  assert.equal(tethysCast.answer, 'Let go of a big haul at the Bruiser');
  assert.deepEqual(foundryCast.packages, tethysCast.packages);
  assert.ok(foundryCast.pressApproaches, 'the Foundry cast keeps the press routing');
  assert.equal(tethysCast.pressApproaches, undefined, 'no other room routes through the press');
  for (const { id: arenaId } of SURVIVAL_ARENAS) {
    const row = swarmCourseFor(4, arenaId);
    assert.equal(row.twist, foundry.twist, `${arenaId} round 4 says one Bruiser, bring eight`);
    assert.equal(row.question, foundry.question, `${arenaId} round 4 asks for eight aboard, let go`);
    assert.equal(row.answerVerb, 'throw', `${arenaId} verb is throw`);
    assert.ok(!/lane/i.test(row.twist), `${arenaId} twist claims no lane: ${row.twist}`);
    assert.ok(!/lane/i.test(row.question), `${arenaId} question claims no lane: ${row.question}`);
    assert.equal(row.name, 'Mind the Gap', `${arenaId} keeps the course name`);
  }
  assert.equal(swarmCourseFor(4).twist, 'One Bruiser. Bring eight.');
  for (const wave of [1, 2, 3, 5]) {
    assert.equal(swarmCourseFor(wave, 'the_hive').twist, swarmCourseFor(wave).twist,
      `round ${wave} is true everywhere already`);
  }
});

test('Foundry round 4 seats both rivers at their partition doors and routes past the live press', () => {
  const seed = 73311;
  const state = createGameState(seed);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  Object.assign(state.run, { phase: 'active', arenaId: 'helios_core', wave: 4 });
  const pilot = { id: 'pilot', type: 'ship', alive: true, radius: 14, pos: { x: -1900, z: -2200 } };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  const hall = ensureFoundryHall(state);
  const press = hall.presses.find((p) => p.id === FOUNDRY_START_PRESS_ID);
  const ram = planFoundryToys({ phase: 'idle', at: hall.at, lane: { x: 1, z: 0 },
    across: { x: 0, z: 1 }, spin: 0, wave: 4, seed, hall }).find(toy => toy.ram);
  // Round four uses the already-installed hall after the pilot moves in the earlier rounds.
  pilot.pos = { x: hall.start.x - 100, z: hall.start.z + 320 };

  const bus = createBus();
  const spawned = [];
  const waves = Object.create(survivalWave);
  waves.init({ state, bus, helpers: {
    spawnBudget: makeBudgetApi(state),
    spawnEntity(spec) {
      const entity = { ...spec, id: String(state.nextEntityId++), alive: true };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      if (entity.data?.runCohort === 'survival') spawned.push(entity);
      return entity;
    },
  } });
  let answer;
  const batches = [];
  bus.on('encounter:castAnnounced', (payload) => { answer = payload.answer; });
  bus.on('run:waveMaterialized', ({ gateGroup, enemyId, admitted, tick }) => {
    batches.push([tick, gateGroup, enemyId, admitted]);
  });
  const plan = planWave({ seed, arenaId: 'helios_core', wave: 4, mode: 'swarm', playerOrigin: pilot.pos });
  try {
    bus.emit('run:wavePlanned', { wave: 4, plan });
    bus.emit('run:waveStarted', { wave: 4 });
    assert.equal(answer, 'Let go of a big haul at the Bruiser, or throw it into the press');
    // Round 4 is the big-haul round everywhere: two Wasp rivers on the diagonals and a Tug, ten bodies in all.
    // The heaviest ship, the armored Bruiser, comes last.
    assert.equal(spawned.length, 5, 'tick 0 fields the first river');
    for (let i = 0; i < 160; i++) {
      state.tick += 1;
      state.simTime += 1 / 60;
      waves.update();
    }
    assert.equal(spawned.length, 10);
    assert.deepEqual(batches, [
      [0, 'diagonal_a', 'wasp_swarmer', 5],
      [80, 'diagonal_b', 'wasp_swarmer', 4],
      [160, 'front', 'load_tug', 1],
    ]);

    const routes = swarmCastFor(4, 'helios_core').pressApproaches;
    const left = routes.diagonal_a.offset;
    const right = routes.diagonal_b.offset;
    const riverWasps = spawned.filter((ship) => ship.data.swarmGateGroup === 'diagonal_a' || ship.data.swarmGateGroup === 'diagonal_b');
    assert.ok(Math.hypot(left.x - right.x, left.z - right.z) >= 2 * Math.max(...riverWasps.map(ship => ship.radius)),
      'the two approaches leave room for both hulls at the press mouth');
    for (const [gate, side, packSize] of [['diagonal_a', -1, 5], ['diagonal_b', 1, 4]]) {
      const door = hall.doors.find((d) => d.id === routes[gate].doorId);
      const pack = spawned.filter((ship) => ship.data.swarmGateGroup === gate);
      assert.equal(pack.length, packSize, `${gate} fields its river`);
      for (const ship of pack) {
        assert.equal(door.normal.x, -side);
        assert.ok(Math.hypot(ship.pos.x - pilot.pos.x, ship.pos.z - pilot.pos.z) >= SWARM_MIN_ARRIVAL_WU);
        assert.ok(Math.abs(ship.pos.x - door.pos.x) <= 220 && Math.abs(ship.pos.z - door.pos.z) < 80);
        const next = {};
        // Every leg of the authored route: the pack turns below the press's throat and arrives
        // at the ram's mouth, not through a column. The final leg is the same for both doors.
        for (let i = 0; i <= routes[gate].via.length; i++) {
          assert.equal(foundryPressApproachPoint(state, ship, next), true, `${gate} leg ${i + 1}`);
          ship.pos = { ...next };
        }
        assert.ok(Math.sign(next.x - press.pos.x) === side);
        assert.ok(Math.hypot(next.x - press.pos.x, next.z - press.pos.z) + 16 <= 120);
        const approach = prepareFoundryPressApproach(state, routes[gate], ship.radius);
        assert.ok(approach.clear(next, ram.anvil), `${gate} pack must have a clear path past the press column`);
        const pilotToPack = { x: next.x - hall.start.x, z: next.z - hall.start.z };
        assert.ok(pilotToPack.z > 0 && next.z < ram.anvil.z, `${gate} pack should be between the start and the anvil`);
        const shoveX = next.x + pilotToPack.x / pilotToPack.z * (ram.anvil.z - next.z);
        assert.ok(Math.abs(shoveX - ram.anvil.x) < ram.anvilRadius, `${gate} shove must cross the lethal disc`);
        assert.ok(approach.clear(next, { x: shoveX, z: ram.anvil.z }), `${gate} shove must clear the hall solids`);
        assert.equal(foundryPressApproachPoint(state, ship, next), false, 'arrived ships return to normal pursuit');
      }
    }
  } finally {
    waves.destroy();
  }
});

// ------------------------------------------------- item 4b: Kiln hosts the room, only ----

import { kilnHostsArena } from '../src/data/swarmJuice.js';

test('Kiln hosts the Foundry alone; "my room" plays nowhere else', () => {
  assert.equal(kilnHostsArena('helios_core'), true);
  for (const arenaId of ['lagrange_crucible', 'cinder_sluice', 'cryo_drift', 'storm_lattice', 'asteroid_mill', 'the_hive', null]) {
    assert.equal(kilnHostsArena(arenaId), false, `${arenaId} is not Kiln's room`);
  }
});

// --------------------------------------------------- item 5: Kiln keeps the moments ----

import { kilnMomentLine, kilnOpenLine } from '../src/data/swarmJuice.js';

test('Kiln\'s moment lines are dry, eight words or fewer, and deterministic', () => {
  for (const kind of ['start', 'clear']) {
    for (let wave = 1; wave <= 30; wave++) {
      const get = () => kind === 'start' ? kilnOpenLine(swarmCourseFor(wave).name) : kilnMomentLine(kind, { wave });
      const line = get();
      if (kind === 'start' && (wave === 1 || wave % 5 === 0)) {
        assert.equal(line, null);
        continue;
      }
      assert.ok(line);
      assert.equal(get(), line, `${kind} r${wave} is stable`);
      assert.ok(line.split(/\s+/).length <= 8, `${kind} r${wave} is eight words or fewer: ${line}`);
    }
  }
  assert.equal(kilnOpenLine(swarmCourseFor(1).name), null, 'Kiln saves her round-one line for the clear');
  assert.equal(kilnMomentLine('clear', { wave: 1 }), 'Pick a card, darling.');
  assert.ok(kilnMomentLine('clear', { wave: 2 }), 'later rounds keep their clear line');
  assert.equal(kilnOpenLine(swarmCourseFor(5).name), null, 'a boss round has its own billing');
});

// The host plate rides the beat on the glass (headless fake DOM, the juice lane harness).
class DomEl {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.parentNode = null; this.className = '';
    this.hidden = false; this.dataset = {}; this.style = {}; this.textContent = ''; this.isConnected = true;
  }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this);
    this.parentNode = null;
  }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  setAttribute() {}
}

function juiceBoot({ arenaId = 'the_hive', wave = 2 } = {}) {
  const body = new DomEl('body');
  globalThis.document = {
    body, head: new DomEl('head'),
    createElement: (t) => new DomEl(t),
    getElementById: () => null,
    documentElement: { getAttribute: () => null },
  };
  const handlers = new Map();
  const bus = { on: (e, fn) => { handlers.set(e, fn); return () => handlers.delete(e); } };
  const state = {
    simTime: 10, mode: 'flight', settings: {}, ui: {},
    run: { kind: 'survival', phase: 'active', ruleset: 'swarm', wave, arenaId },
  };
  return import('../src/ui/swarmJuiceHud.js').then(({ swarmJuiceHud }) => {
    swarmJuiceHud.init({ state, bus, helpers: {} });
    const emit = (e, p) => handlers.get(e)(p);
    const tick = (dt = 0.1) => { state.simTime += dt; swarmJuiceHud.update(dt, state); };
    tick(0);
    return { swarmJuiceHud, emit, tick, dom: swarmJuiceHud._dom, state };
  });
}

test('the first round title says once what the replaced run paid', async (t) => {
  const h = await juiceBoot({ wave: 1 });
  t.after(() => h.swarmJuiceHud.destroy());
  const title = (telemetry, started) => {
    h.state.run.telemetry = { startWave: 1, ...telemetry };
    if (started) h.emit('run:started', started);
    h.emit('swarm:roundSlam', { wave: 1, boss: null, newcomer: null });
    h.tick();
    assert.equal(h.dom.title.hidden, false);
    const line = h.dom.titleLine.hidden ? '' : h.dom.titleLine.textContent;
    h.tick(3);
    h.tick();
    return line;
  };
  assert.equal(title({}, { replacedPaid: 9000 }), 'Last run paid 9,000 Scrap.');
  assert.equal(title({}), '', 'only once');
  assert.equal(title({ plainShip: true }, { replacedPaid: 40 }), 'Last run paid 40 Scrap. Plain ship. No upgrades.');
  assert.equal(title({}, {}), '', 'a run that replaced nothing says nothing');
});

test('the host plate rides the round start and clear only', async (t) => {
  const h = await juiceBoot({ wave: 2 });
  t.after(() => h.swarmJuiceHud.destroy());

  // Round start carries the room's tactic. Kiln waits for the fight.
  const tactic = swarmCourseFor(2, h.state.run.arenaId).twist;
  h.emit('swarm:roundSlam', { wave: 2, boss: null, newcomer: null, tactic });
  h.tick();
  assert.equal(h.dom.title.hidden, false, 'the title shows');
  assert.equal(h.dom.titleKicker.textContent, 'Round 2');
  assert.equal(h.dom.titleLine.hidden, false);
  assert.equal(h.dom.titleLine.textContent, tactic);
  h.tick(3.2);

  // The boss: the billing stands alone.
  h.emit('swarm:bossIntro', { name: 'Iron Maw', line: 'It swallows your throws.', wave: 5 });
  h.tick(.4);
  assert.equal(h.dom.title.hidden, false);
  assert.deepEqual(h.dom.title.children.map(c => c.textContent), ['Iron Maw', 'Round 5', 'It swallows your throws.']);
  h.tick(2);

  // The clear: her line rides the tally.
  h.emit('swarm:roundClear', { wave: 2, tally: [{ id: 'kills', label: 'Kills', value: '12' }] });
  h.tick();
  assert.equal(h.dom.tally.hidden, false, 'the tally shows');
  assert.equal(h.dom.tallyKiln.root.hidden, false, 'the host plate rides the clear');
  assert.equal(h.dom.tallyKiln.line.textContent, '"Second helping. Still hungry?"');
});

test('the Choir signs off once unless the Forge silenced Kiln for that round', async (t) => {
  const h = await juiceBoot({ wave: 23, arenaId: 'helios_core' });
  t.after(() => h.swarmJuiceHud.destroy());
  const clear = { wave: 23, tally: [{ id: 'kills', label: 'Kills', value: '16' }] };
  h.emit('swarm:roundClear', clear);
  h.tick();
  assert.equal(h.dom.tallyKiln.line.textContent, '"No encore."');
  h.state.run.telemetry = { kilnSilentUntilWave: 23 };
  h.emit('swarm:roundClear', clear);
  h.tick();
  assert.equal(h.dom.tally.hidden, false);
  assert.equal(h.dom.tallyKiln.root.hidden, true);
});
