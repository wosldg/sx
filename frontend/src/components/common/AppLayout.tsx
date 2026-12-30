"use client";

import type React from "react";
import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Award,
  BookOpen,
  ChevronDown,
  FolderCheck,
  LogOut,
  Menu,
  MessageSquareText,
  NotebookPen,
  Scale,
  Settings,
  Target,
  Users,
  X,
} from "lucide-react";
import { clsx } from "clsx";

import AgentPanel from "@/components/agent/AgentPanel";
import { AuthGate } from "@/components/auth/AuthGate";
import { moduleNavItems, type ModuleIconKey, isModuleVisibleForUser } from "@/lib/module-nav";
import { useAuthStore } from "@/stores/auth-store";

const iconMap: Record<ModuleIconKey, React.ReactNode> = {
  Target: <Target size={20} />,
  BookOpen: <BookOpen size={20} />,
  FolderCheck: <FolderCheck size={20} />,
  MessageSquareText: <MessageSquareText size={20} />,
  Award: <Award size={20} />,
  Settings: <Settings size={20} />,
  Notebook: <NotebookPen size={20} />,
  Users: <Users size={20} />,
  Scale: <Scale size={20} />,
};

const roleLabel: Record<string, string> = {
  teacher: "教师",
  student: "学生",
  admin: "管理员",
};

function safeDisplayName(user: { username?: string | null; email?: string | null } | null | undefined): string {
  const raw = (user?.username ?? "").trim();
  // 乱码检测：为空、全是问号、含 Unicode 替换符时，兜底用邮箱前缀或“教师”
  const cleaned = raw.replace(/[?\uFFFD]/g, "").trim();
  if (raw && cleaned) return raw;
  const prefix = (user?.email ?? "").split("@")[0];
  return prefix || "教师";
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);

  const navItems = useMemo(
    () => moduleNavItems.filter((item) => isModuleVisibleForUser(item, user?.role)),
    [user?.role],
  );

  const activePath = (() => {
    const matches = navItems
      .filter((item) => pathname === item.path || pathname.startsWith(`${item.path}/`))
      .sort((a, b) => b.path.length - a.path.length);
    return matches[0]?.path ?? "";
  })();

  const username = safeDisplayName(user);
  const avatarLabel = username.trim().charAt(0).toUpperCase() || "师";

  const handleLogout = () => {
    setShowUserMenu(false);
    logout();
    router.replace("/login");
  };

  return (
    <AuthGate>
      <div
        className="forge-app-shell flex min-h-screen"
        style={{
          background:
            "radial-gradient(780px 320px at 92% -10%, rgba(255, 217, 184, 0.2), transparent 56%), radial-gradient(620px 300px at -8% 105%, rgba(200, 239, 227, 0.3), transparent 52%), #f5f7f3",
        }}
        data-testid="starpath-app-shell"
      >
        {/* Sidebar */}
        <aside
          className={clsx(
            "fixed left-0 top-0 z-30 flex h-full flex-col transition-all duration-300",
            sidebarCollapsed ? "w-16" : "w-56",
          )}
          style={{ background: "white", borderRight: "1px solid #f0f4ef" }}
        >
          <div
            className={clsx(
              "flex h-16 items-center px-4",
              sidebarCollapsed ? "justify-center" : "gap-3",
            )}
            style={{ borderBottom: "1px solid #f0f4ef" }}
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#5ABAA7] to-[#7ECFBF] text-sm font-bold text-white shadow-[0_8px_18px_rgba(90,158,142,0.24)]">
              <span style={{ fontSize: "10px" }}>∑</span>
            </div>
            {!sidebarCollapsed && <span className="font-bold text-[#25584B]">数学教学助手</span>}
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-4">
            {navItems.map((item) => {
              const isActive = item.path === activePath;
              return (
                <button
                  key={`${item.label}-${item.path}`}
                  className={clsx(
                    "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all",
                    sidebarCollapsed && "justify-center",
                    isActive
                      ? "bg-[#e8f5f1] font-medium text-[#4a8e7e]"
                      : "text-[#3A6B5E] hover:bg-[#f5f7f3] hover:text-[#25584B]",
                  )}
                  onClick={() => router.push(item.path)}
                  title={item.label}
                  type="button"
                >
                  {iconMap[item.icon]}
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </button>
              );
            })}
          </nav>

          <div style={{ borderTop: "1px solid #f0f4ef", padding: "8px" }}>
            <button
              className="flex w-full items-center justify-center rounded-lg p-2 text-[#3A6B5E] transition-colors hover:bg-[#f5f7f3]"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              type="button"
            >
              {sidebarCollapsed ? <Menu size={18} /> : <X size={18} />}
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <div className={clsx("flex-1 transition-all duration-300", sidebarCollapsed ? "ml-16" : "ml-56")}>
          <header
            className="sticky top-0 z-20"
            style={{
              borderBottom: "1px solid #f0f4ef",
              background: "rgba(255,255,255,0.8)",
              backdropFilter: "blur(12px)",
            }}
          >
            <div className="flex h-16 items-center justify-between px-6">
              <div className="flex items-center gap-2 text-sm text-[#3A6B5E]">
                <span className="font-medium text-[#25584B]">
                  {navItems.find((item) => item.path === activePath)?.label ?? "高中数学教学辅助智能体"}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <div className="relative">
                  <button
                    aria-expanded={showUserMenu}
                    aria-label="用户菜单"
                    className="flex items-center gap-2 rounded-xl p-1.5 transition-colors hover:bg-[#f5f7f3]"
                    onClick={() => setShowUserMenu(!showUserMenu)}
                    type="button"
                  >
                    <div
                      className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium"
                      style={{ background: "#e8f5f1", color: "#4a8e7e" }}
                    >
                      {avatarLabel}
                    </div>
                    <div className="hidden text-left md:block">
                      <p className="text-sm font-medium leading-tight text-[#25584B]">{username}</p>
                      <p className="text-xs text-[#7A9A92]">
                        {roleLabel[user?.role ?? "student"] ?? "学生"}
                      </p>
                    </div>
                    <ChevronDown size={14} className="text-[#7A9A92]" />
                  </button>
                  {showUserMenu && (
                    <div
                      className="absolute right-0 top-12 w-44 overflow-hidden rounded-xl border shadow-lg"
                      style={{ border: "1px solid #f0f4ef", background: "white" }}
                    >
                      <button
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-[#3A6B5E] transition-colors hover:bg-[#f5f7f3]"
                        onClick={handleLogout}
                        type="button"
                      >
                        <LogOut size={16} />
                        退出登录
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </header>

          <main className="p-6" style={{ background: "#f5f7f3" }}>
            {children}
          </main>
        </div>

        <AgentPanel />
      </div>
    </AuthGate>
  );
}
