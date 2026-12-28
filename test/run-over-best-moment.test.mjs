// Run Over names your best moment (fh2-look-screens-run-over-best-moment): the sim's
// structured best moment (`bestMomentFor`, the live producer in survivalResults) is
// worded by the plate (`runOverBestMomentLine`) and styled as its own quiet line
// under Kiln's quote. No moment, no line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import {
  KILLCAM_RELAY_AFTERMATH_SAMPLES,
  KILLCAM_SAMPLE_STRIDE,
  clearKillcamTape,
  isKillcamTape,
  killcamRecorder,
  killcamSessionCensus,
  killcamStageRequestFor,
  killcamPlaybackSkipped,
  playRelayTape,
  skipKillcamPlayback,
} from '../src/sim/killcamTape.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { bestMomentFor, survivalResults } from '../src/systems/survivalResults.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { crucibleResultsScreen, runOverBestMomentLine } from '../src/ui/screens/crucible.js';
import { RUN_OVER_CSS } from '../src/ui/orrery/crucibleResultsLayouts.js';
import { installDom } from './helpers/mini-dom.mjs';

test('the best moment reads as the stunt, the chain, or the busiest round', () => {
  const stunt = bestMomentFor({
    stuntKills: [{ name: 'Kiln Press', trickId: 'kiln_press', points: 80, victim: 'Wasp', wave: 4 }],
    bestChain: 30, chainWave: 6,
  });
  assert.equal(runOverBestMomentLine({ bestMoment: stunt }), 'Kiln Press on a Wasp, round 4');

  const chain = bestMomentFor({ bestChain: 12, chainWave: 3, waveStats: [{ wave: 3, kills: 20 }] });
  assert.equal(runOverBestMomentLine({ bestMoment: chain }), '12-kill chain, round 3');

  const round = bestMomentFor({ waveStats: [{ wave: 2, kills: 3 }, { wave: 5, kills: 9 }] });
  assert.deepEqual(round, { kind: 'round', kills: 9, wave: 5 });
  assert.equal(runOverBestMomentLine({ bestMoment: round }), 'Busiest round: 9 down in round 5');
});

test('without a best moment there is no line to print', () => {
  assert.equal(bestMomentFor({}), null);
  assert.equal(runOverBestMomentLine({ bestMoment: bestMomentFor({}) }), '');
  assert.equal(runOverBestMomentLine({}), '');
  assert.equal(runOverBestMomentLine(null), '');
  assert.equal(runOverBestMomentLine({ bestMoment: { kind: 'mystery', wave: 2 } }), '');
});

test('a stunt missing its victim or round still reads whole', () => {
  assert.equal(
    runOverBestMomentLine({ bestMoment: bestMomentFor({ stuntKills: [{ name: 'Bolas', points: 10, wave: 2 }] }) }),
    'Bolas, round 2');
  assert.equal(
    runOverBestMomentLine({ bestMoment: bestMomentFor({ stuntKills: [{ name: 'Bolas', points: 10, victim: 'Wasp' }] }) }),
    'Bolas on a Wasp');
  assert.equal(runOverBestMomentLine({ bestMoment: { kind: 'chain', count: 7, wave: null } }), '7-kill chain');
});

// SHIFT-56: killer and counter read as one wrapping block, so the best line wraps whole
// instead of truncating to one ellipsised line at 720p.
test('the best-moment line is styled under the quote: read face, wraps whole', () => {
  const rule = RUN_OVER_CSS.match(/\.sf-runover__best \{[^}]+\}/);
  assert.ok(rule, 'run-over best-moment rule exists');
  assert.match(rule[0], /--dp-face-read/, 'the best moment keeps the read face');
  assert.doesNotMatch(rule[0], /white-space:\s*nowrap/, 'no one-line clamp: the counter wraps');
  assert.doesNotMatch(rule[0], /text-overflow:\s*ellipsis/, 'no ellipsis truncation');
  assert.ok(
    RUN_OVER_CSS.indexOf('.sf-runover__quote') < RUN_OVER_CSS.indexOf('.sf-runover__best'),
    'the best-moment rule follows the quote rule, under Kiln\u2019s line');
});

function findByClass(node, cls, out = []) {
  if (node.className && String(node.className).split(/\s+/).includes(cls)) out.push(node);
  for (const child of node.children || []) findByClass(child, cls, out);
  return out;
}

test('the plate gives the best moment its own row, and omits it when there is none', () => {
  const { document: doc, restore } = installDom();
  try {
    const result = {
      ruleset: 'swarm', outcome: 'defeat', wave: 6, kills: 31, bestChain: 12, durationS: 252,
      defeat: { attacker: 'Reaver Corsair', weapon: 'Heavy Autocannon M', direction: 'AFT', dominantLayer: 'hull' },
      damageTrail: [],
      bestMoment: bestMomentFor({
        stuntKills: [{ name: 'Kiln Press', trickId: 'kiln_press', points: 80, victim: 'Wasp', wave: 4 }],
      }),
    };
    const bus = { emit() {}, on() { return () => {}; }, off() {}, once() {} };
    const ctx = { bus, state: { run: { kind: 'survival' }, player: null } };

    const root = doc.createElement('div');
    crucibleResultsScreen._mountRunOver(root, ctx, result, 'defeat');
    const mains = (node) => findByClass(node, 'sf-runover__main').map(n => n.textContent);
    const labels = (node) => findByClass(node, 'sf-runover__label').map(n => n.textContent);
    assert.ok(mains(root).includes('Kiln Press on a Wasp, round 4'), 'the moment has its own row');
    assert.ok(labels(root).includes('Best moment'));

    const bare = doc.createElement('div');
    crucibleResultsScreen._mountRunOver(bare, ctx, { ...result, bestMoment: null }, 'defeat');
    assert.ok(!labels(bare).includes('Best moment'), 'no moment, no row on the plate');
  } finally {
    restore();
  }
});

// --- The best moment's clip survives the run (FND-PLAY-REEL) ------------------
// A round-one carom must still be watchable on the plate several rounds later:
// the results owner retains ONE detached clip for its winning relay the moment
// the aftermath is recorded, and publishes it only under that relay's label.

const PLAYER_ID = 1;

function bootRelayRun(seed = 777) {
  const state = createGameState(seed);
  state.tick = 0;
  state.simTime = 0;
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = {
    id: PLAYER_ID, alive: true, type: 'ship', team: 0, radius: 6, rot: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { defId: 'kestrel' },
  };
  state.entities.set(PLAYER_ID, player);
  state.entityList.push(player);
  state.playerId = PLAYER_ID;
  state.nextEntityId = 2;
  const ctx = { state, bus, helpers: {} };
  runSession.init(ctx);
  survivalResults.init(ctx);
  survivalRun.init(ctx);
  killcamRecorder.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core' });
  let from = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: next, reason: 't', tick: 0 });
    from = next;
  }
  state.run.wave = 1;
  const lanes = [[player, 0]];
  return { state, bus, emitted, player, lanes };
}

test('a ship the pilot\'s own ball broke is named by the ball on Run Over, and a wall is still a rock\'s work', (t) => {
  // What each kind of ball puts on the kill: a rock, then a crate or a wreck, then the whip of a rock on the Rope.
  const rock = { presentation: { cause: 'terrain_collision', surface: 'terrain', playerCaused: true } };
  const crate = { presentation: { cause: 'generic', surface: null, playerCaused: true } };
  const whip = { cause: 'massline_whip', presentation: { cause: 'ship_collision', surface: null, playerCaused: true } };
  for (const [tag, line, said, points] of [
    ['haul_ball', /^Wrecking Ball/, rock, 50], ['haul_throw', /^Thrown Ball/, rock, 50], [undefined, /^Rock Discovery/, rock, 50],
    ['haul_ball', /^Wrecking Ball/, crate, 90], ['haul_throw', /^Thrown Ball/, crate, 90], [undefined, /^$/, crate],
    ['haul_ball', /^Wrecking Ball/, whip, 90], ['haul_throw', /^Thrown Ball/, whip, 90],
  ]) {
    const h = bootRelayRun();
    try {
      const wasp = addBody(h, 40, 1);
      wasp.data.runCohort = SURVIVAL_COHORT_TAG;
      wasp.alive = false;
      h.bus.emit('entity:killed', { id: 40, killerId: PLAYER_ID, type: 'ship', provenance: { kind: 'collision', tag }, ...said });
      assert.match(runOverBestMomentLine({ bestMoment: bestMomentFor({ stuntKills: survivalResults._stuntKills }) }), line);
      assert.equal(survivalResults._stuntKills[0]?.points, points);
    } finally {
      clearKillcamTape();
    }
  }
});

function addBody(h, id, lane) {
  const ship = {
    id, alive: true, type: 'ship', team: 1, radius: 5, rot: 0,
    pos: { x: lane * 10, z: lane * 7 }, vel: { x: 0, z: 0 }, data: { defId: 'wasp' },
  };
  h.state.entities.set(id, ship);
  h.state.entityList.push(ship);
  h.lanes.push([ship, lane]);
  return ship;
}

function stepTick(h, tick) {
  h.state.tick = tick;
  h.state.simTime = tick / 60;
  for (const [ship, lane] of h.lanes) {
    ship.pos.x = lane * 10 + tick * 0.5;
    ship.pos.z = lane * 7;
  }
  killcamRecorder.update(1 / 60, h.state);
  survivalResults.update(1 / 60, h.state);
}

function runTicks(h, fromTick, toTick) {
  for (let tick = fromTick; tick <= toTick; tick++) stepTick(h, tick);
}

/** A witnessed relay trick the live scorer accepts: victim <- mid <- ram. */
function shallowTrick({ tick, rootTick, targetId, midId, sourceId }) {
  return {
    actorId: PLAYER_ID, targetId, tick, rootTick,
    consequence: { killed: true }, victimLives: [{ id: targetId, dead: true }],
    secondaryIds: [sourceId],
    causeChain: [
      { tick: rootTick, kind: 'contact', targetId: midId, sourceId },
      { tick: rootTick + 1, kind: 'constraint', entityId: midId },
      { tick, kind: 'contact', targetId, sourceId: midId },
    ],
    sourceName: 'Ram Hull', targetName: 'Wasp', name: 'Crushed', trickId: 'crushed',
  };
}

/** A deeper relay: victim <- mid1 <- mid2 <- ram (depth 4, bodies 4). */
function deepTrick({ tick, rootTick, targetId, mid1Id, mid2Id, sourceId }) {
  return {
    actorId: PLAYER_ID, targetId, tick, rootTick,
    consequence: { killed: true }, victimLives: [{ id: targetId, dead: true }],
    secondaryIds: [sourceId],
    causeChain: [
      { tick: rootTick, kind: 'contact', targetId: mid2Id, sourceId },
      { tick: rootTick + 1, kind: 'constraint', entityId: mid2Id },
      { tick: rootTick + 2, kind: 'contact', targetId: mid1Id, sourceId: mid2Id },
      { tick: rootTick + 3, kind: 'constraint', entityId: mid2Id },
      { tick, kind: 'contact', targetId, sourceId: mid1Id },
    ],
    sourceName: 'Ram Hull', targetName: 'Mule', name: 'Crushed', trickId: 'crushed',
  };
}

function publishedResult(h) {
  const ready = h.emitted.filter((e) => e.event === 'run:resultsReady');
  assert.equal(ready.length, 1, 'exactly one published result');
  return ready[0].payload;
}

function endAsDefeat(h, fromTick) {
  h.bus.emit('player:death', {
    killerId: 9, attacker: 'Reaver Corsair', weapon: 'Pulse Laser S',
    direction: 'AFT', dominantLayer: 'hull',
  });
  // The plate is held for the explosion (0.6 s / 240 ticks); tick past both.
  runTicks(h, fromTick, fromTick + 300);
  return publishedResult(h);
}

function endAsVictory(h) {
  h.state.run.phase = 'victory';
  h.bus.emit('run:transitioned', { phase: 'victory' });
  return publishedResult(h);
}

function teardownRelayRun() {
  survivalResults.destroy();
  killcamRecorder.destroy();
  clearKillcamTape();
}

test('a round-one carom is still watchable several rounds later, win or lose', () => {
  for (const ending of ['defeat', 'victory']) {
    const h = bootRelayRun();
    try {
      addBody(h, 101, 1); addBody(h, 102, 2);
      const victim = addBody(h, 103, 3);
      runTicks(h, 0, 120);
      h.bus.emit('stunt:trickDetected', shallowTrick({
        tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
      }));
      victim.alive = false;
      // Aftermath matures at tick 144; by tick 700 the ring has rolled far
      // past the incident — the detached clip is the only copy left.
      runTicks(h, 121, 700);
      assert.ok(survivalResults._heroClip, `${ending}: the winning clip detached at maturity`);

      const result = ending === 'defeat' ? endAsDefeat(h, 701) : endAsVictory(h);
      assert.equal(result.bestMoment.kind, 'relay', `${ending}: the plate names the carom`);
      assert.equal(result.bestMoment.tick, 120);
      assert.ok(isKillcamTape(result.highlight), `${ending}: the carom clip rides the result`);
      assert.equal(result.highlight.ships.length, 4, `${ending}: actor + three relay bodies`);
      assert.equal(result.highlight.ships.filter((s) => s.d >= 0).length, 1,
        `${ending}: exactly the victim dies on the clip`);
    } finally {
      teardownRelayRun();
    }
  }
});

test('a stronger relay replaces the retained clip only with a complete matching clip', () => {
  const h = bootRelayRun();
  try {
    addBody(h, 101, 1); addBody(h, 102, 2);
    const victim = addBody(h, 103, 3);
    runTicks(h, 0, 120);
    h.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
    }));
    victim.alive = false;
    runTicks(h, 121, 200);
    const shallow = survivalResults._heroClip;
    assert.equal(shallow.hero.tick, 120, 'shallow clip retained');

    // A deeper carom whose far body was never recorded: it wins the label
    // (comparator) but cannot cut a complete clip.
    addBody(h, 201, 4); addBody(h, 203, 6);
    const victim2 = addBody(h, 204, 7);
    runTicks(h, 201, 820);
    h.bus.emit('stunt:trickDetected', deepTrick({
      tick: 820, rootTick: 800, targetId: 204, mid1Id: 201, mid2Id: 299, sourceId: 203,
    }));
    victim2.alive = false;
    runTicks(h, 821, 900); // past the deep incident's aftermath maturity
    assert.equal(survivalResults._heroClip, shallow,
      'the incomplete stronger incident does not displace the retained clip');
    assert.equal(survivalResults._hero.tick, 820);
    assert.equal(survivalResults._hero.sourceId, 203);
    assert.deepEqual(survivalResults._hero.bodyIds, [204, 201, 299, 203]);
    assert.notEqual(survivalResults._heroClip.hero, survivalResults._hero,
      'clip ownership is the hero object: the old clip belongs to the old incident');
    assert.equal(survivalResults._heroClip.hero.tick, 120);

    const result = endAsDefeat(h, 901);
    assert.equal(result.bestMoment.kind, 'relay');
    assert.equal(result.bestMoment.tick, 820, 'the label follows the comparator winner');
    assert.equal(result.highlight, undefined,
      'the old death is never replayed under the new label — words alone');
  } finally {
    teardownRelayRun();
  }
});

test('a stronger relay with complete footage replaces the clip whole', () => {
  const h = bootRelayRun();
  try {
    addBody(h, 101, 1); addBody(h, 102, 2);
    const victim = addBody(h, 103, 3);
    runTicks(h, 0, 120);
    h.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
    }));
    victim.alive = false;
    runTicks(h, 121, 200);

    addBody(h, 201, 4); addBody(h, 202, 5); addBody(h, 203, 6);
    const victim2 = addBody(h, 204, 7);
    runTicks(h, 201, 820);
    h.bus.emit('stunt:trickDetected', deepTrick({
      tick: 820, rootTick: 800, targetId: 204, mid1Id: 201, mid2Id: 202, sourceId: 203,
    }));
    victim2.alive = false;
    runTicks(h, 821, 1400); // mature, then roll the ring past it

    const result = endAsVictory(h);
    assert.equal(result.bestMoment.tick, 820);
    assert.ok(isKillcamTape(result.highlight), 'the deep carom clip rides the win');
    assert.equal(result.highlight.ships.length, 5, 'actor + four relay bodies');
    assert.equal(result.highlight.ships.filter((s) => s.d >= 0).length, 1,
      'only the deep victim dies inside the retained window');
  } finally {
    teardownRelayRun();
  }
});

test('ties keep the earliest relay, and missing footage falls back to words', () => {
  const h = bootRelayRun();
  try {
    addBody(h, 101, 1); addBody(h, 102, 2);
    const victim = addBody(h, 103, 3);
    const victim2 = addBody(h, 104, 4);
    runTicks(h, 0, 120);
    h.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
    }));
    victim.alive = false;
    runTicks(h, 121, 240);
    // Same depth, same bodies, later tick: the comparator keeps the first.
    h.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 240, rootTick: 220, targetId: 104, midId: 101, sourceId: 102,
    }));
    victim2.alive = false;
    runTicks(h, 241, 300);
    const tied = endAsDefeat(h, 301);
    assert.equal(tied.bestMoment.tick, 120, 'an equal relay never displaces the earlier one');
    assert.ok(isKillcamTape(tied.highlight), 'the earliest carom still plays');
  } finally {
    teardownRelayRun();
  }

  const bare = bootRelayRun();
  try {
    runTicks(bare, 0, 120); // only the player was ever recorded
    bare.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
    }));
    runTicks(bare, 121, 300);
    const result = endAsVictory(bare);
    assert.equal(result.bestMoment.kind, 'relay', 'the moment is still named');
    assert.equal(result.highlight, undefined, 'no footage, no clip — never an unrelated death');
  } finally {
    teardownRelayRun();
  }
});

test('skip then Again frees the clip and every lock with the old run', () => {
  const h = bootRelayRun();
  try {
    addBody(h, 101, 1); addBody(h, 102, 2);
    const victim = addBody(h, 103, 3);
    runTicks(h, 0, 120);
    h.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
    }));
    victim.alive = false;
    runTicks(h, 121, 300);
    const result = endAsVictory(h);
    assert.ok(isKillcamTape(result.highlight));

    assert.equal(playRelayTape(result.highlight), true, 'Replay takes the retained clip');
    skipKillcamPlayback();
    assert.equal(killcamStageRequestFor(h.state), null, 'an early skip still kills the stage');

    h.bus.emit('run:started', {}); // Again: the new run replaces everything
    assert.equal(survivalResults._heroClip, null, 'the detached clip is freed at run replacement');
    assert.equal(survivalResults.lastResult(), null, 'the old result leaves with the old run');
    assert.equal(killcamPlaybackSkipped(), false, 'the skip latch resets for the retry');
    assert.deepEqual(killcamSessionCensus(), { ships: 0, rounds: 0, flashes: 0, sampleSeq: 0 },
      'the recorder ring is empty for the retry');
  } finally {
    teardownRelayRun();
  }
});

// --- A truncated publish fallback must never freeze the retained clip --------
// A publish inside the aftermath window (the carom is the final blow, or death
// follows it within 24 ticks) seals whatever aftermath exists that instant.
// That cut is a placeholder, not the clip: maturity must still re-cut it
// whole — after Keep Going, and into a defeat plate held on its death delay.

function completeEndSample(tick) {
  return Math.floor(tick / KILLCAM_SAMPLE_STRIDE) + KILLCAM_RELAY_AFTERMATH_SAMPLES;
}

test('a win inside the aftermath upgrades on Keep Going, never frozen truncated', () => {
  const h = bootRelayRun();
  try {
    addBody(h, 101, 1); addBody(h, 102, 2);
    const victim = addBody(h, 103, 3);
    runTicks(h, 0, 120);
    h.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
    }));
    victim.alive = false;
    const wholeEnd = completeEndSample(120);
    // The carom is the final blow at the wave-30 gate: victory publishes
    // 12 ticks later, deep inside the 24-tick aftermath window.
    runTicks(h, 121, 132);
    h.state.run.wave = 30;
    const win = endAsVictory(h);
    assert.ok(isKillcamTape(win.highlight), 'the win plate carries the fallback clip');
    assert.ok(win.highlight.endSample < wholeEnd,
      `inside the window the fallback is truncated (end ${win.highlight.endSample} < ${wholeEnd})`);
    assert.equal(survivalResults._heroClip?.complete, false,
      'the stored fallback is flagged incomplete, not retained-final');

    h.bus.emit('run:swarmDeepRequested'); // Keep Going through the live producer
    runTicks(h, 133, 800); // maturity re-cuts whole; the ring then rolls clean past it
    assert.equal(survivalResults._heroClip?.complete, true,
      'maturity upgraded the fallback to the complete clip');

    // The deep run ends in defeat (inlined: endAsDefeat asserts exactly one
    // published result, and the win already published its own).
    h.bus.emit('player:death', {
      killerId: 9, attacker: 'Reaver Corsair', weapon: 'Pulse Laser S',
      direction: 'AFT', dominantLayer: 'hull',
    });
    runTicks(h, 801, 1101);
    const ready = h.emitted.filter((e) => e.event === 'run:resultsReady');
    assert.equal(ready.length, 2, 'the win and the deep run each publish once');
    const result = ready[1].payload;
    assert.equal(result.bestMoment.tick, 120, 'the final plate still names the carom');
    assert.ok(isKillcamTape(result.highlight), 'the carom clip rides the final plate');
    assert.equal(result.highlight.endSample, wholeEnd,
      'the final plate shows the whole aftermath, not the truncated fallback');
    assert.equal(result.highlight.ships.length, 4, 'actor + three relay bodies');
  } finally {
    teardownRelayRun();
  }
});

test('a carom moments before death seals complete during the held plate', () => {
  const h = bootRelayRun();
  try {
    addBody(h, 101, 1); addBody(h, 102, 2);
    const victim = addBody(h, 103, 3);
    runTicks(h, 0, 120);
    h.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
    }));
    victim.alive = false;
    const wholeEnd = completeEndSample(120);
    // Death lands 10 ticks after the blow — inside the 24-tick aftermath.
    // Publish seals the truncated fallback; the plate is then held on the
    // explosion delay (0.6 s of world clock, tick 166 here; the 240-tick
    // bound is only the anti-stall cap) while the recorder keeps noting,
    // so maturity at tick 144 can still seal the clip whole.
    runTicks(h, 121, 130);
    h.bus.emit('player:death', {
      killerId: 9, attacker: 'Reaver Corsair', weapon: 'Pulse Laser S',
      direction: 'AFT', dominantLayer: 'hull',
    });
    const heldPlate = survivalResults._pendingResults?.result;
    assert.ok(heldPlate, 'the defeat plate is held for the explosion');
    assert.equal(heldPlate.bestMoment.tick, 120, 'the held plate names the carom');
    assert.ok(isKillcamTape(heldPlate.highlight), 'the fallback clip rides the held plate');
    assert.ok(heldPlate.highlight.endSample < wholeEnd,
      'at publish the clip is still truncated inside the aftermath window');

    runTicks(h, 131, 150); // maturity at tick 144 seals the complete clip mid-hold
    assert.equal(h.emitted.filter((e) => e.event === 'run:resultsReady').length, 0,
      'the plate is still held when maturity lands');
    assert.equal(survivalResults._pendingResults?.result?.highlight?.endSample, wholeEnd,
      'the held plate takes the completed clip when maturity seals it');

    runTicks(h, 151, 430); // past the explosion delay (due tick 166; 240-tick cap at 370)
    const result = publishedResult(h);
    assert.equal(result.bestMoment.tick, 120, 'the announced plate names the carom');
    assert.ok(isKillcamTape(result.highlight), 'the carom clip rides the announced plate');
    assert.equal(result.highlight.endSample, wholeEnd,
      'the announced plate shows the whole aftermath, not the publish-time truncation');
    assert.equal(result.highlight.ships.length, 4, 'actor + three relay bodies');
  } finally {
    teardownRelayRun();
  }
});

// --- Repair-2 latches (PLAY-REEL review B, IMPORTANT 1/3) ---------------------
// A mature cut that refuses or throws is terminal for that incident: ring
// footage only leaves, so retrying every tick can never succeed. A held
// truncated fallback stays published exactly as-is; only the retries stop.

test('a refused mature re-cut latches: held truncated clip stays, single attempt', () => {
  const h = bootRelayRun();
  try {
    addBody(h, 101, 1); addBody(h, 102, 2);
    const victim = addBody(h, 103, 3);
    runTicks(h, 0, 120);
    h.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
    }));
    victim.alive = false;
    const wholeEnd = completeEndSample(120);
    // Win inside the aftermath: publish seals (and holds) the truncated fallback.
    runTicks(h, 121, 132);
    h.state.run.wave = 30;
    const win = endAsVictory(h);
    assert.ok(isKillcamTape(win.highlight), 'the win plate carries the fallback clip');
    assert.equal(survivalResults._heroClip?.complete, false, 'fallback held incomplete');
    const heldTape = survivalResults._heroClip.tape;
    assert.ok(heldTape.endSample < wholeEnd, 'the held fallback is truncated');

    h.bus.emit('run:swarmDeepRequested'); // Keep Going — the re-cut may still upgrade
    // Flood the ship pool before maturity (tick 144) so the dead victim's
    // track — the recorder's preferred recycle — is gone when the mature
    // re-cut scans: that attempt must refuse cleanly.
    for (let i = 0; i < 56; i++) addBody(h, 300 + i, 20 + i);
    runTicks(h, 133, 200);
    assert.equal(survivalResults._heroClip?.tape, heldTape,
      'the refused re-cut preserves the held truncated clip untouched');
    assert.equal(survivalResults._heroClip?.complete, false, 'no upgrade landed');
    assert.equal(survivalResults._heroClipTriedHero, survivalResults._hero,
      'the refused mature attempt latched — one scan, never per-tick retries');

    runTicks(h, 201, 400); // many ticks past maturity: still latched, still held
    assert.equal(survivalResults._heroClip?.tape, heldTape, 'no later tick re-cut or replaced it');
    assert.equal(survivalResults._heroClipTriedHero, survivalResults._hero);

    // The deep run's defeat publishes the held truncated clip exactly as held.
    h.bus.emit('player:death', {
      killerId: 9, attacker: 'Reaver Corsair', weapon: 'Pulse Laser S',
      direction: 'AFT', dominantLayer: 'hull',
    });
    runTicks(h, 401, 701);
    const ready = h.emitted.filter((e) => e.event === 'run:resultsReady');
    assert.equal(ready.length, 2, 'the win and the deep run each publish once');
    const result = ready[1].payload;
    assert.equal(result.bestMoment.tick, 120, 'the final plate still names the carom');
    assert.ok(isKillcamTape(result.highlight), 'the held clip rides the final plate');
    assert.equal(result.highlight.endSample, heldTape.endSample,
      'the final plate shows the held fallback, never a later re-cut');
    assert.ok(result.highlight.endSample < wholeEnd, 'still the truncated fallback');
  } finally {
    teardownRelayRun();
  }
});

test('a throwing mature cut latches instead of rescanning every tick', () => {
  const h = bootRelayRun();
  try {
    addBody(h, 101, 1); addBody(h, 102, 2);
    const victim = addBody(h, 103, 3);
    runTicks(h, 0, 120);
    h.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
    }));
    victim.alive = false;
    runTicks(h, 121, 140); // before maturity (tick 144): nothing attempted yet
    assert.equal(survivalResults._heroClip, null, 'no clip before maturity');

    // Teardown shape: the run slot is swapped away mid-maturity, so the cut
    // dereferences state.run.seed and throws. Retention must swallow it,
    // latch it, and never scan again for this incident.
    const savedRun = h.state.run;
    const savedMode = h.state.mode;
    h.state.run = null;
    h.state.mode = 'flight'; // keep the recorder noting through the swapped slot
    runTicks(h, 141, 160);
    h.state.run = savedRun;
    h.state.mode = savedMode;
    assert.equal(survivalResults._heroClipTriedHero, survivalResults._hero,
      'the throwing attempt latched before returning');

    // Footage is valid again and the run is restored: a retry WOULD cut now.
    // The latch is the only thing standing in the way — so a still-empty
    // slot after 140 more ticks proves no rescan happened.
    runTicks(h, 161, 300);
    assert.equal(survivalResults._heroClip, null, 'latched: valid footage is never re-cut');
    assert.equal(survivalResults._heroClipTriedHero, survivalResults._hero);
  } finally {
    teardownRelayRun();
  }
});

test('a clip from a stale run generation never publishes', () => {
  const h = bootRelayRun();
  try {
    addBody(h, 101, 1); addBody(h, 102, 2);
    const victim = addBody(h, 103, 3);
    runTicks(h, 0, 120);
    h.bus.emit('stunt:trickDetected', shallowTrick({
      tick: 120, rootTick: 100, targetId: 103, midId: 101, sourceId: 102,
    }));
    victim.alive = false;
    runTicks(h, 121, 200); // mature: the complete clip detaches
    assert.equal(survivalResults._heroClip?.complete, true, 'complete clip retained');
    assert.ok(survivalResults._heroTape(), 'the clip serves its own generation');
    runTicks(h, 201, 700); // the ring rolls clean past the incident

    // The generation moves without _reset reaching this owner (the detached
    // tape bypasses the ring bounds, so the epoch is its only guard).
    survivalResults._runEpoch += 1;
    assert.equal(survivalResults._heroTape(), null, 'a stale-epoch clip never serves');

    const result = endAsVictory(h);
    assert.equal(result.bestMoment.tick, 120, 'the moment is still named');
    assert.equal(result.highlight, undefined,
      'stale footage is never replayed under the label — words alone');
  } finally {
    teardownRelayRun();
  }
});
