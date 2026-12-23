# Publishing Guide

Pre-publish validation and version bump rules for the Paradigm monorepo.

---

## Pre-Publish Checks

The `scripts/pre-publish-check.mjs` script runs automatically via `prepublishOnly` and verifies:

| Check | What It Validates | Severity |
|-------|-------------------|----------|
| Build | All packages compile and bundle without errors | Error |
| Version consistency | `paradigm` and `paradigm-mcp` share same major.minor | Error |
| CHANGELOG | Entry exists for the current paradigm version | Warning |
| Plugin hooks.json | `plugins/paradigm/hooks.json` is valid JSON with a `hooks` object | Error |
| Doctor | `paradigm doctor --quiet` passes without errors | Warning |

### Running Manually

```bash
node scripts/pre-publish-check.mjs
```

### In CI

The script exits with code 1 on any error-level failures. Warnings don't fail the check but are reported.

---

## Version Bump Rules

| Package | When to Bump |
|---------|-------------|
| `@a-company/paradigm` | Every release (always bumps) |
| `@a-company/paradigm-mcp` | With the CLI. It is `private` and never published: it ships inside `@a-company/paradigm` |
| `@a-company/purpose-core`, `@a-company/premise-core` | When their source changes. Published before the CLI, in that order |
| `@a-company/sentinel` | Only on sentinel changes |
| `@a-company/university` | Only on university content changes |
| Lore packages | Only on lore changes |

### Convention

- `paradigm` and `paradigm-mcp` must always share the same major.minor version
- Patch versions may differ (paradigm-mcp may skip patches that don't affect it)

---

## Release Workflow

1. Make changes on a feature branch
2. Run `paradigm doctor` to check health
3. Update CHANGELOG.md with a versioned heading `[X.Y.Z] - YYYY-MM-DD`
4. Bump versions in the affected package.json files
5. Run `npm run build` to verify all packages build
6. Run `node scripts/pre-publish-check.mjs` to validate
7. Bump `plugins/paradigm/.claude-plugin/plugin.json` to the same version as `@a-company/paradigm`, in the same commit
8. Commit, push, merge to main. Publish only what is public on `main`
9. Publish each changed package from its own folder, with a command that checks the version first. Do not use `npm run publish:all`: it publishes every workspace package that is not yet on npm. The exact steps for a release are in `docs/release/`, for example `docs/release/9.0-publish.md`
10. Install the published version into an empty folder and run `npm audit --omit=dev`. Expect 0 vulnerabilities

---

## CHANGELOG Convention

- **Main branch**: No `[Unreleased]` section. Every push to main is a release
- **Feature branches**: a long branch may carry the next version's heading marked "in progress", as `feat/paradigm-9` does. The date is set at release
- Format: [Keep a Changelog](https://keepachangelog.com/) with sections: Added, Changed, Fixed, Security
