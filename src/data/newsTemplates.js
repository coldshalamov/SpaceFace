// newsTemplates.js — flavor-themed headline templates for the market news ticker + dock event cards.
// Pure data + a couple of tiny pure helpers. NO imports of live systems, NO DOM, NO Math.random.
//
// The economy (economy.js / economyCycles.js) is already deep but invisible: stations run hidden
// price cycles (stable/volatile/rising/falling/turbulent) and spontaneous events fire on markets
// (shortage / boom / blockade / piracy). This module turns those raw signals into short in-fiction
// headlines, themed to SpaceFace's atmospheric-economy lore:
//   • Silt        — refined atmospheric slurry; the substrate that keeps sectors breathable.
//   • air/canisters — breathable air is a traded scarcity; The Quiet run unmarked canisters.
//   • MTS         — Meridian Trade Syndicate, the trade guild that shorts failing sectors.
//   • Concord     — the atmospheric-viability authority (allocation notices, atmo-debt).
//   • The Quiet   — smuggler network that moves what the syndicates won't.
//
// Templates use {tokens} substituted by the generator in marketNews.js. Every event kind has an
// array of variants; the generator picks one deterministically from a seed hash so the same event
// always reads the same. Keep variants short (one line) — this is a ticker, not prose.

/** Category-level flavor tags so headlines can lean on the atmospheric fiction where it fits.
 *  `noun` is the lowercased prose noun substituted for {noun}; the flags mark which goods get
 *  bespoke scarcity language (air = atmospheric-core, relief = relief cargo). */
export const COMMODITY_FLAVOR = Object.freeze({
  // atmospheric-core goods get bespoke scarcity language
  cmdty_ice_water:    { air: true,  noun: 'water ice' },
  cmdty_volatiles:    { air: true,  noun: 'ice volatiles' },
  cmdty_gas_hydrogen: { air: true,  noun: 'hydrogen feedstock' },
  cmdty_gas_helium3:  { air: true,  noun: 'helium-3' },
  cmdty_fuel_cells:   { air: true,  noun: 'fuel cells' },
  cmdty_medical:      { relief: true, noun: 'medical supplies' },
  cmdty_food:         { relief: true, noun: 'provisions' },
  // --- raw ore ---
  cmdty_ore_iron:          { noun: 'iron ore' },
  cmdty_ore_copper:        { noun: 'copper ore' },
  cmdty_ore_titanium:      { noun: 'titanium ore' },
  cmdty_silicate:          { noun: 'silicate rock' },
  cmdty_ore_platinoid:     { noun: 'platinoid ore' },
  cmdty_ore_bronzium:      { noun: 'nickel ore' },
  cmdty_ore_silverium:     { noun: 'silver ore' },
  cmdty_ore_goldium:       { noun: 'gold ore' },
  cmdty_ore_platinium:     { noun: 'platinum ore' },
  cmdty_ore_einsteinium:   { noun: 'stellarite ore' },
  cmdty_gem_emerald:       { noun: 'raw emerald' },
  cmdty_gem_ruby:          { noun: 'raw ruby' },
  cmdty_gem_diamond:       { noun: 'raw diamond' },
  cmdty_exotic_amazonite:  { noun: 'prism shards' },
  // --- gas / crystal / exotic ---
  cmdty_crystal_silica:    { noun: 'silica crystal' },
  cmdty_crystal_lumin:     { noun: 'phosphor crystal' },
  cmdty_exotic_xenium:     { noun: 'xenium' },
  cmdty_filament_sample:   { noun: 'filament samples' },
  cmdty_live_specimen:     { noun: 'cradled specimens' },
  cmdty_dmc_black_box:     { noun: 'flight recorders' },
  // --- contaminated-salvage bioresources ---
  cmdty_calcified_filament:  { noun: 'calcified filament' },
  cmdty_conductive_fiber:    { noun: 'conductive fiber' },
  cmdty_relay_nodule:        { noun: 'relay nodules' },
  cmdty_membrane_laminate:   { noun: 'membrane laminate' },
  cmdty_cyst_resin:          { noun: 'cyst resin' },
  cmdty_nerve_glass:         { noun: 'nerve glass' },
  cmdty_host_archive_sample: { noun: 'archive samples' },
  cmdty_sterile_shell:       { noun: 'sterile shells' },
  cmdty_spore_chimney_core:  { noun: 'chimney cores' },
  cmdty_interface_tissue:    { noun: 'interface tissue' },
  cmdty_glass_back_scale:    { noun: 'glassback scales' },
  cmdty_spore_catalyst:      { noun: 'spore catalyst' },
  // --- lattice protocol credentials ---
  cmdty_gate_handshake:      { noun: 'handshake tokens' },
  cmdty_inertial_datum:      { noun: 'inertial datums' },
  cmdty_revocation_beacon:   { noun: 'revocation beacons' },
  cmdty_unbroken_lens:       { noun: 'unbroken lenses' },
  // --- refined / site industry / component ---
  cmdty_refined_metals:   { noun: 'refined metals' },
  cmdty_alloys:           { noun: 'composite alloys' },
  cmdty_polymers:         { noun: 'polymers' },
  cmdty_purified_silica:  { noun: 'purified silica' },
  cmdty_regocrete:        { noun: 'regocrete' },
  cmdty_control_unit:     { noun: 'control units' },
  cmdty_comp_hullplate:   { noun: 'hull plate' },
  cmdty_comp_circuitry:   { noun: 'circuitry' },
  // --- tech ---
  cmdty_microchips:       { noun: 'microchips' },
  cmdty_electronics:      { noun: 'electronics' },
  cmdty_quantum_cores:    { noun: 'quantum cores' },
  // --- consumer / luxury ---
  cmdty_consumer_goods:   { noun: 'consumer goods' },
  cmdty_textiles:         { noun: 'textiles' },
  cmdty_luxury_goods:     { noun: 'luxury goods' },
  cmdty_art:              { noun: 'art and antiques' },
  // --- salvage ---
  cmdty_scrap_metal:         { noun: 'scrap metal' },
  cmdty_salvage_electronics: { noun: 'salvage electronics' },
  cmdty_classified_salvage:  { noun: 'classified salvage' },
  // --- contraband ---
  cmdty_narcotics:        { noun: 'contraband narcotics' },
  cmdty_stolen_goods:     { noun: 'stolen goods' },
  // --- military ---
  cmdty_weapons:          { noun: 'weapon systems' },
  cmdty_munitions:        { noun: 'munitions' },
  cmdty_impulse_charge:   { noun: 'impulse charges' },
});

// {name}    -> commodity display name (e.g. "Water Ice")
// {station} -> station display name / id
// {noun}    -> lowercased good noun for prose
export const HEADLINE_TEMPLATES = Object.freeze({
  shortage: [
    '{station} down to the last of its {noun}',
    '{station} needs {noun} before next shift',
    'MTS shorts {station} as {noun} stocks collapse',
    '{station} rations {noun} as prices climb',
    '{name} hard to find at {station}',
    'Still a queue for {noun} at {station} after closing',
    'Concord guards the last {noun} at {station}',
    'The Quiet want cash for {noun} at {station}',
    '{station} cracks open its reserve of {noun}',
    'Three shifts short of {noun} at {station}',
    '{station} shelves bare of {noun}',
    'Crew get first pick of {noun} at {station}',
    '{station} buyers bid up {noun}',
    'Two buyers claim the last {noun} at {station}',
    '{station} turns {noun} buyers away at the gate',
    'Shift changes twice in the {station} queue for {noun}',
    'Brokers hunt for {noun} at {station}',
    '{station} wants every load of {noun} it can get',
  ],
  boom: [
    '{station} cuts prices to clear {noun}',
    'Buyers head to {station} for cheap {noun}',
    'MTS dumps spare {noun} at {station}',
    'Too much {noun} on the dock at {station}',
    'Syndicate selling surplus {noun} at {station}',
    '{station} stacks {noun} to the ceiling',
    '{station} auction ends with {noun} still on the floor',
    '{name} going cheap at {station}',
    '{station} stacks {noun} above the red line',
    'Every berth at {station} selling {noun}',
    '{station} runs out of room for {noun}',
    '{station} crews unloading {noun} into the aisles',
    'Last shift’s {noun} still on the scales at {station}',
    'Buyers pick through spare {noun} at {station}',
    '{station} yards full of unsold {noun}',
  ],
  blockade: [
    'Blockade holds up {noun} at {station}',
    'MTS holds back {noun} during {station} blockade',
    'The Quiet offer a way past the {station} blockade',
    'Concord embargo strangles {noun} into {station}',
    '{name} stuck outside {station}',
    'Customs checks every load of {noun} at {station}',
    '{station} cordon stops {noun} traffic',
    '{name} haulers queue past the {station} buoys',
    'Concord inspectors repack every {noun} pallet at {station} by hand',
    'No way through for {noun} at {station}',
    '{station} customs cuts the seals on {noun} freight',
    'Patrol net at {station} boards {noun} haulers before the beacon',
    'Only small loads of {noun} getting into {station}',
    '{station} blockade holds through shift change',
    '{name} runners turn back from {station} patrols',
  ],
  piracy: [
    'Raiders hit {noun} convoys near {station}',
    '{station} short of escorts for {noun}',
    'Piracy spike near {station} rattles the {noun} trade',
    'Reach raids thin out {noun} at {station}',
    '{name} haulers ambushed off {station}',
    '{name} haulers steer wide of raiders at {station}',
    'Gunners cover {noun} convoy into {station}',
    'Pirates sighted on the {noun} run to {station}',
    '{station} escorts in demand after {noun} convoy goes quiet',
    '{name} hauler sends last hail off {station}',
    '{station} insurers stop writing {name} coverage until the lane clears',
    '{name} haulers fly in packs past {station}',
    'Distress buoy still calling after {noun} raid off {station}',
    'Raiders hold {noun} for ransom near {station}',
    'One ship missing from {station} convoy carrying {noun}',
  ],
  // ECON-P2 freight embodiment — live hauler loss / arrival (cause-tagged)
  freight_loss: [
    '{station} short of {noun} after freighter loss',
    'Inbound {noun} hauler lost off {station}',
    '{name} shipment lost on the way to {station}',
    '{station} loses a load of {noun} with the ship',
    '{station} scarcity spike after {noun} freighter loss',
    '{station} crew spots wreck of overdue {noun} hauler',
    '{name} in the wreckage off {station}',
    'Missing {noun} hauler found in pieces off {station}',
    '{name} freighter lost outside {station}',
    'Last light on the {noun} run to {station} was a brake flare',
    '{station} dock schedule still holds a slot for the lost {name} hauler',
    '{station} tugs head out to the {noun} wreck',
    'Spilled {noun} drifts across the {station} lane',
    'Wreck off {station} still broadcasting its load of {noun}',
    'No second signal from lost {noun} ship at {station}',
    'Salvage rights on the {name} wreck outside {station} sold before the beacon cooled',
    'Empty clamps at {station} after {noun} ship goes down',
  ],
  freight_arrival: [
    '{station} takes delivery of {noun}',
    'Inbound freighter offloads {name} at {station}',
    'Fresh {noun} on the dock at {station}',
    '{name} unloaded at {station}',
    '{station}: freight arrival softens {noun} prices',
    'First crates of {noun} off the ship at {station}',
    '{station} cranes unloading {noun}',
    '{name} clears customs at {station}',
    'Queue moves as {noun} reaches {station}',
    'Fresh load of {noun} clears the ring at {station}',
    '{station} night crew lands a load of {noun}',
    'Buyers queue for fresh {noun} at {station}',
    '{name} hauler makes the berth at {station}',
    '{station} unloads {noun} before first bell',
    '{station} weighs in a fresh load of {noun}',
  ],
  // INF: a contracted feeder died before its handoff and the delivery run came back empty. The
  // shortfall is world evidence, never a player accusation — the miner may have died to anything.
  // Every variant names the broken link (the empty shelf / the lost feeder), not just generic
  // variance, or the line reads as ordinary noise instead of a remembered consequence.
  freight_short: [
    'Belt run docks empty at {station}',
    'Feeder misses the {station} ore run',
    'No ore at the handoff for {station}',
    'Empty ore hauler returns to {station}',
    '{station} short on ore after feeder loss',
    '{station} cranes idle after feeder goes missing',
    'No feeder at the handoff for {station}',
    '{station} still waiting for ore from the belt',
    'No word from the feeder bound for {station}',
    'Empty ore dock at {station} after lost belt run',
    'Belt crew misses the {station} handoff',
    '{station} hauler comes back light from the belt',
    'No load for the ore crew at {station}',
    '{station} pit crew one feeder short',
    'No ore through on the feeder run to {station}',
  ],
  // generic fallback for unknown event types
  event: [
    '{station}: {name} market unsettled',
    'Movement in {noun} at {station}',
    '{station} changes its price for {noun}',
    '{station} posts fresh bids for {noun}',
    'Buyers check new {noun} prices at {station}',
    '{name} changes hands at a new price at {station}',
    '{station} crews check the going rate for {noun}',
    '{station} opens fresh bidding on {noun}',
    'New offers for {noun} at {station}',
    '{station} dealers weighing offers on {noun}',
    'Two brokers at {station} disagree on {noun}',
    '{station} resets the going rate for {noun}',
    '{name} prices shift at {station}',
    '{station} traders watching {noun}',
    '{station} buyers check the last three sales of {noun}',
    'New {noun} prices up on the board at {station}',
    '{station} sees a shift in {noun} bids',
  ],
});

// Regime-change chatter (from economyCycles): a station commodity's hidden formula flipped.
export const REGIME_TEMPLATES = Object.freeze({
  rising: [
    '{station}: {noun} demand climbing', 'Buyers circle {name} at {station}',
    '{station} offers more for {noun}',
    'More buyers for {noun} at {station}',
    '{noun} buyers queue at {station} before the desk opens',
    '{name} bids climb again at {station}',
  ],
  falling: [
    '{station}: {noun} demand cooling', '{name} softens at {station}',
    'Fewer bids for {noun} at {station}',
    '{station} marks down {noun}',
    '{name} sellers cut prices at {station}',
    '{station} losing buyers for {noun}',
  ],
  volatile: [
    '{station} {noun} turns choppy', 'Wild swings in {name} at {station}',
    '{station} {noun} quote changes between the desk and the dock',
    'No two {name} quotes agree at {station} today',
    '{station} bids swing both ways on {noun}',
    '{name} price won’t hold at {station}',
  ],
  turbulent: [
    '{station}: {noun} market turbulent', 'No floor on {name} at {station} yet',
    'Big swings in {noun} at {station}',
    '{station} reprices {noun} twice in one shift',
    '{station} buyers can’t keep up with {noun} prices',
    '{name} swings high and low at {station}',
  ],
  stable: [
    '{station} {noun} settles', '{name} steadies at {station}',
    '{station} holds its price on {noun}',
    'Same bids for {noun} at {station}',
    'No change in {noun} at {station}',
    '{name} at {station} finds its level and keeps it',
  ],
  sine: [
    '{station} {noun} enters a cycle', '{name} finds a rhythm at {station}',
    '{name} prices swing on schedule at {station}',
    '{station} sees a pattern in {noun} bids',
    '{name} back on its old cycle at {station}',
    'Regular swings in {noun} at {station}',
  ],
  quadratic: [
    '{station}: {noun} curve bends', '{name} traces a new arc at {station}',
    '{name} prices pick up speed at {station}',
    '{station} bids on {noun} moving faster',
    '{station} buyers watch a bend in {noun} prices',
    '{name} changes pace at {station}',
  ],
  cubic: [
    '{station} sees {noun} change pace', '{name} prices take a turn at {station}',
    '{station} brokers split on where {noun} goes next',
    '{name} turns a corner at {station}',
    '{station} sees a turn in {noun} prices',
    '{station} bids on {noun} change pace',
  ],
  sqrt: [
    '{station}: {noun} eases into a new path', '{name} flattens after a burst at {station}',
    '{name} settles after a rush at {station}',
    'Rush for {noun} slows at {station}',
    '{station} {name} flattens after the early run',
    '{name} levels out at {station}',
  ],
  log: [
    '{station}: {noun} demand saturates', '{name} climbs then settles at {station}',
    '{name} demand peaks at {station}',
    '{name} climbs then holds at {station}',
    '{station} bids for {noun} top out',
    '{station} buyers have enough {noun} for now',
  ],
});

// Dock event-card copy (title + body) keyed by event kind. Body uses the same {tokens}.
export const CARD_TEMPLATES = Object.freeze({
  shortage: { badge: 'SHORTAGE', tone: 'warn',
    title: '{name} Shortage', body: '{station} is short on {noun}. Buy elsewhere and sell high here.' },
  boom:     { badge: 'SURPLUS', tone: 'good',
    title: '{name} Surplus', body: '{station} is flush with {noun}. Cheap to buy, thin margins to sell.' },
  blockade: { badge: 'BLOCKADE', tone: 'danger',
    title: '{name} Blockade', body: 'Blockade at {station}. Buyers and sellers are far apart on {noun}.' },
  piracy:   { badge: 'PIRACY', tone: 'danger',
    title: 'Piracy: {name}', body: 'Raiders are hitting {noun} runs near {station}. Escort or reroute.' },
  freight_loss: { badge: 'FREIGHT LOSS', tone: 'danger',
    title: 'Freighter Lost: {name}', body: 'A hauler carrying {noun} was destroyed near {station}. Expect tighter stock.' },
  freight_arrival: { badge: 'ARRIVAL', tone: 'good',
    title: 'Freight Arrival: {name}', body: 'A hauler just unloaded {noun} at {station}.' },
  event:    { badge: 'NOTICE', tone: 'info',
    title: '{name} Advisory', body: '{noun} market is unsettled at {station}.' },
});

/** Normalize an arbitrary economy event type string to a known template key. */
export function normalizeKind(type) {
  const t = String(type || '').toLowerCase();
  if (t === 'shortage') return 'shortage';
  if (t === 'boom' || t === 'surplus') return 'boom';
  if (t === 'blockade' || t === 'embargo') return 'blockade';
  if (t === 'piracy' || t === 'piracy_spike' || t === 'raid') return 'piracy';
  if (t === 'freight_loss' || t === 'freight_destroyed' || t === 'hauler_lost') return 'freight_loss';
  if (t === 'freight_arrival' || t === 'hauler_arrival') return 'freight_arrival';
  return 'event';
}

/** Substitute {tokens} in a template string from a flat token map. Missing tokens collapse to ''. */
export function fillTemplate(tpl, tokens) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => {
    const v = tokens && tokens[k];
    return v == null ? '' : String(v);
  });
}
