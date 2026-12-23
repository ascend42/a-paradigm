# Dispositions for the 112 inventoried principles (Paradigm 9.0)

Companion to `principles-inventory-2026-12-22.md` (the dated inventory, left as it was). One row per inventory id. `scripts/principles-inventory.mjs` joins the two and reports rows by disposition and any row without one.

**Disposition** is one of:
- `derived`: a machine reads it from the code or the ledger; nobody has to remember it.
- `checked`: something checks it and the result reaches someone (a block, a context line, a receipt claim, a doctor row, or the host's own tool allowlist).
- `delivered`: it arrives at the moment it matters (a brief on first read or at agent launch, a block message, a note).
- `text`: kept as text. In always-loaded text only inside the 2,500-character budget; otherwise in a role's definition (at most five rule lines) or in the founder's hand-written part of `CLAUDE.md`.
- `removed`: no longer stated anywhere Paradigm generates or ships.

**State** is `in-branch` (present on `feat/paradigm-9` at the time of writing, read in the code) or `pending <slice>` (decided by the spec, done by a slice that had not landed when this was written).

A row with an empty disposition is undecided and the script fails on it.

| id | disposition | holder | state | note |
|---|---|---|---|---|
| G1 | derived | the index parses prefixed references; one line in the always-loaded text | in-branch | |
| G2 | checked | `paradigm lint`, `purpose validate` (on demand) | in-branch | the check is weaker than the rule (inventory G2); the rule text is out of the always-loaded region |
| G3 | removed | | in-branch | text gone; the never-fed `flow-coverage` habit deleted; `paradigm refactor` reports flows |
| G4 | checked | validator (on demand), the ledger line of `paradigm refactor` | in-branch | text gone from the always-loaded region |
| G5 | checked | Stop Check 1 requires the covering `.purpose`; the builder's `purpose` receipt item | in-branch | |
| G6 | removed | | in-branch | nothing can check it |
| G7 | removed | | in-branch | nothing can check it |
| G8 | removed | | in-branch | generated logger lines and `checkCodeQuality` deleted; a project that wants the rule sets it in `conventions` |
| G9 | text | one line of the always-loaded text; the trailer is read from git | in-branch | |
| G10 | removed | | in-branch | |
| G11 | delivered | the brief on first read or change carries importers and traps | in-branch | "call ripple first" is gone; `paradigm_ripple` is named as a place to look |
| G12 | derived | `http:` ways in become `^gate` obligations (obligations.ts) | pending 3.x | the derivation is in the branch. The deletion is not: read 2026-12-23, Stop Check 3 is still at `packages/paradigm/src/commands/hooks/scripts/paradigm-common.sh:499` and still cannot fire where portal.yaml exists; spec H1 #12 deletes it |
| G13 | removed | | in-branch | |
| G14 | removed | | in-branch | the generated instructions no longer say it (the line is in `legacy-generated-lines.ts`, which only recognises old text to strip it); the `protocol` skill says nothing tells an agent to search first; migrate step `v9-protocols` turns a protocol into a note with a trigger. `paradigm_protocol` stays readable until 10.0 |
| G15 | checked | Stop Check 13 credits a parsed receipt from a roster agent | in-branch | |
| G16 | checked | Stop Check 11 and the doctor row | in-branch | |
| G17 | removed | | in-branch | |
| G18 | checked | `purpose validate`; `paradigm refactor` names entries pointing at missing files | in-branch | on demand |
| G19 | text | one paragraph of the always-loaded text; traps are delivered in the brief | in-branch | |
| G20 | checked | Stop Check 7, scoped to this session's lore | in-branch | fixed in slice 5.2 |
| G21 | checked | doctor row (Check 15 measures volume) | in-branch | |
| G22 | removed | | in-branch | the Native Memory Hygiene section left the always-loaded text |
| G23 | delivered | the Stop block message prints the fix list | in-branch | |
| G24 | checked | Stop Check 14; one line of the always-loaded text | in-branch | expiry comparison fixed in slice 5.2 |
| G25 | checked | paradigm-common.sh missing-CLI block | in-branch | |
| G26 | checked | Stop Check 9 | in-branch | warn level; spec H2 moves unseen warnings to doctor rows |
| G27 | checked | Stop Check 4 and Check 10 | in-branch | |
| W1 | text | the founder's hand-written part of CLAUDE.md | in-branch | outside the generated budget; `rendered` is judged by atelier-mika where a project maps it |
| W2 | text | the founder's hand-written part of CLAUDE.md | in-branch | |
| W3 | text | the founder's hand-written part of CLAUDE.md | pending 5.10 | read 2026-12-23: the section is unchanged. Only the founder edits it; a replacement was proposed in the phase 5 leftovers report |
| W4 | delivered | permission constraints in the orchestration prompt | in-branch | kept by the 9.0 enrichment |
| W5 | text | the founder's hand-written part of CLAUDE.md | in-branch | |
| W6 | text | the founder's hand-written part of CLAUDE.md | pending 5.10 | the consequence is checked (G24). Read 2026-12-23: the section is unchanged; a replacement was proposed in the phase 5 leftovers report |
| W7 | checked | HAS_COMPLIANCE_CLAIMANT in paradigm-common.sh | in-branch | |
| AR1 | removed | | in-branch | the brief replaces orientation |
| AR2 | delivered | the start brief; `ripple` is in the architect's tools under both install names | in-branch | |
| AR3 | removed | | in-branch | |
| AR4 | delivered | `^gate` obligations in the brief | in-branch | |
| AR5 | removed | | in-branch | |
| AR6 | removed | | in-branch | |
| AR7 | checked | the host's tool allowlist, from `writes: none` in the definition | in-branch | |
| BU1 | checked | the host starts each agent in a fresh context | in-branch | |
| BU2 | removed | | in-branch | |
| BU3 | removed | | in-branch | the builder is not asked for the checks that prove its own work |
| BU4 | checked | the `purpose` receipt item, checked against the changed files | in-branch | |
| BU5 | removed | | in-branch | |
| BU6 | delivered | `^gate` obligations in the brief | in-branch | |
| BU7 | checked | a `command` receipt item is checked against the agent's transcript | in-branch | |
| BU8 | removed | | in-branch | |
| RV1 | removed | | in-branch | |
| RV2 | text | two rule lines of the reviewer definition | in-branch | spec H3 drops the two stages as rules; phase 4 kept them as two of the five rule lines |
| RV3 | text | the same two rule lines | in-branch | |
| RV4 | removed | | in-branch | |
| RV5 | delivered | obligations and their checks in the reviewer's brief | in-branch | |
| RV6 | checked | the host's tool allowlist | in-branch | |
| SE1 | removed | | in-branch | |
| SE2 | text | one rule line of the security definition | in-branch | |
| SE3 | text | one rule line of the security definition | in-branch | |
| SE4 | text | one rule line of the security definition | in-branch | |
| SE5 | removed | | in-branch | |
| SE6 | checked | the host's tool allowlist | in-branch | |
| TE1 | delivered | obligations in the tester's brief | in-branch | |
| TE2 | checked | a `command` receipt item | in-branch | |
| TE3 | derived | `^gate:allowed` and `^gate:refused` obligations | in-branch | |
| TE4 | delivered | situations in the brief | in-branch | |
| TE5 | removed | | in-branch | the receipt replaces it; `health.yaml` references deleted |
| TE6 | removed | | in-branch | |
| TE7 | checked | `writes: tests-only`, checked against the changed files | in-branch | |
| DS1 | checked | receipt ingest reads the designer's receipt | in-branch | |
| DS2 | delivered | notes with triggers; identity and transferable lines are no longer printed | in-branch | slice 5.7 |
| DS3 | removed | | in-branch | gone from the 68 bundled templates; home profiles by the migrate step |
| H1 | removed | | in-branch | |
| H2 | removed | | in-branch | |
| H3 | removed | | in-branch | |
| H4 | removed | | in-branch | |
| H5 | removed | | in-branch | |
| H6 | removed | | in-branch | |
| H7 | removed | | in-branch | |
| H8 | removed | | in-branch | |
| H9 | checked | the on-stop habit, read from this session's facts; a miss reaches the Stop advisory | in-branch | slice 5.2 |
| H10 | checked | seed habit, on demand (`paradigm_pm` postflight) | in-branch | weak: `taskAddsRoutes` comes only from the caller |
| H11 | removed | | in-branch | |
| H12 | removed | | in-branch | |
| H13 | removed | | in-branch | |
| H14 | removed | | in-branch | |
| H15 | removed | | in-branch | |
| H16 | removed | | in-branch | Stop Check 13 is the gate |
| H17 | checked | seed habit, on demand | in-branch | weak: it tests that a tool was called; a candidate for removal with the nomination review (5.6) |
| H18 | removed | | in-branch | |
| H19 | removed | | in-branch | |
| H20 | checked | project block habit; blocks on the Stop path | in-branch | |
| H21 | checked | project block habit; blocks on the Stop path | in-branch | |
| H22 | text | three disabled habit files in this repository | in-branch | loaded by nothing until the founder enables them |
| K1 | removed | | in-branch | slice 5.2 |
| K2 | delivered | the write brief (team gate) | in-branch | |
| K3 | delivered | the Bash channel of the team gate | in-branch | |
| K4 | checked | credit only on a parsed receipt | in-branch | |
| K5 | derived | the skill-used ledger | in-branch | |
| K6 | delivered | SessionStart hook-health line | in-branch | |
| K7 | removed | | in-branch | slice 5.2 |
| K8 | checked | git pre-commit learning guard | in-branch | |
| K9 | derived | git post-commit passes `Symbols:` to linked tasks | in-branch | |
| S1 | removed | | in-branch | `plugins/paradigm/skills/preflight` is deleted |
| S2 | checked | `paradigm_pm` postflight, on demand | in-branch | the skill is rewritten: no learning pass; it reads receipts and notes (step 8b) |
| S3 | delivered | the review skill becomes a launcher for the reviewer | in-branch | `plugins/paradigm/skills/review/SKILL.md` hands the diff to `paradigm:reviewer` and reads the receipt |
| S4 | checked | held by G20 | in-branch | |
| S5 | removed | | in-branch | the skill stays and no longer states the principle: it says nothing tells an agent to search protocols first, and keeps a repeatable pattern as a note with a trigger |
| S6 | removed | | in-branch | `plugins/paradigm/skills/ripple` is deleted |
| S7 | text | the handoff skill's description | in-branch | |
| S8 | checked | held by K8 | in-branch | |
| S9 | checked | `paradigm doctor`, on demand | in-branch | |
| S10 | checked | `recordProbeRun` counts only a human-confirmed run inside a class term (a drill writes no evidence); a promotion needs a recorded human ruling (`#gated-promotion`); an external entry never reaches a prompt | in-branch | slice 5.6: the 8.x automatic promotion, which certified with no person, is removed; the skill wording is the skills slice's |
