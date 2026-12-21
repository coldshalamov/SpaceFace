// Headless replay and diagnostic adapter for the production simulation service.
export * from '../../src/runtime/laneSimulationService.js';
// A headless host driven through createSimLaneRuntime must publish the real lean
// turn records (the lane fails loud on a ready without a lean block). Pair
// createSimHost with this harness, as wholeSimBrowserWorker does in the browser.
export { createLeanWorkerHarness, pumpLane } from '../test-kit/leanWorkerHarness.mjs';
