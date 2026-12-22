import { NO_FEATURES, type FeatureFlags } from '@wasly/shared';

/** The last switches the server sent, so a screen opens the right way at once instead of changing under the finger. */
let last: Partial<FeatureFlags> = {};

/** The next build's switches as the server sent them; anything missing counts as off. */
export function featuresOf(from: { features?: Partial<FeatureFlags> } | null | undefined): FeatureFlags {
  if (from?.features) last = from.features;
  return { ...NO_FEATURES, ...(from ? (from.features ?? {}) : last) };
}
