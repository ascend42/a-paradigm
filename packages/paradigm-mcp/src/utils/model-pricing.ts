/**
 * #model-pricing: the one table of model tiers, API ids, display names and
 * prices. The CLI (`packages/paradigm/src/core/agent-provider.ts`,
 * `core/providers/claude.ts`), the orchestration cost preview and the session
 * tracker all read it, so a price or id is changed in one place.
 *
 * Prices are USD per 1M tokens (input / output), from the Claude platform
 * docs read on 2026-12-21. Haiku's is its base price (the docs list it as
 * "from"). This table says what a tier costs and what it is called; it sets no
 * default: which tier an agent runs on is decided elsewhere
 * (DEFAULT_TIER_MODELS, the agent spawner).
 *
 * No imports: the CLI bundles this file from source.
 */

export const MODEL_TABLE = {
  fable: { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', input: 8.0, output: 40.0 },
  opus: { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', input: 4.0, output: 20.0 },
  sonnet: { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', input: 2.0, output: 10.0 },
  haiku: { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', input: 0.1, output: 0.5 },
} as const;

/** A model tier name. Adding a row above adds a tier everywhere. */
export type ModelTier = keyof typeof MODEL_TABLE;

/** A model's API id. */
export type ModelId = (typeof MODEL_TABLE)[ModelTier]['id'];

export interface ModelPrice {
  input: number;
  output: number;
}

function mapTable<K extends string, V>(key: (tier: ModelTier) => K, value: (tier: ModelTier) => V): Record<K, V> {
  const out = {} as Record<K, V>;
  for (const tier of Object.keys(MODEL_TABLE) as ModelTier[]) out[key(tier)] = value(tier);
  return out;
}

/** Price by tier name (`opus`). */
export const TIER_PRICING: Readonly<Record<ModelTier, ModelPrice>> = Object.freeze(
  mapTable(
    (tier) => tier,
    (tier) => ({ input: MODEL_TABLE[tier].input, output: MODEL_TABLE[tier].output }),
  ),
);

/** API id by tier name. */
export const TIER_MODEL_IDS: Readonly<Record<ModelTier, ModelId>> = Object.freeze(
  mapTable(
    (tier) => tier,
    (tier) => MODEL_TABLE[tier].id,
  ),
);

/** Price and display name by API id (`claude-opus-5-5`). */
export const MODEL_ID_PRICING: Readonly<Record<ModelId, ModelPrice & { name: string }>> = Object.freeze(
  mapTable(
    (tier) => MODEL_TABLE[tier].id,
    (tier) => ({ input: MODEL_TABLE[tier].input, output: MODEL_TABLE[tier].output, name: MODEL_TABLE[tier].name }),
  ),
);
