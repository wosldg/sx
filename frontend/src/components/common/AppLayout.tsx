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
  Target: <Target size={19} />,
  BookOpen: <BookOpen size={19} />,
  FolderCheck: <FolderCheck size={19} />,
  MessageSquareText: <MessageSquareText size={19} />,
  Award: <Award size={19} />,
  Settings: <Settings size={19} />,
  Notebook: <NotebookPen size={19} />,
  Users: <Users size={19} />,
  Scale: <Scale size={19} />,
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

  const currentNav = navItems.find((item) => item.path === activePath);
  const currentTitle = currentNav?.label ?? "高中数学教学辅助智能体";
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
        data-testid="starpath-app-shell"
      >
        {/* Sidebar */}
        <aside
          className={clsx(
            "fixed left-0 top-0 z-30 flex h-full flex-col border-r border-[#E1EAF6] bg-white transition-all duration-200",
            sidebarCollapsed ? "w-16" : "w-56",
          )}
        >
          <div
            className={clsx(
              "flex h-16 items-center border-b border-[#EDF3FA] px-4",
              sidebarCollapsed ? "justify-center" : "gap-3",
            )}
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#5B8AC9] to-[#335FA3] text-base font-bold text-white shadow-[0_8px_18px_rgba(62, 114, 190,0.28)] ring-2 ring-white">
              <span>∑</span>
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[#2B527F]">数学教学助手</p>
                <p className="truncate text-[11px] text-[#5B7496]">智能教学平台</p>
              </div>
            )}
          </div>

          {!sidebarCollapsed && (
            <p className="px-5 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8AA0BC]">
              功能导航
            </p>
          )}

          <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
            {navItems.map((item) => {
              const isActive = item.path === activePath;
              return (
                <button
                  key={`${item.label}-${item.path}`}
                  className={clsx(
                    "relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors duration-150",
                    sidebarCollapsed && "justify-center px-0",
                    isActive
                      ? "bg-[#EAF1FB] font-semibold text-[#335FA3]"
                      : "text-[#5B7496] hover:bg-[#F2F7FD] hover:text-[#2B527F]",
                  )}
                  onClick={() => router.push(item.path)}
                  title={item.label}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                >
                  {isActive && !sidebarCollapsed && (
                    <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#3E72BE]" />
                  )}
                  <span className={clsx(isActive ? "text-[#335FA3]" : "text-[#8AA0BC]")}>
                    {iconMap[item.icon]}
                  </span>
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </button>
              );
            })}
          </nav>

          <div className="border-t border-[#EDF3FA] p-2.5">
            <button
              aria-label={sidebarCollapsed ? "展开侧边栏" : "收起侧边栏"}
              className={clsx(
                "flex w-full items-center justify-center gap-2 rounded-xl border border-[#EDF3FA] bg-white/70 py-2 text-xs text-[#5B7496] transition-colors hover:bg-[#F7FAFE] hover:text-[#2B527F]",
              )}
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              type="button"
            >
              {sidebarCollapsed ? <Menu size={17} /> : (
                <>
                  <X size={16} />
                  <span>收起侧栏</span>
                </>
              )}
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <div className={clsx("flex-1 transition-all duration-200", sidebarCollapsed ? "ml-16" : "ml-56")}>
          <header className="sticky top-0 z-20 border-b border-[#E1EAF6] bg-white/85 backdrop-blur-md">
            <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-6 lg:px-8">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[#8AA0BC]">
                  数学教学助手 / 工作台
                </p>
                <h2 className="mt-0.5 text-base font-semibold leading-tight text-[#2B527F]">
                  {currentTitle}
                </h2>
              </div>

              <div className="flex items-center gap-3">
                <div className="relative">
                  <button
                    aria-expanded={showUserMenu}
                    aria-label="用户菜单"
                    className="flex items-center gap-2.5 rounded-2xl border border-transparent p-1.5 pr-2 transition-colors hover:border-[#EDF3FA] hover:bg-[#F7FAFE]"
                    onClick={() => setShowUserMenu(!showUserMenu)}
                    type="button"
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#5B8AC9] to-[#335FA3] text-sm font-semibold text-white shadow-sm ring-2 ring-white">
                      {avatarLabel}
                    </div>
                    <div className="hidden text-left md:block">
                      <p className="text-sm font-semibold leading-tight text-[#2B527F]">{username}</p>
                      <p className="mt-0.5 inline-flex items-center rounded-full bg-[#EAF1FB] px-2 py-0.5 text-[11px] font-medium text-[#335FA3]">
                        {roleLabel[user?.role ?? "student"] ?? "学生"}
                      </p>
                    </div>
                    <ChevronDown size={14} className="text-[#5B7496]" />
                  </button>
                  {showUserMenu && (
                    <div className="absolute right-0 top-14 w-44 overflow-hidden rounded-2xl border border-[#EDF3FA] bg-white shadow-[0_16px_40px_-16px_rgba(43, 82, 127,0.35)]">
                      <div className="border-b border-[#F7FAFE] px-4 py-3">
                        <p className="truncate text-sm font-semibold text-[#2B527F]">{username || "未登录"}</p>
                        <p className="truncate text-xs text-[#5B7496]">
                          {roleLabel[user?.role ?? "student"] ?? "学生"}
                        </p>
                      </div>
                      <button
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-[#335FA3] transition-colors hover:bg-[#F7FAFE]"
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

          <main className="mx-auto max-w-[1440px] p-6 lg:p-8">
            {children}
          </main>
        </div>

        <AgentPanel />
      </div>
    </AuthGate>
  );
}
