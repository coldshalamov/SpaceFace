// The look of the haul: what a ship broken by a rock on the pilot's Rope is drawn as. The break is the real one
// (F on the Rope, Rapier contacts, the wreck owners' own order) and the body comes from the page's own selection.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { wreckIsHauled } from '../src/render/haulPresentation.js';
import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { SWING_HAUL_EVENTS, createSwingHaul } from '../src/render/masslineSwingTrace.js';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { captureReadyWreck, createVisualFactory, deadenPackagedHulkSteps, hulkExemplarSpecsForShips, updateHulkEmber,
  wreckPackagedFile } from '../src/render/visualFactory.js';
import { PLOW_RIM_STRENGTH } from '../src/render/forceLanguage/plowRim.js';
import { breakWithRock, swingThrough } from './helpers/rockBreak.mjs';

/** The hull's own surfaces, by the names and colours its shipped file gives them. */
function shippedBody(file) {
  const bytes = readFileSync('assets/ships/release/parts/' + file);
  const { materials } = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  const group = new THREE.Group();
  for (const row of materials) {
    const [r, g, b] = row.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1];
    const skin = new THREE.MeshStandardMaterial({ name: row.name });
    skin.color.setRGB(r, g, b);
    if (row.emissiveFactor) skin.emissive.setRGB(...row.emissiveFactor);
    group.add(new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), skin));
  }
  return group;
}

test('a Wasp broken by a rock on the Rope stays a Wasp: same hull, same length, its own paint, no lamp and no heat', async t => {
  const { state, foe, live, aboard, wrecks } = await breakWithRock(t, 'wasp_swarmer');
  assert.equal(foe.alive, false, 'the rock breaks it');
  assert.ok(aboard, 'and its wreck is on the rock');
  assert.equal(aboard.data.fracturePiece, undefined, 'a small ship you ram goes aboard whole; only a throw splits it');
  assert.equal(wreckPackagedFile(aboard), live, 'drawn as the very hull that was flying');
  assert.equal(wreckIsHauled(state, aboard), true, 'the page can tell it is on the haul');
  for (const loose of wrecks) if (loose !== aboard) assert.equal(wreckIsHauled(state, loose), false, 'the shard that flew off is not');

  // The page's own factory, with the hull prepared before the fight as a Swarm load prepares it.
  const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  const [spec] = hulkExemplarSpecsForShips([foe]);
  const flying = shippedBody(live), body = shippedBody(live);
  for (const _ of deadenPackagedHulkSteps(body)) { /* paced producer */ }
  assert.ok(captureReadyWreck(cache, live, spec, body, { assetId: live, residency: { key: live } }, cache.generation));
  const root = factory.build(aboard);
  const length = root.userData.hull.scale.x * 2 * spec.radius; // the prepared body was fitted two radii long
  assert.ok(Math.abs(length - 1.72 * foe.radius) < 0.5, `it is as long as it flew: ${length.toFixed(1)} WU`);
  // What the renderer does with a wreck on the haul.
  assert.equal(updateHulkEmber(root.userData.hulkEmber, Infinity), true, 'nothing is left to glow');
  const paint = (group, name) => group.children.find(node => node.material.name === name).material;
  for (const { material } of flying.children) {
    const dead = paint(root.userData.hull, material.name);
    assert.equal(dead.emissiveIntensity, 0, `${material.name} is out`);
  }
  const was = paint(flying, 'Material_Hull').color, is = paint(root.userData.hull, 'Material_Hull').color;
  const a = was.getHSL({}), b = is.getHSL({});
  assert.ok(Math.abs(a.h - b.h) < 0.02, 'its paint keeps its colour');
  assert.ok(is.r >= was.r * 0.6 && is.r < was.r, `and is only a bit darker: ${(is.r / was.r).toFixed(2)}`);
  cache.clear();
});

test('every enemy of the first four rounds that a thrown rock breaks is still drawn as itself', async t => {
  const kinds = new Set();
  for (let wave = 1; wave <= 4; wave++) {
    const plan = planWave({ mode: 'swarm', seed: SWARM_ARCADE_SEEDS.helios_core || 1, arenaId: 'helios_core', wave });
    for (const row of [...plan.packages, ...plan.swarm.roster]) kinds.add(row.enemyId);
  }
  assert.ok(kinds.has('wasp_swarmer'));
  const broke = [];
  for (const kind of kinds) {
    const { foe, live, aboard } = await breakWithRock(t, kind, { mass: 90, speed: 160 });
    if (foe.alive || !aboard) { broke.push(kind + ' (not carried)'); continue; }
    broke.push(kind);
    assert.equal(wreckPackagedFile(aboard), live, kind);
  }
  t.diagnostic(broke.join(', '));
  assert.ok(broke.filter(name => !name.includes('(')).length >= 2, broke.join(', '));
});

/** The page's effects over a simulation, hearing what its bus says. */
function pageOver(state, bus) {
  state.render = { ...state.render, scene: new THREE.Scene() };
  const fx = Object.create(vfx);
  fx.init({ state, bus, helpers: { player: () => state.entities.get(state.playerId) } });
  return fx;
}

/**
 * Swing a body with `aboard` wrecks on it round the pilot through the effects' own update, at the given picture
 * lengths, and read the trail it draws. `hit` is when it is knocked straight at the pilot.
 */
function swungTrail({ speed, aboard = 0, seconds = 1, pictures = [1 / 15], radius = 70, reduced = false, hit = Infinity }) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12 };
  const ball = { id: 2, type: 'asteroid', alive: true, pos: { x: radius, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12 };
  const state = { playerId: 1, simTime: 0, tick: 0,
    player: { tether: { active: true, targetId: 2 }, remoteMassline: { active: false } },
    entities: new Map([[1, player], [2, ball]]), entityList: [player, ball],
    settings: { video: { particleQuality: 'low', motionReduce: reduced }, accessibility: {} } };
  const bus = createBus(), fx = pageOver(state, bus), lights = [];
  if (aboard) bus.emit('haul:grew', { count: aboard, coreId: 2, memberId: 3, x: 0, z: 0, dirX: 1, dirZ: 0, radius: 12, lumpRadius: 12 + aboard * 3, victimId: null });
  for (let now = 0, i = 0; now < seconds; i++) {
    const dt = pictures[i % pictures.length];
    now += dt;
    const angle = Math.min(now, hit) * speed / radius, out = radius - Math.max(0, now - hit) * speed / 2;
    Object.assign(ball.pos, { x: Math.cos(angle) * out, z: Math.sin(angle) * out });
    Object.assign(ball.vel, now < hit ? { x: -Math.sin(angle) * speed, z: Math.cos(angle) * speed }
      : { x: -Math.cos(angle) * speed / 2, z: -Math.sin(angle) * speed / 2 });
    fx._t = now;
    fx._updateMasslineSwingTrace(dt);
    const { colors } = fx._masslineSwingTrace.scratch;
    lights.push({ now, light: fx._masslineSwingTrace.mesh.visible ? colors[3] + colors[4] + colors[5] : 0 });
  }
  const read = { ...readTrail(fx), ball: { ...ball.pos }, lights };
  fx.destroy();
  return read;
}

/** The ribbon as drawn now: its spine from the ball back, how long it is and how sharply it turns. */
function readTrail(fx) {
  const { mesh, scratch } = fx._masslineSwingTrace;
  const spine = [];
  // Two quads a piece, newest first; the spine is the second corner at the near end and the fourth at the far one.
  const point = o => ({ x: scratch.positions[o], z: scratch.positions[o + 2], light: scratch.colors[o] + scratch.colors[o + 1] + scratch.colors[o + 2],
    red: scratch.colors[o], green: scratch.colors[o + 1], blue: scratch.colors[o + 2] });
  for (let o = 0; o < scratch.indexCount * 2; o += 24) {
    const wide = Math.hypot(scratch.positions[o] - scratch.positions[o + 3], scratch.positions[o + 2] - scratch.positions[o + 5]) * 2;
    if (!spine.length) spine.push({ ...point(o + 3), wide });
    spine.push({ ...point(o + 9),
      wide: Math.hypot(scratch.positions[o + 6] - scratch.positions[o + 9], scratch.positions[o + 8] - scratch.positions[o + 11]) * 2 });
  }
  const read = { visible: mesh.visible, spine, corner: 0, swept: 0, length: 0 };
  for (let i = 1; i < spine.length; i++) {
    read.length += Math.hypot(spine[i].x - spine[i - 1].x, spine[i].z - spine[i - 1].z);
    if (i < 2) continue;
    const [a, b, c] = [spine[i - 2], spine[i - 1], spine[i]];
    const turn = Math.abs(Math.atan2((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x),
      (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)));
    read.corner = Math.max(read.corner, turn * 180 / Math.PI);
    read.swept += turn * 180 / Math.PI;
  }
  return read;
}

test('at 15 pictures a second the trail behind the ball is a curve, however unevenly the pictures come', () => {
  for (const pictures of [[1 / 15], [0.1, 0.033, 0.066, 0.05, 0.083, 0.033, 0.1]]) {
    for (const radius of [45, 70, 90]) {
      const trail = swungTrail({ speed: 190, aboard: 8, pictures, radius });
      assert.ok(trail.spine.length > 20, 'there is a trail');
      assert.ok(trail.corner < 4, `its sharpest corner is ${trail.corner.toFixed(1)} degrees at ${radius} WU`);
      for (const at of trail.spine) assert.ok(Math.abs(Math.hypot(at.x, at.z) - radius) < 0.3, 'and it lies on the path flown');
    }
  }
});

test('the trail is full at the ball, gone within half a turn, and nothing on a slow tow', () => {
  const heavy = swungTrail({ speed: 190, aboard: 8 });
  const [head] = heavy.spine, tail = heavy.spine.at(-1);
  assert.ok(Math.hypot(head.x - heavy.ball.x, head.z - heavy.ball.z) < 0.01, 'it starts at the ball');
  for (let i = 1; i < heavy.spine.length; i++) {
    assert.ok(heavy.spine[i].wide <= heavy.spine[i - 1].wide + 1e-4 && heavy.spine[i].light <= heavy.spine[i - 1].light + 1e-4,
      'widest and brightest at the ball, and only ever less behind it');
  }
  assert.ok(tail.light < head.light * 0.02, 'it ends in nothing');
  assert.ok(swungTrail({ speed: 260, aboard: 8, radius: 40 }).swept <= 181, 'half a turn is the end of it on the tightest swing');
  const slower = swungTrail({ speed: 70, aboard: 8 });
  assert.ok(heavy.length > slower.length * 1.3, `speed lengthens it: ${heavy.length.toFixed(0)} against ${slower.length.toFixed(0)}`);
  for (const aboard of [0, 8]) assert.equal(swungTrail({ speed: 44, aboard }).visible, false, `a slow tow with ${aboard} aboard leaves nothing`);
  assert.ok(swungTrail({ speed: 190, aboard: 8, reduced: true }).length < heavy.length * 0.6, 'reduced motion shortens it');
});

test('a light core gains weight up to the pilot share and slows over a sustained swing', async t => {
  const means = [];
  for (const ships of [0, 8]) {
    const speeds = [];
    const { state, rock } = await swingThrough(t, { mass: 10, ships, each: ({ state }, ball) => {
      const pilot = state.entities.get(state.playerId);
      speeds.push(Math.hypot(ball.vel.x - pilot.vel.x, ball.vel.z - pilot.vel.z));
    } });
    assert.equal(state.entities.get(state.playerId).mass, 18);
    if (ships) assert.ok(state.haul.ships.length >= 6, 'the light load reached its weight cap');
    assert.equal(rock.physicsBody.mass, ships ? 13.5 : 10);
    // One instant of a swing says little: take the pace of its last 80 ticks.
    means.push(speeds.slice(-80).reduce((sum, v) => sum + v, 0) / 80);
  }
  const [bare, loaded] = means;
  t.diagnostic(`light core: ${bare.toFixed(1)} WU/s bare, ${loaded.toFixed(1)} at the weight cap`);
  assert.ok(loaded < bare * 0.95, 'the loaded light core swings slower');
});

test('in a real swing every wreck aboard makes the trail warmer, wider and longer, and never fainter', async t => {
  const seen = [];
  for (const ships of [0, 8]) {
    let fx, last = null;
    const { state, rock } = await swingThrough(t, { ships, mass: 30, speed: 205,
      before: sim => { fx = pageOver(sim.state, sim.bus); },
      each: ({ state: now }, ball) => {
        fx._t += 1 / 60;
        fx._updateMasslineSwingTrace(1 / 60);
        last = now.player.tether.targetId === ball.id ? readTrail(fx) : last;
      } });
    assert.equal(state.haul.ships.length, ships);
    assert.equal(rock.physicsBody.mass, 30, 'a core above the pilot share gains no held mass');
    seen.push(last);
    const [{ red, green, blue, wide, light }] = last.spine;
    t.diagnostic(`${ships} aboard, body ${rock.physicsBody.mass}: ${last.length.toFixed(0)} long, ${wide.toFixed(1)} wide, `
      + `light ${light.toFixed(2)} (${[red, green, blue].map(v => v.toFixed(2)).join('/')})`);
    fx.destroy();
  }
  const [bare, full] = seen, [b] = bare.spine, [f] = full.spine;
  assert.ok(b.blue > b.green && b.green > b.red * 1.5, 'a bare rock leaves it the blue of the Rope');
  assert.ok(f.red > f.green * 2 && f.green > f.blue * 2, 'a full haul leaves it orange');
  assert.ok(f.wide > b.wide * 2, `wider: ${f.wide.toFixed(1)} against ${b.wide.toFixed(1)}`);
  assert.ok(full.length > bare.length, `longer: ${full.length.toFixed(0)} against ${bare.length.toFixed(0)}`);
  assert.ok(f.light >= b.light, `and no fainter: ${f.light.toFixed(2)} against ${b.light.toFixed(2)}`);
});

test('from the first wreck to the last the trail is a colour, never the tan between blue and orange', () => {
  let red = 0;
  for (let aboard = 0; aboard <= 8; aboard++) {
    const [head] = swungTrail({ speed: 190, aboard, seconds: 2 }).spine;
    const most = Math.max(head.red, head.green, head.blue), least = Math.min(head.red, head.green, head.blue);
    assert.ok(1 - least / most > 0.5, `${aboard} aboard: ${(1 - least / most).toFixed(2)} of full colour`);
    assert.ok(head.red > red, `${aboard} aboard is warmer than ${aboard - 1}`);
    red = head.red;
  }
});

test('a wreck knocked off cools the trail, and what flies off or bursts takes its weight with it', () => {
  const haul = createSwingHaul(), hear = (event, p, pilot = 1) => SWING_HAUL_EVENTS[event](haul, p, pilot);
  hear('haul:grew', { coreId: 2, count: 5 });
  hear('haul:shed', { count: 3 });
  assert.deepEqual(haul, { coreId: 2, count: 2 });
  hear('tether:rebound', { ownerId: 9, previousTargetId: 2, targetId: 4 });
  assert.equal(haul.coreId, 2, 'another ship\'s line says nothing about it');
  hear('tether:rebound', { ownerId: 1, previousTargetId: 2, targetId: 3 });
  assert.equal(haul.coreId, 3, 'the Rope kept the wreck of what carried it');
  hear('haul:grew', { coreId: 7, count: 1 });
  hear('haul:burst', { coreId: 3 });
  assert.deepEqual(haul, { coreId: 7, count: 1 }, 'the end of the one thrown before says nothing about it');
  hear('haul:caught', { coreId: 3, count: 2 });
  assert.deepEqual(haul, { coreId: 3, count: 2 }, 'caught again, all of it');
  hear('haul:dropped', { coreId: 3, count: 2 });
  assert.deepEqual(haul, { coreId: null, count: 0 });
});

test('a hit that stops the swing dead lets the trail thin out into it', () => {
  for (const [rate, most] of [[60, 0.35], [20, 0.7]]) {
    const { lights } = swungTrail({ speed: 190, aboard: 8, pictures: [1 / rate], seconds: 1.2, hit: 0.8 });
    const at = lights.findIndex(row => row.now >= 0.8);
    for (let i = at; i < lights.length; i++) {
      assert.ok(lights[i - 1].light - lights[i].light < lights[at - 1].light * most, `no picture of ${rate} a second cuts it off`);
    }
    assert.ok(lights.find(row => row.now > 1).light < lights[at - 1].light * 0.05, 'and a fifth of a second later it is out');
  }
});

test('a fast screen draws the same trail as a slow one', () => {
  const slow = swungTrail({ speed: 190, aboard: 8 }), fast = swungTrail({ speed: 190, aboard: 8, pictures: [1 / 240] });
  assert.ok(Math.abs(slow.length - fast.length) < 25, `${slow.length.toFixed(0)} WU at 15 pictures, ${fast.length.toFixed(0)} at 240`);
});

test('every ship on the ball, and the ball under them, wears the lit edge until it is let go of for good', async t => {
  let fx;
  const bodies = new Map(), mark = id => bodies.get(id)?.userData.powerPlowRim || 0;
  const { state, rock } = await swingThrough(t, { ships: 4,
    before: ({ state: live, bus }) => { fx = pageOver(live, bus); live.render.meshes = bodies; },
    each: ({ state: live }) => {
      for (const e of live.entityList) if (!bodies.has(e.id)) {
        const root = new THREE.Group();
        root.add(new THREE.Mesh());
        bodies.set(e.id, root);
      }
      if (!live.haul.ships.length) assert.equal(mark(live.player.tether.targetId), 0, 'a bare rock is only a rock');
      fx._updateHaulRims();
    } });
  // One swing can break two at once, so ask the haul how many it holds.
  const aboard = state.haul.ships.map(s => s.id);
  assert.ok(aboard.length >= 4, `${aboard.length} aboard`);
  for (const id of [...aboard, rock.id]) {
    assert.equal(mark(id), PLOW_RIM_STRENGTH, 'a body on the haul');
    assert.equal(bodies.get(id).children[0].userData.powerPlowRim, PLOW_RIM_STRENGTH, 'on the hull it draws');
  }
  for (const [id] of bodies) if (id !== rock.id && !aboard.includes(id)) assert.equal(mark(id), 0, 'and nothing else');

  // Its real hull can arrive a few pictures after the wreck does.
  const late = bodies.get(aboard[0]);
  late.add(new THREE.Mesh());
  fx._updateHaulRims();
  assert.equal(late.children[1].userData.powerPlowRim, PLOW_RIM_STRENGTH, 'a hull that came late wears it too');

  // Let go: it is still one ball until it bursts.
  state.player.tether = { ...state.player.tether, active: false, targetId: null };
  fx._haulThrownId = rock.id;
  fx._updateHaulRims();
  assert.equal(mark(rock.id), PLOW_RIM_STRENGTH, 'the ball in the air');
  for (const id of aboard) state.entities.get(id).collides = true;
  fx._haulThrownId = null;
  assert.equal(fx._updateHaulRims(), 0, 'burst, nothing is marked');
  for (const id of [...aboard, rock.id]) assert.equal(mark(id), 0);
  fx.destroy();
});
