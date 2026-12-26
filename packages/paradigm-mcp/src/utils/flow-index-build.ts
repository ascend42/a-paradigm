/**
 * #flow-index-build — the flow index built from the flows defined in .purpose files (premise-core's aggregation of
 * the `flows:` sections). `paradigm reindex` saves it as .paradigm/flow-index.json; the loop checks call buildFlowIndex
 * in memory, so their answer never depends on a saved file.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import type { FlowIndex, TestableFlow, FlowStep } from '@a-company/premise-core';

// ============================================================================
// Flow index (.paradigm/flow-index.json) from the flows in the .purpose files. Reindex writes it; the loop checks
// build it in memory from the same files, so a flow index that is old or missing never answers for them.
// ============================================================================

interface ExtendedFlowDefinition {
  description?: string;
  trigger?: string;
  steps?: Array<{
    id: string;
    action: string;
    symbol?: string;
    expect?: string;
  }>;
  validation?: {
    command?: string;
    manual?: string;
  };
  gates?: string[];
  signals?: string[];
  components?: string[];
}

/**
 * The flow index of the flows in these .purpose files. `unusable` (optional) receives the id of each declared flow that
 * was left out: a flow with no usable steps, or one whose definition is empty (the loop checks report these).
 */
export function buildFlowIndex(
  rootDir: string,
  purposeFiles: string[],
  unusable: string[] = [],
): FlowIndex | null {
  const flows: Record<string, TestableFlow> = {};
  const symbolToFlows: Record<string, string[]> = {};

  for (const filePath of purposeFiles) {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const data = yaml.load(content) as { flows?: Record<string, ExtendedFlowDefinition> | unknown[] };

      if (!data?.flows) continue;

      if (Array.isArray(data.flows)) {
        for (const flowItem of data.flows) {
          const flow = flowItem as { name: string; description?: string; steps?: unknown[] };
          if (!flow.name) continue;

          const flowId = `$${flow.name}`;
          const steps = parseFlowSteps(flow.steps);
          if (steps.length === 0) unusable.push(flowId);

          if (steps.length > 0) {
            flows[flowId] = {
              id: flowId,
              description: flow.description || '',
              steps,
              definedIn: path.relative(rootDir, filePath),
            };
            indexFlowSymbols(flowId, steps, symbolToFlows);
          }
        }
      } else {
        for (const [name, flowDef] of Object.entries(data.flows as Record<string, ExtendedFlowDefinition>)) {
          const flowId = name.startsWith('$') ? name : `$${name}`;
          const steps = parseFlowSteps(flowDef?.steps);
          if (steps.length === 0) unusable.push(flowId);

          if (steps.length > 0) {
            flows[flowId] = {
              id: flowId,
              description: flowDef.description || '',
              trigger: flowDef.trigger,
              steps,
              validation: flowDef.validation,
              definedIn: path.relative(rootDir, filePath),
            };
            indexFlowSymbols(flowId, steps, symbolToFlows);
          }
        }
      }
    } catch {
      // Skip files that can't be parsed
    }
  }

  if (Object.keys(flows).length === 0) {
    return null;
  }

  return {
    version: '1.0',
    generatedAt: new Date().toISOString(),
    flows,
    symbolToFlows,
  };
}

function parseFlowSteps(steps: unknown[] | undefined): FlowStep[] {
  if (!steps || !Array.isArray(steps)) return [];

  const result: FlowStep[] = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    // a step written as a symbol ('#profile-form', '^profile-owner') is the spec's form (docs/specs/paradigm-9.md B2) and
    // the shared purpose reader (@a-company/purpose-core extractFlows) keeps it: the index keeps it too (item 7)
    if (typeof step === 'string' && step.trim() !== '') {
      const symbol = step.trim();
      result.push({ id: `step-${i + 1}`, action: symbol, symbol });
      continue;
    }
    if (typeof step === 'object' && step !== null) {
      const s = step as Record<string, unknown>;
      const action = (s.action as string) || (s.description as string) || (s.component as string) || '';
      if (action) {
        result.push({
          id: (s.id as string) || `step-${i + 1}`,
          action,
          symbol: (s.symbol as string | undefined) || (s.component as string | undefined),
          expect: s.expect as string | undefined,
        });
      }
    }
  }
  return result;
}

function indexFlowSymbols(
  flowId: string,
  steps: FlowStep[],
  symbolToFlows: Record<string, string[]>,
): void {
  for (const step of steps) {
    if (step.symbol) {
      if (!symbolToFlows[step.symbol]) {
        symbolToFlows[step.symbol] = [];
      }
      if (!symbolToFlows[step.symbol].includes(flowId)) {
        symbolToFlows[step.symbol].push(flowId);
      }
    }
  }
}
