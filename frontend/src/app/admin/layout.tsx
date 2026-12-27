"use client";

import type React from "react";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Menu,
  X,
  LogOut,
} from "lucide-react";
import { clsx } from "clsx";

import { AuthGate } from "@/components/auth/AuthGate";
import { useAuthStore } from "@/stores/auth-store";

const adminNavItems = [
  { label: "知识库管理", path: "/admin/knowledge", icon: <BookOpen size={20} /> },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const logout = useAuthStore((state) => state.logout);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const activePath = adminNavItems.find(
    (item) => pathname === item.path || pathname.startsWith(`${item.path}/`)
  )?.path ?? "/admin/knowledge";

  const handleLogout = () => {
    logout();
    router.replace("/login");
  };

  return (
    <AuthGate>
      <div className="forge-admin-shell flex min-h-screen">
        {/* Sidebar */}
        <aside
          className={clsx(
            "fixed left-0 top-0 z-30 flex h-full flex-col border-r border-[--color-border-light] bg-white transition-all duration-300",
            sidebarCollapsed ? "w-16" : "w-60",
          )}
        >
          {/* Logo */}
          <div
            className={clsx(
              "flex h-16 items-center border-b border-[--color-border-light] px-4",
              sidebarCollapsed ? "justify-center" : "gap-3",
            )}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#6FAF9A] to-[#5A9A85] text-sm font-bold text-white shadow-[0_4px_12px_rgba(111,175,154,0.3)]">
              ∑
            </div>
            {!sidebarCollapsed && <span className="text-base font-bold text-[--color-text]">数学教学助手</span>}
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
                      ? "bg-[--color-primary-light] font-semibold text-[--color-primary-dark] shadow-sm"
                      : "text-[--color-text-secondary] hover:bg-[--color-card-secondary] hover:text-[--color-text]",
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
          <div className="border-t border-[--color-border-light] px-3 py-3">
            <button
              className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm text-[--color-text-secondary] transition-colors hover:bg-[--color-card-secondary]"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              type="button"
            >
              {sidebarCollapsed ? <Menu size={18} /> : <X size={18} />}
              {!sidebarCollapsed && <span>{sidebarCollapsed ? "展开" : "收起"}</span>}
            </button>
            <button
              className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm text-[--color-text-secondary] transition-colors hover:bg-[--color-error-light] hover:text-[--color-error]"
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
          {/* Top header with gradient */}
          <header className="sticky top-0 z-20 border-b border-[--color-border-light] bg-white/90 backdrop-blur-md">
            <div className="flex h-16 items-center justify-between px-6">
              <div className="flex items-center gap-4">
                <div className="h-5 w-1 rounded-full bg-gradient-to-b from-[#6FAF9A] to-[#5A9A85]" />
                <div>
                  <h1 className="text-lg font-bold text-[--color-text]">管理后台</h1>
                </div>
              </div>
              <p className="text-sm text-[--color-text-secondary]">高中数学知识库管理</p>
            </div>
            {/* Gradient accent bar */}
            <div className="h-[2px] w-full bg-gradient-to-r from-[#6FAF9A] via-[#A8E6CF] to-[#6FAF9A]" />
          </header>

          <main className="p-6">{children}</main>
        </div>
      </div>
    </AuthGate>
  );
}
