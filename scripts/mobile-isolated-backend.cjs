// Start only the dedicated local mobile development replica set. No .env is loaded.
const {createRequire} = require('node:module');
const {randomUUID} = require('node:crypto');
const {spawn} = require('node:child_process');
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
  if (process.argv.slice(2).some(arg => arg !== '--check')) throw new Error('Unsupported option');
  const secret = process.env.MOBILE_DEV_JWT_SECRET;
  if (!process.argv.includes('--check') && (!secret || Buffer.byteLength(secret) < 32)) {
    throw new Error('Set MOBILE_DEV_JWT_SECRET to a private value of at least 32 bytes');
  }
  try {
    await mongoose.connect(uri, {dbName: database, serverSelectionTimeoutMS: 4000, autoIndex: false});
    const db = mongoose.connection.db;
    const hello = await db.admin().command({hello: 1});
    if (db.databaseName !== database || hello.setName !== replicaSet || !hello.isWritablePrimary) {
      throw new Error('Local database identity or replica-set primary did not match');
    }
  } finally {
    await mongoose.disconnect();
  }
  console.log('[mobile-dev] Isolated local replica-set identity verified.');
  if (process.argv.includes('--check')) return;
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: backend,
    stdio: 'inherit',
    env: {...process.env, MONGODB_URI: uri, MONGODB_DB: database, PORT: '5000', JWT_SECRET: secret,
      MOBILE_DEV_LOOPBACK_ONLY: '1', DOTENV_CONFIG_PATH: join(tmpdir(), `hira-no-env-${randomUUID()}`)},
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
