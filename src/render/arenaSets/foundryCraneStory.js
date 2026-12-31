// The crane of the staged Foundry level, and whoever is in it. Its cab has a lamp: red, and blue for good once the
// train is out. The cab hangs above the picture, so the same lamps are let into the deck between the rails of its
// runway, where the loads come down. Its loads are white-hot and light the deck they pass over. From the second one
// on it lets them go inside its own house, so the house has a roof that slides back, and a mark painted where the
// load comes down.
//
// Only a run with the level mounts any of this, with the hall and behind the loading veil. The room says what the
// crane does (`foundry:crane*`), and the rest is read off the bodies.
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y } from '../../data/foundryHall.js';
import { FOUNDRY_BILLET, FOUNDRY_CRANE } from '../../data/foundryArenaPlan.js';
import { FOUNDRY_HOT_CRANE } from '../../data/foundryStages.js';
import { foundryGroundEventSpec } from './foundryEventLight.js';
import { BLUE, RED } from './foundryShutter.js';
import { STEEL } from './foundrySteelSheet.js';

const HOUSE_Z = FOUNDRY_CRANE.z + FOUNDRY_CRANE.stockZ;
const X = FOUNDRY_CRANE.x;
const steel = (x, y, z, w, h, d, hex, top = STEEL.flange) => [x, y, z, w, h, d, hex, 0, top, STEEL.rail];

/** The house's roof, on its own so that it can slide back. The plain hall has it fixed to the house. */
export const FOUNDRY_CRANE_ROOF_ROWS = [steel(X, 124, HOUSE_Z, 156, 8, 92, 0x39404b)];
/** The cab hangs off the side of the house that looks down the rail to the freight door, clear of the trolley. */
export const FOUNDRY_CRANE_CAB_ROWS = [
  steel(X - 98, 98, HOUSE_Z - 30, 36, 30, 44, 0x586376),
  steel(X - 98, 115, HOUSE_Z - 30, 40, 4, 48, 0x39404b, STEEL.strap),
  steel(X - 98, 100, HOUSE_Z - 53, 26, 14, 2, 0x15181a),
];
/**
 * The runway's own, as a real one has to say that it is live: a pair either side of the first load's landing and one before
 * the second's. In the deck they cover nobody and are never cut away, and from between the rails the rails do not hide them.
 */
const RUNWAY_LAMP_Z = [225, 335, 430];
const CAB_LAMP = [X - 98, 119.5, HOUSE_Z - 30, 20, 5, 20];
/** The cab's lamp first, then the runway's. */
export const FOUNDRY_CRANE_CAB_LAMP_ROWS = [
  CAB_LAMP,
  ...[-44, 44].flatMap(side => RUNWAY_LAMP_Z.map(z => [X + side, FOUNDRY_FLOOR_TOP_Y + 1.2, z, 9, 1.4, 26])),
];
const MARK = FOUNDRY_BILLET.radius * 1.3;
/** Four corners of yellow tape on the deck, outside the load that lands between them. */
export const FOUNDRY_NEAR_DROP_ROWS = [-1, 1].flatMap(x => [-1, 1].flatMap(z => {
  const at = { x: X + x * MARK, z: FOUNDRY_HOT_CRANE.nearDropZ + z * MARK };
  return [
    [at.x - x * 11, FOUNDRY_FLOOR_TOP_Y + 0.75, at.z, 28, 0.3, 6, 0xd8a01c],
    [at.x, FOUNDRY_FLOOR_TOP_Y + 0.75, at.z - z * 14, 6, 0.3, 22, 0xd8a01c],
  ];
}));

/** The lamp goes out for this long between the two. */
const TURN_S = 0.25;
const SLIDE_S = 0.5, SLIDE_WU = 90;
/** A load this near the middle of the house keeps its roof open. */
const HOUSE_REACH = 70;
/** As many as the crane ever has about at once, and one going under. */
const POOLS = FOUNDRY_CRANE.maxLoads + 1;

/** `plain` is the crane of a run without the level, drawn instead of everything in `staged`.
 *  `cargo` is the hot load the trolley takes home, and `melts` the ones that go under: foundrySet moves those. */
export function createFoundryCraneStory({ plain, staged, roof, cab, lamp, cargo, melts }) {
  const colour = new THREE.Color();
  lamp.computeBoundingSphere();
  const seat = new THREE.Matrix4();
  let cabLampShown = true;
  const pools = [];
  const hot = [];
  let warning = null;
  let freeAt = null, lit = null;
  let openAt = null, shutAt = null, slid = 0;
  let on = true, warming = false, seen = false, now = -Infinity;

  function paintLamp(next) {
    if (next === lit) return;
    lit = next;
    if (next === 'out') colour.setScalar(0.02);
    else colour.copy(next === 'red' ? RED : BLUE);
    for (let i = 0; i < lamp.count; i++) lamp.setColorAt(i, colour);
    lamp.instanceColor.needsUpdate = true;
  }
  paintLamp('red');
  plain.visible = false;

  return {
    /** The hall as it is built, null without the level. In a run picked up after the freight door has gone, the train is out. */
    set(walls) {
      on = walls != null;
      plain.visible = !on;
      for (const part of staged) part.visible = on;
      freeAt = (walls?.west_freight ?? 'open') === 'open' ? -Infinity : null;
      openAt = shutAt = null;
    },
    /** `freight:train`: the driver sees it go. */
    trainTold({ phase, t }) { if (phase === 'running' && freeAt === null) freeAt = t; },
    /** `foundry:craneWarning` for a load that will be let go in the house: the roof slides back before it falls. */
    warned(p, hallZ) {
      if (!(Math.abs(p.z - hallZ - HOUSE_Z) < 1)) return;
      // Still open for the load before it: it stays open.
      if (openAt !== null && shutAt === null) return;
      openAt = p.releaseAt - FOUNDRY_CRANE.warnS;
      shutAt = null;
    },
    bindLight(eventLight) {
      const spec = foundryGroundEventSpec('machine_warning', '', { distance: FOUNDRY_BILLET.radius + 32 });
      warning = eventLight.addDriven({ x: X, z: FOUNDRY_HOT_CRANE.nearDropZ, radius: spec.radius, colorHex: spec.colorHex, intensity: spec.intensity });
      for (let i = 0; i < POOLS; i++) pools.push(eventLight.addDriven({ x: X, z: HOUSE_Z, radius: 110, colorHex: 0xffb04a, intensity: 1.5 }));
    },
    /** The room's bodies are read once a frame: `begin`, then every load that burns through hulls. */
    begin() { hot.length = 0; },
    observe(load) { hot.push(load); },
    /** `drop` is how bright the crane's warning stands on the deck, for a load that comes down at the near end. */
    frame(drawnNow, center, drop) {
      if (Number.isFinite(drawnNow)) now = drawnNow;
      paintLamp(freeAt === null || now < freeAt ? 'red' : now < freeAt + TURN_S ? 'out' : 'blue');
      let housed = false;
      for (let i = 0; i < hot.length; i++) {
        const x = hot[i].pos.x - center.x, z = hot[i].pos.z - center.z;
        housed ||= Math.abs(x - X) < HOUSE_REACH && Math.abs(z - HOUSE_Z) < HOUSE_REACH;
        if (i >= pools.length) continue;
        pools[i].x = x;
        pools[i].z = z;
        pools[i].level = hot[i].data.craneHeld ? 0.55 : 1;
      }
      for (let i = hot.length; i < pools.length; i++) pools[i].level = 0;
      if (warning) warning.level = on ? drop : 0;
      // Open from the warning until the load has been taken out of the house, or is spent.
      if (openAt !== null && shutAt === null && !housed && now > openAt + SLIDE_S) shutAt = now;
      const u = openAt === null ? 0 : Math.min((now - openAt) / SLIDE_S, shutAt === null ? 1 : 1 - (now - shutAt) / SLIDE_S);
      const k = Math.max(0, Math.min(1, u));
      const to = SLIDE_WU * k * k * (3 - 2 * k);
      if (to === slid) return;
      slid = to;
      roof.position.z = to;
      roof.updateMatrix();
    },
    /** The cab's lamp goes with the cab when that is cut away over the pilot. The runway's stay. */
    showLamp() {
      lamp.visible = cab.visible;
      const shown = cab.userData.sightlineHidden?.[0] !== 1;
      if (shown === cabLampShown) return;
      cabLampShown = shown;
      seat.makeScale(...(shown ? CAB_LAMP.slice(3) : [0, 0, 0])).setPosition(...CAB_LAMP.slice(0, 3));
      lamp.setMatrixAt(0, seat);
      lamp.instanceMatrix.needsUpdate = true;
    },
    /** A null camera is the covered draw behind the loading veil: it takes the hot load's buffers before one is flying. */
    publish(camera) {
      if (seen || warming === !camera) return;
      warming = !camera;
      seen = !warming;
      cargo.visible = warming;
      // The level's walls come down before its run is over, and the plain crane is back in the middle of a flight.
      plain.visible = warming || !on;
    },
    cargo,
    melts,
  };
}
