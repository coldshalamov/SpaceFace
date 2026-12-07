// Build-time content check — the four content kinds against hand-written JSON Schema
// (plan job F11-CONTENT-PACK, decision memo D27: plain hand-written JSON Schema + Ajv;
// the boss kind is plan job FH1-BOSS-SCHEMA).
//
//   npm run -s content:check                        validate the real tables (gate step `content`)
//   node scripts/content/check.mjs --kind=weapon --fixture=<row.json>
//                                                   validate one fixture row (used by
//                                                   test/content-check.test.mjs to prove the
//                                                   lint fires on seeded bad rows)
//
// Each schema in schemas/ describes the rows its data module exports; the `definitions`
// entries with empty enums (weaponId, techId, commodityId, ...) are filled here from the
// live tables before compiling, so "id references another table" is checked against the
// real ids and can never go stale. `file:line` style errors print the data file, the row
// id and the field path. Exits 1 on any error.
//
// This check runs at build time only. It does NOT replace the runtime user-content
// validators inside the data modules: user-dropped JSON arrives after the build, and those
// passes (e.g. weapons.js userWeaponProblem) are what guard it. The boss kind's rules that
// JSON Schema cannot say (cross-field floors, vocabularies, cross-references) live in
// bossCrossRules below, one named rule each — they replaced
// src/data/encounters/capital-boss/validate.js (FH1-BOSS-SCHEMA).

import Ajv from 'ajv';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SUBSYSTEM_DEFS } from '../../src/data/combatDefs.js';

// Windows ESM dynamic import needs a file:// URL for absolute paths.
const importRepoModule = (repoRelative) => import(pathToFileURL(join(REPO, repoRelative)).href);

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');

const SCHEMA_FILES = {
  weapon: join(HERE, 'schemas', 'weapon.schema.json'),
  enemy: join(HERE, 'schemas', 'enemy.schema.json'),
  sector: join(HERE, 'schemas', 'sector.schema.json'),
  boss: join(HERE, 'schemas', 'boss.schema.json'),
};
const DATA_FILES = {
  weapon: 'src/data/weapons.js',
  enemy: 'src/data/enemies.js',
  sector: 'src/data/sectors.js',
  boss: 'src/data/encounters/capital-boss.js',
};

// The id vocabularies the schemas reference, read from the owning tables at run time.
async function referenceIdSets() {
  const [weapons, ships, commodities, tech, mining, combatDefs, enemies, factions, doctrine, modules] =
    await Promise.all([
      importRepoModule('src/data/weapons.js'),
      importRepoModule('src/data/ships.js'),
      importRepoModule('src/data/commodities.js'),
      importRepoModule('src/data/tech.js'),
      importRepoModule('src/data/mining.js'),
      importRepoModule('src/data/combatDefs.js'),
      importRepoModule('src/data/enemies.js'),
      importRepoModule('src/data/factions/index.js'),
      importRepoModule('src/ai/combatDoctrine.js'),
      importRepoModule('src/data/modules.js'),
    ]);
  const weaponIds = weapons.WEAPONS.map((w) => w.id);
  return {
    weaponId: [...new Set(weaponIds)],
    techId: tech.TECH_NODES.map((t) => t.id),
    commodityId: commodities.COMMODITIES.map((c) => c.id),
    statusId: combatDefs.STATUS_DEFS.map((s) => s.id),
    moduleId: modules.MODULES.map((m) => m.id),
    shipId: ships.SHIPS.map((s) => s.id),
    factionId: [...factions.FACTION_BY_ID.keys()],
    doctrineId: Object.values(doctrine.CombatDoctrineId),
    enemyId: enemies.ENEMY_TYPES.map((e) => e.id),
    asteroidTypeId: mining.ASTEROIDS.map((a) => a.id || a.type),
    sectorId: null, // filled after SECTORS itself is imported (self reference)
  };
}

// --- boss cross-field rules (FH1-BOSS-SCHEMA) --------------------------------
// JSON Schema cannot say these: uniqueness, arithmetic floors, cross-table vocabularies,
// cross-field relationships between acts, beats, wings and plates. One named rule each; the
// error names the encounter (rowId), the beat or act (path) and the rule (message). Ported
// from src/data/encounters/capital-boss/validate.js (deleted), with the packet's new rules
// appended: every beat names a cue id; the telegraph (tellTicks - trackTicks) meets the
// 0.6 s / 36-tick floor; every act except the last has an exit; the fight has a finish rule.
const BOSS_ID = /^[a-z][a-z0-9_]*$/;
const BOSS_CHANNELS = new Set(['kinetic', 'thermal', 'ion', 'plasma', 'phase']);
const BOSS_SUBSYSTEMS = new Set(SUBSYSTEM_DEFS.map((def) => def.id));
const BOSS_REQUIREMENTS = new Set([...BOSS_SUBSYSTEMS].map((id) => id.replace(/^subsystem_/, '')));

// The vocabulary the boss rules resolve wing grammar/twist and status/enemy ids against —
// the same catalogs the production consumers read. Callers may pass a partial vocabulary
// (the tests do); only the sets that are present are enforced.
export async function bossVocabulary() {
  const [combatDefs, enemies] = await Promise.all([
    importRepoModule('src/data/combatDefs.js'),
    importRepoModule('src/data/enemies.js'),
  ]);
  return {
    statusIds: new Set(combatDefs.STATUS_DEFS.map((d) => d.id)),
    grammarIds: new Set(combatDefs.WING_COMPOSITION_GRAMMAR.map((g) => g.id)),
    twistIds: new Set(Object.keys(combatDefs.TWIST_CLAUSES)),
    enemyIds: new Set(enemies.ENEMY_TYPES.map((e) => e.id)),
  };
}

/** Cross-field boss rules; returns [{ path, message, severity }] (empty = clean). */
export function bossCrossRules(e, vocabulary = {}) {
  const errors = [];
  // severity 'warning' entries are printed by the CLI but never fail the build: the packet
  // makes a rule a warning when shipped bosses fail it today and the data must not be
  // invented to satisfy it (the fight finish rule, below).
  const rule = (path, message, severity = 'error') => errors.push({ path, message, severity });
  const finite = (v, min = 0) => Number.isFinite(v) && v >= min;
  const integer = (v, min = 0) => Number.isSafeInteger(v) && v >= min;
  if (!e || !BOSS_ID.test(e.id)) rule('(row)', 'encounter id');
  if (!e || !e.score || typeof e.score !== 'object') {
    rule('(row)', 'missing executable score');
    return errors;
  }
  const s = e.score;
  const boss = e.actors && e.actors.find((a) => a.role === 'capital_hull');
  // W-2 2026-12-06: the Swarm mouth never overlaps the hull it is cut into.
  if (e.swarmMouth && !(finite(e.swarmMouth.centerAhead) && finite(e.swarmMouth.radius, 1)
    && finite(boss && boss.radius, 1) && e.swarmMouth.centerAhead - e.swarmMouth.radius >= boss.radius)) {
    rule('/swarmMouth', 'swarmMouth near edge is inside the hull');
  }
  if (!(boss && boss.count === 1 && finite(boss.hull, 1) && boss.shield === 0 && boss.armor === 0)) {
    rule('/actors', 'damageable capital actor');
  }
  if (!Array.isArray(s.acts) || s.acts.length !== 3) rule('/score/acts', 'exactly three acts');
  if (!Array.isArray(s.beats) || s.beats.length === 0) rule('/score/beats', 'nonempty score');
  if (!(finite(s.engageRadius, 1) && s.suspendRadius > s.engageRadius)) {
    rule('/score/engageRadius', 'engagement hysteresis');
  }
  if (!(integer(s.maxWingMembers) && s.maxWingMembers <= 2)) rule('/score/maxWingMembers', 'two-wing-member ceiling');

  const beats = new Set();
  for (const b of s.beats || []) {
    const path = `/score/beats/${b && b.id}`;
    if (!(b && BOSS_ID.test(b.id) && !beats.has(b.id))) rule(path, 'unique beat id');
    beats.add(b && b.id);
    if (!(integer(b.trackTicks) && integer(b.tellTicks, 90) && b.tellTicks - b.trackTicks >= 90)) {
      rule(path, 'at least 90 locked tell ticks');
    }
    // The 0.6 s floor under the 90-tick rule: a telegraph shorter than this is unreadable
    // even as a floor, whatever the catalog's own stricter rule says.
    if (!(integer(b.trackTicks) && integer(b.tellTicks) && b.tellTicks - b.trackTicks >= 36)) {
      rule(path, 'telegraph of at least 36 ticks (the 0.6 s floor)');
    }
    if (typeof b.cue !== 'string' || !b.cue) rule(path, 'beat names a cue id');
    if (!(integer(b.activeTicks, 1) && b.activeTicks <= 60 && integer(b.recoverTicks, 90))) {
      rule(path, 'bounded active/recovery');
    }
    if (!(Array.isArray(b.requires) && b.requires.length > 0 && b.requires.every((x) => BOSS_REQUIREMENTS.has(x)))) {
      rule(path, 'requirements');
    }
    if (!(typeof b.counter === 'string' && b.counter.length > 15)) rule(path, 'explicit counterplay');
    if (!(Array.isArray(b.shapes) && b.shapes.length > 0 && b.shapes.length <= 4)) rule(path, 'bounded geometry');
    for (const g of b.shapes || []) {
      if (!(['lane', 'sector'].includes(g.kind) && ['hull', 'target'].includes(g.aim) && Number.isFinite(g.heading))) {
        rule(path, 'shape');
      }
      if (g.kind === 'lane') {
        if (!(finite(g.start) && g.end > g.start && finite(g.width, 1) && Number.isFinite(g.lateral))) rule(path, 'lane dimensions');
      } else {
        if (!(finite(g.inner) && g.outer > g.inner && g.halfAngle > 0 && g.halfAngle <= Math.PI)) rule(path, 'sector dimensions');
      }
    }
    const p = b.packet;
    if (!(p && p.penetration === 0 && p.flags && !Object.keys(p.flags).length)) rule(path, 'no protection bypass');
    if (!Object.entries((p && p.channels) || {}).every(([k, v]) => BOSS_CHANNELS.has(k) && finite(v))) {
      rule(path, 'damage channels');
    }
    for (const st of (p && p.statuses) || []) {
      if (!(integer(st.durationTicks, 1) && st.durationTicks <= 120 && st.stacks === 1)) rule(path, 'bounded status');
      if (vocabulary.statusIds && !vocabulary.statusIds.has(st.id)) rule(path, `unknown status ${st.id}`);
    }
    if (b.expose && !(b.expose.status === 'status_unmoored' && integer(b.expose.durationTicks, 1)
      // CX-113: the Iron Maw's verb window may outlast its 5 s jaw-open recovery (6–10 s rule);
      // every other boss keeps the exposure inside its own recovery.
      && b.expose.durationTicks <= (e.id === 'capital_boss_hulk' ? Math.max(b.recoverTicks, 600) : b.recoverTicks))) {
      rule(path, 'honest physical exposure');
    }
  }
  if (s.rangeResponse) {
    if (!(finite(s.rangeResponse.minRange, 1) && s.rangeResponse.minRange < s.engageRadius)) {
      rule('/score/rangeResponse', 'range response threshold');
    }
    if (!beats.has(s.rangeResponse.beatId)) rule('/score/rangeResponse', 'range response beat');
  }

  const acts = Array.isArray(s.acts) ? s.acts : [];
  const actIds = new Set();
  let prior = Infinity;
  let priorAct = null;
  for (const act of acts) {
    const path = `/score/acts/${act && act.id}`;
    if (!(act && BOSS_ID.test(act.id) && !actIds.has(act.id))) rule(path, 'act id');
    actIds.add(act && act.id);
    if (!(finite(act.enter && act.enter.hullAtMost) && act.enter.hullAtMost < prior)) {
      rule(path, 'descending hull thresholds');
    }
    if (act.enter && act.enter.stalledTicksAtLeast != null && !integer(act.enter.stalledTicksAtLeast, 1)) {
      rule(path, 'stall threshold');
    }
    // A stalled pilot can always leave the act: the gate sits below the prior act's (damage
    // your way out) or the act carries a stall threshold (waiting carries you forward).
    const actIndex = actIds.size - 1;
    const belowPrior = actIndex === 0
      ? Number.isFinite(act.enter && act.enter.hullAtMost)
      : Number.isFinite(act.enter && act.enter.hullAtMost) && act.enter.hullAtMost < (priorAct && priorAct.enter && priorAct.enter.hullAtMost);
    if (!belowPrior && !integer(act.enter && act.enter.stalledTicksAtLeast, 1)) {
      rule(path, 'act exit (a hull gate below the prior act, or a stall threshold)');
    }
    if (!((act.enter && act.enter.anyDisabled) || []).every((id) => BOSS_SUBSYSTEMS.has(id))) {
      rule(path, 'subsystem vocabulary');
    }
    if (!Object.entries(act.disabledBarks || {}).every(([id, text]) => BOSS_SUBSYSTEMS.has(id) && typeof text === 'string' && text.length > 15)) {
      rule(path, 'causal dialogue');
    }
    if (!(Array.isArray(act.pattern) && act.pattern.length > 0 && Array.isArray(act.opening))) {
      rule(path, 'executable sequence');
    }
    for (const id of [...(act.opening || []), ...(act.pattern || [])]) {
      if (!beats.has(id)) rule(path, `unknown beat ${id}`);
    }
    prior = act.enter && act.enter.hullAtMost;
    priorAct = act;
  }
  // The fight finish rule: the last act carries a stall threshold, so a stalled fight always
  // ends. Shipped bosses except the Iron Maw wait on the pilot's last shot instead — the rule
  // rides as a warning naming them until the rows carry the threshold.
  const last = acts[acts.length - 1];
  if (!(last && integer(last.enter && last.enter.stalledTicksAtLeast, 1))) {
    rule(`/score/acts/${last && last.id}`,
      'fight finish rule (the last act carries a stall threshold, so a stalled fight always ends)',
      'warning');
  }

  const wingIds = new Set();
  let wingMemberTotal = 0;
  for (const w of s.wings || []) {
    const path = `/score/wings/${w && w.id}`;
    if (!(w && !wingIds.has(w.id) && BOSS_ID.test(w.id))) rule(path, 'unique wing');
    wingIds.add(w && w.id);
    if (!(integer(w.atAct, 0) && w.atAct < 3 && integer(w.ingressTicks, 120))) rule(path, 'ingress/act');
    if (!(w.members && w.members.length === 2 && w.attackDuring === 'recovery')) rule(path, 'bounded pressure');
    wingMemberTotal += w.members ? w.members.length : 0;
    if (vocabulary.grammarIds && !vocabulary.grammarIds.has(w.grammar)) rule(path, `unknown grammar ${w.grammar}`);
    if (vocabulary.twistIds && !vocabulary.twistIds.has(w.twist)) rule(path, `unknown twist ${w.twist}`);
    if (vocabulary.enemyIds) {
      for (const m of w.members || []) {
        if (!vocabulary.enemyIds.has(m.archetype)) rule(path, `unknown enemy ${m.archetype}`);
      }
    }
  }
  if (wingMemberTotal > s.maxWingMembers) rule('/score/wings', 'finite total wing population');

  // GOLD-COLOSSI — rope-detachable plates. A subsystem named in any act's enter.anyDisabled may
  // only be covered by a plate whose shedOnAct is below that act's index: the act shed opens the
  // disabled-route no later than the act that asks for it, so progression never depends on the
  // rope. Two to four plates: the bar is the parts, and a colossus with a deeper part ladder
  // (coupling nodes → armour plates → bay doors → the core) needs more than two.
  const plates = Array.isArray(e.plates) ? e.plates : [];
  if (plates.length < 2 || plates.length > 4) rule('/plates', 'two to four authored plates');
  const plateIds = new Set();
  let shedCount = 0;
  for (const p of plates) {
    const path = `/plates/${p && p.id}`;
    if (!(p && BOSS_ID.test(p.id) && !plateIds.has(p.id))) rule(path, 'unique plate id');
    plateIds.add(p && p.id);
    if (!(typeof p.label === 'string' && p.label.length >= 3 && p.label.length <= 24)) rule(path, 'plain-words label');
    const a = p && p.anchor;
    if (!(a && Number.isFinite(a.x) && Number.isFinite(a.z))) rule(path, 'local anchor');
    if (!(finite(p && p.radius, 1) && finite(p && p.mass, 1) && finite(p && p.holdTension, 0) && (p && p.holdTension) <= 1)) {
      rule(path, 'radius/mass/holdTension');
    }
    if (!BOSS_SUBSYSTEMS.has(p && p.covers)) rule(path, 'covered subsystem vocabulary');
    if (!(p && (p.partId == null || BOSS_ID.test(String(p.partId))))) rule(path, 'aftermath partId');
    if (!(p && (p.shedOnAct == null || (integer(p.shedOnAct, 0) && p.shedOnAct < 3)))) rule(path, 'shedOnAct');
    if (p && p.shedOnAct != null) shedCount++;
  }
  if (shedCount < 1) rule('/plates', 'at least one act-shed plate');
  acts.forEach((act, actIndex) => {
    for (const sub of (act.enter && act.enter.anyDisabled) || []) {
      for (const p of plates) {
        if (p && p.covers === sub && !(p.shedOnAct != null && p.shedOnAct <= actIndex - 1)) {
          rule(`/plates/${p.id}`, `covering ${sub} (disabled at act ${actIndex}) needs shedOnAct <= ${actIndex - 1}`);
        }
      }
    }
  });
  if (JSON.stringify(e).match(/"(?:ignoreInvulnerability|ignoreFriendlyFire|invuln)":true/)) {
    rule('(row)', 'no immunity/authority bypass');
  }
  return errors;
}

// Fill every definition named `<kind>Id`-style that the schema left empty, then compile.
function compileSchema(AjvCtor, schema, idSets) {
  const defs = schema.definitions || (schema.definitions = {});
  for (const [name, def] of Object.entries(defs)) {
    if (def && Array.isArray(def.enum) && def.enum.length === 0) {
      const ids = idSets[name];
      if (!ids) throw new Error(`schema ${schema.$id}: definition "${name}" has no reference id set`);
      if (name === 'sectorId' && !ids.length) throw new Error('sectorId set not filled yet');
      def.enum = [...ids].sort();
      def.description = `${name} values from the live tables (injected by scripts/content/check.mjs)`;
    }
  }
  const ajv = new AjvCtor({ allErrors: true, strict: false });
  return ajv.compile(schema);
}

export const KINDS = Object.keys(SCHEMA_FILES);

/** Validate `rows` as `kind`; returns [{ row, rowId, path, message }] (empty = clean).
 *  `vocabulary` (boss kind only) carries the id sets the cross rules resolve against. */
export async function validateRows(kind, rows, vocabulary = {}) {
  if (!SCHEMA_FILES[kind]) throw new Error(`unknown content kind "${kind}"`);
  const schema = JSON.parse(readFileSync(SCHEMA_FILES[kind], 'utf8'));
  let idSets = null;
  if (kind === 'boss') {
    // The boss schema injects no id tables and the rows arrive as arguments; the cross
    // rules' vocabulary is the caller's (see bossVocabulary for the real catalogs).
  } else {
    idSets = await referenceIdSets();
    const dataMod = await importRepoModule(DATA_FILES[kind]);
    if (kind === 'sector') {
      idSets.sectorId = dataMod.SECTORS.map((s) => s.id);
    } else if (kind === 'enemy') {
      idSets.enemyId = dataMod.ENEMY_TYPES.map((e) => e.id);
      idSets.weaponId = [...new Set([...idSets.weaponId])];
    }
  }
  const validate = compileSchema(Ajv, schema, idSets);
  const errors = [];
  for (const row of rows) {
    if (!validate(row)) {
      for (const err of validate.errors) {
        errors.push({
          row,
          rowId: String((row && row.id) ?? '<no id>'),
          path: err.instancePath || '(row)',
          message: err.message,
          keyword: err.keyword,
          params: err.params,
        });
      }
    }
    if (kind === 'boss') {
      const rowId = String((row && row.id) ?? '<no id>');
      for (const ruleError of bossCrossRules(row, vocabulary)) {
        errors.push({ row, rowId, keyword: 'bossRule', ...ruleError });
      }
    }
  }
  return errors;
}

function formatError(kind, e) {
  return `${DATA_FILES[kind]}  ${e.rowId}  ${e.path}: ${e.message}`;
}

function rowsFor(kind, dataMod) {
  if (kind === 'weapon') return dataMod.WEAPONS;
  if (kind === 'enemy') return dataMod.ENEMY_TYPES;
  if (kind === 'sector') return dataMod.SECTORS;
  if (kind === 'boss') return Object.values(dataMod.CAPITAL_BOSS_ENCOUNTERS);
  throw new Error(`unknown content kind "${kind}"`);
}

async function main() {
  const argv = process.argv.slice(2);
  const kindArg = argv.find((a) => a.startsWith('--kind='));
  const fixtureArg = argv.find((a) => a.startsWith('--fixture='));

  if (kindArg || fixtureArg) {
    if (!kindArg || !fixtureArg) {
      console.error('fixture mode needs both --kind=<weapon|enemy|sector|boss> and --fixture=<row.json>');
      return 2;
    }
    const kind = kindArg.slice('--kind='.length);
    const row = JSON.parse(readFileSync(resolve(fixtureArg.slice('--fixture='.length)), 'utf8'));
    const errors = await validateRows(kind, [row], kind === 'boss' ? await bossVocabulary() : {});
    if (!errors.length) {
      console.log(`FAIL fixture passed when it must fail: ${fixtureArg} (${kind})`);
      return 1;
    }
    for (const e of errors) console.log(`${DATA_FILES[kind]}  ${e.rowId}  ${e.path}: ${e.message}`);
    return 1;
  }

  let failed = 0;
  for (const kind of KINDS) {
    const dataMod = await importRepoModule(DATA_FILES[kind]);
    const rows = rowsFor(kind, dataMod);
    const errors = await validateRows(kind, rows, kind === 'boss' ? await bossVocabulary() : {});
    const hard = errors.filter((e) => e.severity !== 'warning');
    const warnings = errors.filter((e) => e.severity === 'warning');
    if (hard.length) {
      failed += hard.length;
      console.log(`FAIL ${DATA_FILES[kind]} — ${hard.length} error(s) in ${rows.length} rows:`);
      for (const e of hard) console.log('  ' + formatError(kind, e));
    } else {
      console.log(`ok   ${DATA_FILES[kind]} — ${rows.length} rows valid`);
    }
    for (const w of warnings) console.log(`warn ${formatError(kind, w)}`);
  }
  if (failed) {
    console.log(`\ncontent check: ${failed} error(s)`);
    return 1;
  }
  console.log('\ncontent check: all kinds valid');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
