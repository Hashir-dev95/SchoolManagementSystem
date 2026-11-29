import {getApiBaseUrl} from './apiConfig';
import ReactNativeBlobUtil from 'react-native-blob-util';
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
};
