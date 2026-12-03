'use strict';

const {spawnSync} = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {validateApiOrigin} = require('../config/api-origin-policy');

const NORMAL_ORIGIN_FOR_DEVICE = 'http://127.0.0.1:5000';
const NORMAL_ORIGIN_FOR_EMULATOR = 'http://10.0.2.2:5000';
const ACCEPTANCE_ORIGIN = 'http://127.0.0.1:4100';
const ANDROID_APP_ID = 'com.schoolmanagementsystem';
const ACCEPTANCE_APP_ID = `${ANDROID_APP_ID}.g4e2b2_6b_test`;
const NORMAL_METRO_PORT = 8081;
const ACCEPTANCE_METRO_PORT = 8083;
const ACCEPTANCE_BACKEND_PORT = 4100;

function parseConnectedDevices(output) {
  return String(output)
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('List of devices attached'))
    .map(line => {
      const [serial, state] = line.split(/\s+/, 3);
      return {serial, state};
    })
    .filter(device => device.serial && device.state === 'device');
}

function resolveStartupOptions({acceptance = false, environment = process.env, connectedDeviceCount = 0} = {}) {
  if (acceptance) {
    return {
      acceptance: true,
      mode: 'acceptance',
      appId: ACCEPTANCE_APP_ID,
      metroPort: ACCEPTANCE_METRO_PORT,
      reversePort: ACCEPTANCE_BACKEND_PORT,
      apiOrigin: validateApiOrigin(ACCEPTANCE_ORIGIN, true),
    };
  }

  const requestedOrigin = environment.SCHOOL_APP_DEV_API_ORIGIN;
  let apiOrigin;
  if (requestedOrigin) {
    apiOrigin = validateApiOrigin(requestedOrigin, true);
    const parsed = new URL(apiOrigin);
    const localPort = getLoopbackPort(apiOrigin);
    if (localPort === ACCEPTANCE_BACKEND_PORT) {
      throw new Error('The isolated B2-6B API origin is reserved for `yarn android:acceptance`.');
    }
    if (connectedDeviceCount === 0 && localPort !== null && parsed.protocol === 'http:') {
      parsed.hostname = '10.0.2.2';
      apiOrigin = validateApiOrigin(parsed.origin, true);
    }
  }

  const fallback = connectedDeviceCount > 0 ? NORMAL_ORIGIN_FOR_DEVICE : NORMAL_ORIGIN_FOR_EMULATOR;
  apiOrigin = validateApiOrigin(apiOrigin || fallback, true);
  return {
    acceptance: false,
    mode: 'debug',
    appId: ANDROID_APP_ID,
    metroPort: NORMAL_METRO_PORT,
    reversePort: connectedDeviceCount > 0 ? getLoopbackPort(apiOrigin) : null,
    apiOrigin,
  };
}

function getLoopbackPort(origin) {
  const parsed = new URL(origin);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname.toLowerCase())) return null;
  return parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
}

function resolveAndroidUserHome(environment) {
  if (environment.ANDROID_USER_HOME) return environment.ANDROID_USER_HOME;
  return path.join(environment.USERPROFILE || os.homedir(), '.android');
}

function normalizeAndroidEnvironment(environment) {
  const home = environment.HOME || environment.USERPROFILE || os.homedir();
  return {
    ...environment,
    HOME: home,
    ANDROID_USER_HOME: resolveAndroidUserHome({...environment, USERPROFILE: environment.USERPROFILE || home}),
  };
}

function resolveAdbExecutable(environment) {
  const sdkRoot = environment.ANDROID_HOME || environment.ANDROID_SDK_ROOT;
  if (!sdkRoot) return 'adb';
  return path.join(sdkRoot, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env,
    encoding: 'utf8',
    stdio: options.inherit ? 'inherit' : 'pipe',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const details = options.inherit ? '' : String(result.stderr || result.stdout || '').trim();
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status}${details ? `: ${details}` : ''}`);
  }
  return result.stdout || '';
}

function reverseBackendPort(adb, serial, port, env) {
  runCommand(adb, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`], {env});
}

function buildReactNativeArgs(options, forwardedArgs = []) {
  const managedFlags = new Set(['--mode', '--variant', '--tasks', '--port', '--appId', '--appIdSuffix', '--no-packager']);
  for (const argument of forwardedArgs) {
    const flag = argument.split('=', 1)[0];
    if (managedFlags.has(flag)) {
      throw new Error(`The Android startup script owns ${flag}; use the explicit acceptance script for isolated settings.`);
    }
  }
  return [
    'run-android',
    '--mode', options.mode,
    '--port', String(options.metroPort),
    '--appId', options.appId,
    ...forwardedArgs,
  ];
}

function inspectMetroOrigin(port) {
  return new Promise(resolve => {
    const request = http.get({
      hostname: '127.0.0.1',
      port,
      path: '/school-app/dev-config',
      timeout: 600,
    }, response => {
      if (response.statusCode !== 200) {
        response.resume();
        resolve('unrecognized');
        return;
      }
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => {
        try {
          const config = JSON.parse(body);
          resolve(typeof config.developmentOrigin === 'string' ? config.developmentOrigin : 'unrecognized');
        } catch {
          resolve('unrecognized');
        }
      });
    });
    request.on('timeout', () => request.destroy(new Error('Metro configuration request timed out.')));
    request.on('error', error => {
      resolve(error.code === 'ECONNREFUSED' ? null : 'unrecognized');
    });
  });
}

async function selectMetroPort({preferredPort, apiOrigin, inspectOrigin = inspectMetroOrigin, candidates = 20}) {
  for (let offset = 0; offset < candidates; offset += 1) {
    const port = preferredPort + offset;
    const runningOrigin = await inspectOrigin(port);
    if (runningOrigin === null || runningOrigin === apiOrigin) return port;
  }
  throw new Error(`No free or correctly configured Metro port was found in ${preferredPort}-${preferredPort + candidates - 1}.`);
}

async function main(argv = process.argv.slice(2), environment = process.env) {
  const acceptance = argv.includes('--acceptance');
  const forwardedArgs = argv.filter(argument => argument !== '--acceptance');
  const env = normalizeAndroidEnvironment(environment);

  const adb = resolveAdbExecutable(env);
  let devices = [];
  try {
    devices = parseConnectedDevices(runCommand(adb, ['devices'], {env}));
  } catch (error) {
    console.error(`[android] Could not enumerate Android devices using the configured SDK: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  if (acceptance && devices.length === 0) {
    console.error('[android] Acceptance mode requires an authorized connected Android device for its loopback-only test backend.');
    process.exitCode = 1;
    return;
  }

  const startup = resolveStartupOptions({acceptance, environment: env, connectedDeviceCount: devices.length});
  try {
    startup.metroPort = await selectMetroPort({preferredPort: startup.metroPort, apiOrigin: startup.apiOrigin});
  } catch (error) {
    console.error(`[android] ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (startup.metroPort !== (acceptance ? ACCEPTANCE_METRO_PORT : NORMAL_METRO_PORT)) {
    console.log(`[android] Using Metro port ${startup.metroPort}; lower candidate ports are serving a different or unknown configuration.`);
  }
  if (startup.reversePort !== null) {
    for (const device of devices) {
      try {
        reverseBackendPort(adb, device.serial, startup.reversePort, env);
      } catch (error) {
        console.error(`[android] Could not configure the backend port on an authorized device: ${error.message}`);
        process.exitCode = 1;
        return;
      }
    }
  }

  env.SCHOOL_APP_DEV_API_ORIGIN = startup.apiOrigin;
  console.log(`[android] ${acceptance ? 'Isolated acceptance' : 'Normal development'} build: ${startup.appId}`);
  console.log(`[android] API origin ${startup.apiOrigin}; Metro port ${startup.metroPort}.`);
  if (!acceptance) {
    console.log('[android] Start the backend separately if it is not already running; no backend or database is started by this command.');
  }

  let child;
  try {
    const cli = require.resolve('react-native/cli.js');
    child = require('node:child_process').spawn(process.execPath, [cli, ...buildReactNativeArgs(startup, forwardedArgs)], {
      cwd: path.resolve(__dirname, '..'),
      env,
      stdio: 'inherit',
      windowsHide: false,
    });
  } catch (error) {
    console.error(`[android] Could not start React Native CLI: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const forwardSignal = signal => {
    if (child && child.exitCode === null) child.kill(signal);
  };
  process.once('SIGINT', () => forwardSignal('SIGINT'));
  process.once('SIGTERM', () => forwardSignal('SIGTERM'));
  child.once('error', error => {
    console.error(`[android] React Native CLI could not start: ${error.message}`);
    process.exitCode = 1;
  });
  child.once('exit', (code, signal) => {
    process.exitCode = signal ? 1 : code ?? 1;
  });
}

module.exports = {
  ACCEPTANCE_APP_ID,
  ACCEPTANCE_METRO_PORT,
  ACCEPTANCE_ORIGIN,
  ANDROID_APP_ID,
  NORMAL_METRO_PORT,
  NORMAL_ORIGIN_FOR_DEVICE,
  NORMAL_ORIGIN_FOR_EMULATOR,
  buildReactNativeArgs,
  getLoopbackPort,
  inspectMetroOrigin,
  main,
  normalizeAndroidEnvironment,
  parseConnectedDevices,
  resolveAndroidUserHome,
  resolveAdbExecutable,
  resolveStartupOptions,
  selectMetroPort,
};

if (require.main === module) {
  main().catch(error => {
    console.error(`[android] Startup failed: ${error.message}`);
    process.exitCode = 1;
  });
}
