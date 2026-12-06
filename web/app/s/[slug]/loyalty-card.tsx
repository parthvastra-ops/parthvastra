'use client';

import { createBrowserClient } from '@supabase/ssr';
import { useCallback, useEffect, useState } from 'react';
import { apiUrl, type CustomerCard, type StoreBrand, supabaseConfig } from '../../../lib/config';

const primary = 'min-h-12 w-full rounded-xl bg-[var(--wine)] px-4 py-3 font-semibold text-white disabled:opacity-60';
const secondary = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--line)] px-4 py-2 font-semibold text-[var(--wine)]';
const POLL_MS = 5000;

function isInAppBrowser(ua: string) {
  return /Instagram|FBAN|FBAV|WhatsApp|Line\/|Snapchat|; wv\)/i.test(ua);
}

function StampSlot({ filled, isGift }: { filled: boolean; isGift: boolean }) {
  const base = 'flex size-10 items-center justify-center rounded-full border transition-colors';
  const style = filled
    ? 'border-[var(--wine)] bg-[var(--wine)] text-white'
    : 'border-[var(--line)] bg-[#fffaf3] text-[#8a7566]';
  return (
    <span className={`${base} ${style}`} aria-hidden="true">
      {isGift ? (
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M20 12v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8" />
          <path d="M2 7h20v5H2z" />
          <path d="M12 21V7" />
          <path d="M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7z" />
          <path d="M12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z" />
        </svg>
      ) : filled ? (
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M5 13l4 4L19 7" />
        </svg>
      ) : null}
    </span>
  );
}

function CardSkeleton() {
  return (
    <div className="mt-8 space-y-4 animate-pulse" aria-label="Loading your loyalty card">
      <div className="rounded-2xl border border-[var(--line)] bg-[#f8eddd] px-4 py-6">
        <div className="mx-auto h-4 w-36 rounded bg-[#e5d2bd]" />
        <div className="mx-auto mt-3 h-11 w-44 rounded bg-[#e5d2bd]" />
        <div className="mx-auto mt-3 h-5 w-24 rounded bg-[#e5d2bd]" />
      </div>
      <div className="flex justify-center gap-2">
        {Array.from({ length: 5 }, (_, index) => (
          <span key={index} className="size-10 rounded-full bg-[#e5d2bd]" />
        ))}
      </div>
    </div>
  );
}

export default function LoyaltyCard({ slug, store, authFailed }: {
  slug: string; store: StoreBrand; authFailed: boolean;
}) {
  const [supabase] = useState(() => {
    const { url, key } = supabaseConfig();
    return createBrowserClient(url, key);
  });
  const [card, setCard] = useState<CustomerCard>();
  const [phase, setPhase] = useState<'loading' | 'login' | 'card' | 'error'>('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [inApp, setInApp] = useState(false);
  const [offline, setOffline] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    setInApp(isInAppBrowser(navigator.userAgent));
    setOffline(!navigator.onLine);
    const goOnline = () => setOffline(false);
    const goOffline = () => setOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const refreshCard = useCallback(async (signal?: AbortSignal) => {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (signal?.aborted) return;
    if (sessionError || !data.session) {
      setPhase('login');
      return;
    }
    const response = await fetch(apiUrl('/customer/me?store_slug=' + encodeURIComponent(slug)), {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + data.session.access_token },
      cache: 'no-store',
      signal,
    });
    const result = await response.json();
    if (signal?.aborted) return;
    if (response.status === 401 || result.error === 'google_required') {
      await supabase.auth.signOut({ scope: 'local' });
      if (!signal?.aborted) setPhase('login');
      return;
    }
    if (!response.ok) throw new Error(result.message || 'Refresh failed');
    setCard(result as CustomerCard);
    setUpdatedAt(Date.now());
    setRetrying(false);
  }, [slug, supabase]);

  useEffect(() => {
    const abort = new AbortController();
    async function openCard() {
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (abort.signal.aborted) return;
        if (sessionError || !data.session) {
          setPhase('login');
          if (authFailed) {
            setError(isInAppBrowser(navigator.userAgent)
              ? 'Google sign-in didn’t finish. Open this page in Chrome or Safari and try again.'
              : 'Google sign-in didn’t finish. Please try again.');
          }
          return;
        }
        const response = await fetch(apiUrl('/customer/join'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
          body: JSON.stringify({ store_slug: slug }),
          cache: 'no-store',
          signal: abort.signal,
        });
        const result = await response.json();
        if (abort.signal.aborted) return;
        if (response.status === 401 || result.error === 'google_required') {
          await supabase.auth.signOut({ scope: 'local' });
          if (!abort.signal.aborted) setPhase('login');
          return;
        }
        if (!response.ok) throw new Error(result.message || 'Couldn’t open your loyalty card.');
        setCard(result as CustomerCard);
        setUpdatedAt(Date.now());
        setRetrying(false);
        setPhase('card');
      } catch (cause) {
        if (abort.signal.aborted) return;
        setError(!navigator.onLine
          ? 'You appear to be offline. Reconnect and try again.'
          : cause instanceof Error ? cause.message : 'Couldn’t open your loyalty card.');
        setPhase('error');
      }
    }
    void openCard();
    return () => abort.abort();
  }, [attempt, authFailed, slug, supabase]);

  useEffect(() => {
    if (phase !== 'card') return;
    let activeAbort: AbortController | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;

    const poll = () => {
      if (document.visibilityState !== 'visible') return;
      activeAbort?.abort();
      const abort = new AbortController();
      activeAbort = abort;
      void refreshCard(abort.signal).catch(() => {
        if (!abort.signal.aborted) setRetrying(true);
      });
    };

    const startTimer = () => {
      if (timer) clearInterval(timer);
      if (document.visibilityState === 'visible') {
        timer = setInterval(poll, POLL_MS);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        poll();
        startTimer();
      } else if (timer) {
        clearInterval(timer);
        timer = null;
        activeAbort?.abort();
      }
    };

    const onOnline = () => {
      setOffline(false);
      poll();
    };

    startTimer();
    const ageTicker = setInterval(() => setTick(value => value + 1), 5000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    return () => {
      if (timer) clearInterval(timer);
      clearInterval(ageTicker);
      activeAbort?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, [phase, refreshCard]);

  async function signIn() {
    setBusy(true);
    setError('');
    try {
      const callback = new URL('/auth/callback', window.location.origin);
      callback.searchParams.set('slug', slug);
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google', options: { redirectTo: callback.toString() },
      });
      if (oauthError) throw oauthError;
    } catch {
      setError(inApp
        ? 'Google sign-in is blocked inside this app browser. Open this link in Chrome or Safari.'
        : 'Google sign-in couldn’t start. Try again.');
      setBusy(false);
    }
  }

  async function copyCode() {
    if (!card) return;
    try {
      await navigator.clipboard.writeText(card.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Press and hold the code to copy it.');
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setError('Copy the link from the address bar and open it in Chrome or Safari.');
    }
  }

  const branding = card?.store ?? store;
  const ageSeconds = updatedAt ? Math.max(0, Math.floor((Date.now() - updatedAt) / 1000)) : 0;
  const statusLabel = offline
    ? 'Offline — showing your last saved card'
    : retrying
      ? 'Connection hiccup — retrying quietly…'
      : ageSeconds < 10
        ? 'Updated just now'
        : `Updated ${ageSeconds}s ago`;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <section className="overflow-hidden rounded-3xl border border-[var(--line)] bg-[#fffaf3] shadow-[0_20px_60px_-40px_#73243a]">
        <div className="h-2 bg-[var(--wine)]" />
        <div className="px-5 py-8 text-center sm:px-8">
          {branding.logo_url && <img className="mx-auto mb-4 size-16 rounded-xl object-contain" src={branding.logo_url} alt="" />}
          <h1 className="text-4xl leading-tight text-[var(--wine)]">{branding.name}</h1>
          {branding.address && <p className="mt-3 text-sm text-[#665447]">{branding.address}</p>}

          {offline && phase !== 'card' && (
            <p className="mt-4 rounded-xl border border-[var(--line)] bg-[#f8eddd] px-3 py-2 text-sm text-[var(--wine)]" role="status">
              You’re offline. Connect to the internet to load your card.
            </p>
          )}

          {phase === 'loading' && <CardSkeleton />}

          {phase === 'login' && (
            <div className="mt-8 space-y-3">
              {inApp && (
                <div className="rounded-xl border border-[var(--line)] bg-[#f8eddd] px-3 py-3 text-left text-sm text-[#4f3e32]">
                  <p className="font-semibold text-[var(--wine)]">Open in Chrome or Safari</p>
                  <p className="mt-1">Google sign-in is often blocked inside Instagram or WhatsApp browsers. Tap the menu (⋯ or ⋮) and choose <strong>Open in browser</strong>.</p>
                  <button type="button" className="mt-2 font-semibold text-[var(--wine)] underline underline-offset-4" onClick={copyLink}>
                    {copiedLink ? 'Link copied' : 'Copy page link'}
                  </button>
                </div>
              )}
              <button className={primary} onClick={signIn} disabled={busy || offline}>
                {busy ? 'Opening Google…' : 'Continue with Google'}
              </button>
              <p className="text-sm text-[#665447]">Your name and email are used only for your loyalty card</p>
            </div>
          )}

          {phase === 'error' && (
            <button className={primary + ' mt-8'} onClick={() => {
              setError('');
              setPhase('loading');
              retry(value => value + 1);
            }}>Try again</button>
          )}

          {phase === 'card' && card && (
            <div className="mt-8">
              <div className="rounded-2xl border border-[var(--line)] bg-[#f8eddd] px-2 py-5">
                <p id="billing-label" className="text-sm font-semibold">Show this code at billing</p>
                <p aria-describedby="billing-label" className="mt-2 select-all whitespace-nowrap font-mono text-[clamp(2rem,10vw,3.5rem)] font-bold leading-tight tabular-nums">
                  {card.code.slice(0, 3) + ' ' + card.code.slice(3)}
                </p>
                <button className="mt-2 min-h-11 px-3 font-semibold text-[var(--wine)] underline underline-offset-4" onClick={copyCode}>
                  {copied ? 'Copied' : 'Copy code'}
                </button>
              </div>

              <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[#fffaf3] px-4 py-4">
                <div className="flex flex-wrap items-center justify-center gap-2" aria-label={`${card.stamps} of ${card.stamps_required} stamps`}>
                  {Array.from({ length: card.stamps_required }, (_, index) => {
                    const isGift = index === card.stamps_required - 1;
                    const filled = index < card.stamps || (isGift && card.gift_ready);
                    return <StampSlot key={index} filled={filled} isGift={isGift} />;
                  })}
                </div>
                <p className="mt-3 text-sm font-semibold text-[#4f3e32]">
                  {card.stamps} of {card.stamps_required} stamps
                </p>
                {card.gift_ready && (
                  <p className="mt-2 rounded-xl bg-[var(--wine)] px-3 py-2 text-sm font-semibold text-white" role="status">
                    Gift ready! Show your code at billing
                  </p>
                )}
                <p className="mt-2 text-xs text-[#7b6759]" role="status">{statusLabel}</p>
              </div>

              {branding.google_review_url && (
                <a
                  href={branding.google_review_url}
                  className={secondary + ' mt-5'}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Review on Google
                </a>
              )}
            </div>
          )}
          {error && <p className="mt-4 text-sm text-[var(--wine)]" role="alert">{error}</p>}
        </div>
      </section>
    </main>
  );
}
