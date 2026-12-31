// Shift's one press: a slap in the direction the pilot chose.
//
// The held keys choose the way, off the nose: W+D ahead and right, D square right, S straight back, no keys
// straight on. A stick that points where to fly is taken at its word. The speed the ship already has turns to
// the new line, then a shove is added along it. It lands in the few steps on the hull's card and the nose stays
// the pilot's. All of it is on loan (lentSpeed.js). None of this is saved.
//
// Going round a tight rope, a press that does not say otherwise belongs to the swing: same kick, along the way
// round. A plate drive's pulse as Shift comes up and Pinball Rush's release are kicks too.
import { hullIdFromEntity } from '../../data/flightFeelEnvelopes.js';
import { hullFeelOf } from '../../data/hullFeel.js';
import { finite } from '../math.js';
import { pushShare } from './shapedPush.js';

const DEG = Math.PI / 180;
export const KICK = Object.freeze({
  gapS: 0.2,        // a press this soon after the last kick waits, and remembers its keys
  aimS: 0.13,       // a key that lands this soon after Shift was meant with it
  chordS: 0.06,     // W is mostly held already, so it only joins a press made as one chord with it
  holdS: 0.25,      // the course stays on the kick's line this long while the nose turns freely
  ahead: 45 * DEG,  // W with a turn key
  back: 100 * DEG,  // past this a kick is going back
  dryTurn: 0.3,    // an empty tank still bends the course this share of a kick, and adds no speed
  backPush: 0.5,    // straight back gets this share of the shove
  backCost: 1.5,    // and costs this many ordinary kicks
});
const KEY = 0.3;            // how far a stick goes before it counts as a key
const STICK_TURN = 0.4;     // rad a stick swings before it is a new order

const books = new WeakMap();
const NEVER = -9;

function bookOf(ship) {
  let b = books.get(ship);
  if (!b) {
    books.set(ship, b = {
      side: 0, back: false, ahead: false, keyAt: NEVER, aheadAt: NEVER, // which keys are down, and when the last one landed
      turned: 0, rot: ship.rot,                         // how far the nose has come round since the turn key did
      stick: null, stickAt: 0,                          // a pointing stick: its angle off the nose, and its heading
      ask: null, kick: null, readyAt: NEVER,
      aft: false,                                       // still backing out: only reverse speed is the pilot's own
    });
  }
  return b;
}

export function clearKick(ship) {
  if (ship) books.delete(ship);
}

/** The live kick, or null: { heading, angle, power, ... }. It outlasts the shove by the time it holds the course. */
export function liveKick(ship) {
  return books.get(ship)?.kick || null;
}

/** Stop shoving now. What has landed stays on loan: the kick is not forgotten until the loan has counted it. */
export function dropKick(ship) {
  const b = books.get(ship);
  if (!b) return;
  b.ask = null;
  if (b.kick) {
    b.kick.askedAt = NEVER; // and no late key brings it back
    b.kick.done = b.kick.steps;
    b.kick.age = Math.max(b.kick.age, KICK.holdS);
  }
}

/** Something else has the helm. Keys held through that count as new ones when the pilot has it back. */
export function forgetKickKeys(ship) {
  const b = books.get(ship);
  if (!b) return;
  b.ask = null;
  b.side = 0;
  b.back = false;
  b.stick = null;
}

/** Once a flight step: which way the keys point, when the last one landed, and how far the nose has turned since. */
export function readKickKeys(ship, raw, now) {
  const b = bookOf(ship);
  const fore = raw.backing > 0 ? -raw.backing : finite(raw.moveZ);
  const across = finite(raw.turnIntentFromAim ? raw.moveX : raw.turnIntent || raw.moveX);
  if (Number.isFinite(raw.flyHeading)) {
    const heading = raw.flyHeading, angle = wrap(heading - ship.rot);
    if (b.stick === null || Math.abs(wrap(heading - b.stickAt)) > STICK_TURN) {
      b.keyAt = now;
      b.stickAt = heading;
    }
    b.stick = angle;
    b.side = 0;
    b.back = false;
    b.rot = ship.rot;
    return;
  }
  b.stick = null;
  const side = Math.abs(across) > KEY ? Math.sign(across) : 0, back = fore < -KEY;
  if (side !== b.side) {
    b.turned = 0;
    if (side) b.keyAt = now;
  } else b.turned += side * wrap(ship.rot - b.rot);
  if (back && !b.back) b.keyAt = now;
  b.rot = ship.rot;
  b.side = side;
  b.back = back;
  if (fore > KEY && !b.ahead) b.aheadAt = now;
  b.ahead = fore > KEY;
}

/** A key has landed since `aimedAt` that was meant with the press at `at`. */
function keyLanded(b, at, aimedAt, now) {
  return (now - at <= KICK.aimS + 1e-6 && b.keyAt > aimedAt) || (now - at <= KICK.chordS + 1e-6 && b.aheadAt > aimedAt);
}

/** Off the nose. D is square right of where the nose was when D went down, and W+D half that, so a pilot who
 *  has already turned onto a gap is thrown down the gap and not past it. */
function chosenAngle(b) {
  if (b.stick !== null) return b.stick;
  if (b.back) return b.side ? b.side * 135 * DEG : Math.PI;
  return b.side * Math.max(0, (b.ahead ? KICK.ahead : Math.PI / 2) - Math.max(0, b.turned));
}
const goesBack = (angle) => Math.abs(angle) > KICK.back;

/** What one ordinary kick takes out of the tank. With less than this left the press is that much weaker. */
export function kickPrice(ship) {
  const max = finite(ship?.boost?.max);
  return max > 0 ? max / (hullFeelOf(hullIdFromEntity(ship))?.kicks ?? 3) : 0;
}

/** Shift went down. */
export function askKick(ship, now) {
  bookOf(ship).ask = aimedNow(ship, now);
}

/** A kick the way the keys point at this moment, for one that does not wait: a plate drive's pulse. */
export function aimedNow(ship, now, line = null) {
  const b = bookOf(ship);
  return belongs({ at: now, aimedAt: now, angle: chosenAngle(b), side: b.side, back: false, line: null }, line);
}

/** A kick along the nose whatever the keys say: Pinball Rush's release. */
export function straightOn(now) {
  return { at: now, aimedAt: now, angle: 0, side: 0, back: false, line: null };
}

/** `line` is the rope the ship is going round, or null. A press that does not say otherwise goes with it. */
function belongs(ask, line) {
  ask.back = goesBack(ask.angle);
  ask.line = line && !ask.back && (!ask.side || ask.side === line.way) ? line : null;
  return ask;
}

/** The press that is due this step, or null. `line`: { way, x, z, room, vx, vz }, the rope he is going round (flightV3.js). */
export function dueKick(ship, now, line = null) {
  const b = bookOf(ship), { ask, kick } = b;
  if (!ask) {
    // The press has gone and a key has just landed: the same kick, the other way. Round a rope only a key that
    // says otherwise changes it.
    if (kick && keyLanded(b, kick.askedAt, kick.aimedAt, now)) {
      kick.aimedAt = now;
      if (kick.way && !b.back && (!b.side || b.side === kick.way)) return null;
      kick.way = kick.lineVx = kick.lineVz = 0;
      kick.room = Infinity;
      const wasBack = goesBack(kick.angle);
      kick.angle = chosenAngle(b);
      kick.owes += (goesBack(kick.angle) - wasBack) * (KICK.backCost - 1);
      kick.heading = ship.rot + kick.angle;
      kick.planned = false;
      kick.done = 0;
      kick.fresh = true;
    }
    return null;
  }
  if (keyLanded(b, ask.at, ask.aimedAt, now)) {
    ask.aimedAt = now;
    ask.angle = chosenAngle(b);
    ask.side = b.side;
  }
  if (now < b.readyAt - 1e-6) return null;
  b.ask = null;
  return belongs(ask, line);
}

/**
 * Start the kick that is due. `power` is how much of it the tank could pay for, `drive` what the engines are fit
 * for, `push` the full shove in WU/s, `grip` the share of the old speed it turns, `steps` how many steps it takes.
 */
export function startKick(ship, now, ask, { power, drive, push, grip, steps }) {
  const b = bookOf(ship), { line } = ask;
  b.readyAt = now + KICK.gapS;
  return b.kick = {
    askedAt: ask.at, aimedAt: ask.aimedAt, angle: line ? 0 : ask.angle, power: power * drive,
    heading: line ? Math.atan2(line.z, line.x) : ship.rot + ask.angle,
    push: push * power * drive, grip: grip * drive * Math.max(power, KICK.dryTurn), steps,
    way: line ? line.way : 0, room: line ? line.room : Infinity, lineVx: line ? line.vx : 0, lineVz: line ? line.vz : 0,
    owes: 0, fresh: true, done: 0, age: 0, begun: false, planned: false, own: null,
    fromX: 0, fromZ: 0, earned: 0, planX: 0, planZ: 0, givenX: 0, givenZ: 0,
  };
}

/** Down, but the last kick is too fresh for it to have landed yet. The engine waits for it. */
export function kickWaits(ship) {
  return !!books.get(ship)?.ask;
}

/** The shove is still landing. */
export function kickLands(ship) {
  const k = liveKick(ship);
  return !!k && k.done < k.steps;
}

/** The kick that has just been given its way, once: { heading, push, steps }, or null. A kick back or a cough on the
 *  last of the tank is no way to hit anything. */
export function strikingKick(ship) {
  const k = liveKick(ship);
  if (!k?.fresh) return null;
  k.fresh = false;
  return k.power >= 0.5 && !goesBack(k.angle) ? k : null;
}

/** The course is held on the kick's line and the engine waits. Only the nose answers. In a swing the rope has the course. */
export function kickHolds(ship) {
  const k = liveKick(ship);
  return !!k && !k.way && (k.done < k.steps || (Math.abs(k.angle) > 0.02 && k.age < KICK.holdS * Math.min(1, k.power)));
}

export function kickGoesBack(ship) {
  const k = liveKick(ship);
  return !!k && goesBack(k.angle) && kickHolds(ship);
}

const _loan = { own: null, floor: 0 };
/**
 * What the loan has to know this step. `own` is the speed that is the pilot's whatever the ship is doing now, or
 * null with no kick landing. `floor` is the pace he could hold without it: reverse speed while he is backing out.
 */
export function kickLoan(ship, cruise, reverse) {
  const b = books.get(ship);
  if (b?.aft && !b.kick && ship.vel.x * Math.cos(ship.rot) + ship.vel.z * Math.sin(ship.rot) > 0) b.aft = false;
  _loan.own = b?.kick?.own ?? null;
  _loan.floor = b?.aft ? Math.min(cruise, reverse) : cruise;
  return _loan;
}

/** The whole change of velocity this kick is for. Round a rope it turns the speed the ship has round the load. */
function plan(k, { allowance, cruise, reverse }) {
  const vx = k.fromX - k.lineVx, vz = k.fromZ - k.lineVz, speed = Math.hypot(vx, vz), dx = Math.cos(k.heading), dz = Math.sin(k.heading);
  const mx = (1 - k.grip) * vx + k.grip * speed * dx, mz = (1 - k.grip) * vz + k.grip * speed * dz, m = Math.hypot(mx, mz);
  // Turning keeps all the speed. Going back on yourself spends it, as the brake does.
  const aft = Math.max(0, -Math.cos(k.angle)), kept = speed + (m - speed) * aft, scale = m > 1e-6 ? kept / m : 0;
  let x = mx * scale + k.lineVx, z = mz * scale + k.lineVz, { room } = k;
  if (k.way) {
    // The load may be flying too. Coming round it is a turn, and a turn gives no speed: only the shove does.
    const had = Math.hypot(k.fromX, k.fromZ), turned = Math.hypot(x, z);
    if (turned > had) { x *= had / turned; z *= had / turned; }
  }
  // The shove stops at the boost ceiling, whichever way it points. A swing has its own: what the nose can follow.
  if (room === Infinity) {
    const had = Math.hypot(x, z), along = x * dx + z * dz;
    const top = Math.max(had, Math.max(cruise, Math.min(k.earned, had)) + allowance * k.power);
    room = Math.sqrt(Math.max(0, along * along + top * top - had * had)) - along;
  } else {
    // Turning onto the swing uses some of that, and with none left there is nothing to turn for.
    const gain = (x - k.fromX) * dx + (z - k.fromZ) * dz, share = gain > room ? room / gain : 1;
    x = k.fromX + (x - k.fromX) * share;
    z = k.fromZ + (z - k.fromZ) * share;
    room -= gain * share;
  }
  const push = Math.max(0, Math.min(k.push * (1 + (KICK.backPush - 1) * aft), room));
  x += dx * push;
  z += dz * push;
  // A swing keeps its own count of what is lent.
  k.own = k.way ? null : aft > 0 ? Math.min(k.earned, reverse) : k.earned;
  k.planX = x - k.fromX;
  k.planZ = z - k.fromZ;
}

const _step = { x: 0, z: 0, lent: false };
/** This step's change of velocity, or null. `lent` when the loan has to be told of it (lendSpeed). `limits`: { allowance, cruise, reverse, earned }. */
export function stepKick(ship, dt, limits) {
  const b = books.get(ship), k = b?.kick;
  if (!k) return null;
  k.age += dt;
  if (k.done >= k.steps) {
    k.own = null;
    if (k.age > KICK.holdS) b.kick = null;
    return null;
  }
  if (!k.begun) {
    k.begun = true;
    k.fromX = ship.vel.x;
    k.fromZ = ship.vel.z;
    k.earned = limits.earned;
  }
  if (!k.planned) {
    k.planned = true;
    plan(k, limits);
  }
  b.aft = goesBack(k.angle);
  const before = pushShare(k.done, k.steps), share = (pushShare(k.done + 1, k.steps) - before) / (1 - before);
  k.done += 1;
  _step.lent = k.way !== 0;
  _step.x = (k.planX - k.givenX) * share;
  _step.z = (k.planZ - k.givenZ) * share;
  k.givenX += _step.x;
  k.givenZ += _step.z;
  return _step;
}

/** For the picture: the push the jets show, in WU/s2 along the kick, dying away while the course is held. */
export function kickJet(ship, dt) {
  const k = liveKick(ship);
  if (!k || k.age >= KICK.holdS) return 0;
  return k.push / (k.steps * dt) * (1 - k.age / KICK.holdS);
}

function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}
