# paradigm doctor

Run health checks on your Paradigm setup to verify everything is configured correctly.

## Overview

Validates your Paradigm installation, checks for missing files, verifies configuration, and suggests fixes for any issues found.

## What It Does

**Checks:**
- ✅ `.paradigm/` directory structure
- ✅ `config.yaml` validity (parseable YAML)
- ✅ Specification files (logger.md, symbols.md, probe.md)
- ✅ Documentation directories (docs/, prompts/)
- ✅ Scan index freshness (<24 hours)
- ✅ IDE instruction files
- ✅ Context files (.premise, .purpose)

**Reports:**
- ✓ OK - File exists and valid
- ⚠ Warning - File exists but has issues
- ✗ Error - Critical problem
- ○ Missing - File not found

**Suggests fixes:**
- `paradigm shift --force` - Regenerate structure
- `paradigm reindex` - Update scan index
- `paradigm sync` - Regenerate IDE files
- `paradigm migrate` - Update to latest version

## Why You Need It

**Verify setup:**
- After `paradigm shift` - Confirm everything created
- After updates - Ensure compatibility
- Before onboarding - Validate team setup

**Troubleshooting:**
- MCP not working - Check basic setup
- IDE instructions not loading - Verify files exist
- Unknown errors - Start with doctor

**Maintenance:**
- Periodic health checks
- CI/CD validation
- Pre-deployment verification

## When to Run It

### ✅ Run after:
- **`paradigm shift`** - Verify setup succeeded
- **`paradigm migrate`** - Confirm the migration worked
- **Problems** - First troubleshooting step
- **Team onboarding** - Validate new setup

### 🔄 Periodic:
- **Weekly** - During active development
- **Before releases** - Deployment checklist
- **After major changes** - Structure validation

### ⏩ Fast operation:
- Runs in ~50-200ms
- No side effects

## Usage

```bash
# Run health checks
paradigm doctor

# No arguments needed
```

## Output

```
🩺 Paradigm Doctor

Checking Paradigm setup...

  ✓ .paradigm/                     Directory exists
  ✓ .paradigm/config.yaml          Valid YAML
  ✓ .paradigm/specs/logger.md      Present
  ✓ .paradigm/specs/symbols.md     Present
  ✓ .paradigm/specs/probe.md       Present
  ✓ .paradigm/docs/                Directory exists
  ✓ .paradigm/prompts/             Directory exists
  ○ .paradigm/scan-index.json      Not generated
    └─ Fix: paradigm reindex
  ✓ .cursor/rules                  Present (cursor)
  ✓ .premise                       Present
  ✓ .purpose                       Present

1 missing found.

Run the suggested commands to fix issues.
```

## Check Details

### Directory Structure
```
✓ .paradigm/                 Core directory exists
✓ .paradigm/docs/            Documentation present
✓ .paradigm/prompts/         Task templates present
```

### Configuration
```
✓ .paradigm/config.yaml      Valid YAML, parseable
  or
✗ .paradigm/config.yaml      Invalid YAML: [error details]
    └─ Fix: Check YAML syntax
```

### Specifications
```
✓ .paradigm/specs/logger.md    Present
✓ .paradigm/specs/symbols.md   Present
✓ .paradigm/specs/probe.md     Present
  or
○ .paradigm/specs/probe.md      Spec file not found
    └─ Fix: paradigm migrate
```

### Scan Index
```
✓ .paradigm/scan-index.json    Fresh (2 hours old)
  or
⚠ .paradigm/scan-index.json    Stale (48 hours old)
    └─ Fix: paradigm reindex
  or
○ .paradigm/scan-index.json    Not generated
    └─ Fix: paradigm reindex
```

### IDE Files
```
✓ .cursor/rules                Present (cursor)
  or
○ CLAUDE.md                    Not generated for claude
    └─ Fix: paradigm sync
```

### Context Files
```
✓ .premise                     Present
✓ .purpose                     Present
  or
⚠ .purpose                     Root .purpose not found
    └─ Fix: paradigm shift
```

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | All checks passed |
| 1 | Errors or warnings found |

## Integration with Other Commands

**Standard verification:**
```bash
# After setup
paradigm shift --quick
paradigm doctor  # Verify

# After updates
paradigm migrate
paradigm doctor  # Confirm
```

**Troubleshooting workflow:**
```bash
# Something's wrong
paradigm doctor  # Check setup

# Follow fix suggestions
paradigm reindex  # If scan-index stale
paradigm sync   # If IDE files missing

# Verify fix
paradigm doctor
```

## Common Workflows

### After Initial Setup
```bash
paradigm shift --quick
paradigm doctor
# Expect: All checks pass
```

### Fixing Issues
```bash
paradigm doctor
# Output shows 3 issues

# Apply fixes
paradigm reindex
paradigm sync
paradigm migrate

# Verify
paradigm doctor
# Expect: All checks pass
```

### CI/CD Health Check
```bash
#!/bin/bash
# ci-health-check.sh

paradigm doctor
if [ $? -ne 0 ]; then
  echo "❌ Paradigm health check failed"
  exit 1
fi

echo "✅ Paradigm healthy"
```

### Pre-Deployment
```bash
# Check before deploying
paradigm doctor
paradigm status

# All green? Deploy.
```

## Tips & Gotchas

**Pro tips:**
- Run after any setup command
- First step in troubleshooting
- Add to CI/CD pipelines
- Fast, no side effects - run liberally
- Follow suggested fixes in order

**Watch out for:**
- Legacy `.paradigm` file (not directory) - needs migration
- Stale scan index - regenerate with `paradigm reindex`
- Missing specs after upgrade - run `paradigm migrate`
- IDE files for wrong IDE - run `paradigm sync [ide]`

## Issue Categories

### ✓ OK (Green)
Everything working correctly. No action needed.

### ⚠ Warning (Yellow)
Non-critical issues:
- Stale scan index (>24 hours)
- Legacy file format
- Optional files missing

Action: Follow suggestions when convenient.

### ✗ Error (Red)
Critical problems:
- Invalid YAML syntax
- Corrupted configuration
- Missing required files

Action: Fix immediately.

### ○ Missing (Gray)
Files not generated yet:
- Scan index not created
- IDE files not synced
- Optional features not initialized

Action: Run suggested command.

## Examples

**Example 1: Fresh setup verification**
```bash
paradigm shift --quick
paradigm doctor

# Expected: All checks pass
```

**Example 2: After team clone**
```bash
git clone repo
cd repo
npm install
paradigm doctor

# May show: scan-index missing (optional)
# Action: paradigm reindex (if needed)
```

**Example 3: Fixing stale index**
```bash
paradigm doctor
# Output: ⚠ scan-index.json Stale (48 hours old)

paradigm reindex
paradigm doctor
# Output: ✓ scan-index.json Fresh (0 hours old)
```

**Example 4: Migration check**
```bash
paradigm doctor
# Output: ⚠ Legacy .paradigm file found

paradigm migrate
paradigm doctor
# Output: ✓ All checks pass
```

## Issue Resolution

### "No .paradigm/ directory found"
```bash
paradigm shift
```

### "Invalid YAML in config.yaml"
```bash
# Check syntax
cat .paradigm/config.yaml | yaml-lint

# Or regenerate
paradigm shift --force
```

### "Scan index stale"
```bash
paradigm reindex
```

### "IDE files missing"
```bash
paradigm sync
# or for specific IDE
paradigm sync cursor
```

### "Spec files missing"
```bash
paradigm migrate
```

### "Legacy .paradigm file"
```bash
paradigm migrate
```

## What Doctor Doesn't Check

**Not checked:**
- `.purpose` file contents (use `paradigm lint`)
- `portal.yaml` validity (use `paradigm portal validate`)
- Symbol references (use `paradigm status`)
- Code quality
- Git state

**Use other tools:**
- `paradigm lint` - Purpose file validation
- `paradigm portal validate` - Portal syntax
- `paradigm status` - Symbol health

## Performance

- **Speed:** 50-200ms
- **No side effects** - Read-only checks
- **Safe** - Can run anytime

## Troubleshooting

**Problem: "Doctor says all OK but MCP not working"**
- Solution: Run `paradigm mcp status`, not covered by doctor

**Problem: "Doctor passes but IDE not loading rules"**
- Solution: Restart IDE, check IDE-specific config

**Problem: "False positives about missing files"**
- Solution: Some files are optional (scan-index, portal.yaml)

**Problem: "Doctor hangs"**
- Solution: Check for filesystem permissions issues

## See Also

- [`paradigm shift`](../guides/quick-start.md) - Set up Paradigm in a project
- [`paradigm sync`](./sync.md) - Regenerate IDE files
- `paradigm reindex` - Rebuild the scan index
- [`paradigm migrate`](./migrate.md) - The one call after an upgrade (doctor's `Paradigm version` row says when it is needed)
- `paradigm lint` - Validate purpose files
- [`paradigm mcp status`](./mcp-setup.md#checking-mcp-status) - Check MCP config
