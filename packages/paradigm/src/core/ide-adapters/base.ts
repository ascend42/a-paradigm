/**
 * Base IDE Adapter
 * Shared functionality for generating IDE instruction files
 */

import * as os from 'os';
import type { ParadigmConfig } from '../paradigm-config.js';
import type { ParadigmFiles } from './types.js';
import { WARPLINE_BLOCK_TEXT } from './types.js';
import { CHECK_IDS } from '../enforcement/types.js';
import type { CheckId } from '../enforcement/types.js';
import { resolveAllChecks } from '../enforcement/loader.js';
import { singleWarplineBlock } from '../warpline-detect.js';

/**
 * Generate the header section
 */
export function generateHeader(projectName: string, ideName: string): string {
  const lines: string[] = [];
  lines.push(`# ${projectName} - Paradigm Context`);
  lines.push('');
  lines.push(`Generated for ${ideName} by Paradigm.`);
  lines.push('');
  return lines.join('\n');
}

/**
 * Generate overview section from config
 */
export function generateOverview(config: ParadigmConfig): string {
  const lines: string[] = [];
  
  if (config['agent-guidelines']?.overview) {
    lines.push('## Overview');
    lines.push('');
    lines.push(config['agent-guidelines'].overview);
    lines.push('');
  }
  
  if (config['agent-guidelines']?.['how-to-use']?.length) {
    lines.push('## How to Use Paradigm');
    lines.push('');
    for (const instruction of config['agent-guidelines']['how-to-use']) {
      lines.push(`- ${instruction}`);
    }
    lines.push('');
  }
  
  return lines.join('\n');
}

/**
 * Generate symbol system section
 */
export function generateSymbolSystem(config: ParadigmConfig): string {
  const lines: string[] = [];
  
  lines.push('## Symbol System');
  lines.push('');
  lines.push('Use these prefixes to reference project elements:');
  lines.push('');
  lines.push('| Symbol | Name | Description |');
  lines.push('|--------|------|-------------|');
  
  const symbolSystem = config['symbol-system'];
  if (symbolSystem) {
    for (const [prefix, def] of Object.entries(symbolSystem)) {
      lines.push(`| \`${prefix}\` | ${def.name} | ${def.description} |`);
    }
  }
  lines.push('');
  
  lines.push('See `.paradigm/specs/symbols.md` for complete reference.');
  lines.push('');
  
  return lines.join('\n');
}

/**
 * Generate logging rules section
 */
export function generateLoggingRules(config: ParadigmConfig): string {
  const lines: string[] = [];
  
  if (!config.logging?.enforce) {
    return '';
  }
  
  lines.push('## Paradigm Logging');
  lines.push('');
  lines.push('**IMPORTANT:** Use the Paradigm logger instead of raw console.log/print.');
  lines.push('');
  lines.push('```');
  lines.push('// Use this pattern:');
  lines.push('log.component(\'#login-handler\').info(\'Starting login\', { email });');
  lines.push('log.component(\'#database\').debug(\'Query executed\', { duration });');
  lines.push('log.gate(\'^authenticated\').warn(\'Access denied\', { userId });');
  lines.push('log.signal(\'!login-success\').info(\'User authenticated\');');
  lines.push('```');
  lines.push('');
  
  if (config.logging['symbol-mapping']) {
    lines.push('### Symbol Mapping by Directory');
    lines.push('');
    lines.push('| Directory | Symbol | Logger Method |');
    lines.push('|-----------|--------|---------------|');
    for (const [pattern, symbol] of Object.entries(config.logging['symbol-mapping'])) {
      const method = getLogMethodForSymbol(symbol);
      lines.push(`| \`${pattern}\` | \`${symbol}\` | \`log.${method}()\` |`);
    }
    lines.push('');
  }
  
  lines.push('See `.paradigm/specs/logger.md` for full specification.');
  lines.push('');
  
  return lines.join('\n');
}

/**
 * Get logger method for symbol type
 */
function getLogMethodForSymbol(symbol: string): string {
  const mapping: Record<string, string> = {
    '#': 'component',
    '^': 'gate',
    '!': 'signal',
    '$': 'flow',
    '~': 'aspect',
    // v1 backwards compat — all map to component() in v2
    '@': 'component',
    '%': 'component',
    '&': 'component',
  };
  return mapping[symbol] || 'raw';
}

/**
 * Generate probe protocol section.
 *
 * Reads the canonical `probe` key (see `templates/paradigm/config.yaml` and
 * `KNOWN_TOP_LEVEL_KEYS` in `core/config-schema.ts`). The legacy `scan`
 * shape was renamed during the Horizon→Paradigm migration (the old
 * `paradigm migrate --from-horizon` rewriter, removed in 8.3.0). Keeping the old `config.scan?.enabled`
 * read here meant the windsurf adapter's protocol section silently never
 * rendered for any project on a current-template config.
 */
export function generateProbeProtocol(config: ParadigmConfig): string {
  if (!config.probe?.enabled) {
    return '';
  }

  const lines: string[] = [];

  lines.push('## Paradigm Probe');
  lines.push('');
  lines.push('When the user says "**paradigm probe**" with an image:');
  lines.push('');
  lines.push('1. Analyze the image for UI elements');
  lines.push('2. Cross-reference with the probe index (`.paradigm/scan-index.json`, built by `paradigm reindex`)');
  lines.push('3. Return structured mapping of visual elements to code');
  lines.push('');
  lines.push('| Mode | Use Case |');
  lines.push('|------|----------|');
  lines.push('| `paradigm probe` | Map any image to code |');
  lines.push('| `paradigm probe ui` | Screenshot of running app |');
  lines.push('| `paradigm probe design` | Mockup - gap analysis |');
  lines.push('| `paradigm probe error` | Error screenshot |');
  lines.push('');
  lines.push('See `.paradigm/specs/probe.md` for full protocol.');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate conventions section
 */
export function generateConventions(config: ParadigmConfig): string {
  if (!config.conventions?.length) {
    return '';
  }
  
  const lines: string[] = [];
  
  lines.push('## Conventions');
  lines.push('');
  for (const convention of config.conventions) {
    lines.push(`- ${convention}`);
  }
  lines.push('');
  
  return lines.join('\n');
}

/**
 * Generate update rules section
 */
export function generateUpdateRules(config: ParadigmConfig): string {
  if (!config['agent-guidelines']?.['update-rules']?.length) {
    return '';
  }
  
  const lines: string[] = [];
  
  lines.push('## When to Update Paradigm Files');
  lines.push('');
  for (const rule of config['agent-guidelines']['update-rules']) {
    lines.push(`- ${rule}`);
  }
  lines.push('');
  
  return lines.join('\n');
}

/**
 * Generate commands reference section
 */
export function generateCommandsReference(): string {
  const lines: string[] = [];
  
  lines.push('## Paradigm Commands');
  lines.push('');
  lines.push('| Command | Description |');
  lines.push('|---------|-------------|');
  lines.push('| `paradigm init` | Initialize Paradigm in a project |');
  lines.push('| `paradigm sync` | Regenerate IDE instruction files |');
  lines.push('| `paradigm reindex` | Generate scan index |');
  lines.push('| `paradigm doctor` | Health check |');
  lines.push('| `paradigm status` | Show project status |');
  lines.push('| `paradigm watch` | Auto-sync on changes |');
  lines.push('');
  lines.push('Full reference: the MCP resource `paradigm://docs/commands`.');
  lines.push('');
  
  return lines.join('\n');
}

/**
 * Generate navigation section for AI exploration
 */
export function generateNavigationSection(_config: ParadigmConfig): string {
  const lines: string[] = [];

  lines.push('## Paradigm Navigation');
  lines.push('');
  lines.push('Before exploring this codebase:');
  lines.push('');
  lines.push('1. Read `.paradigm/navigator.yaml` for structure map');
  lines.push('2. Query by symbol - lookup paths directly');
  lines.push('3. Respect skip patterns (node_modules, dist, etc.)');
  lines.push('');
  lines.push('### Exploration Protocol');
  lines.push('');
  lines.push('**INSTEAD OF:** Broad exploration (expensive token usage)');
  lines.push('');
  lines.push('**DO THIS:**');
  lines.push('1. Read `.paradigm/navigator.yaml` for structure map');
  lines.push('2. Find relevant symbol → go to path');
  lines.push('3. Read only needed files');
  lines.push('');
  lines.push('### Task Recipes');
  lines.push('');
  lines.push('**Adding a feature:**');
  lines.push('1. Check `.paradigm/navigator.yaml` → `structure.features.paths`');
  lines.push('2. Read existing feature as template');
  lines.push('3. Create in same location');
  lines.push('');
  lines.push('**Modifying a component:**');
  lines.push('1. Look up symbol in `.paradigm/navigator.yaml` → `symbols`');
  lines.push('2. Go directly to the path');
  lines.push('3. Check `paradigm_ripple` for impact');
  lines.push('');
  lines.push('**Using MCP Tools:**');
  lines.push('- `paradigm_navigate({ intent: "find", target: "#checkout" })` - locate symbol');
  lines.push('- `paradigm_navigate({ intent: "explore", target: "auth" })` - browse area');
  lines.push('- `paradigm_navigate({ intent: "context", task: "add login" })` - task context');
  lines.push('');
  lines.push('### PM Governance (Before/After Tasks)');
  lines.push('');
  lines.push('| When | Tool | Purpose |');
  lines.push('|------|------|---------|');
  lines.push('| Starting any task | `paradigm_pm` (op `preflight`) | Get compliance plan, affected symbols, required checks |');
  lines.push('| Finishing any task | `paradigm_pm` (op `postflight`) | Check for violations: missing .purpose, missing gates |');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate terminal syntax guidance based on OS
 */
export function generateTerminalGuidance(): string {
  const platform = os.platform();
  const isWindows = platform === 'win32';
  const lines: string[] = [];

  lines.push('## Terminal Syntax');
  lines.push('');

  if (isWindows) {
    lines.push('This project runs on **Windows**. Use appropriate syntax:');
    lines.push('');
    lines.push('| Operation | Windows Syntax |');
    lines.push('|-----------|----------------|');
    lines.push('| Chain commands | `cmd1 ; cmd2` or `cmd1 && cmd2` (PowerShell) |');
    lines.push('| Path separator | `\\` (backslash) |');
    lines.push('| Environment vars | `$env:VAR` (PowerShell) or `%VAR%` (CMD) |');
    lines.push('| Null device | `$null` (PowerShell) or `NUL` (CMD) |');
    lines.push('| List files | `dir` or `Get-ChildItem` |');
    lines.push('| Remove files | `del` or `Remove-Item` |');
    lines.push('');
    lines.push('**IMPORTANT:** Do NOT use Unix-style commands like `rm`, `cat`, `grep` directly.');
  } else {
    const osName = platform === 'darwin' ? 'macOS' : 'Linux';
    lines.push(`This project runs on **${osName}**. Use appropriate syntax:`);
    lines.push('');
    lines.push('| Operation | Unix Syntax |');
    lines.push('|-----------|-------------|');
    lines.push('| Chain commands | `cmd1 && cmd2` (stop on error) or `cmd1 ; cmd2` (always continue) |');
    lines.push('| Path separator | `/` (forward slash) |');
    lines.push('| Environment vars | `$VAR` or `${VAR}` |');
    lines.push('| Null device | `/dev/null` |');
    lines.push('| List files | `ls` |');
    lines.push('| Remove files | `rm` |');
    lines.push('');
    lines.push('**IMPORTANT:** Do NOT use Windows-style commands like `dir`, `del`, or `%VAR%`.');
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Get OS information for agents
 */
export function getOsInfo(): { platform: string; isWindows: boolean; shell: string } {
  const platform = os.platform();
  const isWindows = platform === 'win32';
  const shell = isWindows ? 'PowerShell/CMD' : (platform === 'darwin' ? 'zsh/bash' : 'bash');
  return { platform, isWindows, shell };
}

/**
 * Generate commit convention section with Symbols: trailer protocol
 */
export function generateCommitConvention(): string {
  const lines: string[] = [];

  lines.push('## Commit Messages');
  lines.push('');
  lines.push('Use v2 symbols in commits for history tracking:');
  lines.push('');
  lines.push('### Format');
  lines.push('```');
  lines.push('type(#primary-symbol): short description');
  lines.push('');
  lines.push('- Detail with #component references');
  lines.push('- Gate changes: ^gate-name');
  lines.push('- Signals emitted: !signal-name');
  lines.push('');
  lines.push('Symbols: #symbol-a, #symbol-b, !signal-c');
  lines.push('```');
  lines.push('');
  lines.push('### Convention');
  lines.push('- **Subject**: `type(#symbol): description` — primary symbol in parens');
  lines.push('- **Body**: Reference affected symbols with prefixes (# $ ^ ! ~)');
  lines.push('- **Trailer**: `Symbols: #a, #b, !c` — machine-readable list of ALL affected symbols');
  lines.push('- The `Symbols:` trailer is read from git when history is asked for; the post-commit hook only passes it to linked tasks');
  lines.push('');
  lines.push('### Examples');
  lines.push('```');
  lines.push('feat(#payment-form): add Apple Pay support');
  lines.push('');
  lines.push('- Add #apple-pay-button component');
  lines.push('- Update $checkout-flow with new payment step');
  lines.push('- Emit !payment-method-added signal');
  lines.push('- Gate: ^authenticated required');
  lines.push('');
  lines.push('Symbols: #payment-form, #apple-pay-button, $checkout-flow, !payment-method-added');
  lines.push('```');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate MCP tool reference table (IDE-agnostic)
 */
export function generateMcpToolReference(): string {
  const lines: string[] = [];

  lines.push('## MCP Tools');
  lines.push('');
  lines.push('Paradigm provides MCP tools for token-efficient, always-fresh data. Prefer these over reading files directly.');
  lines.push('');
  lines.push('| Tool | Description | When to Use |');
  lines.push('|------|-------------|-------------|');
  lines.push('| `paradigm_status` | Project overview and symbol counts | Starting a session |');
  lines.push('| `paradigm_search` | Find symbols by name, description, or tags | Looking for symbols |');
  lines.push('| `paradigm_navigate` | Find code locations, explore areas, get task context | Locating code |');
  lines.push('| `paradigm_ripple` | Dependency and impact analysis | Before modifying symbols |');
  lines.push('| `paradigm_related` | Direct relationships for a symbol | Understanding connections |');
  lines.push('| `paradigm_gates_for_route` | Suggest gates for an API endpoint | Adding API routes |');
  lines.push('| `paradigm_wisdom` (op `context`) | Team preferences and antipatterns | Before implementing |');
  lines.push('| `paradigm_history` (op `fragility`) | Stability warnings for symbols | Before modifying fragile areas |');
  lines.push('| `paradigm_flow` (op `check`) | Validate flow definitions | Before/after implementing flows |');
  lines.push('| `paradigm_flow` (op `affected`) | Flows impacted by symbol changes | After modifying symbols |');
  lines.push('| `paradigm_test_fixtures` | Get test data for validation | Writing tests |');
  lines.push('| `paradigm_orchestrate_inline` | Multi-agent task planning | Complex tasks (3+ files) |');
  lines.push('| `paradigm_pm` (op `preflight`) | Pre-task compliance check | Starting any task |');
  lines.push('| `paradigm_pm` (op `postflight`) | Post-task violation detection | Finishing any task |');
  lines.push('| `paradigm_session` (op `recover`) | Load previous session breadcrumbs | Starting a new session |');
  lines.push('| `paradigm_session` (op `health`) | Check context window usage | Every 10-15 tool calls |');
  lines.push('| `paradigm_session` (op `handoff_prepare`) | Prepare session handoff summary | When context is high |');
  lines.push('| `paradigm_reindex` | Rebuild static index files | After modifying .purpose files |');
  lines.push('| `paradigm_session` (op `checkpoint`) | Save cognitive-transition checkpoint | Phase transitions |');
  lines.push('| `paradigm_session` (op `stats`) | Current session token usage | Checking budget |');
  lines.push('');
  lines.push('**Rule**: Use MCP tools for discovery and validation, file reads for implementation.');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate before/after task workflow protocol
 */
export function generateWorkflowProtocol(): string {
  const lines: string[] = [];

  lines.push('## Workflow Protocol');
  lines.push('');
  lines.push('### Before Each Task');
  lines.push('');
  lines.push('1. **Preflight**: Call `paradigm_pm` (op `preflight`) with your task description');
  lines.push('   - Returns affected symbols, ripple analysis, required agents');
  lines.push('2. **Impact check**: Call `paradigm_ripple` for any symbols you\'ll modify');
  lines.push('3. **Gate check**: Call `paradigm_gates_for_route` before adding API endpoints');
  lines.push('4. **Complex tasks** (3+ files, security + implementation): Call `paradigm_orchestrate_inline` with mode="plan"');
  lines.push('');
  lines.push('### After Each Task');
  lines.push('');
  lines.push('1. **Postflight**: Call `paradigm_pm` (op `postflight`) with modified files and symbols');
  lines.push('   - Checks for missing .purpose files, unregistered routes, uncaptured wisdom');
  lines.push('2. **Reindex**: Call `paradigm_reindex` to rebuild static index files');
  lines.push('3. **Validate flows**: Call `paradigm_flow` (op `check`) if you touched flow-related symbols');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate session recovery and handoff protocol
 */
export function generateHandoffProtocol(): string {
  const lines: string[] = [];

  lines.push('## Session Recovery & Handoff');
  lines.push('');
  lines.push('### Session Start (EVERY new session)');
  lines.push('');
  lines.push('Call `paradigm_session` (op `recover`) to load previous session breadcrumbs.');
  lines.push('Returns: symbols modified, files explored, recent actions, and suggestions.');
  lines.push('');
  lines.push('### Context Monitoring');
  lines.push('');
  lines.push('Call `paradigm_session` (op `health`) every 10-15 tool calls to track context usage.');
  lines.push('');
  lines.push('| Usage | Recommendation | Action |');
  lines.push('|-------|----------------|--------|');
  lines.push('| <50% | continue | Keep working |');
  lines.push('| 50-70% | consider-handoff | Plan handoff; prepare summary when ready |');
  lines.push('| 70-85% | handoff-recommended | Prepare handoff soon |');
  lines.push('| >85% | handoff-urgent | Handoff after current task |');
  lines.push('');
  lines.push('### Handoff Process');
  lines.push('');
  lines.push('1. Call `paradigm_session` (op `handoff_prepare`) with summary, next steps, and target agent');
  lines.push('2. User runs: `paradigm team handoff --to <agent> --summary "..."`');
  lines.push('3. New session accepts: `paradigm team accept <handoff-id>`');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate session checkpoint protocol section
 */
export function generateCheckpointProtocol(): string {
  const lines: string[] = [];

  lines.push('## Session Checkpoints');
  lines.push('');
  lines.push('**Auto-recovery**: Recovery data is automatically surfaced on your first Paradigm tool call — no action needed to receive it.');
  lines.push('');
  lines.push('Save checkpoints when transitioning between workflow phases to enable crash recovery:');
  lines.push('');
  lines.push('| Phase | Trigger | What to Capture |');
  lines.push('|-------|---------|-----------------|');
  lines.push('| `planning` | After reading requirements / before coding | Plan, approach, key decisions |');
  lines.push('| `implementing` | After starting code changes | Modified files, symbols touched, decisions made |');
  lines.push('| `validating` | After implementation, before tests/review | All modified files, test plan |');
  lines.push('| `complete` | Task finished | Summary, final file list |');
  lines.push('');
  lines.push('### Usage');
  lines.push('');
  // Compact example (T-2026-11-12-001: keeps the default AGENTS.md well under the always-on cap).
  lines.push('```');
  lines.push('paradigm_session({op:"checkpoint", phase: "implementing", context: "Adding JWT auth to /api/projects"})');
  lines.push('```');
  lines.push('');
  lines.push('`phase` + `context` are required; `modifiedFiles`, `symbolsTouched` and `decisions` are optional.');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate habits compliance section for AGENTS.md
 */
export function generateHabitsSection(files?: Pick<ParadigmFiles, 'present'>): string {
  const lines: string[] = [];

  lines.push('## Habits Compliance');
  lines.push('');
  lines.push('Paradigm tracks behavioral habits — repeatable practices that improve code quality.');
  lines.push('');
  lines.push("`paradigm_habits` is an on-demand tool. If it is not in your tool list, call `paradigm_tool_activate({feature:'habits'})` first (or persist it with `mcp.tools.enable: [habits]` in `.paradigm/config.yaml`).");
  lines.push('');
  lines.push('### When to Check Habits');
  lines.push('');
  lines.push('| Trigger | When | Tool |');
  lines.push('|---------|------|------|');
  lines.push('| `preflight` | Before starting implementation | `paradigm_habits({op:"check", trigger: "preflight" })` |');
  lines.push('| `postflight` | After completing implementation | `paradigm_habits({op:"check", trigger: "postflight" })` |');
  lines.push('| `on-stop` | Before ending a session | `paradigm_habits({op:"check", trigger: "on-stop" })` |');
  lines.push('');
  lines.push('### Key Habit Categories');
  lines.push('');
  lines.push('| Category | Examples |');
  lines.push('|----------|----------|');
  lines.push('| Discovery | Call `paradigm_ripple` before modifying symbols |');
  lines.push(files?.present?.portal === false
    ? '| Security | Declare gates for new routes (`paradigm_purpose`, op `portal_add_route`) |'
    : '| Security | Declare gates for new routes in portal.yaml |');
  lines.push('| Documentation | Update .purpose files for modified components |');
  lines.push('| Quality | Record lore for sessions modifying 3+ files |');
  lines.push('');
  lines.push('Use `paradigm_habits` (op `practice_context`) before modifying symbols to get habit-aware warnings.');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate lore recording section for AGENTS.md
 */
export function generateLoreSection(): string {
  const lines: string[] = [];

  lines.push('## Lore Recording');
  lines.push('');
  lines.push('Lore captures the project timeline — sessions, decisions, milestones, and incidents.');
  lines.push('');
  lines.push('### When to Record Lore');
  lines.push('');
  lines.push('| Type | When | Example |');
  lines.push('|------|------|---------|');
  lines.push('| `agent-session` | After modifying 3+ files | "Added JWT auth to /api/projects" |');
  lines.push('| `decision` | After making architectural choices | "Chose Redis over Memcached for caching" |');
  lines.push('| `milestone` | After completing a significant feature | "v2.0 migration complete" |');
  lines.push('| `incident` | After resolving a production issue | "Fixed OOM in payment worker" |');
  lines.push('');
  lines.push('### Recording');
  lines.push('');
  lines.push('```');
  lines.push('paradigm_lore({op:"record", ');
  lines.push('  type: "agent-session",');
  lines.push('  title: "Short description of work done",');
  lines.push('  summary: "Detailed summary of changes...",');
  lines.push('  symbols_touched: ["#component", "^gate"]');
  lines.push('})');
  lines.push('```');
  lines.push('');
  lines.push('Use `paradigm_lore` (op `timeline`) at session start for project history orientation.');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate llms.txt reference section for AGENTS.md
 */
export function generateLlmsTxtSection(): string {
  const lines: string[] = [];

  lines.push('## llms.txt');
  lines.push('');
  lines.push('This project provides an `llms.txt` file at the repository root — a plain-text summary');
  lines.push('of the project optimized for LLM consumption. It includes symbols, key files, flows,');
  lines.push('gates, and conventions.');
  lines.push('');
  lines.push('Regenerate with: `paradigm util sync-llms`');
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate workspace section for CLAUDE.md (only if workspace is configured)
 */
export function generateWorkspaceSection(files: ParadigmFiles): string {
  if (!files.workspace) return '';
  const ws = files.workspace;
  const siblings = ws.members.filter(m => m.name !== ws.currentMember);
  if (siblings.length === 0) return '';

  const lines: string[] = [];
  lines.push(`## Workspace: ${ws.name}`);
  lines.push('');
  lines.push('This project is part of a multi-project workspace.');
  lines.push('');
  lines.push('| Member | Role | Path |');
  lines.push('|--------|------|------|');
  for (const m of ws.members) {
    const tag = m.name === ws.currentMember ? ' **(this project)**' : '';
    lines.push(`| ${m.name}${tag} | ${m.role || '-'} | \`${m.path}\` |`);
  }
  lines.push('');
  lines.push('### Cross-Project Tools');
  lines.push('');
  lines.push('Use `includeWorkspace: true` when:');
  lines.push('- Modifying symbols consumed by sibling projects');
  lines.push('- Adding API endpoints or gates that siblings depend on');
  lines.push('- Investigating cross-project impact of changes');
  lines.push('');
  lines.push('| Tool | Workspace Parameter |');
  lines.push('|------|-------------------|');
  lines.push('| `paradigm_search` | `includeWorkspace: true` — search sibling indices |');
  lines.push('| `paradigm_ripple` | `includeWorkspace: true` — cross-project impact |');
  lines.push(files.present?.portal === false
    ? '| `paradigm_gates_for_route` | Automatic — learns from the portal files of sibling projects |'
    : '| `paradigm_gates_for_route` | Automatic — learns from sibling portal.yaml |');
  lines.push('| `paradigm_reindex` (scope `workspace`) | Rebuild all member indices |');
  lines.push('');
  lines.push('Cross-project symbols are prefixed: ' +
    siblings.map(s => `\`${s.name}/#symbol\``).join(', '));
  lines.push('');
  return lines.join('\n');
}

/**
 * Warpline block (T-2026-11-12-001): tells agents how to work in a project
 * versioned by Warpline. '' when Warpline is not detected, so no generated file
 * mentions it. Byte-stable (no config, no versions): safe in CLAUDE.md's
 * cacheable head. Ends with a blank line like the other sections.
 */
export function generateWarplineSection(files: ParadigmFiles): string {
  if (!files.warpline) return '';
  return `${WARPLINE_BLOCK_TEXT[files.warpline.mode]}\n`;
}

/**
 * Keep a Warpline block someone else wrote (`warpline init`, or a hand-edit)
 * when Paradigm regenerates a whole instruction file. Markers count only as
 * whole lines outside fenced code (#warpline-detect scanWarplineBlocks). When
 * both the existing file and the generated text carry exactly one well-formed
 * block, the existing block's text replaces the generated one (its line endings
 * converted to the generated file's); otherwise — no block, several blocks, or
 * malformed markers — the generated text wins. So a project without Warpline,
 * or with `integrations.warpline.guidance: off`, loses the block on sync: such
 * projects should run `warpline init --no-agent-guide` so Warpline does not
 * write it back.
 */
export function preserveWarplineBlock(existing: string | null | undefined, generated: string): string {
  if (!existing) return generated;
  const kept = singleWarplineBlock(existing);
  const fresh = singleWarplineBlock(generated);
  if (!kept || !fresh) return generated;
  let block = existing.slice(kept.start, kept.end).replace(/\r\n/g, '\n');
  if (generated.includes('\r\n')) block = block.replace(/\n/g, '\r\n');
  return generated.slice(0, fresh.start) + block + generated.slice(fresh.end);
}

/**
 * Generate footer section
 */
export function generateFooter(): string {
  const lines: string[] = [];
  
  lines.push('---');
  lines.push('');
  lines.push('## Reference Files');
  lines.push('');
  lines.push('- `.paradigm/specs/symbols.md` - Symbol system reference');
  lines.push('- `.paradigm/specs/logger.md` - Logging specification');
  lines.push('- `.paradigm/specs/probe.md` - Probe protocol');
  lines.push('- `paradigm://docs/commands` - CLI reference (MCP resource)');
  lines.push('- `.paradigm/docs/patterns.md` - Coding patterns');
  lines.push('- `.paradigm/docs/troubleshooting.md` - Common issues');
  lines.push('- `paradigm://prompts` - Pre-written task prompts (MCP resource)');
  lines.push('');
  lines.push('*Generated by Paradigm. Run `paradigm sync` to regenerate.*');
  
  return lines.join('\n');
}

/**
 * What each stop-hook check tests, written from the hook itself
 * (commands/hooks/scripts/paradigm-common.sh), not from the check id. Keys
 * must be ids the hook reads with `_check_severity "<id>"`
 * (enforcement-section.test.ts pins that). `graduation-tracking` has no entry:
 * it only records failures of graduated habits when another check fails, so
 * it is not something the hook blocks or warns "on".
 */
export const ENFORCEMENT_CHECK_LABELS: Partial<Record<CheckId, string>> = {
  'purpose-coverage': 'source changed and the .purpose that covers it was not',
  'purpose-exists': 'changed source directories no .purpose documents',
  'portal-gates': 'route code changed in a project with no portal.yaml',
  'aspect-anchors': 'aspect anchors naming files that do not exist',
  'purpose-freshness': '.purpose files covering changed source but not updated',
  'aspect-advisory': 'aspects that may need new anchors (compliance agent on the roster only)',
  'lore-required': '3+ changed source files and no lore entry (projects with .paradigm/lore/)',
  'habits-blocking': 'unmet blocking habits',
  'purpose-required-patterns': 'purpose-required directories with no .purpose',
  'drift-detection': 'drifted aspect anchors (compliance agent on the roster only)',
  'portal-compliance': 'gates used in code but not declared in portal.yaml, or the compliance check not running',
  'orchestration-required': 'large changes made without team orchestration',
};

/**
 * True of the hook at EVERY level, so the section never says "nothing blocks":
 * Check 14 blocks on a `guard` remediation whatever the level, and with no
 * resolvable CLI the hook cannot read the level at all, so it blocks ("CLI not
 * found") and runs each check at its built-in default.
 */
const ENFORCEMENT_ANY_LEVEL =
  'At any level: a `guard` remediation blocks until resolved or overridden (`paradigm override <id>`), ' +
  'and if the `paradigm` CLI cannot be found the hook cannot read this level, so it blocks and runs every check at its built-in default.';

/**
 * "Automatic Enforcement (Hooks)" section, written from the project's RESOLVED
 * enforcement level (preset plus per-check overrides), so the file never claims
 * the stop hook blocks when its checks are off. `files.enforcement` unset is
 * the default level `none`. Depends only on config.yaml, so it is byte-stable
 * across syncs and safe in CLAUDE.md's cacheable head. Always-on text: keep it
 * short.
 */
export function generateEnforcementSection(files: ParadigmFiles): string {
  const config = files.enforcement ?? {
    level: 'none' as const,
    checks: {},
    orchestration: { threshold: 3, detection: 'git-diff', exempt: [] },
  };
  const resolved = resolveAllChecks(config);
  // A generated file names a path only when the project has it (types.ts `present`).
  const hasPortal = files.present?.portal !== false;
  const hasLore = files.present?.lore !== false;
  const label = (id: CheckId): string | undefined => {
    if (!hasPortal && id === 'portal-gates') return 'route code changed in a project with no portal file';
    if (!hasPortal && id === 'portal-compliance') return 'gates used in code but not declared in a portal file, or the compliance check not running';
    // The lore check only runs in a project that has the lore folder: without it there is nothing to say.
    if (!hasLore && id === 'lore-required') return undefined;
    return ENFORCEMENT_CHECK_LABELS[id];
  };
  const named = CHECK_IDS.filter((id) => label(id) !== undefined);
  const blocking = named.filter((id) => resolved[id] === 'block');
  const warning = named.filter((id) => resolved[id] === 'warn');
  const overrides = Object.keys(config.checks).length;
  const levelText =
    `\`${config.level}\`` + (overrides > 0 ? ` with ${overrides} per-check override${overrides === 1 ? '' : 's'}` : '');
  const list = (ids: readonly CheckId[]): string => ids.map((id) => label(id)).join('; ');

  const lines: string[] = [];
  lines.push('## Automatic Enforcement (Hooks)');
  lines.push('');

  let stopRow: string;
  if (blocking.length === 0 && warning.length === 0) {
    lines.push(
      `Enforcement level: ${levelText}. This level's stop-hook checks are **off**. Turn them on with \`paradigm enforcement set <level>\` (\`minimal\`, \`balanced\` or \`strict\`).`,
    );
    stopRow = "This level's checks are off";
  } else if (blocking.length === 0) {
    lines.push(
      `Enforcement level: ${levelText}. This level's stop-hook checks **warn and do not block**. Raise it with \`paradigm enforcement set <level>\` (\`balanced\` or \`strict\`).`,
    );
    stopRow = `Warns on: ${list(warning)}`;
  } else {
    lines.push(
      `Enforcement level: ${levelText}. The stop hook **blocks once** for each new set of violations; the same set is advisory after that.`,
    );
    stopRow = `Blocks on: ${list(blocking)}` + (warning.length > 0 ? `. Warns on: ${list(warning)}` : '');
  }
  lines.push('');
  lines.push('| Hook | Behavior |');
  lines.push('|------|----------|');
  lines.push(`| **Stop** | ${stopRow} |`);
  lines.push('| **First source edit** | Adds the file\'s ledger slice (importers, traps, checks) and a team reminder to context — never blocks |');
  lines.push('| **Post-write** | Records each edited file for the Stop hook — prints nothing, never blocks |');
  lines.push('');
  if (blocking.length > 0) {
    lines.push(hasPortal
      ? '**If blocked:** Update .purpose files → update portal.yaml if needed → `paradigm_reindex` → finish'
      : '**If blocked:** Update .purpose files → declare gates for a new route (`paradigm_purpose`, op `portal_add_route`) → `paradigm_reindex` → finish');
    lines.push('');
  }
  lines.push(ENFORCEMENT_ANY_LEVEL);
  lines.push('');
  return lines.join('\n');
}
