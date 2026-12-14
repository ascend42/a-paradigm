/**
 * Legacy Configuration Types (renamed from horizon-config.ts)
 * Defines the structure of .paradigm configuration files
 *
 * Note: "Horizon" was the original codename. Interface names kept for backwards compatibility.
 */

import * as yaml from 'js-yaml';

export interface HorizonConfig {
  version: string;
  project?: string;
  'agent-guidelines': AgentGuidelines;
  'symbol-system': SymbolSystem;
  states?: StateDefinitions;
  'purpose-required': PurposeRequirement[];
  conventions: string[];
  scan?: ScanSettings;
  logging?: LoggingConfig;
}

export interface LoggingConfig {
  /** Include logging rules in generated IDE instructions */
  enforce: boolean;
  /** Default log level */
  'default-level'?: 'debug' | 'info' | 'warn' | 'error';
  /** Map directory patterns to symbol types */
  'symbol-mapping'?: Record<string, string>;
}

export interface ScanSettings {
  /** Enable scan protocol in cursorrules */
  enabled: boolean;
  /** Auto-include scan protocol when scan-index.json exists */
  autoInclude: boolean;
  /** Custom visual tag mappings for components */
  visualTagMappings?: Record<string, string[]>;
  /** Screen definitions for better UI mapping */
  screens?: Record<string, {
    route?: string;
    components?: string[];
    features?: string[];
  }>;
  /** Custom instructions to include in scan protocol */
  customInstructions?: string[];
}

export interface AgentGuidelines {
  overview: string;
  'how-to-use': string[];
  'update-rules': string[];
}

export interface SymbolSystem {
  '#': SymbolDefinition; // Components
  '$': SymbolDefinition; // Flows
  '^': SymbolDefinition; // Gates
  '!': SymbolDefinition; // Signals
  '~': SymbolDefinition; // Aspects
  [key: string]: SymbolDefinition; // Allow legacy keys during migration
}

export interface SymbolDefinition {
  name: string;
  description: string;
  owner: 'purpose' | 'portal' | 'premise' | 'shared';
  examples: string[];
}

export interface PurposeRequirement {
  pattern: string;
  depth: number;
}

export interface StateDefinitions {
  [category: string]: StateCategory;
}

export interface StateCategory {
  [stateName: string]: StateDefinition | boolean;
}

export interface StateDefinition {
  type: 'boolean' | 'enum' | 'array' | 'string' | 'number';
  default?: unknown;
  values?: string[];
  description?: string;
}

/**
 * Parse YAML config
 */
export function parseHorizonConfig(content: string): HorizonConfig {
  return yaml.load(content) as HorizonConfig;
}
