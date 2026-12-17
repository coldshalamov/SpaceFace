#!/usr/bin/env bash
# Restart the build queue, the feeder, the reviewer trigger and the watcher after a crash or reboot. Safe to run twice.
cd "$(dirname "$0")/../.." || exit 1
n=$(powershell.exe -NoProfile -Command "@(Get-CimInstance Win32_Process | Where-Object { (\$_.Name -match 'bash' -and \$_.CommandLine -match 'director-queue\.sh.?\s*\$') -or (\$_.Name -eq 'node.exe' -and \$_.CommandLine -match 'fleet.(run|perf-feed|watch)\.mjs') }).Count" | tr -dc '0-9')
[ "$n" != "0" ] && { echo "jobs are already running"; exit 0; }
for d in .devshots/fleet/runs/*/; do [ -f "$d/EXIT.json" ] || echo '{"code":137,"note":"cut off by a crash or reboot"}' > "$d/EXIT.json"; done
Q=.devshots/fleet/director-queue.txt
for id in $(node -e 'for (const c of require("./.devshots/fleet/fnd-assigned.json")) console.log(c.id)'); do
  grep -q "^FND-$id " $Q 2>/dev/null && continue
  last=$(ls -td .devshots/fleet/runs/FND-$id.*/ 2>/dev/null | grep -v -- -sub- | head -1)
  [ -n "$last" ] && grep -q '"code": *0' "$last/EXIT.json" && continue
  [ -f design/program/fleet/packets/FND-$id.md ] && { echo "FND-$id deepseek 70"; cat $Q 2>/dev/null; } > $Q.tmp && mv $Q.tmp $Q
done
rm -f .devshots/fleet/land-loop.stop
echo 5 > .devshots/fleet/director-max.txt
export SPACEFACE_HEAVY_SLOTS=1
(nohup bash scripts/fleet/director-queue.sh >> .devshots/fleet/director-queue.out 2>&1 &)
(nohup node scripts/fleet/perf-feed.mjs >> .devshots/fleet/perf-feed.out 2>&1 &)
(nohup node scripts/fleet/watch.mjs >> .devshots/fleet/watch.out 2>&1 &)
echo "restarted: queue runner, feeder and watcher (the watcher starts the reviewer when a job finishes); queued jobs: $(grep -c . $Q)"
