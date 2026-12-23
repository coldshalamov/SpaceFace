import { hullPosterUrl } from '../hullPosters.js';
import { onUiAnimation } from '../uiFrameClock.js';
import { reducedMotion } from './motion.js';
import { DOOR_MOVES } from './swarmDoorMoves.js';

const clamp = value => Math.max(0, Math.min(1, value));
const lerp = (a, b, k) => a + (b - a) * k;

// These tracks are sparse, with extra samples on the tight part of a turn.
function pose(track, t) {
  let i = 1;
  while (i < track.length - 1 && track[i][0] < t) i++;
  const a = track[i - 1], b = track[i];
  const k = clamp((t - a[0]) / (b[0] - a[0]));
  return [lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k)];
}

const place = (node, [x, y, yaw]) => node.setAttribute('transform', `translate(${x} ${y}) rotate(${yaw})`);
const opacity = (node, value) => node.setAttribute('opacity', clamp(value));

// SVG images use the same plan renders as the lift. The yard remains the only stage.
function hangMove(yard, id, move) {
  const doc = yard.ownerDocument;
  const add = (parent, name, attrs) => {
    const el = doc.createElementNS('http://www.w3.org/2000/svg', name);
    for (const key in attrs) el.setAttribute(key, attrs[key]);
    parent.appendChild(el);
    return el;
  };
  const svg = add(yard, 'svg', { viewBox: '0 0 900 460', class: 'sf-play-ship__move', 'aria-hidden': 'true' });
  const defs = add(svg, 'defs', {});
  const gradient = (name, kind, colors) => {
    const g = add(defs, kind, { id: 'sf-bay-' + name });
    colors.forEach((color, i) => add(g, 'stop', { offset: i / (colors.length - 1), 'stop-color': color }));
    return 'url(#sf-bay-' + name + ')';
  };
  const heat = gradient('heat', 'radialGradient', ['#fffce8', '#ffae36bc', '#ff541400']);
  const steel = gradient('steel', 'linearGradient', ['#573710', '#ffbd40', '#da791c', '#79421b']);
  const image = (host, hull, size, style) => add(host, 'image', {
    href: hullPosterUrl(hull, 'top'), width: size, height: size, x: -size / 2, y: -size / 2, style,
  });
  const path = (host, stroke, width) => add(host, 'path', {
    fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round',
  });
  const wake = path(svg, '#32bcff9c', 17);
  const wakeCore = path(svg, '#c1fcff', 4);
  const cable = path(svg, '#42caff', 6);
  const core = path(svg, '#e2fcff', 2);
  const crate = add(svg, 'g', { style: 'filter:drop-shadow(0px 7px 4px #000b)' });
  add(crate, 'rect', { x: -39, y: -33, width: 78, height: 66, rx: 4, fill: steel, stroke: '#ffe49e', 'stroke-width': 2 });
  add(crate, 'path', { d: 'M-32 -23H32V23H-32Z', fill: '#482713', stroke: '#312e2d', 'stroke-width': 4 });
  add(crate, 'path', { d: 'M-30 -21L30 21M-30 21L30 -21', stroke: '#f8a83d', 'stroke-width': 7 });
  add(crate, 'path', { d: 'M-24 -33V33M24 -33V33', stroke: '#9bb6c5', 'stroke-width': 6 });
  for (const x of [-34, 34]) for (const y of [-28, 28]) add(crate, 'circle', { cx: x, cy: y, r: 3, fill: '#191712' });

  const pack = move.wasps.map(() => image(svg, 'ship_wasp', 114,
    'filter:sepia(1) saturate(5) hue-rotate(320deg) drop-shadow(0px 0px 3px #ff5a35) drop-shadow(0px 8px 5px #000)'));
  const shots = (move.shots || []).map(() => path(svg, '#ffefaa', 7));
  const pilot = image(svg, id, move.size, 'filter:drop-shadow(0px 0px 3px #65eeff) drop-shadow(0px 10px 6px #000)');
  const bursts = move.wasps.map(([x, y, hit]) => {
    if (!hit) return null;
    const burst = add(svg, 'g', { transform: `translate(${x} ${y})` });
    add(burst, 'circle', { r: 88, fill: heat });
    for (let i = 0; i < 18; i++) {
      const r = 15 + i * 23 % 67;
      add(burst, 'path', { d: `M${r} 0l${12 + i % 6 * 6} 0`, transform: `rotate(${137.5 * i})`,
        stroke: i % 3 ? '#ffbc46' : '#fff5c1', 'stroke-width': i % 2 ? 3 : 5 });
    }
    return burst;
  });
  const flash = !doc.documentElement.classList.contains('sf-reduce-flash');
  const hero = yard.querySelector('.sf-play-ship__hero');

  function draw(seconds) {
    const phase = seconds % 4;
    const blend = Math.min(clamp(phase / .22), clamp((4 - phase) / .31));
    opacity(svg, blend);
    hero.style.opacity = String(1 - blend);
    // Hold the entire fight on contact. Multiple ships caught on one tick share the stop.
    let t = phase;
    for (const hit of impacts) t -= Math.min(.085, Math.max(0, t - hit));
    const ship = pose(move.pilot, t);
    const load = pose(move.crate, t);
    place(pilot, ship);
    place(crate, load);
    const [x, y] = ship;
    // A short wake traces actual travel, especially when the Shiv turns away from it.
    const lit = move.boost && t >= move.boost[0] && t < move.boost[1];
    const trail = [0, 1, 2, 3, 4].map(i => pose(move.pilot, t - i * (lit ? .12 : .075)));
    const d = trail.map(([px, py], i) => (i ? 'L' : 'M') + px + ' ' + py).join('');
    wake.setAttribute('d', d);
    wakeCore.setAttribute('d', d);
    wake.setAttribute('stroke-width', lit ? 26 : 13);
    opacity(wakeCore, lit ? .86 : .24);
    opacity(wake, lit ? 1 : .55);

    if (move.rope && t >= move.rope[0] && t < move.rope[1]) {
      const [start, release] = move.rope;
      const [cx, cy] = load;
      const stress = clamp((t - start) / (release - start));
      const sag = 94 * Math.max(0, 1 - stress * 2);
      const line = `M${x} ${y}Q${(x + cx) / 2} ${(y + cy) / 2 + sag} ${cx} ${cy}`;
      const heat = clamp((stress - .52) * 3);
      cable.setAttribute('stroke', `rgb(${51 + 204 * heat} ${194 - 146 * heat} ${255 - 220 * heat})`);
      cable.setAttribute('d', line);
      core.setAttribute('d', line);
    } else {
      cable.removeAttribute('d');
      core.removeAttribute('d');
    }
    move.wasps.forEach(([wx, wy, hit, vx, vy], index) => {
      const age = hit ? Math.max(0, t - hit) : 0;
      const approach = 1 - clamp(t / (hit || 4));
      const spin = index === 1 ? -430 : 380;
      const drift = age / (1 + .31 * age);
      const yaw = id === 'ship_wasp' ? 270 + 180 * clamp((t - 1) / .79) : 270;
      place(pack[index], [wx + 149 * approach + (vx || 0) * drift,
        wy + (index - 1) * 38 * approach + (vy || 0) * drift, yaw + spin * drift]);
      opacity(pack[index], 1 - age * .62);
      const burst = bursts[index];
      if (!burst) return;
      const show = t >= hit && age < .46;
      opacity(burst, show ? (1 - age / .46) * (flash ? 1 : .35) : 0);
      if (show) burst.setAttribute('transform', `translate(${wx} ${wy}) scale(${.52 + 2.9 * age})`);
    });
    shots.forEach((slug, i) => {
      const fire = move.shots[i];
      const px = lerp(pose(move.pilot, fire)[0] - 70, 360, clamp((t - fire) / (move.wasps[0][2] - fire)));
      if (t >= fire && px > 365) slug.setAttribute('d', `M${px} ${y}h57`);
      else slug.removeAttribute('d');
    });
  }
  const impacts = [...new Set(move.wasps.map(w => w[2]).filter(Boolean))].sort((a, b) => a - b);
  return { draw, remove() { hero.style.opacity = ''; svg.remove(); } };
}

export function createDoorDemo(yard) {
  const doc = yard.ownerDocument;
  let active = false, id, off, scene;
  function stop() {
    off?.();
    off = null;
    scene?.remove();
    scene = null;
  }
  function restart() {
    stop();
    const move = DOOR_MOVES[id];
    if (!active || !move || doc.hidden || reducedMotion()) return;
    let elapsed = 0;
    off = onUiAnimation((_, dt) => {
      if (reducedMotion() || doc.hidden) { stop(); return false; }
      elapsed += dt;
      if (elapsed < 2) return;
      scene ??= hangMove(yard, id, move);
      scene.draw(elapsed - 2);
    });
  }
  return {
    select(hull) { if (id !== hull) { id = hull; restart(); } },
    setActive(value) {
      if (active === !!value) return;
      active = !!value;
      if (active) doc.addEventListener?.('visibilitychange', restart);
      else doc.removeEventListener?.('visibilitychange', restart);
      restart();
    },
    freeze(seconds) {
      stop();
      scene = hangMove(yard, id, DOOR_MOVES[id]);
      scene.draw(seconds);
    },
    dispose() { active = false; doc.removeEventListener?.('visibilitychange', restart); stop(); },
  };
}
