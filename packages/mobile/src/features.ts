import { NO_FEATURES, type FeatureFlags } from '@wasly/shared';

/** The next build's switches as the server sent them; anything missing counts as off. */
export function featuresOf(from: { features?: Partial<FeatureFlags> } | null | undefined): FeatureFlags {
  return { ...NO_FEATURES, ...(from?.features ?? {}) };
}
