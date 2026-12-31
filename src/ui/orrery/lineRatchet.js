// The Line Ratchet — the flight Cluster's Field Hardware instrument, in the seat the speed dial held.
//
// No m/s, no percentages: the Line's progress is a toothed ratchet sector. Every tooth is a share of
// the tonnage between this Line Class and the next (data/lineProgression.js LINE_CLASSES), lit in the
// class's own cable colour. The progression owner (systems/lineProgression.js) logs a hold's tonnage
// when the line lets go, so the ratchet winds on the release: the pawl steps along the teeth with one
// escapement click per tooth, and a class-up throws one ring and seats the next class's sector. The
// Line Class numeral sits at the hub. Inside the teeth is the boost tank, cut into one notch for each kick it
// holds: a full notch is a full kick, and the one still filling is dim, because a press on it is weak.
// A fitted burner has its own thin arc under them. While boost or the travel drive burns, the notches run hot and
// the hub tag names it.
//
// The sector spans the same 240 degrees the dial swept, so its open foot keeps clear of the power
// keys below it. House style: neon clockwork on riveted plate — gear teeth and boost notches lit by
// neon, never a cockpit dashboard. Every motion honours html.sf-reduce-motion; a settled frame writes
// nothing.
import { ensureStyle } from '../kit/style.js';
import { clearAttr, setAttr, setClass, setCssVar, setText } from '../kit/bind.js';
import { svg, polar, arcD } from './svg.js';
import { createSpring, reducedMotion } from './motion.js';
import { LINE_CLASSES, LINE_CLASS_NAMES, lineClassForIndex } from '../../data/lineProgression.js';

const STYLE_ID = 'sf-orrery-line-ratchet-style';

export const LINE_RATCHET = Object.freeze({
  size: 244, c: 122, sweep: 240, teeth: 20, rTip: 104, rRoot: 90, rBezel: 115, rEscOut: 81, rEscIn: 71,
  rPlateIn: 62, rPlateOut: 120, rBurner: 66, notchGap: 9, notchSteps: 8,
});
const { size: SIZE, c: C, sweep: SWEEP, teeth: TEETH, rTip: R_TIP, rRoot: R_ROOT, rBezel: R_BEZEL,
  rEscOut: R_ESC_OUT, rEscIn: R_ESC_IN, rPlateIn: R_PLATE_IN, rPlateOut: R_PLATE_OUT,
  rBurner: R_BURNER, notchGap: NOTCH_GAP, notchSteps: NOTCH_STEPS } = LINE_RATCHET;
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
  if (!read) return 'Rope class unknown';
  const head = `Rope class ${read.label}${read.name ? `, ${read.name}` : ''}`;
  return read.nextLabel ? `${head}; ${groupT(read.toNextT)} tonnes held to class ${read.nextLabel}` : `${head}; the last class`;
}

const buildStyles = () => `
.orr-ratchet { position:absolute; width:${SIZE}px; height:${SIZE}px; pointer-events:none; isolation:isolate;
  --orr-ratchet-neon:var(--flight-paper,#e5edf0); --orr-lab:max(var(--sf-hud-fs-small, 14px), calc(14px / var(--orr-cluster-scale, 1))); }
.orr-ratchet__face { position:absolute; inset:0; width:100%; height:100%; overflow:visible; shape-rendering:geometricPrecision; }
.orr-ratchet__plate { fill:rgb(3 10 16 / .65); }
.orr-ratchet__rim { fill:none; stroke:var(--orr-ratchet-neon); stroke-width:2; stroke-opacity:.38; }
.orr-ratchet__tooth { fill:rgb(188 211 210 / .35); }
.orr-ratchet__tooth.is-lit { fill:var(--orr-ratchet-neon); }
.orr-ratchet__notch { fill:rgb(188 211 210 / .18); }
.orr-ratchet__boost { fill:var(--visor-ice,#a9edf4); }
.orr-ratchet__boost.is-part { fill:color-mix(in srgb, var(--visor-ice,#a9edf4) 52%, transparent); }
.orr-ratchet__burner { fill:none; stroke:rgb(188 211 210 / .18); stroke-width:3; }
.orr-ratchet__burner--lit { stroke:var(--dp-lamp-hot,#ffd98c); }
.orr-ratchet__burner[hidden] { display:none; }
html:not(.sf-reduce-motion) .orr-ratchet__boost { transition:fill 110ms ease-out; }
.orr-ratchet.is-burning .orr-ratchet__boost { fill:var(--dp-lamp-hot,#ffd98c); }
.orr-ratchet.is-burning .orr-ratchet__boost.is-part { fill:color-mix(in srgb, var(--dp-lamp-hot,#ffd98c) 52%, transparent); }
.orr-ratchet__pawl { fill:rgb(240 236 224 / .94); stroke:rgb(3 9 14 / .75); stroke-width:1; }
.orr-ratchet__pulse { fill:none; stroke:var(--orr-ratchet-neon); stroke-width:3; opacity:0; transform-origin:${C}px ${C}px; }
.orr-ratchet__read { position:absolute; inset:0; justify-content:center; display:flex; flex-direction:column;
  align-items:center; gap:2px; white-space:nowrap; }
.orr-ratchet .orr-label { font-size:var(--orr-lab); letter-spacing:.08em; text-transform:uppercase; color:rgb(226 240 244 / .78);
  text-shadow:0 0 1px rgb(3 4 7 / .95), 0 0 3px rgb(3 4 7 / .85), 0 0 9px rgb(3 4 7 / .6); }
/* The class numeral is a barred clock-dial figure: a neon plate with a rule above and below, so a
   lone I reads as a numeral and never as a stray tick. */
.orr-ratchet__numeral { display:inline-block; padding:2px .34em 1px; border-block:1px solid currentColor;
  font-family:var(--dp-face-numeral); font-weight:780; font-stretch:112%; line-height:1; letter-spacing:.06em;
  font-size:var(--dp-fs-read); color:var(--orr-ratchet-neon);
  text-shadow:none; }
.orr-ratchet__tag.is-burning { color:#f6fdff; }
`;

const el = (tag, cls, text) => {
  const node = globalThis.document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

// Curved lands share one pitch and concentric edges. At the smallest seat a
// sawtooth tip was less than a pixel wide. Leave a wider gap every fifth step.
function toothD(i) {
  return sectorD(R_ROOT, R_TIP, toothAngle(i) + (i % 5 ? .8 : 2), toothAngle(i + 1) - .8);
}

/**
 * @returns {{ el: HTMLElement, size: number, update(d: {line?: object, boost?: number, kicks?: number, burner?: number|null, boosting?: boolean, drive?: boolean}): void, arrive(): void, dispose(): void }}
 */
export function createLineRatchet({ visor = false } = {}) {
  ensureStyle(globalThis.document, STYLE_ID, buildStyles);
  const root = el('div', 'orr-ratchet orr-cluster__fade');
  if (visor) root.classList.add('orr-ratchet--visor');
  root.setAttribute('role', 'meter');
  root.setAttribute('aria-label', 'Rope class');
  root.setAttribute('aria-valuemin', '0');
  root.setAttribute('aria-valuemax', String(TEETH));

  const s = svg('svg', { class: 'orr-svg orr-ratchet__face', viewBox: `0 0 ${SIZE} ${SIZE}`, 'aria-hidden': 'true' });
  root.appendChild(s);

  s.append(
    svg('path', { d: sectorD(R_PLATE_IN, R_PLATE_OUT, A0 - 4, A1 + 4), class: 'orr-ratchet__plate' }),
    svg('path', { d: arcD(C, C, R_BEZEL, A0, A1), class: 'orr-ratchet__rim' }),
  );
  for (let i = 0; i <= TEETH; i += 5) {
    const a = toothAngle(i);
    s.appendChild(svg('path', { d: 'M ' + pt(R_TIP + 3, a) + ' L ' + pt(R_PLATE_OUT, a),
      stroke: 'var(--orr-ratchet-neon)', 'stroke-width': 3 }));
  }
  const teeth = [];
  for (let i = 0; i < TEETH; i += 1) {
    const tooth = svg('path', { d: toothD(i), class: 'orr-ratchet__tooth' });
    s.appendChild(tooth);
    teeth.push(tooth);
  }

  // ---- the pawl: a hinged catch riding the teeth, drawn at twelve o'clock and turned to its tooth ----
  const pawl = svg('g', { class: 'orr-ratchet__pawlg' });
  const pawlBody = svg('path', {
    d: `M ${f1(C - 5)} ${f1(C - R_BEZEL + 2)} L ${f1(C + 6)} ${f1(C - R_BEZEL - 1)} L ${f1(C + 1.5)} ${f1(C - R_ROOT - 1)} Z`,
    class: 'orr-ratchet__pawl',
  });
  pawl.append(pawlBody, svg('circle', { cx: f1(C + 4), cy: f1(C - R_BEZEL), r: 2.6, fill: 'rgb(20 28 34 / .95)', stroke: 'rgb(240 236 224 / .85)', 'stroke-width': 1 }));
  s.appendChild(pawl);

  // ---- the boost tank: one solid notch per kick inside the teeth ----
  const tank = s.appendChild(svg('g'));
  let notches = [];
  let shownKicks = -1;
  const notchD = (n, share) => {
    const width = SWEEP / notches.length, from = A0 + n * width + NOTCH_GAP / 2;
    return share > 0 ? sectorD(R_ESC_IN, R_ESC_OUT, from, from + share * (width - NOTCH_GAP)) : '';
  };
  const cutNotches = (kicks) => {
    shownKicks = kicks;
    tank.replaceChildren();
    notches = Array.from({ length: kicks || 1 });
    notches = notches.map((_, n) => {
      tank.appendChild(svg('path', { d: notchD(n, 1), class: 'orr-ratchet__notch' }));
      return tank.appendChild(svg('path', { class: 'orr-ratchet__boost' }));
    });
  };
  const burnerArcs = ['orr-ratchet__burner', 'orr-ratchet__burner orr-ratchet__burner--lit'].map((name) => s.appendChild(
    svg('path', { d: arcD(C, C, R_BURNER, A0 + NOTCH_GAP / 2, A1 - NOTCH_GAP / 2), class: name, pathLength: 100 })));
  for (const arc of burnerArcs) setAttr(arc, 'hidden', '');
  let lastBurner = null;

  // the class-up ring: thrown once when a new class seats
  const pulse = svg('path', { d: arcD(C, C, R_TIP + 5, A0, A1), class: 'orr-ratchet__pulse' });
  s.appendChild(pulse);

  // ---- the hub reading ----
  const read = el('div', 'orr-ratchet__read');
  const word = el('span', 'orr-label orr-ratchet__word', 'Rope');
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
  function update({ line = null, boost = 0, kicks = 0, burner = null, boosting = false, drive = false } = {}) {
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
    if (kicks !== shownKicks) {
      cutNotches(kicks);
      lastEsc = -1;
    }
    // Whole kicks are bright. The one still filling is dim, and looks full only when it is.
    const eighths = Math.floor(clamp01(Number(boost) || 0) * notches.length * NOTCH_STEPS + 1e-6);
    if (eighths !== lastEsc) {
      lastEsc = eighths;
      notches.forEach((fill, n) => {
        const share = clamp01(eighths / NOTCH_STEPS - n);
        setAttr(fill, 'd', notchD(n, share));
        setClass(fill, 'is-part', share < 1 && shownKicks > 0);
      });
    }
    const wound = burner === null || burner === undefined ? null : Math.round(clamp01(burner) * 60);
    if (wound !== lastBurner) {
      lastBurner = wound;
      for (const arc of burnerArcs) { if (wound === null) setAttr(arc, 'hidden', ''); else clearAttr(arc, 'hidden'); }
      if (wound !== null) setAttr(burnerArcs[1], 'stroke-dasharray', `${f1(wound / 0.6)} 200`);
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
