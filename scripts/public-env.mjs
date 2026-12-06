export function isSet(value) {
  return typeof value === 'string' && value.trim().length > 0 && !value.includes('PASTE_');
}

export function isUrl(value, protocols) {
  if (!isSet(value)) return false;
  try {
    const url = new URL(value);
    return url.hostname.length > 0 && protocols.includes(url.protocol);
  }
  catch { return false; }
}

export const isHttpUrl = value => isUrl(value, ['http:', 'https:']);

export function hasKeyRole(value, prefix, role) {
  if (!isSet(value)) return false;
  if (value.startsWith(prefix)) return value.length > prefix.length;
  const parts = value.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[\w-]+$/.test(part))) return false;
  try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role === role; }
  catch { return false; }
}

export const isPublicKey = value => hasKeyRole(value, 'sb_publishable_', 'anon');

export function isLocalHostname(hostname) {
  return ['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'].includes(hostname.toLowerCase());
}

export const webRules = {
  NEXT_PUBLIC_SUPABASE_URL: isHttpUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: isPublicKey,
  NEXT_PUBLIC_API_URL: isHttpUrl,
};

export function invalidWebProductionVariables(values, env = process.env) {
  const invalid = invalidVariables(webRules, values);
  const api = values.NEXT_PUBLIC_API_URL;
  if (!invalid.includes('NEXT_PUBLIC_API_URL') && api) {
    const url = new URL(api);
    const strictProd = env.VERCEL === '1'
      || env.VERCEL_ENV === 'production'
      || env.VERCEL_ENV === 'preview'
      || env.WEB_PRODUCTION === '1';
    const localHost = isLocalHostname(url.hostname);
    if (strictProd && (url.protocol !== 'https:' || localHost)) {
      invalid.push('NEXT_PUBLIC_API_URL (must be non-localhost https in production)');
    } else if (env.NODE_ENV === 'production' && !localHost && url.protocol !== 'https:') {
      invalid.push('NEXT_PUBLIC_API_URL (must use https for non-local API URLs)');
    }
  }
  return invalid;
}

export function invalidVariables(rules, values) {
  return Object.entries(rules)
    .filter(([key, validate]) => !validate(values[key]))
    .map(([key]) => key);
}
