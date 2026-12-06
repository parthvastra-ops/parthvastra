import { randomUUID } from 'node:crypto';

function argValue(prefix) {
  const match = process.argv.find(item => item.startsWith(prefix + '='));
  return match ? match.slice(prefix.length + 1) : '';
}

const webUrlRaw = (process.env.WEB_URL || argValue('--web')).trim();
const apiUrlRaw = (process.env.API_URL || argValue('--api')).trim();
const slug = (process.env.STORE_SLUG || argValue('--slug') || 'parth-fashion').trim();

if (!webUrlRaw || !apiUrlRaw) {
  console.error('Usage: WEB_URL=https://... API_URL=https://... [STORE_SLUG=parth-fashion] npm run smoke-prod');
  process.exit(1);
}

const webUrl = new URL(webUrlRaw).toString().replace(/\/$/, '');
const webOrigin = new URL(webUrl).origin;
const apiUrl = new URL(apiUrlRaw).toString().replace(/\/$/, '');

let failed = false;
function record(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failed = true;
}

function containsServiceRoleSecret(bodyText) {
  if (/sb_secret_[A-Za-z0-9_-]{12,}/.test(bodyText)) return true;
  const jwtMatches = bodyText.match(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) ?? [];
  for (const token of jwtMatches) {
    try {
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
      if (payload?.role === 'service_role') return true;
    } catch {
      // Ignore non-JSON tokens.
    }
  }
  return false;
}

try {
  const health = await fetch(apiUrl + '/health', { signal: AbortSignal.timeout(15000) });
  const healthBody = await health.json().catch(() => null);
  record('API GET /health', health.status === 200 && healthBody?.status === 'ok', `HTTP ${health.status}`);

  const ready = await fetch(apiUrl + '/health/ready', { signal: AbortSignal.timeout(15000) });
  const readyBody = await ready.json().catch(() => null);
  record('API GET /health/ready', ready.status === 200 && readyBody?.status === 'ready', `HTTP ${ready.status}`);

  const allowedCors = await fetch(apiUrl + '/customer/join', {
    method: 'OPTIONS',
    headers: {
      Origin: webOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Authorization, Content-Type, Idempotency-Key',
    },
    signal: AbortSignal.timeout(15000),
  });
  const allowedOriginHeader = allowedCors.headers.get('access-control-allow-origin');
  record(
    'API CORS preflight allowed origin',
    (allowedCors.status === 200 || allowedCors.status === 204) && allowedOriginHeader === webOrigin,
    `HTTP ${allowedCors.status}, allow-origin=${allowedOriginHeader ?? 'none'}`,
  );

  const randomOrigin = 'https://untrusted-' + randomUUID() + '.example.com';
  const deniedCors = await fetch(apiUrl + '/customer/join', {
    method: 'OPTIONS',
    headers: {
      Origin: randomOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Authorization, Content-Type',
    },
    signal: AbortSignal.timeout(15000),
  });
  const deniedOriginHeader = deniedCors.headers.get('access-control-allow-origin');
  record(
    'API CORS preflight random origin denied',
    deniedOriginHeader !== randomOrigin && deniedOriginHeader !== '*',
    `allow-origin=${deniedOriginHeader ?? 'none'}`,
  );

  const unauthChecks = [
    ['POST', '/customer/join', { store_slug: slug }],
    ['GET', '/customer/me?store_slug=' + encodeURIComponent(slug), null],
    ['POST', '/owner/lookup', { code: '000000' }],
    ['POST', '/owner/stamp', { card_id: randomUUID() }],
    ['POST', '/owner/undo', { card_id: randomUUID() }],
    ['POST', '/owner/redeem', { card_id: randomUUID() }],
  ];
  for (const [method, path, body] of unauthChecks) {
    const res = await fetch(apiUrl + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    record(`Unauthenticated ${method} ${path.split('?')[0]}`, res.status === 401, `HTTP ${res.status}`);
  }

  const storeRes = await fetch(webUrl + '/s/' + encodeURIComponent(slug), { signal: AbortSignal.timeout(15000) });
  const storeHtml = await storeRes.text();
  record(`Web GET /s/${slug}`, storeRes.status === 200, `HTTP ${storeRes.status}`);

  const unknownRes = await fetch(webUrl + '/s/smoke-unknown-' + randomUUID(), { signal: AbortSignal.timeout(15000) });
  record('Web GET unknown store returns 404', unknownRes.status === 404, `HTTP ${unknownRes.status}`);

  const hsts = storeRes.headers.get('strict-transport-security');
  const nosniff = storeRes.headers.get('x-content-type-options');
  const referrer = storeRes.headers.get('referrer-policy');
  const xfo = storeRes.headers.get('x-frame-options');
  const csp = storeRes.headers.get('content-security-policy');
  const robots = storeRes.headers.get('x-robots-tag');
  record(
    'Web security headers present',
    Boolean(hsts && nosniff === 'nosniff' && referrer && (xfo || csp?.includes('frame-ancestors')) && csp),
    `hsts=${Boolean(hsts)}, nosniff=${nosniff ?? 'none'}, referrer=${referrer ?? 'none'}, csp=${Boolean(csp)}`,
  );
  record('Web /s/* X-Robots-Tag noindex', Boolean(robots?.toLowerCase().includes('noindex')), robots ?? 'none');
  record('Web /s/* contains no service_role secret', !containsServiceRoleSecret(storeHtml));
} catch (error) {
  console.error('FAIL smoke script error:', error instanceof Error ? error.message : String(error));
  failed = true;
}

if (failed) process.exitCode = 1;
