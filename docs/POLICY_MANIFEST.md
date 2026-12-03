<!-- LIFETIME: STABLE -->
# Policy and document map

This page identifies document roles; it does not create extra rules. Root [`AGENTS.md`](../AGENTS.md)
is the concise operating front door. Current work and status live in the
[owner directions ledger](../design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md) and the
[first-hour plan](../design/overhaul/25_FIRST_HOUR_PLAN.md).
For the authority order and shared-checkout contract, follow those sources rather than repeating
their text here.

## Roles

| Role | Examples | How to use |
|---|---|---|
| Inherited instructions | Root and nested `AGENTS.md` | Apply to the task and paths in scope. Root summarizes navigation and shared-tree safety; nested files describe local ownership/contracts. |
| Current program or selected design | `ARCHITECTURE.md`, `design/game/`, [`design/overhaul/`](../design/overhaul/README.md) | Read the relevant section for technical contracts or product intent. |
| Work plan | [`build_map.md`](../build_map.md) (big chunks, reservoir, refusals) and its current extension the Director's cut ([`DIRECTOR-BRIEF.md`](../design/program/codex/DIRECTOR-BRIEF.md) → [`PRIORITIES.md`](../design/program/codex/PRIORITIES.md) → the marked plans), the INFERENCE board ([`design/program/INFERENCE_LANES.md`](../design/program/INFERENCE_LANES.md), plants, ideas) | Where work is planned and dispatched. The build map and its Director's-cut extension are one plan of work. |
| Executable contract | Tests, schemas, manifests, checks | Run the relevant check for the behavior or artifact being changed. These constrain behavior; they do not prescribe unrelated process. |
| Generated index | `docs/SYSTEM_REGISTRY.md`, `docs/EVENT_ROUTING.md` | Use for navigation and regenerate from the owning source; do not hand-edit as authority. |
| Current status | [Owner directions ledger](../design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md) + [first-hour plan](../design/overhaul/25_FIRST_HOUR_PLAN.md) | The ledger carries owner directions and what landed; plan 25 carries first-hour status. |
| Historical evidence | Git history (retired plans, packets, handoffs, receipts) and the local `.devshots/` evidence tree | Retrieve by commit when the active task needs historical context. They do not dispatch work or override current direction. |
| Local/generated residue | Captures, transcripts, build output, scratch and tool state | Inspect only for a named task or diagnostic need; never treat as policy or source authority. |

## Conflict handling

Follow current user direction, then the repository's technical contracts and product intent, then
the active fleet task specification, then supporting references. A historical document
does not regain authority because it contains imperative wording. Live source and relevant behavior
checks establish whether descriptive claims are currently true.

When a stale instruction would send an agent to the wrong owner or cause unnecessary work, correct
the specific navigation text. Do not copy a full rule set into multiple documents; link to the owner.

## Lifetimes

Control documents may identify themselves as stable routing, active packets, generated indexes, or
historical evidence. A stable navigation page should not copy live status. A generated index follows
its source. An archived packet records what was true for its work; it is not a current assignment.

After changing links in this tree, check that the changed Markdown links resolve.
