# Offline scenarios

[Examples](../scenarios/) pair a fixed seed with tick-indexed input.
`sf lab run` exercises one scenario. `repeat`, `saveLoadCompare` and
`differentialReplay` compare runs.

The registry supplies live systems. The lab evaluates each assertion once
and decides equivalence internally. `lab-false-positive-guards` covers that boundary.

The lab measures simulation behavior. [Known gaps](KNOWN_GAPS.md) include what a player actually sees.
