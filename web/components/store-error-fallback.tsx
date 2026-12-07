'use client';

import { AlertCircle } from 'lucide-react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useContext } from 'react';
import { Brand } from './brand';
import { Alert, AlertDescription } from './ui/alert';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';

export default function StoreErrorFallback({ reset }: { reset?: () => void }) {
  const router = useContext(AppRouterContext);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-8 sm:px-6">
      <header className="mb-4 flex min-h-12 items-center">
        <Brand />
      </header>
      <Card>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold leading-tight text-[var(--ink)]">
              Couldn’t open the store
            </h1>
            <Alert variant="destructive" role="alert">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--error)]" aria-hidden="true" />
              <AlertDescription>
                We couldn’t load the store details right now. Check your connection and try again.
              </AlertDescription>
            </Alert>
          </div>
          <Button
            type="button"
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
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
