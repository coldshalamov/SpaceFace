import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { createCircuitState } from '../src/systems/survivalCircuit.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { crucibleResultsScreen } from '../src/ui/screens/crucible.js';
import { swarmPlaySetup, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { installDom } from './helpers/mini-dom.mjs';
import { ENEMY_JOB_WORDS } from '../src/data/enemyJobs.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { buildDefeatReceipt } from '../src/combat/playerDefeat.js';
import { stuntGrammar } from '../src/systems/stuntGrammar.js';
import { EVIDENCE_REVISION } from '../src/combat/stuntEvidence.js';
import { addCargo } from '../src/systems/cargo.js';
import { applyFragileCargoImpact } from '../src/systems/fragileCargo.js';
import { killcamRecorder, decodeKillcamTape, killcamPlaybackTime, takeKillcamTape } from '../src/sim/killcamTape.js';

function pit(t, wave = 5) {
  const state = createGameState(4252591);
  const bus = createBus();
  const results = Object.create(survivalResults);
  const ctx = { state, bus, helpers: {}, registry: { get: k => k === 'survivalResults' ? results : null } };
  for (const [i, type] of [null, 'wasp_swarmer', 'corsair_raider', 'lancer_sniper'].entries()) {
    const ship = { id: i + 1, alive: true, pos: { x: i * 50, z: 0 }, vel: { x: 0, z: 0 },
      type: 'ship', data: { lootTableId: type }, team: i ? 2 : 1 };
    state.entities.set(ship.id, ship);
    state.entityList.push(ship);
  }
  state.playerId = 1;
  state.nextEntityId = 5;
  const grammar = Object.create(stuntGrammar);
  for (const owner of [Object.create(runSession), grammar, killcamRecorder, results]) owner.init(ctx);
  t.after(() => { grammar.destroy(); killcamRecorder.destroy(); results.destroy(); bus.clear(); });
  const setup = swarmPlaySetup({ seed: 4252591, arenaId: 'helios_core' });
  assert.equal(requestCrucibleRun(bus, setup, setup.ruleset), true);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4252591, arenaId: 'helios_core' });
  let from = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: next, reason: 'test', tick: 0 });
    from = next;
  }
  state.run.wave = wave;
  bus.emit('run:waveStarted', { wave });
  noteSwarmPilotAction(state);
  function die() {
    bus.emit('player:death', buildDefeatReceipt(state, state.entities.get(1), 4));
    return results.lastResult();
  }
  function mount(screen = Object.create(crucibleResultsScreen)) {
    const { document, restore } = installDom();
    const root = document.body.appendChild(document.createElement('div'));
    state.ui.screenStack = ['crucibleResults'];
    ctx.screenManager = { syncVisibility() { state.ui.stageRequest = screen.stage(ctx); } };
    screen.mount(root, ctx);
    t.after(() => { screen.dispose(); restore(); });
    return root;
  }
  return { state, bus, results, die, mount, ctx };
}

// Feed the grammar the actual collision receipt shape. No fabricated results, verbs or tape.
function throwShip({ state, bus }, start = 90) {
  const reference = { cruise: 100, mass: 16, hull: 100, radius: 6, length: 12 };
  const path = { rootId: 'rope', sourceId: 2, targetId: 3, sourceLife: 'a', targetLife: 'b',
    tick: 160, edges: 1, closingSpeed: 80, usefulDeltaV: 140, momentum: 640 };
  const root = { id: 'rope', actorId: 1, sourceId: 2, sourceLife: 'a', tick: 100, kind: 'constraint',
    sourceType: 'ship', sourceHostile: true, sourceDeathTick: null, reference, playerMass: 18,
    before: { x: 0, z: 100 }, after: { x: 100, z: 0 }, dv: { x: 100, z: -100 },
    constraint: { id: 'rope', loadedTicks: 30, sweep: 90, attached: false, displacement: 40 },
    release: { id: 'let-go', tick: 120, reason: 'tether_cut' },
    nodes: [{ kind: 'constraint', entityId: 2, tick: 100 },
      { kind: 'release', entityId: 2, tick: 120, reason: 'tether_cut' },
      { kind: 'contact', sourceId: 2, targetId: 4, tick: 140 },
      { kind: 'contact', ...path }] };
  for (state.tick = start; state.tick <= 176; state.tick += 2) {
    state.entities.get(2).pos.x = state.tick - 60;
    if (state.tick === 160) {
      bus.emit('combat:collisionConsequence', { tick: 160, targetId: 3, targetHostile: true,
        damageApplied: true, targetKilled: true, hullDamage: 100, targetHullMax: 100, surface: 'craft',
        victimLife: { lifeId: 'b', threatClass: 'fodder', dead: true },
        stuntEvidence: { revision: EVIDENCE_REVISION, root, path,
          contact: { aId: 2, bId: 3, aRef: reference, bRef: reference } } });
      state.entities.get(3).alive = false;
      bus.emit('entity:killed', { id: 3, killerId: 1, cause: 'ship_collision' });
    }
    killcamRecorder.update(1 / 60, state);
  }
}

test('a posthumous champion names its affix, a plain Lancer names its counter, and Foundry previews the next room', t => {
  const first = pit(t);
  const plain = first.die();
  assert.equal(plain.teach.killerAnswer, ENEMY_JOB_WORDS.reach.answer);
  assert.ok(plain.teach.nextRound.includes(swarmCourseFor(6, 'helios_core').name));
  assert.equal(plain.cargoShattered, undefined);
  assert.equal(plain.highlight, undefined);
  const second = pit(t);
  second.state.entities.get(4).data.swarmAffix = 'shielded';
  second.bus.emit('entity:killed', { id: 4, killerId: 1 });
  second.state.entities.delete(4);
  assert.match(second.die().teach.killerAnswer, /^Shielded .*pop it/);
});

test('Run Over keeps only the lethal branch, shows actual shattered freight and replays its recorded throw without paying twice', t => {
  const game = pit(t, 3);
  const { state, bus, results } = game;
  addCargo(state, 'cmdty_crystal_silica', 20);
  const loss = applyFragileCargoImpact(state, { playerInvolved: true, playerDeltaV: 500, simTime: 12 }, { bus });
  assert.ok(loss.totalShatteredQty > 0);
  throwShip(game);
  const result = game.die();
  assert.deepEqual(result.bestMoment.bodyIds, [3, 2]);
  assert.equal(result.cargoShattered, loss.totalShatteredQty);
  const root = game.mount();
  assert.match(root.textContent, /You → Wasp Swarmer → Corsair Raider · Roped\. Released\. Crushed\./);
  assert.match(root.textContent, /Cargo lost/);
  // No shop pitch on a death screen, and the game's own spray tag (never a portrait) sprays in.
  assert.equal(root.querySelector('.sf-runover__bridge'), null);
  // The verdict alone: the round is the plate's big figure, never said again in the line.
  assert.match(root.textContent, /Run over(They got you|They threw it back)\./);
  const tag = root.querySelector('.sf-mark--death');
  assert.ok(tag && tag.className.includes('sf-mark--spray'), 'the smiley sprays in on a death');
  assert.equal(root.querySelector('.sf-runover__answer').textContent, result.teach.killerAnswer);
  assert.equal(root.querySelector('.sf-runover__next').textContent, result.teach.nextRound);
  const replay = root.querySelector('.sf-runover__replay');
  assert.ok(replay);
  replay.click();
  assert.equal(state.ui.stageRequest?.scene, 'crucible-killcam');
  const film = decodeKillcamTape(takeKillcamTape());
  assert.equal(film.ships.length, 3);
  assert.equal(film.ships.find(s => s.ship.visual === 'wasp_swarmer').poseAt(10).x, 40);
  replay.click();
  assert.equal(state.ui.stageRequest, null);
  assert.deepEqual(results.lastResult(), result);
  replay.click();
  let launches = 0;
  bus.on('game:new', () => launches++);
  root.querySelector('.sf-runover__again').click();
  assert.equal(launches, 1);
  assert.equal(state.ui.stageRequest, null);
  assert.equal(root.hidden, true);
});

test('a truncated recording keeps the named throw, with no replay action', t => {
  const game = pit(t);
  throwShip(game, 136);
  const result = game.die();
  assert.equal(result.bestMoment.kind, 'relay');
  assert.equal(result.highlight, undefined);
  assert.equal(game.mount().querySelector('.sf-runover__replay'), null);
});

for (const circuit of [false, true]) {
  test(`a ${circuit ? 'Circuit' : 'round 30'} win stages the named carom on demand, then restores the plate`, t => {
    const game = pit(t, 30);
    const { state, bus, results } = game;
    if (circuit) state.run.telemetry.circuit = createCircuitState('helios_core');
    throwShip(game);
    state.run.phase = 'victory';
    bus.emit('run:transitioned', { phase: 'victory' });
    const result = results.lastResult();
    assert.equal(Boolean(result.circuit), circuit);
    const screen = Object.create(crucibleResultsScreen);
    const root = game.mount(screen);
    assert.equal(screen.stage(game.ctx), null, 'no unrelated tail plays before Replay');
    assert.match(root.textContent, /You → Wasp Swarmer → Corsair Raider/);
    const button = root.querySelector(circuit ? '.sf-crres__replay' : '.sf-runover__replay');
    assert.equal(button.textContent, 'Replay');
    button.click();
    assert.equal(state.ui.stageRequest?.scene, 'crucible-killcam');
    // lastResult() returns a structured clone, as does the worker boundary.
    assert.deepEqual(takeKillcamTape(), result.highlight);
    assert.equal(decodeKillcamTape(takeKillcamTape()).ships.length, 3);
    killcamPlaybackTime(decodeKillcamTape(result.highlight).seconds);
    screen.refresh(game.ctx);
    assert.equal(state.ui.stageRequest, null);
    assert.equal(button.textContent, 'Replay');
    button.click();
    assert.equal(killcamPlaybackTime(), 0, 'watching again rewinds the same incident');
    button.click();
    assert.equal(state.ui.stageRequest, null);
    assert.equal(button.textContent, 'Replay');
    if (!circuit) {
      let resumed = 0;
      bus.on('run:swarmDeepRequested', () => resumed++);
      button.click();
      root.querySelector('.sf-runover__again').click();
      assert.equal(resumed, 1);
      assert.equal(state.ui.stageRequest, null);
    }
  });
}
