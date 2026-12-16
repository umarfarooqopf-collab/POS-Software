import { getDeviceId } from './device';
import { API_BASE } from './native';

export class ApiError extends Error {
  constructor(message: string, public status: number, public network = false) {
    super(message);
  }
}

let tokenGetter: () => string | null = () => null;
export const setTokenGetter = (fn: () => string | null) => { tokenGetter = fn; };

export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: any; token?: string | null; timeout?: number } = {},
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeout ?? 15000);
  const token = opts.token !== undefined ? opts.token : tokenGetter();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': getDeviceId(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('No connection to the server', 0, true);
  } finally {
    clearTimeout(timer);
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    // A gateway error page from the host (no JSON) means the Node app is down/restarting: treat like offline.
    // Our own server always answers JSON, e.g. 503 "database unreachable", which must be shown as is.
    const network = !data && (res.status === 502 || res.status === 503 || res.status === 504);
    throw new ApiError(data?.error || `Server error ${res.status}`, res.status, network);
  }
  return data as T;
}
