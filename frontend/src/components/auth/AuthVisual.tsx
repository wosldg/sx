import Image from "next/image";
import { BookOpen, Compass, Sparkles, Target } from "lucide-react";

import AuthCurve from "@/components/auth/AuthCurve";
import CountUp from "@/components/motion/CountUp";
import DotGrid from "@/components/motion/DotGrid";
import SpotlightCard from "@/components/motion/SpotlightCard";

const FEATURES = [
  { icon: Compass, label: "智能出题组卷" },
  { icon: Sparkles, label: "手写批改诊断" },
  { icon: BookOpen, label: "启发式辅导" },
  { icon: Target, label: "多课型教案" },
];

const STATS = [
  { value: 271, label: "高中数学考点" },
  { value: 1102, label: "题库试题" },
  { value: 4, label: "课型教案" },
];

/** 登录/注册页共用的品牌视觉层：点阵 + 函数曲线为唯一记忆点，不堆砌装饰。 */
export default function AuthVisual() {
  return (
    <section className="relative hidden w-[55%] overflow-hidden bg-gradient-to-br from-[#EAF1FB] via-[#F7FAFE] to-[#F7FAFE] lg:flex">
      {/* 背景层：React Bits DotGrid（无 WebGL2 时静默降级，仅剩渐变） */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <DotGrid
          className="absolute inset-0 h-full w-full"
          dotSize={2.4}
          gap={22}
          baseColor="#C7D5E8"
          activeColor="#3E72BE"
          opacity={0.55}
          fade={0.22}
          proximity={130}
          strength={0.6}
          swell={0.45}
          stretch={0.3}
          glow={0.3}
          clickShock={false}
          intro={false}
        />
      </div>

      {/* 签名瞬间：缓慢绘制的函数曲线 */}
      <AuthCurve />

      <div className="relative z-10 flex w-full flex-col items-center justify-center px-12 text-center">
        {/* Logo */}
        <div className="absolute left-8 top-6 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#3E72BE] to-[#5B8AC9] shadow-lg ring-2 ring-white/60">
            <Sparkles size={26} className="text-white" />
          </div>
          <div className="text-left">
            <h1 className="text-xl font-bold text-[#2B527F]">数学教学助手</h1>
            <p className="text-sm text-[#5B7496]">高中数学教学辅助智能体</p>
          </div>
        </div>

        {/* Mascot */}
        <div className="relative mb-4 flex h-[340px] w-[340px] items-center justify-center">
          <div className="absolute h-[300px] w-[300px] rounded-full bg-gradient-to-br from-[#EAF1FB]/50 to-transparent animate-pulse" />
          <div className="relative h-[280px] w-[280px] animate-float">
            <Image
              src="/mascot.png"
              alt="数学教学助手吉祥物"
              width={280}
              height={280}
              priority
              unoptimized
              className="h-full w-full object-contain"
              style={{
                clipPath: "circle(50% at 50% 50%)",
                maskImage: "radial-gradient(circle at center, black 30%, transparent 65%)",
                WebkitMaskImage: "radial-gradient(circle at center, black 30%, transparent 65%)",
              }}
            />
          </div>
          <div className="absolute h-[320px] w-[320px] rounded-full border border-[#3E72BE]/25 animate-spin [animation-duration:24s]">
            <span className="absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#86AEDB]" />
          </div>
        </div>

        {/* Slogan */}
        <p className="mb-1 text-sm text-[#335FA3]">高中数学教学辅助智能体</p>
        <h2 className="mb-3 text-3xl font-bold leading-tight text-[#2B527F]">
          让智能体助力数学教与学
        </h2>
        <p className="mx-auto mb-5 max-w-md text-[#335FA3]">
          覆盖智能出题组卷、手写批改辅导、多课型教案生成与学情分析。
        </p>

        {/* Feature Pills：光标聚光卡片 */}
        <div className="flex flex-wrap items-center justify-center gap-3">
          {FEATURES.map(({ icon: Icon, label }) => (
            <SpotlightCard
              key={label}
              className="rounded-xl"
              style={{
                padding: 0,
                borderRadius: "0.75rem",
                "--spotlight-card-surface": "rgba(255, 255, 255, 0.72)",
                "--spotlight-card-border": "rgba(225, 234, 246, 0.95)",
                "--spotlight-card-shadow": "none",
              }}
              spotlightColor="#3E72BE"
              intensity={0.5}
              spotlightSize={150}
              borderGlow={0.9}
              proximity={50}
              flare={false}
              grain={0}
            >
              <div className="flex items-center gap-2 px-3 py-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EAF1FB]">
                  <Icon size={14} className="text-[#3E72BE]" />
                </div>
                <span className="text-sm text-[#335FA3]">{label}</span>
              </div>
            </SpotlightCard>
          ))}
        </div>

        {/* Stats：首屏滚动一次 */}
        <div className="mt-8 flex items-center justify-center gap-8">
          {STATS.map((stat, index) => (
            <div key={stat.label} className="flex items-center gap-8">
              <div className="text-center">
                <div className="text-2xl font-bold text-[#3E72BE]">
                  <CountUp value={stat.value} delay={0.15 + index * 0.08} duration={0.8} />
                </div>
                <div className="mt-1 text-xs text-[#5B7496]">{stat.label}</div>
              </div>
              {index < STATS.length - 1 && <div className="h-8 w-px bg-[#E1EAF6]" />}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
