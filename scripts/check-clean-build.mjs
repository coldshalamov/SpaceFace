#!/usr/bin/env node
import { buildCommittedHead } from './release-candidate.mjs';

try {
  const { commit, digest } = await buildCommittedHead();
  console.log(`[check-clean-build] ${commit} built successfully (${digest})`);
} catch (error) {
  console.error(`[check-clean-build] FAILED: ${error.message}`);
  process.exitCode = 1;
}
