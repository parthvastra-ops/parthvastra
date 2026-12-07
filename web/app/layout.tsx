import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#702238',
};

export const metadata: Metadata = {
  title: 'Parth Fashion — Loyalty Card',
  description: 'Open your Parth Fashion loyalty pass, view your billing code, and track stamps.',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
