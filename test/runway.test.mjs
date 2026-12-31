// The Atlas: a boost that builds, a plow that charges a fair price, and a crash that is a disaster.
// Flown through the real keys, helm and Rapier solve.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { weapons } from '../src/systems/weapons.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { combat } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { foldLiveData, writePlayerFlight } from '../src/sim/runtime/liveEntityData.js';
import { enginesDark, runwayFlame } from '../src/render/vfx/effectsCause.js';

const S = (seconds) => Math.round(seconds / SIM_DT), DEG = 180 / Math.PI;
const speed = (e) => Math.hypot(e.vel.x, e.vel.z);
const course = (e) => Math.atan2(e.vel.z, e.vel.x) * DEG;

/** An Atlas at cruise along +x with W down. `perk` gives the pilot Run-Up. */
async function rig(t, { hull = 'ship_atlas', awake = false, perk = false, seed = 4 } = {}) {
  const sim = createSimulation({ seed, systems: [input, ...(awake ? [createTacticalAISystem()] : []), actions, flightV3,
    ...(awake ? [aiPorts] : []), tumbleStates, collisionConsequences, ...(awake ? [weapons] : []), physics, combat, tetherGameplay] });
  const { state, registry, bus } = sim, solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const ship = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0, pos: { x: 0, z: 0 }, player: state.player }));
  state.playerId = ship.id;
  state.bounds = null;
  if (perk) state.player.pilot = { nodes: ['juggernaut_run_up'], points: {} };
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  const kills = [], struck = [];
  bus.on('entity:killed', (p) => kills.push(p));
  bus.on('blade:struck', (p) => struck.push(p));
  const send = (event) => registry.get('input').ingestLaneDomEvent(event);
  const f = { sim, state, ship, kills, struck, bus,
    down: (code) => send(flightKeyDownDescriptor(state, { code }, () => null)),
    up: (code) => send(flightKeyUpDescriptor({ code })),
    run(seconds, each) { for (let i = 0; i < S(seconds); i++) { sim.step(SIM_DT); if (each?.(i) === false) break; } return f; },
    foe: (kind, ahead, across, vx = 0) => sim.spawn({ ...makeEnemySpawnSpec(kind, 1, { x: ship.pos.x + ahead, z: ship.pos.z + across }), vel: { x: vx, z: 0 } }),
    /** A thousand clear units, then six of them nose to tail, 55 apart. */
    row: (kind, vx) => Array.from({ length: 6 }, (_, i) => f.foe(kind, 1000 + i * 55, i % 2 ? 4 : -4, vx)),
    rock: (ahead, across, mass = 1e6, dynamic = false) => sim.spawn({ type: 'asteroid', pos: { x: ship.pos.x + ahead, z: ship.pos.z + across }, vel: { x: 0, z: 0 },
      radius: 80, mass, collides: true, hull: 1e6, hullMax: 1e6, data: { typeId: 'ast_common_rock' }, physicsBody: { schemaVersion: 1, mass, radius: 80, dynamic } }),
  };
  f.down('KeyW');
  f.run(4);
  f.cruise = speed(ship);
  return f;
}

test('it builds: a tap is a shrug, a thousand units is 370 and still climbing', async (t) => {
  const tap = await rig(t);
  let top = 0;
  tap.down('ShiftLeft'); tap.run(0.1); tap.up('ShiftLeft');
  tap.run(1, () => { top = Math.max(top, speed(tap.ship)); });
  assert.ok(top < tap.cruise * 1.35, `a tap reached ${top.toFixed(0)}`);

  const f = await rig(t), from = f.ship.pos.x;
  f.down('ShiftLeft');
  let last = speed(f.ship), slowest = Infinity;
  f.run(0.5);
  f.run(5, (i) => {
    if (i % 30 === 0) { slowest = Math.min(slowest, speed(f.ship) - last); last = speed(f.ship); }
    return f.ship.pos.x - from < 1000;
  });
  t.diagnostic(`${speed(f.ship).toFixed(0)} after 1,000 units, ${(f.ship.boost.energy / f.ship.boost.max * 100).toFixed(0)}% of the tank left`);
  assert.ok(speed(f.ship) >= 370, `${speed(f.ship)}`);
  assert.ok(slowest > 0, 'it never stops climbing on the way');
  f.up('ShiftLeft');
  f.run(6);
  assert.ok(speed(f.ship) < f.cruise * 1.02, 'and it is a loan like any boost');
});

test('the helm goes stiff as it builds, and comes back', async (t) => {
  const bend = async (into) => {
    const f = await rig(t);
    f.down('ShiftLeft');
    f.run(into);
    const was = course(f.ship);
    f.down('KeyD');
    f.run(1);
    return Math.abs(course(f.ship) - was);
  };
  const [start, late] = [await bend(0), await bend(3)];
  t.diagnostic(`a second of D bends the run ${start.toFixed(0)} degrees at the start, ${late.toFixed(0)} three seconds in`);
  assert.ok(start >= 25, `${start}`);
  assert.ok(late < 10 && late > 2, `${late}`);

  const f = await rig(t);
  f.down('ShiftLeft'); f.run(4); f.up('ShiftLeft'); f.run(3);
  const was = course(f.ship);
  f.down('KeyD'); f.run(1);
  assert.ok(Math.abs(course(f.ship) - was) > 20, 'three seconds after letting go it steers again');
});

for (const [kind, all] of [['wasp_swarmer', 6], ['reaver_pirate', 4]]) {
  test(`the plow goes through six parked ${kind}, for a price`, async (t) => {
    const f = await rig(t), row = f.row(kind);
    let hitAt = 0, low = Infinity;
    f.down('ShiftLeft');
    f.run(6, () => {
      if (!f.struck.length) hitAt = speed(f.ship);
      else low = Math.min(low, speed(f.ship));
      return f.ship.pos.x < row[5].pos.x + 200 || !f.struck.length;
    });
    const burst = f.struck.filter((p) => p.burst).length, dead = row.filter((e) => e.alive === false).length;
    t.diagnostic(`met them at ${hitAt.toFixed(0)}, ${burst} broke on the plow, ${dead} dead, slowest ${low.toFixed(0)}, ${speed(f.ship).toFixed(0)} coming out`);
    assert.ok(burst >= all && dead >= all, `${burst} burst, ${dead} dead`);
    assert.ok(f.kills.every((k) => k.killerId === f.ship.id), 'all of them his');
    assert.ok(low < hitAt, 'it is not free');
    if (kind === 'reaver_pirate') assert.ok(low >= 200 && low <= 330, `a brick or a cheat: ${low}`);
    else assert.ok(speed(f.ship) > 300);
  });
}

test('six awake and hostile ships, flying and shooting, break the same way when he gets his line right', async (t) => {
  let burst = 0, met = 0, lost = 0;
  for (const seed of [4, 11, 23]) {
    const f = await rig(t, { awake: true, seed }), row = f.row('reaver_pirate', -40), ids = new Set(row.map((e) => e.id));
    const whole = f.ship.hull + f.ship.shield;
    let turning = null;
    f.down('ShiftLeft');
    f.run(5, () => {
      // One hand on the wheel: he steers at the nearest one still in front of him.
      const near = row.filter((e) => e.alive !== false && e.pos.x > f.ship.pos.x).sort((a, b) => a.pos.x - b.pos.x)[0];
      const off = near ? Math.atan2(near.pos.z - f.ship.pos.z, near.pos.x - f.ship.pos.x) - f.ship.rot : 0;
      const want = Math.abs(off) < 0.05 ? null : off > 0 ? 'KeyD' : 'KeyA';
      if (want !== turning) { if (turning) f.up(turning); if (want) f.down(want); turning = want; }
    });
    const hers = f.struck.filter((p) => ids.has(p.targetId));
    met += hers.length;
    burst += hers.filter((p) => p.burst).length;
    lost += whole - f.ship.hull - f.ship.shield;
  }
  t.diagnostic(`three runs at six awake Reavers: ${met} met the plow, ${burst} broke on it, ${lost.toFixed(0)} hull and shield lost`);
  assert.ok(met >= 3 && burst >= met * 0.7, `${burst} of ${met}`);
});

test('a slow plow only shoves, and each ship it breaks puts something back in the tank', async (t) => {
  const slow = await rig(t);
  slow.foe('reaver_pirate', 120, 0);
  slow.down('ShiftLeft');
  slow.run(2, () => !slow.struck.length);
  assert.equal(slow.struck[0]?.burst, false);

  const f = await rig(t);
  f.foe('wasp_swarmer', 700, 0);
  f.down('ShiftLeft');
  let before = 0;
  f.run(5, () => { if (!f.struck.length) before = f.ship.boost.energy; return !f.struck.length; });
  assert.equal(f.struck[0]?.burst, true);
  assert.ok(f.ship.boost.energy > before + 0.04 * f.ship.boost.max, 'a twentieth of the tank');
});

test('a rock at the end of the run throws it back with the engines out', async (t) => {
  for (const across of [5, 45]) {
    const f = await rig(t);
    f.rock(1300, across);
    f.down('ShiftLeft');
    let hit = false, hitAt = 0;
    f.bus.on('physics:impact', (p) => { hit ||= p.aId === f.ship.id || p.bId === f.ship.id; });
    f.run(6, () => { if (!hit) hitAt = speed(f.ship); return !hit; });
    const full = f.ship.boost.max;
    const dark = [], back = [];
    f.run(0.25, () => { dark.push(enginesDark(f.ship, true)); });
    back.push(-f.ship.vel.x);
    assert.ok(f.ship.boost.energy < 0.01 * full, 'the tank is gone');
    f.run(0.6, () => { dark.push(enginesDark(f.ship, true)); });
    back.push(-f.ship.vel.x);
    f.run(3);
    t.diagnostic(`hit at ${hitAt.toFixed(0)}, ${across} off its middle: thrown back at ${back.map((v) => v.toFixed(0)).join(' then ')}, then ${f.ship.vel.x.toFixed(0)}`);
    assert.ok(hitAt > 390, `${hitAt}`);
    assert.ok(back[0] >= 60, `backwards at ${back[0]} a quarter second after`);
    assert.ok(back[1] >= back[0] * 0.9, 'and nothing holds it: the keys do not answer while the engines are out');
    assert.ok(dark.slice(5).every(Boolean), 'with nothing lit');
    assert.ok(!enginesDark(f.ship, true) && f.ship.vel.x > 0, 'W still down, it pulls away again');
  }
});

test('a rock met at cruise, or a short way into a run, is an ordinary bump', async (t) => {
  const f = await rig(t);
  f.rock(300, 5);
  f.run(3);
  assert.ok(!(f.ship._flightFrame.buildUp < 0));
  assert.equal(f.ship.boost.energy, f.ship.boost.max);
});

test('Run-Up is the same climb on any hull, and shortens a runway', async (t) => {
  const top = async (hull, perk) => {
    const f = await rig(t, { hull, perk });
    f.ship.boost.max = f.ship.boost.energy = 1e5;
    f.down('ShiftLeft');
    f.run(6.5);
    return speed(f.ship) / f.cruise;
  };
  const [plain, ran] = [await top('ship_mule', false), await top('ship_mule', true)];
  t.diagnostic(`Mule ${plain.toFixed(2)} of cruise, ${ran.toFixed(2)} with Run-Up`);
  assert.ok(ran > plain * 1.9 && ran < plain * 2.05);
  const [atlas, further] = [await top('ship_atlas', false), await top('ship_atlas', true)];
  assert.ok(atlas > 3.2 && further > atlas, `${atlas} ${further}`);
});

test('the page sees the run build and the engines go out', async (t) => {
  const f = await rig(t), page = { data: {}, flags: { boosting: true } };
  f.down('ShiftLeft');
  let sent = 0, last;
  f.run(4.4, () => writePlayerFlight(f.ship, (key, value) => { if (value !== last) { last = value; sent++; foldLiveData(page, key, value); } }));
  assert.ok(Math.abs(page._flightFrame.buildUp - f.ship._flightFrame.buildUp) < 0.05);
  assert.ok(sent < 40, `${sent} sends for one run`);
  assert.ok(runwayFlame(page) > 2 && !enginesDark(page));
});
