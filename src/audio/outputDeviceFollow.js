// Board row 301 (AUDIO-DEVICE-FOLLOW): the mix follows an output-device change.
//
// A pilot plugs in headphones, a Bluetooth headset connects, the monitor's speakers go away. The
// browser fires `devicechange` on navigator.mediaDevices, and the AudioContext may stop rendering
// (suspended / interrupted) while the old sink is gone. Until now nothing owned that event.
//
// Two ways to get it wrong, both named by the row:
//  - a SILENT LAUNCH: resuming a context the pilot never unlocked. A device event is not a user
//    gesture; an autoplay-blocked context must stay blocked until the existing gesture handler runs.
//  - DOUBLED LOOPS: tearing the context down and building a new one re-creates every sustained
//    voice beside the ones the old context still holds. The context is never rebuilt here; it is
//    resumed, and the lifecycle owner (`_resumeAudioContext`) restarts the schedulers and frame
//    loop it already paused when the context stopped.

export const DEVICE_CHANGE_SETTLE_MS = 400;

/** A hidden page's mix is lifecycle-suspended; a held follow is replayed when it returns. */
function pageHidden(target) {
  if (!target) return false;
  if (target.hidden === true) return true;
  return target.visibilityState === 'hidden';
}

/**
 * What an output-device change asks of the audio context.
 * @returns {'none' | 'resume'}
 */
export function planDeviceChange({ ctxState, lifecycleSuspended, everRan, muted } = {}) {
  if (ctxState !== 'suspended' && ctxState !== 'interrupted') return 'none'; // running follows the default sink; closed/absent has nothing to resume
  if (lifecycleSuspended) return 'none'; // the lifecycle owner resumes when the page returns
  if (muted) return 'none';
  if (!everRan) return 'none'; // never unlocked: only a real gesture may start it
  return 'resume';
}

/**
 * Whether the existing context should retarget the OS default output.
 * `setSinkId('')` moves the same graph onto the new default device. It does not
 * build a second context, so sustained loops are not doubled. It is refused
 * until the pilot has already unlocked audio: opening a device is not a gesture.
 * @returns {'none' | 'rebind-default'}
 */
export function planSinkRebind({
  ctxState,
  lifecycleSuspended,
  everRan,
  muted,
  setSinkIdAvailable,
} = {}) {
  if (!setSinkIdAvailable) return 'none';
  if (lifecycleSuspended || muted || !everRan) return 'none';
  if (ctxState !== 'running' && ctxState !== 'suspended' && ctxState !== 'interrupted') return 'none';
  return 'rebind-default';
}

/**
 * Listen for output-device changes and call `onChange` once per burst: plugging a headset fires a
 * handful of events in quick succession, and the new device needs a moment to settle.
 *
 * A burst that settles while the page is hidden is attempted (the host may still act) but is kept
 * pending: the lifecycle owner usually has the mix suspended then, so that attempt is refused and
 * the pilot would return to the speaker they plugged the headset into (or to a sink that left with
 * the device). The held burst is replayed once when the page is present again, after the lifecycle
 * owner has had its moment to resume. Unbinding ends the follow for good — a timer task or listener
 * the host already queued cannot deliver into a torn-down runtime.
 * @returns {() => void} unbind
 */
export function bindOutputDeviceFollow({
  mediaDevices = (typeof navigator !== 'undefined' ? navigator.mediaDevices : null),
  onChange,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  settleMs = DEVICE_CHANGE_SETTLE_MS,
  visibilityTarget = (typeof document !== 'undefined' ? document : null),
} = {}) {
  if (!mediaDevices || typeof mediaDevices.addEventListener !== 'function' || typeof onChange !== 'function') {
    return () => {};
  }
  let timer = null;
  let timerGeneration = 0;
  let pending = false;
  let closed = false;

  const arm = () => {
    if (closed) return;
    if (timer !== null) clearTimer(timer);
    const generation = ++timerGeneration;
    timer = setTimer(() => {
      if (closed || generation !== timerGeneration) return;
      timer = null;
      // Deliver at settle as before: a host whose hidden flag is stale while the window is on
      // screen must not wait for a visibility edge that never comes. If the page really is away,
      // this attempt is refused by the lifecycle owner and the burst stays pending for the return.
      if (!pageHidden(visibilityTarget)) pending = false;
      try { onChange(); } catch (_) { /* a failed follow must never break the frame loop */ }
    }, settleMs);
  };
  const onDeviceChange = () => {
    if (closed) return;
    pending = true;
    arm();
  };
  const onVisibilityChange = () => {
    if (closed || !pending || pageHidden(visibilityTarget)) return;
    arm(); // present again: let the lifecycle owner resume, then follow the device chosen while away
  };

  mediaDevices.addEventListener('devicechange', onDeviceChange);
  if (visibilityTarget && typeof visibilityTarget.addEventListener === 'function') {
    visibilityTarget.addEventListener('visibilitychange', onVisibilityChange);
  }
  return () => {
    closed = true;
    pending = false;
    if (timer !== null) clearTimer(timer);
    timer = null;
    try { mediaDevices.removeEventListener('devicechange', onDeviceChange); } catch (_) { /* gone with the document */ }
    if (visibilityTarget && typeof visibilityTarget.removeEventListener === 'function') {
      try { visibilityTarget.removeEventListener('visibilitychange', onVisibilityChange); } catch (_) { /* gone with the document */ }
    }
  };
}
