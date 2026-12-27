"use client";

import { Star, Sparkles, Leaf, Target, BookOpen, Compass, Zap, Rocket, MessageCircle, Lightbulb, Briefcase, GraduationCap, Globe, Award, Brain, Wrench, CircleDot } from "lucide-react";

// ─── Star Particles (40) ──────────────────────────────────────────
export function StarParticles() {
  const particles = [
    { top: "5%", left: "10%", size: "w-[4px] h-[4px]" },
    { top: "12%", left: "25%", size: "w-[5px] h-[5px]" },
    { top: "8%", left: "45%", size: "w-[4px] h-[4px]" },
    { top: "15%", left: "60%", size: "w-[5px] h-[5px]" },
    { top: "18%", left: "80%", size: "w-[4px] h-[4px]" },
    { top: "22%", left: "15%", size: "w-[5px] h-[5px]" },
    { top: "25%", left: "35%", size: "w-[4px] h-[4px]" },
    { top: "28%", left: "55%", size: "w-[5px] h-[5px]" },
    { top: "30%", left: "75%", size: "w-[4px] h-[4px]" },
    { top: "35%", left: "20%", size: "w-[5px] h-[5px]" },
    { top: "38%", left: "40%", size: "w-[4px] h-[4px]" },
    { top: "40%", left: "65%", size: "w-[5px] h-[5px]" },
    { top: "42%", left: "85%", size: "w-[4px] h-[4px]" },
    { top: "45%", left: "12%", size: "w-[5px] h-[5px]" },
    { top: "48%", left: "30%", size: "w-[4px] h-[4px]" },
    { top: "50%", left: "50%", size: "w-[5px] h-[5px]" },
    { top: "52%", left: "70%", size: "w-[4px] h-[4px]" },
    { top: "55%", left: "18%", size: "w-[5px] h-[5px]" },
    { top: "58%", left: "38%", size: "w-[4px] h-[4px]" },
    { top: "60%", left: "58%", size: "w-[5px] h-[5px]" },
    { top: "62%", left: "78%", size: "w-[4px] h-[4px]" },
    { top: "65%", left: "8%", size: "w-[5px] h-[5px]" },
    { top: "68%", left: "28%", size: "w-[4px] h-[4px]" },
    { top: "70%", left: "48%", size: "w-[5px] h-[5px]" },
    { top: "72%", left: "68%", size: "w-[4px] h-[4px]" },
    { top: "75%", left: "90%", size: "w-[5px] h-[5px]" },
    { top: "78%", left: "5%", size: "w-[4px] h-[4px]" },
    { top: "80%", left: "22%", size: "w-[5px] h-[5px]" },
    { top: "82%", left: "42%", size: "w-[4px] h-[4px]" },
    { top: "85%", left: "62%", size: "w-[5px] h-[5px]" },
    { top: "88%", left: "82%", size: "w-[4px] h-[4px]" },
    { top: "90%", left: "15%", size: "w-[5px] h-[5px]" },
    { top: "92%", left: "35%", size: "w-[4px] h-[4px]" },
    { top: "94%", left: "55%", size: "w-[5px] h-[5px]" },
    { top: "96%", left: "75%", size: "w-[5px] h-[5px]" },
    { top: "10%", left: "92%", size: "w-[5px] h-[5px]" },
    { top: "32%", left: "95%", size: "w-[4px] h-[4px]" },
    { top: "54%", left: "3%", size: "w-[5px] h-[5px]" },
    { top: "74%", left: "93%", size: "w-[4px] h-[4px]" },
    { top: "44%", left: "97%", size: "w-[5px] h-[5px]" },
  ];

  return (
    <>
      {particles.map((p, i) => (
        <div
          key={`particle-${i}`}
          className={`absolute ${p.size} rounded-full bg-[#5a9e8e]/60 animate-star-twinkle pointer-events-none`}
          style={{ top: p.top, left: p.left, animationDelay: `${(i * 0.12).toFixed(2)}s` }}
        />
      ))}
    </>
  );
}

// ─── Gradient Orbs (16) ────────────────────────────────────────────
export function GradientOrbs() {
  const orbs = [
    { top: "0%", left: "0%", size: "w-[256px] h-[256px]", bg: "from-[#5a9e8e]/25 to-transparent" },
    { top: "10%", right: "5%", size: "w-[320px] h-[320px]", bg: "from-[#7ECFBF]/20 to-transparent" },
    { top: "30%", left: "5%", size: "w-[384px] h-[384px]", bg: "from-[#D4F0EA]/30 to-transparent" },
    { top: "50%", right: "10%", size: "w-[320px] h-[320px]", bg: "from-[#DDEBF7]/20 to-transparent" },
    { top: "70%", left: "15%", size: "w-[256px] h-[256px]", bg: "from-[#5a9e8e]/25 to-transparent" },
    { top: "80%", right: "20%", size: "w-[288px] h-[288px]", bg: "from-[#7ECFBF]/20 to-transparent" },
    { top: "20%", left: "40%", size: "w-[352px] h-[352px]", bg: "from-[#D4F0EA]/25 to-transparent" },
    { top: "60%", left: "60%", size: "w-[256px] h-[256px]", bg: "from-[#DDEBF7]/20 to-transparent" },
    { top: "40%", left: "20%", size: "w-[320px] h-[320px]", bg: "from-[#5a9e8e]/20 to-transparent" },
    { top: "90%", left: "40%", size: "w-[288px] h-[288px]", bg: "from-[#7ECFBF]/25 to-transparent" },
    { top: "15%", left: "70%", size: "w-[256px] h-[256px]", bg: "from-[#D4F0EA]/20 to-transparent" },
    { top: "45%", left: "85%", size: "w-[320px] h-[320px]", bg: "from-[#5a9e8e]/20 to-transparent" },
    { top: "85%", left: "20%", size: "w-[384px] h-[384px]", bg: "from-[#DDEBF7]/25 to-transparent" },
    { top: "5%", left: "50%", size: "w-[288px] h-[288px]", bg: "from-[#D4F0EA]/20 to-transparent" },
    { top: "65%", left: "5%", size: "w-[256px] h-[256px]", bg: "from-[#5a9e8e]/20 to-transparent" },
    { top: "35%", left: "80%", size: "w-[320px] h-[320px]", bg: "from-[#7ECFBF]/25 to-transparent" },
  ];

  return (
    <>
      {orbs.map((orb, i) => (
        <div
          key={`orb-${i}`}
          className={`absolute ${orb.size} rounded-full bg-gradient-to-br ${orb.bg} blur-2xl animate-drift pointer-events-none`}
          style={{ top: orb.top, left: orb.left, right: orb.right, animationDelay: `${(i * 0.6).toFixed(2)}s` }}
        />
      ))}
    </>
  );
}

// ─── Floating Leaves (22) ──────────────────────────────────────────
export function FloatingLeaves() {
  const leaves = [
    { top: "8%", left: "12%", size: 26, color: "text-[#5a9e8e]/40", delay: "0s" },
    { top: "15%", left: "30%", size: 22, color: "text-[#7ECFBF]/35", delay: "0.5s" },
    { top: "22%", left: "50%", size: 24, color: "text-[#8cbfb0]/30", delay: "1s" },
    { top: "30%", left: "70%", size: 20, color: "text-[#5a9e8e]/35", delay: "1.5s" },
    { top: "38%", left: "85%", size: 28, color: "text-[#7ECFBF]/40", delay: "2s" },
    { top: "45%", left: "15%", size: 22, color: "text-[#8cbfb0]/30", delay: "0.3s" },
    { top: "52%", left: "35%", size: 26, color: "text-[#5a9e8e]/35", delay: "0.8s" },
    { top: "60%", left: "55%", size: 20, color: "text-[#7ECFBF]/40", delay: "1.3s" },
    { top: "68%", left: "75%", size: 24, color: "text-[#8cbfb0]/30", delay: "1.8s" },
    { top: "75%", left: "90%", size: 22, color: "text-[#5a9e8e]/35", delay: "2.3s" },
    { top: "82%", left: "10%", size: 28, color: "text-[#7ECFBF]/30", delay: "0.6s" },
    { top: "88%", left: "30%", size: 20, color: "text-[#8cbfb0]/35", delay: "1.1s" },
    { top: "92%", left: "50%", size: 26, color: "text-[#5a9e8e]/40", delay: "1.6s" },
    { top: "12%", left: "65%", size: 24, color: "text-[#7ECFBF]/35", delay: "2.1s" },
    { top: "25%", left: "80%", size: 22, color: "text-[#8cbfb0]/30", delay: "2.6s" },
    { top: "42%", left: "5%", size: 28, color: "text-[#5a9e8e]/35", delay: "0.9s" },
  ];

  return (
    <>
      {leaves.map((leaf, i) => (
        <div
          key={`leaf-${i}`}
          className={`absolute ${leaf.color} animate-soft-float pointer-events-none`}
          style={{ top: leaf.top, left: leaf.left, animationDelay: leaf.delay }}
        >
          <Leaf size={leaf.size} />
        </div>
      ))}
    </>
  );
}

// ─── Decorative Stars (24) ─────────────────────────────────────────
export function DecorativeStars() {
  const stars = [
    { top: "10%", left: "20%", size: 14, color: "text-[#5a9e8e]/55", delay: "0s" },
    { top: "18%", right: "15%", size: 10, color: "text-[#7ECFBF]/45", delay: "0.4s" },
    { top: "25%", left: "45%", size: 12, color: "text-[#D4F0EA]/50", delay: "0.8s" },
    { top: "35%", right: "25%", size: 16, color: "text-[#5a9e8e]/40", delay: "1.2s" },
    { top: "42%", left: "15%", size: 10, color: "text-[#7ECFBF]/55", delay: "0.6s" },
    { top: "50%", right: "10%", size: 14, color: "text-[#D4F0EA]/45", delay: "1s" },
    { top: "58%", left: "35%", size: 12, color: "text-[#5a9e8e]/50", delay: "1.4s" },
    { top: "65%", right: "30%", size: 10, color: "text-[#7ECFBF]/40", delay: "0.2s" },
    { top: "72%", left: "25%", size: 16, color: "text-[#D4F0EA]/55", delay: "0.9s" },
    { top: "80%", right: "20%", size: 14, color: "text-[#5a9e8e]/45", delay: "1.6s" },
    { top: "88%", left: "40%", size: 12, color: "text-[#7ECFBF]/50", delay: "0.3s" },
    { top: "15%", right: "35%", size: 10, color: "text-[#D4F0EA]/40", delay: "1.8s" },
    { top: "30%", left: "70%", size: 14, color: "text-[#5a9e8e]/55", delay: "0.5s" },
    { top: "45%", left: "85%", size: 10, color: "text-[#7ECFBF]/45", delay: "1.3s" },
    { top: "60%", left: "55%", size: 12, color: "text-[#D4F0EA]/50", delay: "0.7s" },
    { top: "75%", right: "40%", size: 16, color: "text-[#5a9e8e]/40", delay: "1.5s" },
    { top: "20%", left: "90%", size: 10, color: "text-[#7ECFBF]/55", delay: "0.1s" },
    { top: "55%", left: "5%", size: 14, color: "text-[#D4F0EA]/45", delay: "1.1s" },
    { top: "90%", right: "45%", size: 12, color: "text-[#5a9e8e]/50", delay: "0.8s" },
    { top: "8%", left: "60%", size: 10, color: "text-[#7ECFBF]/40", delay: "1.7s" },
    { top: "38%", right: "5%", size: 14, color: "text-[#D4F0EA]/55", delay: "0.4s" },
    { top: "70%", left: "10%", size: 12, color: "text-[#5a9e8e]/45", delay: "1.9s" },
    { top: "85%", left: "75%", size: 10, color: "text-[#7ECFBF]/50", delay: "0.2s" },
    { top: "5%", right: "50%", size: 16, color: "text-[#D4F0EA]/40", delay: "1.2s" },
  ];

  return (
    <>
      {stars.map((star, i) => (
        <div
          key={`star-${i}`}
          className={`absolute ${star.color} animate-star-twinkle pointer-events-none`}
          style={{ top: star.top, left: star.left, right: star.right, animationDelay: star.delay }}
        >
          <Star size={star.size} />
        </div>
      ))}
    </>
  );
}

// ─── Floating Feature Icons (20) ───────────────────────────────────
export function FloatingFeatureIcons() {
  const icons = [
    { top: "12%", left: "25%", Icon: Target, size: 20, color: "text-[#5a9e8e]/28", delay: "0s" },
    { top: "20%", right: "20%", Icon: BookOpen, size: 22, color: "text-[#7ECFBF]/25", delay: "0.5s" },
    { top: "28%", left: "50%", Icon: Compass, size: 18, color: "text-[#8cbfb0]/28", delay: "1s" },
    { top: "35%", right: "15%", Icon: Zap, size: 20, color: "text-[#5a9e8e]/25", delay: "1.5s" },
    { top: "42%", left: "15%", Icon: Rocket, size: 18, color: "text-[#7ECFBF]/28", delay: "0.3s" },
    { top: "50%", right: "30%", Icon: MessageCircle, size: 22, color: "text-[#8cbfb0]/25", delay: "0.8s" },
    { top: "58%", left: "35%", Icon: Lightbulb, size: 20, color: "text-[#5a9e8e]/28", delay: "1.3s" },
    { top: "65%", right: "25%", Icon: Briefcase, size: 18, color: "text-[#7ECFBF]/25", delay: "1.8s" },
    { top: "72%", left: "20%", Icon: GraduationCap, size: 22, color: "text-[#8cbfb0]/28", delay: "0.6s" },
    { top: "80%", right: "15%", Icon: Globe, size: 20, color: "text-[#5a9e8e]/25", delay: "1.1s" },
    { top: "88%", left: "45%", Icon: Award, size: 18, color: "text-[#7ECFBF]/28", delay: "1.6s" },
    { top: "15%", right: "40%", Icon: Brain, size: 20, color: "text-[#8cbfb0]/25", delay: "0.4s" },
    { top: "32%", left: "80%", Icon: Wrench, size: 18, color: "text-[#5a9e8e]/28", delay: "0.9s" },
    { top: "48%", left: "55%", Icon: CircleDot, size: 22, color: "text-[#7ECFBF]/25", delay: "1.4s" },
    { top: "62%", right: "5%", Icon: Target, size: 20, color: "text-[#8cbfb0]/28", delay: "0.2s" },
    { top: "75%", left: "65%", Icon: BookOpen, size: 18, color: "text-[#5a9e8e]/25", delay: "1.7s" },
    { top: "90%", right: "35%", Icon: Compass, size: 20, color: "text-[#7ECFBF]/28", delay: "0.7s" },
    { top: "5%", left: "40%", Icon: Zap, size: 18, color: "text-[#8cbfb0]/25", delay: "1.2s" },
    { top: "55%", right: "45%", Icon: Rocket, size: 22, color: "text-[#5a9e8e]/28", delay: "0.5s" },
    { top: "95%", left: "30%", Icon: MessageCircle, size: 20, color: "text-[#7ECFBF]/25", delay: "1.9s" },
  ];

  return (
    <>
      {icons.map(({ Icon, ...rest }, i) => (
        <div
          key={`icon-${i}`}
          className={`absolute ${rest.color} animate-soft-float pointer-events-none`}
          style={{ top: rest.top, left: rest.left, right: rest.right, animationDelay: rest.delay }}
        >
          <Icon size={rest.size} />
        </div>
      ))}
    </>
  );
}
