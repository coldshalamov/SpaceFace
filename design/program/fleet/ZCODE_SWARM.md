# ZCode swarm runbook — GLM-5.4 on Start Plan, many-hour autonomous runs

For launching several ZCode agents at the fh2 job list on the Start Plan
token pool (the daily 10:00 local grant), where the service regularly drops
turns for being busy and the allowance regularly runs dry. Three launch
modes, one shared failure policy (`scripts/fleet/zcode-policy.mjs`, mirrored
in the CLI keeper at `~/.zcode/bin/keeper.mjs`):

| Failure | What happens now |
|---|---|
| Service busy / rate limit / network drop ("service is busy, try again later", 429/502/503, `ECONNRESET`, `session/create timed out`, …) | Transient: back off and resume the **same session**. Fleet wrapper: up to 60 retries (linear 1–10 min waits, bounded by the 10 h run deadline). CLI keeper: backoff ladder 1/2/4/8/15 min (raise with `ZCODE_KEEPER_SOFT_MAX_ATTEMPTS`). |
| Coding-plan allowance out (`zcode` seat) | Wait for the stated reset +1 min, polling every 30 min for a banked reset card and cashing it when one lands (`run.mjs` does this automatically; the CLI needs `--cash-resets`). |
| Start Plan balance out ("Your Start Plan balance is insufficient") | Wait for the next **10:00 local** refill +1 min, then resume the same session. No retry cap — the refill is the recovery. Coding-plan reset cards do **not** restore Start Plan buckets and are never spent on the `zcode54` seat. |
| Auth / entitlement (non-Start-Plan) / unknown provider or model | Fatal: stop. Looping on these helps nobody. |

## Preflight (2 minutes, no tokens spent)

```sh
zcode models --json     # find the Start Plan provider whose model shows ENTITLED
zcode quota --provider start --json
zcode resets --json     # banked coding-plan cards (fiveHour/week expiry stamps)
```

Whichever Start Plan provider is entitled at launch time is the one to use:
`account:bigmodel-start-plan` (the default below) or
`account:zai-start-plan` (set `FLEET_ZCODE54_PROVIDER`, or pass
`--provider` to `zcode-loop.mjs`). Before the grant lands, entitlement and
the balance endpoint both read empty — that is expected, not a fault; the
`--start-at` gates below exist for exactly that window.

Pick only jobs whose `dependsOn` have landed and whose files nobody else is
writing (`node plans/first-hour/fh2-status.mjs --open`, `NOW.md`). One
writer per file still applies to a swarm.

## Mode 1 — direct CLI per job (parallel, keeper inside the turn)

One hidden `zcode -p` per job. `--keep-going` makes the keeper wait out
busy/quota failures *inside* the turn and re-prompt ("keep going") in the
same session; `--at` delays the first prompt to the refill.

```powershell
$env:ZCODE_KEEPER_SOFT_MAX_ATTEMPTS = '60'
$env:ZCODE_KEEPER_UNKNOWN_RETRY = '5m'
Start-Process zcode -WindowStyle Hidden -WorkingDirectory $PWD -ArgumentList `
  '-p','<the one-job prompt>','--provider','account:bigmodel-start-plan',`
  '-m','GLM-5.4','--effort','max','--mode','build','-C',$PWD,`
  '--at','10:00','--keep-going'
```

Notes: a bare `--at 10:00` launched after 10:00 means *tomorrow* 10:00.
Exit `2` means keep-going gave up (see the failure table); the session is
resumable with `zcode --resume <sessionId> -p "keep going" --keep-going`.
Do not add `--cash-resets` for Start Plan runs (cards don't refill it).

## Mode 2 — `zcode-loop.mjs` per job (survives process death)

```powershell
Start-Process node -WindowStyle Hidden -WorkingDirectory $PWD -ArgumentList `
  'scripts/fleet/zcode-loop.mjs','--job','<job-id>',`
  '--prompt','.devshots/fleet/zcode-runs/<job-id>/PROMPT.md',`
  '--provider','account:bigmodel-start-plan','--model','GLM-5.4','--start-at','10:00','--supervise'
```

The prompt file must tell the worker its done condition, including writing
the marker `.devshots/fleet/zcode-runs/<job-id>/DONE` (and its commit tag,
if it commits) — the loop nudges ("you stopped before the job was
finished") until that marker exists. State/logs live in
`.devshots/fleet/zcode-runs/<job-id>/` (`state.json` holds the session id —
restarting the runner resumes the same session; `run.log` is the attempt
ledger). Stop one runner by creating `STOP` in its job folder. `--supervise`
additionally restarts the runner process itself within 15 s if it is killed
or crashes (the respawn resumes the same session); DONE/STOP stop both.
(Mode 1 has no process supervisor — an unattended job that must survive its
launcher dying belongs in mode 2.)

## Mode 3 — fleet packets (`zcode54` backend)

Parallel direct launches (subject to the fleet cap in
`.devshots/fleet/max-active.txt`, default 4):

```sh
node scripts/fleet/run.mjs <PACKET-ID> zcode54
```

…or one serial seat that works a queue across refills, armed for 10:00:

```sh
# .devshots/fleet/queues/zcode54.txt — one packet id per line
node scripts/fleet/seat-queue.mjs zcode54 --start-at=10:00
```

Each run captures its own session id from its event stream, so parallel
seats never resume each other's sessions. Receipts land in
`.devshots/fleet/runs/<packet>.<backend>.<stamp>/` as usual.

## Watching a swarm

- Per job: `state.json` / `run.log` (mode 2), `run.log` tail (modes 1/3).
- Quota mid-run: `zcode quota --provider <provider> --json` shows each
  bucket's remaining units and `nextResetAt`.
- If a whole swarm stalls on the same error at once, read one log first —
  it is almost always the allowance or the service, not the jobs.
