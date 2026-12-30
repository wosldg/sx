/**
 * 统一动效常量（立足「柔雾蓝 × 推导感」设计语言）。
 *
 * 约定：
 * - 只动 transform / opacity（GSAP 的 `autoAlpha`、`y`、`strokeDashoffset` 均满足）；
 * - 教师工作台以 150–250ms 为主，学生端允许一次轻柔反馈；
 * - `prefers-reduced-motion` 下所有组件都必须直接呈现最终状态。
 */
export const MOTION = {
  /** 微反馈：状态标签、勾选、悬停 */
  fast: 0.16,
  /** 常规入场 */
  base: 0.22,
  /** 区域级入场（登录页 / 空状态） */
  slow: 0.32,
  /** 列表依次入场间隔（上限 40ms，避免拖沓） */
  stagger: 0.035,
  /** 入场位移（px） */
  enterY: 8,
  /** 汇总数字滚动时长 */
  count: 0.7,
  /** 推导线循环绘制时长 */
  derive: 1.15,
  /** 阶段文案轮换间隔（秒） */
  stageHold: 1.4,
  /** 扫描线周期（秒） */
  scan: 1.4,
  ease: "power2.out",
} as const;

/** 读取系统「减少动态效果」偏好；SSR / 测试环境返回 false。 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
