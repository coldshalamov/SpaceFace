// FH1-WEAPON-IDENTITY — one canonical identity table for every weapon and power
// (src/data/vfxProfiles.js), read by render, audio, combat rock cue, gun families,
// powerFx impact grammar, and Rearm/Refit UI icons.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { WEAPONS } from '../src/data/weapons.js';
import { RECIPES } from '../src/data/audioRecipes.js';
import { GUN_FAMILY_BY_WEAPON_ID } from '../src/data/gunFamilies.js';
import { SURVIVAL_DRAFT_OFFERS } from '../src/data/survivalDraft.js';
import { SWARM_DRAFT_OFFERS } from '../src/data/swarmDraft.js';
import {
  POWER_IDENTITIES,
  WEAPON_IDENTITIES,
  classifyWeaponFamily,
  powerIdentity,
  weaponIconFor,
  weaponIdentity,
  weaponImpactGrammarFor,
  weaponRockKickFor,
  weaponVoiceFor,
} from '../src/data/vfxProfiles.js';
import {
  resolveImpactPresentationProfile,
  resolveMuzzleProfile,
  resolveProjectileTrailProfile,
  resolveWeaponPresentationFamily,
} from '../src/render/vfxProfiles.js';
import { resolveWeaponRecipe } from '../src/render/weapons/recipes.js';
import { weaponSignature } from '../src/render/forceLanguage/catalog.js';
import { recipeForWeapon } from '../src/audio/audioSystem.js';
import { computeRockCueLine, playerKickWeapon } from '../src/combat/rockCueLine.js';
import { resolveItemThumbSpec } from '../src/ui/icons/itemThumbnails.js';

const RECIPE_IDS = new Set(RECIPES.map((r) => r.id));

test('FH1: every shipped weapon and power has a complete canonical identity row', () => {
  assert.equal(Object.keys(WEAPON_IDENTITIES).length, WEAPONS.length);
  for (const def of WEAPONS) {
    const row = weaponIdentity(def.id);
    assert.ok(row, `${def.id} must exist in WEAPON_IDENTITIES`);
    assert.equal(row.id, def.id);
    assert.ok(typeof row.delivery === 'string' && row.delivery.length > 0, `${def.id} delivery`);
    assert.ok(row.picture && row.picture.family && row.picture.variant, `${def.id} picture`);
    assert.equal(row.picture, classifyWeaponFamily(def.id, def), `${def.id} picture matches classifier`);
    assert.equal(row.gunFamily, GUN_FAMILY_BY_WEAPON_ID[def.id], `${def.id} gunFamily projected from table`);
    assert.ok(RECIPE_IDS.has(row.voice), `${def.id} voice ${row.voice} is registered in RECIPES`);
    assert.equal(row.voice, weaponVoiceFor(def.id));
    assert.equal(recipeForWeapon(def.id), row.voice, `${def.id} audioSystem reads table voice`);
    assert.ok(typeof row.icon === 'string' && /^(thumb|armory):/.test(row.icon), `${def.id} icon id`);
    assert.equal(row.icon, weaponIconFor(def.id));
    assert.ok(Array.isArray(row.stateBeats) && row.stateBeats.length >= 2, `${def.id} stateBeats`);

    // Icon asset exists on disk.
    const [kind, base] = row.icon.split(':');
    const rel = kind === 'thumb'
      ? `assets/ui/thumbs/${base}.webp`
      : `assets/ui/generated/armory/${base}.webp`;
    assert.equal(fs.existsSync(rel), true, `${def.id} icon file missing: ${rel}`);

    // Render layer resolves the exact picture variant with zero fallthrough.
    assert.equal(resolveWeaponPresentationFamily(def.id).variant, row.picture.variant);
    assert.equal(resolveWeaponRecipe(def.id).variant, row.picture.variant);
    assert.equal(resolveImpactPresentationProfile(def.id).variant, row.picture.variant);
    assert.equal(resolveMuzzleProfile(def.id, null).variant, row.picture.variant);
    assert.equal(resolveProjectileTrailProfile(def.id).variant, row.picture.variant);
    assert.ok(weaponSignature(row.picture.variant), `${def.id} (${row.picture.variant}) has force-language signature`);
  }

  const expectedPowers = ['pull', 'shove', 'pin', 'bomb', 'plow', 'line', 'telekinesis', 'gyre', 'cloak'];
  assert.deepEqual(Object.keys(POWER_IDENTITIES).sort(), [...expectedPowers].sort());
  for (const key of expectedPowers) {
    const p = powerIdentity(key);
    assert.ok(p, `power ${key} exists`);
    assert.ok(p.picture && p.picture.family && p.picture.variant, `power ${key} picture`);
    assert.ok(p.voice && p.voice.cast && RECIPE_IDS.has(p.voice.cast), `power ${key} cast voice registered`);
    if (p.voice.loop) assert.ok(RECIPE_IDS.has(p.voice.loop), `power ${key} loop voice registered`);
    if (p.voice.finish) assert.ok(RECIPE_IDS.has(p.voice.finish), `power ${key} finish voice registered`);
    assert.ok(Array.isArray(p.stateBeats) && p.stateBeats.length >= 3, `power ${key} stateBeats`);
    const [kind, base] = p.icon.split(':');
    const rel = kind === 'thumb'
      ? `assets/ui/thumbs/${base}.webp`
      : `assets/ui/generated/armory/${base}.webp`;
    assert.equal(fs.existsSync(rel), true, `power ${key} icon file missing: ${rel}`);
    for (const alias of p.aliases) {
      assert.strictEqual(powerIdentity(alias), p, `power alias ${alias} -> ${key}`);
    }
  }
});

test('FH1: Swarm & signature weapons own distinct picture and voice ids (0 generic fallthrough)', () => {
  const swarmAndSignature = [
    ['wpn_disc_launcher_m', 'disc', 'ricochet-disc', 'sfx_wpn_disc', 'blade'],
    ['wpn_glaive_s', 'glaive', 'return-glaive', 'sfx_wpn_glaive', 'blade'],
    ['wpn_singularity_mortar_m', 'mortar', 'singularity-mortar', 'sfx_wpn_mortar', 'mortar'],
    ['wpn_debris_orbit_s', 'orbit', 'debris-orbit', 'sfx_wpn_debris_orbit', 'debris'],
    ['wpn_flamethrower_s', 'flame', 'flame-fan', 'sfx_wpn_flamethrower', 'flame'],
    ['wpn_bank_stream_m', 'stream', 'bank-stream', 'sfx_wpn_bank_stream', 'stream'],
    ['wpn_tumbler_m', 'tumbler', 'tumbler-bolt', 'sfx_wpn_tumbler', 'tumbler'],
  ];
  for (const [id, family, variant, voice, grammar] of swarmAndSignature) {
    const row = weaponIdentity(id);
    assert.equal(row.picture.family, family, `${id} family`);
    assert.equal(row.picture.variant, variant, `${id} variant`);
    assert.equal(row.voice, voice, `${id} voice`);
    assert.equal(recipeForWeapon(id), voice, `${id} audioSystem voice`);
    assert.notEqual(row.voice, 'sfx_wpn_autocannon', `${id} must not fall through to autocannon voice`);
    assert.notEqual(row.voice, 'sfx_wpn_plasma', `${id} must not fall through to plasma voice`);
    assert.notEqual(row.picture.family, 'kinetic', `${id} must not fall through to kinetic family`);
    assert.notEqual(row.picture.family, 'plasma', `${id} must not fall through to plasma family`);
    assert.equal(weaponImpactGrammarFor(id), grammar, `${id} impact grammar`);
  }
  // Arc caster keeps its EMP picture and disruptor voice.
  assert.equal(weaponIdentity('wpn_arc_caster').picture.family, 'emp');
  assert.equal(weaponIdentity('wpn_arc_caster').voice, 'sfx_wpn_disruptor');
});

test('FH1: 0 Rearm cards and 0 combined Rearm+Swarm draft weapons share an icon, and EMP != RCS', () => {
  const empSpec = resolveItemThumbSpec({ defId: 'wpn_emp_disruptor_m' });
  const rcsSpec = resolveItemThumbSpec({ defId: 'wpn_rcs_disruptor_m' });
  assert.ok(empSpec.url && rcsSpec.url, 'both EMP and RCS disruptors resolve raster art');
  assert.notEqual(empSpec.url, rcsSpec.url, 'EMP Disruptor M and RCS Disruptor M must not share an icon');

  const rearmWeaponIds = [...new Set(
    SURVIVAL_DRAFT_OFFERS.map((o) => o.defId).filter((id) => Boolean(WEAPON_IDENTITIES[id])),
  )];
  const rearmUrls = new Map();
  for (const id of rearmWeaponIds) {
    const spec = resolveItemThumbSpec({ defId: id });
    assert.ok(spec.url, `Rearm weapon ${id} must not be blank`);
    assert.equal(rearmUrls.has(spec.url), false,
      `Rearm icon collision on ${spec.url}: ${rearmUrls.get(spec.url)} vs ${id}`);
    rearmUrls.set(spec.url, id);
  }

  const combinedIds = [...new Set([
    ...rearmWeaponIds,
    ...SWARM_DRAFT_OFFERS.map((o) => o.defId).filter((id) => Boolean(WEAPON_IDENTITIES[id])),
  ])];
  const combinedUrls = new Map();
  for (const id of combinedIds) {
    const spec = resolveItemThumbSpec({ defId: id });
    assert.ok(spec.url, `Draft weapon ${id} must not be blank`);
    assert.equal(combinedUrls.has(spec.url), false,
      `Combined Rearm+Swarm icon collision on ${spec.url}: ${combinedUrls.get(spec.url)} vs ${id}`);
    combinedUrls.set(spec.url, id);
  }

  // Every weapon in the full catalog resolves to a non-blank icon URL.
  for (const def of WEAPONS) {
    assert.ok(resolveItemThumbSpec({ defId: def.id }).url, `${def.id} must resolve a non-blank icon`);
  }
});

test('FH1: powerFx._signatureImpact reads the shared table with no id.includes fallbacks', () => {
  const src = fs.readFileSync(new URL('../src/render/vfx/kit/powerFx.js', import.meta.url), 'utf8');
  const start = src.indexOf('_signatureImpact(');
  const end = src.indexOf('levelUp(', start);
  assert.ok(start > 0 && end > start, '_signatureImpact block located');
  const body = src.slice(start, end);
  assert.match(body, /weaponImpactGrammarFor\(/, '_signatureImpact reads weaponImpactGrammarFor');
  assert.equal(body.includes('.includes('), false, '_signatureImpact has zero substring fallbacks');
});

test('FH1: rockCueLine reads the shared table, supports rockKickDv weapons, and leaves siege lance untouched', () => {
  const rockCueSrc = fs.readFileSync(new URL('../src/combat/rockCueLine.js', import.meta.url), 'utf8');
  assert.equal(rockCueSrc.includes("from '../data/weapons.js'"), false,
    'rockCueLine must not keep a private copy of WEAPONS');
  assert.match(rockCueSrc, /from '\.\.\/data\/vfxProfiles\.js'/,
    'rockCueLine reads the shared identity table');

  // wpn_siege_lance_l remains untouched (no kick added in weapons.js — sim builder owns that).
  assert.equal(weaponRockKickFor('wpn_siege_lance_l'), null);

  // rockKickDv-only kickers (Missile Rack M / Torpedo L) also project rock cues cleanly.
  const rock = { id: 2, type: 'asteroid', alive: true, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 }, radius: 18, mass: 120 };
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    data: { fittings: ['wpn_missile_rack_m'] },
  };
  const state = { entityList: [player, rock], entities: new Map([[1, player], [2, rock]]), playerId: 1 };
  const kick = playerKickWeapon(state, player);
  assert.ok(kick && kick.id === 'wpn_missile_rack_m');
  const cue = computeRockCueLine(state, player, { x: 100, z: 0 });
  assert.ok(cue && cue.weaponId === 'wpn_missile_rack_m' && cue.dvSpeed === 60);
});
