"use client";

import { useRef } from "react";
import { gsap } from "gsap";
import { useGSAP } from "@gsap/react";

import { prefersReducedMotion } from "@/lib/motion";

gsap.registerPlugin(useGSAP);

/** 登录页签名瞬间：一条缓慢绘制的函数曲线（装饰层，读屏忽略）。 */
export default function AuthCurve() {
  const rootRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);

  useGSAP(
    () => {
      const path = pathRef.current;
      const dot = dotRef.current;
      if (!path || !dot) return;

      if (prefersReducedMotion()) {
        gsap.set(path, { strokeDashoffset: 0, autoAlpha: 1 });
        gsap.set(dot, { autoAlpha: 1 });
        return;
      }

      const tl = gsap.timeline({ delay: 0.15 });
      tl.fromTo(
        path,
        { strokeDashoffset: 1, autoAlpha: 0.9 },
        { strokeDashoffset: 0, autoAlpha: 0.9, duration: 1.7, ease: "power1.inOut" },
      ).fromTo(dot, { autoAlpha: 0, scale: 0.4 }, { autoAlpha: 1, scale: 1, duration: 0.28, ease: "power2.out" }, "-=0.12");
    },
    { scope: rootRef },
  );

  return (
    <div ref={rootRef} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 600 640"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <path
          ref={pathRef}
          d="M-20 560 C 120 560, 150 470, 235 410 C 320 350, 330 300, 380 210 C 430 120, 500 70, 626 36"
          stroke="#3E72BE"
          strokeOpacity="0.24"
          strokeWidth="1.4"
          strokeLinecap="round"
          pathLength={1}
          strokeDasharray={1}
          strokeDashoffset={0}
        />
        <circle ref={dotRef} cx="612" cy="41" r="3" fill="#86AEDB" fillOpacity="0.85" />
        <text x="520" y="86" fill="#3E72BE" fillOpacity="0.28" fontSize="13" fontStyle="italic" fontFamily="Georgia, 'Times New Roman', serif">
          f(x)
        </text>
      </svg>
    </div>
  );
}
