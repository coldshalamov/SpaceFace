import test from 'node:test';
import assert from 'node:assert/strict';
import { bootHeadlessGame, BotInputBridge } from '../src/testing/bots/harness.js';
import { runBotSession } from '../src/testing/bots/runner.js';

test('headless production boot accepts lane keyboard, mouse, and world-cursor input', async () => {
  const rt = await bootHeadlessGame({ seed: 73311, swarm: true });
  try {
    const bridge = new BotInputBridge(rt);
    bridge.apply({ keys: new Set(['KeyW']), aim: { x: 100, z: 0 }, fire: true });
    for (let i = 0; i < 6; i += 1) {
      rt.step(1 / 60);
      bridge.drainActionReceipts();
    }
    assert.equal(rt.state.input.moveZ, 1);
    assert.equal(rt.state.input.fire, true);
    assert.equal(Math.round(rt.state.input.aimWorld.x), 100);
    assert.equal(rt.state.mode, 'flight');
    assert.equal(rt.host.lane.host.gameStartedEmits, 1, 'flight already announced the bot launch');
    assert.equal(rt.state.run.kind, 'survival');
    assert.equal(rt.host.lane.hasPendingDurable(), false, 'direct steps do not accumulate undeliverable lane receipts');
    bridge.releaseAll();
  } finally {
    rt.dispose();
  }
});

test('the Swarm bot range opens the seeded Foundry fight at its first round', async () => {
  async function opening(rounds) {
    let start;
    const result = await runBotSession({
      seed: 73311,
      rounds,
      maxTicks: 240,
      completion: ({ state }) => {
        if (state.run.phase !== 'active') return null;
        // W-2 2026-12-06: find the Maw by its record, never by a wave-5 fight id.
        const fight = Object.values(state.capitalBossEncounters?.fights ?? {}).find((f) => f.encounterId === 'capital_boss_hulk' && f.fightId.startsWith('swarm:'));
        start = {
          wave: state.run.wave,
          arena: state.run.arenaId,
          phase: state.run.phase,
          seed: state.run.seed,
          ironMaw: fight?.encounterId === 'capital_boss_hulk'
            && state.entities.get(fight.bossId)?.alive === true,
        };
        return 'opening-active';
      },
    });
    assert.equal(result.endReason, 'opening-active');
    assert.deepEqual(result.roundsCleared, []);
    return start;
  }

  assert.deepEqual(await opening([5, 5]), {
    wave: 5, arena: 'helios_core', phase: 'active', seed: 73311, ironMaw: true,
  });
  assert.deepEqual(await opening([1, 5]), {
    wave: 1, arena: 'helios_core', phase: 'active', seed: 73311, ironMaw: false,
  });
});
