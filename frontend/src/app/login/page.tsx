"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff } from "lucide-react";

import AuthVisual from "@/components/auth/AuthVisual";
import { useAuthStore } from "@/stores/auth-store";

export default function LoginPage() {
  const router = useRouter();
  const login = useAuthStore((state) => state.login);
  const loading = useAuthStore((state) => state.loading);
  const backendError = useAuthStore((state) => state.error);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isAdminLogin, setIsAdminLogin] = useState(false);
  const [validationError, setValidationError] = useState("");
  const submitting = useRef(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || submitting.current) return;
    if (!email.trim() || !password) {
      setValidationError("请输入邮箱和密码");
      return;
    }
    setValidationError("");
    submitting.current = true;
    try {
      const route = await login(email.trim(), password);
      if (isAdminLogin && route !== "/admin/knowledge") {
        router.push("/admin/knowledge");
      } else {
        router.push(route);
      }
    } catch { /* The store exposes the backend message beside the form. */ }
    finally { submitting.current = false; }
  }

  const error = validationError || backendError;

  return (
    <main className="min-h-screen flex">
      <AuthVisual />

      {/* 表单区 */}
      <section className="relative flex flex-1 items-center justify-center bg-gradient-to-br from-[#F7FAFE] via-[#F7FAFE] to-[#EAF1FB] p-8">
        <div className="relative z-10 w-full max-w-lg">
          <div className="relative overflow-hidden rounded-2xl border border-[#E1EAF6] bg-white p-10 shadow-[var(--shadow-card)]">
            <div className="absolute left-0 right-0 top-0 h-1.5 bg-gradient-to-r from-[#3E72BE] via-[#3E72BE] to-[#86AEDB]" />

            <div className="relative z-10 mb-10">
              <h2 className="text-3xl font-bold text-[#2B527F]">欢迎回来</h2>
              <p className="mt-1 text-lg text-[#5B7496]">登录你的数学教学助手账号</p>
            </div>

            <form onSubmit={handleSubmit} aria-busy={loading} className="relative z-10 space-y-6" noValidate>
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="admin-login" className="text-sm text-[#5B7496]">管理端登录</label>
                <button
                  id="admin-login"
                  type="button"
                  role="switch"
                  aria-checked={isAdminLogin}
                  onClick={() => setIsAdminLogin((v) => !v)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${isAdminLogin ? "bg-[#3E72BE]" : "bg-[#C7D5E8]"}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${isAdminLogin ? "translate-x-6" : "translate-x-1"}`} />
                </button>
              </div>

              <div>
                <label htmlFor="email" className="mb-2 block text-base font-semibold text-[#335FA3]">邮箱 <span className="text-[#C4463E]" aria-hidden="true">*</span></label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="请输入邮箱"
                  className="input-field py-3 text-base"
                  aria-describedby={error ? "login-error" : undefined}
                />
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-base font-semibold text-[#335FA3]">密码 <span className="text-[#C4463E]" aria-hidden="true">*</span></label>
                <div className="relative">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="请输入密码"
                    className="input-field py-3 pr-12 text-base"
                    aria-describedby={error ? "login-error" : undefined}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 rounded-lg p-0.5 text-[#5B7496] transition-colors hover:text-[#2B527F]"
                    aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  >
                    {showPassword ? <EyeOff size={24} /> : <Eye size={24} />}
                  </button>
                </div>
              </div>

              {error && (
                <p id="login-error" role="alert" className="rounded-lg bg-[#FBECEA] p-3 text-sm text-[#C4463E]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="button-primary flex w-full items-center justify-center gap-3 py-4 text-lg disabled:opacity-70"
              >
                {loading ? "登录中…" : (isAdminLogin ? "登录管理端" : "登录")}
                {!loading && <ArrowRight size={24} />}
              </button>

              <p className="text-center text-base text-[#5B7496]">
                还没有账号？
                <Link href="/register" className="ml-1 font-semibold text-[#3E72BE] hover:underline">
                  立即注册
                </Link>
              </p>
            </form>
          </div>

          <p className="mt-6 text-center text-xs text-[#5B7496]">
            登录即表示同意我们的服务条款和隐私政策
          </p>
        </div>
      </section>
    </main>
  );
}
