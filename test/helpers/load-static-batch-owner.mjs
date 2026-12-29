// Load the actual partsLibrary implementation with test-only exports of its private owners.
// The query isolates this module instance while all of its production dependencies stay shared.
import { registerHooks } from 'node:module';

export async function loadStaticBatchOwners() {
  const target = new URL('../../src/render/partsLibrary.js', import.meta.url);
  target.searchParams.set('staticLeaseTest', '1');
  const hook = registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (url !== target.href) return result;
      return {
        ...result,
        // flushStaticBatchGroup was dropped from partsLibrary as an unused export
        // (23e37edcf0); rebuild the synchronous drain here over the Steps generator.
        source: `${result.source}\nfunction flushStaticBatchGroup(parent, bindings, buckets, options = {}) { const steps = flushStaticBatchGroupSteps(parent, bindings, buckets, options); let step = steps.next(); while (!step.done) step = steps.next(); }\nexport { addStaticBatchMesh, createBindings, createFlightRootTemplateEntry, instantiateFlightRootTemplate, storeFlightRootTemplate, removeFlightRootTemplate, flushStaticBatchGroup, commitAuthoredBoundary, handleAuthoredBoundaryAdmissionError };\n`,
      };
    },
  });
  try {
    return await import(target.href);
  } finally {
    hook.deregister();
  }
}
