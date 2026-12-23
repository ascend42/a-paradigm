---
name: class
description: Convene the Classroom, the gated learning term a person runs. Agents bring proposed learnings, peers try to break them with scenarios, and a note is promoted only on your recorded ruling, with a trigger. Nothing is promoted automatically. Use when the user says "class", "hold class", "convene the classroom", "review what the agents learned", "let's do a learning term".
---

# The Classroom — gated term (teacher in the loop)

Status: draft. Spec `docs/specs/classroom.md`.

**What 9.0 changed.** Nothing promotes a journal entry by itself: there is no automatic promotion, no nominations and no debates. A learning reaches a notebook only through this gate and a ruling the human types with `paradigm classroom rule`. A promoted note is handed to an agent only if it has a **trigger** (a file glob, a symbol, a medium or a situation); without one it is found by search and never delivered. Use is read from what agents report in receipts (`note <id> applied | na`), not from counters in the note.

This is the **gated** Classroom — the *only* place a learning certifies. The model: learnings are **provisional** (see `/paradigm:study-hall` for unattended staging and `paradigm doctor` for the repeat-failure-rate). Nothing watches a note in real work and corrects it: 9.0 has no field loop. A scenario run that breaks a note, or a run that applied only that note and had a failed receipt claim, puts a proposal in `paradigm upkeep` for a person to rule on. Your job here is not to verify truth — it is to keep the gate honest: refute cheaply and sign off on real work.

Pick the arm from the argument (default: walk `re-probe` → `review` → `report`). **Step 0 runs first whenever the classroom is cold.**

**Nothing here runs on its own.** Scenario runs spend model tokens, so they happen only inside a term the human started, in this project, and the re-probe step asks first.

## Step 0 — cold start: is there a classroom here yet?
BEFORE any arm, check `paradigm_classroom` (op `syllabus_list`) (or `.paradigm/curriculum/`). If no syllabi exist, do NOT fall through to an empty review — run the **Orientation Term** (the guided cold-start that turns the machinery on experientially):
1. **Offer it as the teacher (Cid), not a wizard.** *"There's no classroom here yet — that's normal, this is a fresh project. Want a 5-minute Orientation Term? One agent, one thing, the team tries to break it, you sign off."*
2. **Pick the student from real signal** — agents on the roster that ran in recent sessions (their receipts), not an alphabetical dump. Enroll ONE.
3. **Seed the curriculum** (gate-zero exempt — hand-authored syllabi are allowed): `paradigm_classroom` (op `syllabus_record`) (the teacher proposes the SOURCES, the human approves once) + one breaking scenario via `paradigm_classroom` (op `scenario_record`, with `authored_by`) (offer a poison-pill template so the human isn't staring at a blank field — this teaches the core doctrine: refutation, not validation).
4. **Stage one candidate** — a scoped `/paradigm:study-hall <agent>` drill against the new syllabus.
5. **Run the gate (THE STAND, below) on that one candidate.** Guide toward `refine` — the most instructive first verdict (it shows the whole engine).
6. **The promise:** *"<agent> now knows '<X> except <Y>.' Certified pending. If a scenario run breaks it, a revision is proposed in `paradigm upkeep` and you rule on it; nothing rewrites the note for you."* The cold-start is cured, not hidden — the Term Board is the default from now on.

## Term start — re-probe pending certs (asks first)
A `pending` cert survives only on exercise: two human-confirmed probes from distinct scenarios clear the floor. Ageing never does.
1. Read `classroom.reprobe` in `.paradigm/config.yaml` (`paradigm_classroom` (op `status`) returns it as `reprobe`, with the `pendingCerts` list). Absent = `ask`.
2. **`off`:** skip this step and say so in one line.
3. **`ask`:** list the pending notebook certs (agent, entry id, age) and, per cert, the cross-lens scenarios you would run: at least 2 distinct scenarios whose probe `learning_ref` is the NOTEBOOK entry id, authored by someone other than the learner, run by an assessor who is not the learner (one assessor may run both). Give the total run count and a rough token estimate (about 3k tokens per run is a fair first guess; say it is an estimate). Run nothing until the human says yes; they may pick a subset.
4. For each run, show the human the result. A confirmed run is one the **person** recorded at a terminal, not one you call confirmed: ask them to run `paradigm classroom confirm-run <scenarioId> <notebook id> --result <held|broke> --term <this term's id>` (it shows the run, asks once, and works only at a terminal; you cannot run it for them). After they have, record the run: `paradigm_classroom({op:'scenario_run', scenarioId, entryId: <notebook id>, assessor, result: 'held' | 'broke', human_confirmed: true, term: <this term's id> })`. With `human_confirmed: true` and no confirmation on record, the run is stored as unconfirmed, changes no certification, and the result's `next` names the command for the person: do not retry until they have run it. An unconfirmed record also counts as a drill for that learner, so wait for the confirmation before recording. `term` is required: a confirmed run without one counts nothing (`refusedReason: no class term`). For a drill pass `human_confirmed: false` (recorded, never counted). The result says whether it `counted`, and why not (`refusedReason`) when it did not.
5. A `broke` run overturns the cert and proposes a revision in `paradigm upkeep`. It never rewrites the note: the person revises, retires or keeps it there. Bring it to `review` as a `refine` candidate.

## Arm: `roster` — who's in class
1. Surface roster recommendations from the EXISTING engine — run `paradigm shift` (dry-run / recommendations only). Never auto-apply.
2. Present bench/recruit candidates as *recommendations*; apply only with explicit human approval, and only via `paradigm shift`. Active roster only attends class.

## Arm: `study` — set an agent's curriculum
For the chosen agent:
1. Gather what to drill: the agent's notebook concepts (`paradigm_notebook` (op `search`)), relevant scenarios (`paradigm_classroom` (op `scenario_list`)), and any external sources the teacher approves.
2. Write/refresh the syllabus: `paradigm_classroom({op:'syllabus_record', agent, sources, scope, success_criteria, notebook_target, term_ttl_days, approved_by: <human> })`. The teacher approves **sources once** (a durable curriculum), not facts each term.

## Arm: `review` — THE STAND (the gate, de-anesthetized)
For each staged candidate (study-hall journals, **foraged externals**, or learnings up for re-ratification), run it as attributed turns in a FIXED ORDER — **dissent first**, because concurrence anesthetizes:

1. **The claim — one line.** The proposer states the learning and its exposure: the runs where a receipt reported it applied, if any. That is exposure, not evidence: an agent saying it applied a note does not show the note was right. No more; praise comes last, if at all.
2. **The strongest breaking scenario, FIRST** — from a **cross-lens assessor** (a *different domain* than the learner; same-family peers share blind spots), who MUST author or pull a *breaking* scenario (`paradigm_classroom` (op `scenario_record`) / `paradigm_classroom` (op `scenario_list`)) and probe the learning. **No scenario, no assessment** — an assessment with no attached scenario is rejected. `scenario_record` requires `authored_by` (who wrote it). The advocate (Jinx) piles on or stands down. Record the outcome with `paradigm_classroom({op:'scenario_run', scenarioId, entryId: <journal id>, assessor, result, human_confirmed, term })`. Stand scenarios target journal ids, so this records the outcome only and binds no cert (there is none before promotion).
3. **One causal question, with a fork.** Present ONLY the dissent + the breaking scenarios (not "N concurred" — note the suppressed concurrences). Ask one: *does this hold BECAUSE of the rule, or were the cases easy?* — and offer the fork: **rule now, or interrogate an agent first.**
4. **Interrogation (optional, on the record).** The human may `@<agent>` a direct question; the agent answers as a new attributed turn. A proposer that **concedes on the record** is the loop earning its keep — capture it.
5. **Home (human):** show the candidate's home before the verdict: `repo` (committed, shared with the team) or `user` (just the human, every project), and whether it was chosen or only inferred. Ask "Keep it in the {home}, or flip it?" The human may flip it.
6. **Verdict (human):** `refine` (primary) / `promote` / `reject`.
   - `refine` → rewrite as **"X except Y"** (the counterexample becomes an exception — the engine, not a confidence tweak). **Read it back and confirm** before promoting the refined form (provisional), with the breaking scenario linked as the exception's source.
   - `promote` → certify. The ruling is recorded by the human, not by you: ask them to run `paradigm classroom rule <agent> <journalId...>` in a terminal (add `--allow-refined` when the verdict is a refined form). It shows each entry and asks once; several ids go in one call. Only then promote the staged journal entry to the notebook with `paradigm_classroom` (op `promote`) → a `pending` classroom-certification. Without the recorded ruling the op refuses and writes nothing: do not retry, and never write the ruling row yourself. After that, only a confirmed scenario run or a person's ruling in `paradigm upkeep` changes its standing. Pass `home` when the human flipped it, or `homeConfirmed: true` when they kept the shown home; both record `home_source: explicit`.
   - `reject` → leave it staged. Nothing removes it and nothing promotes it later.
7. **Trigger (human), for `promote` and `refine`:** a promoted note needs a trigger or it is never handed over. Ask when it applies and write the trigger with the note: `file:<glob>`, `symbol:<#name>`, `medium:<name>` or `situation:<id>`. `paradigm notebook triggers --propose` suggests one from a file, symbol or technology the note already names; it writes nothing. The writer refuses a trigger that matches nothing in the repository. If the human wants it search-only, say plainly that it will not be delivered. A note that was promoted without one gets it later with `paradigm notebook trigger <agent> <id> --trigger <kind:value>`; `paradigm upkeep` rules on proposals and adds no trigger to an untriggered note.
   - A candidate **no one could break** is **"untested, not strong"** — promote-as-provisional or hold for a harder scenario; never a silent pass.

### External (foraged) candidates — extra scrutiny
A candidate with `provenance.source:'external'` (from `/paradigm:forage`) takes the same stand with three changes (TD-2026-06-25-044):
- **Citation FIRST.** Pin the source panel ABOVE the claim — the exact quote, URL, tier, and the forager's "why this might be wrong for us." Judge the *source* before the claim.
- **No benefit of the doubt.** It **cannot** be "held as thin/untested" — strangers earn `refine` or `reject`, and the breaking scenario must target a real `packages/` path.
- **Trust ceiling.** It promotes to **`provisional`**, never silently `certified`. The human MAY certify a strongly-sourced dossier (tier-A or multi-source corroboration) by **explicit ruling** — and even then a later scenario run that breaks it overturns the certification and proposes a revision in `paradigm upkeep`. A conflict with a SETTLED learning requires the human's explicit consent to put it on trial.

## Arm: `report` — close the term
1. `paradigm_classroom` (op `status`) → per-agent + global **repeat-failure-rate**. Every rate names its population (repo, user, machine or legacy-prior); never add them together. (team stronger ⇔ the same learning doesn't break twice). Also visible via `paradigm doctor`.
2. Surface bench/recruit proposals (e.g. an agent with N≥2 terms and no certified delta → bench candidate) — recommendations only, routed through `paradigm shift`.
3. Record a lore report of the term (`paradigm_lore` (op `record`), type `retro`).

## Hard rules
- This is the ONLY certifier. `/paradigm:study-hall` (internal) and `/paradigm:forage` (external/wild) may STAGE but never promote.
- **The context-firewall holds even here:** a foraged `trust:'external'` candidate is adjudicated but never reaches a real session until it survives this gate. Promotion lifts it to `provisional`, not `external`.
- Never auto-apply roster changes — recommend, the human runs `paradigm shift`.
- Peer-pass-rate is a SUSPECT metric, never a success metric. The scoreboard is repeat-failure-rate (outside the loop), not how smoothly class went.
