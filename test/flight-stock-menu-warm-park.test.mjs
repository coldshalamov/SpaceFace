// ADV-SMOOTH-1: the menu's Foundry stock is a session preload, not a run roster.
//
// The title builds the round-1 Swarm stock while the player sits on the menu (LOAD-2). An
// Adventure launch used to free that pool twice — at game:new and again on the return to the
// menu — so the post-Adventure Swarm launch rebuilt all 41 bodies behind its veil (measured
// 8.4 s to control). A menu-built pool owns no run: it parks through a different scope and is
// only claimable by a launch whose own scope matches. Context, scene, renderer and sector
// changes still invalidate it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { menuWarmReserveParked } from '../src/render/partsLibrary.js';

function fixture(overrides = {}) {
  const gl = { id: 'gl' };
  const renderer = { getContext: () => gl };
  const scene = { environment: null };
  const state = {
    contextRestoreSeq: 3,
    world: { currentSectorId: 'sector_helios_prime' },
    render: {},
  };
  const reserve = {
    menuWarm: true,
    scene,
    state,
    context: 3,
    generation: 0,
    gl,
    sectorId: null,
  };
  if (overrides.renderer) Object.assign(renderer, overrides.renderer);
  if (overrides.state) Object.assign(state, overrides.state);
  if (overrides.reserve) Object.assign(reserve, overrides.reserve);
  return { reserve, renderer, scene, state };
}

test('a menu warm parks through an Adventure run instead of being freed', () => {
  const { reserve, renderer, scene, state } = fixture();
  state.run = { kind: 'adventure', ruleset: 'adventure' };
  state.world.currentSectorId = 'sector_helios_prime';
  assert.equal(menuWarmReserveParked(reserve, renderer, scene, state), true);
});

test('a run-built pool is not a menu preload and still clears on a scope change', () => {
  const { reserve, renderer, scene, state } = fixture({ reserve: { menuWarm: false } });
  assert.equal(menuWarmReserveParked(reserve, renderer, scene, state), false);
  assert.equal(menuWarmReserveParked(null, renderer, scene, state), false);
});

test('context, scene, renderer, sector and context-loss changes still invalidate the park', () => {
  {
    const f = fixture();
    f.state.contextRestoreSeq = 4;
    assert.equal(menuWarmReserveParked(f.reserve, f.renderer, f.scene, f.state), false, 'a context restore owns new GPU state');
  }
  {
    const f = fixture({ reserve: { scene: { other: true } } });
    assert.equal(menuWarmReserveParked(f.reserve, f.renderer, f.scene, f.state), false, 'another scene cannot keep this pool');
  }
  {
    const f = fixture({ renderer: { getContext: () => ({ id: 'new-gl' }) } });
    assert.equal(menuWarmReserveParked(f.reserve, f.renderer, f.scene, f.state), false, 'another GL context cannot keep it');
  }
  {
    const f = fixture({ reserve: { sectorId: 'sector_helios_prime' } });
    f.state.world.currentSectorId = 'sector_ceres_belt';
    assert.equal(menuWarmReserveParked(f.reserve, f.renderer, f.scene, f.state), false, 'the pool is per physical home');
  }
  {
    const f = fixture();
    f.state.render.contextRecovery = { pending: true };
    assert.equal(menuWarmReserveParked(f.reserve, f.renderer, f.scene, f.state), false, 'a pending restore owns the next picture');
  }
  {
    const lost = { id: 'gl', isContextLost: () => true };
    const f = fixture({ renderer: { getContext: () => lost }, reserve: { gl: lost } });
    assert.equal(menuWarmReserveParked(f.reserve, f.renderer, f.scene, f.state), false, 'a lost context cannot keep GPU stock');
  }
});
