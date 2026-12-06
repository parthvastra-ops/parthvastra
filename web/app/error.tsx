'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-md px-6 py-24">
      <h1 className="text-4xl text-[var(--wine)]">Something went wrong</h1>
      <p className="mt-4">Please check your connection and try again.</p>
      <button
        className="mt-6 rounded-xl bg-[var(--wine)] px-6 py-3 font-semibold text-white"
        onClick={() => reset()}
      >
        Try again
      </button>
    </main>
  );
}
