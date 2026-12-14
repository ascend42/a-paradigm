# Paradigm Distribution

Paradigm ships through two channels. Each release publishes both at the same version.

## npm

The CLI is published to npm as `@a-company/paradigm`.

```bash
npm install -g @a-company/paradigm
cd your-project
paradigm shift
```

- It needs Node 24 or later.
- It bundles the MCP server (the `paradigm-mcp` command) and Sentinel (`sentinel`, `sentinel-mcp`). The `@a-company/paradigm-mcp` workspace package is private and is not published on its own.
- It pins an exact `@a-company/gnomon` version and provides the `gnomon` command. Gnomon is developed in [ascend42/a-gnomon](https://github.com/ascend42/a-gnomon).
- Some other packages, such as `@a-company/sentinel` and `@a-company/university`, are versioned on their own and published only when they change.

Check the published version with `npm view @a-company/paradigm version`.

## Claude Code plugin marketplace

This repo is also a Claude Code plugin marketplace (`.claude-plugin/marketplace.json`). The `paradigm` plugin in `plugins/paradigm/` adds the hooks, skills, agents and MCP server to every project.

```
/plugin marketplace add ascend42/a-paradigm
/plugin install paradigm@a-paradigm
```

The plugin version in `plugins/paradigm/.claude-plugin/plugin.json` matches the npm version.

## Other clients

For Cursor, Claude Desktop, Continue or Cline, install the npm package and run `paradigm mcp setup --client <client>`. See [docs/guides/mcp-setup.md](./docs/guides/mcp-setup.md).

## Releasing

Pre-publish checks and version bump rules are in [.paradigm/docs/publishing.md](./.paradigm/docs/publishing.md). Release notes go in [CHANGELOG.md](./CHANGELOG.md).
