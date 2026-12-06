import { hasKeyRole, isHttpUrl, isPublicKey, isSet, isUrl, webRules } from './public-env.mjs';
export { invalidVariables, isHttpUrl } from './public-env.mjs';
export const isServerKey = value => hasKeyRole(value, 'sb_secret_', 'service_role');

const optional = check => value => value === '' || check(value);
const isUuid = value => isSet(value) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const isSlug = value => isSet(value) && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const isInteger = (min, max) => value =>
  isSet(value) && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) >= min && Number(value) <= max;

const isHttpOrigins = value => {
  if (!isSet(value)) return false;
  const parts = value.split(',').map(item => item.trim()).filter(Boolean);
  return parts.length > 0 && parts.every(isHttpUrl);
};

export const configFiles = [
  { path: 'api/.env', rules: {
    SUPABASE_URL: isHttpUrl,
    SUPABASE_SERVICE_ROLE_KEY: isServerKey,
    WEB_ORIGIN: isHttpOrigins,
    OWNER_STORE_SLUG: isSlug,
    OWNER_USER_ID: value => value === undefined || value === '' || isUuid(value),
    ALLOW_UNBOUND_OWNER: value => value === undefined || value === '' || value === 'true' || value === 'false',
    PORT: isInteger(1, 65535),
    TRUST_PROXY_HOPS: isInteger(0, Number.MAX_SAFE_INTEGER),
  } },
  { path: 'web/.env.local', rules: webRules },
  { path: 'owner_app/dart_defines.json', rules: {
    SUPABASE_URL: isHttpUrl,
    SUPABASE_ANON_KEY: isPublicKey,
    API_URL: isHttpUrl,
    OWNER_EMAIL_LOGIN: value => value === 'true' || value === 'false',
    OWNER_PHONE_LOGIN: value => value === undefined || value === 'true' || value === 'false',
  } },
  { path: 'supabase/.env', optional: true, rules: {
    DATABASE_URL: value => isUrl(value, ['postgres:', 'postgresql:']) && !value.includes('[YOUR-'),
    STORE_SLUG: isSlug,
    STORE_NAME: isSet,
    STORE_LOGO_URL: optional(isHttpUrl),
    STORE_ADDRESS: optional(isSet),
    STORE_GOOGLE_REVIEW_URL: optional(isHttpUrl),
    STORE_STAMPS_REQUIRED: isInteger(1, 2147483647),
    OWNER_PHONE: optional(value => isSet(value) && /^\+91\d{10}$/.test(value)),
    OWNER_EMAIL: optional(value => isSet(value) && /^[^\s@]+@[^\s@]+$/.test(value)),
  } },
];

