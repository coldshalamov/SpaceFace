// fh2-u-countersign — COUNTERSIGN. A checkpoint gun on the trade lane answers only to a
// keyed order, and the key is a loose pod body beside its socket. Latch the key and
// carry it, and the gun's doctrine breaks to weapons-free on its own crew (an
// adapter-honoured doctrine cue bursts at the gun, the crew turn tail) and fires
// REAL projectiles at them through the weapons owner's spawn path — muzzle
// combat:fire, physical rounds, the ordinary hit path — for exactly as long as
// the key rides the line. The pay wires only on crew the GUN killed (squadKill attribution). The pilot's own kills never pay as turned. Cutting the key after
// the turn resolves cut_loose on the spot; hard sector departure resolves the
// authored left; a destroyed key resolves key_lost; the window ending untouched
// resolves left.
//
// Driven on the ordinary route, as the fixed fourth-toll/ceres/blackout tests
// drive theirs: the real planner booking queues on sector:enter, the director
// pump fires it with the player in the zone, and latch/cut are the real player
// tether inputs through tetherGameplay into the combat kernel — no authored
// force-entry, no direct kernel attachment calls.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootRealPath, OPEN_SPACE_BOUNDS } from '../scripts/lib/bench/realPath.mjs';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { encounterDirector, planEncounters } from '../src/systems/encounterDirector.js';
import { economy } from '../src/systems/economy.js';
import { cargo } from '../src/systems/cargo.js';
import { factions } from '../src/systems/factions.js';
import { lootShards } from '../src/systems/lootShards.js';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay, isAttachable } from '../src/systems/tetherGameplay.js';
import { presentationAdapters } from '../src/systems/presentationAdapters.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { FACTION_BY_ID } from '../src/data/factions.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { ENCOUNTER_REPETITION_DAY_SECONDS } from '../src/systems/encounterScripts.js';
import { COUNTERSIGN } from '../src/data/encounters/8305-countersign.js';

const SEED = 4242;
const SECTORS = ['sector_helios_prime', 'sector_tethys_junction'];
const SHAPE = 'the_countersign';
const CREW_FACTION = 'faction_mts';
const BREAK_CUE = 'combat.doctrine.break';
const ACTION_CUE = 'combat.doctrine.action';

// A real deterministic planner booking, kept fixed so each case does not rescan a year.
function findBookedPlan() {
  const day = 138;
  const sectorId = 'sector_tethys_junction';
  const item = planEncounters(SEED, sectorId, day, zonesForSector(sectorId))
    .find((entry) => entry.shapeId === SHAPE && entry.zoneType === 'trade_lane');
  assert.ok(item, 'planner books the countersign on the trade lane');
  return { item, sectorId, day };
}

async function boot() {
  const booking = await findBookedPlan();
  const anchor = booking.item.zoneCenter;
  const host = await bootRealPath({
    seed: SEED,
    bounds: OPEN_SPACE_BOUNDS,
    systems: [spawnBudget, encounterDirector, economy, cargo, factions, lootShards,
      'tacticalAI', 'flightV3', 'aiPorts', 'weapons', 'collisionConsequences', 'physics', combat,
      tetherGameplay, presentationAdapters],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: anchor.x + 120, z: anchor.z - 120 }, isPlayer: true, factionId: 'faction_free' }],
  });
  const { state, bus } = host;
  const events = [];
  for (const name of [
    'encounter:resolved', 'economy:grantCredits', 'faction:repDelta',
    'presentation:cue', 'presentation:cueApplied', 'audio:cue', 'combat:fire',
    'tether:attached', 'tether:broken', 'tether:latchDenied',
  ]) {
    bus.on(name, (p) => events.push({ name, p: { ...p } }));
  }
  // The director's real entry: sector day set to the booking's day, the player
  // inside the booked trade-lane zone, sector:enter plans the booking into
  // pending, and the pump fires it through its pacing/proximity gates.
  host.withFeatures(() => {
    state.world.currentSectorId = booking.sectorId;
    state.world.activeSector = { stations: [], fields: [], hazards: [], pois: [], gates: [] };
    state.simTime = booking.day * ENCOUNTER_REPETITION_DAY_SECONDS;
    state.player.credits = 5000;
    bus.emit('sector:enter', { sectorId: booking.sectorId });
  });
  const director = host.runtime.getSystem('encounterDirector');
  const dir = state.encounterDirector;
  const planned = (dir.pending || []).find((p) => p.encounterId === booking.item.encounterId);
  assert.ok(planned && planned.shapeId === SHAPE, 'the planner booking entered the director pending queue');
  // Advance the real clock to the booking and isolate it from unrelated ambient scenes.
  dir.pending = [planned];
  state.simTime = planned.dueAt + 1;
  const liveOf = () => Object.values(dir.live || {}).find((l) => l.shapeId === SHAPE) || null;
  host.step(60 * 30, { after: () => !liveOf() });
  const live = liveOf();
  assert.ok(live, 'the director pump fired the planned countersign');
  assert.equal(live.id, booking.item.encounterId, 'the live encounter is the planner booking itself');
  // Schedule isolation AFTER the real activation: no ambient schedule refires mid-scene.
  dir.pending.length = 0;
  for (const other of Object.values(dir.live || {})) {
    if (other.id !== live.id) director.abort(other, 'test_isolation');
  }
  host.step(4);
  const w = live.data.countersign;
  assert.ok(w, 'the fired scene carries its countersign state');
  const ent = (id) => state.entities.get(id);
  return { host, state, bus, director, live, w, events, ent, booking: booking.item, sectorId: booking.sectorId };
}

// Other planned neighbours may resolve during long waits (a patrol scan resolves
// 'clean') — this encounter's outcomes are scoped by its shape.
const outcomes = (h) => h.events.filter((e) => e.name === 'encounter:resolved' && e.p.shape === SHAPE).map((e) => e.p.outcome);
const grants = (h) => h.events.filter((e) => e.name === 'economy:grantCredits' && e.p.reason === 'the_countersign:checkpoint_cleared').map((e) => e.p.amount);
const reps = (h) => h.events
  .filter((e) => e.name === 'faction:repDelta' && String(e.p.reason || '').startsWith('the_countersign'))
  .map((e) => ({ factionId: e.p.factionId, delta: e.p.delta, reason: e.p.reason }));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Resulting player truth: credits and crew standing as the owning systems hold them. */
function snapshot(h) {
  const rec = h.state.factions && h.state.factions[CREW_FACTION];
  const rep = rec && Number.isFinite(rec.rep)
    ? rec.rep
    : ((NEW_GAME.factionRep && NEW_GAME.factionRep[CREW_FACTION] != null)
      ? NEW_GAME.factionRep[CREW_FACTION]
      : (FACTION_BY_ID.get(CREW_FACTION)?.startingRep ?? 0));
  return { credits: h.state.player.credits, rep };
}

/** Every rep write to the crew faction during the scene, by reason (ledger cross-check). */
function repWrites(h) {
  return h.events
    .filter((e) => e.name === 'faction:repDelta' && e.p.factionId === CREW_FACTION)
    .map((e) => ({ delta: e.p.delta, reason: e.p.reason }));
}

function stepUntil(h, maxTicks, predicate) {
  let ticks = 0;
  h.host.step(maxTicks, { after: () => { ticks++; return !predicate(); } });
  return ticks;
}

function playerEnt(h) {
  return h.state.entities.get(h.state.playerId);
}

/** The active player-owned kernel attachment on a body, if the line is on it. */
function kernelLineOn(h, targetId) {
  return h.host.withFeatures(() => {
    const kernel = getCombatKernel({ state: h.state, bus: h.bus });
    const rows = (kernel && kernel.attachments && kernel.attachments.listForEntity(targetId)) || [];
    return rows.find((a) => a && a.state === 'active' && a.ownerId === h.state.playerId) || null;
  });
}

/** Stage the player ship within latch range of the key (fixture placement only). */
function stagePlayerAtKey(h) {
  const key = h.ent(h.w.keyId);
  const player = playerEnt(h);
  assert.ok(key && player, 'key and player are live bodies');
  player.pos = { x: key.pos.x + 60, z: key.pos.z };
  player.vel = { x: 0, z: 0 };
  h.state.input.aimAngle = Math.atan2(key.pos.z - player.pos.z, key.pos.x - player.pos.x);
  return player;
}

/**
 * Latch through the real player tether input: nearest-mode Massline fire
 * (`state.input.actions.tetherFire`) into tetherGameplay, which acquires the
 * nearest attachable body and creates the kernel attachment itself. Nothing
 * is fabricated — if the input path refuses, this fails here with its denials.
 */
function latchKeyViaInput(h) {
  for (let attempt = 0; attempt < 6; attempt++) {
    stagePlayerAtKey(h);
    h.state.input.tetherMode = 'nearest';
    h.state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
    h.host.step(2);
    h.state.input.actions = { tetherFire: false, tetherCut: false, reelDelta: 0 };
    h.host.step(2);
    const line = kernelLineOn(h, h.w.keyId);
    if (line) return line;
    h.host.step(30);
  }
  const denials = h.events.filter((e) => e.name === 'tether:latchDenied').map((e) => e.p.reason);
  assert.fail(`real tether input never latched the key (denials: ${denials.join(', ') || 'none'})`);
  return null;
}

/** Cut the line through the real massline cut input, as a pilot releasing the tow does. */
function cutLineViaInput(h) {
  h.state.input.actions = { tetherFire: false, tetherCut: true, reelDelta: 0, massline: { cut: true } };
  h.host.step(2);
  h.state.input.actions = { tetherFire: false, tetherCut: false, reelDelta: 0 };
  h.host.step(10);
  assert.equal(kernelLineOn(h, h.w.keyId), null, 'the cut input really took the line off the key');
}

/** One real kernel damage packet from the player onto a body — the hit the kernel routes. */
function playerHit(h, targetId, kinetic = 10000) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const hit = h.host.withFeatures(() => kernel.routeDamage({
    attackerId: h.state.playerId,
    targetId,
    packet: {
      channels: { kinetic, thermal: 0, ion: 0, plasma: 0, phase: 0 },
      penetration: 0, shieldBypass: 1, heat: 0,
      flags: { ignoreFriendlyFire: true, allowAnyTarget: true },
    },
    origin: { kind: 'weapon', id: h.state.playerId },
  }));
  assert.equal(hit.ok, true, `kernel damage refused on ${targetId}: ${JSON.stringify(hit)}`);
  return hit;
}

/**
 * Adapter acceptance: a cue the encounter emitted must come back through
 * presentationAdapters with effect lanes produced — a vfx output and an audio
 * output — not merely exist on the raw bus. (A bare cue with no lane/budget
 * produces neither, which is the defect this pins.)
 */
function assertAdapterAccepted(h, cueId, sourceEvent) {
  const applied = h.events.filter((e) => e.name === 'presentation:cueApplied'
    && e.p.id === cueId && e.p.sourceEvent === sourceEvent);
  assert.ok(applied.length >= 1, `adapter saw the ${cueId} cue for ${sourceEvent}`);
  const ok = applied.find((e) => e.p.outputs && e.p.outputs.vfx && e.p.outputs.audio);
  assert.ok(ok, `adapter produced vfx+audio for ${sourceEvent} (applied: ${JSON.stringify(applied.map((e) => e.p.outputs))})`);
  const voices = h.events.filter((e) => e.name === 'audio:cue' && e.p.cueId === cueId);
  assert.ok(voices.length >= 1, `a sound played for ${cueId} (${sourceEvent})`);
  return ok;
}

test('registered for the trade-lane route, activated by the real planner pump, gun safed on its beat; idle window resolves left unpaid', async () => {
  const enc = ENCOUNTERS[SHAPE];
  assert.ok(enc, 'registered through the generated index');
  assert.deepEqual([...enc.zoneTypes], ['trade_lane']);
  assert.deepEqual([...enc.gates.sectorIds].sort(), ['sector_helios_prime', 'sector_tethys_junction']);
  assert.equal(enc.script, 'selfRegistered');
  for (const outcome of ['turned', 'cut_loose', 'crew_down', 'gun_lost', 'key_lost', 'left']) {
    assert.ok(enc.receipts[outcome], `receipt for ${outcome}`);
  }

  const h = await boot();
  try {
    assert.equal(h.booking.zoneType, 'trade_lane', 'the booking sits on a real trade-lane zone');
    assert.equal(h.booking.zoneCenter.x, h.live.plan.zoneCenter.x, 'the scene stands at the booked zone');

    const gun = h.ent(h.w.gunId);
    assert.ok(gun && gun.alive !== false, 'the checkpoint gun is a live hull');
    assert.equal(gun.factionId, CREW_FACTION);
    assert.match(gun.data.scanLabel, /CHECKPOINT GUN — SAFED/);
    assert.equal(gun.data.ai.passive, true, 'the gun is safed without the key');
    assert.equal(gun.data.ai.lawful, true, 'the gun holds a lawful station');
    assert.equal(gun.data.ai.activity.kind, 'transit', 'the safed gun flies its beat, not a freeze');
    assert.equal(gun.data.ai.roe, 'hold_fire');

    assert.equal(h.w.crewIds.length, 2, 'two crew hulls hold the checkpoint');
    for (const id of h.w.crewIds) {
      const crew = h.ent(id);
      assert.ok(crew && crew.alive !== false, 'each crew hull is a live body');
      assert.equal(crew.factionId, CREW_FACTION);
      assert.match(crew.data.scanLabel, /CHECKPOINT CREW — ON THE BEAT/);
      assert.equal(crew.data.ai.activity.kind, 'transit', 'each crew hull flies its beat');
      assert.equal(crew.data.ai.roe, 'hold_fire');
    }

    const key = h.ent(h.w.keyId);
    assert.ok(key && key.alive !== false, 'the countersign key is a live body');
    assert.match(key.data.scanLabel, /COUNTERSIGN KEY/);
    assert.equal(isAttachable(key, h.state.playerId, h.state), true, 'the Massline can take the key');

    // The post furniture is real wreck bodies, never the default beacon prop.
    assert.equal(h.w.pylonIds.length, 2, 'two pylons mark the gun beat');
    for (const id of h.w.pylonIds) assert.equal(h.ent(id).type, 'wreck', 'each pylon is a wreck body');
    assert.equal(h.ent(h.w.socketId).type, 'wreck', 'the key socket is a wreck body');

    // Untouched, the beats really fly and nothing flips or resolves.
    const gunStart = { ...gun.pos };
    const crewStart = h.w.crewIds.map((id) => ({ ...h.ent(id).pos }));
    stepUntil(h, 60 * 25, () => dist(gun.pos, gunStart) > 120);
    assert.ok(dist(gun.pos, gunStart) > 120,
      `the safed gun really flew its beat (${Math.round(dist(gun.pos, gunStart))}wu)`);
    assert.equal(h.w.flipped, false);
    assert.deepEqual(outcomes(h), []);
    assert.deepEqual(grants(h), []);
    assert.equal(h.state.player.credits, 5000);
    assert.ok(crewStart.some((p, i) => dist(h.ent(h.w.crewIds[i]).pos, p) > 40),
      'the crew really flew their beats too');

    // Idle: the window ending untouched resolves the authored left, unpaid, unpenalised.
    const before = snapshot(h);
    h.state.simTime += COUNTERSIGN.windowS + 1;
    stepUntil(h, 60 * 30, () => outcomes(h).length > 0);
    assert.deepEqual(outcomes(h), ['left'], 'an untouched checkpoint stands at the window end');
    // Resulting truth, scoped the way the blackout/ceres harnesses scope it:
    // the purse is exact, and this encounter wrote no standing at all (its
    // reason-scoped intents are empty and the crew faction saw no rep write
    // during the scene — factions' lazily seeded record is not a write).
    assert.equal(snapshot(h).credits, before.credits, 'leaving it standing pays nothing');
    assert.deepEqual(repWrites(h), [], 'no crew-faction standing was written by an untouched idle');
    assert.deepEqual(reps(h), [], 'the encounter wrote no rep intent');
    assert.deepEqual(grants(h), []);
    assert.deepEqual(reps(h), []);
  } finally { h.host.dispose(); }
});

test('carrying the key flips the gun (adapter-honoured cue at the gun); cutting it via the real input resolves cut_loose with the gun safed', async () => {
  const h = await boot();
  try {
    const gun = h.ent(h.w.gunId);
    const before = snapshot(h);

    const attachment = latchKeyViaInput(h);
    assert.equal(attachment.targetId, h.w.keyId);

    stepUntil(h, 60 * 20, () => h.w.flipped === true);
    assert.equal(h.w.flipped, true, 'carrying the key flips the gun');
    assert.equal(h.w.flippedEver, true);
    assert.equal(h.w.flipCount, 1);
    assert.equal(gun.data.ai.passive, false, 'the turned gun is no longer safed');
    assert.equal(gun.data.ai.roe, 'weapons_free', 'the turned gun is weapons-free');
    assert.equal(gun.data.ai.activity.kind, 'attack_run', 'the gun runs at its crew target');
    assert.ok(h.w.crewIds.includes(gun.data.ai.activity.targetId), 'the gun target is one of its own crew');
    assert.equal(gun.data.ai.retaliationTargetId, gun.data.ai.activity.targetId,
      'the gun holds the sanctioned explicit-target authority on its crew');
    assert.match(gun.data.scanLabel, /COUNTERSIGNED, FIRING ON ITS CREW/);
    // The flip cue is real presentation: the adapter turns it into effect + sound at the gun.
    assertAdapterAccepted(h, BREAK_CUE, 'countersign:gun_turned');
    const turnedCues = h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === BREAK_CUE
      && e.p.sourceEvent === 'countersign:gun_turned');
    assert.equal(turnedCues.length, 1, 'exactly one doctrine-break cue fires at the gun on the flip');
    assert.equal(turnedCues[0].p.targetId, h.w.gunId);
    assert.ok(turnedCues[0].p.lanes && turnedCues[0].p.lanes.vfx, 'the flip cue carries a vfx lane');
    assert.ok(turnedCues[0].p.budgets && turnedCues[0].p.budgets.voices > 0, 'the flip cue carries a voice budget');
    assert.ok(dist(turnedCues[0].p.position, gun.pos) < 400, 'the cue bursts at the gun hull');
    assert.deepEqual(outcomes(h), [], 'attaching alone resolves nothing');
    assert.deepEqual(snapshot(h), before, 'standing and purse are untouched until the turn has consequences');

    // The crew's real answer: they turn tail from their own gun.
    for (const id of h.w.crewIds) {
      const crew = h.ent(id);
      assert.match(crew.data.scanLabel, /RUNNING FROM THEIR OWN GUN/);
      assert.equal(crew.data.ai.activity.kind, 'transit');
    }

    // Cut the key through the real input: the gun safes in the world AND the
    // encounter resolves on its authored cut receipt — it does not idle to left.
    cutLineViaInput(h);
    stepUntil(h, 60 * 20, () => outcomes(h).length > 0);
    assert.deepEqual(outcomes(h), ['cut_loose'], 'cutting a turned key resolves cut_loose, not an idle left');
    assert.equal(h.w.flipped, false, 'the cut flips the gun back');
    assert.equal(gun.data.ai.passive, true, 'the safed gun is passive again');
    assert.equal(gun.data.ai.roe, 'hold_fire', 'the safed gun holds fire again');
    assert.equal(gun.data.ai.retaliationTargetId, undefined, 'the explicit-target authority is gone');
    assert.equal(gun.data.ai.activity.kind, 'transit',
      'the gun is back on its beat transit');
    assertAdapterAccepted(h, BREAK_CUE, 'countersign:gun_safed:key_cut');
    assert.deepEqual(grants(h), [], 'a cut before any crew was cleared pays no salvage');
    assert.deepEqual(reps(h), [
      { factionId: CREW_FACTION, delta: COUNTERSIGN.repCutMts, reason: 'the_countersign_cut_loose' },
    ]);
    const after = snapshot(h);
    assert.equal(after.credits, before.credits, 'the purse is untouched by a cut');
    assert.equal(after.rep, before.rep + COUNTERSIGN.repCutMts,
      `resulting standing carries exactly the cut penalty (before=${before.rep}, after=${after.rep}, writes=${JSON.stringify(repWrites(h))})`);
  } finally { h.host.dispose(); }
});

test('the turned gun really shoots its crew down and off the post — real projectiles, gun-attributed damage, exact turned pay', async () => {
  const h = await boot();
  try {
    const before = snapshot(h);
    const attachment = latchKeyViaInput(h);
    assert.equal(attachment.targetId, h.w.keyId);
    stepUntil(h, 60 * 20, () => h.w.flipped === true);
    assert.equal(h.w.flipped, true, 'carrying the key flipped the gun');

    const gun = h.ent(h.w.gunId);
    const vitalAtFlip = {};
    for (const id of h.w.crewIds) {
      const crew = h.ent(id);
      vitalAtFlip[id] = (Number(crew.hull) || 0) + (Number(crew.shield) || 0);
    }

    // Keep the key on the line and watch the bodies: real projectile bodies
    // owned by the gun, combat:fire receipts from the gun, crew hull/shield
    // falling under gun-attributed damage, crew ending fled or dead — and
    // only then the pay.
    const projectileIds = new Set();
    let maxPostDist = 0;
    const observe = () => {
      for (const e of h.state.entities.values()) {
        if (e && e.type === 'projectile' && e.ownerId === h.w.gunId) projectileIds.add(e.id);
      }
      for (const id of h.w.crewIds) {
        const crew = h.ent(id);
        if (crew && crew.pos) maxPostDist = Math.max(maxPostDist, dist(crew.pos, h.w.post));
      }
      // Hold station by the key the whole turn: a drifting player ship must not
      // snatch the key off its own line mid-turn.
      const player = playerEnt(h);
      if (player && attachment.state === 'active') player.vel = { x: 0, z: 0 };
    };
    const ticks = stepUntil(h, 60 * 300, () => {
      observe();
      return outcomes(h).length > 0;
    });
    observe();
    assert.ok(ticks < 60 * 300, `the scene resolved inside the window (ticks=${ticks})`);
    assert.deepEqual(outcomes(h), ['turned'],
      `carrying the key while the gun works its crew ends turned (flipped=${h.w.flipped}, flips=${h.w.flipCount}, volleys=${h.w.volleyCount})`);

    // The shots were real: projectile bodies owned by the gun flew, and the
    // weapons path emitted combat:fire receipts naming the gun as owner.
    assert.ok(projectileIds.size >= 1, `gun-owned projectile bodies flew (seen=${projectileIds.size})`);
    const fires = h.events.filter((e) => e.name === 'combat:fire' && e.p.ownerId === h.w.gunId);
    assert.ok(fires.length >= 1, `combat:fire receipts name the gun (count=${fires.length})`);
    assert.ok(h.w.volleyCount >= 1, `the turned gun fired volleys (count=${h.w.volleyCount})`);
    assertAdapterAccepted(h, ACTION_CUE, 'countersign:gun_volley');

    // Damage attribution: the gun really hit at least one crew hull (its own
    // combat:damage, not the pilot's), and crew vitals fell below the flip line.
    assert.ok(Object.keys(h.w.gunHitCrew || {}).length >= 1 && h.w.gunDamaged,
      `gun-attributed damage landed on the crew (gunHitCrew=${JSON.stringify(h.w.gunHitCrew)})`);
    const fellBelow = h.w.crewIds.some((id) => {
      const crew = h.ent(id);
      if (!crew || crew.alive === false) return true;
      return (Number(crew.hull) || 0) + (Number(crew.shield) || 0) < vitalAtFlip[id] - 0.5;
    });
    assert.ok(fellBelow, 'a crew hull really lost shield/hull under the gun');
    assert.ok(maxPostDist >= COUNTERSIGN.fleeWu || h.w.crewIds.every((id) => !h.ent(id) || h.ent(id).alive === false),
      `the crew ended driven off or destroyed (max post distance ${Math.round(maxPostDist)}wu)`);

    assert.ok(h.w.crewIds.every((id) => h.w.crewKiller[id] === h.w.gunId),
      'every crew kill is attributed to the gun');

    // The pay, exactly: +700 cr wired once, and the resulting standing carries
    // precisely the -5 turned penalty (NPC kills never touch the pilot's ledger).
    assert.deepEqual(grants(h), [COUNTERSIGN.salvageCr]);
    assert.deepEqual(reps(h), [
      { factionId: CREW_FACTION, delta: COUNTERSIGN.repTurnedMts, reason: 'the_countersign_turned' },
    ]);
    const after = snapshot(h);
    assert.equal(after.credits, before.credits + COUNTERSIGN.salvageCr,
      'the resulting purse carries the checkpoint salvage');
    assert.equal(after.rep, before.rep + COUNTERSIGN.repTurnedMts,
      `resulting standing carries exactly the -5 (before=${before.rep}, after=${after.rep}, writes=${JSON.stringify(repWrites(h))})`);

    h.host.step(120);
    assert.deepEqual(outcomes(h), ['turned'], 'the turn resolves once');
    assert.deepEqual(grants(h), [COUNTERSIGN.salvageCr], 'the salvage is not wired twice');
  } finally { h.host.dispose(); }
});

test('the pilot shooting the crew down while the key rides pays nothing as turned — the gun must be the killer', async () => {
  const h = await boot();
  try {
    const before = snapshot(h);
    latchKeyViaInput(h);
    stepUntil(h, 60 * 20, () => h.w.flipped === true);
    assert.equal(h.w.flipped, true, 'the gun is turned before the pilot intervenes');

    // The pilot kills both crew hulls with real kernel damage from the pilot's
    // own guns — instantly, before the next volley can claim a kill.
    for (const id of h.w.crewIds) playerHit(h, id);
    for (const id of h.w.crewIds) {
      assert.equal(h.ent(id).alive, false, 'the pilot\'s shot really killed the crew hull');
      assert.equal(h.w.crewKiller[id], h.state.playerId, 'kill attribution names the pilot, not the gun');
    }

    stepUntil(h, 60 * 30, () => outcomes(h).length > 0);
    assert.deepEqual(outcomes(h), ['crew_down'],
      'pilot-killed crew settle crew_down, never the turned pay');
    assert.deepEqual(grants(h), [], 'no salvage wired for the pilot\'s own kills');
    assert.deepEqual(reps(h).filter((r) => r.reason === 'the_countersign_turned'), [],
      'no turned standing penalty — the gun did not clear the post');
    const after = snapshot(h);
    assert.equal(after.credits, before.credits, 'the purse is untouched: the farm pays nothing');
    // Resulting standing, exactly as the ledgers wrote it: total every crew-faction
    // rep write the scene produced (the encounter's crew_down intent plus factions'
    // own kill standing for the pilot's witnessed kills) and pin purse + standing.
    assert.equal(after.rep, before.rep - 80 + COUNTERSIGN.repCrewDownMts,
      'two witnessed player kills and the crew-down penalty set the exact standing');
    assert.ok(reps(h).some((r) => r.reason === 'the_countersign_crew_down' && r.delta === COUNTERSIGN.repCrewDownMts),
      `the encounter's own crew_down intent landed (reps=${JSON.stringify(reps(h))})`);
  } finally { h.host.dispose(); }
});

test('hard sector departure while turned resolves the authored left, not an abort', async () => {
  const h = await boot();
  try {
    const before = snapshot(h);
    latchKeyViaInput(h);
    stepUntil(h, 60 * 20, () => h.w.flipped === true);
    assert.equal(h.w.flipped, true, 'the gun turned before departure');

    // The hard jump boundary: sector:exit for the scene's own sector, not continuous.
    h.host.withFeatures(() => h.bus.emit('sector:exit', { sectorId: h.sectorId, continuous: false }));
    h.host.step(30);
    assert.deepEqual(outcomes(h), ['left'],
      'departure lands on the authored left receipt — no aborted:sector_exit');
    assert.deepEqual(grants(h), []);
    assert.deepEqual(reps(h), [
      { factionId: CREW_FACTION, delta: COUNTERSIGN.repCutMts, reason: 'the_countersign_left' },
    ]);
    const after = snapshot(h);
    assert.equal(after.credits, before.credits, 'departure pays nothing');
    assert.equal(after.rep, before.rep + COUNTERSIGN.repCutMts,
      `a turn that happened is remembered exactly once (before=${before.rep}, after=${after.rep}, writes=${JSON.stringify(repWrites(h))})`);
  } finally { h.host.dispose(); }
});

test('key destroyed while carried resolves key_lost with the gun safed, unpaid', async () => {
  const h = await boot();
  try {
    const before = snapshot(h);
    latchKeyViaInput(h);
    stepUntil(h, 60 * 20, () => h.w.flipped === true);
    assert.equal(h.w.flipped, true, 'the gun turned before the key was lost');

    // Slag the key body itself through the kernel's damage route.
    h.host.step(75); // The Line protects a newly latched body for its first 72 ticks.
    playerHit(h, h.w.keyId);
    assert.equal(h.ent(h.w.keyId).alive, false, 'the key body really died');

    stepUntil(h, 60 * 30, () => outcomes(h).length > 0);
    assert.deepEqual(outcomes(h), ['key_lost'], 'a destroyed key resolves key_lost');
    assert.deepEqual(grants(h), [], 'no salvage for a slagged key');
    assert.deepEqual(reps(h), [
      { factionId: CREW_FACTION, delta: COUNTERSIGN.repCutMts, reason: 'the_countersign_key_lost' },
    ]);
    const gun = h.ent(h.w.gunId);
    assert.equal(gun.data.ai.passive, true, 'the gun safes itself when its key dies');
    assert.equal(gun.data.ai.roe, 'hold_fire');
    const after = snapshot(h);
    assert.equal(after.credits, before.credits);
    assert.equal(after.rep, before.rep + COUNTERSIGN.repCutMts,
      `resulting standing carries exactly the key-lost penalty (before=${before.rep}, after=${after.rep}, writes=${JSON.stringify(repWrites(h))})`);
  } finally { h.host.dispose(); }
});
