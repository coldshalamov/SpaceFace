// The scenes that stand in one spot by themselves keep clear of each other, of the docks, and of the finds.
// Empty ground between two of them is what makes one worth finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTORS } from '../src/data/sectors.js';
import { sectorGlobalOrigin, sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { SECTOR_ZONES } from '../src/data/sectorZones.js';
import { planetSitesForSector } from '../src/data/planets.js';
import { placedFinds } from '../src/systems/sceneGround.js';
import '../src/runtime/flightPlants.js';
import { PL14_TUNING } from '../src/systems/plants/pl14DoNotTilt.js';
import { PL17_TUNING } from '../src/systems/plants/pl17OldRacer.js';
import { PL20_MARKS } from '../src/systems/plants/pl20JC.js';
import { PL24_TUNING } from '../src/systems/plants/pl24LeakingContainer.js';
import { PL28_TUNING } from '../src/systems/plants/pl28CoolantSnowball.js';
import { PL37_TUNING } from '../src/systems/plants/pl37SlippingLoad.js';
import { PL39_TUNING } from '../src/systems/plants/pl39HoldThis.js';
import { PL43_TUNING } from '../src/systems/plants/pl43JunoHeavyLoad.js';
import { PL47_TUNING } from '../src/systems/plants/pl47HotContainer.js';

const IN_SIGHT = 900;
const spots = {
  pl14: PL14_TUNING.homePos, pl17: PL17_TUNING.laneStart, 'pl17 end': PL17_TUNING.laneEnd,
  pl20: PL20_MARKS.sector_ceres_belt, pl24: PL24_TUNING.spawnPos, pl28: PL28_TUNING.anchor, pl37: PL37_TUNING.anchor,
  pl39: PL39_TUNING.anchor, pl43: PL43_TUNING.anchor, pl47: PL47_TUNING.anchor,
};
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('nine scenes that owe nothing to a dock lie out of sight of each other, the finds, and every dock', () => {
  const others = [...Object.entries(spots), ...placedFinds().map((p) => [p.plId, p])];
  assert.ok(placedFinds().length >= 11, 'the finds are on the list');
  for (const [name, at] of Object.entries(spots)) {
    const sector = SECTORS.find((s) => s.id === sectorMembershipAtGlobal(at));
    const origin = sectorGlobalOrigin(sector.id);
    assert.ok(far(at, origin) < sector.worldRadius, `${name} is inside ${sector.id}`);
    for (const [other, there] of others) {
      if (other.slice(0, 4) !== name.slice(0, 4)) assert.ok(far(at, there) >= IN_SIGHT, `${name} and ${other} are ${Math.round(far(at, there))} wu apart`);
    }
    assert.ok(sector.stations.length > 0);
    for (const dock of sector.stations) {
      const pos = { x: origin.x + dock.pos.x, z: origin.z + dock.pos.z };
      assert.ok(far(at, pos) >= IN_SIGHT, `${name} is ${Math.round(far(at, pos))} wu from ${dock.id}`);
    }
  }
});

test('none of them, and no find, lies in the pull of a planet', () => {
  for (const [name, at] of [...Object.entries(spots), ...placedFinds().map((p) => [p.plId, p])]) {
    const sector = sectorMembershipAtGlobal(at), origin = sectorGlobalOrigin(sector);
    for (const site of planetSitesForSector(sector)) {
      const { center } = SECTOR_ZONES[sector].find((zone) => zone.id === site.zoneId);
      const out = far(at, { x: origin.x + center.x, z: origin.z + center.z });
      assert.ok(out > site.field.radius + 400, `${name} is ${Math.round(out)} wu from ${site.name}, whose pull reaches ${site.field.radius}`);
    }
  }
});
