import * as React from 'react';
import { cn } from '../../lib/utils';

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-[12px] bg-[var(--line)]/55 motion-reduce:animate-none',
        className,
      )}
      {...props}
    />
  );
}
