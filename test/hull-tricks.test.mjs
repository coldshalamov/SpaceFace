// Four heavy hulls, one trick each, on real physics through the ordinary keys and pointer. Every round is
// flown twice with the same inputs: by the hull that has the trick and by one that has not.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { createRunState } from '../src/core/runState.js';
import { actions } from '../src/systems/actions.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { haul } from '../src/systems/haul.js';
import { input } from '../src/systems/input.js';
import { mining } from '../src/systems/mining.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { weapons } from '../src/systems/weapons.js';
import { planHeldThrow } from '../src/data/powerPreview.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

const speed = (e) => Math.hypot(e.vel.x, e.vel.z);
const apart = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

/** `hull` at the origin, nose down +X. `bodies` are ['crate', x, z, mass] or [an enemy's name, x, z]. */
async function boot(t, hull, bodies = [], vel = { x: 0, z: 0 }, { swarm = false } = {}) {
  const sim = createSimulation({ seed: 11, systems: [input, actions, flightV3, tumbleStates, collisionConsequences,
    weapons, physics, combat, ...(swarm ? [aftermathWrecks] : []), tetherGameplay, masslineImpacts, ...(swarm ? [mining, haul] : [])] });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  if (swarm) state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 }), { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const pilot = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0, pos: { x: 0, z: 0 }, player: state.player }));
  state.playerId = pilot.id;
  Object.assign(pilot.vel, vel);
  const spawned = bodies.map(([kind, x, z, mass, v]) => {
    if (kind !== 'crate') {
      const spec = makeEnemySpawnSpec(kind, 1, { x, z });
      spec.vel = { x: 0, z: 0, ...v };
      if (swarm) Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
      Object.assign(spec.data.ai, { forcePlayerTarget: true, huntPlayer: true });
      return sim.spawn(swarm ? applySwarmFeelSpec(spec, kind, swarmFeel(state)) : spec);
    }
    const body = sim.spawn({ type: 'payload', pos: { x, z }, radius: 8, mass, hull: 9000, hullMax: 9000, collides: true, data: { payloadType: 'freight' },
      physicsBody: { schemaVersion: 1, radius: 8, mass, inertiaY: mass * 25, dynamic: true, ccd: true, material: 'payload', revision: 0 } });
    Object.assign(body.vel, v);
    return body;
  });
  const tricks = [];
  const host = registry.get('input'), solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await solver.prepareBackend(state, {}), true);
  bus.on('hull:trick', (p) => tricks.push({ ...p }));
  const key = (code, pressed) => host.ingestLaneDomEvent({ type: pressed ? 'keydown' : 'keyup', code, pressed });
  const run = (seconds, each) => { for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { sim.step(SIM_DT); each?.(i); } };
  // F with the cursor on a body, then F again to let go.
  const rope = (body) => {
    const point = body && { x: body.pos.x, z: body.pos.z, active: true, screenX: 750, screenY: 320 };
    if (point) host.ingestLaneDomEvent({ type: 'cursorProjection', ...point, tetherPointer: point });
    host.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point)); sim.step(SIM_DT);
    key('KeyF', false); sim.step(SIM_DT);
  };
  // The mouse on the drawn cursor over a body, as the page sends it.
  const at = (body) => {
    host.ingestLaneDomEvent({ type: 'mousemove', clientX: 320, clientY: 240, movementX: 1, movementY: 0 });
    host.ingestLaneDomEvent({ type: 'cursorProjection', x: body.pos.x, z: body.pos.z });
  };
  const trigger = (down) => host.ingestLaneDomEvent({ type: down ? 'mousedown' : 'mouseup', button: 0, buttons: down ? 1 : 0, overFlightCanvas: true });
  return { sim, state, bus, pilot, spawned, tricks, key, run, rope, at, trigger };
}

test('the Hawser tows what outweighs it and its taut line drags the pack along', async (t) => {
  const fly = async (hull, swing = false) => {
    const pack = [];
    for (let i = 0; i < 6; i++) pack.push(['wasp_swarmer', 90 + (i % 3) * 22, 45 + Math.floor(i / 3) * 40]);
    const f = await boot(t, hull, [['crate', 0, 150, 200], ...pack]);
    const [load, ...wasps] = f.spawned;
    f.run(0.05); f.rope(load);
    assert.equal(f.state.player.tether.targetId, load.id, 'the load is on the line');
    const from = wasps.map((w) => ({ x: w.pos.x, z: w.pos.z })), loadFrom = load.pos.x;
    f.key('KeyW', true); f.run(1);
    // W alone only tows. A held turn swings round the load and sweeps the line through the pack.
    if (swing) f.key('KeyD', true);
    f.run(0.3); f.key('KeyD', false); f.run(3.2);
    return { towed: load.pos.x - loadFrom, dragged: wasps.filter((w, i) => Math.hypot(w.pos.x - from[i].x, w.pos.z - from[i].z) > 90).length,
      speed: speed(f.pilot), swept: f.tricks.filter((p) => p.trick === 'trawl').length };
  };
  const hawser = await fly('ship_hawser'), other = await fly('ship_ironback');
  const hawserSwing = await fly('ship_hawser', true), otherSwing = await fly('ship_ironback', true);
  t.diagnostic(JSON.stringify({ hawser, other, hawserSwing, otherSwing }));
  assert.ok(hawser.towed > other.towed * 3, 'three times the pull on the same load');
  assert.ok(hawser.dragged >= 3 && other.dragged <= 1, 'the pack comes along, and only for the Hawser');
  assert.ok(hawser.swept >= 1 && other.swept === 0);
  assert.ok(hawserSwing.swept >= 3 && otherSwing.swept === 0, 'a swing sweeps more of them, and only for the Hawser');
});

test('a shot and a scrap of loot in the way of the Hawser\'s line are not a catch', async (t) => {
  const f = await boot(t, 'ship_hawser', [['crate', 0, 150, 20]]);
  const [load] = f.spawned;
  f.run(0.05); f.rope(load); f.key('KeyW', true); f.run(1.5);
  const x = f.pilot.pos.x + 30, z = f.pilot.pos.z + 34;
  const shot = f.sim.registry.get('weapons').helpers.spawnGunBolt({ type: 'projectile', pos: { x, z }, vel: { x: 0, z: 1 }, rot: 0, radius: 2, mass: 0.1,
    team: 2, ownerId: null, ttl: 5, collides: true, data: { kind: 'bullet', damage: 0 } });
  const loot = f.sim.spawn({ type: 'pickup', pos: { x: x + 12, z: z + 10 }, radius: 4, mass: 0.1, collides: true, data: { credits: 1 } });
  f.run(1);
  t.diagnostic(JSON.stringify({ caught: f.tricks.map((p) => p.targetId), shot: [shot.id, shot.vel.x], loot: [loot.id, loot.vel.x] }));
  assert.ok(f.pilot.pos.x > x + 20, 'the line has passed over both');
  assert.deepEqual(f.tricks, []);
});

test('the Ironback lets off the throttle and becomes an anchor: it stops dead and the load whips round', async (t) => {
  const fly = async (hull) => {
    const f = await boot(t, hull, [['crate', 0, 90, 24]], { x: 150, z: 0 });
    const [load] = f.spawned;
    f.run(0.05); f.rope(load); f.key('KeyW', true); f.run(0.6);
    const before = speed(load), x = f.pilot.pos.x;
    f.key('KeyW', false);
    let top = 0, turned = 0, last = Math.atan2(load.pos.z - f.pilot.pos.z, load.pos.x - f.pilot.pos.x);
    f.run(1.6, () => {
      top = Math.max(top, Math.hypot(load.vel.x - f.pilot.vel.x, load.vel.z - f.pilot.vel.z));
      const now = Math.atan2(load.pos.z - f.pilot.pos.z, load.pos.x - f.pilot.pos.x);
      turned += Math.atan2(Math.sin(now - last), Math.cos(now - last)); last = now;
    });
    return { before, top, turns: Math.abs(turned) / Math.PI / 2, slid: Math.hypot(f.pilot.pos.x - x, f.pilot.pos.z), left: speed(f.pilot) };
  };
  const ironback = await fly('ship_ironback'), other = await fly('ship_hawser');
  t.diagnostic(JSON.stringify({ ironback, other }));
  assert.ok(ironback.slid < 60 && ironback.left < 15, 'planted within its own length or two');
  assert.ok(other.slid > 150 && other.left > 100, 'every other hull sails on');
  assert.ok(ironback.top > other.top * 1.8 && ironback.top < 380, 'the load goes round about twice as fast');
});

test('the Ironback can dive, cruise through a passage and plant on an explicit Chase brake', async (t) => {
  const barge = await boot(t, 'ship_ironback', [], { x: 125, z: 0 });
  Object.assign(barge.state.settings.gameplay, { steeringView: 'racing', steeringViewChosen: true });
  barge.key('KeyW', true);
  barge.run(1.4);
  assert.ok(barge.pilot.pos.y < -35 && barge.pilot.pos.x > 90, 'diving preserves launch momentum');
  barge.key('KeyW', false);
  barge.run(2);
  assert.ok(speed(barge.pilot) > 45, 'cruise stays lit after the pitch command');
  barge.key('KeyX', true);
  barge.run(1.2, frame => {
    if (frame >= 30) assert.ok(speed(barge.pilot) < 12, 'the planted barge must stay put');
  });
  assert.equal(barge.tricks.filter(t => t.trick === 'brace').length, 1);
});

test('a ship that rams the planted Ironback breaks on it', async (t) => {
  const ram = async (hull) => {
    const f = await boot(t, hull, [['reaver_pirate', 260, 0, 0, { x: -240, z: 0 }]]);
    const [foe] = f.spawned, foeHull = foe.hull + (foe.shield || 0) + (foe.armorHp || 0), own = f.pilot.hull + f.pilot.shield;
    let shove = 0;
    f.run(1.6, () => { shove = Math.max(shove, speed(f.pilot)); });
    return { foeLost: foeHull - Math.max(0, foe.hull) - (foe.shield || 0) - (foe.armorHp || 0), alive: foe.alive, ownLost: own - f.pilot.hull - f.pilot.shield, shove };
  };
  const ironback = await ram('ship_ironback'), other = await ram('ship_hawser');
  t.diagnostic(JSON.stringify({ ironback, other }));
  assert.ok(ironback.foeLost > other.foeLost * 4, 'the rammer takes the ram');
  assert.ok(ironback.shove < other.shove / 3, 'and the anchor hardly moves');
});

test('the Atlas flies on its guns and blows clear what stands behind them', async (t) => {
  const shoot = async (hull) => {
    const f = await boot(t, hull, [['wasp_swarmer', -80, 20], ['wasp_swarmer', -90, -25], ['wasp_swarmer', 0, 120]]);
    f.at({ pos: { x: 400, z: 0 } }); f.run(0.05); f.trigger(true);
    let first = 0;
    f.run(0.5, () => { first = Math.max(first, -f.pilot.vel.x); });
    const behind = f.spawned.slice(0, 2).map((w) => Math.round(-80 - w.pos.x)), beside = Math.round(apart(f.spawned[2], { pos: { x: 0, z: 120 } }));
    f.run(1.5);
    return { first, held: -f.pilot.vel.x, behind, beside, shots: f.tricks.length, side: f.pilot.vel.z };
  };
  const atlas = await shoot('ship_atlas'), other = await shoot('ship_ranger');
  t.diagnostic(JSON.stringify({ atlas, other }));
  assert.ok(atlas.first > 90, 'the first shot is a cannon: faster than its engine is after a second');
  assert.ok(atlas.held > 140 && atlas.held < 270, 'a held trigger is an engine with a top speed');
  assert.ok(atlas.behind.every((x) => x > 60) && atlas.beside < 5, 'only what stood behind is blown away');
  assert.ok(other.held < 5 && other.behind.every((x) => x < 20));
});

test('the Ranger marks what it points at and the throw curves there', async (t) => {
  const toss = async (hull) => {
    const f = await boot(t, hull, [['crate', 0, 80, 20, { x: 170, z: 0 }], ['reaver_pirate', 210, -110]]);
    const [ball, foe] = f.spawned;
    f.at(foe); f.run(0.05);
    f.run(0.05); f.rope(ball); f.run(0.1);
    const mark = f.state.player.hullMark?.targetId === foe.id;
    const line = planHeldThrow(f.state).areas[0].points;
    const drawn = Math.hypot(line.at(-2) - foe.pos.x, line.at(-1) - foe.pos.z);
    f.rope();
    let nearest = Infinity;
    f.run(2, () => { nearest = Math.min(nearest, apart(ball, foe)); });
    return { mark, drawn, nearest, foeHull: foe.hull, foeMax: foe.hullMax };
  };
  const ranger = await toss('ship_ranger'), other = await toss('ship_mule');
  t.diagnostic(JSON.stringify({ ranger, other }));
  assert.ok(ranger.mark && !other.mark);
  assert.ok(ranger.drawn < 45 && other.drawn > 150, 'the dotted path bends to it before he lets go');
  assert.ok(ranger.nearest < 35, 'the throw arrives');
  assert.ok(other.nearest > 120, 'the same throw goes straight past from any other hull');
});

test('in Swarm a whole haul let go by the Ranger goes for the mark', async (t) => {
  const toss = async (hull) => {
    const f = await boot(t, hull, [['crate', 170, -70, 10, { x: 0, z: 120 }], ['wasp_swarmer', 170, 0], ['wasp_swarmer', 170, 32],
      ['wasp_swarmer', 170, 64], ['reaver_pirate', 330, 200]], undefined, { swarm: true });
    const [ball, , , , foe] = f.spawned;
    f.run(SIM_DT); f.rope(ball);
    f.key('BracketRight', true); f.run(SIM_DT); f.key('BracketRight', false);   // or the line winds itself in
    for (let i = 0; i < 150 && f.state.haul.ships.length < 3; i++) f.run(SIM_DT);
    const aboard = f.state.haul.ships.length;
    f.at(foe); f.run(0.05);
    f.rope();
    const flying = f.state.haulFlying?.ships.length, start = apart(ball, foe);
    let nearest = Infinity;
    f.run(2.5, () => { if (ball.alive) nearest = Math.min(nearest, apart(ball, foe)); });
    return { aboard, flying, start, nearest, curved: f.tricks.some(p => p.trick === 'curve') };
  };
  const ranger = await toss('ship_ranger'), other = await toss('ship_kestrel');
  t.diagnostic(JSON.stringify({ ranger, other }));
  assert.ok(ranger.aboard === 3 && ranger.flying === 3, 'three ships fly with the crate');
  assert.ok(ranger.curved && !other.curved);
  assert.ok(ranger.nearest < other.nearest - 60, 'the haul turns for the mark');
});

test('a trick is only its hull\'s, and none of it is saved', async (t) => {
  const f = await boot(t, 'ship_ranger', [['reaver_pirate', 200, 0], ['reaver_pirate', 200, 60]]);
  f.at(f.spawned[0]); f.run(0.1);
  assert.equal(f.state.player.hullMark.targetId, f.spawned[0].id);
  // In a pack the mark does not hop about: the pointer has to be plainly on the next ship.
  const [first, second] = f.spawned, between = (k) => ({ pos: { x: first.pos.x + (second.pos.x - first.pos.x) * k, z: first.pos.z + (second.pos.z - first.pos.z) * k } });
  f.at(between(0.55)); f.run(0.05);
  assert.equal(f.state.player.hullMark.targetId, first.id, 'halfway is not a change of mind');
  f.at(second); f.run(0.05);
  assert.equal(f.state.player.hullMark.targetId, second.id);
  f.at(first); f.run(0.05);
  f.at({ pos: { x: -300, z: 300 } }); f.run(0.5);
  assert.equal(f.state.player.hullMark.targetId, f.spawned[0].id, 'the mark stays when the pointer leaves');
  f.pilot.data.derived = { ...f.pilot.data.derived, signature: null }; f.run(0.05);
  assert.equal(f.state.player.hullMark, null, 'another hull has no mark');

  // The autopilot lets go of the throttle too: that is not the pilot dropping anchor.
  const barge = await boot(t, 'ship_ironback', [], { x: 150, z: 0 });
  barge.key('ShiftLeft', true); barge.run(0.5);
  assert.ok(speed(barge.pilot) > 120, 'boost keeps it moving');
  barge.key('ShiftLeft', false); barge.run(0.6);
  assert.ok(speed(barge.pilot) < 10, 'hands off plants it');
  barge.key('KeyW', true); barge.run(1);
  assert.ok(speed(barge.pilot) > 40, 'and it pulls away as it always did');
});
