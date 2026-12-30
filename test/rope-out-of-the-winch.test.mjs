// The Rope as the pilot sees it, through the picture path the game uses: the sim's rope row, the
// render table, the committed line and the cable writer. It leaves the hull's own winch.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { createLineHardware } from '../src/render/lineHardware.js';
import { readLineVisualProfile } from '../src/render/lineVisualProfile.js';
import { LINE_DECK } from '../src/render/lineWinch.js';
import { globalShipMicroMotion } from '../src/render/shipMicroMotion.js';
import { vfx } from '../src/render/vfx.js';
import census from '../src/data/modelTruthCensus.json' with { type: 'json' };
import { createCommittedLineView, fillCommittedLine } from '../src/runtime/combatLineFrames.js';

const DT = 1 / 60;
const PLAYER_HULLS = Object.keys(LINE_DECK);

/** Where the hull's model says the winch is, in world units, read without any of the code under test. */
function modelledWinch(id) {
  const row = Object.values(census.rows).find(r => r.id === id);
  const at = row.sockets.find(s => s.name === 'SOCKET_Tether_Massline')?.position ?? [-6, 2.95, 0];
  const [ox, oy, oz] = row.drawOffset;
  return { x: at[0] * row.drawScale + ox, y: at[1] * row.drawScale + oy, z: at[2] * row.drawScale + oz };
}

function flight(t, { hull = 'ship_mule', table = true, rot = 0, load = { x: 60, z: 0 }, settings = {} } = {}) {
  const state = createGameState(47), bus = createBus();
  const row = Object.values(census.rows).find(r => r.id === hull);
  const ship = { id: 1, occupantGeneration: 1, type: 'ship', alive: true, radius: row.gameplay.entityRadius,
    pos: { x: 0, z: 0 }, rot, vel: { x: 0, z: 0 }, mass: 28, flags: {}, data: { defId: hull } };
  const crate = { id: 2, occupantGeneration: 2, type: 'payload', alive: true, radius: 4,
    pos: { ...load }, rot: 0, vel: { x: 0, z: 0 }, mass: 9, flags: {}, data: {} };
  state.playerId = 1;
  state.mode = 'flight';
  state.tick = 60;
  state.simTime = 1;
  state.settings = { video: {}, accessibility: {}, ...settings };
  for (const body of [ship, crate]) { state.entityList.push(body); state.entities.set(body.id, body); }
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, .1, 5000);
  camera.position.set(0, 200, .01);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  state.render = { scene: new THREE.Scene(), camera, viewport: { height: 1080 } };
  if (table) state.render.combatLine = createCommittedLineView();
  const fx = Object.create(vfx);
  fx.init({ state, bus, helpers: { player: () => ship } });
  t.after(() => fx.destroy());
  const rows = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(rows, { groups: { tether: fillCommittedLine } });
  const reader = createRenderTableReader(rows);
  return { state, bus, fx, ship, crate, camera, writer, reader, cable: fx._tetherCable };
}

function catchLoad(f, restLength = Math.hypot(f.crate.pos.x - f.ship.pos.x, f.crate.pos.z - f.ship.pos.z)) {
  const { state } = f;
  state.combat = { attachments: { byId: { att_000007: {
    id: 'att_000007', state: 'active', ownerId: 1, ownerGeneration: 1, targetId: 2, targetGeneration: 2,
    sourceAnchorLocal: { x: 0, z: 0 }, targetAnchorLocal: { x: 0, z: 0 }, restLength, createdTick: state.tick,
  } } } };
  state.player.tether = { active: true, targetId: 2, attachmentId: 'att_000007', restLength,
    phase: 'slack', load: 0, strain: 0 };
}

/** One sim tick reaching the picture, by the worker's table or the page's own bodies. */
function picture(f, step = DT) {
  const { state, fx, writer, reader } = f;
  state.tick++;
  state.simTime += step;
  if (state.render.combatLine) {
    writer.writeTick(state, state.tick, state.simTime, state.simTime * 1000);
    state.render.combatLine.applyTable(reader.latest({}).slot, 1);
  }
  fx._updateTetherCable(step);
}

const drawnStart = f => {
  const p = f.cable.core.positions, home = f.state.world.frameOrigin ?? { x: 0, z: 0 };
  return new THREE.Vector3((p[0] + p[3]) / 2 + home.x, (p[1] + p[4]) / 2, (p[2] + p[5]) / 2 + home.z);
};

/** The hull as the ship's own motion code draws it: level, or banked and pitched, overhead or in third person. */
function drawHull(t, f, bank, pitch, chase) {
  const { ship, state } = f, root = new THREE.Group(), hull = root.userData.hull = new THREE.Group();
  globalShipMicroMotion.prune(new Set());
  t.after(() => globalShipMicroMotion.prune(new Set()));
  ship.bank = bank;
  ship.pitch = pitch;
  root.rotation.y = -ship.rot;
  hull.scale.setScalar(ship.radius);
  hull.rotation.set(bank, 0, pitch);
  root.add(hull);
  globalShipMicroMotion.updateCraftMicroMotion(ship, root, state.simTime, DT, { playerId: ship.id, chase });
  root.updateMatrixWorld(true);
  return hull;
}

for (const table of [true, false]) {
  test(`the Rope starts in the drawn winch of all fifteen hulls, ${table ? 'from the sim worker' : 'in the page'}`, t => {
    assert.equal(PLAYER_HULLS.length, 15);
    let worst = 0;
    for (const hull of PLAYER_HULLS) {
      const f = flight(t, { hull, table }), at = modelledWinch(hull);
      catchLoad(f);
      for (const rot of [0, 1.2, Math.PI, -2]) {
        for (const [bank, pitch, chase] of [[0, 0, false], [.4, 0, false], [.9, .4, true], [-.9, -.4, true]]) {
          f.ship.rot = rot;
          const drawn = drawHull(t, f, bank, pitch, chase);
          const want = drawn.localToWorld(new THREE.Vector3(at.x, at.y, at.z).divideScalar(f.ship.radius));
          picture(f);
          picture(f); // the table blends from the tick before
          const off = drawnStart(f).distanceTo(want);
          worst = Math.max(worst, off);
          assert.ok(off < .5, `${hull} at ${rot}, bank ${bank}, pitch ${pitch}: ${off.toFixed(2)} from its winch`);
        }
      }
    }
    t.diagnostic(`worst ${worst.toFixed(4)} units`);
  });
}

test('the swivel faces the catch on a load 30 units off, on every hull, level or banked', async t => {
  let worst = 0;
  for (const hull of PLAYER_HULLS) for (const [rot, bank] of [[0, 0], [1.2, 0], [Math.PI, 0], [-2, 0], [1.2, .5]]) {
    const at = rot + 2.1;
    const f = flight(t, { hull, rot, table: false, load: { x: Math.cos(at) * 30, z: Math.sin(at) * 30 } });
    const root = new THREE.Group(), body = new THREE.Group();
    root.rotation.y = -rot;
    body.rotation.x = f.ship.bank = bank;
    body.scale.setScalar(f.ship.radius);
    root.userData.hull = body;
    root.add(body);
    f.ship.view = { root };
    const rig = f.fx._lineHardware = createLineHardware(f.state);
    assert.ok(await rig.ready);
    catchLoad(f);
    rig.update(f.ship);
    picture(f);
    root.updateMatrixWorld(true);
    // In the deck's own plane: what a head that can only turn on its bearing can do.
    const { bx, by, bz } = f.cable.endpointScratch;
    const load = rig.root.parent.worldToLocal(new THREE.Vector3(bx, by, bz)).sub(rig.root.position);
    const nose = new THREE.Vector3(1, 0, 0).applyQuaternion(rig.root.quaternion);
    const off = Math.abs(THREE.MathUtils.radToDeg(Math.atan2(load.x * nose.z - load.z * nose.x, load.x * nose.x + load.z * nose.z)));
    worst = Math.max(worst, off);
    assert.ok(off < 2, `${hull} at ${rot}, bank ${bank}: ${off.toFixed(2)} degrees off the load`);
  }
  t.diagnostic(`worst ${worst.toFixed(3)} degrees`);
});

const settle = (f, seconds = 1.5) => { for (let t = 0; t < seconds; t += DT) picture(f); };
const sagPixels = f => Math.abs(f.cable.bow) / readLineVisualProfile(f.state).worldPerPixel;

for (const table of [true, false]) {
  test(`a tight Rope is straight and a tenth of spare line hangs, ${table ? 'from the sim worker' : 'in the page'}`, t => {
    const said = [];
    for (const hull of ['ship_kestrel', 'ship_mule', 'ship_wasp', 'ship_leviathan']) {
      for (const at of [0, Math.PI / 2, Math.PI]) {
        // The drawn line is longer or shorter than the joint by where the winch is. Neither may show as slack.
        const f = flight(t, { hull, table, load: { x: Math.cos(at) * 90, z: Math.sin(at) * 90 } });
        catchLoad(f);
        settle(f);
        const tight = sagPixels(f);
        f.state.player.tether.restLength = 99;
        settle(f);
        const loose = sagPixels(f);
        said.push(`${hull.slice(5)} ${tight.toFixed(1)}/${loose.toFixed(1)}`);
        assert.ok(tight < 2, `${hull}: ${tight.toFixed(1)} px of sag with no spare line`);
        assert.ok(loose > 10, `${hull}: ${loose.toFixed(1)} px of sag with a tenth to spare`);
      }
    }
    t.diagnostic(`tight/loose px: ${said.join(', ')}`);
  });

  test(`the belly trails both bodies, ${table ? 'from the sim worker' : 'in the page'}`, t => {
    // Load dead ahead, so +z is to starboard of the line.
    const belly = (ship, crate) => {
      const f = flight(t, { table });
      catchLoad(f, 80);
      f.ship.vel.z = ship;
      f.crate.vel.z = crate;
      settle(f);
      const { z, segments } = f.cable.centerline;
      return z[segments >> 1] - (z[0] + z[segments]) / 2;
    };
    assert.ok(belly(0, 30) < -3, 'a load drifting to starboard leaves the belly to port');
    assert.ok(belly(0, -30) > 3);
    assert.ok(belly(30, 0) < -3);
    assert.ok(belly(20, -60) > 3, 'the faster of two opposite ends decides');
  });
}

/** How far out the drawn cord reaches, as a share of the way from the winch to the load. */
function reach(f) {
  if (!f.cable.mesh.visible) return 0;
  const { ax, az, bx, bz } = f.cable.endpointScratch, { tip } = f.cable;
  return Math.hypot(tip.x - ax, tip.z - az) / Math.hypot(bx - ax, bz - az);
}

for (const table of [true, false]) {
  const from = table ? 'from the sim worker' : 'in the page';
  test(`the hook flies out in about a tenth of a second to a load already held, ${from}`, t => {
    const f = flight(t, { table, load: { x: 80, z: 30 } });
    catchLoad(f);
    let took = 0, last = 0;
    for (let i = 1; i <= 30 && !took; i++) {
      picture(f, 1 / 120);
      if (i === 1) {
        assert.ok(f.cable.wasActive, 'the catch is live in the first picture');
        assert.equal(f.cable.lastTargetId, f.crate.id);
        const { x, segments } = f.cable.centerline;
        assert.ok(Math.abs(x[segments] - f.cable.endpointScratch.bx) < .01, 'the pointer grips the load, not the hook in flight');
      }
      const out = reach(f);
      assert.ok(out > last && out <= 1 + 1e-6, `the hook only flies outward (${last} to ${out})`);
      last = out;
      if (out > 1 - 1e-6) took = i / 120;
    }
    t.diagnostic(`${(took * 1000).toFixed(0)} ms`);
    assert.ok(took >= .08 && took <= .12, `${(took * 1000).toFixed(0)} ms`);
  });

  test(`a line restored from a save, or first seen late, is simply there, ${from}`, t => {
    const f = flight(t, { table });
    catchLoad(f);
    f.state.combat.attachments.byId.att_000007.createdTick -= 600;
    picture(f);
    assert.ok(reach(f) > 1 - 1e-6);
  });

  test(`a load that breaks as it is caught leaves its wreck on the Rope already thrown, ${from}`, t => {
    for (const pictures of [3, 9]) { // with the hook still in flight, and just seated
      const f = flight(t, { table, load: { x: 80, z: 30 } }), { state, cable } = f, ran = [];
      f.fx._lineHardware = { payLine: length => ran.push(length), followLine() {}, dispose() {} };
      catchLoad(f);
      for (let i = 0; i < pictures; i++) picture(f);
      const last = reach(f), wreck = { ...f.crate, id: 3, occupantGeneration: 3, type: 'wreck' };
      f.crate.alive = false;
      state.entityList.push(wreck);
      state.entities.set(3, wreck);
      Object.assign(state.combat.attachments.byId.att_000007, { targetId: 3, targetGeneration: 3 });
      state.player.tether.targetId = 3;
      picture(f);
      assert.equal(cable.lastTargetId, 3);
      assert.ok(reach(f) >= last, `the hook went back to the winch: ${last} to ${reach(f)}`);
      settle(f, .3);
      const line = state.player.tether.restLength, out = ran.reduce((sum, length) => sum + length, 0);
      assert.ok(Math.abs(out - line) < 1e-6, `the drum ran off ${out} of a ${line} unit line`);
    }
  });

  test(`the tail comes home to a ship that flies on, ${from}`, t => {
    const f = flight(t, { table, load: { x: 80, z: 30 } });
    f.ship.vel.x = 200;
    catchLoad(f);
    settle(f, .3);
    const grab = { ...f.cable.tip }, winch = modelledWinch('ship_mule');
    f.state.player.tether.active = false;
    f.state.combat.attachments.byId = {};
    f.state.entities.delete(f.crate.id); // the load can be gone with it
    let took = 0, last = Infinity;
    for (let i = 1; i <= 60; i++) {
      f.ship.pos.x += 200 / 120;
      picture(f, 1 / 120);
      if (!f.cable.mesh.visible) { took = i / 120; break; }
      const { ax, az } = f.cable.endpointScratch, { tip } = f.cable, left = Math.hypot(tip.x - ax, tip.z - az);
      assert.ok(Math.hypot(ax - f.ship.pos.x - winch.x, az - f.ship.pos.z - winch.z) < 2, 'the winch end stays on the ship');
      if (i === 1) assert.ok(Math.hypot(tip.x - grab.x, tip.z - grab.z) < 5, 'it starts where it was last drawn');
      assert.ok(left < last, 'it only comes in');
      last = left;
    }
    t.diagnostic(`${(took * 1000).toFixed(0)} ms, last seen ${last.toFixed(1)} units out`);
    assert.ok(took >= .15 && took <= .2, `${(took * 1000).toFixed(0)} ms`);
    assert.ok(!f.cable.wasActive);
  });

  test(`a new catch, a jump or reduced motion never drags an old tail along, ${from}`, t => {
    const cut = f => { f.state.player.tether.active = false; f.state.combat.attachments.byId = {}; };
    const calm = flight(t, { table, settings: { video: { motionReduce: true } } });
    catchLoad(calm);
    picture(calm);
    assert.ok(reach(calm) > 1 - 1e-6, 'reduced motion: the line is there at once');
    cut(calm);
    picture(calm);
    assert.equal(calm.cable.mesh.visible, false, 'and gone at once');

    const f = flight(t, { table });
    catchLoad(f);
    settle(f, .3);
    cut(f);
    picture(f);
    assert.ok(f.cable.mesh.visible);
    catchLoad(f);
    picture(f);
    assert.ok(f.cable.wasActive && f.cable.homeAge === Infinity, 'F again takes the line straight back');
    settle(f, .3);
    cut(f);
    picture(f);
    f.state.world.enterSerial = (f.state.world.enterSerial ?? 0) + 1;
    picture(f);
    assert.equal(f.cable.mesh.visible, false, 'nothing follows the ship into the next sector');
  });
}

for (const table of [true, false]) {
  test(`the drum turns by the Rope that runs over it, and by nothing else, ${table ? 'from the sim worker' : 'in the page'}`, async t => {
    const drumOf = async options => {
      const f = flight(t, { table, load: { x: 90, z: 0 }, ...options });
      const root = new THREE.Group(), body = new THREE.Group();
      body.scale.setScalar(f.ship.radius);
      root.userData.hull = body;
      root.add(body);
      f.ship.view = { root };
      const rig = f.fx._lineHardware = createLineHardware(f.state);
      assert.ok(await rig.ready);
      rig.update(f.ship);
      const drum = rig.root.getObjectByName('Line drum'), { x, z } = drum.geometry.boundingBox.max;
      root.updateMatrixWorld(true);
      const radius = Math.max(x, z) * drum.getWorldScale(new THREE.Vector3()).x;
      let last = 0;
      return { f, radius,
        // Units of rope this picture turned off the drum, read from the drum itself.
        ran(step = DT) {
          rig.update(f.ship);
          picture(f, step);
          const now = 2 * Math.atan2(drum.quaternion.y, drum.quaternion.w), by = now - last;
          last = now;
          return Math.atan2(Math.sin(by), Math.cos(by)) * radius;
        } };
    };
    const near = (got, want, what) => assert.ok(Math.abs(got - want) <= Math.abs(want) * .05 + 1e-6, `${what}: ${got}, wanted ${want}`);
    const sum = (d, pictures, step, each) => {
      let total = 0;
      for (let i = 0; i < pictures; i++) { each?.(i); total += d.ran(step); }
      return total;
    };

    const d = await drumOf(), { f } = d;
    catchLoad(f, 40);
    near(sum(d, 60, 1 / 480), 40, 'the throw runs the whole line off it');
    f.crate.vel.x = 40;
    assert.equal(sum(d, 30, DT, () => { f.crate.pos.x += .5; }), 0, 'a steady rope turns it 0, however the load moves');
    const reel = by => sum(d, 40, DT, () => { f.state.player.tether.restLength += by / 40; });
    const inward = reel(-20), outward = reel(20);
    t.diagnostic(`drawn radius ${d.radius.toFixed(3)}: 20 in turned off ${inward.toFixed(3)}, 20 out ${outward.toFixed(3)}`);
    near(inward, -20, '20 in');
    near(outward, 20, '20 out');
    assert.ok(Math.abs(inward + outward) < 1e-6, 'and it is back where it was');
    f.state.player.tether.active = false;
    f.state.combat.attachments.byId = {};
    near(sum(d, 120, 1 / 480), -40, 'a cut tail is wound all the way home');
    assert.equal(sum(d, 30), 0);

    const saved = await drumOf();
    catchLoad(saved.f, 90);
    saved.f.state.combat.attachments.byId.att_000007.createdTick -= 600;
    assert.equal(sum(saved, 30), 0, 'a line restored from a save is already out');

    const calm = await drumOf({ settings: { video: { motionReduce: true } } });
    catchLoad(calm.f, 90);
    assert.equal(sum(calm, 30, DT, () => { calm.f.state.player.tether.restLength -= .5; }), 0, 'reduced motion holds it still');
  });
}
