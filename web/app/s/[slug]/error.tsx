'use client';

import { useRouter } from 'next/navigation';

export default function ErrorScreen({ reset }: { reset: () => void }) {
  const router = useRouter();
  return <main className="mx-auto max-w-md px-6 py-24">
    <h1 className="text-4xl">Couldn’t open the store</h1>
    <p className="my-4">Check your connection and try again.</p>
    <button className="rounded-xl bg-[var(--wine)] px-6 py-3 font-semibold text-white" onClick={() => {
      router.refresh();
      reset();
    }}>Try again</button>
  </main>;
}
