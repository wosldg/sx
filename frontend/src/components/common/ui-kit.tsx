'use client';

import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { AlertTriangle, Check, CheckCircle2, CircleAlert, Info, XCircle } from 'lucide-react';

/* ============ 分段切换 ============ */
interface SegmentedItem<T extends string> {
  key: T;
  label: string;
  ready?: boolean;
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  className,
}: {
  items: readonly SegmentedItem<T>[];
  value: T;
  onChange: (key: T) => void;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        'inline-flex flex-wrap gap-1 rounded-xl bg-[#EDF3FA] p-1',
        className,
      )}
      role="tablist"
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={value === item.key}
          onClick={() => onChange(item.key)}
          className={clsx(
            'rounded-lg px-4 py-1.5 text-sm transition-colors duration-150',
            value === item.key
              ? 'bg-white font-semibold text-[#2B527F] shadow-[0_1px_2px_rgba(43,82,127,0.08)]'
              : 'text-[#5B7496] hover:text-[#2B527F]',
          )}
        >
          {item.label}
          {item.ready === false && <span className="ml-1 text-xs text-[#8AA0BC]">· 待生成</span>}
        </button>
      ))}
    </div>
  );
}

/* ============ 步骤条 ============ */
export function StepRail<T extends number>({
  steps,
  current,
  onSelect,
}: {
  steps: readonly { step: T; label: string }[];
  current: T;
  onSelect: (step: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[#EDF3FA] pb-5">
      {steps.map(({ step, label }) => {
        const isCurrent = current === step;
        const isDone = current > step;
        return (
          <button
            key={step}
            type="button"
            onClick={() => onSelect(step)}
            aria-current={isCurrent ? 'step' : undefined}
            className={clsx(
              'flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm transition-colors',
              isCurrent
                ? 'bg-[#EAF1FB] font-semibold text-[#335FA3]'
                : isDone
                  ? 'text-[#3E72BE] hover:bg-[#F2F7FD]'
                  : 'text-[#5B7496] hover:bg-[#F7FAFE]',
            )}
          >
            <span
              className={clsx(
                'inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors',
                isCurrent
                  ? 'bg-[#3E72BE] text-white'
                  : isDone
                    ? 'bg-[#EAF1FB] text-[#335FA3]'
                    : 'bg-[#F2F7FD] text-[#8AA0BC]',
              )}
            >
              {isDone ? <Check size={13} strokeWidth={2.5} aria-hidden="true" /> : step}
            </span>
            {label}
          </button>
        );
      })}
    </div>
  );
}

/* ============ 选项卡 ============ */
export function OptionCard({
  selected,
  title,
  description,
  onClick,
  className,
}: {
  selected: boolean;
  title: string;
  description?: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={clsx(
        'min-h-[88px] rounded-2xl border-2 px-5 py-4 text-left transition-colors',
        selected
          ? 'border-[#3E72BE] bg-[#EAF1FB] text-[#2B527F]'
          : 'border-[#E1EAF6] bg-white text-[#335FA3] hover:bg-[#F7FAFE]',
        className,
      )}
    >
      <div className="text-base font-semibold">{title}</div>
      {description && <div className="mt-1 text-sm text-[#5B7496]">{description}</div>}
    </button>
  );
}

/* ============ 分区卡 ============ */
export function SectionCard({
  title,
  description,
  action,
  children,
  className,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx('panel p-5 md:p-6', className)}>
      {(title || action) && (
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="type-section text-[#2B527F]">{title}</h2>}
            {description && <p className="mt-1 text-sm text-[#5B7496]">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/* ============ 统一提示条 ============ */
const ALERT_META = {
  info: { cls: 'bg-[#EAF1FB] text-[#2B527F]', Icon: Info },
  success: { cls: 'bg-[#E4F5EC] text-[#2E7D5B]', Icon: CheckCircle2 },
  warning: { cls: 'bg-[#FBF3DF] text-[#A66A12]', Icon: AlertTriangle },
  error: { cls: 'bg-[#FBECEA] text-[#C4463E]', Icon: CircleAlert },
} as const;

export function AlertBar({
  tone = 'info',
  children,
  className,
}: {
  tone?: 'info' | 'success' | 'warning' | 'error';
  children: ReactNode;
  className?: string;
}) {
  const { cls, Icon } = ALERT_META[tone];

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={clsx('flex items-start gap-2 rounded-xl px-4 py-3 text-sm leading-relaxed', cls, className)}
    >
      <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/* ============ 批改三态标签（颜色 + 图标 + 文字） ============ */
export type GradeState = 'correct' | 'wrong' | 'review';

const GRADE_STATE_META = {
  correct: { label: '正确', cls: 'state-correct', Icon: CheckCircle2 },
  wrong: { label: '错误', cls: 'state-wrong', Icon: XCircle },
  review: { label: '待人工复核', cls: 'state-review', Icon: AlertTriangle },
} as const;

export function StatePill({
  state,
  label,
  className,
}: {
  state: GradeState;
  label?: string;
  className?: string;
}) {
  const { label: defaultLabel, cls, Icon } = GRADE_STATE_META[state];
  return (
    <span className={clsx('state-pill', cls, className)}>
      <Icon size={12} aria-hidden="true" />
      {label ?? defaultLabel}
    </span>
  );
}
