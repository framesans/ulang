// Cleans imported cards and compares their fronts without regard to case.
import { CARD_FIELD_LIMITS } from '../config.mjs';

export const frontKey = front => front.trim().toLowerCase();

export function cleanImportCards(cards, existingFronts) {
  const seen = new Set(existingFronts.map(frontKey));
  const result = [];
  for (const card of cards) {
    if (!card || typeof card !== 'object') continue;
    const cleaned = Object.fromEntries(Object.entries(CARD_FIELD_LIMITS).map(([field, max]) => {
      const value = typeof card[field] === 'string' ? card[field].trim() : '';
      return [field, value.slice(0, max).replace(/[\uD800-\uDBFF]$/u, '').trimEnd()];
    }));
    const key = frontKey(cleaned.front);
    if (!key || !cleaned.back || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}
