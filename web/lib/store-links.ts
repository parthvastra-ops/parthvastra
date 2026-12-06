import type { StoreBrand } from './config';

const PLACEHOLDER_ADDRESS_RE =
  /^(?:address\s+to\s+be\s+updated|tbd|todo|n\/a|na|placeholder|coming\s+soon|update\s+address)\.?$/i;

function parseFiniteCoord(value: unknown, min: number, max: number): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= min && value <= max ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
  }
  return null;
}

function normalizePlaceId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed) || trimmed.includes('PASTE_')) return null;
  return trimmed;
}

export function isRealAddress(address: unknown): address is string {
  if (typeof address !== 'string') return false;
  const trimmed = address.trim();
  if (!trimmed || trimmed.includes('PASTE_')) return false;
  return !PLACEHOLDER_ADDRESS_RE.test(trimmed);
}

const hasRawValue = (value: unknown): boolean =>
  value !== null && value !== undefined && (typeof value !== 'string' || value.trim() !== '');

export function buildDirectionsUrl(store: Pick<StoreBrand, 'latitude' | 'longitude' | 'google_place_id' | 'address'>): string | null {
  const hasRawLat = hasRawValue(store.latitude);
  const hasRawLng = hasRawValue(store.longitude);

  if (hasRawLat || hasRawLng) {
    if (!hasRawLat || !hasRawLng) return null;
    const lat = parseFiniteCoord(store.latitude, -90, 90);
    const lng = parseFiniteCoord(store.longitude, -180, 180);
    if (lat === null || lng === null) return null;
    let url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
    const placeId = normalizePlaceId(store.google_place_id);
    if (placeId) {
      url += `&destination_place_id=${encodeURIComponent(placeId)}`;
    }
    return url;
  }

  if (isRealAddress(store.address)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(store.address.trim())}`;
  }

  return null;
}

function isAllowedGoogleReviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'google.com' ||
    host.endsWith('.google.com') ||
    host === 'g.page' ||
    host === 'maps.app.goo.gl'
  );
}

export function buildGoogleReviewUrl(store: Pick<StoreBrand, 'google_review_url' | 'google_place_id'>): string | null {
  if (typeof store.google_review_url === 'string' && store.google_review_url.trim()) {
    try {
      const parsed = new URL(store.google_review_url.trim());
      if (parsed.protocol === 'https:' && isAllowedGoogleReviewHost(parsed.hostname)) {
        return parsed.toString();
      }
    } catch {
      // Invalid URL syntax; reject and consider place ID fallback only if configured.
    }
  }

  const placeId = normalizePlaceId(store.google_place_id);
  if (placeId) {
    return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
  }

  return null;
}
