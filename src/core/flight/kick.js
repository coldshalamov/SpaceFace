// Shift's one press: a slap in the direction the pilot chose.
//
// The held keys choose the way, off the nose: W+D ahead and right, D square right, S straight back, no keys
// straight on. A stick that points where to fly is taken at its word. The speed the ship already has turns to
// the new line, then a shove is added along it. It lands in the few steps on the hull's card and the nose stays
// the pilot's. All of it is on loan (lentSpeed.js). None of this is saved.
import { hullIdFromEntity } from '../../data/flightFeelEnvelopes.js';
import { hullFeelOf } from '../../data/hullFeel.js';
import { finite } from '../math.js';
import { pushShare } from './shapedPush.js';

const DEG = Math.PI / 180;
export const KICK = Object.freeze({
  gapS: 0.2,        // a press this soon after the last kick waits, and remembers its keys
  aimS: 0.13,       // a key that lands this soon after Shift was meant with it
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
      side: 0, back: false, ahead: false, keyAt: NEVER, // which keys are down, and when the last one landed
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
  dropKick(ship);
  b.side = 0;
  b.back = false;
  b.stick = null;
}

/** Once a flight step: which way the keys point, when the last one landed, and how far the nose has turned since. */
export function readKickKeys(ship, raw, now) {
  const b = bookOf(ship);
  const fore = raw.backing > 0 ? -raw.backing : finite(raw.moveZ);
  const across = finite(raw.turnIntentFromAim ? raw.moveX : raw.turnIntent || raw.moveX);
  if (raw.actions?.directionalStick === true) {
    const angle = Math.atan2(finite(raw.moveX), fore), heading = ship.rot + angle;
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
  b.ahead = fore > KEY;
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
  const b = bookOf(ship);
  b.ask = { at: now, aimedAt: now, angle: chosenAngle(b), side: b.side, back: false, line: false };
}

/**
 * The press that is due this step, or null: { angle, back, line }. `way` is which way round a tight rope the ship
 * is going (1 right, -1 left, 0 not). A press that does not say otherwise belongs to the swing, and has `line` set.
 */
export function dueKick(ship, now, way = 0) {
  const b = bookOf(ship), { ask, kick } = b;
  if (!ask) {
    // The press has gone and a key has just landed: the same kick, the other way.
    if (kick && now - kick.askedAt <= KICK.aimS + 1e-6 && b.keyAt > kick.aimedAt) {
      kick.aimedAt = b.keyAt;
      kick.angle = chosenAngle(b);
      kick.heading = ship.rot + kick.angle;
      kick.planned = false;
      kick.done = 0;
    }
    return null;
  }
  if (now - ask.at <= KICK.aimS + 1e-6 && b.keyAt > ask.aimedAt) {
    ask.aimedAt = b.keyAt;
    ask.angle = chosenAngle(b);
    ask.side = b.side;
  }
  if (now < b.readyAt - 1e-6) return null;
  b.ask = null;
  b.readyAt = now + KICK.gapS;
  ask.back = goesBack(ask.angle);
  ask.line = way !== 0 && !ask.back && (!ask.side || ask.side === way);
  return ask;
}

/**
 * Start the kick that is due. `power` is how much of it the tank could pay for, `drive` what the engines are fit
 * for, `push` the full shove in WU/s, `grip` the share of the old speed it turns, `steps` how many steps it takes.
 */
export function startKick(ship, now, ask, { power, drive, push, grip, steps }) {
  return bookOf(ship).kick = {
    askedAt: ask.at, aimedAt: ask.aimedAt, angle: ask.angle, heading: ship.rot + ask.angle, power: power * drive,
    push: push * power * drive, grip: grip * drive * Math.max(power, KICK.dryTurn), steps,
    done: 0, age: 0, begun: false, planned: false, own: null,
    fromX: 0, fromZ: 0, earned: 0, planX: 0, planZ: 0, givenX: 0, givenZ: 0,
  };
}

/** Down, but the last kick is too fresh for it to have landed yet. The engine waits for it. */
export function kickWaits(ship) {
  return !!books.get(ship)?.ask;
}

/** The course is held on the kick's line and the engine waits. Only the nose answers. */
export function kickHolds(ship) {
  const k = liveKick(ship);
  return !!k && (k.done < k.steps || (Math.abs(k.angle) > 0.02 && k.age < KICK.holdS * Math.min(1, k.power)));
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

/** The whole change of velocity this kick is for. */
function plan(k, { allowance, cruise, reverse }) {
  const vx = k.fromX, vz = k.fromZ, speed = Math.hypot(vx, vz), dx = Math.cos(k.heading), dz = Math.sin(k.heading);
  const mx = (1 - k.grip) * vx + k.grip * speed * dx, mz = (1 - k.grip) * vz + k.grip * speed * dz, m = Math.hypot(mx, mz);
  // Turning keeps all the speed. Going back on yourself spends it, as the brake does.
  const aft = Math.max(0, -Math.cos(k.angle)), kept = speed + (m - speed) * aft, scale = m > 1e-6 ? kept / m : 0;
  let x = mx * scale, z = mz * scale;
  // The shove stops at the boost ceiling, whichever way it points.
  const along = x * dx + z * dz, top = Math.max(kept, Math.max(cruise, Math.min(k.earned, kept)) + allowance * k.power);
  const room = Math.sqrt(Math.max(0, along * along + top * top - kept * kept)) - along;
  const push = Math.max(0, Math.min(k.push * (1 + (KICK.backPush - 1) * aft), room));
  x += dx * push;
  z += dz * push;
  k.own = aft > 0 ? Math.min(k.earned, reverse) : k.earned;
  k.planX = x - vx;
  k.planZ = z - vz;
}

const _step = { x: 0, z: 0 };
/** This step's change of velocity, or null. `limits`: { allowance, cruise, reverse, earned }. */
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
