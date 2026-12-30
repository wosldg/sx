"use client";

import type { StructureCheck } from "@/lib/api/question";

const DIFFICULTY_LABEL: Record<string, string> = {
  L1: "基础",
  L2: "提升",
  L3: "高考仿真",
  L4: "学科竞赛",
};

function pct(value: number | undefined): string {
  if (value === undefined || Number.isNaN(value)) return "0%";
  return `${Math.round(value * 100)}%`;
}

function RatioRow({
  label,
  target,
  actual,
  count,
  tolerance = 0.15,
}: {
  label: string;
  target: number;
  actual: number;
  count: number;
  tolerance?: number;
}) {
  const diff = actual - target;
  const warn = Math.abs(diff) > tolerance + 1e-9;
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-[#335FA3]">{label}</span>
      <span className={warn ? "font-medium text-[#A66A12]" : "text-[#5B7496]"}>
        {count} 题 · 实际 {pct(actual)} / 目标 {pct(target)}
      </span>
    </div>
  );
}

export default function StructureCheckCard({
  check,
  title = "试卷结构校验",
  actionLabel,
  onAction,
  busy = false,
}: {
  check: StructureCheck;
  title?: string;
  actionLabel?: string;
  onAction?: () => void;
  busy?: boolean;
}) {
  const point = check.point_coverage;
  const diff = check.difficulty;
  const type = check.type;
  const count = check.question_count;
  const diffKeys = Array.from(
    new Set([...Object.keys(diff?.target_ratio ?? {}), ...Object.keys(diff?.actual_counts ?? {})]),
  ).filter((key) => key);
  const typeKeys = Array.from(
    new Set([...Object.keys(type?.target_ratio ?? {}), ...Object.keys(type?.actual_counts ?? {})]),
  ).filter((key) => key);
  const repairs = check.repairs ?? [];
  const addCount = repairs.filter((r) => r.action === "add").length;
  const replaceCount = repairs.filter((r) => r.action === "replace").length;

  return (
    <section
      className={`rounded-xl border p-4 ${
        check.passed
          ? "border-[#D7E5F7] bg-[#F7FAFE]"
          : "border-[#F3D0C8] bg-[#FBECEA]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-[#2B527F]">{title}</h3>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              check.passed ? "bg-[#EAF1FB] text-[#335FA3]" : "bg-[#FBF3DF] text-[#A66A12]"
            }`}
          >
            {check.passed ? "结构达标" : `待优化（${check.issues.length} 项）`}
          </span>
          {(check.repaired ?? 0) > 0 && (
            <span className="text-xs text-[#5B7496]">
              已自动调整 {check.repaired} 处
              {addCount > 0 ? `（补题 ${addCount}）` : ""}
              {replaceCount > 0 ? `（换题 ${replaceCount}）` : ""}
            </span>
          )}
        </div>
        {actionLabel && onAction && (
          <button
            type="button"
            disabled={busy}
            onClick={onAction}
            className="rounded-lg border border-[#3E72BE] bg-white px-3 py-1 text-xs text-[#2B527F] hover:bg-[#EAF1FB] disabled:opacity-60"
          >
            {actionLabel}
          </button>
        )}
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <div className="rounded-lg border border-[#E1EAF6] bg-white p-3">
          <div className="text-xs font-medium text-[#335FA3]">知识点覆盖率</div>
          {point && (point.target_count ?? 0) > 0 ? (
            <>
              {(() => {
                const targetCount = point.target_count ?? point.target.length;
                const coveredCount = point.covered_count ?? point.covered.length;
                const expected = point.expected_count ?? targetCount;
                const missing = point.missing ?? [];
                return (
                  <>
                    <div className="mt-1 text-base font-semibold text-[#2B527F]">
                      {coveredCount} / {expected === targetCount ? targetCount : `至少 ${expected}`}
                      <span className="ml-1 text-xs font-normal text-[#5B7496]">
                        （共 {targetCount} 个考点，覆盖 {pct(point.ratio)}）
                      </span>
                    </div>
                    {missing.length > 0 && (
                      <div className="mt-1 text-xs text-[#C4463E]">
                        未覆盖：{missing.slice(0, 8).join("、")}
                        {missing.length > 8 ? ` 等 ${missing.length} 个` : ""}
                      </div>
                    )}
                  </>
                );
              })()}
            </>
          ) : (
            <div className="mt-1 text-xs text-[#5B7496]">未设置知识点范围</div>
          )}
        </div>

        <div className="rounded-lg border border-[#E1EAF6] bg-white p-3">
          <div className="mb-1 text-xs font-medium text-[#335FA3]">难度分布</div>
          {diffKeys.length > 0 ? (
            <div className="space-y-1">
              {diffKeys.map((key) => (
                <RatioRow
                  key={key}
                  label={DIFFICULTY_LABEL[key] ?? key}
                  target={diff?.target_ratio?.[key] ?? 0}
                  actual={diff?.actual_ratio?.[key] ?? 0}
                  count={diff?.actual_counts?.[key] ?? 0}
                  tolerance={check.tolerance ?? 0.15}
                />
              ))}
            </div>
          ) : (
            <div className="text-xs text-[#5B7496]">未设置难度比例</div>
          )}
        </div>

        <div className="rounded-lg border border-[#E1EAF6] bg-white p-3">
          <div className="mb-1 text-xs font-medium text-[#335FA3]">题型分布</div>
          {typeKeys.length > 0 ? (
            <div className="space-y-1">
              {typeKeys.map((key) => (
                <RatioRow
                  key={key}
                  label={key}
                  target={type?.target_ratio?.[key] ?? 0}
                  actual={type?.actual_ratio?.[key] ?? 0}
                  count={type?.actual_counts?.[key] ?? 0}
                  tolerance={check.tolerance ?? 0.15}
                />
              ))}
            </div>
          ) : (
            <div className="text-xs text-[#5B7496]">未设置题型构成</div>
          )}
          {count && (
            <div className="mt-2 border-t border-[#EDF3FA] pt-1 text-xs text-[#5B7496]">
              题量：{count.actual}
              {count.target ? ` / 目标 ${count.target}` : ""} 题
            </div>
          )}
        </div>
      </div>

      {check.issues.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg bg-[#FBF3DF] px-3 py-2 text-xs text-[#A66A12]">
          {check.issues.map((issue, idx) => (
            <li key={`${issue.code}-${idx}`}>· {issue.message}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
