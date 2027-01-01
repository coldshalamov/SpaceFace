import { nineHands } from '../features/tare/nineHands.js';
import { crossSun } from './tareHandover.js';
import { tareWire } from '../audio/tareWire.js';
import { binding } from '../data/inputBindingLabels.js';
import { adventureDoor, morningControls, shiftCaption } from './tareTitle.js';
import { enterTare, leaveTare, tickTare } from '../features/tare/runtime.js';
import { createWellView } from '../render/opening/well/view.js';
import { startBrowserFrameHost } from './uiFrameClock.js';

export async function startTare(beat, flight = null, start = null) {
  const site = enterTare(beat || 'cabinet');
  const replay=(beat==='nine-in'||beat==='nine-out') &&
    new URLSearchParams(location.search).get('hands')==='1';
  let take=0;
  const canvas = flight?.renderer.domElement ?? document.createElement('canvas');
  const view = site.vug
    ? await (await import('../render/opening/vug/view.js')).vugView(site, canvas, flight)
    : await createWellView(site, canvas, flight);
  const hud = document.createElement('div');

  const title = document.createElement('img');
  title.hidden = true;
  title.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;box-sizing:border-box;padding:0 21%;object-fit:contain;background:#03060b';
  const caption = document.createElement('div');
  const mass = document.createElement('div');
  hud.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:none;color:#f4f7ff;user-select:none';

  caption.style.cssText = 'position:absolute;bottom:9%;width:100%;text-align:center;font:600 18px "Spline Sans Mono",monospace;text-shadow:0 1px 4px black';
  mass.style.cssText = 'position:absolute;right:3%;bottom:5%;text-align:right;white-space:pre;color:#ffe4b9;font:16px "Spline Sans Mono",monospace;text-shadow:0 1px 4px black';
  mass.textContent = '1,899.0 t\n1.9 t';
  if (!site.vug) hud.append(caption, mass);
  if (flight) document.body.append(hud);
  else {
    hud.prepend(canvas);
    // Keep the Adventure canvas and UI mounts intact beneath this room.
    const previous = document.querySelector('[data-tare-room]');
    hud.dataset.tareRoom = site.beat.id;
    if (previous) previous.replaceWith(hud);
    else document.body.append(hud);
  }
  document.body.classList.remove('sf-boot-open');
  const events = new AbortController();
  const listen = (type, fn) => window.addEventListener(type, fn, { signal: events.signal });
  const keys = new Set();
  const morning = site.beat.inbound;
  const wire = !flight ? tareWire(site) : null;
  const cue = document.createElement('span');
  cue.hidden = true;
  if (morning || site.nine) {
    cue.style.cssText = 'position:absolute;left:14px;top:-21px;color:#ffefcd;font:600 18px monospace;text-shadow:0 1px 4px black;pointer-events:none';
    cue.textContent = binding(site.state, 'tether')[0]?.replace(/^Key/, '') ?? '';
    hud.append(cue);
  }
  mass.hidden = !!morning;
  let x = innerWidth * (morning ? 0.85 : 0.5), y = innerHeight * (morning ? 0.89 : 1 / 3);
  let door = !beat && adventureDoor(hud);
  let hooked = false;
  if (door) door.onclick = e => {
    x = e.detail ? e.clientX : innerWidth * 0.85;
    y = e.detail ? e.clientY : innerHeight * 0.89;
    site.cabinet.hand = { x, y };
    view.draw(0, 0, x, y);
    door.parentElement.remove();
    door = null;
    last = undefined;
  };
  let rope = false, shove = false, fire = false;
  listen('resize', view.resize);
  document.addEventListener('visibilitychange', () => wire?.draw(), { signal: events.signal });
  listen('pointermove', e => { x = e.clientX; y = e.clientY; });
  listen('pointerdown', e => { wire?.unlock(); if (e.button === 0) fire = true; });
  listen('pointerup', e => { if (e.button === 0) fire = false; });
  listen('keydown', e => {
    if (e.repeat) return;
    wire?.unlock();
    keys.add(e.code);
    if (e.code === 'KeyF') rope = true;
    if (e.code === 'Digit2') shove = true;
    if (e.code === 'Escape') location.assign(location.pathname);
  });
  listen('keyup', e => keys.delete(e.code));
  listen('blur', () => {
    keys.clear();
    rope = shove = fire = false;
  });
  const host = startBrowserFrameHost(window);
  let last, pending = 0;
  let crossing = false;
  function closeRoom() {
    if (events.signal.aborted) return;
    if (!crossing) host.stop();
    events.abort();
    wire?.dispose();
    view.dispose();
    leaveTare(site);
  }
  function frame(ms) {
    const dt = Math.min(0.25, (ms - (last ?? ms)) / 1000);
    last = ms;
    const controls = (morning || site.hall) && morningControls(site.state, keys, dt, x, y);
    if (door) {
      if (controls.accept) door.click();
      host.requestFrame(frame);
      return;
    }
    if (controls) ({ x, y } = controls);
    pending += dt * 60;
    while (pending >= 1) {
      const input = site.state.input;
      input.aimWorld = view.aim(x, y);
      input.moveX = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
      input.moveZ = Number(keys.has('KeyS')) - Number(keys.has('KeyW'));
      if (site.vug) {
        // The throat opens south, like the inbound flight.
        input.moveX *= -1;
        input.moveZ *= -1;
      }
      input.boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
      input.brake = keys.has('Space');
      input.horn = keys.has('KeyH') || keys.has('KeyB');
      input.close = keys.has('Digit5');
      input.hold = keys.has('Digit3');
      input.isolate = keys.has('KeyV');
      input.pull = keys.has('Digit1');
      Object.assign(input, { fire, rope, shove });
      if (controls || site.vug) input.pointer = { x, y };
      if (controls) {
        // The camera looks the way out, south: forward is away from it.
        input.moveX = morning ? -controls.moveX : controls.moveX;
        input.moveZ = morning ? -controls.moveZ : controls.moveZ;
        input.brake = controls.brake;
        input.rope = (site.hall && rope) || (controls.rope && !hooked);
        hooked = controls.rope;
      }
      if(replay && (site.face||site.nine)){
        Object.assign(input,nineHands(site,take++),{
          boost:false,horn:false,close:false,hold:false,isolate:false,pull:false,shove:false,
        });
        input.pointer=view.projectHand(input.aimWorld);
        ({x,y}=input.pointer);
      }
      tickTare(site);
      rope = shove = false;
      pending--;
    }
    view.draw(dt, site.state.simTime, x, y);

    // The shaft and the quarry have separate render graphs and local clocks.
    // Keep the last frame in place while the incoming room rehearses.
    const next = site.vug?.done ? 'nine-out'
      : site.state.simTime - site.face?.over >= 1 ? 'vug' : null;
    if (next) {
      closeRoom();
      if (flight) hud.remove();
      void startTare(next, flight, start);
      return;
    }
    const stand = site.climb?.tow?.stand;
    if (stand?.docked && !title.parentNode) {
      title.src = './assets/ui/kit/marks/logotype/spaceface-logotype.svg';
      hud.append(title);
    }
    wire?.draw();
    if (crossing) return;
    if (stand?.title) {
      title.hidden = false;
      if (!start) return;
      crossing = true;
      host.stop();
      view.releaseLighting();
      last = undefined;
      crossSun({ cut: ms, start, hud, title, fly: frame, release: closeRoom, signal: events.signal,
        controls: () => ({ x, y, keys }) });
      return;
    }
    cue.hidden = !site.ride?.hint && !site.nine?.hint;
    if (!cue.hidden) cue.style.transform = `translate(${x}px,${y}px)`;
    const now = site.state.simTime;
    const wellAge = now - (site.wellStart ?? 0);
    caption.textContent = morning ? shiftCaption(site, now) : site.out ? '' : wellAge >= 6 && wellAge < 12
      ? 'THIS IS THE GOVERNOR. THERE HAS BEEN AN INCIDENT. THE INCIDENT IS OVER.'
      : now - site.tornAt > 38 && (now - site.tornAt - 38) % 14 < 4 ? 'THE HEARTH. GO OUT.' : '';
    mass.hidden = !!morning || !!site.out && now - site.out < 4;
    if (site.hall || site.nine) mass.hidden = true;
    if (site.nine) caption.textContent = '';
    host.requestFrame(frame);
  }
  listen('pagehide', closeRoom);
  host.requestFrame(frame);
}
