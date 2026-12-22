---
id: N-para-401-mcp-tools-overview
title: MCP Tools Overview
type: note
author: paradigm
created: '2026-04-22'
updated: '2026-04-22'
tags:
  - course
  - para-401
  - four-tool-categories
  - token-economics-of
  - paradigmsearch-paradigmnavigate-paradigmripple
symbols: []
difficulty: beginner
estimatedMinutes: 3
prerequisites: []
category: paradigm-core
origin: imported
source: courses/para-401.json
---

## MCP Tools Overview

Model Context Protocol (MCP) tools are the primary interface between AI agents and the Paradigm framework. Rather than reading raw files to understand project structure, agents call MCP tools that return structured, token-efficient responses. Understanding the full tool inventory and when to use each tool is fundamental to effective Paradigm orchestration.

Paradigm exposes ~30 tool modules, organized into four categories:

### Discovery Tools
These tools help agents understand the codebase without reading files directly.

- **`paradigm_search`** (~150 tokens) -- Fuzzy search across symbol names, descriptions, and tags. Supports type filtering (component, flow, gate, signal, aspect).
- **`paradigm_navigate`** (~200 tokens) -- Three intents: `find` (symbol lookup), `explore` (area browsing), `context` (task-based discovery).
- **`paradigm_ripple`** (~250-600 tokens) -- What depends on a symbol, from recorded edges and from imports, with the component's traps and checks. It says when it has no edges; it never calls a symbol safe.
- **`paradigm_related`** (~200 tokens) -- All symbols connected to a given symbol, both upstream and downstream.

### Knowledge Tools
These tools access the project's institutional memory.

- **`paradigm_wisdom` (op `context`)** -- Retrieves preferences and antipatterns for specified symbols. (For decisions affecting those symbols, call `paradigm_decision` (op `search`) — see PARA 501.)
- **`paradigm_wisdom` (op `record`)** -- Captures new preferences or antipatterns. (For architectural decisions, use `paradigm_decision` (op `record`) — see PARA 501.)
- **`paradigm_wisdom` (op `expert`)** -- Identifies human experts for symbols or areas.
- **`paradigm_decision` (op `record`)** -- Records an architectural decision with rationale, participants, and alternatives. Stored in `.paradigm/decisions/`, auto-emits a companion lore `insight` entry.
- **`paradigm_decision` (op `search`)** -- Searches the decision store by status, participant, symbol, tag, or date range.
- **`paradigm_history` (op `context`)** -- Retrieves implementation history for symbols.
- **`paradigm_history` (op `record`)** -- Logs implementation events.
- **`paradigm_history` (op `fragility`)** -- Checks stability scores.

### Validation Tools
These tools verify metadata integrity.

- **`paradigm_purpose` (op `validate`)** -- Validates `.purpose` files and optionally `portal.yaml`.
- **`paradigm_flow` (op `check`)** -- Validates flow definitions against the codebase.
- **`paradigm_aspect` (op `check`)** -- Verifies that aspects have valid code anchors.

### Management Tools
These tools modify Paradigm metadata.

- **`paradigm_purpose` (op `add_component`)**, **`paradigm_purpose` (op `add_signal`)**, **`paradigm_purpose` (op `add_flow`)**, etc. -- Add symbols to `.purpose` files.
- **`paradigm_purpose` (op `portal_add_gate`)**, **`paradigm_purpose` (op `portal_add_route`)** -- Manage `portal.yaml` gates and routes.
- **`paradigm_purpose` (op `rename`)** -- Rename symbols across all `.purpose` files.
- **`paradigm_tags`**, **`paradigm_tags` (op `suggest`)** -- Manage the tag bank.

### Token Economics

Every tool call has a token cost. The general principle is that MCP queries are 5-20x cheaper than reading files:

| Operation | Approximate Cost |
|---|---|
| `paradigm_status` | ~100 tokens |
| `paradigm_search` | ~150 tokens |
| `paradigm_navigate` | ~200 tokens |
| `paradigm_ripple` | ~250-600 tokens |
| Reading a small file | ~500 tokens |
| Reading a large file | ~2000+ tokens |

The rule of thumb: **use MCP tools for discovery and knowledge retrieval; use file reads only when you need exact source code for implementation.** An agent that reads 10 files to understand a feature (10,000+ tokens) versus one that calls `paradigm_navigate` with context intent (200 tokens) has a 50x cost difference for the same information.

### Practice Tools

These tools manage behavioral discipline and project memory.

**Habits Tools:**
- **`paradigm_habits` (op `list`)** -- List habit definitions with filters (category, trigger, severity, enabled status).
- **`paradigm_habits` (op `check`)** -- Evaluate and record practice compliance. Triggers: `preflight`, `postflight`, `on-stop`, `on-commit`.
- **`paradigm_habits` (op `status`)** -- Practice profile with compliance rates, category breakdowns, trends, and incident correlations.
- **`paradigm_habits` (op `practice_context`)** -- Proactive habit warnings before modifying symbols. Returns relevant habits and recent compliance rates.

**Lore Tools:**
- **`paradigm_lore` (op `search`)** -- Search lore entries by symbol, author, date range, tags, type, and review status.
- **`paradigm_lore` (op `record`)** -- Record new entries (agent sessions, milestones, incidents, reviews, retros, insights, human-notes). Calling with `type: 'decision'` returns a structured rejection envelope pointing at `paradigm_decision` (op `record`) (v6.0 hard-removal).
- **`paradigm_lore` (op `get`)** -- Fetch a single entry by ID with full detail.
- **`paradigm_lore` (op `update`)** -- Update an existing entry's fields (title, summary, type, symbols, tags, learnings).
- **`paradigm_lore` (op `delete`)** -- Delete an entry by ID. Requires `confirm: true` to prevent accidental deletion.
- **`paradigm_lore` (op `timeline`)** -- Timeline overview with recent entries, hot symbols, and active authors.
- **`paradigm_lore` (op `assess`)** -- Score an entry's quality and completeness (1-5 each), with optional notes; feeds the calibration and review filters.
- **`paradigm_lore` (op `calibration`)** -- Surface entries where recorded confidence diverges from observed reality.

**Knowledge Stream Tools (v5.x — Work Log, Journal, Decisions):**
- **`paradigm_journal` (op `work_log_record`)** / **`paradigm_journal` (op `work_log_search`)** -- Project-scoped, ephemeral record of "what got done" — for standups and sprint summaries. Stored in `.paradigm/work-log/{date}/`.
- **`paradigm_journal` (op `record`)** / **`paradigm_journal` (op `search`)** -- Agent-private, durable record of "what I learned." Stored in `~/.paradigm/agents/{id}/journal/`. Travels across projects.
- **`paradigm_decision` (op `record`)** / **`paradigm_decision` (op `search`)** -- Project-scoped, institutional record of "what we decided." Stored in `.paradigm/decisions/`. Each record auto-writes a companion lore `insight` entry for timeline coverage.
