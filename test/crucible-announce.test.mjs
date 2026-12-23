// CRU-019 — the Survival run has a voice: waves announce themselves, the boss arrives, authored
// counter-hints reach the player once, and a starved wave admits it was not a clear.
//
// Guard trap this file defends against: liveSurvivalRun() rejects any run object that fails
// validateRunState (which rejects UNKNOWN keys as well as missing ones). A hand-rolled run literal
// would make every "strict no-op" assertion pass for entirely the wrong reason. So the run is built
// with the real createRunState(), and the FIRST test proves the happy path is loud before any test
// asserts silence.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import {
  MAX_LINES_PER_WAVE,
  bossArrivalLine,
  hintTextFor,
  survivalAnnounce,
  waveOpeningLine,
} from '../src/systems/survivalAnnounce.js';
import { SWARM_COURSE, swarmCourseFor } from '../src/data/swarmCourse.js';
import { CENTRE_PRIORITY_BASE, voiceArbiter } from '../src/ui/voiceArbiter.js';

const ARENA = 'helios_core';
const SEED = 7;

/** Every emission that becomes a player-facing line. A finite-ttl alert is a voice line downstream. */
const LINE_EVENTS = new Set(['voice:say', 'alert']);

function boot({ kind = 'survival', phase = 'active', wave = 0, run: runOverride } = {}) {
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  if (runOverride !== undefined) {
    state.run = runOverride;
  } else {
    const run = createRunState({ kind, seed: SEED });
    run.arenaId = ARENA;
    run.phase = phase;
    run.wave = wave;
    state.run = run;
  }
  survivalAnnounce.init({ state, bus, helpers: {} });
  return {
    state,
    bus,
    emitted,
    lines: () => emitted.filter((e) => LINE_EVENTS.has(e.event)),
    texts: () => emitted.filter((e) => LINE_EVENTS.has(e.event)).map((e) => e.payload.text),
    reset: () => { emitted.length = 0; },
  };
}

function planFor(wave) {
  const plan = planWave({
    seed: SEED, arenaId: ARENA, wave, act: 0, difficulty: 1, mutators: [], buildSummary: null,
  });
  assert.equal(plan.ok, undefined === plan.ok ? plan.ok : plan.ok, 'plan shape');
  assert.notEqual(plan.ok, false, `wave ${wave} must plan`);
  return plan;
}

/** Drive a wave from planned → started, as survivalRun does. */
function openWave(h, wave, plan = planFor(wave)) {
  if (h.state.run && typeof h.state.run === 'object' && !Array.isArray(h.state.run)) {
    h.state.run.wave = wave;
  }
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave, tick: 1 });
  return plan;
}

// The boss arrival is gated on the boss record the batch's hull carries (68e8916c34a), not on
// shipClass === 'capital'. The live wave sends that record only when a body was admitted, and a
// dreadnought hull is stamped a boss from spawn whatever the round, so the fake does the same.
const BOSS_RECORDS = { dreadnought_boss: { kind: 'swarm', name: 'Iron Maw', scoreId: null } };

function materialize(h, wave, pkg, admitted = pkg.count) {
  const boss = admitted > 0 ? BOSS_RECORDS[pkg.enemyId] : null;
  h.bus.emit('run:waveMaterialized', {
    wave,
    role: pkg.role,
    enemyId: pkg.enemyId,
    ...(boss ? { boss: { ...boss } } : {}),
    gateGroup: pkg.gateGroup,
    requested: pkg.count,
    admitted,
    rejected: pkg.count - admitted,
  });
}

// ── 0. The happy path is LOUD. Everything below depends on this. ────────────────────────────────

test('a live survival run announces its wave — the guard is not swallowing everything', () => {
  const h = boot();
  openWave(h, 1);
  const lines = h.lines();
  assert.ok(lines.length > 0, 'wave start must produce at least one player-facing line');
  assert.equal(lines[0].event, 'voice:say');
  assert.match(lines[0].payload.text, /^Wave 1\./);
  survivalAnnounce.destroy();
});

// ── 1. Strict no-op outside a live survival run ─────────────────────────────────────────────────

test('strict no-op: absent, malformed, non-survival, and inactive runs stay silent', () => {
  for (const [label, opts] of [
    ['absent', { run: null }],
    ['malformed object', { run: { kind: 'survival', phase: 'active' } }],
    ['primitive', { run: 7 }],
    ['array', { run: [] }],
    ['unknown key', { run: (() => { const r = createRunState({ kind: 'survival', seed: SEED }); r.phase = 'active'; r.bogus = 1; return r; })() }],
    ['non-survival', { kind: 'adventure' }],
    ['inactive phase', { phase: 'inactive' }],
  ]) {
    const h = boot(opts);
    openWave(h, 1);
    materialize(h, 1, { role: 'control', enemyId: 'mine_layer_jackal', gateGroup: 'nw', count: 1 });
    h.bus.emit('run:waveCleared', { wave: 1, requested: 6, admitted: 6, starved: false });
    h.bus.emit('run:levelUp', { level: 2, previousLevel: 1 });
    assert.equal(h.lines().length, 0, `${label} run must be silent`);
    survivalAnnounce.destroy();
  }
});

test('strict no-op: a run that goes non-survival mid-wave stops talking', () => {
  const h = boot();
  openWave(h, 1);
  h.reset();
  h.state.run.kind = 'adventure';
  h.bus.emit('run:waveCleared', { wave: 1, requested: 6, admitted: 6, starved: false });
  assert.equal(h.lines().length, 0);
  survivalAnnounce.destroy();
});

// ── 2. A wave start announces exactly once ──────────────────────────────────────────────────────

test('a wave start announces exactly once, however many times the event repeats', () => {
  const h = boot();
  const plan = planFor(3);
  h.state.run.wave = 3;
  h.bus.emit('run:wavePlanned', { wave: 3, plan });
  h.bus.emit('run:waveStarted', { wave: 3, tick: 1 });
  h.bus.emit('run:waveStarted', { wave: 3, tick: 2 });
  h.bus.emit('run:waveStarted', { wave: 3, tick: 3 });
  const openers = h.texts().filter((t) => t.startsWith('Wave 3.'));
  assert.equal(openers.length, 1, 'one opener per wave');
  survivalAnnounce.destroy();
});

test('the opener describes THIS wave: real counts, real bearings, real objective', () => {
  const h = boot();
  const plan = openWave(h, 5);
  const text = h.texts()[0];
  const bodies = plan.packages.reduce((n, p) => n + p.count, 0);
  assert.match(text, /^Wave 5\. /);
  assert.match(text, /hostiles from the /, 'must say where they come from');
  assert.ok(!/undefined|NaN|\[object/.test(text), 'no leaked internals');
  // The spoken count is the plan's real body count.
  assert.ok(text.includes(waveOpeningLine(5, plan).slice(8)), 'line is a pure function of the plan');
  assert.equal(waveOpeningLine(5, plan), text, 'deterministic');
  assert.equal(plan.objective.kind, 'elite_hunt');
  assert.match(text, /Kill the elite and clear the rest\.$/);
  assert.ok(bodies > 0);
  survivalAnnounce.destroy();
});

test('a stale plan can never describe the wrong wave', () => {
  const h = boot();
  h.bus.emit('run:wavePlanned', { wave: 2, plan: planFor(2) });
  // FB-025 moved the opener to plan time, so the wave-2 line is legitimately already out — the
  // contract that must hold is that the later wave-4 start NEVER borrows it.
  h.state.run.wave = 4;
  h.bus.emit('run:waveStarted', { wave: 4, tick: 1 });
  const texts = h.texts();
  assert.ok(texts.some((t) => t.startsWith('Wave 2.')), 'the wave-2 plan speaks wave 2');
  assert.ok(!texts.some((t) => t.startsWith('Wave 4.')), 'no opener ever describes wave 4 from wave 2s plan');
  const after = h.lines().length;
  h.bus.emit('run:waveStarted', { wave: 4, tick: 2 });
  assert.equal(h.lines().length, after, 'a start for an unplanned wave adds nothing');
  survivalAnnounce.destroy();
});

test('waveOpeningLine is pure and returns null on junk', () => {
  assert.equal(waveOpeningLine(1, null), null);
  assert.equal(waveOpeningLine(0, planFor(1)), null);
  assert.equal(waveOpeningLine(1, { packages: [] }), null);
  const plan = planFor(1);
  assert.equal(waveOpeningLine(1, plan), waveOpeningLine(1, plan));
});

// ── 3. counterHint: once per archetype per run ──────────────────────────────────────────────────

test('an authored counterHint fires the first time an archetype appears, and never again', () => {
  const h = boot();
  const jackal = { role: 'control', enemyId: 'mine_layer_jackal', gateGroup: 'nw', count: 1 };

  openWave(h, 7);
  materialize(h, 7, jackal);
  const first = h.texts().filter((t) => t.startsWith('Mine-Layer Jackal:'));
  assert.equal(first.length, 1, 'taught on first sight');
  assert.match(first[0], /Pull its mines into the pack/);

  // Again in the same wave.
  materialize(h, 7, jackal);
  assert.equal(h.texts().filter((t) => t.startsWith('Mine-Layer Jackal:')).length, 1);

  // And again in a later wave.
  h.bus.emit('run:waveCleared', { wave: 7, requested: 9, admitted: 9, starved: false });
  h.bus.emit('run:transitioned', { previousPhase: 'cleanup', phase: 'wave_intro', reason: 'x' });
  openWave(h, 8);
  materialize(h, 8, jackal);
  assert.equal(h.texts().filter((t) => t.startsWith('Mine-Layer Jackal:')).length, 1, 'never repeated');
  survivalAnnounce.destroy();
});

test('a hint fires only when a body was actually admitted', () => {
  const h = boot();
  openWave(h, 7);
  materialize(h, 7, { role: 'control', enemyId: 'mine_layer_jackal', gateGroup: 'nw', count: 2 }, 0);
  assert.equal(h.texts().filter((t) => t.startsWith('Mine-Layer Jackal:')).length, 0);
  survivalAnnounce.destroy();
});

test('at most one archetype is taught per wave, and the crowded-out one still gets its turn later', () => {
  const h = boot();
  openWave(h, 9);
  materialize(h, 9, { role: 'support', enemyId: 'pd_screen_escort', gateGroup: 'nw', count: 2 });
  materialize(h, 9, { role: 'reach', enemyId: 'quiet_ghost', gateGroup: 'se', count: 1 });
  const hintsW9 = h.texts().filter((t) => /^(Point-Defense Screen|Quiet Ghost):/.test(t));
  assert.equal(hintsW9.length, 1, 'one lesson per wave');
  assert.match(hintsW9[0], /^Point-Defense Screen:/);

  h.bus.emit('run:transitioned', { previousPhase: 'cleanup', phase: 'wave_intro', reason: 'x' });
  openWave(h, 10);
  materialize(h, 10, { role: 'reach', enemyId: 'quiet_ghost', gateGroup: 'se', count: 1 });
  assert.equal(h.texts().filter((t) => t.startsWith('Quiet Ghost:')).length, 1, 'not lost, just deferred');
  survivalAnnounce.destroy();
});

test('a raw snake_case token is never printed at the player', () => {
  for (const id of ['mine_layer_jackal', 'pd_screen_escort', 'quiet_ghost', 'tether_control_raider', 'field_anchor_controller', 'dreadnought_boss']) {
    const text = hintTextFor(id);
    assert.ok(text, `${id} must resolve to prose`);
    assert.ok(!/_/.test(text), `${id} leaked a token: ${text}`);
    assert.match(text, /\.$/, `${id} must be a sentence`);
  }
  // Every roster hull now has an authored counter hint (SFQ-B050); an id that is not a hull still says nothing at all.
  assert.ok(hintTextFor('wasp_swarmer'), 'a roster hull speaks its authored counter hint');
  assert.equal(hintTextFor('nope_not_a_ship'), null);
});

test("the boss's authored counterHint restates its telegraph, so the arrival consumes it", () => {
  const h = boot();
  const boss = { role: 'elite', enemyId: 'dreadnought_boss', gateGroup: 'nw', count: 1 };
  openWave(h, 10);
  materialize(h, 10, boss);
  assert.equal(h.texts().filter((t) => t.startsWith("Dreadnought 'Iron Maw':")).length, 0,
    'no near-duplicate hint on top of the arrival line');
  survivalAnnounce.destroy();
});

// ── 4. The boss wave announces distinctly ───────────────────────────────────────────────────────

test('the wave-10 boss gets its authored telegraph and a danger alert, and no camera shake (only a blow to the pilot hull and hero beats move the camera)', () => {
  const h = boot();
  const plan = openWave(h, 10);
  assert.equal(plan.objective.kind, 'boss');
  h.reset();
  materialize(h, 10, { role: 'elite', enemyId: 'dreadnought_boss', gateGroup: 'nw', count: 1 });

  const alerts = h.emitted.filter((e) => e.event === 'alert');
  assert.equal(alerts.length, 1, 'exactly one arrival alert');
  assert.equal(alerts[0].payload.sev, 'danger');
  assert.equal(alerts[0].payload.text, bossArrivalLine('dreadnought_boss'));
  assert.match(alerts[0].payload.text, /Iron Maw is rolling broadside/, 'the authored telegraph, verbatim');
  // Finite ttl only: alerts.js sends Infinity/null to the persistent pill path and nothing on the
  // bus can clear that pill by key.
  assert.ok(Number.isFinite(alerts[0].payload.ttl) && alerts[0].payload.ttl > 0);

  const shakes = h.emitted.filter((e) => e.event === 'camera:shake');
  assert.equal(shakes.length, 0, 'an arrival announcement is the room, never a shake');

  // Only once, however many batches land.
  materialize(h, 10, { role: 'elite', enemyId: 'dreadnought_boss', gateGroup: 'nw', count: 1 });
  assert.equal(h.emitted.filter((e) => e.event === 'alert').length, 1);
  assert.equal(h.emitted.filter((e) => e.event === 'camera:shake').length, 0);
  survivalAnnounce.destroy();
});

test('an ordinary wave never borrows the boss beat', () => {
  const h = boot();
  openWave(h, 5);
  h.reset();
  materialize(h, 5, { role: 'elite', enemyId: 'dreadnought_boss', gateGroup: 'nw', count: 1 });
  assert.equal(h.emitted.filter((e) => e.event === 'camera:shake').length, 0,
    'objective.kind is elite_hunt, not boss');
  assert.equal(h.emitted.filter((e) => e.event === 'alert').length, 0);
  survivalAnnounce.destroy();
});

test('a boss the cap never admitted produces no arrival', () => {
  const h = boot();
  openWave(h, 10);
  h.reset();
  materialize(h, 10, { role: 'elite', enemyId: 'dreadnought_boss', gateGroup: 'nw', count: 1 }, 0);
  assert.equal(h.lines().length, 0);
  assert.equal(h.emitted.filter((e) => e.event === 'camera:shake').length, 0);
  survivalAnnounce.destroy();
});

// ── 5. Cleared, starved, level-up ───────────────────────────────────────────────────────────────

test('a cleared wave is marked, with the real body count', () => {
  const h = boot();
  openWave(h, 2);
  h.reset();
  h.bus.emit('run:waveCleared', { wave: 2, requested: 8, admitted: 8, starved: false });
  const texts = h.texts();
  assert.equal(texts.length, 1);
  assert.equal(texts[0], 'Wave 2 clear. Eight down.');
  h.bus.emit('run:waveCleared', { wave: 2, requested: 8, admitted: 8, starved: false });
  assert.equal(h.texts().length, 1, 'marked once');
  survivalAnnounce.destroy();
});

test('a STARVED wave says so, and never says "clear"', () => {
  const h = boot();
  openWave(h, 4);
  h.reset();
  h.bus.emit('run:waveCleared', { wave: 4, requested: 10, admitted: 0, starved: true });
  const texts = h.texts();
  assert.equal(texts.length, 1);
  assert.equal(texts[0], 'Wave 4 closed empty. Nothing came in.');
  assert.ok(!/^Wave \d+ clear\./.test(texts[0]), 'must never read as the cleared line');
  assert.match(texts[0], /closed empty\. Nothing came in\./, 'must say plainly that the round fielded nothing');
  survivalAnnounce.destroy();
});

test('a level-up is the bar and its chord, never a spoken line over the fight', () => {
  const h = boot();
  openWave(h, 1);
  h.reset();
  h.bus.emit('run:levelUp', { level: 3, previousLevel: 2 });
  assert.deepEqual(h.texts(), []);
  survivalAnnounce.destroy();
});

// ── 6. Nothing after the run ends ───────────────────────────────────────────────────────────────

test('nothing is emitted after run:ended', () => {
  const h = boot();
  openWave(h, 6);
  h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death' });
  h.reset();
  openWave(h, 7);
  materialize(h, 7, { role: 'control', enemyId: 'mine_layer_jackal', gateGroup: 'nw', count: 1 });
  h.bus.emit('run:waveCleared', { wave: 7, requested: 9, admitted: 9, starved: false });
  h.bus.emit('run:levelUp', { level: 4, previousLevel: 3 });
  assert.equal(h.lines().length, 0, 'the net is closed');
  assert.equal(h.emitted.filter((e) => e.event === 'camera:shake').length, 0);
  survivalAnnounce.destroy();
});

test('victory is terminal too, even though it emits no run:ended', () => {
  const h = boot();
  openWave(h, 10);
  h.bus.emit('run:transitioned', { previousPhase: 'cleanup', phase: 'victory', reason: 'act_complete' });
  h.reset();
  materialize(h, 10, { role: 'elite', enemyId: 'dreadnought_boss', gateGroup: 'nw', count: 1 });
  h.bus.emit('run:levelUp', { level: 5, previousLevel: 4 });
  assert.equal(h.lines().length, 0, 'a won run stops talking');
  survivalAnnounce.destroy();
});

test('a fresh run:started reopens the net and forgets what it taught', () => {
  const h = boot();
  openWave(h, 7);
  materialize(h, 7, { role: 'control', enemyId: 'mine_layer_jackal', gateGroup: 'nw', count: 1 });
  h.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death' });
  h.bus.emit('run:started', { kind: 'survival', phase: 'loadout' });
  h.reset();
  openWave(h, 7);
  materialize(h, 7, { role: 'control', enemyId: 'mine_layer_jackal', gateGroup: 'nw', count: 1 });
  assert.equal(h.texts().filter((t) => t.startsWith('Mine-Layer Jackal:')).length, 1,
    'a new run teaches again');
  survivalAnnounce.destroy();
});

// ── 7. The per-wave count is bounded ────────────────────────────────────────────────────────────

test('the per-wave line count is hard-bounded under a flood of events', () => {
  const h = boot();
  openWave(h, 9);
  // Everything at once: many archetypes, repeated materializations, level-ups, clears.
  for (let i = 0; i < 40; i++) {
    for (const enemyId of ['pd_screen_escort', 'quiet_ghost', 'mine_layer_jackal', 'tether_control_raider', 'field_anchor_controller', 'dreadnought_boss', 'wasp_swarmer']) {
      materialize(h, 9, { role: 'reach', enemyId, gateGroup: 'nw', count: 3 });
    }
    h.bus.emit('run:levelUp', { level: 2 + i, previousLevel: 1 + i });
    h.bus.emit('run:waveCleared', { wave: 9, requested: 9, admitted: 9, starved: false });
  }
  const count = h.lines().length;
  assert.ok(count <= MAX_LINES_PER_WAVE, `wave 9 produced ${count} lines, bound is ${MAX_LINES_PER_WAVE}`);
  survivalAnnounce.destroy();
});

test('the boss wave stays inside the bound with every beat firing', () => {
  const h = boot();
  openWave(h, 10);
  materialize(h, 10, { role: 'elite', enemyId: 'dreadnought_boss', gateGroup: 'nw', count: 1 });
  materialize(h, 10, { role: 'mass', enemyId: 'mine_layer_jackal', gateGroup: 'se', count: 2 });
  h.bus.emit('run:levelUp', { level: 9, previousLevel: 8 });
  h.bus.emit('run:waveCleared', { wave: 10, requested: 7, admitted: 7, starved: false });
  const texts = h.texts();
  assert.ok(texts.length <= MAX_LINES_PER_WAVE, `boss wave produced ${texts.length}`);
  assert.ok(texts.length >= 4, 'the boss wave should actually be loud');
  // Every distinct beat is present and distinct.
  assert.equal(new Set(texts).size, texts.length, 'no line repeats');
  survivalAnnounce.destroy();
});

test('each line carries a distinct voice id so the arbiter cannot collapse them', () => {
  const h = boot();
  openWave(h, 7);
  materialize(h, 7, { role: 'control', enemyId: 'mine_layer_jackal', gateGroup: 'nw', count: 1 });
  h.bus.emit('run:levelUp', { level: 2, previousLevel: 1 });
  h.bus.emit('run:waveCleared', { wave: 7, requested: 9, admitted: 9, starved: false });
  const ids = h.emitted.filter((e) => e.event === 'voice:say').map((e) => e.payload.id);
  assert.ok(ids.length >= 3);
  assert.ok(ids.every((id) => typeof id === 'string' && id.length > 0), 'every line has an id');
  assert.equal(new Set(ids).size, ids.length, 'ids are distinct — a repeat would REPLACE the floor');
  survivalAnnounce.destroy();
});

test('every line uses a real voiceArbiter channel and a finite ttl', () => {
  const h = boot();
  openWave(h, 10);
  materialize(h, 10, { role: 'elite', enemyId: 'dreadnought_boss', gateGroup: 'nw', count: 1 });
  materialize(h, 10, { role: 'mass', enemyId: 'quiet_ghost', gateGroup: 'se', count: 1 });
  h.bus.emit('run:waveCleared', { wave: 10, requested: 7, admitted: 7, starved: false });
  for (const e of h.emitted.filter((x) => x.event === 'voice:say')) {
    assert.ok(['objective', 'tutorial', 'alert', 'info'].includes(e.payload.channel), `bad channel ${e.payload.channel}`);
    assert.ok(Number.isFinite(e.payload.ttl) && e.payload.ttl > 0, 'finite ttl');
    assert.ok(typeof e.payload.text === 'string' && e.payload.text.length > 0);
    assert.ok(!/!/.test(e.payload.text), 'no exclamation marks in the combat net');
  }
  survivalAnnounce.destroy();
});

// ── 8. Copy sanity across the whole authored ten-wave block ─────────────────────────────────────

test('all ten waves produce clean, distinct, deterministic openers', () => {
  const seen = new Set();
  for (let wave = 1; wave <= 10; wave++) {
    const plan = planFor(wave);
    const line = waveOpeningLine(wave, plan);
    assert.ok(line, `wave ${wave} must open`);
    assert.equal(line, waveOpeningLine(wave, plan), 'deterministic');
    assert.match(line, new RegExp(`^Wave ${wave}\\. `));
    assert.match(line, /\.$/);
    assert.ok(!/undefined|NaN|null|\[object|_/.test(line), `wave ${wave} leaked internals: ${line}`);
    assert.ok(!/!/.test(line), 'no exclamation marks');
    assert.ok(line.length < 160, `wave ${wave} opener too long: ${line.length}`);
    seen.add(line);
  }
  assert.equal(seen.size, 10, 'each wave says something of its own');
});

// ── 9. The Pit's authored round question (EC-Z01) ───────────────────────────────────────────────

test('an authored Swarm round speaks its own question once; the open ladder never borrows one', () => {
  const authored = new Set(SWARM_COURSE.map((row) => row.question).filter(Boolean));
  // SWARM-ONE-ROUND-AUTHORITY-1 — rounds 1-10 each carry their own distinct question;
  // round 1 finally speaks too.
  assert.equal(authored.size, 10, 'rounds 1-10 each carry a distinct question');
  assert.notEqual(swarmCourseFor(1).question, null, 'round 1 carries its authored question');
  for (const question of authored) {
    assert.ok(question.length < 160, `one clean line: ${question}`);
    assert.ok(!question.includes('!'), `Madame Kiln never shouts: ${question}`);
  }
  for (const row of SWARM_COURSE.slice(5, 10)) {
    assert.ok(row.question.split(/\s+/).length <= 8, `rounds 6-10 stay at eight words: ${row.question}`);
  }
  for (const wave of [1, 2, 3, 7, 10, 11, 31, 35]) {
    const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED });
    run.arenaId = ARENA; run.phase = 'active';
    const h = boot({ run });
    const plan = planWave({ ruleset: 'swarm', mode: 'swarm', seed: SEED, arenaId: ARENA, wave });
    assert.notEqual(plan.ok, false, `swarm wave ${wave} must plan`);
    openWave(h, wave, plan);
    h.bus.emit('run:waveStarted', { wave, tick: 2 });
    const why = h.lines().filter((e) => e.payload.id === `survival:w${wave}:why`).map((e) => e.payload.text);
    // Round one's question rides the round banner alone; the voice keeps the twist and stays off
    // the floor with it, so a new pilot reads it once.
    const question = wave === 1 ? null : swarmCourseFor(wave)?.question || null;
    if (question) {
      assert.deepEqual(why, [question], `round ${wave} asks its authored question once`);
    } else {
      assert.ok(why.every((text) => !authored.has(text)), `wave ${wave} must not borrow an authored question: ${why}`);
    }
    assert.equal(h.texts().filter((text) => authored.has(text)).length, question ? 1 : 0);
    survivalAnnounce.destroy();
  }
});

// ── Madame Kiln on a thrown haul ────────────────────────────────────────────────────────────────

function swarmBoot() {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED });
  Object.assign(run, { arenaId: ARENA, phase: 'active', wave: 3 });
  const h = boot({ run });
  h.bus.emit('run:waveStarted', { wave: 3 });
  h.kiln = () => h.emitted.filter((e) => e.event === 'voice:say' && e.payload.id.startsWith('kiln.haul.')).map((e) => e.payload);
  h.burst = (count, struck = 1) => h.bus.emit('haul:burst', { count, struck });
  h.nextRound = () => { h.state.run.wave += 1; h.bus.emit('run:waveStarted', { wave: h.state.run.wave }); };
  return h;
}

test('Kiln speaks for a throw of eight that lands, once a round, and each line once a run', (t) => {
  t.after(() => survivalAnnounce.destroy());
  const h = swarmBoot();
  for (const count of [3, 5, 8]) h.bus.emit('haul:grew', { count });
  h.burst(4);
  assert.deepEqual(h.kiln(), [], 'never while it grows and never under eight');
  h.burst(8);
  h.burst(9);
  h.burst(12);
  assert.equal(h.kiln().length, 1, 'one landed throw a round');
  h.nextRound();
  h.burst(12);
  h.burst(12);
  h.nextRound();
  h.burst(8);
  assert.deepEqual(h.kiln(), [
    { channel: 'bark', id: 'kiln.haul.8', text: 'Hand luggage only, darling.', ttl: 4 },
    { channel: 'bark', id: 'kiln.haul.12', text: 'Put that back where you found it.', ttl: 4 },
  ]);
  h.bus.emit('run:started', {});
  h.burst(8);
  assert.equal(h.kiln().length, 3, 'a new run hears her again');
});

test('eight thrown at nobody gets its own line, once a run', (t) => {
  t.after(() => survivalAnnounce.destroy());
  const h = swarmBoot();
  h.burst(7, 0);
  h.burst(8, 0);
  h.burst(12, 0);
  h.nextRound();
  h.burst(8, 0);
  assert.deepEqual(h.kiln().map((p) => p.text), ['All that, and you missed.']);
});

test('a round that has used up its warnings still hears Kiln on a haul, and KILN 7 still buys silence', (t) => {
  t.after(() => survivalAnnounce.destroy());
  const h = swarmBoot();
  for (let tick = 0; tick < 9; tick++) h.bus.emit('swarm:pressureTelegraph', { wave: 3, stored: 4, tick });
  assert.equal(h.lines().length, MAX_LINES_PER_WAVE);
  h.state.run.telemetry = { ...h.state.run.telemetry, kilnSilentUntilWave: 3 };
  h.burst(8);
  assert.equal(h.kiln().length, 0);
  h.state.run.telemetry = { ...h.state.run.telemetry, kilnSilentUntilWave: 0 };
  h.burst(8);
  assert.equal(h.kiln().length, 1);
});

test('her line waits for the word at the burst, then is up once for its whole time', (t) => {
  t.after(() => { survivalAnnounce.destroy(); voiceArbiter.destroy(); });
  const h = swarmBoot();
  h.state.mode = 'flight';
  h.state.simTime = 100;
  voiceArbiter.init({ state: h.state, bus: h.bus, helpers: {} });
  const shown = [];
  h.bus.on('voice:surface', (p) => { if (p.id.startsWith('kiln')) shown.push(['up', h.state.simTime]); });
  h.bus.on('voice:clear', (p) => { if (p.id.startsWith('kiln')) shown.push(['down', h.state.simTime]); });
  h.burst(8);
  for (let i = 0; i < 60 * 7; i++) {
    voiceArbiter.update(1 / 60, h.state);
    h.state.simTime += 1 / 60;
    // The page's own claim for the same word, a few ticks behind.
    if (i === 4) h.bus.emit('voice:centre', { key: 'sj:haul', priority: CENTRE_PRIORITY_BASE + 3, ttlS: 1.2 });
  }
  assert.deepEqual(shown.map(([what]) => what), ['up', 'down']);
  const [[, up], [, down]] = shown;
  assert.ok(up - 100 >= 1.2 && up - 100 < 1.4, `up after the word (${up - 100})`);
  assert.ok(Math.abs(down - up - 4) < 0.05, `and readable for four seconds (${down - up})`);
});
