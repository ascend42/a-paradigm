# Test time assessment: a-paradigm (T-2026-11-30-003)

Probe, 2026-11-30. Everything below is measured unless it is marked "estimate".

## Method

- **CI data:** 65 workflow runs (attempts included) on PRs #148 to #163 and on `main` pushes since 2026-11-28 17:00. Per-attempt job and step timings came from `gh api .../runs/{id}/attempts/{n}/jobs`. Failing tests were read from `gh run view --job --log-failed` for every failed job.
- **Local runs:** a detached worktree at 3c927f850, which is origin/main plus the 8.2.3 post-release lock. origin/main's own lock fails `npm ci` under local npm 12.2.2 with `Invalid Version`. Runs used vitest 5.0.5 with the JSON reporter for per-file and per-test durations.
- **Machine:** Apple M4, 10 cores, 16 GB, Node 26.0.0 (CI uses Node 24). SIP was on, so the full sandbox-enforcement suite ran. Background load was about 2.5 before the runs.
- The worktree has been removed. No product or test code was changed. One throwaway instrumented copy of a test was made in the disposable worktree, used to diagnose finding F3, and deleted.

---

## 1. CI measurements

### 1.1 What runs, and what gates merge

| Workflow | Trigger | State | Runs on PRs #148 to #163 |
|---|---|---|---|
| **Gnomon** (gnomon.yml) | PR or push to main touching `packages/gnomon*`, `packages/paradigm-mcp`, `.github/**` and a few other paths | active | yes: every PR |
| Paradigm plugin (Windows) | PR touching plugin, hooks or doctor paths | active | 6 runs |
| Warpline Guard | PR to main | active | 3 runs, about 1.5 min |
| Warpline fabric audit | hourly cron and push to main | active | 0.3 min |
| Pages | push to main | active | **red on both main pushes** ("Release check": the committed HTML is out of date with facts.json) |
| **CI** (ci.yml) | PR or push to main | **disabled_manually since 2026-02-04** | **never** |
| Release | none | disabled | none |

- **Merge gate.** The `Core` ruleset has no required status checks. It requires one approving review, squash merges, signed commits and no force push. No CI job technically gates a merge, and the gate is the founder seeing green. The comment in gnomon.yml calls `gnomon-e2e-sip-stubbed` a "Required status check", but no ruleset enforces it.
- **ci.yml is disabled.** That leaves these with no CI at all: the paradigm CLI (1,372 tests), paradigm-mcp (1,211 tests), warpline (whose "blocking job" comment in ci.yml is therefore false), sentinel, the root typecheck (`tsc` for paradigm-mcp, paradigm and sentinel) and the publish dry-run. The only exception is a 6-file hooks and launcher subset that runs in the plugin workflow when plugin paths change. The last ci.yml run was 2026-02-04, and it failed.

### 1.2 Gnomon workflow: jobs (successful attempts only)

| Job | n | Median (min) | Max (min) | Note |
|---|---|---|---|---|
| **board in a real Chrome (macos-15)** | 29 | **17.8** | 23.5 | **critical path of every PR** |
| probes (macos-15) | 33 | 13.5 | 16.2 | P12 step 12.3 min |
| test (macos-15) | 28 | 9.1 | 10.5 | |
| probes (windows-latest) | 38 | 7.7 | 8.0 | P12 step 6.2 min |
| test (windows-latest) | 31 | 6.0 | 7.2 | |
| test (ubuntu-latest) | 31 | 5.7 | 6.6 | |
| native (macos-15) | 41 | 3.9 | 5.5 | cargo test of the wrapper 1.8 min |
| gnomon-e2e-sip-stubbed (macos-15) | 42 | 1.8 | 2.4 | |
| native (windows-latest) | 43 | 0.9 | 1.1 | |
| gnomon-helper swift test (macos-15) | 43 | 0.8 | 1.0 | |
| Paradigm plugin: windows / ubuntu | 6 / 7 | 4.6 / 0.9 | 5.0 / 1.0 | |

- **Gnomon wall time per run:** 17 to 20 min in steady state, which is the board job. The range across successful runs was 14.4 to 25.5 min.
- **Runner minutes per green Gnomon run:** median 66.7. That is 45.1 on macOS, 14.0 on Windows and 5.8 on Ubuntu. Over the window, Gnomon used 2,608 runner minutes, 1,795 of them on macOS.

**Share of runner time per green run (66.7 min):**

| Job | Share |
|---|---|
| board-browser | 27% |
| probes macOS | 20% |
| test macOS | 14% |
| probes Windows | 12% |
| test Windows | 9% |
| test Ubuntu | 9% |
| native macOS | 6% |
| everything else | 4% |

### 1.3 Steps inside the heavy jobs (median seconds)

| Job | Install | Build(s) | Test step(s) |
|---|---|---|---|
| test macOS | 20 | 14 gnomon + 23 MCP bundle (+ about 15 for the rebuild inside `test:gnomon`) | **453** test:gnomon, 12 typecheck |
| test Ubuntu | 15 | 11 + 18 (+ about 10) | 279 |
| test Windows | 38 | 27 win32 helper + 15 (+ about 15) | 235 |
| board-browser | 21 | 13 | **658** board-app.test.ts, **266** board-grant-key, **101** board-dims-list |
| probes macOS | 24 | none | 36 P09, **738** P12 |
| probes Windows | 41 | none | **372** P12 |
| e2e-sip-stubbed | 24 | 14 | 48 total over 4 files |

**Breakdown of the `test:gnomon` step on PR #162, taken from log timestamps (seconds):**

| Part | macOS | Ubuntu | Windows |
|---|---|---|---|
| build:gnomon again (duplicate) | 15 | 10 | 16 |
| contracts | 7 | 5 | 8 |
| mod-sdk and local | 6 | 5 | 6 |
| gnomon-gui (no Chrome) | 37 | 23 | 27 |
| gnomon vitest | **345** | **154** | **181** |
| test:perf G-LOG-04 | **61** | **61** | 8 |
| test:perf M3 | 9 | 7 | 1 |

**Setup cost:** install and build together take 35 to 60 s per job, about 9% of runner time. setup-node's npm cache is on in every job except probes. There is no `node_modules` or build-output cache. `build:gnomon` runs twice in every test job: once in the workflow step and again inside `npm run test:gnomon`.

### 1.4 Queue

| Runner | Jobs | Median queue | Max queue |
|---|---|---|---|
| ubuntu | 64 | 2 s | 3 s |
| windows | 137 | 2 s | 4 s |
| macos-15 | 259 | 3 s | **17.5 min** (#148), 12.3 min (#157), 7.0 min (#149) |

A Gnomon run starts **6 macOS jobs**: test, board-browser, e2e, probes, swift and native. GitHub's free plan for public repos allows 5 concurrent macOS jobs (from GitHub's documentation; not measured here). So one run already overflows the cap, and two overlapping pushes queue macOS work for minutes. `cancel-in-progress` does help.

### 1.5 Re-runs, failures and flakes (PRs #148 to #163, plus main)

| PR | Gnomon runs | Green | Red | Cancelled | Manual re-runs | Runner-min |
|---|---|---|---|---|---|---|
| 148 | 2 | 1 | 1 | 0 | 0 | 135 |
| 149 | 3 | 1 | 2 | 0 | 0 | 185 |
| 150 | 5 | 1 | 2 | 2 | **2** | 334 |
| 151 | 2 | 1 | 0 | 1 | 0 | 126 |
| 152 | 2 | 1 | 1 | 0 | 0 | 119 |
| 153 | 4 | 1 | 1 | 2 | 0 | 217 |
| 154 | 3 | 2 | 0 | 1 | **1** | 200 |
| 155 | 1 | 1 | 0 | 0 | 0 | 71 |
| 156 | 1 | 1 | 0 | 0 | 0 | 67 |
| 157 | 4 | 1 | 2 | 1 | 0 | 267 |
| 158 | 1 | 0 | 1 | 0 | 0 | 64 |
| 159 | 5 | 1 | 1 | 3 | 0 | 249 |
| 160 | 4 | 1 | 0 | 3 | 0 | 219 |
| 161 | 2 | 1 | 0 | 1 | 0 | 81 |
| 162 | 1 | 1 | 0 | 0 | 0 | 69 |
| main pushes | 3 | 2 | 1 | 0 | 0 | 204 |

**Real regressions caught (correct reds).** These are most of the reds:

| Test | PR | Cause |
|---|---|---|
| platform-registry, symbols-drift, session-hide | #160 | real |
| approvals-friction-a | #159, Windows | `RUNNER~1` short-path mismatch |
| web-units G-WEB-08 GUI pin | #158, all 3 OS | real |
| mcp-needs-approval | #157 | SIP-off assumption |
| mod-mcp-sandbox PATH filter | #153, 2 pushes | real |
| mcp-setup / mcp-write-roots | #150, Windows (30 tests) | real |
| mod-mcp-sandbox SBPL v10 bytes | #150 | real |
| local-lane-spawn / local-memory-lane | #149 | real |
| host-hints source fence | #149, all 3 OS | real, but only the source fence; see F8 |
| mcp-setup I1 | #148 | real |

The Windows and Ubuntu legs caught real platform bugs several times. They earn their place on PRs.

**Flakes and infrastructure failures (9 across 16 PRs):**

| Test | Where | Count | Root cause |
|---|---|---|---|
| wrapper-channel FALSIFIER G-GUI-12 | macOS #151, #158, #160 | 3 | **Deterministic test bug (F2).** The random positive-control token is passed as `node -e '...' <token>`. When base64url starts with `-` (1 in 64), node exits with `bad option` and the control never appears in `ps`. All three failing tokens began with `-` (`-b4pY…`, `-laka…`, `-FJos…`). Not load. |
| board-app.test.ts | #152 (frames 2 vs 3), #150 (attempt 1 and re-run attempt 2) | 3 | Frame timing under a loaded runner; #152 was then hardened (T-2026-11-28-009) |
| mod-mcp-relay-stderr 8 MiB drain | macOS #152 | 1 | Load-sensitive drain |
| kernel-log G-LOG-06 `ok` vs `lagging` | Windows, main push | 1 | Timing |
| win32-approvals hook timeout 10,000 ms | Windows #148 | 1 | Default 10 s hook timeout, real CNG helper |
| probes P12 | Windows #154 | 1 | Re-run passed |
| probes artifact upload | macOS #150 | 1 | GitHub artifact service timeout |

Manual re-runs were 3, all on board-app or P12.

---

## 2. Local measurements (M4, 10 cores)

### 2.1 Suite wall times

| Suite | Wall | Summed file time | Files | Tests (pass/skip/todo) | Workers / settings |
|---|---|---|---|---|---|
| build (core + gnomon + packages + cli + MCP bundle) | 37 s | | | | |
| **gnomon** `vitest run` | **121 s** | 791 s (about 6.5 effective workers) | 321 | 5,126 / 11 / 63 (2 failed, local npm 12 only) | default pool, testTimeout 30 s, platform-registry excludes |
| gnomon `test:perf` | **64 s** | serial | 2 | | `--no-file-parallelism` |
| gnomon-gui, `CI=1` (what CI runs) | **7 s** | 13 s | 121 | 2,204 / 381 skipped | defaults |
| **gnomon-gui, Chrome on** (`GNOMON_BROWSER_TESTS=1`) | **547 s** | 2,617 s | 121 | 2,495 / 89 skipped (1 failed: DevTools no answer in 90 s, load) | defaults |
| gnomon-contracts | 2 s | 4 s | 40 | 828 | defaults |
| paradigm | 46 s | 220 s | 121 | 1,365 / 7 | 2 projects; `serial` (hooks-timing, history-from-git) `fileParallelism: false` |
| paradigm-mcp | 19 s | 63 s | 104 | 1,211 | defaults |
| (gui `build.mjs --check`) | 1 s | | | | |

**F1, the local headline.** Most Chrome suites skip only when `CI` is set. Examples: board-app (`ASKED ? false : !!CI \|\| !chrome`), dim-session-live, board-csp, board-leaf-golden, board-dim, board-c8 and board-e3-*. A plain local `npm test` on a Mac with Chrome installed therefore runs all of them.

| Local `npm run test:gnomon` | Estimated time |
|---|---|
| Today, on a dev Mac with Chrome (build 6 + contracts 2 + mod-sdk and local about 6 + **gui about 540** + gnomon 121 + perf 64) | **about 12.5 min** |
| With Chrome skipped | about 3.3 min |

The Chrome suites are about **73% of local test time**. That is the "wildly slow" feeling. Earlier local logs in the scratchpad show these runs also fail on load-sensitive tests (G-ABI-03 "< 50 ms", board-reskin, dim-store), which drives repeat runs.

### 2.2 gnomon: top 30 files (summed 791 s; top 10 = 38%, top 30 = 66%)

| s | File | Tests |
|---|---|---|
| **75.0** | mod-host.test.ts | 44 (**one test is 62.5 s**, F3) |
| 43.4 | session-supervisor.test.ts | 74 |
| 32.7 | loop-land-git.test.ts | 20 |
| 29.6 | bridge-attacks.test.ts | 3 |
| 24.1 | permission-session.test.ts | 42 |
| 22.7 | dimension-edit.test.ts | 62 |
| 19.1 | gate-gnomon-publish.test.ts | 7 |
| 18.6 | sea-kernel.test.ts | 9 |
| 18.4 | web-endpoint.test.ts | 46 |
| 17.6 | dimension-bridge-e2e.test.ts | 7 |
| 17.0 | socket-log-read.test.ts | 34 |
| 16.5 | session-resume.test.ts | 6 |
| 15.7 | dimension-tools.test.ts | 52 |
| 14.9 | dimension-board-browser.test.ts | 1 |
| 13.9 | e2e-sip-off.test.ts | 10 |
| 12.9 | loop-check-sandbox.test.ts | 20 |
| 12.7 | session-model.test.ts | 29 |
| 11.4 | git-verbs.test.ts | 46 |
| 11.0 | socket-auth.test.ts | 29 |
| 10.7 | app-zip.test.ts | 4 |
| 10.5 | socket-abi.test.ts | 44 |
| 10.4 | p12-browser-handoff.test.ts | 5 |
| 10.2 | release-pins.test.ts | 14 |
| 9.5 | loop-act-e2e.test.ts | 13 |
| 8.0 | release-darwin.test.ts | 16 |
| 7.7 | daemon-lifecycle.test.ts | 27 |
| 7.3 | local-mcp-client.test.ts | 27 |
| 7.3 | session-drain.test.ts | 3 |
| 6.6 | kernel-log.test.ts | 47 |
| 6.5 | dimension-mod.test.ts | 29 |

**File-duration histogram:**

| File duration | Files | Summed time |
|---|---|---|
| < 0.5 s | 178 | 23 s |
| 0.5 to 2 s | 65 | 69 s |
| 2 to 5 s | 37 | 116 s |
| 5 to 15 s | 28 | 232 s |
| 15 to 60 s | 12 | 275 s |
| > 60 s | 1 | 75 s |

The test *count* is not the problem. The 178 smallest files, a majority of the suite's tests, cost 23 s together. The time sits in about 40 integration files that spawn real kernels, sandboxes, git or zips.

**gnomon: top tests**

| s | Test | Kind of cost |
|---|---|---|
| 62.5 | mod-host I1: watching() across a crash restart and the restart cap | **waste, F3** |
| 18.5 | bridge-attacks X2: a burst of 50 calls, paced | real (attack, paced by design) |
| 14.9 | dimension-board-browser: kernel-served app, real drag | real (Chrome and kernel) |
| 13.3 | gate-gnomon-publish: release dist pinning zips | real (packaging) |
| 10.7 | app-zip: tampered zip refused | real |
| 8.9 | release-pins: stamp deleted or edited | real |
| 8.3 | socket-log-read G-SOCK-03: a reader at the real 10,000 cap | real |
| 8.1 | bridge-attacks X1 | real (attack) |
| 6.1 | loop-check-sandbox: timeout kills the process group | real (sandbox) |
| 4.2 to 5.1 | dimension-bridge-e2e C, pack-roundtrip, sea-kernel H1 falsifier, release-darwin, local-mcp-client | real |

**gnomon by category of summed time:**

| Category | Summed time | Share |
|---|---|---|
| Security, pin, replay, fence and e2e-named files (42 files) | 138 s | 17% |
| Other real-process and kernel-integration files | 510 s | 64% |
| Pure-logic files | 143 s | 18% |

### 2.3 gnomon-gui with Chrome: top files (summed 2,617 s)

| s | File | Note |
|---|---|---|
| **543** | board-app.test.ts | **54 cold Chrome launches** (one per `shootLeaf`), 99 s of fixed `{wait}` actions; it is one file, so it runs serially and *is* the suite's wall time |
| 231 | board-e3-review.test.ts | CI-skipped |
| 213 | board-grant-key.test.ts | 25 launches, 24 s fixed waits; the 113 s test sweeps window sizes |
| 213 | dim-session-live.test.ts | CI-skipped; C2 draws 2,300 real pointer moves a frame apart (120 s): real cost |
| 201 | board-dims-list.test.ts | 16 launches; 100 s "mika 6" test |
| 186 | board-agent-hand-candidates | |
| 173 | board-leaf-golden.test.ts | CI-skipped; golden screenshots |
| 147 | board-e3-app | CI-skipped |
| 143 | board-dim | CI-skipped |
| 133 | board-c8 | CI-skipped |
| 106 | board-csp | CI-skipped; real engines |
| 71 / 69 | session-options-browser / session-hide-browser | |

Every other gui file together: about 15 s. **Nine Chrome files totalling about 1,200 s run on no CI runner at all.** Only dev Macs run them.

### 2.4 paradigm and paradigm-mcp: top files

**paradigm:**

| s | File |
|---|---|
| 28.3 | hooks-severity |
| 16.5 | hooks-stop-loop-guard |
| 16.0 | hooks/index |
| 14.1 | hooks-monitor |
| 12.5 | doctor/shared-file-list |
| 11.7 | history-from-git (serial) |
| 10.1 | doctor |

Most of this time is bash hook spawns.

**paradigm-mcp:**

| s | File |
|---|---|
| 14.0 | staged-ops |
| 9.1 | history-git |
| 4.4 | unique-record (1,200 entries in one second) |

Both suites pass on main today, and are cheap.

### 2.5 Patterns flagged (static scan of gnomon/test and gnomon-gui/test)

| Pattern | gnomon | gnomon-gui |
|---|---|---|
| Files with fixed sleeps of 200 ms or more | 35 | 5 (+ `{wait:}` actions: 133 s across the 3 CI board files) |
| Files with per-test timeouts of 60 s or more | 92 | 27 |
| Files spawning real processes | 71 | 1 (+ Chrome via shootLeaf) |
| Files using sandbox-exec | 18 | none |
| Files driving Chrome | 2 | 13 |
| Files reading source text (fences) | 25 (about 350 string or regex asserts) | 53 (about 1,400 asserts) |
| Files that build bundles in-test | none | 6 (esbuild or board-build; cheap, under 1 s) |
| Wall-clock assertions (`Date.now()-t0 < N`) | 36 across both packages; these are where local full-suite flakes come from | |
| Serial sections | `test:perf` (both targets) | paradigm's `serial` project (2 files) |

---

## 3. Assessment

### Where the time goes

**CI, wall time of a PR (about 18 min):**
- 100% of the wall is the board-browser job.
- Inside it, board-app.test.ts alone is 61% of the job (11 min).
- Behind it are probes macOS (13.5 min, of which P12 is 91%) and test macOS (9.1 min).
- Install and build overhead is not the problem: about 9% of runner minutes.

**CI, runner minutes (66.7 per green run, plus about 2.6 extra runs per PR from pushes and reds):**

| Category | Share |
|---|---|
| Real-browser work (board job + P12 on two OS) | 60% |
| Kernel suite on 3 OS | 32% |
| Native | 8% |

**Local:**

| Category | Share of a full `test:gnomon` |
|---|---|
| Chrome suites | about 73% |
| gnomon kernel suite | about 16% |
| test:perf | about 9% |
| Everything else | about 2% |

### Waste versus real cost

| Item | Time | Verdict |
|---|---|---|
| **F3. mod-host I1: 3 silent 20 s `until()` timeouts** | 61 s per run, every OS, every PR | **Waste and a coverage hole.** Instrumented: after the 3rd crash the mod has `restarts=3, running=0, down=[]`. So `until(restarts===3 && running===1)`, `until(running===1)` and `until(down.includes)` all time out silently, because the helper never throws, and the test passes on its final asserts. It does not check the restart-cap states its title claims. Either the test or the cap behaviour drifted. Builder's call. This is the only such non-throwing wait loop in the repo. |
| **F2. wrapper-channel G-GUI-12 `-` token** | 1 in 64 red per macOS/Linux test job | Waste. Deterministic test bug; trivial fix (prefix the token, or put `--` before it). |
| Board files: one cold Chrome launch per test (95 launches across 3 CI files) | a large share of 17 min (exact launch cost not isolated; estimate 30 to 50%) | Mostly harness waste. The assertions need a fresh page, not a fresh browser. |
| Board fixed `{wait: N}` | 133 s across the 3 CI files | Partly waste (waits that could be `until` conditions) |
| `build:gnomon` twice per test job | 10 to 16 s × 3 jobs | Waste |
| P12: 3 runs × 2 pages × 4 engines on every PR, both OS | 12.3 + 6.2 min | Real evidence, but the workflow says probe results are "artifacts only; real results are committed from hardware runs". Over-provisioned for a PR. |
| test:perf G-LOG-04: 60 critical rows at 1 per second | 61 s × 2 OS | Real by design (a rate). Questionable on every PR. |
| Chrome suites on by default locally | about 9 min per local run | Policy waste (F1) |
| 6 macOS jobs against a 5-job macOS cap | queue spikes of 7 to 17 min | Configuration waste |
| sandbox-exec attacks, bridge-attacks, SBPL pins, replay, contracts | about 17% of the kernel suite (138 s summed) | **Real cost; keep on every PR in its area** |
| Source fences (gnomon-gui 1,400 asserts) | about 0 s (the whole no-Chrome gui suite is 13 s) | Not a time cost. The cost is false reds on refactors (F8). |

### Flaky under load, and why

- **Chrome and DevTools.** board-app, board-dims-list ("DevTools had no answer in 90 s" locally at load 8) and board-grant-key run real input at frame timing. A loaded host misses frames. That is why the job runs alone, and why it is the slowest.
- **Wall-clock assertions.** 36 of them, for example G-ABI-03 "< 50 ms", session-panel-kernel "< 1000 ms" and device-key-fifo "< 2000 ms". They fail only when the rest of the suite saturates the CPU.
- **Kernel timing.** G-LOG-06 lagging (Windows), the 8 MiB stderr drain and the win32 10 s hook timeout.
- **Local-only, deterministic on this Mac.** pack-roundtrip and sec-01 fail under npm 12 (`npm pack --json` shape) while CI uses npm 11. Every local full run on this machine shows 2 reds that are not regressions.

---

## 4. Proposal: a faster pipeline, ranked by value over effort

Times are per PR run. "Wall" means time-to-green.

| # | Change | Saves | Coverage risk | Effort |
|---|---|---|---|---|
| 1 | **Split the board-browser job.** Run board-app, board-grant-key and board-dims-list as 3 parallel jobs, or a matrix over files; then split board-app.test.ts into 2 or 3 files by describe. | Wall 17.8 → about 11 min at once (board-app alone), and about 6 min after the file split | None: same tests, same flags | Low (YAML); low to medium (file split) |
| 2 | **Path-filter the Chrome job and P12.** Run them only when `packages/gnomon-gui/**`, the board engine or vendor, `gnomon/src/kernel/web/**`, the CSP or the probe itself changed. Always run on push to main and nightly. | 31 min of macOS runner time and the whole critical path on kernel-only PRs (most of #148 to #163 were kernel or mod work); wall → about 9 min | Low. A GUI regression from a kernel-only change shows up at the main push or nightly. The dimension-board-browser e2e still runs in the e2e job on every Gnomon PR. | Low (`dorny/paths-filter` or a `changes` job) |
| 3 | **P12 on PRs with `P12_RUNS=1`; 3 runs on main and nightly.** The knob already exists. | Estimate: 12.3 → about 4.5 min macOS and 6.2 → about 2.5 min Windows (linear in runs) | Low: probe output is advisory and hardware runs are the evidence | Trivial |
| 4 | **Fix mod-host I1 (F3).** | 61 s of CPU per OS per run, and it restores the real restart-cap assertion | **Gains coverage** | Low (Builder). Not touched here. |
| 5 | **Fix G-GUI-12 (F2).** | About 1.6% of macOS/Linux test jobs stop going red | None | Trivial |
| 6 | **Local default: Chrome opt-in, as in CI.** Skip unless `GNOMON_BROWSER_TESTS=1`; add `npm run test:browser`; keep a `test:gnomon:full`. | Local `test:gnomon` about 12.5 → about 3.3 min (−73%) | **Medium:** 9 Chrome files (about 1,200 s) run *only* on dev Macs today. Opt-in means they run less. Pair with #7. | Low |
| 7 | **Give the CI-skipped Chrome files a home.** Add them to the path-filtered, sharded board matrix from #1 and #2, or a nightly. | Coverage, not time (about 4 to 6 macOS shards × about 4 min, only on GUI PRs) | Gains coverage | Medium (they were skipped on CI for load reasons: needs a shard per file) |
| 8 | **Reduce macOS jobs per run to 5 or fewer.** Fold helper-swift (0.8 min) into native-macOS; path-filter native and swift to `packages/gnomon-helper/**`, `gnomon-voice/**` and `gnomon-wrapper/**`. | Removes the queue spikes of 7 to 17 min seen when pushes overlap | None or low | Low |
| 9 | **test:perf (G-LOG-04 and M3) off generic PRs.** Run on main, nightly, and PRs touching `src/kernel/log/**` or `dimension*`. | 61 s on macOS and Linux | Low to medium: a perf regression shows up at merge, not at the PR | Low. **Falsifier: founder decision.** |
| 10 | **Drop the duplicate `build:gnomon`** in test jobs: a `test:gnomon:ci` without the rebuild, since the workflow step builds first. | 10 to 16 s × 3 jobs | None (the G-KRN-02 dist scan still sees a fresh dist) | Trivial |
| 11 | **Re-enable ci.yml, path-filtered**: paradigm, paradigm-mcp, warpline, sentinel and the root typecheck on Ubuntu. | Adds about 3 to 5 Ubuntu minutes in parallel, off the critical path | **Gains coverage:** about 2,600 tests and 3 typechecks currently guarded by nothing | Low (fix whatever is red first; paradigm and paradigm-mcp pass locally on main) |
| 12 | **Board harness: one Chrome per file, a fresh page or context per test** (`Target.createTarget` / `createBrowserContext`), and turn fixed `{wait}` into `until` conditions. | Estimate: 30 to 50% of board-file time (launch cost was not isolated; spike first) | Low if each test still gets a fresh context; Aegis should confirm isolation is equivalent | Medium |
| 13 | **Shard the macOS kernel suite 2 ways** (`--shard`), only once #1 to #3 make test-macOS the critical path. | Estimate: 7.5 → about 4.5 min | None | Low, but adds a macOS job (watch #8) |
| 14 | **Local fast mode: `vitest related`/`--changed`.** | Modest. Measured: `vitest related src/kernel/modhost/host.ts` selects 175 of 321 files and still takes 75 s (vs 121 s) because the kernel graph is wide, and 26 test files use `dist/` (outside the import graph) | Medium if it becomes the only gate | Low. Recommend it as an optional `test:quick`, not the default. |
| 15 | **Prune source fences that duplicate a behaviour test** (host-hints.test.ts:166 regex-matches the call expression in app.ts, while :173 and :188 test `renderHostSlips` directly; that regex reddened all 3 OS on #149). | About 0 s of time; fewer false reds | Low, case by case | Medium (review about 50 gui files) |

**Not recommended:**
- **Moving the Windows and Ubuntu legs to nightly.** They are the cheapest legs (6 min) and caught real platform bugs: `RUNNER~1`, platform-registry, mcp-write-roots, SBPL bytes.
- **Blanket test retries.** 4 of the 9 flakes have a known root cause; fix them instead. If anything, keep `retry: 1` scoped to the 3 Chrome board files, and log every retry.

**Combined estimate.** #1 + #2 + #3 + #8 + #10 take PR time-to-green from about 18 min to **about 9 to 10 min**, and to **about 7 min** with #13. A kernel-only PR uses about 25 to 30 runner minutes instead of 67. The local full run goes from about 12.5 to about 3.3 min with #6. Two silent or deterministic test bugs get fixed (#4, #5). About 2,600 tests regain CI (#11).

**Hard rule kept.** sandbox-exec and attack files, SBPL and pin tables, contract-id pins (gnomon-contracts, 4 s), replay and divergence (m112-replay, click-verify) and honesty all stay in `test:gnomon` on all 3 OS for every PR the Gnomon path filter matches. Nothing above path-filters or defers them. The only deferrals are Chrome (#2), P12 depth (#3) and perf (#9).

---

## 5. Needs the founder's decision

1. **Path-filtering the Chrome board job and P12 (#2).** Kernel-only PRs would merge without the real-Chrome board run, and it would run on main and nightly instead.
2. **P12 depth on PRs (#3).** One run per engine instead of three.
3. **test:perf off generic PRs (#9).** G-LOG-04 and M3 are falsifiers.
4. **Local Chrome opt-in (#6) and where the 9 CI-skipped Chrome files run (#7).** Today they run only on dev Macs, and they are about 73% of local test time.
5. **Re-enabling ci.yml (#11).** It was disabled on 2026-02-04; were there reasons? paradigm, paradigm-mcp, warpline, sentinel and the typecheck have had no CI for 10 months.
6. **Making a check required.** No ruleset requires any status check, so "green" is convention. Making the reduced Gnomon set required would make the speed-up safe to rely on.
7. **mod-host I1 (F3).** Is the restart cap meant to leave the mod `down` after the 4th crash? Today it is neither running nor down after the 3rd. This needs a Builder and Aegis look; it may be a product bug, not only a test bug.

## Housekeeping notes

- origin/main's package-lock fails `npm ci` under npm 12.2.2 (`Invalid Version`). The 8.2.3 post-release lock in PR #163 fixes it.
- Pages "Release check" is red on every main push in this window.
- Local npm 12 makes pack-roundtrip and sec-01 fail on this Mac; CI's npm 11 passes. Expect 2 non-regression reds in every local full run until the npm-pack JSON parsing handles both versions.
- `paradigm_history` (op `validate`) was not recorded: the Paradigm MCP tools were not available in this agent's tool set.
