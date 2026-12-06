import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { isHttpUrl, isServerKey } from '../../scripts/env-rules.mjs';

function fail(message) {
  console.error(message);
  process.exit(1);
}

function isAllowedGoogleReviewUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  return (
    host === 'google.com' ||
    host.endsWith('.google.com') ||
    host === 'g.page' ||
    host === 'maps.app.goo.gl'
  );
}

function parseFlags(argv) {
  const allowed = new Set(['lat', 'lng', 'place-id', 'review-url', 'address', 'name']);
  const parsed = new Map();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      fail(`Unexpected argument '${token}'. Pass flags like --lat=LAT --lng=LNG.`);
    }
    const eqIndex = token.indexOf('=');
    let key;
    let value;
    if (eqIndex !== -1) {
      key = token.slice(2, eqIndex);
      value = token.slice(eqIndex + 1);
    } else {
      key = token.slice(2);
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
        fail(`Missing value for --${key}.`);
      }
      value = argv[++i];
    }
    if (!allowed.has(key)) {
      fail(`Unknown flag --${key}. Allowed: --lat, --lng, --place-id, --review-url, --address, --name`);
    }
    if (parsed.has(key)) {
      fail(`Duplicate flag --${key}.`);
    }
    parsed.set(key, value);
  }
  return parsed;
}

const flags = parseFlags(process.argv.slice(2));
if (flags.size === 0) {
  fail(
    'Usage: node api/scripts/set-store-location.mjs [--lat LAT] [--lng LNG] ' +
    '[--place-id PLACE_ID] [--review-url HTTPS_GOOGLE_URL] [--address ADDRESS] [--name NAME]',
  );
}

const updates = {};

if (flags.has('lat')) {
  const raw = flags.get('lat').trim();
  const value = Number(raw);
  if (!raw || !Number.isFinite(value) || value < -90 || value > 90) {
    fail('--lat must be a finite number between -90 and 90.');
  }
  updates.latitude = value;
}

if (flags.has('lng')) {
  const raw = flags.get('lng').trim();
  const value = Number(raw);
  if (!raw || !Number.isFinite(value) || value < -180 || value > 180) {
    fail('--lng must be a finite number between -180 and 180.');
  }
  updates.longitude = value;
}

if (flags.has('place-id')) {
  const value = flags.get('place-id').trim();
  if (!value || /\s/.test(value) || value.includes('PASTE_')) {
    fail('--place-id must be a non-empty Google Place ID without spaces.');
  }
  updates.google_place_id = value;
}

if (flags.has('review-url')) {
  const value = flags.get('review-url').trim();
  if (!value || value.includes('PASTE_') || !isAllowedGoogleReviewUrl(value)) {
    fail('--review-url must be a valid https URL on google.com, g.page, or maps.app.goo.gl.');
  }
  updates.google_review_url = value;
}

if (flags.has('address')) {
  const value = flags.get('address').trim();
  if (!value || value.includes('PASTE_')) {
    fail('--address must be a non-empty string.');
  }
  updates.address = value;
}

if (flags.has('name')) {
  const value = flags.get('name').trim();
  if (!value || value.includes('PASTE_')) {
    fail('--name must be a non-empty string.');
  }
  updates.name = value;
}

let apiEnv;
try {
  apiEnv = parseEnv(await readFile(new URL('../.env', import.meta.url), 'utf8'));
} catch {
  fail('Could not read api/.env.');
}

const supabaseUrl = (process.env.SUPABASE_URL ?? apiEnv.SUPABASE_URL ?? '').trim();
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? apiEnv.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
const slug = (process.env.OWNER_STORE_SLUG ?? apiEnv.OWNER_STORE_SLUG ?? 'parth-fashion').trim();

if (!isHttpUrl(supabaseUrl) || !isServerKey(serviceKey)) {
  fail('Set valid SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in api/.env.');
}
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
  fail('Set a valid OWNER_STORE_SLUG in api/.env.');
}

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: updated, error } = await supabase
  .from('stores')
  .update(updates)
  .eq('slug', slug)
  .select('slug,name,logo_url,address,google_review_url,latitude,longitude,google_place_id')
  .maybeSingle();

if (error) {
  fail(`Could not update store '${slug}': ${error.message}`);
}
if (!updated) {
  fail(`Store '${slug}' not found.`);
}

console.log(JSON.stringify(updated, null, 2));
