// X06 (night): stunt projectile evidence -> relay -> wreck -> kill causality, bounded to the
// live chain. Expectations are derived from the base contracts by hand: a redirected hostile
// shot that kills its owner is Return to Sender (PRIMARY_SCORING ['rebound', 140]); the receipt
// path for a head-on redirect is edges 1, closingSpeed 100 (100 - 0 along -x normal), useful
// DeltaV 200 (before -100 -> after +100), momentum projectile mass 2 * 100 = 200. Settled
// contacts stay in storage until the >180-tick expiry (save/restore dedup contract in
// pq146-projectiles) and are skipped in the sample's one bounded ledger pass (2d47ac37619);
// classify reads each root node kind once; relay uses the current verdict.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bindStuntEvidence, bodyLife, journalFor, EVIDENCE_REVISION } from '../src/combat/stuntEvidence.js';
import {
  observeProjectileEmission, observeProjectileRedirect, prepareProjectileContact,
  observeProjectileDamage, observeProjectileDeath, sampleProjectileEvidence,
  serializeProjectileEvidence, restoreProjectileEvidence,
} from '../src/combat/stuntProjectileEvidence.js';
import { classifyStuntEvidence, createStuntDetector, stuntRelay, TRICK_DEFINITIONS } from '../src/combat/stuntRecognition.js';
import { PRIMARY_SCORING } from '../src/combat/stuntScoring.js';
import { isCivilianEntity } from '../src/combat/stuntContracts.js';
import { rememberChainDeath, bindChainWreck, currentChainWreckWitness } from '../src/combat/killCausality.js';
import { createBus } from '../src/core/eventBus.js';

function spawn(state, spec) {
  const e = { alive: true, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, data: {}, ...spec };
  state.entities.set(e.id, e); state.entityList.push(e); return e;
}
function scene() {
  const state = { tick: 100, simTime: 100 / 60, mode: 'flight', playerId: 0, entities: new Map(), entityList: [], settings: { gameplay: {} }, run: { seed: 7 }, combat: { entities: {}, beams: [] }, world: {} };
  bindStuntEvidence(state);
  const bus = createBus(); const receipts = [];
  bus.on('combat:projectileConsequence', (p) => receipts.push(p));
  const player = spawn(state, { id: 0, type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 5, mass: 16, hull: 100, hullMax: 100 });
  const enemy = spawn(state, { id: 1, type: 'ship', team: 1, pos: { x: 200, z: 0 }, radius: 10, mass: 16, hull: 100, hullMax: 100, data: { encounter: { id: 'x06' } } });
  return { state, bus, receipts, player, enemy };
}
const setTick = (state, tick) => { state.tick = tick; state.simTime = tick / 60; };
// Hostile shot fired by owner, then the solver-applied player redirect (100 -> -100 reversal):
// vel is set to `after` before the observer runs, exactly as the applied-impulse seam calls it.
function redirectedShot(s, owner, pid, px) {
  const p = spawn(s.state, { id: pid, type: 'projectile', team: owner.team, ownerId: owner.id, pos: { x: px, z: 0 }, vel: { x: -100, z: 0 }, radius: 2, mass: 2, hull: 10, hullMax: 10 });
  const shot = observeProjectileEmission(s.state, p, owner);
  assert.ok(shot && shot.ownerHostile === true, 'hostile emission recorded');
  p.vel = { x: 100, z: 0 };
  observeProjectileRedirect(s.state, { entity: p, before: { x: -100, z: 0 }, after: { x: 100, z: 0 }, provenance: { actorId: 0 }, tick: s.state.tick, kind: 'redirect' });
  assert.equal(p.ownerId, 0, 'verified hostile redirect transfers ownership to the player');
  return p;
}
function contact(s, proj, target, posX) {
  const payload = { projectileId: proj.id, targetId: target.id, projectileVelocity: { x: 100, z: 0 }, targetVelocity: { x: 0, z: 0 }, pos: { x: posX, z: 0 }, normal: { x: -1, z: 0 }, weaponId: 'wpn_test' };
  const c = prepareProjectileContact(s.state, payload);
  assert.ok(c, 'physical contact bound to the routed damage');
  return { contact: c, payload };
}
function damage(s, payload, targetId, hullDamage) {
  return observeProjectileDamage(s.state, { targetId, before: { hull: 100 }, after: { hull: 100 - hullDamage }, hullDamage, attackerId: 0, origin: payload.origin }, s.bus);
}
function tricksFor(s) {
  const det = createStuntDetector({ playerId: 0 });
  const tricks = s.receipts.flatMap((r) => det.processEvent('combat:projectileConsequence', r));
  return { det, tricks };
}

test('delayed hit: redirect at tick 100, contact/damage/death at tick 160 pays the same Return to Sender', () => {
  const s = scene();
  const p = redirectedShot(s, s.enemy, 2, 100);
  assert.equal(s.receipts.length, 0);
  setTick(s.state, 160);
  const { payload } = contact(s, p, s.enemy, 195);
  damage(s, payload, 1, 100);
  assert.equal(s.receipts.length, 0, 'damage alone does not settle a kill chain');
  s.enemy.alive = false;
  observeProjectileDeath(s.state, { id: 1 }, s.bus);
  assert.equal(s.receipts.length, 1);
  const r = s.receipts[0];
  assert.equal(r.tick, 160); assert.equal(r.targetId, 1); assert.equal(r.targetKilled, true);
  assert.equal(r.surface, 'projectile'); assert.equal(r.hullDamage, 100);
  assert.deepEqual(r.stuntEvidence.path, { tick: 100, edges: 1, closingSpeed: 100, usefulDeltaV: 200, momentum: 200 });
  assert.equal(r.victimLife.dead, true); assert.equal(r.victimLife.threatClass, 'none');
  assert.deepEqual(r.stuntEvidence.root.nodes.map((n) => n.kind), ['projectile_emission', 'projectile_redirect', 'contact']);
  const { tricks } = tricksFor(s);
  assert.equal(tricks.length, 1);
  assert.equal(tricks[0].trickId, 'return_to_sender');
  assert.equal(tricks[0].baseScore, 140);
  assert.deepEqual(PRIMARY_SCORING.return_to_sender, ['rebound', 140], 'independent scoring table agrees');
  assert.equal(TRICK_DEFINITIONS.return_to_sender.baseScore, 140);
  assert.equal(tricks[0].consequence.killed, true);
  assert.deepEqual(tricks[0].causeChain.map((n) => n.kind), ['projectile_emission', 'projectile_redirect', 'contact']);
});

test('delayed helm-loss consequence: sample publishes exactly at the 60th tumbling tick, receipt backdated to contact', () => {
  const s = scene();
  const p = redirectedShot(s, s.enemy, 2, 100);
  s.state.combat.entities['1'] = { statuses: { status_tumbling: { id: 'status_tumbling', applyTick: 100, data: { until: 200 / 60 } } } };
  const { payload } = contact(s, p, s.enemy, 195);
  damage(s, payload, 1, 30);
  assert.equal(s.receipts.length, 0, 'quarter-hull damage without helm loss or death settles nothing yet');
  // Independent derivation: helmTicks is 1 at tick 101 and +1 per consecutive tumbling sample,
  // so the 60th active sample is tick 160 and not one tick earlier.
  for (let t = 101; t <= 159; t++) { setTick(s.state, t); sampleProjectileEvidence(s.state, s.bus); }
  assert.equal(s.receipts.length, 0, '59 tumbling ticks are not yet one second of helm loss');
  setTick(s.state, 160); sampleProjectileEvidence(s.state, s.bus);
  assert.equal(s.receipts.length, 1, 'the 60th tumbling tick publishes');
  const r = s.receipts[0];
  assert.equal(r.tick, 100, 'receipt tick is the contact tick');
  assert.equal(r.targetKilled, false); assert.equal(r.hullDamage, 30);
  assert.equal(r.helmLossSeconds, 1);
  const { tricks } = tricksFor(s);
  assert.equal(tricks.length, 1);
  assert.equal(tricks[0].trickId, 'return_to_sender');
  assert.equal(tricks[0].baseScore, 140);
  assert.equal(tricks[0].tick, 100);
  assert.equal(tricks[0].consequence.killed, false);
});

test('simultaneous hits: two kills on one tick settle in contact order, one paid trick each', () => {
  const s = scene();
  const enemy2 = spawn(s.state, { id: 3, type: 'ship', team: 1, pos: { x: 260, z: 0 }, radius: 10, mass: 16, hull: 100, hullMax: 100, data: { encounter: { id: 'x06' } } });
  const p1 = redirectedShot(s, s.enemy, 2, 100);
  const p2 = redirectedShot(s, enemy2, 4, 180);
  setTick(s.state, 120);
  const a = contact(s, p1, s.enemy, 195);
  const b = contact(s, p2, enemy2, 255);
  damage(s, a.payload, 1, 100);
  damage(s, b.payload, 3, 100);
  s.enemy.alive = false; enemy2.alive = false;
  observeProjectileDeath(s.state, { id: 1 }, s.bus);
  observeProjectileDeath(s.state, { id: 3 }, s.bus);
  assert.equal(s.receipts.length, 2);
  assert.deepEqual(s.receipts.map((r) => r.targetId), [1, 3], 'same-tick settlement keeps contact creation order');
  assert.deepEqual(s.receipts.map((r) => r.tick), [120, 120]);
  const { tricks } = tricksFor(s);
  assert.equal(tricks.length, 2);
  assert.deepEqual(tricks.map((t) => t.baseScore), [140, 140]);
  assert.notEqual(tricks[0].episodeId, tricks[1].episodeId, 'separate roots are separate episodes');
  assert.deepEqual(tricks.map((t) => t.secondaryIds[0]), [2, 4]);

  // Settled contacts remain in storage for save/restore dedup. 2d47ac37619 ("Use one
  // projectile contact ledger...") deliberately deleted the separate live/settled
  // sets: the per-tick sample now makes one bounded pass over the single ledger
  // (capped at 32 contacts) and skips emitted rows, instead of never touching them.
  const rec = journalFor(s.state).projectiles;
  const stored = rec.contacts;
  assert.equal(Object.values(serializeProjectileEvidence(s.state).contacts).filter((c) => c.emitted).length, 2);
  let gets = 0; let ownKeys = 0; let descriptors = 0;
  rec.contacts = new Proxy(stored, {
    get(t, k, r) { gets++; return Reflect.get(t, k, r); },
    ownKeys(t) { ownKeys++; return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, k) { descriptors++; return Reflect.getOwnPropertyDescriptor(t, k); },
  });
  setTick(s.state, 121); sampleProjectileEvidence(s.state, s.bus);
  rec.contacts = stored;
  assert.ok(gets <= 2, `one ledger pass reads each settled contact at most once (gets=${gets})`);
  assert.equal(s.receipts.length, 2, 'settled sample publishes nothing new');
  // Storage lifecycle ends at the same >180 expiry as before: contacts born at 120 are gone
  // once the sample passes tick 300.
  setTick(s.state, 301); sampleProjectileEvidence(s.state, s.bus);
  assert.equal(Object.keys(serializeProjectileEvidence(s.state).contacts).length, 0, 'settled storage released after the 180-tick window');
});

test('simultaneous double hit on one victim: both contacts publish on the death, in creation order', () => {
  const s = scene();
  // Both shots were fired by the victim itself, so each root's projectile-owner gate names the
  // same hull the contacts struck.
  const p1 = redirectedShot(s, s.enemy, 2, 100);
  const p2 = redirectedShot(s, s.enemy, 4, 180);
  setTick(s.state, 120);
  const a = contact(s, p1, s.enemy, 195);
  const b = contact(s, p2, s.enemy, 195);
  damage(s, a.payload, 1, 60);
  damage(s, b.payload, 1, 60);
  s.enemy.alive = false;
  observeProjectileDeath(s.state, { id: 1 }, s.bus);
  assert.equal(s.receipts.length, 2, 'each same-tick contact on the victim settles');
  assert.deepEqual(s.receipts.map((r) => r.id), [a.contact.id, b.contact.id]);
  assert.ok(s.receipts.every((r) => r.targetKilled === true && r.hullDamage === 60));
  const { tricks } = tricksFor(s);
  assert.equal(tricks.length, 2, 'two roots, two episodes, one victim life each');
  assert.deepEqual(tricks.map((t) => t.baseScore), [140, 140]);
  assert.ok(tricks.every((t) => t.targetId === 1 && t.consequence.killed === true));
});

test('civilian victim: no contact, no receipt, no trick, no score', () => {
  const s = scene();
  const civilian = spawn(s.state, { id: 6, type: 'ship', team: 2, pos: { x: 200, z: 0 }, radius: 10, mass: 16, hull: 100, hullMax: 100, data: { trafficRole: 'hauler' } });
  assert.equal(isCivilianEntity(civilian), true, 'fixture is the civilian class the law layer reads');
  const p = redirectedShot(s, s.enemy, 2, 100);
  setTick(s.state, 120);
  const payload = { projectileId: 2, targetId: 6, projectileVelocity: { x: 100, z: 0 }, targetVelocity: { x: 0, z: 0 }, pos: { x: 195, z: 0 }, normal: { x: -1, z: 0 }, weaponId: 'wpn_test' };
  assert.equal(prepareProjectileContact(s.state, payload), null, 'a civilian is never a hostile contact');
  assert.equal(payload.origin, undefined, 'no stunt origin is minted for a civilian hit');
  assert.equal(Object.keys(serializeProjectileEvidence(s.state).contacts).length, 0);
  damage(s, { origin: undefined }, 6, 100);
  civilian.alive = false;
  observeProjectileDeath(s.state, { id: 6 }, s.bus);
  assert.equal(s.receipts.length, 0);
  assert.equal(tricksFor(s).tricks.length, 0);
});

test('reused numeric IDs in place: a replaced target and a replaced projectile inherit nothing', () => {
  const s = scene();
  const p = redirectedShot(s, s.enemy, 2, 100);
  const { contact: c, payload } = contact(s, p, s.enemy, 195);
  // The victim slot (id 1) is reoccupied by a new hull object: its life differs, so the routed
  // damage for the old contact must be rejected and the old contact must stay undamaged.
  const newEnemy = spawn(s.state, { id: 1, type: 'ship', team: 1, pos: { x: 200, z: 0 }, radius: 10, mass: 16, hull: 100, hullMax: 100, data: { encounter: { id: 'x06' } } });
  s.state.entities.set(1, newEnemy);
  assert.equal(damage(s, payload, 1, 100), null, 'damage for the dead generation cannot land on the new occupant');
  const stored = journalFor(s.state).projectiles.contacts[c.id];
  assert.equal(stored.damage, null);
  // The projectile slot (id 2) is likewise reoccupied: no shot belongs to the new body.
  const newProj = spawn(s.state, { id: 2, type: 'projectile', team: 1, ownerId: 1, pos: { x: 100, z: 0 }, vel: { x: 100, z: 0 }, radius: 2, mass: 2, hull: 10, hullMax: 10 });
  s.state.entities.set(2, newProj);
  const retry = { projectileId: 2, targetId: 1, projectileVelocity: { x: 100, z: 0 }, targetVelocity: { x: 0, z: 0 }, pos: { x: 195, z: 0 }, normal: { x: -1, z: 0 }, weaponId: 'wpn_test' };
  assert.equal(prepareProjectileContact(s.state, retry), null, 'stale shot evidence never attributes to the reused projectile id');
  newEnemy.alive = false;
  observeProjectileDeath(s.state, { id: 1 }, s.bus);
  assert.equal(s.receipts.length, 0, 'the new occupant dies uncredited by the dead generation chain');
  assert.equal(tricksFor(s).tricks.length, 0);
});

test('reused IDs across restart: restored evidence binds to no new occupant', () => {
  const s = scene();
  const p = redirectedShot(s, s.enemy, 2, 100);
  const { contact: c } = contact(s, p, s.enemy, 195);
  const raw = serializeProjectileEvidence(s.state);
  assert.equal(Object.keys(raw.shots).length, 1);
  assert.equal(Object.keys(raw.contacts).length, 1);
  // Fresh world, same numeric ids, new objects. The journal sequence is advanced with dummy
  // lives BEFORE the restored bodies are first observed, so their new life ids cannot coincide
  // with the old world's (which numbered its first lives in single digits).
  const s2 = scene();
  spawn(s2.state, { id: 2, type: 'projectile', team: 1, ownerId: 1, pos: { x: 100, z: 0 }, vel: { x: 100, z: 0 }, radius: 2, mass: 2, hull: 10, hullMax: 10 });
  for (let i = 0; i < 24; i++) bodyLife(spawn(s2.state, { id: 900 + i, type: 'ship', team: 3, pos: { x: 5000, z: 0 }, radius: 5, mass: 10, hull: 10, hullMax: 10 }), s2.state);
  restoreProjectileEvidence(s2.state, structuredClone(raw));
  const rec2 = journalFor(s2.state).projectiles;
  assert.equal(Object.keys(rec2.shots).length, 0, 'shots whose body life changed across restart are dropped');
  assert.equal(Object.keys(rec2.contacts).length, 0, 'their contacts are dropped with them');
  const retry = { projectileId: 2, targetId: 1, projectileVelocity: { x: 100, z: 0 }, targetVelocity: { x: 0, z: 0 }, pos: { x: 195, z: 0 }, normal: { x: -1, z: 0 }, weaponId: 'wpn_test' };
  assert.equal(prepareProjectileContact(s2.state, retry), null);
  damage(s2, { origin: { stuntProjectileContactId: c.id, projectileLifeId: c.projectileLife } }, 1, 100);
  s2.enemy.alive = false;
  observeProjectileDeath(s2.state, { id: 1 }, s2.bus);
  assert.equal(s2.receipts.length, 0);
});

test('wreck chain: generation-checked witness binds delayed-within-window, refuses expired and a reused wreck id', () => {
  const wreckState = (simTime) => ({ playerId: 0, tick: 600, simTime, entities: new Map() });
  // Within-window delayed bind (death at 10s, mint drains at 13s of the 6s window).
  const a = wreckState(10);
  const victim = { id: 5, type: 'ship', occupantGeneration: 3 };
  assert.ok(rememberChainDeath(a, 'm:a', { type: 'ship', killerId: 0, id: 5 }, victim));
  const wreck = { id: 9, type: 'wreck', alive: true, occupantGeneration: 1 };
  a.entities.set(9, wreck); a.simTime = 13;
  const witness = bindChainWreck(a, 'm:a', wreck);
  assert.ok(witness);
  assert.equal(witness.firstGeneration, 3); assert.equal(witness.wreckGeneration, 1);
  assert.equal(currentChainWreckWitness(a, wreck), witness);
  // Same numeric wreck id, next generation: the old witness must read null for both objects.
  const wreck2 = { id: 9, type: 'wreck', alive: true, occupantGeneration: 2 };
  a.entities.set(9, wreck2);
  assert.equal(currentChainWreckWitness(a, wreck2), null, 'a reused wreck id never inherits the dead victim witness');
  assert.equal(currentChainWreckWitness(a, wreck), null, 'the replaced wreck object is evicted, not matched by id');
  // Expired bind: death at 20s, wreck mints at 27s, past the 6-second chain window.
  const b = wreckState(20);
  rememberChainDeath(b, 'm:b', { type: 'ship', killerId: 0, id: 6 }, { id: 6, type: 'ship', occupantGeneration: 1 });
  const lateWreck = { id: 10, type: 'wreck', alive: true, occupantGeneration: 1 };
  b.entities.set(10, lateWreck); b.simTime = 27;
  assert.equal(bindChainWreck(b, 'm:b', lateWreck), null, 'a wreck minted after the window carries no witness');
  assert.equal(currentChainWreckWitness(b, lateWreck), null);
});

test('walk counts: classify reads each root node kind once; relay reads the current kill verdict', () => {
  let kindGets = 0;
  const countedKind = (o) => { const n = { ...o }; const k = o.kind; Object.defineProperty(n, 'kind', { enumerable: true, get() { kindGets++; return k; } }); return n; };
  const nodes = [];
  for (let i = 0; i < 13; i++) nodes.push(countedKind({ kind: 'weapon_hit', tick: 110 + i, entityId: 9 }));
  nodes.push(countedKind({ kind: 'field_exit', tick: 140, entryTick: 130, entryCausal: true, bend: 40, deltaV: 30 }));
  nodes.push(countedKind({ kind: 'reflection', tick: 130, angle: 40, unreflectedMiss: true, directOccluded: true, solutionTick: 95, surfaceDisplacement: 0, surfaceWidth: 20, surfaceTurn: 0, playerDisplacement: 20, playerTurn: 30 }));
  nodes.push(countedKind({ kind: 'line_intercept', tick: 130, lifeId: 'life:ix', loadedTicks: 20, endpointDisplacement: 30, deltaV: 40, crossedPriorCorridor: true, displacementTick: 100 }));
  const root = { id: 'root:1', actorId: 0, sourceId: 1, sourceLife: 'life:1', tick: 100, kind: 'weapon_hit', truncated: false, sourceType: 'ship', sourceHostile: true, sourceDeathTick: null, sourceName: 'A', reference: { cruise: 100, mass: 16, hull: 100, radius: 6, length: 12 }, playerMass: 18, playerLength: 12, sceneReferenceMass: 18, before: { x: 0, z: 100 }, after: { x: 100, z: 0 }, dv: { x: 100, z: -100 }, nodes, terminals: [] };
  const receipt = { tick: 160, targetId: 3, targetName: 'B', targetHostile: true, damageApplied: true, targetKilled: true, hullDamage: 100, targetHullMax: 100, helmLossSeconds: 0, surface: 'craft', otherMass: 16, victimLife: { lifeId: 'life:2', threatClass: 'fodder', dead: true }, stuntEvidence: { revision: EVIDENCE_REVISION, root, previousRoot: null, path: { rootId: 'root:1', sourceId: 1, targetId: 3, sourceLife: 'life:ix', targetLife: 'life:2', tick: 160, edges: 2, closingSpeed: 80, usefulDeltaV: 140, momentum: 640 }, contact: { aId: 1, bId: 2, aRef: { cruise: 100, mass: 16, hull: 100 }, bRef: { cruise: 100, mass: 16, hull: 100 } } } };
  assert.deepEqual(classifyStuntEvidence(receipt), ['clothesline', 'well_golf', 'bank_job']);
  assert.ok(kindGets <= nodes.length, `one pass reads kind at most once per node (got ${kindGets} for ${nodes.length})`);

  let chainGets = 0;
  const countedNode = (o) => { const n = { ...o }; for (const f of ['kind', 'tick']) { const v = o[f]; Object.defineProperty(n, f, { enumerable: true, get() { chainGets++; return v; } }); } return n; };
  const chain = (firstKind) => [
    countedNode({ kind: firstKind, entityId: 5, tick: 110 }),
    countedNode({ kind: 'contact', sourceId: 5, targetId: 6, tick: 150 }),
    countedNode({ kind: 'contact', sourceId: 6, targetId: 7, tick: 190 })];
  const trick = { actorId: 0, targetId: 7, secondaryIds: [5], tick: 200, consequence: { killed: true }, metrics: { projectileOnly: false }, causeChain: chain('projectile_redirect') };
  const first = stuntRelay(trick);
  assert.ok(chainGets > 0, 'first relay walks the chain');
  assert.deepEqual(first, { depth: 3, bodies: 3, bodyIds: [7, 6, 5], sourceId: 5, line: 'Deflected. Crushed.' });
  chainGets = 0;
  const second = stuntRelay(trick);
  trick.consequence.killed = false;
  assert.equal(stuntRelay(trick), null, 'a corrected kill must no longer award a relay');
  trick.consequence.killed = true;
  assert.deepEqual(second, first);
  assert.notEqual(second, first, 'callers receive independent results');
  assert.notEqual(second.bodyIds, first.bodyIds);
  trick.causeChain = chain('shove');
  chainGets = 0;
  const swapped = stuntRelay(trick);
  assert.ok(chainGets > 0, 'a swapped chain array re-walks');
  assert.equal(swapped.line, 'Shoved. Crushed.');
});

test('detector flags: bank corridor and chained-episode facts come from the one node pass, unchanged', () => {
  const baseRoot = (over = {}) => ({ id: 'root:1', actorId: 0, sourceId: 1, sourceLife: 'life:1', tick: 100, kind: 'weapon_hit', truncated: false, sourceType: 'ship', sourceHostile: true, sourceDeathTick: null, sourceName: 'A', reference: { cruise: 100, mass: 16, hull: 100, radius: 6, length: 12 }, playerMass: 18, playerLength: 12, sceneReferenceMass: 18, before: { x: 0, z: 100 }, after: { x: 100, z: 0 }, dv: { x: 100, z: -100 }, nodes: [], terminals: [], ...over });
  const receiptFor = (r, previousRoot) => ({ tick: 160, targetId: 2, targetName: 'B', targetHostile: true, damageApplied: true, targetKilled: true, hullDamage: 100, targetHullMax: 100, helmLossSeconds: 0, surface: 'craft', otherMass: 16, victimLife: { lifeId: 'life:2', threatClass: 'fodder', dead: true }, stuntEvidence: { revision: EVIDENCE_REVISION, root: r, previousRoot, path: { tick: 160, edges: 1, closingSpeed: 80, usefulDeltaV: 140, momentum: 640 }, contact: { aId: 1, bId: 2, aPos: { x: 0, z: 0 }, bPos: { x: 10, z: 0 }, aRef: { cruise: 100, mass: 16, hull: 100 }, bRef: { cruise: 100, mass: 16, hull: 100 }, beforeA: { x: 0, z: 100 }, beforeB: { x: 0, z: 0 }, normal: { x: 1, z: 0 } } } });
  // Bank corridor id is read off the first qualifying reflection node.
  const bank = { kind: 'reflection', tick: 130, angle: 40, unreflectedMiss: true, directOccluded: true, solutionTick: 95, surfaceDisplacement: 0, surfaceWidth: 20, surfaceTurn: 0, playerDisplacement: 20, playerTurn: 30, bankCorridorId: 'corridor:1' };
  const bankTrick = createStuntDetector({ playerId: 0 }).processEvent('combat:collisionConsequence', receiptFor(baseRoot({ sourceType: 'projectile', nodes: [bank] }), null))[0];
  assert.equal(bankTrick.trickId, 'bank_job');
  assert.equal(bankTrick.baseScore, 90);
  assert.equal(bankTrick.metrics.bankCorridorId, 'corridor:1');
  // Slingshot proved through the previous root's field exit: with no field node on the current
  // root the episode chains to the previous root; a kind-only field node on the current root
  // (even a non-causal one) keeps the episode on the current root, exactly as the old some() did.
  const swing = { constraint: { id: 'rope', loadedTicks: 30, sweep: 90, attached: false, displacement: 40 }, release: { id: 'release:1', tick: 120, reason: 'tether_cut', grade: 'razor' } };
  const fieldExit = { kind: 'field_exit', tick: 140, entryTick: 130, entryCausal: true, bend: 40, deltaV: 30 };
  const prev2 = baseRoot({ id: 'root:0', tick: 60, nodes: [{ ...fieldExit, endTick: 140 }] });
  const withPrevRef = baseRoot({ ...swing, previousRoot: 'root:0' });
  const chained2 = createStuntDetector({ playerId: 0 }).processEvent('combat:collisionConsequence', receiptFor(withPrevRef, prev2))[0];
  assert.equal(chained2.trickId, 'slingshot_golf');
  assert.equal(chained2.episodeId, 'root:0', 'chained through the previous root when the current root has no field_exit node');
  assert.equal(chained2.rootTick, 60);
  const prev3 = baseRoot({ id: 'root:0', tick: 60, nodes: [{ ...fieldExit, endTick: 140 }] });
  const nonCausalHere = baseRoot({ ...swing, previousRoot: 'root:0', nodes: [{ kind: 'field_exit', tick: 110, entryCausal: false }] });
  const unchained = createStuntDetector({ playerId: 0 }).processEvent('combat:collisionConsequence', receiptFor(nonCausalHere, prev3))[0];
  assert.equal(unchained.trickId, 'slingshot_golf', 'still proved via the previous root causal field exit');
  assert.equal(unchained.episodeId, 'root:1', 'a kind-only field_exit on the current root breaks the chain, as some(kind) did');
});
