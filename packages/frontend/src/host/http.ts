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

export async function requestJson<T>(
  url: string,
  init: RequestInit = {},
  errorPrefix = 'Request error',
): Promise<T> {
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
