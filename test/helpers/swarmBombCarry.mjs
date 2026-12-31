// Run the stock Hornet through the real input and worker schedule, without touching player saves.
// Pass one or more of loaded, crate, miss, pot, ship to shorten a local check.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmBombCarry.mjs
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { armedOrdnanceCounts } from '../../src/data/impulseChargeReadModel.js';
import { powerPreviewPlan } from '../../src/data/powerPreview.js';
import { openingFlight } from './swarmOpeningFlight.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

export async function carryBomb(play) {
  assert.ok(['loaded', 'crate', 'miss', 'pot', 'ship'].includes(play));
  const loaded = play === 'loaded', ship = play === 'ship', miss = play === 'miss', pot = play === 'pot';
  const skim = miss || pot;
  const h = await openingFlight({ production: true, seed: 73311, wave: loaded ? 4 : 1 });
  const { state, pilot, bus, step, hold, up, aimAt, tap, send } = h;
  try {
    const sweep = loaded && waspSweep(h);
    const start = state.tick, age = () => state.tick - start, origin = { ...pilot.pos };
    const aim = { x: origin.x - 300, z: origin.z + 7 };
    const stock = () => state.player.cargo.items.cmdty_impulse_charge;
    const initial = stock(), thrown = [], stuck = [], pops = [], launches = [];
    let plate, load, aimTick, cut, gesture, preview, host, hostName, kills = 0, shots = 0, closest = Infinity;
    bus.on('charge:thrown', e => {
      if (e.ownerId !== pilot.id) return;
      plate = state.entities.get(e.chargeId);
      thrown.push(age());
    });
    bus.on('charge:stuck', e => {
      if (!plate || e.chargeId !== plate.id) return;
      const body = state.entities.get(e.hostId);
      host = body?.data?.hazardTotemSpot || body?.data?.propRole || body?.data?.lootTableId || body?.data?.typeId || body?.type;
      hostName = body?.data?.displayName;
      stuck.push([age(), e.hostId, body?.type]);
    });
    bus.on('charge:detonated', e => {
      if (!plate || e.id !== plate.id) return;
      pops.push([age(), e.hostId, e.trigger, Math.round(Math.hypot(e.hostVelocity.x, e.hostVelocity.z)), e.hits.length]);
    });
    bus.on('haul:launched', e => launches.push([age(), e.coreId, e.count]));
    bus.on('combat:fire', e => { if (e.ownerId === pilot.id && !e.detonation) shots++; });
    bus.on('run:awarded', e => { if (e.reason === 'kill') kills++; });
    const mouse = (button, down, cursorWorld) => {
      aimAt(cursorWorld);
      send({ type: down ? 'mousedown' : 'mouseup', button, cursorWorld });
    };
    // R4 follows the wrecks. On the Bell floor the second and third reach
    // the line after the old 880-tick stop, even though the plate stuck early.
    // Let the catch and manual pop end the run. This cap catches a lost load.
    const limit = loaded ? 30 * 60 : skim ? 90 : 300;
    while (age() < limit && pilot.alive && state.run.phase === 'active') {
      const i = age();
      if (sweep) sweep();
      else if (ship) {
        if (!i) hold('KeyD');
        if (i === 2) up('KeyD');
        if (i === 123) {
          const d = e => Math.hypot(e.pos.x - origin.x + 300, e.pos.z - origin.z - 48);
          const pair = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival');
          tap('KeyF', pair.sort((a, b) => d(a) - d(b))[1].pos);
        }
      } else if (!i) tap('KeyF', { x: origin.x - 95, z: origin.z - 12 });
      if (!load && state.player.tether?.active) load = state.entities.get(state.player.tether.targetId);
      if (load && (!loaded || state.haul?.ships?.length)) aimTick ??= i + (loaded ? 7 : ship ? 5 : 6);
      if (load && i <= aimTick) {
        const { x, z } = load.pos, dx = x - pilot.pos.x, dz = z - pilot.pos.z;
        // Aim just beside the same crate. One side is clear. The Crucible
        // behind the opposite edge must intercept the travelling plate.
        const offset = skim ? (pot ? 28 : -28) / Math.hypot(dx, dz) : 0;
        const point = aimAt({ x: x + offset * dz, z: z - offset * dx });
        if (i === aimTick) {
          const plan = powerPreviewPlan(state, 'bomb');
          preview = [plan.areas[0].role, plan.host?.id];
          tap('Digit4', point);
        }
      }
      if (plate?.alive && skim) {
        const d = Math.hypot(plate.pos.x - load.pos.x, plate.pos.z - load.pos.z, (plate.pos.y || 0) - (load.pos.y || 0));
        closest = Math.min(closest, d - load.radius - plate.radius - 6);
      }
      if (stuck.length && !skim) {
        if (!loaded) cut ??= stuck[0][0] + (ship ? 6 : 52);
        else if (state.haul?.ships?.length >= 3) cut ??= i + 11;
      }
      if (i === cut) {
        if (loaded || ship) tap('KeyF', aim);
        else {
          gesture = { x: load.pos.x, z: load.pos.z };
          mouse(2, true, { x: gesture.x - 15, z: gesture.z - 15 });
        }
      }
      if (gesture && i === cut + 1) mouse(2, false, { x: gesture.x + 15, z: gesture.z + 15 });
      if (gesture && i === cut + 2) mouse(0, true, gesture);
      if (gesture && i === cut + 3) mouse(0, false, aim);
      if (cut != null && i === cut + (loaded ? 7 : ship ? 5 : 15)) {
        assert.equal(armedOrdnanceCounts(state).charges, 1);
        assert.ok(!state.player.tether.active, 'released the line before detonation');
        tap('Digit4', aim);
      }
      step();
      if (pops.length && age() >= pops[0][0] + 12) break;
    }
    console.log(JSON.stringify({ play, load: load?.id, preview, thrown, stuck, launches, pops, kills, shots,
      ...(skim && { closest: Math.round(closest * 10) / 10 }), host, hostName }));
    assert.equal(thrown.length, 1);
    assert.equal(stock(), initial - 1);
    if (skim) assert.ok(closest > 0 && closest < 4, 'grazed just outside stick distance');
    if (miss) {
      assert.equal(plate.data.armed, false);
      assert.equal(stuck.length + pops.length, 0);
      return;
    }
    assert.equal(stuck.length, 1);
    assert.ok(stuck[0][0] > thrown[0] + 12, 'the charge physically crossed the gap');
    if (pot) {
      assert.equal(host, 'fire_wing_west');
      assert.notEqual(stuck[0][1], load.id);
      assert.deepEqual(preview, ['route', stuck[0][1]]);
      assert.equal(pops.length, 0);
      return;
    }
    if (loaded) {
      assert.equal(launches.length, 1, 'released a single loaded host');
      const [tick, core, count] = launches[0];
      assert.equal(core, load.id);
      assert.ok(count >= 3, 'at least three wrecks were still riding at release');
      assert.ok(tick > stuck[0][0], 'the plate stuck before the pilot cut');
    }
    assert.equal(pops.length, 1);
    assert.equal(pops[0][2], 'manual');
    assert.equal(pops[0][1], stuck[0][1]);
    assert.ok(pops[0][4] > 0);
    if (!loaded) assert.ok(kills > 0 && !shots, 'real kills with the gun quiet');
    if (ship) {
      assert.equal(stuck[0][2], 'ship');
      assert.notEqual(stuck[0][1], load.id, 'a nearer Wasp physically intercepted the plate');
      assert.deepEqual(preview, ['cable', stuck[0][1]]);
    } else assert.equal(stuck[0][1], load.id);
    if (loaded) {
      assert.deepEqual(preview, ['cable', load.id]);
      assert.ok(pops[0][0] > launches[0][0] && pops[0][3] > 0, 'popped the moving haul after the cut');
    } else if (!ship) {
      assert.deepEqual(preview, ['route', load.id], 'a slack Rope leaves the lob ballistic');
      assert.ok(pops[0][3] > 400, 'still on the box-thrown crate');
    }
  } finally { h.close(); }
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const plays = process.argv.slice(2);
  const failed = [];
  for (const play of plays.length ? plays : ['loaded', 'crate', 'miss', 'pot', 'ship']) {
    try { await carryBomb(play); } catch (error) { failed.push(new Error(play, { cause: error })); }
  }
  if (failed.length) throw new AggregateError(failed, 'Bomb carriers failed');
}
