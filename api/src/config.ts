import { z } from 'zod';
import { slug } from './app.js';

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

const optionalUuid = z.preprocess(
  value => (typeof value === 'string'
    ? (value.trim() === '' ? undefined : value.trim())
    : value),
  z.uuid().optional(),
);

const booleanFlag = z.preprocess(
  value => (typeof value === 'string' ? value.trim() : value),
  z.enum(['true', 'false']).optional().transform(value => value === 'true'),
);

export const apiEnvSchema = z.object({
  NODE_ENV: z.string().optional(),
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
  OWNER_USER_ID: optionalUuid,
  ALLOW_UNBOUND_OWNER: booleanFlag,
  PORT: integer.pipe(z.number().int().min(1).max(65535)),
  TRUST_PROXY_HOPS: z.string().optional().default('1').pipe(integer).pipe(z.number().int().nonnegative()),
}).superRefine((data, ctx) => {
  const isProd = data.NODE_ENV === 'production';
  if (!data.OWNER_USER_ID && (isProd || !data.ALLOW_UNBOUND_OWNER)) {
    ctx.addIssue({
      code: 'custom',
      path: ['OWNER_USER_ID'],
      message: isProd
        ? 'OWNER_USER_ID must be a valid UUID when NODE_ENV=production'
        : 'OWNER_USER_ID must be a valid UUID (or set ALLOW_UNBOUND_OWNER=true outside production)',
    });
  }
});

export function parseApiEnv(rawEnv: Record<string, string | undefined>) {
  const result = apiEnvSchema.safeParse(rawEnv);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map(issue => String(issue.path[0])))];
    return {
      ok: false as const,
      fields,
      message: 'API configuration — fix ' + fields.join(', ') +
        ' in api/.env or in the hosting environment. Use a service_role or secret Supabase key and a valid OWNER_USER_ID UUID.',
    };
  }
  return { ok: true as const, data: result.data };
}
