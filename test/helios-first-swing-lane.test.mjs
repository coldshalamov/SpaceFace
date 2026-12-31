import assert from 'node:assert/strict';
import test from 'node:test';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { runBootstrapScene } from '../src/core/newGameBoot.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { createChaseCamera } from '../src/render/camera.js';
import { tableWorldToScreen } from '../src/render/tabletopPolicy.js';
import { isChaseFlight } from '../src/core/flight/chaseFlight.js';
import { raidApproach } from '../src/onboarding/raidApproach.js';
import { makeRescueCastSpecs } from '../src/onboarding/rescueOpening.js';
import { asteroidColliderRadius } from '../src/data/asteroidColliders.js';

test('the launch lane survives both seeded extremes and an incoming lighter', () => {
  const player = { id: 1, type: 'ship', pos: { x: 1400, z: -520 }, rot: Math.PI / 2, radius: 14 };
  const params = { split: true, raiderRange: 240, rockRange: 390, haulerRange: 190,
    rockRadius: asteroidColliderRadius('ast_raid_throw_rock', 48) };
  for (const draw of [0, 0.25, 0.49999]) {
    const wall = makeRescueCastSpecs(player.pos, () => draw,
      { beside: player.rot, clearOf: { x: 1280, z: -420 } }).asteroid;
    wall.id = 2;
    const state = { world: { currentSectorId: 'sector_helios_prime' },
      entityList: [player, wall], entities: new Map([[player.id, player], [wall.id, wall]]) };
    const bearing = Math.atan2(wall.pos.z - player.pos.z, wall.pos.x - player.pos.x);
    const plan = () => raidApproach(state, player, bearing, params);
    const lane = plan();
    for (const [slot, size] of Object.entries({ hauler: 12, raider: 18, rock: params.rockRadius })) {
      assert.ok(Math.abs(lane[slot].x - player.pos.x) > size + player.radius + 8, slot);
    }
    const lighter = { id: 3, type: 'ship', radius: 18,
      pos: { x: lane.rock.x - 115, z: lane.rock.z }, vel: { x: 130, z: 0 } };
    state.entityList.push(lighter);
    state.entities.set(3, lighter);
    const clear = plan();
    assert.deepEqual(plan(), clear);
    assert.notDeepEqual(clear.rock, lane.rock, 'the next 750 ms count too');
    for (const dt of [0, 0.25, 0.5, 0.75]) {
      const dx = clear.rock.x - lighter.pos.x - dt * lighter.vel.x;
      assert.ok(Math.hypot(dx, clear.rock.z - lighter.pos.z) > params.rockRadius + lighter.radius);
    }
  }
});

const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const radius = e => e.physicsBody?.radius ?? e.radius;

async function firstFlight(t, seed) {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed });
  t.after(() => runtime.dispose());
  const { state, bus } = runtime;
  state.mode = 'loading';
  state.ui.screenStack = [];
  state.settings.gameplay.tutorialHints = true;
  runtime.getSystem('ships').newGame();
  runtime.getSystem('world').newGame();
  runtime.getSystem('economy').newGame();
  await runBootstrapScene(state, runtime.getHelpers(), bus, { get: id => runtime.getSystem(id) });
  const player = state.entities.get(state.playerId);
  state.mode = 'flight';
  bus.emit('game:started', {});
  const physics = runtime.getSystem('physics');
  assert.ok(await physics.prepareBackend(state, { reset: true }));
  state.settings.gameplay.steeringView = 'overhead';
  const camera = createChaseCamera(state, { innerWidth: 1280, innerHeight: 720 });
  camera.snapToPlayer();
  const project = body => tableWorldToScreen(state, { width: 1280, height: 720 }, body.pos, {});
  const step = () => {
    runtime.step(1 / 60);
    camera.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 });
  };
  const send = e => runtime.getSystem('input').ingestLaneDomEvent(e);
  const tap = body => {
    const show = project(body);
    assert.equal(show.onScreen, true, 'presented target must be in frame');
    const point = {
      ...body.pos, active: true,
      screenX: show.x,
      screenY: show.y,
    };
    send({ type: 'pointermove', clientX: point.screenX, clientY: point.screenY, overFlightCanvas: true });
    send({ type: 'cursorProjection', ...body.pos, tetherPointer: point });
    step();
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    step();
  };
  send({ type: 'viewport', width: 1280, height: 720 });
  for (let i = 0; i < 120 && state.onboarding.currentBeat < 0; i++) step();
  const ob = state.onboarding;
  const first = state.entities.get(ob.openingCast.rock);
  tap(first);
  assert.equal(state.player.tether.targetId, first.id);
  tap(first);
  assert.ok(!state.player.tether.active);
  assert.ok(ob.beatDoneAt.rope != null);
  for (let i = 0; i < 360 && !ob.raid?.ids?.raider; i++) step();

  const raid = ob.raid;
  const raider = state.entities.get(raid.ids.raider);
  const wall = state.entities.get(ob.openingCast.asteroid);
  const face = state.entities.get(raid.ids.throwRock);
  assert.ok(raider && wall && face && raid.ids.wing && raid.ids.hauler);
  assert.equal(ob.beatDoneAt.raider, undefined);
  assert.ok(dist(wall, face) > radius(wall) + radius(face) + 60);
  const side = (body, a) => Math.abs((body.pos.x - player.pos.x) * Math.sin(a)
    - (body.pos.z - player.pos.z) * Math.cos(a));
  for (const id of [wall.id, ...Object.values(raid.ids)]) {
    const body = state.entities.get(id);
    assert.ok(side(body, player.rot) > player.radius + radius(body) + 8, 'direct burn clears ' + id);
  }
  const aim = Math.atan2(raider.pos.z - player.pos.z, raider.pos.x - player.pos.x);
  assert.ok(dist(player, raider) < dist(player, face) && side(face, aim) < radius(face),
    'sight through the raider still hits the near face');
  const down = code => send(flightKeyDownDescriptor(state, { code }));
  const up = code => send(flightKeyUpDescriptor({ code }));
  return { state, bus, player, step, tap, project, down, up, raid, raider, face, wall };
}

test('Helios chase departure dives through both shoulders without taking the fight', async t => {
  const { state, bus, player, step, down, up, raid, face, wall } = await firstFlight(t, 47);
  state.settings.gameplay.steeringView = 'racing';
  assert.ok(isChaseFlight(state));
  const impacts = [];
  bus.on('physics:impact', p => { if (p.playerInvolved) impacts.push([p.aId, p.bId]); });
  const start = { ...player.pos };
  down('KeyW');
  down('ShiftLeft');
  let dipped = false;
  for (let i = 0; i < 650 && !raid.pilotWithdrew; i++) {
    step();
    if (player.pos.z > face.pos.z && player.pos.z < wall.pos.z + 100 && player.pos.y < -30) dipped = true;
  }
  up('KeyW');
  up('ShiftLeft');
  assert.ok(dipped, 'the hull actually left the plane between the two rocks');
  assert.deepEqual(impacts, []);
  assert.ok(Math.abs(player.pos.x - start.x) < 1);
  assert.equal(raid.pilotWithdrew, true);
  assert.ok(state.onboarding.beatDoneAt.raider != null);
});

test('Helios overhead pilot can see, hook, swing and cut the Jumper into the impact rock', async t => {
  const { state, bus, player, step, down, up, tap, project, raider, face } = await firstFlight(t, 8008);
  let hooked = false, cut = false, hit = false, reelTicks = 0;
  let strike = null;
  const collisions = [];
  bus.on('physics:impact', p => {
    if (p.playerInvolved && !cut) collisions.push([p.aId, p.bId]);
    const pair = (p.aId === raider.id && p.bId === face.id) || (p.bId === raider.id && p.aId === face.id);
    if (pair && cut && p.backend === 'rapier-dynamic' && p.contactAdmitted) hit = true;
  });
  bus.on('tether:whipImpact', p => {
    if (p.targetId === raider.id && p.victimId === face.id) strike = { rating: p.rating, slung: p.slung };
  });

  // Fly across the Jumper's bows, latch when the hull enters the camera, hold a turn into the
  // swing and take four tenths of a second off the line. All motion comes from held keys.
  down('KeyW');
  for (let i = 0; i < 320 && !hit; i++) {
    if (i === 26) down('Period');
    if (i === 100) up('Period');
    const mark = project(raider);
    if (!hooked && mark.onScreen && mark.y > 50 && mark.y < 660 && mark.x > 50 && mark.x < 1230) {
      tap(raider);
      assert.equal(state.player.tether.targetId, raider.id);
      assert.ok(state.onboarding.beatDoneAt.raider != null);
      hooked = true;
      down('BracketLeft');
      down('KeyA');
    }
    if (hooked && ++reelTicks === 24) up('BracketLeft');
    if (hooked && !cut && state.player.tether.active) {
      // Cut as the velocity arrow crosses the centre of the face.
      const dx = face.pos.x - raider.pos.x, dz = face.pos.z - raider.pos.z;
      const { x, z } = raider.vel;
      const speed = Math.hypot(x, z), across = dx * z - dz * x;
      if (speed > 45 && dx * x + dz * z > 0 && across <= 0 && -across < speed * radius(face) * 0.4) {
        tap(raider);
        assert.ok(!state.player.tether.active);
        cut = true;
        up('KeyW');
        up('KeyA');
        down('KeyX');
      }
    }
    step();
  }
  up('KeyX');
  assert.ok(hooked && cut);
  assert.deepEqual(collisions, [], 'the pilot hits no body to make the swing');
  assert.ok(hit, 'the released hull must make native contact with the impact rock');
  assert.equal(strike?.slung, true, 'the tether system attributes the hit to the release');
  assert.ok(['solid', 'crushing'].includes(strike.rating));
});
