import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '../../lib/utils';

const alertVariants = cva(
  'flex items-start gap-2.5 rounded-[12px] border px-4 py-3 text-left text-sm leading-snug',
  {
    variants: {
      variant: {
        default: 'border-[var(--line)] bg-[var(--paper)] text-[var(--ink)]',
        success: 'border-[var(--success)]/35 bg-[var(--surface)] text-[var(--success)]',
        destructive: 'border-[var(--error)]/35 bg-[var(--surface)] text-[var(--error)]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export function Alert({
  className,
  variant,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>) {
  return (
    <div
      role="status"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

export function AlertTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('font-semibold', className)} {...props} />;
}

export function AlertDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mt-0.5 text-sm', className)} {...props} />;
}
