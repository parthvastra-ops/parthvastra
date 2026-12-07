import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '../../lib/utils';

export const buttonVariants = cva(
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-[12px] px-4 py-3 text-base font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wine)] disabled:pointer-events-none disabled:opacity-60 cursor-pointer',
  {
    variants: {
      variant: {
        default: 'bg-[var(--wine)] text-[var(--wine-foreground)] hover:opacity-95',
        outline: 'border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)]',
        secondary: 'border border-[var(--line)] bg-[var(--surface)] text-[var(--wine)] hover:bg-[var(--paper)]',
        ghost: 'bg-transparent text-[var(--wine)] underline underline-offset-4 hover:bg-[var(--paper)]',
      },
      size: {
        default: 'w-full',
        auto: 'w-auto px-3 py-2 text-sm',
        icon: 'min-h-12 min-w-12 px-3 py-2 text-sm',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}
