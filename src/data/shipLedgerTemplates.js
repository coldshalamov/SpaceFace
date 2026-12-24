// A2 Ship's Ledger prose bank. The ledger is a read-only projection over durable receipts;
// this file owns voice variety only. Every source type carries at least four deterministic
// variants so repeated cargo runs or wreck discoveries do not produce a stuttering log.

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

const variants = (type, lines) => lines.map((text, index) => ({
  id: `${type}.${String(index + 1).padStart(2, '0')}`,
  text,
}));

export const SHIP_LEDGER_ENTRY_TYPES = Object.freeze([
  'loss',
  'trade',
  'rumor',
  'bearing',
  'unique',
  'witness',
  'title',
  'name',
  // PQ-142.01 — the hull's own history. `design/VISION.md` Part II: the ship accumulates "scars,
  // repairs, odd fittings, a reputation by hull — until it is my fucking ship."
  'scar',
  'patch',
  'renown',
  'stunt',
  // FB-014 — a stunt-minted salvage right and its redemption, kept on the hull's own record.
  'salvage',
  // FB-127 — career origin and ladder decisions. {record} is the story owner's fact text
  // ("hauler was offered and declined"), {career} the career's name; {citation} the fact's cite.
  'career',
  // inf-war-ledger-page — a front the player leaned on files its latest turn. {sector} is the
  // contested sector, {winner} the faction that took it, {loser} the one that held it before.
  'war',
]);

export const SHIP_LEDGER_TEMPLATES = deepFreeze({
  loss: variants('loss', [
    'Lost {ship} in {sector}. Last load was {cargo}.',
    '{ship} went down in {sector} carrying {cargo}.',
    'Last heard from {ship} in {sector}. Lost her there.',
    '{ship} never made it out of {sector}.',
    '{ship} broke up in {sector}. Pieces still turning.',
    '{ship} went down with {cargo} aboard.',
    '{ship} went quiet in {sector}. No second call.',
  ]),
  trade: variants('trade', [
    // one shape: the verb first, the figure last, so the sentence agrees with the tape's sign
    '{verb} {qty} {units} of {commodity} · {station} · {credits} cr',
    '{station} · {verb} {qty} {units} of {commodity} for {credits} cr',
    '{verb} {qty} {units} of {commodity} at {station} for {credits} cr',
    '{station} · {credits} cr · {verb} {qty} {units} of {commodity}',
  ]),
  rumor: variants('rumor', [
    'Heard about {wreck} near {sector}. No fix yet.',
    '{source} put me onto {wreck}.',
    'Got a name for the wreck. {wreck}.',
    '{source} mentioned {wreck}. Still need a fix.',
  ]),
  bearing: variants('bearing', [
    '{wreck} in {sector}. Search within {radius}u.',
    'Narrowed the search for {wreck} to {radius}u.',
    'Picked up a trace of {wreck} in {sector}.',
    'Tracked {wreck} to {sector}.',
  ]),
  unique: variants('unique', [
    'Opened {wreck}. Chose {choice}.',
    'At {wreck} I chose {choice}.',
    'Came back from {wreck} · {outcome}.',
    'Made the call at {wreck} · {choice}.',
  ]),
  witness: variants('witness', [
    'Saw {event} · {outcome}.',
    'I was there for {event} · {outcome}.',
    '{event} · {outcome}. Saw it myself.',
    'Watched it happen. {event} · {outcome}.',
  ]),
  title: variants('title', [
    'Picked up {title} on the scope.',
    'Caught sight of {title}.',
    'Got close enough to read it. {title}.',
    'Spotted {title} in traffic.',
  ]),
  name: variants('name', [
    'Senna returned one name: {name}. Keep it found.',
    '{name} made it home in ink. Senna witnessed the line.',
    'Registry omitted {name}. Senna and this ledger did not.',
    'Wrote {name} where erasure could not pass for loss.',
  ]),
  // An OPEN mark: the impact happened, nothing has covered it. {band} severity, {facing} the side
  // of the hull in the hull's own frame, {what} what it hit.
  scar: variants('scar', [
    'Took a {band} mark on the {facing} from {what}. Still open.',
    '{what} left a {band} scar across the {facing}. Still bare.',
    'The {facing} carries a {band} mark now. {what}, at speed.',
    'New on the hull: {band} damage, {facing}, {what}. Left as is.',
  ]),
  // A CLOSED mark: the yard patched it, and the seam stays on the record.
  patch: variants('patch', [
    'The yard covered the {band} mark on the {facing}. The seam still shows.',
    'Patched: {facing}, {band}, from {what}. The plate does not match.',
    'Welded the {band} scar on the {facing} where {what} hit.',
    'New plate over the {band} mark on the {facing}. From {what}.',
  ]),
  // A witnessed act, attached to THIS hull. {ship} is the hull's name, not the pilot's.
  renown: variants('renown', [
    'The {ship} was seen finishing it in {sector}. {faction} was watching.',
    '{faction} logged the {ship} at work over {sector}.',
    'They said the name out loud in {sector}: the {ship}.',
    '{faction} got a good look at {ship} in {sector}.',
  ]),
  stunt: variants('stunt', [
    '{ship} {account}. {trick} · {outcome} · {evidence}.',
    '{sector} · {trick}. {ship} {account}. {outcome} · {evidence}.',
    'Black box picked up {trick}. {ship} {account}. {outcome} · {evidence}.',
    'Aboard {ship} · {trick}. The pilot {account}. {outcome} · {evidence}.',
  ]),
  // FB-014 — a right minted by a named act, and the act that redeemed it. {rights} is the chit
  // count, {trick} the act's name, {verb}/{verbPast} minted/redeemed, {ship} the holding hull.
  salvage: variants('salvage', [
    '{ship} · {trick} · {rights} salvage chits {verbPast}.',
    '{trick} aboard {ship}. {rights} salvage chits {verbPast}.',
    '{rights} salvage chits {verbPast} for {trick} on {ship}.',
    '{ship} · {rights} salvage chits {verbPast} off {trick}.',
  ]),
  career: variants('career', [
    'Work I took on · {record}.',
    '{career} work · {record}.',
    'On the job · {record}.',
    '{career} shift · {record}.',
  ]),
  // inf-war-ledger-page — the turn of a front this hull leaned on. Dry on purpose: the map
  // already cheered; the book keeps the receipt.
  war: variants('war', [
    'The front at {sector} turned: {winner} took it off {loser}. This hull leaned on the scale.',
    'War page: {sector} changed hands — {winner} holds what {loser} drilled on. Filed, not cheered.',
    '{sector} flipped while our wake was still on it. {winner} up, {loser} out. The book keeps the turn.',
    'Filed the only war receipt that matters: {sector} flew to {winner}. {loser} kept the debt.',
    'A front we pressed gave way. {sector} is {winner} ground now; {loser} remembers the weight.',
  ]),
});

export const VOLS_LEDGER_ANNOTATIONS = deepFreeze([
  { id: 'vols.01', text: 'Second hand: We kept the engines warm.' },
  { id: 'vols.02', text: 'Second hand: Four souls were here before the manifest.' },
  { id: 'vols.03', text: 'Second hand: The Tessera remembers farther than people do.' },
  { id: 'vols.04', text: 'Second hand: If you read this, carry us one line farther.' },
]);

export function validateShipLedgerTemplates() {
  const errors = [];
  for (const type of SHIP_LEDGER_ENTRY_TYPES) {
    const bank = SHIP_LEDGER_TEMPLATES[type];
    if (!Array.isArray(bank) || bank.length < 4) {
      errors.push(`${type}: expected at least four prose variants`);
      continue;
    }
    const ids = new Set();
    const copy = new Set();
    for (const entry of bank) {
      if (!entry || typeof entry.id !== 'string' || ids.has(entry.id)) errors.push(`${type}: duplicate/missing template id`);
      if (!entry || typeof entry.text !== 'string' || entry.text.trim().length < 18) errors.push(`${type}: incomplete template copy`);
      if (entry && copy.has(entry.text)) errors.push(`${type}: duplicate template copy`);
      if (entry) {
        ids.add(entry.id);
        copy.add(entry.text);
      }
    }
  }
  if (VOLS_LEDGER_ANNOTATIONS.length < 4) errors.push('vols: expected at least four second-hand annotations');
  return { ok: errors.length === 0, errors };
}

export default SHIP_LEDGER_TEMPLATES;
