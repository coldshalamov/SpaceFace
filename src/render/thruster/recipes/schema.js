/**
 * Data-driven VFX recipe contract (GFX-GROK-01).
 * Recipes describe continuous thruster plumes and short RCS impulses without
 * relying on tint-only differentiation.
 */

export const RECIPE_SCHEMA_VERSION = 1;

export const RECIPE_KINDS = Object.freeze(['continuous_plume', 'impulse_burst']);

export const LAYER_ROLES = Object.freeze([
  'core',
  'inner',
  'sheath',
  'vapor',
  'distortion',
]);

export const QUALITY_TIERS = Object.freeze(['high', 'medium', 'low']);

/** Required top-level fields for every recipe document. */
export const REQUIRED_TOP_LEVEL = Object.freeze([
  'schemaVersion',
  'id',
  'kind',
  'engineFamily',
  'layers',
  'throttle',
  'timing',
  'eventLight',
  'accessibility',
  'quality',
  'identity',
]);
