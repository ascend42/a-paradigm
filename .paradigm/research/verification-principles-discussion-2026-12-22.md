# Verification as a Paradigm principle: how checks get created, and what they prove

A discussion record between the founder and Claude, started 2026-12-22 on the branch `discuss/verification-principles`.
It continues a note handed over from a session in another of the founder's projects; that note is not in this
repository.

## Read this first

- **Mode: discussion, not building.** Nothing below is a ruling. The founder rules; rulings then go to
  `paradigm_decision`.
- **Status words:** open (raised, not discussed), discussing, agreed (the founder said it makes sense; still not a
  ruling).
- **Numbers** marked *a-paradigm* were measured in this repository on 2026-12-22 at `373e69a5d`. Re-measure before
  relying on one.
- **Related:** `docs/specs/ledger-trust-and-delivery.md` (8.5.0, what the ledger now knows) and task T-2026-12-21-005
  (8.6 items).

## 1. What started this

A project of the founder's had over 3,000 passing unit tests and hundreds of database checks. Entering its first real
record exposed, within hours:

- A feature that could not hold a value the business needed. Two tests required exactly that, so they passed with
  the flaw in place.
- A date that could not be corrected. No test covered entering a record late.
- A payment lookup that did not work for one record.
- History lines that said "updated" without saying what, and an action that wrote no history line at all. Tests
  checked the wording of lines that existed, not whether each action left a useful one.

Also found there: an end-to-end suite that was opt-in, so three changes were released without a passing run and
"skipped" was reported as if it were fine; no tests ran automatically on a pull request; browser tests never opened
three whole areas of the product; and 12 of 52 write actions had ever been used for real.

The founder's words:

- "how can we have such imperative flaws in our nigh-countless tests and not have use the cases covered"
- "we need to correct this inherent failure in the test creation / test theory in general"
- "we need to tackle this at the root which is that it's an aspect to the paradigm principles"

The founder also names test sprawl as a large problem across all agentic development, so the answer cannot be more
tests.

## 2. The founder's frame

What keeps proving true, for agents now and later, is a list of principles for situations: ways to progress through
problems, builds and work. Verification has to be one of the things Paradigm shapes at its core, beside the rest of
what it shapes for development.

Two points the founder set down (2026-12-22). Status: discussing.

1. **Dimensions, at the plan level.** A task that needs testing must capture every dimension of the thing, not one
   path. For a profile page where a person edits their data: data read and write, UI read and write, the
   interactions that set those paths off, and the protections against what should not be read or written. Paradigm
   needs an agent that handles this at the plan level, not only when tests are written: how many dimensions must be
   accounted for, how they tie to the symbols, and how the symbols get triggered.
2. **A two-way map between symbols and tests.** Needed tests should be easy to derive from the symbols, and the
   reverse, in a minimal fashion. Each test is logged against its symbol. This should be a minor piece of work for an
   agent: an MCP tool call, or one fixed form to update, whichever is most foolproof. There should be no questions
   about the map in either direction, and it should reduce the number of tests. The founder's suspicion across many
   projects: tests are overblown, many do not matter, and the minimal cases are covered poorly or inefficiently.

3. **Getting the principles used, across the agent and session cycle** (2026-12-22). Status: discussing. The founder
   has had a standing issue with the whole "agent x session" cycle, and it is about principles, theory and protocol:
   how to make the Paradigm principles as perfectly utilized as possible. They define an exact way of thinking about
   development, meant to dictate a structure for finding, mapping and logging what everything does. A human could
   never keep that up at a high calibre at today's speed of development, because it is too operationally intense;
   agents can write nearly instantly and can verify and revise the structure.

   Claude's reading: a principle written as an instruction is the weakest way to hold it, and the 8.5 arc measured
   that. The generated instructions say to call `paradigm_ripple` before each task; across 29 headless task runs no
   session called a single Paradigm tool. Four ways a principle can be held, strongest first:
   1. *Derived by machine,* so no agent has to remember (import edges).
   2. *Checked by machine,* failing loudly with something to act on (the doctor row that caught two unquoted traps).
   3. *Delivered at the moment of action* (the first-source-change push; one guidance line was enough for the
      largest model to start writing traps, though it placed them where it changed code, not where they were needed).
   4. *Written in always-loaded instructions,* which is where most of Paradigm's principles sit today.

   Proposed test for any principle (not ruled): following it must leave a trace a machine can see. If it leaves
   none, it cannot be checked, measured or delivered, and it is a wish. Each principle would carry four things: the
   one-line statement, where it is derived or checked, when it is delivered, and how its use is measured.

   Two cautions from the same arc. Writing is free for agents, so an unchecked structure rots at agent speed too:
   half the components here name no file and under 4% point at a test. And a check that cannot be acted on, or a
   hook that costs seconds, teaches people to ignore or disable it; fewer principles, each one held properly, beats
   many held by text.

4. **Principles belong to each team agent too** (2026-12-22). Status: discussing. The founder: principles are even
   more at the core for the individual Paradigm team agents, akin to how Mika and Atelier work together to verify
   both their own thinking and the system. The system has to cover the necessary pieces, directly mapped, much as a
   checklist gets handed over.

   Asked for and under way: an inventory of every principle Paradigm states (generated instructions, each agent's
   definition, habits, hooks, skills, protocols), each marked by which of the four ways holds it today, and what a
   team agent actually receives and is checked against when it is started.

The founder found the facts in section 5 alarming and asked that everything be tracked on its own branch, because
there is a lot to uncover.

## 3. Claude's position

### The root

The handed-over note says the same agent writes the feature and its tests from the same understanding, so both are
wrong together. True, and one step short: a second agent would not fix it, because Paradigm tells the tester to take
its targets from `.purpose`, which describes what was built. **The fault is the source of the expected answer, not
who writes the test.** An expectation worked out from the code can only show that the code matches itself.

### What verification is

Comparing a claim against something that does not share the claim's assumptions. Independence is the whole value: a
check is worth as much as its expected answer is independent of whoever built the thing.

"Test" hides two jobs:

- **Verification:** does this do the job? Needs an independent source.
- **Preservation:** does this still do what it did yesterday? Needs no independence, only stability.

Most tests are preservation, counted and reported as verification. A test that required the flaw was preserving it.

Sources of evidence, most independent first:

1. Real use, where the world answers.
2. A real past record replayed.
3. A person stating the expected result before the build.
4. A check written first and hidden from the builder.
5. A reviewer with clean context who is given the situation and not the code.
6. The builder's own tests.

Agent development produces almost only the last kind, in volume, because it is free. That is the sprawl, and it has
the cause the 8.5 work found for `.purpose` descriptions: writing costs nothing and nothing weighs what was written.

Paradigm already holds the principle in one place. The Classroom's rule is that time may decay a belief but never
mint evidence, and 8.5 ranks notebook entries by where they came from, not by the confidence they declare. A
builder's passing tests are self-declared confidence. Paradigm has not applied its own rule to tests.

**Proposed core principle (not ruled):** every claim of "done" names its evidence, and evidence carries its source.
"Not run" is no evidence. Paradigm's work is to make the source visible and the scarce kinds cheap to get, not to
demand more of the free kind.

**The limit:** only real use finds what nobody imagined. First real use should be a planned early step.

### How the founder's two points fit

They are a second axis, not a replacement. The dimensions say **what must be checked**. The source of the expected
answer says **whether a check can be believed**.

The dimensions are mostly Paradigm's symbol kinds already:

| Dimension | Symbol kind | What it obliges |
|---|---|---|
| Data and logic, read and write | `#` component | A round trip: what goes in comes back. |
| The paths through the work | `$` flow | Each step reached, in order. |
| Protection | `^` gate | Two cases each: allowed, and refused. |
| Effects a person sees later | `!` signal | Each one observed: the history line, the notification. |
| The ways in: UI, API, CLI, connector | none today | Each way in exercised once for the situation. |

From that:

- A change's symbols produce a short, countable list of **obligations**. A profile edit with two ways in, two gates
  and one signal is roughly seven, not seventy.
- Each test names the obligations it discharges.
- An obligation with no test is a gap.
- A test that discharges none is a candidate to delete. That is the mechanism for the count going down.

Against the failures in section 1, the dimensions would have caught three of the four kinds (the vague history
lines, the lookup, the late correction). The fourth, tests that required the flaw, only the source axis catches.

### Cautions

- **The map is only as complete as the ledger.** A flow with no gate recorded must read "none recorded", never
  "covered". It is the trap ripple fell into with "safe".
- **Derive the reverse half.** A test carries one tag naming its obligations and the index builds the map from it.
  Written in two places it will drift.
- **Keep UI checks minimal:** one per way in per situation, not one per field.
- **Confirmation must not become a gate.** Fewer prompts is the founder's standing priority; confirmations are
  batched in plain words, and an unanswered one proceeds marked as assumed.

## 4. Evidence from the 8.5 arc that the same failure happens here

- The baseline script was written before ripple's output changed. It kept running without error while reading keys
  that no longer existed, so one of its measures would have read zero without testing anything. A code review caught
  it; no test did.
- The first handoff test passed 12 of 12 while the feature under test was delivered 0 of 12 times. A count kept
  outside the pass or fail result showed it.
- A test passed only because the founder's real agents folder existed on the machine; with a clean home it would
  have failed.
- Tests ran against the founder's real home folder and raised counters on real notebook files for the whole arc. All
  of them passed.
- The university test suite passed with a quiz file that did not parse.
- Nothing had run on Windows until the pull request's CI. The first run found two product faults.
- What did work: the handoff test's held-out check, written before the run and never shown to the agent doing the
  work. It is a small working example of source 4.

## 5. What Paradigm does today (*a-paradigm*, 2026-12-22)

- **The tester takes its targets from what was built.** `plugins/paradigm/agents/tester.md:22-23`: read the
  `.purpose` file; its components, gates, signals and flows "are your test targets".
- **The builder writes its own tests.** `plugins/paradigm/agents/builder.md:41`: "Create tests alongside
  implementation".
- **The `tests-exist` habit passes if any test file was touched.** `evalTestsExist`,
  `packages/paradigm-mcp/src/utils/habits-loader.ts:723-737`, looks at file names only.
- **The forward half of the map barely exists.** 37 of 980 top-level components carry a `tests` list (3.8%). There
  is no reverse map and no record of which dimension a test covers. The two main packages hold 254 test files and
  about 3,000 tests.
- **The ledger's dimensions are thin.** 490 of 980 components name a file. The whole repository records 73 flows, 13
  gates and 117 signals.
- **There is no notion of "the ways in".** Nothing records that a flow can be reached through a UI, an API, the CLI
  or a connector.

### A correction, and what it shows

Claude told the founder that this repository "uses six gates it never declared", taken from the Stop hook's warning.
Checked: all six names (`nested-repo-gate`, `root-gate`, `lib-gate`, `generated-gate`, `admin-gate`, `loom-gate`)
appear only in test files and one red-team fixture. They are fixture text, not gates in use. The claim was wrong.

The finding underneath is real and belongs in this discussion: **Paradigm's own compliance check counts strings in
test fixtures as gates in code, and has warned about it at every session end.** A check nobody could act on trains
people and agents to ignore the line it prints on.

## 5a. The inventory of principles (2026-12-22)

Full table: `.paradigm/research/principles-inventory-2026-12-22.md`. 112 principles, by the strongest way each is held:

| How held | Count |
|---|---|
| Derived by machine | 4 |
| Prevented by the host (tool allowlists) | 4 |
| Checked, can block (once per set of violations) | 8 |
| Checked automatically, warning the model never sees | 8 |
| Checked only when someone runs a command or tool | 18 |
| Checked in name only (the check cannot give a usable result) | 7 |
| Delivered at the moment of action | 7 |
| Text only | 52 (30 of them rules in agent definitions) |
| Dead, disabled or not examined | 4 |

Findings re-checked by the main session:

- **The team agents cannot do what their own protocols say.** All five plugin agent definitions list their tools, and none lists a Paradigm MCP tool. Every "call `paradigm_ripple`", "check wisdom", "record with `paradigm_history`" step in the architect, builder, reviewer, security and tester protocols cannot run when the agent is started as `paradigm:<role>`. Every agent in the 8.5 arc reported exactly this.
- **Nothing checks an agent's work against its protocol.** There is no SubagentStop hook. The only thing recorded when a team agent returns is that its reply was not empty. No code reads the reviewer's two stages, the minimum of three findings, the tester's gate coverage, or the designer's receipt.
- **An agent started directly receives its definition file and nothing else:** no notebook entries, no checklist, no profile. Started through `paradigm_orchestrate_inline` it gets a second, differently worded role prompt on top (the tester's still mentions a `health.yaml` nothing reads).
- **Both project habits marked `block` can never block.** Blocking counts only a `skipped` result, and on the Stop path a miss of this habit type returns `partial`.
- **On the Stop path three habits always read `skipped`,** whatever the agent did, because the check is handed an empty list of tools called and `loreRecorded: false`. Nobody sees the result.
- **The `.purpose` rule, the strongest check Paradigm has, passes if any Paradigm file changed.** It does not require the `.purpose` that covers the changed code, and it does not look at content.
- **The gates warning counts strings in a test file** (section 5).

Not confirmed: whether a `.purpose` written through the MCP tool that the block message recommends fails to clear the block (read from code, not run); whether subagents load `CLAUDE.md`.

## 6. To uncover

Open. Listed so none is lost; order is the founder's to set.

1. **How bad is it here?** Of this repository's roughly 3,000 tests, how many are verification and how many are
   preservation? How many check a symbol that exists, and how many symbols have no check on any dimension? A sample
   audit would say whether the founder's suspicion holds on Paradigm itself.
2. **The ways in.** Is it a new symbol kind, a field on a flow's steps, or a property of a component? What is the
   smallest form that lets a plan count them?
3. **Where a situation lives.** On `$flows` as concrete cases, in `.purpose`, or as something new. What it must
   carry: the plain-words situation, the expected result, and where that expectation came from.
4. **Who confirms an expected answer, and how that is recorded** without adding prompts.
5. **The obligation list.** Can it be derived from the symbols a change touches, the way 8.5 derives edges from
   imports? What does it do when the ledger is thin, as it is for half the components here?
6. **The tag on a test.** One fixed form an agent cannot get wrong, read by the index to build the reverse map.
7. **What gets deleted.** The rule that lets a test go: it discharges no obligation and guards no intricate logic.
   Who decides, and how a deletion is made safe.
8. **The plan-level role.** The founder's point 1 asks for the dimensions to be known when work is planned. Is that
   the tester moved earlier, the architect, or a new step in orchestration?
9. **The agents' instructions.** The tester and builder texts in section 5 are the direct cause of tests being
   derived from what was built. What they should say instead.
10. **Honest reporting.** "Not run" and "skipped" reported as such, everywhere a result is summarised.
11. **Checks that cannot be acted on.** The compliance check in section 5; the `tests-exist` habit. What else warns
    on every run and is ignored?
12. **First real use as a step.** Rehearsal with a real past record before release: where it sits in a flow of work.
13. **The measuring tools themselves.** The baseline script and the first handoff test both reported success while
    measuring nothing. What makes a measuring tool fail loudly when its subject changes shape.

## 7. Where to resume

The founder said there are "a few key things" and has set down two. Next: whether there is a third, then the items
in section 6 in the order the founder picks. Claude suggested starting with either item 1 (measure it here) or item 2
(the ways in).
