import { createHash, randomBytes } from 'node:crypto';
import { access, readFile, readdir, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';

export const root = new URL('../../', import.meta.url);
export const env = async path => parseEnv(await readFile(new URL(path, root), 'utf8'));
export const loginFile = new URL('owner_app/OWNER_LOGIN.txt', root);
const migrations = new URL('supabase/migrations/', root);
const tables = ['stores', 'store_staff', 'customers', 'cards', 'stamp_events', 'idempotency_keys'];
const functions = ['add_stamp', 'undo_stamp', 'redeem_gift', 'generate_customer_code'];
const errorCode = error => typeof error?.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(error.code)
  ? ' (' + error.code + ')' : '';

export async function connect() {
  const { DATABASE_URL } = await env('supabase/.env');
  const parsed = new URL(DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw new Error();
  if (parsed.hostname.endsWith('.supabase.co') || parsed.hostname.endsWith('.pooler.supabase.com')) {
    if (parsed.searchParams.has('sslrootcert')) {
      parsed.searchParams.set('sslmode', 'verify-full');
    } else {
      parsed.searchParams.set('sslmode', 'require');
      parsed.searchParams.set('uselibpqcompat', 'true');
    }
  }
  const db = new pg.Client({ connectionString: parsed.toString(), connectionTimeoutMillis: 15000, statement_timeout: 60000 });
  await db.connect();
  return db;
}

export const authClient = (url, key, token) => createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  ...(token ? { global: { headers: { Authorization: 'Bearer ' + token } } } : {}),
});

export async function migrate(db) {
  for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    const sql = await readFile(new URL(file, migrations), 'utf8');
    const checksum = createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
    await db.query('begin');
    try {
      await db.query("select pg_advisory_xact_lock(hashtext('parth-fashion-migrations'))");
      await db.query(`create schema if not exists loyalty_deploy;
        revoke all on schema loyalty_deploy from public, anon, authenticated;
        create table if not exists loyalty_deploy.migrations (
          filename text primary key, checksum text not null, applied_at timestamptz not null default now()
        );`);
      const previous = await db.query('select checksum from loyalty_deploy.migrations where filename = $1', [file]);
      if (previous.rowCount) {
        if (previous.rows[0].checksum !== checksum) throw new Error('Migration checksum mismatch');
      } else {
        const { rows: [history] } = await db.query("select to_regclass('supabase_migrations.schema_migrations') is not null as exists");
        const cliVersion = file.match(/^(\d+)_/)?.[1];
        const recordedByCli = history.exists && cliVersion && (await db.query(
          'select 1 from supabase_migrations.schema_migrations where version = $1', [cliVersion],
        )).rowCount;
        if (!recordedByCli) await db.query(sql);
        await db.query('insert into loyalty_deploy.migrations(filename, checksum) values ($1, $2)', [file, checksum]);
      }
      await db.query('commit');
      console.log('PASS migration ' + file + (previous.rowCount ? ' (already applied)' : ''));
    } catch (error) {
      await db.query('rollback').catch(() => {});
      throw error;
    }
  }
}

async function verify(db) {
  const { rows: relations } = await db.query(`
    select c.relname, c.relrowsecurity,
      not exists (select from pg_policy p where p.polrelid = c.oid and (
        0 = any(p.polroles) or exists (
          select from pg_roles policy_role cross join pg_roles client
          where policy_role.oid = any(p.polroles) and client.rolname in ('anon', 'authenticated')
          and pg_has_role(client.oid, policy_role.oid, 'MEMBER')
        )
      )) as no_client_policies
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname = any($1)
  `, [tables]);
  const { rows: routines } = await db.query(`
    select distinct p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.proname = any($1)
  `, [functions]);
  let valid = true;
  console.log('Object | Exists | RLS | No client policies');
  for (const name of tables) {
    const row = relations.find(relation => relation.relname === name);
    const status = [Boolean(row), row?.relrowsecurity === true, row?.no_client_policies === true];
    console.log(name + ' | ' + status.map(value => value ? 'PASS' : 'FAIL').join(' | '));
    valid &&= status.every(Boolean);
  }
  for (const name of functions) {
    const exists = routines.some(routine => routine.proname === name);
    console.log(name + ' | ' + (exists ? 'PASS' : 'FAIL') + ' | — | —');
    valid &&= exists;
  }
  if (!valid) throw new Error();
}

async function findOwner(admin, email) {
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw error;
    const user = data.users.find(user => user.email?.toLowerCase() === email.toLowerCase());
    if (user || !data.nextPage || data.users.length < 100) return user;
  }
}

async function provisionOwner(db, storeId, api, email, existingPassword) {
  const admin = authClient(api.SUPABASE_URL, api.SUPABASE_SERVICE_ROLE_KEY);
  let user = await findOwner(admin, email);
  let password = existingPassword;
  if (!user) {
    const exists = await access(loginFile).then(() => true, error => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    });
    if (exists) throw new Error();
    password = randomBytes(32).toString('base64url') + '!aA9';
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) throw error ?? new Error();
    user = data.user;
    await writeFile(loginFile, 'Email: ' + email + '\nPassword: ' + password + '\n', { flag: 'wx', mode: 0o600 });
    console.log('PASS owner created and credentials saved to owner_app/OWNER_LOGIN.txt');
  } else {
    console.log('PASS existing owner reused');
    const saved = await access(loginFile).then(() => true, () => false);
    if (!saved && password) {
      const { error } = await authClient(api.SUPABASE_URL, api.SUPABASE_SERVICE_ROLE_KEY)
        .auth.signInWithPassword({ email, password });
      if (error) throw error;
      await writeFile(loginFile, 'Email: ' + email + '\nPassword: ' + password + '\n', { flag: 'wx', mode: 0o600 });
      console.log('PASS owner credentials saved to owner_app/OWNER_LOGIN.txt');
    } else if (saved) {
      console.log('PASS existing owner credentials file preserved');
    } else {
      console.log('FAIL owner credentials file — existing account password is unavailable');
      process.exitCode = 1;
    }
  }
  if (db && storeId) {
    await db.query('insert into public.store_staff(user_id, store_id) values ($1, $2) on conflict do nothing', [user.id, storeId]);
    console.log('PASS owner store membership');
  } else if (storeId) {
    const { error } = await admin.from('store_staff').upsert(
      { user_id: user.id, store_id: storeId }, { onConflict: 'user_id,store_id', ignoreDuplicates: true },
    );
    if (error) throw error;
    const result = await admin.from('store_staff').select('user_id').eq('user_id', user.id).eq('store_id', storeId).single();
    if (result.error || !result.data) throw result.error ?? new Error();
    console.log('PASS owner store membership via Supabase REST');
  }
  return password ? { email, password } : null;
}

async function seedViaRest(api, seed) {
  const admin = authClient(api.SUPABASE_URL, api.SUPABASE_SERVICE_ROLE_KEY);
  let allTables = true;
  console.log('Object | REST existence | Catalog RLS | Catalog policies');
  for (const name of tables) {
    const { error } = await admin.from(name).select('*').limit(0);
    console.log(name + ' | ' + (error ? 'FAIL' : 'PASS') + ' | FAIL (unverified) | FAIL (unverified)');
    allTables &&= !error;
  }
  if (!allTables) return null;
  const { data: existing, error: readError } = await admin.from('stores').select('name,address,logo_url,google_review_url')
    .eq('slug', api.OWNER_STORE_SLUG).maybeSingle();
  if (readError) throw readError;
  const { data, error } = await admin.from('stores').upsert({
    slug: api.OWNER_STORE_SLUG,
    name: seed.STORE_NAME || existing?.name || 'Parth Fashion',
    address: seed.STORE_ADDRESS || existing?.address || 'Address to be updated',
    logo_url: seed.STORE_LOGO_URL || existing?.logo_url || null,
    google_review_url: seed.STORE_GOOGLE_REVIEW_URL || existing?.google_review_url || null,
    stamps_required: 5,
  }, { onConflict: 'slug' }).select('id,stamps_required').single();
  if (error || data?.stamps_required !== 5) throw error ?? new Error();
  console.log('PASS store seed via Supabase REST');
  const generated = await admin.rpc('generate_customer_code', { p_store_id: data.id });
  console.log(!generated.error && /^\d{6}$/.test(generated.data) ? 'PASS generate_customer_code RPC' : 'FAIL generate_customer_code RPC');
  return data.id;
}

export async function setup() {
  const api = await env('api/.env');
  const seed = await env('supabase/.env');
  const origin = new URL(api.SUPABASE_URL).origin;
  console.log('Google Authorized redirect URI: ' + new URL('/auth/v1/callback', origin));
  console.log('Supabase Site URL: http://localhost:3000');
  console.log('Supabase Redirect URLs: http://localhost:3000/auth/callback**');
  let stage = 'database connection';
  let db;
  try {
    db = await connect();
    stage = 'migrations';
    await migrate(db);
    stage = 'schema verification';
    await verify(db);
    stage = 'store seed';
    const { rows: [store] } = await db.query(`
      insert into public.stores (slug, name, address, logo_url, google_review_url, stamps_required)
      values ($1, coalesce($2, 'Parth Fashion'), coalesce($3, 'Address to be updated'), $4, $5, 5)
      on conflict (slug) do update set
        name = coalesce($2, stores.name),
        address = coalesce($3, stores.address, excluded.address),
        logo_url = coalesce($4, stores.logo_url),
        google_review_url = coalesce($5, stores.google_review_url),
        stamps_required = 5
      returning id
    `, [api.OWNER_STORE_SLUG, seed.STORE_NAME || null, seed.STORE_ADDRESS || null,
      seed.STORE_LOGO_URL || null, seed.STORE_GOOGLE_REVIEW_URL || null]);
    console.log('PASS store seed');
    stage = 'owner configuration';
    const email = seed.OWNER_EMAIL?.trim();
    if (!email || !/^[^\s@]+@[^\s@]+$/.test(email) || email.includes('PASTE_')) {
      console.log('FAIL set OWNER_EMAIL in supabase/.env');
      process.exitCode = 1;
      return;
    }
    stage = 'owner provisioning';
    return { credentials: await provisionOwner(db, store.id, api, email, seed.OWNER_PASSWORD) };
  } catch (error) {
    console.log('FAIL ' + stage + errorCode(error));
    process.exitCode = 1;
    if (stage === 'database connection') {
      const storeId = await seedViaRest(api, seed).catch(error => {
        console.log('FAIL store seed via Supabase REST' + errorCode(error));
        return null;
      });
      const email = seed.OWNER_EMAIL?.trim();
      if (!email || !/^[^\s@]+@[^\s@]+$/.test(email) || email.includes('PASTE_')) {
        console.log('FAIL set OWNER_EMAIL in supabase/.env');
        return { credentials: null };
      }
      try {
        return { credentials: await provisionOwner(null, storeId, api, email, seed.OWNER_PASSWORD) };
      } catch (error) {
        console.log('FAIL owner provisioning or membership via Supabase APIs' + errorCode(error));
        return { credentials: null };
      }
    }
  } finally {
    await db?.end().catch(() => {});
  }
}
