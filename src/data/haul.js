// The haul: what the body on the pilot's Rope does to the ships it meets, and how the ships it wrecks
// stick to it, in both modes. This is the only home of haul numbers. `src/combat/haulState.js` reads the
// live haul, `src/systems/collisionConsequences.js` breaks ships at a contact and
// `src/systems/haul.js` keeps the wrecks aboard.
//
// Speeds are WU/s, masses are the entity's own `mass`, times are 60 Hz ticks.

export const HAUL = Object.freeze({
  // One number for both speed tests: how fast the pair closes, and how fast the haul itself moves.
  breakSpeed: 45,
  // The core's mass counts for no less and no more than this toward strength.
  coreStrengthMin: 24,
  coreStrengthMax: 40,
  // The share of the living mass aboard that counts, on the Rope and let go.
  heldShare: 0.5,
  freeShare: 1,
  // The share of its speed the haul keeps when it breaks a ship.
  carrySpeed: 0.85,
  carryLoss: 0.6,
  // What the Rope catches winds itself in or pays itself out to this length, when it weighs at most this
  // many pilots. From further out a light body crawls round and hits nothing; from closer in it circles the
  // ship and the enemy stays out of its reach. One length every time is one swing to learn.
  swingLength: 90,
  swingMassRatio: 2,
  // As it comes in the winch holds it back: it may close by this many times a second the way it still has to
  // go, so it arrives at that length and hangs there instead of sailing on into you. For this long after the
  // line is in.
  settleRate: 6,
  settleTicks: 90,

  // How long the note of which body broke which ship is readable.
  hitNoteTicks: 3,
  // The Rope keeps what it holds into the next round when that weighs at most this many pilots. Anything
  // heavier, or fixed, would hold him still as the round opens.
  roundMassRatio: 4,

  // For this long, and until they have parted, the haul passes through what a ship it broke left behind.
  scrapTicks: 30,

  // The most wrecks one haul carries. Read it through haulCap().
  cap: 8,
  // How long a wreck nobody broke with the haul has to have been lying there before it sticks.
  looseAgeTicks: 20,
  // The lightest wreck that sticks.
  looseMinMass: 4,
  // How long a wreck that came off a haul stays off.
  returnWaitTicks: 120,
  // How far a wreck jumps to reach the haul, and the slack in calling two hulls touching.
  climbRange: 0,
  touchSkin: 2,
  // A seat's distance from its neighbours, as a share of the summed radii: hulls bite into each other.
  seatGap: 0.8,
  // Where a wreck looks for a seat, in degrees off the side it hit.
  seatTryDegrees: Object.freeze([0, 30, -30, 60, -60]),
  // How long it takes from where it hit to its seat.
  seatEaseTicks: 6,
  // Magnet Load: how far past the hulls a loose wreck may climb on, how far off counts as coming
  // from far, and how long such a wreck takes to sit.
  magnet: Object.freeze({ range: 110, farGap: 30, easeTicks: 14 }),
  // The haul weighs on the Rope like this share of the pilot's ship once `feltFullAt` wrecks are aboard.
  feltPilotShare: 0.75,
  feltFullAt: 6,
  // The solid circle of the core and of each wreck, as a share of its own radius.
  coreCollider: 0.9,
  shipCollider: 0.8,

  // Meeting a wall, a machine, a boss or a ship too big for it knocks ships off the haul: how hard it
  // has to hit, how many come off, and how long before the next knock counts.
  knockSpeed: 90,
  knockCount: 3,
  // A wall is everywhere, so it takes only one ship for every this many aboard: a scrape costs a big haul
  // and never strips a small one.
  wallKnockShare: 3,
  knockWaitTicks: 30,
  // For this long nothing that has just come off hurts what came off beside it, and what was knocked
  // off cannot be broken by the haul, by a wall, or by the ship that knocked it off.
  partTicks: 30,
  // From this round what a wall or a machine knocks off breaks up, this long after it came off.
  lostFromRound: 3,
  lostTicks: 20,

  // Let go, the whole haul flies as one body and bursts once: on its way out past this ellipse round the
  // pilot, which is the edge of the picture, after this long, or on a wall, a boss or a ship too heavy
  // for it that it closes on at `burstMinClosing`. One that has broken a ship also bursts when it falls below
  // `breakSpeed`; one that has met nothing flies on.
  burstSide: 300,
  burstAbove: 190,
  flightTicks: 150,
  burstMinClosing: 45,
  // What the burst adds to each ship's speed, out along its seat.
  burstPush: 90,
  // A throw of this many or more bursts where the enemy is, not where the picture ends: once it has flown
  // this many ticks, will run into nobody else, and its ships will reach nobody better from further on.
  fuseFrom: 2,
  fuseTicks: 12,
  fuseLooks: 6, // it looks this many times ahead, fuseTicks apart
  // Each ship of the burst goes for one enemy, no two for the same, if a push of this much and a turn of no
  // more than this many degrees off its seat gets it there in this many seconds.
  burstAimPush: 150,
  burstAimDegrees: 60,
  burstAimS: 0.9,
  // A ship of a burst that breaks an enemy within this many ticks makes it a throw that hit.
  landTicks: 75,
  // In Swarm a throw that hit pays this much Scrap and score times the square of the dead ships aboard that
  // have not paid before in this run. Fewer than payFrom pay nothing: one more lap is worth it.
  payFrom: 3,
  payPerSquare: 3,
  scorePerSquare: 30,
  // From this many ships the burst holds the world for a breath (src/systems/heroBeat.js).
  beatFrom: 3,

  // A dock buys the dead ships on the Rope by what they weighed alive, up to a cap for a very big one, and
  // pays a Wanted pilot this share of it.
  home: Object.freeze({ crPerMass: 12, massCap: 200, wantedShare: 0.6 }),

  // What the room calls a haul the moment it reaches this many wrecks. Swarm only.
  words: Object.freeze([
    Object.freeze([3, 'LITTERING']), Object.freeze([5, 'LARCENY']),
    Object.freeze([8, 'PIRACY']), Object.freeze([12, 'ACT OF GOD']),
  ]),
});

/** The heaviest ship a haul can break. Pure. */
export function haulStrength({ coreMass, livingMass = 0, released = false }) {
  const core = Math.min(HAUL.coreStrengthMax, Math.max(HAUL.coreStrengthMin, coreMass));
  return core + livingMass * (released ? HAUL.freeShare : HAUL.heldShare);
}

/** True when a haul moving at `coreSpeed` breaks the ship it closes on. Pure. */
export function haulBreaks({ closing, coreSpeed, targetMass, strength }) {
  return closing >= HAUL.breakSpeed && coreSpeed >= HAUL.breakSpeed && targetMass <= strength;
}

/** The share of its speed a haul in the air keeps when it breaks a ship: the heavier it is, the less one ship costs it. Pure. */
export function haulCarry(mass, victimMass) { return Math.max(HAUL.carrySpeed, 1 - HAUL.carryLoss * victimMass / (mass + victimMass)); }

/**
 * May nothing damage this body? A wreck has one point of hull, so a haul made of them stops shots,
 * blasts and burns for good. A living ship on the Rope takes them as it always did. Pure.
 */
export function haulTakesNoDamage(body) {
  return body._haul === 'aboard' || (body._haul === 'core' && body.type !== 'ship' && body.type !== 'drone');
}

/** How many of `count` ships aboard a knock takes. Pure. */
export function haulKnockTakes(cause, count) {
  return cause === 'wall' ? Math.min(HAUL.knockCount, Math.floor(count / HAUL.wallKnockShare)) : HAUL.knockCount;
}

/** How many wrecks this haul may carry. The only reader of HAUL.cap. */
export function haulCap(state) {
  return HAUL.cap;
}

/** What the haul weighs on the Rope: light things grow toward a share of the pilot's own ship. Pure. */
export function haulFeltMass(coreMass, pilotMass, count) {
  const full = Math.max(coreMass, HAUL.feltPilotShare * pilotMass);
  return coreMass + (full - coreMass) * Math.min(count, HAUL.feltFullAt) / HAUL.feltFullAt;
}

/** The word for a haul that has just reached `count` wrecks, or ''. Pure. */
export function haulWordAt(count) {
  for (const [step, word] of HAUL.words) if (step === count) return word;
  return '';
}

/** The biggest word a haul of `count` ships has earned, or ''. Pure. */
export function haulWordFor(count) {
  let earned = '';
  for (const [step, word] of HAUL.words) if (count >= step) earned = word;
  return earned;
}

/** What a dock pays for ships that weighed `masses` alive. Pure. */
export function haulSale(masses, wanted) {
  const { crPerMass, massCap, wantedShare } = HAUL.home;
  let mass = 0;
  for (const m of masses) mass += Math.min(m, massCap);
  return { count: masses.length, mass, credits: Math.round(mass * crPerMass * (wanted ? wantedShare : 1)) };
}

/** What the dock says about them. The number is on the receipt. Pure. */
export function haulSaleLine({ count, wanted }) {
  if (wanted) return 'No names. Sixty on the hundred.';
  if (count === 1) return "One hull. It'll melt.";
  if (count <= 3) return `${count} hulls on one Rope. Fine.`;
  return `${count} hulls. ${count <= 7 ? 'Mind my floodlight.' : 'Get the big crane.'}`;
}

/** True when a haul this far from the pilot has reached the edge of the picture. Pure. */
export function haulOffGlass(dx, dz) {
  return Math.hypot(dx / HAUL.burstSide, dz / HAUL.burstAbove) >= 1;
}

/**
 * True when a haul out there is leaving the picture, not flying into it from a long line. `vx`, `vz` is
 * its speed as the pilot sees it. Pure.
 */
export function haulLeavesGlass(dx, dz, vx, vz) {
  return haulOffGlass(dx, dz) && dx * vx / HAUL.burstSide ** 2 + dz * vz / HAUL.burstAbove ** 2 > 0;
}

/**
 * In how many seconds a throw runs into a ship, or Infinity. `x`, `z` is the way to the ship and `vx`, `vz`
 * its speed, both as the haul sees them, `reach` the two radii together. Pure.
 */
export function haulMeets(x, z, vx, vz, reach) {
  const a = vx * vx + vz * vz, b = x * vx + z * vz, c = x * x + z * z - reach * reach;
  const root = b * b - a * c;
  if (!(b < 0) || root < 0) return Infinity; // going apart, or past each other
  return Math.max(0, (-b - Math.sqrt(root)) / a);
}

/**
 * Where a ship of the burst has to go to meet an enemy, or null. `x`, `z` is the way to the enemy and `vx`,
 * `vz` its speed, both as the haul sees them; `ux`, `uz` is the way its seat points. Pure.
 */
export function haulBurstAim(x, z, vx, vz, ux, uz) {
  const push = HAUL.burstAimPush;
  const a = vx * vx + vz * vz - push * push, b = x * vx + z * vz, c = x * x + z * z;
  let t;
  if (Math.abs(a) < 1e-9) t = b < 0 ? -c / (2 * b) : Infinity;
  else {
    const root = b * b - a * c;
    if (root < 0) return null;
    const one = (-b - Math.sqrt(root)) / a, two = (-b + Math.sqrt(root)) / a;
    const [soon, late] = one < two ? [one, two] : [two, one];
    t = soon > 0 ? soon : late;
  }
  if (!(t > 0 && t <= HAUL.burstAimS)) return null;
  const dx = (x / t + vx) / push, dz = (z / t + vz) / push;
  return dx * ux + dz * uz >= Math.cos(HAUL.burstAimDegrees * Math.PI / 180) ? { x: dx, z: dz, t } : null;
}

/** True when a wreck `gap` away from a hull, closing at `closing`, reaches it within `dt`. Pure. */
export function haulTouches({ gap, closing, dt, climbRange = HAUL.climbRange }) {
  return gap <= HAUL.touchSkin + closing * dt + climbRange;
}

/**
 * Where a wreck that hit on bearing `angle` settles, in the core's own frame. Along each bearing it
 * tries, the nearest place that clears the core and every seat; the nearest of those wins. Pure.
 */
export function haulSeat({ angle, radius, coreRadius, seats }) {
  let best = null;
  for (const degrees of HAUL.seatTryDegrees) {
    const bearing = angle + degrees * Math.PI / 180;
    const ux = Math.cos(bearing), uz = Math.sin(bearing);
    let distance = HAUL.seatGap * (coreRadius + radius);
    // Moving out past one seat can land on another, so look again until nothing pushes.
    for (let pushed = true; pushed;) {
      pushed = false;
      for (const seat of seats) {
        const clear = HAUL.seatGap * (seat.radius + radius);
        const along = seat.x * ux + seat.z * uz;
        const aside = seat.x * uz - seat.z * ux;
        const reach = clear * clear - aside * aside;
        if (!(reach > 0)) continue;
        const half = Math.sqrt(reach);
        if (distance > along - half && distance < along + half - 1e-9) {
          distance = along + half;
          pushed = true;
        }
      }
    }
    if (!best || distance < best.distance - 1e-9) {
      best = { x: ux * distance, z: uz * distance, angle: bearing, distance };
    }
  }
  return best;
}
