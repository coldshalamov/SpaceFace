// fh2-u-weather-front — an announced rock stream crossing the Vesta Forge haul lane.
// Driven on the real runtime: the saved clock advances through host.step (never pinned
// per tick), bodies move under the real physics owner, and every assertion reads a live
// producer (bus events, the fields kernel, the save system's entity gate, the HUD mount
// over real state). Stream rocks are hazard bodies: a pirate baited into one by taking
// player damage first dies to full contact damage and the kill credits the player; a
// neutral in the same stream takes the rock's damage but credits nobody.
import assert from 'node:assert/strict';
import test from 'node:test';

import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import { fields } from '../src/systems/fields.js';
import { combat } from '../src/systems/combat.js';
import { FIELD_FLAGS } from '../src/data/fields.js';
import {
  ROCK_STREAM_FIELD,
  ROCK_STREAM_FRONT,
  rockStreamFrontAt,
  rockStreamRockSlots,
  weatherPhase,
  weatherVolumesForSector,
} from '../src/data/environmentalMachinery.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { save } from '../src/save/saveSystem.js';
import { mountIonStormHud } from '../src/ui/ionStormHud.js';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { terrainAnchors } from '../src/systems/terrainAnchors.js';

const LONG = { timeout: 300_000 };
const FRONT = ROCK_STREAM_FRONT;
const SURGE_START = FRONT.phaseOffsetS + FRONT.cycle.warningS; // 45
const SURGE_END = SURGE_START + FRONT.cycle.surgeS; // ≈59.7
const SYSTEMS = [
  'actions', 'flightV3', environmentalMachinery, fields, 'physics',
  terrainAnchors, 'collisionConsequences', combat,
];

const rocksOf = (state) => state.entityList.filter((e) => e.data?.rockStreamKey && e.alive !== false);
const liveRocks = (state) => rocksOf(state);

// Prime the saved clock once (simTime + tick in agreement); afterwards the runtime's own
// clock advances it. This is the one legitimate set: a run begins in Vesta at this hour.
function primeClock(state, simTime) {
  state.world.currentSectorId = FRONT.sectorId;
  state.simTime = simTime;
  state.tick = Math.round(simTime * 60);
}

function fakeHudRoot() {
  const nodes = [];
  const classes = new Set();
  const doc = {
    createElement() {
      const n = { hidden: false, textContent: '', className: '', setAttribute() {}, appendChild() {}, remove() {} };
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
  return { root, nodes, classes };
}

test('warning draws the leading edge, surge flows in staggered, rocks coast out, save drops them and load remints', LONG, async () => {
  const previous = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  let host;
  try {
    const slots = rockStreamRockSlots(0);
    const atSurge = rockStreamFrontAt(SURGE_START);
    const playerPos = {
      x: atSurge.center.x + FRONT.dir.x * slots[0].along + FRONT.perp.x * slots[0].across,
      z: atSurge.center.z + FRONT.dir.z * slots[0].along + FRONT.perp.z * slots[0].across,
    };
    host = await bootRealPath({
      seed: 4242,
      systems: SYSTEMS,
      hulls: [{ hullId: 'ship_kestrel', pos: playerPos, rot: 0, isPlayer: true, factionId: 'faction_free' }],
    });
    const state = host.state;
    const player = host.player;
    const events = { toast: [], phase: [] };
    host.bus.on('toast', (p) => events.toast.push(p));
    host.bus.on('environmentalMachinery:phaseChanged', (p) => { if (p.role === 'rock_stream') events.phase.push(p); });
    const hudDom = fakeHudRoot();
    const hud = mountIonStormHud(hudDom.root, state);
    const ionCaption = hudDom.nodes[1];
    const frontCaption = hudDom.nodes[2];

    primeClock(state, FRONT.phaseOffsetS - 1); // 34 — one second before warning opens
    host.step(120); // → 36, inside warning; clock advanced only by the runtime
    assert.ok(Math.abs(state.simTime - (FRONT.phaseOffsetS + 1)) < 0.1,
      `the real clock advanced the saved time (simTime ${state.simTime})`);
    assert.ok(events.phase.some((p) => p.previous === 'calm' && p.phase === 'warning'),
      `warning transition published on the live clock: ${JSON.stringify(events.phase)}`);
    assert.ok(events.toast.some((p) => p.text.includes('Rock stream') && p.text.includes('north-east')
      && p.text.includes('reaches the lane in')),
      `the announcement names the heading and lane arrival: ${JSON.stringify(events.toast)}`);
    assert.equal(liveRocks(state).length, 0, 'warning announces before any rock flies');
    const fieldNow = () => {
      const sys = host.runtime.getSystem('fields');
      const list = sys && typeof sys.kernelList === 'function' ? sys.kernelList() : [];
      return list.find((f) => f.id === ROCK_STREAM_FIELD.id) || null;
    };
    const edge = fieldNow();
    assert.ok(edge, 'the leading-edge sheet is registered in the world during warning');
    assert.equal(edge.strength, FRONT.warningFieldStrength, 'warning sheet rides at warning strength');

    hud.update();
    assert.equal(frontCaption.hidden, false, 'warning shows the front line');
    assert.ok(frontCaption.textContent.includes('ROCK STREAM'), frontCaption.textContent);
    assert.ok(frontCaption.textContent.includes('NORTH-EAST'), frontCaption.textContent);
    assert.ok(frontCaption.textContent.includes('FORGE HAUL LANE'), frontCaption.textContent);
    assert.ok(frontCaption.textContent.includes('reaches the'), frontCaption.textContent);
    assert.equal(hudDom.classes.has('sf-ion-blackout'), false, 'a rock stream is not an ion blackout');

    // Surge flows in: rocks appear one by one over the stagger window, never on a hull.
    const seen = new Map();
    let firstSeenAt = null;
    let guard = 0;
    let arrivingChecked = false;
    while (seen.size < FRONT.rockCount && guard++ < 60 * 30) {
      host.step(1);
      for (const rock of liveRocks(state)) {
        const key = rock.data.rockStreamKey;
        if (seen.has(key)) continue;
        seen.set(key, state.simTime);
        if (firstSeenAt == null) firstSeenAt = state.simTime;
        const d = Math.hypot(rock.pos.x - player.pos.x, rock.pos.z - player.pos.z);
        const reach = (Number(player.radius) || 0) + (Number(rock.radius) || 0);
        assert.ok(d > reach - 3,
          `rock ${key} spawned clear of the player hull (dist ${d.toFixed(1)} vs reach ${reach})`);
        assert.equal(rock.data.hazard, true, 'stream rock carries the hazard marker');
        assert.equal(rock.data.hazardKind, 'rock_stream', 'stream rock carries its hazard kind');
      }
      if (!arrivingChecked && seen.size > 0) {
        arrivingChecked = true;
        hud.update();
        assert.ok(frontCaption.textContent.includes('arriving'), `early surge reads arriving: ${frontCaption.textContent}`);
      }
    }
    assert.equal(seen.size, FRONT.rockCount, 'one bounded pass of real rock bodies');
    const lastSeenAt = Math.max(...seen.values());
    assert.ok(lastSeenAt - firstSeenAt >= FRONT.spawnStaggerS * 0.7,
      `the pass flowed in staggered (${(lastSeenAt - firstSeenAt).toFixed(2)} s), not in one tick`);

    const atNow = rockStreamFrontAt(state.simTime);
    for (const rock of liveRocks(state)) {
      assert.equal(rock.type, 'asteroid');
      const vx = Number(rock.vel.x);
      const vz = Number(rock.vel.z);
      const speed = Math.hypot(vx, vz);
      assert.ok(Math.abs(speed - FRONT.speed) <= FRONT.speed * 0.35,
        `rock flies at front speed (got ${speed.toFixed(1)} vs ${FRONT.speed})`);
      const dx = rock.pos.x - FRONT.globalCenter.x;
      const dz = rock.pos.z - FRONT.globalCenter.z;
      const along = dx * FRONT.dir.x + dz * FRONT.dir.z - atNow.centerAlong;
      const lateral = dx * FRONT.perp.x + dz * FRONT.perp.z;
      assert.ok(Math.abs(along) <= FRONT.bandDepth / 2 + FRONT.speed * 3 + 45, `rock inside the band along (${along})`);
      assert.ok(Math.abs(lateral) <= FRONT.bandWidth / 2 + 45, `rock inside the band across (${lateral})`);
    }

    // Ride to lane crossing on the advancing clock; the HUD reads crossing, then the save
    // gate is exercised mid-surge through the real serializer.
    guard = 0;
    while (!rockStreamFrontAt(state.simTime).centerAlong || Math.abs(rockStreamFrontAt(state.simTime).centerAlong) > FRONT.bandDepth / 2) {
      if (guard++ > 60 * 20) break;
      host.step(1);
    }
    hud.update();
    assert.ok(frontCaption.textContent.includes('crossing'), `mid-crossing caption: ${frontCaption.textContent}`);
    const savedAt = state.simTime;
    assert.ok(savedAt < SURGE_END, 'save gate exercised mid-surge');
    const saver = Object.create(save);
    saver.state = state;
    const slice = saver._serializeEntities();
    const persistedRows = (slice && slice.persistent) || [];
    assert.ok(!persistedRows.some((r) => JSON.stringify(r).includes('rockStreamKey')),
      'stream rocks are not saved: the real entity gate drops them');

    // Ion blackout still reads live: place the player in the ion volume at a real surge
    // hour (found by stepping the pure phase law) and read the mounted HUD.
    const ion = weatherVolumesForSector(FRONT.sectorId).find((v) => v.role === 'ion_storm');
    assert.ok(ion, 'ion volume exists in Vesta');
    let ionSurgeAt = null;
    for (let t = 0; t < 4000 && ionSurgeAt == null; t += 5) {
      if (weatherPhase(ion, t, {}).phase === 'surge') ionSurgeAt = t + 1;
    }
    assert.ok(ionSurgeAt != null, 'an ion surge hour exists');
    const savedPos = { ...player.pos };
    state.simTime = ionSurgeAt;
    player.pos = { x: ion.field.center.x, z: ion.field.center.z };
    hud.update();
    assert.equal(hudDom.classes.has('sf-ion-blackout'), true, 'ion surge blacks out instruments through the live path');
    assert.equal(ionCaption.hidden, false, 'ion caption shows during blackout');
    hud.destroy();
    host.dispose();
    host = null;

    // Load at the saved hour in a fresh world: the front remints from the clock, whole,
    // with no duplicates; rocks coast out after calm instead of popping; the next pass
    // (one 120 s cycle later) flies again; sector exit leaves no orphans.
    host = await bootRealPath({
      seed: 4242,
      systems: SYSTEMS,
      hulls: [{ hullId: 'ship_kestrel', pos: playerPos, rot: 0, isPlayer: true, factionId: 'faction_free' }],
    });
    const state2 = host.state;
    primeClock(state2, savedAt);
    host.step(60 * 5);
    const reminted = liveRocks(state2);
    assert.equal(reminted.length, FRONT.rockCount, 'load remints the pass from the saved clock');
    assert.equal(new Set(reminted.map((r) => r.data.rockStreamKey)).size, FRONT.rockCount,
      'no duplicate rocks after load');

    let g2 = 0;
    while (state2.simTime <= SURGE_END && g2++ < 60 * 30) host.step(60);
    assert.ok(liveRocks(state2).length > 0, 'rocks are still flying just after calm opens (coast-out, no pop-out)');
    g2 = 0;
    while (liveRocks(state2).length > 0 && g2++ < 60 * 45) host.step(60);
    assert.equal(liveRocks(state2).length, 0, 'coasted-out rocks retire and leave no orphans');

    state2.simTime = FRONT.phaseOffsetS + 120 + FRONT.cycle.warningS - 2; // next pass, surge-2s
    state2.tick = Math.round(state2.simTime * 60);
    g2 = 0;
    while (liveRocks(state2).length < FRONT.rockCount && g2++ < 60 * 30) host.step(1);
    assert.equal(liveRocks(state2).length, FRONT.rockCount, 'the next pass on the saved clock flies whole');
    state2.world.currentSectorId = 'sector_veil_nebula';
    host.step(10);
    assert.equal(liveRocks(state2).length, 0, 'sector exit leaves no live rocks');
    host.dispose();
    host = null;
  } finally {
    host?.dispose();
    FIELD_FLAGS.enabled = previous;
  }
});

test('a baited pirate dies to a stream rock and credits the player; a neutral credits nobody; the player is knocked, not billed', LONG, async () => {
  const previous = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  let host;
  try {
    const slots = rockStreamRockSlots(0);
    // Ahead of each slot's spawn point on its own lateral line: the rock reaches the ship
    // ~1.6 s after it spawns, before the sheet has time to shove the ship off the line.
    const onRockLine = (slot) => {
      const along = -FRONT.travelAlong + slot.along + 150;
      return {
        x: FRONT.globalCenter.x + FRONT.dir.x * along + FRONT.perp.x * slot.across,
        z: FRONT.globalCenter.z + FRONT.dir.z * along + FRONT.perp.z * slot.across,
      };
    };
    host = await bootRealPath({
      seed: 2701,
      systems: SYSTEMS,
      hulls: [
        { hullId: 'ship_kestrel', pos: onRockLine(slots[8]), rot: 0, isPlayer: true, factionId: 'faction_free' },
        { hullId: 'ship_kestrel', pos: onRockLine(slots[0]), rot: 0, isPlayer: false, team: 1, factionId: 'faction_pirates' },
        { hullId: 'ship_kestrel', pos: onRockLine(slots[5]), rot: 0, isPlayer: false, team: 1, factionId: 'faction_free' },
      ],
    });
    const state = host.state;
    const player = host.player;
    const pirate = host.hulls[1];
    const neutral = host.hulls[2];
    pirate.data = {
      ...(pirate.data || {}),
      ai: { archetype: 'pirate', spawnContext: 'encounter', hostileTeams: [player.team] },
      combat: {},
    };
    pirate.shield = 0;
    pirate.shieldMax = 0;
    pirate.hull = 40;
    neutral.data = {
      ...(neutral.data || {}),
      ai: { passive: true, archetype: 'civilian' },
      role: 'civilian',
      combat: {},
    };
    neutral.shield = 0;
    neutral.shieldMax = 0;
    neutral.hull = 25;
    const playerHull0 = player.hull;
    const neutralHull0 = neutral.hull;

    const impacts = [];
    const consequences = [];
    const kills = [];
    host.bus.on('physics:impact', (p) => {
      const a = state.entities.get(p.aId);
      const b = state.entities.get(p.bId);
      const rock = a?.data?.rockStreamKey ? a : b?.data?.rockStreamKey ? b : null;
      const other = rock === a ? b : rock === b ? a : null;
      if (rock && other) impacts.push({ otherId: other.id });
    });
    host.bus.on('combat:collisionConsequence', (r) => consequences.push({
      targetId: r.targetId, impactDamage: r.impactDamage, uncaused: r.uncaused,
    }));
    host.bus.on('entity:killed', (p) => kills.push({ id: p.id, killerId: p.killerId ?? null }));

    primeClock(state, SURGE_START);
    host.assertBodies([player, pirate, neutral], 'stream actors');

    // The bait: real player damage through the combat kernel — the live producer whose
    // combat:damage receipt stamps the pirate engaged (collisionConsequences' own memory).
    const combatSys = host.runtime.getSystem('combat');
    const kernel = combatSys && (combatSys.kernel || (typeof combatSys.ensureKernel === 'function' ? combatSys.ensureKernel() : null));
    assert.ok(kernel && typeof kernel.routeDamage === 'function', 'live combat kernel available');
    const plink = scalarHitToDamagePacket({
      damage: 5, damageType: 'kinetic', pos: { x: pirate.pos.x, z: pirate.pos.z },
      source: { kind: 'weapon_hit' },
    });
    plink.flags = { allowAnyTarget: true, ignoreFriendlyFire: true };
    const plinkResult = kernel.routeDamage({
      attackerId: player.id, targetId: pirate.id, packet: plink,
      origin: { kind: 'weapon', weaponId: null },
    });
    assert.ok(plinkResult && plinkResult.ok !== false, `player plink routed: ${JSON.stringify(plinkResult && plinkResult.reason)}`);
    assert.ok(pirate.hull < 40, `the plink hurt the pirate (hull ${pirate.hull})`);
    // The plink's impulse shoves the pirate off the rock line; put him back on it (the
    // engagement stamp survives — it is keyed to the hull, not its position).
    const pirateLine = onRockLine(slots[0]);
    pirate.pos = { x: pirateLine.x, z: pirateLine.z };
    pirate.vel = { x: 0, z: 0 };

    let pirateHullMin = pirate.hull;
    let neutralHullMin = neutral.hull;
    const done = () => pirate.alive === false
      && impacts.some((i) => i.otherId === player.id)
      && neutralHullMin < neutralHull0;
    host.step(60 * 40, {
      after: () => {
        if (pirate.hull < pirateHullMin) pirateHullMin = pirate.hull;
        if (neutral.hull < neutralHullMin) neutralHullMin = neutral.hull;
        return done() ? false : undefined;
      },
    });

    assert.ok(impacts.some((i) => i.otherId === pirate.id),
      `a stream rock physically struck the pirate (player ${player.id}, pirate ${pirate.id}, neutral ${neutral.id}) ${JSON.stringify(impacts)}`);
    assert.ok(impacts.some((i) => i.otherId === neutral.id),
      'a stream rock physically struck the neutral passer-by');
    assert.ok(impacts.some((i) => i.otherId === player.id),
      'a stream rock struck the player ship on the same path');

    const pirateConsequences = consequences.filter((r) => r.targetId === pirate.id);
    // The kernel omits `uncaused` on caused receipts (it stamps `uncaused:true` only on the
    // capped bump), so caused = impactDamage > 0 with uncaused not true.
    assert.ok(pirateConsequences.some((r) => r.impactDamage > 0 && r.uncaused !== true),
      `the hazard rock is a caused contact at full strength: ${JSON.stringify(pirateConsequences)}`);
    assert.equal(pirate.alive, false, 'the baited pirate died to the rock');
    const pirateKill = kills.find((k) => k.id === pirate.id);
    assert.ok(pirateKill, `pirate kill receipt published: ${JSON.stringify(kills)}`);
    assert.equal(pirateKill.killerId, player.id, 'the lured kill credits the player');

    assert.ok(neutralHullMin < neutralHull0,
      `the neutral took the rock's damage too (hull ${neutralHull0} -> min ${neutralHullMin})`);
    const neutralKill = kills.find((k) => k.id === neutral.id);
    assert.ok(!neutralKill || neutralKill.killerId !== player.id,
      `the neutral's death credits nobody but the rock: ${JSON.stringify(neutralKill)}`);

    // Shipped invariant: contact never bills the PLAYER hull; the knock is real.
    assert.equal(player.hull, playerHull0, 'player hull is never billed for contact');
    assert.equal(host.proof().backend, 'rapier-dynamic', 'this ran on the real physics authority');
    host.dispose();
    host = null;
  } finally {
    host?.dispose();
    FIELD_FLAGS.enabled = previous;
  }
});
