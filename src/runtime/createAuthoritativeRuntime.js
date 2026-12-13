// Builds an isolated authoritative runtime instance bound to a profile.

import { bindRuntimeToState } from './bindRuntimeToState.js';
import { createSimulation } from '../core/sim.js';
import { resolveRuntimeManifest } from './resolveRuntimeManifest.js';
import { getRuntimeProfile } from './runtimeProfiles.js';
import { getNodeSystemFactoryTable } from './nodeSystemFactoryTable.js';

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
export function createAuthoritativeRuntime(options = {}) {
  const profileId = options.profileId || (options.systems ? null : 'production');
  const explicit = Array.isArray(options.systems) ? options.systems : null;
  let systemLookup = options.systemLookup;
  let slots = options.slots || null;
  if (!explicit && !systemLookup && options.nodeSafeOnly === true) {
    // The worker and Node use the same tactical AI and flight V3 defaults.
    systemLookup = getNodeSystemFactoryTable({
      aiSlot: slots && slots.aiSlot,
      flightSlot: slots && slots.flightSlot,
    });
    const aiSlot = (slots && slots.aiSlot) || systemLookup.get('aiSlot');
    const flightSlot = (slots && slots.flightSlot) || systemLookup.get('flightSlot');
    slots = {
      aiSlot,
      flightSlot,
      aiBackend: (slots && slots.aiBackend)
        || ((aiSlot && aiSlot.name === 'tacticalAI') ? 'sg06-tactical' : 'legacy'),
    };
  }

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

  function assertRuntimeActive(action) {
    if (!disposed) return;
    const error = new Error(`Authoritative runtime is disposed; cannot ${action}`);
    error.code = 'AUTHORITATIVE_RUNTIME_DISPOSED';
    throw error;
  }

  const profile = getRuntimeProfile(resolved.profileId);
  let sim = null;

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
      // The table maps slot, manifest and exported names to the same definition.
      // Callers must always get the initialized instance forked by createSimulation.
      const definition = systemLookup?.get?.(name);
      return sim.registry.get(definition?.name || name);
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
      if (sim && typeof sim.dispose === 'function') sim.dispose();
    },
  });

  return runtime;
}

/** Attach read-only runtime binding onto game state. */
export { bindRuntimeToState } from './bindRuntimeToState.js';
