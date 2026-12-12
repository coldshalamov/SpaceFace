// fh2-sector-sectorsim-signal-once-per-risk-pass — _injectConflictTension builds
// each contested sector's signal once per pass, however many faction pairs name it.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { FACTION_META } from '../src/data/factions.js';
import { sectorSim } from '../src/systems/sectorSim.js';

const IDS = FACTION_META.map((f) => f.id).sort();
const SHARED = 'sector_helios_prime';
const OTHER = 'sector_tethys_junction';
const CONTESTED = {
  [`${IDS[0]}:${IDS[1]}`]: SHARED,
  [`${IDS[0]}:${IDS[2]}`]: SHARED,
  [`${IDS[0]}:${IDS[3]}`]: SHARED,
  [`${IDS[1]}:${IDS[2]}`]: OTHER,
  [`${IDS[1]}:${IDS[3]}`]: 'sector_gone_missing',
};

function boot() {
  const state = createGameState(42);
  state.meta.seed = 42;
  const tensions = [];
  sectorSim.state = state;
  sectorSim.bus = { emit() {}, on() {}, off() {}, once() {} };
  sectorSim.helpers = {};
  sectorSim.registry = {
    get(name) {
      if (name !== 'factions') return null;
      return {
        addOffscreenTension: (pairKey, tension, reason) => tensions.push({ pairKey, tension, reason }),
        contestedSectorFor: (pairKey) => CONTESTED[pairKey] || null,
      };
    },
  };
  sectorSim._graph = null;
  sectorSim.newGame();
  return { state, tensions };
}

function expectedTension(state, signal, a, b, days) {
  const ia = signal.influence[a] || 0, ib = signal.influence[b] || 0;
  const presence = Math.min(1, Math.max(0, ia + ib));
  const parity = presence > 1e-6 ? 1 - Math.abs(ia - ib) / presence : 0;
  const pa = (state.factions[a] && state.factions[a].power) || 0;
  const pb = (state.factions[b] && state.factions[b].power) || 0;
  const powerImbalance = Math.min(1, Math.abs(pa - pb) / 30);
  return days * (0.20 + signal.danger * 1.55 + presence * parity * 2.10 + powerImbalance * 0.35);
}

test('each distinct contested sector signal is resolved once per pass, tension unchanged', () => {
  const { state, tensions } = boot();
  const sharedSignal = sectorSim.signal(SHARED);
  const otherSignal = sectorSim.signal(OTHER);
  const original = sectorSim.signal;
  const builds = new Map();
  sectorSim.signal = (id) => {
    builds.set(id, (builds.get(id) || 0) + 1);
    return original.call(sectorSim, id);
  };
  try {
    sectorSim._injectConflictTension(2);
    // Named count: 3 pairs share SHARED, 1 pair names OTHER, 1 names a stale sector.
    assert.equal(builds.get(SHARED), 1);
    assert.equal(builds.get(OTHER), 1);
    assert.equal(builds.get('sector_gone_missing'), 1);
    assert.equal(settled(tensions), 4);
    for (const { pairKey, tension, reason } of tensions) {
      assert.equal(reason, 'sector_field');
      const [a, b] = pairKey.split(':');
      const signal = CONTESTED[pairKey] === SHARED ? sharedSignal : otherSignal;
      assert.equal(tension, expectedTension(state, signal, a, b, 2), pairKey);
    }

    // Map is pass-scoped: a second pass rebuilds each signal once again.
    sectorSim._injectConflictTension(2);
    assert.equal(builds.get(SHARED), 2);
    assert.equal(builds.get(OTHER), 2);
    assert.equal(settled(tensions), 8);
    assert.deepEqual(tensions.slice(4), tensions.slice(0, 4));
  } finally {
    sectorSim.signal = original;
  }
});

function settled(tensions) { return tensions.filter((t) => t.tension > 0.01).length; }
