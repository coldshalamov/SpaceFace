// Stage 4's crane in the staged Foundry, in the real game with real physics: white-hot loads that go through
// small ships and are spent by one big one, and the crane that always has the next one ready.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOUNDRY_CRANE, billetGoesThrough } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_HOT_CRANE } from '../src/data/foundryStages.js';
import { wallBoxOf, wallGap } from '../src/combat/coverBreak.js';
import { haulStrengthNow, readHaul } from '../src/combat/haulState.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { DT, bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';

const HEARD = ['foundry:craneLoad', 'foundry:craneWarning', 'foundry:craneRelease', 'foundry:craneDrop', 'foundry:billetReclaimed', 'entity:killed'];
const LIGHT = FOUNDRY_HOT_CRANE.spentBy - 1;
// The 40 WU billet overlapped the ingot stack at (-110,150) by 14 WU on the old z=100 course.
// Test passage through hulls between the ingots and the bank plate, away from either wall.
const WEST_Z = 62;

/** Round 4, with its own ships kept far away in the Court's north corner and no loose rock or barrel about. */
async function boot(t, foundryStages = 4) {
  const game = await bootFoundrySwarm({ startWave: 4, hullId: 'ship_kestrel', request: { foundryStages } });
  t.after(() => game.runtime.dispose());
  const { runtime, state, bus, player } = game;
  const hall = activeFoundryHall(state);
  player.hull = player.hullMax = 1e6;
  const heard = Object.fromEntries(HEARD.map((name) => [name, []]));
  for (const name of HEARD) bus.on(name, (p) => heard[name].push({ ...p, tick: state.tick }));
  const at = (x, z) => ({ x: hall.at.x + x, z: hall.at.z + z });
  const put = (body, x, z, vx = 0, vz = 0) => {
    Object.assign(body.pos, at(x, z));
    Object.assign(body.vel, { x: vx, z: vz });
    if (body.prevPos) Object.assign(body.prevPos, body.pos);
    (body.flags ??= {}).noInterp = true;
    if (body === player) runtime.getSystem('physics').seatRelocatedPlayerBody?.();
  };
  const mine = new Set();
  let spot = [0, 100];
  const clear = () => {
    let n = 0;
    for (const e of state.entityList) {
      if (e.alive === false || e === player || mine.has(e)) continue;
      if (e.type === 'ship') put(e, 900 - 60 * (n % 9), -1500 - 60 * Math.floor(n++ / 9));
      else if (e.type === 'asteroid' || e.type === 'wreck' || e.data?.propRole === 'red_barrel') e.alive = false;
    }
  };
  const step = (n = 1, each = null) => { for (let i = 0; i < n; i++) { clear(); if (spot) put(player, ...spot); each?.(); runtime.step(DT); } };
  const ship = (enemyId, x, z, mass = null) => {
    const spec = makeEnemySpawnSpec(enemyId, 4, at(x, z));
    if (mass != null) Object.assign(spec, { mass, physicsBody: { ...spec.physicsBody, mass } });
    // Stamped as a round stamps the ships it sends in: this one hunts the pilot.
    const ai = { ...spec.data.ai, spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true };
    const e = runtime.spawn({ ...spec, data: { ...spec.data, ai, runCohort: 'survival', runWave: 4 } });
    mine.add(e);
    return e;
  };
  const loads = () => state.entityList.filter((e) => e.alive !== false && e.data?.propRole === 'billet');
  /** Step until it is true. */
  const until = (ready, ticks, what) => {
    for (let i = 0; i < ticks; i++) { if (ready()) return i; step(); }
    assert.ok(ready(), what);
    return ticks;
  };
  const press = () => { state.input.actions.tetherFire = true; step(); state.input.actions.tetherFire = false; step(); };
  const rope = (load) => {
    // The Rope takes a moment to be ready again after a cut.
    for (let i = 0; i < 6 && state.player.tether.targetId !== load.id; i++) {
      state.input.tetherPointer = { x: load.pos.x, z: load.pos.z, active: true, screenX: 545, screenY: 348 };
      press();
      state.input.tetherPointer = null;
      if (!state.player.tether.active) step(10);
    }
    assert.equal(state.player.tether.active && state.player.tether.targetId, load.id, 'it is on the Rope');
  };
  steer(state, player, 1, 0);
  step(2);
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  /** The first load, lying where the crane let it go, and the trolley home again. */
  const firstLoad = () => {
    until(() => heard['foundry:craneDrop'].length === 1, 1200, 'the first load came down');
    step(60 * FOUNDRY_CRANE.travelS);
    return loads()[0];
  };
  const place = (x, z) => { spot = x == null ? null : [x, z]; if (spot) put(player, x, z); };
  return { ...game, hall, arena: runtime.getSystem('survivalArena'), heard, at, put, step, ship, loads, until, rope, press, place, firstLoad };
}

/** Put a target under the stencil until touchdown. A hunting Wasp can leave it during the fall. */
function waitUnderLoad(h, kind, z) {
  const drops = h.heard['foundry:craneDrop'], index = drops.length;
  const under = h.ship(kind, FOUNDRY_CRANE.x, z);
  h.until(() => {
    if (drops.length > index) return true;
    h.put(under, FOUNDRY_CRANE.x, z);
    return false;
  }, 90, 'the crane load landed');
  const drop = drops[index];
  assert.ok(Math.hypot(drop.x - under.pos.x, drop.z - under.pos.z) <= drop.radius + under.radius,
    'the ship was still inside the drop footprint');
  return under;
}

/** On the Rope and up to speed, going west down the middle of the Court. */
function towWest(h, load, speed = 150) {
  h.place(0, WEST_Z - 40);
  h.put(load, 80, WEST_Z);
  h.step(3);
  h.rope(load);
  h.place(null);
  h.put(h.player, 0, WEST_Z - 40, -speed);
  h.put(load, 80, WEST_Z, -speed);
}

/** Keep the load going west, hold the pilot's speed beside it, and step. */
const pull = (h, load, speed = 150) => {
  steer(h.state, h.player, -1, 0);
  queuePhysicsImpulse(load, { x: (-speed - load.vel.x) * load.mass * 0.2, y: 0, z: 0 });
  h.step();
};

test('the limit is one number: a hull just under it is gone through, one of exactly that weight or any boss is not', () => {
  const hot = { data: { burnsThrough: FOUNDRY_HOT_CRANE.spentBy } };
  assert.equal(billetGoesThrough(hot, { mass: 57.9, data: {} }), true);
  assert.equal(billetGoesThrough(hot, { mass: 58, data: {} }), false);
  assert.equal(billetGoesThrough(hot, { mass: 20, data: { boss: 'iron_maw' } }), false);
  assert.equal(billetGoesThrough({ data: {} }, { mass: 1, data: {} }), false, 'an orange one goes through nothing');
});

test('twenty Wasps, a Tug and a hull of 57 t do not spend a white-hot load, stop it or stick to it; 58 t does, and the next is on its way', async (t) => {
  const h = await boot(t);
  const load = h.firstLoad();
  const { heard } = h;
  assert.equal(load.data.burnsThrough, FOUNDRY_HOT_CRANE.spentBy);
  for (const wall of h.state.entityList) {
    const box = wallBoxOf(wall);
    if (!box || !wall.alive) continue;
    const x = Math.max(h.at(-330, 0).x, Math.min(h.at(80, 0).x, wall.pos.x));
    assert.ok(wallGap(wall, box, x, h.at(0, WEST_Z).z) > load.radius,
      'the full width of the test lane must clear ' + wall.id);
  }
  const small = [...Array(20).fill(['wasp_swarmer']), ['load_tug'], ['mine_layer_jackal', LIGHT]];
  const kept = [];
  let one = null, worst = null;
  for (let runs = 0; one || small.length; runs++) {
    assert.ok(runs < 12, `${small.length} are left`);
    if (h.state.player.tether.active) h.press();
    towWest(h, load);
    let stand = Infinity;
    assert.ok(haulStrengthNow(h.state, readHaul(h.state, load)) < FOUNDRY_HOT_CRANE.spentBy, 'the Rope reads the same limit');
    for (let i = 0; i < 260 && load.pos.x > h.at(-330, 0).x; i++) {
      if (!one && small.length) {
        one = h.ship(small[0][0], 0, 0, small.shift()[1]);
        stand = Infinity;
      }
      // Each waits in the load's way, 60 on from it, and one that has slipped past does so again.
      const ahead = load.pos.x - h.hall.at.x - stand;
      if (one && (ahead < 0 || ahead > load.radius + one.radius)) {
        if (ahead < 0) stand = load.pos.x - h.hall.at.x - load.radius - one.radius - 60;
        h.put(one, stand, load.pos.z - h.hall.at.z);
      }
      const speed = Math.hypot(load.vel.x, load.vel.z);
      pull(h, load);
      if (one?.alive !== false) continue;
      const victim = one.data.lootTableId;
      one = null;
      h.step(); // it has its speed back on the next step
      const after = Math.hypot(load.vel.x, load.vel.z);
      kept.push(after / speed);
      if (!worst || after / speed < worst.share) worst = { victim, share: after / speed,
        tick: h.state.tick, x: load.pos.x - h.hall.at.x, z: load.pos.z - h.hall.at.z, speed, after };
    }
    assert.equal(load.alive && !load.data.billetSpent, true, `it is not spent after ${kept.length}`);
    assert.equal(h.state.haul.ships.length, 0, 'nothing sticks to it');
  }
  assert.equal(kept.length, 22, 'every one of them dies');
  const least = Math.min(...kept);
  assert.ok(least > 0.93, `it kept ${least.toFixed(2)} of its speed through one of them · ${JSON.stringify(worst)}`);
  assert.equal(heard['foundry:craneLoad'].length, 1, 'and no other load has come');

  h.press();
  towWest(h, load);
  const big = h.ship('mine_layer_jackal', -100, WEST_Z, FOUNDRY_HOT_CRANE.spentBy);
  let met = false;
  h.bus.on('physics:impact', ({ aId, bId }) => { met ||= (aId === big.id && bId === load.id) || (aId === load.id && bId === big.id); });
  for (let i = 0; i < 200 && load.alive; i++) {
    // It waits in the load's way too: a tight Rope draws the load toward the pilot, out of a fixed lane.
    if (load.pos.x - big.pos.x > load.radius + big.radius) h.put(big, -100, load.pos.z - h.hall.at.z);
    pull(h, load);
  }
  assert.ok(met, 'the load reached it');
  assert.deepEqual([big.alive, load.alive], [false, false], 'a hull of exactly the limit dies and spends it');

  const [first, next] = heard['foundry:craneLoad'];
  assert.equal(first.whiteHot, true);
  assert.equal(first.dropZ, h.at(0, FOUNDRY_CRANE.z).z, 'the first was let go mid-rail');
  assert.equal(next.tick, heard['foundry:billetReclaimed'][0].tick, 'the next leaves on the tick the spent one melts');
  assert.equal(next.dropZ, h.at(0, FOUNDRY_HOT_CRANE.nearDropZ).z, 'for the near end of the rail');
  h.until(() => heard['foundry:craneRelease'].length === 2, 60 * FOUNDRY_CRANE.holdS + 2, 'it is let go');
  assert.equal(heard['foundry:craneWarning'][1].z, next.dropZ, 'and the floor lights where it will land');
  const under = waitUnderLoad(h, 'bruiser_brawler', FOUNDRY_HOT_CRANE.nearDropZ);
  const drop = heard['foundry:craneDrop'][1];
  assert.ok(Math.hypot(drop.x - next.dropX, drop.z - next.dropZ) < 25);
  h.step();
  assert.equal(under.alive, false, 'on a Bruiser');
  assert.equal(h.state.entities.get(next.entityId)?.alive ?? false, false, 'which spends it');
});

test('a load that lands on a Wasp or is dropped stays, is roped again with no other sent, and is lost once left out of sight', async (t) => {
  const h = await boot(t);
  const { heard } = h;
  h.until(() => heard['foundry:craneRelease'].length === 1, 1200, 'the clamp opened');
  const under = waitUnderLoad(h, 'wasp_swarmer', FOUNDRY_CRANE.z);
  const load = h.firstLoad();
  assert.equal(under.alive, false);
  h.place(-900, 100);
  h.step(60 * 20);
  assert.equal(load.alive, true, 'it waits where the crane let it go, however far off the pilot is');
  assert.equal(heard['foundry:craneLoad'].length, 1);
  towWest(h, load);
  for (let i = 0; i < 60; i++) pull(h, load);
  h.press();
  assert.equal(h.state.player.tether.active, false);
  h.place(-300, 260);
  h.step(60 * 20);
  assert.equal(load.alive, true);
  assert.equal(heard['foundry:craneLoad'].length, 1, 'while he is near it no other comes');
  h.place(load.pos.x - h.hall.at.x + 60, load.pos.z - h.hall.at.z + 60);
  h.step(3);
  h.rope(load);
  h.press();
  h.place(load.pos.x - h.hall.at.x + FOUNDRY_HOT_CRANE.lostAt + 20, 200);
  h.step(5);
  assert.equal(heard['foundry:craneLoad'].length, 2, 'he has left it behind');
  assert.equal(load.alive, true, 'and it still lies there');
  h.step(60 * 10);
  assert.equal(heard['foundry:craneLoad'].length, 2, 'the new one waits its turn on the floor');
});

test('a load snatched off the clamp, let go at once and left behind is lost too', async (t) => {
  const h = await boot(t);
  const { heard } = h;
  h.place(FOUNDRY_CRANE.x - 90, FOUNDRY_CRANE.z);
  h.until(() => heard['foundry:craneWarning'].length === 1, 1200, 'it hangs over the drop');
  const [load] = h.loads();
  h.rope(load);
  h.press();
  assert.equal(h.state.player.tether.active, false);
  assert.equal(heard['foundry:craneRelease'][0].stolen, true);
  h.place(-900, 100);
  h.step(60 * (FOUNDRY_CRANE.travelS + 1));
  assert.equal(load.alive, true);
  assert.equal(heard['foundry:craneLoad'].length, 2);
});

test('a load can be asked for in any round with a crane, and an ordinary round never sends a hot one', async (t) => {
  const h = await boot(t, 0);
  const load = h.firstLoad();
  assert.equal(load.data.burnsThrough, undefined);
  assert.ok(!('whiteHot' in h.heard['foundry:craneLoad'][0]));
  assert.equal(h.arena.callCrane({ near: true, hot: true }), true);
  h.until(() => h.heard['foundry:craneLoad'].length === 2, 60 * FOUNDRY_CRANE.travelS, 'as soon as the trolley is home');
  const next = h.loads().find((e) => e !== load);
  assert.equal(next.data.burnsThrough, FOUNDRY_HOT_CRANE.spentBy);
  assert.equal(h.heard['foundry:craneLoad'][1].dropZ, h.at(0, FOUNDRY_HOT_CRANE.nearDropZ).z);
  assert.equal(load.alive, true, 'a load lying elsewhere is left alone');
  h.until(() => h.heard['foundry:craneRelease'].length === 2, 60 * 4, 'let go');
  const { tick } = h.heard['foundry:craneRelease'][1];
  h.until(() => h.heard['foundry:craneLoad'].length === 3, 60 * 20, 'and the crane goes on by its own clock');
  const waited = (h.heard['foundry:craneLoad'][2].tick - tick) / 60;
  assert.ok(Math.abs(waited - FOUNDRY_CRANE.restS) < 0.1, `${waited} s`);
  assert.equal(h.state.entities.get(h.heard['foundry:craneLoad'][2].entityId).data.burnsThrough, undefined);
});
