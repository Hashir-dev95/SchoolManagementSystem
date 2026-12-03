export {};

const path = require('node:path');
const fs = require('node:fs');
const packageJson = require('../package.json');
const {createMetroDevConfigMiddleware} = require('../config/metro-dev-config-middleware');
const {
  ACCEPTANCE_APP_ID,
  ACCEPTANCE_METRO_PORT,
  ANDROID_APP_ID,
  NORMAL_METRO_PORT,
  buildReactNativeArgs,
  normalizeAndroidEnvironment,
  parseConnectedDevices,
  resolveAndroidUserHome,
  resolveAdbExecutable,
  resolveStartupOptions,
  selectMetroPort,
} = require('../scripts/android');

test('npm and Yarn use the same canonical normal and acceptance startup scripts', () => {
  expect(packageJson.scripts.android).toBe('node scripts/android.js');
  expect(packageJson.scripts['android:acceptance']).toBe('node scripts/android.js --acceptance');
});

test('connected devices use the ordinary package and loopback backend through ADB reverse', () => {
  const options = resolveStartupOptions({environment: {}, connectedDeviceCount: 1});
  expect(options).toMatchObject({
    mode: 'debug',
    appId: ANDROID_APP_ID,
    metroPort: NORMAL_METRO_PORT,
    reversePort: 5000,
    apiOrigin: 'http://127.0.0.1:5000',
  });
  expect(buildReactNativeArgs(options)).toEqual([
    'run-android', '--mode', 'debug', '--port', '8081', '--appId', 'com.schoolmanagementsystem',
  ]);
});

test('emulator startup has a stable host bridge origin without a manual environment variable', () => {
  const options = resolveStartupOptions({environment: {}, connectedDeviceCount: 0});
  expect(options.apiOrigin).toBe('http://10.0.2.2:5000');
});

test('loopback development overrides use ADB reverse for devices and the emulator bridge for emulators', () => {
  const device = resolveStartupOptions({
    environment: {SCHOOL_APP_DEV_API_ORIGIN: 'http://localhost:6000'},
    connectedDeviceCount: 1,
  });
  const emulator = resolveStartupOptions({
    environment: {SCHOOL_APP_DEV_API_ORIGIN: 'http://127.0.0.1:6000'},
    connectedDeviceCount: 0,
  });
  expect(device).toMatchObject({apiOrigin: 'http://localhost:6000', reversePort: 6000});
  expect(emulator).toMatchObject({apiOrigin: 'http://10.0.2.2:6000', reversePort: null});
});

test.each(['http://127.0.0.1:4100', 'http://localhost:4100'])(
  'normal startup refuses the isolated B2-6B backend origin %s',
  origin => {
  expect(() => resolveStartupOptions({
    environment: {SCHOOL_APP_DEV_API_ORIGIN: origin},
    connectedDeviceCount: 1,
  })).toThrow('reserved for `yarn android:acceptance`');
  },
);

test('normal startup validates a deliberate non-isolated development origin', () => {
  const options = resolveStartupOptions({
    environment: {SCHOOL_APP_DEV_API_ORIGIN: 'http://192.168.1.25:5000'},
    connectedDeviceCount: 1,
  });
  expect(options.apiOrigin).toBe('http://192.168.1.25:5000');
});

test('acceptance mode forces isolated package, Metro, and API settings regardless of inherited environment', () => {
  const options = resolveStartupOptions({
    acceptance: true,
    environment: {SCHOOL_APP_DEV_API_ORIGIN: 'https://api.example.com'},
    connectedDeviceCount: 1,
  });
  expect(options).toMatchObject({
    mode: 'acceptance',
    appId: ACCEPTANCE_APP_ID,
    metroPort: ACCEPTANCE_METRO_PORT,
    reversePort: 4100,
    apiOrigin: 'http://127.0.0.1:4100',
  });
  expect(buildReactNativeArgs(options)).toEqual([
    'run-android', '--mode', 'acceptance', '--port', '8083',
    '--appId', 'com.schoolmanagementsystem.g4e2b2_6b_test',
  ]);
});

test('normal startup reuses Metro only when its embedded API origin matches', async () => {
  const inspected: number[] = [];
  const port = await selectMetroPort({
    preferredPort: 8081,
    apiOrigin: 'http://127.0.0.1:5000',
    inspectOrigin: async (candidate: number) => {
      inspected.push(candidate);
      return candidate === 8081 ? 'http://127.0.0.1:4100' : null;
    },
  });
  expect(port).toBe(8082);
  expect(inspected).toEqual([8081, 8082]);
});

test('startup reuses a Metro process with the matching API origin', async () => {
  const port = await selectMetroPort({
    preferredPort: 8081,
    apiOrigin: 'http://127.0.0.1:5000',
    inspectOrigin: async () => 'http://127.0.0.1:5000',
  });
  expect(port).toBe(8081);
});

test('Metro config middleware exposes only its effective public development origin for safe reuse checks', () => {
  const response = {setHeader: jest.fn(), end: jest.fn(), statusCode: 0};
  const next = jest.fn();
  const middleware = createMetroDevConfigMiddleware(jest.fn(), process.env.SCHOOL_APP_DEV_API_ORIGIN ?? '');
  middleware({url: '/school-app/dev-config'}, response, next);
  expect(response.statusCode).toBe(200);
  expect(response.setHeader).toHaveBeenCalledWith('Content-Type', 'application/json');
  expect(response.end).toHaveBeenCalledWith(JSON.stringify({
    developmentOrigin: process.env.SCHOOL_APP_DEV_API_ORIGIN ?? '',
  }));
  expect(next).not.toHaveBeenCalled();
});

test('device parsing excludes offline and unauthorized devices', () => {
  expect(parseConnectedDevices([
    'List of devices attached',
    'serial-a device product:x',
    'serial-b unauthorized usb:1',
    'emulator-5554 offline',
  ].join('\n'))).toEqual([{serial: 'serial-a', state: 'device'}]);
});

test('Android tooling uses the Windows user Android configuration directory without changing global environment', () => {
  const userHome = resolveAndroidUserHome({USERPROFILE: 'C:\\Users\\Developer'});
  expect(userHome).toBe(path.join('C:\\Users\\Developer', '.android'));
  expect(normalizeAndroidEnvironment({USERPROFILE: 'C:\\Users\\Developer', HOME: ''})).toMatchObject({
    HOME: 'C:\\Users\\Developer',
    ANDROID_USER_HOME: path.join('C:\\Users\\Developer', '.android'),
  });
  expect(resolveAdbExecutable({ANDROID_HOME: 'D:\\AndroidSdk'})).toBe(
    path.join('D:\\AndroidSdk', 'platform-tools', 'adb.exe'),
  );
  expect(resolveAdbExecutable({})).toBe('adb');
});

test('startup script owns mode, app ID, and Metro selection', () => {
  const options = resolveStartupOptions({environment: {}, connectedDeviceCount: 1});
  expect(() => buildReactNativeArgs(options, ['--appIdSuffix', '.wrong'])).toThrow('startup script owns --appIdSuffix');
  expect(() => buildReactNativeArgs(options, ['--port=8083'])).toThrow('startup script owns --port');
});

test('acceptance Gradle build type is isolated and React Native recognizes it as Metro-debuggable', () => {
  const gradle = fs.readFileSync(path.resolve(__dirname, '../android/app/build.gradle'), 'utf8');
  expect(gradle).toMatch(/debuggableVariants\s*=\s*\[[^\]]*"acceptance"/);
  expect(gradle).toMatch(/acceptance\s*\{[\s\S]*?applicationIdSuffix\s+"\.g4e2b2_6b_test"/);
  expect(gradle).toMatch(/acceptance\s*\{[\s\S]*?manifestPlaceholders\["usesCleartextTraffic"\]\s*=\s*"true"/);
  const normalDebug = gradle.match(/debug\s*\{([^}]*)\}/);
  expect(normalDebug?.[1]).not.toContain('applicationIdSuffix');
  const release = gradle.match(/release\s*\{([^}]*)\}/);
  expect(release?.[1]).not.toContain('usesCleartextTraffic');
});
