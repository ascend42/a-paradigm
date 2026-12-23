---
id: N-para-501-habits-practice
title: Habits & Practice
type: note
author: paradigm
created: '2026-04-22'
updated: '2026-04-22'
tags:
  - course
  - para-501
  - six-categories-discovery
  - four-triggers-preflight
  - three-severity-levels
symbols: []
difficulty: beginner
estimatedMinutes: 6
prerequisites: []
category: paradigm-core
origin: imported
source: courses/para-501.json
---

## Instinct vs Habit

When you first learn to drive, you consciously think about every action — check mirrors, signal, check blind spot, change lanes. After thousands of miles, these become habits: automatic behaviors you execute without conscious effort. The Habits system brings this concept to AI-assisted development.

Without habits, an agent must be told every time: "check ripple before modifying," "validate flows after changing gates," "record lore for significant sessions." With habits, these checks become automatic behavioral triggers — the system evaluates them at defined points and reports compliance. Over time, agents internalize the patterns, and the habit checks become confirmation rather than correction.

## Habit Definitions

Each habit is a structured rule with six fields:

```yaml
id: ripple-before-modify
name: Check Ripple Before Modifying
description: Always call paradigm_ripple before modifying any symbol
category: discovery
trigger: preflight
severity: advisory
check:
  type: tool-called
  params:
    tools: [paradigm_ripple]
enabled: true
```

**Categories** classify what kind of discipline the habit enforces. There are six:
- `discovery` — Exploring before acting (ripple, navigate, search)
- `verification` — Validating after implementing (postflight, reindex)
- `testing` — Ensuring test coverage for new code
- `documentation` — Keeping .purpose files and lore entries current
- `collaboration` — Checking team wisdom and expert knowledge
- `security` — Validating gates and portal.yaml compliance

**Triggers** define when the habit is evaluated. There are four:
- `preflight` — Before starting implementation
- `postflight` — After completing implementation
- `on-commit` — Before committing changes
- `on-stop` — Before the session ends (stop hook)

**Severity** determines what happens when a habit is violated:
- `advisory` — Log a note, don't block anything
- `warn` — Show a warning to the agent/user
- `block` — Prevent session completion until resolved (enforced by stop hook)

## Check Types

Habits verify compliance through twelve check types:

| Check Type | What It Verifies |
|---|---|
| `tool-called` | Specified MCP tools were invoked during the session |
| `file-exists` | Files matching glob patterns exist (e.g., test files) |
| `file-modified` | Files matching patterns were modified during session |
| `lore-recorded` | A lore entry was created (for 3+ file sessions) |
| `symbols-registered` | New code is registered in .purpose files |
| `gates-declared` | Routes have corresponding gates in portal.yaml |
| `tests-exist` | Test files exist for modified components |
| `git-clean` | Git working tree is clean — all changes committed |
| `commit-message-format` | Commit messages match regex patterns (default: conventional commit prefix + Symbols: trailer) |
| `flow-coverage` | Changes spanning 3+ components have a documented $flow |
| `context-checked` | Session context/recovery tools (paradigm_session (op `health`), paradigm_session (op `recover`)) were called |
| `aspect-anchored` | Touched aspects (~) have valid code anchors verified via paradigm_aspect (op `check`) |

## The Seed Habits

Paradigm 9.0 ships two built-in habits, from one list (`packages/paradigm-mcp/src/utils/seed-habits.json`):

1. **record-lore-for-significant** (on-stop/warn/documentation): lore recorded in this session when 3 or more source files changed. A private lore entry counts.
2. **gates-for-routes** (postflight/warn/security): routes have portal.yaml gate coverage.

Releases before 9.0 shipped 14. Eleven were removed because they could not fire, tested only a file name, or checked that a tool was called and not what it found: the four "call a tool first" habits (explore-before-implement, ripple-before-modify, check-fragility, wisdom-before-implement), verify-before-done, postflight-compliance, test-new-components, purpose-coverage, commit-message-symbols, flow-coverage-for-multi-component, context-session-awareness and aspect-anchors-valid. What they asked for now arrives differently: a file's brief is delivered when the file is read, an agent's receipt says what it did, and the map between symbols and checks reports which obligations have a tagged check.

Two rules changed with them. A habit marked `block` can now block. A habit that cannot know its answer reports `unknown`, not a pass. Habit graduation (`paradigm graduate`) was removed: a habit's tier changed no behaviour.

## Habit Loading and Overrides

Habits load from three sources, merged in order (later wins):

1. **Seed habits** — The 10 built-in habits (always present)
2. **Global habits** — `~/.paradigm/habits.yaml` (optional, applies to all projects)
3. **Project habits** — `.paradigm/habits.yaml` (optional, project-specific)

Overrides let you adjust severity or disable habits without redefining them:

```yaml
# .paradigm/habits.yaml
overrides:
  ripple-before-modify:
    severity: block    # Upgrade from advisory to blocking
  test-new-components:
    enabled: false     # Disable for this project
custom:
  - id: check-migrations
    name: Verify DB Migrations
    category: verification
    trigger: on-commit
    severity: warn
    check:
      type: file-exists
      params:
        patterns: ["migrations/*.sql"]
```

## Practice Profiles

Every habit evaluation is recorded as a practice event with a result: `followed`, `skipped`, or `partial`. These events accumulate into practice profiles that show compliance rates over time.

`paradigm_habits` (op `status`) returns a practice profile with: overall compliance rate, strongest and weakest categories, per-category breakdowns, trend analysis (improving/declining/stable), and incident correlations — habits whose skipped evaluations correlate with higher incident rates.

The incident correlation is powerful: if skipping `ripple-before-modify` correlates with a 3x higher incident rate for the modified symbols, that is concrete evidence for upgrading the habit's severity.

## MCP Tools

**`paradigm_habits` (op `check`)** — Evaluate habits for a trigger point. Pass the trigger (`preflight`, `postflight`, `on-stop`), optionally with `filesModified` and `symbolsTouched` for context. Returns evaluations with follow/skip/partial results and whether any blocking violations exist.

**`paradigm_habits` (op `status`)** — Get the practice profile for an engineer over a time period (7d, 30d, 90d, or all). Shows compliance rates, category breakdowns, trends, and incident correlations.

**`paradigm_habits` (op `practice_context`)** — Before modifying symbols, get habit-aware warnings. Pass the symbols you are about to touch, and it returns relevant habits, recent compliance rates, and suggestions based on your weak areas.

## CLI Commands

The CLI provides full habit management:

- `paradigm habits list` — List all habits with trigger, severity, and enabled status
- `paradigm habits add` — Add a custom habit with check type, patterns, and tools
- `paradigm habits edit <id>` — Edit habit fields (for seed habits: severity and enabled only)
- `paradigm habits remove <id>` — Remove a custom habit
- `paradigm habits enable/disable <id>` — Toggle a habit on or off
- `paradigm habits check --trigger <trigger>` — Evaluate compliance for a specific trigger
- `paradigm habits status` — Practice profile with compliance rates and trends
- `paradigm habits init` — Initialize a habits.yaml file for the project

## Platform Targeting

Habits support a `platforms` field to restrict evaluation to specific platforms. For example, a habit with `platforms: ['claude', 'cursor']` will only be evaluated when running in those environments. A habit with `platforms: ['cli']` will only fire during CLI-driven workflows. When `platforms` is omitted, the habit applies everywhere.
