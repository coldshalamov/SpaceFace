# How Codex ran the Devin VM lanes - takeover handoff

This page describes the operating system Codex used for the two Devin Cloud Windows/T4
sessions, not the game work itself. Read it with
[`HANDOFF-2026-12-04.md`](HANDOFF-2026-12-04.md) and
[`../VM_LANES.md`](../VM_LANES.md).

The short version: two long-lived cloud sessions, one job per packet, a written queue in
`VM_LANES.md`, a result PR per job, and Codex reviewing and merging while the lanes keep working.
The lanes are not chat assistants. They are remote workers with a persistent disk, a GPU, the
repo, and a PR-based output contract.

---

## 1. The two sessions

| Lane | Devin session ID | Title | Job family |
|---|---|---|---|
| 1 | `devin-8facb2b4258544a58f4fc82bbc39406c` | Advance Spaceface Development | cold launch, Again, two-door controls, press/throw, Iron Maw visual proofs |
| 2 | `devin-bdbbdd3cf81647a9a1445e770c6895ac` | Deploy spaceface VM lane 2 | crowded flight, Round 12 tape, profiles, soaks, Adventure continuity, mobile, input latency, GPU recovery |

Both are **Windows Server + NVIDIA T4** sessions with a persistent disk. Processes die when the
VM sleeps; the disk survives. The repo checkout, raw captures and `.devshots` output stay on that
disk. Do not assume the lane is a fresh machine each time.

**Quota:** the org would not allow sessions 3 and 4. `devin --cloud --model free` still returned
`out_of_quota`. Keep exactly these two cloud lanes. Put extra parallel work on local subagents,
OpenCode, AGY Fleet, or the local Devin source-only pattern, not on a third cloud session.

**Model:** `swe-2-1-max`. The owner calls this the "free" model. Use the exact ID:

```powershell
devin --cloud --resume devin-8facb2b4258544a58f4fc82bbc39406c --model swe-2-1-max --print --prompt-file <packet>
```

**Status check:**

```powershell
devin --cloud list --format json
```

The useful fields are `id`, `title` and `last_activity_ago`. There is no reliable `state`; use
activity time and open PRs. A lane that has been quiet for 10-15 minutes while no PR appeared is
usually waiting for a packet.

Current status at the time of this handoff: both sessions were active within the last few
minutes. Check again before sending anything.

---

## 2. The control loop

Codex ran a simple loop, roughly every few minutes while doing its own local work:

1. **Check the PR queue.**
   `gh pr list --repo coldshalamov/SpaceFace --state open --limit 20 --json number,title,headRefOid,mergeable`
2. **Check lane activity.**
   `devin --cloud list --format json`
3. **If a result PR appeared:** review it, merge or send an exact correction, then send the lane
   its next job.
4. **If a lane is idle:** send the next job from `VM_LANES.md`.
5. **If a lane is active:** leave it alone. Do not interrupt a boot or capture with a new packet.
6. **Update the board** with merged results, new blockers and the next unclaimed jobs.

The important inversion: Codex did **not** wait for the `devin --print` process to finish. The
CLI returns an acknowledgment or a transport error within seconds; the cloud job keeps running.
Codex treated the PR as the completion signal, not the CLI exit code.

---

## 3. Why there were two lanes, and how work was split

The split was by **measurement family**, not by file ownership:

- **Lane 1** owned launch and restart: cold Foundry entry, Again, two-door controls, press/throw,
  Iron Maw visual receipts, first-round/visual proof.
- **Lane 2** owned sustained flight and continuity: Round 12 tape pairs, crowded-stage profiles,
  long soaks, Adventure model continuity, mobile, input latency, GPU recovery.

This kept each lane's GPU work coherent and stopped both lanes competing for the same route or
the same metric. When a job crossed the line, Codex moved it deliberately rather than letting both
lanes run it.

Both lanes may share the same physical GPU/VM resource. Treat the GPU as shared:

- one game boot at a time, always wrapped in
  `node scripts/fleet/game-lock.mjs run -- <command>`;
- while one lane holds the lock, the other should prepare or analyze, not boot;
- never run two native captures concurrently;
- the board explicitly says this, and the lanes were told it in every packet.

---

## 4. The packet format

Every job was a self-contained text file in
`.devshots/codex/vm-lane-keepalive/`, usually with a small `.ps1` wrapper. Codex wrote the packet,
launched it, saved the CLI output, and moved on.

### 4.1 Wrapper pattern

```powershell
Set-Location -LiteralPath 'C:/Users/93rob/Documents/GitHub/SpaceFace'
devin --cloud --resume devin-8facb2b4258544a58f4fc82bbc39406c `
  --model swe-2-1-max --print `
  --prompt-file 'C:/Users/93rob/Documents/GitHub/SpaceFace/.devshots/codex/vm-lane-keepalive/<job>.txt' `
  *> 'C:/Users/93rob/Documents/GitHub/SpaceFace/.devshots/codex/vm-lane-keepalive/<job>-cli.txt'
Set-Content -LiteralPath '.../<job>-exit.txt' -Value $LASTEXITCODE
```

It ran the wrapper hidden so the CLI did not block local work:

```powershell
Start-Process powershell.exe -ArgumentList @('-NoProfile','-File',('"' + $runner + '"')) -WindowStyle Hidden -PassThru
```

One variant used `--process-model in-process` when the daemon/transport was flaky. It is not
required, but it is a valid fallback.

### 4.2 Packet template

Use this structure. It is deliberately blunt and repetitive because the lane may be resumed days
later with no memory of the previous conversation.

```text
Continue the existing SpaceFace <Lane 1|Lane 2> Windows/T4 session.
Keep any active boot, capture or soak running; do not interrupt it.

Current published master: <sha>. <What was merged since the last packet.>
The queue is design/program/VM_LANES.md.

Next job: <one concrete job name>.

Route: <ordinary Foundry launch / ordinary Adventure Continue / Round 12 tape / mobile / ...>
Command:
<exact game-lock-wrapped command>
Settings: 1280x720, native D3D11 on the T4, <dwell / seed / cap / label>.
Compare: <baseline sha> vs <candidate sha> (or one arm).
Capture: <first picture, first accepted thrust, raw trace/report.json, frames>.
Report: source SHA, GPU/backend/driver, both arms, per-arm numbers, first bad frame,
and the decision or next owner.
Acceptance: <the exact target or the concrete evidence that answers the question>.
If blocked: record the exact stage and error, keep the raw evidence, and move to the next
independent job. Do not idle.
Publish one small report PR (or a code PR with focused tests) and then continue with the next
unclaimed job in VM_LANES.md. A result PR completes one job; it is not the endpoint.
Do not push master. Branch per job. No compatibility shims. Keep raw artifacts on VM disk.
```

### 4.3 Rules Codex put in every packet

- Use a **clean current master checkout**, not the owner's dirty shared checkout.
- Do not carry local compatibility shims. If master is missing a module, publish the real module
  first and give the lane a new SHA.
- Use the actual committed boot modules, worker service and ship-composition fixes.
- Use the existing runner and probes; do not invent a new harness unless the job is the harness.
- Keep **first picture** and **first accepted input** separate. They are different failures.
- Preserve the **raw** evidence on the VM disk and link it from the PR; do not only paste a
  summary.
- Report the **source SHA**, **backend**, **GPU/driver**, **settings** and **both arms**.
- For a code change: focused test, same-route replay, no unrelated files, branch, never master.
- For a blocker: name the exact stage, error, frame or signal. "It failed" is not a result.
- Continue to the next independent job after a blocked job.
- Keep the lane populated. One PR is not permission to stop.

### 4.4 Good packet, bad packet

A good packet names one question, one route, one command, one acceptance bar and the evidence to
keep. Example: "One ordinary 720p Again pad trace on current master; report both slurry-tank pads'
reuse verdict, attached draw, first accepted control, and any fallback; if both reuse before
playability, run the ten-restart series."

A bad packet is "improve performance", "review the renderer", "make it faster" or a four-item
wish list with no exact route. The lanes are strong at executing a bounded empirical job and weak
at choosing taste or architecture. Codex kept architecture and integration for itself.

---

## 5. How Codex wrote the queue

`design/program/VM_LANES.md` is the durable board. Codex edited it with:

- **Lane 1 next jobs:** cold launch, Again soak, two-door controls/recovery, Round 4 press,
  Iron Maw, visual proof backlog.
- **Lane 2 next jobs:** Adventure model continuity, Adventure GPU recovery, mobile title,
  crowded-flight stage profile, authority fix, long-session soak, retained resources, input
  latency, covered replies, Foundry local-light shading.

Each row names the exact command or script, the target, the prior evidence, and the next decision.
When a lane delivered, Codex updated the row with the result and left the next unclaimed row in
place. The board is the source of truth; the packet is the execution order.

Codex also kept an **outbox** of packets and CLI logs in
`.devshots/codex/vm-lane-keepalive/`. This is worth preserving:
- `<job>.txt` - the exact packet sent;
- `<job>-cli.txt` - the lane's acknowledgment, PR links and transport errors;
- `<job>-exit.txt` - the CLI exit code;
- `<job>-packet.txt` - the longer source/evidence packet for local source-only Devin tasks.

---

## 6. How Codex reviewed and merged lane PRs

### 6.1 For a report PR

Check:

1. **Source SHA** matches the SHA in the packet, and the PR says what was checked out.
2. **Backend/GPU/driver** are the native T4 path, not software WebGL, unless the job is a
   software smoke.
3. **Both arms** used the same settings, content, seed, cache and input.
4. **Raw artifacts** exist and are linked. The PR should say they remain on the VM disk.
5. **First picture vs first input** are separated.
6. **The decision** is explicit: did the change help, hurt, or is it mixed? Name the next owner.
7. **No production code** is hidden in a report-only PR.

If the evidence is coherent, merge it. A negative or mixed result is still a valid result.

### 6.2 For a code PR

Check:

1. The diff is scoped to the files the packet named.
2. A focused test reproduces the failure and passes with the fix.
3. No unrelated changes, no compatibility shims, no workflow changes unless asked.
4. `npm run check:sim` or the appropriate deterministic replay is unchanged, if the change
   touches simulation.
5. CI is green where available.
6. The PR branches from a clean current master, not from the dirty shared checkout.

Then merge with the reviewed head pinned:

```powershell
gh pr merge <n> --repo coldshalamov/SpaceFace --merge --match-head-commit <headRefOid>
```

`--match-head-commit` was used constantly. It prevents merging a branch that moved between review
and merge. After merging:

```powershell
git fetch origin master
```

### 6.3 When a PR was wrong

Codex did not open a vague new job. It sent the lane a **correction against the same PR**, with the
exact file, law, fixture and expected behavior. Example from the thread: the Round 4 press PR had to
use the current physical body center and the authored `ramSpeedWuS`, not relative closing speed or
a predicted post-pull position. That correction went back to Lane 1 on the same PR.

If a PR was superseded or had an unrelated workflow change, Codex closed it or split the unrelated
change into its own PR. It did not merge a mixed PR to keep the queue moving.

### 6.4 Current open queue

At the original handoff there were **29 open PRs, #1202-#1230**. By the latest check the queue had
grown to **34 open PRs**: the original set plus #1231-#1235 (Tap reuse decline, Again Tap evidence,
Swarm first-picture lift, first-picture validation, exact seal owner). All were reported mergeable.

The code PRs in the original set:

- #1210 (Electron temp root)
- #1214 (Foundry press clock)
- #1215 (Chromium path in Crucible probe)
- #1218 (Adventure GPU recovery probe arm)
- #1220 (saturated-nozzle input classification)
- #1228 (Iron Maw death-seam expiry)

None had been reviewed. The first job for the new lane lead is to clear that queue, merge the code
fixes that pass their focused tests, and merge the reports that carry unique evidence. Do not let
the queue grow while sending new jobs. Re-run `gh pr list` before acting; this number moves.

---

## 7. What went wrong, and the rule that came out of it

These are the operational failures Codex hit and corrected. They are the most useful part of this
handoff.

| Failure | What happened | Rule |
|---|---|---|
| Lane stopped after one PR | The first ordered queue said "submit a PR" and the lane treated that as done. The owner had to say both lanes must stay populated. | Every packet says "a result PR completes one job, not the endpoint" and names the next queue. |
| Lane ran dry | Codex waited for the CLI or forgot to check. | Check `devin --cloud list` and `gh pr list` on a timer; send the next packet the moment a PR appears. |
| Master was broken for the lane | The shared checkout had uncommitted modules; the lane's clean checkout was missing them. | Publish the real modules to master, add the boot import check to the runner, and never use compatibility shims in the lane. |
| GitHub 404s | The lane used the agent-code-packet artifact, which omits tracked game assets. | Use a shallow tracked checkout with assets; `git fetch --depth=1 origin <sha>` for pinned commits. |
| Two GPU boots collided | Both lanes wanted the T4. | One game lock, one boot at a time; the other lane prepares or analyzes. |
| `out_of_quota` on lanes 3/4 | The org only permits two cloud sessions. | Keep two; use local/OpenCode/AGY for extra work. |
| Transport error after prompt | `--print` lost the websocket while the prompt was in flight. The job often continued. | Check activity and PRs; do not resend the same packet immediately. |
| Lane went broad or designy | A vague prompt produced general advice instead of a result. | One question, one route, one command, one acceptance bar. |
| Lane's claim was optimistic | A receipt said success but the raw frame did not match. | Require raw artifacts, source SHA, both arms and the frame; verify before merging. |
| VM slept mid-run | The process disappeared, disk survived. | Rerun the same command with `--resume` and the same label; the runner continues the interrupted step. |

---

## 8. Current lane state and first actions

### 8.1 First actions

1. **Check live status.**
   `devin --cloud list --format json`
2. **Check the PR queue.**
   `gh pr list --repo coldshalamov/SpaceFace --state open --limit 30 --json number,title,headRefOid,mergeable`
3. **Clear the queue before adding work.** Review the current open PRs (#1202 onward; 34 at the
   latest check), merge the code PRs that pass, merge the reports with unique evidence, and record
   blockers in `VM_LANES.md`.
4. **If a lane is idle, send the next unclaimed board job.** Use the packet template above.
5. **If a lane is active, leave it alone.** Do not interrupt a boot or soak.
6. **After every merge, update the board and send the next job.**

### 8.2 Suggested next jobs, if the queue is clear

**Lane 1**
- Current-sector cold launch on clean master: one ordinary Foundry entry with 6 s title / 4 s
  setup dwell; trace `render-pipelines`, `exact.current-sector`, `cook.rockPools`,
  `live.foundryFlightReserve`; identify one concrete repeated wait.
- Again: one native pad trace on the current master, then the ten-restart series only if both
  slurry-tank pads reuse and draw before playability.
- Round 4 press: one ordinary natural-route attempt with the corrected machine clock; capture the
  player-credited shove + press kill chain or the exact geometric blocker.
- Visual proof backlog: ordinary 720p captures for the Director's camera/HUD/round beats.

**Lane 2**
- Mobile: one native landscape built-release launch; if New Game stalls, preserve the failure
  fields and name the `mainMenu` -> `screenManager` -> `newGame` boundary.
- Adventure GPU recovery: the narrow arm that selects a visible dormant rock, loses/restores
  WebGL, verifies the first accepted recovered draw, and promotes the same rock.
- Input: the current 200-attempt-per-cap series after the rearm fix.
- Crowded flight: one settled Foundry window with pass timers and draw census; name the limiting
  stage and one owner, then run one bounded paired comparison.
- Long soak: 60-minute Foundry run with heap, resident GPU resources and frame gaps at 5/15/30/60
  minutes.

Do not send a job that is already in an active PR. Check the queue first.

### 8.3 The unsent packet

At 06:10 Codex tried to send a local Devin source-only task about the two slurry-tank Tap pads. The
CLI rejected `--output-format`, so it never launched. The packet is at:

` .devshots/codex/vm-lane-keepalive/devin-tap-upstream-source-packet.txt `

It is a **local** source-only task, not a cloud lane job: it pastes the relevant source inline and
asks for the call/condition that causes full detached preparation before the strict proof runs.
Re-send it with:

```powershell
devin --model swe-2-1-max --permission-mode normal --print `
  --prompt-file '.devshots/codex/vm-lane-keepalive/devin-tap-upstream-source-packet.txt' `
  --export '.devshots/codex/vm-lane-keepalive/devin-tap-upstream-source-session.md'
```

Or fold the question into the next Lane 1 Again packet.

---

## 9. Exact command reference

```powershell
# See the two cloud sessions and how recently each was active
devin --cloud list --format json

# Send a job to Lane 1
devin --cloud --resume devin-8facb2b4258544a58f4fc82bbc39406c `
  --model swe-2-1-max --print --prompt-file <packet>

# Send a job to Lane 2
devin --cloud --resume devin-bdbbdd3cf81647a9a1445e770c6895ac `
  --model swe-2-1-max --print --prompt-file <packet>

# Create a new cloud session (will fail with out_of_quota beyond two)
devin --cloud --model swe-2-1-max --print --prompt-file <packet>

# Local source-only Devin task, no cloud VM
devin --model swe-2-1-max --permission-mode normal --print `
  --prompt-file <packet> --export <session.md>

# The VM runner
node scripts/run-vm-lane.mjs --lane=1 --backend=d3d11 --label=<label>
node scripts/run-vm-lane.mjs --lane=1 --job=cx-024-again-soak --backend=d3d11 --label=<label>
node scripts/run-vm-lane.mjs --lane=2 --backend=d3d11 --label=<label> --resume

# Publish a report PR from a completed run
node scripts/publish-vm-lane.mjs --label=<label> --decision="<one-line decision>" --publish

# Every game boot
node scripts/fleet/game-lock.mjs run -- <command>

# Review and merge with a pinned head
gh pr view <n> --repo coldshalamov/SpaceFace --json title,body,headRefOid,mergeable,mergeStateStatus,files
gh pr diff <n> --repo coldshalamov/SpaceFace
gh pr merge <n> --repo coldshalamov/SpaceFace --merge --match-head-commit <headRefOid>
git fetch origin master
```

---

## 10. One-paragraph handoff

Codex ran two long-lived Devin Cloud Windows/T4 sessions as remote measurement workers. Lane 1
owned launch, Again, controls, press and Iron Maw; Lane 2 owned crowded flight, soaks, Adventure
continuity, mobile and input. Each job was a one-question packet with an exact route, command,
settings, evidence and acceptance bar, sent with `devin --cloud --resume ... --model swe-2-1-max
--print --prompt-file ...`; the CLI acknowledgment is not completion. Codex watched
`devin --cloud list` and the open PRs, reviewed each result against its source SHA and raw
artifacts, merged with `--match-head-commit`, updated `VM_LANES.md`, and immediately sent the next
job. The lanes must stay populated; a result PR is one job, not the endpoint. There are only two
cloud sessions because the org quota blocks more. Current priority: clear the 29 open PRs, then
feed both lanes the next unclaimed board jobs.
