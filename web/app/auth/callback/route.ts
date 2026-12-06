import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseConfig, validSlug } from '../../../lib/config';

function redirect(path: string) {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: path, 'Cache-Control': 'no-store' },
  });
}

export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get('slug') ?? '';
  if (!validSlug(slug)) return redirect('/');

  const destination = '/s/' + slug;
  if (request.nextUrl.searchParams.get('error')) {
    return redirect(destination + '?auth=failed');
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
  return redirect(destination + '?auth=failed');
}
