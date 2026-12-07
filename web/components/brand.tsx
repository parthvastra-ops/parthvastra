import { cn } from '../lib/utils';

export const BRAND_NAME = 'Parth Vastra';
export const BRAND_LOGO_SRC: string | null = '/pv_icon.png';

export function Brand({ className }: { className?: string }) {
  if (BRAND_LOGO_SRC) {
    return (
      <span className={cn('inline-flex items-center gap-2', className)}>
        <img
          src={BRAND_LOGO_SRC}
          alt={`${BRAND_NAME} logo`}
          width={28}
          height={28}
          className="size-7 shrink-0 rounded-[6px] object-cover"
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
