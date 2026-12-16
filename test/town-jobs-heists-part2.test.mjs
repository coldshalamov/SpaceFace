// 13_JOBS_AND_HEISTS.md part 2 — the eight Ceres, Vesta and Sker physical signature jobs
// and Class IV-VI heists: every two-ways branch, the Line Class gates, the coolant quench
// vs the stamped plate, Vane's mark harmony, and the 60 s enemy-vs-successor reckoning.
import test from 'node:test';
import assert from 'node:assert/strict';

import { jobBellLoad, J13_BELL_TUNING as BELL } from '../src/systems/plants/jobBellLoad.js';
import { heistNinthMouthDoor, J13_NINTH_TUNING as NINTH } from '../src/systems/plants/heistNinthMouthDoor.js';
import { jobPlateWithYourName, J13_PLATE_TUNING as PLATE } from '../src/systems/plants/jobPlateWithYourName.js';
import { jobColdSideFurnace, J13_TRENCH_TUNING as TRENCH } from '../src/systems/plants/jobColdSideFurnace.js';
import { heistWarshipPourPlate, J13_WARSHIP_TUNING as WARSHIP } from '../src/systems/plants/heistWarshipPourPlate.js';
import { jobSecondOwnerHull, J13_OWNER_TUNING as OWNER } from '../src/systems/plants/jobSecondOwnerHull.js';
import { jobVanesFavor, J13_FAVOR_TUNING as FAVOR } from '../src/systems/plants/jobVanesFavor.js';
import { heistVanesOwnHull, J13_VANES_HULL_TUNING as VANES } from '../src/systems/plants/heistVanesOwnHull.js';
import { PLANT_COUNT } from '../src/systems/plants/plantsRuntime.js';

function makeBus() {
  const handlers = new Map();
  const events = [];
  return {
    events,
    on(event, handler) {
      const list = handlers.get(event) || [];
      list.push(handler);
      handlers.set(event, list);
      return () => {
        const arr = handlers.get(event) || [];
        const i = arr.indexOf(handler);
        if (i >= 0) arr.splice(i, 1);
      };
    },
    emit(event, payload) {
      events.push({ name: event, payload });
      for (const handler of [...(handlers.get(event) || [])]) handler(payload);
    },
    find(name) { return events.filter((e) => e.name === name); },
  };
}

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
  state.entities.set(1, player);
  return { state, bus, helpers, inst, player };
}

function tick(h, seconds) {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) {
    h.state.simTime += 1 / 60;
    h.inst.update(1 / 60, h.state);
  }
}

function latch(h, targetId, key = 'a1') {
  h.state.combat.attachments.byId[key] = { targetId, ownerId: h.state.playerId };
}

const toasts = (h, re) => h.bus.find('toast').filter((t) => re.test(t.payload.text));

test('census 309 and all 8 modules wired', () => {
  assert.ok(PLANT_COUNT >= 309, `census ${PLANT_COUNT}`);
});

// ── Job: Bell Load ───────────────────────────────────────────────────────────
test('bell load: catching the runaway load rings the Bell true for 1100', () => {
  const h = boot(jobBellLoad, BELL.sector);
  h.player.pos.x = BELL.anchor.x + 100;
  h.player.pos.z = BELL.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  const load = h.state.entities.get(h.inst._loadId);
  assert.equal(load.data.scanLabel, 'RUNAWAY LOAD');
  assert.equal(load.mass, 180);
  // Catch it: latch and haul it back away from the Bell, then hold still.
  latch(h, load.id);
  const bellPos = { x: BELL.anchor.x + BELL.bellOffset.x, z: BELL.anchor.z + BELL.bellOffset.z };
  h.player.pos.x = BELL.anchor.x - 200;
  h.player.pos.z = BELL.anchor.z - 200;
  tick(h, 2);
  load.vel.x = 0;
  load.vel.z = 0;
  tick(h, 0.5);
  assert.ok(dist2(load.pos, bellPos) >= BELL.caughtClearWu, 'load held clear');
  const settled = h.bus.find('jobs13:bellLoad:settled');
  assert.equal(settled.length, 1);
  assert.equal(settled[0].payload.outcome, 'caught');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 1100);
  assert.equal(h.state.world.ceresBellTrue, true);
  assert.equal(toasts(h, /the Ceres Bell rings true/).length, 1);
});

function dist2(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

test('bell load: a soft ring first clears the lane for 850', () => {
  const h = boot(jobBellLoad, BELL.sector);
  h.player.pos.x = BELL.anchor.x + 100;
  h.player.pos.z = BELL.anchor.z;
  tick(h, 0.5);
  const bellPos = { x: BELL.anchor.x + BELL.bellOffset.x, z: BELL.anchor.z + BELL.bellOffset.z };
  // Tap the bell gently.
  h.player.pos.x = bellPos.x - 30;
  h.player.pos.z = bellPos.z;
  h.player.vel.x = 12;
  tick(h, 0.2);
  const settled = h.bus.find('jobs13:bellLoad:settled');
  assert.equal(settled.length, 1);
  assert.equal(settled[0].payload.outcome, 'soft_ring_cleared');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 850);
  assert.equal(toasts(h, /Soft ring clears the lane/).length, 1);
});

test('bell load: untouched, the load cracks the Bell and PL-135 hears it', () => {
  const h = boot(jobBellLoad, BELL.sector);
  h.player.pos.x = BELL.anchor.x + 400;
  h.player.pos.z = BELL.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  h.player.pos.x = 0;
  h.player.pos.z = 0;
  tick(h, 10);
  const settled = h.bus.find('jobs13:bellLoad:settled');
  assert.equal(settled.length, 1);
  assert.equal(settled[0].payload.outcome, 'cracked');
  assert.equal(h.bus.find('plants:pl135:bellCracked').length, 1, 'the crack reaches PL-135');
  assert.equal(h.state.world.ceresBellCracked, true);
  assert.equal(h.bus.find('economy:grantCredits').length, 0, 'no pay for a cracked bell');
});

// ── Heist: The Door (Class IV) ───────────────────────────────────────────────
test('ninth door: Class III holds, Class IV slides it open and the relic pays 7500', () => {
  const h = boot(heistNinthMouthDoor, NINTH.sector);
  h.player.pos.x = NINTH.anchor.x + 100;
  h.player.pos.z = NINTH.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  const door = h.state.entities.get(h.inst._doorId);
  assert.equal(door.data.scanLabel, 'NINTH MOUTH DOOR');
  assert.equal(door.mass, 620);
  h.state.player.lineClass = 3;
  latch(h, door.id);
  h.player.pos.x = NINTH.anchor.x + 400;
  tick(h, 2);
  assert.equal(toasts(h, /needs a Class IV Line/).length, 1);
  assert.equal(h.bus.find('jobs13:ninthDoor:underClass').length, 1);
  assert.ok(dist2(door.pos, NINTH.anchor) < 20, 'the door does not budge');

  h.state.player.lineClass = 4;
  tick(h, 9);
  assert.equal(h.bus.find('jobs13:ninthDoor:opened').length, 1, 'the door slides open');
  const relic = h.state.entities.get(h.inst._relicId);
  assert.ok(relic, 'the Weight-thread relic is revealed');
  assert.equal(relic.data.scanLabel, 'WEIGHT-THREAD RELIC');
  // Recover it.
  h.player.pos.x = relic.pos.x + 10;
  h.player.pos.z = relic.pos.z;
  tick(h, 0.5);
  const done = h.bus.find('jobs13:ninthDoor:completed');
  assert.equal(done.length, 1);
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 7500);
  assert.equal(h.state.world.ninthMouthDoorOpened, true);
  assert.equal(toasts(h, /12\.4 heavier than it looks/).length, 1);
});

// ── Job: A Plate with Your Name on It ────────────────────────────────────────
test('vesta plate: delivered hot through the long arc, stamped for 1400', () => {
  const h = boot(jobPlateWithYourName, PLATE.sector);
  h.player.pos.x = PLATE.anchor.x + 100;
  h.player.pos.z = PLATE.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  assert.equal(toasts(h, /Show me you can hold it/).length, 1, "Achter's exact line");
  const plate = h.state.entities.get(h.inst._plateId);
  assert.ok(plate.data.workingHeat > 0.95, 'plate starts white-hot');
  // The long clear arc: swing wide of the coolant fall at z=1000.
  latch(h, plate.id);
  h.player.pos.x = PLATE.berth.x + 300;
  h.player.pos.z = PLATE.berth.z;
  tick(h, 6);
  h.player.pos.x = PLATE.berth.x;
  h.player.pos.z = PLATE.berth.z;
  tick(h, 10);
  const stamped = h.bus.find('jobs13:vestaPlate:stamped');
  assert.equal(stamped.length, 1);
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 1400);
  assert.equal(h.state.world.vestaPlateStamped, true);
  assert.equal(toasts(h, /your die hangs on Vesta's wall/).length, 1);
});

test('vesta plate: clipping the active coolant fall quenches it and owes Drip', () => {
  const h = boot(jobPlateWithYourName, PLATE.sector);
  h.player.pos.x = PLATE.anchor.x + 100;
  h.player.pos.z = PLATE.anchor.z;
  tick(h, 0.5);
  const plate = h.state.entities.get(h.inst._plateId);
  latch(h, plate.id);
  // Drag it straight through the fall while the spray is active (simTime < 5 of the 10 s beat).
  plate.pos.x = PLATE.coolantFall.x;
  plate.pos.z = PLATE.coolantFall.z;
  tick(h, 0.2);
  assert.equal(h.bus.find('jobs13:vestaPlate:quenched').length, 1);
  assert.equal(h.inst._done, true, 'the quench ends the job: the ruined plate and Drip\'s line are the consequence, not a hidden favour flag');
  assert.equal(toasts(h, /You owe Drip a favour/).length, 1);
  assert.equal(h.bus.find('economy:grantCredits').length, 0);
});

test('vesta plate: left to cool it goes grey and fails', () => {
  const h = boot(jobPlateWithYourName, PLATE.sector);
  h.player.pos.x = PLATE.anchor.x + 100;
  h.player.pos.z = PLATE.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  h.player.pos.x = 0;
  h.player.pos.z = 0;
  tick(h, 46);
  assert.equal(h.bus.find('jobs13:vestaPlate:cooled').length, 1);
  assert.equal(h.bus.find('jobs13:vestaPlate:stamped').length, 0);
});

// ── Job: The Cold Side of the Furnace ────────────────────────────────────────
test('cold side: holding the patch flush for 10 s seals the trench for 1150', () => {
  const h = boot(jobColdSideFurnace, TRENCH.sector);
  h.player.pos.x = TRENCH.anchor.x + 100;
  h.player.pos.z = TRENCH.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  const patch = h.state.entities.get(h.inst._patchId);
  const crack = { x: TRENCH.anchor.x + TRENCH.crackOffset.x, z: TRENCH.anchor.z + TRENCH.crackOffset.z };
  latch(h, patch.id);
  h.player.pos.x = crack.x;
  h.player.pos.z = crack.z;
  tick(h, 30);
  const fixed = h.bus.find('jobs13:coldSide:fixed');
  assert.equal(fixed.length, 1);
  assert.equal(fixed[0].payload.method, 'held');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 1150);
  assert.equal(h.state.world.vestaTrenchFixed, true);
  assert.equal(toasts(h, /pours faster for everyone/).length, 1);
});

test('cold side: pinned, the patch sets itself hands-free for the 1500 bonus', () => {
  const h = boot(jobColdSideFurnace, TRENCH.sector);
  h.player.pos.x = TRENCH.anchor.x + 100;
  h.player.pos.z = TRENCH.anchor.z;
  tick(h, 0.5);
  const patch = h.state.entities.get(h.inst._patchId);
  // Pin it near the crack.
  const crack = { x: TRENCH.anchor.x + TRENCH.crackOffset.x, z: TRENCH.anchor.z + TRENCH.crackOffset.z };
  patch.pos.x = crack.x - 30;
  patch.pos.z = crack.z;
  h.bus.emit('pin:applied', { targetId: patch.id });
  tick(h, 12);
  const fixed = h.bus.find('jobs13:coldSide:fixed');
  assert.equal(fixed.length, 1);
  assert.equal(fixed[0].payload.method, 'pinned');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 1500);
});

// ── Heist: The Plate Straight from the Pour (Class V) ───────────────────────
test('warship plate: Class IV burns and holds; Class V walks it out for 9500 + Yusuf exact', () => {
  const h = boot(heistWarshipPourPlate, WARSHIP.sector);
  h.player.pos.x = WARSHIP.anchor.x + 100;
  h.player.pos.z = WARSHIP.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  const plate = h.state.entities.get(h.inst._plateId);
  assert.equal(plate.data.scanLabel, 'WARSHIP POUR PLATE');
  assert.equal(plate.mass, 740);
  h.state.player.lineClass = 4;
  latch(h, plate.id);
  h.player.pos.x = WARSHIP.anchor.x + 500;
  tick(h, 2);
  assert.equal(toasts(h, /needs a Class V Line/).length, 1);
  assert.equal(h.bus.find('heat:add').length, 0);
  h.state.player.lineClass = 5;
  tick(h, 20);
  const heat = h.bus.find('heat:add');
  assert.equal(heat.length, 1);
  assert.equal(heat[0].payload.delta, 2);
  assert.equal(heat[0].payload.reason, 'warship_plate_heist');
  const done = h.bus.find('jobs13:warshipPlate:completed');
  assert.equal(done.length, 1);
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 9500);
  assert.equal(h.state.world.warshipPlateFitted, true);
  assert.equal(toasts(h, /Don't read it\. Fly it\./).length, 1, "Yusuf Tane's exact line");
});

// ── Job: Second Owner, Same Hull ─────────────────────────────────────────────
test('second owner: buying the parts back from Zell settles clean', () => {
  const h = boot(jobSecondOwnerHull, OWNER.sector);
  h.player.pos.x = OWNER.anchor.x + 100;
  h.player.pos.z = OWNER.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  h.bus.emit('jobs13:secondOwner:buyParts', {});
  tick(h, 0.2);
  const settled = h.bus.find('jobs13:secondOwner:settled');
  assert.equal(settled.length, 1);
  assert.equal(settled[0].payload.method, 'bought_back');
  assert.equal(h.bus.find('economy:chargeCredits')[0].payload.amount, 900);
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 1400);
  assert.equal(h.state.world.skerPilotOwesYou, true);
  assert.equal(toasts(h, /pilot gets their hull whole/).length, 1);
});

test('second owner: snatching it out past the Door pays 1600 and Vane notices exact', () => {
  const h = boot(jobSecondOwnerHull, OWNER.sector);
  h.player.pos.x = OWNER.anchor.x + 100;
  h.player.pos.z = OWNER.anchor.z;
  tick(h, 0.5);
  const hull = h.state.entities.get(h.inst._hullId);
  latch(h, hull.id);
  h.player.pos.x = OWNER.gateExit.x - 100;
  h.player.pos.z = OWNER.gateExit.z;
  tick(h, 14);
  const settled = h.bus.find('jobs13:secondOwner:settled');
  assert.equal(settled.length, 1);
  assert.equal(settled[0].payload.method, 'snatched');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 1600);
  assert.equal(h.state.world.owesVaneFavor, true);
  assert.equal(h.bus.find('jobs13:secondOwner:vaneNoticed').length, 1);
  assert.equal(toasts(h, /My gate\. My weather\./).length, 1, "Vane's exact line");
});

// ── Job: A Favor That Does Something ─────────────────────────────────────────
test("vanes favor: lured across the gate, the cutter earns Vane's mark and 2600", () => {
  const h = boot(jobVanesFavor, FAVOR.sector);
  h.player.pos.x = FAVOR.anchor.x + 100;
  h.player.pos.z = FAVOR.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  h.bus.emit('jobs13:vanesFavor:lure', {});
  // Lead it across: run ahead toward the gate while it pursues.
  h.player.pos.x = FAVOR.deliveryPos.x;
  h.player.pos.z = FAVOR.deliveryPos.z;
  tick(h, 8);
  assert.equal(h.bus.find('jobs13:vanesFavor:backupCalled').length, 1, 'it calls backup');
  // Cross the gate: the sector flips with the cutter close behind.
  h.state.world.currentSectorId = FAVOR.deliverySector;
  const cutter = h.state.entities.get(h.inst._cutterId);
  cutter.pos.x = FAVOR.deliveryPos.x + 50;
  cutter.pos.z = FAVOR.deliveryPos.z;
  tick(h, 0.5);
  const done = h.bus.find('jobs13:vanesFavor:completed');
  assert.equal(done.length, 1);
  assert.equal(done[0].payload.method, 'lured');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 2600);
  assert.equal(h.state.world.vaneMark, true);
  // One mark, one owner: the live world mark is vaneMark (the deleted dioneRemembersVaneMark had no reader).
  assert.equal(h.state.player.marks.vane, true, "Vane's mark on the hull");
  assert.equal(toasts(h, /Vane's mark is on your hull/).length, 1);
});

test('vanes favor: a disabled cutter towed through the gate completes as towed', () => {
  const h = boot(jobVanesFavor, FAVOR.sector);
  h.player.pos.x = FAVOR.anchor.x + 100;
  h.player.pos.z = FAVOR.anchor.z;
  tick(h, 0.5);
  const cutter = h.state.entities.get(h.inst._cutterId);
  cutter.data.driveDisabled = true;
  latch(h, cutter.id);
  h.state.world.currentSectorId = FAVOR.deliverySector;
  h.player.pos.x = FAVOR.deliveryPos.x;
  h.player.pos.z = FAVOR.deliveryPos.z;
  cutter.pos.x = FAVOR.deliveryPos.x + 50; // the tow brings it across
  cutter.pos.z = FAVOR.deliveryPos.z;
  tick(h, 8);
  const done = h.bus.find('jobs13:vanesFavor:completed');
  assert.equal(done.length, 1);
  assert.equal(done[0].payload.method, 'towed');
});

// ── Heist: Off the Line (Class VI) ───────────────────────────────────────────
test('vanes hull: Class V cannot shift it; Class VI lifting it starts the reckoning', () => {
  const h = boot(heistVanesOwnHull, VANES.sector);
  h.player.pos.x = VANES.anchor.x + 100;
  h.player.pos.z = VANES.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  const hull = h.state.entities.get(h.inst._hullId);
  assert.equal(hull.data.scanLabel, "VANE'S HULL");
  assert.equal(hull.mass, 920);
  h.state.player.lineClass = 5;
  latch(h, hull.id);
  h.player.pos.x = VANES.anchor.x + 300;
  tick(h, 2);
  assert.equal(toasts(h, /needs a Class VI Line/).length, 1);
  assert.equal(h.bus.find('jobs13:vanesHull:lifted').length, 0);
  h.state.player.lineClass = 6;
  tick(h, 12);
  assert.equal(h.bus.find('jobs13:vanesHull:lifted').length, 1);
  assert.equal(toasts(h, /Sixty seconds to decide what you are/).length, 1);
});

test('vanes hull: running with it inside the window makes you his enemy for 14000', () => {
  const h = boot(heistVanesOwnHull, VANES.sector);
  h.player.pos.x = VANES.anchor.x + 100;
  h.player.pos.z = VANES.anchor.z;
  tick(h, 0.5);
  const hull = h.state.entities.get(h.inst._hullId);
  h.state.player.lineClass = 6;
  latch(h, hull.id);
  h.player.pos.x = VANES.anchor.x + 800;
  h.player.pos.z = VANES.anchor.z;
  tick(h, 40);
  const settled = h.bus.find('jobs13:vanesHull:settled');
  assert.equal(settled.length, 1);
  assert.equal(settled[0].payload.outcome, 'enemy');
  const heat = h.bus.find('heat:add');
  assert.equal(heat.length, 1);
  assert.equal(heat[0].payload.delta, 3);
  assert.equal(heat[0].payload.reason, 'vanes_hull_stolen');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 14000);
  assert.equal(h.state.world.vaneStance, 'enemy');
  assert.equal(toasts(h, /Sker won't forget/).length, 1);
});

test('vanes hull: holding your ground through the sixty makes you his successor', () => {
  const h = boot(heistVanesOwnHull, VANES.sector);
  h.player.pos.x = VANES.anchor.x + 100;
  h.player.pos.z = VANES.anchor.z;
  tick(h, 0.5);
  const hull = h.state.entities.get(h.inst._hullId);
  h.state.player.lineClass = 6;
  latch(h, hull.id);
  h.player.pos.x = VANES.anchor.x + 300;
  tick(h, 12);
  assert.equal(h.bus.find('jobs13:vanesHull:lifted').length, 1);
  // Hold: stay close, do not run.
  h.player.pos.x = VANES.anchor.x + 200;
  h.player.pos.z = VANES.anchor.z;
  hull.pos.x = VANES.anchor.x + 190;
  hull.pos.z = VANES.anchor.z;
  hull.vel.x = 0;
  hull.vel.z = 0;
  tick(h, 62);
  const settled = h.bus.find('jobs13:vanesHull:settled');
  assert.equal(settled.length, 1);
  assert.equal(settled[0].payload.outcome, 'successor');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 12000);
  assert.equal(h.state.world.vaneStance, 'successor');
  assert.equal(h.state.player.marks.vane, true);
  assert.equal(toasts(h, /Sker has a new hand on the Line/).length, 1);
});
