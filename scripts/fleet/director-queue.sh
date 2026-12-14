# Starts queued packets in order, keeping at most $(cat director-max.txt) top-level FND builders running at once (subagents excluded).
cd "$(dirname "$0")/../.."
Q=.devshots/fleet/director-queue.txt
active_fnd() { n=0; for d in .devshots/fleet/runs/FND-*.2026-12-1*; do case "$d" in *-sub-*) continue;; esac; [ -d "$d" ] && [ ! -f "$d/EXIT.json" ] && n=$((n+1)); done; echo $n; }
while true; do
  line=$(head -n 1 "$Q" 2>/dev/null)
  if [ -z "$line" ]; then sleep 60; continue; fi
  set -- $line
  max=$(cat .devshots/fleet/director-max.txt 2>/dev/null || echo 3)
  case "$1" in FND-*) if [ "$(active_fnd)" -ge "$max" ]; then sleep 60; continue; fi;; esac
  if ls -d ".devshots/fleet/runs/$1."*/ >/dev/null 2>&1 && ! ls .devshots/fleet/runs/"$1".*/EXIT.json >/dev/null 2>&1; then
    echo "$(date +%H:%M:%S) skipped $1 (already running)"; awk -v id="$1" 'f||$1!=id{print;next}{f=1}' "$Q" > "$Q.tmp" && mv "$Q.tmp" "$Q"; continue
  fi
  out=".devshots/fleet/launch-$1-q.log"
  nohup node scripts/fleet/run.mjs "$1" "$2" --timeout-min="$3" "${@:4}" > "$out" 2>&1 &
  sleep 20
  if grep -q "deferred" "$out"; then sleep 60; continue; fi
  if grep -q "refused" "$out"; then echo "$(date +%H:%M:%S) REFUSED $1: $(grep -m1 refused "$out" | cut -c1-160)"; awk -v id="$1" 'f||$1!=id{print;next}{f=1}' "$Q" > "$Q.tmp" && mv "$Q.tmp" "$Q"; continue; fi
  echo "$(date +%H:%M:%S) started $1 on $2 $4"; awk -v id="$1" 'f||$1!=id{print;next}{f=1}' "$Q" > "$Q.tmp" && mv "$Q.tmp" "$Q"; sleep 120
done
