// One title scheduler: a budget of MEASURED work per tick (8 ms shared), carry, cool-down, priority by door,
// abort-and-hand-over on Play, idle when nothing is queued.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTitleDwellRunner, getTitleDwellRunner, resetTitleDwellRunnerForTests } from '../src/core/titleDwellRunner.js';
import { createTaskIntakeLane } from '../src/render/titleDwellLanes.js';
import {
  postTaskAtBackgroundPriority, postTaskAtBackgroundPriorityBounded, setBackgroundIntake,
} from '../src/render/compilePresentSlice.js';

function rig({ hidden = false, defaultDoor = () => 'swarm', starveMs, budgetMs } = {}) {
  let clock = 0;
  const frames = [];
  const spent = [];
  const state = { hidden, frameMs: 16 };
  const runner = createTitleDwellRunner({
    now: () => clock,
    requestFrame: (fn) => frames.push(fn),
    isHidden: () => state.hidden,
    defaultDoor: () => defaultDoor(),
    ledger: { note: (ms) => spent.push(ms) },
    starveMs, budgetMs,
  });
  // Run one scheduled frame after `state.frameMs` of fake time.
  const frame = (ms = state.frameMs) => {
    clock += ms;
    const fn = frames.shift();
    if (fn) fn();
    return !!fn;
  };
  // A lane whose items each cost a scripted number of ms on the fake clock.
  const lane = (id, costs, extra = {}) => {
    const log = [];
    const queue = costs.slice();
    return Object.assign({
      id, door: null, priority: 0, log,
      hasWork: () => queue.length > 0,
      step(budget, out) {
        let used = 0;
        while (queue.length && used < budget) {
          const c = queue.shift();
          clock += c; used += c; log.push(c);
        }
        if (!queue.length) out.done = true;
      },
    }, extra);
  };
  return { runner, frame, frames, spent, state, lane, now: () => clock, add: (l) => runner.registerLane(l) };
}

test('measured meter: charges the clock delta around each step, not what the lane reports', () => {
  const r = rig();
  const liar = { id: 'liar', door: null, priority: 0, hasWork: () => true,
    step(_b, out) { r.now(); out.done = true; /* reports nothing */ } };
  let clockRef = 0;
  const lane = r.lane('heavy', [9]); // one 9 ms item
  r.add(lane); r.add(liar);
  r.runner.start();
  r.frame();
  const rep = r.runner.report();
  assert.equal(rep.spentMs, 9);
  assert.equal(rep.overspends, 1, 'a 9 ms step against a 4 ms budget is over 2x and recorded');
  assert.equal(rep.overspendList[0].id, 'heavy');
  assert.deepEqual(r.spent, [9]);
  void clockRef;
});

test('budget: lanes of 1, 2, 3 ms items never charge more than 4 ms plus the one started item', () => {
  const r = rig();
  r.add(r.lane('a', [1, 1, 1, 1, 1, 1, 1, 1]));
  r.add(r.lane('b', [2, 2, 2, 2]));
  r.add(r.lane('c', [3, 3, 3]));
  r.runner.start();
  for (let i = 0; i < 30; i++) {
    const before = r.spent.length;
    if (!r.frame()) break;
    for (let k = before; k < r.spent.length; k++) assert.ok(r.spent[k] <= 4 + 3, `tick charged ${r.spent[k]}`);
  }
});

test('carry: 10 ms of queued work finishes over three ticks in priority order, nothing lost or doubled', () => {
  const r = rig();
  const a = r.lane('a', [2, 2, 2, 2, 2], { priority: 1 });
  r.add(a);
  r.runner.start();
  let ticks = 0;
  while (r.frame()) ticks++;
  assert.equal(ticks, 3);
  assert.deepEqual(a.log, [2, 2, 2, 2, 2]);
  assert.equal(r.runner.report().itemsDone, 1);

  const r2 = rig();
  const first = r2.lane('first', [4], { priority: 0 });
  const second = r2.lane('second', [4], { priority: 1 });
  r2.add(second); r2.add(first);
  r2.runner.start();
  r2.frame();
  assert.equal(first.log.length, 1);
  assert.equal(second.log.length, 0, 'second waits for the next tick');
  r2.frame();
  assert.equal(second.log.length, 1);
});

test('overspend becomes debt: the next tick pays it before doing more work', () => {
  const r = rig();
  const big = r.lane('big', [8, 1], { priority: 0 });
  r.add(big);
  r.runner.start();
  r.frame();                       // 8 ms item: 4 ms over
  assert.deepEqual(big.log, [8]);
  r.frame();                       // pays the 4 ms of debt, no work
  assert.deepEqual(big.log, [8]);
  r.frame();
  assert.deepEqual(big.log, [8, 1]);
});

test('cool-down: a tick after a 40 ms frame, or on a hidden page, does no dwell work', () => {
  const r = rig();
  const a = r.lane('a', Array(40).fill(1));
  r.add(a);
  r.runner.start();
  r.frame(16);                     // first tick: no previous frame to compare, works
  const done = a.log.length;
  assert.ok(done >= 1);
  r.frame(40);                     // previous frame was 40 ms: skip
  assert.equal(a.log.length, done);
  assert.equal(r.runner.report().coolDownSkips, 1);

  const h = rig({ hidden: true });
  const b = h.lane('b', [1]);
  h.add(b); h.runner.start();
  h.frame();
  assert.equal(b.log.length, 0);
  assert.equal(h.runner.report().hiddenSkips, 1);
  h.state.hidden = false;
  h.frame();
  assert.equal(b.log.length, 1);
});

test('progress guarantee: after 10 s of cool-down skips everything is handed over to the veil', () => {
  const r = rig();
  const a = r.lane('a', Array(2000).fill(1), { handOver: () => ['item-a'] });
  r.add(a);
  r.runner.start();
  r.frame(16);
  for (let i = 0; i < 400; i++) r.frame(40); // 16 s of 40 ms frames
  const rep = r.runner.report();
  assert.equal(rep.handOverReason, 'starved');
  assert.equal(rep.handedOver, 1);
  assert.deepEqual(r.runner.handedOverItems(), ['item-a']);
  assert.equal(r.runner.isAborted(), true);
});

test('priority: continue when a save exists else swarm; focusDoor re-orders, a focus before start is honoured', () => {
  let save = true;
  const r = rig({ defaultDoor: () => (save ? 'continue' : 'swarm') });
  r.add(r.lane('swarm-lane', [1], { door: 'swarm', priority: 0 }));
  r.add(r.lane('continue-lane', [1], { door: 'continue', priority: 5 }));
  r.add(r.lane('global', [1], { door: null, priority: -5 }));
  assert.deepEqual(r.runner.order(), ['continue-lane', 'global', 'swarm-lane']);
  save = false;
  r.runner.focusDoor('swarm');     // before start(): stored
  r.runner.start();
  assert.deepEqual(r.runner.order(), ['swarm-lane', 'global', 'continue-lane']);
  r.runner.focusDoor('continue');
  assert.deepEqual(r.runner.order()[0], 'continue-lane');
  // finished work is not dropped by re-aiming
  r.frame();
  assert.equal(r.runner.report().itemsDone >= 1, true);
  r.runner.focusDoor('swarm');
  assert.equal(r.runner.report().itemsDone >= 1, true);
});

test('hover re-aims only after the 150 ms debounce; keyboard focus is immediate', () => {
  const r = rig();
  r.add(r.lane('swarm-lane', Array(200).fill(1), { door: 'swarm' }));
  r.add(r.lane('adv-lane', Array(200).fill(1), { door: 'adventure' }));
  r.runner.start();
  r.runner.focusDoor('adventure', { source: 'hover' });
  assert.equal(r.runner.order()[0], 'swarm-lane');
  r.frame(16); r.frame(16);
  assert.equal(r.runner.order()[0], 'swarm-lane', 'under 150 ms: not yet');
  for (let i = 0; i < 12; i++) r.frame(16);
  assert.equal(r.runner.order()[0], 'adv-lane');
  r.runner.focusDoor('swarm');
  assert.equal(r.runner.order()[0], 'swarm-lane');
});

test('abort on Play: no dwell step after the call, handOver once, second call a no-op; persistent lanes live on; reset restarts', () => {
  const r = rig();
  let handed = 0;
  const dwell = r.lane('dwell', [1, 1, 1, 1, 1, 1, 1, 1, 1], { handOver: () => { handed++; return ['x', 'y']; } });
  const kept = r.lane('kept', [1, 1], { persistent: true });
  r.add(dwell); r.add(kept);
  r.runner.start();
  r.frame();
  const dwellSteps = dwell.log.length;
  const items = r.runner.abortAndHandOver();
  assert.deepEqual(items, ['x', 'y']);
  assert.equal(handed, 1);
  assert.deepEqual(r.runner.abortAndHandOver(), []);
  assert.equal(handed, 1);
  r.runner.wake();
  r.frame(); r.frame(); r.frame();
  assert.equal(dwell.log.length, dwellSteps, 'no dwell step after abort until reset/start');
  assert.equal(kept.log.length, 2, 'a persistent lane still runs after Play');
  r.runner.reset();
  assert.equal(r.runner.isStarted(), false);
  r.runner.start();
  r.frame();
  assert.ok(dwell.log.length > dwellSteps, 'the dwell lane works again after a start failure reset');
});

test('persistent lanes run without start(); dwell lanes do not', () => {
  const r = rig();
  const p = r.lane('p', [1], { persistent: true });
  const d = r.lane('d', [1]);
  r.add(p); r.add(d);
  r.frame();
  assert.equal(p.log.length, 1);
  assert.equal(d.log.length, 0);
});

test('idle: with no lane work the tick schedules no further frame; wake restarts it', () => {
  const r = rig();
  const a = r.lane('a', [1], { persistent: true });
  r.add(a);
  assert.equal(r.frames.length, 1);
  r.frame();
  assert.equal(r.frames.length, 0, 'finished and idle: nothing scheduled');
  const b = r.lane('b', [1], { persistent: true });
  r.add(b);
  assert.equal(r.frames.length, 1, 'registering work wakes the runner');
  r.frame();
  assert.equal(r.frames.length, 0);
});

test('charge(): measured work outside a step is debited and delays the next tick', () => {
  const r = rig();
  const a = r.lane('a', [1, 1], { persistent: true });
  r.add(a);
  r.runner.charge(6);
  r.frame();
  assert.equal(a.log.length, 0, 'debt of 6 ms eats the first tick');
  r.frame();
  assert.equal(a.log.length, 2);
  assert.ok(r.spent.includes(6));
});

test('charge(): work charged into a tick with room left is not debt', () => {
  const r = rig({ budgetMs: 8 });
  r.add(r.lane('a', [3], { persistent: true }));
  r.frame();
  r.runner.charge(5);
  const b = r.lane('b', [2], { persistent: true });
  r.add(b);
  r.frame();
  assert.deepEqual(b.log, [2], 'the next tick works');
  assert.deepEqual(r.spent, [3, 2], 'the 5 ms ran inside its own frame and is not billed again');
});

test('charge(): only what the last tick had no room for is carried', () => {
  const r = rig({ budgetMs: 8 });
  r.add(r.lane('a', [3], { persistent: true }));
  r.frame();
  r.runner.charge(20);
  const b = r.lane('b', [2], { persistent: true });
  r.add(b);
  r.frame();
  assert.equal(b.log.length, 0, '15 ms of debt eats the next tick');
  r.frame();
  assert.deepEqual(b.log, [2]);
});

test('the shared title runner spends 8 ms a tick', () => {
  resetTitleDwellRunnerForTests();
  try {
    const runner = getTitleDwellRunner({ requestFrame: () => {}, now: () => 0, isHidden: () => false });
    assert.equal(runner.report().budgetMs, 8);
    assert.match(runner.report().note, /^budget is 8 ms/);
  } finally {
    resetTitleDwellRunnerForTests();
  }
});

test('frame-callback cost is reported as max and p95', () => {
  const r = rig();
  for (let i = 1; i <= 100; i++) r.runner.noteFrameCost(i);
  const rep = r.runner.report();
  assert.equal(rep.frameCostMax, 100);
  assert.ok(rep.frameCostP95 >= 94 && rep.frameCostP95 <= 97);
});

// ---- the shared background dispatcher under the runner (amendment) ----

function intakeRig() {
  const r = rig();
  const tasks = createTaskIntakeLane({ runner: r.runner, now: r.now });
  r.runner.registerLane(tasks.lane);
  setBackgroundIntake(tasks.intake);
  return { r, tasks, done: () => setBackgroundIntake(null) };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test('dispatcher: with a runner started, a post runs only inside a runner step', async () => {
  const { r, tasks, done } = intakeRig();
  try {
    r.runner.start();
    const ran = [];
    postTaskAtBackgroundPriority(() => ran.push('plain'));
    postTaskAtBackgroundPriorityBounded(() => ran.push('bounded'));
    await settle();
    assert.deepEqual(ran, [], 'nothing posts on its own while the dwell runs');
    assert.equal(tasks.size(), 2);
    r.frame();
    assert.deepEqual(ran, ['plain', 'bounded'], 'FIFO, inside the tick');
  } finally { done(); }
});

test('dispatcher: with no runner started the post goes out as it always did', async () => {
  const { r, done } = intakeRig();
  try {
    const ran = [];
    postTaskAtBackgroundPriority(() => ran.push('plain'));
    postTaskAtBackgroundPriorityBounded(() => ran.push('bounded'), 5);
    await settle();
    assert.deepEqual(ran.sort(), ['bounded', 'plain']);
    void r;
  } finally { done(); }
});

test('dispatcher: on abort the queued posts are re-posted, never lost; a hidden page is not taken in', async () => {
  const { r, tasks, done } = intakeRig();
  try {
    r.runner.start();
    const ran = [];
    postTaskAtBackgroundPriority(() => ran.push('a'));
    postTaskAtBackgroundPriorityBounded(() => ran.push('b'), 5);
    assert.equal(tasks.size(), 2);
    r.runner.abortAndHandOver();
    assert.equal(tasks.size(), 0);
    await settle();
    assert.deepEqual(ran.sort(), ['a', 'b']);
    // after the abort a fresh post is no longer taken
    postTaskAtBackgroundPriority(() => ran.push('c'));
    await settle();
    assert.ok(ran.includes('c'));
    // hidden page: the intake refuses, the post goes out normally
    r.runner.start();
    r.state.hidden = true;
    postTaskAtBackgroundPriority(() => ran.push('d'));
    await settle();
    assert.ok(ran.includes('d'));
  } finally { done(); }
});

test('task intake: a callback that re-arms itself waits for the next tick; the deadline reports the tick budget', () => {
  const { r, tasks, done } = intakeRig();
  try {
    r.runner.start();
    let runs = 0; let remaining = null;
    const again = (deadline) => { runs++; remaining = deadline.timeRemaining(); if (runs < 3) tasks.intake(again, () => {}); };
    tasks.intake(again, () => {});
    r.frame();
    assert.equal(runs, 1);
    assert.ok(remaining <= 4 && remaining > 0);
    r.frame();
    assert.equal(runs, 2);
  } finally { done(); }
});
