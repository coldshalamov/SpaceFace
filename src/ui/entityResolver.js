// entityResolver.js — J5 "Everything is a link" (build_map §11.12).
//
// ONE resolver mapping `type:id` to a dossier, for every noun the game renders: faction, commodity,
// station, hull, module, captain, sector, contract. This is what makes twelve menus stop being
// twelve menus — rather than a screen per system, every MENTION of a thing becomes a door into it.
//
// It is deliberately Phase 0 rather than a feature: the same resolver backs the watch list and
// global find (ADDITIONS.md §3, §7), and retrofitting `data-entity` tags into finished screens
// costs several times more than emitting them while building.
//
// THE DISCIPLINE, inherited from causeLedger.js: an unknown id resolves to NULL and the caller
// renders NOTHING. No placeholder dossier, no "Unknown faction", no invented prose. Every line
// below traces to a real field on a real record — if the data does not say it, the dossier does not
// claim it. `[data-why]` is the tier-2 sibling of this tier-3 mechanism and keeps the same rule.
//
// PURE and VIEW-ONLY (ARCHITECTURE §5): reads `state` and the data modules, never mutates, never
// imports Three.js. `route` names where the player can go to ACT on the entity — it is a request,
// not a navigation; entityLinks.js is what honours it.

import { FACTION_META } from '../data/factions.js';
import { FACTION_DOCTRINES } from '../data/factionDoctrines.js';
import { conductFor, conductLine, deriveConductStance } from '../data/factionConduct.js';
import { COMMODITIES, COMMODITY_FLAVOR } from '../data/commodities.js';
import { SECTORS } from '../data/sectors.js';
import { stationServiceOutage } from '../systems/economy.js';
import { SHIPS } from '../data/ships.js';
import { MODULES } from '../data/modules.js';
import { WEAPONS } from '../data/weapons.js';
import { BODY_MODULES } from '../data/claimableBodies.js';
import { aceById, knownAces } from '../data/namedAces.js';
import { stuntDossierForNetwork } from '../combat/stuntWitnesses.js';
import { partFacts } from './ship/partFacts.js';
import { shipStatSheet, shipSheetSentence } from './ship/shipStats.js';

export const ENTITY_TYPES = Object.freeze([
  'faction', 'commodity', 'station', 'hull', 'module', 'captain', 'sector', 'contract',
]);

// ── indexes (built once; the data modules are frozen catalogues) ───────────────────────────────
const FACTION_BY_ID = new Map(FACTION_META.map((f) => [f.id, f]));
const COMMODITY_BY_ID = new Map(COMMODITIES.map((c) => [c.id, c]));
const SECTOR_BY_ID = new Map(SECTORS.map((s) => [s.id, s]));
const SHIP_BY_ID = new Map(SHIPS.map((s) => [s.id, s]));
const MODULE_BY_ID = new Map(MODULES.concat(WEAPONS, BODY_MODULES).map((m) => [m.id, m]));
const STATION_BY_ID = new Map();
const SECTOR_OF_STATION = new Map();
for (const sec of SECTORS) {
  for (const st of (sec.stations || [])) {
    STATION_BY_ID.set(st.id, st);
    SECTOR_OF_STATION.set(st.id, sec.id);
  }
}

/** `"faction:faction_scn"` -> `{ type, id }`, or null for anything malformed or off-vocabulary. */
export function parseEntityRef(ref) {
  if (typeof ref !== 'string') return null;
  const cut = ref.indexOf(':');
  if (cut < 1) return null;
  const type = ref.slice(0, cut);
  const id = ref.slice(cut + 1);
  if (!id || !ENTITY_TYPES.includes(type)) return null;
  return { type, id };
}

/** Does this ref name something real? Cheap enough to call while TAGGING, so screens can decline to
 *  emit a link that would resolve to nothing rather than rendering a door into an empty room. */
export function entityExists(ref) {
  const parsed = parseEntityRef(ref);
  if (!parsed) return false;
  switch (parsed.type) {
    case 'faction': return FACTION_BY_ID.has(parsed.id);
    case 'commodity': return COMMODITY_BY_ID.has(parsed.id);
    case 'station': return STATION_BY_ID.has(parsed.id);
    case 'hull': return SHIP_BY_ID.has(parsed.id);
    case 'module': return MODULE_BY_ID.has(parsed.id);
    case 'sector': return SECTOR_BY_ID.has(parsed.id);
    case 'captain': return !!aceById(parsed.id);
    case 'contract': return true;   // contracts are live records; existence is a state question
    default: return false;
  }
}

/**
 * Find's Enter key. A named ace still exists as an entity. A remembered captain is not
 * added to that list: the row opens only when the dossier itself resolves.
 */
export function findRowOpens(state, ref) {
  if (entityExists(ref)) return true;
  return !!resolveEntity(state, ref);
}

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** Attribute string for an HTML tag, or '' if the ref would resolve to nothing.
 *  An entity link must read as one by underline — never by colour alone (grammar §4). */
export function entityAttr(ref) {
  if (!entityExists(ref)) return '';
  return ` class="sf-entity-link" role="link" tabindex="0" data-entity="${escapeAttr(ref)}"`;
}

/** Wrap already-escaped label text in a link, or return the label unchanged when the ref is unknown. */
export function entitySpanHtml(ref, escapedLabel) {
  if (!entityExists(ref)) return escapedLabel;
  return `<span class="sf-entity-link" role="link" tabindex="0" data-entity="${escapeAttr(ref)}">${escapedLabel}</span>`;
}

/** Stamp an existing DOM node as an entity door. Unknown refs leave the node alone. */
export function decorateEntityNode(node, ref) {
  if (!node || !entityExists(ref)) return node;
  node.classList.add('sf-entity-link');
  node.setAttribute('role', 'link');
  node.setAttribute('tabindex', '0');
  node.setAttribute('data-entity', ref);
  return node;
}

/** Display label without building a whole dossier (link text, watch-list rows, find results). */
export function entityLabel(ref) {
  const parsed = parseEntityRef(ref);
  if (!parsed) return null;
  const { type, id } = parsed;
  switch (type) {
    case 'faction': { const f = FACTION_BY_ID.get(id); return f ? f.name : null; }
    case 'commodity': { const c = COMMODITY_BY_ID.get(id); return c ? c.name : null; }
    case 'station': { const s = STATION_BY_ID.get(id); return s ? s.name : null; }
    case 'hull': { const s = SHIP_BY_ID.get(id); return s ? s.name : null; }
    case 'module': { const m = MODULE_BY_ID.get(id); return m ? m.name : null; }
    case 'sector': { const s = SECTOR_BY_ID.get(id); return s ? s.name : null; }
    case 'captain': { const a = aceById(id); return a ? a.name : null; }
    default: return null;
  }
}

// ── shared readers ─────────────────────────────────────────────────────────────────────────────
function factionRecord(state, factionId) {
  return (state && state.factions && state.factions[factionId]) || null;
}
function factionLabel(factionId) {
  const f = factionId ? FACTION_BY_ID.get(factionId) : null;
  return f ? (f.short || f.name) : null;
}
function creditText(n) {
  return Math.round(Number(n) || 0).toLocaleString('en-US') + ' cr';
}
/** Standing as a WORD plus its tone. Never a bare number — the grammar's "verbs, not stats" rule. */
function standingFact(state, factionId) {
  const rec = factionRecord(state, factionId);
  if (!rec) return null;
  const rep = Number(rec.rep) || 0;
  const tone = rec.aggro ? 'foe' : rep > 30 ? 'you' : rep < -30 ? 'foe' : 'calm';
  return { k: 'Your standing', v: String(rec.tier || (rep >= 0 ? 'Neutral' : 'Poor')), tone };
}

// ── per-type dossiers ──────────────────────────────────────────────────────────────────────────
// Each returns { kicker, lines[], facts[], links[], route } or null. Everything here reads a field
// that exists; nothing is composed by sentence concatenation (grammar §12 item 11).

function firstCap(text) {
  const s = String(text == null ? '' : text);
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function factionDossier(state, id) {
  const f = FACTION_BY_ID.get(id);
  if (!f) return null;
  const rec = factionRecord(state, id);
  const facts = [];
  const standing = standingFact(state, id);
  if (standing) facts.push(standing);
  if (rec && rec.aggro) facts.push({ k: 'Docking', v: 'Refused — attacks on sight', tone: 'foe' });
  else if (rec && Number(rec.rep) < -30) facts.push({ k: 'Docking', v: 'Restricted', tone: 'foe' });
  if (rec && Number(rec.rep) <= -30 && Number(rec.rep) > -400) {
    const cost = Math.round((Math.abs(Number(rec.rep)) - 29) * 8 * (1 + 0.5 * (rec.bribesPaid > 0 ? 1 : 0)));
    facts.push({ k: 'Bribe to clear', v: creditText(cost), tone: 'goal', num: true });
  }
  // Faction data keeps lowercase tags; the dossier reads them as sentences like every other value on it.
  facts.push({ k: 'Temperament', v: firstCap(String(f.personality || 'unstated')), tone: 'calm' });
  // Conduct (factionPresence): how this faction's own people currently treat you, from what you did.
  const memory = conductFor(id) && state && state.factionPresence && state.factionPresence.conduct
    ? state.factionPresence.conduct[id] || null : null;
  if (memory) {
    const stance = deriveConductStance(id, rec && rec.rep, memory, state.simTime);
    const tone = stance === 'grudge' ? 'foe' : stance === 'kin' ? 'you' : 'calm';
    facts.push({ k: 'Toward you', v: stance === 'grudge' ? 'Grudge' : stance[0].toUpperCase() + stance.slice(1), tone });
  }

  const lines = [];
  // PQ-146 §6 rap sheet: only reports actually DELIVERED to this network appear. A black-box
  // record or a witnessed-but-unreported incident never leaks into another faction's file.
  const rap = stuntDossierForNetwork(state, id);
  if (rap) {
    if (rap.titles.length) {
      facts.push({ k: 'Pilot on file', v: rap.titles.map((t) => t.title).join(' · '), tone: 'you' });
    }
    for (const inc of rap.incidents) {
      lines.push({ label: 'Incident', text: `${inc.shipName} ${inc.account} — ${inc.harm}` });
      lines.push({ label: 'On file', text: `${inc.evidence} · ${inc.disposition} · no case recorded` });
    }
  }
  if (memory) {
    const said = conductLine(id, memory.grudge ? 'grudge' : memory.forgiven > 0 ? 'forgive' : '', {});
    if (said) lines.push({ label: 'They remember', text: said, tone: memory.grudge ? 'foe' : undefined });
  }
  if (Array.isArray(f.controls) && f.controls.length) lines.push({ label: 'Controls', text: firstCap(f.controls.join(' · ')) });
  const doctrine = FACTION_DOCTRINES && FACTION_DOCTRINES[id];
  if (doctrine && doctrine.id) {
    lines.push({
      label: 'Fleet doctrine',
      text: String(doctrine.id).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    });
  }

  // Relations are the reason a rep hit spreads to somebody you have never met (J6's spillover).
  // Carrying contraband THIS faction outlaws is the single most actionable fact about them, and it
  // was absent. Surfaced as a fact, not prose — it changes what you load into the hold.
  const illegal = Array.isArray(f.illegalCommodities) ? f.illegalCommodities : [];
  if (illegal.length) {
    const names = illegal.map((id) => (COMMODITY_BY_ID.get(id) || {}).name).filter(Boolean);
    if (names.length) lines.push({ label: 'Will stop you for', text: names.join(' · '), tone: 'foe' });
  }

  // Relations. Rendered ONLY as links below, never also as prose: the first version printed the
  // same rivals twice in one dossier, once as short names and once as full ones (grammar §8).
  const rel = f.relations || {};
  const allies = Object.keys(rel).filter((k) => rel[k] >= 0.3 && FACTION_BY_ID.has(k));
  const rivals = Object.keys(rel).filter((k) => rel[k] <= -0.3 && FACTION_BY_ID.has(k));

  const links = [];
  for (const secId of (f.homeSectors || [])) {
    const label = entityLabel('sector:' + secId);
    if (label) links.push({ ref: 'sector:' + secId, label });
  }
  for (const k of [...allies, ...rivals]) {
    links.push({ ref: 'faction:' + k, label: FACTION_BY_ID.get(k).name });
  }
  return {
    kicker: 'Faction' + (f.fleetClass ? ' · ' + String(f.fleetClass).replace(/_/g, ' ') : ''),
    facts, lines, links,
    route: (f.homeSectors && f.homeSectors[0]) ? { screen: 'chart', focus: 'sector:' + f.homeSectors[0] } : null,
  };
}

function commodityDossier(state, id) {
  const c = COMMODITY_BY_ID.get(id);
  if (!c) return null;
  const facts = [
    { k: 'Base price', v: creditText(c.basePrice), tone: 'calm', num: true },
    { k: 'Legality', v: String(c.legality || 'legal'), tone: c.legality === 'contraband' ? 'foe' : c.legality === 'restricted' ? 'goal' : 'calm' },
    { k: 'Hold cost', v: `${c.volPerU} vol · ${c.massPerU} mass per unit`, tone: 'calm', num: true },
  ];
  const lines = [];
  const flavor = COMMODITY_FLAVOR && COMMODITY_FLAVOR[id];
  if (flavor && flavor.desc) lines.push({ label: 'What it is', text: String(flavor.desc) });
  if (flavor && flavor.lore) lines.push({ label: 'Who moves it', text: String(flavor.lore) });
  if (Array.isArray(c.producedBy) && c.producedBy.length) {
    lines.push({ label: 'Made at', text: c.producedBy.map((r) => String(r).replace(/_/g, ' ')).join(' · ') });
  }
  if (Array.isArray(c.consumedBy) && c.consumedBy.length) {
    lines.push({ label: 'Wanted at', text: c.consumedBy.map((r) => String(r).replace(/_/g, ' ')).join(' · ') });
  }
  return {
    kicker: 'Commodity · ' + String(c.category || 'goods'),
    facts, lines, links: [],
    route: { screen: 'chart', focus: 'commodity:' + id },
  };
}

// A service the station cannot honour right now says so with the time left, before the pilot flies
// there. economy owns the outage records (a slammed ring clears its repair bay); this only reads.
function serviceLabel(state, stationId, service) {
  const outage = stationServiceOutage(state, stationId, service);
  if (!outage) return service;
  const minutes = Math.max(1, Math.ceil(outage.remainingS / 60));
  return `${service} (${service === 'repair' ? 'bay down' : 'down'} ~${minutes} min)`;
}

function stationDossier(state, id) {
  const st = STATION_BY_ID.get(id);
  if (!st) return null;
  const sectorId = SECTOR_OF_STATION.get(id);
  const facts = [
    { k: 'Type', v: String(st.type || '').replace(/_/g, ' '), tone: 'calm' },
  ];
  const owner = factionLabel(st.factionId);
  if (owner) facts.push({ k: 'Held by', v: owner, tone: 'calm' });
  const standing = standingFact(state, st.factionId);
  if (standing) facts.push(standing);

  const lines = [];
  if (st.chartNote) lines.push({ label: 'On the chart', text: String(st.chartNote) });
  if (Array.isArray(st.services) && st.services.length) {
    lines.push({ label: 'Services', text: st.services.map((service) => serviceLabel(state, st.id, service)).join(' · ') });
  }
  // PQ-146 §6 port dossier: the station's own network keys (its holding faction plus any
  // networkId the live station entity actually received a report on).
  const stationKeys = [st.factionId, st.id];
  for (const e of (state && state.entities && typeof state.entities.values === 'function' ? state.entities.values() : [])) {
    if (e && e.type === 'station' && e.data && e.data.stationId === st.id) {
      if (e.data.networkId) stationKeys.push(e.data.networkId);
      break;
    }
  }
  const stationRap = stuntDossierForNetwork(state, stationKeys);
  if (stationRap) {
    if (stationRap.titles.length) {
      facts.push({ k: 'Pilot on file', v: stationRap.titles.map((t) => t.title).join(' · '), tone: 'you' });
    }
    for (const inc of stationRap.incidents) {
      lines.push({ label: 'Incident', text: `${inc.shipName} ${inc.account} — ${inc.harm}` });
      lines.push({ label: 'On file', text: `${inc.evidence} · ${inc.disposition} · no case recorded` });
    }
  }
  const links = [];
  if (st.factionId && FACTION_BY_ID.has(st.factionId)) links.push({ ref: 'faction:' + st.factionId, label: FACTION_BY_ID.get(st.factionId).name });
  if (sectorId) { const l = entityLabel('sector:' + sectorId); if (l) links.push({ ref: 'sector:' + sectorId, label: l }); }
  return {
    kicker: 'Station' + (st.size ? ' · size ' + st.size : ''),
    facts, lines, links,
    route: sectorId ? { screen: 'chart', focus: 'station:' + id } : null,
  };
}

function sectorDossier(state, id) {
  const sec = SECTOR_BY_ID.get(id);
  if (!sec) return null;
  const facts = [];
  if (sec.tier != null) facts.push({ k: 'Tier', v: String(sec.tier), tone: 'calm' });
  if (sec.security != null) {
    const s = Number(sec.security);
    facts.push({ k: 'Security', v: s >= 0.66 ? 'Patrolled' : s >= 0.33 ? 'Thin' : 'None', tone: s < 0.33 ? 'foe' : 'calm' });
  }
  const owner = factionLabel(sec.factionId);
  if (owner) facts.push({ k: 'Held by', v: owner, tone: 'calm' });

  const lines = [];
  if (Array.isArray(sec.hazards) && sec.hazards.length) {
    lines.push({ label: 'Hazards', text: sec.hazards.map((h) => String(h.type || h).replace(/_/g, ' ')).join(' · '), tone: 'foe' });
  }
  // NOT a 'Docks' prose line: these same stations already appear as links below, and printing a
  // noun as inert text 40px above the same noun as a door teaches the player that links are
  // arbitrary (grammar §8 — one vocabulary, learned once).
  if (sec.charted === false) {
    lines.push({ label: 'Survey', text: 'Uncharted — you have no survey of this sector.', tone: 'foe' });
  }
  const links = [];
  if (sec.factionId && FACTION_BY_ID.has(sec.factionId)) links.push({ ref: 'faction:' + sec.factionId, label: FACTION_BY_ID.get(sec.factionId).name });
  for (const st of (sec.stations || [])) links.push({ ref: 'station:' + st.id, label: st.name });
  for (const n of (sec.neighbors || [])) { const l = entityLabel('sector:' + n); if (l) links.push({ ref: 'sector:' + n, label: l }); }
  return { kicker: 'Sector', facts, lines, links, route: { screen: 'chart', focus: 'sector:' + id } };
}

function hullDossier(state, id) {
  const s = SHIP_BY_ID.get(id);
  if (!s) return null;
  // `Build` below already names the authored class and the build word. A separate raw Role fact
  // would name the class a second time; Hull and Cargo are engineering readings and live behind
  // the Details disclosure, not on the decision deck.
  const facts = [
    { k: 'Price', v: creditText(s.price), tone: 'goal', num: true },
  ];
  const details = [
    { k: 'Hull', v: String(s.hull), tone: 'calm', num: true },
    { k: 'Cargo', v: String(s.cargo), tone: 'calm', num: true },
  ];
  const lines = [];
  // The hull record reads the same six-stat sheet every hull surface mounts. It deliberately does
  // not print the old profile's raw turn radius / draw / burst-clock paragraph: those numbers are
  // not on the player's 1–10 scale, and the sheet is the one statement of what a hull is.
  const sheet = shipStatSheet({ shipId: id, fittings: [], player: null });
  if (sheet) {
    lines.push({ label: 'Build', text: `${sheet.roleLabel} \u00b7 ${sheet.identity.label}` });
    const sentence = shipSheetSentence(sheet);
    if (sentence) lines.push({ label: 'Flies', text: sentence });
  }
  return { kicker: 'Hull · tier ' + String(s.tier ?? '?'), facts, details, lines, links: [], route: { screen: 'ship', focus: 'hull:' + id } };
}

function moduleDossier(state, id) {
  const m = MODULE_BY_ID.get(id);
  if (!m) return null;
  const factsForPart = partFacts(id);
  const facts = [];
  if (m.slotType || m.size) facts.push({ k: 'Slot', v: `${String(m.slotType || '').replace(/_/g, ' ')} · ${m.size || ''}`.trim(), tone: 'calm' });
  if (m.price != null || m.cost != null) facts.push({ k: 'Price', v: creditText(m.price ?? m.cost), tone: 'goal', num: true });
  // Mass, draw and site slots are engineering readings: they stay behind Details, so the record
  // leads with what the part IS rather than with catalogue numbers.
  const details = [];
  if (m.mass != null) details.push({ k: 'Mass', v: String(m.mass), tone: 'calm', num: true });
  if (m.energyDraw != null) details.push({ k: 'Power draw', v: String(m.energyDraw), tone: 'calm', num: true });
  if (m.slots != null) details.push({ k: 'Site slots', v: String(m.slots), tone: 'calm', num: true });
  const lines = [];
  if (factsForPart) {
    // The same role word, tier ladder and sentence the fitter prints. The old kicker carried a bare
    // tier digit and the old `Changes` dump repeated raw modifier keys.
    lines.push({ label: 'Does', text: factsForPart.sentence });
  }
  if (m.desc) lines.push({ label: 'About', text: String(m.desc) });
  const kindWord = factsForPart && factsForPart.kind === 'weapon'
    ? 'Weapon'
    : (factsForPart && factsForPart.kind === 'bomb' ? 'Ordnance' : (m.slotType ? 'Module' : 'Installation'));
  const kicker = factsForPart
    ? `${kindWord} · ${factsForPart.role} · ${factsForPart.tier}`
    : kindWord;
  return { kicker, facts, details, lines, links: [], route: { screen: 'ship', focus: 'module:' + id } };
}

function rosterCaptains(state) {
  const rows = state && state.traffic && state.traffic.captainRoster;
  return Array.isArray(rows) ? rows : [];
}

/** A remembered captain, matched by the roster id or by the id a `captain:` link parses out. */
function rosterCaptain(state, id) {
  if (!id) return null;
  const text = String(id);
  const full = text.startsWith('captain:') ? text : `captain:${text}`;
  const bare = text.startsWith('captain:') ? text.slice('captain:'.length) : text;
  return rosterCaptains(state).find((row) => row && (row.id === text || row.id === full || row.id === bare)) || null;
}

function captainDossier(state, id) {
  const a = aceById(id);
  if (!a) return rosterCaptainDossier(state, id);
  const facts = [];
  const owner = factionLabel(a.factionId);
  if (owner) facts.push({ k: 'Flies for', v: owner, tone: 'calm' });
  if (a.crew) facts.push({ k: 'Crew', v: String(a.crew), tone: 'calm' });
  if (a.gimmickTag) facts.push({ k: 'Known for', v: String(a.gimmickTag).replace(/-/g, ' '), tone: 'foe' });

  const lines = [];
  // The ace's own line, from the authored bark bank — never generated.
  if (a.signatureBark) lines.push({ label: 'Last heard', text: String(a.signatureBark) });
  // What the world remembers about YOUR fights with them, if aceMemory has a record.
  const mem = state && state.aceMemory && state.aceMemory[id];
  if (mem) {
    // Two facts, not a built sentence. The original concatenated a `time(s)` plural into prose,
    // which grammar §12 item 11 forbids and which reads as a placeholder.
    if (mem.defeats != null) facts.push({ k: 'You have downed them', v: String(Number(mem.defeats) || 0), tone: 'you', num: true });
    if (mem.kills != null) facts.push({ k: 'They have downed you', v: String(Number(mem.kills) || 0), tone: 'foe', num: true });
    if (mem.status) lines.push({ label: 'Status', text: String(mem.status).replace(/_/g, ' ') });
  }
  const links = [];
  if (a.factionId && FACTION_BY_ID.has(a.factionId)) links.push({ ref: 'faction:' + a.factionId, label: FACTION_BY_ID.get(a.factionId).name });
  return { kicker: 'Captain', facts, lines, links, route: null };
}

function rosterCaptainDossier(state, id) {
  const row = rosterCaptain(state, id);
  if (!row || !row.name) return null;
  const facts = [];
  if (row.homeStationId) {
    const station = STATION_BY_ID.get(row.homeStationId);
    const home = station && station.name ? `${station.name} · ${row.homeStationId}` : String(row.homeStationId);
    facts.push({ k: 'Home', v: home, tone: 'calm' });
  }
  if (row.outcomes && typeof row.outcomes === 'object') {
    const rescued = Number(row.outcomes.rescued) || 0;
    const robbed = Number(row.outcomes.robbed) || 0;
    const killed = Number(row.outcomes.killed) || 0;
    facts.push({ k: 'Outcomes', v: `rescued ${rescued} · robbed ${robbed} · killed ${killed}`, tone: 'calm' });
  }
  if (row.avoidsPlayerLane === true) facts.push({ k: 'Lane', v: 'Avoids yours', tone: 'foe' });
  const lines = [];
  if (row.lastOutcome && row.lastAtS != null && Number.isFinite(Number(row.lastAtS))) {
    lines.push({ label: 'Last meeting', text: `${row.lastOutcome} · ${Math.round(Number(row.lastAtS))}s` });
  }
  const links = [];
  if (row.homeStationId && STATION_BY_ID.has(row.homeStationId)) {
    links.push({ ref: 'station:' + row.homeStationId, label: STATION_BY_ID.get(row.homeStationId).name });
  }
  if (row.factionId && FACTION_BY_ID.has(row.factionId)) {
    links.push({ ref: 'faction:' + row.factionId, label: FACTION_BY_ID.get(row.factionId).name });
  }
  return { kicker: 'Captain', label: String(row.name), facts, lines, links, route: null };
}

/** The live contract record for an id, across active/available/offered and every station board.
 *  Shared with the watch list's deadline pin — contracts are live records, not a catalogue. */
export function findContractRecord(state, id) {
  const pools = [
    state && state.missions && state.missions.active,
    state && state.missions && state.missions.available,
    state && state.missions && state.missions.offered,
  ];
  // Station mission boards hold live offers too — a board row must open the same dossier or it is
  // a door into an empty room.
  const boards = state && state.missions && state.missions.boards;
  if (boards) {
    for (const sid in boards) {
      const slots = boards[sid] && boards[sid].slots;
      if (Array.isArray(slots)) pools.push(slots);
    }
  }
  let rec = null;
  for (const pool of pools) {
    if (!pool) continue;
    const list = Array.isArray(pool) ? pool : Object.values(pool);
    rec = list.find((m) => m && (m.id === id || m.missionId === id)) || rec;
    if (rec) break;
  }
  return rec;
}

function contractDossier(state, id) {
  // Contracts are LIVE records, not a catalogue: existence is a state question. No record → null,
  // and the caller renders nothing rather than a dossier for a contract that is not on offer.
  const rec = findContractRecord(state, id);
  if (!rec) return null;
  const facts = [];
  // Board offers pay in `reward_cr` and go to `destSectorId`; accepted missions carry
  // `reward`/`sectorId`. Read both spellings — the dossier must not depend on which pool answered.
  const reward = rec.reward ?? rec.rewardCr ?? rec.reward_cr;
  if (reward != null) facts.push({ k: 'Pays', v: creditText(reward), tone: 'goal', num: true });
  const owner = factionLabel(rec.factionId);
  if (owner) facts.push({ k: 'Posted by', v: owner, tone: 'calm' });
  if (rec.status) facts.push({ k: 'Status', v: String(rec.status).replace(/_/g, ' '), tone: 'calm' });
  else facts.push({ k: 'Status', v: 'On offer', tone: 'calm' });
  const lines = [];
  if (rec.description || rec.summary || rec.brief) lines.push({ label: 'Terms', text: String(rec.description || rec.summary || rec.brief) });
  const links = [];
  if (rec.factionId && FACTION_BY_ID.has(rec.factionId)) links.push({ ref: 'faction:' + rec.factionId, label: FACTION_BY_ID.get(rec.factionId).name });
  const sectorId = rec.sectorId || rec.destSectorId;
  if (sectorId && SECTOR_BY_ID.has(sectorId)) links.push({ ref: 'sector:' + sectorId, label: SECTOR_BY_ID.get(sectorId).name });
  return { kicker: 'Contract', label: rec.title || null, facts, lines, links, route: sectorId ? { screen: 'chart', focus: 'sector:' + sectorId } : null };
}

const DOSSIERS = {
  faction: factionDossier,
  commodity: commodityDossier,
  station: stationDossier,
  sector: sectorDossier,
  hull: hullDossier,
  module: moduleDossier,
  captain: captainDossier,
  contract: contractDossier,
};

/**
 * resolveEntity(state, ref) -> dossier | null
 *
 * dossier = { type, id, ref, label, kicker, accent?, facts[], details[], lines[], links[], route }
 *   facts    tier-1: what you need to decide, as { k, v, tone } — tone is a grammar §4 role name
 *   details  tier-2: engineering readings behind a Details disclosure, same shape as facts
 *   lines    tier-3: the record, as { label, text, tone? }
 *   links    the graph — other refs reachable from here. This is what makes it one system.
 *   route    where to go to ACT on it, or null. A request; entityLinks.js honours it.
 *
 * NULL for an unknown ref, and the caller renders NOTHING. No placeholder dossier ever.
 */
export function resolveEntity(state, ref) {
  const parsed = parseEntityRef(ref);
  if (!parsed) return null;
  const build = DOSSIERS[parsed.type];
  if (!build) return null;
  let body = null;
  try { body = build(state, parsed.id); } catch (_) { return null; }
  if (!body) return null;
  const label = entityLabel(ref) || body.label || (parsed.type === 'contract' ? 'Contract' : null);
  if (!label) return null;
  return {
    type: parsed.type, id: parsed.id, ref, label,
    kicker: body.kicker || parsed.type,
    accent: body.accent || null,
    facts: (body.facts || []).filter((f) => f && f.k && f.v != null && f.v !== ''),
    details: (body.details || []).filter((f) => f && f.k && f.v != null && f.v !== ''),
    lines: (body.lines || []).filter((l) => l && l.text),
    links: (body.links || []).filter((l) => l && l.ref && l.label),
    route: body.route || null,
  };
}

// ── PQ-183.02 global find ──────────────────────────────────────────────────────────────────────
// One key finds ANYTHING: every entity class the resolver can open is enumerable here. Rows are
// the refs themselves — a find result is a door, and the drawer's delegated handler opens it, so
// find can never name a thing it cannot show.
const FIND_ORDER = { faction: 0, commodity: 1, station: 2, hull: 3, module: 4, captain: 5, sector: 6, contract: 7 };

/**
 * Search every resolvable entity class by name. Returns { ref, label, type, kicker, detail }.
 * Prefix matches outrank substring matches; kinds hold the FIND_ORDER reading order. Only refs
 * that resolve to a live dossier are returned — a find that cannot open is a lie.
 */
export function searchEntities(state, query, { limit = 14 } = {}) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const rows = [];
  const push = (type, id, label, detail = '') => {
    if (!id || !label) return;
    const name = String(label);
    if (!name.toLowerCase().includes(q)) return;
    const ref = type + ':' + id;
    if (!entityExists(ref)) return;
    rows.push({ ref, label: name, type, kicker: DOSSIERS[type] ? type : 'Contact', detail });
  };

  for (const f of FACTION_META) push('faction', f.id, f.name);
  for (const c of COMMODITIES) push('commodity', c.id, c.name);
  for (const [id, st] of STATION_BY_ID) {
    const sec = SECTOR_OF_STATION.get(id);
    const secName = sec && SECTOR_BY_ID.get(sec) ? SECTOR_BY_ID.get(sec).name : '';
    push('station', id, st && st.name, secName ? `in ${secName}` : '');
  }
  for (const h of SHIPS) push('hull', h.id, h.name);
  for (const m of MODULES.concat(WEAPONS, BODY_MODULES)) push('module', m.id, m.name);
  for (const a of knownAces()) push('captain', a && a.id, a && a.name, a && a.crew ? String(a.crew) : '');
  for (const row of rosterCaptains(state)) {
    if (!row || !row.id || !row.name) continue;
    if (aceById(row.id) || aceById(String(row.id).replace(/^captain:/, ''))) continue;
    const name = String(row.name);
    if (!name.toLowerCase().includes(q)) continue;
    const ref = String(row.id).startsWith('captain:') ? String(row.id) : `captain:${row.id}`;
    if (!parseEntityRef(ref)) continue;
    rows.push({ ref, label: name, type: 'captain', kicker: 'captain', detail: row.homeStationId ? String(row.homeStationId) : '' });
  }
  for (const s of SECTORS) push('sector', s.id, s.name);

  // Contracts are live records — enumerate the same pools findContractRecord scans.
  const seenContracts = new Set();
  const contractPools = [
    state && state.missions && state.missions.active,
    state && state.missions && state.missions.available,
    state && state.missions && state.missions.offered,
  ];
  const boards = state && state.missions && state.missions.boards;
  if (boards) {
    for (const sid in boards) {
      const slots = boards[sid] && boards[sid].slots;
      if (Array.isArray(slots)) contractPools.push(slots);
    }
  }
  for (const pool of contractPools) {
    if (!pool) continue;
    const list = Array.isArray(pool) ? pool : Object.values(pool);
    for (const rec of list) {
      if (!rec) continue;
      const id = rec.id || rec.missionId;
      if (!id || seenContracts.has(id)) continue;
      seenContracts.add(id);
      push('contract', id, rec.title || rec.name || rec.brief || 'Contract');
    }
  }

  rows.sort((a, b) => {
    const ap = a.label.toLowerCase().startsWith(q) ? 0 : 1;
    const bp = b.label.toLowerCase().startsWith(q) ? 0 : 1;
    if (ap !== bp) return ap - bp;
    const ao = FIND_ORDER[a.type] != null ? FIND_ORDER[a.type] : 9;
    const bo = FIND_ORDER[b.type] != null ? FIND_ORDER[b.type] : 9;
    if (ao !== bo) return ao - bo;
    return a.label.localeCompare(b.label);
  });
  return rows.slice(0, Math.max(1, limit));
}
