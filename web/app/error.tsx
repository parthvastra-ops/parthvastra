'use client';

import StoreErrorFallback from '../components/store-error-fallback';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <StoreErrorFallback reset={reset} />;
}
