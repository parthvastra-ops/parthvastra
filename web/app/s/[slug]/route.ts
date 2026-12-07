import { NextRequest, NextResponse } from 'next/server';
import { storeSlug } from '../../../lib/config';

export function resolveLegacySlugRedirect(
  slug: string,
  configuredSlug = storeSlug(),
): 'redirect' | 'not_found' {
  return slug === configuredSlug ? 'redirect' : 'not_found';
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  if (resolveLegacySlugRedirect(slug) === 'redirect') {
    return new NextResponse(null, {
      status: 307,
      headers: {
        Location: '/',
        'Cache-Control': 'no-store',
      },
    });
  }
  return new NextResponse('Store not found', {
    status: 404,
    headers: { 'Cache-Control': 'no-store' },
  });
}
