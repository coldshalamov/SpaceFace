#!/usr/bin/env node
// GATE-ROOM-CENSUS — count every shader program and opaque material a room really
// uses, with a ceiling that only comes down.
//
//   node scripts/engine/room-census.mjs foundry           print the census + budget check
//   node scripts/engine/room-census.mjs foundry --json    the same census as JSON
//   node scripts/engine/room-census.mjs foundry --write   lower the recorded numbers
//
// The room is built with the same parts the flight-program bake uses
// (scripts/engine/flight-programs.mjs): createFoundrySet for the hall and its
// props, the round-6 Swarm roster and the first starter's ship through
// crowdProgramLayouts under the Foundry light, the rock field, and the declared
// effect programs. Programs are counted by distinct linked shader sources in a
// capture pass (no browser, no GPU); materials by their hook key. What this
// cannot see is named at the end of every report.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildEffects,
  buildSurfaces,
  buildSwarmCast,
  collectCrowdScenarios,
  createBakeFoundryLighting,
  createCaptureRenderer,
  materialHookKey,
  recipesFingerprint,
  runCapturePass,
  withHeadlessCanvasDocument,
} from './flight-programs.mjs';

export const CENSUS_GROUPS = Object.freeze(['hall', 'props', 'hulls', 'pilot', 'rocks', 'effects', 'other']);
export const CANNOT_SEE = Object.freeze([
  'the passes after the world (distortion, post, composite)',
  'shadows (the depth pass links its own programs)',
  'late effects minted by live play (excess sparks, wakes and pickup bodies the renderer mints on spawn)',
]);
export const MATERIAL_WAY_OUT = 'Reuse a material that is already in the room, or pack it into an atlas. The number is never raised.';
export const PROGRAM_WAY_OUT = 'Reuse a program that is already in the room, or fold the shader into an existing family. The number is never raised.';
export const DEFAULT_BUDGET_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../design/program/engine/room-budget.json');

// The Foundry set merges its hall into named static meshes; working machinery
// (crane, freight span, billet gear, tally board) reads as props, structure as hall.
const PROP_NAME = /(freight|crane|hoist|trolley|billet|escapement|machinery|truss|tally|stack glow|far works)/i;

function classifyFoundryMesh(object) {
  for (let node = object; node; node = node.parent) {
    if (node.name && PROP_NAME.test(node.name)) return 'props';
  }
  return 'hall';
}

function materialKeyFor(group, material) {
  const hook = String(materialHookKey(material) || '').replace(/\s+/g, ' ').trim();
  return `${group}|${material.type || ''}|${material.name || ''}|${hook}`;
}

/**
 * Build the round-6 Foundry census. Returns a plain JSON-serializable object:
 * distinct programs (world pass and all), distinct opaque materials by key,
 * per-group counts, and one example provenance line per program/material.
 */
export async function buildFoundryCensus(repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')) {
  return withHeadlessCanvasDocument(async () => {
    const THREE = await import('three');
    const programTable = await import('../../src/render/programTable.js');
    const desktop = programTable.resolveFlightCapabilityProfile('desktop');
    const factory = programTable.flightProgramFactory;
    const disposables = [];
    try {
      const foundryLighting = await createBakeFoundryLighting(disposables);

      // Hall and props: the real Foundry set, integrated tier, walked mesh by mesh.
      const { createFoundrySet } = await import('../../src/render/arenaSets/foundrySet.js');
      const hallScene = new THREE.Scene();
      const foundrySet = createFoundrySet(hallScene, { gpu: { tier: 'integrated' } });
      disposables.push(() => { try { foundrySet.dispose?.(); } catch { /* ignore */ } });
      const hallScenarios = [];
      hallScene.traverse(object => {
        if (!object.isMesh && !object.isInstancedMesh && !object.isBatchedMesh
          && !object.isSprite && !object.isPoints && !object.isLine) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        const group = classifyFoundryMesh(object);
        for (const material of materials) {
          if (!material) continue;
          hallScenarios.push({
            object, material, geometry: object.geometry,
            label: `foundry:${object.name || 'unnamed'}`, group, kind: 'mesh', pass: 'world',
          });
        }
      });

      // Hulls, pilot and rocks: the round-6 roster plus the first starter's ship,
      // through the crowd's real carriers under the Foundry light.
      const { swarmPlanBlock } = await import('../../src/data/swarmMode.js');
      const { swarmArcadeSeedFor } = await import('../../src/data/swarmLadder.js');
      const { NEW_GAME_STARTERS } = await import('../../src/data/newGameDefaults.js');
      const block = swarmPlanBlock(6, undefined, undefined, 'helios_core', swarmArcadeSeedFor('helios_core'));
      const enemyIds = [...new Set([
        ...block.roster.map(entry => entry.enemyId),
        ...(block.bossId ? [block.bossId] : []),
      ])];
      const cast = await buildSwarmCast(repoRoot, { enemyIds, starterIds: [NEW_GAME_STARTERS[0].id] });
      const crowdScenarios = await collectCrowdScenarios(repoRoot, { foundryLighting, disposables, cast });
      for (const scenario of crowdScenarios) {
        scenario.group = scenario.group === 'hull' ? 'hulls' : scenario.group === 'rock' ? 'rocks' : scenario.group;
      }

      const scenariosByGroup = new Map(CENSUS_GROUPS.map(group => [group, []]));
      for (const scenario of [...hallScenarios, ...crowdScenarios]) {
        const group = CENSUS_GROUPS.includes(scenario.group) ? scenario.group : 'other';
        scenario.group = group;
        scenariosByGroup.get(group).push(scenario);
      }

      // Programs, counted the bake's way: pass 1 collects deduplicated recipes
      // (post-hook) through the live factory; pass 2 links them through a fresh
      // candidate factory built from those recipes, one pass per group. A
      // program's identity is its linked shader source pair. World programs
      // exclude the effects group.
      const worldScenarios = CENSUS_GROUPS.filter(group => group !== 'effects')
        .flatMap(group => scenariosByGroup.get(group));
      const pass1 = runCapturePass(THREE, desktop, factory, worldScenarios, {
        recipes: true, descriptors: false, layoutsFor: () => ['native'],
      });
      if (pass1.state.compileError) throw pass1.state.compileError;
      // buildSurfaces weaves the diffuse family from a shadow-receiving phong
      // template that only the wider cast provides. Without it the room's plain
      // lambert/phong recipes are left to link as themselves in pass 2.
      const censusRecipes = pass1.state.recipes;
      const hasDiffuseTemplate = censusRecipes.some(recipe =>
        recipe.shaderID === 'phong' && String(recipe.fragmentShader || '').includes('getDefaultShadow'));
      const surfaceRecipes = hasDiffuseTemplate ? censusRecipes : censusRecipes.filter(recipe => {
        const vertex = String(recipe.vertexShader || '');
        const diffuse = (recipe.shaderID === 'lambert' || recipe.shaderID === 'phong')
          && !vertex.includes('foundryDeckXZ') && !vertex.includes('foundry') && vertex.startsWith('#define');
        return !diffuse;
      });
      const candidate = programTable.createFlightProgramFactory({
        collection: [],
        effects: buildEffects(censusRecipes),
        surfaces: buildSurfaces(surfaceRecipes),
        fingerprint: recipesFingerprint(pass1.state.recipes, {
          abi: programTable.FLIGHT_PROGRAM_TABLE_ABI,
          profiles: programTable.FLIGHT_CAPABILITY_PROFILES,
        }),
      });
      const programByKey = new Map();
      const noteProgram = (source, group, scenarios) => {
        let row = programByKey.get(source.key);
        if (!row) {
          const first = scenarios[0];
          row = {
            key: source.key,
            groups: [],
            name: (source.recipe && (source.recipe.effect || source.recipe.surface || source.recipe.shaderID)) || 'custom',
            example: first ? `${first.label} (${first.material?.type || 'material'})` : group,
          };
          programByKey.set(source.key, row);
        }
        if (!row.groups.includes(group)) row.groups.push(group);
      };
      const worldKeys = new Set();
      for (const group of CENSUS_GROUPS) {
        if (group === 'effects') continue;
        const scenarios = scenariosByGroup.get(group);
        if (!scenarios.length) continue;
        const { state, sources } = runCapturePass(THREE, desktop, candidate, scenarios, {
          descriptors: true, pass: 'offscreen', offscreen: true,
        });
        if (state.compileError) throw state.compileError;
        for (const source of sources) {
          noteProgram(source, group, scenarios);
          worldKeys.add(source.key);
        }
      }
      // Effects: the candidate's declared effect programs, linked the same way
      // the bake verifies a capability profile.
      const effectRecipes = candidate.declaredPrograms(desktop).filter(recipe => recipe.effect);
      if (effectRecipes.length) {
        const capture = createCaptureRenderer(THREE, desktop, candidate, { recipes: false, descriptors: true });
        capture.renderer.compileFlightPrograms(effectRecipes);
        for (const source of capture.state.sources.values()) noteProgram(source, 'effects', []);
      }

      // Materials: distinct opaque keys across every built scenario; copies count
      // the scenarios drawing with the key.
      const materialByKey = new Map();
      for (const group of CENSUS_GROUPS) {
        for (const scenario of scenariosByGroup.get(group)) {
          const material = scenario.material;
          if (!material) continue;
          const key = materialKeyFor(group, material);
          let row = materialByKey.get(key);
          if (!row) {
            row = {
              key, group, type: material.type || '', name: material.name || '',
              transparent: material.transparent === true, copies: 0, example: scenario.label,
            };
            materialByKey.set(key, row);
          }
          row.copies++;
        }
      }
      const programs = [...programByKey.values()]
        .sort((a, b) => a.key.localeCompare(b.key));
      const materials = [...materialByKey.values()]
        .sort((a, b) => a.key.localeCompare(b.key));
      const opaqueMaterials = materials.filter(row => !row.transparent);
      const groupCounts = {};
      for (const group of CENSUS_GROUPS) {
        groupCounts[group] = {
          scenarios: scenariosByGroup.get(group).length,
          programs: programs.filter(row => row.groups.includes(group)).length,
          opaqueMaterials: opaqueMaterials.filter(row => row.group === group).length,
        };
      }
      return {
        room: 'foundry',
        round: 6,
        enemyIds,
        starterId: NEW_GAME_STARTERS[0].id,
        groups: groupCounts,
        programs,
        materials,
        totals: {
          worldPrograms: worldKeys.size,
          allPrograms: programs.length,
          opaqueMaterials: opaqueMaterials.length,
        },
        programKeysWorld: [...worldKeys].sort(),
        programKeysAll: programs.map(row => row.key),
        materialKeys: opaqueMaterials.map(row => row.key),
        cannotSee: [...CANNOT_SEE],
      };
    } finally {
      for (const dispose of [...disposables].reverse()) { try { dispose?.(); } catch { /* ignore */ } }
    }
  });
}

const COUNT_KINDS = Object.freeze([
  Object.freeze({ name: 'worldPrograms', goal: 16, keysOf: census => census.programKeysWorld, wayOut: PROGRAM_WAY_OUT }),
  Object.freeze({ name: 'allPrograms', goal: 24, keysOf: census => census.programKeysAll, wayOut: PROGRAM_WAY_OUT }),
  Object.freeze({ name: 'opaqueMaterials', goal: 24, keysOf: census => census.materialKeys, wayOut: MATERIAL_WAY_OUT }),
]);

function describeNewKeys(census, kind, newKeys) {
  const lines = [];
  for (const key of newKeys.slice(0, 10)) {
    if (kind.name === 'opaqueMaterials') {
      const row = census.materials.find(entry => entry.key === key);
      lines.push(`  new material ${key} — first seen at ${row ? row.example : 'unknown'} (${row ? row.type : 'material'})`);
    } else {
      const row = census.programs.find(entry => entry.key === key);
      lines.push(`  new program ${key.slice(0, 12)}… ${row ? row.name : ''} — first seen in ${row ? row.groups.join(',') : 'unknown'} at ${row ? row.example : 'unknown'}`);
    }
  }
  if (newKeys.length > 10) lines.push(`  …and ${newKeys.length - 10} more`);
  return lines;
}

/**
 * Compare a census against one room's recorded budget ({now, goal, keys?} per
 * count). Above `now` fails and names what is new; below passes with a notice
 * telling the director to run --write and lower the number.
 */
export function checkAgainstBudget(census, roomBudget) {
  const failures = [];
  const notices = [];
  for (const kind of COUNT_KINDS) {
    const recorded = roomBudget && roomBudget[kind.name];
    if (!recorded || !Number.isFinite(recorded.now)) continue;
    const keys = kind.keysOf(census);
    const count = keys.length;
    if (count > recorded.now) {
      failures.push(`${kind.name} is ${count}, above the recorded ${recorded.now} (goal ${recorded.goal ?? kind.goal}).`);
      const known = new Set(Array.isArray(recorded.keys) ? recorded.keys : []);
      const fresh = keys.filter(key => !known.has(key));
      failures.push(...describeNewKeys(census, kind, fresh.length ? fresh : keys));
      failures.push(kind.wayOut);
    } else if (count < recorded.now) {
      notices.push(`${kind.name} dropped to ${count} (recorded ${recorded.now}): run node scripts/engine/room-census.mjs foundry --write to lower it.`);
    }
  }
  return { ok: failures.length === 0, failures, notices };
}

/**
 * The next budget after a census: counts at or below the recorded number lower
 * (or refresh their keys); anything above is refused by name, never raised.
 */
export function loweredBudget(roomBudget, census) {
  const next = {};
  const refused = [];
  for (const kind of COUNT_KINDS) {
    const recorded = (roomBudget && roomBudget[kind.name]) || {};
    const keys = [...kind.keysOf(census)];
    const count = keys.length;
    const now = Number.isFinite(recorded.now) ? recorded.now : null;
    if (now !== null && count > now) {
      refused.push(kind.name);
      next[kind.name] = { now, goal: recorded.goal ?? kind.goal, ...(Array.isArray(recorded.keys) ? { keys: recorded.keys } : {}) };
    } else {
      next[kind.name] = { now: count, goal: recorded.goal ?? kind.goal, keys };
    }
  }
  return { next, refused };
}

/** Write lowered numbers to a budget file. Refuses (writing nothing) when any count rose. */
export function writeBudgetFile(path, census, room = 'foundry') {
  const existing = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  const { next, refused } = loweredBudget(existing[room], census);
  if (refused.length) return { written: false, refused, path };
  existing[room] = next;
  writeFileSync(path, `${JSON.stringify(existing, null, 2)}\n`);
  return { written: true, refused: [], path };
}

export function formatCensusReport(census) {
  const lines = [];
  lines.push(`loading cost — programs (world ${census.totals.worldPrograms} · all ${census.totals.allPrograms})`);
  const printed = new Set();
  for (const group of CENSUS_GROUPS) {
    for (const row of census.programs) {
      if (printed.has(row.key) || !row.groups.includes(group)) continue;
      printed.add(row.key);
      lines.push(`  [${group}] ${row.key.slice(0, 12)}… ${row.name} — ${row.example}`);
    }
  }
  const opaque = census.materials.filter(row => !row.transparent);
  lines.push(`drawing cost — opaque materials (${opaque.length})`);
  for (const row of [...opaque].sort((a, b) => b.copies - a.copies || a.key.localeCompare(b.key))) {
    lines.push(`  [${row.group}] ${row.copies}× ${row.key} — ${row.example}`);
  }
  lines.push(`totals: worldPrograms ${census.totals.worldPrograms} (goal 16) · allPrograms ${census.totals.allPrograms} (goal 24) · opaqueMaterials ${census.totals.opaqueMaterials} (goal 24)`);
  lines.push(`cannot see: ${census.cannotSee.join('; ')}`);
  return lines.join('\n');
}

async function main(argv) {
  const room = argv[2] && !argv[2].startsWith('--') ? argv[2] : 'foundry';
  if (room !== 'foundry') {
    console.error(`room-census: unknown room "${room}" (only "foundry" is censused today)`);
    return 2;
  }
  const asJson = argv.includes('--json');
  const write = argv.includes('--write');
  const budgetArg = argv.find(arg => arg.startsWith('--budget='));
  const budgetPath = budgetArg ? resolve(budgetArg.slice('--budget='.length)) : DEFAULT_BUDGET_PATH;
  // Import banners (three.quarks) must not pollute --json on stdout.
  const originalLog = console.log;
  console.log = () => {};
  let census;
  try {
    census = await buildFoundryCensus();
  } finally {
    console.log = originalLog;
  }
  if (asJson) {
    console.log(JSON.stringify(census, null, 2));
    return 0;
  }
  console.log(formatCensusReport(census));
  if (write) {
    const result = writeBudgetFile(budgetPath, census, room);
    if (result.written) {
      console.log(`room-budget.json: lowered to worldPrograms ${census.totals.worldPrograms}, allPrograms ${census.totals.allPrograms}, opaqueMaterials ${census.totals.opaqueMaterials}.`);
      return 0;
    }
    console.error(`room-budget.json: refused to raise ${result.refused.join(', ')} — the number is never raised. Remove the new program or material first.`);
    return 1;
  }
  const budget = existsSync(budgetPath) ? JSON.parse(readFileSync(budgetPath, 'utf8')) : {};
  const check = checkAgainstBudget(census, budget[room]);
  for (const notice of check.notices) console.log(notice);
  for (const failure of check.failures) console.error(failure);
  return check.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv).then(
    code => { process.exitCode = code; },
    error => { console.error(error?.stack || error); process.exitCode = 1; },
  );
}
