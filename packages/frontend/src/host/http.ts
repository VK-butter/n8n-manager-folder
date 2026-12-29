export interface HttpError extends Error {
  status?: number;
}

export function getN8nBrowserId(): string | null {
  try {
    return window.localStorage.getItem('n8n-browserId');
  } catch {
    return null;
  }
}

const TIME_LIMIT = 30_000;

export const isTimeout = (err: unknown): boolean => err instanceof Error && err.name === 'TimeoutError';

/** Rejects when the whole answer is not there within `limit` ms, so that nothing waits forever for a server that hangs. */
export async function requestJson<T>(
  url: string,
  init: RequestInit = {},
  errorPrefix = 'Request error',
  limit = TIME_LIMIT,
): Promise<T> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const isRead = !init.method || init.method === 'GET';
      const err = new Error(
        `${errorPrefix}: no answer within ${limit / 1000} seconds.${isRead ? '' : ' The change may have been made all the same.'}`,
      );
      err.name = 'TimeoutError';
      reject(err); // first, because aborting makes fetch reject with its own message
      abort.abort();
    }, limit);
  });
  try {
    return await Promise.race([send<T>(url, { ...init, signal: abort.signal }, errorPrefix), tooLate]);
  } finally {
    clearTimeout(timer);
  }
}

async function send<T>(url: string, init: RequestInit, errorPrefix: string): Promise<T> {
  const browserId = getN8nBrowserId();
  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      accept: 'application/json',
      ...(browserId ? { 'browser-id': browserId } : {}),
      ...(init.headers || {}),
    },
  });

  if (!res.ok) {
    let msg = `${errorPrefix} (${res.status})`;
    try {
      const body = (await res.json()) as { error?: { message?: string }; message?: string };
      const remoteMsg = body?.error?.message ?? body?.message;
      if (remoteMsg) msg = remoteMsg;
    } catch {
      // Ignore parse failure
    }
    const err = new Error(msg) as HttpError;
    err.status = res.status;
    throw err;
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
