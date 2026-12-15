# Starts queued packets in order, keeping at most $(cat director-max.txt) top-level FND builders running at once (subagents excluded).
# Add work by appending lines to .devshots/fleet/director-queue.add (never edit the queue file while this runs: the loop
# rewrites it, and a concurrent append can be lost). Line: <packet-id> <backend> <timeout-min> [extra args].
cd "$(dirname "$0")/../.."
Q=.devshots/fleet/director-queue.txt
A=.devshots/fleet/director-queue.add
active_fnd() { n=0; for d in .devshots/fleet/runs/FND-*.20*; do case "$d" in *-sub-*) continue;; esac; [ -d "$d" ] && [ ! -f "$d/EXIT.json" ] && n=$((n+1)); done; echo $n; }
take_adds() { if [ -s "$A" ]; then mv "$A" "$A.taking" && cat "$A.taking" >> "$Q" && rm -f "$A.taking"; fi; }
drop_head() { awk -v id="$1" 'f||$1!=id{print;next}{f=1}' "$Q" > "$Q.tmp" && mv "$Q.tmp" "$Q"; }
while true; do
  take_adds
  line=$(head -n 1 "$Q" 2>/dev/null)
  if [ -z "$line" ]; then sleep 60; continue; fi
  set -- $line
  max=$(cat .devshots/fleet/director-max.txt 2>/dev/null || echo 3)
  case "$1" in FND-*) if [ "$(active_fnd)" -ge "$max" ]; then sleep 60; continue; fi;; esac
  live=0; for d in .devshots/fleet/runs/"$1".*/; do [ -d "$d" ] && [ ! -f "$d/EXIT.json" ] && live=1; done
  if [ "$live" = 1 ]; then
    echo "$(date +%H:%M:%S) skipped $1 (already running)"; take_adds; drop_head "$1"; continue
  fi
  out=".devshots/fleet/launch-$1-q.log"
  nohup node scripts/fleet/run.mjs "$1" "$2" --timeout-min="$3" "${@:4}" > "$out" 2>&1 &
  sleep 20
  if grep -q "deferred" "$out"; then sleep 60; continue; fi
  take_adds
  if grep -q "refused" "$out"; then echo "$(date +%H:%M:%S) REFUSED $1: $(grep -m1 refused "$out" | cut -c1-160)"; drop_head "$1"; continue; fi
  echo "$(date +%H:%M:%S) started $1 on $2 $4"; drop_head "$1"; sleep 120
done
