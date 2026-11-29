jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    config: jest.fn(() => ({fetch: jest.fn()})),
    fs: {
      dirs: {CacheDir: '/private/cache'},
      read: jest.fn(),
      hash: jest.fn().mockResolvedValue('synthetic-sha256'),
      writeStream: jest.fn(),
      ls: jest.fn().mockResolvedValue([]),
      unlink: jest.fn().mockResolvedValue(undefined),
    },
  },
  getUUID: jest.fn(() => 'synthetic-native-operation-id'),
}));

jest.mock('@react-native-documents/picker', () => ({
  pick: jest.fn(),
  isErrorWithCode: (error) => typeof error === 'object' && error !== null && 'code' in error,
  errorCodes: {OPERATION_CANCELED: 'OPERATION_CANCELED'},
  releaseSecureAccess: jest.fn().mockResolvedValue(null),
  types: {},
}));
