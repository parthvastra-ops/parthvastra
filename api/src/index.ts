import 'dotenv/config';
import { createApp } from './app.js';
import { supabaseBackend } from './backend.js';
import { parseApiEnv } from './config.js';

const parsed = parseApiEnv(process.env);
if (!parsed.ok) {
  console.error(parsed.message);
  process.exit(1);
}

const env = parsed.data;
const server = createApp(supabaseBackend(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY), {
  webOrigin: env.WEB_ORIGIN,
  ownerStoreSlug: env.OWNER_STORE_SLUG,
  ownerUserId: env.OWNER_USER_ID,
  allowUnboundOwner: env.NODE_ENV !== 'production' && env.ALLOW_UNBOUND_OWNER,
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
