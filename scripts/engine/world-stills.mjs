#!/usr/bin/env node
// WORLD STILLS (render-side behaviour lock). Renders the real renderer over fixed simulation states
// and compares PNGs + draw lists, so a render-port change can be judged without playing the game.
//
//   node scripts/engine/world-stills.mjs programs [--bake] [--coverage] [--sources=path.jsonl] [--out=dir]
//        (no flags: both openings as coverage examples; --bake: refresh the collection from recipes headlessly)
//   node scripts/engine/world-stills.mjs record [--only=id,id]
//   node scripts/engine/world-stills.mjs check  [--only=id,id] [--threshold=N]
//   node scripts/engine/world-stills.mjs show   <id> [--resolution=720|900|1080|native]
//   node scripts/engine/world-stills.mjs show motion-blood --resolution=720   (opt-in nine-panel Foundry battle)
//   node scripts/engine/world-stills.mjs show --only=shop-open,shop-warning,shop-strike --resolution=720
//        Defaults to a 1080p plate in .devshots/world-stills/<id>.png. Use 900 for the laptop game view.
//   node scripts/engine/world-stills.mjs show <id|all> --compare=<flagsA>,<flagsB>   (same tick under two settings: A | B | difference)
//        e.g. --compare=SF_FLAG=0,SF_FLAG=1   (join several with +; bare NAME means NAME=1)
//        --mean-tolerance=N compares submitted graph frames in 8-bit RGB on the selected stills.
//   node scripts/engine/world-stills.mjs time [--only=id,id] [--resolution=720,900,1080]
//        (fh2-perf-frame-bench: 240 frozen presented frames per still at the Balanced preset,
//         1920x1080 viewport unless WS_VIEWPORT says otherwise; p50/p95 prepare+draw ms, draw
//         calls, opaque program switches, scene objects, matrixWorld updates, heap/frame;
//         JSON to .devshots/world-stills/time-bench.json, one TIME line per still)
//   node scripts/engine/world-stills.mjs gpu [<id>] [--hide=particles|actors|deck|atmosphere]
//        (Balanced at 1920x1080; WS_RESOLUTION=720, 900 or 1080 restricts the default two rows per still)
//        (per-pass and same-frame total GPU p50/p95 in .devshots/world-stills/gpu-bench.json)
//   node scripts/engine/world-stills.mjs scan   <replay> --step=100   (facts per tick, no render; mawJaw = open|closed|null)
//   node scripts/engine/world-stills.mjs show foundry-r12-t300 --follow=toy:foundry_start_ingots_5
//   node scripts/engine/world-stills.mjs show <id> --follow=boss   (frame the live capital boss's mouth, not the player)
//   node scripts/engine/world-stills.mjs show <id> --follow=boss --maw=open   (look-dev: hold the Iron Maw's jaw open)
//
// USAGE NOTES. Loads only the real renderer (scripts/engine/world-stills/host.html) over a replayed simulation state; no
// title, menus or loading screens. Pixels are pinned to this machine's GPU (headless Chromium, ANGLE/D3D11), so record and
// check on the same machine, close together. Flags: --delta, --threshold (% of pixels).
// Env: WS_NORENDER=1 (population digest only), WS_VERBOSE=1 (facts + scene diagnostics), WS_SOFTWARE=1 (SwiftShader),
// WS_SETTLE_CAP_MS=N (longer load cap for slow graphics), WS_REPORT=<file> (record/check results as JSON;
// scripts/ci/drawing-proof.mjs judges a drawing change from it on GitHub).
// A FAIL line with "SIM MOVED" means the simulation changed under the still (re-record); a machine busy with other work can
// leave a scene unfinished at the load cap, in which case the still is retried once. Expected PNGs live in
// design/program/engine/stills/ (kept untracked); diffs and actuals go to .devshots/world-stills/diff/.
// One warm browser serves a whole run (STRUCT-PICTURES-IN-SECONDS): a fresh page per still, serial
// always -- --jobs=N is accepted but ignored, because the laptop crashes under parallel boots.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { startBenchServer } from '../lib/benchServer.mjs';
import { loadPlaywright } from '../lib/load-playwright.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MANIFEST = join(ROOT, 'design', 'program', 'engine', 'replays', 'manifest.json');
const WORK = join(ROOT, '.devshots', 'world-stills');
const [, , command, ...rest] = process.argv;
const argv = Object.fromEntries(rest.filter((a) => a.startsWith('--')).map((a) => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return [m[1], m[2] ?? true]; }));
const evidence = command === 'show' && argv.evidence === true && !argv.compare;

// replay = behaviour-lock manifest id; ticks are lock checkpoint ticks (multiples of 100), so each still's simulation
// state can be checked against design/program/engine/replays/<replay>.expected.json.
export const STILLS = [
  { id: 'foundry-r12-t300', replay: 'swarm-r12-tape', tick: 300, covers: 'Foundry round 12, crowded fight (early)' },
  { id: 'foundry-r12-t700', replay: 'swarm-r12-tape', tick: 700, covers: 'Foundry round 12, crowded fight (late)' },
  { id: 'foundry-r1-t100', replay: 'swarm-r1', tick: 100, covers: 'Foundry round 1 opening' },
  { id: 'foundry-r1-t900', replay: 'swarm-r1', tick: 900, covers: 'Foundry round 1 fight' },
  { id: 'boss-iron-maw-t800', replay: 'boss-iron_maw', tick: 800, covers: 'Swarm boss, Iron Maw round' },
  { id: 'adv-helios-station-t500', replay: 'adv-sector-traffic', tick: 500, covers: 'Adventure flight beside Helios with the ringed planet in view', look: { stationOffset: { id: 'station_helios', x: -145, z: -25 } } },
  { id: 'adv-helios-traffic', replay: 'adv-sector-traffic', tick: 75, covers: 'Helios arrivals and departures across the opening apron' },
  { id: 'adv-helios-traffic-t800', replay: 'adv-sector-traffic', tick: 800, covers: 'Adventure open-space traffic' },
  // Verb stills (scripts/engine/world-stills/stages.mjs): the same replays with the moment a verb leaves behind staged
  // over them, so a look job can name a frame. Stage events fire inside capture(), after settle (host.mjs).
  { id: 'verb-slowtime-foundry', replay: 'swarm-r12-tape', tick: 700, stage: 'slowtime', covers: 'Slow time: aiming, one box over three bodies, Tab target set, grey-out at full depth' },
  { id: 'verb-tumble-foundry', replay: 'swarm-r12-tape', tick: 700, stage: 'tumble', covers: 'The nearest enemy hull tumbling end over end' },
  { id: 'verb-gunhit-foundry', replay: 'swarm-r12-tape', tick: 700, stage: 'gunhit', covers: 'An ordinary gun hit: the struck hull holds, its flank lights and sparks leave on the reflection' },
  { id: 'verb-herobeat-foundry', replay: 'swarm-r12-tape', tick: 700, stage: 'herobeat', covers: 'A thrown-heavy kill: collision consequence and hero beat at the nearest hull' },
  { id: 'callin-bomb-foundry', replay: 'swarm-r12-tape', tick: 700, stage: 'callin-bomb', covers: 'Smart Bomb: the fire at the hull and the front crossing the room' },
  { id: 'callin-lance-paint-foundry', replay: 'swarm-r12-tape', tick: 700, stage: 'callin-lance-paint', covers: 'Orbital Lance painted: the blades closing on the strike' },
  { id: 'callin-lance-foundry', replay: 'swarm-r12-tape', tick: 700, stage: 'callin-lance', covers: 'Orbital Lance landing' },
  { id: 'verb-shatter-foundry', replay: 'swarm-r12-tape', tick: 700, stage: 'shatter', covers: 'A crystal body shattering into its burst' },
  // Wreck pile-up (fh2-engine-sim-49b): two hulls crushed together shedding a 60-chip spray under
  // the live aftermath systems — the capped impact fan-out still has to read as a spray, not a gap.
  { id: 'ship-halves', replay: 'swarm-r1', hull: {}, tick: 1, stage: 'ship-halves', covers: 'Dart, Rig, Lode and Rig Hook just parted by a thrown rock: bow, stern and white cuts' },
  { id: 'ship-halves-late', replay: 'swarm-r1', hull: {}, tick: 1, stage: 'ship-halves-late', covers: 'The same halves a second and a half on, cuts cooling' },
  { id: 'wreck-pileup-foundry', replay: 'swarm-r12-tape', tick: 700, stage: 'wreck-pileup', covers: '60-chip wreck pile-up: two crushed hulls and a spray of tear-off chips ahead of the pilot' },
  { id: 'haul-swing-foundry', replay: 'swarm-r1', tick: 100, stage: 'haul-swing', covers: 'The haul in mid swing at 15 pictures a second: a rock on the Rope with three broken Wasps jammed on it, its trail behind it, and a live Wasp to compare' },
  { id: 'verb-hull-accretion-foundry', replay: 'swarm-r1', tick: 100, stage: 'hull-accretion', covers: 'Hull Accretion: gathered rubble stuck on the pilot nose, riding the hull as rigid mass' },
  { id: 'verb-bolts-r12', replay: 'boss-iron_maw', tick: 800, stage: 'bolts', covers: 'A bolt storm: 400 player bolts and 60 enemy bolts on screen' },
  // Rank bolt strip (fh2-feel-swarm-curve-08): the same bolt storm at 0, 3 and 12 total held
  // ranks, plus one staged bounce flash ahead of the pilot — player bolts fatten +10% a rank
  // (cap +60%), hostile bolts stay authored width, and the muzzle/bounce scales read in game.
  { id: 'verb-bolts-rank0', replay: 'boss-iron_maw', tick: 800, stage: 'bolts-rank0', covers: 'Bolt strip at 0 total ranks: authored player bolt width, one bounce flash' },
  { id: 'verb-bolts-rank3', replay: 'boss-iron_maw', tick: 800, stage: 'bolts-rank3', covers: 'Bolt strip at 3 total ranks: player bolts 30% wider, one bounce flash' },
  { id: 'verb-bolts-rank12', replay: 'boss-iron_maw', tick: 800, stage: 'bolts-rank12', covers: 'Bolt strip at 12 total ranks: player bolts 60% wider (cap), one bounce flash' },
  // God-rank ship strip (fh2-feel-swarm-curve-25): the player ship close in the round-1
  // opening frame at 0, 6 and 12 total held ranks — barrel-fin heat none/half/white-orange,
  // running lights x1/x1.5/x2 (the trail cap scales live too; a held still cannot fly it).
  { id: 'godship-rank0', replay: 'swarm-r1', tick: 100, stage: 'godship-rank0', covers: 'Player ship at 0 total ranks: cold barrels, running lights x1' },
  { id: 'godship-rank6', replay: 'swarm-r1', tick: 100, stage: 'godship-rank6', covers: 'Player ship at 6 total ranks: barrel heat halfway, running lights x1.5' },
  { id: 'godship-rank12', replay: 'swarm-r1', tick: 100, stage: 'godship-rank12', covers: 'Player ship at 12 total ranks (god): white-orange barrels, running lights x2' },
  // Ships against the Foundry deck: the pilot and a Wasp, a Reaver and a Bruiser, from the fight camera and in the chase view.
  { id: 'trick-hitch', replay: 'swarm-r1', hull: { hullId: 'ship_kestrel', loadout: [] }, tick: 1, stage: 'ship-trick', covers: 'Hitch catch: gear teeth cut on the swing ahead of the ship' },
  { id: 'trick-shiv', replay: 'swarm-r1', hull: { hullId: 'ship_wasp', loadout: [] }, tick: 1, stage: 'ship-trick', covers: 'Shiv burn: the ruled rail down the locked course' },
  { id: 'trick-hornet', replay: 'swarm-r1', hull: { hullId: 'ship_hornet', loadout: [] }, tick: 1, stage: 'ship-trick', covers: 'Hornet let-go: hazard chevrons left where it stood' },
  { id: 'trick-mule', replay: 'swarm-r1', hull: { hullId: 'ship_mule', loadout: [] }, tick: 1, stage: 'ship-trick', covers: 'Mule bowl: plates sheared off the bow with the thrown ship' },
  { id: 'trick-hawser', replay: 'swarm-r1', hull: { hullId: 'ship_hawser', loadout: [] }, tick: 1, stage: 'ship-trick', covers: 'Hawser trawl: barbs on the ships the line has picked up' },
  { id: 'trick-ironback', replay: 'swarm-r1', hull: { hullId: 'ship_ironback', loadout: [] }, tick: 1, stage: 'ship-trick', covers: 'Ironback anchor: four flukes bitten in round the hull' },
  { id: 'trick-atlas', replay: 'swarm-r1', hull: { hullId: 'ship_atlas', loadout: [] }, tick: 1, stage: 'ship-trick', covers: 'Atlas broadside: the fan blown out behind the guns' },
  { id: 'trick-ranger', replay: 'swarm-r1', hull: { hullId: 'ship_ranger', loadout: [] }, tick: 1, stage: 'ship-trick', covers: 'Ranger mark: cut corners on the ship it points at' },
  // Movement, tiled nine pictures to a sheet, in both views (scripts/engine/world-stills/motionStages.mjs).
  ...[['column-topple', 'A bombed column comes down on the ships behind it'],
    ['red-barrels', 'One shot sets off a red barrel, its sister, and the ships beside them', [{ slotIndex: 0, defId: 'wpn_autocannon_m' }]],
    ['strafe', 'Full speed, then a hard strafe each way: side jets and lean'],
    ['brake', 'Full speed, then the brake: the pair of jets in the nose'],
    ['tow', 'The Rope catches a boulder at speed: the snatch, the buck, the tow'],
    ['swing', 'A Bruiser on the Rope, thrust held across the line: the pair spin up'],
    ['minigun', 'The Minigun from cold: wind-up, then the stream', [{ slotIndex: 0, defId: 'wpn_bank_stream_m' }]],
    ['missiles', 'The missile rack into three hulls: casing, flame, hit', [{ slotIndex: 0, defId: 'wpn_missile_rack_m' }]]].flatMap(([stage, covers, loadout]) =>
    ['', '-chase'].map((view) => ({ id: `motion-${stage}${view}`, replay: 'swarm-r1', hull: loadout ? { hullId: 'ship_hornet', loadout } : {}, tick: 60, stage,
      ...(view ? { look: { steeringView: 'racing' } } : {}), covers }))),
  // In open space, from the flight camera: what boost, and what a heavy ship at full boost, does to the picture.
  ...[['kick', 'D and Shift at cruise: the blast out of the side jets, then behind the ship'],
    ['kick-dry', 'The same press on the last of the tank'],
    ['kick-back', 'S and Shift at cruise: the blast out of the nose'],
    ['ram-row', 'An Atlas at full boost through three raiders in a row']].map(([stage, covers]) =>
    ({ id: `motion-${stage}`, replay: 'adv-sector-traffic', hull: {}, tick: 60, stage, covers })),
  { id: 'motion-to-chase', replay: 'swarm-r1', hull: {}, tick: 60, stage: 'to-chase', covers: 'The view key in mid flight: overhead to chase' },
  { id: 'motion-to-overhead', replay: 'swarm-r1', hull: {}, tick: 60, stage: 'to-overhead', look: { steeringView: 'racing' }, covers: 'The view key in mid flight: chase to overhead' },
  { id: 'ships-read-hornet', replay: 'swarm-r1', hull: {}, tick: 1, stage: 'ship-lineup', covers: 'Hornet, Wasp, Reaver and Bruiser at fight distance' },
  { id: 'enemy-tells', replay: 'swarm-r1', hull: {}, tick: 1, stage: 'enemy-tells', covers: 'Ten kinds of enemy, each two thirds through its own wind-up' },
  { id: 'wasp-guns', replay: 'swarm-r1', hull: {}, tick: 1, stage: 'wasp-guns', covers: 'Twelve Wasps firing in mid turn: side jets and gun light, no pods' },
  { id: 'ships-read-hornet-chase', replay: 'swarm-r1', hull: {}, tick: 1, stage: 'ship-lineup', look: { steeringView: 'racing' }, covers: 'The same line-up in the chase view' },
  { id: 'ships-read-hitch', replay: 'swarm-r1', hull: { hullId: 'ship_kestrel', loadout: [{ slotIndex: 0, defId: 'wpn_pulse_laser_s' }] }, tick: 1, stage: 'ship-lineup', covers: 'Hitch, Wasp, Reaver and Bruiser at fight distance' },
  { id: 'ships-read-hitch-chase', replay: 'swarm-r1', hull: { hullId: 'ship_kestrel', loadout: [{ slotIndex: 0, defId: 'wpn_pulse_laser_s' }] }, tick: 1, stage: 'ship-lineup', look: { steeringView: 'racing' }, covers: 'The Hitch line-up in the chase view' },
  // Place stills (fh2-look-world-place-stills): every place at play zoom, so each look job shoots a named stage.
  // `look.follow` is a host camera flag: 'boss' | 'station' (nearest station entity) | 'scene:<object name>'.
  { id: 'foundry-r1-t000', replay: 'swarm-r1', tick: 1, covers: 'Foundry round 1 reveal frame (start pocket)' },
  { id: 'foundry-wall-t100', replay: 'swarm-r1', tick: 100, covers: 'Foundry gatehouse wall tag, camera centred on the tag', look: { follow: 'scene:Foundry wall tag' } },
  { id: 'foundry-between-rounds', replay: 'swarm-chain', tick: 1200, covers: 'Foundry tally board on the gatehouse roof, camera centred on the board (round 1, lamps lit)', look: { follow: "scene:Kiln's tally board" } },
  // fh2-x-foundry-art-2: the far works band on the top wall's cap (`pilotAt.hall` poses the pilot hall-local; `press` seats
  // the start press's clock on its warning or its stroke, look-dev only).
  { id: 'foundry-top-wall', replay: 'swarm-r1', tick: 300, covers: 'Foundry top wall at the ordinary flight camera, pilot hovering 30 WU under it: the far works band rising from the cap at the top of the frame', look: { pilotAt: { hall: { x: 300, z: 1970 } } } },
  { id: 'foundry-top-wall-run', replay: 'swarm-r1', tick: 300, covers: 'Foundry top wall as a pilot running at it meets it: frame on the cap edge, the round-1 far works skyline (cranes, twin stacks) over its stack glow', look: { follow: 'scene:Foundry far works' } },
  { id: 'foundry-top-wall-r12', replay: 'swarm-r12-tape', tick: 300, covers: 'Foundry top wall in round 12 (ladle-crane tint) at the ordinary flight camera, pilot hovering 30 WU under it: the far works skyline over the hot stack glow', look: { pilotAt: { hall: { x: 300, z: 1970 } } } },
  { id: 'foundry-cold-beds', replay: 'swarm-r1', tick: 300, covers: 'Foundry press beds at rest at the ordinary flight camera: two static presses and the crusher bed, cold steel under their slats', look: { pilotAt: { hall: { x: 480, z: -60 } } } },
  { id: 'foundry-start-press-warning', replay: 'swarm-r1', tick: 300, covers: 'Foundry start press three quarters into its warning: its bed heating red through the slats, the static beds cold', look: { pilotAt: { hall: { x: -60, z: 380 } }, press: 'warning' } },
  { id: 'foundry-start-press-fire', replay: 'swarm-r1', tick: 300, covers: 'Foundry start press on its stroke: the toothed ram down in the white-hot bed', look: { pilotAt: { hall: { x: -60, z: 380 } }, press: 'fire' } },
  { id: 'foundry-press-shop', replay: 'swarm-r1', tick: 1200, covers: 'A full Foundry press shop from above: four toothed rams over slatted beds, chevrons and KEEP CLEAR at each throat, four sodium pools', look: { pilotAt: { hall: { x: -2225, z: -1060 } } } },
  // The Night Shift target (.devshots/fleet/dir-1222/foundry-look): the two approved paintings' cameras, and the wheel on its own.
  { id: 'foundry-night-throw', replay: 'swarm-r1', tick: 300, covers: 'Foundry throw ground at the ordinary flight camera: the Escapement at the left edge, the crossed scrap panel upper right, the hearth grate below', look: { pilotAt: { hall: { x: -40, z: 100 } } } },
  { id: 'foundry-night-open', replay: 'swarm-r1', tick: 300, covers: 'Foundry start court at the ordinary flight camera: open deck under the gate arrow, the start press above', look: { pilotAt: { hall: { x: -45, z: 270 } } } },
  { id: 'foundry-night-wheel', replay: 'swarm-r1', tick: 300, covers: 'Foundry Escapement wheel at the ordinary flight camera, pilot just clear of its teeth', look: { pilotAt: { hall: { x: 245, z: 100 } } } },
  ...[['lit', 'lit and waiting beside a Wasp pack'], ['spin', 'with the pilot wound up on it: the ring, the arrow, light up the Rope'], ['shot', 'and the pilot fired through the pack']]
    .map(([id, what]) => ({ id: `foundry-launch-${id}`, replay: 'swarm-r1', tick: 300, stage: `launch-${id}`, covers: `The launch totem ${what}` })),
  { id: 'boss-arena-iron-maw-entry', replay: 'boss-iron_maw', tick: 700, covers: 'Iron Maw boss live in the hall, boss mouth lower-centre (tick 700)', look: { follow: 'boss' } },
  { id: 'helios-arrival', place: 'sector_helios_prime', tick: 90, look: { pilotAt: { x: 1400, z: -520 }, follow: 'station', arrival: true }, covers: 'The arrival look Adventure opens on: the whole Helios station from 390 back, before the camera settles on the pilot' },
  { id: 'helios-opening', place: 'sector_helios_prime', tick: 90, look: { pilotAt: { x: 1400, z: -520 } }, covers: 'The first flying frame of Adventure: the pilot in the opening seat, Helios to port' },
  { id: 'helios-apron-t300', replay: 'adv-sector-traffic', tick: 300, covers: 'Helios apron from Adventure flight (tick 300)' },
  { id: 'helios-berth', replay: 'adv-sector-traffic', tick: 500, covers: 'Helios station berths, camera centred on the station', look: { follow: 'station' } },
  // The rescue rock a new pilot meets first. stationOffset replays sector:enter, so it wears Helios's sky.
  { id: 'helios-rescue-rock', place: 'sector_helios_prime', tick: 60, stage: 'rock-focus', look: { stationOffset: { id: 'station_helios', x: -1300, z: 357 } }, covers: 'Helios new-game opening under the Helios sky: camera on the rescue rock (the pilot sits 60 WU beside it)' },
  { id: 'strange-cargo', replay: 'adv-sector-traffic', tick: 800, stage: 'strange-cargo', covers: 'Strange cargo: a heartstone leaning, a seed trailing roots, a seed rooted, a drum dark and a drum lit' },
  { id: 'station-fuel-tank', replay: 'adv-sector-traffic', tick: 500, stage: 'station-fuel-tank', covers: 'Helios fuel tank intact: upright steel drum with hazard stripe and gear-tick dots seated on the station flank, struts into the hull' },
  { id: 'station-fuel-tank-wreck', replay: 'adv-sector-traffic', tick: 500, stage: 'station-fuel-tank-wreck', covers: 'Helios fuel tank wrecked: split blackened drum at 0.9 scale on the station flank, peeled lid, hanging band, ember glints in the split' },
  // oneDraw: without it capture() draws about 30 more full frames, and on GitHub's software graphics the still ran past
  // its 8 minutes (265-394 s when it did finish, the longest of the four in the drawing proof).
  { id: 'yard-station', place: 'sector_ceres_belt', tick: 60, oneDraw: true, covers: 'Ceres yard station, camera centred on the station', look: { follow: 'station', apronStationId: 'station_ceres' } },
  { id: 'lagrange-start', arenaStart: 'lagrange_crucible', tick: 100, covers: 'Lagrange Rift start: pilot at the start pocket, scorched planet limb sliver at frame edge' },
  ...[['quiet', 'unfed'], ['half', 'half full'], ['brim', 'one piece short of full'], ['swell', 'swelling'], ['burst', 'letting go']]
    .map(([id, what]) => ({ id: `lagrange-star-${id}`, arenaStart: 'lagrange_crucible', tick: 300, stage: `star-${id}`, covers: `Lagrange's star ${what}` })),
  { id: 'totem-radiation-lagrange', arenaStart: 'lagrange_crucible', tick: 300, stage: 'totem-radiation', covers: 'Lagrange Radiation Source dormant: its field pulsing to the reach' },
  { id: 'totem-radiation-lagrange-charged', arenaStart: 'lagrange_crucible', tick: 300, stage: 'totem-radiation-charged', covers: 'Lagrange Radiation Source on the Line: wider field dosing the hulls inside it' },
  { id: 'totem-bell-lagrange', arenaStart: 'lagrange_crucible', tick: 300, stage: 'totem-bell', covers: 'Lagrange Shield Bell: a hostile round stopped as a sheet on its bubble' },
  { id: 'totem-bell-lagrange-charged', arenaStart: 'lagrange_crucible', tick: 300, stage: 'totem-bell-charged', covers: 'Lagrange Shield Bell on the Line: wider bubble, rounds stopped on it' },
  { id: 'cryo-rock-near', arenaStart: 'cryo_drift', tick: 300, stage: 'rock-focus', covers: 'Cryo: camera on the nearest rock' },
  { id: 'belt-rock-near', place: 'sector_ceres_belt', tick: 60, stage: 'rock-focus', covers: 'Ceres belt: camera on the nearest rock' },
  { id: 'kelp-holdfast-ceres', place: 'sector_ceres_belt', tick: 60, stage: 'kelp-focus', covers: 'Drift kelp ahead of the pilot (display strand staged by kelp-focus): holdfast knot with its lit core doming out, ringed links along their stems' },
  { id: 'foundry-rock-near', replay: 'swarm-r12-tape', tick: 300, stage: 'rock-focus', covers: 'Foundry: camera on the nearest rock' },
  { id: 'maw-feed-flare', replay: 'boss-iron_maw', tick: 800, stage: 'maw-feed', covers: 'Iron Maw throat flaring white just after a thrown body is fed', look: { follow: 'boss' } },
  { id: 'cryo-frost-peak', arenaStart: 'cryo_drift', tick: 300, stage: 'cryo-frost', covers: 'Cryo hull fully frosted while cold-locked' },
  { id: 'cryo-frost-melt', arenaStart: 'cryo_drift', tick: 300, stage: 'cryo-melt', covers: 'Cryo hull frost melting after the cold lock ends' },
  { id: 'cryo-heatcore', arenaStart: 'cryo_drift', tick: 300, stage: 'cryo-heatcore', covers: 'Cryo heat core warming hulls beside it' },
  { id: 'totem-gravity-lagrange', arenaStart: 'lagrange_crucible', tick: 300, stage: 'totem-gravity', covers: 'Lagrange Gravity Core dormant: dust falling in' },
  { id: 'totem-gravity-lagrange-charged', arenaStart: 'lagrange_crucible', tick: 300, stage: 'totem-gravity-charged', covers: 'Lagrange Gravity Core charged: tighter, brighter pull' },
  { id: 'totem-heat-cryo', arenaStart: 'cryo_drift', tick: 300, stage: 'totem-heat', covers: 'Cryo Heat Core dormant: warm glow and shimmer' },
  { id: 'totem-heat-cryo-charged', arenaStart: 'cryo_drift', tick: 300, stage: 'totem-heat-charged', covers: 'Cryo Heat Core charged: wider warm air' },
  { id: 'totem-crucible-foundry', replay: 'swarm-r1', tick: 100, stage: 'totem-crucible', covers: 'Foundry Induction Crucible at rest: caged coil, crown dial ticking, white-hot melt' },
  { id: 'totem-crucible-foundry-charged', replay: 'swarm-r1', tick: 100, stage: 'totem-crucible-charged', covers: 'Foundry Induction Crucible on the Line: fast escapement and its towed chain of cooling slag rings' },
  { id: 'vesta-rock-stream-warning', place: 'sector_vesta_forge', tick: 600, stage: 'rock-stream-warning', look: { pilotAt: { x: -400, z: 16074 } }, covers: 'Vesta rock stream warning: the sweeping sheet leading edge approaching the Forge haul lane before any rock flies (stage primes the saved clock; pilot posed on the band centre line like the apron stills)' },
  { id: 'vesta-rock-stream', place: 'sector_vesta_forge', tick: 600, stage: 'rock-stream', look: { pilotAt: { x: -170, z: 16361 } }, covers: 'Vesta rock stream ~3 s into surge: twelve hazard rocks flowing in staggered along the full-strength sheet across the lane' },
  { id: 'cryo-start', arenaStart: 'cryo_drift', tick: 100, covers: 'Cryo Graveyard start: pilot at the start pocket, ice planet limb sliver at frame edge' },
  // pilotAt poses the pilot at the yard centre (the rock-stream seams): the still
  // host's residency lanes admit the yard's meshes around the pilot, and the stage's
  // camFit then seats the camera back over the whole loop. Without it the yard
  // bodies sit beyond residency range and the frame is empty stars.
  { id: 'tethys-switchyard', place: 'sector_tethys_junction', tick: 600, stage: 'tethys-switchyard', look: { pilotAt: { x: 12908, z: 8942 } }, covers: 'Tethys Switchyard whole yard: main rail loop as a lit rectangle with three ribbed freight containers (amber gear-tick roof strips) spaced along it, the smaller spur loop beside it with its two cars, crew tugs on the centreline, stars around' },
  { id: 'tethys-switchyard-derailed', place: 'sector_tethys_junction', tick: 600, stage: 'tethys-switchyard-derailed', look: { pilotAt: { x: 12908, z: 8942 } }, covers: 'Tethys Switchyard derail: one freight car tilted off the main loop rail with spilled cargo crates drifting beside it' },
  // fh2-u-habitation-kit: lived-in clusters — the switchyard crew shack between
  // the loops (same yard stage) and the Den wreck settlement in Pallas.
  { id: 'habitation-switchyard', place: 'sector_tethys_junction', tick: 600, stage: 'tethys-switchyard', look: { pilotAt: { x: 12908, z: 8942 } }, covers: 'Switchyard crew shack habitation cluster between the rail loops: bunk row, lit window strip, hatch door, heater grille, lamp mast, notice board, drying line and cargo cage standing lived-in beside the freight loops (fh2-u-habitation-kit)' },
  // Fix round close framing (restores the close play-zoom row the wide stage
  // replaced in d0200ba6e94): pilot posed just south of the crew-shack cluster
  // (local 620,860 -> global 12908,9052) so residency admits every part and
  // the chase camera frames the whole row at play zoom. The original
  // follow:'scene:SF_Habitation_bunk_row' does not reach place stills (host
  // look flags carry boss only), and its old pilotAt sits inside the now-solid
  // window strip, which ejects the pilot out of frame.
  { id: 'habitation-switchyard-close', place: 'sector_tethys_junction', tick: 600, look: { pilotAt: { x: 12908, z: 9052 } }, covers: 'Switchyard crew shack habitation cluster at play zoom: bunk row with shack backing, lit window strip, hatch door, heater grille, stair gantry, notice board, cargo cage, drying line and lamp mast (fh2-u-habitation-kit fix round)' },
  { id: 'habitation-den', place: 'sector_pallas_drift', tick: 600, look: { pilotAt: { poiId: 'poi_den_arch_a', dx: 90, dz: 60 } }, covers: 'Pallas Den inhabited wreck habitation cluster at the Archipelago Hulk: bunk row, drying line, hammock net, hatch door, cargo cage and heater grille (fh2-u-habitation-kit fix round)' },
  // fh2-u-rock-interior-kit: manufactured terrain inside mined rock — the worked
  // face at the Ceres Abandoned Driller and the baffle/rib flanks of the Nest berth.
  { id: 'rock-interior-driller', place: 'sector_ceres_belt', tick: 60, stage: 'rock-interior-bay', look: { pilotAt: { poiId: 'poi_driller', dx: -70, dz: -280 } }, covers: 'Ceres mined-rock interior at the Abandoned Driller face: terraced cut face with strata bands, cut bay frame with rock cheeks, blast baffle wall, ore rail run, lamp row, scaffold deck, crusher bay, shaft collar and conduit run standing in the worked cut (fh2-u-rock-interior-kit)' },
  { id: 'rock-interior-nest', place: 'sector_charon_expanse', tick: 60, stage: 'rock-interior-baffle', look: { pilotAt: { x: 8732, z: 25692 } }, covers: 'Charon Nest berth flanks: blast baffle wall, support rib arch, cut bay frame, lamp row, terraced cut face, ore rail run and shaft collar ringing the nursery ground outside its core (fh2-u-rock-interior-kit)' },
  { id: 'nest-baffle', place: 'sector_charon_expanse', tick: 60, stage: 'nest-baffle', look: { pilotAt: { x: 9042, z: 25872 } }, covers: 'The Nest visit at its live Charon anchor: the Reach nest carrier holding both 400t bay baffle slabs in their real sockets (pilot on the encounter approach), each reading as a heavy bolted blast door with amber/cyan gear-tick edges (fh2-u-nest-baffle fix round)' },
  // Sector wreck landmarks (fh2-u-sector-landmarks, look pass): the four named wreck POIs
  // draw their own procedural hero body instead of the shared dead hulk. The switchyard
  // pattern frames each one: pilot posed AT the landmark (its world place, so residency
  // admits the meshes), stage returns a camFit box from the live POI entity, host seats
  // a steep diagonal over the whole body. The old `follow: scene:` rows held only the
  // pilot ship — the landmark was cropped out of its own still.
  { id: 'landmark-driller-ceres', place: 'sector_ceres_belt', tick: 60, stage: 'sector-landmark-driller', look: { pilotAt: { poiId: 'poi_driller' } }, covers: 'Abandoned Driller landmark (Ceres), large and centred from above: bore rig — aft housing, ringed drill mast, tapered bore cone — instead of the shared dead hulk' },
  { id: 'landmark-freighter-vesta', place: 'sector_vesta_forge', tick: 60, stage: 'sector-landmark-freighter', look: { pilotAt: { poiId: 'poi_freighter' } }, covers: 'Derelict Freighter landmark (Vesta Forge), large and centred from above: long hull snapped at the cargo spine, exposed ribs, engine bell' },
  { id: 'landmark-cut-runner-nyx', place: 'sector_nyx_march', tick: 60, stage: 'sector-landmark-cut-runner', look: { pilotAt: { poiId: 'poi_nyx_wreck' } }, covers: 'Cut-Runner Wreck landmark (Nyx March), large and centred from above: runner sheared in two, halves apart and yawed into a V, lit cut rims facing across the gap' },
  { id: 'landmark-ice-hull-nereid', place: 'sector_nereid_shoal', tick: 60, stage: 'sector-landmark-ice-hull', look: { pilotAt: { poiId: 'poi_nereid_wreck' } }, covers: 'Ice-Hull Wreck landmark (Nereid Shoal), large and centred from above: dark hull locked inside bright tilted pale ice plates with bold cyan crack ticks on top' },
];

/** The frame bench's fixed stills (fh2-perf-frame-bench): the crowded Foundry fight early and
 *  late, the round-1 fight, and open-space Adventure traffic. The brief named the round-1 row
 *  `swarm-r1-t900`; the still table calls it `foundry-r1-t900`, so the alias resolves to it. */
export const TIME_IDS = ['foundry-r12-t300', 'foundry-r12-t700', 'foundry-r1-t900', 'adv-helios-traffic-t800'];
const GPU_IDS = ['foundry-r12-t300', 'adv-helios-traffic-t800'];
const GPU_HIDE_GROUPS = ['particles', 'actors', 'deck', 'atmosphere'];
export const TIME_ID_ALIASES = { 'swarm-r1-t900': 'foundry-r1-t900' };

export function stillForTimeId(id) {
  const resolved = TIME_ID_ALIASES[id] || id;
  return STILLS.find((s) => s.id === resolved) || null;
}

export function timeStillsFor(onlyArg) {
  if (!onlyArg) return STILLS.filter((s) => TIME_IDS.includes(s.id));
  return String(onlyArg).split(',').map((raw) => {
    const still = stillForTimeId(raw.trim());
    if (!still) throw new Error(`time: unknown still id ${raw.trim()} (known: ${[...TIME_IDS, ...Object.keys(TIME_ID_ALIASES)].join(', ')})`);
    return still;
  });
}

/** Hand-built spec for a space-level Swarm start (no behaviour-lock replay exists for these arenas). The host
 *  (host.mjs buildArenaStartScene) turns boot.kind 'arena-start' into a sandbox survival launch in that arena. */
export function arenaStartSpec(arenaId) {
  return {
    id: `arena-start:${arenaId}`,
    ticks: 900,
    boot: { kind: 'arena-start', arenaId, seed: 73311, hullId: 'ship_hornet', wave: 1 },
    driver: { kind: 'idle' },
  };
}

/** Hand-built spec for a named Adventure place (a sector arrival frame, no replay needed). The host turns
 *  boot.kind 'adventure-place' into a New Game retargeted at boot.sectorId via the sandbox sector seam. */
export function placeSpec(sectorId) {
  return {
    id: `place:${sectorId}`,
    ticks: 900,
    boot: { kind: 'adventure-place', sectorId, seed: 73311 },
    driver: { kind: 'idle' },
  };
}

/** The host spec a still row boots from: its replay manifest entry, or the hand-built arena-start/place spec. */
export function specForStill(still, manifest) {
  if (still.arenaStart) return arenaStartSpec(still.arenaStart);
  if (still.place) return placeSpec(still.place);
  const spec = (manifest.replays || []).find((r) => r.id === still.replay);
  if (!spec) throw new Error(`still ${still.id}: replay ${still.replay} not in manifest`);
  return still.hull ? { ...spec, driver: { kind: 'idle' }, boot: { ...spec.boot, ...still.hull } } : spec;
}

const SOFTWARE_ARGS = ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--force-color-profile=srgb', '--disable-lcd-text', '--font-render-hinting=none'];
const GPU_ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force-color-profile=srgb', '--disable-lcd-text'];
const CHROMIUM_ARGS = process.env.WS_SOFTWARE ? SOFTWARE_ARGS : GPU_ARGS;

/** The WebGL renderer string a fresh page really gets (ANGLE/D3D11 hardware or SwiftShader). */
async function probeWebglRenderer(browser) {
  let page = null;
  try {
    page = await browser.newPage();
    return await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (!gl) return 'no WebGL context';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    });
  } catch {
    return 'probe failed';
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

/**
 * STRUCT-PICTURES-IN-SECONDS: the ANGLE/D3D11 flags are useless in Playwright's
 * headless shell, which only ever brings SwiftShader — the stills came out on the
 * software path while the header claimed the GPU. Print the renderer actually
 * gotten; when it is software (and software was not asked for), relaunch the full
 * Chromium build in new-headless mode, as scripts/lib/quietLaunch.mjs does.
 */
async function launchStillBrowser(pw, chromiumArgs) {
  let browser = await pw.chromium.launch({ headless: true, args: chromiumArgs });
  const renderer = await probeWebglRenderer(browser);
  console.log(`world-stills: WebGL renderer: ${renderer}`);
  if (!process.env.WS_SOFTWARE && /swiftshader|software/i.test(renderer)) {
    console.log('world-stills: software renderer; relaunching full Chromium (new headless)');
    await browser.close().catch(() => {});
    browser = await pw.chromium.launch({ headless: true, channel: 'chromium', args: [...chromiumArgs, '--headless=new'] });
    console.log(`world-stills: WebGL renderer (full Chromium): ${await probeWebglRenderer(browser)}`);
  }
  return browser;
}

async function shootGroup(context, server, replay, stills, log, flags = {}) {
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  const spec = specForStill(stills[0], manifest);
  const out = [];
  // One warm browser serves the whole batch (STRUCT-PICTURES-IN-SECONDS): the context is created
  // once per batch, so every still after the first loads the ~19 MB renderer module graph from the
  // shared cache instead of re-downloading it in a cold browser. Each group gets a fresh page
  // — a cold JS realm, its own init scripts and its own flags — so the photographed picture is
  // exactly what the old per-still browser produced.
  const page = await context.newPage();
  try {
    page.on('console', (m) => { if (m.type() === 'error' || process.env.WS_VERBOSE) log(`  [${replay}] ${m.type()}: ${m.text().slice(0, 240)}`); });
    page.on('pageerror', (e) => log(`  [${replay}] pageerror ${String(e).slice(0, 400)}`));
    const gpuErrors = new Set();
    const blood = stills[0].stage === 'blood';
    if (blood) page.on('pageerror', e => gpuErrors.add(String(e).slice(0, 400)));
    if (flags.census) await page.addInitScript(recordProgramSources);
    if (flags.census || blood) {
      page.on('console', m => {
        if (/Shader Error|VALIDATE_STATUS: false|INVALID_(OPERATION|ENUM|VALUE)|link failed/i.test(m.text())) gpuErrors.add(m.text().slice(0, 700));
      });
    }
    if (process.env.WS_VERBOSE) await page.addInitScript(() => { window.__verbose = true; });
    if (process.env.WS_NORENDER) await page.addInitScript(() => { window.__noRender = true; });
    await page.addInitScript((f) => { window.__wsFlags = f; }, flags);
    const query = Object.entries(flags).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
    await page.goto(server.baseUrl + 'scripts/engine/world-stills/host.html' + (query ? `?${query}` : ''));
    await page.waitForFunction(() => window.__WS__ && (window.__WS__.ready || window.__WS__.error), null, { timeout: 120000 });
    const err = await page.evaluate(() => window.__WS__.error);
    if (err) throw new Error(`host failed: ${err}`);
    const t0 = Date.now();
    const started = await page.evaluate((s) => window.__WS__.start(s, {}), spec);
    if (process.env.WS_VERBOSE) console.log('started', JSON.stringify(started));
    // Only the three shop poses share a page. Their pilot, replay, camera
    // and simulation tick are identical. Attach once and change the ram clock.
    let ready;
    for (const still of stills) {
      const t1 = Date.now();
      await page.evaluate((t) => window.__WS__.stepTo(t), still.tick);
      const simMs = Date.now() - t1;
      const digest = await page.evaluate(() => window.__WS__.simDigest());
      const pop = await page.evaluate(() => window.__WS__.popDigest());
      const facts = await page.evaluate(() => window.__WS__.facts());
      const t2 = Date.now();
      if (process.env.WS_NORENDER) { console.log('digest-only', digest, JSON.stringify(await page.evaluate(() => window.__WS__.popDigest()))); continue; }
      if (process.env.WS_VERBOSE) console.log('facts', JSON.stringify(facts));
      if (still.stage) { const staged = await page.evaluate((s) => window.__WS__.stage(s), still.stage); log('  [' + still.id + '] stage ' + still.stage + ' ' + JSON.stringify(staged)); }
      // Take a `oneDraw` still the way a staged one is taken: the same settle and flight frames, then one drawn frame,
      // with no simulation step. Set from here, not in the host, so both commits of a proof are photographed alike.
      else if (still.oneDraw) await page.evaluate(() => { Object.assign(window.__S, { stageName: 'one-draw', stageEvents: [], stageHoldFrames: 1, stageTicksPerPicture: 0, stageFocus: null }); });
      if (!ready) {
        await page.evaluate(() => window.__WS__.attach());
        const capMs = Number(process.env.WS_SETTLE_CAP_MS) || 0;
        ready = await page.evaluate((cap) => window.__WS__.settle(cap ? { capMs: cap } : undefined), capMs);
      } else {
        await page.evaluate(pose => { window.__wsFlags.press = pose; }, still.look.press);
      }
      const settle = ready;
      // Printed as they happen, so a still that is stopped for running too long shows which part took the time.
      const clockS = () => ((Date.now() - t2) / 1000).toFixed(0);
      log(`  [${still.id}] settled after ${clockS()} s (${settle.frames} frames)`);
      if (flags.gpu) {
        if (!settle.settled) throw new Error(`scene still loading after ${settle.frames} frames (readiness: ${settle.scene.text})`);
        const bench = await page.evaluate((hide) => window.__WS__.benchGpu(hide), flags.hide);
        out.push({ still, digest, pop, facts, settle, bench });
        continue;
      }
      if (flags.time) {
        const bench = await page.evaluate((n) => window.__WS__.benchTime({ frames: n, warmup: 30 }), Number(flags.frames) > 0 ? Number(flags.frames) : 240);
        out.push({ still, digest, pop, facts, settle, bench });
        continue;
      }
      const cap = await page.evaluate(() => window.__WS__.capture());
      log(`  [${still.id}] captured after ${clockS()} s`);
      if (!cap.submittedFrame) throw new Error('Renderer did not submit the capture frame');
      if (process.env.WS_VERBOSE) console.log('diag', still.id, JSON.stringify(await page.evaluate(() => window.__WS__.diag())), createHash('sha1').update(Buffer.from(cap.png.split(',')[1], 'base64')).digest('hex').slice(0, 8));
      if (process.env.WS_SHOT) await page.screenshot({ path: join(WORK, `${still.id}.page.png`) });
      const sources = flags.census ? await page.evaluate(async () => {
        // Include the dormant pools, detached roster and VFX that a still would never draw.
        const { state } = window.__S.rt;
        window.__vclock.on = false;
        state.mode = 'loading';
        // The player's cook runs after the common-rock maps decode, so rocks and optic stone
        // cells wear their geology surface there, not the plain stand-in an early still sees.
        await state.render.rockSurfaceLibraryReady;
        const receipt = await state.render.cookLiveSceneGpu({ warmFirstFlightFx: true });
        if (receipt.skipped || !receipt.programs?.bindings) throw new Error('opening materials missing');
        return window.__programSources;
      }) : null;

      const png = Buffer.from(cap.png.split(',')[1], 'base64');
      // Save each still as it is drawn (STRUCT-PICTURES-IN-SECONDS): a killed or
      // timed-out run keeps every picture already taken instead of losing the batch.
      writeFileSync(join(WORK, `${still.id}.png`), png);
      if (still.stage === 'blood') {
        const review = cap.review;
        console.log('motion-blood', JSON.stringify(review));
        writeFileSync(join(WORK, 'motion-blood.json'), JSON.stringify(review ?? null, null, 2));
        if (!review?.ok || !settle.hall || gpuErrors.size) {
          const missing = review?.missing || ['no review'];
          if (!settle.hall) missing.push('Foundry assets');
          out.push({ still, settle, error: 'Incomplete Foundry battle sheet: ' + [...missing, ...gpuErrors].join(', ') });
          continue;
        }
      }
      out.push({ still, digest, pop, facts, settle, gpuErrors: [...gpuErrors], sources, submittedFrame: cap.submittedFrame, postPath: cap.postPath, draw: cap.draw, fallbacks: cap.fallbacks ?? facts.fallbacks ?? 0, png,
        ms: { boot: t1 - t0, sim: simMs, render: Date.now() - t2 } });
      // A later pose can time out even on the same page.
      if (evidence) printStill(out.at(-1));
    }
  } finally { await page.close(); }
  return out;
}

async function scan(replay, step) {
  const server = await startBenchServer(); const pw = await loadPlaywright();
  const spec = JSON.parse(readFileSync(MANIFEST, 'utf8')).replays.find((r) => r.id === replay);
  const browser = await launchStillBrowser(pw, CHROMIUM_ARGS);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.addInitScript(() => { window.__noRender = true; });
    page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
    await page.goto(server.baseUrl + 'scripts/engine/world-stills/host.html');
    await page.waitForFunction(() => window.__WS__ && (window.__WS__.ready || window.__WS__.error), null, { timeout: 120000 });
    await page.evaluate((s) => window.__WS__.start(s, {}), spec);
    for (let t = step; t <= spec.ticks; t += step) {
      await page.evaluate((x) => window.__WS__.stepTo(x), t);
      console.log(t, JSON.stringify(await page.evaluate(() => window.__WS__.facts())));
    }
  } finally { await browser.close(); await server.close(); }
}


import { PNG } from 'pngjs';
const STILL_DIR = join(ROOT, 'design', 'program', 'engine', 'stills');
const INDEX = join(STILL_DIR, 'stills.json');
const PIXEL_DELTA = Number(argv.delta ?? 4);          // a pixel "changed" when any channel moves more than this (of 255)
const FAIL_PCT = Number(argv.threshold ?? 0.05);       // FAIL when more than this % of pixels changed

// Distinct colours in a sampled frame: a blank or nearly blank picture would "match" itself for ever.
function colourCount(buf) {
  const { data } = PNG.sync.read(buf), seen = new Set();
  for (let i = 0; i < data.length; i += 16) seen.add(((data[i] >> 2) << 12) | ((data[i + 1] >> 2) << 6) | (data[i + 2] >> 2));
  return seen.size;
}

function diffPngs(expectedBuf, actualBuf) {
  const a = PNG.sync.read(expectedBuf), b = PNG.sync.read(actualBuf);
  if (a.width !== b.width || a.height !== b.height) return { pct: 100, max: 255, diff: null };
  const out = new PNG({ width: a.width, height: a.height });
  let n = 0, max = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a.data[i + c] - b.data[i + c]));
    if (d > max) max = d;
    const hit = d > PIXEL_DELTA;
    if (hit) n++;
    const g = Math.round((a.data[i] + a.data[i + 1] + a.data[i + 2]) / 3 * 0.35);
    out.data[i] = hit ? 255 : g; out.data[i + 1] = hit ? 40 : g; out.data[i + 2] = hit ? 40 : g; out.data[i + 3] = 255;
  }
  return { pct: 100 * n / (a.width * a.height), max, diff: PNG.sync.write(out) };
}

const drawText = (d) => `${d.calls} calls ${d.triangles} tris ${d.programs} programs ${d.lights} lights`;

function ownTreeSourceOverlay() {
  const snapshot = process.env.OWNTREE_DIR;
  if (!snapshot) return null;
  // The Node loader already reads this snapshot. Serve those same runtime files to Chromium.
  const paths = JSON.parse(readFileSync(join(snapshot, 'files.json'), 'utf8'));
  if (!paths.length) return null;
  const packed = readFileSync(join(snapshot, 'sources'));
  const files = paths.filter(([path]) => /^(src|scripts\/lib|styles|vendor)\//.test(path)
    && (!path.startsWith('vendor/') || /^vendor\/three\.(module|core)\.js$/.test(path)))
    .map(([path, offset, size]) => {
      const body = packed.subarray(offset, offset + size);
      return { path, bytes: body.length, sha256: createHash('sha256').update(body).digest('hex'), contentBase64: body.toString('base64') };
    });
  if (files.length === 0) return null;
  const rows = files.map(({ path, sha256, bytes }) => [path, sha256, bytes].join('\0')).sort();
  return {
    schema: 'spaceface.sourceBaseline.v1',
    sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
    sourceOverlayDigest: createHash('sha256').update(rows.join('\0')).digest('hex'),
    files,
  };
}

// Art review needs both a full-size window and a full-size scene target.
// Leave the default capture size of the recorded comparisons alone.
export function stillViewConfig(mode, flags, options = {}, env = {}) {
  const review = mode === 'show';
  const width = review ? 1920 : 1280, height = review ? 1080 : 720;
  const [vw, vh] = String(env.WS_VIEWPORT || '').split('x').map(Number);
  const viewport = { width: vw > 0 ? vw : width, height: vh > 0 ? vh : height };
  if (!review) return { viewport, flags };
  const resolution = flags.resolution ?? options.resolution ?? (env.WS_RESOLUTION || '1080');
  if (!['720', '900', '1080', 'native'].includes(String(resolution))) {
    throw new Error('show --resolution expects 720, 900, 1080 or native');
  }
  return { viewport, flags: { ...flags, resolution } };
}

async function runAll(wanted, requested = {}) {
  const { viewport, flags } = stillViewConfig(command, requested, argv, process.env);
  const server = await startBenchServer({ sourceOverlay: ownTreeSourceOverlay() });
  const pw = await loadPlaywright();
  const groups = new Map();
  for (const s of wanted) {
    const key = s.shopPose ? 'shop-poses' : s.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  // The laptop crashes under bursts of heavy processes, so captures are serial no matter what
  // --jobs asks for: one browser process for the whole batch, one still at a time. A batch that
  // used to pay N browser boots now pays one, and the shared context serves the module graph
  // of every still after the first from cache. `time` (frame bench) and `gpu` already forced
  // serial; this makes it the only mode.
  const limit = 1;
  if (flags.census) console.log('world-stills: census runs one opening at a time');
  else if (Number(argv.jobs) > 1) console.log(`world-stills: --jobs=${argv.jobs} ignored; captures are serial (one warm browser, one still at a time)`);
  const queue = [...groups]; const results = [];
  let browser = null, context = null;
  const openBatch = async () => {
    // The frame bench asks for an explicit GC at its heap sample points; ordinary stills keep
    // the plain launch flags so their pictures stay comparable with recorded ones.
    const chromiumArgs = flags.time ? [...CHROMIUM_ARGS, '--js-flags=--expose-gc'] : CHROMIUM_ARGS;
    browser = await launchStillBrowser(pw, chromiumArgs);
    // WS_SHOT=1 also writes the composited page.
    context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    // WS_HOOK=file.mjs: a probe's own look at the page (its default export gets the browser context).
    if (process.env.WS_HOOK) await (await import(pathToFileURL(resolve(process.env.WS_HOOK)).href)).default(context);
  };
  const closeBatch = async () => {
    try { if (context) await context.close(); } catch { /* already gone */ }
    try { if (browser) await browser.close(); } catch { /* already gone */ }
    context = null; browser = null;
  };
  const worker = async () => { while (queue.length) { const [, stills] = queue.shift();
    // The checkout is shared and source files change under the server; one retry rides out a half-written file.
    for (let attempt = 1; ; attempt++) {
      try {
        const got = await shootGroup(context, server, stills[0].replay, stills, console.log, { ...flags, ...(stills[0].look || {}) });
        // A scene that never finished loading inside the cap (machine busy) is not a picture to judge; try once more.
        if (got.some((g) => g.settle?.settled === false)) {
          if (attempt < 2) { console.log(`  retry ${stills[0].id}: scene still loading at the cap`); continue; }
          // Keep the picture beside the good ones, and say what was still on its way.
          for (const g of got) if (g.png) writeFileSync(join(WORK, g.still.id + '.loading.png'), g.png);
          results.push({ still: stills[0], error: `scene still loading at the cap (${got.map((g) => g.settle?.scene?.waiting || g.settle?.scene?.text).join('; ')}); saved as .loading.png` });
          break;
        }
        results.push(...got); break;
      }
      catch (error) {
        // A browser that died mid-batch (GPU process crash) must not poison the stills behind it:
        // reopen a warm browser before the next attempt or the next still.
        if (browser && !browser.isConnected()) { console.log('  the batch browser died; reopening'); await closeBatch(); await openBatch(); }
        const message = String(error.message || error).split('\n');
        const site = message.find((line) => /^\s+at https?:|^\s+at .* \(https?:/.test(line));
        const msg = [message[0].slice(0, 200), site?.trim()].filter(Boolean).join(' ');
        if (flags.census || flags.gpu || attempt >= 3) { results.push({ still: stills[0], error: msg }); break; }
        console.log(`  retry ${stills[0].id}: ${msg}`);
        await new Promise((r) => setTimeout(r, 4000));
      }
    } } };
  try {
    await openBatch();
    await worker();
  } finally {
    await closeBatch();
    await server.close();
  }
  return results.sort((x, y) => STILLS.indexOf(x.still) - STILLS.indexOf(y.still));
}

/** A flag setting is `NAME=value` joined by `+` (a bare NAME means NAME=1). It reaches the page three ways: the query
 *  string (code that reads location.search), window.process.env (code written as process.env.NAME), and window.__wsFlags. */
function parseFlags(spec) {
  const flags = {};
  for (const part of String(spec).split('+')) { if (!part) continue; const [k, ...v] = part.split('='); flags[k] = v.length ? v.join('=') : '1'; }
  return flags;
}

function comparePngs(aBuf, bBuf, label) {
  const a = PNG.sync.read(aBuf), b = PNG.sync.read(bBuf);
  if (a.width !== b.width || a.height !== b.height) throw new Error('Compared stills have different raster dimensions');
  const w = a.width, h = a.height;
  const out = new PNG({ width: w * 3, height: h });
  let changed = 0, max = 0, sum = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a.data[i + c] - b.data[i + c]));
    if (d > max) max = d; sum += d; if (d > PIXEL_DELTA) changed++;
    for (let c = 0; c < 4; c++) { out.data[(y * w * 3 + x) * 4 + c] = a.data[i + c]; out.data[(y * w * 3 + w + x) * 4 + c] = b.data[i + c]; }
    // difference panel: brightness is the size of the change, hot pixels are past the threshold
    const m = Math.min(255, d * 4), o = (y * w * 3 + 2 * w + x) * 4;
    out.data[o] = d > PIXEL_DELTA ? 255 : m; out.data[o + 1] = d > PIXEL_DELTA ? m * 0.4 : m; out.data[o + 2] = d > PIXEL_DELTA ? m * 0.4 : m; out.data[o + 3] = 255;
  }
  const n = w * h;
  return { pct: 100 * changed / n, mean: sum / n, max, png: PNG.sync.write(out), label };
}

async function compare(specA, specB, wanted) {
  const A = parseFlags(specA), B = parseFlags(specB);
  const tolerance = argv['mean-tolerance'] === undefined ? null : Number(argv['mean-tolerance']);
  if (tolerance !== null && (typeof argv['mean-tolerance'] !== 'string'
      || !Number.isFinite(tolerance) || tolerance < 0 || !wanted.length || process.env.WS_NORENDER)) {
    throw new Error('--mean-tolerance needs a nonnegative number and at least one rendered still');
  }
  const dir = join(WORK, 'compare'); mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const ra = await runAll(wanted, A), rb = await runAll(wanted, B);
  let bad = 0;
  for (const { id } of wanted) {
    const x = ra.find((r) => r.still.id === id), y = rb.find((r) => r.still.id === id);
    if (!x || x.error || !y || y.error) { bad++; console.log(`ERROR ${id}  ${x?.error || y?.error || 'missing'}`); continue; }
    const c = comparePngs(x.png, y.png);
    const file = join(dir, `${id}__${specA}-vs-${specB}.png`.replace(/[^\w.+=-]/g, '_'));
    writeFileSync(file, c.png);
    const same = x.digest === y.digest;
    const dl = ['calls', 'triangles', 'programs'].map((k) => `${k} ${x.draw[k]}->${y.draw[k]}`).join(', ');
    console.log(`${id}  ${x.postPath}->${y.postPath}, ${c.pct.toFixed(3)}% px changed, mean delta ${c.mean.toFixed(3)}, max ${c.max}  [${dl}]${same ? '' : '  SIM DIFFERS between settings'}  ${file}`);
    if (tolerance !== null && (!x.settle.settled || !y.settle.settled || !x.submittedFrame || !y.submittedFrame || !same
        || x.postPath !== 'renderGraph' || y.postPath !== 'renderGraph' || c.mean > tolerance)) {
      bad++;
      console.error(`FAIL ${id}: expected submitted graph frames from the same replay with mean RGB delta <= ${tolerance}`);
    }
  }
  console.log(`COMPARE ${specA} vs ${specB}: ${ra.length} stills, ${bad} errors, ${((Date.now() - t0) / 1000).toFixed(0)}s wall. Panels are A | B | difference.`);
  process.exitCode = bad ? 1 : 0;
}

async function runGpuBench() {
  const id = rest.find((arg) => !arg.startsWith('--'));
  const hide = argv.hide ?? null;
  const resolution = process.env.WS_RESOLUTION;
  if ((id && !GPU_IDS.includes(id)) || (hide !== null && !GPU_HIDE_GROUPS.includes(hide))
      || (resolution && !['720', '900', '1080'].includes(resolution)) || process.env.WS_NORENDER) {
    console.error('usage: WS_RESOLUTION=720|900|1080 world-stills.mjs gpu [<still-id>] [--hide=particles|actors|deck|atmosphere]');
    process.exitCode = 2;
    return;
  }

  process.env.WS_VIEWPORT ||= '1920x1080';
  argv.jobs = 1;
  const stills = (id ? [id] : GPU_IDS).map(stillForTimeId);
  const rows = [];
  for (const res of resolution ? [resolution] : ['720', '1080']) {
    const results = await runAll(stills, { gpu: true, resolution: res, hide });
    for (const result of results) {
      const { still, bench, error } = result;
      const row = { id: still.id, tick: still.tick, resolution: res, viewport: process.env.WS_VIEWPORT,
        ...(error ? { error } : { digest: result.digest, population: result.pop, bench }) };
      rows.push(row);
      const label = `GPU ${row.id} res=${res}`;
      if (error) {
        console.error(`${label} ERROR ${error}`);
        continue;
      }
      const { adapter, preset, postPath, content, buffer, samples } = bench;
      console.log(`${label} preset=${preset} post=${postPath} content=${content.width}x${content.height} buffer=${buffer.width}x${buffer.height} adapter=${adapter}`);
      for (const sample of samples) {
        const name = `${label} hide=${sample.hide ?? 'none'}`;
        if (sample.error) {
          console.error(`${name} ERROR ${sample.error}`);
          continue;
        }
        const stats = Object.entries({ ...sample.passes, total: sample.total }).map(([pass, timing]) =>
          `${pass} p50=${timing.p50}ms p95=${timing.p95}ms (n=${timing.samples})`);
        console.log(`${name} calls=${sample.drawCalls.min}..${sample.drawCalls.max} hidden=${sample.hidden} | ${stats.join(' | ')}`);
      }
    }
  }
  const artifact = join(WORK, 'gpu-bench.json');
  writeFileSync(artifact, JSON.stringify({ schema: 'spaceface.gpuFrameBench.v1', generatedAt: new Date().toISOString(), rows }, null, 2) + '\n');
  const failures = rows.filter((row) => row.error || row.bench.samples.some((sample) => sample.error)).length;
  console.log(`GPU ${rows.length} rows, ${failures} errors -> ${artifact}`);
  process.exitCode = failures ? 1 : 0;
}

// Capture exact pairs handed to WebGL, including transient links and post passes.
// Never infer a program from a material name, a Three cache key or a draw count.
function recordProgramSources() {
  const gl = WebGL2RenderingContext.prototype;
  const { createShader, shaderSource, attachShader, linkProgram } = gl;
  const text = new WeakMap(), attached = new WeakMap();
  window.__programSources = [];
  window.__onProgramBinding = program => {
    const pair = attached.get(program);
    if (pair) pair.bound = true;
  };
  const kinds = new WeakMap();
  gl.createShader = function(kind) {
    const shader = createShader.call(this, kind);
    kinds.set(shader, kind);
    return shader;
  };
  gl.shaderSource = function(shader, source) {
    text.set(shader, source);
    return shaderSource.call(this, shader, source);
  };
  gl.attachShader = function(program, shader) {
    const pair = attached.get(program) || {};
    pair[kinds.get(shader) === this.VERTEX_SHADER ? 'vertex' : 'fragment'] = text.get(shader);
    attached.set(program, pair);
    return attachShader.call(this, program, shader);
  };
  gl.linkProgram = function(program) {
    const pair = attached.get(program);
    pair.recipe = window.__nextRecipe;
    window.__programSources.push(pair);
    return linkProgram.call(this, program);
  };
}

async function flightCensus() {
  const openings = STILLS.filter(s => ['foundry-r1-t100', 'helios-opening'].includes(s.id));
  const bake = !!argv.bake;
  if (bake) {
    // Refresh the generated flight program collection and cooked place tables through
    // the single graphics build, outside ordinary runtime.
    const { buildArchetypeTables } = await import('../build-archetype-table.mjs');
    const result = await buildArchetypeTables({ log: message => console.log(message) });
    console.log('Flight collection', result.flightPrograms.count, 'programs fingerprint',
      result.flightPrograms.fingerprint, `(archetype-table: ${result.action} ${result.count} files)`);
  }
  // Plain `programs` (and --coverage/--out/--sources) still captures the two
  // openings as coverage examples. They never define the generated inventory.
  if (bake && !argv.coverage && !argv.out && !argv.sources) return;
  const results = await runAll(openings, { census: true });
  const errors = results.flatMap(r => r.gpuErrors);
  if (errors.length) throw new Error(errors.join('\n'));
  const union = new Set();
  for (const { still, error, sources, settle, png } of results) {
    if (error || !settle?.settled || !sources?.length) throw new Error(still.id + ': ' + (error || 'incomplete opening'));
    const pairs = new Set();
    for (const { vertex, fragment, bound } of sources) {
      if (!bound) continue;
      if (!vertex || !fragment) throw new Error('missing shader source');
      const pair = JSON.stringify([vertex, fragment]);
      pairs.add(pair);
      union.add(pair);
    }
    if (argv.out) {
      mkdirSync(argv.out, { recursive: true });
      writeFileSync(join(argv.out, still.id + '.png'), png);
    }
    console.log(still.id, 'links', sources.length, 'programs', pairs.size);
  }
  if (!union.size) throw new Error('No live material binding was recorded');
  const sorted = [...union].sort().join('\n') + '\n';
  if (argv.sources) writeFileSync(argv.sources, sorted);
  console.log('Opening programs', union.size, 'sha256', createHash('sha256').update(sorted).digest('hex'));
}
export function selectWorldStills(command, ids, { evidence = false } = {}) {
  const wanted = STILLS.filter((st) => !ids || ids.has(st.id));
  // This is an action check, never an extra replay baseline or a cost on show all.
  if (command === 'show' && ids?.has('motion-blood')) wanted.push({
    id: 'motion-blood', replay: 'swarm-r1', hull: {}, tick: 60, stage: 'blood',
  });
  // The staged finish is a picture, separate from the untouched replay. Tick 800 is one of the few where the
  // game finds room for the split: from 700 on, loose chips beside the resting Maw usually refuse it.
  if (command === 'show' && ids?.has('maw-jaw')) wanted.push({
    id: 'maw-jaw', replay: 'boss-iron_maw', tick: 800, stage: 'maw-jaw',
  });
  // Compare one ship under one shop ram at the same tick. This corner shares
  // the opening press's first warning and stroke. Only the machine clock moves.
  if (command === 'show' && ids) {
    for (const [id, press] of [['shop-open', null], ['shop-warning', 'warning'], ['shop-strike', 'fire']]) {
      if (ids.has(id)) wanted.push({ id, replay: 'swarm-r1', tick: 300, shopPose: true, oneDraw: true,
        look: { pilotAt: { hall: { x: -2375, z: -1160 } }, press } });
    }
  }
  // The frontier as it is found: a wreck hold's own walls under its machinery, and the ring at Orcus.
  if (command === 'show' && ids?.has('hold-bonded-rows')) wanted.push({
    id: 'hold-bonded-rows', place: 'sector_sker_haven', tick: 60, look: { pilotAt: { x: -29879, z: 34165 } },
  });
  if (command === 'show' && ids?.has('orcus-tide')) wanted.push({
    id: 'orcus-tide', place: 'sector_orcus_shadow', tick: 60, look: { pilotAt: { x: -41100, z: 44646 } },
  });
  if (command === 'show' && ids?.has('proteus-cut')) wanted.push({
    id: 'proteus-cut', place: 'sector_proteus_well', tick: 60,
    look: { pilotAt: { poiId: 'poi_proteus_hulk', dx: 39, dz: 48 } },
  });
  // Shared orientation pictures need the finished pose. Leave the thirty
  // extra presentation draws on the ordinary recording and comparison paths.
  if (command === 'show' && evidence) return wanted.map(s => s.stage ? s : { ...s, oneDraw: true });
  return wanted;
}

function printStill(r) {
  console.log(`${r.still.id}: pop ${r.pop.digest} n=${r.pop.n} settled=${r.settle.settled} frames=${r.settle.frames} draw: ${drawText(r.draw)} fallbacks=${r.fallbacks} ms=${JSON.stringify(r.ms)}\n  ${join(WORK, `${r.still.id}.png`)}`);
}

async function main() {
  if (command === 'programs') return flightCensus();
  mkdirSync(WORK, { recursive: true }); mkdirSync(STILL_DIR, { recursive: true });
  if (command === 'gpu') return runGpuBench();
  const ids = typeof argv.only === 'string' ? new Set(argv.only.split(',')) : (command === 'show' && rest[0] && rest[0] !== 'all' && !rest[0].startsWith('--') ? new Set([rest[0]]) : null);
  const wanted = selectWorldStills(command, ids, { evidence });
  if (typeof argv.compare === 'string') { const [a, b] = argv.compare.split(','); if (!a || !b) { console.log('usage: --compare=<flagsA>,<flagsB>'); process.exitCode = 2; return; } await compare(a, b, wanted); return; }
  if (command === 'time') {
    // One fixed bench (fh2-perf-frame-bench): Balanced preset, 1920x1080 viewport, display
    // buffer size unless --resolution asks for 720/900/1080 rows explicitly. Runs on the ordinary
    // stills route (own browser per still); the sim+renderer realm is this page's, so it
    // benches prepare+draw, never the worker publication path.
    if (!process.env.WS_VIEWPORT) process.env.WS_VIEWPORT = '1920x1080';
    let timeWanted;
    try { timeWanted = timeStillsFor(typeof argv.only === 'string' ? argv.only : null); }
    catch (e) { console.log(String(e.message || e)); process.exitCode = 2; return; }
    const resolutions = typeof argv.resolution === 'string' ? argv.resolution.split(',').map((s) => s.trim()).filter(Boolean)
      : process.env.WS_RESOLUTION ? [process.env.WS_RESOLUTION] : [null];
    const frames = Number(argv.frames) > 0 ? Number(argv.frames) : 240;
    // Keep bench runs serial even when the caller opts into parallel captures.
    argv.jobs = 1;
    const rows = [];
    for (const resolution of resolutions) {
      const flags = { time: true, frames, ...(resolution ? { resolution } : {}) };
      const results = await runAll(timeWanted, flags);
      for (const r of results) {
        const row = {
          id: r.still.id, replay: r.still.replay || null, tick: r.still.tick,
          viewport: process.env.WS_VIEWPORT || '1920x1080',
          resolution: resolution || 'display-default',
          ...(r.error ? { error: r.error } : { bench: r.bench }),
        };
        rows.push(row);
        if (r.error) { console.log(`TIME ${row.id} res=${row.resolution}: ERROR ${r.error}`); continue; }
        const b = r.bench;
        console.log(`TIME ${row.id} res=${row.resolution} buffer=${b.buffer.width}x${b.buffer.height} preset=${b.preset} prepare p50=${b.prepareFrameMs.p50}ms p95=${b.prepareFrameMs.p95}ms draw p50=${b.drawPreparedFrameMs.p50}ms p95=${b.drawPreparedFrameMs.p95}ms calls=${b.drawCalls.p50} switches=${b.programSwitchesPerFrame.p50} scene=${b.sceneObjects} matrix=${b.matrixWorldUpdatesPerFrame.p50} heap/frame=${b.heap.growthPerFrameBytes}B programs=${b.programs}`);
      }
    }
    const artifact = join(WORK, 'time-bench.json');
    mkdirSync(WORK, { recursive: true });
    writeFileSync(artifact, JSON.stringify({ schema: 'spaceface.frameBench.v1', generatedAt: new Date().toISOString(), frames, jobs: 1, rows }, null, 1) + '\n');
    const failures = rows.filter((r) => r.error).length;
    console.log(`TIME ${rows.length} rows, ${failures} errors -> ${artifact}`);
    process.exitCode = failures ? 1 : 0;
    return;
  }
  const t0 = Date.now();
  const lookFlags = { ...(process.env.WS_DECAL ? { decal: process.env.WS_DECAL } : {}), ...(command !== 'show' && process.env.WS_RESOLUTION ? { resolution: process.env.WS_RESOLUTION } : {}), ...(argv.follow === 'boss' || (command === 'show' && /^(toy:.+|station|scene:.+)$/.test(argv.follow)) ? { follow: argv.follow } : {}), ...(argv.maw === 'open' && command === 'show' ? { maw: 'open' } : {}) };
  const results = await runAll(wanted, lookFlags);
  if (command === 'show') {
    for (const r of results) {
      if (r.error) { process.exitCode = 1; console.log(`${r.still.id}: ERROR ${r.error}`); continue; }
      writeFileSync(join(WORK, `${r.still.id}.png`), r.png);
      if (!evidence) printStill(r);
    }
    return;
  }
  const index = existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : { schema: 'spaceface.worldStills.v1', stills: {} };
  let failures = 0;
  const judged = [];
  for (const r of results) {
    const row = { id: r.still.id, ...(r.error ? { error: r.error } : { sim: r.digest, pop: r.pop, draw: r.draw }) };
    judged.push(row);
    if (r.error) { failures++; console.log(`FAIL ${r.still.id}  could not render: ${r.error}`); continue; }
    const id = r.still.id, file = join(STILL_DIR, `${id}.png`);
    if (command === 'record') {
      writeFileSync(file, r.png);
      row.colours = colourCount(r.png);
      index.stills[id] = { replay: r.still.replay || (r.still.arenaStart ? `arena-start:${r.still.arenaStart}` : r.still.place ? `place:${r.still.place}` : null), tick: r.still.tick, covers: r.still.covers, pop: r.pop, draw: r.draw,
        scene: { meshes: r.settle.scene.meshes, triangles: r.settle.scene.tris, authored: r.settle.scene.authored } };
      console.log(`RECORDED ${id}  ${drawText(r.draw)}  fallbacks ${r.fallbacks}  pop ${r.pop.digest} (${r.pop.n} bodies)`);
      continue;
    }
    const rec = index.stills[id];
    if (!rec || !existsSync(file)) { failures++; console.log(`FAIL ${id}  no recorded still (run record)`); continue; }
    const notes = [];
    const simMoved = rec.pop.digest !== r.pop.digest || rec.pop.n !== r.pop.n;
    if (simMoved) notes.push(`SIM MOVED pop ${rec.pop.digest}->${r.pop.digest}`);
    for (const k of ['calls', 'triangles', 'programs', 'lights']) if (rec.draw[k] !== r.draw[k]) notes.push(`${k} ${rec.draw[k]}->${r.draw[k]}`);
    const d = diffPngs(readFileSync(file), r.png);
    Object.assign(row, { pct: d.pct, max: d.max, simMoved, changed: d.pct > FAIL_PCT });
    const pass = !simMoved && d.pct <= FAIL_PCT;
    if (!pass) { failures++; mkdirSync(join(WORK, 'diff'), { recursive: true }); if (d.diff) writeFileSync(join(WORK, 'diff', `${id}.diff.png`), d.diff); writeFileSync(join(WORK, 'diff', `${id}.actual.png`), r.png); }
    console.log(`${pass ? 'PASS' : 'FAIL'} ${id}  ${d.pct.toFixed(3)}% px changed, max delta ${d.max}, fallbacks ${r.fallbacks}${notes.length ? `  [${notes.join('; ')}]` : ''}${pass ? '' : `  diff: .devshots/world-stills/diff/${id}.diff.png`}`);
  }
  if (command === 'record') writeFileSync(INDEX, JSON.stringify(index, null, 1) + '\n');
  if (process.env.WS_REPORT) writeFileSync(process.env.WS_REPORT, JSON.stringify(judged, null, 1) + '\n');
  console.log(`${command.toUpperCase()} ${results.length} stills, ${failures} failures, ${((Date.now() - t0) / 1000).toFixed(0)}s wall`);
  process.exitCode = failures ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (command === 'scan') { await scan(rest[0], Number(argv.step) || 100); process.exit(0); }
  if (['record', 'check', 'show', 'compare', 'time', 'gpu', 'programs'].includes(command)) { await main(); process.exit(process.exitCode || 0); }
  console.log('usage: world-stills.mjs record|check|show|time|gpu|programs');
}
