// The mine under a thumb: four arrows to hold and the verbs that have no other place to tap.
// Machines are placed by tapping the rock and picked by tapping the palette, as with a mouse.
// Only a touch device ever shows these (styles/asteroid-ops.css); the mode decides which.
import { DIRECTIONS } from './miningControls.js';

const ARROWS = Object.freeze({ left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', up: 'M5 15l7-7 7 7', down: 'M5 9l7 7 7-7' });
const DRIVE_LABEL = Object.freeze({ left: 'Drive left', right: 'Drive right', up: 'Drive up', down: 'Drive down' });

export function createMiningTouch(host, input) {
  const root = document.createElement('div');
  root.className = 'aw-touch';
  const pad = document.createElement('div');
  pad.className = 'aw-touch-pad';
  const verbs = document.createElement('div');
  verbs.className = 'aw-touch-verbs';
  root.append(pad, verbs);

  function button(host_, className, label) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = className;
    el.setAttribute('aria-label', label);
    host_.appendChild(el);
    return el;
  }

  for (const direction of DIRECTIONS) {
    const el = button(pad, 'aw-touch-key', DRIVE_LABEL[direction]);
    el.dataset.dir = direction;
    el.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false"><path d="${ARROWS[direction]}"/></svg>`;
    el.addEventListener('pointerdown', (event) => {
      event.preventDefault(); // the focus stays on the rock
      el.setPointerCapture?.(event.pointerId);
      input.press(`touch:${event.pointerId}`, direction);
    });
    const lift = (event) => input.release(`touch:${event.pointerId}`);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, lift);
  }

  const words = {};
  function verb(name, word, show, label = word) {
    const el = button(verbs, 'aw-touch-key aw-touch-verb', label);
    el.dataset.show = show;
    el.textContent = word;
    el.addEventListener('pointerdown', (event) => event.preventDefault());
    el.addEventListener('click', () => input.command(name));
    words[name] = el;
  }
  verb('survey', 'Survey', 'drive');
  verb('charge', 'Charge', 'drive', 'Aim a bore charge');
  verb('prev', 'Payload', 'armed', 'Change the payload');
  verb('back', 'Cancel', 'armed', 'Put the charge away');
  verb('act', 'Place', 'build', 'Place at the cursor');
  verb('remove', 'Remove', 'build', 'Dismantle at the cursor');
  verb('lens', 'Lens', 'build', 'Show build faces, networks or the plan');
  verb('build', 'Build', 'always', 'Build mode');
  verb('zoom', 'Zoom', 'always', 'Zoom between work and site');
  host.appendChild(root);

  let shown = '';
  return {
    root,
    /** Called every frame; touches the page only when the mode or the charge changes. */
    sync(building, armed) {
      const next = building ? 'build' : armed ? 'armed' : 'drive';
      if (next === shown) return;
      shown = next;
      for (const el of Object.values(words)) {
        const show = el.dataset.show;
        el.hidden = !(show === 'always' || show === next || (show === 'drive' && next === 'armed'));
      }
      words.build.textContent = building ? 'Drive' : 'Build';
      words.build.setAttribute('aria-label', building ? 'Back to driving' : 'Build mode');
      words.charge.textContent = armed ? 'Set' : 'Charge';
      words.charge.setAttribute('aria-label', armed ? 'Set the charge' : 'Aim a bore charge');
    },
  };
}
