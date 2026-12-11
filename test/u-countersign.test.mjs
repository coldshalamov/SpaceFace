// fh2-u-countersign — COUNTERSIGN. A checkpoint gun on the trade lane answers only to a
// keyed order, and the key is a loose pod body beside its socket. Latch the key through
// the combat kernel's real attachment path and carry it, and the gun's doctrine breaks
// to weapons-free on its own crew (the doctrine-break cue bursts at the gun hull, the
// crew turn tail) — for exactly as long as the key rides the pilot's line. Cut the key
// through the same kernel and the gun safes itself back on its beat. The pay is wired
// only on bodies: the crew destroyed under the turned gun, or driven clear of the post
// after real hull/shield damage read off their bodies, while the key is still carried.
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
import { getCombatKernel } from '../src/combat/kernel.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { FACTION_BY_ID } from '../src/data/factions.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { COUNTERSIGN } from '../src/data/encounters/8305-countersign.js';

const SEED = 4242;
const SECTORS = ['sector_helios_prime', 'sector_tethys_junction'];
const SHAPE = 'the_countersign';
const CREW_FACTION = 'faction_mts';
const FLIP_CUE = 'combat.doctrine.break';

/** The soonest real booking the planner offers for this shape on a trade lane. */
function findBookedPlan() {
  let best = null;
  for (let day = 0; day < 365 && !(best && best.booked.delay < 70); day++) {
    for (const sectorId of SECTORS) {
      const items = planEncounters(SEED, sectorId, day, zonesForSector(sectorId));
      for (const item of items) {
        if (item.shapeId !== SHAPE || item.zoneType !== 'trade_lane') continue;
        if (!best || item.delay < best.booked.delay) best = { booked: item, sectorId, day };
      }
    }
  }
  assert.ok(best, 'planner never books the countersign on a Helios/Tethys trade lane in 365 days');
  return best;
}

async function boot() {
  const { booked, sectorId } = findBookedPlan();
  const anchor = booked.zoneCenter;
  const host = await bootRealPath({
    seed: SEED,
    bounds: OPEN_SPACE_BOUNDS,
    systems: [spawnBudget, encounterDirector, economy, cargo, factions, lootShards,
      'tacticalAI', 'flightV3', 'aiPorts', 'collisionConsequences', 'physics', combat],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: anchor.x + 120, z: anchor.z - 120 }, isPlayer: true, factionId: 'faction_free' }],
  });
  const { state, bus } = host;
  state.world.currentSectorId = sectorId;
  state.world.activeSector = { stations: [], fields: [], hazards: [], pois: [], gates: [] };
  state.player.credits = 5000;
  const events = [];
  for (const name of ['encounter:resolved', 'economy:grantCredits', 'faction:repDelta', 'presentation:cue']) {
    bus.on(name, (p) => events.push({ name, p: { ...p } }));
  }
  // The director's real entry, carrying the planner booking's own id, anchor and zone.
  const director = host.runtime.getSystem('encounterDirector');
  const res = director.requestAuthoredEncounter({
    shapeId: booked.shapeId, encounterId: booked.encounterId, sectorId,
    anchor: { ...anchor }, zoneType: booked.zoneType, zoneRadius: booked.zoneRadius,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const live = Object.values(state.encounterDirector.live).find((l) => l.shapeId === SHAPE);
  assert.ok(live, 'the countersign went live');
  const w = live.data.countersign;
  assert.ok(w, 'the fired scene carries its countersign state');
  host.step(4);
  const ent = (id) => state.entities.get(id);
  return { host, state, bus, director, live, w, events, ent, booked, sectorId };
}

// Other planned neighbours may resolve during long waits (a patrol scan resolves
// 'clean') — this encounter's outcomes are scoped by its shape.
const outcomes = (h) => h.events.filter((e) => e.name === 'encounter:resolved' && e.p.shape === SHAPE).map((e) => e.p.outcome);
const grants = (h) => h.events.filter((e) => e.name === 'economy:grantCredits' && e.p.reason === 'the_countersign:checkpoint_cleared').map((e) => e.p.amount);
const reps = (h) => h.events
  .filter((e) => e.name === 'faction:repDelta' && String(e.p.reason || '').startsWith('the_countersign'))
  .map((e) => ({ factionId: e.p.factionId, delta: e.p.delta, reason: e.p.reason }));
const flipCues = (h) => h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === FLIP_CUE
  && String(e.p.sourceEvent || '').startsWith('countersign:'));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Resulting player truth for the crew faction: credits and standing as the owning systems hold them. */
function mtsRep(h) {
  const rec = h.state.factions && h.state.factions[CREW_FACTION];
  if (rec && Number.isFinite(rec.rep)) return rec.rep;
  return (NEW_GAME.factionRep && NEW_GAME.factionRep[CREW_FACTION] != null)
    ? NEW_GAME.factionRep[CREW_FACTION]
    : (FACTION_BY_ID.get(CREW_FACTION)?.startingRep ?? 0);
}

function stepUntil(h, maxTicks, predicate) {
  let ticks = 0;
  h.host.step(maxTicks, { after: () => { ticks++; return !predicate(); } });
  return ticks;
}

/** Latch through the real attachment path: the kernel creates the attachment itself
 * (physics joint, roster, and its own tether:attached emit the director routes). */
function playerLatch(h, targetId) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const made = h.host.withFeatures(() => kernel.attachments.create({
    defId: 'tether_standard', ownerId: h.state.playerId, targetId,
  }));
  assert.equal(made.ok, true, `kernel refused the latch: ${JSON.stringify(made)}`);
  assert.ok(made.attachment && made.attachment.state === 'active', 'the attachment is live in the kernel');
  return made.attachment;
}

function playerCut(h, attachment) {
  const kernel = getCombatKernel({ state: h.state, bus: h.bus });
  const cut = h.host.withFeatures(() => kernel.attachments.cut(attachment.id, h.state.playerId));
  assert.equal(cut.ok, true, `kernel refused the cut: ${JSON.stringify(cut)}`);
  assert.equal(attachment.state, 'broken', 'the line is really off the key');
}

/** Stage the player ship within latch range of the key (fixture placement only). */
function stagePlayerAtKey(h) {
  const key = h.ent(h.w.keyId);
  const player = h.state.entities.get(h.state.playerId);
  assert.ok(key && player, 'key and player are live bodies');
  player.pos = { x: key.pos.x + 60, z: key.pos.z };
  player.vel = { x: 0, z: 0 };
  return player;
}

test('registered for the trade-lane route and booked by the real planner; gun safed on its beat, crew on theirs, key a real latchable body', async () => {
  const enc = ENCOUNTERS[SHAPE];
  assert.ok(enc, 'registered through the generated index');
  assert.deepEqual([...enc.zoneTypes], ['trade_lane']);
  assert.deepEqual([...enc.gates.sectorIds].sort(), ['sector_helios_prime', 'sector_tethys_junction']);
  assert.equal(enc.script, 'selfRegistered');
  for (const outcome of ['turned', 'crew_down', 'gun_lost', 'key_lost', 'left']) {
    assert.ok(enc.receipts[outcome], `receipt for ${outcome}`);
  }

  const h = await boot();
  try {
    assert.equal(h.booked.zoneType, 'trade_lane', 'the booking sits on a real trade-lane zone');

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
  } finally { h.host.dispose(); }
});

test('carrying the key flips the gun onto its crew; cutting the key safes it back on its beat', async () => {
  const h = await boot();
  try {
    const gun = h.ent(h.w.gunId);
    const repBefore = mtsRep(h);

    stagePlayerAtKey(h);
    const attachment = playerLatch(h, h.w.keyId);
    assert.equal(attachment.targetId, h.w.keyId);

    // The flip: a routed tether event plus the tick's live read turn the gun.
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
    const turned = flipCues(h).filter((e) => e.p.sourceEvent === 'countersign:gun_turned');
    assert.equal(turned.length, 1, 'exactly one doctrine-break cue fires at the gun on the flip');
    assert.equal(turned[0].p.targetId, h.w.gunId);
    assert.ok(dist(turned[0].p.position, gun.pos) < 400, 'the cue bursts at the gun hull');
    assert.deepEqual(outcomes(h), [], 'attaching alone resolves nothing');
    assert.deepEqual(grants(h), []);
    assert.equal(mtsRep(h), repBefore, 'standing is untouched until the turn has consequences');

    // The crew's real answer: they turn tail from their own gun.
    const crew = h.w.crewIds.map((id) => h.ent(id)).filter(Boolean);
    for (const c of crew) {
      assert.match(c.data.scanLabel, /RUNNING FROM THEIR OWN GUN/);
      assert.equal(c.data.ai.activity.kind, 'transit');
    }

    // Cut the key: the flip ends in the world, not just in a flag.
    playerCut(h, attachment);
    stepUntil(h, 60 * 20, () => h.w.flipped === false);
    assert.equal(h.w.flipped, false, 'cutting the key flips the gun back');
    assert.equal(gun.data.ai.passive, true, 'the safed gun is passive again');
    assert.equal(gun.data.ai.roe, 'hold_fire', 'the safed gun holds fire again');
    assert.equal(gun.data.ai.retaliationTargetId, undefined, 'the explicit-target authority is gone');
    assert.equal(gun.data.ai.activity.kind, 'transit', 'the gun is back on its beat');
    assert.match(gun.data.scanLabel, /SAFED, KEY OFF THE LINE/);
    const safed = flipCues(h).filter((e) => e.p.sourceEvent === 'countersign:gun_safed:key_cut');
    assert.equal(safed.length, 1, 'exactly one doctrine-break cue fires at the gun on the safing');
    assert.equal(safed[0].p.targetId, h.w.gunId);
    assert.deepEqual(outcomes(h), [], 'a cut before any crew was cleared resolves nothing yet');
    assert.equal(h.state.player.credits, 5000);
  } finally { h.host.dispose(); }
});

test('the turned gun really shoots its crew down and off the post; the salvage wires only on that outcome', async () => {
  const h = await boot();
  try {
    const repBefore = mtsRep(h);
    stagePlayerAtKey(h);
    const attachment = playerLatch(h, h.w.keyId);
    assert.equal(attachment.targetId, h.w.keyId);

    // Keep the key on the line and watch the bodies: the gun must really damage a
    // crew hull (shield/hull below the flip baseline), the crew must end fleeing or
    // dead, and only then may the pay wire.
    let sawDamage = false;
    let maxPostDist = 0;
    const observe = () => {
      if (h.w.gunDamaged) sawDamage = true;
      for (const id of h.w.crewIds) {
        const crew = h.ent(id);
        if (crew && crew.pos) maxPostDist = Math.max(maxPostDist, dist(crew.pos, h.w.post));
      }
      // Hold station by the key the whole turn: a drifting player ship must not
      // snatch the key off its own line mid-turn.
      const key = h.ent(h.w.keyId);
      const player = h.state.entities.get(h.state.playerId);
      if (key && player && attachment.state === 'active' && dist(player.pos, key.pos) > 220) {
        player.vel = { x: 0, z: 0 };
      } else if (key && player && attachment.state === 'active') {
        player.vel = { x: 0, z: 0 };
      }
    };
    const ticks = stepUntil(h, 60 * 240, () => {
      observe();
      return outcomes(h).length > 0;
    });
    observe();
    assert.ok(ticks < 60 * 240, `the scene resolved inside the window (ticks=${ticks})`);
    assert.deepEqual(outcomes(h), ['turned'],
      `carrying the key while the gun works its crew ends turned (flipped=${h.w.flipped}, flips=${h.w.flipCount}, damaged=${h.w.gunDamaged})`);
    assert.equal(sawDamage || h.w.gunDamaged, true,
      'the gun really shot a crew hull: hull/shield fell below the flip baseline');
    assert.ok(h.w.volleyCount >= 1, `the turned gun fired real volleys (count=${h.w.volleyCount})`);
    const volleys = h.events.filter((e) => e.name === 'presentation:cue' && e.p.id === 'combat.doctrine.action'
      && e.p.sourceEvent === 'countersign:gun_volley');
    assert.ok(volleys.length >= 1, 'each volley bursts its fire cue at the gun');
    assert.ok(volleys.every((e) => e.p.sourceId === h.w.gunId), 'every volley cue names the gun');
    assert.ok(maxPostDist >= COUNTERSIGN.fleeWu || h.w.crewIds.every((id) => !h.ent(id) || h.ent(id).alive === false),
      `the crew ended driven off or destroyed (max post distance ${Math.round(maxPostDist)}wu)`);
    assert.deepEqual(grants(h), [COUNTERSIGN.salvageCr]);
    assert.equal(h.state.player.credits, 5000 + COUNTERSIGN.salvageCr,
      'the resulting purse carries the checkpoint salvage');
    assert.deepEqual(reps(h), [
      { factionId: CREW_FACTION, delta: COUNTERSIGN.repTurnedMts, reason: 'the_countersign_turned' },
    ]);
    // Resulting standing: the crew faction's record really fell by the countersign
    // penalty (the factions kill ledger may fold its own bookkeeping into the same
    // record when a crew hull dies, so the exact -5 is pinned on the event above
    // and the resulting record is asserted here as fallen).
    assert.ok(mtsRep(h) < repBefore,
      `the resulting crew standing carries the countersign (before=${repBefore}, after=${mtsRep(h)})`);

    h.host.step(120);
    assert.deepEqual(outcomes(h), ['turned'], 'the turn resolves once');
    assert.deepEqual(grants(h), [COUNTERSIGN.salvageCr], 'the salvage is not wired twice');
  } finally { h.host.dispose(); }
});
