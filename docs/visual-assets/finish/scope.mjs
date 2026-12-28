// Run from the repository root. One small census for all three workers.
// The entries are discovery leads, not claims of live use, visibility or quality.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const load = p => import(pathToFileURL(p));
const digest = a => createHash('sha256').update(JSON.stringify(a)).digest('hex');
const groups = {};
function group(name, values, source) {
  if (!values.length || values.some(id => typeof id !== 'string' || !id)) throw Error('Inspect ' + name + ' in ' + source);
  const ids = [...new Set(values)].sort();
  groups[name] = {source, count:ids.length, ids};
}
const lists = {
  ships:'SHIPS', weapons:'SHIPPED_WEAPONS', modules:'MODULES', bombs:'BOMB_IDS',
  factions:'FACTION_KITS', swarmPilotLooks:'SWARM_PILOT_LOOKS', enemies:'ENEMY_TYPES',
  alienFauna:'FAUNA_SPECIES', rockSubstances:'ROCK_BODIES ROCK_SUBSTANCES',
  environmentalMachinery:'ALL_KILL_MACHINES ALL_WEATHER_VOLUMES',
  sectors:'SECTORS', worldSiteManifests:'WORLD_SITE_MANIFESTS',
  survivalArenas:'SURVIVAL_ARENAS', swarmLadder:'SWARM_LADDER_ARENA_ORDER SWARM_RETIRED_ROOMS',
  swarmCourse:'SWARM_COURSE', swarmMode:'SWARM_ROSTER SWARM_BOSS_ROTATION',
  swarmBrood:'SWARM_BROOD_FAMILIES', swarmBroodLate:'SWARM_BROOD_LATE_FAMILIES',
  swarmMachine:'SWARM_MACHINE_FAMILIES', swarmDrops:'SWARM_DROP_DEFS',
  swarmDraft:'SWARM_DRAFT_OFFERS SWARM_CALLIN_CATALOG SWARM_ROOM_LEGENDARIES',
  swarmCrossover:'SWARM_CROSSOVER_CATALOG', encounters:'ENCOUNTERS', fields:'FIELD_DEFS',
  'render/stationSideEventVfx':'STATION_SIDE_EVENT_VFX_PROFILES',
  powerVerbBindings:'POWER_VERBS', vfxProfiles:'WEAPON_DRAW_VARIANTS',
  'render/vfxProfiles':'ENGINE_PROFILES', 'render/vfx/livingVfxCatalog':'MATERIAL_FLOW_RECIPES',
  'render/characters/ruckusMeshData':'RUCKUS_MESH_ASSETS',
};
for (const [file, names] of Object.entries(lists)) {
  const src = 'src/' + (file.includes('/') ? '' : 'data/') + file + '.js';
  const mod = await load(src);
  for (const name of names.split(' ')) {
    const rows = mod[name];
    const ids = Array.isArray(rows) ? rows.map(r => typeof r === 'string' ? r : r.id ?? r.waveId ?? r.enemyId) : Object.keys(rows);
    group(name,ids,src);
  }
  if (file === 'sectors') {
    for (const k of ['stations','pois','gates','fields','hazards']) {
      const ids = mod.SECTORS.flatMap(s => (s[k] || []).map((r,i) =>
        s.id + '/' + (r.id || r.placeId || r.name || r.toSectorId || k) + '#' + i));
      if (ids.length) group('SECTOR_' + k.toUpperCase(),ids,src);
    }
  }
}
const rooms = 'src/data/swarmRoomCourses.js';
for (const [room, overrides] of Object.entries((await load(rooms)).SWARM_ROOM_COURSES))
  group('OVERRIDES_' + room, Object.keys(overrides),rooms);
const seams = 'src/data/hullFractureSeams.js';
group('FRACTURE_SEAMS',Object.entries((await load(seams)).HULL_FRACTURE_SEAMS)
  .flatMap(([weight,rows]) => rows.map(row=>weight + '/' + row.id)),seams);

const posters = 'assets/ui/generated/card-posters/manifest.json';
group('CARD_ART',Object.values(read(posters).sheets).flat(),posters);
const bench = 'scripts/lib/uiBenchCatalog.mjs';
group('UI_FIXTURES',(await load(bench)).listShotIds(),bench);
const src = 'src/ui/uiRoot.js';
group('UI_MODULE_PATHS',[...fs.readFileSync(src,'utf8').matchAll(/\bpath:\s*['"](\.\/[^'"]+\.js)['"]/g)].map(m=>m[1]),src);
const seed = 'design/program/fleet/graphics-asset-review/procedural-seed.json';
const legacy = read(seed);
group('OLD_PROCEDURAL_LEADS',[...legacy.proceduralAssets,...legacy.proceduralFamilies].map(r=>r.id),seed);
const oldFauna = new Set(legacy.proceduralFamilies.filter(r=>r.id.startsWith('fauna:')).map(r=>r.id.slice(6)));
const extraFauna = groups.FAUNA_SPECIES.ids.filter(id=>!oldFauna.has(id));

// A file-level safety net for procedural graphics, shared styles and art outside the pilots.
// Deliberately avoid treating every utility module as another visible model.
for (const dir of ['src/render','src/ui','src/audio','src/presentation','src/core/flight','src/combat',
  'styles','assets/characters','assets/ui','assets/background','assets/portraits','assets/ships/motions']) {
  if (!fs.existsSync(dir)) continue;
  const files = fs.readdirSync(dir,{recursive:true}).filter(p=>/\.(?:js|glsl|css|webp|png|jpe?g|svg|ktx2|glb|avif|bin|motion\.json)$/i.test(p))
    .map(p=>p.replaceAll('\\','/'));
  if (files.length) group('FILES_' + dir,files,dir);
}
const summary = Object.entries(groups).map(([k,v])=>[k,v.count]);
const root = '.devshots/graphics-finish';
const output = root + '/scope.json';
const report = {scope:'IDs and discovery paths only. Groups overlap. This is not a content or dependency hash.',
  excluded:'Mining minigame. Ignore its private screens and board-only assets. Keep flight, thrown objects and all shared combat or world paths.',
  roster:digest(groups), extraFauna, groups};
if (process.argv[2]==='--stamp') {
  console.log(JSON.stringify({roster:report.roster}));
  process.exit(0);
}
fs.mkdirSync(root,{recursive:true});
fs.writeFileSync(output + '.' + process.pid,JSON.stringify(report,null,1) + '\n');
fs.renameSync(output + '.' + process.pid,output);
console.log(output,report.roster.slice(0,12),summary.map(([k,n])=>k+'='+n).join(' '));
console.log('Fauna absent from old fauna IDs:',extraFauna.join(', '));
