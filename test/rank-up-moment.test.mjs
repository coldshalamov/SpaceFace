// fh2-feel-verbs-rank-up-moment — taking a power card is a moment on your ship.
//
// Driven through the live route: the exact `run:primitiveRanked { id, rank, total }` payload
// runSession emits on a pick (src/systems/runSession.js) lands on the bus both swarmJuice
// (sim) and the VFX owner (render) subscribe to. One ranking earns exactly one flare note and
// one stencil word at the ship, coloured by the card's family; a receipt with no id earns none.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { runSession } from '../src/systems/runSession.js';
import { withPilotLiveNodesForTest, PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';
import { SWARM_RANK_BOUNCE_ID } from '../src/data/swarmRanks.js';
import { vfx } from '../src/render/vfx.js';
import {
  RANK_UP_FAMILY_COLOURS,
  hullHitFlashBook,
  rankUpFlareState,
  syncHullHitFlash,
} from '../src/render/hullHitFlash.js';
import { IMPACT_CHAIN } from '../src/data/killBeat.js';

function boot(playerId) {
  const state = createGameState(9);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = {
    id: playerId, alive: true, pos: { x: 4, z: -2 }, type: 'ship',
    hull: 200, hullMax: 200,
  };
  state.nextEntityId = Math.max(state.nextEntityId, playerId + 1);
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.simTime = 2;
  state.tick = 120;
  hullHitFlashBook.clear();

  swarmJuice.init({ state, bus, helpers: {} });
  const vfxSystem = Object.create(vfx);
  state.render = { scene: new THREE.Scene() };
  vfxSystem.init({ state, bus, helpers: {} });
  return {
    state, bus, emitted, player, vfxSystem,
    named: (event) => emitted.filter((e) => e.event === event),
    destroy() { vfxSystem.destroy?.(); swarmJuice.destroy(); },
  };
}

/** A one-mesh ship group whose authored emissive is black, so the painted clone reads pure. */
function shipGroup() {
  const mat = new THREE.MeshStandardMaterial({ color: 0x8899aa });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  const group = new THREE.Group();
  group.add(mesh);
  return { group, mesh, mat };
}

test('one ranking: one word at the ship and one hull flare, gone after 250 ms', () => {
  const h = boot(101);
  try {
    const { group, mesh, mat } = shipGroup();
    h.bus.emit('run:primitiveRanked', { id: 'gunner_plus_shot', rank: 1, total: 1 });

    const words = h.named('swarm:word');
    assert.equal(words.length, 1, 'exactly one stencil word per ranking');
    assert.equal(words[0].payload.word, '+1 SHOT');
    assert.equal(words[0].payload.kind, 'rank');
    assert.deepEqual(words[0].payload.pos, { x: 4, z: -2 }, 'the word stands at the ship');
    assert.ok(Math.abs(words[0].payload.atS - (2 + IMPACT_CHAIN.wordS)) < 1e-9);

    const rankUps = h.named('swarm:rankUp');
    assert.equal(rankUps.length, 1, 'exactly one flare announcement per ranking');
    assert.equal(rankUps[0].payload.entityId, h.player.id);
    assert.equal(rankUps[0].payload.family, 'gun');

    const flare = rankUpFlareState(h.player.id, 2, false);
    assert.ok(flare && flare.level > 0.9, 'the flare is live at full on the pick');
    assert.deepEqual([...flare.rgb], [...RANK_UP_FAMILY_COLOURS.gun]);

    const level = syncHullHitFlash(h.player.id, group, 2, false);
    assert.ok(level > 0.9, 'the renderer pass paints the flare');
    assert.ok(mesh.material !== mat, 'the private clone is swapped in');
    const e = mesh.material.emissive;
    assert.ok(e.r > e.g && e.g > e.b, `gun amber-white reads r>g>b (got ${e.r},${e.g},${e.b})`);

    assert.equal(rankUpFlareState(h.player.id, 2.26, false), null, 'gone after 250 ms');
    assert.equal(syncHullHitFlash(h.player.id, group, 2.26, false), 0);
    assert.equal(mesh.material, mat, 'the authored material is back after the flare');
  } finally {
    h.destroy();
  }
});

test('colour by family, and the word carries the rank past I', () => {
  const h = boot(202);
  try {
    const { group, mesh } = shipGroup();
    // Mind family: violet (blue over red over green), word "STRONG MIND II" at rank 2.
    h.bus.emit('run:primitiveRanked', { id: 'conjurer_strong_mind', rank: 2, total: 3 });
    assert.equal(h.named('swarm:word')[0].payload.word, 'STRONG MIND II');
    assert.equal(h.named('swarm:rankUp')[0].payload.family, 'mind');
    assert.deepEqual([...rankUpFlareState(h.player.id, 2, false).rgb],
      [...RANK_UP_FAMILY_COLOURS.mind]);
    syncHullHitFlash(h.player.id, group, 2, false);
    const e = mesh.material.emissive;
    assert.ok(e.b > e.r && e.r > e.g, `mind violet reads b>r>g (got ${e.r},${e.g},${e.b})`);

    // A second ranking at a later sim time: body green, one more word, fresh flare.
    h.state.simTime = 5;
    h.bus.emit('run:primitiveRanked', { id: 'juggernaut_plating', rank: 1, total: 4 });
    assert.equal(h.named('swarm:word').length, 2);
    assert.equal(h.named('swarm:word')[1].payload.word, 'PLATING');
    assert.equal(h.named('swarm:rankUp')[1].payload.family, 'body');
    const flare = rankUpFlareState(h.player.id, 5, false);
    assert.ok(flare && flare.level > 0.9 && flare.family === 'body');
    assert.deepEqual([...flare.rgb], [...RANK_UP_FAMILY_COLOURS.body]);
  } finally {
    h.destroy();
  }
});

test('a ranking receipt with no id flares nothing and words nothing', () => {
  const h = boot(303);
  try {
    h.bus.emit('run:primitiveRanked', { rank: 1, total: 9 });
    h.bus.emit('run:primitiveRanked', { id: '', rank: 1, total: 9 });
    assert.equal(h.named('swarm:word').length, 0);
    assert.equal(h.named('swarm:rankUp').length, 0);
    assert.equal(rankUpFlareState(h.player.id, 2, false), null);
  } finally {
    h.destroy();
  }
});

test('a ranked pick through runSession: one hull flare, no legacy nodeTaken burst; unranked keeps the burst', () => {
  withPilotLiveNodesForTest([...PILOT_LIVE_NODE_IDS], () => {
    const h = boot(404);
    try {
      const fx = h.vfxSystem._powerFx;
      assert.ok(fx, 'the VFX kit is warmed by init');
      runSession.init({ state: h.state, bus: h.bus, helpers: {} });
      h.state.tick = 0;
      h.state.simTime = 0;
      h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 5 });
      for (const [from, to] of [['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'], ['wave_intro', 'active']]) {
        h.bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: to, reason: 'test', tick: 0 });
      }
      h.state.simTime = 2;
      h.state.tick = 120;
      const playerId = h.state.playerId;
      assert.ok(playerId != null, 'the run has a player ship');
      const pick = (id) => {
        h.state.run.pilot = { ...h.state.run.pilot, banked: 1, offer: { cards: [id], rerolls: 0 } };
        return runSession.choosePilotCard(h.state, 0);
      };

      const sparksBefore = fx.stats.particles;
      assert.equal(pick(SWARM_RANK_BOUNCE_ID), true);
      const nodeTaken = h.named('pilot:nodeTaken');
      assert.equal(nodeTaken.length, 1, 'runSession still emits its nodeTaken receipt');
      assert.equal(nodeTaken[0].payload.door, 'swarm');
      assert.equal(nodeTaken[0].payload.nodeId, SWARM_RANK_BOUNCE_ID);
      assert.equal(h.named('swarm:rankUp').length, 1, 'exactly one flare announcement');
      const flare = rankUpFlareState(playerId, 2, false);
      assert.ok(flare && flare.level > 0.9, 'one hull flare on the ranked pick');
      assert.equal(fx.stats.particles, sparksBefore, 'no legacy branch burst for a ranked card');

      assert.equal(rankUpFlareState(playerId, 2.26, false), null, 'the flare has expired');
      assert.equal(pick('gunner_steady_hands'), true);
      assert.equal(h.named('pilot:nodeTaken').length, 2);
      assert.equal(h.named('swarm:rankUp').length, 1, 'an unranked card announces no flare');
      assert.equal(rankUpFlareState(playerId, 2, false), null);
      assert.ok(fx.stats.particles > sparksBefore, 'an unranked pick keeps the legacy nodeTaken burst');
    } finally {
      h.destroy();
    }
  });
});
