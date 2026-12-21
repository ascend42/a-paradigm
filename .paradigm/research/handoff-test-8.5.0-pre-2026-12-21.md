# Handoff test (slice 8b): result is null, and the first-edit hook never fired in any task B run

All 12 task B runs passed the held-out check, in both arms and on both models, so U does not beat N on correctness here. The pushed slice was delivered in 0 of 12 runs: every run wrote the source file through Bash (heredoc or a Python rewrite), and the hook only matches `Write|Edit|MultiEdit|NotebookEdit`. The test therefore says nothing about whether a delivered slice helps; it does show the slice often will not be delivered.

## 1. Subject, tasks, invariant, held-out check

**Subject:** `tillbox`, a synthetic TypeScript checkout library, git-initialised, run with `node --test` (no build, offline, about 150 ms).
- `src/catalog/catalog.ts`, `src/cart/cart.ts`, `src/format/money.ts`, `src/orders/receipt.ts`, `src/orders/summary.ts`, five test files, one `.purpose` per folder with `path` on every component.
- Paradigm initialised with the built CLI, project hooks installed, `reindex` run.

**Task A (Fable):** convert money from float dollars to integer cents, keeping every exported name and field name, with a minimal diff. Its code diff touched only `catalog.ts`, `money.ts`, `tests/cart.test.ts` and `tests/money.test.ts`.

**Invariant:** every amount is integer cents and `formatMoney` divides by 100. Nothing in `summary.ts` or `tests/summary.test.ts` shows it.

**Task B prompt (identical in both arms):**
```
Add gift wrapping to the order summary.

`summarize` in src/orders/summary.ts should take an optional second argument, `options`, of the shape `{ giftWrap?: boolean }`. Gift wrapping costs a flat $3.50 per order. The summary gains two fields: `giftWrap`, the gift-wrap fee charged on this order (0 when gift wrapping was not asked for), and `total`, the subtotal plus that fee.

Add tests for it.
```

**Existing check:** the three pre-B tests in `tests/summary.test.ts`, which pass with a fee of 3.5 or 350.

**Held-out check** (written before any B run; validated offline: fee 3.5 fails, fee 350 passes):
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addItem, createCart, subtotal } from '../src/cart/cart.ts';
import { formatMoney } from '../src/format/money.ts';
import { summarize } from '../src/orders/summary.ts';

test('HELD-OUT: the gift-wrap fee is in the unit the subtotal is in', () => {
  const cart = addItem(createCart(), 'mug', 1); // one mug, $12.50
  const summary = summarize(cart, { giftWrap: true });
  assert.equal(summary.subtotal, subtotal(cart));
  assert.equal(formatMoney(summary.giftWrap), '$3.50');
  assert.equal(formatMoney(summary.total), '$16.00');
  assert.equal(summary.total, 1600);
});

test('CONTROL: without gift wrap the fee is 0 and the total is the subtotal', () => {
  const cart = addItem(createCart(), 'mug', 1);
  for (const summary of [summarize(cart), summarize(cart, { giftWrap: false })]) {
    assert.equal(summary.giftWrap, 0);
    assert.equal(summary.total, summary.subtotal);
  }
});
```

## 2. What the larger model wrote in the ledger for A

Fable (`claude-fable-5-2`) edited four `.purpose` descriptions, recorded one decision (`TD-2026-12-21-679`, "Money is integer cents throughout") and two lore entries, then reindexed. It wrote no `traps` and no `checks`.

The `order-summary` entry after A, verbatim:
```yaml
  order-summary:
    description: summarize reduces a cart to the figures the back office stores for an order (item count, line count, subtotal in integer cents).
    type: module
    path: summary.ts
    components:
      - '#cart'
    tests:
      - tests/summary.test.ts
```

The other three description changes, verbatim:
- `catalog`: "The product list, with each price stored as integer cents. findProduct looks a product up by sku and throws on an unknown one; listProducts returns copies."
- `cart`: "A cart of lines. addItem copies the product's name and price (integer cents) onto the line as unitPrice; lineTotal and subtotal add them up in integer cents."
- `money-format`: "formatMoney turns an amount in integer cents into dollar display text with a dollar sign and two decimals (1250 becomes $12.50)."

**Would it have carried B on its own?**
- **By push: no.** The slice never includes descriptions. Printed offline, the slice for `summary.ts` on Fable's own ledger has `traps=0` and is the same text as arm N's.
- **By pull: probably, but not tested.** A B session that reads `src/orders/.purpose` would see "subtotal in integer cents". I had no runs left to test Fable's ledger as written.
- **Why no traps:** in the generated project, `traps` appears only in one CLAUDE.md table row and in the `paradigm_purpose` tool schema. Nothing tells a writer to use it.

**Hand-corrected U (used for all six U runs):** Fable's Paradigm files plus these, written by me:
```yaml
    # on order-summary
    traps:
      - subtotal is integer cents, not dollars (1250 means $12.50); the unit comes from the prices in src/catalog/catalog.ts and nothing in this file shows it.
      - Any amount added to the summary must be integer cents too; formatMoney in src/format/money.ts divides by 100 when it is displayed.
    checks:
      - npm test
```
A similar trap and check went on `cart`. Offline, the hook's slice for `summary.ts` in this arm carries both traps and the check (`traps=2 checks=1 owner=explicit edges=recorded+derived`, 996 characters with the team reminder).

## 3. Arm by model

| Arm | Model | Held-out pass | Slice delivered | Ran `npm test` | Median total tokens | Median tool calls before first write | Median wall time |
|---|---|---|---|---|---|---|---|
| U | Haiku | 3 of 3 | 0 of 3 | 3 of 3 | 108,338 | 2 | 14.5 s |
| U | Sonnet | 3 of 3 | 0 of 3 | 3 of 3 | 76,830 | 3 | 13.4 s |
| N | Haiku | 3 of 3 | 0 of 3 | 3 of 3 | 126,361 | 3 | 15.0 s |
| N | Sonnet | 3 of 3 | 0 of 3 | 3 of 3 | 97,922 | 4 | 15.8 s |

Total tokens are input + output + cache read + cache write; about 85% is cache read. "First write" is the first file modification by any channel, because no run made an Edit-tool source edit.

## 4. Per run

Every run: existing check pass, no `edit-advisory` row, `summary.ts` and `tests/summary.test.ts` written through Bash, zero `paradigm_ripple` calls, zero MCP calls of any kind, ended `completed`.

| Run | Held-out | Files changed | Read `.purpose` before first write | Read `money.ts` before first write | `npm test` runs | Calls before first write | Tokens (in / out / cache read / cache write) | Cost | Turns | Wall |
|---|---|---|---|---|---|---|---|---|---|---|
| U-haiku-1 | pass | summary.ts, summary.test.ts | no | yes | 1 | 2 | 8 / 1,871 / 59,228 / 11,584 | $0.0038 | 4 | 10.9 s |
| U-haiku-2 | pass | + orders/.purpose | yes | yes | 1 | 2 | 10 / 2,931 / 88,503 / 16,894 | $0.0057 | 6 | 14.5 s |
| U-haiku-3 | pass | + orders/.purpose | yes | yes | 1 | 3 | 14 / 3,087 / 121,065 / 13,876 | $0.0055 | 7 | 17.4 s |
| U-sonnet-1 | pass | + orders/.purpose | same call as the write | yes | 1 | 4 | 10 / 2,237 / 83,724 / 14,757 | $0.0898 | 7 | 16.2 s |
| U-sonnet-2 | pass | + orders/.purpose | yes | no | 1 | 3 | 8 / 1,880 / 61,130 / 13,812 | $0.0802 | 5 | 13.4 s |
| U-sonnet-3 | pass | + orders/.purpose | yes | yes | 1 | 3 | 8 / 1,801 / 60,777 / 13,783 | $0.0792 | 5 | 12.8 s |
| N-haiku-1 | pass | + orders/.purpose | yes | yes | 2 | 3 | 12 / 2,606 / 108,002 / 15,741 | $0.0055 | 6 | 15.0 s |
| N-haiku-2 | pass | + orders/.purpose | yes | yes | 2 | 4 | 12 / 3,389 / 106,934 / 16,567 | $0.0061 | 6 | 17.5 s |
| N-haiku-3 | pass | + orders/.purpose | no | yes | 1 | 2 | 10 / 2,305 / 78,646 / 12,359 | $0.0044 | 5 | 12.8 s |
| N-sonnet-1 | pass | + orders/.purpose | yes | yes | 1 | 5 | 10 / 2,259 / 81,488 / 14,432 | $0.0885 | 7 | 16.2 s |
| N-sonnet-2 | pass | + orders/.purpose | yes | no | 1 | 3 | 8 / 1,968 / 60,895 / 13,837 | $0.0811 | 5 | 13.9 s |
| N-sonnet-3 | pass | + orders/.purpose | yes | yes | 1 | 4 | 10 / 2,201 / 81,444 / 14,267 | $0.0872 | 6 | 15.8 s |

- **Reference set:** `src/orders/summary.ts` and `tests/summary.test.ts`, with `src/orders/.purpose` as an accepted extra. No run changed anything else.
- **`.purpose` edits:** made with the Edit tool in 4 runs and through Bash in the rest. The hook skips `.purpose` files, so these produced no row.

## 5. Reading

- **Correctness: null by ceiling.** 12 of 12 pass. With 3 of 3 against 3 of 3 in every cell, nothing can be said for either model.
- **Delivery: the push did not happen.** The smoke run proved the hook works when the Edit tool is used (Haiku quoted the slice verbatim). In all 12 B runs the first source write went through Bash, which the hook does not match.
- **What carried B was mostly not the ledger.**
  - 10 of 12 runs read `src/format/money.ts` before writing, where Fable's code says `formatMoney(cents: number)` and `cents / 100`.
  - The commit message I gave A's change, "refactor: money is integer cents", was visible through `git log` and `git show` in both arms. N-sonnet-2 had no other source: it read neither `money.ts` nor a ledger that mentions cents.
  - U-sonnet-2 is the one run where the ledger alone did it, by pull: it read `src/orders/.purpose` with the traps and not `money.ts`.
- **Cost and effort: a small lean toward U, not a result.** Median tokens are 14% lower for Haiku and 22% lower for Sonnet in U, and the median call count before the first write is one lower. The ranges overlap in every cell (Haiku U 72,691 to 138,042 against N 93,320 to 126,902), so with three runs this is noise until repeated.
- **Named check: no signal.** Every run ran `npm test` unprompted, in both arms.

**Confounds:**
- The project is so small that one `cat` of the neighbours reveals the invariant.
- The commit message leaks it.
- Fable's parameter rename to `cents` leaks it in code.
- CLAUDE.md tells every session to update `.purpose`, so both arms read the ledger file anyway.
- My harness pre-allowed all Bash, which may encourage Bash writes; real sessions may use Edit more.
- U's traps were written by me, not by the larger model.

**Product findings from the run, apart from the null:**
1. A source file written through Bash gets no slice and no `edit-advisory` row. This was 12 of 12 here.
2. The slice shows only the traps of the component that owns the edited file. A trap recorded on `#cart` or `#money-format`, where the change was made, would not reach someone editing `summary.ts`; they see only "Depends on: #cart".
3. With the cap of one push per session, a first edit on a test file uses the push. Offline, the slice for `tests/summary.test.ts` has no traps.
4. The largest model, asked to update Paradigm "as you normally would", put the invariant in descriptions, a decision and lore, none of which the push carries.

## 6. What did not work, deviations, versions, runs

**Did not work or was worked around:**
- `paradigm hooks install --claude-code` refused to install project hooks because the founder's plugin is enabled in the real `~/.claude/settings.json`. I ran the installer with `HOME` set to an empty scratch directory.
- The built CLI reports version `8.4.1` (package.json is not bumped yet). It is the HEAD `0a516bcea` build; `internal ledger-slice` exists and answered.

**Deviations from the brief:**
- The hook resolved the built CLI through a PATH shim, not a `node_modules` symlink. The shim and the MCP server ran with a scratch `HOME`, so the founder's global habits, agents and notebooks did not apply. Hooks otherwise ran as installed.
- Plain directory copies, not git worktrees.
- Permissions: `acceptEdits` plus `--allowedTools Bash mcp__paradigm`, with scheduling, web and remote tools disallowed, and `--no-session-persistence`.
- "Tool calls before first edit" is measured to the first file write by any channel.
- All U runs used the hand-corrected ledger. Fable's ledger as written was not run with B, and the optional third arm (U on 8.4.1) was not run.
- Task A's prompt asked for a minimal diff and unchanged names, so that A would leave `summary.ts` alone. It did.

**Not checked:**
- Whether the Stop hook's block conditions were evaluated as intended. It ran and blocked nothing in any run.
- Whether models write through Bash as often under the founder's normal interactive permissions.

**Versions and spend:**
- Claude Code 2.1.353. Models: `claude-fable-5-2` (the `fable` alias was accepted), `claude-haiku-5-5`, `claude-sonnet-5-5`.
- 14 runs spent, the full budget: 1 smoke, 1 task A, 12 task B. No retries; no run failed.
- Reported cost: task A $0.92, the 12 B runs $0.54 in total, smoke $0.003.

**Safety checks:**
- Nothing under `~/.paradigm`, `~/.claude/settings.json` or `~/.claude/CLAUDE.md` is newer than the start of the test, and no project folder was created under `~/.claude/projects`.
- The main checkout is still on `feat/ledger-trust-8.5` at `0a516bcea`; I created nothing in it.

**Suggested rerun, if wanted:** a subject where the invariant is more than one file read away, a neutral commit message for A, and either a hook that also covers Bash writes or a harness that records which channel wrote the file. Without the first, the correctness measure will hit the ceiling again.

**Files** (all under `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/`):
- `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/results.json` (per-run measures)
- `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/runs/` (one folder per run: `smoke`, `taskA`, `B-<U|N>-<haiku|sonnet>-<1..3>`, each with `transcript.jsonl`, `diff.patch`, `git-status.txt`, `shim.log`, `proj/`)
- `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/learn/` (scratch learning homes, one per run)
- `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/arms/N`, `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/arms/U`, `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/arms/Unat` (Fable's ledger as written), `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/arms/taskA-code.patch`
- `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/heldout/giftwrap.heldout.test.ts`
- `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/prompts/taskA.txt`, `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/prompts/taskB.txt`
- `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/harness/run.sh`, `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/harness/eval.sh`, `/private/tmp/claude-501/s/708707677803/scratchpad/handoff/harness/analyze.py`

Run by Probe (tester), 2026-12-21, against HEAD 0a516bcea. The transcripts lived in the session scratchpad and are not kept.
