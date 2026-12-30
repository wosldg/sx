"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";

import AuthVisual from "@/components/auth/AuthVisual";
import { useAuthStore } from "@/stores/auth-store";

export default function RegisterPage() {
  const router = useRouter();
  const register = useAuthStore((state) => state.register);
  const loading = useAuthStore((state) => state.loading);
  const backendError = useAuthStore((state) => state.error);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [role, setRole] = useState<"teacher" | "student">("student");
  const [validationError, setValidationError] = useState("");
  const submitting = useRef(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || submitting.current) return;
    const cleanEmail = email.trim();
    const cleanUsername = username.trim();
    if (!cleanEmail || !cleanUsername || !password || !confirmation) {
      setValidationError("请完整填写所有注册信息");
      return;
    }
    if (cleanUsername.length < 2) {
      setValidationError("用户名至少需要 2 个字符");
      return;
    }
    if (password.length < 8) {
      setValidationError("密码至少需要 8 个字符");
      return;
    }
    if (password !== confirmation) {
      setValidationError("两次输入的密码不一致");
      return;
    }
    setValidationError("");
    submitting.current = true;
    try {
      router.push(await register(cleanEmail, cleanUsername, password, role));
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
              <h2 className="text-3xl font-bold text-[#2B527F]">创建账号</h2>
              <p className="mt-1 text-lg text-[#5B7496]">加入数学教学助手，开启智能教学</p>
            </div>

            <form onSubmit={handleSubmit} aria-busy={loading} className="relative z-10 space-y-6" noValidate>
              <div>
                <span className="mb-2 block text-base font-semibold text-[#335FA3]">身份</span>
                <div className="grid grid-cols-2 gap-3">
                  {([
                    { value: "student", label: "学生", desc: "智能辅导 · 错题本" },
                    { value: "teacher", label: "教师", desc: "出题组卷 · 批改 · 教案" },
                  ] as const).map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      aria-pressed={role === item.value}
                      onClick={() => setRole(item.value)}
                      className={`rounded-xl border px-4 py-3 text-left transition-colors ${
                        role === item.value
                          ? "border-[#3E72BE] bg-[#EAF1FB] text-[#2B527F]"
                          : "border-[#E1EAF6] bg-white text-[#335FA3] hover:bg-[#F7FAFE]"
                      }`}
                    >
                      <span className="block text-sm font-semibold">{item.label}</span>
                      <span className="mt-0.5 block text-xs text-[#5B7496]">{item.desc}</span>
                    </button>
                  ))}
                </div>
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
                  aria-describedby={error ? "register-error" : undefined}
                />
              </div>

              <div>
                <label htmlFor="username" className="mb-2 block text-base font-semibold text-[#335FA3]">用户名 <span className="text-[#C4463E]" aria-hidden="true">*</span></label>
                <input
                  id="username"
                  name="username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="2–80 个字符"
                  className="input-field py-3 text-base"
                  aria-describedby={error ? "register-error" : undefined}
                />
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-base font-semibold text-[#335FA3]">密码 <span className="text-[#C4463E]" aria-hidden="true">*</span></label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="至少 8 个字符"
                    className="input-field py-3 pr-12 text-base"
                    aria-describedby={error ? "register-error" : undefined}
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

              <div>
                <label htmlFor="confirmation" className="mb-2 block text-base font-semibold text-[#335FA3]">确认密码 <span className="text-[#C4463E]" aria-hidden="true">*</span></label>
                <input
                  id="confirmation"
                  type="password"
                  autoComplete="new-password"
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                  placeholder="请再次输入密码"
                  className="input-field py-3 text-base"
                  aria-describedby={error ? "register-error" : undefined}
                />
              </div>

              {error && (
                <p id="register-error" role="alert" className="rounded-lg bg-[#FBECEA] p-3 text-sm text-[#C4463E]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="button-primary w-full py-4 text-lg disabled:opacity-70"
              >
                {loading ? "注册中…" : "注册"}
              </button>

              <p className="text-center text-base text-[#5B7496]">
                已有账号？
                <Link href="/login" className="ml-1 font-semibold text-[#3E72BE] hover:underline">
                  返回登录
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
