#!/usr/bin/env bash
# Keep up to N DeepSeek lanes running from .devshots/fleet/queues/ds-pool.txt (lead tool, 2026-12-01).
cd /c/Users/93rob/Documents/GitHub/SpaceFace || exit 1
LIST=.devshots/fleet/queues/ds-pool.txt
while true; do
  [ -f .devshots/fleet/queues/ds-pool.stop ] && { echo "ds-pool stop file $(date +%H:%M)"; exit 0; }
  N=$(cat .devshots/fleet/queues/ds-pool.max 2>/dev/null || echo 8)
  ACTIVE=$(ls .devshots/fleet/active/*.deepseek.json 2>/dev/null | wc -l)
  WAITING=$(ls .devshots/fleet/queues/ds-pool.waiting.* 2>/dev/null | wc -l)
  HEAD_GB=$(powershell -NoProfile -Command "\$c=(Get-Counter '\Memory\Committed Bytes','\Memory\Commit Limit').CounterSamples; [int](((\$c[1].CookedValue-\$c[0].CookedValue)/1GB))" 2>/dev/null | tr -d '')
  [ -z "$HEAD_GB" ] && HEAD_GB=0
  if [ $((ACTIVE + WAITING)) -lt "$N" ] && [ "$HEAD_GB" -ge 9 ]; then
    LINE=$(grep -m1 -E '^[A-Z0-9-]+ [0-9]+$' "$LIST")
    if [ -n "$LINE" ]; then
      PKT=${LINE%% *}; TMO=${LINE##* }
      sed -i "0,/^$PKT $TMO\$/s//started $(date +%H:%M): $PKT $TMO/" "$LIST"
      touch ".devshots/fleet/queues/ds-pool.waiting.$PKT"
      ( first=1
        while true; do
          node scripts/fleet/run.mjs "$PKT" deepseek --timeout-min="$TMO" > /dev/null 2>&1 &
          rp=$!
          if [ $first -eq 1 ]; then sleep 20; rm -f ".devshots/fleet/queues/ds-pool.waiting.$PKT"; first=0; fi
          wait $rp; c=$?
          [ $c -ne 4 ] && break
          touch ".devshots/fleet/queues/ds-pool.waiting.$PKT"; sleep 150; rm -f ".devshots/fleet/queues/ds-pool.waiting.$PKT"
        done
        echo "$PKT deepseek exit $c $(date +%H:%M)" >> .devshots/fleet/redline-exits.log ) &
      sleep 45
      continue
    fi
  fi
  sleep 60
done
