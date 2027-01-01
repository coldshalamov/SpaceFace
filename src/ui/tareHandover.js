import { onUiFrame } from './uiFrameClock.js';

// The reticle chooses the hungry bell at construction. Onboarding reads
// the matching intent on the simulation lane, before game:started.
export function hourAddress(href) {
  const url = new URL(href);
  url.searchParams.set('opening', 'hour');
  url.searchParams.delete('beat');
  url.searchParams.delete('hands');
  return url.href;
}

export function launchHour({ handoff, gameReady }, ready, fail) {
  const { bus } = handoff;
  const off = [];
  function finish(callback) {
    if (!off.length) return;
    for (const remove of off.splice(0)) remove();
    callback();
  }
  off.push(bus.on('game:startFailed', () => finish(fail)));
  off.push(bus.on('ui:loadingHidden', ({ mode } = {}) => {
    if (mode === 'flight') finish(ready);
  }));
  gameReady.catch(() => finish(fail));
  bus.emit('game:new', { opening: 'hour', starter: 'starter_hitch', shipId: 'ship_kestrel' });
  return () => finish(() => {});
}

// Tare yields the frame host to the ordinary title runner. On a cold
// machine the departing shot remains steerable until Helios has painted.
export function crossSun({ cut, start, hud, title, fly, release, signal, controls }, win = window) {
  const { document, history, location, MutationObserver, MouseEvent, KeyboardEvent } = win;
  let departed = false, painted = false, closed = false;
  let off, removeFrame;
  const flare = document.createElement('div');
  flare.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;background:radial-gradient(circle at 76% 19%,#fff 10%,#fffef8 58%,#fff2d1);opacity:0';
  const veil = document.getElementById('boot-overlay');
  const errors = new MutationObserver(() => {
    if (veil.querySelector('.boot-error')) finish();
  });
  if (veil) errors.observe(veil, { childList: true, subtree: true });

  function finish() {
    if (closed) return;
    closed = true;
    errors.disconnect();
    off?.();
    removeFrame?.();
    hud.remove();
    release();
  }
  signal.addEventListener('abort', finish, { once: true });
  removeFrame = onUiFrame(now => {
    if (closed) return false;
    if (now-cut < 3000) return true;
    title.hidden = true;
    fly(now);
    // Give the last shot a moment in the clear even on a warm launch.
    if (painted && !departed && now-cut >= 3450) {
      departed = true;
      document.body.append(flare);
      const flash = flare.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 165, fill: 'forwards' });
      flash.onfinish = () => {
        if (closed) { flare.remove(); return; }
        const { x, y, keys } = controls();
        finish();
        // Restore continuous controls only. Never replay fire or a UI action.
        const canvas = document.getElementById('gl-canvas');
        if (canvas && document.hasFocus()) {
          canvas.dispatchEvent(new MouseEvent('mousemove', { clientX:x, clientY:y, bubbles:true }));
          for (const code of ['KeyW','KeyA','KeyS','KeyD']) {
            if (keys.has(code)) canvas.dispatchEvent(new KeyboardEvent('keydown', {
              code, key:code.slice(-1).toLowerCase(), bubbles:true, cancelable:true,
            }));
          }
        }
        flare.animate([{ opacity: 1 }, { opacity: 0 }], 215).onfinish = () => flare.remove();
      };
    }
    return true;
  });
  const href = hourAddress(location.href);
  history.replaceState(history.state, '', href);
  start().then(entry => {
    if (closed) return;
    if (!entry || entry.handoff.workerRestart?.pending) return finish();
    off = launchHour(entry, () => { painted = true; }, finish);
  }).catch(error => {
    console.error('[Tare] Hour launch failed', error);
    finish();
  });
}
