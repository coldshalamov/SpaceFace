// R068: towjaw controller lookup/alloc rewrites must keep the exact winners,
// order and side effects of the per-hit rescans and temporary arrays they
// replaced. Expectations below are hand-derived from catalog constants
// (mechanism ids jaw=3 winch=4 drive=5 in this fixture, slots jaw/jaw... see
// TOWJAW_SLOTS in catalog.js) and from the seeded xorshift in controller.js.
// Run: node --test test/night-r068.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTowjawController } from '../src/features/towjaw/controller.js';
import { TOWJAW } from '../src/features/towjaw/catalog.js';
import { mechanismPosition, slotPosition } from '../src/features/towjaw/geometry.js';

const DT = 1 / 60;

function body(id, pos, extra = {}) {
  return { id, pos: { ...pos }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    mass: 12, radius: 7, hull: 60, hullMax: 60, alive: true, ...extra };
}
function baseWorld(extraDebris = []) {
  const boss = body(2, { x: 1200, z: -600 }, { mass: 420, inertiaY: 200, radius: 24, hull: 420, hullMax: 420 });
  const player = body(1, { x: 1290, z: -600 }, { mass: 24, radius: 8, hull: 200, hullMax: 200 });
  const mechanisms = Object.fromEntries(['jaw', 'winch', 'drive'].map((key, i) =>
    [key, body(3 + i, mechanismPosition(boss, key), { radius: 3.5, mass: 10 })]));
  const world = { simTime: 9000, sectorId: TOWJAW.sectorId, boss, player, mechanisms, debris: [...extraDebris] };
  return { world, boss, player, mechanisms };
}
function fresh(world, seed = 4242) {
  return createTowjawController({ seed, encounterId: 'night-r068', sectorId: TOWJAW.sectorId,
    origin: { ...world.boss.pos }, bossId: world.boss.id,
    mechanismIds: Object.fromEntries(Object.entries(world.mechanisms).map(([k, v]) => [k, v.id])),
    eligibleIds: world.debris.map(v => v.id) });
}
function step(controller, world) { world.simTime += DT; return controller.step(DT, world); }
const damage = result => result.commands.filter(c => c.type === 'damage' && c.reason === 'stolen-scrap');
const scrapEvents = result => result.events.filter(e => e.type === 'scrap-hit');

// Restore a crafted scavenge/exposed state (same seam controller.test.mjs uses).
function restored(controller, world, patch) {
  const snap = controller.snapshot();
  Object.assign(snap, patch);
  assert.equal(controller.restore(snap, world), true);
  return snap;
}
function latchedPlates(slots, firstId = 20) {
  return slots.map((slot, i) => ({ id: firstId + i, slot, status: 'latched', age: 1, settleS: 0, strainS: 0 }));
}
function commitFixture({ cycles = 0, seed = 4242, killJaw = false, movePlates = 0 } = {}) {
  const plateBodies = [0, 1, 2].map(slot => body(20 + slot, { x: 0, z: 0 }, { eligible: true }));
  const { world, boss, mechanisms } = baseWorld(plateBodies);
  [0, 1, 2].forEach(slot => { plateBodies[slot].pos = slotPosition(boss, slot); });
  if (movePlates) plateBodies.forEach(b => { b.pos = { x: b.pos.x + movePlates, z: b.pos.z + movePlates }; });
  if (killJaw) mechanisms.jaw.alive = false;
  const controller = fresh(world, seed);
  restored(controller, world, { phase: 'scavenge', phaseTime: 6, elapsed: 8, targetArmor: 3, cycles,
    armor: latchedPlates([0, 1, 2]) });
  world.hits = [];
  const result = step(controller, world);
  return { controller, world, plateBodies, result, view: controller.getView() };
}

test('R068 scrap hits: first writer wins per step, spent table follows mid-loop pushes', () => {
  // amount = clamp(12 * 80 * 0.45, 10, 80) = 80 for every accepted hit here.
  const scrap = body(20, { x: 1250, z: -600 }, { eligible: true });
  const viaIds = body(21, { x: 1260, z: -600 }, { eligible: false }); // eligible only via eligibleIds
  const { world } = baseWorld([scrap, viaIds]);
  const controller = fresh(world);
  world.hits = [
    { mechanism: 'winch', bodyId: 20, relativeSpeed: 80 },
    { mechanism: 'jaw', bodyId: 20, relativeSpeed: 80 }, // same body, spent by first hit this step
    { mechanism: 'bogus', bodyId: 20, relativeSpeed: 80 },
    { mechanism: 'winch', bodyId: 21, relativeSpeed: 80 },
    { mechanism: 'winch', bodyId: 999, relativeSpeed: 80 },
    { mechanism: 'winch', bodyId: 20, relativeSpeed: 10 }, // below thrownScrapMinSpeed 22
  ];
  const first = step(controller, world);
  assert.deepEqual(damage(first).map(c => [c.targetId, c.bodyId, c.amount]), [[4, 20, 80], [4, 21, 80]]);
  assert.deepEqual(scrapEvents(first).map(e => [e.entityId, e.mechanism]), [[20, 'winch'], [21, 'winch']]);
  assert.deepEqual(controller.snapshot().spentIds, [20, 21]);
  // Persistent contact next tick is still spent.
  world.hits = [{ mechanism: 'winch', bodyId: 20, relativeSpeed: 80 }];
  assert.deepEqual(damage(step(controller, world)), []);
  // Same-id respawn (new body object, same id) stays spent: spent is by id.
  world.debris.splice(0, 1, body(20, { x: 1100, z: -700 }, { eligible: true }));
  world.hits = [{ mechanism: 'winch', bodyId: 20, relativeSpeed: 80 }];
  assert.deepEqual(damage(step(controller, world)), []);
  // Missing hits array is a no-op, not a throw.
  delete world.hits;
  assert.deepEqual(damage(step(controller, world)), []);
});

test('R068 scrap hits: only the first 8 hits of a step are considered', () => {
  const debris = Array.from({ length: 9 }, (_, i) => body(30 + i, { x: 1250 + i * 5, z: -600 }, { eligible: true }));
  const { world } = baseWorld(debris);
  const controller = fresh(world);
  world.hits = debris.map(b => ({ mechanism: 'winch', bodyId: b.id, relativeSpeed: 80 }));
  const result = step(controller, world);
  assert.deepEqual(damage(result).map(c => c.bodyId), [30, 31, 32, 33, 34, 35, 36, 37]);
  assert.deepEqual(controller.snapshot().spentIds, [30, 31, 32, 33, 34, 35, 36, 37]);
});

test('R068 scrap hits: spent trim at maxTracked drops the new id, exactly as the rescan did', () => {
  // Original sequence per accepted hit: push(id); if length > 32, length = 32.
  // With 32 already spent, the push is trimmed straight back off, so a second
  // hit on the same new id in the SAME step damages again. A lookup table that
  // adds unconditionally at push time would wrongly block the second hit.
  const scrap = body(40, { x: 1250, z: -600 }, { eligible: true });
  const { world } = baseWorld([scrap]);
  const controller = fresh(world);
  restored(controller, world, { phase: 'exposed', phaseTime: 0, elapsed: 8,
    spentIds: Array.from({ length: 32 }, (_, i) => 100 + i) });
  world.hits = [
    { mechanism: 'winch', bodyId: 40, relativeSpeed: 80 },
    { mechanism: 'drive', bodyId: 40, relativeSpeed: 80 },
  ];
  const result = step(controller, world);
  assert.deepEqual(damage(result).map(c => [c.targetId, c.bodyId]), [[4, 40], [5, 40]]);
  const spent = controller.snapshot().spentIds;
  assert.equal(spent.length, 32);
  assert.equal(spent.includes(40), false);
  assert.deepEqual(spent.slice(0, 3), [100, 101, 102]);
});

test('R068 scrap hits: armor table is rebuilt per step (shrink, loss, same-id respawn)', () => {
  const plateBody = body(20, { x: 0, z: 0 }, { eligible: true });
  const { world, boss } = baseWorld([plateBody]);
  plateBody.pos = slotPosition(boss, 0);
  const controller = fresh(world);
  restored(controller, world, { phase: 'exposed', phaseTime: 0, elapsed: 8, targetArmor: 3,
    armor: latchedPlates([0]) });
  world.hits = [{ mechanism: 'winch', bodyId: 20, relativeSpeed: 80 }];
  const blocked = step(controller, world);
  assert.deepEqual(damage(blocked), [], 'an armored body cannot be spent scrap');
  assert.deepEqual(controller.snapshot().spentIds, []);
  // Body vanishes: reconcile removes the plate as lost. A stale armor table
  // kept across steps would still block the respawned id below.
  world.debris.splice(0, 1);
  world.hits = [];
  step(controller, world);
  assert.deepEqual(controller.snapshot().armor, []);
  assert.deepEqual(controller.snapshot().lostIds, [20]);
  // Same-id respawn: the scrap path never consulted lostIds (only feedstock
  // eligibility does), so the hit lands once and is then spent.
  world.debris.push(body(20, { x: 1250, z: -600 }, { eligible: true }));
  world.hits = [{ mechanism: 'winch', bodyId: 20, relativeSpeed: 80 }];
  assert.deepEqual(damage(step(controller, world)).map(c => c.bodyId), [20]);
  world.hits = [{ mechanism: 'winch', bodyId: 20, relativeSpeed: 80 }];
  assert.deepEqual(damage(step(controller, world)), [], 'the respawn hit spent the id');
});

// Slot mechanisms (catalog order): 0 jaw, 1 winch, 2 drive, 3 jaw, 4 winch, 5 drive.
// Old winner: free+enabled slots sorted by (mechanism already has armor, slot).
function reelFixture(plateSlots) {
  const plateBodies = plateSlots.map((slot, i) => body(20 + i, { x: 0, z: 0 }, { eligible: true }));
  const candidate = body(50, { x: 1250, z: -600 }, { eligible: true }); // 50 from boss, within reelRange
  const { world, boss } = baseWorld([...plateBodies, candidate]);
  plateSlots.forEach((slot, i) => { plateBodies[i].pos = slotPosition(boss, slot); });
  const controller = fresh(world);
  restored(controller, world, { phase: 'scavenge', phaseTime: 1, elapsed: 8, targetArmor: 6,
    armor: latchedPlates(plateSlots) });
  world.hits = [];
  const result = step(controller, world);
  const reel = result.events.find(e => e.type === 'reel-start');
  return { controller, reel, armor: controller.snapshot().armor };
}

test('R068 reelNext: first uncovered-mechanism slot wins, ties keep the lowest slot', () => {
  // armor=[slot3 jaw]: slot0 is jaw (mechanism already armored) so the winner
  // is slot1 winch, not the lowest free slot. Kills lowest-slot and
  // last-winner scans.
  let h = reelFixture([3]);
  assert.deepEqual([h.reel.entityId, h.reel.slot, h.reel.mechanism], [50, 1, 'winch']);
  assert.deepEqual(h.armor.map(p => [p.id, p.slot, p.status]), [[20, 3, 'latched'], [50, 1, 'reeling']]);
  // armor=[slot2 drive]: slot0 jaw uncovered -> slot0.
  h = reelFixture([2]);
  assert.deepEqual([h.reel.slot, h.reel.mechanism], [0, 'jaw']);
  // armor=[slot0 jaw, slot1 winch]: slot2 drive is first uncovered.
  h = reelFixture([0, 1]);
  assert.deepEqual([h.reel.slot, h.reel.mechanism], [2, 'drive']);
  // Empty armor: every mechanism uncovered, lowest slot overall wins.
  h = reelFixture([]);
  assert.deepEqual([h.reel.slot, h.reel.mechanism], [0, 'jaw']);
  // armor=[slot5 drive]: slot0 jaw uncovered -> slot0.
  h = reelFixture([5]);
  assert.deepEqual([h.reel.slot, h.reel.mechanism], [0, 'jaw']);
});

test('R068 step scavenge count: venting plates are not latched (no commit, no reel)', () => {
  // 3 plates in armor but only 2 latched: the fused latched count is 2, below
  // minArmor/targetArmor 3, so no commit; armor.length 3 >= targetArmor 3
  // blocks reelNext. Counting all plates as latched would wrongly commit.
  const plateBodies = [0, 1, 2].map(slot => body(20 + slot, { x: 0, z: 0 }, { eligible: true }));
  const candidate = body(50, { x: 1250, z: -600 }, { eligible: true });
  const { world, boss } = baseWorld([...plateBodies, candidate]);
  [0, 1, 2].forEach(slot => { plateBodies[slot].pos = slotPosition(boss, slot); });
  const controller = fresh(world);
  const armor = latchedPlates([0, 1, 2]);
  armor[2].status = 'venting';
  restored(controller, world, { phase: 'scavenge', phaseTime: 6, elapsed: 8, targetArmor: 3, armor });
  world.hits = [];
  const result = step(controller, world);
  assert.equal(controller.getView().phase, 'scavenge');
  assert.equal(controller.getView().attack, null);
  assert.equal(result.events.some(e => e.type === 'reel-start'), false);
  assert.equal(result.events.some(e => e.type === 'telegraph-start'), false);
});

test('R068 commitAttack: preferred rotation wins whenever it is eligible', () => {
  // preferred index = (cycles + seed % 3) % 3 over [grapple, shotgun, ram];
  // 4242 % 3 = 0, 7331 % 3 = 2. All three mechanisms are covered here.
  // The count pass consumes no random(): the only preferred-path draw is the
  // geometry side (call 2 overall, init being call 1). 4242 call 2 = 0.0207
  // (side -1, rng state 88795393); 7331 call 2 = 0.6285 (side +1, state
  // 2699370297) while its call 3 = 0.3878 (side -1), so an extra count-pass
  // draw flips 7331's side and shifts both post-commit rng states.
  const grapple = commitFixture({ cycles: 0, seed: 4242 });
  assert.equal(grapple.view.attack.kind, 'grapple');
  assert.equal(grapple.view.attack.side, -1);
  assert.equal(grapple.controller.snapshot().rng, 88795393);
  const shotgun = commitFixture({ cycles: 1, seed: 4242 });
  assert.equal(shotgun.view.attack.kind, 'shotgun');
  assert.deepEqual(shotgun.view.attack.ammo.map(a => a.id), [21, 20]); // sideOf order at commit
  assert.equal(commitFixture({ cycles: 2, seed: 4242 }).view.attack.kind, 'ram');
  const ram7331 = commitFixture({ cycles: 0, seed: 7331 });
  assert.equal(ram7331.view.attack.kind, 'ram');
  assert.equal(ram7331.view.attack.side, 1);
  assert.equal(ram7331.controller.snapshot().rng, 2699370297);
  assert.equal(grapple.view.phase, 'commit');
});

test('R068 commitAttack: seeded fallback index, preferred consumed no random', () => {
  // Jaw dead -> grapple ineligible, choices = [shotgun, ram] (catalog order).
  // Controller init consumes random() call 1 (targetArmor); restore keeps that
  // rng state and this one-step path consumes nothing else before the pick,
  // so the pick is call 2 of the xorshift: seed 4242 -> 0.0207, *2 -> index 0
  // (shotgun); seed 4257 -> 0.7844, *2 -> index 1 (ram). A last-eligible
  // mutant picks ram for 4242; a first-eligible mutant picks shotgun for 4257.
  // Seed 4011 separates call 2 from call 3: 0.0959 -> index 0 (shotgun) vs
  // 0.9818 -> index 1 (ram), where 4242/4257 land on the same index either way.
  // Post-commit rng is the state after call 3 (pick, then geometry):
  // 4242 -> 1429619636, 4257 -> 3141037199, 4011 -> 4216785636. An extra
  // count-pass draw shifts every one of these by one call.
  const fb4242 = commitFixture({ cycles: 0, seed: 4242, killJaw: true });
  assert.equal(fb4242.view.attack.kind, 'shotgun');
  assert.equal(fb4242.controller.snapshot().rng, 1429619636);
  const fb4257 = commitFixture({ cycles: 0, seed: 4257, killJaw: true });
  assert.equal(fb4257.view.attack.kind, 'ram');
  assert.equal(fb4257.controller.snapshot().rng, 3141037199);
  const fb4011 = commitFixture({ cycles: 0, seed: 4011, killJaw: true });
  assert.equal(fb4011.view.attack.kind, 'shotgun'); // call 2 index 0; call 3 would pick ram
  assert.equal(fb4011.view.attack.side, 1); // geometry is call 3 (0.9818)
  assert.equal(fb4011.controller.snapshot().rng, 4216785636);
});

test('R068 commitAttack: no covered mechanism opens recovery instead of inventing an attack', () => {
  // Plates displaced +80 this tick: still latched in armor (strain < hold),
  // but off every mechanism ray, so all mechanisms are exposed at commit.
  // Seed 4242 call 1 leaves rng at 2325044656; an extra count-pass draw
  // before the no-covered return would leave 88795393 (call 2) instead.
  const { controller, view, result } = commitFixture({ movePlates: 80 });
  assert.equal(view.phase, 'exposed');
  assert.equal(view.attack, null);
  assert.equal(view.armorCount, 3);
  assert.equal(controller.snapshot().rng, 2325044656);
  assert.deepEqual(result.events.filter(e => e.type === 'phase').map(e => [e.phase, e.reason]),
    [['exposed', 'no-covered-mechanism']]);
});

test('R068 shotgun startAttack: seated feed launches in ammo order and spends each plate', () => {
  const { controller, world } = commitFixture({ cycles: 1, seed: 4242 });
  assert.deepEqual(controller.getView().attack.ammo.map(a => a.id), [21, 20]);
  let launched = null;
  for (let i = 0; i < 300 && !launched; i++) {
    const result = step(controller, world);
    const rows = result.commands.filter(c => c.type === 'launchScrap');
    if (rows.length) launched = rows;
  }
  assert.ok(launched, 'shotgun must fire with seated latched feed');
  assert.deepEqual(launched.map(c => c.entityId), [21, 20]);
  assert.deepEqual(controller.snapshot().armor.map(p => p.id), [22]);
  assert.deepEqual(controller.snapshot().spentIds, [21, 20]);
});

test('R068 shotgun startAttack: displaced ammo cancels with no launches and no spends', () => {
  const { controller, world, plateBodies } = commitFixture({ cycles: 1, seed: 4242 });
  const victim = plateBodies.find(b => b.id === 20);
  victim.pos = { x: victim.pos.x + 60, z: victim.pos.z + 60 };
  let outcome = null;
  for (let i = 0; i < 300 && !outcome; i++) {
    const result = step(controller, world);
    if (result.commands.some(c => c.type === 'launchScrap')
      || result.events.some(e => e.type === 'telegraph-cancel')) outcome = result;
  }
  assert.ok(outcome, 'displaced shotgun feed must resolve before firing');
  assert.deepEqual(outcome.commands.filter(c => c.type === 'launchScrap'), []);
  assert.deepEqual(outcome.events.filter(e => e.type === 'telegraph-cancel').map(e => e.reason),
    ['shotgun-feed-displaced']);
  assert.deepEqual(controller.snapshot().spentIds, []);
  assert.equal(controller.getView().phase, 'exposed');
});

test('R068 scrap hits: candidate visits and slice allocations per step', () => {
  // Six latched plates (none is body 99), winch exposed by displacing its two
  // cover bodies this tick. Body 99's id is a counting getter placed last in
  // debris, so earlier find() scans stop before it; only processScrapHits
  // reads it. Hand count for the table version, one accepted hit:
  //   bodyById find 1 + armored.has 1 + spent.has 1 + spentIds.push 1
  //   + spent.add 1 + damage command bodyId 1 + scrap-hit event entityId 1 = 7.
  // The old armor.some read body.id once per plate (6) instead of one has:
  // 1 + 6 + 1 + 1 + 1 + 1 = 11. Slice calls in this exposed-phase step: the
  // old (world.hits).slice(0, 8) plus one model.armor.slice(0, 6) per
  // mechanism cover check (3) = 4; the fused loop adds none -> 3.
  const plateBodies = [0, 1, 2, 3, 4, 5].map(slot => body(20 + slot, { x: 0, z: 0 }, { eligible: true }));
  let reads = 0;
  const counted = { pos: { x: 1250, z: -600 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    mass: 12, radius: 7, hull: 60, hullMax: 60, alive: true, eligible: true };
  Object.defineProperty(counted, 'id', { get() { reads++; return 99; }, enumerable: true });
  const { world, boss } = baseWorld([...plateBodies, counted]);
  [0, 1, 2, 3, 4, 5].forEach(slot => { plateBodies[slot].pos = slotPosition(boss, slot); });
  plateBodies[1].pos = { x: plateBodies[1].pos.x + 80, z: plateBodies[1].pos.z + 80 };
  plateBodies[4].pos = { x: plateBodies[4].pos.x + 80, z: plateBodies[4].pos.z + 80 };
  const controller = fresh(world);
  restored(controller, world, { phase: 'exposed', phaseTime: 0, elapsed: 8, targetArmor: 6,
    armor: latchedPlates([0, 1, 2, 3, 4, 5]) });
  world.hits = [{ mechanism: 'winch', bodyId: 99, relativeSpeed: 80 }];
  reads = 0;
  const originalSlice = Array.prototype.slice;
  let sliceCalls = 0;
  Array.prototype.slice = function (...args) { sliceCalls++; return originalSlice.apply(this, args); };
  let result;
  try { result = step(controller, world); } finally { Array.prototype.slice = originalSlice; }
  assert.equal(controller.getView().mechanisms.winch.exposed, true, 'setup: winch must be exposed');
  assert.deepEqual(damage(result).map(c => [c.targetId, c.bodyId]), [[4, 99]]);
  assert.equal(reads, 7);
  assert.equal(sliceCalls, 3);
});
