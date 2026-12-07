'use client';

import { createBrowserClient } from '@supabase/ssr';
import { AlertCircle, Check, CheckCircle2, Copy, Gift, Navigation, Star } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiUrl, type CustomerCard, type StoreBrand, supabaseConfig } from '../lib/config';
import { fetchCustomerPass, joinCustomerPass } from '../lib/customer-api';
import { buildDirectionsUrl, buildGoogleReviewUrl, isRealAddress } from '../lib/store-links';
import { BRAND_NAME, Brand } from './brand';
import { GoogleMark } from './google-mark';
import { Alert, AlertDescription, AlertTitle } from './ui/alert';
import { Button, buttonVariants } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Progress } from './ui/progress';
import { Skeleton } from './ui/skeleton';

const POLL_MS = 5000;

export function StorePassHeader({ branding }: { branding: StoreBrand }) {
  const directionsUrl = buildDirectionsUrl(branding);

  return (
    <header className="mb-4 flex min-h-12 items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <Brand className="max-w-full break-words" />
      </div>
      {directionsUrl && (
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Directions to ${BRAND_NAME}`}
          className={buttonVariants({
            variant: 'outline',
            size: 'icon',
            className: 'shrink-0 px-3',
          })}
        >
          <Navigation className="size-4 shrink-0 text-[var(--wine)]" aria-hidden="true" />
          <span className="max-[359px]:sr-only text-[var(--ink)]">Directions</span>
        </a>
      )}
    </header>
  );
}

export function StoreReviewLink({ branding }: { branding: StoreBrand }) {
  const reviewUrl = buildGoogleReviewUrl(branding);
  if (!reviewUrl) return null;

  return (
    <div className="mt-4 text-center">
      <a
        href={reviewUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[12px] px-4 py-2 text-sm font-medium text-[var(--wine)] underline decoration-[var(--line)] underline-offset-4 transition-colors hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wine)] motion-reduce:transition-none"
      >
        <Star className="size-4 shrink-0" aria-hidden="true" />
        <span>Review us on Google</span>
      </a>
      <p className="mt-1 text-xs text-[var(--muted)]">Optional — share feedback anytime</p>
    </div>
  );
}

function StoreSecondaryInfo({ branding }: { branding: StoreBrand }) {
  const addressText = isRealAddress(branding.address) ? branding.address.trim() : null;
  if (!addressText) return null;

  return (
    <p className="mt-4 break-words text-center text-sm text-[var(--muted)]">
      {addressText}
    </p>
  );
}

function isInAppBrowser(ua: string) {
  return /Instagram|FBAN|FBAV|WhatsApp|Line\/|Snapchat|; wv\)/i.test(ua);
}

function StampSlot({
  filled,
  isGift,
  rewardReady,
}: {
  filled: boolean;
  isGift: boolean;
  rewardReady: boolean;
}) {
  const activeColor = rewardReady
    ? 'border-[var(--success)] bg-[var(--success)] text-white'
    : 'border-[var(--wine)] bg-[var(--wine)] text-white';

  const style = filled
    ? activeColor
    : isGift
      ? 'border-[var(--line)] bg-[var(--paper)] text-[var(--wine)]'
      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]';

  return (
    <span
      className={`flex size-10 items-center justify-center rounded-full border ${style}`}
      aria-hidden="true"
    >
      {isGift ? (
        <Gift className="size-4" />
      ) : filled ? (
        <Check className="size-4 stroke-[2.5]" />
      ) : (
        <span className="size-1.5 rounded-full bg-[var(--line)]" />
      )}
    </span>
  );
}

function CardSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading your loyalty card">
      <div className="space-y-3 py-2 text-center">
        <Skeleton className="mx-auto h-3.5 w-40" />
        <Skeleton className="mx-auto h-12 w-48" />
        <Skeleton className="mx-auto h-8 w-24" />
      </div>
      <div className="space-y-4 border-t border-[var(--line)] pt-6">
        <div className="flex justify-between">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-12" />
        </div>
        <Skeleton className="h-2 w-full" />
        <div className="flex justify-center gap-2">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="size-10 rounded-full" />
          ))}
        </div>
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
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-8 sm:px-6">
      <StorePassHeader branding={branding} />

      <Card>
        <CardContent className="space-y-6">
          {offline && phase !== 'card' && (
            <Alert>
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--wine)]" aria-hidden="true" />
              <AlertDescription>
                You’re offline. Connect to the internet to load your card.
              </AlertDescription>
            </Alert>
          )}

          {phase === 'loading' && <CardSkeleton />}

          {phase === 'login' && (
            <div className="space-y-6">
              {inApp && (
                <Alert>
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--wine)]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <AlertTitle className="text-[var(--wine)]">Open in Chrome or Safari</AlertTitle>
                    <AlertDescription className="text-[var(--muted)]">
                      Google sign-in is often blocked inside Instagram or WhatsApp browsers. Tap the menu (⋯ or ⋮) and choose <strong>Open in browser</strong>.
                    </AlertDescription>
                    <button
                      type="button"
                      className="mt-2 inline-flex min-h-11 items-center font-semibold text-[var(--wine)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wine)]"
                      onClick={copyLink}
                    >
                      {copiedLink ? 'Link copied' : 'Copy page link'}
                    </button>
                  </div>
                </Alert>
              )}

              <div className="space-y-2">
                <h1 className="text-2xl font-bold leading-tight text-[var(--ink)]">
                  Your loyalty card
                </h1>
                <p className="text-sm text-[var(--muted)]">
                  Sign in with Google to get your 6-digit checkout code and track stamps. Your name and email are used only for your loyalty card.
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={signIn}
                disabled={busy || offline}
              >
                <GoogleMark />
                <span>{busy ? 'Opening Google…' : 'Continue with Google'}</span>
              </Button>
            </div>
          )}

          {phase === 'error' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <h1 className="text-2xl font-bold leading-tight text-[var(--ink)]">
                  Couldn’t open your card
                </h1>
                <p className="text-sm text-[var(--muted)]">
                  Something interrupted the connection to the store.
                </p>
              </div>
              <Button
                type="button"
                onClick={() => {
                  setError('');
                  setPhase('loading');
                  retry(value => value + 1);
                }}
              >
                Try again
              </Button>
            </div>
          )}

          {phase === 'card' && card && (
            <div>
              <div className="py-2 text-center">
                <p id="billing-label" className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
                  Show this code at checkout
                </p>
                <p
                  aria-describedby="billing-label"
                  className="mt-3 select-all whitespace-nowrap font-mono text-[clamp(2.25rem,11vw,3.5rem)] font-bold leading-none tracking-tight text-[var(--ink)] tabular-nums"
                >
                  {card.code.slice(0, 3) + ' ' + card.code.slice(3)}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="auto"
                  className="mt-3"
                  onClick={copyCode}
                >
                  <Copy className="size-4 shrink-0" aria-hidden="true" />
                  <span>{copied ? 'Copied' : 'Copy code'}</span>
                </Button>
              </div>

              <div className="mt-6 border-t border-[var(--line)] pt-6">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-[var(--ink)]">
                    {card.stamps} of {card.stamps_required} stamps
                  </span>
                  <span className="text-xs text-[var(--muted)]">
                    {card.gift_ready
                      ? 'Ready to redeem'
                      : `${Math.max(0, card.stamps_required - card.stamps)} left`}
                  </span>
                </div>

                <Progress
                  value={card.stamps}
                  max={card.stamps_required}
                  ready={card.gift_ready}
                  label={`${card.stamps} of ${card.stamps_required} stamps`}
                  className="mt-3"
                />

                <div
                  className="mt-4 flex flex-wrap items-center justify-center gap-2"
                  aria-label={`${card.stamps} of ${card.stamps_required} stamps`}
                >
                  {Array.from({ length: card.stamps_required }, (_, index) => {
                    const isGift = index === card.stamps_required - 1;
                    const filled = index < card.stamps || (isGift && card.gift_ready);
                    return (
                      <StampSlot
                        key={index}
                        filled={filled}
                        isGift={isGift}
                        rewardReady={card.gift_ready}
                      />
                    );
                  })}
                </div>

                {card.gift_ready && (
                  <Alert variant="success" className="mt-4 items-center">
                    <CheckCircle2 className="size-4 shrink-0 text-[var(--success)]" aria-hidden="true" />
                    <AlertTitle>Reward ready — show this code at checkout</AlertTitle>
                  </Alert>
                )}

                <p className="mt-4 text-center text-xs text-[var(--muted)]" role="status">
                  {statusLabel}
                </p>
              </div>
            </div>
          )}

          {error && (
            <Alert variant="destructive" role="alert">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--error)]" aria-hidden="true" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <StoreSecondaryInfo branding={branding} />
      <StoreReviewLink branding={branding} />
    </main>
  );
}
