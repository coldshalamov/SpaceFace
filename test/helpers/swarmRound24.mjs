// Everything Must Go. The same stock Hornet fights for ninety seconds.
// One pass also flies across two different tills while holding the gun on the nearest threat.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { foundryHallRoute } from '../../src/data/foundryHall.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { SWARM_FLOOR_ARM_REQUEST, nearestSwarmFloorPad, swarmFloorPadCanBuy, swarmFloorPadQuote } from '../../src/data/swarmFloor.js';
import { SWARM_EMG_PRICE_FACTOR, SWARM_EMG_SECONDS } from '../../src/data/swarmTwists.js';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { compareHaul } from './swarmHaulPilot.mjs';

const wave = 24, seed = 73311, hullId = 'ship_hornet', arenaId = 'helios_core';
const rule = swarmCourseFor(wave, arenaId).flourish;
const paid = b => b.padId != null && b.price > 0 && b.atS >= 0 && b.atS < SWARM_EMG_SECONDS;
const stops = row => new Set(row.bought.filter(paid).map(b => b.padId));

export function saleResult(row) {
  const { clear, clearPay, bonuses } = row;
  if (!row.alive || row.phase !== 'cleanup') return 'round not cleared';
  if (clear?.wave !== wave || clear.runWave !== wave || clear.completionKind !== 'duration'
    || clear.starved !== false || !(clear.admitted > 0)) return 'missing ordinary timed clear';
  if (row.saleSeconds !== SWARM_EMG_SECONDS || clear.durationTicks !== SWARM_EMG_SECONDS * 60) return 'missing sale clock';
  if (stops(row).size !== row.saleStops) return 'paid pads disagree with the ledger';
  if (!rule.test({ module: { saleStops: row.saleStops } })) return bonuses.length
    ? 'paid without two stops' : 'fewer than two paid pads';
  // On the clock, the clear purse already includes the share of ships the pilot sank.
  const expected = Math.round(clearPay / 10), [award] = bonuses;
  return row.credited > 0 && expected > 0 && bonuses.length === 1 && award.wave === wave && award.line === rule.line
    && award.credits === expected ? null : 'missing or incorrect payment';
}

export function watchSaleReceipts({ state, bus }) {
  // openingFlight returns after waveStarted and the floor's initial repricing.
  const chip = state.render?.swarmTwistChip;
  const sale = chip?.kind === 'sale' && chip.wave === wave && Number.isFinite(chip.endsAtSimTime);
  const row = { wave, seed, hullId, shots: 0, kills: 0, saleSeconds: sale ? chip.totalS : null,
    bought: [], refused: [], bonuses: [], hunts: [], peakCredits: 0 };
  let discounted = sale;
  bus.on('swarm:floorRepriced', e => { discounted = e.factor === SWARM_EMG_PRICE_FACTOR; });
  bus.on('swarm:floorPadBought', ({ padId, kind, price }) => {
    if (sale && discounted && state.simTime < chip.endsAtSimTime) {
      row.bought.push({ padId, kind, price, atS: state.simTime - (chip.endsAtSimTime - chip.totalS) });
    }
  });
  bus.on('swarm:floorPadRefused', ({ padId, reason }) => row.refused.push({ padId, reason }));
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId) row.shots++; });
  bus.on('run:awarded', e => {
    if (e.reason === 'kill') row.kills++;
    if (e.reason === 'wave_cleared' && e.wave === wave) row.clearPay = e.credits;
    if (e.reason === 'swarm:flourish') row.bonuses.push({ wave: e.wave, line: e.causePhrase, credits: e.credits });
  });
  bus.on('swarm:roundFacts', e => {
    if (e.wave !== wave || e.arenaId !== arenaId) return;
    row.saleStops = e.facts.module?.saleStops ?? 0;
    row.credited = e.facts.creditedKills;
  });
  bus.on('run:waveCleared', e => { if (e.wave === wave) row.clear = { ...e }; });
  return row;
}

// The same nearest quote and arm request as doFlightInteract. Contact still has to happen.
export function armSalePad({ state, bus }, pad) {
  if (!pad || nearestSwarmFloorPad(state) !== pad) return false;
  bus.emit(SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote(pad));
  return true;
}

function steer({ pilot, hold, up }, point) {
  const x = point.x - pilot.pos.x, z = point.z - pilot.pos.z;
  const angle = Math.atan2(z, x) - pilot.rot;
  const error = Math.atan2(Math.sin(angle), Math.cos(angle));
  const brake = Math.hypot(x, z) < 10 + Math.hypot(pilot.vel.x, pilot.vel.z) * 0.25;
  (error < -0.2 ? hold : up)('KeyA');
  (error > 0.2 ? hold : up)('KeyD');
  (brake ? hold : up)('KeyX');
  (!brake && Math.abs(error) < 0.6 ? hold : up)('KeyW');
}

export async function roundTwentyFour(play = 'buy') {
  assert.ok(play === 'gun' || play === 'buy');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, aimAt, send, step } = h;
  try {
    const row = watchSaleReceipts(h), start = state.tick, hall = activeFoundryHall(state), waypoint = {};
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const nearest = (a, b) => range(a) - range(b);
    const tried = new Set();
    let flank = passAcross(h), hunt, firing = false;
    h.tap('KeyD');
    for (let i = 0; i < (SWARM_EMG_SECONDS + 10) * 60 && pilot.alive && state.run.phase === 'active'; i++) {
      const foe = state.entityList.filter(e => e.alive && e.type === 'ship'
        && e.data?.runCohort === 'survival' && !e.data.letGo).sort(nearest)[0];
      const credits = state.run.credits;
      row.peakCredits = Math.max(row.peakCredits, credits);
      if (hunt && (!swarmFloorPadQuote(hunt.pad) || stops(row).has(hunt.padId)
        || row.refused.some(b => b.padId === hunt.padId) || i - hunt.tick >= 900)) {
        for (const key of ['KeyW', 'KeyA', 'KeyD', 'KeyX']) h.up(key);
        flank = passAcross(h);
        hunt = null;
      }
      if (play === 'buy' && !hunt && i % 10 === 0 && stops(row).size < 2 && state.render?.swarmTwistChip?.kind === 'sale') {
        const pad = state.entityList.filter(e => {
          const offer = e.data?.swarmFloorPad;
          return offer && !tried.has(offer.padId) && offer.price > 0 && offer.price <= credits
            && (offer.kind !== 'repair' || pilot.hull < pilot.hullMax)
            && swarmFloorPadCanBuy(state.run, offer) && swarmFloorPadQuote(e);
        }).sort(nearest)[0];
        if (pad) {
          const { padId, price } = pad.data.swarmFloorPad;
          tried.add(padId);
          const record = { padId, tick: i, price, credits, closest: Math.round(range(pad)), arms: 0 };
          row.hunts.push(record);
          hunt = { pad, padId, tick: i, record };
        }
      }
      if (hunt) {
        const { pad, record } = hunt;
        record.closest = Math.min(record.closest, Math.round(range(pad)));
        if (i % 5 === 0) steer(h, foundryHallRoute(hall, pilot.pos.x, pilot.pos.z, pad.pos.x, pad.pos.z, waypoint)
          ? waypoint : pad.pos);
        if (i % 15 === 0 && armSalePad(h, pad)) record.arms++;
      } else if (foe && i % 6 === 0) flank(foe, i % 360 < 180 ? 1 : -1);
      const aim = foe && aimAt(gunLead(h, foe));
      if (firing !== !!foe) {
        firing = !!foe;
        send({ type: firing ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim || aimAt(pilot.pos) });
      }
      step();
    }
    Object.assign(row, { play, ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits, stops: stops(row).size });
    row.missed = saleResult(row);
    row.earned = row.missed === null;
    const summary = ['R24 ' + play, row.phase, row.kills + ' kills', row.peakCredits + ' peak Scrap',
      row.stops + ' paid stops', row.missed ?? rule.line + ' +' + row.bonuses[0].credits + ' Scrap'].join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundTwentyFour, 'buy');
}
