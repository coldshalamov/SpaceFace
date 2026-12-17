// FX-52 — the title's working machinery, registered to the authored art.
//
// Nothing here repaints or replaces a picture. The hangar plate (menuFrames.js TITLE_PLATE_SRC) and the
// two bay pictures (titleDoorsLayouts.js) stay exactly as painted; this module lays small lighting masks
// over the parts of them that are already lamps, glass or machined metal, in each picture's OWN pixel
// coordinates, and moves only their opacity and transform.
//
//   PLATE  — the overhead tube lamp over the shutter, the light it throws, the issued hull's running
//            lights, its mast lamp and the cable winch on the deck. The rig is a child of the plate
//            element, so the idle drift (kit.css k-plate-drift) carries it with the paint it sits on.
//            Plate point (x, y) lands at (W - (1920 - x) * s, H / 2 + (y - 540) * s), s = max(W / 1920,
//            H / 1080): the plate is drawn cover and pinned right. The rig is a size container, so CSS
//            resolves that mapping on every viewport change and no script ever measures it.
//   DOORS  — each bay picture is drawn cover and centred in its threshold. The door's map is a box of
//            the picture's own aspect laid the same way (cover, centred, the same awake zoom and pointer
//            lean), so a point on the painted station or launch lane stays on it at every door size.
//
// Timing: the title entrance (mainMenu onShow sets data-title-ignite) and the plate drift's own turn
// (mainMenu flips data-title-beat on its animationiteration) are the only beats; a door's response is
// keyed to its data-awake, the one focus state pointer, keys, pad and touch already share. CSS owns every
// envelope, so nothing waits on a transition and nothing runs while the title is hidden.
// Reduced motion: the rest pose and the awake pose, both lit, nothing travels. Reduced flash: lamps come
// up on a smooth ramp, no ignition pulse and no lamp flare.

export const PLATE_W = 1920;
export const PLATE_H = 1080;
/** The bay pictures' own size (assets/ui/generated/title/{swarm,adventure}-x3.webp). */
export const BAY_W = 968;
export const BAY_H = 686;

/* The plate's lamps and machinery, measured on hangar-x3.webp (1920x1080). x/y are the part's centre;
   w/h its box; r its tilt in degrees. */
export const PLATE_PARTS = Object.freeze([
  { part: 'shade', x: 1540, y: 170, w: 980, h: 700 },
  { part: 'pool', x: 1585, y: 205, w: 620, h: 340 },
  { part: 'tube', i: 0, x: 1457, y: 79, w: 150, h: 44, r: -19 },
  { part: 'tube', i: 1, x: 1559, y: 31, w: 176, h: 46, r: -19 },
  { part: 'nav', i: 0, x: 1045, y: 810, w: 70, h: 44 },
  { part: 'nav', i: 1, x: 1310, y: 815, w: 64, h: 40 },
  { part: 'nav', i: 2, x: 1641, y: 750, w: 60, h: 52 },
  { part: 'nav', i: 3, x: 1840, y: 709, w: 56, h: 48 },
  { part: 'mast', x: 1368, y: 598, w: 34, h: 34 },
  { part: 'drum', x: 1818, y: 831, w: 66, h: 88 },
  { part: 'gear', x: 1879, y: 835, w: 30, h: 30 },
  { part: 'motes', x: 1470, y: 150, w: 360, h: 300 },
]);

/* The Adventure bay's own lit points, measured on adventure-x3.webp: the west tower's beacon, the
   spire's crown, the crane's hanging load, and the quay gate on the ring's near face (the entrance the
   route settles at). */
export const ADVENTURE_ROUTE = Object.freeze([
  Object.freeze({ x: 300, y: 246 }),
  Object.freeze({ x: 488, y: 184 }),
  Object.freeze({ x: 716, y: 288 }),
  Object.freeze({ x: 472, y: 384 }),
]);
/* The Swarm bay's launch lane: the deck right under the lead hull, and the furnace mouth at the far end. */
export const SWARM_LANE = Object.freeze({ near: Object.freeze({ x: 484, y: 650 }), far: Object.freeze({ x: 484, y: 240 }) });

const pct = (n) => `${Number(n.toFixed(3))}%`;
const fix = (n) => Number(n.toFixed(2));

/** One plate part's box, in the plate's own pixels, resolved against the rig (a size container). */
function platePartStyle({ x, y, w, h, r }) {
  return `left:calc(100cqw - ${fix(PLATE_W - x)} * var(--pp)); top:calc(50cqh + ${fix(y - PLATE_H / 2)} * var(--pp));`
    + ` width:calc(${w} * var(--pp)); height:calc(${h} * var(--pp));`
    + (r ? ` --rot:${r}deg;` : '');
}

/** The route's legs: where each starts on the map, how long it is and which way it points. */
export function routeLegs(points = ADVENTURE_ROUTE) {
  const legs = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]; const b = points[i + 1];
    const dx = b.x - a.x; const dy = b.y - a.y;
    legs.push({
      left: (a.x / BAY_W) * 100,
      top: (a.y / BAY_H) * 100,
      // a length in map widths (the map keeps the picture's aspect, so the angle is the painted one)
      length: (Math.hypot(dx, dy) / BAY_W) * 100,
      angle: (Math.atan2(dy, dx) * 180) / Math.PI,
    });
  }
  return legs;
}

/**
 * Lay the plate rig into the title plate element, once. Decoration only: a missing document or plate
 * returns null and the title carries on.
 */
export function mountTitlePlateRig(plate, doc = plate && plate.ownerDocument) {
  if (!plate || !doc || typeof doc.createElement !== 'function' || typeof plate.appendChild !== 'function') return null;
  const existing = typeof plate.querySelector === 'function' ? plate.querySelector('.sf-trig') : null;
  if (existing) return existing;
  const rig = doc.createElement('span');
  rig.className = 'sf-trig';
  rig.setAttribute('aria-hidden', 'true');
  for (const p of PLATE_PARTS) {
    const node = doc.createElement('span');
    node.className = `sf-trig__part sf-trig__${p.part}`;
    if (p.i != null) node.setAttribute('style', `${platePartStyle(p)} --i:${p.i};`);
    else node.setAttribute('style', platePartStyle(p));
    if (p.part === 'drum' || p.part === 'gear') {
      const glint = doc.createElement('span');
      glint.className = 'sf-trig__glint';
      node.appendChild(glint);
    }
    rig.appendChild(node);
  }
  plate.appendChild(rig);
  return rig;
}

/**
 * The door's response layer, laid inside its threshold picture (`.of-door__art`). Swarm gets the pawl
 * on the lintel, the lamp-bar flare and the launch-lane run; Adventure gets the route over the
 * station's lit points and the gate marker. Returns the layer element (or null without a document).
 */
export function createDoorRig(doc, door) {
  if (!doc || typeof doc.createElement !== 'function') return null;
  const mk = (cls, style) => {
    const node = doc.createElement('span');
    node.className = cls;
    if (style) node.setAttribute('style', style);
    return node;
  };
  const rig = mk('of-door__rig');
  rig.setAttribute('aria-hidden', 'true');
  rig.dataset.rig = door;
  const map = mk('of-door__map');
  rig.appendChild(map);
  if (door === 'swarm') {
    // the furnace mouth at the lane's far end answers the catch
    const { far } = SWARM_LANE;
    map.appendChild(mk('of-door__bloom', `left:${pct((far.x / BAY_W) * 100)}; top:${pct((far.y / BAY_H) * 100)};`));
    rig.appendChild(mk('of-door__lamp'));
    rig.appendChild(mk('of-door__rail of-door__rail--l'));
    rig.appendChild(mk('of-door__rail of-door__rail--r'));
    rig.appendChild(mk('of-door__sill'));
    rig.appendChild(mk('of-door__tooth'));
  } else {
    routeLegs().forEach((leg, i) => {
      const wrap = mk('of-door__leg', `left:${pct(leg.left)}; top:${pct(leg.top)}; width:${pct(leg.length)};`
        + ` --ang:${fix(leg.angle)}deg; --i:${i};`);
      map.appendChild(wrap);
    });
    ADVENTURE_ROUTE.forEach((p, i) => {
      const last = i === ADVENTURE_ROUTE.length - 1;
      map.appendChild(mk(last ? 'of-door__gate' : 'of-door__way',
        `left:${pct((p.x / BAY_W) * 100)}; top:${pct((p.y / BAY_H) * 100)}; --i:${i};`));
    });
  }
  return rig;
}

const EASE = 'cubic-bezier(.16, 1, .3, 1)';
const SNAP = 'cubic-bezier(.3, 1.6, .5, 1)';
const AMBER = '255 196 112';
const CYAN = '140 226 255';
const MOTION = 'html:not(.sf-reduce-motion)';
const CALM = 'html.sf-reduce-flash';
const TITLE = '#screens .of-title[data-screen="mainMenu"]';
const IGNITE = `${MOTION} ${TITLE}[data-title-ignite]`;
const IGNITE_CALM = `html.sf-reduce-flash:not(.sf-reduce-motion) ${TITLE}[data-title-ignite]`;
const DOOR = `${TITLE} button.of-door`;
const AWAKE = `${DOOR}:is(:focus, [data-awake])`;
const MOVING_AWAKE = `${MOTION} ${AWAKE}`;

/** The rig's sheet. titleDoorsLayouts appends it to the doors sheet (one style element, one owner). */
export const TITLE_RIG_CSS = `
/* ── FX-52 · THE PLATE RIG ─────────────────────────────────────────────────────────────────── */
${TITLE} .sf-trig { position:absolute; inset:0; pointer-events:none; container-type:size; overflow:hidden; z-index:1;
  --pp:max(100cqw / ${PLATE_W}, 100cqh / ${PLATE_H}); }
${TITLE} .sf-trig__part { position:absolute; display:block; pointer-events:none;
  transform:translate(-50%, -50%) rotate(var(--rot, 0deg)); will-change:opacity; }
/* the rest pose: every lamp the painter lit is lit, a touch of bloom over it */
${TITLE} .sf-trig__shade { opacity:0; background:radial-gradient(closest-side, rgb(4 5 8 / .86), rgb(4 5 8 / .72) 55%, rgb(4 5 8 / 0)); }
${TITLE} .sf-trig__pool { opacity:.5; mix-blend-mode:screen;
  background:radial-gradient(closest-side at 48% 38%, rgb(255 168 78 / .34), rgb(255 140 60 / .12) 55%, transparent); }
${TITLE} .sf-trig__tube { opacity:.42; mix-blend-mode:screen;
  background:radial-gradient(closest-side, rgb(255 244 214 / .95), rgb(${AMBER} / .6) 42%, rgb(255 150 60 / 0)); }
${TITLE} .sf-trig__nav { opacity:.5; mix-blend-mode:screen;
  background:radial-gradient(closest-side, rgb(236 252 255 / .95), rgb(${CYAN} / .55) 36%, rgb(${CYAN} / 0)); }
${TITLE} .sf-trig__mast { opacity:.4; mix-blend-mode:screen;
  background:radial-gradient(closest-side, rgb(255 230 190 / .95), rgb(255 120 50 / .5) 40%, transparent); }
/* the winch drum is one flattened part of the painting: a reflection steps along its coils (clipped to
   the drum), it never turns as a cut-out */
${TITLE} .sf-trig__drum, ${TITLE} .sf-trig__gear { overflow:hidden; border-radius:14% / 10%; mix-blend-mode:screen; will-change:auto; }
${TITLE} .sf-trig__gear { border-radius:50%; }
${TITLE} .sf-trig__glint { position:absolute; left:0; right:0; top:34%; height:22%; display:block; will-change:transform;
  background:linear-gradient(rgb(255 226 180 / 0), rgb(255 226 180 / .5) 50%, rgb(255 226 180 / 0)); }
${TITLE} .sf-trig__gear > .sf-trig__glint { top:0; bottom:0; height:auto; left:-60%; right:auto; width:60%;
  background:linear-gradient(100deg, transparent, rgb(255 226 180 / .55), transparent); transform:translateX(0); opacity:0; }
${TITLE} .sf-trig__motes { opacity:0; transform:translate(-50%, -50%); will-change:transform, opacity; }
${TITLE} .sf-trig__motes::before { content:""; position:absolute; left:20%; top:12%; width:2px; height:2px; border-radius:50%;
  background:rgb(255 214 150 / .9);
  box-shadow:28px 34px rgb(255 214 150 / .7), 64px 12px rgb(255 200 130 / .6), 96px 70px rgb(255 224 170 / .8),
    132px 28px rgb(255 200 130 / .5), 150px 96px rgb(255 214 150 / .7), 188px 52px rgb(255 224 170 / .6),
    210px 120px rgb(255 200 130 / .5), 42px 118px rgb(255 214 150 / .6), 118px 150px rgb(255 224 170 / .5),
    170px 178px rgb(255 200 130 / .4), 236px 84px rgb(255 214 150 / .5), 76px 190px rgb(255 224 170 / .4); }

/* the title entrance: the bay is dark, the tube lamp strikes (two tubes, a beat apart), its light lands on
   the shutter and the tag, the hull's running lights come up nose to tail, the winch takes up its slack */
${IGNITE} .sf-trig__shade { animation:sf-trig-shade .62s linear .08s both; }
${IGNITE} .sf-trig__tube { animation:sf-trig-strike .5s linear calc(.1s + var(--i) * .11s) both; }
${IGNITE} .sf-trig__pool { animation:sf-trig-pool .7s ${EASE} .34s both; }
${IGNITE} .sf-trig__nav { animation:sf-trig-nav .42s ${EASE} calc(.62s + var(--i) * .09s) both; }
${IGNITE} .sf-trig__mast { animation:sf-trig-nav .42s ${EASE} .7s both; }
${IGNITE} .sf-trig__drum > .sf-trig__glint { animation:sf-trig-take-up .5s steps(3, jump-end) .86s both; }
${IGNITE} .sf-trig__gear > .sf-trig__glint { animation:sf-trig-glint .5s ${EASE} 1.02s both; }
${IGNITE} .sf-trig__motes { animation:sf-trig-drift 6.5s ${EASE} .5s both; }
/* the spray tag goes on as the light reaches it: the tag's one spray gesture (brand-mark.css), once */
${IGNITE} .sf-mark--title { animation:sf-mark-spray .7s cubic-bezier(.2, .7, .2, 1) .3s both; }
${IGNITE_CALM} .sf-trig__shade { animation:sf-trig-shade-calm .5s ${EASE} .05s both; }
${IGNITE_CALM} .sf-trig__tube { animation:sf-trig-rise .5s ${EASE} calc(.08s + var(--i) * .08s) both; }
${IGNITE_CALM} .sf-trig__nav, ${IGNITE_CALM} .sf-trig__mast { animation:sf-trig-rise .4s ${EASE} .4s both; }
/* the idle beat: one turn of the plate's own drift (36 s). The winch ticks one tooth, the motes move in the
   lamp's light, the tube hums once. Quiet, then nothing until the next turn. The a/b pair restarts the
   envelope without a style flush. */
${MOTION} ${TITLE}[data-title-beat] .sf-trig__drum > .sf-trig__glint { animation:sf-trig-tick-a .34s ${SNAP} both; }
${MOTION} ${TITLE}[data-title-beat="b"] .sf-trig__drum > .sf-trig__glint { animation-name:sf-trig-tick-b; }
${MOTION} ${TITLE}[data-title-beat] .sf-trig__gear > .sf-trig__glint { animation:sf-trig-glint-a .6s ${EASE} .06s both; }
${MOTION} ${TITLE}[data-title-beat="b"] .sf-trig__gear > .sf-trig__glint { animation-name:sf-trig-glint-b; }
${MOTION} ${TITLE}[data-title-beat] .sf-trig__motes { animation:sf-trig-drift-a 5.5s ${EASE} both; }
${MOTION} ${TITLE}[data-title-beat="b"] .sf-trig__motes { animation-name:sf-trig-drift-b; }
html:not(.sf-reduce-flash):not(.sf-reduce-motion) ${TITLE}[data-title-beat] .sf-trig__tube[style*="--i:1"] { animation:sf-trig-hum-a .4s linear both; }
html:not(.sf-reduce-flash):not(.sf-reduce-motion) ${TITLE}[data-title-beat="b"] .sf-trig__tube[style*="--i:1"] { animation-name:sf-trig-hum-b; }

@keyframes sf-trig-shade { 0% { opacity:1; } 18% { opacity:.42; } 26% { opacity:.86; } 40% { opacity:.2; } 48% { opacity:.5; } 100% { opacity:0; } }
@keyframes sf-trig-shade-calm { from { opacity:1; } to { opacity:0; } }
@keyframes sf-trig-strike { 0% { opacity:0; } 12% { opacity:1; } 20% { opacity:.12; } 34% { opacity:.95; } 42% { opacity:.3; } 60% { opacity:1; } 100% { opacity:.42; } }
@keyframes sf-trig-rise { from { opacity:0; } }
@keyframes sf-trig-pool { from { opacity:0; transform:translate(-50%, -50%) scale(.82); } }
@keyframes sf-trig-nav { 0% { opacity:0; } 40% { opacity:.95; } 100% { opacity:.5; } }
@keyframes sf-trig-take-up { from { transform:translateY(-300%); } to { transform:translateY(0); } }
@keyframes sf-trig-tick-a { from { transform:translateY(0); } to { transform:translateY(100%); } }
@keyframes sf-trig-tick-b { from { transform:translateY(100%); } to { transform:translateY(0); } }
@keyframes sf-trig-glint { 0% { opacity:0; transform:translateX(0); } 30% { opacity:1; } 100% { opacity:0; transform:translateX(270%); } }
@keyframes sf-trig-glint-a { 0% { opacity:0; transform:translateX(0); } 30% { opacity:.8; } 100% { opacity:0; transform:translateX(270%); } }
@keyframes sf-trig-glint-b { 0% { opacity:0; transform:translateX(0); } 30% { opacity:.8; } 100% { opacity:0; transform:translateX(270%); } }
@keyframes sf-trig-drift { 0% { opacity:0; transform:translate(-50%, -50%); } 30% { opacity:.55; } 100% { opacity:0; transform:translate(calc(-50% + 22px), calc(-50% + 30px)); } }
@keyframes sf-trig-drift-a { 0% { opacity:0; transform:translate(-50%, -50%); } 40% { opacity:.4; } 100% { opacity:0; transform:translate(calc(-50% + 16px), calc(-50% + 22px)); } }
@keyframes sf-trig-drift-b { 0% { opacity:0; transform:translate(-50%, -50%); } 40% { opacity:.4; } 100% { opacity:0; transform:translate(calc(-50% + 16px), calc(-50% + 22px)); } }
@keyframes sf-trig-hum-a { 0%, 100% { opacity:.42; } 30% { opacity:.26; } 50% { opacity:.5; } }
@keyframes sf-trig-hum-b { 0%, 100% { opacity:.42; } 30% { opacity:.26; } 50% { opacity:.5; } }

/* ── FX-52 · THE DOORS ─────────────────────────────────────────────────────────────────────── */
/* the response layer: the threshold box (a size container), and in it the map, a box of the picture's own
   aspect laid cover and centred with the picture's own zoom and pointer lean, so it stays registered */
${DOOR} > .of-door__art { container-type:size; }
${DOOR} .of-door__rig { position:absolute; inset:0; overflow:hidden; pointer-events:none; }
${DOOR} .of-door__map { position:absolute; left:50%; top:50%; display:block; container-type:size;
  width:max(100cqw, 100cqh * ${BAY_W} / ${BAY_H}); aspect-ratio:${BAY_W} / ${BAY_H};
  transform:translate(-50%, -50%) translate(calc(var(--px, 0) * -7px), calc(var(--py, 0) * -5px)) scale(1.06);
  transition:transform .4s ${EASE}; }
${AWAKE} .of-door__map { transform:translate(-50%, -50%) translate(calc(var(--px, 0) * -7px), calc(var(--py, 0) * -5px)) scale(1.1); }
html.sf-reduce-motion ${DOOR} .of-door__map { transition:none; transform:translate(-50%, -50%) scale(1.06); }
html.sf-reduce-motion ${AWAKE} .of-door__map { transform:translate(-50%, -50%) scale(1.06); }
${DOOR} .of-door__map > * { position:absolute; display:block; pointer-events:none; opacity:0; }

/* SWARM — the bay loads like a spring: the threshold compresses onto its sill, the pawl drops and seats in
   the lintel with the lamp bar's flare, and a run of light goes down the launch lane into the furnace door,
   which answers. Awake keeps the pawl seated and the lamp lit. */
${DOOR}[data-door="swarm"] .of-door__tooth { position:absolute; left:50%; top:0; width:24px; height:10px; display:block; z-index:2;
  background:linear-gradient(rgb(255 226 160), rgb(242 185 80)); box-shadow:0 0 6px rgb(${AMBER} / .7);
  clip-path:polygon(0 0, 100% 0, 78% 100%, 22% 100%);
  transform:translate(-50%, -110%); opacity:.0; transition:transform .12s ${EASE}, opacity .12s ${EASE}; }
${DOOR}[data-door="swarm"] .of-door__lamp { position:absolute; left:33%; width:34%; top:5px; height:4px; display:block; z-index:2;
  background:rgb(255 236 196); box-shadow:0 0 10px 2px rgb(${AMBER} / .75), 0 6px 22px 4px rgb(${AMBER} / .3);
  opacity:0; transition:opacity .2s ${EASE}; }
${AWAKE}[data-door="swarm"] .of-door__tooth { transform:translate(-50%, 0); opacity:1; }
html.sf-reduce-motion ${DOOR} :is(.of-door__tooth, .of-door__lamp) { transition:none; }
${AWAKE}[data-door="swarm"] .of-door__lamp { opacity:.55; }
/* the current: two beads of light run down the jambs from the seated pawl to the hazard sill, which takes it */
${DOOR}[data-door="swarm"] .of-door__rail { position:absolute; top:14px; width:6px; height:30px; display:block; z-index:2; opacity:0;
  background:linear-gradient(rgb(255 210 130 / 0), rgb(255 250 232) 70%, rgb(255 214 140));
  box-shadow:0 6px 10px rgb(${AMBER} / .8); border-radius:3px; }
${DOOR}[data-door="swarm"] .of-door__rail--l { left:4px; }
${DOOR}[data-door="swarm"] .of-door__rail--r { right:4px; }
${DOOR}[data-door="swarm"] .of-door__sill { position:absolute; left:0; right:0; bottom:0; height:10px; display:block; z-index:2; opacity:0;
  background:rgb(255 236 180 / .75); box-shadow:0 0 16px 3px rgb(${AMBER} / .75); mix-blend-mode:screen; }
${DOOR}[data-door="swarm"] .of-door__bloom { width:34%; height:14%;
  background:radial-gradient(closest-side, rgb(255 255 245 / .9), rgb(255 228 160 / .55) 40%, transparent); transform:translate(-50%, -50%); }
${MOVING_AWAKE}[data-door="swarm"] > .of-door__art { animation:sf-door-load .42s ${EASE} both; transform-origin:50% 100%; }
${MOVING_AWAKE}[data-door="swarm"] .of-door__tooth { animation:sf-door-seat .3s ${SNAP} .1s both; }
${MOVING_AWAKE}[data-door="swarm"] .of-door__lamp { animation:sf-door-flare .5s ${EASE} .26s both; }
${MOVING_AWAKE}[data-door="swarm"] .of-door__rail { animation:sf-door-rail .36s cubic-bezier(.55, 0, .3, 1) .3s both; }
${MOVING_AWAKE}[data-door="swarm"] .of-door__sill { animation:sf-door-sill .5s ${EASE} .62s both; }
${MOVING_AWAKE}[data-door="swarm"] .of-door__bloom { animation:sf-door-bloom .7s ${EASE} .7s both; }
${CALM} ${AWAKE}[data-door="swarm"] :is(.of-door__lamp, .of-door__sill, .of-door__bloom) { animation:none; }

/* ADVENTURE — a route runs over the station's lit points, beacon to crown to the crane's load, and comes
   down to the quay gate, where its marker settles. Awake keeps the route and the marker lit. */
${DOOR}[data-door="adventure"] .of-door__leg { height:2px; margin-top:-1px; transform-origin:0 50%;
  transform:rotate(var(--ang)) scaleX(1);
  background:linear-gradient(90deg, rgb(${CYAN} / .4), rgb(${CYAN} / .95));
  box-shadow:0 0 6px rgb(${CYAN} / .6); }
${DOOR}[data-door="adventure"] .of-door__way { width:9px; height:9px; margin:-4.5px 0 0 -4.5px; border-radius:50%;
  background:rgb(236 252 255); box-shadow:0 0 0 2px rgb(${CYAN} / .5), 0 0 10px rgb(${CYAN} / .8); }
${DOOR}[data-door="adventure"] .of-door__gate { width:34px; height:26px; margin:-13px 0 0 -17px;
  background:
    linear-gradient(rgb(${CYAN}), rgb(${CYAN})) 0 0 / 9px 2px no-repeat, linear-gradient(rgb(${CYAN}), rgb(${CYAN})) 0 0 / 2px 8px no-repeat,
    linear-gradient(rgb(${CYAN}), rgb(${CYAN})) 100% 0 / 9px 2px no-repeat, linear-gradient(rgb(${CYAN}), rgb(${CYAN})) 100% 0 / 2px 8px no-repeat,
    linear-gradient(rgb(${CYAN}), rgb(${CYAN})) 0 100% / 9px 2px no-repeat, linear-gradient(rgb(${CYAN}), rgb(${CYAN})) 0 100% / 2px 8px no-repeat,
    linear-gradient(rgb(${CYAN}), rgb(${CYAN})) 100% 100% / 9px 2px no-repeat, linear-gradient(rgb(${CYAN}), rgb(${CYAN})) 100% 100% / 2px 8px no-repeat;
  filter:drop-shadow(0 0 4px rgb(${CYAN} / .9)); }
${AWAKE}[data-door="adventure"] .of-door__map > * { opacity:1; }
${AWAKE}[data-door="adventure"] .of-door__leg { opacity:.85; }
${MOVING_AWAKE}[data-door="adventure"] .of-door__leg { animation:sf-door-trace .2s cubic-bezier(.4, 0, .6, 1) calc(.08s + var(--i) * .19s) both; }
${MOVING_AWAKE}[data-door="adventure"] .of-door__way { animation:sf-door-way .3s ${SNAP} calc(.02s + var(--i) * .19s) both; }
${MOVING_AWAKE}[data-door="adventure"] .of-door__gate { animation:sf-door-gate .42s ${SNAP} .64s both; }

@keyframes sf-door-load { 0% { transform:none; } 34% { transform:scale(.988, .962); } 62% { transform:scale(1.003, 1.008); } 100% { transform:none; } }
@keyframes sf-door-seat { 0% { opacity:1; transform:translate(-50%, -110%); } 70% { transform:translate(-50%, 18%); } 100% { opacity:1; transform:translate(-50%, 0); } }
@keyframes sf-door-flare { 0% { opacity:0; } 22% { opacity:1; } 100% { opacity:.55; } }
@keyframes sf-door-rail { 0% { opacity:0; transform:translateY(0); } 15% { opacity:1; } 85% { opacity:1; }
  100% { opacity:0; transform:translateY(calc(100cqh - 54px)); } }
@keyframes sf-door-sill { 0% { opacity:0; } 25% { opacity:1; } 100% { opacity:0; } }
@keyframes sf-door-bloom { 0% { opacity:0; transform:translate(-50%, -50%) scale(.6); } 30% { opacity:.9; } 100% { opacity:0; transform:translate(-50%, -50%) scale(1.15); } }
@keyframes sf-door-trace { from { transform:rotate(var(--ang)) scaleX(0); } to { transform:rotate(var(--ang)) scaleX(1); } }
@keyframes sf-door-way { from { opacity:0; transform:scale(2.2); } to { opacity:1; transform:none; } }
@keyframes sf-door-gate { from { opacity:0; transform:scale(1.9); } to { opacity:1; transform:none; } }
`;
