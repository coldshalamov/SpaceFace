// fh2-u-drift-kelp — a drifting kelp strand: rope a link and it is a heavy anchor you can
// swing around; fly through it and it drags.
//
// Live producers only. The strand comes off the real site cast (materializeAlienEcology →
// spawnKelpStrand), its stem is bound by the real tick onto the real physics owner's attachment
// constraint, and the Line is the real tetherGameplay latch through the combat kernel's
// attachment service — aimed the way a pilot aims, at a body the step grid offers. The
// swing is stepped by the real physics owner.
import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';

import { createSimulation } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay, isAttachable } from '../src/systems/tetherGameplay.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { ALIEN_SITES } from '../src/data/alienEcology.js';
import { FAUNA_SPECIES } from '../src/data/alienFauna.js';
import { handleAlienEcologyEvent, materializeAlienEcology, tickAlienEcology } from '../src/systems/alienEcology.js';
import { buildFaunaMesh } from '../src/render/faunaVisuals.js';

const REFINERY = ALIEN_SITES.closed_refinery; // sector_ceres_belt: two strands off the east face
const KELP = FAUNA_SPECIES.drift_kelp.kelp;
const DT = 1 / 60;

// The sim the Line already needs (combat kernel + attachments) with the world seams ecology
// runs through in world.js, and the physics owner the physics system installs as
// helpers.combatPhysics in the live game. Publish the step grid before each manual tether tick,
// as the core prelude does in flight.
async function boot() {
  const sim = createSimulation({ seed: 47, systems: [combat], updateOrder: [] });
  const state = sim.state;
  state.mode = 'flight';
  state.simTime = 100;
  state.world.currentSectorId = REFINERY.sectorId;
  state.settings.gameplay.tutorialHints = false;
  state.onboarding = { active: false, finished: true };
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 40 };
  const player = sim.helpers.spawnEntity({
    type: 'ship', isPlayer: true, team: 0, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0,
    radius: 8, mass: 16, hull: 100, hullMax: 100, collides: true, flags: {}, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, shape: 'ball', radius: 8, mass: 16, inertiaY: 3200 },
  });
  state.playerId = player.id;
  const native = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  sim.helpers.combatPhysics = native;
  const world = {
    state,
    bus: sim.bus,
    helpers: sim.helpers,
    registry: sim.registry,
    // The site's own frame: every body of the test lives in it.
    _toGlobal: (local) => ({ x: local.x, z: local.z }),
    _toLocal: (pos) => ({ x: pos.x, z: pos.z }),
    active: { dressing: [], pois: [] },
  };
  const denied = [];
  sim.bus.on('entity:killed', (p) => handleAlienEcologyEvent(world, 'entity:killed', p || {}));
  sim.bus.on('tether:latchDenied', (r) => denied.push(r));
  const tether = Object.create(tetherGameplay);
  tether.init(sim.registry.ctx);
  const kernel = getCombatKernel(sim.registry.ctx);

  materializeAlienEcology(world, { id: REFINERY.sectorId }, world.active, [REFINERY]);

  const h = {
    sim, state, world, player, native, tether, kernel, denied,
    bodies: () => state.entityList.filter((e) => e.alive !== false && e.data?.ecology?.speciesId === 'drift_kelp'),
    strand() {
      const root = h.bodies().find((e) => e.data.ecology.kelpRoot === true);
      const links = root.data.ecology.kelpLinks.map((id) => state.entities.get(id));
      return { root, links, tip: links[links.length - 1] };
    },
    step(ticks, each) {
      for (let i = 0; i < ticks; i += 1) {
        state.simTime += DT;
        state.tick += 1;
        tickAlienEcology(world, DT);
        native.syncFromEntities(state.entityList);
        if (each) each();
        buildStepSpatialQuery(state);
        tether.update(DT, state);
        native.step(DT, state.tick);
        kernel.attachments.updateTelemetryAndBreak();
      }
    },
    close() { sim.dispose(); },
  };
  return h;
}

const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const bearing = (root, p) => Math.atan2(p.pos.z - root.pos.z, p.pos.x - root.pos.x);

test('a strand spawns off a living site as one heavy rooted holdfast and a chain of light linked bodies', async () => {
  assert.ok(Object.values(ALIEN_SITES).some((site) => (site.faunaCast || {}).drift_kelp > 0),
    'a living sector casts the kelp');
  const h = await boot();
  try {
    const { root, links } = h.strand();
    const roots = h.bodies().filter((e) => e.data.ecology.kelpRoot === true);
    assert.equal(roots.length, REFINERY.faunaCast.drift_kelp, 'one root per cast slot');
    assert.equal(links.length, KELP.links);
    assert.equal(links.filter((e) => e && e.alive !== false).length, KELP.links);

    // Every body is free and its mass is density × r³: the holdfast about 150 hulls, a link
    // lighter than the hull. Mass decides who moves.
    const playerMass = resolvePhysicsBodySpec(h.player).mass;
    const rootMass = resolvePhysicsBodySpec(root).mass;
    assert.equal(root.physicsBody.dynamic, true);
    assert.equal(root.physicsBody.density, KELP.rootDensity);
    assert.ok(rootMass > 100 * playerMass, `the holdfast is heavy (${rootMass} against a ${playerMass} hull)`);
    for (const link of links) {
      assert.equal(link.physicsBody.dynamic, true);
      assert.equal(link.physicsBody.density, KELP.linkDensity);
      assert.ok(resolvePhysicsBodySpec(link).mass < playerMass, 'a link is lighter than the hull');
      assert.ok(link.physicsBody !== false && isAttachable(link, h.player.id, h.state),
        'a link is a body the ordinary Line can take');
      // A fauna wears no combat profile of its own: without the loose-mass tether socket the
      // attachment authority refuses every latch, tag or no tag.
      assert.equal(link.data.combatProfileId, 'combat_profile_tether_anchor');
      assert.equal(link.data.capturable, false, 'a link is a mass, never a cradle specimen');
    }

    // It lies as a strand: each link one spacing beyond the last, out from the root.
    let along = 0;
    for (const link of links) {
      along += KELP.spacing;
      const off = Math.hypot(link.pos.x - (root.pos.x + Math.cos(root.rot) * along),
        link.pos.z - (root.pos.z + Math.sin(root.rot) * along));
      assert.ok(off < KELP.spacing * 0.6, `link ${link.data.ecology.kelpIndex} lies on the strand (${off.toFixed(1)} WU off)`);
    }

    // The tick binds the stem: one rope between every neighbours, root to first link.
    h.step(4);
    assert.equal(root.data.ecology.kelpBound, KELP.links, 'every stem of the strand is bound');
    assert.ok(h.native.getAttachmentTelemetry({ attachmentId: `kelp:${root.id}:0` }), 'root → first link');
    assert.ok(h.native.getAttachmentTelemetry({ attachmentId: `kelp:${root.id}:${KELP.links - 1}` }), 'the last stem');

    // It is drawn as one line: a link's vertebra is turned along its stem and its cord reaches
    // the link before it, where the chain is now.
    const link = links[3];
    const parent = links[2];
    const mesh = buildFaunaMesh(link);
    assert.equal(mesh.name, 'SF_Fauna_drift_kelp');
    mesh.position.set(link.pos.x, 0, link.pos.z);
    mesh.rotation.y = -link.rot;
    mesh.userData.updateAuthoredMotion(link, 0, {}, h.state);
    mesh.updateMatrixWorld(true);
    const facing = mesh.children.find((c) => c.name === 'dk_facing');
    const cord = facing.children.find((c) => c.name === 'dk_cord');
    const stem = Math.atan2(link.pos.z - parent.pos.z, link.pos.x - parent.pos.x);
    // A +Y turn in three.js is clockwise seen in the game's XZ angle, hence both minus signs.
    const turned = -mesh.rotation.y - facing.rotation.y; // world yaw the vertebra points along
    let diff = Math.abs(turned - stem);
    if (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
    assert.ok(diff < 1e-6, `the vertebra lies along its stem (${diff.toExponential(1)} rad off)`);
    const farEnd = cord.localToWorld(new Vector3(0, 0.5, 0)); // the cord's far end, in the world
    assert.ok(Math.hypot(farEnd.x - parent.pos.x, farEnd.z - parent.pos.z) < 1e-6,
      'the cord ends on the link before it');
    const rootMesh = buildFaunaMesh(root);
    assert.equal(rootMesh.children.some((c) => c.name === 'dk_knot'), true, 'the holdfast is drawn');
    // The lit core domes out of the knot's surface (knot crown at 0.66R): it is the bright
    // point the holdfast is seen by, not geometry buried inside the opaque knot.
    const coreMesh = rootMesh.children.find((c) => c.name === 'dk_core');
    assert.ok(coreMesh, 'the holdfast wears its lit core');
    assert.ok(coreMesh.position.y + coreMesh.scale.y > KELP.rootRadius * 0.66,
      `the lit core clears the knot surface (crown ${(coreMesh.position.y + coreMesh.scale.y).toFixed(1)} of ${KELP.rootRadius} WU)`);

    // Rooted, not fixed: a knock worth three WU/s on the holdfast budges the whole strand
    // as one chain (its rooting spring brings it home over the seconds after).
    const before = { x: root.pos.x, z: root.pos.z };
    const tipBefore = { x: links[links.length - 1].pos.x, z: links[links.length - 1].pos.z };
    const knock = resolvePhysicsBodySpec(root).mass * 3;
    h.native.applyImpulse({ entityId: root.id, impulse: { x: knock, y: 0, z: 0 } });
    h.step(60);
    const moved = Math.hypot(root.pos.x - before.x, root.pos.z - before.z);
    assert.ok(moved > 0.5 && moved < 6,
      `the knock is a slow drift, not a launch (${moved.toFixed(1)} WU in a second)`);
    // The light links whip ahead of the heavy holdfast and settle back on their stems.
    const tipDx = links[links.length - 1].pos.x - tipBefore.x;
    assert.ok(tipDx > moved * 0.5,
      `the strand goes with it (tip ${tipDx.toFixed(1)} WU, holdfast ${moved.toFixed(1)} WU)`);
    assert.ok(dist(root, links[links.length - 1]) <= KELP.links * KELP.spacing + 40,
      'still one chain: every link is back on its stem');
  } finally { h.close(); }
});

test('the Line latches a link and a swing carries the ship about the root', async () => {
  const h = await boot();
  try {
    const { root, tip, links } = h.strand();
    const parentOfTip = links[links.length - 2];
    h.step(4);
    assert.equal(root.data.ecology.kelpBound, KELP.links, 'every stem of the strand is bound');

    // The ship parks just off the tip, on the far side from the root, and aims at the link —
    // the ordinary aimed throw. Nothing is locked or named: the step grid offers the
    // link and the Line tags what is under the aim.
    const hx = (root.pos.x - tip.pos.x) / dist(root, tip);
    const hz = (root.pos.z - tip.pos.z) / dist(root, tip);
    h.player.pos.x = tip.pos.x - hx * 40;
    h.player.pos.z = tip.pos.z - hz * 40;
    h.player.vel.x = 0; h.player.vel.z = 0;
    Object.assign(h.state.input, {
      aimWorld: { x: tip.pos.x, z: tip.pos.z }, aimIntentActive: true, autoAim: null,
      pointerScreen: { x: 0, y: 0, active: true }, moveX: 0, moveZ: 0,
    });
    h.step(8);
    assert.equal(h.state.masslineAcquisition?.selected?.targetId, tip.id, 'the Line tags the link');
    h.state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
    h.step(1);
    h.state.input.actions.tetherFire = false;
    h.step(2); // the latch lands on the press tick; the player's tether mirror follows
    assert.deepEqual(h.denied, [], 'nothing refuses the throw');
    assert.equal(h.state.player.tether.active, true, 'the rope takes');
    assert.equal(h.state.player.tether.targetId, tip.id, 'it takes the link, not the site');
    assert.ok(h.kernel.attachments.listForEntity(tip.id).some((row) => row.state === 'active'));

    // Swing: hold a tangential speed for three seconds. The chain and the Line answer.
    const start = bearing(root, h.player);
    let far = 0;
    let travelled = 0;
    let last = { x: h.player.pos.x, z: h.player.pos.z };
    const rootStart = { x: root.pos.x, z: root.pos.z };
    h.step(3 * 60, () => {
      far = Math.max(far, dist(root, h.player));
      travelled += Math.hypot(h.player.pos.x - last.x, h.player.pos.z - last.z);
      last = { x: h.player.pos.x, z: h.player.pos.z };
      const dx = h.player.pos.x - root.pos.x;
      const dz = h.player.pos.z - root.pos.z;
      const r = Math.hypot(dx, dz) || 1;
      // Tangent, counter-clockwise about the root.
      const tx = -dz / r, tz = dx / r;
      const gain = 0.08;
      h.native.applyImpulse({ entityId: h.player.id, impulse: {
        x: (tx * 70 - h.player.vel.x) * h.player.mass * gain, y: 0, z: (tz * 70 - h.player.vel.z) * h.player.mass * gain } });
    });
    const end = bearing(root, h.player);
    let swept = Math.abs(end - start);
    swept = swept > Math.PI ? Math.abs(swept - Math.PI * 2) : swept;
    assert.ok(swept > 0.4, `the ship swung about the root (${(swept * 180 / Math.PI).toFixed(0)}°)`);
    assert.ok(travelled > 80, `the ship moved (${travelled.toFixed(0)} WU)`);
    assert.ok(far <= KELP.links * KELP.spacing + 390,
      `the chain holds it to the root (${far.toFixed(0)} WU at most)`);
    assert.ok(Math.hypot(root.pos.x - rootStart.x, root.pos.z - rootStart.z) < 2,
      'the heavy holdfast barely moves: the ship circles, the anchor drifts less than two WU');
    assert.equal(h.state.player.tether.active, true, 'the Line holds through the swing');

    // The pulled chain still draws as one line: the tip's cord ends on the link before it.
    const mesh = buildFaunaMesh(tip);
    mesh.position.set(tip.pos.x, 0, tip.pos.z);
    mesh.rotation.y = -tip.rot;
    mesh.userData.updateAuthoredMotion(tip, 0, {}, h.state);
    mesh.updateMatrixWorld(true);
    const cord = mesh.children.find((c) => c.name === 'dk_facing').children.find((c) => c.name === 'dk_cord');
    const farEnd = cord.localToWorld(new Vector3(0, 0.5, 0));
    assert.ok(Math.hypot(farEnd.x - parentOfTip.pos.x, farEnd.z - parentOfTip.pos.z) < 1e-6,
      'the frond follows the chain it hangs on');
  } finally { h.close(); }
});

test('a link shot away severs the strand: the downstream chunk withers, the upstream half stays rooted', async () => {
  const h = await boot();
  try {
    const { root, links } = h.strand();
    const others = h.bodies().filter((e) => e.data.ecology.kelpRoot === true && e !== root);
    h.step(4);
    assert.equal(root.data.ecology.kelpBound, KELP.links, 'every stem bound before the cut');
    const dead = links[2];
    const upstream = links.slice(0, 2);
    const downstream = links.slice(3);
    const downstreamIds = new Set(downstream.map((e) => e.id));

    // The real death flow: combat emits entity:killed with this shape (src/combat/kernel.js),
    // the harness routes it to the ecology handler, and lifetime then retires the body.
    h.sim.bus.emit('entity:killed', {
      id: dead.id, killerId: h.player.id, type: dead.type,
      pos: { x: dead.pos.x, z: dead.pos.z }, impactorId: null,
    });
    h.world.helpers.removeEntity(dead.id, { immediate: true });

    // The dead link leaves kelpLinks at once; the chunk beyond it withers on a beat, not instantly.
    assert.ok(!root.data.ecology.kelpLinks.includes(dead.id), 'the dead link is pruned from kelpLinks at once');
    assert.deepEqual(root.data.ecology.kelpLinks, [...upstream.map((e) => e.id), ...downstream.map((e) => e.id)],
      'only the shot link is gone while the severed chunk withers');
    h.step(30); // half a second: inside the wither beat
    for (const e of downstream) assert.equal(e.alive !== false, true, 'the severed chunk still hangs for its beat');

    h.step(150); // well past the beat: 1.5 sim-seconds (90 ticks) plus margin
    assert.deepEqual(root.data.ecology.kelpLinks, upstream.map((e) => e.id),
      'kelpLinks is exactly the rooted upstream half');
    const liveIds = new Set(h.state.entityList.filter((e) => e.alive !== false).map((e) => e.id));
    for (const e of downstream) {
      assert.equal(liveIds.has(e.id), false, 'the severed chunk is gone: no towable orphan remains');
    }
    for (const e of upstream) {
      assert.equal(liveIds.has(e.id), true, 'the rooted upstream links stay');
      assert.ok(Number.isFinite(e.pos.x) && Number.isFinite(e.pos.z)
        && Number.isFinite(e.vel.x) && Number.isFinite(e.vel.z), 'upstream links stay finite');
    }
    // Stems: upstream stems live, the dead and downstream stems were cut as strays.
    assert.ok(h.native.getAttachmentTelemetry({ attachmentId: `kelp:${root.id}:0` }), 'root stem stands');
    assert.ok(h.native.getAttachmentTelemetry({ attachmentId: `kelp:${root.id}:1` }), 'upstream stem stands');
    assert.ok(!h.native.getAttachmentTelemetry({ attachmentId: `kelp:${root.id}:2` }),
      'the cut stem is gone');
    assert.ok(!h.native.getAttachmentTelemetry({ attachmentId: `kelp:${root.id}:5` }),
      'downstream stems are gone with the chunk');
    assert.equal(root.data.ecology.kelpBound, upstream.length, 'the bound count matches the rooted half');
    // Nothing leaks: the other strand is untouched, and no kelp body is left unaccounted for.
    assert.equal(h.bodies().length, 1 + upstream.length + (KELP.links + 1) * others.length,
      'one rooted strand, one whole strand, nothing else');
  } finally { h.close(); }
});

test('the holdfast shrugs off a small push, budges for a large one, and settles home', async () => {
  const h = await boot();
  try {
    const { root } = h.strand();
    h.step(30); // let the strand settle onto its stems
    assert.equal(root.data.ecology.kelpBound, KELP.links, 'every stem bound');
    const anchor = root.data.ecology.anchor;
    const mass = resolvePhysicsBodySpec(root).mass;
    const fromAnchor = () => Math.hypot(root.pos.x - anchor.x, root.pos.z - anchor.z);

    // A small push (0.15 WU/s on the holdfast): it does not move measurably.
    const start = fromAnchor();
    h.native.applyImpulse({ entityId: root.id, impulse: { x: mass * 0.15, y: 0, z: 0 } });
    let worst = start;
    h.step(120, () => { worst = Math.max(worst, fromAnchor()); });
    assert.ok(worst - start < 0.6,
      `a small push barely moves the holdfast (${(worst - start).toFixed(2)} WU off its rest)`);
    h.step(180); // let the rooting spring bring it fully home before the big shove

    // A large impulse (3 WU/s): the holdfast budges, then its rooting settles it home.
    h.native.applyImpulse({ entityId: root.id, impulse: { x: mass * 3, y: 0, z: 0 } });
    let budged = 0;
    h.step(180, () => { budged = Math.max(budged, fromAnchor()); });
    assert.ok(budged > 2, `a large shove budges the holdfast (${budged.toFixed(1)} WU)`);
    h.step(600); // ten sim-seconds: rooted, the drift dies out
    assert.ok(fromAnchor() < 1, `the holdfast settles home (${fromAnchor().toFixed(2)} WU off anchor)`);
    const speed = Math.hypot(root.vel.x, root.vel.z);
    assert.ok(speed < 0.5, `and it comes to rest (${speed.toFixed(2)} WU/s)`);
    assert.ok(Number.isFinite(root.pos.x) && Number.isFinite(root.pos.z)
      && Number.isFinite(root.vel.x) && Number.isFinite(root.vel.z), 'finite everywhere');
  } finally { h.close(); }
});

test('a hull that flies through a strand is dragged, and the strand never harms it', async () => {
  const h = await boot();
  try {
    const { root, links } = h.strand();
    const mid = links[Math.floor(links.length / 2)];
    h.step(4);
    // The ordinary way a pilot meets it: thrusting straight across the strand.
    const px = -Math.sin(root.rot), pz = Math.cos(root.rot);
    h.player.pos.x = mid.pos.x - px * 160;
    h.player.pos.z = mid.pos.z - pz * 160;
    const hullBefore = h.player.hull;
    let free = 0;
    let slowest = Infinity;
    let inside = false;
    const thrust = () => h.native.applyImpulse({ entityId: h.player.id, impulse: {
      x: (px * 90 - h.player.vel.x) * h.player.mass * 0.2, y: 0, z: (pz * 90 - h.player.vel.z) * h.player.mass * 0.2 } });
    // A second and a half of open thrust to reach cruise, then the crossing.
    h.step(90, thrust);
    free = Math.hypot(h.player.vel.x, h.player.vel.z);
    h.step(120, () => {
      thrust();
      const touching = links.some((link) => dist(link, h.player) < h.player.radius + link.radius + KELP.tanglePad);
      inside = inside || touching;
      if (touching) slowest = Math.min(slowest, Math.hypot(h.player.vel.x, h.player.vel.z));
    });
    assert.ok(inside, 'the hull went through the strand');
    assert.ok(free > 60, `cruise before the strand (${free.toFixed(0)} WU/s)`);
    assert.ok(slowest < free * 0.75,
      `the kelp drags a thrusting hull inside it (${slowest.toFixed(0)} of ${free.toFixed(0)} WU/s)`);
    assert.ok(slowest > 5, 'held and dragged, not stopped dead');
    assert.equal(h.player.hull, hullBefore, 'the strand never damages');
    const crossed = (h.player.pos.x - mid.pos.x) * px + (h.player.pos.z - mid.pos.z) * pz;
    assert.ok(crossed > 0, `the hull comes out the far side (${crossed.toFixed(0)} WU past the strand)`);
  } finally { h.close(); }
});
