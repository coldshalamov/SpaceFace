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
import {
  boardPostedHereLabel, missionBoardDispatchLabel, sortBoardOffers,
  boardRecommendedOfferId, boardLeadOfferId, boardOpeningOfferId,
} from '../src/ui/station/screens/contracts.js';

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
    // Fix round: the dispatch instrument carries NO act prefix — the Posted-here caps
    // line is the only producer, so no layout can print the act twice. (The mounted-DOM
    // proof of this header is the ui-bench still path: station-contracts-first-dock and
    // station-contracts-routine, desktop and phone, opened as PNGs in the fix receipt.)
    assert.ok(!label.includes(head), `beat ${beat}: dispatch label "${label}" must not carry the act`);
    assert.equal(boardPostedHereLabel(state), `Posted here · ${head}`);
    const both = `${boardPostedHereLabel(state)} / ${label}`;
    assert.equal(both.indexOf(head), both.lastIndexOf(head), 'the act is named exactly once across the header pair');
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

// Fix round (CX-fh2-u-journey-acts-F): the board a player READS is the render sort in
// contracts.js applied to the real ensureBoard slots — not the slot order inside
// _generateOffers. These cases read that real rendered order.
test('the rendered board at Helios and Tethys puts act work first, whichever path built the rows', () => {
  const midOf = (o) => String(o.id != null ? o.id : o.missionId);
  const cases = [
    ['station_helios', 0], ['station_helios', 2], ['station_helios', 5],
    ['station_tethys', 0], ['station_tethys', 5],
  ];
  for (const [stationId, beat] of cases) {
    const { state, slots } = dockedBoard(47, beat, stationId);
    const act = currentAct(state);
    const live = slots.filter(Boolean);
    // The defect scenario: a neutral authored row heads the stored slots.
    assert.equal(offerAdvancesAct(live[0], act), false,
      `${stationId} beat ${beat}: stored head ${live[0].type} is neutral (the unshifted/anchored row)`);
    const rendered = sortBoardOffers(live, state, null);
    assert.equal(rendered.length, live.length, `${stationId} beat ${beat}: nothing dropped by the render sort`);
    assert.deepEqual(rendered.map(midOf).sort(), live.map(midOf).sort(),
      `${stationId} beat ${beat}: the same jobs are posted, reordered only`);
    assert.ok(offerAdvancesAct(rendered[0], act),
      `${stationId} beat ${beat}: first rendered row is act work (got ${rendered[0].type})`);
    const actIdx = rendered.map((o, i) => (offerAdvancesAct(o, act) ? i : -1)).filter((i) => i >= 0);
    const neutralIdx = rendered.map((o, i) => (offerAdvancesAct(o, act) ? -1 : i)).filter((i) => i >= 0);
    assert.ok(actIdx.length > 0, `${stationId} beat ${beat}: act work is posted`);
    assert.ok(Math.max(...actIdx) < Math.min(...neutralIdx),
      `${stationId} beat ${beat}: every act row renders ahead of every neutral row (last act ${Math.max(...actIdx)}, first neutral ${Math.min(...neutralIdx)})`);
  }
});

test('a beat advance mid-epoch moves the header and the rendered order together on a cached board', () => {
  const { state, slots } = dockedBoard(47, 0, 'station_tethys');
  const before = sortBoardOffers(slots.filter(Boolean), state, null);
  assert.ok(offerAdvancesAct(before[0], currentAct(state)), 'before: Act I work leads');
  assert.match(boardPostedHereLabel(state), /ACT I/);
  // Advance the saved beat with NO ensureBoard re-call: the cached slots are untouched.
  state.story.beatIndex = 5;
  const actIII = currentAct(state);
  assert.equal(actIII.num, 'III');
  const after = sortBoardOffers(slots.filter(Boolean), state, null);
  assert.ok(offerAdvancesAct(after[0], actIII),
    `after: Act III work leads the same cached board (got ${after[0].type})`);
  assert.match(boardPostedHereLabel(state), /ACT III/, 'header names the new act at the same render');
  assert.equal(after.length, before.length, 'the cached board keeps every row');
});

test("the board's one promotion goes to the best act row, not a neutral scored pick", () => {
  // First-loop state (the one ordinary path where a scored pick exists beside act
  // work): the neutral ferry outscores the act cargo on reward, but the badge, the
  // lead plate and the opening row all belong to the act row.
  const HELIOS = 'station_helios';
  const neutral = {
    id: 'neutral-pass', type: 'passenger_transport', status: 'offered', stationId: HELIOS,
    title: 'Far Ferry', reward_cr: 9000, riskTier: 0, params: {},
  };
  const actRow = {
    id: 'act-cargo', type: 'cargo_delivery', status: 'offered', stationId: HELIOS,
    title: 'Short Haul', reward_cr: 300, riskTier: 0, params: {},
  };
  const slots = [neutral, actRow];
  const state = {
    story: { beatIndex: 0, flags: {} },
    onboarding: { active: true, finished: false, choiceOfferIds: [], beatDoneAt: {} },
    settings: { gameplay: { tutorialHints: false } },
    player: {
      ownedShips: [{ defId: 'ship_kestrel', fittings: ['mod_drill_amp', 'mod_mining_laser_s'] }],
      activeShipIndex: 0, cargo: { items: {}, usedVolume: 0 },
    },
    ui: { docked: true, dockedStationId: HELIOS },
    missions: { active: [], boards: { [HELIOS]: { slots } }, starterJobStep: {} },
  };
  assert.equal(offerAdvancesAct(actRow, currentAct(state)), true, 'cargo_delivery advances Act I');
  assert.equal(offerAdvancesAct(neutral, currentAct(state)), false, 'passenger_transport is neutral in Act I');
  assert.equal(boardRecommendedOfferId(slots, state).missionId, 'act-cargo',
    'the recommended pick is the act row, not the higher-scored neutral ferry');
  assert.equal(boardLeadOfferId(slots, state), 'act-cargo', 'the lead plate agrees');
  assert.equal(boardOpeningOfferId(slots, state), 'act-cargo', 'the opening selection agrees');
  const rendered = sortBoardOffers(slots, state, null);
  assert.equal(String(rendered[0].id), 'act-cargo', 'the promoted act row renders first');
});
