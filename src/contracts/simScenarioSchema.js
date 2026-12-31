// spaceface.simScenario.v1 — declarative deterministic gameplay lab scenarios.
// SEPARATE from spaceface.scenarioContract.v1 (narrative 47-A schema).
// No arbitrary JavaScript expressions; closed-loop policies are registered IDs only.

export const SIM_SCENARIO_SCHEMA = 'spaceface.simScenario.v1';
export const SIM_SCENARIO_VALIDATION_RESULT_SCHEMA = 'spaceface.simScenarioValidationResult.v1';
export const SIM_SCENARIO_CANONICAL_SCHEMA = 'spaceface.simScenarioCanonical.v1';

export const EVIDENCE_CLASSES = Object.freeze([
  'kernel',
  'focused-fixture',
  'production-fixture',
  'public-input',
  'browser-parity',
  'public-route',
  'presentation',
  'performance',
  'human-review',
]);

const ID_PATTERN = /^[a-z][a-z0-9_.:-]*$/i;
const METRIC_NAME_PATTERN = /^[a-z][a-z0-9_.-]*$/i;

const TOP_KEYS = new Set([
  'schema',
  'id',
  'version',
  'title',
  'description',
  'evidenceClass',
  'runtimeProfile',
  'seed',
  'ticks',
  'dt',
  'world',
  'entities',
  'relations',
  'attachments',
  'inputEvents',
  'frames',
  'policies',
  'checkpoints',
  'trace',
  'metrics',
  'assertions',
  'parameterOverlay',
  'fixtureExceptions',
  'systems',
  'observer',
  'notes',
  // H12/H13: comparison policy is part of the validated canonical surface (hashed).
  'saveLoadEquivalence',
]);

/** Canonical compile output may add these top-level keys (J3: still closed). */
const CANONICAL_EXTRA_TOP_KEYS = new Set([
  'inputTape',
  'rendering',
]);
const CANONICAL_TOP_KEYS = new Set([...TOP_KEYS, ...CANONICAL_EXTRA_TOP_KEYS]);
/** Closed keys on the runner-consumed inputTape object (K1/J3). */
const INPUT_TAPE_KEYS = new Set(['events', 'frames']);

const WORLD_KEYS = new Set([
  'fixtureProfile',
  'sectorId',
  'mode',
  'physicsBackend',
  'aiBackend',
  'credits',
]);

const ENTITY_KEYS = new Set([
  'alias',
  'profile',
  'role',
  'team',
  'factionId',
  'isPlayer',
  'pos',
  'vel',
  'heading',
  'angularVelocity',
  'overrides',
  'loadout',
  'persistent',
]);

const ATTACHMENT_KEYS = new Set([
  'defId',
  'ownerAlias',
  'targetAlias',
  'restLength',
]);

const INPUT_EVENT_KEYS = new Set([
  'tick',
  'device',
  'code',
  'pressed',
  'sequence',
  'keys',
  'pointer',
  // G6: buttons intentionally NOT schema-allowed — driver never applies them.
  'gamepad',
  'touch',
]);
/** Explicitly rejected inputEvents fields that validate-but-do-nothing (G6). */
const INPUT_EVENT_REJECTED = new Set(['buttons']);

const FRAME_KEYS = new Set(['tick', 'input', 'commands']);
/**
 * Closed schema for nested frame.input — unknown keys rejected (H14).
 * F9: fireGroup/brake/massline are NOT implemented by the tape driver (or inject action
 * packets that bypass the grammar) — reject them at validation. Use raw key events +
 * masslineHeld/lineLength/orbitDirection which flow through the real grammar.
 */
const FRAME_INPUT_KEYS = new Set([
  'backing',
  'flyHeading',
  'aimWorldY',
  'saucerViewYaw',
  'pitchIntent',
  'moveX',
  'moveZ',
  'turnIntent',
  'boost',
  'fire',
  'aimAngle',
  'reelDelta',
  'masslineHeld',
  'lineLength',
  'orbitDirection',
  'gyreSnare',
]);
/** L6: numeric frame.input fields must be finite numbers (not strings). */
const FRAME_INPUT_NUMBER_KEYS = new Set([
  'backing',
  'flyHeading',
  'aimWorldY',
  'saucerViewYaw',
  'pitchIntent',
  'moveX',
  'moveZ',
  'turnIntent',
  'aimAngle',
  'reelDelta',
  'lineLength',
  'orbitDirection',
]);
/** L6: boolean frame.input fields must be actual booleans (not truthy strings). */
const FRAME_INPUT_BOOLEAN_KEYS = new Set([
  'boost',
  'fire',
  'masslineHeld',
  'gyreSnare',
]);
/** Explicitly rejected unimplemented frame.input fields (F9) — clearer than unknown-key. */
const FRAME_INPUT_REJECTED = new Set(['fireGroup', 'brake', 'massline']);
const POLICY_KEYS = new Set(['id', 'version', 'params']);
const CHECKPOINT_KEYS = new Set(['tick', 'kind', 'label']);
const TRACE_KEYS = new Set(['signals', 'sampleEvery']);
const METRIC_KEYS = new Set(['name', 'version', 'params', 'threshold']);
const ASSERTION_KEYS = new Set([
  'kind',
  'metric',
  'op',
  'value',
  'byTick',
  'fromTick',
  'toTick',
  'signal',
  'holdsTicks',
  'never',
  'equivalence',
  'expected',
  'delta',
  'absolute',
]);
const OVERLAY_KEYS = new Set(['schema', 'version', 'values']);
const POS_KEYS = new Set(['x', 'y', 'z']);

// Strings that look like executable expressions — reject at validation.
const JS_EXPRESSION_RE = /=>|function\s*\(|\$\{|eval\s*\(|new\s+Function|__proto__|constructor\s*\[/;

/**
 * @param {unknown} doc
 * @param {{ file?: string }} [options]
 */
export function validateSimScenario(doc, options = {}) {
  const issues = [];
  const file = options.file || null;

  function issue(path, rule, message) {
    issues.push({ file, path, rule, message });
  }

  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    issue('$', 'type', 'scenario document must be a plain object');
    return result(false, issues);
  }

  rejectUnknownKeys(doc, TOP_KEYS, '$', issue);
  rejectJsExpressions(doc, '$', issue);

  if (doc.schema !== SIM_SCENARIO_SCHEMA) {
    issue('$.schema', 'schema', `expected ${SIM_SCENARIO_SCHEMA}`);
  }
  if (typeof doc.id !== 'string' || !ID_PATTERN.test(doc.id)) {
    issue('$.id', 'id', 'id must match [a-z][a-z0-9_.:-]*');
  }
  if (doc.version != null && (typeof doc.version !== 'number' || !Number.isFinite(doc.version))) {
    issue('$.version', 'type', 'version must be a finite number when present');
  }
  if (typeof doc.evidenceClass !== 'string' || !EVIDENCE_CLASSES.includes(doc.evidenceClass)) {
    issue('$.evidenceClass', 'enum', `evidenceClass must be one of: ${EVIDENCE_CLASSES.join(', ')}`);
  }
  if (typeof doc.seed !== 'number' || !Number.isFinite(doc.seed)) {
    issue('$.seed', 'type', 'seed must be a finite number');
  }
  if (!Number.isInteger(doc.ticks) || doc.ticks < 1) {
    issue('$.ticks', 'type', 'ticks must be a positive integer');
  }
  if (doc.dt != null && (typeof doc.dt !== 'number' || !Number.isFinite(doc.dt) || !(doc.dt > 0))) {
    issue('$.dt', 'type', 'dt must be a finite positive number when present');
  }
  if (doc.runtimeProfile != null && typeof doc.runtimeProfile !== 'string') {
    issue('$.runtimeProfile', 'type', 'runtimeProfile must be a string when present');
  }

  if (doc.world != null) {
    if (typeof doc.world !== 'object' || Array.isArray(doc.world)) {
      issue('$.world', 'type', 'world must be an object');
    } else {
      rejectUnknownKeys(doc.world, WORLD_KEYS, '$.world', issue);
    }
  }

  if (doc.entities != null) {
    if (!Array.isArray(doc.entities)) {
      issue('$.entities', 'type', 'entities must be an array');
    } else {
      const aliases = new Set();
      doc.entities.forEach((ent, i) => {
        const p = `$.entities[${i}]`;
        if (!ent || typeof ent !== 'object' || Array.isArray(ent)) {
          issue(p, 'type', 'entity must be an object');
          return;
        }
        rejectUnknownKeys(ent, ENTITY_KEYS, p, issue);
        if (typeof ent.alias !== 'string' || !ent.alias) {
          issue(`${p}.alias`, 'required', 'entity.alias is required');
        } else if (aliases.has(ent.alias)) {
          issue(`${p}.alias`, 'unique', `duplicate alias ${ent.alias}`);
        } else {
          aliases.add(ent.alias);
        }
        if (typeof ent.profile !== 'string' || !ent.profile) {
          issue(`${p}.profile`, 'required', 'entity.profile is required');
        }
        if (ent.pos != null) validateVec(ent.pos, `${p}.pos`, issue);
        if (ent.vel != null) validateVec(ent.vel, `${p}.vel`, issue);
        if (ent.heading != null && (typeof ent.heading !== 'number' || !Number.isFinite(ent.heading))) {
          issue(`${p}.heading`, 'type', 'heading must be a finite number');
        }
        if (ent.angularVelocity != null
          && (typeof ent.angularVelocity !== 'number' || !Number.isFinite(ent.angularVelocity))) {
          issue(`${p}.angularVelocity`, 'type', 'angularVelocity must be a finite number');
        }
        if (ent.overrides != null && (typeof ent.overrides !== 'object' || Array.isArray(ent.overrides))) {
          issue(`${p}.overrides`, 'type', 'overrides must be an object');
        }
        if (ent.loadout != null && !Array.isArray(ent.loadout) && typeof ent.loadout !== 'object') {
          issue(`${p}.loadout`, 'type', 'loadout must be an array or object');
        }
      });
    }
  }

  if (doc.attachments != null) {
    if (!Array.isArray(doc.attachments)) {
      issue('$.attachments', 'type', 'attachments must be an array');
    } else {
      doc.attachments.forEach((att, i) => {
        const p = `$.attachments[${i}]`;
        if (!att || typeof att !== 'object') {
          issue(p, 'type', 'attachment must be an object');
          return;
        }
        rejectUnknownKeys(att, ATTACHMENT_KEYS, p, issue);
        if (!att.defId || !att.ownerAlias || !att.targetAlias) {
          issue(p, 'required', 'attachment requires defId, ownerAlias, targetAlias');
        }
      });
      if (doc.attachments.length > 0) {
        const cls = doc.evidenceClass;
        if (cls === 'kernel' || cls === 'public-route' || cls === 'presentation') {
          issue('$.attachments', 'evidence', `pre-existing attachments not permitted for evidenceClass=${cls}`);
        }
      }
    }
  }

  if (doc.inputEvents != null) {
    if (!Array.isArray(doc.inputEvents)) {
      issue('$.inputEvents', 'type', 'inputEvents must be an array');
    } else {
      doc.inputEvents.forEach((ev, i) => {
        const p = `$.inputEvents[${i}]`;
        if (!ev || typeof ev !== 'object') {
          issue(p, 'type', 'input event must be an object');
          return;
        }
        // G6: reject schema-allowed-but-ignored fields before generic unknown-key.
        for (const key of Object.keys(ev)) {
          if (INPUT_EVENT_REJECTED.has(key)) {
            issue(`${p}.${key}`, 'unimplemented-input-field',
              `inputEvents.${key} is not applied by the lab tape driver — use code/key maps`);
          }
        }
        rejectUnknownKeys(ev, INPUT_EVENT_KEYS, p, issue);
        if (!Number.isInteger(ev.tick) || ev.tick < 0) {
          issue(`${p}.tick`, 'type', 'tick must be a non-negative integer');
        } else if (Number.isInteger(doc.ticks) && doc.ticks >= 1 && ev.tick >= doc.ticks) {
          // N1: events outside the executed range [0, ticks-1] are never consumed.
          issue(`${p}.tick`, 'tick-out-of-range',
            `input event tick ${ev.tick} is outside executed range [0, ${doc.ticks - 1}]`);
        }
        if (ev.device != null && typeof ev.device !== 'string') {
          issue(`${p}.device`, 'type', 'device must be a string');
        }
        // H14: only keyboard is driven today — reject ignored device classes.
        if (ev.device != null && ev.device !== 'keyboard') {
          issue(`${p}.device`, 'unsupported-field',
            `input device "${ev.device}" is not implemented (keyboard only in V1)`);
        }
        if (ev.pointer != null) {
          issue(`${p}.pointer`, 'unsupported-field', 'pointer input events are not implemented in V1');
        }
        if (ev.gamepad != null) {
          issue(`${p}.gamepad`, 'unsupported-field', 'gamepad input events are not implemented in V1');
        }
        if (ev.touch != null) {
          issue(`${p}.touch`, 'unsupported-field', 'touch input events are not implemented in V1');
        }
        if (ev.code != null && typeof ev.code !== 'string') {
          issue(`${p}.code`, 'type', 'code must be a string');
        }
        if (ev.pressed != null && typeof ev.pressed !== 'boolean') {
          issue(`${p}.pressed`, 'type', 'pressed must be boolean');
        }
      });
    }
  }

  // H14: relations compile but are never applied — reject if present and non-empty.
  if (doc.relations != null) {
    if (!Array.isArray(doc.relations)) {
      issue('$.relations', 'type', 'relations must be an array');
    } else if (doc.relations.length > 0) {
      issue('$.relations', 'unsupported-field',
        'relations are not applied by the lab runner in V1 — omit or leave empty');
    }
  }

  // H14/F8/G8: trace.signals and temporal-assertion signals must name known sample fields.
  // Vacuous names (default/diverged) are not valid unless declared as real sample fields.
  if (doc.trace && Array.isArray(doc.trace.signals)) {
    doc.trace.signals.forEach((sig, i) => {
      if (typeof sig !== 'string' || !ASSERTION_KNOWN_SIGNALS.has(sig)) {
        issue(`$.trace.signals[${i}]`, 'unsupported-field',
          `trace signal "${sig}" is not a known lab sample field`);
      }
    });
  }

  if (doc.frames != null) {
    if (!Array.isArray(doc.frames)) {
      issue('$.frames', 'type', 'frames must be an array');
    } else {
      doc.frames.forEach((frame, i) => {
        const p = `$.frames[${i}]`;
        if (!frame || typeof frame !== 'object') {
          issue(p, 'type', 'frame must be an object');
          return;
        }
        rejectUnknownKeys(frame, FRAME_KEYS, p, issue);
        if (!Number.isInteger(frame.tick) || frame.tick < 0) {
          issue(`${p}.tick`, 'type', 'tick must be a non-negative integer');
        } else if (Number.isInteger(doc.ticks) && doc.ticks >= 1 && frame.tick >= doc.ticks) {
          // N1: frames outside the executed range [0, ticks-1] are never consumed.
          issue(`${p}.tick`, 'tick-out-of-range',
            `frame tick ${frame.tick} is outside executed range [0, ${doc.ticks - 1}]`);
        }
        if (frame.input != null) {
          if (typeof frame.input !== 'object' || Array.isArray(frame.input)) {
            issue(`${p}.input`, 'type', 'input must be an object');
          } else {
            // F9: reject unimplemented fields with an explicit rule before generic unknown-key.
            for (const key of Object.keys(frame.input)) {
              if (FRAME_INPUT_REJECTED.has(key)) {
                issue(`${p}.input.${key}`, 'unimplemented-input-field',
                  `frame.input.${key} is not applied by the lab tape driver — use raw events/grammar fields`);
              }
            }
            // H14: closed schema — silent ignore of nested unknown keys is forbidden.
            rejectUnknownKeys(frame.input, FRAME_INPUT_KEYS, `${p}.input`, issue);
            // L6: type-check nested frame.input values (no truthy-string booleans / numeric strings).
            validateFrameInputValueTypes(frame.input, `${p}.input`, issue);
          }
        }
      });
    }
  }

  if (doc.saveLoadEquivalence != null) {
    const allowed = new Set(['deterministic-covered', 'trace-hash', 'semantic', 'any-weaker']);
    if (typeof doc.saveLoadEquivalence !== 'string' || !allowed.has(doc.saveLoadEquivalence)) {
      issue('$.saveLoadEquivalence', 'enum',
        'saveLoadEquivalence must be deterministic-covered|trace-hash|semantic|any-weaker');
    }
  }

  if (doc.policies != null) {
    if (!Array.isArray(doc.policies)) {
      issue('$.policies', 'type', 'policies must be an array');
    } else {
      doc.policies.forEach((pol, i) => {
        const p = `$.policies[${i}]`;
        if (!pol || typeof pol !== 'object') {
          issue(p, 'type', 'policy ref must be an object');
          return;
        }
        rejectUnknownKeys(pol, POLICY_KEYS, p, issue);
        if (typeof pol.id !== 'string' || !pol.id) {
          issue(`${p}.id`, 'required', 'policy id is required (registered ID, not executable code)');
        }
        if (pol.version != null && typeof pol.version !== 'string' && typeof pol.version !== 'number') {
          issue(`${p}.version`, 'type', 'policy version must be string or number');
        }
        if (typeof pol.id === 'string' && (pol.id.includes('(') || JS_EXPRESSION_RE.test(pol.id))) {
          issue(`${p}.id`, 'no-js', 'policy id must not contain executable expressions');
        }
      });
    }
  }

  if (doc.metrics != null) {
    if (!Array.isArray(doc.metrics)) {
      issue('$.metrics', 'type', 'metrics must be an array');
    } else {
      doc.metrics.forEach((m, i) => {
        const p = `$.metrics[${i}]`;
        if (!m || typeof m !== 'object') {
          issue(p, 'type', 'metric must be an object');
          return;
        }
        rejectUnknownKeys(m, METRIC_KEYS, p, issue);
        if (typeof m.name !== 'string' || !METRIC_NAME_PATTERN.test(m.name)) {
          issue(`${p}.name`, 'id', 'metric name must be a stable registered name');
        }
        // M3: every declared metric MUST have a recognized threshold form.
        // Measurement without a pass/fail contract must not certify.
        if (m.threshold == null) {
          issue(`${p}.threshold`, 'required',
            'metric requires a threshold — measurement alone does not certify');
        } else if (!isValidMetricThreshold(m.threshold)) {
          issue(`${p}.threshold`, 'threshold-form',
            'metric threshold is malformed or unknown — refuse vacuous pass');
        }
      });
    }
  }

  if (doc.assertions != null) {
    if (!Array.isArray(doc.assertions)) {
      issue('$.assertions', 'type', 'assertions must be an array');
    } else {
      // Implemented assertion kinds only. Unimplemented temporal kinds are rejected
      // so scenarios cannot certify untested behavior via silent pass (FIX 6).
      const SUPPORTED_ASSERTION_KINDS = new Set([
        'metric',
        'quantitative',
        'equivalence',
        'settles',
        'never',
        'holds',
        'eventByTick',
        'temporal',
      ]);
      const UNIMPLEMENTED_ASSERTION_KINDS = new Set([
        'precedes',
        'eventInInterval',
        'inputReleaseNextTick',
      ]);
      doc.assertions.forEach((a, i) => {
        const p = `$.assertions[${i}]`;
        if (!a || typeof a !== 'object') {
          issue(p, 'type', 'assertion must be an object');
          return;
        }
        rejectUnknownKeys(a, ASSERTION_KEYS, p, issue);
        if (typeof a.kind !== 'string' || !a.kind) {
          issue(`${p}.kind`, 'required', 'assertion.kind is required');
        } else if (UNIMPLEMENTED_ASSERTION_KINDS.has(a.kind)) {
          issue(`${p}.kind`, 'unsupported-assertion',
            `assertion kind "${a.kind}" is declared but not implemented — refuse silent pass`);
        } else if (!SUPPORTED_ASSERTION_KINDS.has(a.kind)) {
          issue(`${p}.kind`, 'unsupported-assertion',
            `unknown assertion kind "${a.kind}"`);
        } else {
          // H11: closed per-kind required fields — refuse schema-valid vacuous assertions.
          validateAssertionFields(a, p, issue);
        }
      });
    }
  }

  // M3/L5: at least one ASSERTION is required to certify.
  // Metrics measure; assertions bind measurements (or temporal/equivalence contracts) to pass/fail.
  // Automatic finite/resource invariants alone must not certify a feature scenario.
  const assertionCount = Array.isArray(doc.assertions) ? doc.assertions.length : 0;
  if (assertionCount === 0) {
    issue('$.assertions', 'no-causal-oracle',
      'no assertion declared — metrics measure but do not certify; require at least one assertion');
  }

  // L5/M2: public-input requires a nonempty consumed tape (events or frames).
  // For raw docs, inputEvents/frames compile into the runner-consumed tape.
  // N1: nonempty is not enough — at least one event/frame must fall in [0, ticks-1]
  // (the range the runner actually executes). Out-of-range-only tapes never drive input.
  if (doc.evidenceClass === 'public-input') {
    const events = Array.isArray(doc.inputEvents) ? doc.inputEvents : [];
    const frames = Array.isArray(doc.frames) ? doc.frames : [];
    const eventCount = events.length;
    const frameCount = frames.length;
    if (eventCount === 0 && frameCount === 0) {
      issue('$.inputEvents', 'public-input-tape',
        'public-input scenarios require a nonempty consumed tape (inputEvents or frames)');
    } else if (Number.isInteger(doc.ticks) && doc.ticks >= 1) {
      const inRange = (tick) => Number.isInteger(tick) && tick >= 0 && tick < doc.ticks;
      const hasInRange = events.some((ev) => ev && inRange(ev.tick))
        || frames.some((fr) => fr && inRange(fr.tick));
      if (!hasInRange) {
        issue('$.inputEvents', 'no-input-within-tick-range',
          `no input within tick range [0, ${doc.ticks - 1}] — all events/frames are outside the executed run`);
      }
    }
  }

  if (doc.parameterOverlay != null) {
    if (typeof doc.parameterOverlay !== 'object' || Array.isArray(doc.parameterOverlay)) {
      issue('$.parameterOverlay', 'type', 'parameterOverlay must be an object');
    } else {
      rejectUnknownKeys(doc.parameterOverlay, OVERLAY_KEYS, '$.parameterOverlay', issue);
      // FIX 16 / FIX 17: anchorMass resolution is shared with validateCanonicalScenario
      // so raw docs, compile, and precompiled-canonical run all reject orphans.
      for (const extra of collectAnchorMassResolutionIssues(doc, options)) {
        issues.push(extra);
      }
    }
  }

  if (doc.checkpoints != null && !Array.isArray(doc.checkpoints)) {
    issue('$.checkpoints', 'type', 'checkpoints must be an array');
  } else if (Array.isArray(doc.checkpoints)) {
    doc.checkpoints.forEach((c, i) => {
      const p = `$.checkpoints[${i}]`;
      if (!c || typeof c !== 'object') {
        issue(p, 'type', 'checkpoint must be an object');
        return;
      }
      rejectUnknownKeys(c, CHECKPOINT_KEYS, p, issue);
    });
  }

  if (doc.trace != null) {
    if (typeof doc.trace !== 'object' || Array.isArray(doc.trace)) {
      issue('$.trace', 'type', 'trace must be an object');
    } else {
      rejectUnknownKeys(doc.trace, TRACE_KEYS, '$.trace', issue);
    }
  }

  if (doc.systems != null && !Array.isArray(doc.systems)) {
    issue('$.systems', 'type', 'systems must be an array of system ids when present');
  }

  if (doc.observer != null && typeof doc.observer !== 'object') {
    issue('$.observer', 'type', 'observer must be an object when present');
  }

  if (doc.fixtureExceptions != null && !Array.isArray(doc.fixtureExceptions)) {
    issue('$.fixtureExceptions', 'type', 'fixtureExceptions must be an array of strings');
  }

  return result(issues.length === 0, issues);
}

/**
 * Validate then compile to a canonical initial-setup + input tape artifact.
 * @param {object} doc
 * @param {{ file?: string }} [options]
 */
export function compileSimScenario(doc, options = {}) {
  const validation = validateSimScenario(doc, options);
  if (!validation.ok) {
    return {
      ok: false,
      validation,
      canonical: null,
    };
  }

  const inputEvents = Array.isArray(doc.inputEvents)
    ? doc.inputEvents
      .map((ev, i) => ({
        tick: ev.tick | 0,
        device: ev.device || 'keyboard',
        code: ev.code || '',
        pressed: !!ev.pressed,
        sequence: Number.isInteger(ev.sequence) ? ev.sequence : i,
        keys: ev.keys || null,
        // G6: buttons/pointer/gamepad/touch never compile into the tape (rejected at validate).
      }))
      .sort((a, b) => (a.tick - b.tick) || (a.sequence - b.sequence))
    : [];

  const frames = Array.isArray(doc.frames)
    ? doc.frames
      .map((f) => ({
        tick: f.tick | 0,
        input: f.input ? { ...f.input } : {},
        commands: Array.isArray(f.commands) ? f.commands.map((c) => ({ ...c })) : [],
      }))
      .sort((a, b) => a.tick - b.tick)
    : [];

  const canonical = {
    schema: SIM_SCENARIO_CANONICAL_SCHEMA,
    id: doc.id,
    version: doc.version ?? 1,
    evidenceClass: doc.evidenceClass,
    runtimeProfile: doc.runtimeProfile || 'focused-lab',
    seed: doc.seed >>> 0 || doc.seed,
    ticks: doc.ticks | 0,
    dt: Number.isFinite(doc.dt) && doc.dt > 0 ? doc.dt : 1 / 60,
    world: {
      fixtureProfile: (doc.world && doc.world.fixtureProfile) || 'empty-flight',
      sectorId: (doc.world && doc.world.sectorId) || 'sector_helios_prime',
      mode: (doc.world && doc.world.mode) || 'flight',
      physicsBackend: 'rapier-dynamic',
      aiBackend: (doc.world && doc.world.aiBackend) || 'legacy',
      credits: (doc.world && Number.isFinite(doc.world.credits)) ? doc.world.credits : 5000,
    },
    entities: Array.isArray(doc.entities)
      ? doc.entities.map((e) => ({
        alias: e.alias,
        profile: e.profile,
        role: e.role || null,
        team: e.team ?? 0,
        factionId: e.factionId || null,
        isPlayer: !!e.isPlayer,
        pos: e.pos ? { x: e.pos.x || 0, y: e.pos.y || 0, z: e.pos.z || 0 } : { x: 0, y: 0, z: 0 },
        vel: e.vel ? { x: e.vel.x || 0, y: e.vel.y || 0, z: e.vel.z || 0 } : { x: 0, y: 0, z: 0 },
        heading: Number.isFinite(e.heading) ? e.heading : 0,
        angularVelocity: Number.isFinite(e.angularVelocity) ? e.angularVelocity : 0,
        overrides: e.overrides ? { ...e.overrides } : {},
        loadout: e.loadout ? (Array.isArray(e.loadout) ? e.loadout.slice() : { ...e.loadout }) : null,
        persistent: e.persistent !== false,
      }))
      : [],
    relations: Array.isArray(doc.relations) ? doc.relations.map((r) => ({ ...r })) : [],
    attachments: Array.isArray(doc.attachments)
      ? doc.attachments.map((a) => ({
        defId: a.defId,
        ownerAlias: a.ownerAlias,
        targetAlias: a.targetAlias,
        restLength: a.restLength ?? null,
      }))
      : [],
    inputTape: { events: inputEvents, frames },
    policies: Array.isArray(doc.policies)
      ? doc.policies.map((p) => ({
        id: p.id,
        version: p.version ?? 1,
        params: p.params ? { ...p.params } : {},
      }))
      : [],
    checkpoints: Array.isArray(doc.checkpoints)
      ? doc.checkpoints.map((c) => ({
        tick: c.tick | 0,
        kind: c.kind || 'deterministic-covered',
        label: c.label || null,
      }))
      : [],
    trace: {
      // G8: no vacuous default signal — empty means "all recorded sample fields".
      signals: (doc.trace && Array.isArray(doc.trace.signals)) ? doc.trace.signals.slice() : [],
      sampleEvery: (doc.trace && Number.isInteger(doc.trace.sampleEvery) && doc.trace.sampleEvery > 0)
        ? doc.trace.sampleEvery
        : 1,
    },
    metrics: Array.isArray(doc.metrics)
      ? doc.metrics.map((m) => ({
        name: m.name,
        version: m.version ?? 1,
        params: m.params ? { ...m.params } : {},
        threshold: m.threshold != null ? cloneJson(m.threshold) : null,
      }))
      : [],
    assertions: Array.isArray(doc.assertions)
      ? doc.assertions.map((a) => ({ ...a }))
      : [],
    parameterOverlay: doc.parameterOverlay
      ? {
        schema: doc.parameterOverlay.schema || null,
        version: doc.parameterOverlay.version ?? 1,
        values: doc.parameterOverlay.values ? { ...doc.parameterOverlay.values } : {},
      }
      : null,
    systems: Array.isArray(doc.systems) ? doc.systems.slice() : null,
    observer: doc.observer ? { ...doc.observer } : { enabled: false },
    fixtureExceptions: Array.isArray(doc.fixtureExceptions) ? doc.fixtureExceptions.slice() : [],
    rendering: { detached: true },
    // H12/H13: comparison-affecting policy is part of the hashed canonical artifact.
    // Prefer top-level; lift from notes when only notes carries it (legacy authoring).
    saveLoadEquivalence: resolveSaveLoadEquivalenceForCanonical(doc),
  };

  return { ok: true, validation, canonical };
}

function resolveSaveLoadEquivalenceForCanonical(doc) {
  if (doc && typeof doc.saveLoadEquivalence === 'string' && doc.saveLoadEquivalence) {
    return doc.saveLoadEquivalence;
  }
  if (doc && doc.notes && typeof doc.notes === 'object' && !Array.isArray(doc.notes)
    && typeof doc.notes.saveLoadEquivalence === 'string' && doc.notes.saveLoadEquivalence) {
    return doc.notes.saveLoadEquivalence;
  }
  return 'deterministic-covered';
}

export function formatSimScenarioIssue(issue) {
  const loc = issue.file ? `${issue.file} ` : '';
  return `${loc}${issue.path}: [${issue.rule}] ${issue.message}`;
}

/**
 * Stable structural equality for duplicate raw vs compiled tape surfaces (K1).
 */
function deepEqualJson(a, b) {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * Project a compiled canonical into the raw-shaped fields validateSimScenario understands.
 * J3: canonical validation REUSES the raw field validators — no partial second schema.
 * K1/M2: when inputTape is a plain object, ALWAYS project its events/frames — the runner
 * consumes that object. A valid raw inputEvents/frames must not mask an empty/invalid tape.
 */
function projectCanonicalToRawShape(doc) {
  const projected = { ...doc, schema: SIM_SCENARIO_SCHEMA };
  if (doc.inputTape && typeof doc.inputTape === 'object' && !Array.isArray(doc.inputTape)) {
    // M2: consumed tape always wins, including empty arrays. Missing tape fields project
    // as empty so raw inputEvents/frames cannot mask an empty consumed tape.
    if (doc.inputTape.events != null && !Array.isArray(doc.inputTape.events)) {
      projected.inputEvents = doc.inputTape.events; // raw validator rejects non-array type
    } else {
      projected.inputEvents = Array.isArray(doc.inputTape.events) ? doc.inputTape.events : [];
    }
    if (doc.inputTape.frames != null && !Array.isArray(doc.inputTape.frames)) {
      projected.frames = doc.inputTape.frames;
    } else {
      projected.frames = Array.isArray(doc.inputTape.frames) ? doc.inputTape.frames : [];
    }
  }
  // Strip canonical-only keys so raw TOP_KEYS unknown-key checks stay closed.
  delete projected.inputTape;
  delete projected.rendering;
  return projected;
}

/**
 * Full semantic + structural checks for precompiled canonicals.
 * J3: reuses validateSimScenario (unknown keys, NaN rejection, entity/world/assertion rules).
 * G6/FIX 17: options.canonical must not bypass the field checks a raw document gets.
 * K1: inputTape is a closed object; its events/frames are validated exactly; duplicates
 * of raw inputEvents/frames are rejected unless identical to the consumed tape.
 *
 * @param {object} doc precompiled canonical (or raw-shaped doc)
 * @param {{ file?: string }} [options]
 */
export function validateCanonicalScenario(doc, options = {}) {
  const issues = [];
  const file = options.file || null;
  function issue(path, rule, message) {
    issues.push({ file, path, rule, message });
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    issue('$', 'type', 'canonical scenario must be a plain object');
    return result(false, issues);
  }

  // Schema may be raw or precompiled-canonical.
  if (doc.schema !== SIM_SCENARIO_SCHEMA && doc.schema !== SIM_SCENARIO_CANONICAL_SCHEMA) {
    issue('$.schema', 'schema',
      `expected ${SIM_SCENARIO_SCHEMA} or ${SIM_SCENARIO_CANONICAL_SCHEMA}`);
  }

  // J3: closed top-level surface for canonical extras (inputTape/rendering allowed; unknown not).
  rejectUnknownKeys(doc, CANONICAL_TOP_KEYS, '$', issue);

  // L3/K1: inputTape is REQUIRED on every canonical (even empty {events:[],frames:[]}).
  // Validate the EXACT object the runner consumes; do not let raw fields mask it.
  const hasInputTape = Object.prototype.hasOwnProperty.call(doc, 'inputTape');
  if (!hasInputTape) {
    issue('$.inputTape', 'required',
      'inputTape is required on every canonical (use empty {events:[],frames:[]} when none)');
  } else if (!doc.inputTape || typeof doc.inputTape !== 'object' || Array.isArray(doc.inputTape)) {
    issue('$.inputTape', 'type',
      'inputTape must be a plain object (closed tape consumed by the runner)');
  } else {
    rejectUnknownKeys(doc.inputTape, INPUT_TAPE_KEYS, '$.inputTape', issue);
    if (doc.inputTape.events != null && !Array.isArray(doc.inputTape.events)) {
      issue('$.inputTape.events', 'type', 'inputTape.events must be an array when present');
    }
    if (doc.inputTape.frames != null && !Array.isArray(doc.inputTape.frames)) {
      issue('$.inputTape.frames', 'type', 'inputTape.frames must be an array when present');
    }
    // M2/L5: public-input requires nonempty CONSUMED tape (canonical.inputTape only).
    // Raw inputEvents/frames are compilation inputs, not consumed authority — they must
    // not mask an empty inputTape that the runner actually steps.
    // N1: also require at least one consumed event/frame tick in [0, ticks-1].
    if (doc.evidenceClass === 'public-input') {
      const tapeEvents = Array.isArray(doc.inputTape.events) ? doc.inputTape.events : [];
      const tapeFrames = Array.isArray(doc.inputTape.frames) ? doc.inputTape.frames : [];
      if (tapeEvents.length === 0 && tapeFrames.length === 0) {
        issue('$.inputTape', 'public-input-tape',
          'public-input scenarios require a nonempty consumed tape (inputTape.events or inputTape.frames)');
      } else if (Number.isInteger(doc.ticks) && doc.ticks >= 1) {
        const inRange = (tick) => Number.isInteger(tick) && tick >= 0 && tick < doc.ticks;
        const hasInRange = tapeEvents.some((ev) => ev && inRange(ev.tick))
          || tapeFrames.some((fr) => fr && inRange(fr.tick));
        if (!hasInRange) {
          issue('$.inputTape', 'no-input-within-tick-range',
            `no input within tick range [0, ${doc.ticks - 1}] — all tape events/frames are outside the executed run`);
        }
      }
    }
    // Duplicate raw + compiled surfaces: reject unless identical (no masking).
    if (doc.inputEvents != null && doc.inputTape.events != null) {
      if (
        !Array.isArray(doc.inputEvents)
        || !Array.isArray(doc.inputTape.events)
        || !deepEqualJson(doc.inputEvents, doc.inputTape.events)
      ) {
        issue('$.inputTape.events', 'duplicate-input',
          'inputEvents and inputTape.events both present but not identical — '
          + 'raw must not mask an invalid compiled tape');
      }
    }
    if (doc.frames != null && doc.inputTape.frames != null) {
      if (
        !Array.isArray(doc.frames)
        || !Array.isArray(doc.inputTape.frames)
        || !deepEqualJson(doc.frames, doc.inputTape.frames)
      ) {
        issue('$.inputTape.frames', 'duplicate-input',
          'frames and inputTape.frames both present but not identical — '
          + 'raw must not mask an invalid compiled tape');
      }
    }
  }

  // Reuse the full raw validator on a projected raw-shaped document.
  // Projection always uses the consumed inputTape when it is a plain object.
  const projected = projectCanonicalToRawShape(doc);
  const raw = validateSimScenario(projected, options);
  for (const rawIssue of raw.issues) {
    // Schema was rewritten to raw for reuse; keep our canonical-aware schema issue only.
    if (rawIssue.path === '$.schema') continue;
    // K1: when validating via inputTape projection, surface paths under $.inputTape.*.
    if (hasInputTape && doc.inputTape && typeof doc.inputTape === 'object'
      && !Array.isArray(doc.inputTape)) {
      let p = rawIssue.path || '';
      if (p.startsWith('$.inputEvents')) {
        p = `$.inputTape.events${p.slice('$.inputEvents'.length)}`;
      } else if (p.startsWith('$.frames')) {
        p = `$.inputTape.frames${p.slice('$.frames'.length)}`;
      }
      issues.push({ ...rawIssue, path: p });
    } else {
      issues.push(rawIssue);
    }
  }

  return result(issues.length === 0, issues);
}

// ── helpers ──────────────────────────────────────────────────────────────────

function result(ok, issues) {
  return {
    schema: SIM_SCENARIO_VALIDATION_RESULT_SCHEMA,
    ok,
    documentSchema: SIM_SCENARIO_SCHEMA,
    issueCount: issues.length,
    issues,
  };
}

/**
 * Known sample fields shared with trace.signals validation (F8/G8).
 * G8: `default` and `diverged` removed — they are not recorded sample fields and
 * enabled vacuous temporal passes (`never default` → ok:true).
 */
const ASSERTION_KNOWN_SIGNALS = new Set([
  'tick', 'playerX', 'playerZ', 'playerVelX', 'playerVelZ', 'playerRot',
  'playerAlive', 'hull', 'cap', 'credits', 'tetherActive', 'distance', 'restLength',
  'radiusError', 'radialSpeed', 'tangentialSpeed', 'tangentFraction', 'tension',
  'angularSpeed', 'attachmentActive', 'loadBand', 'mtActive', 'mtPhase', 'mtStrain',
  'orbitAssistActive', 'orbitAssistReason',
  'cmdX', 'cmdZ', 'cmdRejected', 'cmdClamped', 'settles',
]);

/**
 * L4: temporal bound fields must be finite integers (not strings / floats / NaN).
 * String bounds like "10" must fail validation so Number.isFinite coercion cannot
 * restore full-trace evaluation.
 */
function isFiniteInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && Number.isFinite(value);
}

function validateTemporalBoundFields(a, p, issue) {
  for (const key of ['fromTick', 'toTick', 'byTick', 'holdsTicks']) {
    if (a[key] == null) continue;
    if (!isFiniteInteger(a[key])) {
      issue(`${p}.${key}`, 'type',
        `${key} must be a finite integer (string/float/NaN bounds are rejected)`);
    }
  }
  if (isFiniteInteger(a.fromTick) && isFiniteInteger(a.toTick) && a.fromTick > a.toTick) {
    issue(`${p}.fromTick`, 'range', 'fromTick must be <= toTick');
  }
  if (a.holdsTicks != null && isFiniteInteger(a.holdsTicks) && a.holdsTicks < 1) {
    issue(`${p}.holdsTicks`, 'range', 'holdsTicks must be a positive integer');
  }
  if (a.byTick != null && isFiniteInteger(a.byTick) && a.byTick < 0) {
    issue(`${p}.byTick`, 'range', 'byTick must be a non-negative integer');
  }
  if (a.fromTick != null && isFiniteInteger(a.fromTick) && a.fromTick < 0) {
    issue(`${p}.fromTick`, 'range', 'fromTick must be a non-negative integer');
  }
  if (a.toTick != null && isFiniteInteger(a.toTick) && a.toTick < 0) {
    issue(`${p}.toTick`, 'range', 'toTick must be a non-negative integer');
  }
}

/**
 * L6: nested frame.input values — finite numbers for axes; real booleans for flags.
 */
function validateFrameInputValueTypes(input, p, issue) {
  if (!input || typeof input !== 'object') return;
  for (const key of Object.keys(input)) {
    const value = input[key];
    if (value == null) continue;
    if (FRAME_INPUT_NUMBER_KEYS.has(key)) {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        issue(`${p}.${key}`, 'type',
          `frame.input.${key} must be a finite number (got ${typeof value})`);
      }
    } else if (FRAME_INPUT_BOOLEAN_KEYS.has(key)) {
      if (typeof value !== 'boolean') {
        issue(`${p}.${key}`, 'type',
          `frame.input.${key} must be a boolean (got ${typeof value})`);
      }
    }
  }
}

/**
 * M3: recognized metric threshold forms only. Unknown/malformed shapes must not
 * fall through to a vacuous pass at evaluation.
 * @param {*} threshold
 * @returns {boolean}
 */
function isValidMetricThreshold(threshold) {
  if (threshold == null) return false;
  if (typeof threshold === 'number') return Number.isFinite(threshold);
  if (typeof threshold !== 'object' || Array.isArray(threshold)) return false;
  if (threshold.op === '<=' || threshold.op === '>=' || threshold.op === '<' || threshold.op === '>') {
    return Number.isFinite(threshold.value);
  }
  if (threshold.op === '==' || threshold.op === 'eq') {
    return Number.isFinite(threshold.value)
      && (threshold.epsilon == null || Number.isFinite(threshold.epsilon));
  }
  if (threshold.op === 'range') {
    return Number.isFinite(threshold.min) && Number.isFinite(threshold.max);
  }
  if (threshold.op != null) return false; // unknown op
  // Shorthand forms without op.
  if (threshold.max != null && threshold.min == null && threshold.value == null) {
    return Number.isFinite(threshold.max);
  }
  if (threshold.min != null && threshold.max == null && threshold.value == null) {
    return Number.isFinite(threshold.min);
  }
  if (threshold.min != null && threshold.max != null) {
    return Number.isFinite(threshold.min) && Number.isFinite(threshold.max);
  }
  if (threshold.value != null && threshold.min == null && threshold.max == null) {
    return Number.isFinite(threshold.value);
  }
  return false;
}

/** H11: per-kind required fields so assertions cannot pass vacuously. */
function validateAssertionFields(a, p, issue) {
  const kind = a.kind;
  // L4: type-check temporal bounds on every assertion that may carry them.
  validateTemporalBoundFields(a, p, issue);
  if (kind === 'metric' || kind === 'quantitative') {
    if (typeof a.metric !== 'string' || !a.metric) {
      issue(`${p}.metric`, 'required', `${kind} assertion requires metric`);
    }
    const hasThreshold = a.threshold != null
      || a.op != null
      || a.value != null
      || a.expected != null;
    if (!hasThreshold) {
      issue(`${p}`, 'required', `${kind} assertion requires threshold/op/value/expected`);
    }
  } else if (kind === 'never') {
    if (!a.signal && !a.never && !a.event) {
      issue(`${p}.signal`, 'required', 'never assertion requires signal (or never/event)');
    } else {
      const signal = a.signal || a.never || a.event;
      // F8: unknown temporal signals fail validation (not vacuous pass at evaluation).
      if (typeof signal === 'string' && !ASSERTION_KNOWN_SIGNALS.has(signal)) {
        issue(`${p}.signal`, 'unknown-signal',
          `temporal signal "${signal}" is not a known lab sample field`);
      }
    }
  } else if (kind === 'holds' || kind === 'eventByTick' || kind === 'settles') {
    if (kind !== 'settles' && !a.signal) {
      issue(`${p}.signal`, 'required', `${kind} assertion requires signal`);
    } else if (a.signal && kind !== 'settles') {
      if (typeof a.signal === 'string' && !ASSERTION_KNOWN_SIGNALS.has(a.signal)) {
        issue(`${p}.signal`, 'unknown-signal',
          `temporal signal "${a.signal}" is not a known lab sample field`);
      }
    } else if (kind === 'settles' && a.signal && a.signal !== 'settles') {
      if (typeof a.signal === 'string' && !ASSERTION_KNOWN_SIGNALS.has(a.signal)) {
        issue(`${p}.signal`, 'unknown-signal',
          `temporal signal "${a.signal}" is not a known lab sample field`);
      }
    }
  } else if (kind === 'equivalence') {
    if (!a.equivalence && !a.expected && !a.signal) {
      issue(`${p}.equivalence`, 'required',
        'equivalence assertion requires equivalence/expected comparison target');
    }
  }
}

/**
 * Collect orphan lab.anchorMass issues (empty when resolvable or not set).
 * Shared by validateSimScenario and validateCanonicalScenario.
 */
function collectAnchorMassResolutionIssues(doc, options = {}) {
  const issues = [];
  if (!doc || typeof doc !== 'object') return issues;
  const overlay = doc.parameterOverlay;
  if (!overlay || typeof overlay !== 'object' || Array.isArray(overlay)) return issues;
  const values = overlay.values;
  if (!values || typeof values !== 'object' || Array.isArray(values)) return issues;
  if (values['lab.anchorMass'] == null) return issues;
  if (docHasResolvableAnchorMassTarget(doc)) return issues;
  issues.push({
    path: '$.parameterOverlay.values["lab.anchorMass"]',
    rule: 'anchor-mass-target',
    message: 'lab.anchorMass requires a resolvable target (attachment targetAlias or entity alias "anchor")',
    file: options.file || null,
  });
  return issues;
}

/**
 * Structural check: can lab.anchorMass resolve a target from the scenario document?
 * Requires attachment.targetAlias present among entities, or an entity alias "anchor".
 * Shared by validate + run (via compileSimScenario → validateSimScenario / validateCanonicalScenario).
 */
function docHasResolvableAnchorMassTarget(doc) {
  if (!doc || !Array.isArray(doc.entities)) return false;
  const aliases = new Set(doc.entities.map((e) => e && e.alias).filter(Boolean));
  const atts = Array.isArray(doc.attachments) ? doc.attachments : [];
  for (const att of atts) {
    if (att && typeof att.targetAlias === 'string' && att.targetAlias && aliases.has(att.targetAlias)) {
      return true;
    }
  }
  return aliases.has('anchor');
}

function rejectUnknownKeys(obj, allowed, path, issue) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      issue(`${path}.${key}`, 'unknown-field', `unknown field "${key}"`);
    }
  }
}

function rejectJsExpressions(value, path, issue, depth = 0) {
  if (depth > 24 || value == null) return;
  if (typeof value === 'function') {
    issue(path, 'no-js', 'functions are not allowed in scenario JSON');
    return;
  }
  if (typeof value === 'string') {
    if (JS_EXPRESSION_RE.test(value)) {
      issue(path, 'no-js', 'arbitrary JavaScript expressions are not allowed in scenario documents');
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => rejectJsExpressions(v, `${path}[${i}]`, issue, depth + 1));
    return;
  }
  if (typeof value === 'object') {
    // Explicit expression fields are always rejected.
    for (const banned of ['expr', 'expression', 'js', 'javascript', 'eval', 'fn', 'callback']) {
      if (Object.prototype.hasOwnProperty.call(value, banned)) {
        issue(`${path}.${banned}`, 'no-js', `field "${banned}" is not allowed (no executable expressions)`);
      }
    }
    for (const [k, v] of Object.entries(value)) {
      rejectJsExpressions(v, `${path}.${k}`, issue, depth + 1);
    }
  }
}

function validateVec(v, path, issue) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    issue(path, 'type', 'vector must be an object');
    return;
  }
  rejectUnknownKeys(v, POS_KEYS, path, issue);
  for (const k of ['x', 'y', 'z']) {
    if (v[k] != null && (typeof v[k] !== 'number' || !Number.isFinite(v[k]))) {
      // J3: NaN/Infinity are typeof 'number' but must not pass as positions/velocities.
      issue(`${path}.${k}`, 'type', `${k} must be a finite number`);
    }
  }
}

function cloneJson(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}
