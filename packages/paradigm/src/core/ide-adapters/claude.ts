/**
 * Claude IDE Adapter
 * Generates CLAUDE.md files for Claude-native contexts
 * (Claude Code, Claude API, Claude-native interfaces)
 */

import * as fs from 'fs';
import * as path from 'path';
import type { IDEAdapter, ParadigmFiles, GeneratedFile, McpConfig } from './types.js';
import {
  generateConventions,
  generateCommitConvention,
  generateWarplineSection,
  generateEnforcementSection,
} from './base.js';
import { mcpServerEnv } from './mcp-env.js';

export class ClaudeAdapter implements IDEAdapter {
  readonly name = 'claude';
  readonly displayName = 'Claude';
  readonly outputPath = 'CLAUDE.md';

  /**
   * Boundary between the KV-cacheable HEAD and the VOLATILE TRAILER of a
   * generated CLAUDE.md (#cache-aligner). An HTML comment so it is invisible
   * when the markdown renders, but an exact, greppable split point. Everything
   * ABOVE it is byte-stable across `paradigm sync` runs; everything below may
   * change on a version bump / reindex / arc update.
   */
  static readonly TRAILER_MARKER = '<!-- paradigm:volatile-trailer -->';

  /**
   * Return the cacheable head of a generated CLAUDE.md — everything before the
   * volatile trailer marker. Exposed for cache-stability assertions.
   */
  static headOf(generated: string): string {
    const idx = generated.indexOf(ClaudeAdapter.TRAILER_MARKER);
    return idx === -1 ? generated : generated.slice(0, idx);
  }

  detect(rootDir: string): boolean {
    // Check for existing CLAUDE.md
    if (fs.existsSync(path.join(rootDir, 'CLAUDE.md'))) {
      return true;
    }
    
    return false;
  }

  generate(files: ParadigmFiles): string {
    const { config, projectName } = files;
    const sections: string[] = [];

    // ── CACHEABLE HEAD (#cache-aligner) ──────────────────────────────────────
    // Everything from here to the TRAILER_MARKER MUST be byte-stable across
    // `paradigm sync` runs so the host's KV cache over this file survives a
    // version bump / reindex. That means: NO version strings, NO symbol counts,
    // NO timestamps, NO "current arc" up here — those are volatile and live in
    // the trailer at the very bottom. The only per-project variance permitted in
    // the head is the project NAME (stable for the life of a project) and the
    // project's own declared symbol legend/conventions (stable config).

    // Header — project name only (stable per project).
    sections.push(`# ${projectName} - Claude Context`);
    sections.push('');

    // Quick orientation
    sections.push('## Quick Orientation');
    sections.push('');
    sections.push('```');
    sections.push('.paradigm/config.yaml  \u2192 Project configuration');
    sections.push('.paradigm/specs/       \u2192 Detailed specifications');
    sections.push('.paradigm/docs/        \u2192 Commands, patterns, troubleshooting');
    sections.push('.cursorrules           \u2192 IDE instructions (if using Cursor)');
    // A path is named only when the project has it (types.ts `present`): doctor's
    // stale-references reported both of these on a new project.
    const hasPortal = files.present?.portal !== false;
    const hasLore = files.present?.lore !== false;
    if (hasPortal) sections.push('portal.yaml            \u2192 Security/auth definitions');
    if (hasLore) sections.push('.paradigm/lore/        \u2192 Project timeline and history');
    sections.push('```');
    sections.push('');

    // Symbol system
    sections.push('## Symbol System');
    sections.push('');
    sections.push('Use these prefixes in documentation and commits:');
    sections.push('');
    sections.push('| Symbol | Meaning | Example |');
    sections.push('|--------|---------|---------|');

    const symbolSystem = config['symbol-system'];
    if (symbolSystem) {
      for (const [prefix, def] of Object.entries(symbolSystem)) {
        const example = def.examples?.[0] || `${prefix}example`;
        sections.push(`| \`${prefix}\` | ${def.name} | \`${example}\` |`);
      }
    }
    sections.push('');

    // Conventions (from config)
    const conventionsSection = generateConventions(config);
    if (conventionsSection) {
      sections.push(conventionsSection);
    }

    // Commit convention
    sections.push(generateCommitConvention());

    // Agent Onboarding (compressed)
    sections.push('## Agent Onboarding');
    sections.push('');
    sections.push('**First session:** Call `paradigm_status` \u2192 read `.paradigm/config.yaml`' + (hasPortal ? ' \u2192 check `portal.yaml`' : ''));
    sections.push('');
    sections.push('**Before each task:** `paradigm_ripple` for impact, `paradigm_gates_for_route` for new endpoints');
    sections.push('');
    sections.push('**Resuming:** Call `paradigm_session` (op `recover`)');
    sections.push('');

    // Before Implementing (compressed)
    sections.push('## Before Implementing');
    sections.push('');
    sections.push('0. Call `paradigm_protocol` (op `search`) \u2014 if a protocol matches, follow it');
    sections.push('1. Complex task (3+ files)? \u2192 `paradigm_orchestrate_inline` mode="plan"');
    sections.push('2. Affects symbols? \u2192 `paradigm_ripple`');
    sections.push('3. Adds endpoints? \u2192 `paradigm_gates_for_route`');
    sections.push('');

    // Automatic Enforcement — written from the project's resolved enforcement
    // level (default `none` = checks off), never a fixed "the hook blocks" claim.
    sections.push(generateEnforcementSection(files));

    // Maintaining Paradigm Files (merged authoring rules)
    sections.push('## Maintaining Paradigm Files');
    sections.push('');
    sections.push('**You MUST update Paradigm files when making code changes:**');
    sections.push('');
    sections.push('- Add feature \u2192 create `.purpose` in directory');
    sections.push(hasPortal
      ? '- Add protected route \u2192 update `portal.yaml` with gates'
      : '- Add protected route \u2192 declare its gates with `paradigm_purpose` (op `portal_add_route`), which creates the portal file this project does not have yet');
    sections.push('- Add signal/event \u2192 add to `.purpose`');
    sections.push('- Add multi-step flow \u2192 document as `$flow`');
    sections.push('- Rename/delete symbol \u2192 update all references');
    // 8.5 handoff test: asked to update Paradigm "as you normally would", the
    // largest model put a cross-file rule in a description, a decision and
    // lore, none of which the first-edit push carries. Only traps and checks do.
    sections.push('- Change makes a rule another file must respect \u2192 add it as a quoted `traps` string on the component that owns the files where someone will trip over it, and the command that proves it in `checks`. A file\'s first edit shows its traps and checks, never descriptions');
    sections.push('- Record lore via `paradigm_lore` (op `record`) for sessions modifying 3+ files');
    sections.push('- Use Paradigm logger (`log.component()`, `log.gate()`, etc.) \u2014 never raw console.log');
    sections.push('');
    sections.push(hasPortal
      ? '**Auth requires portal.yaml** if your code has JWT, role checks, ownership checks, or protected endpoints.'
      : '**Auth requires declared gates** (a portal file; this project has none yet) if your code has JWT, role checks, ownership checks, or protected endpoints.');
    sections.push('');

    // Native memory hygiene (Memory Steward B1) — stop native-memory dumping at
    // the source. Durable facts belong in typed Paradigm stores; native MEMORY.md
    // is ephemeral scratch the Steward keeps lean.
    sections.push('### Native Memory Hygiene');
    sections.push('');
    sections.push('Do NOT dump durable facts into native memory (`~/.claude/.../MEMORY.md`). Route them to the typed store that owns them:');
    sections.push('');
    sections.push('- **What happened** → lore via `paradigm_lore` (op `record`)');
    // T-2026-11-06-002: paradigm_habits is an on-demand family; name the activate call so an agent never concludes the
    // tool is missing (and falls back to native memory)
    sections.push("- **A rule / tip / preference** → the habits system via `paradigm_habits` (op `add`). It is an on-demand tool: if it is not listed, call `paradigm_tool_activate({feature:'habits'})` first");
    sections.push('- **The "why" behind a choice** → `paradigm_decision` (op `record`)');
    sections.push('- **Status / plans / next steps** → tasks');
    sections.push('');
    sections.push('Native memory is for **ephemeral session scratch only**. The Steward (`paradigm memory review` / `paradigm memory sync`) keeps that native memory index lean — dedup, demote stale entries, project durable knowledge back in.');
    sections.push('');

    // On-Demand Guidance (resource pointers)
    sections.push('## On-Demand Guidance');
    sections.push('');
    sections.push('Detailed guidance is available via MCP resources \u2014 load only what you need:');
    sections.push('');
    sections.push('| Topic | Resource |');
    sections.push('|-------|----------|');
    sections.push('| Logging rules & directory mapping | `paradigm://guidance/logging` |');
    sections.push('| Portal protocol & gate patterns | `paradigm://guidance/portal` |');
    sections.push('| MCP workflow & token budgets | `paradigm://guidance/mcp-workflow` |');
    sections.push('| Flow-first development | `paradigm://guidance/flows` |');
    sections.push('| Multi-agent orchestration | `paradigm://guidance/orchestration` |');
    sections.push('| Workspaces (multi-project) | `paradigm://guidance/workspaces` |');
    sections.push('| University (knowledge base) | `paradigm://guidance/university` |');
    sections.push('| Confidence calibration | `paradigm://guidance/calibration` |');
    sections.push('| Session checkpoints | `paradigm://guidance/checkpoints` |');
    sections.push('| Navigation & task recipes | `paradigm://guidance/navigation` |');
    sections.push('| Component types & hierarchy | `paradigm://guidance/component-types` |');
    sections.push('| Troubleshooting | `paradigm://guidance/troubleshooting` |');
    sections.push('| Docgen & the cache-aligner rule | `paradigm://guidance/docgen` |');
    sections.push('');

    // Warpline block (T-2026-11-12-001) — only when the project is versioned by
    // Warpline. Byte-stable text, so it belongs in the cacheable head.
    const warplineSection = generateWarplineSection(files);
    if (warplineSection) {
      sections.push(warplineSection);
    }

    // Directory structure — config-driven, stable across syncs, so it stays in
    // the cacheable head (it does not change on a version bump / reindex).
    if (config['purpose-required']?.length) {
      sections.push('## Directory Structure');
      sections.push('');
      sections.push('`.purpose` files exist in:');
      for (const req of config['purpose-required']) {
        sections.push(`- \`${req.pattern}\``);
      }
      sections.push('');
    }

    // ── VOLATILE TRAILER (#cache-aligner) ────────────────────────────────────
    // Everything below the marker is volatile: it changes on version bumps,
    // reindex, roster shifts, or arc updates. Keeping it BELOW the stable head
    // means those changes bust only the trailer's cache region, never the whole
    // project prompt. Information is relocated here, never dropped.
    sections.push(ClaudeAdapter.TRAILER_MARKER);
    sections.push('');
    sections.push('## Project Status & Metadata');
    sections.push('');
    sections.push(
      // The symbol-SCHEMA version, labelled as such: "Paradigm v2.0" read as a
      // (badly stale) product version.
      `> **Paradigm** (symbol schema ${files.meta?.paradigmVersion ?? 'v2'}) | For Claude Code, Claude API, and Claude-native interfaces`,
    );
    sections.push('>');
    sections.push('> **Author:** Matt Canoy ([@ascend42](https://github.com/ascend42)) | **Repo:** [github.com/ascend42/a-paradigm](https://github.com/ascend42/a-paradigm) | **npm:** [@a-company/paradigm](https://www.npmjs.com/package/@a-company/paradigm) | **Plugin:** `paradigm` via Claude Code marketplace');
    sections.push('');

    // Project overview (the classic home of the volatile "current arc").
    if (config['agent-guidelines']?.overview) {
      sections.push('### Project Overview');
      sections.push('');
      sections.push(config['agent-guidelines'].overview);
      sections.push('');
    }
    if (files.meta?.currentArc) {
      sections.push('### Current Arc');
      sections.push('');
      sections.push(files.meta.currentArc);
      sections.push('');
    }

    // Volatile counts / timestamp (only when supplied).
    const statLines: string[] = [];
    if (typeof files.meta?.symbolCount === 'number') statLines.push(`- **Symbols indexed:** ${files.meta.symbolCount}`);
    if (files.meta?.generatedAt) statLines.push(`- **Generated:** ${files.meta.generatedAt}`);
    if (statLines.length) {
      sections.push(...statLines);
      sections.push('');
    }

    // Agent Contributions (roster-dependent → volatile).
    if (files.agents?.length) {
      const highPriority = files.agents.flatMap(a =>
        (a.context?.contributions || [])
          .filter(c => c.priority === 'high' && c.content)
          .map(c => ({ agent: a.id, section: c.section, content: c.content! }))
      );
      if (highPriority.length > 0) {
        sections.push('### Agent Contributions');
        sections.push('');
        for (const contrib of highPriority) {
          sections.push(`#### ${contrib.section} (${contrib.agent})`);
          sections.push('');
          sections.push(contrib.content);
          sections.push('');
        }
      }
    }

    // Footer
    sections.push('---');
    sections.push('');
    sections.push('*See `.paradigm/specs/` for specifications. Run `paradigm sync` to regenerate.*');

    return sections.filter(s => s !== undefined).join('\n');
  }

  /**
   * Generate MCP configuration for Claude
   */
  generateMcpConfig(_rootDir: string): McpConfig {
    // Claude Code expands ${VAR} in .mcp.json env values (guide-confirmed), so
    // use the append form that preserves the inherited PATH.
    const env = mcpServerEnv(true);
    // .mcp.json is committed and shared: NEVER an absolute cwd (it names this
    // machine's folder and breaks every other clone). The server resolves its
    // root from "." / CLAUDE_PROJECT_DIR by walking up to `.paradigm/`.
    return {
      mcpServers: {
        paradigm: {
          command: 'paradigm-mcp',
          args: ['.'],
          ...(env ? { env } : {}),
        },
      },
    };
  }

  /**
   * Generate nested CLAUDE.md files for directories with .purpose files
   */
  generateNestedContexts(rootDir: string, files: ParadigmFiles): GeneratedFile[] {
    const generatedFiles: GeneratedFile[] = [];

    // Find all .purpose files
    const purposeFiles = findPurposeFiles(rootDir);

    for (const purposePath of purposeFiles) {
      const dirPath = path.dirname(purposePath);
      const relativePath = path.relative(rootDir, dirPath);

      // Skip root directory (handled by main CLAUDE.md)
      if (relativePath === '' || relativePath === '.') continue;

      // Read .purpose file
      const purposeContent = fs.readFileSync(purposePath, 'utf8');
      const contextContent = this.generateDirectoryContext(relativePath, purposeContent, files);

      generatedFiles.push({
        path: path.join(relativePath, 'CLAUDE.md'),
        content: contextContent,
      });
    }

    return generatedFiles;
  }

  /**
   * Generate context for a specific directory
   */
  private generateDirectoryContext(
    dirPath: string,
    purposeContent: string,
    files: ParadigmFiles
  ): string {
    const sections: string[] = [];
    const dirName = path.basename(dirPath);

    sections.push(`# ${dirName} - Directory Context`);
    sections.push('');
    sections.push(`> Part of ${files.projectName} | See root CLAUDE.md for project overview`);
    sections.push('');

    // Include purpose file content
    sections.push('## Purpose');
    sections.push('');
    sections.push('```yaml');
    sections.push(purposeContent.trim());
    sections.push('```');
    sections.push('');

    // Quick reference
    sections.push('## Quick Reference');
    sections.push('');
    sections.push(`- **Path**: \`${dirPath}\``);
    sections.push('- **Config**: See `.paradigm/config.yaml`');
    sections.push('- **Patterns**: See `.paradigm/docs/patterns.md`');
    sections.push('');

    // Symbol system reminder (compact)
    sections.push('## Symbols');
    sections.push('');
    sections.push('`#` component | `$` flow | `^` gate | `!` signal | `~` aspect');
    sections.push('');

    sections.push('---');
    sections.push('');
    sections.push('*Auto-generated by `paradigm sync claude`. Edit .purpose file to update.*');

    return sections.join('\n');
  }
}

/**
 * Recursively find all .purpose files
 */
function findPurposeFiles(dir: string): string[] {
  const results: string[] = [];

  function walk(currentDir: string) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);

      // Skip node_modules, .git, etc.
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        walk(fullPath);
      } else if (entry.name === '.purpose') {
        results.push(fullPath);
      }
    }
  }

  walk(dir);
  return results;
}

export const claudeAdapter = new ClaudeAdapter();
