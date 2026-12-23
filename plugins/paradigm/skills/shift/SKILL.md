---
name: shift
description: Full one-command Paradigm setup. Initializes the project, writes the six-agent roster, builds the index, generates the instruction files and runs doctor. Use when a user wants complete setup in one step, says "paradigm shift", "set up everything", or "full paradigm setup".
disable-model-invocation: true
allowed-tools: Read, Write, Bash, Glob, Grep
---

# Paradigm Shift — Full Setup

You are running the complete Paradigm setup for this project. This is the
"do everything" command that takes a bare project to fully configured.

## Step 1: Pre-flight Check

Call `paradigm_status` to check what already exists:
- If fully configured (symbols found, CLAUDE.md exists), ask the user if they
  want to re-run anyway (this will overwrite CLAUDE.md and rescan)
- If partially configured, note what's missing and proceed
- If not configured at all, proceed with full setup

## Step 2: Run Paradigm Shift

Execute the full setup via Bash:

```bash
npx @a-company/paradigm shift
```

This single command runs:
1. `paradigm init` — creates `.paradigm/` directory structure
2. `paradigm team init` — writes the default roster of six agents (builder, tester, reviewer, security, designer, architect) and suggests others for the project type
3. `paradigm index` — scans codebase and builds symbol index
4. `paradigm sync` — generates CLAUDE.md and other IDE files
5. `paradigm doctor` — runs health check

Monitor the output for any errors or warnings.

## Step 3: Verify Results

After shift completes, call `paradigm_status` and report:

1. **Initialization**: `.paradigm/` directory created with config, specs, docs
2. **Symbol Index**: How many symbols discovered (by type)
3. **CLAUDE.md**: a short generated Paradigm section (at most 2,500 characters); the rest of the file is the project's own
4. **Hooks**: Whether hooks were mentioned in the output
5. **Health**: Any issues from the doctor check

## Step 4: Post-Setup Recommendations

Based on the project state, recommend next steps:

**If routes were detected but no portal.yaml**:
- "Your project has API routes. Create `portal.yaml` with authorization gates."
- Offer to help: "Want me to run `paradigm_gates_for_route` for your endpoints?"

**If no .purpose files cover key directories**:
- "Some source directories need `.purpose` files for full compliance."
- List the uncovered directories
- Offer to create them

**If the project is large (many symbols)**:
- "Your project has X symbols. Consider defining `$flows` for multi-step processes, each with a situation: a concrete case and its expected result."

**For any project, as the next step**:
- "Say `paradigm refactor quick` for a first read of what the ledger claims and what is held. It reads only."

**If this is a new project**:
- "Your project is ready. As you build features, I'll help maintain `.purpose`
  files. The stop hook's checks are off by default; turn them on with
  `paradigm enforcement set <level>` (`minimal`, `balanced` or `strict`)."

## Step 5: Lore Setup

Check if `.paradigm/lore/` exists. If not, create the directory structure:

```bash
mkdir -p .paradigm/lore/entries
```

Tell the user lore tracking is now set up. The stop hook asks for a lore entry
when 3+ source files are modified in a session only if the `lore-required`
check is on (it is off at the default enforcement level `none`).

## Error Handling

- If `npx` fails, check if Node.js >= 24 is installed
- If `paradigm shift` fails mid-way, read the error and help fix it
- If specific steps fail (e.g., scan finds nothing), note it but continue
- Always run doctor at the end even if earlier steps had issues
