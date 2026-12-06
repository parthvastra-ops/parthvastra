import { randomUUID } from 'node:crypto';
import type { User } from '@supabase/supabase-js';
import cors from 'cors';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';

export const slug = z.string().max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const coordinate = (min: number, max: number) =>
  z.preprocess(
    value => (value === null || value === undefined || value === ''
      ? null
      : typeof value === 'string'
        ? Number(value)
        : value),
    z.number().finite().min(min).max(max).nullable(),
  ).optional().default(null);

const optionalText = z.preprocess(
  value => (value === undefined ? null : value),
  z.string().nullable(),
).optional().default(null);

export const storeInfo = z.object({
  name: z.string(),
  logo_url: z.httpUrl().nullable(),
  address: z.string().nullable(),
  google_review_url: z.httpUrl().nullable(),
  latitude: coordinate(-90, 90),
  longitude: coordinate(-180, 180),
  google_place_id: optionalText,
});
export const customerInfo = z.object({
  code: z.string().regex(/^\d{6}$/),
  customer_name: z.string(),
  stamps: z.number().int().nonnegative(),
  stamps_required: z.number().int().positive(),
  gift_ready: z.boolean(),
});
export type Store = z.infer<typeof storeInfo> & { id: string };
export type Customer = z.infer<typeof customerInfo>;
export type Action = 'stamp' | 'undo' | 'redeem';
export const ownerCard = z.object({
  card_id: z.uuid(),
  customer_name: z.string(),
  stamps: z.number().int().nonnegative(),
  stamps_required: z.number().int().positive(),
  gift_ready: z.boolean(),
  cycle: z.number().int().positive(),
});

export interface Backend {
  ready(): Promise<boolean>;
  getUser(token: string): Promise<User | null>;
  getStore(slug: string): Promise<Store | null>;
  isStaff(storeId: string, userId: string): Promise<boolean>;
  join(storeId: string, userId: string, name: string, email: string): Promise<Customer>;
  customer(storeId: string, userId: string): Promise<Customer | null>;
  lookup(storeId: string, code: string): Promise<unknown>;
  mutate(action: Action, storeId: string, userId: string, cardId: string, key: string): Promise<unknown>;
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const storeMissing = () => new ApiError(404, 'store_not_found', 'Store not found');
const cardMissing = () => new ApiError(404, 'card_not_found', 'Code not found');
const badAuth = () => new ApiError(401, 'unauthorized', 'Sign in to continue');
const notOwnerMessage = 'This app is for the store owner only.';
const limited = { error: 'rate_limited', message: 'Too many requests. Try again in a minute.' };

function input<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, 'invalid_request', 'Check the request fields and try again.');
  return result.data;
}

function normalizeOrigins(value: string | string[]): Set<string> {
  const raw = Array.isArray(value) ? value : value.split(',');
  return new Set(
    raw.map(item => item.trim()).filter(Boolean).map(item => new URL(item).origin),
  );
}

export function createApp(
  backend: Backend, config: {
    webOrigin: string | string[];
    ownerStoreSlug: string;
    ownerUserId?: string;
    allowUnboundOwner?: boolean;
    trustProxyHops?: number;
    requestTimeoutMs?: number;
  },
) {
  const isProd = process.env.NODE_ENV === 'production';
  const normalizedOwnerUserId = config.ownerUserId?.trim() || undefined;
  if (normalizedOwnerUserId) {
    if (!z.uuid().safeParse(normalizedOwnerUserId).success) {
      throw new Error('OWNER_USER_ID must be a valid UUID');
    }
  } else if (isProd || config.allowUnboundOwner !== true) {
    throw new Error(
      isProd
        ? 'OWNER_USER_ID must be a valid UUID when NODE_ENV=production'
        : 'OWNER_USER_ID must be set (or opt in with allowUnboundOwner outside production)',
    );
  }
  const app = express();
  const allowedOrigins = normalizeOrigins(config.webOrigin);
  app.set('trust proxy', config.trustProxyHops ?? 1);
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin) return callback(null, false);
      callback(null, allowedOrigins.has(origin) ? origin : false);
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
    maxAge: 86400,
  }));
  app.use((req, res, next) => {
    const start = Date.now();
    const headerId = req.get('x-request-id');
    const requestId = headerId && /^[A-Za-z0-9_-]{1,64}$/.test(headerId) ? headerId : randomUUID();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.set('Cache-Control', 'no-store');
    res.setTimeout(config.requestTimeoutMs ?? 15_000, () => {
      if (!res.headersSent) {
        res.status(503).json({ error: 'request_timeout', message: 'Request timed out. Try again.' });
      }
    });
    res.on('finish', () => {
      if (process.env.VITEST) return;
      const routePath = req.route?.path
        ? String(req.route.path)
        : req.path.startsWith('/stores/')
          ? '/stores/:slug'
          : req.path;
      console.log(JSON.stringify({
        request_id: requestId,
        method: req.method,
        route: routePath,
        status: res.statusCode,
        duration_ms: Date.now() - start,
      }));
    });
    next();
  });
  app.use(express.json({ limit: '8kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/health/ready', async (_req, res) => {
    try {
      const ok = await backend.ready();
      if (!ok) {
        res.status(503).json({ status: 'unavailable' });
        return;
      }
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  const authenticate: RequestHandler = async (req, res, next) => {
    const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) throw badAuth();
    const user = await backend.getUser(token);
    if (!user) throw badAuth();
    res.locals.user = user;
    next();
  };

  const requireCustomer: RequestHandler = (_req, res, next) => {
    const user: User = res.locals.user;
    if (!user.email || !user.identities?.some(identity => identity.provider === 'google')) {
      throw new ApiError(403, 'google_required', 'Continue with a Google account');
    }
    next();
  };

  const requireStaff: RequestHandler = async (_req, res, next) => {
    const user: User = res.locals.user;
    const store = await backend.getStore(config.ownerStoreSlug);
    const ownerMatches = normalizedOwnerUserId
      ? user.id === normalizedOwnerUserId
      : !isProd && config.allowUnboundOwner === true;
    if (
      !store ||
      !ownerMatches ||
      !await backend.isStaff(store.id, user.id)
    ) {
      throw new ApiError(403, 'not_staff', notOwnerMessage);
    }
    res.locals.store = store;
    next();
  };

  const forbidOwnerCustomerPass = async (storeId: string, userId: string) => {
    if (
      (normalizedOwnerUserId && userId === normalizedOwnerUserId) ||
      await backend.isStaff(storeId, userId)
    ) {
      throw new ApiError(403, 'owner_use_app', 'Use the owner app');
    }
  };

  // In-memory rate limits assume a single API instance; horizontal scaling requires a shared store or gateway limit.
  const limiter = { windowMs: 60_000, standardHeaders: 'draft-8' as const, legacyHeaders: false, message: limited };
  const joinLimit = rateLimit({ ...limiter, limit: 30 });
  const lookupIp = rateLimit({ ...limiter, limit: 40, keyGenerator: req => ipKeyGenerator(req.ip!) });
  const lookupUser = rateLimit({ ...limiter, limit: 20, keyGenerator: (_req, res) => res.locals.user.id });

  app.get('/stores/:slug', async (req, res) => {
    const value = slug.safeParse(req.params.slug);
    if (!value.success) throw storeMissing();
    const store = await backend.getStore(value.data);
    if (!store) throw storeMissing();
    res.json(storeInfo.parse(store));
  });

  const storeInput = z.object({ store_slug: slug }).strict();
  app.post('/customer/join', joinLimit, authenticate, requireCustomer, async (req, res) => {
    const { store_slug } = input(storeInput, req.body);
    const store = await backend.getStore(store_slug);
    if (!store) throw storeMissing();
    const user: User = res.locals.user;
    await forbidOwnerCustomerPass(store.id, user.id);
    const fullName = user.user_metadata.full_name ?? user.user_metadata.name;
    const email = user.email!;
    const name = typeof fullName === 'string' && fullName.trim() ? fullName.trim().slice(0, 200) : 'Customer';
    const customer = await backend.join(store.id, user.id, name, email);
    res.json({ ...customerInfo.parse(customer), store: storeInfo.parse(store) });
  });

  app.get('/customer/me', authenticate, requireCustomer, async (req, res) => {
    const { store_slug } = input(storeInput, req.query);
    const store = await backend.getStore(store_slug);
    if (!store) throw storeMissing();
    await forbidOwnerCustomerPass(store.id, res.locals.user.id);
    const customer = await backend.customer(store.id, res.locals.user.id);
    if (!customer) throw new ApiError(404, 'not_joined', 'Loyalty card not found');
    res.json({ ...customerInfo.parse(customer), store: storeInfo.parse(store) });
  });

  app.get('/owner/me', authenticate, requireStaff, (_req, res) => {
    res.json({ ok: true, user_id: res.locals.user.id, store_slug: config.ownerStoreSlug });
  });

  app.post('/owner/lookup', lookupIp, authenticate, lookupUser, requireStaff, async (req, res) => {
    const { code } = input(z.object({ code: z.string().regex(/^\d{6}$/) }).strict(), req.body);
    const card = await backend.lookup(res.locals.store.id, code);
    if (!card) throw cardMissing();
    res.json(ownerCard.parse(card));
  });

  for (const action of ['stamp', 'undo', 'redeem'] as const) {
    app.post('/owner/' + action, authenticate, requireStaff, async (req, res) => {
      const { card_id } = input(z.object({ card_id: z.uuid() }).strict(), req.body);
      const key = input(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/), req.get('Idempotency-Key'));
      const card = await backend.mutate(action, res.locals.store.id, res.locals.user.id, card_id, key);
      res.json(ownerCard.parse(card));
    });
  }

  app.use((_req, _res, next) => next(new ApiError(404, 'not_found', 'Route not found')));
  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ApiError) {
      res.status(error.status).json({ error: error.code, message: error.message });
    } else if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large' || error instanceof URIError) {
      res.status(400).json({ error: 'invalid_request', message: 'Invalid request' });
    } else {
      if (!process.env.VITEST) {
        console.error(JSON.stringify({
          level: 'error',
          request_id: res.locals.requestId,
          message: 'Unhandled request error',
        }));
      }
      res.status(500).json({ error: 'internal_error', message: 'Something went wrong. Try again.' });
    }
  };
  app.use(handleError);
  return app;
}
