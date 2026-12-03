import 'dotenv/config';
import {readFile} from 'node:fs/promises';
import mongoose from 'mongoose';
import {applyStudentUserLinkReconciliation, planStudentUserLinkReconciliation, StudentUserLinkReconciliationError, type StudentUserLinkMapping} from '../src/services/student-user-link-reconciliation';

class ReconciliationCliError extends Error {}

function argument(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find(value => value.startsWith(prefix))?.slice(prefix.length);
}

async function main(): Promise<void> {
  const manifestPath = argument('manifest');
  const apply = process.argv.includes('--apply');
  const confirmation = argument('confirm');
  const approvalReference = argument('approval-reference');
  if (!manifestPath) throw new ReconciliationCliError('Provide --manifest=<reviewed-json-file>. Dry-run is the default.');
  if (apply && (confirmation !== 'APPLY-STUDENT-USER-LINKS' || !approvalReference)) {
    throw new ReconciliationCliError('Apply requires --confirm=APPLY-STUDENT-USER-LINKS and --approval-reference=<approved-change>.');
  }
  if (!process.env.MONGODB_URI) throw new ReconciliationCliError('MONGODB_URI is required.');
  const parsed: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (!Array.isArray(parsed)) throw new ReconciliationCliError('Manifest must be a JSON array.');
  const mappings = parsed as StudentUserLinkMapping[];
  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: process.env.MONGODB_DB || 'school_management',
    autoIndex: false,
  });
  try {
    const db = mongoose.connection.db;
    if (!db) throw new ReconciliationCliError('MongoDB connection is unavailable.');
    const result = apply
      ? await applyStudentUserLinkReconciliation(db, mappings, approvalReference!)
      : await planStudentUserLinkReconciliation(db, mappings);
    console.log(JSON.stringify({mode: apply ? 'apply' : 'dry-run', approvalReference: apply ? approvalReference : undefined, plan: result}));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(error => {
  const message = error instanceof StudentUserLinkReconciliationError || error instanceof ReconciliationCliError
    ? error.message
    : 'Unexpected reconciliation error; database values and driver details were suppressed.';
  console.error(`[student-user-link-reconciliation] ${message}`);
  process.exitCode = 1;
});
