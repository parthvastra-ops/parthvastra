import * as React from 'react';
import { cn } from '../../lib/utils';

export function Progress({
  value,
  max = 100,
  ready = false,
  label,
  className,
}: {
  value: number;
  max?: number;
  ready?: boolean;
  label?: string;
  className?: string;
}) {
  const safeMax = max > 0 ? max : 1;
  const clamped = Math.max(0, Math.min(value, safeMax));
  const pct = Math.round((clamped / safeMax) * 100);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={clamped}
      className={cn(
        'h-2 w-full overflow-hidden rounded-[12px] bg-[var(--paper)] border border-[var(--line)]',
        className,
      )}
    >
      <div
        className={cn(
          'h-full transition-all duration-200 motion-reduce:transition-none',
          ready ? 'bg-[var(--success)]' : 'bg-[var(--wine)]',
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
