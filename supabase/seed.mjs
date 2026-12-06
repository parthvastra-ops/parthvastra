import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { configFiles, invalidVariables } from '../scripts/env-rules.mjs';

const env = {
  STORE_SLUG: 'parth-fashion',
  STORE_NAME: 'Parth Fashion',
  STORE_LOGO_URL: '',
  STORE_ADDRESS: '',
  STORE_GOOGLE_REVIEW_URL: '',
  STORE_STAMPS_REQUIRED: '5',
  OWNER_PHONE: '',
  OWNER_EMAIL: '',
  ...process.env,
};

const { rules } = configFiles.find(file => file.path === 'supabase/.env');
const invalid = invalidVariables(rules, env);
if (env.OWNER_PHONE && env.OWNER_EMAIL) invalid.push('OWNER_PHONE / OWNER_EMAIL (set at most one)');
if (invalid.length) {
  console.error('Seed configuration — fix ' + invalid.join(', ') + ' in supabase/.env.');
  process.exit(1);
}

let database;
let password;
try {
  database = new URL(env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(database.protocol)) throw new Error();
  password = decodeURIComponent(database.password) || database.searchParams.get('password');
  database.password = '';
  database.searchParams.delete('password');
} catch {
  console.error('DATABASE_URL must be a valid PostgreSQL connection URL.');
  process.exit(1);
}

const result = spawnSync('psql', [
  '-X', '-v', 'ON_ERROR_STOP=1', '-d', database.toString(),
  '-f', fileURLToPath(new URL('seed-store.sql', import.meta.url)),
], { stdio: 'inherit', env: { ...env, PGPASSWORD: password ?? '' } });

if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
