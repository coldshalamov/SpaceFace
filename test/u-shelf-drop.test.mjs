// fh2-u-shelf-drop — THE SHELF DROP. A marked rich face in the Belt carries a loose shelf over
// its seam. Sustained beaming cuts the face with the real mining extraction (applyMining, the
// exact call the held beam makes every tick); at a quarter cut the shelf cracks, sounds, and
// gives one second before one payable boulder tumbles out among rubble that only ever hurts
// through ordinary collision. Latch the boulder for the pay, or dive clear and it tumbles past.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { economy } from '../src/systems/economy.js';
import { cargo } from '../src/systems/cargo.js';
import { factions } from '../src/systems/factions.js';
import { lootShards } from '../src/systems/lootShards.js';
import { combat } from '../src/systems/combat.js';
import { mining, isBeamTargetEligible } from '../src/systems/mining.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { SHELF_DROP } from '../src/data/encounters/8301-the-shelf-drop.js';

const SEED = 4242;
const SECTOR = 'sector_ceres_belt';
const ANCHOR = Object.freeze({ x: 7000, z: -6000 });
const SHAPE = 'the_shelf_drop';

async function boot() {
  const host = await bootRealPath({
    seed: SEED,
    systems: [spawnBudget, encounterDirector, economy, cargo, factions, lootShards, mining,
      'collisionConsequences', 'physics', combat],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: ANCHOR.x + 150, z: ANCHOR.z + 150 }, isPlayer: true, factionId: 'faction_free' }],
  });
  const { state, bus } = host;
  state.world.currentSectorId = SECTOR;
  state.world.activeSector = { stations: [], fields: [], hazards: [], pois: [], gates: [] };
  state.player.credits = 5000;
  const events = [];
  for (const name of ['encounter:resolved', 'encounter:voice', 'economy:grantCredits']) {
    bus.on(name, (p) => events.push({ name, p: { ...p } }));
  }
  const director = host.runtime.getSystem('encounterDirector');
  const res = director.requestAuthoredEncounter({
    shapeId: SHAPE, encounterId: 'test_shelf_drop', sectorId: SECTOR, anchor: { ...ANCHOR },
    zoneType: 'mining_belt', zoneRadius: 600, force: true,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const live = Object.values(state.encounterDirector.live).find((l) => l.shapeId === SHAPE);
  assert.ok(live, 'the shelf drop went live');
  const w = live.data.shelfDrop;
  host.step(4);
  const ent = (id) => state.entities.get(id);
  return { host, state, bus, director, live, w, events, ent };
}

const outcomes = (h) => h.events.filter((e) => e.name === 'encounter:resolved').map((e) => e.p.outcome);
const grants = (h) => h.events.filter((e) => e.name === 'economy:grantCredits').map((e) => e.p.amount);
const runUntilResolved = (h, maxTicks) => h.host.step(maxTicks, { after: () => outcomes(h).length === 0 });

/**
 * Cut the face with the mining system's own extraction — the same applyMining(dps, dt) the held
 * player beam calls per tick (mining.js _runPlayerBeam, verb 'extract'). Ore-HP falls through
 * the real producer; the encounter only reads the damage already done.
 */
function cutFaceUntilCracking(h) {
  const miningSystem = h.host.runtime.getSystem('mining');
  assert.ok(miningSystem && typeof miningSystem.applyMining === 'function', 'mining system is live');
  let calls = 0;
  while (h.w.phase === 'cutting' && calls < 400) {
    miningSystem.applyMining(h.w.faceId, 18, 1, h.state.playerId);
    calls++;
    h.host.step(2);
  }
  assert.equal(h.w.phase, 'cracking', `the sustained cut cracks the shelf (calls=${calls})`);
  return calls;
}

/** A real player line through the shared kernel — the attachment the encounter reads. */
function playerLatch(h, targetId) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const made = kernel.attachments.create({
    defId: 'tether_standard', ownerId: h.state.playerId, targetId,
  });
  const att = made && made.ok === true ? made.attachment : null;
  h.host.withFeatures(() => h.bus.emit('tether:attached', {
    targetId, actorId: h.state.playerId, byPlayer: true,
    attachmentId: att ? att.id : null,
  }));
  return att;
}

function stepUntilDropped(h, maxTicks = 600) {
  h.host.step(maxTicks, { after: () => h.w.phase !== 'dropped' });
}

test('registered for the Belt mining route, booked by the planner, and the marked face stands cuttable', async () => {
  const enc = ENCOUNTERS[SHAPE];
  assert.ok(enc, 'registered through the generated index');
  assert.deepEqual([...enc.zoneTypes], ['mining_belt']);
  assert.deepEqual([...enc.gates.sectorIds], ['sector_ceres_belt']);
  assert.equal(enc.script, 'selfRegistered');
  for (const outcome of ['latched', 'tumbled_past', 'left_standing']) {
    assert.ok(enc.receipts[outcome], `receipt for ${outcome}`);
  }

  const { planEncounters } = await import('../src/systems/encounterDirector.js');
  const { zonesForSector } = await import('../src/data/sectorZones.js');
  let booked = null;
  for (let day = 0; day < 365 && !booked; day++) {
    booked = planEncounters(4242, SECTOR, day, zonesForSector(SECTOR)).find((item) => item.shapeId === SHAPE) || null;
  }
  assert.ok(booked, 'planner never books the shelf drop at the Belt in 365 days');

  const h = await boot();
  try {
    const face = h.ent(h.w.faceId);
    assert.ok(face && face.alive !== false, 'the marked face is a live body');
    assert.equal(face.type, 'asteroid');
    assert.match(face.data.scanLabel, /MARKED FACE/);
    assert.equal(isBeamTargetEligible(face, h.state), true, 'the beam can cut the marked face');
    assert.equal(face.data.oreHP, SHELF_DROP.faceOreHP);
    // Untouched, nothing happens: no crack, no boulder, no resolution.
    h.host.step(120);
    assert.equal(h.w.phase, 'cutting');
    assert.equal(h.w.boulderId, null);
    assert.deepEqual(outcomes(h), []);
  } finally { h.host.dispose(); }
});

test('the crack telegraph precedes the drop by a second; the boulder is ropeable and latching it wires the pay', async () => {
  const h = await boot();
  try {
    const face = h.ent(h.w.faceId);
    const oreBefore = face.data.oreHP;
    cutFaceUntilCracking(h);
    assert.ok(face.data.oreHP < oreBefore, 'the real beam cut ore out of the face');
    assert.ok(h.w.cut >= SHELF_DROP.crackCut, `cut ${h.w.cut} reaches the crack threshold`);
    // The telegraph lands before anything falls: cracked label, voice line, still no boulder.
    assert.match(face.data.scanLabel, /CRACKING/);
    assert.equal(face.data.shelfCracking, true);
    assert.equal(h.w.boulderId, null, 'no boulder during the crack second');
    const crackVoice = h.events.find(
      (e) => e.name === 'encounter:voice' && /CRACK/.test(String(e.p.text)),
    );
    assert.ok(crackVoice, 'the crack is sounded on the voice wire');
    assert.ok(
      Math.abs(crackVoice.p.t - h.w.crackAt) < 1e-9,
      'the crack sounds when the crack phase opens',
    );
    h.host.step(30); // half the telegraph second
    assert.equal(h.w.boulderId, null, 'still nothing fallen inside the telegraph second');

    stepUntilDropped(h);
    assert.equal(h.w.phase, 'dropped');
    assert.ok(h.w.droppedAt - h.w.crackAt >= SHELF_DROP.crackTelegraphS - 1e-9,
      `drop follows the crack by a full second (${h.w.droppedAt - h.w.crackAt}s)`);
    const boulder = h.ent(h.w.boulderId);
    assert.ok(boulder && boulder.alive !== false, 'the payable boulder is a live body');
    assert.equal(boulder.type, 'asteroid');
    assert.match(boulder.data.scanLabel, /PAYABLE BOULDER/);
    assert.ok(isAttachable(boulder, h.state.playerId, h.state), 'the Massline can take the boulder');
    assert.ok(Math.hypot(boulder.vel.x, boulder.vel.z) > 0, 'the boulder tumbles out moving');
    assert.equal(h.w.rubbleIds.length, SHELF_DROP.rubbleCount, 'rubble comes down with it');
    for (const id of h.w.rubbleIds) {
      const rubble = h.ent(id);
      assert.ok(rubble && rubble.alive !== false, 'each rubble chunk is a live body');
      assert.ok(isAttachable(rubble, h.state.playerId, h.state), 'rubble is ordinary loose mass');
    }
    assert.match(face.data.scanLabel, /THE SHELF IS DOWN/);

    const before = h.state.player.credits;
    playerLatch(h, h.w.boulderId);
    runUntilResolved(h, 120);
    assert.deepEqual(outcomes(h), ['latched']);
    assert.deepEqual(grants(h), [SHELF_DROP.boulderPayCr]);
    assert.equal(h.state.player.credits, before + SHELF_DROP.boulderPayCr);
    assert.match(boulder.data.scanLabel, /LATCHED, PAY WIRED/);
    assert.ok(!(h.live.propIds || []).includes(h.w.boulderId),
      'the latched boulder is released to the world, not despawned by the resolve');
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['latched'], 'the pay resolves once');
    assert.deepEqual(grants(h), [SHELF_DROP.boulderPayCr], 'the pay is not wired twice');
  } finally { h.host.dispose(); }
});

test('dive clear: an unlatched boulder tumbles past the catch window unpaid', async () => {
  const h = await boot();
  try {
    cutFaceUntilCracking(h);
    stepUntilDropped(h);
    const boulder = h.ent(h.w.boulderId);
    assert.ok(boulder && boulder.alive !== false);
    const startPos = { x: boulder.pos.x, z: boulder.pos.z };
    h.host.step(30);
    assert.ok(
      Math.hypot(boulder.pos.x - startPos.x, boulder.pos.z - startPos.z) > 1,
      'the boulder really tumbles through the physics step',
    );
    // The catch window closes with no line on it — the pilot dove clear and let it go.
    h.state.simTime += SHELF_DROP.catchWindowS + 1;
    runUntilResolved(h, 600);
    assert.deepEqual(outcomes(h), ['tumbled_past']);
    assert.deepEqual(grants(h), [], 'no pay for a boulder left tumbling');
    h.host.step(120);
    assert.deepEqual(outcomes(h), ['tumbled_past'], 'the miss resolves once');
  } finally { h.host.dispose(); }
});
