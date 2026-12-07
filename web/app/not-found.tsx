import { Brand } from '../components/brand';
import { Card, CardContent } from '../components/ui/card';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-8 sm:px-6">
      <header className="mb-4 flex min-h-12 items-center">
        <Brand />
      </header>
      <Card>
        <CardContent className="space-y-2">
          <h1 className="text-2xl font-bold leading-tight text-[var(--ink)]">Store not found</h1>
          <p className="text-sm text-[var(--muted)]">
            Check the link or scan the QR at the store again.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
