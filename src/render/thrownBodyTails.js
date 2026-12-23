// The bright tail behind everything the player throws that is not a ship. A thrown ship carries its own
// plan (shipPitchPresentation.js); a rock, a wreck or a loose load gets the same one here, for exactly as
// long as the throw still counts: collisionConsequences.js owns the live carries in the worker, and the
// page gets them as `state.thrownCarryBodies`, id -> { life, until } (simReadModel.js projectThrownBodies).
import { resolveThrownBodyTrailPlan } from './masslinePresentation.js';

export const THROWN_TAIL_CAP = 24;

export function createThrownBodyTails() {
  return { rows: new Map(), spare: [], live: [], ended: [], flying: new Set(), input: { mode: 'tumbling', cause: 'thrown', playerCaused: true, isPlayer: false, alive: true } };
}

export function clearThrownBodyTails(book) {
  if (!book) return;
  for (const row of book.rows.values()) { row.body = null; book.spare.push(row); }
  book.rows.clear();
  book.live.length = 0;
  book.ended.length = 0;
  book.flying.clear();
}

function carryLives(state, body) {
  const row = state.thrownCarryBodies.get(body.id);
  return !!row && state.tick < row.until && row.life === (body.occupantGeneration ?? null);
}

/** Was this body the pilot's throw when it hit? The hit that stopped it has already struck it off the list. */
export function wasThrown(state, book, id) {
  return !!(book?.flying.has(id) || state?.thrownCarryBodies?.get?.(id));
}

/**
 * One drawn frame. `book.live` holds the bodies whose streak is due now, `book.ended` those whose tail
 * snapped off this frame while the body is still there. Rows are pooled: a throw allocates once.
 */
export function stepThrownBodyTails(state, book, dt, reduced, camX = 0, camZ = 0) {
  book.live.length = 0;
  book.ended.length = 0;
  book.flying.clear();
  const bodies = state?.thrownCarryBodies?.size > 0 ? state.thrownCarryBodies : null;
  if (bodies) {
    for (const id of bodies.keys()) {
      book.flying.add(id);
      const body = state.entities.get(id);
      if (!body || book.rows.has(body) || body.type === 'ship' || body.type === 'drone' || body.alive === false
        || !body.pos || !body.vel || !carryLives(state, body)) continue;
      if (book.rows.size >= THROWN_TAIL_CAP && !releaseFarther(book, body, camX, camZ)) continue;
      const row = book.spare.pop() || { body: null, age: 0, drawn: false, plan: {} };
      row.body = body;
      row.age = Infinity;
      row.drawn = false;
      startLeg(row);
      book.rows.set(body, row);
    }
  }
  for (const [body, row] of book.rows) {
    const here = body.alive !== false && body.pos && body.vel;
    if (here && bodies && carryLives(state, body)) {
      const input = book.input;
      input.velocityX = body.vel.x;
      input.velocityZ = body.vel.z;
      input.radius = body.radius;
      input.reduced = reduced;
      const plan = resolveThrownBodyTrailPlan(input, row.plan);
      row.age += dt;
      // A bank or a carom turns the throw: the tail starts again there, or it would lie through the wall.
      if (plan.active && plan.axisX * row.axisX + plan.axisZ * row.axisZ < 0.8) startLeg(row, plan);
      row.axisX = plan.axisX; row.axisZ = plan.axisZ;
      const flown = Math.hypot(body.pos.x - row.legX, body.pos.z - row.legZ) - (body.radius || 0);
      if (flown < plan.length) {
        plan.length = Math.max(0, flown);
        plan.centerOffset = (body.radius || 0) + plan.length * 0.5;
      }
      if (plan.active && plan.length > 3 && row.age >= 1 / plan.cadenceHz) {
        row.age = 0;
        row.drawn = true;
        book.live.push(row);
      }
      continue;
    }
    book.rows.delete(body);
    book.spare.push(row);
    if (here && row.drawn) book.ended.push(row);
  }
  return book;
}

function startLeg(row, plan = null) {
  row.legX = row.body.pos.x;
  row.legZ = row.body.pos.z;
  const v = row.body.vel;
  const speed = Math.hypot(v.x, v.z) || 1;
  row.axisX = plan ? plan.axisX : v.x / speed;
  row.axisZ = plan ? plan.axisZ : v.z / speed;
}

function releaseFarther(book, body, camX, camZ) {
  let far = null;
  let farD = (body.pos.x - camX) ** 2 + (body.pos.z - camZ) ** 2;
  for (const row of book.rows.values()) {
    const d = (row.body.pos.x - camX) ** 2 + (row.body.pos.z - camZ) ** 2;
    if (d > farD) { farD = d; far = row; }
  }
  if (!far) return false;
  book.rows.delete(far.body);
  book.spare.push(far);
  return true;
}
