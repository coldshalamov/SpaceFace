import test from 'node:test';
import assert from 'node:assert/strict';

import { combatPressureThreat, resolveAudioThreatContext } from '../src/audio/audioSystem.js';
import { FIGHT_THREAT } from '../src/audio/scoreDirector.js';

function hull(id, team, x, z, committedTo = null) {
  return {
    id, type: 'ship', team, alive: true, pos: { x, z }, rot: 0,
    hull: 100, hullMax: 100, shield: 100, shieldMax: 100,
    flags: { docked: false },
    data: { combat: committedTo ? { targetId: committedTo } : {} },
  };
}

function scene(hostiles) {
  const player = hull('player', 0, 0, 0);
  const list = [player, ...hostiles];
  const state = {
    playerId: 'player', simTime: 100,
    entities: new Map(list.map((e) => [e.id, e])), entityList: list,
    ui: { docked: false },
    world: { currentSectorId: 'open', sectors: { open: { id: 'open', tier: 3, security: 0.2, enemyDensity: 1 } }, activeSector: { stations: [] } },
  };
  const rt = { _lastDamageT: -1e9, _doctrineThreatUntil: -1e9, _activeCombatEncounters: new Set(), _musicThreatScratch: [], _musicCommitScratch: [] };
  return { state, player, rt };
}

test('a full-shield player in a round-3-sized wave reads at or above the fight line', () => {
  const wave = [];
  for (let i = 0; i < 8; i++) wave.push(hull(`e${i}`, 1, 500 + i * 60, (i % 3) * 80, i < 5 ? 'player' : null));
  const { state, player, rt } = scene(wave);
  const ctx = resolveAudioThreatContext(state, player, rt);
  assert.equal(ctx.shieldPct, 1);
  assert.equal(ctx.recentDamage, false);
  assert(ctx.threat >= FIGHT_THREAT, `wave threat ${ctx.threat} must reach ${FIGHT_THREAT}`);
  assert(combatPressureThreat(ctx, false) >= FIGHT_THREAT);
});

test('an engaged pack of two hunters brings the fight track in without damage', () => {
  const { state, player, rt } = scene([hull('a', 1, 900, 0, 'player'), hull('b', 1, 950, 40, 'player')]);
  assert(resolveAudioThreatContext(state, player, rt).threat >= FIGHT_THREAT);
});

test('one lone hunter stays at the tense band, below the fight line', () => {
  const { state, player, rt } = scene([hull('a', 1, 900, 0, 'player')]);
  const t = resolveAudioThreatContext(state, player, rt).threat;
  assert(t > 0.3 && t < FIGHT_THREAT, `lone hunter threat ${t}`);
});
