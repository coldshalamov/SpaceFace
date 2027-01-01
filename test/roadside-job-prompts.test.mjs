// Every roadside job with a spoken step puts a card on the glass, and the card's choice reaches
// the job. Job -> offer -> prompt deck -> event -> job, with only the deck's drawing faked.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { setPromptDeck } from '../src/ui/promptDeck.js';
import { createPhysicalJobsPrompt } from '../src/ui/physicalJobsPrompt.js';
import { MAIN_TO_SIM_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { heistVanesOwnHull, J13_VANES_HULL_TUNING as VANES } from '../src/systems/plants/heistVanesOwnHull.js';
import { jobFreeLunch, J13_LUNCH_TUNING as LUNCH } from '../src/systems/plants/jobFreeLunch.js';
import { jobFiveMinutesLate, J13_LATE_TUNING as LATE } from '../src/systems/plants/jobFiveMinutesLate.js';
import { jobSecondOwnerHull, J13_OWNER_TUNING as OWNER } from '../src/systems/plants/jobSecondOwnerHull.js';
import { pl87Copycat } from '../src/systems/plants/pl87Copycat.js';
import { jobBorrowedAccordingToYou, J13_BORROWED_TUNING as BORROW } from '../src/systems/plants/jobBorrowedAccordingToYou.js';
import { carryBodies } from './helpers/plantPhysics.mjs';

function boot(plant, sectorId, at) {
  const bus = createBus();
  const events = [];
  const emit = bus.emit.bind(bus);
  bus.emit = (name, payload) => { events.push({ name, payload }); return emit(name, payload); };
  const cards = new Map();
  setPromptDeck({ offerDecision: spec => { cards.set(spec.id, spec); return true; }, resolveDecision: id => cards.delete(id) });
  const state = { simTime: 30, mode: 'flight', playerId: 1, player: { credits: 5000 }, world: { currentSectorId: sectorId },
    entities: new Map(), combat: { attachments: { byId: {} } }, input: {} };
  let id = 1;
  const spawnEntity = spec => {
    const e = { ...spec, id: id++, alive: true, pos: { ...spec.pos }, vel: { x: 0, z: 0, ...spec.vel }, data: { ...spec.data } };
    state.entities.set(e.id, e); return e;
  };
  const player = spawnEntity({ type: 'ship', pos: at });
  const inst = Object.create(plant);
  inst.init({ state, bus, helpers: { spawnEntity } });
  const prompt = createPhysicalJobsPrompt({ bus, state });
  const tick = s => { for (let i = 0; i < s * 6; i++) { state.simTime += 1 / 6; carryBodies(state, 1 / 6); inst.update(1 / 6, state); } };
  const pick = choice => {
    const card = [...cards.values()][0];
    assert.ok(card, 'a card is up');
    assert.ok(card.choices.some(row => row.id === choice));
    card.onChoose(choice);
    assert.equal(cards.size, 0, 'answered, the card comes down');
  };
  const find = name => events.filter(e => e.name === name);
  return { state, bus, player, inst, cards, tick, pick, find, close() { prompt.dispose(); inst.destroy(); setPromptDeck(null); } };
}

test('Zell sells the parts, and an empty purse buys nothing', () => {
  const h = boot(jobSecondOwnerHull, OWNER.sector, { x: OWNER.anchor.x + 100, z: OWNER.anchor.z });
  h.state.player.credits = 100;
  h.tick(1); h.pick('buyParts');
  assert.equal(h.find('economy:chargeCredits').length, 0);
  h.player.pos.x += 400; h.tick(1); h.player.pos.x -= 400; h.tick(1);
  h.state.player.credits = 5000;
  h.pick('buyParts');
  assert.equal(h.find('jobs13:secondOwner:settled')[0].payload.method, 'bought_back');
  h.close();
});

test('the siding throws from the card, and the tug is hired only when flagged', () => {
  const lunch = boot(jobFreeLunch, LUNCH.sector, { x: LUNCH.sidingSwitch.x + 90, z: LUNCH.sidingSwitch.z });
  lunch.tick(1); lunch.pick('useSiding');
  assert.equal(lunch.find('jobs13:freeLunch:sidingThrown').length, 1);
  lunch.close();

  const late = boot(jobFiveMinutesLate, LATE.sector, { x: LATE.anchor.x + 100, z: LATE.anchor.z });
  late.state.combat.attachments.byId.a = { ownerId: 1, targetId: 2 };
  late.tick(1);
  assert.equal(late.inst._tugHired, false, 'roping the bus yourself never costs you the cut');
  late.pick('hireTug'); late.tick(12);
  assert.equal(late.find('jobs13:fiveMinutesLate:completed')[0].payload.method, 'tug_cut');
  late.close();
});

test("a new pilot's line lifts Vane's hull, and standing your ground takes the seat", () => {
  const h = boot(heistVanesOwnHull, VANES.sector, { x: VANES.anchor.x + 300, z: VANES.anchor.z });
  h.tick(1);
  h.state.combat.attachments.byId.a = { ownerId: 1, targetId: 2 };
  h.tick(26); h.pick('claimSeat');
  assert.equal(h.state.world.vaneStance, 'successor');
  h.close();
});

test('a thin line that needs longer than the sixty seconds still gets away with the hull', () => {
  const h = boot(heistVanesOwnHull, VANES.sector, { x: VANES.anchor.x + 300, z: VANES.anchor.z });
  h.tick(1);
  const rope = { ownerId: 1, targetId: 2 };
  h.state.combat.attachments.byId.a = rope;
  h.tick(26); h.pick('run');
  h.player.pos.x = VANES.anchor.x + 360; h.tick(50);
  assert.equal(h.state.world.vaneStance, undefined, 'out of the yard, not yet clear of it');
  h.player.pos.x = VANES.anchor.x + 900; h.tick(30);
  assert.equal(h.state.world.vaneStance, 'enemy');
  h.close();
});

test('the kid gets the lamps, and leaving takes the card down', () => {
  const h = boot(pl87Copycat, 'sector_ceres_belt', { x: 0, z: 0 });
  h.bus.emit('entity:killed', { id: 99, killerId: 1, cause: 'massline_whip' });
  h.tick(1);
  const kid = h.state.entities.get(h.inst._kidId);
  assert.ok(kid, 'the kid is on his way in from out of sight');
  kid.pos = { x: 100, z: 0 };
  h.tick(1); h.state.world.currentSectorId = 'sector_vesta_forge'; h.tick(1);
  assert.equal(h.cards.size, 1);
  h.player.pos.x = 5000; h.tick(1);
  assert.equal(h.cards.size, 0);
  h.player.pos.x = 0; h.tick(1); h.pick('applaud');
  assert.equal(h.find('plants:pl87:applauded').length, 1);
  h.close();

  // Live collision kill with a verified thrown impactLink also triggers; plain gun kills do not.
  const h2 = boot(pl87Copycat, 'sector_ceres_belt', { x: 0, z: 0 });
  h2.bus.emit('entity:killed', { id: 99, killerId: 1, tick: 100, presentation: { cause: 'kinetic' } });
  h2.tick(1);
  assert.equal(h2.find('plants:pl87:triedAndFailed').length, 0, 'gun kills do not trigger Copycat');
  h2.bus.emit('entity:killed', {
    id: 100, killerId: 1, tick: 100,
    presentation: { cause: 'ship_collision', impactLink: { actorId: 1, tag: 'massline_throw', appliedTick: 96 } },
  });
  h2.tick(1);
  const kid2 = h2.state.entities.get(h2.inst._kidId);
  assert.ok(kid2, 'the kid is on his way in');
  kid2.pos = { x: 100, z: 0 };
  h2.tick(1);
  assert.equal(h2.find('plants:pl87:triedAndFailed').length, 1, 'live thrown collision receipt triggers Copycat');
  h2.close();
});

const atCradle = () => boot(jobBorrowedAccordingToYou, BORROW.sector, { x: BORROW.anchor.x + 100, z: BORROW.anchor.z });

test('Tolliver takes the debt from the card, once', () => {
  const h = atCradle();
  h.tick(1); h.pick('payDebt');
  h.bus.emit('jobs13:borrowed:payDebt', {});
  h.tick(2);
  assert.equal(h.cards.size, 0, 'paid, the card stays down');
  assert.deepEqual(h.find('economy:chargeCredits').map(e => e.payload.amount), [600]);
  assert.equal(h.find('jobs13:borrowed:settled')[0].payload.method, 'paid');
  h.close();
});

test('a lost cradle takes the card down, and nothing is charged for the body that got its number', () => {
  const h = atCradle();
  h.tick(1);
  assert.equal(h.cards.size, 1);
  const stranger = { id: h.inst._cradleId, alive: true, data: {}, pos: { x: 5, z: 5 }, vel: { x: 0, z: 0 } };
  h.state.entities.set(stranger.id, stranger);
  h.bus.emit('jobs13:borrowed:payDebt', {});
  assert.equal(h.find('economy:chargeCredits').length, 0);
  assert.deepEqual(stranger.pos, { x: 5, z: 5 }, 'somebody else is not moved to the crescent');
  h.tick(1);
  assert.equal(h.cards.size, 0);
  h.close();
});

test('every answer crosses to the simulation worker', () => {
  for (const event of ['jobs13:borrowed:payDebt', 'jobs13:vanesHull:claimSeat', 'jobs13:freeLunch:useSiding', 'jobs13:fiveMinutesLate:hireTug',
    'jobs13:secondOwner:buyParts', 'plants:pl87:applaud']) assert.ok(MAIN_TO_SIM_BUS_EVENTS.has(event), event);
});
