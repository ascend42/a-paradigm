# @a-company/paradigm-mcp

MCP (Model Context Protocol) server for Paradigm. Exposes symbols, gates, flows, and analysis tools to AI assistants like Claude.

## Features

- **Resources**: Query symbols, gates, flows, and project health
- **Tools**: search, what a change touches, related symbols, lore, notes, agents
- **Technology Agnostic**: Works with any language/framework
- **Standard Protocol**: Compatible with any MCP client

## Installation

The server is not published on its own. It ships inside `@a-company/paradigm` as the `paradigm-mcp` bin:

```bash
npm install -g @a-company/paradigm
```

## Usage

### With Claude Desktop

Add to your Claude Desktop configuration:

```json
{
  "mcpServers": {
    "paradigm": {
      "command": "npx",
      "args": ["--package=@a-company/paradigm", "paradigm-mcp"],
      "cwd": "/path/to/your/project"
    }
  }
}
```

### Resources

| URI | Description |
|-----|-------------|
| `paradigm://symbols` | All symbols with counts |
| `paradigm://symbol/{symbol}` | Single symbol details |
| `paradigm://symbols/type/{type}` | Symbols by type |
| `paradigm://gates` | All gates from portal.yaml |
| `paradigm://flows` | All flow definitions |

### Tools

The server lists 32 grouped tools by default. More load on demand through `paradigm_tool_activate`. A grouped tool takes an `op`: `paradigm_lore({op:'record'})`.

| Tool | Description |
|------|-------------|
| `paradigm_status` | The project in one screen |
| `paradigm_search`, `paradigm_navigate` | Find symbols and where they live |
| `paradigm_ripple` | What a change to a symbol touches: edges, traps, checks and obligations. It never says a symbol is safe |
| `paradigm_related` | Symbols connected to a symbol |
| `paradigm_gates_for_route` | The gates for a route |
| `paradigm_purpose`, `paradigm_reindex` | Update a `.purpose` entry, then rebuild the index, the brief index and the map |
| `paradigm_lore`, `paradigm_decision` | Record what happened, and why |
| `paradigm_notebook` | Notes for an agent. Op `add` needs a trigger that matches something |
| `paradigm_agent` | Ops `list` and `get` return a definition's purpose, judges, observe, writes, tier and model, roster or bench, and where its file lives. Op `prompt` returns the role text |
| `paradigm_orchestrate_inline` | Plan a team run and get each role's prompt |

A per-op tool name from before 7.13 (the family name with the op joined on by an underscore) and a tool or op 9.0 removed (`paradigm_assessment`, `paradigm_graduation`, `paradigm_agent` op `expertise`, the learning ops of `paradigm_ambient`) are not callable. The call returns an error that names what to use instead, or says nothing replaces it.

### Orchestration

```javascript
// Plan: which roles, in which stages
paradigm_orchestrate_inline({ task: "Build #payment-system with Stripe integration", mode: "plan" })

// Execute: the prompt for each stage, ready for the client's agent tool
paradigm_orchestrate_inline({ task: "Build #payment-system with Stripe integration", mode: "execute" })
```

A role is chosen by the medium of the work, from what each definition says it can judge. There are no expertise or confidence scores. Each roster agent ends its reply with a receipt, which a hook reads. See `paradigm://guidance/briefs-and-receipts` and `paradigm://guidance/orchestration`.

### Guidance

`paradigm://guidance` lists the on-demand topics. `paradigm://guidance/{topic}` returns one, for example `mcp-workflow`, `briefs-and-receipts`, `navigation` or `troubleshooting`.

## License

MIT
