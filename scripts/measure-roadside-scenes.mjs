#!/usr/bin/env node
// What does a roadside scene of Adventure do when a pilot actually meets it?
//
//   node scripts/measure-roadside-scenes.mjs                       every scene a new player can meet early
//   node scripts/measure-roadside-scenes.mjs --only=plants131      one scene (name, or part of its file name)
//   node scripts/measure-roadside-scenes.mjs --all                 every sector
//   node scripts/measure-roadside-scenes.mjs --road=300            a long flight in the full game: which road meetings begin
//   node scripts/measure-roadside-scenes.mjs --trip=3              where and how often: three first trips in the full game
//   node scripts/measure-roadside-scenes.mjs --map --in=sector_ceres_belt   who stands where in the full game, and who crowds whom
//   ... --watch=12      shorter looks, twice as fast
//   ... --json=<file>   keep the rows     --trip-from=<file>   rank with an earlier trip's counts
//
// No screen, no save. Each scene plays alone, with the real world, stations and solver. One run only watches it;
// each other run uses one verb on it. A verb counts as answered when the pilot could tell the difference from the
// run that watched: something else moves, comes or goes, a line is spoken, money moves, or the save remembers.
// Events and stamps nobody reads count for nothing. The Rope and the gun are stand-ins here (the link, the pull and
// the hit, without the controls), so this finds scenes that do nothing; a test with the real Rope proves one that does.
// A scene that never turned up is "not staged". That says nothing about how good it is.
import { readFileSync, writeFileSync } from 'node:fs';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { saveRoadside } from '../src/data/roadsideJobs.js';
import { sectorGlobalOrigin, sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import flightPlants from '../src/runtime/flightPlants.js';
import { bindPlants } from '../src/runtime/plantRuntime.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { inPilotsHands } from '../src/systems/plantSupport.js';
import { world } from '../src/systems/world.js';

const TICK = 1 / 60;
const EARLY = ['sector_helios_prime', 'sector_ceres_belt', 'sector_tethys_junction', 'sector_vesta_forge'];
const SEEDS = [47, 4242, 11, 90210, 7, 1234, 555, 31337];
const SEE_WU = 900; // about a screen and a half: near enough to notice something moving
const LINE_EVENTS = new Set(['comms:popup', 'voice:say', 'toast', 'alert']);
const PAY_EVENTS = /^(economy:grantCredits|economy:chargeCredits|cargo:grant|inventory:|faction:rep|reputation:)/;

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? (process.argv.includes(`--${name}`) ? '' : null);

/** scene name -> source file, read off the live roster's own imports. */
function sourceFiles() {
  const text = readFileSync(new URL('../src/runtime/flightPlants.js', import.meta.url), 'utf8');
  const file = new Map([...text.matchAll(/import \{ (\w+)[^}]*\} from '\.\.\/systems\/([^']+)'/g)].map((m) => [m[1], m[2]]));
  const files = {};
  for (const [, key, name] of text.matchAll(/^\s+(\d+): (\w+),/gm)) files[flightPlants[key]?.name] = file.get(name) || name;
  return files;
}

const hypot = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

async function stage(plant, sectorId, seed) {
  const sim = createSimulation({ seed, systems: [asteroidSites, world, physics, bindPlants([plant])] });
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.simTime = 300;
  const pilot = sim.spawn({ type: 'ship', isPlayer: true, radius: 8, mass: 14, hull: 1e6, hullMax: 1e6,
    pos: { x: 0, z: 0 }, data: { defId: 'ship_mule', isPlayer: true } });
  state.playerId = pilot.id;
  const hub = sim.registry.get('plants');
  const owned = hub._owned[0];
  const cast = []; // every body it ever set out, in order: the same order in every run of one seed
  const heard = [];
  const paid = [];
  if (!owned) return null;
  const { helpers, bus } = owned.plantContext;
  const spawn = helpers.spawnEntity;
  helpers.spawnEntity = (...a) => { const body = spawn(...a); if (body?.id != null) cast.push(body); return body; };
  const emit = bus.emit.bind(bus);
  bus.emit = (event, payload) => {
    if (LINE_EVENTS.has(event) && payload?.text) heard.push({ t: state.simTime, text: String(payload.text) });
    if (PAY_EVENTS.test(event)) paid.push(event);
    return emit(event, payload);
  };
  sim.registry.get('world').enterSector(sectorId);
  await sim.registry.get('physics').prepareBackend(state);
  const h = { sim, state, pilot, cast, heard, paid, bus: sim.bus,
    put(body, pos, vel = { x: 0, z: 0 }) {
      const solved = sim.registry.get('physics')._sg02?.records.get(body.id)?.body;
      if (solved) {
        const at = solved.translation();
        solved.setTranslation({ x: pos.x, y: at.y, z: pos.z }, true);
        solved.setLinvel({ x: vel.x, y: 0, z: vel.z }, true);
      }
      Object.assign(body.pos, { x: pos.x, z: pos.z });
      Object.assign(body.vel, vel);
    },
    run(seconds, each) { for (let i = 0; i < Math.round(seconds * 60); i += 1) { each?.(i); sim.step(TICK); } },
    live: (body) => body && body.alive !== false && state.entities.get(body.id) === body,
    dispose() { hub.destroy(); sim.registry.get('physics')._disableSg02DynamicAuthority?.(); sim.dispose(); },
  };
  return h;
}

/** Where a pilot would come by: arrival, each dock and gate, and any spot the scene's own file names. */
function stops(h, plant) {
  if (plant.place) return [{ x: plant.place.x + 420, z: plant.place.z }]; // a find has one place
  const at = [{ ...h.pilot.pos }];
  for (const e of h.state.entityList) if (e.type === 'station') at.push({ x: e.pos.x + 160, z: e.pos.z + 90 });
  const site = plant.site?.anchor || plant.anchor;
  if (site) at.push({ x: site.x + 80, z: site.z });
  return at;
}

/** A road meeting comes to a pilot who is under way. Give it the half minute it waits. */
function meetOnRoad(h) {
  for (let i = 0; i < 40 && !h.cast.length; i += 1) h.run(1);
}

/** Out in the middle, off the docks: where road meetings happen. */
function openRoad(h) {
  const docks = h.state.entityList.filter((e) => e.type === 'station');
  const centre = { ...h.pilot.pos };
  const spots = [];
  for (let ring = 0; ring <= 1500; ring += 500) for (let a = 0; a < 8; a += 1) spots.push({ x: centre.x + Math.cos(a * 0.785) * ring, z: centre.z + Math.sin(a * 0.785) * ring });
  return spots.find((s) => docks.every((d) => hypot(d.pos, { x: s.x + 520, z: s.z }) > 1000)) || centre;
}

const isMover = (body) => body.type !== 'beacon' && body.type !== 'station';
function lead(h) {
  const near = h.cast.filter(h.live).sort((a, b) => hypot(a.pos, h.pilot.pos) - hypot(b.pos, h.pilot.pos));
  return near.find((b) => b.type === 'ship') || near.find(isMover) || near[0] || null;
}

async function find(plant, sites, sectors) {
  for (const sectorId of sectors) {
    for (const seed of SEEDS) {
      const h = await stage(plant, sectorId, seed);
      if (!h) return null;
      const tour = plant.road ? [openRoad(h)] : [...stops(h, plant), ...sites.filter((s) => !s.sector || s.sector === sectorId)];
      for (let i = 0; i < tour.length; i += 1) {
        h.put(h.pilot, tour[i]);
        h.run(3);
        if (plant.road) meetOnRoad(h);
        const body = lead(h);
        if ((body && hypot(body.pos, h.pilot.pos) < 4000) || h.heard.length) {
          h.dispose();
          return { sectorId, seed, stop: { x: tour[i].x, z: tour[i].z } };
        }
      }
      h.dispose();
      if (!plant._memory && !plant._owned && !('_onSectorEnter' in plant)) break; // no chance roll to try again
    }
  }
  return null;
}

/** Spots a scene's module names in its exported numbers. */
async function namedSites(file) {
  const mod = await import(new URL(`../src/systems/${file}`, import.meta.url).href).catch(() => ({}));
  const out = [];
  const look = (value, sector, depth) => {
    if (!value || typeof value !== 'object' || depth > 3) return;
    const here = value.sectorId || value.sector || value.homeSector || sector;
    if (Number.isFinite(value.x) && Number.isFinite(value.z)) { out.push({ x: value.x + 70, z: value.z + 40, sector: here }); return; }
    if (value instanceof Map || value instanceof Set) return;
    for (const k of Object.keys(value)) look(value[k], here, depth + 1);
  };
  for (const [name, value] of Object.entries(mod)) if (/TUNING|SITE|ANCHOR|SPOT/i.test(name)) look(value, null, 0);
  return out.filter((s) => Math.hypot(s.x, s.z) > 1).slice(0, 12);
}

const VERBS = {
  watch: () => {},
  rope: (h, body) => {
    const links = (h.state.combat ||= {}).attachments ||= {};
    (links.byId ||= {}).measured = { id: 'measured', ownerId: h.pilot.id, targetId: body.id };
    h.bus.emit('tether:attached', { actorId: h.pilot.id, targetId: body.id, attachmentId: 'measured' });
    h.bus.emit('tether:latched', { targetId: body.id });
    const mass = body.physicsBody?.mass || body.mass || 10;
    h.run(6, () => {
      if (!h.live(body)) return;
      const pull = 45 - Math.hypot(body.vel.x, body.vel.z);
      if (pull > 0) queuePhysicsImpulse(body, { x: 0, y: 0, z: Math.min(pull, 2) * mass }, { source: 'measure' });
    });
    delete links.byId.measured;
    h.bus.emit('tether:cut', { targetId: body.id });
    h.bus.emit('tether:released', { targetId: body.id });
    h.bus.emit('tether:releaseRated', { targetId: body.id, classification: 'clean' });
  },
  throw: (h, body) => {
    stampPlayerThrow(h.state, body);
    h.bus.emit('massline:throw', { targetId: body.id, actorId: h.pilot.id });
    h.put(body, body.pos, { x: 120, z: 40 });
  },
  ram: (h, body) => h.put(h.pilot, { x: body.pos.x + 45, z: body.pos.z + (body.vel.z || 0) * 0.4 }, { x: -110, z: 0 }),
  shoot: (h, body) => {
    for (let i = 0; i < 3; i += 1) {
      h.bus.emit('combat:fire', { shooterId: h.pilot.id, ownerId: h.pilot.id, weaponId: 'wpn_pulse_laser' });
      body.hull = Math.max(1, (body.hull || 10) * 0.8);
      h.bus.emit('combat:damage', { attackerId: h.pilot.id, targetId: body.id, amount: 5, hullDamage: 5, pos: { ...body.pos } });
      h.run(0.5);
    }
  },
  destroy: (h, body) => {
    body.alive = false;
    h.bus.emit('entity:killed', { id: body.id, killerId: h.pilot.id, type: body.type, pos: { ...body.pos } });
    h.sim.registry.get('world'); // the loot and wreck owners are not here; only the scene's own answer counts
    h.state.entities.delete(body.id);
  },
  scan: (h, body) => {
    h.bus.emit('scan:pulse', { x: h.pilot.pos.x, z: h.pilot.pos.z, radius: 1200, actorId: h.pilot.id, sourceId: h.pilot.id });
    h.bus.emit('scan:completed', { targetId: body.id, sectorId: h.state.world.currentSectorId, found: 1 });
  },
  block: (h, body) => {
    const v = Math.hypot(body.vel.x, body.vel.z);
    const ux = v > 2 ? body.vel.x / v : 1;
    const uz = v > 2 ? body.vel.z / v : 0;
    h.put(h.pilot, { x: body.pos.x + ux * 55, z: body.pos.z + uz * 55 });
  },
};
const WATCH_S = 24;

/** What the save would carry. */
function remembered(state) {
  const facts = saveRoadside(state.world) || {};
  return Object.entries({ ...(state.story?.flags || {}), ...facts }).map(([k, v]) => `${k}=${JSON.stringify(v)}`);
}

async function play(plant, found, verb, seconds = WATCH_S) {
  const h = await stage(plant, found.sectorId, found.seed);
  h.put(h.pilot, found.stop);
  h.run(3);
  if (plant.road) meetOnRoad(h);
  const body = lead(h);
  if (body && verb !== 'arrive') {
    h.put(h.pilot, { x: body.pos.x + 110, z: body.pos.z + 20 }, { x: body.vel.x, z: body.vel.z });
    h.run(1);
  }
  const from = h.cast.map((b) => ({ x: b.pos.x, z: b.pos.z }));
  if (body && h.live(body)) VERBS[verb]?.(h, body);
  const steps = [], turned = [];
  const last = h.cast.map((b) => ({ x: b.pos.x, z: b.pos.z }));
  let steered = 0;
  h.run(seconds, () => {
    h.cast.forEach((b, i) => {
      if (!last[i]) last[i] = { x: b.pos.x, z: b.pos.z };
      const step = hypot(b.pos, last[i]);
      if (h.live(b)) steps[i] = (steps[i] || 0) + step;
      turned[i] = (turned[i] || 0) + Math.abs(Math.atan2(Math.sin(b.rot - (last[i].rot ?? b.rot)), Math.cos(b.rot - (last[i].rot ?? b.rot))));
      last[i].rot = b.rot;
      if (h.live(b) && step > 25 && inPilotsHands(h.state, b, h.state.simTime)) steered += 1;
      last[i].x = b.pos.x; last[i].z = b.pos.z;
    });
  });
  const lines = new Map();
  for (const { t, text } of h.heard) {
    const row = lines.get(text) || { at: [] };
    if (!row.at.length || t - row.at.at(-1) > 0.5) row.at.push(t);
    lines.set(text, row);
  }
  const out = {
    touched: h.cast.indexOf(body), type: body?.type, bodies: h.cast.length,
    ships: h.cast.filter((b) => b.type === 'ship').length,
    moved: steps.some((d) => d > 20) || turned.some((r) => r > 0.5), steered, // coming round to look at him is moving
    end: h.cast.map((b) => (h.live(b) ? { x: Math.round(b.pos.x), z: Math.round(b.pos.z) } : null)), from,
    lines: [...lines.keys()], nags: [...lines.values()].filter((l) => l.at.length > 1).length,
    pay: [...new Set(h.paid)], keeps: remembered(h.state),
  };
  h.dispose();
  return out;
}

/** What the pilot could see or hear that the watching run did not show. */
function difference(run, control) {
  const seen = [];
  for (const line of run.lines) if (!control.lines.includes(line)) seen.push(`says "${line.slice(0, 40)}"`);
  for (const p of run.pay) if (!control.pay.includes(p)) seen.push(p);
  for (const k of run.keeps) if (!control.keeps.includes(k)) seen.push(`saves ${k.slice(0, 40)}`);
  run.end.forEach((at, i) => {
    const was = control.end[i];
    if (i >= control.end.length) { if (at) seen.push('something new'); return; }
    if (i === run.touched) return; // the body in his hands moves because he moved it
    if (!at !== !was) seen.push(at ? 'one stays' : 'one leaves');
    else if (at && was && Math.hypot(at.x - was.x, at.z - was.z) > 25) seen.push('others move');
  });
  return [...new Set(seen)];
}

async function measure(plant, file, sectors, watch = WATCH_S) {
  const row = { name: plant.name, file, sectors: plant.sectors || null };
  const found = await find(plant, await namedSites(file), sectors);
  if (!found) return { ...row, staged: false };
  const control = await play(plant, found, 'watch', watch);
  const answers = {};
  let steered = 0;
  if (control.touched >= 0) {
    for (const verb of ['rope', 'throw', 'ram', 'shoot', 'destroy', 'scan', 'block']) {
      const run = await play(plant, found, verb, watch);
      const seen = difference(run, control);
      if (seen.length) answers[verb] = seen;
      steered += run.steered;
    }
  }
  const long = await play(plant, found, 'watch', 150);
  const endings = new Set();
  for (const seen of [...Object.values(answers), difference(long, control)]) {
    const kept = seen.filter((s) => /^saves|economy|cargo|something new/.test(s)).sort().join('|');
    if (kept) endings.add(kept);
  }
  const marks = Object.values(answers).flat().some((s) => /^saves/.test(s)) || long.keeps.length > control.keeps.length;
  return { ...row, staged: true, sector: found.sectorId, bodies: control.bodies, ships: control.ships,
    moves: control.moved || long.moved, verbs: Object.keys(answers), endings: endings.size, marks, steersHeld: steered > 0,
    lines: new Set([...control.lines, ...long.lines, ...Object.values(answers).flat().filter((s) => s.startsWith('says'))]).size,
    nags: long.nags, answers };
}

/** Poorness from 0 (nothing missing) to 10. */
export function poorness(r) {
  return (r.moves ? 0 : 3) + Math.max(0, 3 - r.verbs.length) + Math.max(0, 2 - r.endings) + (r.marks ? 0 : 1) + (r.nags ? 1 : 0);
}

/** A new pilot's first trip through the full game: out of Helios, round the neighbours, back and on. */
async function trip(count) {
  const { bootSimHost } = await import('./test-kit/simHost.mjs');
  const met = {}, sources = sourceFiles();
  for (const seed of SEEDS.slice(0, count)) {
    const h = await bootSimHost({ seed });
    await h.enterFlight();
    const { state } = h;
    const hub = h.registry.get('plants');
    const seen = new Map();
    let spot = 'start';
    const note = (name, wu) => {
      const row = seen.get(name) || { wu: Infinity, spots: new Set() };
      row.wu = Math.min(row.wu, wu); row.spots.add(spot); seen.set(name, row);
    };
    h.bus.on('comms:popup', (p) => { const m = /^plants:(pl\d+)/.exec(String(p?.id)); if (m) note(m[1].replace(/^pl0*/, 'plants'), 0); });
    const look = async (seconds) => {
      for (let i = 0; i < seconds * 2; i += 1) {
        await h.step(30);
        const at = state.entities.get(state.playerId)?.pos;
        for (const o of at ? hub._owned : []) for (const b of o.bodies) {
          if (state.entities.get(b.id) === b && hypot(b.pos, at) < SEE_WU) note(o.plant.name, hypot(b.pos, at));
        }
      }
    };
    await look(20);
    for (const sectorId of ['sector_helios_prime', 'sector_ceres_belt', 'sector_helios_prime', 'sector_tethys_junction', 'sector_vesta_forge']) {
      spot = `${sectorId} arrival`;
      if (state.world.currentSectorId !== sectorId) h.registry.get('world').enterSector(sectorId, { fromJump: true, via: 'gate', placePlayer: true });
      await look(16);
      const from = { ...state.entities.get(state.playerId).pos };
      const docks = state.entityList.filter((e) => e.type === 'station' && !e.data?.isGate && hypot(e.pos, from) < 7000);
      for (const dock of docks.slice(0, 2)) {
        for (const share of [0.5, 1]) {
          spot = `${sectorId} ${share < 1 ? 'on the way' : 'dock'}`;
          const x = from.x + (dock.pos.x - from.x) * share + 150;
          const z = from.z + (dock.pos.z - from.z) * share + 100;
          h.registry.get('world').relocatePlayerInSector({ x, z, heading: 0 }, { reason: 'measure' });
          await look(6);
        }
      }
    }
    for (const [name, row] of seen) {
      const total = met[name] ||= { trips: 0, wu: Infinity, spots: [] };
      total.trips += 1; total.wu = Math.min(total.wu, Math.round(row.wu));
      total.spots = [...new Set([...total.spots, ...row.spots])];
    }
    h.dispose();
    console.log(`trip with seed ${seed}: ${seen.size} scenes met`);
  }
  return { of: count, met, sources };
}

/**
 * A long flight through the full game, dock to dock, with nobody jumping him about: which road meetings
 * begin, where, and how much quiet lies between them. The pilot only flies; he answers nobody.
 */
async function road(seconds, sectorIds) { // one sector at a time: --in=sector_ceres_belt
  const { bootSimHost } = await import('./test-kit/simHost.mjs');
  const h = await bootSimHost({ seed: SEEDS[0] });
  await h.enterFlight();
  const { state } = h;
  const hub = h.registry.get('plants');
  const scenes = hub._owned.filter((o) => o.plant.road);
  // Strangers keep off until the first lesson is flown, and this pilot never docks: his is behind him.
  Object.assign(state.onboarding ||= {}, { active: false, finished: true, finishedAt: null });
  const on = new Map();
  for (const sectorId of sectorIds) {
    if (state.world.currentSectorId !== sectorId) h.registry.get('world').enterSector(sectorId, { fromJump: true, via: 'gate', placePlayer: true });
    const from = { ...state.entities.get(state.playerId).pos };
    const docks = state.entityList.filter((e) => e.type === 'station' && !e.data?.isGate && hypot(e.pos, from) < 7000);
    const began = state.simTime;
    let next = 0, flown = 0;
    while (state.simTime - began < seconds) {
      const pilot = state.entities.get(state.playerId);
      if (!pilot?.pos || pilot.alive === false) { console.log(`  ${sectorId}: the pilot died at ${(state.simTime - began).toFixed(0)} s`); break; }
      const to = docks[next % docks.length];
      const d = hypot(to.pos, pilot.pos);
      if (d < 500) { next += 1; continue; }
      const solved = h.registry.get('physics')._sg02?.records.get(pilot.id)?.body;
      solved?.setLinvel({ x: (to.pos.x - pilot.pos.x) / d * 150, y: 0, z: (to.pos.z - pilot.pos.z) / d * 150 }, true);
      const was = { ...pilot.pos };
      await h.step(10);
      flown += hypot(was, state.entities.get(state.playerId)?.pos || was);
      for (const { plant } of scenes) {
        if (!!plant._on === on.has(plant)) continue;
        const t = (state.simTime - began).toFixed(0).padStart(4);
        if (plant._on) { on.set(plant, state.simTime); console.log(`  ${sectorId} ${t} s  begins  ${plant.name}`); } else {
          console.log(`  ${sectorId} ${t} s  over    ${plant.name}, after ${(state.simTime - on.get(plant)).toFixed(0)} s`);
          on.delete(plant);
        }
      }
    }
    console.log(`${sectorId}: flew ${flown.toFixed(0)} wu in ${(state.simTime - began).toFixed(0)} s`);
  }
  h.dispose();
}

/**
 * Every body the scenes have set out in one sector, after a look at each dock and at open ground between them, and how
 * many different scenes stand within a screen of each other. A find wants empty space round it.
 */
async function map(sectorId) {
  const { bootSimHost } = await import('./test-kit/simHost.mjs');
  const h = await bootSimHost({ seed: SEEDS[0] });
  await h.enterFlight();
  const { state } = h;
  const world = h.registry.get('world'), hub = h.registry.get('plants');
  Object.assign(state.onboarding ||= {}, { active: false, finished: true, finishedAt: null });
  if (state.world.currentSectorId !== sectorId) world.enterSector(sectorId, { fromJump: true, via: 'gate', placePlayer: true });
  const centre = sectorGlobalOrigin(sectorId), wide = SECTOR_BY_ID.get(sectorId).worldRadius;
  const stops = state.entityList.filter((e) => e.type === 'station' && hypot(e.pos, centre) < wide * 1.2).map((e) => ({ x: e.pos.x + 160, z: e.pos.z + 90 }));
  for (let x = -2400; x <= 2400; x += 800) for (let z = -2400; z <= 2400; z += 800) stops.push({ x: centre.x + x, z: centre.z + z });
  const spots = new Map(); // scene -> where its first body stood
  const astray = new Map(); // scene -> how far off one of its bodies is, and in whose sector
  for (const { x, z } of stops) {
    world.relocatePlayerInSector({ x, z, heading: 0 }, { reason: 'measure' });
    for (let i = 0; i < 4; i += 1) {
      await h.step(30);
      for (const o of hub._owned) for (const b of o.bodies) {
        if (o.plant.road && !o.plant.place) continue; // these come to him, one at a time
        if (state.entities.get(b.id) !== b || spots.has(o.plant.name)) continue;
        if (hypot(b.pos, centre) > wide * 1.2) {
          const home = sectorMembershipAtGlobal(b.pos), d = hypot(b.pos, sectorGlobalOrigin(home));
          astray.set(o.plant.name, d < SECTOR_BY_ID.get(home).worldRadius * 1.2
            ? `at home in ${home}, which is loaded next door` : `OUT OF EVERY SECTOR, ${Math.round(hypot(b.pos, centre))} wu from the middle`);
          continue;
        }
        spots.set(o.plant.name, { x: Math.round(b.pos.x - centre.x), z: Math.round(b.pos.z - centre.z) });
      }
    }
  }
  const files = sourceFiles();
  const rows = [...spots].map(([name, at]) => ({ name, at, near: [...spots].filter(([other, there]) => other !== name && hypot(at, there) < SEE_WU).length }));
  for (const r of rows.sort((a, b) => b.near - a.near)) console.log(`${String(r.near).padStart(3)} others within ${SEE_WU} wu  ${r.name} ${files[r.name] || ''} at ${r.at.x}, ${r.at.z}`);
  for (const [name, note] of astray) if (!spots.has(name)) console.log(`${note}: ${name} ${files[name] || ''}`);
  const docks = state.entityList.filter((e) => e.type === 'station' && hypot(e.pos, centre) < wide * 1.2);
  for (const dock of docks) {
    const at = { x: dock.pos.x - centre.x, z: dock.pos.z - centre.z };
    console.log(`${dock.data?.stationId || dock.id} at ${Math.round(at.x)}, ${Math.round(at.z)}: ${rows.filter((r) => hypot(r.at, at) < SEE_WU).length} scenes in sight`);
  }
  h.dispose();
}

async function main() {
  const json = arg('json');
  if (arg('map') != null) { for (const id of arg('in')?.split(',') || EARLY.slice(0, 1)) await map(id); return; }
  if (arg('road') != null) return road(Number(arg('road')) || 300, arg('in')?.split(',') || EARLY.slice(0, 2));
  if (arg('trip') != null) {
    const result = await trip(Number(arg('trip')) || 3);
    for (const [name, row] of Object.entries(result.met).sort((a, b) => b[1].trips - a[1].trips || a[1].wu - b[1].wu)) {
      console.log(`${row.trips}/${result.of}  ${String(row.wu).padStart(4)} wu  ${name}  ${result.sources[name] || ''}  ${row.spots.join(', ')}`);
    }
    if (json) writeFileSync(json, JSON.stringify(result));
    return;
  }
  const only = arg('only')?.split(',');
  const every = process.argv.includes('--all');
  const files = sourceFiles();
  const tripFile = arg('trip-from');
  const met = tripFile ? JSON.parse(readFileSync(tripFile, 'utf8')) : null;
  const watch = Number(arg('watch')) || WATCH_S;
  const rows = [];
  for (const plant of Object.values(flightPlants)) {
    const file = files[plant.name] || '';
    if (only && !only.some((o) => plant.name === o || file.includes(o))) continue;
    const sectors = plant.place ? [plant.place.sector] : plant.sectors || EARLY;
    if (!only && !every && !sectors.some((s) => EARLY.includes(s))) continue;
    let row;
    try { row = await measure(plant, file, sectors, watch); } catch (err) { row = { name: plant.name, file, staged: false, error: String(err.message) }; }
    row.met = met ? (met.met[plant.name]?.trips || 0) / met.of : null;
    row.poor = row.staged ? poorness(row) : null;
    rows.push(row);
    if (!row.staged) console.log(`--  not staged  ${row.name} ${file} ${row.error || ''}`);
    else {
      console.log(`${String(row.poor).padStart(2)}  ${row.name} ${file}: ${row.moves ? 'moves' : 'STILL'}, ${row.bodies} bodies (${row.ships} ships), answers ${row.verbs.join('/') || 'NOTHING'}, `
        + `${row.endings} endings, ${row.marks ? 'marks' : 'no mark'}, ${row.lines} lines${row.nags ? `, ${row.nags} REPEATED` : ''}${row.steersHeld ? ', STEERS A HELD BODY' : ''}${met ? `, met on ${Math.round(row.met * 100)}% of first trips` : ''}`);
    }
  }
  if (met) {
    console.log('\nWorst first: how often it is met, times how poor it is');
    for (const r of rows.filter((x) => x.staged && x.met).sort((a, b) => b.met * b.poor - a.met * a.poor).slice(0, 40)) {
      console.log(`${(r.met * r.poor).toFixed(1).padStart(5)}  ${r.name} ${r.file}`);
    }
  }
  if (json) writeFileSync(json, JSON.stringify(rows));
}

await main();
process.exit(0);
