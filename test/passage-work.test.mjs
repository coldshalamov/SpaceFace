import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { distXZ } from '../src/core/math.js';
import { BELLHOP } from '../src/data/bellhop.js';
import { LAST_POD } from '../src/data/encounters/1311-eris-last-pod.js';
import { PASSAGE_BY_SECTOR, passagePoint } from '../src/data/flightPassages.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { VAULT_BY_SECTOR } from '../src/data/wreckVaults.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { bindPlants, loadPlants } from '../src/runtime/plantRuntime.js';
import { passageWork, softCut } from '../src/systems/plants/passageWork.js';
import { actions } from '../src/systems/actions.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { factions } from '../src/systems/factions.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { scanner } from '../src/systems/scanner.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { isAttachable } from '../src/systems/tetherAcquisition.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { world } from '../src/systems/world.js';
import { weapons } from '../src/systems/weapons.js';
import { flightDestinationSurface, objectiveMarkerStep, resolveFlightGuidance } from '../src/ui/hud.js';
import { admitReceipt } from '../src/ui/hudAttention.js';
import { resolveMinimapObjective } from '../src/ui/chart/chartMinimap.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';
import { observePassage } from '../src/world/flightPassageRun.js';

const SHOAL = 'sector_nereid_shoal', CUT = 'sector_hyperion_cut', EXPANSE = 'sector_charon_expanse';
const IO = 'sector_io_reach', ERIS = 'sector_eris_margin', PHOEBE = 'sector_phoebe_echo';
const GULF = 'sector_eunomia_gulf', ORCUS = 'sector_orcus_shadow';
const PALLAS = 'sector_pallas_drift';

// Fixed-step, real scanner and Rope, including the native shape of every beam.
// The test pilot gets steering impulses. The loose piece gets none from the test.
async function room(t, id, bindings = {}, spare = false, chase = false, start = -260, hull = NEW_GAME.shipId) {
  const work = Object.create(passageWork);
  const plants = bindPlants([work]);
  const flight = [input, actions, ...(spare || chase ? [flightV3] : []), physics, combat, tetherGameplay, masslineThrow, collisionConsequences,
    masslineImpacts, scanner, plants];
  const sim = createSimulation({ seed: 4242, systems: [...flight, world, factions, ...(id === GULF ? [weapons] : [])], updateOrder: flight });
  const { state, bus, registry } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  const vault = VAULT_BY_SECTOR[id], site = vault && id !== SHOAL ? vault : PASSAGE_BY_SECTOR[id];
  const pos = (x, z, base = site) => sectorLocalToGlobalForSector(passagePoint(base, x, z), id);
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.ui.corridorFirstDocked = true;
  state.settings.gameplay.controlScheme = 'pilot';
  if (chase) Object.assign(state.settings.gameplay, { steeringView: 'racing', steeringViewChosen: true });
  state.settings.controls.bindings = bindings;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = id;
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const ship = sim.spawn(makeShipEntitySpec(hull, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free', pos: pos(0, start),
    rot: spare ? site.rot - Math.PI / 2 : chase ? site.rot + Math.PI / 2 : 0,
    fittings: fittingsFromDefaultModules(hull, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = ship.id;
  materializePassage(owner, SECTORS.find(s => s.id === id), active);
  bus.flush();
  let load = state.entityList.find(e => e.data?.oneOffId === site.id + '_load');
  if (spare) {
    // A later visit, with the one-off no longer available. A nearby loose
    // hulk can do the work. The pilot faces the pump with the hulk astern.
    sim.helpers.removeEntity(load.id);
    load = sim.spawn({ type: 'wreck', pos: pos(0, -178), vel: { x: 0, z: 0 },
      mass: 32, radius: 10, hull: 200, hullMax: 200, physicsBody: { shape: 'capsule', mass: 32 },
      data: { persistenceOwner: 'aftermathWrecks' } });
  }
  const ring = () => state.entityList.find(e => e.alive && e.data?.passageShift);
  const messages = [], rep = [], logs = [], flings = [], finishes = [];
  bus.on('toast', e => {
    messages.push(e.text);
    if (e.kind === 'stunt' && /\d+\.\d+s/.test(e.text)) {
      finishes.push({ ...e, combat:admitReceipt({ ...e, state, combat:true }).admit });
    }
  });
  bus.on('faction:repDelta', e => rep.push(e));
  bus.on('comms:log', e => logs.push(e));
  bus.on('massline:throw', e => flings.push(e));
  assert.equal(await registry.get('physics').prepareBackend(state, {}), true);
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  function tap(code) {
    const point = { ...load.pos, active: true, screenX: 960, screenY: 320 };
    send({ type: 'pointermove', clientX: 960, clientY: 320 });
    send({ type: 'cursorProjection', ...load.pos, tetherPointer: point });
    sim.step();
    send(flightKeyDownDescriptor(state, { code }, () => point));
    sim.step();
    send(flightKeyUpDescriptor({ code }));
    sim.step();
  }
  const pulse = () => tap(bindings.scanPulse?.[0] || 'KeyC');
  const rope = () => tap(bindings.tether?.[0] || 'KeyF');
  function local(body) {
    const center = pos(0, 0), x = body.pos.x - center.x, z = body.pos.z - center.z;
    return [x * site.cos + z * site.sin, z * site.cos - x * site.sin,
      Math.hypot(body.vel?.x || 0, body.vel?.z || 0)].map(n => Math.round(n));
  }
  function status() {
    return JSON.stringify({ ship: local(ship), load: local(load), ring: ring() && local(ring()),
      held: state.player.tether?.active, now: Math.round(state.simTime), msg: messages.at(-1)?.slice(-42) });
  }
  function steer(destination, speed = 92) {
    const dx = destination.x - ship.pos.x, dz = destination.z - ship.pos.z;
    const gain = Math.min(2.6, speed / Math.max(1, Math.hypot(dx, dz)));
    const x = dx * gain - ship.vel.x, z = dz * gain - ship.vel.z;
    const correction = ship.mass * Math.min(0.32, 3.8 / Math.max(0.01, Math.hypot(x, z)));
    sim.helpers.combatPhysics.applyImpulse({ entityId: ship.id, impulse: { x: x * correction, z: z * correction } });
    sim.step();
  }
  function go(destination, radius = 10, speed = 92) {
    for (let i = 0; i < 1300 && distXZ(ship.pos, destination) > radius; i++) steer(destination, speed);
    assert.ok(distXZ(ship.pos, destination) <= radius, 'go ' + local({ pos: destination }) + ' ' + status());
  }
  sim.runTicks(15);
  assert.equal(ring(), undefined);
  assert.ok(messages.at(-1)?.includes('pulse ' + (bindings.scanPulse?.[0]?.slice(3) || 'C') + ' here'));
  return { sim, state, ship, site, load, ring, messages, finishes, rep, logs, flings, pulse, rope, pos, vault, go, steer, status, send, local };
}

test('only the Adventure door registers the jobs, once even in a combined simulation', async () => {
  for (const [door, count] of [['flight', 1], ['swarm', 0], [null, 1]]) {
    const { children } = await loadPlants(door);
    assert.equal(children.filter(c => c === passageWork).length, count);
  }
});

test('Thread the Jaw weighs the hopper at the exit, leaves it on the Line and gives back the course', async t => {
  const { sim, state, site, load, ring, rep, pulse, rope, pos, go, status, send, messages, local, finishes } =
    await room(t, PALLAS, { tether: ['KeyJ'], reelIn: ['KeyK'] });
  const original = state.nav.waypoint = { kind: 'zone', label: site.name, pos: pos(0, -260) };
  pulse();
  sim.runTicks(18);
  const goal = () => resolveFlightGuidance(state).waypoint;
  assert.equal(goal().presentationEntityId, load.id, status());
  assert.match(goal().reason, /J latch Lapidary hopper/);
  assert.equal(rep.length, 0, 'ship alone at the threshold');
  const path = [[90,-135],[122,-90],[128,128],[-118,130],[-124,2],[-88,6]];
  for (const [x, z] of path) go(pos(x, z), 9, 64);
  rope();
  sim.runTicks(12);
  assert.equal(state.player.tether.targetId, load.id, status());
  assert.equal(goal().presentationEntityId, ring().id, status());
  assert.match(goal().reason, /Tow freight.*60 m\/s/);
  assert.ok(messages.some(m => m.includes('K reel in')), status());
  send(flightKeyDownDescriptor(state, { code:'KeyK' }));
  sim.runTicks(105);
  send(flightKeyUpDescriptor({ code:'KeyK' }));
  for (const [x, z] of path.slice(0,-1).reverse()) go(pos(x, z), 10, 40);
  assert.equal(rep.length, 0, status());
  go(pos(0, -300), 10, 40);
  assert.equal(ring(), undefined, status());
  assert.equal(rep.length, 1);
  assert.equal(rep[0].factionId, 'faction_mts');
  assert.ok(state.story.flags.vault_pallas_drift_shift_best_ms > 0);
  const seconds = (state.story.flags.vault_pallas_drift_shift_best_ms / 1000).toFixed(2);
  assert.ok(finishes.some(r => r.text === 'Weighed ' + seconds + 's best' && r.combat));
  assert.ok(local(load)[1] < -185);
  assert.ok(!messages.some(m => /Conveyor turning|Chute open/.test(m)), 'surface tow leaves the conveyor alone');
  assert.ok(load.alive && load.data.salvagePool.cmdty_gem_emerald === 1);
  assert.ok(state.player.tether.active && state.player.tether.targetId === load.id);
  assert.equal(goal(), original);
});

async function openQuarry(t, hull) {
  const { sim, state, ship, site, load, ring, rep, pulse, rope, status, send, messages, local } =
    await room(t, PALLAS, { reelIn: ['KeyK'] }, false, true, -298, hull);
  const arm = state.world.dressing.rows.find(row => row.data.worldRecordId === site.id + '/structure/' + site.swingArm);
  const held = new Set();
  function key(code, down) {
    if (held.has(code) === down) return;
    if (down) held.add(code);
    else held.delete(code);
    send(down ? flightKeyDownDescriptor(state, { code }) : flightKeyUpDescriptor({ code }));
  }
  function advance(ticks) {
    for (let i = 0; i < ticks; i++) {
      sim.step();
      if (!(state.tick % 2)) observePassage(state, sim.bus);
    }
  }
  pulse();
  key('KeyW', true);
  for (let i = 0; i < 400; i++) {
    const [, z, v] = local(ship);
    if (z >= site.load[2] - v * v / 240 - 10) break;
    advance(1);
  }
  key('KeyW', false);
  key('KeyX', true);
  for (let i = 0; i < 100 && local(ship)[2] > 1; i++) advance(1);
  assert.ok(ship.pos.y < -35, status());
  rope();
  advance(10);
  const stop = hull === 'ship_ironback' ? 36 : 32;
  assert.ok(messages.some(m => m.includes('K reel to ' + stop)), status());
  assert.equal(arm.rot, site.rot);
  key('KeyK', true);
  advance(hull === 'ship_ironback' ? 48 : 36);
  key('KeyK', false);
  assert.ok(arm.rot < site.rot && arm.rot > site.rot - Math.PI / 2, status());
  assert.equal(rep.length, 0, 'opening the arm is not the delivery');
  advance(105);
  assert.ok(ring().data.vaultHint.includes('Chute open'), status());
  assert.equal(arm.rot, site.rot - Math.PI / 2);
  return { state, site, ship, load, rep, status, local, key, advance, ring, messages };
}

test('the Ironback can open the quarry at full draw without grinding the hopper against its hull',
  async t => { await openQuarry(t, 'ship_ironback'); });

test('a fast quarry exit gives the pilot time to brake before the hopper crosses the scale', async t => {
  const { state, site, ship, load, rep, status, local, key, advance, ring, messages } = await openQuarry(t, NEW_GAME.shipId);
  let cue;
  for (let i = 0; i < 800 && !rep.length; i++) {
    const [x, z, speed] = local(ship);
    const drift = ship.vel.x * site.cos + ship.vel.z * site.sin;
    const raw = site.rot + Math.atan2(-Math.min(100, Math.max(20, z + 269)), -x - drift * .57)
      - ship.rot - ship.angVel * .14;
    const turn = Math.atan2(Math.sin(raw), Math.cos(raw));
    if (!cue && ring().data.vaultHint.includes('X brake')) {
      cue = state.tick;
      assert.ok(local(load)[1] > -188, status());
      assert.match(resolveFlightGuidance(state).waypoint.reason, /X brake/);
    }
    const heard = cue && state.tick >= cue + 20;
    key('ArrowRight', turn > .054);
    key('ArrowLeft', turn < -.054);
    key('KeyW', Math.abs(turn) < .6 && (!heard || speed < 42));
    key('KeyX', Math.abs(turn) > .6 || (heard && speed > 48));
    advance(1);
  }
  assert.ok(cue && state.tick >= cue + 20, status());
  assert.equal(rep.length, 1, status() + messages.slice(-4));
  assert.equal(state.player.tether.targetId, load.id);
  assert.equal(ship.shield, ship.shieldMax);
});

test('Lockjaw pit winch swings the live conveyor for a Chase extraction only after the pilot reels in', async t => {
  const { state, site, ship, load, rep, status, local, key, advance } = await openQuarry(t, NEW_GAME.shipId);
  // Turn under brake. Follow the blue lights, allowing for lateral drift from the hopper.
  for (let i = 0; i < 980 && !rep.length; i++) {
    const [x, z, speed] = local(ship);
    const drift = ship.vel.x * site.cos + ship.vel.z * site.sin;
    const dx = (z < -157 ? 0 : -10) - x - drift * .75;
    const dz = -Math.min(72, Math.max(18, z + (z < -157 ? 287 : 104)));
    const raw = site.rot + Math.atan2(dz, dx) - ship.rot - ship.angVel * .14;
    const turn = Math.atan2(Math.sin(raw), Math.cos(raw));
    const brake = speed > 52 || Math.abs(turn) > .62;
    key('ArrowRight', turn > .054);
    key('ArrowLeft', turn < -.054);
    key('KeyW', speed < 49 && !brake);
    key('KeyX', brake);
    advance(1);
  }
  assert.equal(rep.length, 1, status());
  assert.ok(local(load)[1] < -185 && state.player.tether.targetId === load.id, status());
  assert.equal(ship.shield, ship.shieldMax);
});

test('a spare already beside the Lockjaw scale has never come out of the quarry', async t => {
  const { sim, state, ring, rep, load, pulse, rope, status } = await room(t, PALLAS, {}, true);
  pulse();
  rope();
  sim.runTicks(50);
  assert.equal(state.player.tether.targetId, load.id, status());
  assert.match(resolveFlightGuidance(state).waypoint.reason, /Bring a loose/);
  assert.ok(ring());
  assert.equal(rep.length, 0);
  assert.equal(state.story.flags.vault_pallas_drift_shift_best_ms, undefined);
});

test('Second Wind hears the low intake and high lip from the helm using W then S', async t => {
  const { sim, ship, state, status, ring, rep, pulse, send, local } =
    await room(t, 'sector_veil_nebula', {}, false, true, -298);
  const contacts = [];
  sim.bus.on('physics:impact', e => {
    if (e.aId === ship.id || e.bId === ship.id) contacts.push(e.tick);
  });
  pulse();
  assert.match(resolveFlightGuidance(state).waypoint.reason, /pull up/);
  send(flightKeyDownDescriptor(state, { code: 'KeyW' }));
  for (let i = 0; i < 200 && local(ship)[1] < -182; i++) sim.step();
  send(flightKeyUpDescriptor({ code: 'KeyW' }));
  assert.ok(ship.pos.y < -42);
  send(flightKeyDownDescriptor(state, { code: 'KeyS' }));
  for (let i = 0; i < 110 && local(ship)[1] < -102; i++) sim.step();
  assert.match(resolveFlightGuidance(state).waypoint.reason, /Climb above/);
  assert.equal(rep.length, 0);
  for (let i = 0; i < 240 && local(ship)[1] < 184; i++) sim.step();
  send(flightKeyUpDescriptor({ code: 'KeyS' }));
  assert.ok(ship.pos.y > 36, status());
  assert.deepEqual(contacts, []);
  assert.ok(state.story.flags.vault_veil_nebula_rise_best_ms > 0, status());
  assert.equal(state.story.flags.vault_veil_nebula_weave_best_ms, undefined);
  assert.equal(rep.length, 1);
  assert.equal(ring(), undefined);
});

test('Second Wind has an independent level record through the two alternating gaps', async t => {
  const { state, status, go, pos, ring, ship, pulse, rep } = await room(t, 'sector_veil_nebula');
  pulse();
  assert.match(resolveFlightGuidance(state).waypoint.reason, /near gold/);
  for (const a of [[91,-230], [110,-158], [90,-95]]) go(pos(...a));
  assert.match(resolveFlightGuidance(state).waypoint.reason, /far gold/);
  for (const a of [[-86,27], [-107,107], [-97,177]]) go(pos(...a));
  assert.equal(ship.pos.y, 0);
  assert.equal(ring(), undefined, status());
  assert.equal(rep.length, 1);
  assert.ok(state.story.flags.vault_veil_nebula_weave_best_ms > 0);
  assert.equal(state.story.flags.vault_veil_nebula_rise_best_ms, undefined);
});

test('the pilot can pull up after the intake and finish through the far gap in overhead', async t => {
  const { sim, state, ship, status, ring, send, pulse, local, go, pos } =
    await room(t, 'sector_veil_nebula', {}, false, true, -298);
  pulse();
  const hits = [];
  sim.bus.on('physics:impact', e => { if (e.aId === ship.id || e.bId === ship.id) hits.push(e.tick); });
  send(flightKeyDownDescriptor(state, { code:'KeyW' }));
  for (let i = 0; i < 220 && local(ship)[1] < -202; i++) sim.step();
  send(flightKeyUpDescriptor({ code:'KeyW' }));
  send(flightKeyDownDescriptor(state, { code:'KeyS' }));
  for (let i = 0; i < 200 && ship.pos.y < -17; i++) sim.step();
  send(flightKeyUpDescriptor({ code:'KeyS' }));
  assert.match(ring().data.vaultHint, /Climb/);
  const beacon = ring().id;
  state.settings.gameplay.steeringView = 'overhead';
  send(flightKeyDownDescriptor(state, { code:'KeyX' }));
  sim.runTicks(96);
  send(flightKeyUpDescriptor({ code:'KeyX' }));
  assert.equal(ring().id, beacon, 'the same shift follows the change of view');
  assert.match(resolveFlightGuidance(state).waypoint.reason, /far gold/);
  for (const a of [[-98,40], [-107,112], [-91,161]]) go(pos(...a));
  assert.deepEqual(hits, [], status());
  assert.equal(ring(), undefined, status());
  assert.ok(state.story.flags.vault_veil_nebula_mixed_best_ms > 0);
  assert.equal(state.story.flags.vault_veil_nebula_rise_best_ms, undefined);
  assert.equal(state.story.flags.vault_veil_nebula_weave_best_ms, undefined);
});

test('passing outside the broken ship earns neither gate nor standing', async t => {
  const { state, go, pos, ring, pulse, rep, messages } = await room(t, 'sector_veil_nebula');
  pulse();
  go(pos(248,-255));
  go(pos(248,-91));
  assert.equal(ring(), undefined);
  assert.match(messages.at(-1), /Missed the opening/);
  assert.equal(rep.length, 0);
  assert.ok(!Object.keys(state.story.flags).some(k => k.startsWith('vault_veil_nebula_')));
});

test('Afterimage needs a real patch of light, then two seconds in the shadow of the spar', async t => {
  const { sim, state, ship, ring, rep, pulse, pos, go, steer, status } = await room(t, ORCUS);
  pulse();
  assert.match(resolveFlightGuidance(state).waypoint.reason, /dive under/);
  // A pilot at the threshold cannot expose the plate from outside.
  for (let i = 0; i < 135; i++) steer(pos(0, -250));
  assert.match(ring().data.vaultHint, /dive under/);
  for (const [x, z] of [[-50,-158],[-119,-120],[-129,-18]]) go(pos(x, z));
  assert.match(ring().data.vaultHint, /Hide/, status());
  for (const [x, z] of [[-127,56],[5,54],[6,0]]) go(pos(x, z));
  assert.match(ring().data.vaultHint, /shadow/, status());
  assert.equal(rep.length, 0);
  for (let i = 0; i < 153; i++) steer(pos(6, 0));
  assert.equal(ring(), undefined, status());
  assert.equal(rep.length, 1);
  assert.ok(state.story.flags.vault_orcus_shadow_shift_best_ms > 2000);
  assert.ok(ship.alive);
  sim.runTicks(30);
  assert.equal(rep.length, 1);
});

test('Return to Sender hears the player’s two real rounds in order and lets the pilot keep the safe', async t => {
  const { sim, state, ship, load, ring, rep, logs, pulse, pos, go, status } = await room(t, GULF);
  const gun = sim.registry.get('weapons'), def = WEAPON_BY_ID.get('wpn_pulse_laser_s');
  const shoot = (owner, target) => {
    const dir = Math.atan2(target.z - owner.pos.z, target.x - owner.pos.x);
    gun._spawnProjectile(owner, { defId: def.id }, def, dir, null, false, state, { muzzle: owner.pos });
    sim.runTicks(42);
  };
  pulse();
  const first = { ...ring().pos };
  sim.bus.emit('projectile:hit', { ownerId: ship.id, targetId: ring().id, tick: state.tick });
  const other = sim.spawn(makeShipEntitySpec('ship_kestrel', { team:1, pos:pos(124,-245) }));
  shoot(other, first);
  assert.deepEqual({ ...ring().pos }, first);
  assert.match(resolveFlightGuidance(state).waypoint.reason, /near drum/);
  shoot(ship, first);
  assert.match(ring().data.vaultHint, /far drum/, status());
  const last = { ...ring().pos };
  shoot(ship, last);
  assert.equal(rep.length, 0, 'the diagonal arms mask the far drum');
  for (const [x, z] of [[0,-170],[60,-120],[94,-89],[88,-43],[5,-19],[-40,58]]) go(pos(x, z));
  shoot(ship, last);
  assert.equal(ring(), undefined, status());
  assert.equal(rep.length, 1);
  assert.match(logs[0].text, /Ledger/);
  assert.ok(load.alive && load.data.salvagePool.cmdty_luxury_goods === 4);
});

test('Nereid crosses the vault at deck height, then pursues a live echo and returns to the Quay', async t => {
  const { sim, state, ship, site, ring, rep, logs, pulse, pos, vault, go, steer, status } = await room(t, SHOAL);
  const original = state.nav.waypoint = { kind: 'zone', label: site.name, pos: pos(0, -260) };
  pulse();
  assert.ok(ring(), status());
  assert.equal(isAttachable(ring(), ship.id, state), false, 'the gold light cannot steal a latch');
  const view = resolveFlightGuidance(state);
  assert.equal(view.goal.pos.x, ring().pos.x);
  assert.equal(view.waypoint.presentationEntityId, ring().id);
  assert.equal(view.waypoint.targetEntityId, undefined);
  assert.equal(objectiveMarkerStep(state, view.waypoint.label), 'Night Dispatch');
  assert.equal(resolveMinimapObjective(state, null, view).waypointPos.x, ring().pos.x);
  assert.match(flightDestinationSurface(state, view.command).line, /C pulse inside gold/);
  const first = { ...ring().pos };
  sim.runTicks(483);
  pulse();
  assert.deepEqual({ ...ring().pos }, first, 'even another scan from the starting point cannot supply a second bearing');
  for (const [x, z] of [[0,-260],[-88,-118],[-105,-70],[-48,-28],[15,23],[90,34],[107,86],[98,124]]) {
    go(pos(x, z, vault));
  }
  assert.ok(distXZ(ship.pos, ring().pos) < 84, status());
  pulse();
  const echo = { ...ring().pos };
  assert.ok(distXZ(echo, first) > 200, status());
  assert.equal(resolveFlightGuidance(state).goal.pos.x, echo.x);
  go(pos(59, 261, vault));
  for (let i = 0; i < 620; i++) steer(ring().pos);
  assert.ok(distXZ(echo, ring().pos) > 100, status());
  assert.ok(distXZ(ship.pos, ring().pos) < 84, status());
  pulse();
  assert.equal(ring(), undefined, status());
  assert.equal(state.nav.waypoint, original);
  assert.equal(resolveFlightGuidance(state).waypoint, original);
  assert.equal(rep.length, 1);
  assert.equal(logs.length, 1);
  assert.ok(state.factions.faction_free.rep > 0);
  const firstTime = state.story.flags.passage_nereid_shoal_shift_best_ms;
  assert.ok(firstTime > 16000);
  go(pos(30, 340));
  go(pos(0, 241));
  for (const [x, z] of [[75,202],[141,143],[152,-48],[0,-105],[0,-260]]) go(pos(x, z));
  // Start from the other entrance on the return flight, using the Quay's
  // upper path. Another completed case may beat the time, never farm standing.
  go(pos(0, -260, vault));
  pulse();
  assert.ok(distXZ(ring().pos, pos(0, 235)) < 1, status());
  go(pos(0, -260));
  for (const [x, z] of [...site.flank, [0, 241]]) go(pos(x, z));
  pulse();
  go(pos(-26, 325));
  for (let i = 0; i < 620; i++) steer(ring().pos);
  pulse();
  assert.equal(ring(), undefined, status());
  assert.equal(rep.length, 1);
  assert.equal(logs.length, 1);
  assert.ok(state.story.flags.passage_nereid_shoal_shift_best_ms <= firstTime);
});

test('Hyperion requires an actual free-flight impact run by the flung bucket', async t => {
  const { sim, state, load, ring, rep, flings, messages, pulse, rope, pos, go, steer, status } =
    await room(t, CUT, { scanPulse: ['KeyJ'], tether: ['KeyK'] });
  pulse();
  assert.ok(ring(), status());
  const goal = { ...ring().pos };
  sim.runTicks(15);
  const pickup = resolveFlightGuidance(state);
  assert.equal(pickup.waypoint.presentationEntityId, load.id, status());
  assert.match(pickup.waypoint.reason, /K latch Auger bucket/);
  for (const [x, z] of [[117,-98],[162,-28],[162,143],[104,211],[-74,171],[-102,120]]) go(pos(x, z));
  rope();
  assert.equal(state.player.tether?.targetId, load.id, status());
  go(pos(-114, 200), 15, 55);
  assert.equal(resolveFlightGuidance(state).waypoint.presentationEntityId, ring().id);
  go(pos(-328, 219), 15, 65);
  assert.ok(messages.some(m => m.includes('K latch the Auger bucket')), status());
  assert.ok(messages.some(m => m.includes('K release toward gold')), status());
  const aim = pos(-365, -153);
  for (let i = 0; i < 420 && distXZ(load.pos, ring().pos) > 176; i++) steer(aim, 76);
  assert.equal(rep.length, 0);
  assert.ok(distXZ(load.pos, goal) > 100);
  rope();
  assert.equal(flings.at(-1)?.payloadId, load.id, status());
  for (let i = 0; i < 250 && !rep.length; i++) steer(aim, 60);
  assert.equal(rep.length, 1, status());
  assert.equal(ring(), undefined);
  assert.equal(load.alive, true);
  assert.equal(load.data.salvagePool.cmdty_ore_titanium, 2);
  assert.ok(state.factions.faction_dmc.rep > 0);
  go(pos(-250,-260));
  go(pos(0,-260));
  assert.ok(distXZ(load.pos, goal) <= 84, status());
  assert.ok(Math.hypot(load.vel.x, load.vel.z) < 2, status());
  pulse();
  assert.ok(ring(), status());
  sim.bus.emit('massline:throw', flings[0]);
  sim.runTicks(24);
  assert.equal(rep.length, 1);
  assert.ok(ring(), status());
});

test('Charon weighs the load at the intake, holds for two seconds and leaves the arm recoverable', async t => {
  const { sim, state, load, ring, rep, pulse, rope, pos, go, steer, status } = await room(t, EXPANSE);
  pulse();
  assert.ok(ring(), status());
  const goal = { ...ring().pos };
  let pressureAt;
  sim.bus.on('toast', e => { if (e.text?.includes('Pressure rising')) pressureAt = state.simTime; });
  go(pos(32, -104));
  rope();
  assert.equal(state.player.tether?.targetId, load.id, status());
  go(pos(-12, -230), 16, 34);
  go(pos(-42, -448), 15, 28);
  assert.equal(rep.length, 0);
  for (let i = 0; i < 700 && !rep.length; i++) steer(pos(-36, -448), 6);
  assert.equal(rep.length, 1, status());
  assert.ok(state.simTime - pressureAt >= 2);
  assert.equal(ring(), undefined);
  assert.ok(distXZ(load.pos, goal) <= 84);
  assert.ok(Math.hypot(load.vel.x, load.vel.z) <= 8);
  assert.equal(load.data.salvagePool.cmdty_ore_copper, 4);
  go(pos(0,-260), 16, 37);
  pulse();
  assert.ok(ring(), status());
});

test('a borrowed pulse, autopilot approach and mission-pinned arm cannot advance a shift', async t => {
  const { sim, state, ship, load, ring, pulse, rope, go, pos, messages, status } = await room(t, EXPANSE);
  sim.bus.emit('scan:pulse', { source: 'player-scanner', scannerId: ship.id, scannerGeneration: ship.occupantGeneration,
    seq: 1, simTime: state.simTime, pos: { ...ship.pos } });
  assert.equal(ring(), undefined);
  state.nav.autopilot.active = true;
  pulse();
  assert.equal(ring(), undefined);
  state.nav.autopilot.active = false;
  sim.runTicks(500);
  load.data.missionPinned = true;
  pulse();
  assert.ok(ring(), status());
  go(pos(32, -104));
  rope();
  sim.runTicks(20);
  assert.ok(messages.some(m => m.includes('bring a loose 15–94 t wreck')));
  assert.ok(!messages.some(m => /irrigation arm|tow into gold/.test(m)));
  sim.bus.emit('sector:exit', { sectorId: EXPANSE });
  assert.equal(ring(), undefined);
  assert.equal(state.story.flags?.passage_charon_expanse_shift_best_ms, undefined);
});

test('Charon after salvage, using only the stock C, F, W and X controls with a loose hulk', async t => {
  const { sim, state, ship, load, ring, rep, pulse, rope, messages, send, status } = await room(t, EXPANSE, {}, true);
  pulse();
  sim.runTicks(15);
  assert.ok(messages.some(m => m.includes('bring a loose 15–94 t wreck')), status());
  const goal = { ...ring().pos };
  rope();
  sim.runTicks(18);
  assert.equal(state.player.tether?.targetId, load.id, status());
  assert.ok(messages.some(m => m.includes('X brake')), status());
  const key = (code, held) => send(held ? flightKeyDownDescriptor(state, { code }) : flightKeyUpDescriptor({ code }));
  let throttle = false;
  for (let i = 0; i < 1200 && distXZ(ship.pos, goal) > 54; i++) {
    const forward = Math.hypot(ship.vel.x, ship.vel.z) < 27;
    if (forward !== throttle) { throttle = forward; key('KeyW', forward); }
    sim.step();
  }
  key('KeyW', false);
  key('KeyX', true);
  sim.runTicks(240);
  key('KeyX', false);
  assert.equal(rep.length, 1, status());
  assert.ok(load.alive && distXZ(load.pos, goal) < 84);
  assert.equal(state.player.tether.targetId, load.id);
});

test('Soft Cut teaches exactly the clean load of the real Last Pod', () => {
  const limit = LAST_POD.cleanCutMaxImpulse;
  for (const i of [limit - 1, limit, -limit, 0]) assert.ok(softCut(i));
  for (const i of [null, undefined, NaN, limit + 1, -limit - 1]) assert.ok(!softCut(i));
});

test('Eris brings the real freight pod past the baffle and practices a deliberate cut without story credit', async t => {
  const { sim, state, site, load, ring, rep, logs, pulse, rope, pos, go, steer, status, messages } = await room(t, ERIS);
  pulse();
  const goal = { ...ring().pos };
  for (const [x, z] of [...site.flank, [-35, 77]]) go(pos(x, z));
  rope();
  assert.equal(state.player.tether?.targetId, load.id, status());
  assert.equal(load.mass, 55);
  go(pos(16, 132), 10, 34);
  for (let i = 0; i < 900 && !(distXZ(load.pos, goal) < 77 && messages.at(-1)?.includes('cut now')); i++) {
    steer(pos(60, 267), 29);
  }
  assert.ok(distXZ(load.pos, goal) <= 84, status());
  const broken = [];
  sim.bus.on('tether:broken', e => broken.push(e));
  const a = state.combat.attachments.byId[state.player.tether.attachmentId];
  sim.bus.emit('tether:broken', { ...a, actorId: a.ownerId, attachmentId: a.id, reason: 'tether_cut', impulse: 0 });
  assert.ok(ring(), 'a pretend cut on a live line cannot qualify');
  assert.ok(messages.some(m => m.includes('cut now')), status());
  rope();
  assert.equal(broken.at(-1)?.reason, 'tether_cut', status());
  assert.ok(Math.abs(broken.at(-1).impulse) <= 900, status());
  assert.equal(ring(), undefined, status());
  assert.ok(state.story.flags.passage_eris_margin_shift_best_ms > 0);
  assert.deepEqual([rep, logs], [[], []]);
  for (const k of [LAST_POD.flagBells, LAST_POD.flagChair, LAST_POD.flagBarSilentUntil]) assert.equal(state.story.flags[k], undefined);
});

async function hitDrum(t, thrown) {
  const { sim, state, site, load, ring, rep, logs, pulse, rope, pos, go, steer, status, local, finishes, send, messages } = await room(t, PHOEBE);
  const tones = [], hits = [];
  sim.bus.on('audio:cue', e => { if (e.id === 'sfx_discovery_plate_note') tones.push(e); });
  sim.bus.on('physics:impact', e => {
    if (e.aId === load.id || e.bId === load.id) hits.push([local(load), Math.round(e.impulse)]);
  });
  pulse();
  for (const [x, z] of [...site.flank, [36,115]]) go(pos(x, z));
  rope();
  assert.equal(state.player.tether?.targetId, load.id, status());
  assert.equal(load.mass, 24);
  const aim = pos(-248, 120);
  for (let i = 0; i < 400 && local(load)[0] > -45; i++) steer(aim, 64);
  assert.ok(ring(), status());
  const drum = state.world.dressing.rows.find(row => row.data.worldRecordId === site.id + '/structure/4');
  const contact = { contactAdmitted: true, backend: 'rapier-dynamic', tick: state.tick, impulse: 44,
    aId: load.id, aGeneration: load.occupantGeneration, bId: drum.id };
  sim.bus.emit('physics:impact', contact);
  assert.equal(tones.length, 0, 'a remote pulse cannot hit a physical drum');
  if (thrown) rope();
  const turn = thrown ? pos(-120, 17) : pos(-154, 75);
  for (let i = 0; i < 275 && ring(); i++) steer(turn, 90);
  assert.ok(!ring(), status() + JSON.stringify(hits.slice(-3)));
  assert.equal(tones.length, 1);
  assert.equal(!!state.player.tether.active, !thrown);
  assert.ok(state.story.flags.passage_phoebe_echo_shift_best_ms > 0);
  assert.ok(finishes.some(r => /^Drums 1\/5 /.test(r.text) && r.combat));
  const mask = state.story.flags.passage_phoebe_echo_drums;
  assert.ok(mask > 0 && (mask & (mask - 1)) === 0);
  if (!thrown) {
    const best = state.story.flags.passage_phoebe_echo_shift_best_ms;
    assert.ok(messages.some(m => m.includes('Keep swinging')));
    send(flightKeyDownDescriptor(state, { code: 'BracketLeft' }));
    sim.runTicks(90);
    send(flightKeyUpDescriptor({ code: 'BracketLeft' }));
    // Double back over the same drum, then sweep the next face on one line.
    for (const [x, z] of [[-149,102],[-143,120],[-119,148],[-149,111],[-176,63],[-179,-45]]) {
      go(pos(x, z), 10, 56);
    }
    assert.equal(state.player.tether.targetId, load.id, status());
    assert.ok(!ring(), status());
    assert.equal(new Set(tones.map(tone => tone.rate)).size, 2, status());
    assert.equal(state.story.flags.passage_phoebe_echo_drums.toString(2).split('1').length - 1, 2);
    assert.ok(messages.includes('Drums 2/5'));
    assert.equal(finishes.length, 1, 'only the first drum closed a timed run');
    assert.equal(state.story.flags.passage_phoebe_echo_shift_best_ms, best);
  }
  for (const k of [BELLHOP.progressFlag, BELLHOP.sungFlag, BELLHOP.paidFlag]) assert.equal(state.story.flags[k], undefined);
  assert.deepEqual([rep, logs], [[], []]);
  assert.ok(!state.encounterDirector?.stats?.livedSeen?.scene_struck_bell);
}

test('a thrown crystal hitting a drum sounds once and leaves CB-9 alone', t => hitDrum(t, true));
test('a held crystal can play different drums after the first finish without losing the Line', t => hitDrum(t, false));

test('Ward Nine makes a quiet deck-height slalom possible without alarms', async t => {
  const { sim, state, site, ring, rep, logs, pulse, pos, go, status, messages } =
    await room(t, IO, { forward: ['KeyJ'], boost: ['KeyK'] });
  state.nav.waypoint = { kind: 'zone', label: site.name, pos: pos(0, -260) };
  const alarms = [];
  sim.bus.on('audio:cue', e => { if (e.id === 'warning') alarms.push(e); });
  pulse();
  assert.equal(resolveFlightGuidance(state).waypoint.presentationEntityId, ring().id);
  for (const [x, z] of [[92,-157],[102,-105],[92,-63]]) go(pos(x, z), 9, 65);
  assert.ok(messages.some(m => m.includes('J dive 1s before K boost')), status());
  assert.match(resolveFlightGuidance(state).waypoint.reason, /Deck 2\/3 · below 150/);
  for (const [x, z] of [[-100,-55],[-100,52],[98,54],[100,165],[-41,170]]) go(pos(x, z), 9, 65);
  assert.ok(!ring(), status());
  assert.ok(state.story.flags.vault_io_reach_quiet_best_ms > 0);
  assert.equal(state.story.flags.vault_io_reach_loud_best_ms, undefined);
  assert.deepEqual([rep, logs, alarms], [[], [], []]);
});

async function wardDive(t, start, delay) {
  const { sim, state, ship, site, ring, rep, logs, pulse, pos, status, send, local } = await room(t, IO, {}, false, true, start);
  const alarms = [], speeds = [], depths = [], contacts = [], loud = delay != null;
  sim.bus.on('audio:cue', e => { if (e.id === 'warning') alarms.push(e); });
  sim.bus.on('physics:impact', e => {
    if (e.aId === ship.id || e.bId === ship.id) contacts.push([local(ship), Math.round(ship.pos.y), Math.round(e.impulse)]);
  });
  pulse();
  send(flightKeyDownDescriptor(state, { code: 'KeyW' }));
  const center = pos(0, 0), gates = [-110, 0, 108];
  for (let i = 0; i < 460; i++) {
    if (i === delay) send(flightKeyDownDescriptor(state, { code: 'ShiftLeft' }));
    sim.step();
    const z = (ship.pos.z - center.z) * site.cos - (ship.pos.x - center.x) * site.sin;
    if (z >= gates[speeds.length]) {
      speeds.push(Math.round(Math.hypot(ship.vel.x, ship.vel.z)));
      depths.push(Math.round(ship.pos.y));
    }
    if (z >= 245) break;
  }
  for (const code of ['KeyW', 'ShiftLeft']) send(flightKeyUpDescriptor({ code }));
  const report = JSON.stringify({ speeds, depths, contacts: contacts.slice(0, 2), alarms: alarms.length }) + status();
  t.diagnostic(report);
  assert.ok(speeds.length === 3 && speeds.every(s => loud ? s >= 150 : s < 150), report);
  assert.ok(depths.every(d => d < -25), report);
  assert.equal(alarms.length, loud ? 3 : 0, report);
  assert.ok(!ring(), report);
  assert.ok(state.story.flags[`vault_io_reach_${loud ? 'loud' : 'quiet'}_best_ms`] > 0);
  assert.equal(state.story.flags[`vault_io_reach_${loud ? 'quiet' : 'loud'}_best_ms`], undefined);
  assert.equal(contacts.length, 0, report);
  assert.deepEqual([rep, logs], [[], []]);
}

test('the starter Kestrel clears Ward Nine quietly with W alone from the chart handoff',
  t => wardDive(t, -298, null));
test('give the starter Kestrel one second to dive, then boost to wake all three decks',
  t => wardDive(t, -298, 60));
test('the loud dive still works from the white threshold on a shorter lead',
  t => wardDive(t, -260, 45));

test('a quiet first deck and loud second deck give feedback without credit for either route', async t => {
  const { sim, state, ship, site, ring, pulse, pos, status, send, messages } = await room(t, IO, {}, false, true, -298);
  pulse();
  send(flightKeyDownDescriptor(state, { code: 'KeyW' }));
  const center = pos(0, 0);
  const z = () => (ship.pos.z - center.z) * site.cos - (ship.pos.x - center.x) * site.sin;
  for (let i = 0; i < 320 && z() < -88; i++) sim.step();
  assert.equal(ring().data.passagePace, 'quiet');
  send(flightKeyDownDescriptor(state, { code: 'ShiftLeft' }));
  for (let i = 0; i < 300 && ring(); i++) sim.step();
  assert.ok(!ring(), status());
  assert.match(messages.at(-1), /Mixed speeds/);
  for (const k of ['loud', 'quiet']) assert.ok(!state.story.flags[`vault_io_reach_${k}_best_ms`]);
});
