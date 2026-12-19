import { createBootScheduler } from './bootScheduler.js';
import { getSystemEventModeScope } from '../sim/schedule.js';

/** Ordered, cooperative counterpart to the existing synchronous init loop. Deliberately do NOT
 * await promises returned by init hooks: the original hook contract starts asynchronous resources
 * and the existing explicit readiness gates own those resources. No system runs concurrently here.
 * attempted is the lifecycle owner's rollback list, recorded before each possibly throwing hook.
 */
export async function runBootInitializers(systems, context, options = {}, attempted = [], initialize = system => system.init(context)) {
  const ordered = systems.filter((system) => system && typeof system.init === 'function');
  const scheduler = createBootScheduler(options);
  const bus = context && context.bus;
  const scopeInit = typeof bus?.withInitModeScope === 'function';
  const report = (completed, name) => {
    try { options.onProgress?.({ completed, total: ordered.length, name }); }
    catch { /* progress must not change initialization or rollback */ }
  };
  report(0, '');
  await scheduler.checkpoint(true);
  for (let index = 0; index < ordered.length; index++) {
    const system = ordered[index];
    attempted.push(system);
    const modes = scopeInit ? getSystemEventModeScope(system.name) : null;
    scheduler.measure(system.name || `system-${index + 1}`, () => (
      modes ? bus.withInitModeScope(modes, () => initialize(system)) : initialize(system)
    ));
    report(index + 1, system.name || '');
    const pending = scheduler.checkpoint();
    if (pending) await pending;
  }
  return scheduler.snapshot();
}
