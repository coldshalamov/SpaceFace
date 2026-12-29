// MOP / CL-5 (row 506 member 4) — the clean-up drone erasing evidence at Nyx March.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOP } from '../src/data/mop.js';
import {
  mopEligible, mopSweepTarget, mopSteerVelocity, mopSteerDeltaV, mopCanConsume, mopNoticed,
} from '../src/characters/mopRules.js';
import { createMop, mopSpec } from '../src/systems/mop.js';
import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { sectorLocalToGlobalForSector, sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';

const inNyx = p => sectorLocalToGlobalForSector(p, MOP.sectorId);

function fixture({ sector = 'sector_nyx_march', runKind = 'adventure', wrecks = [] } = {}) {
  const bus = createBus();
  const popups = [];
  bus.on('comms:popup', (p) => popups.push(p));
  const player = { id: 7, alive: true, isPlayer: true, pos: inNyx({ x: -800, z: 500 }), vel: { x: 0, z: 0 } };
  for (const hull of wrecks) hull.pos = inNyx(hull.pos);
  const state = {
    run: { kind: runKind },
    world: { currentSectorId: sector },
    story: { flags: {} },
    simTime: 100,
    playerId: player.id,
    player,
    entityList: [player, ...wrecks],
    entities: new Map([[player.id, player], ...wrecks.map((w) => [w.id, w])]),
  };
  const helpers = {
    spawnEntity(spec) { const e = { id: 900 + state.entityList.length, alive: true, ...spec }; state.entityList.push(e); state.entities.set(e.id, e); return e; },
    removeEntity(id) { const e = state.entities.get(id); if (e) e.alive = false; },
  };
  const sys = createMop();
  sys.init({ state, bus, helpers });
  return { state, bus, helpers, popups, sys, player };
}
const wreck = (id, pos, extra = {}, flags = undefined) => ({ id, alive: true, type: 'wreck', pos, vel: { x: 0, z: 0 }, mass: 40, data: { persistenceOwner: 'aftermathWrecks', ...extra }, ...(flags ? { flags } : {}) });
const drone = (state) => state.entityList.find((e) => e.data?.mop);
// The patrol steers through the impulse membrane — drain the queued commands like the
// physics owner would (a live Rapier body owns linvel; a vel write is dead).
const impulses = (entity) => {
  const cmds = consumePhysicsCommand(entity);
  return cmds && cmds.impulses ? cmds.impulses.splice(0) : [];
};

test('spec: marked drone, salvage signal, home sector — silent by canon', () => {
  const s = mopSpec();
  assert.equal(s.data.mop, true);
  assert.equal(s.data.authoredCharacter, 'mop');
  assert.equal(s.data.homeSectorId, 'sector_nyx_march');
  assert.equal(sectorMembershipAtGlobal(s.pos), MOP.sectorId);
  assert.deepEqual(s.pos, inNyx(MOP.post));
  const { popups, state } = fixture();
  assert.equal(drone(state) !== undefined, true);
  assert.equal(popups.length, 0); // a Quiet drone does not announce
});

test('no drone in survival or wrong sector', () => {
  for (const f of [fixture({ runKind: 'survival' }), fixture({ sector: 'sector_io_reach' })]) {
    assert.equal(f.state.entityList.filter((e) => e.data?.mop).length, 0);
  }
});

test('patrol: steers at the nearest unmarked wreck, tidies it on contact', () => {
  const w1 = wreck(50, { x: 0, z: 0 });        // nearer to post (-820,480)? no — w2 closer
  const w2 = wreck(51, { x: -780, z: 520 });
  const { state, sys } = fixture({ wrecks: [w1, w2] });
  const d = drone(state);
  sys.update();
  const go = impulses(d);
  assert.equal(go.length, 1, 'the sweep is a queued impulse, not a vel write (a live Rapier body owns linvel)');
  assert.ok(go[0].x > 0 && go[0].z > 0, 'the impulse points at the nearer hull');
  // teleport it onto the target — next pass tidies, then brakes over the site
  d.pos = { ...w2.pos };
  d.vel = { x: 5, z: 0 };
  sys.update();
  assert.equal(w2.alive, false);
  assert.equal(state.story.flags.mop_tidied, 1);
  assert.equal(w1.alive, true); // the farther hull waits its turn
  const brake = impulses(d);
  assert.equal(brake.length, 1, 'a tidy ends with the drone parked, not coasting past');
  assert.ok(brake[0].x < 0, 'the brake impulse cancels its carry');
});

test('protected hulls are never evidence — authored/mission/durable refused', () => {
  const protected_ = [
    wreck(60, { x: -780, z: 520 }, { authoredWreckId: 'aw1' }),
    wreck(61, { x: -780, z: 520 }, { missionPinned: true }),
    wreck(62, { x: -780, z: 520 }, { durable: true }),
    wreck(63, { x: -780, z: 520 }, { persistenceOwner: 'uniqueWrecks' }),
  ];
  const { state, sys } = fixture({ wrecks: protected_ });
  const d = drone(state);
  d.pos = inNyx({ x: 0, z: 0 }); // off post so the drift-home pass is visible
  sys.update();
  // no eligible target → drifts home instead of eating somebody's property
  for (const w of protected_) assert.equal(w.alive, true);
  const home = impulses(d);
  assert.equal(home.length, 1);
  assert.ok(home[0].x < 0 && home[0].z > 0, 'with nothing to tidy it walks back to the post');
});

test('mid-hand hulls are not evidence — the client\'s latch, beam lock, and NPC tows refuse', () => {
  // On the client's massline: eating it off the line is theft, not erasure.
  const towed = wreck(70, { x: -780, z: 520 });
  const f1 = fixture({ wrecks: [towed] });
  f1.player.tether = { active: true, targetId: towed.id, phase: 'taut' };
  const d1 = drone(f1.state);
  d1.pos = { ...towed.pos }; // parked on the hull and it still cannot take it
  f1.sys.update();
  assert.equal(towed.alive, true, 'a wreck on the client\'s line is mid-hand, not evidence');
  assert.equal(f1.state.story.flags.mop_tidied, undefined);
  assert.equal(f1.popups.length, 0);
  // Under the client's salvage beam: the drain in progress is the client's claim.
  const drained = wreck(71, { x: -780, z: 520 });
  const f2 = fixture({ wrecks: [drained] });
  f2.player.miningTargetId = drained.id;
  const d2 = drone(f2.state);
  d2.pos = { ...drained.pos };
  f2.sys.update();
  assert.equal(drained.alive, true, 'a wreck under the beam is being worked, not abandoned');
  // NPC tows: another job's line is another lane's hull.
  const npcTowed = wreck(72, { x: 0, z: 0 }, { npcTowedByJobId: 'job:wr_1' });
  const latched = wreck(73, { x: 0, z: 0 }, { npcMasslineLatch: true }, { tethered: true });
  const marked = wreck(74, { x: 0, z: 0 }, { tethered: true });
  assert.equal(mopEligible(npcTowed), false);
  assert.equal(mopEligible(latched), false);
  assert.equal(mopEligible(marked), false);
  // And a hull the client is merely racing — adjacent, no latch, no beam — stays fair game.
  const race = wreck(75, { x: -780, z: 520 });
  const f3 = fixture({ wrecks: [race] });
  const d3 = drone(f3.state);
  d3.pos = { ...race.pos };
  f3.sys.update();
  assert.equal(race.alive, false, 'the race is still the race');
});

test('the one remark: tidying near the client gets a line; far away is silent', () => {
  const near = wreck(50, { x: -780, z: 520 }); // ~within notice of player at (-800,500)
  const { state, sys, popups } = fixture({ wrecks: [near] });
  const d = drone(state);
  d.pos = { ...near.pos };
  sys.update();
  assert.equal(popups.filter((p) => String(p.id).startsWith('mop_tidy')).length, 1);
  assert.match(popups[0].text, /Nothing happened here/);
  // far tidy is silent
  const far = fixture({ wrecks: [wreck(70, { x: 3000, z: 3000 })] });
  const d2 = drone(far.state);
  d2.pos = inNyx({ x: 3000, z: 3000 });
  far.sys.update();
  assert.equal(far.state.story.flags.mop_tidied, 1);
  assert.equal(far.popups.length, 0);
});

test('clean sector: drone drifts home and parks inside the leash', () => {
  const { state, sys } = fixture();
  const d = drone(state);
  d.pos = inNyx({ x: 0, z: 0 }); // pushed off post
  sys.update();
  const home = impulses(d);
  assert.equal(home.length, 1, 'the walk home is a queued impulse');
  assert.ok(home[0].x < 0 && home[0].z > 0); // back toward the post at (-820, 480)
  // On the post with carry left: it brakes to rest.
  d.pos = inNyx(MOP.post);
  d.vel = { x: 4, z: 0 };
  sys.update();
  const stop = impulses(d);
  assert.equal(stop.length, 1);
  assert.ok(stop[0].x < 0);
  // On the post at rest: no impulse — it stands.
  d.vel = { x: 0, z: 0 };
  sys.update();
  assert.equal(impulses(d).length, 0);
});

test('only a local, free wreck can divert CL-5 from its post beside Nyx Fence', () => {
  const post = MOP.post;
  const pieces = [
    wreck(110, post, { worldOneOff:true, oneOffId:'passage_nyx_march_load' }),
    wreck(111, post, { claimedBy:77 }),
    wreck(112, post, { custodyOwner:'salvor' }),
    wreck(113, post, { markerId:'unbound' }),
    wreck(114, post),
  ];
  const { state, sys } = fixture({ wrecks:pieces });
  pieces.at(-1).pos = { ...post }; // same local numbers, physically in Helios
  sys.update();
  assert.ok(pieces.every(p => p.alive));
  assert.equal(impulses(drone(state)).length, 0);
});

test('CL-5 retires the exact aftermath record once without issuing player salvage', () => {
  const markerId = 'nyx_42', sectorId = MOP.sectorId;
  const body = wreck(116, MOP.post, { markerId, provenance:{ markerId, sectorId } });
  body.hull = 15;
  const { state, sys, bus, popups } = fixture({ wrecks:[body] });
  const retired = [], credits = [];
  bus.on('aftermathWreck:retired', e => retired.push(e));
  bus.on('salvage:completed', e => credits.push(e));
  state.player = { tether:{ active:true, targetId:body.id } };
  const marker = { markerId, sectorId };
  state.aftermathWrecks = { bySector:{ [sectorId]:[marker] } };
  const owner = Object.assign(Object.create(aftermathWrecks), {
    state, bus, _spawned:new Map([[markerId, body.id]]), _boundWreckMarkers:new WeakMap([[body, markerId]]),
  });
  sys.registry = new Map([['aftermathWrecks', owner]]);
  const cleaner = drone(state);
  assert.equal(owner.consumeByMop(body, cleaner), false);
  state.player.tether.active = false;
  assert.equal(owner.consumeByMop(body, { ...cleaner }), false);
  assert.equal(owner.consumeByMop({ ...body }, cleaner), false);
  marker.pinWreck = true;
  sys.update();
  assert.ok(body.alive);
  marker.pinWreck = false;
  sys.update();
  sys.update();
  assert.equal(body.alive, false);
  assert.equal(retired.length, 1);
  assert.equal(retired[0].reason, 'mop');
  assert.equal(credits.length, 0);
  assert.equal(popups.length, 1, 'pilot is the live hull, not the profile');
  assert.deepEqual(state.aftermathWrecks.bySector[sectorId], []);
});

test('live Nyx patrol travels, tidies once within earshot and flies back to its post', async () => {
  const { createSimulation } = await import('../src/core/sim.js');
  const { physics } = await import('../src/core/physics.js');
  const { world } = await import('../src/systems/world.js');
  const { makeShipEntitySpec } = await import('../src/systems/ships.js');
  const sim = createSimulation({ seed:4242, systems:[world, physics, createMop()], updateOrder:[physics, world] });
  const { state, bus, registry } = sim;
  try {
    state.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    const near = (x, z) => inNyx({ x:MOP.post.x+x, z:MOP.post.z+z });
    const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', {
      isPlayer:true, player:state.player, pos:near(-55, -220),
    }));
    state.playerId = pilot.id;
    registry.get('world').enterSector(MOP.sectorId);
    Object.assign(pilot.pos, near(-55, -220));
    bus.flush();
    const cleaner = drone(state);
    const start = inNyx(MOP.post);
    const distance = p => Math.hypot(cleaner.pos.x-p.x, cleaner.pos.z-p.z);
    assert.ok(distance(start) < 1);
    const position = near(0, -225);
    const piece = sim.spawn({ type:'wreck', pos:{ ...position }, radius:11, vel:{ x:0, z:0 },
      mass:25, hull:100, hullMax:100, data:{ persistenceOwner:'aftermathWrecks' } });
    const lines = [];
    bus.on('comms:popup', e => { if (e.sender === MOP.sender) lines.push(e.text); });
    assert.ok(await registry.get('physics').prepareBackend(state, {}));
    for (let tick = 0; tick < 420; tick++) {
      if (!(tick % 30)) registry.get('mop').update(0.5, state);
      if (tick === 90) assert.ok(piece.alive && distance(position) < 150 && distance(start) > 75);
      if (tick === 180) assert.ok(!piece.alive && distance(position) <= MOP.consumeRadius);
      sim.step();
    }
    assert.ok(distance(start) < MOP.leashRadius);
    assert.equal(state.story.flags[MOP.tidyFlag], 1);
    assert.deepEqual(lines, [MOP.tidyLine]);
  } finally {
    registry.get('physics')._disableSg02DynamicAuthority();
    sim.dispose();
  }
});

test('pure rules: eligibility, sweep target, steering, consume, notice', () => {
  assert.equal(mopEligible(wreck(1, { x: 0, z: 0 })), true);
  assert.equal(mopEligible(wreck(2, { x: 0, z: 0 }, { poiId: 'poi_x' })), false);
  assert.equal(mopEligible(wreck(3, { x: 0, z: 0 }, { npcTowedByJobId: 'job:x' })), false);
  assert.equal(mopEligible(wreck(4, { x: 0, z: 0 }, {}, { tethered: true })), false);
  assert.equal(mopEligible({ type: 'ship', alive: true }), false);
  const near = mopSweepTarget({ x: 0, z: 0 }, [wreck(1, { x: 5, z: 0 }), wreck(2, { x: 50, z: 0 })]);
  assert.equal(near.id, 1);
  assert.equal(mopSweepTarget({ x: 0, z: 0 }, []), null);
  assert.deepEqual(mopSteerVelocity({ x: 0, z: 0 }, { x: 0, z: 0 }), { x: 0, z: 0 });
  // The membrane delta: wanted velocity minus carried velocity; null when already there.
  assert.deepEqual(mopSteerDeltaV({ pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } }, { x: 100, z: 0 }, 50), { x: 50, z: 0 });
  assert.deepEqual(mopSteerDeltaV({ pos: { x: 0, z: 0 }, vel: { x: 50, z: 0 } }, { x: 100, z: 0 }, 50), null);
  assert.deepEqual(mopSteerDeltaV({ pos: { x: 0, z: 0 }, vel: { x: 3, z: 0 } }, { x: 0, z: 0 }), { x: -3, z: 0 });
  assert.equal(mopCanConsume({ x: 0, z: 0 }, { x: 30, z: 0 }), true);
  assert.equal(mopCanConsume({ x: 0, z: 0 }, { x: 40, z: 0 }), false);
  assert.equal(mopNoticed({ x: 0, z: 0 }, { x: 399, z: 0 }), true);
  assert.equal(mopNoticed({ x: 0, z: 0 }, { x: 401, z: 0 }), false);
});

test('destroy + re-init: listeners and owned hull clean, no double-spawn', () => {
  const { state, bus, helpers, sys } = fixture();
  sys.destroy();
  bus.emit('sector:enter', {});
  assert.equal(state.entityList.filter((e) => e.alive && e.data?.mop).length, 0);
  sys.init({ state, bus: createBus(), helpers });
  assert.equal(state.entityList.filter((e) => e.alive && e.data?.mop).length, 1);
});
