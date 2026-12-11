// fh2-u-weather-front — an announced rock stream crossing the Vesta Forge haul lane.
// The front is pure saved-clock geometry in the one weather system; surge spawns twelve
// real rock bodies whose collisions are the ordinary physics:impact → collisionConsequences
// path. The player hull takes the knock (the shipped invariant: no contact hull damage to
// the player); a chasing NPC ship in the stream takes the hull damage — baiting one in is
// the counterplay the brief asks for.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import { fields } from '../src/systems/fields.js';
import { combat } from '../src/systems/combat.js';
import { FIELD_FLAGS } from '../src/data/fields.js';
import {
  ROCK_STREAM_FRONT,
  rockStreamFrontAt,
  rockStreamRockSlots,
} from '../src/data/environmentalMachinery.js';
import { mountIonStormHud } from '../src/ui/ionStormHud.js';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { terrainAnchors } from '../src/systems/terrainAnchors.js';

const LONG = { timeout: 180_000 };
const FRONT = ROCK_STREAM_FRONT;
const SURGE_START = FRONT.phaseOffsetS + FRONT.cycle.warningS; // 45 — cycle 0 surge opens

function bootLight(simTime) {
  const sim = createSimulation({ seed: 4242, systems: [environmentalMachinery] });
  const state = sim.state;
  state.mode = 'flight';
  state.world.currentSectorId = FRONT.sectorId;
  state.world.activeSector = { stations: [], pois: [] };
  const c = FRONT.globalCenter;
  const player = sim.spawn({
    type: 'ship', team: 'player', pos: { x: c.x, z: c.z }, radius: 8, mass: 60,
    hull: 100, hullMax: 100,
    physicsBody: { dynamic: true, mass: 60, radius: 8, shape: 'ball' }, data: {},
  });
  state.playerId = player.id;
  state.simTime = simTime;
  state.tick = Math.round(simTime * 60);
  const events = { toast: [], phase: [], hazardEnter: [], hazardExit: [] };
  sim.bus.on('toast', (p) => events.toast.push(p));
  sim.bus.on('environmentalMachinery:phaseChanged', (p) => { if (p.role === 'rock_stream') events.phase.push(p); });
  sim.bus.on('hazard:enter', (p) => { if (p.zoneId === FRONT.id) events.hazardEnter.push(p); });
  sim.bus.on('hazard:exit', (p) => { if (p.zoneId === FRONT.id) events.hazardExit.push(p); });
  const owner = sim.registry.get('environmentalMachinery');
  const drive = (ticks) => {
    for (let i = 0; i < ticks; i++) {
      state.tick += 1;
      state.simTime += 1 / 60;
      owner.update(1 / 60, state);
    }
  };
  const rocks = () => state.entityList.filter((e) => e.data?.rockStreamKey);
  return { sim, state, owner, player, events, drive, rocks };
}

test('the front announces in warning, spawns its bounded pass in surge, and leaves no orphans', () => {
  const previous = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  try {
    // One second before cycle 0's warning opens (offset 35).
    const h = bootLight(FRONT.phaseOffsetS - 1);
    h.drive(120); // crosses into warning
    assert.ok(h.events.phase.some((p) => p.previous === 'calm' && p.phase === 'warning'),
      `warning transition published: ${JSON.stringify(h.events.phase)}`);
    assert.ok(h.events.toast.some((p) => p.text.includes('Rock stream') && p.text.includes('north-east')),
      `the announcement speaks the heading: ${JSON.stringify(h.events.toast)}`);
    assert.equal(h.rocks().length, 0, 'warning announces before any rock flies');

    // Tick until the surge pass exists, then read the spawn geometry against the pure front.
    let guard = 0;
    while (h.rocks().length === 0 && guard++ < 60 * 30) h.drive(1);
    assert.equal(h.rocks().length, FRONT.rockCount, 'one bounded pass of real rock bodies');
    const at = rockStreamFrontAt(h.state.simTime);
    assert.equal(at.phase, 'surge');
    for (const rock of h.rocks()) {
      assert.equal(rock.type, 'asteroid');
      assert.equal(rock.collides, true);
      assert.equal(rock.physicsBody.dynamic, true);
      const vx = Number(rock.vel.x);
      const vz = Number(rock.vel.z);
      const speed = Math.hypot(vx, vz);
      assert.ok(Math.abs(speed - FRONT.speed) <= FRONT.speed * 0.15,
        `rock flies at front speed (got ${speed.toFixed(1)} vs ${FRONT.speed})`);
      assert.ok(Math.abs(vx / speed - FRONT.dir.x) < 0.01 && Math.abs(vz / speed - FRONT.dir.z) < 0.01,
        'rock flies along the announced heading');
      const dx = rock.pos.x - FRONT.globalCenter.x;
      const dz = rock.pos.z - FRONT.globalCenter.z;
      const along = dx * FRONT.dir.x + dz * FRONT.dir.z - at.centerAlong;
      const lateral = dx * FRONT.perp.x + dz * FRONT.perp.z;
      assert.ok(Math.abs(along) <= FRONT.bandDepth / 2 + 45, `rock inside the band along (${along})`);
      assert.ok(Math.abs(lateral) <= FRONT.bandWidth / 2 + 45, `rock inside the band across (${lateral})`);
    }

    // The player parked on the lane centre is crossed by the band: enter, then no duplicates.
    h.drive(60 * 10);
    assert.equal(h.rocks().length, FRONT.rockCount, 'no reminting while the pass flies');
    assert.ok(h.events.hazardEnter.length >= 1, 'crossing the band speaks through the hazard boundary');

    // A rock spent mid-pass (mined out, broken) is never reminted this pass.
    const spent = h.rocks()[0];
    spent.alive = false;
    h.drive(120);
    assert.equal(h.rocks().filter((e) => e.alive !== false).length, FRONT.rockCount - 1);

    // Save/load mid-front: a fresh system instance adopts the restored bodies, no duplicates.
    h.owner.init({ state: h.state, bus: h.sim.bus, registry: h.sim.registry, helpers: h.sim.helpers });
    h.drive(120);
    assert.equal(h.rocks().filter((e) => e.alive !== false).length, FRONT.rockCount - 1,
      'restored bodies are adopted, not duplicated');

    // Leaving the sector retires the pass — no orphan bodies behind.
    h.state.world.currentSectorId = 'sector_veil_nebula';
    h.drive(10);
    assert.equal(h.rocks().filter((e) => e.alive !== false).length, 0, 'sector exit leaves no live rocks');

    // The next pass on the saved clock flies again, whole.
    h.state.world.currentSectorId = FRONT.sectorId;
    h.state.simTime = FRONT.phaseOffsetS + FRONT.cycle.warningS + FRONT.cycle.surgeS + FRONT.cycle.calmS + FRONT.cycle.warningS + 2;
    h.state.tick = Math.round(h.state.simTime * 60);
    h.drive(120);
    assert.equal(h.rocks().filter((e) => e.alive !== false).length, FRONT.rockCount, 'next pass flies whole');

    // Calm retires it.
    h.state.simTime += FRONT.cycle.surgeS + 2;
    h.drive(120);
    assert.equal(h.rocks().filter((e) => e.alive !== false).length, 0, 'calm leaves no live rocks');
    h.sim.dispose();
  } finally {
    FIELD_FLAGS.enabled = previous;
  }
});

test('the ion-storm HUD carries the rock-stream heading line and the blackout is unchanged', () => {
  const nodes = [];
  const classes = new Set();
  const doc = {
    createElement() {
      const n = { hidden: false, textContent: '', className: '', setAttribute() {}, remove() {} };
      nodes.push(n);
      return n;
    },
  };
  const rail = { appendChild() {} };
  const root = {
    ownerDocument: doc, appendChild() {}, querySelector: () => rail,
    classList: {
      toggle(c, on) { on ? classes.add(c) : classes.delete(c); },
      remove(c) { classes.delete(c); },
    },
  };
  const lane = FRONT.globalCenter;
  const state = {
    mode: 'flight', simTime: SURGE_START - 5, playerId: 1,
    world: { currentSectorId: FRONT.sectorId },
    entities: new Map([[1, { id: 1, alive: true, pos: { x: lane.x, z: lane.z }, flags: {} }]]),
    ui: {},
  };
  const hud = mountIonStormHud(root, state);
  const frontCaption = nodes[2];
  hud.update();
  assert.equal(frontCaption.hidden, false, 'warning shows the front line');
  assert.ok(frontCaption.textContent.includes('ROCK STREAM'), frontCaption.textContent);
  assert.ok(frontCaption.textContent.includes('NORTH-EAST'), frontCaption.textContent);
  assert.ok(frontCaption.textContent.includes('FORGE HAUL LANE'), frontCaption.textContent);
  assert.equal(classes.has('sf-ion-blackout'), false, 'a rock stream is not an ion blackout');

  state.simTime = SURGE_START + 3;
  hud.update();
  assert.ok(frontCaption.textContent.includes('crossing now'), frontCaption.textContent);

  state.simTime = SURGE_START + FRONT.cycle.surgeS + 5;
  hud.update();
  assert.equal(frontCaption.hidden, true, 'calm hides the front line');

  // The ion caption node stays the scoped blackout line it always was.
  assert.ok(nodes[1].textContent.includes('ION FRONT'), nodes[1].textContent);
  hud.destroy();
});

test('stream rocks strike a chasing NPC for hull damage and knock the player on the real physics path', LONG, async () => {
  const previous = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  const simTime = SURGE_START; // surge opens; band centre 675 WU off the lane
  const slots = rockStreamRockSlots(0);
  const onRockLine = (slot, along) => ({
    x: FRONT.globalCenter.x + FRONT.dir.x * along + FRONT.perp.x * slot.across,
    z: FRONT.globalCenter.z + FRONT.dir.z * along + FRONT.perp.z * slot.across,
  });
  const piratePos = onRockLine(slots[0], -250);
  const playerPos = onRockLine(slots[5], -100);
  let host;
  try {
    host = await bootRealPath({
      seed: 2701,
      systems: [
        'actions', 'flightV3', environmentalMachinery, fields, 'physics',
        terrainAnchors, 'collisionConsequences', combat,
      ],
      hulls: [
        { hullId: 'ship_kestrel', pos: playerPos, rot: 0, isPlayer: true, factionId: 'faction_free' },
        { hullId: 'ship_kestrel', pos: piratePos, rot: 0, isPlayer: false, team: 1, factionId: 'faction_pirates' },
      ],
    });
    const state = host.state;
    const player = host.player;
    const pirate = host.hulls[1];
    pirate.data = { ...(pirate.data || {}), hostile: true, role: 'attacker' };
    // Same dressing calm-world collision tests use: no shield pool to absorb the blow,
    // so the routed impact damage is observable on the hull it was dealt to.
    pirate.shield = 0;
    pirate.shieldMax = 0;
    const pirateHull0 = pirate.hull;
    const playerHull0 = player.hull;
    const impacts = [];
    const consequences = [];
    host.bus.on('physics:impact', (p) => {
      const a = state.entities.get(p.aId);
      const b = state.entities.get(p.bId);
      const rock = a?.data?.rockStreamKey ? a : b?.data?.rockStreamKey ? b : null;
      const other = rock === a ? b : rock === b ? a : null;
      if (rock && other) impacts.push({ rockId: rock.id, otherId: other.id, otherType: other.type });
    });
    host.bus.on('combat:collisionConsequence', (r) => consequences.push({
      targetId: r.targetId, impactDamage: r.impactDamage, uncaused: r.uncaused,
    }));
    const pinClock = () => {
      state.world.currentSectorId = FRONT.sectorId;
      state.simTime = simTime;
    };
    host.step(1, { before: pinClock });
    const rocks = state.entityList.filter((e) => e.data?.rockStreamKey);
    assert.equal(rocks.length, FRONT.rockCount, 'the surge pass spawns on the real runtime');
    host.assertBodies([player, pirate], 'stream actors');

    // Hull regenerates over a long soak, so the evidence is the lowest hull the impact
    // bill left behind, sampled every tick — plus the routed consequence receipt.
    let pirateHullMin = pirateHull0;
    const done = () => pirateHullMin < pirateHull0
      && impacts.some((i) => i.otherId === player.id);
    host.step(2400, {
      before: pinClock,
      after: () => {
        if (pirate.hull < pirateHullMin) pirateHullMin = pirate.hull;
        return done() ? false : undefined;
      },
    });

    const pirateHit = impacts.find((i) => i.otherId === pirate.id);
    assert.ok(pirateHit, `a stream rock physically struck the chasing NPC (impacts: ${JSON.stringify(impacts)})`);
    assert.ok(pirateHullMin < pirateHull0,
      `the chasing NPC took hull damage from the rock (hull ${pirateHull0} -> min ${pirateHullMin}, end ${pirate.hull})`);
    assert.ok(
      consequences.some((r) => r.targetId === pirate.id && r.impactDamage > 0),
      `collision consequences routed the damage with existing attribution: ${JSON.stringify(consequences)}`,
    );
    assert.ok(impacts.some((i) => i.otherId === player.id),
      'a stream rock struck the player ship on the same path');
    // The shipped invariant: contact never costs the PLAYER hull (masslineImpactDamage);
    // the knock is real, the hull bill is not — hurting pirates is the counterplay.
    assert.equal(player.hull, playerHull0, 'player hull is never billed for contact');
    assert.equal(host.proof().backend, 'rapier-dynamic', 'this ran on the real physics authority');
  } finally {
    host?.dispose();
    FIELD_FLAGS.enabled = previous;
  }
});
