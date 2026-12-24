#!/usr/bin/env node
// Writes one shared encounter catalog. Ambient scenes are authored modules.
// Edit ambient stories in src/data/ambientScenes.js and the lived catalog here. Shared timing, branch ids and settlements live in
// src/data/livedVignette.js and expand only when a scene is first used.
// A plain run is a dry run: it reports drift and writes nothing. Pass --write to
// regenerate, then run scripts/build-encounter-index.mjs.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateEncounterShape } from '../src/data/encounters/shape.js';

import { ambientRows } from '../src/data/ambientScenes.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIR = join(ROOT, 'src/data/encounters');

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

function physicalStory(row, recipe) {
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
  const off = RC459_PROP_OFFSETS[recipe.kind] || PROP_TOW_OFFSET;
  const prop = recipe.prop ? {
    id: 'prop', verb: 'prop', scanLabel: row.prop || (row.title || 'canister').split(' ')[0],
    dx: off.dx, dz: off.dz, radius: 9, mass: 48, next: 'hail',
  } : row.prop ? { id: 'prop', verb: 'noop' } : undefined;
  const unpaid = `${row.voice}: Time ran out on the ${String(row.prop || 'work').toLowerCase()} ask — ${row.title}. Nothing owed either way — the lane forgets it.`;
  return {
    motion, prop, hail: curatedHail(row) + tail, silentBeats: row.color.length,
    work: fill(copy.instruction) + tail,
    physical: {
      isToll, grantA, chargeB, keepMotion: recipe.keepMotion === true,
      aSteps: isToll ? RC459_STEPS.toll_pass : RC459_STEPS[recipe.kind],
      bSteps: isToll ? RC459_STEPS.toll_weight : [{ kind: 'meet', of: 'hull_0', dist: 60, maxSpeed: 5, holdS: 2 }],
      timeout: {
        a: isToll ? `${row.voice}: Count paid, no pass. The lane reopens when the hull crosses — or the count stands and we log the stop at ${placeLabel}.` : unpaid,
        b: isToll ? unpaid : `${row.voice}: The ${chargeB} cr stays spent — the relief still runs on your credit at ${placeLabel}; the close-in just never came — ${row.title}.`,
        c: unpaid,
      },
    },
  };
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
export const AUTHORED_COLOR_INTERSTITIALS = {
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

function storyFor(row) {
  const voice = VOICE_PASS[row.order];
  return {
    motion: MOTION[row.verb], toll: row.situation === 'toll',
    prop: row.prop ? { id: 'prop', verb: 'prop', scanLabel: row.prop, dx: 54, dz: -28, radius: 9, mass: 48, next: 'hail' } : undefined,
    hail: row.hail, lines: row.color, interstitial: AUTHORED_COLOR_INTERSTITIALS[row.order],
    work: voice?.work || `${row.voice}: ${pickVariant(row.id, WORK_LINE_VARIANTS)}`,
    spoken: { ...row.receipts, ...voice?.receipts },
  };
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
  const story = recipe ? physicalStory(row, recipe) : storyFor(row);
  const primaryLine = recipe ? curatedHail(row) : (voicePass?.primaryLine ?? row.hail);
  const receipts = recipe
    ? Object.fromEntries(Object.entries(curatedReceipts(row, recipe)).map(([k, line]) => [k, line + ' — ' + row.title + '.']))
    : row.receipts;
  const data = {
    order: row.order, id: row.id, title: row.title, factionId: row.factionId,
    voice: row.voice, archetype: ARCH[row.actor], count: Math.max(row.cast, Number(recipe?.cast) || 0),
    choices, story,
    shape: { situation: row.situation, place: row.place, twist: row.twist, actor: row.actor },
    stranger: STRANGERS[row.id],
    physical: recipe ? { recipeId: recipe.kind, hasProp: recipe.prop === true } : undefined,
    primaryLine: primaryLine === story.hail ? undefined : primaryLine,
    receipts: JSON.stringify(receipts) === JSON.stringify(story.spoken) ? undefined : receipts,
  };
  const fields = Object.entries(data).filter(([, value]) => value !== undefined);
  const text = '  {\n' + fields.map(([key, value]) =>
    '    ' + key + ': ' + JSON.stringify(value) + ',').join('\n') + '\n  },';
  return voicePass?.expr
    ? text.replace(`"__VOICE_PASS_EXPR_${row.order}__"`, () => voicePass.expr)
    : text;
}

function renderCatalog(rows) {
  const voices = [...new Set(Object.values(VOICE_PASS).map(v => v.importName).filter(Boolean))];
  return [
    '// Generated by scripts/build-lived-vignettes.mjs. Edit the stories there.',
    "import { livedEncounter } from '../livedVignette.js';",
    "import { " + voices.join(', ') + " } from '../communityPersonality.js';",
    '',
    'export default Object.freeze([',
    ...rows.map(rowText),
    '].map(livedEncounter));',
    '',
  ].join('\n');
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
for (const row of ambientRows) {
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
for (const row of ambientRows) {
  if (existingIds.has(row.encounterId)) throw new Error(`id collides with shipped encounter ${row.encounterId}`);
}
for (const key of Object.keys(RC459_RECIPES)) {
  if (!all.some(r => r.order === Number(key))) throw new Error('Missing physical recipe order ' + key);
}

export function renderLivedVignettes() {
  return new Map([['lived.generated.js', renderCatalog(structuredClone(all))]]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const write = process.argv.includes('--write');
  let drift = 0;
  for (const [name, text] of renderLivedVignettes()) {
    const path = join(DIR, name);
    if (existsSync(path) && readFileSync(path, 'utf8').replaceAll('\r\n', '\n') === text) continue;
    drift++;
    if (write) writeFileSync(path, text);
    else console.log('Would update ' + path);
  }
  console.log(`${all.length} lived vignettes, ${ambientRows.length} ambient scenes, ${drift} ${write ? 'written' : 'pending'}`);
  if (!write && drift) process.exitCode = 1;
}
