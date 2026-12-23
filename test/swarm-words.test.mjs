// CX-fh2-fix-swarm-words-one-at-a-time — Swarm words, once each, on the ordinary route:
// a named ranked pair stencils its name when it first combines, a boss break does not
// print BOSS DOWN a second time over the banner, and the final kill's LAST ONE rides
// the clear tally instead of being swallowed by it.
//
// Run: node --test test/swarm-words.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { HERO_BEAT_CAUSES, HERO_BEAT_EVENT } from '../src/systems/heroBeat.js';
import { WAVE_CLEARED_SEAM } from '../src/systems/survivalRun.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';

const DT = 1 / 60;
let victimN = 0;

function boot() {
  const state = createGameState(9);
  state.mode = 'flight';
  state.simTime = 0;
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = {
    id: state.nextEntityId++, alive: true, pos: { x: 3, z: 4 }, type: 'ship',
    hull: 200, hullMax: 200,
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  const ctx = { state, bus, helpers: {}, timeEffects: createTimeEffects(state) };
  swarmJuice.init(ctx);
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  state.run.phase = 'active';
  state.run.wave = 3;
  return { state, bus, emitted, player };
}

function named(h, event) {
  return h.emitted.filter((e) => e.event === event);
}

function kill(h) {
  const id = h.state.nextEntityId++;
  const victim = {
    id, alive: false, type: 'ship', pos: { x: 10, z: 10 },
    data: { runCohort: SURVIVAL_COHORT_TAG, tag: victimN++, stuntThreat: { baseScore: 120, credits: 4 } },
  };
  h.state.entities.set(id, victim);
  h.state.entityList.push(victim);
  h.bus.emit('entity:killed', {
    id, killerId: h.state.playerId, type: 'ship', pos: { x: 10, z: 10 },
    presentation: { cause: 'direct', surface: null, playerCaused: true },
  });
  return victim;
}

function advance(h) {
  h.state.tick += 1;
  h.state.simTime += DT;
  swarmJuice.update(DT, h.state);
}

test('a boss break adds no BOSS DOWN stencil word (the banner says it once); other hero words stay', () => {
  const h = boot();
  try {
    h.bus.emit(HERO_BEAT_EVENT, {
      cause: HERO_BEAT_CAUSES.BOSS_BREAK, pos: { x: 40, z: 0 },
      impactNormal: { x: 0, z: 0 }, massClass: 'heavy',
    });
    advance(h);
    assert.equal(named(h, 'swarm:word').filter((e) => e.payload.word === 'BOSS DOWN').length, 0,
      'no second BOSS DOWN over the named banner');
    h.bus.emit(HERO_BEAT_EVENT, {
      cause: HERO_BEAT_CAUSES.WING_BREAK, pos: { x: 40, z: 0 },
      impactNormal: { x: 0, z: 0 }, massClass: 'medium',
    });
    advance(h);
    advance(h);
    assert.ok(named(h, 'swarm:word').some((e) => e.payload.word === 'SPLIT THE WING'),
      'the other hero beats still stencil');
  } finally {
    swarmJuice.destroy();
  }
});

test('THROW LANDED is said where the throw lands on an enemy, and a let-go that lands on nobody says nothing', () => {
  const h = boot();
  const enemy = { id: 60, alive: true, type: 'ship', pos: { x: 90, z: -20 }, data: {} };
  h.state.entities.set(enemy.id, enemy);
  const letGo = (over = {}) => {
    const rated = { targetId: 50, targetGeneration: 4, classification: 'razor', deliberate: true, ...over };
    h.bus.emit('tether:releaseRated', rated);
    h.bus.emit(HERO_BEAT_EVENT, { cause: HERO_BEAT_CAUSES.RAZOR_RELEASE, pos: { x: 3, z: 4 } });
  };
  const hit = (over = {}) => h.bus.emit('combat:collisionConsequence', {
    otherId: 50, otherGeneration: 4, targetId: enemy.id, targetHostile: true, damageApplied: true, ...over });
  const said = () => { advance(h); advance(h); return named(h, 'swarm:word').filter(e => e.payload.deed === HERO_BEAT_CAUSES.RAZOR_RELEASE); };
  const clear = () => { h.emitted.length = 0; };
  try {
    letGo();
    assert.deepEqual(said(), [], 'the let-go itself is not the deed');
    for (const miss of [{ targetHostile: false }, { otherId: 51 }, { otherGeneration: 5 }, { uncaused: true }, { damageApplied: false }]) hit(miss);
    assert.deepEqual(said(), [], 'nor is a wall, another body, a stranger or a touch');
    hit();
    const [word, second] = said();
    assert.equal(word.payload.word, 'THROW LANDED');
    assert.deepEqual(word.payload.pos, enemy.pos, 'where it landed');
    assert.equal(second, undefined);
    clear();
    hit();
    assert.deepEqual(said(), [], 'once a let-go');
    for (const over of [{ classification: 'clean' }, { deliberate: false }, { roundCut: true }]) { letGo(over); hit(); assert.deepEqual(said(), []); }
    letGo();
    h.state.simTime += 5;
    hit();
    assert.deepEqual(said(), [], 'nothing it meets five seconds later is the let-go\'s doing');
    letGo();
    h.state.player.tether = { active: true, targetId: 50 };
    hit();
    assert.deepEqual(said(), [], 'nor what it meets back on the Rope');
    h.state.player.tether = null;
    letGo();
    h.bus.emit('haul:burst', { coreId: 50, struck: 1, x: 7, z: 8 });
    assert.deepEqual(said().map(e => e.payload.pos), [{ x: 7, z: 8 }], 'a whole haul lands where it bursts');
  } finally {
    swarmJuice.destroy();
  }
});

test('the first razor release that lands is struck as its stamp, however late the store reports it, and is a word too', () => {
  for (const late of [false, true]) {
    const h = boot();
    h.state.entities.set(60, { id: 60, alive: true, type: 'ship', pos: { x: 90, z: -20 }, data: {} });
    const earn = () => h.bus.emit('feat:earned', { id: 'razor_release', wave: 3 });
    const land = () => {
      h.bus.emit('tether:releaseRated', { targetId: 50, classification: 'razor', deliberate: true });
      if (!late) earn();
      h.bus.emit('combat:collisionConsequence', { otherId: 50, targetId: 60, targetHostile: true, targetKilled: true });
    };
    try {
      if (!late) {
        h.bus.emit('tether:releaseRated', { targetId: 50, classification: 'razor', deliberate: true });
        earn();
        advance(h);
        assert.deepEqual(named(h, 'swarm:masteryStamp'), [], 'it has not landed');
      }
      land();
      if (late) earn();
      assert.deepEqual(named(h, 'swarm:masteryStamp').map(e => e.payload.text), ['THROW LANDED']);
      // The page shows one of the two: the word when a lesson keeps the stamp off the glass (swarm-juice-lane).
      advance(h);
      advance(h);
      assert.deepEqual(named(h, 'swarm:word').map(e => e.payload.deed), [HERO_BEAT_CAUSES.RAZOR_RELEASE]);
    } finally {
      swarmJuice.destroy();
    }
  }
});

test('the final kill rides the clear tally as LAST ONE, with no second announcer stencil', () => {
  const h = boot();
  try {
    h.bus.emit('run:waveStarted', { wave: 3 });
    kill(h);
    kill(h);
    h.bus.emit(WAVE_CLEARED_SEAM, { wave: 3 });
    const clear = named(h, 'swarm:roundClear');
    assert.equal(clear.length, 1);
    assert.equal(clear[0].payload.lastOne, true, 'the final-kill cue is carried into the tally');
    assert.equal(named(h, 'swarm:announce').filter((e) => e.payload.kind === 'lastone').length, 0,
      'no separate LAST ONE stencil competing with the tally');
    const hud = Object.create(swarmJuiceHud);
    hud.state = { simTime: h.state.simTime, run: { arenaId: h.state.run.arenaId } };
    hud._dom = null;
    hud._onClear(clear[0].payload);
    assert.equal(hud._clear.lastOne, true, 'the HUD tally model carries LAST ONE into its line');
  } finally {
    swarmJuice.destroy();
  }
});
