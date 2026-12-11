#!/bin/bash
# Relaunch one Codex lane manager (packet CX-codex-manager-<lane>) until two runs in a row land nothing.
# Usage: bash scripts/fleet/lead/codex-lane-loop.sh <sim|render> [maxRuns=40]. Run at most two loops at once.
L=$1; cd "$(dirname "$0")/../../.." || exit 1; idle=0
for i in $(seq 1 ${2:-40}); do
  before=$(git log --oneline --grep='\[fh2:' | wc -l)
  node scripts/fleet/run.mjs CX-codex-manager-$L terra --timeout-min=380 >> .devshots/codex-drive/mgr-$L.out 2>&1
  after=$(git log --oneline --grep='\[fh2:' | wc -l)
  echo "$(date +%H:%M) loop-$L run $i landed $((after-before))" >> .devshots/codex-drive/log.md
  if [ "$after" -le "$before" ]; then idle=$((idle+1)); else idle=0; fi
  [ $idle -ge 2 ] && break
  free=$(powershell -NoProfile -Command "[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB)")
  while [ "${free:-0}" -lt 4 ]; do sleep 120; free=$(powershell -NoProfile -Command "[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB)"); done
done
echo "loop-$L ended after $i runs (idle=$idle)"
