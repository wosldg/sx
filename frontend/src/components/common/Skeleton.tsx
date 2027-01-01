import { clsx } from "clsx";

interface SkeletonProps {
  className?: string;
}

export default function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={clsx("animate-pulse rounded-xl bg-[var(--color-card-secondary)]", className)}
    />
  );
}
