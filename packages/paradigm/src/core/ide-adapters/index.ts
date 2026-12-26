/**
 * IDE Adapters
 * Registry and utilities for IDE-specific instruction file generation
 */

import * as fs from 'fs';
import * as path from 'path';
import type { 
  IDEAdapter, 
  IDEAdapterRegistry, 
  IDEDetectionResult,
  ParadigmFiles,
  SpecFiles,
  DocFiles,
  SyncResult,
} from './types.js';
import { cursorAdapter } from './cursor.js';
import { copilotAdapter } from './copilot.js';
import { windsurfAdapter } from './windsurf.js';
import { claudeAdapter } from './claude.js';
import { agentsAdapter } from './agents.js';
import * as yaml from 'js-yaml';
import { parseParadigmConfig, type ParadigmConfig } from '../paradigm-config.js';
import { detectWarpline } from '../warpline-detect.js';
import { mergeManagedRegion } from './managed-region.js';
import { loadEnforcementConfig } from '../enforcement/loader.js';
import { CursorAdapter } from './cursor.js';
import { atomicWriteAt, relUnder, removeStateFile, safeRename, unsafeReason } from '../../../../paradigm-mcp/src/utils/safe-write.js';

// Export types
export type { 
  IDEAdapter, 
  IDEAdapterRegistry, 
  IDEDetectionResult,
  ParadigmFiles,
  SpecFiles,
  DocFiles,
  SyncResult,
  GeneratedFile,
} from './types.js';

// Export adapters
export { cursorAdapter } from './cursor.js';
export { copilotAdapter } from './copilot.js';
export { windsurfAdapter } from './windsurf.js';
export { claudeAdapter } from './claude.js';
export { agentsAdapter } from './agents.js';

/**
 * Registry of all available IDE adapters
 */
export const adapters: IDEAdapterRegistry = new Map<string, IDEAdapter>([
  ['cursor', cursorAdapter],
  ['copilot', copilotAdapter],
  ['windsurf', windsurfAdapter],
  ['claude', claudeAdapter],
  ['agents', agentsAdapter],
]);

/**
 * Get adapter by name
 */
export function getAdapter(name: string): IDEAdapter | undefined {
  return adapters.get(name.toLowerCase());
}

/**
 * Get all adapter names
 */
export function getAdapterNames(): string[] {
  return Array.from(adapters.keys());
}

/**
 * Detect which IDE is in use
 */
export function detectIDE(rootDir: string): IDEDetectionResult {
  // Priority order: Cursor > Windsurf > Copilot
  
  // Check Cursor first (most common for this tool)
  if (cursorAdapter.detect(rootDir)) {
    return {
      detected: 'cursor',
      confidence: 'high',
      reason: 'Found .cursor directory or .cursorrules file',
    };
  }
  
  // Check Windsurf
  if (windsurfAdapter.detect(rootDir)) {
    return {
      detected: 'windsurf',
      confidence: 'high',
      reason: 'Found .windsurf directory or .windsurfrules file',
    };
  }
  
  // Check Copilot
  if (copilotAdapter.detect(rootDir)) {
    return {
      detected: 'copilot',
      confidence: 'medium',
      reason: 'Found .github/copilot-instructions.md file',
    };
  }
  
  // Default to Cursor if .vscode exists (VS Code family)
  if (fs.existsSync(path.join(rootDir, '.vscode'))) {
    return {
      detected: 'cursor',
      confidence: 'low',
      reason: 'Found .vscode directory, defaulting to Cursor format',
    };
  }
  
  // No detection
  return {
    detected: null,
    confidence: 'low',
    reason: 'No IDE markers found',
  };
}

/**
 * Load Paradigm files from .paradigm/ directory
 */
export function loadParadigmFiles(rootDir: string): ParadigmFiles | null {
  const paradigmDir = path.join(rootDir, '.paradigm');
  const paradigmFile = path.join(rootDir, '.paradigm');

  // Check if .paradigm is a directory (new format)
  let configPath: string;
  let specsDir: string;
  let docsDir: string;

  if (fs.existsSync(paradigmDir) && fs.statSync(paradigmDir).isDirectory()) {
    configPath = path.join(paradigmDir, 'config.yaml');
    specsDir = path.join(paradigmDir, 'specs');
    docsDir = path.join(paradigmDir, 'docs');
  } else if (fs.existsSync(paradigmFile) && fs.statSync(paradigmFile).isFile()) {
    // Legacy format: .paradigm is a file
    configPath = paradigmFile;
    specsDir = ''; // No specs in legacy format
    docsDir = '';
  } else {
    return null;
  }
  
  // Load config
  if (!fs.existsSync(configPath)) {
    return null;
  }
  
  let config: ParadigmConfig;
  try {
    const configContent = fs.readFileSync(configPath, 'utf8');
    config = parseParadigmConfig(configContent);
  } catch {
    return null;
  }
  
  // Load specs
  const specs: SpecFiles = {};
  if (specsDir && fs.existsSync(specsDir)) {
    const specFiles = ['logger.md', 'probe.md', 'symbols.md'];
    for (const file of specFiles) {
      const filePath = path.join(specsDir, file);
      if (fs.existsSync(filePath)) {
        const key = file.replace('.md', '');
        specs[key] = fs.readFileSync(filePath, 'utf8');
      }
    }
  }
  
  // Load docs
  const docs: DocFiles = {};
  if (docsDir && fs.existsSync(docsDir)) {
    const docFiles = ['commands.md', 'patterns.md', 'troubleshooting.md'];
    for (const file of docFiles) {
      const filePath = path.join(docsDir, file);
      if (fs.existsSync(filePath)) {
        const key = file.replace('.md', '');
        docs[key] = fs.readFileSync(filePath, 'utf8');
      }
    }
  }
  
  // Load workspace info if configured
  let workspace: ParadigmFiles['workspace'] = undefined;
  const rawConfig = yaml.load(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
  const wsField = rawConfig.workspace;
  if (typeof wsField === 'string') {
    const wsPath = path.resolve(rootDir, wsField);
    if (fs.existsSync(wsPath)) {
      try {
        const wsConfig = yaml.load(fs.readFileSync(wsPath, 'utf8')) as {
          name: string;
          members?: Array<{ name: string; path: string; role?: string; exports?: string[] }>;
        };
        const wsDir = path.dirname(wsPath);
        const currentName = wsConfig.members?.find(
          (m) => path.resolve(wsDir, m.path) === rootDir
        )?.name || path.basename(rootDir);
        workspace = {
          name: wsConfig.name,
          currentMember: currentName,
          members: wsConfig.members || [],
        };
      } catch { /* non-fatal */ }
    }
  }

  // The optional paths the generated text names, as they are now: a line names one only when it exists.
  const present = {
    portal: fs.existsSync(path.join(rootDir, 'portal.yaml')),
    lore: fs.existsSync(path.join(rootDir, '.paradigm', 'lore')),
  };

  // Warpline (T-2026-11-12-001): file-based detection only, honours the
  // integrations.warpline.guidance opt-out.
  const warpline = detectWarpline(rootDir);

  // Enforcement level (resolved from config.yaml; default `none`) so generated
  // files state what the stop hook really does in this project.
  const enforcement = loadEnforcementConfig(rootDir);

  return {
    config,
    specs,
    docs,
    projectName: path.basename(rootDir),
    workspace,
    enforcement,
    present,
    ...(warpline ? { warpline } : {}),
  };
}

/**
 * SyncPlan: what a sync changed, or (dryRun) would change. Passed down by
 * `paradigm migrate` (through syncCommand's `plan` option), which needs the
 * file list and, in a dry run, no writes at all. Paths are relative to rootDir, forward
 * slashes. Without a plan every writer behaves as it always did.
 */
export interface SyncPlan {
  dryRun: boolean;
  changed: string[];
  /**
   * Targets left alone because the path is, or is reached through, a symbolic
   * link (or leaves the project): `<path>: left (<reason>)`, one line each.
   * Filled in a dry run too. The run goes on with the other targets.
   */
  refused?: string[];
  /**
   * Called with the project-relative path of a file that is about to be
   * replaced or removed, before it is. Migrate copies it to the run's backup
   * folder: a throw stops the write, so nothing is lost without a copy
   * (#migrate-instruction-backup).
   */
  backup?: (rel: string) => void;
}

function planRel(rootDir: string, abs: string): string {
  return path.relative(rootDir, abs).split(path.sep).join('/');
}

/**
 * Why the file or folder at `abs` may not be written, renamed or removed, or
 * null when it may (#safe-write): the instruction and config files sit in the
 * project a clone brought, so a symbolic link at the target or at any folder
 * between the project root and it refuses the operation. A refusal is recorded
 * in the plan, named by its project-relative path.
 */
function refusal(plan: SyncPlan | undefined, rootDir: string, abs: string): string | null {
  const rel = relUnder(rootDir, abs);
  const why = rel ? unsafeReason(rootDir, rel) : 'it is not under the project folder';
  if (!why) return null;
  if (plan) {
    const line = `${planRel(rootDir, abs)}: left (${why})`;
    plan.refused ??= [];
    if (!plan.refused.includes(line)) plan.refused.push(line);
  }
  return why;
}

/**
 * Write `content` unless it is already on disk; records the path in the plan
 * and skips the write in a dry run. A refused path (see `refusal`) is left:
 * the reason is returned and nothing is written; null means done.
 */
function planWrite(plan: SyncPlan | undefined, rootDir: string, abs: string, content: string, always = false): string | null {
  const why = refusal(plan, rootDir, abs);
  if (why) return why;
  let before: string | null = null;
  try { before = fs.readFileSync(abs, 'utf8'); } catch { /* absent */ }
  if (before !== content && plan && !plan.changed.includes(planRel(rootDir, abs))) plan.changed.push(planRel(rootDir, abs));
  if (plan?.dryRun) return null;
  if (before === content && !always) return null;
  if (before !== null && before !== content) plan?.backup?.(planRel(rootDir, abs));
  // A temp file beside the target, then a rename; the folders on the way are made by the checked mkdir.
  atomicWriteAt(rootDir, abs, content);
  return null;
}

/** Remove a regular file the adapters own; a refused path is left (the reason is returned). */
function planRemove(plan: SyncPlan | undefined, rootDir: string, abs: string): string | null {
  const why = refusal(plan, rootDir, abs);
  if (why) return why;
  plan?.changed.push(planRel(rootDir, abs));
  if (!plan?.dryRun) {
    plan?.backup?.(planRel(rootDir, abs));
    removeStateFile(abs, { root: rootDir });
  }
  return null;
}

/**
 * The root-level instruction files Paradigm manages as one file each (the
 * single-file adapters' outputs: CLAUDE.md, AGENTS.md, .windsurfrules).
 */
function rootInstructionFiles(): string[] {
  const out: string[] = [];
  for (const [, adapter] of adapters) {
    if (!adapter.multiFile && !adapter.outputPath.includes('/')) out.push(adapter.outputPath);
  }
  return out;
}

/**
 * The other root instruction file `relPath` is a link to, or null. Narrow on
 * purpose (fifth security check, C): `relPath` is itself one of the root
 * instruction files, it is a symbolic link whose text is a RELATIVE name with
 * no folder in it (`CLAUDE.md` or `./CLAUDE.md`), that name is another of the
 * root instruction files, and the file there is a regular file, not a link
 * (one hop). Anything else (an absolute link, a link out of the root, a link
 * to a file Paradigm does not manage, a chain) is not satisfied: it is left
 * and named, as any linked target is. Nothing is ever written through it.
 */
export function satisfiedBy(rootDir: string, relPath: string): string | null {
  const managed = rootInstructionFiles();
  if (!managed.includes(relPath)) return null;
  let text: string;
  try {
    if (!fs.lstatSync(path.join(rootDir, relPath)).isSymbolicLink()) return null;
    text = fs.readlinkSync(path.join(rootDir, relPath));
  } catch {
    return null;
  }
  const name = text.startsWith('./') ? text.slice(2) : text;
  if (name === '' || name === relPath || name.includes('/') || name.includes('\\') || path.isAbsolute(name)) return null;
  if (!managed.includes(name)) return null;
  try {
    if (!fs.lstatSync(path.join(rootDir, name)).isFile()) return null;
  } catch {
    return null;
  }
  return name;
}

/**
 * Sync Paradigm to IDE instruction file(s)
 */
export function syncToIDE(
  rootDir: string,
  ideName: string,
  files: ParadigmFiles,
  force: boolean = false,
  plan?: SyncPlan,
): SyncResult {
  const adapter = getAdapter(ideName);
  
  if (!adapter) {
    return {
      success: false,
      ide: ideName,
      outputPath: '',
      message: `Unknown IDE: ${ideName}. Available: ${getAdapterNames().join(', ')}`,
    };
  }
  
  const outputPath = path.join(rootDir, adapter.outputPath);
  
  try {
    // The Cursor Warpline rule exists only while Warpline is detected; any sync
    // (not only `sync cursor`) deletes a stale copy so Cursor stops loading it.
    removeStaleWarplineRule(rootDir, files, plan);

    // Handle multi-file adapters (like modern Cursor format)
    if (adapter.multiFile && adapter.generateFiles) {
      return syncMultiFileAdapter(rootDir, adapter, files, force, plan);
    }
    
    // A root instruction file that is a link to another one Paradigm manages (AGENTS.md -> CLAUDE.md): that file
    // serves for both. Nothing is written here and it is not a left file.
    const servedBy = satisfiedBy(rootDir, adapter.outputPath);
    if (servedBy) {
      return { success: true, ide: ideName, outputPath, message: `${adapter.outputPath}: satisfied by ${servedBy}`, satisfiedBy: servedBy };
    }

    // Single file adapter (force is accepted for compatibility: the managed region decides what is replaced)
    const written = writeManagedFile(rootDir, adapter.outputPath, adapter.generate(files), files, adapter.name, plan);
    if ('error' in written) {
      return { success: false, ide: ideName, outputPath, message: written.error, ...(written.left ? { left: true } : {}) };
    }
    return {
      success: true,
      ide: ideName,
      outputPath,
      message: `Generated ${adapter.outputPath}${written.backupNote}`,
    };
  } catch (error) {
    return {
      success: false,
      ide: ideName,
      outputPath,
      message: `Failed to write ${adapter.outputPath}: ${(error as Error).message}`,
    };
  }
}

/**
 * Every other adapter's current output, scoped rule files included: their
 * lines count as generated when deciding whether an old file needs a backup.
 * Since 9.0 the project's conventions and the long commit form are written
 * only to the scoped Cursor and Copilot files, and an 8.x CLAUDE.md, AGENTS.md
 * or .windsurfrules carries both.
 */
function otherGeneratedTexts(files: ParadigmFiles, self: string): string[] {
  const out: string[] = [];
  for (const [name, a] of adapters) {
    if (name === self) continue;
    try {
      if (a.multiFile && a.generateFiles) {
        for (const f of a.generateFiles(files)) out.push(f.content);
      } else {
        out.push(a.generate(files));
      }
    } catch {
      // a generator that cannot run here only costs a needless backup
    }
  }
  return out;
}

/**
 * #managed-region: write `generated` into the file at `relPath` (relative to
 * rootDir). Paradigm replaces only the text between its markers; anything the
 * user wrote outside them is kept (T-2026-11-24-004 item 1). A Warpline block
 * already in the file is kept byte for byte. A pre-marker file holding lines a
 * person probably wrote is saved to .paradigm/backups/ first. Broken markers:
 * nothing is written and `error` says why.
 */
function writeManagedFile(
  rootDir: string,
  relPath: string,
  generated: string,
  files: ParadigmFiles,
  self: string,
  plan?: SyncPlan,
): { backupNote: string } | { error: string; left?: true } {
  const outputPath = path.join(rootDir, relPath);
  const display = path.relative(rootDir, outputPath).split(path.sep).join('/');
  // Checked before the file is read: a linked target is neither merged from nor written to.
  // `left`: the reason is a link on the path (a refusal), which a caller reports as left, not as a failure.
  const linked = refusal(plan, rootDir, outputPath);
  if (linked) return { error: `Left ${display} unchanged: ${linked}`, left: true };
  const existing = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : null;
  const merged = mergeManagedRegion(existing, generated, { alsoGenerated: () => otherGeneratedTexts(files, self) });
  if (merged.error !== undefined || merged.content === undefined) {
    return { error: `Left ${display} unchanged: ${merged.error ?? 'nothing to write'}` };
  }
  let backupNote = '';
  if (merged.backup && existing !== null && merged.content !== existing) {
    // A file written by an older Paradigm, with hand edits: save it before it becomes the managed region.
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
    const backupDir = path.join(rootDir, '.paradigm', 'backups');
    const backupPath = path.join(backupDir, `${path.basename(outputPath)}.${stamp}.bak`);
    const noBackup = refusal(plan, rootDir, backupPath);
    if (noBackup) return { error: `Left ${display} unchanged: its backup could not be saved (${noBackup})`, left: true };
    if (!plan?.dryRun) atomicWriteAt(rootDir, backupPath, existing);
    backupNote = ` (previous version saved to ${path.relative(rootDir, backupPath)}; what you wrote by hand is still in the file, outside the paradigm markers)`;
  }
  const why = planWrite(plan, rootDir, outputPath, merged.content);
  if (why) return { error: `Left ${display} unchanged: ${why}`, left: true };
  return { backupNote };
}

/** Delete .cursor/rules/paradigm-warpline.mdc when Warpline is not detected (T-2026-11-12-001). */
function removeStaleWarplineRule(rootDir: string, files: ParadigmFiles, plan?: SyncPlan): void {
  if (files.warpline) return;
  const stale = path.join(rootDir, cursorAdapter.outputPath, CursorAdapter.WARPLINE_RULE);
  let there = true;
  try { fs.lstatSync(stale); } catch { there = false; }
  if (!there) return;
  planRemove(plan, rootDir, stale);
}

/**
 * Sync multi-file adapter (generates directory of files)
 */
function syncMultiFileAdapter(
  rootDir: string,
  adapter: IDEAdapter,
  files: ParadigmFiles,
  _force: boolean,
  plan?: SyncPlan,
): SyncResult {
  const outputDir = path.join(rootDir, adapter.outputPath);
  const dry = plan?.dryRun === true;

  // Generate files (pass rootDir for adapters that need to load additional config)
  const generatedFiles = adapter.generateFiles!(files, rootDir);
  
  // Write each file
  const writtenFiles: string[] = [];
  const refused: string[] = [];
  // True once a target was not written for a reason other than a link on its path (broken markers).
  let failed = false;
  const backupNotes: string[] = [];
  for (const file of generatedFiles) {
    // Handle relative paths (e.g., ../copilot-instructions.md for Copilot)
    let filePath: string;
    if (file.path.startsWith('../')) {
      filePath = path.join(outputDir, file.path);
    } else {
      filePath = path.join(outputDir, file.path);
    }
    
    if (file.managed) {
      // A file a person may edit (.github/copilot-instructions.md): same merge rules as single-file adapters.
      const written = writeManagedFile(rootDir, path.relative(rootDir, filePath), file.content, files, adapter.name, plan);
      if ('error' in written) {
        refused.push(written.error);
        if (!written.left) failed = true;
        continue;
      }
      backupNotes.push(written.backupNote);
    } else {
      // One refused file (a linked rules folder) is named and left; the others are still written.
      const why = planWrite(plan, rootDir, filePath, file.content, true);
      if (why) {
        refused.push(`Left ${planRel(rootDir, filePath)} unchanged: ${why}`);
        continue;
      }
    }
    writtenFiles.push(file.path);
  }
  
  // Files this adapter owns and did not generate this time (a rule 9.0 retired,
  // or the conventions rule of a project with no conventions): deleted, or the
  // host keeps loading them. Each was rewritten whole on every earlier sync.
  const generatedNames = new Set(generatedFiles.map((f) => f.path));
  for (const name of adapter.removableFiles ?? []) {
    if (generatedNames.has(name)) continue;
    const stale = path.join(outputDir, name);
    let there = true;
    try { fs.lstatSync(stale); } catch { there = false; }
    if (!there) continue;
    const why = planRemove(plan, rootDir, stale);
    if (why) refused.push(`Left ${planRel(rootDir, stale)} in place: ${why}`);
  }

  // Clean up legacy files when migrating to modern format
  if (adapter.name === 'cursor') {
    const legacyCursorrules = path.join(rootDir, '.cursorrules');
    if (fs.existsSync(legacyCursorrules)) {
      // Rename to .cursorrules.bak for safety
      const backupPath = path.join(rootDir, '.cursorrules.bak');
      const why = refusal(plan, rootDir, legacyCursorrules) ?? refusal(plan, rootDir, backupPath);
      if (why) {
        refused.push(`Left .cursorrules in place: ${why}`);
      } else if (!fs.existsSync(backupPath)) {
        plan?.changed.push('.cursorrules', '.cursorrules.bak');
        if (!dry) safeRename(legacyCursorrules, backupPath, { root: rootDir });
      }
    }
  }
  
  // Count files in the main directory (excluding parent references)
  const mainDirFiles = writtenFiles.filter(f => !f.startsWith('../'));
  const extraFiles = writtenFiles.filter(f => f.startsWith('../'));
  
  let message = `Generated ${mainDirFiles.length} files in ${adapter.outputPath}/`;
  if (extraFiles.length > 0) {
    message += ` + ${extraFiles.length} additional file(s)`;
  }
  
  message += backupNotes.join('');
  if (refused.length > 0) {
    return { success: false, ide: adapter.name, outputPath: outputDir, message: `${refused.join('; ')} (${message})`, ...(failed ? {} : { left: true }) };
  }
  return {
    success: true,
    ide: adapter.name,
    outputPath: outputDir,
    message,
  };
}

/**
 * What `paradigm shift` writes, and what a bare `paradigm sync` writes in a
 * project that has none of these files yet (T-2026-12-13-002 item 4).
 */
export const DEFAULT_SYNC_TARGETS: readonly string[] = ['claude', 'cursor', 'copilot', 'windsurf', 'agents'];

/** Files whose presence means a target is already in use (its output, current or legacy). */
const TARGET_OUTPUTS: Record<string, string[]> = {
  claude: ['CLAUDE.md'],
  cursor: ['.cursor/rules', '.cursorrules'],
  copilot: ['.github/copilot-instructions.md', '.github/instructions'],
  windsurf: ['.windsurfrules'],
  agents: ['AGENTS.md'],
};

/**
 * Targets a bare `paradigm sync` regenerates: every target whose instruction
 * file already exists in the project, in DEFAULT_SYNC_TARGETS order; when none
 * exists, all of DEFAULT_SYNC_TARGETS (what shift writes). It never adds a
 * target the project dropped, and it no longer picks one IDE by detection
 * (detectIDE chose Cursor first, and never claude or agents).
 */
export function resolveSyncTargets(rootDir: string): string[] {
  // lstat: a target whose file is a symbolic link (dangling or not) is in use; sync then leaves it and says so.
  const there = (rel: string): boolean => {
    try { fs.lstatSync(path.join(rootDir, rel)); return true; } catch { return false; }
  };
  const present = DEFAULT_SYNC_TARGETS.filter((name) => (TARGET_OUTPUTS[name] ?? []).some(there));
  return present.length > 0 ? present : [...DEFAULT_SYNC_TARGETS];
}

/**
 * Sync to all IDEs
 */
export function syncToAllIDEs(
  rootDir: string,
  files: ParadigmFiles,
  force: boolean = false
): SyncResult[] {
  const results: SyncResult[] = [];

  for (const [name] of adapters) {
    results.push(syncToIDE(rootDir, name, files, force));
  }

  return results;
}

/**
 * Write MCP configuration for an IDE
 */
export function writeMcpConfig(
  rootDir: string,
  ideName: string,
  plan?: SyncPlan,
): { success: boolean; path: string; message: string } {
  const adapter = getAdapter(ideName);

  if (!adapter || !adapter.generateMcpConfig) {
    return {
      success: false,
      path: '',
      message: `IDE ${ideName} does not support MCP configuration`,
    };
  }

  const mcpConfig = adapter.generateMcpConfig(rootDir);
  let configPath: string;

  // Determine the config path based on IDE
  // Cursor reads from .cursor/mcp.json (project-level)
  // Claude Code reads from .mcp.json at project root
  switch (ideName) {
    case 'cursor':
      configPath = path.join(rootDir, '.cursor', 'mcp.json');
      break;
    case 'claude':
      configPath = path.join(rootDir, '.mcp.json');
      break;
    default:
      return {
        success: false,
        path: '',
        message: `Unknown MCP config path for ${ideName}`,
      };
  }

  try {
    // Checked before the file is read: a linked config is neither merged from nor written to.
    const linked = refusal(plan, rootDir, configPath);
    if (linked) {
      return { success: false, path: configPath, message: `Left ${path.relative(rootDir, configPath)} unchanged: ${linked}` };
    }

    // Merge with existing config if present
    let existingConfig: Record<string, unknown> = {};
    if (fs.existsSync(configPath)) {
      const content = fs.readFileSync(configPath, 'utf8');
      existingConfig = JSON.parse(content);
    }

    // Merge MCP servers
    const mergedConfig = {
      ...existingConfig,
      mcpServers: {
        ...(existingConfig.mcpServers as Record<string, unknown> || {}),
        ...mcpConfig.mcpServers,
      },
    };

    // For Claude, also add permissions for paradigm commands
    if (ideName === 'claude') {
      const existingPermissions = (existingConfig.permissions as Record<string, string[]>) || {};
      const existingAllow = existingPermissions.allow || [];
      
      // Add paradigm command permission if not already present
      const paradigmPermission = 'Bash(paradigm *)';
      if (!existingAllow.includes(paradigmPermission)) {
        (mergedConfig as Record<string, unknown>).permissions = {
          ...existingPermissions,
          allow: [...existingAllow, paradigmPermission],
        };
      }
    }

    const why = planWrite(plan, rootDir, configPath, JSON.stringify(mergedConfig, null, 2), true);
    if (why) {
      return { success: false, path: configPath, message: `Left ${path.relative(rootDir, configPath)} unchanged: ${why}` };
    }

    return {
      success: true,
      path: configPath,
      message: `MCP configuration written to ${path.relative(rootDir, configPath)}`,
    };
  } catch (error) {
    return {
      success: false,
      path: configPath,
      message: `Failed to write MCP config: ${(error as Error).message}`,
    };
  }
}

/**
 * Write nested context files (e.g., CLAUDE.md in directories with .purpose)
 */
export function writeNestedContexts(
  rootDir: string,
  ideName: string,
  files: ParadigmFiles
): { success: boolean; count: number; message: string } {
  const adapter = getAdapter(ideName);

  if (!adapter || !adapter.generateNestedContexts) {
    return {
      success: false,
      count: 0,
      message: `IDE ${ideName} does not support nested contexts`,
    };
  }

  try {
    const generatedFiles = adapter.generateNestedContexts(rootDir, files);

    const left: string[] = [];
    let written = 0;
    for (const file of generatedFiles) {
      const filePath = path.join(rootDir, file.path);
      const why = planWrite(undefined, rootDir, filePath, file.content, true);
      if (why) left.push(`${file.path} (${why})`);
      else written++;
    }

    return {
      success: left.length === 0,
      count: written,
      message: `Generated ${written} nested context files${left.length ? `; left ${left.join(', ')}` : ''}`,
    };
  } catch (error) {
    return {
      success: false,
      count: 0,
      message: `Failed to write nested contexts: ${(error as Error).message}`,
    };
  }
}
