import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Parth Vastra — Loyalty Card',
    short_name: 'Parth Vastra',
    description: 'Open your Parth Vastra loyalty pass, view your checkout code, and track stamps.',
    start_url: '/',
    display: 'standalone',
    background_color: '#F7F5F1',
    theme_color: '#542842',
    icons: [
      {
        src: '/icon.png',
        sizes: '48x48',
        type: 'image/png',
      },
      {
        src: '/pv_icon.png',
        sizes: '1024x1024',
        type: 'image/png',
      },
    ],
  };
}
