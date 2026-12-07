import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseConfig } from '../../../lib/config';
import { sanitizeReturnPath } from '../../../lib/return-path';

function redirect(path: string) {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: path, 'Cache-Control': 'no-store' },
  });
}

function appendAuthFailed(path: string): string {
  const url = new URL(path, 'https://loyalty.invalid');
  url.searchParams.set('auth', 'failed');
  return `${url.pathname}${url.search}${url.hash}`;
}

export async function GET(request: NextRequest) {
  const rawNext =
    request.nextUrl.searchParams.get('next') ??
    request.nextUrl.searchParams.get('returnTo');
  const destination = sanitizeReturnPath(rawNext);

  if (request.nextUrl.searchParams.get('error')) {
    return redirect(appendAuthFailed(destination));
  }

  const code = request.nextUrl.searchParams.get('code');
  if (code) {
    const { url, key } = supabaseConfig();
    const jar = await cookies();
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: entries => entries.forEach(({ name, value, options }) => jar.set(name, value, options)),
      },
    });
    const flowId = request.nextUrl.searchParams.get('sb_flow_id') ?? undefined;
    const { error } = await supabase.auth.exchangeCodeForSession(code, { flowId });
    if (!error) return redirect(destination);
  }

  return redirect(appendAuthFailed(destination));
}
