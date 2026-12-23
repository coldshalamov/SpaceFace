// mail.js — PULSE-MAIL (build_map row 435).
//
// The pilot's mailbox: cast letters, job offers, spam in the house voice, fan and hate mail
// after feats, bills, and letters meant for Captain Maera Vols's lost crew — 130+ authored
// letters, every one gated by a real event or a deterministic time window. Nothing here
// arrives untriggered: the mail system (src/systems/mail.js) only delivers a letter when
// EVERY entry in `triggers` holds against live state or a bus event it actually witnessed.
//
// Trigger vocabulary (each object is one conjunct; all must hold):
//   { type: 'event',   name: '<bus event>', match?: { field: value | { gte } } }
//                     a bus event the system witnessed (see MAIL_EVENT_NAMES)
//   { type: 'day',     at: n }               day index (simTime / DAY_S) >= n
//   { type: 'window',  fromDay: a, toDay: b }day index inside [a, b] inclusive
//   { type: 'beat',    at: n }               story.beatIndex >= n
//   { type: 'stat',    stat: '<player.stats key>', gte: n }
//   { type: 'deed',    kind: '<deed kind>' } the deed Record already holds one
//   { type: 'rep',     faction: '<faction id>', gte: n }
//   { type: 'heat',    gte: n }              player.heat >= n
//   { type: 'flag',    flag: '<story flag>' }story.flags[flag] truthy
//   { type: 'cargo',   commodity: '<cmdty id>', gte?: n }
//   { type: 'docked',  station: '<station id>' }
//   { type: 'ship',    ship: '<ship id>' }   an owned hull
//   { type: 'ownedShips', gte: n }          owned hull count >= n (second hull onward)
//   { type: 'credits', gte: n }
//
// Pure data: stable `mail_*` ids, authored text, deterministic trigger lists. No state reads,
// no RNG — the evaluator lives in the system.

export const MAIL_DAY_S = 600;

/** Bus events the mail system subscribes to — every event trigger below names one of these. */
export const MAIL_EVENT_NAMES = Object.freeze([
  'dock:docked',
  'jump:arrive',
  'economy:tradeCompleted',
  'service:completed',
  'law:fineAssessed',
  'law:killedAdjudicated',
  'entity:killed',
  'heat:changed',
  'warrant:hunterDisabled',
  'warrant:hunterEscaped',
  'warrant:hunterOffer',
  'mission:completed',
  'craft:complete',
  'ship:purchased',
  'player:death',
  'economy:debtEscalated',
  'contract:clauseHonored',
  'contract:clauseBroken',
  'automation:assetLost',
  'automation:assetDistressed',
  'fuel:empty',
  'poi:identified',
  'signal:surveyFiled',
  'encounter:resolved',
  'economy:eventStarted',
  'endgame:finaleCompleted',
]);

export const MAIL_KINDS = Object.freeze(['cast', 'job', 'spam', 'fan', 'hate', 'bill', 'crew']);

const E = (name, match) => ({ type: 'event', name, ...(match ? { match } : {}) });
const DAY = (at) => ({ type: 'day', at });
const WINDOW = (fromDay, toDay) => ({ type: 'window', fromDay, toDay });
const BEAT = (at) => ({ type: 'beat', at });
const STAT = (stat, gte) => ({ type: 'stat', stat, gte });
const DEED = (kind) => ({ type: 'deed', kind });
const REP = (faction, gte) => ({ type: 'rep', faction, gte });
const HEAT = (gte) => ({ type: 'heat', gte });
const FLAG = (flag) => ({ type: 'flag', flag });
const CARGO = (commodity, gte) => ({ type: 'cargo', commodity, ...(gte ? { gte } : {}) });
const OWNSHIPS = (gte) => ({ type: 'ownedShips', gte });

export const MAIL_LETTERS = Object.freeze([
  {
    id: 'mail_guilt_read_back', kind: 'cast', from: 'DISPOSAL OF GUILT, PROFESSIONAL',
    subject: 'THE RECORD, READ BACK',
    // The delivery owner supplies the exact accepted recordText. This is not a substitute
    // body: old count-only filings have no recoverable verbatim record and do not invent one.
    body: 'The cabinet opens the accepted filing. The record is read back exactly as it was filed.',
    triggers: [FLAG('guilt_filed')], // delivery additionally reads the canonical completed finale
  },
  {
    id: 'mail_heard_the_count', kind: 'cast', from: 'A Foundry regular',
    subject: 'COUNT ’EM',
    body: 'You caught the rail at the bell. The Pitborn heard about it and are delighted. '
      + 'That engineer has been asked, firmly, to leave the pitch to the bell next time. '
      + 'He has declined, warmly. Come back on a shift change. We will keep you a place.',
    triggers: [FLAG('heard_the_count_sung')],
  },
  // ── CAST — letters from the named figures (26 of them) ─────────────────────────────
  {
    id: 'mail_kael_01', kind: 'cast', from: 'Kael',
    subject: 'You still owe me a drink',
    body: 'Six months inside and there you are on the berth board. First bell at the bar. Bring enough for two.',
    triggers: [DAY(2)],
  },
  {
    id: 'mail_kael_02', kind: 'cast', from: 'Kael',
    subject: 'Quinn’s quiet runs',
    body: 'If Quinn offers you a run off the board, ask who flew the last one. Watch what she does with the glass.',
    triggers: [BEAT(1), E('dock:docked')],
  },
  {
    id: 'mail_kael_03', kind: 'cast', from: 'Kael',
    subject: 'Saw your name on a wire',
    body: 'Heard that rock go from the next ring. Knew it was you before they read the name out.',
    triggers: [DEED('ore_flood')],
  },
  {
    id: 'mail_kessler_01', kind: 'cast', from: 'Kessler',
    subject: 'Light again',
    body: 'Line four came up light. Close enough to pass. I weighed it twice.',
    triggers: [E('economy:tradeCompleted', { side: 'sell' }), STAT('tradesCount', 4)],
  },
  {
    id: 'mail_hale_01', kind: 'cast', from: 'Hale',
    subject: 'Your fine',
    body: 'I’m the one who put your number on the radio. I’d like to go the rest of this shift without hearing it again.',
    triggers: [E('law:fineAssessed')],
  },
  {
    id: 'mail_slate_01', kind: 'cast', from: 'Slate',
    subject: 'Your welds',
    body: 'I put my mark on that plate. Run your nail along the weld before a long burn. If it catches, bring her back.',
    triggers: [E('service:completed', { type: 'repair' })],
  },
  {
    id: 'mail_quinn_01', kind: 'cast', from: 'Quinn',
    subject: 'Same rates',
    body: 'Third stool’s yours. Found your tab under it when I took over.',
    triggers: [DAY(3)],
  },
  {
    id: 'mail_quinn_02', kind: 'cast', from: 'Quinn',
    subject: 'A thing left at the bar',
    body: 'Someone left a chip under the rail. Says TESSERA. I know what’s on it. Bring cash.',
    triggers: [FLAG('volsEchoUnlocked'), DAY(5)],
  },
  {
    id: 'mail_voss_01', kind: 'cast', from: 'Voss',
    subject: 'Same rock',
    body: 'Two crews want the same rock. One brought a flag. The other brought a drill. Guess who I’m betting on.',
    triggers: [STAT('tradesCount', 8), DAY(4)],
  },
  {
    id: 'mail_vale_01', kind: 'cast', from: 'Office of Director Vale',
    subject: 'Courtesy notice',
    body: 'The Directorate observes your throughput with professional interest. Continued compliance is the cheapest form of privacy currently offered. No reply is required or read.',
    triggers: [BEAT(4), DAY(8)],
  },
  {
    id: 'mail_elroy_01', kind: 'cast', from: 'Elroy',
    subject: 'The recycler',
    body: 'I was up to my elbows in that recycler. You’ve seen what they called it. Thanks for holding fire.',
    triggers: [BEAT(2), DAY(5)],
  },
  {
    id: 'mail_mira_01', kind: 'cast', from: 'Mira',
    subject: 'Seals match',
    body: 'Counted every seal myself. All there. I got home in time to see my kid awake.',
    triggers: [STAT('tradesCount', 12), DAY(6)],
  },
  {
    id: 'mail_rook_01', kind: 'cast', from: 'Rook',
    subject: 'The hunter',
    body: 'You put a hunter out of work. Ever thought of taking the other end of that job?',
    triggers: [E('warrant:hunterDisabled')],
  },
  {
    id: 'mail_kurtz_01', kind: 'cast', from: 'The Ashfall Desk',
    subject: 'The ledger kept running',
    body: 'You walked the station and the station noticed. That is all the letter says. It has been waiting longer than you have been flying.',
    triggers: [E('jump:arrive', { sectorId: 'sector_ashfall_reach' }), BEAT(6)],
  },
  {
    id: 'mail_yune_01', kind: 'cast', from: 'Clerk Yune',
    subject: 'Found it',
    body: 'I found the file. It’s sealed. Bring clearance or a reason I’d risk my job.',
    triggers: [BEAT(3), DAY(6)],
  },
  {
    id: 'mail_rey_01', kind: 'cast', from: '"Coldburn" Rey',
    subject: 'Your lane etiquette',
    body: 'You run the corridor like you own a share of it. You do not. But you run it like someone who might someday, and that is worth a wave instead of a warning.',
    triggers: [STAT('tradesCount', 16), DAY(8)],
  },
  {
    id: 'mail_suhl_01', kind: 'cast', from: 'Dr. Iren Suhl',
    subject: 'What your scanner heard',
    body: 'I played your scan back slower. There’s a gap after each call. Something’s waiting for an answer.',
    triggers: [E('signal:surveyFiled')],
  },
  {
    id: 'mail_orrin_01', kind: 'cast', from: 'Warrant Orrin',
    subject: 'For the record',
    body: 'You were told the case is testimony. It is. So is this letter. When they ask who corroborated, the answer is already filed under your name.',
    triggers: [FLAG('orrinPathOpen'), DAY(10)],
  },
  {
    id: 'mail_vane_01', kind: 'cast', from: 'Boss Sker Vane',
    subject: 'Lane tolls',
    body: 'I know your ship by the scorch on it. Pay up before I have to come alongside.',
    triggers: [HEAT(0.35), E('heat:changed')],
  },
  {
    id: 'mail_senna_01', kind: 'cast', from: '"Dustwife" Senna',
    subject: 'Come home',
    body: 'I keep the names of the missing. I’ve crossed yours out twice now. Come home before I need another page.',
    triggers: [DEED('pod_rescued')],
  },
  {
    id: 'mail_latch_01', kind: 'cast', from: 'Latch-Child',
    subject: 'kzzt. hull. yours?',
    body: 'found metal. warm metal. you flew close and the old parts woke. latch-child keeps what latch-child finds. come take it or leave it warm.',
    triggers: [BEAT(3), DAY(6)],
  },
  {
    id: 'mail_question_01', kind: 'cast', from: 'The Question',
    subject: 'Why do you fly?',
    body: 'Every answer you gave someone else is on file somewhere. The question remains open because none of them matched. Answer when the answer changes.',
    triggers: [DAY(9)],
  },
  {
    id: 'mail_dorin_01', kind: 'cast', from: '"Filecleaver" Dorin',
    subject: 'Seal logs',
    body: 'I broke open the seal log because somebody had to. Your name is on a clean page in a dirty book. Guard the page; the book does not get cleaner.',
    triggers: [BEAT(4), DAY(7)],
  },
  {
    id: 'mail_vonn_01', kind: 'cast', from: 'Lira Vonn',
    subject: 'On the record, off the wire',
    body: 'They want a piece on the outlaw kills. I’ve heard from the patrol. Let me hear it from the pilot.',
    triggers: [DEED('kill_outlaw'), STAT('kills', 3)],
  },
  {
    id: 'mail_zell_01', kind: 'cast', from: 'Tinker Zell',
    subject: 'That thing you bought',
    body: 'Start her cold. If she knocks, bring her round. I can tell you what that cost you by ear.',
    triggers: [E('ship:purchased')],
  },
  {
    id: 'mail_mara_01', kind: 'cast', from: 'Mara',
    subject: 'We saw the lights',
    body: 'The little one asked why you stopped. I said you saw our light. She wanted me to tell you she was the one flashing it.',
    triggers: [DEED('pod_rescued')],
  },
  {
    id: 'mail_kell_01', kind: 'cast', from: '"Wraith" Kell',
    subject: 'Your manifest, page nine',
    body: 'Nothing is on page nine. That is the problem. Page nine is where the cargo you did not buy gets listed. Check your holds. Then decide who to bill.',
    triggers: [FLAG('manifestPageNine'), DAY(8)],
  },
  {
    id: 'mail_doss_01', kind: 'cast', from: 'Prof. Halev Doss',
    subject: 'Who was in the pod?',
    body: 'Everyone wrote down the ship’s name. Did anyone ask the person you pulled out? I’d like theirs too.',
    triggers: [DEED('pod_rescued'), BEAT(2)],
  },

  // ── JOB — offers that arrive because something real happened ───────────────────────
  {
    id: 'mail_job_mts_01', kind: 'job', from: 'MTS Freight Desk',
    subject: 'Freight work',
    body: 'We need a regular on the freight run. Same lane, same seals. Boring money spends fine.',
    triggers: [STAT('tradesCount', 6), E('economy:tradeCompleted')],
  },
  {
    id: 'mail_job_mts_02', kind: 'job', from: 'MTS Bond Office',
    subject: 'Bonded work',
    body: 'You finish jobs. We need that in a pilot. On a bonded run you put some of your own money up front.',
    triggers: [STAT('missionsDone', 4), E('mission:completed')],
  },
  {
    id: 'mail_job_dmc_01', kind: 'job', from: 'DMC Survey Board',
    subject: 'Breaker wanted',
    body: 'Saw how you broke that rock. We need cutters in the belt who can leave the crew in one piece.',
    triggers: [DEED('ore_flood')],
  },
  {
    id: 'mail_job_dmc_02', kind: 'job', from: 'DMC Tally Desk',
    subject: 'Ride flank',
    body: 'Our haulers carry ore where the guns ought to go. We need a pilot between them and the raiders.',
    triggers: [DEED('kill_outlaw'), STAT('kills', 2)],
  },
  {
    id: 'mail_job_scn_01', kind: 'job', from: 'Concord Recruiting',
    subject: 'Patrol work',
    body: 'You answered a distress call on your own fuel. We could use you on patrol.',
    triggers: [DEED('pod_rescued')],
  },
  {
    id: 'mail_job_scn_02', kind: 'job', from: 'Concord Customs Desk',
    subject: 'Bounty work',
    body: 'They fired first. You finished it. We’ve got names on the bounty board if you want paying next time.',
    // Only a kill the law cleared as lawful (a hostile who started it); never an accident or a charge.
    triggers: [E('law:killedAdjudicated', { outcome: 'lawful' })],
  },
  {
    id: 'mail_job_quiet_01', kind: 'job', from: 'A Quiet Courier',
    subject: 'Sealed cargo',
    body: 'Can you fly a sealed load past a patrol? Good. Leave it sealed when you get there.',
    triggers: [CARGO('cmdty_narcotics'), E('dock:docked')],
  },
  {
    id: 'mail_job_quiet_02', kind: 'job', from: 'A Quiet Courier',
    subject: 'That price on you',
    body: 'You can fly with a price on your head. Most of our work starts about there.',
    triggers: [HEAT(0.5), E('heat:changed')],
  },
  {
    id: 'mail_job_reach_01', kind: 'job', from: 'Crimson Reach Toll Desk',
    subject: 'Collector wanted',
    body: 'You got past a lawful hull. Think you could stop one? We need a collector on the toll lane.',
    triggers: [DEED('kill_lawful'), HEAT(0.2)],
  },
  {
    id: 'mail_job_archive_01', kind: 'job', from: 'The Archive',
    subject: 'What’s out there?',
    body: 'Bring us fixes on wrecks and anything else you can put a name to. We’ve got plenty of guesses.',
    triggers: [E('poi:identified'), E('signal:surveyFiled')],
  },
  {
    id: 'mail_job_free_01', kind: 'job', from: 'Free Frontier Dispatch',
    subject: 'Frontier runner wanted',
    body: 'We hear you stopped for a pod. Out here you might be the only pilot close enough. We need runners like that.',
    triggers: [DEED('pod_rescued'), REP('faction_free', 5)],
  },
  {
    id: 'mail_job_helix_01', kind: 'job', from: 'Helix Directorate',
    subject: 'Measurement contract',
    body: 'Your flight telemetry is an outlier the Directorate wishes to study. A measurement contract pays for unmodified flight data. The hull stays yours. The data becomes ours.',
    triggers: [STAT('kills', 8), DAY(9)],
  },
  {
    id: 'mail_job_vael_01', kind: 'job', from: 'Vael Tide-Office',
    subject: 'Deep-current runner',
    body: 'Deep freight’s moving. Go with the current. Last pilot fought it and we’re still short a ship.',
    triggers: [E('jump:arrive', { sectorId: 'sector_veil_nebula' })],
  },
  {
    id: 'mail_job_choir_01', kind: 'job', from: 'Choir Supply Clerk',
    subject: 'Lamp oil',
    body: 'We’re down to wicks and the last can of oil. Need a hauler for the vigil. We pay in Choir coin.',
    triggers: [DAY(5), REP('faction_choir', 0)],
  },
  {
    id: 'mail_job_fence_01', kind: 'job', from: 'Berth Fence',
    subject: 'Getaway',
    body: 'I’ve got a load worth getting caught over. Work out how you’ll get clear before you take it.',
    triggers: [HEAT(0.15), DAY(4)],
  },
  {
    id: 'mail_job_understory_01', kind: 'job', from: 'The Understory',
    subject: 'Below-deck courier',
    body: 'Next time you’re at Ashcache, look down the lift shaft. That’s how far the freight has to go.',
    triggers: [E('dock:docked', { stationId: 'station_ashcache' })],
  },
  {
    id: 'mail_job_verge_01', kind: 'job', from: 'Verge-Layer Dispatch',
    subject: 'Gate-key courier',
    body: 'Certain doors open for the right cargo and no other. You carry the right silhouette. The pay is in routes the charts have not earned yet.',
    triggers: [BEAT(5), DAY(9)],
  },
  {
    id: 'mail_job_pitborn_01', kind: 'job', from: 'Pitborn Steward',
    subject: 'Pit work, honest weight',
    body: 'Wrecks in the Pit are still worth stripping. Watch who’s working the other side.',
    triggers: [E('jump:arrive', { sectorId: 'sector_ashfall_reach' })],
  },
  {
    id: 'mail_job_fulfillment_01', kind: 'job', from: 'Fulfillment Dispatch',
    subject: 'Oversize load',
    body: 'Need a crate moved. We had to take the door off to get it out. Measure your hold first.',
    triggers: [STAT('missionsDone', 6), E('mission:completed')],
  },
  {
    id: 'mail_job_insurance_01', kind: 'job', from: 'Concord Mutual Adjustments',
    subject: 'First to the wreck',
    body: 'Get a picture of the wreck before the cutters get there. Hard to tell what sank a ship once it’s in pieces.',
    triggers: [E('entity:killed'), STAT('kills', 1)],
  },

  // ── SPAM — junk mail in the house voice ─────────────────────────────────────────────
  {
    id: 'mail_spam_01', kind: 'spam', from: 'Meridian Futures (Automated)',
    subject: 'BUY BEFORE THE NEXT STRIKE',
    body: 'We’ll sell you next shift’s ore before they even cut it. Dry hole? That’s your risk.',
    triggers: [DAY(2)],
  },
  {
    id: 'mail_spam_02', kind: 'spam', from: 'Concord Wellness Board',
    subject: 'CHEAPER AIR',
    body: 'Still paying full price for air? Share a line with the next bunk. Sleep in shifts.',
    triggers: [DAY(4)],
  },
  {
    id: 'mail_spam_03', kind: 'spam', from: 'Heirs of Sedna',
    subject: 'A FORTUNE IN FROZEN CREDITS',
    body: 'There’s a crate of old money on Sedna with your name on it. Send the lock fee and I’ll send the key.',
    triggers: [DAY(3)],
  },
  {
    id: 'mail_spam_04', kind: 'spam', from: 'Hull Warranty Desk',
    subject: 'LAST CALL FOR HULL COVER',
    body: 'We cover every plate on your ship. Welds, bolts and holes cost extra.',
    triggers: [E('ship:purchased')],
  },
  {
    id: 'mail_spam_05', kind: 'spam', from: 'Choir Outreach (Bulk)',
    subject: 'YOU ARE ALREADY SINGING',
    body: 'We heard you humming through the hull. Come sing at the vigil. First night’s free.',
    triggers: [DAY(6)],
  },
  {
    id: 'mail_spam_06', kind: 'spam', from: 'DMC Motivational Desk',
    subject: 'THE SHAFT MISSES YOU',
    body: 'Your drill’s still on the hook. Your bunk’s still warm. The next crew’s due in ten minutes.',
    triggers: [DAY(5)],
  },
  {
    id: 'mail_spam_07', kind: 'spam', from: 'Verge Wellness Cooperative',
    subject: 'YOUR GATE ANXIETY IS VALID',
    body: 'And it is billable. Attend one session and learn to fear the machinery professionally. Group rates for crew; the hull attends free.',
    triggers: [E('jump:arrive'), DAY(7)],
  },
  {
    id: 'mail_spam_08', kind: 'spam', from: 'Meridian Identity Bureau',
    subject: 'IS YOUR NAME WORKING FOR YOU?',
    body: 'Trademark your callsign before someone braver does. Filing fee today, royalties never, peace of mind pending.',
    triggers: [STAT('tradesCount', 10), DAY(11)],
  },
  {
    id: 'mail_spam_09', kind: 'spam', from: 'Helios Premium Docking',
    subject: 'BERTH IN STYLE',
    body: 'At Helios we can put you two bulkheads away from the grinders. Sleep through a whole shift.',
    triggers: [E('dock:docked', { stationId: 'station_helios' })],
  },
  {
    id: 'mail_spam_10', kind: 'spam', from: 'Unclaimed Cargo Syndicate',
    subject: 'CRATES WANT OWNERS',
    body: 'A warehouse of orphaned freight seeks loving pilots. Slight water damage. Slight legal damage. Adopt today.',
    triggers: [DAY(8)],
  },
  {
    id: 'mail_spam_11', kind: 'spam', from: 'The Fulfillment (Marketing)',
    subject: 'EVERYTHING, DELIVERED',
    body: 'If it exists, we ship it. If it does not exist, we ship the apology. Now hiring and selling, interchangeable verbs.',
    triggers: [DAY(10)],
  },
  {
    id: 'mail_spam_12', kind: 'spam', from: 'A Totally Real Notary',
    subject: 'KEEP YOUR CUT',
    body: 'Put your name on the find before your partner does. I’ve got a stamp and yesterday’s date.',
    triggers: [WINDOW(6, 14)],
  },
  {
    id: 'mail_spam_13', kind: 'spam', from: 'Pitborn Heritage Tours',
    subject: 'SEE THE PIT SAFELY',
    body: 'See the Pit through six inches of glass. The guide worked the drop. Ask him where the lift went.',
    triggers: [E('jump:arrive', { sectorId: 'sector_ashfall_reach' })],
  },
  {
    id: 'mail_spam_14', kind: 'spam', from: 'Belt Weather Authority',
    subject: 'SUBSCRIBE TO FORECASTS',
    body: 'Know which rocks will be rocks before you arrive. Premium tier tells you which rocks are lying.',
    triggers: [DAY(12)],
  },
  {
    id: 'mail_spam_15', kind: 'spam', from: 'Concord Bureau of Notifications',
    subject: 'YOU HAVE BEEN NOTIFIED',
    body: 'This notification fulfills all legal obligations of notification. Further notifications will be billed at the notifying rate.',
    triggers: [DAY(15)],
  },
  {
    id: 'mail_spam_16', kind: 'spam', from: 'Quiet Courier Recruitment',
    subject: 'EARN CREDITS FOR SAYING NOTHING',
    body: 'You already do it. Get paid for it. Interview process is entirely non-verbal. Bring a hold.',
    triggers: [HEAT(0.1), WINDOW(9, 30)],
  },
  {
    id: 'mail_spam_17', kind: 'spam', from: 'Archive Donations Desk',
    subject: 'DONATE YOUR OLD LOGS',
    body: 'Your flight logs are history the moment you make them. The Archive accepts all records, flattering or otherwise. Especially otherwise.',
    triggers: [STAT('missionsDone', 3), DAY(13)],
  },
  {
    id: 'mail_spam_18', kind: 'spam', from: 'Free Frontier Matchmaking',
    subject: 'LONELY LANES?',
    body: 'Meet other independent pilots for low-stakes escort arrangements and shared toll-dodging. Frontier rates apply.',
    triggers: [DAY(18)],
  },
  {
    id: 'mail_spam_19', kind: 'spam', from: 'Halev Doss Alumni Fund',
    subject: 'GIVE BACK TO THE ARCHIVE THAT GAVE YOU DEBT',
    body: 'Your tuition built a wing. Your donations could name a shelf. Every shelf is a small immortality.',
    triggers: [WINDOW(20, 30)],
  },
  {
    id: 'mail_spam_20', kind: 'spam', from: 'Wraith Insurance (Probably Real)',
    subject: 'SECONDHAND HULLS',
    body: 'If the last owner’s still aboard, we can arrange a second burial. Cash up front.',
    triggers: [DEED('pod_abandoned')],
  },

  // ── FAN — letters that arrive because the Record says you did something loud ───────
  {
    id: 'mail_fan_01', kind: 'fan', from: 'A belt crew',
    subject: 'You cleared the lane',
    body: 'Ran the lane with our lights on last night. First time in months.',
    triggers: [DEED('kill_outlaw'), STAT('kills', 2)],
  },
  {
    id: 'mail_fan_02', kind: 'fan', from: 'A hauler skipper',
    subject: 'The pod you towed in',
    body: 'I knew that crew. The company had already split their bunks up. Then you came in with the pod.',
    triggers: [DEED('pod_rescued')],
  },
  {
    id: 'mail_fan_03', kind: 'fan', from: 'A Concord rating',
    subject: 'Off the record',
    body: 'We were still getting our boots on when you took that outlaw down. Keep that between us.',
    triggers: [DEED('kill_outlaw'), REP('faction_scn', 10)],
  },
  {
    id: 'mail_fan_04', kind: 'fan', from: 'Quinn\'s bar',
    subject: 'Round on the house',
    body: 'Twelve pilots got up when I said your name. Had to tell them you weren’t buying.',
    triggers: [DEED('base_destroyed')],
  },
  {
    id: 'mail_fan_05', kind: 'fan', from: 'A mining family',
    subject: 'Thank you',
    body: 'Dad’s home. He’s trying to fix the cooker with one hand. Mum says you can come for dinner when he stops.',
    triggers: [DEED('pod_rescued'), DAY(4)],
  },
  {
    id: 'mail_fan_06', kind: 'fan', from: 'A Verge-Layer',
    subject: 'The gate opened for you',
    body: 'We watched. The machines do not open for most. Whatever the gate read in your silhouette, keep carrying it.',
    triggers: [E('encounter:resolved'), BEAT(5)],
  },
  {
    id: 'mail_fan_07', kind: 'fan', from: 'A junior trader',
    subject: 'Your fills moved the book',
    body: 'Half the desk bet on that shortage lasting. Wish I’d seen you coming in loaded.',
    triggers: [E('economy:tradeCompleted', { side: 'sell' }), STAT('tradesCount', 15)],
  },
  {
    id: 'mail_fan_08', kind: 'fan', from: 'An old captain',
    subject: 'You fly like her',
    body: 'I flew with Vols, once. The way you take a lane — the drift, the patience, the sudden violence when it is owed — it reads like her flight book. Do not tell anyone I said so.',
    triggers: [DEED('kill_outlaw'), BEAT(5)],
  },
  {
    id: 'mail_fan_09', kind: 'fan', from: 'A rescued witness',
    subject: 'I watched you fight',
    body: 'The raider had us cold. You turned straight into him. I could see the bottom of your ship from my seat.',
    // Only when the kill saved a hull from a raider (the verdict names the saved hull).
    triggers: [E('law:killedAdjudicated', { outcome: 'lawful', pirate: true })],
  },
  {
    id: 'mail_fan_10', kind: 'fan', from: 'A dockhand',
    subject: 'We heard what you did',
    body: 'I loaded your hold this morning. Checked every strap twice. Heard what you did to that base.',
    triggers: [DEED('base_destroyed'), STAT('kills', 6)],
  },
  {
    id: 'mail_fan_11', kind: 'fan', from: 'A Choir novice',
    subject: 'Your note',
    body: 'We read out the names from the pod at vigil. Then somebody stood up and read yours.',
    triggers: [DEED('pod_rescued'), REP('faction_choir', 3)],
  },
  {
    id: 'mail_fan_12', kind: 'fan', from: 'A smuggler (friendly)',
    subject: 'Respect where due',
    body: 'Saw what you brought in. I won’t tell the patrol if you don’t tell them where you got it.',
    triggers: [CARGO('cmdty_narcotics'), E('dock:docked')],
  },
  {
    id: 'mail_fan_13', kind: 'fan', from: 'The Question',
    subject: 'Why stay?',
    body: 'Someone asked why I stay out here. I told them about the pilot who took down an outlaw and stopped for a pod.',
    triggers: [DEED('pod_rescued'), DEED('kill_outlaw')],
  },
  {
    id: 'mail_fan_14', kind: 'fan', from: 'A new pilot',
    subject: 'You made it look possible',
    body: 'Two jobs done and you’re going out again. I’ve been sitting here with my hand on the latch for an hour.',
    triggers: [E('jump:arrive'), STAT('missionsDone', 2)],
  },
  {
    id: 'mail_fan_15', kind: 'fan', from: 'Meridian desk (unofficial)',
    subject: 'The route rumor',
    body: 'You cleaned up the lane. Now the boss wants to put the rates up. Thought you ought to know.',
    triggers: [DEED('kill_outlaw'), STAT('tradesCount', 12)],
  },

  // ── HATE — letters that arrive because the same Record is loud ────────────────────
  {
    id: 'mail_hate_01', kind: 'hate', from: 'A Concord deck officer',
    subject: 'Collateral',
    body: 'I used to work that base. I can still pick out the mess window in the wreckage.',
    triggers: [DEED('base_destroyed')],
  },
  {
    id: 'mail_hate_02', kind: 'hate', from: 'A raider\'s brother',
    subject: 'You know what you did',
    body: 'You left my brother out there. You’ve got his hull number. I’ve got yours.',
    triggers: [DEED('kill_outlaw'), STAT('kills', 4)],
  },
  {
    id: 'mail_hate_03', kind: 'hate', from: 'A DMC foreman',
    subject: 'Your ore flood',
    body: 'That rock you split paid you well. Fifty crews spent the week trying to sell ore for half what it cost to cut.',
    triggers: [DEED('ore_flood')],
  },
  {
    id: 'mail_hate_04', kind: 'hate', from: 'Customs Inspector Hale',
    subject: 'Your last inspection',
    body: 'I’ve got your number now. Next time I wave you down, stop.',
    triggers: [HEAT(0.4), E('heat:changed')],
  },
  {
    id: 'mail_hate_05', kind: 'hate', from: 'A pod\'s family',
    subject: 'You flew on',
    body: 'We kept the beacon on till the battery went. We heard you go past.',
    triggers: [DEED('pod_abandoned')],
  },
  {
    id: 'mail_hate_06', kind: 'hate', from: 'MTS Loss Desk',
    subject: 'Our load',
    body: 'We know our own seals. You can scrape the paint off the crate. It’s still ours.',
    triggers: [DEED('kill_lawful')],
  },
  {
    id: 'mail_hate_07', kind: 'hate', from: 'A Quiet courier',
    subject: 'You burned a fence',
    body: 'I put my name up for you. You walked. Next time you need a buyer, keep walking.',
    triggers: [DEED('fence_burned')],
  },
  {
    id: 'mail_hate_08', kind: 'hate', from: 'Concord Registry',
    subject: 'We know the ship',
    body: 'Three crews came in with the same description. One drew the dents from memory.',
    triggers: [DEED('kill_lawful'), HEAT(0.3)],
  },
  {
    id: 'mail_hate_09', kind: 'hate', from: 'A rival pilot',
    subject: 'My route',
    body: 'That lane paid my rent till you came along. I know your callsign now.',
    triggers: [DEED('kill_outlaw'), STAT('tradesCount', 10)],
  },
  {
    id: 'mail_hate_10', kind: 'hate', from: 'The Reach',
    subject: 'Toll notice',
    body: 'You took one of ours. Next time you come through I want to see who’s flying.',
    triggers: [DEED('kill_outlaw'), HEAT(0.45)],
  },
  {
    id: 'mail_hate_11', kind: 'hate', from: 'Warrant desk',
    subject: 'Hunter report',
    body: 'The hunter you dropped wants another go. I told him to get his ship fixed first.',
    triggers: [E('warrant:hunterDisabled')],
  },
  {
    id: 'mail_hate_12', kind: 'hate', from: 'A station crew',
    subject: 'Your dock slam',
    body: 'Berth four still lists. We worked a double getting that ring back on. Come in straight next time.',
    triggers: [DEED('dock_slam')],
  },
  {
    id: 'mail_hate_13', kind: 'hate', from: 'A Vael tidekeeper',
    subject: 'You dragged a hauler',
    body: 'You pulled a loaded hauler sideways in the current. Do you know how long it takes to turn one round?',
    triggers: [DEED('hauler_dragged')],
  },
  {
    id: 'mail_hate_14', kind: 'hate', from: 'Anonymous',
    subject: 'The ballad',
    body: 'They wrote a ballad about your run. I was in the second verse. There is no third verse for me. The singer never asked.',
    triggers: [DEED('base_destroyed'), HEAT(0.2)],
  },
  {
    id: 'mail_hate_15', kind: 'hate', from: 'Pitborn steward',
    subject: 'The pit saw',
    body: 'We saw what you took off that wreck. Come down to the Pit and tell us who it belonged to.',
    triggers: [DEED('pod_captured')],
  },

  // ── BILLS — invoices that arrive because something cost money ─────────────────────
  {
    id: 'mail_bill_01', kind: 'bill', from: 'Berth Office',
    subject: 'Your berth',
    body: 'You’ve got the berth while you’re on the clamps. Leave room for the tug on your way out.',
    triggers: [E('dock:docked'), DAY(1)],
  },
  {
    id: 'mail_bill_02', kind: 'bill', from: 'Yard Ledger',
    subject: 'The patch',
    body: 'Plate and rod came out of our stock. The old plate came off in my hands.',
    triggers: [E('service:completed', { type: 'repair' })],
  },
  {
    id: 'mail_bill_03', kind: 'bill', from: 'Concord Customs',
    subject: 'Pay the fine',
    body: 'You’ve got a fine to settle. Bring money. We’ve heard the rest.',
    triggers: [E('law:fineAssessed')],
  },
  {
    id: 'mail_bill_04', kind: 'bill', from: 'Fuel Cooperative',
    subject: 'Dry tank',
    body: 'Ran her dry. Price up a few spare cells before you go out again.',
    triggers: [E('fuel:empty')],
  },
  {
    id: 'mail_bill_05', kind: 'bill', from: 'Concord Debt Office',
    subject: 'Hunters',
    body: 'Your debt’s a bounty now. Somebody’s going to try to collect.',
    triggers: [E('economy:debtEscalated')],
  },
  {
    id: 'mail_bill_06', kind: 'bill', from: 'Insurance Desk',
    subject: 'Your share of the tow',
    body: 'Check the tow cost at the dock. That’s where you’ll see what came out of your pocket.',
    triggers: [E('player:death')],
  },
  {
    id: 'mail_bill_07', kind: 'bill', from: 'Gantry Crew Local',
    subject: 'Bent ring',
    body: 'Took the whole shift to straighten the ring. Next time, brake before you see our faces.',
    triggers: [DEED('dock_slam')],
  },
  {
    id: 'mail_bill_08', kind: 'bill', from: 'Quiet Brokerage',
    subject: 'Handling fee',
    body: 'We moved your freight. I want my cut before you tell me where the next load is.',
    triggers: [CARGO('cmdty_narcotics'), E('economy:tradeCompleted', { side: 'sell' })],
  },
  {
    id: 'mail_bill_09', kind: 'bill', from: 'Warrant Processing',
    subject: 'Price on your hull',
    body: 'Your hull’s worth money to a hunter now. Watch who falls in behind you.',
    triggers: [DEED('wanted_tier')],
  },
  {
    id: 'mail_bill_10', kind: 'bill', from: 'Hunter\'s Guild',
    subject: 'Our hunter',
    body: 'You put one of ours in the yard. He’s asked us to keep your name on the wall.',
    triggers: [E('warrant:hunterDisabled')],
  },
  {
    id: 'mail_bill_11', kind: 'bill', from: 'Storage Annex',
    subject: 'Your goods',
    body: 'There’s a lot here with your name on it. Nobody’s keen to say where it came from.',
    triggers: [DEED('fence_burned')],
  },
  {
    id: 'mail_bill_12', kind: 'bill', from: 'Automation Registry',
    subject: 'Lost gear',
    body: 'You’re a machine short. We’ve stopped looking for it.',
    triggers: [E('automation:assetLost')],
  },
  {
    id: 'mail_bill_13', kind: 'bill', from: 'Crafting Guild',
    subject: 'Parts used',
    body: 'Job’s done. If you’re making another, count what’s left in the bins first.',
    triggers: [E('craft:complete')],
  },
  {
    id: 'mail_bill_14', kind: 'bill', from: 'Concord Probate',
    subject: 'Next of kin',
    body: 'We told your next of kin we’d lost you. If you get this, call them.',
    triggers: [E('player:death'), DAY(3)],
  },
  {
    id: 'mail_bill_15', kind: 'bill', from: 'Lane Authority',
    subject: 'Your crossing',
    body: 'Patrol’s asking which way you went after the jump. They had your number right.',
    triggers: [HEAT(0.25), E('jump:arrive')],
  },

  // ── CREW — letters for Captain Maera Vols's lost crew, arriving misdirected ────────
  {
    id: 'mail_crew_01', kind: 'crew', from: 'J. Pell (Tessera, drive)',
    subject: 'To whoever has her hull',
    body: 'Maera owed me a bottle. If you’re flying the Tessera, drink it for her. Easy on the drive. I know how old it is.',
    triggers: [BEAT(1), DAY(2)],
  },
  {
    id: 'mail_crew_02', kind: 'crew', from: 'Sister Wenn',
    subject: 'The old crew\'s tab',
    body: 'Vols kept a list of the shifts we covered for each other. I still owe her two. I’d work them tonight.',
    triggers: [BEAT(2), DAY(4)],
  },
  {
    id: 'mail_crew_03', kind: 'crew', from: 'R. Ash (Tessera, cargo)',
    subject: 'Missing crew',
    body: 'Some of us got out in pods. If you pull one of ours in, tell them the ship kept flying.',
    triggers: [DEED('pod_rescued')],
  },
  {
    id: 'mail_crew_04', kind: 'crew', from: 'The Quartermaster',
    subject: 'Spare seals',
    body: 'I still hold the Tessera\'s spare custody seals from before she was lost. They authenticate to her signature. If the hull is yours now, they are yours — no charge, she hated paying twice.',
    triggers: [FLAG('volsBlackBoxRecovered'), DAY(9)],
  },
  {
    id: 'mail_crew_05', kind: 'crew', from: 'M. Osei (Tessera, nav)',
    subject: 'The jump she never took',
    body: 'Maera plotted a route she never filed — the one that was supposed to buy us all out. It is in the black box if you found it. The route was real. So was the buyout. Finish it if you dare.',
    triggers: [FLAG('volsBlackBoxRecovered'), BEAT(4), DAY(10)],
  },
  {
    id: 'mail_crew_06', kind: 'crew', from: 'T. Brandt (Tessera, comms)',
    subject: 'Her mayday habit',
    body: 'Maera answered every mayday. Even the one that cost her. I used to sit there with my hand on the volume.',
    triggers: [DEED('pod_rescued'), BEAT(3)],
  },
  {
    id: 'mail_crew_07', kind: 'crew', from: 'A Vols cousin',
    subject: 'Personal effects',
    body: 'The wreck left her locker unclaimed. A photo, two medals she never wore, and a book with a name in it. If the hull comes home, the locker does too.',
    triggers: [E('jump:arrive', { sectorId: 'sector_ashfall_reach' })],
  },
  {
    id: 'mail_crew_08', kind: 'crew', from: 'E. Vorn (Tessera, gunner)',
    subject: 'Her standing order',
    body: 'Standing order, never countermanded: if the Tessera takes fire, the crew hits the pods before the hull hits the floor. Whoever is crew now should know the order stood.',
    triggers: [DEED('kill_lawful'), BEAT(5)],
  },
  {
    id: 'mail_crew_09', kind: 'crew', from: 'Dock crew, Helios',
    subject: 'The berth she kept',
    body: 'We still paint berth nine for Captain Vols. It’s paid through the season. I’ve got paint left.',
    triggers: [E('dock:docked', { stationId: 'station_helios' }), BEAT(2)],
  },
  {
    id: 'mail_crew_10', kind: 'crew', from: 'L. Ilex (Tessera, medic)',
    subject: 'The pod protocol',
    body: 'People first. Then cargo. Maera used to make us say it before she’d open the bay.',
    triggers: [DEED('pod_rescued'), DAY(6)],
  },
  {
    id: 'mail_crew_11', kind: 'crew', from: 'Registry Clerk',
    subject: 'Crew list',
    body: 'I’ve got the Tessera’s last crew list here. Someone took every name off it.',
    triggers: [BEAT(3), DAY(6)],
  },
  {
    id: 'mail_crew_12', kind: 'crew', from: 'A survivor\'s brother',
    subject: 'Thank you for flying her',
    body: 'My sister shipped under Vols and never shipped home. Seeing the hull on the board again felt like a visit. Do whatever she was going to do; she would have liked the company.',
    triggers: [DEED('kill_outlaw'), BEAT(4)],
  },
  {
    id: 'mail_crew_13', kind: 'crew', from: 'The First Mate',
    subject: 'Her real manifest',
    body: 'What Maera was actually hauling is not on any manifest — it is why the hull went down and why it came back up. When you find the page, the page finds you.',
    triggers: [FLAG('manifestPageNine'), BEAT(6), DAY(12)],
  },
  {
    id: 'mail_crew_14', kind: 'crew', from: 'K. Asha (Tessera, engineer)',
    subject: 'The ghost in the drive',
    body: 'The Tessera’s drive sings just as you need to hear the radio. Maera used to sing back.',
    triggers: [E('jump:arrive'), BEAT(3)],
  },
  {
    id: 'mail_crew_15', kind: 'crew', from: 'Dockmaster\'s archive',
    subject: 'The last inspection',
    body: 'Her last inspection before the loss is a matter of record. It reads like a warning and a eulogy. Whatever the hull is now, it was loved in paperwork once.',
    triggers: [E('dock:docked'), BEAT(5)],
  },

  // ── ATT U-09 remainder — second tranche across the same kinds ─────────────────────
  {
    id: 'mail_slate_02', kind: 'cast', from: 'Slate',
    subject: 'The plate, again',
    body: 'I stamped your hull plate once and word is you treat it like a dare now. The weld holds because I made it hold. Stop testing my signature.',
    triggers: [DEED('stunt'), DAY(7)],
  },
  {
    id: 'mail_senna_02', kind: 'cast', from: '"Dustwife" Senna',
    subject: 'Another name stayed wrong',
    body: 'Two more hulls went on the wrong side of my list this month. Yours keeps refusing to stay written. I have started keeping your page in a different drawer.',
    triggers: [DEED('pod_rescued'), DAY(9)],
  },
  {
    id: 'mail_question_02', kind: 'cast', from: 'The Question',
    subject: 'An answer, partial',
    body: 'You answered the last thing that asked by outlasting it. That was not an answer. It was evidence. The question remains open.',
    triggers: [DEED('hunter_outran'), DAY(9)],
  },
  {
    id: 'mail_job_union_01', kind: 'job', from: 'Salvage Assessors Local',
    subject: 'Wreck photos',
    body: 'Get the whole hull in the picture. We need to see what was still bolted on when you got there.',
    triggers: [E('encounter:resolved'), STAT('missionsDone', 5)],
  },
  {
    id: 'mail_spam_21', kind: 'spam', from: 'Concord Rest Registry',
    subject: 'UNLICENSED IDLE TIME FOUND',
    body: 'Our auditors detected four minutes of unbilled calm in your last berth stay. License your leisure or return the minutes. Appeals processed in order of despair.',
    triggers: [E('dock:docked'), DAY(10)],
  },
  {
    id: 'mail_spam_22', kind: 'spam', from: 'Vigilance Mutual',
    subject: 'HOW FAR WILL YOUR POD GET?',
    body: 'Ask what a tow costs from the far side of the belt. Then ask what we charge for cover.',
    triggers: [E('player:death'), DAY(3)],
  },
  {
    id: 'mail_fan_16', kind: 'fan', from: 'The relief watch',
    subject: 'You slowed down',
    body: 'Third watch saw you slow for the pod. It was my kid on the other end of that light.',
    triggers: [DEED('pod_rescued'), DAY(4)],
  },
  {
    id: 'mail_hate_16', kind: 'hate', from: 'A toll keeper\'s sister',
    subject: 'The gate you broke',
    body: 'He kept that gate eleven years. Knew every hull by its lights. What’s he going to do now?',
    triggers: [DEED('base_destroyed')],
  },
  {
    id: 'mail_bill_16', kind: 'bill', from: 'Notary of Transit',
    subject: 'Your fine',
    body: 'I was on watch when they fined you. If anybody asks, I saw the whole thing.',
    triggers: [E('law:fineAssessed'), DAY(2)],
  },
  {
    id: 'mail_crew_16', kind: 'crew', from: 'The navigator\'s apprentice',
    subject: 'Her margin notes',
    body: 'Captain Vols wrote routes in the chart margins in pencil, so the ship could change its mind. If the Tessera still carries her charts, page sixty-one is hers.',
    triggers: [E('jump:arrive'), BEAT(4)],
  },
  // ── The freighter you saved sends word — escorts end at a berth; these arrive after ──
  {
    id: 'mail_fan_17', kind: 'fan', from: 'Convoy lead, second berth',
    subject: 'We’re in',
    body: 'We made the berth. Crew took a vote on what to call you. The polite version’s on the wall.',
    triggers: [E('mission:completed', { type: 'escort' }), DAY(2)],
  },
  {
    id: 'mail_fan_18', kind: 'fan', from: 'A loadmaster',
    subject: 'It is girders now',
    body: 'That ore you brought through is holding up a roof now. I work under it.',
    triggers: [E('mission:completed', { type: 'escort' }), DAY(5)],
  },
  {
    id: 'mail_job_15', kind: 'job', from: 'Convoy Dispatch, Lido Line',
    subject: 'Ride with us again',
    body: 'Heard you flew flank and got the convoy in. I’d take you on the next run.',
    triggers: [E('mission:completed', { type: 'escort' }), STAT('missionsDone', 4)],
  },

  // ── special-500 Phase 2 (batch 1, mail family) ─────────────────────────────────────
  // SP2-018 "The Manifest That Reads You" — mail leg. The hail half of the unit (the
  // weigh-slip buoy's contactHail variants, gated on an empty hold and 0 credits) is a
  // separate build; it writes flag `weighslip_intent`. Until that leg lands the letter
  // waits, gated and honest — the evaluator delivers nothing without the flag.
  {
    id: 'mail_hale_special500_weighslip', kind: 'cast', from: 'Hale',
    subject: 'REF T-9 — intent reading, noted',
    body: 'Buoy T-9 filed an intent reading on you. Standard. Ignore it. I ignore mine. '
      + 'For the record you did not ask for: the buoy reads hold mass, transponder age, and how long '
      + 'you hesitated before the hail. The hesitation is the field it files. It goes in a drawer at '
      + 'the customs clamp zone with ten thousand identical drawers, and nobody reads them unless '
      + 'somebody dies, and then everybody reads them. Yours says PENDING. Keep it pending. A pilot '
      + 'with no intentions is a pilot whose paperwork I never have to open. That is a compliment. '
      + 'File it where you file everything else.',
    triggers: [FLAG('weighslip_intent')],
  },
  // SP2-041 "The Previous Tenant's Mail" — mail leg. The mail system routes by hull, not by
  // person, so the first delivery after the player's second hull arrives addressed to whoever
  // held the seat before. Second-hull gate is the live ownedShips read plus the witnessed
  // purchase; delivery is once, like every letter here.
  {
    id: 'mail_previous_tenant_01', kind: 'cast', from: 'Rets',
    subject: 'RE: THE SEAT CUSHION YOU TOOK',
    body: 'TO: [OLD REG, SIXTH OWNER] / RE: THE SEAT CUSHION YOU TOOK. WE NOTICED. WE HAVE NOT '
      + 'FORGIVEN. THE CUSHION WAS LOAD-BEARING SOCIALLY.\n\n'
      + 'Whoever sits in that chair now — this was addressed to the hull, and the hull is a forwarding '
      + 'address now. Six owners, four cushions, and the one that mattered went out the airlock with '
      + 'the fifth. That cushion held the whole watch together. Arguments were won from it. If you are '
      + 'reading this, the broker sold you a hull with a hole in its social manifest. Sit carefully. '
      + 'The fifth owner still buys, wherever they drifted.',
    triggers: [E('ship:purchased'), OWNSHIPS(2)],
  },

  // ── special-500 Phase 2 (batch 2, serial mail pass) ────────────────────────────────
  // Fourteen letters, one per catalog entry, each keyed to the story flag the director
  // writes when its entry fires: state.story.flags['special500.<id>'] (the director is the
  // only writer of that namespace — src/systems/special500Director.js). The letter is the
  // world remembering the beat; the sender is the entry's own voice.

  // SP1-089 "The Far-Side Message" — the SORRY wreck off the Black Orchard, legible from one
  // bearing only. Entry payload `from` is "Veil fog" — no natural letter-writer — so the
  // nearest in-world sender signs it: the soundings desk at Research Station Veil.
  {
    id: 'mail_special500_sp1-089', kind: 'cast', from: 'Soundings desk, Research Station Veil',
    subject: 'The wreck that says SORRY',
    body: 'We run soundings out of Research Station Veil, and most of what the fog gives back '
      + 'we file and forget. Not this one. The wreck off the Black Orchard carries one word on its '
      + 'far side, welded in plate, and the nebula\'s rim glow reads it through the hull: SORRY. You '
      + 'only get the word from one bearing and one side — stand anywhere else and it is just a '
      + 'hull with its back to you. The registration says it carried passengers. I have stopped '
      + 'guessing what it was sorry for. The codex page is one word long, and it took me a week to '
      + 'stop standing there. Come read it before the fog closes.',
    triggers: [FLAG('special500.SP1-089')],
  },
  // SP2-036 "The Overtime Log" — the night-only line on the Helios derelict's work log. The
  // sender is the one the consensus names: Kessler, weights desk.
  {
    id: 'mail_special500_sp2-036', kind: 'cast', from: 'Kessler',
    subject: 'Overtime log: one unreconciled line',
    body: 'Someone finally scanned the overtime derelict at night and pulled the extra line: '
      + 'SHIFT ENDED. I STAYED. THE LANE DOES NOT SUPERVISE ITSELF. By day the log ends two entries '
      + 'earlier, like the line was never typed. I checked the copies going back before my time at '
      + 'the weights desk. Same line, every night shift, for years. Somebody has been leaving it on '
      + 'and never once billed for the hour. We built our whole ledger on catching discrepancies, '
      + 'and the honest one was sitting in a derelict the whole time. The night clerk at the '
      + 'overtime pin. Good man. Never billed us. I have noted the line under no charge, which is '
      + 'where the best entries live.',
    triggers: [FLAG('special500.SP2-036')],
  },
  // SP2-056 "Letters For The Dead Crew" — the benefits desk writes to the hull's dead crew,
  // never having been told. Addressed to the Tessera, so it files under the Vols crew thread.
  {
    id: 'mail_special500_sp2-056', kind: 'crew', from: 'Concord Benefits Desk',
    subject: 'TO: CREW, TESSERA — RE: THE SEVENTH RUN',
    body: 'TO: CREW, TESSERA / RE: THE SEVENTH RUN. We are still holding your deposits. They have '
      + 'matured. Come collect. Bring registration.\n\n'
      + 'This desk writes to the address on file, and the address on file is a hull. If the hull is '
      + 'reading this and the crew is not, that is a filing problem, not ours. The deposits drew '
      + 'interest for every year the account sat quiet, which the ledger calls diligence and we '
      + 'call momentum. The count will not release the sum to a name, a cousin, or a story. '
      + 'Registration only. We have never once been told what happened on the seventh run, and we '
      + 'have decided that being told is more trouble than the interest. Come collect. Or keep her '
      + 'flying, and we will keep holding it. Either way the account stays open.',
    triggers: [FLAG('special500.SP2-056')],
  },
  // SP2-178 "The Lost Freight's Address" — the Helios lost-property board names the player
  // courier; the letter is the tag arriving as the mail attachment the followup describes.
  {
    id: 'mail_special500_sp2-178', kind: 'cast', from: 'Helios Lost-Property Desk',
    subject: 'Tag 41: ONE (1) ENGINE, still waiting',
    body: 'You scanned the freight on the lost apron, so the board has matched its label to a tag '
      + 'and printed your name in the courier line. We did not choose you; the match did. CONTENTS: '
      + 'ONE (1) ENGINE. WAITING SINCE BEFORE YOU ARRIVED. OWNER NOTIFIED 41 TIMES. OWNER IS THE '
      + 'WAITING PROBLEM. Read that line twice. The freight is waiting for itself. The board is '
      + 'waiting for the freight. Nobody at this desk can say which notice failed first, and the '
      + 'file has been open longer than most careers. You are now the loop\'s only moving part. '
      + 'Carry the tag to the freight and both halves close. Or keep the tag, and the loop keeps '
      + 'its shape. The board is indifferent. The engine is not going anywhere.',
    triggers: [FLAG('special500.SP2-178')],
  },
  // SP2-046 "The Recruitment Letter" — Sker Vane's office after a fine reached the Reach.
  // Vane voice per FIGURES; the job terms are the entry's own payload, unchanged.
  {
    id: 'mail_special500_sp2-046', kind: 'cast', from: 'Boss Sker Vane',
    subject: 'The Reach weighed you',
    body: 'A fine on your record reached us before Concord finished filing it. Good. The Reach '
      + 'weighed you while you were standing still — you came up short, loud, and useful. Two of '
      + 'those are fixable and one of them is the job. One task, no contract paper, paid in hull '
      + 'parts and not asking: shadow a Meridian toll run and report its timing. No shots. We want '
      + 'the schedule, not the cargo; cargo is loud and schedules are cheap. Refusal is fine. This '
      + 'is an office, not a trap. Refusal twice is memorable. I keep a short list for memorable '
      + 'and a long burn for the rest of it. Answer by flying or by not.',
    triggers: [FLAG('special500.SP2-046')],
  },
  // SP2-051 "Voss's Open Page" — the claim office's paper-clipped ledger page, the convoy that
  // never logged. Voss asking, not as a mission, as a favor between ledgers.
  {
    id: 'mail_special500_sp2-051', kind: 'cast', from: 'Voss',
    subject: 'The page with the paper clip',
    body: 'There is a page in the claim ledger I have not closed in years. A paper clip holds it '
      + 'open: the convoy that never logged. Old route, full tally on the outbound, nothing on the '
      + 'return. The books call that a rounding error the size of a convoy. I am not asking as a '
      + 'mission. I am asking as a favor between ledgers. Fly the old route once with a live tally '
      + 'rig and let the scale say what the page says. If it confirms the hole, I write one '
      + 'correction line and hand you five points of DMC goodwill, and the clerk — me — keeps the '
      + 'page open. If the scale reads one extra hull, we both learn something the page did not '
      + 'know. Either way it is a story with a receipt.',
    triggers: [FLAG('special500.SP2-051')],
  },
  // SP2-132 "The Claim Tag Wedding" — the rival crew's joint claim form. The entry payload has
  // no `from` (memory channel); the followup's co-owner letters are signed "— V", so that is
  // the voice that signs here too.
  {
    id: 'mail_special500_sp2-132', kind: 'cast', from: 'V. (rival claim crew)',
    subject: 'The claim form, pre-signed',
    body: 'The form you are holding is real. Pre-signed, one blank line, filed in duplicate like '
      + 'anything that matters. You ran an honest scale over that rock and we watched the numbers '
      + 'behave, and out here that is rarer than ore. So: SECOND NAME. THIS IS NOT A QUESTION. WE '
      + 'SAW YOUR SCALE READINGS. MARRY US COMMERCIALLY. What signing means, plainly: both yields '
      + 'on the claim double, the quarrels end, and the form outlives both crews like all '
      + 'paperwork does. What declining means, also plainly: respect, no grudge, and we go back to '
      + 'arguing with the rock instead of you. One line, one signature. The rock does not care. '
      + 'We do.',
    triggers: [FLAG('special500.SP2-132')],
  },
  // SP3-014 "The Sun Dogs" — the annual 22-degree mock suns over Helios. Sender is the
  // entry's own voice: Helios traffic.
  {
    id: 'mail_special500_sp3-014', kind: 'cast', from: 'Helios Traffic Control',
    subject: 'Optics check: two mock suns',
    body: 'Optics check, annual, filed late as always: two mock suns flanking the key at exactly '
      + '22 degrees, each dragging a short tail of colored fire, holding formation for about a '
      + 'minute while everything moves and nothing does. Haulers flew through them like they were '
      + 'lanes. One rookie called it a sensor fault; the fault called back with both birds. The '
      + 'bar is running its usual bet on which one goes out first, and the book still will not '
      + 'split them, which tells you everything about how seriously this station takes physics. '
      + 'It happens every year around now, first watch. Set your clock by it or set your drink by '
      + 'it.',
    triggers: [FLAG('special500.SP3-014')],
  },
  // SP3-019 "Eclipse Bulletin" — the wire teach that the umbra is scheduled, not random. The
  // news payload has no named writer; the Sector Wire desk that prints it signs the letter.
  {
    id: 'mail_special500_sp3-019', kind: 'cast', from: 'Sector Wire Desk',
    subject: 'SECTOR WIRE: umbra transit tomorrow, second bell',
    body: 'SECTOR WIRE, standing item, reprinted because people keep calling it an omen: umbra '
      + 'transit tomorrow, second bell. Window glass down, work lights up. The umbra is not '
      + 'weather and it is not a curse; it is a schedule. It crosses when the geometry says it '
      + 'crosses, which is the same authority the tolls use, so you already trust it more than '
      + 'you think. Crews on open gantries: down before the bell. Pilots in the dark half: '
      + 'lights, formation, and no heroics — the black out there is total and it does not care '
      + 'what your mirrors cost. The starmap has the minute marked. The wire will run it again '
      + 'next cycle. The dark keeps the appointment either way.',
    triggers: [FLAG('special500.SP3-019')],
  },
  // SPX-A-02 "The Forty-Year Crate" — the oldest manifest line on the Helios dock. Entry
  // payload has no `from` (memory channel); the nearest in-world sender is the dock office
  // that owns the manifest the line sits on.
  {
    id: 'mail_special500_spx-a-02', kind: 'cast', from: 'Helios Manifest Desk',
    subject: 'The oldest line on the manifest',
    body: 'Every dock keeps one item it has stopped trying to explain. Ours is the crate on the '
      + 'apron past the freight lanes, and its manifest line is the oldest thing on the dock\'s '
      + 'books: IN TRANSIT, YEAR 3. Not year three of its transit — just YEAR 3, an era with no '
      + 'number after it. The tape has been opened and resealed so many times it has stratified; '
      + 'peel one layer and you get the paperwork of a different decade, all of it agreeing the '
      + 'crate is somebody else\'s problem. It is scan scenery. It is not for sale. Forty years of '
      + 'clerks have signed it onward, and every one of them is retired or worse, and the crate '
      + 'is, in every way that matters, still in transit.',
    triggers: [FLAG('special500.SPX-A-02')],
  },
  // SP1-008 "The Captain's tow" — the Reach pack's burial column in Sker Haven. The news
  // payload has no named writer; Lira Vonn ("The Margin") is the in-world correspondent whose
  // beat is hulls like this one.
  {
    id: 'mail_special500_sp1-008', kind: 'cast', from: 'Lira Vonn',
    subject: 'REACH BURIAL — the long burn',
    body: 'The wire ran it as an incident and I am running it as what it was. A Reach pack took a '
      + 'dead captain home on the long burn: casket-rigged hull in slow column toward the star, '
      + 'engines dim, and every hundred u a wasp peeling off the column like a gun salute you '
      + 'could set a watch by. The pack declared hands-off for the tow and is keeping the '
      + 'declaration. Nobody touched them; they touched nobody. Plenty of you price the hulls of '
      + 'dead captains. The market is closed for this one, and every Reach pack will remember it '
      + 'otherwise. The Margin does not print sentiment, so I will print physics instead: the '
      + 'formation held the whole way down. Whoever they ran with, the captain takes the long '
      + 'burn.',
    triggers: [FLAG('special500.SP1-008')],
  },
  // SP3-033 "The Fiddle Strings" — eleven cargo tethers between the f_ceres_2 boulders. Entry
  // payload `from` is "Belt chatter" — no natural letter-writer — so the nearest in-world
  // sender signs it: an old-timer driller at Belt Outpost.
  {
    id: 'mail_special500_sp3-033', kind: 'cast', from: 'A driller at Belt Outpost',
    subject: 'Eleven strings, no fiddle',
    body: 'Somebody between the f_ceres_2 boulders strung eleven real cargo tethers across the '
      + 'dark like a harp, and nobody is claiming it, which is how you know it was done for free. '
      + 'Old-timers at the outpost say they sing when the wind fronts come through — a slow, '
      + 'detuned chord that changes pitch as each front passes, every string throwing its own '
      + 'faint vibration glint. I heard it once on a fuel run and stood there like an idiot until '
      + 'my tanks topped. One house rule, posted nowhere and obeyed everywhere: do not shoot a '
      + 'string. Cut one and the chord loses a voice for good, and nobody will thank you for the '
      + 'experiment. It is not a fight. It is a listening place. Leave it one.',
    triggers: [FLAG('special500.SP3-033')],
  },
  // SPX-A-01 "The Pointing Chain" — five dead nav buoys aimed at a chalked X in the Ceres
  // derelict field. Entry payload `from` is "Belt chatter" — no natural letter-writer — so the
  // nearest in-world sender signs it: the Ceres survey desk that walked the rumor.
  {
    id: 'mail_special500_spx-a-01', kind: 'cast', from: 'Ceres survey desk',
    subject: 'Five buoys, one X',
    body: 'The survey desk finally walked the derelict field\'s newest rumor and it checks out: '
      + 'five dead nav buoys in a chain, each one physically aimed at the next — not transmitting, '
      + 'not powered, just pointed, the way you aim a thing when you mean it. The last one aims '
      + 'at an uncharted rock marked with a hand-chalked X and nothing else. No name, no date, no '
      + 'hazard glyph. Someone wanted to be followed, and did it the hard way, with alignment '
      + 'instead of a signal. The rock holds one modest cache and a page of somebody\'s codex, '
      + 'which is a strange thing to leave behind and an honest one. If you go: the buoys are '
      + 'dead, the X is chalk, and the intent has outlasted both.',
    triggers: [FLAG('special500.SPX-A-01')],
  },
  // SP3-048 "The Forecast Bell" — the season-turn chime: three notes, one per temper. The news
  // payload has no named writer; the Season Wire desk that files the bulletin signs the letter.
  {
    id: 'mail_special500_sp3-048', kind: 'cast', from: 'Season Wire Desk',
    subject: 'SEASON WIRE: the bell has struck',
    body: 'SEASON WIRE, filed on the stroke: the bell has struck and the weather has changed '
      + 'addresses. Three notes, one per temper — ion, wind, iron — and the season you get is the '
      + 'one it names. That is the whole announcement. There is no forecast desk arguing with the '
      + 'bell, no sponsor, no corrections; the almanac calls it an announcement and the dockhands '
      + 'call it the only honest thing on the band, which is the same sentence wearing different '
      + 'coats. What it means for you: whatever temper the bell named is now the weather\'s legal '
      + 'residence, and hulls that fly like the last season still lives pay the difference out of '
      + 'their own plating. The bell strikes again in seven days. It has never once been late.',
    triggers: [FLAG('special500.SP3-048')],
  },

  // ── special-500 Phase 2 (batch 3, serial mail pass) ────────────────────────────────
  // Fourteen letters, one per catalog entry, each keyed to the story flag the director
  // writes when its entry fires: state.story.flags['special500.<id>'] (the director is the
  // only writer of that namespace — src/systems/special500Director.js). The letter is the
  // world remembering the beat; the sender is the entry's own voice.

  // SPX-A-11 "The Dockmaster's Garden" — the hydroponic rack on the station_helios dock
  // spine. Entry channel is memory and the payload has no `from`; the nearest in-world
  // sender is the dockmaster's office that owns the spine the rack is bolted to.
  {
    id: 'mail_special500_spx-a-11', kind: 'cast', from: 'Helios dockmaster\'s office',
    subject: 'The rack on the dock spine',
    body: 'You docked at Helios this week and walked the spine past the hydroponic rack, because '
      + 'everyone does and almost nobody asks. Three rows of lamps, two green and one wilted with '
      + 'dignity, and a sign that settles all commerce in advance: NOT FOR RESALE. YES, FOR YOU, '
      + 'FRANK. The office has been asked, formally, who Frank is. Nobody on the roster is named '
      + 'Frank. Nobody on the dock can remember a Frank. The tomatoes do not care, and neither '
      + 'does the rack, which produces anyway — that is the whole lesson of the thing, and this '
      + 'office is not paid to teach it. Leave the wilted row alone. It has seniority.',
    triggers: [FLAG('special500.SPX-A-11')],
  },
  // SP1-097 "The Favor Ledger" — the Tethys Junction buoy's public ledger of favors owed and
  // owed-by. Sender is the entry payload's own `from`: the unregistered buoy, mailing you
  // your line.
  {
    id: 'mail_special500_sp1-097', kind: 'cast', from: 'Unregistered buoy',
    subject: 'Your line on the ledger',
    body: 'This is a copy, not a request. The buoy at the Tethys Junction keeps a public ledger '
      + 'on its screen face: FAVORS OWED, OWED-BY, maintained by nobody and accurate about '
      + 'everybody, because accuracy is what happens when nobody is paid to round. Your hull has '
      + 'a line on it now. It reads: owes the belt one honest tow. There is no appeals desk, '
      + 'because there is no staff; there is only the belt seeing the same screen you do. Do the '
      + 'tow and the line settles, and the ledger will say so in the same plain type it used to '
      + 'open. Skip it and the line stays, and the belt reads skipping the way skippers read '
      + 'anything — out loud, with pauses. The buoy does not care which. It only keeps the '
      + 'record.',
    triggers: [FLAG('special500.SP1-097')],
  },
  // SP2-163 "The Listening Field's Reply" — the field's filing receipt, the only unsealed
  // thing it does (after the sealed shelf of SP2-004). Sender is the entry payload's own
  // `from`: the field itself; the letter is the durable copy of a reply it does not repeat.
  {
    id: 'mail_special500_sp2-163', kind: 'cast', from: 'The Listening Field',
    subject: 'FILED UNDER TODAY',
    body: 'RECEIVED. YOUR TRANSMISSION HAS BEEN FILED UNDER TODAY, CROSS-REFERENCED TO NOTHING. '
      + 'IN ELEVEN YEARS NO ONE HAS FILED FROM HERE. THE SHELF IS PLEASED. CONTINUE.\n\n'
      + 'That is the whole reply, and the field does not repeat itself, so this copy is the '
      + 'durable one. You transmitted from inside the field\'s radius — the only thing anyone '
      + 'has ever transmitted from there — and the one unsealed thing the shelf does, it did for '
      + 'you: a filing receipt. The sealed shelves stay sealed. Whatever they hold has held it '
      + 'for eleven years without comment, and the field\'s answer to attention is paperwork, '
      + 'not opening. Cross-referenced to nothing is not an insult. It means nothing else in the '
      + 'archive is like it. File this letter where you file things that were addressed to you '
      + 'alone.',
    triggers: [FLAG('special500.SP2-163')],
  },
  // SPX-C-03 "Division Six's Quiet Neighbor" — the extra band under the Veil storm, and the
  // wire's unbidden denial. Sender is the entry payload's own `from`. The sealed "I. S."
  // playback reply is a separate mail row keyed to the playback flag, per the consensus seam;
  // it belongs to the unit that builds the playback leg.
  {
    id: 'mail_special500_spx-c-03', kind: 'cast', from: 'Research Station Veil',
    subject: 'ALL BANDS NOMINAL',
    body: 'You held station inside four hundred meters through the surge, so the wire assumes you '
      + 'heard it, and the wire would rather file this than be asked. Under the storm noise, one '
      + 'narrow band is carrying a pattern that is not weather and not any code on the books. It '
      + 'is not interference. Interference does not keep a schedule. The station\'s position, '
      + 'unbidden and unprompted: ALL BANDS NOMINAL. THERE IS NO EXTRA BAND. Nobody asked. That '
      + 'is the part worth filing — a denial that answers a question nobody asked is a receipt. '
      + 'One thing more, and the wire will deny this too: somebody inside the station hears the '
      + 'band correctly. The wire does not say who. The band was there before the storm and will '
      + 'be there after, and the pattern will keep not being weather.',
    triggers: [FLAG('special500.SPX-C-03')],
  },
  // SP2-002 "Behind the Plate" — Slate's yard closes the Vols thread over the comms log: the
  // locker behind the Tessera-class plate, empty, hinges scratched from the inside. Sender is
  // the entry payload's own `from`.
  {
    id: 'mail_special500_sp2-002', kind: 'cast', from: 'Slate\'s yard',
    subject: 'One line from the yard',
    body: 'You were in the yard\'s bay long enough for the crew to talk, and Pit Shipyard talks '
      + 'in one lines, so here is the one. Slate pulled a plate off a Tessera-class frame once — '
      + 'a working hull, not a wreck — and behind it, on every one of these hulls, there was a '
      + 'locker. Was. Past tense, in your case, because your hull came up empty and the hinges '
      + 'are scratched from the inside. From the inside is the part the crew keeps not saying '
      + 'out loud. Someone opened that locker from within, left it shut again, and the plate '
      + 'went back over the top of it. The yard does not speculate on manifest. We sell parts. '
      + 'But you should know what your frame was built to carry, and that whoever sat where you '
      + 'sit took it out.',
    triggers: [FLAG('special500.SP2-002')],
  },
  // SP1-056 "The Paid Stamp" — the toll ring's light-dust PAID stencil on your plating, and
  // the SKIP stencil if you don't. Sender is the entry payload's own `from`.
  {
    id: 'mail_special500_sp1-056', kind: 'cast', from: 'Reach weigh-booth',
    subject: 'You are wearing your receipt',
    body: 'For the rest of the day you are legible. The toll ring\'s scanner painted a light-dust '
      + 'stencil across your plating — PAID — and every scanner on the lane reads it before your '
      + 'transponder, because the stencil is newer information and scanners respect that. '
      + 'Skippers nod as you pass. Accept the nods; they cost nothing and they are the Reach\'s '
      + 'whole tax rebate. Understand the other half too: skip a toll and the same scanner '
      + 'prints SKIP, in the same honest dust, and the hunters read that as worth a look and the '
      + 'patrol reads it as worth a scan, and both are correct. The stencil is not a medal or a '
      + 'mark of shame. It is the lane\'s only honest op-ed, and it washes off at day\'s end. '
      + 'Pay, fly, be legible.',
    triggers: [FLAG('special500.SP1-056')],
  },
  // SP3-061 "The Barometer Ghost" — doubled, smeared stars at a weather volume's edge: the
  // refraction ring IS the safe line. News payload has no `from`; its own voice signs the
  // item "WEATHER DESK", so the Veil weather desk signs the letter.
  {
    id: 'mail_special500_sp3-061', kind: 'cast', from: 'Veil Weather Desk',
    subject: 'The ring at the front\'s edge',
    body: 'WEATHER DESK, one item, not repeated, and this copy is the not-repeating made durable. '
      + 'When the stars at a front\'s edge double and smear into a ring, believe the ring. It is '
      + 'not your glass and it is not fatigue; it is the volume\'s boundary lensing the sky, '
      + 'which means the invisible weather has just drawn you a map of itself. The doubled stars '
      + 'mark the edge of the coming front, printed in refraction before the weather arrives. '
      + 'The ring is the safe line. Stay outside it and the front will pass you like a rumor. '
      + 'Cross it because the smear looked pretty and you will learn what the almanac means by '
      + 'warning phase. This desk has said its whole speech once. The sky will do the rest, '
      + 'louder.',
    triggers: [FLAG('special500.SP3-061')],
  },
  // SPX-B-03 "The Rookie Rate" — the first toll of a save prints ROOKIE RATE, on the house.
  // Sender is the entry payload's own `from`: the collector, embarrassed about the promo.
  {
    id: 'mail_special500_spx-b-03', kind: 'cast', from: 'Reach toll collector',
    subject: 'RE: your receipt — the promo line',
    body: 'Your receipt printed the line. ROOKIE RATE — FIRST TOLL ON THE HOUSE. THE LANE WANTS '
      + 'YOU BACK. It printed because that was the first toll on your record, the promo runs '
      + 'once per pilot, and the booth does not choose when it runs — the lane does. This note '
      + 'is the part the receipt cannot print, which is: it\'s a promotion. Don\'t make it a '
      + 'thing. The collector does not need the story retold at the bar, and does not need word '
      + 'getting around that the tolls go soft on first contact, because then every new hull '
      + 'arrives expecting a gift, and the booth runs out of gifts before the collector runs out '
      + 'of patience. You got the rate. The lane wants you back. Come back, and pay full like '
      + 'everybody. That is how the promo keeps working.',
    triggers: [FLAG('special500.SPX-B-03')],
  },
  // SP2-062 "The Tab That Outlived Its Owner" — the dead contact's tab: one slate OPEN, a
  // smaller one COVERED in Wraith Kell's handwriting. Payload `from` is "The rail, word
  // travels" — no natural letter-writer — so the nearest in-world sender signs it: the
  // barkeep on the quiet circuit who keeps the slates up.
  {
    id: 'mail_special500_sp2-062', kind: 'cast', from: 'A barkeep on the quiet circuit',
    subject: 'The slate by the rail',
    body: 'Word travels on the quiet circuit, and the rail\'s word is that you knew them — that '
      + 'you were on the circuit when it lost one of its own. The slate by the rail carries one '
      + 'name and one word: OPEN. It stays open. Closing it feels like filing, and this bar does '
      + 'not file its people. But you should see the second slate, the smaller one, hung under '
      + 'the same name: COVERED. Somebody paid the dead contact\'s tab in full, anonymously, and '
      + 'left no note — which is how the handwriting gave them away anyway. It belongs to a '
      + 'customs manifest clerk. Wraith Kell signs nothing else, and nobody can prove Kell has '
      + 'ever bought a round for the living. The tab stays open. The debt is covered. Both '
      + 'slates stay up. That is the whole service, and it is not for sale.',
    triggers: [FLAG('special500.SP2-062')],
  },
  // SPX-A-03 "The Missed Bells" — three shift bells missed, and the PA dry about it. Sender
  // is the entry payload's own `from`: the station PA itself.
  {
    id: 'mail_special500_spx-a-03', kind: 'cast', from: 'Station PA',
    subject: 'Station to hull',
    body: 'Station to hull: we noticed the absence. The lane did not. One of those is a '
      + 'compliment. Three shift bells have rung while your hull was elsewhere, and this station '
      + 'keeps count of its regulars the way harbors keep count of weather — quietly, and '
      + 'without a form for it. The bells do not require you. Nothing on the lane requires you; '
      + 'that is the deal you signed and the deal we honor. But the roster of hulls this deck '
      + 'expects to hear from has your line in it, and the line has been quiet, so this is the '
      + 'quiet line\'s reply. Come back when the work allows. The bells will keep ringing either '
      + 'way. That is what bells are for. The part of the roster that noticed will be at the '
      + 'bar.',
    triggers: [FLAG('special500.SPX-A-03')],
  },
  // SPX-A-10 "The Census of One" — the poi_tethys_weigh tally buoy's chalked daily list, your
  // hull underlined. Sender is the entry payload's own `from`.
  {
    id: 'mail_special500_spx-a-10', kind: 'cast', from: 'Weigh-Slip Buoy',
    subject: 'Today\'s list, your line underlined',
    body: 'The tally buoy at the Tethys weigh keeps a census the old way: every hull that passed '
      + 'the weigh today, chalked in order of keel, nobody signing the chalk. Your hull is on '
      + 'today\'s list. It is the one underlined. Nobody knows who underlines it — the chalk '
      + 'does the accounting and the accounting does the underlining, or so the regulars have '
      + 'decided, which is the same thing as a fact around here. The list is not a reward; being '
      + 'counted is not a rank. It is the lane saying, in the smallest official language it has: '
      + 'one of these, today, was you. At rollover the whole list wipes itself and starts again '
      + 'with the next hull through, and tomorrow you are a stranger again unless you pass. The '
      + 'underline is only good for a day. Come earn another.',
    triggers: [FLAG('special500.SPX-A-10')],
  },
  // SPX-A-05 "The Queue Critic" — the hull ahead in the customs hold reviews the service,
  // addressed to no one. Sender is the entry payload's own `from`, relayed by the queue.
  {
    id: 'mail_special500_spx-a-05', kind: 'cast', from: 'Hull ahead in the queue',
    subject: 'FWD: two lines, addressed to no one',
    body: 'The transmission below went out on the local band from the hull ahead of yours during '
      + 'the customs hold, addressed to no one, and the queue\'s relay copied it to every box it '
      + 'could reach, which is how band life works. Reproduced in full, unedited: Two stars. The '
      + 'forms are load-bearing. A pause, then, generously: The scan itself was five stars. Very '
      + 'thorough. Nobody escaped. That is the whole review. The checkpoint\'s paperwork holds '
      + 'the queue up and the queue holds the paperwork up, which is the arrangement, and one '
      + 'hull in every hold eventually says it out loud. The reviewer is gone — hulls in a scan '
      + 'queue do not sign their work. But the review stands, because nobody escaped, and the '
      + 'forms are, as advertised, load-bearing.',
    triggers: [FLAG('special500.SPX-A-05')],
  },
  // SPX-A-04 "The Painted Ring" — the starter-seam rock with the hand-painted ring and
  // "MINE. — K.", freshly repainted every visit. Payload `from` is "the starter seam" — no
  // natural letter-writer — so the nearest in-world sender signs it: the Helios claims desk
  // that logs the strikes.
  {
    id: 'mail_special500_spx-a-04', kind: 'cast', from: 'The claims desk, station_helios',
    subject: 'The rock with the ring on it',
    body: 'Your strike log came through the starter field this week, which means you have met '
      + 'the rock. Hand-painted white ring, two words: MINE. — K. The strike was clean and the '
      + 'rock rang true, which anyone who works the seam could tell you is the ring\'s doing — '
      + 'marked rock, honored rock. The claims registry at Helios has no K on file. It never '
      + 'has. Nobody on the lane will say who K is, and the registry has stopped asking, because '
      + 'the answer does not touch the only relevant fact: by your next pass the ring had been '
      + 'freshly repainted. White paint on rock, at the starter seam, applied by nobody the '
      + 'roster admits to. Somebody repaints the ring. Nobody has stopped painting. Work the '
      + 'seam around it — the ring was here first.',
    triggers: [FLAG('special500.SPX-A-04')],
  },
  // SP1-191 "The Letter Home" — the rescued survivor's home-station mailroom forwarding their
  // mail, candle wired to the envelope. Sender is the entry payload's own `from`.
  {
    id: 'mail_special500_sp1-191', kind: 'cast', from: 'Home-station mailroom',
    subject: 'FWD: their mail — the kid, the hull, the candle',
    body: 'This desk forwards mail to crews\' home ports when the addressing holds, and this one '
      + 'holds. It is not thanks — the port was clear about that — it is their mail, and you are '
      + 'in it. Quote: the kid talks about the rescue like weather. "And then the hull just '
      + 'CAME." We told them you charge rates like everyone. They\'ve decided you\'re a smuggler '
      + 'of people. High praise here. The enclosure is wired to the envelope by a steady hand: '
      + 'one candle, for luck, which is what this port sends instead of payment, because payment '
      + 'assumes the debt can be settled. The port\'s records will call the rescue a custody '
      + 'transfer. The kid\'s version has the hull arrive like weather does. The kid\'s version '
      + 'is the one that travels. Forward it or don\'t — the desk has filed its copy.',
    triggers: [FLAG('special500.SP1-191')],
  },

  // ── special-500 Phase 2 (batch 4, serial mail pass — final tranche) ─────────────────
  // Eight letters, one per catalog entry, each keyed to the story flag the director
  // writes when its entry fires: state.story.flags['special500.<id>'] (the director is the
  // only writer of that namespace — src/systems/special500Director.js). The letter is the
  // world remembering the beat; the sender is the entry's own voice.

  // SP1-028 "The Warden Drill" — the border checkpoint's lane-closure drill. Entry payload
  // `from` is "Checkpoint lane" — no natural letter-writer — so the nearest in-world sender
  // signs it: the Concord checkpoint watch (wardens recast to Concord patrol per the
  // verify-remit hone; Vael's remit is the far rim).
  {
    id: 'mail_special500_sp1-028', kind: 'cast', from: 'Concord checkpoint watch, io_reach',
    subject: 'Lane closure notice: it says DRILL on the sign',
    body: 'The checkpoint on the Reach will close today, the way it does on most days. The sign '
      + 'says DRILL, and the sign is technically accurate: the lane shuts, every hull stacks into '
      + 'a holding pattern you can see from the outer marks, and the wardens walk the queue '
      + 'hull-to-hull with a manifest lamp. Nobody is being arrested. It is exercise. The locals '
      + 'do not complain, because complaining costs the same as waiting and waiting is shorter. '
      + 'When the walk finishes, the lane reopens with no announcement at all, which is the '
      + 'drill\'s most honest part: the checkpoint does not consider reopening an event. The '
      + 'mine-marker cut-through around the back is open the whole time, on no chart, and its '
      + 'toll is variable — priced at whatever a patrol decides you look like. We recommend the '
      + 'queue. The queue has a fixed price.',
    triggers: [FLAG('special500.SP1-028')],
  },
  // SP3-180 "The Toll of Names" — the Drift Wake roll call with the witness pause. Entry
  // payload `from` is "Drift Wake fire" — a fire is not a correspondent — so the letter is
  // signed by the reader the consensus names: "Dustwife" Senna, keeper of names.
  {
    id: 'mail_special500_sp3-180', kind: 'cast', from: '"Dustwife" Senna',
    subject: 'The roll, and the two seconds',
    body: 'Drift Wake is done for another year and the fire has gone back to being a fire. I read '
      + 'the roll the way I always read it: every name, no editorial, to anyone who would stand '
      + 'still long enough. Most names get nothing but the next name. But when the reading came '
      + 'to a death that somebody in that circle had actually seen happen, it stopped. Two full '
      + 'seconds of nothing, the name held up in the quiet, while the fire did the only work '
      + 'there was to do. That pause is not mine to give and not yours to skip. It belongs to '
      + 'the people who watched it happen, and every one of them knows it when they hear it. '
      + 'Unwitnessed names cost the reader nothing. Witnessed names are the only ones that cost '
      + 'anything. The book is closed for the year. The names are not. They never are.',
    triggers: [FLAG('special500.SP3-180')],
  },
  // SP1-198 "The Homecoming Bell" — the starter beacon's saved line, rung on first re-entry
  // after a long absence. Sender is the entry payload's own `from`.
  {
    id: 'mail_special500_sp1-198', kind: 'cast', from: 'Drill Beacon',
    subject: 'Throttle\'s where I taught you. Welcome home.',
    body: 'You crossed the gate and I rang. Not the ordinary arrival tone — the other one. The '
      + 'old-timers on the band caught it before your transponder finished talking: someone\'s '
      + 'come back. That pattern is rung for hulls that left this sector and made it back, and '
      + 'for nobody else. Not for hulls that never left, not for hulls that left and stayed '
      + 'left. Every beacon keeps one line it saves, and mine is spent now, on schedule, on '
      + 'you: Throttle\'s where I taught you. Welcome home. The pattern stays in my rotation '
      + 'from here on. It rings one way for a hull that left with nothing and came back the '
      + 'same, and differently for one that left and got rich, and the band will argue about '
      + 'which version it prefers. I taught you the throttle. I never taught you to stay gone.',
    triggers: [FLAG('special500.SP1-198')],
  },
  // SP2-027 "The Posthumous Ping" — the Quiet Mast relays a dead contact's queued personal.
  // Sender is the entry payload's own `from`; the dead contact stays unnamed, per the beat.
  {
    id: 'mail_special500_sp2-027', kind: 'cast', from: 'The Quiet Mast',
    subject: 'One personal, queued, released',
    body: 'This mast does not write letters. It relays them, on schedule, whether or not the '
      + 'schedule still makes sense. The personal below was queued with a send-after date, and '
      + 'its sender died the day before that date arrived. The mast is not equipped to care '
      + 'about that, so here it is, verbatim, timestamped the day before the death: "If this '
      + 'sends, the count got me. Settle nothing on my behalf. Especially not to Rook." That is '
      + 'the whole message. No signature, because the sender assumed you would know the hand. '
      + 'The mast notes, for the record, that the queue held this one for exactly the interval '
      + 'it was asked to hold it, through weather, patrols, and one change of administration on '
      + 'the Reach. Queues keep their promises. That is the whole difference between a mast and '
      + 'a person, and today it worked in somebody\'s favor.',
    triggers: [FLAG('special500.SP2-027')],
  },
  // SP2-003 "The Seventh Run" — the half-sentence from no registered sender. Sender is the
  // entry payload's own `from`: the unregistered relay, forwarding the fragment it cannot
  // put down.
  {
    id: 'mail_special500_sp2-003', kind: 'cast', from: 'unregistered relay',
    subject: 'FWD: fragment, no origin, no follow-up',
    body: 'The relay has no registered sender to attach this to, so the log attached it to you, '
      + 'which is what logs do with things they cannot put down. Reproduced exactly, both halves '
      + 'of it: "—sevenths run, if anyone is counting, we did not talk about—" Then static, and '
      + 'the static is part of the quote. The note field admits what the note field always '
      + 'admits: the relay could not triangulate. Whoever was transmitting was talking to one '
      + 'specific person about one thing the rest of the band does not get to have, and the '
      + 'sentence stopped where their nerve or their signal stopped. This desk files fragments; '
      + 'it does not solve them. If anyone is counting — and somebody is, or the sentence would '
      + 'have said something else — the count did not come from here, and the answer is not '
      + 'coming either.',
    triggers: [FLAG('special500.SP2-003')],
  },
  // SP2-008 "REF 44-C, Filed Against You" — the patrol assigns you a clerk. Sender is the
  // entry payload's own `from`; the desk she inherits is Clerk Yune's own, per the entry text.
  {
    id: 'mail_special500_sp2-008', kind: 'cast', from: 'CONCORD PATROL',
    subject: 'REF 44-C: a clerk has been assigned',
    body: 'CONCORD PATROL, form letter, pre-signed as required: "REF 44-C RECURS. YOUR FILING '
      + 'PATTERN IS NOW ITS OWN CATEGORY. A CLERK HAS BEEN ASSIGNED. SHE HAS ALREADY READ '
      + 'EVERYTHING." That is the form. The form does not name her, because the form is not the '
      + 'interesting document; the assignment is. The desk she now works is not a Concord desk '
      + 'and never was. It is the Quiet\'s sealed-evidence desk — Clerk Yune\'s own — inherited '
      + 'whole, seals and all, which means your file now sits in a drawer that has outlived '
      + 'every clerk who ever opened it. The patrol files this letter under routine. You should '
      + 'file it under: somebody has read everything you have done, in order, on purpose. She '
      + 'will not introduce herself. Clerks from that desk never do. Pay your fines. She '
      + 'prefers receipts.',
    triggers: [FLAG('special500.SP2-008')],
  },
  // SP2-042 "Spam: You Have Won A Sector" — the bonds house finds your hull. Sender is the
  // entry payload's own `from`; the consensus files this leg as a kind 'spam' row, and the
  // fine print is the accurate silt/atmo economy summary the beat promises.
  {
    id: 'mail_special500_sp2-042', kind: 'spam', from: 'MERIDIAN BONDS OFFICIAL',
    subject: 'CONGRATULATIONS VHL-4471-T — you have won a sector',
    body: 'CONGRATULATIONS VHL-4471-T! YOUR HULL HAS BEEN PRE-APPROVED TO SPONSOR A SECTOR. '
      + 'ATMOSPHERIC NAMING RIGHTS FROM 900 CR. CURRENT LEAD BIDDER: NOBODY. CURRENT SECTOR '
      + 'CONDITION: DECLINING.\n\n'
      + 'This message is unsolicited, automated, and — in the fine print the bonds house hopes '
      + 'you never expand — entirely accurate. The fine print says: a declining sector has '
      + 'cheap atmosphere and bad silt; cheap atmosphere gets bought in bulk by houses that '
      + 'need somewhere to vent; the venting pays for the reclamation that makes the silt '
      + 'mineable; and the naming rights are collateral on exactly that schedule. Sponsorship '
      + 'does not fix the sector. Sponsorship is a bet that the venting holds. The bonds house '
      + 'sells the bet, not the sector. CURRENT LEAD BIDDER: NOBODY, every cycle, which is the '
      + 'most honest line on the form. Terms from 900 CR. Do not reply. The desk is also a form.',
    triggers: [FLAG('special500.SP2-042')],
  },
  // SP2-099 "The Reach Weigh-Booth Tollbooth Poetry" — the receipt's rotating bottom line.
  // Sender is the entry payload's own `from`; the collector's denial confirms, per the beat.
  {
    id: 'mail_special500_sp2-099', kind: 'cast', from: 'Reach weigh-booth',
    subject: 'Bottom line of today\'s receipt, filed',
    body: 'The booth does not comment on the bottom line. The bottom line prints anyway, a '
      + 'different one every day, and today\'s read: WEIGH-SLIP FOUR HULLS / THREE FILLED, ONE '
      + 'SHORT, THE LANE / KEEPS WHAT IT IS OWED. Haiku-shaped, nobody hired, nobody paid. '
      + 'Hail the collector about it and you will get a denial — not the author\'s, but a '
      + 'denial shaped exactly like an author: too specific, too fast, and somehow always '
      + 'describing the meter correctly. The booth\'s position is that receipts are legal '
      + 'documents and legal documents do not have a poetry habit. The receipts disagree daily. '
      + 'Your copy is attached. Keep it, because the line rotates on the day-seed and never '
      + 'prints the same one twice in a row, and a full set of them is the kind of thing this '
      + 'booth will neither confirm nor deny exists.',
    triggers: [FLAG('special500.SP2-099')],
  },
  // ── special-500 Phase 2 (SP2-044 "The Bill For Nothing" — the invoice's three papers) ──
  // The invoice system (src/systems/special500Invoice.js) writes the three plain-named flags:
  // standby_fee_due (issued), standby_fee_paid (settled inside the one-day window),
  // standby_fee_refused (the LATE FEE assessment). These are the papers that arrive with them;
  // the comms log lines the system itself emits remain the live half of the beat.
  {
    id: 'mail_concord_standby_fee', kind: 'bill', from: 'CONCORD TOWAGE',
    subject: 'STANDBY FEE — NO TOW PERFORMED — 4 CR',
    body: 'CONCORD TOWAGE — STANDBY FEE. NO TOW PERFORMED. READINESS IS THE SERVICE. Amount: 4 cr. '
      + 'Itemized: tow capacity, held. Vantage, maintained. The night you did not need us, we were '
      + 'there, and that is the thing you are paying for. The account line\'s memo field reads: '
      + '"This is a shakedown. It is also legal. — H." Payment is due within one world day of issue. '
      + 'Settle it through the ordinary channels and the file closes. Contest it through the ordinary '
      + 'channels and the file also closes, once the late fee clears. There is no third channel. '
      + 'Readiness thanks you in advance for your readiness.',
    triggers: [FLAG('standby_fee_due')],
  },
  {
    id: 'mail_hale_correct_answer', kind: 'cast', from: 'Hale',
    subject: 'RE: STANDBY FEE — filed',
    body: 'Correct answer. You read the item, you read the room, you paid the four cr without a '
      + 'speech, and the speech is why the fee exists. Most pilots fight it. The fight is billed '
      + 'separately, in hours, and the hours are worth more than the tow. You did not make me open '
      + 'a second file. That is rarer than you think and worth more than the four cr, which was '
      + 'never the point. The point was watching who reads the whole form. The memo was mine. The '
      + 'fee was real. Both things were true at once, and you handled both without needing them '
      + 'to take turns. File your copy where you file everything else. It will not repeat. '
      + 'Readiness is the service; you are the reason it stays cheap.',
    triggers: [FLAG('standby_fee_paid')],
  },
  {
    id: 'mail_concord_late_fee', kind: 'bill', from: 'CONCORD TOWAGE',
    subject: 'LATE FEE ON STANDBY FEE — 4 CR',
    body: 'CONCORD TOWAGE — LATE FEE ON STANDBY FEE. The original standby fee (4 cr) went unpaid '
      + 'inside its one world day, and the lateness is now also a service we provided: the grace '
      + 'period, held. Vantage, maintained twice. Amount: 4 cr. Two fees, one tow, zero tows — the '
      + 'arithmetic of readiness. Your contest window closed when your payment window did; the two '
      + 'windows are the same window, which is why it was called a window and not a door. Concord '
      + 'rep stands +1: you answered the form, in your own way, and the desk records consistency '
      + 'the same direction regardless of sign. The account line\'s memo field reads: "Late counts. '
      + '— H." Settle through the ordinary channels. Readiness remains the service.',
    triggers: [FLAG('standby_fee_refused')],
  },
  // ── special-500 Phase 2, batch 18 (counter family): flag-triggered on the plain-named
  // flags the counter legs write (never the director's special500. namespace). ──────────
  {
    // SP2-053 "The Third Stool's Letter" — `quinns_stool` is written by
    // special500DockLedger.js on the tenth dock at a Quinn bar station.
    id: 'mail_quinns_stool', kind: 'cast', from: 'Quinn',
    subject: 'RE: YOUR STOOL',
    body: 'FROM: QUINN / RE: YOUR STOOL / The third stool has been reupholstered. The old '
      + 'cover is in the lost-property column under "evidence." Nobody asked for it back. You '
      + 'are the only person who sat there and left the seat warm instead of the tab long. '
      + 'This is not sentiment. It is inventory. — Q',
    triggers: [FLAG('quinns_stool')],
  },
  {
    // SP1-184 "The Squatter" — `berth_squatter` is written by special500DockLedger.js when
    // the stranger takes the habitual berth; the formal note is the stranger's introduction,
    // and it is how they become a named contact.
    id: 'mail_berth_squatter_note', kind: 'cast', from: 'P. Ilse, transient',
    subject: 'RE: THE BERTH I SLEPT IN',
    body: 'They said someone loves this berth. It looked like just a berth. I am sorry — the '
      + 'harbor master asked for a paper name for the ledger, so "P. Ilse, transient" is what '
      + 'he wrote, and now it is what I am called. Your fee for the night is paid, and the '
      + 'gift is wrapped the way the deed led me to wrap it, which you will either find funny '
      + 'or find alarming, and both answers are correct. I have docked badly at good berths '
      + 'in nine sectors. This is the first one that was already someone\'s. The next time the '
      + 'war comes — and around here it comes — I will yield with ceremony. — P. Ilse',
    triggers: [FLAG('berth_squatter')],
  },
]);

export default { MAIL_LETTERS, MAIL_KINDS, MAIL_EVENT_NAMES, MAIL_DAY_S };
