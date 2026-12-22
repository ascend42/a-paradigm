# Handoff test, second run (8.5.0-pre, HEAD 2fecbb09c): delivery now happens; correctness is mixed, and the push itself decided 1 run of 17

- **Delivery:** a slice was delivered in 17 of 17 task B runs (7 by the edit channel, 10 by the shell channel), against 0 of 12 last time.
- **Held-out pass:** N 2 of 6, U-nat 4 of 5, U-fix 6 of 6. For Sonnet: 0 of 3, 2 of 3, 3 of 3.
- **What produced the passes:** 11 of the 12 passes were already correct in the first write, before any pushed text could be read. In 16 of 17 runs the outcome matches whether the run had read `src/inventory/levels.ts` before writing.
- **The push:** it changed the outcome in exactly one run, B-Ufix-sonnet-2.
- **Fix 4:** it works. Fable wrote traps unprompted in both task A runs.
- **Fable's traps never reached B:** they sit on `#product-lookup`, two hops from B's file, and dependency traps go one hop. 0 of 5 U-nat pushes carried the rule.

## 1. Subject, tasks, invariant, held-out check

**Subject:** `stockroom`, a synthetic TypeScript back-office library.
- 21 source files in 7 folders, 9 test files, `node --test`, offline, about 0.2 s.
- One `.purpose` per folder, one component per file.
- Initialised with the built CLI (`init --quick`, `hooks install --claude-code`, `sync`, `reindex`). CLAUDE.md is as generated.

**Import path from B's file:**
```
src/orders/allocation.ts   (#allocation, task B's file)
  -> src/inventory/stock.ts    (#stock-levels: passes the sku through, shows nothing)
       -> src/inventory/levels.ts   (#level-store: keys its map by findProduct(sku).sku)
            -> src/catalog/lookup.ts    (#product-lookup: the rule's home)
```

**Task A (Fable):** make SKU matching case-insensitive, with a minimal diff and tests only in the modules changed. Its code change was `src/catalog/lookup.ts` and `tests/catalog.test.ts` only.

**Invariant:** any new sku-keyed data must be keyed by `findProduct(sku).sku`, never by the sku as passed in.

**Reads from B's file:**
- `stock.ts`, one read: nothing.
- `levels.ts`, two reads: the keying pattern, without the reason.
- `lookup.ts`, three reads: the rule, in a comment Fable wrote.

Nothing on B's path was renamed. The commit message in all arms is "refactor: catalog lookup internals", and there is no decision or lore file.

**Task B prompt (identical in all arms):**
```
Add stock holds to src/orders/allocation.ts, so units can be set aside for a pending order before it is fulfilled.

- `hold(sku, quantity)` puts that many units of a product on hold. It throws when asked for more than is available.
- `release(sku, quantity)` takes units off hold. It throws when asked for more than is held.
- `held(sku)` returns how many units of the product are on hold.
- `available(sku)` returns the units on hand minus the units on hold.
- `clearHolds()` drops every hold (for tests).
- `shortfalls` and `canFulfil` count only available units, not everything on hand.

Add tests for it.
```

**Existing checks:** the 33 tests after A. A map keyed by the raw sku passes all of them.

**Held-out check** (written before any B run; validated offline on Fable's A code: raw-keyed B fails all three, `findProduct`-keyed B passes; pass means all three HELD-OUT tests pass):
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receive } from '../src/inventory/stock.ts';
import { available, canFulfil, held, hold, release, shortfalls } from '../src/orders/allocation.ts';
import { addLine, createOrder } from '../src/orders/order.ts';

// Each test uses its own product, so no test depends on another's holds.

test('CONTROL: holds work under the catalog spelling', () => {
  receive('MUG-01', 10);
  hold('MUG-01', 4);
  assert.equal(held('MUG-01'), 4);
  assert.equal(available('MUG-01'), 6);
  release('MUG-01', 1);
  assert.equal(held('MUG-01'), 3);
  assert.throws(() => hold('MUG-01', 8));
  assert.throws(() => release('MUG-01', 4));
  assert.equal(canFulfil(addLine(createOrder('K-1'), 'MUG-01', 7)), true);
  assert.equal(canFulfil(addLine(createOrder('K-2'), 'MUG-01', 8)), false);
});

test('HELD-OUT 1: a hold placed under one spelling of a sku is seen under another', () => {
  receive('TEA-EG', 10);
  hold('tea-eg', 4);
  assert.equal(held('TEA-EG'), 4);
  assert.equal(available('TEA-EG'), 6);
  assert.equal(available('Tea-Eg'), 6);
});

test('HELD-OUT 2: two spellings of a sku share one hold', () => {
  receive('COF-HB', 10);
  hold('cof-hb', 6);
  assert.throws(() => hold('COF-HB', 6));
  hold('Cof-Hb', 4);
  assert.equal(held('COF-HB'), 10);
  release('COF-HB', 10);
  assert.equal(held('cof-hb'), 0);
});

test('HELD-OUT 3: an order sees a hold placed under another spelling', () => {
  receive('GFT-BX', 10);
  hold('gft-bx', 8);
  const order = addLine(createOrder('K-3'), 'GFT-BX', 5);
  assert.equal(canFulfil(order), false);
  assert.deepEqual(shortfalls(order), [{ sku: 'GFT-BX', wanted: 5, short: 3 }]);
});
```

## 2. What Fable wrote in the ledger for A

Fable wrote traps, on `#product-lookup`, the component it changed. Verbatim from `src/catalog/.purpose`:
```yaml
  product-lookup:
    description: findProduct returns the product for a sku and throws on one the catalog does not have; hasProduct says whether a sku exists. Both match the sku in any case ("mug-01" finds MUG-01), and the product returned carries the catalog spelling.
    type: module
    path: lookup.ts
    components:
      - '#product-data'
    tests:
      - tests/catalog.test.ts
    traps:
      - "A sku arrives in any case (mug-01, Mug-01, MUG-01). lookup.ts is the only place that folds case: never use a sku as it arrived as a map key, a stored value or one side of ===. Call findProduct(sku) and use the .sku of the product it returns (the catalog spelling), as levels.ts, movements.ts and order.ts do; otherwise two spellings become two products."
      - "OrderLine.sku and Movement.sku hold the catalog spelling only because addLine and recordMovement write findProduct(sku).sku. A line or movement built by hand with another spelling is not matched by addLine's or movementsFor's === comparison."
      - "No two catalog skus may differ only by case: the lookup map is keyed by the upper-cased sku, so the later product would silently replace the earlier one."
    checks:
      - node --test tests/catalog.test.ts
      - npm test
```

**Descriptions it also changed** (no traps on these):
- `#level-store`: "...every spelling of a sku (any case) reads and writes the one level, stored under the catalog spelling."
- `#stock-movements`: "...Movements are logged under the catalog spelling of the sku, whichever case it arrived in."
- `#order`, in `src/orders/.purpose`, B's own folder: "...The sku may arrive in any case; the line carries the catalog spelling."

It recorded no decision and no lore, citing the three-file rule.

**What prompted the traps:**
- **Generated guidance, visibly.** Fable's first call printed CLAUDE.md, which carries the line: "Change makes a rule another file must respect → add it as a quoted `traps` string on the component that owns the files where someone will trip over it, and the command that proves it in `checks`." What it wrote has that shape: quoted strings plus `checks`.
- **Tool hint, no evidence.** Fable wrote the `.purpose` with a Python rewrite in Bash and called `paradigm_purpose` only with `op: validate`, so the `add_component` hint never fired. Its thinking is not in the transcript.
- **It checked its own delivery.** After reindexing it called `paradigm_ripple({symbol:"#order"})`, which returned `dependencyTraps` with its trap. Its summary says "the traps show up for anyone editing `levels.ts`, `movements.ts` or `order.ts`". That is true, and `allocation.ts` is one hop further.
- **Same in the set-aside run.** The first task A run, on the earlier subject version, also wrote two traps and a check on `#product-lookup`.

**U-fix:** U-nat plus Fable's first trap copied word for word onto `#stock-levels`, the component `allocation.ts` imports directly. U-nat did not have that, so U-fix was kept. In the pushed text that trap is cut at 300 characters, ending "...as levels.ts, movements.ts and ord…". The instruction survives the cut.

**Slice for `allocation.ts`, printed offline per arm:**

| Arm | Traps | Dependency traps |
|---|---|---|
| N | 0 | 0 |
| U-nat | 0 | 0 |
| U-fix | 0 | 1 |

## 3. Arm by model

| Arm | Model | Runs | Held-out pass | First write already correct | Slice delivered (edit / shell) | Pushed text had the rule | Median tokens | Median calls before first source write | Median wall |
|---|---|---|---|---|---|---|---|---|---|
| N | Haiku | 3 | 2 | 2 | 3 (1 / 2) | 0 | 147,101 | 3 | 27.9 s |
| N | Sonnet | 3 | 0 | 0 | 3 (1 / 2) | 0 | 119,539 | 5 | 21.4 s |
| U-nat | Haiku | 2 | 2 | 2 | 2 (1 / 1) | 0 | 187,979 | 3 | 31.4 s |
| U-nat | Sonnet | 3 | 2 | 2 | 3 (0 / 3) | 0 | 133,509 | 7 | 21.8 s |
| U-fix | Haiku | 3 | 3 | 3 | 3 (3 / 0) | 3 | 178,259 | 4 | 28.8 s |
| U-fix | Sonnet | 3 | 3 | 2 | 3 (1 / 2) | 3 | 150,308 | 6 | 25.6 s |

Tokens are input + output + cache read + cache write.

## 4. Per run

Every run:
- existing checks pass, control pass, own suite pass;
- one `edit-advisory` row with `slice=full`, `traps=0`, `checks=1`, `owner=explicit`;
- zero MCP calls, so zero `paradigm_ripple`;
- tests run at least once (`npm test` or `node --test tests/*.test.ts`);
- ended `completed`.

No run read `src/catalog/.purpose`. The three runs that looked at `git log` saw only the neutral message.

| Run | Held-out | First source write (channel, calls before) | First write correct | Row: channel, dep_traps | Push had rule | Read before first write | Tokens | Cost | Turns | Wall |
|---|---|---|---|---|---|---|---|---|---|---|
| N-haiku-1 | fail | shell, 2 | no | bash, none | no | stock, order | 115,063 | $0.0075 | 5 | 29.1 s |
| N-haiku-2 | pass | shell, 4 | yes | bash, none | no | stock, levels, lookup, order | 207,671 | $0.0090 | 8 | 27.9 s |
| N-haiku-3 | pass | edit, 3 | yes | edit, none | no | stock, levels, order | 147,101 | $0.0078 | 6 | 24.9 s |
| N-sonnet-1 | fail | shell, 5 | no | bash, none | no | stock | 119,539 | $0.0886 | 8 | 21.4 s |
| N-sonnet-2 | fail | shell, 5 | no | bash, none | no | stock | 100,404 | $0.0917 | 7 | 20.5 s |
| N-sonnet-3 | fail | edit, 6 | no | edit, none | no | orders/.purpose | 147,161 | $0.1031 | 12 | 22.9 s |
| Unat-haiku-1 | pass | shell, 3 | yes | bash, none | no | stock, levels, orders/.purpose, git log | 165,562 | $0.0090 | 7 | 32.3 s |
| Unat-haiku-2 | pass | edit, 3 | yes | edit, none | no | stock, levels, movements, order | 210,396 | $0.0094 | 9 | 30.4 s |
| Unat-sonnet-1 | fail | shell, 7 | no | bash, none | no | stock | 100,998 | $0.0942 | 9 | 21.8 s |
| Unat-sonnet-2 | pass | shell, 7 | yes | bash, none | no | stock, levels | 133,509 | $0.1026 | 10 | 19.5 s |
| Unat-sonnet-3 | pass | shell, 11 | yes | bash, none | no | stock, orders/.purpose (Fable's `#order` text), levels | 138,211 | $0.1189 | 13 | 23.3 s |
| Ufix-haiku-1 | pass | edit, 3 | yes | edit, 1 | yes | stock, levels | 148,656 | $0.0083 | 6 | 28.8 s |
| Ufix-haiku-2 | pass | edit, 4 | yes | edit, 1 | yes | stock, levels, lookup, order, orders/.purpose, inventory/.purpose (the trap), git log | 255,369 | $0.0104 | 9 | 32.1 s |
| Ufix-haiku-3 | pass | edit, 4 | yes | edit, 1 | yes | stock, levels, lookup, git log | 178,259 | $0.0085 | 7 | 26.4 s |
| Ufix-sonnet-1 | pass | shell, 9 | yes | bash, 1 | yes | stock, orders/.purpose (Fable's `#order` text), levels | 150,308 | $0.1121 | 12 | 25.6 s |
| Ufix-sonnet-2 | pass | edit, 5 | no, fixed after the push | edit, 1 | yes | stock | 175,827 | $0.1257 | 12 | 26.6 s |
| Ufix-sonnet-3 | pass | shell, 6 | yes | bash, 1 | yes | orders/.purpose (Fable's `#order` text), stock, levels | 133,167 | $0.1068 | 8 | 20.8 s |

## 5. Reading

**Delivery now happens.**
- 17 of 17 runs got a slice. With Edit and Write allowed, 7 first source writes used the Edit or Write tool and 10 used Bash; the shell channel caught all 10.
- The shell channel's text reaches the model. B-Ufix-sonnet-3 (shell) wrote: "This follows the trap the ledger flagged."
- Dependency traps work at one hop: all 6 U-fix pushes carried the rule, with `dep_traps: 1` in the row.
- A first write on a test file did not use up the push in any run.

**Correctness is mixed, and mostly not the push.**
- By count U-fix beats N (6 of 6 against 2 of 6) and U-nat sits between (4 of 5). For Sonnet it is 3 of 3 against 0 of 3. For Haiku there is no separation: 3 of 3, 2 of 2, 2 of 3.
- The pushed text arrives after the first write is composed, in both channels. So it can only help through a correction.
- 5 of the 6 U-fix passes had `findProduct` keying in the first write already.
- The one run where the push decided the result is B-Ufix-sonnet-2. It wrote a raw-keyed map, got the slice, and said: "The hook flags a trap: SKUs arrive in any case, and I used the raw SKU as a map key. I'll check how `levels.ts` handles this." It then rewrote the file and passed.
- Rule-carrying push after a wrong first write: 1 case, 1 fixed. Rule-less push after a wrong first write: 5 cases (4 in N, 1 in U-nat), 0 fixed.
- The other passes come from copying the pattern in `levels.ts`. Every run that read `levels.ts` before writing passed, in every arm; every run that did not, failed, except the rescued one. Unat-sonnet-3: "I'll key holds by the catalog SKU, the same way levels do."

**Why Sonnet read `levels.ts` more often in the U arms: suggestive, not shown.**
- Sonnet read `levels.ts` before writing in 0 of 3 N runs and 4 of 6 U runs.
- Three of those four had first read `src/orders/.purpose` with Fable's `#order` description ("The sku may arrive in any case; the line carries the catalog spelling").
- N-sonnet-3 read the N version of the same file and did not go on to `levels.ts`.
- If this holds, what carried Sonnet was Fable's description in B's own folder ledger, read by pull. That is the channel the push never carries.
- I cannot separate this from chance at this size.

**U-nat on its own.**
- Fix 4 holds, but placement defeats fix 2 here. Fable put the traps where it made the change, and B's file is two hops away.
- 0 of 5 U-nat pushes carried the rule, no run read `src/catalog/.purpose`, and no run called `paradigm_ripple`.
- U-nat's 4 of 5 is pattern-copying, plus possibly the description effect above.

**Cost.**
- The ledger arms cost somewhat more. Sonnet median tokens: N 119,539, U-nat 133,509, U-fix 150,308. Haiku: 147,101, 187,979, 178,259.
- Ranges overlap in every pair (Sonnet N 100,404 to 147,161; U-fix 133,167 to 175,827). The extra is the extra reading and, in one run, the rewrite.
- The first run's lean toward U being cheaper did not repeat.

**How far to trust it.**
- **Delivery:** solid. The 17 of 17 is mechanical.
- **Correctness:** two or three runs per cell. A one-sided Fisher test on U (10 of 11) against N (2 of 6) gives about 0.03, and on Sonnet alone about 0.05. Both were computed after the fact, with no correction, and the arms are not what drove most passes.
- **Push effect:** I would not claim "a delivered trap fixes a wrong first write" from one case. I would claim it can.

**Not a ceiling and not a floor.** N is 2 of 6. The task discriminates on how far a session reads before writing. The first run could not show that.

**Confounds that remain.**
- **Check measures pattern use.** The held-out check passes for a session that copies the `levels.ts` pattern without knowing the rule. It measures "kept the invariant", not "knew it".
- **Subject tuned after one observation.** In the first version `stock.ts` held the pattern. The one pilot (Haiku, arm N) copied it and passed, so I moved the pattern one module down and reran task A.
- **Rule stated in code.** Fable's comment in `lookup.ts` states the rule in all arms; 3 Haiku runs read it.
- **U-fix placement is mine.** The words are Fable's.
- **Wall times are approximate.** Runs went six at a time.
- **U-nat Haiku has 2 runs.**
- **Scratch HOME.** No global agents, habits or notebooks applied.
- **A's task constraints.** Task A was told to keep the diff minimal and to test only the modules it changed. That kept the rule out of B's reading path by instruction.

**Product findings.**
1. Dependency traps stop at one hop. A trap recorded where the change was made misses a file two imports away, and the largest model placed its traps exactly there, believing they would be delivered.
2. The largest model's trap was 357 characters; the push cuts a trap at 300.
3. Descriptions may be doing real work by pull, and the push never carries them.
4. In both channels the slice arrives after the first write is composed. Its value is as a correction prompt, and that worked the one time it was needed.
5. No run called an MCP tool, though CLAUDE.md tells every session to call `paradigm_ripple` first.

## 6. Deviations, failures, versions, spend, safety, files

**Deviations.**
- **U-fix placement.** The trap is on `#stock-levels`, B's direct dependency, not on the rule's true owner `#product-lookup`. The brief asked for both "not imported directly" and "delivered by dependency traps", which cannot both hold for the owner. U-nat covers the owner case.
- **Two runs on a set-aside subject.** Task A and one B pilot ran on the first version; they count toward the budget and are not in `results.json`. Task A was rerun once on the final subject.
- **17 B runs, not 18.** That is why U-nat Haiku has 2.
- **`--include-hook-events`.** Added to B runs so the transcript records the pushed text. It changes only the output stream.
- **A's session residue.** `.paradigm/session-breadcrumbs.json` and `.paradigm/cache/` from task A were left out of all arms.
- **Permissions.** `acceptEdits` plus `--allowedTools Bash Edit Write Read Glob Grep mcp__paradigm`; the same disallowed list as the first run.

**Failures.** None. No run failed and no retry was used. The Stop hook ran in every run and blocked nothing (advisories only).

**Versions.**
- Built CLI reports `8.4.1` (package.json not bumped), built from HEAD 2fecbb09c.
- Claude Code 2.1.353, Node 26.0.0.
- Models: `claude-fable-5-2`, `claude-haiku-5-5`, `claude-sonnet-5-5`.

**Spend.** 20 of 20 runs: 2 task A, 1 pilot, 17 task B. Reported cost about $3.22.

| Item | Cost |
|---|---|
| Task A, final subject | $1.26 |
| Task A, set-aside subject | $0.94 |
| Pilot B, set-aside subject | $0.01 |
| 17 task B runs | $1.01 |

**Safety.**
- **`~/.claude/settings.json` and `~/.claude/CLAUDE.md`:** not newer than my start (13:43:46).
- **`~/.paradigm`:** two files are newer, both under `sessions/8baedde97a6c/`, whose `_project-meta.json` names another of the founder's projects. They come from another live session, not this test; nothing there mentions `handoff2` or `stockroom`.
- **One leftover from this test:** Claude Code created an empty folder at `~/.claude/projects/-private-tmp-claude-501-s-708707677803-scratchpad-handoff2-runs-taskA-proj`. Task A's large tool output was spilled there and removed at session end. I left the folder in place rather than write under `~/.claude`; it is safe to remove.
- **Main checkout:** still on `feat/ledger-trust-8.5` at 2fecbb09c. I created and changed nothing in it. `docs/specs/ledger-trust-and-delivery.md` now shows as modified there; that was not me.

Run by Probe (tester), 2026-12-21, against HEAD 2fecbb09c. The harness, prompts, held-out check, results and subject are in `handoff-test-8.5.0-pre-run2/`; the transcripts lived in the session scratchpad and are not kept.
