/** Native media owns its frame clock. Loading events must never seek or redraw it.
 * This controller observes a bounded first-frame proof; it does NOT drive playback
 * from rAF/requestVideoFrameCallback, and a late JS callback is not a video stall.
 *
 * Two gates leave this module. `ready` is the instrument's bounded first-frame
 * proof and may be the short poster deadline. `playbackReady` is the boot hold:
 * the game graph waits for a real playback proof (or the generous `holdMs` cap,
 * or an invisible window) — the intro visualizer outranks every other startup
 * asset, and a few extra seconds are the cheap price of an intro never freezing.
 *
 * Bytes on the wire (a phone on cellular pays for every one of them):
 * - Each boot clip downloads ONCE, into memory. While that copy is on its way the
 *   element holds the authored poster; it never streams the same file in parallel.
 *   The wire is used only when the in-memory copy fails.
 * - Only the clip this player will see is fetched: the reduced-flash variant for a
 *   reduced-flash player, and nothing at all for a reduced-motion player.
 * - The authored ORIGINAL movie is the real-media-error fallback only. It streams by
 *   range requests and is never pulled whole into memory.
 * - A refused autoplay (NotAllowedError: iOS Low Power Mode, a strict autoplay policy)
 *   or an interrupted play (AbortError) is NOT a broken file: the poster holds, both
 *   gates release, nothing else downloads and no fallback renderer starts. The next
 *   session, or the player's next tap or key, asks again.
 */
export const BOOT_MEDIA = Object.freeze({
  normal: 'assets/cinematics/boot-visualizer.mp4',
  quiet: 'assets/cinematics/boot-visualizer-quiet.mp4',
  original: 'assets/cinematics/intro-visualizer.mp4',
  poster: 'assets/cinematics/boot-visualizer.jpg',
});

/** Owner direction: the boot movie reads too slow at 1.0 — present it 15% faster.
 * The fallback ORIGINAL movie keeps its own authored pace. */
export const BOOT_PLAYBACK_RATE = 1.15;

/** Input events that carry a user activation on current engines (WebKit grants it on
 * touchend/click/keydown, Blink and Gecko on pointerup/keydown too). A play() asked
 * from inside one of them is allowed even where autoplay is refused. */
const GESTURE_EVENTS = Object.freeze(['pointerup', 'touchend', 'click', 'keydown']);

export function createBootMediaPlayback({ video, host = globalThis, timeoutMs = 2500, holdMs = 9000,
  motionReduced = () => false, flashReduced = () => false, hidden = () => false,
  onState = () => {}, onFallback = () => {}, sources = BOOT_MEDIA,
  startOffset = null } = {}) {
  if (!video?.addEventListener || typeof video.play !== 'function') return null;
  // From here on this controller owns the element's sourcing; the entry markup's parse-time
  // mint checks this flag so a late landing feeds the mint instead of re-sourcing under us.
  host.__SF_BOOT_MOVIE_CTL_ACTIVE__ = true;
  let wanted = false, disposed = false, failed = false, pending = false;
  let epoch = 0, frameHandle = null, deadline = null, resolveReady;
  let readySettled = false, status = 'idle', selected = '', quiet = null;
  let lastFrame = null, proofFrames = 0, resumeTime = 0, fallbackUsed = false;
  let playbackSettled = false, playbackDeadline = null, resolvePlayback;
  let assignedSource = '', assignedUrl = '', pendingStartOffset = false;
  // `heldSource`: the clip whose poster is waiting on its in-memory copy (the element has
  // no source of its own for it yet). `autoplayRefused`: the host declined the last play().
  let heldSource = '', autoplayRefused = false, gestureRetry = null;
  const listeners = [];
  const ready = new Promise(resolve => { resolveReady = resolve; });
  const playbackReady = new Promise(resolve => { resolvePlayback = resolve; });
  const canRun = () => wanted && !disposed && !hidden() && !motionReduced();
  const notify = (next, reason = '') => {
    status = next;
    try { onState({ status, reason, source: selected, proofFrames }); } catch {}
  };
  const settle = reason => {
    if (readySettled) return;
    readySettled = true;
    if (deadline !== null) host.clearTimeout(deadline);
    deadline = null;
    resolveReady({ status, reason, source: selected, proofFrames });
  };
  // Independent of settle(): once the poster deadline has consumed the instrument
  // gate, a late playback proof must still reach the boot hold.
  const settlePlayback = reason => {
    if (playbackSettled) return;
    playbackSettled = true;
    if (playbackDeadline !== null) host.clearTimeout(playbackDeadline);
    playbackDeadline = null;
    resolvePlayback({ status, reason, source: selected, proofFrames });
  };
  const cancelProof = () => {
    if (frameHandle !== null) video.cancelVideoFrameCallback?.(frameHandle);
    frameHandle = null;
  };
  const pause = () => {
    epoch++; pending = false; cancelProof();
    lastFrame = null; proofFrames = 0;
    try { video.pause(); } catch {}
  };
  // ---------------------------------------------------------------------------
  // In-memory transport: a loading movie must never wait on the wire. Each boot
  // clip is fetched once into a blob mint and replayed from memory, so heavy asset
  // streaming during a load (authored-visuals, gpu-resources) can never starve
  // the decoder into `waiting`. The ordinary clip's mint usually already exists:
  // the entry markup starts fetching it at parse time and the controller ADOPTS
  // that promise rather than downloading the same bytes a second time. Until a
  // clip's copy lands the element holds the poster (owner, 2026-11-21: a slightly
  // slower load is the right price for a movie that never hitches); the wire is
  // only the mint-failure fallback, never a second, parallel transfer.
  const blobCache = new Map();
  /** Only the two boot clips wait on their copy; the original streams (see resolvedUrl). */
  const mintsBeforePlaying = source => !!source && (source === sources.normal || source === sources.quiet);
  function mintPending(source) {
    if (!mintsBeforePlaying(source)) return false;
    const entry = blobCache.get(source);
    return !!entry && !entry.url && !entry.failed;
  }
  function prefetch(source) {
    if (!source || blobCache.has(source)) return;
    const entry = { url: null, failed: false, abort: null };
    blobCache.set(source, entry);
    if (typeof host.URL?.createObjectURL !== 'function') {
      entry.failed = true; return;
    }
    const settle = (blob) => {
      entry.abort = null;
      if (disposed) { entry.failed = true; return; }
      if (!blob || !blob.size) {
        entry.failed = true;
        // The copy failed: a poster held for it now streams the clip from the wire,
        // which is the one download this clip gets.
        if (heldSource === source && selected === source && canRun() && !failed) selectSource(source);
        return;
      }
      // The entry markup may have already minted the ordinary clip onto an object URL
      // before this controller existed; own that URL instead of minting a second one.
      entry.url = (source === sources.normal && host.__SF_BOOT_MOVIE_MINT_URL__)
        || host.URL.createObjectURL(blob);
      // A poster waiting on this copy (or an unproven movie) takes it at once.
      adoptLandedMint();
    };
    // Parse-time handoff: the entry markup's fetch of the ordinary clip, started
    // before the module graph began downloading. Adopt it instead of re-fetching.
    const preflight = source === sources.normal ? host.__SF_BOOT_MOVIE_MINT__ : null;
    if (preflight && typeof preflight.then === 'function') {
      Promise.resolve(preflight).then(settle, () => settle(null));
      return;
    }
    if (typeof host.fetch !== 'function') {
      entry.failed = true; return;
    }
    try {
      const abort = typeof host.AbortController === 'function' ? new host.AbortController() : null;
      entry.abort = abort;
      const init = abort ? { priority: 'high', signal: abort.signal } : { priority: 'high' };
      Promise.resolve(host.fetch(source, init)).then(response => {
        if (!response || response.ok === false) throw new Error('http');
        return response.blob();
      }).then(settle, () => settle(null));
    } catch (_) { entry.failed = true; entry.abort = null; }
  }
  function resolvedUrl(source) {
    if (!source) return '';
    const cached = blobCache.get(source);
    if (cached?.url) return cached.url;
    // The entry markup's mint may have landed (and stashed its URL) before this
    // controller evaluated; adopting it synchronously avoids re-sourcing the
    // element onto the wire for the one tick the adopted promise needs to settle.
    if (source === sources.normal && host.__SF_BOOT_MOVIE_MINT_URL__) {
      if (cached) cached.url = host.__SF_BOOT_MOVIE_MINT_URL__;
      return host.__SF_BOOT_MOVIE_MINT_URL__;
    }
    // The authored ORIGINAL (tens of MB) is the real-media-error fallback only: it streams
    // by range requests and is never held whole in memory.
    if (source !== sources.original) prefetch(source);
    return source;
  }
  /** Whether the element's current stream is already this source — the minted
   *  blob or the plain path the parse-time markup streams. */
  function ownsElement(source) {
    if (!source) return false;
    if (assignedSource === source) return true;
    const current = String(video.currentSrc || video.src || '');
    return !!current && (current === source || current.endsWith('/' + source));
  }
  /** Swap to the minted in-memory URL while the element is paused — invisible,
   *  and the only moment a reload is free. Keeps the paused position via the
   *  ordinary resumeTime path so the swap is not a seek the player can see. */
  function upgradeTransport() {
    if (!selected || failed || !video.paused) return false;
    const minted = blobCache.get(selected)?.url;
    if (!minted || minted === assignedUrl) return false;
    selectSource(selected, { fresh: true });
    return true;
  }
  /** A copy that lands for the selected clip while it is unproven — in practice the
   *  poster held for it — sources the element at once. A proven, playing movie keeps
   *  its transport; its swap waits for the free paused window (upgradeTransport). */
  function adoptLandedMint() {
    if (disposed || failed || !wanted || !selected) return false;
    if (proofFrames >= 2) return false;
    const minted = blobCache.get(selected)?.url;
    if (!minted || minted === assignedUrl) return false;
    selectSource(selected, { fresh: true });
    return true;
  }
  // ---------------------------------------------------------------------------
  // Session entry point: a fresh loading session enters the ambient loop at a
  // different place every time — the movie is a loop, not a sequence, and the
  // first seconds were the only ones a player ever saw.
  function applyStartOffset() {
    if (typeof startOffset !== 'function' || failed) return;
    const duration = Number(video.duration);
    if (!Number.isFinite(duration) || duration <= 0) { pendingStartOffset = true; return; }
    const t = startOffset(duration, Number(video.currentTime) || 0);
    if (t == null || !Number.isFinite(Number(t))) return;
    const clamped = Math.min(Math.max(0, Number(t)), Math.max(0, duration - .5));
    try { if (Number(video.currentTime) !== clamped) video.currentTime = clamped; } catch (_) {}
  }
  function acceptFrame(mediaTime) {
    if (!canRun() || failed || video.readyState < 2 || !Number.isFinite(mediaTime)) return;
    if (lastFrame === null || mediaTime !== lastFrame) { lastFrame = mediaTime; proofFrames++; }
    if (proofFrames >= 2) {
      notify('video'); settle('two-presented-media-frames'); settlePlayback('video'); cancelProof();
    }
  }
  function armProof() {
    if (!canRun() || failed || frameHandle !== null || proofFrames >= 2) return;
    if (typeof video.requestVideoFrameCallback === 'function') {
      const owner = epoch;
      frameHandle = video.requestVideoFrameCallback((_now, metadata) => {
        frameHandle = null;
        if (disposed || owner !== epoch) return;
        acceptFrame(Number(metadata?.mediaTime));
        armProof();
      });
    }
  }
  function fail(reason) {
    if (disposed || failed) return;
    // An old package may lack the new bake. Try the ORIGINAL movie, not a second
    // renderer. Never substitute a flashier clip for the reduced-flash variant.
    if (!quiet && !fallbackUsed && sources.original && selected !== sources.original) {
      fallbackUsed = true; selectSource(sources.original); return;
    }
    failed = true; pause(); notify('fallback', reason); settle(reason); settlePlayback(reason);
    try { onFallback(reason); } catch {}
  }
  // ---------------------------------------------------------------------------
  // Refused autoplay. The clip is fine and every other clip would be refused the same
  // way, so this never reaches fail(): no original-movie download, no 2D fallback, and
  // `failed` stays clear so the next session (a launch tap is a gesture) plays it.
  function holdPoster(name) {
    if (disposed || failed) return;
    const reason = name === 'AbortError' ? 'play-interrupted' : 'autoplay-refused';
    autoplayRefused = true;
    pause(); notify('poster', reason); settle(reason); settlePlayback(reason);
    armGestureRetry();
  }
  function armGestureRetry() {
    if (gestureRetry || disposed || typeof host.addEventListener !== 'function') return;
    gestureRetry = () => {
      disarmGestureRetry();
      // Inside the player's own gesture the host grants playback: ask again now,
      // synchronously, before the activation expires. A refusal re-arms.
      if (!disposed && wanted) refresh();
    };
    for (const type of GESTURE_EVENTS) {
      try { host.addEventListener(type, gestureRetry, { capture: true, passive: true }); } catch {}
    }
  }
  function disarmGestureRetry() {
    if (!gestureRetry) return;
    const fn = gestureRetry; gestureRetry = null;
    for (const type of GESTURE_EVENTS) {
      try { host.removeEventListener?.(type, fn, { capture: true }); } catch {}
    }
  }
  /** A play() rejection that means "not now" — NotAllowedError (autoplay refused) or
   *  AbortError (the request was interrupted) — holds the poster. Anything else, such as
   *  NotSupportedError, is a real media failure. */
  function rejected(error, fallbackName) {
    const name = error?.name || fallbackName;
    if (name === 'NotAllowedError' || name === 'AbortError') holdPoster(name);
    else fail(name);
  }
  function play() {
    if (!canRun() || failed) return;
    // A poster held for its in-memory copy has no source of its own yet: a bare play()
    // would stream the markup's clip from the wire — a second download of the same bytes,
    // and the flashier clip for a reduced-flash player. selectSource() sources it.
    if (heldSource && heldSource === selected) return;
    armProof();
    if (pending || video.paused === false) return;
    pending = true;
    const owner = epoch;
    try {
      Promise.resolve(video.play()).then(() => {
        if (disposed || owner !== epoch) return;
        pending = false;
        autoplayRefused = false; disarmGestureRetry();
        if (!canRun()) pause(); // hide/reduced-motion won while play was pending
      }, error => {
        if (disposed || owner !== epoch || !canRun()) return;
        pending = false; rejected(error, 'play-rejected');
      });
    } catch (error) { pending = false; rejected(error, 'play-failed'); }
  }
  /** One transport per clip: while the clip's in-memory copy is on its way the element
   *  shows the authored poster and requests nothing. The copy landing (adoptLandedMint)
   *  or failing (prefetch's failure branch) sources it. */
  function holdForMint(source) {
    pause();
    selected = source; heldSource = source;
    resumeTime = 0; lastFrame = null; proofFrames = 0;
    // A paused element must not keep buffering an older wire stream behind the poster.
    try { video.preload = 'none'; } catch {}
    notify('poster', 'mint-pending');
  }
  function selectSource(source, { fresh = false } = {}) {
    const url = resolvedUrl(source);
    // The parse-time markup plays the wire only when its own mint already failed (the
    // adopted promise settles a tick after start()): that stream is this clip's one
    // download, so it is adopted below rather than paused for a copy that will not come.
    const wireLive = video.paused === false && !video.error && ownsElement(source);
    if (url === source && mintPending(source) && !wireLive) { holdForMint(source); return; }
    heldSource = '';
    const previous = Number(video.currentTime) || 0;
    // The parse-time kick — or its own mint handoff — may already be presenting this clip.
    // Re-selecting the SAME movie must not reload or pause it: a restart re-buffered a clip
    // that was already playing and cost the intro its first visible seconds. An element
    // already playing the RESOLVED url (the markup's minted copy) is that same movie, and a
    // RESIDENT MINT outranks adopting a wire stream. `fresh` opts out entirely — the paused
    // transport upgrade re-sources on purpose.
    const current = String(video.currentSrc || video.src || '');
    const adoptStream = !fresh && !video.error
      && (current === url || (!blobCache.get(source)?.url && ownsElement(source)));
    if (!adoptStream) pause();
    selected = source;
    resumeTime = adoptStream ? 0 : previous;
    lastFrame = null; proofFrames = 0;
    video.preload = 'auto'; video.muted = true; video.loop = true;
    video.playsInline = true;
    if (adoptStream) {
      // No probing state here: the drift keyframe would pop an already-playing picture. The
      // first presented frames complete the proof and set the live state directly.
      // An element already presenting the resolved copy owns it: the adopted parse-time
      // promise settling a tick after start() is that same copy, not a swap to make.
      if (current === url) { assignedSource = source; assignedUrl = url; }
    } else {
      // The only source switch/seek is a real asset or preference change. Neither
      // start(), progress reporting nor a new loading stage resets the movie.
      video.src = url;
      assignedSource = source; assignedUrl = url;
      notify('probing');
      try { video.load(); } catch (error) { fail(error?.name || 'load-failed'); return; }
    }
    // load() resets the rate to defaultPlaybackRate; without a load the pace must still be
    // (re)applied — the parse-time kick plays at the authored 1.0 rate until here.
    try { video.playbackRate = source === sources.original ? 1 : BOOT_PLAYBACK_RATE; } catch {}
    play();
  }
  function refresh() {
    if (disposed) return;
    if (!wanted) { pause(); upgradeTransport(); return; }
    // An invisible window releases the boot hold at once — nothing visible is
    // waiting on the movie, and the play request revives on return. The paused
    // element is also the free moment to leave the wire for the memory mint.
    if (hidden()) { pause(); upgradeTransport(); settlePlayback('hidden'); return; }
    if (motionReduced()) {
      pause(); notify('poster', 'reduced-motion'); settle('reduced-motion');
      settlePlayback('reduced-motion'); return;
    }
    const nextQuiet = !!flashReduced();
    if (quiet !== nextQuiet || !selected) {
      quiet = nextQuiet; failed = false; fallbackUsed = false;
      selectSource(quiet ? sources.quiet : sources.normal);
    } else if (!failed) {
      if (status === 'skipped') notify('probing', 'session-restart');
      // A held poster re-runs its selection: the copy if it landed, the wire if it failed,
      // the poster while it is still on its way. Between sessions the paused element moves
      // onto its minted memory copy; within a session nothing re-sources the movie.
      if (heldSource && heldSource === selected) selectSource(selected);
      else if (!video.paused || !upgradeTransport()) play();
    }
  }
  const listen = (event, fn) => { video.addEventListener(event, fn); listeners.push([event, fn]); };
  listen('loadedmetadata', () => {
    if (disposed || failed) return;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      if (resumeTime > 0) {
        try { video.currentTime = Math.min(resumeTime, Math.max(0, video.duration - .1)); } catch {}
        pendingStartOffset = false;
      } else if (pendingStartOffset) {
        // First load with unknown duration: the session's entry offset waited for metadata.
        applyStartOffset();
      }
    }
    pendingStartOffset = false;
    resumeTime = 0;
  });
  listen('playing', () => { if (canRun() && !failed) armProof(); });
  // On older hosts, advancing media time + decoded data is the fallback proof.
  listen('timeupdate', () => {
    if (typeof video.requestVideoFrameCallback !== 'function') acceptFrame(Number(video.currentTime));
  });
  // A wire stall rides out on the native element: the wire only carries a clip whose
  // in-memory copy already failed (or the original), so there is no mint to race it.
  listen('waiting', () => {
    if (!canRun() || failed) return;
    proofFrames = 0; lastFrame = null; notify('buffering'); armProof();
  });
  listen('error', () => fail('media-error'));
  video.poster = sources.poster;
  // Only the clip this player will see starts its in-memory copy now, not inside the first
  // launch click. A reduced-motion player stays on the poster and downloads no movie; if
  // motion is granted later, selectSource() starts the copy on demand.
  if (!motionReduced()) prefetch(flashReduced() ? sources.quiet : sources.normal);
  const ctl = {
    ready,
    playbackReady,
    start(options = {}) {
      if (disposed) return ready;
      if (wanted) return ready; // idempotence is the central playback invariant
      wanted = true;
      if (!readySettled && deadline === null) deadline = host.setTimeout(() => {
        deadline = null;
        if (disposed) return;
        notify('poster', 'startup-media-deadline'); settle('startup-media-deadline');
        // Keep the native play request alive. Slow networking must not permanently
        // strand a good movie, and decoration must not block the game indefinitely.
      }, Math.max(0, timeoutMs));
      // The boot hold: a real playback proof releases it, the poster deadline above
      // does not. Generously bounded so a slow host still boots.
      if (!playbackSettled && playbackDeadline === null) playbackDeadline = host.setTimeout(() => {
        playbackDeadline = null;
        if (disposed) return;
        settlePlayback('playback-hold-deadline');
      }, Math.max(0, holdMs));
      // Preserve the parse-time stream during the first handoff. Seeking before
      // its opening frames arrive can turn an ordinary preload into a range
      // request and park the visible movie while the decoder re-buffers.
      // A resume (a launch veil over the retained player) keeps the paused frame:
      // the film continues where the cold boot left it instead of cutting.
      if (!options.resume && (selected || !ownsElement(sources.normal))) applyStartOffset();
      refresh(); return ready;
    },
    stop() { wanted = false; disarmGestureRetry(); pause(); upgradeTransport(); },
    // Player dismissal: the film must be skippable on any key from its first
    // frame. Same teardown as stop(), plus a state publish so the shell drops
    // the video layer instead of holding a paused frame on screen.
    skip() {
      if (disposed || failed) return;
      wanted = false;
      disarmGestureRetry();
      pause();
      notify('skipped', 'player-skip');
      settle('skipped'); settlePlayback('skipped');
    },
    refresh,
    inspect() { return { status, source: selected, wanted, disposed, failed, pending, playbackSettled,
      proofFrames, autoplayRefused, awaitingMint: !!heldSource,
      currentTime: Number(video.currentTime) || 0, paused: video.paused,
      decodedFrames: video.getVideoPlaybackQuality?.().totalVideoFrames ?? null }; },
    destroy() {
      if (disposed) return;
      wanted = false; disarmGestureRetry(); pause(); disposed = true;
      if (deadline !== null) host.clearTimeout(deadline);
      deadline = null;
      for (const entry of blobCache.values()) {
        // A copy still downloading is dropped, not left running on the player's link.
        if (entry.abort) { try { entry.abort.abort(); } catch {} entry.abort = null; }
        if (entry.url) { try { host.URL?.revokeObjectURL?.(entry.url); } catch {} }
      }
      blobCache.clear();
      settlePlayback('destroyed');
      for (const [event, fn] of listeners) video.removeEventListener(event, fn);
      status = 'destroyed'; settle('destroyed');
    },
  };
  return ctl;
}
