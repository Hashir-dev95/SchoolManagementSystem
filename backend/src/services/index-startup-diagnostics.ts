export interface IndexStartupFailureDiagnostic {
  operation: string;
  category: string;
  code?: number;
  collection?: string;
  index?: string;
  keyFields?: string[];
}

const safeIdentifier = /^[A-Za-z0-9_$.-]{1,128}$/;

function getErrorObject(error: unknown): Record<string, unknown> {
  if (typeof error !== 'object' || error === null) return {};
  return error as Record<string, unknown>;
}

function getSafeMessage(error: unknown): string {
  const current = getErrorObject(error);
  const message = typeof current.errmsg === 'string'
    ? current.errmsg
    : typeof current.message === 'string' ? current.message : '';
  return message.slice(0, 2048);
}

export function describeIndexStartupFailure(
  operation: string,
  error: unknown,
): IndexStartupFailureDiagnostic {
  const safeOperation = safeIdentifier.test(operation) ? operation : 'unknown-index-operation';
  const current = getErrorObject(error);
  const code = typeof current.code === 'number' ? current.code : undefined;
  const category = code === 11000 || code === 11001
    ? 'duplicate-key'
    : code === 85
      ? 'index-options-conflict'
      : code === 86
        ? 'index-key-spec-conflict'
        : 'index-initialization-failed';
  const message = getSafeMessage(error);
  const collectionMatch = message.match(/collection:\s+([A-Za-z0-9_.-]+)/i);
  const indexMatch = message.match(/\bindex:\s+([A-Za-z0-9_$.-]+)/i);
  const collectionToken = collectionMatch?.[1]?.split('.').pop();
  const indexToken = indexMatch?.[1];
  const keyPattern = current.keyPattern;
  const keyFields = typeof keyPattern === 'object' && keyPattern !== null
    ? Object.keys(keyPattern).filter(field => safeIdentifier.test(field)).sort()
    : undefined;

  return {
    operation: safeOperation,
    category,
    ...(code === undefined ? {} : {code}),
    ...(collectionToken && safeIdentifier.test(collectionToken) ? {collection: collectionToken} : {}),
    ...(indexToken && safeIdentifier.test(indexToken) ? {index: indexToken} : {}),
    ...(keyFields?.length ? {keyFields} : {}),
  };
}
