import { invalidWebProductionVariables } from '../scripts/public-env.mjs';

export default function nextConfig() {
  const invalid = invalidWebProductionVariables(process.env, process.env);
  if (invalid.length) {
    throw new Error(
      'Web configuration — fix ' + invalid.join(', ') +
      ' in web/.env.local or in the hosting environment. Use an anon or publishable Supabase key.',
    );
  }

  const supabaseOrigin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin;
  const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL).origin;
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data:",
    "font-src 'self'",
    `connect-src 'self' ${supabaseOrigin} ${apiOrigin}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
  ].join('; ');

  return {
    async headers() {
      return [
        {
          source: '/(.*)',
          headers: [
            { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'Referrer-Policy', value: 'no-referrer' },
            { key: 'X-Frame-Options', value: 'DENY' },
            { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
            { key: 'Content-Security-Policy', value: csp },
          ],
        },
        {
          source: '/s/:path*',
          headers: [
            { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          ],
        },
      ];
    },
  };
}
