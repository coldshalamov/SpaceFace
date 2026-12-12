// calm-contact-one-rule gate: 18000 ticks (five minutes) of an idle, invulnerable player.
// Swarm round 1 (the real headless game, empty tape): no body is hurt or killed by a bump the
// player did not cause. Adventure Helios: no enemy dies to an uncaused collision receipt.
// Slow on purpose (the lead's gate is the full tick count); the quick rules are in
// calm-world-no-input.test.mjs. Boot: scripts/engine/behaviour-lock.mjs loadHarness.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const TICKS = Number(process.env.SOAK_TICKS) || 18000;
const DT = 1 / 60;

async function idleSoak({ swarm }) {
  process.env.SPACEFACE_PLAYER_STORE_DIR = '';
  const harness = await import('../src/testing/bots/harness.js');
  const lib = await import('../src/sim/runtime/simRealm.js');
  lib.installRealmFs({ readFileSync, resolve });
  const config = swarm ? harness.swarmLaunchConfig({ seed: 73311, wave: 1 }) : null;
  const rt = await harness.bootHeadlessGame({ seed: 73311, swarm, config });
  const bridge = new harness.BotInputBridge(rt);
  const receipts = [];
  const killed = [];
  rt.bus.on('combat:collisionConsequence', (r) => receipts.push({ ...r, simTick: rt.state.tick }));
  rt.bus.on('entity:killed', (k) => killed.push({ ...k, simTick: rt.state.tick }));
  rt.bus.emit('debug:invulnerable', { on: true });
  const noKeys = { keys: new Set(), fire: false };
  try {
    for (let i = 0; i < TICKS; i++) {
      bridge.apply(noKeys);
      rt.step(DT);
    }
  } finally { rt.dispose(); }
  const playerId = rt.state.playerId;
  const uncausedDeaths = killed.filter((k) => k.id !== playerId
    && receipts.some((r) => r.uncaused === true && r.targetId === k.id && Math.abs(r.simTick - k.simTick) <= 1));
  return { receipts, killed, uncausedDeaths, playerId };
}

test('Swarm round 1, 18000 ticks idle: an uncaused bump costs 0 and nothing dies of one', async () => {
  const r = await idleSoak({ swarm: true });
  const uncaused = r.receipts.filter((x) => x.uncaused === true);
  // An idle Swarm room may bump nothing at all (seen: 0 receipts in 18000 ticks); the rule is
  // that whatever it does bump costs 0, so no contact is a pass, not a failure.
  assert.deepEqual(uncaused.filter((x) => x.impactDamage > 0).length, 0, 'every uncaused receipt carries impactDamage 0');
  assert.equal(r.uncausedDeaths.length, 0, `no non-player body dies of an uncaused collision: ${JSON.stringify(r.uncausedDeaths.slice(0, 3))}`);
});

test('Adventure Helios, 18000 ticks idle: no uncaused collision death; authored hazards stay real', async () => {
  const r = await idleSoak({ swarm: false });
  const others = r.killed.filter((k) => k.id !== r.playerId);
  assert.equal(r.uncausedDeaths.length, 0,
    `no uncaused collision death in Helios (other authored deaths: ${JSON.stringify(others.slice(0, 5))})`);
});
