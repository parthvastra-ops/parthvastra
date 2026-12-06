import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import type { User } from '@supabase/supabase-js';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type Backend, type Store } from '../src/app.js';
import { raiseDatabaseError } from '../src/backend.js';
import { parseApiEnv } from '../src/config.js';

const db = new PGlite();
const staff = randomUUID();
const google = randomUUID();
const strangers = randomUUID();
const phoneStrangers = randomUUID();
const secondaryGoogle = randomUUID();
const auth = {
  owner: { id: staff, email: 'parthvastra@gmail.com', app_metadata: { provider: 'email' }, identities: [{ provider: 'email' }] },
  googleOwner: { id: staff, email: 'parthvastra@gmail.com', user_metadata: { name: 'Parth Owner' }, app_metadata: { provider: 'google' }, identities: [{ provider: 'google' }] },
  phoneOwner: { id: staff, phone: '+919876543210', app_metadata: { provider: 'phone' }, identities: [{ provider: 'phone' }] },
  google: { id: google, email: 'customer@example.com', user_metadata: { name: 'Anita' }, identities: [{ provider: 'google' }] },
  outsider: { id: strangers, email: 'stranger@example.com', app_metadata: { provider: 'email' }, identities: [{ provider: 'email' }] },
  emailSpoofer: {
    id: strangers,
    email: 'parthvastra@gmail.com',
    user_metadata: { email: 'parthvastra@gmail.com', role: 'owner' },
    app_metadata: { provider: 'google', role: 'owner' },
    identities: [{ provider: 'google' }],
  },
  phoneOutsider: { id: phoneStrangers, phone: '+919999999999', app_metadata: { provider: 'phone' }, identities: [{ provider: 'phone' }] },
} as unknown as Record<string, User>;

async function row<T>(sql: string, values: unknown[]) {
  return (await db.query<T>(sql, values)).rows[0] ?? null;
}

const backend: Backend = {
  ready: async () => Boolean(await row('select 1 as ok', [])),
  async getUser(token) { return auth[token] ?? null; },
  getStore: slug => row<Store>('select * from stores where slug = $1', [slug]),
  async isStaff(storeId, userId) {
    return Boolean(await row('select 1 from store_staff where store_id = $1 and user_id = $2', [storeId, userId]));
  },
  async join(storeId, userId, name, email) {
    await db.query('select join_customer($1,$2,$3,$4)', [storeId, userId, name, email]);
    return (await this.customer(storeId, userId))!;
  },
  customer: (storeId, userId) => row(
    'select u.code, u.name as customer_name, c.stamps, s.stamps_required, c.gift_ready, 99 as cycle, c.id as card_id ' +
    'from customers u join cards c on c.customer_id = u.id join stores s on s.id = u.store_id ' +
    'where u.store_id = $1 and u.user_id = $2',
    [storeId, userId],
  ),
  lookup: (storeId, code) => row(
    'select c.id as card_id, u.name as customer_name, c.stamps, c.gift_ready, c.cycle, s.stamps_required ' +
    'from cards c join customers u on u.id = c.customer_id join stores s on s.id = u.store_id ' +
    'where s.id = $1 and u.code = $2', [storeId, code],
  ),
  async mutate(action, storeId, userId, cardId, key) {
    const functions = { stamp: 'add_stamp', undo: 'undo_stamp', redeem: 'redeem_gift' };
    try {
      const result = await row<{ card: unknown }>(
        'select ' + functions[action] + '($1,$2,$3,$4) as card', [cardId, userId, storeId, key],
      );
      return result?.card;
    } catch (error) {
      raiseDatabaseError(error as { code: string; message: string });
    }
  },
};

const api = request(createApp(backend, {
  webOrigin: 'https://loyalty.example.com', ownerStoreSlug: 'parth-fashion', ownerUserId: staff,
}));
let cardId: string;
let otherCardId: string;
const join = () => api.post('/customer/join').auth('google', { type: 'bearer' }).send({ store_slug: 'parth-fashion' });
const action = (name: string, key = randomUUID(), id = cardId) =>
  api.post('/owner/' + name).auth('owner', { type: 'bearer' })
    .set('Idempotency-Key', key).send({ card_id: id });

beforeAll(async () => {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;' +
    'create schema auth; create table auth.users (id uuid primary key);');
  await db.exec(await readFile(new URL('../../supabase/migrations/20261206000100_loyalty.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../../supabase/migrations/20261206000300_store_location.sql', import.meta.url), 'utf8'));
  for (const id of [staff, google, strangers, phoneStrangers, secondaryGoogle]) {
    await db.query('insert into auth.users values ($1)', [id]);
  }
  await db.exec(
    "insert into stores (slug, name, address, stamps_required, latitude, longitude, google_place_id) values " +
    "('parth-fashion', 'Parth Fashion', '12 MG Road, Pune', 2, 18.5204, 73.8567, 'ChIJTestPlace123'), " +
    "('elsewhere', 'Other store', null, 5, null, null, null)",
  );
  await db.query("insert into store_staff select $1, id from stores where slug = 'parth-fashion'", [staff]);
  const joined = await join().expect(200);
  const lookup = await api.post('/owner/lookup').auth('owner', { type: 'bearer' }).send({ code: joined.body.code }).expect(200);
  cardId = lookup.body.card_id;
  const elsewhere = await backend.getStore('elsewhere');
  const other = await backend.join(elsewhere!.id, secondaryGoogle, 'Other customer', 'other@example.com');
  otherCardId = (await backend.lookup(elsewhere!.id, other.code) as { card_id: string }).card_id;
}, 60_000);

afterAll(() => db.close());

describe('HTTP and SQL loyalty contract', () => {
  it('joins idempotently and projects both customer endpoints with read-only progress and no cycle or card_id', async () => {
    const first = await join().expect(200);
    const again = await join().expect(200);
    const me = await api.get('/customer/me?store_slug=parth-fashion').auth('google', { type: 'bearer' }).expect(200);
    expect(first.body).toEqual({
      code: expect.stringMatching(/^\d{6}$/),
      customer_name: 'Anita',
      stamps: 0,
      stamps_required: 2,
      gift_ready: false,
      store: {
        name: 'Parth Fashion',
        logo_url: null,
        address: '12 MG Road, Pune',
        google_review_url: null,
        latitude: 18.5204,
        longitude: 73.8567,
        google_place_id: 'ChIJTestPlace123',
      },
    });
    expect(Object.keys(first.body.store).sort()).toEqual([
      'address',
      'google_place_id',
      'google_review_url',
      'latitude',
      'logo_url',
      'longitude',
      'name',
    ]);
    expect(again.body).toEqual(first.body);
    expect(me.body).toEqual(first.body);

    const storeRes = await api.get('/stores/elsewhere').expect(200);
    expect(storeRes.body).toEqual({
      name: 'Other store',
      logo_url: null,
      address: null,
      google_review_url: null,
      latitude: null,
      longitude: null,
      google_place_id: null,
    });

    await expect(db.query("update stores set latitude = 91 where slug = 'parth-fashion'")).rejects.toThrow();
    await expect(db.query("update stores set latitude = -91 where slug = 'parth-fashion'")).rejects.toThrow();
    await expect(db.query("update stores set longitude = 181 where slug = 'parth-fashion'")).rejects.toThrow();
    await expect(db.query("update stores set longitude = -181 where slug = 'parth-fashion'")).rejects.toThrow();
  });

  it('authorizes both password and Google sessions for the owner UID, denies non-owners, and blocks customer passes for the owner', async () => {
    const joined = await join().expect(200);
    for (const ownerSession of ['owner', 'googleOwner', 'phoneOwner']) {
      const me = await api.get('/owner/me').auth(ownerSession, { type: 'bearer' }).expect(200);
      expect(me.body).toEqual({ ok: true, user_id: staff, store_slug: 'parth-fashion' });
      const lookup = await api.post('/owner/lookup')
        .auth(ownerSession, { type: 'bearer' })
        .send({ code: joined.body.code })
        .expect(200);
      expect(lookup.body.card_id).toBe(cardId);
    }

    for (const nonStaff of ['outsider', 'phoneOutsider', 'google']) {
      const meDenied = await api.get('/owner/me').auth(nonStaff, { type: 'bearer' }).expect(403);
      expect(meDenied.body).toEqual({
        error: 'not_staff',
        message: 'This app is for the store owner only.',
      });
      const lookupDenied = await api.post('/owner/lookup')
        .auth(nonStaff, { type: 'bearer' })
        .send({ code: joined.body.code })
        .expect(403);
      expect(lookupDenied.body).toEqual({
        error: 'not_staff',
        message: 'This app is for the store owner only.',
      });
      const stampDenied = await api.post('/owner/stamp')
        .auth(nonStaff, { type: 'bearer' })
        .set('Idempotency-Key', randomUUID())
        .send({ card_id: cardId })
        .expect(403);
      expect(stampDenied.body.error).toBe('not_staff');
    }

    // Even if another user were somehow added to store_staff, ownerUserId still blocks them on all owner routes.
    const lockedOnlyApi = request(createApp({
      ...backend,
      isStaff: async () => true,
    }, { webOrigin: 'https://loyalty.example.com', ownerStoreSlug: 'parth-fashion', ownerUserId: staff }));
    await lockedOnlyApi.get('/owner/me').auth('outsider', { type: 'bearer' }).expect(403);
    await lockedOnlyApi.post('/owner/lookup').auth('outsider', { type: 'bearer' })
      .send({ code: joined.body.code }).expect(403);
    await lockedOnlyApi.post('/owner/stamp').auth('outsider', { type: 'bearer' })
      .set('Idempotency-Key', randomUUID()).send({ card_id: cardId }).expect(403);
    await lockedOnlyApi.post('/owner/undo').auth('outsider', { type: 'bearer' })
      .set('Idempotency-Key', randomUUID()).send({ card_id: cardId }).expect(403);
    await lockedOnlyApi.post('/owner/redeem').auth('outsider', { type: 'bearer' })
      .set('Idempotency-Key', randomUUID()).send({ card_id: cardId }).expect(403);

    // Even if user.id matches OWNER_USER_ID, removing them from store_staff still denies all owner routes.
    const noStaffRowApi = request(createApp({
      ...backend,
      isStaff: async () => false,
    }, { webOrigin: 'https://loyalty.example.com', ownerStoreSlug: 'parth-fashion', ownerUserId: staff }));
    await noStaffRowApi.get('/owner/me').auth('owner', { type: 'bearer' }).expect(403);
    await noStaffRowApi.post('/owner/lookup').auth('owner', { type: 'bearer' })
      .send({ code: joined.body.code }).expect(403);
    await noStaffRowApi.post('/owner/stamp').auth('owner', { type: 'bearer' })
      .set('Idempotency-Key', randomUUID()).send({ card_id: cardId }).expect(403);
    await noStaffRowApi.post('/owner/undo').auth('owner', { type: 'bearer' })
      .set('Idempotency-Key', randomUUID()).send({ card_id: cardId }).expect(403);
    await noStaffRowApi.post('/owner/redeem').auth('owner', { type: 'bearer' })
      .set('Idempotency-Key', randomUUID()).send({ card_id: cardId }).expect(403);

    // Email or user_metadata spoofing NEVER grants owner access (auth user.id only).
    await api.get('/owner/me').auth('emailSpoofer', { type: 'bearer' }).expect(403);
    await api.post('/owner/lookup').auth('emailSpoofer', { type: 'bearer' })
      .send({ code: joined.body.code }).expect(403);
    await api.post('/owner/stamp').auth('emailSpoofer', { type: 'bearer' })
      .set('Idempotency-Key', randomUUID()).send({ card_id: cardId }).expect(403);
    await api.post('/owner/undo').auth('emailSpoofer', { type: 'bearer' })
      .set('Idempotency-Key', randomUUID()).send({ card_id: cardId }).expect(403);
    await api.post('/owner/redeem').auth('emailSpoofer', { type: 'bearer' })
      .set('Idempotency-Key', randomUUID()).send({ card_id: cardId }).expect(403);

    // Normal Google user sharing an unrelated check never gets blocked; spoofed email non-owner gets normal pass.
    await api.post('/customer/join').auth('emailSpoofer', { type: 'bearer' })
      .send({ store_slug: 'parth-fashion' }).expect(200);

    // Owner account signing in on customer website must not create a customer pass.
    const ownerJoinCustomer = await api.post('/customer/join')
      .auth('googleOwner', { type: 'bearer' })
      .send({ store_slug: 'parth-fashion' })
      .expect(403);
    expect(ownerJoinCustomer.body).toEqual({
      error: 'owner_use_app',
      message: 'Use the owner app',
    });
    const ownerMeCustomer = await api.get('/customer/me?store_slug=parth-fashion')
      .auth('googleOwner', { type: 'bearer' })
      .expect(403);
    expect(ownerMeCustomer.body).toEqual({
      error: 'owner_use_app',
      message: 'Use the owner app',
    });
    const ownerCustomerRow = await row('select id from customers where user_id = $1', [staff]);
    expect(ownerCustomerRow).toBeNull();

    await api.post('/customer/join').auth('phoneOwner', { type: 'bearer' })
      .send({ store_slug: 'parth-fashion' }).expect(403);
    await api.get('/customer/me?store_slug=parth-fashion').auth('phoneOwner', { type: 'bearer' })
      .expect(403);
    await action('stamp', randomUUID(), otherCardId).expect(404);
  });

  it('rejects redemption until ready, replays successful writes, blocks stamping at the threshold, and starts a new cycle', async () => {
    await action('redeem').expect(409);
    const key = randomUUID();
    const [stamp, retry] = await Promise.all([action('stamp', key).expect(200), action('stamp', key).expect(200)]);
    expect(stamp.body).toMatchObject({ stamps: 1, gift_ready: false, cycle: 1 });
    expect(retry.body).toEqual(stamp.body);
    await action('undo', key).expect(409);
    const ready = await action('stamp').expect(200);
    expect(ready.body).toMatchObject({ stamps: 2, gift_ready: true, cycle: 1 });
    const meReady = await api.get('/customer/me?store_slug=parth-fashion').auth('google', { type: 'bearer' }).expect(200);
    expect(meReady.body).toMatchObject({ stamps: 2, stamps_required: 2, gift_ready: true });
    expect(meReady.body).not.toHaveProperty('card_id');
    expect(meReady.body).not.toHaveProperty('cycle');
    await action('stamp').expect(409);
    const reopened = await action('undo').expect(200);
    expect(reopened.body).toMatchObject({ stamps: 1, gift_ready: false });
    await action('stamp').expect(200);
    const redeemed = await action('redeem').expect(200);
    expect(redeemed.body).toMatchObject({ stamps: 0, gift_ready: false, cycle: 2 });
    const meRedeemed = await api.get('/customer/me?store_slug=parth-fashion').auth('google', { type: 'bearer' }).expect(200);
    expect(meRedeemed.body).toMatchObject({ stamps: 0, stamps_required: 2, gift_ready: false });
    await action('undo').expect(409);
    expect((await action('stamp', key).expect(200)).body).toEqual(stamp.body);
    const events = await db.query('select type, cycle from stamp_events where card_id = $1 order by id', [cardId]);
    expect(events.rows).toEqual(['stamp', 'stamp', 'undo', 'stamp', 'redeem'].map(type => ({ type, cycle: 1 })));
  });

  it('denies client database reads and RPC execution', async () => {
    for (const role of ['anon', 'authenticated']) {
      const permissions = await row(
        "select has_table_privilege($1, 'public.cards', 'select') as can_read, " +
        "has_function_privilege($1, 'public.add_stamp(uuid,uuid,uuid,text)', 'execute') as can_stamp",
        [role],
      );
      expect(permissions).toEqual({ can_read: false, can_stamp: false });
    }
  });

  it('fails closed on boot unless OWNER_USER_ID is a valid UUID (or explicit dev opt-in outside production)', () => {
    const baseEnv = {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_key_value',
      WEB_ORIGIN: 'https://loyalty.example.com',
      OWNER_STORE_SLUG: 'parth-fashion',
      PORT: '4000',
      TRUST_PROXY_HOPS: '1',
    };

    const prodMissing = parseApiEnv({ ...baseEnv, NODE_ENV: 'production' });
    expect(prodMissing.ok).toBe(false);
    if (!prodMissing.ok) {
      expect(prodMissing.fields).toContain('OWNER_USER_ID');
      expect(prodMissing.message).toContain('OWNER_USER_ID');
    }

    const prodBypassAttempt = parseApiEnv({ ...baseEnv, NODE_ENV: 'production', ALLOW_UNBOUND_OWNER: 'true' });
    expect(prodBypassAttempt.ok).toBe(false);
    if (!prodBypassAttempt.ok) expect(prodBypassAttempt.fields).toContain('OWNER_USER_ID');

    const invalidSecretSentinel = 'not-a-valid-owner-uuid-value';
    const invalidUuid = parseApiEnv({ ...baseEnv, NODE_ENV: 'production', OWNER_USER_ID: invalidSecretSentinel });
    expect(invalidUuid.ok).toBe(false);
    if (!invalidUuid.ok) {
      expect(invalidUuid.fields).toContain('OWNER_USER_ID');
      expect(invalidUuid.message).not.toContain(invalidSecretSentinel);
    }

    const devMissing = parseApiEnv({ ...baseEnv, NODE_ENV: 'development' });
    expect(devMissing.ok).toBe(false);

    const devOptIn = parseApiEnv({ ...baseEnv, NODE_ENV: 'development', ALLOW_UNBOUND_OWNER: 'true' });
    expect(devOptIn.ok).toBe(true);

    const prodValid = parseApiEnv({ ...baseEnv, NODE_ENV: 'production', OWNER_USER_ID: staff });
    expect(prodValid.ok).toBe(true);

    expect(() => createApp(backend, {
      webOrigin: 'https://loyalty.example.com',
      ownerStoreSlug: 'parth-fashion',
    })).toThrow(/OWNER_USER_ID/);

    const previousEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(() => createApp(backend, {
        webOrigin: 'https://loyalty.example.com',
        ownerStoreSlug: 'parth-fashion',
        allowUnboundOwner: true,
      })).toThrow(/OWNER_USER_ID/);
    } finally {
      process.env.NODE_ENV = previousEnv;
    }
  });

  it('exposes health checks, strict multi-origin CORS, and proxy-aware IP rate limiting', async () => {
    const prodApp = request(createApp(backend, {
      webOrigin: 'https://loyalty.example.com, https://shop.example.com',
      ownerStoreSlug: 'parth-fashion',
      ownerUserId: staff,
      trustProxyHops: 1,
    }));

    const health = await prodApp.get('/health').expect(200);
    expect(health.body).toEqual({ status: 'ok' });
    const ready = await prodApp.get('/health/ready').expect(200);
    expect(ready.body).toEqual({ status: 'ready' });

    const downApp = request(createApp({ ...backend, ready: async () => false }, {
      webOrigin: 'https://loyalty.example.com',
      ownerStoreSlug: 'parth-fashion',
      ownerUserId: staff,
    }));
    await downApp.get('/health/ready').expect(503);

    const allowedPreflight = await prodApp.options('/owner/stamp')
      .set('Origin', 'https://shop.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Authorization, Idempotency-Key')
      .expect(204);
    expect(allowedPreflight.headers['access-control-allow-origin']).toBe('https://shop.example.com');
    expect(allowedPreflight.headers['access-control-allow-headers']).toContain('Authorization');
    expect(allowedPreflight.headers['access-control-allow-headers']).toContain('Idempotency-Key');

    const deniedPreflight = await prodApp.options('/customer/join')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');
    expect(deniedPreflight.headers['access-control-allow-origin']).toBeUndefined();

    for (let i = 0; i < 40; i++) {
      await prodApp.post('/owner/lookup')
        .set('X-Forwarded-For', '203.0.113.10')
        .send({ code: '000000' })
        .expect(401);
    }
    await prodApp.post('/owner/lookup')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ code: '000000' })
      .expect(429);
    await prodApp.post('/owner/lookup')
      .set('X-Forwarded-For', '203.0.113.11')
      .send({ code: '000000' })
      .expect(401);
  });
});
