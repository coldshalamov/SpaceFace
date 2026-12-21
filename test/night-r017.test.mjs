// R017 trial shape (night run 20261219T000100Z) for src/combat/stuntEvidence.js.
// Census conclusions pinned here:
//  - rank (contactKey): LANDED compare-swap. Two string keys, <= is sort's UTF-16 order.
//  - lookup (observeContact nodes): LANDED one pass per direction for ongoing/prior/intercept,
//    first-match preserved; the just-pushed contact node can still be the prior-transfer match
//    when carried.contactTick is the current tick (mutation-between-finds derivation in code).
//  - scope (let activeState): STOP-COLD. It is only an install pointer; per-run evidence already
//    lives in the per-state journal (JOURNALS WeakMap). No-arg readers outside the write set
//    (sg02DynamicBodyOwner journalFor(), attachmentSprings, stuntProjectileEvidence) rely on it.
//  - alloc (bindStuntEvidence Maps): STOP-COLD. Allocation happens only when the journal is
//    first created or reset (init / save:loaded rebind reuses it); not per tick or per contact.
//  - encode (structuredClone in evidenceForConsequence / restoreStuntEvidence): STOP-COLD.
//    Each clone is a transfer/detachment boundary with exactly one materialization per call;
//    the live emit path already uses evidenceForConsequenceLive + the bus snapshot clone.
// Honest seams: live entries only (bind/observe*/contactKey/evidence*/serialize/restore).
// Journal seeding via journalFor() is used where a state cannot be reached through entries
// alone (precedent: test/pq-210-01-*.test.mjs seeds journal.roots/contacts) and is called out
// where used. Clone counts wrap globalThis.structuredClone around single calls. Lookup visit
// counts are NOT claimed numerically: the bound is one pass over root.nodes (cap 32,
// EVIDENCE_LIMITS.nodes) per direction vs up to three finds.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bindStuntEvidence, unbindStuntEvidence, resetStuntEvidence, journalFor, bodyLife,
  observeAppliedImpulse, observeContact, contactKey,
  evidenceForConsequence, evidenceForConsequenceLive, serializeStuntEvidence, restoreStuntEvidence,
} from '../src/combat/stuntEvidence.js';

function rock(id) {
  return { id, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 4, mass: 10, hull: 10, hullMax: 10, data: {} };
}
function rockState() {
  return { playerId: 0, entities: new Map(), entityList: [], mode: 'flight', tick: 0, simTime: 0 };
}
function countClones(fn) {
  const orig = globalThis.structuredClone;
  let n = 0;
  globalThis.structuredClone = (v, o) => { n++; return orig(v, o); };
  try { return { value: fn(), n }; } finally { globalThis.structuredClone = orig; }
}
// Same proven fixture shape as test/pq146-contact-lineage.test.mjs (journal arithmetic only).
function lineageFixture() {
  const body = (id, x) => ({ id, type: 'ship', team: id ? 1 : 0, alive: true, pos: { x, z: 0 }, vel: { x: 0, z: 0 },
    mass: 10, radius: 8, hull: 100, hullMax: 100, combatSpeed: 95, data: {}, physicsBody: { mass: 10, dynamic: true } });
  const entities = [body(0, -100), body(1, 0), body(2, 40)];
  const state = { playerId: 0, tick: 1, entities: new Map(entities.map(e => [e.id, e])), entityList: entities };
  bindStuntEvidence(state);
  const [player, source, target] = entities;
  const root = observeAppliedImpulse(source, { x: 0, z: 0 }, { x: 100, z: 0 }, { actorId: player.id }, 1, 'weapon_hit', state);
  const hit = (tick, before = 40, after = 60) => {
    state.tick = tick;
    observeContact(source, state.entities.get(2), {
      beforeA: { x: 100, z: 0 }, beforeB: { x: before, z: 0 },
      afterA: { x: 80, z: 0 }, afterB: { x: after, z: 0 }, normal: { x: 1, z: 0 },
    }, state);
  };
  hit(10, 0, 40);
  const carried = () => journalFor(state).bodies.get(bodyLife(state.entities.get(2), state).id);
  return { state, source, target, root, hit, carried, close: () => unbindStuntEvidence(state) };
}
const keyOf = (id) => `${typeof id}:${String(id)}`;

// ---- rank: contactKey ties / reverse / empty-ish / lexicographic ----
test('contactKey is order-independent, tie-stable and lexicographic (not numeric)', () => {
  assert.equal(contactKey(5, 1, 2), '5|number:1|number:2');
  assert.equal(contactKey(5, 2, 1), '5|number:1|number:2', 'reverse args give the same key');
  assert.equal(contactKey(5, 2, 2), '5|number:2|number:2', 'tied ids join identically');
  assert.equal(contactKey(5, '2', 2), '5|number:2|string:2', 'type prefix participates, number < string');
  assert.equal(contactKey(5, 10, 2), '5|number:10|number:2', 'string order: "number:1..." < "number:2"');
  assert.equal(contactKey(0, undefined, null), '0|object:null|undefined:undefined', 'empty-ish ids still key deterministically');
  assert.equal(contactKey(1.5, 1, 2), '1.5|number:1|number:2', 'tick interpolation unchanged');
});

// ---- alloc: bind allocates once per journal; rebind reuses; reset renews maps, keeps sequence ----
test('bindStuntEvidence allocates only on first bind/reset, never on rebind', () => {
  const state = rockState();
  const e = rock(7);
  state.entities.set(7, e);
  const j1 = bindStuntEvidence(state);
  try {
    bodyLife(e, state);
    assert.equal(bindStuntEvidence(state), j1, 'rebind returns the existing journal object');
    assert.equal(journalFor(state).roots, j1.roots, 'rebind keeps the same Maps (no realloc)');
    const seq = j1.sequence;
    const j2 = resetStuntEvidence(state);
    assert.notEqual(j2, j1, 'reset creates a new journal');
    assert.notEqual(j2.roots, j1.roots, 'reset creates new Maps inside the new journal');
    assert.equal(j2.sequence, seq, 'reset preserves the sequence counter');
    assert.equal(j2.lives.size, 0);
  } finally { unbindStuntEvidence(state); }
});

// ---- scope: two interleaved owners, equal ids; activeState is only the install pointer ----
test('two owners with equal ids stay isolated; activeState only selects the default journal', () => {
  const a = rockState(), b = rockState();
  const eA = rock(7), eB = rock(7);
  a.entities.set(7, eA);
  b.entities.set(7, eB);
  const jA = bindStuntEvidence(a);
  const jB = bindStuntEvidence(b); // activeState now points at b
  try {
    assert.equal(journalFor(), jB, 'default journal is the most recently bound state');
    assert.equal(journalFor(a), jA);
    const lifeA = bodyLife(eA, a);
    const lifeB = bodyLife(eB, b);
    assert.notEqual(lifeA, lifeB, 'equal numeric ids in two owners are different lives');
    assert.equal(lifeA.id, lifeB.id, 'per-journal sequences both reach 1 (ids collide harmlessly across journals)');
    assert.equal(jA.lives.get(keyOf(7)), lifeA);
    assert.equal(jB.lives.get(keyOf(7)), lifeB);
    assert.equal(bodyLife(eB), lifeB, 'no-state bodyLife resolves through the active (b) journal');
    unbindStuntEvidence(a);
    assert.equal(journalFor(), jB, 'unbinding a non-active state does not clear the pointer');
    unbindStuntEvidence(b);
    assert.ok(!journalFor(), 'unbinding the active state clears the default');
    assert.equal(bodyLife(eB), null, 'no active journal: default-state reads return null, never a stale journal');
    assert.equal(bodyLife(eB, b), lifeB, 'explicit-state reads still work: the journal is owned per state, not by activeState');
    assert.equal(bindStuntEvidence(b), jB, 'rebinding the retired owner returns its retained journal');
    assert.equal(journalFor(), jB);
  } finally {
    unbindStuntEvidence(b);
    unbindStuntEvidence(a);
  }
});

// ---- lookup: duplicate tied contact nodes, first in array order wins ----
test('lookup: tied duplicate contact nodes resolve to the first (ongoing mutation hits only it)', () => {
  const f = lineageFixture();
  try {
    const sl = bodyLife(f.source, f.state).id, tl = bodyLife(f.target, f.state).id;
    const original = f.root.nodes.find(n => n.kind === 'contact');
    assert.ok(original, 'fixture produced a contact node at tick 10');
    const dup = { kind: 'contact', sourceLife: sl, targetLife: tl, tick: 10, endTick: 10, momentum: 111 };
    f.root.nodes.splice(1, 0, dup); // tied key + recency, ahead of the original contact node
    const origEnd = original.endTick, origMomentum = original.momentum;
    f.hit(11);
    assert.equal(dup.endTick, 11, 'the first tied node is the ongoing one and absorbs the mutation');
    assert.ok(dup.momentum >= 111, 'momentum maxes into the first match');
    assert.equal(original.endTick, origEnd, 'the later duplicate is untouched');
    assert.equal(original.momentum, origMomentum);
    assert.equal(f.root.nodes.filter(n => n.kind === 'contact').length, 2, 'no new contact node was pushed');
  } finally { f.close(); }
});

// ---- lookup: mutation between finds (separated re-contact retains first push) ----
test('lookup: separated same-pair re-contact retains the first player push (prior-transfer match)', () => {
  const f = lineageFixture();
  try {
    f.hit(13);
    assert.deepEqual(f.carried().origin.before, { x: 0, z: 0 });
    assert.equal(f.carried().origin.tick, 10);
    assert.deepEqual(f.carried().useful, { x: 60, z: 0 });
    assert.equal(f.carried().edges, 1);
    assert.equal(f.root.nodes.filter(n => n.kind === 'contact').length, 2, 'separate contact nodes remain separate');
  } finally { f.close(); }
});

// ---- lookup: just-pushed node as prior-transfer match (seeded contactTick journal seam) ----
test('lookup: carried.contactTick == current tick makes the just-pushed node the prior match', () => {
  const f = lineageFixture();
  try {
    // Journal-seeded seam (contactTick is only set by a transfer at hit(10) == 10 through
    // entries; a restored body can carry a contactTick the live root never recorded).
    const carriedBody = journalFor(f.state).bodies.get(bodyLife(f.target, f.state).id);
    carriedBody.contactTick = 13;
    f.hit(13);
    assert.equal(f.carried().origin.tick, 10, 'retaining via the new-node prior match keeps the tick-10 origin');
    assert.deepEqual(f.carried().origin.before, { x: 0, z: 0 });
    assert.equal(f.carried().useful.x, 60);
  } finally { f.close(); }
});

// ---- lookup: just-pushed node is NOT a prior match for a stale unrecorded contactTick ----
// Negative of the test above: contactTick=T=12 with no (sourceLife,targetLife) contact node
// at 12 in the root and T !== current tick 13, so the pre-push pass finds no priorNode and the
// just-pushed tick-13 node must not stand in for it. Reachable via restoreStuntEvidence, which
// admits a body on root-exists/edges alone with no contactTick-node consistency check.
test('lookup: stale unrecorded carried.contactTick does not retain via the just-pushed node', () => {
  const f = lineageFixture();
  try {
    const targetLife = bodyLife(f.target, f.state).id;
    const carriedBody = journalFor(f.state).bodies.get(targetLife);
    carriedBody.contactTick = 12;
    assert.deepEqual(carriedBody.origin.before, { x: 0, z: 0 }, 'stale origin the mutant would retain');
    assert.equal(
      f.root.nodes.some(n => n.kind === 'contact' && n.sourceLife === bodyLife(f.source, f.state).id && n.targetLife === targetLife && n.tick === 12),
      false, 'precondition: no (sourceLife,targetLife) contact node at the seeded contactTick 12');
    f.hit(13); // ongoing miss (tick-10 node, 13-10 > 1); tv = beforeB = 40, transferred = afterB = 60
    assert.deepEqual(f.carried().origin.before, { x: 40, z: 0 }, 'fresh origin.before is point(tv), not stale carried.origin.before');
    assert.equal(f.carried().origin.tick, 13, 'fresh origin tick is the current tick, not the tick-10 stale origin');
    assert.deepEqual(f.carried().useful, { x: 20, z: 0 }, 'useful is dv = transferred(60) - point(tv)(40), not 60 - 0');
    assert.equal(f.carried().contactTick, 13);
    assert.equal(f.root.nodes.filter(n => n.kind === 'contact').length, 2, 'ongoing missed and a tick-13 contact node was pushed');
  } finally { f.close(); }
});

// ---- lookup: line_intercept match in any array position (seeded journal seam) ----
test('lookup: first of duplicate line_intercepts seated before its contact node is the match', () => {
  const f = lineageFixture();
  try {
    const tl = bodyLife(f.target, f.state).id;
    const intercept = { kind: 'line_intercept', lifeId: tl, contactTick: 10, deltaV: 0.5, tick: 10, endTick: 10, after: { x: 0, z: 0 } };
    const dupIntercept = { kind: 'line_intercept', lifeId: tl, contactTick: 10, deltaV: 9, tick: 10, endTick: 10, after: { x: -7, z: -8 } };
    f.root.nodes.unshift(intercept); // ahead of every contact node: restored-array order must not matter
    f.root.nodes.splice(1, 0, dupIntercept); // duplicate (lifeId, contactTick) directly behind the first
    // Journal-seeded seams: a loaded attached line and the carried origin the transfer reads.
    f.root.constraint = { actorId: 0, targetId: 1, attached: true, loadedTicks: 10, startTick: 5,
      displacement: 10, sourceStart: { x: 0, z: 0 }, start: { x: 0, z: 0 } };
    journalFor(f.state).bodies.get(tl).origin.before = { x: 0, z: 40 };
    f.state.tick = 11;
    observeContact(f.source, f.target, {
      beforeA: { x: 100, z: 0 }, beforeB: { x: 40, z: 0 },
      afterA: { x: 80, z: 0 }, afterB: { x: 60, z: 40 }, normal: { x: 1, z: 0 },
    }, f.state);
    assert.equal(intercept.deltaV, 60, 'first line_intercept for (targetLife, contactTick) absorbs the transverse max');
    assert.equal(intercept.endTick, 11);
    assert.deepEqual(intercept.after, { x: 60, z: 40 });
    assert.equal(dupIntercept.deltaV, 9, 'later duplicate intercept is untouched (first-wins dedup, not last-wins)');
    assert.equal(dupIntercept.endTick, 10);
    assert.deepEqual(dupIntercept.after, { x: -7, z: -8 });
    assert.equal(f.root.nodes.filter(n => n.kind === 'line_intercept').length, 2, 'no third intercept was pushed');
  } finally { f.close(); }
});

// ---- lookup: respawn same id cannot inherit the former life (no index outlives inputs) ----
test('lookup: a recycled body id starts a fresh life and transfer counterfactual', () => {
  const f = lineageFixture();
  try {
    const fresh = { ...f.target, pos: { ...f.target.pos }, vel: { x: 40, z: 0 } };
    f.state.entities.set(2, fresh);
    f.hit(13);
    assert.equal(f.carried().origin.tick, 13);
    assert.equal(f.carried().origin.before.x, 40);
  } finally { f.close(); }
});

// ---- encode: evidenceForConsequence repeats are independent; altered copies never leak ----
test('encode: repeated evidenceForConsequence calls are independent single clones', () => {
  const f = lineageFixture();
  try {
    const receipt = { tick: 10, targetId: 2, otherId: 1, surface: 'terrain', otherMass: 10 };
    const live = evidenceForConsequenceLive(receipt, f.state);
    assert.ok(live, 'fixture contact resolves live evidence');
    const nodesBefore = live.root.nodes.length;
    const momentum = live.path.momentum;
    const first = countClones(() => evidenceForConsequence(receipt, f.state));
    assert.equal(first.n, 1, 'exactly one materialization per call');
    const second = countClones(() => evidenceForConsequence(receipt, f.state));
    assert.equal(second.n, 1);
    const c1 = first.value, c2 = second.value;
    assert.notEqual(c1, c2);
    assert.notEqual(c1.root, c2.root);
    assert.notEqual(c1.root, live.root);
    assert.equal(c1.root.id, live.root.id);
    assert.equal(c1.path.momentum, momentum);
    c1.root.nodes.push({ kind: 'bogus' });
    c1.path.momentum = -1;
    assert.equal(live.root.nodes.length, nodesBefore, 'mutating a clone never reaches the journal');
    assert.equal(c2.root.nodes.length, nodesBefore, 'mutating one clone never reaches another');
    assert.equal(c2.path.momentum, momentum);
    const third = evidenceForConsequence(receipt, f.state);
    assert.equal(third.path.momentum, momentum, 'a later call re-materializes from the unchanged journal');
    assert.equal(third.root.nodes.length, nodesBefore);
  } finally { f.close(); }
});

// ---- encode: restore detaches, retry from the same raw is stable, short-after-long resets ----
test('encode: restoreStuntEvidence detaches caller raw; retry and short-after-long are exact', () => {
  const f = lineageFixture();
  try {
    const playerLife = bodyLife(f.state.entities.get(0), f.state).id;
    const saved = serializeStuntEvidence(f.state);
    assert.ok(saved.roots.length >= 1, 'fixture saved at least one root');
    const rootId = saved.roots[0][0];
    const rootNodes = saved.roots[0][1].nodes.length;
    const raw = structuredClone(saved);
    const r1 = countClones(() => restoreStuntEvidence(f.state, raw));
    assert.equal(r1.n, 1, 'restore materializes the caller payload exactly once');
    assert.equal(bodyLife(f.state.entities.get(0), f.state).id, playerLife, 'restore onto matching bodies keeps lives');
    assert.equal(journalFor(f.state).roots.get(rootId).nodes.length, rootNodes);
    f.hit(11); // journal-side mutation after restore
    assert.equal(raw.roots[0][1].nodes.length, rootNodes, 'journal mutation never leaks into the caller raw (detached)');
    const seqBefore = journalFor(f.state).sequence;
    raw.sequence = 9999;
    raw.roots[0][1].nodes.push({ kind: 'bogus' });
    assert.equal(journalFor(f.state).sequence, seqBefore, 'caller mutation after restore never reaches the journal');
    assert.equal(journalFor(f.state).roots.get(rootId).nodes.length, rootNodes);
    // Retry: the same (never journal-mutated) raw restores again to the same admitted state.
    restoreStuntEvidence(f.state, structuredClone(saved));
    assert.equal(bodyLife(f.state.entities.get(0), f.state).id, playerLife);
    assert.equal(journalFor(f.state).roots.get(rootId).nodes.length, rootNodes);
    // Short-after-long: a root-less payload fully replaces the long journal (non-append reset).
    const shortRaw = { ...structuredClone(saved), roots: [], bodies: [], constraints: [] };
    const r2 = countClones(() => restoreStuntEvidence(f.state, shortRaw));
    assert.equal(r2.n, 1);
    assert.equal(journalFor(f.state).roots.size, 0, 'no stale long-payload roots survive a short restore');
  } finally { f.close(); }
});
