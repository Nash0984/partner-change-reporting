/** The amount for a household of this size, adding the per-person amount above the largest size in the table. */
export function lookupTable(table, size) {
  const s = Math.max(1, Math.trunc(Number(size) || 1));
  if (table[s] !== undefined) return table[s];
  if (s >= 18 && table.size18OrMore) return table.size18OrMore;
  const keys = Object.keys(table)
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const maxKey = keys[keys.length - 1];
  return table[maxKey] + (s - maxKey) * (table.perAdditional || 0);
}
