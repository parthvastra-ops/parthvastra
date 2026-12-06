import 'dotenv/config';
import { z } from 'zod';
import { createApp, slug } from './app.js';
import { supabaseBackend } from './backend.js';

const configured = z.string().refine(value => value.trim().length > 0 && !value.includes('PASTE_'));
const configuredUrl = configured.refine(value => {
  try {
    const url = new URL(value);
    return url.hostname.length > 0 && ['http:', 'https:'].includes(url.protocol);
  } catch {
    return false;
  }
});
const integer = configured.regex(/^\d+$/).transform(Number);
const webOrigins = configured.transform((value, ctx) => {
  const parts = value.split(',').map(item => item.trim()).filter(Boolean);
  if (!parts.length) {
    ctx.addIssue({ code: 'custom', message: 'WEB_ORIGIN must include at least one URL' });
    return z.NEVER;
  }
  const origins: string[] = [];
  for (const part of parts) {
    if (part.includes('PASTE_')) {
      ctx.addIssue({ code: 'custom', message: 'Unconfigured WEB_ORIGIN placeholder' });
      return z.NEVER;
    }
    try {
      const url = new URL(part);
      if (!url.hostname || !['http:', 'https:'].includes(url.protocol)) throw new Error();
      origins.push(url.origin);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Invalid WEB_ORIGIN URL' });
      return z.NEVER;
    }
  }
  return [...new Set(origins)];
});

const result = z.object({
  SUPABASE_URL: configuredUrl,
  SUPABASE_SERVICE_ROLE_KEY: configured.refine(value => {
    if (value.startsWith('sb_secret_')) return value.length > 'sb_secret_'.length;
    const parts = value.split('.');
    if (parts.length !== 3 || parts.some(part => !/^[\w-]+$/.test(part))) return false;
    try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role === 'service_role'; }
    catch { return false; }
  }),
  WEB_ORIGIN: webOrigins,
  OWNER_STORE_SLUG: configured.pipe(slug),
  OWNER_USER_ID: z.preprocess(
    value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.uuid().optional(),
  ),
  PORT: integer.pipe(z.number().int().min(1).max(65535)),
  TRUST_PROXY_HOPS: z.string().optional().default('1').pipe(integer).pipe(z.number().int().nonnegative()),
}).safeParse(process.env);

if (!result.success) {
  const fields = [...new Set(result.error.issues.map(issue => issue.path[0]))];
  console.error('API configuration — fix ' + fields.join(', ') +
    ' in api/.env or in the hosting environment. Use a service_role or secret Supabase key.');
  process.exit(1);
}

const env = result.data;
const server = createApp(supabaseBackend(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY), {
  webOrigin: env.WEB_ORIGIN,
  ownerStoreSlug: env.OWNER_STORE_SLUG,
  ownerUserId: env.OWNER_USER_ID,
  trustProxyHops: env.TRUST_PROXY_HOPS,
}).listen(env.PORT, '0.0.0.0', () => console.log('Loyalty API listening on port', env.PORT));

server.requestTimeout = 15_000;
server.headersTimeout = 20_000;
server.keepAliveTimeout = 65_000;

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down API`);
  const timer = setTimeout(() => process.exit(1), 10_000);
  timer.unref();
  server.close(() => {
    clearTimeout(timer);
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
