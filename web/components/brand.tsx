import { cn } from '../lib/utils';

export const BRAND_NAME = 'Parth Vastra';
// Swap this constant to a local image path in /public (for example '/logo.svg') when the real brand logo is added.
export const BRAND_LOGO_SRC: string | null = null;

export function Brand({ className }: { className?: string }) {
  if (BRAND_LOGO_SRC) {
    return (
      <span className={cn('inline-flex items-center gap-2', className)}>
        <img
          src={BRAND_LOGO_SRC}
          alt={BRAND_NAME}
          className="h-7 w-auto object-contain"
        />
        <span className="font-serif text-xl font-bold tracking-tight text-[var(--wine)]">
          {BRAND_NAME}
        </span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-block font-serif text-xl font-bold tracking-tight text-[var(--wine)]',
        className,
      )}
    >
      {BRAND_NAME}
    </span>
  );
}
