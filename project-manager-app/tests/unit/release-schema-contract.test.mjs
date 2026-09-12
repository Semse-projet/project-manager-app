import test from 'node:test';
import assert from 'node:assert/strict';
import { migrationHistoryProblems } from '../../scripts/release-schema-contract.mjs';
const expected = new Map([['001_core', 'sha1'], ['002_live', 'sha2']]);
const row = (migration_name, checksum, extra = {}) => ({ migration_name, checksum, finished_at: new Date(), rolled_back_at: null, ...extra });
test('release requires every migration with exact checksum, including failures and unknown history', () => {
  assert.deepEqual(migrationHistoryProblems(expected, [row('001_core','sha1'), row('002_live','sha2')]), []);
  assert.match(migrationHistoryProblems(expected, [row('001_core','wrong')]).join(), /Checksum mismatch.*Pending migration/);
  assert.match(migrationHistoryProblems(expected, [row('001_core','sha1',{ finished_at: null })]).join(), /Incomplete migration/);
  assert.match(migrationHistoryProblems(expected, [row('003_unknown','sha3')]).join(), /Unknown migration/);
  assert.match(migrationHistoryProblems(expected, [row('001_core','sha1'), row('001_core','sha1')]).join(), /Duplicate migration history/);
  assert.match(migrationHistoryProblems(expected, [row('001_core','sha1',{ rolled_back_at: new Date() })]).join(), /Pending migration: 001_core/);
});
