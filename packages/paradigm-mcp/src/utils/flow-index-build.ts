/**
 * #flow-index-build — the flow index built from the flows defined in .purpose files. `paradigm reindex` saves it as
 * .paradigm/flow-index.json; the loop checks call buildFlowIndex in memory, so an index that is old or missing never
 * answers for them. The flows come from the shared reader (purpose-core extractFlows), the one the symbol index uses.
 */
import * as path from 'path';
import type { FlowIndex, TestableFlow, FlowStep } from '@a-company/premise-core';
import { extractFlows, parsePurposeFile, type FlowSource, type ParsedPurposeFile } from '@a-company/purpose-core';

/**
 * The flows these .purpose files define, by id with no `$`: the same flows, ids and last-one-wins rule as the symbol
 * index. A file that does not parse gives none (its caller reports it).
 */
export function readPurposeFlows(rootDir: string, purposeFiles: readonly string[]): Map<string, FlowSource> {
  const parsed: ParsedPurposeFile[] = [];
  for (const filePath of purposeFiles) {
    const { data } = parsePurposeFile(filePath, rootDir);
    if (data) parsed.push({ filePath, data });
  }
  return extractFlows(parsed);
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

  for (const [id, { item, filePath, written }] of readPurposeFlows(rootDir, purposeFiles)) {
    const flowId = `$${id}`;
    const steps = flowSteps(item.steps);
    if (steps.length === 0) {
      unusable.push(flowId);
      continue;
    }
    flows[flowId] = {
      id: flowId,
      description: item.description || '',
      // the index carries these two as the file has them
      trigger: written?.trigger as TestableFlow['trigger'],
      steps,
      validation: written?.validation as TestableFlow['validation'],
      definedIn: path.relative(rootDir, filePath),
    };
    indexFlowSymbols(flowId, steps, symbolToFlows);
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

/** The steps of a flow as the flow index has them. A step that says neither what it does nor a symbol is left out. */
function flowSteps(steps: unknown): FlowStep[] {
  if (!Array.isArray(steps)) return [];

  const result: FlowStep[] = [];
  for (let i = 0; i < steps.length; i++) {
    const step: unknown = steps[i];
    // a step written as a symbol ('#profile-form', '^profile-owner') is the spec's form (docs/specs/paradigm-9.md B2)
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
