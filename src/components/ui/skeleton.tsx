import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/utils/cn";

type SkeletonProps = HTMLAttributes<HTMLDivElement>;

/**
 * Shimmer placeholder block. Purely decorative (aria-hidden); wrap in
 * <SkeletonRegion> so assistive tech gets a role="status" announcement.
 */
export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      data-slot="skeleton"
      className={cn("skeleton", className)}
      {...props}
    />
  );
}

interface SkeletonTextProps {
  lines?: number;
  className?: string;
}

/** A stack of text-line shimmers; the last line is shortened. */
export function SkeletonText({ lines = 3, className }: SkeletonTextProps) {
  return (
    <div className={cn("skeleton-text", className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          className={cn(
            "skeleton-line",
            lines > 1 && index === lines - 1 && "skeleton-line--short"
          )}
        />
      ))}
    </div>
  );
}

interface SkeletonRegionProps {
  /** Accessible loading announcement, e.g. "Loading documents". */
  label: string;
  children: ReactNode;
  className?: string;
}

/**
 * Accessible wrapper for a data region that is loading. The fade-in animation
 * respects prefers-reduced-motion via CSS.
 */
export function SkeletonRegion({
  label,
  children,
  className,
}: SkeletonRegionProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label={label}
      data-slot="skeleton-region"
      className={cn("skeleton-region", className)}
    >
      {children}
    </div>
  );
}
