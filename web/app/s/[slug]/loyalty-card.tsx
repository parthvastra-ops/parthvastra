'use client';

import { createBrowserClient } from '@supabase/ssr';
import { useCallback, useEffect, useState } from 'react';
import { apiUrl, type CustomerCard, type StoreBrand, supabaseConfig } from '../../../lib/config';
import { fetchCustomerPass, joinCustomerPass } from '../../../lib/customer-api';
import { buildDirectionsUrl, buildGoogleReviewUrl, isRealAddress } from '../../../lib/store-links';

const primary = 'min-h-12 w-full rounded-xl bg-[var(--wine)] px-4 py-3 font-semibold text-white disabled:opacity-60';
const POLL_MS = 5000;

export function StorePassHeader({ branding }: { branding: StoreBrand }) {
  const directionsUrl = buildDirectionsUrl(branding);
  const addressText = isRealAddress(branding.address) ? branding.address.trim() : null;

  return (
    <header className="flex items-start justify-between gap-3 text-left">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {branding.logo_url && (
          <img
            className="size-12 shrink-0 rounded-xl object-contain"
            src={branding.logo_url}
            alt=""
          />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-2xl leading-tight text-[var(--wine)] sm:text-3xl">
            {branding.name}
          </h1>
          {addressText && (
            <p className="mt-1 break-words text-sm text-[#665447]">{addressText}</p>
          )}
        </div>
      </div>
      {directionsUrl && (
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Directions to ${branding.name}`}
          className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm font-semibold text-[var(--wine)] transition-colors hover:bg-[#f8eddd] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wine)]"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-4 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polygon points="3 11 22 2 13 21 11 13 3 11" />
          </svg>
          <span className="max-[359px]:sr-only">Directions</span>
        </a>
      )}
    </header>
  );
}

export function StoreReviewLink({ branding }: { branding: StoreBrand }) {
  const reviewUrl = buildGoogleReviewUrl(branding);
  if (!reviewUrl) return null;

  return (
    <div className="mt-5 text-center">
      <a
        href={reviewUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium text-[var(--wine)] underline decoration-[var(--line)] underline-offset-4 transition-colors hover:bg-[#fffaf3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wine)]"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-4 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
        <span>Review us on Google</span>
      </a>
      <p className="mt-0.5 text-xs text-[#665447]">Optional — share feedback anytime</p>
    </div>
  );
}

function isInAppBrowser(ua: string) {
  return /Instagram|FBAN|FBAV|WhatsApp|Line\/|Snapchat|; wv\)/i.test(ua);
}

function StampSlot({ filled, isGift }: { filled: boolean; isGift: boolean }) {
  const base = 'flex size-9 items-center justify-center rounded-full border transition-all duration-200';
  const style = filled
    ? isGift
      ? 'border-[var(--wine)] bg-[var(--wine)] text-[#fffaf3] ring-2 ring-[#e5d2bd] shadow-[0_4px_12px_-4px_rgba(112,34,56,0.55)]'
      : 'border-[var(--wine)] bg-[var(--wine)] text-[#fffaf3] shadow-[0_2px_8px_-3px_rgba(112,34,56,0.45)]'
    : isGift
      ? 'border-[var(--line)] bg-[#f8eddd] text-[var(--wine)]/70'
      : 'border-dashed border-[#ceb89e] bg-[#fffaf3] text-[#9b8473]';
  return (
    <span className={`${base} ${style}`} aria-hidden="true">
      {isGift ? (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M20 12v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8" />
          <path d="M2 7h20v5H2z" />
          <path d="M12 21V7" />
          <path d="M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7z" />
          <path d="M12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z" />
        </svg>
      ) : filled ? (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M5 13l4 4L19 7" />
        </svg>
      ) : (
        <span className="size-1.5 rounded-full bg-[#d8c3ab]" />
      )}
    </span>
  );
}

function CardSkeleton() {
  return (
    <div className="mt-7 animate-pulse" aria-label="Loading your loyalty card">
      <div className="rounded-2xl border border-[var(--line)] bg-[#f8eddd] px-4 py-6">
        <div className="mx-auto h-3.5 w-36 rounded bg-[#e5d2bd]" />
        <div className="mx-auto mt-3 h-11 w-44 rounded bg-[#e5d2bd]" />
        <div className="mx-auto mt-3 h-5 w-24 rounded bg-[#e5d2bd]" />
      </div>
      <div className="mt-6 border-t border-dashed border-[var(--line)] pt-5">
        <div className="flex justify-center gap-2.5">
          {Array.from({ length: 5 }, (_, index) => (
            <span key={index} className="size-9 rounded-full bg-[#e5d2bd]" />
          ))}
        </div>
        <div className="mx-auto mt-3 h-4 w-28 rounded bg-[#e5d2bd]" />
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
    const outcome = await fetchCustomerPass({
      endpoint: apiUrl('/customer/me?store_slug=' + encodeURIComponent(slug)),
      token: data.session.access_token,
      signal,
    });
    if (signal?.aborted) return;
    if (outcome.kind === 'login') {
      await supabase.auth.signOut({ scope: 'local' });
      if (!signal?.aborted) setPhase('login');
      return;
    }
    if (outcome.kind === 'owner_use_app') {
      await supabase.auth.signOut({ scope: 'local' });
      if (!signal?.aborted) {
        setError(outcome.message);
        setPhase('login');
      }
      return;
    }
    setCard(outcome.card);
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
        const outcome = await joinCustomerPass({
          endpoint: apiUrl('/customer/join'),
          slug,
          token: data.session.access_token,
          signal: abort.signal,
        });
        if (abort.signal.aborted) return;
        if (outcome.kind === 'login') {
          await supabase.auth.signOut({ scope: 'local' });
          if (!abort.signal.aborted) setPhase('login');
          return;
        }
        if (outcome.kind === 'owner_use_app') {
          await supabase.auth.signOut({ scope: 'local' });
          if (!abort.signal.aborted) {
            setError(outcome.message);
            setPhase('login');
          }
          return;
        }
        setCard(outcome.card);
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
        <div className="px-5 py-7 text-center sm:px-8 sm:py-8">
          <StorePassHeader branding={branding} />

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
            <div className="mt-7">
              <div className="rounded-2xl border border-[var(--line)] bg-[#f8eddd] px-3 py-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
                <p id="billing-label" className="text-xs font-semibold uppercase tracking-[0.14em] text-[#665447]">
                  Show this code at billing
                </p>
                <p aria-describedby="billing-label" className="mt-2.5 select-all whitespace-nowrap font-mono text-[clamp(2.25rem,11vw,3.75rem)] font-bold leading-none tracking-tight text-[var(--ink)] tabular-nums">
                  {card.code.slice(0, 3) + ' ' + card.code.slice(3)}
                </p>
                <button className="mt-2 min-h-11 px-3 text-sm font-semibold text-[var(--wine)] underline underline-offset-4" onClick={copyCode}>
                  {copied ? 'Copied' : 'Copy code'}
                </button>
              </div>

              <div className="mt-6 border-t border-dashed border-[var(--line)] pt-5">
                <div className="flex flex-wrap items-center justify-center gap-2.5" aria-label={`${card.stamps} of ${card.stamps_required} stamps`}>
                  {Array.from({ length: card.stamps_required }, (_, index) => {
                    const isGift = index === card.stamps_required - 1;
                    const filled = index < card.stamps || (isGift && card.gift_ready);
                    return <StampSlot key={index} filled={filled} isGift={isGift} />;
                  })}
                </div>
                <p className="mt-3 text-sm font-medium text-[#4f3e32]">
                  {card.stamps} of {card.stamps_required} stamps
                </p>
                {card.gift_ready && (
                  <p className="mx-auto mt-3 flex w-fit items-center justify-center gap-2 rounded-xl border border-[var(--wine)]/25 bg-[#f8eddd] px-3.5 py-2 text-sm font-semibold text-[var(--wine)]" role="status">
                    <span className="size-2 rounded-full bg-[var(--wine)]" aria-hidden="true" />
                    Gift ready! Show your code at billing
                  </p>
                )}
                <p className="mx-auto mt-2.5 flex w-fit items-center justify-center gap-1.5 text-xs text-[#7b6759]" role="status">
                  <span
                    className={`size-1.5 rounded-full ${offline || retrying ? 'bg-[#b7791f]' : 'bg-[var(--wine)]/55'}`}
                    aria-hidden="true"
                  />
                  {statusLabel}
                </p>
              </div>
            </div>
          )}
          {error && <p className="mt-4 text-sm text-[var(--wine)]" role="alert">{error}</p>}
        </div>
      </section>
      <StoreReviewLink branding={branding} />
    </main>
  );
}
