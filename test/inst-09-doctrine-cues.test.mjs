import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveAudioCueRecipeId } from '../src/audio/audioSystem.js';
import { createDoctrineTellMethods } from '../src/render/vfx/doctrineTellVfx.js';

test('INST-09 doctrine setup, telegraph, commit, and aftermath are four cues', () => {
  const ids = [
    'presentation.combat.doctrine_setup',
    'presentation.combat.doctrine_telegraph',
    'presentation.combat.doctrine_commit',
    'presentation.combat.doctrine_aftermath',
  ].map((cue) => resolveAudioCueRecipeId(cue));
  assert.equal(new Set(ids).size, 4);
  for (const id of ids) {
    assert.notEqual(id, 'sfx_encounter_escalation');
    assert.match(id, /^sfx_doctrine_/);
  }
});

test('a doctrine tell uses captured bearing during birth delay and follows only its exact life', () => {
  const player = { id: 1, occupantGeneration: 1, pos: { x: 0, z: 0 } };
  const replacement = { id: 2, occupantGeneration: 8, pos: { x: 0, z: 200 } };
  const entities = new Map([[1, player]]);
  const represented = new Map();
  const bearings = [];
  const host = Object.assign(createDoctrineTellMethods({
    DOCTRINE_TELL_KIND: { GENERIC: 0 },
    DOCTRINE_TELL_MIN_LIFE: 0.5,
    DOCTRINE_TELL_POOL: 2,
    DOCTRINE_TELL_PULSE: 0.1,
  }), {
    _scene: {},
    state: { playerId: 1, tick: 22, render: { combatActors: {
      active: true,
      entities: represented,
      owns: (id, generation) => represented.get(id)?.occupantGeneration === generation,
    } } },
    _ent: (id) => entities.get(id),
    _doctrineTells: [{ alive: false }, { alive: false }],
    _isReduced: () => false,
    _doctrineTellOnScreen: () => false,
    _spawnDoctrineTellOffscreenCue: (_, __, x, z, ux, uz) => bearings.push([ux, uz]),
  });
  host._beginDoctrineTell({
    entityId: 2, sourceGeneration: 7, sourceX: -100, sourceZ: 0,
    targetId: 1, targetGeneration: 1, targetX: 3, targetZ: 4, tick: 20,
  });
  assert.deepEqual(bearings, [[-1, 0]]);
  entities.set(2, replacement);
  host._updateDoctrineTells(0.1);
  assert.deepEqual(bearings.at(-1), [-1, 0]);

  represented.set(2, { id: 2, occupantGeneration: 7, pos: { x: 0, z: -50 } });
  host._updateDoctrineTells(0.1);
  assert.deepEqual(bearings.at(-1), [0, -1]);

  entities.set(1, { ...player, occupantGeneration: 2, pos: { x: 200, z: 200 } });
  assert.deepEqual(host._doctrineTellEndpoints(host._doctrineTells[0]).targetPos, { x: 3, z: 4 });

  host.state.tick = 51;
  host._updateDoctrineTells(0.1);
  assert.equal(host._doctrineTellActive, 0);
  const count = bearings.length;
  host._beginDoctrineTell({ entityId: 3, sourceGeneration: 1, tick: 51 });
  assert.equal(bearings.length, count);
});
