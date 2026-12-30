"use client";

import { useRef, type ReactNode } from "react";
import { gsap } from "gsap";
import { useGSAP } from "@gsap/react";

import { MOTION, prefersReducedMotion } from "@/lib/motion";

gsap.registerPlugin(useGSAP);

const EMPTY_DEPS: unknown[] = [];

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** 大于 0 时以直接子元素为单位依次入场；默认整体入场 */
  stagger?: number;
  /** 指定后代选择器作为入场单元（例如列表里的 `li`），优先于 stagger 的子元素规则 */
  selector?: string;
  delay?: number;
  duration?: number;
  /** 入场位移（px），默认 8 */
  y?: number;
  /** 依赖变化时重播（例如结果区域重新生成） */
  deps?: unknown[];
}

/**
 * 轻量入场容器：GSAP `useGSAP` + `scope`，只动 `y` 与 `autoAlpha`。
 * 不写 CSS 初始隐藏态——无 JS 或 reduced-motion 时内容直接可见。
 */
export default function Reveal({
  children,
  className,
  stagger = 0,
  selector,
  delay = 0,
  duration = MOTION.base,
  y = MOTION.enterY,
  deps = EMPTY_DEPS,
}: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const root = ref.current;
      if (!root || prefersReducedMotion()) return;

      const targets: Element[] = selector
        ? Array.from(root.querySelectorAll(selector))
        : stagger > 0
          ? Array.from(root.children)
          : [root];
      if (targets.length === 0) return;

      // 超过 8 项不再逐个 stagger，整体一次入场
      const useStagger = (stagger > 0 || Boolean(selector)) && targets.length <= 8;

      gsap.fromTo(
        targets,
        { autoAlpha: 0, y },
        {
          autoAlpha: 1,
          y: 0,
          duration,
          ease: MOTION.ease,
          delay,
          stagger: useStagger ? Math.min(stagger, MOTION.stagger) : 0,
          clearProps: "transform,opacity,visibility",
        },
      );
    },
    { scope: ref, dependencies: deps, revertOnUpdate: true },
  );

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
