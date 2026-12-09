import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "bg-accent text-accent-foreground hover:opacity-90 disabled:border disabled:border-border disabled:bg-border disabled:text-foreground disabled:opacity-100",
        outline: "border border-border bg-surface text-foreground hover:bg-hover",
        ghost: "text-muted hover:text-foreground",
      },
      size: {
        default: "h-10 px-4 coarse:h-11 coarse:min-w-11",
        icon: "size-10 coarse:size-11",
        sm: "h-8 px-3 coarse:h-11 coarse:min-w-11",
        "icon-sm": "size-8 coarse:size-11",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
