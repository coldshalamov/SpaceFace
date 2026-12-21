// G08-02 — the Pit's thirty rounds carry their authored names and twists.
//
// The course table (src/data/swarmCourse.js) is the design's "thirty rounds with names"
// verbatim: every row is {round, name, twist, twistId} — the name on the round-start
// announcement ("ROUND 7 — Long Shots."), the twist as the second spoken line, and the
// existing event card the twist maps to dealt through the ordinary event seam on that
// round (swarmEventFor on the open rounds, swarmMinorEventFor inside the minor band).
// Rounds whose twist no shipped mechanic carries keep twistId null — the name and the
// roster are the round, never a borrowed card.
//
// The announce harness drives the real run:wavePlanned receipt — the same one survivalRun
// emits — because a line only exists if the ordinary route speaks it.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalAnnounce, waveOpeningLine, MAX_LINES_PER_WAVE } from '../src/systems/survivalAnnounce.js';
import { SWARM_COURSE, swarmCourseFor } from '../src/data/swarmCourse.js';
import { SURVIVAL_ARENA_PHASES } from '../src/data/survivalWaves.js';
import {
  SWARM_EVENT_BY_ID,
  SWARM_MINOR_WAGER_SCALE,
  isSwarmMinorEventWave,
  swarmEventFor,
  swarmMinorEventFor,
} from '../src/data/swarmEvents.js';
import { SWARM_TWIST_BY_ID } from '../src/data/swarmTwists.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { swarmRoundPreview } from '../src/data/swarmLadder.js';
import { createSwarmEventDirector, swarmEventFrame } from '../src/systems/swarmEvents.js';

const ARENA = 'helios_core';
const SEED = 4242;
const LINE_EVENTS = new Set(['voice:say', 'alert']);

/** The authored table — the source every row must match (Swarm words demo pass:
 *  each brief is one line of eight words or fewer that tells the pilot the trick,
 *  in Madame Kiln's voice; round 14 renamed Hands Off -> Pinned Down so the name
 *  matches what the round does to your throws). */
const AUTHORED = [
  [1, 'Ten Wasps', 'One gate. Box and throw.'],
  [2, 'Second Helpings', 'Lancers at range. Swing in.'],
  [3, 'Hot Potato', 'Catch the Dart. Throw it home.'],
  [4, 'Mind the Gap', 'Heavy plate shrugs guns. Throw the rocks.'],
  [5, 'Iron Maw', 'Throw right after its broadside.'],
  [6, 'The Charge', 'They charge straight. Be somewhere else.'],
  [7, 'Long Shots', 'Hide behind rocks. Pick off the edges.'],
  [8, 'Breadcrumbs', 'Their mines are yours. Throw them back.'],
  [9, 'Tug of War', 'They latch on. Pull harder. Throw them.'],
  [10, 'Corsair Wing', 'Break the wing. Then mind the crusher.'],
  [11, 'The Umbrella', 'Kill the Warden. The rest go bare.'],
  [12, 'Delivery', 'Cut the container loose before it stops.'],
  [13, 'Lights Out', 'Follow the lane lights. Fear the dark.'],
  [14, 'Pinned Down', "They pin your toys. Don't stop throwing."],
  [15, 'Mirrorjaw Foreman', 'Hit it with a rock, never guns.'],
  [16, 'Rush Hour', 'Both lanes run. Let traffic do it.'],
  [17, 'No Small Change', 'Small things die. Throw something big.'],
  [18, 'Highway Robbery', 'They steal Scrap. Chase them down.'],
  [19, 'The Law', 'They stop for lane lights. Bait them.'],
  [20, 'The Yardmaster', "Watch the lanes. They'll turn mid-fight."],
  [21, 'The Wall', 'Shoot the flank. Or sling a Wasp.'],
  [22, 'Chain Gang', "Swing one. You'll swing them all."],
  [23, 'The Choir', 'Find the singer. Break the song.'],
  [24, 'Everything Must Go', 'Half price. Double trouble. Ninety seconds.'],
  // Plain words, design/overhaul/08_INTERFACE.md §5: the rope never refuses — "too heavy" is banned.
  [25, 'The Anvil', "It won't move. Feed it everything else."],
  [26, 'The Umbrella, Again', 'Two Wardens. Crack one wing first.'],
  [27, 'Tailgate', 'He rides freight. Hit him from the lane.'],
  [28, 'Black Friday', 'Everything falls at once. Grab and throw.'],
  [29, 'Quiet', 'Forty quiet seconds. Then every gate opens.'],
  [30, 'The Forge Regent', 'Feed furnace. Dodge furnace. Kill Regent.'],
];

function boot() {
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
  const run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  run.arenaId = ARENA;
  run.phase = 'active';
  state.run = run;
  survivalAnnounce.init({ state, bus, helpers: {} });
  return {
    state,
    bus,
    emitted,
    texts: () => emitted.filter((e) => LINE_EVENTS.has(e.event)).map((e) => e.payload.text),
  };
}

function planFor(wave) {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
  assert.ok(!plan.error, `wave ${wave} plans`);
  assert.ok(plan.swarm, `wave ${wave} carries the swarm block`);
  return plan;
}

/** Drive a wave from planned → started, as survivalRun does. */
function openWave(h, wave, plan = planFor(wave)) {
  h.state.run.wave = wave;
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave, tick: 1 });
  return plan;
}

/** A live director on a mock bus — the wager/minor-band suites' own harness. */
function armedDirector({ arenaId, wave, seed = SEED }) {
  const emitted = [];
  const subs = [];
  const bus = {
    on(event, handler) { subs.push([event, handler]); return () => {}; },
    emit(event, payload) {
      emitted.push({ event, payload });
      for (const [type, handler] of subs) if (type === event) handler(payload);
    },
  };
  const state = {
    simTime: 0,
    playerId: 1,
    entities: new Map([[1, { id: 1, team: 1, pos: { x: 40, z: -15 } }]]),
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active', arenaId, wave, seed },
  };
  const director = createSwarmEventDirector({
    state,
    bus,
    helpers: { spawnEntity(spec) { return { id: 'pod-1' }; } },
    registry: { get: (name) => (name === 'fields' ? {
      updateExternal(id, patch) { return { id }; },
      unregisterExternal() { return true; },
      registerEnvironmental(spec) { return spec; },
    } : null) },
  });
  director.init();
  director.setFrame(swarmEventFrame({ at: { x: 0, z: 0 }, laneGate: 'front', seed, wave }));
  director.setInstalledFields([{ id: 'room_field', strength: 40 }]);
  const h = { director, bus, state, emitted };
  h.telegraphed = () => emitted.filter((e) => e.event === 'swarm:eventTelegraphed').map((e) => e.payload);
  return h;
}

// ── The table itself ───────────────────────────────────────────────────────────────────

test('the course is thirty frozen rows — the design table verbatim', () => {
  assert.equal(SWARM_COURSE.length, 30, 'exactly thirty rounds');
  assert.ok(Object.isFrozen(SWARM_COURSE), 'the table is frozen');
  const names = new Set();
  for (const [round, name, twist] of AUTHORED) {
    const row = SWARM_COURSE[round - 1];
    assert.ok(row, `round ${round} exists`);
    assert.ok(Object.isFrozen(row), `round ${round} is frozen`);
    // Round-sheet extras (kiln, turnOn, flourish, music) ride only on the
    // rows that name them; no other key may ever appear.
    const rowKeys = Object.keys(row).sort();
    const baseKeys = ['answerVerb', 'cast', 'name', 'question', 'room', 'round', 'twist', 'twistId', 'waveId'];
    for (const key of baseKeys) assert.ok(rowKeys.includes(key), `round ${round} carries ${key}`);
    for (const key of rowKeys) {
      assert.ok([...baseKeys, 'kiln', 'turnOn', 'flourish', 'music'].includes(key),
        `round ${round} names no stray key (${key})`);
    }
    assert.ok(row.question === null || typeof row.question === 'string');
    assert.equal(row.round, round);
    assert.equal(row.name, name, `round ${round}'s name is verbatim`);
    assert.equal(row.twist, twist, `round ${round}'s twist is verbatim`);
    assert.ok(row.twistId === null || typeof row.twistId === 'string');
    names.add(row.name);
  }
  assert.equal(names.size, 30, 'every round has a unique name');
});


test('room column replaces the 6-round cycle: valid phases, at most two machines, quiet rounds still', () => {
  for (const row of SWARM_COURSE) {
    assert.ok(SURVIVAL_ARENA_PHASES.includes(row.room.phase), `round ${row.round} names a valid phase`);
    assert.ok(Array.isArray(row.room.machines), `round ${row.round} names its machines`);
    assert.ok(row.room.machines.length <= 2, `round ${row.round} has at most two machines`);
    assert.ok(row.room.machines.every(machine => ['furnace', 'shutters', 'crusher', 'crane'].includes(machine)),
      `round ${row.round} names only hall machines`);
  }
  assert.deepEqual(swarmCourseFor(13).room.machines, [], 'Lights Out names no machines');
  assert.equal(swarmCourseFor(13).room.phase, 'idle', 'Lights Out keeps the room dark and still');
  assert.deepEqual(swarmCourseFor(29).room.machines, [], 'Quiet names no machines');
  assert.equal(swarmCourseFor(29).room.phase, 'idle', 'Quiet begins in a silent room');
  assert.equal(swarmCourseFor(7).room.phase, 'loose_plate', 'Long Shots owns cover');
  assert.equal(swarmCourseFor(8).room.phase, 'shutter_lane_close', 'Breadcrumbs owns the mined lane');
});

test('swarmCourseFor answers inside the thirty and is quiet past the win', () => {
  assert.equal(swarmCourseFor(1).name, 'Ten Wasps');
  assert.equal(swarmCourseFor(30).name, 'The Forge Regent');
  for (const wave of [0, -3, 31, 150, 'x', null, undefined]) {
    assert.equal(swarmCourseFor(wave), null, `wave ${wave} has no authored row`);
  }
});

// ── Every non-null twistId resolves to a real mechanic — and the band's law holds ──────

test('every non-null twistId is a real event card or a registered room mechanic', () => {
  const twisted = SWARM_COURSE.filter((row) => row.twistId !== null);
  assert.ok(twisted.length > 0, 'the course actually twists some rounds');
  for (const row of twisted) {
    const card = SWARM_EVENT_BY_ID[row.twistId];
    const mechanic = SWARM_TWIST_BY_ID[row.twistId];
    assert.ok(card || mechanic,
      `round ${row.round} (${row.name}) names a real mechanic: ${row.twistId}`);
    if (card && isSwarmMinorEventWave(row.round)) {
      assert.equal(card.minor, true,
        `round ${row.round} rides the minor band — only minor-tagged cards deal there`);
    }
  }
});

// ── The mechanic actually applies on its round through the ordinary seam ───────────────

test('open rounds deal the authored twist card ahead of the seeded draw', () => {
  for (const row of SWARM_COURSE) {
    const draw = swarmEventFor({ arenaId: ARENA, wave: row.round, seed: SEED });
    if (row.twistId && SWARM_EVENT_BY_ID[row.twistId] && !isSwarmMinorEventWave(row.round)) {
      assert.equal(draw && draw.id, row.twistId,
        `round ${row.round} (${row.name}) deals ${row.twistId}`);
      assert.equal(draw, swarmEventFor({ arenaId: ARENA, wave: row.round, seed: SEED }),
        `round ${row.round}'s card is the same frozen def every call`);
    } else {
      // Room-mechanic twists own their round outright — no card double-books it.
      assert.equal(draw, null, `round ${row.round} books no major-band card`);
    }
  }
});

test('band rounds serve the authored twist at the minor voice and price', () => {
  for (const row of SWARM_COURSE.filter((r) => isSwarmMinorEventWave(r.round))) {
    const draw = swarmMinorEventFor({ arenaId: ARENA, wave: row.round, seed: SEED });
    if (row.twistId && SWARM_TWIST_BY_ID[row.twistId]) {
      assert.equal(draw, null,
        `round ${row.round} (${row.name}) is a room twist — the band deals nothing on top`);
    } else if (row.twistId && SWARM_EVENT_BY_ID[row.twistId].minor === true) {
      assert.equal(draw.id, row.twistId, `round ${row.round} deals its authored twist`);
      const authored = SWARM_EVENT_BY_ID[row.twistId];
      assert.equal(draw.band, 'minor');
      assert.equal(draw.wager.score,
        Math.max(1, Math.round(authored.wager.score * SWARM_MINOR_WAGER_SCALE)),
        'the twist pays the band price');
    } else {
      assert.ok(draw, `round ${row.round} still deals its seeded minor card`);
    }
  }
});

test('the live director telegraphs each card-twisted round through the shipped seam', () => {
  for (const row of SWARM_COURSE.filter((r) => r.twistId !== null && SWARM_EVENT_BY_ID[r.twistId])) {
    const h = armedDirector({ arenaId: ARENA, wave: row.round });
    h.bus.emit('run:waveStarted', { wave: row.round });
    const offers = h.telegraphed();
    assert.equal(offers.length, 1, `round ${row.round} telegraphs exactly one card`);
    assert.equal(offers[0].eventId, row.twistId,
      `round ${row.round} (${row.name}) plays ${row.twistId}`);
    assert.equal(offers[0].band, isSwarmMinorEventWave(row.round) ? 'minor' : 'major',
      `round ${row.round} rides the right band`);
    h.director.destroy();
  }
});

// ── The round-start announcement ───────────────────────────────────────────────────────

test('a course round opens "ROUND N — NAME." with the twist as the second line', () => {
  for (const wave of [1, 4, 7, 8, 16, 23, 29]) {
    const h = boot();
    openWave(h, wave);
    const texts = h.texts();
    const course = swarmCourseFor(wave, 'helios_core');
    assert.ok(texts[0].startsWith(`ROUND ${wave} — ${course.name}.`),
      `wave ${wave} opens "ROUND ${wave} — ${course.name}." — got: ${texts[0]}`);
    assert.equal(texts[1], course.twist,
      `wave ${wave}'s second line is the authored twist`);
    assert.ok(texts.length <= MAX_LINES_PER_WAVE, 'still inside the line budget');
    survivalAnnounce.destroy();
  }
});

test('a named boss round does not repeat its own name — the boss line carries the tell', () => {
  for (const wave of [10, 15, 20, 25, 30]) {
    const h = boot();
    openWave(h, wave);
    const texts = h.texts();
    const course = swarmCourseFor(wave);
    assert.ok(texts[0].startsWith(`ROUND ${wave} — ${course.name}.`), `wave ${wave} opens named`);
    assert.equal(texts[1], course.twist, `wave ${wave}'s twist is the second line`);
    const occurrences = texts[0].split(course.name).length - 1;
    assert.equal(occurrences, 1, `wave ${wave} names ${course.name} once, not twice`);
    survivalAnnounce.destroy();
  }
});

test('the Iron Maw keeps its hull name — the round name is not the ship', () => {
  const h = boot();
  openWave(h, 5);
  const texts = h.texts();
  assert.ok(texts[0].startsWith('ROUND 5 — Iron Maw.'));
  assert.ok(texts[0].includes("Dreadnought 'Iron Maw'."),
    'the dreadnought still names itself on arrival');
  // The data's own committed wording is the truth: "Cross its bow before it fires."
  // (a stale pin on "before the guns fire" went red when the data line was reworded).
  assert.match(texts[0], /Cross its bow before it fires\./);
  assert.equal(texts[1], swarmCourseFor(5).twist);
  assert.ok(texts.includes(swarmCourseFor(5).question), 'round 5 speaks its one authored question');
  survivalAnnounce.destroy();
});

test('the open ladder and the Circuit keep their own headings — no borrowed names', () => {
  // Past the win the ladder has no authored names; the opener stays the old one.
  const deep = waveOpeningLine(35, planFor(35));
  assert.ok(deep.startsWith('Wave 35.'), `deep wave keeps "Wave N." — got: ${deep}`);
  // A Circuit round names its stage, not a course round.
  const circuit = planFor(7);
  circuit.swarm.circuit = { stage: 1, localRound: 7, kind: 'survive' };
  const circuitLine = waveOpeningLine(7, circuit);
  assert.ok(circuitLine.startsWith('Wave 7.'), `circuit keeps "Wave N." — got: ${circuitLine}`);
  // An arc plan carries no swarm block and never borrows the course either.
  const arcPlan = planWave({ seed: SEED, arenaId: ARENA, wave: 7 });
  assert.ok(!arcPlan.swarm);
  assert.ok(waveOpeningLine(7, arcPlan).startsWith('Wave 7.'));
});

// ── The armory preview carries the round's identity ────────────────────────────────────

test('the round preview exposes the authored name and twist', () => {
  const long = swarmRoundPreview({ arenaId: ARENA, wave: 7, seed: SEED });
  assert.deepEqual(long.course, {
    round: 7, name: 'Long Shots',
    twist: 'Hide behind rocks. Pick off the edges.',
    twistId: 'plate_drift', question: 'Rocks are cover. Use every one.',
  });
  assert.equal(long.event.name, 'Plate Drift', 'the preview names the card the twist deals'); // Swarm words demo pass
  const quiet = swarmRoundPreview({ arenaId: ARENA, wave: 29, seed: SEED });
  assert.equal(quiet.course.name, 'Quiet');
  assert.equal(quiet.course.twistId, 'quiet', 'the hold is a room mechanic, not a dealt card');
  assert.equal(quiet.event, null, 'a room-mechanic round deals no card');
  const deep = swarmRoundPreview({ arenaId: ARENA, wave: 35, seed: SEED });
  assert.equal(deep.course, null, 'the open ladder has no authored row');
});
