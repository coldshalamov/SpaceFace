#!/usr/bin/env node
// Can the crane's load be carried to the west freight door? A scripted pilot in the real game (no window) takes
// stage 4's white-hot load off the hall floor, tows it to the yard, turns off and lets go, until the door is down.
//
//   node scripts/probe-crane-carry.mjs [--seeds=5] [--seed=4242] [--lanes=over,under] [--ships=on,off] [--boost=off,on]
//     [--wait=0,25] [--slip=0,0.3] [--hull=ship_kestrel] [--limit=120] [--set=mass:15] [--trace]
//
// --ships=off holds the round's ships far away, so what is left is the hall and the flying. --wait is how long he
// leaves the load lying first, while the ships come in. --slip is how many seconds too late he lets go. --set
// changes one number for a comparison: mass (the load, t), spentBy (the lightest hull that spends it, t), veer
// (how far from the door he turns off). He never dies and never shoots: `hurt` is what he took against the hull
// and shield he has, so over 1 means he would have died.
import { FOUNDRY_CRANE } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_HOT_CRANE } from '../src/data/foundryStages.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { DT, bootFoundrySwarm, steer } from '../test/helpers/foundryHallRuntime.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v = 'on'] = a.replace(/^--/, '').split('='); return [k, v]; }));
const list = (key, fallback) => (args[key] ?? fallback).split(',');
const [setKey, setValue] = (args.set ?? '').split(':');
const set = (key, fallback) => (key === setKey ? Number(setValue) : fallback);
const DOOR = { x: -1150, z: 800, half: 90, speed: 55 };
const LIMIT_S = Number(args.limit ?? 120);
const VEER = set('veer', 260);
// Over or under the ore in the west half of the Court, then through the open fuel wall (x -640) into the yard.
const LANES = {
  over: [[120, 500], [40, 640], [-160, 850], [-520, 880], [-760, 840]],
  under: [[120, 490], [40, 530], [-110, 505], [-240, 455], [-520, 450], [-690, 520], [-800, 680]],
};
// What a pilot flies round, besides walls: the ore, the start press and the ingot stacks.
const isBlock = (e) => e.alive !== false && ((e.type === 'asteroid' && e.mass > 500) || /start_(press|ingots)|obstacle/.test(e.data?.roomToyId ?? ''));
const nameOf = (e) => e?.data?.roomToyId || e?.data?.propRole || e?.data?.lootTableId || (e?.type === 'asteroid' && e.mass > 500 ? 'ore boulder' : e?.type) || 'gone';

async function carry({ seed, lane, ships, boost, wait, slip, hullId }) {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ seed, startWave: 4, hullId, request: { foundryStages: 4 } });
  const { at } = activeFoundryHall(state);
  const local = (e) => ({ x: e.pos.x - at.x, z: e.pos.z - at.z });
  const pool = player.hullMax + player.shieldMax;
  let hurt = 0;
  const hurtBy = {};
  bus.on('combat:damage', (p) => { 
    if (p.targetId !== player.id) return;
    const took = p.amount || p.damage || 0, by = p.weaponId || nameOf(state.entities.get(p.attackerId)) || p.sourceKind;
    hurt += took;
    hurtBy[by] = +((hurtBy[by] ?? 0) + took / pool).toFixed(3);
  });
  const throws = [], snags = [], deaths = [];
  let load = null, roped = null, flight = null, opened = null, loadsSent = 0, firstRope = null;
  const now = () => state.simTime;
  const t0 = now();
  bus.on('foundry:craneLoad', () => loadsSent++);
  bus.on('foundry:billetReclaimed', (p) => deaths.push(+(now() - t0).toFixed(1)));
  bus.on('foundry:wall', (p) => { if (p.wallId === 'west_freight' && p.to === 'open') opened ??= { t: now() - t0, how: p.how, onRope: !!roped }; });
  bus.on('physics:impact', (p) => {
    if (!load || (p.aId !== load.id && p.bId !== load.id)) return;
    const other = state.entities.get(p.aId === load.id ? p.bId : p.aId);
    const what = nameOf(other), speed = p.preSolveClosingSpeed;
    if (/west_freight/.test(what)) {
      (flight ?? (throws.at(-1) || {})).door = Math.max((flight ?? throws.at(-1) ?? {}).door ?? 0, speed);
      if (args.trace) console.log(`  ${(now() - t0).toFixed(2)} door at ${speed.toFixed(0)} ${roped ? 'roped' : 'free'}`);
    } else if (speed > 25 && other?.type !== 'debris' && other?.type !== 'pickup') {
      const before = Math.hypot(load.vel.x, load.vel.z);
      snags.push({ what, speed: Math.round(speed), roped: !!roped, x: Math.round(local(load).x), z: Math.round(local(load).z) });
      if (args.trace) console.log(`  ${(now() - t0).toFixed(2)} load meets ${what} at ${speed.toFixed(0)}, left with ${before.toFixed(0)}, ${roped ? 'roped' : 'free'} at ${local(load).x.toFixed(0)},${local(load).z.toFixed(0)}`);
    }
  });
  const press = () => { state.input.actions.tetherFire = true; tick(); state.input.actions.tetherFire = false; };
  const tick = () => {
    if (!ships) {
      let n = 0;
      for (const e of state.entityList) {
        if (e.type !== 'ship' || e === player || e.alive === false) continue;
        Object.assign(e.pos, { x: at.x + 900 - 60 * (n % 9), z: at.z - 1500 - 60 * Math.floor(n++ / 9) });
        Object.assign(e.vel, { x: 0, z: 0 });
        if (e.prevPos) Object.assign(e.prevPos, e.pos);
        (e.flags ??= {}).noInterp = true;
      }
    }
    if (state.run.phase === 'draft') bus.emit('run:draftResolved', {});
    // Whole again every step, or a long try would end early. `hurt` keeps the count.
    Object.assign(player, { hull: player.hullMax, shield: player.shieldMax, armorHp: player.armorMax });
    runtime.step(DT);
    if (player.alive === false) throw new Error('one blow killed him');
    roped = state.player.tether.active ? state.player.tether.targetId : null;
  };
  /** Steer for a spot, round what stands in the way of a body this wide. */
  const go = (x, z, wide, push = false) => {
    const p = local(player);
    let dx = x - p.x, dz = z - p.z;
    const far = Math.hypot(dx, dz) || 1;
    dx /= far; dz /= far;
    let worst = null;
    for (const e of state.entityList) {
      if (!isBlock(e)) continue;
      const o = local(e), along = (o.x - p.x) * dx + (o.z - p.z) * dz;
      const side = (o.x - p.x) * -dz + (o.z - p.z) * dx, need = Math.min(e.radius, 40) + wide;
      if (along > 0 && along < Math.min(far, 220) && Math.abs(side) < need && (!worst || along < worst.along)) worst = { along, side, need };
    }
    if (worst) {
      const turn = -Math.sign(worst.side || 1) * (worst.need - Math.abs(worst.side)) / Math.max(40, worst.along) * 1.5;
      [dx, dz] = [dx - dz * turn, dz + dx * turn];
    }
    steer(state, player, dx, dz, { boost: push });
    return far;
  };
  let leg = 0, waitTill = 0, lastLog = 0, letGoAt = null;
  while (!opened && now() - t0 < LIMIT_S) {
    const p = local(player);
    const loads = state.entityList.filter((e) => e.alive !== false && e.data?.burnsThrough && !e.data.billetSpent);
    if (args.trace && now() - lastLog > 0.5) {
      lastLog = now();
      const l = load && load.alive !== false ? local(load) : null;
      console.log(`  ${(now() - t0).toFixed(1)} pilot ${p.x.toFixed(0)},${p.z.toFixed(0)} v ${Math.hypot(player.vel.x, player.vel.z).toFixed(0)} ${roped ? 'roped' : 'free'} leg ${leg} load ${l ? `${l.x.toFixed(0)},${l.z.toFixed(0)} v ${Math.hypot(load.vel.x, load.vel.z).toFixed(0)}` : '-'} hurt ${(hurt / pool).toFixed(2)}`);
    }
    if (roped && load && roped === load.id) {
      const way = LANES[lane], l = local(load);
      while (leg < way.length && (Math.hypot(way[leg][0] - p.x, way[leg][1] - p.z) < 70 || (leg > 1 && p.x < way[leg][0] - 40))) leg++;
      const inYard = p.x < -640;
      const toDoor = p.x - DOOR.x;
      if (leg < way.length) go(way[leg][0], way[leg][1], 60, boost);
      else if (toDoor > VEER) go(DOOR.x, DOOR.z, 20, boost);
      else steer(state, player, 0.15, l.z >= p.z ? -1 : 1); // off to the side the load is not on
      // Let go once the load itself is flying at the opening.
      const run = l.x - (DOOR.x + 40), meet = load.vel.x < -1 ? l.z + load.vel.z * (run / -load.vel.x) : Infinity;
      const speed = Math.hypot(load.vel.x, load.vel.z);
      if (letGoAt != null || (inYard && l.x < -640 && Math.abs(meet - DOOR.z) < DOOR.half - 15 && speed > DOOR.speed && toDoor <= VEER)) {
        letGoAt ??= now() + slip;
        if (now() < letGoAt) { tick(); continue; }
        flight = { t: +(now() - t0).toFixed(1), from: Math.round(run), speed: Math.round(speed), door: null };
        throws.push(flight);
        press();
        waitTill = now() + 3;
        continue;
      }
      tick();
      continue;
    }
    if (flight && now() < waitTill && load?.alive !== false) {
      steer(state, player, 0.6, p.z > DOOR.z ? 1 : -1);
      if (local(player).x > -900) Object.assign(state.input, { moveX: 0, moveZ: 0 });
      tick();
      continue;
    }
    flight = letGoAt = null;
    if (now() - t0 < wait) {
      Object.assign(state.input, { moveX: 0, moveZ: 0 });
      tick();
      continue;
    }
    load = loads.sort((a, b) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) - Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z))[0] ?? null;
    leg = 0;
    const goal = load && !load.data.craneHeld ? local(load)
      : { x: FOUNDRY_CRANE.x, z: loadsSent > 1 ? FOUNDRY_HOT_CRANE.nearDropZ : FOUNDRY_CRANE.z };
    // On the side of the load he will leave by: north of it in the Court, east of it at the door.
    if (p.x < -200 && goal.x > -200) { // home from the yard over the ore, not through it
      if (p.x < -600 && Math.abs(p.z - 850) > 90) go(-700, 850, 24); else go(-120, 870, 24);
      tick();
      continue;
    }
    const back = go(goal.x + (goal.x < -900 ? 90 : 0), goal.z + (goal.x < -500 ? 0 : 90), 24);
    if (back < 60) Object.assign(state.input, { moveX: 0, moveZ: 0 });
    if (load && !load.data.craneHeld && Math.hypot(load.pos.x - player.pos.x, load.pos.z - player.pos.z) < 150) {
      state.input.tetherPointer = { x: load.pos.x, z: load.pos.z, active: true, screenX: 545, screenY: 348 };
      if (setKey === 'spentBy') load.data.burnsThrough = Number(setValue);
      if (setKey === 'mass' && load.mass !== Number(setValue)) {
        load.mass = Number(setValue);
        load.physicsBody = { ...load.physicsBody, mass: load.mass, revision: (load.physicsBody.revision || 0) + 1 };
      }
      press();
      state.input.tetherPointer = null;
      for (let i = 0; i < 8 && !roped; i++) tick();
      if (roped) firstRope ??= now() - t0;
      continue;
    }
    tick();
  }
  const row = { seed, lane, ships: ships ? 'on' : 'off', boost: boost ? 'on' : 'off', wait, slip, opened: !!opened,
    seconds: opened ? +(opened.t - (firstRope ?? 0)).toFixed(1) : null, roundSeconds: opened ? +opened.t.toFixed(1) : null, onRope: opened?.onRope ?? null,
    loadsSpent: deaths.length, loadsSent, hurt: +(hurt / pool).toFixed(2), hurtBy, throws, snags };
  runtime.dispose();
  return row;
}

const middle = (all) => all.sort((a, b) => a - b)[all.length >> 1];
for (const lane of list('lanes', 'over,under')) for (const ships of list('ships', 'on,off')) for (const boost of list('boost', 'off')) {
  for (const wait of list('wait', '0')) for (const slip of list('slip', '0')) {
    const rows = [];
    for (let i = 0; i < Number(args.seeds ?? 5); i++) {
      const row = await carry({ seed: Number(args.seed ?? 4242) + 97 * i, lane, ships: ships === 'on', boost: boost === 'on', wait: Number(wait), slip: Number(slip), hullId: args.hull ?? 'ship_kestrel' });
      rows.push(row);
      if (args.rows || args.trace) console.log(JSON.stringify(row));
    }
    const open = rows.filter((r) => r.opened), thrown = rows.flatMap((r) => r.throws), snags = {};
    for (const { what, speed } of rows.flatMap((r) => r.snags)) if (speed >= 55) snags[what] = (snags[what] ?? 0) + 1;
    console.log(JSON.stringify({ lane, ships, boost, wait, slip, open: `${open.length} of ${rows.length}`,
      firstLoad: open.filter((r) => r.loadsSpent === 0).length, onRope: open.filter((r) => r.onRope).length,
      seconds: middle(open.map((r) => r.seconds)), slowest: Math.max(...open.map((r) => r.seconds)),
      throws: thrown.length, metDoor: thrown.filter((t) => t.door != null).length, fastEnough: thrown.filter((t) => t.door >= DOOR.speed).length,
      doorSpeeds: thrown.map((t) => (t.door == null ? '-' : Math.round(t.door))).join(' '), loadsSpent: rows.map((r) => r.loadsSpent).join(' '),
      hurt: rows.map((r) => r.hurt).join(' '), snags }));
  }
}
