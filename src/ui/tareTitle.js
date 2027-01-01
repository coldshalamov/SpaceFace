import { pollGamepads } from '../core/gamepadFrame.js';
import { binding, STD } from '../data/inputBindingLabels.js';

// The isolated Dev route has no profile or save picker. The door sits at drawer 612.
export function adventureDoor(hud) {
  const door = document.createElement('div');
  door.style.cssText = 'position:absolute;inset:0;cursor:auto;background:linear-gradient(transparent 45%,#020509db),url(./assets/ui/generated/title/adventure-x3.webp) center/cover';
  const title = document.createElement('strong');
  title.textContent = 'SPACEFACE';
  title.style.cssText = 'position:absolute;left:6%;bottom:7%;font:900 7vw/1 sans-serif;letter-spacing:-.06em;color:#f3ead2';
  const button = document.createElement('button');
  button.textContent = 'New Game';
  button.style.cssText = 'position:absolute;left:85%;top:89%;transform:translate(-50%,-50%);padding:.7em 1.4em;background:#ffb34e;color:#120e09;font:bold clamp(16px,1.5vw,26px) monospace;border:0;white-space:nowrap;cursor:pointer';
  door.append(title, button);
  hud.append(door);
  button.focus({ preventScroll: true });
  return button;
}

export function morningControls(state, keys, dt, x, y) {
  const pad = pollGamepads().pads.find(Boolean);
  const down = name => binding(state, name).some(code => keys.has(code));
  const axis = i => Math.abs(pad?.axes[i]) > 0.16 ? pad.axes[i] : 0;
  const held = id => !!pad?.buttons[id]?.pressed;
  return {
    accept: held(STD.accept),
    x: Math.max(0, Math.min(innerWidth, x + axis(2) * dt * innerHeight)),
    y: Math.max(0, Math.min(innerHeight, y + axis(3) * dt * innerHeight)),
    moveX: Number(down('yawRight') || down('strafeRight')) - Number(down('yawLeft') || down('strafeLeft')) || axis(0),
    moveZ: Number(down('reverse')) - Number(down('forward')) || axis(1),
    brake: down('brake') || keys.has('Space') || held(STD.dRight),
    rope: down('tether') || held(STD.l1),
  };
}

export function shiftCaption(site, now) {
  const c = site.cabinet;
  if (!c || now - c.at > 1.95) return '';
  if (c.phase === 'vacate') return 'THIRD SHIFT. VACATE.';
  if (c.phase === 'roll') return 'THIRD SHIFT. PRESENT.';
  return '';
}
