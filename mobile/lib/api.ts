import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL } from './config';
import { getDeviceFingerprint } from './device';

const TOKEN_KEY = 'shm_session_token';

let memToken: string | null = null;

export async function setToken(token: string | null) {
  memToken = token;
  try {
    if (token) await SecureStore.setItemAsync(TOKEN_KEY, token);
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch {
    /* ignore storage errors */
  }
}

export async function getToken(): Promise<string | null> {
  if (memToken) return memToken;
  try {
    memToken = await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    memToken = null;
  }
  return memToken;
}

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(status: number, data: any) {
    super(data?.error || data?.message || `Request failed (${status})`);
    this.status = status;
    this.data = data;
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: any;
  /** Send FormData instead of JSON */
  form?: FormData;
  /** Skip attaching the auth token (e.g. the login call itself) */
  noAuth?: boolean;
};

/** Core fetch wrapper: Bearer-token auth, device fingerprint, JSON by default. */
export async function api<T = any>(path: string, opts: Options = {}): Promise<T> {
  const fp = await getDeviceFingerprint();
  const headers: Record<string, string> = {
    'x-device-fingerprint': fp,
    'x-requested-with': 'XMLHttpRequest',
    'x-client': 'mobile',
    Accept: 'application/json',
  };
  if (!opts.noAuth) {
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let payload: any;
  if (opts.form) {
    payload = opts.form; // fetch sets the multipart boundary automatically
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(opts.body);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: opts.method || (payload ? 'POST' : 'GET'),
    headers,
    body: payload,
  });

  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json().catch(() => ({})) : await res.text();

  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export { API_BASE_URL };
