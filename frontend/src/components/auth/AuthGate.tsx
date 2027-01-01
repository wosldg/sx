"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { FullPageLoading } from "@/components/common/FullPageLoading";
import { useAuthStore } from "@/stores/auth-store";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const hydrated = useAuthStore((state) => state.hydrated);
  const loading = useAuthStore((state) => state.loading);
  const hydrate = useAuthStore((state) => state.hydrate);
  const [hydrationFailed, setHydrationFailed] = useState(false);

  useEffect(() => {
    if (!hydrated) {
      let active = true;
      void hydrate().catch(() => {
        if (active) setHydrationFailed(true);
      });
      return () => {
        active = false;
      };
    }
  }, [hydrate, hydrated]);

  useEffect(() => {
    if (!hydrated || loading) return;
    if (!user) {
      router.replace("/login");
    }
  }, [hydrated, loading, router, user]);

  if (hydrationFailed) {
    return (
      <main
        aria-label="加载失败"
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--color-bg)] px-6 text-center"
        role="alert"
      >
        <p className="text-sm text-[var(--color-text-secondary)]">
          登录状态加载失败，请重试。
        </p>
        <button
          className="rounded-xl bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white"
          onClick={() => {
            setHydrationFailed(false);
            void hydrate().catch(() => setHydrationFailed(true));
          }}
          type="button"
        >
          重新加载
        </button>
      </main>
    );
  }

  if (!hydrated || loading || !user) {
    return <FullPageLoading />;
  }

  return <>{children}</>;
}
