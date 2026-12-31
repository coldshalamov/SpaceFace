// The committed census is a fresh measurement. A hand edit, or a loader path that
// drifted from the script, fails this test. Screenshots are not the proof.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CENSUS_PATH = resolve(ROOT, 'src/data/modelTruthCensus.json');

const check = spawnSync(process.execPath, ['scripts/model-truth-census.mjs', '--check'], {
  cwd: ROOT,
  encoding: 'utf8',
  timeout: 30 * 60 * 1000,
});
if (check.status !== 0) {
  console.error(check.stdout);
  console.error(check.stderr);
  console.error('model-truth census does not match a fresh run');
  process.exit(1);
}

const census = JSON.parse(readFileSync(CENSUS_PATH, 'utf8'));
let failures = 0;
function fail(message) {
  failures += 1;
  console.error(message);
}

if (census.schema !== 'spaceface.modelTruthCensus.v1') fail(`schema ${census.schema}`);
if (!Array.isArray(census.rows) || census.rows.length < 20) fail('census has too few rows');

const byId = new Map(census.rows.map((row) => [row.id, row]));
const stations = census.rows.filter((row) => row.family === 'station');
if (stations.length < 7) fail(`expected the authored station families, got ${stations.length}`);
for (const station of stations) {
  const sizes = station.gameplay && station.gameplay.sizes || [];
  const radii = new Set(sizes.map((size) => size.entityRadius));
  const docks = new Set(sizes.map((size) => size.dockRadius));
  for (const radius of [26, 34, 42]) {
    if (!radii.has(radius)) fail(`${station.id} lost gameplay radius ${radius}`);
  }
  for (const dock of [60, 72, 90]) {
    if (!docks.has(dock)) fail(`${station.id} lost dock radius ${dock}`);
  }
  if (!(station.gameplay.entityRadius < station.gameplay.dockRadius)) {
    fail(`${station.id} entity.radius was collapsed onto the visual/dock size`);
  }
  const hoop = station.gameplay.colliderId === 'station_ring_hub'
    || station.gameplay.colliderId === 'helios_trade_hub';
  if (hoop && station.collider && station.collider.overTolerance !== true) {
    fail(`${station.id} still wears the hoop but the census does not show the gap`);
  }
  if (!hoop && station.collider && station.collider.overTolerance === true) {
    fail(`${station.id} skin is outside the flight-plane tolerance`);
  }
  if (station.url && station.url.includes('procedural')) fail(`${station.id} resolved a procedural station`);
}

const gate = byId.get('place_gate_jump_ring');
if (!gate) fail('gate row missing');
else {
  if (gate.collider && gate.collider.throatSealed) fail('gate throat is sealed');
  if (gate.gameplay && gate.gameplay.colliderKind !== 'proxy') fail('gate collider is not a proxy');
  if (gate.gameplay && !String(gate.gameplay.colliderId || '').includes('gate') && !String(gate.gameplay.colliderId || '').startsWith('skin')) {
    fail(`gate proxy changed shape class: ${gate.gameplay.colliderId}`);
  }
}

// Decorative changes must not silently resample flight geometry. The two
// hulls scale their original samples to the current gameplay radius.
for (const [id, reference, reach] of [['ship_mule', 18, 16.365483], ['ship_wasp', 14, 14.693985]]) {
  const hull = byId.get(id);
  if (hull?.gameplay?.entityRadius !== reference || hull?.shell?.silhouetteRadius !== reach
      || !hull?.proposedSkin?.adopted) fail(`${id} lost its flight-plane reference`);
}
for (const [id, count] of [
  ['place_gate_jump_ring', 4], ['ast_common_rock', 20], ['place_nyx_false_gate', 22],
  ['place_aftermath_aft_radiator_panel', 10], ['place_landmark_wreck_cathedral', 22],
]) {
  const row = byId.get(id);
  if (!row?.proposedSkin?.adopted || row?.proposedSkin?.primitives?.length !== count
      || row?.collider?.visibleOutline?.length !== 24 || row?.collider?.outline?.length !== 24
      || row?.collider?.overTolerance) fail(`${id} needs both a retained skin and a current visual measurement`);
}
// Keep physical reach even where the refreshed pictures add a jaw tip
// or remove a loose triangle in a far station mesh.
for (const [id, reach] of [
  ['traffic:salvor', 12.32589], ['iron_maw', 25.666816], ['ship_drifter', 15.962213],
  ['patrol_lawman', 19.603892], ['var_station_kit_reach_v01', 59.70794],
]) {
  const row = byId.get(id);
  if (!row?.proposedSkin?.adopted || row.shell.silhouetteRadius !== reach
      || row.collider.visibleOutline?.length !== 24 || !Number.isFinite(row.collider.visibleGapWu)) {
    fail(`${id} needs its original contact and a current measurement of the visible refit`);
  }
}
const signal = byId.get('place_traffic_signal');
if (signal?.shell?.silhouetteRadius !== 2.417248 || !signal.proposedSkin?.adopted
    || !signal.collider.physicalSource) fail('traffic lamps escaped the original mast clearance');

// The passenger deck openings introduce many decorative vertices around the flight plane.
// Pin the old collision sources, including the precise samples used for radar shadows.
for (const [id, count, reach] of [
  ['place_aftermath_deb_liner_hull_panel_authored_down', 9, 11.903566],
  ['place_aftermath_wreck_liner_boatbay_authored_down', 15, 33.260535],
  ['place_aftermath_wreck_liner_bow_authored_down', 15, 38.955501],
]) {
  const row = byId.get(id);
  if (row?.collider?.physicalSource?.path !== `assets/incubator/flight_structure/${id}.glb`
      || !row?.proposedSkin?.adopted || row.proposedSkin.primitives.length !== count
      || row?.shell?.silhouetteRadius !== reach || row?.collider?.overTolerance) {
    fail(`${id} changed flight structure during the liner refit`);
  }
}
const crown = byId.get('place_vesta_furnace_crown');
if (crown?.solid !== false || crown?.proposedSkin || crown?.drawOffset?.join() !== '0,0,0') {
  fail('the Vesta scan beacon must stay non-solid at the ring origin');
}

const gas = byId.get('ast_gas_cloud');
if (!gas) fail('gas cloud row missing');
else if (gas.status !== 'green' || gas.opening !== 'gas-soft') fail('gas cloud is not a soft enterable');

const hitch = byId.get('ship_kestrel');
if (!hitch) fail('Hitch row missing');
else {
  if (hitch.frozenMesh !== true) fail('Hitch is not marked frozen');
  if (!/^[a-f0-9]{64}$/.test(String(hitch.meshHash || ''))) fail('Hitch mesh hash missing');
  if (hitch.gameplay && hitch.gameplay.colliderKind !== 'capsule' && hitch.gameplay.colliderKind !== 'proxy') {
    fail('Hitch has no craft collider record');
  }
}

const redOutsideTaste = census.rows.filter((row) => row.status === 'red' && !row.tasteBudget);
if (process.env.MODEL_TRUTH_REQUIRE_CLEAN === '1' && redOutsideTaste.length) {
  fail(`${redOutsideTaste.length} red census rows remain`);
  for (const row of redOutsideTaste.slice(0, 12)) {
    console.error(`  ${row.id}: ${(row.reasons || []).join(',')}`);
  }
}

if (failures) {
  console.error(`[model-truth] ${failures} invariant failure(s)`);
  process.exit(1);
}
console.log(`[model-truth] census invariants held (${census.rows.length} rows)`);
