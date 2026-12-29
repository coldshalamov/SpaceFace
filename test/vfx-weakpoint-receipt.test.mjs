// WF-12 — a player weak-point hit must be visible in the world, not only as a floating callout.
// combat:weakPointHit previously had no render subscriber; this test pins the authored receipt:
// a directional breach fan and torn-metal streaks at the exact hit position.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';

const source = (readFileSync(new URL('../src/render/vfx.js', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/render/vfx/handlers/shared.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const flashKind = Number(source.match(/const SPR_FLASH = (\d+);/)?.[1]);
const PLAYER_ID = 1;
const TARGET_ID = 9;

function makeCanvas() {
  const listeners = [];
  return {
    addEventListener(type, fn) { listeners.push({ type, fn }); },
    removeEventListener(type, fn) {
      for (let i = listeners.length - 1; i >= 0; i--) {
        if (listeners[i].type === type && listeners[i].fn === fn) listeners.splice(i, 1);
      }
    },
    dispatchEvent() { return true; },
  };
}

function makeHarness() {
  const scene = new THREE.Scene();
  const player = {
    id: PLAYER_ID, type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, shield: 0,
  };
  const target = {
    id: TARGET_ID, type: 'ship', alive: true,
    pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, shield: 0,
  };
  const state = {
    playerId: PLAYER_ID,
    entities: new Map([[PLAYER_ID, player], [TARGET_ID, target]]),
    entityList: [player, target],
    simTime: 12,
    tick: 720,
    settings: {
      video: { particleQuality: 'high', motionReduce: false },
      accessibility: { flashReduce: false },
    },
    render: { scene, renderer: { domElement: makeCanvas() } },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => player } });
  return { system, bus, state, target };
}

function liveParticles(system, id = 'shard') {
  const pool = system._leanEffects;
  pool.advance(0);
  return Array.from({ length: pool.families[id].highWater }, (_, i) => pool.evaluate(id, i)).filter(Boolean);
}

// FX-37 (9c29b716a2) removed the breach fan from this receipt: the arc bonus
// is announced before routeDamage, so it cannot establish a breach picture —
// the settled damage hit seats the material fan. The receipt itself now emits
// only the juice cue and one flash at the exact hit position. (The former
// source-regex subscription test was wording-only; the bus behaviour below
// proves the subscription.)
test('weak-point receipt announces the arc bonus with a flash and juice cue, without inventing a breach', () => {
  const { system, bus } = makeHarness();
  const cues = [];
  bus.on('presentation:vfxCue', (p) => cues.push(p));

  // Hit on the target's east flank, offset from its center.
  bus.emit('combat:weakPointHit', {
    targetId: TARGET_ID, ownerId: PLAYER_ID, label: 'SPINE', mult: 1.8,
    pos: { x: 48, z: 0 },
  });

  const flashes = (system._spr || []).filter((sprite) => sprite && sprite.alive && sprite.kind === flashKind);
  assert.ok(flashes.length >= 1, 'weak-point receipt must flash at the hit point');
  assert.ok(flashes.some((sprite) => Math.abs(sprite.x - 48) < 1.5 && Math.abs(sprite.z) < 1.5),
    'the flash must sit at the supplied hit point');
  assert.equal(liveParticles(system).length, 0,
    'the arc announcement alone must not invent breach shards; the damage hit seats those');
  assert.equal(liveParticles(system, 'streak').length, 0,
    'the arc announcement alone must not invent torn-metal streaks');

  const cue = cues.find((c) => c.id === 'combat.weakPoint');
  assert.ok(cue, 'a combat.weakPoint juice cue must be emitted');
  assert.equal(cue.magnitude, 2);
  system.destroy();
});

test('weak-point receipt with no renderer scene is a no-op', () => {
  const { system, bus } = makeHarness();
  const cues = [];
  bus.on('presentation:vfxCue', (p) => cues.push(p));
  system._scene = null;
  assert.doesNotThrow(() => {
    bus.emit('combat:weakPointHit', { targetId: TARGET_ID, pos: { x: 48, z: 0 } });
  });
  assert.equal(cues.length, 0, 'scene-absent weak-point events must not emit presentation cues');
  assert.equal(system.inspect().liveParticles, 0, 'scene-absent weak-point events must not spawn particles');
  assert.equal(system._liveTrailStreakCount, 0, 'scene-absent weak-point events must not spawn streaks');
  assert.equal(system._liveSpriteCount, 0, 'scene-absent weak-point events must not spawn sprites');
});
