// W-482/483/485/541 — the rock is the gun: Line rating, arena ladder
// (build_map §33/§34 rows 482–485, 541)
//
// 482: waves 1–10 player kills file into impact/gun/other buckets — ≥60 % impact.
// 483: the Line rating is tonnes riding the line; thresholds light the new class.
// 485: arena scale and camera open grow with the rating, read-only for consumers.
// 541: the ten-arena Cull ladder is ordered by scale step against rating bands.

import test from 'node:test';
import assert from 'node:assert/strict';

import { rockCore, ROCK_CORE_EVENTS } from '../src/systems/rockCore.js';
import {
  LINE_RATING_THRESHOLDS_T, lineTierForRating, lineThrowTierForBody,
} from '../src/data/lineRating.js';
import {
  rockGunKillBucket, rockGunImpactShare, ROCK_GUN_SHARE_TARGET, ROCK_GUN_WAVE_MAX,
} from '../src/data/rockGunTape.js';
import { CULL_ARENA_LADDER } from '../scripts/lib/arenaHarness.mjs';

function makeBus() {
  const emitted = [];
  return {
    emitted,
    emit(event, payload) { emitted.push({ event, payload }); },
    on(name, fn) { (this._handlers ||= {})[name] = fn; return () => { delete this._handlers[name]; }; },
    off() {},
    fire(name, payload) { const f = this._handlers && this._handlers[name]; if (f) f(payload); },
  };
}

function body(id, mass, x = 0, z = 0, radius = 8) {
  return { id, mass, radius, pos: { x, z }, vel: { x: 0, z: 0 }, alive: true, data: {} };
}

function makeState() {
  const entities = new Map();
  const player = body('player_1', 50);
  entities.set(player.id, player);
  return {
    simTime: 0,
    playerId: player.id,
    entities,
    combat: { attachments: { byId: {} } },
    run: { kind: 'survival', wave: 3 },
    rockCore: null,
  };
}

function makeSystem(state, bus = makeBus()) {
  const sys = Object.create(rockCore);
  sys.init({ state, bus, helpers: {} });
  return sys;
}

function attach(state, attachId, targetId, defId = 'attachment_massline') {
  state.combat.attachments.byId[attachId] = {
    defId, state: 'active', ownerId: state.playerId, targetId,
  };
}

test('w-482: player kills in waves 1–10 file into the rock-gun ledger', () => {
  const state = makeState();
  const bus = makeBus();
  makeSystem(state, bus);
  const kill = (tag, killerId = 'player_1') => bus.fire('entity:killed', {
    id: 'e' + Math.random(), killerId,
    presentation: { tag, playerCaused: killerId === 'player_1' },
  });
  for (let i = 0; i < 7; i++) kill('massline_throw');
  for (let i = 0; i < 3; i++) kill('projectile');
  kill('massline_throw', 'npc_raider');       // not player-caused — ignored
  const l = state.rockCore.killLedger;
  assert.equal(l.impact, 7);
  assert.equal(l.gun, 3);
  assert.ok(rockGunImpactShare(l) >= ROCK_GUN_SHARE_TARGET,
    `impact share ${rockGunImpactShare(l)} ≥ ${ROCK_GUN_SHARE_TARGET}`);
});

test('w-482: kills outside the waves or outside a survival run do not count', () => {
  const state = makeState();
  const bus = makeBus();
  makeSystem(state, bus);
  state.run.wave = ROCK_GUN_WAVE_MAX + 1;
  bus.fire('entity:killed', { id: 'a', killerId: 'player_1', presentation: { tag: 'massline_throw' } });
  state.run.wave = 4;
  state.run.kind = 'adventure';
  bus.fire('entity:killed', { id: 'b', killerId: 'player_1', presentation: { tag: 'massline_throw' } });
  assert.equal(state.rockCore.killLedger.impact, 0);
  // And the bucketer itself is honest about unknown tags.
  assert.equal(rockGunKillBucket({ presentation: { tag: 'mystery_heart_attack' } }), 'other');
  assert.equal(rockGunKillBucket({ cause: 'terrain_collision' }), 'impact');
  // The real receipt keeps the provenance tag inside presentation.impactLink; a tag-shaped
  // cause (the whip kill path) is still an impact kill — both read 'other' before the fix.
  assert.equal(rockGunKillBucket({ presentation: { impactLink: { tag: 'massline_throw' } } }), 'impact');
  assert.equal(rockGunKillBucket({ presentation: { impactLink: { tag: 'tow_flail' } } }), 'impact');
  assert.equal(rockGunKillBucket({ cause: 'massline_whip' }), 'impact');
  // The canonical whip payload pairs a top-level 'massline_whip' cause with a generic
  // presentation cause — the physical cause must win over the generic fallback.
  assert.equal(rockGunKillBucket({
    cause: 'massline_whip',
    presentation: { cause: 'generic', impactLink: null },
  }), 'impact');
});

test('w-483: the Line rating is the tonnes riding the line, and a threshold lights the class', () => {
  const state = makeState();
  const bus = makeBus();
  const sys = makeSystem(state, bus);
  // A light rock on the line: under the first threshold, tier 0.
  state.entities.set('rock1', body('rock1', 12, 40, 0));
  attach(state, 'a1', 'rock1');
  sys.update(1 / 60, state);
  assert.equal(state.rockCore.ratingT, 12);
  assert.equal(state.rockCore.tier, 0);
  // Add a boulder: past the 25 t threshold — the new class lights in Line colour.
  state.entities.set('rock2', body('rock2', 80, -40, 0));
  attach(state, 'a2', 'rock2');
  sys.update(1 / 60, state);
  assert.equal(state.rockCore.ratingT, 92);
  assert.ok(state.rockCore.tier >= 2, `92t lands tier ${state.rockCore.tier}`);
  const unlock = bus.emitted.find((e) => e.event === ROCK_CORE_EVENTS.unlocked);
  assert.ok(unlock, 'the newly-movable class lit');
  assert.equal(unlock.payload.tier, state.rockCore.tier);
  assert.equal(lineTierForRating(25), 1);
  assert.equal(lineTierForRating(LINE_RATING_THRESHOLDS_T[5]), 5);
});

test('w-483: the rating gate makes over-class bodies score immovable', () => {
  // A hulk-class body reads tier ≥4 against a T1 line — the massline scoring
  // gate (masslineTargetScoring opts.lineTier/throwTierOf) is wired in tetherGameplay.
  const heavy = { mass: 900, radius: 80, pos: { x: 0, z: 0 } };
  assert.ok(lineThrowTierForBody(heavy) >= 4, `an 80wu body needs tier ${lineThrowTierForBody(heavy)}`);
  const pebble = { mass: 5, radius: 4, pos: { x: 0, z: 0 } };
  assert.equal(lineThrowTierForBody(pebble), 0);
});

test('w-485: arena scale and camera open ride the rating, inert at tier zero', () => {
  const state = makeState();
  const sys = makeSystem(state, makeBus());
  sys.update(1 / 60, state);
  assert.equal(state.rockCore.cameraZoomFloor, 0, 'tier 0 does not open the frame');
  assert.equal(state.rockCore.arenaRadiusScale, 1.0);
  state.entities.set('big', body('big', 400, 50, 0));
  attach(state, 'a1', 'big');
  sys.update(1 / 60, state);
  assert.ok(state.rockCore.tier >= 3, `400t lands tier ${state.rockCore.tier}`);
  assert.ok(state.rockCore.cameraZoomFloor > 0.25, 'the frame opens with the rating');
  assert.ok(state.rockCore.arenaRadiusScale > 1.3, 'the room widens');
  assert.ok(state.rockCore.winchDrumScale > 1.3, 'the winch head visibly thickens');
});

test('w-541: the ten-arena Cull ladder climbs by scale step against rating bands', () => {
  assert.equal(CULL_ARENA_LADDER.length, 10, 'ten arenas on the ladder');
  let prevStep = 0, prevMin = -1, prevOrder = 0;
  for (const arena of CULL_ARENA_LADDER) {
    assert.ok(arena.step > prevOrder, `${arena.id} is ordered on the ladder`);
    assert.ok(arena.scaleStep >= prevStep, `${arena.id} does not shrink (${arena.scaleStep})`);
    assert.ok(arena.lineRatingMinT >= prevMin, `${arena.id} rating band does not regress`);
    assert.ok(arena.id && arena.sector && arena.mechanic, `${arena.id} is a real authored room`);
    prevOrder = arena.step;
    prevStep = arena.scaleStep;
    prevMin = arena.lineRatingMinT;
  }
});
