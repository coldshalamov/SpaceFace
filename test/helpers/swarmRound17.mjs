// No Small Change. Break a heavy near the swing and cut the loaded rock into a Screen.
import { pathToFileURL } from 'node:url';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { compareHaul, flyHaul, haulResult, kindOf, packedKill } from './swarmHaulPilot.mjs';

const heavy = ['bruiser_brawler', 'field_anchor_controller'];
const screen = 'pd_screen_escort';
const spec = {
  wave: 17, play: 'tow', limit: 5400, credits: 85, rule: swarmCourseFor(17, 'helios_core').flourish,
  cargo: heavy, singleTarget: screen, target: kind => kind === screen,
  wrongPay: 'payment without a qualifying Screen kill', miss: 'no Screen broken by a heavy hull',
  finished: row => row.downed.some(k => k.cls === 'room' && k.carried),
  observe({ state, bus }, row) {
    row.heavies = 0;
    bus.on('entity:killed', e => {
      const victim = state.entities.get(e.id);
      if (e.targetHostileToPlayer && victim?.data?.runCohort === 'survival' && heavy.includes(kindOf(victim))) row.heavies++;
    });
  },
  choose({ state, foes, core, aboard, strength, free, nearest, range }) {
    if (aboard) {
      // A fixed offset to the east sent the loaded rock past the west wing.
      // Turn across the nearest Screen's path and take whichever crosses first.
      const targets = foes.filter(e => kindOf(e) === screen && strength >= e.mass);
      const target = targets[0];
      const center = target && { x: target.pos.x + target.vel.x * 0.55, z: target.pos.z + target.vel.z * 0.55 };
      const quarry = foes.find(e => kindOf(e) !== screen && range(e) < 260);
      return { target, targets, quarry, center, ready: !!target, steer: target && range(target) > 145 };
    }
    const rock = !core && !state.haulFlying && state.entityList.filter(e => e.alive && e.type === 'asteroid'
      && !e._haul && e.physicsBody?.dynamic && !e.data?.landmark && e.mass <= 100 && range(e) < 270).sort(nearest)[0];
    const wreck = state.entityList.filter(e => e.alive && e.type === 'wreck' && !e._haul
      && heavy.includes(kindOf(e)) && range(e) < 320).sort(nearest)[0];
    const heavyShip = foes.find(e => heavy.includes(kindOf(e)));
    const grab = free && rock;
    const quarry = !grab && !state.haulFlying && !wreck && heavyShip;
    const chase = rock || wreck || heavyShip;
    const offset = chase === rock || chase === wreck ? 0 : 95;
    const center = chase && { x: chase.pos.x + chase.vel.x * 0.45 + offset, z: chase.pos.z + chase.vel.z * 0.45 };
    return { grab, quarry, center };
  },
  diagnose(row) {
    if (!row.catches.length) return 'no catch';
    if (!row.loads.length) return 'no heavy wreck aboard';
    if (!row.releases.some(r => r.cargo.some(kind => heavy.includes(kind)))) return 'no loaded release';
    return row.downed.some(hit => hit.carried) ? 'packed hit did not settle' : 'no Screen fell to the released haul';
  },
};

export function largeBillsResult(row) { return haulResult(row, spec); }
export function packedScreen(row) { return packedKill(row, spec); }
export async function roundSeventeen(play = 'tow') { return flyHaul(play, spec); }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundSeventeen, spec.play);
}
