"use client";

import { useRef } from "react";
import { gsap } from "gsap";
import { useGSAP } from "@gsap/react";

import { MOTION, prefersReducedMotion } from "@/lib/motion";

gsap.registerPlugin(useGSAP);

interface CountUpProps {
  value: number;
  /** 小数位数，默认 0 */
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  delay?: number;
  className?: string;
  /** 无动画或读屏时使用的完整文案；默认「前缀+数值+后缀」 */
  ariaLabel?: string;
}

function formatNumber(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return "0";
  return value.toFixed(decimals);
}

/**
 * 汇总数字滚动：GSAP 补间对象写 `textContent`，`tabular-nums` 防跳动。
 * 首屏渲染就是最终值（SSR / 无 JS 可见），挂载后再从 0 滚到目标值。
 * 只在首屏 / 汇总卡使用，表格内逐行数字不要用。
 */
export default function CountUp({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  duration = MOTION.count,
  delay = 0,
  className,
  ariaLabel,
}: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const previousRef = useRef(0);

  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;

      const finalText = `${prefix}${formatNumber(value, decimals)}${suffix}`;
      if (prefersReducedMotion()) {
        el.textContent = finalText;
        previousRef.current = value;
        return;
      }

      const proxy = { current: previousRef.current };
      const render = () => {
        el.textContent = `${prefix}${formatNumber(proxy.current, decimals)}${suffix}`;
      };
      // 不在此处把 DOM 立即写成 0：保持 SSR 的最终值，等 GSAP 首帧真正开始再接管，
      // 这样脚本/动画被拦截时也不会停在「0」。
      gsap.to(proxy, {
        current: value,
        duration,
        delay,
        ease: MOTION.ease,
        onUpdate: render,
        onComplete: () => {
          el.textContent = finalText;
          previousRef.current = value;
        },
      });
    },
    { scope: ref, dependencies: [value, decimals, prefix, suffix, duration, delay] },
  );

  const text = `${prefix}${formatNumber(value, decimals)}${suffix}`;

  return (
    <span
      ref={ref}
      className={`tabular-nums${className ? ` ${className}` : ""}`}
      aria-label={ariaLabel}
    >
      {text}
    </span>
  );
}
