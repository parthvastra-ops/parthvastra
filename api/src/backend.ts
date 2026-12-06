import { createClient } from '@supabase/supabase-js';
import { ApiError, type Backend } from './app.js';

const domainErrors = {
  card_not_found: new ApiError(404, 'card_not_found', 'Code not found'),
  gift_already_ready: new ApiError(409, 'gift_already_ready', 'Gift is already ready'),
  gift_not_ready: new ApiError(409, 'gift_not_ready', 'Gift is not ready'),
  no_stamps: new ApiError(409, 'no_stamps', 'There are no stamps to undo'),
  idempotency_conflict: new ApiError(409, 'idempotency_conflict', 'This request key is already in use'),
  customer_other_store: new ApiError(409, 'customer_other_store', 'This account already has a card at another store'),
  codes_unavailable: new ApiError(503, 'codes_unavailable', 'A code could not be assigned. Try again.'),
};

export function raiseDatabaseError(error: { code?: string; message: string }): never {
  if (error.code === 'P0001' && Object.hasOwn(domainErrors, error.message)) {
    throw domainErrors[error.message as keyof typeof domainErrors];
  }
  throw error;
}

export function supabaseBackend(url: string, serviceKey: string): Backend {
  const db = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  return {
    async ready() {
      const { error } = await db.from('stores').select('id').limit(1);
      return !error;
    },
    async getUser(token) {
      const { data, error } = await db.auth.getUser(token);
      if (error && (error.status === undefined || error.status === 0 || error.status === 429 || error.status >= 500)) {
        throw error;
      }
      return error ? null : data.user;
    },
    async getStore(slug) {
      const { data, error } = await db.from('stores')
        .select('id,name,logo_url,address,google_review_url,latitude,longitude,google_place_id')
        .eq('slug', slug).maybeSingle();
      if (error) raiseDatabaseError(error);
      return data;
    },
    async isStaff(storeId, userId) {
      const { data, error } = await db.from('store_staff').select('user_id')
        .eq('store_id', storeId).eq('user_id', userId).maybeSingle();
      if (error) raiseDatabaseError(error);
      return data !== null;
    },
    async join(storeId, userId, name, email) {
      const { data, error } = await db.rpc('join_customer', {
        p_store_id: storeId, p_user_id: userId, p_name: name, p_email: email,
      }).select('code,customer_name:name').single();
      if (error) raiseDatabaseError(error);
      const existing = await this.customer(storeId, userId);
      if (existing) return existing;
      const store = await db.from('stores').select('stamps_required').eq('id', storeId).single();
      if (store.error) raiseDatabaseError(store.error);
      return {
        code: data.code,
        customer_name: data.customer_name,
        stamps: 0,
        stamps_required: store.data.stamps_required,
        gift_ready: false,
      };
    },
    async customer(storeId, userId) {
      const { data, error } = await db.from('customers')
        .select('code,customer_name:name,stores!inner(stamps_required),cards!inner(stamps,gift_ready)')
        .eq('store_id', storeId).eq('user_id', userId).maybeSingle();
      if (error) raiseDatabaseError(error);
      if (!data) return null;
      const { code, customer_name, stores, cards } = data as unknown as {
        code: string;
        customer_name: string;
        stores: { stamps_required: number };
        cards: { stamps: number; gift_ready: boolean };
      };
      return {
        code,
        customer_name,
        stamps: cards.stamps,
        stamps_required: stores.stamps_required,
        gift_ready: cards.gift_ready,
      };
    },
    async lookup(storeId, code) {
      const { data, error } = await db.from('customers')
        .select('customer_name:name,stores!inner(stamps_required),cards!inner(card_id:id,stamps,gift_ready,cycle)')
        .eq('store_id', storeId).eq('code', code).maybeSingle();
      if (error) raiseDatabaseError(error);
      if (!data) return null;
      // Untyped PostgREST infers embedded relations as arrays; these two FKs are to-one.
      const { cards, stores, customer_name } = data as unknown as {
        cards: Record<string, unknown>; stores: { stamps_required: number }; customer_name: string;
      };
      return { ...cards, ...stores, customer_name };
    },
    async mutate(action, storeId, userId, cardId, key) {
      const rpc = { stamp: 'add_stamp', undo: 'undo_stamp', redeem: 'redeem_gift' }[action];
      const { data, error } = await db.rpc(rpc, {
        p_store_id: storeId, p_staff_id: userId, p_card_id: cardId, p_key: key,
      });
      if (error) raiseDatabaseError(error);
      return data;
    },
  };
}
