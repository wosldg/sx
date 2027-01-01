import { LoaderCircle } from "lucide-react";

export function FullPageLoading() {
  return (
    <div
      aria-label="正在加载"
      className="flex min-h-screen items-center justify-center bg-[var(--color-bg)]"
      role="status"
    >
      <LoaderCircle
        aria-hidden="true"
        className="animate-spin text-[var(--color-primary)]"
        size={28}
      />
      <span className="sr-only">正在加载</span>
    </div>
  );
}
