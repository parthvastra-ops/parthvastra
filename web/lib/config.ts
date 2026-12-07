export function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Supabase public configuration is missing.');
  return { url, key };
}

export function apiUrl(path: string) {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) throw new Error('API URL is missing.');
  return base.replace(/\/$/, '') + path;
}

export const DEFAULT_STORE_SLUG = 'parth-fashion';

export const validSlug = (value: string) => value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

export function storeSlug(): string {
  const configured = process.env.NEXT_PUBLIC_STORE_SLUG?.trim();
  if (!configured) return DEFAULT_STORE_SLUG;
  if (!validSlug(configured)) {
    throw new Error('NEXT_PUBLIC_STORE_SLUG is invalid.');
  }
  return configured;
}

export interface StoreBrand {
  name: string;
  logo_url: string | null;
  address: string | null;
  google_review_url: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_place_id?: string | null;
}

export interface CustomerCard {
  code: string;
  store: StoreBrand;
  customer_name: string;
  stamps: number;
  stamps_required: number;
  gift_ready: boolean;
}
