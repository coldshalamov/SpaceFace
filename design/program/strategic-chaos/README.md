# SpaceFace — Strategic Chaos

**Owner-requested foundation and implementation package · 26 October 2026, America/New_York.**
Inspected source: `2f1078e9a3ba54f21064f8163b3fca3476d49182`.

The goal is not an RTS pasted onto a space shooter. It is personally piloted physical play with readable opponents, useful command, information advantages, competing objectives and consequences that survive the explosion. See the situation, form a plan, intervene, improvise, escape or recover, then meet the changed world.

## What is implemented here

A dependency-free authoring/evidence toolchain: validated agent commissions; copy-ready briefs; a bounded adapter invoking the existing five-seed Ceres B12 proof; a fail-closed auditor that distinguishes malformed/incomplete output from a genuine miss; a diagnostic paired-strategy comparator; and an additive, dirty-file-safe build-map installer. Focused tests exercise these real tools. This package does not claim that the thirteen gameplay commissions have been implemented, that an imported report is authentic, or that a passing fixture proves the game is fun.

The PR included the actual ten-line root build-map insertion, committed at `48ba280c252177174ce73c0ed5c3c57a0e6536a1` without replacing existing rows; that insertion is kept as [`integration/BUILD_MAP.patch`](integration/BUILD_MAP.patch).

## Start here

| Document | Purpose |
|---|---|
| [Program and crosswalk](PROGRAM.md) | Thirteen commissions, dependencies and existing owners |
| [Foundations](FOUNDATIONS.md) | Executable commands, data formats and evidence limits |
| [`tasks/`](tasks/) | The thirteen commission briefs, `SC-01`…`SC-13` |
| [`integration/BUILD_MAP.patch`](integration/BUILD_MAP.patch) | The additive build-map insertion |

The operations briefs, the agent workflow, the integration rules and the evidence page that
accompanied the package are no longer in the tree; [Retired documents](../../../docs/RETIRED-DOCS.md)
lists the two retired on 2026-12-17.

```sh
node scripts/strategic-chaos.mjs validate
node scripts/strategic-chaos.mjs brief SC-01
node --test test/strategic-chaos-*.test.mjs
```

On the source-only ZIP use `validate --bundle`; its output explicitly says source-path checks were not run. A full checkout is required for `proof`:

```sh
node scripts/strategic-chaos.mjs proof
```

That command invokes the existing `runProofSixtySecondsSuite()` with its defaults. It does not inject a new system, tape, teleport or successful result. The existing B12 producer is the evidence owner. A strategic-play, ordinary-route, visual or performance claim still needs its own evidence through existing repo workflows.

## Scope discipline

`build_map.md` remains the dispatch authority. SC-01 through SC-13 are document labels, not new global queue IDs. Current status and claims stay on existing boards. Extend the existing `spaceface.simScenario.v1` lab for generic scenarios; `spaceface.scenarioContract.v1` is a separate Campaign 47-A contract and remains untouched. Extend existing tactical AI, wingmen, law, cargo, economy, memory and presentation owners; do not duplicate them.

No new dependencies, altered save schema, gameplay defaults, physics rules, renderer, deployment, paid-agent launch or automatic merge is included. Source and component checks are not a replacement for observed play. The first product milestone is one reliably interesting encounter, not a count of added systems.
