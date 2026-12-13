// The Line Ratchet — the flight Cluster's Field Hardware instrument, in the seat the speed dial held.
//
// No m/s, no percentages: the Line's progress is a toothed ratchet sector. Every tooth is a share of
// the tonnage between this Line Class and the next (data/lineProgression.js LINE_CLASSES), lit in the
// class's own cable colour. The progression owner (systems/lineProgression.js) logs a hold's tonnage
// when the line lets go, so the ratchet winds on the release: the pawl steps along the teeth with one
// escapement click per tooth, and a class-up throws one ring and seats the next class's sector. The
// Line Class numeral sits at the hub. Inside the teeth an escapement arc of ticks is the boost charge;
// while the afterburner or the travel drive burns, the ticks run hot and the hub tag names it.
//
// The sector spans the same 240 degrees the dial swept, so its open foot keeps clear of the power
// keys below it. House style: neon clockwork on riveted plate — gear teeth and escapement ticks lit by
// neon, never a cockpit dashboard. Every motion honours html.sf-reduce-motion; a settled frame writes
// nothing.
import { ensureStyle } from '../kit/style.js';
import { setAttr, setClass, setCssVar, setText } from '../kit/bind.js';
import { svg, polar, arcD } from './svg.js';
import { createSpring, reducedMotion } from './motion.js';
import { LINE_CLASSES, LINE_CLASS_NAMES, lineClassForIndex } from '../../data/lineProgression.js';

const STYLE_ID = 'sf-orrery-line-ratchet-style';

export const LINE_RATCHET = Object.freeze({
  size: 244, c: 122, sweep: 240, teeth: 20, rTip: 104, rRoot: 90, rBezel: 115, rRivet: 115, rEscOut: 80, rEscIn: 72, escTicks: 12,
  rPlateIn: 64, rPlateOut: 120,
});
const { size: SIZE, c: C, sweep: SWEEP, teeth: TEETH, rTip: R_TIP, rRoot: R_ROOT, rBezel: R_BEZEL, rRivet: R_RIVET,
  rEscOut: R_ESC_OUT, rEscIn: R_ESC_IN, escTicks: ESC_TICKS, rPlateIn: R_PLATE_IN, rPlateOut: R_PLATE_OUT } = LINE_RATCHET;
const A0 = -SWEEP / 2;            // the sector's first tooth, lower left
const A1 = SWEEP / 2;             // its last, lower right
const PITCH = SWEEP / TEETH;
const toothAngle = (n) => A0 + n * PITCH;
// A ratchet click: quick, then still against the pawl.
const CLICK = Object.freeze({ k: 520, c: 44 });

const clamp01 = (n) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const f1 = (n) => (Math.round(n * 10) / 10).toString();
const pt = (r, deg) => polar(C, C, r, deg).map(f1).join(' ');
/** A closed ring sector between two radii: the plate the teeth are cut into. */
const sectorD = (rIn, rOut, a0, a1) => {
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${pt(rOut, a0)} A ${rOut} ${rOut} 0 ${large} 1 ${pt(rOut, a1)} L ${pt(rIn, a1)} A ${rIn} ${rIn} 0 ${large} 0 ${pt(rIn, a0)} Z`;
};
const groupT = (n) => String(Math.round(Math.max(0, n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/**
 * The ratchet's reading of the Line progression bag (state.lineProgression, the owner's mirror):
 * the class the line holds, the share of the tonnage to the next class, and that share in teeth.
 * The last class is a full sector with nothing left to wind.
 */
export function lineRatchetRead(bag, out = {}) {
  const logged = Math.max(0, Number(bag && bag.tonnageLoggedT) || 0);
  const cls = lineClassForIndex(bag && bag.classIndex);
  const next = cls.index < LINE_CLASSES.length ? lineClassForIndex(cls.index + 1) : null;
  const from = Number(cls.unlockTonnageT) || 0;
  const to = next ? Number(next.unlockTonnageT) || from : from;
  const progress = next ? clamp01((logged - from) / Math.max(1, to - from)) : 1;
  out.classIndex = cls.index;
  out.label = cls.label;
  out.name = (LINE_CLASS_NAMES[cls.index] && LINE_CLASS_NAMES[cls.index].name) || '';
  out.nextLabel = next ? next.label : '';
  out.progress = progress;
  out.teeth = Math.min(TEETH, Math.floor(progress * TEETH + 1e-9));
  out.toNextT = next ? Math.max(0, Math.ceil(to - logged)) : 0;
  out.color = (cls.hardware && cls.hardware.cableColor) || '#7bd7ff';
  return out;
}

/** The meter's words: the class, its name, and what is left to the next one. */
export function lineRatchetValueText(read) {
  if (!read) return 'Line class unknown';
  const head = `Line class ${read.label}${read.name ? `, ${read.name}` : ''}`;
  return read.nextLabel ? `${head}; ${groupT(read.toNextT)} tonnes held to class ${read.nextLabel}` : `${head}; the last class`;
}

const CSS = `
.orr-ratchet { position:absolute; width:${SIZE}px; height:${SIZE}px; pointer-events:none; isolation:isolate;
  --orr-ratchet-neon:#7bd7ff; --orr-lab:max(var(--sf-hud-fs-small, 14px), calc(14px / var(--orr-cluster-scale, 1))); }
/* the instrument's own pool of shade: a radial fade to nothing, never an edge */
.orr-ratchet::before { content:""; position:absolute; inset:8px; z-index:-1; border-radius:50%; pointer-events:none;
  background:radial-gradient(closest-side, rgb(3 9 14 / .58), rgb(3 9 14 / .42) 58%, rgb(3 9 14 / .12) 82%, transparent); }
.orr-ratchet__face { position:absolute; left:0; top:0; width:${SIZE}px; height:${SIZE}px; overflow:visible; }
/* The riveted plate the teeth are cut into: smoked gunmetal with a neon rim in the class's colour,
   so the unlit teeth and the escapement read on any floor (a lit Foundry deck as well as space). */
.orr-ratchet__plate { fill:rgb(7 13 19 / .8); stroke:rgb(0 0 0 / .55); stroke-width:1.2; stroke-linejoin:round; }
.orr-ratchet__plate-lip { fill:none; stroke:rgb(226 240 244 / .14); stroke-width:1; }
.orr-ratchet__rim-glow { fill:none; stroke:var(--orr-ratchet-neon); stroke-width:5; stroke-opacity:.16; stroke-linecap:round; }
.orr-ratchet__rim { fill:none; stroke:var(--orr-ratchet-neon); stroke-width:1.4; stroke-opacity:.7; stroke-linecap:round; }
.orr-ratchet__tooth { fill:rgb(226 240 244 / .12); stroke:rgb(226 240 244 / .5); stroke-width:1.1; stroke-linejoin:round; }
.orr-ratchet__tooth.is-lit { fill:var(--orr-ratchet-neon); fill-opacity:.88; stroke:var(--orr-ratchet-neon); stroke-opacity:1; }
.orr-ratchet__bloom { fill:none; stroke:var(--orr-ratchet-neon); stroke-width:6; stroke-opacity:0; stroke-linejoin:round; }
.orr-ratchet__bloom.is-lit { stroke-opacity:.26; }
.orr-ratchet__esc { stroke:rgb(226 240 244 / .22); stroke-width:3; stroke-linecap:butt; }
.orr-ratchet__esc.is-lit { stroke:#bfe9f4; }
.orr-ratchet.is-burning .orr-ratchet__esc.is-lit { stroke:#f6fdff; filter:drop-shadow(0 0 3px rgb(190 244 255 / .8)); }
.orr-ratchet__pawl { fill:rgb(240 236 224 / .94); stroke:rgb(3 9 14 / .75); stroke-width:1; }
.orr-ratchet__pulse { fill:none; stroke:var(--orr-ratchet-neon); stroke-width:3; opacity:0; transform-origin:${C}px ${C}px; }
.orr-ratchet__read { position:absolute; left:50%; top:calc(50% - 4px); transform:translate(-50%, -50%); display:flex; flex-direction:column;
  align-items:center; gap:2px; white-space:nowrap; }
.orr-ratchet .orr-label { font-size:var(--orr-lab); letter-spacing:.14em; text-transform:uppercase; color:rgb(226 240 244 / .78);
  text-shadow:0 0 1px rgb(3 4 7 / .95), 0 0 3px rgb(3 4 7 / .85), 0 0 9px rgb(3 4 7 / .6); }
/* The class numeral is a barred clock-dial figure: a neon plate with a rule above and below, so a
   lone I reads as a numeral and never as a stray tick. */
.orr-ratchet__numeral { display:inline-block; padding:2px .34em 1px; border-block:2px solid currentColor;
  font-family:var(--dp-face-numeral); font-weight:780; font-stretch:112%; line-height:1; letter-spacing:.06em;
  font-size:var(--dp-fs-read); color:var(--orr-ratchet-neon);
  box-shadow:0 -4px 10px -6px var(--orr-ratchet-neon), 0 4px 10px -6px var(--orr-ratchet-neon);
  text-shadow:0 0 12px color-mix(in srgb, var(--orr-ratchet-neon) 55%, transparent), 0 1px 2px rgb(3 4 7 / .8); }
.orr-ratchet__tag.is-burning { color:#f6fdff; }
html.sf-reduce-flash .orr-ratchet.is-burning .orr-ratchet__esc.is-lit { filter:none; }
`;

const el = (tag, cls, text) => {
  const node = globalThis.document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

/** One saw tooth: a ramp from the root up to the tip, then the steep face down — the pawl's catch. */
function toothD(i) {
  const a0 = toothAngle(i) + 0.8;
  const a1 = toothAngle(i + 1);
  return `M ${pt(R_ROOT, a0)} L ${pt(R_TIP, a1 - 2.2)} L ${pt(R_TIP + 1.2, a1 - 0.5)} L ${pt(R_ROOT, a1)} Z`;
}

/**
 * @returns {{ el: HTMLElement, size: number, update(d: {line?: object, boost?: number, boosting?: boolean, drive?: boolean}): void, arrive(): void, dispose(): void }}
 */
export function createLineRatchet({ visor = false } = {}) {
  ensureStyle(globalThis.document, STYLE_ID, CSS);
  const root = el('div', 'orr-ratchet orr-cluster__fade');
  if (visor) root.classList.add('orr-ratchet--visor');
  root.setAttribute('role', 'meter');
  root.setAttribute('aria-label', 'Line class');
  root.setAttribute('aria-valuemin', '0');
  root.setAttribute('aria-valuemax', String(TEETH));

  const s = svg('svg', { class: 'orr-svg orr-ratchet__face', viewBox: `0 0 ${SIZE} ${SIZE}`, 'aria-hidden': 'true' });
  root.appendChild(s);

  // ---- the riveted plate the teeth are cut into: a smoked sector, a neon bezel rim, rivets, and two
  //      stencil end-stops ----
  s.append(
    svg('path', { d: sectorD(R_PLATE_IN, R_PLATE_OUT, A0 - 6, A1 + 6), class: 'orr-ratchet__plate' }),
    svg('path', { d: arcD(C, C, R_PLATE_IN + 1, A0 - 5, A1 + 5), class: 'orr-ratchet__plate-lip' }),
    svg('path', { d: arcD(C, C, R_BEZEL, A0 - 4, A1 + 4), class: 'orr-ratchet__rim-glow' }),
    svg('path', { d: arcD(C, C, R_BEZEL, A0 - 4, A1 + 4), class: 'orr-ratchet__rim' }),
    svg('path', { d: arcD(C, C, R_BEZEL, -62, -18), fill: 'none', stroke: 'rgb(255 255 255 / .7)', 'stroke-width': 1.6, 'stroke-linecap': 'round' }),
    svg('path', { d: arcD(C, C, R_ROOT - 1, A0, A1), fill: 'none', stroke: 'rgb(226 240 244 / .26)', 'stroke-width': 1 }),
  );
  for (const a of [A0 - 4, A1 + 4]) {
    s.appendChild(svg('path', { d: `M ${pt(R_ROOT - 6, a)} L ${pt(R_BEZEL + 4, a)}`, stroke: 'rgb(226 240 244 / .6)', 'stroke-width': 2.4, 'stroke-linecap': 'round' }));
  }
  for (const a of [-100, -50, 0, 50, 100]) {
    const [x, y] = polar(C, C, R_RIVET, a);
    s.append(
      svg('circle', { cx: f1(x), cy: f1(y), r: 2.7, fill: 'rgb(20 28 34 / .95)', stroke: 'rgb(226 240 244 / .5)', 'stroke-width': 0.9 }),
      svg('circle', { cx: f1(x - 0.7), cy: f1(y - 0.7), r: 0.9, fill: 'rgb(255 255 255 / .65)' }),
    );
  }

  // ---- the teeth: unlit plate until the Line's tonnage winds them, then the class's neon ----
  const blooms = [];
  const teeth = [];
  const bloomG = svg('g');
  const toothG = svg('g');
  for (let i = 0; i < TEETH; i += 1) {
    const d = toothD(i);
    const bloom = svg('path', { d, class: 'orr-ratchet__bloom' });
    const tooth = svg('path', { d, class: 'orr-ratchet__tooth' });
    bloomG.appendChild(bloom);
    toothG.appendChild(tooth);
    blooms.push(bloom);
    teeth.push(tooth);
  }
  s.append(bloomG, toothG);

  // ---- the pawl: a hinged catch riding the teeth, drawn at twelve o'clock and turned to its tooth ----
  const pawl = svg('g', { class: 'orr-ratchet__pawlg' });
  const pawlBody = svg('path', {
    d: `M ${f1(C - 5)} ${f1(C - R_BEZEL + 2)} L ${f1(C + 6)} ${f1(C - R_BEZEL - 1)} L ${f1(C + 1.5)} ${f1(C - R_ROOT - 1)} Z`,
    class: 'orr-ratchet__pawl',
  });
  pawl.append(pawlBody, svg('circle', { cx: f1(C + 4), cy: f1(C - R_BEZEL), r: 2.6, fill: 'rgb(20 28 34 / .95)', stroke: 'rgb(240 236 224 / .85)', 'stroke-width': 1 }));
  s.appendChild(pawl);

  // ---- the escapement arc: the boost charge, twelve ticks inside the teeth ----
  const esc = [];
  for (let i = 0; i < ESC_TICKS; i += 1) {
    const a = A0 + (i + 0.5) * (SWEEP / ESC_TICKS);
    const tick = svg('path', { d: `M ${pt(R_ESC_IN, a)} L ${pt(R_ESC_OUT, a)}`, class: 'orr-ratchet__esc' });
    s.appendChild(tick);
    esc.push(tick);
  }

  // the class-up ring: thrown once when a new class seats
  const pulse = svg('path', { d: arcD(C, C, R_TIP + 5, A0, A1), class: 'orr-ratchet__pulse' });
  s.appendChild(pulse);

  // ---- the hub reading ----
  const read = el('div', 'orr-ratchet__read');
  const word = el('span', 'orr-label orr-ratchet__word', 'Line');
  const numeral = el('b', 'orr-ratchet__numeral', 'I');
  const tag = el('span', 'orr-label orr-ratchet__tag', '');
  read.append(word, numeral, tag);
  root.appendChild(read);

  // ---- state ----
  let shownClass = 0;
  let shownTeeth = -1;
  let litTeeth = -1;
  let lastEsc = -1;
  let lastReadKey = '';
  let underPawl = 0;
  // A reading is real once it comes from the progression bag. The HUD mounts (and arrives) before
  // the first frame that carries the bag — the worker view mirrors it a frame or two later — so
  // the first real reading seats silently, and the arrival run-up waits for it.
  let seated = false;
  let runUpOwed = false;
  const reading = {};

  const paintTeeth = (n) => {
    const lit = Math.max(0, Math.min(TEETH, n));
    if (lit === litTeeth) return;
    litTeeth = lit;
    for (let i = 0; i < TEETH; i += 1) {
      setClass(teeth[i], 'is-lit', i < lit);
      setClass(blooms[i], 'is-lit', i < lit);
    }
  };
  // the catch rocks on its own hinge as it drops into the next tooth
  pawlBody.style.transformOrigin = `${f1(C + 4)}px ${f1(C - R_BEZEL)}px`;
  const click = () => {
    if (reducedMotion() || typeof pawlBody.animate !== 'function') return;
    pawlBody.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(-9deg)', offset: 0.3 }, { transform: 'rotate(0deg)' }],
      { duration: 130, easing: 'cubic-bezier(.2, .9, .3, 1)' });
  };
  // The pawl steps along the sector as the Line winds: its position is a count of teeth. A tooth
  // lights as the pawl passes it — one escapement click each — and never past the real reading, so
  // the spring's settle cannot flash a tooth the Line has not earned.
  const step = createSpring({ value: 0, preset: CLICK, onUpdate: (pos) => {
    setAttr(pawl, 'transform', `rotate(${f1(toothAngle(Math.max(0, Math.min(TEETH, pos))))} ${C} ${C})`);
    const passed = Math.max(0, Math.min(shownTeeth, Math.floor(pos + 0.02)));
    if (passed > underPawl) click();
    underPawl = passed;
    paintTeeth(passed);
  } });

  const throwRing = () => {
    if (reducedMotion() || typeof pulse.animate !== 'function'
      || globalThis.document?.documentElement?.classList.contains('sf-reduce-flash')) return;
    pulse.animate([{ opacity: 0.9, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.22)' }], { duration: 720, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    if (typeof numeral.animate === 'function') {
      numeral.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 460, easing: 'cubic-bezier(.34, 1.36, .64, 1)' });
    }
  };

  /** The self-test: the pawl runs up from the first tooth, clicking, onto the real reading. */
  const runUp = () => {
    if (reducedMotion() || shownTeeth <= 0) return;
    underPawl = 0;
    step.set(0, { instant: true });
    step.set(shownTeeth);
  };

  /** `line` is the progression bag ({ classIndex, tonnageLoggedT }); the ratchet only reads it. */
  function update({ line = null, boost = 0, boosting = false, drive = false } = {}) {
    const r = lineRatchetRead(line, reading);
    const real = !!line;
    const firstReal = real && !seated;
    if (r.classIndex !== shownClass || firstReal) {
      // Only a class change between two real readings is a class-up worth a ring; the first real
      // reading (or one after the bag went missing) seats whatever class it carries, quietly.
      const up = seated && real && r.classIndex > shownClass;
      seated = real;
      shownClass = r.classIndex;
      setText(numeral, r.label);
      setCssVar(root, '--orr-ratchet-neon', r.color);
      // a new class is a new sector: it seats where its own tonnage already stands
      shownTeeth = r.teeth;
      underPawl = r.teeth;
      step.set(r.teeth, { instant: true });
      if (up) throwRing();
      if (firstReal && runUpOwed) {
        runUpOwed = false;
        runUp();
      }
    } else if (r.teeth !== shownTeeth) {
      const back = r.teeth < shownTeeth;
      shownTeeth = r.teeth;
      // the Line only winds forward; a smaller reading (a reload) seats at once
      step.set(r.teeth, { instant: back });
    }
    const escLit = Math.round(clamp01(Number(boost) || 0) * ESC_TICKS);
    if (escLit !== lastEsc) {
      lastEsc = escLit;
      for (let i = 0; i < ESC_TICKS; i += 1) setClass(esc[i], 'is-lit', i < escLit);
    }
    const burning = drive === true || boosting === true;
    setClass(root, 'is-burning', burning);
    setClass(tag, 'is-burning', burning);
    setText(tag, drive ? 'Drive' : boosting ? 'Boost' : r.name);
    const readKey = `${r.classIndex}:${r.toNextT}`;
    if (readKey !== lastReadKey) {
      lastReadKey = readKey;
      setAttr(root, 'aria-valuenow', String(r.teeth));
      setAttr(root, 'aria-valuetext', lineRatchetValueText(r));
    }
  }

  /** The arrival self-test. Owed until the first real reading lands, then played on it. */
  function arrive() {
    if (seated) runUp();
    else runUpOwed = true;
  }

  return {
    el: root,
    size: SIZE,
    update,
    arrive,
    dispose() { step.stop(); },
  };
}
