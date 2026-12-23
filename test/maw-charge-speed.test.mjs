import assert from 'node:assert/strict';
import test from 'node:test';
import { bootFoundrySwarm, steer, DT } from './helpers/foundryHallRuntime.mjs';
import { IRON_MAW, IRON_MAW_THROW_WINDOW } from '../src/data/encounters/capital-boss/iron-maw.js';

const speedOf = (e) => Math.hypot(e.vel.x, e.vel.z);
const { speed: CHARGE, shove: SHOVE } = IRON_MAW.swarmMouth.keelbreakerLunge;

/** The real Maw fight on real physics, stepped to the tick its Keelbreaker fires. */
async function chargeFrom(standOff, run) {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ seed: 4242, startWave: 5, hullId: 'ship_mule' });
  try {
    const boss = state.entityList.find((e) => e.alive !== false && e.data?.missionTag === 'capital_boss');
    const helpers = runtime.getHelpers();
    let launched = false, warned = null, massScale = 1;
    bus.on('capitalBoss:telegraph', (p) => { if (p.beatId === 'keelbreaker') warned = state.tick; });
    bus.on('capitalBoss:attack', (p) => { if (p.beatId === 'keelbreaker') launched = true; });
    for (let i = 0; i < 2600 && !launched; i++) {
      if (i > 100) boss.hull = Math.min(boss.hull, boss.hullMax * 0.5);
      player.hull = player.hullMax;
      // The Maw's own throw window, which lightens it, is still open when the charge fires.
      if (warned && (state.tick - warned) % 30 === 10) {
        helpers.routeCombatDamage({ attackerId: boss.id, targetId: boss.id,
          packet: { channels: {}, statuses: [{ id: IRON_MAW_THROW_WINDOW.status, stacks: 1, durationTicks: 300 }], flags: {} },
          origin: { kind: 'capital_exposure', id: 'maw-charge-speed' } });
      }
      massScale = state.combat.entities[String(boss.id)]?.physicsResponse?.massScale;
      const dx = boss.pos.x - player.pos.x, dz = boss.pos.z - player.pos.z;
      const side = Math.hypot(dx, dz) > standOff ? 1 : -1;
      steer(state, player, dx * side, dz * side);
      runtime.step(DT);
    }
    assert.ok(launched, 'the Maw charges');
    assert.ok(massScale < 0.5, 'the Maw is lightened at launch');
    run({ runtime, state, boss, player });
  } finally { runtime.dispose(); }
}

test('the Keelbreaker leaves at its written speed even while the Maw is lightened', { timeout: 60_000 }, () =>
  chargeFrom(170, ({ boss }) => {
    const at = speedOf(boss);
    assert.ok(at > CHARGE * 0.8 && at <= CHARGE * 1.02, `left at ${Math.round(at)}`);
  }));

test('the Keelbreaker runs its lane until something stops it, and a wall opens its jaw', { timeout: 60_000 }, () =>
  chargeFrom(170, ({ runtime, boss, state }) => {
    const from = { ...boss.pos };
    const fight = Object.values(state.capitalBossEncounters.fights).find((f) => f.bossId === boss.id);
    for (let i = 0; i < 40; i++) runtime.step(DT);
    const ran = Math.hypot(boss.pos.x - from.x, boss.pos.z - from.z);
    assert.ok(ran > IRON_MAW.swarmMouth.keelbreakerLunge.distance * 0.75 || fight.mawStunUntil > fight.clock,
      `ran ${Math.round(ran)}`);
    assert.equal(fight.mawLunge, undefined, 'and the engines let go of it');
  }));

test('a pilot the Keelbreaker catches is knocked away, not fired at the wall', { timeout: 60_000 }, () =>
  chargeFrom(0, ({ runtime, player }) => {
    let pilot = speedOf(player);
    for (let i = 0; i < 40; i++) { runtime.step(DT); pilot = Math.max(pilot, speedOf(player)); }
    assert.ok(pilot > SHOVE * 0.6, `the hit still lands (${Math.round(pilot)})`);
    // The cap is along the charge; the pilot's own flight across it still adds a little.
    assert.ok(pilot < SHOVE * 1.4, `left at ${Math.round(pilot)}`);
  }));
