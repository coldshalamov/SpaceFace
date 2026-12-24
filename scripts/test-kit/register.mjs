import * as nodeModule from 'node:module';
import { resolve } from './resolveThree.mjs';

// Every test file starts in its own process. Share compiled code between
// them, keeping coverage runs on fresh bytecode for accurate line counts.
if (!process.env.NODE_V8_COVERAGE && !process.execArgv.some(a => a.includes('test-coverage'))
    && !process.env.NODE_OPTIONS?.includes('test-coverage')) nodeModule.enableCompileCache?.();

if (nodeModule.registerHooks) {
  // Thousands of import edges share a few hundred source files. Resolve
  // each plain relative JS URL once. Keep Node's canonical URL (including
  // realpaths) and let the checkout overlay serve the actual bytes.
  const src = new URL('../../src/', import.meta.url).href;
  const resolved = new Map();
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.startsWith(src)) {
        const url = new URL(specifier, context.parentURL).href;
        if (url.startsWith(src)) {
          const hit = resolved.get(url);
          if (hit) return hit;
          const result = next(specifier, context);
          if (result.format === 'module') resolved.set(url, { ...result, shortCircuit: true });
          return result;
        }
      }
      return resolve(specifier, context, next);
    },
  });
} else nodeModule.register('./resolveThree.mjs', import.meta.url);
