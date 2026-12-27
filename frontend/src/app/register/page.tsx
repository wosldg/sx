"use client";

import { useRef, useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Sparkles, Star, Leaf, Target, BookOpen, Compass, Zap, Rocket, MessageCircle, Lightbulb, Briefcase, GraduationCap, Globe, Award, Brain, Wrench, CircleDot } from "lucide-react";

import { useAuthStore } from "@/stores/auth-store";

// ─── Star Particles (60+) ──────────────────────────────────────────
function StarParticles() {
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
function GradientOrbs() {
  const orbs = [
    { top: "0%", left: "0%", size: "w-[256px] h-[256px]", bg: "from-[#5a9e8e]/25 to-transparent", delay: "0s" },
    { top: "10%", right: "5%", size: "w-[320px] h-[320px]", bg: "from-[#7ECFBF]/20 to-transparent", delay: "1s" },
    { top: "30%", left: "5%", size: "w-[384px] h-[384px]", bg: "from-[#D4F0EA]/30 to-transparent", delay: "2s" },
    { top: "50%", right: "10%", size: "w-[320px] h-[320px]", bg: "from-[#DDEBF7]/20 to-transparent", delay: "3s" },
    { top: "70%", left: "15%", size: "w-[256px] h-[256px]", bg: "from-[#5a9e8e]/25 to-transparent", delay: "0.5s" },
    { top: "80%", right: "20%", size: "w-[288px] h-[288px]", bg: "from-[#7ECFBF]/20 to-transparent", delay: "1.5s" },
    { top: "20%", left: "40%", size: "w-[352px] h-[352px]", bg: "from-[#D4F0EA]/25 to-transparent", delay: "2.5s" },
    { top: "60%", left: "60%", size: "w-[256px] h-[256px]", bg: "from-[#DDEBF7]/20 to-transparent", delay: "3.5s" },
    { top: "40%", left: "20%", size: "w-[320px] h-[320px]", bg: "from-[#5a9e8e]/20 to-transparent", delay: "0.8s" },
    { top: "90%", left: "40%", size: "w-[288px] h-[288px]", bg: "from-[#7ECFBF]/25 to-transparent", delay: "1.8s" },
    { top: "15%", left: "70%", size: "w-[256px] h-[256px]", bg: "from-[#D4F0EA]/20 to-transparent", delay: "2.8s" },
    { top: "45%", left: "85%", size: "w-[320px] h-[320px]", bg: "from-[#5a9e8e]/20 to-transparent", delay: "3.8s" },
    { top: "85%", left: "20%", size: "w-[384px] h-[384px]", bg: "from-[#DDEBF7]/25 to-transparent", delay: "0.3s" },
    { top: "5%", left: "50%", size: "w-[288px] h-[288px]", bg: "from-[#D4F0EA]/20 to-transparent", delay: "1.3s" },
    { top: "65%", left: "5%", size: "w-[256px] h-[256px]", bg: "from-[#5a9e8e]/20 to-transparent", delay: "2.3s" },
    { top: "35%", left: "80%", size: "w-[320px] h-[320px]", bg: "from-[#7ECFBF]/25 to-transparent", delay: "3.3s" },
  ];

  return (
    <>
      {orbs.map((orb, i) => (
        <div
          key={`orb-${i}`}
          className={`absolute ${orb.size} rounded-full bg-gradient-to-br ${orb.bg} blur-2xl animate-drift pointer-events-none`}
          style={{ top: orb.top, left: orb.left, right: orb.right, animationDelay: orb.delay }}
        />
      ))}
    </>
  );
}

// ─── Floating Leaves (22) ──────────────────────────────────────────
function FloatingLeaves() {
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
    { top: "55%", left: "25%", size: 20, color: "text-[#7ECFBF]/40", delay: "1.4s" },
    { top: "65%", left: "45%", size: 24, color: "text-[#8cbfb0]/30", delay: "1.9s" },
    { top: "78%", left: "65%", size: 22, color: "text-[#5a9e8e]/35", delay: "2.4s" },
    { top: "85%", left: "85%", size: 26, color: "text-[#7ECFBF]/30", delay: "0.7s" },
    { top: "35%", left: "95%", size: 20, color: "text-[#8cbfb0]/35", delay: "1.2s" },
    { top: "95%", left: "40%", size: 24, color: "text-[#5a9e8e]/40", delay: "1.7s" },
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
function DecorativeStars() {
  const stars = [
    { top: "5%", left: "20%", size: 22, color: "text-[#5a9e8e]/50", type: "star", delay: "0s" },
    { top: "18%", left: "40%", size: 18, color: "text-[#7ECFBF]/45", type: "sparkles", delay: "0.5s" },
    { top: "28%", left: "60%", size: 20, color: "text-[#5a9e8e]/55", type: "star", delay: "1s" },
    { top: "35%", left: "80%", size: 16, color: "text-[#7ECFBF]/40", type: "sparkles", delay: "1.5s" },
    { top: "42%", left: "10%", size: 22, color: "text-[#5a9e8e]/50", type: "star", delay: "2s" },
    { top: "50%", left: "30%", size: 18, color: "text-[#7ECFBF]/45", type: "sparkles", delay: "0.3s" },
    { top: "58%", left: "50%", size: 20, color: "text-[#5a9e8e]/55", type: "star", delay: "0.8s" },
    { top: "65%", left: "70%", size: 16, color: "text-[#7ECFBF]/40", type: "sparkles", delay: "1.3s" },
    { top: "72%", left: "90%", size: 22, color: "text-[#5a9e8e]/50", type: "star", delay: "1.8s" },
    { top: "80%", left: "5%", size: 18, color: "text-[#7ECFBF]/45", type: "sparkles", delay: "2.3s" },
    { top: "88%", left: "25%", size: 20, color: "text-[#5a9e8e]/55", type: "star", delay: "0.6s" },
    { top: "95%", left: "45%", size: 16, color: "text-[#7ECFBF]/40", type: "sparkles", delay: "1.1s" },
    { top: "10%", left: "55%", size: 22, color: "text-[#5a9e8e]/50", type: "sparkles", delay: "1.6s" },
    { top: "20%", left: "75%", size: 18, color: "text-[#7ECFBF]/45", type: "star", delay: "2.1s" },
    { top: "32%", left: "95%", size: 20, color: "text-[#5a9e8e]/55", type: "sparkles", delay: "0.4s" },
    { top: "48%", left: "15%", size: 16, color: "text-[#7ECFBF]/40", type: "star", delay: "0.9s" },
    { top: "62%", left: "35%", size: 22, color: "text-[#5a9e8e]/50", type: "sparkles", delay: "1.4s" },
    { top: "75%", left: "55%", size: 18, color: "text-[#7ECFBF]/45", type: "star", delay: "1.9s" },
    { top: "85%", left: "75%", size: 20, color: "text-[#5a9e8e]/55", type: "sparkles", delay: "2.4s" },
    { top: "92%", left: "95%", size: 16, color: "text-[#7ECFBF]/40", type: "star", delay: "0.7s" },
    { top: "8%", left: "88%", size: 22, color: "text-[#5a9e8e]/50", type: "star", delay: "1.2s" },
    { top: "40%", left: "2%", size: 18, color: "text-[#7ECFBF]/45", type: "sparkles", delay: "1.7s" },
    { top: "55%", left: "68%", size: 20, color: "text-[#5a9e8e]/55", type: "star", delay: "2.2s" },
    { top: "70%", left: "88%", size: 16, color: "text-[#7ECFBF]/40", type: "sparkles", delay: "2.7s" },
  ];

  return (
    <>
      {stars.map((star, i) => (
        <div
          key={`star-${i}`}
          className={`absolute ${star.color} animate-star-twinkle pointer-events-none`}
          style={{ top: star.top, left: star.left, animationDelay: star.delay }}
        >
          {star.type === "star" ? <Star size={star.size} /> : <Sparkles size={star.size} />}
        </div>
      ))}
    </>
  );
}

// ─── Floating Feature Icons (20+) ─────────────────────────────────
function FloatingFeatureIcons() {
  const icons = [
    { top: "10%", left: "25%", icon: <Target size={20} />, color: "text-[#5a9e8e]/28", delay: "0s" },
    { top: "20%", left: "45%", icon: <Rocket size={18} />, color: "text-[#7ECFBF]/25", delay: "0.5s" },
    { top: "30%", left: "65%", icon: <MessageCircle size={20} />, color: "text-[#8cbfb0]/28", delay: "1s" },
    { top: "40%", left: "85%", icon: <Sparkles size={22} />, color: "text-[#5a9e8e]/25", delay: "1.5s" },
    { top: "50%", left: "15%", icon: <BookOpen size={20} />, color: "text-[#7ECFBF]/28", delay: "0.3s" },
    { top: "60%", left: "35%", icon: <Compass size={22} />, color: "text-[#8cbfb0]/25", delay: "0.8s" },
    { top: "70%", left: "55%", icon: <Zap size={18} />, color: "text-[#5a9e8e]/28", delay: "1.3s" },
    { top: "80%", left: "75%", icon: <Lightbulb size={20} />, color: "text-[#7ECFBF]/25", delay: "1.8s" },
    { top: "15%", left: "70%", icon: <Briefcase size={22} />, color: "text-[#8cbfb0]/28", delay: "2.3s" },
    { top: "25%", left: "88%", icon: <GraduationCap size={18} />, color: "text-[#5a9e8e]/25", delay: "0.6s" },
    { top: "35%", left: "5%", icon: <Globe size={20} />, color: "text-[#7ECFBF]/28", delay: "1.1s" },
    { top: "45%", left: "28%", icon: <Award size={22} />, color: "text-[#8cbfb0]/25", delay: "1.6s" },
    { top: "55%", left: "48%", icon: <Brain size={18} />, color: "text-[#5a9e8e]/28", delay: "2.1s" },
    { top: "65%", left: "68%", icon: <Wrench size={20} />, color: "text-[#7ECFBF]/25", delay: "0.4s" },
    { top: "78%", left: "8%", icon: <Target size={22} />, color: "text-[#8cbfb0]/28", delay: "0.9s" },
    { top: "85%", left: "28%", icon: <Rocket size={18} />, color: "text-[#5a9e8e]/25", delay: "1.4s" },
    { top: "90%", left: "48%", icon: <MessageCircle size={20} />, color: "text-[#7ECFBF]/28", delay: "1.9s" },
    { top: "12%", left: "82%", icon: <Sparkles size={22} />, color: "text-[#8cbfb0]/25", delay: "2.4s" },
    { top: "38%", left: "12%", icon: <BookOpen size={18} />, color: "text-[#5a9e8e]/28", delay: "2.7s" },
    { top: "62%", left: "92%", icon: <Compass size={20} />, color: "text-[#7ECFBF]/25", delay: "3s" },
  ];

  return (
    <>
      {icons.map((item, i) => (
        <div
          key={`ficon-${i}`}
          className={`absolute ${item.color} animate-soft-float pointer-events-none`}
          style={{ top: item.top, left: item.left, animationDelay: item.delay }}
        >
          {item.icon}
        </div>
      ))}
    </>
  );
}

// ─── Geometric Shapes (18) ─────────────────────────────────────────
function GeometricShapes() {
  const shapes = [
    { top: "8%", left: "15%", size: "w-[20px] h-[20px]", rotation: "rotate-12", color: "border-[#5a9e8e]/20", anim: "animate-drift", delay: "0s" },
    { top: "18%", left: "35%", size: "w-[24px] h-[24px]", rotation: "rotate-24", color: "border-[#7ECFBF]/25", anim: "animate-float", delay: "0.5s" },
    { top: "28%", left: "55%", size: "w-[20px] h-[20px]", rotation: "rotate-36", color: "border-[#D4F0EA]/30", anim: "animate-drift", delay: "1s" },
    { top: "38%", left: "75%", size: "w-[28px] h-[28px]", rotation: "rotate-48", color: "border-[#5a9e8e]/18", anim: "animate-float", delay: "1.5s" },
    { top: "48%", left: "95%", size: "w-[24px] h-[24px]", rotation: "rotate-12", color: "border-[#7ECFBF]/25", anim: "animate-drift", delay: "2s" },
    { top: "58%", left: "12%", size: "w-[20px] h-[20px]", rotation: "rotate-60", color: "border-[#D4F0EA]/30", anim: "animate-float", delay: "0.3s" },
    { top: "68%", left: "32%", size: "w-[28px] h-[28px]", rotation: "rotate-24", color: "border-[#5a9e8e]/20", anim: "animate-drift", delay: "0.8s" },
    { top: "78%", left: "52%", size: "w-[24px] h-[24px]", rotation: "rotate-36", color: "border-[#7ECFBF]/25", anim: "animate-float", delay: "1.3s" },
    { top: "88%", left: "72%", size: "w-[20px] h-[20px]", rotation: "rotate-48", color: "border-[#D4F0EA]/30", anim: "animate-drift", delay: "1.8s" },
    { top: "12%", left: "62%", size: "w-[28px] h-[28px]", rotation: "rotate-12", color: "border-[#5a9e8e]/18", anim: "animate-float", delay: "2.3s" },
    { top: "22%", left: "82%", size: "w-[24px] h-[24px]", rotation: "rotate-60", color: "border-[#7ECFBF]/25", anim: "animate-drift", delay: "0.6s" },
    { top: "32%", left: "2%", size: "w-[20px] h-[20px]", rotation: "rotate-24", color: "border-[#D4F0EA]/30", anim: "animate-float", delay: "1.1s" },
    { top: "52%", left: "22%", size: "w-[28px] h-[28px]", rotation: "rotate-36", color: "border-[#5a9e8e]/20", anim: "animate-drift", delay: "1.6s" },
    { top: "72%", left: "42%", size: "w-[24px] h-[24px]", rotation: "rotate-48", color: "border-[#7ECFBF]/25", anim: "animate-float", delay: "2.1s" },
    { top: "92%", left: "62%", size: "w-[20px] h-[20px]", rotation: "rotate-12", color: "border-[#D4F0EA]/30", anim: "animate-drift", delay: "2.6s" },
    { top: "15%", left: "48%", size: "w-[28px] h-[28px]", rotation: "rotate-60", color: "border-[#5a9e8e]/18", anim: "animate-float", delay: "0.4s" },
    { top: "42%", left: "78%", size: "w-[24px] h-[24px]", rotation: "rotate-24", color: "border-[#7ECFBF]/25", anim: "animate-drift", delay: "0.9s" },
    { top: "65%", left: "88%", size: "w-[20px] h-[20px]", rotation: "rotate-36", color: "border-[#D4F0EA]/30", anim: "animate-float", delay: "1.4s" },
  ];

  return (
    <>
      {shapes.map((shape, i) => (
        <div
          key={`geo-${i}`}
          className={`absolute ${shape.size} ${shape.rotation} ${shape.color} border ${shape.anim} pointer-events-none`}
          style={{ top: shape.top, left: shape.left, animationDelay: shape.delay }}
        />
      ))}
    </>
  );
}

// ─── Wave SVGs ─────────────────────────────────────────────────────
function WaveDecorations() {
  return (
    <>
      <svg className="absolute bottom-0 left-0 w-full h-32 text-[#5a9e8e]/5 pointer-events-none" viewBox="0 0 1440 120" preserveAspectRatio="none">
        <path fill="currentColor" d="M0,80 C240,120 480,40 720,80 C960,120 1200,40 1440,80 L1440,120 L0,120 Z" />
      </svg>
      <svg className="absolute bottom-0 left-0 w-full h-20 text-[#7ECFBF]/3 pointer-events-none" viewBox="0 0 1440 80" preserveAspectRatio="none">
        <path fill="currentColor" d="M0,60 C360,80 720,20 1080,60 C1260,80 1360,40 1440,60 L1440,80 L0,80 Z" />
      </svg>
      <svg className="absolute top-0 left-0 w-full h-20 text-[#5a9e8e]/3 pointer-events-none" viewBox="0 0 1440 80" preserveAspectRatio="none">
        <path fill="currentColor" d="M0,40 C360,80 720,0 1080,40 C1260,60 1360,20 1440,40 L1440,0 L0,0 Z" />
      </svg>
      <svg className="absolute top-1/2 left-0 w-full h-16 text-[#D4F0EA]/4 pointer-events-none -translate-y-1/2" viewBox="0 0 1440 64" preserveAspectRatio="none">
        <path fill="currentColor" d="M0,32 C360,64 720,0 1080,32 C1260,48 1360,16 1440,32 L1440,64 L0,64 Z" />
      </svg>
    </>
  );
}

// ─── Mesh Lines ────────────────────────────────────────────────────
function MeshLines() {
  return (
    <svg className="absolute inset-0 w-full h-full opacity-5 pointer-events-none">
      <defs>
        <pattern id="mesh" x="0" y="0" width="100" height="100" patternUnits="userSpaceOnUse">
          <path d="M 0 0 L 100 100 M -20 20 L 20 -20 M 80 120 L 120 80" stroke="currentColor" strokeWidth="0.5" fill="none" className="text-[#5a9e8e]" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#mesh)" />
    </svg>
  );
}

// ─── Right Edge Column ─────────────────────────────────────────────
function RightEdgeColumn() {
  return (
    <div className="absolute right-0 top-0 bottom-0 w-48 z-5 pointer-events-none">
      <div className="w-px h-full bg-gradient-to-b from-transparent via-[#5a9e8e]/10 to-transparent ml-8" />
      <div className="w-px h-32 bg-gradient-to-b from-transparent via-[#7ECFBF]/15 to-transparent ml-16" />
    </div>
  );
}

// ─── Mascot Display ────────────────────────────────────────────────
function MascotDisplay() {
  return (
    <div className="relative w-[800px] h-[800px] flex items-center justify-center" style={{ marginTop: "-140px", marginBottom: "-30px" }}>
      {/* Center Glow */}
      <div className="absolute w-[600px] h-[600px] rounded-full bg-gradient-to-br from-[#D4F0EA]/25 to-transparent animate-pulse pointer-events-none" />
      
      {/* Mascot Image */}
      <div className="relative w-[500px] h-[500px] animate-float">
        <img
          src="/mascot.png"
          alt="引路伙伴·小星"
          className="w-full h-full object-contain"
          style={{
            clipPath: "circle(50% at 50% 50%)",
            maskImage: "radial-gradient(circle at center, black 30%, transparent 65%)",
            WebkitMaskImage: "radial-gradient(circle at center, black 30%, transparent 65%)",
          }}
        />
      </div>
      
      {/* Orbit Rings */}
      <div className="absolute w-[580px] h-[580px] rounded-full border border-[#5a9e8e]/30 animate-spin pointer-events-none" style={{ animationDuration: "20s", transformOrigin: "center center" }}>
        <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-[#7ECFBF]/60" />
      </div>
      <div className="absolute w-[640px] h-[640px] rounded-full border border-dashed border-[#7ECFBF]/25 animate-spin pointer-events-none" style={{ animationDuration: "30s", animationDirection: "reverse", transformOrigin: "center center" }}>
        <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-[#5a9e8e]/40" />
        <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 w-2 h-2 rounded-full bg-[#5a9e8e]/40" />
      </div>
      <div className="absolute w-[700px] h-[700px] rounded-full border border-[#D4F0EA]/20 animate-spin pointer-events-none" style={{ animationDuration: "40s", transformOrigin: "center center" }}>
        <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-[#D4F0EA]/50" />
        <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 w-2 h-2 rounded-full bg-[#D4F0EA]/50" />
      </div>
    </div>
  );
}

// ─── Main Register Page ────────────────────────────────────────────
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

  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = `
      @keyframes star-twinkle {
        0%, 100% { opacity: 0.3; transform: scale(0.8); }
        50% { opacity: 1; transform: scale(1.2); }
      }
      @keyframes soft-float {
        0%, 100% { transform: translateY(0) rotate(0deg); }
        50% { transform: translateY(-12px) rotate(2deg); }
      }
      @keyframes drift {
        0%, 100% { transform: translateX(0); }
        50% { transform: translateX(20px); }
      }
      @keyframes float {
        0%, 100% { transform: translateY(0); }
        50% { transform: translateY(-8px); }
      }
      @keyframes pulse {
        0%, 100% { opacity: 0.25; }
        50% { opacity: 0.45; }
      }
    `;
    document.head.appendChild(style);
    return () => { document.head.removeChild(style); };
  }, []);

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
      {/* Section A: Brand Visual Layer */}
      <section className="hidden lg:flex w-[55%] bg-gradient-to-br from-[#e8f5f1] via-[#f5f7f3] to-[#faf8f4] relative overflow-hidden">
        {/* Decorative Layers */}
        <div className="absolute inset-0">
          <StarParticles />
          <GradientOrbs />
          <FloatingLeaves />
          <DecorativeStars />
          <FloatingFeatureIcons />
          <GeometricShapes />
          <WaveDecorations />
          <MeshLines />
          <RightEdgeColumn />
        </div>

        {/* Brand Content */}
        <div className="relative z-10 flex flex-col items-center justify-center text-center w-full px-12">
          {/* Logo */}
          <div className="absolute top-6 left-8 flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#5ABAA7] to-[#7ECFBF] flex items-center justify-center shadow-lg ring-2 ring-white/60">
              <Sparkles size={28} className="text-white" />
            </div>
            <div className="text-left">
              <h1 className="text-xl font-bold text-[#25584B]">数学教学助手</h1>
              <p className="text-sm text-[#7A9A92]">高中数学教学辅助智能体</p>
            </div>
          </div>

          {/* Mascot */}
          <MascotDisplay />

          {/* Slogan */}
          <p className="text-sm text-[#3A6B5E] mb-1">高中数学教学辅助智能体</p>
          <h2 className="text-3xl font-bold text-[#25584B] leading-tight mb-3">
            让智能体助力数学教与学
          </h2>
          <p className="text-[#3A6B5E] leading-relaxed text-center max-w-md mx-auto mb-4">
            覆盖智能出题组卷、手写批改辅导、多课型教案生成与学情分析。
          </p>

          {/* Feature Pills */}
          <div className="flex items-center justify-center gap-4 flex-wrap">
            {[
              { icon: <Compass size={14} className="text-[#5a9e8e]" />, label: "智能出题组卷", bg: "bg-[#D4F0EA]" },
              { icon: <Sparkles size={14} className="text-[#5a9e8e]" />, label: "手写批改诊断", bg: "bg-[#D4F0EA]" },
              { icon: <BookOpen size={14} className="text-[#5a9e8e]" />, label: "启发式辅导", bg: "bg-[#D4F0EA]" },
              { icon: <Target size={14} className="text-[#5a9e8e]" />, label: "多课型教案", bg: "bg-[#D4F0EA]" },
            ].map((item) => (
              <div
                key={item.label}
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/60 border border-[#f0f4ef]/80 hover:bg-white/80 transition-colors"
              >
                <div className={`w-7 h-7 rounded-lg ${item.bg} flex items-center justify-center`}>
                  {item.icon}
                </div>
                <span className="text-sm text-[#3A6B5E]">{item.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section B: Form Interaction Layer */}
      <section className="flex-1 flex items-center justify-center p-8 bg-gradient-to-br from-[#faf8f4] via-[#f5f7f3] to-[#e8f5f1] relative">
        {/* Background Decorations */}
        <div className="absolute inset-0">
          {/* Gradient Orbs */}
          <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-bl from-[#D4F0EA]/20 to-transparent blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-80 h-80 bg-gradient-to-tr from-[#DDEBF7]/20 to-transparent blur-3xl pointer-events-none" />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 h-72 bg-gradient-to-br from-[#5a9e8e]/5 to-transparent blur-3xl pointer-events-none" />
          
          {/* Pulse Circles */}
          <div className="absolute top-20 right-20 w-32 h-32 rounded-full bg-[#D4F0EA]/40 animate-pulse pointer-events-none" />
          <div className="absolute bottom-28 left-20 w-28 h-28 rounded-full bg-[#DDEBF7]/40 animate-pulse pointer-events-none" style={{ animationDelay: "1s" }} />
          <div className="absolute top-32 left-32 w-20 h-20 rounded-full bg-[#5a9e8e]/8 animate-pulse pointer-events-none" style={{ animationDelay: "2s" }} />
          <div className="absolute bottom-20 right-32 w-24 h-24 rounded-full bg-[#7ECFBF]/25 animate-pulse pointer-events-none" style={{ animationDelay: "3s" }} />
          <div className="absolute top-1/3 right-16 w-16 h-16 rounded-full bg-[#D4F0EA]/35 animate-pulse pointer-events-none" style={{ animationDelay: "1.5s" }} />

          {/* Decorative Stars/Leaves */}
          <div className="absolute top-16 right-24 text-[#5a9e8e]/28 animate-star-twinkle pointer-events-none" style={{ animationDelay: "0.3s" }}><Star size={14} /></div>
          <div className="absolute top-44 right-48 text-[#7ECFBF]/22 animate-star-twinkle pointer-events-none" style={{ animationDelay: "1.2s" }}><Sparkles size={12} /></div>
          <div className="absolute bottom-36 left-28 text-[#5a9e8e]/25 animate-star-twinkle pointer-events-none" style={{ animationDelay: "2.5s" }}><Star size={10} /></div>
          <div className="absolute bottom-52 right-40 text-[#8cbfb0]/20 animate-soft-float pointer-events-none" style={{ animationDelay: "1.8s" }}><Leaf size={16} /></div>
          <div className="absolute top-64 left-36 text-[#5a9e8e]/22 animate-star-twinkle pointer-events-none" style={{ animationDelay: "0.8s" }}><Sparkles size={14} /></div>
          <div className="absolute bottom-24 right-24 text-[#7ECFBF]/25 animate-star-twinkle pointer-events-none" style={{ animationDelay: "1.8s" }}><Star size={12} /></div>
          <div className="absolute top-28 left-48 text-[#5a9e8e]/18 animate-soft-float pointer-events-none" style={{ animationDelay: "3.5s" }}><Leaf size={12} /></div>
          <div className="absolute bottom-40 left-44 text-[#D4F0EA]/50 animate-star-twinkle pointer-events-none" style={{ animationDelay: "2.2s" }}><Sparkles size={10} /></div>
          
          {/* Constellation Orbit Rings */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[620px] h-[620px] rounded-full border border-dashed border-[#5a9e8e]/12 animate-spin pointer-events-none" style={{ animationDuration: "20s", transformOrigin: "center center" }}>
            <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 text-[#5a9e8e]/30"><Star size={12} /></div>
            <div className="absolute top-1/2 right-0 translate-x-1/2 -translate-y-1/2 text-[#7ECFBF]/30"><Sparkles size={10} /></div>
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 text-[#8cbfb0]/30"><Leaf size={10} /></div>
            <div className="absolute top-1/2 left-0 -translate-x-1/2 -translate-y-1/2 text-[#5a9e8e]/30"><Star size={10} /></div>
          </div>
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] rounded-full border border-[#7ECFBF]/10 animate-spin pointer-events-none" style={{ animationDuration: "15s", animationDirection: "reverse", transformOrigin: "center center" }}>
            <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 text-[#7ECFBF]/30"><Sparkles size={10} /></div>
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 text-[#5a9e8e]/30"><Star size={10} /></div>
            <div className="absolute top-1/2 right-0 translate-x-1/2 -translate-y-1/2 text-[#8cbfb0]/30"><Leaf size={10} /></div>
          </div>
        </div>

        {/* Register Card */}
        <div className="w-full max-w-lg relative z-10">
          <div className="bg-white/90 backdrop-blur-xl rounded-[22px] shadow-[0_1px_3px_rgba(0,0,0,0.05)] border border-[#f0f4ef] p-10 relative overflow-hidden">
            {/* Top Gradient Line */}
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#5ABAA7] via-[#5a9e8e] to-[#7ECFBF]" />
            
            {/* Highlight Glow */}
            <div className="absolute -top-4 left-1/2 -translate-x-1/2 w-3/4 h-7 bg-gradient-to-r from-transparent via-[#5a9e8e]/25 to-transparent blur-md" />
            
            {/* Internal Decorative Glows */}
            <div className="absolute top-10 right-8 w-28 h-28 rounded-full bg-[#D4F0EA]/40 blur-2xl pointer-events-none" />
            <div className="absolute bottom-10 left-8 w-32 h-32 rounded-full bg-[#DDEBF7]/40 blur-2xl pointer-events-none" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-40 h-40 rounded-full bg-[#5a9e8e]/5 blur-3xl pointer-events-none" />

            {/* Title */}
            <div className="mb-10 relative z-10">
              <h2 className="text-3xl font-bold text-[#25584B]">创建账号</h2>
              <p className="text-lg text-[#7A9A92] mt-1">加入数学教学助手，开启智能教学</p>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-6 relative z-10" noValidate>
              {/* Role */}
              <div>
                <span className="block text-base font-semibold mb-2 text-[#3A6B5E]">身份</span>
                <div className="grid grid-cols-2 gap-3">
                  {([
                    { value: "student", label: "学生", desc: "错题辅导 · 错题本" },
                    { value: "teacher", label: "教师", desc: "出题组卷 · 批改 · 教案" },
                  ] as const).map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setRole(item.value)}
                      className={`rounded-xl border px-4 py-3 text-left transition-colors ${
                        role === item.value
                          ? "border-[#5a9e8e] bg-[#e8f5f1] text-[#25584B]"
                          : "border-[#e6ede8] bg-white text-[#3A6B5E] hover:bg-[#f5f7f3]"
                      }`}
                    >
                      <span className="block text-sm font-semibold">{item.label}</span>
                      <span className="block text-xs text-[#7A9A92] mt-0.5">{item.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Email */}
              <div>
                <label htmlFor="email" className="block text-base font-semibold mb-2 text-[#3A6B5E]">邮箱</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="请输入邮箱"
                  className="input-field text-base py-3"
                  aria-describedby={error ? "register-error" : undefined}
                />
              </div>

              {/* Username */}
              <div>
                <label htmlFor="username" className="block text-base font-semibold mb-2 text-[#3A6B5E]">用户名</label>
                <input
                  id="username"
                  name="username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="2–80 个字符"
                  className="input-field text-base py-3"
                  aria-describedby={error ? "register-error" : undefined}
                />
              </div>

              {/* Password */}
              <div>
                <label htmlFor="password" className="block text-base font-semibold mb-2 text-[#3A6B5E]">密码</label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="至少 8 个字符"
                    className="input-field text-base py-3 pr-12"
                    aria-describedby={error ? "register-error" : undefined}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-[#7A9A92]"
                    aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  >
                    {showPassword ? <EyeOff size={28} /> : <Eye size={28} />}
                  </button>
                </div>
              </div>

              {/* Confirmation */}
              <div>
                <label htmlFor="confirmation" className="block text-base font-semibold mb-2 text-[#3A6B5E]">确认密码</label>
                <input
                  id="confirmation"
                  type="password"
                  autoComplete="new-password"
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                  placeholder="请再次输入密码"
                  className="input-field text-base py-3"
                  aria-describedby={error ? "register-error" : undefined}
                />
              </div>

              {/* Error */}
              {error && (
                <p id="register-error" role="alert" className="p-3 rounded-lg bg-[#FDE8E0] text-sm text-[#C0563E]">
                  {error}
                </p>
              )}

              {/* Submit */}
              <button
                type="submit"
                disabled={loading}
                className="w-full button-primary text-lg py-4 disabled:opacity-70"
              >
                {loading ? "注册中…" : "注册"}
              </button>

              {/* Login Link */}
              <p className="text-center text-base text-[#7A9A92]">
                已有账号？
                <Link href="/login" className="text-[#5a9e8e] font-semibold hover:underline ml-1">
                  返回登录
                </Link>
              </p>
            </form>
          </div>

          {/* Bottom Hint */}
          <p className="mt-6 text-center text-xs text-[#7A9A92]">
            登录即表示同意我们的服务条款和隐私政策
          </p>
        </div>
      </section>
    </main>
  );
}
