// Second-tab save guard. Two browser tabs autosaving to the same key would let the later
// write win, so the first tab to boot claims the Web Lock `spaceface-save-owner` and holds
// it for the page life: the hold callback never resolves, and the browser releases the lock
// on unload or crash. The desktop app already refuses a second instance in Electron and
// never reaches this. Session-only state: nothing here is persisted, so no save shape moves.
// A browser without the Lock API gets no guard (proceeds unguarded), never a block.

export const SAVE_TAB_LOCK_NAME = 'spaceface-save-owner';

const SECOND_TAB_MESSAGE = 'SpaceFace is already open in another tab — close that one first.';

/**
 * The boot failure a denied second tab raises. The recovery pane branches on the name, and
 * `recheck` (when the lock was really asked for) re-attempts the lock: it resolves true only
 * once this page holds it, false while another tab still does.
 */
export class SecondTabError extends Error {
  constructor(message = SECOND_TAB_MESSAGE, recheck = null) {
    super(message);
    this.name = 'SecondTabError';
    this.code = 'SECOND_TAB';
    if (typeof recheck === 'function') this.recheck = recheck;
  }
}

function usableLocks(candidate) {
  return candidate && typeof candidate.request === 'function' ? candidate : null;
}

// Accepts a LockManager directly, a navigator-like `{ locks }`, a window-like host carrying
// either, or an options record `{ locks?, navigator?, env? }` (the bootCapability env-param
// pattern, so Node tests can inject a stub). With no source, the real navigator is used.
function resolveLocks(source) {
  try {
    if (!source) return usableLocks(globalThis.navigator?.locks);
    return usableLocks(source)
      || usableLocks(source.locks)
      || usableLocks(source.navigator?.locks)
      || usableLocks(source.env?.locks)
      || usableLocks(source.env?.navigator?.locks)
      || usableLocks(source.env);
  } catch (_) {
    return null;
  }
}

// One lock attempt. Resolves promptly either way — granted the moment the hold callback
// enters, denied when an ifAvailable request settles without ever entering it — while a
// granted hold itself stays pending for the page life. A lock API that refuses to even ask
// proceeds unguarded rather than bricking boot.
async function attempt(locks) {
  let signalGranted;
  const grantedSignal = new Promise((resolve) => { signalGranted = resolve; });
  let entered = false;
  let request;
  try {
    request = locks.request(SAVE_TAB_LOCK_NAME, { ifAvailable: true }, () => {
      entered = true;
      signalGranted(true);
      return new Promise(() => {}); // held until this page goes away
    });
  } catch (_) {
    return { granted: true, guarded: false };
  }
  const settled = Promise.resolve(request).then(
    () => ({ rejected: false }),
    () => ({ rejected: true }),
  );
  const first = await Promise.race([grantedSignal.then(() => ({ entered: true })), settled]);
  if (entered || first.entered) return { granted: true, guarded: true };
  if (first.rejected) return { granted: true, guarded: false };
  throw new SecondTabError(SECOND_TAB_MESSAGE, async () => {
    try {
      await attempt(locks);
      return true;
    } catch (_) {
      return false;
    }
  });
}

/**
 * Claim the save-owner lock for this page at boot, before the worker or any save write.
 * @param source injectable lock environment (see resolveLocks); defaults to the real navigator.
 * @returns {Promise<{granted:true,guarded:boolean}>} guarded is false only when no usable
 *   Lock API exists and the page proceeds unguarded.
 * @throws {SecondTabError} when another tab already owns the save.
 */
export async function acquireSaveTabLock(source) {
  const locks = resolveLocks(source);
  if (!locks) return { granted: true, guarded: false };
  return attempt(locks);
}
