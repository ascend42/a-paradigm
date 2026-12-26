/**
 * Paradigm CLI - Unified command-line interface
 */

import { Command } from 'commander';
import { hardenGitEnv } from '../../paradigm-mcp/src/utils/safe-git.js';
import chalk from 'chalk';
import { createRequire } from 'node:module';
import { registerUtilCommands } from './commands/util/index.js';
import { ENFORCEMENT_SET_DESCRIPTION } from './core/enforcement/types.js';
import { vocabularyHelp } from './commands/refactor/vocabulary.js';

const require = createRequire(import.meta.url);
const { version: VERSION } = require('../package.json');

// Every git child this CLI starts, from any module: no fsmonitor program from the repository's config, no pager, no optional locks (#safe-git).
hardenGitEnv();

const program = new Command();

// ASCII art banner
const banner = `
${chalk.magenta('╔═╗')}${chalk.cyan('┌─┐┬─┐┌─┐┌┬┐┬ ┌─┐┌┬┐')}
${chalk.magenta('╠═╝')}${chalk.cyan('├─┤├┬┘├─┤ │││ ├─┐│││')}
${chalk.magenta('╩  ')}${chalk.cyan('┴ ┴┴└─┴ ┴─┴┘┴ └─┘┴ ┴')} ${chalk.gray(`v${VERSION}`)}
`;

program
  .name('paradigm')
  .description('Unified developer tools ecosystem')
  .version(VERSION)
  .addHelpText('before', banner);

// v6.6.5 (A2): when a `--port` (or any option) is declared on BOTH a parent
// command and its subcommand, Commander otherwise resolves the parent's
// default ahead of the subcommand's parsed value (e.g. `university serve
// --port 4000` → '3839'). enablePositionalOptions() makes the subcommand's
// own option win. Applied program-globally so every parent+sub `--port`
// pairing (university serve, portal watch, lore serve, docs serve, symphony
// serve, unified serve) parses its own value. See spec §A2.
program.enablePositionalOptions();

// v6.0.4 — one-time migration notice for cohort C (projects with ~aspects
// but no compliance archetype on the roster). preAction fires before any
// subcommand action; commander short-circuits before this for --version /
// --help, so those invocations stay quiet.
//
// Read-only commands (core/command-policy.ts) write nothing: the notice is
// printed to stderr and the acknowledgement waits for a write command or
// `paradigm notices ack`. The `notices` commands handle notices themselves.
program.hook('preAction', async (_thisCommand, actionCommand) => {
  try {
    const { commandPath, isReadOnlyInvocation } = await import('./core/command-policy.js');
    const cmdPath = commandPath(actionCommand);
    if (cmdPath === 'notices' || cmdPath.startsWith('notices ')) return;
    // The home folder is never a project (#project-root): ~/.paradigm is the
    // machine home, so nothing project-scoped is checked or written there.
    const { isUserHomeDir } = await import('../../paradigm-mcp/src/utils/project-root.js');
    if (isUserHomeDir(process.cwd())) return;
    const { checkAndEmitMigrationNotices } = await import('./core/migration-notices.js');
    await checkAndEmitMigrationNotices(process.cwd(), { readOnly: isReadOnlyInvocation(actionCommand) });
  } catch {
    // Never let migration-notice machinery interfere with command execution.
  }
});

// paradigm init
program
  .command('init')
  .description('Initialize Paradigm in the current project')
  .option('-f, --force', 'Overwrite existing files')
  .option('--name <name>', 'Project name')
  .option('--ide <ide>', 'Target IDE: cursor, copilot, windsurf, claude')
  .option('--stack <stack>', 'Stack preset (e.g., nextjs, fastapi, swift-ios). Auto-detected if omitted.')
  .option('--migrate', 'Output migration prompt for existing IDE files')
  .option('--quick', 'Non-interactive mode with smart defaults')
  .option('--dry-run', 'Show what would be created without creating')
  .action(async (options) => {
    const { initCommand } = await import('./commands/init.js');
    await initCommand(options);
  });

// paradigm shift - one command to rule them all
program
  .command('shift')
  .description('Full project setup in one command (init + team init + scan + sync all IDEs + doctor)')
  .option('-f, --force', 'Reinitialize even if already setup')
  .option('-q, --quick', 'Skip slow operations (scan)')
  .option('--verify', 'Run health checks after setup')
  .option('--ide <ide>', 'Target specific IDE instead of all')
  .option('--configure-models', 'Force model configuration prompts for team agents')
  .option('--stack <stack>', 'Stack preset (e.g., nextjs, fastapi, swift-ios). Auto-detected if omitted.')
  .option('--workspace <name>', 'Create or join a multi-project workspace with this name (creates ../.paradigm-workspace)')
  .option('--workspace-path <path>', 'Custom workspace file location (default: ../.paradigm-workspace)')
  .option('--no-prompt', 'Skip interactive prompts (e.g., compliance-archetype nomination)')
  .action(async (options) => {
    const { shiftCommand } = await import('./commands/shift.js');
    await shiftCommand(options);
  });

// paradigm presets - list available stack presets
program
  .command('presets')
  .description('List available stack presets for paradigm init/shift')
  .option('-d, --discipline <discipline>', 'Filter by discipline (e.g., fullstack, api, mobile)')
  .action(async (options) => {
    const { listStackPresets } = await import('./core/discipline.js');
    const chalk = (await import('chalk')).default;
    const presets = listStackPresets(options.discipline);

    if (presets.length === 0) {
      console.log(chalk.yellow(`\n  No presets found${options.discipline ? ` for discipline: ${options.discipline}` : ''}\n`));
      return;
    }

    console.log(chalk.blue('\n  Available Stack Presets\n'));
    console.log(chalk.gray('  Use with: paradigm init --stack <id> or paradigm shift --stack <id>\n'));

    // Group by discipline
    const byDiscipline = new Map<string, typeof presets>();
    for (const preset of presets) {
      const group = byDiscipline.get(preset.discipline) || [];
      group.push(preset);
      byDiscipline.set(preset.discipline, group);
    }

    for (const [discipline, group] of byDiscipline) {
      console.log(chalk.white(`  ${discipline}`));
      for (const preset of group) {
        console.log(chalk.cyan(`    ${preset.id.padEnd(20)}`) + chalk.gray(preset.name));
      }
      console.log('');
    }

    console.log(chalk.gray(`  ${presets.length} presets available. Auto-detected when --stack is omitted.\n`));
  });

// paradigm event emit — fire-and-forget event for hook integration
const eventCmd = program
  .command('event')
  .description('Ambient event stream commands');

eventCmd
  .command('emit')
  .description('Emit an event to the ambient event stream (fast, for hook integration)')
  .requiredOption('--type <type>', 'Event type (e.g., file-modified, compliance-violation)')
  .requiredOption('--source <source>', 'Event source (e.g., post-write-hook, stop-hook)')
  .option('--path <path>', 'File path (if applicable)')
  .option('--symbols <symbols...>', 'Paradigm symbols referenced')
  .option('--context <context>', 'Brief context snippet')
  .option('--severity <severity>', 'Severity: info, warning, error, critical')
  .action(async (options) => {
    const { eventEmitCommand } = await import('./commands/event.js');
    await eventEmitCommand(options);
  });

// paradigm setup
program
  .command('setup [path]')
  .description('(Deprecated) Legacy setup wizard — use `paradigm shift`')
  .option('-y, --yes', 'Accept all defaults (non-interactive)')
  .option('-f, --force', 'Overwrite existing .paradigm config')
  .action(async (path, options) => {
    const { setupCommand } = await import('./commands/setup.js');
    await setupCommand(path, options);
  });

// paradigm status
program
  .command('status')
  .alias('st')
  .description('Show project status and symbol counts')
  .action(async () => {
    const { statusCommand } = await import('./commands/status.js');
    await statusCommand();
  });

// paradigm notices — list (read-only) and acknowledge one-time migration notices
const noticesCmd = program
  .command('notices')
  .description('List pending one-time notices (read-only); `notices ack <id>` silences one')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { noticesListCommand } = await import('./commands/notices.js');
    await noticesListCommand(options);
  });

noticesCmd
  .command('ack <id>')
  .description('Acknowledge a notice so it stops printing (id from `paradigm notices`, or "all")')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { noticesAckCommand } = await import('./commands/notices.js');
    await noticesAckCommand(id, options);
  });

// paradigm purpose <command>
const purposeCmd = program
  .command('purpose')
  .description('Purpose-related commands');

purposeCmd
  .command('remember [path]')
  .description('Aggregate and display purpose context')
  .action(async (path = '.') => {
    const { purposeRememberCommand } = await import('./commands/purpose/remember.js');
    await purposeRememberCommand(path);
  });

purposeCmd
  .command('validate [path]')
  .description('Validate purpose files')
  .action(async (path = '.') => {
    const { purposeValidateCommand } = await import('./commands/purpose/validate.js');
    await purposeValidateCommand(path);
  });

purposeCmd
  .command('coverage [dirs...]')
  .description('Is each directory covered? Own .purpose, or an ancestor that documents it; stubs never count')
  .option('--json', 'Print the coverage records as JSON')
  .option('--root <dir>', 'Project root the directories are relative to (default: cwd)')
  .option('--require-own', 'Count a directory as covered only by its own .purpose')
  .option('--queue', 'File uncovered directories as one purpose-coverage task (deduped; writes no files in the tree)')
  .option('--source <text>', 'Who found the gap, for the task text')
  .action(async (dirs: string[] = [], opts: { json?: boolean; root?: string; requireOwn?: boolean; queue?: boolean; source?: string }) => {
    const { purposeCoverageCommand } = await import('./commands/purpose/coverage.js');
    await purposeCoverageCommand(dirs, opts);
  });

// paradigm portal <command>
const portalCmd = program
  .command('portal')
  .description('Portal-related commands');

portalCmd
  .command('validate [path]')
  .description('Validate portal.yaml configuration')
  .action(async (path = './portal.yaml') => {
    const { gateValidateCommand } = await import('./commands/portal/validate.js');
    await gateValidateCommand(path);
  });

portalCmd
  .command('check')
  .description('Check portal gate implementation compliance (declared vs used)')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { portalCheckCommand } = await import('./commands/portal-check.js');
    await portalCheckCommand(options);
  });

portalCmd
  .command('test [path]')
  .description('Test portals and generate test files')
  .option('--generate', 'Generate test files from portal.yaml')
  .option('--portal <portalId>', 'Test specific portal')
  .option('--component', 'Validate component access')
  .option('--framework <framework>', 'Test framework (jest, vitest, mocha)', 'jest')
  .option('--output <dir>', 'Output directory for generated tests', 'tests/portals')
  .action(async (path, options) => {
    const { gateTestCommand } = await import('./commands/portal/test.js');
    await gateTestCommand(path, options);
  });

portalCmd
  .command('watch [path]')
  .alias('w')
  .description('Launch the Portal Viewer - real-time visualization dashboard')
  .option('-p, --port <port>', 'WebSocket port for SDK connections', '42196')
  .option('-u, --ui-port <port>', 'HTTP port for UI', '42195')
  .option('-c, --config <path>', 'Path to portal.yaml config')
  .option('--no-open', 'Do not auto-open browser')
  .action(async (path, options) => {
    const { portalWatchCommand } = await import('./commands/portal/watch.js');
    await portalWatchCommand(path, options);
  });

portalCmd
  .command('report <session>')
  .description('Generate a report from a session file')
  .option('-f, --format <format>', 'Output format: json, markdown, slack, discord', 'markdown')
  .option('-o, --output <path>', 'Output file path')
  .action(async (session, options) => {
    const { portalReportCommand } = await import('./commands/portal/watch.js');
    await portalReportCommand(session, options);
  });

portalCmd
  .command('export [path]')
  .description('Export portal configuration in json, csv, or markdown format')
  .option('-f, --format <format>', 'Output format: json, csv, markdown', 'json')
  .option('-o, --output <path>', 'Output file path')
  .option('-c, --config <path>', 'Path to portal.yaml')
  .action(async (path, options) => {
    const { portalExportCommand } = await import('./commands/portal/watch.js');
    await portalExportCommand(path, options);
  });

// paradigm premise <command>
const premiseCmd = program
  .command('premise')
  .description('Premise-related commands');

premiseCmd
  .command('aggregate [path]')
  .description('Aggregate all sources into symbol index')
  .action(async (path = '.') => {
    const { premiseAggregateCommand } = await import('./commands/premise/aggregate.js');
    await premiseAggregateCommand(path);
  });

premiseCmd
  .command('snapshot <name>')
  .description('Create a timeline snapshot')
  .option('-d, --description <desc>', 'Snapshot description')
  .action(async (name, options) => {
    const { premiseSnapshotCommand } = await import('./commands/premise/snapshot.js');
    await premiseSnapshotCommand(name, options.description);
  });

// paradigm sync
program
  .command('sync [ide]')
  .description('Generate IDE instruction files from .paradigm/ config (no [ide]: the targets already in the project, or all shift targets when none)')
  .option('--all', 'Sync all supported IDEs')
  .option('-f, --force', 'Overwrite existing files')
  .option('--mcp', 'Generate MCP configuration (default: true)')
  .option('--no-mcp', 'Skip MCP configuration generation')
  .option('--nested', 'Generate nested CLAUDE.md files for directories with .purpose')
  .action(async (ide, options) => {
    const { syncCommand } = await import('./commands/sync.js');
    await syncCommand(ide, options);
  });

// paradigm index — deprecated alias of `paradigm reindex` (8.3.0)
program
  .command('index [path]')
  .description('(Deprecated) Alias of `paradigm reindex`')
  .option('--json', 'Output the rebuild summary as JSON')
  .option('-q, --quiet', 'Suppress output')
  .action(async (path, options) => {
    const { indexAliasCommand } = await import('./commands/reindex/index.js');
    await indexAliasCommand(path, options);
  });

// paradigm reindex — the CLI form of the MCP tool paradigm_reindex
program
  .command('reindex [path]')
  .description('Rebuild the symbol index (scan-index.json, navigator.yaml, flow index) from .purpose files and portal.yaml')
  .option('--json', 'Output the rebuild summary as JSON')
  .option('-q, --quiet', 'Suppress output')
  .action(async (path, options) => {
    const { reindexCommand } = await import('./commands/reindex/index.js');
    await reindexCommand(path, options);
  });

// paradigm migrate
const migrateCmd = program
  .command('migrate')
  .description('Bring this project up to the installed CLI: pending steps, instruction files, hooks, reindex (one call)')
  .option('--dry-run', 'Print exactly what would change; write nothing')
  .option('--apply', 'Apply without prompting')
  .option('-f, --force', 'Re-run previously applied migrations')
  .option('--only <ids...>', 'Run specific migrations by ID')
  .option('--category <cat>', 'Run migrations in a category (directory, config, template, hook, schema, format, agent, docs)')
  .option('--no-sync', 'Skip the follow-ups (instruction files, reindex)')
  .option('--allow-wider-permissions', 'Also replace retired permission entries whose new form lets Claude do more (without it they are left and listed)')
  .option('--list', 'List all migrations and their status')
  .option('--status', 'Pending steps and worklist counts (read-only)')
  .option('--worklist', 'Print what is left for a person or an agent, grouped by kind')
  .option('--next <n>', 'With --worklist: a prompt-ready batch of the first <n> items')
  .option('--home', 'Run the home-scope steps against ~/.paradigm (dry run unless --apply)')
  .option('--all', 'Every Paradigm project this machine knows (dry run unless --apply). Never writes the home: that is --home')
  .option('--root <dir>', 'The project to migrate (default: the current folder). With --all: also look for projects under <dir>, two levels deep (repeatable)', (dir: string, list: string[] = []) => [...list, dir])
  .option('--allow-dirty', 'With --all --apply: also migrate a project with uncommitted tracked changes')
  .option('--branch', 'Work on a new branch paradigm/migrate-<version> (the default under --all --apply)')
  .option('--no-branch', 'With --all --apply: stay on the current branch')
  .option('--commit', 'With --all --apply: one commit per changed project (never pushes)')
  .option('--json', 'Print one JSON document')
  .option('--refuse-default-branch', 'Refuse to apply on the default branch', false)
  .option('--refresh-status', 'Rewrite the SessionStart status cache', false)
  .option('-v, --verbose', 'Show detailed output')
  .action(async (options) => {
    const { migrateCommand } = await import('./commands/migrate/index.js');
    await migrateCommand(options);
  });

// paradigm migrate decisions — v6.0 decision-store consolidation (hidden)
migrateCmd
  .command('decisions', { hidden: true })
  .description('v6.0: consolidate wisdom-decisions + lore-decisions into .paradigm/decisions/')
  .option('--dry-run', 'Preview migration without writes')
  .option('--json', 'Emit JSON summary')
  .action(async (options) => {
    const { migrateDecisionsCommand } = await import('./commands/migrate-decisions.js');
    await migrateDecisionsCommand(options);
  });

// paradigm migrate learning-stores — 7.12.0 learning-store consolidation
migrateCmd
  .command('learning-stores')
  .description('7.12.0: migrate legacy wisdom decisions, drop "Work completed" nominations, flag stale habits (backs up first)')
  .option('--dry-run', 'Print the per-step plan without writing anything')
  .option('--apply', 'Also move habits that reference removed University paths into the backup')
  .option('--json', 'Emit the result as JSON')
  .option('--scopes', 'Scoped learning: copy your own legacy repo rows to your user home (dry run unless --apply)')
  .option('--yes', 'With --scopes: answer the confirm prompts with yes')
  .action(async (options) => {
    if (options.scopes) {
      const { migrateLearningScopesCommand } = await import('./commands/migrate-learning-scopes.js');
      await migrateLearningScopesCommand({ apply: options.apply, yes: options.yes, json: options.json });
      return;
    }
    const { migrateLearningStoresCommand } = await import('./commands/migrate-learning-stores.js');
    await migrateLearningStoresCommand(options);
  });

// paradigm lint
program
  .command('lint [path]')
  .description('Validate .purpose files for schema errors')
  .option('-f, --fix', 'Auto-fix issues where possible')
  .option('-s, --strict', 'Fail on warnings (not just errors)')
  .option('-q, --quiet', 'Suppress output except errors')
  .option('--json', 'Output as JSON')
  .option('--auto-populate', 'Scan for undocumented source dirs and suggest .purpose entries (use with --fix to write)')
  .action(async (path, options) => {
    const { lintCommand } = await import('./commands/lint.js');
    await lintCommand(path, options);
  });

// paradigm cost
program
  .command('cost [path]')
  .description('Show the size of the project Paradigm files in estimated tokens (characters / 3.5). Sizes only: it does not measure what a session loads')
  .option('-d, --detailed', 'List the five largest .purpose files')
  .option('--json', 'Output as JSON')
  .action(async (path, options) => {
    const { costCommand } = await import('./commands/cost.js');
    await costCommand(path, options);
  });

// paradigm explain-files
program
  .command('explain-files')
  .alias('files')
  .description('Explain all Paradigm config and generated files')
  .action(async () => {
    const { explainFilesCommand } = await import('./commands/explain-files.js');
    await explainFilesCommand();
  });

// paradigm scan <subcommand>
const scanCmd = program
  .command('scan')
  .description('Visual discovery and auto-generation commands');

scanCmd
  .command('auto [path]')
  .description('Auto-generate .purpose files from code analysis')
  .option('-n, --dry-run', 'Show what would be generated without writing')
  .option('-f, --force', 'Overwrite existing .purpose files')
  .option('--json', 'Output as JSON')
  .option('--init', 'Full project initialization: generate .purpose files + portal.yaml')
  .action(async (path, options) => {
    const { autoScanCommand } = await import('./commands/scan/auto.js');
    await autoScanCommand(path, options);
  });

// Default scan action (show help)
scanCmd
  .action(() => {
    console.log('\nUsage: paradigm scan <command>\n');
    console.log('Commands:');
    console.log('  auto [path]  Auto-generate .purpose files from code analysis');
    console.log('\nRun `paradigm scan auto --help` for options.\n');
  });

// paradigm memory <subcommand>  (Memory Steward A2, TD-2026-09-19-110)
const memoryCmd = program
  .command('memory')
  .description('Curate the native Claude Code memory store (review / prune / route / merge / pin)');

memoryCmd
  .command('review')
  .description('Scan native memory and print a batched hygiene digest (refreshes advisory remediations)')
  .option('-p, --project <path>', 'Project root (defaults to cwd)')
  .option('-i, --interactive', 'Prompt to apply each finding')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { reviewCommand } = await import('./commands/memory/index.js');
    await reviewCommand(options);
  });

memoryCmd
  .command('prune <id>')
  .description('Archive a flagged native-memory entry (by digest id)')
  .option('-p, --project <path>', 'Project root (defaults to cwd)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { pruneCommand } = await import('./commands/memory/index.js');
    await pruneCommand(id, options);
  });

memoryCmd
  .command('route <id>')
  .description('Route an entry to a typed home, then archive it (--to habits|decisions|task|lore)')
  .requiredOption('--to <target>', 'Destination: habits | decisions | task | lore')
  .option('-p, --project <path>', 'Project root (defaults to cwd)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { routeCommand } = await import('./commands/memory/index.js');
    await routeCommand(id, options);
  });

memoryCmd
  .command('merge <ids...>')
  .description('Merge near-duplicate entries (same cluster) into the first id; archive the rest')
  .option('-p, --project <path>', 'Project root (defaults to cwd)')
  .option('--json', 'Output as JSON')
  .action(async (ids, options) => {
    const { mergeCommand } = await import('./commands/memory/index.js');
    await mergeCommand(ids, options);
  });

memoryCmd
  .command('pin <id>')
  .description('Pin a durable entry so future reviews down-rank it')
  .option('-p, --project <path>', 'Project root (defaults to cwd)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { pinCommand } = await import('./commands/memory/index.js');
    await pinCommand(id, options);
  });

memoryCmd
  .command('sync')
  .description('Advisory report on leaning MEMORY.md: dedup + strictly-guarded demote of stale leaf blocks (writes nothing without --write)')
  .option('-p, --project <path>', 'Project root (defaults to cwd)')
  .option('--projection', 'Opt in to a compact, deduped curated projection block (OFF by default)')
  .option('--write', 'Back up + atomically write the lean MEMORY.md (default: advisory report only)')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { syncCommand } = await import('./commands/memory/index.js');
    await syncCommand(options);
  });

memoryCmd.action(() => {
  memoryCmd.outputHelp();
});

// paradigm brain <subcommand>  (Paradigm Brain MVP 7.14.0, TD-2026-09-29-204)
const brainCmd = program
  .command('brain')
  .description('Structure for a personal folder: scan, private zones, topic suggestions (nothing leaves this Mac)');

const brainTarget = (c: Command) =>
  c.option('-f, --folder <path>', 'Folder the brain was created for')
    .option('-b, --brain <id>', 'Brain id')
    .option('--json', 'Output as JSON');

brainCmd
  .command('init <folder>')
  .description('Allow-list a folder, lock private zones, and scan it (never writes inside the folder)')
  .option('--workspace <file>', '.paradigm-workspace file for links from notes to code')
  .option('--no-open', "Don't open Paradigm Platform afterwards")
  .option('--json', 'Output as JSON')
  .action(async (folder, options) => {
    const { initCommand } = await import('./commands/brain/index.js');
    await initCommand(folder, options);
  });

brainTarget(brainCmd.command('scan').description('Refresh the index and report link health (read-only on your files)'))
  .action(async (options) => {
    const { scanCommand } = await import('./commands/brain/index.js');
    await scanCommand(options);
  });

brainTarget(brainCmd.command('suggest').description('Show the next topic suggestions (up to 10, folders first)'))
  .option('--limit <n>', 'How many (max 10)')
  .action(async (options) => {
    const { suggestCommand } = await import('./commands/brain/index.js');
    await suggestCommand(options);
  });

brainTarget(brainCmd.command('confirm <id>').description('Keep a suggestion (or --reject / --skip it)'))
  .option('--reject', 'Not right')
  .option('--skip', 'Decide later')
  .action(async (id, options) => {
    const { confirmCommand } = await import('./commands/brain/index.js');
    await confirmCommand(id, options);
  });

brainTarget(brainCmd.command('status').description('Show brains, locked zones, sharing and what left this Mac'))
  .option('--acceptance', 'Show suggestion acceptance')
  .action(async (options) => {
    const { statusCommand } = await import('./commands/brain/index.js');
    await statusCommand(options);
  });

brainTarget(brainCmd.command('share <pattern>').description('Let agents see names/headings of matching files (asks for confirmation)'))
  .action(async (pattern, options) => {
    const { shareCommand } = await import('./commands/brain/index.js');
    await shareCommand(pattern, options);
  });

brainTarget(brainCmd.command('unshare <pattern>').description('Stop sharing a pattern'))
  .action(async (pattern, options) => {
    const { unshareCommand } = await import('./commands/brain/index.js');
    await unshareCommand(pattern, options);
  });

brainTarget(brainCmd.command('access <mode>').description('Agent access: off | metadata (asks for confirmation)'))
  .action(async (mode, options) => {
    const { accessCommand } = await import('./commands/brain/index.js');
    await accessCommand(mode, options);
  });

brainTarget(brainCmd.command('suggestions <mode>').description('Suggestions: auto | on | off (auto turns off below 60% acceptance)'))
  .action(async (mode, options) => {
    const { suggestionsFlagCommand } = await import('./commands/brain/index.js');
    await suggestionsFlagCommand(mode, options);
  });

brainTarget(brainCmd.command('purge').description('Forget this folder (your files are not touched)'))
  .option('-y, --yes', 'Do not ask')
  .option('--forget-log', 'Also delete the record of what left this computer (normally archived and kept)')
  .action(async (options) => {
    const { purgeCommand } = await import('./commands/brain/index.js');
    await purgeCommand(options);
  });

brainTarget(brainCmd.command('egress').description('What left this computer'))
  .option('--limit <n>', 'Rows to show (default 20)')
  .action(async (options) => {
    const { egressCommand } = await import('./commands/brain/index.js');
    await egressCommand(options);
  });

brainCmd.action(() => {
  brainCmd.outputHelp();
});

// paradigm flow <subcommand>
const flowCmd = program
  .command('flow')
  .description('Flow management commands');

flowCmd
  .command('diagram <flowId>')
  .description('Generate Mermaid diagram for a flow')
  .option('-o, --output <path>', 'Output file path')
  .action(async (flowId, options) => {
    const { flowDiagramCommand } = await import('./commands/flow.js');
    await flowDiagramCommand(flowId, options);
  });

flowCmd.action(() => {
  flowCmd.outputHelp();
});

// paradigm team <subcommand>
const teamCmd = program
  .command('team')
  .description('Multi-agent orchestration commands');

teamCmd
  .command('init [path]')
  .description('Initialize team configuration with default agents')
  .option('-f, --force', 'Overwrite existing configuration')
  .option('--configure-models', 'Force model configuration prompts')
  .option('--no-configure-models', 'Skip model configuration')
  .option('--json', 'Output as JSON')
  .action(async (path, options) => {
    const { teamInitCommand } = await import('./commands/team/index.js');
    await teamInitCommand(path, {
      ...options,
      configureModels: options.configureModels,
      noConfigureModels: options.configureModels === false,
    });
  });

teamCmd
  .command('status [path]')
  .description('Show current team status')
  .option('--running', 'Show only running orchestrations')
  .option('--id <id>', 'Show specific orchestration')
  .option('--json', 'Output as JSON')
  .action(async (path, options) => {
    const { teamStatusCommand } = await import('./commands/team/index.js');
    await teamStatusCommand(path, options);
  });

teamCmd
  .command('handoff [path]')
  .description('Hand off current task to another agent')
  .requiredOption('-t, --to <agent>', 'Target agent name')
  .option('-s, --summary <text>', 'Summary of what was done')
  .option('--json', 'Output as JSON')
  .action(async (path, options) => {
    const { teamHandoffCommand } = await import('./commands/team/index.js');
    await teamHandoffCommand(path, options);
  });

teamCmd
  .command('accept [handoff-id] [path]')
  .description('Accept a pending handoff')
  .option('-n, --note <text>', 'Acceptance note')
  .option('--json', 'Output as JSON')
  .action(async (handoffId, path, options) => {
    const { teamAcceptCommand } = await import('./commands/team/index.js');
    await teamAcceptCommand(handoffId, path, options);
  });

teamCmd
  .command('check [path]')
  .description('Check for conflicts and team health issues')
  .option('--json', 'Output as JSON')
  .action(async (path, options) => {
    const { teamCheckCommand } = await import('./commands/team/index.js');
    await teamCheckCommand(path, options);
  });

teamCmd
  .command('history [path]')
  .description('Show full activity log')
  .option('-l, --limit <number>', 'Number of entries to show', '50')
  .option('--json', 'Output as JSON')
  .action(async (path, options) => {
    const { teamHistoryCommand } = await import('./commands/team/index.js');
    await teamHistoryCommand(path, { ...options, limit: parseInt(options.limit) });
  });

teamCmd
  .command('reset [path]')
  .description('Reset team state for fresh start')
  .option('-f, --force', 'Force reset even with pending work')
  .option('--json', 'Output as JSON')
  .action(async (path, options) => {
    const { teamResetCommand } = await import('./commands/team/index.js');
    await teamResetCommand(path, options);
  });

// paradigm team spawn <agent>
teamCmd
  .command('spawn <agent> [path]')
  .description('Spawn an AI agent to work on a task')
  .requiredOption('-t, --task <task>', 'Task for the agent to perform')
  .option('-m, --model <model>', 'Model to use: fable, opus, sonnet, haiku')
  .option('-p, --provider <provider>', 'Provider: auto, claude, claude-code, claude-cli, manual')
  .option('--budget <budget>', 'Budget limits (e.g., "tokens=100000,cost=2")')
  .option('--timeout <ms>', 'Timeout in milliseconds')
  .option('--checkpoint', 'Pause for approval before writes/deletes')
  .option('--allow-commands', 'Let API-run agents use run_command this run, without asking (not saved)')
  .option('--no-allow-commands', 'Do not offer run_command to API-run agents this run')
  .option('-q, --quiet', 'Suppress output')
  .option('--json', 'Output as JSON')
  .action(async (agent, path, options) => {
    const { teamSpawnCommand } = await import('./commands/team/spawn.js');
    await teamSpawnCommand(agent, path, options);
  });

// paradigm team orchestrate <task>
teamCmd
  .command('orchestrate <task> [path]')
  .description('Orchestrate a multi-agent task')
  .option('--solo', 'Run in solo mode (single Claude)')
  .option('--faceted', 'Run in faceted mode (multi-agent, default)')
  .option('--compare', 'Run both modes and compare results')
  .option('--background', 'Run in background mode (returns immediately)')
  .option('--notify <methods>', 'Notification methods: bell,desktop,file,webhook (default: bell)')
  .option('-m, --model <model>', 'Orchestrator model: fable, opus, sonnet, haiku')
  .option('-p, --provider <provider>', 'Provider: auto, claude, claude-code, claude-cli, manual')
  .option('--budget <budget>', 'Budget limits (e.g., "tokens=500000,cost=5")')
  .option('--checkpoint', 'Pause for approval between agents')
  .option('--live', 'Stream agent output live')
  .option('--pm', 'Enable PM governance (compliance checks before/after)')
  .option('--allow-commands', 'Let API-run agents use run_command this run, without asking (not saved)')
  .option('--no-allow-commands', 'Do not offer run_command to API-run agents this run')
  .option('-q, --quiet', 'Suppress output')
  .option('--json', 'Output as JSON')
  .action(async (task, path, options) => {
    const { teamOrchestrateCommand } = await import('./commands/team/orchestrate.js');
    await teamOrchestrateCommand(task, path, options);
  });

// paradigm team diff <orchestration-id>
teamCmd
  .command('diff <orchestration-id> [path]')
  .description('Show diff of changes from a completed orchestration')
  .option('--full', 'Show full file contents')
  .option('--json', 'Output as JSON')
  .action(async (orchestrationId, path, options) => {
    const { teamDiffCommand } = await import('./commands/team/diff.js');
    await teamDiffCommand(orchestrationId, path, options);
  });

// paradigm team accept-orch <orchestration-id>
teamCmd
  .command('accept-orch <orchestration-id> [path]')
  .description('Accept orchestration changes')
  .option('-n, --note <text>', 'Acceptance note')
  .option('--json', 'Output as JSON')
  .action(async (orchestrationId, path, options) => {
    const { teamAcceptOrchestrationCommand } = await import('./commands/team/accept-orchestration.js');
    await teamAcceptOrchestrationCommand(orchestrationId, path, options);
  });

// paradigm team reject-orch <orchestration-id>
teamCmd
  .command('reject-orch <orchestration-id> [path]')
  .description('Reject orchestration changes')
  .option('-r, --reason <text>', 'Rejection reason')
  .option('--cleanup', 'Delete created files')
  .option('--json', 'Output as JSON')
  .action(async (orchestrationId, path, options) => {
    const { teamRejectOrchestrationCommand } = await import('./commands/team/accept-orchestration.js');
    await teamRejectOrchestrationCommand(orchestrationId, path, options);
  });

// paradigm team cost
teamCmd
  .command('cost [path]')
  .description('Show cost summary for orchestrations')
  .option('--from <date>', 'From date (ISO format)')
  .option('--to <date>', 'To date (ISO format)')
  .option('--days <n>', 'Last N days')
  .option('-d, --detailed', 'Show detailed breakdown')
  .option('--json', 'Output as JSON')
  .action(async (path, options) => {
    const { teamCostCommand } = await import('./commands/team/cost.js');
    await teamCostCommand(path, options);
  });

// paradigm team export
teamCmd
  .command('export [path]')
  .description('Export orchestration data')
  .option('-f, --format <format>', 'Output format: json, csv', 'json')
  .option('--from <date>', 'From date (ISO format)')
  .option('--to <date>', 'To date (ISO format)')
  .option('-o, --output <file>', 'Output file path')
  .action(async (path, options) => {
    const { teamExportCommand } = await import('./commands/team/export.js');
    await teamExportCommand(path, options);
  });

// paradigm team providers
teamCmd
  .command('providers [path]')
  .description('Show available agent providers and their status')
  .option('--set <provider>', 'Set preferred provider: auto, claude, claude-code, claude-cli, manual')
  .option('--json', 'Output as JSON')
  .action(async (path, options) => {
    const { teamProvidersCommand } = await import('./commands/team/providers.js');
    await teamProvidersCommand(path, options);
  });

// paradigm team models
teamCmd
  .command('models [path]')
  .description('Configure or view agent model assignments')
  .option('--refresh', 'Refresh model cache from environment')
  .option('--json', 'Output as JSON')
  .action(async (path, options) => {
    const { teamModelsCommand } = await import('./commands/team/index.js');
    await teamModelsCommand(path, options);
  });

// paradigm team agents <subcommand>
const agentsCmd = teamCmd
  .command('agents')
  .description('Agent management commands');

agentsCmd
  .command('suggest <task>')
  .description('Suggest agents for a task based on triggers')
  .option('--json', 'Output as JSON')
  .action(async (task, options) => {
    const { agentsSuggestCommand } = await import('./commands/team/agents-suggest.js');
    await agentsSuggestCommand(task, options);
  });

// Default agents action (help)
agentsCmd
  .action(() => {
    console.log('\nUsage: paradigm team agents <command>\n');
    console.log('Commands:');
    console.log('  suggest <task>  Suggest agents for a task based on triggers');
    console.log('\nRun `paradigm team agents suggest --help` for options.\n');
  });

// Default team action (show status)
teamCmd
  .action(async () => {
    const { teamStatusCommand } = await import('./commands/team/index.js');
    await teamStatusCommand(undefined, {});
  });

// paradigm plugin <command>
const pluginCmd = program
  .command('plugin')
  .description('Plugin management commands');

pluginCmd
  .command('check')
  .description('Check for updates to installed Claude Code plugins')
  .option('-u, --update', 'Pull latest changes for all stale marketplace clones')
  .action(async (options) => {
    const { pluginCheckCommand } = await import('./commands/plugin/check.js');
    await pluginCheckCommand(options);
  });

// Default plugin action (check)
pluginCmd
  .action(async () => {
    const { pluginCheckCommand } = await import('./commands/plugin/check.js');
    await pluginCheckCommand({});
  });

// paradigm workspace <subcommand>
const workspaceCmd = program
  .command('workspace')
  .description('Multi-project workspace commands');

workspaceCmd
  .command('init')
  .description('Create a .paradigm-workspace file from sibling projects')
  .option('-n, --name <name>', 'Workspace name (default: directory name)')
  .option('-f, --force', 'Overwrite existing workspace file')
  .action(async (options) => {
    const { workspaceInitCommand } = await import('./commands/workspace/index.js');
    await workspaceInitCommand(options);
  });

workspaceCmd
  .command('status')
  .description('Show workspace member status and symbol counts')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { workspaceStatusCommand } = await import('./commands/workspace/index.js');
    await workspaceStatusCommand(options);
  });

workspaceCmd
  .command('reindex')
  .description('Rebuild scan-index.json for all workspace members')
  .option('-q, --quiet', 'Suppress progress output')
  .action(async (options) => {
    const { workspaceReindexCommand } = await import('./commands/workspace/index.js');
    await workspaceReindexCommand(options);
  });

// Default workspace action (show status)
workspaceCmd
  .action(async () => {
    const { workspaceStatusCommand } = await import('./commands/workspace/index.js');
    await workspaceStatusCommand({});
  });

// paradigm doctor
program
  .command('doctor')
  .description('Health check - validate Paradigm setup')
  .option('--context', 'Run only context audit checks (CLAUDE.md quality)')
  .option('--explain', 'Include human-readable gap narrations explaining each issue and how to fix it')
  .option('--json', 'Print every check and the full ledger report as JSON')
  .action(async (options) => {
    const { doctorCommand } = await import('./commands/doctor/index.js');
    await doctorCommand(options);
  });

// paradigm integrity
program
  .command('integrity')
  .description('Symbol integrity check — broken refs, duplicates, orphans, missing anchors')
  .option('--json', 'Output machine-readable JSON')
  .action(async (options) => {
    const { integrityCommand } = await import('./commands/integrity.js');
    await integrityCommand(options);
  });

// paradigm review
program
  .command('review')
  .description('Automated two-stage review pipeline — spec compliance + code quality')
  .option('--pr <number>', 'Review a PR via gh CLI')
  .option('--ci', 'Exit 1 on blocking findings')
  .option('--deep', 'Include code quality checks (eval, secrets, console.log)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (options) => {
    const { reviewCommand } = await import('./commands/review/index.js');
    await reviewCommand(options);
  });

// paradigm task <subcommand> — human-facing task CLI (#task-cli, local-only)
const taskCmd = program
  .command('task')
  .description('Capture and triage tasks from the terminal (local-only facilitation skin over the task store)');

taskCmd
  .command('add [blurb...]')
  .description('Add a task (no quotes needed). Prints the new id on the first line.')
  .option('-p, --priority <pri>', 'Priority: high | medium | low (default medium)')
  .option('-t, --tag <tag>', 'Tag (repeatable)', (v: string, acc: string[]) => { acc.push(v); return acc; }, [] as string[])
  .option('--start', 'Create then move straight to in-progress')
  .option('--from-thread', 'Import thread.md loose ends as tasks (explicit, never auto-clears)')
  .option('--project <path>', 'Project root (default cwd)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (blurb, options) => {
    const { taskAddCommand } = await import('./commands/task/index.js');
    await taskAddCommand(blurb || [], options);
  });

taskCmd
  .command('ls [status]')
  .description('List tasks: active (default) | open | done | shelved | all')
  .option('-p, --priority <pri>', 'Filter by priority')
  .option('-t, --tag <tag>', 'Filter by tag')
  .option('-n, --limit <n>', 'Max rows (default 20)')
  .option('--mine', 'Only tasks claimed by you')
  .option('--board', 'Rich run-DAG board (reuses the captain board)')
  .option('--project <path>', 'Project root (default cwd)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (status, options) => {
    const { taskLsCommand } = await import('./commands/task/index.js');
    await taskLsCommand(status, options);
  });

taskCmd
  .command('start <ref>')
  .description('Move a task to in-progress (ref: @last | full id | 004 | fuzzy blurb)')
  .option('--project <path>', 'Project root (default cwd)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (ref, options) => {
    const { taskStartCommand } = await import('./commands/task/index.js');
    await taskStartCommand(ref, options);
  });

taskCmd
  .command('done <ref>')
  .description('Complete a task (closes the learning loop). Symbol-tagged tasks print a best-effort ripple blast radius.')
  .option('--no-ripple', 'Skip the ripple blast-radius summary for symbol-tagged tasks')
  .option('--project <path>', 'Project root (default cwd)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (ref, options) => {
    const { taskDoneCommand } = await import('./commands/task/index.js');
    await taskDoneCommand(ref, options);
  });

taskCmd
  .command('show <ref>')
  .description('Show a task in full')
  .option('--project <path>', 'Project root (default cwd)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (ref, options) => {
    const { taskShowCommand } = await import('./commands/task/index.js');
    await taskShowCommand(ref, options);
  });

taskCmd
  .command('shelve <ref>')
  .description('Shelve a task')
  .option('--project <path>', 'Project root (default cwd)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (ref, options) => {
    const { taskShelveCommand } = await import('./commands/task/index.js');
    await taskShelveCommand(ref, options);
  });

taskCmd
  .command('sync [ref]')
  .description('Two-way GitHub sync: reconcile linked issue(s) back into the task store (no ref = all linked)')
  .option('--project <path>', 'Project root (default cwd)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (ref, options) => {
    const { taskSyncCommand } = await import('./commands/task/index.js');
    await taskSyncCommand(ref, options);
  });

taskCmd
  .command('edit <ref>')
  .description('Edit a task: blurb, priority, tags, or reopen')
  .option('-b, --blurb <text>', 'Replace the blurb')
  .option('-p, --priority <pri>', 'Replace the priority')
  .option('-t, --tag <tag>', 'Replace tags (repeatable)', (v: string, acc: string[]) => { acc.push(v); return acc; }, [] as string[])
  .option('--add-tag <tag>', 'Add a tag (repeatable)', (v: string, acc: string[]) => { acc.push(v); return acc; }, [] as string[])
  .option('--reopen', 'Reopen a terminal task (→ open)')
  .option('--project <path>', 'Project root (default cwd)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (ref, options) => {
    const { taskEditCommand } = await import('./commands/task/index.js');
    await taskEditCommand(ref, options);
  });

taskCmd
  .command('link <ref> <url-or-id>')
  .description('Record an external reference on a task (local-only, no network). Provider inferred from the URL or set via --provider.')
  .option('--provider <id>', 'Provider id (default: inferred — github | url)')
  .option('--project <path>', 'Project root (default cwd)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (ref, urlOrId, options) => {
    const { taskLinkCommand } = await import('./commands/task/index.js');
    await taskLinkCommand(ref, urlOrId, options);
  });

taskCmd
  .command('push <ref>')
  .description('Push a task to its configured sync provider (one-way). Local-first: no/unavailable provider leaves the task untouched.')
  .option('--provider <id>', 'Provider id (default: from .paradigm/config.yaml sync block)')
  .option('--repo <owner/repo>', 'Target repo (overrides config; github only)')
  .option('--project <path>', 'Project root (default cwd)')
  .option('--json', 'Output machine-readable JSON')
  .action(async (ref, options) => {
    const { taskPushCommand } = await import('./commands/task/index.js');
    await taskPushCommand(ref, options);
  });

taskCmd
  .command('sync-commit')
  .description('Post-commit delegate: comment on linked external items whose tasks touch the committed symbols (provider-agnostic, entirely best-effort). Invoked by the post-commit hook.')
  .option('--hash <sha>', 'The committed sha (full or short)')
  .option('--symbols <csv>', 'The commit Symbols: trailer value (comma-separated)')
  .option('--project <path>', 'Project root (default cwd)')
  .action(async (options) => {
    const { taskSyncCommitCommand } = await import('./commands/task/index.js');
    await taskSyncCommitCommand(options);
  });

// paradigm sweep
program
  .command('sweep')
  .description('Entropy detection and cleanup — find orphaned symbols, stale purpose files, phantom gates')
  .option('--dry', 'Report only, no fixes applied')
  .option('--skip-fix', 'Same as --dry')
  .option('-q, --quiet', 'Minimal output')
  .action(async (options) => {
    const { sweepCommand } = await import('./commands/sweep/index.js');
    await sweepCommand(options);
  });

// paradigm drift <subcommand>
const driftCmd = program
  .command('drift')
  .description('Aspect anchor drift detection');

driftCmd
  .command('check')
  .description('Check aspect anchors for drift and auto-heal shifted anchors')
  .option('--json', 'Output as JSON')
  .option('--auto-heal', 'Auto-heal shifted anchors (default: true)')
  .option('--no-auto-heal', 'Disable auto-healing')
  .action(async (options) => {
    const { driftCheckCommand } = await import('./commands/drift.js');
    await driftCheckCommand(options);
  });

driftCmd
  .command('accept <aspect-id>')
  .description("Accept the current text of one aspect's anchors as their baseline, after a reviewed edit")
  .action(async (aspectId: string) => {
    const { driftAcceptCommand } = await import('./commands/drift.js');
    await driftAcceptCommand(aspectId);
  });

// paradigm global <subcommand>
const globalCmd = program
  .command('global')
  .description('Manage Global Brain (~/.paradigm/)');

globalCmd
  .command('clean')
  .description('Remove old files from ~/.paradigm/ (Global Brain rotation)')
  .option('--older-than <duration>', 'Remove files older than duration (e.g., 90d, 30d, 7d)', '90d')
  .option('-n, --dry-run', 'Show what would be deleted without deleting')
  .action(async (options) => {
    const { globalCleanCommand } = await import('./commands/global.js');
    await globalCleanCommand(options);
  });

globalCmd.action(() => {
  globalCmd.outputHelp();
});

// paradigm watch
program
  .command('watch')
  .description('Watch for changes and auto-sync IDE files')
  .action(async () => {
    const { watchCommand } = await import('./commands/watch.js');
    await watchCommand();
  });

// paradigm summary
program
  .command('summary')
  .description('Generate .paradigm/project.md with project stats')
  .action(async () => {
    const { summaryCommand } = await import('./commands/summary.js');
    await summaryCommand();
  });

// paradigm ripple
program
  .command('ripple <symbol> [path]')
  .description('Show change impact analysis for a symbol')
  .option('-d, --depth <depth>', 'Hops to follow for indirect dependents, 1 to 5 (default: 3, the same as paradigm_ripple)', '3')
  .option('--json', 'Output as JSON')
  .option('-q, --quiet', 'Suppress output')
  .action(async (symbol, path, options) => {
    const { rippleCommand } = await import('./commands/ripple.js');
    await rippleCommand(symbol, path, options);
  });

// paradigm tutorial <command>
const tutorialCmd = program
  .command('tutorial')
  .description('Interactive tutorial system');

tutorialCmd
  .command('start [path]')
  .description('Start the tutorial')
  .action(async (path) => {
    const { tutorialStartCommand } = await import('./commands/tutorial/index.js');
    await tutorialStartCommand(path);
  });

tutorialCmd
  .command('step [n] [path]')
  .description('Show tutorial step')
  .action(async (n, path) => {
    const { tutorialStepCommand } = await import('./commands/tutorial/index.js');
    await tutorialStepCommand(path, n);
  });

tutorialCmd
  .command('checkpoint [path]')
  .description('Validate current checkpoint')
  .action(async (path) => {
    const { tutorialCheckpointCommand } = await import('./commands/tutorial/index.js');
    await tutorialCheckpointCommand(path);
  });

tutorialCmd
  .command('next [path]')
  .description('Move to next step')
  .action(async (path) => {
    const { tutorialNextCommand } = await import('./commands/tutorial/index.js');
    await tutorialNextCommand(path);
  });

tutorialCmd
  .command('status [path]')
  .description('Show tutorial progress')
  .action(async (path) => {
    const { tutorialStatusCommand } = await import('./commands/tutorial/index.js');
    await tutorialStatusCommand(path);
  });

tutorialCmd
  .command('reset [path]')
  .description('Reset tutorial to beginning')
  .action(async (path) => {
    const { tutorialResetCommand } = await import('./commands/tutorial/index.js');
    await tutorialResetCommand(path);
  });

tutorialCmd
  .command('bugs [path]')
  .description('List intentional bugs')
  .action(async (path) => {
    const { tutorialBugsCommand } = await import('./commands/tutorial/index.js');
    await tutorialBugsCommand(path);
  });

// paradigm mcp <command>
const mcpCmd = program
  .command('mcp')
  .description('MCP server configuration for AI clients');

mcpCmd
  .command('setup')
  .description('Configure MCP server for detected AI clients')
  .option('-c, --client <client>', 'Target client: cursor, claude-desktop, continue, cline, all')
  .option('-f, --force', 'Overwrite existing config')
  .option('--json', 'Output as JSON')
  .option('--no-gitignore', 'Do not add config to .gitignore')
  .action(async (options) => {
    const { mcpSetupCommand } = await import('./commands/mcp/setup.js');
    await mcpSetupCommand(options);
  });

mcpCmd
  .command('status')
  .description('Show MCP configuration status across clients')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { mcpStatusCommand } = await import('./commands/mcp/setup.js');
    await mcpStatusCommand(options);
  });

mcpCmd
  .command('list')
  .alias('ls')
  .description('List all configured MCP servers across all clients')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { mcpListCommand } = await import('./commands/mcp/setup.js');
    await mcpListCommand(options);
  });

mcpCmd
  .command('remove [server]')
  .alias('rm')
  .description('Remove MCP server from client configs')
  .option('-c, --client <client>', 'Target client: cursor, claude-desktop, continue, cline, all')
  .option('-f, --force', 'Skip confirmation')
  .option('--json', 'Output as JSON')
  .action(async (server, options) => {
    const { mcpRemoveCommand } = await import('./commands/mcp/setup.js');
    await mcpRemoveCommand(server, options);
  });

mcpCmd
  .command('use-dev')
  .description('Switch MCP configs to use local dev build')
  .option('-c, --client <client>', 'Target client: cursor, claude-desktop, claude-code, continue, cline')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { mcpUseDevCommand } = await import('./commands/mcp/switch.js');
    await mcpUseDevCommand(options);
  });

mcpCmd
  .command('use-prod')
  .description('Switch MCP configs back to global production binary')
  .option('-c, --client <client>', 'Target client: cursor, claude-desktop, claude-code, continue, cline')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { mcpUseProdCommand } = await import('./commands/mcp/switch.js');
    await mcpUseProdCommand(options);
  });

// Default mcp action (show enhanced status with DEV/PROD indicators)
mcpCmd
  .action(async () => {
    const { mcpSwitchStatusCommand } = await import('./commands/mcp/switch.js');
    await mcpSwitchStatusCommand({});
  });

// paradigm promote
program
  .command('promote')
  .description('Copy local build to production (~/.paradigm-cli/)')
  .option('-f, --force', 'Create production directory if missing')
  .option('--skip-build', 'Skip npm run build step')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { promoteCommand } = await import('./commands/promote.js');
    await promoteCommand(options);
  });

// paradigm wisdom <command>
const wisdomCmd = program
  .command('wisdom')
  .description('Team wisdom - preferences, antipatterns, decisions, expertise');

wisdomCmd
  .command('show [symbol]')
  .description('Display wisdom for symbols or overview')
  .option('--json', 'Output as JSON')
  .action(async (symbol, options) => {
    const { wisdomShowCommand } = await import('./commands/wisdom/index.js');
    await wisdomShowCommand(symbol, options);
  });

wisdomCmd
  .command('init')
  .description('Initialize wisdom directory with templates')
  .option('-f, --force', 'Overwrite existing files')
  .action(async (options) => {
    const { wisdomInitCommand } = await import('./commands/wisdom/index.js');
    await wisdomInitCommand(options);
  });

wisdomCmd
  .command('add-antipattern')
  .description('Add a new antipattern')
  .requiredOption('--id <id>', 'Antipattern ID (e.g., api-001)')
  .requiredOption('--symbols <symbols>', 'Comma-separated symbols')
  .requiredOption('--description <desc>', 'What NOT to do')
  .requiredOption('--reason <reason>', 'Why this is bad')
  .requiredOption('--alternative <alt>', 'What to do instead')
  .action(async (options) => {
    const { wisdomAddAntipatternCommand } = await import('./commands/wisdom/index.js');
    await wisdomAddAntipatternCommand(options);
  });

wisdomCmd
  .command('decide')
  .description('Create a new decision record (ADR)')
  .requiredOption('--id <id>', 'Decision ID (e.g., 001)')
  .requiredOption('--title <title>', 'Decision title')
  .requiredOption('--symbols <symbols>', 'Comma-separated symbols')
  .requiredOption('--context <context>', 'Context/problem')
  .requiredOption('--decision <decision>', 'The decision made')
  .option('--status <status>', 'Status: proposed, accepted', 'proposed')
  .action(async (options) => {
    const { wisdomDecideCommand } = await import('./commands/wisdom/index.js');
    await wisdomDecideCommand(options);
  });

wisdomCmd
  .command('expert [query]')
  .description('Find experts for symbols or areas')
  .option('--json', 'Output as JSON')
  .action(async (query, options) => {
    const { wisdomExpertCommand } = await import('./commands/wisdom/index.js');
    await wisdomExpertCommand(query, options);
  });

// Default wisdom action (show)
wisdomCmd
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { wisdomShowCommand } = await import('./commands/wisdom/index.js');
    await wisdomShowCommand(undefined, options);
  });

// paradigm history <command>
const historyCmd = program
  .command('history')
  .description('Implementation history - tracking changes, validation, fragility');

historyCmd
  .command('show [symbol]')
  .description('Display history for symbols or overview')
  .option('--json', 'Output as JSON')
  .option('-l, --limit <number>', 'Number of entries', '10')
  .action(async (symbol, options) => {
    const { historyShowCommand } = await import('./commands/history/index.js');
    await historyShowCommand(symbol, { ...options, limit: parseInt(options.limit) });
  });

historyCmd
  .command('init')
  .description('Initialize history directory')
  .option('-f, --force', 'Overwrite existing files')
  .action(async (options) => {
    const { historyInitCommand } = await import('./commands/history/index.js');
    await historyInitCommand(options);
  });

historyCmd
  .command('fragile')
  .description('Show fragile symbols that need extra care')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { historyFragileCommand } = await import('./commands/history/index.js');
    await historyFragileCommand(options);
  });

historyCmd
  .command('reindex')
  .description('Regenerate index from log')
  .action(async () => {
    const { historyReindexCommand } = await import('./commands/history/index.js');
    await historyReindexCommand();
  });

historyCmd
  .command('record')
  .description('Record an implementation event')
  .requiredOption('--type <type>', 'Type: implement, refactor, rollback')
  .requiredOption('--symbols <symbols>', 'Comma-separated symbols')
  .requiredOption('--description <desc>', 'What was done')
  .option('--intent <intent>', 'Intent: feature, fix, refactor')
  .option('--commit <hash>', 'Git commit hash')
  .option('--reason <reason>', 'Reason for rollback')
  .action(async (options) => {
    const { historyRecordCommand } = await import('./commands/history/index.js');
    await historyRecordCommand(options);
  });

historyCmd
  .command('validate')
  .description('Record a validation result')
  .requiredOption('--result <result>', 'Result: pass, fail, partial')
  .option('--ref <id>', 'Implementation ID being validated')
  .option('--passed <n>', 'Tests passed')
  .option('--failed <n>', 'Tests failed')
  .action(async (options) => {
    const { historyValidateCommand } = await import('./commands/history/index.js');
    await historyValidateCommand({
      ...options,
      passed: options.passed ? parseInt(options.passed) : undefined,
      failed: options.failed ? parseInt(options.failed) : undefined,
    });
  });

// Default history action (show)
historyCmd
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { historyShowCommand } = await import('./commands/history/index.js');
    await historyShowCommand(undefined, options);
  });

// paradigm hooks <command>
const hooksCmd = program
  .command('hooks')
  .description('Install, remove and check the hooks Paradigm runs: git hooks, Claude Code hooks and Cursor hooks');

hooksCmd
  .command('install')
  .description('Install git hooks, Claude Code hooks, and Cursor hooks')
  .option('-f, --force', 'Overwrite existing hooks')
  .option('--post-commit', 'Only install post-commit hook')
  .option('--pre-push', 'Only install pre-push hook')
  .option('--claude-code', 'Only install Claude Code hooks (stop + pre-commit)')
  .option('--cursor', 'Only install Cursor hooks (.cursor/hooks.json)')
  .option('--dry-run', 'Show what would be installed without making changes')
  .action(async (options) => {
    const { hooksInstallCommand } = await import('./commands/hooks/index.js');
    await hooksInstallCommand(options);
  });

hooksCmd
  .command('uninstall')
  .description('Remove paradigm hooks (git hooks, or --cursor for Cursor hooks)')
  .option('--cursor', 'Remove Cursor hooks instead of git hooks')
  .option('--dry-run', 'Show what would be removed without making changes')
  .action(async (options) => {
    const { hooksUninstallCommand } = await import('./commands/hooks/index.js');
    await hooksUninstallCommand(options);
  });

hooksCmd
  .command('status')
  .description('Check git hooks status')
  .action(async () => {
    const { hooksStatusCommand } = await import('./commands/hooks/index.js');
    await hooksStatusCommand();
  });

// Default hooks action (status)
hooksCmd
  .action(async () => {
    const { hooksStatusCommand } = await import('./commands/hooks/index.js');
    await hooksStatusCommand();
  });

// paradigm triage <command>
const triageCmd = program
  .command('triage')
  .description('Semantic error triage - incident management and pattern matching');

triageCmd
  .command('list')
  .alias('ls')
  .description('List recent incidents with matched patterns')
  .option('-l, --limit <number>', 'Maximum incidents to show', '10')
  .option('-s, --status <status>', 'Filter by status: open, investigating, resolved, wont-fix, all')
  .option('--symbol <symbol>', 'Filter by symbol (e.g., @checkout, ^auth)')
  .option('-e, --env <environment>', 'Filter by environment')
  .option('--search <text>', 'Search in error messages')
  .option('--from <date>', 'Filter from date (ISO format)')
  .option('--to <date>', 'Filter to date (ISO format)')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { triageListCommand } = await import('./commands/triage/index.js');
    await triageListCommand(options);
  });

triageCmd
  .command('show <id>')
  .description('Show full incident details')
  .option('--timeline', 'Include flow timeline')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { triageShowCommand } = await import('./commands/triage/index.js');
    await triageShowCommand(id, options);
  });

triageCmd
  .command('resolve <id>')
  .description('Mark incident as resolved')
  .option('-p, --pattern <patternId>', 'Pattern that led to resolution')
  .option('-c, --commit <hash>', 'Git commit hash of fix')
  .option('--pr <url>', 'Pull request URL')
  .option('-n, --notes <text>', 'Resolution notes')
  .option('--wont-fix', 'Mark as will not fix')
  .action(async (id, options) => {
    const { triageResolveCommand } = await import('./commands/triage/index.js');
    await triageResolveCommand(id, options);
  });

triageCmd
  .command('note <id> <note>')
  .description('Add a note to an incident')
  .action(async (id, note) => {
    const { triageNoteCommand } = await import('./commands/triage/index.js');
    await triageNoteCommand(id, note);
  });

triageCmd
  .command('link <id1> <id2>')
  .description('Link two related incidents')
  .action(async (id1, id2) => {
    const { triageLinkCommand } = await import('./commands/triage/index.js');
    await triageLinkCommand(id1, id2);
  });

// paradigm triage patterns <subcommand>
const triagePatternsCmd = triageCmd
  .command('patterns')
  .description('Manage failure patterns');

triagePatternsCmd
  .command('list')
  .alias('ls')
  .description('List all patterns')
  .option('--source <source>', 'Filter by source: manual, suggested, imported, community')
  .option('--min-confidence <score>', 'Minimum confidence score')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { triagePatternsListCommand } = await import('./commands/triage/index.js');
    await triagePatternsListCommand(options);
  });

triagePatternsCmd
  .command('show <id>')
  .description('Show pattern details')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { triagePatternsShowCommand } = await import('./commands/triage/index.js');
    await triagePatternsShowCommand(id, options);
  });

triagePatternsCmd
  .command('add')
  .description('Create a new pattern')
  .requiredOption('--id <id>', 'Pattern ID (kebab-case)')
  .requiredOption('--name <name>', 'Human-readable name')
  .option('--description <text>', 'Pattern description')
  .option('--symbols <pairs>', 'Symbol criteria (e.g., "feature:@checkout,gate:^auth")')
  .option('--error-contains <keywords>', 'Error keywords (comma-separated)')
  .option('--missing-signals <signals>', 'Expected missing signals (comma-separated)')
  .option('--strategy <strategy>', 'Resolution strategy: retry, fallback, fix-data, fix-code, ignore, escalate', 'fix-code')
  .option('--priority <priority>', 'Priority: low, medium, high, critical', 'medium')
  .option('--code-hint <text>', 'Code hint for resolution')
  .option('--tags <tags>', 'Tags (comma-separated)')
  .option('--from-incident <id>', 'Generate suggestion from incident')
  .action(async (options) => {
    const { triagePatternsAddCommand } = await import('./commands/triage/index.js');
    await triagePatternsAddCommand(options);
  });

triagePatternsCmd
  .command('delete <id>')
  .alias('rm')
  .description('Delete a pattern')
  .action(async (id) => {
    const { triagePatternsDeleteCommand } = await import('./commands/triage/index.js');
    await triagePatternsDeleteCommand(id);
  });

triagePatternsCmd
  .command('test <id>')
  .description('Test pattern against historical incidents')
  .option('-l, --limit <number>', 'Max incidents to test against', '100')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { triagePatternsTestCommand } = await import('./commands/triage/index.js');
    await triagePatternsTestCommand(id, options);
  });

triagePatternsCmd
  .command('seed')
  .description('Load built-in seed patterns')
  .action(async () => {
    const { triagePatternsSeedCommand } = await import('./commands/triage/index.js');
    await triagePatternsSeedCommand();
  });

// Default patterns action (list)
triagePatternsCmd
  .action(async () => {
    const { triagePatternsListCommand } = await import('./commands/triage/index.js');
    await triagePatternsListCommand({});
  });

triageCmd
  .command('export <type>')
  .description('Export patterns or full backup (type: patterns, backup)')
  .option('-o, --output <path>', 'Output file path')
  .option('--include-private', 'Include private patterns')
  .action(async (type, options) => {
    const { triageExportCommand } = await import('./commands/triage/index.js');
    await triageExportCommand(type, options);
  });

triageCmd
  .command('import <file>')
  .description('Import patterns from JSON file')
  .option('--overwrite', 'Overwrite existing patterns')
  .action(async (file, options) => {
    const { triageImportCommand } = await import('./commands/triage/index.js');
    await triageImportCommand(file, options);
  });

triageCmd
  .command('restore <file>')
  .description('Restore from full backup')
  .action(async (file) => {
    const { triageRestoreCommand } = await import('./commands/triage/index.js');
    await triageRestoreCommand(file);
  });

triageCmd
  .command('stats')
  .description('Show statistics dashboard')
  .option('-p, --period <period>', 'Time period: 1d, 7d, 30d, 90d', '7d')
  .option('--symbol <symbol>', 'Show health for specific symbol')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { triageStatsCommand } = await import('./commands/triage/index.js');
    await triageStatsCommand(options);
  });

triageCmd
  .command('record')
  .description('Manually record an incident')
  .requiredOption('--error <message>', 'Error message')
  .requiredOption('-e, --env <environment>', 'Environment')
  .option('--feature <symbol>', 'Feature symbol (@...)')
  .option('--component <symbol>', 'Component symbol (#...)')
  .option('--flow <symbol>', 'Flow symbol ($...)')
  .option('--gate <symbol>', 'Gate symbol (^...)')
  .option('--signal <symbol>', 'Signal symbol (!...)')
  .option('--state <symbol>', 'State symbol (%...)')
  .option('--integration <symbol>', 'Integration symbol (&...)')
  .option('--service <name>', 'Service name')
  .option('--version <version>', 'App version')
  .option('--stack <trace>', 'Stack trace')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { triageRecordCommand } = await import('./commands/triage/index.js');
    await triageRecordCommand(options);
  });

// Default triage action (list)
triageCmd
  .option('-l, --limit <number>', 'Maximum incidents to show', '10')
  .option('-s, --status <status>', 'Filter by status')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { triageListCommand } = await import('./commands/triage/index.js');
    await triageListCommand(options);
  });

// paradigm lore <command>
const loreCmd = program
  .command('lore')
  .description('Project lore - timeline of everything that happened to this project');

loreCmd
  .command('list')
  .alias('ls')
  .description('List recent lore entries')
  .option('--author <author>', 'Filter by author')
  .option('--type <type>', 'Filter by type: agent-session, human-note, decision, review, incident, milestone, retro, insight')
  .option('--symbol <symbol>', 'Filter by symbol')
  .option('--tags <tags>', 'Filter by tags (comma-separated)')
  .option('--from <date>', 'Filter from date (ISO format, e.g., 2026-02-20)')
  .option('--to <date>', 'Filter to date (ISO format)')
  .option('-l, --limit <number>', 'Number of entries', '20')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { loreListCommand } = await import('./commands/lore/list.js');
    await loreListCommand(options);
  });

loreCmd
  .command('show <id>')
  .description('Show full detail for a lore entry')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { loreShowCommand } = await import('./commands/lore/show.js');
    await loreShowCommand(id, options);
  });

loreCmd
  .command('record')
  .description('Record a new lore entry (human note, milestone, etc.)')
  .option('--type <type>', 'Entry type: human-note, decision, milestone, retro, insight', 'human-note')
  .option('--author <author>', 'Author name')
  .option('--title <title>', 'Entry title')
  .option('--summary <summary>', 'Entry summary')
  .option('--symbols <symbols>', 'Comma-separated symbols')
  .option('--tags <tags>', 'Comma-separated tags')
  .option('--files-modified <files>', 'Comma-separated files modified')
  .option('--files-created <files>', 'Comma-separated files created')
  .option('--commit <hash>', 'Git commit hash')
  .option('--learnings <items>', 'Comma-separated learnings')
  .option('--duration <minutes>', 'Duration in minutes')
  .option('--meta <json>', 'Project-defined metadata as JSON (e.g., \'{"sprint": 12}\')')
  .option('--body <text>', 'Long-form content (detailed notes, rationale, etc.)')
  .option('--link-lore <ids>', 'Comma-separated lore entry IDs to link')
  .option('--link-commits <shas>', 'Comma-separated git commit SHAs to link')
  .option('--confidence <number>', 'Confidence in correctness (0.0 to 1.0)')
  .option('--home <home>', 'Where to record it: repo (.paradigm/lore/) or private (your user home, never in the repository). Default: config lore.default_home, else repo')
  .option('--private', 'The same as --home private')
  .action(async (options) => {
    const { loreRecordCommand } = await import('./commands/lore/record.js');
    await loreRecordCommand(options);
  });

loreCmd
  .command('review <id>')
  .description('Add a review to a lore entry')
  .option('--reviewer <name>', 'Reviewer name')
  .option('--completeness <n>', 'Completeness score (1-5)', '3')
  .option('--quality <n>', 'Quality score (1-5)', '3')
  .option('--notes <text>', 'Review notes')
  .action(async (id, options) => {
    const { loreReviewCommand } = await import('./commands/lore/review.js');
    await loreReviewCommand(id, options);
  });

loreCmd
  .command('assess <id> <verdict>')
  .description('Record an assessment verdict on a lore entry (correct/partial/incorrect)')
  .option('--assessor <name>', 'Assessor name')
  .option('--notes <text>', 'Assessment notes')
  .action(async (id, verdict, options) => {
    const { loreAssessCommand } = await import('./commands/lore/assess.js');
    await loreAssessCommand(id, verdict, options);
  });

loreCmd
  .command('calibration')
  .description('Show calibration statistics across assessed lore entries')
  .option('--symbol <symbol>', 'Filter by symbol')
  .option('--tag <tag>', 'Filter by tag')
  .option('--author <author>', 'Filter by author')
  .option('--group-by <dimension>', 'Group by: symbol, tag, type')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { loreCalibrationCommand } = await import('./commands/lore/calibration.js');
    await loreCalibrationCommand(options);
  });

loreCmd
  .command('edit <id>')
  .description('Edit an existing lore entry')
  .option('--title <title>', 'New title')
  .option('--summary <summary>', 'New summary')
  .option('--type <type>', 'New type: agent-session, human-note, decision, review, incident, milestone')
  .option('--symbols <symbols>', 'Comma-separated symbols')
  .option('--tags <tags>', 'Comma-separated tags')
  .option('--learnings <items>', 'Comma-separated learnings')
  .action(async (id, options) => {
    const { loreEditCommand } = await import('./commands/lore/edit.js');
    await loreEditCommand(id, options);
  });

loreCmd
  .command('delete <id>')
  .description('Delete a lore entry')
  .option('-y, --yes', 'Skip confirmation')
  .option('--dry-run', 'Show what would be deleted without making changes')
  .action(async (id, options) => {
    const { loreDeleteCommand } = await import('./commands/lore/delete.js');
    await loreDeleteCommand(id, options);
  });

loreCmd
  .command('migrate-assessments')
  .description('Migrate assessment entries to lore with arc: tags')
  .option('--dry-run', 'Show what would be migrated without making changes')
  .action(async (options) => {
    const { loreMigrateAssessmentsCommand } = await import('./commands/lore/migrate-assessments.js');
    await loreMigrateAssessmentsCommand(options);
  });

loreCmd
  .command('retag')
  .description('Add or remove tags from matching lore entries')
  .option('--add <tag>', 'Tag to add')
  .option('--remove <tag>', 'Tag to remove')
  .option('--type <type>', 'Filter by entry type')
  .option('--symbol <symbol>', 'Filter by symbol')
  .option('--author <author>', 'Filter by author')
  .option('--from <date>', 'Filter from date')
  .option('--to <date>', 'Filter to date')
  .option('--tags <tags>', 'Filter by existing tags (comma-separated)')
  .option('--dry-run', 'Show what would change without making changes')
  .action(async (options) => {
    const { loreRetagCommand } = await import('./commands/lore/retag.js');
    await loreRetagCommand(options);
  });

loreCmd
  .command('timeline')
  .description('Show lore timeline grouped by date with hot symbols and authors')
  .option('-l, --limit <number>', 'Number of entries', '20')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { loreTimelineCommand } = await import('./commands/lore/timeline.js');
    await loreTimelineCommand(options);
  });

// Bare `paradigm lore` → the unified Platform on the lore section. The
// standalone lore-ui was retired in the Suite renaissance; `paradigm serve`
// is the one UI entry point. (lore subcommands — list/timeline/record/… — are
// unaffected.)
loreCmd
  .option('-p, --port <port>', 'Port to run on', '3850')
  .option('--no-open', "Don't open browser automatically")
  .action(async (options) => {
    const { serveCommand } = await import('./commands/serve.js');
    await serveCommand({ port: options.port, open: options.open, sections: 'lore' });
  });

// paradigm serve — unified Platform server
program
  .command('serve')
  .description('Launch Paradigm Platform — unified development management UI')
  .option('-p, --port <port>', 'Port to run on', '3850')
  .option('--no-open', "Don't open browser automatically")
  .option('--sections <list>', 'Comma-separated sections to enable (e.g., lore,graph,git)')
  .action(async (options) => {
    const { serveCommand } = await import('./commands/serve.js');
    await serveCommand(options);
  });

// paradigm graph — interactive symbol graph (with subcommands)
// Bare `paradigm graph` → the unified Platform on the graph section. The
// standalone graph-ui was retired in the Suite renaissance; `paradigm serve` is
// the one UI entry point. (`graph generate` is unaffected.)
const graphCmd = program
  .command('graph')
  .description('Interactive symbol relationship graph')
  .argument('[path]', 'Project directory', undefined)
  .option('-p, --port <port>', 'Port to run on', '3850')
  .option('--no-open', "Don't open browser automatically")
  .action(async (_path, options) => {
    const { serveCommand } = await import('./commands/serve.js');
    await serveCommand({ port: options.port, open: options.open, sections: 'graph' });
  });

graphCmd
  .command('slice <symbol>')
  .description('Project a bounded slice of the symbol graph (mermaid / conductor-visual / json)')
  .argument('[path]', 'Project directory', undefined)
  .option('-r, --radius <n>', 'Neighbor hops to include (default 1, max 3)', '1')
  .option('-m, --mode <mode>', 'Projection mode: ego | ripple | flow', 'ego')
  .option('--format <format>', 'Output format: mermaid | envelope | json')
  .option('--as-lightbox', 'Emit a conductor-visual fenced block (alias for --format envelope)')
  .action(async (symbol, path, options) => {
    const { graphSliceCommand } = await import('./commands/graph-slice.js');
    await graphSliceCommand(symbol, path, options);
  });

graphCmd
  .command('generate')
  .description('Generate a named graph file in .paradigm/graphs/')
  .argument('<name>', 'Graph name (used as filename: {name}.graph.json)')
  .argument('[path]', 'Project directory', undefined)
  .option('-s, --symbols <list>', 'Comma-separated symbol names to include')
  .option('-g, --group <spec...>', 'Group spec: "Label:#sym1,#sym2" (repeatable)')
  .option('-l, --link <spec...>', 'Link spec: "Source>Target:label" (repeatable)')
  .action(async (name, path, options) => {
    const { graphGenerateCommand } = await import('./commands/graph.js');
    await graphGenerateCommand(name, path, options);
  });

// paradigm loop <command> — Gnomon loop definitions (.paradigm/loops, #loop-cli)
const loopCmd = program
  .command('loop')
  .description('Gnomon loop definitions: new, validate (compiles .loop.json), list, builtin');

loopCmd
  .command('new <id>')
  .description('Create .paradigm/loops/<id>.yaml (loop:v2) from a template')
  .option('--template <name>', 'Template: flow-health (Example A) | green (B) | watch (C) | tidy (D)')
  .option('--example <name>', 'Older name of --template')
  .option('--flow <flow>', 'Flow the flow-health and watch templates serve (default: the first indexed flow)')
  .option('--dir <path>', 'Directory the green template typechecks with tsc -p (default: the repo root)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { loopNewCommand } = await import('./commands/loop/index.js');
    await loopNewCommand(id, options);
  });

loopCmd
  .command('validate [file]')
  .description('Validate loop definitions; writes the compiled <id>.loop.json next to each valid YAML')
  .option('--all', 'Validate every loop in .paradigm/loops/ (the default with no file)')
  .option('--json', 'Output as JSON')
  .action(async (file, options) => {
    const { loopValidateCommand } = await import('./commands/loop/index.js');
    await loopValidateCommand(file, options);
  });

loopCmd
  .command('list')
  .alias('ls')
  .description('List repo loops with their validity and compiled state')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { loopListCommand } = await import('./commands/loop/index.js');
    await loopListCommand(options);
  });

loopCmd
  .command('builtin <name>')
  .description('Run a loop check builtin (Gnomon runs this inside its loop-check sandbox) and print pass/fail counts')
  .option('--args <json>', 'Builtin arguments as a JSON object (for example {"symbol":"#x"})')
  .option('--json', 'Output as JSON')
  .action(async (name, options) => {
    try {
      const { loopBuiltinCommand } = await import('./commands/loop/index.js');
      await loopBuiltinCommand(name, options);
    } catch (e) {
      // never a bare exit 1 (= fail): a builtin that crashed could not judge (exit 2, no JSON verdict)
      process.stderr.write(`loop builtin ${name}: ${(e as Error)?.message ?? String(e)}\n`);
      process.exitCode = 2;
    }
  });

// paradigm habits <command>
const habitsCmd = program
  .command('habits')
  .description('Behavioral habits - practice tracking and compliance');

habitsCmd
  .command('list')
  .alias('ls')
  .description('List all configured habits')
  .option('--trigger <trigger>', 'Filter by trigger: preflight, postflight, on-stop, on-commit')
  .option('--category <category>', 'Filter by category: discovery, verification, testing, documentation, collaboration, security')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { habitsListCommand } = await import('./commands/habits/index.js');
    await habitsListCommand(options);
  });

habitsCmd
  .command('status')
  .description('Show practice profile with compliance rates')
  .option('-p, --period <period>', 'Time period: 7d, 30d, 90d, all', '30d')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { habitsStatusCommand } = await import('./commands/habits/index.js');
    await habitsStatusCommand(options);
  });

habitsCmd
  .command('init')
  .description('Initialize habits.yaml with seed habits')
  .option('-f, --force', 'Overwrite existing file')
  .action(async (options) => {
    const { habitsInitCommand } = await import('./commands/habits/index.js');
    await habitsInitCommand(options);
  });

habitsCmd
  .command('check')
  .description('Evaluate habit compliance for a trigger point')
  .requiredOption('-t, --trigger <trigger>', 'Trigger: preflight, postflight, on-stop, on-commit')
  .option('--record', 'Record practice events to Sentinel')
  .option('--json', 'Output as JSON')
  .option('--files <files>', 'Comma-separated files modified (default: git diff)')
  .option('--symbols <symbols>', 'Comma-separated symbols touched')
  .option('--session <id>', 'The session to judge (default: the Stop hook\'s, else the one session active here in the last two hours)')
  .action(async (options) => {
    const { habitsCheckCommand } = await import('./commands/habits/index.js');
    await habitsCheckCommand(options);
  });

habitsCmd
  .command('add')
  .description('Add a custom habit')
  .requiredOption('--id <id>', 'Habit ID (kebab-case)')
  .requiredOption('--name <name>', 'Human-readable name')
  .requiredOption('--description <desc>', 'What this habit enforces')
  .requiredOption('--category <category>', 'Category: discovery, verification, testing, documentation, collaboration, security')
  .requiredOption('--trigger <trigger>', 'Trigger: preflight, postflight, on-stop, on-commit')
  .option('--severity <severity>', 'Severity: advisory, warn, block', 'advisory')
  .option('--tools <tools>', 'Comma-separated tools to check (for tool-called check type)')
  .option('--check-type <type>', 'Check type (an unknown type lists every valid one)', 'tool-called')
  .option('--patterns <patterns>', 'Comma-separated patterns (for file-exists, file-modified, tests-exist check types)')
  .action(async (options) => {
    const { habitsAddCommand } = await import('./commands/habits/index.js');
    await habitsAddCommand({ ...options, checkType: options.checkType });
  });

habitsCmd
  .command('edit <id>')
  .description('Edit a habit (seed habits: only severity/enabled; custom: all fields)')
  .option('--name <name>', 'New name')
  .option('--description <desc>', 'New description')
  .option('--category <category>', 'New category')
  .option('--trigger <trigger>', 'New trigger')
  .option('--severity <severity>', 'New severity: advisory, warn, block')
  .option('--enabled <bool>', 'Enable or disable: true, false')
  .option('--check-type <type>', 'New check type')
  .option('--patterns <patterns>', 'Comma-separated patterns')
  .option('--tools <tools>', 'Comma-separated tools')
  .action(async (id, options) => {
    const { habitsEditCommand } = await import('./commands/habits/index.js');
    await habitsEditCommand(id, { ...options, checkType: options.checkType });
  });

habitsCmd
  .command('remove <id>')
  .description('Remove a custom habit (seed habits cannot be removed, only disabled)')
  .option('-y, --yes', 'Skip confirmation')
  .action(async (id, options) => {
    const { habitsRemoveCommand } = await import('./commands/habits/index.js');
    await habitsRemoveCommand(id, options);
  });

habitsCmd
  .command('enable <id>')
  .description('Enable a habit')
  .action(async (id) => {
    const { habitsToggleCommand } = await import('./commands/habits/index.js');
    await habitsToggleCommand(id, 'enable');
  });

habitsCmd
  .command('disable <id>')
  .description('Disable a habit')
  .action(async (id) => {
    const { habitsToggleCommand } = await import('./commands/habits/index.js');
    await habitsToggleCommand(id, 'disable');
  });

// Default habits action (list)
habitsCmd
  .action(async () => {
    const { habitsListCommand } = await import('./commands/habits/index.js');
    await habitsListCommand({});
  });

// paradigm persona - Actor-driven journey testing
const personaCmd = program
  .command('persona')
  .description('Personas — actor-driven journey testing');

personaCmd
  .command('list', { isDefault: true })
  .alias('ls')
  .description('List all personas')
  .option('--tag <tag>', 'Filter by tag')
  .option('--trigger <type>', 'Filter by trigger type (root, invitation, signup, api)')
  .option('--gate <gate>', 'Filter by gate usage')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { personaListCommand } = await import('./commands/persona/index.js');
    await personaListCommand(options);
  });

personaCmd
  .command('show <id>')
  .description('Show full persona detail')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { personaShowCommand } = await import('./commands/persona/index.js');
    await personaShowCommand(id, options);
  });

personaCmd
  .command('validate [id]')
  .description('Validate persona schema and cross-references')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { personaValidateCommand } = await import('./commands/persona/index.js');
    await personaValidateCommand(id, options);
  });

personaCmd
  .command('coverage')
  .description('Coverage report — routes and gates with/without persona coverage')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { personaCoverageCommand } = await import('./commands/persona/index.js');
    await personaCoverageCommand(options);
  });

personaCmd
  .command('run <id>')
  .description('Execute persona journey against a running server')
  .requiredOption('--base-url <url>', 'Base URL (e.g. http://localhost:3000)')
  .option('--dry-run', 'Show steps without making HTTP requests')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { personaRunCommand } = await import('./commands/persona/index.js');
    await personaRunCommand(id, options);
  });

personaCmd
  .command('affected <symbol>')
  .description('Show which personas reference a given symbol (gate, flow, signal)')
  .option('--json', 'Output as JSON')
  .action(async (symbol, options) => {
    const { personaAffectedCommand } = await import('./commands/persona/index.js');
    await personaAffectedCommand(symbol, options);
  });

personaCmd
  .command('delete <id>')
  .description('Delete a persona')
  .action(async (id) => {
    const { personaDeleteCommand } = await import('./commands/persona/index.js');
    await personaDeleteCommand(id);
  });

// paradigm sentinel defend - Launch the unified codebase intelligence UI
const sentinelCmd = program
  .command('sentinel')
  .description('Sentinel — semantic error monitoring');

sentinelCmd
  .command('defend [path]', { isDefault: true })
  .description('Launch the Sentinel UI - unified codebase intelligence visualizer')
  .option('-p, --port <port>', 'Port to run on', '3838')
  .option('--no-open', "Don't open browser automatically")
  .action(async (path, options) => {
    const { sentinelCommand } = await import('./commands/sentinel.js');
    await sentinelCommand(path, options);
  });

// paradigm conductor - Launch the multimodal mission control overlay
program
  .command('conductor')
  .description('Launch Paradigm Conductor — multimodal mission control for Claude Code sessions')
  .option('--build', 'Force rebuild the native binary')
  .option('--install', 'Install Conductor binary to ~/.paradigm/conductor/bin/')
  .option('-v, --verbose', 'Show build output')
  .action(async (options) => {
    const { conductorCommand } = await import('./commands/conductor.js');
    await conductorCommand(options);
  });

// paradigm university <command> - Per-project university & global learning platform
const universityCmd = program
  .command('university')
  .description('Per-project university - knowledge base, quizzes, learning paths & PLSAT certification');

// v6.6.5 (A2): the parent `university` command also declares `--port` (for the
// bare-command backward-compat path below). enablePositionalOptions() here lets
// the `serve` subcommand's own `--port` take precedence over the parent default.
universityCmd.enablePositionalOptions();

universityCmd
  .command('serve')
  .description('Open the Academy (University packs) in the Paradigm Platform')
  .option('-p, --port <port>', 'Port to run on', '3839')
  .option('--no-open', "Don't open browser automatically")
  .option('--pack <id>', 'v6.0: mount a specific content pack by id')
  .option('--project', 'v6.0: mount the local project pack')
  .option('--discipline <name>', 'v6.0: scope to a discipline sub-pack')
  .action(async (options) => {
    const { universityServeCommand } = await import('./commands/university/serve.js');
    await universityServeCommand(undefined, options);
  });

universityCmd
  .command('list')
  .alias('ls')
  .description('List discovered packs (default) or entries within a pack (with --pack/--project)')
  .option('--type <type>', 'Filter by type: note, policy, guide, runbook, quiz, path')
  .option('--tag <tag>', 'Filter by tag')
  .option('--difficulty <level>', 'Filter by difficulty: beginner, intermediate, advanced')
  .option('--symbol <symbol>', 'Filter by Paradigm symbol')
  .option('--pack <id>', 'v6.0: target a specific content pack by id')
  .option('--project', 'v6.0: target the local project pack')
  .option('--discipline <name>', 'v6.0: scope to a discipline sub-pack')
  .option('--section <id>', 'v6.5: filter entries to a single section id')
  .option('-l, --limit <number>', 'Number of entries', '20')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { universityListCommand } = await import('./commands/university/list.js');
    await universityListCommand(options);
  });

universityCmd
  .command('add <type>')
  .description('Create university content (note, policy, guide, runbook, quiz)')
  .option('--title <title>', 'Content title (required)')
  .option('--body <text>', 'Content body (markdown)')
  .option('--tags <tags>', 'Comma-separated tags')
  .option('--symbols <symbols>', 'Comma-separated Paradigm symbols')
  .option('--difficulty <level>', 'Difficulty: beginner, intermediate, advanced')
  .option('--minutes <n>', 'Estimated reading time in minutes')
  .option('--pack <id>', 'v6.0: target a specific content pack by id')
  .option('--project', 'v6.0: target the local project pack (default)')
  .option('--discipline <name>', 'v6.0: scope to a discipline sub-pack')
  .option('--section <id>', 'v6.5: assign the entry to a section id declared in pack.yaml')
  .option('--order <n>', 'v6.5: integer order within the section (lower first)')
  .action(async (type, options) => {
    const { universityAddCommand } = await import('./commands/university/add.js');
    await universityAddCommand(type, options);
  });

universityCmd
  .command('show <id>')
  .description('Show a content item in full; id accepts bare or <pack-id>:<entry-id>')
  .option('--json', 'Output as JSON')
  .option('--pack <id>', 'v6.0: disambiguate bare id against a specific pack')
  .option('--project', 'v6.0: target the local project pack')
  .option('--discipline <name>', 'v6.0: scope to a discipline sub-pack')
  .action(async (id, options) => {
    const { universityShowCommand } = await import('./commands/university/show.js');
    await universityShowCommand(id, options);
  });

universityCmd
  .command('quiz <id>')
  .description('Take an interactive quiz in the terminal')
  .option('--pack <id>', 'v6.0: target a specific content pack by id')
  .option('--project', 'v6.0: target the local project pack')
  .option('--discipline <name>', 'v6.0: scope to a discipline sub-pack')
  .action(async (id, options) => {
    const { universityQuizCommand } = await import('./commands/university/quiz.js');
    await universityQuizCommand(id, options);
  });

universityCmd
  .command('status')
  .description('Show university content overview and completion stats')
  .option('--json', 'Output as JSON')
  .option('--pack <id>', 'v6.0: target a specific content pack by id')
  .option('--project', 'v6.0: target the local project pack')
  .option('--discipline <name>', 'v6.0: scope to a discipline sub-pack')
  .action(async (options) => {
    const { universityStatusCommand } = await import('./commands/university/status.js');
    await universityStatusCommand(options);
  });

universityCmd
  .command('validate')
  .description('Validate university content integrity')
  .option('--deep', 'Enable deep cross-reference checks against scan-index')
  .option('--id <id>', 'Validate a specific content item')
  .option('--json', 'Output as JSON')
  .option('--pack <id>', 'v6.0: target a specific content pack by id')
  .option('--project', 'v6.0: target the local project pack')
  .option('--discipline <name>', 'v6.0: scope to a discipline sub-pack')
  .action(async (options) => {
    const { universityValidateCommand } = await import('./commands/university/validate.js');
    await universityValidateCommand(options);
  });

// paradigm university init — scaffold .paradigm/university/pack.yaml (v6.0)
universityCmd
  .command('init')
  .description('Scaffold .paradigm/university/pack.yaml (use --discipline for sub-pack)')
  .option('--discipline <name>', 'Scaffold a discipline sub-pack at .paradigm/university/<name>/')
  .option('-f, --force', 'Overwrite an existing pack.yaml')
  .action(async (options) => {
    const { universityInitCommand } = await import('./commands/university/init.js');
    await universityInitCommand(options);
  });

// paradigm university migrate-plsat — hidden one-shot PLSAT migration (v6.0)
universityCmd
  .command('migrate-plsat', { hidden: true })
  .description('Migrate PLSAT JSON content to v6.0 pack layout (internal)')
  .option('--content-dir <path>', 'Override source content directory')
  .option('-f, --force', 'Overwrite existing target files')
  .option('--delete-sources', 'Delete source JSON files after migration (gated per D4)')
  .option('--json', 'Emit JSON summary')
  .action(async (options) => {
    const { universityMigratePlsatCommand } = await import('./commands/university/migrate-plsat.js');
    await universityMigratePlsatCommand(options);
  });

// Default university action: launch server (backward compat with bare `paradigm university`)
// Selectors --pack/--project/--discipline are surfaced on the `serve` subcommand
// and individual subcommands. Keeping them off the parent avoids Commander
// intercepting them before the subcommand dispatch.
universityCmd
  .option('-p, --port <port>', 'Port to run on', '3839')
  .option('--no-open', "Don't open browser automatically")
  .action(async (options) => {
    const { universityServeCommand } = await import('./commands/university/serve.js');
    await universityServeCommand(undefined, options);
  });

// paradigm docs <command> - Auto-generated documentation from the symbol graph
const docsCmd = program
  .command('docs')
  .description('Auto-generated documentation from the symbol graph');

docsCmd
  .command('serve')
  .description('Launch interactive docs viewer in browser')
  .option('-p, --port <port>', 'Port number (default: 3850)')
  .option('--no-open', 'Do not open browser automatically')
  .action(async (options) => {
    const { docsServeCommand } = await import('./commands/docs/index.js');
    await docsServeCommand(options);
  });

docsCmd
  .command('build')
  .description('Build static documentation site')
  .option('-o, --output <dir>', 'Output directory (default: from config or .paradigm/docs-site)')
  .action(async (options) => {
    const { docsBuildCommand } = await import('./commands/docs/index.js');
    await docsBuildCommand(options);
  });

docsCmd
  .command('scaffold')
  .description('Generate .index.yaml stubs for docs-class .paradigm/ subdirectories')
  .option('--dry-run', 'Preview what would be created without writing files')
  .option('-q, --quiet', 'Suppress output')
  .action(async (options) => {
    const { docsScaffoldCommand } = await import('./commands/docs/scaffold.js');
    await docsScaffoldCommand({ dryRun: options.dryRun, quiet: options.quiet });
  });

// paradigm docs check: names in docs that no longer exist (9.0, #docs-check). Reads only.
docsCmd
  .command('check [paths...]')
  .description('List names in this project\'s docs that no longer exist: commands, MCP tools and ops, hook scripts, config keys, old versions presented as current. Reads only; exit 1 when any is found')
  .option('--root <dir>', 'The project (default: the current folder)')
  .option('--json', 'Output as JSON')
  .action(async (paths: string[], options) => {
    const { docsCheckCommand } = await import('./commands/docs-check/index.js');
    await docsCheckCommand(paths, options, program);
  });

// Default docs action: launch serve (bare `paradigm docs`)
docsCmd
  .action(async () => {
    const { docsServeCommand } = await import('./commands/docs/index.js');
    await docsServeCommand({});
  });

// paradigm pipeline <command>
const pipelineCmd = program
  .command('pipeline')
  .description('Spec pipeline — structured feature workflow with configurable gates');

pipelineCmd
  .command('start <description>')
  .description('Create a new pipeline for a feature')
  .option('--template <template>', 'Pipeline template (add-feature, bug-fix, security-change, refactor)', 'add-feature')
  .option('--gates <gates>', 'Custom gate modes: specify,plan,task,implement,validate')
  .action(async (description, options) => {
    const { pipelineStartCommand } = await import('./commands/pipeline/index.js');
    await pipelineStartCommand(description, options);
  });

pipelineCmd
  .command('status [feature]')
  .description('Show pipeline status')
  .action(async (feature) => {
    const { pipelineStatusCommand } = await import('./commands/pipeline/index.js');
    await pipelineStatusCommand(feature);
  });

pipelineCmd
  .command('advance <feature>')
  .description('Advance pipeline past current gate')
  .action(async (feature) => {
    const { pipelineAdvanceCommand } = await import('./commands/pipeline/index.js');
    await pipelineAdvanceCommand(feature);
  });

pipelineCmd
  .command('configure <feature>')
  .description('Change gate mode on active pipeline')
  .requiredOption('--stage <stage>', 'Stage to configure')
  .requiredOption('--gate <gate>', 'New gate mode (auto, manual, sentinel)')
  .option('--reason <reason>', 'Reason for change')
  .action(async (feature, options) => {
    const { pipelineConfigureCommand } = await import('./commands/pipeline/index.js');
    await pipelineConfigureCommand(feature, options);
  });

pipelineCmd
  .command('abort <feature>')
  .description('Cancel a pipeline')
  .action(async (feature) => {
    const { pipelineAbortCommand } = await import('./commands/pipeline/index.js');
    await pipelineAbortCommand(feature);
  });

pipelineCmd
  .command('list')
  .description('List all active pipelines')
  .action(async () => {
    const { pipelineListCommand } = await import('./commands/pipeline/index.js');
    await pipelineListCommand();
  });

// Default pipeline action (list)
pipelineCmd
  .action(async () => {
    const { pipelineListCommand } = await import('./commands/pipeline/index.js');
    await pipelineListCommand();
  });

// paradigm symphony <command> — The Score: agent-to-agent messaging
const symphonyCmd = program
  .command('symphony')
  .description('Symphony — agent-to-agent messaging for multi-session collaboration');

symphonyCmd
  .command('join')
  .description('Join this session to the Symphony network')
  .option('--remote <ip>', 'Connect to remote Symphony server')
  .action(async (options) => {
    const { symphonyJoinCommand } = await import('./commands/symphony/index.js');
    await symphonyJoinCommand(options);
  });

symphonyCmd
  .command('leave')
  .description('Remove this session from the Symphony network')
  .action(async () => {
    const { symphonyLeaveCommand } = await import('./commands/symphony/index.js');
    await symphonyLeaveCommand();
  });

symphonyCmd
  .command('whoami')
  .description('Show this agent\'s identity and linked peers')
  .action(async () => {
    const { symphonyWhoamiCommand } = await import('./commands/symphony/index.js');
    await symphonyWhoamiCommand();
  });

symphonyCmd
  .command('list')
  .alias('ls')
  .description('List all joined agents')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { symphonyListCommand } = await import('./commands/symphony/index.js');
    await symphonyListCommand(options);
  });

symphonyCmd
  .command('send <message>')
  .description('Send a note to agents')
  .option('--to <agent>', 'Send to specific agent (omit for broadcast)')
  .option('--thread <id>', 'Reply to existing thread')
  .action(async (message, options) => {
    const { symphonySendCommand } = await import('./commands/symphony/index.js');
    await symphonySendCommand(message, options);
  });

symphonyCmd
  .command('read')
  .description('Show unread notes')
  .action(async () => {
    const { symphonyReadCommand } = await import('./commands/symphony/index.js');
    await symphonyReadCommand();
  });

symphonyCmd
  .command('inbox')
  .description('Show unread notes (alias for read)')
  .action(async () => {
    const { symphonyReadCommand } = await import('./commands/symphony/index.js');
    await symphonyReadCommand();
  });

symphonyCmd
  .command('threads')
  .description('List all threads')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { symphonyThreadsCommand } = await import('./commands/symphony/index.js');
    await symphonyThreadsCommand(options);
  });

symphonyCmd
  .command('thread <id>')
  .description('Show full thread conversation')
  .action(async (id) => {
    const { symphonyThreadCommand } = await import('./commands/symphony/index.js');
    await symphonyThreadCommand(id);
  });

symphonyCmd
  .command('resolve <id>')
  .description('Mark a thread as resolved')
  .option('--decision <text>', 'Decision text to record')
  .action(async (id, options) => {
    const { symphonyResolveCommand } = await import('./commands/symphony/index.js');
    await symphonyResolveCommand(id, options);
  });

symphonyCmd
  .command('status')
  .description('Show Symphony network status')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { symphonyStatusCommand } = await import('./commands/symphony/index.js');
    await symphonyStatusCommand(options);
  });

symphonyCmd
  .command('serve')
  .description('Start Symphony relay server for cross-machine networking')
  .option('--port <port>', 'Port to listen on', '3939')
  .option('--public', 'Show connection string for internet access')
  .action(async (options) => {
    const { symphonyServeCommand } = await import('./commands/symphony/index.js');
    await symphonyServeCommand(options);
  });

// peers subcommands
const peersCmd = symphonyCmd
  .command('peers')
  .description('Manage trusted remote peers');

peersCmd
  .command('list', { isDefault: true })
  .description('List trusted peers and their agents')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { symphonyPeersCommand } = await import('./commands/symphony/peers.js');
    await symphonyPeersCommand(options);
  });

peersCmd
  .command('revoke <id>')
  .description('Revoke trust for a peer (disconnects immediately)')
  .action(async (id) => {
    const { symphonyPeersRevokeCommand } = await import('./commands/symphony/peers.js');
    await symphonyPeersRevokeCommand(id);
  });

peersCmd
  .command('forget')
  .description('Clear all peer trust records')
  .option('--force', 'Skip confirmation')
  .action(async (options) => {
    const { symphonyPeersForgetCommand } = await import('./commands/symphony/peers.js');
    await symphonyPeersForgetCommand(options);
  });

peersCmd
  .action(async () => {
    const { symphonyPeersCommand } = await import('./commands/symphony/peers.js');
    await symphonyPeersCommand({});
  });

symphonyCmd
  .command('request <file>')
  .description('Request a file from another agent')
  .option('--from <agent>', 'Agent to request from')
  .option('--reason <text>', 'Why this file is needed')
  .action(async (file, options) => {
    const { symphonyRequestCommand } = await import('./commands/symphony/index.js');
    await symphonyRequestCommand(file, options);
  });

symphonyCmd
  .command('requests')
  .description('List pending file requests')
  .action(async () => {
    const { symphonyRequestsCommand } = await import('./commands/symphony/index.js');
    await symphonyRequestsCommand();
  });

symphonyCmd
  .command('approve <id>')
  .description('Approve a file request')
  .option('--redact', 'Strip sensitive lines before sending')
  .action(async (id, options) => {
    const { symphonyApproveCommand } = await import('./commands/symphony/index.js');
    await symphonyApproveCommand(id, options);
  });

symphonyCmd
  .command('deny <id>')
  .description('Deny a file request')
  .option('--reason <text>', 'Reason for denial')
  .action(async (id, options) => {
    const { symphonyDenyCommand } = await import('./commands/symphony/index.js');
    await symphonyDenyCommand(id, options);
  });

symphonyCmd
  .command('watch')
  .description('Watch inbox in real-time — zero AI tokens, pure file monitoring')
  .option('--interval <ms>', 'Poll interval in milliseconds (default: 2000)')
  .option('--thread <id>', 'Only show messages from this thread')
  .option('--quiet', 'Minimal output — messages only, no header')
  .action(async (options) => {
    const { symphonyWatchCommand } = await import('./commands/symphony/index.js');
    await symphonyWatchCommand(options);
  });

// Default symphony action (status)
symphonyCmd
  .action(async () => {
    const { symphonyStatusCommand } = await import('./commands/symphony/index.js');
    await symphonyStatusCommand({});
  });

// paradigm calibrate — rebuild the learned token-estimate table from captured actuals
program
  .command('calibrate')
  .description('Rebuild the learned token-estimate table from captured per-agent actuals (.paradigm/events/estimate-actuals.jsonl → .paradigm/learned/token-estimates.json). The MCP planner reads this learned-first, with the hardcoded constant as a cold-start fallback.')
  .option('--project <path>', 'Project root (defaults to cwd)')
  .action(async (options) => {
    const { calibrateCommand } = await import('./commands/calibrate.js');
    await calibrateCommand(options);
  });

// paradigm teach --home <repo|user> — confirm or flip the home of taught lessons (scoped learning S3)
program
  .command('teach [entryIds...]')
  .description('Confirm (--home repo) or flip (--home user) the home of taught lessons. With no ids, every human-taught repo notebook entry whose home was only inferred. Records home_source: explicit, which the commit guard accepts.')
  .requiredOption('--home <home>', 'repo (committed, shared) or user (just you)')
  .option('--json', 'Output as JSON')
  .action(async (entryIds: string[], options) => {
    const { teachHomeCommand } = await import('./commands/teach.js');
    const ok = await teachHomeCommand({ home: options.home, ids: entryIds, json: options.json });
    if (!ok) process.exitCode = 1;
  });

// paradigm classroom rule — the recorded human ruling the gated promotion needs (#human-ruling)
const classroomCmd = program
  .command('classroom')
  .description('The Classroom: the human side of the gated learning term');

classroomCmd
  .command('rule <agent> <journalIds...>')
  .description('Record your "promote" ruling for journal entries, at a terminal. paradigm_classroom op promote refuses an entry with no ruling. Shows each entry and asks once; no flag skips the question.')
  .option('--allow-refined', 'Let a reworded form be stored instead of the entry\'s own text; needs --refined and exactly one id')
  .option('--refined <text>', 'The refined text to store: it is shown before you answer, and only this text may be promoted')
  .option('--term <name>', 'The class term this ruling belongs to')
  .action(async (agent: string, journalIds: string[], options) => {
    const { classroomRuleCommand } = await import('./commands/classroom-rule.js');
    const ok = await classroomRuleCommand(process.cwd(), { agent, journalIds, allowRefined: options.allowRefined, refined: options.refined, term: options.term });
    if (!ok) process.exitCode = 1;
  });

// paradigm classroom confirm-run — a person's confirmation of one scenario run (#human-ruling)
classroomCmd
  .command('confirm-run <scenarioId> <entryId>')
  .description('Confirm, at a terminal, that you saw a scenario run end as held or broke. paradigm_classroom op scenario_run counts a run as confirmed only with this record; without it the run is stored unconfirmed and changes no certification. Asks once; no flag skips the question.')
  .requiredOption('--result <result>', 'held (the learning held under the probe) or broke')
  .option('--term <name>', 'The class term the run belongs to')
  .action(async (scenarioId: string, entryId: string, options) => {
    const { classroomConfirmRunCommand } = await import('./commands/classroom-rule.js');
    const ok = await classroomConfirmRunCommand(process.cwd(), { scenarioId, entryId, result: options.result, term: options.term });
    if (!ok) process.exitCode = 1;
  });

// paradigm learn routing --backfill — cold-start the routing store from git history
const learnCmd = program
  .command('learn')
  .description('Build learned stores from project history');

learnCmd
  .command('routing')
  .description('Routing store: --backfill mines git history (Symbols: trailers, fix(/revert commits) into .paradigm/learned/routing.json (counts only)')
  .option('--backfill', 'Build routing.json from the last 90 days of git history')
  .option('--project <path>', 'Project root (defaults to cwd)')
  .action(async (options) => {
    const { learnRoutingCommand } = await import('./commands/learn-routing.js');
    await learnRoutingCommand(options);
  });

// paradigm notebook <command> — Agent notebook management
const notebookCmd = program
  .command('notebook')
  .description('Agent notebook management — curated snippet libraries');

notebookCmd
  .command('list')
  .alias('ls')
  .description('List notebook entries')
  .option('--agent <id>', 'Filter by agent ID')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { notebookListCommand } = await import('./commands/notebook/index.js');
    await notebookListCommand(options);
  });

notebookCmd
  .command('show <id>')
  .description('Show a specific notebook entry')
  .option('--agent <id>', 'Agent ID')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { notebookShowCommand } = await import('./commands/notebook/index.js');
    await notebookShowCommand(id, options);
  });

notebookCmd
  .command('export')
  .description('Export notebook entries')
  .option('--agent <id>', 'Filter by agent ID')
  .option('--format <format>', 'Output format: yaml or json (default: yaml)')
  .action(async (options) => {
    const { notebookExportCommand } = await import('./commands/notebook/index.js');
    await notebookExportCommand(options);
  });

const collectOption = (value: string, previous: string[] = []): string[] => [...previous, value];

notebookCmd
  .command('add <agent>')
  .description('Add a note to an agent\'s notebook through the validating writer: every --trigger item is checked against this repository, and a trigger that matches nothing is refused')
  .requiredOption('--context <line>', 'When the note applies: one line the agent can judge (120 characters or less with a trigger)')
  .option('--snippet <text>', 'What to do')
  .option('--snippet-file <file>', 'Read the body from a file')
  .option('--trigger <item>', 'file:<glob>, symbol:<#name>, medium:<name> or situation:<id> (repeat for more)', collectOption)
  .option('--concept <name>', 'A concept tag for search (repeat for more)', collectOption)
  .option('--tag <name>', 'A classification tag (repeat for more)', collectOption)
  .option('--global', 'Write to your home (~/.paradigm/notebooks) instead of this repository')
  .option('--mine', 'Your own note: needs a terminal, writes to your home only, delivered first and never made quiet by agents')
  .option('--json', 'Output as JSON')
  .action(async (agent: string, options) => {
    const { notebookAddCommand } = await import('./commands/notebook/triggers.js');
    await notebookAddCommand(agent, options);
  });

notebookCmd
  .command('trigger <agent> <id>')
  .description('Give an existing note a trigger, through the same validation as `add`: prints what each item matched, and refuses a trigger that matches nothing')
  .requiredOption('--trigger <item>', 'file:<glob>, symbol:<#name>, medium:<name> or situation:<id> (repeat for more)', collectOption)
  .option('--context <line>', 'Replace the context line (a triggered note needs one line of 120 characters or less)')
  .option('--json', 'Output as JSON')
  .action(async (agent: string, id: string, options) => {
    const { notebookTriggerCommand } = await import('./commands/notebook/triggers.js');
    await notebookTriggerCommand(agent, id, options);
  });

notebookCmd
  .command('triggers')
  .description('Report the triggers that could be derived for existing notes (--propose). A dry run: it prints ids and triggers, never note text, and writes nothing')
  .option('--propose', 'Report what could be derived')
  .option('--agent <id>', 'Limit to this agent (repeat for more; default: the roster)', collectOption)
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { notebookTriggersCommand } = await import('./commands/notebook/triggers.js');
    await notebookTriggersCommand(options);
  });

notebookCmd
  .action(async () => {
    const { notebookListCommand } = await import('./commands/notebook/index.js');
    await notebookListCommand({});
  });

// paradigm skill <command> — Agent-owned skills (Skills Phase 1, #skill-cli)
const skillCmd = program
  .command('skill')
  .description('Agent-owned skills — lint, pin-check, certify and project SKILL.md sources');

skillCmd
  .command('list')
  .alias('ls')
  .description('List skills (id, version, steward, trust, status, scope)')
  .option('--agent <id>', 'Only skills the agent stewards or declares')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { skillListCommand } = await import('./commands/skill/index.js');
    await skillListCommand(options);
  });

skillCmd
  .command('show <id>')
  .description('Show frontmatter, resolved tool pins and cited notebooks')
  .option('--tools <file>', 'tools/list JSON dump for third-party pin checks')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { skillShowCommand } = await import('./commands/skill/index.js');
    await skillShowCommand(id, options);
  });

skillCmd
  .command('lint [id]')
  .description('Lint one skill (or --all)')
  .option('--all', 'Lint every skill')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { skillLintCommand } = await import('./commands/skill/index.js');
    await skillLintCommand(id, options);
  });

skillCmd
  .command('check <id>')
  .description('Check tool pins (paradigm_* against this server; third-party via --tools)')
  .option('--tools <file>', 'tools/list JSON dump for third-party pin checks')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { skillCheckCommand } = await import('./commands/skill/index.js');
    await skillCheckCommand(id, options);
  });

skillCmd
  .command('project [id]')
  .description('Project a skill into ~/.claude/skills/pdg-<id>/ (certified only unless --allow-provisional)')
  .option('--all', 'Project every skill')
  .option('--target <target>', 'user (~/.claude/skills) or project (<root>/.claude/skills)', 'user')
  .option('--allow-provisional', 'Allow provisional skills (adds a PROVISIONAL banner)')
  .option('-n, --dry-run', 'Show what would be written without writing')
  .option('--tools <file>', 'tools/list JSON dump for third-party pin checks')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { skillProjectCommand } = await import('./commands/skill/index.js');
    await skillProjectCommand(id, options);
  });

skillCmd
  .command('adopt <id>')
  .description('Pull downstream edits of a projected skill back into its source (patch bump, provisional)')
  .option('--target <target>', 'user or project', 'user')
  .option('-f, --force', 'Adopt even though the source changed since projection (downstream edits win)')
  .option('--confirm-allowed-tools', 'Accept a downstream widening of allowed-tools (required without a TTY)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { skillAdoptCommand } = await import('./commands/skill/index.js');
    await skillAdoptCommand(id, options);
  });

skillCmd
  .command('certify <id>')
  .description('Founder sign-off (interactive TTY only) — certify a skill against peer scenarios')
  .option('--scenario <ids...>', 'Scenario id(s) to certify against (default: all)')
  .option('--tools <file>', 'tools/list JSON dump for third-party pin checks')
  .action(async (id, options) => {
    const { skillCertifyCommand } = await import('./commands/skill/certify.js');
    await skillCertifyCommand(id, options);
  });

skillCmd
  .command('import <ref>')
  .description('Import a pack skill (<pack-id>:<skill-id>) as a provisional project skill (interactive TTY only)')
  .option('--global', 'Import into ~/.paradigm/skills instead of the project')
  .option('--project <dir>', 'Project root (defaults to cwd)')
  .action(async (ref, options) => {
    const { skillImportCommand } = await import('./commands/skill/index.js');
    await skillImportCommand(ref, options);
  });

skillCmd
  .command('sync-global')
  .description('Materialize the bundled seed skills into ~/.paradigm/skills/ (skips existing)')
  .option('-f, --force', 'Overwrite existing global skills with the bundled version')
  .option('-n, --dry-run', 'Show what would be added/skipped/overwritten without writing')
  .action(async (options) => {
    const { skillSyncGlobalCommand } = await import('./commands/skill/sync-global.js');
    await skillSyncGlobalCommand(options);
  });

skillCmd
  .command('record-usage', { hidden: true })
  .description('Record a host Skill invocation from a PostToolUse hook payload on stdin (silent)')
  .action(async () => {
    const { skillRecordUsageCommand } = await import('./commands/skill/index.js');
    await skillRecordUsageCommand();
  });

// paradigm agent <command> — Agent identity management
const agentCmd = program
  .command('agent')
  .description('Agent profiles and the project roster: list, show, create, bench and activate');

agentCmd
  .command('list')
  .alias('ls')
  .description('List all agent identity profiles')
  .option('--json', 'Output as JSON')
  .option('--global', 'Show only global profiles')
  .option('--project', 'Show only project-level profiles')
  .action(async (options) => {
    const { agentListCommand } = await import('./commands/agent/index.js');
    await agentListCommand(options);
  });

agentCmd
  .command('show <id>')
  .description('Show one agent profile in full')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { agentShowCommand } = await import('./commands/agent/index.js');
    await agentShowCommand(id, options);
  });

agentCmd
  .command('create <id>')
  .description('Create a new .agent identity file')
  .option('-r, --role <role>', 'Agent role description')
  .option('-d, --description <desc>', 'Extended description')
  .option('-p, --purpose <sentence>', 'One sentence: what the role is for (the 9.0 purpose)')
  .option('-g, --global', 'Create in global ~/.paradigm/agents/ (default)')
  .option('--deny-paths <patterns>', 'Comma-separated glob patterns to deny (e.g., ".env*,*.key")')
  .action(async (id, options) => {
    const { agentCreateCommand } = await import('./commands/agent/index.js');
    await agentCreateCommand(id, { ...options, global: options.global !== false });
  });

agentCmd
  .command('sync-global')
  .description('Materialize the bundled canonical agent set into ~/.paradigm/agents/')
  .option('-f, --force', 'Overwrite existing global agents with the bundled version')
  .option('-n, --dry-run', 'Show what would be added/skipped/overwritten without writing')
  .action(async (options) => {
    const { agentSyncGlobalCommand } = await import('./commands/agent/sync-global.js');
    await agentSyncGlobalCommand(options);
  });

const rosterCmd = agentCmd
  .command('roster')
  .description('Manage per-project agent roster (.paradigm/roster.yaml)');

rosterCmd
  .command('init')
  .description('Create a roster based on detected project type')
  .option('-f, --force', 'Overwrite existing roster')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { rosterInitCommand } = await import('./commands/agent/roster.js');
    await rosterInitCommand(options);
  });

rosterCmd
  .command('add <ids...>')
  .description('Add one or more agents to the active roster')
  .option('--json', 'Output as JSON')
  .action(async (ids, options) => {
    const { rosterAddCommand } = await import('./commands/agent/roster.js');
    await rosterAddCommand(ids, options);
  });

rosterCmd
  .command('remove <ids...>')
  .description('Remove one or more agents from the active roster')
  .option('--json', 'Output as JSON')
  .action(async (ids, options) => {
    const { rosterRemoveCommand } = await import('./commands/agent/roster.js');
    await rosterRemoveCommand(ids, options);
  });

rosterCmd
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { rosterShowCommand } = await import('./commands/agent/roster.js');
    await rosterShowCommand(options);
  });

agentCmd
  .command('bench <id>')
  .description('Bench an agent: take it off this project\'s roster, so orchestration does not dispatch it')
  .action(async (id) => {
    const { agentBenchCommand } = await import('./commands/agent/index.js');
    await agentBenchCommand(id);
  });

agentCmd
  .command('activate <id>')
  .description('Activate a benched agent: put it back on this project\'s roster')
  .action(async (id) => {
    const { agentActivateCommand } = await import('./commands/agent/index.js');
    await agentActivateCommand(id);
  });

agentCmd
  .command('review [id]')
  .description('Review pending scope changes for agents')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { agentReviewCommand } = await import('./commands/agent/scopes-commands.js');
    await agentReviewCommand(id, options);
  });

agentCmd
  .command('approve <id>')
  .description('Quick-approve an agent\'s pending scope changes')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { agentApproveCommand } = await import('./commands/agent/scopes-commands.js');
    await agentApproveCommand(id, options);
  });

agentCmd
  .command('deny <id>')
  .description('Deny an agent\'s pending scope changes')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { agentDenyCommand } = await import('./commands/agent/scopes-commands.js');
    await agentDenyCommand(id, options);
  });

agentCmd
  .command('scopes <id>')
  .description('Display an agent\'s current approved scopes')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    const { agentScopesCommand } = await import('./commands/agent/scopes-commands.js');
    await agentScopesCommand(id, options);
  });

// Default agent action (list)
agentCmd
  .action(async () => {
    const { agentListCommand } = await import('./commands/agent/index.js');
    await agentListCommand({});
  });

// paradigm enforcement <command>
const enforcementCmd = program
  .command('enforcement')
  .description('Manage enforcement configuration (check severities and levels)');

enforcementCmd
  .command('set <level>')
  .description(ENFORCEMENT_SET_DESCRIPTION)
  .action(async (level) => {
    const { enforcementSetCommand } = await import('./commands/enforcement.js');
    await enforcementSetCommand(level);
  });

enforcementCmd
  .command('override <check-id> <severity>')
  .description('Set a per-check severity override (block, warn, off)')
  .action(async (checkId, severity) => {
    const { enforcementOverrideCommand } = await import('./commands/enforcement.js');
    await enforcementOverrideCommand(checkId, severity);
  });

enforcementCmd
  .command('reset [check-id]')
  .description('Remove a per-check override, or all overrides if no check-id given')
  .action(async (checkId) => {
    const { enforcementResetCommand } = await import('./commands/enforcement.js');
    await enforcementResetCommand(checkId);
  });

enforcementCmd
  .command('resolve')
  .description('Output the fully resolved severity map (used by stop hook)')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { enforcementResolveCommand } = await import('./commands/enforcement.js');
    await enforcementResolveCommand(options);
  });

enforcementCmd
  .command('status', { isDefault: true })
  .description('Show enforcement status table (default)')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { enforcementStatusCommand } = await import('./commands/enforcement.js');
    await enforcementStatusCommand(options);
  });

// paradigm solo — declare a deliberate no-team session (satisfies orchestration gates, recorded to telemetry)
program
  .command('solo <reason> [note...]')
  .description('Declare a deliberate solo (no-team) session: trivial | hotfix | user-directed | exploratory')
  .action(async (reason, noteParts) => {
    const { soloDeclare } = await import('./commands/solo.js');
    soloDeclare(reason, noteParts || []);
  });

// paradigm compliance-check — unified compliance checker for stop hooks
program
  .command('compliance-check')
  .description('Run all compliance checks (habits, drift, portal) in a single process')
  .option('--json', 'Output as JSON')
  .option('--auto-heal', 'Auto-heal drift violations')
  .option('--trigger <event>', 'Trigger context (e.g., on-stop)', 'on-stop')
  .option('--timings', 'Report how long each section took (adds a "timings" key to --json)')
  .action(async (options) => {
    const { complianceCheckCommand } = await import('./commands/compliance.js');
    await complianceCheckCommand(options);
  });

// paradigm internal — hidden command namespace for hook-side helpers (v6.1)
const internalCmd = program
  .command('internal', { hidden: true })
  .description('Internal helpers for hook integration (not for direct use)');

internalCmd
  .command('active-remediations', { hidden: true })
  .description('Emit JSON array of currently-active remediations (consumed by Stop hook Check 14)')
  .option('--json', 'Emit JSON (default and only supported mode)')
  .action(async (options) => {
    const { activeRemediationsCommand } = await import('./commands/internal/active-remediations.js');
    await activeRemediationsCommand(options);
  });

internalCmd
  .command('learning-guard', { hidden: true })
  .description('Refuse a commit whose staged .paradigm data carries user/machine rows or machine paths (git pre-commit)')
  .option('--staged', 'Check the staged files (default and only mode)')
  .action(async (options) => {
    const { learningGuardCommand } = await import('./commands/internal/learning-guard.js');
    await learningGuardCommand(options);
  });

internalCmd
  .command('learn-path <artifact>', { hidden: true })
  .description('Print the file a learning-store row is appended to (hook writers, scoped learning)')
  .option('--root <dir>', 'Project root (default: cwd)')
  .option('--home <home>', 'Explicit home: repo, user or machine')
  .action(async (artifact: string, options) => {
    const { learnPathCommand } = await import('./commands/internal/learn-path.js');
    await learnPathCommand(artifact, options);
  });

internalCmd
  .command('state-dir', { hidden: true })
  .description('Print the machine-home folder that holds the session state judging agents (hook readers and writers)')
  .option('--root <dir>', 'Project root (default: cwd)')
  .action(async (options) => {
    const { stateDirCommand } = await import('./commands/internal/learn-path.js');
    await stateDirCommand(options);
  });

internalCmd
  .command('ledger-slice', { hidden: true })
  .description('Print the first-source-edit hook JSON for a file: its ledger slice (team gate: PreToolUse on an edit, PostToolUse after a Bash write)')
  .requiredOption('--file <path>', 'File about to be edited (root-relative or absolute)')
  .option('--root <dir>', 'Project root (default: cwd)')
  .option('--format <format>', 'Output format (hook-json only)', 'hook-json')
  .option('--max-chars <n>', 'Budget for the injected text', '1200')
  .option('--team-reminder', 'Append the team reminder line')
  .option('--first', 'Say this is the first source edit of the session')
  .option('--channel <channel>', 'edit (before an edit, PreToolUse) or bash (after a shell command changed the file, PostToolUse)', 'edit')
  .option('--others <n>', 'Bash channel: how many other source files the same command changed', '0')
  .option('--meta', 'Print a second line of counts for the hook telemetry row')
  .action(async (options) => {
    const { ledgerSliceCommand } = await import('./commands/internal/ledger-slice.js');
    await ledgerSliceCommand(options);
  });

internalCmd
  .command('brief', { hidden: true })
  .description('Print the brief of a file as hook JSON or text (the 9.0 name of internal ledger-slice; the compiled brief index stores its read wording)')
  .requiredOption('--file <path>', 'The file (root-relative or absolute)')
  .option('--root <dir>', 'Project root (default: cwd)')
  .option('--agent-type <type>', 'The agent type the brief is for')
  .option('--format <format>', 'hook-json or text', 'hook-json')
  .option('--max-chars <n>', 'Budget for the ledger part', '1200')
  .option('--channel <channel>', 'read (before any change), edit (PreToolUse on an edit) or bash (after a shell command changed the file)', 'read')
  .option('--team-reminder', 'Append the team reminder line')
  .option('--first', 'Say this is the first source edit of the session')
  .option('--others <n>', 'Bash channel: how many other source files the same command changed', '0')
  .option('--description', "Add the owning component's description line")
  .option('--meta', 'Print a second line of counts')
  .action(async (options) => {
    const { ledgerSliceCommand } = await import('./commands/internal/ledger-slice.js');
    await ledgerSliceCommand({ ...options, allowText: true });
  });

internalCmd
  .command('note-start', { hidden: true })
  .description("Build a roster agent's start notes from a SubagentStart hook payload: one hook JSON line, or nothing (#note-index)")
  .option('--root <dir>', 'Project root (default: cwd)')
  .option('--input <file>', 'File holding the hook stdin object (default: stdin)')
  .action(async (options) => {
    const { noteStartCommand } = await import('./commands/internal/note-start.js');
    await noteStartCommand(options);
  });

internalCmd
  .command('brief-start', { hidden: true })
  .description("Prepare a subagent's start brief from a PreToolUse Agent hook payload: stashed for SubagentStart, nothing printed")
  .option('--root <dir>', 'Project root (default: cwd)')
  .option('--input <file>', 'File holding the hook stdin object (default: stdin)')
  .action(async (options) => {
    const { briefStartCommand } = await import('./commands/internal/brief.js');
    await briefStartCommand(options);
  });

internalCmd
  .command('receipt-ingest', { hidden: true })
  .description('Read the receipt at the end of an agent reply from a hook payload and record it (SubagentStop, SubagentHandback, Agent hooks)')
  .option('--root <dir>', 'Project root (default: cwd)')
  .option('--input <file>', 'File holding the hook stdin object (default: stdin)')
  .option('--event <event>', 'subagent-stop, handback or post-agent (default: read from the object)')
  .action(async (options) => {
    const { receiptIngestCommand } = await import('./commands/internal/receipt-ingest.js');
    await receiptIngestCommand(options);
  });

internalCmd
  .command('map', { hidden: true })
  .description('Print the work map built in memory: ownership, ways in, obligations by state, tags (9.0, #work-map). Writes nothing')
  .option('--root <dir>', 'Project root (default: cwd)')
  .option('--json', 'Output as JSON')
  .option('--symbol <symbol>', 'Print the obligation list for one symbol')
  .option('--file <file...>', 'Print the obligation list for a change to these files')
  .option('--untagged', 'Print the tagging list: obligations with no tagged check for the symbols this branch changed, and the tests beside them')
  .option('--for <target>', 'With --untagged: one symbol, or a path, in place of the branch\'s changes')
  .option('--base <ref>', 'With --untagged: the git ref the changes are taken against (default main)')
  .action(async (options) => {
    const { mapCommand } = await import('./commands/internal/map.js');
    await mapCommand(options);
  });

// paradigm repo-id — the id that keys this project's stores, and a person's confirmation of it (9.0, #repo-id-command)
program
  .command('repo-id [action] [path]')
  .description('Show the id this project\'s private and learning stores are keyed by, and the folders registered on this machine; `confirm` (at a terminal) lets this folder use an id; `forget <path>` (at a terminal) removes a folder from the registry')
  .option('--json', 'Output as JSON')
  .action(async (action: string | undefined, target: string | undefined, options) => {
    const { repoIdCommand } = await import('./commands/repo-id.js');
    await repoIdCommand(action, options, {}, target);
  });

// paradigm situation — what should happen in a concrete case, and who said so (9.0, #situation-command)
const situationCmd = program
  .command('situation')
  .description('Situations recorded on flows and components: list them, or confirm one at a terminal');

situationCmd
  .command('list')
  .description('List every recorded situation with where its expectation came from (confirmed, real-case, assumed). Writes nothing')
  .option('--assumed', 'Only the situations whose expectation is assumed')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { situationListCommand } = await import('./commands/situation/index.js');
    await situationListCommand(options);
  });

situationCmd
  .command('confirm <situation>')
  .description('Set a situation to confirmed (or real-case) with what confirms it. A person\'s command: needs a terminal, asks once. <situation> is $flow/case-id or #component/case-id')
  .option('--ref <text>', 'What confirms it: the words, quoted, or the record, task or incident it came from')
  .option('--real-case', 'Set the source to real-case instead of confirmed')
  .action(async (situation: string, options) => {
    const { situationConfirmCommand } = await import('./commands/situation/index.js');
    await situationConfirmCommand(situation, options);
  });

// paradigm refactor: the whole-project pass over the Paradigm layer (9.0, #refactor-command).
program
  .command('refactor [words...]')
  .description("Refactors this project's Paradigm layer and lists what is left; it does not change source behaviour. quick reads only; the default migrates on a branch, assesses and writes the report; deep also hands out work orders for agents")
  .option('--quick', 'The same as the word quick')
  .option('--plan', 'An alias of quick')
  .option('--deep', 'The same as the word deep')
  .option('--no-team', 'With deep: no team or work stage (the default depth)')
  .option('--items <n>', 'With deep: the most worklist items handed to agents (at most 30)')
  .option('--allow-dirty', 'Run on a tree with uncommitted changes to tracked files')
  .option('--private', 'Record the closing lore entry in your user home, never in the repository (the default away from a terminal)')
  .option('--public', 'Record the closing lore entry in .paradigm/lore/ in this repository')
  .option('--apply', 'With the scope home: apply the home steps (a dry run without it)')
  .option('--skip-missing', 'With continue: move on without the receipts still missing')
  .option('--root <dir>', 'The project to work on (default: the current folder)')
  .option('--json', 'One JSON document: the assessment at quick; the run, the statement and any work orders otherwise')
  .option('--base <ref>', "The git ref this branch's changes are taken against (default main)")
  .addHelpText('after', () => `\n${vocabularyHelp().join('\n')}`)
  .action(async (words: string[], options) => {
    const { refactorCommand } = await import('./commands/refactor/index.js');
    await refactorCommand(words, { ...options, program });
  });

// paradigm trial: the field trial's hand-back for one project (9.0, #trial-command)
const trialCmd = program
  .command('trial')
  .description('Field trial of a branch build: note a finding, and collect one report for this project');

trialCmd
  .command('note <words...>')
  .description('Record one finding in your own words (kept outside the repository)')
  .option('--root <dir>', 'The project (default: the current folder)')
  .option('--json', 'Output as JSON')
  .action(async (words: string[], options) => {
    const { trialNoteCommand } = await import('./commands/trial/index.js');
    await trialNoteCommand(words, options);
  });

trialCmd
  .command('report')
  .description('One Markdown file for this project: the refactor run, migrate result, hook timings, receipts, flags and your notes. No file contents, no home paths')
  .option('--out <file>', 'Where to write it (default: .paradigm/refactor/trial-report.md, which is not committed)')
  .option('--stdout', 'Print it instead of writing a file')
  .option('--root <dir>', 'The project (default: the current folder)')
  .option('--json', 'The same as data')
  .action(async (options) => {
    const { trialReportCommand } = await import('./commands/trial/index.js');
    await trialReportCommand(options);
  });

// paradigm brief — what the hooks put in a model's context for a file (9.0, #brief-command)
program
  .command('brief <files...>')
  .description("Show a file's brief: what Paradigm puts in the model's context before the file is changed")
  .option('--json', 'Output as JSON')
  .option('--description', "Add the owning component's description line")
  .option('--agent <type>', "Add the notes an agent of this type gets with its first read of the file (builder, paradigm:tester, ...)")
  .action(async (files: string[], options) => {
    const { briefCommand } = await import('./commands/internal/brief.js');
    await briefCommand(files, options);
  });

// paradigm upkeep — rule on the proposals about notes, at a terminal (9.0, #upkeep)
program
  .command('upkeep')
  .description('Rule on the proposals about agent notes (a trigger correction, a revision, a retirement, a note from a recurring flag). Needs a terminal; --list shows what waits')
  .option('--list', 'List the open proposals and rule on none (needs no terminal, writes nothing)')
  .option('--json', 'The open proposals as JSON (needs no terminal, writes nothing)')
  .action(async (options) => {
    const { upkeepCommand } = await import('./commands/upkeep/index.js');
    await upkeepCommand(options);
  });

// paradigm relay — what agents flagged in their receipts (9.0, #relay)
program
  .command('relay')
  .description('Show what agents flagged in their receipts, collected by code and target')
  .option('--json', 'Output as JSON')
  .option('--days <n>', 'Window in days (default 30)')
  .action(async (options) => {
    const { relayCommand } = await import('./commands/relay/index.js');
    await relayCommand(options);
  });

// paradigm receipt — the recorded way past a failed receipt claim (9.0, #receipt-command)
const receiptCmd = program
  .command('receipt')
  .description('Agent receipts: waive a failed claim');

receiptCmd
  .command('waive <run>')
  .description('Record why a failed receipt claim stands, and release the Stop hold for that run. <run> is the id the hook names (r-1a2b3c4d)')
  .option('--reason <why>', 'Why the claim stands, at least 8 characters')
  .option('--json', 'Output as JSON')
  .action(async (run: string, options) => {
    const { receiptWaiveCommand } = await import('./commands/receipt/index.js');
    await receiptWaiveCommand(run, options);
  });

// paradigm override — public CLI to clear active soft-block remediations (v6.1 Wave 3)
const overrideCmd = program
  .command('override [id]')
  .description('Clear active soft-block remediations authored by archetype agents')
  .action(async (id: string | undefined) => {
    if (!id) {
      // No id and no subcommand → show help
      overrideCmd.help();
      return;
    }
    const { overrideClearOne } = await import('./commands/override.js');
    await overrideClearOne(id);
  });

overrideCmd
  .command('list')
  .description('List all currently-active remediations')
  .action(async () => {
    const { overrideList } = await import('./commands/override.js');
    await overrideList();
  });

overrideCmd
  .command('clear-all')
  .description('Bulk-clear ALL active remediations (requires --force)')
  .option('--force', 'Required to confirm destructive bulk clear')
  .action(async (options) => {
    const { overrideClearAll } = await import('./commands/override.js');
    await overrideClearAll(options);
  });

// paradigm arch — query the architectural layer map (.paradigm/arch.yaml)
const archCmd = program
  .command('arch')
  .description('Query the architectural layer map (.paradigm/arch.yaml)');

archCmd
  .command('status', { isDefault: true })
  .description('Show tier summary and drift report')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { archStatusCommand } = await import('./commands/arch.js');
    await archStatusCommand(options);
  });

archCmd
  .command('diagram')
  .description('Print Mermaid diagram to stdout')
  .action(async () => {
    const { archDiagramCommand } = await import('./commands/arch.js');
    await archDiagramCommand({});
  });

// paradigm util — utility command namespace (canonical home for beacon, constellation, echo, sync-llms, thread, probe)
registerUtilCommands(program);

// Parse and run
program.parse();
