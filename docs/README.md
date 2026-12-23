# Paradigm Documentation

Guides and command references for Paradigm.

## Documentation Hub

### Getting Started
- [Quick Start Guide](./guides/quick-start.md) - Complete setup walkthrough
- [MCP Setup Guide](./guides/mcp-setup.md) - Configure AI client integration
- [Migrating to 9.0](./guides/v9-migration.md) - What changes, the commands, backups, what was removed
- [Checks and the map](./guides/checks-and-the-map.md) - Obligations, the `@covers` tag, situations, verifies versus preserves
- [Briefs, receipts and notes](./guides/briefs-receipts-notes.md) - What an agent sees and when, and what it hands back
- [Agents](./guides/agents.md) - The six default agents and the bench

### Command Reference

**Setup & Configuration:**
- [`paradigm shift`](./guides/quick-start.md) - Initialize and configure Paradigm in your project
- [`paradigm sync`](./commands/sync.md) - Regenerate IDE instruction files
- [`paradigm migrate`](./commands/migrate.md) - Bring a project (or every project) up to the installed Paradigm, in one call
- [`paradigm mcp setup`](./commands/mcp-setup.md) - Configure MCP for AI clients

**Analysis & Safety:**
- [`paradigm refactor`](./commands/refactor.md) - The whole-project pass: assess, migrate on a branch, print what is left
- [`paradigm brief`](./commands/brief.md) - The brief an agent gets for a file
- [`paradigm relay`](./commands/relay.md) and [`paradigm receipt`](./commands/receipt.md) - What agents reported, and waiving a failed claim
- [`paradigm situation`](./commands/situation.md) - Recorded situations; confirm one at a terminal
- [`paradigm notebook`](./commands/notebook.md) and [`paradigm upkeep`](./commands/upkeep.md) - Notes with triggers, and rulings on them
- [`paradigm classroom rule`](./commands/classroom.md) - Your ruling, at a terminal, that lets a journal entry be promoted
- [`paradigm ripple`](./commands/ripple.md) - What a change to a symbol touches: edges, traps, checks, obligations
- [`paradigm docs check`](./commands/docs-check.md) - Names in docs that no longer exist
- [`paradigm trial`](./commands/trial.md) - Field trial of a branch build
- [`paradigm doctor`](./commands/doctor.md) - Run health checks on Paradigm setup

### Concepts & Patterns
- [Symbol System](../CLAUDE.md#symbol-system) - Understanding #, $, ^, !, ~ symbols
- [Paradigm Logger](../.paradigm/specs/logger.md) - Structured logging specification
- [Purpose Files](./guides/quick-start.md) - Feature and component context files

## Reading Order

**For new users:**
1. Start with [Quick Start Guide](./guides/quick-start.md)
2. Run `paradigm shift` to set up your project, then explore the command docs below
3. Understand [`paradigm sync`](./commands/sync.md) for keeping IDE files fresh

**For daily development:**
1. Use [`paradigm ripple`](./commands/ripple.md) to see what a change to a symbol affects and obliges
2. Run [`paradigm doctor`](./commands/doctor.md) when troubleshooting

**For advanced usage:**
1. [`paradigm mcp setup`](./commands/mcp-setup.md) - MCP for Cursor, Claude Desktop, Continue and Cline
2. [Symbol System](../CLAUDE.md#symbol-system) - Deep dive into Paradigm's structure

## Quick Command Lookup

| Command | Use Case | Frequency |
|---------|----------|-----------|
| `paradigm shift` | Initialize and configure new project | Once per project |
| `paradigm sync` | Update IDE files | After config changes |
| `paradigm ripple #symbol` | What a change to a symbol touches | When you want to ask; a file's brief brings the same on first read |
| `paradigm doctor` | Health check | When troubleshooting |
| `paradigm mcp setup --client <client>` | Add the MCP server to Cursor, Claude Desktop, Continue or Cline | Once per project or machine, depending on the client |

## Common Workflows

### New Project Setup
```bash
npm install -g @a-company/paradigm
cd your-project
paradigm shift
```

If you use Claude Code, also install the plugin. In Claude Code:

```
/plugin marketplace add ascend42/a-paradigm
/plugin install paradigm@a-paradigm
```

For Cursor, Claude Desktop, Continue or Cline, run `paradigm mcp setup --client <client>` instead (`cursor`, `claude-desktop`, `continue` or `cline`). `--client all` also configures Claude Code when it detects it, which duplicates the plugin's server. Compliance checks are off until you run `paradigm enforcement set <level>`.

### Before Refactoring
```bash
paradigm ripple "#feature-to-change"
# Review impact, then make changes
```

### After an Upgrade
```bash
paradigm doctor
```

## External Resources

- [Paradigm GitHub Repository](https://github.com/ascend42/a-paradigm)
- [Model Context Protocol](https://modelcontextprotocol.io)
- [Contributing Guide](../CONTRIBUTING.md)
- [Changelog](../CHANGELOG.md)

## Contributing to Docs

See [CONTRIBUTING.md](../CONTRIBUTING.md) for guidelines on improving documentation.

---

**Need help?** Open an issue on [GitHub](https://github.com/ascend42/a-paradigm/issues) or check the troubleshooting section in each command guide.
