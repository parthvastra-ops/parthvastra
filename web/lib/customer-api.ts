import type { CustomerCard } from './config';

export type CustomerCardResult =
  | { kind: 'ok'; card: CustomerCard }
  | { kind: 'login' }
  | { kind: 'owner_use_app'; message: string };

type FetchFn = typeof fetch;

async function parseJsonSafe(response: Response): Promise<Record<string, unknown>> {
  try {
    const parsed = await response.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit & { timeoutMs?: number },
  fetchImpl: FetchFn = fetch,
): Promise<Response> {
  const { timeoutMs = 15_000, signal, ...rest } = init;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('Request timed out'));
  }, timeoutMs);
  const onParentAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      controller.abort(signal.reason);
    } else {
      signal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  try {
    return await fetchImpl(url, { ...rest, signal: controller.signal });
  } catch (cause) {
    if (timedOut) {
      throw new Error('Request timed out. Try again.');
    }
    throw cause;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

async function handleCustomerResponse(
  response: Response,
  fallbackError: string,
): Promise<CustomerCardResult> {
  const result = await parseJsonSafe(response);
  if (response.status === 401 || result.error === 'google_required') {
    return { kind: 'login' };
  }
  if (response.status === 403 && result.error === 'owner_use_app') {
    return {
      kind: 'owner_use_app',
      message: typeof result.message === 'string' && result.message.trim()
        ? result.message
        : 'Use the owner app',
    };
  }
  if (!response.ok) {
    throw new Error(
      typeof result.message === 'string' && result.message.trim()
        ? result.message
        : fallbackError,
    );
  }
  return { kind: 'ok', card: result as unknown as CustomerCard };
}

export async function joinCustomerPass({
  endpoint,
  slug,
  token,
  signal,
  timeoutMs = 15_000,
  fetchImpl = fetch,
}: {
  endpoint: string;
  slug: string;
  token: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: FetchFn;
}): Promise<CustomerCardResult> {
  const response = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
      },
      body: JSON.stringify({ store_slug: slug }),
      cache: 'no-store',
      signal,
      timeoutMs,
    },
    fetchImpl,
  );
  return handleCustomerResponse(response, 'Couldn’t open your loyalty card.');
}

export async function fetchCustomerPass({
  endpoint,
  token,
  signal,
  timeoutMs = 15_000,
  fetchImpl = fetch,
}: {
  endpoint: string;
  token: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: FetchFn;
}): Promise<CustomerCardResult> {
  const response = await fetchWithTimeout(
    endpoint,
    {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
      signal,
      timeoutMs,
    },
    fetchImpl,
  );
  return handleCustomerResponse(response, 'Refresh failed');
}
