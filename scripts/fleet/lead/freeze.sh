#!/usr/bin/env bash
# The show freeze (lead, 2026-12-01). Starts at 16:20: stop the fleet, build from a clean export of HEAD,
# verify the production bundle (deploy-web verify + player smoke + private preview), freeze it as a show snapshot,
# and capture Swarm + Adventure from the same clean source for the lead's frame review. Never promotes to prod.
cd /c/Users/93rob/Documents/GitHub/SpaceFace || exit 1
OUT=.devshots/director/marathon/freeze; mkdir -p "$OUT"; S="$OUT/SUMMARY.txt"
say() { echo "[$(date +%H:%M:%S)] $*" | tee -a "$S"; }
until [ "$(date +%H%M)" -ge 1620 ]; do sleep 60; done
say "FREEZE START"
# 1. Stop the fleet: queue stop files, then kill each active runner by verified PID.
for q in devin3 neon1 neon2 ember zcode dsx; do touch ".devshots/fleet/queues/$q.stop"; done
touch .devshots/fleet/queues/ds-pool.stop; echo 0 > .devshots/fleet/queues/ds-pool.max
for m in .devshots/fleet/active/*.json; do
  [ -f "$m" ] || continue
  pkt=$(basename "$m" .json); pid=$(node -e "try{console.log(require('./'+process.argv[1]).pid)}catch{}" "$m")
  [ -z "$pid" ] && continue
  ok=$(powershell -NoProfile -Command "\$p=Get-CimInstance Win32_Process -Filter 'ProcessId=$pid'; if(\$p -and \$p.CommandLine -match 'fleet[\\\\/]run\.mjs'){ 'yes' }" | tr -d '\r')
  if [ "$ok" = "yes" ]; then taskkill //PID "$pid" //T //F > /dev/null 2>&1; say "stopped $pkt (pid $pid)"; else say "skip $pkt (pid $pid not a runner)"; fi
done
sleep 30
# 2. Free the game slot if a stopped lane's capture still holds it (only probe/check/measure commands).
L=$(node scripts/fleet/game-lock.mjs status); say "lock: $L"
hp=$(echo "$L" | sed -nE 's/^held by pid ([0-9]+):.*/\1/p')
if [ -n "$hp" ]; then
  ok=$(powershell -NoProfile -Command "\$p=Get-CimInstance Win32_Process -Filter 'ProcessId=$hp'; if(\$p -and \$p.CommandLine -match 'game-lock\.mjs'){ 'yes' }" | tr -d '\r')
  [ "$ok" = "yes" ] && { taskkill //PID "$hp" //T //F > /dev/null 2>&1; say "ended lane capture holding the lock (pid $hp)"; }
fi
# 3. Clean export of HEAD and the gates on it.
SHA=$(git rev-parse --short HEAD); D="build/clean-$SHA"; say "FREEZE_SHA $SHA ($(git log -1 --format=%s | cut -c1-90))"
rm -rf "$D"; mkdir -p "$D"; git archive HEAD | tar -x -C "$D" || { say "EXPORT FAILED"; exit 1; }
( cd "$D" && npm run -s check:sim > ../freeze-checksim.log 2>&1 ); say "check:sim exit $? sha $(grep -o '"sha256": "[0-9a-f]*"' build/freeze-checksim.log | tail -1)"
( cd "$D" && npm run -s check:src-imports 2>&1 | tail -1 ) | tee -a "$S"
# 4. Build the production bundle from the clean export (no timeout).
( cd "$D" && npm run -s build:bundle > ../freeze-build.log 2>&1 ); rc=$?; say "build exit $rc"; tail -3 build/freeze-build.log >> "$S"
[ $rc -ne 0 ] && { say "BUILD FAILED - stop"; exit 1; }
[ -d "$D/build/web" ] || { [ -d "$D/build/web.__building" ] && mv "$D/build/web.__building" "$D/build/web"; }
# 5. Swap it into build/web (keep the previous one).
[ -d build/web ] && mv build/web "build/web.prev-$(date +%H%M)"
mv "$D/build/web" build/web && say "build/web <- clean $SHA ($(du -sh build/web | cut -f1))"
# 6. Verify (asset reachability, production headers + crossOriginIsolated, player smoke) and upload a PRIVATE preview.
node scripts/deploy-web.mjs --preview --skip-build --yes > "$OUT/deploy-preview.log" 2>&1; say "deploy --preview exit $?"
grep -E "\[deploy\]|PASS|FAIL|smoke|isolated" "$OUT/deploy-preview.log" | tail -12 >> "$S"
# 7. Freeze it as the show snapshot.
node scripts/deploy-web.mjs --snapshot > "$OUT/snapshot.log" 2>&1; say "snapshot exit $?"; tail -3 "$OUT/snapshot.log" >> "$S"
# 8. Frames for the lead from the live tree (= HEAD plus any orphan edits listed here; the bundle excludes them), quiet machine.
say "uncommitted src at capture time: $(git status --porcelain -- src styles | wc -l) files"; git status --porcelain -- src styles | head -30 >> "$S"
export SF_LOCK_URGENT=1
node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=5 --max-min=12 --out="$OUT/swarm" > "$OUT/swarm.log" 2>&1; say "swarm capture exit $?"; head -c 300 "$OUT/swarm/summary.txt" >> "$S"; echo >> "$S"
node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=adventure --minutes=9 --out="$OUT/adventure" > "$OUT/adventure.log" 2>&1; say "adventure capture exit $?"; head -c 300 "$OUT/adventure/summary.txt" >> "$S"; echo >> "$S"
say "FREEZE DONE sha $SHA"
