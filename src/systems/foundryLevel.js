// The staged Foundry level's keeper: which inner walls are sleeping, live and open in the run being played.
//
// survivalArena owns it, as `foundryLevel`, and lends it the hall's bodies. The stage table
// (src/data/foundryStages.js) says how each stage starts. hall.walls remembers what has been opened since, and
// an open wall stays open for the rest of the run. In a run without the level nothing here does anything.
//
// Every change is told once, for the pictures, the sound and whoever sends the train:
//   foundry:wall { wallId, from, to, how, pos, half, hitX, hitZ, bodyId, speed, mass, blast, dirX, dirZ, byPilot, wave, t }
// `from` and `to` are 'sleeping', 'live' or 'open'. `how` is 'stage' when the stage did it, 'dart', 'body',
// 'billet' (the crane load) or 'strap' (the last one) when something broke it, and otherwise what the caller of
// openWall gave. `pos` is the middle of the wall and `half` half its length. (hitX, hitZ) is where the body met it
// or the Dart went off. A body gives its `speed` and `mass`, a Dart the radius of its `blast`. (dirX, dirZ) is the way
// the blow went. All of these are null or 0 when nothing hit the wall.
//   foundry:strap { wallId, left, hitX, hitZ, bodyId, speed, mass, dirX, dirZ, byPilot, wave, t }
// One strap of a wall that still stands has gone, and `left` are holding.
//
// A live wall breaks by its own `key` (FOUNDRY_WALLS). Only a Dart's blast and bodies that land on it count:
// a shot is no body, so no gun ever opens one. When a stage's ships are all dead and its wall still stands, the
// keeper asks the round planner for the stage's late ships, now and every `everyS` until it falls:
//   foundry:lateShips { stageId, wallId, cast, serial, pays, wave, t }
// After a few askings (`late.gives`) the wall goes by itself, a strap at a time if it has straps, `how` 'gave'.
// A stage that ends by flying through tells a pilot who is left alone with the way open, twice:
//   foundry:wayOpen { stageId, wallId, serial, wave, t }

import { faceNormal, wallGap } from '../combat/coverBreak.js';
import { haulCarriedBy, ownMassOf, pilotJustThrew, weighHaul } from '../combat/haulState.js';
import { isPloughing } from '../combat/ploughFlight.js';
import { isTumbling } from '../combat/tumbleStatus.js';
import { readRecentImpulseProvenance } from '../combat/impulseKernel.js';
import { Masks } from '../core/entity.js';
import { markFixedWall } from '../core/fixedWalls.js';
import { resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { FOUNDRY_BILLET } from '../data/foundryArenaPlan.js';
import { FOUNDRY_WEIGHBRIDGE_SHUTTER, foundryHallFieldSpot, foundryInnerWalls, setFoundryHallWalls } from '../data/foundryHall.js';
import { FOUNDRY_SAFE_ROOMS, FOUNDRY_STAGE_PLACES, FOUNDRY_WALLS, foundryLevelOf, foundrySafeRoomAfter, foundryStageAt, foundryStagesOfRound, foundryWallStates } from '../data/foundryStages.js';
import { OUT_OF_SIGHT_WU, inHand, inSight, sendFoundryTrain } from './foundryEndings.js';
import { createFoundryGateLamp } from './foundryGateLamp.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { createFoundrySafeRoom } from './foundrySafeRoom.js';

const DOOR = FOUNDRY_WALLS.find((wall) => wall.id === 'west_freight');
const PLACES = new Map([...FOUNDRY_WALLS,
  { id: FOUNDRY_WEIGHBRIDGE_SHUTTER, x: FOUNDRY_SAFE_ROOMS.weighbridge.shutter, z: DOOR.z, half: DOOR.half }].map((wall) => [wall.id, wall]));
/** The wall that each piece belongs to, for the walls that something can break. */
const BREAKABLE = new Map(foundryInnerWalls().filter((piece) => PLACES.get(piece.wallId)?.key)
  .map((piece) => [piece.id, PLACES.get(piece.wallId)]));
/**
 * The yard, the Weighbridge behind it, both places of the ingot stack, and the floor that the fallen walls and
 * their light lie on: what goes with the last inner wall. Hall-local.
 */
const SITE = { x0: FOUNDRY_SAFE_ROOMS.weighbridge.shutter - 48, x1: FOUNDRY_STAGE_PLACES.yard.x1 + 124, z0: 240, z1: FOUNDRY_STAGE_PLACES.yard.z1 + 48 };
/** This wall shuts nobody in and stands off the rail, so it is the last one up: with none, the site is gone. */
const LAST_WALL = 'west_middle';
/** The blown fuel wall's loose steel: three throwable chunks on the yard floor, clear of the rail. */
export const FOUNDRY_FUEL_DEBRIS = Object.freeze({
  id: 'foundry_fuel_debris', count: 3, radius: 12, mass: 18,
  seats: Object.freeze([
    Object.freeze({ x: -716, z: 500 }), Object.freeze({ x: -740, z: 710 }), Object.freeze({ x: -720, z: 930 }),
    Object.freeze({ x: -748, z: 520 }), Object.freeze({ x: -704, z: 650 }), Object.freeze({ x: -744, z: 910 }),
    Object.freeze({ x: -770, z: 600 }), Object.freeze({ x: -708, z: 740 }), Object.freeze({ x: -768, z: 930 }),
    Object.freeze({ x: -736, z: 490 }), Object.freeze({ x: -760, z: 690 }), Object.freeze({ x: -712, z: 900 }),
  ]),
});
const boxed = (hall, x, z, radius) => hall.solids.some((piece) => {
  if (!piece?.local) return false;
  const dx = Math.max(0, Math.abs(x - piece.local.x) - (piece.halfX ?? 0));
  const dz = Math.max(0, Math.abs(z - piece.local.z) - (piece.halfZ ?? 0));
  return Math.hypot(dx, dz) < radius + 4;
});
/** With the way open and nobody left, he is told after so long, and once more. */
const WAY_OPEN_S = [8, 24];
const outOfSight = (x, z, box) => Math.hypot(Math.max(0, box.x0 - x, x - box.x1), Math.max(0, box.z0 - z, z - box.z1)) > OUT_OF_SIGHT_WU;
const WALL_BOXES = new Map(FOUNDRY_WALLS.map(({ id, x, z, half }) => [id, { x0: x - 24, x1: x + 24, z0: z - half, z1: z + half }]));
/** Is this a ship going where its own engines take it, and not where somebody sent it? */
function fliesItself(state, body) {
  if (body.type !== 'ship' && body.type !== 'drone') return false;
  if (body.id === state.playerId) return true;
  const rope = state.player?.tether;
  return !(rope?.active && rope.targetId === body.id) && !isTumbling(state, body) && !pilotJustThrew(state, body)
    && !isPloughing(state, body) && !haulCarriedBy(state, body.id, body.occupantGeneration ?? null);
}

export function createFoundryLevel(room) {
  let stage = null;
  // What a dead ship weighed alive, by the biggest piece of its wreck. Breaking up takes a third of it.
  const weighedAlive = new WeakMap();
  // This tick's blows on live walls: the hardest of each body on each wall.
  const blows = new Map();
  const blasts = [];
  // What broke a wall and goes on through it. It is sent on just before the next step: a thrown haul comes apart
  // later in this tick, and what is asked of it before that is lost.
  const through = [];
  // The straps gone from this hall's door, and the bodies that broke them. Each breaks one, however often it lands.
  let straps = { hall: null, gone: 0, by: new WeakMap() };
  let late = null;
  // Since when he has had the way open and nobody to fight, and how often he has been told.
  let alone = { since: null, told: 0 };
  let nobody = false;
  // The walls outlive their last stage until the pilot is away from them.
  let leaving = false;
  // The loose pieces of rounds that are over, { body, life }: each stays until he cannot see it go.
  const left = [];
  // Halls whose fuel wall has already left its chunks.
  let spilled = new WeakSet();

  const hisStill = (state, body) => inSight(state, body) || inHand(state, body) || pilotJustThrew(state, body);
  const heldInLevel = (state, body) => body.data?.fuelWallDebris === true
    && ((state.run?.wave ?? 0) < 4 || (stage && stage.round <= 4));

  function clearLeft(state) {
    let kept = 0;
    for (let i = 0; i < left.length; i++) {
      const { body, life } = left[i];
      // Dead, or a later round's room has taken it up again.
      if (body.alive === false || (body.occupantGeneration ?? null) !== life || body.data.roomOwner) continue;
      if (hisStill(state, body) || heldInLevel(state, body)) left[kept++] = left[i];
      else room.ctx.helpers.removeEntity(body.id);
    }
    left.length = kept;
  }

  const strapsOf = (hall) => (straps.hall === hall ? straps : (straps = { hall, gone: 0, by: new WeakMap() }));

  const isHeld = (state, body) => state.haul?.coreId === body.id && state.haul.coreGen === (body.occupantGeneration ?? null);
  /** What the ship weighed that this is the wreck of. 0 when it is no wreck of one. */
  const aliveMass = (body) => {
    const ship = weighedAlive.get(body);
    return ship?.life === (body.occupantGeneration ?? null) ? ship.mass : 0;
  };

  /**
   * What lands, in the weights the game shows: a ship and its wreck count as the ship, and a haul let go as
   * everything aboard. On the Rope a haul is only what the pilot can swing.
   */
  function landedMass(state, body) {
    const swung = resolvePhysicsBodySpec(body).mass;
    const generation = body.occupantGeneration ?? null;
    const held = isHeld(state, body);
    const { coreMass, livingMass } = weighHaul(state, body.id, generation, swung, held);
    const core = Math.max(coreMass, aliveMass(body));
    return held ? Math.max(swung, core) : core + livingMass;
  }

  /**
   * How much of that is ships heavier than one strap. No ship, dead or alive, is worth more than its strap, or one
   * dead Bruiser would do the work of three. Steel, and many ships thrown at once, count in full.
   */
  function overStrap(state, body, strapMass) {
    const over = (mass) => Math.max(0, mass - strapMass);
    const generation = body.occupantGeneration ?? null;
    const alive = aliveMass(body);
    const own = alive || (body.type === 'ship' || body.type === 'drone' ? ownMassOf(state, body) : 0);
    const aboard = isHeld(state, body) ? null : haulCarriedBy(state, body.id, generation);
    return over(own) + (aboard ? aboard.ships.reduce((sum, ship) => sum + over(ship.mass), 0) : 0);
  }

  function strike(hall, { wall, body, speed, x, z, pos }) {
    const { key } = wall;
    const { state } = room;
    const mass = landedMass(state, body);
    const byPilot = body.id === state.playerId || pilotJustThrew(state, body)
      || readRecentImpulseProvenance(body, state.tick)?.actorId === state.playerId;
    const hit = { hitX: pos.x, hitZ: pos.z, bodyId: body.id, speed, mass, dirX: x, dirZ: z, byPilot };
    // Thrown weight opens the building. A ship under its own engines only bumps it, the pilot's included.
    if (fliesItself(state, body)) return false;
    if (!key.mass) return openWall(hall, wall.id, 'body', hit);
    const hot = key.billet && body.data?.propRole === FOUNDRY_BILLET.propRole && body.data.burnsThrough && !body.data.craneHeld && !body.data.billetSpent;
    if (!hot && mass - overStrap(state, body, key.strapMass) >= key.mass) return openWall(hall, wall.id, 'body', hit);
    if (!hot && mass < key.strapMass) return false;
    const held = strapsOf(hall);
    // A billet can swing back for the next strap. A single ricochet can't rattle all three loose.
    const last = held.by.get(body);
    if (last && last.life === body.occupantGeneration && (!hot || state.simTime - last.at < 1)) return false;
    held.by.set(body, { life: body.occupantGeneration, at: state.simTime });
    held.gone++;
    if (held.gone >= key.straps) return openWall(hall, wall.id, hot ? 'billet' : 'strap', hit);
    room.bus?.emit?.('audio:cue', { id: 'sfx_dock_clunk', position: pos, gain: .55 + .2 * held.gone, rate: 1.1 - held.gone * .2 });
    room.bus?.emit?.('foundry:strap', { wallId: wall.id, left: key.straps - held.gone, ...hit, wave: state.run.wave, t: state.simTime });
    return false;
  }

  function openWall(hall, wallId, how, hit) {
    if (!hall || (hall.walls?.[wallId] ?? 'open') === 'open') return false;
    setWalls(hall, { ...hall.walls, [wallId]: 'open' }, how, hit);
    if (wallId === 'fuel_wall' && how !== 'stage') spillFuelDebris(hall);
    return true;
  }

  /** The blown fuel wall's steel: three real bodies on the yard floor, cleared with the room and level. */
  function spillFuelDebris(hall) {
    if (!hall || spilled.has(hall) || hall.walls?.fuel_wall !== 'open') return;
    if (typeof room._spawnRoomSolid !== 'function' || !Array.isArray(room._roomIds)) return;
    spilled.add(hall);
    const { state } = room;
    const pilot = state?.entities?.get?.(state.playerId);
    const { radius, mass } = FOUNDRY_FUEL_DEBRIS;
    const need = radius + (Number.isFinite(pilot?.radius) ? pilot.radius : 10) + 64;
    const apart = radius * 2 + 12;
    const picked = [];
    const fits = (lx, lz) => {
      const x = hall.at.x + lx, z = hall.at.z + lz;
      if (!foundryHallFieldSpot(hall, x, z, radius) || boxed(hall, lx, lz, radius)) return null;
      if (pilot?.pos && Math.hypot(x - pilot.pos.x, z - pilot.pos.z) < need) return null;
      if (picked.some((p) => Math.hypot(x - p.x, z - p.z) < apart)) return null;
      return { x, z };
    };
    for (const seat of FOUNDRY_FUEL_DEBRIS.seats) {
      const pos = fits(seat.x, seat.z);
      if (pos) picked.push(pos);
      if (picked.length === FOUNDRY_FUEL_DEBRIS.count) break;
    }
    for (let z = 520; picked.length < FOUNDRY_FUEL_DEBRIS.count && z <= 930; z += 20) {
      for (const x of [-700, -724, -748]) {
        const pos = fits(x, z);
        if (!pos) continue;
        picked.push(pos);
        if (picked.length === FOUNDRY_FUEL_DEBRIS.count) break;
      }
    }
    picked.forEach((pos, i) => {
      const body = room._spawnRoomSolid({
        kind: 'debris', propRole: 'fuel_debris', entityType: 'wreck', material: 'debris',
        solid: true, dynamic: true, mass, radius, pos,
      }, `${FOUNDRY_FUEL_DEBRIS.id}:${i + 1}`, { clearPilot: true });
      if (!body || body.id == null) return;
      Object.assign(body.data, {
        fuelWallDebris: true, label: 'Sheared steel', scanLabel: 'SHEARED STEEL', shearedSteel: true,
        masslineTetherable: true, majorDebris: true,
      });
      body.collisionMask |= Masks.WRECK;
      if (body.physicsBody) Object.assign(body.physicsBody, { shape: 'capsule', ccd: true, material: 'debris' });
      room._roomIds.push(body.id);
    });
  }

  /** Blasts of this tick, against every live wall that a blast breaks. */
  function blowUp(hall) {
    for (const blast of blasts.splice(0)) {
      for (const piece of hall.innerWalls) {
        const wall = BREAKABLE.get(piece.id);
        if (!wall?.key.blast || hall.walls[wall.id] !== 'live') continue;
        const box = { hx: piece.halfX, hz: piece.halfZ };
        if (wallGap(piece, box, blast.x, blast.z) > blast.radius) continue;
        const { x, z } = faceNormal(piece.pos, box, blast);
        openWall(hall, wall.id, 'dart', { hitX: blast.x, hitZ: blast.z, bodyId: blast.id, blast: blast.radius, dirX: x, dirZ: z, byPilot: blast.byPilot });
        break;
      }
    }
  }

  /** Nobody has the key, so the wall does a share of it by itself, from the far side. True once it is open. */
  function giveWay(state, hall, wallId) {
    const wall = PLACES.get(wallId);
    const hit = { hitX: hall.at.x + wall.x, hitZ: hall.at.z + wall.z, dirX: 1, dirZ: 0 };
    if (!wall.key.straps) return openWall(hall, wallId, 'gave', hit);
    const held = strapsOf(hall);
    if (++held.gone >= wall.key.straps) return openWall(hall, wallId, 'gave', hit);
    room.bus?.emit?.('foundry:strap', { wallId, left: wall.key.straps - held.gone, ...hit, bodyId: null, speed: 0, mass: 0, byPilot: false,
      wave: state.run.wave, t: state.simTime });
    return false;
  }

  function sayWayOpen(state, hall) {
    if (stage.ending.kind !== 'fly_through' || !nobody || state.run.phase !== 'active' || hall.walls[stage.ending.wall] !== 'open') {
      alone.since = null;
      return;
    }
    alone.since ??= state.simTime;
    if (!(state.simTime - alone.since >= WAY_OPEN_S[alone.told])) return;
    room.bus?.emit?.('foundry:wayOpen', { stageId: stage.id, wallId: stage.ending.wall, serial: alone.told++, wave: stage.round, t: state.simTime });
  }

  function askForLateShips(state, hall) {
    if (!late || state.run.phase !== 'active' || state.simTime < late.at || hall.walls[stage.ending.wall] === 'open') return;
    late.at = state.simTime + stage.late.everyS;
    if (late.serial >= stage.late.gives && giveWay(state, hall, stage.ending.wall)) return;
    room.bus?.emit?.('foundry:lateShips', { stageId: stage.id, wallId: stage.ending.wall, cast: stage.late.cast, serial: late.serial++,
      pays: false, wave: stage.round, t: state.simTime });
  }

  const hallNow = () => activeFoundryHall(room.state);

  /**
   * Bring the hall's bodies into line with its pieces. The physics looks at its fixed bodies again only when
   * their version changes, and a dead body leaves the version alone until the end of the tick: without this a
   * wall taken away before the step would still stop everything in that step.
   */
  function moveBodies(hall, { added, removed }) {
    const record = room._hall;
    if (!record || record.hall !== hall || !(added.length || removed.length)) return;
    for (const { id } of removed) {
      const body = record.solids.get(id);
      record.solids.delete(id);
      if (!body) continue;
      if (room._roomSolids.get(id) === body) room._roomSolids.delete(id);
      record.patches.delete(body.id);
      record.hits.delete(body);
      record.ids.splice(record.ids.indexOf(body.id), 1);
      body.alive = false;
      markFixedWall(body);
    }
    room._standSolids(record, added);
    room._adoptSolids(record);
    const index = room.state.entityIndex;
    if (index && Number.isFinite(index.physicsStaticVersion)) index.physicsStaticVersion++;
  }

  function setWalls(hall, states, how, hit = {}) {
    const before = hall.walls;
    moveBodies(hall, setFoundryHallWalls(hall, states));
    if (!before) return;
    for (const [id, from] of Object.entries(before)) {
      const to = hall.walls ? hall.walls[id] : 'open';
      if (from === to) continue;
      const wall = PLACES.get(id);
      room.bus?.emit?.('foundry:wall', {
        wallId: id, from, to, how, pos: { x: hall.at.x + wall.x, z: hall.at.z + wall.z }, half: wall.half,
        hitX: hit.hitX ?? null, hitZ: hit.hitZ ?? null, bodyId: hit.bodyId ?? null,
        speed: hit.speed ?? 0, mass: hit.mass ?? 0, blast: hit.blast ?? 0, dirX: hit.dirX ?? 0, dirZ: hit.dirZ ?? 0,
        byPilot: hit.byPilot === true, wave: room.state.run.wave, t: room.state.simTime,
      });
    }
  }

  /**
   * The table for a stage, with what has been opened left open and the shutter as it is. A round with no stage
   * plays in the plain hall, but nothing vanishes round the pilot or on his screen: `leaving` takes it down.
   */
  function follow(round, part, cleared) {
    const hall = hallNow();
    const level = foundryLevelOf(room.state?.run);
    if (!hall || !level) return;
    leaving = !!hall.walls && !foundryStagesOfRound(level, round).length;
    if (leaving) return takeDown(room.state, hall);
    const states = { ...foundryWallStates(level, round, part, cleared) };
    for (const id in states) if (hall.walls?.[id] === 'open') states[id] = 'open';
    states[FOUNDRY_WEIGHBRIDGE_SHUTTER] = hall.walls?.[FOUNDRY_WEIGHBRIDGE_SHUTTER];
    setWalls(hall, states, 'stage');
  }

  /**
   * The last stage is over and the walls are still up. Each one goes when the pilot cannot see it, which at first is
   * everything on the far side of the hall, both ends of the rail among them. The site goes last and in one piece.
   */
  function takeDown(state, hall) {
    const pilot = state.entities.get(state.playerId);
    if (!pilot?.pos) return;
    const x = pilot.pos.x - hall.at.x, z = pilot.pos.z - hall.at.z;
    let gone = 0, seen = !outOfSight(x, z, SITE);
    for (const { id } of FOUNDRY_WALLS) {
      if (hall.walls[id] === 'open') continue;
      if (!outOfSight(x, z, WALL_BOXES.get(id))) seen = true;
      else if (id !== LAST_WALL) gone++;
    }
    if (!seen) {
      leaving = false;
      setWalls(hall, null, 'stage');
      room._floor.closeRoom('weighbridge');
    } else if (gone) {
      const states = { ...hall.walls };
      for (const { id } of FOUNDRY_WALLS) if (id !== LAST_WALL && outOfSight(x, z, WALL_BOXES.get(id))) states[id] = 'open';
      setWalls(hall, states, 'stage');
    }
  }

  /** The Weighbridge's inner door, down or up. It only sparks while it is down. */
  function setShutter(down, how = 'stage') {
    const hall = hallNow();
    if (hall?.walls) setWalls(hall, { ...hall.walls, [FOUNDRY_WEIGHBRIDGE_SHUTTER]: down ? 'sleeping' : 'open' }, how);
  }

  const safeRoom = createFoundrySafeRoom(room, setShutter);
  const gateLamp = createFoundryGateLamp(room);

  return {
    /** A stage begins. survivalArena calls it as a round is set up, for part 1. A round's later parts are the round planner's to begin. */
    startStage(round, part = 1) {
      stage = foundryStageAt(foundryLevelOf(room.state?.run), round, part);
      late = null;
      alone = { since: null, told: 0 };
      nobody = false;
      safeRoom.reset();
      follow(round, part, false);
      gateLamp.start(stage, hallNow());
      const hall = hallNow();
      if (stage?.round >= 4 && hall?.walls?.fuel_wall === 'open') spillFuelDebris(hall);
    },

    /**
     * The whole round is won: its walls are down, and until the next one nothing can be broken. The round lets the
     * train out when something breaks the freight door. When the win itself takes the door away, this does.
     */
    endRound(round) {
      stage = late = null;
      gateLamp.forget();
      const shut = (hallNow()?.walls?.[DOOR.id] ?? 'open') !== 'open';
      follow(round, 1, true);
      if (shut && hallNow().walls?.[DOOR.id] === 'open') sendFoundryTrain(room.bus, { wall: DOOR.id });
    },

    /** The safe rooms whose shops stand in a round that is being set up: open or not, and until their walls go. */
    shopRooms(round) {
      const next = foundrySafeRoomAfter(foundryLevelOf(room.state.run), round);
      return next ? [next] : leaving ? ['weighbridge'] : [];
    },

    /**
     * A round's room is cleared away and this loose piece of it goes too: the gate lamp, say, or the spilled crate.
     * In the level it is not taken from under his eyes: true when it is left lying, the room's no more, until he is away.
     */
    leave(body) {
      const { state } = room;
      const fuel = body.data?.fuelWallDebris === true;
      if (!foundryLevelOf(state.run) || !(hisStill(state, body) || fuel)) return false;
      left.push({ body, life: body.occupantGeneration ?? null });
      return true;
    },

    /** The run is over. What was left lying goes with the rest of the room. */
    forget() {
      for (const { body, life } of left.splice(0)) if ((body.occupantGeneration ?? null) === life && !body.data.roomOwner) body.alive = false;
      stage = late = null;
      leaving = false;
      spilled = new WeakSet();
      blasts.length = through.length = 0;
      blows.clear();
      safeRoom.forget();
      gateLamp.forget();
    },

    /** Every tick, before the physics. */
    update(state) {
      for (const blow of through.splice(0)) {
        if (blow.body.occupantGeneration === blow.life) room._carryThrough({ ...blow, tick: state.tick }, 'foundry_wall');
      }
      const hall = stage && hallNow();
      if (hall?.walls) {
        blowUp(hall);
        askForLateShips(state, hall);
        sayWayOpen(state, hall);
      }
      blasts.length = 0;
      if (left.length) clearLeft(state);
      gateLamp.update(state);
      const standing = foundryLevelOf(state.run) && hallNow();
      if (!standing?.walls) return;
      if (leaving) takeDown(state, standing);
      else safeRoom.update(state, standing);
    },

    /** A ship has gone off (`detonator:detonated`). The payload is read now and answered in the next update. */
    noteBlast(blast) {
      if (stage) blasts.push({ x: blast.pos.x, z: blast.pos.z, radius: blast.radius, id: blast.entityId, byPilot: blast.killerId === room.state.playerId });
    },

    /** A wreck stands (`wreck:settled`). In a break too: the pilot may bring it into the next round. */
    noteWreck({ mass, pieceIds }) {
      if (!foundryLevelOf(room.state.run)) return;
      let biggest = null;
      for (const id of pieceIds) {
        const piece = room.state.entities.get(id);
        if (piece && !(biggest?.mass >= piece.mass)) biggest = piece;
      }
      if (biggest) weighedAlive.set(biggest, { life: biggest.occupantGeneration ?? null, mass });
    },

    /** The round's count (`run:waveProgress`). Late ships raise it again, and the stage's own stay dead. */
    noteProgress({ wave, remaining }) {
      if (stage && wave === stage.round) nobody = remaining === 0;
      if (remaining === 0 && !late && stage?.late && wave === stage.round) late = { at: room.state.simTime, serial: 0 };
    },

    /** One contact of this tick (`physics:impact`). The payload is used again, so what matters is copied. */
    noteImpact({ tick, preSolveClosingSpeed: speed, aId, bId, aGeneration, bGeneration, normal, pos }) {
      const { state } = room;
      const hall = stage && hallNow();
      if (!hall?.walls || tick !== state.tick) return;
      gateLamp.noteImpact(aId, bId);
      const a = state.entities.get(aId), b = state.entities.get(bId);
      const wall = BREAKABLE.get(b?.data?.roomToyId) ?? BREAKABLE.get(a?.data?.roomToyId);
      if (!wall || hall.walls[wall.id] !== 'live' || !(speed >= wall.key.speed)) return;
      const first = BREAKABLE.has(b?.data?.roomToyId);
      const body = first ? a : b;
      if (!body?.alive || body.type === 'projectile' || !body.vel || body.physicsBody?.dynamic === false
        || body.occupantGeneration !== (first ? aGeneration : bGeneration)) return;
      const id = `${wall.id}:${body.id}`;
      if (blows.get(id)?.speed >= speed) return;
      const sign = first ? 1 : -1;
      blows.set(id, { wall, body, life: body.occupantGeneration, speed, tick, x: sign * normal.x, z: sign * normal.z, pos: { x: pos.x, z: pos.z } });
    },

    /** The tick's contacts are all told (`physics:contactsCompleted`): the walls answer. What hit one as it fell goes on through it. */
    settleImpacts({ tick }) {
      if (!blows.size) return;
      const hall = hallNow();
      const down = new Set();
      const landed = [...blows.values()].filter((blow) => blow.tick === tick && blow.body.occupantGeneration === blow.life);
      for (const blow of landed) {
        if (hall?.walls?.[blow.wall.id] === 'live' && strike(hall, blow)) down.add(blow.wall.id);
      }
      through.push(...landed.filter((blow) => down.has(blow.wall.id)));
      blows.clear();
    },

    /** The stage being played, a row of FOUNDRY_STAGES. Null in a break and without the level. */
    stage: () => stage,

    /** 'sleeping', 'live' or 'open'. A wall is 'open' in any run without the level. */
    wallState: (wallId) => hallNow()?.walls?.[wallId] ?? 'open',

    /**
     * Take a wall away now, sleeping or live: who may do that is the caller's to decide. `how` names what did
     * it, and `hit` is { hitX, hitZ, bodyId, speed, mass, blast, dirX, dirZ, byPilot }, all optional. False when it is not standing.
     */
    openWall: (wallId, how, hit) => openWall(hallNow(), wallId, how, hit),

    /** How many straps still hold a wall that has them. 0 once it is open. */
    strapsLeft(wallId) {
      const hall = hallNow();
      const key = PLACES.get(wallId)?.key;
      return key?.straps && hall?.walls && hall.walls[wallId] !== 'open' ? key.straps - strapsOf(hall).gone : 0;
    },

    setShutter,

    /** A train is due through the shutter's doorway: up, whoever let it down. */
    raiseShutter() {
      safeRoom.raise();
      if (hallNow()?.walls?.[FOUNDRY_WEIGHBRIDGE_SHUTTER] !== 'open') setShutter(false);
    },
  };
}
