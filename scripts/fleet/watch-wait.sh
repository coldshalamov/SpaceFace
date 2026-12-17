#!/usr/bin/env bash
# Prints the watcher's new lines, then exits: one notification per batch of events.
cd "$(dirname "$0")/../.." || exit 1
L=.devshots/fleet/watch.log; O=.devshots/fleet/watch.offset
touch "$L"; off=$(cat "$O" 2>/dev/null || stat -c %s "$L")
while [ "$(stat -c %s "$L")" -le "$off" ]; do sleep 20; done
sleep 10; size=$(stat -c %s "$L"); tail -c +$((off+1)) "$L"; echo "$size" > "$O"
