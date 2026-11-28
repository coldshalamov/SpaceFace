// 13_JOBS_AND_HEISTS.md part 1 — the five Helios & Tethys physical signature jobs and
// heists: every two-ways branch, 47-A lazy-spawn safety, heat on the line cut and the
// whole-string heist, the Line Class III gate, and Kessler's exact 12.4 line.
import test from 'node:test';
import assert from 'node:assert/strict';

import { jobFiveMinutesLate, J13_LATE_TUNING as LATE } from '../src/systems/plants/jobFiveMinutesLate.js';
import { jobBorrowedAccordingToYou, J13_BORROWED_TUNING as BORROW } from '../src/systems/plants/jobBorrowedAccordingToYou.js';
import { jobWrongAddress, J13_WRONG_TUNING as WRONG } from '../src/systems/plants/jobWrongAddress.js';
import { jobFreeLunch, J13_LUNCH_TUNING as LUNCH } from '../src/systems/plants/jobFreeLunch.js';
import { heistWholeString, J13_STRING_TUNING as HEIST } from '../src/systems/plants/heistWholeString.js';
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

function unlatch(h, key = 'a1') {
  delete h.state.combat.attachments.byId[key];
}

const toasts = (h, re) => h.bus.find('toast').filter((t) => re.test(t.payload.text));

test('census 301 and all 5 modules wired', () => {
  assert.ok(PLANT_COUNT >= 301, `census ${PLANT_COUNT}`);
});

// ── Job: Five Minutes Late ───────────────────────────────────────────────────
test('five minutes late: no spawn on the 47-A corridor approach', () => {
  const h = boot(jobFiveMinutesLate, LATE.sector);
  // The player at the origin (the 47-A corridor side) — far outside 540 WU of the anchor.
  tick(h, 2);
  assert.equal(h.inst._spawned, false, 'zero spawn far off the anchor');
  assert.equal(h.bus.events.length, 0, 'zero events');
});

test('five minutes late: nose-push pays the full 1100 and Benny owes the stop', () => {
  const h = boot(jobFiveMinutesLate, LATE.sector);
  h.player.pos.x = LATE.anchor.x + 100;
  h.player.pos.z = LATE.anchor.z;
  tick(h, 0.2);
  assert.ok(h.inst._spawned, 'bus lazy-spawned inside activation radius');
  const bus = h.state.entities.get(h.inst._busId);
  assert.equal(bus.data.scanLabel, "LATE BENNY'S BUS");
  assert.equal(bus.mass, 280);
  // The player shoves the bus dockward; momentum does the work.
  bus.vel.x = 60;
  tick(h, 6);
  assert.equal(h.state.world.bennyOwesFreeStop, true);
  const done = h.bus.find('jobs13:fiveMinutesLate:completed');
  assert.equal(done.length, 1);
  assert.equal(done[0].payload.method, 'pushed');
  const grants = h.bus.find('economy:grantCredits');
  assert.equal(grants[0].payload.amount, 1100, 'solo push pays full');
  assert.equal(toasts(h, /Benny owes you a free cargo stop/).length, 1);
});

test('five minutes late: the hired tug tows it in for the smaller 750 cut', () => {
  const h = boot(jobFiveMinutesLate, LATE.sector);
  h.player.pos.x = LATE.anchor.x + 100;
  h.player.pos.z = LATE.anchor.z;
  tick(h, 0.2);
  h.bus.emit('jobs13:fiveMinutesLate:hireTug', {});
  tick(h, 12);
  const done = h.bus.find('jobs13:fiveMinutesLate:completed');
  assert.equal(done.length, 1, 'tug completes the berth');
  assert.equal(done[0].payload.method, 'tug_cut');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 750);
});

test('five minutes late: the shift horn sounds at 45 s and the lane fills', () => {
  const h = boot(jobFiveMinutesLate, LATE.sector);
  h.player.pos.x = LATE.anchor.x + 100;
  h.player.pos.z = LATE.anchor.z;
  tick(h, 0.2);
  assert.equal(h.bus.find('jobs13:fiveMinutesLate:shiftHorn').length, 0);
  tick(h, 46);
  assert.equal(h.bus.find('jobs13:fiveMinutesLate:shiftHorn').length, 1);
  assert.equal(toasts(h, /the lane fills/).length, 1);
  assert.equal(h.inst._haulerIds.length, 2, 'two crossing haulers added');
});

// ── Job: Borrowed, According to You ─────────────────────────────────────────
test('borrowed: exact hail, then paying the debt settles clean for 600', () => {
  const h = boot(jobBorrowedAccordingToYou, BORROW.sector);
  h.player.pos.x = BORROW.anchor.x + 100;
  h.player.pos.z = BORROW.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  assert.equal(toasts(h, /Nothing personal\. It's itemised/).length, 1, 'the exact itemised line');
  assert.equal(h.bus.find('jobs13:borrowed:hailed').length, 1);
  h.bus.emit('jobs13:borrowed:payDebt', {});
  tick(h, 0.2);
  const settled = h.bus.find('jobs13:borrowed:settled');
  assert.equal(settled.length, 1);
  assert.equal(settled[0].payload.method, 'paid');
  const charges = h.bus.find('economy:chargeCredits');
  assert.equal(charges[0].payload.amount, 600);
  assert.equal(h.state.world.cradleReturned, true);
  assert.equal(h.state.world.tolliverRemembers, 'paid');
  assert.equal(toasts(h, /Debt settled\. Cradle back on the crescent/).length, 1);
});

test('borrowed: cutting the line adds theft heat; catching the cradle home pays 900', () => {
  const h = boot(jobBorrowedAccordingToYou, BORROW.sector);
  h.player.pos.x = BORROW.anchor.x + 100;
  h.player.pos.z = BORROW.anchor.z;
  tick(h, 0.5);
  const cradle = h.state.entities.get(h.inst._cradleId);
  h.bus.emit('tether:cut', {});
  tick(h, 0.2);
  const heat = h.bus.find('heat:add');
  assert.equal(heat.length, 1, 'the Tower patrol logs the theft');
  assert.equal(heat[0].payload.delta, 1);
  assert.equal(heat[0].payload.reason, 'line_cut_theft');
  // Catch it and tow it home: latch, stand on the crescent.
  latch(h, cradle.id);
  h.player.pos.x = BORROW.crescent.x;
  h.player.pos.z = BORROW.crescent.z;
  tick(h, 10);
  const settled = h.bus.find('jobs13:borrowed:settled');
  assert.equal(settled.length, 1);
  assert.equal(settled[0].payload.method, 'cut_and_caught');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 900);
  assert.equal(h.state.world.tolliverRemembers, 'cut');
  assert.equal(toasts(h, /Tolliver remembers pleasantly/).length, 1);
});

test('borrowed: untouched, the tow reaches the Tower lane and the cradle is impounded', () => {
  const h = boot(jobBorrowedAccordingToYou, BORROW.sector);
  h.player.pos.x = BORROW.anchor.x + 480;
  h.player.pos.z = BORROW.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  tick(h, 14);
  const settled = h.bus.find('jobs13:borrowed:settled');
  assert.equal(settled.length, 1);
  assert.equal(settled[0].payload.method, 'impounded');
  assert.notEqual(h.state.world.cradleReturned, true, 'impounded is not returned');
});

// ── Job: Wrong Address ───────────────────────────────────────────────────────
test('wrong address: exact hail; the switch paddle carries the crate clean for 1000', () => {
  const h = boot(jobWrongAddress, WRONG.sector);
  h.player.pos.x = WRONG.anchor.x + 100;
  h.player.pos.z = WRONG.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  assert.equal(toasts(h, /Blue band\. Cold to the touch\. That's mine/).length, 1, 'Ilse exact line');
  // Bump the paddle at speed.
  h.player.pos.x = WRONG.paddle.x;
  h.player.pos.z = WRONG.paddle.z;
  h.player.vel.x = 20;
  tick(h, 0.3);
  assert.equal(h.bus.find('jobs13:wrongAddress:switchThrown').length, 1);
  h.player.vel.x = 0;
  h.player.pos.x = 0;
  h.player.pos.z = 0;
  tick(h, 9);
  const delivered = h.bus.find('jobs13:wrongAddress:delivered');
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].payload.method, 'switched');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 1000);
  assert.equal(h.state.world.tethysClinicLight, 'green');
  assert.equal(toasts(h, /crate arrived intact/).length, 1);
});

test('wrong address: roping it across the live tracks pays 1150 with Dunmore exact', () => {
  const h = boot(jobWrongAddress, WRONG.sector);
  h.player.pos.x = WRONG.anchor.x + 100;
  h.player.pos.z = WRONG.anchor.z;
  tick(h, 0.5);
  const crate = h.state.entities.get(h.inst._crateId);
  // Time the crossing through a gap in the traffic: the strings pass and clear west.
  for (const id of h.inst._trainIds) {
    const car = h.state.entities.get(id);
    if (car) car.pos.x = WRONG.crateDock.x + 2600;
  }
  latch(h, crate.id);
  // Haul straight to the clinic; the crate follows the tow.
  h.player.pos.x = WRONG.clinic.x;
  h.player.pos.z = WRONG.clinic.z;
  tick(h, 22);
  const delivered = h.bus.find('jobs13:wrongAddress:delivered');
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].payload.method, 'hauled');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 1150);
  assert.equal(toasts(h, /The instruction was valid/).length, 1, 'Dunmore exact line');
  assert.equal(h.state.world.tethysClinicLight, 'green');
});

// ── Job: Free Lunch ──────────────────────────────────────────────────────────
test('free lunch: the siding switch charges the 300 Pitborn fee and pays 850', () => {
  const h = boot(jobFreeLunch, LUNCH.sector);
  h.player.pos.x = LUNCH.anchor.x + 100;
  h.player.pos.z = LUNCH.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  h.bus.emit('jobs13:freeLunch:useSiding', {});
  tick(h, 0.2);
  const charges = h.bus.find('economy:chargeCredits');
  assert.equal(charges.length, 1);
  assert.equal(charges[0].payload.amount, 300, 'the Pitborn siding fee');
  // Pull the crate off the stopped string into the shutter.
  const crate = h.state.entities.get(h.inst._crateId);
  latch(h, crate.id);
  h.player.pos.x = LUNCH.shutter.x;
  h.player.pos.z = LUNCH.shutter.z;
  tick(h, 10);
  const served = h.bus.find('jobs13:freeLunch:served');
  assert.equal(served.length, 1);
  assert.equal(served[0].payload.method, 'siding');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 850);
  assert.equal(h.state.world.anselDishChalked, true);
  assert.equal(toasts(h, /your name is chalked on the dish/).length, 1);
});

test('free lunch: lining it off the moving train pays the 1200 tip', () => {
  const h = boot(jobFreeLunch, LUNCH.sector);
  h.player.pos.x = LUNCH.anchor.x + 100;
  h.player.pos.z = LUNCH.anchor.z;
  tick(h, 0.5);
  const crate = h.state.entities.get(h.inst._crateId);
  latch(h, crate.id);
  // Yank sideways off the moving string first, then haul to the shutter.
  h.player.pos.x = crate.pos.x;
  h.player.pos.z = crate.pos.z + 200;
  tick(h, 4);
  assert.equal(h.inst._pulledFree, true, 'crate ripped free of the moving string');
  h.player.pos.x = LUNCH.shutter.x;
  h.player.pos.z = LUNCH.shutter.z;
  tick(h, 10);
  const served = h.bus.find('jobs13:freeLunch:served');
  assert.equal(served.length, 1);
  assert.equal(served[0].payload.method, 'pulled_live');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 1200);
});

// ── Heist: The Whole String ──────────────────────────────────────────────────
test('whole string: a thin line strains and holds; Class III hauls it for 5500 + Kessler exact', () => {
  const h = boot(heistWholeString, HEIST.sector);
  h.player.pos.x = HEIST.anchor.x + 100;
  h.player.pos.z = HEIST.anchor.z;
  tick(h, 0.5);
  assert.ok(h.inst._spawned);
  const string = h.state.entities.get(h.inst._stringId);
  assert.equal(string.data.scanLabel, 'COUPLED FREIGHT STRING');
  assert.equal(string.mass, 480);
  // Line Class 1: the coupling holds.
  h.state.player.lineClass = 1;
  latch(h, string.id);
  h.player.pos.x = HEIST.anchor.x + 500;
  tick(h, 3);
  assert.equal(toasts(h, /needs a Class III Line/).length, 1, 'the under-class warning');
  assert.equal(h.bus.find('jobs13:wholeString:underClass').length, 1);
  const beforeX = string.pos.x;
  assert.ok(Math.abs(string.pos.x - HEIST.anchor.x) < 40, 'the string stays on the track');
  assert.equal(h.bus.find('heat:add').length, 0, 'no heat without the pull');

  // Class III: haul it off the track and clear the yard.
  h.state.player.lineClass = 3;
  tick(h, 14);
  const heat = h.bus.find('heat:add');
  assert.equal(heat.length, 1, 'customs heat on the pull');
  assert.equal(heat[0].payload.delta, 2);
  assert.equal(heat[0].payload.reason, 'whole_string_heist');
  assert.equal(h.bus.find('jobs13:wholeString:pursuit').length, 1);
  tick(h, 10);
  const done = h.bus.find('jobs13:wholeString:completed');
  assert.equal(done.length, 1, 'the heist completes clear of the yard');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 5500);
  assert.equal(h.state.world.wholeStringHeistDone, true);
  assert.equal(toasts(h, /Twelve point four\. Again\. Interesting\./).length, 1, "Kessler's exact 12.4 line");
});
