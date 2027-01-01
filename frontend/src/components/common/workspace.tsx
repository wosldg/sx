"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { clsx } from "clsx";

import CountUp from "@/components/motion/CountUp";
import Reveal from "@/components/motion/Reveal";

/* ==========================================================================
   工作台基础件：统一平铺蓝色语言，靠间距 / 字重 / 数据条区分层级。
   规则：无装饰性渐变与发光、单一主按钮、颜色不单独承载语义。
   ========================================================================== */

export interface KpiDelta {
  /** 变化量，正数为提升 */
  value: number;
  suffix?: string;
  label?: string;
}

interface KpiCardProps {
  label: string;
  value: number | string;
  unit?: string;
  decimals?: number;
  hint?: string;
  icon?: ReactNode;
  delta?: KpiDelta | null;
  /** 迷你趋势：真实数值序列，不足 2 个点不渲染 */
  spark?: number[];
  tone?: "default" | "primary" | "warning" | "danger";
  className?: string;
}

const TONE_TEXT: Record<NonNullable<KpiCardProps["tone"]>, string> = {
  default: "text-[#2B527F]",
  primary: "text-[#3E72BE]",
  warning: "text-[#A66A12]",
  danger: "text-[#C4463E]",
};

function Sparkline({ points }: { points: number[] }) {
  if (!points || points.length < 2) return null;
  const width = 88;
  const height = 28;
  const pad = 3;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const coords = points.map((v, i) => {
    const x = pad + (i / (points.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / range) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${pad},${height - pad} ${line} ${width - pad},${height - pad}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 text-[#3E72BE]"
      aria-hidden="true"
      focusable="false"
    >
      <polygon points={area} fill="currentColor" opacity="0.1" />
      <polyline
        points={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={coords[coords.length - 1][0]} cy={coords[coords.length - 1][1]} r="2.2" fill="currentColor" />
    </svg>
  );
}

export function KpiCard({
  label,
  value,
  unit,
  decimals = 0,
  hint,
  icon,
  delta,
  spark,
  tone = "default",
  className,
}: KpiCardProps) {
  const DeltaIcon = !delta ? null : delta.value > 0 ? TrendingUp : delta.value < 0 ? TrendingDown : Minus;
  const deltaTone = !delta || delta.value === 0 ? "text-[#5B7496]" : delta.value > 0 ? "text-[#2E7D5B]" : "text-[#C4463E]";

  return (
    <div className={clsx("panel flex flex-col gap-2 p-4", className)}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-[#5B7496]">{label}</p>
        {icon && (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EAF1FB] text-[#335FA3]" aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className={clsx("flex items-baseline gap-1", TONE_TEXT[tone])}>
            <span className="text-2xl font-semibold leading-none tabular-nums tracking-tight">
              {typeof value === "number" ? <CountUp value={value} decimals={decimals} /> : value}
            </span>
            {unit && <span className="text-xs font-medium text-[#5B7496]">{unit}</span>}
          </p>
          {hint && <p className="mt-1.5 truncate text-xs text-[#6B7E96]">{hint}</p>}
        </div>
        {spark && spark.length > 1 && <Sparkline points={spark} />}
      </div>
      {delta && DeltaIcon && (
        <p className={clsx("flex items-center gap-1 text-xs font-medium tabular-nums", deltaTone)}>
          <DeltaIcon size={13} aria-hidden="true" />
          {delta.value > 0 ? "+" : ""}
          {delta.value.toFixed(1)}
          {delta.suffix ?? "%"}
          {delta.label && <span className="font-normal text-[#6B7E96]">{delta.label}</span>}
        </p>
      )}
    </div>
  );
}

/* ==========================================================================
   分布条：用真实数量切分，图例带数值与占比，不画无意义装饰。
   ========================================================================== */

export interface DistributionSegment {
  label: string;
  value: number;
  color?: string;
}

export function DistributionBar({
  segments,
  total,
  unit = "",
  showLegend = true,
  height = 8,
  emptyText,
  className,
}: {
  segments: DistributionSegment[];
  total?: number;
  unit?: string;
  showLegend?: boolean;
  height?: number;
  emptyText?: string;
  className?: string;
}) {
  const sum = total ?? segments.reduce((acc, s) => acc + Math.max(0, s.value), 0);
  const visible = segments.filter((s) => s.value > 0);

  if (sum <= 0 || visible.length === 0) {
    return emptyText ? <p className={clsx("text-xs text-[#8AA0BC]", className)}>{emptyText}</p> : null;
  }

  return (
    <div className={className}>
      <div
        className="animate-bar-grow flex w-full overflow-hidden rounded-full bg-[#EDF3FA]"
        style={{ height }}
        role="img"
        aria-label={segments
          .map((s) => `${s.label} ${Math.round((Math.max(0, s.value) / sum) * 100)}%`)
          .join("，")}
      >
        {visible.map((s) => (
          <div
            key={s.label}
            className="h-full transition-[width] duration-300 ease-out first:rounded-l-full last:rounded-r-full"
            style={{
              width: `${(Math.max(0, s.value) / sum) * 100}%`,
              backgroundColor: s.color ?? "#3E72BE",
            }}
            title={`${s.label}：${s.value}${unit}`}
          />
        ))}
      </div>
      {showLegend && (
        <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
          {segments.map((s) => {
            const percent = sum > 0 ? Math.round((Math.max(0, s.value) / sum) * 100) : 0;
            return (
              <li key={s.label} className="flex items-center gap-1.5 text-xs text-[#5B7496]">
                <span
                  className="h-2 w-2 shrink-0 rounded-sm"
                  style={{ backgroundColor: s.color ?? "#3E72BE" }}
                  aria-hidden="true"
                />
                <span>{s.label}</span>
                <span className="font-medium tabular-nums text-[#2B527F]">
                  {s.value}
                  {unit}
                </span>
                <span className="tabular-nums text-[#8AA0BC]">{percent}%</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ==========================================================================
   流程条：展示真实业务流程的当前进度（批改闭环 / 组卷步骤共用）。
   ========================================================================== */

export interface WorkflowStep {
  label: string;
  description?: string;
  status: "done" | "active" | "todo";
}

export function WorkflowRibbon({
  steps,
  ariaLabel = "流程进度",
  className,
}: {
  steps: WorkflowStep[];
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <ol
      aria-label={ariaLabel}
      className={clsx(
        "flex items-center gap-1 overflow-x-auto rounded-xl bg-white px-4 py-3 shadow-[var(--shadow-card)]",
        className,
      )}
    >
      {steps.map((step, i) => {
        const isLast = i === steps.length - 1;
        return (
          <li key={step.label} className="flex min-w-0 shrink-0 items-center gap-2">
            <span
              className={clsx(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                step.status === "done" && "bg-[#EAF1FB] text-[#335FA3]",
                step.status === "active" && "bg-[#3E72BE] text-white",
                step.status === "todo" && "bg-[#F2F7FD] text-[#8AA0BC]",
              )}
              aria-hidden="true"
            >
              {step.status === "done" ? <Check size={13} strokeWidth={2.5} /> : i + 1}
            </span>
            <span className="flex flex-col leading-tight">
              <span
                className={clsx(
                  "text-sm",
                  step.status === "active" && "font-semibold text-[#2B527F]",
                  step.status === "done" && "text-[#335FA3]",
                  step.status === "todo" && "text-[#8AA0BC]",
                )}
                aria-current={step.status === "active" ? "step" : undefined}
              >
                {step.label}
              </span>
              {step.description && step.status === "active" && (
                <span className="mt-0.5 text-xs text-[#6B7E96]">{step.description}</span>
              )}
            </span>
            {!isLast && (
              <span
                aria-hidden="true"
                className={clsx(
                  "mx-1.5 h-px w-8 shrink-0",
                  step.status === "done" ? "bg-[#A9C8E8]" : "bg-[#E1EAF6]",
                )}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/* ==========================================================================
   引导空态：没有真实数据时展示「产品怎么用」，不编造任何统计数字。
   ========================================================================== */

export interface GuideStep {
  icon: ReactNode;
  title: string;
  description: string;
}

export interface GuideAction {
  label: string;
  href?: string;
  onClick?: () => void;
}

export function GuidedEmpty({
  icon,
  title,
  description,
  steps,
  primary,
  secondary,
  tip,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  steps?: GuideStep[];
  primary?: GuideAction;
  secondary?: GuideAction;
  tip?: string;
  className?: string;
}) {
  const renderAction = (action: GuideAction, variant: "primary" | "secondary") => {
    const cls =
      variant === "primary"
        ? "inline-flex items-center gap-1.5 rounded-lg bg-[#3E72BE] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#335FA3]"
        : "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium text-[#335FA3] transition-colors hover:bg-[#EAF1FB]";
    const content = (
      <>
        {action.label}
        {variant === "primary" && <ArrowRight size={15} aria-hidden="true" />}
      </>
    );
    if (action.href) {
      return (
        <Link href={action.href} className={cls} onClick={action.onClick}>
          {content}
        </Link>
      );
    }
    return (
      <button type="button" onClick={action.onClick} className={cls}>
        {content}
      </button>
    );
  };

  return (
    <section className={clsx("panel overflow-hidden", className)} aria-label={title}>
      <div className="blueprint-dots px-6 py-6 md:px-8">
        <div className="flex items-start gap-3.5">
          {icon && (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#335FA3] shadow-[var(--shadow-card)]" aria-hidden="true">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h3 className="type-section text-[#2B527F]">{title}</h3>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#5B7496]">{description}</p>
          </div>
        </div>
      </div>

      {steps && steps.length > 0 && (
        <Reveal selector="li" stagger={0.04} className="px-6 pt-5 md:px-8">
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, i) => (
              <li key={step.title} className="rounded-xl bg-[#F7FAFE] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-semibold tabular-nums text-[#335FA3]" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className="text-[#6E9BD4]" aria-hidden="true">{step.icon}</span>
                </div>
                <p className="text-sm font-semibold text-[#2B527F]">{step.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-[#5B7496]">{step.description}</p>
              </li>
            ))}
          </ol>
        </Reveal>
      )}

      {(primary || secondary || tip) && (
        <div className="flex flex-wrap items-center gap-2 px-6 pb-6 pt-5 md:px-8">
          {primary && renderAction(primary, "primary")}
          {secondary && renderAction(secondary, "secondary")}
          {tip && (
            <span className={clsx("text-xs leading-relaxed text-[#8AA0BC]", (primary || secondary) && "ml-auto")}>
              {tip}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
