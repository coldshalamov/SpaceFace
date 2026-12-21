// Keeps the display awake while the game page is being presented.
//
// Controller input does not reset the operating system's idle timer, so a pad-only
// round can end on a black screen. This asks the browser's Wake Lock to hold the
// screen while the document is visible, hands the screen back the moment the page
// goes hidden, and re-asks if the system takes the lock away mid-flight. A missing
// or refused Wake Lock is silent: the game starts and plays exactly the same.
//
// The Electron shell gets the same guarantee from its main process
// (powerSaveBlocker in electron/main.cjs); this module is the browser build's owner.

export function createScreenAwake({ nav, doc } = {}) {
  const navObj = nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  const docObj = doc ?? (typeof document !== 'undefined' ? document : undefined);

  let started = false;
  let disposed = false;
  let listenerAttached = false;
  let lockSentinel = null;
  let lockToken = null;
  let pending = null;
  let generation = 0;
  // Set when a request is refused/thrown/missing-granted: no retry until the page
  // next leaves and re-enters visibility, so a refusal can never spin.
  let retryBlocked = false;
  let lastVisible = isVisible();

  function isVisible() {
    if (!docObj) return true;
    const state = docObj.visibilityState;
    return !state || state === 'visible';
  }

  function releaseSentinelQuietly(sentinel) {
    if (!sentinel || typeof sentinel.release !== 'function') return;
    try {
      const result = sentinel.release();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      // Releasing must never break the game.
    }
  }

  function releaseLock() {
    const sentinel = lockSentinel;
    const token = lockToken;
    lockSentinel = null;
    lockToken = null;
    // Our own release also fires the sentinel's release event; mark it intentional
    // before letting go so that event is not mistaken for the system taking it.
    if (token) token.intentional = true;
    releaseSentinelQuietly(sentinel);
  }

  function attachReleaseListener(sentinel, token) {
    if (!sentinel || typeof sentinel.addEventListener !== 'function') return;
    try {
      sentinel.addEventListener('release', () => {
        if (token.intentional || token !== lockToken) return;
        lockSentinel = null;
        lockToken = null;
        if (!started || disposed || !isVisible()) return;
        // The system took the lock away while the player is still looking at the
        // game: ask once more.
        void acquire();
      });
    } catch {
      // A sentinel without a usable release event simply is not re-asked for.
    }
  }

  function acquire() {
    if (!started || disposed) return Promise.resolve();
    if (lockSentinel) return Promise.resolve();
    if (pending) return pending;
    if (retryBlocked) return Promise.resolve();
    const wakeLock = navObj && navObj.wakeLock;
    if (!wakeLock || typeof wakeLock.request !== 'function') return Promise.resolve();
    if (!isVisible()) return Promise.resolve();

    const gen = generation;
    let result;
    try {
      result = wakeLock.request('screen');
    } catch {
      retryBlocked = true;
      return Promise.resolve();
    }
    pending = Promise.resolve(result).then((sentinel) => {
      if (gen !== generation) {
        // Stopped (or restarted) while the request was in flight: hand this
        // sentinel straight back instead of holding a screen nobody asked for.
        releaseSentinelQuietly(sentinel);
        return;
      }
      pending = null;
      if (!sentinel) {
        retryBlocked = true;
        return;
      }
      if (!started || disposed || !isVisible()) {
        releaseSentinelQuietly(sentinel);
        return;
      }
      const token = { intentional: false };
      lockSentinel = sentinel;
      lockToken = token;
      attachReleaseListener(sentinel, token);
    }).catch(() => {
      // A refusal from a retired generation must not block the flight that
      // replaced it: the retry block is armed only by this flight's refusal.
      if (gen === generation) {
        pending = null;
        retryBlocked = true;
      }
    });
    return pending;
  }

  function onVisibilityChange() {
    const nowVisible = isVisible();
    if (nowVisible) {
      const enteredVisible = !lastVisible;
      lastVisible = true;
      if (enteredVisible) {
        retryBlocked = false;
        void acquire();
      }
    } else {
      lastVisible = false;
      releaseLock();
    }
  }

  function start() {
    if (started && !disposed) return pending ?? Promise.resolve();
    started = true;
    disposed = false;
    retryBlocked = false;
    lastVisible = isVisible();
    if (!listenerAttached && docObj && typeof docObj.addEventListener === 'function') {
      try {
        docObj.addEventListener('visibilitychange', onVisibilityChange);
        listenerAttached = true;
      } catch {
        listenerAttached = false;
      }
    }
    if (!isVisible()) return Promise.resolve();
    return acquire();
  }

  function stop() {
    generation += 1;
    started = false;
    disposed = true;
    pending = null;
    retryBlocked = false;
    if (listenerAttached && docObj && typeof docObj.removeEventListener === 'function') {
      try {
        docObj.removeEventListener('visibilitychange', onVisibilityChange);
      } catch {
        // Detaching must never break teardown.
      }
      listenerAttached = false;
    }
    releaseLock();
  }

  return { start, stop, dispose: stop };
}
