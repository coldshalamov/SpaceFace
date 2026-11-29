import test from 'node:test';
import assert from 'node:assert/strict';
import { createPictureActorLayer, pictureActorLifeKey } from '../src/render/worker/pictureActorLayer.js';
import { COMBAT_DRAW_ROW as ROW } from '../src/runtime/combatDrawPacket.js';
import { createRepresentativeCombatActorView, REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';
import {
  createAdventurePlayerRecipe, FIRST_ADVENTURE_PLAYER_RECIPE_KEY, readAdventurePlayerRecipe,
} from '../src/runtime/adventurePlayerPictureRecipe.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';

function harness(overrides = {}) {
  const actors = createRepresentativeCombatActorView();
  const attached = new Set();
  const prepared = [];
  const released = [];
  const reports = [];
  const layer = createPictureActorLayer({
    admissionGeneration: 3,
    lifecycleGeneration: 4,
    beginRoster: (_, { sequence }) => reports.push(sequence),
    prepare(actor) {
      const root = { key: pictureActorLifeKey(actor) };
      prepared.push(root);
      return root;
    },
    attach(root) { attached.add(root); },
    pose(root, actor) { root.x = actor.pos.x; },
    release(root) { attached.delete(root); released.push(root); },
    observe(root) { return attached.has(root) && root.x < 100 ? 'visible' : 'off-camera'; },
    ...overrides,
  });
  function packet(sequence, roster, epoch = 1, actorView = actors, playerRecipe = null) {
    const rows = new Float64Array(roster.length * ROW.STRIDE);
    for (const [index, { id, generation = 1, birthTick = 0, appearance = 0, key = 1000000000, x }] of roster.entries()) {
      const at = index * ROW.STRIDE;
      rows[at + ROW.ID] = id;
      rows[at + ROW.BIRTH_GENERATION] = generation;
      rows[at + ROW.BIRTH_TICK] = birthTick;
      rows[at + ROW.APPEARANCE_REVISION] = appearance;
      rows[at + ROW.VISUAL_KEY] = key;
      rows[at + ROW.X] = x;
      if (key === playerRecipe?.key) rows[at + ROW.TEAM] = playerRecipe.team;
    }
    assert.equal(actorView.apply({
      scope: REPRESENTATIVE_COMBAT_SCOPE, rows, rowCount: roster.length, sequence, epoch, coverageTick: sequence,
      playerId: roster.find(actor => actor.key === playerRecipe?.key)?.id, playerRecipe,
    }), true);
    return { actors: actorView, observation: { admissionGeneration: 3, lifecycleGeneration: 4, epoch, sequence, coverageTick: sequence } };
  }
  return { layer, packet, actors, attached, prepared, released, reports };
}

test('renewed actor views reuse the exact decoded Adventure player fit and pose the new view', () => {
  const key = FIRST_ADVENTURE_PLAYER_RECIPE_KEY;
  function playerRecipe(fit, appearance = null) {
    return createAdventurePlayerRecipe(makeShipEntitySpec('ship_kestrel', {
      factionId: 'faction_free', isPlayer: true, appearance,
      fittings: fittingsFromDefaultModules('ship_kestrel', [fit, 'mod_shield_booster_s']),
      legacyWeaponFallback: false,
    }), key);
  }
  const original = playerRecipe('wpn_pulse_laser_s');
  const equivalent = readAdventurePlayerRecipe(structuredClone(original));
  assert.ok(equivalent);
  assert.notEqual(equivalent, original);
  assert.equal(equivalent.data.appearance, null);
  assert.equal(equivalent.data.weapons.length, 1);
  assert.deepEqual(equivalent, original);

  for (const changed of [
    playerRecipe('wpn_autocannon_s'),
    playerRecipe('wpn_pulse_laser_s', { hullColor: '#4c5e60', decalId: 'none' }),
  ]) {
    assert.ok(changed);
    const root = {};
    let prepareCount = 0;
    const { layer, packet, actors, released } = harness({
      prepare() { prepareCount++; return root; },
    });
    const player = { id: 1, key, x: 3 };
    assert.equal(layer.select(packet(120, [player], 1, actors, original)), true);
    const renewedView = createRepresentativeCombatActorView();
    assert.equal(layer.select(packet(120, [{ ...player, x: 11 }], 1, renewedView, equivalent)), true);
    assert.equal(layer.rootFor(1, 1), root);
    assert.equal(root.x, 11);
    assert.equal(prepareCount, 1);
    assert.deepEqual(released, []);
    assert.equal(layer.select(packet(121, [{ ...player, x: 15 }], 1, renewedView, changed)), false);
    assert.equal(layer.lastRefusal.reason, 'actor-root-already-owned');
    assert.equal(prepareCount, 2);
    assert.equal(root.x, 11);
    assert.deepEqual(released, []);
    layer.dispose();
    assert.deepEqual(released, [root]);
  }
});

test('committed births, appearance changes, death and a new epoch own exact roots', () => {
  const { layer, packet, actors, prepared, released, attached, reports } = harness();
  assert.equal(layer.select(packet(1, [{ id: 1, x: 3 }])), true);
  const player = layer.rootFor(1, 1);
  const next = packet(2, [{ id: 1, x: 11 }, { id: 2, x: 130 }]);
  actors.presentSample(0.5, 0);
  assert.equal(layer.select(next), true);
  assert.equal(player.x, 7);
  assert.equal(layer.observe(1, 1), 'visible');
  assert.equal(layer.observe(2, 1), 'off-camera');
  actors.presentSample(1, 0);
  assert.equal(layer.select(next), true);
  assert.equal(player.x, 11);
  assert.equal(prepared.length, 2);
  assert.deepEqual(reports, [1, 2]);

  assert.equal(layer.select(packet(3, [{ id: 1, x: 12, appearance: 1 }, { id: 2, x: 8, generation: 2 }])), true);
  assert.equal(layer.rootFor(2, 1), null);
  assert.notEqual(layer.rootFor(1, 1), player);
  assert.equal(released.length, 2);
  assert.equal(layer.select(packet(4, [{ id: 1, x: 15, appearance: 1 }])), true);
  assert.equal(layer.rootFor(2, 2), null);
  assert.equal(attached.size, 1);
  const oldEpochPlayer = layer.rootFor(1, 1);
  assert.equal(layer.select(packet(1, [{ id: 1, x: 40, appearance: 1 }], 2)), true);
  assert.notEqual(layer.rootFor(1, 1), oldEpochPlayer);
  layer.dispose();
  layer.dispose();
  assert.equal(attached.size, 0);
  assert.equal(released.length, prepared.length);
});

test('terminal prepare refusal keeps its exact authored life and cause across repeated selection', () => {
  const failure = { phase: 'gpu-residency', reason: 'Exact shader link failed' };
  const { layer, packet } = harness({
    prepare(actor) { return actor.occupantGeneration === 8 ? false : {}; },
    readPrepareRefusal(actor) { assert.equal(actor.id, 19); return failure; },
  });
  const refused = packet(12, [{ id: 19, generation: 8, birthTick: 7, appearance: 3, x: 4 }]);
  assert.equal(layer.select(refused), false);
  assert.equal(layer.waitingForAssets, false);
  const receipt = layer.lastRefusal;
  assert.deepEqual(receipt, { phase: 'prepare', reason: 'actor-prepare-refused', epoch: 1, sequence: 12, coverageTick: 12,
    life: { epoch: 1, id: 19, generation: 8, birthTick: 7, recipe: 1000000000, appearanceRevision: 3 }, detail: failure });
  assert.equal(layer.select(refused), false);
  assert.equal(layer.lastRefusal, receipt);
  assert.equal(layer.select(packet(13, [{ id: 19, generation: 9, birthTick: 13, x: 5 }])), true);
  assert.equal(layer.lastRefusal, null);
});

test('pose refusal names the current life without poisoning a later accepted draw', () => {
  let ready = false;
  const { layer, packet } = harness({ pose: () => ready });
  const current = packet(9, [{ id: 20, generation: 4, birthTick: 6, x: 3 }]);
  assert.equal(layer.select(current), false);
  assert.equal(layer.lastRefusal.phase, 'pose');
  assert.equal(layer.lastRefusal.life.id, 20);
  ready = true;
  assert.equal(layer.select(current), true);
  assert.equal(layer.lastRefusal, null);
});

test('pending roots stay detached across commits and rejected or partial observations never publish', () => {
  let ready = false;
  const calls = [];
  const { layer, packet, attached, released, reports } = harness({
    prepare(actor) {
      calls.push(actor.id);
      if (actor.id === 3) return false;
      return actor.id === 2 && !ready ? null : {};
    },
  });
  const first = packet(1, [{ id: 1, x: 1 }, { id: 2, x: 2 }]);
  assert.equal(layer.select(first), false);
  assert.equal(layer.rootFor(1, 1), null);
  assert.equal(attached.size, 0);
  const second = packet(2, [{ id: 1, x: 15 }, { id: 2, x: 22 }]);
  assert.equal(layer.select(second), false);
  assert.deepEqual(calls, [1, 2, 2]);
  ready = true;
  assert.equal(layer.select(second), true);
  assert.equal(layer.rootFor(1, 1).x, 15);
  assert.equal(attached.size, 2);
  assert.equal(layer.select(first), false);
  assert.equal(layer.observe(2, 1), null);
  assert.equal(layer.select({ ...second, observation: { ...second.observation, admissionGeneration: 2 } }), false);
  assert.equal(layer.select({ ...second, observation: { ...second.observation, complete: false } }), false);
  assert.equal(released.length, 0);

  const bad = packet(3, [{ id: 3, x: 1 }]);
  assert.equal(layer.select(bad), false);
  assert.equal(layer.select(bad), false);
  assert.deepEqual(calls, [1, 2, 2, 2, 3]);
  assert.equal(attached.size, 2);
  assert.deepEqual(reports, [1, 2, 3]);
  assert.equal(layer.select(packet(4, [])), true);
  assert.equal(attached.size, 0);
  assert.equal(released.length, 2);
});

test('a compatible promotion transfers its root only after the complete next roster is ready', () => {
  let neighborReady = false;
  const rebound = [];
  const { layer, packet, released, attached } = harness({
    prepare: actor => actor.id === 2 && !neighborReady ? null : {},
    canRebind: (previous, actor) => previous.occupantGeneration === 1 && actor.occupantGeneration === 2,
    rebind: (root, actor) => rebound.push([root, actor.occupantGeneration]),
  });
  assert.equal(layer.select(packet(1, [{ id: 1, x: 3 }])), true);
  const root = layer.rootFor(1, 1);
  const next = packet(2, [{ id: 1, generation: 2, birthTick: 2, x: 10 }, { id: 2, x: 12 }]);
  assert.equal(layer.select(next), false);
  assert.ok(attached.has(root));
  assert.deepEqual(rebound, []);
  neighborReady = true;
  assert.equal(layer.select(next), true);
  assert.equal(layer.rootFor(1, 1), null);
  assert.equal(layer.rootFor(1, 2), root);
  assert.equal(root.x, 10);
  assert.deepEqual(rebound, [[root, 2]]);
  assert.ok(!released.includes(root));
  layer.dispose();
  assert.equal(released.filter(item => item === root).length, 1);
});

test('a camera-only roster change prepares new coverage without evicting the last picture early', () => {
  let arrived = false;
  const { layer, packet, attached } = harness({ prepare: actor => actor.id === 2 && !arrived ? null : {} });
  const sample = packet(5, [{ id: 1, x: 4 }, { id: 2, x: 12 }]);
  const [first, second] = sample.actors.entities;
  function atCamera(revision, entities) {
    return { ...sample, actors: { ...sample.actors, entities, byId: new Map(entities.map(actor => [actor.id, actor])),
      residencyRevision: revision } };
  }
  assert.equal(layer.select(atCamera(1, [first])), true);
  const old = layer.rootFor(1, 1);
  const moved = atCamera(2, [second]);
  assert.equal(layer.select(moved), false);
  assert.equal(layer.waitingForAssets, true);
  assert.ok(attached.has(old));
  assert.equal(layer.rootFor(2, 1), null);
  arrived = true;
  assert.equal(layer.select(moved), true);
  assert.equal(layer.rootFor(2, 1).x, 12);
  assert.equal(attached.has(old), false);
  layer.dispose();
});
