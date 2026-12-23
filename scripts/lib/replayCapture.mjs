import { createHash } from 'node:crypto';
import { canonicalStringify, snapshotSimState } from '../../src/core/simSnapshot.js';

// snapshotSimState already sorts and sanitizes the live graph. Stringifying
// through the live-state sanitizer a second time would omit its entities array.
// A save can also corrupt ledgers the sim snapshot does not carry — the world
// records, resource bodies and resident sectors, NPC jobs, the RNG
// continuation and live attachment rows — so hash those together with the sim
// snapshot. Each extra ledger is canonicalised on its own and merged at its
// state.* path, so a reported change names the ledger the save touched.
function snapshot(state) {
  const sim = snapshotSimState(state);
  const canonical = (value) => JSON.parse(canonicalStringify(value ?? null));
  const text = JSON.stringify({
    ...sim,
    combat: {
      ...sim.combat,
      attachments: { byId: canonical(state.combat?.attachments?.byId) },
    },
    world: canonical(state.world),
    npcJobs: canonical(state.npcJobs),
    rng: canonical(typeof state.rng?.getState === 'function' ? state.rng.getState() : null),
  });
  return { text, hash: createHash('sha256').update(text).digest('hex') };
}

function* differences(a, b, path = 'state') {
  if (a === b) return;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) {
    yield path;
    return;
  }
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const child = Array.isArray(a) ? `${path}[${key}]` : `${path}.${key}`;
    yield* differences(a[key], b[key], child);
  }
}

// A replay owns its host until disposal. Never replace save.serialize: the
// save owner checks its identity to select the production autosave lane.
export function watchReplayCaptures({ state, registry }, id) {
  const save = registry.get('save');
  const todos = [];
  let violation;
  function checked(label, capture, known) {
    const tick = state.tick;
    const before = snapshot(state);
    try {
      return capture();
    } finally {
      const after = snapshot(state);
      if (before.hash !== after.hash) {
        // A known projection bug must not excuse an unrelated write later
        // in the same snapshot. Only the named subtree at this tick qualifies.
        let reported = false;
        for (const path of differences(JSON.parse(before.text), JSON.parse(after.text))) {
          const detail = `${id} tick ${tick}: ${label} capture changed ${path}`;
          if (known?.todo && known.tick === tick && path.replace(/\[\d+\]/g, '[]').startsWith(known.path + '.')) {
            if (!reported) todos.push(`TODO ${known.todo}: ${detail}`);
            reported = true;
            continue;
          }
          violation ??= new Error(detail);
          break;
        }
        // Throwing inside rollback makes loadEnvelope report a generic load
        // failure. Let it complete and report the original path at finish().
        if (violation && label !== 'rollback') throw violation;
      }
    }
  }

  // Check the synchronous projection, independently of later I/O and receipts.
  const seal = save._captureSnapshot;
  const rollback = save._captureRollbackSnapshot;
  save._captureSnapshot = function (job, ...args) {
    return checked(job.slot === 'auto' ? 'autosave' : job.slot, () => seal.call(this, job, ...args));
  };
  save._captureRollbackSnapshot = function () {
    return checked('rollback', () => rollback.call(this));
  };
  return {
    serialize: (slot, known) => checked(slot, () => save.serialize(slot), known),
    // The save queue can catch errors. Still fail the replay at completion.
    finish() {
      save._captureSnapshot = seal;
      save._captureRollbackSnapshot = rollback;
      if (violation) throw violation;
      return todos;
    },
  };
}
