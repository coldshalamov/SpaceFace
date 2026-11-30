import assert from 'node:assert/strict';
import test from 'node:test';

import { updateSessionSectorCookForGameNew } from '../src/render/renderer.js';

function owner() {
  return {
    _sessionLiveSectorCookedId: 'sector_swarm_foundry',
    _sessionRecookKeepGpu: true,
    state: { render: { sessionLiveSectorCookedId: 'sector_swarm_foundry' } },
  };
}

test('a Swarm Again launch keeps the same-sector GPU recook receipt', () => {
  const o = owner();
  const kept = updateSessionSectorCookForGameNew(o, { crucibleLaunch: true });
  assert.equal(kept, true);
  assert.equal(o._sessionLiveSectorCookedId, 'sector_swarm_foundry');
  assert.equal(o._sessionRecookKeepGpu, true);
  assert.equal(o.state.render.sessionLiveSectorCookedId, 'sector_swarm_foundry');
});

test('ordinary new games still invalidate the prior entity graph cook receipt', () => {
  for (const opts of [{}, { seed: 47 }, { crucibleLaunch: false }]) {
    const o = owner();
    const kept = updateSessionSectorCookForGameNew(o, opts);
    assert.equal(kept, false);
    assert.equal(o._sessionLiveSectorCookedId, null);
    assert.equal(o._sessionRecookKeepGpu, false);
    assert.equal(o.state.render.sessionLiveSectorCookedId, null);
  }
});
