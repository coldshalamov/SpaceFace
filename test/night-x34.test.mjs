// test/night-x34.test.mjs — X34 'Adventure encounter ownership'.
// Bellhop, Holdfast and Shepherd-12 used to re-walk the whole roster several
// times per tick/seam (robot scan + member filter + anchored/claimed filters
// + census re-reads). They now take one list-ordered snapshot per entry point
// and re-read only where a spawn announce could have run live listeners over
// the roster — the same points the old code re-scanned. These pins drive the
// real init/update/kill/sector-enter producers and check: activation
// membership (incl. pre-placed stamped bodies adopted by identity), active
// tick behaviour and list-order picks, fragment/member loss mid-encounter,
// just-spawned member visibility in the same tick's census/seat/ring paths,
// sector-departure cleanup removing only owned bodies, owner-killed-mid-spawn
// races, the map-miss list fallback in _entity, and roster-read counts that
// separate the old multi-pass walks from the single-pass snapshot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BELLHOP } from '../src/data/bellhop.js';
import { HOLDFAST } from '../src/data/holdfast.js';
import { SHEPHERD12 } from '../src/data/shepherd12.js';
import { VERGE_LINE_TRIAL } from '../src/data/factions/vergelayers.js';
import { createBellhop, bellhopSpec, bellhopCrystalSpec } from '../src/systems/bellhop.js';
import { createHoldfast } from '../src/systems/holdfast.js';
import { createShepherd12, shepherd12MemberSpec } from '../src/systems/shepherd12.js';
import { holdfastClampSpot } from '../src/characters/holdfastRules.js';
import { shepherd12Member, shepherd12Shy } from '../src/characters/shepherd12Rules.js';
import { PHOEBE_CHIME_POST } from '../src/data/phoebePracticeConnection.js';
import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';

function makeWorld(sectorId) {
  const bus = createBus();
  const popups = [];
  const grants = [];
  bus.on('comms:popup', (p) => popups.push(p));
  bus.on('economy:grantCredits', (p) => grants.push(p));
  const player = {
    id: 7, occupantGeneration: 1, alive: true, isPlayer: true, type: 'ship',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {},
  };
  const state = {
    run: { kind: 'adventure' },
    world: { currentSectorId: sectorId },
    story: { flags: {} },
    simTime: 100,
    tick: 60,
    playerId: player.id,
    player,
    entityList: [player],
    entities: new Map([[player.id, player]]),
  };
  const helpers = {
    spawnEntity(spec) {
      const e = {
        id: 900 + state.entityList.length,
        occupantGeneration: 100 + state.entityList.length,
        alive: true, ...spec,
      };
      state.entityList.push(e);
      state.entities.set(e.id, e);
      return e;
    },
    removeEntity(id) { const e = state.entities.get(id); if (e) e.alive = false; },
    sectorCookProviders: [],
  };
  return { bus, popups, grants, player, state, helpers };
}

const says = (popups, prefix) => popups.filter((p) => String(p.id).startsWith(prefix));
const impulsesOf = (e) => {
  const cmds = consumePhysicsCommand(e);
  return cmds && cmds.impulses ? cmds.impulses : [];
};
function foreignBody(state, id, data = {}) {
  const e = {
    id, alive: true, type: 'debris', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    mass: 10, radius: 5, data,
  };
  state.entityList.push(e);
  state.entities.set(id, e);
  return e;
}
function preplaced(state, id, spec) {
  const e = { id, occupantGeneration: id, alive: true, ...spec };
  state.entityList.push(e);
  state.entities.set(id, e);
  return e;
}
function depart(state, bus) {
  state.world.currentSectorId = 'sector_elsewhere';
  bus.emit('sector:enter', { sectorId: 'sector_elsewhere' });
}
// Wrap the roster in a counting proxy: one numeric-index read per roster
// element per pass (filter and for-of alike). Spawn pushes are sets, not
// reads, and the systems' snapshot filters run over plain snapshot arrays.
function countRosterReads(state, isRobot) {
  const list = state.entityList;
  for (const r of list.filter(isRobot)) {
    list.splice(list.indexOf(r), 1);
    list.push(r);
  }
  const counter = { reads: 0 };
  state.entityList = new Proxy(list, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^(0|[1-9]\d*)$/.test(prop)) counter.reads += 1;
      return Reflect.get(target, prop, receiver);
    },
  });
  return { counter, length: list.length };
}
function fillers(state, n, startId = 5000) {
  for (let i = 0; i < n; i += 1) foreignBody(state, startId + i);
}

// ---------------------------------------------------------------- bellhop
const robotB = (s) => s.entityList.find((e) => e.alive && e.data?.bellhop);
const crystalsB = (s) => s.entityList.filter((e) => e.alive && e.data?.bellhopCrystal);
const byNote = (s, i) => crystalsB(s).find((e) => e.data.bellhopCrystalIndex === i);
function ringB(bus, state, crystal) {
  bus.emit('physics:impact', {
    aId: 7, bId: crystal.id, backend: 'rapier-dynamic', tick: state.tick,
    aGeneration: 1, bGeneration: crystal.occupantGeneration,
    impulse: BELLHOP.minImpulse, pos: { x: crystal.pos.x, z: crystal.pos.z },
  });
  state.tick += BELLHOP.ringDebounceTicks;
}
function fixtureB(pre) {
  const w = makeWorld(BELLHOP.sectorId);
  if (pre) pre(w.state);
  const sys = createBellhop();
  sys.init({ state: w.state, bus: w.bus, helpers: w.helpers });
  return { ...w, sys };
}

test('bellhop activation: pre-placed stamped crystal adopted by identity, no duplicate seat', () => {
  let adopted;
  const { state } = fixtureB((s) => { adopted = preplaced(s, 501, bellhopCrystalSpec(2, false)); });
  assert.ok(robotB(state));
  assert.equal(crystalsB(state).length, BELLHOP.crystalCount);
  assert.equal(byNote(state, 2), adopted, 'the stamped body already on the floor is the member');
  assert.equal(new Set(crystalsB(state).map((e) => e.data.bellhopCrystalIndex)).size, 5);
});

test('bellhop active tick: drift-home picks the first tuner in list order, never the second', () => {
  const { state, helpers, sys } = fixtureB();
  const first = robotB(state);
  const second = helpers.spawnEntity(bellhopSpec());
  first.pos = { x: PHOEBE_CHIME_POST.x + 300, z: PHOEBE_CHIME_POST.z };
  sys.update(0.5, state);
  const toward = impulsesOf(first);
  assert.equal(toward.length, 1);
  assert.ok(toward[0].x < 0, 'the first-listed tuner is the one walked home');
  assert.equal(impulsesOf(second).length, 0);
});

test('bellhop member loss: shattered crystal re-hung same tick and ringable through the map path', () => {
  const { state, bus, sys } = fixtureB();
  const dead = byNote(state, BELLHOP.song[0]);
  dead.alive = false;
  bus.emit('entity:killed', { id: dead.id, killerId: 7 });
  sys.update(0.5, state);
  const rehung = byNote(state, BELLHOP.song[0]);
  assert.ok(rehung && rehung !== dead && rehung.alive, 'the floor owes the seat back within the tick');
  assert.equal(crystalsB(state).length, BELLHOP.crystalCount);
  ringB(bus, state, rehung);
  assert.equal(state.story.flags.bellhop_progress, 1, 'just-spawned crystal judges like any member');
});

test('bellhop member loss after the song: re-hung spare comes back tuned', () => {
  const { state, bus, sys, grants } = fixtureB();
  for (const note of BELLHOP.song) ringB(bus, state, byNote(state, note));
  assert.equal(grants.length, 1);
  const dead = byNote(state, 1);
  dead.alive = false;
  sys.update(0.5, state);
  assert.equal(byNote(state, 1).data.bellhopTuned, true);
});

test('bellhop departure: sector leave removes only owned bodies, foreign bodies live', () => {
  const { state, bus } = fixtureB();
  const owned = [robotB(state), ...crystalsB(state)];
  const foreign = foreignBody(state, 6001, { holdfastSpire: true });
  const plain = foreignBody(state, 6002);
  depart(state, bus);
  assert.ok(owned.every((e) => !e.alive), 'tuner and crystals left with the sector');
  assert.ok(foreign.alive && plain.alive && state.player.alive, 'foreign bodies untouched');
});

test('bellhop race: tuner swapped out by a spawn listener mid-housekeep — the replacement is drifted', () => {
  const { state, bus, helpers, sys } = fixtureB();
  const robot = robotB(state);
  const dead = byNote(state, 0);
  dead.alive = false;
  const origSpawn = helpers.spawnEntity;
  let armed = true;
  let replacement = null;
  helpers.spawnEntity = (spec) => {
    const e = origSpawn(spec);
    if (armed && spec.data?.bellhopCrystal === true) {
      armed = false;
      robot.alive = false; // old owner taken down mid-tick...
      replacement = origSpawn(bellhopSpec()); // ...and a new owner stood up
      replacement.pos = { x: PHOEBE_CHIME_POST.x + 300, z: PHOEBE_CHIME_POST.z };
    }
    return e;
  };
  sys.update(0.5, state);
  assert.ok(byNote(state, 0), 'housekeep finished its restock');
  assert.ok(replacement, 'the listener swap happened');
  assert.equal(impulsesOf(robot).length, 0, 'no impulse on the taken-down owner');
  const toward = impulsesOf(replacement);
  assert.equal(toward.length, 1, 'the fresh _robot read sees the replacement owner');
  assert.ok(toward[0].x < 0);
});

test('bellhop _entity fallback: a list-only victim (map miss) still resolves by id', () => {
  const { state, bus, popups } = fixtureB();
  const ghost = {
    id: 777, occupantGeneration: 7, alive: true, type: 'drone', mass: 48,
    pos: { ...BELLHOP.post }, vel: { x: 0, z: 0 }, data: { ...bellhopSpec().data },
  };
  state.entityList.push(ghost); // deliberately not in state.entities
  ghost.alive = false;
  bus.emit('entity:killed', { id: 777, killerId: 7 });
  assert.equal(state.story.flags.bellhop_gone, true, 'map-miss falls back to the list find');
  assert.equal(says(popups, 'bellhop_gone').length, 1);
});

test('bellhop counting: one tick reads the roster once for tuner plus crystals', () => {
  const { state, sys } = fixtureB();
  fillers(state, 60);
  const { counter, length } = countRosterReads(state, (e) => e.data?.bellhop === true);
  sys.update(0.5, state);
  // Old path: housekeep crystal filter (L) + robot scan to the tail (L) = 2L.
  // (The practice-recognition scan lives in phoebePracticeConnection.js and
  // only runs with a recorded outcome in flight mode — not this fixture.)
  // New path: one _owned pass (L).
  assert.ok(counter.reads >= length - 2, `expected at least one full pass, got ${counter.reads}`);
  assert.ok(counter.reads < 1.5 * length, `expected <1.5 passes, got ${counter.reads} over ${length}`);
  assert.ok(robotB(state), 'the counted tick still ran the live census');
});

// -------------------------------------------------------------- holdfast
const robotH = (s) => s.entityList.find((e) => e.alive && e.data?.holdfast);
const spiresH = (s) => s.entityList.filter((e) => e.alive && e.data?.holdfastSpire);
const looseH = (s) => spiresH(s).filter((e) => !e.data?.holdfastAnchored);
const anchoredH = (s) => spiresH(s).filter((e) => e.data?.holdfastAnchored === true);
const fragsH = (s) => s.entityList.filter((e) => e.alive && e.data?.holdfastFragment);
const bySpire = (s, i) => spiresH(s).find((e) => e.data.holdfastSpireIndex === i);
const parkAt = (spire, state, socket) => {
  spire.pos = { ...holdfastClampSpot(socket, robotH(state).pos) };
  spire.vel = { x: 0, z: 0 };
};
function fixtureH(pre) {
  const w = makeWorld(HOLDFAST.sectorId);
  if (pre) pre(w.state, w.helpers);
  const sys = createHoldfast();
  sys.init({ state: w.state, bus: w.bus, helpers: w.helpers });
  return { ...w, sys };
}
function seatSocket(state, sys, socket) {
  const spire = looseH(state)[0];
  parkAt(spire, state, socket);
  sys.update(0.5, state);
  return spire;
}

test('holdfast activation: pre-placed stamped spire adopted by identity, stock topped to six', () => {
  let adopted;
  const { state } = fixtureH((s, h) => {
    adopted = h.spawnEntity({
      type: 'debris', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 11, mass: 90,
      data: { holdfastSpire: true, holdfastSpireIndex: 3, runtimeOwner: 'holdfast' },
    });
  });
  assert.ok(robotH(state));
  assert.equal(spiresH(state).length, HOLDFAST.spireCount);
  assert.equal(bySpire(state, 3), adopted);
  assert.equal(new Set(spiresH(state).map((e) => e.data.holdfastSpireIndex)).size, 6);
});

test('holdfast seat pass: first spire in list order wins the socket, one seat per pass', () => {
  const { state, sys } = fixtureH();
  const [first, second] = looseH(state);
  parkAt(first, state, 1);
  parkAt(second, state, 1);
  sys.update(0.5, state);
  assert.equal(first.data.holdfastAnchored, true);
  assert.equal(first.data.holdfastClamp, 1);
  assert.notEqual(second.data.holdfastAnchored, true, 'one seat per census — the twin stays loose');
});

test('holdfast slip pass: only the first slipped seat in list order lets go per pass', () => {
  const { state, sys } = fixtureH();
  const a = seatSocket(state, sys, 0);
  const b = seatSocket(state, sys, 1);
  assert.equal(anchoredH(state).length, 2);
  const firstInList = state.entityList.indexOf(a) < state.entityList.indexOf(b) ? a : b;
  for (const s of [a, b]) s.pos = { x: HOLDFAST.post.x - 2000, z: HOLDFAST.post.z };
  sys.update(0.5, state);
  assert.equal(anchoredH(state).length, 1, 'one slip per pass');
  assert.equal(firstInList.data.holdfastAnchored, false, 'the earlier-listed slipped seat went first');
  sys.update(0.5, state);
  assert.equal(anchoredH(state).length, 0, 'the second slip lands next pass');
});

test('holdfast member loss: killed loose spire owed back at its index, seatable next pass', () => {
  const { state, bus, sys } = fixtureH();
  const dead = looseH(state)[0];
  const deadIndex = dead.data.holdfastSpireIndex;
  dead.alive = false;
  bus.emit('entity:killed', { id: dead.id, killerId: 7 });
  sys.update(0.5, state);
  const back = bySpire(state, deadIndex);
  assert.ok(back && back !== dead && back.alive, 'replacement spalls at the freed index');
  assert.equal(looseH(state).length, HOLDFAST.spireCount);
  assert.notEqual(back.data.holdfastAnchored, true, 'scatter stock never seats the tick it lands');
  parkAt(back, state, 2);
  sys.update(0.5, state);
  assert.equal(back.data.holdfastAnchored, true, 'the just-spawned spire is live stock');
  assert.equal(back.data.holdfastClamp, 2);
});

test('holdfast crack run: lowest claimed seat shakes loose through the impulse membrane', () => {
  const { state, sys } = fixtureH();
  const a = seatSocket(state, sys, 0);
  const b = seatSocket(state, sys, 1);
  state.story.flags.holdfast_crack = HOLDFAST.crackMax - 0.5;
  state.simTime += 10;
  sys.update(0.5, state);
  assert.equal(state.story.flags.holdfast_crack, HOLDFAST.crackRunFloor);
  assert.equal(a.data.holdfastAnchored, false, 'socket 0 gave');
  assert.equal(b.data.holdfastAnchored, true, 'socket 1 held');
  assert.ok(impulsesOf(a).length > 0, 'the shaken seat leaves via queuePhysicsImpulse');
});

test('holdfast held: four seats pay the weighed fragment once, with Line-trial evidence', () => {
  const { state, sys } = fixtureH();
  state.story.flags.holdfast_crack = 10;
  for (let i = 0; i < HOLDFAST.clampCount; i += 1) seatSocket(state, sys, i);
  assert.equal(state.story.flags.holdfast_held, true);
  assert.equal(state.story.flags.holdfast_paid, true);
  assert.equal(fragsH(state).length, 1);
  assert.equal(fragsH(state)[0].data.typeId, VERGE_LINE_TRIAL.fragmentTypeId);
  assert.equal(fragsH(state)[0].data.weighedMass, 12);
  assert.equal(fragsH(state)[0].data.weighedBy, robotH(state).id);
  sys.update(0.5, state);
  assert.equal(fragsH(state).length, 1, 'quiet passes never re-pay');
});

test('holdfast departure: leave removes robot, spires and paid fragment; foreign bodies live', () => {
  const { state, bus, sys } = fixtureH();
  state.story.flags.holdfast_crack = 10;
  for (let i = 0; i < HOLDFAST.clampCount; i += 1) seatSocket(state, sys, i);
  const owned = [robotH(state), ...spiresH(state), ...fragsH(state)];
  assert.ok(fragsH(state).length === 1);
  const foreign = foreignBody(state, 6101, { bellhopCrystal: true });
  const plain = foreignBody(state, 6102);
  depart(state, bus);
  assert.ok(owned.every((e) => !e.alive), 'every owned hull went with the sector');
  assert.ok(foreign.alive && plain.alive && state.player.alive, 'foreign bodies untouched');
});

test('holdfast race: anchor taken down by a spawn listener mid-housekeep freezes the meter', () => {
  const { state, helpers, sys } = fixtureH();
  const robot = robotH(state);
  sys.update(0.5, state); // baseline pass anchors the crack clock
  robot.pos = { x: HOLDFAST.post.x + 300, z: HOLDFAST.post.z };
  impulsesOf(robot);
  state.story.flags.holdfast_crack = 42;
  const dead = looseH(state)[0];
  dead.alive = false;
  const origSpawn = helpers.spawnEntity;
  let armed = true;
  helpers.spawnEntity = (spec) => {
    const e = origSpawn(spec);
    if (armed && spec.data?.holdfastSpire === true) { armed = false; robot.alive = false; }
    return e;
  };
  state.simTime += 10;
  sys.update(0.5, state);
  assert.equal(spiresH(state).length, HOLDFAST.spireCount, 'restock finished');
  assert.equal(state.story.flags.holdfast_crack, 42, 'no anchor, no census — the meter never moved');
  assert.equal(impulsesOf(robot).length, 0, 'no drift impulse queued on the corpse');
});

test('holdfast counting: one census reads the roster once, not seven times', () => {
  const { state, sys } = fixtureH();
  fillers(state, 60);
  sys.update(0.5, state); // baseline: anchor the crack clock on the plain array
  const { counter, length } = countRosterReads(state, (e) => e.data?.holdfast === true);
  sys.update(0.5, state);
  // Old path: housekeep + robot + slip + claimed + seat + held derivations
  // each re-walked the roster (~6-7 passes). New path: one snapshot pass;
  // anchored/claimed derive over the <=6 snapshot spires.
  assert.ok(counter.reads >= length - 2, `expected at least one full pass, got ${counter.reads}`);
  assert.ok(counter.reads < 1.5 * length, `expected <1.5 passes, got ${counter.reads} over ${length}`);
  assert.ok(robotH(state));
});

// -------------------------------------------------------------- shepherd
const robotS = (s) => s.entityList.find((e) => e.alive && e.data?.shepherd12);
const membersS = (s) => s.entityList.filter((e) => e.alive && shepherd12Member(e));
const shyS = (s) => membersS(s).filter((e) => shepherd12Shy(e));
const fragsS = (s) => s.entityList.filter((e) => e.alive && e.data?.shepherdFragment);
const bringInside = (e) => { e.pos = { ...SHEPHERD12.flockCenter }; e.vel = { x: 0, z: 0 }; };
function fixtureS(pre) {
  const w = makeWorld(SHEPHERD12.sectorId);
  if (pre) pre(w.state, w.helpers);
  const sys = createShepherd12();
  sys.init({ state: w.state, bus: w.bus, helpers: w.helpers });
  return { ...w, sys };
}
function presentFlock(state, sys) {
  for (const m of shyS(state)) bringInside(m);
  sys.update(0.5, state);
}

test('shepherd activation: pre-placed member adopted, seeding skipped, restock comes back shy', () => {
  let adopted;
  const { state } = fixtureS((s, h) => { adopted = h.spawnEntity(shepherd12MemberSpec(6, null)); });
  assert.ok(robotS(state));
  assert.equal(membersS(state).length, SHEPHERD12.flockCount);
  assert.ok(membersS(state).includes(adopted), 'the stamped body on the tide is a member');
  assert.equal(shyS(state).length, 6, 'every restock lands shy; only the adopted rider is home');
  assert.equal(state.story.flags.shepherd_seeded, undefined, 'seeding never ran over a live flock');
});

test('shepherd census: one stray brought home reports ONE HOME, then the whole flock pays once', () => {
  const { state, popups, sys } = fixtureS();
  assert.equal(shyS(state).length, SHEPHERD12.strayCount, 'three authored strays start shy');
  sys.update(0.5, state); // census: all three counted out
  const stray = shyS(state)[0];
  bringInside(stray);
  sys.update(0.5, state);
  assert.equal(says(popups, 'shepherd12_home_').length, 1);
  assert.match(says(popups, 'shepherd12_home_')[0].text, /ONE HOME\. 2 STILL OUT\./);
  for (const m of shyS(state)) bringInside(m);
  sys.update(0.5, state);
  assert.equal(state.story.flags.shepherd_whole, true);
  assert.equal(fragsS(state).length, 1);
  assert.equal(fragsS(state)[0].data.typeId, VERGE_LINE_TRIAL.fragmentTypeId);
  assert.equal(fragsS(state)[0].data.weighedMass, 12);
  assert.equal(fragsS(state)[0].data.weighedBy, robotS(state).id);
  assert.equal(says(popups, 'shepherd12_paid').length, 1);
});

test('shepherd member loss: same-tick census sees the shy restock and withholds PRESENT', () => {
  const { state, bus, popups, sys } = fixtureS();
  presentFlock(state, sys);
  assert.equal(state.story.flags.shepherd_flocks, 1);
  assert.equal(fragsS(state).length, 1);
  const victim = membersS(state)[0];
  victim.alive = false;
  bus.emit('entity:killed', { id: victim.id, killerId: 7 });
  assert.equal(says(popups, 'shepherd12_lost_').length, 1);
  sys.update(0.5, state);
  assert.equal(membersS(state).length, SHEPHERD12.flockCount, 'the tide replaced the lost member');
  assert.equal(shyS(state).length, 1, 'the replacement lands shy');
  assert.equal(state.story.flags.shepherd_whole, false, 'census counted the just-spawned stray out');
  assert.equal(state.story.flags.shepherd_flocks, 1, 'no second PRESENT on the restock tick');
  assert.equal(fragsS(state).length, 1);
  for (const m of shyS(state)) bringInside(m);
  sys.update(0.5, state);
  assert.equal(state.story.flags.shepherd_flocks, 2);
  assert.equal(fragsS(state).length, 1, 'the fragment pays once ever');
  assert.equal(says(popups, 'shepherd12_flock_2').length, 1);
});

test('shepherd wave: strays loosed on the wave tick are counted shy that same census', () => {
  const { state, sys } = fixtureS();
  presentFlock(state, sys);
  assert.equal(state.story.flags.shepherd_flocks, 1);
  state.simTime += SHEPHERD12.waveDelay + 1;
  sys.update(0.5, state); // wave due: two strays loose, census must see them
  assert.equal(membersS(state).length, SHEPHERD12.flockCount + SHEPHERD12.waveStrays);
  assert.equal(shyS(state).length, SHEPHERD12.waveStrays);
  assert.equal(state.story.flags.shepherd_whole, false);
  assert.equal(state.story.flags.shepherd_flocks, 1, 'the wave tick never double-counts PRESENT');
  for (const m of shyS(state)) bringInside(m);
  sys.update(0.5, state);
  assert.equal(state.story.flags.shepherd_flocks, 2);
  assert.equal(fragsS(state).length, 1);
});

test('shepherd departure: leave removes robot, flock and fragment; foreign bodies live', () => {
  const { state, bus, sys } = fixtureS();
  presentFlock(state, sys);
  const owned = [robotS(state), ...membersS(state), ...fragsS(state)];
  assert.ok(fragsS(state).length === 1);
  const foreign = foreignBody(state, 6201, { bellhopCrystal: true });
  const plain = foreignBody(state, 6202);
  depart(state, bus);
  assert.ok(owned.every((e) => !e.alive), 'shepherd, flock and fragment left with the sector');
  assert.ok(foreign.alive && plain.alive && state.player.alive, 'foreign bodies untouched');
});

test('shepherd race: shepherd taken down by a spawn listener mid-restock skips the census', () => {
  const { state, helpers, sys } = fixtureS();
  presentFlock(state, sys);
  const robot = robotS(state);
  impulsesOf(robot); // drain patrol impulses from setup
  assert.equal(state.story.flags.shepherd_whole, true);
  const victim = membersS(state)[0];
  victim.alive = false;
  const origSpawn = helpers.spawnEntity;
  let armed = true;
  helpers.spawnEntity = (spec) => {
    const e = origSpawn(spec);
    if (armed && spec.data?.shepherdFlock === true) { armed = false; robot.alive = false; }
    return e;
  };
  sys.update(0.5, state);
  assert.equal(membersS(state).length, SHEPHERD12.flockCount, 'restock finished');
  assert.equal(state.story.flags.shepherd_whole, true, 'no shepherd, no census — whole stands');
  assert.equal(state.story.flags.shepherd_flocks, 1);
  assert.equal(impulsesOf(robot).length, 0, 'no patrol impulse queued on the corpse');
});

test('shepherd counting: one tick reads the roster once for robot, flock and census', () => {
  const { state, sys } = fixtureS();
  fillers(state, 60);
  const { counter, length } = countRosterReads(state, (e) => e.data?.shepherd12 === true);
  sys.update(0.5, state);
  // Old path: housekeep member filter (L) + robot scan to the tail (L) +
  // census member filter (L) = 3L. New path: one snapshot pass (L) feeding
  // housekeep and census alike (wave not due, nothing owed).
  assert.ok(counter.reads >= length - 2, `expected at least one full pass, got ${counter.reads}`);
  assert.ok(counter.reads < 1.5 * length, `expected <1.5 passes, got ${counter.reads} over ${length}`);
  assert.ok(robotS(state));
});
