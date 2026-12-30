// Batch 11 plants: PL-21..35 town street-life + Static PL-211 — deterministic bus-seam tests.
import test from 'node:test';
import assert from 'node:assert/strict';

import { pl21Lamplighter, PL21_DARK_LIT_EVENT, PL21_DARK_REACHED_EVENT, PL21_TUNING as T21 } from '../src/systems/plants/pl21Lamplighter.js';
import { pl22SlipwayKids, PL22_PLAYER_WON_EVENT, PL22_KID_WON_EVENT, PL211_RADIO_EVENT, PL22_TUNING as T22 } from '../src/systems/plants/pl22SlipwayKids.js';
import { pl23AnselsQueue, PL23_SERVED_EVENT, PL23_HONKED_EVENT, PL23_TUNING as T23 } from '../src/systems/plants/pl23AnselsQueue.js';
import { pl24LeakingContainer, PL24_BOX_CLAIMED_EVENT, PL24_DOOR_SHUT_EVENT, PL24_TUNING as T24 } from '../src/systems/plants/pl24LeakingContainer.js';
import { pl25HeadcountBoard, PL25_HUNG_EVENT, PL25_RESUMED_EVENT, PL25_TUNING as T25 } from '../src/systems/plants/pl25HeadcountBoard.js';
import { pl26SleepingTug, PL26_WOKE_EVENT, PL26_TUNING as T26 } from '../src/systems/plants/pl26SleepingTug.js';
import { pl27RejectedPlates, PL27_MELTED_EVENT, PL27_TUNING as T27 } from '../src/systems/plants/pl27RejectedPlates.js';
import { pl28CoolantSnowball, PL28_JOINED_EVENT } from '../src/systems/plants/pl28CoolantSnowball.js';
import { pl29CrateDice, PL29_ROLL_EVENT, PL29_BLAMED_EVENT } from '../src/systems/plants/pl29CrateDice.js';
import { pl30TheDoorToll, PL30_CHALLENGED_EVENT, PL30_PASSED_EVENT, PL30_SHOVED_BACK_EVENT, PL30_PAY_EVENT } from '../src/systems/plants/pl30TheDoorToll.js';
import { pl31DrillFormation, PL31_ACCEPTED_EVENT, PL31_TUNING as T31 } from '../src/systems/plants/pl31DrillFormation.js';
import { pl32MailbagChutes, PL32_SCORED_EVENT, PL32_TUNING as T32 } from '../src/systems/plants/pl32MailbagChutes.js';
import { pl33FuneralTow, PL33_RESPECTED_EVENT, PL33_DISRESPECTED_EVENT, PL33_TUNING as T33 } from '../src/systems/plants/pl33FuneralTow.js';
import { pl34WicksWindows, PL34_UPDATED_EVENT } from '../src/systems/plants/pl34WicksWindows.js';
import { pl35PhoebeQuiet, PL35_LAMPS_TURNED_EVENT, PL35_SETTLED_EVENT, pl35QuietActive } from '../src/systems/plants/pl35PhoebeQuiet.js';
import { deriveBandEventKeys } from '../src/systems/bandRadio.js';
import { plantsRuntime, PLANT_COUNT } from '../src/systems/plants/plantsRuntime.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { sectorLocalToGlobalForSector, sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { plantLogBus as makeBus } from './helpers/eventBuses.mjs';
import { carryBodies } from './helpers/plantPhysics.mjs';

// The newest impulse a plant queued for a body on the live seam (physicsAuthority). The live
// game has no helpers.queuePhysicsImpulse: a stub for it passes tests and never moves a hull.
const lastImpulse = (entity) => consumePhysicsCommand(entity)?.impulses.at(-1);

function boot(plant, sectorId) {
  const state = {
    simTime: 0, mode: 'flight', playerId: 1,
    meta: { seed: 4242 }, player: {},
    world: { currentSectorId: sectorId },
    entities: new Map(), entityList: [], run: null, ui: {},
    combat: { attachments: { byId: {} } }, input: {},
  };
  let nextId = 100;
  const bus = makeBus();
  const helpers = {
    spawnEntity(spec) {
      const e = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
        data: spec.data ? { ...spec.data } : {},
      };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  },
  };
  const inst = Object.assign(Object.create(Object.getPrototypeOf(plant)), plant);
  inst.init({ state, bus, helpers, registry: { get: () => null } });
  const player = helpers.spawnEntity({ id: 1, type: 'ship', team: 1, mass: 60, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  player.hull = 50;
  player.hullMax = 100;
  state.entities.set(1, player);
  return { state, bus, helpers, inst, player };
}

function tick(inst, state, seconds) {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) {
    state.simTime += 1 / 60; carryBodies(state, 1 / 60);
    inst.update(1 / 60, state);
  }
}

test('census grew to 252 and all 15 batch-11 modules are wired', () => {
  assert.ok(PLANT_COUNT >= 252, `census ${PLANT_COUNT}`);
  for (const plant of [pl21Lamplighter, pl22SlipwayKids, pl23AnselsQueue, pl24LeakingContainer,
    pl25HeadcountBoard, pl26SleepingTug, pl27RejectedPlates, pl28CoolantSnowball, pl29CrateDice,
    pl30TheDoorToll, pl31DrillFormation, pl32MailbagChutes, pl33FuneralTow, pl34WicksWindows, pl35PhoebeQuiet]) {
    assert.ok(plantsRuntime.children.includes(plant), `${plant.name} wired into plantsRuntime`);
  }
});

// ─── PL-21 ───
test('PL-21: lazy spawn only near the crescent; lamps light on rhythm; the dark one needs you', () => {
  const h = boot(pl21Lamplighter, 'sector_helios_prime');
  // Far away: nothing spawns (47-A safety).
  h.player.pos.x = 0; h.player.pos.z = 0;
  tick(h.inst, h.state, 2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl21Lamplighter).length, 0, 'no spawn off-route');
  // Close in.
  h.player.pos.x = T21.anchor.x + 100;
  h.player.pos.z = T21.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl21Lamplighter).length, 1, 'skiff spawns near the crescent');
  assert.equal(h.state.entityList.filter((e) => e.data.pl21Lamp).length, 5);
  // Rhythm lights the reachable lamps, then the stall.
  tick(h.inst, h.state, 32);
  assert.ok(h.bus.find(PL21_DARK_REACHED_EVENT).length === 1, 'it stalls at the dark lamp');
  const dark = h.state.entityList.find((e) => e.data.pl21DarkLamp);
  assert.equal(dark.data.lit, false, 'it cannot reach the last one');
  // Player flies up to it.
  h.player.pos.x = dark.pos.x + 30;
  h.player.pos.z = dark.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL21_DARK_LIT_EVENT).length, 1);
  assert.equal(dark.data.lit, true);
  assert.ok(h.bus.find('presentation:vfxCue').some((e) => e.payload.id === 'plants.pl21.lampLit' && e.payload.lights > 0), 'dark lamp flare routes through presentation:vfxCue');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Last crescent lamp lit.'));
  h.inst.destroy();
});

// ─── PL-22 + PL-211 ───
test('PL-22: beat the line and they escort; lose and PL-211 feeds the band', async () => {
  const h = boot(pl22SlipwayKids, 'sector_helios_prime');
  h.player.pos.x = T22.anchor.x + 100; h.player.pos.z = T22.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl22Kid).length, 3, 'three kids');
  // Join the line slow.
  h.player.pos.x = T22.anchor.x; h.player.pos.z = T22.anchor.z;
  h.player.vel.x = 10;
  tick(h.inst, h.state, 0.5);
  // Player rockets ahead and crosses first.
  h.player.vel.x = 300;
  tick(h.inst, h.state, 0.5);
  h.player.pos.x = T22.anchor.x + T22.sprintLengthWu + 10;
  tick(h.inst, h.state, 0.1);
  assert.equal(h.bus.find(PL22_PLAYER_WON_EVENT).length, 1, 'player won');
  assert.ok(h.bus.find(PL22_PLAYER_WON_EVENT)[0].payload.raceS > 0, 'reports elapsed time from joining the line');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'The Slipway kids fall in on your wing.'));
  assert.equal(h.bus.find(PL22_KID_WON_EVENT).length, 0);
  h.inst.destroy();

  // Lose: stand still at the line, kids cross first.
  const h2 = boot(pl22SlipwayKids, 'sector_helios_prime');
  h2.player.pos.x = T22.anchor.x; h2.player.pos.z = T22.anchor.z;
  tick(h2.inst, h2.state, 0.5);
  tick(h2.inst, h2.state, 8);
  assert.equal(h2.bus.find(PL22_KID_WON_EVENT).length, 1, 'a kid won');
  assert.equal(h2.bus.find(PL211_RADIO_EVENT).length, 1, 'PL-211 event fired');
  assert.equal(h2.bus.find(PL22_PLAYER_WON_EVENT).length, 0);
  // Static mapping rides the already-authored eventKey and its exact line.
  assert.deepEqual(deriveBandEventKeys('plants:pl211:kidWonRace', {}), ['player.kid_took_a_race']);
  const flavor = (await import('node:fs')).readFileSync(new URL('../src/data/flavor/040-band.js', import.meta.url), 'utf8');
  assert.ok(flavor.includes('player.kid_took_a_race'), 'eventKey authored');
  assert.ok(flavor.includes('One of the crescent kids took a race.'), 'exact PL-211 line');
  h2.inst.destroy();
});

// ─── PL-23 ───
test('PL-23: wait your turn for the patch; jump it and get honked out', () => {
  const shutter = sectorLocalToGlobalForSector(T23.shutterPos, 'sector_tethys_junction');
  const h = boot(pl23AnselsQueue, 'sector_tethys_junction');
  h.player.pos.x = shutter.x - 100; h.player.pos.z = shutter.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl23Queued).length, 3, 'the queue is real hulls');
  assert.ok(h.state.entityList.filter((e) => e.data.pl23Queued)
    .every((e) => sectorMembershipAtGlobal(e.pos) === 'sector_tethys_junction'), 'the queue lines up in Tethys');
  // Wait behind the queue at low speed.
  const backX = shutter.x - 80 - 2 * T23.queueSpacingWu - 50;
  h.player.pos.x = backX; h.player.pos.z = shutter.z;
  h.player.vel.x = 0; h.player.vel.z = 0;
  tick(h.inst, h.state, 9);
  assert.equal(h.bus.find(PL23_SERVED_EVENT).length, 1, 'served');
  assert.equal(h.player.hull, 75, 'patched +25 clamped');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "Ansel's shutter slides up: hot patch on the house."));
  h.inst.destroy();

  // Jump the line at speed.
  const h2 = boot(pl23AnselsQueue, 'sector_tethys_junction');
  h2.player.pos.x = shutter.x - 100; h2.player.pos.z = shutter.z;
  tick(h2.inst, h2.state, 0.2);
  h2.player.vel.x = 60;
  h2.player.pos.x = shutter.x - 100;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL23_HONKED_EVENT).length, 1, 'honked out');
  assert.ok(h2.bus.find('audio:cue').some((e) => e.payload.id === 'world.foghorn'), 'honk chorus routes through live audio:cue');
  // Honked out of the lane: shoved back and to the side on the live impulse seam.
  const honk = lastImpulse(h2.player);
  assert.ok(honk && Math.abs(honk.x + 60) < 1e-6 && Math.abs(honk.z - 40) < 1e-6, 'shoved back 60 and aside 40');
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Back of the line!'));
  assert.equal(h2.bus.find(PL23_SERVED_EVENT).length, 0);
  h2.inst.destroy();
});

// ─── PL-24 ───
test('PL-24: boxes leak and pay per box; bumping the door shut stops it and pays once', () => {
  const h = boot(pl24LeakingContainer, 'sector_tethys_junction');
  h.player.pos.x = T24.spawnPos.x + 100; h.player.pos.z = T24.spawnPos.z;
  tick(h.inst, h.state, 0.2);
  const container = h.state.entityList.find((e) => e.data.pl24Container);
  assert.ok(container, 'the leaking container');
  // Stand clear of the trail while it leaks — boxes are collectable physical cargo.
  h.player.pos.x = T24.spawnPos.x + 500; h.player.pos.z = T24.spawnPos.z + 300;
  tick(h.inst, h.state, 11);
  const boxes = h.state.entityList.filter((e) => e.data.pl24Box && e.alive !== false);
  assert.ok(boxes.length >= 2, 'boxes trail behind it');
  assert.ok(boxes.length <= 5, 'capped at 5');
  // Collect one.
  const box = boxes[0];
  h.player.pos.x = box.pos.x; h.player.pos.z = box.pos.z;
  tick(h.inst, h.state, 0.2);
  // The trail coasts along in a loose line, so one pass can sweep up its neighbours too.
  const claimed = h.bus.find(PL24_BOX_CLAIMED_EVENT).length;
  assert.ok(claimed >= 1);
  assert.deepEqual(h.bus.find('economy:grantCredits').map((e) => e.payload.amount), Array(claimed).fill(140));
  // Bump the door shut.
  h.bus.emit('physics:impact', { aId: 1, bId: container.id, preSolveClosingSpeed: 20 });
  assert.equal(h.bus.find(PL24_DOOR_SHUT_EVENT).length, 1);
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 450));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Container door latched shut. Hauler flashes thanks.'));
  const leaksBefore = h.state.entityList.filter((e) => e.data.pl24Box).length;
  tick(h.inst, h.state, 11);
  assert.equal(h.state.entityList.filter((e) => e.data.pl24Box).length, leaksBefore, 'no more leaking');
  h.inst.destroy();
});

// ─── PL-25 ───
test('PL-25: count ticks while clear; parking in the mouth hangs the board; clearing resumes', () => {
  const h = boot(pl25HeadcountBoard, 'sector_ceres_belt');
  h.player.pos.x = T25.mouthPos.x + 300; h.player.pos.z = T25.mouthPos.z + 300;
  tick(h.inst, h.state, 10);
  assert.ok((h.state.world.pl25Headcount.out + h.state.world.pl25Headcount.in) >= 1, 'board counts barges');
  // Park in the mouth.
  h.player.pos.x = T25.mouthPos.x; h.player.pos.z = T25.mouthPos.z;
  const countAt = h.state.world.pl25Headcount.out + h.state.world.pl25Headcount.in;
  tick(h.inst, h.state, 5);
  assert.equal(h.state.world.pl25Headcount.hung, true, 'hung');
  assert.equal(h.bus.find(PL25_HUNG_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Ceres mouth blocked — headcount board hangs.'));
  tick(h.inst, h.state, 10);
  assert.equal(h.state.world.pl25Headcount.out + h.state.world.pl25Headcount.in, countAt, 'the number hangs');
  // Clear the mouth.
  h.player.pos.x = T25.mouthPos.x + 400; h.player.pos.z = T25.mouthPos.z + 400;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL25_RESUMED_EVENT).length, 1);
  assert.equal(h.state.world.pl25Headcount.hung, false);
  h.inst.destroy();
});

// ─── PL-26 ───
test('PL-26: one bump wakes the Mouth Four tug with the exact line', () => {
  const h = boot(pl26SleepingTug, 'sector_ceres_belt');
  h.player.pos.x = T26.anchor.x + 100; h.player.pos.z = T26.anchor.z;
  tick(h.inst, h.state, 0.2);
  const tug = h.state.entityList.find((e) => e.data.pl26SleepingTug);
  assert.ok(tug, 'the tug is there');
  assert.equal(tug.data.scanLabel, 'MOUTH FOUR TUG');
  // Soft drift-by: stays asleep.
  h.bus.emit('physics:impact', { aId: 1, bId: tug.id, preSolveClosingSpeed: 3 });
  assert.equal(h.bus.find(PL26_WOKE_EVENT).length, 0);
  // A real bump.
  h.bus.emit('physics:impact', { aId: 1, bId: tug.id, preSolveClosingSpeed: 9 });
  assert.equal(h.bus.find(PL26_WOKE_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "I'm up. I'm up."));
  tick(h.inst, h.state, 0.2);
  assert.ok(Math.hypot(tug.vel.x, tug.vel.z) > 10, 'moving again');
  // Once only.
  h.bus.emit('physics:impact', { aId: 1, bId: tug.id, preSolveClosingSpeed: 20 });
  assert.equal(h.bus.find(PL26_WOKE_EVENT).length, 1);
  h.inst.destroy();
});

// ─── PL-27 ───
test('PL-27: feeding a rejected plate to the furnace grows the next pour', () => {
  const h = boot(pl27RejectedPlates, 'sector_vesta_forge');
  h.player.pos.x = T27.pilePos.x + 100; h.player.pos.z = T27.pilePos.z;
  tick(h.inst, h.state, 0.2);
  const plates = h.state.entityList.filter((e) => e.data.pl27Plate);
  assert.equal(plates.length, 3, 'three rejected plates');
  assert.equal(plates[0].data.scanLabel, 'REJECTED PLATE');
  assert.equal(plates[0].data.tetherable, true);
  // Tow one into the furnace.
  plates[0].pos.x = T27.furnacePos.x; plates[0].pos.z = T27.furnacePos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL27_MELTED_EVENT).length, 1);
  assert.equal(h.state.world.pl27NextPourBonus, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Plate hits the furnace — the next pour runs bigger.'));
  assert.ok(h.bus.find('presentation:vfxCue').some((e) => e.payload.id === 'plants.pl27.furnaceFlare' && e.payload.particles > 0 && e.payload.lights > 0), 'furnace flare routes through live presentation:vfxCue');
  // A second plate stacks the bonus.
  plates[1].pos.x = T27.furnacePos.x; plates[1].pos.z = T27.furnacePos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.world.pl27NextPourBonus, 2, 'bounded integer accumulator');
  h.inst.destroy();
});

// ─── PL-28 ───
test('PL-28: lumps fly on the rhythm; throwing one back puts you in the fight', () => {
  const h = boot(pl28CoolantSnowball, 'sector_vesta_forge');
  const floe = sectorLocalToGlobalForSector({ x: -620, z: 740 }, 'sector_vesta_forge');
  h.player.pos.x = floe.x + 300; h.player.pos.z = floe.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl28CoolantCrew).length, 2, 'two crew skiffs');
  tick(h.inst, h.state, 5);
  const lumps = h.state.entityList.filter((e) => e.data.pl28Lump && e.alive !== false);
  assert.ok(lumps.length >= 1, 'lumps in the air');
  // Player hurls one back at a skiff: canonical attribution on the lump.
  const lump = lumps[0];
  const skiff = h.state.entityList.find((e) => e.data.pl28CoolantCrew);
  lump.data.thrownByPlayerUntil = h.state.simTime + 4;
  lump.data.lastThrowerId = 1;
  lump.pos.x = skiff.pos.x - 20; lump.pos.z = skiff.pos.z;
  lump.vel.x = 40; lump.vel.z = 0;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL28_JOINED_EVENT).length, 1, 'joined the fight');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "Coolant crew grins — you're in the fight now."));
  h.inst.destroy();
});

// ─── PL-29 ───
test('PL-29: rolls tumble on rhythm; touching the crate mid-roll starts the blame', () => {
  const h = boot(pl29CrateDice, 'sector_sker_haven');
  const yard = sectorLocalToGlobalForSector({ x: 520, z: -580 }, 'sector_sker_haven');
  h.player.pos.x = yard.x + 200; h.player.pos.z = yard.z;
  tick(h.inst, h.state, 0.2);
  const crate = h.state.entityList.find((e) => e.data.pl29Crate);
  assert.ok(crate, 'the dice crate');
  tick(h.inst, h.state, 5.5);
  assert.ok(h.bus.find(PL29_ROLL_EVENT).length >= 1, 'rolls happen');
  // Player bumps it mid-roll.
  h.bus.emit('physics:impact', { aId: 1, bId: crate.id, preSolveClosingSpeed: 25 });
  assert.equal(h.bus.find(PL29_BLAMED_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => /You touched the roll/.test(e.payload.text) && /Wasn't me/.test(e.payload.text)));
  // A yank counts too — but once blamed, the dice night is over.
  h.bus.emit('tether:whipImpact', { targetId: crate.id, victimId: 9999, relSpeed: 40 });
  assert.equal(h.bus.find(PL29_BLAMED_EVENT).length, 1);
  h.inst.destroy();
});

// ─── PL-30 ───
test('PL-30: the Toll, three honest ways through — pay, mark, or learn', () => {
  // Pay.
  const berth = sectorLocalToGlobalForSector({ x: -640, z: -480 }, 'sector_sker_haven');
  const h = boot(pl30TheDoorToll, 'sector_sker_haven');
  h.player.pos.x = berth.x + 300; h.player.pos.z = berth.z;
  tick(h.inst, h.state, 0.2);
  const door = h.state.entityList.find((e) => e.data.pl30TheDoor);
  assert.ok(door, 'The Door is there');
  assert.equal(sectorMembershipAtGlobal(door.pos), 'sector_sker_haven', 'on the Sker lane, not at the world origin');
  assert.equal(door.data.scanLabel, 'THE DOOR');
  assert.equal(door.mass, 480);
  h.player.pos.x = door.pos.x + 100; h.player.pos.z = door.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL30_CHALLENGED_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Toll.'), 'the exact word');
  h.bus.emit(PL30_PAY_EVENT, {});
  assert.equal(h.bus.find(PL30_PASSED_EVENT).length, 1);
  assert.equal(h.bus.find(PL30_PASSED_EVENT)[0].payload.method, 'paid');
  assert.equal(h.bus.find('economy:chargeCredits')[0].payload.amount, 250);
  h.inst.destroy();

  // Vane's mark.
  const h2 = boot(pl30TheDoorToll, 'sector_sker_haven');
  h2.player.pos.x = berth.x + 300; h2.player.pos.z = berth.z;
  tick(h2.inst, h2.state, 0.2);
  const door2 = h2.state.entityList.find((e) => e.data.pl30TheDoor);
  h2.player.pos.x = door2.pos.x + 100; h2.player.pos.z = door2.pos.z;
  h2.state.player.marks = { vane: true };
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL30_PASSED_EVENT).length, 1);
  assert.equal(h2.bus.find(PL30_PASSED_EVENT)[0].payload.method, 'vane_mark');
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === "Vane's mark. Go through."));
  h2.inst.destroy();

  // Shove it.
  const h3 = boot(pl30TheDoorToll, 'sector_sker_haven');
  h3.player.pos.x = berth.x + 300; h3.player.pos.z = berth.z;
  tick(h3.inst, h3.state, 0.2);
  const door3 = h3.state.entityList.find((e) => e.data.pl30TheDoor);
  h3.bus.emit('physics:impact', { aId: 1, bId: door3.id, preSolveClosingSpeed: 30 });
  assert.equal(h3.bus.find(PL30_SHOVED_BACK_EVENT).length, 1);
  assert.ok(h3.bus.find('toast').some((e) => e.payload.text === "The Door doesn't move."));
  const shove = lastImpulse(h3.player);
  assert.ok(shove, 'shoved back hard');
  assert.ok(Math.abs(Math.hypot(shove.x, shove.z) - 140) < 1e-6 && shove.x > 0, 'a 140 shove away from the Door');
  assert.equal(h3.bus.find(PL30_PASSED_EVENT).length, 0, 'no way through by force');
  // Ids are recycled: a stranger wearing the Door's old id is not the Door.
  door3.data = {};
  h3.bus.emit('physics:impact', { aId: 1, bId: door3.id, preSolveClosingSpeed: 30 });
  assert.equal(h3.bus.find(PL30_SHOVED_BACK_EVENT).length, 1, 'no second shove from a stranger');
  h3.inst.destroy();

  // Sker (faction_reach) standing on the live state.factions table passes cleanly at >= 25.
  const h4 = boot(pl30TheDoorToll, 'sector_sker_haven');
  h4.player.pos.x = berth.x + 300; h4.player.pos.z = berth.z;
  tick(h4.inst, h4.state, 0.2);
  const door4 = h4.state.entityList.find((e) => e.data.pl30TheDoor);
  h4.player.pos.x = door4.pos.x + 100; h4.player.pos.z = door4.pos.z;
  h4.state.factions = { faction_reach: { rep: 10 } };
  tick(h4.inst, h4.state, 0.2);
  assert.equal(h4.bus.find(PL30_PASSED_EVENT).length, 0, 'low Reach rep does not pass');
  h4.state.factions.faction_reach.rep = 25;
  tick(h4.inst, h4.state, 0.2);
  assert.equal(h4.bus.find(PL30_PASSED_EVENT).length, 1, 'live faction_reach rep >= 25 passes');
  assert.equal(h4.bus.find(PL30_PASSED_EVENT)[0].payload.method, 'vane_mark');
  h4.inst.destroy();
});

// ─── PL-31 ───
test('PL-31: hold the gap ten seconds matched and the formation takes you', () => {
  const h = boot(pl31DrillFormation, 'sector_dione_lane');
  h.player.pos.x = T31.anchor.x + 100; h.player.pos.z = T31.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl31DrillShip).length, 3, 'three drill ships');
  // Ride the gap: compute the slot-3 position each tick and sit in it at wheel speed.
  for (let i = 0; i < 10.5 * 60; i++) {
    h.state.simTime += 1 / 60; carryBodies(h.state, 1 / 60);
    const now = h.state.simTime;
    const angularV = T31.wheelSpeedWuS / T31.wheelRadiusWu;
    const angle = now * angularV + 3 * Math.PI / 2;
    h.player.pos.x = T31.anchor.x + Math.cos(angle) * T31.wheelRadiusWu;
    h.player.pos.z = T31.anchor.z + Math.sin(angle) * T31.wheelRadiusWu;
    h.player.vel.x = -Math.sin(angle) * T31.wheelSpeedWuS;
    h.player.vel.z = Math.cos(angle) * T31.wheelSpeedWuS;
    h.inst.update(1 / 60, h.state);
  }
  assert.equal(h.bus.find(PL31_ACCEPTED_EVENT).length, 1, 'accepted');
  assert.equal(h.state.world.pl31FormationAccepted, true);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Again. With him.'));
  h.inst.destroy();

  // Wrong speed: no acceptance.
  const h2 = boot(pl31DrillFormation, 'sector_dione_lane');
  h2.player.pos.x = T31.anchor.x + 100; h2.player.pos.z = T31.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  h2.player.pos.x = T31.anchor.x; h2.player.pos.z = T31.anchor.z + T31.wheelRadiusWu;
  h2.player.vel.x = 300;
  tick(h2.inst, h2.state, 11);
  assert.equal(h2.bus.find(PL31_ACCEPTED_EVENT).length, 0);
  h2.inst.destroy();
});

// ─── PL-32 ───
test('PL-32: a player-thrown bag in the chute scores by distance and tracks the best', () => {
  const h = boot(pl32MailbagChutes, 'sector_io_reach');
  h.player.pos.x = T32.chutePos.x + 100; h.player.pos.z = T32.chutePos.z;
  tick(h.inst, h.state, 0.2);
  tick(h.inst, h.state, 1);
  const bags = h.state.entityList.filter((e) => e.data.pl32Mailbag);
  assert.ok(bags.length >= 1, 'mailbags in circulation');
  assert.equal(bags[0].data.tetherable, true);
  // Player throw into the chute with canonical attribution.
  const bag = bags[0];
  bag.data.lastThrowerId = 1;
  bag.data.thrownByPlayerUntil = h.state.simTime + 4;
  bag.pos.x = T32.chutePos.x + 10; bag.pos.z = T32.chutePos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL32_SCORED_EVENT).length, 1);
  const scored = h.bus.find(PL32_SCORED_EVENT)[0].payload;
  assert.ok(scored.distanceWu > 0);
  assert.equal(h.state.world.pl32BestDistanceWu, scored.bestWu);
  assert.ok(h.bus.find('toast').some((e) => /Mailbag in — \d+ m\. Chute best: \d+ m\./.test(e.payload.text)));
  // An unattributed bag in the chute scores nothing.
  const bag2 = h.helpers.spawnEntity({
    type: 'debris', mass: 6, radius: 4,
    pos: { x: T32.chutePos.x, z: T32.chutePos.z }, vel: { x: 0, z: 0 },
    data: { pl32Mailbag: true },
  });
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL32_SCORED_EVENT).length, 1, 'no attribution, no score');
  // Live massline:releaseValidated carries the real releasePosition from where the bag left your hand.
  const farBag = h.helpers.spawnEntity({
    type: 'debris', mass: 6, radius: 4,
    pos: { x: T32.chutePos.x - 420, z: T32.chutePos.z }, vel: { x: 0, z: 0 },
    data: { pl32Mailbag: true, tetherable: true },
  });
  h.bus.emit('massline:releaseValidated', {
    entityId: farBag.id,
    releasePosition: { x: T32.chutePos.x - 420, z: T32.chutePos.z },
  });
  farBag.data.lastThrowerId = 1;
  farBag.data.thrownByPlayerUntil = h.state.simTime + 4;
  farBag.pos.x = T32.chutePos.x + 5;
  farBag.pos.z = T32.chutePos.z;
  tick(h.inst, h.state, 0.2);
  const scores = h.bus.find(PL32_SCORED_EVENT);
  assert.equal(scores.length, 2, 'far throw scored');
  assert.equal(scores[1].payload.distanceWu, 420, 'scored from real massline:releaseValidated releasePosition');
  assert.equal(h.state.world.pl32BestDistanceWu, 420, 'new personal best recorded');
  h.inst.destroy();
});

// ─── PL-33 ───
test('PL-33: dim your lamps for the nod; boost past and be remembered', () => {
  const h = boot(pl33FuneralTow, 'sector_pallas_drift');
  h.player.pos.x = T33.anchor.x - 200; h.player.pos.z = T33.anchor.z;
  tick(h.inst, h.state, 0.2);
  const tow = h.state.entityList.find((e) => e.data.pl33FuneralTow);
  assert.ok(tow, 'the funeral tow');
  assert.equal(tow.data.lampsDimmed, true);
  // Idle beside it as it passes.
  h.player.vel.x = 0; h.player.vel.z = 0;
  h.player.pos.x = tow.pos.x + 40; h.player.pos.z = tow.pos.z + 40;
  tick(h.inst, h.state, 0.5);
  h.player.pos.x = tow.pos.x + 40; h.player.pos.z = tow.pos.z + 40;
  tick(h.inst, h.state, 3);
  assert.equal(h.bus.find(PL33_RESPECTED_EVENT).length, 1, 'respected');
  assert.equal(h.state.world.pl33Respected, true);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Rib Street nods as you dim your lamps.'));
  h.inst.destroy();

  // Boost past.
  const h2 = boot(pl33FuneralTow, 'sector_pallas_drift');
  h2.player.pos.x = T33.anchor.x - 200; h2.player.pos.z = T33.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const tow2 = h2.state.entityList.find((e) => e.data.pl33FuneralTow);
  h2.player.pos.x = tow2.pos.x + 40; h2.player.pos.z = tow2.pos.z + 40;
  h2.player.vel.x = 80;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL33_DISRESPECTED_EVENT).length, 1, 'remembered');
  assert.equal(h2.state.world.pl33Disrespected, true);
  assert.equal(h2.bus.find(PL33_RESPECTED_EVENT).length, 0);
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === "Rib Street remembers who didn't dim."));
  h2.inst.destroy();

  // Live massline2 cloak counts as lamps dimmed even while gliding faster than dimSpeedWuS.
  const h3 = boot(pl33FuneralTow, 'sector_pallas_drift');
  h3.player.pos.x = T33.anchor.x - 200; h3.player.pos.z = T33.anchor.z;
  tick(h3.inst, h3.state, 0.2);
  const tow3 = h3.state.entityList.find((e) => e.data.pl33FuneralTow);
  h3.state.massline2 = { cloak: { active: true } };
  h3.player.vel.x = 30; h3.player.vel.z = 0; // above dimSpeedWuS (15), below disrespectSpeedWuS (65)
  h3.player.pos.x = tow3.pos.x + 40; h3.player.pos.z = tow3.pos.z + 40;
  tick(h3.inst, h3.state, 3.2);
  assert.equal(h3.bus.find(PL33_RESPECTED_EVENT).length, 1, 'massline2 cloak earns respect');
  assert.equal(h3.state.world.pl33Respected, true);
  h3.inst.destroy();
});

// ─── PL-34 ───
test('PL-34: each Ashfall relief run lights another window in the scar', () => {
  const h = boot(pl34WicksWindows, 'sector_ashfall_reach');
  h.player.pos.x = -380 + 200; h.player.pos.z = 520;
  tick(h.inst, h.state, 0.2);
  const scar = h.state.entityList.find((e) => e.data.pl34WicksScar);
  assert.ok(scar, "Wick's scar is a real landmark");
  assert.equal(scar.data.litWindows, 0);
  h.bus.emit('mission:completed', { sectorId: 'sector_ashfall_reach', missionId: 'ashfall_relief_1' });
  assert.equal(h.state.world.pl34LitWindows, 1);
  assert.equal(h.bus.find(PL34_UPDATED_EVENT).length, 1);
  assert.equal(h.bus.find(PL34_UPDATED_EVENT)[0].payload.count, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Wick lights another window in the scar (1 lit).'));
  assert.equal(scar.data.litWindows, 1, 'the landmark wears the count');
  // Non-Ashfall completions light nothing.
  h.bus.emit('mission:completed', { sectorId: 'sector_io_reach', missionId: 'io_haul_2' });
  assert.equal(h.state.world.pl34LitWindows, 1);
  h.bus.emit('ashfall:reliefCompleted', {});
  assert.equal(h.state.world.pl34LitWindows, 2, 'the dedicated seam counts too');
  h.inst.destroy();
});

// ─── PL-35 ───
test('PL-35: boosting in the Quiet turns every lamp on you; sitting still settles it', () => {
  const h = boot(pl35PhoebeQuiet, 'sector_phoebe_echo');
  assert.equal(pl35QuietActive(h.state), true, 'simTime 0 is inside the Quiet window');
  const harbor = sectorLocalToGlobalForSector({ x: 100, z: 100 }, 'sector_phoebe_echo');
  h.player.pos.x = harbor.x; h.player.pos.z = harbor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl35HarborShip).length, 4, 'harbor ships present');
  // Boost.
  h.player.vel.x = 80;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL35_LAMPS_TURNED_EVENT).length, 1, 'lamps turned');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Every lamp in Phoebe harbor turns on you.'));
  const litShip = h.state.entityList.find((e) => e.data.pl35HarborShip);
  assert.equal(litShip.data.lampsOnPlayer, true, 'lamps track the player');
  // Cut thrust and sit.
  h.player.vel.x = 0; h.player.vel.z = 0;
  tick(h.inst, h.state, 5.5);
  assert.equal(h.bus.find(PL35_SETTLED_EVENT).length, 1, 'settled');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Keeper Aud watches you cut thrust, and lets it pass.'));
  assert.equal(litShip.data.lampsOnPlayer, false);
  h.inst.destroy();

  // Outside the Quiet window: boosting is free.
  const h2 = boot(pl35PhoebeQuiet, 'sector_phoebe_echo');
  h2.player.pos.x = 100; h2.player.pos.z = 100;
  tick(h2.inst, h2.state, 0.2);
  h2.state.simTime = 70; // outside the 60 s Quiet window of the 120 s cycle
  assert.equal(pl35QuietActive(h2.state), false);
  h2.player.vel.x = 90;
  tick(h2.inst, h2.state, 0.3);
  assert.equal(h2.bus.find(PL35_LAMPS_TURNED_EVENT).length, 0, 'no glare outside the Quiet');
  h2.inst.destroy();
});
