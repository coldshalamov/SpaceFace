#!/usr/bin/env bash
# One reviewer at a time, repeating while builders produce work. Stop with: touch .devshots/fleet/land-loop.stop
cd "$(dirname "$0")/../.." || exit 1
for pass in $(seq 1 12); do
  [ -f .devshots/fleet/land-loop.stop ] && break
  SPACEFACE_HEAVY_SLOTS=1 node scripts/fleet/run.mjs LAND-REVIEW astra --timeout-min=100
  sleep 3600
done
