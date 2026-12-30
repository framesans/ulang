// Checks that text fields contain text and fit their length limit.
export function field(value, maxLength) {
  return typeof value === 'string' && value.trim() && value.length <= maxLength;
}
