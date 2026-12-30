// Strange cargo through the real runtime: physics, the Rope, guns, gates and saves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { runMigrations } from '../src/save/saveSystem.js';
import { isHostileForAI } from '../src/ai/engagementAuthority.js';
import {
  STRANGE_KINDS as K, STRANGE_SPOTS, STRANGE_SPOT_BY_ID, STRANGE_REGROW_S, heartstoneHome, strangeBuyerPos, strangeMouths,
} from '../src/data/strangeCargo.js';
import { SECTORS } from '../src/data/sectors.js';
import { captureDisplayedLineIdentity } from '../src/core/inputCapture.js';
import { campaignHost } from './helpers/campaignStore.mjs';

const DT = 1 / 60;
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

async function flight(spotId, offset = { x: -70, z: 0 }) {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 131 });
  const state = runtime.state, spot = STRANGE_SPOT_BY_ID.get(spotId);
  state.mode = 'flight';
  const ship = runtime.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: spot.pos.x + offset.x, z: spot.pos.z + offset.z },
    vel: { x: 0, z: 0 }, hull: 170, hullMax: 170, radius: 10, mass: 18, physicsBody: { dynamic: true, radius: 10, mass: 18 }, data: { shipId: 'mule' } });
  state.playerId = ship.id; state.world.currentSectorId = spot.sectorId;
  assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true);
  const h = {
    runtime, state, spot, ship, k: K[spot.kind],
    step: (n = 1, each) => { for (let i = 0; i < n; i++) { runtime.step(DT); each?.(i); } },
    body: () => state.entityList.find((e) => e.alive !== false && e.data?.strangeSpot === spotId),
    lines: () => runtime.getSystem('actions').kernel.attachments,
    rope: () => {
      const made = h.lines().create({ defId: 'tether_standard', ownerId: ship.id, targetId: h.body().id });
      assert.equal(made.ok, true, made.reason);
      h.step(3);
      assert.equal(state.player.tether.active, true, 'the Rope has it');
    },
    letGo: () => {
      for (const a of h.lines().listForEntity(ship.id, true)) h.lines().cut(a.id, ship.id, 'tether_cut');
      h.step(3);
      assert.notEqual(state.player.tether.active, true);
    },
    events: [],
  };
  for (const name of ['toast', 'economy:grantCredits']) runtime.bus.on(name, (p) => h.events.push([name, p]));
  h.step(20);
  return h;
}

test('there is a first one on the early roads, clear of docks and gates, and every sector has a way home', () => {
  assert.deepEqual(STRANGE_SPOTS.slice(0, 3).map((s) => s.kind).sort(), ['drum', 'heartstone', 'seed']);
  for (const s of STRANGE_SPOTS) {
    for (const m of strangeMouths(s.sectorId)) assert.ok(far(m, s.pos) > K.seed.clearOf, `${s.id} is clear of a mouth`);
  }
  for (const s of SECTORS) if ((s.gates || []).some((g) => !g.wormhole)) assert.ok(heartstoneHome(s.id), `${s.id} leads home`);
  for (const kind of Object.keys(K)) assert.ok(strangeBuyerPos(kind), `${kind} has a buyer`);
});

test('a heartstone lies still, drags the ship toward the gate on the line, and goes there when let go', async () => {
  const h = await flight('strange_helios_road');
  try {
    const stone = h.body();
    assert.ok(stone, 'it is there when the pilot comes near');
    h.step(120);
    assert.ok(far(stone.pos, h.spot.pos) < 6, 'nobody has touched it, so it stays');
    assert.deepEqual(h.state.player.strange.rows, {});
    h.rope();
    assert.equal(h.events.filter(([n, p]) => n === 'toast' && p.text === h.k.line).length, 1, 'one line, once');
    const home = heartstoneHome(h.spot.sectorId), before = far(h.ship.pos, home);
    h.step(240);
    const towed = before - far(h.ship.pos, home);
    assert.ok(towed > 40, `an idle ship is drawn along (${towed.toFixed(0)})`);
    const v = Math.hypot(h.ship.vel.x, h.ship.vel.z);
    assert.ok(v < 160, `and is never run away with (${v.toFixed(0)})`);
    h.letGo();
    const d0 = far(stone.pos, home);
    h.step(120);
    const d1 = far(stone.pos, home);
    assert.ok(d0 - d1 > 150, `free, it goes home (${(d0 - d1).toFixed(0)} in two seconds)`);
    assert.equal(h.state.player.strange.rows[h.spot.id].s, 'out');
  } finally { h.runtime.dispose(); }
});

test('a post seed takes hold three seconds after it stops, holds like a post, and falls loose after a minute', async () => {
  const h = await flight('strange_tethys_road');
  try {
    h.rope(); h.letGo();
    const seed = h.body();
    seed.vel.x = 0; seed.vel.z = 0;
    h.step(60 * 9);
    assert.equal(seed.data.strangeRooted, true, 'it has rooted');
    const at = { ...seed.pos };
    h.rope();
    h.ship.vel.x = 0; h.ship.vel.z = 0;
    h.runtime.getSystem('physics').applyImpulse?.(h.ship, { x: 0, z: 0 });
    h.step(120, () => {});
    assert.ok(far(seed.pos, at) < 6, `a post does not move (${far(seed.pos, at).toFixed(1)})`);
    h.letGo();
    h.step(60 * 62);
    assert.notEqual(seed.data.strangeRooted, true, 'and it has let go');
    assert.equal(seed.mass, h.k.mass, 'light again');
  } finally { h.runtime.dispose(); }
});

test('a flare drum takes every gun in reach for four seconds, then gives them back, and is spent', async () => {
  const h = await flight('strange_ceres_rack');
  try {
    const { ship, state } = h;
    const near = (dx, team, targetId) => h.runtime.spawn({ type: 'ship', team, pos: { x: ship.pos.x + dx, z: ship.pos.z + 200 },
      vel: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 9, mass: 18, data: { combat: { targetId }, ai: {} } });
    const pirate = near(200, 1, ship.id), miner = near(-150, 2, null), away = near(1500, 1, ship.id);
    h.rope();
    assert.equal(state.player.strange.lit, null, 'dark on the line');
    h.letGo();
    const drum = h.body();
    assert.equal(drum.data.strangeLit, true);
    assert.equal(pirate.data.combat.targetId, drum.id, 'the one shooting at you');
    assert.equal(miner.data.combat.targetId, drum.id, 'and the one who was not');
    assert.notEqual(away.data.combat.targetId, drum.id, 'but not from across the sector');
    assert.equal(isHostileForAI(state, miner, drum), true);
    h.step(60 * 5);
    assert.equal(state.player.strange.lit, null);
    assert.notEqual(pirate.data.combat.targetId, drum.id);
    assert.equal(h.body(), undefined, 'it never lights twice');
    assert.equal(state.player.strange.rows[h.spot.id].s, 'gone');
    state.simTime += STRANGE_REGROW_S;
    h.step(5);
    assert.ok(h.body(), 'and there is another by the next day');
  } finally { h.runtime.dispose(); }
});

test('let go at the dock that wants it, it is paid for once', async () => {
  const h = await flight('strange_helios_road');
  try {
    const buyer = strangeBuyerPos('heartstone');
    h.rope();
    const stone = h.body();
    // Stand the pair by the Ceres dock: the crossing itself is the next test.
    h.state.player.strange.rows[h.spot.id] = { s: 'out', sectorId: buyer.sectorId, x: buyer.x + 200, z: buyer.z };
    assert.ok(stone);
    h.state.world.currentSectorId = buyer.sectorId;
    h.ship.pos.x = buyer.x + 230; h.ship.pos.z = buyer.z;
    h.step(40);
    assert.equal(h.state.player.tether.active, true, 'still on the line on the far side');
    h.letGo();
    h.step(120);
    const paid = h.events.filter(([n, p]) => n === 'economy:grantCredits' && p.reason === 'strange:heartstone');
    assert.equal(paid.length, 1);
    assert.equal(paid[0][1].amount, h.k.payCr);
    assert.equal(h.body(), undefined);
  } finally { h.runtime.dispose(); }
});

test('it comes out of a dock on the line, and a drum does not light on the way; a pilot who dies leaves it there', async () => {
  const h = await flight('strange_ceres_rack');
  try {
    h.rope();
    h.state.ui.docked = true; h.step(30); h.state.ui.docked = false; h.step(1); h.step(60);
    assert.equal(h.state.player.tether.targetId, h.body().id, 'out of the dock with it');
    assert.equal(h.state.player.strange.lit, null);
    assert.equal(h.state.player.strange.held, h.spot.id);
    h.ship.alive = false; h.step(2);
    assert.equal(h.state.player.strange.held, null, 'it does not follow the pilot to the respawn dock');
  } finally { h.runtime.dispose(); }
});

// The whole trip as a player makes it, on the production host: F at the stone beside a very large wreck's
// road, the real gate, a save with the stone still on the line, Continue, and F again.
test('roped with F, taken through the gate to Ceres, saved and continued: one stone, still on the line', async (t) => {
  const dom = (d) => ({ kind: 'domEvent', d });
  const press = async (host, at) => {
    const pointer = [dom({ type: 'mousemove', clientX: 700, clientY: 300, movementX: 1, movementY: 0, overFlightCanvas: true }),
      // The page always sends the Rope's own pointer beside the world point; without it F falls back to the pad's nose cone.
      dom({ type: 'cursorProjection', x: at.x, z: at.z, tetherPointer: { x: at.x, z: at.z, active: true } })];
    await host.step(1, ...pointer);
    for (let i = 0; i < 6; i++) await host.step(2, pointer[1]);
    await host.step(1, dom({ type: 'keydown', code: 'KeyF', pressed: true, repeat: false, shiftKey: false, blocked: false,
      tetherAttachment: captureDisplayedLineIdentity(host.state) }));
    await host.step(1, dom({ type: 'keyup', code: 'KeyF', pressed: false }));
    await host.step(20);
  };
  const stones = (s) => s.entityList.filter((e) => e.alive !== false && e.data?.strangeKind === 'heartstone');
  const roped = (s, why) => {
    assert.equal(stones(s).length, 1, `one stone ${why}`);
    assert.equal(s.player.tether.active && s.player.tether.targetId, stones(s)[0].id, `it is on the line ${why}`);
  };
  const { h: host } = await campaignHost(t, { seed: 4242 });
  const s = host.state, spot = STRANGE_SPOT_BY_ID.get('strange_helios_road'), ship = s.entities.get(s.playerId);
  Object.assign(s.onboarding, { active: false, finished: true }); // past the first lesson, which keeps F for its own rock
  Object.assign(ship.pos, { x: spot.pos.x + 80, z: spot.pos.z });
  Object.assign(ship.vel, { x: 0, z: 0 });
  host.registry.get('physics').seatRelocatedPlayerBody();
  await host.step(20);
  await press(host, stones(s)[0].pos);
  roped(s, 'after F');
  const from = far(ship.pos, heartstoneHome(spot.sectorId));
  await host.step(300);
  assert.ok(from - far(ship.pos, heartstoneHome(spot.sectorId)) > 60, 'and it draws a parked ship along');
  host.bus.emit('world:requestJump', { targetSectorId: 'sector_ceres_belt', via: 'gate' });
  for (let i = 0; i < 300 && !(s.world.currentSectorId === 'sector_ceres_belt' && s.jump.state === 'IDLE'); i++) await host.step(3);
  assert.equal(s.world.currentSectorId, 'sector_ceres_belt');
  await host.step(90);
  roped(s, 'in Ceres');
  const stone = stones(s)[0];
  assert.ok(s.entityIndex.bySectorId.get('sector_ceres_belt')?.has(stone), 'the destination sector owns the tow');
  assert.ok(!s.entityIndex.bySectorId.get(spot.sectorId)?.has(stone), 'the departure sector released it');
  const envelope = JSON.parse(JSON.stringify(host.registry.get('save').serialize('auto')));
  host.dispose();

  const { h: next, seed } = await campaignHost(t, { seed: 4242, boot: null });
  await seed('copy', 'auto', envelope);
  const seen = [];
  for (const name of ['save:loaded', 'save:restoreCommitted', 'save:error']) next.bus.on(name, () => seen.push(name));
  const until = async (done) => { for (let i = 0; i < 6000 && !done(); i++) { await next.send(0); await new Promise((r) => setTimeout(r, 5)); } };
  await next.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'busEmit', emit: 'game:load', payload: { slot: 'copy:auto', savedAt: envelope.savedAt } });
  await until(() => seen.includes('save:restoreCommitted') || seen.includes('save:error'));
  assert.deepEqual(seen, ['save:loaded', 'save:restoreCommitted']);
  let ack = await next.send(0, { kind: 'rpc', id: 'prep', op: 'physicsPrep', args: { backend: 'rapier-dynamic' } });
  for (let i = 0; i < 3000 && !(ack?.rpcAcks || []).some((a) => a.id === 'prep'); i++) { await new Promise((r) => setTimeout(r, 10)); ack = await next.send(0); }
  await next.send(0, { kind: 'mode', mode: 'flight' });
  await next.step(120);
  roped(next.state, 'after Continue');
  assert.equal(next.state.player.strange.held, spot.id);
  await press(next, stones(next.state)[0].pos);
  assert.equal(next.state.player.strange.held, null, 'F lets it go');
  assert.equal(stones(next.state).length, 1);
});

test('an older save has touched none of it, and a newer one is left alone', () => {
  const old = { player: { credits: 5 } };
  assert.equal(runMigrations(old, 38), true);
  assert.deepEqual(old.player.strange.rows, {});
  const mine = { player: { strange: { rows: { strange_io: { s: 'gone', at: 4 } }, told: {}, held: null, lit: null, deafUntil: 0 } } };
  assert.equal(runMigrations(mine, 38), true);
  assert.equal(mine.player.strange.rows.strange_io.at, 4);
});
