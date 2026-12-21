// X04 (crowd decision work): behavior-identical work elimination in the dense decision
// pass — fused reflex observation scan, one tag resolution per def per select, hoisted
// ram-approach gate + orbit obstacle rows, shared escort friendly rows, hoisted band /
// capital-variant tables. Every expectation below is hand-derived from the documented
// formulas; counting probes (getter-based) kill per-candidate-recompute mutants, and the
// two-ship cases kill stale-share mutants (a result shared across ships would mirror
// wrongly or not mirror at all).
import test from 'node:test';
import assert from 'node:assert/strict';

import { hashUnit, ManeuverKind, ObjectiveKind } from '../src/ai/contracts.js';
import { emptyReflexState, evaluateReflexes } from '../src/ai/reflexes.js';
import { ShipUtilitySelector } from '../src/ai/shipDecision.js';
import { ManeuverPlanner } from '../src/ai/maneuver.js';
import { selectDoctrineTarget, stepCombatDoctrine } from '../src/ai/combatDoctrine.js';
import {
  selectBodyLaunchCandidate,
  specialistPlanByDoctrine,
  specialistPlanByEnemyId,
  specialistPlanById,
} from '../src/ai/specialistPlans.js';

const TEMPER = Object.freeze({ id: 'test', verve: 0.5, poise: 0.5, weave: 0.5, dash: 1, aim: 0.5 });
const selfOf = (id, x = 0, z = 0, extra = {}) => ({
  id, team: 1, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius: 16,
  hullFraction: 1, heatFraction: 0, energyFraction: 1, tethered: false, ...extra,
});
const shipContact = (id, x, z, extra = {}) => ({
  id, kind: 'ship', team: 2, hostile: true, alive: true, valid: true, visible: true,
  confidence: 1, threat: 1, pos: { x, z }, vel: { x: 0, z: 0 }, tags: [], ...extra,
});
const reflex = (entityId, tick, self, contacts, reflexState, extra = {}) => evaluateReflexes(7, {
  entityId, tick, self, contacts, target: null,
  intent: { kind: 'intercept' }, temperament: TEMPER, reflexState, ...extra,
});
const approx = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < eps, `${actual}≈${expected}`);

test('reflex volley: nearest hostile projectile by miss distance wins; friendly fire ignored', () => {
  // p1: eta .5 miss 5 side -1. p2: eta .25 miss 3 side +1 (across = dz*vx = (-3)(-200) > 0).
  // p3 friendly at miss 0 must not count. Nearest by miss is p2 -> lateral +amp(100) at age 0.
  const p1 = { id: 'p1', kind: 'projectile', hostile: true, alive: true, pos: { x: 100, z: 5 }, vel: { x: -200, z: 0 }, tags: [] };
  const p2 = { id: 'p2', kind: 'projectile', hostile: true, alive: true, pos: { x: 50, z: -3 }, vel: { x: -200, z: 0 }, tags: [] };
  const p3 = { id: 'p3', kind: 'projectile', hostile: false, alive: true, pos: { x: 10, z: 0 }, vel: { x: -200, z: 0 }, tags: [] };
  const run = () => reflex('s1', 100, selfOf('s1'), [p1, p2, p3], emptyReflexState());
  const first = run();
  assert.equal(first.kind, 'volley_jink');
  assert.equal(first.lateral, 100); // side(+1) * (42 + 58*dash=1) * falloff(1)
  assert.deepEqual(run(), first, 'same inputs, fresh state: hash-identical output (no ambient RNG)');
});

test('reflex body dodge: reaction beat gates readiness; occlusion vetoes the dodge', () => {
  // Body (200,10) v(-200,0): eta 1.0, miss 10. Medium tier + dash 1: reaction =
  // 8 + 0 + windup 18 = 26 ticks. across = dz*pz = 10*(-1) < 0 -> sign +1 -> dodge (0,-1).
  // Notice precondition (seed 7, ship-body/body-a): 0.5352 < noticeBase 0.68.
  assert.ok(hashUnit(7, 'ship-body', 'body-a', 'body_dodge_notice') < 0.68);
  const body = { id: 'body-a', kind: 'hazard', alive: true, pos: { x: 200, z: 10 }, vel: { x: -200, z: 0 }, planarRadius: 10, visible: true, tags: [] };
  const rs = emptyReflexState();
  assert.equal(reflex('ship-body', 200, selfOf('ship-body'), [body], rs), null, 'first sighting: not ready');
  const dodge = reflex('ship-body', 226, selfOf('ship-body'), [body], rs);
  assert.equal(dodge.kind, 'body_dodge');
  // Base parity (6bcb89e probe): px = -vz/speed with vz=+0 gives -0 and sign=+1 keeps
  // it -0. JSON renders -0 as 0, so deepEqual/Object.is must pin the sign explicitly.
  assert.deepEqual(dodge.dodge, { x: -0, z: -1 });
  assert.ok(Object.is(dodge.dodge.x, -0), 'dodge.x is -0 (base: -vz/speed, vz=+0, sign=+1)');
  assert.ok(dodge.dodge.x === 0, 'dodge.x magnitude is zero');
  approx(dodge.dodgeAmp, 63); // (45 + 45*dash) * mediumAmp 0.7, age-0 falloff 1
  // Rock at (100,5) r20 sits on the self->body segment (clearance ~0 < 0.85*20): occluded.
  const rock = { id: 'occ', kind: 'hazard', alive: true, pos: { x: 100, z: 5 }, vel: { x: 0, z: 0 }, planarRadius: 20, visible: true, tags: [] };
  const rs2 = emptyReflexState();
  reflex('ship-body', 200, selfOf('ship-body'), [body, rock], rs2);
  assert.equal(reflex('ship-body', 226, selfOf('ship-body'), [body, rock], rs2), null);
});

test('reflex body tie: equal eta resolves to the smaller body id', () => {
  // body-a at (200,-10) and body-b at (200,10), both eta 1.0 miss 10. body-a wins the
  // sort; self sits above its line (across = (-10)(-1) > 0 -> sign -1) -> dodge (0,+1).
  const bB = { id: 'body-b', kind: 'hazard', alive: true, pos: { x: 200, z: 10 }, vel: { x: -200, z: 0 }, planarRadius: 10, visible: true, tags: [] };
  const bA = { id: 'body-a', kind: 'hazard', alive: true, pos: { x: 200, z: -10 }, vel: { x: -200, z: 0 }, planarRadius: 10, visible: true, tags: [] };
  const rs = emptyReflexState();
  reflex('ship-body', 300, selfOf('ship-body'), [bB, bA], rs);
  const out = reflex('ship-body', 326, selfOf('ship-body'), [bB, bA], rs);
  assert.equal(out.kind, 'body_dodge');
  assert.deepEqual(out.dodge, { x: 0, z: 1 });
  assert.ok(Object.is(out.dodge.x, 0) && !Object.is(out.dodge.x, -0), 'dodge.x is +0 (sign=-1 flips -0)');
});

test('reflex bodies are per-ship: same body contact, mirrored selves dodge oppositely', () => {
  // Kills stale-share: sharing ship A's verdict to ship B would give B the same {0,-1}.
  // B at z=20 sits below the z=10 line (across = (-10)(-1) > 0) -> dodge (0,+1).
  assert.ok(hashUnit(7, 'ship-b2', 'body-a', 'body_dodge_notice') < 0.68);
  const body = { id: 'body-a', kind: 'hazard', alive: true, pos: { x: 200, z: 10 }, vel: { x: -200, z: 0 }, planarRadius: 10, visible: true, tags: [] };
  const run = (entityId, z) => {
    const rs = emptyReflexState();
    reflex(entityId, 200, selfOf(entityId, 0, z), [body], rs);
    return reflex(entityId, 226, selfOf(entityId, 0, z), [body], rs);
  };
  const dodgeA = run('ship-body', 0).dodge;
  const dodgeB = run('ship-b2', 20).dodge;
  assert.deepEqual(dodgeA, { x: -0, z: -1 });
  assert.ok(Object.is(dodgeA.x, -0), 'ship A dodge.x is -0 (base parity)');
  assert.deepEqual(dodgeB, { x: 0, z: 1 });
  assert.ok(Object.is(dodgeB.x, 0) && !Object.is(dodgeB.x, -0), 'ship B dodge.x is +0 (mirrored sign flips -0)');
});

test('reflex scatter: same-team loss triggers, enemy death does not', () => {
  // side hash(7,'s3','reflex_side',0)=0.8552 >= .5 -> side +1; amp 55+45*weave(.5)=77.5;
  // age-0 lateral = side*amp*(0.5+0.5*1) = 77.5.
  assert.ok(hashUnit(7, 's3', 'reflex_side', 0) >= 0.5);
  const ally = shipContact('ally1', 100, 0, { team: 1, hostile: false });
  const rs = emptyReflexState();
  reflex('s3', 10, selfOf('s3'), [ally], rs);
  const scatter = reflex('s3', 11, selfOf('s3'), [{ ...ally, alive: false }], rs);
  assert.equal(scatter.kind, 'scatter_loss');
  assert.equal(scatter.lateral, 77.5);
  const foe = shipContact('foe1', 100, 50, { team: 2, hostile: true });
  const rs2 = emptyReflexState();
  reflex('s3', 10, selfOf('s3'), [foe], rs2);
  assert.equal(reflex('s3', 11, selfOf('s3'), [{ ...foe, alive: false }], rs2), null);
});

test('reflex cooldowns are per-ship state, never a neighbour\'s', () => {
  const proj = { id: 'pp', kind: 'projectile', hostile: true, alive: true, pos: { x: 50, z: -3 }, vel: { x: -200, z: 0 }, tags: [] };
  const rsA = emptyReflexState();
  assert.equal(reflex('sx', 100, selfOf('sx'), [proj], rsA)?.kind, 'volley_jink');
  rsA.burst = null; // harness poke: force a re-pick under A's live cooldown (100 + 120)
  assert.equal(reflex('sx', 101, selfOf('sx'), [proj], rsA), null, 'A is cooling down');
  const rsB = emptyReflexState();
  assert.equal(reflex('sx', 101, selfOf('sx'), [proj], rsB)?.kind, 'volley_jink', 'B has its own state');
});

test('reflex marked weave: hostile tracking from 160..900 earns the stance', () => {
  // phase = hash*2π = 5.7908; dir hash .3172 < .5 -> -1; amp = 14+32*.5 = 30 (aim .5).
  // lateral(90) = sin(90*.023*2π + phase) * 30 * (-1) ≈ +1.5747.
  const stalker = shipContact('st', 300, 0, { targetId: 'mw1' });
  const out = reflex('mw1', 90, selfOf('mw1'), [stalker], emptyReflexState());
  assert.equal(out.kind, 'marked_weave');
  const phase = hashUnit(7, 'mw1', 'marked_weave_phase') * Math.PI * 2;
  const dir = hashUnit(7, 'mw1', 'marked_weave_dir', 1) < 0.5 ? -1 : 1;
  approx(out.lateral, Math.sin(90 * 0.023 * Math.PI * 2 + phase) * 30 * dir, 1e-12);
});

test('reflex dense frame: one fused scan reads each contact a bounded number of times', () => {
  // Counting pos getters over a 42-contact frame. Fused scan measured 132 reads; the
  // per-body occlusion rescan mutant adds ≥84 (2 geometric bodies × 42 guards) -> >200.
  let posReads = 0;
  const cnt = (base) => {
    const o = { ...base };
    const p = base.pos;
    Object.defineProperty(o, 'pos', { get() { posReads++; return p; } });
    return o;
  };
  const contacts = [];
  for (let i = 0; i < 30; i++) {
    contacts.push(cnt({ id: `filler${i}`, kind: 'ship', team: i % 2 ? 2 : 1, hostile: i % 2 === 0, alive: true, pos: { x: 800 + i * 37, z: 600 - i * 11 }, vel: { x: 0, z: 0 }, tags: [] }));
  }
  contacts.push(cnt({ id: 'ally', kind: 'ship', team: 1, hostile: false, alive: true, pos: { x: 120, z: 30 }, vel: { x: 0, z: 0 }, tags: [] }));
  contacts.push(cnt({ id: 'stalker', kind: 'ship', team: 2, hostile: true, alive: true, targetId: 'dense1', pos: { x: 300, z: 0 }, vel: { x: 0, z: 0 }, tags: [] }));
  for (let i = 0; i < 3; i++) {
    contacts.push(cnt({ id: `proj${i}`, kind: 'projectile', hostile: true, alive: true, pos: { x: 60 + i * 40, z: -3 + i * 4 }, vel: { x: -200, z: 0 }, tags: [] }));
  }
  for (let i = 0; i < 4; i++) {
    contacts.push(cnt({ id: `body-${i}`, kind: 'hazard', alive: true, pos: { x: 200 + i * 15, z: 10 - i * 6 }, vel: { x: -200, z: 0 }, planarRadius: 10, visible: true, tags: [] }));
  }
  for (let i = 0; i < 3; i++) {
    contacts.push(cnt({ id: `rock${i}`, kind: 'hazard', alive: true, pos: { x: -300 - i * 80, z: 200 + i * 50 }, vel: { x: 0, z: 0 }, planarRadius: 25, visible: true, tags: [] }));
  }
  const out = reflex('dense1', 500, selfOf('dense1'), contacts, emptyReflexState());
  assert.equal(out?.kind, 'volley_jink');
  assert.ok(posReads <= 145, `pos reads ${posReads} exceeds the fused-scan bound (measured 132)`);
});

const engageDirective = (targetId = 'tgt') => ({
  squadId: 'sq', tactic: 'attack_run',
  objective: { kind: ObjectiveKind.ENGAGE, targetId, reason: 'x04_test' },
  formation: { slot: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, bound: 100, breakFormation: true },
});

test('selector: hand-scored engage pick, tie-break, missing target, heat lockout', () => {
  const sel = new ShipUtilitySelector({});
  const target = shipContact('tgt', 180, 0);
  const perception = { self: selfOf('sel1'), contacts: [target] };
  const defs = [
    { id: 'action_burst', tags: ['attack', 'ranged'], preferredRange: 180, targetKinds: ['ship'] },
    { id: 'action_tug', tags: ['tug'], preferredRange: 90, targetKinds: ['ship'] },
    { id: 'action_screen', tags: ['screen'], preferredRange: 0, targetKinds: [] },
  ];
  // burst: .05 + .48 (ENGAGE) + rangeFit(180/180=1)*.25 = .78 -> wins, ranged -> ORBIT.
  const picked = sel.select({ tick: 5, entityId: 'sel1', perception, directive: engageDirective(), actionDefs: defs, current: null, combatDoctrine: null });
  assert.equal(picked.actionId, 'action_burst');
  approx(picked.utility, 0.78, 1e-12);
  assert.equal(picked.maneuver.kind, ManeuverKind.ORBIT);
  // Exact utility tie -> smaller stable id wins (stableId locale order).
  const tie = sel.select({
    tick: 5, entityId: 'sel1', perception, directive: engageDirective(),
    actionDefs: [defs[0], { id: 'action_aardvark', tags: ['attack', 'ranged'], preferredRange: 180, targetKinds: ['ship'] }],
    current: null, combatDoctrine: null,
  });
  assert.equal(tie.actionId, 'action_aardvark');
  // No target contact: attack/tug ineligible; screen (.05+.08=.13) beats hold (.08).
  const noTarget = sel.select({
    tick: 5, entityId: 'sel1', perception: { self: selfOf('sel1'), contacts: [] },
    directive: engageDirective(), actionDefs: defs, current: null, combatDoctrine: null,
  });
  assert.equal(noTarget.actionId, 'action_screen');
  approx(noTarget.utility, 0.13, 1e-12);
  // Heat lockout is per-ship: the hot hull's heat-tagged attack is ineligible -> hold.
  const hot = sel.select({
    tick: 5, entityId: 'sel2',
    perception: { self: selfOf('sel2', 0, 0, { heatFraction: 0.95 }), contacts: [target] },
    directive: engageDirective(),
    actionDefs: [{ id: 'action_hot', tags: ['attack', 'heat'], preferredRange: 180, targetKinds: ['ship'] }],
    current: null, combatDoctrine: null,
  });
  assert.equal(hot.actionId, null);
  approx(hot.utility, 0.08, 1e-12);
});

test('selector hysteresis is per-ship: shared defs, different current, different pick', () => {
  // actionA .78; actionB (pref 204, dist 180): .05+.48+(1-24/204)*.25 = .750588.
  // Current-action hysteresis +.06 lifts B to .810588 only for the ship running it.
  const sel = new ShipUtilitySelector({});
  const target = shipContact('tgt', 180, 0);
  const defs = [
    { id: 'actionA', tags: ['attack', 'ranged'], preferredRange: 180, targetKinds: ['ship'] },
    { id: 'actionB', tags: ['attack', 'ranged'], preferredRange: 204, targetKinds: ['ship'] },
  ];
  const perception = { self: selfOf('sel1'), contacts: [target] };
  const boosted = sel.select({
    tick: 5, entityId: 'sel1', perception, directive: engageDirective(), actionDefs: defs,
    current: { actionId: 'actionB', targetId: 'tgt' }, combatDoctrine: null,
  });
  assert.equal(boosted.actionId, 'actionB');
  approx(boosted.utility, 0.8105882352941176, 1e-12);
  const plain = sel.select({
    tick: 5, entityId: 'sel1', perception, directive: engageDirective(), actionDefs: defs,
    current: null, combatDoctrine: null,
  });
  assert.equal(plain.actionId, 'actionA');
  approx(plain.utility, 0.78, 1e-12);
});

test('selector resolves def.tags once per def per pass (getter counting)', () => {
  // Flagged prepared defs (live SG-03 shape). Measured total reads: 8 = 3 selector
  // resolutions (1/def) + 5 legal-check reads on the selected def in doctrine.js.
  // A per-branch hasTag revert reads ~40+ here. Bound 12 absorbs legal-check variance.
  let reads = 0;
  const mkDef = (id, tags) => {
    const d = { id, preferredRange: 180, targetKinds: ['ship'], minCommitTicks: 12, switchMargin: 0.08, range: 240, metadata: {} };
    Object.defineProperty(d, 'tags', { get() { reads++; return tags; } });
    Object.defineProperty(d, '__spacefaceTacticalActionDef', { value: true });
    return d;
  };
  const defs = [mkDef('action_burst', ['attack', 'ranged']), mkDef('action_screen', ['screen']), mkDef('action_tug', ['tug'])];
  const sel = new ShipUtilitySelector({});
  const picked = sel.select({
    tick: 5, entityId: 'sel1',
    perception: { self: selfOf('sel1'), contacts: [shipContact('tgt', 180, 0)] },
    directive: engageDirective(), actionDefs: defs, current: null, combatDoctrine: null,
  });
  assert.equal(picked.actionId, 'action_burst');
  assert.ok(reads <= 12, `def.tags reads ${reads} exceeds the one-resolution-per-def bound`);
});

test('doctrine target: faction, confidence and id tie-breaks', () => {
  // Interceptor score: threat*5 + band(medium=1)*2. host-a and host-b tie at 12 ->
  // smaller id wins even though host-b is listed first. Friendly (threat 99) and
  // sub-confidence (0.54 < 0.55) contacts are excluded outright.
  const self = selfOf('d1', 0, 0, { roe: 'weapons_free', activity: { kind: 'attack_run', reason: 'x', targetId: 'host-a', startedTick: 0 } });
  const hostB = shipContact('host-b', 200, 100, { threat: 2, mobilityBand: 'medium' });
  const hostA = shipContact('host-a', 300, 0, { threat: 2, mobilityBand: 'medium' });
  const friendly = shipContact('friend', 50, 0, { hostile: false, threat: 99 });
  const lowConf = shipContact('host-c', 100, 0, { threat: 99, confidence: 0.54 });
  assert.equal(selectDoctrineTarget('interceptor_flyby', { self, contacts: [hostB, friendly, lowConf, hostA] })?.id, 'host-a');
});

test('escort scoring follows ward pressure, not raw threat', () => {
  // Ward at (0,500). presser: 1*4 + (1-100/900)*6 = 9.333. farheavy: 2*4 + 0 = 8.
  const self = selfOf('esc1', 0, 0, { team: 1, roe: 'weapons_free', activity: { kind: 'attack_run', reason: 'x', targetId: 'presser', startedTick: 0 } });
  const ward = shipContact('ward', 0, 500, { hostile: false, team: 1 });
  const presser = shipContact('presser', 0, 600, { threat: 1 });
  const farHeavy = shipContact('farheavy', 2000, 500, { threat: 2 });
  assert.equal(selectDoctrineTarget('escort_screen', { self, contacts: [ward, farHeavy, presser] })?.id, 'presser');
});

test('escort custody binds the carrier while the screen point uses the custody ward', () => {
  // Custody: cargo rank beats distance (rich carrier at 500 over plain at 10), so the
  // bind is 'carrier' and the screen point sits 160 Wu from the carrier toward the
  // presser: (500,0) + (-400,300)/500*160 = (372,96). Target scoring still uses the
  // nearest friendly as ward — sharing rows must not conflate the two picks.
  const self = selfOf('esc1', 0, 0, { team: 1, roe: 'weapons_free', activity: { kind: 'attack_run', reason: 'x', targetId: 'presser', startedTick: 0 } });
  const plain = shipContact('plain', 10, 0, { hostile: false, team: 1, cargoBand: 'empty' });
  const carrier = shipContact('carrier', 500, 0, { hostile: false, team: 1, cargoBand: 'rich' });
  const presser = shipContact('presser', 100, 300, { threat: 1 });
  const rec = stepCombatDoctrine(null, {
    seed: 3, tick: 400, entityId: 'esc1', doctrineId: 'escort_screen',
    perception: { self, contacts: [plain, carrier, presser] },
  });
  assert.equal(rec.targetId, 'presser');
  assert.equal(rec.custodyTargetId, 'carrier');
  approx(rec.flightPoint.x, 372, 1e-6);
  approx(rec.flightPoint.z, 96, 1e-6);
});

test('doctrine target change rebuilds the record mid-pass', () => {
  const self = selfOf('d1', 0, 0, { roe: 'weapons_free', activity: { kind: 'attack_run', reason: 'x', targetId: 'host-a', startedTick: 0 } });
  const hostA = shipContact('host-a', 300, 0, { threat: 3, mobilityBand: 'medium' });
  const hostB = shipContact('host-b', 250, 60, { threat: 1, mobilityBand: 'medium' });
  const rec1 = stepCombatDoctrine(null, {
    seed: 3, tick: 400, entityId: 'd1', doctrineId: 'interceptor_flyby',
    perception: { self, contacts: [hostA, hostB] },
  });
  assert.equal(rec1.targetId, 'host-a');
  assert.equal(rec1.phaseStartedTick, 400);
  const rec2 = stepCombatDoctrine(rec1, {
    seed: 3, tick: 401, entityId: 'd1', doctrineId: 'interceptor_flyby',
    perception: { self, contacts: [{ ...hostA, alive: false }, hostB] },
  });
  assert.equal(rec2.targetId, 'host-b');
  assert.equal(rec2.phaseStartedTick, 401, 'target change remakes the record this tick');
});

test('maneuver orbit fan: hand-derived pick against a blocking rock', () => {
  // Tangent (0,-1) (lateralSign -1, dist = radius = 240). Rock (0,-100) r30:
  // clearance 55.6, entry on the raw ray 100-55.6 = 44.4 < lookahead 110 -> fan engages.
  // Feasible offsets ±0.62/±0.95/±1.35 (across ≥ 55.6), arc 3 each, continuity 0:
  // score = 10000 + 900 + 55 - |offset|*25 -> -0.62 wins (first at max, +0.62 ties later).
  // Pick dir = rotate (0,-1) by -0.62 -> (-sin .62, -cos .62).
  const planner = new ManeuverPlanner({ seed: 11, config: { squadFrames: false } });
  const target = shipContact('tgt', 240, 0);
  const rock = { id: 'rock', kind: 'hazard', alive: true, pos: { x: 0, z: -100 }, vel: { x: 0, z: 0 }, planarRadius: 30, radius: 30, tags: ['solid'] };
  const self = selfOf('orb1', 0, 0, { hullId: 'ship_wasp' });
  const perception = { tick: 10, revision: 1, self, contacts: [target, rock] };
  const behavior = {
    maneuver: {
      kind: ManeuverKind.ORBIT, targetId: 'tgt', preferredRange: 240, lateralSign: -1,
      formationSlot: { x: 0, z: 0 }, formationVelocity: { x: 0, z: 0 }, formationBound: 170,
      breakFormation: true, reason: 'x04_orbit',
    },
  };
  const directive = {
    squadId: 'sq', tactic: 'attack_run', objective: { kind: 'engage' },
    formation: { slot: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, bound: 170, breakFormation: true, kind: 'x04' },
  };
  const req = planner.plan({ tick: 10, entityId: 'orb1', perception, behavior, directive });
  assert.equal(req.kind, ManeuverKind.ORBIT);
  approx(req.goal.unitX, -Math.sin(0.62), 1e-9);
  approx(req.goal.unitZ, -Math.cos(0.62), 1e-9);
});

test('maneuver contact index retargets on the same perception snapshot', () => {
  // Same perception object, new intent target: the cached index must resolve the new
  // target row this pass (not serve the previous target stale).
  const planner = new ManeuverPlanner({ seed: 11, config: { squadFrames: false } });
  const self = selfOf('idx1');
  const tgt = shipContact('tgt', 240, 0);
  const rock = { id: 'rock', kind: 'hazard', alive: true, pos: { x: 0, z: -100 }, vel: { x: 0, z: 0 }, planarRadius: 30, radius: 30, tags: ['solid'] };
  const perception = { tick: 10, revision: 1, self, contacts: [tgt, rock] };
  const first = planner._contactIndexFor(perception, 'tgt');
  assert.equal(first.target?.id, 'tgt');
  const second = planner._contactIndexFor(perception, 'rock');
  assert.equal(second.target?.id, 'rock');
  assert.equal(first, second, 'one index per snapshot; only the target slot retargets');
});

test('specialist body launch: eta tie to smaller id, overweight body excluded', () => {
  const player = { id: 'player', type: 'ship', alive: true, pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 } };
  const enemy = { id: 'e1', type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const bZ = { id: 'zz', type: 'asteroid', alive: true, pos: { x: 100, z: 10 }, vel: { x: 0, z: 0 }, physicsBody: { mass: 100 } };
  const bA = { id: 'aa', type: 'asteroid', alive: true, pos: { x: 100, z: -10 }, vel: { x: 0, z: 0 }, physicsBody: { mass: 100 } };
  const heavy = { id: 'heavy', type: 'wreck', alive: true, pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 }, physicsBody: { mass: 999 } };
  const state = { entities: new Map([[player.id, player], [enemy.id, enemy], [bZ.id, bZ], [bA.id, bA], [heavy.id, heavy]]) };
  // zz/aa share eta = sqrt(300²+10²)/170; tie -> smaller id 'aa'. heavy: mass 999 > 400.
  assert.equal(selectBodyLaunchCandidate(state, enemy, player)?.id, 'aa');
  assert.equal(specialistPlanByEnemyId('scissorwake')?.id, 'scissorwake');
  assert.equal(specialistPlanByDoctrine('scissorwake')?.id, 'scissorwake');
  assert.equal(specialistPlanByEnemyId('tether_control_raider')?.id, 'tether_cutter');
  assert.equal(specialistPlanById('nope'), null);
});
