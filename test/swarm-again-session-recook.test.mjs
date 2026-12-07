import assert from 'node:assert/strict';
import test from 'node:test';

import { updateSessionSectorCookForGameNew } from '../src/render/renderer.js';
import { ensureLoadSession, getLoadSession } from '../src/render/loadSession.js';

function owner() {
  const o = {
    _sessionLiveSectorCookedId: 'sector_swarm_foundry',
    state: { render: { sessionLiveSectorCookedId: 'sector_swarm_foundry' } },
  };
  // The keep-GPU decision lives on the LoadSession, not on a renderer field.
  ensureLoadSession(o, o.state).keepGpu = true;
  return o;
}

test('a Swarm Again launch keeps the same-sector GPU recook receipt', () => {
  const o = owner();
  const kept = updateSessionSectorCookForGameNew(o, { crucibleLaunch: true });
  assert.equal(kept, true);
  assert.equal(o._sessionLiveSectorCookedId, 'sector_swarm_foundry');
  assert.equal(getLoadSession(o).keepGpu, true);
  assert.equal(o.state.render.sessionLiveSectorCookedId, 'sector_swarm_foundry');
});

test('ordinary new games still invalidate the prior entity graph cook receipt', () => {
  for (const opts of [{}, { seed: 47 }, { crucibleLaunch: false }]) {
    const o = owner();
    const kept = updateSessionSectorCookForGameNew(o, opts);
    assert.equal(kept, false);
    assert.equal(o._sessionLiveSectorCookedId, null);
    assert.equal(getLoadSession(o).keepGpu, false);
    assert.equal(o.state.render.sessionLiveSectorCookedId, null);
  }
});
