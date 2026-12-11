// fh2-u-shelf-drop — THE SHELF DROP. A marked rich face in the Belt carries a loose shelf over
// its seam. The player's OWN held mining beam (fireGroup 2 through mining's _runPlayerBeam —
// the ordinary input route, no direct extraction calls) must cut crackCut ore-HP inside one
// short trailing window; automation extraction and cuts older than the window never count.
// At the crack threshold a real world cue fires at the face — the existing
// `mining.fracture.anticipation` presentation cue (composed stress burst + positioned
// fracture-warning crack sound through the adapters) — and only then does the one-second
// drop clock start: one payable boulder tumbles out among rubble that only ever hurts through
// ordinary collision. Latch it through the combat kernel's real attachment path for the pay,
// or dive clear and it tumbles past unpaid.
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
const CRACK_CUE_ID = 'mining.fracture.anticipation';

async function boot({ withDrone = false } = {}) {
  const hulls = [
    { hullId: 'ship_kestrel', pos: { x: ANCHOR.x + 150, z: ANCHOR.z + 150 }, isPlayer: true, factionId: 'faction_free' },
  ];
  if (withDrone) {
    hulls.push({ hullId: 'ship_kestrel', pos: { x: ANCHOR.x - 150, z: ANCHOR.z - 150 }, isPlayer: false, factionId: 'faction_free' });
  }
  const host = await bootRealPath({
    seed: SEED,
    systems: [spawnBudget, encounterDirector, economy, cargo, factions, lootShards, mining,
      'collisionConsequences', 'physics', combat],
    hulls,
  });
  const { state, bus } = host;
  state.world.currentSectorId = SECTOR;
  state.world.activeSector = { stations: [], fields: [], hazards: [], pois: [], gates: [] };
  state.player.credits = 5000;
  const events = [];
  for (const name of ['encounter:resolved', 'encounter:voice', 'economy:grantCredits', 'presentation:cue', 'mining:start']) {
    bus.on(name, (p) => events.push({ name, p: { ...p }, at: state.simTime }));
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
  const drone = withDrone ? host.hulls.find((e) => e.id !== state.playerId) : null;
  return { host, state, bus, director, live, w, events, ent, drone };
}

const outcomes = (h) => h.events.filter((e) => e.name === 'encounter:resolved').map((e) => e.p.outcome);
const grants = (h) => h.events.filter((e) => e.name === 'economy:grantCredits').map((e) => e.p.amount);
const crackCues = (h) => h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === CRACK_CUE_ID);
const runUntilResolved = (h, maxTicks) => h.host.step(maxTicks, { after: () => outcomes(h).length === 0 });

/**
 * Stage the player ship inside beam range of the face, aimed at it. Fixture placement only —
 * the cut itself below comes from the held beam through mining's own update.
 */
function stagePlayerAtFace(h, dist = 120) {
  const face = h.ent(h.w.faceId);
  const player = h.state.entities.get(h.state.playerId);
  assert.ok(face && player, 'face and player are live bodies');
  player.pos = { x: face.pos.x + dist, z: face.pos.z };
  player.vel = { x: 0, z: 0 };
  h.state.input.aimAngle = Math.atan2(face.pos.z - player.pos.z, face.pos.x - player.pos.x);
  return player;
}

/**
 * Hold the real player beam: fireGroup 2 is the ordinary Mine input; mining's update acquires
 * the face, locks it (state.player.miningTargetId) and extracts every tick. Re-stage each
 * second so the ship stays in range of the drifting face.
 */
function holdPlayerBeamTicks(h, ticks) {
  h.state.input.fireGroup = 2;
  let stepped = 0;
  while (stepped < ticks && h.w.phase === 'cutting') {
    stagePlayerAtFace(h);
    const n = Math.min(60, ticks - stepped);
    h.host.step(n);
    stepped += n;
  }
  h.state.input.fireGroup = null;
  return stepped;
}

function holdPlayerBeamUntilCracking(h, maxTicks = 6000) {
  const stepped = holdPlayerBeamTicks(h, maxTicks);
  assert.equal(h.w.phase, 'cracking',
    `the player's held beam cracks the shelf (stepped=${stepped}, windowCut=${h.w.cut})`);
  const starts = h.events.filter(
    (e) => e.name === 'mining:start' && e.p.targetId === h.w.faceId && e.p.minerId === h.state.playerId,
  );
  assert.ok(starts.length >= 1, 'mining itself started a player beam on the marked face');
  return stepped;
}

/**
 * Automation extraction: the exact applyMining(dps, dt, minerId) call mining drones reuse,
 * with a non-player miner — ore-HP falls through the shared pool but no player beam is held.
 */
function automationCut(h, oreToRemove) {
  assert.ok(h.drone, 'this boot carries an automation drone hull');
  const miningSystem = h.host.runtime.getSystem('mining');
  const face = h.ent(h.w.faceId);
  const oreFloor = face.data.oreHP - oreToRemove;
  let calls = 0;
  while (face.data.oreHP > oreFloor && calls < 200) {
    miningSystem.applyMining(h.w.faceId, 18, 1, h.drone.id);
    calls++;
    h.host.step(2);
  }
  assert.ok(face.data.oreHP <= oreFloor, `automation removed ${oreToRemove}+ ore-HP (calls=${calls})`);
  return calls;
}

/**
 * Latch through the real attachment path: the combat kernel creates the attachment itself
 * (physics joint, roster, and its own `tether:attached` emit the encounterDirector routes to
 * the encounter). Nothing is fabricated — if the kernel refuses, this fails here.
 */
function playerLatch(h, targetId) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const made = h.host.withFeatures(() => kernel.attachments.create({
    defId: 'tether_standard', ownerId: h.state.playerId, targetId,
  }));
  assert.equal(made.ok, true, `kernel refused the latch: ${JSON.stringify(made)}`);
  assert.ok(made.attachment && made.attachment.state === 'active', 'the attachment is live in the kernel');
  return made.attachment;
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
    // Untouched, nothing happens: no crack, no cue, no boulder, no resolution.
    h.host.step(120);
    assert.equal(h.w.phase, 'cutting');
    assert.equal(h.w.boulderId, null);
    assert.equal(crackCues(h).length, 0, 'no crack cue without a cut');
    assert.deepEqual(outcomes(h), []);
  } finally { h.host.dispose(); }
});

test('automation extraction alone never cracks the shelf; only the player beam inside the window does', async () => {
  const h = await boot({ withDrone: true });
  try {
    const face = h.ent(h.w.faceId);
    const oreStart = face.data.oreHP;
    // A drone works the face well past the crack threshold through the shared extraction call.
    automationCut(h, SHELF_DROP.crackCut + 60);
    assert.ok(face.data.oreHP < oreStart - SHELF_DROP.crackCut, 'automation really removed the ore');
    h.host.step(300);
    assert.equal(h.w.phase, 'cutting', 'automation cuts alone do not crack the shelf');
    assert.equal(h.w.boulderId, null, 'no boulder from automation work');
    assert.equal(crackCues(h).length, 0, 'no crack cue from automation work');
    assert.ok(h.w.cut < SHELF_DROP.crackCut, `banked player cut stays below threshold (cut=${h.w.cut})`);

    // A short player snip banks some window cut; idle past the window and it expires —
    // scattered cuts do not accumulate toward the drop.
    const snipTicks = holdPlayerBeamTicks(h, 240);
    assert.ok(snipTicks > 0 && h.w.phase === 'cutting', 'a short beam hold does not crack the shelf');
    assert.ok(h.w.cut > 0, `the short hold banked window cut (cut=${h.w.cut})`);
    h.host.step(Math.round((SHELF_DROP.crackWindowS + 5) * 60));
    assert.equal(h.w.phase, 'cutting', 'expired cuts do not crack the shelf later');
    assert.ok(h.w.cut < SHELF_DROP.crackCut, `window expired back under threshold (cut=${h.w.cut})`);

    // Now the sustained player beam: the crack comes from this window's cuts alone.
    holdPlayerBeamUntilCracking(h);
    assert.equal(crackCues(h).length, 1, 'the sustained player beam fires exactly one crack cue');
  } finally { h.host.dispose(); }
});

test('the crack cue fires at the face before the boulder spawns; the boulder latches through the kernel for the pay', async () => {
  const h = await boot();
  try {
    const face = h.ent(h.w.faceId);
    const oreBefore = face.data.oreHP;
    holdPlayerBeamUntilCracking(h);
    assert.ok(face.data.oreHP < oreBefore, 'the held beam cut ore out of the face');
    assert.ok(h.w.cut >= SHELF_DROP.crackCut, `window cut ${h.w.cut} reaches the crack threshold`);

    // The world cue fired at the crack moment, at the face, before anything fell.
    assert.equal(h.w.boulderId, null, 'no boulder during the crack second');
    assert.match(face.data.scanLabel, /CRACKING/);
    const cues = crackCues(h);
    assert.equal(cues.length, 1, 'exactly one crack cue fired');
    const cue = cues[0];
    assert.equal(cue.p.targetId, h.w.faceId, 'the cue names the marked face');
    assert.equal(cue.p.sourceEvent, 'shelf_drop:crack', 'the cue is the shelf crack, not a routine mining cue');
    assert.ok(
      Math.hypot(cue.p.position.x - face.pos.x, cue.p.position.z - face.pos.z) <= face.radius,
      'the cue bursts at the face itself',
    );
    assert.ok(Math.abs(cue.at - h.w.crackAt) < 1e-9,
      `the cue fired when the crack opened (cue at ${cue.at}, crackAt ${h.w.crackAt})`);
    assert.ok(h.w.dropAt - cue.at >= SHELF_DROP.crackTelegraphS - 1e-9,
      'the drop clock started only after the cue, with the full second of lead');

    h.host.step(30); // half the telegraph second
    assert.equal(h.w.boulderId, null, 'still nothing fallen inside the telegraph second');
    assert.equal(crackCues(h).length, 1, 'the cue does not re-fire during the telegraph');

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

    // Latch it through the kernel's own attachment path (which emits tether:attached itself).
    const player = h.state.entities.get(h.state.playerId);
    player.pos = { x: boulder.pos.x + 70, z: boulder.pos.z };
    player.vel = { x: 0, z: 0 };
    const before = h.state.player.credits;
    const attachment = playerLatch(h, h.w.boulderId);
    assert.equal(attachment.targetId, h.w.boulderId, 'the live attachment holds the boulder');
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
    holdPlayerBeamUntilCracking(h);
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
