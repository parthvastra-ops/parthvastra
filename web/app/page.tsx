import type { Metadata } from 'next';
import { cache } from 'react';
import LoyaltyCard from '../components/loyalty-card';
import StoreErrorFallback from '../components/store-error-fallback';
import { apiUrl, type StoreBrand, storeSlug } from '../lib/config';

export const dynamic = 'force-dynamic';

const loadStore = cache(async (slug: string): Promise<StoreBrand | null> => {
  try {
    const response = await fetch(apiUrl('/stores/' + slug), {
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data || typeof data !== 'object' || typeof data.name !== 'string') return null;
    return data as StoreBrand;
  } catch {
    return null;
  }
});

export async function generateMetadata(): Promise<Metadata> {
  const slug = storeSlug();
  const store = await loadStore(slug);
  const storeName = store?.name?.trim() || 'Parth Fashion';
  return {
    title: `${storeName} — Loyalty Card`,
    description: `Open your ${storeName} loyalty pass, view your billing code, and track stamps.`,
    robots: { index: false, follow: false },
  };
}

export default async function HomePage({
  searchParams,
  fetchStore = loadStore,
}: {
  searchParams: Promise<{ auth?: string }>;
  fetchStore?: (slug: string) => Promise<StoreBrand | null>;
}) {
  const slug = storeSlug();
  const store = await fetchStore(slug);
  if (!store) {
    return <StoreErrorFallback />;
  }
  const { auth } = await searchParams;
  return <LoyaltyCard slug={slug} store={store} authFailed={auth === 'failed'} />;
}
