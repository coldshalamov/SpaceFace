// The Wall. Start with an exposed Wasp, add the weight of Lawmen and
// throw at the first wall ship the load can actually break.
import { pathToFileURL } from 'node:url';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { finishRaiders } from './swarmChargeFight.mjs';
import { HAUL } from '../../src/data/haul.js';
import { haulReturnPending, readHaulStamp } from '../../src/combat/haulState.js';
import { compareHaul, flyHaul, haulResult, kindOf, packedKill, watchReceipts } from './swarmHaulPilot.mjs';

const WASP = 'wasp_swarmer', LAW = 'patrol_lawman';
const heavy = kind => kind === 'bruiser_brawler' || kind === 'field_anchor_controller';
const rule = swarmCourseFor(21, 'helios_core').flourish;
const spec = {
  wave: 21, play: 'sling', limit: 9000, follow: finishRaiders, credits: 105, rule, cargo: [WASP], target: heavy,
  wrongPay: 'paid without a Wasp kill', miss: 'no heavy broken by a Wasp',
  finished: row => rule.test({ killOrder: row.downed }),
  observe({ bus, pilot }, row, time) {
    // The eight-second Reef Surge is an event inside this ordinary cohort round.
    bus.on('swarm:event', e => {
      if (e.wave === 21 && e.eventId === 'reef_surge' && e.verb === 'spend') {
        row.surge = { tick: time(), pulsed: e.pulsed, pilot: [pilot.pos.x, pilot.pos.z].map(Math.round) };
      }
    });
  },
  choose({ state, row, time, range, nearest, foes, core, aboard, strength, free }) {
    // A Wasp can itself be the core. Its impact earns the bonus without a passenger.
    const armed = aboard || kindOf(core) === WASP;
    const wall = armed ? foes.filter(e => heavy(kindOf(e)) && strength >= e.mass) : [];
    const target = wall.find(e => !e.data.swarmAffix) ?? wall[0];
    if (target) row.ready ??= { tick: time(), strength, need: target.mass };
    const grab = free && (state.entityList.filter(e => e.alive && e.type === 'asteroid' && !e._haul
      && e.physicsBody?.dynamic && !e.data?.landmark && e.mass <= 100 && range(e) < 260)
      .sort((a, b) => Number(b.mass >= HAUL.coreStrengthMax) - Number(a.mass >= HAUL.coreStrengthMax) || nearest(a, b))[0]
      ?? foes.find(e => kindOf(e) === WASP && range(e) < 260));
    const want = armed ? LAW : WASP;
    const wreck = !target && core && state.entityList.filter(e => e.alive && e.type === 'wreck' && !e._haul
      && (kindOf(e) === want || (armed && kindOf(e) === WASP)) && range(e) < 320
      && state.tick - readHaulStamp(e).tick >= HAUL.looseAgeTicks && !haulReturnPending(state, e)).sort(nearest)[0];
    // Move toward scrap while defending against the patrol. Waiting for
    // the catch previously left the gun silent for nearly thirteen seconds.
    const quarry = !grab && !state.haulFlying && (foes.find(e => e !== core && kindOf(e) === want)
      ?? foes.find(e => e !== core && (kindOf(e) === LAW || kindOf(e) === WASP)));
    const chase = target || grab || wreck || quarry;
    const center = chase && { x: chase.pos.x + chase.vel.x * 0.45 + (chase === quarry ? HAUL.swingLength : 0),
      z: chase.pos.z + chase.vel.z * 0.45 };
    return { grab, quarry, target, targets: wall, center, ready: !!target, steer: !!chase && range(chase) > 145 };
  },
  diagnose(row) {
    if (!row.catches.length) return 'no catch';
    if (!row.ready) return 'no Wasp load strong enough';
    if (!row.releases.some(r => r.cargo.includes(WASP))) return 'no Wasp wreck released';
    return row.downed.some(hit => hit.carried) ? 'packed hit did not settle' : 'released Wasp broke no heavy';
  },
};

export function waspWallResult(row) { return haulResult(row, spec); }
export function packedWasp(row) { return packedKill(row, spec); }
export function watchWallReceipts(h, row) { watchReceipts(h, row, spec); }
export async function roundTwentyOne(play = 'sling') { return flyHaul(play, spec); }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundTwentyOne, spec.play);
}
