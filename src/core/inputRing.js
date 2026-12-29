// One ordered queue for the worker's next simulation turn. Physical edges
// carry timestamps, bindings and the identity of the object under the cursor.
// A bit per action cannot represent two taps or an intervening change of aim.
//
// The owner of the command channel hands us its envelopes. Fold only the
// continuous samples between barriers. Both transports use this exact queue.

function sampleKey(env) {
  if (env.t === 'camera' || env.t === 'viewport') return env.t;
  if (env.t !== 'dom') return null;
  const d = env.p?.d;
  if (!d || d.edge === true) return null;
  switch (d.type) {
    case 'mousemove':
    case 'pointermove': return 'motion';
    case 'chaseStick':
    case 'cursorProjection': return d.type;
    case 'gamepadFrame': return d.edge === false ? d.type : null;
    case 'touchFrame':
      return d.edge === false && d.frame?.active && !d.frame.fireReleased && !d.frame.cancelledRoles?.length ? d.type : null;
    default: return null;
  }
}

// The browser's compatibility mousemove is the relative-motion source.
// A pointermove gives us a screen position too, never a second stick impulse.
// Keep only the newest absolute position. A modal crossing discards old drift.
export function foldPointerSample(prior, next) {
  if (!prior || prior.uiCommand !== next.uiCommand || prior.neutralize !== next.neutralize) return next;
  const mouse = prior.type === 'mousemove' || next.type === 'mousemove';
  const a = !mouse || prior.type === 'mousemove' ? prior : null;
  const b = !mouse || next.type === 'mousemove' ? next : null;
  return { ...next, type: mouse ? 'mousemove' : 'pointermove',
    movementX: (a?.movementX || 0) + (b?.movementX || 0),
    movementY: (a?.movementY || 0) + (b?.movementY || 0) };
}

function flightInput(env) {
  return env.t === 'dom' || env.t === 'input' || env.t === 'camera';
}

export function createInputRing(currentRun) {
  const samples = new Map();
  let ordered = [];
  let folded = 0;
  let hasControls = false;
  let lastInputSequence = 0;
  function seal() {
    if (!samples.size) return;
    for (const sample of samples.values()) ordered.push(sample);
    samples.clear();
  }
  function push(env) {
    // Only the page issues sequence numbers. A delayed delivery must not
    // switch the worker to another run or repeat an already consumed edge.
    if (currentRun && flightInput(env)) {
      if ((env.run ?? 0) !== currentRun() || env.seq <= lastInputSequence) return;
      if (Number.isSafeInteger(env.seq)) lastInputSequence = env.seq;
    }
    if (env.t === 'dom') hasControls = true;
    const key = sampleKey(env);
    if (key === null) {
      seal();
      ordered.push(env);
      return;
    }
    const prior = samples.get(key);
    if (prior) {
      if (key === 'motion') env.p.d = foldPointerSample(prior.p.d, env.p.d);
      // The deck clears its activity bit after sending. A still sample can
      // replace the axes, but cannot take back the gesture before a sim step.
      if (key === 'touchFrame' && prior.run === env.run && prior.p.d.frame.activityPending && !env.p.d.frame.activityPending) {
        env.p.d = { ...env.p.d, frame: { ...env.p.d.frame, activityPending: true } };
      }
      // Reinsertion preserves the order of surviving sequence numbers.
      samples.delete(key);
      folded++;
    }
    samples.set(key, env);
  }
  function drain() {
    seal();
    hasControls = false;
    const batch = ordered;
    ordered = [];
    return batch;
  }
  function discardFlightInput() {
    seal();
    let kept = 0;
    for (const env of ordered) {
      if (!flightInput(env)) ordered[kept++] = env;
    }
    const rejected = ordered.length - kept;
    ordered.length = kept;
    hasControls = false;
    return rejected;
  }
  return { push, drain, discardFlightInput, get length() { return ordered.length + samples.size; },
    get hasControls() { return hasControls; }, get folded() { return folded; } };
}
