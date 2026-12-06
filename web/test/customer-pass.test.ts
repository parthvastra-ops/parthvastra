import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchCustomerPass, joinCustomerPass } from '../lib/customer-api.ts';

const sampleCard = {
  code: '012345',
  customer_name: 'Anita',
  stamps: 2,
  stamps_required: 5,
  gift_ready: false,
  store: {
    name: 'Parth Fashion',
    logo_url: null,
    address: null,
    google_review_url: null,
  },
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

test('normal customer pass loads even when separate owner checks return 401/403/404 or time out', async () => {
  const seenUrls: string[] = [];
  const fetchMock: typeof fetch = async (input) => {
    seenUrls.push(String(input));
    return jsonResponse(sampleCard, 200);
  };

  const joined = await joinCustomerPass({
    endpoint: 'https://api.example.com/customer/join',
    slug: 'parth-fashion',
    token: 'google-customer-jwt',
    fetchImpl: fetchMock,
  });
  assert.equal(joined.kind, 'ok');
  if (joined.kind === 'ok') {
    assert.equal(joined.card.code, '012345');
  }

  const polled = await fetchCustomerPass({
    endpoint: 'https://api.example.com/customer/me?store_slug=parth-fashion',
    token: 'google-customer-jwt',
    fetchImpl: fetchMock,
  });
  assert.equal(polled.kind, 'ok');
  // Web customer flow never depends on /owner/me
  assert.equal(seenUrls.some(url => url.includes('/owner/me')), false);
});

test('owner account receives Use the owner app without creating a customer card', async () => {
  const outcome = await joinCustomerPass({
    endpoint: 'https://api.example.com/customer/join',
    slug: 'parth-fashion',
    token: 'owner-google-jwt',
    fetchImpl: async () =>
      jsonResponse({ error: 'owner_use_app', message: 'Use the owner app' }, 403),
  });
  assert.deepEqual(outcome, {
    kind: 'owner_use_app',
    message: 'Use the owner app',
  });
});

test('401 or google_required prompts customer login cleanly', async () => {
  const unauth = await fetchCustomerPass({
    endpoint: 'https://api.example.com/customer/me?store_slug=parth-fashion',
    token: 'expired',
    fetchImpl: async () =>
      jsonResponse({ error: 'unauthorized', message: 'Sign in to continue' }, 401),
  });
  assert.deepEqual(unauth, { kind: 'login' });

  const nonGoogle = await joinCustomerPass({
    endpoint: 'https://api.example.com/customer/join',
    slug: 'parth-fashion',
    token: 'email-jwt',
    fetchImpl: async () =>
      jsonResponse({ error: 'google_required', message: 'Continue with a Google account' }, 403),
  });
  assert.deepEqual(nonGoogle, { kind: 'login' });
});

test('403, 404, non-JSON errors, and request timeouts reject polling so cached customer pass stays intact', async () => {
  for (const status of [403, 404, 502]) {
    await assert.rejects(
      () => fetchCustomerPass({
        endpoint: 'https://api.example.com/customer/me?store_slug=parth-fashion',
        token: 'google-customer-jwt',
        fetchImpl: async () => new Response('upstream error', { status }),
      }),
      /Refresh failed/,
    );
  }

  await assert.rejects(
    () => fetchCustomerPass({
      endpoint: 'https://api.example.com/customer/me?store_slug=parth-fashion',
      token: 'google-customer-jwt',
      timeoutMs: 15,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('aborted')));
        }),
    }),
    /timed out/i,
  );
});
