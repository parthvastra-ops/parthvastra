import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { apiUrl, type StoreBrand, validSlug } from '../../../lib/config';
import LoyaltyCard from './loyalty-card';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function StorePage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ auth?: string }>;
}) {
  const { slug } = await params;
  if (!validSlug(slug)) notFound();
  const response = await fetch(apiUrl('/stores/' + slug), { cache: 'no-store' });
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error('Store details could not be loaded.');
  const store: StoreBrand = await response.json();
  return <LoyaltyCard slug={slug} store={store} authFailed={(await searchParams).auth === 'failed'} />;
}
