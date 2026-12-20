import { NotifyError, type Channel } from './types';

const TIMEOUT_MS = 8000;

/** POSTs JSON and throws a NotifyError (status only, never the body, which may echo secrets) on a non-2xx answer. */
export async function postJson(channel: Channel, url: string, headers: Record<string, string>, body: unknown): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new NotifyError(channel, 'provider unreachable');
  }
  if (!response.ok) throw new NotifyError(channel, `provider answered ${response.status}`);
}
