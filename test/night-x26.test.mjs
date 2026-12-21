// X26: discrete input under failed steps. Expectations are derived from the base
// ledger (src/runtime/flightActionLedger.js) and grammar
// (src/systems/masslineInputGrammar.js) contracts, traced through their live
// callers: input takes provisionally during the authored step
// (src/systems/input.js takeSampledEdge/_sampleRope), liveFlightStep commits
// only after native physics completes (src/runtime/liveFlightStep.js:107-111),
// and laneSimulationService rolls a faulted tick back via context reset
// (src/runtime/laneSimulationService.js:3507-3508).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFlightActionLedger } from '../src/runtime/flightActionLedger.js';
import { createLiveFlightStep } from '../src/runtime/liveFlightStep.js';
import { createMasslineInputGrammar } from '../src/systems/masslineInputGrammar.js';

const DT = 1 / 60;
const sample = (pressed) => ({ action: 'tether', pressed, source: 'keyboard' });
const seqs = (records) => (records ?? []).map((r) => r.sequence);

test('X26a happy path: press and release each resolve exactly once at their committed ticks', () => {
  const ledger = createFlightActionLedger();
  const press = ledger.issue(sample(true));
  const release = ledger.issue(sample(false));
  ledger.take(press, 7);
  ledger.take(press, 7); // duplicate provisional consume is inert (ledger take guard)
  assert.equal(ledger.commit(7), 1);
  assert.equal(ledger.commit(7), 1); // duplicate commit is inert (consumed already drained)
  ledger.take(release, 8);
  assert.equal(ledger.commit(8), 2);
  const receipts = ledger.pull();
  assert.deepEqual(receipts.map((r) => [r.sequence, r.pressed, r.tick, r.status]),
    [[press, true, 7, 'applied'], [release, false, 8, 'applied']]);
  assert.deepEqual(seqs(receipts), [...new Set(seqs(receipts))], 'no sequence resolves twice');
  assert.equal(ledger.pull(), null);
});

test('X26b failed step: provisional consume stays unresolved, authority-fault rollback rejects it once, a fresh press then commits once', () => {
  const ledger = createFlightActionLedger();
  const press = ledger.issue(sample(true));
  const flight = createLiveFlightStep({
    step() { ledger.take(press, 10); return 'gameplay'; },
    currentTick: () => 10,
    nativeCompleted: () => false,
    onCommit: ledger.commit,
    publish() { assert.fail('faulted physics cannot publish'); },
  });
  // liveFlightStep commits only after native completion, so a failed step
  // leaves the action provisional: consumed but neither applied nor resolved.
  assert.throws(() => flight.advance(DT), /Native physics did not complete/);
  assert.equal(ledger.resolved, 0);
  assert.equal(ledger.peek(), null);

  // Rollback on the live fault path is the context reset
  // (laneSimulationService setFlightActionContext 'authority-fault').
  ledger.reset(1, 10, 'authority-fault');
  assert.deepEqual(ledger.peek().map((r) => [r.sequence, r.status, r.reason]),
    [[press, 'rejected', 'authority-fault']]);
  ledger.take(press, 10); // delayed consume after rollback: inert
  assert.equal(ledger.commit(10), 1); // no provisional state survives to double-commit
  assert.deepEqual(seqs(ledger.pull()), [press], 'rolled-back action resolves exactly once, as rejected');

  // Retry is a fresh press under the new context; it commits exactly once.
  const retry = ledger.issue(sample(true));
  assert.equal(retry, press + 1);
  ledger.take(retry, 11);
  assert.equal(ledger.commit(11), retry);
  ledger.take(retry, 11);
  assert.equal(ledger.commit(11), retry);
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.context, r.status]),
    [[retry, 1, 'applied']]);
});

test('X26b same-tick retry: a failed step retried at its own tick applies the provisional consume exactly once', () => {
  const ledger = createFlightActionLedger();
  const cut = ledger.issue(sample(true));
  ledger.take(cut, 10);
  // Step fails before commit; the retry replays the same tick. The edge is
  // already spliced from the input queue, so the retry's duplicate take is
  // inert and the paired commit applies the one provisional record.
  ledger.take(cut, 10);
  assert.equal(ledger.commit(10), 1);
  assert.equal(ledger.commit(10), 1);
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.status]), [[cut, 'applied']]);
  assert.equal(ledger.pull(), null);
});

test('X26b guard: a commit unpaired with its consuming tick fails closed exactly once', () => {
  // ledger commit requires record.tick === commit tick; a mismatched commit
  // (never produced by the paired liveFlightStep path, which commits with the
  // consuming step's own tick) rejects instead of applying stale effects.
  const ledger = createFlightActionLedger();
  const press = ledger.issue(sample(true));
  ledger.take(press, 10);
  assert.equal(ledger.commit(11), 1);
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.tick, r.status, r.reason]),
    [[press, 10, 'rejected', 'no-gameplay-commit']]);
  assert.equal(ledger.commit(10), 1, 'late paired commit cannot revive the rejected record');
  assert.equal(ledger.pull(), null);
});

test('X26c duplicate reply: peek/retry delivery and repeated acknowledge deliver each receipt once', () => {
  const ledger = createFlightActionLedger();
  const a = ledger.issue(sample(true));
  const b = ledger.issue(sample(false));
  ledger.take(a, 5);
  ledger.take(b, 5);
  ledger.commit(5);
  // Worker pattern (wholeSimBrowserWorker postFlightActionReceipts): peek,
  // post, acknowledge. A retry before acknowledge re-peeks the same records;
  // after acknowledge they are gone and a repeated acknowledge is inert.
  assert.deepEqual(seqs(ledger.peek()), [a, b]);
  assert.deepEqual(seqs(ledger.peek()), [a, b]);
  ledger.acknowledge(b);
  assert.equal(ledger.peek(), null);
  ledger.acknowledge(b);
  ledger.acknowledge(a);
  assert.equal(ledger.pull(), null, 'acknowledged receipts never re-deliver');

  const other = createFlightActionLedger();
  const only = other.issue(sample(true));
  other.take(only, 1);
  other.commit(1);
  assert.deepEqual(seqs(other.pull()), [only]);
  assert.equal(other.pull(), null, 'second pull of the same receipts is inert');
});

test('X26d context change mid-flight: pending and provisional actions roll back rejected; stale context resets are inert', () => {
  const ledger = createFlightActionLedger();
  const taken = ledger.issue(sample(true));
  const pending = ledger.issue(sample(false));
  ledger.take(taken, 10);
  ledger.reset(1, 10, 'input-context-changed');
  assert.deepEqual(ledger.peek().map((r) => [r.sequence, r.context, r.status, r.reason]),
    [[taken, 0, 'rejected', 'input-context-changed'], [pending, 0, 'rejected', 'input-context-changed']]);
  assert.equal(ledger.context, 1);

  const fresh = ledger.issue(sample(true));
  ledger.reset(0, 11, 'stale-context'); // monotonic guard: older context cannot roll back
  assert.equal(ledger.context, 1);
  ledger.take(fresh, 11);
  ledger.commit(11);
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.context, r.status]),
    [[taken, 0, 'rejected'], [pending, 0, 'rejected'], [fresh, 1, 'applied']]);
});

test('X26e stale receipt: acknowledging an old or future sequence never unblocks a new action', () => {
  const ledger = createFlightActionLedger();
  const first = ledger.issue(sample(true));
  ledger.take(first, 5);
  ledger.commit(5);
  const next = ledger.issue(sample(true));
  ledger.acknowledge(first); // stale replay of the old delivery
  assert.equal(ledger.resolved, 1, 'stale acknowledge does not resolve the new action');
  assert.equal(ledger.peek(), null);
  ledger.acknowledge(next); // future acknowledge ahead of its own resolution
  assert.equal(ledger.resolved, 1, 'future acknowledge does not pre-resolve the new action');
  ledger.take(next, 6);
  ledger.commit(6);
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.status]), [[next, 'applied']],
    'the new action still required its own consume and commit');
});

test('X26f rollover: capacity cycles and acknowledge bounds never alias or reuse a sequence', () => {
  const ledger = createFlightActionLedger(1);
  const first = ledger.issue(sample(true));
  assert.equal(first, 1);
  assert.equal(ledger.issue(sample(true)), 0, 'at capacity issue refuses without burning a sequence');
  ledger.take(first, 1);
  ledger.commit(1);
  ledger.acknowledge(first);
  assert.equal(ledger.issue(sample(true)), 2, 'the refused issue did not consume sequence 2');

  const cycling = createFlightActionLedger(2);
  const delivered = [];
  for (let tick = 1; tick <= 6; tick++) {
    const sequence = cycling.issue(sample(true));
    assert.equal(sequence, tick, 'sequences stay monotonic across capacity cycles');
    cycling.take(sequence, tick);
    cycling.commit(tick);
    delivered.push(...seqs(cycling.pull()));
  }
  assert.deepEqual(delivered, [1, 2, 3, 4, 5, 6]);
  assert.equal(new Set(delivered).size, delivered.length, 'no receipt aliases a sequence across cycles');

  const seventh = cycling.issue(sample(true));
  cycling.take(seventh, 7);
  cycling.commit(7);
  cycling.acknowledge(0);
  assert.deepEqual(seqs(cycling.peek()), [seventh], 'acknowledge(0) is inert');
  cycling.acknowledge(Number.MAX_SAFE_INTEGER);
  assert.equal(cycling.peek(), null);
  assert.equal(cycling.issue(sample(true)), seventh + 1, 'sequences continue past acknowledge bounds, never wrap');
});

test('X26g delayed input after commit or rollback is inert and cannot poison the next action', () => {
  const ledger = createFlightActionLedger();
  const applied = ledger.issue(sample(true));
  ledger.take(applied, 7);
  ledger.commit(7);
  assert.deepEqual(seqs(ledger.pull()), [applied]);
  ledger.take(applied, 7);
  ledger.reject(applied, 8, 'late-reject');
  assert.equal(ledger.resolved, 1);
  assert.equal(ledger.peek(), null);

  const rolledBack = ledger.issue(sample(true));
  ledger.take(rolledBack, 8);
  ledger.reset(1, 8, 'authority-fault');
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.status]), [[rolledBack, 'rejected']]);
  ledger.take(rolledBack, 8);
  ledger.reject(rolledBack, 9, 'late-reject');
  ledger.commit(8);
  assert.equal(ledger.resolved, 2);
  assert.equal(ledger.peek(), null);

  const next = ledger.issue(sample(false));
  ledger.take(next, 9);
  ledger.commit(9);
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.status]), [[next, 'applied']]);
});

test('X26 grammar: latch and cut fire once per press; held-through, blocked and delayed samples stay inert', () => {
  const grammar = createMasslineInputGrammar();
  assert.equal(grammar.step(DT, { held: true, attached: false, source: 'keyboard' }).latch, true);
  assert.equal(grammar.step(DT, { held: true, attached: false }).latch, false,
    'a held-through sample is not a second press');
  grammar.step(DT, { held: false, attached: false });
  const cut = grammar.step(DT, { held: true, attached: true, source: 'keyboard' });
  assert.equal(cut.cut, true, 'a press on an attached line cuts that same tick');
  assert.equal(cut.phase, 'latched');
  assert.equal(grammar.step(DT, { held: true, attached: true }).cut, false);

  const tapped = createMasslineInputGrammar();
  assert.equal(tapped.step(DT, { held: false, tap: true, attached: true }).cut, true);
  assert.equal(tapped.step(DT, { held: false, attached: true }).cut, false);

  // Invalid dt samples nothing and consumes nothing: the same held press
  // fires on the next valid step instead of being lost.
  const deferred = createMasslineInputGrammar();
  assert.equal(deferred.step(0, { held: true, attached: false }).latch, false);
  assert.equal(deferred.step(DT, { held: true, attached: false }).latch, true);

  // Block-until-release (the modal/load fence) swallows held-through input
  // until the key comes up and is pressed again.
  const blocked = createMasslineInputGrammar();
  blocked.reset(true);
  assert.equal(blocked.step(DT, { held: true, attached: false }).latch, false);
  blocked.step(DT, { held: false, attached: false });
  assert.equal(blocked.step(DT, { held: true, attached: false }).latch, true);
});

test('X26 grammar+ledger failed step: provisional press rolls back, the re-press commits exactly once', () => {
  const ledger = createFlightActionLedger();
  const grammar = createMasslineInputGrammar();

  const first = grammar.step(DT, { held: true, attached: false, source: 'keyboard' });
  assert.equal(first.latch, true);
  const rolledBack = ledger.issue(sample(true));
  ledger.take(rolledBack, 10);
  // The step fails before commit; before any reset the grammar still reads
  // the key as held-through, so no second press can fire. The ledger rollback
  // and grammar.reset() below clear the provisional edge and held state
  // respectively (the P1 pin below proves reset() alone, with no release sample).
  assert.equal(grammar.step(DT, { held: true, attached: false }).latch, false);
  ledger.reset(1, 10, 'authority-fault');
  grammar.reset();

  assert.equal(grammar.step(DT, { held: false, attached: false }).latch, false);
  assert.equal(grammar.step(DT, { held: true, attached: false, source: 'keyboard' }).latch, true,
    'the re-press is a fresh grammar press');
  const retry = ledger.issue(sample(true));
  ledger.take(retry, 11);
  ledger.commit(11);
  assert.equal(grammar.step(DT, { held: true, attached: false }).latch, false,
    'held-through after the retry cannot double-fire');
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.status]),
    [[rolledBack, 'rejected'], [retry, 'applied']]);
});

test('X26 P1 grammar reset: reset() clears wasHeld so an immediate held sample is a fresh press', () => {
  const grammar = createMasslineInputGrammar();
  assert.equal(grammar.step(DT, { held: true, attached: false, source: 'keyboard' }).latch, true);
  assert.equal(grammar.step(DT, { held: true, attached: false }).latch, false,
    'held-through before reset is not a press');
  grammar.reset();
  // No intervening held:false sample: only reset() could have cleared wasHeld.
  // A mutant reset that keeps wasHeld yields latch false here.
  assert.equal(grammar.step(DT, { held: true, attached: false, source: 'keyboard' }).latch, true,
    'the first held sample after reset() is a fresh press');
  assert.equal(grammar.step(DT, { held: true, attached: false }).latch, false,
    'and it fires exactly once: the next held-through sample is inert');
});

test('X26 P2 ledger take tick guard: a duplicate take at a later tick cannot re-date a consumed record', () => {
  const ledger = createFlightActionLedger();
  const press = ledger.issue(sample(true));
  ledger.take(press, 10);
  ledger.take(press, 11); // duplicate provisional consume at a different tick: inert
  assert.equal(ledger.commit(11), 1,
    'commit at the duplicate tick resolves the record once, as rejected');
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.tick, r.status, r.reason]),
    [[press, 10, 'rejected', 'no-gameplay-commit']],
    'the record keeps its first tick; the stale edge is not applied at tick 11');
  assert.equal(ledger.commit(10), 1, 'a late commit at the original tick cannot revive it');
  assert.equal(ledger.pull(), null);

  // Control: a duplicate take at the SAME tick still commits applied at that
  // tick, so the rejection above is the tick guard, not duplicate handling.
  const control = createFlightActionLedger();
  const controlPress = control.issue(sample(true));
  control.take(controlPress, 10);
  control.take(controlPress, 10);
  assert.equal(control.commit(10), 1);
  assert.deepEqual(control.pull().map((r) => [r.sequence, r.tick, r.status]),
    [[controlPress, 10, 'applied']]);
});

test('X26 P3 ledger equal-context reset: reset at the current context rejects provisional and pending input', () => {
  const ledger = createFlightActionLedger();
  ledger.reset(1, 9, 'authority-fault');
  assert.equal(ledger.context, 1);
  const taken = ledger.issue(sample(true));
  const pending = ledger.issue(sample(false));
  ledger.take(taken, 10);
  // Same-context reset (repeated authority fault within one generation):
  // the guard is `<`, so nextContext === context still rolls back.
  ledger.reset(1, 10, 'authority-fault');
  assert.equal(ledger.context, 1);
  assert.deepEqual(ledger.peek().map((r) => [r.sequence, r.context, r.tick, r.status, r.reason]),
    [[taken, 1, 10, 'rejected', 'authority-fault'], [pending, 1, 10, 'rejected', 'authority-fault']],
    'provisional and pending records issued before the reset do not leak');
  assert.equal(ledger.commit(10), 2, 'a commit attempt after the reset applies nothing');
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.status]),
    [[taken, 'rejected'], [pending, 'rejected']]);

  const fresh = ledger.issue(sample(true));
  ledger.take(fresh, 11);
  assert.equal(ledger.commit(11), 3);
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.context, r.status]),
    [[fresh, 1, 'applied']], 'input issued after the same-context reset commits normally');
});

test('X26 minor grammar invalid dt: NaN, negative and infinite dt sample nothing and consume nothing', () => {
  const grammar = createMasslineInputGrammar();
  for (const dt of [Number.NaN, -DT, Number.POSITIVE_INFINITY]) {
    assert.equal(grammar.step(dt, { held: true, attached: false }).latch, false);
  }
  assert.equal(grammar.step(DT, { held: true, attached: false, source: 'keyboard' }).latch, true,
    'the held press was not consumed by the invalid samples');
  // An invalid sample while held-through does not sample the release either:
  // the next valid held sample is still held-through, not a fresh press.
  assert.equal(grammar.step(Number.NaN, { held: false, attached: false }).latch, false);
  assert.equal(grammar.step(DT, { held: true, attached: false }).latch, false);
});

test('X26 minor grammar tap while blocked: a tap during block-until-release is swallowed, not queued', () => {
  const grammar = createMasslineInputGrammar();
  grammar.reset(true);
  const blockedTap = grammar.step(DT, { held: false, tap: true, attached: true });
  assert.equal(blockedTap.cut, false, 'the blocked tap does not cut');
  assert.equal(blockedTap.latch, false);
  // The tap was not buffered: only a fresh tap after the block clears fires.
  const tap = grammar.step(DT, { held: false, tap: true, attached: true });
  assert.equal(tap.cut, true, 'a tap after the block clears cuts normally');
});

test('X26 minor ledger partial-prefix acknowledge: acknowledging the head receipt leaves the rest queued', () => {
  const ledger = createFlightActionLedger();
  const a = ledger.issue(sample(true));
  const b = ledger.issue(sample(false));
  ledger.take(a, 5);
  ledger.take(b, 5);
  assert.equal(ledger.commit(5), 2);
  ledger.acknowledge(a);
  assert.deepEqual(seqs(ledger.peek()), [b],
    'only the acknowledged prefix is delivered; the next receipt stays queued');
  ledger.acknowledge(a);
  assert.deepEqual(seqs(ledger.peek()), [b], 're-acknowledging the same prefix is inert');
  ledger.acknowledge(b);
  assert.equal(ledger.peek(), null);
});

test('X26 minor ledger reject after take: a reject before commit wins over the provisional consume', () => {
  const ledger = createFlightActionLedger();
  const press = ledger.issue(sample(true));
  ledger.take(press, 10);
  ledger.reject(press, 11, 'input-context-changed');
  assert.equal(ledger.commit(10), 1, 'commit at the taken tick cannot apply a rejected record');
  assert.equal(ledger.commit(11), 1);
  assert.deepEqual(ledger.pull().map((r) => [r.sequence, r.tick, r.status, r.reason]),
    [[press, 11, 'rejected', 'input-context-changed']]);
  assert.equal(ledger.pull(), null);
});
