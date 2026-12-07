import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import HomePage from '../app/page.tsx';
import { GET as getLegacyStoreRoute, resolveLegacySlugRedirect } from '../app/s/[slug]/route.ts';
import type { StoreBrand } from '../lib/config.ts';
import { sanitizeReturnPath } from '../lib/return-path.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'sb_publishable_test_key';
process.env.NEXT_PUBLIC_API_URL ??= 'https://api.example.com';

test('sanitizeReturnPath allows safe root/relative paths and maps legacy store path to /', () => {
  assert.equal(sanitizeReturnPath(null), '/');
  assert.equal(sanitizeReturnPath(undefined), '/');
  assert.equal(sanitizeReturnPath(''), '/');
  assert.equal(sanitizeReturnPath('/'), '/');
  assert.equal(sanitizeReturnPath('/s/parth-fashion'), '/');
  assert.equal(sanitizeReturnPath('/s/parth-fashion/'), '/');
  assert.equal(sanitizeReturnPath('/pass?ref=qr'), '/pass?ref=qr');
});

test('sanitizeReturnPath rejects protocol-relative, backslash, scheme/host, and encoded bypasses', () => {
  for (const unsafe of [
    '//evil.com',
    '///evil.com',
    'https://evil.com',
    'http://evil.com',
    'javascript:alert(1)',
    '/\\evil.com',
    '\\evil.com',
    '/%2fevil.com',
    '/%2Fevil.com',
    '%2f%2fevil.com',
    '/%5cevil.com',
    '/%252fevil.com',
    '/%3aevil',
    '/hello\nworld',
    '/hello world',
  ]) {
    assert.equal(sanitizeReturnPath(unsafe), '/', `expected '${unsafe}' to fall back to '/'`);
  }
});

test('root HomePage renders the customer loyalty pass without placeholder text and shows retry UI on failure', async () => {
  const sampleStore: StoreBrand = {
    name: 'Parth Fashion',
    logo_url: null,
    address: '12 MG Road, Pune',
    google_review_url: 'https://g.page/r/parth/review',
    latitude: 18.5204,
    longitude: 73.8567,
    google_place_id: 'ChIJTestPlace123',
  };

  const passElement = await HomePage({
    searchParams: Promise.resolve({}),
    fetchStore: async () => sampleStore,
  });
  const passHtml = renderToStaticMarkup(passElement);
  assert.match(passHtml, /Parth Fashion/);
  assert.match(passHtml, /Directions/);
  assert.match(passHtml, /Review us on Google/);
  assert.doesNotMatch(passHtml, /Scan the QR at your store to open your card/);

  const errorElement = await HomePage({
    searchParams: Promise.resolve({}),
    fetchStore: async () => null,
  });
  const errorHtml = renderToStaticMarkup(errorElement);
  assert.match(errorHtml, /Couldn’t open the store/);
  assert.match(errorHtml, /Try again/);
});

test('legacy /s/[slug] redirects temporarily (307) for configured slug and returns 404 otherwise', async () => {
  assert.equal(resolveLegacySlugRedirect('parth-fashion', 'parth-fashion'), 'redirect');
  assert.equal(resolveLegacySlugRedirect('not-a-store', 'parth-fashion'), 'not_found');

  const redirectRes = await getLegacyStoreRoute({} as never, {
    params: Promise.resolve({ slug: 'parth-fashion' }),
  });
  assert.equal(redirectRes.status, 307);
  assert.equal(redirectRes.headers.get('location'), '/');

  const missingRes = await getLegacyStoreRoute({} as never, {
    params: Promise.resolve({ slug: 'not-a-store' }),
  });
  assert.equal(missingRes.status, 404);
});
