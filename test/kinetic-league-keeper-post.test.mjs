// Row 8 — the keeper goal gate is per serve. A post graze on shot 1 used to void every
// later crossing in the match because the gate read the match-long postHits count.
// The stepper is the isolated match integrator (`stepSession` -> `integrateMatch`), so the
// post contact below arrives through the same contact resolver the live venue feeds.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSession,
  deserializeSession,
  resultView,
  serializeSession,
  stepSession,
} from '../src/sports/kineticLeague/session.js';

const DT = 1 / 60;

function liveBall(session) {
  return session.bodies.find((b) => b.role === 'ball' && b.alive);
}

function waitForServe(session, shot) {
  for (let i = 0; i < 200 && !(session.phase === 'play' && session.shots === shot); i += 1) {
    stepSession(session, {}, DT);
  }
  assert.equal(session.phase, 'play', `serve ${shot + 1} reached`);
  assert.equal(session.shots, shot, `shot counter at ${shot}`);
  return liveBall(session);
}

function stepUntilResolved(session, ticks = 700) {
  for (let i = 0; i < ticks && session.phase === 'play'; i += 1) stepSession(session, {}, DT);
}

// A real ship contact is what makes a shot legal to score: noteTouch sets touchAt.
function touchBallWithShip(session) {
  const ball = liveBall(session);
  for (let i = 0; i < 300 && !session.playerTouched; i += 1) {
    stepSession(session, { thrustZ: -1 }, DT);
  }
  assert.equal(session.playerTouched, true, 'the ship reached the served ball');
  return ball;
}

function aimAt(ball, x, z, speed = 90) {
  const dx = x - ball.x;
  const dz = z - ball.z;
  const len = Math.hypot(dx, dz) || 1;
  ball.vx = (dx / len) * speed;
  ball.vz = (dz / len) * speed;
}

function shootAroundKeeper(session, x) {
  touchBallWithShip(session);
  const ball = liveBall(session);
  // Around the keeper (static at x 0, radius 6.4) and inside the aperture (|x| + 4 <= 20).
  aimAt(ball, x, -72);
  stepUntilResolved(session);
}

test('a post graze on shot 1 no longer voids a clean crossing on shot 2', () => {
  const session = createSession('kl-01', { practice: true });
  assert.equal(session.ok, true, session.reason);
  assert.equal(session.event.sport, 'keeper');
  assert.equal(session.event.shots, 3);
  assert.equal(session.postHits, 0);
  assert.equal(session.postHitsAtServe, 0);

  // Shot 1: the ball runs into the left post (x -23, z -70, radius 4.6). The contact
  // resolver counts the graze; the rebound never reaches the goal and the shot times out.
  const ball = liveBall(session);
  ball.x = -23;
  ball.z = -58;
  ball.vx = 0;
  ball.vz = -50;
  for (let i = 0; i < 30 && session.postHits === 0; i += 1) stepSession(session, {}, DT);
  assert.equal(session.postHits, 1, 'the post graze is counted through the contact resolver');
  stepUntilResolved(session);

  // Shot 2 serves with the match-long post count already at 1. The per-serve mark
  // means the gate is open for this shot.
  const shot2 = waitForServe(session, 1);
  assert.ok(shot2, 'shot 2 ball is live');
  assert.equal(session.postHits, 1, 'the match-long count survives the serve');
  assert.equal(session.postHitsAtServe, 1, 'the per-serve mark moves with the serve');
  shootAroundKeeper(session, 10);
  assert.equal(session.goals, 1, 'the clean crossing scores after the earlier post graze');
  assert.equal(session.lastTouch, 'player');

  // Shot 3 scores too: a 2-of-3, need-2 match is won, and the match-long post count
  // still marks it not clean.
  waitForServe(session, 2);
  shootAroundKeeper(session, 10);
  assert.equal(session.goals, 2);
  assert.equal(session.phase, 'finished');
  assert.equal(session.won, true);
  const view = resultView(session);
  assert.equal(view.won, true);
  assert.equal(view.clean, false, 'a match with a post graze is never clean');
  assert.equal(session.postHits, 1);
});

test('a post-free keeper match stays clean at the result view', () => {
  const session = createSession('kl-01', { practice: true });
  assert.equal(session.ok, true, session.reason);
  for (let shot = 0; shot < session.event.shots; shot += 1) {
    waitForServe(session, shot);
    shootAroundKeeper(session, 10);
  }
  assert.equal(session.phase, 'finished');
  assert.equal(session.won, true);
  assert.equal(session.goals, 3);
  assert.equal(session.postHits, 0);
  assert.equal(resultView(session).clean, true);
});

test('postHitsAtServe round-trips through a save and old saves load with the gate open', () => {
  const session = createSession('kl-01', { practice: true });
  session.postHits = 2;
  session.postHitsAtServe = 1;
  const saved = serializeSession(session);
  assert.equal(saved.postHitsAtServe, 1);
  const loaded = deserializeSession(JSON.parse(JSON.stringify(saved)));
  assert.equal(loaded.ok, true, loaded.reason);
  assert.equal(loaded.postHits, 2);
  assert.equal(loaded.postHitsAtServe, 1);

  // A save from before the per-serve mark existed: no field, so 0 — the gate stays
  // open for a shot already in flight rather than voiding it on load.
  const legacy = JSON.parse(JSON.stringify(saved));
  delete legacy.postHitsAtServe;
  const old = deserializeSession(legacy);
  assert.equal(old.ok, true, old.reason);
  assert.equal(old.postHits, 2);
  assert.equal(old.postHitsAtServe, 0);
});
