export function readSessionVersion(value: unknown): number | null {
  // Older tokens with a valid immutable ID remain compatible at version zero.
  if (value === undefined) return 0;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
