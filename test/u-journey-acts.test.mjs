// fh2-u-journey-acts — the mission board steers work along the story spine's acts.
// Run: node --test test/u-journey-acts.test.mjs
// Every board below comes from the real producer (missions.ensureBoard on a real
// GameState docked at a real station); no offer field is hand-set.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { missions as missionsProto, mulberryLocal, currentAct as currentActFromMissions } from '../src/systems/missions.js';
import { ACT_ADVANCING_TYPES, currentAct, offerAdvancesAct } from '../src/story/campaign47a/storySpine.js';
import { OFFER_MIX } from '../src/data/missions.js';
import { boardPostedHereLabel, missionBoardDispatchLabel } from '../src/ui/station/screens/contracts.js';

function dockedBoard(seed, beatIndex, stationId) {
  const state = createGameState(seed);
  state.story = {
    beatIndex, branch: null, flags: {}, chainProgress: 0,
    journeyActs: { seen: [], current: null },
  };
  state.onboarding = { active: false, finished: true };
  const bus = createBus();
  const missions = Object.assign({}, missionsProto);
  missions.init({ state, bus, helpers: {}, registry: null });
  missions.ensureBoard(stationId);
  return { state, missions, slots: state.missions.boards[stationId].slots };
}

test('currentAct derives the act from the saved beat at every progress state', () => {
  const at = (beatIndex, flags = {}) => ({ story: { beatIndex, flags } });
  assert.equal(currentAct(at(0)).num, 'I');
  assert.equal(currentAct(at(1)).num, 'I');
  assert.equal(currentAct(at(2)).num, 'II');
  assert.equal(currentAct(at(3)).num, 'II');
  assert.equal(currentAct(at(5)).num, 'III');
  assert.equal(currentAct(at(6)).num, 'IV');
  assert.equal(currentAct(at(7)).num, 'IV');
  assert.equal(currentAct(at(7, { endgame: true })), null, 'a closed book has no live act');
  assert.equal(currentAct(at(8)), null, 'past the spine no act exists');
  assert.equal(currentAct({}), null, 'no story is not Act I');
  assert.equal(currentAct(null), null);
  // One derivation, surfaced through the missions composite too.
  assert.equal(currentActFromMissions(at(2)), currentAct(at(2)));
});

test('a real board at three beats ranks act-advancing work ahead and hides nothing', () => {
  // Tethys seed 47: the pinned anchor (escort) leads the generated block, so the
  // first ordinary row behind it is where the steering shows.
  const cases = [
    { beat: 0, act: 'I', advancingType: 'cargo_delivery' },
    { beat: 2, act: 'II', advancingType: 'bounty_hunt' },
    { beat: 5, act: 'III', advancingType: 'patrol_clear' },
  ];
  const counts = [];
  for (const { beat, act, advancingType } of cases) {
    const { state, slots } = dockedBoard(47, beat, 'station_tethys');
    const liveAct = currentAct(state);
    assert.equal(liveAct.num, act);
    counts.push(slots.length);
    assert.ok(slots.length >= 15, `beat ${beat}: the board still posts a full board`);
    // The authored anchor keeps the head of the generated block; act work ranks
    // immediately behind it, ahead of the first neutral generated row. (Beat 2
    // also posts its embodied journey row ahead of the generated block.)

    // Generated segment (the mo_station rows _generateOffers rolled): every
    // act-advancing row ranks above every neutral row once the pinned anchor
    // row is set aside — and no generated row was dropped to achieve it.
    const generatedAll = slots.filter((o) => o && !o.source && String(o.id).startsWith('mo_station_tethys_'));
    assert.equal(generatedAll[0].type, 'escort', `beat ${beat}: the station anchor keeps the generated head`);
    const generated = generatedAll.slice(1);
    const firstNeutral = generated.findIndex((o) => !offerAdvancesAct(o, liveAct));
    const lastAdvancing = generated.map((o, i) => (offerAdvancesAct(o, liveAct) ? i : -1))
      .reduce((a, b) => Math.max(a, b), -1);
    assert.ok(generated.length >= 4, `beat ${beat}: generated rows present (${generated.length})`);
    assert.equal(generated[0].type, advancingType,
      `beat ${beat}: first ordinary row behind the anchor is ${advancingType} work`);
    assert.equal(offerAdvancesAct(generated[0], liveAct), true);
    assert.equal(offerAdvancesAct(generated[1], liveAct), false,
      `beat ${beat}: neutral ${generated[1].type} work stays posted behind it`);
    assert.ok(lastAdvancing >= 0, `beat ${beat}: an act-advancing offer is posted`);
    assert.ok(firstNeutral > lastAdvancing,
      `beat ${beat}: advancing rows (last at ${lastAdvancing}) all rank above neutral (first at ${firstNeutral})`);
    // Nothing hidden: neutral work is still on the board beside the steering.
    assert.ok(slots.some((o) => o && o.type === 'escort'), `beat ${beat}: neutral escort work stays posted`);
  }
  assert.deepEqual(counts, [counts[0], counts[0], counts[0]],
    'steering rearranges and reweights the same board; it never shrinks it');
});

test('the board header names the current act once, and weighting stays in the one pick', () => {
  for (const [beat, head] of [[0, 'ACT I · FIRST SHIFT'], [2, 'ACT II · THE CINDER BOARD'], [5, 'ACT III · THREE DOORS']]) {
    const { state, slots } = dockedBoard(47, beat, 'station_tethys');
    const label = missionBoardDispatchLabel(state, 'station_tethys', slots.length);
    assert.ok(label.startsWith(`${head} / `), `beat ${beat}: header is "${label}"`);
    assert.equal(label.indexOf(head), label.lastIndexOf(head), 'the act is named exactly once');
    // The visible caps line the render path paints (the dispatch sublabel is
    // retired by the station layout, so the act must name itself here too).
    assert.equal(boardPostedHereLabel(state), `Posted here · ${head}`);
  }
  const closed = { story: { beatIndex: 7, flags: { endgame: true } } };
  assert.equal(missionBoardDispatchLabel(closed, 'station_helios', 4), 'LIVE DISPATCH / SELECT A MISSION',
    'a closed book keeps the plain dispatch label');
  assert.equal(boardPostedHereLabel(closed), 'Posted here');

  // Weighting proof through the real _pickType on the real trade-hub mix: with the
  // same seeded rng stream, Act II posts more of its verbs (bounty/tow) than a
  // closed-book state — and authored-only types stay structurally unpicked.
  const pickShare = (beatIndex, flags) => {
    const state = createGameState(47);
    state.story = { beatIndex, flags, journeyActs: { seen: [], current: null } };
    const missions = Object.assign({}, missionsProto);
    missions.init({ state, bus: createBus(), helpers: {}, registry: null });
    const rng = mulberryLocal(1234567);
    const counts = {};
    for (let i = 0; i < 4000; i++) {
      const type = missions._pickType(OFFER_MIX.trade_hub, rng, 1, 'trade_hub', 'starter');
      counts[type] = (counts[type] || 0) + 1;
    }
    return counts;
  };
  const actII = pickShare(2, {});
  const closedBook = pickShare(7, { endgame: true });
  const actTypes = ACT_ADVANCING_TYPES.II;
  const share = (c) => actTypes.reduce((n, t) => n + (c[t] || 0), 0);
  assert.ok(share(actII) > share(closedBook),
    `Act II weighting posts more bounty/tow work (${share(actII)} vs ${share(closedBook)} of 4000)`);
  assert.equal(actII.heist_intercept || 0, 0, 'authored-only types are never weighted into the pick');
  assert.equal(closedBook.heist_intercept || 0, 0);
});
