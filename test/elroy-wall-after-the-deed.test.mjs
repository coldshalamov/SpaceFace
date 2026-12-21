import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { story as storyProto } from '../src/systems/story.js';
import { GRAFFITI } from '../src/data/narrative.js';

function storyHarness() {
  const state = createGameState(4242);
  const bus = createBus();
  const sys = Object.assign({}, storyProto);
  sys.state = state;
  sys.bus = bus;
  sys.helpers = { voice: { say: () => true } };
  sys.registry = { get: () => null };
  const lines = [];
  bus.on('graffiti:show', (p) => lines.push(p));
  return { state, sys, lines };
}

test('Book 2 waits for Elroy and keeps the custody wall free of the medicine line', () => {
  const { state, sys, lines } = storyHarness();
  sys._onBeatAdvanced({ fromIndex: 1, toIndex: 2 });
  // Allow both former delayed lines to come due before resolving the writ.
  state.simTime += 7;
  sys._pumpScheduled();
  assert.equal(lines.length, 0);

  state.story.flags.elroy_outcome = 'custody';
  sys._onElroyResolved({ entityId: 9, outcome: 'custody' });
  assert.ok(lines.some((g) => g.line === GRAFFITI.THIRD_TAG_MEANS_SURVIVOR && g.where === 'airlock'));
  sys._onBeatAdvanced({ fromIndex: 2, toIndex: 3 });
  assert.ok(!lines.some((g) => g.line === GRAFFITI.THEY_WERE_CARRYING_MEDICINE));
});

test('force leaves the medicine line at the airlock and the missed tag on the bulkhead', () => {
  const { state, sys, lines } = storyHarness();
  state.story.flags.elroy_outcome = 'force';
  sys._onElroyResolved({ entityId: 9, outcome: 'force' });
  assert.ok(lines.some((g) => g.line === GRAFFITI.THEY_WERE_CARRYING_MEDICINE && g.where === 'airlock'));
  assert.ok(lines.some((g) => g.line === GRAFFITI.ELROY_THIRD_TAG && g.where === 'bulkhead'));
});

test('Book 3 keeps the medicine backstop for saves without an Elroy outcome', () => {
  const { sys, lines } = storyHarness();
  sys._onBeatAdvanced({ fromIndex: 2, toIndex: 3 });
  assert.ok(lines.some((g) => g.line === GRAFFITI.THEY_WERE_CARRYING_MEDICINE && g.where === 'airlock'));
});

test('the custody wall is retained for the next dock long after the flight showing expires', () => {
  const { state, sys, lines } = storyHarness();
  state.story.flags.elroy_outcome = 'custody';
  sys._onElroyResolved({ entityId: 9, outcome: 'custody' });
  sys._onBeatAdvanced({ fromIndex: 2, toIndex: 3 });
  state.story.beatIndex = 3;
  // Fly far past the eight-second in-flight airlock hold, then dock.
  state.simTime += 60;
  sys._pumpScheduled();
  const survivorDocks = () => lines.filter((g) =>
    g.line === GRAFFITI.THIRD_TAG_MEANS_SURVIVOR && g.dockedStationId === 'station_tethys');
  assert.equal(survivorDocks().length, 0, 'no wall before the dock');
  sys._onDocked({ stationId: 'station_tethys' });
  assert.equal(survivorDocks().length, 1, 'the retained wall meets the pilot at the airlock');
  sys._onDocked({ stationId: 'station_tethys' });
  assert.equal(survivorDocks().length, 1, 'the retained wall is spent by its delivery');
});

test('force keeps the third-tag bulkhead line ahead of the Book 3 takeover', () => {
  const { state, sys, lines } = storyHarness();
  state.story.flags.elroy_outcome = 'force';
  sys._onElroyResolved({ entityId: 9, outcome: 'force' });
  sys._onBeatAdvanced({ fromIndex: 2, toIndex: 3 });
  state.story.beatIndex = 3;
  const bulkheadLines = () => lines.filter((g) => g.where === 'bulkhead').map((g) => g.line);
  assert.ok(bulkheadLines().includes(GRAFFITI.ELROY_THIRD_TAG));
  assert.ok(!bulkheadLines().includes(GRAFFITI.THEY_KNEW_THE_MASS),
    'Book 3 bulkhead writing must not overwrite the third-tag line in the same beat');
  sys._onSectorEnter({ sectorId: 'sector_charon_expanse' });
  assert.ok(!bulkheadLines().includes(GRAFFITI.THEY_KNEW_THE_MASS),
    'a sector crossing inside the hold must not repaint the bulkhead early');
  state.simTime += 8;
  sys._pumpScheduled();
  assert.ok(bulkheadLines().includes(GRAFFITI.THEY_KNEW_THE_MASS),
    'Book 3 takes over the bulkhead once the hold lapses');
  const shown = bulkheadLines();
  assert.ok(shown.indexOf(GRAFFITI.ELROY_THIRD_TAG) < shown.indexOf(GRAFFITI.THEY_KNEW_THE_MASS),
    'the Elroy line is displayed first, in order');
});

test('load normalization discards the former delayed Elroy graffiti queue', () => {
  const seedFormerQueue = (sys) => {
    // The pre-landing Book 2 entries, exactly as the old beat loop scheduled them.
    sys._scheduleNarrative(2, { kind: 'graffiti', line: GRAFFITI.THEY_WERE_CARRYING_MEDICINE, where: 'airlock', beat: 2 });
    sys._scheduleNarrative(6, { kind: 'graffiti', line: GRAFFITI.ELROY_THIRD_TAG, where: 'airlock', beat: 2 });
    sys._scheduleNarrative(5, { kind: 'graffiti', line: GRAFFITI.MANIFEST_ALREADY_SIGNED, where: 'airlock', beat: 1 });
  };
  for (const loadVia of ['deserialize', '_onLoaded']) {
    const { state, sys, lines } = storyHarness();
    seedFormerQueue(sys);
    if (loadVia === 'deserialize') {
      sys.deserialize({ story: { scheduled: state.story.scheduled.map((e) => ({ ...e })), flags: {} } });
    } else {
      sys._onLoaded();
    }
    state.simTime += 10;
    sys._pumpScheduled();
    assert.ok(!lines.some((g) => g.line === GRAFFITI.THEY_WERE_CARRYING_MEDICINE),
      `${loadVia}: the queued medicine line must not spoil the reveal`);
    assert.ok(!lines.some((g) => g.line === GRAFFITI.ELROY_THIRD_TAG),
      `${loadVia}: the queued third-tag line must not spoil the reveal`);
    assert.ok(lines.some((g) => g.line === GRAFFITI.MANIFEST_ALREADY_SIGNED),
      `${loadVia}: unrelated queued graffiti still fires`);
  }
});

test('the retained wall survives a save/load round-trip', () => {
  const first = storyHarness();
  first.state.story.flags.elroy_outcome = 'force';
  first.sys._onElroyResolved({ entityId: 9, outcome: 'force' });
  const retained = first.state.story.elroyAirlockPending;
  assert.ok(retained && retained.line === GRAFFITI.THEY_WERE_CARRYING_MEDICINE);

  const second = storyHarness();
  second.sys.deserialize({
    story: {
      scheduled: [],
      flags: { elroy_outcome: 'force', elroyTagResolved: true },
      elroyAirlockPending: retained,
    },
  });
  second.state.story.beatIndex = 3;
  second.sys._onDocked({ stationId: 'station_expanse' });
  assert.equal(second.lines.filter((g) =>
    g.line === GRAFFITI.THEY_WERE_CARRYING_MEDICINE && g.dockedStationId === 'station_expanse').length, 1,
  'the wall retained before the save is delivered after the load');

  const third = storyHarness();
  third.sys.deserialize({
    story: { scheduled: [], flags: {}, elroyAirlockPending: { line: 'NOT A WALL', where: 'airlock', beat: 2 } },
  });
  third.state.story.beatIndex = 3;
  third.sys._onDocked({ stationId: 'station_expanse' });
  assert.ok(!third.lines.some((g) => g.line === 'NOT A WALL'), 'a malformed retention never reaches the wall');
  assert.equal(third.state.story.elroyAirlockPending, undefined);
});
