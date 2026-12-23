# Blind re-classification of 15 sampled files

Slice 3.0 of Paradigm 9.0, 2026-12-23. Companion to `REPORT.md` and `sample.json`.

## What this is, and how weak it is

- The 15 files are sample positions 1, 5, 9, ... 57 (every 4th of the 60).
- First pass: they were classified before any of the other 45 were read, and the classes were written to a file at that point.
- Second pass: after all 60 were done, the same 15 were classified again from their test titles and headers, without opening the first-pass file.
- **This is one reader in one context.** The first answers were still in the reader's working memory, so the second pass is not blind in the way a second person would be. It measures whether the rule held steady from the first file to the last. It does not measure whether the rule is right. The reviewer's check of a subset is the stronger test.

## Result

- **14 of 15 agree** on the class (a count).
- 1 changed: position 1, `packages/paradigm-mcp/src/sync/registry.test.ts`, from (a) to (b).

| # | File (under `packages/`) | First | Second |
|---|---|---|---|
| 1 | `paradigm-mcp/src/sync/registry.test.ts` | a | **b** |
| 5 | `paradigm-mcp/src/tools/orchestration-native-subagent.test.ts` | a | a |
| 9 | `paradigm-mcp/src/utils/brain/brain-hardening.test.ts` | a | a |
| 13 | `paradigm-mcp/src/utils/lore-legacy.test.ts` | a | a |
| 17 | `paradigm-mcp/src/utils/scoped-learning.test.ts` | a | a |
| 21 | `paradigm-mcp/src/utils/work-log-loader.test.ts` | a | a |
| 25 | `paradigm/platform-ui/src/sections/sentinel/incidentCopy.test.ts` | b | b |
| 29 | `paradigm/src/commands/internal/active-remediations.test.ts` | a | a |
| 33 | `paradigm/src/core/agent-matcher.test.ts` | b | b |
| 37 | `paradigm/src/core/lore/filter.test.ts` | c | c |
| 41 | `paradigm/src/core/university/storage.test.ts` | a | a |
| 45 | `paradigm/tests/platform-brain-router.test.ts` | a | a |
| 49 | `paradigm/src/commands/compliance.test.ts` | a | a |
| 53 | `paradigm/tests/check-gnomon-published.test.ts` | a | a |
| 57 | `paradigm/tests/platform-warpline-missing.test.ts` | a | a |

## The one change, and why

- `registry.test.ts` was the first file classified, before the rule for pure in-memory tests had settled.
- First pass counted "register a provider, then get it" as a round trip.
- Second pass: 5 of its 9 cases are a pure function (`projectClaimant`), and the other 4 are a map with a stub provider. Nothing is stored or sent. The real content is a situation ("a task claimed by an agent is never assigned to a person on push"), which no symbol states yet. That is class (b).
- `sample.json` records the second answer.

## Where the rule is least steady

Three of the 15 sit on a boundary, and a second reader could fairly move them:

- **37, `lore/filter.test.ts`: (c) or (d).** 23 cases, one per filter option, over three in-memory entries. It restates the filter's branches, and it is also the only thing that would notice tags matched with AND instead of OR. Kept as (c).
- **33, `agent-matcher.test.ts`: (b) or (a).** A component symbol exists (`#agent-matcher`), so under the loose reading it is (a). It is a pure function and its own header says the orchestrator seam is untested, so it is (b) here.
- **25, `incidentCopy.test.ts`: (b) or (c).** No symbol exists for the file. The cases pin words a person reads, without rendering them.

## What the agreement does and does not support

- It supports: the rule in `REPORT.md` ("What counts as each class") was applied the same way at the start and the end, apart from the first file.
- It does not support: any claim that another reader would reach the same classes. The gap between the strict reading (45 of 60 in class a) and the loose reading (57 of 60) is the size of the room for disagreement, and it is much larger than 1 in 15.
