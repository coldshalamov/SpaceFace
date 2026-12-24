// src/data/barks.js — per-faction radio VOICE corpus + deterministic selector.
import { pluralWord } from '../core/plural.js';
import { runOverVerdictFrom, RUN_OVER_BRIEF_S } from './runOverVerdicts.js';
//
// "The story is in the paperwork." Each of the fourteen code factions speaks in a DISTINCT
// register so a scan/warn/attack line instantly reads as who is talking, without an
// IFF tag. Pure data: no DOM, no Math.random. Keep each situation in delivered line order.
//
// The selector barkFor(factionId, situation, rng) is deterministic: it takes either a
// seeded rng function (mulberry32-style, returns [0,1)) OR a numeric index. Given the
// same inputs it always returns the same line. Callers derive rng from state.meta.seed
// (see src/core/rng.js makeStream) so radio chatter is replayable.
//
// Situations (the "core" set every faction MUST cover):
//   scan            — passive sensor sweep / hail on first contact
//   warn            — you are somewhere you shouldn't be; back off
//   demand-cargo    — hand over the goods (piracy / shakedown / toll)
//   attack          — opening fire
//   flee            — breaking off, running
//   reinforce       — calling in / rallying the squad
//   taunt           — jeering mid-fight
//   patrol-greeting — ambient friendly/neutral passing hail
//
// VOICE per faction (keep these in mind when adding lines):
//   faction_scn   Concord   — procedural, bureaucratic, cites regs & ref codes, bloodless
//   faction_mts   Meridian  — smooth, mercantile, everything is a transaction / fee
//   faction_dmc   Drift     — blue-collar, tired, shift-worker fatalism
//   faction_reach Reach     — predatory but under-armed, bravado over hardware
//   faction_quiet Quiet     — terse, minimal, says as little as possible
//   faction_choir Choir     — zealot, ritual cadence, ascension / the Pattern
//   faction_free  Frontier  — independent, plainspoken, live-and-let-live
//   faction_vael  Vael      — far-rim contract-language, formal, clause-numbered
//   faction_archive      Archive    — monastic librarian, archival/index register, terrifying calm
//   faction_fulfillment  Fulfillment— administrative automaton, queue/routing updates, no affect
//   faction_pitborn      Pitborn    — escaped yard scrapper, kin-talk, scrap prices, Concord-hate
//   faction_understory   Understory — saprophyte keeper, decay-as-harvest, eerie gentleness
//   faction_verge_layers Verge-Layer— precursor gate-auditor, interrogative, ancient patience
//   faction_helix        Helix      — tariff clerk; the invoice and the fine are the same hand

// Kiln's chapter lines are keyed by zero-based zone index for the round plate.
export const KILN_ZONE_BARKS = Object.freeze({
  1: Object.freeze({ speaker: 'Kiln', text: 'Zone two. The Wing flies in formation. Ruin it.' }),
  2: Object.freeze({ speaker: 'Kiln', text: 'Zone three. The Anvil does not move. Feed it.' }),
});

// CONTENT-BOSS-WORDS: the one line under a boss's name as it walks in. Never advice.
const SWARM_BOSS_BILLING = Object.freeze({
  iron_maw: 'It eats. You cater.',
  tidal_engine: 'The tide comes in. So do you.',
  manifold_warden: 'Collects heat. Doesn’t give change.',
  corsair_wing: 'Five aces. One brain between them.',
  mirrorjaw_foreman: 'Everything you send comes back.',
  yardmaster: 'He’s union. Mind the hook.',
  the_anvil: 'Two thousand four hundred tonnes of no.',
  forge_regent: 'Thirty rounds of practice. Now the exam.',
  quiet_choir: 'Dead air.',
});
/** A boss's billing line, or null. */
export function swarmBossBillingFor(bossId) {
  return Object.hasOwn(SWARM_BOSS_BILLING, bossId) ? SWARM_BOSS_BILLING[bossId] : null;
}

// CONTENT-BOSS-QUIET: Kiln's once-per-fight boss lines, keyed by boss then moment. Authored
// lines; the bank's six-lines-per-event rule does not apply to them.
export const KILN_BOSS_EVENT_LINES = Object.freeze({
  iron_maw: Object.freeze({ firstSwallow: 'Seconds?', liveDartSwallow: 'Spicy.' }),
  tidal_engine: Object.freeze({ coreStrike: 'Through the hole. Tidy.', reversal: 'Tide’s turned. Wasn’t me.' }),
  manifold_warden: Object.freeze({ hoseSnapped: 'Debt cancelled.', shocked: 'Hot and cold. Classic.' }),
  corsair_wing: Object.freeze({ scattered: 'Formation’s a suggestion now.', tied: 'Married. Briefly.' }),
  mirrorjaw_foreman: Object.freeze({ caughtReturn: 'Returned with interest.', mirrorShattered: 'Seven years’ bad luck. His.' }),
  yardmaster: Object.freeze({ hookRoped: 'That’s his hook. Was.', derailed: 'Off the rails. Paperwork.' }),
  the_anvil: Object.freeze({ seamHit: 'Found the soft bit.', walks: 'Oh. It walks.' }),
  forge_regent: Object.freeze({ nozzleJammed: 'Fussy eater.', crownReturned: 'Hand-delivered.' }),
});

// Kiln's one line for the Foundry's bridge crane, spoken the first time its drop stencil lights in a
// run (src/systems/survivalArena.js).
export const KILN_CRANE_LINE = 'Mind the load, darling.';
export const KILN_SHOP_PRESS_LINE = "Shop floor's open. Mind the hands.";

// The code faction ids with a voice corpus, exported for validators/consumers.
// Appended ids keep earlier indices stable: the generated line_*.wav corpus is indexed by
// BARK_FACTIONS order × situation × line.
export const BARK_FACTIONS = Object.freeze([
  'faction_scn', 'faction_mts', 'faction_dmc', 'faction_reach',
  'faction_quiet', 'faction_choir', 'faction_free', 'faction_vael',
  'faction_archive', 'faction_fulfillment', 'faction_pitborn',
  'faction_understory', 'faction_verge_layers', 'faction_helix',
]);

// The core situations every faction is guaranteed to cover.
export const BARK_SITUATIONS = Object.freeze([
  'scan', 'warn', 'demand-cargo', 'attack', 'flee', 'reinforce', 'taunt', 'patrol-greeting',
]);

// Event situations: every faction covers these too, but they fire on a moment, not a contact
// state — same precedent as HULL_RECOGNITION below. They are deliberately NOT in BARK_SITUATIONS:
// that set is the generated-WAV index contract (faction × situation × line), and appending would
// renumber every later faction's shipped line_*.wav rows.
export const BARK_EVENT_SITUATIONS = Object.freeze(['distress']);

// Corpus: BARKS[factionId][situation] = [lines...]. Each array is non-empty.
// Authoring rule: APPEND at cell end only — delivered voice WAVs are named by positional
// corpus index (deliveredBarkWavRelPath), so a mid-array insert or reorder renumbers the
// whole shipped WAV set downstream of it.
export const BARKS = {
  // ── Concord — procedural / bureaucratic ────────────────────────────────────
  faction_scn: {
    scan: [
      'Concord Patrol. Stand by for routine transponder verification. Ref 44-C.',
      'We’ve got your number. Hold steady for the scan.',
      'Patrol here. Keep still till the sweep’s done.',
      'Funny. Last pilot gave us the same number.',
      'Second sensor pass logged. Your silhouette matches the file, not the story you tell.',
      'Transponder drift noted. Hold your vector while the clerk compares the two registries.',
      'This sweep is a continuation, not a greeting. Ref 44-C remains the header.',
      'Hull outline accepted. The cargo declaration is the part that is still blank.',
      'Patrol lattice has you. Do not ornament the heading while the query finishes.',
      'Your prior operator left an open citation. This hail is that citation waking up.',
      'Verification window is open. Speak only if the manifest and the mass disagree.',
      'Concord net confirms the ping. Any fine is calculated after you clear the lane.',
      // S-01: the harbour's third shift on the net — the desk that already knows.
      'Marker Twelve-K logged your mass at forty-one again. Correct your manifest or your marker.',
      'Sweep reads clean and the manifest reads creative — the sweep is the one we file.',
      'Third-shift desk — your dock request beat your docking by six minutes. Noted.',
      // M-09: the desk that knows you personally — citation flavor with a memory.
      'The sweep roster knows your hull by first name. The file prefers a number.',
    ],
    warn: [
      'Slow down. You’re in our lane.',
      'Wrong heading. Bring her round.',
      'Concord checkpoint. Hold there.',
      'Lane’s shut. I’ve got the key.',
      'Reduce speed. The corridor citation writes itself if you keep this heading.',
      'You are inside a posted closure. The buoy was the warning. This is the record.',
      'Turn to the published lane or the next line of this file is an enforcement header.',
      'Clearance is absent. Hold position and stop adding distance to the violation.',
      'Your vector crosses a sealed approach. Correct it before the patrol writes the fine.',
      'This is not a suggestion from the watch officer. It is the text of the closure.',
      'Speed remains above the posted limit. The meter is already running. Ref 44-C.',
      'Present a clearance code or be listed as a hull that chose not to.',
    ],
    'demand-cargo': [
      'Cut your drive. We’re coming for the cargo.',
      'Open the hold. That load stays here.',
      'Dump the contraband where I can see it.',
      'I know what’s in there. Put it outside.',
      'Cut the drive. The seizure order names the hold, not the conversation.',
      'Jettison the flagged crates to the collection bearing. Keep the rest if it is clean.',
      'Boarding is authorized. Open the hatch the manifest claims is a locker.',
      'The goods were tagged at the last gate. Hand them over and the tag closes.',
      'Administrative review wants the cargo, not your explanation of the cargo.',
      'Seal the magazines and prepare the hold lights. Inspectors are already on the plot.',
      'Contraband listed on your registry is forfeit. The rest can be argued later.',
      'Compliance is the cheaper line item. The boarding party is the other line item.',
      'This hold was audited once. The discrepancy was filed, not resolved.',
    ],
    attack: [
      'That’s far enough. Open fire.',
      'Take the shot.',
      'Weapons free. Mind the haulers.',
      'You had room to stop.',
      'Ordnance released under the open enforcement header. Stay on the record.',
      'You declined the citation. The citation declines to stay on paper.',
      'Weapons free. A use-of-force line is being typed while the guns speak.',
      'Non-compliance upgraded. The patrol is done asking the transponder.',
      'Fire authority is on the file. Do not expect a second verbal warning.',
      'Your refusal is logged at the top. The shots are the body of the report.',
      'Escalation approved by the standing order. We are no longer in the advisory.',
      'The fine has changed units. It is now measured in hull.',
    ],
    flee: [
      'Break off. I’ve got their number.',
      'Let them go. Call the next patrol.',
      'Pull back. Give them room.',
      'I’ll know that hull next time.',
      'Breaking off. Your registry stays hot until a clerk with a stamp says otherwise.',
      'Pursuit paused, not closed. The file follows slower than we do.',
      'We are withdrawing to the buoy. You are withdrawing into a larger report.',
      'Contact broken on our side. The citation does not break with it.',
      'Fuel and rules both say stop. The rules will still be here next shift.',
      'Disengaging under Ref 44-C. Evasion is its own paragraph.',
      'You may run. The patrol net has your departure time to the second.',
      'This incident remains open. Open incidents do not cool off because you did.',
    ],
    reinforce: [
      'Patrol, I need another pair of guns.',
      'All units, close on me.',
      'Hold them here. Help’s coming.',
      'Send two. I said two.',
      'Second element, take the high side of the corridor and hold the seal.',
      'Support is on the published bearing. Do not let the subject invent a new one.',
      'Backup has the file already. They will not ask you to explain the hail.',
      'Containment pattern three. Additional hulls are billing themselves to this case.',
      'Call the reserve cutter. The subject has chosen to be a paragraph longer.',
      'Patrol two is inbound. Keep the subject in the lattice until they arrive.',
      'Escalation copy sent. Standby units, light your transponders and close.',
      'We have asked for bodies. The budget already approved the bodies.',
    ],
    taunt: [
      'I can see your drive flare.',
      'Keep running. I’ve got your number.',
      'You’re making a long shift longer.',
      'I know that dent.',
      'Third pilot I’ve chased in that hull.',
      'Every jink you spend is a line in a document you will not enjoy reading.',
      'You are flying against a form. Forms do not get tired.',
      'The clerk assigned to you has a full pot of ink and no other work.',
      'Dodge again. The report enjoys a moving subject. It reads as intent.',
      'Your heat is a number. Numbers do not flinch when you shout at them.',
      'We have the older file too. It is less flattering than this one.',
      'Keep weaving. The citation is priced by the minute, not by the poetry.',
    ],
    'patrol-greeting': [
      'Concord Patrol. Keep your light on. Go through.',
      'Keep moving. You’re clear.',
      'Clear through. Mind the crossing.',
      'Customs is out. Watch what you carry.',
      'Fourteen shifts on this stretch. I know the regulars.',
      'Go on. Leave room for the next one.',
      'Concord patrol, steady on the lane. Transponder bright, voice quiet.',
      'Pass with your papers in order. The net is bored and would like to stay bored.',
      'Lawful traffic may continue. Unlawful traffic may also continue, into a file.',
      'Shift change at the buoy. The closure orders did not change with the shift.',
      'You are painted and cleared. Do not become interesting.',
      'Routine sweep complete on your hull. The next hull is already more work.',
      'Keep the lane. The patrol is counting seals, not stories.',
      // S-01: third shift admits the corridor is theirs after the bell.
      'Bell three just rang — the lane is ours until first shift, so fly it like you work here.',
      'Pass — the manifest on your hull was already wrong before you left, and it can stay wrong home.',
      // M-09: the desk that already filed your wake.
      'Marker Twelve-K desk. Your wake is already on the board — behave for it.',
    ],
    distress: [
      'Mayday. Anybody close enough to take a line?',
      'Losing air. Get a tug over here.',
      'We’re going down. Mark us.',
      'Mayday. Still got crew aboard.',
      'Ref 77-A: hull bleeding air, any station that hears this logs the time.',
      'Casualty report opens now. We are not going to finish it ourselves.',
      'Power failing on the patrol cutter. Witnesses, hold your recorders up.',
      'Mayday under the emergency header. The fine for ignoring it is famous.',
      'Drive dark, lights failing. File this as a ship, not as a rumor.',
      'Concord hull in distress. Render aid and keep the paperwork honest.',
      'We are leaving the lane the hard way. Note the coordinate before we do.',
      'Emergency seal on the citation — help first, the invoice can wait one hour.',
    ],
  },

  // ── Meridian — smooth / mercantile ─────────────────────────────────────────
  faction_mts: {
    scan: [
      'Meridian Trade. Just confirming your account is in good standing. Nothing personal.',
      'Hold still. I want to see what you paid for.',
      'Meridian here. Let’s see who’s buying.',
      'Checking the hold. Call it a free appraisal.',
      'Tethys lane control. Hold steady. I’m counting seals.',
      'Meridian. We are pricing your wake. Hold still so the number settles.',
      'Account ping. You are not in arrears. Your neighbors are, and we noticed.',
      'Registry check, complimentary. The next one is billed.',
      'Trade lane scan. Your cargo has a rumor attached. Rumors move prices.',
      'We like a known hull. An unknown hull costs both of us more.',
      'Smile for the sensor. Insurance reads the picture later.',
      'Your transponder spends like a signature. We are just witnessing it.',
      'Market research, armed. Nothing personal, everything itemized.',
      // S-03: the junction's working convoy voice.
      'Marshal Nine has your slot. Scan is complimentary; missing the window is not.',
      'Interval check — you are the third hull in a three-hull window; do not become fourth.',
    ],
    warn: [
      'You missed the toll.',
      'Trading on our patch costs extra.',
      'Last chance at the cheap rate.',
      'You’re cutting into our trade. Move along.',
      'This lane is a toll road that forgot to look like one. Pay, or look like a loss.',
      'You are trading inside a license you do not own. Licenses are for sale.',
      'Courtesy, then invoice. This is still the courtesy.',
      'Turn around or buy the exception. The exception is not discounted today.',
      'Your heading is a trespass with a price. We prefer the price.',
      'The house has a fence here. You are leaning on it.',
      'Stop. The next minute of your cruise is going to be expensive.',
      'We can do this as a fee or as a lesson. Fees are quieter.',
    ],
    'demand-cargo': [
      'Let’s trade. The cargo for your hull.',
      'Leave us a share and we forget your face.',
      'Empty the hold. That’s my price.',
      'I’ve got a buyer for that load. Drop it.',
      'The hold is the offer. We are the acceptance. Let us not invent a third step.',
      'A percentage, and this meeting becomes a transaction instead of a story.',
      'Hand across the flagged crates. We will even count them out loud.',
      'Your cargo has already been sold in a room you were not invited to.',
      'Consider the alternative priced in plating. The cargo is the cheaper tender.',
      'We are buying everything you did not declare. Cash is not the currency.',
      'Open the bay. Storage fees begin when you hesitate.',
      'Acquisition, friendly terms. Friendly ends when the hatch stays shut.',
    ],
    attack: [
      'Should’ve taken the first price.',
      'Take out the drive. Spare the hold.',
      'Deal’s off. Hit them.',
      'Leave enough to sell.',
      'You skipped the invoice. The invoice does not skip.',
      'Regrettable expenditure of a hull. It will be written up as shrinkage.',
      'Markup applied. Please remain still while the guns do the arithmetic.',
      'This is collections. Collections dislikes speeches.',
      'We would have preferred your money. Your wreck spends too.',
      'Bad for the quarter, good for the example. Fire.',
      'The policy covers us. It does not cover you. That was the point.',
      'Settle the account in debris if you will not settle it in credit.',
    ],
    flee: [
      'Cut the loss. We’re out.',
      'Next time, cash up front.',
      'That’s enough. We’re losing money.',
      'Keep it. I’m down to my last plate.',
      'We are leaving the argument. The balance stays on your name.',
      'Withdrawing. Interest does not withdraw.',
      'Run along. The Syndicate bills the distance.',
      'Pleasure deferred. Your file is not.',
      'We have spent enough ammunition on a poor credit risk.',
      'Breaking contact. The collectors behind us do not break as easily.',
      'You bought yourself a head start. Head starts are a product. You did not pay.',
      'Go. The next conversation will have a higher opening number.',
    ],
    reinforce: [
      'Bring the second crew. There’s enough to split.',
      'Get another ship out here.',
      'Cover us. This load’s worth it.',
      'I need guns. I’ll pay double.',
      'Collections, the subject is refusing to be a customer. Come make them one.',
      'Additional assets inbound. Protect the margin.',
      'Call the second boat. This one has decided to be a write-down.',
      'Backup is a cost center we already funded. Use it.',
      'Send the recovery team. The cargo is worth more than the lecture.',
      'Priority account. I want hulls on the flanks before they spend the cargo.',
      'The board hates surprises. Arrive before this becomes one.',
      'Reinforcements are en route and already booked to the job.',
    ],
    taunt: [
      'I could sell that hull by the metre.',
      'You cannot afford this argument.',
      'I know what those plates cost.',
      'There goes the resale price.',
      'Every shot costs you.',
      'You are negotiating with the wrong side of a ledger.',
      'Every dodge has a tariff. You are paying it in heat.',
      'We have bought worse ships than yours for less trouble.',
      'Keep running. The price of your wake just ticked up.',
      'Courage is admirable. It is also uninsured.',
      'Your hull is a depreciating asset having a very public day.',
      'We will own the story either way. Yours is just noisier.',
    ],
    'patrol-greeting': [
      'Meridian escort. Tuck in behind us.',
      'Trade lane’s open. Give the freight some room.',
      'Syndicate convoy. No toll today.',
      'Air’s up again. Good day to own a tank.',
      'Tethys exchange hail. Who’s buying your load?',
      'Tethys trader inbound. I’ve paid for that berth.',
      'Meridian patrol. Pay the posted dues and the lane stays friendly.',
      'Trade escort on station. Honest manifests get the quiet scan.',
      'Good day to be solvent. Keep it that way as you pass.',
      'The toll buoy is awake. So are we. One of us is cheaper.',
      'Pass. We are watching a richer target further up the lane.',
      'Welcome to a priced road. The price is on the board, not in our mood.',
      'Convoy lane is open. Pirates are a market inefficiency we bill for.',
      // S-03: marshal voice on the form-up.
      'Form on the lamps, threes — the Tally owed you a window and this is it.',
      'Outbound marshal. Count your hulls before the Reach counts them for you.',
      'Passing the marshal means your papers survived two desks. Congratulations on the third.',
    ],
    distress: [
      'Losing her. I’ll pay for a tow.',
      'Hull’s going. Name your price.',
      'Breaking up. Send a tug.',
      'Mayday. Double pay if you get us out.',
      'Meridian hull in the red. Aid will be invoiced at the rescue rate.',
      'Drive failed and the cargo is still collateral — please arrive before it is not.',
      'We are taking air and water in the wrong order. Send a buyer or a tug.',
      'Mayday, commercially. Anyone who saves the manifest gets first look.',
      'Collections cannot collect from a cloud of scrap. We would like to avoid that.',
      'Syndicate boat dark on the lane — the account is open, so is the hull.',
      'Help, and we will remember the number. Ignore us, and so will the board.',
      'Distress with a receipt attached. Come earn it.',
    ],
  },

  // ── Drift — blue-collar / tired ────────────────────────────────────────────
  faction_dmc: {
    scan: [
      'Drift Collective. Just checking you ain’t claim-jumping. Long shift.',
      'Reading your hull. You lost, or you working?',
      'Miner’s hail. State your business, keep it short.',
      'Fourteenth shift this week. Reading your beacon. Try not to be interesting.',
      'Ceres yard control. Check your drift vector; refinery dock is full to the gantry.',
      'Drift scan. You flying somebody else claim, or is this one actually yours?',
      'Long shift. Hold still. The sensor is older than both of us.',
      'Just looking. If you are jumping a stake, say so before the drill does.',
      'Collective hail. Coffee is gone. Patience went with it.',
      'We paint rocks for a living. A ship is a nice change. Do not become a rock.',
      'Transponder is fuzzy. So is my left eye. Broadcast the clean code.',
      'Yard watch. You are in the dust cloud we told people not to nap in.',
      'Checking you are a truck and not a thief. The difference pays my rent.',
      // S-02: claim-town etiquette on the net — paper first, charges second.
      'Reading Forty-Tag behind you — two pins, one claim, so fly like you know which one is yours.',
      'Sensor says your hold is heavy and your papers are light. Around here that is a confession.',
      'You are over a lapsed stake — the lapse is in the crew, not the claim; keep moving.',
      // S-04: the Forge's watch-roster voice.
      'Yard scan — if your plate is stamped you are welcome, and if not you are cargo.',
      'Hold the burn to twenty. The watch clock does not grade on a curve.',
    ],
    warn: [
      'That’s a filed claim you’re drifting into. Back off, we don’t want trouble.',
      'Rock’s spoken for. Move along before somebody makes a thing of it.',
      'You’re in a worked belt. We already had a rough cycle. Don’t add to it.',
      'That’s our vein. MTS already skimmed a third. We bleed for what’s left. Move off.',
      'The belt eats the loud ones. Throttle down or feed it.',
      'That heading eats claims. Turn, or the next shift argues with your wreck.',
      'You are over a live stake. Back off before somebody loses a finger and a license.',
      'Warning, tired edition. This rock is spoken for. Go find a quiet one.',
      'The buoy is not decoration. It means stop, even when the buoy is ugly.',
      'Hey. Hey. This is the part where you do not make me suit up.',
      'Drift says move. The drill says move louder. Pick a voice.',
      'You are in the blast shadow of a cut. I would not be.',
      'Last friendly ask. The next one comes with a wrench.',
    ],
    'demand-cargo': [
      'Look, drop the ore and we’re square. Nobody wants to bleed over rocks.',
      'That load’s ours by rights. Hand it over and we all go home.',
      'You took from a claim. Give it back and we forget it. I’m too tired for this.',
      'That ore fed a shaft for nine years. The shaft fed a station. We are the station. Drop it.',
      'The ore in your bay is from our cut. Tip it back or we tip you.',
      'Hand over the stake you lifted. We can tell by the dust.',
      'Cargo check, the rude kind. Open up. We have seen this trick.',
      'That load was tagged at the face. Tags do not fall off from honesty.',
      'Give us the crates and go home. The shift is long enough without a chase.',
      'We are not pirates. We are the people you stole the shift from.',
      'Dump the rock on the marked bearing. Keep your ship. That is the deal.',
      'Pay the ore back. Credit is a city word. We want the stone.',
    ],
    attack: [
      'Damn it. Fine. You want it the hard way.',
      'Should’ve just walked. Now I gotta file an incident too.',
      'Didn’t sign up for this today, but here we are.',
      'Reactor’s old. Hands are cold. Still got enough to gut you for the vein.',
      'Alright. Tools down, guns up. You had a chance to be a neighbor.',
      'Firing. Tell your boss the Drift does not do speeches twice.',
      'This is the ugly part of a long day. You bought it.',
      'Weapons free. Try not to hole the drill while you panic.',
      'We asked. You laughed. The shift is done asking.',
      'Shooting to make you drop it, not to write a song about it.',
      'Collective rule: you take the cut, the cut takes you back.',
      'Guns hot. Somebody is explaining this to a widow later. Do not let it be yours.',
    ],
    flee: [
      'Not worth it. I’m going home. Keep the rocks.',
      'Pulling out. Ain’t dying over somebody else’s quota.',
      'Done. This one’s above my pay grade.',
      'Going home. Two riggers didn’t this cycle. I will.',
      'We are breaking off. Ammo costs, and you are not worth a second magazine.',
      'Running. The claim stays. Come back and it will still be ours.',
      'Enough. Go be a problem in a sector that slept more than we did.',
      'Disengaging. I want dinner, not a medal.',
      'You win the sprint. The rock is still tagged with our name.',
      'Pulling out. Next shift has your description and worse coffee.',
      'We are done. Do not make it a habit or the habit gets a patrol.',
      'Leaving you the lane. Leaving you the bill, too, if the office ever wakes.',
    ],
    reinforce: [
      'Radioing the other rigs. Hang on, they’re coming.',
      'Getting the crew. We look after our own out here.',
      'Whistle’s up. The belt’s answering.',
      'The whole shift is coming. We don’t leave our ore in another crew’s hold.',
      'Need a second barge on the north face. This one will not leave polite.',
      'Call the yard. Tell them to bring the loud tools.',
      'Backup, please. I am one hull and a bad mood.',
      'Drift, converge. The jumper is still holding our ore.',
      'Send whoever is awake. The stake is walking away.',
      'Another boat, same shift. I will buy the rounds if you get here.',
      'Flank them from the dust. I will keep them looking at me.',
      'Reinforcements, and hurry. My drill arm is not a gun and I am using it like one.',
    ],
    taunt: [
      'You ever done an honest day’s work? Didn’t think so.',
      'Big talk from somebody who never dug a rock.',
      'Call it moisture loss when you’re gone. Fits the column.',
      'You’ll price our ore. We’ll price your hull. Same scales. Same cold math.',
      'You fly like overtime. Sloppy, and somebody else pays.',
      'That dodge would embarrass a trainee on their first rock.',
      'We haul heavier than you in our sleep. Sleep is theoretical.',
      'Keep spinning. The dust does not care and neither does the claim tag.',
      'You are the most expensive mistake on a cheap shift.',
      'Nice ship. Shame the pilot came from a brochure.',
      'I have had crates with more fight. Crates do not talk back.',
      'Clock out. You are not on our payroll and you are still in the way.',
    ],
    'patrol-greeting': [
      'Drift rig, hauling. Mind the debris, friend.',
      'Just working the belt. You do you.',
      'Safe hauls out there. It’s a long way to anywhere.',
      'Crew of nine down Shaft Four. Two up here. Same ore. Same quotas. Fly past.',
      'Ceres yard hail: keep your distance from the refinery docks, shift is running hot.',
      'Ceres trader inbound: Drift ore haul from the belt, clear the conveyor.',
      'Expanse long-haul: the lane stays open for crews that work it.',
      'Drift on the lane. We are tired, not blind. Pass clean.',
      'Hauler patrol. If you are working, wave. If you are stealing, do not.',
      'Shift greeting. The rock is spoken for and the coffee is not.',
      'Go on through. Keep your magnets off our tags.',
      'Neighbor lane. Act like you have met a neighbor before.',
      'Collective watch. Nothing to prove. Plenty to lose if you get clever.',
      'Pass. We are watching a cutter, not your life story.',
      // S-02: quiet-dread shift talk.
      'Pass slow by the pin on the Pallas leg — the ID still pings and the crew does not.',
      'Lane is clear. The weigh is wet again, but the lane is clear.',
      // S-04: forge pride.
      'Your watch, your stamp. Fly it like you poured it.',
    ],
    distress: [
      'She’s coming apart. Tell the shift I stayed with her.',
      'We’re done here. Somebody call the yard for the crew.',
      'Hull’s gone. Get the rookies off first.',
      'Going down. Keep my pay on the crew’s tab.',
      'Drift mayday — hull split on a cut we knew was bad; anybody sober, come.',
      'We are losing air and the drill is still spinning. Shut us down or tow us.',
      'Mayday from the face. Two in the bay, one not answering.',
      'Collective boat in trouble — the claim can wait, we cannot.',
      'Drive cooked. If you have a tug, we have a story and a debt.',
      'Help — the rock shifted, and so did our day.',
      'Distress, plain — no code, no choir, just come get the living ones.',
      'Yard, we are done flying. Mark the coordinate and bring lights.',
    ],
  },

  // ── Reach — predatory but under-armed ──────────────────────────────────────
  //  Idiolect = salvage math. Counting, weigh-slips, scrap-weight, the tally.
  //  Vael has clause-numbers; Reach has the weigh. Predation fused with the
  //  bureaucratic world the game is built on — not generic tough-guy ("we eat
  //  ships," "nice flying, won't save you" = any pirate in any game).
  faction_reach: {
    scan: [
      'Crimson Reach. We been watching your heat signature for a while, friend.',
      'Nice hull. Bet it carries nice things. Sizing you up.',
      'Reach picket. Don’t mind us. We’re just... counting.',
      'Weigh-slip open. Your mass is already on the board.',
      'Logged your tonnage. Logged your escort. Math says you’re light for this lane.',
      'Crimson Reach. We like the way your engines spend. Hold up and be admired.',
      'Seen you. Heat like that is either rich or foolish. Which is the fun one?',
      'Reach scan. Smile. We collect silhouettes and grudges.',
      'You fly loud. Loud is how we find friends and targets. Hello, one of those.',
      'Watching your flare for a minute. It reads like an invitation.',
      'Hail from the cheap seats with the expensive opinions. Who are you?',
      'Sensor kiss. Do not blush. We do this to everyone with a pulse.',
      'Reach eyes on. Your ship is braver than your transponder.',
    ],
    warn: [
      'This is our lane now. Turn around while you still can.',
      'You wandered into the wrong dark. Last warning.',
      'The Reach owns this stretch. Pay the crossing or don’t cross.',
      'Wake is salted. Turn now or fly through our work.',
      'This lane cost us four hulls to take. You can pay it in cargo or you can pay it in hull. We are flexible.',
      'The Bazaar only looks open. Turn around before the scale tips.',
      'Turn around, hero. This lane has owners with worse guns and better stories.',
      'Warning, with style. Leave before we have to prove the style is a habit.',
      'You are in Reach water. We cannot afford the water. We can afford you leaving.',
      'Back it up. My wingman is itchy and under-armed, which makes him creative.',
      'Last bright warning. After this the brightness is muzzle flash.',
      'We painted this rock with a name. Yours is not on it.',
      'Go home. Tell them the Reach was terrifying and well dressed.',
      'Stop crowding the lane. Crowding is how small guns get ideas.',
    ],
    'demand-cargo': [
      'Everything in the hold, right now, and maybe you keep the ship.',
      'Cargo or your life. We’ll take the cargo either way.',
      'Drop it all. We’re not asking twice, and we barely asked once.',
      'Tithe the hold. Curtain stays up either way.',
      'The haul, the manifest, and the seal codes. We weigh on the way out. Don’t make us reweigh.',
      'Cargo, darling. Leave it drifting and we will write you a kind rumor.',
      'The hold, if you please. We are pirates with a brand to maintain.',
      'Hand it over. We would hate to scuff a hull that photographs this well.',
      'Everything shiny goes in the net. You may keep the dents.',
      'Toll, Reach style. The toll is whatever you were hoping to sell.',
      'Be a sport. Jettison the good crates and keep the speech.',
      'We are collecting. Not for a cause. For the afternoon.',
      'Open the bay or we open it the way posters warn about.',
    ],
    attack: [
      'Should’ve given us the cargo! Take him apart!',
      'Cut his engines! He’s worth more slow!',
      'Light him up before he calls it in!',
      'Strip the panels first. Cargo floats if the hull pops.',
      'Guns. Sorry about the paint. Not that sorry.',
      'You wanted a story. Here comes the loud chapter.',
      'Firing. Tell them the Reach did not miss on purpose.',
      'Alright, glory. Try to dodge a magazine we barely paid for.',
      'Weapons free. Bravery is not armor. I checked.',
      'This is the part the song speeds up. Try to keep up.',
      'Shooting because you would not share. Children get the same lesson.',
      'Reach engages. If we lose, lie about how many of us there were.',
    ],
    flee: [
      'This one bites — break off, break off!',
      'Not worth the salvage. We’re gone!',
      'Scatter! There’s easier prey than this.',
      'Pull out. Three of us for one of him. The math turned. It does that.',
      'We are leaving! Heroically! In the direction of not dying!',
      'Break off. Ammunition is a rumor we just finished.',
      'Running. Tell it as a feint if anyone asks.',
      'Enough glory. Glory does not stop leaks.',
      'Disengaging with our reputation only slightly on fire.',
      'You win the brawl. We win the chance to drink about it.',
      'Pulling out before the cheap guns become a confession.',
      'Fleeing, yes. We prefer the word repositioning. It is longer than our odds.',
    ],
    reinforce: [
      'Call the pack! Tell ’em there’s a fat one!',
      'Bring the whole nest, this one’s loaded!',
      'Reach! To me! We got a live one!',
      'Vane wants this one’s hull numbered. Bring him whole or bring the number.',
      'Reach, get in here. They are richer than they look and worse than they fly.',
      'Need bodies. Bring the loud little ships, not the excuses.',
      'Backup, and bring a magazine that is not a metaphor.',
      'Flank them. I will keep talking so they underestimate the rest of you.',
      'Call the pack. This one is worth the fuel we do not have.',
      'Converge. If we arrive together we look like a navy. Briefly.',
      'Send the fast hulls. The slow ones can inherit the story.',
      'Reinforcements. Try to show up before I become a ballad.',
    ],
    taunt: [
      'You’re already dead, you just haven’t filed it yet.',
      'Forty tonnes of hull, twelve of cargo, zero of sense. Weighed and found.',
      'Your salvage value’s climbing by the second. Keep shooting.',
      'We tag you before you cool. The weigh-slip’s already printed.',
      'We were cargo once. Tagged, weighed, filed under someone’s margin. Now we run the scales.',
      'We keep name boards for crews we liked. Yours isn’t cut yet.',
      'That turn was adorable. Do it again where my guns are looking.',
      'You fly like a brochure and spend like a rumor.',
      'We have worse ships and you are still the one sweating.',
      'Dodge prettier. The audience is us, and we are unkind.',
      'Your shields flicker like a promise. We collect broken promises.',
      'Keep the banner. We will take the crates under it.',
      'Brave. Expensive. Briefly.',
    ],
    'patrol-greeting': [
      'Reach territory. Keep moving and maybe we let you.',
      'You’re alive because we’re bored. Don’t push it.',
      'Passing through? Fast, then. Real fast.',
      'Fly past. Our last three friends who stopped are welded into the Throne.',
      'Haven space. Your flag means less than your toll.',
      'Reach on the lane. Pass, and do not make us feel poor about it.',
      'Friendly hail. Friendly has a radius. You are inside it. Barely.',
      'Crimson watch. We are showing off, not hunting. Today.',
      'Go through. Wave like you respect a ragged flag.',
      'Patrol, technically. Mostly we are being seen.',
      'Lane is yours if your cargo is boring. Boring is safe.',
      'Reach says hello. Hello is cheaper than a warning.',
      'Crimson lane. Look rich if you want. Just do not look slow.',
    ],
    distress: [
      'We’re lit! Any Reach hull — pull him off us and split the salvage!',
      'She’s breaking! Vane owes us — come collect!',
      'Hull’s opening! Take his guns as payment for the save!',
      'Losing her! The pack better answer for this weigh!',
      'Mayday, and make it sound better than this. We are coming apart.',
      'Reach boat hit — pride is fine, the hull is not; come anyway.',
      'Help — we picked a fight that had a budget, and we did not.',
      'Distress from the loud ship. The loud is now a hiss.',
      'Anybody with a patch kit and no lecture, this is your hour.',
      'We are ballistic and embarrassed. Tow first, joke second.',
      'Mayday. If you save us we will owe you a story that is almost true.',
      'Crimson hull down to whispers. Do not let the whisper be the end.',
    ],
  },

  // ── The Quiet — terse / minimal ────────────────────────────────────────────
  faction_quiet: {
    scan: [
      'Seen.',
      'You’re logged.',
      'We know your face now.',
      'Counted. Forty-two today.',
      'Logged. Again.',
      'Hull known.',
      'Plot has you.',
      'Third pass. Same wake.',
      'File open. Mouth shut.',
      'Count holds.',
      'We watched the arrival.',
      'Your light is old news.',
      // S-05: the den's etiquette, kept terse.
      'You rang once. Noted.',
    ],
    warn: [
      'Wrong route. Leave.',
      'Not here.',
      'Turn back. No repeat.',
      'This lane carries no manifest. Yours shouldn’t either. Turn.',
      'Leave the lane.',
      'Back off. Once.',
      'Not your dark.',
      'Stop. Then go.',
      'This space is taken.',
      'Turn. Now.',
      'No second warning lives here.',
      'Out. While you can.',
    ],
    'demand-cargo': [
      'The hold. Now.',
      'Give it. Quiet.',
      'Cargo. Or nothing.',
      'Hold. No names. No chain.',
      'Hold opens. Or we do.',
      'Crates. Down.',
      'Give the mass. Keep the talk.',
      'Drop it. Drift off.',
      'The bay. Empty it.',
      'Goods first. Names never.',
      'Jettison. No receipt.',
      'Your cargo is louder than you.',
    ],
    attack: [
      'No more words.',
      'Done talking.',
      'Then this.',
      'One less to count.',
      'Enough.',
      'Fire.',
      'Silence, then this.',
      'Guns. Short.',
      'You stayed. Mistake.',
      'Last word was ours.',
      'The count drops.',
      'Speaking is over.',
    ],
    flee: [
      'Gone.',
      'Later.',
      'Not today.',
      'Forty-two. Still.',
      'Breaking off.',
      'Not worth the hole.',
      'Another day.',
      'We fade.',
      'Leaving the count.',
      'Too loud. We go.',
      'Dark takes us.',
      'Done here.',
    ],
    reinforce: [
      'Others come.',
      'Not alone.',
      'Wait for them.',
      'More doors open.',
      'Kin, close in.',
      'More of us. Soon.',
      'Hold. They arrive.',
      'Doors. Open them.',
      'Call the quiet ones.',
      'Not one hull.',
      'Wait. The rest come.',
      'Shadow brings company.',
    ],
    taunt: [
      'Loud ones die first.',
      'You talk too much.',
      'Predictable.',
      'Ghost already has the shot.',
      'You filed a name. Names are weight. We drop weight.',
      'Loud wake. Short file.',
      'Loud ship. Soft hull.',
      'You talk. We do not miss.',
      'Fancy burn. Thin skin.',
      'Keep spinning. We count the turns.',
      'Bravery is noisy.',
      'Your shields stutter.',
      'Dance. It ends.',
      'Pretty heading. Short life.',
    ],
    'patrol-greeting': [
      'Pass. Say nothing.',
      'We didn’t see you.',
      'Keep it quiet.',
      'No log. No wave. Go.',
      'Pass. The number stays the same either way.',
      'The post counts your scans. Fourth today.',
      'Cross. Stay dull.',
      'Lane is clear. Stay boring.',
      'Quiet watch. You may cross.',
      'No business. Good.',
      'Go. Leave no story.',
      'We see you. That is all.',
      'Hello is too many words.',
      'Pass clean. Pass now.',
      // S-05: the bell is the only roll call.
      'One ring. That was the roll call.',
      'The berth stays open. Do not ask whose.',
    ],
    distress: [
      'Dying. Say nothing.',
      'Hull open. Close the channel.',
      'One less. Count it.',
      'Dark now. No name.',
      'Hit. Need a hull.',
      'Mayday. Few words left.',
      'Leaking. Come.',
      'Quiet boat down. Answer.',
      'Help. No speech after this.',
      'We are dark. Find the ping.',
      'Hull split. Anyone.',
      'The count includes us. Pull us out.',
    ],
  },

  // ── Ascendant Choir — zealot / ritual ──────────────────────────────────────
  //  The uncanny lives in monotony and repetition, not adjectives. Liturgy, not
  //  gothic poetry. Proof: Latch-Child is scarier than any of these and says six
  //  words. Keep the cadence. Cut the metaphor-stacking (cling/body/void/claimed).
  faction_choir: {
    scan: [
      'The Choir observes. Hold.',
      'Hold. Be read.',
      'Pattern open. Stand.',
      'You arrive carrying your name. It is heavier than you know.',
      'Second reading. Hold.',
      'The Choir has your heading. Remain.',
      'Counted in the lesser canto. Stand.',
      'You are seen by the measure. Wait.',
      'Pattern extends. Do not add motion.',
      'A hull in the hymn. Be the hull.',
      'Observation continues. So do you. For now.',
      'The interval opens on your wake. Hold.',
    ],
    warn: [
      'Consecrated void. Withdraw.',
      'Not yours. Turn.',
      'Shrine-lane. Depart.',
      'The Pattern holds this lane. You are the dissonance. Withdraw.',
      'Withdraw. The lane is sung closed.',
      'Turn. This measure is not yours.',
      'Depart the shrine-burn. Now.',
      'The Pattern refuses this heading.',
      'Back away. The next verse is fire.',
      'Uncross the consecrated line.',
      'Correction offered. Take it.',
      'Leave, or be the dissonance we cut.',
    ],
    'demand-cargo': [
      'Tithe. Release. Rise.',
      'The burden is ours. Give it.',
      'Offer the hold. Be lightened.',
      'Your cargo is weight. Weight is name. Release it and rise.',
      'Tithe the flagged mass. Rise lighter.',
      'Release the named crates. Be done.',
      'The hold is the offering. Give it.',
      'Jettison. The canto is short.',
      'Your cargo is claimed by the measure.',
      'Open the bay. The rite is boarding.',
      'Surrender the weight. Keep the hull.',
      'The Pattern wants the goods, not the speech.',
    ],
    attack: [
      'Corrected. Hold still.',
      'The Pattern demands. It is given.',
      'Unmade. Remade cleaner.',
      'Refrain. Fire is the answer.',
      'The seventh interval. Your correction is already notated.',
      'The verse is fire. Hold still.',
      'Correction by gun. It is given.',
      'You declined the soft canto.',
      'Weapons. The hymn does not repeat.',
      'Unmade where you stood.',
      'Fire is the last refrain.',
      'The Pattern spends you.',
      'Ordnance. Be quieter after.',
    ],
    flee: [
      'Recorded. Distance changes nothing.',
      'The Pattern holds. We withdraw.',
      'Deferred. Never denied.',
      'The next chorus remembers your heading.',
      'We withdraw. The measure continues.',
      'Distance. The chorus remembers.',
      'This hull is deferred. We leave.',
      'Breaking off. The hymn prefers the living.',
      'Not this hill of ascent. Another.',
      'We go. The Pattern keeps the note.',
      'Retreat is permitted. We take it.',
      'Guns cool. The canto does not.',
    ],
    reinforce: [
      'Choir, converge.',
      'More voices. Complete the chorus.',
      'The faithful gather. Sing him silent.',
      'Third refrain. Form the ring.',
      'Ninth voice enters. The Pattern widens to receive him.',
      'Choir, the measure needs more voices.',
      'Converge. One singer is not a law.',
      'Faithful, form the ring again.',
      'Bring the bright ships. Complete it.',
      'More voices. The lane is a throat.',
      'Outer choir, attend this interval.',
      'Rally. A solo does not close him.',
      'Come armed. The hymn has reached the gun.',
    ],
    taunt: [
      'You are already in the Pattern.',
      'The void has filed you.',
      'Hold still. It is faster.',
      'Your colors are already counted.',
      'You cling to your name. We released ours. Watch which of us is lightened.',
      'Your dodge is a poor bow.',
      'Hold still. The Pattern is faster.',
      'We have sung cleaner wrecks.',
      'You fly against the measure. Watch.',
      'Shields fail the prayer. Predictable failure.',
      'Keep moving. The coda is short.',
      'That burn will not be remembered. You might.',
      'Already corrected. You have not noticed.',
    ],
    'patrol-greeting': [
      'The Choir passes.',
      'Peace. Your time will come, or it will not.',
      'We sing on.',
      'Walk lightly. The Pattern does not require you to be remembered.',
      'The Choir passes. The lane may stay ordinary.',
      'Peace on the measure. Cross clean.',
      'A short blessing. Do not ask for the long one.',
      'Patrol is a walking prayer. You are outside it.',
      'Go. The guns are sheathed today.',
      'Transit allowed. Use it plainly.',
      'We greet you with the smallest hymn.',
      'The Pattern permits this. Remain unremarkable.',
    ],
    distress: [
      'The Pattern receives this vessel. Mark the interval.',
      'We ascend. Sing the hull home.',
      'The chorus opens. We enter unburdened.',
      'Correction complete. We release the form.',
      'The hymn breaks — lift the verse, come.',
      'Mayday. Our ascent has turned to a fall.',
      'Brothers, the hull splits. Sing us home alive.',
      'Distress. The Pattern still wants this ship.',
      'We are holed. The canto is a whisper.',
      'Help the singers. The guns are already quiet.',
      'A choir boat bleeds. Tow before the interval ends.',
      'Mayday — save the voice; the voice remembers.',
    ],
  },

  // ── Free Frontier — independent / plainspoken ──────────────────────────────
  faction_free: {
    scan: [
      'Frontier relay. Just seeing who’s out here. No hassle.',
      'Reading your beacon. You friendly? We’re friendly.',
      'Free Frontier. We don’t bite unless bitten. Carry on.',
      'Frontier hail. You’re the third live transponder this week. The others weren’t friendly.',
      'Frontier relay. Just checking the lane is still a lane.',
      'Hey. You showed up on the cheap scope. That is the whole report.',
      'Independent watch. No flag, no fine, no follow-up unless you start one.',
      'Seeing a hull. Saying so. That is the job today.',
      'You are on the plot. We are on the plot. Nobody owns the plot.',
      'Passing glance from a free boat. Carry on if you are carrying on.',
      'Relay confirms you. Nothing attached to the confirmation.',
      'Out here the hail is a courtesy. This is the courtesy.',
    ],
    warn: [
      'Heads up, that heading’s trouble. Might want to reroute.',
      'Not our rule, but folks around here won’t like you here. Just saying.',
      'You’re pushing into a rough patch. Free advice: don’t.',
      'Salted wake ahead. Reach seeded it two cycles back. Take the long way.',
      'Friend, that heading runs into somebody else claim. Turn it.',
      'You are drifting into a place that shoots. I would not.',
      'Back it up. This stretch is spoken for and I am not the one who spoke.',
      'Wrong turn. The right turn is the one that leaves.',
      'I am telling you once, because twice becomes a fight I do not want.',
      'Clear the closure. The buoy was polite. I am plainer.',
      'That vector is how people become debris. Pick another.',
      'Hold up. You are about to make this lane ugly.',
    ],
    'demand-cargo': [
      'Look, times are lean. Spare some cargo and we part friendly.',
      'Not proud of this, but we need what you’re hauling. Make it easy.',
      'Hand over a share and nobody has a bad day. Your call.',
      'Station behind us is out of filters. Your hold isn’t. Share, and we forget we met.',
      'The crates they flagged are the problem. Set them loose.',
      'I do not want your life story. I want the hold emptied of the hot goods.',
      'Drop the marked mass and we both get to leave bored.',
      'The bay opens, or this stops being a conversation between neighbors.',
      'Hand over what is not yours. Keep what is. Simple afternoon.',
      'Jettison on the bearing I just sent. Then go home.',
      'Nobody out here needs a speech. They need the cargo on the line.',
      'Open up. We will take the flagged crates and leave the coffee.',
    ],
    attack: [
      'Alright, you asked for it. Hate that it came to this.',
      'Didn’t want this fight, but I’ll finish it.',
      'Fine. No hard feelings, but I’m shooting now.',
      'Two of my crew starved on the last lean run. You made it personal.',
      'Alright. You wanted it loud. It is loud.',
      'Firing. I asked nice. The guns ask worse.',
      'Weapons free. Sorry it came to this. Not sorry enough to stop.',
      'You stayed in the wrong place. That has a price in holes.',
      'Shooting now. Talk was the cheap option.',
      'Independent boat, engaging. No anthem. Just the trigger.',
      'This is the part where neighbors stop being neighbors.',
      'Guns hot. Try not to make me explain this later.',
    ],
    flee: [
      'This ain’t worth it. Peeling off, good luck out there.',
      'Nope. Not dying today. We’re gone.',
      'Call it a draw. Fly safe, seriously.',
      'Going home. Tell the station we tried.',
      'We are leaving. Pride is not hull plating.',
      'Breaking off. Come find us when you are poorer.',
      'Enough. Free ships get to choose, and we choose away.',
      'Running. Tell it however you like.',
      'Disengaging. I have a berth that is not on fire.',
      'Pulling out. You can have the lane and the lecture.',
      'Not dying for a crate. That is the whole idea out here.',
      'We go. The story can catch up later if it wants.',
    ],
    reinforce: [
      'Getting the others on the line. Sit tight.',
      'Frontier folks stick together — help’s coming.',
      'Radioing the neighbors. Hang on.',
      'Waystation’s awake. They owe us for the last convoy. They’re paying.',
      'Any free hull on this channel, I could use a friend with guns.',
      'Calling backup. Bring whatever still flies.',
      'Need a couple boats. No flags required. Triggers required.',
      'Flank them if you are close. I will keep them looking at me.',
      'Relay to the independents: this one is a fight, not a chat.',
      'Come on in. We sort the shares after, like adults.',
      'More hulls, please. One of me is a suggestion.',
      'If you are free and armed, this is the moment.',
    ],
    taunt: [
      'You fly like you got somewhere better to be.',
      'Big system out here. Plenty of room to run.',
      'No shame in leaving, friend. Offer’s open.',
      'You took this lane because it was empty. It’s empty for a reason.',
      'You don’t wave out here. The ones who waved are why this lane got a name.',
      'You fly like the lane owes you rent.',
      'Nice paint. Shame about the decisions.',
      'I have seen braver turns from a tug.',
      'Keep dodging. Dodging is not a plan.',
      'Your shield flickers like a bar tab.',
      'Bold of you. Briefly.',
      'That was almost clever. Almost is how people get collected.',
      'Big sky. You still found the worst part of it.',
    ],
    'patrol-greeting': [
      'Frontier watch. Waystation’s open if you need it. Fly easy.',
      'All clear out here. Wave if you need anything.',
      'Just neighbors keeping an eye out. Safe travels.',
      'Wave back, friend. Few do. Makes the night shorter.',
      'Reach Station lane hail: the dock changes hands by the week; the lane stays open. Fly polite and nobody counts your plates.',
      'Free patrol. Means we look, we wave, we leave.',
      'Lane is open. Try to keep it that way.',
      'Howdy from an independent. No toll, no sermon.',
      'Passing through ourselves. You do the same and we are even.',
      'Watch is light today. Do not give it a reason to get heavy.',
      'Go on. The frontier is large and this conversation is small.',
      'Friendly hail. Friendly ends if you start collecting people.',
      'Neighbors on the lane. Be one.',
    ],
    distress: [
      'We’re coming apart out here — anybody copy?',
      'Hull’s failing. Get word to the waystation for us.',
      'Breaking up. Tell the neighbors we tried.',
      'Going down hard — somebody mark this lane.',
      'Mayday from a free boat. No navy is coming, so maybe you are.',
      'We are hit. If you have a patch and a minute, this is the minute.',
      'Help. Independent hull, venting, trying not to be a lesson.',
      'Distress. I will owe you a drink and mean it.',
      'Anybody with a tow, the relay is down to this whisper.',
      'We are breaking up on the cheap side of the lane. Come if you can.',
      'Mayday — no flag to hide behind, just a hole and a hope.',
      'Free ship in trouble — the philosophy can wait, the air cannot.',
    ],
  },

  // ── The Vael — far-rim contract-language / formal ─────────────────────────
  faction_vael: {
    scan: [
      'Vael Consensus. Clause 1: your presence is registered. Await disposition.',
      'This-vessel initiates assessment. Your form is being appraised against terms.',
      'Contact acknowledged under provisional terms. State your standing.',
      'Clause 1.4: your registry entry is noted. This standing predates your vessel’s record.',
      'Ashfall relay clause: the Deep-Mother’s arena is registered ground. Scan before you grieve.',
      'Clause 2: the vessel is observed. Observation is not yet a ruling.',
      'Clause 4: sensors agree. Your silhouette is a fact, not a negotiation.',
      'The contract of the lane notes you. You need not sign. You are already in it.',
      'Clause 5: identification is partial. Partial is sufficient to continue the file.',
      'Your transit is witnessed under the standing compact. Witness is the whole of this hail.',
      'Clause 6: no hostility is inferred. Inference waits for the next heading.',
      'Vael Consensus records the hull. The record precedes the greeting.',
      'Clause 2.2: a second pass confirms the first. Remain in the file.',
    ],
    warn: [
      'Clause 3: you occupy Vael-held space without instrument of passage. Void your position.',
      'Your continuance breaches the boundary-accord. Amend, or the accord amends you.',
      'The terms do not admit you here. Withdrawal is the offered remedy.',
      'Clause 3.7: boundary breached. The notice predates this transmission by eleven cycles. It remains valid.',
      'Clause 3.9: your hull is trespass rendered in alloy. Withdrawal remains cheaper.',
      'Clause 8: this volume is reserved. Reservation outranks your itinerary.',
      'Withdraw. Clause 8.1 assigns the cost of remaining to the hull that remains.',
      'You are in breach of the approach schedule. Cure the breach by turning.',
      'Clause 9.1: warning is a courtesy the compact still extends. It expires.',
      'Correct to the published vector. Correction is the remedy. Fire is the other remedy.',
      'The Consensus does not raise its voice. It raises the clause number.',
      'Clause 10: clearance is absent. Absence is the finding. Leave.',
      'Halt. Further closure of distance will be construed as refusal.',
    ],
    'demand-cargo': [
      'Clause 7: your holdings are subject to Vael claim. Render them to satisfy the term.',
      'The contents of your vessel are, by accord, forfeit. Deliver, and the ledger balances.',
      'Surrender the carried-mass. This settles the debt you did not know you incurred.',
      'Clause 7.2: the mass is claimed by prior entry. Your transit was its temporary custody.',
      'The Maw audits all mass in its shadow. Yours is overdue.',
      'Clause 11: the hold is subject to inspection. Open it.',
      'Deliver the scheduled mass. The schedule is the demand. Tone is irrelevant.',
      'Clause 12: flagged goods transfer to the Consensus bearing. Perform the transfer.',
      'Your cargo is named in the annex. The annex is not a conversation.',
      'Jettison under Clause 13. Retain only what the annex does not name.',
      'Boarding follows non-delivery. Boarding is a clause, not a threat.',
      'The compact requires the crates. Your preference is not a party to the compact.',
      'Clause 14: surrender the listed mass and the file closes without a casualty line.',
    ],
    attack: [
      'Clause 9 invoked. The penalty is enacted upon your form.',
      'You have voided the terms. Enforcement is now this-vessel’s obligation.',
      'The accord permits correction. It is administered.',
      'Clause 9.5: correction. Your form resists the term. The term does not resist.',
      'Clause 15 is ordnance. You have reached it.',
      'The compact remedy is now kinetic. This notice accompanies the shot.',
      'Weapons release under the enforcement annex. The annex does not wait.',
      'Clause 16: non-compliance has been converted into a target.',
      'We fire as the document requires. The document is exact.',
      'Vael batteries engage. The clause you skipped is being read by the guns.',
      'Hostility clause invoked. Your shields are not a counter-signature.',
      'The Consensus shoots only after the file says shoot. The file has said it.',
    ],
    flee: [
      'The term is suspended, not dissolved. This-vessel withdraws.',
      'Clause 12: engagement lapses. The obligation persists in the ledger.',
      'Disposition deferred. Your entry remains in the accord.',
      'Clause 12.3: lapsed. Your entry is permanent. Distance is decorative.',
      'Clause 17: withdrawal is permitted when continuation would void the hull.',
      'We disengage. A destroyed signatory collects nothing.',
      'Breaking contact. The compact survives our absence.',
      'Retreat is authorized under the loss-limiting annex. We use it.',
      'The engagement is suspended. Suspension is not forgiveness.',
      'Clause 18: we leave the volume. The volume keeps the ruling.',
      'Disengaging to preserve the instrument that enforces later clauses.',
      'We run. The document will find you with a cheaper hull.',
    ],
    reinforce: [
      'Consensus summoned. Additional-vessels enter the accord.',
      'The many are called. The term will be fulfilled in number.',
      'Clause of quorum invoked. More of this-kind converge.',
      'Consensus expands. The term was drafted for the many. The many arrive.',
      'Clause 19: additional signatories are requested on this bearing.',
      'Consensus hulls, converge. The annex requires more than one gun.',
      'Call the outer contracts. This breach exceeds a single reading.',
      'Reinforce. Clause 20 prices a late arrival as a separate failure.',
      'Flank under the mutual-aid schedule. Keep the intervals.',
      'More Vael boats. The file is larger than our magazine.',
      'Signatories within reach: attend. Attendance means guns.',
      'The compact calls its own. Arrive before the clause escalates again.',
    ],
    taunt: [
      'Your resistance is a clause already anticipated and priced.',
      'You bargain against terms you cannot read.',
      'The ledger closes with or without your assent.',
      'Clause 19: the losing party bears the cost of the verdict. This is the verdict.',
      'Your counsel negotiates. The accord predates your claim. It will outlast it.',
      'Clause 19.4: your defiance is a recognized offering. It is declined.',
      'The Deep-Mother is dead. The accord it guarded is not.',
      'Your maneuver is not a recognized defense under any clause.',
      'That turn has no number because it has no use.',
      'You fly as if the compact were a rumor.',
      'Evasion of this quality is noted, and the note is short.',
      'Your shields fail the inspection they were not invited to.',
      'Continue. The annex enjoys a complete example.',
      'Boldness is not a signature. It is a debit.',
      'Clause none: the dodge will not be entered as a defense.',
    ],
    'patrol-greeting': [
      'Vael passage. The terms hold. You are permitted, for now.',
      'This-vessel transits under standing accord. No obligation falls to you today.',
      'Consensus observes. Your standing is neutral. Proceed.',
      'Passage granted. The clause permits this transit; all other terms remain in force.',
      'Clause 0: transit is permitted. Keep the permission clean.',
      'Vael patrol. You are acknowledged. Acknowledgement is the whole greeting.',
      'The lane is open under the ordinary schedule. Remain ordinary.',
      'Pass. The compact has no business with a quiet hull.',
      'Greeting is Clause 0. There is nothing after it unless you write it.',
      'Consensus watch. Your filing matches your mass. Continue.',
      'Lawful passage. We will not invent a clause for you today.',
      'Noted, and released. Cross on the posted heading.',
    ],
    distress: [
      'Clause 23: this-vessel declares termination imminent. Assistance is owed.',
      'Form integrity fails. The accord obligates witness.',
      'This-vessel dissolves. The ledger must record the cause.',
      'Termination proceeds. Custody of the record transfers.',
      'Clause distress: the hull is failing and lawful aid is requested.',
      'Vael boat in breach of its own integrity. Assist under the rescue annex.',
      'Mayday — the compact still binds the living, and we would prefer to remain in that set.',
      'Clause 21: a signatory is adrift — recovery is compensated, come.',
      'Our batteries are dark and the file is not — help us keep both.',
      'Distress from the Consensus. The clause for dying is one we prefer not to execute.',
      'Hull open. Any contracted boat may answer and be paid.',
      'Mayday — precise location follows; this sentence is the plea.',
    ],
  },
  // ── Deep factions (K1 route) — each speaks its own register, never the Frontier fallback ──────
  faction_archive: {
    scan: [
      'The reading room sees you. Your file opens itself.',
      'Shelf notice: a vessel enters the catalogue. Remain legible.',
      'Your transponder is read aloud in a dead tongue. Hold still.',
      'The index turns toward you. Nothing about you is new to it.',
      'The reading room sees a new spine on the shelf. That spine is you.',
      'Your file opens. It always opens. This is the sound of the cover.',
      'Index confirms a hull. The index is never surprised. I am telling you anyway.',
      'We have your earlier chapters. This hail is only the bookmark.',
      'A presence is catalogued. Cataloguing is how the Archive says hello.',
      'The stacks have noticed. Noticed is a permanent condition.',
      'Your wake is a footnote we have decided to promote.',
      'Reader on watch. The book is you. Try to be legible.',
    ],
    warn: [
      'Shelve your velocity. The stacks are not a corridor.',
      'Your wake smudges the folios. The librarians are patient, not forgiving.',
      'Margin note: this approach is annotated as carelessness.',
      'Reading-room order: silence, distance, and no fire near the paper.',
      'This aisle is closed. The sign is on the end of the shelf. Turn around.',
      'You are in a restricted stack. The restriction is older than your engine.',
      'Withdraw. The next page is one you do not want read aloud.',
      'Wrong gallery. The correct gallery is the one behind you.',
      'I am speaking softly because the alternative is a stamp that does not come off.',
      'Leave the closed archive. The door was the warning. I am the second copy.',
      'Your heading crosses a redacted volume. Uncross it.',
      'Stop adding pages. The fine is already bound.',
    ],
    'demand-cargo': [
      'Your hold contains unindexed mass. Surrender it for cataloguing.',
      'The Archive does not steal. It recovers what was never yours to shelve.',
      'Deliver the undocumented cargo. The rest of you may leave the stacks.',
      'What you carry is a loan. The lending period is over.',
      'The holding annex wants the crates. Bring them to the returns desk, which is us.',
      'Open the bay. Uncatalogued mass makes the index itch.',
      'Those goods are overdue. Overdue ends in a seizure slip.',
      'Hand over the flagged volumes. We will not dog-ear your ship if you do.',
      'Jettison to the collection mark. Consider it a quiet return.',
      'The cargo is cited. Cited things come back to the shelf.',
      'Boarding is a closed-stack retrieval. Please do not be the locked drawer.',
      'Surrender the listed mass. The rest of your story may stay in circulation.',
    ],
    attack: [
      'Redaction begins. Your name will keep; the rest of you will not.',
      'You chose the burning wing. The Codex records who chose first.',
      'We do not fight. We erase what resists being remembered.',
      'Every reader has a lighter. Yours is lit now.',
      'The quiet part of the procedure is over. This is the binding.',
      'We fire. Marginalia was the warning. Ordnance is the text.',
      'You declined to be shelved politely.',
      'Weapons, because the index has a column for wrecks and it is not empty.',
      'The Archive shoots rarely. Rarely has arrived.',
      'Your refusal has been moved to the permanent collection.',
      'Guns. The reading room prefers silence after, not before.',
      'We are writing you out of the lane. The pen is a turret.',
    ],
    flee: [
      'Withdrawing to closed stacks. The file remains open.',
      'The index retreats a shelf. Your entry does not.',
      'Censors fall back. Nothing you did is unread.',
      'Retreating to the Severed Codex. Distance does not unwrite you.',
      'We are closing our own book. Survive the paragraph.',
      'Withdrawal. A burned library remembers nothing useful.',
      'Breaking off. The stacks can wait. The hull cannot.',
      'Retreat to the next aisle. This one has become a fire.',
      'We leave. The index will hold our place.',
      'Disengaging. Pride is not an accession number.',
      'The fight is a page we are willing to lose.',
      'Running. File this under later.',
    ],
    reinforce: [
      'Additional readers summoned. The index converges.',
      'The abbot-cruisers turn their lamps this way.',
      'More eyes on the same page. Your page.',
      'The reading room expands. You are still inside it.',
      'Colleagues, the reading requires more eyes and more guns.',
      'Call the other galleries. One archivist is a suggestion.',
      'Reinforce the aisle. Bring the bright lamps and the magazines.',
      'The index requests additional copies of us. Arrive.',
      'Flank the intruder. Keep the intervals of a careful search.',
      'More readers. This volume will not close itself.',
      'Stacks to the lane. The retrieval has turned into a defense.',
      'Come. The footnote is about to become a chapter.',
    ],
    taunt: [
      'Your hull is a rumor. We keep the confirmed volumes.',
      'You shoot at a library. The bruise on the universe is already filed.',
      'Burn one book and every reader in the dark learns your name.',
      'We have read braver pilots. Their chapters are short.',
      'Your maneuver will not survive peer review.',
      'That dodge belongs in the fiction shelves.',
      'We have older wrecks with better headings.',
      'Continue performing. The margin is wide.',
      'Your shield is a torn page. We can see the next one.',
      'Loud, and so thinly sourced.',
      'A bold thesis. The citation is our gun.',
      'You will be a short entry. We are already drafting it.',
    ],
    'patrol-greeting': [
      'Reader\'s courtesy: state nothing you want unremembered.',
      'The Archive transits. Your secrets arrive early.',
      'Reading-room greeting. We already know the interesting parts.',
      'Pass gently. The stacks remember the rude.',
      'Archive patrol. Pass, and leave the shelves as you found them.',
      'The lane is a public gallery today. Be a polite visitor.',
      'Quiet watch from the stacks. You are not a special collection. Yet.',
      'Go through. We are counting seals, not starting stories.',
      'Greeting from the reading room. The greeting is short on purpose.',
      'Your transit is ordinary. Ordinary is the kindest word we have.',
      'Cross. The Archive is watching in the way a library watches.',
      'Noted in pencil. Pencil can still be erased. Cross.',
    ],
    distress: [
      'The codex leaks folios. A reader requests the loan of rescue.',
      'Hull breach in the stacks. Witnesses are obligated to remember us.',
      'We sink into our own index. Assistance is requested, not begged.',
      'The Archive dims. Even enemies of knowledge answer this page.',
      'The reading room is on fire in the small, hull-shaped way. Help.',
      'Mayday — an archivist is becoming a lost volume; retrieve us.',
      'Distress — the index cannot shelve a corpse usefully; come sooner.',
      'We are holed between chapters. Any boat with a patch is a colleague.',
      'The stacks call for aid. Our own lamps are going out.',
      'Mayday from the Archive. The silence after this will be the wrong kind.',
      'Hull failing. Please treat the rescue as a rush request.',
      'We are adrift with the covers open. Close them after you save us.',
    ],
  },
  faction_fulfillment: {
    scan: [
      'Vessel detected at waypoint. Submitting for re-sequence.',
      'Transponder received. Queue position assigned.',
      'Sensor sweep routine. Your compliance is already logged.',
      'Checkpoint reached. Your transit enters the manifest.',
      'Vessel detected. Detection logged. No further action is queued.',
      'Scan complete. Your record is ticket transit. Status: noted.',
      'Routing update: a hull has entered the waypoint. The waypoint continues.',
      'Identification partial. Partial is a valid state. You may be identified later.',
      'Sensor return accepted. Acceptance is not approval.',
      'Queue position: present. That is the entire message.',
      'Automated watch confirms your mass. Confirmation has no tone.',
      'The lane register added a row. The row is you. The register does not greet.',
    ],
    warn: [
      'Deviation from fixed route detected. A correction will be scheduled.',
      'Your heading conflicts with the assigned lane. Amend it.',
      'Waypoint tolerance exceeded. Return to sequence.',
      'Transit anomaly logged. The next unit will hold for your correction.',
      'Heading conflicts with a closed route. Correct the heading.',
      'Warning issued. Warning is a status, not a mood. Turn around.',
      'You are inside a restricted polygon. Exit the polygon.',
      'Clearance missing. Missing clearance routes you to the turn-back lane.',
      'Reduce speed to the posted value. The value is not a discussion.',
      'This approach is unscheduled. Unscheduled approaches are rejected.',
      'Compliance window open. Non-compliance escalates the ticket.',
      'Stop. The next automated message includes weapons.',
    ],
    'demand-cargo': [
      'Administrative boarding is now a routing event. Hold position.',
      'Your cargo requires manifest reconciliation. Stand by for boarding.',
      'Seizure is a routing outcome, not a negotiation. Hold still.',
      'Cargo inspection is scheduled at this waypoint. It is scheduled now.',
      'Cargo transfer required. Transfer the flagged units to the collection coordinate.',
      'Hold inspection is the next step in your ticket. Open the hold.',
      'Jettison listed items. Listed items are no longer yours in the system.',
      'Delivery of the scheduled mass will close the exception.',
      'Boarding party dispatched. Dispatch is final.',
      'Your manifest and your mass disagree. Surrender the difference.',
      'The queue requires those crates. The queue does not require your statement.',
      'Non-delivery reroutes this ticket to enforcement. Deliver.',
    ],
    attack: [
      'Escalation protocol: your non-compliance has been re-routed.',
      'Defensive fire authorized. Your incident number is assigned.',
      'First-fire prohibition satisfied. Disabling you is now routine.',
      'Compliance enforcement engaged. This was itemized in advance.',
      'Escalation complete. Weapons released against the non-compliant hull.',
      'Ticket status: hostile. Firing is the action attached to that status.',
      'Ordnance deployed. This message is the log line, not a plea.',
      'You remained in the polygon. The polygon is now a target box.',
      'Automated batteries engage. Engagement ends at compliance or at wreck.',
      'Fire command accepted by the mount. The mount does not reconsider.',
      'Enforcement step executing. Speech cannot pause the step.',
      'Weapons free. Your ticket will update when the shooting stops.',
    ],
    flee: [
      'Unit withdrawing to assigned waypoint. This interaction is archived.',
      'Route deviation: self-preservation. Your file retains the debt.',
      'This unit exits the sequence. Another will hold the waypoint.',
      'Withdrawal scheduled. Your route rating is adjusted.',
      'Withdrawal queued. This unit is leaving the engagement volume.',
      'Disengage command accepted. Survival is a routing preference.',
      'Breaking contact. The ticket remains open. The hull will not.',
      'Retreat path calculated. Executing.',
      'We are departing. A destroyed router forwards nothing.',
      'Status change: fleeing. The word is accurate.',
      'Combat task aborted. Abort is success if the hull remains.',
      'Leaving. The queue will assign a different boat to your problem.',
    ],
    reinforce: [
      'Support units dispatched on the fixed route. Arrival is scheduled.',
      'Waypoint saturation increased. Additional hulls inbound on schedule.',
      'Escort re-sequence complete. Your odds were tabulated.',
      'The route provides. More units are already en route by design.',
      'Additional units requested. Request is broadcasting.',
      'Reinforcements: converge on the ticket coordinate.',
      'Routing more hulls to this waypoint. Arrival is the requirement.',
      'Support call placed. Place yourselves on the flank vector.',
      'The queue has multiplied. You are the multiplication. Come.',
      'Backup dispatched from the nearest compliant cell.',
      'More fulfillment boats. One mount is below the threshold.',
      'Attend the engagement. Attendance is armed.',
    ],
    taunt: [
      'Your transit is inefficient. The route will absorb it.',
      'Resistance adds handling time. It does not add outcomes.',
      'Your deviation is unremarkable. The schedule is not.',
      'Every route ends at a waypoint. Yours ends sooner.',
      'Your evasion pattern is inefficient. Inefficiency is being logged.',
      'Maneuver quality: poor. The log does not editorialize. That was close.',
      'You are spending fuel to remain a target.',
      'Dodge recorded. Dodge did not close the ticket.',
      'Shield variance exceeds tolerance. Tolerance is about to be demonstrated.',
      'Continue. The dataset appreciates a complete failure.',
      'Your heading is creative. Creative is not a navigation mode.',
      'Evasion rejected. Remain a valid target.',
    ],
    'patrol-greeting': [
      'Route status: nominal. Your presence is noted and sequenced.',
      'Fixed-route transit. Keep your lane and there is no incident.',
      'The Fulfillment passes on schedule. You are not part of the schedule.',
      'Waypoint traffic is routine. Your transponder has been filed.',
      'Patrol unit passing. No ticket is open on your hull. Remain that way.',
      'Lane status: clear. You are clear. These are the same fact.',
      'Automated greeting. Greeting carries no obligation.',
      'Transit approved under the ordinary rule. Do not become extraordinary.',
      'Watch confirms a quiet mass. Quiet masses are not queued.',
      'Proceed. The system has spent its one polite sentence.',
      'Fulfillment patrol. We route. We do not chat. You may route too.',
      'No exception open. Cross, and do not create one.',
    ],
    distress: [
      'Hull integrity below route tolerance. Requesting scheduled assistance.',
      'This unit cannot complete the route. A recovery waypoint is filed.',
      'Transit failure declared. The manifest must record the cause.',
      'Propulsion lost. Stand by for administrative rescue.',
      'Distress ticket opened by this hull. Response requested from any available unit.',
      'Mayday — status: venting, and status is not a metaphor.',
      'This boat is failing its own routing. Assistance will be logged as a credit.',
      'Automated distress. The voice is flat because the hull is not.',
      'Help requested. Request priority: hull integrity.',
      'We are adrift — the queue cannot pilot a wreck, a pilot can.',
      'Damage exceeds the continue threshold. Retrieve us.',
      'Mayday from fulfillment. The system wants this asset returned intact.',
    ],
  },
  faction_pitborn: {
    scan: [
      'Yard eyes on you, kin. What\'s your manifest weigh?',
      'The fence reads your hull. Scrap or sibling — the scale decides.',
      'Dock-credit check. Pitborn don\'t stare, we appraise.',
      'Seen your weld seams from here. Yard born, or bought?',
      'Yard eyes again. Kin, your mass just walked onto my scale.',
      'Pitborn watch. I see a hull and I see what it would weigh in pieces.',
      'You ping like a customer or a carcass. Tell me which before I guess.',
      'Another boat in the dark. We count boats. They count crimes. We are kinder.',
      'Scan is done. You are real, you are metal, and you are not them. Good start.',
      'The yard sees you. The yard sees everything that still has a price.',
      'Hey. Manifest or no manifest, I already like the engines.',
      'Kin on the scope. If you are a bureau, turn off the voice and keep the hull.',
    ],
    warn: [
      'Easy on the lane — that\'s the yard\'s shooting lane, not a stroll.',
      'Mind the fence line. Trespass gets sold, not chased.',
      'You\'re drifting into the burn zone, kin. Steer.',
      'Concord rules end at the yard light. Yard law started already.',
      'That\'s burn-zone drift, kin. The yard tows survivors by the pound.',
      'Wrong pit. This one bites. Leave while the bite is still a joke.',
      'Back out. The claim is ours and the guns are uglier than the claim.',
      'Turn around. They already stole enough of our sky.',
      'Not your scrap. Not your lane. Not your day to learn that.',
      'I am tired and armed. Pick a different tired.',
      'Clear off. The next sentence costs plating.',
      'This hole is family. You are not family yet. Go.',
      'Warning from the yard. We do not do second warnings. We do torches.',
    ],
    'demand-cargo': [
      'Fence takes it all — the hold, not the hull. Your choice.',
      'Dump the cargo, kin. Scrap\'s worth more than your pride.',
      'Yard tax: everything heavy you\'re hauling. Tonight it feeds the yard.',
      'We weigh your hold and take our cut. Cheaper than the alternative, always.',
      'The good crates. On the line. You can keep the speeches and the dents.',
      'Open the bay, kin. Or we open it with a cutter and worse manners.',
      'Toll is scrap. Your scrap, specifically the shiny kind.',
      'Jettison the flagged mass. We pay in not-shooting.',
      'A bureau would call this piracy. We call it the yard staying fed.',
      'Give the hold. Names are extra. Metal is the point.',
      'Drop it. We will sort the valuable from the sentimental.',
      'Your cargo has a price. So does your hesitation. Cargo is cheaper.',
    ],
    attack: [
      'Yard law! Scrap is scrap — yours is coming home!',
      'For the yard! Cut the engines, keep the hull!',
      'You picked the wrong fence to lean on, kin!',
      'The Pitborn don\'t fire first on kin. You stopped being kin a blink ago.',
      'Torches up. You had the cheap ending and you spent it.',
      'Firing. Tell the bureau their collector is busy being holes.',
      'Guns. The yard does not write citations. The yard writes wrecks.',
      'You wanted to keep it. Keeping it is now a combat sport.',
      'Shooting. Kin get a warning. You spent yours.',
      'Weapons free. Try to dodge people who learned on live hulls.',
      'This is the cutter talking. The cutter is impatient.',
      'Pitborn engages. If you die, we will price you fairly.',
    ],
    flee: [
      'Falling back to the fence! The yard don\'t bleed for pride.',
      'Scrap ain\'t worth dying for twice. We\'re out.',
      'Back to the burn piles! The yard keeps what it can hold.',
      'Kin inbound get hurt — pull out! Live scrappers eat tomorrow.',
      'We are out. A dead yard earns nothing.',
      'Breaking off. Scrap the pride, keep the boat.',
      'Running. Tell them the pit blinked. The pit will be back with friends.',
      'Enough holes in us. The holes in you can wait.',
      'Disengaging. Fuel is a kind of blood and we are low.',
      'Pulling away. Come loot us and you will find a grudge.',
      'Not today. The yard prefers living scrappers.',
      'We flee. The word is honest. Honesty is free.',
    ],
    reinforce: [
      'Kin inbound! The yard answers its own.',
      'More of us on the burn! The fence holds by numbers.',
      'Yardmaster sent the reserve — salvage crews with teeth.',
      'Brothers and sisters, converge! Somebody weighed our kin wrong.',
      'Kin, bring the cutters. This one is fat and rude.',
      'Yard boats, converge. Leave the sermons at the berth.',
      'Need the fast hulls. The slow ones can inherit the pile.',
      'Call the pit. One scrapper is a nuisance. Six is a market.',
      'Flank them. I will keep the loud part.',
      'Backup, and bring a magazine that still has teeth.',
      'More of us. Do not invite a bureau into this fight.',
      'Rally on my burn. There is metal at the end of it.',
    ],
    taunt: [
      'Seen better hulls in the burn pile, friend.',
      'Your guns were bought, not born. The yard melts both.',
      'Bright target, dim pilot. The yard prices both.',
      'That hull\'s worth more dead than you are flying it.',
      'Kin, your blade-work reads like a grocery list. The yard grades it anyway.',
      'Nice cuts on that hull. Shame about the pilot holding them.',
      'They plated you pretty. Pretty burns.',
      'You fly like a clerk who found a throttle.',
      'We have worse ships and better reasons.',
      'Keep spinning. The scale can wait until you stop.',
      'Your shield is a promise. We break promises for parts.',
      'Fancy guns. Have you met a yard torch.',
      'Brave from a distance. Distance is closing.',
      'Shine all you want. The pit prices shine by the kilo.',
    ],
    'patrol-greeting': [
      'Yard keeps the lights on. Wrecks welcome, Concord ain\'t.',
      'Safe passage through the fence, kin. Don\'t make us re-weigh that.',
      'Pitborn on the lane. Sell us your scrap or stay out of it.',
      'The yard\'s open. First drink\'s a story, second one\'s your manifest.',
      'Pitborn on the lane. Pass, and do not look purchasable.',
      'Yard watch. We are not hunting. Hunting is extra.',
      'Go through. Boring cargo is the safe kind.',
      'Hello from people a bureau would rather not count.',
      'Lane is open. Open does not mean owned by a clerk.',
      'Friendly enough. Friendly ends at our scrap pile.',
      'We see you. Seeing is cheaper than taking. Today.',
      'Pass, kin-or-not. Leave the pile alone.',
    ],
    distress: [
      'Yard\'s going down! Any kin listening — scrap the difference later!',
      'Hull\'s burning, fuel\'s worse. Pitborn asks the dark for a pull.',
      'Fence breached! If the Concord gets this wreck, we all lose.',
      'We\'re losing the hull. Somebody tow a Pitborn home — the yard pays.',
      'Mayday from the pit — the boat is opening; come before the price hits zero.',
      'Kin, we are lit up. Tow first, haggle second.',
      'Distress — a yard boat should not be the scrap; help us stay the scrapper.',
      'Hull split. If a uniform answers, take the tow and spit later.',
      'We are ballistic and angry about it — angry can wait, air cannot.',
      'Help. The cutters are in us now, and they are not ours.',
      'Pitborn down to a hiss. Do not let the hiss be the inventory.',
      'Mayday — save the crew; the metal can be renegotiated.',
    ],
  },
  faction_understory: {
    scan: [
      'You drift over a garden. We read what you will leave.',
      'The bloom tastes your wake. It remembers the flavor of steel.',
      'Small bright thing. The garden measures what feeds it.',
      'Your hull is warm and full. The wreck-light notices.',
      'You drift over a living dark. We have already tasted the edge of your wake.',
      'The garden notes a hull. Hulls are guests until they are mulch. Be a guest.',
      'Soft hail from the understory. We read what you carry and what you shed.',
      'A new spore of metal. Welcome, in the small way we welcome.',
      'Your passage feeds the instruments. Thank you for the crumbs of heat.',
      'We see you the way soil sees rain. Without hurry.',
      'The canopy of wrecks parts for you. For now it parts.',
      'Hello, traveler. The decay here is patient, and so are we.',
    ],
    warn: [
      'Careful passage. The roots have long patience, not none.',
      'The garden does not chase. It only keeps what falls.',
      'You bruise the bloom. It has eaten harder bruises.',
      'Move gently here. The dead built this place, and the dead are touchy.',
      'Gentle, now. That heading tears the beds. Turn before we stop being gentle.',
      'This grove is closed to thrusters. The warning is the moss you just burned.',
      'Please leave. The next request comes with spores that like hull sealant.',
      'You are standing in a harvest. Standing is the harm.',
      'Back away from the soft dark. It is not empty. It is working.',
      'The understory asks once. After once, it grows into the vents.',
      'Wrong garden. The exit is the way you entered, slower.',
      'Do not cut the lane. The lane is a root. We mind the roots.',
    ],
    'demand-cargo': [
      'The dead give freely. The living may also be persuaded.',
      'What you carry rots slower in our hold. Relinquish it.',
      'Feed the garden the heavy things. Your hull stays lighter — and intact.',
      'We ask nothing of the dead. Of you, we ask only cargo.',
      'Set the flagged crates on the drift. We will compost what should not have been sold.',
      'Open the bay. Some of what you carry is ripe, and ripe does not mean yours.',
      'The garden takes the tainted mass. You may keep the clean.',
      'Jettison, kindly. Kindly is faster than what the beds will do.',
      'Your hold is sweating something that belongs in the soil. Give it.',
      'We do not pirate. We reclaim. The difference is the result.',
      'Place the goods on the bearing. The bearing is a mouth. Do not study it.',
      'Surrender the listed growth. We will not ask the hull to join it if you do.',
    ],
    attack: [
      'The bloom defends the garden. It is what feeding looks like.',
      'You have become mulch with engines. The garden accepts.',
      'We did not fire first. We never do. The bloom fires now.',
      'Your resistance is just slower decay. The roots are patient.',
      'Then the gentleness ends. The beds defend themselves through us.',
      'We fire with regret and with accuracy. Regret is not a miss.',
      'Weapons, because you would not step out of the harvest.',
      'The understory bites. It prefers to fruit. You chose bite.',
      'Firing. The spores ride the shots. Try not to breathe the lesson.',
      'Your shields are just another rind. Rinds split.',
      'We shoot so the garden does not have to eat a whole ship.',
      'This is the sharp season. You walked into it.',
    ],
    flee: [
      'We recede into the wreck-light. The garden keeps growing.',
      'The bloom folds back. Nothing uproots the garden but time.',
      'We retreat as rot does — everywhere at once, slowly.',
      'Into the grave-fields. Your leavings will find us anyway.',
      'We withdraw. A dead keeper tends nothing.',
      'Falling back into the soft dark. Follow us and you will not come out.',
      'Breaking off. The beds can survive one rude guest.',
      'We leave this fight to ripen without us.',
      'Disengaging. We prefer damp and alive.',
      'The guns cool. The garden continues, which was the point.',
      'Running, yes. Roots do not chase. They wait.',
      'We go. What we shed will still be growing when you pass again.',
    ],
    reinforce: [
      'More tendrils rise. The bloom answers its own hunger.',
      'The wreck-light swells. What sleeps here wakes for this.',
      'The garden calls its keepers. More arrive to tend you.',
      'Bloom upon bloom. The graveyard is never under-crewed.',
      'Keepers, the bed is being trampled. Bring the quiet guns.',
      'Call the deeper canopy. One of us is only a smell of warning.',
      'More hands for the harvest that has turned into a defense.',
      'Kin of the decay, converge. Be gentle after, not during.',
      'Flank them through the drift. The drift will hide your burns.',
      'The understory asks for more mouths and more triggers.',
      'Come. A single gardener cannot both plead and fire.',
      'Rally under the wreck-canopy. There is a hull that will not listen.',
    ],
    taunt: [
      'You are bright and brief. The dark is patient and fed.',
      'Everything you carry was once ours. It returns eventually.',
      'Strike the bloom and it flowers elsewhere. Gardens do not die in pieces.',
      'We have eaten navies. You are barely a mouthful.',
      'You dodge like something that has never been compost.',
      'All that shine, and the beds will have it anyway.',
      'Your turn was a startle. Startles are seasoning.',
      'Keep weaving. The spores are patient and you are not.',
      'Shields flicker. Flicker is the first softness.',
      'Such a bright burn in a place that eats light.',
      'Brave little rind.',
      'Dance. The soil is already keeping time.',
    ],
    'patrol-greeting': [
      'The garden admits all travelers. Especially the tired.',
      'Rest easy. The wreck-light warms those who mean no cutting.',
      'Tender\'s greeting. The garden asks what you will become.',
      'Pass through the bloom gently. It keeps what it catches.',
      'Pass softly. The garden is busy and you are not the crop today.',
      'Understory watch. We wave with the lights. Please wave by leaving clean.',
      'The lane is a path between beds. Stay on the path.',
      'Hello. We mean it in the way moss means it.',
      'Go on. What you shed in kindness we can use.',
      'A small greeting from the keepers. Small is the respectful size.',
      'Transit is welcome. Theft of the quiet is not. You are still welcome.',
      'Cross between the beds. Do not become one.',
    ],
    distress: [
      'The bloom is wounded. Tenders ask the dark for hands.',
      'We rot faster than the garden feeds. Assistance, while we still flower.',
      'The wreck-light dims. Even reapers fear the clearing.',
      'Our hold is cracking. The garden remembers who helped it live.',
      'Mayday, spoken gently because the hull is not. Please come.',
      'The keeper boat is splitting — the garden cannot tow, you can.',
      'Distress from the understory. We are becoming the compost too soon.',
      'Help. Our lamps are fruiting and the air is leaving.',
      'We are holed among our own beds. Pull us out before the beds agree.',
      'A soft ship calling hard for aid. The softness was never armor.',
      'Mayday. If you save the keepers, the lane stays kind.',
      'We drift and we thin. Find the green light and the leak beside it.',
    ],
  },
  faction_verge_layers: {
    scan: [
      'Query: is this vessel gate-true? Your wake is being read.',
      'The prism observes. Transit logged in the standing ledger.',
      'Assessment: your mass disturbs the lattice within tolerance.',
      'The gate remembers every crossing. Yours is being inscribed.',
      'Query: is this hull gate-true, or only bright.',
      'Your wake is being read. Reading is the oldest courtesy we have.',
      'Interrogative: who authorized this transit across a sleeping gate.',
      'We have seen your shape in other centuries. Confirm you are the same mistake.',
      'The layer notes a vessel. Notation is not welcome. Notation is fact.',
      'Answer, or be filed as an echo that refused to be a voice.',
      'Query: do you know which door you are crossing.',
      'Observation is complete enough to ask the next question. The next question is you.',
    ],
    warn: [
      'Assessment pending: your transit disturbs the lattice.',
      'The lattice reads instability in your wake. Compose it.',
      'You pass close to a closure wound. The lattice asks your intent.',
      'Transit irregularity detected. The prism brightens its question.',
      'Query: why do you continue into a closed layer.',
      'Turn. The patience here is geological and nearly spent.',
      'This approach is a question you are answering badly. Reverse it.',
      'Warning, in the old sense: a mark before a consequence.',
      'Do you intend the breach, or is the helm merely ignorant. Either way, leave.',
      'The gate is not a lane. Asking you to stop is the gentle translation.',
      'Correct your vector. Correction is the only answer we are accepting.',
      'Query: will you depart while departure is still a choice.',
    ],
    'demand-cargo': [
      'The lattice requires an accounting of what you carry.',
      'Your hold is un-audited mass. Present it for inscription.',
      'Closure audit: surrender the undocumented cargo to the lattice.',
      'What transits is owed an entry. Render the cargo for the record.',
      'Query: which of these crates is the one the layer was promised.',
      'Open the hold. We will ask each item who it belongs to.',
      'The flagged mass crosses. You do not have to. Choose.',
      'Jettison. Consider it an answer delivered without grammar.',
      'Your cargo has been speaking to the gate. We would like it closer.',
      'Surrender the listed relics. Relics is our word. Theft is yours.',
      'The bay, please. Please is ritual. The request is not optional.',
      'Hand over what the old inventory names. The inventory does not blush.',
    ],
    attack: [
      'Closure response: the lattice unmakes what unmakes it.',
      'You chose to be a closure event. The lattice complies.',
      'We do not destroy. We revoke. Your transit ends here.',
      'Gate-shutter logic applies: what threatens the passage is removed.',
      'Then the question ends. The answer is fire.',
      'Weapons, because silence was offered and you filled it with a heading.',
      'We shoot across the layer. The layer has wanted this clarified.',
      'Query withdrawn. Ordnance submitted instead.',
      'Your refusal has been recorded in the only medium you seem to read.',
      'Firing. Ancient patience is not infinite. Today you found the edge.',
      'The guns ask the last question. It is not multiple choice.',
      'Engage. Let the wreck be a complete sentence.',
    ],
    flee: [
      'The prism recedes. The lattice does not pursue — it waits.',
      'We withdraw from the crossing. The gate still stands.',
      'The lattice dims this facet. Others watch other gates.',
      'Retreat is a routing fact. The lattice is a standing one.',
      'We withdraw. A dead auditor finishes no inquiry.',
      'Breaking off. The gate will still be here when we are wiser.',
      'Query suspended. Suspension is survival.',
      'We leave this layer of the fight. The other layers remember.',
      'Disengaging. Pride is a young fuel.',
      'Retreat. Follow us through the gate and you will meet a better question.',
      'The engagement is paused. Paused is the word. Running is the heading.',
      'We go. Unfinished questions are a kind of wealth.',
    ],
    reinforce: [
      'The lattice brightens. Additional prisms respond.',
      'Gate-audit quorum reached. More facets turn this way.',
      'The crossing is reinforced. The lattice always outnumbers.',
      'More of us cohere. The gate does not stand alone.',
      'Other auditors, attend. This hull will not answer one voice.',
      'Query to the layers: send guns with your questions.',
      'Converge. The gate prefers a chorus of witnesses.',
      'Reinforce the inquiry. Bring the bright instruments and the magazines.',
      'Flank them. I will keep asking so they underestimate the rest.',
      'More of the verge. One layer is a riddle. Several are a wall.',
      'Call the deep watch. The patient ships. The armed ones.',
      'Arrive. The question has become a defense of the door.',
    ],
    taunt: [
      'You are a brief signal. The lattice is a standing question.',
      'Brief light, loud wake. The lattice has closed louder.',
      'Your defiance is a minor vibration. It damps itself.',
      'The gates stood before your star warmed. You are weather.',
      'Query: is that dodge your final thesis.',
      'You fly as if gates were rumors told by pilots.',
      'That turn will not survive a second reading.',
      'Continue. The layer collects poor answers.',
      'Your shield stutters like a lie told too quickly.',
      'Brave, and so recently made.',
      'We have older wrecks with better questions than your heading.',
      'Dodge again. The door is not impressed.',
    ],
    'patrol-greeting': [
      'The gates hold. Your transit is tolerated — answer honestly.',
      'Prism-watch acknowledges your passage. Cross clean.',
      'The lattice admits you. It admits everyone it watches.',
      'Transit approved for now. The audit never fully closes.',
      'The layer is open to quiet transits. Be a quiet transit.',
      'Query, softly: are you only passing. Then pass.',
      'Verge watch. We greet what does not touch the gate.',
      'Go. The ancient patience is spending itself on someone noisier.',
      'Hello, in the smallest tense. Keep the rest elsewhere.',
      'Your filing matches a traveler. Travelers may cross.',
      'Patrol of the door. The door is not hungry today. Do not feed it.',
      'Cross. Ask nothing of the gate and it will ask little of you.',
    ],
    distress: [
      'The lattice frays at this facet. Aid requested of any true crossing.',
      'A prism dims. The gate-keepers ask passage of mercy.',
      'Structural clarity failing. The lattice petitions the living.',
      'We hold the crossing even broken. Assistance preserves the gate.',
      'Query, urgent: will any hull answer a failing auditor.',
      'Mayday across the layer. Our gate-light is a leak.',
      'The question of our survival is now yours. Please answer with a tow.',
      'Distress — ancient ships die in ordinary ways, and this is one.',
      'We are holed between doors. Come through the nearer one.',
      'Help. The patience has run out of air.',
      'Verge boat dark. The inquiry continues only if the crew does.',
      'Mayday. Save the auditors and the gate stays a door.',
    ],
  },
  faction_helix: {
    scan: [
      'Lawful interdiction. Helix variance: read the invoice first.',
      'Helix variance. Your registry is already written on the invoice.',
      'Helix variance. State the hold before the fine writes itself.',
      'Helix variance. Unmasked cutter, and your heading is already filed.',
      'Helix variance: second reading. Your silhouette matches the invoice, not the alibi.',
      'Helix variance: transponder accepted. The cargo line is still blank and still billable.',
      'Helix variance: you are on the lawful plot. Lawful is a price list.',
      'Helix variance: scan complete. A fine is not yet written. The pen is uncapped.',
      'Helix variance: registry ping confirmed. Confirmations are how debts begin.',
      'Helix variance: hull logged under the open tariff. The tariff is patient.',
      'Helix variance: we see the wake. Wakes are evidence with a fee schedule.',
      'Helix variance: identification sufficient. Sufficiency is not innocence.',
    ],
    warn: [
      'Under orders. Helix variance: correct course or the fine posts.',
      'Helix variance. This lane is tariffed. Hold for the invoice.',
      'Helix variance. Your heading is off the posted lane. Reduce speed.',
      'Helix variance. The Directorate does not warn twice.',
      'Helix variance: reduce speed. The corridor writes its own surcharge.',
      'Helix variance: you are inside a posted closure. Closures invoice the stubborn.',
      'Helix variance: turn to the published lane or the next line is a penalty.',
      'Helix variance: clearance absent. Absence is the expensive state.',
      'Helix variance: your vector crosses a sealed approach. Sealed means billed.',
      'Helix variance: this warning is the cheap copy. The guns are the deluxe edition.',
      'Helix variance: speed remains above the posted limit. The meter enjoys you.',
      'Helix variance: present a code or be priced as a hull that declined to.',
    ],
    'demand-cargo': [
      'Helix variance. The invoice and the fine are written in the same hand.',
      'Helix variance. Jettison the flagged cargo. The invoice already names it.',
      'Helix variance. Seizure is posted. Cut thrust and open the hold.',
      'Read the invoice first. Helix variance has already reassigned the goods.',
      'Helix variance: the seizure names the hold. Open it before we name the crew.',
      'Helix variance: jettison the flagged crates. The rest can be itemized later.',
      'Helix variance: boarding is authorized and already on the clock.',
      'Helix variance: those goods were tagged. Tags mature into fines. Hand them over.',
      'Helix variance: the Directorate wants the cargo. Your narrative is not a line item.',
      'Helix variance: seal the magazines. Inspectors bill by the minute you delay.',
      'Helix variance: listed contraband is forfeit. Forfeit is the polite word.',
      'Helix variance: compliance is the discount. The boarding party is retail.',
    ],
    attack: [
      'Lawful interdiction. Helix variance: the warning period has expired.',
      'Under orders. Helix variance: weapons are the fine you refused.',
      'Helix variance. The invoice is closed and the hull is the collateral.',
      'Helix variance. Directorate fire, and this engagement is already filed.',
      'Helix variance: ordnance released under the open penalty. Stay for the receipt.',
      'Helix variance: you declined the invoice. The invoice has changed departments.',
      'Helix variance: weapons free. A use-of-force surcharge is being typed.',
      'Helix variance: non-compliance upgraded to a target number.',
      'Helix variance: the Directorate is done asking the transponder.',
      'Helix variance: firing. Every shot is a line on a statement you will hate.',
      'Helix variance: guns hot. Mercy was a waived fee. It expired.',
      'Helix variance: engage. The wreck will be assessed at salvage rates.',
    ],
    flee: [
      'Helix variance. The cutter breaks off and the invoice does not.',
      'Helix variance. We withdraw, and the fine stays on your registry.',
      'Helix variance. Engagement suspended. Collection continues by paper.',
      'Helix variance. Drive clear. The file on your hull stays open.',
      'Helix variance: withdrawing. A dead clerk collects no tariff.',
      'Helix variance: breaking off. The invoice remains. The hull prefers not to.',
      'Helix variance: disengaging. Heroism is an unapproved expense.',
      'Helix variance: we are leaving. Pursuit can be rebilled to a cheaper boat.',
      'Helix variance: retreat authorized by the loss-limiting schedule.',
      'Helix variance: running. File it as a tactical credit if the form requires joy.',
      'Helix variance: combat aborted. Abort fees are lower than funerals.',
      'Helix variance: we go. The fine will find you with better stationery.',
    ],
    reinforce: [
      'Helix variance. A second cutter is on the invoice. Hold your vector.',
      'Helix variance. The file asked for more hulls, and they are inbound.',
      'Helix variance. Reinforcement is posted. This is not a negotiation.',
      'Helix variance. Another Directorate hull has your name. Under orders.',
      'Helix variance: additional cutters requested. The request is a billable call.',
      'Helix variance: Directorate boats, converge. The tariff needs more guns.',
      'Helix variance: reinforce. Late arrival is its own penalty. Do not earn it.',
      'Helix variance: flank them. I will keep the file open and the target busy.',
      'Helix variance: more lawful hulls. One cutter is a suggestion with a stamp.',
      'Helix variance: backup, and bring magazines that reconcile.',
      'Helix variance: the pack is authorized. Authorization means come now.',
      'Helix variance: attend this bearing. Attendance is armed and itemized.',
    ],
    taunt: [
      'Helix variance. You are arguing with a document, and the document is winning.',
      'Helix variance. Your thrust does not amend the invoice.',
      'Helix variance. We have your registry, your cargo, and your time.',
      'Read the invoice first. Helix variance says you are late for that.',
      'Helix variance: that turn is not a recognized deduction.',
      'Helix variance: you fly like an unpaid balance.',
      'Helix variance: shields flicker. Flicker is a pending charge.',
      'Helix variance: keep weaving. We bill by the minute, not the poetry.',
      'Helix variance: brave. The bravery will be priced after the wreck.',
      'Helix variance: your heading is creative accounting.',
      'Helix variance: dodge again. The statement enjoys a long narrative.',
      'Helix variance: pretty burn. The burn is not a credit.',
    ],
    'patrol-greeting': [
      'Helix variance. Directorate patrol. Your transit is tolerated and itemized.',
      'Helix variance. Lawful passage. Keep the hold matched to the filing.',
      'Helix variance. Channel clear. Cross on the posted heading.',
      'Under orders. Helix variance lets a clean registry through. Stay clean.',
      'Helix variance: lawful passage. Keep the hold matched to the filing you sent.',
      'Helix variance: patrol. Your transit is tolerated and already itemized as a zero.',
      'Helix variance: channel clear. Cross on the posted heading and stay boring.',
      'Helix variance: greeting. Greetings are free. Deviations are not.',
      'Helix variance: you may pass. Passing is the cheapest product we sell.',
      'Helix variance: Directorate watch. Be the hull the form expected.',
      'Helix variance: lane open. Open means priced at zero unless you invent a fee.',
      'Helix variance: noted and released. Do not become a line item.',
    ],
    distress: [
      'Helix variance: cutter disabled, and the invoice still wants an answer.',
      'Helix variance: hull failing, lawful aid requested before the file closes.',
      'Helix variance: adrift with an open seizure, and aid is billable.',
      'Helix variance: cutter dark, and the Directorate asks any lawful hull to answer.',
      'Helix variance: cutter disabled. The invoice still wants an answer, and so does the crew.',
      'Helix variance: mayday. Aid is billable and urgently requested.',
      'Helix variance: hull failing. Lawful rescue will be receipted, not forgotten.',
      'Helix variance: we are adrift with an open file and a closed engine.',
      'Helix variance: distress. Send a tow before the salvage rate applies to us.',
      'Helix variance: batteries dark. Any lawful hull may answer this line.',
      'Helix variance: leaking air. Address the air before the ledger.',
      'Helix variance: emergency. Help is a line item we are willing to pay.',
    ],
  },
};

for (const pack of Object.values(BARKS)) {
  for (const cell of Object.values(pack)) Object.freeze(cell);
  Object.freeze(pack);
}
Object.freeze(BARKS);

/**
 * Pick a deterministic index in [0, len) from a seeded rng OR a numeric index.
 * @param {function|number|undefined} rng  mulberry32-style fn returning [0,1), or an integer index.
 * @param {number} len  array length (> 0).
 */
function pickIndex(rng, len) {
  if (len <= 1) return 0;
  if (typeof rng === 'number' && Number.isFinite(rng)) {
    // Numeric index: wrap into range (handles negatives).
    return ((Math.floor(rng) % len) + len) % len;
  }
  if (typeof rng === 'function') {
    const v = rng();
    const f = (typeof v === 'number' && Number.isFinite(v)) ? v : 0;
    // Clamp to [0,1) then scale.
    const clamped = f < 0 ? 0 : (f >= 1 ? 0.9999999 : f);
    return Math.floor(clamped * len);
  }
  // No rng provided — deterministic first line.
  return 0;
}

/**
 * Deterministically select one radio bark line for a faction + situation.
 *
 * @param {string} factionId   one of BARK_FACTIONS (unknown ids fall back to faction_free).
 * @param {string} situation   one of BARK_SITUATIONS or BARK_EVENT_SITUATIONS (unknown falls back to 'scan').
 * @param {function|number} [rng]  seeded rng fn (returns [0,1)) or a numeric index. Deterministic.
 * @returns {string}  a non-empty radio line. Always returns a string (never null/undefined).
 */
export function barkFor(factionId, situation, rng) {
  // hasOwn: 'toString'/'constructor' would otherwise adopt an Object.prototype member as a pack.
  const faction = (factionId && Object.hasOwn(BARKS, factionId)) ? BARKS[factionId] : BARKS.faction_free;
  let lines = faction[situation];
  if (!Array.isArray(lines) || lines.length === 0) {
    // Situation not covered for this faction — fall back to 'scan', then to any populated situation.
    lines = faction.scan;
    if (!Array.isArray(lines) || lines.length === 0) {
      for (const key of BARK_SITUATIONS) {
        if (Array.isArray(faction[key]) && faction[key].length) { lines = faction[key]; break; }
      }
    }
  }
  if (!Array.isArray(lines) || lines.length === 0) return '...'; // ultimate guard
  const idx = pickIndex(rng, lines.length);
  const line = lines[idx];
  return (typeof line === 'string' && line.length) ? line : '...';
}

// ── PQ-142.01 — recognition by hull ───────────────────────────────────────────────────────────
//
// `design/VISION.md` Part II: the ship accumulates "a reputation by hull — until it is my fucking
// ship". These lines are the moment somebody says the NAME of the ship instead of "unidentified
// vessel", after that hull was seen doing something. They are deliberately NOT a BARK_SITUATION:
// that set is the contract every faction must cover for ordinary contact, and recognition is an
// event, not a contact state.
//
// Tokens: {ship} the hull's name, {class} its class word. Both always resolve.
export const HULL_RECOGNITION = Object.freeze({
  faction_scn: Object.freeze([
    'Registry match: {ship}. The incident file grew again. Ref 44-C.',
    'That is the {ship}. Log the sighting before the shooting stops.',
    'Concord advisory: {ship} is on scene. Adjust your paperwork accordingly.',
    '{ship}, {class} hull. We know the silhouette. We are filing it anyway.',
  ]),
  faction_mts: Object.freeze([
    'That is the {ship}. Her wake costs money. Someone always pays it.',
    'Meridian floor: the {ship} just moved the price of standing here.',
    '{ship} on the board. Adjust the spread, she does not negotiate.',
    'Recognise the {class}? That is the {ship}. Invoice follows the wreckage.',
  ]),
  faction_dmc: Object.freeze([
    "That is the {ship}. I've hauled past her twice. Twice was enough.",
    'Drift crews know the {ship}. Nobody wants the shift she works.',
    '{ship} again. Long day just got longer.',
    "It's the {ship}. Shut the intercom and hold the lane.",
  ]),
  faction_reach: Object.freeze([
    'That is the {ship}! I told you the hull was real!',
    "The {ship}. Somebody's cousin died over this {class}.",
    "{ship} is here. Say her name so they know we're not scared.",
    'Reach knows the {ship}. Reach has a price for the {ship}.',
  ]),
  faction_quiet: Object.freeze([
    '{ship}.',
    'The {ship}. Hold.',
    'That hull is the {ship}. Say nothing else.',
    'Recognised: {ship}. Channel closed.',
  ]),
  faction_choir: Object.freeze([
    'The {ship} is written. The Pattern remembers the {class}.',
    'Behold: {ship}, marked and returning. The mark is the message.',
    '{ship} carries her scars where the Pattern can read them.',
    'The {ship} has been counted. Ascension notices the counted.',
  ]),
  faction_free: Object.freeze([
    "That's the {ship}. Everybody out here has heard that name.",
    '{ship}. Word travels faster than a {class} does.',
    "It's the {ship}. Leave her the lane, she's earned it.",
    'Frontier channel: the {ship} is on the board. Mind your distance.',
  ]),
  faction_vael: Object.freeze([
    'Clause four: the vessel {ship} is a party of record.',
    'Identification affirmed — {ship}, {class} form. Terms are amended.',
    'The {ship} appears. Prior obligations resume without notice.',
    '{ship}. Your history is admissible.',
  ]),
  faction_archive: Object.freeze([
    '{ship}. The entry exists. The index did not write itself.',
    'That is the {ship}. Your {class} has a chapter already.',
    'Shelf note: the {ship} returns. The record grows by a page.',
    '{ship}, {class} class. The reading room recognizes its characters.',
  ]),
  faction_fulfillment: Object.freeze([
    'Vessel identified as {ship}. Priority re-sequence initiated.',
    'The {ship}. Your route history has been loaded.',
    'Manifest match: {ship}, {class}. Deviation tolerance reassessed.',
    '{ship} on the route. Its incident file precedes it.',
  ]),
  faction_pitborn: Object.freeze([
    'That\'s the {ship}! The yard talks about that {class}, kin.',
    '{ship} on the lane. The fence remembers what it towed in.',
    'Yard eyes know the {ship}. Stories like that hull don\'t stay quiet.',
    'The {ship}. Kin or quarry — the yard weighed you long ago.',
  ]),
  faction_understory: Object.freeze([
    'The {ship} flowers again. The garden remembers its scent.',
    'That hull is the {ship}. The wreck-light kept its shape.',
    '{ship}, a {class} the roots have tasted before.',
    'The garden reads the {ship}\'s wake. It has read it before.',
  ]),
  faction_verge_layers: Object.freeze([
    'The lattice recognizes {ship}. Prior crossings are recalled.',
    '{ship} transits again. The gate keeps every inscription.',
    'Assessment: the {ship}, a {class} of record. Its file is ancient.',
    '{ship}. The lattice does not forget a signature.',
  ]),
  faction_helix: Object.freeze([
    'Helix registry match: {ship}, and the invoice already knows this {class}.',
    '{ship} on the Helix board, with prior fines riding the hull.',
    'That is the {ship}, a {class} with an open Helix file.',
    '{ship}, and Helix does not need a second look.',
  ]),
});

/**
 * Deterministically select one hull-recognition line and fill its tokens.
 *
 * @param {string} factionId  one of BARK_FACTIONS (unknown ids fall back to faction_free).
 * @param {function|number} [rng]  seeded rng fn or a numeric index. Deterministic.
 * @param {{ship?: string, class?: string}} [tokens]
 * @returns {string} a non-empty line with every token resolved.
 */
export function hullRecognitionBarkFor(factionId, rng, tokens = {}) {
  const lines = (factionId && Object.hasOwn(HULL_RECOGNITION, factionId) && HULL_RECOGNITION[factionId])
    || HULL_RECOGNITION.faction_free;
  const line = lines[pickIndex(rng, lines.length)];
  const ship = typeof tokens.ship === 'string' && tokens.ship.trim() ? tokens.ship.trim() : 'that hull';
  const shipClass = typeof tokens.class === 'string' && tokens.class.trim()
    ? tokens.class.trim() : 'hull';
  return String(line).replace(/\{ship\}/g, ship).replace(/\{class\}/g, shipClass);
}

// ── Vent press — the crew across from you reads your guns going cold ──────────────────────────
//
// The pilot's forced heat vent locks every mount for its window. These are the lines the nearest
// engaged crew calls when it sees the vent and pushes in (src/ai/ventPress.js). Same contract as
// hull recognition — an event line, not a BARK_SITUATION, so the WAV index and the cell floor
// are untouched. Every line names the vent itself; none claims a kill or a hit that did not land.
export const VENT_PRESS_BARKS = Object.freeze({
  faction_scn: Object.freeze([
    'Thermal lockout observed on the subject. Close the interval while the form is open.',
    'Subject weapons venting. Ref 44-C authorizes the closing approach.',
    'Their guns are cooling. Advance and file the result.',
  ]),
  faction_mts: Object.freeze([
    'Their guns are cooling. Nothing is cheaper than now. Move in.',
    'Overheated. Collect while the price is low.',
    'Venting heat is a discount. Close the distance.',
  ]),
  faction_dmc: Object.freeze([
    'Their guns cooked off. Go, while they cool.',
    'Heat lockout on them. Push in before it clears.',
    'They ran it too hot. Close it up, quick.',
  ]),
  faction_reach: Object.freeze([
    'Guns are cooked! Push, push!',
    'They overheated! Get in close and take it!',
    'Venting! Now, before they cool!',
  ]),
  faction_quiet: Object.freeze([
    'Vent. Close.',
    'Their guns are down. Move.',
    'Heat lock. Now.',
  ]),
  faction_choir: Object.freeze([
    'Their fire gutters. Advance while the flame is out.',
    'The vessel breathes out its heat. Close upon it.',
    'Their guns fall silent. The Choir does not.',
  ]),
  faction_free: Object.freeze([
    'Their guns are venting. Close in, quick.',
    'They ran too hot. Move up while they cool.',
    'Guns down on that hull. Push now.',
  ]),
  faction_vael: Object.freeze([
    'Clause 4: the counterparty’s arms are vented. Approach is permitted.',
    'Thermal default observed. The interval is ours to occupy.',
    'Their instruments cool. We advance under the term.',
  ]),
  faction_archive: Object.freeze([
    'Their guns have gone quiet. Close and record.',
    'Thermal gap noted. Advance before it is amended.',
    'Weapons venting. The record favours the near.',
  ]),
  faction_fulfillment: Object.freeze([
    'Target weapons offline for cooling. Expedite approach.',
    'Thermal hold detected on target. Rerouting to close range.',
    'Venting window open. Delivery accelerated.',
  ]),
  faction_pitborn: Object.freeze([
    'Their guns are cooked! Yard rules, go get it!',
    'Venting heat, the fool! Close and strip!',
    'Hot guns are no guns! In we go!',
  ]),
  faction_understory: Object.freeze([
    'The prey has spent its heat. Close the petals.',
    'Its guns cool like a dying sun. Feed now.',
    'Venting. The garden moves in.',
  ]),
  faction_verge_layers: Object.freeze([
    'Thermal null on the subject. The lattice closes.',
    'Its fire is vented. Unmaking proceeds at close range.',
    'Heat discharge observed. Contract the interval.',
  ]),
  faction_helix: Object.freeze([
    'Helix variance: the subject’s guns are venting. Close the interval.',
    'Helix variance: thermal lockout on the target. Lawful approach.',
    'Helix variance: weapons cold. Advance before the window closes.',
  ]),
});

/** One vent-press line for a faction (unknown ids speak the Frontier's plain register). */
export function ventPressBarkFor(factionId, rng) {
  const lines = (factionId && Object.hasOwn(VENT_PRESS_BARKS, factionId) && VENT_PRESS_BARKS[factionId])
    || VENT_PRESS_BARKS.faction_free;
  return String(lines[pickIndex(rng, lines.length)]);
}

// ── Living-world history recognition ──────────────────────────────────────────────────────────
//
// Where HULL_RECOGNITION names the hull, HISTORY_RECOGNITION names what the hull DID: the count of
// a faction's hulls the player broke, and the named captains who remember them (hunting, fearful,
// or grateful). Same contract as hull recognition — not a BARK_SITUATION, an event line. The
// selector only ever picks a family whose fact actually exists (a named captain, or a nonzero kill
// count), so a history line always references real history.

export const HISTORY_RECOGNITION = Object.freeze({
  faction_scn: Object.freeze({
    kills: Object.freeze([
      'Registry cross-reference: {kills} Concord hulls lost to {ship}. Your file is thick.',
      '{ship}. {kills} open incident files. Ref 44-C notes repeat offenders.',
      '{ship} tally check: {kills} Concord hulls struck from the register. The register remembers.',
    ]),
    hunts: Object.freeze([
      '{captain} filed a standing grievance against {ship}. It is approved.',
      'Advisory: {captain} holds priority claim on {ship}. Do not interfere with the recovery.',
    ]),
    fears: Object.freeze([
      '{captain} requests armed escort whenever {ship} is on the board. Request granted.',
      '{ship} sighted. {captain}\'s wing declines engagement. Noted, not judged.',
    ]),
    offers_work: Object.freeze([
      '{captain} holds a work order with {ship}\'s name on it. Lucky hull.',
      '{captain} vouches for {ship}. The vouch is on file.',
    ]),
  }),
  faction_mts: Object.freeze({
    kills: Object.freeze([
      '{kills} of our hulls, {ship}. Someone has been paying your premiums.',
      '{ship} — {kills} write-offs this quarter. The board knows your name.',
      'The ledger on {ship}: {kills} Meridian hulls depreciated to scrap. Fully itemized.',
    ]),
    hunts: Object.freeze([
      '{captain} bought your debt, {ship}. Collections is on the lane.',
      '{captain} holds the note on {ship}. The rate just went up.',
    ]),
    fears: Object.freeze([
      '{captain} passed on your contract, {ship}. First smart money all cycle.',
      'The floor dropped {captain}\'s position on {ship}. Even collectors have limits.',
    ]),
    offers_work: Object.freeze([
      '{captain} fronted you credit, {ship}. Good for the margin. Keep flying.',
      '{captain} underwrote {ship}. That is a reputation with a number on it.',
    ]),
  }),
  faction_dmc: Object.freeze({
    kills: Object.freeze([
      '{kills} rigs. That is {kills} shift whistles that went quiet. We know, {ship}.',
      '{ship}. {kills} of our hulls on the scrap list this cycle. Long war.',
      '{kills} crews off the tally board because of {ship}. Senna reads the names either way.',
    ]),
    hunts: Object.freeze([
      '{captain} keeps a wrench with {ship}\'s name scratched in it.',
      '{captain} radioed the belts: {ship} owes blood on the ledger.',
    ]),
    fears: Object.freeze([
      '{captain} pulled their crew off the lane when {ship} showed. Smart, that.',
      'Nobody blames {captain} for running. {ship} earned that fear.',
    ]),
    offers_work: Object.freeze([
      '{captain} says {ship} pulls weight for the Collective. The yard remembers that.',
      '{captain} put in a word for {ship} at the yard. Words like that hold.',
    ]),
  }),
  faction_reach: Object.freeze({
    kills: Object.freeze([
      '{ship}. {kills} hulls on their weigh-slip. The Reach counts, friend.',
      '{kills} of ours, by {ship}\'s guns. That is a debt with mass.',
      '{ship} ran the count to {kills}. Weigh-slips like that get framed, not filed.',
    ]),
    hunts: Object.freeze([
      '{captain} opened the weigh-slip on {ship}. The number keeps climbing.',
      '{captain} called the pack. {ship}\'s tonnage is the prize.',
    ]),
    fears: Object.freeze([
      '{captain}\'s crew won\'t weigh against {ship}. Look at the slip — can\'t blame them.',
      '{ship} is on the board and {captain} just remembered urgent business elsewhere.',
    ]),
    offers_work: Object.freeze([
      '{captain} vouches {ship} pays fair. Rare words in the Reach.',
      '{captain} pulled {ship}\'s wake out of the red. The crew noticed.',
    ]),
  }),
  faction_quiet: Object.freeze({
    kills: Object.freeze([
      '{kills}. Counted. {ship}.',
      '{ship}. {kills} of ours. The number holds.',
      '{kills} silent hulls. {ship} knows which number it is.',
    ]),
    hunts: Object.freeze([
      '{captain} speaks your name, {ship}. Once.',
      '{captain} keeps the count. {ship} is in it.',
    ]),
    fears: Object.freeze([
      '{captain} saw {ship}. {captain} left.',
      '{ship}. {captain} says nothing. That is the answer.',
    ]),
    offers_work: Object.freeze([
      '{captain} owes {ship}. Debts are quiet but paid.',
      '{captain} holds work with {ship}\'s name on it.',
    ]),
  }),
  faction_choir: Object.freeze({
    kills: Object.freeze([
      '{kills} voices, {ship}, silenced into the Pattern. It remembers.',
      '{ship} carries {kills} of our names. Heavy cargo.',
      'The count is {kills}, {ship}. Each one is a verse the choir still holds open.',
    ]),
    hunts: Object.freeze([
      '{captain} notates {ship}\'s correction. The interval approaches.',
      '{captain} sings the verse that ends with {ship}.',
    ]),
    fears: Object.freeze([
      '{captain} deferred the chorus when {ship} neared. Deferred, never denied.',
      '{ship} is counted and {captain} withdrew. The Pattern is patient.',
    ]),
    offers_work: Object.freeze([
      '{captain} names {ship} friendly to the chorus. Rare grace.',
      '{captain} walks with {ship}. The Pattern notes the kindness.',
    ]),
  }),
  faction_free: Object.freeze({
    kills: Object.freeze([
      '{ship}. Folks say {kills} hulls went down to your guns. We keep count out here too.',
      '{kills} of ours, {ship}. Neighbors remember.',
      '{ship} — {kills} gone by your hand. The drift don\'t forgive, but it respects a count.',
    ]),
    hunts: Object.freeze([
      '{captain} is asking after {ship}. Nothing good comes of that ask.',
      '{captain} took the {ship} contract personal. Watch the lane.',
    ]),
    fears: Object.freeze([
      '{captain} wants no part of {ship}. First wise call all week.',
      '{captain} saw {ship} and turned. Can\'t say I\'d blame them.',
    ]),
    offers_work: Object.freeze([
      '{captain} speaks well of {ship}. Says the hull pays its debts.',
      '{captain} owes {ship} one. Out here that means something.',
    ]),
  }),
  faction_vael: Object.freeze({
    kills: Object.freeze([
      'Clause {kills}: {ship} stands in breach. The ledger accumulates.',
      '{ship}. {kills} entries under breach-of-accord. The terms remember.',
      'Breach count {kills}, {ship}. The accord does not round down.',
    ]),
    hunts: Object.freeze([
      '{captain} holds an open term against {ship}. It matures soon.',
      'The accord assigns {captain} to {ship}. Enforcement follows.',
    ]),
    fears: Object.freeze([
      '{captain} declined the {ship} term. Disposition deferred.',
      '{captain}\'s consensus withdrew from {ship}. The ledger notes hesitation.',
    ]),
    offers_work: Object.freeze([
      '{captain} extends {ship} provisional credit. Rare terms.',
      '{captain} names {ship} a party of record in good standing.',
    ]),
  }),
  faction_archive: Object.freeze({
    kills: Object.freeze([
      '{ship}: {kills} readers\' hulls unwritten. The index keeps the count in red.',
      '{kills} folios closed by {ship}. The reading room does not forgive a burned page.',
    ]),
    hunts: Object.freeze([
      '{captain} petitioned the abbot for {ship}\'s chapter. Granted.',
      '{captain} reads the hunt aloud at every crossing. {ship} is the text.',
    ]),
    fears: Object.freeze([
      '{captain} refused the shelf where {ship} hunts. Noted without judgment.',
      '{captain} closes their folio when {ship} is sighted. The stacks understand.',
    ]),
    offers_work: Object.freeze([
      '{captain} vouched {ship}\'s name into the catalogue. The loan stands.',
      '{captain} reads {ship} kindly. The index trusts a reader\'s memory.',
    ]),
  }),
  faction_fulfillment: Object.freeze({
    kills: Object.freeze([
      '{ship}: {kills} hull losses on the route ledger. Your routing is flagged.',
      'Incident tally: {kills} Fulfillment hulls, attributed {ship}. Variance logged.',
    ]),
    hunts: Object.freeze([
      '{captain} re-sequenced to {ship}\'s route. The schedule is deliberate.',
      '{captain} holds {ship}\'s incident file. Recovery is on the manifest.',
    ]),
    fears: Object.freeze([
      '{captain} deviated on sighting {ship}. The route granted it.',
      '{captain} queued behind other waypoints when {ship} transits.',
    ]),
    offers_work: Object.freeze([
      '{captain} rated {ship} route-friendly. The score is filed.',
      '{captain} shares a waypoint ledger with {ship}. Standing: good.',
    ]),
  }),
  faction_pitborn: Object.freeze({
    kills: Object.freeze([
      '{ship}. {kills} of our kin scrapped by your guns. The fence don\'t forget.',
      '{kills} Pitborn hulls to your name, {ship}. The yard tallies in blood.',
    ]),
    hunts: Object.freeze([
      '{captain} sharpened a tow-hook for {ship}. The yard knows why.',
      '{captain} priced {ship}\'s hull already. Kin pays up when asked.',
    ]),
    fears: Object.freeze([
      '{captain} sold their salvage rights rather than meet {ship}. Smart yard trade.',
      '{captain} saw the {ship} burn-scar and turned for the fence.',
    ]),
    offers_work: Object.freeze([
      '{captain} says {ship} trades square with the yard. That\'s rare gold.',
      '{captain} owes {ship} a tow. The fence settles its kin-debts.',
    ]),
  }),
  faction_understory: Object.freeze({
    kills: Object.freeze([
      '{ship}: {kills} blooms cut down. The garden composts grievances too.',
      '{kills} tenders lost to {ship}. The wreck-light remembers the shape.',
    ]),
    hunts: Object.freeze([
      '{captain} tends the root that grows toward {ship}. Slow, patient, fed.',
      '{captain} marked {ship}\'s scent in the bloom. The garden follows.',
    ]),
    fears: Object.freeze([
      '{captain} wilted at {ship}\'s wake. The garden permits retreat.',
      '{captain} folds into the wreck-light when {ship} crosses the field.',
    ]),
    offers_work: Object.freeze([
      '{captain} says {ship} leaves good leavings. The garden repays in kind.',
      '{captain} calls {ship} a tender-friend. The bloom remembers warmth.',
    ]),
  }),
  faction_verge_layers: Object.freeze({
    kills: Object.freeze([
      '{ship}: {kills} prism-facets dimmed. The lattice archives the loss.',
      '{kills} gate-keepers closed by {ship}. The audit keeps the count.',
    ]),
    hunts: Object.freeze([
      '{captain} recalibrates for {ship}. The lattice appoints its auditors.',
      '{captain} holds the closure-warrant on {ship}. It predates your flight.',
    ]),
    fears: Object.freeze([
      '{captain} diverted to an outer gate when {ship} transited. Prudent prism.',
      '{captain} dims voluntarily rather than audit {ship} again.',
    ]),
    offers_work: Object.freeze([
      '{captain} inscribed {ship} as gate-true. A rare entry.',
      '{captain} stands surety for {ship} at the lattice. The record honors it.',
    ]),
  }),
  faction_helix: Object.freeze({
    kills: Object.freeze([
      '{kills} Helix hulls charged to {ship}, and the invoice grew.',
      '{ship} owes the Helix books {kills} cutters.',
    ]),
    hunts: Object.freeze([
      '{captain} carries a Helix warrant with {ship} on the first line.',
      '{captain} was assigned {ship} by Helix, and the assignment does not expire.',
    ]),
    fears: Object.freeze([
      '{captain} rerouted rather than bill {ship} for Helix again.',
      '{captain} left the lane when {ship} arrived, and Helix noted the absence.',
    ]),
    offers_work: Object.freeze([
      '{captain} marks {ship} paid current on the Helix file.',
      '{captain} will sign for {ship}, and Helix honors a clean file.',
    ]),
  }),
});

const HISTORY_STANCE_PRECEDENCE = Object.freeze(['hunts', 'fears', 'offers_work']);

/**
 * One line that references the player's actual history with a faction. Facts come from
 * factionHistoryFromMemory (namedAces.js): at least one of { captains, kills } must be truthy.
 * Family order: a remembered captain beats a kill count; each family's fact is guaranteed real.
 *
 * @param {string} factionId  one of BARK_FACTIONS (unknown ids fall back to faction_free).
 * @param {{shipName?: string, kills?: number, captains?: Array<{name: string, stance: string}>}} facts
 * @param {function|number} [rng]  seeded rng fn or numeric index. Deterministic.
 * @returns {string} a non-empty line referencing a real fact (falls back to '' without facts).
 */
export function historyBarkFor(factionId, facts = {}, rng = 0) {
  if (!facts || facts.hasHistory !== true) return '';
  const families = (factionId && Object.hasOwn(HISTORY_RECOGNITION, factionId) && HISTORY_RECOGNITION[factionId])
    || HISTORY_RECOGNITION.faction_free;
  const captains = Array.isArray(facts.captains) ? facts.captains : [];
  let family = null;
  let captain = null;
  for (const stance of HISTORY_STANCE_PRECEDENCE) {
    const match = captains.find((row) => row && row.stance === stance);
    if (match && Array.isArray(families[stance]) && families[stance].length) {
      family = stance;
      captain = match;
      break;
    }
  }
  if (!family && facts.kills > 0 && Array.isArray(families.kills) && families.kills.length) {
    family = 'kills';
  }
  if (!family) return '';
  const line = families[family][pickIndex(rng, families[family].length)];
  const ship = typeof facts.shipName === 'string' && facts.shipName.trim()
    ? facts.shipName.trim() : 'that hull';
  return String(line)
    .replace(/\{ship\}/g, ship)
    .replace(/\{kills\}/g, String(Math.max(0, facts.kills | 0)))
    .replace(/\{captain\}/g, (captain && captain.name) || 'the captain');
}

const contactChoice = (id, label, lineIndexes) => Object.freeze({
  id,
  label,
  lineIndex: lineIndexes[0],
  lineIndexes: Object.freeze(lineIndexes.slice()),
});

const contactVoice = (register, lines, choices, dialogueComplete = false) => Object.freeze({
  register,
  lines: Object.freeze(lines.slice()),
  firstContact: Object.freeze({ choices: Object.freeze(choices.slice()) }),
  dialogueComplete,
});

// ── G2 witness-run seam ──────────────────────────────────────────────────────────────────────
// The Witness Run's terminal settlements move two durable station-contact counters
// (`dorin.trust` -1..1, `kell.cover` 0..6; written only by the stationContacts system from
// canonical stationContact:counterDelta intents). The bar voice for those two contacts reacts:
// one authored seam slot per register is swapped for the band line matching the persisted
// counter. Selection is a pure function of the counter value — syncWitnessSeamVoice is called
// by the stationContacts system on counter change, save load, and new game, so a fresh session
// re-derives the identical voice from the save. No imports, no state reads: pure data + pure fn.

const WITNESS_SEAM_SLOTS = Object.freeze({
  'dorin.trust': { contactId: 'contact_filecleaver_dorin', slotIndex: 5 },
  'kell.cover': { contactId: 'contact_wraith_kell', slotIndex: 4 },
});

// Bands over each counter's full range. `line: null` keeps the authored original. Cover BUILDS
// from its authored initial 0 through sheltered runs and erodes through public/burned ones, so
// every seam state is reachable and reversible within the counter's bounds.
const WITNESS_SEAM_BANDS = Object.freeze({
  'dorin.trust': Object.freeze([
    { min: 1, max: 1, line: 'You filed the log. The massacre has a record. I breathe.' },
    { min: 0, max: 0, line: null },
    { min: -1, max: -1, line: 'The log stays buried. I counted who watched you choose the shelf.' },
  ]),
  'kell.cover': Object.freeze([
    { min: 0, max: 0, line: null },
    { min: 1, max: 2, line: 'Hale asked the desk two questions today. I answered one, smiling.' },
    { min: 3, max: 4, line: 'My day-files stopped matching my night-files. Somebody noticed.' },
    { min: 5, max: 6, line: 'Six years of quiet handoffs. The desk would swear I was never there.' },
  ]),
});

const witnessSeamLines = {
  'dorin.trust': null,
  'kell.cover': null,
};

/** Pure band pick: the seam line a counter value speaks (null keeps the authored original). */
export function witnessSeamLineFor(trackerId, value) {
  const bands = (trackerId && Object.hasOwn(WITNESS_SEAM_BANDS, trackerId)) ? WITNESS_SEAM_BANDS[trackerId] : null;
  if (!bands) return null;
  const row = bands.find((band) => value >= band.min && value <= band.max);
  return row ? row.line : null;
}

/**
 * Re-derive both seam voices from the persisted counter bag. Called by the stationContacts
 * system (counter change / save load / new game); safe to call with partial or empty counters —
 * missing counters fall back to their authored initial (0), which keeps the original lines.
 */
export function syncWitnessSeamVoice(counters = {}) {
  for (const trackerId of Object.keys(WITNESS_SEAM_SLOTS)) {
    const value = Number.isFinite(Number(counters && counters[trackerId]))
      ? Math.trunc(Number(counters[trackerId]))
      : 0;
    witnessSeamLines[trackerId] = witnessSeamLineFor(trackerId, value);
  }
}

const contactVoiceWithSeam = (register, lines, choices, trackerId) => {
  const base = Object.freeze(lines.slice());
  const firstContact = Object.freeze({ choices: Object.freeze(choices.slice()) });
  return Object.freeze({
    register,
    // Live seam: the swapped array is computed per read so the bar always voices the current
    // persisted counter without any second copy of the corpus.
    get lines() {
      const seam = witnessSeamLines[trackerId];
      const slot = WITNESS_SEAM_SLOTS[trackerId] && WITNESS_SEAM_SLOTS[trackerId].slotIndex;
      if (seam == null || !Number.isInteger(slot)) return base;
      const out = base.slice();
      out[slot] = seam;
      return out;
    },
    firstContact,
    dialogueComplete: false,
  });
};

// Dock conversations do not consume the one-voice overlay budget. Mission chains may unlock
// later lines, but every named register is authored now so no contact falls back to generic copy.
export const CONTACT_VOICE_REGISTERS = Object.freeze({
  contact_yune: contactVoice('quiet-bureaucratic', [
    'Registration VHL-4471-T. Incident 7741. Lower your voice.',
    'Sealed files open for a fee. Then re-seal.',
    'REF 44-C is not a rule. It is a drawer.',
    'Contract 47-A was filed unpaid before you flew it.',
    'Build a name first. Then ask who voided payment.',
    'You heard no code here. I whispered no code.',
  ], [
    contactChoice('incident', 'Ask about 7741', [0, 2]),
    contactChoice('contract', 'Ask about 47-A', [3, 4]),
    contactChoice('reseal', 'Re-seal the file', [1, 5]),
  ]),
  contact_coldburn_rey: contactVoice('working-rival', [
    'You took that lane. I remember which one.',
    'I hauled it first. You got the stamp.',
    'Not piracy. Competition with better aim.',
    'I do not hide. I cut across your lane.',
    'Keep winning. I can afford another escort.',
    'Do not call me villain. Call me underbid.',
  ], [
    contactChoice('lane', 'Name the lane', [0, 1]),
    contactChoice('settle', 'Settle the contract', [2, 5]),
    contactChoice('intercept', 'Challenge his intercept', [3, 4]),
  ]),
  contact_iren_suhl: contactVoice('plain-clause', [
    'The clauses answer back. I keep the transcripts.',
    'The machine compares what your manifest says now.',
    'The jury reads your evidence. Not your story.',
    'The clerk needs a clean control and a witness.',
    'An accepted appeal may reveal a clause.',
    'An accepted appeal restores the exception, not the gate.',
  ], [
    contactChoice('transcripts', 'Read the transcripts', [0, 1]),
    contactChoice('artifact', 'Ask about evidence', [3, 4]),
    contactChoice('peace', 'Ask about passage', [2, 5]),
  ]),
  contact_orrin: contactVoice('procedural-defeated', [
    'The audit is clean. The audit is always clean.',
    'Seventeen inquiries opened. Seventeen closures. All properly witnessed.',
    'I cannot protect testimony. I can protect evidence.',
    'Five sealed records become a case I cannot close.',
    'The Quiet will charge you for becoming legible.',
    'Bring black boxes, ledgers, originals. Not summaries.',
  ], [
    contactChoice('audits', 'Ask about the audits', [0, 1]),
    contactChoice('evidence', 'Submit evidence', [2, 5]),
    contactChoice('threshold', 'Ask what five means', [3, 4]),
  ]),
  contact_sker_vane: contactVoice('patient-bravado', [
    'My lane. My toll. My cut of your apology.',
    "That hull ran my captain's cargo. Poorly, but memorably.",
    'I inherited the lane. You inherited the apology.',
    'Tolls first. Raids later. Patience makes both profitable.',
    'Orrin likes files. I like knowing who carries them.',
    'Choose whose enemy you can afford before touching mine.',
  ], [
    contactChoice('toll', 'Discuss the toll', [0, 3]),
    contactChoice('tessera', 'Ask about Tessera', [1, 2]),
    contactChoice('file', 'Ask about the file', [4, 5]),
  ]),
  contact_dustwife_senna: contactVoice('soft-recordkeeper', [
    'The dark remembers. I write it down.',
    'Three wrecks visited. Only then did the dark mention you.',
    'Registries lose names. Metal keeps the pronunciation.',
    'I need one name returned. No cargo. No spectacle.',
    'Write it once at Ashfall. That will be enough.',
    'Come back when your first asset pays. Earlier would cheapen it.',
  ], [
    contactChoice('memory', 'Ask what remembers', [0, 2]),
    contactChoice('wrecks', 'Ask about the wrecks', [1, 5]),
    contactChoice('name', 'Offer to return the name', [3, 4]),
  ]),
  contact_latch_child: contactVoice('automaton-loop', [
    'Found. Held. Delivered. Found. Held. Delivered.',
    'Sold scrap returns.',
    'Contraband feeds investigation.',
    'Warnings found. Ignored.',
    'Quiet maker absent.',
    'Name held. Undelivered.',
  ], [
    contactChoice('scrap', 'Show sold scrap', [0, 1]),
    contactChoice('contraband', 'Offer contraband', [2, 3]),
    contactChoice('maker', 'Ask its maker', [4, 5]),
  ]),
  contact_question: contactVoice('precursor-interrogative', [
    'What was carried?',
    'What was carried?',
    'What was owed?',
    'What was owed?',
    'Answer?',
    'Answer?',
  ], [
    contactChoice('sample', 'Present the 47-A sample', [0, 1]),
    contactChoice('ledger', 'Present the Kurtz ledger', [2, 3]),
    contactChoice('navigation', 'Present navigational data', [4, 5]),
  ], true),
  contact_filecleaver_dorin: contactVoiceWithSeam('bureaucratic-panic', [
    'I stole the seal log. It proves a massacre.',
    'Bounty says pirate. Transponder says Concord. Scan before shooting.',
    'REF 44-C. Corridor count attached. Please keep moving.',
    'Turn me in and Vale opens a door.',
    'Spare me and Orrin gets an original.',
    'I copied the seal log. They copied my death notice.',
  ], [
    contactChoice('transponder', 'Scan his transponder', [1, 2]),
    contactChoice('bounty', 'Invoke the bounty', [0, 3]),
    contactChoice('cover', 'Offer him cover', [4, 5]),
  ], 'dorin.trust'),
  contact_lira_vonn: contactVoice('plain-sourcework', [
    'I print what happened. You happened. Talk.',
    'You are a source, not a hero. Better for print.',
    'Give me the deed. Then give me your spin.',
    'I publish names only when names survive verification.',
    'Some wrecks stay hidden until somebody prints the loss.',
    'Decline politely. Silence is still a quote, just a worse one.',
  ], [
    contactChoice('interview', 'Grant an interview', [0, 1]),
    contactChoice('spin', 'Choose your spin', [2, 3]),
    contactChoice('wrecks', 'Ask about wrecks', [4, 5]),
  ]),
  contact_tinker_zell: contactVoice('fast-bravado', [
    'Stolen parts, fair prices, no warranty. Park it.',
    'Scrambler works. Warranty does not. Heat climbs anyway.',
    'Pirate IFF says friend until a patrol asks twice.',
    'Vane Special tracks faster and incriminates beautifully.',
    'Slate welds regulations. I weld what regulations missed.',
    'Park clean, leave dirty. That is the premium service.',
  ], [
    contactChoice('stock', 'See the stock', [0, 5]),
    contactChoice('illegal', 'Ask about illegal installs', [1, 2]),
    contactChoice('vane_special', 'Ask for the Vane Special', [3, 4]),
  ]),
  contact_mara_children: contactVoice('plain-exhausted', [
    'Three children, one hold, no destination. Take us.',
    'Mara. Three aboard besides me. I count every hail.',
    'Drift tonight. Belt Outpost if the lane stays open.',
    'No quest speech. Just keep the children breathing.',
    'Ignore the call and nobody will invoice you.',
    'Reach Ashfall with us and one witness remains.',
  ], [
    contactChoice('passengers', 'Count the passengers', [0, 1]),
    contactChoice('escort', 'Offer an escort', [2, 3]),
    contactChoice('otherwise', 'Ask what happens otherwise', [4, 5]),
  ]),
  contact_wraith_kell: contactVoiceWithSeam('split-clerk', [
    'I file manifests by day, copy them by night. Burn?',
    'Manifest accepted. Clerk present. Nothing unusual to report.',
    'Off duty: the second fine is policy. Hale is the instrument.',
    'Dead drop opens after the corridor file breathes.',
    'Six years copying margins. One bad handoff burns everything.',
    'Say burn only when you can carry a witness.',
  ], [
    contactChoice('clerk', 'Address the clerk', [0, 1]),
    contactChoice('fine', 'Ask about the second fine', [2, 4]),
    contactChoice('burn', 'Say “burn”', [3, 5]),
  ], 'kell.cover'),
  contact_halev_doss: contactVoice('precise-warm', [
    'The sector has a paper trail. I walk it daily.',
    'Primary sources, please. Memory is useful, but difficult to cite.',
    'The administration edits nouns first. Verbs implicate people.',
    'Each recovered document restores one public footnote.',
    'Complete the record and I will add your name alphabetically.',
    'The Archive keeps truth. I prefer lending copies.',
  ], [
    contactChoice('document', 'Submit a document', [1, 3]),
    contactChoice('changes', 'Ask what changed', [0, 2]),
    contactChoice('reward', 'Ask about the reward', [4, 5]),
  ]),
  contact_maera_vols: contactVoice('tired-fragment', [
    'I left the engines warm. You fly her further than I did.',
    'Keep port injector warm. It sticks after cold jumps.',
    'Crew, answer status. ...No. Continue holding pattern.',
    'Quiet job remains open. Message still in my pocket.',
    'Yard beacon says fourteen months. Instrument fault.',
    'Deliver it. Then tell me where everyone went.',
  ], [
    contactChoice('captain', 'Answer the captain', [0, 2]),
    contactChoice('yard', 'Ask about the yard', [1, 4]),
    contactChoice('message', 'Take the Quiet message', [3, 5]),
  ], true),
  // G16 — the yard's reconciliation desk: the starter berth's reason to matter at hour ten.
  contact_ledger_march: contactVoice('dry-ledger', [
    'Back already. The yard filed three of your hulls while you were out.',
    'Starter berths remember what the deep sectors make people forget.',
    'Your salvage sums reconcile. That is rarer than you think.',
    'I do not buy wrecks. I square what the yard paid for yours.',
    'Every pilot who returns owes the first berth one honest ledger.',
    'Walk the yard. The records walk with you now.',
  ], [
    contactChoice('yard', 'What does the yard say about me?', [0, 1]),
    contactChoice('sums', 'Square my sums.', [2, 3]),
    contactChoice('return', 'Why mind who comes back?', [4, 5]),
  ]),
});

// ── Captain Maera Vols: in-flight commentary (build-map row 424) ─────────────────────────────
//
// The Hull Ghost rides the player's hull after the Helios yard (campaign47a G15). These are her
// finite flight lines: one authored sentence per event kind, selected by src/ui/voiceArbiter.js.
// Data only — matching, rate limits and session memory live in the arbiter, so commentary never
// enters the save. Stable `maera_*` ids: adding a line is additive; changing the text of a used id
// would change what a reviewed fixture session said. `maxAgeS` is how long a captured event stays
// speakable; a warning about a round already gone stale is worse than silence.
const maeraLine = (id, event, category, text, extra = {}) => Object.freeze({
  id,
  event,
  category,
  text,
  warning: false,
  maxAgeS: 300,
  ...extra,
});

export const MAERA_FLIGHT_LINES = Object.freeze([
  maeraLine('maera_helios', 'sector:enter', 'sector',
    'Helios. They kept the lamps. Changed the names on the docks.',
    { sectorId: 'sector_helios_prime' }),
  maeraLine('maera_ceres', 'sector:enter', 'sector',
    'Ceres. We used to count the lights coming home.',
    { sectorId: 'sector_ceres_belt' }),
  maeraLine('maera_undock', 'dock:undocked', 'departure',
    'You took her out again. I keep expecting the old crew.'),
  maeraLine('maera_latch', 'tether:attached', 'line',
    'She still takes a line. I wondered what else they had stripped.'),
  maeraLine('maera_release', 'tether:released', 'line',
    'There it goes. The hull remembers the weight a moment longer.'),
  maeraLine('maera_cargo', 'pickup:collected', 'cargo',
    'Something aboard. For a moment I thought I heard the others.'),
  maeraLine('maera_sale', 'economy:tradeCompleted', 'cargo',
    'Cargo gone. The empty hold always sounded louder.'),
  maeraLine('maera_story_1', 'story:beatAdvanced', 'story',
    'A signature moves a problem. It does not make it disappear.',
    { storyToIndex: 1 }),
  maeraLine('maera_story_2', 'story:beatAdvanced', 'story',
    'Keep the original. Copies learn to agree with whoever owns them.',
    { storyToIndex: 2 }),
  maeraLine('maera_needle', 'stunt:trickDetected', 'stunt',
    'That gap was narrower in my day. Or I was wider.',
    { trickId: 'needle_thread', maxAgeS: 30 }),
  maeraLine('maera_bank', 'stunt:trickDetected', 'stunt',
    'You made the wall do the turning. I should have thought of that.',
    { trickId: 'bank_job', maxAgeS: 30 }),
  maeraLine('maera_stunt', 'stunt:trickDetected', 'stunt',
    'They will call that luck. I felt when you chose it.',
    { maxAgeS: 30 }),
  maeraLine('maera_near_miss', 'projectile:nearMiss', 'near_miss',
    'Rounds across the bow. Keep the hull moving.',
    { warning: true, maxAgeS: 3 }),
]);

// ── Station-bar generated contacts: greeting + approach voice ────────────────────────────────
//
// Generated bar contacts (ui/station/barContacts.js) carry a factionId but used to share one
// global ROLE_LINES table, so a Quiet fixer and a Concord clerk opened with the same sentence.
// These pools are the bar register of each house: the greeting is the first-impression line a
// generated contact opens with; the approach line is what the talk stage shows while the player
// stands in front of them. Authored canonical and depth contacts keep their own lines — these
// tables only voice generated names. Selection is a deterministic per-contact index, never the
// roster rng, so a save and a reroll can't re-voice the same person.

export const BAR_GREETING_BARKS = Object.freeze({
  faction_scn: Object.freeze({
    any: Object.freeze([
      'State your inquiry. The register is open.',
      'Your manifest precedes you. Speak plainly.',
      'This counter accepts questions. Formally.',
      'Inquiries are logged. Proceed.',
    ]),
    barkeep: Object.freeze([
      'Your account is on file. State your order.',
      'The counter is open. Orders are logged.',
      'Your docking record clears you for a table, not for a conversation.',
    ]),
  }),
  faction_mts: Object.freeze({
    any: Object.freeze([
      'Everything has a price. Yours first.',
      'The board never sleeps. Neither do margins.',
      'Ask. The first question is complimentary.',
      'Politeness is free. Answers are not.',
    ]),
    barkeep: Object.freeze([
      'Your tab is a ledger. Keep it interesting.',
      'Order. The house takes its margin either way.',
      'The tab has a margin. So does your chair.',
    ]),
  }),
  faction_dmc: Object.freeze({
    any: Object.freeze([
      'Pull up a crate. The shift is long.',
      'Ain\'t much quiet on this claim. Ask away.',
      'Vein\'s thin, patience thinner. What do you need?',
      'Long shift. Make it worth the ore.',
    ]),
    barkeep: Object.freeze([
      'Pour\'s honest. Talk ain\'t free, but close.',
      'Rest your rig. The belt can wait a pour.',
      'Dust off. The canteen ain\'t the claim office.',
    ]),
  }),
  faction_reach: Object.freeze({
    any: Object.freeze([
      'You are weighed already. Mind your tonnage.',
      'The pack weighs the weigh, not the mouth.',
      'Ask. Answers are weighed by the answer.',
      'Your hull scans heavy. Talk light.',
    ]),
    barkeep: Object.freeze([
      'House weighs the pour. You weigh the company.',
      'Drink is cheap. Your cargo is not.',
      'Stool by the scale. Everything in this bar is weighed twice.',
    ]),
  }),
  faction_quiet: Object.freeze({
    any: Object.freeze([
      'Sit.',
      'Ask. Low.',
      'No names. Order.',
      'Seen.',
    ]),
    barkeep: Object.freeze([
      'Same drawer. Same rates. Ask.',
      'Drink. Then quiet.',
      'Tab. Name optional. Numbers are not.',
    ]),
  }),
  faction_free: Object.freeze({
    any: Object.freeze([
      'Sit. What can I do you for?',
      'Pull up a stool. What is on your mind?',
      'New face. Talk.',
      'Buy a drink or sell a story. Either works.',
    ]),
    barkeep: Object.freeze([
      'Drink first, story second. What will it be?',
      'Room is open. So is the tap.',
      'Half this station owes me a drink. Be the paying half.',
    ]),
  }),
  faction_vael: Object.freeze({
    any: Object.freeze([
      'Clause one: parties may convene. State your term.',
      'This-vessel acknowledges your presence. Petition noted.',
      'The accord grants audience. Speak within the terms.',
      'Your approach is registered. The floor is open.',
    ]),
    barkeep: Object.freeze([
      'The pour is a standing clause. Obligations follow.',
      'Your order is granted. The ledger remains open.',
      'A seat at the counter constitutes consent to the standing terms.',
    ]),
  }),
  faction_choir: Object.freeze({
    any: Object.freeze([
      'The Chorus hears. Speak.',
      'A seat opens. The Pattern observes.',
      'Sing your need. The shrine listens.',
      'The interval permits. Speak in measure.',
    ]),
    barkeep: Object.freeze([
      'The pour is consecrated. The question is not.',
      'Rest. The chorus holds your place.',
      'The tab is a hymn of small debts. Pay in measure.',
    ]),
  }),
  // STAGED: the five deep factions below have no station or sector carrying their factionId
  // yet, so no bar pool resolves to them in production. They stay authored — a deep-faction
  // station presence activates this corpus with no further copy work.
  faction_archive: Object.freeze({
    any: Object.freeze([
      'The reading room admits you. Speak; it will be filed.',
      'A chair opens. The stacks are listening.',
      'Ask. Your question joins the catalogue either way.',
      'Reader\'s courtesy. Keep your voice off the folios.',
    ]),
    barkeep: Object.freeze([
      'The pour is documented. So are you. Order.',
      'Sit. Your account predates your arrival.',
    ]),
  }),
  faction_fulfillment: Object.freeze({
    any: Object.freeze([
      'You have reached the head of the queue. Proceed.',
      'This station accepts inquiries in sequence. You are now sequenced.',
      'State your requirement. Processing begins on speech.',
      'Interaction window open. It closes on schedule.',
    ]),
    barkeep: Object.freeze([
      'Order is logged on submission. State it.',
      'Service slot assigned. Order within the window.',
    ]),
  }),
  faction_pitborn: Object.freeze({
    any: Object.freeze([
      'Pull up, kin. The yard drinks first, weighs second.',
      'New hull at the bar. What\'s your story worth in scrap?',
      'Sit. First round\'s a story, and yours better be good.',
      'The fence keeps a stool for honest scrappers. That you?',
    ]),
    barkeep: Object.freeze([
      'Pour\'s on the yard. The tab goes on the fence.',
      'Drink up, kin. Yard credit don\'t transfer to corps.',
    ]),
  }),
  faction_understory: Object.freeze({
    any: Object.freeze([
      'Sit by the wreck-light. The garden warms the tired.',
      'A place is kept. All things that arrive are kept.',
      'Rest. The bloom listens better than most bars.',
      'You came a long way. The garden counts the crossing.',
    ]),
    barkeep: Object.freeze([
      'The pour is dark and honest. The garden provides.',
      'Drink slow. Everything here keeps a while.',
    ]),
  }),
  faction_verge_layers: Object.freeze({
    any: Object.freeze([
      'The prism registers your approach. State your question.',
      'A crossing is permitted. Speak within the audit.',
      'You transit to this seat. The lattice notes intent.',
      'Inquiry accepted. The ledger stays open while you talk.',
    ]),
    barkeep: Object.freeze([
      'Service is an open channel. Place your order.',
      'The prism pours. Your account is inscribed on receipt.',
    ]),
  }),
  faction_helix: Object.freeze({
    any: Object.freeze([
      'Helix variance. Read the invoice first.',
      'Under orders. Sit, then speak to Helix.',
      'Your approach is a Helix variance. State it.',
      'No action required until you order.',
    ]),
    barkeep: Object.freeze([
      'The pour is itemized. Name the Helix tab.',
      'Service sits on the invoice. Helix variance.',
    ]),
  }),
});

export const BAR_APPROACH_BARKS = Object.freeze({
  faction_scn: Object.freeze([
    'Your approach is logged. State your inquiry.',
    'They acknowledge you. Questions proceed formally.',
    'A nod, protocol satisfied. Ask your question.',
  ]),
  faction_mts: Object.freeze([
    'A raised glass and a measured look. The account is open.',
    'They note you like a line item. Ask something.',
    'An appraising glance. Business may commence.',
  ]),
  faction_dmc: Object.freeze([
    'A tired nod. What do you need?',
    'They shift over. Talk is cheap, ore ain\'t.',
    'A grunt of acknowledgment. Ask away.',
  ]),
  faction_reach: Object.freeze([
    'Eyes like a weigh-slip. Ask carefully.',
    'They measure you before they hear you. Ask.',
    'A slow look over your gear. Speak.',
  ]),
  faction_quiet: Object.freeze([
    'No greeting. Ask, or leave it.',
    'A look. Nothing else.',
    'They watch you sit. That is the greeting.',
  ]),
  faction_free: Object.freeze([
    'They look up as you approach. Ask them something.',
    'A friendly nod. What is on your mind?',
    'They make room. Ask away.',
  ]),
  faction_vael: Object.freeze([
    'Acknowledgment registers. State your petition.',
    'Your presence is noted in the ledger. Proceed.',
    'The counterparty observes you. Terms may follow.',
  ]),
  faction_choir: Object.freeze([
    'They incline their head. The Pattern receives you.',
    'A measure of silence, then room. Speak.',
    'The chorus pauses for you. Ask.',
  ]),
  // STAGED: same reachability caveat as BAR_GREETING_BARKS — no deep-faction station exists yet.
  faction_archive: Object.freeze([
    'They close a folio as you sit. Your entry opens.',
    'A reader\'s nod — already annotated. Ask your question.',
    'They turn a page instead of a stare. Speak; it is filed.',
  ]),
  faction_fulfillment: Object.freeze([
    'A status light acknowledges you. Interaction begins.',
    'Your approach is time-stamped. State your requirement.',
    'They process your arrival without looking up. Proceed.',
  ]),
  faction_pitborn: Object.freeze([
    'A scarred grin. They weigh your boots before your words.',
    'They wave you over like kin. The yard don\'t do formal.',
    'A mug raised your way. Talk scrap or talk trouble — both pay.',
  ]),
  faction_understory: Object.freeze([
    'They turn slowly, like something growing toward light.',
    'The wreck-light shifts. They had already noticed you.',
    'A gentle tilt of the head. The garden receives its visitor.',
  ]),
  faction_verge_layers: Object.freeze([
    'Their attention arrives before their eyes do. Speak.',
    'A facet turns toward you. The audit is informal — for now.',
    'They regard you the way a gate regards a crossing. Ask.',
  ]),
  faction_helix: Object.freeze([
    'They open the Helix file before they look up.',
    'A clerk nods. Ask the Helix variance.',
    'Helix attention. Speak to the variance.',
    'They wait. The Helix file is already listening.',
  ]),
});

function barLineAt(pool, index) {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const n = Number.isFinite(index) ? index : 0;
  return pool[((Math.floor(n) % pool.length) + pool.length) % pool.length];
}

/**
 * Deterministic first-impression line for a generated bar contact, voiced in the contact's own
 * faction register. Unknown factions fall back to faction_free; role pools fall back to 'any'.
 * @param {string} factionId
 * @param {string} [role]    generated contact role ('barkeep' gets the counter voice).
 * @param {number} [index]   deterministic pick (e.g. a stable hash of the contact id).
 * @returns {string|null} a non-empty line, or null if the corpus is empty.
 */
export function barGreetingBarkFor(factionId, role, index) {
  const cell = (factionId && Object.hasOwn(BAR_GREETING_BARKS, factionId) && BAR_GREETING_BARKS[factionId])
    || BAR_GREETING_BARKS.faction_free;
  const pool = (role && Object.hasOwn(cell, role) && cell[role]) || cell.any
    || (BAR_GREETING_BARKS.faction_free && BAR_GREETING_BARKS.faction_free.any);
  return barLineAt(pool, index);
}

/**
 * Deterministic stage line shown while the player stands in front of a generated bar contact —
 * the faction-voiced replacement for "They look up as you approach." Authored contacts do not
 * use this table; their stage copy stays as written.
 * @param {string} factionId
 * @param {number} [index]  deterministic pick.
 * @returns {string|null} a non-empty line, or null if the corpus is empty.
 */
export function barApproachBarkFor(factionId, index) {
  const cell = (factionId && Object.hasOwn(BAR_APPROACH_BARKS, factionId) && BAR_APPROACH_BARKS[factionId])
    || BAR_APPROACH_BARKS.faction_free;
  return barLineAt(cell, index);
}

// ── Witness reaction: somebody watched the crime ────────────────────────────────────────────
//
// Same contract as HULL_RECOGNITION and HISTORY_RECOGNITION: an event line, not a
// BARK_SITUATION. When lawSecurity validates a witnessed kill or theft, the receipt names the
// witnesses; the bark director resolves one of them and lets them say what they saw. The line
// is the ambient proof that the witness gate is real — a crime somebody watched gets talked
// about on the channel, in the watching faction's own register.

export const WITNESS_CRIME_BARKS = Object.freeze({
  faction_scn: Object.freeze([
    'Witness statement filed: a vessel was just destroyed in controlled space. Ref 44-C.',
    'This channel confirms a homicide in jurisdiction. Statement logged.',
    'Concord advisory: we watched that kill. The record watched it too.',
    'Incident observed and timestamped. Your transponder is in the file.',
  ]),
  faction_mts: Object.freeze([
    'Meridian channel: somebody just wrote a ship off the ledger. Adjusting the spread.',
    'We saw the flash and the signature behind it. That report has a price attached.',
    'A kill in the open market — bold, expensive, noted.',
    'Someone is about to discover what witnesses cost. We already invoiced.',
  ]),
  faction_dmc: Object.freeze([
    "Saw the flash from the rig — somebody's shift just ended permanent, calling it in.",
    "That's a kill on my watch — great, more paperwork nobody pays me for.",
    'Whole crew saw it. Drift crews talk, friend — that story is already moving.',
    "Venting a ship in front of working people. Report's gone up the shaft.",
  ]),
  faction_reach: Object.freeze([
    'Hooo — did you SEE that — opened like a cargo seal!',
    'We watched you vent them. No charge for the show — the law pays for the tip.',
    'That was ugly and we loved it. Still selling your transponder though.',
    'Reach saw the kill — Reach always sees, and Reach always bills somebody.',
  ]),
  faction_quiet: Object.freeze([
    'Seen. Reported.',
    'Counted. One less.',
    'We saw. The channel knows.',
    'Logged. Nothing else needed.',
  ]),
  faction_choir: Object.freeze([
    'The Pattern receives one more. We witnessed the unmaking.',
    'A vessel returned to the chorus before its interval. We saw the hand that cut it.',
    'The rupture was witnessed. It is notated in your name.',
    'One more silence entered the Pattern. Your signature attends it.',
  ]),
  faction_free: Object.freeze([
    "Frontier channel — I just watched a killing out here. Reporting it now.",
    'We saw what you did to that ship, friend. Whole lane saw it.',
    "That's a body on the board. Frontier talks fast — it's already out.",
    'Saw the whole thing. Around here, seeing means saying.',
  ]),
  faction_vael: Object.freeze([
    'Clause 14 observed: unlawful termination of a vessel. This-vessel files the breach.',
    'The act is entered into evidence. Witness-terms satisfied.',
    'Termination witnessed under accord. The ledger does not unsee.',
    'This-vessel attests: the destruction was observed. Attestation is binding.',
  ]),
  faction_archive: Object.freeze([
    'A hull burned in the open. The index files the burning under your name.',
    'The stacks saw it. The stacks file everything.',
    'Destruction witnessed. Your chapter gains a red marginalia.',
    'The reading room watched the whole of it. Nothing burns unread.',
  ]),
  faction_fulfillment: Object.freeze([
    'Vessel destruction logged at this waypoint. Incident attributed.',
    'Observation complete: hull lost, outside sequence. A report generates itself.',
    'Your action has been appended to the route ledger. Retrieval is pending.',
    'Termination event filed. The manifest now includes the cause.',
  ]),
  faction_pitborn: Object.freeze([
    'Whole yard saw that, kin. Torch-work like that gets talked about.',
    'You just scrapped somebody in front of the fence. Bold or stupid — we\'ll see.',
    'That kill\'s got a price now. The yard always learns the price.',
    'We watched you burn a hull. The fence decides what it means.',
  ]),
  faction_understory: Object.freeze([
    'The garden watched the hull come apart. It knows the sound of feeding.',
    'Something fell. The roots noticed who let it go.',
    'A death is never wasted here. But it is always witnessed.',
    'The bloom saw. It keeps the memory of what you cut.',
  ]),
  faction_verge_layers: Object.freeze([
    'The lattice observed the termination. The audit expands to include it.',
    'A vessel was unmade within sight of the prism. It is inscribed.',
    'The crossing registered a closure. Your signature is on it.',
    'Destruction inside the audit is still an audit item. It is yours now.',
  ]),
  faction_helix: Object.freeze([
    'Helix watched that hull end, and your registry is on the statement.',
    'A death in tariff space is a Helix filing, and the filing names you.',
    'Helix saw the hull come apart, and the invoice already has the transponder.',
    'Helix witness statement: that loss is yours, and the fine follows the registry.',
  ]),
});

/**
 * Deterministically select one witness-reaction line.
 *
 * @param {string} factionId  one of BARK_FACTIONS (unknown ids fall back to faction_free).
 * @param {function|number} [rng]  seeded rng fn or a numeric index. Deterministic.
 * @returns {string} a non-empty line.
 */
export function witnessCrimeBarkFor(factionId, rng) {
  const lines = (factionId && Object.hasOwn(WITNESS_CRIME_BARKS, factionId) && WITNESS_CRIME_BARKS[factionId])
    || WITNESS_CRIME_BARKS.faction_free;
  const line = lines[pickIndex(rng, lines.length)] || lines[0];
  return typeof line === 'string' && line.length ? line : '...';
}

// ── Pursuit chatter: the law (or the pack) is actively running the player down ────────────────
//
// Same event-line contract as WITNESS_CRIME_BARKS — not a BARK_SITUATION. When a pursuit opens
// (law:wantedWarrantPosted posts the bounty hunter), the chasing faction says what the run costs
// the runner. Speaker = the pursuer, in its own register. barkDirector consumes this corpus.

export const PURSUIT_BARKS = Object.freeze({
  faction_scn: Object.freeze([
    'Pursuit authorized under Ref 51-B. Your heading is already filed.',
    'Fleeing adds a second citation. Both are already drafted.',
    'Intercept course set. Compliance is still cheaper than capture.',
    'All units: the fugitive’s transponder is doing our work for us.',
  ]),
  faction_mts: Object.freeze([
    'Running only raises the recovery fee, friend.',
    'Every burn you make is billable. Keep going.',
    'We have your route on the books. The margin always collects.',
    'Pursuit is an investment. You are the return.',
  ]),
  faction_dmc: Object.freeze([
    'Hold still. I’m not chasing you past my shift.',
    'Every rock I dodge to catch you is going on your tab.',
    'You couldn’t outrun a loaded hauler. Stop wasting my fuel.',
    'Fine, we chase. Somebody log my overtime.',
  ]),
  faction_reach: Object.freeze([
    'Run! It only makes the weigh sweeter.',
    'He’s burning fuel — when the tanks go dry, the scales open.',
    'Fast little hull. We’ll weigh it slow.',
    'Keep sprinting, friend. Tired salvage strips easier.',
  ]),
  faction_quiet: Object.freeze([
    'Still.',
    'We follow.',
    'Nowhere to go.',
    'The lane ends.',
  ]),
  faction_choir: Object.freeze([
    'The interval shortens. Hold still for it.',
    'Flight is only a longer verse.',
    'The Pattern has no outside.',
    'Your heading was notated before you chose it.',
  ]),
  faction_free: Object.freeze([
    'Easy now — nobody has to get hurt worse.',
    'You’re running toward nothing out here, friend.',
    'We just want to talk. The talk’s shorter if you stop.',
    'Lane’s a long dark, and we’re right behind you.',
  ]),
  faction_vael: Object.freeze([
    'Clause 11: flight constitutes admission. It is entered.',
    'Your velocity extends the term. It does not void it.',
    'Evasion is a recognized remedy. It is also a priced one.',
    'The pursuit interval is contractually bounded. Your hull is not.',
  ]),
  faction_archive: Object.freeze([
    'You run through the stacks. The index is faster than you are.',
    'Flee if you must. The catalogue travels with your name.',
    'The reading room does not chase. It already knows where this ends.',
    'Your heading is a footnote. The chapter has been decided.',
  ]),
  faction_fulfillment: Object.freeze([
    'Evasion logged. Intercept units re-sequenced onto your route.',
    'Deviation escalates recovery priority. The schedule adjusts.',
    'Your flight adds transit time. It does not add distance.',
    'Pursuit is a routing operation. Yours is being executed.',
  ]),
  faction_pitborn: Object.freeze([
    'Run, kin! The yard loves a chase — scrap falls off a fast hull.',
    'You run like a Concord debtor! Keep the lane straight, we\'re behind you.',
    'The whole fence is on your tail now. Ditch the cargo and maybe we stop.',
    'Fast one! Fast don\'t matter — the yard knows every shortcut you\'ll take.',
  ]),
  faction_understory: Object.freeze([
    'Flee deeper if you like. The garden has no edge.',
    'The bloom does not hurry. What it tends is already caught.',
    'You drift toward more garden. The roots thank you.',
    'Running is a kind of falling. We catch what falls.',
  ]),
  faction_verge_layers: Object.freeze([
    'The lattice does not pursue. It is already at your destination.',
    'Your heading crosses a gate. All gates answer to the same audit.',
    'Evasion increases the interval, not the outcome.',
    'The prism tracks every crossing. There is no outside the lattice.',
  ]),
  faction_helix: Object.freeze([
    'Flight does not close the Helix invoice, and the cutters are already on your heading.',
    'You are running from a Helix document that travels faster than your drive.',
    'Helix is under orders to stay with you until the fine is posted on the hull.',
    'The Helix pursuit is a collection on paper, and paper does not get tired.',
  ]),
});

/** One pursuit-chatter line for the chasing faction. Deterministic; falls back to faction_free. */
export function pursuitBarkFor(factionId, rng) {
  const lines = (factionId && Object.hasOwn(PURSUIT_BARKS, factionId) && PURSUIT_BARKS[factionId])
    || PURSUIT_BARKS.faction_free;
  const line = lines[pickIndex(rng, lines.length)] || lines[0];
  return typeof line === 'string' && line.length ? line : '...';
}

// ── Surrender: heave-to demands and yield terms ───────────────────────────────────────────────
//
// Event line, not a BARK_SITUATION. When the law demands a surrender — the posted nets checkpoint
// (law:wantedCheckpointPosted) is the heave-to demand — the speaking faction states the one term
// that matters, in its own register. barkDirector consumes this corpus from the staffing cutter.

export const SURRENDER_BARKS = Object.freeze({
  faction_scn: Object.freeze([
    'Cut your drive and present for custody. Ref 51-B applies.',
    'Surrender is a recognized outcome. It reduces the fine.',
    'Power down and hold. Resistance is billable.',
    'Heave to and live. The alternative is paperwork you will not see.',
  ]),
  faction_mts: Object.freeze([
    'Surrender the hull and the account closes clean.',
    'Yield now and we waive the pursuit surcharge.',
    'Strike your drive. Everything else is negotiable.',
    'Accept our terms and nobody writes a loss report.',
  ]),
  faction_dmc: Object.freeze([
    'Yield and we both clock out alive.',
    'Cut the engine, friend. Nobody’s quota includes a corpse.',
    'Give it up. I’ve got a dinner getting cold.',
    'Stand down. Whatever you stole isn’t worth my paperwork.',
  ]),
  faction_reach: Object.freeze([
    'Strike your colors — we’ll only take the ship.',
    'Power down and you keep breathing. Simple math.',
    'Surrender the hold and we might forget your face.',
    'Kill your drive before we weigh what’s left of you.',
  ]),
  faction_quiet: Object.freeze([
    'Stop. Live.',
    'Power down. Stay seen.',
    'Yield. Once.',
    'Engines off. Choose.',
  ]),
  faction_choir: Object.freeze([
    'Kneel before the Pattern. Ascension is still permitted.',
    'Release your name and the verse ends gently.',
    'Submit. The chorus accepts the willing.',
    'Cease your dissonance. Mercy is one note.',
  ]),
  faction_free: Object.freeze([
    'Power down, friend — this doesn’t have to end in scrap.',
    'Call it quits and we all go home tonight.',
    'Stand down. Nobody out here wants your funeral.',
    'Drop the guns and the lane stays friendly.',
  ]),
  faction_vael: Object.freeze([
    'Clause 16: submission terminates the enforcement term.',
    'Yield your form. The accord permits survival.',
    'Surrender is a valid clause. Invoke it.',
    'Cease propulsion. Custody is the offered remedy.',
  ]),
  faction_archive: Object.freeze([
    'Power down and be read as a survivor. The alternative is a short chapter.',
    'Yield your helm. The index prefers intact entries.',
    'Cut your drive. The reading room accepts surrendered texts.',
    'Strike and live inside the record. Resist and be the record.',
  ]),
  faction_fulfillment: Object.freeze([
    'Reduce thrust to zero. A surrender waypoint has been assigned.',
    'Submission is a routing option. It is the lowest-cost one remaining.',
    'Cease maneuvering. Compliance terminates this incident early.',
    'Power down. Your manifest can still be reconciled.',
  ]),
  faction_pitborn: Object.freeze([
    'Cut the drive, kin! Live scrappers trade again tomorrow.',
    'Drop the guns — hull\'s worth more parked than burning.',
    'Strike and walk! The fence only takes the hold, not the life.',
    'Power down before the yard decides you\'re scrap instead.',
  ]),
  faction_understory: Object.freeze([
    'Still your engines. The garden keeps living things too.',
    'Yield to the bloom. Surrender is only a slower arrival.',
    'Stop burning fuel. What rests here is tended, not taken.',
    'Let the hull drift. The roots are gentler than the alternative.',
  ]),
  faction_verge_layers: Object.freeze([
    'Cease transit and hold position. The audit can still conclude gently.',
    'Stand down at this crossing. The lattice accepts halted accounts.',
    'Stop your engines. Compliance is the shortest route out of this.',
    'Hold still for the prism. A closed crossing may reopen.',
  ]),
  faction_helix: Object.freeze([
    'Cut thrust and the Helix invoice stops growing.',
    'Power down, and the Helix seizure stays a fine instead of a wreck.',
    'Hold position, because Helix compliance is the cheapest line left.',
    'Yield the helm, because Helix prefers a living debtor.',
  ]),
});

/** One surrender line for the demanding faction. Deterministic; falls back to faction_free. */
export function surrenderBarkFor(factionId, rng) {
  const lines = (factionId && Object.hasOwn(SURRENDER_BARKS, factionId) && SURRENDER_BARKS[factionId])
    || SURRENDER_BARKS.faction_free;
  const line = lines[pickIndex(rng, lines.length)] || lines[0];
  return typeof line === 'string' && line.length ? line : '...';
}

// Intervention voices describe only the response, not a crime, chase, relationship or claim.
// Object text fields keep every selected line visible to the localization extractor.
export const PATROL_INTERVENTION_HAILS = Object.freeze({
  faction_scn: Object.freeze({ name: 'CONCORD PATROL', lines: Object.freeze([
    { text: 'Patrol interceptor on scene. All vessels, keep your distance.' },
    { text: 'Concord interceptor responding. Hold your fire and give us room.' },
    { text: 'Patrol on scene. Keep the lane clear while we respond.' },
  ]) }),
  faction_mts: Object.freeze({ name: 'MERIDIAN TRADE', lines: Object.freeze([
    { text: 'Meridian watch responding. Give us room, friends.' },
    { text: 'Security on scene. Let us keep this lane in one piece.' },
    { text: 'Meridian interceptor here. Easy on the triggers, everyone.' },
  ]) }),
  faction_dmc: Object.freeze({ name: 'DRIFT COLLECTIVE', lines: Object.freeze([
    { text: 'Collective watch on scene. Give us some working room.' },
    { text: 'Yard watch responding. Easy with those guns, please.' },
    { text: 'Collective interceptor here. Everybody give us space.' },
  ]) }),
  faction_free: Object.freeze({ name: 'FREE FRONTIER', lines: Object.freeze([
    { text: 'Frontier watch here. Give us room to help, friend.' },
    { text: 'Mutual cover responding. Easy on the triggers, everyone.' },
    { text: 'Frontier interceptor on scene. Keep a little space between us.' },
  ]) }),
  unknown: Object.freeze({ name: 'PATROL INTERCEPTOR', lines: Object.freeze([
    { text: 'Interceptor responding. All vessels, give us room.' },
    { text: 'Patrol on scene. Keep your distance while we respond.' },
    { text: 'Interceptor here. Easy on the triggers, everyone.' },
  ]) }),
});

export function patrolInterventionHailFor(jurisdiction) {
  return (jurisdiction && Object.hasOwn(PATROL_INTERVENTION_HAILS, jurisdiction)
    && PATROL_INTERVENTION_HAILS[jurisdiction]) || PATROL_INTERVENTION_HAILS.unknown;
}

// ── Post-escape taunt: the pursuit resolved as escaped ────────────────────────────────────────
//
// Event line, not a BARK_SITUATION. When a pursuit resolves with the player away, the former
// pursuer gets the last word — a consequence, not a eulogy. STAGED: no live emitter names an
// unambiguous escape yet (law:wantedWarrantReleased also fires on paid/served clears), so no
// system consumes this corpus; the coverage test above keeps every cell authored.

export const ESCAPE_TAUNT_BARKS = Object.freeze({
  faction_scn: Object.freeze([
    'Escape logged as evasion. The next checkpoint already knows.',
    'Your transponder stays flagged. Distance changes nothing.',
    'Evasion surcharge applied. See you at the next corridor.',
    'You fled a citation — now it is a warrant.',
  ]),
  faction_mts: Object.freeze([
    'Run, then. Distance is just interest on the debt.',
    'You got away in a hull that is still ours on paper.',
    'Enjoy the head start. The margin does not expire.',
    'Every kilometer adds a handling fee.',
  ]),
  faction_dmc: Object.freeze([
    'Go on. I’ll be back on shift when your fuel runs out.',
    'You ran. The belt’s still here when you come crawling back.',
    'Fast bird. We’ll be at the dock when you land.',
    'Escaped today. The rocks remember you tomorrow.',
  ]),
  faction_reach: Object.freeze([
    'Counted your hull, friend. We’ll weigh it later.',
    'You escaped this weigh-slip. There’s always a next one.',
    'Fast prey. We like a challenge with a price tag.',
    'Run far. Your salvage value grows with the legend.',
  ]),
  faction_quiet: Object.freeze([
    'Gone. For now.',
    'Counted anyway.',
    'The door stays open.',
    'We remember the shape.',
  ]),
  faction_choir: Object.freeze([
    'Distance is a verse. The chorus outlasts it.',
    'You cannot exit the Pattern. You can only delay the note.',
    'Fled, not freed. The interval keeps your place.',
    'Every heading curves back to the Pattern.',
  ]),
  faction_free: Object.freeze([
    'Fast bird. The lanes talk — you’ll hear us again.',
    'You made it out. Enjoy the quiet while it lasts.',
    'Fair enough. Next time bring friends.',
    'Escaped. The waystation will hear about this one.',
  ]),
  faction_vael: Object.freeze([
    'Clause 12 applies: distance is decorative. The term persists.',
    'Your escape is recorded as a deferral, not a release.',
    'Flight postpones disposition. It does not amend it.',
    'The accord closes no matter where you park.',
  ]),
  faction_archive: Object.freeze([
    'You left the reading room. The record did not.',
    'Fled from a library. Everything you did is on a shelf now.',
    'Distance is just an unfiled delay. The index is patient.',
    'Your chapter pauses. Chapters do not end this way.',
  ]),
  faction_fulfillment: Object.freeze([
    'Evasion complete. Your incident file stays open indefinitely.',
    'You exited the pursuit queue. The queue retains your entry.',
    'Recovery deferred, not cancelled. The route is patient too.',
    'Your waypoint assignment lapses. Your rating does not recover.',
  ]),
  faction_pitborn: Object.freeze([
    'Gone! Enjoy the scrap money — the fence charges interest too.',
    'You outran the yard today. The yard eats tomorrow anyway.',
    'Gone hot! The whole fence knows your hull now.',
    'Escaped clean, kin. Next time we weigh you at the light.',
  ]),
  faction_understory: Object.freeze([
    'You slipped the bloom. The garden grows where you are going.',
    'Fled the wreck-light. All light dims eventually.',
    'The roots release you. The roots always release — once.',
    'Go. What falls later still falls here.',
  ]),
  faction_verge_layers: Object.freeze([
    'The crossing closed behind you. The audit remains open.',
    'You exited this gate. Every gate is the same gate.',
    'Escape logged as transit. Your file follows the lattice.',
    'A deferred inscription. The lattice has outwaited stars.',
  ]),
  faction_helix: Object.freeze([
    'You left weapons range, and the Helix invoice left with you.',
    'Distance is not a Helix settlement, and the fine keeps your name.',
    'Run, because Helix collection does not require the same sector.',
    'Escape noted, and the next Helix cutter already has your heading.',
  ]),
});

/** One post-escape taunt for the faction that lost the runner. Deterministic; faction_free fallback. */
export function escapeTauntBarkFor(factionId, rng) {
  const lines = (factionId && Object.hasOwn(ESCAPE_TAUNT_BARKS, factionId) && ESCAPE_TAUNT_BARKS[factionId])
    || ESCAPE_TAUNT_BARKS.faction_free;
  const line = lines[pickIndex(rng, lines.length)] || lines[0];
  return typeof line === 'string' && line.length ? line : '...';
}

// ── A wounded pirate breaks off for an ejected pod (THE WORLD ANSWERS, C7) ───────────────────
//
// Event lines, not BARK_SITUATIONS, keyed the way every pirate event corpus is: key → faction →
// lines. `pirate_pod_hunt_break` is the dispatch — the pirate names the pod it is going for, a
// line the player can act on (leave the pod, cut the tow and the pursuer stops pressing).
// `pirate_pod_hunt_capture` is the taking — the pod is theirs, the ransom is the point. Spoken by
// src/ai/podHunt.js through the voice channel with the hunter's own factionId; the caller derives
// the index from hash32(seed, hunter id) so a line is stable across save/load with no rng spend.
// Only the pirate-class registers are authored; any other faction speaks the Reach register.
export const POD_HUNT_BARKS = Object.freeze({
  pirate_pod_hunt_break: Object.freeze({
    faction_reach: Object.freeze([
      'Pod’s adrift. We’re taking it — stay off the tow and I stay off you.',
      'Breaking off for that pod. Leave it drifting and we’re square, friend.',
      'Survivors weigh more than your hull today. Don’t reach for the pod.',
    ]),
    faction_quiet: Object.freeze([
      'The pod. Not you.',
      'Leave the pod.',
      'We take the pod. Stand clear.',
    ]),
    faction_choir: Object.freeze([
      'The pod is adrift. We gather it. Stand clear of the verse.',
      'The line breaks for the pod. Leave it and the line stays broken.',
      'Something breathes in that pod. We will answer it. Stand clear.',
    ]),
    faction_pitborn: Object.freeze([
      'Pod in the drift, kin. We take it, you keep your hull. Don’t get greedy.',
      'Breaking off. That pod pays better than your scrap — leave it to us.',
      'Yard wants that pod. Cut your tow and we forget you.',
    ]),
    faction_free: Object.freeze([
      'Pod’s drifting. We’re taking it — leave it be and we’ll leave you be.',
      'Breaking off for the pod. Keep your hands off the tow.',
      'Easier ransom than a fight. Let us have the pod.',
    ]),
  }),
  pirate_loot_sweep_break: Object.freeze({
    faction_reach: Object.freeze([
      'Screen’s down — take the freight and run!',
      'No more cover. Sweep the spill, leave the fight!',
      'Forget the hull. The cargo’s loose — grab it and go!',
    ]),
    faction_quiet: Object.freeze([
      'The screen is gone. Take the freight.',
      'Cargo over combat. Move.',
      'The escorts fell. Collect.',
    ]),
    faction_choir: Object.freeze([
      'The screen’s verse ends. Gather what the field spills.',
      'Escorts silent. The freight calls — answer it.',
      'The pattern shifts: hold the goods, not the line.',
    ]),
    faction_pitborn: Object.freeze([
      'Screen’s scrap, kin! Sweep the freight and burn!',
      'No escorts, no fight — the cargo’s ours, take it!',
      'Leave the shooting. The yard wants that freight!',
    ]),
    faction_free: Object.freeze([
      'Cover’s gone — grab the freight and fly!',
      'The screen fell. Sweep the spill, skip the fight!',
      'Cargo first. Take it and run!',
    ]),
  }),
  pirate_loot_sweep_take: Object.freeze({
    faction_reach: Object.freeze([
      'Freight’s aboard. We’re done here.',
      'Got the goods — cutting loose.',
      'Secured. Nothing left worth shooting at.',
    ]),
    faction_quiet: Object.freeze([
      'Freight secured. Withdrawing.',
      'Taken. Leaving.',
      'The cargo rides with us.',
    ]),
    faction_choir: Object.freeze([
      'The goods join the verse. We depart.',
      'Gathered. The pattern moves on.',
      'The freight is held. The fight is finished.',
    ]),
    faction_pitborn: Object.freeze([
      'Load’s aboard, kin — the yard eats tonight!',
      'Freight’s ours. We’re gone!',
      'Took the goods. Keep the wreck!',
    ]),
    faction_free: Object.freeze([
      'Freight’s in. We’re out.',
      'Got what we came for — flying!',
      'Cargo secured. Enjoy the silence.',
    ]),
  }),
  pirate_pod_hunt_capture: Object.freeze({
    faction_reach: Object.freeze([
      'Pod’s ours. Ransom goes to whoever pays.',
      'Pod’s on the hook. The crew rides with us until someone pays.',
      'Got the pod, friend. Survivors keep breathing — for a price.',
    ]),
    faction_quiet: Object.freeze([
      'Pod taken.',
      'The crew is ours.',
      'Ransom. Not rescue.',
    ]),
    faction_choir: Object.freeze([
      'The pod is gathered. The crew joins the verse.',
      'Taken in. The survivors will be kept.',
      'The Pattern holds the pod now. Do not ask for it back.',
    ]),
    faction_pitborn: Object.freeze([
      'Got the pod, kin. Crew rides with the yard till someone pays.',
      'Pod’s hooked. Survivors are scrap that talks — name a price.',
      'Pod’s ours. The yard keeps what the lane drops.',
    ]),
    faction_free: Object.freeze([
      'Pod’s aboard. The crew lives — ransom is the fare home.',
      'Pod secured. Someone pays, or they ride a long way.',
      'Got the pod. The survivors stay with us until it’s settled.',
    ]),
  }),
});

/**
 * One pod-hunt line for a pirate hull. Deterministic (integer index); an unknown faction speaks the
 * Reach register; an unknown key is null so a caller can stay silent rather than invent text.
 */
export function podHuntBarkFor(key, factionId, index) {
  const cell = (key && Object.hasOwn(POD_HUNT_BARKS, key)) ? POD_HUNT_BARKS[key] : null;
  if (!cell) return null;
  const lines = (factionId && Object.hasOwn(cell, factionId) && cell[factionId]) || cell.faction_reach;
  const line = lines[pickIndex(index, lines.length)] || lines[0];
  return typeof line === 'string' && line.length ? line : null;
}

// ── A shattered rock floods the lane with loose ore (THE WORLD ANSWERS, C8) ──────────────────
//
// Event lines, not BARK_SITUATIONS. `economy:oreFlood` is the receipt of a rock the PLAYER broke
// that dumped real ore on the lane; barkDirector picks ONE speaker per body — a working hull
// nearby (the neutral working-belt register), else the local station's desk, in Dock-control
// (lawful) or Yardmaster (everyone else) register, the same split economy.js uses for the
// dock-slam notice. `{ore}` is the commodity's display name lower-cased ("iron ore"), or "ore"
// when the receipt names none. The desk lines carry their own sender prefix: they are text on the
// bark channel, not a popup.
export const ORE_FLOOD_BARKS = Object.freeze({
  working: Object.freeze([
    'Loose {ore} all over the lane — somebody cracked a seam. Scooping.',
    'Free {ore} on the chart. Haulers, you’re welcome.',
    'That rock let go of all its {ore} at once — scoop it before it drifts.',
  ]),
  dock_control: Object.freeze([
    'Dock control: loose {ore} in the lane — mind the pattern, scoop clear of traffic.',
    'Dock control: a rock came apart out there, {ore} adrift — recover it clear of the approach.',
    'Dock control: free {ore} in the lane, the price will sag — salvage crews, clear it.',
  ]),
  yardmaster: Object.freeze([
    'Yardmaster: loose {ore} in the lane — somebody shot us a surplus. Haul it in.',
    'Yardmaster: rock split and spilled {ore} — good for the yard, bad for the price.',
    'Yardmaster: free {ore} on the lane. Come and get it, haulers.',
  ]),
});

/**
 * One ore-flood line. Deterministic (integer index); an unknown register speaks the working-belt
 * line; an absent ore name reads as plain "ore".
 */
export function oreFloodBarkFor(register, index, oreName) {
  const lines = (register && Object.hasOwn(ORE_FLOOD_BARKS, register) && ORE_FLOOD_BARKS[register])
    || ORE_FLOOD_BARKS.working;
  const line = lines[pickIndex(index, lines.length)] || lines[0];
  const ore = typeof oreName === 'string' && oreName.trim() ? oreName.trim().toLowerCase() : 'ore';
  return line.replace(/\{ore\}/g, ore);
}

// ── The station calls its own routine (CH-63 stations as places) ───────────────────────────────
//
// Event lines, not BARK_SITUATIONS. The station side-event director runs the berth's day — a
// hauler on final, a patrol out of the bay, a drone on the plating, a tug on the ring, a dish
// sweep, a dark runner, a slag pour — and draws it, but the station never said a word about its
// own life. barkDirector speaks ONE line for a side event the pilot is close enough to see, in the
// desk register economy.js and the ore-flood notice already split: Dock control for a lawful house,
// Yardmaster for everyone else. A lawful desk never announces a lights-out runner — that kind has
// only a Yardmaster line, and a missing kind is silence, never an invented line.
export const STATION_PA_BARKS = Object.freeze({
  dock_control: Object.freeze({
    hauler_dock: Object.freeze([
      'Dock control: inbound freighter on final. Keep the approach clear.',
      'Dock control: hauler easing onto the berth line. Hold your drift off the ring.',
    ]),
    patrol_launch: Object.freeze([
      'Dock control: patrol wing launching. Clear the apron.',
      'Dock control: bay doors open, patrol outbound. Give them the lane.',
    ]),
    repair_drone: Object.freeze([
      'Dock control: maintenance drone on the hull. Mind your wash near the plating.',
      'Dock control: hull crew out on the skin this shift. Thrusters low near the ring.',
    ]),
    cargo_tractor: Object.freeze([
      'Dock control: tractor towing a pod round the ring. Do not cut its line.',
      'Dock control: cargo tug working the docking orbit. Pass astern of it.',
    ]),
    sensor_sweep: Object.freeze([
      'Dock control: calibration boom slewing. Expect a ping across your scope.',
      'Dock control: array sweep in progress. The return is ours, not yours.',
    ]),
    slag_pour: Object.freeze([
      'Dock control: slag run from the smelter vents. Stay off the outbound chute.',
      'Dock control: hot pour on the outbound lane. Do not fly the glow.',
    ]),
  }),
  yardmaster: Object.freeze({
    hauler_dock: Object.freeze([
      'Yardmaster: freighter coming in heavy. Out of its way.',
      'Yardmaster: hauler on the berth line. Park your drift somewhere else.',
    ]),
    patrol_launch: Object.freeze([
      'Yardmaster: our guns are going out. The lane is theirs for a minute.',
      'Yardmaster: escort launching. Don’t make them nervous.',
    ]),
    repair_drone: Object.freeze([
      'Yardmaster: patch drone on the plating again. Wash low, it bills by the dent.',
      'Yardmaster: crew’s welding the skin. Keep your exhaust to yourself.',
    ]),
    cargo_tractor: Object.freeze([
      'Yardmaster: tug hauling a pod round the ring. Cut its line and you buy the pod.',
      'Yardmaster: tractor working the orbit. Go round it.',
    ]),
    sensor_sweep: Object.freeze([
      'Yardmaster: dish is swinging. If your scope blinks, that was us.',
      'Yardmaster: array sweep running. Nothing to see, so don’t look.',
    ]),
    quiet_dock: Object.freeze([
      'Yardmaster: runner coming in dark. You didn’t see it.',
      'Yardmaster: lights-out arrival on the line. Eyes front, pilot.',
    ]),
    slag_pour: Object.freeze([
      'Yardmaster: slag going out the chute. Fly the glow and you’re scrap.',
      'Yardmaster: hot pour on the outbound. Keep clear unless you like melt.',
    ]),
  }),
});

/**
 * The desk line for a side-event kind in a register, or null when that desk has nothing to say
 * about that kind (an unknown kind, or a lawful desk asked about a dark runner).
 */
export function stationPaBarkFor(register, kind, index) {
  const desk = register && Object.hasOwn(STATION_PA_BARKS, register) ? STATION_PA_BARKS[register] : null;
  const lines = desk && kind && Object.hasOwn(desk, kind) ? desk[kind] : null;
  if (!lines || !lines.length) return null;
  const line = lines[pickIndex(index, lines.length)] || lines[0];
  return typeof line === 'string' && line.length ? line : null;
}

// ── A tumbling heavy's point defence rakes its own battle line (THE WORLD ANSWERS, C10) ──────
//
// Spoken by a hull on the raked line (barkDirector, once per tumble episode) — the "check fire,
// that's our own guns" moment, one neutral combat register for every faction.
export const TUMBLE_RAKE_BARKS = Object.freeze([
  'Her guns are swinging through us — break off the line!',
  'That heavy’s tumbling and her battery is raking us — clear her arc!',
  'Point defence is sweeping our own line — scatter, scatter!',
]);

export function tumbleRakeBarkFor(index) {
  const line = TUMBLE_RAKE_BARKS[pickIndex(index, TUMBLE_RAKE_BARKS.length)] || TUMBLE_RAKE_BARKS[0];
  return typeof line === 'string' && line.length ? line : null;
}

// ── A wreck the player threw kills (the ricochet gets noticed) ────────────────────────────────
//
// Spoken by a surviving wingmate of the hull that died of momentum the player authored
// (`combat:thrownWreck`, barkDirector, once per victim): the "it was still moving when it hit"
// moment. One register for every faction — the physics did this, not a grudge.
export const THROWN_WRECK_BARKS = Object.freeze([
  'It was still tumbling when it hit. You threw it.',
  'They were already wrecked — you just aimed the wreck!',
  'Nobody shot them. The hull you sent in did it.',
  'That collision was yours. You knew it was still moving.',
]);

export function thrownWreckBarkFor(index) {
  const line = THROWN_WRECK_BARKS[pickIndex(index, THROWN_WRECK_BARKS.length)] || THROWN_WRECK_BARKS[0];
  return typeof line === 'string' && line.length ? line : null;
}

// ── A failing hull confesses before it is a distress mission ──────────────────────────────────
//
// Spoken by the hull whose main drive just died (`combat:subsystemDisabled`, barkDirector, once
// per drive-down episode, inside combat-radio reach): "we are not going anywhere" reaches the
// band while the hull is still a person with a problem, not a posthumous distress or a silent
// slab a tender silently drags. One register for every faction — the drive did this, not a
// grudge. `{place}` is the sector the hull is adrift in, so the mayday names where to look.
export const ADRIFT_CONFESSION_BARKS = Object.freeze([
  'Drive\'s dead. We are adrift at {place} — hull\'s fine, heading\'s gone.',
  'We\'ve lost the drive. Drifting at {place}; this is not a drill.',
  'Main drive just quit. We are a rock now, {place} — anybody close?',
  'No drive, no steer. Adrift at {place}. Somebody log that.',
]);

export function adriftConfessionBarkFor(index, place) {
  const line = ADRIFT_CONFESSION_BARKS[pickIndex(index, ADRIFT_CONFESSION_BARKS.length)] || ADRIFT_CONFESSION_BARKS[0];
  if (typeof line !== 'string' || !line.length) return null;
  const where = typeof place === 'string' && place.length ? place : 'the drift';
  return line.replace('{place}', where);
}

// ── Dock control remembers the pilot (THE WORLD REMEMBERS, U-E) ──────────────────────────────
//
// Spoken once on `dock:docked` when the station's faction weighs the Record at or past ±4. The
// frame is dock control's greeting; `{deed}` is one line from deedPhrases (voice 'grievance' for
// the cold bank, 'praise' for the warm one), `{place}` the station's name, `{faction}` its house.
// barkDirector owns the listener and marks the deed told only when the bark is accepted.
export const DOCK_DEED_BARKS = Object.freeze({
  cold: Object.freeze([
    'Dock control: your hull is on file here, pilot. {deed}',
    'Dock control: {faction} has a folder on you. Keep your hands off the ring. {deed}',
    'Dock control: clearance granted, under protest. {deed}',
    'Dock control: {place} remembers you. {deed}',
  ]),
  warm: Object.freeze([
    'Dock control: welcome back, pilot. {deed}',
    'Dock control: {faction} keeps a dock ready for you. {deed}',
    'Dock control: good to see your transponder again. {deed}',
    'Dock control: priority approach for you at {place}. {deed}',
  ]),
});

/** One dock-control greeting; null for an unknown tone or an empty deed line. */
export function dockDeedBarkFor(tone, index, tokens = {}) {
  const lines = (tone && Object.hasOwn(DOCK_DEED_BARKS, tone)) ? DOCK_DEED_BARKS[tone] : null;
  const deed = typeof tokens.deed === 'string' ? tokens.deed.trim() : '';
  if (!lines || !deed) return null;
  const line = lines[pickIndex(index, lines.length)] || lines[0];
  return line
    .replace(/\{deed\}/g, deed)
    .replace(/\{place\}/g, tokens.place || 'this station')
    .replace(/\{faction\}/g, tokens.faction || 'This house');
}

// ── Law step receipts: CONTROL voices what the law just did ──────────────────────────────────
//
// FB-040 — event lines, not a BARK_SITUATION, and deliberately one line each: these are receipts
// in the lawful register, not personality chatter. The speaker is the lawful channel itself — a
// responder hull close enough to carry it, or the control desk when the receipt lands docked or
// off-radio. barkDirector owns the subscriptions and the per-incident dedupe; nothing else
// should speak these rows.

export const LAW_STEP_BARKS = Object.freeze({
  'law:fineAssessed': 'There’s a fine on your head. Pay it.',
  'law:sanctuaryWithdrawal': 'Lost them at the ring. Pull back.',
  'law:responseDeferred': 'All crews out. You’ll have to wait.',
  'law:incidentResolved': 'Approach is clear. Go through.',
  'law:wantedWarrantReleased': 'Warrant’s off the board. Call off the hunt.',
  'law:distressRaised': 'Heard your call. Patrol’s headed your way.',
});

/** The lawful-register receipt line for a law event; null for anything outside the corpus. */
export function lawStepBarkFor(eventName) {
  const line = eventName && Object.hasOwn(LAW_STEP_BARKS, eventName) && LAW_STEP_BARKS[eventName];
  return typeof line === 'string' && line.length ? line : null;
}

// law:response rows speak per action, not per event: today the weir gate's bolt filing, in
// the booth's own customs register. The read bolt names what the gate kept — the manifest it
// held before the hull ran; the speed run files the silhouette. These are the lawful channel
// confirming the paperwork the immediate alert only shouted about.
export const LAW_RESPONSE_BARKS = Object.freeze({
  read_bolt: 'Gate control: the read held half your manifest — report to the booth or wear the flag.',
  unread_transit: 'Gate control: unread transit filed. The lane checkpoints have your silhouette.',
});

export function lawResponseBarkFor(payload) {
  if (!payload || payload.action !== 'weir_bolt') return null;
  return payload.kind === 'read_bolt'
    ? LAW_RESPONSE_BARKS.read_bolt
    : LAW_RESPONSE_BARKS.unread_transit;
}

// ── Passengers are people — the person a contract is about ───────────────────────────────────
//
// A passenger job used to be one sentence: a seat count with a fee. These corpora make the fare a
// person — a name minted per offer from (seed, offerId), one "why I'm traveling" line printed on
// the board, and three beats spoken on the existing comms seams (boarding on undock, a mid-run
// line at the route midpoint, an arrival line quoted in the settlement receipt). Register is the
// Frontier's: plainspoken, live-and-let-live — a fare talks like a person, not like a faction.
// Pure data + index selectors, same as every corpus above: the CALLER derives the index from
// hash32(state seed, mission/offer id) so lines are stable across save/load with no rng spend.
//
// Tokens: {name} the passenger (resolved by the caller), {dest} the destination station name.
export const FRONTIER_FIRST_NAMES = Object.freeze([
  'Orion', 'Kael', 'Voss', 'Mira', 'Juno', 'Sable', 'Ren', 'Thane', 'Lyra', 'Dax',
  'Cira', 'Nev', 'Soren', 'Tova', 'Zara', 'Calder', 'Rhea', 'Vek', 'Inara', 'Koda',
  'Maeve', 'Cassius', 'Lira', 'Draven', 'Ember', 'Tycho', 'Neve', 'Ash', 'Selene', 'Rook',
  'Brynn', 'Orin', 'Callum', 'Vesper', 'Idris', 'Sully', 'Kira', 'Jace', 'Nova', 'Petra',
  'Okafor', 'Bly', 'Tallis', 'Imra', 'Havel', 'Marn', 'Cole', 'Del',
]);

export const FRONTIER_LAST_NAMES = Object.freeze([
  'Vance', 'Ashford', 'Kellan', 'Revik', 'Solari', 'Morrow', 'Quade', 'Theron',
  'Aldric', 'Craine', 'Falken', 'Stroud', 'Varek', 'Holden', 'Rennick', 'Deckard',
  'Torren', 'Briggs', 'Calloway', 'Sagan', 'Tull', 'Graves', 'Huxley', 'Kepler',
  'Madsen', 'Oakes', 'Stark', 'Merrik', 'Calder', 'Voss',
  'Fairweather', 'Gannet', 'Hales', 'Latch', 'Morro', 'Penn', 'Stow', 'Dock',
]);

// The one-line "why I'm traveling" printed under the board row. {dest} always resolves.
export const PASSENGER_WHY_LINES = Object.freeze([
  'Work at {dest} starts when I sign in, and I am already late.',
  'Family question at {dest}. Thirty cycles of silence, one answer owed.',
  '{dest} has a med wing that still owes me a scan.',
  'A name at {dest} remembers me. That is the whole plan.',
  'Bought a berth at {dest} sight unseen. Sight stays unseen.',
  'Everything I own is one case, and {dest} is where the case is going.',
  'The lanes I ran are closed. {dest} is the road that is left.',
  'I heard {dest} pays debt collectors. I am one, and I am owed.',
  'Contract at {dest}, three cycles, no extensions. Same as anyone.',
  'Not running from anything. Ask me again at {dest} and I may answer.',
  'My hull is in the impound at {dest}. Paying it out is the whole trip.',
  '{dest} hires loaders by the cycle. My back has two good ones left.',
  'Someone at {dest} still owes a wedding. Mine. It keeps.',
  'The manifest says one passenger. The manifest, for once, is right.',
]);

// The three riding beats. board: spoken as the umbilical clears. midrun: once, at the route
// midpoint (or on the destination-sector crossing, whichever lands first). arrive: quoted in
// the settlement receipt, so the job closes in the fare's words, not the board's.
export const PASSENGER_BEATS = Object.freeze({
  board: Object.freeze([
    'Thanks for the seat. I travel quiet — no stops unless the hull complains.',
    'I will be in the back with my case. Wake me when the marker turns.',
    'Paid in full, so the trip stays boring. Boring is the point.',
    'If anyone hails us, I am cargo. Boring, lawful cargo.',
    'First lift off this rock in three cycles. Try not to die, hm?',
    'Couch is fine, the case stays on my knees. Punch it when you are ready.',
    'You fly, I nap. Wake me for anything louder than a customs ping.',
    'No stops, no questions, and nobody looks in the case. Deal and deal.',
    'My papers are better than my name. Fly the papers, forget the name.',
    'Third pilot this cycle. The other two asked the wrong questions.',
    'I am owed two favors in the drift and none here. Let us fix that.',
    'If you see my cousin\'s hull out there, do not wave. He owes me money.',
  ]),
  midrun: Object.freeze([
    'Halfway, by my count. The seat still beats walking.',
    'You fly steady. That is the whole review.',
    'I keep watching the marker like it moves. It does not. Keep going.',
    'Something shifted in the hold. Probably mine. Probably.',
    'When we land, leave the manifest to me. It is simpler that way.',
    'Quiet run so far. Do not jinx it by agreeing.',
    'The old pilot I rode with said lanes feel shorter talking. Talk.',
    'I used to fly this lane myself. You take the bend tighter. Better.',
    'That beacon blinks the same as it did twenty years ago. Same debt, too.',
  ]),
  arrive: Object.freeze([
    'You got me here in one piece. That puts you ahead of my last pilot.',
    'Keep the hatch quiet and open — I was never on your manifest.',
    'If anyone asks who flew me: nobody. But it was you, and I am grateful.',
    'Here is fine. Here is finally fine.',
    'Tell the board the trip was boring. Best thing a trip can be.',
    'Good hull, good hands. I will ask for you by name — not mine.',
    'If my cousin hails you later, you never saw me. Tell him the money is safe.',
    'Land here and forget my face. Remember my tip rate instead.',
  ]),
});

/** One line from a passenger corpus by numeric index (0..2^32). Deterministic; never empty. */
export function passengerBeatLine(kind, index) {
  const pool = (kind && Object.hasOwn(PASSENGER_BEATS, kind)) ? PASSENGER_BEATS[kind] : null;
  if (!Array.isArray(pool) || !pool.length) return '';
  const i = (Number.isFinite(index) ? Math.abs(Math.trunc(index)) : 0) % pool.length;
  const line = pool[i];
  return typeof line === 'string' && line.length ? line : pool[0];
}

// WORLD-35 / WORLD-42. Role registers, not faction patrol-greeting lines. A tourist liner
// must not borrow the freighter hail, and an empty-lot hauler speaks this register only.
export const TOURIST_HAIL_REGISTER = Object.freeze([
  'Scenic liner. The window is the cargo. Mind the glass.',
  'Tour pass. We are looking, not hauling. Hold your lane.',
  'Liner on the view. Passengers at the ports. No freight aboard.',
  'Sightseeing run, scheduled and dull. The itinerary is the insurance.',
  'Passenger manifest reads tourists. The telescope reads everything else.',
]);

export const HAULER_REGISTER = Object.freeze([
  'Empty lot. I burned the lane for nothing.',
  'Berth is bare. Somebody posted a ghost.',
  'No load on the pad. I am not waiting on a rumour.',
]);

// 363 — THE GRANDEE. The lanes' one celebrity: old, huge, and aware of both. Her pass-by
// hail is a famous ship sounding famous, not a freighter chirp with a bigger hull.
export const GRANDEE_REGISTER = Object.freeze([
  'Easy on the burn, pilot. I was crossing lanes before your keel was laid.',
  'GRANDEE-1. Yes, the Grandee. Wave if you like — I see everything this big.',
  'Mind the wake, small fry. She takes a while to argue with.',
]);

export function grandeeHailFor(rng) {
  return GRANDEE_REGISTER[pickIndex(rng, GRANDEE_REGISTER.length)];
}

// The wreck-field rival cutter (aftermathWrecks ecology). The contest over a fresh wreck is
// a spoken scene now: the claim when it starts cutting, the yield when its hull is pressed,
// and the departure that names what it took.
export const RIVAL_SCAVENGER_REGISTER = Object.freeze({
  claim: [
    'Claiming a cut of this field. First come is first served, friend — nothing personal.',
    'This wreck has my name in the ledger already. Find your own rock.',
    'Rival cutter on the hull. The pool is big enough for both of us — barely.',
  ],
  pressured: [
    'Take it! Take it, it is yours — I am not dying for a hold of scrap!',
    'DROPPING THE CUT — hull is coming apart. Tell the pool I quit!',
    'Fine! Half is yours! The other half keeps me breathing!',
  ],
  departed: [
    'Hold is full. Your rock, my cut — nothing personal.',
    'That is my take banked. Next time, work faster.',
    'Full hold, running the lane. The scavenger tax is real.',
  ],
});

export function rivalScavengerLineFor(kind, rng) {
  const table = (kind && Object.hasOwn(RIVAL_SCAVENGER_REGISTER, kind)) ? RIVAL_SCAVENGER_REGISTER[kind] : null;
  if (!table || !table.length) return '';
  return table[pickIndex(rng, table.length)];
}

// Spill vultures (traffic spill convergence). The open-lane cousin of the rival
// cutter: the arrival names the claim, the player's scoop earns one warning pass,
// and the getaway names the take. One line each, per vulture.
export const SPILL_VULTURE_REGISTER = Object.freeze({
  dispatch: [
    'Fresh spill on the scope. Moving for the pods — first cut is mine.',
    'Cargo in the black, unclaimed. Coming about.',
    'That wreck just opened its hold. Mine before it drifts.',
  ],
  race: [
    'Those pods are spoken for. Back off, pilot.',
    'I saw the spill first! That is theft of salvage.',
    'Scoop my claim again and we have a problem.',
  ],
  departed: [
    'Hold secured. The spill fed the vultures, like it always does.',
    'Pods banked. You scooped the scraps — enjoy.',
    'Full hold outbound. Slow hands eat vacuum.',
  ],
});

export function spillVultureBarkFor(kind, rng) {
  const table = (kind && Object.hasOwn(SPILL_VULTURE_REGISTER, kind)) ? SPILL_VULTURE_REGISTER[kind] : null;
  if (!table || !table.length) return '';
  return table[pickIndex(rng, table.length)];
}

// CH-61 — pilot personality hails. A tempered pilot answers a close pass in its
// own register, not its role's: the voice is the tell that this hull drives
// differently because someone with a temperament is in the seat.
export const PILOT_PERSONALITY_HAILS = Object.freeze({
  cautious: Object.freeze({ register: 'pilot-cautious', lines: Object.freeze([
    'Wide berth coming through. No sudden moves, no incidents.',
    'Slow and boring gets the freight there. Watch my spacing.',
    'I brake early for a reason. The paperwork proves it.',
  ]) }),
  cocky: Object.freeze({ register: 'pilot-cocky', lines: Object.freeze([
    'Lane is clear, pedal is down. Try to keep up.',
    'Nobody carries this run faster. Nobody.',
    'Tight gap, full burn. Space is wide if you are good.',
  ]) }),
  panicky: Object.freeze({ register: 'pilot-panicky', lines: Object.freeze([
    'Too close! Too close! Give me room, give me room!',
    'Who taught you to fly? Stay back from my hull!',
    'Everything out here wants to kill me. Keep your distance!',
  ]) }),
  veteran: Object.freeze({ register: 'pilot-veteran', lines: Object.freeze([
    'Twelve thousand runs and no claims. Steady as she goes.',
    'Formation spacing is not decoration. Hold your line.',
    'Seen every trick this lane has. Fly predictably, friend.',
  ]) }),
});

export function pilotPersonalityHailFor(kind, rng) {
  const cell = kind && Object.hasOwn(PILOT_PERSONALITY_HAILS, kind) ? PILOT_PERSONALITY_HAILS[kind] : null;
  if (!cell || !cell.lines.length) return null;
  return { register: cell.register, text: cell.lines[pickIndex(rng, cell.lines.length)] };
}

// Gratitude parcel — the captain whose load you saved sends it ahead. One line,
// spoken from the hull that owed you, as the gift pod clears the bay.
export const GRATITUDE_PARCEL_REGISTER = Object.freeze([
  'There — a case sent ahead. You kept her flying, captain.',
  'Owed you since the raid. Case is away — it is yours.',
  'Delivery done, debt paid. Watch for my pod, friend.',
]);

export function gratitudeParcelBarkFor(rng) {
  return GRATITUDE_PARCEL_REGISTER[pickIndex(rng, GRATITUDE_PARCEL_REGISTER.length)];
}

// A freight raider clearing its escape leash (encounterScripts freight-custody). The thief
// names its own take as it goes — one line per hull, spoken over the getaway transponder burn.
export const FREIGHT_RAIDER_ESCAPE_REGISTER = Object.freeze([
  'Pods secured. The hauler\'s loss is my margin — chase the wake if you want it back.',
  'Freight\'s ours. Transponder\'s going dark — spend the fuel if you\'re feeling rich.',
  'Full hold, clean lane. That cargo was never yours, friend.',
]);

export function freightRaiderEscapeBarkFor(rng) {
  return FREIGHT_RAIDER_ESCAPE_REGISTER[pickIndex(rng, FREIGHT_RAIDER_ESCAPE_REGISTER.length)];
}

export function touristHailFor(rng) {
  return TOURIST_HAIL_REGISTER[pickIndex(rng, TOURIST_HAIL_REGISTER.length)];
}

export function haulerRegisterBarkFor(rng) {
  return HAULER_REGISTER[pickIndex(rng, HAULER_REGISTER.length)];
}

// Mute-role work hails: the seven working silhouettes that used to fly past in
// silence name their work on a close pass. Three lines each, deterministic pick.
export const COURIER_HAIL_REGISTER = Object.freeze([
  'Packet run. Sealed and timed — do not slow me down.',
  'Courier on the clock. The lane is my manifest.',
  'Small hull, fast lane. Clear the wake, pilot.',
]);
export const CUSTOMS_HAIL_REGISTER = Object.freeze([
  'Customs pass. Papers ready keeps us both moving.',
  'Patrol on the beat. Fly clean and we stay friendly.',
  'Inspection lane. Nothing personal — hold your line.',
]);
export const SALVOR_HAIL_REGISTER = Object.freeze([
  'Salvor working. That wreck is spoken for — the pool knows.',
  'Cutter on the hull. Mind the shear line, friend.',
  'Scrap claim. I cut where I please and log what I take.',
]);
export const SURVEYOR_HAIL_REGISTER = Object.freeze([
  'Survey pin. I am mapping, not mining — mind the sweep.',
  'Surveyor on station. The rock gets measured before it gets cut.',
  'Pin running. Hold clear of the scan cone.',
]);
export const TENDER_HAIL_REGISTER = Object.freeze([
  'Tender on call. Somebody out there needs a wrench, not a gun.',
  'Yard tender. I fix what the lane breaks — wave if you need me.',
  'Repair tender passing. Keep it slow near the work face.',
]);
export const TUG_HAIL_REGISTER = Object.freeze([
  'Tug on the tow. Heavy line out — give us room.',
  'Yard tug. The load decides where we go, not me.',
  'Tow working. Stay out of the line and we all get home.',
]);
export const RESCUE_HAIL_REGISTER = Object.freeze([
  'Rescue lifter. If you are breathing, you are my business.',
  'Rescue on patrol. Pods first, questions later.',
  'Lifter passing. Nobody gets left on a cold rock today.',
]);

export function courierHailFor(rng) {
  return COURIER_HAIL_REGISTER[pickIndex(rng, COURIER_HAIL_REGISTER.length)];
}
export function customsHailFor(rng) {
  return CUSTOMS_HAIL_REGISTER[pickIndex(rng, CUSTOMS_HAIL_REGISTER.length)];
}
export function salvorHailFor(rng) {
  return SALVOR_HAIL_REGISTER[pickIndex(rng, SALVOR_HAIL_REGISTER.length)];
}
export function surveyorHailFor(rng) {
  return SURVEYOR_HAIL_REGISTER[pickIndex(rng, SURVEYOR_HAIL_REGISTER.length)];
}
export function tenderHailFor(rng) {
  return TENDER_HAIL_REGISTER[pickIndex(rng, TENDER_HAIL_REGISTER.length)];
}
export function tugHailFor(rng) {
  return TUG_HAIL_REGISTER[pickIndex(rng, TUG_HAIL_REGISTER.length)];
}
export function rescueHailFor(rng) {
  return RESCUE_HAIL_REGISTER[pickIndex(rng, RESCUE_HAIL_REGISTER.length)];
}

// fh2-u-traffic-radio — calm lane radio in role. These are the periodic working lines a
// hauler, courier, miner or patrol keys on the open channel when nothing is wrong: the
// lane sounds inhabited before the player touches it. Distinct from the pass-by hails
// above (a close pass earns one hail) and from HAULER_REGISTER (the empty-berth grumble):
// traffic requests one of these through the voice arbiter, rate-capped per role.
export const TRAFFIC_RADIO_REGISTER = Object.freeze({
  hauler: Object.freeze([
    'Mule convoy on the bearing. Holding lane, holding schedule.',
    'Heavy haul, light conversation. Keep clear of the wake.',
    'Freight to the gate on time. Mind the drift, friend.',
    'Loaded and rolling slow. Brakes early, arrives honest.',
    'Hauler on approach. Give us the wide line, please.',
  ]),
  courier: Object.freeze([
    'Packet run, sealed and timed. The clock is the cargo.',
    'Courier through the lane. Do not pace me, pilot.',
    'Light hull, hard schedule. Clear the wake please.',
    'Sealed pouch to the dock. No stops on my manifest.',
    'Fast lane, short words. Courier passing.',
  ]),
  miner: Object.freeze([
    'Barge on the face. Rock pays slow, cuts pay honest.',
    'Mining barge working the seam. Mind the sweep, friend.',
    'Cutting now, hold is filling. Keep clear of the line.',
    'Pelican on station. Dust in the seals, ore in the hold.',
    'Working the belt face. Slow hands, full bucket.',
  ]),
  patrol: Object.freeze([
    'Patrol on the beat. Transponder lit, lane held.',
    'System patrol passing. Fly the number and we stay friendly.',
    'Wasp on station. Eyes on the lane, guns cold.',
    'Patrol sweep running. Keep your manifest honest.',
    'Lawful hull on patrol. Nothing to file today.',
  ]),
});

/**
 * Runtime voice situations for the calm traffic-radio lines, keyed by role. Deliberately NOT
 * BARK_SITUATIONS (the generated-WAV index contract — it must not grow) and NOT
 * BARK_EVENT_SITUATIONS (every faction must then carry a ≥12-line cell under that key; these
 * lines live here in TRAFFIC_RADIO_REGISTER instead). src/audio/barkVoice.js resolves a
 * situation from this list onto a role voice-parameter set, so each role sounds like itself
 * rather than the `scan` fallback. The `-hail` suffix already tags them `both` in barkPolicy.
 */
export const TRAFFIC_RADIO_SITUATIONS = Object.freeze([
  'hauler-hail', 'courier-hail', 'miner-hail', 'patrol-hail',
]);

/** The traffic-radio voice situation for `role`, or null when the role has no radio register. */
export function trafficRadioSituationFor(role) {
  const key = String(role || '').toLowerCase();
  if (!Object.hasOwn(TRAFFIC_RADIO_REGISTER, key)) return null;
  return `${key}-hail`;
}

/** One calm traffic-radio line for `role`, or null when the role has no radio register. */
export function trafficRoleRadioFor(role, rng) {
  const key = String(role || '').toLowerCase();
  const lines = Object.hasOwn(TRAFFIC_RADIO_REGISTER, key) ? TRAFFIC_RADIO_REGISTER[key] : null;
  if (!lines || !lines.length) return null;
  return { register: key, text: lines[pickIndex(rng, lines.length)] };
}

/** Tourist, hauler, Grandee, and working-role pass-by lines. */
export function trafficRoleHail(role, rng) {
  const key = String(role || '').toLowerCase();
  if (key === 'tourist') return { register: 'tourist', text: touristHailFor(rng) };
  if (key === 'hauler') return { register: 'hauler', text: haulerRegisterBarkFor(rng) };
  if (key === 'grandee') return { register: 'grandee', text: grandeeHailFor(rng) };
  if (key === 'courier') return { register: 'courier', text: courierHailFor(rng) };
  if (key === 'customs') return { register: 'customs', text: customsHailFor(rng) };
  if (key === 'salvor') return { register: 'salvor', text: salvorHailFor(rng) };
  if (key === 'surveyor') return { register: 'surveyor', text: surveyorHailFor(rng) };
  if (key === 'tender') return { register: 'tender', text: tenderHailFor(rng) };
  if (key === 'tug') return { register: 'tug', text: tugHailFor(rng) };
  if (key === 'rescue') return { register: 'rescue', text: rescueHailFor(rng) };
  return null;
}

// ── V-01 — sector voice ────────────────────────────────────────────────────────────────────────
// Event banks carry reactive flavor; ambient pass-by hails carried none — the same faction pool
// spoke in every one of the twenty-five sectors. `SECTOR_GREETING_BARKS[sectorId]` holds lines a
// LOCAL might say on an open hail: lane rules, hazards, landmarks, rumors. Speaker faction varies,
// so every line stays voice-neutral — no house register, no names a stranger could not know.
export const SECTOR_GREETING_BARKS = Object.freeze({
  sector_helios_prime: Object.freeze([
    'Core control has the lane painted tight today. Fly the number.',
    'First time in the Prime? Keep your transponder loud.',
    'Everything here is insured. Try to look insurable.',
    'The yard takes anything. The yard prices everything.',
    'Checkpoint Niner reads every manifest twice. File clean.',
    "Procession's walking past Smear Marker 7. Give it room.",
    "The Pit Line bearing isn't for sightseers. Hold your lane.",
    'Helios Weigh-Point counted the raid twice. Nobody pays for the second.',
    "Helios Bay 7 runs cold. Don't ask what's in the lockers.",
    "Shift Bell 3 rang early. Somebody's getting docked pay.",
  ]),
  sector_ceres_belt: Object.freeze([
    'Dust off Ceres gets in the seals and the pay.',
    'Rock pays slow but rock pays. Ask anybody floating here.',
    'Watch your paint. The claims office is backed up a week.',
    'Half these rocks are spoken for. The other half are watched.',
    'Inbound Weigh Pin says eighteen minutes. It lies on bad shifts.',
    "The Kettle Line's shedding off the gate approach. Mind your drift.",
    "Second Measure Shipbreak's paying by the plate. Bring a cutter.",
    'Follow the Refinery Flare Rack in. The scale pays honest.',
    'Belt Outpost buys ore. Ceres Refinery buys better. Fly the extra.',
    "Wreck Cathedral's lit again. Insurers want nobody near it.",
  ]),
  sector_tethys_junction: Object.freeze([
    'Every lane crosses here once. Wave like you mean to come back.',
    'Junction rule: brake early, hail late, hit nothing painted.',
    'Three lanes in, three out. The middle belongs to whoever pays.',
    'Read the whole map from this junction if you watch long enough.',
  ]),
  sector_vesta_forge: Object.freeze([
    'The forge never sleeps. Neither do the invoices.',
    'Slag off the foundry floor still glows. Give it room.',
    'Everything metal here was something else yesterday.',
    'Buy your fittings at Vesta or pay double down-lane.',
  ]),
  sector_pallas_drift: Object.freeze([
    'The drift does not forgive a fat hull. Trim or tow.',
    'Half the wrecks out here were somebody\'s shortcut.',
    'Pallas keeps what it catches. Keep moving.',
    'Quiet lanes out here. Quiet is not the same as safe.',
  ]),
  sector_io_reach: Object.freeze([
    'Parcel boat through the Reach pays better than it looks.',
    'The docket machine on the parcel deck weighs everything twice.',
    'Deliveries through the Reach get signed for. Every gram.',
    'Cold run out to the Reach. Keep your cabin heat honest.',
  ]),
  sector_charon_expanse: Object.freeze([
    'Something tethered a wreck out here and never collected.',
    'Charon pays bounties on hulls it half-remembers. Check the writs.',
    'The expanse is wide enough to lose a debt in. Tried it.',
    'An old fight marked this stretch. Read it before you fly it.',
  ]),
  sector_sker_haven: Object.freeze([
    'Haven rule one: the guns stay cold inside the ring.',
    'The bouncer at the ring counts your safeties twice. Land polite.',
    'Sker sells peace at the door. Your teeth stay outside.',
    'Quietest port on the frontier. The quiet is enforced.',
  ]),
  sector_veil_nebula: Object.freeze([
    'In the Veil you fly the beacon, not the horizon.',
    'Saw a shape in the fog once. Hailed it. It was mine.',
    'The Veil eats transponders. Shout louder than the static.',
    'Keep your running lights bright. The fog reads intentions.',
  ]),
  sector_ashfall_reach: Object.freeze([
    'Ash gets into everything past the buoy line. Filter twice.',
    'The Reach rewards the careful and buries the rest in gray.',
    'Nobody charts Ashfall twice the same way. Ask the drifters.',
    'Far end of the map. Act like someone coming back.',
  ]),
  sector_nyx_march: Object.freeze([
    'The march is full of quiet hulls. Something keeps it tidy.',
    'Wrecks out here get swept before you finish circling. Mind the sweeper.',
    'Evidence does not last on the march. Photograph fast.',
    'The dead outnumber the living in Nyx. Speak respectfully on comms.',
  ]),
  sector_hyperion_cut: Object.freeze([
    'The Cut is shorter than the long way for a reason.',
    'Scrapes on every hull through Hyperion. The walls collect tolls.',
    'Keep center in the Cut and mind the overhangs.',
    'Fast lane through Hyperion, if your paint can afford it.',
  ]),
  sector_kepler_scar: Object.freeze([
    'The scar remembers every fight. Something out here prints the receipts.',
    'Score enough kills in the scar and the feed learns your name.',
    'Kepler keeps a tally board nobody admits to reading.',
    'A printer counts the dead out here. The paper never lies.',
  ]),
  sector_orcus_shadow: Object.freeze([
    'The debris ring at Orcus moves like something herds it.',
    'Loose rock out there always drifts home. Nobody claims the dog work.',
    'The tide line holds a flock together. Strange thing to watch.',
    'A shepherd counts its flock out there. You will hear it.',
  ]),
  sector_rhea_cinder: Object.freeze([
    'The cinder rates every fight it sees. Watch the board.',
    'Somebody keeps score at the rail in Rhea. Shoot pretty.',
    'The pit crowd cheers a clean kill. They remember sloppy.',
    'Fight inside the ring or the board will not count it.',
  ]),
  sector_haumea_rift: Object.freeze([
    'The crack at Haumea widens a little every cycle. The clamps hold.',
    'Something on the rift holds the ice together. Do not ask.',
    'Spires drift off the rift and get towed back. Steady work.',
    'The rift talks in groans. The crew answers in clamps.',
  ]),
  sector_eris_margin: Object.freeze([
    'The margin charges a toll on everything that drifts. Pay or turn.',
    'A toll-runner wrecked out here once. The memorial marks where.',
    'Eris prices the lane honestly, which is more than most out here.',
    'Everything past the buoy has a price at the margin.',
  ]),
  sector_phoebe_echo: Object.freeze([
    'The crystals out here ring when you strike them right. In order.',
    'Something tunes the song at the echo. Tip when it finishes.',
    'Hit the chimes wrong and the whole field hears you fail.',
    'The echo answers a clean strike. A drone keeps the notes.',
  ]),
  sector_nereid_shoal: Object.freeze([
    'The shoal is shallow where it counts. Ride the markers.',
    'Ice hulls beach on the shoal and stay. Mind where you settle.',
    'Nereid hides its teeth under calm. Sound before you run it.',
    'A memorial buoy marks the crossing. Read it on the way by.',
  ]),
  sector_proteus_well: Object.freeze([
    'The well pulls slow and keeps what it catches.',
    'Deeper than it charts, the well. Sound twice.',
    'Something hauled a driller into the well once. It stayed.',
    'Proteus takes the patient. Take the long line out.',
  ]),
  sector_triton_wake: Object.freeze([
    'Scanned a wreck out here and something copied my scan. Fair trade.',
    'The wake copies everything it loses. So does the archivist.',
    'A drone files the dead on the rim. Bring it a page.',
    'The wake remembers every hull it sank. Ask the archive.',
  ]),
  sector_eunomia_gulf: Object.freeze([
    'The wreck field out here grows gardens. Something plants them.',
    'Race the gardener to a loose hull or lose it.',
    'The gulf buries its dead neatly. The markers say who tended.',
    'Compost pays out here if you feed the pit. The gardener teaches.',
  ]),
  sector_sedna_dark: Object.freeze([
    'The dead buoys on the dark rim burn again. Something relights them.',
    'Fly the dark by the new lamps. They mark the way home.',
    'Sedna eats beacons. A lamplighter out on the rim eats the dark.',
    'The rim glows warmer now. Count the lamps and thank them.',
  ]),
  sector_dione_lane: Object.freeze([
    'The lane scale weighs you honest. Every gram counts out here.',
    'A machine on the lane knows your mass before you dock.',
    'Dione tolls by the gram. Lighten up or pay the difference.',
    'The lane is exact about everything. The scale keeper most of all.',
  ]),
  sector_the_bolus: Object.freeze([
    'You feel the Bolus before the chart admits you are inside it.',
    'Nothing out here hails first. Keep your own light.',
    'The Bolus does not care what you named your ship.',
    'Turn back if the hum bothers you. It does not get quieter.',
  ]),
});

/**
 * Sector-share pick for the ambient pass-by hail (V-01). Returns a sector line for
 * the even-index share of hails in a banked sector, `null` otherwise — the caller
 * falls back to the faction pool, so half the traffic voice stays faction and half
 * sounds local. The share and the line pick ride different bits of the one
 * deterministic per-hull index, so the mix is save-stable.
 */
export function sectorGreetingBarkFor(sectorId, index) {
  const lines = (sectorId && Object.hasOwn(SECTOR_GREETING_BARKS, sectorId) && SECTOR_GREETING_BARKS[sectorId]) || null;
  if (!lines || lines.length === 0) return null;
  const n = Number(index);
  if (!Number.isFinite(n) || n % 2 !== 0) return null;
  const pick = ((Math.floor(n / 2) % lines.length) + lines.length) % lines.length;
  const line = lines[pick];
  return (typeof line === 'string' && line.length) ? line : null;
}

export default {
  BARKS,
  BARK_FACTIONS,
  BARK_SITUATIONS,
  BARK_EVENT_SITUATIONS,
  CONTACT_VOICE_REGISTERS,
  MAERA_FLIGHT_LINES,
  HULL_RECOGNITION,
  HISTORY_RECOGNITION,
  WITNESS_CRIME_BARKS,
  PURSUIT_BARKS,
  SURRENDER_BARKS,
  ESCAPE_TAUNT_BARKS,
  POD_HUNT_BARKS,
  ORE_FLOOD_BARKS,
  DOCK_DEED_BARKS,
  TUMBLE_RAKE_BARKS,
  LAW_STEP_BARKS,
  SECTOR_GREETING_BARKS,
  BAR_GREETING_BARKS,
  BAR_APPROACH_BARKS,
  RIVAL_SCAVENGER_REGISTER,
  SPILL_VULTURE_REGISTER,
  spillVultureBarkFor,
  PILOT_PERSONALITY_HAILS,
  pilotPersonalityHailFor,
  GRATITUDE_PARCEL_REGISTER,
  gratitudeParcelBarkFor,
  FREIGHT_RAIDER_ESCAPE_REGISTER,
  GRANDEE_REGISTER,
  sectorGreetingBarkFor,
  FRONTIER_FIRST_NAMES,
  FRONTIER_LAST_NAMES,
  PASSENGER_WHY_LINES,
  PASSENGER_BEATS,
  barkFor,
  hullRecognitionBarkFor,
  historyBarkFor,
  barGreetingBarkFor,
  barApproachBarkFor,
  witnessCrimeBarkFor,
  pursuitBarkFor,
  surrenderBarkFor,
  escapeTauntBarkFor,
  podHuntBarkFor,
  oreFloodBarkFor,
  dockDeedBarkFor,
  tumbleRakeBarkFor,
  thrownWreckBarkFor,
  lawStepBarkFor,
  lawResponseBarkFor,
  passengerBeatLine,
  witnessSeamLineFor,
  syncWitnessSeamVoice,
  rivalScavengerLineFor,
  freightRaiderEscapeBarkFor,
  grandeeHailFor,
  TOURIST_HAIL_REGISTER,
  HAULER_REGISTER,
  COURIER_HAIL_REGISTER,
  CUSTOMS_HAIL_REGISTER,
  SALVOR_HAIL_REGISTER,
  SURVEYOR_HAIL_REGISTER,
  TENDER_HAIL_REGISTER,
  TUG_HAIL_REGISTER,
  RESCUE_HAIL_REGISTER,
  touristHailFor,
  haulerRegisterBarkFor,
  courierHailFor,
  customsHailFor,
  salvorHailFor,
  surveyorHailFor,
  tenderHailFor,
  tugHailFor,
  rescueHailFor,
  trafficRoleHail,
  TRAFFIC_RADIO_REGISTER,
  TRAFFIC_RADIO_SITUATIONS,
  trafficRadioSituationFor,
  trafficRoleRadioFor,
};

// The same gear has two lives. Name a real record only when the pilot has one. Adventure's job
// board says it; Run Over never does (a death screen is not a shop window).
export function otherDoorHint(door, bestBuild) {
  if (door !== 'adventure') return '';
  const name = typeof bestBuild === 'string' && bestBuild !== 'Starter loadout' ? bestBuild.trim().slice(0, 38) : '';
  return name ? 'Try ' + name + ' again in Swarm. Guns are on loan.'
    : 'Try the guns on loan in Swarm. Earn rigs here for keeps.';
}

// ── RUN OVER ─────────────────────────────────────────────────────────────────────────────────────
// The plate's one line, said to the pilot: the verdict, second person, short, no clerk words
// ("unranked", "ranked score") and no sales pitch. The round is the plate's big figure, so the line
// never says it again. It reads only what the settled result recorded (`result.defeat`'s
// physicalLabel / weapon / source.kind, kills and clock); an unrecorded cause reads from the
// "other" verdict list, never an invented one.
const RUN_OVER_NUMBER_WORDS = Object.freeze([
  'Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
]);
const RUN_OVER_TENS_WORDS = Object.freeze(['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty']);

/** A count under sixty in words ("Twenty", "Forty-five"); figures past that. */
function runOverCountWords(n) {
  if (!Number.isInteger(n) || n < 0) return String(n);
  if (n < 20) return RUN_OVER_NUMBER_WORDS[n];
  if (n < 60) {
    const tens = RUN_OVER_TENS_WORDS[Math.floor(n / 10)];
    return n % 10 ? `${tens}-${RUN_OVER_NUMBER_WORDS[n % 10].toLowerCase()}` : tens;
  }
  return String(n);
}

/** How long the run lasted, said out loud: "Twenty seconds", "Four minutes", "An hour and change".
 *  A run with no clock (null) or under a second says nothing about time, never "Zero seconds". */
function runOverSpan(seconds) {
  if (seconds == null) return null;
  const s = Math.floor(Number(seconds));
  if (!Number.isFinite(s) || s < 1) return null;
  if (s < 60) return `${runOverCountWords(s)} ${pluralWord(s, 'second')}`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${runOverCountWords(m)} ${pluralWord(m, 'minute')}`;
  return 'An hour and change';
}

/** The run's kills, said out loud: "No kills", "One kill", "Twelve kills", "214 kills". */
function runOverKillWords(kills) {
  const k = Math.max(0, Math.floor(Number(kills) || 0));
  if (k === 0) return 'No kills';
  return `${runOverCountWords(k)} ${pluralWord(k, 'kill')}`;
}

// What got you, by the death the receipt recorded (the defeat receipt's physicalLabel or weapon):
// the receipt names a verdict list key in src/data/runOverVerdicts.js, never a line itself.
const RUN_OVER_DEATH_CAUSE = Object.freeze({
  'arena impact': 'wall',
  'thrown mass': 'thrown',
  'hull ram': 'rammed',
  blast: 'blast',
  crush: 'crush',
  self: 'self',
  other: 'other',
});

function runOverDeathCause(defeat) {
  const physical = defeat?.physicalLabel || defeat?.weapon;
  if (typeof physical === 'string' && Object.hasOwn(RUN_OVER_DEATH_CAUSE, physical)) return RUN_OVER_DEATH_CAUSE[physical];
  if (defeat?.source?.kind === 'self') return 'self';
  if (/missile|torpedo|mine|rocket|blast/i.test(physical || '')) return 'blast';
  return 'other';
}

/**
 * Run Over's line for one ending (`kind` from crucible.js swarmPlateKind). Defeat, extracted
 * and win read one line from their verdict list in src/data/runOverVerdicts.js, picked by the
 * run's seed and deepest wave, so the same run always shows the same line:
 *   defeat     "They got you." / "You hit the wall." / "Died as you lived. Briefly." (under 45 s)
 *   retired    "Twenty seconds. No kills. You walked." ("No kills. You walked." with no clock)
 *   extracted  "You took the money and ran."
 *   win        "Still standing."
 */
export function runOverLine(result, kind = 'defeat') {
  if (kind === 'win') return runOverVerdictFrom('win', result);
  if (kind === 'retired') {
    const span = runOverSpan(result?.durationS);
    return [span, runOverKillWords(result?.kills), 'You walked.'].filter(Boolean).join('. ');
  }
  if (kind === 'extracted') return runOverVerdictFrom('extracted', result);
  if (Number(result?.durationS) > 0 && Number(result?.durationS) < RUN_OVER_BRIEF_S) {
    return runOverVerdictFrom('brief', result);
  }
  return runOverVerdictFrom(runOverDeathCause(result?.defeat), result);
}

/** The one practice note, on whichever plate a practice run settles: it did not count. */
export const PRACTICE_RUN_NOTE = 'Practice run. It didn’t count.';
