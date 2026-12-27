import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { createAsyncAdmission } from '../../src/render/asyncAdmission.js';

const require = createRequire(import.meta.url);
const { parse } = require('@babel/parser');
const source = readFileSync(process.env.ENTRY_PARTS_SOURCE
  || new URL('../../src/render/partsLibrary.js', import.meta.url), 'utf8');
const names = new Set([
  'upgradeBoundary', 'preloadAuthoredAssetsForEntity', 'ensureEntityLibrary',
  'admitEntityPlan', 'pumpEntityPlanLane', 'loadPlanIntoLibrary', 'packageResidencyFields',
  'assertAuthoredVisualPreparationActive', 'assertQueuedAuthoredAdmissionActive',
  'waitForAuthoredAdmission', 'libraryHasPreloadPlan', 'recordUrlEndsWith', 'recordIsResident',
]);
const functions = [];
for (let node of parse(source, { sourceType: 'module' }).program.body) {
  if (node.type === 'ExportNamedDeclaration') node = node.declaration;
  if (node?.type === 'FunctionDeclaration' && names.has(node.id.name)) {
    functions.push(source.slice(node.start, node.end));
    names.delete(node.id.name);
  }
}
if (names.size) throw new Error(`Missing production functions: ${[...names]}`);

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const scenario = process.argv[2];
const decode = deferred(), started = deferred();
const library = new Map();
const plan = { hull: ['wholeships/mule_production_v1.glb'] };
const original = new Error('fixture decode failed');
const errors = [], unhandled = [];
let ownerActive = true, compositions = 0, activeDecodeCount = 0;
let errorsBeforeLateDecode = null;
process.on('unhandledRejection', (error) => unhandled.push({ name: error.name, message: error.message }));
process.on('rejectionHandled', () => {});
const noop = () => {};
const env = {
  // No paint fetch runs in this CPU fixture. Exercise the real cache gate.
  prepareRigFinish: (await import('../../src/render/ships/rigFinishSheets.js')).prepareRigFinish,
  mayComposeAuthoredShipLive: () => true,
  isEmptyAdmissionSubstrate: () => true,
  beginAdmissionPhaseTimings: () => ({}), monotonicNow: () => 0,
  loadCanonicalLibrary: async () => library,
  authoredPreloadPlanForEntity: () => plan,
  retainLibraryPlan: noop, planAdmissionByRenderer: new WeakMap(),
  isReleaseAssetMode: () => true, PART_RELEASE_ROOT: 'release/', PART_ROOT: 'source/',
  loadAuthoredPart: () => { started.resolve(); return decode.promise; },
  beginDecodeAdmission: () => { activeDecodeCount++; return {}; },
  finishDecodeAdmission: () => { activeDecodeCount--; },
  normalizePartUrl: (url) => url,
  endAdmissionPhase: noop, recordAdmissionSlice: noop, tier1CausalCounters: () => null,
  buildComposedShipAsync: async () => { compositions++; return { root: {} }; },
  // The fixture's owner never re-epochs: liveness is driven by admission.abort +
  // ownerActive, so a real staleness verdict must never trigger — null keeps the
  // production run on its live path exactly as pre-W116.
  staleAuthoredRunVerdict: () => null,
  // Leaves the extracted production functions gained after this fixture was cut
  // (authoredRuntimeState gate arg, pipeline-phase accounting, residency epoch).
  // None of them decide decode lifetime; they only need to not throw.
  authoredRuntimeState: () => ({}),
  recordAdmissionWork: noop,
  currentResidencyContextGeneration: () => 0,
  settleAuthoredShipToProceduralFallback: noop,
  releaseBoundaryResidency: noop,
  setPresentationAdmission: noop,
  PRESENTATION_ADMISSION: { unavailable: 'unavailable' },
  preparedFoundryFlightRoot: () => null,
  disposePreparedShipBoundaryResources: async () => {},
  installPreparedBoundaryDisposer: () => null,
  boundaryLiveEntity: (_boundary, entity) => entity,
  authoredBoundaryPreparationSignature: () => 'fixture-signature',
  flightRootTemplates: new Map(),
  // Commit-tail pacing yields resolve on a microtask here: the fixture only
  // asserts current-plan decode/cancellation order, so a real present-boundary wait
  // would only delay the same assertions.
  composeYield: async () => {},
  registerPreparedAuthoredAdmission: noop,
  prepareAuthoredShipVisualPipelines: async () => ({}),
  commitAuthoredBoundary: async () => true,
  installWholeShipLodFamilyController: noop,
  handleAuthoredBoundaryAdmissionError: async (_b, _e, _r, _s, error) => {
    errors.push({ name: error.name, message: error.message, original: error === original });
  },
};
// Complete production functions execute unchanged. Only GPU/asset bytes, the canonical
// cache, and final publication/cleanup leaves are controlled by this CPU interleave fixture.
const upgrade = new Function('env', `with (env) { ${functions.join('\n')} return upgradeBoundary; }`)(env);
const admission = createAsyncAdmission();
const options = { asyncAdmission: admission, isResidencyOwnerActive: () => ownerActive };
const boundary = { userData: {}, parent: {} };
const entity = { id: 'fixture-mule', type: 'ship', alive: true, data: { defId: 'ship_mule' } };
// Speculative promises belong to the real queue, not upgradeBoundary. The public
// queue's late success/rejection lifetime is covered by authored-entity-plan-budget.
const running = upgrade(boundary, { userData: {} }, entity, {}, {}, options, noop);
// An early admission error must surface here instead of stranding the decode latch.
await Promise.race([started.promise, running.then(() => {
  throw new Error(`Upgrade ended before decode started: ${JSON.stringify(errors)}`);
})]);
const beforeDecodeCompositions = compositions;
if (scenario === 'owner-departed' || scenario === 'cancel-current-plan') ownerActive = false;
if (scenario === 'cancel-current-plan') {
  // Retire while the exact current decode is pending. Its later rejection must
  // remain observed even after the admission's cancellation has already settled.
  admission.abort('fixture owner retired');
  await nextTurn();
  await nextTurn();
  errorsBeforeLateDecode = errors.length;
  decode.reject(admission.signal.reason);
} else if (scenario === 'decode-failed') decode.reject(original);
else decode.resolve({ url: 'release/wholeships/mule_production_v1.glb' });
// Real event-loop turns detect abandoned rejections that microtask flushes miss.
await running;
await nextTurn();
await nextTurn();
admission.finish();
console.log(JSON.stringify({ errors, unhandled, compositions, beforeDecodeCompositions,
  activeDecodeCount, errorsBeforeLateDecode, hasRequiredRecord: library.get('hull')?.length === 1 }));
