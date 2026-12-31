// Tug of War at the Swarm door's stock Hornet checkpoint.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmRaiderFight.mjs --wing
// --wing first checks that Foundry Round 10 offers both an actual press and five possible victims.
import assert from 'node:assert/strict';
import { bowlWithWreck } from './swarmChargeFight.mjs';
import { openingFlight } from './swarmOpeningFlight.mjs';

// Check the two prerequisites separately from an actual press kill.
async function wing() {
  const { state, sim, step, close } = await openingFlight({ production: true, wave: 10, seed: 73311 });
  try {
    const arena = sim.registry.get('survivalArena');
    const press = arena._toys.find(t => t.id === 'foundry_crusher' && t.kind === 'crusher');
    assert.ok(press?.usable && press.anvilRadius > 0 && press.cycle.surgeS > 0);
    const aces = () => state.entityList.filter(e => e.alive && e.type === 'ship'
      && e.data?.lootTableId === 'corsair_raider' && e.data?.swarmBossWing === 'corsair_wing'
      && e.data.swarmBossWingWave === 10);
    const start = state.tick;
    while (state.tick - start < 240 && aces().length < 5 && state.run.phase === 'active') step();
    const members = aces();
    assert.equal(new Set(members.map(e => e.data.swarmBossWingSlot)).size, 5);
    assert.equal(members.length, 5);
    assert.ok(members.every(e => e.mass < 150 && e.physicsBody));
    console.log(JSON.stringify({ summary: 'R10 · Five live aces and a usable crusher · No attack attempted',
      wave: 10, tick: state.tick - start, aces: members.map(e => e.id),
      bossFlags: members.map(e => e.data.boss?.kind ?? null),
      press: press.id, anvil: press.anvil, reach: press.anvilRadius, surgeS: press.cycle.surgeS }));
  } finally { close(); }
}

if (process.argv.includes('--wing')) await wing();
await bowlWithWreck(9);
