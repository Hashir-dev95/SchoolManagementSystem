import {getApiBaseUrl} from './apiConfig';
import ReactNativeBlobUtil, {getUUID} from 'react-native-blob-util';
const DEFAULT_TIMEOUT_MS = 10000;

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string;
  timeoutMs?: number;
  /** Send an already encoded body (for example protected raw evidence bytes). */
  rawBody?: boolean;
  headers?: Readonly<Record<string, string>>;
}

interface RawFileOptions {
  token: string;
  path: string;
  contentType: string;
  idempotencyKey: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (sent: number, total: number) => void;
}

export type PrivateDownload = Readonly<{path: string; contentType: 'application/pdf' | 'image/png' | 'image/jpeg'; byteLength: number; dispose: () => Promise<void>}>;
const privateDocumentDirectory = () => `${ReactNativeBlobUtil.fs.dirs.CacheDir}/school-review-documents`;
export async function cleanupAbandonedReviewerDocuments() {
  const directory = privateDocumentDirectory();
  try {
    const entries = await ReactNativeBlobUtil.fs.ls(directory);
    await Promise.all(entries.filter(name => /^school-review-[a-f0-9-]+\.tmp$/i.test(name))
      .map(name => ReactNativeBlobUtil.fs.unlink(`${directory}/${name}`).catch(() => undefined)));
  } catch { /* An absent or inaccessible private cache needs no cleanup. */ }
}

export const apiClient = {
  request: async <T>(
    endpoint: string,
    options: ApiOptions = {},
  ): Promise<T> => {
    const { method = 'GET', body, token, timeoutMs = DEFAULT_TIMEOUT_MS, rawBody = false, headers = {} } = options;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetch(`${getApiBaseUrl()}${endpoint}`, {
        method,
        headers: {
          ...(!rawBody ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body !== undefined ? { body: rawBody ? body as any : JSON.stringify(body) } : {}),
        signal: controller.signal as any,
      });

      const data = (await response.json()) as T & { message?: string };

      if (!response.ok) {
        throw new ApiError(response.status, (data as { message?: string }).message || 'API request failed');
      }

      return data;
    } catch (err: unknown) {
      if (err instanceof Error) {
        if (err.name === 'AbortError') {
          throw new Error('Network request timed out. Please check server connection.');
        }
        throw err;
      }
      throw new Error('Network request failed');
    } finally {
      clearTimeout(timeoutId);
    }
  },

  /** Stream an app-private file as the authenticated raw request body. */
  requestFile: async <T>(endpoint: string, options: RawFileOptions): Promise<T> => {
    const {token, path, contentType, idempotencyKey, timeoutMs = 120_000, signal, onProgress} = options;
    if (signal?.aborted) throw new Error('Evidence upload was cancelled.');
    const task = ReactNativeBlobUtil.config({timeout: timeoutMs}).fetch(
      'POST',
      `${getApiBaseUrl()}${endpoint}`,
      {
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType,
        'Idempotency-Key': idempotencyKey,
      },
      {file: path},
    );
    let cancellation: Promise<void> | null = null;
    const cancel = () => { cancellation ??= task.cancel().catch(() => undefined); };
    signal?.addEventListener('abort', cancel, {once: true});
    if (signal?.aborted) cancel();
    try {
      task.uploadProgress((sent, total) => onProgress?.(sent, total));
      const response = await task;
      if (signal?.aborted) throw new Error('Evidence upload was cancelled.');
      if (!response.ok) throw new ApiError(response.status, 'Evidence service request failed.');
      try {
        return await response.json() as T;
      } catch {
        throw new ApiError(response.status, 'Evidence service returned an invalid response.');
      }
    } catch (error) {
      if (signal?.aborted) throw new Error('Evidence upload was cancelled.');
      throw error;
    } finally {
      signal?.removeEventListener('abort', cancel);
      if (signal?.aborted && cancellation) await cancellation;
    }
  },

  /** Authenticated, bounded download into this app's private cache. Redirects are forbidden. */
  downloadPrivate: async (endpoint: string, options: {token: string; signal?: AbortSignal; onProgress?: (received: number, total: number) => void}): Promise<PrivateDownload> => {
    const directory = privateDocumentDirectory();
    await ReactNativeBlobUtil.fs.mkdir(directory).catch(() => undefined);
    const path = `${directory}/school-review-${getUUID()}.tmp`;
    if (options.signal?.aborted) throw new Error('Document retrieval was cancelled.');
    const task = ReactNativeBlobUtil.config({path, timeout: 120_000, followRedirect: false}).fetch('GET', `${getApiBaseUrl()}${endpoint}`,
      {Authorization: `Bearer ${options.token}`, Accept: 'application/pdf, image/png, image/jpeg'});
    const cancel = () => {task.cancel().catch(() => undefined);};
    options.signal?.addEventListener('abort', cancel, {once: true});
    if (options.signal?.aborted) cancel();
    try {
      task.progress((received, total) => { if (received > 10_000_000) cancel(); else options.onProgress?.(received, total); });
      const response = await task;
      if (options.signal?.aborted) throw new Error('Document retrieval was cancelled.');
      if (!response.ok) throw new ApiError(response.status, 'Document is unavailable.');
      if (response.url && response.url !== `${getApiBaseUrl()}${endpoint}`) throw new Error('Document response was redirected.');
      const type = response.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
      if (type !== 'application/pdf' && type !== 'image/png' && type !== 'image/jpeg') throw new Error('Unsupported document response.');
      const stat = await ReactNativeBlobUtil.fs.stat(path);
      if (stat.type !== 'file' || stat.size < 1 || stat.size > 10_000_000 || response.path() !== path) throw new Error('Document response exceeded the safe limit.');
      return {path, contentType: type, byteLength: stat.size, dispose: async () => {await ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined);}};
    } catch (error) {
      await ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined);
      throw error;
    } finally { options.signal?.removeEventListener('abort', cancel); }
  },
};
