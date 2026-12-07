import { DEFAULT_STORE_SLUG, storeSlug } from './config';

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export function sanitizeReturnPath(
  raw: string | null | undefined,
  configuredSlug = storeSlug(),
): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed) return '/';

  // Reject whitespace, control characters, backslashes, or scheme separators in raw input.
  if (/[\u0000-\u001F\u007F\s\\:]/.test(trimmed)) return '/';
  // Reject encoded slashes, backslashes, colons, or percent re-encoding tricks.
  if (/%(?:2f|5c|3a|25)/i.test(trimmed)) return '/';
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';

  const decodedOnce = safeDecode(trimmed);
  if (decodedOnce === null || /[\u0000-\u001F\u007F\s\\:]/.test(decodedOnce) || decodedOnce.startsWith('//')) {
    return '/';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, 'https://loyalty.invalid');
  } catch {
    return '/';
  }

  if (parsed.origin !== 'https://loyalty.invalid') return '/';
  if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) return '/';

  const legacyPrefix = `/s/${configuredSlug}`;
  const defaultPrefix = `/s/${DEFAULT_STORE_SLUG}`;
  if (
    parsed.pathname === legacyPrefix ||
    parsed.pathname === `${legacyPrefix}/` ||
    parsed.pathname === defaultPrefix ||
    parsed.pathname === `${defaultPrefix}/`
  ) {
    return '/';
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
