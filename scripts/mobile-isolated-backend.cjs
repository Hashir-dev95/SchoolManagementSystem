// Start only the dedicated local mobile development replica set. No .env is loaded.
const {createRequire} = require('node:module');
const {randomUUID} = require('node:crypto');
const {spawn} = require('node:child_process');
const {readFileSync} = require('node:fs');
const {join, resolve} = require('node:path');
const {tmpdir} = require('node:os');

const root = resolve(__dirname, '..');
const backend = join(root, 'backend');
const backendRequire = createRequire(join(backend, 'package.json'));
const mongoose = backendRequire('mongoose');
const database = 'hira_mobile_dev_isolated';
const replicaSet = 'rsMobileDev';
const uri = `mongodb://127.0.0.1:27018/${database}?replicaSet=${replicaSet}&directConnection=true`;

async function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.length === 1 && args[0] === '--check';
  const syntheticApprovals = args.length === 2 && args[0] === '--synthetic-academic-approvals' ? args[1] : undefined;
  if (args.length && !checkOnly && !syntheticApprovals) throw new Error('Unsupported option');
  const secret = process.env.MOBILE_DEV_JWT_SECRET;
  if (!process.argv.includes('--check') && (!secret || Buffer.byteLength(secret) < 32)) {
    throw new Error('Set MOBILE_DEV_JWT_SECRET to a private value of at least 32 bytes');
  }
  let academicAuthority;
  try {
    await mongoose.connect(uri, {dbName: database, serverSelectionTimeoutMS: 4000, autoIndex: false});
    const db = mongoose.connection.db;
    const hello = await db.admin().command({hello: 1});
    if (db.databaseName !== database || hello.setName !== replicaSet || !hello.isWritablePrimary) {
      throw new Error('Local database identity or replica-set primary did not match');
    }
    if (syntheticApprovals) {
      const fixture = JSON.parse(readFileSync(syntheticApprovals, 'utf8'));
      const account = fixture.accounts?.principal;
      if (fixture.database !== database || !account || !/\.(invalid|test)$/i.test(account.email) || !/synthetic/i.test(account.fullName)) {
        throw new Error('Synthetic Principal credentials are required');
      }
      const principal = await db.collection('users').findOne({email: account.email.toLowerCase(), role: 'principal', isActive: true});
      const branch = principal?.branchId && await db.collection('branches').findOne({_id: principal.branchId, isActive: true});
      if (!principal || principal.fullName !== account.fullName || !branch || !/^Synthetic School /i.test(branch.name)) {
        throw new Error('Synthetic Principal and Branch could not be verified');
      }
      academicAuthority = JSON.stringify({[String(principal._id)]: {branchId: String(branch._id), types: ['lesson_plan', 'result']}});
    }
  } finally {
    await mongoose.disconnect();
  }
  console.log('[mobile-dev] Isolated local replica-set identity verified.');
  if (checkOnly) return;
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: backend,
    stdio: 'inherit',
    env: {...process.env, MONGODB_URI: uri, MONGODB_DB: database, PORT: '5000', JWT_SECRET: secret,
      MOBILE_DEV_LOOPBACK_ONLY: '1', DOTENV_CONFIG_PATH: join(tmpdir(), `hira-no-env-${randomUUID()}`),
      ...(academicAuthority ? {PRINCIPAL_APPROVAL_AUTHORITY: academicAuthority} : {})},
  });
  const stop = () => child.kill();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  child.once('error', () => { console.error('[mobile-dev] Backend could not start.'); process.exitCode = 1; });
  child.once('exit', code => { process.exitCode = code ?? 1; });
}
main().catch(error => {
  // Driver errors may contain connection details. Never print them.
  console.error('[mobile-dev] Startup unavailable. Verify the private JWT setting and local rsMobileDev primary on port 27018.');
  process.exitCode = 1;
});
