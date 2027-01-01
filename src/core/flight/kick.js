// Shift's one press: a slap in the direction the pilot chose.
//
// The held keys choose the way, off the nose: W+D ahead and right, D square right, S straight back, no keys
// straight on. A stick that points where to fly is taken at its word. The speed the ship already has turns to
// the new line, then a shove is added along it. It lands in the few steps on the hull's card and the nose stays
// the pilot's. All of it is on loan (lentSpeed.js). None of this is saved.
//
// Going round a tight rope, a press that does not say otherwise belongs to the swing: same kick, along the way
// round. A plate drive's pulse as Shift comes up and Pinball Rush's release are kicks too.
//
// The sling: Shift and F together, either first. Ship and load shove off each other, each along the way it was
// going, shared by weight. Together is all of it and further apart is less. It needs a real swing, and a key
// pressed after F is a new order and beats it.
import { hullIdFromEntity } from '../../data/flightFeelEnvelopes.js';
import { hullFeelOf } from '../../data/hullFeel.js';
import { finite } from '../math.js';
import { queuePhysicsImpulse } from '../physicsAuthority.js';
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
export const SLING = Object.freeze({
  trueS: 0.034,     // Shift and F this close together are dead on
  beatS: 0.3,       // further apart than this they are two separate things
  edge: 0.25,       // what is left of the sling at beatS
  from: 0.7,        // rad gone round before it is a swing at all. All of one is half a lap
  omega: 2,         // rad/s round the load that is a full swing
});
const KEY = 0.3;            // how far a stick goes before it counts as a key
const KEEP_S = 0.12;        // long enough for a let-go to have landed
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
      press: null, cut: null,                           // the last press a let-go can use, and the last let-go
      gain: 0, keep: null,                              // speed on its way that is his for good, and what that comes to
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

/** The turn key he is holding: 1 right, -1 left, 0 neither. */
export function heldTurn(ship) {
  return books.get(ship)?.side || 0;
}

/** W is down. */
export function heldAhead(ship) {
  return books.get(ship)?.ahead === true;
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

/** The press that is due this step, or null. `line`: { way, x, z, room, vx, vz }, the rope he is going round
 *  (flightV3.js). `roped`: he holds one at all, so the last let-go is over. */
export function dueKick(ship, now, line = null, roped = !!line) {
  const b = bookOf(ship), { ask, kick } = b;
  if (!ask) {
    // The press has gone and a key has just landed: the same kick, the other way. Round a rope only a key that
    // says otherwise changes it.
    if (kick && keyLanded(b, kick.askedAt, kick.aimedAt, now)) {
      kick.aimedAt = now;
      if (kick.way && !b.back && (!b.side || b.side === kick.way)) return null;
      if (kick.sling) {
        // It has gone off. Only a key that was part of a press made after F sends the ship elsewhere.
        if (!kick.late || now - kick.askedAt > KICK.chordS + 1e-6 || !(b.side || b.back || b.stick !== null)) return null;
        kick.sling = false;
        kick.push = kick.free.push;
        kick.grip = kick.free.grip;
        b.gain = 0;
      }
      b.press = null;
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
  const { cut } = b;
  if (!roped && cut?.spin > 0 && lives(cut) && !ordersElsewhere(b, ask, cut)) ask.beat = beat(ask.at - cut.at);
  if (now < b.readyAt - 1e-6 && !ask.beat) return null; // a sling does not wait its turn: the load is leaving
  b.ask = null;
  return belongs(ask, line);
}

/** 1 when the two keys were together, falling to SLING.edge, then nothing. */
function beat(apartS) {
  const late = Math.abs(apartS) - SLING.trueS;
  if (late <= 1e-6) return 1;
  const share = late / (SLING.beatS - SLING.trueS);
  return share > 1 + 1e-6 ? 0 : 1 - (1 - SLING.edge) * share;
}
const lives = (cut) => cut.load.alive !== false && cut.load.occupantGeneration === cut.life;
/** S always, and a turn key or a stick that moved after F. The turn he was still holding from the swing is not one. */
function ordersElsewhere(b, ask, cut) {
  return goesBack(ask.angle) || (b.keyAt > cut.at && (b.side !== 0 || b.stick !== null)) || (b.side !== 0 && b.side !== cut.side);
}

/** How much of a swing `swept` radians is: nothing for a touch, all of one from half a lap on. */
export function swingShare(swept) {
  return Math.max(0, Math.min(1, (swept - SLING.from) / (Math.PI - SLING.from)));
}

/**
 * F let go of a loaded rope. `dv` is what the Rope itself is throwing him with, `omega` and `swept` how fast
 * (to the right, seen from above) and how far he was going round.
 * When Shift went down just before, this is the sling: its receipt (tellSling), else null.
 */
export function letGo(ship, load, { now, omega, swept, dv }) {
  const b = books.get(ship), way = Math.sign(omega);
  if (!b) return null; // nobody has flown it yet, or it is the saucer
  const { press } = b, spin = Math.min(1, Math.abs(omega) / SLING.omega) * swingShare(swept);
  b.cut = { at: now, load, life: load.occupantGeneration, spin: spin > 0.05 ? spin : 0, side: b.side === way ? way : 0 };
  b.press = null;
  b.gain = dv;
  const grade = press ? beat(now - press.at) : 0;
  if (!(grade > 0 && b.cut.spin > 0)) return null;
  // What the press has already pushed him is part of it, and so is what he has paid.
  return shoveOff(ship, b, now, grade, { ...press, landed: press.kick.pushed });
}

const massOf = (body) => finite(body.physicsBody?.mass) || finite(body.mass) || 1;
/** Ship and load shove off each other, each along its own path. The lighter one gets more. */
function shoveOff(ship, b, now, grade, { at, sling, power, paid, landed, steps, push, grip }) {
  const { load, spin } = b.cut, m = massOf(ship), fixed = load.physicsBody?.dynamic === false, M = massOf(load);
  const his = fixed ? 1 : M / (m + M), size = sling * power * grade * spin, its = size * (1 - his);
  const mine = Math.max(0, (size - landed) * his); // the rope has shared what landed in the same way
  // He has paid for a kick and never gets less than one, but only `mine` can be his to keep.
  const late = at > b.cut.at, shove = Math.max(mine, push - landed);
  const v = Math.hypot(ship.vel.x, ship.vel.z), w = Math.hypot(load.vel.x, load.vel.z);
  const loadDv = its > 1 && w > 1 ? its : 0, loadHeading = Math.atan2(load.vel.z, load.vel.x);
  if (loadDv) queuePhysicsImpulse(load, { x: load.vel.x / w * its * M, y: 0, z: load.vel.z / w * its * M });
  b.cut.spin = 0; // one let-go, one sling
  b.gain += mine * grade; // the sloppier it was, the more of it is only lent
  b.kick = { ...blankKick(at, steps), sling: true, late, heading: v > 1 ? Math.atan2(ship.vel.z, ship.vel.x) : ship.rot,
    power, push: shove, owes: 1 - paid, free: { push, grip } };
  return { targetId: load.id, grade, shipDv: shove, loadDv, loadHeading, late };
}

/** The one receipt of a sling, whichever key came last. */
export function tellSling(bus, ship, slung, heading = liveKick(ship)?.heading ?? ship.rot) {
  bus?.emit?.('massline:sling', { shipId: ship.id, heading, ...slung });
}

function blankKick(askedAt, steps) {
  return { askedAt, aimedAt: askedAt, angle: 0, power: 0, heading: 0, push: 0, grip: 0, steps, sling: false, late: false, free: null,
    way: 0, room: Infinity, lineVx: 0, lineVz: 0,
    owes: 0, fresh: true, done: 0, age: 0, begun: false, planned: false, own: null, pushed: 0,
    fromX: 0, fromZ: 0, earned: 0, planX: 0, planZ: 0, planPush: 0, givenX: 0, givenZ: 0 };
}

/**
 * Start the kick that is due. `power` is how much of it the tank could pay for, `drive` what the engines are fit
 * for, `push` the full shove in WU/s, `grip` the share of the old speed it turns, `steps` how many steps it takes.
 * `sling` is what he and a load share in WU/s, for a press that can be half of a let-go, and `paid` the share of the
 * price this kick is taking.
 */
export function startKick(ship, now, ask, { power, drive, push, grip, steps, sling = 0, paid = 1 }) {
  const b = bookOf(ship), { line } = ask;
  b.readyAt = now + KICK.gapS;
  const whole = power * drive, shove = push * whole, turn = grip * drive * Math.max(power, KICK.dryTurn);
  if (ask.beat) {
    ask.slung = shoveOff(ship, b, now, ask.beat, { at: ask.at, sling, power: whole, paid: 1, landed: 0, steps, push: shove, grip: turn });
    return b.kick;
  }
  const kick = b.kick = { ...blankKick(ask.at, steps), aimedAt: ask.aimedAt, angle: line ? 0 : ask.angle, power: whole,
    heading: line ? Math.atan2(line.z, line.x) : ship.rot + ask.angle, push: shove, grip: turn };
  if (line) {
    kick.way = line.way;
    kick.room = line.room;
    kick.lineVx = line.vx;
    kick.lineVz = line.vz;
  }
  // F may follow. A press that said another way is no part of a let-go.
  if (sling) b.press = line || Math.abs(ask.angle) < 0.3 ? { at: ask.at, sling, power: whole, paid, steps, push: shove, grip: turn, kick } : null;
  return kick;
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

const KNOCK = 5;            // WU/s: less than this from outside is only the solver's own noise
/** What a blast, a well or a hit has added since the kick began, over all the kick itself has given. It is his. What
 *  a wall takes and hands back never adds up to more than he came with. */
function knocked(k, ship) {
  const extra = Math.hypot(ship.vel.x, ship.vel.z) - Math.hypot(k.fromX + k.givenX, k.fromZ + k.givenZ);
  return extra > KNOCK ? extra : 0;
}

const _loan = { own: null, floor: 0 };
/**
 * What the loan has to know this step. `own` is the speed that is the pilot's whatever the ship is doing now, or
 * null with no kick landing. `floor` is the pace he could hold without it: reverse speed while he is backing out.
 */
export function kickLoan(ship, cruise, reverse) {
  const b = books.get(ship);
  if (b?.aft && !b.kick && ship.vel.x * Math.cos(ship.rot) + ship.vel.z * Math.sin(ship.rot) > 0) b.aft = false;
  const k = b?.kick;
  _loan.own = k && k.own !== null ? k.own + knocked(k, ship) : b?.keep?.own ?? null;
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
  if (k.sling) room = k.push;
  else if (room === Infinity) {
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
  const push = k.planPush = Math.max(0, Math.min(k.push * (1 + (KICK.backPush - 1) * aft), room));
  x += dx * push;
  z += dz * push;
  // A swing keeps its own count of what is lent.
  k.own = k.way || k.sling ? null : aft > 0 ? Math.min(k.earned, reverse) : k.earned;
  k.planX = x - k.fromX;
  k.planZ = z - k.fromZ;
}

const _step = { x: 0, z: 0, lent: false };
/** This step's change of velocity, or null. `lent` when the loan has to be told of it (lendSpeed).
 *  `limits`: { allowance, cruise, reverse, earned, keep }, `keep` the most a let-go leaves him with for good. */
export function stepKick(ship, dt, limits) {
  const b = books.get(ship), k = b?.kick;
  if (b?.keep && (b.keep.leftS -= dt) <= 0) b.keep = null;
  if (b?.gain) {
    const had = Math.max(limits.earned, b.keep?.own ?? 0);
    b.keep = { own: Math.max(had, Math.min(had + b.gain, limits.keep)), leftS: KEEP_S };
    b.gain = 0;
  }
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
  k.pushed += k.planPush * share;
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
