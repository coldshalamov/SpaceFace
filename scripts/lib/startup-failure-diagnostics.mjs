// Probe-only observer. These functions are self-contained for page.evaluate / CDP serialization.
// Never await, touch a promise, call a render method, or walk the scene/entity graph.
export function captureStartupFailureDiagnostics(sf, observer = null) {
  const read = (object, key) => {
    try { return Object.getOwnPropertyDescriptor(object || {}, key)?.value; }
    catch (_) { return undefined; }
  };
  const scalar = value => typeof value === 'string' ? value.slice(0, 512)
    : typeof value === 'boolean' || value === null ? value
      : typeof value === 'number' && Number.isFinite(value) ? value : null;
  const select = (object, keys) => Object.fromEntries(keys.map(key => [key, scalar(read(object, key))]));
  const tail = (array, limit, keys) => {
    const result = [];
    const length = read(array, 'length');
    if (!Number.isSafeInteger(length) || length < 0) return result;
    for (let index = Math.max(0, length - limit); index < length; index++) {
      result.push(select(read(array, String(index)), keys));
    }
    return result;
  };
  const state = read(sf, 'state');
  const render = read(state, 'render');
  const world = read(state, 'world');
  // The per-load fields live on the render's LoadSession (a non-enumerable data property); its
  // groups are plain data, so reading them never runs a getter. A render with no session (an
  // older shape or a fixture) still answers from its own flat data properties.
  const session = read(render, 'loadSession');
  const picture = read(session, 'picture');
  const holds = read(session, 'holds');
  const census = read(session, 'census');
  const pick = (grouped, flat) => grouped !== undefined && grouped !== null ? grouped : flat;
  const ledger = pick(read(census, 'cookLedger'), read(render, 'openingCookLedger'));
  const events = read(observer, 'events');
  return {
    schema: 'spaceface.startupFailureDiagnostics.v1',
    capturedAtMs: performance.now(),
    state: select(state, ['mode', 'tick', 'playerId', 'contextRestoreSeq']),
    activeScenario: select(read(read(state, 'scenario'), 'active'), ['id', 'activeBeatId']),
    world: select(world, ['enterSerial', 'currentSectorId']),
    render: {
      ...select(render, ['admissionRunGeneration', 'contextLost']),
      ...Object.fromEntries([
        ['openingFirstPictureReady', pick(read(picture, 'ready'), read(render, 'openingFirstPictureReady'))],
        ['openingGraphPublicationFrozen', pick(read(holds, 'graphPublicationFrozen'), read(render, 'openingGraphPublicationFrozen'))],
        ['deferNoncriticalMeshStreaming', pick(read(holds, 'deferMeshStreaming'), read(render, 'deferNoncriticalMeshStreaming'))],
      ].map(([key, value]) => [key, scalar(value)])),
    },
    firstPicturePhase: select(pick(read(picture, 'phase'), read(render, 'openingFirstPicturePhase')),
      ['stage', 'startedAt', 'budgetMs', 'outcome', 'ms']),
    requiredPackageAdmission: select(pick(read(census, 'requiredPackageAdmission'), read(render, 'requiredPackageAdmission')),
      ['status', 'ready', 'reason', 'packageId', 'generation']),
    cookLedger: tail(ledger, 24,
      ['step', 'stage', 'outcome', 'startedAt', 't', 'ms', 'budgetMs', 'reason']),
    events: tail(events, 12,
      ['event', 'atMs', 'id', 'stage', 'code', 'progress', 'label', 'detail', 'transition', 'error', 'mode']),
  };
}

export function observeStartupFailureEvents(sf, mirrorPrefix = '') {
  const events = [];
  const removers = [];
  let lastSent;
  const bus = sf?.bus;
  const observer = { events, dispose() {
    for (const remove of removers.splice(0)) { try { remove(); } catch (_) {} }
  } };
  if (typeof bus?.on !== 'function') return observer;
  const observed = ['game:loadingProgress', 'game:startFailed'];
  if (mirrorPrefix) observed.push('mode:changed');
  for (const event of observed) {
    const listener = (payload) => {
      try {
        const row = { event, atMs: performance.now() };
        for (const key of ['id', 'stage', 'code', 'progress', 'label', 'detail', 'transition', 'error', 'mode']) {
          const value = Object.getOwnPropertyDescriptor(payload || {}, key)?.value;
          if (typeof value === 'string') row[key] = value.slice(0, 512);
          else if (typeof value === 'number' && Number.isFinite(value)) row[key] = value;
        }
        events.push(row);
        if (events.length > 12) events.shift();
        // The runner must already have the last stage if a later browser
        // task never yields to the failure-time snapshot. Coalesce pulses.
        if (mirrorPrefix && (event !== 'game:loadingProgress' || !lastSent
          || row.id !== lastSent.id || row.stage !== lastSent.stage || row.atMs - lastSent.atMs >= 3000)) {
          lastSent = row;
          console.debug(mirrorPrefix + JSON.stringify(row));
        }
      } catch (_) { /* Malformed diagnostics must not interrupt the game's event dispatch. */ }
    };
    try {
      const unsubscribe = bus.on(event, listener);
      if (typeof unsubscribe === 'function') removers.push(unsubscribe);
      else if (typeof bus.off === 'function') removers.push(() => bus.off(event, listener));
    } catch (_) { /* Observing must never prevent startup. */ }
  }
  return observer;
}

// Runs on the probe side. The console event carries a string, so even the
// failure path needs no further browser call to read these observations.
export function mirrorStartupEvents(page) {
  const prefix = '[47a-load] ';
  const events = [];
  function receive(message) {
    if (message.type() !== 'debug') return;
    const line = message.text();
    if (!line.startsWith(prefix) || line.length > 8192) return;
    try {
      events.push(JSON.parse(line.slice(prefix.length)));
      if (events.length > 12) events.shift();
    } catch { /* An unrelated console line is not a failed launch. */ }
  }
  page.on('console', receive);
  return { prefix, events, dispose: () => page.off('console', receive) };
}
