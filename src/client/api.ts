import type { ErrorResponse } from '../shared/api';

const isError = (v: unknown): v is ErrorResponse =>
  typeof v === 'object' && v !== null && Reflect.get(v, 'status') === 'error' && typeof Reflect.get(v, 'message') === 'string';

/** Calls the server. GET without a body, POST with one. Throws the server's message on failure. */
export const call = async <T,>(path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> => {
  const res = await fetch(`/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(isError(data) ? data.message : `HTTP ${res.status}`);
  return data as T;
};
