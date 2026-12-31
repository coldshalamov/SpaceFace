// Run the stock Hornet through the real input and worker schedule, without touching player saves.
// Pass one or more of loaded, crate, miss, pot, screen, ship to shorten a local check.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmBombCarry.mjs
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { armedOrdnanceCounts } from '../../src/data/impulseChargeReadModel.js';
import { powerPreviewPlan } from '../../src/data/powerPreview.js';
import { openingFlight } from './swarmOpeningFlight.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

// With --compare also try the crossing before/after the file fans out. Those
// flights are observations. Every named pilot below still has to pass.
const plays = ['loaded', 'crate', 'miss', 'pot', 'screen', 'ship'];
// The long sidestep puts a rock in front of the muzzle. Stay between
// that rock and the crate and aim through the front three at the second
// row while they are settling, before the dive scatters the file.
const shipInput = { slide: -6, grab: 336, depth: 184, side: -27, rank: 0, watch: 36, reel: true };
const comparisons = {
  rock: { ...shipInput, slide: -9, grab: 348 },
  inside: { ...shipInput, slide: -5 },
  outside: { ...shipInput, slide: -7 },
  drifting: { ...shipInput, reel: false },
  settling: { ...shipInput, grab: 320 },
  waiting: { ...shipInput, grab: 348 },
  south: { ...shipInput, slide: 5, side: 27 },
  gate: { ...shipInput, seed: 4242 }, // compare the formation in the gate readout
};
export async function carryBomb(play) {
  const probe = Object.hasOwn(comparisons, play);
  assert.ok(plays.includes(play) || probe);
  const loaded = play === 'loaded', miss = play === 'miss', pot = play === 'pot';
  const screen = play === 'screen', ship = play === 'ship' || screen || probe;
  const skim = miss || pot;
  const drive = probe ? comparisons[play] : shipInput;
  const seed = drive.seed ?? 73311;
  const h = await openingFlight({ production: true, seed, wave: loaded ? 4 : 1 });
  const { state, pilot, bus, step, hold, up, aimAt, tap, send } = h;
  let comparison;
  try {
    const sweep = loaded && waspSweep(h);
    const slide = screen ? { key: 'KeyD', ticks: 2, grab: 123, side: 48, rank: 1 } : {
      key: Math.sign(drive.slide) * Math.cos(pilot.rot) > 0 ? 'Period' : 'Comma',
      ticks: Math.abs(drive.slide), grab: drive.grab, depth: drive.depth, side: drive.side, rank: drive.rank,
      watch: drive.watch, reel: drive.reel,
    };
    const start = state.tick, age = () => state.tick - start, origin = { ...pilot.pos };
    const aim = { x: origin.x - 300, z: origin.z + 7 };
    const stock = () => state.player.cargo.items.cmdty_impulse_charge;
    const initial = stock(), thrown = [], stuck = [], pops = [], launches = [];
    const sight = [], formation = [];
    let launchPhase, seenLife, hitLife;
    let plate, load, aimTick, cut, gesture, preview, host, hostName, target, atGrab, ready, kills = 0, shots = 0, closest = Infinity;
    bus.on('charge:thrown', e => {
      if (e.ownerId !== pilot.id) return;
      plate = state.entities.get(e.chargeId);
      launchPhase = state.player.tether?.phase;
      thrown.push(age());
    });
    bus.on('charge:stuck', e => {
      if (!plate || e.chargeId !== plate.id) return;
      const body = state.entities.get(e.hostId);
      host = body?.data?.hazardTotemSpot || body?.data?.propRole || body?.data?.lootTableId || body?.data?.typeId || body?.type;
      hostName = body?.data?.displayName;
      hitLife = body?.occupantGeneration;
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
    const limit = loaded ? 30 * 60 : skim ? 90 : ship && slide.watch ? slide.grab + slide.watch + 180 : 300;
    while (age() < limit && pilot.alive && state.run.phase === 'active') {
      const i = age();
      if (sweep) sweep();
      else if (ship) {
        // Straight at the south flank the Crucible screens the target. A sidestep
        // opens the other flank for a plate that can catch a crossing wingman.
        if (!i && slide.ticks) hold(slide.key);
        if (slide.ticks && i === slide.ticks) up(slide.key);
        if (i === slide.grab) {
          const d = e => Math.hypot(e.pos.x - origin.x + (slide.depth ?? 300), e.pos.z - origin.z - slide.side);
          const pair = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival');
          const wanted = pair.sort((a, b) => d(a) - d(b))[slide.rank];
          atGrab = [Math.round(pilot.pos.x - origin.x), Math.round(pilot.pos.z - origin.z)];
          for (const e of pair) formation.push([e.id, Math.round(e.pos.x - origin.x), Math.round(e.pos.z - origin.z)]);
          if (wanted) tap('KeyF', wanted.pos);
        }
      } else if (!i) tap('KeyF', { x: origin.x - 95, z: origin.z - 12 });
      if (!load && state.player.tether?.active) {
        load = state.entities.get(state.player.tether.targetId);
        target = load?.data?.lootTableId;
        if (load && ship && slide.reel) hold('BracketLeft');
      }
      if (load && (!loaded || state.haul?.ships?.length)) aimTick ??= i + (loaded ? 7 : ship ? 5 : 6);
      if (load && i <= aimTick) {
        const { x, z } = load.pos, dx = x - pilot.pos.x, dz = z - pilot.pos.z;
        // Aim just beside the same crate. One side is clear. The Crucible
        // behind the opposite edge must intercept the travelling plate.
        const offset = skim ? (pot ? 28 : -28) / Math.hypot(dx, dz) : 0;
        const point = aimAt({ x: x + offset * dz, z: z - offset * dx });
        if (i === aimTick) {
          const plan = powerPreviewPlan(state, 'bomb');
          const role = plan.areas[0].role, id = plan.host?.id;
          let wait = false;
          if (ship && slide.watch) {
            // Commit when the line first shows a crossing Wasp beyond point blank.
            const front = state.entities.get(id);
            const range = front && Math.round(Math.hypot(front.pos.x - pilot.pos.x, front.pos.z - pilot.pos.z));
            const crossing = role === 'cable' && front?.data?.lootTableId === 'wasp_swarmer'
              && id !== load.id && range >= 48;
            if (sight.length < 12 && (sight.at(-1)?.[1] !== id || sight.at(-1)?.[3] !== role)) {
              // Distinguish an obstacle at the muzzle from a Wasp that
              // crossed during flight. Offsets are from the pilot at sighting.
              const blocker = front && {
                kind: front.data?.lootTableId || front.data?.propRole || front.type,
                x: Math.round(front.pos.x - pilot.pos.x), z: Math.round(front.pos.z - pilot.pos.z),
                radius: front.radius,
              };
              sight.push([i, id, range, role, state.player.tether?.phase, blocker]);
            }
            wait = !crossing && i < sight[0][0] + slide.watch;
          }
          if (wait) aimTick += 1;
          else {
            preview = [role, id];
            seenLife = plan.host?.targetGeneration;
            if (ship && slide.reel) up('BracketLeft');
            tap('Digit4', point);
          }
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
        ready = { charges: armedOrdnanceCounts(state).charges, released: !state.player.tether.active };
        tap('Digit4', aim);
      }
      step();
      if (pops.length && age() >= pops[0][0] + 12) break;
    }
    const row = { play, seed, load: load?.id, preview, thrown, stuck, launches, pops, kills, shots,
      ...(skim && { closest: Math.round(closest * 10) / 10 }), host, hostName,
      ticks: age(), ...(ship && { input: slide, atGrab, target, formation }), ready,
      ...(ship && { launchPhase, seenLife, hitLife }), ...(sight.length && { sight }) };
    // Score the optional crossings against the exact same ship checks. A
    // different Wasp taking the hit must never count as a matching preview.
    if (probe) comparison = { ...row, comparison: true, chargesUsed: initial - stock() };
    else console.log(JSON.stringify(row));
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
    assert.equal(ready?.charges, 1);
    assert.ok(ready.released, 'released the line before detonation');
    assert.equal(pops.length, 1);
    assert.equal(pops[0][2], 'manual');
    assert.equal(pops[0][1], stuck[0][1]);
    assert.ok(pops[0][4] > 0);
    if (!loaded) assert.ok(kills > 0 && !shots, 'real kills with the gun quiet');
    if (ship) {
      assert.ok(target && load.type === 'ship', 'the plate was deliberately sent along a line to a live ship');
      assert.notEqual(stuck[0][1], load.id, 'the plate met an obstacle before the ship on the Rope');
      if (screen) assert.equal(host, 'fire_wing_west');
      else {
        assert.equal(stuck[0][2], 'ship');
        assert.equal(host, 'wasp_swarmer');
        assert.equal(hitLife, seenLife, 'the same Wasp crossed the preview and caught the plate');
      }
      assert.deepEqual(preview, ['cable', stuck[0][1]]);
    } else assert.equal(stuck[0][1], load.id);
    if (loaded) {
      assert.deepEqual(preview, ['cable', load.id]);
      assert.ok(pops[0][0] > launches[0][0] && pops[0][3] > 0, 'popped the moving haul after the cut');
    } else if (!ship) {
      assert.deepEqual(preview, ['route', load.id], 'a slack Rope leaves the lob ballistic');
      assert.ok(pops[0][3] > 400, 'still on the box-thrown crate');
    }
    if (comparison) console.log(JSON.stringify({ ...comparison, matches: ['ship'] }));
  } catch (error) {
    if (!comparison || !(error instanceof assert.AssertionError)) throw error;
    console.log(JSON.stringify({ ...comparison, matches: [] }));
  } finally { h.close(); }
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const names = args.filter(arg => arg !== '--compare');
  if (!names.length) names.push(...plays);
  if (args.includes('--compare')) names.push(...Object.keys(comparisons));
  const failed = [];
  for (const play of new Set(names)) {
    try { await carryBomb(play); } catch (error) { failed.push(new Error(play, { cause: error })); }
  }
  if (failed.length) throw new AggregateError(failed, 'Bomb carriers failed');
}
