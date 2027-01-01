// Motion stages: the pilot is driven by real keys and the result is tiled as a strip, so a change to how the game
// moves can be looked at in both views without booting the whole game. Nothing here is posed: the simulation runs on
// through the pictures.
import { activeFoundryHall } from '../../../src/systems/foundryHallRuntime.js';
import { queryRoomSolid } from '../../../src/core/entityQuery.js';
import { makeEnemySpawnSpec } from '../../../src/systems/enemySpawnSpec.js';
import { isRedBarrel } from '../../../src/data/redBarrel.js';
import { noteSwarmPilotAction } from '../../../src/systems/swarmSafety.js';
import { bloodMotion } from './bloodMotion.mjs';

const keys = (...codes) => new Set(codes);
/** The pilot alone in the hall, (x, z) from the start court, nose along `rot`, at rest. */
function clearDeck({ state }, x, z, rot = -Math.PI / 2) {
  const pl = state.entities.get(state.playerId), hall = activeFoundryHall(state);
  for (const e of state.entityList) if (e.type === 'ship' && e.id !== pl.id) e.alive = false;
  const at = { x: hall.start.x + x, z: hall.start.z + z };
  Object.assign(pl.pos, at);
  if (pl.prevPos) Object.assign(pl.prevPos, at);
  Object.assign(pl.vel, { x: 0, z: 0 });
  pl.rot = pl.prevRot = rot;
  noteSwarmPilotAction(state);
  return { pl, hall };
}
const inChase = (c) => c.state.settings.gameplay.steeringView === 'racing';
/** From above, centre on the action. From behind, the camera keeps the ship's own seat. */
const lookAt = (c, at) => (inChase(c) ? null : at);
const aimAhead = (pl, d = 300) => ({ x: pl.pos.x + Math.cos(pl.rot) * d, z: pl.pos.z + Math.sin(pl.rot) * d });

/** A Bomb goes off against a mined column and its top drum comes down on the ships behind it. */
function columnTopple(c) {
  const { state, system, spawn, step, pilot } = c;
  const column = activeFoundryHall(state).solids.find((s) => s.id === 'foundry_obstacle_87');
  const { pl } = clearDeck(c, 0, 0);
  Object.assign(pl.pos, { x: column.pos.x - 20, z: column.pos.z + 95 });
  const foes = [[0, -62], [30, -100], [-34, -120]].map(([x, z]) => spawn({
    ...makeEnemySpawnSpec('wasp_swarmer', 1, { x: column.pos.x + x, z: column.pos.z + z }), rot: Math.PI / 2 }));
  step(1);
  pilot((tick) => {
    if (tick === 4) {
      const panel = queryRoomSolid(state, 'survival-room-w0-' + column.id);
      system('survivalArena').breakCover(panel, pl.id, { hit: { pos: { x: column.pos.x, z: column.pos.z + 26 } },
        source: { kind: 'impulse_charge' }, channels: { kinetic: 80 } });
    }
    return { keys: keys(), aim: { x: column.pos.x, z: column.pos.z - 60 } };
  });
  return { events: [], holdFrames: 90, strip: 9, foes: foes.length, focus: lookAt(c, { x: column.pos.x, z: column.pos.z - 30 }) };
}

/** One shot at a red barrel: it goes up, takes its sister with it, and the ships beside them go flying. */
function redBarrels(c) {
  const { pl } = clearDeck(c, 0, 60);
  const at = (x, z) => ({ x: pl.pos.x + x, z: pl.pos.z + z });
  const barrels = c.state.entityList.filter((e) => e.alive !== false && isRedBarrel(e));
  [[0, -130], [70, -165]].forEach(([x, z], i) => barrels[i] && Object.assign(barrels[i].pos, at(x, z)));
  for (const [x, z] of [[32, -160], [-34, -140], [96, -190]]) c.spawn({ ...makeEnemySpawnSpec('wasp_swarmer', 1, at(x, z)), rot: Math.PI / 2 });
  c.pilot((tick) => ({ keys: keys(), aim: at(0, -130), fire: tick > 6 && barrels[0]?.alive !== false }));
  return { events: [], holdFrames: 90, strip: 9, focus: lookAt(c, at(20, -90)) };
}

/** Flat out, then a hard strafe one way and back the other. */
function strafe(c) {
  const { pl } = clearDeck(c, 0, 60);
  // In the chase view W pitches the nose down, and the ship cruises by itself once it is moving.
  const on = inChase(c) ? 'ShiftLeft' : 'KeyW';
  c.pilot((tick) => ({ aim: aimAhead(pl), keys: tick < 40 ? keys(on) : keys(on, tick < 90 ? 'Period' : 'Comma') }));
  c.step(40);
  return { events: [], holdFrames: 90, strip: 9 };
}

/** Flat out, then the brake held until the ship is backing up: the pair in the nose. */
function brake(c) {
  const { pl } = clearDeck(c, 0, 60);
  const on = inChase(c) ? 'ShiftLeft' : 'KeyW';
  c.pilot((tick) => ({ aim: aimAhead(pl), keys: tick < 50 ? keys(on) : keys('KeyX') }));
  c.step(40);
  return { events: [], holdFrames: 72, strip: 9 };
}

/** At speed, the Rope catches a boulder behind the ship, forward held throughout: the snatch, the buck, the tow. */
function tow(c) {
  const { pl } = clearDeck(c, 0, 60);
  const on = inChase(c) ? 'ShiftLeft' : 'KeyW';
  let rock = null;
  c.pilot((tick) => {
    if (tick === 0) rock = c.spawn({ type: 'asteroid', pos: { x: pl.pos.x + 12, z: pl.pos.z + 50 }, vel: { x: 0, z: 0 }, radius: 13, mass: 160,
      hull: 4000, hullMax: 4000, collides: true, data: { typeId: 'ast_common_rock', tetherPayload: true } });
    if (tick === 24) c.system('combat').kernel.attachments.create({ defId: 'tether_standard', ownerId: pl.id, targetId: rock.id });
    return { aim: aimAhead(pl), keys: keys(on) };
  });
  c.step(20);
  return { events: [], holdFrames: 72, strip: 9 };
}

/** A Bruiser on the Rope, thrust held across the line: the pair spin up round each other. */
function swing(c) {
  const { pl } = clearDeck(c, 0, 60);
  let foe = null;
  c.pilot((tick) => {
    if (tick === 0) {
      foe = c.spawn(makeEnemySpawnSpec('bruiser_brawler', 1, { x: pl.pos.x + 80, z: pl.pos.z }));
      pl.vel.z = -60;
    }
    if (tick === 2) c.system('combat').kernel.attachments.create({ defId: 'tether_standard', ownerId: pl.id, targetId: foe.id });
    return { aim: aimAhead(pl), keys: keys(inChase(c) ? 'ShiftLeft' : 'KeyW') };
  });
  c.step(110);
  return { events: [], holdFrames: 72, strip: 9 };
}

/** The Minigun from cold: the wind-up, then the stream into three hulls. */
function minigun(c) {
  const { pl } = clearDeck(c, 0, 60);
  for (let i = -1; i < 2; i++) c.spawn({ ...makeEnemySpawnSpec('bruiser_brawler', 1, { x: pl.pos.x + i * 45, z: pl.pos.z - 190 }), rot: Math.PI / 2 });
  c.pilot(() => ({ keys: keys(), aim: { x: pl.pos.x, z: pl.pos.z - 190 }, fire: true }));
  return { events: [], holdFrames: 108, strip: 9 };
}

/** The missile rack into three hulls: the casing, the flame behind it, the turn in, the hit. */
function missiles(c) {
  const { pl } = clearDeck(c, 0, 60);
  const foes = [-1, 0, 1].map((i) => c.spawn({ ...makeEnemySpawnSpec('bruiser_brawler', 1, { x: pl.pos.x + i * 45, z: pl.pos.z - 230 }), rot: Math.PI / 2 }));
  c.pilot(() => {
    // The rack wants a second of lock on the ship you picked.
    c.state.player.targetId = (foes.find((f) => f.alive) || foes[1]).id;
    return { keys: keys(), aim: { x: pl.pos.x, z: pl.pos.z - 230 }, fire: true };
  });
  c.step(56);
  return { events: [], holdFrames: 108, strip: 9 };
}

/** The view key pressed in mid flight, forward held throughout: `to` is the view it changes to. */
const viewSwing = (to) => (c) => {
  const { pl } = clearDeck(c, 0, 60, -Math.PI / 2);
  const { gameplay } = c.state.settings;
  c.pilot((tick) => {
    if (tick === 52) Object.assign(gameplay, { steeringView: to, steeringViewChosen: true });
    return { keys: keys(gameplay.steeringView === 'racing' ? 'ShiftLeft' : 'KeyW'), aim: aimAhead(pl) };
  });
  c.step(40);
  return { events: [], holdFrames: 72, strip: 9 };
};

/** The pilot alone in open space at `speed` along `rot`, with the whole flight camera behind it. */
function openSpace({ state }, speed, rot = -Math.PI / 2) {
  const pl = state.entities.get(state.playerId);
  for (const e of state.entityList) if (e.id !== pl.id && Math.hypot(e.pos.x - pl.pos.x, e.pos.z - pl.pos.z) < 1500) e.alive = false;
  Object.assign(pl.vel, { x: Math.cos(rot) * speed, z: Math.sin(rot) * speed });
  pl.rot = pl.prevRot = rot;
  return pl;
}

/** Cruising, then the kick: sideways with forward held, or at `power` under a half with the tank nearly dry. */
const kick = (codes, tank = 1) => (c) => {
  const pl = openSpace(c, 130), at = 30;
  c.pilot((tick) => {
    if (pl.boost && tick <= at) pl.boost.energy = pl.boost.max * (tick === at ? tank : 1);
    return { aim: aimAhead(pl), keys: tick < at ? keys('KeyW') : keys(...codes) };
  });
  c.step(at);
  return { events: [], holdFrames: 27, strip: 9 };
};

/** An Atlas at the top of its run goes through three raiders in a row. */
function ramRow(c) {
  const pl = openSpace(c, 130);
  c.system('ships').buyShip({ defId: 'ship_atlas', setActive: true, grant: true });
  let row = false;
  c.pilot((tick) => {
    if (pl.boost) pl.boost.energy = pl.boost.max;
    if (tick >= 260 && !row) {
      row = true;
      const v = Math.hypot(pl.vel.x, pl.vel.z) || 1, dx = pl.vel.x / v, dz = pl.vel.z / v;
      for (const i of [0, 1, 2]) {
        const ahead = pl.radius + 70 + i * 55, off = i % 2 ? 4 : -4;
        const spec = makeEnemySpawnSpec('reaver_pirate', 1, { x: pl.pos.x + dx * ahead - dz * off, z: pl.pos.z + dz * ahead + dx * off });
        spec.rot = Math.atan2(-dz, -dx);
        Object.assign(spec.data, { ai: null, weapons: [] });
        c.spawn(spec);
      }
    }
    return { aim: aimAhead(pl), keys: keys('KeyW', 'ShiftLeft') };
  });
  c.step(261);
  return { events: [], holdFrames: 36, strip: 9 };
}

export const MOTION_STAGES = {
  blood: (c) => bloodMotion(c, clearDeck(c, 0, 60).pl),
  'column-topple': columnTopple, 'red-barrels': redBarrels, strafe, brake, tow,
  kick: kick(['KeyW', 'KeyD', 'ShiftLeft']), 'kick-dry': kick(['KeyW', 'KeyD', 'ShiftLeft'], 0.08), 'kick-back': kick(['KeyS', 'ShiftLeft']), 'ram-row': ramRow,
  swing, minigun, missiles, 'to-chase': viewSwing('racing'), 'to-overhead': viewSwing('overhead'),
};
