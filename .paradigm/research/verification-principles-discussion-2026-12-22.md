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

## The shape so far (summary, 2026-12-23)

Nothing here is ruled. "Founder" marks the founder's direction; "Claude" marks a proposal the founder has not yet
taken up or set aside. Sections below hold the detail and the evidence.

**The problem**

- Checks are created from what was built, by the one who built it, so a wrong understanding passes its own tests.
  Thousands of tests can pass while the job is not done.
- Paradigm states 112 principles; 12 are held by something that works without anyone remembering, and 52 by text
  alone. Its team agents cannot run the tools their own protocols name, receive nothing per task, and are checked for
  nothing but a non-empty reply.
- The answer cannot be more tests, more text or more prompts.

**The frame (founder)**

1. Paradigm's lasting value is a set of principles for situations, and verification is one of the things it must
   shape at its core.
2. Any piece of work has an outcome that exists in one or more mediums: program behaviour, a stored record, a file
   or media, a rendered position or state, a history line, an access decision. Defining the medium and the outcome
   is the key to it all.
3. Every dimension of a thing has to be accounted for, and known when the work is planned, not only when checks are
   written.
4. Symbols and checks map to each other both ways, minimally, in one fixed form. The map should make the number of
   tests go down.
5. Each agent understands its purpose and what it must check, provided the proper agent is invoked and handed the
   proper material.
6. What an agent is handed is built per task: from what the change touches and from the kind of work being done.
7. Notebooks are the reason for the agent design: an agent holds protocols and notes for situations and for specific
   files, and they are both used and kept up to date. A note has a trigger (a file, a situation) and a context;
   these are two things.
8. Agents relay back: a blocker at once, a drawback or inefficiency for later assessment. Kept simple.
9. The aim is the most encompassing solution for the fewest tokens, and the truest goal is that agents on the lower
   and lowest model tiers still work, given the proper guard rails.

**How it could hang together (Claude)**

- *Two axes.* The mediums and dimensions say what must be checked. The source of the expected answer says whether a
  check can be believed: real use, a real record, a person's stated expectation, a check written first and hidden
  from the builder, a clean-context reviewer, and last the builder's own tests.
- *Verification and preservation are different jobs.* Most existing tests preserve. Counting them as verification is
  the sprawl.
- *The symbols give the obligations.* A component a round trip, a flow its steps, a gate an allowed and a refused
  case, a signal "observed", a way in "exercised". "The ways in" is a dimension Paradigm does not record today.
- *A principle is held by machinery or it is a wish.* Strongest first: derived by machine, checked by machine,
  delivered at the moment of action, written as text. Following a principle must leave a trace a machine can see.
- *The cycle for one piece of work:*
  1. The medium of what changed names the agent, by evidence, as Atelier's gate does for UI.
  2. A brief is built by machine: the outcome in its medium, the obligations, the ledger slice and traps, the means
     to observe, and the agent's notes whose triggers match.
  3. The agent works and returns a short receipt: each item done, not applicable or not done, with evidence; for
     each note, applied or not; any blocker; any flags for later.
  4. A hook reads the receipt on return and checks the claims that are cheap to check. A gap goes back as a gap.
  5. Flags collect with counts for later assessment. A note's applied and did-not-apply record drives its upkeep,
     including retiring it.
- *Lower tiers* are carried by the derived brief, the fixed receipt, the checked claims, and an honest way up when an
  item cannot be met or the ledger knows nothing about the code.

**Limits known now**

- The brief and the obligations are only as good as the ledger. Half the components here name no file; under 4%
  point at a test; 73 flows, 13 gates and 117 signals are recorded in the whole repository.
- A receipt is the agent's own claim. Its worth is in what a machine or the next agent can check.
- Only real use finds what nobody imagined, so first real use should be a planned early step.
- "It works on the lowest tier" and "it uses fewer tokens" are claims to measure with the handoff harness.
- In both 8.5 delivery channels, what is pushed arrives after the first write is composed.

**Open**

- Where a situation and its expected answer live, and who confirms them without adding prompts.
- How "the ways in" are recorded.
- What makes a test deletable, and who decides.
- Which of the 30 text-only agent rules are made possible, become checklist items, or are dropped.
- The checks that cannot fire or cannot be acted on (section 5a).
- Who assesses the collected flags, and when.
- Why a headless session in a scratch folder does not load that folder's `CLAUDE.md` (section 5d).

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
   session called a single Paradigm tool. (Corrected on 2026-12-23, see section 5d: those sessions very likely never
   had the generated instructions in context, so this count does not show that a present instruction was ignored.) Four ways a principle can be held, strongest first:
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

Not confirmed: whether a `.purpose` written through the MCP tool that the block message recommends fails to clear the block (read from code, not run). Whether subagents load `CLAUDE.md` was tested on 2026-12-23: see section 5d.

## 5b. The agents: what a handed checklist looks like (2026-12-22)

Status: discussing. The founder chose to start here.

**The working model is Atelier's UI gate** (`~/.atelier/hooks/ui-gate.mjs`, a user-level hook, read by Claude on
2026-12-22). Its four parts:

1. *Triggered by evidence, not by a prompt:* an agent edits a UI file, and the hook remembers it.
2. *Told once, at that moment,* how UI work is vetted here.
3. *An independent agent with a protocol that ends in a receipt:* Mika's review must contain ten named headings
   (Files, Inventory, Consistency, Placement, States, Copy, Responsiveness, Accessibility, Rendered, Verdict), each
   with a result and its evidence.
4. *Checked at the end:* Stop and SubagentStop block while UI files changed since the last review, until the review
   file exists or a one-line waiver is written. Blocks are capped at three, a review in progress only advises, and
   there are off switches.

Paradigm's own agents have none of the four: the definition is prose, nothing is handed over per task, there is no
receipt, and no SubagentStop hook.

**Claude's proposal for the shape (not ruled):**

- **The brief is built by machine from the task, not recalled by the agent.** What the change touches gives the
  ledger slices, the traps, the obligations (section 3), and the founder's corrections for that kind of work. The
  agent is handed results, so it does not need to remember to call tools. (The missing tool allowlist entries are a
  plain defect and get fixed either way.)
- **Each role has one checklist template, in one place.** Today the reviewer exists in three wordings. An item earns
  a place only if doing it leaves a trace.
- **The agent returns a receipt in a fixed form:** each item done, not applicable with a reason, or not done, with
  evidence (a file and line, a command and its result).
- **A hook checks the receipt when the agent returns:** its form, and every claim that is cheap to check (the file
  exists, the `.purpose` changed, the named command ran). A gap goes back to the coordinator as a gap. Today any
  non-empty reply is credited.
- **Independence comes from who is handed what.** The builder does not write the checks that prove its own work.
  The tester is handed the obligations and the situations, not the builder's reasoning. The reviewer is handed the
  change and the builder's receipt, and checks the receipt's claims.

Cautions: a receipt is still the agent's own claim, so its value is in the claims a machine or the next agent can
check, not in its existence; blocks must be capped and waivable in one recorded line, as Atelier's are; and of the 30
text-only rules in agent definitions, most should be made possible, turned into checklist items, or dropped, not all
kept.

**The founder's answer (2026-12-22). Status: agreed in direction, not ruled.** The checklist is built per task, from
what the change touches and from the type of work the agent is doing. Some asks would not make sense for an agent
under one fixed set of protocols, unless the protocol is very well defined, which may also be possible. The aim is
the most encompassing solution that uses the fewest tokens; and if it raises the effectiveness of all development it
is efficient in itself. The truest goal: with the proper guard rails, calling agents on the lower and lowest model
tiers would still work.

**Claude's reading: compose the checklist from two small sources, so its size follows the change.**

- *The kind of work* gives a short fixed core, a few items each. Kinds, as a starting list: change code; write
  checks; review a change; investigate or answer; design or change UI; write or revise Paradigm records. These are
  kinds of work, not personas: a builder asked to investigate gets the investigating core.
- *What the change touches* adds items through the symbols: a gate adds an allowed and a refused case; a signal adds
  "observed"; a way in adds "exercised"; a trap adds "read and respected"; a file with no ledger entry adds "no
  ledger here, search for usages". A change to documents alone adds almost nothing.
- *Evidence decides, not the label.* If an agent told to investigate edits source, the code-changing core applies
  from that edit on, as Atelier's gate goes by the file edited and not by the prompt.

On tokens: this moves principle text out of what every session loads (three instruction files, 17.7 KB when measured
on 2026-12-21, plus each agent's definition) and into a per-task brief that is only as long as the change needs. Each
item is one line with an id; the receipt is one line per item; the checking costs no model at all.

On lower tiers: the handoff tests suggest what a small model lacks is not the ability to make the change but the
judgment of what to look at first. A handed checklist removes that judgment. Three guard rails would carry it: the
derived brief, a receipt in a fixed form, and claims checked by machine. A fourth is an honest way up: when an item
cannot be met, or the change touches code the ledger knows nothing about, the task goes to a higher tier instead of
being finished anyway. Design judgment on a new or ambiguous problem stays with the larger model.

Limits: the brief is only as good as the ledger, and half the components here name no file. And "it works on the
lowest tier" is a claim to measure with the handoff harness, not to assume.

## 5c. The general frame: medium, outcome, the right agent, the right material (2026-12-23)

Status: discussing. The founder asked to go broader than kinds of coding work and understand situations in
generalities.

**The founder.** There are times to assess a tool's output, such as a program; or the receiving end of media, a file
or data; or to verify the validity of an outcome such as a UI position or state. The definition of the medium and of
the output is the key to it all. The agents in Paradigm understand their point and purpose and the aspects that need
checking, as long as the proper agent is invoked for the task and is handed the proper material to do the work or to
verify it, if that is its job. On notebooks: agents may hold specific protocols and notes for situations and for
specific files, and updating and using these is the entire reason the founder chose this design.

**Claude's reading.** Claude's six "kinds of work" were too tied to code. The general form is three questions for
any piece of work:

1. *What is the outcome, and in what medium does it exist?* Program behaviour, a stored record, a file or media, a
   rendered position or state, a history line or message, a document, an access decision.
2. *Who is equipped to judge that medium?* The agent whose purpose is that medium.
3. *What must that agent be handed?* The outcome's definition in the medium's own terms, the means to observe it
   (run it, query it, render it, open it), and its own notes for this situation and these files.

The founder's dimensions (point 1) are then the mediums one outcome shows up in. A profile edit exists as a stored
record, as what the screen shows, as a history line and as an access decision. The failures in section 1 were
outcomes checked in one medium, the code, and never observed in the mediums a person uses.

An outcome that cannot be observed cannot be verified, so the means of observing is part of the material. Today the
reviewer and security agents can read and search but cannot run anything.

**Two places it fails today, both in the founder's "as long as".**

- *The proper agent invoked.* Who is chosen rests on the coordinator's judgment. Atelier decides by evidence (a UI
  file was edited, so Mika). The same rule generalises: the medium of what changed names the agent.
- *The proper material handed.* An agent started directly gets its definition and nothing else (section 5a).

**Notebooks are the part of the founder's design that is not operating.** Entries reach an agent only through
`paradigm_orchestrate_inline`, which ran 2 times against 375 direct delegations in 30 days; they are chosen by concept
match, not by situation or file; and a directly started agent receives none. The 8.5 hook already knows, at the
moment of an edit, which agent is acting (`agent_type`) and which file it touched. That is the point at which that
agent's notes for that file and situation could be handed over, the way the ledger slice is. Updating is the other
half: a correction or a lesson from the work becomes a note keyed to its situation and files, written by a route
that leaves a trace.

This bears on a fork left open on 2026-12-21, whether a correction belongs to the persona or to the kind of work. If
agents are defined by the medium they judge, the two mostly converge: the note belongs to the agent of that medium
and is keyed to the situation and files.

**A note's trigger and its context are two things (founder, 2026-12-23). Status: discussing.** Asked whether a note
is delivered when its agent touches the file or only when its situation is in play, the founder said maybe both: a
reference trigger (a file, a situation) and a context. They sound the same and are not.

Claude's reading of the difference:

- *The trigger* is concrete and matchable by a machine: a path, a symbol, a named situation, a medium. It decides
  when the note is handed over. It may hand over too much.
- *The context* is the condition under which the note really applies, in plain words, judged by the agent once it has
  the note. It decides whether to act on it.

So delivery is two steps: the machine matches triggers and hands over the few notes that match, each led by its
context line; the agent says for each one whether it applied or did not, and why. That answer is the trace the
`appliedCount` counter never gave (it counts deliveries). It also drives upkeep: a note that keeps being handed over
and judged not to apply has a wrong trigger; a note that is never triggered is stale; a note applied and followed by
a failure gets revised.

Today an entry has `context` (prose) and `concepts` (a loose match on the task's symbols), and no explicit trigger.

**Agents relay back, and the system rectifies itself (founder, 2026-12-23). Status: discussing.** Agents should be
able to relay back whether the work was relevant and correct for them to do, and whether they ran into problems
doing it. The system should be self-rectifying in nature. An agent should also be able to assess its own core
protocols, their exceptions and its other rules, to see which of the temporal things should stay, change or be added.

Claude's reading: three more lines on the receipt, each tied to something that can be fixed.

- *Fit:* was this mine to do? Yes, partly, or no, and who should have had it. This corrects the choice of agent by
  evidence.
- *Problems:* what got in the way. Material not handed over, no means to observe the outcome, a ledger entry missing
  or wrong, a tool that failed, a checklist item that could not be met. Each names its repair: the ledger, a note's
  trigger, the brief, the agent's tools.
- *Its own rules:* keep, change or add, with the evidence from this task.

What it takes for the loop to run, from what exists today:

- The loop Paradigm already has (journal, Classroom, notebook) is not running. `paradigm doctor` reports "Learning
  liveness: FLATLINE: 0 journals / 20 completions", and the gated route has carried 4 promotion decisions and 6
  certifications in total. Team agents cannot write a journal entry at all, since their tool lists exclude every
  Paradigm tool.
- So the relay has to ride on the reply itself, read by a hook when the agent returns, and written as raw notes by
  one writer. That is the journal-to-notebook pattern with the first step made automatic.

Where Claude would draw lines:

- *An agent proposes changes to its own rules; it does not enact them alone.* A self-assessment is self-report, the
  same independence problem as a builder's own tests. A change takes effect on evidence: the same problem reported
  across several tasks, a failure attributed to the rule, or the founder's word.
- *Three layers with different gates.* What the role is for: stable, the founder's. Its protocol for a medium:
  changed by review. Its notes, exceptions and triggers (the temporal things): changed on evidence, lightly.
- *The founder's own corrections are not overridden by an agent's proposal.*
- *Rectifying includes removing.* Every earlier store in Paradigm grew by appending. Notes need the applied and
  did-not-apply record above so the loop can retire as well as add.

**The founder's correction (2026-12-23): keep the relay simple.** The point is to flag drawbacks and inefficiencies,
or direct blocker failures such as a tool not loading. What comes back is either acted on because it blocks, or it
is something to assess later because it is not crucial. Claude's evidence thresholds and three gated layers above
were more machinery than the founder asked for; they stand only as Claude's notes, not as the direction.

The simple form, as Claude now understands it:

- *A blocker* (a tool did not load, the material was missing, the outcome could not be observed) is raised at once
  to whoever started the agent, and the work does not get reported as done.
- *A drawback or inefficiency* is logged for later assessment and changes nothing by itself.
- Identical flags from separate tasks collapse into one with a count, so the later assessment sees what recurs.

An example from the 8.5 arc: nearly every builder and tester reported that the Paradigm tools were not available to
it. Claude read each report as a quirk of that run. Collected, it would have been one flag with a count of about a
dozen, and the allowlist defect in section 5a would have surfaced on the first day.

## 5d. Do subagents load the generated instructions? Tested 2026-12-23

Claude Code 2.1.356, headless, Haiku. The main session was told to start two subagents with one fixed prompt asking
each to list the instruction files whose content it had been given, using no tools. The prompt named no file.

- **Yes, in this repository.** A `general-purpose` subagent and a `paradigm:builder` subagent each listed the same
  four files: the user's global `CLAUDE.md`, the stray parent `GitHub/CLAUDE.md`, this repository's `CLAUDE.md`, and
  the project's native `MEMORY.md`. Neither used a tool. So a team agent does receive the generated instructions as
  text, on top of its definition. One run of each.
- **It also receives the stray parent file,** the one that describes a project that is not there (12,584 symbols, a
  Stop hook that blocks). The founder chose to leave that file on 2026-12-21; this is a reason to look again, since
  every agent in every repository under that folder is handed it.

**A second finding, which corrects an earlier claim.** In a scratch folder created for the test, a headless session
was given the user's global `CLAUDE.md` and not the folder's own `CLAUDE.md`. Its project agents and hooks did load.
The same question asked in this repository listed the project file. The cause was not established at the time; Claude guessed at folder trust. (Corrected the same day by the
phase 1 spikes: it is a path rule. Claude Code refuses instruction files inside a session scratchpad path and logs
that it did so. See `paradigm-9-phase1-spikes-2026-12-23.md`.)

Both handoff tests ran their task sessions in scratch folders of that kind. So those sessions very likely did not
have the project's generated instructions in context. Consequences:

- The statement "the principle was present in every session and used in none" is **not supported.** No Paradigm tool
  was called in 29 runs, but the instruction to call one was probably not there to be followed. The four-way ranking
  of how a principle is held still stands on the other evidence (the edit-time reminder nobody saw, the habits that
  cannot fire, the 52 text-only rules); this one measurement does not support it.
- In the second handoff run the larger model wrote traps after printing `CLAUDE.md` with a tool call. That fits: it
  read the file for itself.
- The first handoff report's remark that the instructions "tell every session to update `.purpose`" was an
  assumption about what those sessions had.
- Any rerun of the handoff test has to confirm, per run, which instruction files the session was given.

This is the fifth case in two days of a check reporting something it had not measured (section 4), and the second
time the measuring setup itself was the cause.

## 5e. What Paradigm 9 could be (Claude's proposal, 2026-12-23; not ruled)

The founder asked: given the shape things are in, what is the version 9 that rectifies the core system for the
future?

**In one sentence.** Paradigm 9 stops telling agents what to do and starts handing each agent what it needs and
checking what comes back: nothing counts as a principle unless something derives it, checks it, or delivers it at
the moment it matters.

**Six parts.**

1. *A ledger that is derived and checked, with agents writing only what a machine cannot.* 8.5 derived the edges.
   9 derives the rest of the map: which files a component owns, the ways in, and which checks cover which symbol,
   from the code and one tag on each check. Agents write the reasons, the situations and the traps, inside a size
   limit, as current truth.
2. *Outcomes and obligations.* A situation in plain words, with its expected result and where that expectation came
   from, lives on a flow. The symbols a change touches give its obligations, per medium. Each check names the
   obligations it discharges and says whether it verifies or only preserves. "Not run" is never "passed". A check
   that discharges nothing and guards no intricate logic can be deleted.
3. *Agents defined by the medium they judge, handed a brief and returning a receipt.* The brief is built by machine
   per task. The receipt has a fixed form. A hook checks it when the agent returns. One definition per role, tools
   that match its protocol, the agent chosen by evidence, and an honest way up to a higher tier.
4. *Notes that are triggered, judged and kept.* Each note has a trigger and a context. It is handed to its agent
   when the trigger matches, the agent records whether it applied, and that record is what revises and retires
   notes. The founder's corrections come first.
5. *A relay that collects.* A blocker is raised at once. A drawback is logged, identical ones counted, and assessed
   later.
6. *Proof as part of a release.* Each claim about effect (fewer tokens, lower tiers working, fewer tests) is
   measured with the handoff harness, with the instruction files each run was given on record.

**What 9 removes.** A major version is where breaking changes belong, so 9 is defined as much by what goes:

- principle text that nothing holds: most of the 52 text-only rules, and the ceremony lines ("call ripple first",
  "search protocols first") once delivery replaces them;
- checks that cannot fire or cannot be acted on: the two block habits that never block, the three that always read
  skipped, the gates warning that reads test fixtures;
- duplicates: three wordings of the reviewer, two habit seed lists, role prompts beside agent definitions;
- the protocol store as a separate thing (folded into the ledger and notes), the dead references, and the legacy
  tool names already scheduled to go in 9.0.

**What 9 does not do.** More tests, more always-loaded text, more prompts to the founder, new personas, or gates
that wait on a person.

**What is not solved yet and would decide whether 9 works.**

- Delivery before the write. In 8.5 the push arrives after the first write is composed.
- The ledger is thin: half the components name no file. Derivation has to carry most of the map, or the briefs are
  empty.
- A receipt is self-report. Its worth is in the claims that can be checked.
- Every hook costs time on every action, most on slow machines.
- Whether lower tiers really hold up is unmeasured.

**A path, so 9 is not one leap.**

- *8.6:* deliver before the write; give agents the tools their protocols name; check a receipt on return; fix or
  delete the checks that cannot fire. Small, and each is measurable.
- *8.7:* situations and obligations, the tag on a check and the two-way map, derived ways in; notes with triggers,
  delivered by agent and file.
- *9.0:* the removals above, and the schema changes that break old files, once 8.6 and 8.7 have shown the
  replacements work.

**The founder (2026-12-23):** this matches what the founder wants 9 to be. The founder does not agree with several
versions leading up to it unless the time and the phased nature can be justified.

**Claude's answer: the phases are justified, the versions are not.**

- *Why phases.* Each later part rests on a claim an earlier part has to prove. If delivering before the write does
  not change what a session does, the machine-built brief is built on nothing. A phase ends in a measurement and a
  point where the founder can stop or redirect. That is how 8.5 was built: nine slices on one branch, one release.
- *Why not versions.* A release in between is only worth it for something other projects need now, or to get real
  use on a part before more is built on it. The founder is the main user and can run sessions from the branch's
  build, which gives that real use without a release. Agents build fast enough that calendar time is not the
  reason either: 8.5, with two rounds of testing, three reviews and a Windows fix, took two days.
- *So: one version, 9.0, built in gated phases on one branch.* Claude's earlier 8.6 and 8.7 are withdrawn as
  releases and kept as phases.

Phases, each ending in a measurement:

1. *Ground.* The plain defects (agent tool lists, checks that cannot fire, the fixture-gates warning), and a harness
   that records which instructions each run was given.
2. *Delivery.* The slice and the brief arrive before the write. Measured: does it change the first write?
3. *The map.* Situations, obligations, the tag on a check, the ways in, the two-way map. Measured on this
   repository: how many of its tests discharge an obligation.
4. *Agents and notes.* Brief, receipt, the check on return; notes with triggers and a record of use. Measured: lower
   tiers with and without.
5. *Removal.* The text, checks and duplicates that the earlier phases replaced; migration for existing projects.
6. *Proof and release.* The handoff test on lower tiers, a clean install, Windows.

Time: Claude's estimate is five to eight working days of sessions like the 8.5 ones, with wide uncertainty. Phase 3
is the least understood and the likeliest to grow.

**The founder (2026-12-23):** publishing does not matter until it is all done. So there is no patch release in
between either: one branch, gated phases, one release, 9.0. The phase 1 defects are fixed on that branch and reach
the founder's own sessions through the branch's build, not through npm.

**Ruled (2026-12-23), decision TD-2026-12-23-666.** The founder: "let's move to a spec for 9.0 and let's begin
working with the team until this is fully ready for me to publish to npm after PR and verification and merging."
And, as scope: "we need to update proper symbols / update our own internal docs and even the readme and other
related materials through this full sweep."

So 9.0 includes, as a first-class part: this repository's own symbols brought up to what 9.0 asks of any project;
the internal docs, guides, skills, agent definitions, generated instruction templates, university content and
protocols that describe changed behaviour; and the README, package READMEs, changelog, pages and a migration guide.
The arc branch is `feat/paradigm-9`. The spec is `docs/specs/paradigm-9.md`. From here this document is the
background to that spec, not the place where the design is decided.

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
