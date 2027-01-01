"use client";

import type React from "react";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Menu,
  Sigma,
  X,
  LogOut,
  Users,
} from "lucide-react";
import { clsx } from "clsx";

import { AuthGate } from "@/components/auth/AuthGate";
import { homeRouteFor, useAuthStore } from "@/stores/auth-store";

const adminNavItems = [
  { label: "知识库管理", path: "/admin/knowledge", icon: <BookOpen size={20} /> },
  { label: "用户管理", path: "/admin/users", icon: <Users size={20} /> },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const logout = useAuthStore((state) => state.logout);
  const user = useAuthStore((state) => state.user);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // 管理端仅管理员可进入，其他角色回到各自首页
  useEffect(() => {
    if (user && user.role !== "admin") {
      router.replace(homeRouteFor(user));
    }
  }, [router, user]);

  const activePath = adminNavItems.find(
    (item) => pathname === item.path || pathname.startsWith(`${item.path}/`)
  )?.path ?? "/admin/knowledge";

  const handleLogout = () => {
    logout();
    router.replace("/login");
  };

  const isAdmin = user?.role === "admin";

  return (
    <AuthGate>
      {!isAdmin ? (
        <div className="min-h-screen bg-[var(--color-bg)]" />
      ) : (
      <div className="forge-admin-shell flex min-h-screen">
        {/* Sidebar */}
        <aside
          className={clsx(
            "fixed left-0 top-0 z-30 flex h-full flex-col border-r border-[var(--color-border-light)] bg-white transition-all duration-300",
            sidebarCollapsed ? "w-16" : "w-60",
          )}
        >
          {/* Logo */}
          <div
            className={clsx(
              "flex h-16 items-center border-b border-[var(--color-border-light)] px-4",
              sidebarCollapsed ? "justify-center" : "gap-3",
            )}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#3E72BE] text-white">
              <Sigma size={18} />
            </div>
            {!sidebarCollapsed && <span className="text-base font-bold text-[var(--color-text)]">数学教学助手</span>}
          </div>

          {/* Nav */}
          <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-5">
            {adminNavItems.map((item) => {
              const isActive = item.path === activePath;
              return (
                <button
                  key={item.label}
                  className={clsx(
                    "flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-all",
                    sidebarCollapsed && "justify-center",
                    isActive
                      ? "bg-[var(--color-primary-light)] font-semibold text-[var(--color-primary-dark)] shadow-sm"
                      : "text-[var(--color-text-secondary)] hover:bg-[var(--color-card-secondary)] hover:text-[var(--color-text)]",
                  )}
                  onClick={() => router.push(item.path)}
                  type="button"
                >
                  {item.icon}
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </button>
              );
            })}
          </nav>

          {/* Footer */}
          <div className="border-t border-[var(--color-border-light)] px-3 py-3">
            <button
              className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-card-secondary)]"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              type="button"
            >
              {sidebarCollapsed ? <Menu size={18} /> : <X size={18} />}
              {!sidebarCollapsed && <span>{sidebarCollapsed ? "展开" : "收起"}</span>}
            </button>
            <button
              className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-error-light)] hover:text-[var(--color-error)]"
              onClick={handleLogout}
              type="button"
            >
              <LogOut size={18} />
              {!sidebarCollapsed && <span>退出登录</span>}
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <div className={clsx("flex-1 transition-all duration-300", sidebarCollapsed ? "ml-16" : "ml-60")}>
          <header className="sticky top-0 z-20 border-b border-[var(--color-border-light)] bg-white">
            <div className="flex h-16 items-center justify-between px-6">
              <h1 className="type-title text-[var(--color-text)]">管理后台</h1>
              <p className="text-sm text-[var(--color-text-secondary)]">管理端工作台</p>
            </div>
          </header>

          <main className="p-6">{children}</main>
        </div>
      </div>
      )}
    </AuthGate>
  );
}
