import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBootMediaPlayback, BOOT_MEDIA } from '../src/ui/bootMediaPlayback.js';

class Video extends EventTarget {
  constructor() {
    super(); this.paused = true; this.readyState = 4; this.duration = 17.5;
    this.time = 0; this.seeks = []; this.plays = 0; this.loads = 0; this.frames = new Map(); this.next = 0;
  }
  get currentTime() { return this.time; }
  set currentTime(value) { this.time = value; this.seeks.push(value); }
  load() { this.loads++; this.paused = true; }
  // A refused play() leaves the element paused and rejects with the host's DOMException.
  play() {
    this.plays++;
    if (this.refuse) return Promise.reject(new DOMException('play refused', this.refuse));
    this.paused = false; return this.playResult || Promise.resolve();
  }
  pause() { this.paused = true; }
  requestVideoFrameCallback(fn) { const id = ++this.next; this.frames.set(id, fn); return id; }
  cancelVideoFrameCallback(id) { this.frames.delete(id); }
  present(time) {
    this.time = time;
    const frames = [...this.frames.values()]; this.frames.clear();
    for (const fn of frames) fn(0, { mediaTime: time });
  }
  event(type) { this.dispatchEvent(new Event(type)); }
}
function fixture(options = {}, hostExtras = {}, video = new Video()) {
  const timers = new Map(), states = []; let serial = 0, fallbacks = 0;
  // The host is an event target like a window: the gesture retry listens on it.
  const host = Object.assign(new EventTarget(), { setTimeout(fn) { const id = ++serial; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); } }, hostExtras);
  const ctl = createBootMediaPlayback({ video, host, onState: s => states.push(s),
    onFallback: () => fallbacks++, ...options });
  return { video, ctl, host, states, timers, fallbacks: () => fallbacks,
    deadline(count = Infinity) { const pending = [...timers.entries()].slice(0, count);
      for (const [id, fn] of pending) timers.delete(id);
      for (const [, fn] of pending) fn(); } };
}
const microtasks = async () => { await Promise.resolve(); await Promise.resolve(); };
/** Enough turns for a fetch -> blob -> mint chain (or a rejected play) to settle. */
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

test('readiness requires two distinct presented media frames, not play fulfillment', async () => {
  const f = fixture(); let settled = false;
  f.ctl.ready.then(() => { settled = true; }); f.ctl.start(); await microtasks();
  assert.equal(settled, false);
  f.video.present(1); f.video.present(1); await microtasks(); assert.equal(settled, false);
  f.video.present(1.042); const result = await f.ctl.ready;
  assert.equal(result.proofFrames, 2); assert.equal(result.status, 'video');
  assert.equal(f.video.frames.size, 0, 'native video needs no per-frame JS once proof is complete');
  assert.equal(f.timers.size, 0); f.ctl.destroy();
});
test('hundreds of starts never seek, reload, or restart a playing cinematic', async () => {
  const f = fixture(); f.ctl.start(); await microtasks();
  f.video.present(6); f.video.present(6.1);
  for (let i = 0; i < 300; i++) f.ctl.start();
  assert.equal(f.video.loads, 1); assert.equal(f.video.plays, 1);
  assert.deepEqual(f.video.seeks, []); assert.equal(f.video.currentTime, 6.1); f.ctl.destroy();
});
test('a mint-failure wire fallback is adopted without reloading or seeking', async () => {
  for (const readyState of [0, 4]) {
    const f = fixture({ startOffset: () => 9.25 });
    f.video.currentSrc = `http://localhost/${BOOT_MEDIA.normal}`;
    f.video.readyState = readyState;
    f.video.time = readyState ? 0.15 : 0;
    f.video.paused = false; // the entry fallback already called play(), which may still be pending
    f.ctl.start();
    f.video.duration = 17.5;
    f.video.event('loadedmetadata');
    assert.equal(f.video.loads, 0);
    assert.equal(f.video.plays, 0);
    assert.deepEqual(f.video.seeks, []);
    f.video.readyState = 4;
    f.video.present(0.2); f.video.present(0.24);
    assert.equal((await f.ctl.playbackReady).reason, 'video');
    f.ctl.destroy();
  }
});
test('stop and resume retain movie position and require no fresh download', async () => {
  const f = fixture(); f.ctl.start(); await microtasks(); f.video.present(7); f.video.present(7.1);
  f.ctl.stop(); assert.equal(f.video.paused, true); assert.equal(f.video.frames.size, 0);
  f.ctl.start(); await microtasks();
  assert.equal(f.video.plays, 2); assert.equal(f.video.loads, 1); assert.deepEqual(f.video.seeks, []);
  assert.equal(f.video.currentTime, 7.1); f.ctl.destroy();
});
test('startup deadline releases boot but late decoded frames recover the movie', async () => {
  const f = fixture(); f.ctl.start(); f.deadline();
  assert.equal((await f.ctl.ready).reason, 'startup-media-deadline');
  assert.equal(f.fallbacks(), 0, 'slow networking must not start a competing renderer');
  f.video.present(1); f.video.present(1.1); assert.equal(f.ctl.inspect().status, 'video'); f.ctl.destroy();
});
test('the boot hold outlives the poster deadline and releases on real playback', async () => {
  const f = fixture(); let held = true;
  f.ctl.playbackReady.then(() => { held = false; });
  f.ctl.start(); f.deadline(1); await microtasks();
  assert.equal((await f.ctl.ready).reason, 'startup-media-deadline');
  assert.equal(held, true, 'the idle poster deadline must not release the game import');
  f.video.present(1); f.video.present(1.05); await microtasks();
  assert.equal(held, false); assert.equal((await f.ctl.playbackReady).status, 'video');
  f.ctl.destroy();
});
test('a movie that never presents still releases boot on a bounded hold', async () => {
  const f = fixture({ holdMs: 4000 }); let reason = '';
  f.ctl.playbackReady.then(r => { reason = r.reason; });
  f.ctl.start(); f.deadline(1); await microtasks();
  assert.equal(reason, '');
  f.deadline(1); await microtasks();
  assert.equal(reason, 'playback-hold-deadline');
  assert.equal(f.fallbacks(), 0, 'a slow movie must not start a competing renderer');
  assert.equal(f.video.paused, false, 'the native play request stays alive past the hold');
  f.video.present(9); f.video.present(9.1);
  assert.equal(f.ctl.inspect().status, 'video'); f.ctl.destroy();
});
test('an invisible window releases the boot hold, and playback recovers on return', async () => {
  let hidden = false; const f = fixture({ hidden: () => hidden }); let reason = '';
  f.ctl.playbackReady.then(r => { reason = r.reason; });
  f.ctl.start(); await microtasks(); assert.equal(reason, '');
  hidden = true; f.ctl.refresh(); await microtasks();
  assert.equal(reason, 'hidden'); assert.equal(f.video.paused, true);
  hidden = false; f.ctl.refresh(); f.video.present(2); f.video.present(2.1);
  assert.equal(f.ctl.inspect().status, 'video'); f.ctl.destroy();
});
test('a real media failure releases the boot hold without waiting out the timer', async () => {
  const f = fixture(); let settled = false;
  f.ctl.playbackReady.then(() => { settled = true; });
  f.ctl.start(); f.video.event('error'); await microtasks();
  assert.equal(settled, false, 'the first error is a source retry, not a release');
  assert.equal(f.video.src, BOOT_MEDIA.original);
  f.video.event('error'); await microtasks();
  assert.equal(settled, true);
  f.ctl.destroy(); assert.equal(f.timers.size, 0);
});
test('error tries original movie once, then falls back exactly once', async () => {
  const f = fixture(); f.ctl.start(); f.video.event('error');
  assert.equal(f.video.src, BOOT_MEDIA.original); f.video.event('error'); f.video.event('error');
  assert.equal(f.fallbacks(), 1); assert.equal((await f.ctl.ready).status, 'fallback');
  f.ctl.start(); assert.equal(f.video.loads, 2); f.ctl.destroy();
});
test('reduced-flash variant never falls through to a flashier movie', async () => {
  const f = fixture({ flashReduced: () => true }); f.ctl.start();
  assert.equal(f.video.src, BOOT_MEDIA.quiet); f.video.event('error');
  assert.equal(f.video.loads, 1); assert.equal(f.fallbacks(), 1); f.ctl.destroy();
});
test('reduced motion starts on a still without downloading or playing a movie', async () => {
  let reduced = true; const f = netFixture({ motionReduced: () => reduced }); f.ctl.start();
  assert.equal((await f.ctl.ready).reason, 'reduced-motion');
  assert.equal((await f.ctl.playbackReady).reason, 'reduced-motion');
  assert.equal(f.video.plays, 0); assert.equal(f.video.loads, 0);
  await flush();
  assert.deepEqual(f.fetched, [], 'a reduced-motion player downloads no movie at all');
  // Motion granted later: the clip's copy is fetched on demand and plays from memory.
  reduced = false; f.ctl.refresh();
  assert.deepEqual(f.fetched, [BOOT_MEDIA.normal]);
  f.land(BOOT_MEDIA.normal); await flush();
  assert.equal(f.video.src, 'blob:mint-1');
  f.video.present(1); f.video.present(1.1);
  assert.equal(f.ctl.inspect().status, 'video'); f.ctl.destroy();
});
test('motion preference changes pause and resume without rewinding or stale poster state', async () => {
  let reduced = false; const f = fixture({ motionReduced: () => reduced }); f.ctl.start(); await microtasks();
  f.video.present(2); f.video.present(2.1);
  reduced = true; f.ctl.refresh(); assert.equal(f.video.paused, true);
  reduced = false; f.ctl.refresh(); await microtasks(); f.video.present(2.2); f.video.present(2.3);
  assert.equal(f.ctl.inspect().status, 'video'); assert.deepEqual(f.video.seeks, []); f.ctl.destroy();
});
test('a real variant switch preserves media position, ordinary refreshes do not seek', async () => {
  let quiet = false; const f = fixture({ flashReduced: () => quiet }); f.ctl.start(); await microtasks();
  f.video.present(5); f.video.present(5.1); quiet = true; f.ctl.refresh();
  assert.equal(f.video.src, BOOT_MEDIA.quiet); f.video.event('loadedmetadata');
  assert.deepEqual(f.video.seeks, [5.1]);
  for (let i = 0; i < 100; i++) f.ctl.refresh();
  assert.deepEqual(f.video.seeks, [5.1]); f.ctl.destroy();
});
test('late play rejection after stop cannot revive or destroy a hidden surface', async () => {
  const f = fixture(); let reject;
  f.video.playResult = new Promise((_r, fail) => { reject = fail; }); f.ctl.start(); f.ctl.stop();
  reject(new Error('aborted by pause')); await microtasks();
  assert.equal(f.video.paused, true); assert.equal(f.fallbacks(), 0); assert.equal(f.video.loads, 1); f.ctl.destroy();
});
test('visibility hold pauses decoding; visibility return resumes the same position', async () => {
  let hidden = false; const f = fixture({ hidden: () => hidden }); f.ctl.start(); await microtasks();
  f.video.present(4); f.video.present(4.1); hidden = true; f.ctl.refresh();
  assert.equal(f.video.paused, true); hidden = false; f.ctl.refresh();
  assert.equal(f.video.paused, false); assert.equal(f.video.currentTime, 4.1); f.ctl.destroy();
});
test('real buffering has a recovery path without reload or seeking', async () => {
  const f = fixture(); f.ctl.start(); f.video.present(3); f.video.present(3.1);
  f.video.event('waiting'); assert.equal(f.ctl.inspect().status, 'buffering');
  f.video.present(3.2); f.video.present(3.3); assert.equal(f.ctl.inspect().status, 'video');
  assert.equal(f.video.loads, 1); assert.deepEqual(f.video.seeks, []); f.ctl.destroy();
});
test('old hosts prove advancing decoded time without requestVideoFrameCallback', async () => {
  const f = fixture(); f.video.requestVideoFrameCallback = undefined; f.ctl.start();
  f.video.time = 1; f.video.event('timeupdate'); f.video.time = 1.1; f.video.event('timeupdate');
  assert.equal((await f.ctl.ready).status, 'video'); f.ctl.destroy();
});
test('destroy cancels proof, listeners and deadline, and settles a pending caller', async () => {
  const f = fixture(); f.ctl.start(); const pending = [...f.video.frames.values()]; f.ctl.destroy();
  assert.equal((await f.ctl.ready).status, 'destroyed'); assert.equal(f.timers.size, 0);
  assert.equal(f.video.frames.size, 0); f.video.event('error');
  for (const fn of pending) fn(0, { mediaTime: 1 });
  assert.equal(f.fallbacks(), 0); assert.equal(f.ctl.inspect().status, 'destroyed');
});

test('each fresh session enters the movie at the supplied offset, never the same frame', async () => {
  const f = fixture({ startOffset: () => 9.25 });
  f.ctl.start(); await microtasks();
  assert.deepEqual(f.video.seeks, [9.25]);
  f.video.present(9.3); f.video.present(9.4);
  f.ctl.stop(); f.video.seeks.length = 0;
  f.ctl.start(); await microtasks();
  assert.deepEqual(f.video.seeks, [9.25], 'a new session re-enters at its own offset');
  f.ctl.destroy();
});
test('start offsets clamp inside the movie and receive the parked position', async () => {
  const seen = []; const f = fixture({ startOffset: (duration, position) => {
    seen.push([duration, position]); return 999; } });
  f.video.time = 4.2; f.ctl.start(); await microtasks();
  assert.deepEqual(f.video.seeks, [17], 'an offset past the tail clamps to the last half-second');
  assert.deepEqual(seen[0], [17.5, 4.2]); f.ctl.destroy();
});
test('an offset supplied before metadata still lands once the first load knows duration', async () => {
  const f = fixture({ startOffset: () => 6.5 });
  f.video.duration = NaN; f.ctl.start(); await microtasks();
  assert.deepEqual(f.video.seeks, [], 'no blind seek before the duration exists');
  f.video.duration = 17.5; f.video.event('loadedmetadata');
  assert.deepEqual(f.video.seeks, [6.5]); f.ctl.destroy();
});
test('an explicit resume position outranks a pending session offset', async () => {
  let quiet = false; const f = fixture({ startOffset: () => 6.5, flashReduced: () => quiet });
  f.video.duration = NaN; f.ctl.start(); await microtasks();
  f.video.present(5); f.video.present(5.1); quiet = true; f.video.duration = 17.5;
  f.ctl.refresh();
  assert.equal(f.video.src, BOOT_MEDIA.quiet); f.video.event('loadedmetadata');
  assert.deepEqual(f.video.seeks, [5.1], 'variant switch preserves position; the offset yields');
  f.ctl.destroy();
});

// ---------------------------------------------------------------------------
// In-memory transport, one download per clip: while a boot clip's in-memory copy is on
// its way the element holds the authored poster and requests nothing, so a phone link
// never carries the element's stream and the copy of the same file side by side. The
// wire is only the copy-failure fallback; the authored original always streams.
function netFixture(options = {}, { preflight, abortable = false, video } = {}) {
  const fetched = [], aborted = [], revoked = [], grants = new Map(); let mints = 0;
  const fetch = (url, init) => {
    fetched.push(url);
    return new Promise((resolve, reject) => {
      grants.set(url, { resolve, reject });
      init?.signal?.addEventListener?.('abort', () => {
        aborted.push(url); reject(new DOMException('aborted', 'AbortError'));
      });
    });
  };
  const extras = { fetch,
    URL: { createObjectURL: () => `blob:mint-${++mints}`, revokeObjectURL(u) { revoked.push(u); } } };
  if (abortable) extras.AbortController = AbortController;
  if (preflight) extras.__SF_BOOT_MOVIE_MINT__ = preflight;
  const f = fixture(options, extras, video);
  return { ...f, fetched, aborted, revoked, mints: () => mints,
    land(url) { grants.get(url).resolve({ ok: true, blob: () => Promise.resolve({ size: 8 }) }); },
    drop(url) { grants.get(url).reject(new Error('offline')); } };
}
test('while the in-memory copy is on its way the element holds the poster and streams nothing', async () => {
  const f = netFixture(); f.ctl.start(); await flush();
  assert.deepEqual(f.fetched, [BOOT_MEDIA.normal], 'one download of the clip, started at once');
  assert.equal(f.video.src, undefined, 'the element is not pointed at the wire beside the copy');
  assert.equal(f.video.plays, 0); assert.equal(f.video.loads, 0);
  assert.equal(f.video.preload, 'none', 'a held element buffers nothing');
  assert.equal(f.ctl.inspect().status, 'poster'); assert.equal(f.ctl.inspect().awaitingMint, true);
  for (let i = 0; i < 20; i++) f.ctl.refresh(); // class and visibility churn
  assert.equal(f.video.plays, 0, 'no refresh plays an unsourced element onto the wire');
  assert.equal(f.video.loads, 0);
  f.land(BOOT_MEDIA.normal); await flush();
  assert.equal(f.video.src, 'blob:mint-1', 'the copy is sourced the moment it lands');
  assert.equal(f.video.loads, 1); assert.equal(f.video.plays, 1);
  assert.deepEqual(f.fetched, [BOOT_MEDIA.normal], 'still exactly one download');
  f.video.present(0.1); f.video.present(0.15);
  assert.equal((await f.ctl.playbackReady).reason, 'video'); f.ctl.destroy();
});
test('a copy that fails streams the clip from the wire exactly once', async () => {
  const f = netFixture(); f.ctl.start(); await flush();
  f.drop(BOOT_MEDIA.normal); await flush();
  assert.equal(f.video.src, BOOT_MEDIA.normal, 'the wire is the copy-failure fallback');
  assert.equal(f.video.loads, 1); assert.equal(f.video.plays, 1);
  assert.deepEqual(f.fetched, [BOOT_MEDIA.normal]);
  f.video.present(1); f.video.present(1.1);
  assert.equal(f.ctl.inspect().status, 'video'); assert.equal(f.ctl.inspect().awaitingMint, false);
  f.ctl.destroy();
});
test('a copy that fails while the window is hidden streams only once the player can see it', async () => {
  let hidden = false; const f = netFixture({ hidden: () => hidden }); f.ctl.start(); await flush();
  hidden = true; f.ctl.refresh();
  f.drop(BOOT_MEDIA.normal); await flush();
  assert.equal(f.video.loads, 0, 'nothing buffers behind an invisible window');
  hidden = false; f.ctl.refresh();
  assert.equal(f.video.src, BOOT_MEDIA.normal); assert.equal(f.video.plays, 1); f.ctl.destroy();
});
test('a film skipped before its copy lands plays the copy next session, never the wire', async () => {
  const f = netFixture(); f.ctl.start(); await flush();
  f.ctl.skip();
  f.land(BOOT_MEDIA.normal); await flush();
  assert.equal(f.video.plays, 0, 'a dismissed film does not start when its copy lands');
  f.ctl.start(); await flush();
  assert.equal(f.video.src, 'blob:mint-1'); assert.equal(f.video.plays, 1);
  assert.deepEqual(f.fetched, [BOOT_MEDIA.normal]); f.ctl.destroy();
});
test('a variant switch waits on its own copy, never the wire, and resumes the parked frame', async () => {
  let quiet = false; const f = netFixture({ flashReduced: () => quiet });
  f.ctl.start(); f.land(BOOT_MEDIA.normal); await flush();
  f.video.present(5); f.video.present(5.1);
  quiet = true; f.ctl.refresh();
  assert.deepEqual(f.fetched, [BOOT_MEDIA.normal, BOOT_MEDIA.quiet]);
  assert.equal(f.video.paused, true, 'the flashier clip stops at once');
  assert.equal(f.video.src, 'blob:mint-1', 'the quiet clip is not streamed beside its copy');
  const plays = f.video.plays;
  for (let i = 0; i < 10; i++) f.ctl.refresh();
  assert.equal(f.video.plays, plays, 'a held variant never replays the normal clip');
  f.land(BOOT_MEDIA.quiet); await flush();
  assert.equal(f.video.src, 'blob:mint-2'); f.video.event('loadedmetadata');
  assert.deepEqual(f.video.seeks, [5.1], 'the swap resumes the parked frame, not a restart');
  f.ctl.destroy();
});
test('a playing movie is never re-sourced by a refresh; the swap waits for the paused window', async () => {
  const f = netFixture(); f.ctl.start(); f.land(BOOT_MEDIA.normal); await flush();
  f.video.present(4); f.video.present(4.1);
  for (let i = 0; i < 50; i++) f.ctl.refresh();
  assert.equal(f.video.loads, 1); assert.equal(f.video.plays, 1); assert.deepEqual(f.video.seeks, []);
  f.ctl.destroy();
});
test('destroy revokes minted memory', async () => {
  const f = netFixture();
  f.ctl.start(); f.land(BOOT_MEDIA.normal); await flush();
  f.ctl.destroy();
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.revoked, ['blob:mint-1']);
});
test('destroy aborts a copy still downloading instead of leaving it on the link', async () => {
  const f = netFixture({}, { abortable: true });
  f.ctl.start(); await flush();
  f.ctl.destroy(); await flush();
  assert.deepEqual(f.aborted, [BOOT_MEDIA.normal]);
  assert.equal(f.mints(), 0, 'nothing is minted after destroy');
});

// ---------------------------------------------------------------------------
// Only the clip this player will see is downloaded.
test('only the clip the player will see is fetched, and a reduced-motion player fetches none', async () => {
  const plain = netFixture();
  const quiet = netFixture({ flashReduced: () => true });
  const still = netFixture({ motionReduced: () => true });
  await flush();
  assert.deepEqual(plain.fetched, [BOOT_MEDIA.normal]);
  assert.deepEqual(quiet.fetched, [BOOT_MEDIA.quiet], 'a reduced-flash player never downloads the normal clip');
  assert.deepEqual(still.fetched, [], 'a reduced-motion player downloads no movie');
  for (const f of [plain, quiet, still]) f.ctl.destroy();
});
test('a real media error streams the original and never downloads it whole', async () => {
  const f = netFixture(); f.ctl.start(); f.land(BOOT_MEDIA.normal); await flush();
  f.video.event('error');
  assert.equal(f.video.src, BOOT_MEDIA.original, 'the original is the media-error fallback');
  await flush();
  assert.deepEqual(f.fetched, [BOOT_MEDIA.normal], 'the original streams by range requests, never as a blob');
  assert.equal(f.video.plays, 2, 'the original plays at once, without waiting on a download');
  f.video.event('error');
  assert.equal(f.fallbacks(), 1); f.ctl.destroy();
});

// ---------------------------------------------------------------------------
// A refused autoplay (iOS Low Power Mode rejects even a muted inline play() with
// NotAllowedError) and an interrupted play (AbortError) are not broken files.
for (const name of ['NotAllowedError', 'AbortError']) {
  test(`a ${name} holds the poster, releases both gates, and never reaches the original or the 2D fallback`, async () => {
    const f = netFixture(); f.video.refuse = name;
    f.ctl.start(); f.land(BOOT_MEDIA.normal); await flush();
    const reason = name === 'NotAllowedError' ? 'autoplay-refused' : 'play-interrupted';
    const ready = await f.ctl.ready, playback = await f.ctl.playbackReady;
    assert.equal(ready.status, 'poster'); assert.equal(ready.reason, reason);
    assert.equal(playback.status, 'poster'); assert.equal(playback.reason, reason);
    assert.equal(f.timers.size, 0, 'both boot deadlines are cleared: the gates are already open');
    assert.equal(f.video.src, 'blob:mint-1', 'the element keeps its clip');
    assert.deepEqual(f.fetched, [BOOT_MEDIA.normal], 'the original is never fetched');
    assert.equal(f.fallbacks(), 0, 'no 2D fallback renderer');
    assert.equal(f.ctl.inspect().failed, false, 'a refusal never latches as a media failure');
    assert.equal(f.ctl.inspect().autoplayRefused, true);
    // The next loading session asks again (a launch tap is a user gesture).
    f.ctl.stop(); f.video.refuse = null; const plays = f.video.plays;
    f.ctl.start();
    assert.equal(f.video.plays, plays + 1); assert.equal(f.video.paused, false);
    f.video.present(2); f.video.present(2.1); await flush();
    assert.equal(f.ctl.inspect().status, 'video'); assert.equal(f.ctl.inspect().autoplayRefused, false);
    f.ctl.destroy();
  });
}
test('a refusal on the wire stays on the poster too: no original, no fallback', async () => {
  const f = fixture(); f.video.refuse = 'NotAllowedError';
  f.ctl.start(); await flush();
  assert.equal(f.video.src, BOOT_MEDIA.normal); assert.equal(f.video.loads, 1);
  assert.equal(f.fallbacks(), 0); assert.equal((await f.ctl.playbackReady).reason, 'autoplay-refused');
  f.ctl.refresh(); await flush(); // a refresh may ask again; the answer is still the poster
  assert.equal(f.video.src, BOOT_MEDIA.normal); assert.equal(f.fallbacks(), 0); f.ctl.destroy();
});
test('the player\'s next tap or key starts a refused clip from inside the gesture', async () => {
  const f = netFixture(); f.video.refuse = 'NotAllowedError';
  f.ctl.start(); f.land(BOOT_MEDIA.normal); await flush();
  const plays = f.video.plays;
  f.video.refuse = null; // inside a gesture the host grants playback
  f.host.dispatchEvent(new Event('pointerup'));
  assert.equal(f.video.plays, plays + 1, 'play() is asked synchronously inside the gesture');
  assert.equal(f.video.paused, false);
  f.video.present(3); f.video.present(3.1); await flush();
  assert.equal(f.ctl.inspect().status, 'video');
  f.host.dispatchEvent(new Event('click')); f.host.dispatchEvent(new Event('keydown'));
  assert.equal(f.video.plays, plays + 1, 'the retry listeners are gone once the clip plays');
  f.ctl.destroy();
});
test('a gesture that is still refused re-arms; stop, skip and destroy drop the listeners', async () => {
  const f = netFixture(); f.video.refuse = 'NotAllowedError';
  f.ctl.start(); f.land(BOOT_MEDIA.normal); await flush();
  let plays = f.video.plays;
  f.host.dispatchEvent(new Event('touchend')); await flush();
  assert.equal(f.video.plays, ++plays); assert.equal(f.ctl.inspect().status, 'poster');
  f.host.dispatchEvent(new Event('keydown')); await flush();
  assert.equal(f.video.plays, ++plays, 'a refusal inside a gesture re-arms the retry');
  f.ctl.skip(); // the boot film's dismissal: the tap that skips must not restart it
  f.host.dispatchEvent(new Event('pointerup')); await flush();
  assert.equal(f.video.plays, plays);
  f.ctl.start(); await flush(); plays = f.video.plays;
  f.ctl.stop();
  f.host.dispatchEvent(new Event('pointerup')); await flush();
  assert.equal(f.video.plays, plays, 'stop removes the retry');
  f.ctl.start(); await flush(); plays = f.video.plays;
  f.ctl.destroy();
  f.host.dispatchEvent(new Event('click')); await flush();
  assert.equal(f.video.plays, plays, 'destroy removes the retry');
});

// ---------------------------------------------------------------------------
// Parse-time mint handoff: the entry markup starts fetching the ordinary clip
// before the module graph exists; the controller adopts that promise and the
// first session plays from memory, never from the boot-contended wire.
function parseMintFixture() {
  const video = new Video(), timers = new Map(), revoked = []; let serial = 0, mints = 0, fetches = 0;
  let grant; const preflight = new Promise((resolve) => { grant = resolve; });
  const host = { setTimeout(fn) { const id = ++serial; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
    fetch: () => { fetches++; return Promise.reject(new Error('must not re-fetch')); },
    URL: { createObjectURL: () => `blob:parse-${++mints}`, revokeObjectURL(u) { revoked.push(u); } },
    __SF_BOOT_MOVIE_MINT__: preflight };
  const ctl = createBootMediaPlayback({ video, host });
  return { video, ctl, timers, revoked, grant, fetches: () => fetches,
    mint() { grant({ size: 8 }); } };
}
test('the parse-time copy is the only download: the element never streams beside it', async () => {
  const f = parseMintFixture();
  // The markup's <source> child names the clip (preload="none"): resource selection set currentSrc.
  f.video.currentSrc = `http://localhost/${BOOT_MEDIA.normal}`; f.video.preload = 'none';
  f.ctl.start(); await flush();
  assert.equal(f.video.plays, 0, 'no play() would stream the <source> from the wire');
  assert.equal(f.video.loads, 0); assert.equal(f.video.preload, 'none');
  assert.equal(f.ctl.inspect().status, 'poster');
  f.mint(); await flush();
  assert.equal(f.video.src, 'blob:parse-1'); assert.equal(f.video.plays, 1);
  assert.equal(f.fetches(), 0, 'the adopted promise is the only download'); f.ctl.destroy();
});
test('a parse-time copy that fails streams through the markup\'s own <source>, once', async () => {
  // The shipped element: the <source> child set currentSrc, preload="none", nothing loaded.
  let failCopy; const preflight = new Promise((_r, reject) => { failCopy = reject; });
  const f = netFixture({}, { preflight });
  f.video.currentSrc = `http://localhost/${BOOT_MEDIA.normal}`; f.video.preload = 'none';
  f.ctl.start(); await flush();
  assert.equal(f.video.plays, 0); assert.equal(f.ctl.inspect().status, 'poster');
  failCopy(new Error('offline')); await flush();
  assert.equal(f.video.loads, 0, 'the <source> already names the clip: no reload');
  assert.equal(f.video.src, undefined); assert.equal(f.video.plays, 1);
  assert.equal(f.video.preload, 'auto', 'only now does the element stream the clip');
  assert.deepEqual(f.fetched, [], 'the failed parse-time copy is not fetched again'); f.ctl.destroy();
});
test('a parse-time copy already on screen is not reloaded when its promise settles after start()', async () => {
  // Desktop: the markup's copy landed, it stashed the URL and is presenting it; the adopted
  // promise settles a tick after start().
  const f = netFixture({}, { preflight: Promise.resolve({ size: 8 }) });
  f.host.__SF_BOOT_MOVIE_MINT_URL__ = 'blob:parse-1';
  f.video.currentSrc = f.video.src = 'blob:parse-1'; f.video.paused = false; f.video.time = 2;
  f.ctl.start(); await flush();
  assert.equal(f.video.loads, 0, 'the playing copy is not reloaded under the player');
  assert.equal(f.video.plays, 0); assert.deepEqual(f.video.seeks, []);
  assert.deepEqual(f.fetched, []); assert.equal(f.mints(), 0, 'the stashed URL is owned, not minted twice');
  f.video.present(2.1); f.video.present(2.15);
  assert.equal(f.ctl.inspect().status, 'video'); f.ctl.destroy();
});
test('a parse-time copy that already failed keeps the markup\'s wire stream without a reload', async () => {
  // The markup's mint resolved empty and it kicked the wire; the controller's adopted promise
  // settles a tick after start(), so the copy still looks pending when start() runs.
  const f = netFixture({}, { preflight: Promise.resolve(null) });
  f.video.currentSrc = `http://localhost/${BOOT_MEDIA.normal}`; f.video.paused = false;
  f.ctl.start(); await flush();
  assert.equal(f.video.loads, 0); assert.equal(f.video.plays, 0); assert.equal(f.video.src, undefined);
  assert.deepEqual(f.fetched, [], 'the failed parse-time copy is not fetched again');
  f.video.present(0.2); f.video.present(0.24);
  assert.equal((await f.ctl.playbackReady).reason, 'video'); f.ctl.destroy();
});
test('a parse-time mint is adopted, never re-fetched, and outranks the wire stream', async () => {
  const f = parseMintFixture();
  f.video.currentSrc = `http://localhost/${BOOT_MEDIA.normal}`;
  f.video.time = 4.2; f.video.paused = false; // the parse-time kick is already playing the wire
  f.mint(); await microtasks(); await microtasks(); // the mint lands before the controller starts
  f.ctl.start(); await microtasks();
  assert.equal(f.video.src, 'blob:parse-1', 'a resident mint outranks adopting the wire stream');
  assert.equal(f.fetches(), 0, 'the adopted promise is the only download');
  assert.equal(f.video.loads, 1);
  f.video.event('loadedmetadata');
  assert.deepEqual(f.video.seeks, [4.2], 'the swap resumes the wire-parked frame, not a restart');
  assert.equal(f.video.paused, false); f.ctl.destroy();
});
test('the markup mint handoff is adopted without a reload or restart', async () => {
  const f = parseMintFixture();
  f.mint(); await microtasks(); await microtasks();
  // The inline entry script moved the element onto the mint before this controller existed.
  f.video.currentSrc = f.video.src = 'blob:parse-1';
  f.video.time = 3.5; f.video.paused = false;
  f.ctl.start(); await microtasks();
  assert.equal(f.video.loads, 0, 'an element already playing the mint is left alone');
  assert.equal(f.video.plays, 0);
  assert.deepEqual(f.video.seeks, []);
  f.video.present(3.6); f.video.present(3.7);
  assert.equal(f.ctl.inspect().status, 'video'); f.ctl.destroy();
});
test("a quiet variant mints its own URL and never adopts the normal clip's stash", async () => {
  const video = new Video(), timers = new Map(); let serial = 0; const revoked = [], fetched = [];
  const host = { setTimeout(fn) { const id = ++serial; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
    fetch: (url) => { fetched.push(url); return Promise.resolve({ ok: true, blob: () => Promise.resolve({ size: 5 }) }); },
    URL: { createObjectURL: () => 'blob:own-mint', revokeObjectURL(u) { revoked.push(u); } },
    // the entry markup minted the NORMAL clip before settings chose the quiet one
    __SF_BOOT_MOVIE_MINT_URL__: 'blob:normal-stash' };
  const ctl = createBootMediaPlayback({ video, host, flashReduced: () => true });
  ctl.start(); await flush();
  assert.notEqual(video.src, 'blob:normal-stash', 'the normal clip stash is never the quiet source');
  assert.notEqual(video.src, BOOT_MEDIA.normal, 'the normal clip itself is never selected');
  assert.deepEqual(fetched, [BOOT_MEDIA.quiet], 'only the quiet clip is downloaded');
  video.event('loadedmetadata');
  ctl.stop(); await microtasks();
  assert.equal(video.src, 'blob:own-mint', 'the transport is the quiet clip mint, not the normal stash');
  ctl.destroy();
});

// Owner ruling, 2026-11-21: a slightly slower load is the right price for a loading movie
// that never hitches. The entry markup therefore never streams the clip — it waits on the
// parse-time mint and plays from memory; the wire is only the mint-failure fallback.
test('the entry markup never wire-streams the boot movie', async () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const video = html.match(/<video id="boot-intro-video"[^>]*>/)?.[0] || '';
  assert.match(video, /preload="none"/, 'the element must not pre-stream the clip');
  assert.match(html, /data-boot-visual-state="poster"/, 'the veil starts in poster state for the mint wait');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1]).find((body) => body.includes('__SF_BOOT_MOVIE_MINT__')) || '';
  assert.match(inline, /__SF_BOOT_MOVIE_MINT__ = window\.fetch/, 'the parse-time mint fetch exists');
  assert.match(inline, /__SF_BOOT_MOVIE_MINT_URL__ = window\.URL\.createObjectURL/, 'playback sources the minted copy');
  assert.match(inline, /__SF_BOOT_MOVIE_CTL_ACTIVE__/, 'a late mint defers to the controller');
  // No unconditional wire kick: every play() in the inline script sits inside a mint branch.
  const plays = [...inline.matchAll(/video\.play\(\)/g)].length;
  const guarded = [...inline.matchAll(/if \(blob && window\.URL\)|No mint on this host/g)].length;
  assert.ok(plays > 0 && plays === guarded, 'every inline play is a mint or fallback branch, never a wire kick');
});
