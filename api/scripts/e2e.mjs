import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { connect, env, authClient, root, setup } from './setup-live.mjs';

const check = condition => { if (!condition) throw new Error(); };

async function start(path, args, cwd, environment) {
  const childEnv = { ...process.env, ...environment, NEXT_TELEMETRY_DISABLED: '1' };
  delete childEnv.DATABASE_URL;
  delete childEnv.OWNER_PASSWORD;
  if (cwd !== 'api/') delete childEnv.SUPABASE_SERVICE_ROLE_KEY;
  const child = spawn(process.execPath, [fileURLToPath(new URL(path, root)), ...args], {
    cwd: new URL(cwd, root),
    env: childEnv,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.on('error', () => {});
  return child;
}

async function stop(child) {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
}

async function ready(url, child, status = 200) {
  for (let attempt = 0; attempt < 90; attempt++) {
    if (!child.pid || child.exitCode !== null) throw new Error();
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(2000) })).status === status) return;
    } catch {
      // Wait for the process to bind its port.
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error();
}

function requester(base) {
  return async (path, { token, body, key } = {}) => {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (key) headers['Idempotency-Key'] = key;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    return { status: response.status, body: await response.json() };
  };
}

async function signIn(api, publicKey, credentials) {
  const client = authClient(api.SUPABASE_URL, publicKey);
  const { data, error } = await client.auth.signInWithPassword(credentials);
  check(!error && data.session);
  return data.session.access_token;
}

async function run(credentials) {
  let stage = 'read local configuration';
  let apiServer, webServer, admin, customerId, staffId, cardId;
  let fixtureAttempted = false;
  try {
    const api = await env('api/.env');
    const web = await env('web/.env.local');
    const seed = await env('supabase/.env');
    const slug = process.env.OWNER_STORE_SLUG?.trim() || api.OWNER_STORE_SLUG;
    const remoteApi = process.env.API_URL?.trim().replace(/\/$/, '');
    const remoteWeb = process.env.WEB_URL?.trim().replace(/\/$/, '');
    const base = remoteApi || ('http://localhost:' + api.PORT);
    const site = remoteWeb || 'http://localhost:3000';
    const publicKey = web.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const apiCall = requester(base);

    stage = 'start API and web';
    const localApiEnv = { ...api };
    if (!(credentials?.password || seed.OWNER_PASSWORD)) {
      delete localApiEnv.OWNER_USER_ID;
      localApiEnv.ALLOW_UNBOUND_OWNER = 'true';
    }
    if (!remoteApi) apiServer = await start('api/dist/index.js', [], 'api/', localApiEnv);
    if (!remoteWeb) webServer = await start('node_modules/next/dist/bin/next', ['start', '-p', '3000'], 'web/', web);
    await Promise.all([
      apiServer ? ready(base + '/health', apiServer, 200) : fetch(base + '/health', { signal: AbortSignal.timeout(15000) }).then(r => check(r.status === 200)),
      webServer ? ready(site + '/', webServer) : fetch(site + '/', { signal: AbortSignal.timeout(15000) }).then(r => check(r.status === 200)),
    ]);
    const storeReady = (await apiCall('/stores/' + slug)).status === 200;
    console.log('PASS API and web processes responding');
    console.log(storeReady ? 'PASS API store endpoint healthy' : 'FAIL API store endpoint unavailable');

    stage = 'web store routes';
    const rootRes = await fetch(site + '/');
    const rootHtml = await rootRes.text();
    const rootOk = rootRes.status === 200 && !rootHtml.includes('Scan the QR at your store to open your card');
    const legacy = await fetch(site + '/s/' + slug, { redirect: 'manual' });
    const legacyLocation = legacy.headers.get('location') ?? '';
    const legacyOk = legacy.status === 307 && new URL(legacyLocation, site).pathname === '/';
    const unknown = (await fetch(site + '/s/e2e-unknown-' + randomUUID())).status;
    console.log((rootOk ? 'PASS' : 'FAIL') + ' web root customer pass (HTTP ' + rootRes.status + ')');
    console.log((legacyOk ? 'PASS' : 'FAIL') + ' web legacy /s/' + slug + ' temporary redirect (HTTP ' + legacy.status + ')');
    console.log((unknown === 404 ? 'PASS' : 'FAIL') + ' web unknown store (HTTP ' + unknown + ')');
    if (!rootOk || !legacyOk || unknown !== 404) process.exitCode = 1;

    stage = 'owner password sign-in';
    admin = authClient(api.SUPABASE_URL, api.SUPABASE_SERVICE_ROLE_KEY);
    let ownerLogin = credentials ?? { email: seed.OWNER_EMAIL, password: seed.OWNER_PASSWORD };
    if (!ownerLogin.password && storeReady) {
      stage = 'provision temporary store staff';
      ownerLogin = {
        email: 'loyalty-e2e-staff-' + randomUUID() + '@example.com',
        password: randomBytes(32).toString('base64url') + '!aA9',
      };
      const { data, error } = await admin.auth.admin.createUser({ ...ownerLogin, email_confirm: true });
      check(!error && data.user);
      staffId = data.user.id;
      const db = await connect();
      try {
        const inserted = await db.query(
          'insert into public.store_staff(user_id, store_id) select $1, id from public.stores where slug = $2',
          [staffId, slug],
        );
        check(inserted.rowCount === 1);
      } finally {
        await db.end();
      }
    }
    const ownerToken = ownerLogin.password ? await signIn(api, publicKey, ownerLogin).catch(() => null) : null;
    console.log((ownerToken ? 'PASS ' : 'FAIL ') + (staffId ? 'temporary store staff' : 'owner') + ' password sign-in');

    stage = 'create and sign in test customer';
    const email = 'loyalty-e2e-' + randomUUID() + '@example.com';
    const password = randomBytes(32).toString('base64url') + '!aA9';
    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { name: 'Loyalty E2E fixture' },
    });
    check(!error && data.user);
    customerId = data.user.id;
    const token = await signIn(api, publicKey, { email, password });
    console.log('PASS temporary customer authenticated through Supabase');
    stage = 'customer enrollment and query authorization';
    const join = await apiCall('/customer/join', { token, body: { store_slug: slug } });
    const again = await apiCall('/customer/join', { token, body: { store_slug: slug } });
    const me = await apiCall('/customer/me?store_slug=' + encodeURIComponent(slug), { token });
    check([join, again, me].every(response => response.status === 403 && response.body.error === 'google_required'));
    console.log('PASS Google-only customer endpoints reject the email/password JWT');
    console.log('FAIL browser Google OAuth verification — requires a real Google sign-in');

    stage = 'verify client REST access restrictions';
    console.log('Table | Anon REST denied | Authenticated REST denied');
    const clients = [authClient(api.SUPABASE_URL, publicKey), authClient(api.SUPABASE_URL, publicKey, token)];
    for (const table of ['stores', 'store_staff', 'customers', 'cards', 'stamp_events', 'idempotency_keys']) {
      const results = await Promise.all(clients.map(client => client.from(table).select('*').limit(1)));
      const statuses = results.map(result => result.error?.code === '42501' || (!result.error && result.data?.length === 0));
      if (!statuses.every(Boolean)) process.exitCode = 1;
      console.log(table + ' | ' + statuses.map(status => status ? 'PASS' : 'FAIL').join(' | '));
    }

    const probeCard = randomUUID();
    const probeStatuses = [];
    for (const [action, body] of [
      ['lookup', { code: '000000' }], ['stamp', { card_id: probeCard }],
      ['undo', { card_id: probeCard }], ['redeem', { card_id: probeCard }],
    ]) probeStatuses.push((await apiCall('/owner/' + action, { token, body, key: randomUUID() })).status);
    console.log(probeStatuses.every(status => status === 403)
      ? 'PASS customer JWT denied on every owner route'
      : 'FAIL customer authorization check returned ' + probeStatuses.join(', '));

    if (!storeReady || !ownerToken) {
      console.log('FAIL owner card lifecycle and lookup rate limit prerequisites');
      process.exitCode = 1;
      return;
    }

    stage = 'create temporary card through service-side RPC';
    const { data: store, error: storeError } = await admin.from('stores').select('id').eq('slug', slug).single();
    check(!storeError && store);
    const joinArgs = {
      p_store_id: store.id, p_user_id: customerId, p_name: 'Loyalty E2E fixture', p_email: email,
    };
    stage = 'customer endpoint contract with a Google fixture and live database';
    const [{ createApp }, { supabaseBackend }] = await Promise.all([
      import('../dist/app.js'), import('../dist/backend.js'),
    ]);
    const backend = supabaseBackend(api.SUPABASE_URL, api.SUPABASE_SERVICE_ROLE_KEY);
    const fixtureToken = randomUUID();
    const fixtureApi = request(createApp({
      ...backend,
      async getUser(candidate) {
        return candidate === fixtureToken ? {
          id: customerId, email, user_metadata: { name: 'Loyalty E2E fixture' },
          identities: [{ provider: 'google' }],
        } : null;
      },
    }, {
      webOrigin: api.WEB_ORIGIN,
      ownerStoreSlug: slug,
      ...(api.OWNER_USER_ID ? { ownerUserId: api.OWNER_USER_ID } : { allowUnboundOwner: true }),
    }));
    fixtureAttempted = true;
    const callJoin = () => fixtureApi.post('/customer/join').auth(fixtureToken, { type: 'bearer' })
      .send({ store_slug: slug }).timeout(20000);
    const firstJoin = await callJoin();
    const secondJoin = await callJoin();
    const fixtureMe = await fixtureApi.get('/customer/me').auth(fixtureToken, { type: 'bearer' })
      .query({ store_slug: slug }).timeout(20000);
    for (const result of [firstJoin, secondJoin, fixtureMe]) {
      check(result.status === 200 && /^\d{6}$/.test(result.body.code ?? ''));
      check(Object.keys(result.body).sort().join(',') === 'code,customer_name,gift_ready,stamps,stamps_required,store');
      check(Object.keys(result.body.store).sort().join(',') ===
        'address,google_place_id,google_review_url,latitude,logo_url,longitude,name');
      check(result.body.code === firstJoin.body.code);
      check(Number.isInteger(result.body.stamps) && result.body.stamps >= 0);
      check(Number.isInteger(result.body.stamps_required) && result.body.stamps_required > 0);
      check(typeof result.body.gift_ready === 'boolean');
    }
    console.log('PASS customer join/me idempotency and privacy with Google fixture and live database');

    stage = 'verify temporary card through service-side RPC';
    const { data: fixture, error: fixtureError } = await admin.rpc('join_customer', joinArgs).select('id,code').single();
    check(!fixtureError);
    check(/^\d{6}$/.test(fixture?.code ?? ''));
    const repeat = await admin.rpc('join_customer', joinArgs).select('id,code').single();
    check(!repeat.error && repeat.data.id === fixture.id && repeat.data.code === fixture.code);
    console.log('PASS live enrollment RPC returns the same customer and six-digit code on repeat');
    const { data: card, error: cardError } = await admin.from('cards').select('id').eq('customer_id', fixture.id).single();
    check(!cardError && card);
    cardId = card.id;
    console.log('PASS created a temporary six-digit card to exercise owner routes');

    stage = 'forbid customer on all owner routes';
    for (const [action, body] of [
      ['lookup', { code: fixture.code }], ['stamp', { card_id: cardId }],
      ['undo', { card_id: cardId }], ['redeem', { card_id: cardId }],
    ]) {
      const denied = await apiCall('/owner/' + action, { token, body, key: randomUUID() });
      check(denied.status === 403 && denied.body.error === 'not_staff');
    }
    console.log('PASS customer JWT denied on all four owner routes');

    stage = 'stamp, redeem, undo, and idempotency';
    const lookup = await apiCall('/owner/lookup', { token: ownerToken, body: { code: fixture.code } });
    check(lookup.status === 200 && lookup.body.card_id === cardId && lookup.body.stamps === 0);
    const required = lookup.body.stamps_required;
    check(Number.isInteger(required) && required === 5);
    const mutate = (action, key = randomUUID()) => apiCall('/owner/' + action, {
      token: ownerToken, body: { card_id: cardId }, key,
    });
    const initialCycle = lookup.body.cycle;
    check((await mutate('redeem')).status === 409);
    const firstKey = randomUUID();
    const first = await mutate('stamp', firstKey);
    const replay = await mutate('stamp', firstKey);
    check(first.status === 200 && first.body.stamps === 1 &&
      replay.status === 200 && JSON.stringify(first.body) === JSON.stringify(replay.body));
    for (let count = 2; count <= required; count++) {
      const stamp = await mutate('stamp');
      check(stamp.status === 200 && stamp.body.stamps === count && stamp.body.gift_ready === (count === required));
    }
    check((await mutate('stamp')).status === 409);
    const redeemed = await mutate('redeem');
    check(redeemed.status === 200 && redeemed.body.stamps === 0 &&
      redeemed.body.gift_ready === false && redeemed.body.cycle === initialCycle + 1);
    check((await mutate('stamp')).body.stamps === 1);
    const undone = await mutate('undo');
    check(undone.status === 200 && undone.body.stamps === 0 && undone.body.cycle === initialCycle + 1);
    console.log('PASS threshold, extra stamp rejection, redemption, undo and idempotency');

    stage = 'owner lookup rate limit';
    const { data: wrong, error: wrongError } = await admin.rpc('generate_customer_code', { p_store_id: store.id });
    check(!wrongError && /^\d{6}$/.test(wrong ?? ''));
    let limited = false;
    for (let batch = 0; batch < 9 && !limited; batch++) {
      const results = await Promise.all(Array.from({ length: 5 }, () =>
        apiCall('/owner/lookup', { token: ownerToken, body: { code: wrong } }),
      ));
      check(results.every(result => result.status === 404 || (result.status === 429 && result.body.error === 'rate_limited')));
      limited = results.some(result => result.status === 429);
    }
    check(limited);
    console.log('PASS repeated wrong codes trigger rate limiting');
    process.exitCode = 1; // The live Google-only response checks require a Google session.
  } catch {
    console.log('FAIL ' + stage);
    process.exitCode = 1;
  } finally {
    if (customerId && admin) {
      try {
        const { error } = await admin.auth.admin.deleteUser(customerId);
        check(!error);
        const removed = await admin.auth.admin.getUserById(customerId);
        check(removed.error?.status === 404);
        if (fixtureAttempted) {
          const db = await connect();
          try {
            const { rows: [state] } = await db.query(`
              select exists(select from public.customers where user_id = $1)
                  or exists(select from public.cards where id = $2)
                  or exists(select from public.stamp_events where card_id = $2)
                  or exists(select from public.idempotency_keys where card_id = $2) as leftover
            `, [customerId, cardId ?? null]);
            check(state.leftover === false);
          } finally {
            await db.end();
          }
        }
        console.log(cardId ? 'PASS deleted temporary Auth user, card and events' : 'PASS deleted temporary Auth user; no fixture card was created');
      } catch {
        console.log('FAIL cleanup of temporary test account');
        process.exitCode = 1;
      }
    }
    if (staffId && admin) {
      try {
        const { error } = await admin.auth.admin.deleteUser(staffId);
        check(!error);
        const removed = await admin.auth.admin.getUserById(staffId);
        const membership = await admin.from('store_staff').select('user_id').eq('user_id', staffId);
        check(removed.error?.status === 404 && !membership.error && membership.data?.length === 0);
        console.log('PASS deleted temporary staff account and membership');
      } catch {
        console.log('FAIL cleanup of temporary staff account');
        process.exitCode = 1;
      }
    }
    await Promise.all([stop(apiServer), stop(webServer)]);
    console.log('PASS stopped background processes started by this script');
  }
}

try {
  if (process.argv.includes('--setup-and-test')) {
    const result = await setup();
    if (result) await run(result.credentials);
  } else if (process.argv.includes('--setup')) await setup();
  else await run();
} catch {
  console.log('FAIL automation initialization or shutdown');
  process.exitCode = 1;
}
