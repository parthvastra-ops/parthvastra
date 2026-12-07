'use client';

import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useContext } from 'react';

export default function StoreErrorFallback({ reset }: { reset?: () => void }) {
  const router = useContext(AppRouterContext);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <section className="overflow-hidden rounded-3xl border border-[var(--line)] bg-[#fffaf3] shadow-[0_20px_60px_-40px_#73243a]">
        <div className="h-2 bg-[var(--wine)]" />
        <div className="px-5 py-8 text-center sm:px-8">
          <h1 className="text-3xl leading-tight text-[var(--wine)]">Couldn’t open the store</h1>
          <p className="mt-3 text-sm text-[#665447]">
            We couldn’t load the store details right now. Check your connection and try again.
          </p>
          <button
            type="button"
            className="mt-7 min-h-12 w-full rounded-xl bg-[var(--wine)] px-4 py-3 font-semibold text-white transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wine)]"
            onClick={() => {
              if (router) {
                router.refresh();
                reset?.();
              } else {
                window.location.reload();
              }
            }}
          >
            Try again
          </button>
        </div>
      </section>
    </main>
  );
}
