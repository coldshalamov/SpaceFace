#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createGameState } from '../src/core/gameState.js';
import { save } from '../src/save/saveSystem.js';
import { CURRENT_VERSION, MIGRATIONS, OLDEST_SUPPORTED_SAVE_VERSION } from '../src/save/migrations.js';
import { saveSectionTable } from '../src/save/registry.js';

const ROOT_URL = new URL('../', import.meta.url);
const SCHEMA_PATH = new URL('SAVE_SCHEMA.md', ROOT_URL);
const SHAPE_PATH = new URL('design/program/engine/save-shape.json', ROOT_URL);
const IS_MAIN = Boolean(process.argv[1]) && pathToFileURL(process.argv[1]).href === import.meta.url;
const MODE = process.argv.includes('--write')
  ? 'write'
  : process.argv.includes('--check')
    ? 'check'
    : 'print';

if (IS_MAIN) runCli();

function runCli() {
  const report = buildSchemaReport();
  const markdown = renderMarkdown(report);
  const shape = report.shape;
  const shapeText = JSON.stringify(shape, null, 2) + '\n';

  if (MODE === 'write') {
    refuseUnmigratedShapeChange(shape);
    writeFileSync(SCHEMA_PATH, markdown);
    writeFileSync(SHAPE_PATH, shapeText);
    console.log(`Wrote ${fileURLToPath(SCHEMA_PATH)}`);
    console.log(`Wrote ${fileURLToPath(SHAPE_PATH)}`);
  } else if (MODE === 'check') {
    const existing = readFileSync(SCHEMA_PATH, 'utf8');
    // A clean Windows checkout may materialize this generated Markdown as CRLF while the generator
    // deliberately emits repository-stable LF. Schema truth is textual content, not checkout EOL.
    assert.equal(normalizeEol(existing), normalizeEol(markdown),
      'SAVE_SCHEMA.md is stale; run node scripts/generate-save-schema.mjs --write');
    assert.equal(normalizeEol(readFileSync(SHAPE_PATH, 'utf8')), normalizeEol(shapeText),
      'save-shape.json is stale; run node scripts/generate-save-schema.mjs --write');
    console.log(`SAVE_SCHEMA.md OK (version ${CURRENT_VERSION}, ${report.paths.length} paths)`);
  } else {
    process.stdout.write(markdown);
  }
}

/** Regeneration is allowed only in a change that also moves a version: a shape that differs from the
 *  recorded one while CURRENT_VERSION and every section version are unchanged is an unmigrated change. */
function refuseUnmigratedShapeChange(shape) {
  let recorded;
  try { recorded = JSON.parse(readFileSync(SHAPE_PATH, 'utf8')); } catch { return; }
  const verdict = diffSaveShape(recorded, shape);
  if (verdict.shapeProblems.length && !verdict.versionsMoved) {
    throw new Error(`Refusing to regenerate save-shape.json: ${verdict.shapeProblems.join('; ')}. `
      + 'Add a migration in src/save/migrations.js and bump CURRENT_VERSION or the section version first.');
  }
}

function normalizeEol(value) {
  return String(value).replace(/\r\n?/g, '\n');
}

function buildSchemaReport() {
  const state = createGameState(47);
  seedSaveablePlayer(state);
  const ctx = {
    state,
    bus: { emit() {}, on() { return () => {}; } },
    helpers: {},
    registry: { get() { return null; } },
  };
  save.init(ctx);
  const data = normalizeSchemaData(save.serializeData());
  const envelope = save.serialize('schema-fixture');
  validateEnvelope(envelope);
  const migrationReport = validateMigrations();
  return {
    version: CURRENT_VERSION,
    dataKeys: Object.keys(data),
    paths: collectPaths(data),
    migrations: migrationReport.steps,
    migrationCoverage: migrationReport.coverage,
    shape: buildShape(data),
  };
}

/** A fresh game's save shape: per section the sorted key paths with types only, never values. */
function buildShape(data) {
  const versions = {};
  for (const row of saveSectionTable('slot')) versions[row.key] = row.version;
  const sections = {};
  for (const key of Object.keys(data).sort()) {
    const rows = [];
    shapePaths(key, data[key], rows);
    sections[key] = [...new Set(rows)].sort();
  }
  const sectionVersions = {};
  for (const key of Object.keys(sections)) sectionVersions[key] = versions[key] ?? null;
  return { saveVersion: CURRENT_VERSION, sectionVersions, sections };
}

function shapePaths(path, node, rows) {
  rows.push(`${path}: ${describeType(node)}`);
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    if (node.length) shapePaths(`${path}[]`, node[0], rows);
    return;
  }
  for (const key of Object.keys(node)) shapePaths(`${path}.${key}`, node[key], rows);
}

/** Pure comparison used by the generator and by test/save-shape-lock.test.mjs. */
export function diffSaveShape(recorded, live) {
  const shapeProblems = [];
  for (const key of new Set([...Object.keys(recorded.sections || {}), ...Object.keys(live.sections)])) {
    const had = new Set((recorded.sections || {})[key] || []);
    const has = new Set(live.sections[key] || []);
    const gained = [...has].filter((p) => !had.has(p));
    const lost = [...had].filter((p) => !has.has(p));
    if (gained.length || lost.length) {
      shapeProblems.push(`section ${key} ${[gained.length ? `gained keys ${gained.slice(0, 5).join(', ')}` : '', lost.length ? `lost keys ${lost.slice(0, 5).join(', ')}` : ''].filter(Boolean).join(' and ')}`);
    }
  }
  const versionsMoved = recorded.saveVersion !== live.saveVersion
    || JSON.stringify(recorded.sectionVersions) !== JSON.stringify(live.sectionVersions);
  return { shapeProblems, versionsMoved };
}

/** The live shape of a freshly created, seeded game. */
export function buildLiveSaveShape() { return buildSchemaReport().shape; }

function seedSaveablePlayer(state) {
  state.mode = 'flight';
  state.playerId = 1;
  state.nextEntityId = 2;
  state.meta.createdAt = 'schema-fixture';
  state.meta.playtimeS = 0;
  state.player.credits = 5000;
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
  // Optional station stories use the existing player envelope, then return to stationLife on load.
  state.stationLife = {
    rescueNotices: { sector_helios_prime: { recordId: 'schema-rescue', sectorId: 'sector_helios_prime', simTime: 0 } },
    deeds: { sector_helios_prime: { sectorId: 'sector_helios_prime', outcome: 'defended',
      shapeId: 'schema-hauler', encounterId: 'schema-encounter', text: 'A hauler returned safely.', simTime: 0 } },
  };
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    team: 0,
    factionId: 'faction_free',
    radius: 12,
    mass: 100,
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    rot: 0,
    hull: 100,
    hullMax: 100,
    shield: 50,
    shieldMax: 50,
    cap: 100,
    capMax: 100,
    flags: {},
    data: { defId: 'ship_kestrel', fittings: [] },
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
}

function validateEnvelope(envelope) {
  assert.equal(envelope.fmt, 'spaceface-save', 'save envelope format should stay stable');
  assert.equal(envelope.version, CURRENT_VERSION, 'save envelope should use CURRENT_VERSION');
  assert.equal(typeof envelope.checksum, 'string', 'save envelope should include checksum');
  assert.doesNotThrow(() => JSON.stringify(envelope), 'save envelope should be plain JSON');
  assert(envelope.data && envelope.data.entities && envelope.data.entities.player,
    'schema fixture should include a restorable player entity');
}

function normalizeSchemaData(data) {
  const out = JSON.parse(JSON.stringify(data));
  if (out.meta) out.meta.lastSavedAt = '<iso8601>';
  return out;
}

function validateMigrations() {
  const byFrom = new Map();
  for (const step of MIGRATIONS) {
    assert.equal(typeof step.from, 'number', 'migration.from should be numeric');
    assert.equal(typeof step.to, 'number', 'migration.to should be numeric');
    assert.equal(typeof step.fn, 'function', `migration ${step.from}->${step.to} should have fn`);
    assert(!byFrom.has(step.from), `duplicate migration from version ${step.from}`);
    assert(step.to > step.from, `migration ${step.from}->${step.to} must move forward`);
    byFrom.set(step.from, step);
  }

  const coverage = [];
  for (let version = OLDEST_SUPPORTED_SAVE_VERSION; version < CURRENT_VERSION; version++) {
    const data = legacyFixture(version);
    const reached = applyMigrationChain(data, version, byFrom);
    assert.equal(reached, CURRENT_VERSION, `migration chain from v${version} should reach CURRENT_VERSION`);
    assertMigrationDefaults(data);
    const once = stableStringify(data);
    const rerunReached = applyMigrationChain(data, version, byFrom);
    assert.equal(rerunReached, CURRENT_VERSION, `migration chain from v${version} should be re-runnable`);
    assert.equal(stableStringify(data), once, `migration chain from v${version} should be idempotent`);
    coverage.push({ from: version, to: reached });
  }

  return {
    steps: MIGRATIONS.map((m) => ({ from: m.from, to: m.to })),
    coverage,
  };
}

function legacyFixture(version) {
  const data = {
    meta: { version },
    player: {},
    cargo: { items: {}, capVolume: 40, capMass: 60 },
    entities: {
      player: { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { defId: 'ship_kestrel' } },
      persistent: [],
      simTime: 0,
      tick: 0,
    },
  };
  if (version >= 2) data.crafting = { queues: {} };
  if (version >= 3) data.sectorSim = { sectors: {}, meta: {} };
  if (version >= 5) data.combat = { schemaVersion: 1, combatSchemaVersion: 1, actions: {}, attachments: { byId: {} } };
  if (version >= 6) data.nav = { route: null, autoTravel: false, waypoint: null };
  if (version >= 7) data.lossLedger = { entries: [], seed: 0, ghostConvoy: { fired: {} } };
  if (version >= 8) data.aftermathWrecks = { schemaVersion: 1, bySector: {}, seed: 0 };
  return data;
}

function applyMigrationChain(data, fromVersion, byFrom) {
  let version = fromVersion;
  let guard = 0;
  while (version < CURRENT_VERSION && guard++ < 64) {
    const step = byFrom.get(version);
    assert(step, `missing migration from v${version}`);
    step.fn(data);
    version = step.to;
  }
  assert(guard < 64, 'migration chain should not loop');
  return version;
}

function assertMigrationDefaults(data) {
  assert(data.crafting && typeof data.crafting.queues === 'object', 'migrations should seed crafting.queues');
  assert(data.sectorSim && typeof data.sectorSim.sectors === 'object', 'migrations should seed sectorSim.sectors');
  assert(data.sectorSim && typeof data.sectorSim.meta === 'object', 'migrations should seed sectorSim.meta');
  assert(data.combat && data.combat.attachments && typeof data.combat.attachments.byId === 'object',
    'migrations should seed combat attachments');
  assert(data.nav && 'route' in data.nav && 'autoTravel' in data.nav && 'waypoint' in data.nav,
    'migrations should seed nav route/autoTravel/waypoint');
  assert(data.lossLedger && Array.isArray(data.lossLedger.entries),
    'migrations should seed lossLedger.entries');
  assert(data.lossLedger.ghostConvoy && typeof data.lossLedger.ghostConvoy.fired === 'object',
    'migrations should seed lossLedger ghost-convoy receipts');
  assert(data.aftermathWrecks && typeof data.aftermathWrecks.bySector === 'object',
    'migrations should seed aftermathWrecks.bySector');
}

function collectPaths(value) {
  const rows = [];
  visit('$', value);
  rows.sort((a, b) => a.path.localeCompare(b.path));
  return rows;

  function visit(path, node) {
    rows.push({ path, type: describeType(node), sample: sampleValue(node) });
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      if (node.length) visit(`${path}[]`, node[0]);
      return;
    }
    for (const key of Object.keys(node)) visit(`${path}.${key}`, node[key]);
  }
}

function describeType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function sampleValue(value) {
  if (value === null) return 'null';
  const type = describeType(value);
  if (type === 'object') return '{}';
  if (type === 'array') return `length ${value.length}`;
  const raw = String(value);
  return raw.length > 48 ? raw.slice(0, 45) + '...' : raw;
}

function renderMarkdown(report) {
  const lines = [];
  lines.push('# SpaceFace Save Schema');
  lines.push('');
  lines.push('> Generated by `node scripts/generate-save-schema.mjs --write`. Do not edit by hand.');
  lines.push('');
  lines.push(`Current save version: \`${report.version}\``);
  lines.push('');
  lines.push('## Data Key Order');
  lines.push('');
  for (const key of report.dataKeys) lines.push(`- \`${key}\``);
  lines.push('');
  lines.push('## Migration Chain');
  lines.push('');
  for (const step of report.migrations) lines.push(`- v${step.from} -> v${step.to}`);
  lines.push('');
  lines.push('## Migration Coverage');
  lines.push('');
  for (const item of report.migrationCoverage) lines.push(`- v${item.from} fixture migrates to v${item.to}`);
  lines.push('');
  lines.push('## Serialized Paths');
  lines.push('');
  lines.push('| Path | Type | Sample |');
  lines.push('|---|---|---|');
  for (const row of report.paths) {
    lines.push(`| \`${escapeTable(row.path)}\` | ${escapeTable(row.type)} | ${escapeTable(row.sample)} |`);
  }
  lines.push('');
  return lines.join('\n');
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
}

function escapeTable(value) {
  return String(value).replace(/\|/g, '\\|');
}
