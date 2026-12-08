// fh2-look-world-arena-rock-themes: a rock the Swarm arena mints wears the same surface family
// as its prepared render stock recipe, so the stock resolves (no cold compose mid-fight).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { SWARM_DEBRIS_TAG, swarmArena } from '../src/systems/swarmArena.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { representativeCombatRecipeForEntity } from '../src/runtime/representativeCombatActors.js';

const SEED = 4242;

function bootSwarm(arenaId) {
  const state = createGameState(SEED);
  const bus = createBus();
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: { x: spec.pos.x, z: spec.pos.z } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  survivalRun.init(ctx);
  survivalArena.init(ctx);
  swarmArena.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId });
  state.run.wave = 1;
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: SEED, arenaId, wave: 1, ruleset: SWARM_RULESET }) });
  bus.emit('run:waveStarted', { wave: 1 });
  state.simTime += 1;
  swarmArena.update();
  return { state, bus };
}

const resolves = (rock) => {
  const recipe = representativeCombatRecipeForEntity(rock);
  return !!(recipe && recipe.data && recipe.data.placeId === rock.data.placeId);
};

for (const arenaId of ['helios_core', 'cinder_sluice']) {
  test(`${arenaId}: every wave-1 rock with an authored body resolves its stock recipe`, () => {
    const h = bootSwarm(arenaId);
    const rocks = h.state.entityList.filter((e) => e.alive !== false && e.type === 'asteroid'
      && e.data && e.data[SWARM_DEBRIS_TAG] === true && e.data.authoredGeologySkin === true && e.data.substance !== 'junk'); // junk has no stock recipe
    assert.ok(rocks.length > 0, 'the field carries authored rocks');
    const missed = rocks.filter((rock) => !resolves(rock));
    if (process.env.ROCK_COUNT) console.log(arenaId, rocks.length - missed.length, '/', rocks.length);
    assert.deepEqual(missed.map((r) => `${r.data.substance}:${r.data.placeId}`), []);
  });
}

test('fracture remnants of a slag rock resolve their stock recipe', () => {
  const h = bootSwarm('helios_core');
  const slag = h.state.entityList.find((e) => e.type === 'asteroid' && e.data && e.data.substance === 'slag'
    && e.data[SWARM_DEBRIS_TAG] === true && !e.data.isChunk);
  assert.ok(slag, 'a slag rock exists');
  const before = new Set(h.state.entityList);
  swarmArena._fractureDebris(slag);
  const kids = h.state.entityList.filter((e) => !before.has(e) && e.type === 'asteroid');
  assert.ok(kids.length > 0, 'remnants spawn');
  for (const kid of kids) {
    if (kid.data.authoredGeologySkin) assert.ok(resolves(kid), `remnant ${kid.data.placeId} resolves`);
    assert.equal(kid.data.material, 'calcite');
  }
});

test('the opening lesson rock resolves its stock recipe', () => {
  const h = bootSwarm('helios_core');
  h.state.simTime += 1;
  const lesson = h.state.entityList.find((e) => e.data && e.data.openingLesson === true);
  if (!lesson) return; // lesson only installs on rooms that teach it
  if (lesson.data.authoredGeologySkin) assert.ok(resolves(lesson));
});
