// Shader link failures, reported without three's per-program log reads.
//
// With renderer.debug.checkShaderErrors on (three's default), the first use of every program reads
// getProgramInfoLog and both shaders' getShaderInfoLog. Each read is a synchronous round trip to the
// GPU process. On the owner's Intel/ANGLE laptop those reads were ~1.3 s of main thread between Launch
// and the first seconds of flight (2026-09-13 launch profile), and they run again for every program
// first drawn in flight. The ship preview context already turns the check off (shipPreviewMount.js).
//
// The failure report is worth keeping, so this keeps it: just before a program's first use it reads
// LINK_STATUS, which Chromium answers from the same program info that first use fetches anyway, and
// only a program that failed to link pays for the logs. renderer.js skips this under ?shaderChecks=1
// so shader work still gets three's full report with the failing source lines.

import { wallNowMs as nowMs } from '../core/wallNow.js';
import { deviceBudgetSpent, deviceLifetime, scheduleDeviceCheck } from './gpuQueuePace.js';

const guardedPrograms = new WeakMap();
const installedReporters = new WeakMap();
const programOwners = new WeakMap();
const retiredPrograms = new WeakSet();

// Three owns wrappers. The driver owns links. Two wrappers for one handle share
// the completion read, the link result and first use, only until device loss.
function programLink(gl, program) {
  const handle = program?.program;
  if (!handle || retiredPrograms.has(program)) return null;
  const device = deviceLifetime(gl);
  const owner = programOwners.get(program);
  if (owner) {
    return owner.device === device && owner.handle === handle && owner.link.generation === device.generation
      ? owner.link : null;
  }
  if (gl.isContextLost?.()) {
    retiredPrograms.add(program);
    return null;
  }
  const links = device.links ??= new WeakMap();
  let link = links.get(handle);
  if (!link || link.generation !== device.generation) {
    link = { generation: device.generation, complete: false, verified: false, reflected: false, failed: false };
    links.set(handle, link);
  }
  programOwners.set(program, { device, handle, link });
  return link;
}

export function programWrapperDead(gl, program) {
  if (!gl) return !program?.program || retiredPrograms.has(program);
  return !programLink(gl, program);
}

export function retireScenePipelineReadinessPrograms(renderer) {
  for (const program of renderer?.info?.programs ?? []) {
    if (program && typeof program === 'object') retiredPrograms.add(program);
  }
}

export function programReleasedOnly(gl, program, generation) {
  return !!gl && !!program && !program.program && !retiredPrograms.has(program)
    && !gl.isContextLost?.() && deviceLifetime(gl).generation === generation;
}

export function programCompleted(gl, program) {
  return programLink(gl, program)?.complete === true;
}

// A completed link may have failed. Only exact admission inspects LINK_STATUS
// and reflects the interface. Scene batches only need the completion fence.
export function programCompletion(gl, program, turn) {
  const link = gl && programLink(gl, program);
  if (gl && !link) return 'invalid';
  if (link?.complete) return 'ready';
  const key = link || program;
  if (turn.results.has(key)) return turn.results.get(key);
  const reporter = guardedPrograms.get(program);
  let ready;
  if (reporter && !reporter.parallelCompile) ready = true;
  else {
    turn.queries++;
    ready = typeof program.isReady === 'function' ? program.isReady()
      : reporter ? gl.getProgramParameter(program.program, reporter.parallelCompile.COMPLETION_STATUS_KHR) : false;
  }
  const status = ready === true ? 'ready' : ready === false ? 'pending' : 'invalid';
  if (link && ready === true) link.complete = true;
  turn.results.set(key, status);
  return status;
}

// The presented guard may see the same link as a loading batch. Draws only
// request completion, leaving interface discovery to the actual admission.
export function programReadyForDraw(program) {
  const reporter = guardedPrograms.get(program);
  if (!reporter) return program.isReady() === true;
  const link = programLink(reporter.gl, program);
  if (!link || link.failed) return false;
  if (!reporter.parallelCompile) return true;
  // Three may have had to read the interface inside a draw while this check was
  // still queued. That link is finished: hiding the object again would blink it.
  const usable = link.complete || link.reflected;
  if (!usable) settleUnused(reporter, program, false);
  return (link.complete || link.reflected) && !link.failed;
}

// Failure discovery is monotone and cheap to ask: the native admission stamp
// (spacefaceSelectedProgramDeferred) can predate reflection, after which the
// link watch may mark the program failed. Consumers that reuse the stamp must
// still refuse a program the reporter has since marked failed.
export function programLinkFailed(program) {
  const reporter = guardedPrograms.get(program);
  if (!reporter) return false;
  return programLink(reporter.gl, program)?.failed === true;
}

export function rebindShaderLinkReporter(renderer) {
  const owner = installedReporters.get(renderer);
  if (!owner) return false;
  owner.bindCanvas();
  owner.onRestored();
  return true;
}

export function installShaderLinkReporter(renderer, options = {}) {
  const gl = renderer && typeof renderer.getContext === 'function' ? renderer.getContext() : null;
  if (!gl || !renderer.debug || !renderer.info) return false;
  if (installedReporters.has(renderer)) return true;
  const report = typeof options.report === 'function' ? options.report : reportLinkFailure;
  renderer.debug.checkShaderErrors = false;
  // KHR_parallel_shader_compile lets a program reach first use while its driver link is still in
  // flight. Querying LINK_STATUS there blocks the main thread until that link finishes — measured
  // ~8 s of serialized waits across the opening programs on Intel/ANGLE (PQ-033.02 boot profile).
  // COMPLETION_STATUS_KHR answers "has the link finished" without the wait: while it reports false
  // we keep the guard installed and let three's own first-use introspection do the blocking the
  // draw needs anyway. Once it reports true the link has settled — LINK_STATUS is then a cached
  // read, so the failure report still runs exactly once per program without paying the link's
  // wall time inside a redundant query.
  const context = {
    gl,
    report,
    parallelCompile: typeof gl.getExtension === 'function'
      ? gl.getExtension('KHR_parallel_shader_compile')
      : null,
    armed: new WeakMap(),
    ledger: createLinkBlockLedger(),
    // Never-used programs can also be requested by a hidden packaged body.
    unused: new Set(),
    programs: renderer.info.programs,
  };
  // Where the main thread waited on a driver link inside a draw. Read by the launch probes
  // (renderer.userData.spacefaceLinkBlocks) so a stall is named by program, time and stack.
  if (!renderer.userData || typeof renderer.userData !== 'object') renderer.userData = {};
  renderer.userData.spacefaceLinkBlocks = context.ledger;
  renderer.userData.spacefaceUnusedPrograms = {
    get size() { return pruneUnused(context); },
    drain: (max = 1) => drainUnused(context, max),
    linkNow: programs => linkUnusedNow(context, programs),
  };
  deviceLifetime(gl, renderer.domElement);
  guardProgramList(renderer, context);
  renderer.__sfDeferProgramDelete = (program, gl) => {
    context.unused.delete(program);
    const owner = programOwners.get(program);
    if (!owner || gl !== context.gl || owner.handle !== program.program) return false;
    if (owner.device.generation !== owner.link.generation || gl.isContextLost?.()) return true;
    if (!context.parallelCompile || owner.link.complete || owner.link.reflected) return false;
    retireParallelLink(gl, owner, context.parallelCompile.COMPLETION_STATUS_KHR);
    return true;
  };
  let canvas;
  function onLost() {
    context.unused.clear();
  }
  // Three rebuilds the caches first. Extension handles also belong to the restored context.
  function onRestored() {
    context.gl = renderer.getContext();
    deviceLifetime(context.gl, renderer.domElement);
    context.parallelCompile = context.gl?.getExtension?.('KHR_parallel_shader_compile') ?? null;
    guardProgramList(renderer, context);
  }
  function bindCanvas() {
    if (canvas === renderer.domElement) return;
    canvas?.removeEventListener?.('webglcontextlost', onLost, false);
    canvas?.removeEventListener?.('webglcontextrestored', onRestored, false);
    canvas = renderer.domElement;
    canvas?.addEventListener?.('webglcontextlost', onLost, false);
    canvas?.addEventListener?.('webglcontextrestored', onRestored, false);
  }
  installedReporters.set(renderer, { bindCanvas, onRestored });
  bindCanvas();
  return true;
}

// Keep just the native link until the driver's outstanding completion check
// settles. Three has already released the material, wrapper and VAOs. Never
// reflect an unused interface or transfer this work to a restored device.
function retireParallelLink(gl, { handle, device, link }, completion) {
  const deadline = nowMs() + 20_000;
  const check = turn => {
    if (device.generation !== link.generation || gl.isContextLost?.()) return;
    turn.queries++;
    if (gl.getProgramParameter(handle, completion) === false && nowMs() < deadline) {
      scheduleDeviceCheck(gl, check);
    } else {
      gl.deleteProgram(handle);
    }
  };
  scheduleDeviceCheck(gl, check);
}

// renderer.info.programs is three's program cache list (WebGLPrograms pushes every new program).
function guardProgramList(renderer, context) {
  const programs = renderer.info && renderer.info.programs;
  // Context restoration replaces three's cache array; pruning must follow the current owner.
  context.programs = programs;
  if (!Array.isArray(programs) || Object.prototype.hasOwnProperty.call(programs, 'push')) return;
  for (const program of programs) guardFirstUse(program, context);
  const push = Array.prototype.push;
  Object.defineProperty(programs, 'push', {
    configurable: true,
    enumerable: false,
    writable: true,
    value(...items) {
      for (const item of items) guardFirstUse(item, context);
      return push.apply(this, items);
    },
  });
}

// three's WebGLProgram runs its first-use step (uniform and attribute discovery) from whichever of
// getUniforms / getAttributes is called first. Once the driver link has settled we check the result
// exactly once, then hand three its own accessors back so later draws pay nothing.
function guardFirstUse(program, context) {
  if (!program || guardedPrograms.has(program)) return;
  if (typeof program.getUniforms !== 'function' || typeof program.getAttributes !== 'function') return;
  guardedPrograms.set(program, context);
  const link = programLink(context.gl, program);
  if (!link) return;
  context.unused.add(program);
  const getUniforms = program.getUniforms;
  const getAttributes = program.getAttributes;
  function firstUse(self, accessor) {
    context.unused.delete(self);
    // A direct draw must return Three's accessor result synchronously. If it
    // beat admission, let the same device queue finish the status check.
    if (!link.verified && !link.failed) settleUnused(context, self, false);
    const checked = link.verified || link.failed;
    if (checked) {
      self.getUniforms = getUniforms;
      self.getAttributes = getAttributes;
    }
    const value = checked ? accessor.call(self) : timedBlockingFirstUse(context.ledger, self, accessor);
    link.reflected = true;
    return value;
  }
  program.getUniforms = function getUniformsAfterLinkCheck() {
    return firstUse(this, getUniforms);
  };
  program.getAttributes = function getAttributesAfterLinkCheck() {
    return firstUse(this, getAttributes);
  };
}

// Drop programs three released (spliced out of info.programs) or that died with a context.
function pruneUnused(context) {
  const list = Array.isArray(context.programs) ? context.programs : null;
  for (const program of context.unused) {
    if (programWrapperDead(context.gl, program)
        || (list && !list.includes(program))) {
      context.unused.delete(program);
    }
  }
  return context.unused.size;
}

// A direct bind, a hidden admission and the table may all want this handle.
// Keep their cancellation and deadlines private, sharing only native results.
function watchExactProgram(gl, program, { renderer, context, isActive, signal, timeoutMs = 20_000 }, finish) {
  const info = renderer?.info;
  const properties = renderer?.properties;
  const programs = info?.programs ?? context?.programs;
  const device = deviceLifetime(gl, renderer?.domElement);
  const generation = device.generation;
  const link = programLink(gl, program);
  const deadline = nowMs() + timeoutMs;
  let cancel;
  const done = error => {
    signal?.removeEventListener('abort', abort);
    finish(error);
  };
  const abort = () => {
    cancel?.();
    done(Object.assign(new Error('exact shader program owner became inactive'), { name: 'AbortError' }));
  };
  const check = turn => {
    try {
      if (isActive?.() === false || signal?.aborted || device.generation !== generation || gl.isContextLost?.()
          || (renderer && (renderer.getContext() !== gl || renderer.info !== info
            || renderer.properties !== properties || info?.programs !== programs))
          || (context && (context.gl !== gl || context.programs !== programs))) return abort();
      if (!link || programLink(gl, program) !== link || !programs?.includes(program) || link.failed) {
        return done(new Error('exact shader program is unavailable'));
      }
      const status = advanceProgram(gl, program, link, turn, !context || context.armed.get(program));
      if (status === 'ready') return done();
      if (status === 'invalid') return done(new Error('exact shader program is unavailable'));
      if (status === 'pending' && nowMs() >= deadline) {
        return done(Object.assign(new Error('exact shader program link timed out'), { code: 'SHADER_LINK_TIMEOUT' }));
      }
      cancel = scheduleDeviceCheck(gl, check, status === 'budget' ? 0 : 10);
    } catch (error) { done(error); }
  };
  if (signal?.aborted) return abort();
  signal?.addEventListener('abort', abort, { once: true });
  cancel = scheduleDeviceCheck(gl, check, 0, !!context);
}

function advanceProgram(gl, program, link, turn, reflect) {
  const completion = programCompletion(gl, program, turn);
  if (completion !== 'ready') return completion;
  const reporter = guardedPrograms.get(program);
  if (reporter && !link.verified) {
    if (deviceBudgetSpent(turn)) return 'budget';
    turn.queries++;
    const linked = gl.getProgramParameter(program.program, gl.LINK_STATUS);
    if (linked == null) return 'invalid';
    if (linked !== true) {
      link.failed = true;
      reporter.unused.delete(program);
      reporter.report(program, gl);
      return 'invalid';
    }
    link.verified = true;
  }
  if (reflect && !link.reflected) {
    if (deviceBudgetSpent(turn)) return 'budget';
    turn.queries++;
    try {
      // In shader-debug mode Three performs its own link diagnostics here.
      program.getUniforms();
      link.reflected = true;
      link.failed = program.diagnostics?.runnable === false;
    } catch (error) {
      link.failed = true;
      throw error;
    }
  }
  if (link.reflected) reporter?.unused.delete(program);
  return link.failed ? 'invalid' : 'ready';
}

function settleUnused(context, program, reflect = true) {
  if (context.armed.has(program)) {
    // A hidden mount can request full reflection after the draw guard
    // requested just the link check.
    if (reflect) context.armed.set(program, true);
    return;
  }
  context.armed.set(program, reflect);
  watchExactProgram(context.gl, program, { context }, () => {
    context.armed.delete(program);
  });
}

function drainUnused(context, max) {
  let left = Math.min(pruneUnused(context), Math.max(0, Math.floor(Number(max) || 0)));
  for (const program of context.unused) {
    if (!left--) break;
    context.unused.delete(program);
    context.unused.add(program);
    settleUnused(context, program);
  }
  return context.unused.size;
}

function linkUnusedNow(context, programs) {
  if (!programs || pruneUnused(context) === 0) return 0;
  let linked = 0;
  for (const program of programs) {
    if (!context.unused.has(program)) continue;
    // The caller publishes the body as soon as this returns, behind the veil.
    // A queued check can lose that race to the first draw, so pay it here.
    const link = programLink(context.gl, program);
    const turn = { started: Infinity, queries: 0, bytes: 0, results: new Map() };
    try {
      const status = advanceProgram(context.gl, program, link, turn, true);
      if (status === 'ready') linked++;
      else if (status === 'pending') settleUnused(context, program);
    } catch (_) { /* reported through the draw path */ }
  }
  return linked;
}

/** Prepare only the wrapper captured by the exact target compile. */
export function prepareExactShaderProgram(renderer, program, { isActive, signal, timeoutMs } = {}) {
  return new Promise((resolve, reject) => {
    watchExactProgram(renderer.getContext(), program, { renderer, isActive, signal, timeoutMs },
      error => error ? reject(error) : resolve());
  });
}

// Wreck/packaged-body admission (oc1v28 smoke29): on the serial-link route (no
// KHR_parallel_shader_compile) compile() only creates the program; the driver link is paid at the
// first uniform query, i.e. inside the first draw. A wreck admitted while the veil held but left
// for the veil's one-per-frame drain could miss the drain and link on glass after lift (2057 ms
// Forge_bastion_gunmetal at +2.05 s). While the picture is still hidden (loading or veil held),
// link every compiled variant of the detached subtree's materials (pooled/instanced AND plain)
// before it is published, so the body only mounts once its programs are linked.
export function linkObjectProgramsWhileHidden(renderer, root) {
  const data = renderer && renderer.userData;
  const pool = data && data.spacefaceUnusedPrograms;
  const hidden = data && data.spacefaceHiddenLinkWindow;
  if (!pool || typeof pool.linkNow !== 'function' || typeof hidden !== 'function') return 0;
  let open = false;
  try { open = hidden() === true; } catch (_) { open = false; }
  if (!open || !root || typeof root.traverse !== 'function') return 0;
  const props = renderer.properties;
  if (!props || typeof props.get !== 'function') return 0;
  const programs = new Set();
  root.traverse((node) => {
    const mats = Array.isArray(node.material) ? node.material : (node.material ? [node.material] : []);
    for (const material of mats) {
      let rec = null;
      try { rec = props.get(material); } catch (_) { rec = null; }
      if (!rec) continue;
      if (rec.currentProgram) programs.add(rec.currentProgram);
      if (rec.programs && typeof rec.programs.values === 'function') {
        for (const program of rec.programs.values()) programs.add(program);
      }
    }
  });
  return pool.linkNow(programs);
}

// ── The link-block ledger ────────────────────────────────────────────────────────────────────────
// A draw whose program is still linking falls through to three's own first-use introspection, which
// waits for the driver: the main thread blocks inside the draw. The 2026-10-13 launch profile put 19 s
// of a 61 s launch there (getProgramParameter under WebGLUniforms), and a CPU profile can only say
// "somewhere in render". This records each such wait — milliseconds, program name, a short stack for
// the long ones — so the next change is judged by the stall it removes, on any host load.
const LINK_BLOCK_STACK_MS = 8;
const LINK_BLOCK_WORST = 24;

export function createLinkBlockLedger() {
  return {
    // Every draw-path first-use call on a still-unsettled program (most cost nothing: three caches
    // the discovery after the first). `waits` counts the ones that really blocked (>= 1 ms) and
    // `programs` the distinct programs that did.
    count: 0,
    waits: 0,
    programs: 0,
    seen: new WeakSet(),
    totalMs: 0,
    maxMs: 0,
    // The N longest waits, longest first: { ms, name, atMs, stack }.
    worst: [],
    // name -> { count, totalMs }: which shader families pay.
    byName: Object.create(null),
    reset() {
      this.count = 0; this.waits = 0; this.programs = 0; this.seen = new WeakSet();
      this.totalMs = 0; this.maxMs = 0; this.worst.length = 0;
      for (const key of Object.keys(this.byName)) delete this.byName[key];
    },
  };
}

function recordLinkBlock(ledger, program, ms) {
  if (!ledger) return;
  ledger.count += 1;
  ledger.totalMs += ms;
  if (ms > ledger.maxMs) ledger.maxMs = ms;
  const name = String(program.name || program.type || 'program');
  const family = ledger.byName[name] || (ledger.byName[name] = { count: 0, waits: 0, totalMs: 0 });
  family.count += 1;
  family.totalMs += ms;
  if (ms >= 1) {
    ledger.waits += 1;
    family.waits += 1;
    if (!ledger.seen.has(program)) {
      ledger.seen.add(program);
      ledger.programs += 1;
    }
  }
  const worst = ledger.worst;
  if (worst.length >= LINK_BLOCK_WORST && ms <= worst[worst.length - 1].ms) return;
  let stack = null;
  if (ms >= LINK_BLOCK_STACK_MS) {
    try {
      stack = String(new Error().stack || '').split(/\r?\n/).slice(2, 14).map((line) => line.trim()).join(' | ');
    } catch (_) { stack = null; }
  }
  worst.push({ ms, name, atMs: nowMs(), stack,
    programId: ms >= LINK_BLOCK_STACK_MS && Number.isFinite(program.id) ? program.id : null,
    cacheKey: ms >= LINK_BLOCK_STACK_MS && typeof program.cacheKey === 'string' ? program.cacheKey.slice(0, 1536) : null,
  });
  worst.sort((a, b) => b.ms - a.ms);
  if (worst.length > LINK_BLOCK_WORST) worst.length = LINK_BLOCK_WORST;
}

function timedBlockingFirstUse(ledger, program, firstUse) {
  const started = nowMs();
  try {
    return firstUse.call(program);
  } finally {
    recordLinkBlock(ledger, program, nowMs() - started);
  }
}

export function reportLinkFailure(program, gl) {
  const read = (readLog) => {
    try { return String(readLog() || '').trim(); } catch (_) { return ''; }
  };
  const programLog = read(() => gl.getProgramInfoLog(program.program));
  const vertexLog = read(() => gl.getShaderInfoLog(program.vertexShader));
  const fragmentLog = read(() => gl.getShaderInfoLog(program.fragmentShader));
  program.diagnostics = {
    runnable: false,
    programLog,
    vertexShader: { log: vertexLog, prefix: '' },
    fragmentShader: { log: fragmentLog, prefix: '' },
  };
  console.error(
    'THREE.WebGLProgram: Shader Error - program failed to link\n\n'
      + `Material Name: ${program.name || ''}\n`
      + `Material Type: ${program.type || ''}\n\n`
      + `Program Info Log: ${programLog}\n`
      + `Vertex Shader Log: ${vertexLog}\n`
      + `Fragment Shader Log: ${fragmentLog}\n\n`
      + 'Reload with ?shaderChecks=1 for three\'s full report with the failing source lines.',
  );
}
