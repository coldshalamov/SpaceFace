// Opt-in first fight on the real Hornet door and production worker schedule.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmOpeningPowers.mjs
// Pass one or more plays to repeat only those inputs, e.g. bomb plow relay.
// The short controls throw into the warning lamps. All runs leave the gun alone.
import assert from 'node:assert/strict';
import { armedOrdnanceCounts } from '../../src/data/impulseChargeReadModel.js';
import { foundryLift } from '../../src/systems/foundryGateCover.js';
import { openingFlight } from './swarmOpeningFlight.mjs';

const plays = {
  // Slip the charge past the spill crate. Let the Wasp carry it through
  // the doorway for a quarter second before hitting the detonator.
  bomb: { bomb: true, offset: 40, pop: 152 },
  plow: { catch: 0, launch: 122 },
  relay: { bomb: true, catch: 40, launch: 90, pop: 117 },
  early: { catch: 0, launch: 4, early: true },
  handoff: { catch: 0, launch: 4, early: true, rope: true },
};

async function fight(name) {
  const play = plays[name];
  assert.ok(play, 'choose ' + Object.keys(plays).join(', '));
  const { state, pilot, bus, aimAt, tap, step, close } = await openingFlight({ production: true, seed: 73311 });
  try {
    const lift = foundryLift(state), start = state.tick;
    const aim = { x: pilot.pos.x - 306, z: pilot.pos.z + (play.offset || 0) };
    const result = { play: name, shots: 0, kills: 0, room: 0, brood: 0 };
    let load, thrown, host, launch, popped = false;
    const tick = () => state.tick - start;
    bus.on('combat:fire', e => { if (e.ownerId === pilot.id) result.shots++; });
    bus.on('run:awarded', e => {
      if (e.reason !== 'kill') return;
      result.firstKill ??= tick();
      result.kills++;
      if (e.roomPay > 1) result.room++;
    });
    bus.on('swarm:broodKills', e => { result.brood += e.count; });
    bus.on('charge:thrown', e => { if (e.ownerId === pilot.id) thrown = e.chargeId; });
    bus.on('charge:stuck', e => {
      if (e.chargeId !== thrown) return;
      host = state.entities.get(e.hostId);
      result.stuck = tick();
      result.host = host?.type;
    });
    bus.on('charge:detonated', e => {
      if (e.trigger === 'manual' && e.hostId === host?.id) result.pop = tick();
    });
    bus.on('fields:plowCaptured', e => {
      load ??= e.ids.map(id => state.entities.get(id)).find(body => body?.data?.propRole === 'spill_crate');
    });
    bus.on('fields:plowLaunched', e => {
      if (load && e.ids.includes(load.id)) {
        launch = tick();
        result.launched = e.ids.length;
      }
    });
    bus.on('tether:attached', e => { if (load && e.targetId === load.id) result.grab = tick(); });
    bus.on('tether:released', e => {
      if (result.grab && e.targetId === load.id && state.entities.get(load.id) === load) {
        result.cut = tick();
        result.release = Math.round(Math.hypot(load.vel.x, load.vel.z));
      }
    });
    const limit = play.early ? 59 : 265;
    for (let i = 0; i < limit && pilot.alive && state.run.phase === 'active'; i++) {
      aimAt(aim);
      if (i === 0 && play.bomb) tap('Digit4', aim);
      if (i === play.catch || i === play.launch) tap('Digit5', aim);
      if (play.rope && (i === 8 || i === 11)) tap('KeyF', load.pos);
      if (play.bomb && !popped && host && armedOrdnanceCounts(state).total && i >= (play.pop || 0)) {
        tap('Digit4', aim);
        popped = true;
      }
      step();
      if (play.early && launch && load.alive) {
        assert.equal(lift.aperture, 0);
        const x = load.pos.x - lift.door.pos.x;
        result.closest = Math.min(result.closest ?? Infinity, Math.round(x));
        if (load.vel.x > 1 && x < 40) result.rebound ??= Math.round(load.vel.x);
      }
    }
    result.ticks = tick();
    result.phase = state.run.phase;
    result.shield = Math.round(pilot.shield);
    console.log(JSON.stringify(result));
    assert.equal(result.shots, 0);
    assert.ok(pilot.alive);
    if (play.bomb) {
      assert.ok(thrown && result.stuck < result.pop);
      if (play.offset) assert.equal(result.host, 'ship');
      else assert.ok(host === load && result.stuck < launch && launch < result.pop);
    }
    if (play.launch) assert.ok(launch && result.launched >= 1);
    if (play.early) {
      if (play.rope) assert.ok(launch < result.grab && result.grab < result.cut && result.release > 100);
      assert.ok(result.closest > 0 && result.rebound > 0);
      assert.equal(result.kills, 0);
      assert.equal(result.brood, 0);
    } else {
      assert.equal(result.phase, 'cleanup');
      assert.equal(result.kills, 10);
      assert.ok(result.room > 0 && result.brood > 0, 'the move earns real room and pack contact');
    }
  } finally { close(); }
}

const choices = process.argv.slice(2);
for (const name of choices.length ? choices : Object.keys(plays)) await fight(name);
