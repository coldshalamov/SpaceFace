#!/usr/bin/env node
// Writes externalOnly lived-vignette encounter modules (orders 372+).
// A plain run is a dry run: it reports drift and writes nothing. Pass --write to
// regenerate, then run scripts/build-encounter-index.mjs.
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateEncounterShape } from '../src/data/encounters/shape.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIR = join(ROOT, 'src/data/encounters');

// Dry runs capture every emission instead of writing it, so the driver can report
// drift without touching a file. The sliced-emitter tests never set this flag and
// keep capturing through their writeFileSync stub.
let captureWrites = false;
const capturedWrites = new Map();
function writeOut(path, text) {
  if (captureWrites) { capturedWrites.set(path, text); return; }
  writeFileSync(path, text);
}
const ZONE_TYPES = [
  'civilian_core', 'trade_lane', 'patrol_corridor', 'border_checkpoint',
  'refinery_approach', 'mining_belt', 'colony', 'derelict_field',
  'outlaw_zone', 'radiation_field', 'nebula_fog', 'ambush_lane',
  'anomaly_deep', 'planetary_mass',
];

const MOTION = {
  hold_and_talk: 'hold',
  wedding_join: 'face',
  procession: 'creep',
  shift_relief: 'depart',
  argument: 'face',
  busker: 'orbit',
  search_pattern: 'weave',
  festival_orbit: 'orbit',
  strike_ring: 'ring',
  false_alarm: 'hold',
  customs_theater: 'face',
  race_loop: 'orbit',
  escort: 'creep',
  tow_prop: 'hold',
};

const ARCH = {
  mule_trader: 'mule_trader',
  faction_choir: 'choir_zealot',
  faction_reach: 'reaver_pirate',
  faction_scn: 'patrol_lawman',
  faction_vael: 'customs_cutter',
  faction_mts: 'mule_trader',
  faction_dmc: 'mule_trader',
  faction_free: 'mule_trader',
  faction_understory: 'mule_trader',
  faction_fulfillment: 'mule_trader',
  faction_archive: 'mule_trader',
  faction_pitborn: 'bruiser_brawler',
  faction_helix: 'patrol_lawman',
  faction_verge_layers: 'quiet_ghost',
  faction_quiet: 'quiet_ghost',
  patrol_lawman: 'patrol_lawman',
  choir_zealot: 'choir_zealot',
  reaver_pirate: 'reaver_pirate',
  bruiser_brawler: 'bruiser_brawler',
  quiet_ghost: 'quiet_ghost',
  customs_cutter: 'customs_cutter',
  wasp_swarmer: 'wasp_swarmer',
  none: 'mule_trader',
  corsair_raider: 'corsair_raider',
  lancer_sniper: 'lancer_sniper',
  pd_screen_escort: 'pd_screen_escort',
  field_anchor_controller: 'field_anchor_controller',
};

// The default encounter record repeats spec.choices verbatim; share the one array instead of
// writing the same choice copy twice (same strings, same order, no player-visible change).
function bodyText(body, spec, noShare = false) {
  if (noShare || JSON.stringify(body.choices) !== JSON.stringify(spec.choices)) return JSON.stringify(body, null, 2);
  const mark = '__SPEC_CHOICES__';
  return JSON.stringify({ ...body, choices: mark }, null, 2).replace(`"choices": "${mark}"`, 'choices: spec.choices');
}

function scene(order, file, id, grammar, verb, cast, title, voice, factionId, hail, choices, receipts, color, prop) {
  const [situation, place, twist, actor] = grammar.split('|');
  return {
    order, file, id, situation, place, twist, actor, verb, cast, title, voice, factionId, hail, choices, receipts, color, prop: prop || null,
  };
}

const C = (a, b, c) => [
  { id: 'a', label: a[0], playerLine: a[1] },
  { id: 'b', label: b[0], playerLine: b[1] },
  { id: 'c', label: c[0], playerLine: c[1] },
];

const SITUATION_TEXT = {
  toll: {
    hail: '${voice}: The ${noun} is due at ${placeLabel}. Pay, dispute, or keep moving.',
    choices: [
      ['Pay the count', '${voice}, I will pay for the ${noun} and take the marked lane.'],
      ['Ask for proof', 'Show me the ${noun} count before I enter ${placeLabel}.'],
      ['Leave the toll', 'I decline the ${noun}; clear my hull from ${placeLabel}.'],
    ],
    receipts: {
      a: 'Count cleared. The ${noun} crossed ${placeLabel} under your name.',
      b: 'Dispute logged. ${voice} kept the original count intact.',
      c: 'Declined. The ${noun} stays on their side of ${placeLabel}.',
    },
    color: [
      'The toll board has one number and three kinds of handwriting.',
      '${voice} counts the queue by hull, not by promise.',
    ],
  },
  patrol: {
    hail: '${voice}: Hold at ${placeLabel}. The ${noun} is not on your manifest.',
    choices: [
      ['Answer the scan', 'I am holding. Read the ${noun} against my manifest.'],
      ['File a question', 'Log the stop, ${voice}; I want the rule in writing.'],
      ['Leave the lane', 'I decline the scan. My hull is leaving ${placeLabel}.'],
    ],
    receipts: {
      a: 'Scan complete. The ${noun} remains in the same place.',
      b: 'Question filed. ${voice} has to answer it next shift.',
      c: 'You left. The patrol kept its route through ${placeLabel}.',
    },
    color: [
      'The patrol has one working lamp and no spare explanation.',
      '${voice} marks the stop before the scanner warms.',
    ],
  },
  hunt: {
    hail: '${voice}: We found the ${noun} trail crossing ${placeLabel}. Stay outside it.',
    choices: [
      ['Track the mark', 'I will follow the ${noun} trail, slow and outside your line.'],
      ['Share the bearing', 'Send me the last bearing before the mark went cold.'],
      ['Leave the search', 'I am not joining this hunt. Keep ${placeLabel} clear.'],
    ],
    receipts: {
      a: 'The mark held. Your bearing put the trail back together.',
      b: 'Bearing shared. ${voice} kept the original search lead.',
      c: 'You left. The ${noun} trail kept crossing ${placeLabel}.',
    },
    color: [
      'The search grid has a gap where the old beacon failed.',
      '${voice} reads each empty square before moving the scope.',
    ],
  },
  distress: {
    hail: '${voice}: A distress call names the ${noun} near ${placeLabel}. Answer or stand clear.',
    choices: [
      ['Answer the call', 'I have the ${noun} call. Send its last clean bearing.'],
      ['Hold a lamp', 'I can hold a lamp outside the caller’s approach.'],
      ['Leave the call', 'I cannot answer. Keep my hull clear of ${placeLabel}.'],
    ],
    receipts: {
      a: 'Call answered. The bearing stopped moving while you listened.',
      b: 'Lamp held. ${voice} took the caller through the marked gap.',
      c: 'You left. The ${noun} call stayed open on their board.',
    },
    color: [
      'The distress tone repeats on the same damaged second.',
      '${voice} leaves the rescue channel open after the call ends.',
    ],
  },
  salvage: {
    hail: '${voice}: The ${noun} came loose at ${placeLabel}. We have not called it scrap.',
    choices: [
      ['Secure the piece', 'I will secure the ${noun} before it hits the lane.'],
      ['Mark the owner', 'Put the last owner on record before anyone cuts metal.'],
      ['Leave the wreck', 'I will not claim it. Leave the ${noun} at ${placeLabel}.'],
    ],
    receipts: {
      a: 'Piece secured. The cut starts after the ownership mark.',
      b: 'Owner marked. ${voice} kept the saws cold for one shift.',
      c: 'You left it. The ${noun} remains loose at ${placeLabel}.',
    },
    color: [
      'Their salvage clamp has one tooth bent toward the wreck.',
      '${voice} tags loose mass before anyone brings a torch.',
    ],
  },
  trade: {
    hail: '${voice}: The ${noun} is the whole lot. ${placeLabel} has room to bargain.',
    choices: [
      ['Take the lot', 'I will take the ${noun} if the seal still reads clean.'],
      ['Change the terms', 'Cut the price or split the ${noun} across both holds.'],
      ['Pass the trade', 'No deal from me. Keep the ${noun} off my manifest.'],
    ],
    receipts: {
      a: 'Lot transferred. The seal stayed legible through the handoff.',
      b: 'Terms changed. ${voice} wrote the smaller number by hand.',
      c: 'You passed. Their ${noun} goes back under the tarp.',
    },
    color: [
      'The price is chalked on a panel that still has heat.',
      '${voice} weighs the seal before looking at the buyer.',
    ],
  },
  convoy: {
    hail: '${voice}: The ${noun} rides with this convoy through ${placeLabel}. Hold formation.',
    choices: [
      ['Take rear watch', 'I will take the rear and count every convoy lamp.'],
      ['Open a lane', 'I can clear the ${placeLabel} crossing for the last hull.'],
      ['Let them pass', 'I am not joining. Keep the ${noun} inside your formation.'],
    ],
    receipts: {
      a: 'Rear watch held. Every lamp came through in the same order.',
      b: 'Lane opened. The last hull passed without spending its reserve.',
      c: 'You let them pass. The ${noun} stayed in convoy.',
    },
    color: [
      'The convoy keeps one empty slot for a hull that never came.',
      '${voice} calls each lamp by position, not by name.',
    ],
  },
  claim: {
    hail: '${voice}: The ${noun} sits inside our claim at ${placeLabel}. Keep your cutter out.',
    choices: [
      ['Mark the boundary', 'I will mark the ${noun} face and leave your cutters room.'],
      ['Check the survey', 'Show me the survey pin before you call this ground yours.'],
      ['Leave the claim', 'I will not work it. Keep the ${noun} inside your line.'],
    ],
    receipts: {
      a: 'Boundary marked. Both cutter tracks stayed on their own side.',
      b: 'Survey checked. ${voice} added one pin where the line bends.',
      c: 'You left. The ${noun} face remains under their claim.',
    },
    color: [
      'The claim pins lean away from the deepest cut.',
      '${voice} counts a boundary by the gaps between markers.',
    ],
  },
  anomaly: {
    hail: '${voice}: The ${noun} signal repeats from ${placeLabel}. Do not answer its second voice.',
    choices: [
      ['Record the return', 'I will record one return and keep the transmitter closed.'],
      ['Compare the traces', 'Put the first ${noun} trace beside the newest return.'],
      ['Leave it unread', 'I will not answer. Leave the ${noun} signal alone.'],
    ],
    receipts: {
      a: 'Return recorded. The second voice arrived on the old timestamp.',
      b: 'Traces aligned. ${voice} found the same missing interval.',
      c: 'You left it unread. The signal stayed at ${placeLabel}.',
    },
    color: [
      'The instrument needle returns to zero one beat too late.',
      '${voice} keeps the receiver muted between each pass.',
    ],
  },
  wreck: {
    hail: '${voice}: The ${noun} is stamped on a wreck at ${placeLabel}. Do not cut yet.',
    choices: [
      ['Read the plate', 'I will read the ${noun} plate before anyone starts the tow.'],
      ['Hold the wreck', 'I can hold the wreck clear while you check the registry.'],
      ['Leave it drifting', 'I am leaving it here. Keep the ${noun} out of my route.'],
    ],
    receipts: {
      a: 'Plate read. The registry lists a shift, not a final owner.',
      b: 'Wreck held. The next registry pass can happen without drift.',
      c: 'You left it. The ${noun} keeps its slow turn at ${placeLabel}.',
    },
    color: [
      'The hull number stops halfway through the last digit.',
      '${voice} keeps the cutting torch pointed at the deck.',
    ],
  },
  yard: {
    hail: '${voice}: The ${noun} needs a hand at ${placeLabel}. The shift is already short.',
    choices: [
      ['Take the tool', 'I will take the ${noun} tool and finish the loose bracket.'],
      ['Call relief', 'Send the next shift before the yard light goes dark.'],
      ['Leave the shift', 'I cannot stay. Leave the ${noun} for the next crew.'],
    ],
    receipts: {
      a: 'Bracket seated. The work light held through the last turn.',
      b: 'Relief called. ${voice} kept the tool on the bench.',
      c: 'You left. The unfinished ${noun} stayed inside the yard line.',
    },
    color: [
      'The work light marks one empty station on the bench.',
      '${voice} records the tool before recording the delay.',
    ],
  },
  archive: {
    hail: '${voice}: The ${noun} carries a name at ${placeLabel}. Read it without adding one.',
    choices: [
      ['Read the name', 'I will read the ${noun} plate exactly as it is cut.'],
      ['Copy the record', 'Copy the shift mark too; names are not the whole record.'],
      ['Leave the plate', 'I will not alter it. Leave the ${noun} in the archive.'],
    ],
    receipts: {
      a: 'Name read once. The plate gives no second line.',
      b: 'Record copied. ${voice} left the blank field blank.',
      c: 'You left the plate. Its lettering stayed at ${placeLabel}.',
    },
    color: [
      'The archive keeps a space where a crew count should be.',
      '${voice} reads the date before reading the name.',
    ],
  },
  escort: {
    hail: '${voice}: Keep the ${noun} behind your drive through ${placeLabel}. No passing.',
    choices: [
      ['Take the lead', 'I will take the lead and keep the ${noun} in my wake.'],
      ['Cover the flank', 'I can cover the outside while your slow hull crosses.'],
      ['Leave the escort', 'I cannot escort this run. Keep the ${noun} on course.'],
    ],
    receipts: {
      a: 'Lead taken. The escorted hull kept its lamps behind yours.',
      b: 'Flank clear. No second signal followed the crossing.',
      c: 'You left. ${voice} kept the ${noun} on the marked course.',
    },
    color: [
      'The escort beacon has been taped over at the wrong end.',
      '${voice} checks the trailing lamp before calling the lead clear.',
    ],
  },
  puzzle: {
    hail: '${voice}: The ${noun} count fails at ${placeLabel}. Find which mark does not belong.',
    choices: [
      ['Check the first mark', 'I will check the ${noun} mark against the older count.'],
      ['Compare both books', 'Put both ledgers side by side and read the gap aloud.'],
      ['Leave it unsolved', 'I will not guess. Leave the ${noun} count open.'],
    ],
    receipts: {
      a: 'First mark checked. The mismatch begins one line below it.',
      b: 'Books compared. ${voice} found the same missing entry twice.',
      c: 'You left it open. The count still waits at ${placeLabel}.',
    },
    color: [
      'The answer is written in the part the clerk crossed out.',
      '${voice} keeps the pencil beside the blank, not the sum.',
    ],
  },
  wake: {
    hail: '${voice}: Your wake crossed the ${noun} marker at ${placeLabel}. Log it or clear it.',
    choices: [
      ['Log the crossing', 'I crossed the ${noun} marker. Put my hull on the record.'],
      ['Reset the marker', 'I can reset the buoy before another wake hits it.'],
      ['Leave the mark', 'I will not file it. Leave the ${noun} marker where it drifted.'],
    ],
    receipts: {
      a: 'Crossing logged. The wake line is now attached to your hull.',
      b: 'Marker reset. ${voice} watched its light settle back on bearing.',
      c: 'You left the mark. The ${noun} buoy drifted through ${placeLabel}.',
    },
    color: [
      'The buoy records the wake long after the water has gone quiet.',
      '${voice} checks the bearing before clearing the channel.',
    ],
  },
};

function renderText(template, values) {
  return template.replace(/\$\{(noun|voice|placeLabel)\}/g, (_, key) => values[key]);
}

// RC-13 — the two stock filler beats used to read identically in all ~195 vignettes.
// Keep a small authored shelf and pick by a stable hash of the vignette id: the output
// stays deterministic across regenerations and every scene still gets exactly one line.
const WORK_LINE_VARIANTS = [
  'Holding. The lane keeps its own clock.',
  'Still holding. Nobody here is paid by the minute.',
  'Holding. The work decides when it is done.',
  'We hold. Quiet engines, patient hands.',
  'Holding. The count finishes when it finishes.',
  'No hurry in this berth. Hold.',
];
const PLACE_COLOR_VARIANTS = [
  (noun, placeLabel) => `Boost all you like; ${placeLabel} keeps its own volume.`,
  (noun, placeLabel) => `The ${placeLabel} sounds the same at idle or at full burn.`,
  (noun, placeLabel) => `The noise in ${placeLabel} was running before your drive.`,
  (noun, placeLabel) => `The ${placeLabel} hums at one level. Your throttle is not it.`,
  (noun, placeLabel) => `Full burn changes the distance, not how ${placeLabel} sounds.`,
  (noun, placeLabel) => `Nobody in ${placeLabel} looks up for engine noise.`,
];
function pickVariant(seed, variants) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return variants[Math.abs(h) % variants.length];
}

// People who keep a place (livedWorldDirector pickStranger): the scene starts when the pilot flies
// within noticeR of the mark, once per save, and never from the dust lane. Each mark sits beside the
// line a pilot flies from the gate or the dock, on the thing the scene is about: Pip on the lane
// pin, the skiffs at the race gate, the picket on the Ceres seam, the lamp on the Forge approach.
const mark = (sectorId, x, z, minSimS = 0) => ({ sectorId, at: { x, z }, noticeR: 700, minSimS });
const STRANGERS = {
  cold_kettle: mark('sector_tethys_junction', 420, -180),
  relief_lamp: mark('sector_vesta_forge', -60, 60),
  tin_hymn: mark('sector_helios_prime', 215, -70, 900),
  dark_cones: mark('sector_ceres_belt', 1000, -540),
  skiff_saturday: mark('sector_tethys_junction', -450, 980),
};

const HAND = [
  scene(372, '372-the-kettle-hold.js', 'cold_kettle', 'trade|civilian_core|none|mule_trader', 'hold_and_talk', 2,
    'KETTLE HOLD', 'BRACK', 'faction_free',
    'BRACK: Kettle\'s on. Pass now, pass dry.',
    C(['Take the mug', 'I\'ll take the mug.'], ['Wave the slot through', 'The slot can move.'], ['Hold clear', 'I\'ll hold outside.']),
    { a: 'Neighbor for a minute. The kettle outranks the slot.', b: 'You waved them through. The kettle still sings.', c: 'You held clear. Weather, not a boarding.' },
    ['The mug is chipped on the station side.', 'Nobody files a kill for hot water.'], null),
  scene(373, '373-the-berth-vows.js', 'berth_vows', 'convoy|civilian_core|named|faction_choir', 'wedding_join', 3,
    'BERTH VOWS', 'CANTOR', 'faction_choir',
    'CANTOR: Two hulls. One berth. The Choir observes. Hold, or the lane does.',
    C(['Witness the berth', 'I witness the berth.'], ['Keep the lane clear', 'I\'ll keep the outside.'], ['Decline the circle', 'Not my vow.']),
    { a: 'Vow logged. The berth has two names for one shift.', b: 'The lane stayed a lane. The berth still married.', c: 'You declined. The circle closed without you.' },
    ['They asked for quiet thrust, not a sermon.', 'The berth number is painted twice.'], null),
  scene(374, '374-the-ash-casket.js', 'ash_casket', 'escort|civilian_core|none|faction_choir', 'procession', 3,
    'ASH CASKET', 'CANTOR', 'faction_choir',
    'CANTOR: No drive. Match burn. Do not pass inside the ash.',
    C(['Take the outside station', 'I\'ll take the outside station.'], ['Match and stay', 'Matching burn.'], ['Pass wide', 'Passing wide.']),
    { a: 'Ash arrives whole. You were the outside station.', b: 'You matched. The lane did not inhale it.', c: 'You passed wide. The casket kept its pace.' },
    ['The casket has no transponder, only a name tape.', 'Half burn is the whole courtesy.'], 'ASH CASKET'),
  scene(375, '375-the-name-plate.js', 'name_plate', 'anomaly|derelict_field|none|faction_archive', 'hold_and_talk', 1,
    'NAME PLATE', 'ARCHIVIST', 'faction_archive',
    'ARCHIVIST: The plate reads. The rock does not. Read, or leave the letters.',
    C(['Read JUNO', 'Reading JUNO.'], ['Copy the shift', 'Copying shift four.'], ['Leave the letters', 'Leaving the letters.']),
    { a: 'One name back in a mouth. JUNO, shift four.', b: 'The shift is copied. The rock stays mute.', c: 'Still only on metal.' },
    ['The plate is bolted where a beacon used to be.', 'Archive does not invent the missing crew.'], null),
  scene(376, '376-the-relief-lamp.js', 'relief_lamp', 'yard|refinery_approach|none|faction_dmc', 'shift_relief', 2,
    'RELIEF LAMP', 'FOREMAN', 'faction_dmc',
    'FOREMAN: Lamp\'s yours. Cone stays red till you say. I ain\'t staying for pretty.',
    C(['Take the lamp', 'Lamp\'s mine.'], ['Make them wait', 'Hold the cone.'], ['Fly the cone', 'I\'m through.']),
    { a: 'Relief owns the face. The red cone finally dies.', b: 'They waited. The cone stayed honest.', c: 'You flew it. The cone belongs to a stranger again.' },
    ['The offgoing hull is already unlatched.', 'Pretty is not a shift change.'], null),
  scene(377, '377-the-invoice-fight.js', 'invoice_fight', 'trade|trade_lane|none|faction_mts', 'argument', 2,
    'INVOICE FIGHT', 'DESK', 'faction_mts',
    'DESK: Your account is standing. His is not. He is in your shadow. Nothing personal.',
    C(['Certify the shadow', 'The shadow is his.'], ['Split the delay', 'Split the minute.'], ['Leave them on the clock', 'Not my invoice.']),
    { a: 'One account eats the minute. The shadow was certified.', b: 'The delay split. Both desks hate you politely.', c: 'You left. The clock kept both of them.' },
    ['Nothing personal is how MTS starts a fight.', 'The shadow is a real occlusion, not a metaphor.'], null),
  scene(378, '378-the-tin-hymn.js', 'tin_hymn', 'trade|civilian_core|none|faction_free', 'busker', 1,
    'TIN HYMN', 'PIP', 'faction_free',
    'PIP: No flag. I play the pin till somebody pays in filters or leaves.',
    C(['Drop filters', 'Filters for the pin.'], ['Listen one verse', 'One verse.'], ['Dark the channel', 'Dark it.']),
    { a: 'The pin keeps a song. Your filter count dropped.', b: 'One verse. No debt.', c: 'Only the chevron. The channel is dark.' },
    ['Free captains do not invoice a hymn.', 'The pin is a navigation mark, not a stage.'], null),
  scene(379, '379-the-loose-cat.js', 'loose_cat', 'distress|colony|none|faction_free', 'search_pattern', 2,
    'LOOSE CAT', 'NELL', 'faction_free',
    'NELL: Answers to none of us. We are temporary. She is not.',
    C(['Sweep the spar', 'Sweeping the spar.'], ['Post a bounty of fish', 'Fish on the board.'], ['Call it drifted', 'She drifted.']),
    { a: 'Visor-flash in a spar. The cat was never temporary.', b: 'A fish bounty. The colony will argue about the price.', c: 'A new rumor. No visor.' },
    ['Suit-orange, last seen on the greenhouse spar.', 'Do not call a tender. She bites tethers.'], null),
  scene(380, '380-the-harvest-orbit.js', 'harvest_orbit', 'convoy|colony|none|faction_choir', 'festival_orbit', 3,
    'HARVEST ORBIT', 'CANTOR', 'faction_choir',
    'CANTOR: One turn for the crop. Join the circle. Do not cut it.',
    C(['Join the circle', 'Joining.'], ['Orbit outside', 'Outside the circle.'], ['Cut through', 'Cutting through.']),
    { a: 'The crop got its turn. You were in the circle.', b: 'You orbited outside. The chord held.', c: 'A chord broken. The barge still turns, angrier.' },
    ['The crop is thin. The turn is not optional.', 'Cutting the circle is how feuds start here.'], null),
  scene(381, '381-the-dark-cones.js', 'dark_cones', 'claim|mining_belt|none|faction_dmc', 'strike_ring', 3,
    'DARK CONES', 'FOREMAN', 'faction_dmc',
    'FOREMAN: Cones dark on purpose. Ore stays. You cut it, you cut us.',
    C(['Hold outside', 'Holding outside.'], ['Carry water', 'I brought water.'], ['Cross a dark face', 'Crossing.']),
    { a: 'Faces stay uncut. You were not the incident.', b: 'Water across the dark. The strike drank.', c: 'You are the incident. The cones stay dark anyway.' },
    ['Work lamps are off. That is the picket.', 'Ore in the face is not abandoned. It is refused.'], null),
  scene(382, '382-the-skiff-saturday.js', 'skiff_saturday', 'patrol|colony|none|mule_trader', 'race_loop', 3,
    'SKIFF SATURDAY', 'HOLLIS', 'faction_free',
    'HOLLIS: No adults in the loop. Hold the outside.',
    C(['Marshal the can', 'I\'ll marshal the can.'], ['Time a lap', 'Timing one lap.'], ['Order it stopped', 'Stop the loop.']),
    { a: 'A can changes hands. Nobody files a kill.', b: 'You timed it. The winner already knew.', c: 'You ordered it stopped. They will do it tomorrow, wider.' },
    ['Three kid skiffs. One water-can buoy. No guns.', 'Adults in the loop become the hazard.'], null),
  scene(383, '383-the-boot-whistle.js', 'boot_whistle', 'distress|ambush_lane|none|faction_reach', 'false_alarm', 1,
    'BOOT WHISTLE', 'SLIP', 'faction_reach',
    'SLIP: Weigh-slip says distress. Boot says joke. Pick the real number.',
    C(['Kill the flash', 'Killing the flash.'], ['Log it false', 'Logging false.'], ['Search anyway', 'Searching anyway.']),
    { a: 'The boot stays. The number goes quiet.', b: 'Logged false. The drum keeps time.', c: 'You searched. The joke had no body in it.' },
    ['Red-white is a boot on a drum, not a hull breach.', 'Reach will not thank you for either choice.'], null),
  scene(384, '384-the-rehearsed-scan.js', 'rehearsed_scan', 'patrol|border_checkpoint|logic|faction_scn', 'customs_theater', 2,
    'REHEARSED SCAN', 'CLERK', 'faction_scn',
    'CLERK: Stand by. This verification is a drill. Ref 44-C still applies.',
    C(['Play the hull', 'Playing along.'], ['Ask who grades drills', 'Who grades this?'], ['Refuse the scene', 'Not your stage.']),
    { a: 'Drill signed. Your hold never opened.', b: 'The grader is a desk you will not meet. The drill still signed.', c: 'You refused. Ref 44-C noted a temperament.' },
    ['They already graded the boarding before you arrived.', 'Theater with a real reference number.'], null),
  scene(385, '385-the-courtesy-honk.js', 'courtesy_honk', 'wake|trade_lane|none|patrol_lawman', 'hold_and_talk', 2,
    'COURTESY HONK', 'WARD', 'faction_scn',
    'WARD: You were inside my number. I flashed. You did not. File, or don\'t.',
    C(['Trade flashes', 'Flashing back.'], ['File both', 'File both of us.'], ['Pretend no overlap', 'No overlap.']),
    { a: 'A horn instead of a report.', b: 'Two reports. The lane learns your name.', c: 'You pretended. The flash is still on their log.' },
    ['Two pins, one near-miss, no mines.', 'Courtesy is a flash, not a fine.'], null),
  scene(386, '386-the-twelve-degrees.js', 'twelve_degrees', 'trade|colony|none|faction_free', 'hold_and_talk', 2,
    'TWELVE DEGREES', 'NELL', 'faction_free',
    'NELL: They took the cans and the grade. Tea is hot. Air is not.',
    C(['Share heat', 'Sharing heat.'], ['Trade a can', 'One can.'], ['Drink and leave', 'Drinking. Leaving.']),
    { a: 'Someone sleeps warmer. The ring does not.', b: 'A can changed hands. Twelve degrees stays twelve.', c: 'You drank. The ring is still cold.' },
    ['Colony ring at twelve. The canisters are already gone.', 'Tea is not air. They know. They offer it anyway.'], null),
  scene(387, '387-the-variance-apron.js', 'variance_apron', 'puzzle|border_checkpoint|none|faction_helix', 'customs_theater', 1,
    'VARIANCE ON THE APRON', 'HX-04', 'faction_helix',
    'HX-04 — VARIANCE FILE OPEN. CREW IS DRINKING. BERTH IS NOT. NO ACTION REQUIRED.',
    C(['Initial the file', 'Initialed.'], ['Wait out the mug', 'I\'ll wait the mug.'], ['Depart unsigned', 'Departing unsigned.']),
    { a: 'The fine and the tea share a hand. You initialed.', b: 'The mug ended. The file noticed you waiting.', c: 'Unsigned. The variance remains open, which is its hobby.' },
    ['Helix does not raise its voice. The file does not blink.', 'No action required is not the same as nothing happened.'], null),
  scene(388, '388-the-file-closed.js', 'file_closed_crew', 'archive|patrol_corridor|none|faction_helix', 'procession', 2,
    'FILE CLOSED, CREW NOT', 'HX-19', 'faction_helix',
    'HX-19 — VARIANCE FILE CLOSED. CREW COUNT DOES NOT MATCH. DO NOT RESOLVE.',
    C(['Join the slow file', 'Joining the file.'], ['Name the missing', 'Naming the missing.'], ['Let it close wrong', 'Close it wrong.']),
    { a: 'You joined. Paper stays shut. A bunk does not.', b: 'You named them. The file did not reopen. The bunk did.', c: 'Closed wrong. Helix will keep the discrepancy as a souvenir.' },
    ['A closure parade whose headcount disagrees with the door.', 'Do not resolve is an order, not a mood.'], null),
  scene(389, '389-the-veil-walk.js', 'veil_walk', 'convoy|nebula_fog|none|faction_choir', 'procession', 3,
    'VEIL WALK', 'CANTOR', 'faction_choir',
    'CANTOR: The fog takes order. Half burn. Pass outside the voices.',
    C(['Escort the last voice', 'I have the last voice.'], ['Parallel outside', 'Paralleling.'], ['Jump the hymn', 'Jumping the hymn.']),
    { a: 'The verse exits the fog together.', b: 'You stayed outside the voices. They still made it.', c: 'One voice short. The fog kept a name.' },
    ['Pilgrims at half burn. The hymn is the formation.', 'Jumping a hymn is a kind of cut.'], null),
  scene(390, '390-the-wrong-berth.js', 'wrong_berth', 'distress|patrol_corridor|none|faction_scn', 'false_alarm', 1,
    'WRONG BERTH', 'CLERK', 'faction_scn',
    'CLERK: You are not the hull on this hail. Ref 44-C. State the hull you are.',
    C(['Correct the name', 'Correcting the name.'], ['Accept their hull', 'I\'ll wear their hull.'], ['Ignore the hail', 'Not my hull.']),
    { a: 'Their missing ship stays missing. You stay you.', b: 'You wore a name that is not yours. Ref 44-C enjoyed it.', c: 'Ignored. The hail keeps looking for a hull you are not.' },
    ['The hail wants a ship that docked yesterday.', 'Accepting their hull is how manifests rot.'], null),
];

// The third choice on wrong_berth was truncated in C() — fix by using full C above.
// Rebuild 390 properly below if length mismatches. Checked: C() needs 3 pairs.
// I passed only 2 to the last scene's C() by mistake. Fixing in a post step if needed.

function ambient(id, grammar, sectors, motion, authority, runner, voice, cast, hail, color, choices, receipts, prop = null) {
  const [situation, place, twist, actor] = grammar.split('|');
  return {
    id, situation, place, twist, actor, sectors, motion, authority, runner, voice, cast,
    hail, color, choices, receipts, prop,
  };
}

const AMBIENT = [
  ambient('fare_dodger_chase', 'patrol|trade_lane|named|faction_scn', ['sector_helios_prime'], 'chase', 'faction_scn', 'faction_free', 'WARD',
    [['mule_trader', 'faction_free', 'UNLICENSED SKIFF'], ['patrol_lawman', 'faction_scn', 'SCN PATROL']],
    'WARD: The Answering Buoy clocks one skiff skipping the harbour fee.',
    'It cuts the freight spine with the fee still unpaid.',
    [['Read the fee', 'I will back the patrol and settle the harbour fee.'], ['Wave it through', 'Let the skiff pass; the harbour can wait one run.'], ['Stay clear', 'I am staying clear; finish the crossing without me.']],
    ['Fee recorded. The skiff keeps its engine and its route.', 'The skiff cleared the spine before the buoy could answer.', 'You stayed out. The patrol kept counting hulls.']),
  ambient('claim_jump_run', 'claim|mining_belt|follow_on|faction_reach', ['sector_ceres_belt', 'sector_hyperion_cut', 'sector_rhea_cinder', 'sector_nereid_shoal'], 'chase', 'faction_dmc', 'faction_reach', 'FOREMAN',
    [['reaver_pirate', 'faction_reach', 'CLAIM JUMPER'], ['patrol_lawman', 'faction_dmc', 'DMC SEAM PATROL'], ['patrol_lawman', 'faction_dmc', 'DMC SEAM PATROL']],
    'FOREMAN: That ore left the Quarry Cathedral without a receipt.',
    'The seam is still loading while the claim mark runs.',
    [['Hold the claim', 'I will help the watch recover the stolen ore.'], ['Cover the jumper', 'I will keep the claim crew looking at the wrong seam.'], ['Leave the seam', 'I am leaving the belt to the crews already there.']],
    ['The watch logged the load. The seam remains open.', 'The jumper kept the ore and lost the clean bearing.', 'You left the claim crew to count the empty cradle.']),
  ambient('manifest_stop_and_search', 'patrol|border_checkpoint|player_echo|faction_scn', ['sector_tethys_junction', 'sector_dione_lane'], 'hold', 'faction_scn', 'faction_mts', 'CLERK',
    [['mule_trader', 'faction_mts', 'HAULER'], ['customs_cutter', 'faction_scn', 'CUSTOMS CUTTER']],
    'CLERK: Opened pod sits at the weigh; read the seal back.',
    'The pod lid is open. The manifest still calls it sealed.',
    [['Back the search', 'I will help customs match the pod to its manifest.'], ['Back the hauler', 'I will keep the cutter from turning a mismatch into seizure.'], ['Stay outside', 'I am not joining a count that has already started.']],
    ['Customs marked the pod opened. The hauler kept its berth.', 'The hauler left with the seal still in its own hand.', 'You watched the weigh slip change desks.'], 'OPENED POD'),
  ambient('press_gang_tow', 'escort|outlaw_zone|depth|faction_reach', ['sector_sker_haven', 'sector_kepler_scar'], 'tow', 'faction_free', 'faction_reach', 'SLIP',
    [['reaver_pirate', 'faction_reach', 'PRESS GANG TUG'], ['mule_trader', 'faction_free', 'PRESSED HAULER']],
    'SLIP: The Concealed Harbour can see this tow. Call it a transfer.',
    'The aft clamps are closed. Nobody aboard signed the release.',
    [['Cut the tow', 'I will help the hauler break free of that line.'], ['Look away', 'I will leave the Reach crew to finish its business.'], ['Keep your distance', 'I will keep clear of both hulls and their paperwork.']],
    ['The tow line went slack. The hauler kept its people.', 'The pirate kept the line and took the quiet approach.', 'You left the harbour to name the transfer.']),
  ambient('paperless_dash', 'trade|nebula_fog|literalized|faction_scn', ['sector_nyx_march', 'sector_eris_margin', 'sector_proteus_well', 'sector_eunomia_gulf'], 'chase', 'faction_scn', 'faction_quiet', 'CLERK',
    [['quiet_ghost', 'faction_quiet', 'PAPERLESS FREIGHT'], ['customs_cutter', 'faction_scn', 'CUSTOMS CUTTER']],
    'CLERK: Freight has no papers. The fog is not a stamp.',
    'The cutter reads the empty manifest into an empty channel.',
    [['Back the cutter', 'I will help customs take the unlisted freight.'], ['Clear a path', 'I will give the paperless hull one clean line into fog.'], ['Stay unlisted', 'I am not adding my name to somebody else’s manifest.']],
    ['The cutter got a bearing. The cargo stayed covered.', 'The ghost went into the fog with its hold shut.', 'You kept your name off the manifest.']),
  ambient('yard_tow', 'yard|refinery_approach|k1|faction_dmc', ['sector_ceres_belt', 'sector_vesta_forge', 'sector_charon_expanse', 'sector_hyperion_cut'], 'tow', 'faction_dmc', 'faction_free', 'FOREMAN',
    [['mule_trader', 'faction_dmc', 'TUG'], ['mule_trader', 'faction_dmc', 'DEAD HAULER']],
    'FOREMAN: Long Berth has a dead hull. One tow line is enough.',
    'The dead hauler is still carrying somebody else’s claim tag.',
    [['Clear the tow', 'I will get the dead hull into the yard intact.'], ['Claim salvage first', 'I will mark the salvage before that tow reaches the yard.'], ['Leave the tag', 'I will leave the claim crews to settle the hull.']],
    ['The tug reached the yard with its claim tag visible.', 'The salvage mark went on before the yard gate.', 'You left the hull between the tug and the yard.']),
  ambient('fresh_wreck_vultures', 'wreck|derelict_field|unique_wreck|faction_reach', ['sector_pallas_drift', 'sector_ashfall_reach', 'sector_kepler_scar', 'sector_io_reach'], 'vulture', 'faction_free', 'faction_reach', 'SLIP',
    [['reaver_pirate', 'faction_reach', 'VULTURE 1'], ['reaver_pirate', 'faction_reach', 'VULTURE 2'], ['reaver_pirate', 'faction_reach', 'VULTURE 3']],
    'SLIP: Fresh wreck. Reach cutters are already measuring the gaps.',
    'The beacon is still warm. The vultures have stopped pretending.',
    [['Protect the claim', 'I will hold the wreck clear until its owner answers.'], ['Back the cutters', 'I will leave the wreck to the Reach salvage crews.'], ['Keep clear', 'I will not enter a field where the claim is still warm.']],
    ['The owner kept the first claim on the beacon.', 'Reach marked three cuts and called the wreck open.', 'You stayed outside the wreck field.'], 'FRESH WRECK'),
  ambient('funeral_column', 'escort|civilian_core|admirers|faction_choir', ['sector_helios_prime', 'sector_veil_nebula', 'sector_phoebe_echo', 'sector_triton_wake'], 'column', 'faction_choir', 'none', 'CANTOR',
    [['choir_zealot', 'faction_choir', 'PILGRIM 1'], ['choir_zealot', 'faction_choir', 'PILGRIM 2'], ['choir_zealot', 'faction_choir', 'PILGRIM 3']],
    'CANTOR: The Candle Fleet held one dark place for this column.',
    'Three hulls keep the same distance from the empty fourth berth.',
    [['Hold the lane', 'I will keep the crossing clear until the column passes.'], ['Cross the column', 'I will cross their line before the dark berth closes.'], ['Wait outside', 'I will wait beyond the route and let them pass.']],
    ['The column crossed without changing its order.', 'The hymn broke once. The column kept its bearing.', 'You waited beyond the empty berth.']),
  ambient('fog_edge_wait', 'hunt|radiation_field|depth|faction_mts', ['sector_pallas_drift', 'sector_io_reach'], 'chase', 'faction_mts', 'faction_quiet', 'DESK',
    [['quiet_ghost', 'faction_quiet', 'PAPERLESS FREIGHT'], ['customs_cutter', 'faction_mts', 'MTS CUSTOMS CUTTER']],
    'DESK: Cutter holds the fog edge. One unlisted freight hull should arrive.',
    'The engines idle where the scan line loses its name.',
    [['Back the cutter', 'I will help customs hold the fog edge for inspection.'], ['Warn the runner', 'I will give the freight hull time to turn away.'], ['Stay quiet', 'I will keep this channel empty and my bearing clear.']],
    ['The cutter kept the edge and logged the empty approach.', 'The ghost turned before the scan line closed.', 'You left the fog to keep its own count.']),
  ambient('lane_racers', 'convoy|trade_lane|admirers|faction_mts', ['sector_dione_lane', 'sector_tethys_junction'], 'chase', 'faction_mts', 'faction_free', 'DESK',
    [['mule_trader', 'faction_free', 'RACER 1'], ['mule_trader', 'faction_free', 'RACER 2'], ['patrol_lawman', 'faction_mts', 'MTS PATROL']],
    'DESK: Two haulers have made the weigh a starting line.',
    'The patrol follows at a speed no freight invoice can explain.',
    [['Clear the lane', 'I will ask the racers to leave room for freight.'], ['Pick a hull', 'I will back the lead hauler through the next marker.'], ['Stay off course', 'I will keep my hull out of their race.']],
    ['The haulers opened one lane for the waiting freight.', 'One mule crossed first. The patrol kept the time.', 'You left the racers to their own marker.']),
  ambient('mail_through_crossfire', 'trade|ambush_lane|named|faction_free', ['sector_io_reach'], 'column', 'faction_free', 'faction_reach', 'MOSS',
    [['mule_trader', 'faction_free', 'COURIER 1'], ['mule_trader', 'faction_free', 'COURIER 2']],
    'MOSS: The Reach mail still runs; keep the packet on the marked bearing.',
    'The dock flag changed. The courier pouch did not.',
    [['Escort the mail', 'I will hold a clear lane for the couriers.'], ['Back the Reach', 'I will let the Reach keep the next bearing.'], ['Stay out', 'I will leave the packet to its own route.']],
    ['Both couriers carried the packet past the held dock.', 'The Reach took the lane. The mail kept moving.', 'You left the courier line unchanged.']),
  ambient('pilgrim_lamp_walk', 'wake|colony|follow_on|faction_choir', ['sector_veil_nebula', 'sector_sedna_dark', 'sector_phoebe_echo'], 'column', 'faction_choir', 'none', 'CANTOR',
    [['choir_zealot', 'faction_choir', 'PILGRIM 1'], ['choir_zealot', 'faction_choir', 'PILGRIM 2'], ['choir_zealot', 'faction_choir', 'PILGRIM 3']],
    'CANTOR: We walk the lamp line where the Veil loses its edges.',
    'Each hull leaves one measured length for the next.',
    [['Keep their passage', 'I will hold the lane while the lamp procession passes.'], ['Cross the line', 'I will cross their bearing before the last lamp fades.'], ['Wait beyond', 'I will wait beyond the procession and its lamps.']],
    ['The last lamp crossed without losing the first.', 'The line opened once, then closed behind your hull.', 'You waited beyond the measured wake.']),
  ambient('refuel_hookup', 'convoy|patrol_corridor|literalized|faction_mts', ['sector_pallas_drift', 'sector_nereid_shoal', 'sector_dione_lane'], 'face', 'faction_mts', 'faction_free', 'DESK',
    [['mule_trader', 'faction_mts', 'MTS TENDER'], ['mule_trader', 'faction_mts', 'FREE HAULER']],
    'DESK: Two hulls are coupled; the lamp-holder still has no shift.',
    'Fuel is moving through the line one quiet measure at a time.',
    [['Take the lamp', 'I will hold the work lamp while they finish refueling.'], ['Back the hauler', 'I will lend the free crew a clear line out.'], ['Leave them coupled', 'I will leave the fuel line to its own hands.']],
    ['The lamp stayed steady until the coupler went dry.', 'The free hauler left with its fuel line capped.', 'You left the two hulls facing each other.']),
  ambient('rescue_drill', 'distress|civilian_core|logic|faction_scn', ['sector_helios_prime'], 'tow', 'faction_scn', 'faction_free', 'WARD',
    [['patrol_lawman', 'faction_scn', 'SCN PATROL'], ['mule_trader', 'faction_scn', 'DRILL CAPSULE']],
    'WARD: Drill capsule under tow. The beacon is not a call for help.',
    'The capsule has a painted hatch and an empty rescue ledger.',
    [['Run the drill', 'I will help the patrol keep the capsule on its line.'], ['Free the tow', 'I will give the capsule a clear path out of the drill.'], ['Keep clear', 'I will leave the exercise to the crews in uniform.']],
    ['The capsule stayed on course. The drill ledger is still blank.', 'The capsule cleared the tow line without a rescue call.', 'You left the drill to finish without another witness.'], 'DRILL CAPSULE'),
  ambient('archive_record_tail', 'archive|anomaly_deep|depth|faction_archive', ['sector_orcus_shadow'], 'chase', 'faction_archive', 'faction_quiet', 'ARCHIVIST',
    [['quiet_ghost', 'faction_quiet', 'RECORD RUNNER'], ['choir_zealot', 'faction_archive', 'ARCHIVE WARDEN']],
    'ARCHIVIST: A stolen record is running. Its last byte names Orcus.',
    'The record skips the same second each time it turns.',
    [['Scan the runner’s bearing', 'I will pulse the runner for a bearing, not take the file.'], ['Decline the scan and withdraw', 'I will leave this file unread and withdraw from both hulls.'], ['Leave the file', 'I will not take custody of a moving record.']],
    ['Your scanner obtained the runner’s bearing. The file remains aboard, still incomplete.', 'You withdrew without scanning the runner. The file and pursuit remain unresolved.', 'You left the record running into the dark.']),
  ambient('fissure_haul_out', 'salvage|anomaly_deep|k1|faction_free', ['sector_haumea_rift'], 'tow', 'faction_free', 'none', 'MOSS',
    [['mule_trader', 'faction_free', 'FISSURE TUG'], ['mule_trader', 'faction_free', 'DEAD HAULER']],
    'MOSS: Fissure haul is moving. Keep the second hull clear of the seam.',
    'The tow line has one clean pull left before the fissure shifts.',
    [['Guard the line', 'I will keep the haul clear until both hulls are out.'], ['Mark the salvage', 'I will mark the load before it clears the fissure.'], ['Stay above', 'I will keep outside the seam and let them work.']],
    ['Both hulls cleared the fissure with the line still attached.', 'The salvage mark stayed on the load through the pull.', 'You kept above the seam until the tow passed.']),
  // ── Row 540 thin-sector appends ── one 04 set piece per thin sector on the default route.
  ambient('scorched_convoy', 'convoy|ambush_lane|depth|faction_dmc', ['sector_rhea_cinder'], 'column', 'faction_dmc', 'faction_reach', 'DISPATCH',
    [['mule_trader', 'faction_dmc', 'SCORCHED HAULER'], ['mule_trader', 'faction_dmc', 'SCORCHED HAULER'], ['reaver_pirate', 'faction_reach', 'LANE RAIDER']],
    'DISPATCH: Hot lot crossing the thin lane; the cinder crews count every lamp.',
    'The ore is still warm. The ambush line already knows the schedule.',
    [['Ride the rear lamp', 'I will ride the rear lamp until the lot clears the thin lane.'], ['Back the raiders', 'I will let the lane take its percentage and hold the escort\'s attention.'], ['Let the lane eat', 'I am not buying a share of a hot convoy.']],
    ['The lot reached the yard still glowing. Dispatch logged your lamp.', 'The raiders came away lighter than they planned; the convoy kept its order.', 'You left the lane to take its percentage.'], 'SCORCHED ORE SLED'),
  ambient('no_weapons_brawl', 'ambush|outlaw_zone|literalized|faction_pitborn', ['sector_kepler_scar'], 'ring', 'faction_pitborn', 'faction_reach', 'CALLER',
    [['bruiser_brawler', 'faction_pitborn', 'RING BRAWLER'], ['bruiser_brawler', 'faction_pitborn', 'RING BRAWLER'], ['reaver_pirate', 'faction_reach', 'YARD WATCH']],
    'CALLER: No guns in the ring — rocks are legal. Place your count before the throw.',
    'Two hulls are circling a crate mid-air; the yard watch pretends not to count.',
    [['Back the underhull', 'I will put my count on the smaller brawler.'], ['Back the yard', 'I will back the watch and call the ring closed.'], ['Watch the throw', 'I am staying outside the ring until the crate lands.']],
    ['The underhull took the count. The crate never touched a hull.', 'The watch cleared the ring; the brawlers kept their rocks.', 'You watched. The crate is still turning.'], 'THROWN CRATE'),
  ambient('wake_draft', 'wake|anomaly_deep|named|faction_vael', ['sector_triton_wake'], 'creep', 'faction_vael', 'faction_archive', 'SURVEYOR',
    [['customs_cutter', 'faction_vael', 'WAKE WARDEN'], ['mule_trader', 'faction_archive', 'ARCHIVE READER']],
    'SURVEYOR: The wake still reads as a wake. Ride the line slow — the readings like slow.',
    'Something huge passed here once; the instrument needle has not finished agreeing.',
    [['Ride the draft', 'I will ride the wake line at the warden\'s pace.'], ['Hold the lab\'s bearing', 'I will keep a fix on the field lab while the survey passes.'], ['Leave the trail', 'I am not riding a wake that is still departing.']],
    ['The survey logged one clean pass; the wake kept its reading.', 'The lab\'s bearing held. The warden logged your patience.', 'You left the wake to whoever passed first.'], 'WAKE BUOY'),
  ambient('compost_run', 'salvage|derelict_field|named|faction_understory', ['sector_eunomia_gulf'], 'tow', 'faction_understory', 'faction_vael', 'STEWARD',
    [['mule_trader', 'faction_understory', 'COMPOST HAULER'], ['customs_cutter', 'faction_vael', 'BOARD HULL']],
    'STEWARD: Compost sled runs before the licence clock lapses. The board hull is watching.',
    'Wreck-grown gardens do not wait on paperwork. The stamp does not wait on gardens.',
    [['Escort the sled', 'I will keep the compost sled moving until the stamp clears.'], ['Slow the board', 'I will give the board hull a form to read while the sled runs.'], ['Stay off the row', 'I am not standing between a sled and its licence clock.']],
    ['The sled reached the garden row inside the licence window.', 'The board hull read the form twice. The sled made its row.', 'You left the clock to the board and the sled to the row.'], 'COMPOST SLED'),
  ambient('sweep_window', 'patrol|ambush_lane|literalized|faction_quiet', ['sector_eris_margin'], 'weave', 'faction_quiet', 'faction_scn', 'LOOKOUT',
    [['quiet_ghost', 'faction_quiet', 'MARGIN RUNNER'], ['customs_cutter', 'faction_scn', 'SWEEP CUTTER']],
    'LOOKOUT: The weir sweeps this lane on a count. Cross on the gap, not on the bell.',
    'A runner holds at the fence post, reading the sweep like a timetable.',
    [['Call the gap', 'I will count the sweep with the runner and call the crossing gap.'], ['Flag the runner', 'I will give the cutter one more hull to read.'], ['Keep your count', 'I am not sharing my count with either side of the weir.']],
    ['The runner crossed on your count. The sweep read an empty lane.', 'The cutter got one more bearing. The margin kept its count.', 'You kept your count. The weir kept its schedule.'], 'FENCE POST'),
  ambient('dead_drop_lift', 'trade|ambush_lane|depth|faction_quiet', ['sector_nyx_march'], 'hold', 'faction_quiet', 'faction_scn', 'NINEOLA',
    [['quiet_ghost', 'faction_quiet', 'DROP RUNNER'], ['customs_cutter', 'faction_scn', 'CUSTOMS CUTTER']],
    'NINEOLA: The drop is sealed. One lift, one look away, and the march forgets it happened.',
    'A runner hangs on the drop while the cutter\'s sweep comes around.',
    [['Cover the lift', 'I will hold a line between the runner and the sweep.'], ['Nudge the cutter', 'I will give the cutter the runner\'s bearing.'], ['Fly past it', 'I saw nothing; the drop keeps its own silence.']],
    ['The lift went clean. The march forgot on schedule.', 'The cutter read the runner off the drop. The crate stayed sealed.', 'You flew past. The march kept its own ledger.'], 'SEALED CRATE'),
  ambient('flock_pass', 'wreck|anomaly_deep|logic|faction_verge_layers', ['sector_orcus_shadow'], 'column', 'faction_archive', 'faction_vael', 'ARCHIVIST',
    [['mule_trader', 'faction_archive', 'FLOCK READER'], ['customs_cutter', 'faction_vael', 'SHADOW WARDEN']],
    'ARCHIVIST: The flock is passing. Whatever herded it still counts the strays.',
    'A ring of dead hulls turns around nothing; the count comes out even anyway.',
    [['Log the strays', 'I will help the archive count the strays back into the flock.'], ['Hold the corridor', 'I will hold the warden\'s corridor clear while the flock passes.'], ['Keep the dim', 'I am not scanning a flock that counts itself.']],
    ['The archive has a count. The strays rejoined on the next pass.', 'The corridor held. The warden logged your patience.', 'You kept the dim. The flock kept its number.'], 'DEBRIS FLOCK'),
  ambient('struck_bell', 'anomaly|mining_belt|admirers|faction_choir', ['sector_phoebe_echo'], 'orbit', 'faction_choir', 'faction_vael', 'CANTOR',
    [['choir_zealot', 'faction_choir', 'BELL KEEPER'], ['choir_zealot', 'faction_choir', 'BELL KEEPER'], ['customs_cutter', 'faction_vael', 'VAEL OBSERVER']],
    'CANTOR: The garden answers one struck stone at a time. Throw low, and in order.',
    'The crystal spires ring when anything moves; the keepers are tuning for a song nobody finished.',
    [['Strike the low bell', 'I will throw at the low spire on the keeper\'s count.'], ['Hold the observer\'s fix', 'I will hold the observer\'s bearing while the bells answer.'], ['Leave the song', 'I am not the hand this song is waiting for.']],
    ['The low bell answered in order. The keepers marked your count.', 'The observer\'s trace held. The song stayed unfinished, but written.', 'You left the garden to the keepers and the ringing.'], 'SINGING CRYSTAL'),
];

function assertScenes(list) {
  const ids = new Set();
  const keys = new Set();
  const orders = new Set();
  for (const row of list) {
    if (ids.has(row.id)) throw new Error(`dup id ${row.id}`);
    ids.add(row.id);
    const key = `${row.situation}|${row.place}|${row.twist}|${row.actor}`;
    if (keys.has(key)) throw new Error(`dup grammar ${key}`);
    keys.add(key);
    if (orders.has(row.order)) throw new Error(`dup order ${row.order}`);
    orders.add(row.order);
    if (!ARCH[row.actor]) throw new Error(`no arch for ${row.actor}`);
    if (!MOTION[row.verb]) throw new Error(`no motion ${row.verb}`);
    if (!row.choices || row.choices.length < 2) throw new Error(`choices ${row.id}`);
    validateEncounterShape({
      situation: row.situation,
      place: row.place,
      twist: row.twist,
      actor: row.actor,
    }, row.id);
  }
}

// Fix scene 390 if it was built short — reconstruct choices to 3.
{
  const row = HAND[HAND.length - 1];
  if (row.id === 'wrong_berth' && row.choices.length < 3) {
    row.choices = C(
      ['Correct the name', 'Correcting the name.'],
      ['Accept their hull', 'I\'ll wear their hull.'],
      ['Ignore the hail', 'Not my hull.'],
    );
  }
}

function moreScenes(startOrder, usedKeys) {
  const places = ['civilian_core', 'trade_lane', 'patrol_corridor', 'border_checkpoint', 'refinery_approach', 'mining_belt', 'colony', 'derelict_field', 'outlaw_zone', 'radiation_field', 'nebula_fog', 'ambush_lane', 'anomaly_deep', 'planetary_mass'];
  const situations = ['toll', 'patrol', 'hunt', 'distress', 'salvage', 'trade', 'convoy', 'claim', 'anomaly', 'wreck', 'yard', 'archive', 'escort', 'puzzle', 'wake'];
  const twists = ['none', 'named', 'k1', 'depth', 'logic', 'literalized', 'admirers', 'follow_on'];
  const actors = ['faction_choir', 'faction_free', 'faction_dmc', 'faction_archive', 'faction_helix', 'faction_pitborn', 'faction_understory', 'faction_fulfillment', 'faction_vael', 'faction_scn', 'faction_mts', 'faction_reach', 'faction_verge_layers', 'mule_trader', 'patrol_lawman', 'choir_zealot', 'none'];
  const verbs = ['hold_and_talk', 'procession', 'argument', 'busker', 'search_pattern', 'festival_orbit', 'strike_ring', 'false_alarm', 'customs_theater', 'race_loop', 'shift_relief', 'escort', 'wedding_join', 'tow_prop'];
  const voices = {
    faction_choir: 'CANTOR', faction_free: 'NELL', faction_dmc: 'FOREMAN', faction_archive: 'ARCHIVIST',
    faction_helix: 'HX-12', faction_pitborn: 'PIT', faction_understory: 'SABLE', faction_fulfillment: 'DISPATCH',
    faction_vael: 'VAEL', faction_scn: 'CLERK', faction_mts: 'DESK', faction_reach: 'SLIP',
    faction_verge_layers: 'VERGE', mule_trader: 'MOSS', patrol_lawman: 'WARD', choir_zealot: 'CANTOR', none: 'BUOY',
  };
  const nouns = ['kettle', 'casket', 'stamp', 'boot', 'gasket', 'sled', 'hymn', 'cone', 'satchel', 'ribbon', 'plaque', 'scoop', 'filter', 'visor', 'addendum', 'cradle', 'lamp', 'puck', 'tag', 'can', 'winch', 'bell', 'manifest', 'shade', 'slot', 'spar', 'dent', 'gel', 'pin', 'ash'];
  const out = [];
  let order = startOrder;
  // Cap is 176. Walking place-outermost spends that cap on civilian_core and
  // trade_lane and never reaches a mining belt. Bucket first, then zip so every
  // place gets a turn before any place gets a second helping.
  const buckets = places.map(() => []);
  for (let p = 0; p < places.length; p++) {
    for (let slot = 0; slot < situations.length; slot++) {
      const place = places[p];
      const situation = situations[(slot + p) % situations.length];
      let candidate = null;
      for (let rotation = 0; rotation < actors.length * twists.length; rotation++) {
        const actor = actors[(p * 7 + slot * 5 + rotation) % actors.length];
        const twist = twists[(p * 5 + slot * 3 + Math.floor(rotation / actors.length)) % twists.length];
        const key = `${situation}|${place}|${twist}|${actor}`;
        if (usedKeys.has(key)) continue;
        candidate = { place, situation, actor, twist, key };
        usedKeys.add(key);
        break;
      }
      if (!candidate) throw new Error(`no unused grammar for ${situation}|${place}`);
      buckets[p].push(candidate);
    }
  }
  const cursor = buckets.map(() => 0);
  let progressed = true;
  while (out.length < 176 && progressed) {
    progressed = false;
    for (let p = 0; p < places.length; p++) {
      if (out.length >= 176) break;
      const picked = buckets[p][cursor[p]];
      if (!picked) continue;
      cursor[p] += 1;
      progressed = true;
      const { place, situation, actor, twist, key } = picked;
      const verb = verbs[(order + place.length) % verbs.length];
      const voice = voices[actor] || 'CREW';
      const noun = nouns[order % nouns.length];
      const id = `lived_${place}_${situation}_${actor}_${twist}`.replace(/faction_/g, '').slice(0, 72);
      const title = `${noun.toUpperCase()} ON THE ${place.replace(/_/g, ' ').toUpperCase()}`;
      const placeLabel = place.replace(/_/g, ' ');
      const text = SITUATION_TEXT[situation];
      if (!text) throw new Error(`no situation text for ${situation}`);
      const values = { noun, voice, placeLabel };
      const hail = voice.startsWith('HX')
        ? `${voice} — VARIANCE FILE OPEN. ${noun.toUpperCase()} IS IN THE LANE. NO ACTION REQUIRED.`
        : renderText(text.hail, values);
      const factionId = actor.startsWith('faction_') ? actor : 'faction_free';
      out.push(scene(
        order,
        `${order}-${id.replace(/_/g, '-').slice(0, 48)}.js`.replace(/--+/g, '-'),
        id,
        key,
        verb,
        verb === 'busker' || verb === 'false_alarm' || verb === 'tow_prop' ? 1 : 2,
        title,
        voice,
        factionId,
        hail,
        C(...text.choices.map(([label, playerLine]) => [
          renderText(label, values),
          renderText(playerLine, values),
        ])),
        Object.fromEntries(Object.entries(text.receipts)
          .map(([choice, receipt]) => [choice, renderText(receipt, values)])),
        [
          ...text.color.map((line) => renderText(line, values)),
          `The ${noun} has a serial someone still loves.`,
          pickVariant(id, PLACE_COLOR_VARIANTS)(noun, placeLabel),
        ],
        verb === 'tow_prop' || verb === 'procession' ? noun.toUpperCase() : null,
      ));
      order += 1;
    }
  }
  return out;
}

// RC-16 — the pre-offer beat used to run 25–35 s of silent motion before the choice
// appeared. Cap the total timed orbit before 'offer' at ten seconds: a short move,
// one-beat pauses between color lines, and the work beat takes whatever is left.
const PRE_OFFER_BUDGET_S = 10;
const MOVE_S = 2;
const COLOR_PAUSE_S = 1;
// RC-14 — a toll is a debit: "Pay the count" charges the count instead of granting it.
const TOLL_CR = 36;

// SEED-PC-08 — one generated choice opens only when the hull has the named hardware.
// The interpreter hides it; this stamp is what a regen writes onto that scene.
const HARDWARE_CHOICE = Object.freeze({
  twelve_degrees: Object.freeze({ id: 'a', requires: Object.freeze({ module: 'mod_heat_lure_s' }) }),
});

// ── RC-459: the thirty curated, physically gated lived vignettes ─────────────────────────
// Each recipe names ordered physical work for choice a (steps the interpreter's `await`
// verb evaluates), the sponsor cost/meet for b, and the decline-depart for c. Copy is
// built per scene from the real noun/voice/place so no two scenes transmit the same line.
const RC459_REWARDS = {
  patrol: [0, 18], hunt: [42, 24], distress: [60, 30], salvage: [54, 24], trade: [36, 18],
  convoy: [48, 24], claim: [42, 24], anomaly: [48, 30], wreck: [54, 24], yard: [48, 24],
  archive: [24, 18], escort: [48, 24], puzzle: [36, 24], wake: [18, 12],
};

// Physical step sets, keyed by recipe kind. Role names are the generated cast roles
// (hull_0..hull_n) plus 'prop'; the interpreter resolves them against live.ids.
const RC459_STEPS = {
  tow_settle: [
    { kind: 'latched' }, { kind: 'displaced', dist: 120 }, { kind: 'released' },
    { kind: 'parked', at: 'hull_0', dist: 30, maxSpeed: 3, holdS: 3 },
  ],
  tow_clear: [
    { kind: 'latched' }, { kind: 'displaced', dist: 120 }, { kind: 'released' },
    { kind: 'settled', maxSpeed: 5, holdS: 2 },
  ],
  relay: [
    { kind: 'latched' }, { kind: 'displaced', dist: 120 },
    { kind: 'near', subject: 'prop', of: 'hull_0', dist: 60 },
    { kind: 'near', subject: 'prop', of: 'hull_1', dist: 60 },
    { kind: 'released' }, { kind: 'settled', maxSpeed: 5, holdS: 2 },
  ],
  park_tight: [
    { kind: 'latched' }, { kind: 'displaced', dist: 120 }, { kind: 'released' },
    { kind: 'parked', at: 'hull_0', dist: 20, maxSpeed: 2, holdS: 4 },
  ],
  clear_scav: [
    { kind: 'latched' }, { kind: 'displaced', dist: 120 },
    { kind: 'clearOfActors', of: ['hull_0', 'hull_1'], dist: 180 },
    { kind: 'released' }, { kind: 'settled', maxSpeed: 5, holdS: 2 },
  ],
  deliver_second: [
    { kind: 'latched' }, { kind: 'displaced', dist: 120 },
    { kind: 'released' }, { kind: 'parked', at: 'hull_1', dist: 30, maxSpeed: 3, holdS: 3 },
  ],
  match_lead: [
    { kind: 'formation', of: 'hull_0', min: 60, max: 180, holdS: 8, leaderProgress: 100 },
  ],
  trail: [
    { kind: 'trail', of: 'hull_0', min: 60, max: 180, holdS: 6, maxRelSpeed: 8, leaderProgress: 100 },
  ],
  gap_formation: [
    { kind: 'gapCross', of: ['hull_0', 'hull_1'], within: 60 },
    { kind: 'formation', of: 'hull_0', min: 60, max: 180, holdS: 8, leaderProgress: 100 },
  ],
  visit_ab: [{ kind: 'visit', of: 'hull_0' }, { kind: 'visit', of: 'hull_1' }],
  visit_aba: [{ kind: 'visit', of: 'hull_0' }, { kind: 'visit', of: 'hull_1' }, { kind: 'visit', of: 'hull_0' }],
  sides: [{ kind: 'oppositeSides', of: 'hull_0', min: 100, max: 160, travel: 120 }],
  inspect: [{ kind: 'meet', of: 'hull_0', dist: 60, maxSpeed: 5, holdS: 2 }],
  strain: [
    { kind: 'latched' }, { kind: 'strained', loadMin: 0.35, holdS: 2 }, { kind: 'released' },
  ],
  toll_pass: [{ kind: 'oppositeSides', of: 'hull_0', min: 100, max: 160, travel: 120 }],
  toll_weight: [
    { kind: 'latched' }, { kind: 'displaced', dist: 120 }, { kind: 'released' },
    { kind: 'settled', maxSpeed: 5, holdS: 2 },
  ],
};

// Prop placement is part of the physical ask, not decoration: a towed prop starts far
// enough out that hauling it to the receiver — the exact route the instruction names —
// clears the 120-WU displacement bar before the park/settle window can open (~197 WU
// from hull_0). A salvage prop starts inside the scavengers' own zone so "drag it clear"
// is real work; a strain prop stays on the hook beside the hail (it has no drag ask).
const PROP_TOW_OFFSET = Object.freeze({ dx: 170, dz: -100 });
const PROP_SCAV_OFFSET = Object.freeze({ dx: 40, dz: -20 });
const PROP_HOOK_OFFSET = Object.freeze({ dx: 54, dz: -28 });
const RC459_PROP_OFFSETS = {
  tow_settle: PROP_TOW_OFFSET,
  tow_clear: PROP_TOW_OFFSET,
  relay: PROP_TOW_OFFSET,
  park_tight: PROP_TOW_OFFSET,
  clear_scav: PROP_SCAV_OFFSET,
  deliver_second: PROP_TOW_OFFSET,
  strain: PROP_HOOK_OFFSET,
  toll: PROP_TOW_OFFSET,
};

// order → recipe. keepMotion where the cast still moves (escort/procession verbs);
// cast: 3 where the recipe needs a second hull and the scene only spawned one.
const RC459_RECIPES = {
  401: { kind: 'tow_settle', prop: true },
  402: { kind: 'visit_ab', cast: 2 },
  403: { kind: 'match_lead', keepMotion: true },
  404: { kind: 'visit_aba', cast: 2 },
  405: { kind: 'inspect' },
  406: { kind: 'trail', keepMotion: true },
  407: { kind: 'tow_clear', prop: true },
  408: { kind: 'tow_settle', prop: true },
  409: { kind: 'relay', prop: true, cast: 2 },
  410: { kind: 'gap_formation', cast: 2, keepMotion: true },
  411: { kind: 'park_tight', prop: true },
  412: { kind: 'sides' },
  413: { kind: 'clear_scav', cast: 2, prop: true },
  414: { kind: 'relay', prop: true, cast: 2 },
  415: { kind: 'visit_aba', cast: 2 },
  416: { kind: 'trail', keepMotion: true },
  417: { kind: 'strain', prop: true },
  418: { kind: 'park_tight', prop: true },
  419: { kind: 'visit_ab', cast: 2 },
  420: { kind: 'tow_clear', prop: true },
  421: { kind: 'relay', prop: true, cast: 2 },
  422: { kind: 'strain', prop: true },
  423: { kind: 'match_lead', keepMotion: true },
  424: { kind: 'park_tight', prop: true },
  425: { kind: 'sides' },
  426: { kind: 'deliver_second', cast: 2, prop: true },
  427: { kind: 'park_tight', prop: true },
  428: { kind: 'inspect' },
  429: { kind: 'gap_formation', cast: 2, keepMotion: true },
  536: { kind: 'toll', prop: true },
};

// Per-kind physical instruction (work_line), choice labels, player lines, and receipts.
// ${noun}, ${voice}, ${placeLabel}, ${aCost}, ${bCost} are filled per scene — every
// transmitted string names the actual work, the actual price, and the scene's own place,
// so no two curated vignettes transmit the same line.
const RC459_COPY = {
  tow_settle: {
    instruction: '${voice}: Tether the ${noun} and haul it to the receiver hull — a hundred-twenty of drag before you let go — then cut it quiet, under three, held a three-count, inside thirty.',
    aLabel: 'Tow the ${noun} to the receiver',
    aLine: 'I will put my line on the ${noun} and settle it at the receiver hull myself.',
    aReceipt: 'The ${noun} came in on your line and rests inside thirty of the receiver at ${placeLabel}.',
  },
  tow_clear: {
    instruction: '${voice}: Line on the ${noun}. Drag it past the hundred-twenty mark, then cut it quiet — under five, held a two-count, when the line comes off.',
    aLabel: 'Drag the ${noun} clear of the lane',
    aLine: 'Line on the ${noun} — I pull it a hundred-twenty out of the ${placeLabel} lane and cut it quiet.',
    aReceipt: 'The ${noun} drifted a hundred-twenty clear of its berth at ${placeLabel} and settled on its own.',
  },
  relay: {
    instruction: '${voice}: Carry the ${noun} a hundred-twenty on the line — inside sixty of our hull first, then inside sixty of the far hull, in that order. Let go under five, held a two-count.',
    aLabel: 'Relay the ${noun} past both hulls',
    aLine: 'I carry the ${noun} past your hull, then the far one — in that order — and let go dead slow.',
    aReceipt: 'The ${noun} passed both hulls in order and rests loose at ${placeLabel}.',
  },
  park_tight: {
    instruction: '${voice}: Tow the ${noun} over — a hundred-twenty of drag — and park it inside twenty of the receiver, under two for a four-count.',
    aLabel: 'Park the ${noun} beside the receiver',
    aLine: 'I set the ${noun} inside twenty of your receiver hull and hold it dead slow for the count.',
    aReceipt: 'The ${noun} sits parked inside twenty of the receiver at ${placeLabel}, delivered dead slow.',
  },
  clear_scav: {
    instruction: '${voice}: The ${noun} sits inside the scavengers\' ring. Drag it a hundred-eighty clear of both their hulls — a hundred-twenty of line work at least — release, settle under five for a two-count.',
    aLabel: 'Haul the ${noun} clear of both hulls',
    aLine: 'I drag the ${noun} a hundred-eighty off both scavenger hulls and leave it settled.',
    aReceipt: 'The ${noun} rests a hundred-eighty clear of both scavenger hulls at ${placeLabel}.',
  },
  deliver_second: {
    instruction: '${voice}: The ${noun} goes to the second hull, not ours — a hundred-twenty of haul. Tow it there, release, park it inside thirty, under three for a three-count.',
    aLabel: 'Deliver the ${noun} to the second hull',
    aLine: 'The ${noun} berths at the second hull — I tow it there and park it inside thirty.',
    aReceipt: 'The ${noun} is parked inside thirty of the second hull at ${placeLabel} — the first kept its hands off.',
  },
  match_lead: {
    instruction: '${voice}: Hold station sixty to a hundred-eighty off our bow, an eight-count, while we make a hundred on the lead.',
    aLabel: 'Match the lead through ${placeLabel}',
    aLine: 'I hold station off your bow while your lead makes its hundred through ${placeLabel}.',
    aReceipt: 'You held station off the lead for the whole hundred it made at ${placeLabel}.',
  },
  trail: {
    instruction: '${voice}: Fall in behind our wake — sixty to a hundred-eighty, within eight of our pace, a six-count, while the lead makes its hundred.',
    aLabel: 'Take the wake station behind the lead',
    aLine: 'I fall in behind your wake at matched speed and hold it for the six-count through ${placeLabel}.',
    aReceipt: 'You rode the wake station behind the lead while it made its hundred at ${placeLabel}.',
  },
  gap_formation: {
    instruction: '${voice}: Thread the gap between the two escort hulls — through the middle sixty — then hold station sixty to a hundred-eighty off the lead, an eight-count, while it makes a hundred.',
    aLabel: 'Thread the escort gap, then hold formation',
    aLine: 'I cross between the escort pair and hold formation off your lead through ${placeLabel}.',
    aReceipt: 'You threaded the gap between the escorts and held formation off the lead at ${placeLabel}.',
  },
  visit_ab: {
    instruction: '${voice}: Read both hulls in order — ours first, then theirs. Enter each seventy ring.',
    aLabel: 'Read both hulls in order',
    aLine: 'I enter each ring in turn — your hull first, then the far one at ${placeLabel}.',
    aReceipt: 'Both hulls read in order — the ${placeLabel} record has its comparison.',
  },
  visit_aba: {
    instruction: '${voice}: Ours, theirs, ours again. Three separate seventy-ring entries — the record needs the round trip.',
    aLabel: 'Make the round trip between hulls',
    aLine: 'Ours, theirs, ours again — three separate ring entries logged at ${placeLabel}.',
    aReceipt: 'The round trip is logged — three separate ring entries at ${placeLabel}.',
  },
  sides: {
    instruction: '${voice}: Circle us — start one side, cross a hundred-twenty through to the other, between a hundred and a hundred-sixty of us.',
    aLabel: 'Circle to the far side of the hull',
    aLine: 'I cross a hundred-twenty of your flank to the far side, inside the band at ${placeLabel}.',
    aReceipt: 'You crossed to the hull\'s far side inside the band at ${placeLabel}.',
  },
  inspect: {
    instruction: '${voice}: Bring your hull inside sixty of us and hold under five for a two-count — the scan needs a clean read.',
    aLabel: 'Submit to the close scan',
    aLine: 'I bring my hull inside sixty and hold dead slow for your scan at ${placeLabel}.',
    aReceipt: 'The close scan is logged — your hull held dead slow inside sixty at ${placeLabel}.',
  },
  strain: {
    instruction: '${voice}: Line on the ${noun}, pull it onto the hook — hold line load past a third for a two-count — then cut the line.',
    aLabel: 'Work the ${noun} under line load',
    aLine: 'Line on the ${noun} — I hold real load for the two-count before I cut it loose.',
    aReceipt: 'The ${noun} rode real line load at ${placeLabel} before you cut it free.',
  },
  toll: {
    instruction: '${voice}: ${aCost} cr clears the count — then cross a hundred-twenty past the hull to the far side, between a hundred and a hundred-sixty of us. Or tow our ${noun} a hundred-twenty clear and leave it settled — under five for a two-count.',
    aLabel: 'Pay the count — 36 cr',
    aLine: 'Take thirty-six, ${voice} — my hull passes the marker on the far side at ${placeLabel}.',
    aReceipt: 'Thirty-six paid, and your hull passed the marker on the far side at ${placeLabel}.',
    bLabel: 'Tow the ${noun} clear of the lane',
    bLine: 'No coin — I tow your ${noun} a hundred-twenty clear of the ${placeLabel} lane and cut it quiet.',
    bReceipt: 'The ${noun} moved a hundred-twenty clear of the ${placeLabel} lane — no coin moved.',
  },
};

// Shared curated choice frames: `b` is the paid sponsor branch (its price rides on the
// label, never hidden), `c` is the clean decline. The toll branch overrides above.
// The sponsor branch is paid AND physical: the label carries the price and the close,
// slow meeting it buys — the charge lands before the await, so a lapsed meeting keeps
// the debit and says so.
const RC459_B_LABEL = 'Sponsor relief — ${bCost} cr, then close in slow';
const RC459_B_LINE = 'Take ${bCost} cr, ${voice} — send the relief to ${placeLabel}; I close your hull dead slow for the hand-off.';
const RC459_B_RECEIPT = '${bCost} cr funded the relief call — ${voice} sends the shift at ${placeLabel} on your credit.';
const RC459_C_LABEL = 'Decline and depart';
const RC459_C_LINE = 'Not my work, ${voice} — my hull is leaving ${placeLabel}.';
const RC459_C_RECEIPT = 'You left ${placeLabel}. The work stayed with the crew that owned it.';
const RC459_TOLL_C_LINE = 'No coin and no tow, ${voice} — my hull departs ${placeLabel}.';

function curatedValues(row, recipe) {
  const isToll = recipe.kind === 'toll';
  const [grantA, chargeB] = RC459_REWARDS[row.situation] || [0, 0];
  return {
    // The noun the copy speaks matches the prop's scan label so the words name what the
    // player actually sees on the hook.
    noun: String(row.prop || (row.title || 'canister').split(' ')[0]).toLowerCase(),
    voice: row.voice,
    placeLabel: row.place.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
    aCost: isToll ? 36 : grantA,
    bCost: chargeB,
  };
}

function curatedFill(row, recipe) {
  const values = curatedValues(row, recipe);
  return (tpl) => String(tpl).replace(/\$\{(noun|voice|placeLabel|aCost|bCost)\}/g, (_, k) => values[k]);
}

// Retained curated hails spoke the zone slug lowercase ("at nebula fog") while every
// authored field around it capitalizes the same name — the transmitted hail carries the
// scene's capitalized place label, same as its receipts and choice lines do.
function curatedHail(row) {
  const hail = String(row.hail || '');
  const phrase = String(row.place || '').replace(/_/g, ' ');
  if (!phrase) return hail;
  const label = phrase.replace(/\b\w/g, (m) => m.toUpperCase());
  return hail.replace(phrase, label);
}

// Choice rows for a curated scene: `a` names the physical job, `b` names its price on the
// label and the sponsor frame in the line, `c` declines clean. The toll overrides b with
// its real physical ask — the counterweight tow — instead of a charge.
function curatedChoiceRows(row, recipe) {
  const copy = RC459_COPY[recipe.kind];
  const fill = curatedFill(row, recipe);
  const isToll = recipe.kind === 'toll';
  return [
    { id: 'a', label: fill(copy.aLabel), playerLine: fill(copy.aLine) },
    {
      id: 'b',
      label: fill(isToll ? copy.bLabel : RC459_B_LABEL),
      playerLine: fill(isToll ? copy.bLine : RC459_B_LINE),
    },
    {
      id: 'c',
      label: RC459_C_LABEL,
      playerLine: fill(isToll ? RC459_TOLL_C_LINE : RC459_C_LINE),
    },
  ];
}

// Receipts speak what actually happened: `a` is the physical job done, `b` acknowledges
// the funded relief (or the moved counterweight on the toll), `c` is the departure.
function curatedReceipts(row, recipe) {
  const copy = RC459_COPY[recipe.kind];
  const fill = curatedFill(row, recipe);
  const isToll = recipe.kind === 'toll';
  return {
    a: fill(copy.aReceipt),
    b: fill(isToll ? copy.bReceipt : RC459_B_RECEIPT),
    c: fill(isToll ? 'You left the ${noun} on their board and cleared ${placeLabel}.' : RC459_C_RECEIPT),
  };
}

function curatedPhases(row, recipe) {
  const motion = MOTION[row.verb];
  const isToll = recipe.kind === 'toll';
  const copy = RC459_COPY[recipe.kind];
  const [grantA, chargeB] = RC459_REWARDS[row.situation] || [0, 0];
  const values = curatedValues(row, recipe);
  const fill = curatedFill(row, recipe);
  const placeLabel = values.placeLabel;
  // Once-ever scenes never repeat a transmitted line: every spoken string carries the
  // scene's own place so two curated vignettes can never read the same words.
  const tail = ` — ${row.title}.`;
  const phases = [
    { id: 'spawn', verb: 'spawn', next: recipe.prop ? 'prop' : 'hail' },
  ];
  if (recipe.prop) {
    const off = RC459_PROP_OFFSETS[recipe.kind] || PROP_TOW_OFFSET;
    phases.push({
      id: 'prop', verb: 'prop',
      scanLabel: row.prop || (row.title || 'canister').split(' ')[0],
      dx: off.dx, dz: off.dz, radius: 9, mass: 48, next: 'hail',
    });
  } else if (row.prop) {
    // Baseline phase ID retained as a dormant noop (compatibility): the old module ran a
    // real prop phase here; the curated recipe does not need it, but the ID survives.
    phases.push({ id: 'prop', verb: 'noop' });
  }
  phases.push({ id: 'hail', verb: 'say', line: curatedHail(row) + tail, channel: 'info', primary: true, next: 'move' });
  phases.push({ id: 'move', verb: 'motion', seconds: MOVE_S, motion, next: 'a0' });
  row.color.forEach((line, index) => {
    const sayId = `a${index}`;
    const pauseId = `p${index}`;
    const next = index === row.color.length - 1 ? 'work' : `a${index + 1}`;
    // The stock color lines were filler; the phase IDs stay as dormant no-ops and the
    // pauses keep the authored pre-offer budget. Only factual copy transmits now.
    phases.push({ id: sayId, verb: 'noop', next: pauseId });
    phases.push({ id: pauseId, verb: 'motion', seconds: COLOR_PAUSE_S, motion, next });
  });
  phases.push({
    id: 'work',
    verb: 'motion',
    seconds: Math.max(2, PRE_OFFER_BUDGET_S - MOVE_S - COLOR_PAUSE_S * row.color.length),
    motion,
    next: 'work_line',
  });
  phases.push({
    id: 'work_line',
    verb: 'say',
    line: fill(copy.instruction) + tail,
    channel: 'info',
    next: 'offer',
  });
  const onChoice = isToll
    ? { a: 'charge_a', b: 'await_b', c: 'await_c' }
    : { a: 'await_a', b: 'charge_b', c: 'await_c' };
  phases.push({ id: 'offer', verb: 'offer', windowS: 56, motion, onChoice });

  const aSteps = isToll ? RC459_STEPS.toll_pass : RC459_STEPS[recipe.kind];
  const bSteps = isToll
    ? RC459_STEPS.toll_weight
    : [{ kind: 'meet', of: 'hull_0', dist: 60, maxSpeed: 5, holdS: 2 }];
  if (isToll) {
    phases.push({ id: 'charge_a', verb: 'charge', amount: 36, reason: row.id, next: 'await_a' });
  } else {
    phases.push({ id: 'charge_b', verb: 'charge', amount: chargeB, reason: `${row.id}:sponsor`, next: 'await_b' });
  }
  for (const [choiceId, stepsList, nextPhase] of [
    ['a', aSteps, 'grant_a'],
    ['b', bSteps, 'rep_b'],
    ['c', [{ kind: 'depart', dist: 180, far: 1000 }], 'done_c'],
  ]) {
    phases.push({
      id: `await_${choiceId}`,
      verb: 'await',
      timeoutS: 120,
      // A lapsed branch speaks what the ledger actually holds: the paid toll and the
      // funded relief both keep their debit and say so; unpaid asks owe nothing.
      timeoutLine: isToll && choiceId === 'a'
        ? `${row.voice}: Count paid, no pass. The lane reopens when the hull crosses — or the count stands and we log the stop at ${placeLabel}.`
        : !isToll && choiceId === 'b'
          ? `${row.voice}: The ${chargeB} cr stays spent — the relief still runs on your credit at ${placeLabel}; the close-in just never came — ${row.title}.`
          : `${row.voice}: Time ran out on the ${String(row.prop || 'work').toLowerCase()} ask — ${row.title}. Nothing owed either way — the lane forgets it.`,
      // Relief meets a stopped player under five WU/s for two continuous seconds.
      // Brake at the captured berth for that handoff; the escort and departure
      // branches still retain their authored procession.
      keepMotion: recipe.keepMotion === true && (isToll || choiceId !== 'b'),
      steps: stepsList,
      next: nextPhase,
    });
  }
  phases.push({ id: 'grant_a', verb: 'grant', amount: isToll ? 0 : grantA, reason: row.id, next: 'rep_a' });
  phases.push({ id: 'rep_a', verb: 'rep', factionId: row.factionId, delta: 2, reason: row.id, next: 'done_a' });
  phases.push({ id: 'rep_b', verb: 'rep', factionId: row.factionId, delta: isToll ? 1 : 3, reason: `${row.id}:sponsor`, next: 'done_b' });
  // Legacy phase IDs stay (dormant no-ops) so compiled references and phase-ID sets survive;
  // the receipts ride d.resolve alone — say_* must not repeat them.
  for (const choiceId of ['a', 'b', 'c']) {
    phases.push({ id: `say_${choiceId}`, verb: 'noop' });
    phases.push({ id: `done_${choiceId}`, verb: 'resolve', outcome: choiceId });
  }
  phases.push({ id: 'cost_a', verb: 'noop' });
  phases.push({ id: 'rep_c', verb: 'noop' });
  phases.push({ id: 'grant_b', verb: 'noop' });
  return phases;
}

function stampHardwareChoice(row) {
  const gate = HARDWARE_CHOICE[row.id];
  if (!gate || !Array.isArray(row.choices)) return;
  const choice = row.choices.find((entry) => entry && entry.id === gate.id);
  if (!choice || choice.requires) return;
  choice.requires = { module: gate.requires.module };
}

// Authored interstitials added on the live scene route. Keep their phase IDs and
// position between a2 and p2 when regenerating the surrounding baseline modules.
const AUTHORED_COLOR_INTERSTITIALS = {
  391: 'The hull ahead is paying in clipped coin and a long apology.',
  433: 'Someone on the civilian band is already praying for the caller by count, not by name.',
  448: 'A second pin on the board has been marked sold three times this hour.',
  466: 'The bench ledger lists a hand that has not clocked in for two seasons.',
  495: 'Three of the marks on the cradle board share the same careful handwriting.',
  511: 'The patrol checks its own mirror twice before it checks your hold.',
  540: 'The wreck still wears paint under the burn. Somebody keeps choosing not to cut there.',
  555: 'The manifest counts eleven lamps in the convoy. The fog keeps count of twelve.',
  566: 'DISPATCH counts the hulks aloud, and skips the same one every time.',
};

function phasesFor(row) {
  const recipe = RC459_RECIPES[row.order];
  if (recipe) return curatedPhases(row, recipe);
  const motion = MOTION[row.verb];
  const phases = [
    { id: 'spawn', verb: 'spawn', next: row.prop ? 'prop' : 'hail' },
  ];
  if (row.prop) {
    phases.push({
      id: 'prop', verb: 'prop', scanLabel: row.prop, dx: 54, dz: -28, radius: 9, mass: 48, next: 'hail',
    });
  }
  phases.push({ id: 'hail', verb: 'say', line: row.hail, channel: 'info', primary: true, next: 'move' });
  phases.push({ id: 'move', verb: 'motion', seconds: MOVE_S, motion, next: 'a0' });
  row.color.forEach((line, index) => {
    const sayId = `a${index}`;
    const pauseId = `p${index}`;
    const next = index === row.color.length - 1 ? 'work' : `a${index + 1}`;
    const interstitial = index === 2 ? AUTHORED_COLOR_INTERSTITIALS[row.order] : null;
    phases.push({ id: sayId, verb: 'say', line, channel: 'info', next: interstitial ? 'a2x' : pauseId });
    if (interstitial) {
      phases.push({ id: 'a2x', verb: 'say', line: interstitial, channel: 'info', next: pauseId });
    }
    phases.push({ id: pauseId, verb: 'motion', seconds: COLOR_PAUSE_S, motion, next });
  });
  phases.push({
    id: 'work',
    verb: 'motion',
    seconds: Math.max(2, PRE_OFFER_BUDGET_S - MOVE_S - COLOR_PAUSE_S * row.color.length),
    motion,
    next: 'work_line',
  });
  phases.push({
    id: 'work_line',
    verb: 'say',
    line: VOICE_PASS[row.order]?.work || `${row.voice}: ${pickVariant(row.id, WORK_LINE_VARIANTS)}`,
    channel: 'info',
    next: 'offer',
  });
  const onChoice = {};
  for (const choice of row.choices) onChoice[choice.id] = `say_${choice.id}`;
  phases.push({ id: 'offer', verb: 'offer', windowS: 56, motion, onChoice });
  for (const choice of row.choices) {
    const isTollPay = row.situation === 'toll' && choice.id === 'a';
    const grant = choice.id === 'a' && !isTollPay ? 36 : 0;
    const rep = choice.id === 'c' ? -1 : 2;
    const next = isTollPay ? `cost_${choice.id}` : grant ? `grant_${choice.id}` : `rep_${choice.id}`;
    // The voice pass edited the spoken say_* lines only; the body receipts keep the
    // templated text the shipped modules carry.
    phases.push({ id: `say_${choice.id}`, verb: 'say', line: VOICE_PASS[row.order]?.receipts?.[choice.id] ?? row.receipts[choice.id], channel: 'info', next });
    if (isTollPay) phases.push({ id: `cost_${choice.id}`, verb: 'cost', amount: TOLL_CR, reason: row.id, next: `grant_${choice.id}` });
    // The grant phase stays (the interpreter skips amount ≤ 0) — a paid toll just no
    // longer pays the player; the debit already happened on the cost phase.
    if (grant || isTollPay) phases.push({ id: `grant_${choice.id}`, verb: 'grant', amount: grant, reason: row.id, next: `rep_${choice.id}` });
    phases.push({ id: `rep_${choice.id}`, verb: 'rep', factionId: row.factionId, delta: rep, reason: row.id, next: `done_${choice.id}` });
    phases.push({ id: `done_${choice.id}`, verb: 'resolve', outcome: choice.id });
  }
  return phases;
}

// DUST P1d voice pass: eight generated scenes were hand-edited after generation (their
// shipped modules print the pass note). The text lives here so a regen reproduces the
// shipped files instead of silently reverting the pass. `expr` is the raw JS line the
// pass put in the a3 colour slot (a live communityPersonality call with a typed fallback).
const VOICE_PASS = {
  465: {
    card: 'Ceres Refinery', importName: 'stationLine',
    expr: "stationLine('station_ceres', 1) || 'Pre-owned, barely sank, the registry says, with a straight face.'",
    playerLines: [
      'I’ll read the cradle plate before anyone quotes a grade.',
      'I’ll hold it steady while the registry grades the cut.',
      'I’m leaving it. File the cradle as pre-owned, barely sank.',
    ],
    hail: 'FOREMAN: Wreck on the approach carries a cradle stamp. Registry grades before torches.',
    color: [
      'The hull number stops mid-digit, the way shift one stopped mid-shift.',
      'FOREMAN keeps the torch pointed at the deck. A cut here is a moral act.',
      'The cradle has two prior owners. Both are listed; neither complained.',
    ],
    work: 'FOREMAN: Holding. Tragedy keeps hours; the scale keeps tonnage.',
    receipts: {
      a: 'Plate read. The registry lists a grade, a shift, and no final owner.',
      b: 'Wreck held. The registry passed it twice; nothing drifted but its price.',
      c: 'You left it. The cradle keeps its slow turn, third owner pending.',
    },
  },
  504: {
    card: 'Tethys Trade Hub', importName: 'stationLine',
    expr: "stationLine('station_tethys', 3) || 'The board quotes the wreck daily; the wreck never replies.'",
    playerLines: [
      'I’ll read the slot plate before anyone quotes the wreck.',
      'I’ll hold it clear while the desk checks its standing.',
      'Not my lien. Let the slot keep its account.',
    ],
    hail: 'MOSS: That wreck’s slot stamp is exchange property. The board is live; no cutting.',
    color: [
      'The hull number stops mid-digit, like a quote interrupted mid-war.',
      'MOSS keeps the torch pointed at the deck until the desk certifies the shadow.',
      'The slot has a standing account. Dead hulls keep worse credit than live ones.',
    ],
    work: 'MOSS: Holding. The delay splits; my patience is the smaller half.',
    receipts: {
      a: 'Plate read. The exchange lists a shift, a lien, and no final owner.',
      b: 'Wreck held. DESK logged the hold as a delay, split two ways.',
      c: 'You left it. The slot keeps its slow turn, accruing.',
    },
  },
  506: {
    card: 'Customs Gate',
    playerLines: [
      'I’ll read the dent plate exactly as it is cut.',
      'Copy the shift mark too; the gate keeps the original.',
      'I won’t alter it. The dent transits unread.',
    ],
    hail: 'DESK: The dent carries a name at the checkpoint. Read it; we read everything twice.',
    color: [
      'The gate ledger keeps a space where a crew count should be, in triplicate.',
      'DESK reads the date before the name, then reads both again.',
      'The dent was weighed at entry. Nobody logged the exit count.',
      'The green lamp has meant go for eleven months, and the queue believes it.',
    ],
    work: 'DESK: Holding. The count finishes when the lamp authorizes a number.',
    receipts: {
      a: 'Name read once. The ledger wanted a second reading; you were gone.',
      b: 'Record copied. DESK left the blank field blank, in triplicate.',
      c: 'You left the plate. Its lettering stays on the gate’s unread shelf.',
    },
  },
  552: {
    card: 'Ceres Refinery',
    playerLines: [
      'I have the filter call. Send its last graded bearing.',
      'I’ll hold a lamp off the caller’s approach. Lamps are free.',
      'I can’t answer. File my hull clear of the field.',
    ],
    hail: 'FOREMAN: Distress call off the field names a filter. Answer, or the Board files it.',
    color: [
      'The distress tone repeats on the same damaged second, shift-stamped and patient.',
      'FOREMAN leaves the rescue channel open. Open channels are how the belt grieves.',
      'The filter was sold twice. Both buyers signed. Neither surfaced.',
      'The Board logs the call beside the tonnage, in the same tidy hand.',
    ],
    work: 'FOREMAN: Holding. Rescue keeps the shift; the shift keeps the books.',
    receipts: {
      a: 'Call answered. The bearing stopped moving, and the Board stamped it received.',
      b: 'Lamp held. FOREMAN walked the caller through the gap, line by line.',
      c: 'You left. The filter call stayed open, filed under pending, patiently.',
    },
  },
  559: {
    card: 'Helios Station', importName: 'sectorLine',
    expr: "sectorLine('sector_helios_prime', 0) || 'The hub keeps what the war left behind, alphabetically.'",
    playerLines: [
      'I’ll take the lead. The can rides my wake, manifest first.',
      'I’ll hold the outside. Nothing unfiled crosses with us.',
      'Not my run. File the can as self-propelled.',
    ],
    hail: 'CLERK: Concord Core escort. Keep the can behind your drive. Bay 7 is expecting it.',
    color: [
      'The can’s manifest is older than the can. The hub honors both.',
      'CLERK checks the trailing lamp, then the paperwork, then the lamp again.',
      'The can was lost twice and found twice. Bay 7 kept both tickets.',
    ],
    work: 'CLERK: Holding position. The can is not late; the war was.',
    receipts: {
      a: 'Lead taken. The can crossed in convoy order, paperwork intact.',
      b: 'Flank held. Nothing followed the crossing that wasn’t filed first.',
      c: 'You left. CLERK logged the can as self-propelled. Bay 7 disagreed.',
    },
  },
  560: {
    card: 'Helios Station',
    playerLines: [
      'I’ll check the winch mark against the older manifest.',
      'Both ledgers, side by side. I’ll read the gap aloud.',
      'I won’t guess. The hub can keep its blank.',
    ],
    hail: 'BUOY: The winch count fails on the freight spine. Find the mark that never shipped.',
    color: [
      'The answer sits in the margin the clerk crossed out, twice, neatly.',
      'BUOY keeps the pencil beside the blank, the way the hub keeps Bay 7.',
      'The winch was logged as lost, then found, then logged again.',
      'The spine’s tally still lists a berth for a fleet that never came home.',
    ],
    work: 'BUOY: Holding. The count finishes when the last ticket closes.',
    receipts: {
      a: 'First mark checked. The mismatch starts one war back, one line down.',
      b: 'Books compared. The same missing entry, filed in two handwritings.',
      c: 'You left it open. The count still holds a berth at the hub.',
    },
  },
  562: {
    card: 'Customs Gate', importName: 'stationLine',
    expr: "stationLine('station_customs', 0) || 'Every fee here is small. The total has opinions.'",
    playerLines: [
      'MOSS, I’ll pay the toll and take the marked lane.',
      'Show me the fee schedule before I cross. All of it.',
      'I decline the toll. Keep my hull off the ledger.',
    ],
    hail: 'MOSS: Toll at the checkpoint. One credit to pass. Processing the one is forty.',
    // The pass missed this scene's body line: the shipped module still carries the
    // templated primaryLine there. Keep it byte-for-byte.
    primaryLine: 'MOSS: The manifest is due at border checkpoint. Pay, dispute, or keep moving.',
    color: [
      'The toll board has one number, three handwritings, and no typos, ever.',
      'MOSS counts the queue by hull, not by promise. The lamp approves neither.',
      'The manifest has been processed four times. Its fee has four children.',
    ],
    work: 'MOSS: We hold. Quiet engines, patient hands, exact change.',
    receipts: {
      a: 'Count cleared. The manifest crossed border checkpoint under your name.',
      b: 'Dispute logged. MOSS kept the original count intact.',
      c: 'Declined. The manifest stays on their side of border checkpoint.',
    },
  },
  564: {
    card: 'Belt Outpost', importName: 'stationLine',
    expr: "stationLine('station_beltout', 0) || 'The belt counts its hunters by the gaps they leave.'",
    playerLines: [
      'I’ll follow the slot trail, slow, outside your line.',
      'Send the last bearing before the manifest went cold.',
      'Not my hunt. Keep my berth minutes clean.',
    ],
    hail: 'DESK: The slot’s trail crosses the belt. Stay outside it; the Board is counting.',
    color: [
      'The search grid has a gap where the assay skiff stopped transmitting.',
      'DESK reads each empty square like a berth minute nobody can charge.',
      'The slot was weighed, tagged, and logged as delivered.',
    ],
    work: 'DESK: Holding. The scope is honest; the manifest is optimistic.',
    receipts: {
      a: 'Mark tracked. Your bearing put the trail back on the books.',
      b: 'Bearing shared. DESK kept the lead and lent you the copy.',
      c: 'You left. The slot keeps crossing the belt, delivered on paper.',
    },
  },
};

function rowText(row) {
  stampHardwareChoice(row);
  const voicePass = VOICE_PASS[row.order] || null;
  if (voicePass) {
    row.hail = voicePass.hail;
    row.choices.forEach((choice, i) => { if (voicePass.playerLines[i]) choice.playerLine = voicePass.playerLines[i]; });
    row.color = voicePass.expr ? [...voicePass.color, `__VOICE_PASS_EXPR_${row.order}__`] : [...voicePass.color];
  }
  const recipe = RC459_RECIPES[row.order] || null;
  const choices = recipe ? curatedChoiceRows(row, recipe) : row.choices;
  const cast = [];
  const arch = ARCH[row.actor];
  const offsets = [[0, 0], [-150, 90], [160, 70]];
  const castCount = recipe && Number(recipe.cast) ? Math.max(row.cast, recipe.cast) : row.cast;
  for (let i = 0; i < castCount; i++) {
    const off = offsets[i % offsets.length];
    cast.push({
      role: `hull_${i}`,
      archetype: arch,
      factionId: row.factionId,
      dx: i < offsets.length ? off[0] : -80 - 140 * (i - offsets.length + 1),
      dz: i < offsets.length ? off[1] : -110,
      scanLabel: `${row.voice} ${i + 1}`,
    });
  }
  const spec = {
    id: row.id,
    title: row.title,
    factionId: row.factionId,
    start: 'spawn',
    cast,
    choices,
    timeoutChoice: choices[choices.length - 1].id,
    phases: phasesFor(row),
  };
  const trigger = {
    id: row.id,
    tier: 'ambient',
    deck: 'civilian',
    weight: 1,
    zoneTypes: [row.place],
    script: 'selfRegistered',
    fallbackScript: 'whisper',
    pressureCost: 6,
    cooldownS: 900,
    proximity: true,
    rare: true,
    gates: { externalOnly: true },
  };
  const body = {
    shape: {
      situation: row.situation,
      place: row.place,
      twist: row.twist,
      actor: row.actor,
    },
    livedVignette: true,
    ...(STRANGERS[row.id] ? { stranger: STRANGERS[row.id] } : {}),
    motive: 'lane_courtesy',
    engagementTrigger: 'hailed',
    title: row.title,
    primaryLine: recipe ? curatedHail(row) : (voicePass?.primaryLine ?? row.hail),
    factionId: row.factionId,
    choices,
    timeoutChoice: spec.timeoutChoice,
    receipts: recipe
      // Once-ever scenes must each speak their own closing line — the recipe receipt
      // already names the scene's noun/place/price; the title tail keeps it unique.
      ? Object.fromEntries(Object.entries(curatedReceipts(row, recipe)).map(([k, line]) => [
        k, `${line} — ${row.title}.`,
      ]))
      : row.receipts,
  };
  // Curated modules mark themselves for live rotation and carry the physical recipe the
  // director prefers in the first hour. spec is exported so the focused test can inspect
  // the actual compiled inputs; compatibility modules keep spec private.
  if (recipe) {
    body.livedRotation = true;
    body.livedPhysical = { recipeId: recipe.kind, hasProp: recipe.prop === true };
  }
  const specLine = recipe ? `export const spec = ` : `const spec = `;
  const voiceNote = voicePass
    ? `// DUST P1d voice pass: ${voicePass.card} card (src/data/communityPersonality.js). Text only.\n` : '';
  const voiceImport = voicePass?.importName
    ? `import { ${voicePass.importName} } from '../communityPersonality.js';\n` : '';
  const text = `// ${row.title} — lived vignette. External-only: the day planner must not roll this.\n`
    + voiceNote
    + `import { deepFreeze, defineEncounter } from './catalog.js';\n`
    + `import { lazyVignette } from '../../systems/vignetteInterpreter.js';\n`
    + voiceImport + `\n`
    + `${specLine}${JSON.stringify(spec, null, 2)};\n\n`
    + `export const encounterOrder = ${row.order};\n`
    + `export const trigger = deepFreeze(${JSON.stringify(trigger, null, 2)});\n`
    + `export const runtime = lazyVignette(spec);\n`
    + `export default defineEncounter(trigger, ${bodyText(body, spec)});\n`;
  return voicePass?.expr
    ? text.replace(`"line": "__VOICE_PASS_EXPR_${row.order}__"`, `"line": ${voicePass.expr}`)
    : text;
}

function emit(row) {
  writeOut(join(DIR, row.file), rowText(row));
}

// RC-14 — ambient choice 'a' is not always paid work. fare_dodger_chase settles the
// harbour fee out of your hold (a real debit through the cost verb); the customs
// inspections are volunteered assists — nobody tips the witness.
const LEVIED_SCENES = new Set(['fare_dodger_chase']);
const UNPAID_ASSIST_SCENES = new Set(['manifest_stop_and_search', 'fog_edge_wait']);

function archiveRecordRuntimeText() {
  return `
// Only this scene observes evidence. Shared choreography and consequence writers stay unchanged.
const archiveBase = compileVignette(spec);
const archiveSessions = new WeakMap();
const archiveFinitePos = e => e && e.alive === true && Number.isFinite(e.pos?.x) && Number.isFinite(e.pos?.z);
const archiveDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function archiveValid(d, live, state, session) {
  return session && state.world?.currentSectorId === session.sector
    && d.player() === session.player
    && [session.player, session.runner, session.warden].every(e =>
      archiveFinitePos(e) && state.entities.get(e.id) === e);
}
function archiveAbort(d, live, reason, line) {
  archiveSessions.delete(live);
  if (line) d.say(live, 'info', line, null, { literal: true });
  d.abort(live, reason);
}
function archiveSettle(d, live, state, session) {
  session.settling = true;
  try { archiveBase.choose(d, live, state, session.choice); }
  finally { archiveSessions.delete(live); }
}
export const runtime = Object.freeze({
  fire(d, live, state) {
    archiveBase.fire(d, live, state);
    if (live.phase === 'done') return;
    const role = name => state.entities.get(live.ids.find(id => live.roles[id] === name));
    const scanner = d.registry?.get?.('scanner');
    archiveSessions.set(live, {
      player: d.player(), runner: role('runner'), warden: role('ship_1'),
      sector: state.world?.currentSectorId,
      lastSeq: Number.isSafeInteger(scanner?._pulseSeq) ? scanner._pulseSeq : 0,
      choice: null,
    });
  },
  choose(d, live, state, choice) {
    const session = archiveSessions.get(live);
    if (!session || session.choice || live.phase !== 'offer' || d.now() >= live.deadlineAt) return;
    if (!archiveValid(d, live, state, session)) return archiveAbort(d, live, 'record_subject_gone');
    if (choice === 'c') {
      session.choice = choice;
      return archiveSettle(d, live, state, session);
    }
    if (choice !== 'a' && choice !== 'b') return;
    if (choice === 'b' && session.readBeforeChoice) return archiveAbort(d, live, 'record_already_read',
      'Your earlier pulse already read this runner. An unread withdrawal is no longer yours to offer.');
    session.choice = choice;
    session.chosenAt = d.now();
    session.start = { x: session.player.pos.x, z: session.player.pos.z };
    session.anchor = { x: live.anchor.x, z: live.anchor.z };
    live.deadlineAt = d.now() + 90;
    live.phase = choice === 'a' ? 'await_bearing' : 'await_discretion';
    d.say(live, 'info', choice === 'a'
      ? 'ARCHIVIST: Use your scanner pulse on RECORD RUNNER. A bearing is enough; the file stays aboard.'
      : 'Keep your scanner off RECORD RUNNER. Withdraw 600 from this scene, 400 clear of both hulls, and at least 400 from where you answered. Their pursuit is not yours to settle.',
    null, { literal: true });
  },
  tick(d, live, state, now) {
    if (live.phase === 'done') return;
    const session = archiveSessions.get(live);
    if (session?.settling) return;
    if (!archiveValid(d, live, state, session)) return archiveAbort(d, live, 'record_subject_gone');
    if (!session.choice) return archiveBase.tick(d, live, state, now);
    if (!Number.isFinite(now) || now < session.chosenAt || now >= live.deadlineAt) {
      return archiveAbort(d, live, 'record_evidence_timeout', 'No fresh bearing or witnessed withdrawal. The file remains unresolved.');
    }
    applyMotion(d, live, 'chase', now);
    if (session.choice === 'b'
      && archiveDistance(session.player.pos, session.start) >= 400
      && archiveDistance(session.player.pos, session.anchor) >= 600
      && archiveDistance(session.player.pos, session.runner.pos) >= 400
      && archiveDistance(session.player.pos, session.warden.pos) >= 400) {
      archiveSettle(d, live, state, session);
    }
  },
  event(d, live, state, name, payload) {
    const session = archiveSessions.get(live);
    if (!session || session.settling || live.phase === 'done' || name !== 'scanPulse') return;
    if (!archiveValid(d, live, state, session)) return archiveAbort(d, live, 'record_subject_gone');
    const scanner = d.registry?.get?.('scanner');
    const now = d.now();
    // The scanner owner stamps this synchronous event. Reject foreign owners, stale/replayed
    // sequences, wrong origins and invalid ranges rather than inventing a fallback pulse.
    if (!payload || payload.source !== 'player-scanner' || payload.scannerId !== session.player.id
      || !scanner || scanner.state !== state || scanner._pulseSeq !== payload.seq
      || !Number.isSafeInteger(payload.seq) || payload.seq <= session.lastSeq
      || !Number.isFinite(payload.simTime) || payload.simTime !== now
      || !Number.isFinite(payload.pos?.x) || !Number.isFinite(payload.pos?.z)
      || archiveDistance(payload.pos, session.player.pos) > 1e-6
      || !Number.isFinite(payload.radius) || payload.radius <= 0) return;
    session.lastSeq = payload.seq;
    if (!session.choice) {
      if (archiveDistance(payload.pos, session.runner.pos) <= payload.radius) session.readBeforeChoice = true;
      return;
    }
    if (now < session.chosenAt) return;
    if (now >= live.deadlineAt) return archiveAbort(d, live, 'record_evidence_timeout');
    if (archiveDistance(payload.pos, session.runner.pos) > payload.radius) return;
    if (session.choice === 'b') return archiveAbort(d, live, 'record_discretion_broken',
      'Your pulse read the runner. No discretion was witnessed; the file remains aboard.');
    archiveSettle(d, live, state, session);
  },
});
`;
}

function emitAmbient(row) {
  const title = row.id.split('_').map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');
  const encounterId = `scene_${row.id}`;
  const offsets = [[0, 0], [-150, 90], [160, 70]];
  const cast = row.cast.map(([archetype, factionId, scanLabel], i) => {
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
  const choiceIds = ['a', 'b', 'c'];
  const choices = choiceIds.map((id, i) => ({
    id, label: row.choices[i][0], playerLine: row.choices[i][1],
  }));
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
    if (id !== 'c') phases.push({ id: `resolve_${id}`, verb: 'resolve', outcome: id });
    else phases.push({ id: 'resolve_c', verb: 'resolve', outcome: 'c' });
  }
  const spec = {
    id: encounterId, title, factionId: row.authority, start: 'spawn', cast, choices,
    timeoutChoice: 'c', phases,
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
    // Row 459: ambient scenes are retired from the unsolicited rotation — `livedRotation`
    // marks only the thirty physically gated curated encounters. Ambient scenes stay
    // generated and playable through authored requests (harness/external triggers).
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
  // Pilgrim-only escort: existing cast/settlement, earned by trailing the last lamp.
  // Save/exit abandons unfinished work through the existing transient director owner.
  // It carries no livedRotation mark (row 459): the unsolicited pool is the curated set.
  if (row.id === 'pilgrim_lamp_walk') {
    cast.forEach((member, index) => { member.dx = -90 * index; member.dz = 0; });
    // Offer at rest; even late acceptance retains the finite column leg.
    Object.assign(phases.find((phase) => phase.id === 'run'), { verb: 'noop' });
    const offer = phases.find((phase) => phase.id === 'offer');
    offer.motion = null;
    offer.onChoice.a = 'escort_instruction';
    const hail = 'CANTOR: Three lamps are ready. Will you follow the last through the dark?';
    phases.find((phase) => phase.id === 'hail').line = hail;
    body.primaryLine = hail;
    phases.find((phase) => phase.id === 'a0').line = 'The lamp line waits for your answer.';
    choices[1].label = 'Dismiss the cantor (-1 Choir standing)';
    choices[1].playerLine = 'Your procession is not worth my time.';
    choices[2].label = 'Decline the escort';
    choices[2].playerLine = 'Not this passage. Keep your lamps together.';
    const refusal = 'The cantor heard your dismissal and closed the channel.';
    const decline = 'You declined the escort. The lamp line remains the crew\'s work.';
    phases.find((phase) => phase.id === 'say_b').line = body.receipts.b = refusal;
    phases.find((phase) => phase.id === 'say_c').line = body.receipts.c = decline;
    choices[0].label = 'Escort the last lamp';
    choices[0].playerLine = 'I will follow the last pilgrim and match its drift.';
    const receipt = "You matched the last pilgrim's wake. The Choir acknowledges your escort.";
    phases.find((phase) => phase.id === 'say_a').line = receipt;
    body.receipts.a = receipt;
    phases.push(
      { id: 'escort_instruction', verb: 'say', channel: 'info',
        line: 'CANTOR: Stay 60–180 m behind PILGRIM 3 and match its drift. Hold the wake for eight seconds once we\'re underway; wait for my acknowledgment.',
        next: 'escort_launch' },
      { id: 'escort_launch', verb: 'motion', motion: 'column', seconds: 1,
        next: 'escort_last_lamp' },
      { id: 'escort_last_lamp', verb: 'await', keepMotion: true, timeoutS: 120,
        timeoutLine: 'CANTOR: The escort ended unfinished. No courtesy is owed.',
        steps: [{ kind: 'trail', of: 'ship_2', min: 60, max: 180,
          maxRelSpeed: 8, holdS: 8, leaderProgress: 100 }],
        next: 'say_a' },
    );
  }
  // The two scenes that wrap the compiled runtime (pilgrim lamp walk, archive record tail) compile
  // eagerly; every other scene compiles on first fire.
  const eagerRuntime = row.id === 'pilgrim_lamp_walk' || row.id === 'archive_record_tail';
  const text = `// ${title} — lived vignette. External-only: ambient world scene.\n`
    + `import { deepFreeze, defineEncounter } from './catalog.js';\n`
    + `import { ${eagerRuntime ? 'compileVignette' : 'lazyVignette'}${row.id === 'archive_record_tail' ? ', applyMotion' : ''} } from '../../systems/vignetteInterpreter.js';\n\n`
    + `export const spec = ${JSON.stringify(spec, null, 2)};\n\n`
    + `export const encounterOrder = ${row.order};\n`
    + `export const trigger = deepFreeze(${JSON.stringify(trigger, null, 2)});\n`
    + (row.id === 'archive_record_tail' ? archiveRecordRuntimeText() : `export const runtime = ${eagerRuntime ? 'compileVignette' : 'lazyVignette'}(spec);\n`)
    // The two eager-runtime scenes shipped with the choices written out in the body;
    // keep that spelling byte-for-byte instead of the shared-choices shorthand.
    + `export default defineEncounter(trigger, ${bodyText(body, spec, eagerRuntime)});\n`;
  // Struck Bell alone uses real practice bodies and observed release/contact settlement.
  if (row.id === 'struck_bell') {
    const offsets = [[-20, 150], [130, 160], [-140, -160]];
    spec.cast.forEach((member, i) => { [member.dx, member.dz] = offsets[i]; });
    spec.choices = [{"id": "a", "label": "Strike the practice bell", "playerLine": "I will release the marked stone toward your practice bell."}, {"id": "b", "label": "Hold Vael bearing · Choir disapproves", "playerLine": "I will hold a quiet bearing for eight measured readings."}, {"id": "c", "label": "Leave the lesson", "playerLine": "I will leave your practice set alone."}];
    spec.phases = [];
    body.choices = spec.choices;
    body.primaryLine = "CANTOR: Our practice bell is not the Shrine’s song. Throw your stone, or log a bearing for Vael; the keepers will resent that record.";
    body.receipts = {"a": "Your released stone struck the practice bell. The keepers heard the real impact; the Shrine’s song remains its own work.", "b": "You held the observer’s quiet bearing for eight measured readings. No song fragment was claimed.", "c": "You left Cantor’s practice lesson untouched."};
    const bellText = `// ${title} — lived vignette. External-only: ambient world scene.\n`
      + `import { deepFreeze, defineEncounter } from './catalog.js';\n`
      + `import { createStruckBellRuntime } from '../../systems/struckBellRuntime.js';\n\n`
      + `export const spec = ${JSON.stringify(spec, null, 2)};\n\n`
      + `export const encounterOrder = ${row.order};\n`
      + `export const trigger = deepFreeze(${JSON.stringify(trigger, null, 2)});\n`
      + `export const runtime = createStruckBellRuntime(spec);\n`
      + `export default defineEncounter(trigger, ${JSON.stringify(body, null, 2)});\n`;
    writeOut(join(DIR, row.file), bellText);
    return;
  }
  // Sweep Window alone uses the canonical machinery clock and arrival-earned settlement.
  // Keep this separate from other scenes' emitter/runtime specializations.
  if (row.id === 'sweep_window') {
    const receipt = 'The runner reached the far marker on your count. Crossing filed.';
    phases.find((phase) => phase.id === 'say_a').line = receipt;
    body.receipts.a = receipt;
    const sweepText = `// ${title} — lived vignette. External-only: ambient world scene.\n`
      + `import { deepFreeze, defineEncounter } from './catalog.js';\n`
      + `import { createSweepWindowRuntime } from '../../systems/sweepWindowRuntime.js';\n\n`
      + `export const spec = ${JSON.stringify(spec, null, 2)};\n\n`
      + `export const encounterOrder = ${row.order};\n`
      + `export const trigger = deepFreeze(${JSON.stringify(trigger, null, 2)});\n`
      + `export const runtime = createSweepWindowRuntime(spec);\n`
      + `export default defineEncounter(trigger, ${JSON.stringify(body, null, 2)});\n\n`;
    writeOut(join(DIR, row.file), sweepText);
    return;
  }
  // Pilgrim-only initial placement follows the scheduler's actual bearing.
  if (row.id === 'pilgrim_lamp_walk') {
    const alignedRuntime = "const compiledRuntime = compileVignette(spec);\nexport const runtime = Object.freeze({\n  ...compiledRuntime,\n  fire(d, live, state) {\n    const axis = live.data && live.data.sceneAxis;\n    const length = axis && Math.hypot(axis.ux, axis.uz);\n    const ux = length > 0 && Number.isFinite(length) ? axis.ux / length : 1;\n    const uz = length > 0 && Number.isFinite(length) ? axis.uz / length : 0;\n    // Only initial spawn coordinates rotate. Native navigation owns every later pose.\n    const aligned = { ...spec, cast: spec.cast.map((member) => ({\n      ...member, dx: member.dx * ux - member.dz * uz,\n      dz: member.dx * uz + member.dz * ux,\n    })) };\n    compileVignette(aligned).fire(d, live, state);\n  },\n});";
    writeOut(join(DIR, row.file),
      text.replace('export const runtime = compileVignette(spec);', alignedRuntime));
    return;
  }
  writeOut(join(DIR, row.file), text);
}

const existingIds = new Set();
for (const name of readdirSync(DIR)) {
  if (!/^\d{3}-/.test(name)) continue;
  const order = Number(name.slice(0, 3));
  if (order >= 372) continue;
  const text = readFileSync(join(DIR, name), 'utf8');
  const id = text.match(/"id":\s*"([a-z0-9_]+)"/) || text.match(/id:\s*'([a-z0-9_]+)'/);
  if (id) existingIds.add(id[1]);
}

assertScenes(HAND);
const used = new Set(HAND.map((row) => `${row.situation}|${row.place}|${row.twist}|${row.actor}`));
for (const row of AMBIENT) {
  const key = `${row.situation}|${row.place}|${row.twist}|${row.actor}`;
  validateEncounterShape({ situation: row.situation, place: row.place, twist: row.twist, actor: row.actor }, row.id);
  if (used.has(key)) throw new Error(`dup grammar ${key}`);
  used.add(key);
}
const extra = moreScenes(HAND[HAND.length - 1].order + 1, used);
const all = [...HAND, ...extra];
assertScenes(all);
for (const row of all) {
  if (existingIds.has(row.id)) throw new Error(`id collides with shipped encounter ${row.id}`);
  if (!/^\d{3}-[a-z0-9-]+\.js$/.test(row.file)) throw new Error(`bad filename ${row.file}`);
}
const names = all.map((row) => row.file);
if (new Set(names).size !== names.length) throw new Error('duplicate vignette filename');
// The ambient block is pinned at 902 + its authored sequence. It used to start past the
// highest occupied order on disk, so hand-authored files added later (the 926–931
// interludes) renumbered all 24 ambient scenes on every plain run and broke importers
// that name these slots. A foreign file inside the pinned range is an error, not a cue
// to renumber.
const AMBIENT_FIRST_ORDER = 902;
const ambientRows = AMBIENT.map((row, i) => ({
  ...row,
  order: AMBIENT_FIRST_ORDER + i,
  file: `${String(AMBIENT_FIRST_ORDER + i).padStart(3, '0')}-scene-${row.id.replace(/_/g, '-')}.js`,
  encounterId: `scene_${row.id}`,
}));
for (const name of readdirSync(DIR)) {
  if (!/^\d{3,4}-/.test(name)) continue;
  const order = Number(name.slice(0, name.indexOf('-')));
  if (order < AMBIENT_FIRST_ORDER || order >= AMBIENT_FIRST_ORDER + ambientRows.length) continue;
  if (ambientRows.some((row) => row.file === name)) continue;
  const header = readFileSync(join(DIR, name), 'utf8').split('\n', 1)[0];
  if (/^\/\/ .* — lived vignette\. External-only:/.test(header)) continue;
  throw new Error(`ambient slot ${order} is occupied by non-generated ${name}`);
}
for (const row of ambientRows) {
  if (existingIds.has(row.encounterId)) throw new Error(`id collides with shipped encounter ${row.encounterId}`);
}
const keep = new Set([...names, ...ambientRows.map((row) => row.file)]);
const baseName = (path) => path.split(/[\\/]/).pop();
function reportDrift(label, changed, created, stale) {
  for (const name of [...changed].sort()) console.log(`${label}: would change ${name}`);
  for (const name of [...created].sort()) console.log(`${label}: would create ${name}`);
  for (const name of [...stale].sort()) console.log(`${label}: would remove stale ${name}`);
  console.log(`${label}: ${changed.length} would change, ${created.length} new, ${stale.length} stale removed; nothing written. Pass --write to regenerate, then run scripts/build-encounter-index.mjs.`);
  process.exit(changed.length || created.length || stale.length ? 1 : 0);
}
// Writing needs an explicit --write: a plain run only reports drift (and exits 1 when
// the shipped modules do not match what this generator would emit).
const writeFlag = process.argv.includes('--write');
// --row=459 regenerates ONLY the thirty curated modules: no ambient pass, no stale-file
// sweep, no roster or index writes. Write-if-changed so the pathspec stays tight.
const row459 = process.argv.includes('--row=459') || process.argv.some((a) => a === '--row' && process.argv[process.argv.indexOf(a) + 1] === '459');
if (row459) {
  const changed = [], created = [];
  const curatedRows = all.filter((row) => RC459_RECIPES[row.order]);
  if (curatedRows.length !== Object.keys(RC459_RECIPES).length) {
    const missing = Object.keys(RC459_RECIPES).filter((o) => !curatedRows.some((r) => r.order === Number(o)));
    throw new Error(`--row=459: generated scene list does not cover orders ${missing.join(',')}`);
  }
  for (const row of curatedRows) {
    const path = join(DIR, row.file);
    const before = existsSync(path) ? readFileSync(path, 'utf8') : null;
    const text = rowText(row);
    if (before !== text) {
      (before === null ? created : changed).push(row.file);
      if (writeFlag) writeOut(path, text);
    }
  }
  // Row 459 also retires the two ambient scenes from the rotation tag: rewrite their
  // modules at their existing slots (never the full run — that would renumber them past
  // the occupied 4-digit orders and break every importer).
  for (const id of ['pilgrim_lamp_walk', 'archive_record_tail']) {
    const row = AMBIENT.find((entry) => entry.id === id);
    if (!row) throw new Error(`--row=459: ambient row ${id} missing`);
    const dashed = id.replace(/_/g, '-');
    const name = readdirSync(DIR).find((entry) => new RegExp(`^\\d{3,4}-scene-${dashed}\\.js$`).test(entry));
    if (!name) throw new Error(`--row=459: ambient module for ${id} not found on disk`);
    const order = Number(name.slice(0, name.indexOf('-')));
    const path = join(DIR, name);
    const before = readFileSync(path, 'utf8');
    captureWrites = !writeFlag;
    try { emitAmbient({ ...row, order, file: name, encounterId: `scene_${id}` }); }
    finally { captureWrites = false; }
    const after = writeFlag ? readFileSync(path, 'utf8') : capturedWrites.get(path);
    capturedWrites.delete(path);
    if (after !== before) changed.push(name);
  }
  if (!writeFlag) reportDrift('--row=459 dry run', changed, created, []);
  console.log(`--row=459: regenerated ${changed.length + created.length} modules`);
  process.exit(0);
}
// The sweep covers 4-digit orders too: a generated scene parked at e.g. 1300- to free
// a 3-digit slot keeps its generated header, and leaving it would ship a duplicate
// encounter id next to the regenerated copy.
const stale = [];
for (const name of readdirSync(DIR)) {
  if (!/^\d{3,4}-/.test(name)) continue;
  const order = Number(name.slice(0, name.indexOf('-')));
  if (order >= 372 && !keep.has(name)) {
    const path = join(DIR, name);
    const header = readFileSync(path, 'utf8').split('\n', 1)[0];
    if (/^\/\/ .* — lived vignette\. External-only:/.test(header)) stale.push(name);
  }
}
captureWrites = true;
try {
  for (const row of all) emit(row);
  for (const row of ambientRows) emitAmbient(row);
} finally { captureWrites = false; }
const planned = new Map(capturedWrites);
capturedWrites.clear();
const changed = [], created = [];
for (const [path, text] of planned) {
  const before = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (before === null) created.push(baseName(path));
  else if (before !== text) changed.push(baseName(path));
}
if (!writeFlag) reportDrift('dry run', changed, created, stale);
for (const name of stale) unlinkSync(join(DIR, name));
for (const [path, text] of planned) writeOut(path, text);
console.log(`wrote ${all.length} lived vignettes (${HAND.length} authored, ${extra.length} extended) and ${ambientRows.length} ambient scenes`);
