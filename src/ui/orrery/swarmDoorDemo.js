// The chosen hull shows its trick on the cradle: two seconds at rest, four in the fight, two back on the
// stand. Tracks live in swarmDoorMoves.js. Everything is drawn on one 2D canvas from the produced plan
// renders, each cut and tinted once, so a frame is a dozen blits.
import { hullPosterUrl } from '../hullPosters.js';
import { onUiAnimation } from '../uiFrameClock.js';
import { reducedMotion } from './motion.js';
import { DOOR_MOVES } from './swarmDoorMoves.js';

const REST = 2, MOVE = 4, STAND = 2;
const WIDE = 900, TALL = 460;
const TILT = .86; // the deck is seen from a little in front, as the game's camera sees it
const WASP = 122;
const TAU = Math.PI * 2;
const clamp = value => Math.max(0, Math.min(1, value));
const lerp = (a, b, k) => a + (b - a) * k;
const rad = degrees => degrees * Math.PI / 180;

// These tracks are sparse, with extra samples on the tight part of a turn.
function pose(track, t) {
  let i = 1;
  while (i < track.length - 1 && track[i][0] < t) i++;
  const a = track[i - 1], b = track[i];
  const k = clamp((t - a[0]) / (b[0] - a[0]));
  return [lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k)];
}

const pictures = new Map();
function picture(doc, hull) {
  let img = pictures.get(hull);
  if (!img) {
    img = doc.createElement('img');
    img.decoding = 'async';
    img.src = hullPosterUrl(hull, 'top');
    pictures.set(hull, img);
  }
  return img;
}

function drawCrate(c, s) {
  const r = s * .5;
  const face = c.createLinearGradient(-r, -r, r, r);
  face.addColorStop(0, '#5b4a30'); face.addColorStop(.5, '#32291e'); face.addColorStop(1, '#17130f');
  c.fillStyle = '#0c0a08'; c.fillRect(-r, -r, s, s);
  c.fillStyle = face; c.fillRect(-r + s * .03, -r + s * .03, s * .94, s * .94);
  c.strokeStyle = '#120f0c'; c.lineWidth = s * .02;
  for (const y of [-.24, 0, .24]) { c.beginPath(); c.moveTo(-r, y * s); c.lineTo(r, y * s); c.stroke(); }
  c.strokeStyle = '#a8641c'; c.lineWidth = s * .075; c.strokeRect(-r + s * .06, -r + s * .06, s * .88, s * .88);
  c.strokeStyle = '#ffc56b'; c.lineWidth = s * .012; c.strokeRect(-r + s * .035, -r + s * .035, s * .93, s * .93);
  c.fillStyle = '#e8b058';
  for (const x of [-1, 1]) for (const y of [-1, 1]) { c.beginPath(); c.arc(x * s * .425, y * s * .425, s * .028, 0, TAU); c.fill(); }
  // the house tag, sprayed on the lid
  c.strokeStyle = '#efe9da'; c.lineCap = 'round'; c.lineWidth = s * .045;
  c.beginPath(); c.arc(0, 0, s * .27, 0, TAU); c.stroke();
  c.beginPath(); c.arc(0, s * .02, s * .15, .25, Math.PI - .25); c.stroke();
  for (const x of [-.1, .1]) for (const d of [-1, 1]) {
    c.beginPath(); c.moveTo(s * (x - .04), s * (-.08 - .04 * d)); c.lineTo(s * (x + .04), s * (-.08 + .04 * d)); c.stroke();
  }
}

// A lit body and the flat shadow it throws. Null until the picture is in.
function cut(doc, size, px, paint, tint, rim) {
  const pad = 1.2, side = Math.max(2, Math.ceil(size * px * pad));
  const layer = () => {
    const el = doc.createElement('canvas'); el.width = el.height = side;
    const c = el.getContext('2d'); c.translate(side / 2, side / 2);
    return [el, c];
  };
  const [body, b] = layer();
  paint(b, size * px);
  if (tint) {
    // enemy paint: the hull keeps its own light and shade
    for (const [mix, alpha] of [['color', 1], ['overlay', .55]]) {
      b.globalCompositeOperation = mix; b.globalAlpha = alpha;
      b.fillStyle = tint; b.fillRect(-side / 2, -side / 2, side, side);
    }
    b.globalAlpha = 1; b.globalCompositeOperation = 'destination-in';
    paint(b, size * px);
  }
  const [shade, s] = layer();
  s.shadowColor = '#000'; s.shadowBlur = 9 * px; s.shadowOffsetX = side;
  s.drawImage(body, -side * 1.5, -side / 2);
  const [lit, l] = layer();
  l.shadowColor = rim; l.shadowBlur = 5 * px;
  l.drawImage(body, -side / 2, -side / 2);
  return { lit, shade, size: size * pad };
}

function hangMove(yard, hull, move) {
  const doc = yard.ownerDocument;
  const canvas = doc.createElement('canvas');
  canvas.className = 'sf-play-ship__move';
  canvas.dataset.hull = hull;
  canvas.setAttribute('aria-hidden', 'true');
  yard.appendChild(canvas);
  let ctx = null;
  try { ctx = canvas.getContext('2d'); } catch { /* the poster stands */ }
  const hero = yard.querySelector('.sf-play-ship__hero');
  const flash = doc.documentElement.classList.contains('sf-reduce-flash') ? .3 : 1;
  const images = [picture(doc, hull), picture(doc, 'ship_wasp')];
  const impacts = [...new Set(move.wasps.map(w => w[2]).filter(Boolean))].sort((a, b) => a - b);
  let scale = 0, at = null, sprites = {};
  const blit = img => (g, s) => g.drawImage(img, -s / 2, -s / 2, s, s);

  function measure() {
    const dpr = Math.min(2, doc.defaultView?.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h || (canvas.width === w && canvas.height === h && scale)) return;
    canvas.width = w; canvas.height = h;
    scale = Math.min(w / WIDE, h / (TALL * TILT));
    sprites = {};
  }
  const ready = img => img.complete && img.naturalWidth > 0;
  function sprite(name) {
    if (sprites[name]) return sprites[name];
    if (name === 'crate') return sprites.crate = cut(doc, 78, scale, drawCrate, null, '#ff9d2e88');
    const mine = name === 'pilot', img = images[mine ? 0 : 1];
    if (!ready(img)) return null;
    return sprites[name] = cut(doc, mine ? move.size : WASP, scale, blit(img),
      mine ? null : '#f0391a', mine ? '#52dcff' : '#ff4b22');
  }
  function put(name, [x, y, yaw], alpha = 1) {
    const art = sprite(name);
    if (!art || alpha <= 0) return;
    for (const [face, drop] of [[art.shade, 20], [art.lit, 0]]) {
      ctx.save();
      ctx.globalAlpha *= clamp(alpha) * (drop ? .7 : 1);
      ctx.translate(x, y + drop); ctx.rotate(rad(yaw));
      ctx.drawImage(face, -art.size / 2, -art.size / 2, art.size, art.size);
      ctx.restore();
    }
  }
  // A flame that thins to nothing along the path actually flown.
  function ribbon(points, width, color, alpha) {
    const [head] = points, tail = points[points.length - 1];
    if (Math.hypot(head[0] - tail[0], head[1] - tail[1]) < 4) return;
    const left = [], right = [];
    points.forEach(([x, y], i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1;
      const w = width * (1 - i / (points.length - 1)) / 2;
      left.push([x - dy / n * w, y + dx / n * w]); right.unshift([x + dy / n * w, y - dx / n * w]);
    });
    const g = ctx.createLinearGradient(head[0], head[1], tail[0], tail[1]);
    g.addColorStop(0, `rgba(${color},${alpha})`); g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    [...left, ...right].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.fill();
  }
  function glow(x, y, r, stops, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    ctx.globalAlpha = alpha; ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
  }

  function wasp([wx, wy, hit, vx = 0, vy = 0], index, t) {
    const age = hit ? Math.max(0, t - hit) : 0;
    const approach = 1 - clamp(t / (hit || MOVE));
    const drift = age / (1 + .31 * age);
    const yaw = hull === 'ship_wasp' ? 270 + 180 * clamp((t - 1) / .79) : 270;
    return { age, at: [wx + 149 * approach + vx * drift, wy + (index - 1) * 38 * approach + vy * drift,
      yaw + (index === 1 ? -430 : 380) * drift] };
  }
  function cable(t, [x, y], [cx, cy]) {
    if (!move.rope) return;
    const [start, release] = move.rope;
    if (t < start || t > release + .2) return;
    const stress = clamp((t - start) / (release - start));
    const gone = clamp((t - release) / .2);
    const ex = lerp(cx, x, gone), ey = lerp(cy, y, gone);
    const dx = ex - x, dy = ey - y, n = Math.hypot(dx, dy) || 1;
    // slack until it takes the load, then it rings; let go, it whips home
    const ring = stress > .46 && !gone ? Math.sin((t - start) * 74) * 9 * Math.exp((.46 - stress) * 9) : 0;
    const bow = ring + (gone ? Math.sin(gone * 9) * 34 * (1 - gone) : 0);
    const sag = gone ? 0 : 94 * Math.max(0, 1 - stress * 2.2);
    const mx = (x + ex) / 2 - dy / n * bow, my = (y + ey) / 2 + dx / n * bow + sag;
    const hot = gone ? 1 : clamp((stress - .55) * 2.6) ** 1.5;
    const color = `${51 + 204 * hot | 0},${194 - 140 * hot | 0},${255 - 215 * hot | 0}`;
    ctx.globalCompositeOperation = 'lighter';
    for (const [width, ink] of [[13, `rgba(${color},.2)`], [5, `rgba(${color},.95)`], [1.4, `rgba(255,255,255,${.75 - .35 * hot})`]]) {
      ctx.lineWidth = width; ctx.strokeStyle = ink;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  function burst([x, y, hit, vx, vy], t) {
    const age = t - hit;
    if (!hit || age < 0 || age > .8) return;
    const push = Math.atan2(vy, vx);
    ctx.globalCompositeOperation = 'lighter';
    glow(x, y, 60 + 230 * Math.sqrt(age), ['rgba(255,240,205,1)', 'rgba(255,150,40,.62)', 'rgba(255,70,0,0)'], flash * clamp(1 - age / .34));
    ctx.lineWidth = 12 * clamp(1 - age / .26); ctx.strokeStyle = `rgba(255,150,50,${.5 * clamp(1 - age / .26)})`;
    ctx.beginPath(); ctx.arc(x, y, 34 + 480 * age / (1 + age), 0, TAU); ctx.stroke();
    // most of it leaves the way the ship was thrown
    for (let i = 0; i < 26; i++) {
      const a = push + ((i * .618) % 1 - .5) * (i % 4 ? 2.1 : TAU), speed = 210 + i * 97 % 390;
      const far = speed * age / (1 + 1.5 * age), near = Math.max(0, far - 16 - speed * .07 * (1 - age));
      ctx.strokeStyle = i % 3 ? `rgba(255,168,58,${1 - age / .8})` : `rgba(255,246,214,${1 - age / .8})`;
      ctx.lineWidth = 1.5 + i % 3;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * near, y + Math.sin(a) * near);
      ctx.lineTo(x + Math.cos(a) * far, y + Math.sin(a) * far + 60 * age * age); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function draw(seconds) {
    at = seconds;
    const phase = seconds % (MOVE + STAND);
    if (!ctx) return;
    if (!scale || phase < .05) measure();
    const blend = Math.min(clamp(phase / .22), clamp((MOVE - phase) / .31));
    canvas.style.opacity = String(blend);
    hero.style.opacity = String(1 - blend);
    if (!blend || !scale) return;
    // Hold the entire fight on contact. Multiple ships caught on one tick share the stop.
    let t = phase, kick = 0;
    for (const hit of impacts) {
      const since = t - hit;
      if (since < 0) break;
      kick = Math.max(kick, 11 * Math.exp(-since * 11));
      t -= Math.min(.085, since);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale * TILT, (canvas.width - WIDE * scale) / 2, (canvas.height - TALL * TILT * scale) / 2);
    ctx.translate(Math.sin(phase * 91) * kick, Math.cos(phase * 77) * kick * .7);
    ctx.lineCap = 'round';

    const ship = pose(move.pilot, t), load = pose(move.crate, t);
    const lit = move.boost && t >= move.boost[0] && t < move.boost[1];
    const pack = move.wasps.map((w, i) => wasp(w, i, t));
    ctx.globalCompositeOperation = 'lighter';
    const trail = Array.from({ length: 10 }, (_, i) => pose(move.pilot, t - i * (lit ? .055 : .032)));
    ribbon(trail, lit ? 62 : 30, '32,140,255', lit ? .85 : .5);
    ribbon(trail, lit ? 22 : 9, '190,248,255', lit ? 1 : .6);
    pack.forEach(({ age, at: [x, y] }, i) => {
      if (!age) ribbon([[x + 34, y], [x + 62, y], [x + 92 + 9 * Math.sin(t * 50 + i), y]], hull === 'ship_wasp' ? 0 : 15, '255,120,40', .8);
      else ribbon(Array.from({ length: 6 }, (_, k) => wasp(move.wasps[i], i, Math.max(move.wasps[i][2], t - k * .05)).at),
        30, '255,96,24', .8 * clamp(1.3 - age));
    });
    ctx.globalCompositeOperation = 'source-over';

    pack.forEach(({ age, at: p }) => put('wasp', p, 1.7 - age * 1.1));
    cable(t, ship, load);
    put('crate', load);
    put('pilot', ship);
    move.wasps.forEach(w => burst(w, t));
    ctx.globalCompositeOperation = 'lighter';
    for (const fire of move.shots || []) {
      const from = pose(move.pilot, fire)[0] - 70;
      const x = lerp(from, 372, (t - fire) / (move.wasps[0][2] - fire));
      if (t < fire || x < 372) continue;
      ribbon([[x, ship[1]], [x + 40, ship[1]], [x + 96, ship[1]]], 15, '255,190,80', 1);
      if (t - fire < .07) glow(from, ship[1], 46, ['rgba(255,250,220,1)', 'rgba(255,170,60,0)'], flash);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const redraw = () => { if (at !== null) draw(at); };
  for (const img of images) if (!ready(img)) img.addEventListener?.('load', redraw, { once: true });
  return { draw, remove() { at = null; hero.style.opacity = ''; canvas.remove(); } };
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
    picture(doc, id); picture(doc, 'ship_wasp');
    let elapsed = 0;
    off = onUiAnimation((_, dt) => {
      if (reducedMotion() || doc.hidden) { stop(); return false; }
      elapsed += dt;
      if (elapsed < REST) return;
      scene ??= hangMove(yard, id, move);
      scene.draw(elapsed - REST);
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
