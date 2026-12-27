import test from 'node:test';
import assert from 'node:assert/strict';
import { createWeaponImpactVfxMethods } from '../src/render/vfx/weaponImpactVfx.js';
import { presentedCombatCuePayload, snapshotCombatImpactCue } from '../src/runtime/requiredCombatOutcomes.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';

function mount() {
  const sprites = [], trails = [];
  return {
    ...createWeaponImpactVfxMethods({ SPR_FLASH: 'flash' }),
    state: { playerId: 1 }, _scene: {}, sprites, trails,
    _isReduced: () => false, _tableVfxCulled: () => false, _emitJuiceCue() {},
    _spawnProjectileTrailStreak(...args) { trails.push(args); },
    _spawnSprite(...args) { sprites.push(args); },
  };
}

test('a committed piercing hit carries both faces with the presented hull', () => {
  const actor = { occupantGeneration: 3, pos: { x: 0, y: 10, z: 0 } };
  const state = { entities: new Map([[2, actor]]) };
  const kind = 'combat:damage';
  const exitPoint = { x: 4, y: 14, z: 0 };
  Object.defineProperty(exitPoint, 'entryPoseExit', { value: { x: 3, y: 12, z: 0 } });
  const p = { targetId: 2, attackerId: 1, pos: { x: -3, y: 8, z: 0 }, exitPoint };
  const snapshot = snapshotCombatImpactCue(state, kind, p, projectBridgeEvent(kind, p).flat);
  actor.pos.y = -20;
  const shown = presentedCombatCuePayload(kind, structuredClone(snapshot), state);
  assert.equal(shown.presentedTargetY, -20);
  assert.equal(shown.pos.y, -22);
  assert.deepEqual(shown.exitPoint, { x: 3, y: -18, z: 0 });
  assert.equal(p.pos.y, 8);
  const fx = mount();
  fx._showBoltExit(shown, shown.exitPoint, 1, 0, 6, 3, .2);
  assert.deepEqual(fx.trails.map(t => t[1]), [-17.68, -17.49, -17.49, -17.46]);
  actor.occupantGeneration++;
  assert.equal(presentedCombatCuePayload(kind, snapshot, state), null);
});

test('critical flashes and bolt exits respect measured zero and legacy planar cues', () => {
  const fx = mount();
  fx._ent = () => ({ pos: { y: 24 } });
  for (const y of [undefined, 0, -9]) {
    fx._onWeakPointHit({ targetId: 2, pos: { x: 1, y, z: 2 } });
    fx._showBoltExit({ attackerId: 2, pos: { y: 24 } }, { x: 1, y, z: 2 }, 1, 0, 4, 2, .1);
  }
  fx._showBoltExit({}, { x: 1, z: 2 }, 1, 0, 4, 2, .1);
  assert.deepEqual(fx.sprites.map(s => s[2]), [24.24, .24, -8.76]);
  assert.deepEqual(fx.trails.map(t => t[1]), [24.32, .32, -8.68, .32]);
});
