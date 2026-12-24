import { deepFreeze } from './encounters/catalog.js';

// Authored external-only scenes. The encounter order and phase IDs persist in saves.
// Four scenes have their own runtime modules. They use the same cast and settlement rules.
const ZONE_TYPES = [
  'civilian_core', 'trade_lane', 'patrol_corridor', 'border_checkpoint',
  'refinery_approach', 'mining_belt', 'colony', 'derelict_field',
  'outlaw_zone', 'radiation_field', 'nebula_fog', 'ambush_lane',
  'anomaly_deep', 'planetary_mass',
];

// RC-14 — ambient choice 'a' is not always paid work. fare_dodger_chase settles the
// harbour fee out of your hold (a real debit through the cost verb); the customs
// inspections are volunteered assists — nobody tips the witness.
const LEVIED_SCENES = new Set(['fare_dodger_chase']);
const UNPAID_ASSIST_SCENES = new Set(['manifest_stop_and_search', 'fog_edge_wait']);

function ambient(order, id, grammar, sectors, motion, authority, runner, voice, cast, hail, color, choices, receipts, prop = null) {
  const [situation, place, twist, actor] = grammar.split('|');
  return {
    order, id, encounterId: `scene_${id}`,
    custom: [913, 916, 922, 925].includes(order),
    situation, place, twist, actor, sectors, motion, authority, runner, voice, cast,
    hail, color, choices, receipts, prop,
  };
}

export const ambientRows = [
  ambient(902, 'fare_dodger_chase', 'patrol|trade_lane|named|faction_scn', ['sector_helios_prime'], 'chase', 'faction_scn', 'faction_free', 'WARD',
    [['mule_trader', 'faction_free', 'UNLICENSED SKIFF'], ['patrol_lawman', 'faction_scn', 'SCN PATROL']],
    'WARD: The Answering Buoy clocks one skiff skipping the harbour fee.',
    'It cuts the freight spine with the fee still unpaid.',
    [['Read the fee', 'I will back the patrol and settle the harbour fee.'], ['Wave it through', 'Let the skiff pass; the harbour can wait one run.'], ['Stay clear', 'I am staying clear; finish the crossing without me.']],
    ['Fee recorded. The skiff keeps its engine and its route.', 'The skiff cleared the spine before the buoy could answer.', 'You stayed out. The patrol kept counting hulls.']),
  ambient(903, 'claim_jump_run', 'claim|mining_belt|follow_on|faction_reach', ['sector_ceres_belt', 'sector_hyperion_cut', 'sector_rhea_cinder', 'sector_nereid_shoal'], 'chase', 'faction_dmc', 'faction_reach', 'FOREMAN',
    [['reaver_pirate', 'faction_reach', 'CLAIM JUMPER'], ['patrol_lawman', 'faction_dmc', 'DMC SEAM PATROL'], ['patrol_lawman', 'faction_dmc', 'DMC SEAM PATROL']],
    'FOREMAN: That ore left the Quarry Cathedral without a receipt.',
    'The seam is still loading while the claim mark runs.',
    [['Hold the claim', 'I will help the watch recover the stolen ore.'], ['Cover the jumper', 'I will keep the claim crew looking at the wrong seam.'], ['Leave the seam', 'I am leaving the belt to the crews already there.']],
    ['The watch logged the load. The seam remains open.', 'The jumper kept the ore and lost the clean bearing.', 'You left the claim crew to count the empty cradle.']),
  ambient(904, 'manifest_stop_and_search', 'patrol|border_checkpoint|player_echo|faction_scn', ['sector_tethys_junction', 'sector_dione_lane'], 'hold', 'faction_scn', 'faction_mts', 'CLERK',
    [['mule_trader', 'faction_mts', 'HAULER'], ['customs_cutter', 'faction_scn', 'CUSTOMS CUTTER']],
    'CLERK: Opened pod sits at the weigh; read the seal back.',
    'The pod lid is open. The manifest still calls it sealed.',
    [['Back the search', 'I will help customs match the pod to its manifest.'], ['Back the hauler', 'I will keep the cutter from turning a mismatch into seizure.'], ['Stay outside', 'I am not joining a count that has already started.']],
    ['Customs marked the pod opened. The hauler kept its berth.', 'The hauler left with the seal still in its own hand.', 'You watched the weigh slip change desks.'], 'OPENED POD'),
  ambient(905, 'press_gang_tow', 'escort|outlaw_zone|depth|faction_reach', ['sector_sker_haven', 'sector_kepler_scar'], 'tow', 'faction_free', 'faction_reach', 'SLIP',
    [['reaver_pirate', 'faction_reach', 'PRESS GANG TUG'], ['mule_trader', 'faction_free', 'PRESSED HAULER']],
    'SLIP: The Concealed Harbour can see this tow. Call it a transfer.',
    'The aft clamps are closed. Nobody aboard signed the release.',
    [['Cut the tow', 'I will help the hauler break free of that line.'], ['Look away', 'I will leave the Reach crew to finish its business.'], ['Keep your distance', 'I will keep clear of both hulls and their paperwork.']],
    ['The tow line went slack. The hauler kept its people.', 'The pirate kept the line and took the quiet approach.', 'You left the harbour to name the transfer.']),
  ambient(906, 'paperless_dash', 'trade|nebula_fog|literalized|faction_scn', ['sector_nyx_march', 'sector_eris_margin', 'sector_proteus_well', 'sector_eunomia_gulf'], 'chase', 'faction_scn', 'faction_quiet', 'CLERK',
    [['quiet_ghost', 'faction_quiet', 'PAPERLESS FREIGHT'], ['customs_cutter', 'faction_scn', 'CUSTOMS CUTTER']],
    'CLERK: Freight has no papers. The fog is not a stamp.',
    'The cutter reads the empty manifest into an empty channel.',
    [['Back the cutter', 'I will help customs take the unlisted freight.'], ['Clear a path', 'I will give the paperless hull one clean line into fog.'], ['Stay unlisted', 'I am not adding my name to somebody else’s manifest.']],
    ['The cutter got a bearing. The cargo stayed covered.', 'The ghost went into the fog with its hold shut.', 'You kept your name off the manifest.']),
  ambient(907, 'yard_tow', 'yard|refinery_approach|k1|faction_dmc', ['sector_ceres_belt', 'sector_vesta_forge', 'sector_charon_expanse', 'sector_hyperion_cut'], 'tow', 'faction_dmc', 'faction_free', 'FOREMAN',
    [['mule_trader', 'faction_dmc', 'TUG'], ['mule_trader', 'faction_dmc', 'DEAD HAULER']],
    'FOREMAN: Long Berth has a dead hull. One tow line is enough.',
    'The dead hauler is still carrying somebody else’s claim tag.',
    [['Clear the tow', 'I will get the dead hull into the yard intact.'], ['Claim salvage first', 'I will mark the salvage before that tow reaches the yard.'], ['Leave the tag', 'I will leave the claim crews to settle the hull.']],
    ['The tug reached the yard with its claim tag visible.', 'The salvage mark went on before the yard gate.', 'You left the hull between the tug and the yard.']),
  ambient(908, 'fresh_wreck_vultures', 'wreck|derelict_field|unique_wreck|faction_reach', ['sector_pallas_drift', 'sector_ashfall_reach', 'sector_kepler_scar', 'sector_io_reach'], 'vulture', 'faction_free', 'faction_reach', 'SLIP',
    [['reaver_pirate', 'faction_reach', 'VULTURE 1'], ['reaver_pirate', 'faction_reach', 'VULTURE 2'], ['reaver_pirate', 'faction_reach', 'VULTURE 3']],
    'SLIP: Fresh wreck. Reach cutters are already measuring the gaps.',
    'The beacon is still warm. The vultures have stopped pretending.',
    [['Protect the claim', 'I will hold the wreck clear until its owner answers.'], ['Back the cutters', 'I will leave the wreck to the Reach salvage crews.'], ['Keep clear', 'I will not enter a field where the claim is still warm.']],
    ['The owner kept the first claim on the beacon.', 'Reach marked three cuts and called the wreck open.', 'You stayed outside the wreck field.'], 'FRESH WRECK'),
  ambient(909, 'funeral_column', 'escort|civilian_core|admirers|faction_choir', ['sector_helios_prime', 'sector_veil_nebula', 'sector_phoebe_echo', 'sector_triton_wake'], 'column', 'faction_choir', 'none', 'CANTOR',
    [['choir_zealot', 'faction_choir', 'PILGRIM 1'], ['choir_zealot', 'faction_choir', 'PILGRIM 2'], ['choir_zealot', 'faction_choir', 'PILGRIM 3']],
    'CANTOR: The Candle Fleet held one dark place for this column.',
    'Three hulls keep the same distance from the empty fourth berth.',
    [['Hold the lane', 'I will keep the crossing clear until the column passes.'], ['Cross the column', 'I will cross their line before the dark berth closes.'], ['Wait outside', 'I will wait beyond the route and let them pass.']],
    ['The column crossed without changing its order.', 'The hymn broke once. The column kept its bearing.', 'You waited beyond the empty berth.']),
  ambient(910, 'fog_edge_wait', 'hunt|radiation_field|depth|faction_mts', ['sector_pallas_drift', 'sector_io_reach'], 'chase', 'faction_mts', 'faction_quiet', 'DESK',
    [['quiet_ghost', 'faction_quiet', 'PAPERLESS FREIGHT'], ['customs_cutter', 'faction_mts', 'MTS CUSTOMS CUTTER']],
    'DESK: Cutter holds the fog edge. One unlisted freight hull should arrive.',
    'The engines idle where the scan line loses its name.',
    [['Back the cutter', 'I will help customs hold the fog edge for inspection.'], ['Warn the runner', 'I will give the freight hull time to turn away.'], ['Stay quiet', 'I will keep this channel empty and my bearing clear.']],
    ['The cutter kept the edge and logged the empty approach.', 'The ghost turned before the scan line closed.', 'You left the fog to keep its own count.']),
  ambient(911, 'lane_racers', 'convoy|trade_lane|admirers|faction_mts', ['sector_dione_lane', 'sector_tethys_junction'], 'chase', 'faction_mts', 'faction_free', 'DESK',
    [['mule_trader', 'faction_free', 'RACER 1'], ['mule_trader', 'faction_free', 'RACER 2'], ['patrol_lawman', 'faction_mts', 'MTS PATROL']],
    'DESK: Two haulers have made the weigh a starting line.',
    'The patrol follows at a speed no freight invoice can explain.',
    [['Clear the lane', 'I will ask the racers to leave room for freight.'], ['Pick a hull', 'I will back the lead hauler through the next marker.'], ['Stay off course', 'I will keep my hull out of their race.']],
    ['The haulers opened one lane for the waiting freight.', 'One mule crossed first. The patrol kept the time.', 'You left the racers to their own marker.']),
  ambient(912, 'mail_through_crossfire', 'trade|ambush_lane|named|faction_free', ['sector_io_reach'], 'column', 'faction_free', 'faction_reach', 'MOSS',
    [['mule_trader', 'faction_free', 'COURIER 1'], ['mule_trader', 'faction_free', 'COURIER 2']],
    'MOSS: The Reach mail still runs; keep the packet on the marked bearing.',
    'The dock flag changed. The courier pouch did not.',
    [['Escort the mail', 'I will hold a clear lane for the couriers.'], ['Back the Reach', 'I will let the Reach keep the next bearing.'], ['Stay out', 'I will leave the packet to its own route.']],
    ['Both couriers carried the packet past the held dock.', 'The Reach took the lane. The mail kept moving.', 'You left the courier line unchanged.']),
  ambient(913, 'pilgrim_lamp_walk', 'wake|colony|follow_on|faction_choir', ['sector_veil_nebula', 'sector_sedna_dark', 'sector_phoebe_echo'], 'column', 'faction_choir', 'none', 'CANTOR',
    [['choir_zealot', 'faction_choir', 'PILGRIM 1'], ['choir_zealot', 'faction_choir', 'PILGRIM 2'], ['choir_zealot', 'faction_choir', 'PILGRIM 3']],
    'CANTOR: We walk the lamp line where the Veil loses its edges.',
    'Each hull leaves one measured length for the next.',
    [['Keep their passage', 'I will hold the lane while the lamp procession passes.'], ['Cross the line', 'I will cross their bearing before the last lamp fades.'], ['Wait beyond', 'I will wait beyond the procession and its lamps.']],
    ['The last lamp crossed without losing the first.', 'The line opened once, then closed behind your hull.', 'You waited beyond the measured wake.']),
  ambient(914, 'refuel_hookup', 'convoy|patrol_corridor|literalized|faction_mts', ['sector_pallas_drift', 'sector_nereid_shoal', 'sector_dione_lane'], 'face', 'faction_mts', 'faction_free', 'DESK',
    [['mule_trader', 'faction_mts', 'MTS TENDER'], ['mule_trader', 'faction_mts', 'FREE HAULER']],
    'DESK: Two hulls are coupled; the lamp-holder still has no shift.',
    'Fuel is moving through the line one quiet measure at a time.',
    [['Take the lamp', 'I will hold the work lamp while they finish refueling.'], ['Back the hauler', 'I will lend the free crew a clear line out.'], ['Leave them coupled', 'I will leave the fuel line to its own hands.']],
    ['The lamp stayed steady until the coupler went dry.', 'The free hauler left with its fuel line capped.', 'You left the two hulls facing each other.']),
  ambient(915, 'rescue_drill', 'distress|civilian_core|logic|faction_scn', ['sector_helios_prime'], 'tow', 'faction_scn', 'faction_free', 'WARD',
    [['patrol_lawman', 'faction_scn', 'SCN PATROL'], ['mule_trader', 'faction_scn', 'DRILL CAPSULE']],
    'WARD: Drill capsule under tow. The beacon is not a call for help.',
    'The capsule has a painted hatch and an empty rescue ledger.',
    [['Run the drill', 'I will help the patrol keep the capsule on its line.'], ['Free the tow', 'I will give the capsule a clear path out of the drill.'], ['Keep clear', 'I will leave the exercise to the crews in uniform.']],
    ['The capsule stayed on course. The drill ledger is still blank.', 'The capsule cleared the tow line without a rescue call.', 'You left the drill to finish without another witness.'], 'DRILL CAPSULE'),
  ambient(916, 'archive_record_tail', 'archive|anomaly_deep|depth|faction_archive', ['sector_orcus_shadow'], 'chase', 'faction_archive', 'faction_quiet', 'ARCHIVIST',
    [['quiet_ghost', 'faction_quiet', 'RECORD RUNNER'], ['choir_zealot', 'faction_archive', 'ARCHIVE WARDEN']],
    'ARCHIVIST: A stolen record is running. Its last byte names Orcus.',
    'The record skips the same second each time it turns.',
    [['Scan the runner’s bearing', 'I will pulse the runner for a bearing, not take the file.'], ['Decline the scan and withdraw', 'I will leave this file unread and withdraw from both hulls.'], ['Leave the file', 'I will not take custody of a moving record.']],
    ['Your scanner obtained the runner’s bearing. The file remains aboard, still incomplete.', 'You withdrew without scanning the runner. The file and pursuit remain unresolved.', 'You left the record running into the dark.']),
  ambient(917, 'fissure_haul_out', 'salvage|anomaly_deep|k1|faction_free', ['sector_haumea_rift'], 'tow', 'faction_free', 'none', 'MOSS',
    [['mule_trader', 'faction_free', 'FISSURE TUG'], ['mule_trader', 'faction_free', 'DEAD HAULER']],
    'MOSS: Fissure haul is moving. Keep the second hull clear of the seam.',
    'The tow line has one clean pull left before the fissure shifts.',
    [['Guard the line', 'I will keep the haul clear until both hulls are out.'], ['Mark the salvage', 'I will mark the load before it clears the fissure.'], ['Stay above', 'I will keep outside the seam and let them work.']],
    ['Both hulls cleared the fissure with the line still attached.', 'The salvage mark stayed on the load through the pull.', 'You kept above the seam until the tow passed.']),
  // ── Row 540 thin-sector appends ── one 04 set piece per thin sector on the default route.
  ambient(918, 'scorched_convoy', 'convoy|ambush_lane|depth|faction_dmc', ['sector_rhea_cinder'], 'column', 'faction_dmc', 'faction_reach', 'DISPATCH',
    [['mule_trader', 'faction_dmc', 'SCORCHED HAULER'], ['mule_trader', 'faction_dmc', 'SCORCHED HAULER'], ['reaver_pirate', 'faction_reach', 'LANE RAIDER']],
    'DISPATCH: Hot lot crossing the thin lane; the cinder crews count every lamp.',
    'The ore is still warm. The ambush line already knows the schedule.',
    [['Ride the rear lamp', 'I will ride the rear lamp until the lot clears the thin lane.'], ['Back the raiders', 'I will let the lane take its percentage and hold the escort\'s attention.'], ['Let the lane eat', 'I am not buying a share of a hot convoy.']],
    ['The lot reached the yard still glowing. Dispatch logged your lamp.', 'The raiders came away lighter than they planned; the convoy kept its order.', 'You left the lane to take its percentage.'], 'SCORCHED ORE SLED'),
  ambient(919, 'no_weapons_brawl', 'ambush|outlaw_zone|literalized|faction_pitborn', ['sector_kepler_scar'], 'ring', 'faction_pitborn', 'faction_reach', 'CALLER',
    [['bruiser_brawler', 'faction_pitborn', 'RING BRAWLER'], ['bruiser_brawler', 'faction_pitborn', 'RING BRAWLER'], ['reaver_pirate', 'faction_reach', 'YARD WATCH']],
    'CALLER: No guns in the ring — rocks are legal. Place your count before the throw.',
    'Two hulls are circling a crate mid-air; the yard watch pretends not to count.',
    [['Back the underhull', 'I will put my count on the smaller brawler.'], ['Back the yard', 'I will back the watch and call the ring closed.'], ['Watch the throw', 'I am staying outside the ring until the crate lands.']],
    ['The underhull took the count. The crate never touched a hull.', 'The watch cleared the ring; the brawlers kept their rocks.', 'You watched. The crate is still turning.'], 'THROWN CRATE'),
  ambient(920, 'wake_draft', 'wake|anomaly_deep|named|faction_vael', ['sector_triton_wake'], 'creep', 'faction_vael', 'faction_archive', 'SURVEYOR',
    [['customs_cutter', 'faction_vael', 'WAKE WARDEN'], ['mule_trader', 'faction_archive', 'ARCHIVE READER']],
    'SURVEYOR: The wake still reads as a wake. Ride the line slow — the readings like slow.',
    'Something huge passed here once; the instrument needle has not finished agreeing.',
    [['Ride the draft', 'I will ride the wake line at the warden\'s pace.'], ['Hold the lab\'s bearing', 'I will keep a fix on the field lab while the survey passes.'], ['Leave the trail', 'I am not riding a wake that is still departing.']],
    ['The survey logged one clean pass; the wake kept its reading.', 'The lab\'s bearing held. The warden logged your patience.', 'You left the wake to whoever passed first.'], 'WAKE BUOY'),
  ambient(921, 'compost_run', 'salvage|derelict_field|named|faction_understory', ['sector_eunomia_gulf'], 'tow', 'faction_understory', 'faction_vael', 'STEWARD',
    [['mule_trader', 'faction_understory', 'COMPOST HAULER'], ['customs_cutter', 'faction_vael', 'BOARD HULL']],
    'STEWARD: Compost sled runs before the licence clock lapses. The board hull is watching.',
    'Wreck-grown gardens do not wait on paperwork. The stamp does not wait on gardens.',
    [['Escort the sled', 'I will keep the compost sled moving until the stamp clears.'], ['Slow the board', 'I will give the board hull a form to read while the sled runs.'], ['Stay off the row', 'I am not standing between a sled and its licence clock.']],
    ['The sled reached the garden row inside the licence window.', 'The board hull read the form twice. The sled made its row.', 'You left the clock to the board and the sled to the row.'], 'COMPOST SLED'),
  ambient(922, 'sweep_window', 'patrol|ambush_lane|literalized|faction_quiet', ['sector_eris_margin'], 'weave', 'faction_quiet', 'faction_scn', 'LOOKOUT',
    [['quiet_ghost', 'faction_quiet', 'MARGIN RUNNER'], ['customs_cutter', 'faction_scn', 'SWEEP CUTTER']],
    'LOOKOUT: The weir sweeps this lane on a count. Cross on the gap, not on the bell.',
    'A runner holds at the fence post, reading the sweep like a timetable.',
    [['Call the gap', 'I will count the sweep with the runner and call the crossing gap.'], ['Flag the runner', 'I will give the cutter one more hull to read.'], ['Keep your count', 'I am not sharing my count with either side of the weir.']],
    ['The runner crossed on your count. The sweep read an empty lane.', 'The cutter got one more bearing. The margin kept its count.', 'You kept your count. The weir kept its schedule.'], 'FENCE POST'),
  ambient(923, 'dead_drop_lift', 'trade|ambush_lane|depth|faction_quiet', ['sector_nyx_march'], 'hold', 'faction_quiet', 'faction_scn', 'NINEOLA',
    [['quiet_ghost', 'faction_quiet', 'DROP RUNNER'], ['customs_cutter', 'faction_scn', 'CUSTOMS CUTTER']],
    'NINEOLA: The drop is sealed. One lift, one look away, and the march forgets it happened.',
    'A runner hangs on the drop while the cutter\'s sweep comes around.',
    [['Cover the lift', 'I will hold a line between the runner and the sweep.'], ['Nudge the cutter', 'I will give the cutter the runner\'s bearing.'], ['Fly past it', 'I saw nothing; the drop keeps its own silence.']],
    ['The lift went clean. The march forgot on schedule.', 'The cutter read the runner off the drop. The crate stayed sealed.', 'You flew past. The march kept its own ledger.'], 'SEALED CRATE'),
  ambient(924, 'flock_pass', 'wreck|anomaly_deep|logic|faction_verge_layers', ['sector_orcus_shadow'], 'column', 'faction_archive', 'faction_vael', 'ARCHIVIST',
    [['mule_trader', 'faction_archive', 'FLOCK READER'], ['customs_cutter', 'faction_vael', 'SHADOW WARDEN']],
    'ARCHIVIST: The flock is passing. Whatever herded it still counts the strays.',
    'A ring of dead hulls turns around nothing; the count comes out even anyway.',
    [['Log the strays', 'I will help the archive count the strays back into the flock.'], ['Hold the corridor', 'I will hold the warden\'s corridor clear while the flock passes.'], ['Keep the dim', 'I am not scanning a flock that counts itself.']],
    ['The archive has a count. The strays rejoined on the next pass.', 'The corridor held. The warden logged your patience.', 'You kept the dim. The flock kept its number.'], 'DEBRIS FLOCK'),
  ambient(925, 'struck_bell', 'anomaly|mining_belt|admirers|faction_choir', ['sector_phoebe_echo'], 'orbit', 'faction_choir', 'faction_vael', 'CANTOR',
    [['choir_zealot', 'faction_choir', 'BELL KEEPER'], ['choir_zealot', 'faction_choir', 'BELL KEEPER'], ['customs_cutter', 'faction_vael', 'VAEL OBSERVER']],
    'CANTOR: The garden answers one struck stone at a time. Throw low, and in order.',
    'The crystal spires ring when anything moves; the keepers are tuning for a song nobody finished.',
    [['Strike the low bell', 'I will throw at the low spire on the keeper\'s count.'], ['Hold the observer\'s fix', 'I will hold the observer\'s bearing while the bells answer.'], ['Leave the song', 'I am not the hand this song is waiting for.']],
    ['The low bell answered in order. The keepers marked your count.', 'The observer\'s trace held. The song stayed unfinished, but written.', 'You left the garden to the keepers and the ringing.'], 'SINGING CRYSTAL'),
];

export function customAmbientScene(id) {
  const row = ambientRows.find(row => row.id === id && row.custom);
  if (!row) throw new Error('Missing custom scene ' + id);
  return { encounterOrder: row.order, ...ambientScene(row) };
}

export function ambientScene(row) {
  const title = row.id.split('_').map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');
  const encounterId = row.encounterId;
  const offsets = [[0, 0], [-150, 90], [160, 70]];
  const castMembers = () => row.cast.map(([archetype, factionId, scanLabel], i) => {
    if (!scanLabel) throw new Error(`ambient ${row.id} cast ${i} is missing a role label`);
    return {
      role: i === 0 ? 'runner' : `ship_${i}`,
      archetype,
      factionId,
      dx: offsets[i][0],
      dz: offsets[i][1],
      scanLabel,
    };
  });
  const choiceIds = ['a', 'b', 'c'];
  function buildPhases() {
    const phases = [
      { id: 'spawn', verb: 'spawn', next: row.prop ? 'prop' : 'hail' },
    ];
    if (row.prop) phases.push({ id: 'prop', verb: 'prop', scanLabel: row.prop, dx: 54, dz: -28, radius: 9, mass: 48, next: 'hail' });
    phases.push(
      { id: 'hail', verb: 'say', line: row.hail, channel: 'info', primary: true, next: 'run' },
      { id: 'run', verb: 'motion', motion: row.motion, seconds: 6, next: 'a0' },
      { id: 'a0', verb: 'say', line: row.color, channel: 'info', next: 'offer' },
      { id: 'offer', verb: 'offer', motion: row.motion, windowS: 22, onChoice: { a: 'say_a', b: 'say_b', c: 'say_c' } },
    );
    for (const id of choiceIds) {
      const levied = id === 'a' && LEVIED_SCENES.has(row.id);
      const next = levied ? 'cost_a' : id === 'a' ? 'grant_a' : id === 'b' && row.runner !== 'none' ? 'rep_b_runner' : 'rep_b_authority';
      phases.push({ id: `say_${id}`, verb: 'say', line: row.receipts[choiceIds.indexOf(id)], channel: 'info', next: id === 'c' ? 'resolve_c' : next });
      if (id === 'a') {
        if (levied) {
          phases.push({ id: 'cost_a', verb: 'cost', amount: 30, reason: encounterId, next: 'grant_a' });
        }
        const amount = levied || UNPAID_ASSIST_SCENES.has(row.id) ? 0 : 30;
        phases.push({ id: 'grant_a', verb: 'grant', amount, reason: encounterId, next: 'rep_a' });
        phases.push({ id: 'rep_a', verb: 'rep', factionId: row.authority, delta: 2, reason: encounterId, next: 'resolve_a' });
      } else if (id === 'b' && row.runner !== 'none') {
        phases.push({ id: 'rep_b_runner', verb: 'rep', factionId: row.runner, delta: 1, reason: encounterId, next: 'rep_b_authority' });
        phases.push({ id: 'rep_b_authority', verb: 'rep', factionId: row.authority, delta: -1, reason: encounterId, next: 'resolve_b' });
      } else if (id === 'b') {
        phases.push({ id: 'rep_b_authority', verb: 'rep', factionId: row.authority, delta: -1, reason: encounterId, next: 'resolve_b' });
      }
      phases.push({ id: `resolve_${id}`, verb: 'resolve', outcome: id });
    }
    return phases;
  }
  const choices = choiceIds.map((id, i) => ({
    id, label: row.choices[i][0], playerLine: row.choices[i][1],
  }));
  let cast, phases;
  const spec = {
    id: encounterId, title, factionId: row.authority, start: 'spawn',
    get cast() { return cast ??= castMembers(); },
    choices, timeoutChoice: 'c',
    get phases() { return phases ??= buildPhases(); },
  };
  const trigger = {
    id: encounterId,
    tier: 'ambient',
    deck: 'civilian',
    weight: 1,
    zoneTypes: ZONE_TYPES,
    script: 'selfRegistered',
    fallbackScript: 'whisper',
    pressureCost: 6,
    cooldownS: 1200,
    proximity: true,
    rare: true,
    gates: { externalOnly: true },
  };
  const body = {
    shape: { situation: row.situation, place: row.place, twist: row.twist, actor: row.actor },
    livedVignette: true,
    ambientScene: true,
    sectorIds: row.sectors,
    noCombat: true,
    motive: 'lane_courtesy',
    engagementTrigger: 'hailed',
    title,
    primaryLine: row.hail,
    factionId: row.authority,
    choices,
    timeoutChoice: 'c',
    receipts: { a: row.receipts[0], b: row.receipts[1], c: row.receipts[2] },
  };
  return { spec, trigger: deepFreeze(trigger), body };
}
