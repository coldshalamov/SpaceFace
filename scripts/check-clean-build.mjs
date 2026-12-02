#!/usr/bin/env node
import { buildCommittedHead } from './release-candidate.mjs';

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    console.log('Usage: npm run check:clean-build\nBuild the committed HEAD in disposable staging.');
  } else {
    if (args.length) throw new Error(`unexpected argument: ${args[0]}`);
    const { commit, digest } = await buildCommittedHead();
    console.log(`[check-clean-build] ${commit} built successfully (${digest})`);
  }
} catch (error) {
  console.error(`[check-clean-build] FAILED: ${error.message}`);
  process.exitCode = 1;
}
