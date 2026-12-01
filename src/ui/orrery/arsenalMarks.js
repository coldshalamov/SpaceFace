// Every arsenal mark, drawn in the instrument hand (insignia.js) on the 24 grid.
//
// A mark shows what its item DOES. A field acts on loose bodies, so it is drawn as what it does to a
// dial ring; a bomb is a case with its payload inside; a power is a dial or a pointer. Marks in one
// family share one construction so the eye sorts them before it reads a word.
//
// Nothing here is typed by eye. The set this replaces was, and it drew off-centre rings, guessed
// curves (the old tar and plasma were blobs) and one flat stroke for everything.
//
// `MARKS` is the recipe for each mark; `markParts` is the mark itself, cut on first use and kept.
import { insignia, LINE } from './insignia.js';

const { structure: S, form: F, hairline: H } = LINE;
/** How a mark is cut; `markParts` cuts it the first time something asks for it. */
const mark = (draw, cx = 12, cy = 12) => ({ draw, cx, cy });
const cut = new Map();
/**
 * A mark's parts. The whole set costs about 10 ms to cut and no screen shows all of it, so each mark
 * is cut once, on its first use, and kept — the flight HUD's seven cost well under a millisecond.
 */
export function markParts(key) {
  let parts = cut.get(key);
  if (!parts) {
    const spec = MARKS[key];
    if (!spec) return null;
    const pen = insignia(spec.cx, spec.cy);
    spec.draw(pen);
    parts = pen.parts;
    cut.set(key, parts);
  }
  return parts;
}
/** A hull seen from above, pointing along its tip: the silhouette every ship mark uses. */
const HULL = (tip, span, waist, tail) => [tip, [tip[0] + span, tail], [tip[0], waist], [tip[0] - span, tail]];
/** The same point turned a quarter round the mark's centre. */
const quarter = ([x, y]) => [24 - y, x];

export const MARKS = Object.freeze({
  // ---- Fields: each is what it does to a ring of loose bodies ---------------------------------
  // Pull: the ring's pieces and four arrows fall inward onto one solid point.
  well: mark((p) => {
    p.dot(12, 12, 1.9);
    p.repeat(4, (a) => p.arrow(a, 9.8, 3.7, { head: 2.5, half: 1.65, weight: F }));
    p.repeat(4, (a) => p.arc(9.8, a - 30, a + 30, H), { rot: 45 });
  }),
  // Shove: a hollow origin throws four arrows out through its own shock ring.
  repulsor: mark((p) => {
    p.hollow(12, 12, 2.5, S);
    p.repeat(4, (a) => p.arrow(a, 4.9, 9.8, { head: 2.6, half: 1.7, weight: F }));
    p.repeat(4, (a) => p.arc(7.4, a - 24, a + 24, H), { rot: 45 });
  }),
  // Pin: the Hand — a needle staked through a collar, held by two pinion arcs.
  seed: mark((p) => {
    p.point(0, -4.4, 9.8, 1.9, { waist: 0.4 });
    p.arc(7, 62, 118, H); p.arc(7, 242, 298, H);
    p.hollow(12, 12, 3.2, S);
  }),
  // Plow: a solid blade with two waves ahead of it, sweeping debris up before it.
  cone: mark((p) => {
    p.poly([[3.4, 21.6], [12, 15.7], [20.6, 21.6], [18.8, 21.6], [12, 17.7], [5.2, 21.6]]);
    p.line([[4.4, 16.2], [12, 11], [19.6, 16.2]], F);
    p.line([[6.9, 9.8], [12, 6.3], [17.1, 9.8]], H);
    p.dot(4.6, 6.4, 1); p.dot(19.4, 6.4, 1);
  }),
  // Scoop: a solid sheet with three streams tapering into it.
  skim: mark((p) => {
    p.poly([[3, 14.8], [21, 14.8], [17, 20.8], [7, 20.8]]);
    p.at_(12, 12, (q) => q.leaf(180, -8.6, -0.3, 1.15, { waist: -8.6 }));
    p.at_(7.2, 12, (q) => q.leaf(180, -6, -0.6, 0.9, { waist: -6 }));
    p.at_(16.8, 12, (q) => q.leaf(180, -6, -0.6, 0.9, { waist: -6 }));
  }),
  // Snare: an anchor, its orbit, and a caught body dragging a trail round it.
  snare: mark((p) => {
    p.ring(7.4, H);
    p.trail(7.4, 40, 124, 1.45, 0.15);
    p.dot(12, 12, 1.7);
    p.hollow(12, 4.6, 1.9, S);
  }),

  // ---- Powers: the verbs of the Line, the drive and the instruments ----------------------------
  // Charge: a cased charge about to blow — a lit core, four sparks. The lamp and rays above the case
  // are the cluster's blink hooks.
  charge: mark((p) => {
    p.case(8.6, 2.6);
    p.dot(12, 12, 1.7);
    p.repeat(4, (a) => p.line([p.at(3.6, a), p.at(6.6, a)], S), { rot: 45 });
    p.dot(12, 1.9, 1.2, { class: 'arsenal-fuse-lamp' });
    p.stroke('M9.4 1.9H7.4 M14.6 1.9H16.6', F, { class: 'arsenal-fuse-rays' });
  }),
  // Detonate: a burst — four heavy rays and four fine ones out of one point.
  detonate: mark((p) => {
    p.dot(12, 12, 1.7);
    p.rays(8, 3.4, 9.8, { every: 2, far: 7, weight: S, minorWeight: H });
  }),
  // Line: a reel, a taut line, and an open hook hanging from its eye.
  massline: mark((p) => {
    const rx = 5.6, ry = 18.4, ex = 16.4, ey = 4.8, len = Math.hypot(ex - rx, ey - ry), ux = (ex - rx) / len, uy = (ey - ry) / len;
    p.hollow(rx, ry, 2.5, S); p.dot(rx, ry, 0.9);
    p.line([[rx + ux * 2.5, ry + uy * 2.5], [ex - ux * 1.05, ey - uy * 1.05]], F);
    p.hollow(ex, ey, 1.05, F);
    p.stroke(`M${ex} ${ey + 1.05}V12.8` + p.arcD(3, 90, 270, [ex - 3, 12.8]).replace('M', 'L') + 'V11.2', S);
    p.line([[ex - 6, 11.2], [ex - 5, 10.3]], F);
  }),
  // Travel drive: two chevrons building to the latch bar that holds the speed.
  travel: mark((p) => {
    p.line([[4.4, 7.6], [8.8, 12], [4.4, 16.4]], H);
    p.line([[9.6, 6.4], [15.2, 12], [9.6, 17.6]], S);
    p.line([[19.6, 4], [19.6, 20]], S);
  }),
  // Scan: a radar quarter — three returns fading out, the sweep a tapered hand, one blip.
  scan: mark((p) => {
    p.arc(5.6, 0, 90, S); p.arc(9.8, 0, 90, F); p.arc(14, 0, 90, H);
    p.leaf(45, 2.9, 11.9, 1.05, { waist: 3.2 });
    p.hollow(...p.at(9.8, 24), 1.05, F);
    p.dot(5, 19, 1.35);
  }, 5, 19),
  // Slow: a watch — graduated bezel, a long hand, a short one.
  time: mark((p) => {
    p.ring(9.4, S);
    p.ticks(9.4, 12, { every: 3, len: 1.1, majorLen: 2.2 });
    p.leaf(0, -2.3, 7.2, 1.05, { waist: 1.1 });
    p.leaf(112, 0, 5, 1.3, { waist: 0.5 });
    p.dot(12, 12, 1.15);
  }),
  // Gather: three arms sweep round and thin into one ball.
  gyre: mark((p) => {
    p.repeat(3, (a) => p.trail(6.3, a, a + 78, 1.75, 0.2));
    p.dot(12, 12, 2.1);
  }),
  // Cloak: a hull inside its own signature, broken where it is hidden.
  cloak: mark((p) => {
    p.arc(9.7, 30, 150, H); p.arc(9.7, 210, 330, H);
    p.poly(HULL([12, 3.4], 6.8, 15.4, 19.8));
  }),

  // ---- Bombs: the charge is the Bomb key's own verb, cased heavy; each payload is the same case cut
  // in hairline around a bolder mark, so two payloads never read as one silhouette at a glance ----------
  // Frag: four shards leaving the centre for the corners.
  frag: mark((p) => {
    p.case(9.4, 2.8, H); p.dot(12, 12, 1);
    p.repeat(4, (a) => p.dart(a, 8.4, 4.6, 2), { rot: 45 });
  }),
  // Concussion: a pulse from a point — two rings leaving it.
  drum: mark((p) => { p.case(9.4, 2.8, H); p.dot(12, 12, 1.7); p.ring(4, S); p.ring(6.6, F); }),
  // Singularity: a core lensed off the centre of its own accretion disc.
  singularity: mark((p) => { p.case(9.4, 2.8, H); p.disc(12, 12, 7.4, 3, -34, F); p.dot(10.2, 10.2, 2.1); }),
  // Tar: the skin of the field, and three drips hanging off it.
  tar: mark((p) => {
    p.case(9.4, 2.8, H); p.wave(4.6, 19.4, 7.6, 0.8, 1, S);
    p.drop(7.8, 13.8, 1.5, 7.8, 10); p.drop(12, 16.4, 1.8, 12, 10.2); p.drop(16.2, 13.8, 1.5, 16.2, 10);
  }),
  // Ion: the bolt, cased.
  static: mark((p) => { p.case(9.4, 2.8, H); p.bolt(13.8, 4.4, 10.2, 19.6, 10); }),
  // Flame: a nozzle opening into three tongues, distinct from a cased thermite payload.
  flame: mark((p) => {
    p.line([[9, 21], [9, 16.8], [15, 16.8], [15, 21]], S);
    p.drop(12, 11.2, 2, 12, 2.5);
    p.drop(7.2, 12.8, 1.5, 3.5, 5.5);
    p.drop(16.8, 12.8, 1.5, 20.5, 5.5);
  }),
  // Thermite: a flame leaning off its wick, a hotter tongue inside it.
  thermite: mark((p) => {
    p.case(9.4, 2.8, H); p.stroke(p.dropD(13, 14.6, 4.2, 10, 4.2), S); p.drop(13.3, 15, 2, 11.2, 10.6);
  }),
  // Scramble: two arrows chasing each other round — the tumble.
  havoc: mark((p) => {
    p.case(9.4, 2.8, H);
    p.repeat(2, (a) => { p.arc(6.2, a, a + 120, S); p.tangent(a + 120, 6.2, 3.2, 1.9); }, { rot: 30 });
  }),
  // Ballast: a weight on its eye.
  ballast: mark((p) => {
    p.case(9.4, 2.8, H); p.poly([[8.2, 9.2], [15.8, 9.2], [18.4, 17.6], [5.6, 17.6]]);
    p.line([[12, 9.2], [12, 5.6]], S); p.line([[8.8, 5.6], [15.2, 5.6]], S);
  }),

  // ---- Call-ins and the saucer's own guns -------------------------------------------------------
  // Smart bomb: a fused sphere that clears the room — no case, four rays.
  'smart-bomb': mark((p) => {
    p.hollow(12, 14, 6, S); p.dot(12, 14, 1.5);
    p.line([[12, 8], [12, 5.6]], F); p.dot(12, 4.2, 1.25);
    p.repeat(4, (a) => p.line([p.at(7.6, a), p.at(9.6, a)], F), { rot: 45 });
  }, 12, 14),
  // Orbital lance: a shaft down onto the marked ring.
  'orbital-lance': mark((p) => {
    p.line([[12, 1.6], [12, 12]], S);
    p.dartAt([12, 14.9], [0, 1], 2.9, 1.8);
    p.disc(12, 17.8, 8.6, 2.6, 0, F);
  }),
  // Death ray: the disc, and the crosshair it fires along.
  'death-ray': mark((p) => {
    p.ring(7.6, S); p.line([[12, 2.4], [12, 21.6]], H); p.line([[2.4, 12], [21.6, 12]], H); p.dot(12, 12, 1.6);
  }),
  // Annihilator: a cored burst — four heavy petals out of a ring.
  annihilator: mark((p) => {
    p.ring(5.2, F); p.dot(12, 12, 2.3);
    p.repeat(4, (a) => p.leaf(a, 5.6, 9.9, 1.9, { waist: 6.4 }));
  }),

  // ---- Guns: each shows its shot ----------------------------------------------------------------
  // Pulse: three small quick bolts.
  pulse: mark((p) => {
    p.at_(4.4, 18, (q) => q.leaf(45, 0, 5.6, 1.25, { waist: 0 }));
    p.at_(9, 20.8, (q) => q.leaf(45, 0, 7, 1.4, { waist: 0 }));
    p.at_(14.4, 10.4, (q) => q.leaf(45, 0, 7, 1.4, { waist: 0 }));
  }),
  // Slug: an armour-biting round over its driving band.
  slug: mark((p) => {
    p.line([[8.6, 19.8], [8.6, 9.2], [12, 3.6], [15.4, 9.2], [15.4, 19.8]], S, true);
    p.line([[8.6, 14.6], [15.4, 14.6]], H); p.line([[7.2, 19.8], [16.8, 19.8]], F);
  }),
  // Flak: a turret throwing a burst upward.
  flak: mark((p) => {
    p.poly([[4.4, 21.4], [8, 16.8], [16, 16.8], [19.6, 21.4]]);
    p.hollow(12, 12.6, 2.2, S);
    p.fan(5, 128, 0, (a) => p.line([p.at(4.2, a), p.at(7.2, a)], F));
  }, 12, 12.6),
  // Concussion: a ram nose with the pressure it throws ahead of it.
  concussion: mark((p) => {
    p.poly([[10.6, 12], [3.6, 7.4], [5.2, 12], [3.6, 16.6]]);
    p.arc(4.6, 36, 144, F, [10.6, 12]); p.arc(7.8, 44, 136, H, [10.6, 12]);
  }),
  // Bank: the shot in, the stone, the shot out.
  bank: mark((p) => {
    p.line([[7.6, 7.4], [16.4, 7.4]], H);
    p.line([[4.6, 20.6], [12, 12.4], [18.2, 18.6]], F);
    p.dartAt([20.6, 21], [0.707, 0.707], 2.9, 1.5);
  }),
  // Beam: an emitter and the three lines of its cut.
  beam: mark((p) => {
    p.line([[3.4, 9.4], [7.4, 9.4], [7.4, 14.6], [3.4, 14.6]], S, true);
    p.line([[7.4, 12], [21.4, 12]], S);
    p.line([[10.6, 8.8], [21.4, 8.8]], H); p.line([[10.6, 15.2], [21.4, 15.2]], H);
  }),
  // Incinerator: two prongs and the heat standing between their tips.
  incinerator: mark((p) => {
    p.line([[7, 21.6], [7, 9.4], [9.4, 6.8], [9.4, 2.4]], S);
    p.line([[17, 21.6], [17, 9.4], [14.6, 6.8], [14.6, 2.4]], S);
    p.arc(6.4, -28, 28, H); p.arc(4.6, -36, 36, F);
  }),
  // Rail: a slender spear between the two rails that threw it.
  rail: mark((p) => {
    p.leaf(45, -9.8, 10, 1.25, { waist: -2 });
    const rail = (side) => { const off = side * 2.3 * Math.SQRT1_2, at = (r) => { const [x, y] = p.at(r, 45); return [x + off, y + off]; };
      p.line([at(-9.8), at(1.2)], H); };
    rail(1); rail(-1);
  }),
  // Siege: the spinal penetrator — heavy at the breech, collared, long in the taper.
  siege: mark((p) => {
    p.leaf(45, -8.6, 10.2, 2.7, { waist: -3.4 });
    for (const r of [-7.8, -5.6]) { const [x, y] = p.at(r, 45), o = 3.6 * Math.SQRT1_2; p.line([[x - o, y - o], [x + o, y + o]], H); }
  }),
  // Plasma: a luminous slug — a comet in its own splash ring.
  plasma: mark((p) => {
    p.ring(5.2, H);
    p.drop(12.6, 14.4, 2.9, 7.4, 5.2);
    [45, 135, 225].forEach((a) => p.line([p.at(6.2, a), p.at(8, a)], H));
  }, 12.4, 13.6),
  // Missile: a slim guided body, its seeker band, two fins.
  missile: mark((p) => {
    p.line([[9.6, 16.6], [9.6, 7.6], [12, 2.8], [14.4, 7.6], [14.4, 16.6], [12, 19.6]], S, true);
    p.line([[9.6, 16.6], [6.2, 20.8], [9.6, 19.2]], F); p.line([[14.4, 16.6], [17.8, 20.8], [14.4, 19.2]], F);
    p.line([[9.6, 9.2], [14.4, 9.2]], H);
  }),
  // Torpedo: the heavy warhead — wider, banded, broad in the fins.
  torpedo: mark((p) => {
    p.line([[8.4, 16.8], [8.4, 7], [12, 2], [15.6, 7], [15.6, 16.8], [12, 20]], S, true);
    p.line([[8.4, 9.4], [15.6, 9.4]], H); p.line([[8.4, 13.2], [15.6, 13.2]], H);
    p.line([[8.4, 16.8], [4.6, 21], [8.4, 19.4]], F); p.line([[15.6, 16.8], [19.4, 21], [15.6, 19.4]], F);
  }),
  // EMP: the bolt between two poles.
  emp: mark((p) => {
    p.arc(9.4, 32, 148, S); p.arc(9.4, 212, 328, S);
    p.bolt(13.2, 5, 10.8, 19, 8.4);
  }),
  // Web: a real web — pentagon within pentagon, spoke to spoke.
  web: mark((p) => {
    p.ngon(9.6, 5, { weight: S }); p.ngon(4.8, 5, { weight: H });
    p.repeat(5, (a) => p.line([[12, 12], p.at(9.6, a)], H));
  }),
  // Marker: a reticle — a ring, four brackets, four ticks.
  marker: mark((p) => {
    p.hollow(12, 12, 2.6, F);
    for (let c = [[5, 9.2], [5, 5], [9.2, 5]], i = 0; i < 4; i++, c = c.map(quarter)) p.line(c, S);
    p.repeat(4, (a) => p.line([p.at(4.2, a), p.at(8.4, a)], H));
  }),
  // Sink: two bodies latched to one motion.
  sink: mark((p) => {
    p.hollow(5.4, 12, 2.6, S); p.hollow(18.6, 12, 2.6, S);
    p.line([[8.9, 10.6], [15.1, 10.6]], F); p.line([[8.9, 13.4], [15.1, 13.4]], F);
  }),
  // Shunt: the ram plate and the hull it hands its speed to.
  shunt: mark((p) => {
    p.line([[3.2, 6.4], [9.4, 6.4], [14.2, 12], [9.4, 17.6], [3.2, 17.6]], S, true);
    p.line([[17.6, 7.2], [17.6, 16.8]], F); p.line([[20.8, 8.8], [20.8, 15.2]], H);
  }),
  // Vector mine: a caltrop — four heavy spikes out of one small collar, no ring of its own.
  'vector-mine': mark((p) => {
    p.repeat(4, (a) => p.leaf(a, 1.4, 10, 2.3, { waist: 2.4 }), { rot: 45 });
    p.hollow(12, 12, 2.2, F);
  }),
  // Carom: the sawblade — ten teeth on a hub.
  carom: mark((p) => {
    const teeth = Array.from({ length: 20 }, (_, i) => p.at(i % 2 ? 9.8 : 7.6, i * 18 + 9));
    p.line(teeth, F, true); p.hollow(12, 12, 2.2, F);
  }),
  // Tumbler: a long bolt that turns a hull — the bolt, and the turn it gives.
  tumble: mark((p) => {
    p.line([[2.4, 12], [9.6, 12]], S);
    p.arc(5.6, 208, 326, S, [16.4, 12]);
    p.tangent(326, 5.6, 3.2, 1.9, [16.4, 12]);
  }),
  // Swarm: one trigger, three small missiles that pick their own hulls.
  swarm: mark((p) => p.at_(3.4, 12, (q) => [62, 90, 118].forEach((a) => q.leaf(a, 0, 15.4, 1.3, { waist: 0 })))),
  // Plasma fan: a fan of bolts off one emitter bar.
  'plasma-fan': mark((p) => {
    p.line([[5, 21.4], [19, 21.4]], S);
    p.at_(12, 20.4, (q) => [-30, 0, 30].forEach((a) => q.leaf(a, 0, 14, 1.2, { waist: 0 })));
  }),
  // Knot: a lobbed shell that winds the pack in — the spiral it pulls them along.
  knot: mark((p) => { p.spiral(8.8, 2.4, F); p.dot(12, 12, 1.7); }),
  // Ring: a circling shield — four rocks on one orbit.
  ring: mark((p) => {
    p.ring(6.6, S);
    p.repeat(4, (a) => p.hollow(...p.at(6.6, a), 1.8, F));
  }),
  // Return: out, and carving back — a swoosh with its head coming round.
  return: mark((p) => {
    p.trail(7.4, 150, 300, 0.2, 1.8);
    p.tangent(300, 7.4, 3.8, 2.2);
  }),
  // Arc cast: a hit that jumps — three nodes, the arc leaping between them.
  arccast: mark((p) => {
    p.hollow(4.8, 19.2, 1.7, S); p.hollow(19.2, 4.8, 1.7, S); p.hollow(12, 12, 1.7, F);
    const leap = [[11, 13.2], [10.4, 15.4], [8.2, 15.6], [6, 18.2]];
    p.line(leap, F); p.line(leap.map(([x, y]) => [24 - x, 24 - y]), F);
  }),
  // Wellhead: the funnel and the core hanging over its mouth.
  wellhead: mark((p) => {
    p.line([[5, 14.6], [12, 21.6], [19, 14.6]], S);
    p.disc(12, 14.6, 7, 1.9, 0, F);
    p.dot(12, 9.4, 1.8);
  }),
  // RCS disruptor: a nozzle with three jets leaving it.
  rcs: mark((p) => {
    p.line([[8.4, 4.6], [15.6, 4.6], [12, 10.6]], S, true);
    p.at_(12, 12, (q) => q.leaf(180, 1.6, 9.6, 1.1, { waist: 1.6 }));
    p.line([[7, 13.2], [7, 18.8]], H); p.line([[17, 13.2], [17, 18.8]], H);
  }),
  // Sticky detonator: a mine on four stubs.
  sticky: mark((p) => {
    p.hollow(12, 12, 5, S); p.dot(12, 12, 1.5);
    p.repeat(4, (a) => { p.line([p.at(5, a), p.at(8.6, a)], S); p.dot(...p.at(9.6, a), 0.9); }, { rot: 45 });
  }),
  // Primer: a body in its coat, waiting to conduct.
  primer: mark((p) => {
    p.hollow(12, 12, 3.4, S); p.hollow(12, 12, 7.6, F, { 'stroke-dasharray': '1.6 2.2' });
    p.repeat(4, (a) => p.line([p.at(9, a), p.at(10.6, a)], H));
  }),
  // Grav anchor: two bodies spring-linked, the field arcing over them.
  'grav-anchor': mark((p) => {
    p.hollow(4.8, 12, 2.4, S); p.hollow(19.2, 12, 2.4, S);
    p.line(Array.from({ length: 7 }, (_, i) => [7.6 + i * 1.76, i % 2 ? 13.2 : 10.8]), F);
    p.stroke('M4.8 9.6Q12 2.6 19.2 9.6 M4.8 14.4Q12 21.4 19.2 14.4', H);
  }),
  // Cooker: the held beam and the hull it is heating.
  cooker: mark((p) => {
    p.line([[3.2, 9.4], [7.2, 9.4], [7.2, 14.6], [3.2, 14.6]], S, true);
    p.line([[7.2, 12], [13.2, 12]], S);
    p.hollow(16.6, 12, 3.1, S);
    p.arc(5.2, 58, 122, F, [16.6, 12]); p.arc(6.8, 66, 114, H, [16.6, 12]);
  }),
  // Mass driver: the rail channel, the slug leaving it, the kick it hands back.
  'mass-driver': mark((p) => {
    p.line([[4.6, 9.6], [12.6, 9.6]], S); p.line([[4.6, 14.4], [12.6, 14.4]], S); p.line([[4.6, 6.6], [4.6, 17.4]], S);
    p.poly([[12.6, 9], [19.2, 12], [12.6, 15]]);
    p.line([[1.6, 5.4], [3.2, 7]], H); p.line([[1.6, 18.6], [3.2, 17]], H);
  }),
  // Polarity: two poles, and the lines that run between them.
  polarity: mark((p) => {
    p.hollow(6.6, 7.4, 3.6, S); p.hollow(17.4, 16.6, 3.6, S);
    p.line([[5, 7.4], [8.2, 7.4]], F); p.line([[6.6, 5.8], [6.6, 9]], F);
    p.line([[15.8, 16.6], [19, 16.6]], F);
    p.line([[10.8, 5.6], [18.4, 5.6], [20, 7.2], [20, 11.2]], H);
    p.line([[13.2, 18.4], [5.6, 18.4], [4, 16.8], [4, 12.8]], H);
  }),
  // Viscosity: the field thickens — three currents, each slower than the last.
  viscosity: mark((p) => {
    p.wave(3, 21, 6.4, 1.3, 1.5, S); p.wave(5, 19, 12, 0.95, 1.5, F); p.wave(7, 17, 17.6, 0.6, 1.5, H);
  }),
  // Prism: the plate, the beam in, the two beams out.
  prism: mark((p) => {
    p.line([[12, 4], [20.4, 19.6], [3.6, 19.6]], S, true);
    p.line([[1.4, 11.4], [9.8, 11.4]], F); p.line([[9.8, 11.4], [22, 7.2]], H); p.line([[9.8, 11.4], [22, 16]], H);
  }),
  // Hijacker: a hull with a rogue thruster bolted on, and the turn it is being driven into.
  hijacker: mark((p) => {
    p.line([[8.2, 9], [15.8, 9], [18.8, 14.6], [12, 19.6], [5.2, 14.6]], S, true);
    p.line([[8.2, 12], [15.8, 12]], H);
    p.dartAt([5.2, 2.6], [-0.447, -0.894], 3.2, 1.7); p.line([[5.2, 2.6], [8.6, 9.4]], F);
    p.arc(9.6, 146, 214, F, [12, 12.4]);
    p.tangent(214, 9.6, 2.4, 1.4, [12, 12.4]);
  }),
  // Gong: the disc, its frame, and the pulse it sends out.
  gong: mark((p) => {
    p.hollow(12, 13.4, 5.4, S); p.dot(12, 13.4, 1.1);
    p.line([[12, 8], [12, 4]], F); p.line([[7.4, 4], [16.6, 4]], S);
    p.arc(7.8, 64, 116, H, [12, 13.4]); p.arc(7.8, 244, 296, H, [12, 13.4]);
  }),
  // Sympathy: two linked bodies — strike one, the arc carries it to the other.
  sympathy: mark((p) => {
    p.at_(6.4, 6.4, (q) => q.ngon(3.4, 4, { weight: S })); p.at_(17.6, 17.6, (q) => q.ngon(3.4, 4, { weight: S }));
    p.stroke('M9.4 4.6Q19.6 2.4 19.4 12.6 M14.6 19.4Q4.4 21.6 4.6 11.4', H);
  }),

  // ---- Modules --------------------------------------------------------------------------------
  // Boost: the afterburner — a flame head and three trails.
  boost: mark((p) => {
    p.poly(HULL([12, 1.8], 5.6, 10.2, 13));
    p.at_(12, 12, (q) => q.leaf(180, 2.4, 10.6, 0.95, { waist: 2.4 }));
    p.line([[8, 14.2], [8, 19.6]], H); p.line([[16, 14.2], [16, 19.6]], H);
  }),
  // Veil step: the hull, its ghost, and the marks of the step between.
  blink: mark((p) => {
    p.poly(HULL([7.2, 3.4], 3.4, 5.1, 6.8));
    p.line(HULL([16.8, 11], 3.4, 16.1, 17.8), F, true);
    [[12.4, 3.2], [14, 5.6], [15.6, 8]].forEach(([x, y]) => p.dot(x, y, 0.7));
  }),
  // Chaff: a dispenser shedding three strips.
  chaff: mark((p) => {
    p.line([[9.4, 16.4], [14.6, 16.4], [14.6, 21.6], [9.4, 21.6]], S, true);
    p.at_(12, 16.4, (q) => [-34, 0, 34].forEach((a) => q.leaf(a, 2.2, 9.6, 0.7)));
  }),
  // Decoy: the hull and the two echoes it answers with.
  decoy: mark((p) => {
    p.poly(HULL([12, 7.4], 5, 15.2, 17.6));
    p.arc(9.4, 52, 128, F); p.arc(9.4, 232, 308, F);
  }),
  // Jammer: the signal, cut in two by the bar.
  jammer: mark((p) => {
    p.wave(3.4, 10.6, 12, 3.4, 0.5, S); p.wave(13.4, 20.6, 12, 3.4, 0.5, S);
    p.line([[12, 4.6], [12, 19.4]], F);
  }),
  // Drone bay: a quad — four rotors on a frame round the body.
  drone: mark((p) => {
    p.line([[5.4, 5.4], [18.6, 18.6]], H); p.line([[18.6, 5.4], [5.4, 18.6]], H);
    [[5.4, 5.4], [18.6, 5.4], [18.6, 18.6], [5.4, 18.6]].forEach(([x, y]) => p.hollow(x, y, 2.4, S));
    p.ngon(3.4, 4, { rot: 45 }); p.dot(12, 12, 1.2);
  }),
  // Mining: the beam into rock, and the chip it cuts.
  mining: mark((p) => {
    p.line([[2.6, 21.4], [13.4, 10.6]], S);
    p.ngon(4.8, 7, { at: [17.6, 6.4], weight: S });
    p.line([[13.2, 10.8], [11.2, 12.8]], H); p.line([[12, 7.4], [14.6, 8.4]], H);
  }),
  // Trap: jaws set in the floor, teeth up, the bait above them.
  trap: mark((p) => {
    const jaw = [[3.4, 21.4], [3.4, 16], [5.8, 19.2], [7.6, 14.6], [9.8, 19.2], [11.2, 15.6], [11.2, 21.4]];
    p.poly(jaw); p.poly(jaw.map(([x, y]) => [24 - x, y]));
    p.hollow(12, 9.4, 1.4, F);
  }),
  // Flail: a mass on a chain.
  flail: mark((p) => {
    p.dot(17.6, 6.4, 3.2);
    [[14.6, 9.4], [11.8, 12.2], [9, 15]].forEach(([x, y]) => p.hollow(x, y, 1, F));
    p.line([[3, 21], [7.8, 16.2]], S);
  }),
  // Swing drive: a pendulum — the pivot, the arm, the bob, the arc it swings through.
  swing: mark((p) => {
    p.arc(16.76, 200, 222, H, [17.6, 5.4]);
    p.line([[17.6, 5.4], [7.4, 18.6]], F);
    p.hollow(17.6, 5.4, 1.6, S); p.dot(7.4, 18.6, 2.1);
  }),
  // Tractor: the funnel beam and the body it draws in.
  tractor: mark((p) => {
    p.line([[2.6, 8.4], [6.6, 8.4], [6.6, 15.6], [2.6, 15.6]], S, true);
    p.line([[6.6, 9.4], [20.6, 4]], H); p.line([[6.6, 14.6], [20.6, 20]], H);
    p.dartAt([20.4, 12], [-1, 0], 3.4, 1.9);
  }),
  // Whip: the lash, tapering to its dart.
  whip: mark((p) => {
    p.lash([3, 21], [7, 9], [13, 21], [20.2, 5.6], 1.3, 0.5);
    p.dartAt([22, 3.4], [0.707, -0.707], 3.4, 1.7);
  }),
  // Coupler: two plates and the link between them.
  coupler: mark((p) => {
    p.line([[3.2, 8.4], [7.2, 8.4], [7.2, 15.6], [3.2, 15.6]], S, true);
    p.line([[16.8, 8.4], [20.8, 8.4], [20.8, 15.6], [16.8, 15.6]], S, true);
    p.line([[7.2, 10.8], [16.8, 10.8]], F); p.line([[7.2, 13.2], [16.8, 13.2]], F);
    p.line([[5.2, 4.4], [5.2, 8.4]], H); p.line([[18.8, 15.6], [18.8, 19.6]], H);
  }),
  // Filament: the wire pulled tight across the field, its fittings at each end.
  filament: mark((p) => {
    p.line([[3.4, 20.6], [20.6, 3.4]], S);
    p.line([[2.4, 15.4], [8.6, 21.6]], F); p.line([[15.4, 2.4], [21.6, 8.6]], F);
  }),
  // Transverse snare: two wires crossed on one another.
  transverse: mark((p) => {
    p.line([[3.4, 4.6], [20.6, 19.4]], S); p.line([[3.4, 19.4], [20.6, 4.6]], S);
    p.dot(12, 12, 1.3);
  }),
  // Bridle: two rings, the lines meeting at the bit.
  bridle: mark((p) => {
    p.hollow(4.6, 4.6, 2.2, S); p.hollow(19.4, 4.6, 2.2, S);
    p.line([[5.4, 6.6], [12, 17.4]], S); p.line([[18.6, 6.6], [12, 17.4]], S);
    p.line([[4.6, 6.8], [19.4, 6.8]], H);
    p.line([[9.2, 21.4], [14.8, 21.4]], S);
  }),
  // Bumper: the nose and the field it pushes with.
  bumper: mark((p) => {
    p.line([[6, 21.4], [12, 15.4], [18, 21.4]], S);
    p.arc(4.4, -62, 62, F, [12, 15.4]); p.arc(7.6, -50, 50, H, [12, 15.4]);
    p.line([[12, 2.6], [12, 5]], H);
  }),
  // Fire lance: the lance and the burn along it.
  'fire-lance': mark((p) => {
    p.leaf(0, -9.8, 9.8, 1.5, { waist: -4 });
    p.line([[8.4, 12], [6.4, 16.4]], F); p.line([[15.6, 12], [17.6, 16.4]], F);
  }),
  // Grip: the claw that catches — two fingers on one body.
  grip: mark((p) => {
    p.hollow(12, 7.4, 2.8, S);
    p.stroke('M5.4 21.4L7.6 12.3' + p.arcD(6.6, 222, 266, [12, 7.4]).replace('M', 'L') + ' M18.6 21.4L16.4 12.3'
      + p.arcD(6.6, 138, 94, [12, 7.4]).replace('M', 'L'), S);
  }),
  // Magnet: the horseshoe and its two poles.
  magnet: mark((p) => {
    p.stroke('M18 3.4V12.6' + p.arcD(6, 90, 270, [12, 12.6]) + 'V3.4', S);
    p.line([[6, 7.4], [10, 7.4]], F); p.line([[14, 7.4], [18, 7.4]], F);
  }),
  // Split: one mount, two lines.
  split: mark((p) => {
    p.line([[12, 21.4], [12, 13.4]], S);
    p.line([[12, 13.4], [5.4, 6.8]], S); p.line([[12, 13.4], [18.6, 6.8]], S);
    for (let c = [[2.6, 8.6], [2.6, 5], [6.2, 5]], i = 0; i < 2; i++, c = c.map(([x, y]) => [24 - x, y])) p.line(c, F);
  }),
  // Pierce: the spear through two plates.
  pierce: mark((p) => {
    p.leaf(45, -9.8, 9.9, 1.15, { waist: -1.5 });
    for (const r of [-2.6, 1.6]) { const [x, y] = p.at(r, 45), o = 3.8 * Math.SQRT1_2; p.line([[x - o, y - o], [x + o, y + o]], F); }
  }),
  // Fork: the trident.
  fork: mark((p) => {
    p.line([[12, 21.4], [12, 5.2]], S); p.line([[6.4, 12.6], [17.6, 12.6]], S);
    p.line([[6.4, 12.6], [6.4, 6.6]], S); p.line([[17.6, 12.6], [17.6, 6.6]], S);
    p.dartAt([12, 2.6], [0, -1], 2.6, 1.4); p.dartAt([6.4, 4.2], [0, -1], 2.4, 1.3); p.dartAt([17.6, 4.2], [0, -1], 2.4, 1.3);
  }),
  // Chain: three nodes, the arc leaping node to node.
  chain: mark((p) => {
    p.hollow(4.6, 18.6, 2.2, S); p.hollow(12, 11.2, 2.2, S); p.hollow(19.4, 4.6, 2.2, S);
    const link = (a, b, side) => { const dx = (b[0] - a[0]) / 10.46, dy = (b[1] - a[1]) / 10.46, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      p.line([[a[0] + dx * 2.2, a[1] + dy * 2.2], [m[0] - dy * side * 2.4, m[1] + dx * side * 2.4], [b[0] - dx * 2.2, b[1] - dy * 2.2]], F); };
    link([4.6, 18.6], [12, 11.2], 1); link([12, 11.2], [19.4, 4.6], -1);
  }),
  // Cryo: the snowflake — three axes, six branched ends.
  cryo: mark((p) => {
    p.repeat(3, (a) => {
      p.line([p.at(-9.6, a), p.at(9.6, a)], S);
      for (const end of [a, a + 180]) { p.line([p.at(6, end), p.at(8.6, end - 30)], F); p.line([p.at(6, end), p.at(8.6, end + 30)], F); }
    });
  }),
  // Cryo gyros: the gyroscope — ring, equator, meridian, axis.
  gyros: mark((p) => {
    p.ring(8.4, S); p.disc(12, 12, 8.4, 3, 0, H); p.disc(12, 12, 3, 8.4, 0, H);
    p.line([[12, 1], [12, 3.6]], F); p.line([[12, 20.4], [12, 23]], F);
  }),
  // Fan: three blades on one hub.
  fan: mark((p) => {
    p.repeat(3, (a) => p.leaf(a, 1.6, 9.4, 2.8, { waist: 5.4, solid: false, weight: S }), { rot: 90 });
    p.dot(12, 12, 1.5);
  }),
  // Capacitor: two plates, the charge between them.
  capacitor: mark((p) => {
    p.line([[8.6, 4.6], [8.6, 19.4]], S); p.line([[15.4, 4.6], [15.4, 19.4]], S);
    p.line([[2.6, 12], [8.6, 12]], H); p.line([[15.4, 12], [21.4, 12]], H);
    p.bolt(13.6, 8.6, 10.4, 15.4, 3.4);
  }),
});

/** Every mark's key, in the order the set is written. */
export const MARK_KEYS = Object.freeze(Object.keys(MARKS));
