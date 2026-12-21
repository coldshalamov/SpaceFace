// Builds an isolated authoritative runtime instance bound to a profile.

import { bindRuntimeToState } from './bindRuntimeToState.js';
import { beginBusSubscriptionTracking } from './registryLifecycle.js';
import { createSimulation } from '../core/sim.js';
import { resolveRuntimeManifest } from './resolveRuntimeManifest.js';
import { getRuntimeProfile } from './runtimeProfiles.js';
import { canonicalSystemId } from './authoritativeSystemManifest.js';

function destroySimulationSystems(systems) {
  const seen = new Set();
  for (const system of [...(systems || [])].reverse()) {
    if (!system || seen.has(system) || typeof system.destroy !== 'function') continue;
    seen.add(system);
    try {
      system.destroy();
    } catch (error) {
      // Teardown is best-effort per system. One optional cleanup hook must not strand later
      // systems or prevent the simulation bus from being cleared.
      console.error('[authoritative-runtime] system destroy failed', system.name || 'unnamed', error);
    }
  }
}

/**
 * @param {object} options
 * @param {string} [options.profileId]
 * @param {number} [options.seed]
 * @param {object} [options.state]
 * @param {object} [options.bus]
 * @param {object} [options.helpers]
 * @param {object[]} [options.systems] focused explicit systems (honest evidence)
 * @param {Map|object} [options.systemLookup] materialize full profile systems
 * @param {{ aiSlot?: object, flightSlot?: object, aiBackend?: string }} [options.slots]
 * @param {boolean} [options.nodeSafeOnly]
 * @param {boolean} [options.tacticalAI]
 * @param {'worker'} [options.stepMode] dedicated realm with live input and worker batching
 */
export function createBoundRuntime(options = {}) {
  const profileId = options.profileId || (options.systems ? null : 'production');
  const explicit = Array.isArray(options.systems) ? options.systems : null;
  const { systemLookup, slots } = options;
  const resolved = resolveRuntimeManifest({
    profileId: profileId || 'production',
    systemLookup,
    slots,
    nodeSafeOnly: options.nodeSafeOnly,
    // Align tacticalAI flag with slot selection.
    tacticalAI: options.tacticalAI === true
      || (options.nodeSafeOnly === true && options.tacticalAI !== false && !explicit),
    explicitSystems: explicit || undefined,
    exclusions: options.exclusions,
  });

  const config = Object.freeze({
    profileId: resolved.profileId,
    evidenceClass: resolved.evidenceClass,
    exclusions: resolved.exclusions,
  });

  let disposed = false;
  // Subscriptions this runtime's init pass installed on a caller-supplied bus.
  // Retained after construction so dispose can retire any the destroy hooks left
  // behind; an internally created bus is unreachable on failure and needs neither.
  let busTracking = null;

  function assertRuntimeActive(action) {
    if (!disposed) return;
    const error = new Error(`Authoritative runtime is disposed; cannot ${action}`);
    error.code = 'AUTHORITATIVE_RUNTIME_DISPOSED';
    throw error;
  }

  const profile = getRuntimeProfile(resolved.profileId);
  let sim = null;
  const registryNames = new Map();

  if (options.createSimulation !== false) {
    let systemsForInit = explicit;
    let systemsForUpdate = null;

    if (!systemsForInit && resolved.authoritativeSystems) {
      // createSimulation always prepends core — strip it from the resolved init list.
      systemsForInit = resolved.authoritativeSystems.filter((s) => s && s.name !== 'core');
    }
    // Production path: step UPDATE_ORDER, not the init/registration list.
    // Focused explicit systems keep registration order (no separate update order).
    if (!explicit && resolved.authoritativeUpdateOrder) {
      systemsForUpdate = resolved.authoritativeUpdateOrder.slice();
    }

    if (systemsForInit || systemsForUpdate) {
      busTracking = beginBusSubscriptionTracking(options.bus || null);
      try {
        sim = createSimulation({
        seed: options.seed,
        state: options.state,
        bus: options.bus,
        helpers: options.helpers,
        // Init list: registration order (or explicit focused list).
        systems: systemsForInit || systemsForUpdate,
        // Step list: authoritative update order when materialised (production parity).
        updateOrder: systemsForUpdate || undefined,
        runtimeManifest: resolved,
        runtimeConfig: config,
        stepMode: options.stepMode,
        // Stage-8 whole-sim worker: the journal lives in the sim realm with the
        // sim (presentationAdapters records into it; the host drains it).
        presentationJournal: options.presentationJournal || null,
        });
      } catch (error) {
        // Partial init: systems that subscribed before the throwing hook have no
        // reachable destroy owner (createSimulation never returned its registry),
        // so retire every subscription this pass installed on the caller's bus and
        // rethrow the original failure. A shared bus rebuilt afterwards then sees
        // each handler exactly once instead of the dead pass's leftovers.
        busTracking?.retireAll();
        busTracking?.restore();
        busTracking = null;
        throw error;
      }
      busTracking?.restore();
      // Keep only name translations. Definitions are templates, and the
      // host's input lookup may change after this run has initialized.
      for (const [i, system] of resolved.authoritativeSystems.entries()) {
        const id = canonicalSystemId(resolved.authoritativeSystemIds[i]);
        if (system.name !== id) registryNames.set(id, system.name);
      }
      if (sim.state) {
        bindRuntimeToState(sim.state, config, resolved);
      }
    }
  }

  const runtime = Object.freeze({
    schema: 'spaceface.authoritativeRuntime.v1',
    config,
    profile,
    manifest: resolved,
    fingerprint: Object.freeze({
      profileHash: resolved.profileHash,
      manifestHash: resolved.manifestHash,
    }),
    state: sim ? sim.state : options.state || null,
    bus: sim ? sim.bus : options.bus || null,
    /** Controlled setup ports for the lab (no unwrapped step). */
    spawn(spec) {
      if (!sim) throw new Error('Authoritative runtime has no simulation host');
      assertRuntimeActive('spawn');
      return sim.spawn(spec);
    },
    getSystem(name) {
      if (!sim) return null;
      const id = canonicalSystemId(name);
      return sim.registry.get(registryNames.get(id) || id);
    },
    getHelpers() {
      if (!sim) return null;
      return sim.helpers;
    },
    debugSystemNames() {
      return sim ? sim.debugSystemNames() : [];
    },
    keepalive(dt, wallDt) {
      if (!sim) throw new Error('Authoritative runtime has no simulation host');
      assertRuntimeActive('keepalive');
      return sim.keepalive(dt, wallDt);
    },
    step(dt, tickBoundary) {
      if (!sim) throw new Error('Authoritative runtime has no simulation host');
      assertRuntimeActive('step');
      return sim.stepWithResult(dt, tickBoundary);
    },
    runTicks(count, dt) {
      if (!sim) throw new Error('Authoritative runtime has no simulation host');
      assertRuntimeActive('run ticks');
      return sim.runTicks(count, dt);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      // sim.dispose only clears the bus — free the Rapier world to prevent WASM leaks.
      if (sim && sim.registry) {
        const physicsSys = sim.registry.get('physics');
        if (physicsSys && typeof physicsSys._disableSg02DynamicAuthority === 'function') {
          try { physicsSys._disableSg02DynamicAuthority(); } catch (_) { /* best-effort */ }
        }
        destroySimulationSystems(sim.registry.systems);
      }
      // Retire any init-pass subscription a throwing destroy hook left behind,
      // before sim.dispose clears the bus wholesale.
      busTracking?.retireAll();
      busTracking = null;
      if (sim && typeof sim.dispose === 'function') sim.dispose();
    },
  });

  return runtime;
}
