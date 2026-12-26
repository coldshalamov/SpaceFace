// Registration order is simulation order. Hooks receive the current owner (or its
// isolated construction view) so adoption never leaves them pointing at a scratch world.
import { orchardBodyPlugin } from '../anvilOrchardNative.js';
import { ceresBodyPlugin } from '../ceresWorkfleetArticulation.js';
import { latchNineBodyPlugin } from '../latchNineNative.js';

// Build dispatch once per owner. Single-subscriber hooks, especially stepRecord, stay direct calls.
// A single provider owns native custody and its transfer. Notifications can have several
// listeners, and predicates stop at the first claim.
function ordered(plugins, name) {
  const hooks = plugins.map(plugin => plugin[name]).filter(Boolean);
  if (hooks.length === 1) return hooks[0];
  return (owner, record, pairsForm) => {
    for (const hook of hooks) hook(owner, record, pairsForm);
  };
}

function claimed(plugins, name) {
  const hooks = plugins.map(plugin => plugin[name]).filter(Boolean);
  if (hooks.length === 1) return hooks[0];
  return value => {
    for (const hook of hooks) if (hook(value)) return true;
    return false;
  };
}

// The facade captures cold inputs before an owner can start staging.
export const bodyRestore = Object.freeze({
  contextCurrent(context) { return orchardBodyPlugin.restoreContextCurrent(context); },
  capture(context, state, entities, facade, capability) {
    return orchardBodyPlugin.captureRestore(context, state, entities, facade, capability);
  },
});

export function registerBodyPlugins(owner, options, createRecord) {
  // Native modules can also be imported first by a site. Resolve their exports only
  // after the module graph is initialized, when the owner is constructed.
  const plugins = [orchardBodyPlugin, ceresBodyPlugin, latchNineBodyPlugin];
  for (const plugin of plugins) {
    plugin.install?.(owner, options, createRecord);
    if (!plugin.commands) continue;
    for (const [name, value] of Object.entries(plugin.commands)) {
      if (name in owner) throw new Error('Duplicate body command ' + name);
      Object.defineProperty(owner, name, { value, configurable: true, writable: true });
    }
  }
  return Object.freeze({
    custody: Object.freeze(orchardBodyPlugin.custody),
    prepare: orchardBodyPlugin.prepare,
    recover: orchardBodyPlugin.recover,
    requiresFreshBody: claimed(plugins, 'requiresFreshBody'),
    needsSync: ceresBodyPlugin.needsSync,
    articulated: ceresBodyPlugin.articulated,
    keepsAwake: claimed(plugins, 'keepsAwake'),
    sync: ordered(plugins, 'sync'),
    afterSync: ordered(plugins, 'afterSync'),
    resident: ordered(plugins, 'resident'),
    step: ordered(plugins, 'step'),
    stepRecord: ordered(plugins, 'stepRecord'),
    remove: ordered(plugins, 'remove'),
    dispose: ordered(plugins, 'dispose'),
    exportReady: orchardBodyPlugin.exportReady,
    exportRecordReady: orchardBodyPlugin.exportRecordReady,
    validateRestore: ordered(plugins, 'validateRestore'),
    prepareRestore: ordered(plugins, 'prepareRestore'),
    rebind: ordered(plugins, 'rebind'),
    transferOptions: orchardBodyPlugin.transferOptions,
    prepareTransfer: orchardBodyPlugin.prepareTransfer,
  });
}
