"use client";

import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { useGSAP } from "@gsap/react";

import { MOTION, prefersReducedMotion } from "@/lib/motion";

gsap.registerPlugin(useGSAP);

/** 一条先缓后陡再收尾的曲线，呼应「推导」的手感 */
const CURVE_PATH = "M2 26 C 20 26, 22 10, 40 14 C 56 18, 60 30, 78 28 C 94 26, 98 6, 118 8";

interface DerivationLoaderProps {
  /** 阶段文案；传入多个时按 1.4s 轮换 */
  stages?: string[];
  /** 单一文案（未传 stages 时使用） */
  label?: string;
  className?: string;
  /** 紧凑模式：更小的曲线，用于表单 / 按钮附近 */
  compact?: boolean;
}

/**
 * 「推导线」加载语汇：SVG 曲线循环绘制 + 阶段文案。
 * 组卷、教案、诊断三处共用，替代散落的「加载中…」纯文字。
 * reduced-motion 下曲线静态呈现，文案不再轮换。
 */
export default function DerivationLoader({
  stages,
  label,
  className,
  compact = false,
}: DerivationLoaderProps) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const [stageIndex, setStageIndex] = useState(0);

  const stageList = stages && stages.length > 0 ? stages : [];
  const currentLabel = stageList.length > 0 ? stageList[stageIndex % stageList.length] : (label ?? "正在生成，请稍候");

  useGSAP(
    () => {
      const path = pathRef.current;
      const dot = dotRef.current;
      if (!path || !dot) return;

      if (prefersReducedMotion()) {
        gsap.set(path, { strokeDashoffset: 0, autoAlpha: 1 });
        gsap.set(dot, { autoAlpha: 1, scale: 1, transformOrigin: "50% 50%" });
        return;
      }

      const tl = gsap.timeline({ repeat: -1, repeatDelay: 0 });
      tl.set(path, { strokeDashoffset: 1, autoAlpha: 1 })
        .set(dot, { autoAlpha: 0, scale: 0.5, transformOrigin: "50% 50%" })
        .to(path, { strokeDashoffset: 0, duration: MOTION.derive, ease: "power1.inOut" }, 0)
        .to(dot, { autoAlpha: 1, scale: 1, duration: 0.2, ease: MOTION.ease }, MOTION.derive - 0.18)
        .to([path, dot], { autoAlpha: 0, duration: 0.18, ease: "power1.in" }, `+=${MOTION.stageHold - MOTION.derive - 0.1}`);
    },
    { scope: rootRef },
  );

  useEffect(() => {
    if (stageList.length <= 1 || prefersReducedMotion()) return;
    const timer = window.setInterval(() => {
      setStageIndex((index) => (index + 1) % stageList.length);
    }, MOTION.stageHold * 1000);
    return () => window.clearInterval(timer);
  }, [stageList.length]);

  const width = compact ? 84 : 120;
  const height = compact ? 26 : 36;

  return (
    <span
      ref={rootRef}
      role="status"
      className={`inline-flex items-center gap-2 align-middle${className ? ` ${className}` : ""}`}
    >
      <svg
        width={width}
        height={height}
        viewBox="0 0 120 36"
        fill="none"
        overflow="visible"
        aria-hidden="true"
        className="shrink-0"
      >
        <line x1="2" y1="32" x2="118" y2="32" stroke="#E1EAF6" strokeWidth="1" strokeDasharray="2 4" />
        <path
          ref={pathRef}
          d={CURVE_PATH}
          stroke="#3E72BE"
          strokeWidth="1.8"
          strokeLinecap="round"
          pathLength={1}
          strokeDasharray={1}
          strokeDashoffset={1}
        />
        <circle ref={dotRef} cx="118" cy="8" r="2.6" fill="#3E72BE" />
      </svg>
      <span className="relative inline-flex h-[1.5em] items-center overflow-hidden text-xs text-[#5B7496]">
        <span key={currentLabel} aria-hidden="true" className="animate-msg-in whitespace-nowrap">
          {currentLabel}
        </span>
      </span>
      <span className="sr-only">{stageList[0] ?? label ?? "正在生成，请稍候"}</span>
    </span>
  );
}
