/** Pure read-only release checks; no baseline, repair, backfill or DDL. */
export function migrationHistoryProblems(expected, rows) {
  const problems = [];
  const applied = new Map();
  for (const row of rows) {
    if (row.rolled_back_at) continue;
    if (!row.finished_at) { problems.push(`Incomplete migration: ${row.migration_name}`); continue; }
    if (applied.has(row.migration_name)) problems.push(`Duplicate migration history: ${row.migration_name}`);
    applied.set(row.migration_name, row.checksum);
    if (!expected.has(row.migration_name)) problems.push(`Unknown migration: ${row.migration_name}`);
  }
  for (const [name, checksum] of expected) {
    if (!applied.has(name)) problems.push(`Pending migration: ${name}`);
    else if (applied.get(name) !== checksum) problems.push(`Checksum mismatch: ${name}`);
  }
  return problems;
}
