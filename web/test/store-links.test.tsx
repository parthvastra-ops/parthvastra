import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LoyaltyCard, { StorePassHeader, StoreReviewLink } from '../app/s/[slug]/loyalty-card.tsx';
import type { StoreBrand } from '../lib/config.ts';
import { buildDirectionsUrl, buildGoogleReviewUrl } from '../lib/store-links.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'sb_publishable_test_key';
process.env.NEXT_PUBLIC_API_URL ??= 'https://api.example.com';

test('buildDirectionsUrl builds Maps URL from valid coordinates and encodes google_place_id', () => {
  assert.equal(
    buildDirectionsUrl({
      address: '12 MG Road, Pune',
      latitude: 18.5204,
      longitude: 73.8567,
      google_place_id: null,
    }),
    'https://www.google.com/maps/dir/?api=1&destination=18.5204%2C73.8567',
  );

  assert.equal(
    buildDirectionsUrl({
      address: '12 MG Road, Pune',
      latitude: 18.5204,
      longitude: 73.8567,
      google_place_id: 'ChIJ+/Test=PlaceId',
    }),
    'https://www.google.com/maps/dir/?api=1&destination=18.5204%2C73.8567&destination_place_id=ChIJ%2B%2FTest%3DPlaceId',
  );
});

test('buildDirectionsUrl hides button for out-of-range, NaN, or partial coordinates', () => {
  for (const coords of [
    { latitude: 90.0001, longitude: 73.8 },
    { latitude: -90.1, longitude: 73.8 },
    { latitude: 18.5, longitude: 180.1 },
    { latitude: 18.5, longitude: -180.1 },
    { latitude: Number.NaN, longitude: 73.8 },
    { latitude: 18.5, longitude: Number.POSITIVE_INFINITY },
    { latitude: 18.5, longitude: null },
    { latitude: null, longitude: 73.8 },
  ]) {
    assert.equal(
      buildDirectionsUrl({
        address: '12 MG Road, Pune',
        google_place_id: 'ChIJTest',
        ...coords,
      }),
      null,
    );
  }
});

test('buildDirectionsUrl falls back to real address and hides placeholder addresses', () => {
  assert.equal(
    buildDirectionsUrl({
      address: 'Shop 4, FC Road, Pune',
      latitude: null,
      longitude: null,
      google_place_id: null,
    }),
    'https://www.google.com/maps/dir/?api=1&destination=Shop%204%2C%20FC%20Road%2C%20Pune',
  );

  // Older API responses without new fields
  assert.equal(
    buildDirectionsUrl({
      address: 'Shop 4, FC Road, Pune',
    }),
    'https://www.google.com/maps/dir/?api=1&destination=Shop%204%2C%20FC%20Road%2C%20Pune',
  );

  for (const placeholder of [null, '', '   ', 'Address to be updated', 'address to be updated', 'TBD', 'N/A', 'PASTE_ADDRESS']) {
    assert.equal(
      buildDirectionsUrl({
        address: placeholder,
        latitude: null,
        longitude: null,
      }),
      null,
    );
  }
});

test('buildGoogleReviewUrl validates Google hosts/https and falls back to google_place_id', () => {
  assert.equal(
    buildGoogleReviewUrl({ google_review_url: 'https://g.page/r/parth-fashion/review', google_place_id: null }),
    'https://g.page/r/parth-fashion/review',
  );
  assert.equal(
    buildGoogleReviewUrl({ google_review_url: 'https://search.google.com/local/writereview?placeid=abc', google_place_id: null }),
    'https://search.google.com/local/writereview?placeid=abc',
  );
  assert.equal(
    buildGoogleReviewUrl({ google_review_url: 'https://maps.app.goo.gl/xyz123', google_place_id: null }),
    'https://maps.app.goo.gl/xyz123',
  );

  for (const badUrl of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'http://google.com/review',
    'https://evil.example/review',
    'https://google.com.evil.example/review',
    'https://evil-google.com/review',
  ]) {
    assert.equal(buildGoogleReviewUrl({ google_review_url: badUrl, google_place_id: null }), null);
  }

  assert.equal(
    buildGoogleReviewUrl({ google_review_url: null, google_place_id: 'ChIJ+Place=1' }),
    'https://search.google.com/local/writereview?placeid=ChIJ%2BPlace%3D1',
  );
  assert.equal(
    buildGoogleReviewUrl({ google_review_url: null, google_place_id: 'bad place id' }),
    null,
  );
  assert.equal(
    buildGoogleReviewUrl({ google_review_url: null, google_place_id: 'ChIJPlace123' }),
    'https://search.google.com/local/writereview?placeid=ChIJPlace123',
  );
  assert.equal(
    buildGoogleReviewUrl({ google_review_url: 'javascript:alert(1)', google_place_id: 'ChIJPlace123' }),
    'https://search.google.com/local/writereview?placeid=ChIJPlace123',
  );
});

test('LoyaltyCard components render visible Directions and Review states safely', () => {
  const fullStore: StoreBrand = {
    name: 'Parth Fashion Couture & Traditional Boutique Long Name',
    logo_url: null,
    address: '12 MG Road, Pune',
    google_review_url: 'https://g.page/r/parth/review',
    latitude: 18.5204,
    longitude: 73.8567,
    google_place_id: 'ChIJTestPlace123',
  };

  const fullHtml = renderToStaticMarkup(
    React.createElement(LoyaltyCard, { slug: 'parth-fashion', store: fullStore, authFailed: false }),
  );
  assert.match(fullHtml, /href="https:\/\/www\.google\.com\/maps\/dir\/\?api=1&amp;destination=18\.5204%2C73\.8567&amp;destination_place_id=ChIJTestPlace123"/);
  assert.match(fullHtml, />Directions</);
  assert.match(fullHtml, /aria-label="Directions to Parth Fashion Couture/);
  assert.match(fullHtml, /min-h-12 min-w-12/);
  assert.match(fullHtml, /href="https:\/\/g\.page\/r\/parth\/review"/);
  assert.match(fullHtml, /Review us on Google/);
  assert.match(fullHtml, /Optional/);
  assert.match(fullHtml, /rel="noopener noreferrer"/);

  const reviewHtml = renderToStaticMarkup(React.createElement(StoreReviewLink, { branding: fullStore }));
  assert.doesNotMatch(reviewHtml, /reward|stamp|gift/i);

  // Header keeps long store names constrained cleanly at 320px
  const headerHtml = renderToStaticMarkup(React.createElement(StorePassHeader, { branding: fullStore }));
  assert.match(headerHtml, /min-w-0 flex-1/);
  assert.match(headerHtml, /break-words/);
});

test('LoyaltyCard components hide Directions, placeholder address, and Review link when missing or unsafe', () => {
  const minimalStore: StoreBrand = {
    name: 'Parth Fashion',
    logo_url: null,
    address: 'Address to be updated',
    google_review_url: null,
    latitude: null,
    longitude: null,
    google_place_id: null,
  };

  const minimalHtml = renderToStaticMarkup(
    React.createElement(LoyaltyCard, { slug: 'parth-fashion', store: minimalStore, authFailed: false }),
  );
  assert.doesNotMatch(minimalHtml, /Directions/);
  assert.doesNotMatch(minimalHtml, /Review us on Google/);
  assert.doesNotMatch(minimalHtml, /Address to be updated/);

  const unsafeStore: StoreBrand = {
    name: 'Parth Fashion',
    logo_url: null,
    address: '12 MG Road',
    google_review_url: 'javascript:alert(1)',
    latitude: 95,
    longitude: 73.8,
    google_place_id: null,
  };
  const unsafeHtml = renderToStaticMarkup(
    React.createElement(LoyaltyCard, { slug: 'parth-fashion', store: unsafeStore, authFailed: false }),
  );
  assert.doesNotMatch(unsafeHtml, /javascript:/);
  assert.doesNotMatch(unsafeHtml, /Directions/);
  assert.doesNotMatch(unsafeHtml, /Review us on Google/);
});
