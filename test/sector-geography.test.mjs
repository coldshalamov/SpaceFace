// Unit test: shipped SECTORS export has fixed anchors for all stations/gates/fields/POIs.
import { SECTORS } from '../src/data/sectors.js';
import { FIELDS } from '../src/data/mining.js';
import { UNIQUE_WRECKS } from '../src/data/uniqueWrecks.js';

function hasPos(obj) {
  return obj && Number.isFinite(obj.pos?.x) && Number.isFinite(obj.pos?.z);
}
function hasCenter(obj) {
  return obj && Number.isFinite(obj.center?.x) && Number.isFinite(obj.center?.z)
    && Number.isFinite(obj.clusterRadius) && obj.clusterRadius > 0;
}

let failures = 0;
for (const sector of SECTORS) {
  if (!FIELDS[sector.tier]) { console.error(`no field row for tier ${sector.tier}: ${sector.id}`); failures++; }
  for (const st of sector.stations || []) {
    if (!hasPos(st)) { console.error(`missing station pos: ${sector.id}/${st.id}`); failures++; }
  }
  if (!Array.isArray(sector.gates) || sector.gates.length === 0) {
    console.error(`missing gates: ${sector.id}`); failures++;
  }
  for (const g of sector.gates || []) {
    if (!hasPos(g)) { console.error(`missing gate pos: ${sector.id}/${g.to}`); failures++; }
  }
  for (const f of sector.fields || []) {
    if (!hasCenter(f)) { console.error(`missing field center: ${sector.id}/${f.id}`); failures++; }
  }
  for (const p of sector.pois || []) {
    // Pair of scripts/check-sector-geography.mjs's rule: a runtime-owned POI may omit pos (its
    // owner program places the real body - see poi_helios_choir_tender) but must name its owner and
    // the unique wreck that says where it is.
    // When it carries a pos, it is checked like any other.
    if (p.runtimeOwner) {
      if (p.pos == null && !UNIQUE_WRECKS.some((w) => w.id === p.uniqueWreckId && w.sectorId === sector.id)) {
        console.error(`pos-less poi with no wreck to stand on: ${sector.id}/${p.id}`);
        failures++;
      }
      if (typeof p.runtimeOwner !== 'string' || !p.runtimeOwner.length) {
        console.error(`pos-less poi with no owner: ${sector.id}/${p.id}`);
        failures++;
      } else if (p.pos != null && !hasPos(p)) {
        console.error(`missing poi pos: ${sector.id}/${p.id}`);
        failures++;
      }
      continue;
    }
    if (!hasPos(p)) { console.error(`missing poi pos: ${sector.id}/${p.id}`); failures++; }
  }
}

if (failures) {
  console.error(`sector-geography.test: ${failures} failures`);
  process.exit(1);
}
console.log(`sector-geography.test: ok (${SECTORS.length} sectors)`);
process.exit(0);