import { showToast } from '@devvit/web/client';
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

/**
 * "Share": copies a line of text with a link, to paste anywhere. (A post can't download a
 * file or open a share sheet, so a copied link is the way out of the subreddit.)
 */
export const copyToShare = async (text: string): Promise<void> => {
  try {
    await navigator.clipboard.writeText(text);
    showToast({ text: 'Link copied. Paste it anywhere', appearance: 'success' });
  } catch {
    showToast({ text: 'Couldn’t copy. Use Reddit’s share button on the post', appearance: 'neutral' });
  }
};
