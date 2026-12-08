# Warpline awareness fix (T-2026-11-12-001) — Arky design + founder decisions (2026-11-12)

Founder decisions: D1 `warpline init` writes the block by default (`--no-agent-guide` opts out). D2 F4 redefined: cold = an agent
that sees only what `warpline init` ships (record in the F4 harness docs). D3 ADD `warpline orient` NOW (the block points at it).
D4 a-paradigm keeps the block (no opt-out set here). Decision record: TD-2026-11-12-* (see paradigm decisions).

Root cause: (1) nb-warpline-onboarding-mspj3wia.yaml exists only in a-paradigm's .paradigm/notebooks/{builder,architect,reviewer}
(never shipped; notebook-loader.ts:28 reads project + global stores only); (2) printInit (warpline cli.ts ~3560) prints agent
hints to the terminal only; initWarpline (fabric/init.ts ~105-147) writes nothing agents read; (3) Paradigm's generated
CLAUDE.md/AGENTS.md/cursor rules never mention Warpline; syncToIDE overwrites whole files (paradigm ide-adapters/index.ts
~307-310). Notebook text also confuses CLI `warpline status` (meaning diff) with the daemon/MCP status (nextLegalVerbs).

## Warpline side (packages/warpline) — publish 0.3.1
- NEW src/fabric/agent-guide.ts: renderAgentGuide(mode: 'native'|'git'): string (the exact text below, including markers);
  ensureAgentGuide(root, mode): writes into AGENTS.md (create if absent) and CLAUDE.md only if it exists; idempotent: replaces only
  the text between `<!-- warpline:begin -->` and `<!-- warpline:end -->`, never duplicates, never touches text outside; returns
  {agentsMd: 'created'|'updated'|'unchanged'|'skipped', claudeMd: …}.
- fabric/init.ts (~105-146): call ensureAgentGuide BEFORE genesis is sealed (like .warpignore at ~100-103) so `warpline status`
  right after init shows no change; add agentGuide to InitResult (~55-65). Mode: 'git' if .git exists else 'native'.
- cli.ts (~257-284): `--no-agent-guide` flag on init. printInit (~3538-3565) reports the agent-guide result; reword "status is the
  manual" — `warpline orient` / `warpline --help` are the manual; `status` shows what changed.
- NEW `warpline orient` (read-only, `--json`): prints mode (native/git), whether the daemon/MCP is configured and running, this
  agent's next legal verbs (reuse the next-verb logic in daemon/descriptors.ts ~300-359; if no daemon, derive from the CLI state:
  fork/propose/admit availability), human-only verbs (resolve, …) and the key limits (KNOT needs a human; "clean" ≠ no change;
  config/lockfile/assets compared byte by byte; never edit .warpline/). Must work in native and git mode, with git absent, and
  never write. Check FG-3 / frozen-surface commitments for new verbs (grep docs/specs for "frozen" CLI surface) and record the
  addition where the surface is listed. Tests: native and git fixtures, --json shape, no writes (fabric bytes unchanged).
- Version 0.3.1 (package.json + lock); CHANGELOG text is written at release — leave a short note in the PR body.

## Exact block text (identical in Warpline and Paradigm; a parity test enforces it)
Native mode:
<!-- warpline:begin -->
## Version control: Warpline
This project is versioned by Warpline, not git (there is no .git). Warpline is not in your training data; it describes itself at runtime.
- Start with `warpline orient` (where you are and what you can do next), then `warpline status` (what changed, by meaning). Add `--json` for structured output; `warpline --help` lists every command.
- Save work: `warpline fork <you>` → edit → `warpline propose --agent <you> --native -m "<why>"` → `warpline admit <you> --native`.
- If admit refuses with a KNOT, stop and ask the human. Only a human runs `warpline resolve`.
- Never edit `.warpline/` by hand. Diagnose with `warpline health`.
<!-- warpline:end -->

Git mode (same markers and heading):
## Version control: Warpline
This project uses git plus Warpline, which records the meaning of each change alongside commits. Use git as usual. Start with `warpline orient`; `warpline status` shows what changed by meaning, `warpline mirror status` shows whether the ledger is in step, `warpline health` diagnoses it. Never edit `.warpline/` by hand.

(Verify every command/flag in the native block exists in 0.3.x — fork/propose/admit/resolve flags — and adjust the text if not;
keep both packages' text identical.)

## Paradigm side (packages/paradigm, packages/paradigm-mcp)
- NEW src/core/warpline-detect.ts: detectWarpline(rootDir): {mode:'native'|'git'} | null — `.warpline/` dir or `.warpignore`
  file; mode git if `.git` exists. Honour opt-out config `integrations: { warpline: { guidance: auto|off } }` (register the key
  in core/config-schema.ts KNOWN_TOP_LEVEL_KEYS + schema). Not PATH, not package deps (byte-stable output).
- ide-adapters/types.ts (~31-73): ParadigmFiles.warpline?: {mode}. WARPLINE_BLOCK_BEGIN/END constants + the fallback text
  (identical to renderAgentGuide).
- index.ts loadParadigmFiles (~255-263): populate warpline. base.ts: generateWarplineSection(files) next to
  generateWorkspaceSection (~612), '' when unset. syncToIDE (~307): preserveWarplineBlock(existing, generated): if existing has a
  block and generated has one, keep the existing inner text; if Warpline not detected, drop the block.
- claude.ts: insert in the cacheable head between On-Demand Guidance and Directory Structure (~190-192). agents.ts (~52): after
  generateOverview. cursor.ts: new paradigm-warpline.mdc (alwaysApply: true) only when detected; syncMultiFileAdapter
  (~346-370) must DELETE a stale paradigm-warpline.mdc when not detected. copilot/windsurf: same section if they use base.ts.
- paradigm-mcp tools/index.ts paradigm_status (~1105-1129): when detected, warpline: {mode, start: 'warpline orient', synced:
  <CLAUDE.md contains the block>}.
- doctor context-audit: advisory check — .warpline exists but generated files lack the block → "run `paradigm sync`".
- .purpose for #ide-adapters, doctor, paradigm-mcp tools; docs/guides/warpline-project-setup.md fixes: lines 4-7 (agents learn
  from the AGENTS.md/CLAUDE.md block + orient/--help/MCP descriptors/refusals; notebooks exist only in a-paradigm), 9-11
  (install: `npm i -g @a-company/warpline`), 26-28 (init writes `.warpline/*`, `!.warpline/config.json`,
  `!.warpline/fabric-legacy.json`, `.warpline-judge/`), §5(A) (`warpline mirror` group, `hook install --push`), line ~150
  "No branching yet" (branch/switch/merge exist at cli.ts ~1989-2079 — state the real limit); warpline-multi-instance-demo.md
  ~232 same notebook claim.
- Notebooks (Loid's call, option a now): correct the three a-paradigm entries .paradigm/notebooks/{builder,architect,reviewer}/
  nb-warpline-onboarding-mspj3wia.yaml — CLI `status` vs daemon/MCP status; replace the repo doc path with `warpline orient` /
  `--help`. Do not build seed shipping.

## Tests
Paradigm: core/warpline-detect.test.ts (none / .warpline native / .warpline+.git git / .warpignore only / opt-out null).
commands/sync-warpline.test.ts (model on sync-always-on.test.ts): (1) fixture + .warpline → sync → CLAUDE.md and AGENTS.md
contain the begin marker and `warpline orient`, .cursor/rules/paradigm-warpline.mdc exists; (2) no Warpline → no generated file
contains "warpline" (case-insensitive), no mdc; (3) a CLAUDE.md pre-seeded with a custom block survives sync byte-identical;
(4) remove .warpline → sync → block gone, mdc deleted; (5) always-on measure stays under the default cap. Cache-aligner: two syncs
→ byte-identical heads with the block; keep claude-cache-aligner.test.ts:61 on a no-Warpline fixture. paradigm_status field only
when detected. Doctor check fires/silent.
Warpline (fabric/init.test.ts + new orient tests): native init creates AGENTS.md with the block and `status` right after init
shows no change; existing AGENTS.md + CLAUDE.md each get exactly one block, re-run doesn't duplicate, outside text untouched;
--no-agent-guide writes nothing; git mode renders git text; orient tests above.
Cross-package parity: Paradigm's fallback text === renderAgentGuide(mode) for both modes (test lives in packages/paradigm,
importing packages/warpline/src/fabric/agent-guide.ts by relative path, like other cross-package tests).
