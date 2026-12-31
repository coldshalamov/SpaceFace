import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { bootFoundrySwarm, steer, DT } from './foundryHallRuntime.mjs';
import { IRON_MAW, IRON_MAW_THROW_WINDOW } from '../../src/data/encounters/capital-boss/iron-maw.js';

const speedOf = (e) => Math.hypot(e.vel.x, e.vel.z);
const { speed: CHARGE, shove: SHOVE } = IRON_MAW.swarmMouth.keelbreakerLunge;

/** The real Maw fight on real physics, stepped to the tick its Keelbreaker fires. */
export async function measureKeelbreaker(standOff = 110) {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ seed: 4242, startWave: 5, hullId: 'ship_mule' });
  try {
    const boss = state.entityList.find((e) => e.alive !== false && e.data?.missionTag === 'capital_boss');
    const helpers = runtime.getHelpers();
    const impacts = [], round = n => Number.isFinite(n) ? +n.toFixed(2) : null;
    const pose = e => [e.pos.x, e.pos.z, e.vel.x, e.vel.z].map(round);
    const sample = () => ({ tick: state.tick, pilot: pose(player), boss: pose(boss) });
    let launched = false, warned = null, massScale = 1, launchTick = null, warning;
    bus.on('physics:impact', p => {
      if (!warned || state.tick < warned || (p.aId !== player.id && p.bId !== player.id
        && p.aId !== boss.id && p.bId !== boss.id)) return;
      impacts.push({ tick: state.tick, pair: [p.aId, p.bId], closing: round(p.preSolveClosingSpeed),
        impulse: round(p.impulse), applied: round(p.appliedPlayerDeltaV) });
    });
    bus.on('capitalBoss:telegraph', (p) => { if (p.beatId === 'keelbreaker') { warned = state.tick; warning = sample(); } });
    bus.on('capitalBoss:attack', (p) => { if (p.beatId === 'keelbreaker') { launched = true; launchTick = state.tick; } });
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
    const fight = Object.values(state.capitalBossEncounters.fights).find(f => f.bossId === boss.id);
    const from = { ...boss.pos }, launch = sample(), heading = fight.mawLunge?.heading;
    const bossSpeed = speedOf(boss), pilotAtLaunch = speedOf(player);
    let pilotPeak = pilotAtLaunch, peakTick = state.tick;
    const path = [launch];
    for (let i = 1; i <= 40; i++) {
      runtime.step(DT);
      if (i % 4 === 0) path.push(sample());
      const speed = speedOf(player);
      if (speed > pilotPeak) { pilotPeak = speed; peakTick = state.tick; }
    }
    const during = impacts.filter(p => p.tick >= launchTick);
    const hits = during.filter(p => p.pair.includes(player.id) && p.pair.includes(boss.id));
    // Name intermediate impacts even if they fall outside the first 20 contacts.
    const via = [];
    for (const hit of during) {
      if (!hit.pair.includes(player.id) || hit.pair.includes(boss.id) || !(hit.applied > 0)) continue;
      const body = hit.pair.find(id => id !== player.id);
      const first = during.findLast(p => p.pair.includes(boss.id) && p.pair.includes(body)
        && p.tick <= hit.tick && p.closing > SHOVE);
      if (first) via.push({ body, from: first.tick, to: hit.tick, closing: hit.closing, applied: hit.applied });
    }
    return { seed: 4242, hull: 'ship_mule', wave: 5, standOff, launchTick, warning, heading, massScale,
      bossSpeed, pilotAtLaunch, pilotPeak, peakTick, bossId: boss.id, playerId: player.id,
      ran: Math.hypot(boss.pos.x - from.x, boss.pos.z - from.z),
      stunned: fight.mawStunUntil > fight.clock, driving: !!fight.mawLunge,
      hits, via, impacts: during.slice(0, 20), path };
  } finally { runtime.dispose(); }
}

export function checkRun(row) {
  assert.ok(row.bossSpeed > CHARGE * 0.8 && row.bossSpeed <= CHARGE * 1.02, 'the lightened Maw leaves at the written speed');
  assert.ok(row.ran > IRON_MAW.swarmMouth.keelbreakerLunge.distance * 0.75 || row.stunned,
    'the charge crosses its lane or hits the wall and opens the jaw');
  assert.equal(row.driving, false, 'the engines let go of the Maw');
}

export function checkShove(row) {
  // The bow meets him, and the shove comes from it or from a body it has just sent into him: one charge, one shove.
  assert.ok(row.hits.some(hit => hit.closing > 0 && (hit.applied > 0 || row.via.some(sent => sent.to <= hit.tick))),
    'the charge actually met this pilot and gave it a shove');
  assert.ok(row.pilotPeak > SHOVE * 0.6, 'the hit still lands at ' + Math.round(row.pilotPeak));
  // The cap is along the charge. The pilot can add speed across it.
  assert.ok(row.pilotPeak < SHOVE * 1.4, 'the pilot left too fast at ' + Math.round(row.pilotPeak));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const lane = await measureKeelbreaker(170);
  console.log(JSON.stringify({ ...lane, play: 'run' }));
  const contact = await measureKeelbreaker();
  console.log(JSON.stringify({ ...contact, play: 'meet' }));
  if (process.argv.includes('--compare') && (!contact.hits.length || contact.pilotPeak <= SHOVE * 0.6)) {
    for (const standOff of [0, 65, 220]) {
      const row = await measureKeelbreaker(standOff);
      console.log(JSON.stringify({ ...row, play: 'compare' }));
      if (row.hits.length && row.pilotPeak > SHOVE * 0.6 && row.pilotPeak < SHOVE * 1.4) break;
    }
  }
  checkRun(lane);
  checkShove(contact);
}
